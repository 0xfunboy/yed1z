import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNodeBridge, type NodeBridgeOptions } from '../src/node-bridge.ts';
import { NodeAdmission } from '../src/node-admission.ts';
import { NodeSupervisor } from '../src/node-supervisor.ts';
import { NodePressureGuard, type NodePressureSample } from '../src/node-pressure.ts';
import { sampleProviderLoad } from '../src/routing/load-observation.ts';

const token = 'fixture-node-only-'.repeat(2);
const adminToken = 'fixture-control-only-'.repeat(2);
const groupIds = ['strix01-memory','strix02-memory'];
const GiB = 1024*1024;
function fixture(t:test.TestContext, upstream:string) {
    const dir = mkdtempSync(path.join(tmpdir(),'node-protection-'));
    t.after(() => rmSync(dir,{recursive:true,force:true}));
    const marker = path.join(dir,'invoked');
    const resources = groupIds.map(id=>({id,capacity:1}));
    const mounts = ['strix-qwen','strix-nixlab1214'];
    const options:NodeBridgeOptions = {
        token, adminToken, kind:'openai', upstream, inferenceResources:groupIds,
        engineMounts:Object.fromEntries(mounts.map(id => [id,{upstream,resources:groupIds}])),
        lifecycleActions:Object.fromEntries(mounts.map(id => [id,{
            kind:'recipe', argv:['/usr/bin/touch',marker], cwd:dir,resources:groupIds,
            readiness:{expectedModel:id,modelsUrl:upstream+'/models'}
        }])),
        admission:{statePath:path.join(dir,'state.sqlite'),resources},
        pressureGuard:{profile:'dual-strix-v1',release:{cwd:dir,argv:[process.execPath,'-e',
            "if (!process.env.YED1Z_ADMITTED_JOB || process.env.YED1Z_ADMITTED_ACTION!=='pressure-release' || !process.env.YED1Z_ADMITTED_GENERATION) process.exit(1); require('fs').writeFileSync(process.argv[1],'ok')", marker]}}
    };
    return {options,marker};
}
function sample(node:NodePressureSample['node']):NodePressureSample {
    return { node, resident:node==='01-COMPUTE'?'strix-qwen':'none', guardActive:true, archiving:false,
        cooldownSeconds:0, availableKiB:116*GiB, freeKiB:110*GiB, cmaFreeKiB:0, swapFreeKiB:8*GiB,
        gpuActiveKiB:0, normalReserveKiB:10*GiB, psiFull10:0, cpuMilliC:38000 };
}
async function listen(t:test.TestContext, server:Server) {
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    t.after(()=>new Promise<void>(r=>{server.closeAllConnections();server.close(()=>r());}));
    const address=server.address();assert.ok(address && typeof address!=='string');return 'http://127.0.0.1:'+address.port;
}
function inference(base:string, id:string, model='strix-qwen') {
    return fetch(base+'/engines/strix-qwen/v1/chat/completions',{method:'POST',
        headers:{authorization:'Bearer '+token, 'x-yed1z-job-id':id},body:JSON.stringify({model})});
}

