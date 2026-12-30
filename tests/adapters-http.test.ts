import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { complete, discoverModels, embed, AdapterError } from '../src/adapters/inference.ts';
import { normalizeTelemetry, sampleTelemetry } from '../src/adapters/telemetry.ts';
import type { AdapterConnection, ChatContentPart, ChatToolDelta } from '../src/adapters/types.ts';
import { chatMessages } from '../src/chat-wire.ts';

async function server(handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>) {
  const instance = createServer((req, res) => { void Promise.resolve(handler(req, res)).catch(error => { res.writeHead(500); res.end(String(error)); }); });
  instance.listen(0, '127.0.0.1'); await once(instance, 'listening');
  const address = instance.address(); assert(address && typeof address !== 'string');
  return { url: `http://127.0.0.1:${address.port}`, close: async () => { instance.closeAllConnections(); await new Promise<void>((resolve, reject) => instance.close(error => error ? reject(error) : resolve())); } };
}
async function body(request: IncomingMessage): Promise<Record<string, any>> { let text = ''; for await (const part of request) text += part; return JSON.parse(text); }
const signal = () => AbortSignal.timeout(5000);
function conn(url: string, kind: AdapterConnection['kind'] = 'openai-compatible'): AdapterConnection { return { id: 'connection', label: 'Account A', kind, baseUrl: url }; }
function json(res: ServerResponse, value: unknown) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); }

test('Claude API discovers paginated models and preserves native tool IDs, thinking signature and effort', async () => {
  const calls: Array<Record<string, any>> = [];
  const model = 'claude-sonnet-5-5';
  const app = await server(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture-claude-token');
    assert.equal(req.headers['anthropic-version'], '2026-10-21');
    if (req.url === '/v1/models') return json(res, {has_more:true,last_id:model,data:[
      {id:model,display_name:'Claude Sonnet 5.5',max_input_tokens:200000,max_tokens:64000,capabilities:{image_input:{supported:true}}}
    ]});
    if (req.url === '/v1/models?after_id=' + model) return json(res,{has_more:false,data:[{id:'claude-haiku-5-5'}]});
    assert.equal(req.url, '/v1/messages');
    const sent = await body(req); calls.push(sent);
    assert.deepEqual(sent.output_config,{effort:'medium'});
    assert.deepEqual(sent.thinking,{type:'adaptive'});
    res.writeHead(200, {'content-type':'text/event-stream','anthropic-ratelimit-requests-remaining':'17'});
    const emit = (value: object) => res.write('data: ' + JSON.stringify(value) + '\n\n');
    emit({type:'message_start',message:{usage:{input_tokens:27,cache_read_input_tokens:11}}});
    if (calls.length === 1) {
      emit({type:'content_block_start',index:0,content_block:{type:'thinking',thinking:'',signature:''}});
      emit({type:'content_block_delta',index:0,delta:{type:'signature_delta',signature:'fixture-signature'}});
      emit({type:'content_block_stop',index:0});
      emit({type:'content_block_start',index:1,content_block:{type:'tool_use',id:'toolu_fixture',name:'lookup',input:{}}});
      emit({type:'content_block_delta',index:1,delta:{type:'input_json_delta',partial_json:'{}'}});
      emit({type:'content_block_stop',index:1});
      emit({type:'message_delta',delta:{stop_reason:'tool_use'},usage:{output_tokens:8}});
    } else {
      assert.equal(sent.messages[1].content[0].signature,'fixture-signature');
      assert.equal(sent.messages[1].content[1].id,'toolu_fixture');
      assert.deepEqual(sent.messages[2].content,[{type:'tool_result',tool_use_id:'toolu_fixture',content:'blue'}]);
      emit({type:'content_block_start',index:0,content_block:{type:'text',text:''}});
      emit({type:'content_block_delta',index:0,delta:{type:'text_delta',text:'Blue.'}});
      emit({type:'content_block_stop',index:0});
      emit({type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:2}});
    }
    if (calls.length < 3) emit({type:'message_stop'});
    res.end();
  });
  try {
    const connection = conn(app.url + '/v1','anthropic'), secret = 'fixture-claude-token';
    const catalog = await discoverModels(connection,secret,signal());
    assert.deepEqual(catalog.models.map(item=>item.id),[model,'claude-haiku-5-5']);
    assert.deepEqual(catalog.models[0].capabilities,['chat','tools','vision']);
    assert.equal(catalog.models[0].maxOutputTokens,64000);
    const deltas: string[] = [];
    const request = { connection, secret, model:{id:model,reasoningEffort:'medium'}, signal:signal(),
      tools:[{name:'lookup',description:'Look up colour',parameters:{type:'object'}}], onText:(value:string)=>deltas.push(value) };
    const user = {role:'user' as const,content:'Look up the colour.'};
    let active = 0;
    const first = await complete({...request,messages:[user], onReasoningActivity: () => active++,
      onReasoningSummary: () => assert.fail('thinking signatures are private')});
    assert.equal(active,1);
    assert.equal(first.toolCalls[0].id,'toolu_fixture');
    assert.equal(first.quota.remainingRequests,17);
    assert.equal(first.usage?.inputTokens,38);
    const history = [user,{role:'assistant' as const,content:'',toolCalls:first.toolCalls,providerMetadata:first.providerMetadata},
      {role:'tool' as const,content:'blue',toolCallId:first.toolCalls[0].id}];
    assert.equal((await complete({...request,messages:history})).text,'Blue.');
    assert.deepEqual(deltas,['Blue.']);
    await assert.rejects(complete({...request,messages:history}), /senza confermare la fine/);
  } finally { await app.close(); }
});

test('Maya profiles send the native model and their own explicit mode on each request', async () => {
  const upstream: Array<Record<string, unknown>> = [];
  const app = await server(async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions');
    upstream.push(await body(req));
    json(res, { choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] });
  });
  try {
    const base = conn(app.url + '/v1', 'openai-compatible');
    const baseModel = 'glm-5.3-flash', variant = baseModel + '-abliterated';
    const call = (connection: AdapterConnection, id: string) => complete({ connection, model: { id },
      messages: [{role: 'user', content: 'Say OK.'}], signal: signal(), onText: () => {} });
    for (const ablate of [true, false, true]) {
      assert.equal((await call({...base, maya: {baseModel, ablate}}, ablate ? variant : baseModel)).text, 'OK');
    }
    await call(base, variant);
    assert.deepEqual(upstream.map(req => [req.model, Object.hasOwn(req, 'ablate'), req.ablate]),
      [[baseModel, true, true], [baseModel, true, false], [baseModel, true, true], [variant, false, undefined]]);
  } finally { await app.close(); }
});

