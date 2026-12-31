import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInContext} from 'node:vm';
import {JSDOM} from 'jsdom';

const assets = new URL('../static/',import.meta.url);
const html = await readFile(new URL('index.html',assets),'utf8');
const logic = await readFile(new URL('app.js',assets),'utf8');
const instruments = (await (await import('esbuild')).build({entryPoints:['web/classic-hud.ts'],bundle:true,platform:'browser',format:'iife',globalName:'ClassicHud',target:'es2022',write:false})).outputFiles[0].text;

test('classic HUD plots recorded API and harness samples on opening, retains dated readings on disconnect and clears them on authorization failure', async t => {
  const dom = new JSDOM(html,{url:'http://localhost/', runScripts:'outside-only'});
  const w = dom.window;
  t.after(() => w.close());
  const now = '2026-11-20T06:00:00Z', earlier = '2026-11-19T22:00:00Z';
  const snapshot = {
    server_time: now, in_flight: 0,
    speculative:{percent:0,accepted:0,drafted:5,observedAt:earlier,status:'stale',providerId:'strix-qwen',model:'qwen'},
    engines:[{id:'cuda-glm',status:'standby',nodeIds:['accelerator']}],
    models:['standard','abliterated'].map(model => ({providerId:'cuda-glm',model,label:model,enabled:true,nodeIds:['accelerator']})),
    stats: {legacy:{totals:{total_tokens:1000,total_requests:60},importedAt:earlier},samples:[{created:earlier,source:'api',decode_tps:0,prefill_tps:14},{created:now,source:'harness',decode_tps:42}],
      lastMeasured:{decode_tps:{created:now,source:'harness',value:42,modelLabel:'Public model B'},prefill_tps:{created:earlier,source:'api',value:14,modelLabel:'Public model A'}},
      activity:{api:{completed:40,inFlight:0},harness:{completed:3,activeRuns:1}}},
    upstreamTelemetry:[{nodeId:'strix01',status:'online',observedAt:now, gpuPercent:0,nvmeTempC:47,gpuClockMHz:607,
      metricObservedAt:{gpuPercent:now,nvmeTempC:earlier,gpuClockMHz:now}}],
    links:[{id:'tb',subnet:'192.0.2.0/30',rttStatus:'online',rttMs:0.135,rttObservedAt:now,speedMbps:40000,speedObservedAt:now,rxBytesPerSecond:125000,txBytesPerSecond:0,trafficObservedAt:now}]};
  let http = 200;
  w.fetch = async (url:string) => ({ok:url === '/api/telemetry' && http === 200,status:http,json:async()=>snapshot});
  w.matchMedia = () => ({matches:false,addEventListener(){}});
  w.requestAnimationFrame = () => 0;
  w.setInterval = () => 0;
  const pixels:number[][] = [], trace: string[] = [];
  w.HTMLCanvasElement.prototype.getContext = function () {
    return new Proxy({}, {get:(_,key)=>this.id === 'network-canvas' ? ()=>trace.push(String(key)) : this.id === 'osc-canvas' && key==='fillRect' ? (...v:number[])=>pixels.push(v) : ()=>{}});
  };
  runInContext(instruments,dom.getInternalVMContext());
  runInContext(logic,dom.getInternalVMContext());
  await new Promise(resolve=>setImmediate(resolve));
  const el = (id:string)=>w.document.getElementById(id)!;
  const value=(id:string)=>el(id).textContent!;
  w.eval('applyAppearance()');
  el('btn-admin-auth-toggle').click();
  el('btn-toggle-key-eye').click();
  assert.equal((el('admin-key-input') as HTMLInputElement).type,'text');
  assert.equal(el('btn-toggle-key-eye').getAttribute('aria-label'),'Nascondi chiave');
  w.eval("closeAdminModal(); openAdminModal(); applyLanguage('en')");
  assert.equal((el('admin-key-input') as HTMLInputElement).type,'password');
  assert.equal(el('btn-toggle-key-eye').getAttribute('aria-label'),'Show key');
  assert.equal(w.document.querySelector('.modal-close-btn svg')?.getAttribute('data-icon'),'close');
  assert.equal(w.document.querySelector('[data-i18n="wf_step2"]')?.textContent,'02. YED1Z GATEWAY');
  w.eval("closeAdminModal(); applyLanguage('it')");
  assert.equal(w.document.querySelector('[data-i18n="wf_step2"]')?.textContent,'02. GATEWAY YED1Z');
  assert.match(value('scope-caption'),/2 inferenze misurate/);
  assert.ok(new Set(pixels.map(p=>p[0])).size>=2,'Points span the chart on the first fetch');
  assert.equal(value('node01-gpu-load'),'0%');
  assert.match(value('node01-nvme-temp'),/^47°C.*Ultimo/);
  assert.equal(value('node01-fan-val'),'RPM non esposti');
  assert.equal(value('node01-sclk'),'607 MHz');
  assert.equal(value('link-rtt-val'),'0,135 ms');
  assert.equal(value('link-speed-val'),'40 Gbps [192.0.2.0/30]');
  assert.match(value('activity-api'),/40 completate/);
  assert.match(value('activity-harness'),/1 run attive/);
  assert.match(value('osc-acc-val'),/^0%.*\d\d:\d\d:\d\d/);
  assert.match(el('osc-acc-val').title,/0\/5.+avvio.+strix-qwen/);
  assert.match(value('legacy-totals'),/Storico importato.+60 richieste/);
  assert.match(value('osc-decode-val'),/Public model B/);
  assert.match(value('osc-prefill-val'),/Public model A/);
  assert.match(el('osc-decode-val').title,/Harness/);
  assert.match(el('osc-prefill-val').title,/API/);
  assert.equal(el('cuda-model-routes').querySelectorAll('a').length,2);
  const link=el('cuda-model-routes').querySelector('a')!;
  await w.eval('fetchTelemetry()'); assert.equal(el('cuda-model-routes').firstChild,link);
  http = 503; await w.eval('fetchTelemetry()');
  assert.equal(value('control-status-pill'),'OFFLINE');
  assert.match(value('node01-gpu-load'),/^0%.*Ultimo/);
  assert.doesNotMatch(value('link-speed-val'),/192\.0/);
  assert.match(value('link-rtt-val'),/^0,135 ms.*Ultimo/);
  assert.match(value('scope-caption'),/2 inferenze/);
  assert.equal(el('scope-network'),null);
  assert.equal(el('tesseract-canvas'),null);
  assert.equal(value('inference-title'),'MONITOR INFERENZA');
  assert.equal(value('network-title'),'MONITOR RETE');
  assert.equal(value('tb-rx'),'—','An offline source cannot report live traffic');
  assert.equal(value('network-scale'),'0–1 Mb/s','History survives a disconnect');
  http = 200;
  const linkSample = snapshot.links[0];
  delete linkSample.subnet;
  linkSample.trafficObservedAt = '2026-11-20T06:00:10Z';
  trace.length = 0; await w.eval('fetchTelemetry()');
  assert.equal(value('tb-rx'),'1 Mb/s');
  assert.equal(value('tb-tx'),'0 b/s');
  assert.equal(value('lan-rx'),'—');
  assert.doesNotMatch(value('link-speed-val'),/192\.0/);
  assert.equal(trace.filter(k=>k==='lineTo').length,0,'No segment crosses a missing probe');
  linkSample.trafficObservedAt = '2026-11-20T06:00:20Z';
  linkSample.txBytesPerSecond = 62500;
  trace.length = 0; await w.eval('fetchTelemetry()');
  assert.equal(trace.filter(k=>k==='lineTo').length,1,'Consecutive real network readings draw a segment');
  assert.equal(value('network-scale'),'0–1,5 Mb/s');
  linkSample.rttObservedAt = '2026-11-20T06:00:22Z';
  trace.length = 0; await w.eval('fetchTelemetry()');
  assert.equal(trace.filter(k=>k==='lineTo').length,1,'A newer latency sample cannot advance a traffic graph');
  linkSample.trafficObservedAt = '2026-11-20T06:00:30Z';
  linkSample.rxBytesPerSecond = -1;
  trace.length = 0; await w.eval('fetchTelemetry()');
  assert.equal(value('tb-rx'),'—');
  assert.equal(value('tb-tx'),'500 kb/s');
  assert.equal(trace.filter(k=>k==='lineTo').length,1,'Incomplete totals do not become zero samples');
  http = 403; await w.eval('fetchTelemetry()');
  assert.equal(value('node01-gpu-load'),'—');
  assert.equal(value('network-scale'),'');
  assert.match(value('scope-caption'),/In attesa/);
  assert.equal(el('cuda-model-routes').childElementCount,0);
  el('lang-toggle-btn').click(); assert.equal(w.localStorage.yed1z_lang,'en');
  assert.equal(w.document.documentElement.lang,'en');
  assert.equal(value('network-title'),'NETWORK MONITOR');
  assert.equal(value('inference-title'),'INFERENCE MONITOR');
  el('theme-toggle').click(); assert.equal(w.localStorage.theme,'dark');
  el('theme-toggle').click(); assert.equal(w.localStorage.theme,'system');
  assert.equal(el('crt-toggle-btn'),null);
});

