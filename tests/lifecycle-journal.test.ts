import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.ts';
import { Catalog } from '../src/catalog.ts';
import { Scheduler } from '../src/scheduler.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { RouteRouter } from '../src/routing.ts';
import { LifecycleJournal, lifecycleJournal, lifecycleResources, recoverStoppedStartup } from '../src/lifecycle-journal.ts';
import { confirmedStrixStop } from '../src/adapters/lifecycle.ts';

async function listen(t:test.TestContext,server:Server){await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise<void>(r=>{server.closeAllConnections();server.close(()=>r());}));const a=server.address();assert.ok(a&&typeof a!=='string');return 'http://127.0.0.1:'+a.port;}

test('lifecycle uncertainty blocks another model on the same node, survives restart, and does not block disjoint hardware',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'yed1z-lifecycle-'));let store=new Store(directory);t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  const owner=store.createUser('owner','admin').user;
  const config={...defaultConfig(),nodes:[{id:'gpu',label:'gpu',kind:'cuda',capabilities:['inference']},{id:'other',label:'other',kind:'strix',capabilities:['inference']}],resourceGroups:[{id:'gpu',label:'gpu',nodeIds:['gpu'],capacity:1},{id:'other',label:'other',nodeIds:['other'],capacity:1}],providers:[{id:'engine',label:'engine',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',nodeIds:['gpu'],resourceGroupIds:['gpu'],enabled:true,models:[{model:'qwen',label:'qwen',capabilities:['chat']}]},{id:'alias',label:'alias',kind:'openai-compatible',baseUrl:'http://127.0.0.1:2/v1',nodeIds:['gpu'],resourceGroupIds:['gpu'],enabled:true,models:[{model:'deepseek',label:'deepseek',capabilities:['chat']}]},{id:'independent',label:'independent',kind:'openai-compatible',baseUrl:'http://127.0.0.1:3/v1',nodeIds:['other'],resourceGroupIds:['other'],enabled:true,models:[{model:'flash',label:'flash',capabilities:['chat']}]}]} as Config;
  let catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));catalog.seed(owner);
  const journal=lifecycleJournal(store),op=journal.begin({ownerId:owner.id,providerId:'engine',resources:lifecycleResources(config.providers[0],config)});
  journal.uncertain(op.id);
  const alias=catalog.models(owner).find(r=>r.providerId==='alias')!;
  const unavailable = new RouteRouter(catalog).availability(owner);
  assert.equal(unavailable.find(r=>r.routeId===alias.id)?.lifecycleUncertain,true);
  assert.equal(unavailable.filter(r=>r.lifecycleUncertain).length,2);
  await assert.rejects(new RouteRouter(catalog).reserve({user:owner,preferredRouteId:alias.id,purpose:'chat',signal:AbortSignal.timeout(1000)}),{code:'LIFECYCLE_UNCERTAIN'});
  const other=catalog.models(owner).find(r=>r.providerId==='independent')!;
  const lease=await new RouteRouter(catalog).reserve({user:owner,preferredRouteId:other.id,purpose:'chat',signal:AbortSignal.timeout(1000)});lease.release();
  store.close();store=new Store(directory);catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));
  await assert.rejects(new RouteRouter(catalog).reserve({user:owner,preferredRouteId:alias.id,purpose:'chat',signal:AbortSignal.timeout(1000)}),{code:'LIFECYCLE_UNCERTAIN'});
  assert.throws(()=>lifecycleJournal(store).reconcile(op.id,{outcome:'not_applied',actorId:owner.id,note:'engine checked idle',executorStopped:false}),{code:'LIFECYCLE_RECONCILIATION'});
  lifecycleJournal(store).reconcile(op.id,{outcome:'not_applied',actorId:owner.id,note:'engine process stopped and verified idle',executorStopped:true});
  assert.ok(new RouteRouter(catalog).availability(owner).every(r=>!r.lifecycleUncertain));
  const recovered=await new RouteRouter(catalog).reserve({user:owner,preferredRouteId:alias.id,purpose:'chat',signal:AbortSignal.timeout(1000)});recovered.release();
});

