import type { Profile } from './core/types.ts';
import { JsonRpcProcess, RpcMethodError, record, string, bounded } from './backends/rpc.ts';
import { codexArgs, confirmCodexProfile } from './backends/codex-profile.ts';
import { codexIncludedUsage, type CodexIncludedUsage } from './backends/codex-entitlement.ts';
import { NATIVE_CLIENT_INFO } from '../client-info.ts';
import { validReasoningEffort } from '../../model-reasoning.ts';

type Data = Record<string, unknown>;
interface ObservedModel {
  id: string;
  name: string;
  context_window?: number;
  supportedReasoningEfforts?: string[];
  defaultReasoningEffort?: string;
}
interface Window { name: string; used_percent: number; remaining_percent: number; window_minutes?: number; resets_at?: number; }
interface Bucket { id: string; label: string; windows: Window[]; observed_at: string; }

function nonnegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
function label(value: unknown, fallback: string): string {
  const text = string(value).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 160);
  return text || fallback;
}
/** Return only documented numeric quota fields, never arbitrary RPC payloads. */
export function quotaSnapshot(value: unknown): Data {
  const data = record(value);
  const observed_at = new Date().toISOString();
  const multiple = record(data.rateLimitsByLimitId);
  const source: Array<[string, Data]> = Object.entries(multiple).slice(0, 32).map(([id, row]) => [id, record(row)]);
  // The account plan can be reported separately from additional named limits.
  const plan = record(data.rateLimits);
  const planId = label(plan.limitId, 'codex');
  if (Object.keys(plan).length && source.length < 32 && !source.some(([id,row]) => label(row.limitId,id) === planId))
    source.unshift([planId, plan]);
  const buckets: Bucket[] = [];
  for (const [fallbackId, row] of source) {
    const windows: Window[] = [];
    for (const name of ['primary', 'secondary']) {
      const window = record(row[name]);
      if (!nonnegative(window.usedPercent)) continue;
      windows.push({ name, used_percent: window.usedPercent, remaining_percent: Math.max(0, 100 - window.usedPercent),
        ...(nonnegative(window.windowDurationMins) ? { window_minutes: window.windowDurationMins } : {}),
        ...(nonnegative(window.resetsAt) ? { resets_at: window.resetsAt } : {}) });
    }
    if (windows.length) buckets.push({ id: label(row.limitId, label(fallbackId, 'codex')), label: label(row.limitName, label(row.limitId, fallbackId)), windows, observed_at });
  }
  return { state: !buckets.length ? 'unknown' : buckets.some(row => row.windows.some(window => window.used_percent >= 100)) ? 'limited' : 'known',
    buckets, scope: 'reported-windows', observed_at };
}

