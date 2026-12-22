import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createNodeBridge } from '../src/node-bridge.ts';
import { probeInference } from '../src/probe.ts';
import { complete } from '../src/adapters/inference.ts';
async function listen(t: test.TestContext, server: Server) {
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    t.after(()=>new Promise<void>(r=>{server.closeAllConnections();server.close(()=>r());}));
    const address=server.address();assert.ok(address && typeof address!=='string');return 'http://127.0.0.1:'+address.port;
}
test('a protected remote node exposes discovery, streaming inference and provider quota via the same connector used by GemRouter',async t=>{
    const visited:string[]=[];
    const upstream=await listen(t,createServer((req,res)=>{
        assert.equal(req.headers.authorization,'Bearer upstream-only');visited.push(req.url!);
        if(req.url==='/v1/models'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'on-node'}]}));return;}
        res.writeHead(200,{'content-type':'text/event-stream','x-ratelimit-remaining-requests':'17'});
        res.end('data: '+JSON.stringify({choices:[{delta:{content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:7,completion_tokens:1}})+'\n\ndata: [DONE]\n\n');
    }));
    const token='test-remote-node-credential-123456';
    const bridge=await listen(t,createNodeBridge({upstream:upstream+'/v1',kind:'openai',token,upstreamToken:'upstream-only'}));
    assert.equal((await fetch(bridge+'/v1/models')).status,401);
    assert.equal((await fetch(bridge+'/api/switch',{headers:{Authorization:'Bearer '+token}})).status,404);
    const result=await probeInference({id:'g',label:'GemRouter contract',kind:'gemrouter',baseUrl:bridge+'/v1'},{secret:token,signal:AbortSignal.timeout(3000),generate:true});
    assert.deepEqual(result.models,['on-node']);assert.equal(result.inference?.exactOK,true);assert.deepEqual(visited,['/v1/models','/v1/chat/completions']);
});

test('node bridge preserves independent quota counters and reset headers for the coordinator', async t => {
    const upstream = await listen(t, createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json', 'x-ratelimit-remaining-requests': '8', 'x-ratelimit-remaining-tokens': '900',
            'x-ratelimit-remaining-project-tokens': '300', 'x-ratelimit-reset-requests': '1s', 'x-ratelimit-reset-tokens': '2m', 'x-ratelimit-reset-project-tokens': '3s' });
        res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }));
    }));
    const token = 'test-remote-node-credential-123456';
    const bridge = await listen(t, createNodeBridge({ upstream: upstream + '/v1', kind: 'openai', token }));
    const result = await complete({ connection: { id: 'node', label: 'Node', kind: 'openai-compatible', baseUrl: bridge + '/v1' }, secret: token, model: { id: 'test' },
        signal: AbortSignal.timeout(3000), messages: [{ role: 'user', content: 'hello' }], onText: () => {} });
    assert.equal(result.quota.remainingRequests, 8); assert.equal(result.quota.remainingTokens, 900); assert.equal(result.quota.remainingProjectTokens, 300);
    assert.equal(Date.parse(result.quota.requestResetAt!) - Date.parse(result.quota.observedAt), 1000);
    assert.equal(Date.parse(result.quota.tokenResetAt!) - Date.parse(result.quota.observedAt), 120_000);
    assert.equal(Date.parse(result.quota.projectTokenResetAt!) - Date.parse(result.quota.observedAt), 3000);
});

test('a protocol DONE receipt survives the real adapter cancelling before transport EOF', async t => {
    let requests = 0, closed!: () => void;
    const clientClosed = new Promise<void>(resolve => { closed = resolve; });
    const upstream = await listen(t, createServer((_req, res) => {
        requests++;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const final = 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n';
        if (requests > 1) { res.end(final); return; }
        res.once('close', closed);
        res.write(final); // Keep transport open after the engine's terminal marker.
    }));
    const token = 'done-boundary-fixture-token-12345';
    const node = createNodeBridge({ upstream, kind: 'openai', token, admission: { resources: [{ id: 'gpu', capacity: 1 }] } });
    const base = await listen(t, node);
    const invoke = () => complete({ connection: { id: 'node', label: 'Node', kind: 'openai-compatible', baseUrl: base + '/v1' }, secret: token,
        model: { id: 'test' }, signal: AbortSignal.timeout(3000), messages: [{ role: 'user', content: 'hello' }], onText: () => {} });
    assert.equal((await invoke()).text, 'OK');
    await clientClosed;
    const first = node.admission.jobs()[0];
    assert.equal(first.status, 'completed'); assert.equal(first.httpStatus, 200); assert.match(first.resultDigest!, /^[a-f0-9]{64}$/);
    assert.equal(node.admission.snapshot().uncertainRequests, 0);
    assert.equal((await invoke()).text, 'OK'); assert.equal(requests, 2);
    assert.equal(node.admission.get(first.id)!.resultDigest, first.resultDigest);
});