test('interrupted HTTP activation is persisted and cannot be blindly dispatched again',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'yed1z-lifecycle-http-')),store=new Store(directory);t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  let switches=0;
  const url=await listen(t,createServer((req,res)=>{res.setHeader('content-type','application/json');if(req.url==='/switch'){switches++;res.end('{"ok":true}');}else res.end('{"data":[]}');}));
  const owner=store.createUser('owner','admin').user;
  const config={...defaultConfig(),providers:[{id:'engine',label:'engine',kind:'openai-compatible',baseUrl:url+'/v1',nodeIds:['accelerator'],resourceGroupIds:['cuda3090-memory'],enabled:true,activation:{switchUrl:url+'/switch',body:{model:'qwen'},modelsUrl:url+'/v1/models',expectedModel:'qwen',timeoutMs:100},models:[{model:'qwen',label:'qwen',capabilities:['chat']}]}]} as Config;
  const catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));catalog.seed(owner);
  await assert.rejects(catalog.activate('engine',AbortSignal.timeout(2000)));
  assert.equal(switches,1);assert.equal(lifecycleJournal(store).list()[0].state,'uncertain');
  await assert.rejects(catalog.activate('engine',AbortSignal.timeout(2000)),{code:'LIFECYCLE_UNCERTAIN'});assert.equal(switches,1);
});

async function strixStartupFixture(t:test.TestContext, loseReply:boolean) {
  const directory = await mkdtemp(path.join(tmpdir(),'yed1z-strix-receipt-'));
  let store = new Store(directory);
  t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  const id = 'strix-nixlab1214', resources = ['strix01-memory','strix02-memory'];
  const secret = 'fixture-node-only-strix-recovery';
  const bridge = {
    posts:0, reads:0, savedGeneration:undefined as number|undefined, sentGeneration:'',
    generation:21, status:200, overrides:{} as Record<string,unknown>, unexpected:[] as string[]
  };
  const job = {id:'',generation:21,kind:'lifecycle',lifecycleAction:id,resources,status:'failed',
    httpStatus:503,reason:'NODE_START_FAILED_STOPPED'};
  const origin = await listen(t,createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if (req.method==='GET' && req.url==='/v1/models') return res.end('{"data":[]}');
    if (req.headers.authorization!=='Bearer '+secret) {res.statusCode=401;return res.end('{}');}
    if (req.method==='GET' && req.url==='/health')
      return res.end(JSON.stringify({protocol:'yed1z-node/1',durable:true,generation:21}));
    if (req.method==='POST' && req.url==='/node/v1/lifecycle/'+id) {
      bridge.posts++;
      job.id = String(req.headers['x-yed1z-job-id']);
      bridge.sentGeneration = String(req.headers['x-yed1z-node-generation']);
      bridge.savedGeneration = lifecycleJournal(store).list().find(op=>op.id===job.id)?.nodeGeneration;
      if (loseReply) return res.destroy();
      res.statusCode=503;
      return res.end(JSON.stringify({error:{code:job.reason},operationId:job.id,terminationConfirmed:true,job}));
    }
    if (req.method==='GET' && req.url==='/node/v1/jobs/'+job.id && req.headers['cache-control']==='no-store') {
      bridge.reads++;
      res.statusCode=bridge.status;
      return res.end(JSON.stringify({generation:bridge.generation,job:{...job,...bridge.overrides}}));
    }
    bridge.unexpected.push(req.method+' '+req.url);
    res.statusCode=404;res.end('{}');
  }));
  const activation = {switchUrl:origin+'/node/v1/lifecycle/'+id,modelsUrl:origin+'/v1/models',expectedModel:'deepseek',
    nodeProtocol:true,switchSecret:secret,timeoutMs:2500};
  const config = {...defaultConfig(),targets:[],providers:[{id,label:'DeepSeek',kind:'openai-compatible',enabled:true,
    nodeIds:['strix01','strix02'],resourceGroupIds:resources,baseUrl:origin+'/v1',activation,
    loadProbe:{kind:'json',url:origin+'/load',capacity:1,pressureProfile:'dual-strix-v1'},
    models:[{model:'deepseek',label:'DeepSeek',capabilities:['chat']}]}]} as Config;
  const catalog = new Catalog(store,config,new Scheduler(config.resourceGroups));
  catalog.seed(store.createUser('owner','admin').user);
  const restart = () => {
    store.close();
    store = new Store(directory);
    return new Catalog(store,config,new Scheduler(config.resourceGroups));
  };
  return {id,activation,catalog,bridge,restart};
}

