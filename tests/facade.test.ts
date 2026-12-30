import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import os from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, loadConfig, type Config } from '../src/config.ts';
import type { Account, ModelRoute, Provider } from '../src/contracts.ts';
import type { Completion } from '../src/orchestrator.ts';
import type { InferenceRequest, InferenceResult, ToolCall } from '../src/adapters/types.ts';
import { AppError, id, now } from '../src/util.ts';
import { RouteRouter } from '../src/routing.ts';

function result(text: string, toolCalls: ToolCall[] = []): InferenceResult {
  return {
    text, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    usage: { inputTokens: 83, outputTokens: 17 },
    metrics: { totalMs: 5, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } },
    quota: { state: 'unknown', source: 'unknown', observedAt: now() },
  };
}

interface PublicToolCall {
  id: string;
  type: string;
  function: { name: string; arguments: string };
  index?: number;
}
interface ChatResponse {
  id: string;
  object: string;
  model?: string;
  choices: Array<{
    index: number;
    finish_reason: string | null;
    message?: { role: string; content: string | null; reasoning_content?: string; tool_calls?: PublicToolCall[] };
    delta?: { content?: string; reasoning_content?: string; cot_id?: string; tool_calls?: PublicToolCall[] };
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  error?: { code: number; message: string };
}

function eventStream(events: unknown[]): string {
  return events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n';
}

async function readChatStream(response: Response): Promise<ChatResponse[]> {
  assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
  const lines = (await response.text()).trimEnd().split(/\r?\n\r?\n/).filter(block => !block.startsWith(':'));
  assert.equal(lines.pop(), 'data: [DONE]');
  return lines.map(line => JSON.parse(line.slice('data: '.length)));
}

async function httpFixture(t: test.TestContext, handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

async function fixture(t: test.TestContext, options: { completion?: Completion; baseUrl?: string; capabilities?: string[]; tag?: string; providerId?: string; model?: string; contextWindow?: number } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-facade-')), workspace = path.join(root, 'workspace');
  await mkdir(workspace);
  const config: Config = {
    ...defaultConfig(), port: 0, telemetryIntervalMs: 300_000, links: [],
    nodes: [{ id: 'fixture-node', label: 'Fixture host', kind: 'server', capabilities: ['execution'] }],
    resourceGroups: [{ id: 'fixture-resource', label: 'Fixture inference', nodeIds: [], capacity: 1 }],
    providers: [{
      id: options.providerId ?? 'fixture-provider', label: 'Fixture inference', kind: 'openai-compatible', enabled: true,
      tag: options.tag,
      baseUrl: options.baseUrl ?? 'http://127.0.0.1:1/v1', nodeIds: [], resourceGroupIds: ['fixture-resource'],
        models: [{ model: options.model ?? 'fixture-model', label: 'Fixture model', contextWindow: options.contextWindow ?? 8192, capabilities: options.capabilities ?? ['chat', 'tools'] }],
    }],
    targets: [{ id: 'fixture-target', nodeId: 'fixture-node', kind: 'local', workspaceRoot: workspace, commands: [], deployments: [] }],
  };
  // Completion is injected only in the two facade contract tests. Quota and
  // discovery tests exercise the production HTTP adapters against local servers.
  const app = new Application({ directory: path.join(root, 'state'), config, complete: options.completion });
  t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
  const owner = app.store.createUser('Facade operator', 'admin');
  app.catalog.seed(owner.user);
  const route = app.catalog.models(owner.user)[0];
  const account = app.store.require<Account>('account', route.accountId);
  const port = await app.listen(), url = `http://127.0.0.1:${port}`;
  const request = (endpoint: string, body?: unknown) => fetch(url + endpoint, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { app, config, owner, route, account, workspace, url, request };
}

test('Nixlab publishes all native levels and forwards each explicit choice to the engine',async t=>{
  const messages=[{role:'user',content:'Reply OK.'}];
  const received:string[]=[], limits:number[]=[];
  const engine=await httpFixture(t,async(req,res)=>{
    const parts:Buffer[]=[];
    for await(const part of req) parts.push(Buffer.from(part));
    const payload=JSON.parse(Buffer.concat(parts).toString());
    received.push(payload.reasoning_effort); limits.push(payload.max_tokens);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}));
  });
  const model='deepseek-v4.1-flash-1214-strixfold';
  const f=await fixture(t,{providerId:'strix-nixlab1214',model,tag:'cluster',contextWindow:1_048_558,baseUrl:engine+'/v1'});
  const levels=['none','minimal','low','medium','high','xhigh','max'];
  const catalog=await (await f.request('/v1/models')).json();
  assert.deepEqual(catalog.data.find((r:{underlying_model:string})=>r.underlying_model===model).supported_reasoning_efforts,levels);
  for(const effort of levels){
    const reply=await f.request('/v1/chat/completions',{model,messages,reasoning_effort:effort});
    assert.equal(reply.status,200);
    await reply.text();
  }
  assert.deepEqual(received,levels);
  assert.equal((await f.request('/v1/chat/completions',{model,messages,reasoning_effort:'beyond'})).status,400);
  assert.equal(received.length,levels.length);
  assert.deepEqual(limits,[4096,4096,4096,8192,16384,32768,65536]);
  for (const [url,body,expected] of [
    ['/v1/chat/completions',{messages,reasoning_effort:'max',max_completion_tokens:432},432],
    ['/v1/responses',{input:'Reply OK.',reasoning:{effort:'max'}},65536],
    ['/v1/responses',{input:'Reply OK.',reasoning:{effort:'max'},max_output_tokens:512},512],
  ] as const) {
    const reply=await f.request(url,{model:f.route.id,...body});
    assert.equal(reply.status,200,await reply.text());
    assert.equal(limits.at(-1),expected);
  }
});

test('public Qwen leaves reasoning to the engine by default and forwards an explicit budget', async t => {
  const outbound: Record<string, any>[] = [];
  const messages = [{ role: 'user', content: 'Spiega il valore letterale 配置.' }];
  const answer = 'Il valore letterale è `配置`.';
  const engine = await httpFixture(t, async (req, res) => {
    const bytes: Buffer[] = [];
    for await (const part of req) bytes.push(part);
    outbound.push(JSON.parse(Buffer.concat(bytes).toString()));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: answer }, finish_reason: 'stop' }] }));
  });
  const model = 'qwen38-uncensored-gufo';
  const f = await fixture(t, { providerId: 'strix-qwen', model, tag: 'cluster', contextWindow:262144, baseUrl: engine + '/v1' });
  const tools = [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object', properties: {} } } }];

  for (const [options, expected] of [
    [{}, { output: 8192 }],
    [{ reasoning_effort: 'xhigh' }, { topLevel: 'xhigh', output: 8192 }],
    [{ reasoning_effort: 'xhigh', max_tokens: 100 }, { topLevel: 'xhigh', output: 100 }],
    [{ reasoning_budget_tokens: 75, max_tokens: 100, chat_template_kwargs: { reasoning_effort: 'medium' } }, { budget: 75, template: 'medium', output: 100 }],
    [{ reasoning_budget_tokens: -1 }, { budget: -1, output: 8192 }],
    [{ reasoning_effort: 'none' }, { topLevel: 'none', output: 8192 }],
    [{ chat_template_kwargs: { enable_thinking: false } }, { enabled: false, output: 8192 }],
  ] as const) {
    const response = await f.request('/v1/chat/completions', { model, messages, tools, ...options });
    assert.equal(response.status, 200);
    assert.equal((await response.json() as ChatResponse).choices[0].message?.content, answer);
    const request = outbound.at(-1)!;
    assert.equal(request.reasoning_budget_tokens, 'budget' in expected ? expected.budget : undefined);
    assert.equal(request.max_tokens, expected.output);
    assert.equal(request.reasoning_effort, 'topLevel' in expected ? expected.topLevel : undefined);
    assert.equal(request.chat_template_kwargs?.reasoning_effort, 'template' in expected ? expected.template : undefined);
    assert.equal(request.chat_template_kwargs?.enable_thinking, 'enabled' in expected ? expected.enabled : undefined);
    assert.equal(request.messages[0].role, 'system');
    assert.match(request.messages[0].content, /language of the latest user request/);
    assert.match(request.messages[0].content, /table cells and summaries of tool results/);
    assert.match(request.messages[0].content, /preserve code, identifiers, paths and verbatim quotations exactly/);
    assert.match(request.messages[0].content, /structured interface/);
    assert.deepEqual(request.messages.slice(1), messages);
    assert.equal(request.tools[0].function.name, 'lookup');
  }

  const before = outbound.length;
  const invalid = await f.request('/v1/chat/completions', { model, messages, reasoning_budget_tokens: -2 });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'REASONING_BUDGET');
  assert.equal(outbound.length, before);

  const other = await fixture(t, { baseUrl: engine + '/v1' });
  const response = await other.request('/v1/chat/completions', { model: other.route.id, messages });
  assert.equal(response.status, 200);
  await response.json();
  assert.deepEqual(outbound.at(-1)?.messages, messages);
  assert.equal(outbound.at(-1)?.reasoning_budget_tokens, undefined);
});

