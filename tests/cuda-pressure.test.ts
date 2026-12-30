import { test, type TestContext } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNodeBridge, type NodeBridgeOptions } from '../src/node-bridge.ts';
import { CudaPressureGuard, cudaPressure, cudaSwitchPressure } from '../src/cuda-pressure.ts';
import { gpuMemory, type CudaHardware } from '../src/cuda-hardware.ts';
import { NodeAdmission } from '../src/node-admission.ts';
import { CudaSupervisor } from '../src/cuda-supervisor.ts';
import { sampleProviderLoad } from '../src/routing/load-observation.ts';

const GiB=1024**2;
const sample='NVIDIA GeForce RTX 3090, 24576, 23924, 201, 453, 32, 0';
const model='qwen4-35b-a3b-uncensored-gpu', ds='deepseek-v4.1-flash-1214-maya-xs', glm='glm-5.3-flash';
function hw():CudaHardware {
    return {...gpuMemory(sample),node:'accelerator-llm',availableKiB:120*GiB,swapFreeKiB:8*GiB,psiFull10:0,normalReserveKiB:10*GiB,
        managedMiB:23906, recoverableKiB:2*GiB,resident:model,foreign:false};
}
test('CUDA counters separate a healthy preallocated 3090 from unavailable or conflicting measurements',()=>{
    for (const raw of [sample+'\n'+sample,sample.replace('201','N/A'),sample.replace('32','0'),sample.replace('201','2011'),sample.replace('3090','4090')])
        assert.throws(()=>gpuMemory(raw));
    assert.equal(cudaPressure(hw()),undefined);
    assert.equal(cudaPressure({...hw(),foreign:true}),'PRESSURE_CUDA_FOREIGN');
    assert.equal(cudaPressure({...hw(),freeMiB:40}),'PRESSURE_CUDA_VRAM');
    assert.equal(cudaPressure({...hw(),temperatureC:91}),'PRESSURE_CUDA_THERMAL');
    assert.equal(cudaPressure({...hw(),availableKiB:11*GiB,psiFull10:3.36}),'PRESSURE_PSI');
    assert.equal(cudaPressure({...hw(),normalReserveKiB:0}),'PRESSURE_RAM');
    assert.equal(cudaPressure({...hw(),availableKiB:15*GiB,swapFreeKiB:2*GiB}),'PRESSURE_SWAP');
    assert.equal(cudaSwitchPressure(hw()),undefined);
    assert.equal(cudaSwitchPressure({...hw(),availableKiB:50*GiB}),'PRESSURE_RAM');
    assert.equal(cudaSwitchPressure({...hw(),availableKiB:50*GiB},'llama'),undefined);
    assert.equal(cudaSwitchPressure({...hw(),availableKiB:15*GiB,recoverableKiB:103*GiB},'maya'),undefined);
    assert.equal(cudaSwitchPressure({...hw(),managedMiB:0}),'PRESSURE_CUDA_VRAM');
});