test('a guarded DeepSeek 503 needs an authenticated terminal GET receipt in the generation saved before dispatch', async t=>{
  const {id,catalog,bridge} = await strixStartupFixture(t,false);
  await assert.rejects(catalog.activate(id,AbortSignal.timeout(4000)),{status:503,code:'NODE_START_FAILED_STOPPED'});
  const journal = lifecycleJournal(catalog.store), op = journal.list()[0];
  assert.equal(bridge.sentGeneration,'21');
  assert.equal(bridge.savedGeneration,21);
  assert.equal(op.nodeGeneration,21);
  assert.equal(op.state,'rolled_back');
  assert.equal(op.reconciliation?.actorId,'yed1z:dual-strix-v1');
  assert.equal(op.reconciliation?.executorStopped,true);
  journal.assertAvailable(op.resources);
  assert.equal(await recoverStoppedStartup(catalog,op.id,AbortSignal.timeout(1000)),false);
  assert.equal(bridge.reads,1);
  assert.equal(bridge.posts,1);
  assert.deepEqual(bridge.unexpected,[]);
});

test('a stopped claim in the POST body alone cannot clear quarantine and concurrent receipt reads settle it once', async t=>{
  const {id,catalog,bridge} = await strixStartupFixture(t,false);
  bridge.overrides={status:'uncertain'};
  await assert.rejects(catalog.activate(id,AbortSignal.timeout(4000)));
  const journal = lifecycleJournal(catalog.store), op = journal.list()[0];
  assert.equal(op.state,'uncertain');
  assert.equal(bridge.reads,1);
  bridge.overrides={};
  const recover = () => recoverStoppedStartup(catalog,op.id,AbortSignal.timeout(2000));
  const results = await Promise.all([recover(),recover()]);
  assert.deepEqual(results.sort(),[false,true]);
  assert.equal(journal.list()[0].state,'rolled_back');
  assert.equal(bridge.posts,1);
  assert.deepEqual(bridge.unexpected,[]);
});

test('a lost activation reply keeps both ranks quarantined across restart until a matching delayed receipt arrives', async t=>{
  const {id,catalog,activation,bridge,restart} = await strixStartupFixture(t,true);
  bridge.overrides={status:'running'};
  await assert.rejects(catalog.activate(id,AbortSignal.timeout(4000)),{code:'LIFECYCLE_UNCERTAIN', status:503});
  assert.equal(bridge.reads,1);
  assert.equal(bridge.savedGeneration,21);
  const resumed = restart();
  const journal = lifecycleJournal(resumed.store), op = journal.list()[0];
  assert.equal(op.nodeGeneration,21);
  assert.equal(op.state,'uncertain');
  await assert.rejects(resumed.activate(id,AbortSignal.timeout(1000)),{code:'LIFECYCLE_UNCERTAIN'});
  const recover = () => recoverStoppedStartup(resumed,op.id,AbortSignal.timeout(2000));
  bridge.overrides={};
  const endpoint = activation.switchUrl;
  activation.switchUrl = endpoint.replace(id,'strix-qwen');
  assert.equal(await recover(),false);
  assert.equal(await confirmedStrixStop(activation,op.id,21,AbortSignal.timeout(1000)),false);
  assert.equal(bridge.reads,1);
  activation.switchUrl = endpoint;
  bridge.generation=22;
  assert.equal(await recover(),false);
  bridge.generation=21;
  bridge.status=404;
  assert.equal(await recover(),false);
  bridge.status=200;
  for (const mismatch of [{generation:20},{id:'life_'+'a'.repeat(32)},{kind:'inference'},{lifecycleAction:'strix-qwen'},
    {status:'uncertain'},{status:'completed'},{reason:'NODE_BUSY'},{httpStatus:502},{resources:['strix01-memory']},
    {resources:['strix01-memory','cuda3090-memory']},{reconciliation:{executorStopped:true}}]) {
    bridge.overrides=mismatch;
    assert.equal(await recover(),false,JSON.stringify(mismatch));
    for (const group of ['group:strix01-memory','group:strix02-memory'])
      assert.throws(()=>journal.assertAvailable([group]),{code:'LIFECYCLE_UNCERTAIN'});
  }
  bridge.overrides={};
  assert.equal(await recover(),true);
  assert.equal(journal.list()[0].state,'rolled_back');
  journal.assertAvailable(op.resources);
  assert.equal(bridge.posts,1);
  assert.deepEqual(bridge.unexpected,[]);
});

test('a coordinator restart marks previously running lifecycle records uncertain before any new dispatch',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'yed1z-lifecycle-running-')),store=new Store(directory);t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  const journal=new LifecycleJournal(store);const op=journal.begin({ownerId:'owner',providerId:'engine',resources:['group:gpu']});
  const replacement=new LifecycleJournal(store);assert.equal(replacement.list()[0].state,'uncertain');
  assert.throws(()=>journal.complete(op.id),{code:'LIFECYCLE_FENCED'});
  assert.throws(()=>replacement.begin({ownerId:'other',providerId:'alias',resources:['group:gpu']}),{code:'LIFECYCLE_UNCERTAIN'});
});