test('guarded bridge never dispatches into pressure and projects capacity zero to the scheduler', async t=>{
    let calls=0, pressure=true;
    let metrics='llamacpp:requests_processing 1\nllamacpp:requests_deferred 0';
    const upstream=await listen(t,createServer((req,res)=>{
        if(req.url==='/metrics') { res.end(metrics);return; }
        calls++;
        res.setHeader('X-Yed1z-Not-Dispatched','next');
        res.end(JSON.stringify({choices:[{finish_reason:'stop'}]}));
    }));
    const {options,marker}=fixture(t,upstream+'/v1');
    const guard = new NodePressureGuard(async node=>JSON.stringify({...sample(node),
        ...(pressure && node==='01-COMPUTE' ? {psiFull10:3.36,swapFreeKiB:1960000,availableKiB:12510000} : {})}));
    const server = createNodeBridge(options,guard);
    const base=await listen(t,server);
    const denied=await inference(base,'blocked');
    assert.equal(denied.status,503);
    assert.equal(denied.headers.get('x-yed1z-not-dispatched'),'blocked');
    assert.equal((await denied.json()).admitted,false);
    assert.equal(server.admission.get('blocked')?.status,'failed');
    assert.equal(server.admission.snapshot().uncertainRequests,0);
    const key='YED1Z_TEST_STRIX_KEY';
    process.env[key]=token;
    t.after(()=>{delete process.env[key];});
    const load=await sampleProviderLoad({id:'s',loadProbe:{kind:'json',capacity:1,secretEnv:key,url:base+'/load'}},AbortSignal.timeout(2000));
    assert.equal(load.status,'busy');
    assert.equal(load.capacity,0);
    assert.match(load.reason,/Memoria/);
    const refused=await fetch(base+'/node/v1/lifecycle/strix-nixlab1214',{method:'POST',headers:{authorization:'Bearer '+adminToken,
        'x-yed1z-node-generation':'1','x-yed1z-job-id':'switch'}});
    assert.equal(refused.status,503);
    assert.equal((await refused.json()).operationId,'switch');
    assert.equal(server.admission.get('switch')?.lifecycleAction,'strix-nixlab1214');
    assert.equal(existsSync(marker),false);
    assert.equal((await inference(base,'mismatch','strix-nixlab1214')).status,400);
    assert.equal((await fetch(base+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+token},body:'{}'})).status,400);
    pressure=false;
    assert.equal((await inference(base,'external')).status,503);
    metrics='llamacpp:requests_processing 0';
    assert.equal((await inference(base,'missing')).status,503);
    metrics+='\nllamacpp:requests_deferred 0';
    const next=await inference(base,'next');
    assert.equal(next.status,200);
    assert.equal(next.headers.get('x-yed1z-not-dispatched'),null);
    await next.text();
    assert.equal(calls,1); // No upstream contact during a refusal.
    assert.equal(server.admission.get('next')?.status,'completed');
});
test('a pressure check holds both slots, a later generation fences dispatch', async t=>{
    let calls=0;
    const upstream=await listen(t,createServer((_req,res)=>{calls++;res.end();}));
    const {options}=fixture(t,upstream+'/v1');
    const begun=Promise.withResolvers<void>(), finish=Promise.withResolvers<void>();
    const server=createNodeBridge(options,new NodePressureGuard(async node=>{
        begun.resolve(); await finish.promise;
        return JSON.stringify(sample(node));
    }));
    const base=await listen(t,server);
    const first=inference(base,'first');
    await begun.promise;
    assert.equal((await inference(base,'second')).status,503);
    assert.equal(server.admission.snapshot().activeRequests,1);
    const owner=new NodeAdmission(options.admission!.statePath,options.admission!.resources);
    t.after(()=>owner.close());
    finish.resolve();
    assert.equal((await first).status,409);
    assert.equal(owner.snapshot().uncertainRequests,1);
    assert.equal(calls,0);
});
test('pressure release only runs after sustained pressure on an idle pair and commits a durable cooldown', async t=>{
    const {options,marker}=fixture(t,'http://127.0.0.1');
    const config=options.admission!;
    const admission=new NodeAdmission(config.statePath,config.resources);
    t.after(()=>admission.close());
    const guard=new NodePressureGuard(async node=>JSON.stringify({...sample(node),availableKiB:5*GiB,...(existsSync(marker)?{resident:'none'}:{})}));
    const supervisor=new NodeSupervisor(admission,options.pressureGuard!,guard);
    let elapsed=0;
    t.mock.method(performance,'now',()=>elapsed);
    await supervisor.tick();
    assert.equal(existsSync(marker),false);
    const running=admission.begin({kind:'inference',requestDigest:'a'.repeat(64)}).job;
    elapsed=6000;
    await supervisor.tick();
    admission.settle(running.id,'uncertain');
    await supervisor.tick();
    assert.equal(existsSync(marker),false);
    admission.reconcile(running.id,{actor:'test',outcome:'failed',executorStopped:true,evidence:'fixture stopped',expectedGeneration:1});
    elapsed=12000;
    await supervisor.tick();
    assert.equal(existsSync(marker),true);
    assert.equal(admission.jobs('completed')[0].lifecycleAction,'pressure-release');
    supervisor.close();
    admission.close();
    const restarted=new NodeAdmission(config.statePath,config.resources);
    t.after(()=>restarted.close());
    const healthy=new NodePressureGuard(async node=>JSON.stringify(sample(node)));
    const resumed=new NodeSupervisor(restarted,options.pressureGuard!,healthy);
    assert.equal((await resumed.observe()).reason,'PRESSURE_RECOVERY');
});
test('an incomplete or parallel domain is rejected before opening its journal', t=>{
    const {options}=fixture(t,'http://127.0.0.1');
    options.admission!.resources![0].capacity=2;
    assert.throws(()=>createNodeBridge(options),/Dominio/);
    assert.equal(existsSync(options.admission!.statePath!),false);
});

