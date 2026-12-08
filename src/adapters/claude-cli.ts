import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { AdapterError, integer, record, unknownQuota } from './http-utils.ts';
import { addUsageMetrics, baseMetrics } from './metrics.ts';
import type { AdapterConnection, DiscoveredModel, InferenceRequest, InferenceResult } from './types.ts';

const aliases = { haiku: 'Claude Haiku', sonnet: 'Claude Sonnet', opus: 'Claude Opus' } as const;

export const isClaudeConsoleKey = (secret: string | undefined): secret is string => !!secret && /^sk-ant-api[a-zA-Z0-9_-]+$/u.test(secret);

function consoleKey(secret: string | undefined): string {
    if (!isClaudeConsoleKey(secret))
        throw new AdapterError('Claude Code richiede una chiave personale Claude Console per l’uso in YED1Z.', 401);
    return secret;
}

async function call(connection: AdapterConnection, secret: string, args: string[], signal: AbortSignal, input?: string, maxTokens?: number) {
    signal.throwIfAborted();
    const cwd = await mkdtemp(join(tmpdir(), 'yed1z-claude-'));
    try {
        signal.throwIfAborted();
        return await new Promise<Record<string, unknown>>((resolve, reject) => {
            const processHandle = execFile(connection.command ?? 'claude', args, {
                cwd, signal, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024, killSignal: 'SIGKILL',
                env: { PATH: connection.env?.PATH ?? process.env.PATH, HOME: cwd, CLAUDE_CONFIG_DIR: join(cwd, 'profile'),
                    ANTHROPIC_API_KEY: secret, CLAUDE_CODE_MAX_RETRIES: '0', DISABLE_AUTOUPDATER: '1',
                    ...(maxTokens && { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens) }) },
            }, (error, stdout) => {
                if (error?.code === 'ENOENT') { reject(new AdapterError('Claude Code non è installato sul coordinator.')); return; }
                if (signal.aborted) { reject(signal.reason); return; }
                try { resolve(record(JSON.parse(stdout))); }
                catch { reject(new AdapterError('La CLI ufficiale Claude Code non ha restituito un risultato JSON valido.')); }
            });
            processHandle.stdin?.on('error', () => { /* An early CLI exit is reported by execFile. */ });
            processHandle.stdin?.end(input);
        });
    } finally { await rm(cwd, { force: true, recursive: true }); }
}

export async function inspectClaudeCli(connection: AdapterConnection, secret: string | undefined, signal: AbortSignal) {
    const auth = await call(connection, consoleKey(secret), ['auth', 'status'], signal);
    if (auth.loggedIn !== true || auth.authMethod !== 'api_key')
        throw new AdapterError('La CLI non ha confermato una chiave Claude Console.', 401);
    const models: DiscoveredModel[] = Object.entries(aliases).map(([id, label]) => ({ id, label, capabilities: ['chat'], capabilitySource: 'unknown',
        ...(id !== 'haiku' && { supportedReasoningEfforts: ['low', 'medium', 'high'] }) }));
    return { models, quota: unknownQuota(), warnings: ['Alias ufficiali della CLI. Accesso ai singoli modelli da verificare con un turno di chat.'], declaredOnly: true };
}

export async function completeClaudeCli(request: InferenceRequest): Promise<InferenceResult> {
    const { model, connection, messages } = request;
    if (!Object.hasOwn(aliases, model.id) || request.tools?.length || messages.some(message => message.contentParts?.some(part => part.type !== 'text')))
        throw new AdapterError('Claude Code in YED1Z supporta chat testuale senza strumenti.');
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs ?? 120000)]);
    const started = performance.now();
    const args = ['--bare', '--print', '--output-format', 'json', '--no-session-persistence', '--no-chrome',
        '--tools', '', '--disallowedTools', 'mcp__*', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--disable-slash-commands', '--max-turns', '1', '--model', model.id];
    if (model.reasoningEffort && model.id !== 'haiku') args.push('--effort', model.reasoningEffort);
    const response = await call(connection, consoleKey(request.secret), args, signal,
        messages.map(message => `[${message.role.toUpperCase()}]\n${message.content}`).join('\n\n'), model.maxOutputTokens);
    if (response.type !== 'result' || response.is_error !== false || typeof response.result !== 'string' || !response.result.trim()) {
        if (response.api_error_status === 429 || response.apiErrorStatus === 429)
            throw new AdapterError('Claude Code ha raggiunto un limite del provider.', 429, { ...unknownQuota(), state: 'limited', source: 'official-runtime' });
        throw new AdapterError('Claude Code non ha completato la risposta. Controlla l’accesso e il modello nella CLI.');
    }
    const usage = record(response.usage);
    const inputTokens = integer(usage.input_tokens), outputTokens = integer(usage.output_tokens);
    const knownUsage = inputTokens === undefined || outputTokens === undefined ? undefined : {
        inputTokens: inputTokens + (integer(usage.cache_read_input_tokens) ?? 0) + (integer(usage.cache_creation_input_tokens) ?? 0),
        outputTokens, cachedInputTokens: integer(usage.cache_read_input_tokens),
    };
    const metrics = baseMetrics(started, undefined, model);
    if (knownUsage) { addUsageMetrics(metrics, knownUsage); metrics.sources.usage = 'provider'; }
    request.onText(response.result);
    return { text: response.result, toolCalls: [], usage: knownUsage, metrics, quota: unknownQuota(),
        finishReason: response.stop_reason === 'max_tokens' ? 'length' : 'stop' };
}
