import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Application} from '../src/server.ts';
import {defaultConfig} from '../src/config.ts';
import {hash,id,now} from '../src/util.ts';
import type {Conversation,Project} from '../src/contracts.ts';
import {installedMedia,type MediaDefinition} from '../src/media/catalog.ts';
import type {Worker} from '../src/media/worker.ts';
import {Scheduler} from '../src/scheduler.ts';

const source='https://huggingface.co/example/model',revision='a'.repeat(40);
const model:MediaDefinition={
    id:'test-render',name:'Render',revision,source,code_commit:revision,types:['image.generate','image.edit','image.texture'],
    license:'fixture',node:'EVO02',vram_mb:2048,weights:[{source,revision,file:'weights',sha256:'f'.repeat(64)}]
};
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const result={outputs:[{name:'example.png',base64:png}],metrics:{peak_vram_mb:23},host:{gpu:'fixture',driver:'fixture',cuda:null}};
const fixture=async(t:TestContext,worker:Worker)=>{
    const directory=mkdtempSync(join(tmpdir(),'yed1z-media-'));
    const registryFile=join(directory,'verified.json');
    const publish=(models:MediaDefinition[])=>writeFileSync(registryFile,JSON.stringify({models:models.map(m=>({...m,verified:true}))}),{mode:0o600});
    publish([model]);
    const options={directory,staticDir:directory,config:{...defaultConfig(),providers:[],port:0,resourceGroups:[],targets:[]},
        media:{worker,registry:installedMedia(registryFile)}};
    const app=new Application(options);
    const {user,token}=app.store.createUser('Operator','admin');
    const project=app.store.put<Project>('project',{id:id('p'),ownerId:user.id,memberIds:[],name:'Project',description:'',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=()=>app.store.put<Conversation>('conversation',{id:id('c'),ownerId:user.id,projectId:project.id,title:'A',messages:[],createdAt:now(),updatedAt:now()});
    const c=chat(),port=await app.listen();
    let closed=false;
    const close=async()=>{if(!closed)await app.close();closed=true;};
    t.after(async()=>{await close();rmSync(directory,{recursive:true,force:true});});
    const api=(path='',method='GET',body?:unknown,key=token)=>fetch('http://127.0.0.1:'+port+'/api/media'+path,{
        method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const request={type:'image.generate' as const,seed:0,prompt:'An original floating island',conversationId:c.id};
    return {api,app,c,chat,request,user,publish,options,close};
};

test('authenticated media API persists a private manifest, validates downloads and refreshes the pinned registry',async t=>{
    const f=await fixture(t,async(data,_,progress)=>{progress(38);assert.equal(data.seed,0);return result;});
    const {api,app,request}=f;
    const response=await api('','POST',request);
    assert.equal(response.status,202);
    const {job_id:key}=await response.json();
    const path='/'+key;
    const manifest=await (await api(path)).json();
    assert.equal(manifest.status,'succeeded');
    assert.equal(manifest.progress,100);
    assert.equal(manifest.metrics.peak_vram_mb,23);
    assert.equal(manifest.outputs[0].sha256,hash(Buffer.from(png,'base64')));
    assert.equal(manifest.model.weights.length,1);
    assert.equal((await (await api(path+'/preview/example.png')).json()).base64,png);
    assert.equal(Buffer.from(await (await api(path+'/files/example.png')).arrayBuffer()).toString('base64'),png);
    assert.equal((await api(path+'/files/different.png')).status,404);
    const other=app.store.createUser('Other','admin');
    assert.equal((await api(path,'GET',undefined,other.token)).ok,false);
    assert.deepEqual((await (await api('','GET',undefined,other.token)).json()).jobs,[]);
    const edit={...request,type:'image.edit',inputJobId:key};
    assert.equal((await api('','POST',{...edit,conversationId:f.chat().id})).ok,false);
    assert.equal((await api('','POST',edit)).status,202);
    assert.equal((await api('','POST',{...request,type:'image.texture',width:512,height:1024})).status,400);
    f.publish([{...model,id:'new-render'}]);
    assert.deepEqual((await (await api()).json()).models.map(m=>m.id),['new-render']);
    assert.equal((await api('','POST',{...request,modelId:model.id})).status,409);
    assert.equal((await api(path,'DELETE')).status,200);
    assert.equal((await api(path)).status,404);
});

test('queued generation rechecks access and revision, cancellation holds worker until acknowledged',async t=>{
    let starts=0,stopped=false;
    const f=await fixture(t,async(_,signal,progress)=>{
        starts++;progress(55);
        await delay(5000,undefined,{signal}).catch(()=>{});
        await delay(10);stopped=true;
        return result;
    });
    const first=await (await f.api('','POST',f.request)).json();
    assert.equal((await (await f.api('/'+first.job_id)).json()).progress,55);
    const second=await (await f.api('','POST',f.request)).json();
    assert.equal(second.position,1);
    f.publish([{...model,revision:'b'.repeat(40)}]);
    const cancel=await f.api('/'+first.job_id+'/cancel','POST',{});
    assert.equal((await cancel.json()).status,'cancelled');
    assert.ok(stopped);
    assert.equal((await (await f.api('/'+second.job_id)).json()).status,'failed');
    assert.equal(starts,1);
    assert.equal(f.app.scheduler.inspect(['media:evo02']).activeCount,0);
    f.app.store.put('user',{...f.user,role:'viewer'});
    assert.equal((await f.api('','POST',f.request)).status,403);
    assert.equal((await f.api('/'+second.job_id)).status,403);
});

test('a chat tool receipt is idempotent and a coordinator restart never repeats a dispatched job',async t=>{
    let starts=0;
    const f=await fixture(t,async()=>{starts++;return result;});
    const input={...f.request,callId:'once',runId:'run'};
    const generate=()=>f.app.media!.generate(f.user,input,new AbortController().signal);
    const [a,b]=await Promise.all([generate(),generate()]);
    assert.equal(a.job_id,b.job_id);
    assert.equal(starts,1);
    const entry=f.app.store.require<any>('media-job',a.job_id);
    entry.job.status='running';
    f.app.store.put('media-job',entry);
    await f.close();
    const restored=new Application(f.options);
    try{
        await restored.listen();
        await delay(10);
        assert.equal(restored.media!.get(f.user,a.job_id).status,'failed');
        assert.equal(starts,1);
    }finally{await restored.close();}
});

test('Dual Strix permits resident Qwen beside media but fences a distributed switch and respects wait order',async()=>{
    const scheduler=new Scheduler(['01','02'].map(id=>({id,label:id,nodeIds:[id],capacity:1})));
    scheduler.pairWorker('02','worker','qwen');
    const sig=new AbortController().signal;
    const stopMedia=await scheduler.acquire(['worker'],sig);
    const chat=await scheduler.acquireAny([{id:'chat',provider:'qwen',groups:['01','02']}],sig);
    assert.deepEqual(scheduler.snapshot(),{'01':1,'02':1});
    let started=false;
    const switching=scheduler.acquire(['01','02'],sig).then(release=>{started=true;return release;});
    chat.release();
    await delay(5);
    assert.equal(started,false);
    stopMedia();
    const done=await switching;
    await assert.rejects(scheduler.acquire(['worker'],sig,{maxWaitMs:0}),{code:'QUEUE_TIMEOUT'});
    done();
    (await scheduler.acquire(['worker'],sig))();
});

test('media restores only undispatched standalone requests, never queued effects of an interrupted turn',async t=>{
    let starts=0;
    const f=await fixture(t,async()=>{starts++;return result;});
    const blocker=await f.app.scheduler.acquire(['media:evo02'],new AbortController().signal);
    const api=f.app.media!.submit(f.user,f.request);
    const tool=f.app.media!.submit(f.user,f.request,{callId:'once',runId:'closed-turn'});
    assert.equal(tool.position,2);
    await f.close();
    blocker();
    const restored=new Application(f.options);
    try{
        await restored.listen();
        await delay(15);
        assert.equal(restored.media!.get(f.user,api.job_id).status,'succeeded');
        const after=restored.media!.get(f.user,tool.job_id);
        assert.equal(after.status,'cancelled');
        assert.equal(after.position,undefined);
        assert.equal(starts,1);
    }finally{await restored.close();}
});

test('same-chat jobs can choose a specific generated image, and missing views fail closed',async t=>{
    const f=await fixture(t,async data=>{
        if(data.type==='image.edit'){
            assert.equal(data.inputs[0].name,'view-2.png');
            return result;
        }
        if(data.params.views===2)return {...result,outputs:[1,2].map(n=>({name:'view-'+n+'.png',base64:png}))};
        return result;
    });
    const run=(opts:Record<string,unknown>,id:string)=>f.app.media!.generate(f.user,{
        ...f.request,callId:id,runId:'sample',...opts
    },new AbortController().signal);
    const pair=await run({params:{views:2}},'pair');
    assert.equal(pair.outputs.length,2);
    const picked=await run({type:'image.edit',inputJobId:pair.job_id,inputIndex:1},'edit');
    assert.equal(picked.status,'succeeded');
    await assert.rejects(run({type:'image.edit',inputJobId:pair.job_id,inputIndex:2},'no-view'));
    assert.equal((await run({params:{views:3}},'missing')).status,'failed');
});

test('a long render pauses only implicit local waits and leaves user limits and cancellation intact',async()=>{
    const s=new Scheduler(['01','02'].map(id=>({id,label:id,nodeIds:[id],capacity:1})));
    s.pairWorker('02','worker','qwen');
    const signal=new AbortController().signal;
    const finish=await s.acquire(['worker'],signal,{auxiliaryWork:true});
    const options={maxWaitMs:25,pauseForWorker:true};
    const chat=s.acquire(['01','02'],signal,options);
    const stop=new AbortController();
    const cancelled=s.acquire(['01','02'],stop.signal,options);
    stop.abort();
    await assert.rejects(cancelled,{name:'AbortError'});
    await assert.rejects(s.acquire(['01','02'],signal,{maxWaitMs:40}),{code:'QUEUE_TIMEOUT'});
    assert.equal(s.inspect(['worker']).queueCount,1);
    finish();
    (await chat)();
    const busy=await s.acquire(['01'],signal);
    await assert.rejects(s.acquire(['01','02'],signal,options),{code:'QUEUE_TIMEOUT'});
    busy();
});

test('cold Dual Strix activation takes both domains and warm media respects pressure without blocking healthy Qwen',async t=>{
    const {createServer}=await import('node:http');
    const {MediaAdmission}=await import('../src/media/admission.ts');
    const f=await fixture(t,async()=>result);
    let warm=false,activated=0;
    let mode='healthy',samples=0;
    const server=createServer((request,response)=>{
        response.setHeader('content-type','application/json');
        if(request.url==='/load') {
            samples++;
            const blocked=mode==='blocked' || (mode==='after-activation' && warm);
            response.end(JSON.stringify(mode==='unknown' ? {} : {protocol:'yed1z-node/1',
                capacity:blocked?0:1,activeRequests:warm ? 1 : 0,uncertainRequests:mode==='uncertain'?1:0,
                pressure:blocked ? {ok:false,reason:'PRESSURE_THERMAL'} : {ok:true}}));
            return;
        }
        response.end(JSON.stringify({data:warm?[{id:'qwen38-uncensored-gufo'}]:[]}));
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    const address=server.address();
    assert.ok(address && typeof address==='object');
    const groups=['strix01-memory','strix02-memory'];
    const resourceGroups=groups.map(id=>({id,label:id,nodeIds:[id],capacity:1}));
    const scheduler=new Scheduler(resourceGroups);
    const provider={id:'strix-qwen',enabled:true,nodeIds:groups,resourceGroupIds:groups,
        activation:{nodeProtocol:true,expectedModel:'qwen38-uncensored-gufo',modelsUrl:'http://127.0.0.1:'+address.port+'/v1/models'}};
    const catalog={scheduler,store:f.app.store,config:{resourceGroups,providers:[provider]},
        activate:async()=>{
            assert.deepEqual(scheduler.inspect(groups).busyResourceIds,groups);
            activated++;warm=true;
        }} as unknown as Application['catalog'];
    const gate=new MediaAdmission(catalog,true);
    const signal=new AbortController().signal;
    const acquire=()=>gate.reserve(signal,{scope:{userId:f.user.id}},()=>{});
    await assert.rejects(gate.reserve(signal,{scope:{userId:f.user.id},priority:'background'},()=>{}),{code:'MEDIA_DEFERRED'});
    assert.equal(activated,0,'a plan must not switch engines or wake a cold pair');
    const cold=await acquire();
    assert.equal(activated,1);
    assert.deepEqual(scheduler.inspect(groups).busyResourceIds,groups);
    cold();
    const media=await acquire();
    assert.equal(activated,1);
    const chat=await scheduler.acquireAny([{id:'qwen',groups,provider:provider.id}],signal,{maxWaitMs:0});
    chat.release();
    await assert.rejects(scheduler.acquire(groups,signal,{maxWaitMs:0}),{code:'QUEUE_TIMEOUT'});
    media();
    // A resident dual engine can take the same runtime lock between two jobs,
    // including jobs with zero VRAM. Check again on each dispatch.
    warm=false;
    const dual=await scheduler.acquire(groups,signal);
    await assert.rejects(gate.reserve(signal,{scope:{userId:f.user.id},maxWaitMs:0},()=>{}),{code:'QUEUE_TIMEOUT'});
    assert.equal(activated,1);
    dual();
    const next=await acquire();
    assert.equal(activated,2);
    assert.deepEqual(scheduler.inspect(groups).busyResourceIds,groups);
    next();
    catalog.config.providers[0].loadProbe={kind:'json',url:'http://127.0.0.1:'+address.port+'/load'};
    for (mode of ['blocked','unknown','uncertain']) {
        const before=samples;
        await assert.rejects(acquire(),{code:'MEDIA_PRESSURE'});
        assert.equal(samples,before+1);
        assert.equal(scheduler.inspect([...groups,'media:evo02']).activeCount,0);
    }
    warm=false;
    mode='blocked';
    await assert.rejects(acquire(),{code:'MEDIA_PRESSURE'});
    assert.equal(activated,2,'no cold launch under pressure');
    mode='after-activation';
    await assert.rejects(acquire(),{code:'MEDIA_PRESSURE'});
    assert.equal(activated,3);
    assert.equal(scheduler.inspect([...groups,'media:evo02']).activeCount,0);
    mode='healthy';
    const running=await scheduler.acquireAny([{id:'qwen',groups,provider:provider.id}],signal);
    const alongside=await gate.reserve(signal,{scope:{userId:f.user.id},maxWaitMs:0},()=>{});
    alongside();
    running.release();
    provider.enabled=false;
    await assert.rejects(acquire(),{code:'MEDIA_CONFIG'});
    assert.equal(scheduler.inspect([...groups,'media:evo02']).activeCount,0);
});

test('a chat generator revocation during a queue wait stops the pending dispatch',async t=>{
    let starts=0;
    const f=await fixture(t,async()=>{starts++;return result;});
    const free=await f.app.scheduler.acquire(['media:evo02'],new AbortController().signal);
    let authorized=true;
    const job=f.app.media!.generate(f.user,{...f.request,callId:'pending',runId:'loses-access'},
        new AbortController().signal,()=>assert.ok(authorized));
    authorized=false;
    free();
    assert.equal((await job).status,'failed');
    assert.equal(starts,0);
});

test('executor errors give safe next steps without embedding remote diagnostics',async()=>{
    const {workerError}=await import('../src/media/worker.ts');
    assert.match(workerError('Use a visible sprite on a transparent PNG background\n'),/trasparente/);
    assert.match(workerError('Media inactivity timeout'),/avanzamento/);
    assert.match(workerError('Media execution timeout'),/12 ore/);
    assert.match(workerError('Model digest mismatch'),/versione/);
    assert.equal(workerError('Workflow failed\nprivate input'),workerError(''));
});
