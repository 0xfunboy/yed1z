import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NodeAdmission } from '../src/node-admission.ts';
import { createNodeBridge } from '../src/node-bridge.ts';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const token = 'node-inference-fixture-1234567890', adminToken = 'node-control-fixture-123456789012';
const auth = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
const admin = { authorization: 'Bearer ' + adminToken, 'content-type': 'application/json', 'x-yed1z-node-generation': '1' };
async function directory(t: test.TestContext) { const root = await mkdtemp(path.join(tmpdir(), 'yed1z-node-admission-')); t.after(() => rm(root, { recursive: true, force: true })); return root; }
async function listen(t: test.TestContext, server: Server) {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
    const address = server.address(); assert.ok(address && typeof address !== 'string'); return 'http://127.0.0.1:' + address.port;
}
const done = 'data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
async function until(predicate: () => Promise<boolean>) { for (let i=0;i<100;i++) { if (await predicate()) return; await new Promise(r=>setTimeout(r,5)); } assert.fail('Condition did not become true.'); }

test('node admission is atomic across composite resources and lifecycle waits for every active reader', async t => {
    const state = new NodeAdmission(path.join(await directory(t), 'admission.sqlite'), [{ id:'strix1', capacity:2 }, { id:'strix2', capacity:2 }, { id:'cuda',capacity:1 }]);
    t.after(() => state.close());
    const a = state.begin({id:'a',kind:'inference',requestDigest:digest('a'),resources:['strix1','strix2']}).job;
    const b = state.begin({id:'b',kind:'inference',requestDigest:digest('b'),resources:['strix1','strix2']}).job;
    assert.throws(() => state.begin({id:'switch',kind:'lifecycle',requestDigest:digest('s'),resources:['strix1','strix2']}), {code:'NODE_BUSY'});
    assert.throws(() => state.begin({id:'over',kind:'inference',requestDigest:digest('o'),resources:['strix1']}), {code:'NODE_BUSY'});
    const cuda = state.begin({id:'cuda',kind:'inference',requestDigest:digest('c'),resources:['cuda']}).job;
    state.settle(a.id,'completed');
    assert.throws(() => state.begin({id:'switch',kind:'lifecycle',requestDigest:digest('s'),resources:['strix1','strix2']}), {code:'NODE_BUSY'});
    state.settle(b.id,'completed');
    const switching = state.begin({id:'switch',kind:'lifecycle',requestDigest:digest('s'),resources:['strix1','strix2']}).job;
    assert.throws(() => state.begin({id:'late',kind:'inference',requestDigest:digest('l'),resources:['strix2']}), {code:'NODE_BUSY'});
    state.settle(switching.id,'completed'); state.settle(cuda.id,'completed');
});

test('restart persists uncertainty, fences old controllers, and requires explicit proof before releasing only the affected resource', async t => {
    const file = path.join(await directory(t),'admission.sqlite'), resources=[{id:'gpu',capacity:1},{id:'other',capacity:1}];
    const old = new NodeAdmission(file,resources);
    const job = old.begin({id:'before-crash',kind:'inference',resources:['gpu'],requestDigest:digest('request')}).job;
    const replacement = new NodeAdmission(file,resources);
    t.after(() => { old.close(); replacement.close(); });
    assert.equal(replacement.generation,2);
    assert.equal(replacement.get(job.id)?.status,'uncertain');
    assert.throws(() => old.begin({id:'zombie',kind:'inference',resources:['gpu'],requestDigest:digest('z')}),{code:'NODE_FENCED'});
    assert.throws(() => old.settle(job.id,'completed'),{code:'NODE_FENCED'});
    assert.throws(() => replacement.begin({id:'new',kind:'inference',resources:['gpu'],requestDigest:digest('new')}),{code:'NODE_QUARANTINED'});
    assert.throws(() => replacement.begin({id:'stale',kind:'inference',resources:['other'],requestDigest:digest('stale'),expectedGeneration:1}),{code:'NODE_FENCED'});
    const independent = replacement.begin({id:'independent',kind:'inference',resources:['other'],requestDigest:digest('other')}).job;
    replacement.settle(independent.id,'completed');
    assert.throws(() => replacement.reconcile(job.id,{outcome:'cancelled',executorStopped:false,evidence:'engine inspected idle',actor:'operator',expectedGeneration:2}),{code:'NODE_RECONCILIATION'});
    replacement.reconcile(job.id,{outcome:'cancelled',executorStopped:true,evidence:'engine stopped; process reaped and ports idle',actor:'operator',expectedGeneration:2});
    assert.equal(replacement.get(job.id)?.reconciliation?.actor,'operator');
    const next = replacement.begin({id:'new',kind:'inference',resources:['gpu'],requestDigest:digest('new')}).job;
    replacement.settle(next.id,'completed');
    const replay = replacement.begin({id:job.id,kind:'inference',resources:['gpu'],requestDigest:digest('request')});
    assert.equal(replay.duplicate,true); assert.equal(replay.job.status,'cancelled');
    assert.throws(() => replacement.begin({id:job.id,kind:'inference',resources:['gpu'],requestDigest:digest('different')}),{code:'NODE_ID_CONFLICT'});
});