export async function inspectCodex(profile: Profile, cwd: string, signal: AbortSignal, timeoutMs: number,
  includedUsage = false): Promise<Data & { models: ObservedModel[]; includedUsageCheck?: CodexIncludedUsage }> {
  const warnings: string[] = [];
  const models: ObservedModel[] = [];
  let catalogComplete = false;
  let accountChecked = false;
  let account: Data = { label: profile.name, state: 'unknown' };
  let quota: Data = quotaSnapshot({});
  let accountRead: unknown, limits: unknown;
  let profileConfirmed = false;
  const login_help = 'On the server, run the official codex login command in the same isolated account directory configured for this profile. No credentials are returned by inspection.';
  const rpc = new JsonRpcProcess({
    label: 'Codex inspection', command: profile.command || 'codex',
    args: codexArgs(profile, false, false, includedUsage), cwd,
    env: includedUsage ? { CODEX_HOME: profile.env?.CODEX_HOME ?? '' } : profile.env,
    requestTimeoutMs: timeoutMs, omitJsonRpcVersion: true,
    onNotification: () => {},
    onRequest: async () => { throw new RpcMethodError('Inspection does not authorize tools or interactive actions.'); },
  });
  const run = async () => {
    const initialized = await rpc.request('initialize', {
      clientInfo: NATIVE_CLIENT_INFO,
      capabilities: { experimentalApi: false, requestAttestation: false },
    }, { signal });
    rpc.notify('initialized');
    await confirmCodexProfile(rpc, initialized, profile.env?.CODEX_HOME, signal, false, includedUsage ? cwd : undefined, includedUsage);
    profileConfirmed = true;
    // Each read is independent; unavailable quota does not erase a valid model catalog.
    const reads = await Promise.allSettled([
      (async () => {
        let cursor: string | undefined;
        const cursors = new Set<string>();
        const ids = new Set<string>();
        for (let page = 0; page < 20; page++) {
          const result = record(await rpc.request('model/list', { ...(cursor ? { cursor } : {}), limit: 100, includeHidden: true }, { signal }));
          const rows = Array.isArray(result.data) ? result.data : result.models;
          if (!Array.isArray(rows) || rows.length > 100) throw new Error('Invalid model list page.');
          for (const raw of rows.slice(0, 100)) {
            const row = record(raw), id = string(row.model) || string(row.id);
            if (!id || id.length > 300) throw new Error('Invalid model identifier.');
            // The official catalog marks older callable models with an upgrade.
            // Internal entries such as auto-review and reserve have none.
            if (row.hidden === true && !string(row.upgrade)) continue;
            if (ids.has(id)) continue;
            ids.add(id);
            const context = row.contextWindow ?? row.context_window ?? row.maxContextTokens ?? row.contextLength;
            const efforts = Array.isArray(row.supportedReasoningEfforts)
              ? [...new Set(row.supportedReasoningEfforts.slice(0, 32).map(option => record(option).reasoningEffort).filter(validReasoningEffort))] : [];
            const defaultEffort = typeof row.defaultReasoningEffort === 'string' && efforts.includes(row.defaultReasoningEffort)
              ? row.defaultReasoningEffort : undefined;
            models.push({ id, name: label(row.displayName ?? row.name, id),
              ...(Number.isSafeInteger(context) && Number(context) > 0 ? { context_window: Number(context) } : {}),
              ...(efforts.length ? { supportedReasoningEfforts: efforts, defaultReasoningEffort: defaultEffort } : {}) });
          }
          cursor = string(result.nextCursor);
          if (!cursor) { catalogComplete = true; break; }
          if (cursors.has(cursor)) throw new Error('Repeated model list cursor.');
          cursors.add(cursor);
        }
        if (!catalogComplete) throw new Error('Model list did not finish within the page limit.');
      })(),
      (async () => {
        const result = record(await rpc.request('account/read', { refreshToken: false }, { signal }));
        accountRead = result;
        const identity = record(result.account);
        const authenticated = identity.type === 'chatgpt' || (!includedUsage && (identity.type === 'apiKey' || identity.type === 'amazonBedrock'));
        account = { label: profile.name, state: authenticated ? 'authenticated' : result.requiresOpenaiAuth === true ? 'unauthenticated' : 'unknown' };
        accountChecked = authenticated || result.requiresOpenaiAuth === true && !result.account;
      })(),
      (async () => {
        try { limits = await rpc.request('account/rateLimits/read', {}, { signal }); quota = quotaSnapshot(limits); }
        catch (error) { quota = quotaSnapshot({}); throw error; }
      })(),
    ]);
    const names = ['Model discovery', 'Account status', 'Quota observation'];
    reads.forEach((result, i) => { if (result.status === 'rejected') warnings.push(`${names[i]} is unavailable in this runtime or login session.`); });
  };
  try {
    await bounded(run(), signal, Math.max(timeoutMs * 4, 1_000), 'Codex inspection', rpc.failure);
  } catch (error) {
    if (signal.aborted) throw error;
    warnings.push('Unable to inspect the official Codex runtime. Check its executable, version and local login.');
  } finally { rpc.dispose(); }
  signal.throwIfAborted();
  const includedUsageCheck = !includedUsage ? undefined : profileConfirmed ? codexIncludedUsage(accountRead, limits)
    : { eligible: false as const, reason: 'Codex non ha confermato il profilo ChatGPT testuale isolato sul coordinator.' };
  return { models, catalogComplete, accountChecked, quota, account, includedUsageCheck, ...(warnings.length ? { warnings } : {}),
    ...(account.state !== 'authenticated' ? { login_help } : {}),
    capabilities: { modes: ['chat', 'agent', 'plan'], inspect: true, login: Boolean(profile.env?.CODEX_HOME), live_streaming: true, approval_boundary: 'official-runtime' } };
}