test('a dashboard disconnect keeps the admitted bridge switch and its lease until the terminal receipt', async t => {
  const {Application}=await import('../src/server.ts');
  const {createNodeBridge}=await import('../src/node-bridge.ts');
  const directory=await mkdtemp(path.join(tmpdir(),'yed1z-dashboard-switch-'));
  const admin='node-admin-dashboard-test-123456789';
  const env='YED1Z_TEST_DASHBOARD_SWITCH';
  process.env[env]=admin;
  let release!: () => void, entered!: () => void;
  const seen=new Promise<void>(resolve=>{entered=resolve;});
  const held=new Promise<void>(resolve=>{release=resolve;});
  let ready=false, switches=0;
  const upstream=await listen(t,createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url!=='/switch') {res.end(JSON.stringify({data:ready?[{id:'qwen'}]:[]}));return;}
    switches++; entered();
    void held.then(()=>{ready=true;res.end('{"ok":true}');});
  }));
  const bridge=createNodeBridge({upstream,kind:'openai',token:'node-client-dashboard-123456789',adminToken:admin,
    admission:{statePath:path.join(directory,'node','admission.sqlite')},
    lifecycleActions:{qwen:{kind:'switch',spec:{switchUrl:upstream+'/switch',modelsUrl:upstream+'/v1/models',expectedModel:'qwen',timeoutMs:4000}}}});
  const origin=await listen(t,bridge), provider={
    id:'engine',label:'engine',kind:'openai-compatible' as const,baseUrl:upstream+'/v1',nodeIds:['accelerator'],resourceGroupIds:['cuda3090-memory'],enabled:true,
    activation:{switchUrl:origin+'/node/v1/lifecycle/qwen',body:{},modelsUrl:upstream+'/v1/models',expectedModel:'qwen',
      timeoutMs:4000,nodeProtocol:true,switchSecretEnv:env,targetId:'coordinator',recipeId:'qwen'},
    models:[{model:'qwen',label:'qwen',capabilities:['chat' as const]}]};
  const app=new Application({directory:path.join(directory,'coordinator'),config:{...defaultConfig(),port:0,
    targets:[{id:'coordinator',nodeId:'accelerator',kind:'local',workspaceRoot:directory,commands:[]}],providers:[provider]}});
  t.after(async()=>{release();await app.close();delete process.env[env];await rm(directory,{recursive:true,force:true});});
  const {user,token}=app.store.createUser('Operator','admin');app.catalog.seed(user);
  const endpoint='http://127.0.0.1:'+await app.listen();
  const browser=new AbortController();
  const client=fetch(endpoint+'/api/switch',{method:'POST',signal:browser.signal,body:JSON.stringify({providerId:provider.id}),
    headers:{authorization:'Bearer '+token,'content-type':'application/json'}}).catch(error=>error);
  await Promise.race([seen,new Promise((_,reject)=>{const timeout=setTimeout(()=>reject(new Error('Switch was not dispatched')),3000);timeout.unref();})]);
  const operation=lifecycleJournal(app.store).list()[0]!;
  browser.abort();
  assert.equal((await client).name,'AbortError');
  // Give the destroyed socket time to reach the coordinator and bridge.
  await new Promise(resolve=>setTimeout(resolve,35));
  assert.equal(lifecycleJournal(app.store).list()[0]?.state,'running');
  assert.equal(bridge.admission.get(operation.id)?.status,'running');
  assert.equal(app.scheduler.snapshot()['cuda3090-memory'],1);
  release();
  const timeout=AbortSignal.timeout(3000);
  while(lifecycleJournal(app.store).list()[0]?.state==='running' || app.scheduler.snapshot()['cuda3090-memory']!==0) {
    timeout.throwIfAborted();await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(lifecycleJournal(app.store).list()[0]?.state,'completed');
  assert.equal(bridge.admission.get(operation.id)?.status,'completed');
  assert.equal(switches,1);
});