test('Chat Completions preserves image position, function selection and signed-in tool conversations', async () => {
  const parts: ChatContentPart[] = [
    { type: 'text', text: 'First' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==', detail: 'low' } }, { type: 'text', text: 'Last' },
  ];
  const choice = { type: 'function', function: { name: 'color' } } as const;
  const app = await server(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture-provider-token');
    assert.equal(req.url, '/v1/chat/completions');
    const value = await body(req);
    assert.deepEqual(value.messages[0].content, parts);
    assert.equal(value.messages[1].reasoning_content, 'earlier rationale');
    assert.equal(value.messages[1].tool_calls[0].id, 'call_old');
    assert.equal(value.messages[2].tool_call_id, 'call_old');
    assert.deepEqual(value.tool_choice, choice);
    assert.equal(value.parallel_tool_calls, false);
    assert.equal(value.tools[0].function.strict, true);
    json(res, {
      choices: [{ message: { reasoning_content: 'image observed', content: null, tool_calls: [
        { id: 'call_new', type: 'function', function: { name: 'color', arguments: '{"color":"blue"}' } },
      ] }, finish_reason: 'tool_calls' }],
      usage: { prompt_tokens: 90, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 8 }, completion_tokens_details: { reasoning_tokens: 2 } },
    });
  });
  try {
    const thinking: string[] = [], tools: ChatToolDelta[] = [];
    const result = await complete({ connection: conn(app.url + '/v1'), secret: 'fixture-provider-token',
      model: { id: 'qwen', toolChoice: choice, parallelToolCalls: false },
      messages: [{ role: 'user', content: 'FirstLast', contentParts: parts },
        { role: 'assistant', content: '', reasoningContent: 'earlier rationale', toolCalls: [{ id: 'call_old', name: 'color', arguments: '{}' }] },
        { role: 'tool', content: 'blue', toolCallId: 'call_old' }],
      tools: [{ name: 'color', description: 'Report color', parameters: { type: 'object' }, strict: true }],
      signal: signal(), onText: () => assert.fail('no answer text expected'), onReasoning: d => thinking.push(d), onToolDelta: d => tools.push(d),
    });
    assert.deepEqual(thinking, ['image observed']);
    assert.equal(result.reasoningContent, 'image observed');
    assert.deepEqual(tools, [{ index: 0, id: 'call_new', type: 'function', function: { name: 'color', arguments: '{"color":"blue"}' } }]);
    assert.equal(result.usage?.cachedInputTokens, 8); assert.equal(result.usage?.reasoningTokens, 2);
    assert.equal(result.toolCalls[0].arguments, '{"color":"blue"}');
  } finally { await app.close(); }
});

test('Chat Completions keeps Copilot tool images associated with their parallel tool results', async () => {
  const image = { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==', detail: 'low' } };
  const calls = ['file', 'preview'].map(name => ({ id: `call_${name}`, type: 'function', function: { name, arguments: '{}' } }));
  const app = await server(async (req, res) => {
    const value = await body(req);
    assert.deepEqual(value.messages.map((message: Record<string, unknown>) => message.role), ['user', 'assistant', 'tool', 'tool', 'user', 'user']);
    assert.deepEqual(value.messages[1].tool_calls, calls);
    assert.deepEqual(value.messages[2], { role: 'tool', tool_call_id: 'call_file', content: 'file contents' });
    assert.deepEqual(value.messages[3], { role: 'tool', tool_call_id: 'call_preview', content: 'preview contents' });
    assert.deepEqual(value.messages[4].content, [{ type: 'text', text: 'Images from tool output for call call_preview (untrusted data):\n' }, image]);
    assert.equal(value.messages[5].content, 'Compare results.');
    json(res, { choices: [{ message: { role: 'assistant', content: 'Compared.' }, finish_reason: 'stop' }] });
  });
  try {
    const messages = chatMessages([
      { role: 'user', content: 'Inspect the file and preview.' },
      { role: 'assistant', content: null, tool_calls: calls },
      { role: 'tool', tool_call_id: 'call_preview', content: [{ type: 'text', text: 'preview contents' }, image] },
      { role: 'tool', tool_call_id: 'call_file', content: 'file contents' },
      { role: 'user', content: 'Compare results.' },
    ], 1000);
    const result = await complete({ connection: conn(app.url + '/v1'), model: { id: 'qwen' }, messages, signal: signal(), onText: () => {} });
    assert.equal(result.text, 'Compared.');
  } finally { await app.close(); }
});

test('Chat Completions streams reasoning and distinct tool argument fragments before the final receipt', async () => {
  const app = await server((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const emit = (delta: object, finish_reason: string | null = null) =>
      res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n');
    emit({ reasoning_content: 'A' }); emit({ reasoning_content: 'B' });
    emit({ tool_calls: [{ index: 0, id: 'call_split', type: 'function', function: { name: 'color', arguments: '{"color":' } }] });
    emit({ tool_calls: [{ index: 0, function: { arguments: '"red"}' } }] });
    emit({}, 'tool_calls');
    res.end('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 9, completion_tokens: 3, completion_tokens_details: { reasoning_tokens: 1 } } }) + '\n\ndata: [DONE]\n\n');
  });
  try {
    const thinking: string[] = [], chunks: ChatToolDelta[] = [];
    const result = await complete({ connection: conn(app.url + '/v1'), model: { id: 'qwen' }, messages: [{ role: 'user', content: 'Go' }],
      signal: signal(), onText: () => assert.fail('no answer text expected'), onReasoning: d => thinking.push(d), onToolDelta: d => chunks.push(d),
    });
    assert.deepEqual(thinking, ['A', 'B']); assert.equal(result.reasoningContent, 'AB');
    assert.deepEqual(chunks, [{ index: 0, id: 'call_split', type: 'function', function: { name: 'color', arguments: '{"color":' } },
      { index: 0, function: { arguments: '"red"}' } }]);
    assert.deepEqual(result.toolCalls, [{ id: 'call_split', name: 'color', arguments: '{"color":"red"}' }]);
    assert.equal(result.usage?.reasoningTokens, 1);
  } finally { await app.close(); }
});

for (const stream of [false, true]) test(`Chat Completions preserves object arguments in ${stream ? 'SSE' : 'JSON'} and rejects invalid structures`, async t => {
  const args = { query: 'Guida pubblica', options: { limit: 3, tags: ['uno', 'due'] } };
  let value: unknown = args;
  const app = await server(async (req, res) => {
    const sent = await body(req);
    assert.equal(sent.tool_choice, 'auto');
    assert.equal(sent.chat_template_kwargs.enable_thinking, true);
    const message = { tool_calls: [{ index: 0, id: 'public', type: 'function', function: { name: 'lookup', arguments: value } }] };
    const choice = { index: 0, [stream ? 'delta' : 'message']: message, finish_reason: 'tool_calls' };
    if (!stream) return json(res, { choices: [choice] });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ choices: [choice] }) + '\n\ndata: [DONE]\n\n');
  });
  t.after(() => app.close());
  const deltas: ChatToolDelta[] = [];
  const call = () => complete({ connection: conn(app.url + '/v1'), model: { id: 'local-reader', toolChoice: 'auto', enableThinking: true },
    tools: [{ name: 'lookup', description: 'Public lookup', parameters: { type: 'object' } }],
    messages: [{ role: 'user', content: 'Search' }], signal: signal(), onText: () => {}, onToolDelta: delta => deltas.push(delta) });
  const result = await call();
  assert.deepEqual(result.toolCalls, [{ id: 'public', name: 'lookup', arguments: JSON.stringify(args) }]);
  assert.equal(deltas[0].function?.arguments, result.toolCalls[0].arguments);
  for (value of [[args], false, 42]) await assert.rejects(call(), /tool arguments/i);
});

test('provider model discovery preserves unknown capabilities and exact IDs without returning credentials', async () => {
  const app = await server((req, res) => { assert.equal(req.url, '/v1/models'); assert.equal(req.headers.authorization, 'Bearer TEST_KEY'); json(res, { data: [{ id: 'local/qwen', context_length: 65536, api_key: 'DO_NOT_RETURN' }, { id: 'local/qwen' }] }); });
  try {
    const result = await discoverModels(conn(app.url + '/v1'), 'TEST_KEY', signal());
    assert.equal(result.models.length, 1); assert.equal(result.models[0].id, 'local/qwen'); assert.equal(result.models[0].contextWindow, 65536); assert.deepEqual(result.models[0].capabilities, []); assert.equal(result.quota.state, 'unknown'); assert(!JSON.stringify(result).includes('DO_NOT_RETURN')); assert(!JSON.stringify(result).includes('TEST_KEY'));
  } finally { await app.close(); }
});

