import type { Catalog } from './catalog.ts';
import { estimateTokens } from './context.ts';
import type { Account, IntelligentPolicy, ModelRoute, Project, Provider, RoutingPreferences, User } from './contracts.ts';
import { effectiveAccessPolicy } from './provider-access.ts';
import { freshRouteEstimate } from './route-cost.ts';
import { recentRouteHistory, type RouteHistory } from './route-history.ts';
import { compatibleModelProfile, RouteRouter } from './routing.ts';
import type { RouteAvailability } from './routing-types.ts';
import { antigravityQuotaApplies, routeQuotaSignal } from './shared/account-routing-policy.ts';
import { CHAT_OUTPUT_LIMIT, DEFAULT_CONTEXT_WINDOW, promptTokenBudget, reservedResponseTokens } from './shared/context-budget.ts';
import { localInferenceSource } from './shared/inference-sources.ts';
import { matchesConfiguredModel, teamModelProfiles, type TeamTier, type TeamWorkload } from './shared/team-models.ts';

export interface SelectionRequirements {
    preferredId?: string;
    previousRouteId?: string;
    minimumContextTokens?: number;
    imageAttachments?: boolean;
    includeTools?: boolean;
    excludeIds?: readonly string[];
}

const labels: Record<TeamWorkload, string> = {
    quick: 'Richiesta breve', general: 'Conversazione', frontend: 'Interfaccia e grafica', coding: 'Sviluppo', deep: 'Analisi complessa'
};

// Fit, observed reliability, context, quota, availability, speed, continuity.
// These weights only apply inside the admissible set, never to permission checks.
const weights = {
    general:  [30, 20, 15, 15, 10,  5, 5],
    quick:    [20, 15,  8, 20, 15, 17, 5],
    frontend: [32, 20, 13, 15, 10,  5, 5],
    coding:   [31, 23, 15, 12, 10,  4, 5],
    deep:     [33, 24, 18,  8,  9,  3, 5]
} as const;

function quotaRoom(account: Account, route: ModelRoute, provider: Provider, policy: IntelligentPolicy, at: number) {
    // Re-apply a higher user reserve to official low-balance windows, including
    // those older than five minutes whose reset has not occurred yet.
    const signal = routeQuotaSignal(account, route, at, {provider, reservePercent:policy.saveQuota ? policy.reservePercent : undefined});
    if (signal.blocked) return;
    if (signal.unit !== 'percent' || signal.remaining === undefined) return {room: 0.25};
    const remaining = signal.remaining;
    // A weekly limit remains binding even if the 5-hour meter is about to reset.
    // Unknown resets get no bonus, and bonuses never override a hard reserve.
    const quota = account.quota;
    const windows = quota?.windows?.filter(w => {
        const observed = Date.parse(w.observedAt ?? quota.observedAt);
        return antigravityQuotaApplies(w.bucketId, route.model) !== false && w.usedPercent !== undefined &&
            100 - w.usedPercent === remaining && at >= observed && at - observed <= 300_000 &&
            (!w.resetAt || Date.parse(w.resetAt) > at);
    }) ?? [];
    const soon = windows.length > 0 && windows.every(w => w.resetAt && Date.parse(w.resetAt) - at < 900_000);
    const room = remaining >= 70 ? 0.85 : remaining >= 40 ? 0.55 : remaining >= 20 ? 0.25 : 0.08;
    return {room: Math.min(1, room + (soon ? 0.1 : 0)), remaining};
}