test('public Qwen streams complete tool calls with stable IDs and withholds an incomplete call', async t => {
  const prose = 'Esempio letterale: `<invoke name="example">`.';
  const engine = await httpFixture(t, async (req, res) => {
    const bytes: Buffer[] = [];
    for await (const part of req) bytes.push(part);
    const request = JSON.parse(Buffer.concat(bytes).toString());
    const interrupted = request.messages.at(-1).content === 'Truncated response';
    const frame = (delta: object, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
    const events = [frame({ reasoning_content: 'I can use the tools.' }), frame({ content: prose }),
      frame({ tool_calls: [{ index: 0, id: 'call_a', type: 'function', function: { name: 'look', arguments: '{"number":' } }] })];
    if (!interrupted) events.push(
      frame({ tool_calls: [{ index: 1, id: 'call_b', type: 'function', function: { name: 'inspect', arguments: '{"path":' } }] }),
      frame({ tool_calls: [{ index: 0, function: { name: 'up', arguments: '42}' } }] }),
      frame({ tool_calls: [{ index: 1, function: { arguments: '"fixture.txt"}' } }] }),
    );
    events.push(frame({}, interrupted ? 'length' : 'tool_calls'));
    res.setHeader('content-type', 'text/event-stream');
    res.end(eventStream(events));
  });
  const model = 'qwen38-uncensored-gufo';
  const f = await fixture(t, { providerId: 'strix-qwen', model, tag: 'cluster', baseUrl: engine + '/v1' });
  const tools = ['lookup', 'inspect'].map(name => ({ type: 'function', function: { name, parameters: { type: 'object' } } }));
  const send = (content: string) => f.request('/v1/chat/completions', { model, tools, stream: true, messages: [{ role: 'user', content }] });
  const completed = await readChatStream(await send('Parallel calls'));
  assert.equal(completed[0].choices[0].delta?.reasoning_content, 'I can use the tools.');
  assert.equal(completed[1].choices[0].delta?.content, prose);
  assert.deepEqual(completed[2].choices[0].delta?.tool_calls, [
    { index: 0, id: 'call_a', type: 'function', function: { name: 'lookup', arguments: '{"number":42}' } },
    { index: 1, id: 'call_b', type: 'function', function: { name: 'inspect', arguments: '{"path":"fixture.txt"}' } },
  ]);
  assert.equal(completed.length, 4);
  assert.equal(completed[3].choices[0].finish_reason, 'tool_calls');

  const interrupted = await readChatStream(await send('Truncated response'));
  assert.equal(interrupted.length, 3);
  assert.match(interrupted[2].error!.message, /output limit/);
  assert.ok(interrupted.every(frame => !frame.choices?.[0]?.delta?.tool_calls));
});

test('an explicitly permitted vision fallback retries once and reports omitted images', async t => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const calls: Array<{ images: number }> = [];
  const f = await fixture(t, { capabilities: ['chat', 'tools', 'vision'], completion: async request => {
    const images = request.messages.filter(message => message.contentParts?.some(part => part.type === 'image_url')).length;
    calls.push({ images });
    if (images) throw Object.assign(new Error('Provider returned HTTP 500: Qwen stable prefix is not a token boundary'), { status: 500 });
    return result('text only answer');
  } });
  const response = await f.request('/v1/chat/completions', { model: f.route.id, vision_fallback: 'text-only', messages: [
    { role: 'user', content: [{ type: 'text', text: 'what is on the page?' }, { type: 'image_url', image_url: { url: png } }] },
  ] });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-yed1z-degraded'), 'vision-omitted');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].images, 1);
  assert.equal(calls[1].images, 0);
  const body = await response.json() as ChatResponse;
  assert.deepEqual((body as ChatResponse & {yed1z: unknown}).yed1z, {reason:'vision-omitted', omittedImages:1});
  assert.equal(body.choices[0].message?.content, 'text only answer');
});

test('pinned Chat streams send SSE comments during cold activation and idle generation without consuming the first role', { timeout: 10000 }, async t => {
  const activated = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
  const f = await fixture(t, { completion: async request => {
    request.onReasoning?.('inspecting input');
    await finish.promise;
    request.onText('answer');
    return result('answer');
  } });
  t.mock.method(f.app.catalog, 'activate', async (_provider: string, _signal: AbortSignal, status: (message: string) => void) => {
    status('switching'); await activated.promise; status('ready');
  });
  t.mock.timers.enable({ apis: ['setInterval'] });
  try {
    const response = await f.request('/v1/chat/completions', { model: f.route.id, messages: [{ role: 'user', content: 'Hello' }], stream: true });
    assert.equal(response.headers.get('x-yed1z-route'), f.route.id);
    const reader = response.body!.getReader(), decoder = new TextDecoder();
    const read = async () => decoder.decode((await reader.read()).value);
    assert.match(await read(), /^: keepalive\n\n$/);
    t.mock.timers.tick(10000);
    assert.match(await read(), /^: keepalive\n\n$/);
    activated.resolve();
    const first = JSON.parse((await read()).trim().slice(6));
    assert.equal(first.choices[0].delta.role, 'assistant');
    assert.equal(first.choices[0].delta.reasoning_content, 'inspecting input');
    assert.equal(first.choices[0].delta.cot_id, first.id + '-0');
    t.mock.timers.tick(10000);
    assert.match(await read(), /^: keepalive\n\n$/);
    finish.resolve();
    let tail = '';
    for (;;) { const part = await reader.read(); if (part.done) break; tail += decoder.decode(part.value); }
    assert.match(tail, /"content":"answer"/); assert.doesNotMatch(tail, /"role":"assistant"/);
    assert.match(tail, /data: \[DONE\]\n\n$/);
  } finally {
    activated.resolve(); finish.resolve(); t.mock.timers.reset();
  }
});

test('pinned stream activation errors use HTTP before output and SSE errors after a keepalive comment', async t => {
  const f = await fixture(t, {});
  let switching = false;
  t.mock.method(f.app.catalog, 'activate', async (_provider: string, _signal: AbortSignal, status: (message: string) => void) => {
    status(switching ? 'switching' : 'checking');
    throw new AppError(503, 'ENGINE', 'Lifecycle fixture unavailable.');
  });
  const send = () => f.request('/v1/chat/completions', { model: f.route.id, stream: true, messages: [{ role: 'user', content: 'Hello' }] });
  const early = await send();
  assert.equal(early.status, 503); assert.match(early.headers.get('content-type') ?? '', /application\/json/);
  switching = true;
  const late = await send();
  assert.equal(late.status, 200);
  const [failure] = await readChatStream(late);
  assert.equal(failure.error?.code, 503); assert.match(failure.error!.message, /Lifecycle fixture unavailable/);
});

