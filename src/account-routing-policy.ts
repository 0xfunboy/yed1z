import type { Account, ModelRoute } from './contracts.ts';

export interface RouteQuotaSignal {
    source: 'observed' | 'manual' | 'unknown';
    blocked: boolean;
    remaining?: number;
    unit?: 'percent' | 'requests' | 'tokens';
}

/** A quota is evidence about a particular window, never a count of free worker slots. */
export function routeQuotaSignal(account: Pick<Account,'quota'|'status'>, route: Pick<ModelRoute,'accountRouting'>, at = Date.now()): RouteQuotaSignal {
    const quota = account.quota;
    const observed = Date.parse(quota?.observedAt ?? '');
    const fresh = Number.isFinite(observed) && at >= observed && at - observed <= 300_000;
    const reserve = route.accountRouting?.reservePercent ?? 0;
    const amount = (remaining: number, unit: 'percent'|'requests'|'tokens', source: 'observed'|'manual'): RouteQuotaSignal =>
        ({source, remaining, unit, blocked: remaining <= (unit === 'percent' ? reserve : 0)});

    if (quota) {
        if (Date.parse(quota.cooldownUntil ?? '') > at) return {source:'observed',blocked:true};
        const liveWindows = (quota.windows ?? []).filter(w => w.usedPercent !== undefined && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100 &&
            (!w.resetAt || Date.parse(w.resetAt) > at));
        if (liveWindows.some(w => w.usedPercent === 100 && (fresh || !!w.resetAt))) return amount(0,'percent','observed');
        const liveCounts = !quota.resetAt || Date.parse(quota.resetAt) > at;
        if (liveCounts && (fresh || !!quota.resetAt)) {
            if (quota.remainingRequests === 0) return amount(0,'requests','observed');
            if (quota.remainingTokens === 0) return amount(0,'tokens','observed');
        }
        if (fresh) {
            if (liveWindows.length) return amount(Math.min(...liveWindows.map(w => 100 - w.usedPercent!)), 'percent','observed');
            if (liveCounts && quota.remainingRequests !== undefined && Number.isFinite(quota.remainingRequests) && quota.remainingRequests >= 0)
                return amount(quota.remainingRequests,'requests','observed');
            if (liveCounts && quota.remainingTokens !== undefined && Number.isFinite(quota.remainingTokens) && quota.remainingTokens >= 0)
                return amount(quota.remainingTokens,'tokens','observed');
        }
    }
    if (account.status === 'cooldown' && !quota?.cooldownUntil) return {source:'unknown',blocked:true};
    const estimate = route.accountRouting?.estimate;
    if (estimate && Date.parse(estimate.validUntil) > at)
        return amount(estimate.remainingPercent,'percent','manual');
    return {source:'unknown',blocked:false};
}
