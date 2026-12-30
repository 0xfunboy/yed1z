import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gpuSysfs, readHwmon } from '../src/adapters/local-telemetry.ts';
import { observedLink, parsePing, sampleLink } from '../src/adapters/link-telemetry.ts';
import { Catalog } from '../src/catalog.ts';
import { defaultConfig } from '../src/config.ts';
import { publicBootstrap } from '../src/public-dashboard.ts';
import { Scheduler } from '../src/scheduler.ts';
import { Store } from '../src/store.ts';

test('hwmon reads real fan RPM, NVMe Composite and labelled SCLK or the active DPM state', async t => {
  const root = await mkdtemp(join(tmpdir(), 'yed1z-hwmon-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const write = async (dir: string, entries: Record<string, string>) => {
    await mkdir(join(root, dir), { recursive: true });
    await Promise.all(Object.entries(entries).map(([file, data]) => writeFile(join(root, dir, file), data)));
  };
  await write('hwmon/nvme0', {name:'nvme',temp1_label:'Sensor 1',temp1_input:'100000',temp2_label:'Composite',temp2_input:'31250'});
  await write('hwmon/cpu', {name:'k10temp', temp1_input:'42000'});
  await write('hwmon/gpu', {name:'amdgpu', fan1_input:'910'});
  assert.deepEqual(await readHwmon(join(root,'hwmon')), {cpuTempC:42,nvmeCompositeC:31.25,fanRpm:undefined});
  await write('hwmon/board', {name:'nct6798',fan1_input:'0', pwm1:'120'});
  assert.equal((await readHwmon(join(root,'hwmon'))).fanRpm,0);
  await write('drm/card0/device', {vendor:'0x1002',pp_dpm_sclk:'0: 600Mhz\n1: 1100Mhz *\n2: 2900Mhz\n'});
  assert.equal((await gpuSysfs(join(root,'drm')))[0].clockMHz, 1100);
  await write('drm/card0/device/hwmon/hwmon5',{freq1_label:'memory',freq1_input:'4000000000',freq2_label:'sclk',freq2_input:'605000000'});
  assert.equal((await gpuSysfs(join(root,'drm')))[0].clockMHz,605);
});

test('partial, offline and restarted telemetry keep dated readings without accepting legacy guesses or leaking addresses', async t => {
  const root = await mkdtemp(join(tmpdir(),'yed1z-hwcache-'));
  let status = 200;
  const start = Date.now()-5000, first = new Date(start).toISOString(), second = new Date(start+1000).toISOString();
  let sample: Record<string,unknown> = {
    schema:'yed1z.telemetry.v1', observedAt:first, cpu:{temperatureC:39}, disk:{nvmeCompositeC:32, usedBytes:100,totalBytes:1024},
    cooling:{fanRpm:0}, network:[{name:'eth0',mac:'aa:bb:cc:dd:ee:ff',addresses:['192.0.2.18/24']}],
    gpus:[{name:'RTX',utilization:91,clockMHz:990,fanPercent:0}]
  };
  const agent = createServer((_req,res) => {res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(sample));});
  agent.listen(0,'127.0.0.1'); await once(agent, 'listening');
  const port = (agent.address() as {port:number}).port;
  const config = defaultConfig(); const node = config.nodes[0];
  config.nodes = [{...node,telemetry:{kind:'node-agent',url:`http://127.0.0.1:${port}`}}]; config.links=[];
  const scheduler = new Scheduler(config.resourceGroups);
  let store = new Store(root);
  t.after(async () => {store.close(); agent.closeAllConnections(); await new Promise<void>(resolve=>agent.close(()=>resolve())); await rm(root,{force:true,recursive:true});});
  let catalog = new Catalog(store,config,scheduler);
  const refresh = async () => {await catalog.refresh(AbortSignal.timeout(5000)); return publicBootstrap('test',config,catalog,store).telemetry[0];};
  const live=await refresh();
  assert.equal(live.status,'online'); assert.equal(live.gpuClockMHz,990); assert.equal(live.gpuFanPercent,0); assert.equal(live.fanRpm,0);
  assert.equal(live.metricObservedAt?.nvmeTempC,first);
  assert.ok(!JSON.stringify(live).includes('192.0.2.18'));
  sample={schema:'yed1z.telemetry.v1',observedAt:second,gpus:[{name:'RTX',utilization:0}]};
  const partial=await refresh(); assert.equal(partial.status,'online'); assert.equal(partial.gpuPercent,0);
  assert.equal(partial.metricObservedAt?.gpuPercent,second); assert.equal(partial.metricObservedAt?.gpuClockMHz,first);
  assert.equal(partial.diskTotalBytes,1024); assert.equal(partial.observedAt,second);
  sample={schema:'yed1z.telemetry.v1',observedAt:first,gpus:[{name:'RTX',utilization:82}]};
  const outOfOrder=await refresh(); assert.equal(outOfOrder.gpuPercent,0); assert.equal(outOfOrder.observedAt,second);
  status=503;
  const offline=await refresh(); assert.equal(offline.status,'offline'); assert.equal(offline.nvmeTempC,32); assert.equal(offline.observedAt,second);
  store.close(); store=new Store(root); catalog=new Catalog(store,config,scheduler);
  const restored=catalog.telemetry.get(node.id)!; assert.equal(restored.status,'stale'); assert.deepEqual(restored.metricObservedAt,partial.metricObservedAt);
  status=200; sample={temps:{cpu_c:123}, cooling:{fan_rpm:1750}};
  const legacy=await refresh(); assert.equal(legacy.status,'unknown'); assert.equal(legacy.fanRpm,0); assert.equal(legacy.cpuTempC,39); assert.equal(legacy.observedAt,second);
  config.nodes[0].telemetry!.url+='/different-target';
  assert.equal(new Catalog(store,config,scheduler).telemetry.has(node.id),false);
});

