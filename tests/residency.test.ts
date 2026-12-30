import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type Server } from 'node:http';
import { defaultConfig, type SeedProvider } from '../src/config.ts';
import { residencyFence, validateResidency } from '../src/residency.ts';
import { createNodeBridge } from '../src/node-bridge.ts';
import { ensureHttpEngine, LifecycleNotAdmitted } from '../src/adapters/lifecycle.ts';
import { Store } from '../src/store.ts';
import { Catalog } from '../src/catalog.ts';
import { Scheduler } from '../src/scheduler.ts';
import { RouteRouter } from '../src/routing.ts';
import type { Conversation, Project, Run, Telemetry } from '../src/contracts.ts';
import { id, now } from '../src/util.ts';

async function listen(t:test.TestContext,server:Server) {
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    t.after(()=>new Promise<void>(r=>{server.closeAllConnections();server.close(()=>r());}));
    const address=server.address();
    assert.ok(address && typeof address!=='string');
    return 'http://127.0.0.1:'+address.port;
}
async function cluster(t:test.TestContext) {
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-residency-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const admin='test-fixture-privileged-control-credential', token='test-fixture-inference-only-credential';
    const env='YED1Z_TEST_RESIDENCY_ADMIN';
    process.env[env]=admin;
    t.after(()=>{delete process.env[env];});
    let model='encoder', switches=0;
    const raw=await listen(t,createServer((req,res)=>{
        res.setHeader('content-type','application/json');
        if (req.url==='/v1/models') {res.end(JSON.stringify({data:[{id:model}]}));return;}
        if (req.method==='POST' && req.url==='/change') {model='chat';switches++;res.end('{"ok":true}');return;}
        if (req.method==='POST' && req.url==='/v1/chat/completions') {res.end(JSON.stringify({choices:[{message:{content:'ok'},finish_reason:'stop'}]}));return;}
        res.writeHead(404);res.end('{}');
    }));
    const group='cuda3090-memory', control=await listen(t,createNodeBridge({upstream:raw+'/v1',token,adminToken:admin,kind:'openai',
        admission:{statePath:path.join(root,'node.sqlite'),resources:[{id:group,capacity:1}]},lifecycleActions:{
            chat:{kind:'switch',resources:[group],spec:{modelsUrl:raw+'/v1/models',expectedModel:'chat',switchUrl:raw+'/change',timeoutMs:1000}}
        }}));
    const timeline=new Date().toISOString(), audit={at:timeline,expiresAt:new Date(Date.now()+100000).toISOString(),digest:'a'.repeat(64)};
    const config=defaultConfig();
    function source(id:string,service:'chat'|'embedding',priority:number):SeedProvider { return {
        id,label:id,kind:'openai-compatible',tag:'local',enabled:true,baseUrl:control+'/v1',nodeIds:['accelerator'],resourceGroupIds:[group],
        models:[{model:id,label:id,capabilities:['chat']}],activation:{expectedModel:id,modelsUrl:raw+'/v1/models',switchUrl:control+'/node/v1/lifecycle/'+id,nodeProtocol:true,switchSecretEnv:env,timeoutMs:1000},
        residency:{mode:'guarded',service,priority,evictable:service==='embedding',maxReloadMs:700,admissionAudit:{...audit},
            measured:{at:timeline,reloadMs:100,byGroupMiB:{[group]:{peak:100,reclaimFloor:80}}}}
    }; }
    const chat=source('chat','chat',50),encoder=source('encoder','embedding',1);config.providers=[chat,encoder];
    const sample:Telemetry={nodeId:'accelerator',status:'online',quality:'measured',observedAt:timeline,gpuMemoryTotalBytes:256*1048576,gpuMemoryUsedBytes:200*1048576};
    return {config, chat,encoder,sample,telemetry:new Map([['accelerator',sample]]),signal:AbortSignal.timeout(4000),getSwitches:()=>switches,control,token,root};
}
test('guarded residency requires dated admission, eligible service, load cost and physical free/reclaim measurements; explicit legacy activation still works',async t=>{
    const {chat,encoder,config,sample,telemetry,signal,getSwitches}=await cluster(t);
    const preflight=()=>residencyFence(chat,config,telemetry,signal);
    validateResidency(chat,config); validateResidency(encoder,config);
    chat.residency!.mode='observe';await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    chat.residency!.mode='guarded';encoder.residency!.evictable=false;await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    encoder.residency!.evictable=true;encoder.residency!.priority=80;await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    encoder.residency!.priority=1;encoder.residency!.measured!.reloadMs=900;await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    encoder.residency!.measured!.reloadMs=100;sample.gpuMemoryUsedBytes=250*1048576;await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    sample.gpuMemoryUsedBytes=200*1048576;sample.metricObservedAt={gpuMemoryUsedBytes:'2001-01-01'};await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    delete sample.metricObservedAt;const at=chat.residency!.admissionAudit!.expiresAt;chat.residency!.admissionAudit!.expiresAt='2001-01-01';await assert.rejects(preflight,{code:'RESIDENCY_WAIT'});
    chat.residency!.admissionAudit!.expiresAt=at;assert.equal(getSwitches(),0);
    const fence=await preflight();assert.ok(fence);
    await ensureHttpEngine({...chat.activation!,operationId:'fixture-success',residency:fence},signal);
    assert.equal(getSwitches(),1);
});
test('a second client accepted after telemetry invalidates the measured switch before dispatch',async t=>{
    const {chat,config,telemetry,signal,control,token,getSwitches}=await cluster(t);
    const fence=await residencyFence(chat,config,telemetry,signal);assert.ok(fence);
    const raced=await fetch(control+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({model:'encoder',messages:[{role:'user',content:'hello'}]})});
    assert.equal(raced.status,200);await raced.json();
    await assert.rejects(()=>ensureHttpEngine({...chat.activation!,residency:fence,operationId:'fixture-obsolete'},signal),LifecycleNotAdmitted);
    assert.equal(getSwitches(),0);
});
test('Auto uses an authorized resident alternative; pinned requests retain explicit activation; a cancelled wait has no effects',async t=>{
    const {chat,encoder,config,signal,getSwitches,root}=await cluster(t);
    chat.residency!.mode='observe';encoder.residency!.mode='observe';
    const store=new Store(path.join(root,'state'));t.after(()=>store.close());
    const user=store.createUser('member','admin').user;
    const catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));
    catalog.seed(user);const [cold,warm]=[chat,encoder].map(p=>catalog.models(user).find(m=>m.providerId===p.id)!);
    const router=new RouteRouter(catalog);
    const auto=await router.reserve({user,preferredRouteId:cold.id,alternativeRouteIds:[warm.id],strategy:'auto',signal});
    assert.equal(auto.provider.id,encoder.id);auto.release();
    const controller=new AbortController();
    const pending=router.reserve({user,preferredRouteId:cold.id,strategy:'auto',signal:controller.signal,waitForExternal:true,onQueued:()=>controller.abort()});
    await assert.rejects(pending);assert.equal(getSwitches(),0);
    const explicit=await router.reserve({user,preferredRouteId:cold.id,strategy:'pinned',signal});
    try {await catalog.activate(chat.id,signal,undefined,{userId:user.id,automaticSwitch:explicit.automaticSwitch});}
    finally {explicit.release();}
    assert.equal(getSwitches(),1);
});

