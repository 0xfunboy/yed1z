/** Provider headers describe independent counters. Never collapse their reset
 * times: a request bucket can reset before the token or project-token bucket. */
export interface ObservedLimits {
  observedAt?: string;
  remainingRequests?: number;
  remainingTokens?: number;
  remainingProjectTokens?: number;
  requestResetAt?: string;
  tokenResetAt?: string;
  projectTokenResetAt?: string;
  retryAfterMs?: number;
}

const MAX_DELAY = 366 * 86_400_000;
function count(raw: string | null): number | undefined {
  if (raw === null || !/^\d+$/.test(raw.trim())) return;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
/** OpenAI-style reset headers are durations (e.g. 6m0s, 250ms), not epochs. */
function duration(raw: string | null): number | undefined {
  if (!raw || raw.length > 80 || !/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(raw.trim())) return;
  const units: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  const parts = [...raw.trim().matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)];
  if (new Set(parts.map(part => part[2])).size !== parts.length) return;
  const value = parts.reduce((sum, part) => sum + Number(part[1]) * units[part[2]], 0);
  return Number.isFinite(value) && value >= 0 && value <= MAX_DELAY ? value : undefined;
}
export function observedLimits(headers: Headers, at = Date.now()): ObservedLimits {
  const result: ObservedLimits = { observedAt: new Date(at).toISOString() };
  for (const [suffix, remainingKey, resetKey] of [
    ['requests', 'remainingRequests', 'requestResetAt'],
    ['tokens', 'remainingTokens', 'tokenResetAt'],
    ['project-tokens', 'remainingProjectTokens', 'projectTokenResetAt']
  ] as const) {
    const remaining = count(headers.get('x-ratelimit-remaining-' + suffix) ??
        headers.get('anthropic-ratelimit-' + suffix + '-remaining') ?? (suffix === 'requests' ? headers.get('ratelimit-remaining') : null));
    if (remaining !== undefined) result[remainingKey] = remaining;
    const reset = duration(headers.get('x-ratelimit-reset-' + suffix));
    if (reset !== undefined) result[resetKey] = new Date(at + reset).toISOString();
    else {
      const absolute = Date.parse(headers.get('anthropic-ratelimit-' + suffix + '-reset') ?? '');
      if (Number.isFinite(absolute) && Math.abs(absolute - at) <= MAX_DELAY) result[resetKey] = new Date(absolute).toISOString();
    }
  }
  const retry = headers.get('retry-after');
  if (retry?.trim()) {
    const seconds = Number(retry);
    const ms = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : Date.parse(retry) - at;
    if (Number.isFinite(ms) && ms >= 0 && ms <= MAX_DELAY) result.retryAfterMs = ms;
  }
  return result;
}