test('cancelling a chat during a Dual Strix launch retains both leases until receipt and never generates', { timeout: 8000 }, async t => {
  const { Application } = await import('../src/server.ts');
  const { createNodeBridge } = await import('../src/node-bridge.ts');
  const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-chat-switch-'));
  const env = 'YED1Z_TEST_CHAT_SWITCH', admin = 'node-admin-chat-test-123456789';
  process.env[env] = admin;
  const entered = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
  let ready = false, switches = 0, inference = 0;
  const upstream = await listen(t, createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/switch') {
      switches++;
      entered.resolve();
      await finish.promise;
      ready = true;
      res.end('{"ok":true}');
    } else res.end(JSON.stringify({data: ready ? [{id:'deepseek'}] : []}));
  }));
  const readiness = { modelsUrl: upstream + '/v1/models', expectedModel: 'deepseek', timeoutMs: 4000 };
  const bridge = createNodeBridge({ upstream, kind:'openai', token:'node-client-chat-test-123456789', adminToken:admin,
    admission:{statePath:path.join(directory,'node','admission.sqlite')},
    lifecycleActions:{deepseek:{kind:'switch',spec:{...readiness,switchUrl:upstream+'/switch'}}} });
  const origin = await listen(t, bridge);
  const provider = { id:'strix-deepseek', label:'DeepSeek', kind:'openai-compatible' as const, tag:'local',
    baseUrl:origin+'/v1', nodeIds:['strix01','strix02'], resourceGroupIds:['strix01-memory','strix02-memory'], enabled:true,
    activation:{...readiness, switchUrl:origin+'/node/v1/lifecycle/deepseek', nodeProtocol:true, switchSecretEnv:env},
    models:[{model:'deepseek',label:'DeepSeek',capabilities:['chat' as const]}] };
  const app = new Application({ directory:path.join(directory,'coordinator'), config:{...defaultConfig(), port:0, targets:[], providers:[provider]},
    complete:async () => { inference++; throw new Error('Cancelled chat must not generate'); } });
  t.after(async () => { finish.resolve(); await app.close(); delete process.env[env]; await rm(directory,{recursive:true,force:true}); });
  const {user} = app.store.createUser('Operator','admin');
  app.catalog.seed(user);
  const routeId = app.catalog.models(user).find(route => route.providerId === provider.id)!.id;
  const createdAt = new Date().toISOString();
  app.store.put('project', {id:'p', name:'Strix', ownerId:user.id, memberIds:[], routes:{primary:routeId}, verifyRecipeIds:[], createdAt, updatedAt:createdAt});
  app.store.put('conversation', {id:'c', projectId:'p', ownerId:user.id, title:'Chat', messages:[], createdAt, updatedAt:createdAt});
  const run = app.orchestrator.start(user, 'c', {text:'Salve', routeId, mode:'chat'});
  const idle = app.orchestrator.idle(run.id);
  await Promise.race([entered.promise, idle.then(() => assert.fail('Unexpected end of chat: '+app.store.require<{error?:string}>('run',run.id).error))]);
  const journal = lifecycleJournal(app.store), operation = journal.list()[0]!;
  app.orchestrator.control(user, run.id, 'cancel');
  try {
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(journal.list()[0].state,'running');
    assert.equal(bridge.admission.get(operation.id)?.status,'running');
    for (const id of provider.resourceGroupIds) assert.equal(app.scheduler.snapshot()[id], 1);
  } finally { finish.resolve(); }
  await idle;
  assert.equal(app.store.require<{status:string}>('run',run.id).status,'cancelled');
  assert.equal(journal.list()[0].state,'completed');
  assert.equal(bridge.admission.get(operation.id)?.status,'completed');
  journal.assertAvailable(operation.resources);
  for (const id of provider.resourceGroupIds) assert.equal(app.scheduler.snapshot()[id], 0);
  assert.equal(switches,1);
  assert.equal(inference,0);
});

test('an aborted node preflight has not issued a switch and cannot strand a resource awaiting a missing receipt', async t => {
  const directory = await mkdtemp(path.join(tmpdir(),'yed1z-preflight-')), store = new Store(directory);
  t.after(async () => { store.close(); await rm(directory,{recursive:true,force:true}); });
  const request = new AbortController();
  let posts = 0;
  const origin = await listen(t, createServer((req,res) => {
    if (req.method === 'POST') posts++;
    if (req.url === '/health') request.abort(new Error('Cancelled before dispatch'));
    res.end('{"data":[]}');
  }));
  const provider = { id:'engine', label:'engine', kind:'openai-compatible' as const, enabled:true, baseUrl:origin+'/v1',
    nodeIds:['accelerator'], resourceGroupIds:['cuda3090-memory'],
    activation:{modelsUrl:origin+'/v1/models',expectedModel:'qwen',switchUrl:origin+'/node/v1/lifecycle/qwen',nodeProtocol:true} };
  const config = {...defaultConfig(), providers:[provider]};
  const owner = store.createUser('owner','admin').user;
  const catalog = new Catalog(store,config,new Scheduler(config.resourceGroups));
  catalog.seed(owner);
  await assert.rejects(catalog.activate(provider.id, request.signal), /Cancelled before dispatch/);
  assert.equal(posts, 0);
  assert.equal(lifecycleJournal(store).list()[0].state, 'not_applied');
  lifecycleJournal(store).assertAvailable(lifecycleResources(provider, config));
});

