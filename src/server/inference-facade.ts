import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import type { User, Provider, ModelRoute } from '../contracts.ts';
import type { Config } from '../config.ts';
import type { Catalog } from '../catalog.ts';
import type { Store } from '../store.ts';
import type { InferenceRequest, InferenceResult } from '../adapters/types.ts';
import { ConnectionHealth } from '../connection-health.ts';
import { accountsForModel } from '../model-accounts.ts';
import { localInferenceSource } from '../inference-sources.ts';
import { aliasRoutes, historicalOutputBudget, isLegacyModelName, legacyCatalogEntries, matchApiModel } from '../model-aliases.ts';
import { chatMessages, chatTools, generationOptions } from '../chat-wire.ts';
import { promptTokenBudget } from '../shared/context-budget.ts';
import { activityDeadline } from '../adapters/activity-deadline.ts';
import { reasoningOutputTarget, templateGenerationOptions } from '../model-reasoning.ts';
import { routingPreferences } from '../request-policy.ts';
import { LARGE_WINDOW_TOKENS, qualifiedQwenWindow, STANDARD_MESSAGE_CHARS } from '../message-limits.ts';
import { fromResponses, ResponsesOutput } from '../responses-facade.ts';
import { compatibleModelProfile, RouteRouter } from '../routing.ts';
import { AppError, assert, id, integer, now, safeError, str } from '../util.ts';
import { body, json, MAX_HTTP_BODY_BYTES, STANDARD_CONTEXT_CHARS, sendHttpError } from './http.ts';
import type { HttpIngress } from './ingress.ts';
import { harnessFormat } from './harness-format.ts';

const qwenChatGuidance = [
    'Write the final answer in the explicitly requested language, or otherwise in the language of the latest user request.',
    'Use that language consistently in prose, including headings, table cells and summaries of tool results. Translate ordinary prose from other languages when summarizing.',
    'Keep standard technical terms as appropriate, and preserve code, identifiers, paths and verbatim quotations exactly.',
    'Move to the next action or answer once you have enough information.',
    'Use the structured interface for tool calls. Keep serialized call markup out of prose and reasoning, and put requested markup examples in code fences.',
    'Avoid repeating a call with the same arguments unless its result can change and you need to check it again.'
].join(' ');

function isQwenGufo(route: ModelRoute): boolean {
    return route.providerId === 'strix-qwen' && route.model === 'qwen38-uncensored-gufo';
}

export interface InferenceFacadeContext {
    config: Config;
    ingress: HttpIngress;
    store: Store;
    catalog: Catalog;
    shutdown: AbortSignal;
    complete: (request: InferenceRequest) => Promise<InferenceResult>;
    trackInFlight: (delta: number) => void;
    authenticate: () => User;
}

// An engine cache failure does not authorize silently discarding visual input.
function isPrefixBoundaryFailure(error: unknown): boolean {
    return safeError(error).includes("stable prefix is not a token boundary");
}