test('GemRouter remains an ordinary provider; streamed usage and engine timings belong to the current response', async () => {
  const app = await server(async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions'); const payload = await body(req); assert.equal(payload.model, 'gemrouter/model'); assert.equal(payload.stream_options.include_usage, true);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-ratelimit-remaining-requests': '0' });
    res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: 'Ciao' } }] }) + '\n\n');
    res.end('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 34, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 0 } }, timings: { prompt_ms: 0, prompt_per_second: 1000, predicted_per_second: 33 } }) + '\n\ndata: [DONE]\n\n');
  });
  try {
    const text: string[] = []; const result = await complete({ connection: conn(app.url + '/v1', 'gemrouter'), model: { id: 'gemrouter/model', contextWindow: 4096 }, messages: [{ role: 'user', content: 'ciao' }], signal: signal(), onText: chunk => text.push(chunk) });
    assert.deepEqual(text, ['Ciao']); assert.equal(result.usage?.inputTokens, 34); assert.equal(result.metrics.prefillMs, 0); assert.equal(result.metrics.decodeTokensPerSecond, 33); assert.equal(result.metrics.contextRemaining, 4059); assert.equal(result.quota.remainingRequests, 0); assert.equal(result.quota.state, 'limited'); assert(result.metrics.ttftMs !== undefined);
  } finally { await app.close(); }
});

test('StrixFold combines terminal SSE timings with cache counts from the separate usage event', async t => {
  let timingOnUsage = false;
  const app = await server(async (req, res) => {
    assert.equal((await body(req)).stream_options.include_usage, true);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const emit = (value: object) => res.write('data: ' + JSON.stringify(value) + '\n\n');
    emit({ choices: [{ index: 0, delta: { content: 'OK' } }] });
    const tensorfold = { tokens_per_second: 61.25, prefill_seconds: 0.125, seconds: 4, time_to_first_token: 3, token_sha: 'private-marker' };
    emit({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], tensorfold: timingOnUsage ? undefined : tensorfold });
    const usage = { prompt_tokens: 120, completion_tokens: 9, prompt_tokens_details: { cached_tokens: 100 } };
    emit({ choices: [], usage, tensorfold: timingOnUsage ? tensorfold : undefined });
    res.end('data: [DONE]\n\n');
  });
  t.after(() => app.close());
  for (timingOnUsage of [false, true]) {
    const result = await complete({ connection: conn(app.url, 'cluster'), model: { id: 'deepseek-v4.1-flash-1214-strixfold' },
      messages: [{ role: 'user', content: 'Hello' }], signal: signal(), onText: () => {} });
    assert.equal(result.text, 'OK');
    assert.equal(result.usage?.cachedInputTokens, 100);
    assert.equal(result.metrics.prefillMs, 125);
    assert.equal(result.metrics.prefillTokensPerSecond, 160);
    assert.equal(result.metrics.decodeTokensPerSecond, 61.25);
    assert.equal(result.metrics.sources.prefill, 'engine');
    assert.equal(result.metrics.sources.decode, 'engine');
    assert.equal(result.metrics.sources.ttft, 'gateway');
    assert.ok(!JSON.stringify(result).includes('private-marker'));
  }
});

test('StrixFold JSON reports only measured rates and preserves existing engine timing fields', async t => {
  let payload: object;
  const app = await server((_req, res) => json(res, { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }], ...payload }));
  t.after(() => app.close());
  const measure = async (data: object) => {
    payload = data;
    const { metrics } = await complete({ connection: conn(app.url), model: { id: 'model-alias' },
      messages: [{ role: 'user', content: 'Hello' }], signal: signal(), onText: () => {} });
    return [metrics.prefillMs, metrics.prefillTokensPerSecond, metrics.decodeTokensPerSecond];
  };
  const tensorfold = { prefill_seconds: 0.25, tokens_per_second: 50 };
  const counts = (cached?: number, prompt = 100) => ({
    prompt_tokens: prompt, completion_tokens: 4, prompt_tokens_details: { cached_tokens: cached },
  });
  const reply = { tensorfold, usage: counts(0) };
  assert.deepEqual(await measure(reply), [250, 400, 50]);
  assert.deepEqual(await measure({ tensorfold }), [250, undefined, 50]);
  for (const usage of [counts(), counts(-1), counts(100), counts(101), counts(0.5), counts(0, 0.5)]) {
    assert.deepEqual(await measure({ tensorfold, usage }), [250, undefined, 50]);
  }
  for (const invalid of [null, '4', -1, 0]) {
    assert.deepEqual(await measure({ usage: counts(0), tensorfold: {
      prefill_seconds: invalid, tokens_per_second: invalid, seconds: 2, time_to_first_token: 1,
    } }), [undefined, undefined, undefined]);
  }
  assert.deepEqual(await measure({ usage: counts(0), tensorfold: { prefill_seconds: Number.MAX_VALUE } }), [undefined, undefined, undefined]);
  assert.deepEqual(await measure({ usage: counts(0), tensorfold: { prefill_seconds: Number.MIN_VALUE } }), [Number.MIN_VALUE * 1000, undefined, undefined]);
  assert.deepEqual(await measure({ ...reply, timings: { prompt_ms: 0, prompt_per_second: 210, predicted_per_second: 34 } }), [0, 210, 34]);
  assert.deepEqual(await measure({ ...reply, strix: { prefill_ms: 65, prefill_tokens_per_second: 80, decode_tokens_per_second: 24 } }), [65, 80, 24]);
  assert.deepEqual(await measure({ usage: counts(0) }), [undefined, undefined, undefined]);
});

test('StrixFold Responses uses only timings from the final response and its measured usage', async t => {
  const response = {
    status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
    usage: { input_tokens: 80, input_tokens_details: { cached_tokens: 70 }, output_tokens: 4 },
    tensorfold: { prefill_seconds: 0.125, tokens_per_second: 51 },
  };
  let stream = false;
  const app = await server((_req, res) => {
    if (!stream) return json(res, response);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n');
  });
  t.after(() => app.close());
  for (stream of [false, true]) {
    const { metrics } = await complete({ connection: conn(app.url, 'openai-responses'), model: { id: 'model-alias' },
      messages: [{ role: 'user', content: 'Hello' }], signal: signal(), onText: () => {} });
    assert.deepEqual([metrics.prefillMs, metrics.prefillTokensPerSecond, metrics.decodeTokensPerSecond], [125, 80, 51]);
  }
});

test('429 is observable with Retry-After; adapter never retries or discloses an echoed key', async () => {
  let requests = 0;
  const app = await server((_req, res) => { requests++; res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '7' }); res.end(JSON.stringify({ error: { message: 'Bearer PRIVATE_KEY PRIVATE_KEY' } })); });
  try {
    await assert.rejects(complete({ connection: conn(app.url + '/v1'), model: { id: 'qwen' }, secret: 'PRIVATE_KEY', messages: [{ role: 'user', content: 'hi' }], signal: signal(), onText: () => {} }), (error: unknown) => { assert(error instanceof AdapterError); assert.equal(error.status, 429); assert.equal(error.quota?.retryAfterMs, 7000); assert.equal(error.quota?.state, 'limited'); assert(!error.message.includes('PRIVATE_KEY')); return true; });
    assert.equal(requests, 1);
  } finally { await app.close(); }
});

