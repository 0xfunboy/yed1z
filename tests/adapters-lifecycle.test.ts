import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { ensureHttpEngine, isEngineReady, observedEngineStatus, waitEngineReady } from '../src/adapters/lifecycle.ts';

async function server(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const instance = createServer(handler); instance.listen(0, '127.0.0.1'); await once(instance, 'listening'); const address = instance.address(); assert(address && typeof address !== 'string');
  return { url: `http://127.0.0.1:${address.port}`, close: async () => { instance.closeAllConnections(); await new Promise<void>(resolve => instance.close(() => resolve())); } };
}
const signal = () => AbortSignal.timeout(5000);
function json(res: ServerResponse, value: unknown, status = 200) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); }

test('engine activation switches once then waits for the exact configured model on the direct engine', async () => {
  let current = 'qwen', switches = 0, polls = 0; const states: string[] = [];
  const app = await server((req, res) => {
    if (req.url === '/switch') {
      assert.equal(req.method, 'POST'); switches++; let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => { assert.deepEqual(JSON.parse(body), { model: 'deepseek' }); current = 'loading'; json(res, { ok: true }); }); return;
    }
    if (current === 'loading' && ++polls > 1) current = 'ds41-engine';
    json(res, { data: [{ id: current }] });
  });
  try {
    const spec = { modelsUrl: app.url + '/v1/models', switchUrl: app.url + '/switch', expectedModel: 'ds41-engine', body: { model: 'deepseek' }, timeoutMs: 1500, pollMs: 20 };
    await ensureHttpEngine(spec, signal(), state => states.push(state)); assert.equal(switches, 1); assert(states.includes('loading')); assert.equal(states.at(-1), 'ready');
    await ensureHttpEngine(spec, signal()); assert.equal(switches, 1, 'already-ready model must not be restarted');
  } finally { await app.close(); }
});

test('a node-agent static available catalog does not establish engine readiness', async () => {
  const app = await server((_req, res) => json(res, { data: [{ id: 'qwen', status: 'available' }] }));
  try { assert.equal(await isEngineReady({ modelsUrl: app.url, expectedModel: 'qwen' }, signal()), false); } finally { await app.close(); }
});

test('Maya reports residency in status.value; OpenAI can report just the resident ID', async t => {
  const id = 'glm-5.3-flash';
  let rows: unknown[] = [], switches = 0;
  const app = await server((req, res) => {
    if (req.url === '/switch') { switches++; return json(res, {ok: true}); }
    json(res, { object: 'list', data: rows });
  });
  t.after(app.close);
  const spec = { modelsUrl: app.url + '/v1/models', expectedModel: id, switchUrl: app.url + '/switch', timeoutMs: 400 };
  for (const state of ['loaded', 'unloaded', 'loading']) {
    rows = [{ id, object: 'model', status: { value: state, args: [] } }];
    assert.equal(await observedEngineStatus(spec, signal()), state === 'loaded' ? 'ready' : 'standby');
    assert.equal(await isEngineReady(spec, signal()), state === 'loaded');
  }
  rows = [{ id, object: 'model' }];
  assert.equal(await isEngineReady(spec, signal()), true);
  rows = [{ id: 'other-model', status: { value: 'loaded' } }, { id, status: {value: 'unloaded'} }];
  assert.equal(await observedEngineStatus(spec, signal()), 'standby');
  assert.equal(await isEngineReady({...spec, expectedModel:[id,'other-model']}, signal()), true);
  for (const status of [{ value: 'future-state' }, 'new-mode', null, {}, ['loaded']]) {
    rows = [{ id, status }];
    assert.equal(await observedEngineStatus(spec, signal()), 'unknown');
    await assert.rejects(ensureHttpEngine(spec, signal()), /indeterminate model status/);
  }
  rows = [{ id, status: {value:'loaded'} }, { id, status: {value:'unloaded'} }];
  assert.equal(await observedEngineStatus(spec, signal()), 'unknown');
  assert.equal(switches, 0);
});