test('a chat selection never authorizes a cold engine picked as a fallback or during handover',async t=>{
    const {chat,encoder,config,signal,getSwitches,root}=await cluster(t);
    chat.residency!.mode='observe';encoder.residency!.mode='observe';
    const store=new Store(path.join(root,'state'));t.after(()=>store.close());
    const user=store.createUser('Operator','admin').user;
    const catalog=new Catalog(store,config,new Scheduler(config.resourceGroups));
    catalog.seed(user);
    const [cold,warm]=[chat,encoder].map(p=>catalog.models(user).find(m=>m.providerId===p.id)!);
    const router=new RouteRouter(catalog);
    const request={user,purpose:'chat',strategy:'auto',explicitChatRouteId:warm.id,signal} as const;
    await assert.rejects(router.reserve({...request,preferredRouteId:warm.id,excludedAccountIds:new Set([warm.accountId]),
        alternativeRouteIds:[cold.id]}),{code:'RESIDENCY_WAIT'});
    await assert.rejects(router.reserve({...request,preferredRouteId:cold.id}),{code:'RESIDENCY_WAIT'});
    const fallback=await router.reserve({...request,explicitChatRouteId:cold.id,preferredRouteId:cold.id,
        excludedAccountIds:new Set([cold.accountId]),alternativeRouteIds:[warm.id]});
    try {
        assert.equal(fallback.route.id,warm.id);
        assert.equal(fallback.automaticSwitch,true);
    } finally {fallback.release();}
    assert.equal(getSwitches(),0);
});

