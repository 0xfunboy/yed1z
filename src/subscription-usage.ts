import { antigravityQuotaApplies } from './shared/account-routing-policy.ts';
import { claudeModelVersion } from './shared/team-models.ts';
import type { QuotaObservation } from './adapters/types.ts';
import type { ChatStatusAccount } from './chat-status-types.ts';
import type { Account, Provider, Quota } from './contracts.ts';

type UsageState = NonNullable<ChatStatusAccount['usageCheck']>;
type Windows = NonNullable<Quota['windows']>;
export type UsageAttempt = {
    at: number;
    ownerId: string;
    providerId: string;
    state: UsageState;
    // Display-only. A Claude model's weekly cap must not pause every route.
    sample?: Quota;
};

/** Associate reported meters for display only. Do not assign arbitrary account
 * limits (e.g. OAuth apps) to every model, or split a shared percentage. */
export function quotaBucketIds(account:Pick<Provider,'kind'> & Pick<Account,'quota'>, model:string):string[] {
    const ids = [...new Set((account.quota?.windows ?? []).flatMap(w=>w.bucketId ? [w.bucketId] : []))];
    if (account.kind==='antigravity') return ids.filter(id=>antigravityQuotaApplies(id,model));
    if (account.kind==='codex') return ids.filter(id=>id==='codex' || id===model);
    if (account.kind==='claude-cli' || account.kind==='anthropic') {
        const key = (claudeModelVersion(model)?.upstreamId ?? model).replace(/(?:-\d{8})?(?:\[1m\])?$/u,'');
        const match = /^claude-(?:(\d+(?:-\d+)*)-)?(opus|sonnet|haiku|fable)(?:-(\d+(?:-\d+)*))?$/u.exec(key);
        const family = match && 'claude-'+match[2];
        const version = match && (match[1] ?? match[3]);
        return ids.filter(id=>id==='claude-subscription' || id===family || !!version && id===family+'-'+version);
    }
    return ids.filter(id=>id===model);
}

export function observedWindows(observation: QuotaObservation, observedAt: string, planWindows = false) {
    return (observation.buckets ?? []).flatMap(bucket => bucket.windows.map(window => ({
        label: bucket.label + ' · ' + window.name,
        bucketId: bucket.id,
        windowName: window.name,
        windowMinutes: window.windowMinutes,
        observedAt,
        usedPercent: Math.min(100, Math.max(0, window.usedPercent)),
        ...(planWindows ? { scope: 'codex-included' as const } : {}),
        ...(window.resetsAt && window.resetsAt < 8_640_000_000_000 ? { resetAt: new Date(window.resetsAt * 1000).toISOString() } : {}),
    })));
}

export const windowKey = (window: Windows[number]) =>
    JSON.stringify([window.bucketId ?? window.label, window.windowMinutes ?? window.windowName]);

/** Reading the dialog cannot renew credentials or change admission, credit
 * reservations or cooldowns. A newer event from a real turn wins per window. */
export function statusUsage(account: Account, provider: Provider, attempt: UsageAttempt | undefined, at: number) {
    const stored = account.quota;
    if (!provider.enabled || account.accessIssue || account.removedAt ||
        (account.status !== 'ready' && account.status !== 'cooldown') ||
        !attempt || attempt.providerId !== provider.id || attempt.ownerId !== account.ownerId)
        return { quota: stored };
    const reading = { usageCheck:attempt.state, usageCheckedAt:new Date(attempt.at).toISOString() };
    const sample = attempt.sample;
    if (!sample || !provider.claudeSubscription || at - Date.parse(sample.observedAt) > 60 * 60_000)
        return { quota: stored, ...reading };
    if (!stored) return { quota: sample, ...reading };
    const windows = new Map((stored.windows ?? []).map(w => [windowKey(w), {...w,observedAt:w.observedAt ?? stored.observedAt}]));
    for (const w of sample.windows ?? []) {
        const key = windowKey(w), old = windows.get(key);
        if (!old || Date.parse(old.observedAt) <= Date.parse(sample.observedAt))
            windows.set(key, {...w, observedAt:sample.observedAt});
    }
    const quota = { ...stored, windows: [...windows.values()],
        observedAt: Date.parse(sample.observedAt) > Date.parse(stored.observedAt) ? sample.observedAt : stored.observedAt };
    return { quota, ...reading };
}