test('public link rates use the source sensor clock and exclude private interface details', async t => {
  const root = await mkdtemp(join(tmpdir(), 'yed1z-link-rates-'));
  const config = defaultConfig(), node = config.nodes[0];
  const start = Date.now() - 6000;
  const iface = {name:'fixture0', addresses:['192.0.2.1/24'], mac:'02:00:00:00:00:01', up:true, rxBytes:123456, txBytes:567890};
  const sample = {schema:'yed1z.telemetry.v1', observedAt:new Date(start).toISOString(), network:[iface]};
  const agent = createServer((_req,res) => res.end(JSON.stringify(sample)));
  agent.listen(0,'127.0.0.1'); await once(agent,'listening');
  const address = agent.address(); assert.ok(address && typeof address !== 'string');
  node.telemetry = {kind:'node-agent',url:'http://127.0.0.1:'+address.port};
  config.links = [{id:'lan', from:node.id, to:config.nodes[1].id, address:'192.0.2.2', label:'LAN', status:'configured'}];
  const store = new Store(root);
  t.after(async () => {
    store.close(); agent.closeAllConnections();
    await new Promise<void>(resolve => agent.close(() => resolve()));
    await rm(root,{force:true,recursive:true});
  });
  const catalog = new Catalog(store,config,new Scheduler(config.resourceGroups));
  const read = () => publicBootstrap('test',config,catalog,store).links[0];
  const refresh = async () => { await catalog.refresh(AbortSignal.timeout(5000)); return read(); };
  catalog.linkTelemetry.set('lan',{speedMbps:2500,rttStatus:'unknown'});
  assert.equal((await refresh()).trafficObservedAt,undefined);
  iface.rxBytes += 2500;
  sample.observedAt = new Date(start + 2000).toISOString();
  const link = await refresh();
  assert.equal(link.rxBytesPerSecond,1250);
  assert.equal(link.txBytesPerSecond,0);
  assert.equal(link.trafficObservedAt,sample.observedAt);
  assert.equal(link.speedMbps,2500);
  assert.deepEqual(read(),link);
  assert.doesNotMatch(JSON.stringify(link),/192\.0\.2\.|fixture0|02:00:00:00:00:01|rxBytes"|txBytes"|subnet|address/);
  assert.equal(catalog.measuredLinks(true)[0].subnet,'192.0.2.0/24');
  assert.equal(catalog.measuredLinks(true)[0].rxBytesPerSecond,1250);
  iface.rxBytes = 1;
  iface.txBytes += 345;
  sample.observedAt = new Date(start + 3000).toISOString();
  const reset = await refresh();
  assert.equal(reset.rxBytesPerSecond,undefined);
  assert.equal(reset.txBytesPerSecond,345);
  const sensor = catalog.telemetry.get(node.id)!;
  for (const change of [{status:'offline'}, {status:'stale'}, {quality:'legacy-unverified'},
    {observedAt:new Date(start - 60000).toISOString()}] as const) {
    catalog.telemetry.set(node.id,{...sensor,...change});
    assert.equal(read().trafficObservedAt,undefined);
    assert.equal(read().txBytesPerSecond,undefined);
  }
});