for (const tag of ['local','cluster'] as const) test(`${tag} node activation lets a pinned JSON request wait behind a cold load and respects zero wait`, {timeout: 10000}, async t => {
  const calls: string[] = [];
  const f = await fixture(t, { tag, completion: async r => {
    calls.push(r.messages[0].content);
    return result('Ready');
  } });
  f.config.providers[0].activation = {nodeProtocol:true, modelsUrl:'http://127.0.0.1:1/v1/models', expectedModel:f.route.model};
  t.mock.method(f.app.catalog, 'activate', async () => {});
  const release = await f.app.scheduler.acquire(['fixture-resource'], new AbortController().signal);
  const post = (content:string, maxWaitMs?:number) => f.request('/v1/chat/completions', {
    model:f.route.id, messages:[{role:'user', content}], routing:{strategy:'pinned', maxWaitMs},
  });
  const denied = await post('immediate',0);
  assert.equal(denied.status,503);
  assert.equal((await denied.json()).error.code,'QUEUE_TIMEOUT');

  const pending = Promise.withResolvers<void>();
  const acquire = f.app.scheduler.acquireAny.bind(f.app.scheduler);
  t.mock.method(f.app.scheduler,'acquireAny',(...args:Parameters<typeof acquire>) => {
    const reservation = acquire(...args);
    pending.resolve();
    return reservation;
  });
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:Date.now()});
  try {
    const answer = post('next');
    await pending.promise;
    t.mock.timers.tick(60_000);
    assert.equal(f.app.scheduler.queue.length,1);
    assert.deepEqual(calls,[]);
    release();
    const response = await answer;
    assert.equal(response.status,200);
    assert.equal((await response.json()).choices[0].message.content,'Ready');
    assert.deepEqual(calls,['next']);
    assert.equal(f.app.scheduler.queue.length,0);
  } finally {
    release();
    t.mock.timers.reset();
  }
});

test('pinned local chat streams keep the client connected during a 120-second queue', { timeout: 10000 }, async t => {
  const finish = Promise.withResolvers<void>();
  const f = await fixture(t, { tag: 'cluster', completion: async request => {
    await finish.promise;
    request.onText('ready');
    return result('ready');
  } });
  const release = await f.app.scheduler.acquire(['fixture-resource'], new AbortController().signal);
  const send = (routing?: { maxWaitMs: number }) => f.request('/v1/chat/completions', {
    model: f.route.id, messages: [{ role: 'user', content: 'Hello' }], stream: true, routing,
  });
  const explicit = await send({ maxWaitMs: 0 });
  assert.equal(explicit.status, 503);
  assert.equal((await explicit.json()).error.code, 'QUEUE_TIMEOUT');

  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  try {
    let requested = Promise.withResolvers<void>();
    const acquire = f.app.scheduler.acquireAny.bind(f.app.scheduler);
    t.mock.method(f.app.scheduler, 'acquireAny', (...args: Parameters<typeof acquire>) => {
      const reservation = acquire(...args);
      requested.resolve();
      return reservation;
    });
    const timedOut = send();
    await requested.promise;
    t.mock.timers.tick(120_000);
    const busy = await timedOut;
    assert.equal(busy.status, 200);
    assert.equal((await readChatStream(busy))[0].error?.code, 'QUEUE_TIMEOUT');

    requested = Promise.withResolvers<void>();
    const waiting = send();
    await requested.promise;
    t.mock.timers.tick(10_000);
    const response = await waiting;
    assert.equal(response.status, 200);
    const reader = response.body!.getReader(), decoder = new TextDecoder();
    assert.equal(decoder.decode((await reader.read()).value), ': keepalive\n\n');
    t.mock.timers.tick(109_000);
    assert.equal(f.app.scheduler.queue.length, 1);
    release();
    finish.resolve();
    let tail = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) tail += decoder.decode(part.value);
    assert.match(tail, /"content":"ready"/);
    assert.match(tail, /data: \[DONE\]\n\n$/);
  } finally {
    finish.resolve();
    release();
    t.mock.timers.reset();
  }
});

test('slow pinned Cloudflare JSON cold starts return a retry receipt and hold the lease without running the old prompt', { timeout: 10000 }, async t => {
  const prompts: string[] = [];
  const f = await fixture(t, { completion: async request => {
    prompts.push(request.messages[0].content);
    return result('Ready');
  } });
  let started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), cold = true;
  t.mock.method(f.app.catalog, 'activate', async (_provider: string, _signal: AbortSignal, status: (message: string) => void) => {
    status(cold ? 'Attivazione del modello configurato' : 'ready');
    started.resolve();
    await release.promise;
  });
  const send = (text: string, edge: boolean) => fetch(f.url + '/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + f.owner.token, 'Content-Type': 'application/json', Connection: 'close', ...(edge ? { 'CF-Ray': '1234567890123456-MXP' } : {}) },
    body: JSON.stringify({ model: f.route.id, messages: [{ role: 'user', content: text }] }),
  });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  try {
    const pending = send('original', true);
    await started.promise;
    t.mock.timers.tick(89_999);
    assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 1);
    t.mock.timers.tick(1);
    const loading = await pending;
    assert.equal(loading.status, 503); assert.equal(loading.headers.get('retry-after'), '45');
    assert.equal((await loading.json()).error.code, 'MODEL_LOADING');
    assert.deepEqual(prompts, []); assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 1);
    release.resolve();
    await new Promise<void>(done => setImmediate(done));
    assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 0); assert.deepEqual(prompts, []);
    for (const [label, edge, needsLaunch, elapsed] of [
      ['explicit warm retry', true, false, 100_000],
      ['fast cold launch', true, true, 30_000],
      ['direct cold client', false, true, 110_000],
    ] as const) {
      started = Promise.withResolvers<void>(); release = Promise.withResolvers<void>(); cold = needsLaunch;
      const retry = send(label, edge);
      await started.promise;
      t.mock.timers.tick(elapsed);
      release.resolve();
      const response = await retry;
      assert.equal(response.status, 200); assert.equal((await response.json()).choices[0].message.content, 'Ready');
    }
    assert.deepEqual(prompts, ['explicit warm retry', 'fast cold launch', 'direct cold client']);
  } finally {
    release.resolve(); t.mock.timers.reset();
  }
});

test('model listing identifies account-specific routes and rejects an ambiguous underlying model without choosing a quota silently', { timeout: 10000 }, async t => {
  const calls: InferenceRequest[] = [];
  const f = await fixture(t, { completion: async request => { calls.push(request); return result('Selected account reached.'); } });
  const alternate = f.app.catalog.addAccount(f.owner.user, f.route.providerId, 'Alternate quota', 'fixture-alternate-secret');
  const alternateRoute = f.app.store.put<ModelRoute>('model', { ...f.route, id: id('mdl'), accountId: alternate.id, label: 'Same model, alternate quota' });
  const listing = await f.request('/v1/models');
  assert.equal(listing.status, 200);
  const catalog = await listing.json() as { object: string; data: Array<{ id: string; object: string; owned_by: string; underlying_model: string }> };
  assert.equal(catalog.object, 'list');
  assert.deepEqual(catalog.data.map(model => model.id).sort(), [f.route.id, alternateRoute.id].sort());
  assert.ok(catalog.data.every(model => model.object === 'model' && model.underlying_model === 'fixture-model' && model.owned_by === f.route.providerId));
  assert.equal(JSON.stringify(catalog).includes('fixture-alternate-secret'), false);
  const ambiguous = await f.request('/v1/chat/completions', { model: 'fixture-model', messages: [{ role: 'user', content: 'Which account?' }] });
  assert.equal(ambiguous.status, 400);
  assert.equal((await ambiguous.json() as { code: string }).code, 'AMBIGUOUS_MODEL');
  assert.equal(calls.length, 0);
  for (const route of [f.route, alternateRoute]) {
    const response = await f.request('/v1/chat/completions', { model: route.id, messages: [{ role: 'user', content: 'Use this exact quota.' }] });
    assert.equal(response.status, 200);
    assert.equal((await response.json() as ChatResponse).model, route.id);
    assert.equal(calls.at(-1)?.connection.accountId, route.accountId);
    assert.equal(calls.at(-1)?.model.id, 'fixture-model');
  }
  assert.equal(calls[1].secret, 'fixture-alternate-secret');
  assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 0);
});