for (const effort of [undefined,'low']) test('smart chat starts the explicitly selected standby engine with '+(effort ?? 'default')+' reasoning',async t=>{
    const {Application}=await import('../src/server.ts');
    const {config,chat,encoder,root,token,getSwitches}=await cluster(t);
    const env='YED1Z_TEST_RESIDENCY_CHAT';
    process.env[env]=token;t.after(()=>{delete process.env[env];});
    for (const p of config.providers) {
        p.residency!.mode='observe';
        p.secretEnv=env;
        p.models![0].contextWindow=32768;
    }
    chat.models![0].supportedReasoningEfforts=['none','low','high'];
    chat.models![0].reasoningEffortFormat='chat-completions';
    config.port=0;
    const app=new Application({config,directory:path.join(root,'app')});
    t.after(()=>app.close());
    const owner=app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const [cold,warm]=[chat,encoder].map(p=>app.catalog.models(owner.user).find(m=>m.providerId===p.id)!);
    const project=app.store.put<Project>('project',{id:id('prj'),ownerId:owner.user.id,memberIds:[],name:'Local inference',
        description:'',routes:{primary:warm.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const thread=app.store.put<Conversation>('conversation',{id:id('conv'),projectId:project.id,ownerId:owner.user.id,
        title:'Cold start',messages:[],createdAt:now(),updatedAt:now()});
    const port=await app.listen();
    const response=await fetch('http://127.0.0.1:'+port+'/api/conversations/'+thread.id+'/messages',{
        method:'POST',headers:{authorization:'Bearer '+owner.token,'content-type':'application/json'},
        body:JSON.stringify({text:'Spiegami la cache associativa.',mode:'chat',routeId:cold.id,reasoningEffort:effort,
            routing:{strategy:'auto',intentRouting:false,intelligent:{},maxWaitMs:1500}})
    });
    assert.equal(response.status,202);
    const {id:runId}=await response.json();
    await app.orchestrator.idle(runId);
    const run=app.store.require<Run>('run',runId);
    assert.equal(run.status,'succeeded',run.error);
    assert.ok(run.routing?.fallbackRouteIds.includes(warm.id));
    assert.equal(run.reasoningEffort,effort);
    assert.equal(run.tasks[0].routeId,cold.id);
    assert.equal(run.tasks[0].attempts?.length,1);
    assert.equal(getSwitches(),1);
});

test('public health and legacy telemetry do not infer a resident model from an idle shared bridge',async t=>{
    const {Application}=await import('../src/server.ts');
    const {config,chat,encoder,root,control,token}=await cluster(t);
    const env='YED1Z_TEST_RESIDENCY_LOAD';
    process.env[env]=token;t.after(()=>{delete process.env[env];});
    for (const p of config.providers) p.loadProbe={kind:'json',url:control+'/load',secretEnv:env,maxAgeMs:10000};
    config.port=0;config.publicDashboard=true;
    const app=new Application({config,directory:path.join(root,'app')});
    t.after(()=>app.close());const port=await app.listen(),url='http://127.0.0.1:'+port;
    await app.catalog.loadMonitor.sampleNow(config.providers,AbortSignal.timeout(3000));
    await app.refreshEngines();
    assert.equal(app.engineStatus(chat.id),'standby');assert.equal(app.engineStatus(encoder.id),'ready');
    assert.deepEqual(app.activeEngines().map(p=>p.providerId),[encoder.id]);
    assert.equal((await (await fetch(url+'/health')).json()).active_model,encoder.label);
    assert.deepEqual((await (await fetch(url+'/api/telemetry')).json()).activeEngines.map((p:{providerId:string})=>p.providerId),[encoder.id]);
    app.readiness.clear();
    assert.equal((await (await fetch(url+'/health')).json()).active_model,null);
});