test('Maya activation switches an advertised unloaded ID once, then waits for its loaded observation', async t => {
  const id = 'glm-5.3-flash';
  let switches = 0, warmingPolls = 0;
  const app = await server((req, res) => {
    if (req.url === '/switch') { switches++; return json(res, {ok: true}); }
    const value = switches === 0 ? 'unloaded' : ++warmingPolls === 1 ? 'loading' : 'loaded';
    json(res, { data: [{id, status: {value}}] });
  });
  t.after(app.close);
  const spec = { modelsUrl: app.url + '/v1/models', expectedModel: id, switchUrl: app.url + '/switch', timeoutMs: 1000, pollMs: 20 };
  await ensureHttpEngine(spec, signal());
  assert.equal(switches, 1); assert.equal(warmingPolls, 2);
  await ensureHttpEngine(spec, signal());
  assert.equal(switches, 1);
});

test('readiness authentication failure does not trigger engine mutation', async () => {
  let switches = 0; const app = await server((req, res) => { if (req.url === '/switch') { switches++; return json(res, { ok: true }); } json(res, {}, 401); });
  try { await assert.rejects(ensureHttpEngine({ modelsUrl: app.url + '/v1/models', switchUrl: app.url + '/switch', expectedModel: 'qwen', timeoutMs: 500 }, signal()), /authorization/); assert.equal(switches, 0); } finally { await app.close(); }
});

test('readiness timeout and cancellation never report ready', async () => {
  const app = await server((_req, res) => json(res, { data: [{ id: 'different-model' }] }));
  try {
    await assert.rejects(waitEngineReady({ modelsUrl: app.url, expectedModel: 'qwen', timeoutMs: 100, pollMs: 20 }, signal()), /deadline/);
    const controller = new AbortController(); controller.abort(new Error('cancelled'));
    await assert.rejects(waitEngineReady({ modelsUrl: app.url, expectedModel: 'qwen' }, controller.signal), /cancelled/);
  } finally { await app.close(); }
});

test('operator stop waits for a separately observed idle Strata engine',async t=>{
  const {createServer}=await import('node:http'), {stopStrataEngine}=await import('../src/adapters/lifecycle.ts');
  const requests:string[]=[];
  const server=createServer((req,res)=>{requests.push(req.method+' '+req.url);res.setHeader('content-type','application/json');
    res.end(JSON.stringify(req.method==='POST'?{ok:true}:{strata_state:'idle',active_model:'none'}));});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
  const address=server.address();assert.ok(address&&typeof address!=='string');const base='http://127.0.0.1:'+address.port;
  await stopStrataEngine({url:base+'/stop',healthUrl:base+'/health'},AbortSignal.timeout(2000));
  assert.deepEqual(requests,['POST /stop','GET /health']);
});

test('lifecycle credentials reach mutation endpoints only; optional env binding fails closed', async t=>{
  const { lifecycleSecret, stopStrataEngine } = await import('../src/adapters/lifecycle.ts');
  assert.throws(()=>lifecycleSecret('YED1Z_TEST_MISSING_LIFECYCLE_BINDING'),/Credenziale lifecycle/);
  const seen:Array<[string,string|undefined]> = [];
  const server=createServer((req,res)=>{
    seen.push([req.url!,req.headers.authorization]);res.setHeader('content-type','application/json');
    res.end(req.url==='/stop'?'{"ok":true}':'{"strata_state":"idle","active_model":"none"}');
  });
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));t.after(()=>new Promise<void>(done=>server.close(()=>done())));
  const address=server.address();assert(address && typeof address==='object');const origin='http://127.0.0.1:'+address.port;
  await stopStrataEngine({url:origin+'/stop',healthUrl:origin+'/health'},AbortSignal.timeout(1000),'fixture-only-secret');
  assert.deepEqual(seen,[['/stop','Bearer fixture-only-secret'],['/health',undefined]]);
});