test('long-context Chat Completions and Responses forward full messages only to eligible routes', { timeout: 15000 }, async t => {
  const received: Array<{ model: string; messages: Array<{ role: string; content: string }> }> = [];
  const upstream = await httpFixture(t, async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }));
  });
  const f = await fixture(t, { baseUrl: upstream + '/v1' });
  const largeAccount = f.app.catalog.addAccount(f.owner.user, f.route.providerId, 'Project Maya');
  const large = f.app.store.put<ModelRoute>('model', { ...f.route, id: id('mdl'), model: 'glm-5.3-flash', accountId: largeAccount.id, contextWindow: 131072 });
  const unknown = f.app.store.put<ModelRoute>('model', { ...f.route, id: id('mdl'), model: 'unknown-window', contextWindow: undefined });
  const prompt = ' a'.repeat(130980);
  const messages = [{ role: 'user', content: prompt }];
  const input = [{ role: 'user', content: [{ type: 'input_text', text: prompt }] }];
  for (const [endpoint, payload] of [
    ['/v1/chat/completions', { messages }],
    ['/v1/responses', { input }],
    ['/v1/responses', { instructions: prompt, input: 'OK' }],
  ] as const) {
    const response = await f.request(endpoint, { model: large.id, ...payload });
    assert.equal(response.status, 200, await response.text());
    const forwarded = received.at(-1)!;
    assert.equal(forwarded.model, large.model);
    assert.ok(forwarded.messages[0].content === prompt, 'Upstream must receive every character of the long prompt');
    for (const route of [f.route, unknown]) {
      const rejected = await f.request(endpoint, { model: route.id, ...payload });
      assert.equal(rejected.status, 400);
      assert.equal((await rejected.json()).code, 'INVALID');
    }
  }
  const history = Array.from({ length: 6 }, (_, i) => ({ role: 'user', content: String(i).repeat(90000) }));
  for (const [endpoint, payload] of [['/v1/chat/completions', { messages: history }], ['/v1/responses', { input: history }]] as const) {
    assert.equal((await f.request(endpoint, { model: large.id, ...payload })).status, 200);
    assert.deepEqual(received.at(-1)!.messages, history);
    assert.equal((await f.request(endpoint, { model: f.route.id, ...payload })).status, 413);
  }
  f.app.catalog.quota(largeAccount, { state: 'limited', source: 'provider-headers', observedAt: now(), retryAfterMs: 60000 });
  const fallback = await f.request('/v1/chat/completions', { model: large.id, messages, routing: { strategy: 'auto', fallbackRouteIds: [f.route.id], maxWaitMs: 0 } });
  assert.notEqual(fallback.status, 200, 'Oversized inputs must never fall back to a short-context route');
  const largeSchema = { type: 'object', properties: { contentParts: { type: 'string', description: 'x'.repeat(520000) } } };
  const schemaRequest = await f.request('/v1/chat/completions', {model: f.route.id, messages: [{role: 'user', content: 'Hello'}],
    tools: [{type: 'function', function: {name: 'lookup', parameters: largeSchema}}]});
  assert.equal(schemaRequest.status, 413);
  assert.equal(received.length, 5);
});

test('only managed local nodes can configure an extended prefill deadline', async t => {
  const f = await fixture(t, { tag:'cluster' });
  const provider = f.config.providers[0];
  const file = path.join(f.workspace, 'node.json');
  provider.activation = { nodeProtocol:true, modelsUrl:provider.baseUrl + '/models', expectedModel:f.route.model, longPromptTimeoutMs:3_000_000 };
  await writeFile(file,JSON.stringify(f.config));
  assert.equal(loadConfig(file).providers[0].activation?.longPromptTimeoutMs,3_000_000);
  f.app.catalog.seed(f.owner.user);
  assert.ok(!('activation' in f.app.store.require<Provider>('provider',provider.id)));
  for (const change of [{tag:'cloud'}, {baseUrl:'https://example.com/v1'},
    ...[{nodeProtocol:false},{longPromptTimeoutMs:3_000_001},{longPromptTimeoutMs:60_000},{longPromptTimeoutMs:'900000'}]
      .map(update=>({activation:{...provider.activation,...update}}))]) {
    await writeFile(file,JSON.stringify({...f.config,providers:[{...provider,...change}]}));
    assert.throws(()=>loadConfig(file), {code:'CONFIG'});
  }
});

test('large single-route inputs extend both API and adapter deadlines without granting the budget to other routes', async t => {
  const calls: InferenceRequest[] = [];
  const f = await fixture(t, {tag:'cluster', completion:async request=>{ calls.push(request); return result('ok'); }});
  const provider = f.config.providers[0];
  provider.activation = {nodeProtocol:true, modelsUrl:provider.baseUrl + '/models', expectedModel:f.route.model, longPromptTimeoutMs:3_000_000};
  provider.models![0].contextWindow = 1_048_576;
  f.app.catalog.seed(f.owner.user);
  t.mock.method(f.app.catalog,'activate',async()=>{});
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const deadlines = t.mock.method(AbortSignal,'timeout',(ms:number)=>timeout(ms));
  const prompt = 'a'.repeat(520_000);
  const chat = (content:string,routing?:object)=>f.request('/v1/chat/completions',{model:f.route.id,messages:[{role:'user',content}],routing});
  for (const send of [()=>chat(prompt),()=>chat(prompt,{strategy:'auto', accountSelection:'same-model'}),
    ()=>f.request('/v1/responses',{model:f.route.id,input:prompt})]) {
    deadlines.mock.resetCalls();
    const response = await send();
    assert.equal(response.status,200,await response.text());
    assert.equal(calls.at(-1)?.timeoutMs,3_000_000);
    assert.ok(deadlines.mock.calls.some(call=>call.arguments[0]===3_000_000));
  }
  const ordinary = async (text:string,routing?:object)=>{
    deadlines.mock.resetCalls();
    const response = await chat(text,routing);
    assert.equal(response.status,200,await response.text());
    assert.equal(calls.at(-1)?.timeoutMs,undefined);
    assert.ok(deadlines.mock.calls.some(call=>call.arguments[0]===600_000));
    assert.ok(!deadlines.mock.calls.some(call=>call.arguments[0]===3_000_000));
  };
  await ordinary('short');
  const second = f.app.catalog.addAccount(f.owner.user,provider.id,'Alternate');
  f.app.store.put<ModelRoute>('model',{...f.route,id:id('mdl'),contextWindow:1_048_576,accountId:second.id});
  await ordinary(prompt,{strategy:'auto',accountSelection:'same-model'});
  provider.activation.nodeProtocol=false;
  await ordinary(prompt);
  provider.activation.nodeProtocol=true;
  delete provider.activation.longPromptTimeoutMs;
  await ordinary(prompt);
});

for (const window of [98_304,106_496]) test('Qwen4 long input is limited to the qualified local node at '+window, async t => {
  const calls: InferenceRequest[] = [];
  const f = await fixture(t,{providerId:'cuda-qwen4',tag:'local',model:'qwen4-35b-a3b-uncensored-gpu',
    completion:async request=>{ calls.push(request); return result('ok'); }});
  const provider = f.config.providers[0];
  provider.activation = {nodeProtocol:true, modelsUrl:provider.baseUrl + '/models', expectedModel:f.route.model};
  t.mock.method(f.app.catalog,'activate',async()=>{});
  provider.models![0].contextWindow = window;
  f.app.catalog.seed(f.owner.user);
  const profile = f.app.store.require<ModelRoute>('model',f.route.id);
  const other = f.app.store.put<ModelRoute>('model',{...profile,id:id('mdl'),model:'ordinary-98k'});
  const input=' x'.repeat(window-5000);
  const messages=[{role:'user',content:input}];
  const post=(model:string,routing?:object)=>f.request('/v1/chat/completions',{model,messages,routing});
  assert.equal((await post(profile.id)).status,200);
  assert.equal((await f.request('/v1/responses',{model:profile.model,input})).status,200);
  assert.ok(calls.every(request=>request.messages[0].content===input));
  assert.equal((await post(other.id)).status,400);
  assert.equal((await post(profile.id,{strategy:'auto',fallbackRouteIds:[other.id]})).status,400);
  provider.activation.nodeProtocol=false;
  assert.equal((await post(profile.id)).status,400);
  provider.activation.nodeProtocol=true;
  f.app.store.put<ModelRoute>('model',{...profile,contextWindow:window-1});
  assert.equal((await post(profile.id)).status,400);
  f.app.store.put<ModelRoute>('model',{...profile,contextWindow:32_768});
  assert.equal((await post(profile.id)).status,400);
  assert.equal(calls.length,2);
});

