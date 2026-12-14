import { lstat, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { withAntigravityText } from './antigravity-text.ts';
import { webSearchQueryLimit } from '../shared/web-research.ts';
import { CodexBackend } from './vendor/backends/codex.ts';
import { AntigravityBackend } from './vendor/backends/antigravity.ts';
import { inspectCodex } from './vendor/inspect.ts';
import type { CodexIncludedUsage } from './vendor/backends/codex-entitlement.ts';
import { loginCodex } from './vendor/login.ts';
import { inspectAntigravity } from './antigravity-inspect.ts';
import { checkAntigravityUsage, type AntigravityUsageCheck } from './antigravity-usage.ts';
import { googleLogin, type LoginPrompt } from './antigravity-login.ts';
import { profile } from './inference.ts';
import { cleanLabel, count, record, unknownQuota } from './http-utils.ts';
import type { AdapterConnection, DiscoveryResult, NativeRequest, NativeResult, QuotaObservation } from './types.ts';

const queues = new Map<string, Promise<void>>();
async function exclusive<T>(key: string, signal: AbortSignal, action: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let release!: () => void;
  const tail = new Promise<void>(resolve => { release = resolve; });
  const predecessor = queues.get(key) ?? Promise.resolve(); queues.set(key, tail);
  let entered = false;
  const finish = () => { release(); if (queues.get(key) === tail) queues.delete(key); };
  try {
    await new Promise<void>((resolve, reject) => {
      const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason ?? new Error('Operation cancelled.')); };
      signal.addEventListener('abort', abort, { once: true });
      void predecessor.then(() => { signal.removeEventListener('abort', abort); resolve(); });
      if (signal.aborted) abort();
    });
    entered = true; signal.throwIfAborted(); return await action();
  } finally {
    // A cancelled waiter returns promptly, but its queue slot cannot release a
    // later account operation before the current account operation has ended.
    if (entered) finish(); else void predecessor.then(finish);
  }
}
async function accountKey(connection: AdapterConnection): Promise<string> {
  if (connection.kind !== 'codex' && connection.kind !== 'antigravity') throw new Error('This is not an official CLI connection.');
  if (connection.kind === 'antigravity' && !connection.isolatedProfilePath) return 'antigravity-global-cli';
  const configured = connection.kind === 'codex' ? connection.env?.CODEX_HOME : connection.isolatedProfilePath;
  if (!configured || !path.isAbsolute(configured)) throw new Error('Every Codex account requires an isolated absolute CODEX_HOME configured on the server.');
  const info = await lstat(configured); const real = await realpath(configured);
  if (!info.isDirectory() || info.isSymbolicLink() || real !== path.resolve(configured) || (process.platform !== 'win32' && ((info.mode & 0o077) !== 0 || (process.getuid && info.uid !== process.getuid())))) throw new Error('Native account directory must be owned by the service user, private (0700) and not a symlink.');
  return `${connection.kind}:${real}`;
}
async function withCodexTextDirectory<T>(run: (cwd: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(await realpath(tmpdir()), 'yed1z-codex-text-'));
  try { return await run(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}
export async function nativeAccountBusy(connection: AdapterConnection): Promise<boolean> {
  return queues.has(await accountKey(connection));
}
export async function inspectAntigravityUsage(connection: AdapterConnection, signal: AbortSignal): Promise<AntigravityUsageCheck> {
  if (connection.kind !== 'antigravity' || !connection.isolatedProfilePath) return { state: 'unknown' };
  return exclusive(await accountKey(connection), signal, () => checkAntigravityUsage(connection, signal));
}
export function normalizeNativeQuota(value: unknown): QuotaObservation {
  const raw = record(value), result = unknownQuota();
  result.source = 'official-runtime';
  if (raw.scope === 'reported-windows') result.codexIncludedPlanWindows = true;
  if (typeof raw.observed_at === 'string' && Number.isFinite(Date.parse(raw.observed_at))) result.observedAt = raw.observed_at;
  const buckets = Array.isArray(raw.buckets) ? raw.buckets : [];
  result.buckets = buckets.slice(0, 32).flatMap(value => {
    const row = record(value); const windows = (Array.isArray(row.windows) ? row.windows : []).slice(0, 8).flatMap(value => {
      const window = record(value), usedPercent = count(window.used_percent); if (usedPercent === undefined) return [];
      const windowMinutes = count(window.window_minutes), resetsAt = count(window.resets_at);
      return [{ name: cleanLabel(window.name, 'window'), usedPercent, remainingPercent: Math.max(0, 100 - usedPercent), ...(windowMinutes !== undefined ? { windowMinutes } : {}), ...(resetsAt !== undefined ? { resetsAt } : {}) }];
    });
    return windows.length ? [{ id: cleanLabel(row.id, 'codex'), label: cleanLabel(row.label, 'Codex'), windows }] : [];
  });
  result.state = !result.buckets.length ? 'unknown' : result.buckets.some(bucket => bucket.windows.some(window => window.usedPercent >= 100)) ? 'limited' : 'known';
  return result;
}
export async function runNativeAgent(request: NativeRequest): Promise<NativeResult> {
  if (request.outputSchema !== undefined && request.connection.kind !== 'codex')
    throw Object.assign(new Error('Il runtime non offre il contratto di output strutturato richiesto.'), {code:'NATIVE_OUTPUT_SCHEMA_UNSUPPORTED'});
  if (request.connection.kind === 'antigravity' && request.webSearch && !request.isolatedText)
    throw new Error('La ricerca web Antigravity richiede una sessione isolata.');
  if (request.connection.includedUsageOnly && !request.isolatedText)
    throw Object.assign(new Error('Il runtime deve confermare il blocco degli extra a consumo.'), { code: 'INCLUDED_USAGE_ONLY' });
  if (request.connection.kind === 'antigravity' && request.readOnly && !request.isolatedText)
    throw Object.assign(new Error('Antigravity read-only is unavailable: the runtime filesystem boundary is not verified.'), { code: 'READ_ONLY_UNSUPPORTED' });
  const key = await accountKey(request.connection);
  return exclusive(key, request.signal, async () => {
    if (request.isolatedText) {
      if (request.connection.kind === 'codex' && request.connection.includedUsageOnly) {
        return withCodexTextDirectory(async cwd => {
          const backend = new CodexBackend({ requestTimeoutMs: request.requestTimeoutMs, turnTimeoutMs: request.turnTimeoutMs });
          let quota = unknownQuota();
          const result = await backend.run({ profile: profile(request.connection, request.model), cwd, prompt: request.prompt, systemInstructions:request.systemInstructions, outputSchema:request.outputSchema,
            readOnly: request.readOnly, includedUsageOnly: true, webSearch:request.webSearch, observedQuotaReservePercent: request.observedQuotaReservePercent, codexNoReloadIdentity: request.connection.codexNoReloadIdentity,
            codexExtraCreditsIdentity: request.connection.codexExtraCreditsIdentity,
            codexSharedIncludedOnly: request.connection.codexSharedIncludedOnly,
            workspaceTools: request.workspaceTools, resumeId: request.resumeId,
            signal: request.signal, onProgress: request.onProgress, approve: async () => false,
            onEvent: event => { if (event.type === 'quota') quota = normalizeNativeQuota(event.quota); request.onEvent(event); } });
          return { ...result, quota };
        });
      }
      if (request.connection.kind !== 'antigravity' || !request.readOnly || request.workspaceTools || request.resumeId) throw new Error('Invalid isolated text request.');
      const query = request.webSearch ? request.webQuery?.trim() : undefined;
      if (request.webSearch && (!query || query.length > webSearchQueryLimit || /[\x00-\x1f\x7f]/u.test(query)))
        throw new Error('Query pubblica Antigravity non valida.');
      return withAntigravityText(request.connection, request.signal, async launch => {
        const backend = new AntigravityBackend({ requestTimeoutMs: request.requestTimeoutMs, turnTimeoutMs: request.turnTimeoutMs });
        const result = await backend.run({ profile: { ...profile(request.connection, request.model), command: launch.command, args: launch.args, env: {} },
          cwd: launch.cwd, prompt: query ?? request.prompt, systemInstructions:request.systemInstructions, ...(query && {webSearch:true,webQuery:query}), readOnly: false, approve: async () => false, signal: request.signal, onProgress: request.onProgress,
          onEvent: event => { if (event.type === 'tool' && !query) throw new Error('Strumenti non disponibili nella sessione testuale isolata.'); request.onEvent(event); } });
        return { ...result, quota: unknownQuota() };
      }, query ? 'web' : 'chat');
    }
    const instance = request.connection.kind === 'codex' ? new CodexBackend({ requestTimeoutMs: request.requestTimeoutMs, turnTimeoutMs: request.turnTimeoutMs }) : new AntigravityBackend({ requestTimeoutMs: request.requestTimeoutMs, turnTimeoutMs: request.turnTimeoutMs });
    let quota = unknownQuota();
    const result = await instance.run({ profile: profile(request.connection, request.model), cwd: request.cwd, prompt: request.prompt, systemInstructions:request.systemInstructions, outputSchema:request.outputSchema, readOnly: request.readOnly, workspaceTools: request.workspaceTools, signal: request.signal, onProgress: request.onProgress, resumeId: request.resumeId, approve: request.approve,
      onEvent: event => { if (event.type === 'quota') quota = normalizeNativeQuota(event.quota); request.onEvent(event); } });
    return { ...result, quota };
  });
}
export async function inspectNative(options: { connection: AdapterConnection; cwd: string; signal: AbortSignal; timeoutMs?: number }): Promise<DiscoveryResult & { authenticated: boolean; capabilities: Record<string, unknown>; catalogComplete?: boolean; accountChecked?: boolean; includedUsageCheck?: CodexIncludedUsage }> {
  const key = await accountKey(options.connection);
  if (options.connection.kind === 'antigravity') return exclusive(key, options.signal, () => inspectAntigravity(options));
  return exclusive(key, options.signal, async () => {
    const inspect = (cwd: string) => inspectCodex(profile(options.connection, { id: '' }), cwd, options.signal,
      options.timeoutMs ?? 30_000, options.connection.includedUsageOnly);
    const result = await (options.connection.includedUsageOnly ? withCodexTextDirectory(inspect) : inspect(options.cwd));
    const models = result.models.map(row => {
      const contextWindow = count(row.context_window);
      return { id: cleanLabel(row.id), label: cleanLabel(row.name, cleanLabel(row.id)), ...(contextWindow ? { contextWindow } : {}),
        supportedReasoningEfforts: row.supportedReasoningEfforts, defaultReasoningEffort: row.defaultReasoningEffort,
        capabilities: ['chat', 'tools'] as Array<'chat' | 'tools'>, capabilitySource: 'provider' as const };
    }).filter(row => row.id);
    return { models, quota: normalizeNativeQuota(result.quota), warnings: Array.isArray(result.warnings) ? result.warnings.filter(v => typeof v === 'string') as string[] : [], authenticated: record(result.account).state === 'authenticated', capabilities: record(result.capabilities), catalogComplete: result.catalogComplete === true, accountChecked: result.accountChecked === true, includedUsageCheck: result.includedUsageCheck };
  });
}
export async function loginNative(options: { connection: AdapterConnection; cwd: string; signal: AbortSignal; onAuth: (event: LoginPrompt & { loginId?: string }) => void; timeoutMs?: number }): Promise<{ authenticated: boolean; invalidateSessions: boolean }> {
  if (options.connection.kind === 'antigravity') {
    const signal=AbortSignal.any([options.signal,AbortSignal.timeout(options.timeoutMs ?? 5*60000)]);
    return exclusive(await accountKey(options.connection),signal,async()=>{
      await googleLogin(options.connection,options.cwd,signal,options.onAuth);
      return {authenticated:true,invalidateSessions:false};
    });
  }
  if (options.connection.kind !== 'codex') throw new Error('Guided device login is available only for the official Codex runtime.');
  const key = await accountKey(options.connection);
  return exclusive(key, options.signal, async () => {
    const result = await loginCodex(profile(options.connection, { id: '' }), options.cwd, options.signal, 30_000, options.timeoutMs ?? 5 * 60_000,
      event => { if (event.type === 'auth') options.onAuth({ verificationUrl: String(event.verification_url), userCode: String(event.user_code), loginId: String(event.login_id) }); });
    return { authenticated: result.authenticated === true, invalidateSessions: result.invalidate_sessions === true };
  });
}