async function listen(t:TestContext,s:Server) {
    await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));
    t.after(()=>new Promise<void>(r=>{s.closeAllConnections();s.close(()=>r());}));
    const addr=s.address();assert.ok(addr && typeof addr==='object');
    return 'http://127.0.0.1:'+addr.port;
}
const token='access-test-'.repeat(4), admin='control-test-'.repeat(4), key='private-test-'.repeat(4);
const resources=['cuda3090-memory'];
async function suite(t:TestContext) {
    const dir=mkdtempSync(path.join(tmpdir(),'node-cuda-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const file=path.join(dir,'key');
    writeFileSync(file,key+'\n',{mode:0o600});
    const state={gpu:hw(),calls:0,switches:0,stops:0,slot:false,queue:0,reads:0,offline:false,broken:false};
    const engine=async (id:string)=>listen(t,createServer((req,res)=>{
        if (id===model && req.headers.authorization!=='Bearer '+key) {res.writeHead(401).end();return;}
        res.setHeader('content-type','application/json');
        if (req.url==='/v1/models') res.end(JSON.stringify({data:[{id:state.broken?'different':id}]}));
        else if(req.url==='/slots') res.end(JSON.stringify([{id:0,is_processing:state.slot,prompt:'fixture-never-exposed'}]));
        else if(req.url==='/v1/status') res.end(JSON.stringify({service:'maya',model:id,activity:{in_flight:0,queue:{waiting:state.queue}}}));
        else if(req.url==='/v1/chat/completions') {
            state.calls++;
            res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'ok'}}]}));
        } else res.writeHead(501).end();
    }));
    const control=await listen(t,createServer((req,res)=>{
        if(req.url==='/stop') {state.stops++;res.end('{"ok":true}');}
        else if(req.url==='/health') res.end('{"strata_state":"idle","active_model":null}');
        else {state.switches++;res.writeHead(409).end();}
    }));
    const portHolder=createServer();
    const port=Number(new URL(await listen(t,portHolder)).port);
    await new Promise<void>(r=>portHolder.close(()=>r()));
    const tokenEnv='CUDA_NATIVE_'+port;
    process.env[tokenEnv]=token;
    t.after(()=>{delete process.env[tokenEnv];});
    const options:NodeBridgeOptions={
        kind:'openai',upstream:'',token,adminToken:admin,
        nativeAdmission:{port,resources,tokenEnv,control:{healthUrl:control+'/health',models:[]}},
        admission:{statePath:path.join(dir,'node.sqlite'),resources:[{id:resources[0],capacity:1}]},
        inferenceResources:resources,pressureGuard:{profile:'rtx-3090-v1'},
        lifecycleActions:{stop:{kind:'stop',resources,spec:{healthUrl:control+'/health',url:control+'/stop'}}},
        engineMounts:{},modelUpstreams:{}
    };
    for(const [id,mount,name] of [[model,'qwen4','qwen4'],[glm,'maya','glm'],[ds,'deepseek1214','deepseek1214']]) {
        const upstream=await engine(id)+'/v1', modelsUrl=upstream+'/models';
        const modelsSecretFile=id===model?file:undefined;
        options.engineMounts![mount]={upstream,resources,secretFile:modelsSecretFile};
        if(id===glm) options.upstream=upstream;
        else options.modelUpstreams![id]=options.engineMounts![mount];
        options.lifecycleActions![name]={kind:'switch',resources,spec:{body:{model:name},expectedModel:id,modelsUrl,modelsSecretFile,switchUrl:control+'/switch'}};
        options.nativeAdmission!.control.models.push({aliases:[name],modelsUrl,modelsSecretFile,expected:id});
    }
    const hardware=async()=>{
        state.reads++;
        if(state.offline) throw new Error('test-private-error');
        return {...state.gpu};
    };
    return {options,hardware,state,control};
}
async function request(base:string,model:string,id:string,route='/v1/chat/completions',extra={}) {
    return fetch(base+route,{method:'POST',headers:{authorization:'Bearer '+token,'x-yed1z-job-id':id},body:JSON.stringify({model,...extra})});
}

test('CUDA bridge combines alias observations and rechecks direct and mounted inference after reservation',async t=>{
    const {state,options,hardware}=await suite(t);
    const bridge=createNodeBridge(options,undefined,hardware);
    const base=await listen(t,bridge);
    const samples=await Promise.all(Array.from({length:16},async()=>{
        const r=await fetch(base+'/load',{headers:{authorization:'Bearer '+token}});
        return r.json();
    }));
    assert.equal(state.reads,1);
    assert.ok(samples.every(s=>s.pressure.ok && s.capacity===1 && s.residentModel===model));
    assert.ok(!JSON.stringify(samples).includes('fixture-never-exposed'));
    const get=await fetch(base+'/engines/qwen4/v1/models',{headers:{authorization:'Bearer '+token}});
    assert.equal((await get.json()).data[0].id,model);
    for(const [i,route] of ['/v1/chat/completions','/engines/qwen4/v1/chat/completions'].entries()) {
        const r=await request(base,model,'qwen-'+i,route);
        assert.equal(r.status,200);await r.json();
    }
    assert.equal(state.calls,2);
    assert.equal((await request(base,ds,'wrong','/engines/qwen4/v1/chat/completions')).status,400);
    assert.equal((await request(base,model,'batch',undefined,{n:2})).status,400);
    state.slot=true;
    const r=await request(base,model,'busy');
    assert.equal(r.status,503);
    assert.equal(r.headers.get('x-yed1z-not-dispatched'),'busy');
    assert.equal((await r.json()).admitted,false);
    state.slot=false;
    state.gpu.foreign=true;
    assert.equal((await request(base,model,'foreign')).status,503);
    const seen=await sampleProviderLoad({id:'rtx',loadProbe:{kind:'json',pressureProfile:'rtx-3090-v1',url:base+'/load',secretEnv:options.nativeAdmission!.tokenEnv}},new AbortController().signal);
    assert.equal(seen.protection,'PRESSURE_CUDA_FOREIGN');
    assert.equal(seen.status,'busy');
    state.gpu.foreign=false;
    state.gpu.availableKiB=48*GiB;
    const refused=await fetch(base+'/node/v1/lifecycle/deepseek1214',{method:'POST',headers:{authorization:'Bearer '+admin,
        'x-yed1z-node-generation':String(bridge.admission.generation),'x-yed1z-job-id':'cold'},body:'{}'});
    assert.equal(refused.status,503);
    assert.equal((await refused.json()).admitted,false);
    assert.equal(state.switches,0);
    const probe={kind:'json',pressureProfile:'rtx-3090-v1',url:base+'/load',secretEnv:options.nativeAdmission!.tokenEnv} as const;
    const observe=(expectedModel:string)=>sampleProviderLoad({id:'rtx',loadProbe:probe,activation:{expectedModel}},new AbortController().signal);
    assert.equal((await observe(ds)).switchProtection,'PRESSURE_RAM');
    assert.equal((await observe(model)).status,'available');
    state.offline=true;
    const missing=await request(base,model,'unavailable');
    assert.equal(missing.status,503);
    assert.ok(!(await missing.text()).includes('test-private-error'));
    assert.equal(bridge.admission.snapshot().uncertainRequests,0);
    assert.equal(state.calls,2);
});