test('facade streams tool calls and final usage, then forwards the canonical assistant/tool roundtrip without executing a tool', { timeout: 10000 }, async t => {
  const calls: InferenceRequest[] = [];
  const argumentsText = '{ "path": "must-not-exist.txt", "content": "client side only" }';
  const toolCall: ToolCall = { id: 'call_client_write', name: 'write_file', arguments: argumentsText };
  const f = await fixture(t, { completion: async request => {
    calls.push(request);
    if (calls.length === 1) return result('', [toolCall]);
    request.onText('Client result received.');
    return result('Client result received.');
  } });
  const parameters = { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'], additionalProperties: false };
  const tools = [{ type: 'function', function: { name: 'write_file', description: 'A client-owned tool; never execute on the inference gateway.', parameters } }];
  const initialMessages = [{ role: 'system', content: 'Use only the client-provided tools.' }, { role: 'user', content: 'Prepare the client write.' }];
  const streaming = await f.request('/v1/chat/completions', { model: f.route.id, messages: initialMessages, tools, stream: true, stream_options: { include_usage: true } });
  assert.equal(streaming.status, 200);
  assert.match(streaming.headers.get('content-type') ?? '', /text\/event-stream/);
  const wire = await streaming.text();
  const frames = wire.trim().split(/\r?\n\r?\n/).map(frame => frame.replace(/^data: /, ''));
  assert.equal(frames.pop(), '[DONE]');
  const chunks = frames.map(frame => JSON.parse(frame) as ChatResponse);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every(chunk => chunk.object === 'chat.completion.chunk' && chunk.id === chunks[0].id));
  const toolChunk = chunks.find(chunk => chunk.choices[0]?.delta?.tool_calls?.length)!;
  assert.ok(toolChunk, 'Tool calls must be represented in SSE, not discarded');
  assert.deepEqual(toolChunk.choices[0].delta!.tool_calls, [{ index: 0, id: toolCall.id, type: 'function', function: { name: toolCall.name, arguments: argumentsText } }]);
  const final = chunks.at(-1)!;
  assert.equal(final.choices[0].finish_reason, 'tool_calls');
  assert.deepEqual(final.usage, { prompt_tokens: 83, completion_tokens: 17, total_tokens: 100 });
  assert.equal(chunks.filter(chunk => chunk.usage).length, 1);
  assert.deepEqual(calls[0].tools, [{ name: 'write_file', description: tools[0].function.description, parameters }]);
  assert.equal(calls.length, 1, 'The gateway must not start an autonomous tool loop');
  const publicCall = { id: toolCall.id, type: 'function', function: { name: toolCall.name, arguments: argumentsText } };
  const followup = await f.request('/v1/chat/completions', {
    model: f.route.id, tools,
    messages: [...initialMessages, { role: 'assistant', content: null, tool_calls: [publicCall] }, { role: 'tool', tool_call_id: toolCall.id, content: '{"ok":true,"source":"client"}' }],
  });
  assert.equal(followup.status, 200);
  const reply = await followup.json() as ChatResponse;
  assert.equal(reply.choices[0].message?.content, 'Client result received.');
  assert.equal(reply.choices[0].finish_reason, 'stop');
  assert.deepEqual(calls[1].messages, [
    ...initialMessages,
    { role: 'assistant', content: '', toolCalls: [toolCall] },
    { role: 'tool', content: '{"ok":true,"source":"client"}', toolCallId: toolCall.id },
  ]);
  assert.deepEqual(calls[1].tools, calls[0].tools);
  assert.equal(calls.length, 2);
  assert.equal(f.app.store.all('run').length, 0);
  assert.equal(f.app.store.all('evidence').length, 0);
  await assert.rejects(readFile(path.join(f.workspace, 'must-not-exist.txt')), { code: 'ENOENT' });
});

test('real upstream HTTP 429 preserves its status and Retry-After and persists the account cooldown before another request', { timeout: 10000 }, async t => {
  let upstreamCalls = 0;
  const upstream = await httpFixture(t, (req, res) => {
    upstreamCalls++;
    assert.equal(req.url, '/v1/chat/completions');
    req.resume();
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '23', 'X-RateLimit-Remaining-Requests': '0' });
    res.end(JSON.stringify({ error: { message: 'Fixture quota exhausted.' } }));
  });
  const f = await fixture(t, { baseUrl: upstream + '/v1' }), before = Date.now();
  const response = await f.request('/v1/chat/completions', { model: f.route.id, messages: [{ role: 'user', content: 'Hit fixture limit.' }], stream: true });
  assert.equal(response.status, 429, 'A limit before the first SSE frame must retain its HTTP status');
  assert.equal(response.headers.get('retry-after'), '23');
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  assert.equal((await response.json() as { code: string }).code, 'UPSTREAM');
  const account = f.app.store.require<Account>('account', f.account.id);
  assert.equal(account.status, 'cooldown');
  assert.equal(account.quota?.remainingRequests, 0);
  assert.equal(account.quota?.source, 'rate-limit');
  const cooldown = Date.parse(account.quota!.cooldownUntil!);
  assert.ok(cooldown >= before + 23000 && cooldown <= Date.now() + 23000);
  const second = await f.request('/v1/chat/completions', { model: f.route.id, messages: [{ role: 'user', content: 'Do not retry a cooling account.' }] });
  assert.equal(second.status, 429);
  assert.equal((await second.json() as { code: string }).code, 'QUOTA');
  assert.equal(upstreamCalls, 1, 'The coordinator must not retry or rotate accounts silently');
  assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 0);
});

test('the API never retries an inline quota failure after reasoning or tool fragments, in JSON and streaming modes', async t => {
  const deltas = [
    { reasoning_content: 'First observation' },
    { tool_calls: [{ index: 0, id: 'call_sample', type: 'function', function: { name: 'lookup', arguments: '{' } }] },
  ];
  for (const delta of deltas) for (const stream of [false, true]) {
    await t.test(Object.keys(delta)[0] + ' / stream=' + stream, async t => {
      const attempted: string[] = [];
      const upstream = await httpFixture(t, async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        attempted.push(body.model);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(eventStream([
          { choices: [{ index: 0, delta }] },
          { error: { message: 'Fixture rate limit', code: 'rate_limit_exceeded' } },
        ]));
      });
      const f = await fixture(t, { baseUrl: upstream + '/v1' });
      const alternate = f.app.catalog.addAccount(f.owner.user, f.route.providerId, 'Second quota');
      const fallback = f.app.store.put<ModelRoute>('model', { ...f.route, id: id('mdl'), model: 'fallback', accountId: alternate.id });
      const response = await f.request('/v1/chat/completions', {
        model: f.route.id, stream,
        messages: [{ role: 'user', content: 'Look up a fixture.' }],
        tools: [{ type: 'function', function: { name: 'lookup' } }],
        routing: { strategy: 'auto', fallbackRouteIds: [fallback.id] },
      });
      assert.equal(response.headers.get('x-yed1z-route'), f.route.id);
      if (stream) {
        assert.equal(response.status, 200);
        const frames = await readChatStream(response);
        const first = frames[0].choices[0].delta!;
        if (delta.reasoning_content) assert.equal(first.reasoning_content, delta.reasoning_content);
        else assert.deepEqual(first.tool_calls, delta.tool_calls);
        assert.equal(frames.at(-1)?.error?.code, 429);
      } else {
        assert.equal(response.status, 429);
        assert.equal((await response.json()).code, 'UPSTREAM');
      }
      assert.deepEqual(attempted, [f.route.model]);
      assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 0);
    });
  }
});