test('cold Qwen takes one leased recipe, explicit preflight veto is retryable, ambiguous failure stays fenced', async t=>{
    let ready=false;
    const upstream=await listen(t,createServer((_req,res)=>{
        res.end(JSON.stringify({data:ready?[{id:'strix-qwen'}]:[]}));
    }));
    const {options,marker}=fixture(t,upstream+'/v1');
    const recipe=options.lifecycleActions!['strix-qwen'];
    assert.equal(recipe.kind,'recipe');
    recipe.argv=[process.execPath,'-e','process.exit(75)'];
    recipe.readiness.pollMs=20;
    const guard = new NodePressureGuard(async node=>JSON.stringify({...sample(node),resident:'none'}));
    const server=createNodeBridge(options,guard);
    const base=await listen(t,server);
    const launch=(id:string)=>fetch(base+'/node/v1/lifecycle/strix-qwen',{method:'POST',
        headers:{authorization:'Bearer '+adminToken,'x-yed1z-node-generation':'1','x-yed1z-job-id':id}});
    const veto=await launch('veto');
    assert.equal(veto.status,503);
    assert.equal((await veto.json()).admitted,false);
    assert.equal(server.admission.get('veto')?.status,'failed');
    recipe.argv=[process.execPath,'-e',"const e=process.env;if(e.YED1Z_ADMITTED_JOB!=='lease' || e.YED1Z_ADMITTED_ACTION!=='strix-qwen' || e.YED1Z_ADMITTED_GENERATION!=='1')process.exit(1); require('fs').writeFileSync(process.argv[1],'ok')",marker];
    const watcher=setInterval(()=>{if(existsSync(marker)) ready=true;},5);
    const result=await launch('lease');
    clearInterval(watcher);
    assert.equal(result.status,200);
    assert.equal(server.admission.get('lease')?.status,'completed');
    ready=false;
    recipe.argv=[process.execPath,'-e','process.exit(1)'];
    const uncertain=await launch('ambiguous');
    assert.equal(uncertain.status,502);
    assert.equal(uncertain.headers.get('x-yed1z-not-dispatched'),null);
    assert.equal(server.admission.snapshot().uncertainRequests,1);
    assert.equal((await launch('no-replay')).status,423);
});

async function failedStartup(t:test.TestContext, guard:NodePressureGuard, target='strix-nixlab1214', exit=76) {
    const upstream = await listen(t,createServer((_req,res)=>res.end('{"data":[]}')));
    const {options} = fixture(t,upstream+'/v1');
    const recipe = options.lifecycleActions![target];
    assert.equal(recipe.kind,'recipe');
    recipe.argv = [process.execPath,'-e','process.exit('+exit+')'];
    const server = createNodeBridge(options,guard);
    const base = await listen(t,server);
    const headers = {authorization:'Bearer '+adminToken,'x-yed1z-node-generation':'1','x-yed1z-job-id':'cold'};
    const launch = () => fetch(base+'/node/v1/lifecycle/'+target,{method:'POST',headers});
    return {options,server,base,headers,launch};
}

