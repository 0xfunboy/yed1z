import type { Account, ModelRoute, Quota } from '../contracts.ts';

export interface RouteQuotaSignal {
    source: 'observed' | 'manual' | 'unknown';
    blocked: boolean;
    remaining?: number;
    unit?: 'percent' | 'requests' | 'tokens';
}

export function quotaWindowLabel(window: NonNullable<Quota['windows']>[number], language: 'it' | 'en'): string {
    const period = window.windowMinutes === 300 ? (language === 'it' ? '5 ore' : '5 hours')
        : window.windowMinutes === 10080 ? (language === 'it' ? '1 settimana' : '1 week') : undefined;
    if (!period) return window.label;
    const suffix = window.windowName && ` · ${window.windowName}`;
    const group = suffix && window.label.endsWith(suffix) ? window.label.slice(0, -suffix.length) : window.bucketId;
    return group ? `${group} · ${period}` : period;
}

/** A quota is evidence about a particular window, never a count of free worker slots. */
export function routeQuotaSignal(account: Pick<Account,'quota'|'status'>, route: Pick<ModelRoute,'accountRouting'>, at = Date.now(),
    allowCodexPlanOverage = false): RouteQuotaSignal {
    const quota = account.quota;
    const observed = Date.parse(quota?.observedAt ?? '');
    const fresh = Number.isFinite(observed) && at >= observed && at - observed <= 300_000;
    const reserve = route.accountRouting?.reservePercent ?? 0;
    const amount = (remaining: number, unit: 'percent'|'requests'|'tokens', source: 'observed'|'manual'): RouteQuotaSignal =>
        ({source, remaining, unit, blocked: remaining <= (unit === 'percent' ? reserve : 0)});

    if (quota) {
        if (Date.parse(quota.cooldownUntil ?? '') > at) return {source:'observed',blocked:true};
        const liveWindows = (quota.windows ?? []).filter(w => !(allowCodexPlanOverage && reserve === 0 && w.scope === 'codex-included' && w.usedPercent === 100) &&
            w.usedPercent !== undefined && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100 &&
            (!w.resetAt || Date.parse(w.resetAt) > at));
        const freshWindows = liveWindows.filter(window => {
            const timestamp = Date.parse(window.observedAt ?? quota.observedAt);
            return Number.isFinite(timestamp) && timestamp <= at && at - timestamp <= 300_000;
        });
        if (liveWindows.some(w => w.usedPercent === 100 && (freshWindows.includes(w) || !!w.resetAt))) return amount(0,'percent','observed');
        const counters = [
            { remaining: quota.remainingRequests, unit: 'requests' as const, reset: quota.requestResetAt ?? quota.resetAt },
            { remaining: quota.remainingTokens, unit: 'tokens' as const, reset: quota.tokenResetAt ?? quota.resetAt },
            { remaining: quota.remainingProjectTokens, unit: 'tokens' as const, reset: quota.projectTokenResetAt ?? quota.resetAt }
        ].filter(counter => counter.remaining !== undefined && Number.isFinite(counter.remaining) && counter.remaining >= 0 && (!counter.reset || Date.parse(counter.reset) > at));
        for (const counter of counters)
            if (counter.remaining === 0 && (fresh || (counter.reset && Date.parse(counter.reset) > at))) return amount(0, counter.unit, 'observed');
        if (freshWindows.length) return amount(Math.min(...freshWindows.map(w => 100 - w.usedPercent!)), 'percent','observed');
        if (fresh) {
            const requests = counters.find(counter => counter.unit === 'requests');
            if (requests) return amount(requests.remaining!, 'requests', 'observed');
            const tokens = counters.filter(counter => counter.unit === 'tokens');
            if (tokens.length) return amount(Math.min(...tokens.map(counter => counter.remaining!)), 'tokens', 'observed');
        }
    }
    if (account.status === 'cooldown' && !quota?.cooldownUntil) return {source:'unknown',blocked:true};
    const estimate = route.accountRouting?.estimate;
    if (estimate && Number.isFinite(estimate.remainingPercent) && estimate.remainingPercent >= 0 && estimate.remainingPercent <= 100 && Date.parse(estimate.validUntil) > at)
        return amount(estimate.remainingPercent,'percent','manual');
    return {source:'unknown',blocked:false};
}
