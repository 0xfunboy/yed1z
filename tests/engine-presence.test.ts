import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {JSDOM} from 'jsdom';
import {runInContext} from 'node:vm';
import {Application} from '../src/server.ts';
import {defaultConfig,type Config} from '../src/config.ts';
import {matchApiModel} from '../src/model-aliases.ts';

test('CUDA telemetry follows the resident Qwen4 route, keeps Qwen3.8 distinct and clears on loss of readiness',async t=>{
    const gpu='qwen4-35b-a3b-uncensored-gpu', previous='qwen4-35b-a3b-uncensored', other='qwen3.8-flash-next-iq3_s';
    let active=gpu;
    const server=createServer((_req,res)=>{
        res.writeHead(active ? 200 : 503,{'content-type':'application/json'});
        res.end(JSON.stringify({data:[{id:active}]}));
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const addr=server.address();assert(addr&&typeof addr!=='string');
    const base='http://127.0.0.1:'+addr.port;
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-qwen4-'));
    const preferred={providerId:'cuda-qwen4',model:gpu};
    const config:Config={...defaultConfig(),port:0,publicDashboard:true,nodes:[],targets:[],links:[],
        defaultConversationModel:preferred,defaultMissionPlanner:preferred,
        resourceGroups:[{id:'cuda3090-memory',label:'GPU',nodeIds:[],capacity:1}],
        providers:[gpu,other].map(model=>({
            id:model===gpu ? preferred.providerId : 'cuda-qwen',label:model,kind:'openai-compatible',tag:'local',inferenceDevice:'gpu',
            enabled:true,nodeIds:[],resourceGroupIds:['cuda3090-memory'],baseUrl:base+'/v1',
            models:[{model,label:model,contextWindow:32768,capabilities:['chat','tools'],aliases:model===gpu ? [previous,'mdl_old'] : undefined}],
            activation:{switchUrl:base+'/switch',modelsUrl:base+'/v1/models',expectedModel:model}
        }))};
    const app=new Application({directory,config});
    t.after(async()=>{await app.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(directory,{recursive:true,force:true});});
    const {user}=app.store.createUser('test','operator');
    app.catalog.seed(user);
    const state=app.bootstrap(user), route=state.models.find(m=>m.model===gpu)!;
    assert.equal(state.conversationDefaults?.preferredRouteId,route.id);
    assert.equal(state.defaultMissionPlannerRouteId,route.id);
    for (const alias of [previous,'mdl_old',gpu]) assert.deepEqual(matchApiModel(config,state.models,alias),[route]);
    const port=await app.listen();
    const telemetry=async()=>{
        while(app.samplingEngines)await new Promise(resolve=>setImmediate(resolve));
        await app.refreshEngines();
        const res=await fetch('http://127.0.0.1:'+port+'/api/telemetry');
        assert.equal(res.status,200);
        return (await res.json()).active_accelerator;
    };
    assert.equal(await telemetry(),gpu);
    active=other;
    assert.equal(await telemetry(),'qwen38-strata');
    active='';
    assert.equal(await telemetry(),null);
});

test('a failed shared catalog keeps its last dated identity out of active engines and renders the historical status in IT and EN',async t=>{
    let serving=true;
    const server=createServer((_req,res)=>{res.writeHead(serving?200:503,{'content-type':'application/json'});res.end(JSON.stringify({data:[{id:'qwen'}]}));});
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const addr=server.address();assert(addr&&typeof addr!=='string');
    const base='http://127.0.0.1:'+addr.port;
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-engine-presence-'));
    const config:Config={...defaultConfig(),nodes:[],resourceGroups:[],targets:[],links:[],providers:['deepseek','qwen'].map(id=>({
        id:'strix-'+id,label:id,kind:'openai-compatible',tag:'cluster',enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:id,label:id}],baseUrl:base+'/v1',
        activation:{switchUrl:base+'/switch',modelsUrl:base+'/v1/models',expectedModel:id},
    }))};
    const app=new Application({directory,config});
    t.after(async()=>{await app.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(directory,{recursive:true,force:true});});
    await app.refreshEngines();
    assert.deepEqual(app.activeEngines().map(e=>e.label),['qwen']);
    const before=app.publicDashboard().engines.find(e=>e.label==='qwen')!;
    assert.equal(before.status,'ready');assert.ok(before.readinessObservedAt);
    serving=false;await app.refreshEngines();
    const engines=app.publicDashboard().engines;
    assert.deepEqual(engines.map(e=>e.status),['unknown','unknown']);
    assert.deepEqual(app.activeEngines(),[]);
    assert.deepEqual(engines.find(e=>e.label==='qwen')?.lastReadiness,{status:'ready',observedAt:before.readinessObservedAt});
    const dom=new JSDOM('<span id="active-model-title"></span>',{runScripts:'outside-only'});
    t.after(()=>dom.window.close());
    runInContext((await (await import('esbuild')).build({entryPoints:['web/classic-hud.ts'],bundle:true,platform:'browser',format:'iife',globalName:'ClassicHud',target:'es2022',write:false})).outputFiles[0].text,dom.getInternalVMContext());
    const w=dom.window;
    for(const [lang,marker] of [['en','Last'],['it','Ultimo']]) {
        w.ClassicHud.readings({engines},lang,true,()=>{},()=>{});
        assert.match(w.document.querySelector('#active-model-title')!.getAttribute('title')!,new RegExp(marker+': qwen.*\\d{2}:\\d{2}:\\d{2}'));
        w.ClassicHud.readings({engines:[before]},lang,false,()=>{},()=>{});
        assert.match(w.document.querySelector('#active-model-title')!.getAttribute('title')!,new RegExp(marker+': qwen.*\\d{2}:\\d{2}:\\d{2}'));
    }
});
