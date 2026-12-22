import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { AdapterError, cleanLabel, count, integer, record, unknownQuota } from './http-utils.ts';
import { addUsageMetrics, baseMetrics } from './metrics.ts';
import { claudeWebSearch } from './claude-web-search.ts';
import { claudeUsageQuota } from './claude-usage.ts';
import { activityDeadline } from './activity-deadline.ts';
import { prepareClaudePrompt } from './claude-prompt.ts';
import { advertisedWindow } from './model-windows.ts';
import { claudeModelVersion, claudeSubscriptionModels, isClaudeModelId } from '../shared/team-models.ts';
import { validReasoningEffort } from '../model-reasoning.ts';
import { validateActionArguments } from '../action-validation.ts';
import { lookupEnvelope } from '../read-lookup.ts';
import type { AdapterConnection, DiscoveredModel, InferenceRequest, InferenceResult, QuotaObservation } from './types.ts';

export const isClaudeConsoleKey = (secret: string | undefined): secret is string => !!secret && /^sk-ant-api[a-zA-Z0-9_-]+$/u.test(secret);

function consoleKey(secret: string | undefined): string {
    if (!isClaudeConsoleKey(secret))
        throw new AdapterError('Claude Code richiede una chiave personale Claude Console per l’uso in YED1Z.', 401);
    return secret;
}

// The umbrella switch also disables fetching /usage. Only the dedicated
// get_usage control request uses individual privacy switches instead.
const usagePrivacy = {
    DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', DISABLE_BUG_COMMAND: '1',
    CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1', CLAUDE_CODE_DISABLE_FEATURE_FLAGS: '1',
    CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: '1', CLAUDE_CODE_DISABLE_FAST_MODE: '1',
};

async function call(connection: AdapterConnection, auth: { secret: string } | { profileDirectory: string; usageOnly?: boolean }, args: string[], signal: AbortSignal, input?: string, maxTokens?: number, onLine?: (line: string) => void) {
    signal.throwIfAborted();
    const cwd = await mkdtemp(join(tmpdir(), 'yed1z-claude-'));
    try {
        signal.throwIfAborted();
        const credentials = 'secret' in auth
            ? { HOME: cwd, CLAUDE_CONFIG_DIR: join(cwd, 'profile'), ANTHROPIC_API_KEY: auth.secret }
            : auth.profileDirectory === join(homedir(), '.claude')
                ? { HOME: homedir() }
                : { HOME: cwd, CLAUDE_CONFIG_DIR: auth.profileDirectory };
        return await new Promise<string>((resolve, reject) => {
            let streamFailure: Error | undefined;
            const processHandle = execFile(connection.command ?? 'claude', args, {
                // stream-json includes a separate SDK envelope for every partial delta.
                cwd, signal, encoding: 'utf8', maxBuffer: (!onLine ? 2 : (maxTokens ?? 0) > 16_384 ? 32 : 8) * 1024 * 1024, killSignal: 'SIGKILL',
                env: { PATH: 'secret' in auth ? connection.env?.PATH ?? process.env.PATH : process.env.PATH, ...credentials,
                    CLAUDE_CODE_MAX_RETRIES: '0', DISABLE_AUTOUPDATER: '1',
                    ...('profileDirectory' in auth && (auth.usageOnly ? usagePrivacy : { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })),
                    ...(maxTokens && { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens) }) },
            }, (error, stdout) => {
                if (streamFailure) { reject(streamFailure); return; }
                if (error?.code === 'ENOENT') { reject(new AdapterError('Claude Code non è installato sul coordinator.')); return; }
                if (signal.aborted) { reject(signal.reason); return; }
                if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
                    reject(new AdapterError('L’output della CLI Claude Code ha superato le dimensioni previste.'));
                    return;
                }
                if (error?.signal || error?.killed) {
                    reject(new AdapterError('Il processo Claude Code è stato interrotto. Nessuna proposta accettata.', 502, undefined, 'CLAUDE_PROCESS_INTERRUPTED'));
                    return;
                }
                resolve(stdout);
            });
            if (onLine && processHandle.stdout) {
                const lines = createInterface({ input: processHandle.stdout, crlfDelay: Infinity });
                lines.on('line', line => {
                    if (streamFailure || signal.aborted || !line.trim()) return;
                    try { onLine(line); }
                    catch (error) {
                        streamFailure = error instanceof Error ? error : new AdapterError('Stream Claude Code interrotto.');
                        processHandle.kill('SIGKILL');
                    }
                });
            }
            processHandle.stdin?.on('error', () => { /* An early CLI exit is reported by execFile. */ });
            processHandle.stdin?.end(input);
        });
    } finally { await rm(cwd, { force: true, recursive: true }); }
}