function scoreRoute(route: ModelRoute, availability: RouteAvailability, workload: TeamWorkload,
    facts: { tier?: TeamTier; tools: boolean; resident: boolean; configured: boolean; previous: boolean;
        promptTokens: number; capacity: number; quota: number; history?: RouteHistory; at: number }) {
    const estimate = freshRouteEstimate(route.routingEstimate, facts.at);
    const capabilities = route.effectiveCapabilities ?? route.capabilities;
    const deep = workload === 'deep';
    const technical = deep || workload === 'coding';
    // Operator quality is distinct from optional known family specializations.
    // New models without either signal start neutral and compete on live facts.
    const skill = estimate?.qualityTier !== undefined ? estimate.qualityTier / 10 :
        facts.tier === 'strong' ? 0.95 : facts.tier === 'balanced' ? 0.8 : facts.tier === 'light' ? 0.45 : 0.6;
    const fit = Math.min(1, (workload === 'quick' ? Math.min(0.7, skill + 0.25) : skill) +
        (facts.configured ? 0.07 : 0) +
        (facts.tools && (capabilities.includes('tools') || route.harnessToolTransport === 'json-proposals') ? 0.12 : 0) +
        (technical && route.supportedReasoningEfforts?.length ? 0.08 : 0) +
        (workload === 'frontend' && (capabilities.includes('vision') || /^gemini-4-hydrogen(?:-|$)/i.test(route.model)) ? 0.2 : 0));
    const h = facts.history;
    // Four prior observations prevent a single failed response from dominating.
    const reliability = h ? (3 + h.succeeded - 0.2 * Math.min(h.repaired, h.succeeded)) / (4 + h.succeeded + h.failed) : 0.75;
    const headroom = deep ? 48_000 : technical ? 20_000 : 6_000;
    const context = Math.min(1, facts.capacity / (facts.promptTokens + headroom));
    const queue = availability.queueCount + (availability.externalQueuedRequests ?? 0);
    const free = availability.status === 'available' ? 1 : availability.status === 'unknown' ? 0.55 : 0.2 / (1 + queue);
    const load = facts.resident ? 0 : (estimate?.loadMs ?? 0) / 1000;
    const initialSpeed = estimate?.tokensPerSecond ? 1 / (1 + (load + 128 / estimate.tokensPerSecond) / 5) : 0.5;
    const speed = h?.speedSamples ? (initialSpeed * 2 + h.speedSum) / (h.speedSamples + 2) : initialSpeed;
    const continuity = facts.resident ? 1 : facts.previous ? 0.6 : 0;
    const terms = [fit, reliability, context, facts.quota, free, speed, continuity];
    return {skill, score:weights[workload].reduce((sum, weight, i) => sum + weight * terms[i], 0)};
}

/** Pure preselection from the coordinator snapshot. No probes, reservations,
 * credentials, context summarization or provider calls are triggered here. */