for (const finishReason of [null, 'stop']) test(`disconnect without stream DONE retains quarantine (choice finish ${finishReason})`, async t => {
    let requests = 0;
    const upstream = await listen(t, createServer((_req, res) => {
        requests++;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: 'partial' }, finish_reason: finishReason }] }) + '\n\n');
        const timer = setTimeout(() => res.destroy(), 30);
        res.once('close', () => clearTimeout(timer));
    }));
    const token = 'partial-boundary-fixture-token-12345';
    const node = createNodeBridge({ upstream, kind: 'openai', token, admission: { resources: [{ id: 'gpu', capacity: 1 }] } });
    const base = await listen(t, node);
    const invoke = () => complete({ connection: { id: 'node', label: 'Node', kind: 'openai-compatible', baseUrl: base + '/v1' }, secret: token,
        model: { id: 'test' }, signal: AbortSignal.timeout(3000), messages: [{ role: 'user', content: 'hello' }], onText: () => {} });
    await assert.rejects(invoke());
    const deadline = Date.now() + 1000;
    while (node.admission.jobs()[0].status === 'running' && Date.now() < deadline) await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(node.admission.jobs()[0].status, 'uncertain');
    assert.equal(node.admission.snapshot().uncertainRequests, 1);
    await assert.rejects(invoke()); assert.equal(requests, 1);
});

test('named engine mounts retain separate authorized catalogs and one admission journal across incompatible engines', async t => {
    let release!:()=>void, entered!:()=>void;
    const held=new Promise<void>(r=>release=r), active=new Promise<void>(r=>entered=r);
    const responses=(name:string)=>createServer(async(req,res)=>{
        res.setHeader('Content-Type','application/json');
        if(req.url==='/v1/models'){res.end(JSON.stringify({data:[{id:name}]}));return;}
        if(name==='one'){entered();await held;}
        res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'ok'}}]}));
    });
    const one=await listen(t,responses('one')),two=await listen(t,responses('two'));
    const token='engine-mount-fixture-token-12345', headers={authorization:'Bearer '+token,'content-type':'application/json'};
    const base=await listen(t,createNodeBridge({kind:'openai',upstream:one,token,
        admission:{resources:[{id:'gpu',capacity:1}]},engineMounts:{first:{upstream:one,resources:['gpu']},second:{upstream:two,resources:['gpu']}}}));
    for (const [alias,id] of [['first','one'],['second','two']]) {
        assert.equal((await (await fetch(base+'/engines/'+alias+'/v1/models',{headers})).json()).data[0].id,id);
    }
    assert.equal((await fetch(base+'/engines/unknown/v1/models',{headers})).status,404);
    assert.equal((await fetch(base+'/engines/first/v1/models')).status,401);
    const invoke=(alias:string)=>fetch(base+'/engines/'+alias+'/v1/chat/completions',{method:'POST',headers,body:JSON.stringify({model:'test'})});
    const first=invoke('first');
    try {await active;assert.equal((await invoke('second')).status,503);}finally{release();}
    assert.equal((await first).status,200);assert.equal((await invoke('second')).status,200);
});

test('a registered local recipe admits exactly the configured work and waits for its real model before returning a job receipt',async t=>{
    const {mkdtemp,readFile,rm}=await import('node:fs/promises');
    const {tmpdir}=await import('node:os');const path=await import('node:path');
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-node-recipe-')); t.after(()=>rm(dir,{recursive:true,force:true}));
    const raw=await listen(t,createServer(async(_req,res)=>{
        let data:string[]=[];try{data=[await readFile(path.join(dir,'resident'),'utf8')];}catch{}
        res.setHeader('content-type','application/json');res.end(JSON.stringify({data:data.map(id=>({id}))}));
    }));
    const admin='ridge-road-private-fixture-credential',token='full-test-inference-token-001';
    const node=await listen(t,createNodeBridge({upstream:raw,kind:'openai',token,adminToken:admin,admission:{statePath:path.join(dir,'admission.sqlite')},lifecycleActions:{
        start:{kind:'recipe',cwd:dir,argv:[process.execPath,'-e',"require('node:fs').writeFileSync('resident','m')"],readiness:{expectedModel:'m',modelsUrl:raw+'/v1/models',timeoutMs:1500}}
    }}));
    const headers={authorization:'Bearer '+admin,'content-type':'application/json','x-yed1z-job-id':'launch-fixture','x-yed1z-node-generation':'1'};
    const post=(body:string)=>fetch(node+'/node/v1/lifecycle/start',{method:'POST',body,headers});
    assert.equal((await post('{"argv":["unused"]}')).status,400);
    await assert.rejects(readFile(path.join(dir,'resident')));
    const result=await (await post('{}')).json();assert.equal(result.job.status,'completed');assert.equal(result.terminationConfirmed,true);
    assert.equal(await readFile(path.join(dir,'resident'),'utf8'),'m');assert.equal((await post('{}')).status,409);
});