function jsonResponse(stdout: string): Record<string, unknown> {
    try { return record(JSON.parse(stdout)); }
    catch { throw new AdapterError('La CLI ufficiale Claude Code non ha restituito un risultato JSON valido.'); }
}

function currentTurnEvent(event: Record<string, unknown>) {
    return event.parent_tool_use_id == null && event.agent_id == null && !event.isReplay;
}

function claudeStreamTurn(stdout: string): { response: Record<string, unknown>; quota: QuotaObservation } {
    const observed = unknownQuota();
    const observedAt = Date.parse(observed.observedAt);
    const windows = new Map<number, NonNullable<QuotaObservation['buckets']>[number]['windows'][number]>();
    let response: Record<string, unknown> = {};
    let retryAfterMs: number | undefined;
    let rejected = false;
    let authenticationFailed = false;
    for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        const event = jsonResponse(line);
        if (!currentTurnEvent(event)) continue;
        if (event.type === 'result') {
            if (response.type === 'result')
                throw new AdapterError('Claude Code ha restituito più esiti per questa richiesta. Nessuna proposta accettata.', 502, undefined, 'CLAUDE_AMBIGUOUS_RESULT');
            response = event;
        }
        if (event.type === 'assistant' && event.error === 'authentication_failed') authenticationFailed = true;
        if (event.type !== 'rate_limit_event') continue;
        const details = record(event.rate_limit_info);
        if (details.status !== 'allowed' && details.status !== 'allowed_warning' && details.status !== 'rejected') continue;
        const resetsAt = integer(details.resetsAt);
        const window = details.rateLimitType === 'five_hour' ? { name: '5 h', windowMinutes: 300 }
            : details.rateLimitType === 'seven_day' ? { name: '7 d', windowMinutes: 10_080 } : undefined;
        if (details.status === 'rejected') {
            rejected = true;
            if (window && resetsAt && resetsAt * 1000 > observedAt)
                retryAfterMs = Math.max(retryAfterMs ?? 0, resetsAt * 1000 - observedAt);
        }
        const fraction = count(details.utilization);
        if (window && fraction !== undefined && fraction <= 1) {
            const usedPercent = fraction * 100;
            windows.set(window.windowMinutes, { ...window, usedPercent, remainingPercent: 100 - usedPercent, resetsAt });
        }
    }
    if (authenticationFailed && response.is_error !== false) response.api_error_status = 401;
    if (!rejected && !windows.size) return { response, quota: observed };
    return { response, quota: { ...observed, state: rejected ? 'limited' : 'known', source: 'official-runtime', retryAfterMs,
        ...(windows.size && { buckets: [{ id: 'claude-subscription', label: 'Claude', windows: [...windows.values()] }] }) } };
}