test('confirmed DeepSeek shutdown records a terminal failure and restart-safe cooldown under the original lease', async t=>{
    const seen:string[] = [];
    const begun = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    const guard = new NodePressureGuard(async (node,proof)=>{
        if (proof) {
            seen.push(node);
            begun.resolve();
            await finish.promise;
        }
        return JSON.stringify({...sample(node),resident:'none',
            ...(proof && {unitsStopped:true,listenersClear:true,cooldownSeconds:600})});
    });
    const {options,server,base,headers,launch} = await failedStartup(t,guard);
    const pending = launch();
    await begun.promise;
    assert.equal((await inference(base,'cannot-race')).status,503);
    assert.equal(server.admission.snapshot().admissionRevision,1);
    assert.equal(server.admission.get('cold')?.status,'running');
    const before = Date.now();
    finish.resolve();
    const response = await pending;
    assert.equal(response.status,503);
    assert.equal(response.headers.get('x-yed1z-not-dispatched'),null);
    assert.deepEqual(seen,['01-COMPUTE','02-COMPUTE','01-COMPUTE','02-COMPUTE']);
    const result = await response.json();
    assert.equal(result.error.code,'NODE_START_FAILED_STOPPED');
    assert.equal(result.terminationConfirmed,true);
    assert.equal(result.admitted,undefined);
    assert.equal(result.operationId,'cold');
    assert.equal(result.job.status,'failed');
    assert.equal(result.job.httpStatus,503);
    assert.equal(result.job.reason,result.error.code);
    assert.equal(result.job.lifecycleAction,'strix-nixlab1214');
    assert.deepEqual(result.job.resources,groupIds);
    const receipt = await (await fetch(base+'/node/v1/jobs/cold',{headers})).json();
    assert.deepEqual(receipt,{job:result.job,generation:1});
    assert.equal((await launch()).status,409);
    const state = await (await fetch(base+'/load',{headers})).json();
    assert.equal(state.uncertainRequests,0);
    assert.equal(state.activeRequests,0);
    assert.equal(state.capacity,0);
    assert.equal(state.pressure.reason,'PRESSURE_RECOVERY');
    const resume = server.admission.pressureCooldownUntil();
    assert.ok(resume >= before + 600000 && resume <= Date.now() + 600000);
    const restarted = new NodeAdmission(options.admission!.statePath,options.admission!.resources);
    t.after(()=>restarted.close());
    assert.equal(restarted.pressureCooldownUntil(),resume);
    assert.deepEqual(restarted.get('cold'),result.job);
    assert.equal((await fetch(base+'/node/v1/jobs/cold',{headers})).status,409);
});

test('a different recipe, generic process error, timeout or returning listener preserves quarantine', async t=>{
    for (const [target,exit,expected] of [['strix-qwen',76,0],['strix-nixlab1214',1,0],['strix-nixlab1214',76,4]] as const) {
        let probes = 0;
        const guard = new NodePressureGuard(async (node,proof)=>{
            if (proof) probes++;
            return JSON.stringify({...sample(node),resident:'none',unitsStopped:true,listenersClear:probes !== 4});
        });
        const {server,launch} = await failedStartup(t,guard,target,exit);
        const response = await launch();
        assert.equal(response.status,502);
        assert.equal((await response.json()).terminationConfirmed,undefined);
        assert.equal(probes,expected);
        assert.equal(server.admission.get('cold')?.status,'uncertain');
        assert.equal(server.admission.pressureCooldownUntil(),0);
    }
    let probes = 0;
    const guard = new NodePressureGuard(async (node,proof)=>{
        if (proof) probes++;
        return JSON.stringify({...sample(node),resident:'none',unitsStopped:true,listenersClear:true});
    });
    const {options,server,launch} = await failedStartup(t,guard);
    const recipe = options.lifecycleActions!['strix-nixlab1214'];
    assert.equal(recipe.kind,'recipe');
    recipe.argv = [process.execPath,'-e',"process.on('SIGTERM',()=>process.exit(76));setInterval(()=>{},1000)"];
    recipe.readiness.timeoutMs = 200;
    assert.equal((await launch()).status,502);
    assert.equal(server.admission.get('cold')?.status,'uncertain');
    assert.equal(probes,0);
});

test('a cancellation or new owner during shutdown verification cannot release the lease', async t=>{
    for (const cancel of [true,false]) {
        const begun = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
        const guard = new NodePressureGuard(async (node,proof)=>{
            if (proof) { begun.resolve(); await finish.promise; }
            return JSON.stringify({...sample(node),resident:'none',unitsStopped:true,listenersClear:true});
        });
        const {options,server,base,headers,launch} = await failedStartup(t,guard);
        const pending = launch();
        await begun.promise;
        let owner = server.admission;
        if (cancel) {
            const response = await fetch(base+'/node/v1/jobs/cold/cancel',{method:'POST',headers});
            assert.equal((await response.json()).terminationConfirmed,false);
        } else {
            owner = new NodeAdmission(options.admission!.statePath,options.admission!.resources);
            t.after(()=>owner.close());
        }
        finish.resolve();
        const response = await pending;
        assert.equal(response.status,cancel ? 502 : 409);
        assert.equal((await response.json()).terminationConfirmed,undefined);
        assert.equal(owner.get('cold')?.status,'uncertain');
        assert.equal(owner.pressureCooldownUntil(),0);
    }
});