test('one lifecycle reconciliation checks the matching durable node receipt before clearing the coordinator',async t=>{
  const {createNodeBridge}=await import('../src/node-bridge.ts');
  const {reconcileLifecycleOperation}=await import('../src/lifecycle-journal.ts');
  const directory=await mkdtemp(path.join(tmpdir(),'yed1z-lifecycle-combined-')),store=new Store(path.join(directory,'coordinator'));t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  const owner=store.createUser('owner','admin').user,token='node-client-credential-1234567890',admin='node-admin-credential-123456789012';
  let switches=0;
  const upstream=await listen(t,createServer((req,res)=>{res.setHeader('content-type','application/json');if(req.url==='/switch'){switches++;res.end('{"ok":true}');}else res.end('{"data":[]}');}));
  const node=createNodeBridge({upstream,kind:'openai',token,adminToken:admin,admission:{statePath:path.join(directory,'node','admission.sqlite')},lifecycleActions:{qwen:{kind:'switch',spec:{switchUrl:upstream+'/switch',modelsUrl:upstream+'/v1/models',expectedModel:'qwen',timeoutMs:100}}}});
  const bridge=await listen(t,node);
  const env='YED1Z_TEST_NODE_CONTROL';process.env[env]=admin;t.after(()=>{delete process.env[env];});
  const config={...defaultConfig(),providers:[{id:'engine',label:'engine',kind:'openai-compatible',baseUrl:upstream+'/v1',nodeIds:['accelerator'],resourceGroupIds:['cuda3090-memory'],enabled:true,activation:{switchUrl:bridge+'/node/v1/lifecycle/qwen',body:{},modelsUrl:upstream+'/v1/models',expectedModel:'qwen',timeoutMs:1000,nodeProtocol:true,switchSecretEnv:env},models:[{model:'qwen',label:'qwen',capabilities:['chat']}]}]} as Config;
  const catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));catalog.seed(owner);
  await assert.rejects(catalog.activate('engine',AbortSignal.timeout(2000),undefined,{userId:owner.id}));
  const operation=lifecycleJournal(store).list()[0];assert.equal(operation.state,'uncertain');assert.equal(node.admission.get(operation.id)?.status,'uncertain');assert.equal(switches,1);
  const input={outcome:'not_applied' as const,actorId:owner.id,note:'engine process stopped and independently inspected idle',executorStopped:true};
  const wrong=config.providers[0].activation!.switchUrl;config.providers[0].activation!.switchUrl=bridge+'/node/v1/lifecycle/wrong';
  await assert.rejects(reconcileLifecycleOperation(catalog,operation.id,input,AbortSignal.timeout(2000)),{code:'LIFECYCLE_SOURCE_CHANGED'});
  assert.equal(lifecycleJournal(store).list()[0].state,'uncertain');config.providers[0].activation!.switchUrl=wrong;
  const result=await reconcileLifecycleOperation(catalog,operation.id,input,AbortSignal.timeout(2000));assert.equal(result.state,'not_applied');assert.equal(node.admission.get(operation.id)?.status,'cancelled');assert.equal(switches,1);
});

