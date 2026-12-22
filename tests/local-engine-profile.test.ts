import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {conversationMessageChars} from '../src/message-limits.ts';
import {Application} from '../src/server.ts';
import {defaultConfig, type SeedProvider} from '../src/config.ts';
import type {ModelRoute} from '../src/contracts.ts';

test('manual Qwen4 messages use the qualified window, without extending unrelated or automatic routes',()=>{
    const route={providerId:'cuda-qwen4',model:'qwen4-35b-a3b-uncensored-gpu',contextWindow:106_496};
    assert.equal(conversationMessageChars(route),319_488);
    assert.equal(conversationMessageChars({...route,contextWindow:98_304}),294_912);
    assert.equal(conversationMessageChars({...route,contextWindow:106_495}),100_000);
    assert.equal(conversationMessageChars({...route,providerId:'other'}),100_000);
    assert.equal(conversationMessageChars({...route,model:'other'}),100_000);
    assert.equal(conversationMessageChars(),100_000);
    assert.equal(conversationMessageChars({...route,contextWindow:262_144}),786_432);
});

test('managed engine windows follow the actual profile across seed, discovery and operator edits',async t=>{
    const model='deepseek-v4.1-flash-1214-strixfold';
    const upstream=createServer((_req,res)=>{
        res.setHeader('content-type','application/json');
        res.end(JSON.stringify({data:[{id:model,context_length:1_048_576}]}));
    });
    await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));
    const addr=upstream.address();assert(addr && typeof addr!=='string');
    const baseUrl='http://127.0.0.1:'+addr.port+'/v1';
    const directory=await mkdtemp(join(tmpdir(),'yed1z-engine-'));
    const config=defaultConfig();
    config.port=0;
    const provider:SeedProvider={id:'strix-nixlab1214',label:'Nixlab',kind:'openai-compatible',tag:'cluster',
        enabled:true,nodeIds:[],resourceGroupIds:[],baseUrl,activation:{nodeProtocol:true,expectedModel:model,modelsUrl:baseUrl+'/models'},
        models:[{model,label:'Nixlab',aliases:[model,'nixlab-1214','mdl_previous'],contextWindow:131072,capabilities:['chat','tools'],
            supportedReasoningEfforts:['none','low','high'],reasoningEffortFormat:'chat-completions'}]};
    config.providers=[provider,{id:'local-encoder',label:'Encoder',kind:'openai-compatible',enabled:true,tag:'local',
        baseUrl,nodeIds:[],resourceGroupIds:[],models:[{model:'encoder',label:'Encoder',contextWindow:512,capabilities:['embedding']}]}];
    const app=new Application({directory,config});
    t.after(async()=>{await app.close();upstream.closeAllConnections();upstream.close();await rm(directory,{force:true,recursive:true});});
    const {user,token}=app.store.createUser('test','admin');
    app.catalog.seed(user);
    const get=()=>app.bootstrap(user).models.find(r=>r.model===model)!;
    const first=get();
    const profile=provider.models![0];
    profile.contextWindow=1_048_558;
    app.catalog.seed(user);
    const port=await app.listen();
    const request=(path:string,data?:object)=>fetch('http://127.0.0.1:'+port+path,{
        method:data?'PATCH':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:data?JSON.stringify(data):undefined});
    const patch=(window:number,route=first)=>request('/api/models/'+route.id,{contextWindow:window});
    const models=async()=>(await (await request('/v1/models')).json()).data;
    const discover=()=>app.catalog.discover(user,first.accountId,AbortSignal.timeout(3000));
    assert.equal(get().id,first.id);
    assert.equal(get().contextWindow,1_048_558);
    await discover();
    assert.equal(get().contextWindow,1_048_558);
    assert.equal(get().configuredContextWindow,1_048_558);
    assert.deepEqual(get().searchAliases,['nixlab-1214']);
    assert.deepEqual(get().supportedReasoningEfforts,['none','low','high']);
    const allLevels=['none','minimal','low','medium','high','xhigh','max'];
    profile.supportedReasoningEfforts=[...allLevels].reverse();
    app.catalog.seed(user);
    await discover();
    assert.deepEqual(get().supportedReasoningEfforts,allLevels);
    assert.deepEqual((await models()).find((r:ModelRoute)=>r.id===first.id).supported_reasoning_efforts,allLevels);
    assert.equal((await request('/api/models/'+first.id,{supportedReasoningEfforts:['high','low']})).status,200);
    app.catalog.seed(user);
    assert.deepEqual(get().supportedReasoningEfforts,['low','high']);
    const api=(await models()).find((r:ModelRoute)=>r.id===first.id);
    assert.equal(api.context_length,1_048_558);
    assert.deepEqual(api.capabilities,['chat','tools']);
    assert.ok(api.aliases.includes('mdl_previous'));
    assert.equal((await patch(1_048_576)).status,400);
    assert.equal((await patch(98304)).status,200);
    await discover();
    app.catalog.seed(user);
    assert.equal(get().contextWindow,98304);
    assert.equal((await models()).find((r:ModelRoute)=>r.id===first.id).context_length,98304);
    profile.contextWindow=65536;
    app.catalog.seed(user);
    assert.equal(get().contextWindow,65536);
    profile.contextWindow=1_048_558;
    app.catalog.seed(user);
    assert.equal(get().contextWindow,98304);
    assert.equal((await patch(1_048_558)).status,200);
    app.catalog.seed(user);
    assert.equal(get().contextWindow,1_048_558);
    const encoder=app.bootstrap(user).models.find(m=>m.model==='encoder')!;
    assert.equal((await patch(4096,encoder)).status,400);
    assert.equal((await patch(512,encoder)).status,200);
    const encoderApi=(await models()).find((r:ModelRoute)=>r.id===encoder.id);
    assert.deepEqual(encoderApi.endpoints,[]);
    assert.deepEqual(encoderApi.capabilities,['embedding']);
    assert.equal(encoderApi.context_length,512);
    app.store.put('model',{...get(),archived:true,enabled:false});
    app.catalog.seed(user);
    assert.equal(get().enabled,false);
});
