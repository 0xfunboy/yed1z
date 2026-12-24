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
    return { node, resident:node==='01-EVO-X3'?'strix-qwen':'none', guardActive:true, archiving:false,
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
        ...(pressure && node==='01-EVO-X3' ? {psiFull10:3.36,swapFreeKiB:1960000,availableKiB:12510000} : {})}));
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