export async function apiFacade(context: InferenceFacadeContext, req: IncomingMessage, res: ServerResponse, user: User, pathname: string, defaultChatModel?: string): Promise<void> {
    if (pathname === '/v1/models' && (req.method === 'GET' || req.method === 'HEAD')) {
        const accounts = new Map(context.catalog.accounts(user).map(account => [account.id, account]));
        const models = context.catalog.models(user).filter(model => model.enabled &&
            (!context.config.includedUsageOnly || accounts.get(model.accountId)?.accessPolicy?.permissions.interactive !== false));
        const aliases=aliasRoutes(context.config,models);
        const health = new ConnectionHealth(context.catalog);
        const data = models.map(m => {
            const provider = context.store.require<Provider>('provider', m.providerId);
            const capabilities = m.effectiveCapabilities ?? m.capabilities;
            return { id: m.id, capabilities, object: 'model', created: Math.floor(Date.parse(provider.createdAt) / 1000),
                readiness: health.route(m),
                owned_by: m.providerId, name: m.label, underlying_model: m.mayaAbliteration?.baseModel ?? m.model,
                ...(m.mayaAbliteration ? {variant: 'abliterated'} : {}), context_length: m.contextWindow,
                ...(m.supportedReasoningEfforts?.length ? {supported_reasoning_efforts: m.supportedReasoningEfforts,
                    ...(m.defaultReasoningEffort ? {default_reasoning_effort: m.defaultReasoningEffort} : {})} : {}),
                aliases: [...aliases].filter(([, routes]) => routes.some(route => route.id === m.id)).map(([name]) => name),
                endpoints: !capabilities.includes('chat') ? [] : ['codex', 'antigravity', 'claude-cli'].includes(provider.kind) ? ['conversation'] : ['conversation', 'chat/completions', 'responses'] };
        });
        const byId = new Map(data.map(record => [record.id, record]));
        const stableIds = legacyCatalogEntries(aliases).filter(entry => !byId.has(entry.id))
            .map(({ id, route, max_input_tokens, max_output_tokens }) => ({
                ...byId.get(route.id), id, route_id: route.id, max_input_tokens, max_output_tokens
            }));
        json(res, 200, { object: 'list', data: [...data, ...stableIds] });
        return;
    }
    const responses = pathname === '/v1/responses';
    assert((responses || pathname === '/v1/chat/completions') && req.method === 'POST', 404, 'NOT_FOUND', 'Endpoint non supportato.');
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Profilo lettore.');
    const input = await body(req, context.ingress.reserve(req, 'inference', user.id));
    if (res.destroyed) return;
    user = context.authenticate();
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Profilo lettore.');
    assert(input.vision_fallback === undefined || input.vision_fallback === 'error' || input.vision_fallback === 'text-only',
        400, 'VISION_FALLBACK', 'vision_fallback accetta error oppure text-only.');
    const missingModel = input.model === undefined || (typeof input.model === 'string' && !input.model.trim());
    const selected = str(!responses && missingModel ? defaultChatModel : input.model, 'Modello'), available = context.catalog.models(user);
    const familyScope = available.some(route => route.id === selected) ? 'provider' : 'api-model';
    const candidates = matchApiModel(context.config, available, selected);
    // ACP/CLI routes belong to conversations. Only HTTP routes can resolve a shared
    // underlying name here. Explicit route IDs still receive their usual policy errors.
    const httpMatches = candidates.filter(route => {
        const kind = context.store.require<Provider>('provider', route.providerId).kind;
        return kind !== 'antigravity' && kind !== 'codex' && kind !== 'claude-cli';
    });
    const matches = httpMatches.length ? httpMatches : candidates;
    const preferences = routingPreferences(user, context.catalog, input.routing, { strategy: 'pinned', fallbackRouteIds: [] });
    const family = preferences.accountSelection === 'same-model';
    assert(matches.length <= 1 || (family && accountsForModel(context.catalog, matches[0], matches, familyScope).length === matches.length), 400, 'AMBIGUOUS_MODEL', 'Più account offrono questo modello. Usa l’ID della rotta restituito da /v1/models.');
    const route = matches[0];
    assert(route, 404, 'MODEL', 'Modello non trovato.');
    assert(context.store.require<Provider>('provider', route.providerId).kind !== 'claude-cli', 409, 'CLI_CONVERSATION_ONLY', 'Claude Code è disponibile nella chat personale della Control Room.');
    const configured = context.config.providers.find(provider => provider.id === route.providerId);
    const compatibleIds = new Set(available.filter(model => compatibleModelProfile(route, model)).map(model => model.id));
    let remaining = family ? accountsForModel(context.catalog, route, available, familyScope).filter(candidate => {
        const kind = context.store.require<Provider>('provider', candidate.providerId).kind;
        return kind !== 'codex' && kind !== 'antigravity' && kind !== 'claude-cli';
    }).map(r => r.id) : [...new Set([route.id, ...(preferences.strategy === 'auto' ? preferences.fallbackRouteIds.filter(id => compatibleIds.has(id)) : [])])];
    const managed = remaining.length === 1 && remaining[0] === route.id && configured?.activation?.nodeProtocol === true &&
        localInferenceSource(configured) && configured.activation.expectedModel === (route.mayaAbliteration?.baseModel ?? route.model);
    // Reserve the entire qualified slot even when admission waits for another request.
    const fastQwen = managed ? qualifiedQwenWindow(route) : undefined;
    const windowFloor = fastQwen ?? LARGE_WINDOW_TOKENS;
    const largeWindow = (route.contextWindow ?? 0) >= windowFloor;
    // Incoming UTF-8 JSON already fits the byte limit. A decoded string cannot contain
    // more UTF-16 code units than that envelope. Tokenization belongs to the engine.
    const maxMessageChars = largeWindow ? MAX_HTTP_BODY_BYTES : STANDARD_MESSAGE_CHARS;
    const b: Record<string, unknown> = responses ? fromResponses(input, maxMessageChars) : input;
    const messages = chatMessages(b.messages, maxMessageChars);
    const tools = chatTools(b.tools);
    const outputSchema = responses ? undefined : harnessFormat(b.response_format);
    if (outputSchema) {
        assert(route.harnessToolTransport==='json-proposals' && context.store.require<Provider>('provider',route.providerId).kind==='openai-compatible' &&
            preferences.strategy==='pinned' && !family,400,'HARNESS_ROUTE','Le proposte YED1Z richiedono un modello compatibile selezionato esplicitamente.');
        assert(!tools.length && b.tool_choice===undefined && b.parallel_tool_calls===undefined &&
            !messages.some(message=>message.role==='tool' || message.toolCalls?.length),
            400,'HARNESS_FORMAT','La proposta YED1Z non accetta strumenti nativi.');
    }
    const formatBytes=outputSchema ? Buffer.byteLength(JSON.stringify(b.response_format)) : 0;
    const hasImages = messages.some(message => message.contentParts?.some(part => part.type === 'image_url'));
    const requiredCapabilities = [...(tools.length ? ['tools'] : []), ...(hasImages ? ['vision'] : [])];
    // Text, tool arguments and schemas consume context. Image bytes have a separate HTTP size limit.
    const textSize = JSON.stringify({ messages: messages.map(({contentParts, ...textMessage}) => textMessage), tools }).length + formatBytes;
    const needsLargeWindow = messages.some(message => message.content.length > STANDARD_MESSAGE_CHARS) || textSize > STANDARD_CONTEXT_CHARS;
    assert(largeWindow || !needsLargeWindow, 413, 'SIZE', 'Contesto troppo grande.');
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const longPromptTimeout = managed && largeWindow && textSize > STANDARD_CONTEXT_CHARS
        ? configured.activation?.longPromptTimeoutMs : undefined;
    const options = generationOptions(b, tools);
    const qwenReasoningBudget = !responses && isQwenGufo(route) ? b.reasoning_budget_tokens ?? undefined : undefined;
    assert(qwenReasoningBudget === undefined || (typeof qwenReasoningBudget === 'number' &&
        Number.isInteger(qwenReasoningBudget) && qwenReasoningBudget >= -1 && qwenReasoningBudget <= 2_147_483_647),
    400, 'REASONING_BUDGET', 'reasoning_budget_tokens richiede un intero da -1 a 2147483647.');
    const preferredId = route.id;
    const local = configured?.tag === 'local' || configured?.tag === 'cluster';
    const limit = Math.min(route.maxOutputTokens ?? Infinity, local ? Math.max(32000, route.contextWindow ?? 32000) : 32000);
    const requestedLimit = b.max_completion_tokens ?? b.max_tokens;
    const maxOutputTokens = requestedLimit == null ? undefined : integer(requestedLimit, 4096, 1, limit);
    // Admission can exclude an underfunded account before switching hardware.
    // Each individual adapter call is priced again with its selected model.
    const creditInput = Math.ceil((Buffer.byteLength(JSON.stringify([messages,tools]))+formatBytes) / 3);
    // Explicit client limits and published legacy alias contracts (e.g. Copilot)
    // take priority. Do not transfer a larger allowance to another model.
    const effort = options.templateReasoningEffort ?? options.reasoningEffort;
    const target = configured && localInferenceSource(configured) && remaining.length === 1 && !family &&
        !isLegacyModelName(route.providerId, selected) && options.enableThinking !== false
        ? reasoningOutputTarget(route, effort) : 0;
    const availableOutput = promptTokenBudget(route.contextWindow ?? 0, creditInput);
    const extraBudget = maxOutputTokens === undefined ? Math.min(target, availableOutput) : 0;
    const extendOnProgress = target > 0 && (maxOutputTokens ?? extraBudget) > 4096;
    const parent = AbortSignal.any([controller.signal, context.shutdown]);
    // Long local thinking can take more than ten minutes. Only parsed generation
    // deltas renew the idle timer. A heartbeat or a queued job cannot renew it.
    const idle = extendOnProgress ? activityDeadline(parent, longPromptTimeout ?? 600_000, () => parent.throwIfAborted(), 'Local inference') : undefined;
    const signal = idle?.signal ?? AbortSignal.any([parent, AbortSignal.timeout(longPromptTimeout ?? 600_000)]);
    const assertRequest = () => {
        signal.throwIfAborted();
        try {
            const current = context.authenticate();
            assert(current.id === user.id && current.role !== 'viewer', 403, 'FORBIDDEN', 'La richiesta non è più autorizzata.');
        } catch (error) {
            controller.abort(error);
            throw error;
        }
    };
    const apiDefault = (model: ModelRoute) => historicalOutputBudget(model) ??
        (model.observedMaxOutputTokens ? Math.min(4096, model.maxOutputTokens ?? 4096) : model.maxOutputTokens ?? 4096);
    const creditTokens = creditInput + (maxOutputTokens ?? Math.max(extraBudget, outputSchema ? apiDefault(route) : 1));
    const largeOutput = maxOutputTokens !== undefined && maxOutputTokens > 32000 ? maxOutputTokens : 0;
    const minimumContextTokens = Math.max(needsLargeWindow ? windowFloor : 0, largeOutput, outputSchema ? creditTokens : 0) || undefined;
    const coldJsonDeadline = !responses && b.stream !== true && preferences.strategy === 'pinned' && req.headers['cf-ray']
        ? Date.now() + 90_000 : undefined;
    const exhaustedAccounts = new Set<string>();
    // A single local generation can hold the hardware through a long prefill.
    // Let a pinned chat stream queue through that work, within the edge's HTTP timeout.
    const pinnedChatStream = !responses && b.stream === true && preferences.strategy === 'pinned';
    // A cold model on a shared local GPU can take a minute. A second pinned
    // JSON request must be able to wait for that launch. Keep the existing edge
    // deadline for JSON and honor shorter explicit waits, including zero.
    const queuedLocalModel = preferences.strategy === 'pinned' && configured?.tag === 'local' && configured.activation?.nodeProtocol;
    const queueBudgetMs = pinnedChatStream && local ? 120_000 :
        queuedLocalModel ? (coldJsonDeadline === undefined ? 120_000 : 90_000) : 8_000;
    const requestId = id('chatcmpl'), waitUntil = Date.now() + (preferences.maxWaitMs ?? queueBudgetMs);
    const created = Math.floor(Date.now() / 1000);
    const heartbeatMs = 10_000;
    let streamed = false;
    const begin = () => {
        if (streamed) return;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
        streamed = true;
    };
    const writeFrame = (frame: string) => {
        begin();
        // Adapters deliver deltas through synchronous callbacks. A client
        // that stops reading must not turn its socket into an unbounded queue.
        if (res.writableNeedDrain && res.writableLength > 4 * 1024 * 1024) {
            const error = new AppError(503, 'SLOW_CLIENT', 'Connessione troppo lenta per lo stream.');
            controller.abort(error);
            res.destroy();
            throw error;
        }
        res.write(frame);
    };
    const comment = () => {
        if (signal.aborted || res.destroyed || res.writableEnded || res.writableNeedDrain) return;
        begin();
        res.write(': keepalive\n\n');
    };
    const streamFailure = (error: unknown, code: string | number) => {
        res.end('data: ' + JSON.stringify({ error: {
            message: safeError(error), type: 'upstream_error', code
        } }) + '\n\ndata: [DONE]\n\n');
    };
    assert(remaining.length, 409, 'NATIVE_TARGET', 'Questo modello CLI richiede una conversazione con un workspace locale autorizzato.');
    let admissionDelay = 0;
    while (remaining.length) {
        if (admissionDelay) {
            await delay(Math.min(admissionDelay, Math.max(0, waitUntil - Date.now())), undefined, { signal });
            if (Date.now() >= waitUntil) {
                const error = new AppError(503, 'NODE_BUSY', 'Il nodo è ancora occupato. Riprova tra qualche secondo.');
                if (!streamed) throw error;
                streamFailure(error, error.code);
                return;
            }
        }
        const reservation = new RouteRouter(context.catalog).reserve({ user, originalRouteId: preferredId, preferredRouteId: remaining[0], strategy: preferences.strategy, waitForExternal: true,
            refreshUnavailableLoad: local,
            activity: {kind:'gateway'},
            optimization: preferences.optimization, inputTokensEstimate: preferences.inputTokensEstimate, outputTokensEstimate: preferences.outputTokensEstimate, minimumQualityTier: preferences.minimumQualityTier,
            creditTokens,
            accountSelection: preferences.accountSelection, familyScope, excludedAccountIds: exhaustedAccounts,
            alternativeRouteIds: family ? [] : remaining.slice(1), purpose: 'chat', requiredCapabilities,
            minimumContextTokens, nativeAllowed: false, priority: 'interactive', maxWaitMs: Math.max(0,waitUntil-Date.now()), signal });
        // Keep the edge connection alive even when this client is waiting for
        // another Strix model to finish, before a lease or model is selected.
        const queueHeartbeat = pinnedChatStream && local ? setInterval(comment, heartbeatMs).unref() : undefined;
        const lease = await reservation.catch(error => {
            if (res.destroyed) return;
            if (!streamed) throw error;
            streamFailure(error, error instanceof AppError ? error.code : 503);
        }).finally(() => clearInterval(queueHeartbeat));
        if (!lease) return;
        const resolved = lease; const route = lease.route;
        const release = lease.release;
        if (!res.headersSent) {
            res.setHeader('X-Yed1z-Route', route.id);
            res.setHeader('X-Yed1z-Credit-Attempt',lease.creditAttemptId);
            res.setHeader('X-Yed1z-Queue-Ms', String(lease.waitMs));
        }
        let receivedOutput = false, sentChatChunk = false, sentToolDeltas = false, inferenceStarted = false;
        let heartbeat: NodeJS.Timeout | undefined;
        let loadingTimer: NodeJS.Timeout | undefined;
        let repliedLoading = false;
        let degraded: {reason: 'vision-omitted'; omittedImages: number} | undefined;
        const stopLoadingTimer = () => { if (loadingTimer) clearTimeout(loadingTimer); };
        const stopHeartbeat = () => { if (heartbeat) clearInterval(heartbeat); };
        const chunk = (value: unknown) => { writeFrame('data: ' + JSON.stringify(value) + '\n\n'); heartbeat?.refresh(); };
        const responseModel = preferredId === route.id && isLegacyModelName(route.providerId, selected) ? selected : route.id;
        const envelope = { id: requestId, created, model: responseModel };
        const chatChunk = (delta: object, finishReason: string | null, usage?: object) => {
            chunk({ ...envelope, object: 'chat.completion.chunk', choices: [{ index: 0, delta: sentChatChunk ? delta : { role: 'assistant', ...delta }, finish_reason: finishReason }], usage });
            sentChatChunk = true;
        };
        const responseOutput = responses ? new ResponsesOutput(route.id, event => {
            writeFrame('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n');
        }) : undefined;
        if (responseOutput) responseOutput.names = b.names as ResponsesOutput['names'];
        const tStart = Date.now();
        context.trackInFlight(1);
        try {
            assertRequest();
            // Same-model account membership can change during admission. Never transfer an exception to another route.
            if (longPromptTimeout || fastQwen && needsLargeWindow)
                assert(route.id === preferredId, 409, 'MODEL_CHANGED', 'La rotta per il contesto esteso è cambiata durante l’attesa.');
            const kind = resolved.connection.kind;
            assert(!outputSchema || (route.id===preferredId && route.harnessToolTransport==='json-proposals' && kind==='openai-compatible'),
                409,'HARNESS_ROUTE','La rotta prenotata non accetta proposte YED1Z.');
            const compatible = ['cluster', 'openai-compatible', 'gemrouter'].includes(kind);
            if (b.ablate !== undefined)
                assert(typeof b.ablate === 'boolean' && b.ablate === resolved.connection.maya?.ablate, 400, 'MODEL_VARIANT', 'Il flag ablate deve corrispondere al profilo Maya selezionato. Scegli il modello dal catalogo.');
            const toolControls = options.toolChoice !== undefined || options.parallelToolCalls !== undefined || tools.some(tool => tool.strict !== undefined);
            assert(compatible || !(hasImages || messages.some(message => message.reasoningContent)), 400, 'CHAT_PROTOCOL', 'Questa rotta non accetta immagini o cronologia di ragionamento nel formato chat richiesto.');
            assert(compatible || kind === 'openai-responses' || !toolControls, 400, 'CHAT_PROTOCOL', 'Questa rotta non supporta le opzioni per gli strumenti richieste.');
            assert(compatible || (options.templateReasoningEffort === undefined && (options.enableThinking === undefined || kind === 'ollama')), 400, 'TEMPLATE', 'Il protocollo del modello non supporta queste opzioni di template.');
            assert(options.stop === undefined || kind !== 'openai-responses', 400, 'STOP', 'Il protocollo Responses non supporta stop.');
            assert(options.reasoningEffort === undefined || compatible || kind === 'openai-responses', 400, 'REASONING', 'Il protocollo del modello non supporta reasoning_effort.');
            const engineOptions = templateGenerationOptions(route, options);
            if (pinnedChatStream) {
                heartbeat = setInterval(comment, heartbeatMs);
                heartbeat.unref();
                signal.addEventListener('abort', stopHeartbeat, { once: true });
                // After a long queue wait, send the headers before the edge read deadline.
                if (local && !streamed && lease.waitMs >= queueBudgetMs - heartbeatMs) comment();
            }
            await context.catalog.activate(route.providerId, signal, status => {
                if (heartbeat && !streamed && (status === 'switching' || status === 'loading' || status === 'Attivazione del modello configurato')) comment();
                // Only the controller recipe holds this lease through a disconnected client's launch.
                if (status === 'Attivazione del modello configurato' && coldJsonDeadline !== undefined && !loadingTimer) {
                    loadingTimer = setTimeout(() => {
                        if (signal.aborted || res.destroyed || res.headersSent) return;
                        repliedLoading = true;
                        res.setHeader('Retry-After', '45');
                        sendHttpError(res, new AppError(503, 'MODEL_LOADING', 'Caricamento del modello in corso. Riprova tra 45 secondi.'), true);
                    }, Math.max(0, coldJsonDeadline - Date.now()));
                    loadingTimer.unref();
                    signal.addEventListener('abort', stopLoadingTimer, { once: true });
                }
            }, { userId: user.id, automaticSwitch:lease.automaticSwitch }, context.shutdown);
            stopLoadingTimer();
            if (repliedLoading) return;
            assertRequest();
            inferenceStarted = true;
            const legacyProvider = isLegacyModelName(route.providerId, selected) ? route.providerId : undefined;
            const defaultBudget = apiDefault(route);
            const outputBudget = maxOutputTokens ?? Math.max(defaultBudget, extraBudget);
            const qwenChat = !responses && isQwenGufo(route);
            const defaultDeepSeek = legacyProvider === 'strix-deepseek' && options.reasoningEffort === undefined &&
                options.templateReasoningEffort === undefined && options.enableThinking !== false;
            const inferenceRequest: InferenceRequest = { connection: resolved.connection, ...(outputSchema && {outputSchema}),
                ...(longPromptTimeout && {timeoutMs: longPromptTimeout}),
                ...(idle && {onProgress: idle.progress}),
                model: { ...engineOptions, ...(defaultDeepSeek ? {enableThinking:true, templateReasoningEffort:'xhigh'} : {}), id: route.model, contextWindow: route.contextWindow, maxOutputTokens: outputBudget,
                    ...(qwenChat && qwenReasoningBudget !== undefined ? { reasoningBudgetTokens: qwenReasoningBudget } : {}) },
                secret: resolved.secret, messages: qwenChat ? [{ role: 'system', content: qwenChatGuidance }, ...messages] : messages, tools, signal, onText: text => {
                    assertRequest();
                    receivedOutput ||= Boolean(text);
                    if (b.stream === true && responseOutput) responseOutput.text(text);
                    else if (b.stream === true) chatChunk({content:text}, null);
                }, onReasoning: reasoning => {
                    assertRequest();
                    receivedOutput ||= Boolean(reasoning);
                    if (reasoning && b.stream === true && !responses)
                        chatChunk({ reasoning_content: reasoning, cot_id: requestId + '-0' }, null);
                }, onToolDelta: delta => {
                    assertRequest();
                    receivedOutput = true;
                    // Copilot can lose the association between interleaved argument fragments.
                    // Publish Gufo calls from the validated completion, with one full delta per call.
                    if (b.stream === true && !responses && !qwenChat) {
                        chatChunk({ tool_calls: [delta] }, null);
                        sentToolDeltas = true;
                    }
                } };
            const invoke = (payload: InferenceRequest) => lease.invoke(
                Math.ceil((Buffer.byteLength(JSON.stringify([payload.messages,payload.tools]))+formatBytes)/3)+(payload.model.maxOutputTokens ?? defaultBudget),
                () => { assertRequest(); return context.complete(payload); });
            let result: InferenceResult;
            try {
                result = await invoke(inferenceRequest);
            }
            catch (error) {
                if (!hasImages || receivedOutput || streamed || !isPrefixBoundaryFailure(error)) throw error;
                assert(input.vision_fallback === 'text-only', 502, 'VISION_CONTEXT_REJECTED',
                    'Il motore non ha elaborato le immagini. Nessuna immagine è stata rimossa: riprova o scegli un altro modello con visione. Il fallback al solo testo richiede vision_fallback: text-only.');
                degraded = {reason: 'vision-omitted', omittedImages: messages.reduce((sum, message) => sum +
                    (message.contentParts?.filter(part => part.type === 'image_url').length ?? 0), 0)};
                res.setHeader('X-Yed1z-Degraded', degraded.reason);
                context.store.emit({ ownerId: user.id, type: 'inference.vision_degraded', data: { requestId, routeId: route.id, ...degraded } });
                result = await invoke({ ...inferenceRequest, messages: [
                    {role: 'system', content: 'The visual input could not be processed. The caller explicitly permitted text-only fallback. Images are unavailable: do not claim to have seen them; state this limitation when relevant.'},
                    ...inferenceRequest.messages.map(({ contentParts, ...textMessage }) => textMessage)
                ] });
            }
            // Buffered providers may never call onText/onReasoning before returning.
            assertRequest();
            const toolCalls = result.toolCalls.map(call => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }));
            const usage = result.usage ? { prompt_tokens: result.usage.inputTokens, completion_tokens: result.usage.outputTokens, total_tokens: result.usage.inputTokens + result.usage.outputTokens,
                ...(result.usage.cachedInputTokens !== undefined ? {prompt_tokens_details:{cached_tokens:result.usage.cachedInputTokens}} : {}),
                ...(result.usage.reasoningTokens !== undefined ? {completion_tokens_details:{reasoning_tokens:result.usage.reasoningTokens}} : {}) } : undefined;
            const finish = toolCalls.length ? 'tool_calls' : result.finishReason ?? 'stop';

            context.store.db.prepare('INSERT INTO inference_usage(id,owner,route,account,input_tokens,output_tokens,total_ms,ttft_ms,decode_tps,prefill_tps,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
                requestId, user.id, route.id, route.accountId, usage?.prompt_tokens ?? null, usage?.completion_tokens ?? null,
                Date.now() - tStart, result.metrics.ttftMs ?? null, result.metrics.decodeTokensPerSecond ?? null, result.metrics.prefillTokensPerSecond ?? null, now());

            if (responseOutput) {
                const response = responseOutput.finish(result,b.stream === true);
                if (b.stream === true) res.end(); else json(res,200,{...response,...(degraded ? {yed1z: degraded} : {})});
                return;
            }
            if (b.stream === true) {
                if (toolCalls.length && !sentToolDeltas)
                    chatChunk({ tool_calls: toolCalls.map((t, index) => ({ ...t, index })) }, null);
                chatChunk({}, finish, usage);
                res.end('data: [DONE]\n\n');
            }
            else
                json(res, 200, { ...envelope, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: result.text || null, ...(result.reasoningContent ? {reasoning_content:result.reasoningContent} : {}), ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: finish }], usage, ...(degraded ? {yed1z: degraded} : {}) });
        }
        catch (error) {
            if (repliedLoading || res.destroyed) return;
            // Retry admission for the same public model only on a receipt
            // explicitly proving that the busy node never launched a switch.
            if (local && !inferenceStarted && error instanceof AppError && error.code === 'NODE_BUSY' && !signal.aborted && Date.now() < waitUntil) {
                admissionDelay = Math.min(5000, admissionDelay ? admissionDelay * 2 : 250);
                continue;
            }
            if (!streamed && error instanceof AppError && ['NODE_BUSY','EXTERNAL_BUSY','NODE_START_FAILED_STOPPED','NODE_COLD_RESERVE','LIFECYCLE_UNCERTAIN'].includes(error.code)) throw error;
            if (!streamed && error instanceof AppError && ['TEMPLATE','STOP','REASONING','CHAT_PROTOCOL','MODEL_VARIANT'].includes(error.code)) throw error;
            const details = error as {
                status?: number;
                quota?: import('../adapters/types.ts').QuotaObservation;
            };
            if (error instanceof AppError && ['CREDIT_STATE','FORBIDDEN','UNAUTHORIZED','VISION_CONTEXT_REJECTED','PROVIDER_ACCESS_POLICY','PROVIDER_SUSPENDED','PROVIDER_AUTH_REQUIRED'].includes(error.code) && !streamed) throw error;
            if (details.status === 429 && inferenceStarted && !receivedOutput && !streamed && remaining.length > 1 && !signal.aborted) {
                exhaustedAccounts.add(resolved.account.id);
                remaining = remaining.filter(routeId => family ? !exhaustedAccounts.has(context.store.require<ModelRoute>('model', routeId).accountId) : routeId !== route.id);
                if (remaining.length) {
                    context.store.emit({ownerId:user.id,type:'routing.quota_fallback',data:{requestId,routeId:route.id}});
                    continue;
                }
            }
            const status = details.status && details.status >= 400 && details.status <= 599 ? details.status : 502;
            if (streamed && responseOutput) {
                responseOutput.fail(safeError(error)); res.end();
            } else if (streamed) {
                streamFailure(error, error instanceof AppError && (error.code.startsWith('PROVIDER_') ||
                    ['EXTERNAL_BUSY','NODE_START_FAILED_STOPPED','NODE_COLD_RESERVE','LIFECYCLE_UNCERTAIN'].includes(error.code)) ? error.code : status);
            }
            else {
                if (details.quota?.retryAfterMs !== undefined)
                    res.setHeader('Retry-After', String(Math.ceil(details.quota.retryAfterMs / 1000)));
                throw new AppError(status, 'UPSTREAM', safeError(error));
            }
        }
        finally {
            stopLoadingTimer();
            signal.removeEventListener('abort', stopLoadingTimer);
            stopHeartbeat();
            signal.removeEventListener('abort', stopHeartbeat);
            context.trackInFlight(-1);
            release();
        }
        return;
    }
}
