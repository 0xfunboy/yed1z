import { performance } from 'node:perf_hooks';
import { AdapterError,baseURL,checkedJSON,cleanLabel,endpoint,headers,integer,pinnedFetch,quotaFromLimits,quotaHeaders,readJSON,record,responseError,unknownQuota } from './http-utils.ts';
import { addUsageMetrics,baseMetrics } from './metrics.ts';
import { enrichOllamaModels } from './ollama-info.ts';
import { completeOllama } from './ollama.ts';
import { completeClaudeCli, completeClaudeSubscription, inspectClaudeCli, inspectClaudeSubscription } from './claude-cli.ts';
import type { AdapterConnection,DiscoveredModel,DiscoveryResult,EmbeddingResult,EmbedRequest,InferenceRequest,InferenceResult,ModelSelection } from './types.ts';
import type { Profile } from './vendor/core/types.ts';
import { createHttpCompleter,HttpProviderError } from './vendor/providers/http.ts';
import { validReasoningEffort } from '../model-reasoning.ts';

export { AdapterError } from './http-utils.ts';
export { addUsageMetrics,baseMetrics } from './metrics.ts';
export function profile(connection: AdapterConnection, model: ModelSelection): Profile {
  const kind = connection.kind === 'cluster' || connection.kind === 'gemrouter' ? 'openai-compatible' : connection.kind;
  if (kind === 'ollama' || kind === 'claude-cli') throw new Error('This provider uses its own adapter.');
  return { id: connection.id, name: connection.label, kind, accountId: connection.accountId ?? connection.id, model: model.id,
    ...(connection.kind === 'openai-compatible' && connection.maya ? { maya: connection.maya } : {}),
    contextWindow: model.contextWindow, maxOutputTokens: model.maxOutputTokens, temperature: model.temperature,
    topP: model.topP, stop: model.stop, enableThinking: model.enableThinking,
    reasoningEffort: model.reasoningEffort, templateReasoningEffort: model.templateReasoningEffort, reasoningBudgetTokens: model.reasoningBudgetTokens,
    toolChoice: model.toolChoice, parallelToolCalls: model.parallelToolCalls,
    ...(connection.baseUrl ? { baseUrl: connection.baseUrl } : {}), ...(connection.command ? { command: connection.command } : {}),
    ...(connection.args ? { args: connection.args } : {}), ...(connection.env ? { env: connection.env } : {}) };
}

/** One model invocation only. Scheduling/retries/tool execution belong to the orchestrator. */
export async function complete(request: InferenceRequest): Promise<InferenceResult> {
  if (request.connection.kind === 'ollama') return completeOllama(request);
  if (request.connection.kind === 'claude-cli') {
    if (request.connection.claudeSubscription) return completeClaudeSubscription(request);
    if (request.connection.includedUsageOnly) throw new AdapterError('Claude Console a consumo è disabilitato.', 409);
    return completeClaudeCli(request);
  }
  if (['codex', 'antigravity'].includes(request.connection.kind)) throw new AdapterError('Use runNativeAgent for an official coding-agent runtime.');
  baseURL(request.connection); // Reject query credentials before the shared transport.
  request.signal.throwIfAborted();
  const started = performance.now(); let first: number | undefined;
  let observed = false;
  const onReasoningActivity = () => {
    if (!observed) request.onReasoningActivity?.();
    observed = true;
  };
  try {
    const result = await createHttpCompleter({ requestTimeoutMs: request.timeoutMs ?? 15 * 60_000,
      admissionOrigin: request.connection.admissionOrigin }).complete({ profile: profile(request.connection, request.model), apiKey: request.secret,
      messages: request.messages, tools: request.tools ?? [], signal: request.signal, outputSchema:request.outputSchema,
      generationWatch:request.generationWatch, onReasoning: request.onReasoning, onToolDelta: request.onToolDelta, onProgress: request.onProgress,
      onReasoningActivity, onReasoningSummary: request.onReasoningSummary,
      onText: text => { first ??= performance.now(); request.onText(text); } });
    const metrics = baseMetrics(started, first, request.model);
    addUsageMetrics(metrics, result.usage); if (result.usage) metrics.sources.usage = 'provider';
    if (result.engineTiming) {
      Object.assign(metrics, result.engineTiming);
      if (metrics.prefillMs !== undefined || metrics.prefillTokensPerSecond !== undefined) metrics.sources.prefill = 'engine';
      if (metrics.decodeTokensPerSecond !== undefined) metrics.sources.decode = 'engine';
    }
    const quota = quotaFromLimits(result.limits ?? { remainingRequests: result.remainingRequests });
    return { text: result.text, reasoningSummary: result.reasoningSummary, ...(result.reasoningContent !== undefined ? { reasoningContent: result.reasoningContent } : {}),
      toolCalls: result.toolCalls, usage: result.usage, finishReason: result.finishReason, providerMetadata: result.providerMetadata, metrics, quota };
  } catch (error) {
    request.signal.throwIfAborted();
    if (error instanceof HttpProviderError) {
      const quota = quotaFromLimits(error.limits, error.status);
      throw new AdapterError(error.message, error.status, quota,error.code);
    }
    throw error;
  }
}