test('the legacy Qwen operator API waits, loads from standby and returns the same model after a node admission race', { timeout: 8000 }, async t => {
  const { Application } = await import('../src/server.ts');
  const { createNodeBridge } = await import('../src/node-bridge.ts');
  const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-legacy-cold-qwen-'));
  const model = 'qwen38-uncensored-gufo', token = 'node-qwen-test-client-1234567', admin = 'node-qwen-test-control-1234567';
  const secretEnv = 'YED1Z_TEST_QWEN_CLIENT', switchSecretEnv = 'YED1Z_TEST_QWEN_CONTROL';
  process.env[secretEnv] = token; process.env[switchSecretEnv] = admin;
  let ready = false, switches = 0, inference = 0;
  const upstream = await listen(t, createServer((req, res) => {
    if (req.url === '/v1/chat/completions') {
      inference++;
      res.writeHead(200, {'content-type':'text/event-stream'});
      res.end('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      return;
    }
    res.setHeader('content-type','application/json');
    if (req.url === '/switch') { switches++; ready = true; res.end('{"ok":true}'); }
    else res.end(JSON.stringify({data: [{id:ready ? model : 'deepseek'}]}));
  }));
  const node = createNodeBridge({ upstream, kind:'openai', token, adminToken:admin,
    admission:{statePath:path.join(directory,'node','admission.sqlite')},
    lifecycleActions: { qwen: {kind:'switch', spec:{switchUrl:upstream+'/switch',modelsUrl:upstream+'/v1/models',expectedModel:model,timeoutMs:4000}} } });
  const nodeUrl = await listen(t, node);
  const provider = { id:'strix-qwen',label:'Qwen',kind:'openai-compatible' as const,tag:'local',
    baseUrl:nodeUrl+'/v1',secretEnv,enabled:true,nodeIds:['strix01','strix02'],resourceGroupIds:['strix01-memory','strix02-memory'],
    activation:{ switchUrl:nodeUrl+'/node/v1/lifecycle/qwen',modelsUrl:upstream+'/v1/models',expectedModel:model,nodeProtocol:true,switchSecretEnv,timeoutMs:4000 },
    models:[{model,label:'Qwen',capabilities:['chat']}] };
  const app = new Application({ directory, config:{...defaultConfig(),port:0,providers:[provider],targets:[]} });
  t.after(async () => { await app.close(); await rm(directory,{recursive:true,force:true}); delete process.env[secretEnv]; delete process.env[switchSecretEnv]; });
  app.catalog.seed(app.store.createUser('Owner','admin').user);
  const operator = app.store.createUser('Legacy client fixture','operator');
  const origin = 'http://127.0.0.1:' + await app.listen(), headers = {authorization:'Bearer '+operator.token,'content-type':'application/json'};
  const catalogue = await (await fetch(origin+'/v1/models',{headers})).json();
  assert.ok(catalogue.data.some((entry:{id:string}) => entry.id === model));
  const external = node.admission.begin({kind:'inference',requestDigest:'0'.repeat(64)}).job;
  const reply = fetch(origin+'/v1/chat/completions',{method:'POST',headers,body:JSON.stringify({
    model,stream:true,messages:[{role:'user',content:'Reply OK'}] }), signal:AbortSignal.timeout(6000)});
  void reply.catch(() => {});
  const limit = AbortSignal.timeout(3000);
  try {
    while (!lifecycleJournal(app.store).list().some(operation => operation.state === 'not_applied')) {
      if (limit.aborted) {
        const early = await reply;
        assert.fail(`Node rejection was not recorded. HTTP ${early.status} ${await early.text()}`);
      }
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(switches,0);
    assert.equal(inference,0);
  } finally { node.admission.settle(external.id,'completed'); }
  const response = await reply, body = await response.text();
  assert.equal(response.status,200,body);
  assert.match(body, /"model":"qwen38-uncensored-gufo"/);
  assert.match(body, /"content":"OK"/);
  assert.match(body, /data: \[DONE\]/);
  assert.equal(switches,1);
  assert.equal(inference,1);
  assert.equal(lifecycleJournal(app.store).list()[0].state,'completed');
  assert.equal(node.admission.snapshot().uncertainRequests,0);
  // The resident model may change between Copilot calls. The JSON path must
  // perform the same cold launch without changing the configured public ID.
  ready = false;
  const json = await fetch(origin+'/v1/chat/completions',{method:'POST',headers,body:JSON.stringify({
    model, stream:false, messages:[{role:'user',content:'Reply OK'}] }),signal:AbortSignal.timeout(3000)});
  assert.equal(json.status,200);
  const result = await json.json();
  assert.equal(result.model,model);
  assert.equal(result.choices[0].message.content,'OK');
  assert.equal(switches,2);
  assert.equal(inference,2);
  assert.equal(node.admission.snapshot().uncertainRequests,0);
});

test('a refused stop has no effect, a dispatched stop observes idle even after a disconnect',async t=>{
  const {createNodeBridge}=await import('../src/node-bridge.ts');const {stopLifecycleOperation}=await import('../src/lifecycle-journal.ts');
  const directory=await mkdtemp(path.join(tmpdir(),'yed1z-stop-combined-')),store=new Store(path.join(directory,'coordinator'));t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  const owner=store.createUser('owner','admin').user,token='node-client-stop-test-1234567890',admin='node-admin-stop-test-123456789012';let stopped=false;
  const browser = new AbortController();
  const upstream = await listen(t,createServer((req,res) => {
    res.setHeader('content-type','application/json');
    if (req.url === '/stop') {
      browser.abort();
      stopped = true;
      res.end('{"ok":true}');
    } else res.end(JSON.stringify({strata_state:stopped?'idle':'running',active_model:stopped?null:'qwen'}));
  }));
  const node=createNodeBridge({upstream,kind:'openai',token,adminToken:admin,admission:{statePath:path.join(directory,'node','admission.sqlite')},lifecycleActions:{stop:{kind:'stop',spec:{url:upstream+'/stop',healthUrl:upstream+'/health'}}}});const bridge=await listen(t,node);
  const env='YED1Z_TEST_STOP_CONTROL';process.env[env]=admin;t.after(()=>{delete process.env[env];});
  const config={...defaultConfig(),providers:[{id:'engine',label:'engine',kind:'openai-compatible',baseUrl:upstream+'/v1',nodeIds:['accelerator'],resourceGroupIds:['cuda3090-memory'],enabled:true,activation:{modelsUrl:upstream+'/v1/models',expectedModel:'qwen',stop:{url:bridge+'/node/v1/lifecycle/stop',healthUrl:upstream+'/health',secretEnv:env,nodeProtocol:true}},models:[{model:'qwen',label:'qwen',capabilities:['chat']}]}]} as Config;
  const catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));catalog.seed(owner);
  const external = node.admission.begin({kind:'inference',requestDigest:'0'.repeat(64)}).job;
  await assert.rejects(stopLifecycleOperation(catalog,'engine',browser.signal,{userId:owner.id}), {code:'NODE_BUSY'});
  const refused = lifecycleJournal(store).list()[0];
  assert.equal(refused.state,'not_applied');
  assert.equal(node.admission.get(refused.id),undefined);
  assert.equal(stopped,false);
  node.admission.settle(external.id,'completed');
  await stopLifecycleOperation(catalog,'engine',browser.signal,{userId:owner.id});
  const operation=lifecycleJournal(store).list().find(entry => entry.id !== refused.id)!;
  assert.equal(operation.action,'stop');assert.equal(operation.state,'completed');assert.equal(node.admission.get(operation.id)?.status,'completed');assert.equal(stopped,true);
});