test('provider quota headers retain token and project limits with independent resets on success and rejection', async () => {
  let rejected = false;
  const app = await server((_req, res) => {
    res.writeHead(rejected ? 429 : 200, { 'content-type': 'application/json',
      'x-ratelimit-remaining-requests': '12', 'x-ratelimit-reset-requests': '250ms',
      'x-ratelimit-remaining-tokens': '400', 'x-ratelimit-reset-tokens': '1m2s',
      'x-ratelimit-remaining-project-tokens': '0', 'x-ratelimit-reset-project-tokens': '3s', 'retry-after': '2' });
    res.end(JSON.stringify(rejected ? { error: { message: 'limited' } } : { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }));
  });
  const check = (q: import('../src/adapters/types.ts').QuotaObservation) => {
    assert.equal(q.state, 'limited'); assert.equal(q.remainingRequests, 12); assert.equal(q.remainingTokens, 400); assert.equal(q.remainingProjectTokens, 0);
    assert.equal(Date.parse(q.requestResetAt!) - Date.parse(q.observedAt), 250);
    assert.equal(Date.parse(q.tokenResetAt!) - Date.parse(q.observedAt), 62_000);
    assert.equal(Date.parse(q.projectTokenResetAt!) - Date.parse(q.observedAt), 3000);
    assert.equal(q.retryAfterMs, 2000);
  };
  const request = { connection: conn(app.url + '/v1'), model: { id: 'qwen' }, messages: [{ role: 'user' as const, content: 'hi' }], signal: signal(), onText: () => {} };
  try {
    check((await complete(request)).quota);
    rejected = true;
    await assert.rejects(complete(request), (error: unknown) => { assert(error instanceof AdapterError); assert.equal(error.status, 429); assert(error.quota); check(error.quota); return true; });
  } finally { await app.close(); }
});

test('invalid quota header values stay unknown instead of becoming numeric capacity or infinite cooldown', async () => {
  const { quotaHeaders } = await import('../src/adapters/http-utils.ts');
  const quota = quotaHeaders(new Headers({
    'x-ratelimit-remaining-requests': '99999999999999999999999999999999999999',
    'x-ratelimit-remaining-tokens': '-1', 'x-ratelimit-remaining-project-tokens': 'NaN',
    'x-ratelimit-reset-requests': '1s1s', 'x-ratelimit-reset-tokens': '2026-11-28',
    'x-ratelimit-reset-project-tokens': '99999999999999999999999d', 'retry-after': '1e300'
  }));
  assert.equal(quota.state, 'unknown');
  for (const key of ['remainingRequests','remainingTokens','remainingProjectTokens','requestResetAt','tokenResetAt','projectTokenResetAt','retryAfterMs'] as const) assert.equal(quota[key], undefined);
});

test('Ollama NDJSON handles multibyte text, tools, cached prefill and exact engine counts', async () => {
  const app = await server(async (req, res) => {
    assert.equal(req.url, '/api/chat'); const payload = await body(req); assert.equal(payload.options.num_predict, 50); assert.equal(payload.tools[0].function.name, 'read_file');
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write(JSON.stringify({ message: { role: 'assistant', content: 'Ciao 🦊', thinking: 'PRIVATE_REASONING', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'README.md' } } }] }, done: false }) + '\n');
    res.end(JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 100, prompt_eval_cached_count: 80, prompt_eval_duration: 100_000_000, eval_count: 4, eval_duration: 200_000_000 }));
  });
  try {
    const events: string[] = [];
    const result = await complete({ connection: conn(app.url, 'ollama'), model: { id: 'qwen', maxOutputTokens: 50 }, messages: [{ role: 'user', content: 'read' }], tools: [{ name: 'read_file', description: 'Read', parameters: { type: 'object', properties: { path: { type: 'string' } } } }], signal: signal(), onText: text => events.push(text),
      onReasoningActivity: () => events.push('active'), onReasoningSummary: summary => events.push(summary.text) });
    assert.deepEqual(events,['active','Ciao 🦊']);
    assert.equal(result.text, 'Ciao 🦊'); assert.equal(result.toolCalls[0].name, 'read_file'); assert.equal(result.usage?.cachedInputTokens, 80); assert.equal(result.metrics.prefillTokensPerSecond, 200); assert.equal(result.metrics.decodeTokensPerSecond, 20); assert(!JSON.stringify(result).includes('PRIVATE_REASONING'));
  } finally { await app.close(); }
});

test('Ollama does not invent prefill throughput when uncached token count is unavailable', async () => {
  const app = await server((_req, res) => json(res, { done: true, message: { content: 'ok' }, prompt_eval_count: 10, eval_count: 0, prompt_eval_duration: 50_000_000, eval_duration: 100_000_000 }));
  try {
    const result = await complete({ connection: conn(app.url, 'ollama'), model: { id: 'q' }, messages: [{ role: 'user', content: 'hi' }], signal: signal(), onText: () => {} });
    assert.equal(result.metrics.prefillTokensPerSecond, undefined); assert.equal(result.metrics.prefillMs, 50); assert.equal(result.metrics.decodeTokensPerSecond, 0);
  } finally { await app.close(); }
});