export async function discoverModels(connection: AdapterConnection, secret?: string, providedSignal?: AbortSignal, options: { metadata?: boolean } = {}): Promise<DiscoveryResult> {
  if (['codex', 'antigravity'].includes(connection.kind)) throw new AdapterError('Use inspectNative for official CLI model discovery.');
  const signal = providedSignal ? AbortSignal.any([providedSignal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000);
  if (connection.kind === 'claude-cli') {
    if (connection.claudeSubscription) return inspectClaudeSubscription(connection, signal);
    return inspectClaudeCli(connection, secret, signal);
  }
  const models = new Map<string, DiscoveredModel>(); let quota = unknownQuota(); const warnings: string[] = [];
  let pageToken: string | undefined; const cursors = new Set<string>();
  for (let page = 0; page < 20; page++) {
    const url = endpoint(connection, connection.kind === 'ollama' ? '/api/tags' : '/models');
    if (connection.kind === 'gemini') { url.searchParams.set('pageSize', '1000'); if (pageToken) url.searchParams.set('pageToken', pageToken); }
    if (connection.kind === 'anthropic' && pageToken) url.searchParams.set('after_id', pageToken);
    const response = await pinnedFetch(url, { headers: headers(connection, secret), signal }); quota = quotaHeaders(response.headers, response.status);
    if (!response.ok) throw await responseError(response,signal,quota,'Model discovery');
    const data = record(await readJSON(response, signal));
    const rows = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : undefined;
    if (!rows || rows.length > 2000) throw new AdapterError('Incomplete model catalog. The previous catalog is preserved.');
    for (const item of rows) {
      const row = record(item);
      if (connection.kind === 'anthropic' && row.lifecycle === 'retired') continue;
      let id = cleanLabel(row.id ?? row.model ?? row.name);
      if (connection.kind === 'gemini') id = id.replace(/^models\//, '');
      if (!id) throw new AdapterError('A model entry is missing its identifier. The previous catalog is preserved.');
      if (models.has(id)) continue;
      const advertised = Array.isArray(row.capabilities) ? row.capabilities : [];
      const methods = Array.isArray(row.supportedGenerationMethods) ? row.supportedGenerationMethods : [];
      const capabilities: DiscoveredModel['capabilities'] = [];
      const offeredEfforts = row.supported_reasoning_efforts ?? row.supportedReasoningEfforts;
      const standardEffort = ['openai-compatible','openai-responses','cluster','gemrouter'].includes(connection.kind);
      let efforts = standardEffort && Array.isArray(offeredEfforts) ? [...new Set(offeredEfforts.filter(validReasoningEffort))] : [];
      if (advertised.includes('completion') || advertised.includes('chat') || methods.includes('generateContent')) capabilities.push('chat');
      if (advertised.includes('tools')) capabilities.push('tools');
      if (advertised.includes('embedding') || methods.includes('embedContent') || methods.includes('batchEmbedContents')) capabilities.push('embedding');
      if (advertised.includes('vision')) capabilities.push('vision');
      if (connection.kind === 'anthropic') {
        capabilities.push('chat', 'tools');
        if (record(record(row.capabilities).image_input).supported === true) capabilities.push('vision');
        const effort = record(record(row.capabilities).effort);
        efforts = Object.keys(effort).filter(level => validReasoningEffort(level) && record(effort[level]).supported === true);
      }
      const contextWindow = integer(row.contextWindow ?? row.context_window ?? row.maxContextTokens ?? row.contextLength ?? row.context_length ?? row.inputTokenLimit ?? row.max_context_length ?? row.max_input_tokens);
      const maxOutputTokens = connection.kind === 'anthropic' ? integer(row.max_tokens)
        : standardEffort ? integer(row.max_output_tokens ?? row.maxOutputTokens) : undefined;
      models.set(id, { id, label: cleanLabel(row.displayName ?? row.display_name ?? row.name ?? row.id, id), ...(contextWindow ? { contextWindow } : {}), ...(maxOutputTokens ? {maxOutputTokens} : {}), ...(efforts.length && { supportedReasoningEfforts: efforts }), capabilities, capabilitySource: advertised.length || methods.length || connection.kind === 'anthropic' ? 'provider' : 'unknown' });
    }
    pageToken = connection.kind === 'gemini' && typeof data.nextPageToken === 'string' ? data.nextPageToken : undefined;
    if (connection.kind === 'anthropic' && data.has_more === true) {
      if (typeof data.last_id !== 'string' || !data.last_id) throw new AdapterError('Incomplete Claude model catalog. The previous catalog is preserved.');
      pageToken = data.last_id;
    }
    if (!pageToken) break;
    if (cursors.has(pageToken) || page === 19) throw new AdapterError('Incomplete paginated model catalog. The previous catalog is preserved.');
    cursors.add(pageToken);
  }
  const discovered = [...models.values()];
  if (connection.kind === 'ollama' && options.metadata !== false) warnings.push(...await enrichOllamaModels(connection, discovered, secret, signal));
  return { models: discovered, quota, warnings };
}

/** Dense vectors come only from a configured embedding model, never hashes of text. */
export async function embed(request: EmbedRequest): Promise<EmbeddingResult> {
  if (!['ollama', 'cluster', 'gemrouter', 'openai-compatible', 'openai-responses'].includes(request.connection.kind)) throw new AdapterError('This connection has no embedding adapter. Select an Ollama or OpenAI-compatible embedding model.');
  if (!request.model || request.model.length > 300 || !Array.isArray(request.texts) || request.texts.length < 1 || request.texts.length > 128 || request.texts.some(text => typeof text !== 'string' || text.length > 500_000) || Buffer.byteLength(JSON.stringify(request.texts)) > 4 * 1024 * 1024) throw new AdapterError('Invalid or oversized embedding batch.');
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]);
  const limit = request.maxEmbeddingChars;
  if (limit === undefined) return embedBatch(request, request.texts, signal);
  if (!Number.isInteger(limit) || limit < 32 || limit > 4096) throw new AdapterError('Invalid embedding input character limit.');
  if (request.texts.every(text => text.length <= limit)) return embedBatch(request, request.texts, signal);

  const vectors: number[][] = []; let model: string | undefined, dimensions = 0, inputTokens: number | undefined = 0;
  let batch: EmbeddingPart[] = [];
  for (const part of embeddingParts(request.texts, limit)) {
    batch.push(part);
    if (batch.length === 16) {
      await consume(batch);
      batch = [];
    }
  }
  if (batch.length) await consume(batch);
  if (vectors.some(vector => vector.some(value => !Number.isFinite(value)))) throw new AdapterError('Embedding pooling produced a non-finite value.');
  return { model: model ?? request.model, dimensions, vectors, ...(inputTokens !== undefined ? { inputTokens } : {}) };

  async function consume(parts: EmbeddingPart[]) {
    const result = await embedBatch(request, parts.map(part => part.text), signal);
    if (model !== undefined && (result.model !== model || result.dimensions !== dimensions)) throw new AdapterError('Embedding response changed model or dimensions between batches.');
    model = result.model;
    dimensions = result.dimensions;
    inputTokens = inputTokens === undefined || result.inputTokens === undefined ? undefined : inputTokens + result.inputTokens;
    for (const [index, part] of parts.entries()) {
      const vector = result.vectors[index];
      const pooled = vectors[part.input];
      if (!pooled) vectors[part.input] = vector.map(value => value * part.weight);
      else for (let i = 0; i < vector.length; i++) pooled[i] += vector[i] * part.weight;
    }
  }
}