test('an inline image reaches only a vision route and its actual output budget, reasoning and answer survive the public facade', async t => {
  const received: Array<{ model: string; max_tokens: number; messages: unknown[] }> = [];
  const upstream = await httpFixture(t, async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(eventStream([
      { choices: [{ index: 0, delta: { reasoning_content: 'Inspect ' } }] },
      { choices: [{ index: 0, delta: { reasoning_content: 'the dot.' } }] },
      { choices: [{ index: 0, delta: { content: 'White.' }, finish_reason: 'stop' }] },
    ]));
  });
  const f = await fixture(t, { baseUrl: upstream + '/v1' });
  const alternate = f.app.catalog.addAccount(f.owner.user, f.route.providerId, 'Vision quota');
  const vision = f.app.store.put<ModelRoute>('model', {
    ...f.route, id: id('mdl'), model: 'fixture-vision', accountId: alternate.id, maxOutputTokens: 1234, capabilities: ['chat', 'vision'],
  });
  const messages = [{ role: 'user', content: [
    { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=', detail: 'low' } },
    { type: 'text', text: 'What colour is the dot?' },
  ] }];
  const endpoint = '/v1/chat/completions';
  const blocked = await f.request(endpoint, { model: f.route.id, messages });
  assert.equal(blocked.status, 409);
  assert.equal(received.length, 0);
  const input = { model: f.route.id, messages, routing: { strategy: 'auto', fallbackRouteIds: [vision.id] } };
  const streamed = await f.request(endpoint, { ...input, stream: true });
  assert.equal(streamed.status, 200);
  assert.equal(streamed.headers.get('x-yed1z-route'), vision.id);
  const frames = await readChatStream(streamed);
  const thoughts = frames.map(frame => frame.choices[0].delta!).filter(delta => delta.reasoning_content);
  assert.deepEqual(thoughts.map(delta => delta.reasoning_content), ['Inspect ', 'the dot.']);
  assert.equal(typeof thoughts[0].cot_id, 'string');
  assert.ok(thoughts[0].cot_id);
  assert.equal(thoughts[1].cot_id, thoughts[0].cot_id);
  assert.equal(frames.find(frame => frame.choices[0].delta?.content)?.choices[0].delta?.content, 'White.');
  const one = await f.request(endpoint, { ...input, max_completion_tokens: 300 });
  assert.equal(one.status, 200);
  const json = await one.json() as ChatResponse;
  assert.equal(json.choices[0].message?.reasoning_content, 'Inspect the dot.');
  assert.equal(json.choices[0].message?.content, 'White.');
  assert.deepEqual(received.map(body => [body.model, body.max_tokens]), [['fixture-vision', 1234], ['fixture-vision', 300]]);
  for (const body of received) assert.deepEqual(body.messages, messages);
});