test('exclusive node keeps a silent tool generation alive only for its own advancing token counter', async t=>{
    const token='exclusive-node-fixture-token-12345', id='infer_f260ef98e7ab4d40';
    process.env.YED1Z_TEST_COUNTER_SECRET=token;
    t.after(()=>{delete process.env.YED1Z_TEST_COUNTER_SECRET;});
    const upstream=await listen(t,createServer((req,res)=>{
        if(req.url==='/metrics'){
            res.end('tensorfold:requests_running 1\ntensorfold:generation_tokens_running 357\n');
            return;
        }
        assert.equal(req.url,'/v1/chat/completions');
        res.writeHead(200,{'content-type':'text/event-stream'});
        res.write(': heartbeat\n\n');
        const timer=setTimeout(()=>res.end('data: '+JSON.stringify({choices:[{delta:{content:'OK'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'),7400);
        res.once('close',()=>clearTimeout(timer));
    }));
    const node=createNodeBridge({upstream,kind:'openai',token,engineMounts:{slot:{upstream:upstream+'/v1',resources:['gpu']}},
        admission:{resources:[{id:'gpu',capacity:1}]}});
    const base=await listen(t,node);
    const probe={kind:'json' as const,url:base+'/load',secretEnv:'YED1Z_TEST_COUNTER_SECRET'};
    const counts:number[]=[];
    const result=await complete({connection:{id:'local',label:'test',kind:'openai-compatible',baseUrl:base+'/engines/slot/v1'},
        secret:token,signal:AbortSignal.timeout(13000),timeoutMs:6500,model:{id:'test'},messages:[{role:'user',content:'hello'}],
        onText:()=>{},onProgress:()=>{},generationWatch:{id,maximum:1024,probe,observed:n=>counts.push(n)}});
    assert.equal(result.text,'OK');
    assert.deepEqual(counts,[357]);
    assert.equal(node.admission.get(id)?.status,'completed');
    const {inspectGeneration}=await import('../src/adapters/generation-watch.ts');
    assert.equal(await inspectGeneration(probe,id,AbortSignal.timeout(2000)),undefined);
});

test('generation sampling ignores stalls, stale generations, other jobs, overflows and cancellation',async t=>{
    const {watchGeneration,repetitionGuard}=await import('../src/adapters/generation-watch.ts');
    let polls=0, advances=0;
    const abort=new AbortController();
    const id='infer_f260ef98e7ab4d40',values=[1,1,1,2,100,3,4,0,4], seen:number[]=[];
    const base=await listen(t,createServer((req,res)=>{
        assert.equal(req.headers['x-yed1z-observe-job'],id);
        const i=polls++,generation=i===5?2:1;
        // Abort inside the tenth request while the watcher is still reading.
        // An external timer can fire after dispatch but before server arrival.
        if (polls===10) abort.abort();
        res.end(JSON.stringify({protocol:'yed1z-node/1',activeRequests:1,generation,
            inference:{id:i===3?'other':id,running:i!==6,generation,generated:values[i]}}));
    }));
    const stop=watchGeneration({id,maximum:10,probe:{kind:'json',url:base+'/load'},observed:n=>seen.push(n)},abort.signal,()=>advances++,25);
    t.after(stop);
    const deadline=Date.now()+5000;
    while(polls<10 && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(abort.signal.aborted,true);
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.deepEqual(seen,[1,4]);assert.equal(advances,2);assert.equal(polls,10);
    const guard=repetitionGuard();
    assert.equal(guard('normal sequence'),false);
    assert.equal(guard('exact repeated pattern '.repeat(210)),true);
    assert.equal(guard(Array.from({length:2000},(_,i)=>'unique:'+i).join('/')),false);
});