test('a disconnected client leaves inference running until its confirmed terminal receipt', async t => {
    let finish!: () => void, entered!: () => void, upstreamWork = false, mode:'wait'|'complete'='wait', visits=0;
    const started = new Promise<void>(r=>{entered=r;});
    const upstream=await listen(t,createServer((_req,res)=>{
        visits++; upstreamWork=true; res.writeHead(200,{'content-type':'text/event-stream'}); res.write('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
        if(mode==='complete'){upstreamWork=false;res.end(done);return;}
        finish=()=>{upstreamWork=false;res.end(done);}; entered();
    }));
    const node=createNodeBridge({upstream,kind:'openai',token,adminToken,admission:{statePath:path.join(await directory(t),'state.sqlite')}});
    const bridge=await listen(t,node);
    const controller=new AbortController();
    const pending=fetch(bridge+'/v1/chat/completions',{method:'POST',headers:{...auth,'x-yed1z-job-id':'first'},body:'{"model":"qwen"}',signal:controller.signal});
    await started;
    const first=await pending; const reading=first.text(); void reading.catch(()=>{});
    const busy=await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"next"}'});
    assert.equal(busy.status,503); assert.equal((await busy.json()).error.code,'NODE_BUSY'); assert.equal(visits,1);
    controller.abort(); await assert.rejects(reading);
    assert.equal(upstreamWork,true);
    assert.equal((await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"next"}'})).status,503);
    assert.equal(node.admission.get('first')!.status,'running');
    assert.equal(node.admission.snapshot().uncertainRequests,0);
    finish(); mode='complete';
    await until(async()=>node.admission.get('first')!.status==='completed');
    const next=await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:{...auth,'x-yed1z-job-id':'after-drain'},body:'{"model":"next"}'});
    assert.equal(next.status,200);await next.text();assert.equal(visits,2);
});

test('receipts persist before response completion and retrying one job id never dispatches again', async t => {
    let visits=0;
    const upstream=await listen(t,createServer((_req,res)=>{visits++;res.writeHead(200,{'content-type':'text/event-stream'});res.end(done);}));
    const bridge=await listen(t,createNodeBridge({upstream,kind:'openai',token,admission:{statePath:path.join(await directory(t),'state.sqlite')}}));
    const input={method:'POST',headers:{...auth,'x-yed1z-job-id':'stable-id'},body:'{"model":"qwen"}'};
    const first=await fetch(bridge+'/v1/chat/completions',input);assert.equal(first.headers.get('x-yed1z-job-id'),'stable-id');await first.text();
    const receipt=await (await fetch(bridge+'/node/v1/jobs/stable-id',{headers:auth})).json();
    assert.equal(receipt.job.status,'completed');assert.match(receipt.job.resultDigest,/^[a-f0-9]{64}$/);
    const retry=await fetch(bridge+'/v1/chat/completions',input);assert.equal(retry.status,409);assert.equal((await retry.json()).job.status,'completed');assert.equal(visits,1);
    const mismatch=await fetch(bridge+'/v1/chat/completions',{...input,body:'{"model":"changed"}'});assert.equal(mismatch.status,409);assert.equal((await mismatch.json()).error.code,'NODE_ID_CONFLICT');
});

test('disconnect during silent prefill keeps observing the engine before response headers', async t => {
    const entered = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    let upstreamClosed = false;
    const upstream = await listen(t, createServer(async (_req, res) => {
        res.once('close', () => { upstreamClosed = true; });
        entered.resolve();
        await finish.promise;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"choices":[{"message":{"content":"OK"},"finish_reason":"stop"}]}');
    }));
    const node = createNodeBridge({ upstream, kind: 'openai', token, timeoutMs: 3000 });
    const bridge = await listen(t, node);
    const controller = new AbortController();
    const pending = fetch(bridge + '/v1/chat/completions', { method:'POST', headers:{...auth,'x-yed1z-job-id':'prefill'},
        body:'{"model":"qwen"}', signal:controller.signal });
    try {
        await entered.promise;
        controller.abort();
        await assert.rejects(pending, {name:'AbortError'});
        await new Promise(resolve => setTimeout(resolve, 25));
        assert.equal(upstreamClosed, false);
        assert.equal(node.admission.get('prefill')!.status, 'running');
    } finally { finish.resolve(); }
    await until(async () => node.admission.get('prefill')!.status === 'completed');
    assert.equal(node.admission.snapshot().uncertainRequests, 0);
});