test('repeated catalog seeding applies configuration changes while preserving account IDs, secrets and discovered routes', { timeout: 10000 }, async t => {
  let discoveries = 0;
  const fixtureSecret = 'local-fixture-principal-key';
  const upstream = await httpFixture(t, (req, res) => {
    discoveries++;
    assert.equal(req.url, '/v1/models');
    assert.equal(req.headers.authorization, `Bearer ${fixtureSecret}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [
      { id: 'fixture-model', name: 'Discovered model label', context_length: 65536, capabilities: ['chat', 'tools', 'vision'] },
      { id: 'discovered-only', name: 'Discovered embedding', context_length: 16384, capabilities: ['embedding'] },
    ] }));
  });
  const f = await fixture(t, { baseUrl: upstream + '/v1' });
  f.app.store.setSecret(f.account.id, fixtureSecret);
  f.app.store.put<Account>('account', { ...f.account, hasSecret: true });
  const alternate = f.app.catalog.addAccount(f.owner.user, f.route.providerId, 'Private alternate', 'local-fixture-alternate-key');
  const alternateRoute = f.app.store.put<ModelRoute>('model', { ...f.route, id: id('mdl'), accountId: alternate.id });
  const discovery = await f.app.catalog.discover(f.owner.user, f.account.id, new AbortController().signal);
  assert.equal(discoveries, 1);
  const discovered = discovery.models.find(route => route.model === 'discovered-only')!;
  assert.ok(discovered);
  const accountIds = f.app.store.all<Account>('account').map(account => account.id).sort();
  const routeIds = f.app.store.all<ModelRoute>('model').map(route => route.id).sort();
  const createdAt = f.app.store.require<Provider>('provider', f.route.providerId).createdAt;
  f.config.providers[0].label = 'Updated operator configuration';
  f.config.providers[0].enabled = false;
  f.config.providers[0].nodeIds = ['fixture-node'];
  f.config.providers[0].baseUrl = upstream + '/updated/v1';
  f.app.catalog.seed(f.owner.user);
  f.app.catalog.seed(f.owner.user);
  assert.deepEqual(f.app.store.all<Account>('account').map(account => account.id).sort(), accountIds);
  assert.deepEqual(f.app.store.all<ModelRoute>('model').map(route => route.id).sort(), routeIds);
  assert.equal(f.app.store.secret(f.account.id), fixtureSecret);
  assert.equal(f.app.store.secret(alternate.id), 'local-fixture-alternate-key');
  assert.equal(f.app.store.require<Account>('account', f.account.id).hasSecret, true);
  assert.equal(f.app.store.require<Account>('account', alternate.id).shared, false);
  const provider = f.app.store.require<Provider>('provider', f.route.providerId);
  assert.equal(provider.label, 'Updated operator configuration');
  assert.equal(provider.baseUrl, upstream + '/updated/v1');
  assert.equal(provider.createdAt, createdAt);
  for (const route of f.app.store.all<ModelRoute>('model')) {
    assert.equal(route.enabled, false);
    assert.deepEqual(route.nodeIds, ['fixture-node']);
  }
  const seeded = f.app.store.require<ModelRoute>('model', f.route.id);
  assert.equal(seeded.contextWindow, 65536);
  assert.deepEqual(seeded.capabilities, ['chat', 'tools', 'vision']);
  assert.equal(seeded.label, 'Discovered model label');
  assert.equal(f.app.store.require<ModelRoute>('model', discovered.id).contextWindow, 16384);
  assert.deepEqual(f.app.store.require<ModelRoute>('model', discovered.id).capabilities, ['embedding']);
  assert.equal(f.app.store.require<ModelRoute>('model', alternateRoute.id).accountId, alternate.id);
  const disabledListing = await f.request('/v1/models');
  assert.deepEqual((await disabledListing.json() as { data: unknown[] }).data, []);
  f.config.providers[0].enabled = true;
  f.app.catalog.seed(f.owner.user);
  assert.ok(f.app.store.all<ModelRoute>('model').every(route => route.enabled));
  assert.deepEqual(f.app.store.all<ModelRoute>('model').map(route => route.id).sort(), routeIds);
  assert.equal(discoveries, 1, 'Seeding configuration must not trigger hidden discovery or inference');
});

test('discovery exposes provider errors without logging out the portal user and preserves rate-limit cooldown and ownership errors', { timeout: 10000 }, async t => {
  let status = 401, calls = 0;
  const upstream = await httpFixture(t, (req, res) => {
    calls++;
    assert.equal(req.url, '/v1/models');
    res.writeHead(status, { 'Content-Type': 'application/json', ...(status === 429 ? { 'Retry-After': '19', 'X-RateLimit-Remaining-Requests': '0' } : {}) });
    res.end(JSON.stringify({ error: { message: 'Fixture failure, token=must-not-reach-browser' } }));
  });
  const f = await fixture(t, { baseUrl: upstream + '/v1' });
  const rejectedKey = await f.request(`/api/accounts/${f.account.id}/discover`, {});
  assert.equal(rejectedKey.status, 502, 'Provider 401 is not a gateway authentication failure');
  const keyError = await rejectedKey.json() as { code: string; error: string };
  assert.equal(keyError.code, 'PROVIDER_AUTH_REQUIRED');
  assert.match(keyError.error, /autenticazione/i);
  assert.equal(JSON.stringify(keyError).includes('must-not-reach-browser'), false);
  assert.equal((await f.request('/api/bootstrap')).status, 200, 'The same authenticated portal session remains valid');
  const outsider = f.app.store.createUser('Other operator', 'admin');
  await assert.rejects(f.app.catalog.discover(outsider.user, f.account.id, new AbortController().signal), error => error instanceof AppError && error.status === 404 && error.code === 'NOT_FOUND');
  assert.equal(calls, 1, 'Ownership rejection must precede any provider request');
  status = 429;
  const before = Date.now();
  const limited = await f.request(`/api/accounts/${f.account.id}/discover`, {});
  assert.equal(limited.status, 429);
  const quotaError = await limited.json() as { code: string; error: string };
  assert.equal(quotaError.code, 'QUOTA');
  assert.match(quotaError.error, /quota/i);
  const account = f.app.store.require<Account>('account', f.account.id);
  assert.equal(account.status, 'error');
  assert.equal(account.accessIssue?.kind,'authentication','A quota response does not repair rejected credentials');
  assert.equal(account.quota?.remainingRequests, 0);
  assert.equal(account.quota?.source, 'rate-limit');
  const cooldown = Date.parse(account.quota!.cooldownUntil!);
  assert.ok(cooldown >= before + 19000 && cooldown <= Date.now() + 19000);
  assert.equal(calls, 2);
});

test('successful discovery retires missing routes, preserves history IDs and operator capability declarations, and does not resurrect them at restart', { timeout: 10000 }, async t => {
  let currentModel = 'model-a', available = true;
  const upstream = await httpFixture(t, (_req, res) => {
    res.writeHead(available ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(available ? { data: [{ id: currentModel }] } : { error: { message: 'temporarily unavailable' } }));
  });
  const f = await fixture(t, { baseUrl: upstream + '/v1' });
  const first = await f.app.catalog.discover(f.owner.user, f.account.id, AbortSignal.timeout(5000));
  const old = first.models[0];
  f.app.store.put<ModelRoute>('model', { ...old, capabilities: ['chat', 'tools'], capabilitySource: 'operator' });
  const repeated = await f.app.catalog.discover(f.owner.user, f.account.id, AbortSignal.timeout(5000));
  assert.deepEqual(repeated.models[0].capabilities, ['chat', 'tools']);
  assert.equal(repeated.models[0].capabilitySource, 'operator');
  available = false;
  await assert.rejects(f.app.catalog.discover(f.owner.user, f.account.id, AbortSignal.timeout(5000)), { code: 'UPSTREAM' });
  assert.equal(f.app.store.require<ModelRoute>('model', old.id).enabled, true, 'A failed catalog read cannot retire known models');
  available = true; currentModel = 'model-b';
  const second = await f.app.catalog.discover(f.owner.user, f.account.id, AbortSignal.timeout(5000));
  assert.equal(second.models.length, 1); assert.equal(second.models[0].model, 'model-b');
  assert.equal(f.app.store.require<ModelRoute>('model', old.id).enabled, false);
  assert.equal(f.app.store.require<ModelRoute>('model', old.id).discoveryStatus, 'missing');
  assert.throws(() => f.app.catalog.resolve(f.owner.user, old.id), { code: 'DISABLED' });
  f.app.catalog.seed(f.owner.user);
  assert.equal(f.app.store.require<ModelRoute>('model', old.id).enabled, false);
  const listed = await f.request('/v1/models');
  assert.deepEqual((await listed.json() as { data: Array<{ id: string }> }).data.map(row => row.id), [second.models[0].id]);
  currentModel = 'model-a';
  const restored = await f.app.catalog.discover(f.owner.user, f.account.id, AbortSignal.timeout(5000));
  assert.equal(restored.models[0].id, old.id);
  assert.equal(restored.models[0].enabled, true);
  assert.equal(restored.models[0].discoveryStatus, 'present');
});

test('an API request joins the harness queue despite its own node-wide busy sample', async t => {
  let activeRequests = 0;
  const load = await httpFixture(t, (_req, res) => res.end(JSON.stringify({ activeRequests, capacity: 1 })));
  const order: string[] = [];
  const f = await fixture(t, { tag: 'cluster', completion: async () => { order.push('api'); return result('API served'); } });
  f.config.providers[0].loadProbe = { kind: 'json', url: load + '/load' };
  f.config.providers.push({ ...f.config.providers[0], id: 'sibling', label: 'Another engine on the same node', models: [{ model: 'sibling', label: 'Sibling', capabilities: ['chat'] }] });
  f.app.catalog.seed(f.owner.user);
  await f.app.catalog.loadMonitor.refresh(f.config.providers, AbortSignal.timeout(2000));
  const router = new RouteRouter(f.app.catalog);
  const harness = await router.reserve({ user: f.owner.user, preferredRouteId: f.route.id, purpose: 'coder', signal: AbortSignal.timeout(3000) });
  activeRequests = 1;
  await f.app.catalog.loadMonitor.refresh(f.config.providers, AbortSignal.timeout(2000));
  const api = f.request('/v1/chat/completions', { model: f.route.id, messages: [{ role: 'user', content: 'Bianca request' }], routing: { strategy: 'pinned', maxWaitMs: 2000 } });
  const until = Date.now() + 1000;
  while (!f.app.scheduler.queue.length && Date.now() < until) await delay(5);
  assert.equal(f.app.scheduler.queue.length, 1, 'API request must join the scheduler instead of polling outside it');
  const next = router.reserve({ user: f.owner.user, preferredRouteId: f.route.id, purpose: 'coder', signal: AbortSignal.timeout(3000), maxWaitMs: 2000 });
  activeRequests = 0; harness.release();
  const response = await api;
  assert.equal(response.status, 200); assert.equal((await response.json()).choices[0].message.content, 'API served');
  const lease = await next; order.push('harness-next'); lease.release();
  assert.deepEqual(order, ['api', 'harness-next']);
  assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 0);
});

test('only an exact refusal receipt from the configured local bridge cancels a dispatched quota attempt', {timeout:8_000}, async t => {
  let mode = '';
  const jobs: Array<string|undefined> = [];
  const upstream = await httpFixture(t,(req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/load') return res.end(JSON.stringify({activeRequests:0,capacity:1}));
    const job=typeof req.headers['x-yed1z-job-id']==='string' ? req.headers['x-yed1z-job-id'] : undefined;
    jobs.push(job);
    if(mode!=='missing-header') res.setHeader('x-yed1z-not-dispatched',mode==='wrong-header' ? 'wrong' : job ?? 'untrusted');
    res.statusCode=mode==='wrong-status' ? 500 : 503;
    res.end(JSON.stringify({error:{code:mode==='provider-code' ? 'QUOTA_RESERVE' : 'NODE_BUSY',message:'busy'},
      admitted:mode==='admitted',operationId:mode==='other-job' ? 'other' : job ?? 'untrusted'}));
  });
  const f=await fixture(t,{tag:'cluster',baseUrl:upstream+'/v1'});
  const provider=f.config.providers[0];
  provider.activation={nodeProtocol:true,modelsUrl:upstream+'/v1/models',expectedModel:f.route.model};
  provider.loadProbe={kind:'json',url:upstream+'/load'};
  t.mock.method(f.app.catalog,'activate',async()=>{});
  for (mode of ['valid','missing-header','wrong-header','other-job','admitted','wrong-status','provider-code','not-managed']) {
    provider.activation.nodeProtocol=mode!=='not-managed';
    const before=jobs.length;
    const response=await f.request('/v1/chat/completions',{model:f.route.id,stream:true,messages:[{role:'user',content:'One call'}]});
    const body=await response.json();
    assert.equal(jobs.length,before+1,mode+' must not replay a model request');
    assert.equal(response.status,mode==='wrong-status' ? 500 : 503);
    assert.equal(body.code,mode==='valid' ? 'EXTERNAL_BUSY' : 'UPSTREAM');
    if (mode==='valid') assert.equal(response.headers.get('retry-after'),'5');
    const attempt=response.headers.get('x-yed1z-credit-attempt');
    assert.ok(attempt);
    assert.equal(f.app.catalog.credits.receipt(attempt,f.owner.user.id)?.phase,mode==='valid' ? 'cancelled' : 'finished',mode);
    assert.equal(f.app.scheduler.snapshot()['fixture-resource'],0);
  }
  assert.equal(jobs.at(-1),undefined);
  assert.equal(new Set(jobs).size,jobs.length);
  assert.equal(f.app.inFlightCount,0);
});

test('preflight reports only measured recovery time and keeps a deferred DeepSeek start distinct from traffic', async t => {
  let calls=0;
  const f=await fixture(t,{providerId:'strix-nixlab1214',tag:'cluster',completion:async()=>{calls++;return result('ok');}});
  const pressure={
    profile:'dual-strix-v1', ok:false, reason:'PRESSURE_RECOVERY', cooldownUntil:(Date.now()+93_000) as unknown,
    coldStartDeferred:false,
    nodes:['01-COMPUTE','02-COMPUTE'].map(node=>({node,resident:'none',normalReserveKiB:120*1024**2,gpuActiveKiB:0,reclaimReady:true}))
  };
  const url=await httpFixture(t,(_req,res)=>res.end(JSON.stringify({
    protocol:'yed1z-node/1',scope:'registered-ingress',ok:true,durable:true,generation:1,
    activeRequests:0,queuedRequests:0,uncertainRequests:0,capacity:pressure.ok?1:0,pressure,
    resources:['strix01-memory','strix02-memory'].map(id=>({id,capacity:1,active:0,quarantined:false}))
  })));
  f.config.providers[0].loadProbe={kind:'json',url:url+'/load',pressureProfile:'dual-strix-v1'};
  const send=async()=>{
    await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(2000));
    return f.request('/v1/chat/completions',{model:f.route.id,routing:{maxWaitMs:0},messages:[{role:'user',content:'hello'}]});
  };
  const paused=await send();
  assert.equal(paused.status,503);
  const delay=Number(paused.headers.get('retry-after'));
  assert.ok(delay>=85 && delay<=93);
  const body=await paused.json();
  assert.equal(body.code,'EXTERNAL_BUSY');
  assert.match(body.error.message,/Pausa di sicurezza/);
  assert.ok(body.error.message.includes('Riprova tra '+delay+' secondi.'));
  for (pressure.cooldownUntil of [undefined,Date.now()-1,Date.now()+900_000,'private-data']) {
    const refused=await send();
    assert.equal(refused.status,503);
    assert.equal(refused.headers.get('retry-after'),'5');
    assert.doesNotMatch((await refused.json()).error.message,/Riprova tra|private-data/);
  }
  Object.assign(pressure,{ok:true,reason:'OK',coldStartDeferred:true,cooldownUntil:Date.now()+90_000});
  const cold=await send();
  assert.equal(cold.status,503);
  const coldNotice=(await cold.json()).error.message;
  assert.match(coldNotice,/DeepSeek in pausa dopo il controllo della memoria/);
  assert.doesNotMatch(coldNotice,/minuti|secondi|Riprova tra/);
  assert.equal(cold.headers.get('retry-after'),'5');
  assert.equal(calls,0);
  pressure.coldStartDeferred=false;
  assert.equal((await send()).status,200);
  assert.equal(calls,1);
  assert.equal(f.app.scheduler.snapshot()['fixture-resource'] ?? 0,0);
});

test('node launch contention honours a zero wait and retries a proven pre-launch refusal without reissuing inference', async t => {
  let attempts=0, dispatched=0;
  const f=await fixture(t,{tag:'cluster',completion:async()=>{dispatched++;return result('ok');}});
  t.mock.method(f.app.catalog,'activate',async()=>{
    if(++attempts<3) throw new AppError(503,'NODE_BUSY','Busy before launch');
  });
  const send=(maxWaitMs:number)=>f.request('/v1/chat/completions',{model:f.route.id,routing:{maxWaitMs},messages:[{role:'user',content:'hello'}]});
  const busy=await send(0);
  assert.equal(busy.status,503);
  assert.equal(busy.headers.get('retry-after'),'5');
  assert.equal((await busy.json()).code,'NODE_BUSY');
  assert.equal(attempts,1);
  const accepted=await send(2000);
  assert.equal(accepted.status,200);
  assert.equal(attempts,3);
  assert.equal(dispatched,1);
});

test('disconnect during a controller-only launch holds the reservation until the engine is ready and skips the departed client', { timeout: 12000 }, async t => {
  const checkedAfterLaunch = Promise.withResolvers<void>(), ready = Promise.withResolvers<void>();
  let probes = 0;
  const engine = await httpFixture(t, async (_req, res) => {
    const cold = probes++ === 0;
    if (!cold) { checkedAfterLaunch.resolve(); await ready.promise; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: cold ? [] : [{ id: 'fixture-model' }] }));
  });
  const inferred: string[] = [];
  const f = await fixture(t, { completion: async request => {
    inferred.push(request.messages[0].content);
    return result('Ready');
  } });
  const started = path.join(f.workspace, 'started'), release = path.join(f.workspace, 'release');
  const target = f.config.targets[0];
  target.commands.push({ id: 'start-model', label: 'Launch fixture', controllerOnly: true, argv: [process.execPath, '--input-type=module', '-e', [
    "import { existsSync, writeFileSync } from 'node:fs';",
    "import { setTimeout as delay } from 'node:timers/promises';",
    "writeFileSync('started', 'started', { flag: 'wx' });",
    "while (!existsSync('release')) await delay(10);",
  ].join('\n')] });
  f.config.providers[0].activation = { targetId: target.id, recipeId: 'start-model', modelsUrl: engine + '/v1/models', expectedModel: f.route.model, timeoutMs: 8000 };
  async function waitFor(check: () => boolean, description: string) {
    const until = Date.now() + 2500;
    while (!check() && Date.now() < until) await delay(10);
    assert.ok(check(), description);
  }
  const request = (text: string, stream = false) => f.request('/v1/chat/completions', {
    model: f.route.id, messages: [{ role: 'user', content: text }], stream, routing: { strategy: 'pinned', maxWaitMs: 8000 },
  });
  try {
    const closed = Promise.withResolvers<void>();
    f.app.server.once('request', (_req, res) => res.once('close', closed.resolve));
    const first = await request('departed', true);
    assert.equal(first.status, 200);
    await waitFor(() => existsSync(started), 'The configured launch process must start');
    await first.body!.cancel();
    await closed.promise;
    const second = request('waiting client');
    await waitFor(() => f.app.scheduler.queue.length === 1, 'The next pinned request must wait for the same resource');
    assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 1);
    await writeFile(release, 'release');
    await checkedAfterLaunch.promise;
    assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 1);
    assert.equal(f.app.scheduler.queue.length, 1);
    assert.deepEqual(inferred, []);
    ready.resolve();
    const completed = await second;
    assert.equal(completed.status, 200);
    assert.equal((await completed.json()).choices[0].message.content, 'Ready');
    assert.deepEqual(inferred, ['waiting client']);
    assert.equal(f.app.scheduler.snapshot()['fixture-resource'], 0);
  } finally {
    ready.resolve();
    await writeFile(release, 'release');
  }
});

test('one HTTP route resolves a raw model ID also advertised by multiple ACP accounts', async t => {
  const calls: InferenceRequest[] = [];
  const f = await fixture(t, { completion: async request => { calls.push(request); return result('HTTP route reached'); } });
  const http = f.app.store.require<Provider>('provider', f.route.providerId);
  const native = f.app.store.put<Provider>('provider', { ...http, id: 'acp', kind: 'antigravity', label: 'CLI' });
  for (const key of ['first', 'second']) {
    const account = f.app.store.put<Account>('account', { ...f.account, id: key, providerId: native.id });
    f.app.store.put<ModelRoute>('model', { ...f.route, id: 'mdl_' + key, providerId: native.id, accountId: account.id });
  }
  const payload = { model: f.route.model, messages: [{ role: 'user', content: 'Which account handles HTTP?' }] };
  assert.equal((await f.request('/v1/chat/completions', payload)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].connection.kind, http.kind);
  const explicitNative = await f.request('/v1/chat/completions', { ...payload, model: 'mdl_first' });
  assert.equal(explicitNative.status, 409);
  assert.equal((await explicitNative.json()).code, 'NATIVE_TARGET');
  assert.equal(calls.length, 1);
});

test('Qwen4 GPU maps effort to its thinking template before dispatch for Chat and Responses', async t => {
  const requests: InferenceRequest[] = [];
  const f = await fixture(t, { providerId: 'cuda-qwen4', tag: 'local', model: 'qwen4-35b-a3b-uncensored-gpu',
    completion: async request => { requests.push(request); return result('ok'); } });
  const model = f.route.id;
  const catalog = await (await f.request('/v1/models')).json();
  assert.deepEqual(catalog.data.find((item: {id:string}) => item.id === model).supported_reasoning_efforts, ['none','low','high','xhigh']);
  const send = (options: object) => f.request('/v1/chat/completions', { model, messages: [{role:'user', content:'OK?'}], ...options });
  for (const body of [
    {reasoning_effort:'medium'}, {reasoning_effort:'low', enable_thinking:false},
    {reasoning_effort:'none', chat_template_kwargs:{enable_thinking:true}},
    {reasoning_effort:'low', chat_template_kwargs:{reasoning_effort:'high'}},
  ]) assert.equal((await send(body)).status,400);
  assert.equal(requests.length,0);
  assert.equal((await send({reasoning_effort:'low'})).status,200);
  assert.equal((await send({chat_template_kwargs:{reasoning_effort:'xhigh'}})).status,200);
  assert.equal((await send({reasoning_effort:'none'})).status,200);
  assert.equal((await f.request('/v1/responses',{model,input:'OK?',reasoning:{effort:'high'}})).status,200);
  assert.deepEqual(requests.map(({model:m})=>[m.reasoningEffort,m.enableThinking,m.templateReasoningEffort]),[
    [undefined,true,'low'],[undefined,true,'xhigh'],[undefined,false,undefined],[undefined,true,'high']
  ]);
});
