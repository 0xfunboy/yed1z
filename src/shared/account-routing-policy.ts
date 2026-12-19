import type { Account, ModelRoute, Provider, Quota } from '../contracts.ts';

export interface RouteQuotaSignal {
    source: 'observed' | 'manual' | 'unknown';
    blocked: boolean;
    remaining?: number;
    unit?: 'percent' | 'requests' | 'tokens';
}

type QuotaPolicyProvider = Pick<Provider, 'kind' | 'claudeSubscription'>;
type QuotaPolicyRoute = Pick<ModelRoute, 'accountRouting'> & Partial<Pick<ModelRoute, 'model'>>;

export function usesSubscriptionQuota(provider?: QuotaPolicyProvider): boolean {
    return provider?.kind === 'codex' || provider?.kind === 'antigravity' || provider?.claudeSubscription === true;
}

export function observedQuotaReservePercent(route: QuotaPolicyRoute, provider?: QuotaPolicyProvider): number {
    return route.accountRouting?.reservePercent ?? (usesSubscriptionQuota(provider) ? 5 : 0);
}

export function quotaReserveDenial(signal: RouteQuotaSignal, route: QuotaPolicyRoute, provider?: QuotaPolicyProvider): string | undefined {
    if (!usesSubscriptionQuota(provider) || !signal.blocked || signal.source !== 'observed' || signal.unit !== 'percent' || signal.remaining === undefined) return;
    const reserve = observedQuotaReservePercent(route, provider);
    if (!reserve || signal.remaining > reserve) return;
    const remaining = signal.remaining.toLocaleString('it-IT', {maximumFractionDigits: 2});
    return `Riserva quota del ${reserve}% raggiunta. Residuo ${remaining}%.`;
}

export function quotaWindowLabel(window: NonNullable<Quota['windows']>[number], language: 'it' | 'en'): string {
    const period = window.windowMinutes === 300 ? (language === 'it' ? '5 ore' : '5 hours')
        : window.windowMinutes === 10080 ? (language === 'it' ? '1 settimana' : '1 week') : undefined;
    if (!period) return window.label;
    const suffix = window.windowName && ` · ${window.windowName}`;
    const group = suffix && window.label.endsWith(suffix) ? window.label.slice(0, -suffix.length) : window.bucketId;
    return group ? `${group} · ${period}` : period;
}

/** Only the families recognized by the official usage adapter have a known
 * association. Other meters retain their previous account-level treatment. */
export function antigravityQuotaApplies(bucketId: string | undefined, model: string): boolean | undefined {
    if (bucketId === 'antigravity-gemini') return /^gemini-/i.test(model);
    if (bucketId === 'antigravity-third-party') return /^(?:claude|gpt)-/i.test(model);
}

/** A quota is evidence about a particular window, never a count of free worker slots. */
export function routeQuotaSignal(account: Pick<Account,'quota'|'status'>, route: QuotaPolicyRoute, at = Date.now(),
    { allowCodexPlanOverage = false, provider, reservePercent = 0 }:
    { allowCodexPlanOverage?: boolean; provider?: QuotaPolicyProvider; reservePercent?: number } = {}): RouteQuotaSignal {
    const quota = account.quota;
    const observed = Date.parse(quota?.observedAt ?? '');
    const fresh = Number.isFinite(observed) && at >= observed && at - observed <= 300_000;
    const subscription = usesSubscriptionQuota(provider);
    // A personal routing preference can only strengthen the configured
    // account floor. It must apply before aging out official quota windows.
    const floor = Number.isFinite(reservePercent) ? reservePercent : 0;
    const reserve = Math.max(observedQuotaReservePercent(route, provider), floor);
    const manualReserve = Math.max(route.accountRouting?.reservePercent ?? 0, floor);
    const amount = (remaining: number, unit: 'percent'|'requests'|'tokens', source: 'observed'|'manual'): RouteQuotaSignal =>
        ({source, remaining, unit, blocked: remaining <= 0 || unit === 'percent' && remaining <= (source === 'observed' ? reserve : manualReserve)});

    if (quota) {
        const model = route.model ?? '';
        const liveWindows = (quota.windows ?? []).filter(w =>
            antigravityQuotaApplies(w.bucketId,model) !== false &&
            Date.parse(w.observedAt ?? quota.observedAt) <= at &&
            !(allowCodexPlanOverage && reserve === 0 && w.scope === 'codex-included' && w.usedPercent === 100) &&
            w.usedPercent !== undefined && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100 &&
            (!w.resetAt || Date.parse(w.resetAt) > at));
        const reportedWindows = liveWindows.filter(window => {
            const timestamp = Date.parse(window.observedAt ?? quota.observedAt);
            // A confirmed low balance stays below the reserve until the provider's window resets or reports a new balance.
            return at - timestamp <= 300_000 || subscription && reserve > 0 && quota.observationSource === 'official-runtime' &&
                !!window.resetAt && 100 - window.usedPercent! <= reserve;
        });
        const remainingPercent = liveWindows.some(w => w.usedPercent === 100 && (reportedWindows.includes(w) || !!w.resetAt)) ? 0
            : reportedWindows.length ? Math.min(...reportedWindows.map(w => 100 - w.usedPercent!)) : undefined;
        if (subscription && reserve > 0 && remainingPercent !== undefined && remainingPercent <= reserve)
            return amount(remainingPercent,'percent','observed');
        if (Date.parse(quota.cooldownUntil ?? '') > at) return {source:'observed',blocked:true};
        if (remainingPercent === 0) return amount(0,'percent','observed');
        const counters = [
            { remaining: quota.remainingRequests, unit: 'requests' as const, reset: quota.requestResetAt ?? quota.resetAt },
            { remaining: quota.remainingTokens, unit: 'tokens' as const, reset: quota.tokenResetAt ?? quota.resetAt },
            { remaining: quota.remainingProjectTokens, unit: 'tokens' as const, reset: quota.projectTokenResetAt ?? quota.resetAt }
        ].filter(counter => counter.remaining !== undefined && Number.isFinite(counter.remaining) && counter.remaining >= 0 && (!counter.reset || Date.parse(counter.reset) > at));
        for (const counter of counters)
            if (counter.remaining === 0 && (fresh || (counter.reset && Date.parse(counter.reset) > at))) return amount(0, counter.unit, 'observed');
        if (remainingPercent !== undefined) return amount(remainingPercent, 'percent','observed');
        if (fresh) {
            const requests = counters.find(counter => counter.unit === 'requests');
            if (requests) return amount(requests.remaining!, 'requests', 'observed');
            const tokens = counters.filter(counter => counter.unit === 'tokens');
            if (tokens.length) return amount(Math.min(...tokens.map(counter => counter.remaining!)), 'tokens', 'observed');
        }
    }
    if (account.status === 'cooldown' && !quota?.cooldownUntil) return {source:'unknown',blocked:true};
    const estimate = route.accountRouting?.estimate;
    if (!subscription && estimate && Number.isFinite(estimate.remainingPercent) && estimate.remainingPercent >= 0 && estimate.remainingPercent <= 100 && Date.parse(estimate.validUntil) > at)
        return amount(estimate.remainingPercent,'percent','manual');
    return {source:'unknown',blocked:false};
}