test('an intermittent Strix tachometer keeps its last measured zero RPM and timestamp ahead of a newer thermal estimate',async t=>{
  const dom=new JSDOM('<span id="node01-fan-val"></span>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  runInContext(instruments,dom.getInternalVMContext());
  const observed='2026-11-20T07:05:12Z',older='2026-11-20T07:04:12Z';
  const node={nodeId:'strix01',status:'online',observedAt:observed,fanRpm:0,metricObservedAt:{fanRpm:older},
    fanEstimate:{rpm:2600,source:'strix-probe-thermal-curve',observedAt:observed,cpuTempC:54,apuPowerW:18}};
  for(const [language,label] of [['it','Ultimo'],['en','Last']]) {
    dom.window.ClassicHud.readings({server_time:observed,upstreamTelemetry:[node]},language,true,()=>{},()=>{});
    const fan=dom.window.document.querySelector('#node01-fan-val')!;
    assert.equal(fan.firstChild?.textContent,'0 RPM');
    assert.ok(fan.textContent?.includes(label));assert.match(fan.textContent??'',/\d\d:\d\d:\d\d/);
    assert.doesNotMatch(fan.title,/Stima|Estimate/);
  }
});

test('locking the monitor drops private rows immediately, ignores late private polls and survives reload without logging Control Room out', async t => {
  const privateSnapshot = {links:[{id:'lan',address:'192.0.2.13',speedMbps:100}],stats:{
    sessionScope:'personal', legacy:{totals:{total_tokens:8635,total_requests:72}},
    recent_sessions:[{created:'2026-07-12T12:30:00Z',time:'12:30:00',user:'private operator'}]}};
  let credentials = '', bearer: string | undefined, release:() => void = () => {}, hold = false;
  let status = 200;
  const paths:string[] = [];
  async function open(locked = false) {
    const dom = new JSDOM(html,{url:'http://localhost/',runScripts:'outside-only'}), w=dom.window;
    t.after(()=>w.close());
    if (locked) w.sessionStorage.setItem('yed1z_hud_locked','true');
    w.matchMedia=()=>({matches:false,addEventListener(){}});
    w.requestAnimationFrame=()=>0; w.setInterval=()=>0;
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    w.fetch=async(url:string,options:{credentials?:string;headers?:Record<string,string>})=>{
      paths.push(url);
      if (url==='/api/telemetry') {
        credentials=String(options.credentials);
        bearer=options.headers?.Authorization;
        if (hold && credentials!=='omit') {
          hold=false;
          await new Promise<void>(resolve=>{release=resolve});
        }
        // Even an invalid/stale private reply to a locally locked monitor is sanitized.
        return {ok:status===200,status,json:async()=>privateSnapshot};
      }
      return {ok:false,status:401};
    };
    runInContext(instruments,dom.getInternalVMContext());runInContext(logic,dom.getInternalVMContext());
    await new Promise(resolve=>setImmediate(resolve));
    return w;
  }
  const w=await open();
  const text=(id:string)=>w.document.getElementById(id)!.textContent;
  assert.match(text('sessions-tbody'),/private operator/); assert.match(text('lan-speed-val'),/192\.0/);
  assert.equal(text('session-scope'),'Sessioni personali');
  assert.equal(text('badge-auth-text'),'CONTROLLI BLOCCATI');
  assert.equal(w.document.querySelector('#sessions-tbody td')!.textContent,
    new Date('2026-07-12T12:30:00Z').toLocaleTimeString('it',{hourCycle:'h23'}));
  assert.match(text('legacy-totals'),/72 richieste/);
  hold=true; const old=w.eval('fetchTelemetry()');
  w.eval('lockAdminSession()');
  assert.equal(text('legacy-totals'),'');
  assert.equal(text('session-scope'),'Monitor pubblico');
  assert.equal(w.eval('lastTelemetry.stats.legacy'),undefined);
  assert.doesNotMatch(text('sessions-tbody'),/private operator/); assert.doesNotMatch(text('lan-speed-val'),/192\.0/);
  assert.equal(credentials,'omit');
  await new Promise(resolve=>setImmediate(resolve));
  release();await old;
  assert.doesNotMatch(text('sessions-tbody'),/private operator/); assert.doesNotMatch(text('lan-speed-val'),/192\.0/);
  assert.equal(text('legacy-totals'),'');
  const loaded=await open(w.sessionStorage.getItem('yed1z_hud_locked')==='true');
  assert.equal(credentials,'omit');assert.doesNotMatch(loaded.document.getElementById('lan-speed-val')!.textContent,/192\.0/);
  assert.ok(!paths.includes('/api/logout'));
  loaded.eval('setAdminUnlocked(true,"fixture")');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(credentials,'omit');assert.equal(bearer,'Bearer fixture');
  assert.match(loaded.document.getElementById('lan-speed-val')!.textContent,/192\.0/);
  const totals=loaded.document.getElementById('legacy-totals')!;
  assert.match(totals.textContent,/72 richieste/);
  status=503;
  loaded.eval('setAdminUnlocked(true,"other")');
  assert.equal(totals.textContent,'');
  await new Promise(resolve=>setImmediate(resolve));
  status=200;
  await loaded.eval('fetchTelemetry()');
  assert.match(totals.textContent,/72 richieste/);
  status=401;
  await loaded.eval('fetchTelemetry()');
  assert.equal(loaded.eval('isAdminUnlocked()'),false);
  assert.equal(totals.textContent,'');
  status=200;
  await loaded.eval('fetchTelemetry()');
  assert.equal(credentials,'omit');
  assert.equal(totals.textContent,'');
});

test('Engine Room derives locked switches and per-model links from the same feed and keeps switches pinned across polls', async t => {
  const dom = new JSDOM(html, {url:'http://localhost/', runScripts:'outside-only'});
  t.after(() => dom.window.close());
  const w = dom.window, doc = w.document;
  const engine = (id:string, status:string, nodeIds = ['accelerator']) => ({id, label:id, status, nodeIds, switchable:true});
  const deepseek = engine('cuda-deepseek1214','ready'), glm = engine('cuda-glm','standby');
  const qwen = { ...engine('cuda-qwen4','unknown'), load:'available' }, dual = engine('strix-qwen','ready',['strix01','strix02']);
  const model = (e:typeof deepseek, name:string) => ({providerId:e.id, label:name, nodeIds:e.nodeIds, model:name, enabled:true});
  const flash = model(deepseek,'DeepSeek V4.1 Flash 1214 · Maya-XS');
  const snapshot = {
    engines:[dual,deepseek,glm,qwen],
    models:[model(dual,'Qwen · Gufo'),flash,flash,model(glm,'GLM'),model(glm,'GLM Abliterated'),
      model(qwen,'Qwen4'), {...model(glm,'Retired'),archived:true}, {...model(qwen,'Hidden'),enabled:false},
      model(engine('cuda-removed','ready'),'Orphan')]
  };
  let status = 200, release = () => {};
  let role = 'member';
  let appearanceWrites = 0;
  const requests: {body:string; headers:Record<string,string>; credentials:string}[] = [];
  w.fetch = async (url:string, options:typeof requests[number]) => {
    if (url === '/api/telemetry') return {ok:status===200,status,json:async()=>snapshot};
    if (url === '/api/auth/verify') return {ok:true,status:200,json:async()=>({ok:true,user:{role}})};
    if (url === '/api/me/appearance' && 'body' in options) appearanceWrites++;
    if (url === '/api/switch') {
      requests.push(options);
      await new Promise<void>(resolve => { release = resolve; });
    }
    return {ok:true,status:200,json:async()=>({ok:true})};
  };
  w.matchMedia = () => ({matches:false,addEventListener(){}});
  w.requestAnimationFrame = () => 0;
  w.setInterval = () => 0;
  const timers = new Map<number, () => void>();
  w.setTimeout = (callback:()=>void, delay:number) => { timers.set(delay,callback); return delay; };
  w.HTMLCanvasElement.prototype.getContext = () => new Proxy({},{get:()=>()=>{}});
  runInContext(instruments,dom.getInternalVMContext());
  runInContext(logic,dom.getInternalVMContext());
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  const buttons = (group:string) => [...doc.querySelectorAll<HTMLButtonElement>('#'+group+'-engine-switches button')];
  const links = () => [...doc.querySelectorAll<HTMLAnchorElement>('#cuda-model-routes a')];
  const [ds, shared, qw] = buttons('cuda');
  assert.deepEqual(buttons('cuda').map(b => b.dataset.providerId), [deepseek.id,glm.id,qwen.id]);
  assert.match(shared.textContent!,/GLM Abliterated/);
  assert.match(qw.textContent!,/Su richiesta|On demand/);
  assert.match(links()[3].textContent!,/Su richiesta|On demand/);
  assert.ok(!qw.classList.contains('active'));
  qwen.load = 'busy';
  await w.eval('fetchTelemetry()');
  assert.match(qw.textContent!,/Risorsa occupata|Resource busy/);
  qwen.load = 'available';
  await w.eval('fetchTelemetry()');
  assert.match(ds.textContent!,/DeepSeek V4.1 Flash 1214/);
  assert.equal(links().length,4);
  const active = doc.getElementById('cfs-active-summary')!;
  assert.equal(active.textContent, 'Q38FN Gufo + '+deepseek.label);
  const target = new URLSearchParams(links()[0].hash.slice(1));
  assert.equal(target.get('provider'),deepseek.id);
  assert.equal(target.get('model'),flash.model);
  assert.ok(ds.classList.contains('active') && ds.classList.contains('is-locked'));
  ds.focus();
  await w.eval('fetchTelemetry()');
  assert.equal(doc.activeElement,ds);
  qw.click();
  assert.equal(doc.getElementById('admin-modal-overlay')!.style.display,'flex');
  assert.equal(requests.length,0);
  await w.eval('syncAppearance({motion:"off"})');
  await settle();
  assert.equal(appearanceWrites,0);
  (doc.getElementById('admin-key-input') as HTMLInputElement).value = 'member-fixture';
  await w.eval('submitAdminAuth()');
  assert.equal(w.eval('isAdminUnlocked()'),false);
  assert.equal(requests.length,0);
  role = 'operator';
  (doc.getElementById('admin-key-input') as HTMLInputElement).value = 'operator-fixture';
  const dismissed = w.eval('submitAdminAuth()');
  w.eval('closeAdminModal()');
  await dismissed;
  assert.equal(w.eval('isAdminUnlocked()'),false);
  assert.equal(requests.length,0);
  qw.click();
  (doc.getElementById('admin-key-input') as HTMLInputElement).value = 'operator-fixture';
  await w.eval('submitAdminAuth()');
  await settle();
  timers.get(500)!();
  await w.eval('fetchTelemetry()');
  assert.deepEqual(JSON.parse(requests[0].body),{providerId:qwen.id});
  assert.equal(requests[0].headers.Authorization,'Bearer operator-fixture');
  assert.equal(requests[0].credentials,'omit');
  assert.ok(qw.classList.contains('loading') && !qw.classList.contains('is-locked'));
  assert.ok(buttons('cuda').every(b => b.disabled));
  assert.equal(buttons('strix')[0].disabled,false);
  ds.click();
  assert.equal(requests.length,1);
  release();
  await settle();
  qwen.status = 'ready';
  deepseek.status = 'standby';
  await w.eval('fetchTelemetry()');
  assert.ok(!ds.classList.contains('active') && qw.classList.contains('active'));
  assert.equal(active.textContent, 'Q38FN Gufo + Q4A3B llama.cpp');
  buttons('strix')[0].click();
  assert.deepEqual(JSON.parse(requests[1].body),{providerId:dual.id});
  release();
  await settle();
  flash.enabled = false;
  await w.eval('fetchTelemetry()');
  assert.equal(buttons('cuda').length,2);
  assert.equal(links().length,3);
  assert.equal(ds.isConnected,false);
  status = 503;
  await w.eval('fetchTelemetry()');
  assert.ok(qw.disabled && !qw.classList.contains('active'));
  assert.doesNotMatch(active.textContent!,/cuda-qwen4/);
  status = 403;
  await w.eval('fetchTelemetry()');
  assert.equal(buttons('cuda').length + buttons('strix').length + links().length,0);
});

test('both monitors preserve independent provenance without reusing the active engine for older samples', t => {
  const dom=new JSDOM(html,{runScripts:'outside-only'});
  const w=dom.window;
  t.after(()=>w.close());
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
  runInContext(instruments,dom.getInternalVMContext());
  const created='2026-12-30T02:34:19Z', earlier='2026-12-30T01:01:10Z';
  const data={
    engines:[{id:'strix-nixlab1214',label:'DeepSeek V4.1 Flash',status:'ready'}],
    models:[{providerId:'strix-nixlab1214',label:'DeepSeek V4.1 Flash',enabled:true,nodeIds:[]},
      {providerId:'cuda-glm',label:'GLM 5.3',enabled:true,nodeIds:[]},
      {providerId:'strix-qwen',label:'Gufo',model:'gufo',enabled:true,nodeIds:[]}],
    stats:{lastMeasured:{
      decode_tps:{value:47.1,source:'api',created,modelLabel:'DeepSeek V4.1 Flash'},
      prefill_tps:{value:1017.1,source:'api',created,modelLabel:'DeepSeek V4.1 Flash'},
      ttft_ms:{value:60330.7,source:'harness',created:earlier,modelLabel:'GLM 5.3'}}},
    speculative:{providerId:'strix-qwen',model:'gufo',observedAt:earlier,accepted:86,drafted:88,percent:97.7,status:'stale'}
  };
  const show=()=>w.ClassicHud.readings(data,'it',true,()=>{},()=>{});
  const get=(id:string)=>w.document.getElementById(id)!;
  show();
  assert.equal(get('active-model-title').textContent,'DS41 StrixFold');
  assert.equal(get('osc-decode-val').querySelector('small')?.textContent,'DS41 StrixFold');
  assert.equal(get('osc-acc-val').querySelector('small')?.textContent,'Q38FN Gufo');
  assert.equal(get('osc-prefill-val').firstChild?.textContent,'1017,1 tok/s');
  assert.match(get('wf-ttft-val').textContent!,/60,33 sGLM53 Maya/);
  assert.match(get('wf-ttft-val').title,/GLM 5.3.*Harness/);
  assert.doesNotMatch(get('wf-engine').textContent!,/Ultimo|DeepSeek|API|Harness/);
  data.stats.lastMeasured.prefill_tps.modelLabel='DeepSeek V4.1 Strata';
  delete data.stats.lastMeasured.decode_tps.modelLabel;
  show();
  assert.equal(get('osc-prefill-val').querySelector('small')?.textContent,'DS41 Strata');
  assert.equal(get('osc-decode-val').querySelector('small'),null);
  assert.doesNotMatch(get('osc-decode-val').title,/DeepSeek/);
});