test('shutdown settlement rejects an inference, a different admission revision or an already quarantined receipt', t=>{
    const {options} = fixture(t,'http://127.0.0.1');
    const state = new NodeAdmission(options.admission!.statePath,options.admission!.resources);
    t.after(()=>state.close());
    const requestDigest = 'b'.repeat(64);
    const run = state.begin({kind:'inference',requestDigest}).job;
    const revision = state.snapshot().admissionRevision;
    assert.throws(()=>state.failStoppedStartup(run,revision),{code:'NODE_FENCED'});
    assert.equal(state.get(run.id)?.status,'running');
    state.settle(run.id,'completed');
    const startup = state.begin({kind:'lifecycle',lifecycleAction:'strix-nixlab1214',requestDigest}).job;
    assert.throws(()=>state.failStoppedStartup(startup,revision),{code:'NODE_FENCED'});
    state.settle(startup.id,'uncertain');
    assert.throws(()=>state.failStoppedStartup(startup,state.snapshot().admissionRevision),{code:'NODE_FENCED'});
    assert.equal(state.get(startup.id)?.status,'uncertain');
    assert.equal(state.pressureCooldownUntil(),0);
});

test('warm distributed inference checks both native counters before a single SSE dispatch', async t=>{
    let queued=1, posts=0;
    const upstream=await listen(t,createServer((req,res)=>{
        if(req.url==='/metrics') { res.end('tensorfold:requests_running 0\ntensorfold:requests_waiting '+queued);return; }
        posts++;
        res.setHeader('content-type','text/event-stream');
        res.end('data: [DONE]\n\n');
    }));
    const {options}=fixture(t,upstream+'/v1');
    const guard = new NodePressureGuard(async node=>JSON.stringify({...sample(node),resident:'strix-nixlab1214'}));
    const server=createNodeBridge(options,guard);
    const base=await listen(t,server);
    const run=()=>fetch(base+'/engines/strix-nixlab1214/v1/chat/completions',{method:'POST',
        headers:{authorization:'Bearer '+token},body:JSON.stringify({model:'strix-nixlab1214',stream:true})});
    assert.equal((await run()).status,503);
    queued=0;
    assert.equal(await (await run()).text(),'data: [DONE]\n\n');
    assert.equal(server.admission.jobs('completed').length,1);
    assert.equal(posts,1);
});

test('cold reserve veto is durable and never invokes the recipe twice or freezes the domain',async t=>{
    const guard = new NodePressureGuard(async node => JSON.stringify({...sample(node),resident:'none'}));
    const {options,server,base,headers,launch}=await failedStartup(t,guard,'strix-nixlab1214',77);
    const refusal=await launch();
    assert.equal(refusal.status,503);
    assert.equal(refusal.headers.get('retry-after'),'120');
    const data=await refusal.json();
    assert.equal(data.error.code,'NODE_COLD_RESERVE');
    assert.equal(data.admitted,false);
    assert.equal(data.operationId,'cold');
    assert.equal(server.admission.get('cold')?.reason,'NODE_COLD_RESERVE');
    const load=await (await fetch(base+'/load',{headers})).json();
    assert.equal(load.capacity,1);
    assert.equal(load.pressure.coldStartDeferred,true);
    assert.equal(load.uncertainRequests,0);
    const recipe=options.lifecycleActions!['strix-nixlab1214'];
    assert.equal(recipe.kind,'recipe');
    recipe.argv=[process.execPath,'-e','process.exit(1)'];
    const retry=await fetch(base+'/node/v1/lifecycle/strix-nixlab1214',{method:'POST',headers:{...headers,'x-yed1z-job-id':'again'}});
    assert.equal((await retry.json()).error.code,'NODE_COLD_RESERVE');
    assert.equal(server.admission.snapshot().uncertainRequests,0);
    const restarted=new NodeAdmission(options.admission!.statePath,options.admission!.resources);
    t.after(()=>restarted.close());
    assert.equal(restarted.coldStartDeferred(),true);
    assert.equal(restarted.pressureCooldownUntil(),0);
});