test('active CUDA config keeps its lifecycle credential private during journaled switch and stop', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-legacy-control-'));
  const store = new Store(directory);
  t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
  const binding = 'YED1Z_TEST_LEGACY_CUDA_LIFECYCLE';
  const token = 'configured-test-lifecycle-credential';
  process.env[binding] = token;
  t.after(() => { delete process.env[binding]; });
  const actions: string[] = [];
  let running = false;
  const upstream = await listen(t, createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST') {
      if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401).end('{}'); return; }
      actions.push(req.url!);
      running = req.url === '/switch';
      res.end('{"ok":true}');
    } else {
      assert.equal(req.headers.authorization, undefined);
      res.end(JSON.stringify(req.url === '/health'
        ? { strata_state: running ? 'running' : 'idle', active_model: running ? 'glm' : 'none' }
        : { data: running ? [{ id: 'glm-5.3-flash' }] : [] }));
    }
  }));
  const provider = { id: 'cuda-glm', label: 'GLM', kind: 'openai-compatible' as const, enabled: true,
    baseUrl: upstream + '/v1', nodeIds: ['accelerator'], resourceGroupIds: ['cuda3090-memory'],
    activation: { switchUrl: upstream + '/switch', modelsUrl: upstream + '/v1/models',
      expectedModel: 'glm-5.3-flash', lifecycleSecretEnv: binding,
      stop: { url: upstream + '/stop', healthUrl: upstream + '/health' } } };
  const config = { ...defaultConfig(), providers: [provider] };
  const owner = store.createUser('owner', 'admin').user;
  const catalog = new Catalog(store, config, new Scheduler(config.resourceGroups));
  catalog.seed(owner);
  const { stopLifecycleOperation } = await import('../src/lifecycle-journal.ts');
  await catalog.activate(provider.id, AbortSignal.timeout(2000), undefined, { userId: owner.id });
  await stopLifecycleOperation(catalog, provider.id, AbortSignal.timeout(2000), { userId: owner.id });
  assert.deepEqual(actions, ['/switch', '/stop']);
  const journal = lifecycleJournal(store).list();
  assert.equal(journal.length, 2);
  assert(journal.every(entry => entry.state === 'completed' && entry.ownerId === owner.id));
});