test('link traffic requires an unambiguous active interface and measured finite rates', () => {
  const peer = '192.0.2.2', subnet = '192.0.2.0/24';
  const sensor = {name:'first', addresses:['192.0.2.1/24'], up:true, rxBytesPerSecond:1024, txBytesPerSecond:2048};
  const other = {...sensor,name:'second',addresses:['192.0.2.3/24']};
  assert.deepEqual(observedLink(peer,[sensor,other]),{subnet});
  assert.deepEqual(observedLink(peer,[{...sensor,up:undefined}]),{subnet});
  assert.deepEqual(observedLink(peer,[{...sensor,up:false}]),{});
  assert.deepEqual(observedLink('198.51.100.1',[sensor]),{});
  assert.deepEqual(observedLink(peer,[{...sensor,rxBytesPerSecond:-1,txBytesPerSecond:Infinity}]),{subnet});
});

test('RTT is taken from the average in the ping summary and restricted to a configured literal peer',async()=>{
  assert.equal(parsePing('rtt min/avg/max/mdev = 0.402/0.531/0.691/0.008 ms'),0.531);
  assert.equal(parsePing('1 packets transmitted, 0 received, 100% packet loss'),undefined);
  assert.deepEqual(await sampleLink('unused.example',AbortSignal.timeout(1000)),{rttStatus:'unknown'});
});