test('EOF without a terminal protocol marker and server errors keep the resource quarantined', async t => {
    const upstream=await listen(t,createServer((_req,res)=>{res.writeHead(200,{'content-type':'text/event-stream'});res.end('data: {"choices":[{"delta":{"content":"cut short"}}]}\n\n');}));
    const bridge=await listen(t,createNodeBridge({upstream,kind:'openai',token}));
    await (await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"qwen"}'})).text();
    const load=await (await fetch(bridge+'/load',{headers:auth})).json();assert.equal(load.uncertainRequests,1);assert.equal(load.capacity,0);
    assert.equal((await fetch(bridge+'/v1/embeddings',{method:'POST',headers:auth,body:'{"model":"embed","input":"x"}'})).status,423);
});

test('lifecycle requires separate operator auth plus generation and cannot stop an occupied model', async t => {
    let loaded=false,switches=0,finish!:()=>void;
    const upstream=await listen(t,createServer((req,res)=>{
        if(req.url==='/v1/models'){res.setHeader('content-type','application/json');res.end(JSON.stringify({data:loaded?[{id:'deepseek'}]:[]}));return;}
        if(req.url==='/switch'){switches++;loaded=true;res.setHeader('content-type','application/json');res.end('{"ok":true}');return;}
        res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: {"choices":[{"delta":{"content":"working"}}]}\n\n');finish=()=>res.end(done);
    }));
    const bridge=await listen(t,createNodeBridge({upstream,kind:'openai',token,adminToken,admission:{statePath:path.join(await directory(t),'state.sqlite')},lifecycleActions:{deepseek:{kind:'switch',spec:{switchUrl:upstream+'/switch',modelsUrl:upstream+'/v1/models',expectedModel:'deepseek',timeoutMs:1000}}}}));
    const lifecycle=bridge+'/node/v1/lifecycle/deepseek';
    assert.equal((await fetch(lifecycle,{method:'POST',headers:auth,body:'{}'})).status,403);
    assert.equal((await fetch(lifecycle,{method:'POST',headers:{authorization:'Bearer '+adminToken},body:'{}'})).status,409);
    const current=await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"qwen"}'});const consuming=current.text();
    assert.equal((await fetch(lifecycle,{method:'POST',headers:admin,body:'{}'})).status,503);assert.equal(switches,0);
    finish();await consuming;
    assert.equal((await fetch(lifecycle,{method:'POST',headers:{...admin,'x-yed1z-node-generation':'99'},body:'{}'})).status,409);
    const switched=await fetch(lifecycle,{method:'POST',headers:admin,body:'{}'});assert.equal(switched.status,200);assert.equal((await switched.json()).job.status,'completed');assert.equal(switches,1);
});

test('different engine URLs registered on the same node share physical admission instead of independent locks', async t => {
    let secondVisits=0,finish!:()=>void;
    const firstEngine=await listen(t,createServer((_req,res)=>{res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: {"choices":[{"delta":{"content":"waiting"}}]}\n\n');finish=()=>res.end(done);}));
    const secondEngine=await listen(t,createServer((_req,res)=>{secondVisits++;res.writeHead(200,{'content-type':'text/event-stream'});res.end(done);}));
    const bridge=await listen(t,createNodeBridge({upstream:firstEngine,kind:'openai',token,modelUpstreams:{deepseek:{upstream:secondEngine}}}));
    const first=await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"qwen"}'});const consuming=first.text();
    assert.equal((await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"deepseek"}'})).status,503);assert.equal(secondVisits,0);
    finish();await consuming;
    const second=await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"deepseek"}'});assert.equal(second.status,200);await second.text();assert.equal(secondVisits,1);
});

test('complete HTTP 500 is not mistaken for proof that engine computation ended',async t=>{
    const upstream=await listen(t,createServer((_req,res)=>{res.writeHead(500,{'content-type':'application/json'});res.end('{"error":"upstream result lost"}');}));
    const bridge=await listen(t,createNodeBridge({upstream,kind:'openai',token}));
    const response=await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:{...auth,'x-yed1z-job-id':'failed-response'},body:'{"model":"qwen"}'});assert.equal(response.status,500);await response.text();
    const receipt=await (await fetch(bridge+'/node/v1/jobs/failed-response',{headers:auth})).json();assert.equal(receipt.job.status,'uncertain');
    assert.equal((await fetch(bridge+'/v1/chat/completions',{method:'POST',headers:auth,body:'{"model":"next"}'})).status,423);
});

test('renaming a hardware resource cannot evade an outstanding node quarantine',async t=>{
    const file=path.join(await directory(t),'journal.sqlite'),original=new NodeAdmission(file,[{id:'physical-gpu',capacity:1}]);t.after(()=>original.close());
    original.begin({id:'still-running',kind:'inference',requestDigest:digest('running')});
    assert.throws(()=>new NodeAdmission(file,[{id:'renamed-gpu',capacity:1}]),{code:'NODE_RESOURCE_CONFIG_BUSY'});
    const replacement=new NodeAdmission(file,[{id:'physical-gpu',capacity:1}]);t.after(()=>replacement.close());
    assert.equal(replacement.get('still-running')?.status,'uncertain');
});
