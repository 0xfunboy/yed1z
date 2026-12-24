import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { MAX_HTTP_BODY_BYTES } from '../src/server/http.ts';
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
    t.after(async () => {
        app.server.closeAllConnections();
        app.inferenceServer?.closeAllConnections();
        await app.close();
        await rm(directory,{recursive:true,force:true});
    });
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

test('both API listeners bound queued requests together, isolate controls and other users and recover from cancellations', {timeout:8_000}, async t => {
    const {app,token,calls}=await fixture(t,0);
    const primary=await app.listen(), secondary=app.inferenceServer!.address();
    assert(secondary && typeof secondary!=='string');
    const held=await app.scheduler.acquire(['shared-gpu'],new AbortController().signal);
    const headers={'content-type':'application/json',authorization:'Bearer '+token};
    const base='http://127.0.0.1:'+primary;
    const cancel=new AbortController();
    const pending=Array.from({length:8},(_,i)=>fetch('http://127.0.0.1:'+(i%2 ? primary : secondary.port)+'/v1/chat/completions',{
        method:'POST', headers, signal:cancel.signal,
        body:JSON.stringify({messages:[{role:'user',content:'Queued.'}],stream:i%2===0})
    }).catch(error=>error.name));
    const bound=AbortSignal.timeout(4000);
    const until=async (n:number)=>{
        while(app.scheduler.queue.length!==n) {
            bound.throwIfAborted();
            await delay(5);
        }
    };
    try {
        await until(8);
        const busy=await fetch(base+'/v1/responses',{method:'POST',headers,body:JSON.stringify({model:'qwen',input:'Busy'})});
        assert.equal(busy.status,429);
        assert.equal(busy.headers.get('retry-after'),'5');
        const error=await busy.json();
        assert.equal(error.code,'INGRESS_BUSY');
        assert.equal(error.error.type,'rate_limit_error');
        const other=app.store.createUser('Other operator','operator');
        app.catalog.seed(other.user);
        const independent=await fetch(base+'/v1/chat/completions',{method:'POST',
            headers:{...headers,authorization:'Bearer '+other.token},
            body:JSON.stringify({model:'qwen',messages:[{role:'user',content:'Other user.'}],routing:{maxWaitMs:0}})});
        assert.equal(independent.status,503);
        assert.equal((await independent.json()).code,'QUEUE_TIMEOUT');
        assert.equal((await fetch(base+'/api/auth/verify',{method:'POST',headers,body:'{}'})).status,200);
        assert.equal((await fetch(base+'/api/conversations/missing/messages',{method:'POST',headers,body:'{}'})).status,404);
        assert.equal((await fetch(base+'/v1/models',{headers})).status,200);
        assert.deepEqual(calls,[]);
        cancel.abort();
        assert.deepEqual(await Promise.all(pending),Array(8).fill('AbortError'));
        await until(0);
        held();
        assert.equal((await chat(secondary.port,token)).status,200);
        assert.deepEqual(calls,['qwen']);
    } finally {cancel.abort();held();}
});

test('declared and chunked data share a pre-parse budget that survives slow uploads and is released on disconnect', {timeout:8_000}, async t => {
    const {app,token,calls}=await fixture(t,0);
    const port=await app.listen(), secondary=app.inferenceServer!.address();
    assert(secondary && typeof secondary!=='string');
    const headers={'content-type':'application/json',authorization:'Bearer '+token};
    const url='http://127.0.0.1:'+port+'/v1/chat/completions';
    const pending=[];
    for(let i=0;i<2;i++) {
        const received=once(app.server,'request');
        const upload=request(url,{method:'POST',headers:{...headers,'content-length':MAX_HTTP_BODY_BYTES}});
        upload.on('error',()=>{});
        upload.write('{');
        const [incoming]=await received;
        pending.push({upload,closed:new Promise(resolve=>incoming.socket.once('close',resolve))});
        t.after(()=>upload.destroy());
    }
    const probe=async (length?:number)=>{
        const upload=request(url,{method:'POST',headers:{...headers,...(length ? {'content-length':length}:{'transfer-encoding':'chunked'})}});
        const reply=once(upload,'response');
        upload.write('{');
        try {
            const [response]=await reply;
            response.resume();
            return response.statusCode;
        } finally {upload.destroy();}
    };
    assert.equal(await probe(MAX_HTTP_BODY_BYTES+1),413);
    assert.equal(await probe(),429);
    assert.equal((await chat(secondary.port,token)).status,429);
    assert.deepEqual(calls,[]);
    for(const {upload,closed} of pending) {
        upload.destroy();
        await closed;
    }
    assert.equal((await chat(secondary.port,token)).status,200);
    assert.deepEqual(calls,['qwen']);
});

test('rejects deeply nested JSON without penalizing punctuation in a prompt or leaking request slots', async t => {
    const {app,token,calls}=await fixture(t,0);
    const port=await app.listen();
    const post=(body:string)=>fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{
        method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body,
    });
    for(let i=0;i<10;i++) assert.equal((await post('{"test":'+'['.repeat(500)+']'.repeat(500)+'}')).status,413);
    assert.equal((await post(JSON.stringify({messages:[{role:'user',content:'"{['.repeat(500)}]}))).status,200);
    assert.deepEqual(calls,['deepseek']);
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
