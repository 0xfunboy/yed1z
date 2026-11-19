import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Application } from '../src/server.ts';
import { defaultConfig, loadConfig, type Config } from '../src/config.ts';

async function fixture(t: test.TestContext, listenerPort?: number, onGeneration?: (model:string) => Promise<void>) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-compat-port-'));
    const config: Config = {
        ...defaultConfig(), bind: '127.0.0.1', port: 0, nodes: [], targets: [], links: [],
        resourceGroups: [{id:'shared-gpu', label:'Fixture', nodeIds:[], capacity:1}],
        providers: ['qwen', 'deepseek'].map(model => ({
            id: 'engine-' + model, kind:'openai-compatible', label:model, enabled:true, baseUrl:'http://127.0.0.1:1/v1',
            tag:'local', nodeIds:[], resourceGroupIds:['shared-gpu'], models:[{model,label:model,capabilities:['chat']}],
        })),
        ...(listenerPort !== undefined ? {inferenceListener:{port:listenerPort,defaultChatModel:'qwen'},defaultChatModel:'deepseek'} : {}),
    };
    const calls: string[] = [];
    const app = new Application({directory, config, complete: async request => {
        calls.push(request.model.id);
        await onGeneration?.(request.model.id);
        return {text:request.model.id, toolCalls:[], finishReason:'stop', metrics:{totalMs:1,sources:{usage:'unknown',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}, quota:{state:'unknown',source:'unknown',observedAt:new Date().toISOString()}};
    }});
    const {user,token} = app.store.createUser('Operator','operator'); app.catalog.seed(user);
    t.after(async () => { await app.close(); await rm(directory,{recursive:true,force:true}); });
    return {app, token, calls, directory};
}

const chat = (port:number, key:string, model?:unknown) => fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
    method:'POST', headers:{'content-type':'application/json',authorization:'Bearer ' + key},
    body:JSON.stringify({model, messages:[{role:'user',content:'Return the model name.'}]}),
});

test('optional inference socket uses the same authorized catalogue and routes explicit and omitted chat models', async t => {
    const {app,token,calls} = await fixture(t,0);
    const primary = await app.listen();
    const secondaryAddress = app.inferenceServer!.address();
    assert(secondaryAddress && typeof secondaryAddress !== 'string');
    const secondary = secondaryAddress.port;
    assert.notEqual(secondary,primary);
    const get = (port:number, path:string, key?:string) => fetch('http://127.0.0.1:'+port+path, key ? {headers:{authorization:'Bearer '+key}} : {});
    assert.equal((await get(secondary,'/health')).status,200);
    for (const endpoint of ['/','/api/bootstrap','/api/switch']) assert.equal((await get(secondary,endpoint,token)).status,404);
    assert.equal((await get(secondary,'/v1/models')).status,401);
    assert.deepEqual(await (await get(primary,'/v1/models',token)).json(),await (await get(secondary,'/v1/models',token)).json());
    for (const [port,model,expected] of [[secondary,undefined,'qwen'],[secondary,'  ','qwen'],[secondary,'deepseek','deepseek'],[primary,undefined,'deepseek']] as const) {
        const response=await chat(port,token,model);assert.equal(response.status,200);
        assert.equal((await response.json()).choices[0].message.content,expected);
    }
    assert.equal((await chat(secondary,token,'does-not-exist')).status,404);
    assert.equal((await chat(secondary,token,null)).status,400);
    assert.deepEqual(calls,['qwen','qwen','deepseek','deepseek']);
});

test('requests from both sockets share a capacity-one physical resource through completion', async t => {
    const started=Promise.withResolvers<void>(), finish=Promise.withResolvers<void>();
    const {app,token,calls}=await fixture(t,0,async model=>{
        if(model==='qwen'){started.resolve();await finish.promise;}
    });
    const primary=await app.listen(), secondary=app.inferenceServer!.address();
    assert(secondary && typeof secondary!=='string');
    const qwen=chat(secondary.port,token);
    try {
        await started.promise;
        const deepseek=chat(primary,token,'deepseek');
        const timeout=AbortSignal.timeout(2000);
        while(!app.scheduler.inspect(['shared-gpu']).queueCount) {
            timeout.throwIfAborted();await new Promise(resolve=>setTimeout(resolve,5));
        }
        assert.deepEqual(calls,['qwen']);
        finish.resolve();
        assert.equal((await qwen).status,200);
        assert.equal((await deepseek).status,200);
        assert.deepEqual(calls,['qwen','deepseek']);
    } finally {finish.resolve();}
});

test('without optional configuration the primary still requires a model and no second socket is opened', async t => {
    const {app,token,calls} = await fixture(t);
    const primary=await app.listen();
    assert.equal(app.inferenceServer,undefined);
    assert.equal((await chat(primary,token)).status,400);
    assert.deepEqual(calls,[]);
});

test('an occupied secondary socket closes the primary listener before surfacing the bind failure', async t => {
    const occupied=createServer();
    await new Promise<void>(resolve=>occupied.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise<void>(resolve=>occupied.close(()=>resolve())));
    const address=occupied.address();assert(address && typeof address!=='string');
    const {app}=await fixture(t,address.port);
    await assert.rejects(app.listen(),{code:'EADDRINUSE'});
    assert.equal(app.server.listening,false);
    assert.equal(app.inferenceServer?.listening,false);
});

test('inference listener configuration rejects overlapping ports, invalid ports and blank selectors', async t => {
    const {directory} = await fixture(t), file=path.join(directory,'fixture.json');
    for(const bad of [{port:8081,defaultChatModel:'qwen'},{port:65536,defaultChatModel:'qwen'},{defaultChatModel:'qwen'},{port:18561,defaultChatModel:' '}]) {
        await writeFile(file,JSON.stringify({...defaultConfig(),inferenceListener:bad}));
        assert.throws(()=>loadConfig(file));
    }
    await writeFile(file,JSON.stringify({...defaultConfig(),inferenceListener:{port:18561,defaultChatModel:'qwen'}}));
    assert.equal(loadConfig(file).inferenceListener?.port,18561);
});