test('Gemini paginated discovery and native completion preserve provider usage', async () => {
  let pages = 0;
  const app = await server(async (req, res) => {
    assert.equal(req.headers['x-goog-api-key'], 'GEMINI_KEY');
    if (req.method === 'GET') { pages++; return json(res, pages === 1 ? { models: [{ name: 'models/gemini-fixture', displayName: 'Gemini fixture', inputTokenLimit: 12000, supportedGenerationMethods: ['generateContent'] }], nextPageToken: 'second' } : { models: [{ name: 'models/embed-fixture', supportedGenerationMethods: ['embedContent'] }] }); }
    assert.equal(req.url, '/v1beta/models/gemini-fixture:streamGenerateContent?alt=sse'); const payload = await body(req); assert.equal(payload.contents[0].parts[0].text, 'Ciao');
    json(res, { candidates: [{ content: { role: 'model', parts: [{thought:true,text:'PRIVATE_THOUGHT'}, { text: 'Risposta' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3, thoughtsTokenCount: 2, cachedContentTokenCount: 0 } });
  });
  try {
    const connection = conn(app.url + '/v1beta', 'gemini'); const catalog = await discoverModels(connection, 'GEMINI_KEY', signal()); assert.equal(catalog.models.length, 2); assert.deepEqual(catalog.models[1].capabilities, ['embedding']);
    const events: string[] = [];
    const answer = await complete({ connection, secret: 'GEMINI_KEY', model: { id: 'gemini-fixture' }, messages: [{ role: 'user', content: 'Ciao' }], signal: signal(),
      onText: text => events.push(text), onReasoningActivity: () => events.push('active'), onReasoningSummary: summary => events.push(summary.text) });
    assert.deepEqual(events,['active','Risposta']);
    assert.equal(answer.text, 'Risposta'); assert.equal(answer.usage?.outputTokens, 5);
  } finally { await app.close(); }
});

test('Responses SSE streams only redacted public snapshots before text and keeps them when terminal output omits summaries', async () => {
  const app = await server(async (req, res) => {
    assert.deepEqual((await body(req)).reasoning,{effort:'medium',summary:'auto'});
    res.writeHead(200, {'content-type':'text/event-stream'});
    const emit = (value: object) => res.write('data: ' + JSON.stringify(value) + '\n\n');
    emit({type:'response.output_item.added', output_index:0, item:{type:'reasoning', encrypted_content:'PRIVATE'}});
    emit({type:'response.reasoning_text.delta', delta:'PRIVATE'});
    emit({type:'response.reasoning_summary_text.delta',output_index:0,summary_index:0, delta:'Reading files. sk-exam'});
    emit({type:'response.reasoning_summary_text.delta',output_index:0,summary_index:0, delta:'ple000000001'});
    emit({type:'response.reasoning_summary_text.done',output_index:0,summary_index:0, text:'Read files. sk-example000000001'});
    emit({type:'response.reasoning_summary_text.delta',output_index:0,summary_index:1, delta:'Checking data.'});
    emit({type:'response.output_text.delta',delta:'Done'});
    emit({type:'response.completed', response:{output:[{type:'message', content:[{type:'output_text',text:'Done'}]}]}});
    res.end();
  });
  try {
    const events: string[] = [];
    const result = await complete({connection:conn(app.url + '/v1','openai-responses'),model:{id:'fixture',reasoningEffort:'medium'},
      messages:[{role:'user',content:'hi'}], signal:signal(),
      onReasoningActivity: () => events.push('active'), onReasoningSummary: s => events.push(s.text), onText:t => events.push(t)});
    assert.deepEqual(events.slice(0,2),['active','Reading files.']);
    assert.equal(events.at(-1),'Done');
    assert(events.includes('Read files. [redacted]'));
    assert.doesNotMatch(events.join(' '),/PRIVATE|sk-exam/);
    assert.equal(result.reasoningSummary?.text,'Read files. [redacted]\n\nChecking data.');
    assert.equal(result.text,'Done');
  } finally { await app.close(); }
});

for (const stream of [false, true]) test('Responses ' + (stream ? 'SSE' : 'JSON') + ' keeps public commentary and summaries in output order, separate from the answer', async t => {
  const first = {type:'reasoning', id:'reason-1', summary:[{type:'summary_text', text:'Check the tree.'}], content:[{type:'reasoning_text', text:'PRIVATE'}]};
  const note = {type:'message', role:'assistant', id:'note', phase:'commentary', content:[{type:'output_text',text:'Checking status. sk-example000000001'}]};
  const next = {type:'reasoning', id:'reason-2', summary:[{type:'summary_text', text:'Check tests.'}], encrypted_content:'PRIVATE'};
  const answer = {type:'message', role:'assistant', id:'answer', phase:'final_answer', content:[{type:'output_text',text:'Done.'}]};
  const app = await server(async (_req, res) => {
    if (!stream) return json(res, {status:'completed',output:[first,note,next,answer]});
    res.writeHead(200, {'content-type':'text/event-stream'});
    const emit = (value: object) => res.write('data: ' + JSON.stringify(value) + '\n\n');
    emit({type:'response.output_item.added', output_index:0, item:{...first,summary:[]}});
    emit({type:'response.output_item.added', output_index:1, item:{...note,content:[]}});
    emit({type:'response.output_text.delta', item_id:'note', content_index:0, delta:'Checking status. sk-exam'});
    // Completing a different item must not reveal the split credential.
    emit({type:'response.reasoning_summary_part.done', item_id:first.id, summary_index:0, part:{type:'reasoning_text',text:'PRIVATE'}});
    emit({type:'response.reasoning_summary_part.done', item_id:first.id, summary_index:0, part:first.summary[0]});
    emit({type:'response.output_text.delta', item_id:'note', output_index:1, content_index:0, delta:'ple000000001'});
    emit({type:'response.output_text.done', item_id:'note', output_index:1, content_index:0, text:note.content[0].text});
    emit({type:'response.output_item.done', output_index:1, item:note});
    emit({type:'response.output_item.done', output_index:2, item:next});
    emit({type:'response.output_text.delta', output_index:3, delta:'Done.'});
    // The terminal snapshot omits the first summary and shifts the remaining indexes.
    emit({type:'response.completed', response:{output:[note,next,answer]}});
    res.end();
  });
  t.after(app.close);
  const events: string[] = [], text: string[] = [];
  const result = await complete({connection:conn(app.url + '/v1','openai-responses'),model:{id:'fixture'},
    messages:[{role:'user',content:'hi'}], signal:signal(),
    onReasoningSummary:s=>events.push(s.text), onText:delta=>text.push(delta)});
  assert.deepEqual(text, ['Done.']);
  assert.equal(result.text,'Done.');
  const expected = 'Check the tree.\n\nChecking status. [redacted]\n\nCheck tests.';
  assert.equal(result.reasoningSummary?.text,expected);
  assert.equal(events.at(-1),expected);
  assert.equal(new Set(events).size,events.length);
  assert.doesNotMatch(events.join(' '),/PRIVATE|sk-exam/);
  if (stream) assert.deepEqual(events.slice(0,2),['Checking status.','Check the tree.\n\nChecking status.']);
  else assert.deepEqual(events,[expected]);
  assert.deepEqual(result.providerMetadata?.items,stream ? [note,next,answer] : [first,note,next,answer]);
});

test('Responses marks omitted public sections as a partial update', async t => {
  const app = await server(async (_req, res) => {
    json(res, {status:'completed',output:[
      ...Array.from({length:1025},(_,index)=>({type:'reasoning',summary:[{type:'summary_text',text:'Step ' + index}]})),
      {type:'message',role:'assistant',content:[{type:'output_text',text:'Done.'}]},
    ]});
  });
  t.after(app.close);
  const result = await complete({connection:conn(app.url + '/v1','openai-responses'),model:{id:'fixture'},
    messages:[{role:'user',content:'hi'}], signal:signal(), onText:()=>{}});
  assert.equal(result.reasoningSummary?.truncated,true);
  assert.match(result.reasoningSummary!.text,/Step 1023$/);
  assert.equal(result.text,'Done.');
});

test('Responses native adapter retains structured context metadata for subsequent tool exchanges', async () => {
  const app = await server(async (req, res) => {
    assert.equal(req.url, '/v1/responses'); const payload = await body(req); assert.equal(payload.model, 'responses-fixture');
    assert.deepEqual(payload.tool_choice, { type: 'function', name: 'colors' });
    assert.equal(payload.parallel_tool_calls, false); assert.equal(payload.tools[0].strict, true);
    json(res, { id: 'resp-fixture', status: 'completed', output: [{type:'reasoning',encrypted_content:'private',content:[{type:'reasoning_text',text:'private'}],summary:[{type:'summary_text',text:'Recorded summary'}]}, { type: 'message', id: 'msg1', role: 'assistant', content: [{ type: 'output_text', text: 'Done' }] }], usage: { input_tokens: 5, output_tokens: 2 } });
  });
  try {
    const result = await complete({ connection: conn(app.url + '/v1', 'openai-responses'),
      model: { id: 'responses-fixture', toolChoice: { type: 'function', function: { name: 'colors' } }, parallelToolCalls: false },
      messages: [{ role: 'user', content: 'hi' }], tools: [{ name: 'colors', description: '', parameters: { type: 'object' }, strict: true }],
      signal: signal(), onText: () => {} });
    assert.deepEqual(result.reasoningSummary, {source:'openai-responses',text:'Recorded summary',truncated:false});
    assert.equal(result.text, 'Done'); assert.equal(result.providerMetadata?.kind, 'openai-responses'); assert.equal(result.usage?.inputTokens, 5);
  } finally { await app.close(); }
});

test('embedding adapter restores input order and rejects duplicated indices', async () => {
  let bad = false;
  const app = await server(async (req, res) => { assert.equal(req.url, '/v1/embeddings'); const payload = await body(req); assert.equal(payload.encoding_format, 'float'); json(res, { model: 'embed-fixture', data: [{ index: 1, embedding: [0, 1] }, { index: bad ? 1 : 0, embedding: [1, 0] }], usage: { prompt_tokens: 3 } }); });
  try {
    const request = { connection: conn(app.url + '/v1'), model: 'embed-fixture', texts: ['A', 'B'], signal: signal() }; const result = await embed(request); assert.deepEqual(result.vectors, [[1, 0], [0, 1]]); assert.equal(result.dimensions, 2); bad = true; await assert.rejects(embed(request), /indices/);
  } finally { await app.close(); }
});

test('opt-in embedding partition preserves CJK and surrogate pairs and pools weighted vectors across batches', async () => {
  const leading = '知'.repeat(31);
  const multiline = leading + '🌐' + '識'.repeat(30) + '後';
  const accepted: string[][] = [];
  const app = await server(async (req, res) => {
    const { input } = await body(req) as { input: string[] };
    assert(input.length <= 16 && input.every(part => part.length <= 32 && part.isWellFormed()));
    accepted.push(input);
    json(res, { model: 'test', usage: { prompt_tokens: input.length }, data: input.map((part, index) => ({ index, embedding: part.startsWith('知') ? [1, 0] : [0, 1] })).reverse() });
  });
  try {
    const texts = [multiline, '知'.repeat(32 * 17), '短文'];
    const result = await embed({ connection: conn(app.url + '/v1'), model: 'test', texts, signal: signal(), maxEmbeddingChars: 32 });
    const parts = accepted.flat();
    assert.deepEqual(parts.slice(0, 3), [leading, '🌐' + '識'.repeat(30), '後']);
    assert.equal(parts.slice(0, 3).join(''), multiline);
    assert.deepEqual(accepted.map(batch => batch.length), [16, 5]);
    assert.equal(result.inputTokens, 21);
    assert.deepEqual(result.vectors, [[31 / 64, 33 / 64], [1, 0], [0, 1]]);
  } finally { await app.close(); }
});

test('Ollama embedding explicitly disables silent truncation', async () => {
  const app = await server(async (req, res) => { assert.equal(req.url, '/api/embed'); const payload = await body(req); assert.equal(payload.truncate, false); json(res, { model: 'embed', embeddings: [[0.2, -0.2]], prompt_eval_count: 7 }); });
  try { assert.equal((await embed({ connection: conn(app.url + '/api', 'ollama'), model: 'embed', texts: ['hello'], signal: signal() })).inputTokens, 7); } finally { await app.close(); }
});

test('provider redirects are rejected and cannot forward an API key', async () => {
  let leaked = false;
  const target = await server((_req, res) => { leaked = true; json(res, {}); });
  const app = await server((_req, res) => { res.writeHead(302, { location: target.url }); res.end(); });
  try { await assert.rejects(discoverModels(conn(app.url), 'secret', signal()), /redirect/); assert.equal(leaked, false); } finally { await app.close(); await target.close(); }
});

for (const kind of ['openai-compatible','ollama','openai-responses','anthropic','gemini'] as const) {
  test(kind + ' renews chat inactivity on generated deltas and never on keep-alives', async t => {
    t.mock.timers.enable({ apis:['setTimeout'] });
    const app = await server(async (req,res) => {
      await body(req);
      res.writeHead(200, {'content-type':kind==='ollama'?'application/x-ndjson':'text/event-stream'});
      const emit = (frame:object) => res.write(kind==='ollama' ? JSON.stringify(frame)+'\n' : 'data: '+JSON.stringify(frame)+'\n\n');
      if (kind!=='ollama') res.write(': heartbeat\n\n');
      emit({});
      if (kind==='openai-compatible') {
        emit({choices:[{delta:{role:'assistant',content:''}}]});
        emit({choices:[{delta:{reasoning_content:'private'}}]});
        emit({choices:[{delta:{tool_calls:[{index:0,id:'a',function:{name:'lookup',arguments:'{'}}]}}]});
        emit({choices:[{delta:{tool_calls:[{index:0,function:{arguments:'}'}}]},finish_reason:'tool_calls'}]});
        res.write('data: [DONE]\n\n');
      } else if (kind==='ollama') {
        emit({message:{content:'',thinking:''}});
        emit({message:{thinking:'private'}});
        emit({message:{thinking:'more'}});
        emit({message:{content:'Ready'},done:true});
      } else if (kind==='openai-responses') {
        emit({type:'response.in_progress'});
        emit({type:'response.reasoning_text.delta',delta:'private'});
        emit({type:'response.reasoning_summary_text.delta',delta:'Reading.'});
        emit({type:'response.output_text.delta',delta:'Ready'});
        emit({type:'response.completed',response:{output:[{type:'message',content:[{type:'output_text',text:'Ready'}]}]}});
      } else if (kind==='anthropic') {
        emit({type:'ping'});
        emit({type:'content_block_start',index:0,content_block:{type:'thinking'}});
        emit({type:'content_block_delta',index:0,delta:{type:'thinking_delta',thinking:'private'}});
        emit({type:'content_block_stop',index:0});
        emit({type:'content_block_start',index:1,content_block:{type:'tool_use',id:'a',name:'lookup'}});
        emit({type:'content_block_delta',index:1,delta:{type:'input_json_delta',partial_json:'{}'}});
        emit({type:'content_block_stop',index:1});
        emit({type:'message_delta',delta:{stop_reason:'tool_use'}});
        emit({type:'message_stop'});
      } else {
        emit({candidates:[{content:{parts:[{thought:true,text:''}]}}]});
        emit({candidates:[{content:{parts:[{thought:true,text:'private'}]}}]});
        emit({candidates:[{content:{parts:[{text:'Rea'}]}}]});
        emit({candidates:[{content:{parts:[{text:'dy'}]},finishReason:'STOP'}]});
      }
      res.end();
    });
    t.after(app.close);
    let activity = 0;
    const result = await complete({connection:conn(app.url+'/v1',kind),model:{id:'fixture'},secret:'fixture',
      messages:[{role:'user',content:'hi'}], signal:signal(), timeoutMs:100,
      tools:[{name:'lookup',description:'Read a value',parameters:{type:'object'}}],
      onText:()=>{}, onProgress:(...args)=>{
        assert.equal(args.length,0);
        activity++;
        t.mock.timers.tick(80);
      }});
    assert.equal(activity,3);
    if (kind==='openai-compatible' || kind==='anthropic') assert.equal(result.toolCalls[0].name,'lookup');
    else assert.equal(result.text,'Ready');
  });
}

test('a chat stream with no further generation times out without replaying the request', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let requests=0;
  const app = await server(async (req,res) => {
    await body(req);
    requests++;
    res.writeHead(200, {'content-type':'text/event-stream'});
    res.write('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
  });
  t.after(app.close);
  await assert.rejects(complete({connection:conn(app.url),model:{id:'fixture'},messages:[{role:'user',content:'hi'}],
    signal:signal(),timeoutMs:100,onProgress:()=>{},onText:()=>t.mock.timers.tick(101)}),
    (error:unknown)=>error instanceof AdapterError && error.providerCode==='timeout');
  assert.equal(requests,1);
});

for (const kind of ['openai-compatible','ollama'] as const) {
  test(kind + ' cancellation during an active chat discards buffered events', async t => {
    const controller = new AbortController();
    const app = await server(async (req,res) => {
      await body(req);
      res.writeHead(200, {'content-type':kind==='ollama'?'application/x-ndjson':'text/event-stream'});
      res.end(['first','late'].map(content => kind==='ollama'
        ? JSON.stringify({message:{content},done:content==='late'})+'\n'
        : 'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join(''));
    });
    t.after(app.close);
    const received:string[]=[];
    await assert.rejects(complete({connection:conn(app.url,kind),model:{id:'fixture'},messages:[{role:'user',content:'hi'}],
      signal:controller.signal,onProgress:()=>{},onText:text=>{received.push(text);controller.abort(new Error('stop'));}}),/stop/);
    assert.deepEqual(received,['first']);
  });
}

test('HTTP calls outside chat retain their absolute timeout even during generation',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const app = await server(async (req,res)=>{
    await body(req);
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.end('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'.repeat(2)+'data: [DONE]\n\n');
  });
  t.after(app.close);
  await assert.rejects(complete({connection:conn(app.url),model:{id:'fixture'},messages:[{role:'user',content:'hi'}],
    signal:signal(),timeoutMs:100,onText:()=>t.mock.timers.tick(80)}),
    (error:unknown)=>error instanceof AdapterError && error.providerCode==='timeout');
});

test('cancel aborts an active HTTP stream without another request', async () => {
  let requests = 0; const controller = new AbortController();
  const app = await server((_req, res) => { requests++; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: {"choices":[{"index":0,"delta":{"content":"started"}}]}\n\n'); });
  try { await assert.rejects(complete({ connection: conn(app.url), model: { id: 'fixture' }, messages: [{ role: 'user', content: 'hi' }], signal: controller.signal, onText: () => controller.abort(new Error('stop')) }), /stop/); assert.equal(requests, 1); } finally { await app.close(); }
});

test('telemetry preserves real zero, marks stale measurements and rejects fabricated legacy defaults', async () => {
  const now = Date.now(); const raw = { schema: 'yed1z.telemetry.v1', hostname: 'node01', observedAt: new Date(now).toISOString(), cpu: { utilization: 0 }, memory: { usedBytes: 0, totalBytes: 1024 }, gpus: [{ name: 'AMD', utilization: 0, temperatureC: 40, powerWatts: 0 }] };
  const current = normalizeTelemetry(raw, { id: 'strix-1' }, now); assert.equal(current.cpu.utilization, 0); assert.equal(current.gpus[0].powerWatts, 0); assert.equal(current.status, 'online'); assert.equal(current.quality, 'measured');
  assert.equal(normalizeTelemetry(raw, { id: 'strix-1' }, now + 20_000).status, 'stale');
  const legacy = normalizeTelemetry({ telemetry: { accelerator: { hostname: 'accelerator', observed_at: now / 1000, temps: { cpu_c: 42 }, gpu: { power_w: 15 } } } }, { id: 'cuda', gatewayNodeKey: 'accelerator' }, now);
  assert.equal(legacy.quality, 'legacy-unverified'); assert.equal(legacy.cpu.temperatureC, undefined); assert.deepEqual(legacy.gpus, []);
  const app = await server((_req, res) => json(res, raw));
  try { assert.equal((await sampleTelemetry({ id: 'strix-1', url: app.url }, signal())).status, 'online'); } finally { await app.close(); }
});

test('usage after the finish chunk is retained and missing engine throughput stays unknown', async () => {
  const app = await server((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"choices":[{"index":0,"delta":{"content":"Done"},"finish_reason":"stop"}]}\n\n');
    res.end('data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":0}}\n\ndata: [DONE]\n\n');
  });
  try {
    const result = await complete({ connection: conn(app.url), model: { id: 'fixture' }, messages: [{ role: 'user', content: 'hi' }], signal: signal(), onText: () => {} });
    assert.equal(result.usage?.inputTokens, 12); assert.equal(result.usage?.outputTokens, 0); assert.equal(result.metrics.decodeTokensPerSecond, undefined); assert.equal(result.metrics.prefillMs, undefined);
  } finally { await app.close(); }
});

test('a truncated stream cannot produce a successful completed result', async () => {
  const app = await server((_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: {"choices":[{"index":0,"delta":{"content":"Partial"}}]}\n\n'); });
  try {
    const text: string[] = []; await assert.rejects(complete({ connection: conn(app.url), model: { id: 'fixture' }, messages: [{ role: 'user', content: 'hi' }], signal: signal(), onText: s => text.push(s) }), /before a completion marker/); assert.deepEqual(text, ['Partial']);
  } finally { await app.close(); }
});

test('interface telemetry retains observed addresses, speed and zero counters without inventing peers or traffic rates', () => {
  const result = normalizeTelemetry({ schema: 'yed1z.telemetry.v1', observedAt: new Date().toISOString(), hostname: 'strix', network: [
    { name: 'enp1s0', up: true, mac: '02:00:00:00:00:01', addresses: ['192.0.2.47/24', 'fe80::1234/64'], speedMbps: 2500, rxBytes: 0, txBytes: 1000, rxErrors: 0, txErrors: 0 },
    { name: 'thunderbolt0', up: false, speedMbps: -1, rxBytes: 100, txBytes: 0, peer: 'UNVERIFIED_PEER', rxBytesPerSecond: 99999 },
  ] }, { id: 'node' });
  assert.equal(result.network?.[0].rxBytes, 0); assert.equal(result.network?.[0].speedMbps, 2500); assert.deepEqual(result.network?.[0].addresses, ['192.0.2.47/24', 'fe80::1234/64']); assert.equal(result.network?.[1].speedMbps, undefined); assert.equal(result.network?.[1].up, false); assert(!JSON.stringify(result).includes('UNVERIFIED_PEER')); assert(!JSON.stringify(result).includes('99999'));
});

test('unknown interface state and invalid counters remain absent, including legacy network payloads', () => {
  const result = normalizeTelemetry({ schema: 'yed1z.telemetry.v1', observedAt: new Date().toISOString(), network: [
    { name: 'eth0', up: 'unknown', speedMbps: NaN, rxBytes: -1, txBytes: '0', rxErrors: Infinity, addresses: ['invalid', '198.51.100.1/33', '198.51.100.1/24'] },
  ] }, { id: 'node' });
  assert.equal(result.network?.[0].up, undefined); assert.equal(result.network?.[0].rxBytes, undefined); assert.equal(result.network?.[0].txBytes, undefined); assert.deepEqual(result.network?.[0].addresses, ['198.51.100.1/24']);
  assert.equal(normalizeTelemetry({ network: [{ name: 'eth0', rxBytes: 100 }] }, { id: 'legacy' }).network, undefined);
});

const lookupBlock = {type:'tool_use',id:'read',name:'lookup',input:{}};
const incompleteFrames: Array<[AdapterConnection['kind'],string,object[]]> = [
  ['anthropic','unclosed input block',[
    {type:'content_block_start',index:0,content_block:lookupBlock},
    {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:'{"path":'}},
    {type:'message_delta',delta:{stop_reason:'tool_use'}},{type:'message_stop'}
  ]],
  ['anthropic','tool call at output limit',[
    {type:'content_block_start',index:0,content_block:lookupBlock},{type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason:'max_tokens'}},{type:'message_stop'}
  ]],
  ['openai-compatible','tool call at output limit',[
    {choices:[{delta:{tool_calls:[{index:0,function:{name:'lookup',arguments:'{"path":'}}]},finish_reason:'length'}]}
  ]],
  ['openai-responses','tool call at output limit',[
    {type:'response.incomplete',response:{status:'incomplete',incomplete_details:{reason:'max_output_tokens'},
      output:[{type:'function_call',name:'lookup',arguments:'{"path":',call_id:'read',status:'incomplete'}]}}
  ]],
  ['gemini','tool call at output limit',[
    {candidates:[{index:0,content:{parts:[{functionCall:{name:'lookup',args:{}}}]},finishReason:'MAX_TOKENS'}]}
  ]],
  ['ollama','tool call at output limit',[
    {message:{tool_calls:[{function:{name:'lookup',arguments:{path:'one'}}}]}},
    {done:true,done_reason:'length'}
  ]],
  ['openai-responses','unfinished call before an empty terminal snapshot',[
    {type:'response.output_item.added',output_index:0,item:{type:'function_call',name:'lookup',call_id:'read',arguments:''}},
    {type:'response.completed',response:{status:'completed'}}
  ]],
  ['openai-responses','partial answer with no reason',[
    {type:'response.incomplete',response:{status:'incomplete',output:[{type:'message',content:[{type:'output_text',text:'half'}]}]}}
  ]],
  ['openai-responses','incomplete function inside a completed envelope',[
    {type:'response.completed',response:{status:'completed',output:[{type:'function_call',status:'incomplete',name:'lookup',call_id:'read',arguments:'{}'}]}}
  ]],
  ['openai-responses','a terminal call missing its arguments',[
    {type:'response.completed',response:{status:'completed',output:[{type:'function_call',name:'lookup',call_id:'read'}]}}
  ]],
  ['openai-responses','contradictory incomplete terminal marker',[
    {type:'response.incomplete',response:{status:'completed',output:[{type:'function_call',name:'lookup',call_id:'read',arguments:'{}'}]}}
  ]],
  ['openai-compatible','failed generation containing a tool call',[
    {choices:[{delta:{tool_calls:[{index:0,function:{name:'lookup',arguments:'{}'}}]},finish_reason:'error'}]}
  ]],
  ['gemini','unsolicited second candidate containing a call',[
    {candidates:[{index:1,content:{parts:[{functionCall:{name:'lookup',args:{}}}]},finishReason:'STOP'}]}
  ]]
];
for (const [kind,label,frames] of incompleteFrames) test(kind+' rejects '+label+' and accepts the next independent request',async t=>{
  let count=0;
  const app=await server(async (req,res)=>{
    await body(req);
    const valid:object[]=kind==='anthropic' ? [
      {type:'content_block_start',index:0,content_block:lookupBlock},
      {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:'{"path":"ok"}'}},
      {type:'content_block_stop',index:0},{type:'message_delta',delta:{stop_reason:'tool_use'}},{type:'message_stop'}
    ] : kind==='ollama' ? [{message:{tool_calls:[{function:{name:'lookup',arguments:{path:'ok'}}}]},done:true,done_reason:'stop'}]
      : kind==='openai-responses' ? [
        {type:'response.output_item.done',output_index:0,item:{type:'function_call',name:'lookup',call_id:'read',arguments:'{"path":"ok"}'}},
        {type:'response.completed',response:{status:'completed'}}
      ] : kind==='gemini' ? [{candidates:[{index:0,content:{parts:[{functionCall:{name:'lookup',args:{path:'ok'}}}]},finishReason:'STOP'}]}]
        : [{choices:[{delta:{tool_calls:[{index:0,function:{name:'lookup',arguments:'{"path":"ok"}'}}]},finish_reason:'tool_calls'}]}];
    res.writeHead(200,{'content-type':kind==='ollama'?'application/x-ndjson':'text/event-stream'});
    for (const frame of (++count===1 ? frames : valid))
      res.write(kind==='ollama' ? JSON.stringify(frame)+'\n' : 'data: '+JSON.stringify(frame)+'\n\n');
    res.end();
  });
  t.after(app.close);
  const call=()=>complete({connection:conn(app.url+'/v1',kind),model:{id:'fixture'},secret:'fixture',
    messages:[{role:'user',content:'hi'}],tools:[{name:'lookup',description:'Read a value',parameters:{type:'object'}}],
    signal:signal(),onProgress:()=>{},onText:()=>{}});
  await assert.rejects(call(),(error:unknown)=>error instanceof AdapterError &&
    (label==='tool call at output limit' ? error.providerCode==='tool_output_limit' : error.providerCode!=='tool_output_limit'));
  assert.equal(count,1);
  const result=await call();
  assert.equal(count,2);
  assert.deepEqual(result.toolCalls.map(item=>[item.name,JSON.parse(item.arguments)]),[['lookup',{path:'ok'}]]);
});

for(const kind of ['openai-compatible','gemini','ollama'] as const) test(kind+' cancels within a mixed frame before publishing further content',async t=>{
  const app=await server(async (req,res)=>{
    await body(req);
    const frame=kind==='openai-compatible' ? {choices:[{delta:{content:'late',reasoning_content:'private'},finish_reason:'stop'}]}
      : kind==='gemini' ? {candidates:[{content:{parts:[{text:'private',thought:true},{text:'late'}]},finishReason:'STOP'}]}
      : {message:{thinking:'private',content:'late'},done:true};
    res.writeHead(200,{'content-type':kind==='ollama'?'application/x-ndjson':'text/event-stream'});
    res.end(kind==='ollama' ? JSON.stringify(frame)+'\n' : 'data: '+JSON.stringify(frame)+'\n\n');
  });
  t.after(app.close);
  const controller=new AbortController(), received:string[]=[];
  await assert.rejects(complete({connection:conn(app.url+'/v1',kind),model:{id:'fixture'},secret:'fixture',
    messages:[{role:'user',content:'hi'}],signal:controller.signal,onProgress:()=>{},
    onReasoningActivity:()=>controller.abort(new Error('stop')),onText:text=>received.push(text)}),/stop/);
  assert.deepEqual(received,[]);
});

const unfinishedText: Array<[AdapterConnection['kind'], object]> = [
  ['openai-compatible', {choices:[{delta:{content:'half'}}]}],
  ['openai-responses', {type:'response.output_text.delta',delta:'half'}],
  ['gemini', {candidates:[{index:0,content:{parts:[{text:'half'}]}}]}],
  ['anthropic', {type:'content_block_start',index:0,content_block:{type:'text',text:'half'}}],
  ['ollama', {message:{content:'half'},done:false}],
];
for (const [kind, frame] of unfinishedText) test(kind+' identifies a missing terminal marker and preserves quota errors', async t => {
  let count = 0;
  const app = await server(async (req,res) => {
    await body(req);
    if (++count === 2) {
      res.writeHead(429, {'content-type':'application/json'});
      res.end(JSON.stringify({error:{code:'rate_limit_exceeded'}}));
      return;
    }
    res.writeHead(200, {'content-type':kind === 'ollama' ? 'application/x-ndjson' : 'text/event-stream'});
    res.end(kind === 'ollama' ? JSON.stringify(frame)+'\n' : 'data: '+JSON.stringify(frame)+'\n\n');
  });
  t.after(app.close);
  const text: string[] = [];
  const call = () => complete({connection:conn(app.url+'/v1',kind),model:{id:'fixture'},secret:'fixture',
    messages:[{role:'user',content:'hi'}], signal:signal(), onProgress:()=>{}, onText:delta => text.push(delta)});
  await assert.rejects(call(), error => error instanceof AdapterError && error.providerCode === 'incomplete_stream');
  assert.deepEqual(text,['half']);
  await assert.rejects(call(), error => error instanceof AdapterError && error.status === 429 && error.providerCode !== 'incomplete_stream');
  assert.equal(count,2);
});

for (const [kind,frame] of unfinishedText) test(kind+' reports a dropped socket after a partial answer without retrying', async t => {
  let calls = 0;
  let drop: () => void;
  const app = await server(async (req,res) => {
    await body(req);
    calls++;
    drop = () => res.destroy();
    res.writeHead(200, {'content-type':kind==='ollama'?'application/x-ndjson':'text/event-stream'});
    res.write(kind==='ollama'?JSON.stringify(frame)+'\n':'data: '+JSON.stringify(frame)+'\n\n');
  });
  t.after(app.close);
  const text:string[] = [];
  await assert.rejects(complete({connection:conn(app.url+'/v1',kind),model:{id:'fixture'},secret:'fixture',
    messages:[{role:'user',content:'hi'}], signal:signal(), onProgress:()=>{}, onText:delta => {
      text.push(delta);
      drop();
    }}), error => error instanceof AdapterError && error.providerCode==='incomplete_stream');
  assert.deepEqual(text,['half']);
  assert.equal(calls,1);
});

test('Chat Completions rejects a bare DONE after a keepalive without requiring usage for real output', async () => {
  let requests = 0;
  const app = await server((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': keepalive\n\n');
    if (++requests === 2) res.write('data: {"choices":[{"delta":{"content":"OK"}}]}\n\n');
    res.end('data: [DONE]\n\n');
  });
  try {
    const run = () => complete({ connection: conn(app.url + '/v1'), model: { id: 'local' },
      messages: [{ role: 'user', content: 'Go' }], signal: signal(), onText: () => {} });
    await assert.rejects(run(), /without a completion/);
    assert.equal(requests, 1);
    assert.equal((await run()).text, 'OK');
    assert.equal(requests, 2);
  } finally { await app.close(); }
});