export function adaptiveRoute(catalog: Catalog, user: User, project: Project, models: ModelRoute[], text: string,
    workload: TeamWorkload, mission: boolean, routing: RoutingPreferences, engineReady: (providerId: string) => boolean,
    requirements: SelectionRequirements) {
    const policy = routing.intelligent;
    if (!policy || routing.strategy !== 'auto' || user.role === 'viewer') return;
    const at = Date.now();
    const providers = new Map(catalog.store.all<Provider>('provider').map(p => [p.id, p]));
    const accounts = new Map(catalog.accounts(user).map(a => [a.id, a]));
    const preferred = models.find(r => r.id === requirements.preferredId);
    if (requirements.preferredId) {
        const account = preferred && accounts.get(preferred.accountId);
        const provider = preferred && providers.get(preferred.providerId);
        if (!preferred || !account || !provider || account.accessIssue ||
            !effectiveAccessPolicy(provider, account, catalog.config.includedUsageOnly).permissions.rotate) return;
    }
    const excluded = new Set(requirements.excludeIds);
    const approved = new Set(routing.fallbackRouteIds);
    const configured = mission ? catalog.config.defaultMissionPlanner : catalog.config.defaultConversationModel;
    const promptTokens = Math.max(estimateTokens(text) + 1500, requirements.minimumContextTokens ?? 0);
    const profiles = teamModelProfiles(models, [...providers.values()]);
    const candidates = models.filter(route => {
        const provider = providers.get(route.providerId), account = accounts.get(route.accountId);
        if (!provider || !account || account.providerId !== provider.id || excluded.has(route.id)) return false;
        if (preferred && !policy.switchModel && route.id !== preferred.id) return false;
        if (preferred && !compatibleModelProfile(preferred, route)) return false;
        if (route.mayaAbliteration && !preferred?.mayaAbliteration) return false;
        const local = localInferenceSource(provider);
        if (!local && policy.preference === 'local-only') return false;
        const isolated = mission ? catalog.isolatedMissionAllowed(user, provider, account) : catalog.isolatedConversationRoute(provider, account);
        const primary = !configured && (route.id === project.routes.primary ||
            !project.routes.primary && !preferred && !approved.size && models.length===1);
        if (!local && !isolated && !primary && !approved.has(route.id) && route.id !== preferred?.id && !matchesConfiguredModel(route, configured)) return false;
        if (['codex','antigravity','claude-cli'].includes(provider.kind) && !isolated) return false;
        if (mission && !isolated && !(route.effectiveCapabilities ?? route.capabilities).includes('tools')) return false;
        return true;
    });
    const availability = new RouteRouter(catalog).availability(user, {
        purpose: mission ? 'primary' : 'chat', accessUse: mission ? 'orchestration' : 'interactive',
        isolatedChat: !mission, isolatedMission: mission, accessAccountRotation: true, ownCodexOnly: true,
        nativeAllowed: catalog.config.targets.some(t => t.id === project.targetId && t.kind === 'local'),
        imageAttachments: requirements.imageAttachments, minimumQualityTier: routing.minimumQualityTier,
        minimumContextTokens: promptTokens, reservePercent:policy.saveQuota ? policy.reservePercent : undefined
    }, candidates);
    const history = recentRouteHistory(catalog.store, user.id, project.id, workload, mission, at);
    const expected = new Map(catalog.config.providers.map(p => [p.id, p.activation?.expectedModel]));
    const ranked = candidates.flatMap((route, i) => {
        const status = availability[i];
        if (!['available', 'busy', 'unknown'].includes(status.status)) return [];
        const window = route.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
        const capacity = promptTokenBudget(window, Math.min(CHAT_OUTPUT_LIMIT, reservedResponseTokens(window, route.maxOutputTokens)));
        if (promptTokens > capacity) return [];
        const provider = providers.get(route.providerId)!;
        const local = localInferenceSource(provider);
        const quota = local ? {room:1, remaining:undefined} : quotaRoom(accounts.get(route.accountId)!, route, provider, policy, at);
        if (!quota) return [];
        const resident = expected.get(provider.id) === route.model && engineReady(provider.id);
        const previous = requirements.previousRouteId === route.id;
        const {score, skill} = scoreRoute(route, status, workload, {
            tier: profiles[route.id]?.tier, tools: mission || !!requirements.includeTools,
            resident, configured: matchesConfiguredModel(route, configured), previous,
            promptTokens, capacity, quota: policy.saveQuota ? quota.room : 1, history: history.get(route.id), at
        });
        return [{route, score, skill, local, remaining:quota.remaining, resident, previous,
            busy:status.status === 'busy', known:status.status === 'available'}];
    });
    const localSkill = ranked.reduce((best, item) => item.local ? Math.max(best, item.skill) : best, 0);
    // With savings on, keep equally capable local work ahead of cloud even
    // while busy. Admission can reconsider after the user's queue grace period.
    const priority = (item: typeof ranked[number]) => {
        if (item.route.id === preferred?.id) return 0;
        if (item.local) return 1;
        const conserve = workload === 'quick' || workload === 'general' || item.skill <= localSkill ||
            (item.remaining ?? 0) < (workload === 'deep' ? 20 : 40);
        return policy.preference === 'prefer-local' || policy.saveQuota && conserve ? 2 : 1;
    };
    ranked.sort((a,b) => priority(a) - priority(b) || Number(a.busy) - Number(b.busy) ||
        b.score - a.score || Number(b.known) - Number(a.known) || a.route.model.localeCompare(b.route.model) ||
        a.route.id.localeCompare(b.route.id));
    const best = ranked[0];
    if (!best) return;
    const reason = [labels[workload], best.route.id === preferred?.id ? 'modello scelto' :
        best.local ? (policy.saveQuota ? 'locale per preservare la quota cloud' : 'inferenza locale') : 'alternativa cloud autorizzata',
        best.previous ? 'continuità della chat' : best.resident ? 'modello già caricato' : undefined,
        requirements.imageAttachments ? 'supporto immagini' : undefined, best.busy ? 'in coda' : undefined
    ].filter(Boolean).join(' · ');
    return {
        route:best.route, score:Math.round(best.score), reason,
        fallbackRouteIds: policy.switchModel ? ranked.slice(1,33).map(entry => entry.route.id) : []
    };
}