function discoveredModels(subscription = false) {
    const models: DiscoveredModel[] = [...claudeSubscriptionModels].reverse().map(({id, familyLabel, label}) => ({
        id, label: subscription ? label : familyLabel, capabilities: subscription ? ['chat', 'vision'] : ['chat'], capabilitySource: 'unknown',
        ...(subscription ? { supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'] }
            : id !== 'haiku' ? { supportedReasoningEfforts: ['low', 'medium', 'high'] } : {})
    }));
    return { models, quota: unknownQuota(), warnings: [subscription
        ? 'Versioni impostate per Claude Code. La disponibilità dipende dall’abbonamento.'
        : 'Alias ufficiali della CLI. Accesso ai singoli modelli da verificare con un turno di chat.'], declaredOnly: true };
}

export async function inspectClaudeCli(connection: AdapterConnection, secret: string | undefined, signal: AbortSignal) {
    const auth = jsonResponse(await call(connection, { secret: consoleKey(secret) }, ['auth', 'status'], signal));
    if (auth.loggedIn !== true || auth.authMethod !== 'api_key')
        throw new AdapterError('La CLI non ha confermato una chiave Claude Console.', 401);
    return discoveredModels();
}

export function claudeSubscriptionIdentity(status: unknown): string | undefined {
    const { loggedIn, authMethod, apiProvider, subscriptionType, email, orgId } = record(status);
    if (loggedIn !== true || authMethod !== 'claude.ai' || apiProvider !== 'firstParty' ||
        !['pro', 'max', 'ultra'].includes(String(subscriptionType)) ||
        typeof email !== 'string' || !email.trim() || typeof orgId !== 'string' || !orgId.trim()) return;
    return createHash('sha256').update(JSON.stringify([email.trim().toLowerCase(), orgId.trim()])).digest('hex');
}

async function subscriptionProfile(connection: AdapterConnection, signal: AbortSignal) {
    const { isolatedProfilePath, claudeSubscription } = connection;
    if (!isolatedProfilePath || !isAbsolute(isolatedProfilePath) || !claudeSubscription?.identityHash)
        throw new AdapterError('Il profilo personale di Claude Code non è configurato sul coordinator.', 409);
    const profile = await realpath(isolatedProfilePath).catch(() => undefined);
    const attributes = profile === isolatedProfilePath ? await stat(profile).catch(() => undefined) : undefined;
    if (!attributes?.isDirectory() || attributes.uid !== process.getuid?.() || (attributes.mode & 0o077) !== 0)
        throw new AdapterError('La cartella del profilo Claude Code deve essere privata e appartenere all’utente del servizio.', 409);
    const authentication = { profileDirectory: isolatedProfilePath };
    const status = jsonResponse(await call(connection, authentication, ['auth', 'status'], signal));
    if (claudeSubscriptionIdentity(status) !== claudeSubscription.identityHash)
        throw new AdapterError('La CLI non ha confermato l’identità Claude autorizzata per questo profilo.', 401, undefined, 'CLAUDE_SUBSCRIPTION_IDENTITY');
    return { authentication, status };
}

const subscriptionSettings = JSON.stringify({ disableAllHooks: true, enabledPlugins: {}, autoMemoryEnabled: false, disableClaudeAiConnectors: true });

async function subscriptionControl(connection: AdapterConnection, authentication: { profileDirectory: string }, signal: AbortSignal,
    request: { subtype: 'initialize' } | { subtype: 'get_usage'; skip_behaviors: true }) {
    const requestId = request.subtype === 'initialize' ? 'yed1z-model-catalogue' : 'yed1z-usage';
    const input = JSON.stringify({ type: 'control_request', request_id: requestId, request }) + '\n';
    const stdout = await call(connection, { ...authentication, usageOnly: request.subtype === 'get_usage' },
        ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json',
        '--verbose', '--no-session-persistence', '--no-chrome', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--setting-sources', '', '--settings', subscriptionSettings, '--permission-mode', 'dontAsk'], signal, input);
    for (const line of stdout.split('\n').filter(line => line.trim())) {
        const event = jsonResponse(line);
        const control = record(event.response);
        if (event.type !== 'control_response' || control.request_id !== requestId || control.subtype !== 'success') continue;
        return record(control.response);
    }
}

/** The SDK's structured /usage command. Never send a user message or ask
 * Claude to scan transcripts for its optional behavioral report. */
export async function inspectClaudeSubscriptionUsage(connection: AdapterConnection, signal: AbortSignal): Promise<QuotaObservation | undefined> {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
    const { authentication, status } = await subscriptionProfile(connection, deadline);
    if (typeof status.loginExpiresAt === 'string' && Date.parse(status.loginExpiresAt) <= Date.now()) return;
    const response = await subscriptionControl(connection, authentication, deadline, { subtype: 'get_usage', skip_behaviors: true });
    if (!response || response.subscription_type !== status.subscriptionType) return;
    return claudeUsageQuota(response);
}

async function subscriptionCatalogue(connection: AdapterConnection, authentication: { profileDirectory: string }, signal: AbortSignal) {
    const response = await subscriptionControl(connection, authentication, signal, { subtype: 'initialize' });
    if (response) {
        const rows = response.models;
        if (!Array.isArray(rows) || rows.length > 500) return;
        const models = new Map<string, DiscoveredModel>();
        for (const raw of rows) {
            const row = record(raw);
            const value = typeof row.value === 'string' ? row.value : '';
            if (value === 'default') continue;
            const title = cleanLabel(row.displayName, value);
            const description = cleanLabel(row.description);
            const version = /^([a-z][a-z0-9]*) (\d+(?:\.\d+)*)(?=\s+·|$)/iu.exec(description);
            const alias = /^([a-z][a-z0-9]*)(\[1m\])?$/u.exec(value);
            const id = isClaudeModelId(value) ? value : alias && version && alias[1] === version[1].toLowerCase()
                ? 'claude-' + alias[1] + '-' + version[2].replaceAll('.', '-') + (alias[2] ?? '') : undefined;
            if (!id) return;
            const label = version ? 'Claude ' + version[0] + (id.endsWith('[1m]') ? ' · 1M' : '')
                : title !== value ? title : id;
            const levels = Array.isArray(row.supportedEffortLevels) && row.supportsEffort !== false
                ? [...new Set(row.supportedEffortLevels.filter(validReasoningEffort))] : [];
            const contextWindow = advertisedWindow(row);
            models.set(id, { id, label, capabilities: ['chat', 'vision'], capabilitySource: 'provider',
                ...(contextWindow && {contextWindow}),
                ...(levels.length && { supportedReasoningEfforts: levels }) });
        }
        return models.size || rows.length === 0 ? [...models.values()] : undefined;
    }
}

export async function inspectClaudeSubscription(connection: AdapterConnection, signal: AbortSignal) {
    const { authentication, status } = await subscriptionProfile(connection, signal);
    const expiresAt = typeof status.loginExpiresAt === 'string' ? Date.parse(status.loginExpiresAt) : NaN;
    const sessionExpiresAt = Number.isFinite(expiresAt) ? new Date(expiresAt).toISOString() : undefined;
    const models = await subscriptionCatalogue(connection, authentication, AbortSignal.any([signal, AbortSignal.timeout(8_000)]))
        .catch(() => undefined);
    signal.throwIfAborted();
    return models ? { models, quota: unknownQuota(), warnings: [], catalogComplete: true, authenticated: true as const, sessionExpiresAt }
        : { ...discoveredModels(true), catalogComplete: false, authenticated: true as const, sessionExpiresAt };
}

export async function completeClaudeCli(request: InferenceRequest): Promise<InferenceResult> {
    return completeClaude(request, false);
}

export async function completeClaudeSubscription(request: InferenceRequest): Promise<InferenceResult> {
    return completeClaude(request, true);
}

async function completeClaude(request: InferenceRequest, subscription: boolean): Promise<InferenceResult> {
    const { model, connection, messages } = request;
    const legacy = claudeModelVersion(model.id);
    const upstreamId = subscription ? legacy?.upstreamId ?? (isClaudeModelId(model.id) ? model.id : undefined) : legacy?.id;
    const images = messages.flatMap(message => message.contentParts?.flatMap(part => part.type === 'image_url' ? [part.image_url.url] : []) ?? []);
    if (!upstreamId || request.tools?.length || (!subscription && images.length))
        throw new AdapterError('La connessione Claude Code non supporta la combinazione di immagini e strumenti richiesta.');
    const stream = subscription || !!request.onProgress;
    const usingSearch = subscription && request.webSearch;
    const started = performance.now();
    const preparedPrompt = prepareClaudePrompt(messages, request.outputSchema, subscription);
    // The native formatter is itself a tool/result cycle. Its bounded
    // continuation stays inside the same isolated process, never an action replay.
    const maxTurns = usingSearch ? 3 : request.outputSchema ? 2 : 1;
    const outputTokensReserved = maxTurns > 1 ? model.maxOutputTokens ?? 4096 : model.maxOutputTokens;
    if(maxTurns > 1 && (!Number.isSafeInteger(outputTokensReserved) || outputTokensReserved! < maxTurns * 128))
        throw new AdapterError('Budget insufficiente per il protocollo Claude: occorrono almeno '+(maxTurns*128)+' token riservati. Nessuna inferenza è stata avviata.',409,undefined,'CLAUDE_PROTOCOL_BUDGET');
    const outputTokensPerTurn = maxTurns > 1 ? Math.floor(outputTokensReserved! / maxTurns) : model.maxOutputTokens;
    const args = ['--print', '--output-format', stream ? 'stream-json' : 'json', '--no-session-persistence', '--no-chrome',
        '--tools', usingSearch ? 'WebSearch' : '', '--disallowedTools', 'mcp__*', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--disable-slash-commands', '--max-turns', String(maxTurns), '--model', upstreamId, '--system-prompt', preparedPrompt.system];
    if (preparedPrompt.outputSchema) args.push('--json-schema', JSON.stringify(preparedPrompt.outputSchema));
    if (usingSearch) args.push('--allowedTools','WebSearch');
    if (stream) args.push('--verbose', '--include-partial-messages');
    if (subscription) {
        if (request.secret) throw new AdapterError('Il profilo personale Claude Code non accetta chiavi API.', 409);
        args.push('--setting-sources', '', '--settings', subscriptionSettings,
            '--permission-mode', 'dontAsk');
    } else args.unshift('--bare');
    if (model.reasoningEffort && (subscription || model.id !== 'haiku')) args.push('--effort', model.reasoningEffort);
    let prompt = preparedPrompt.prompt;
    if (images.length) {
        args.push('--input-format', 'stream-json');
        const parts = images.map(url => {
            const image = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/u.exec(url);
            if (!image) throw new AdapterError('Claude Code richiede immagini PNG, JPEG, WebP o GIF incorporate.');
            return { type: 'image', source: { type: 'base64', media_type: image[1], data: image[2] } };
        });
        prompt = JSON.stringify({ type: 'user', message: { role: 'user', content: [...parts, { type: 'text', text: prompt }] }, parent_tool_use_id: null }) + '\n';
    }
    const deadline = activityDeadline(request.signal, request.timeoutMs ?? 120_000, request.onProgress, 'Claude Code');
    const search = usingSearch ? claudeWebSearch(() => {
        deadline.progress();
        if (!deadline.signal.aborted) request.onWebSearchActivity?.();
    }) : undefined;
    let streamed = '';
    let firstTextAt: number | undefined;
    let reasoningObserved = false;
    let finished = false;
    const streamLine = (line: string) => {
        const event = jsonResponse(line);
        if (finished || !currentTurnEvent(event)) return;
        if (event.type === 'result') { finished = true; return; }
        search?.observe(event);
        if (event.type !== 'stream_event') return;
        const inner = record(event.event);
        const block = record(inner.content_block);
        if (!reasoningObserved && inner.type === 'content_block_start' && (block.type === 'thinking' || block.type === 'redacted_thinking')) {
            reasoningObserved = true;
            request.onReasoningActivity?.();
        }
        if (inner.type !== 'content_block_delta') return;
        const delta = record(inner.delta);
        // Keep structured proposals and private thinking buffered. Only the
        // presence of fresh content renews the current inference's deadline.
        const content = delta.type === 'text_delta' ? delta.text : delta.type === 'thinking_delta' ? delta.thinking
            : delta.type === 'input_json_delta' ? delta.partial_json : undefined;
        if (typeof content === 'string' && content.length) deadline.progress();
        if (deadline.signal.aborted) return;
        if (delta.type === 'thinking_delta' && !reasoningObserved) {
            reasoningObserved = true;
            request.onReasoningActivity?.();
        }
        // A research step may have commentary before its tool call; the SDK
        // result contains only the final answer from the last assistant turn.
        if (search || request.outputSchema || delta.type !== 'text_delta' || typeof delta.text !== 'string' || !delta.text) return;
        firstTextAt ??= performance.now();
        streamed += delta.text;
        request.onText(delta.text);
    };
    let stdout: string;
    try {
        const authentication = subscription ? (await subscriptionProfile(connection, deadline.signal)).authentication : {secret:consoleKey(request.secret)};
        stdout = await call(connection, authentication, args, deadline.signal, prompt, outputTokensPerTurn, stream ? streamLine : undefined);
        deadline.signal.throwIfAborted();
    } finally { deadline.dispose(); }
    const { response, quota } = stream ? claudeStreamTurn(stdout) : { response: jsonResponse(stdout), quota: unknownQuota() };
    const subtype = response.subtype === 'success' || response.subtype === 'error_max_turns' ||
        response.subtype === 'error_max_structured_output_retries' || response.subtype === 'error_during_execution' ||
        response.subtype === 'error_max_budget_usd' ? response.subtype : 'other';
    // Older supported JSON result envelopes omit subtype. A present unknown
    // or error subtype is never success, even with residual structured data.
    const terminalSuccess = response.type === 'result' && response.is_error === false &&
        (response.subtype === undefined || subtype === 'success');
    const rawApiStatus = response.api_error_status ?? response.apiErrorStatus;
    const apiStatus = integer(rawApiStatus);
    const numTurns = integer(response.num_turns);
    const usage = record(response.usage);
    const inputTokens = integer(usage.input_tokens), outputTokens = integer(usage.output_tokens);
    const knownUsage = inputTokens === undefined || outputTokens === undefined ? undefined : {
        inputTokens: inputTokens + (integer(usage.cache_read_input_tokens) ?? 0) + (integer(usage.cache_creation_input_tokens) ?? 0),
        outputTokens, cachedInputTokens: integer(usage.cache_read_input_tokens),
    };
    request.onProtocolObservation?.({provider:'claude-cli',
        status:response.type !== 'result' ? 'missing-result' : terminalSuccess ? 'success' : 'error', subtype,
        ...(numTurns !== undefined && {numTurns}),
        ...(apiStatus !== undefined && apiStatus >= 100 && apiStatus <= 599 && {apiStatus}),
        structuredOutputPresent:response.structured_output !== undefined && response.structured_output !== null,
        outputSchema:!!request.outputSchema,maxTurns,
        ...(outputTokensPerTurn !== undefined && {outputTokensPerTurn,outputTokensReserved}),
        ...(knownUsage && {usage:knownUsage})});
    request.signal.throwIfAborted();
    if (!terminalSuccess || !request.outputSchema && (typeof response.result !== 'string' || !response.result.trim())) {
        if (subscription && (response.api_error_status === 401 || response.apiErrorStatus === 401))
            throw new AdapterError('Claude Code richiede un nuovo accesso dal profilo ufficiale.', 401);
        if (quota.state === 'limited' || response.api_error_status === 429 || response.apiErrorStatus === 429 ||
            (subscription && response.is_error === true && typeof response.result === 'string' &&
                /(?:you(?:'ve| have) (?:hit|reached) (?:your|the) (?:usage )?limit|usage limit (?:reached|exceeded))/iu.test(response.result)))
            throw new AdapterError('Claude Code ha raggiunto un limite del provider.', 429, { ...quota, state: 'limited', source: 'official-runtime' });
        // A WebSearch stream can end with is_error=true even on subtype
        // "success". Never publish residual text or links from such a turn.
        if (search && (rawApiStatus == null || apiStatus !== undefined && apiStatus >= 500 && apiStatus < 600) &&
            (response.type !== 'result' || subtype === 'success' || subtype === 'error_max_turns' ||
                subtype === 'error_during_execution' || response.subtype === undefined))
            throw new AdapterError('Claude Code non ha completato la ricerca web.', response.type === 'result' ? 502 : undefined, quota, 'NATIVE_WEB_INCOMPLETE');
        if (request.outputSchema && subtype === 'error_max_turns')
            throw new AdapterError('Claude Code ha raggiunto il limite dei turni del protocollo prima del risultato strutturato. Nessuna proposta è stata eseguita.', 502, undefined, 'CLAUDE_MAX_TURNS');
        if (request.outputSchema && subtype === 'error_max_structured_output_retries')
            throw new AdapterError('Claude Code ha esaurito i tentativi di validazione del risultato strutturato. Nessuna proposta è stata eseguita.', 502, undefined, 'CLAUDE_STRUCTURED_OUTPUT_RETRIES');
        // Some CLI versions label exhausted formatter cycles "success" while
        // reporting is_error. Only a measured limit without a proposal can be
        // repaired by the coordinator. Never parse partial SDK tool arguments.
        if (request.outputSchema && !search && response.type === 'result' && response.is_error === true &&
            subtype === 'success' && response.structured_output == null && knownUsage &&
            (rawApiStatus == null || apiStatus !== undefined && apiStatus >= 200 && apiStatus < 300) &&
            (knownUsage.outputTokens >= outputTokensReserved! || numTurns !== undefined && numTurns > maxTurns))
            throw new AdapterError('Claude Code ha raggiunto il limite di generazione senza completare la proposta. Questo passaggio non ha eseguito operazioni.', 502, quota, 'CLAUDE_STRUCTURED_OUTPUT_LIMIT');
        if (request.outputSchema)
            throw new AdapterError('Claude Code non ha completato la risposta strutturata. Questo passaggio non ha eseguito operazioni.', 502, undefined, 'CLAUDE_STRUCTURED_OUTPUT');
        throw new AdapterError('Claude Code non ha completato la risposta. Controlla l’accesso e il modello nella CLI.');
    }
    let answer: string;
    if (request.outputSchema) {
        try {
            const wire = validateActionArguments({name:'claude_structured_envelope',parameters:preparedPrompt.outputSchema!}, lookupEnvelope(response.structured_output));
            answer = JSON.stringify(validateActionArguments({name:'claude_structured_output',parameters:request.outputSchema}, wire.response));
        } catch {
            throw new AdapterError('Claude Code non ha restituito un risultato conforme allo schema richiesto. Nessuna proposta è stata eseguita.', 502, undefined, 'CLAUDE_STRUCTURED_OUTPUT');
        }
    } else answer = response.result as string;
    if (!answer.startsWith(streamed))
        throw new AdapterError('Il risultato finale di Claude Code è diverso dal testo ricevuto in streaming.');
    const remainder = answer.slice(streamed.length);
    if (remainder) { firstTextAt ??= performance.now(); request.onText(remainder); }
    const metrics = baseMetrics(started, firstTextAt, model);
    if (knownUsage) { addUsageMetrics(metrics, knownUsage); metrics.sources.usage = 'provider'; }
    return { text: answer, toolCalls: [], usage: knownUsage, metrics, quota,
        ...(search && {webResearch:search.receipt(answer)}),
        finishReason: response.stop_reason === 'max_tokens' ? 'length' : 'stop' };
}