test('each Maya queue vetoes bypass even with idle slots, includes GLM on the default port',async t=>{
    const {state,options,hardware}=await suite(t);
    const server=createNodeBridge(options,undefined,hardware);
    const base=await listen(t,server);
    for(const [id,mount] of [[glm,'maya'],[ds,'deepseek1214']]) {
        state.gpu.resident=id;
        state.queue=1;
        const denied=await request(base,id,'denied-'+mount);
        assert.equal(denied.status,503);
        assert.match(await denied.text(),/PRESSURE_CUDA_QUEUE/);
        state.queue=0;
        const ok=await request(base,id,'mounted-'+mount,'/engines/'+mount+'/v1/chat/completions');
        assert.equal(ok.status,200);await ok.text();
    }
    state.broken=true;
    assert.equal((await request(base,ds,'mismatch')).status,503);
    assert.equal(state.calls,2);
});
test('idle pressure release requires native receipt and independent proof the device was released',async t=>{
    const {state,options,hardware,control}=await suite(t);
    const admission=new NodeAdmission(options.admission!.statePath,options.admission!.resources);
    t.after(()=>admission.close());
    const guard=new CudaPressureGuard(options,hardware);
    const supervisor=new CudaSupervisor(admission,guard);
    let elapsed=0;
    t.mock.method(performance,'now',()=>elapsed);
    const stop={url:control+'/stop',healthUrl:control+'/health'};
    const native={delegate:()=>'mock',revoke:()=>{},confirmDelegate:async()=>{
        Object.assign(state.gpu,{managedMiB:0,usedMiB:18,freeMiB:24105,resident:null});
    }} as any;
    const tick=()=>supervisor.tick(native,stop);
    state.gpu.temperatureC=89;
    state.slot=true;
    await tick();elapsed+=5500;await tick();
    assert.equal(state.stops,0);
    state.slot=false;
    await tick();
    const job=admission.begin({kind:'inference',requestDigest:'0'.repeat(64)}).job;
    elapsed+=5500;await tick();
    assert.equal(state.stops,0);
    admission.settle(job.id,'completed');
    await tick();elapsed+=5500;await tick();
    assert.equal(state.stops,1);
    assert.equal((await supervisor.observe()).reason,'PRESSURE_RECOVERY');
    assert.equal(admission.jobs('completed')[0].lifecycleAction,'pressure-release');
    supervisor.close();
});
test('a late stop without physical release proof quarantines the GPU across restart',async t=>{
    const {state,options,hardware,control}=await suite(t);
    const db=options.admission!;
    const admission=new NodeAdmission(db.statePath,db.resources);
    const supervisor=new CudaSupervisor(admission,new CudaPressureGuard(options,hardware));
    let now=0;
    t.mock.method(performance,'now',()=>now);
    state.gpu.availableKiB=6*GiB;
    const native={delegate:()=>'mock',revoke:()=>{},confirmDelegate:async()=>{}} as any;
    const tick=()=>supervisor.tick(native,{url:control+'/stop',healthUrl:control+'/health'});
    await tick();now+=5000;await tick();now+=5000;await tick();
    assert.equal(state.stops,1);
    supervisor.close();admission.close();
    const restarted=new NodeAdmission(db.statePath,db.resources);
    t.after(()=>restarted.close());
    assert.equal(restarted.snapshot().uncertainRequests,1);
    assert.equal(restarted.snapshot().capacity,0);
});
test('a wrong admission group, endpoint or native target cannot open the CUDA journal',async t=>{
    const {options,hardware}=await suite(t);
    const bad=structuredClone(options);
    bad.engineMounts!.qwen4.upstream='http://example.invalid/v1';
    assert.throws(()=>createNodeBridge(bad,undefined,hardware));
    bad.engineMounts=options.engineMounts;
    bad.nativeAdmission!.control.models[0].expected='wrong-model';
    assert.throws(()=>createNodeBridge(bad,undefined,hardware));
    bad.nativeAdmission=options.nativeAdmission;
    bad.admission!.resources![0].capacity=2;
    assert.throws(()=>createNodeBridge(bad,undefined,hardware));
});
