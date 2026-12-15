import { execFile } from 'node:child_process';
import { withAntigravityText } from './antigravity-text.ts';
import { record } from './http-utils.ts';
import type { AdapterConnection, QuotaObservation } from './types.ts';

export type AntigravityUsageCheck =
    | { state: 'verification-required'; accountVerificationUri?: string }
    | { state: 'quota-observed'; quota: QuotaObservation }
    | { state: 'unknown'; reason?: 'sign-in-required' | 'unsupported' | 'invalid-response' | 'unavailable' };

const quotaGroups = {
    gemini: { id: 'antigravity-gemini', label: 'Gemini' },
    '3p': { id: 'antigravity-third-party', label: 'Claude / GPT' },
} as const;
const periods = {
    '5h': { name: '5h', windowMinutes: 300 },
    weekly: { name: 'weekly', windowMinutes: 10080 },
} as const;

export function antigravityGroupedQuota(bucketId?: string): boolean {
    return bucketId === quotaGroups.gemini.id || bucketId === quotaGroups['3p'].id;
}

function parseAntigravityQuota(data: unknown): QuotaObservation | undefined {
    const result = record(data), command = record(result.command);
    const { groups } = record(command.data);
    if (result.status !== 'SUCCESS' || command.name !== 'usage' || !Array.isArray(groups)) return;
    type Bucket = NonNullable<QuotaObservation['buckets']>[number];
    const observations = new Map<string, { group: Omit<Bucket, 'windows'>; window: Bucket['windows'][number] } | undefined>();
    for (const rawGroup of groups.slice(0, 32)) {
        const { buckets } = record(rawGroup);
        if (!Array.isArray(buckets)) continue;
        for (const value of buckets.slice(0, 32)) {
            const row = record(value);
            if (typeof row.id !== 'string') continue;
            const match = /^(gemini|3p)-(5h|weekly)$/u.exec(row.id);
            if (!match) continue;
            const group = quotaGroups[match[1] as keyof typeof quotaGroups];
            const period = periods[match[2] as keyof typeof periods];
            const amount = row.remaining_fraction;
            if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 1 ||
                (row.window !== undefined && row.window !== period.name)) continue;
            const reset = typeof row.reset_time === 'string' ? Date.parse(row.reset_time) : NaN;
            // Unix epoch denotes a window whose timer has not started yet.
            const window = { ...period, usedPercent: (1 - amount) * 100, remainingPercent: amount * 100,
                ...(reset > 0 ? { resetsAt: reset / 1000 } : {}) };
            // Two rows for the same provider window are ambiguous.
            observations.set(row.id, observations.has(row.id) ? undefined : { group, window });
        }
    }
    const buckets = new Map<string, Bucket>();
    for (const observation of observations.values()) {
        if (!observation) continue;
        const { group, window } = observation;
        const bucket = buckets.get(group.id) ?? { ...group, windows: [] };
        bucket.windows.push(window);
        buckets.set(group.id, bucket);
    }
    if (buckets.size) return { state: 'known', source: 'official-runtime', observedAt: new Date().toISOString(), buckets: [...buckets.values()] };
}

/** CLI diagnostics can contain authentication data. Return only the classified
 * result and the exact Google continuation action, never stdout or stderr. */
export function antigravityUsageResult(success: boolean, stdout: string, stderr: string): AntigravityUsageCheck {
    if (success) {
        try {
            const quota = parseAntigravityQuota(JSON.parse(stdout));
            if (quota) return { state: 'quota-observed', quota };
        } catch { /* Older CLI versions may not support machine-readable usage. */ }
        return { state: 'unknown' };
    }
    const output = `${stderr}\n${stdout}`.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    if (!/\b(?:VALIDATION_REQUIRED|verification required|verify your account to continue)\b/i.test(output)) return { state: 'unknown' };
    for (const [candidate] of output.matchAll(/https:\/\/accounts\.google\.com\/v3\/signin\/continue\?[^\s"'<>\x1b]{1,4096}/gu)) {
        try {
            const url = new URL(candidate);
            const target = new URL(url.searchParams.get('continue') ?? '');
            if (url.origin === 'https://accounts.google.com' && url.pathname === '/v3/signin/continue' && !url.hash &&
                !url.username && !url.password && target.origin === 'https://developers.google.com' && !target.username && !target.password &&
                !['client_id','code','redirect_uri','response_type','state'].some(key => url.searchParams.has(key)))
                return { state: 'verification-required', accountVerificationUri: url.href };
        } catch { /* Keep the verification state if its companion URL is malformed. */ }
    }
    return { state: 'verification-required' };
}

export async function checkAntigravityUsage(connection: AdapterConnection, signal: AbortSignal): Promise<AntigravityUsageCheck> {
    return withAntigravityText({ ...connection, includedUsageOnly: true }, signal, async launch => {
        const result = await new Promise<AntigravityUsageCheck>(resolve => {
            const process = execFile(launch.command, launch.args, { cwd: launch.cwd, signal, encoding: 'utf8', maxBuffer: 128 * 1024, killSignal: 'SIGKILL' },
                (error, stdout, stderr) => {
                    const check = antigravityUsageResult(!error, stdout, stderr);
                    if (check.state !== 'unknown') return resolve(check);
                    // Report only a category. A failed quota probe does not
                    // disconnect the account or trigger a new login.
                    const reason = !error ? 'invalid-response'
                        : /please sign in to view account usage/i.test(stderr) ? 'sign-in-required'
                        : /unknown (?:sub)?command\s+["']?usage\b|flag provided but not defined:\s*-+json\b/i.test(stderr) ? 'unsupported'
                        : 'unavailable';
                    resolve({ state: 'unknown', reason });
                });
            process.stdin?.end();
        });
        signal.throwIfAborted();
        return result;
    }, 'usage');
}