test('speculative acceptance requires both engine counters and a matching model; stale, zero and restart stay distinguishable', async t => {
  const {SpeculativeTelemetry} = await import('../src/speculative-telemetry.ts');
  const root = await mkdtemp(join(tmpdir(),'yed1z-spec-test-'));
  let model = 'chosen', body = '# HELP private-exemplar marker-private-test\n';
  const counts = (a:number,d:number) => 'llamacpp:spec_decode_num_accepted_tokens_total '+a+'\nllamacpp:spec_decode_num_draft_tokens_total '+d+'\n';
  const server=createServer((req,res)=>{
    if (req.url === '/metrics') return void res.end(body);
    if (req.url === '/v1/models') return void res.end(JSON.stringify({data:[{id:model}]}));
    res.writeHead(404);res.end();
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const address=server.address(); assert.ok(address && typeof address!=='string');
  const spec={id:'local',label:'Local',kind:'openai-compatible',tag:'local',enabled:true,nodeIds:[],resourceGroupIds:[],
    activation:{modelsUrl:`http://127.0.0.1:${address.port}/v1/models`,expectedModel:'chosen'} } as const;
  let store = new Store(root);
  t.after(async()=>{store.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(root,{force:true,recursive:true});});
  let observer = new SpeculativeTelemetry(store.db,[spec],10000);
  async function sample() {await observer.observe(spec,true,AbortSignal.timeout(5000));return observer.snapshot();}
  assert.equal(await sample(),undefined);
  body += counts(17,20);const live=await sample();assert.equal(live?.percent,85);assert.equal(live?.accepted,17);assert.equal(live?.drafted,20);
  assert.equal(live?.model,'chosen'); assert.equal(live?.status,'online'); assert.equal(live?.window,'engine-lifetime');
  assert.ok(!JSON.stringify(live).includes('marker-private-test'));
  body=counts(3,3);model='switched';let old=await sample();assert.equal(old?.status,'stale');assert.equal(old?.observedAt,live?.observedAt);assert.equal(old?.percent,85);
  model='chosen';body=counts(0,0);old=await sample();assert.equal(old?.status,'stale');assert.equal(old?.percent,85);
  body=counts(22,20);assert.equal((await sample())?.percent,85);
  body=counts(9,10)+counts(9,10);assert.equal((await sample())?.percent,85);
  body=counts(9,10)+'x'.repeat(140*1024);assert.equal((await sample())?.percent,85);
  body=counts(0,80);const zero=await sample();assert.equal(zero?.percent,0);assert.equal(zero?.status,'online');
  await observer.observe(spec,false,AbortSignal.timeout(1000)); assert.equal(observer.snapshot()?.status,'stale');
  store.close();store=new Store(root);observer=new SpeculativeTelemetry(store.db,[spec],10000);
  assert.deepEqual(observer.snapshot(),{...zero,status:'stale'});
  const replacement={...spec,activation:{...spec.activation,expectedModel:'replacement'}};
  assert.equal(new SpeculativeTelemetry(store.db,[replacement],10000).snapshot(),undefined);
});

test('mounted Maya metrics require an authenticated unique resident on both sides of the scrape', async t => {
  const { SpeculativeTelemetry } = await import('../src/speculative-telemetry.ts');
  const { createNodeBridge } = await import('../src/node-bridge.ts');
  const { hash } = await import('../src/util.ts');
  const root = await mkdtemp(join(tmpdir(), 'yed1z-maya-metrics-'));
  const store = new Store(root);
  t.after(async () => { store.close(); await rm(root, { recursive:true, force:true }); });
  const resident = { id:'glm-5.3-flash', status:{value:'loaded'} };
  const unloaded = { ...resident, status:{value:'unloaded'} };
  const standby = { id:'qwen', status:{value:'loading'} };
  let rows: unknown[] = [resident, standby], afterScrape: unknown[] | undefined;
  let scrapes = 0, count = 2;
  const engine = createServer((req,res) => {
    if (req.url === '/v1/models') return void res.end(JSON.stringify({object:'list',data:rows}));
    assert.equal(req.url, '/metrics'); scrapes++;
    if (afterScrape) rows = afterScrape;
    res.end('unrelated_total{user="PRIVATE"} 999\nllamacpp:spec_decode_num_accepted_tokens_total ' + count + '\nllamacpp:spec_decode_num_draft_tokens_total 10\n');
  });
  const listen = async (server: ReturnType<typeof createServer>) => {
    server.listen(0,'127.0.0.1'); await once(server,'listening');
    t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
    const address=server.address(); assert.ok(address && typeof address!=='string');
    return 'http://127.0.0.1:' + address.port;
  };
  const upstream=await listen(engine);
  const token = 'fixture-maya-metrics-read-credential';
  const bridge=await listen(createNodeBridge({ kind:'openai', upstream, token, engineMounts:{maya:{upstream:upstream+'/v1'}} }));
  const base=bridge+'/engines/maya', headers={authorization:'Bearer '+token};
  assert.equal((await fetch(base+'/metrics')).status,401);
  assert.equal((await fetch(base+'/metrics',{method:'POST', headers})).status,404);
  assert.equal((await fetch(bridge+'/engines/unregistered/metrics',{headers})).status,404);
  const redacted = await (await fetch(base+'/metrics',{headers})).text();
  assert.match(redacted,/spec_decode_num_accepted_tokens_total 2/);
  assert.doesNotMatch(redacted,/PRIVATE|unrelated/);
  process.env.YED1Z_FIXTURE_MOUNT_METRICS = token;
  t.after(() => { delete process.env.YED1Z_FIXTURE_MOUNT_METRICS; });
  const spec={id:'cuda',label:'CUDA',kind:'openai-compatible',tag:'local',enabled:true,nodeIds:[],resourceGroupIds:[],
    activation:{modelsUrl:base+'/v1/models',expectedModel:resident.id,modelsSecretEnv:'YED1Z_FIXTURE_MOUNT_METRICS'} } as const;
  // Pre-fix observations cannot attest which model owned the counters.
  const legacySource=hash(JSON.stringify([spec.activation.modelsUrl,resident.id]));
  store.db.prepare("INSERT INTO hardware_observations(kind,id,source,sample) VALUES('speculative',?,?,?)").run(spec.id, legacySource, '{"percent":99}');
  const telemetry=new SpeculativeTelemetry(store.db,[spec],10000);
  assert.equal(telemetry.snapshot(),undefined);
  const sample = async () => { await telemetry.observe(spec,true,AbortSignal.timeout(3000)); return telemetry.snapshot(); };
  const live = await sample();
  assert.equal(live?.model,resident.id); assert.equal(live?.percent,20); assert.equal(live?.status,'online');
  const before=scrapes;
  for (const catalog of [[unloaded], [standby], [{...resident,status:{value:'upgrading'}}],
    [resident,{...standby,status:{value:'future-mode'}}], [resident,{...standby,status:{value:'loaded'}}]]) {
    rows=catalog;
    assert.deepEqual(await sample(),{...live,status:'stale'});
  }
  assert.equal(scrapes,before);
  rows=[resident]; afterScrape=[unloaded]; count=9;
  assert.deepEqual(await sample(),{...live,status:'stale'});
  assert.equal(scrapes,before+1);
});
