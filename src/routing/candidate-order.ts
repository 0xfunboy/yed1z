import { rankModelAccounts, spendableQuota } from '../model-accounts.ts';
import { routeQuotaSignal } from '../account-routing-policy.ts';
import { estimateRoute } from '../route-cost.ts';
import type { RouteAvailability } from '../routing-types.ts';
import type { Candidate } from './candidate.ts';

interface CandidateOrder {
    strategy: 'auto' | 'pinned';
    family: boolean;
    preferAvailableRouteId?: string;
    optimization?: 'ordered' | 'least-cost' | 'fastest';
    inputTokensEstimate?: number;
    outputTokensEstimate?: number;
}

/** Rank only already-authorized candidates. Unknown or incompatible estimates
 * keep their slots; this function cannot expand the approved pool. */
export function orderCandidates(candidates: Candidate[], request: CandidateOrder,
    availability: (candidate: Candidate) => RouteAvailability['status'],
    isResident: (candidate: Candidate) => boolean): Candidate[] {
    let eligible = [...candidates];
    const { family, strategy } = request;
    if (family) {
        eligible = rankModelAccounts(eligible, candidate => {
            const status = availability(candidate);
            return status === 'available' ? 0 : status === 'unknown' ? 1 : 2;
        });
    } else if (strategy === 'auto') {
        const rank = (candidate: Candidate) => {
            const status = availability(candidate);
            return status === 'available' ? 0 : status === 'unknown' ? 1 : 2;
        };
        eligible.sort((a, b) => rank(a) - rank(b));
        const optimization = request.optimization;
        if (optimization === 'least-cost' || optimization === 'fastest') {
            // Unknown prices are never treated as zero. Compare only known,
            // fresh, compatible estimates within equal availability ranks.
            // Other routes keep their approved relative slots.
            const measured = new Map<string, Array<{ index: number; entry: Candidate }>>();
            for (const [index, entry] of eligible.entries()) {
                const resident = isResident(entry);
                entry.estimate = estimateRoute(entry.route.routingEstimate, optimization, request.inputTokensEstimate ?? 4096, request.outputTokensEstimate ?? 1024, resident);
                if (!entry.estimate) continue;
                const key = JSON.stringify([rank(entry), optimization === 'least-cost' ? entry.estimate.currency : 'time']);
                const group = measured.get(key) ?? []; group.push({ index, entry }); measured.set(key, group);
            }
            for (const group of measured.values()) {
                const ordered = group.map(item => item.entry).sort((a, b) => optimization === 'least-cost'
                    ? a.estimate!.cost - b.estimate!.cost || (a.estimate!.serviceMs ?? Infinity) - (b.estimate!.serviceMs ?? Infinity)
                    : a.estimate!.serviceMs! - b.estimate!.serviceMs!);
                group.forEach((item, i) => { ordered[i].estimate!.candidatesCompared = group.length; eligible[item.index] = ordered[i]; });
            }
        }
        // Compare measurements only inside equivalent provider/model slots. Routes to
        // different engines retain their project order and unknown quotas remain in place.
        const equivalent = new Map<string, Array<{ index: number; budget: number; entry: Candidate }>>();
        const at = Date.now();
        for (const [index, entry] of eligible.entries()) {
            const quota = routeQuotaSignal(entry.account, entry.route, at, { provider: entry.provider });
            if (quota.source !== 'observed') continue;
            const budget = spendableQuota(quota,entry.credit);
            if (budget === undefined || !Number.isFinite(budget)) continue;
            const group = JSON.stringify([rank(entry), entry.provider.id, entry.route.model, quota.unit, entry.estimate?.cost, entry.estimate?.serviceMs]);
            const items = equivalent.get(group) ?? [];
            items.push({ index, budget, entry }); equivalent.set(group, items);
        }
        for (const items of equivalent.values()) {
            const byBudget = items.slice().sort((a, b) => b.budget - a.budget);
            items.forEach((item, i) => { eligible[item.index] = byBudget[i].entry; });
        }
        if (request.preferAvailableRouteId && (!optimization || optimization === 'ordered')) {
            const preferred = eligible.findIndex(candidate => candidate.route.id === request.preferAvailableRouteId && rank(candidate) < 2);
            if (preferred > 0) eligible.unshift(...eligible.splice(preferred, 1));
        }
    }
    return eligible;
}
