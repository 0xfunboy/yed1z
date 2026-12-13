import type { Catalog } from './catalog.ts';
import type { Account, Project, Provider, User } from './contracts.ts';
import { providerModelIdentity } from './model-identity.ts';
import { estimateRoute } from './route-cost.ts';
import { RouteRouter } from './routing.ts';
import { localInferenceSource } from './shared/inference-sources.ts';
import { matchesConfiguredModel, teamModelProfiles } from './shared/team-models.ts';

/** Personal projection, never a shared grant. Use only managed inference or
 * isolated subscriptions explicitly authorized for the current operator. */
export function balancedTeam(catalog: Catalog, user: User, models = catalog.models(user)): Project['teamDefaults'] {
    const planner = catalog.config.defaultMissionPlanner;
    if (!planner || !['admin', 'operator'].includes(user.role)) return;
    const providers = catalog.store.all<Provider>('provider');
    const status = new Map(new RouteRouter(catalog).availability(user, {
        purpose: 'coder', accessUse: 'orchestration', isolatedMission: true, nativeAllowed: false, ownCodexOnly: true
    }, models).map(entry => [entry.routeId, entry.status]));
    const candidates = models.flatMap(route => {
        const state = status.get(route.id);
        if (state !== 'available' && state !== 'busy' && state !== 'unknown') return [];
        const provider = providers.find(p => p.id === route.providerId);
        if (!provider) return [];
        const local = localInferenceSource(provider);
        if (local) {
            const caps = route.effectiveCapabilities ?? route.capabilities;
            if (!caps.includes('chat') || !caps.includes('tools')) return [];
        } else {
            const account = catalog.store.get<Account>('account', route.accountId);
            if (!account || !catalog.isolatedMissionAllowed(user, provider, account) ||
                ['', 'default', 'current'].includes(route.model.toLowerCase())) return [];
        }
        return [{route, local, busy:state === 'busy', preferred:matchesConfiguredModel(route, planner),
            identity:providerModelIdentity(route, provider, catalog.config.resourceGroups),
            estimate:estimateRoute(route.routingEstimate, 'least-cost', 4096, 1024)}];
    });
    const tiers = teamModelProfiles(candidates.map(c => c.route), providers);
    const eligible = candidates.filter(c => c.local || tiers[c.route.id]);
    if (!eligible.length) return;
    // Compare a representative 4:1 workload only with fresh, same-currency
    // estimates for the entire choice set. Unknown cost is never treated as zero.
    const priced = eligible.every(c => c.estimate && c.estimate.currency === eligible[0].estimate?.currency);
    type Choice = typeof eligible[number];
    function rank(score: (c: Choice) => number) {
        return [...eligible].sort((a,b) => Number(a.busy) - Number(b.busy) || score(a) - score(b) ||
            (priced ? a.estimate!.cost - b.estimate!.cost : 0) ||
            (b.route.contextWindow ?? 0) - (a.route.contextWindow ?? 0) || a.route.id.localeCompare(b.route.id));
    }
    const research = rank(c => c.preferred ? 0 : c.local ? 1 : tiers[c.route.id].tier === 'light' ? 2 : 3);
    const primary = rank(c => c.preferred ? 0 : c.local ? 1 : tiers[c.route.id].tier === 'balanced' ? 2 : 3)[0];
    const coding = rank(c => {
        const profile = tiers[c.route.id];
        if (profile?.tier === 'balanced') return profile.provider === 'codex' ? 0 : profile.provider === 'claude' ? 1 : 2;
        return c.local ? 3 : profile?.tier === 'light' ? 4 : 5;
    });
    const reviewer = rank(c => (c.identity === coding[0].identity ? 10 : 0) +
        (c.local ? (c.preferred ? 0 : 1) : tiers[c.route.id].tier === 'balanced' ? 2 : 3))[0];
    // Bound planner context even when a provider publishes many variants.
    function pool(items: Choice[]) {
        const unique = new Map<string,string>();
        for (const item of items) if (!unique.has(item.identity)) unique.set(item.identity, item.route.id);
        return [...unique.values()].slice(0, 16);
    }
    return {
        routes:{primary: primary.route.id, researcher: research[0].route.id, coder:coding[0].route.id, reviewer:reviewer.route.id},
        taskModelPool:{coder:pool(coding), researcher:pool(research)}
    };
}

/** Explicit role settings, even an empty task list, have precedence. */
export function projectDefaults(project: Project, defaults: Project['teamDefaults']): Project['teamDefaults'] {
    if (!defaults || project.teamProfile) return;
    const routes = {...defaults.routes}, taskModelPool = {...defaults.taskModelPool};
    for (const role of ['coder','researcher'] as const) {
        if (project.taskModelPool?.[role] || project.routes[role]) {
            delete taskModelPool[role];
            delete routes[role];
        }
    }
    return {routes, taskModelPool};
}