interface EmbeddingPart { input: number; text: string; weight: number; }

function* embeddingParts(texts: string[], limit: number): Generator<EmbeddingPart> {
  for (const [input, text] of texts.entries()) {
    if (text.length <= limit) {
      yield { input, text, weight: 1 };
      continue;
    }
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + limit, text.length);
      // Keep a UTF-16 surrogate pair together at the boundary.
      if (/^[\uDC00-\uDFFF]/u.test(text.slice(end, end + 1))) end--;
      yield { input, text: text.slice(start, end), weight: (end - start) / text.length };
      start = end;
    }
  }
}

async function embedBatch(request: EmbedRequest, texts: string[], signal: AbortSignal): Promise<EmbeddingResult> {
  const send = () => embeddingResponse(request,texts,signal);
  return request.invokeBatch ? request.invokeBatch(Math.ceil(Buffer.byteLength(JSON.stringify(texts))/3),send) : send();
}
async function embeddingResponse(request: EmbedRequest, texts: string[], signal: AbortSignal): Promise<EmbeddingResult> {
  const ollama = request.connection.kind === 'ollama';
  const { data,quota } = await checkedJSON(request.connection, ollama ? '/api/embed' : '/embeddings', request.secret, signal,
    { model: request.model, input: texts, ...(ollama ? { truncate: false } : { encoding_format: 'float' }) });
  const raw = record(data); let vectors: unknown[];
  if (ollama) vectors = Array.isArray(raw.embeddings) ? raw.embeddings : [];
  else {
    const rows = Array.isArray(raw.data) ? raw.data.map(record) : [];
    if (rows.length !== texts.length || rows.some(row => integer(row.index) === undefined) || new Set(rows.map(row => row.index)).size !== rows.length || rows.some(row => Number(row.index) >= rows.length)) throw new AdapterError('Embedding response has invalid input indices.');
    vectors = rows.sort((a, b) => Number(a.index) - Number(b.index)).map(row => row.embedding);
  }
  const dimensions = Array.isArray(vectors[0]) ? vectors[0].length : 0;
  if (vectors.length !== texts.length || dimensions < 1 || dimensions > 65_536 || vectors.some(vector => !Array.isArray(vector) || vector.length !== dimensions || vector.some(n => typeof n !== 'number' || !Number.isFinite(n)))) throw new AdapterError('Embedding response has invalid dimensions or non-finite values.');
  const usage = record(raw.usage); const inputTokens = integer(ollama ? raw.prompt_eval_count : usage.prompt_tokens ?? usage.total_tokens);
  return { ...(quota.state!=='unknown' ? {quota} : {}), model: cleanLabel(raw.model, request.model), dimensions, vectors: vectors as number[][], ...(inputTokens !== undefined ? { inputTokens } : {}) };
}
