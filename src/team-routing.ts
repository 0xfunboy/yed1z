import { CHAT_OUTPUT_LIMIT, DEFAULT_CONTEXT_WINDOW, reservedResponseTokens } from './shared/context-budget.ts';
import { adaptiveRoute, type SelectionRequirements } from './adaptive-routing.ts';
import type { Catalog } from './catalog.ts';
import type { ModelRoute, Project, Provider, RoutingPreferences, User } from './contracts.ts';
import { estimateTokens, promptTokenBudget } from './context.ts';
import { RouteRouter } from './routing.ts';
import { matchesConfiguredModel, teamModelProfiles, teamProvider, type TeamModelProfile, type TeamWorkload } from './shared/team-models.ts';

function preference(route: ModelRoute, provider: Provider, profile: TeamModelProfile | undefined, workload: TeamWorkload): number {
    const local = provider.tag === 'local' || provider.tag === 'cluster' || provider.kind === 'ollama';
    const hydrogen = /^gemini-4-hydrogen(?:-|$)/i.test(route.model);
    if (workload === 'frontend' && hydrogen) return 0;
    if (workload === 'deep' && profile?.tier === 'strong') return profile.provider === 'codex' ? 0 : 1;
    if (workload === 'coding' && profile?.tier === 'balanced') return profile.provider === 'codex' ? 0 : 1;
    if (workload === 'quick' && local) return 0;
    if (workload === 'quick' && /gemma/i.test(route.model)) return 1;
    if (workload === 'quick' && profile?.tier === 'light') return 2;
    if (local) return 3;
    if (profile?.tier === 'balanced') return 4;
    if (profile?.tier === 'light') return 5;
    return 6;
}

/** Match intent before dispatch. The existing router remains responsible for
 * the account, quota reservation, atomic leases and any later admission race. */
export function chooseTeamRoute(catalog: Catalog, user: User, project: Project, models: ModelRoute[], text: string,
    workload: TeamWorkload, mission: boolean, routing: RoutingPreferences, engineReady: (providerId: string) => boolean,
    requirements: SelectionRequirements = {}):
    { route: ModelRoute; fallbackRouteIds: string[]; policy?: 'conversation-default'; reason?: string; score?: number } | undefined {
    if (routing.intelligent) return adaptiveRoute(catalog, user, project, models, text, workload, mission, routing, engineReady, requirements);
    const accounts = catalog.accounts(user);
    const providers = catalog.store.all<Provider>('provider');
    const profiles = teamModelProfiles(models, providers);
    const planner = mission ? catalog.config.defaultMissionPlanner : undefined;
    const chatDefault = mission ? undefined : catalog.config.defaultConversationModel;
    const approved = new Set(routing.fallbackRouteIds);
    const promptTokens = estimateTokens(text) + 1500;
    const isDefault = (route: ModelRoute) => matchesConfiguredModel(route, chatDefault);
    const chatEligible = (route: ModelRoute) => {
        const window = route.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
        return (isDefault(route) || approved.has(route.id)) &&
            promptTokens <= promptTokenBudget(window, Math.min(CHAT_OUTPUT_LIMIT, reservedResponseTokens(window, route.maxOutputTokens)));
    };
    const candidates = chatDefault ? models.filter(chatEligible) : models;
    const expectedModels = new Map(catalog.config.providers.map(provider => [provider.id, provider.activation?.expectedModel]));
    const availability = new Map(new RouteRouter(catalog).availability(user, {
        purpose: mission ? 'primary' : 'chat', accessUse: mission ? 'orchestration' : 'interactive',
        isolatedChat: !mission, isolatedMission: mission,
        accessAccountRotation: true, ownCodexOnly: true,
        nativeAllowed: catalog.config.targets.some(target => target.id === project.targetId && target.kind === 'local'),
        minimumQualityTier: routing.minimumQualityTier, minimumContextTokens: promptTokens
    }).map(entry => [entry.routeId, entry.status]));
    const curated = candidates.flatMap(route => {
        const provider = providers.find(p => p.id === route.providerId);
        const account = accounts.find(a => a.id === route.accountId);
        const profile = profiles[route.id];
        const status = availability.get(route.id);
        if (!provider || !account || !status || !['available', 'busy', 'unknown'].includes(status)) return [];
        if(mission && !catalog.isolatedMissionAllowed(user,provider,account) && !(route.effectiveCapabilities ?? route.capabilities).includes('tools')) return [];
        if (teamProvider(provider, route.model) && !profile) return [];
        // Personal subscriptions stay with their authenticated owner. No new
        // delegated Codex access is inferred from a team or project membership.
        if (provider.kind === 'codex' && (account.ownerId !== user.id || account.status !== 'ready')) return [];
        if (provider.kind === 'antigravity') return [];
        // A provider can publish several models. The readiness check observes
        // the exact ID configured for its lifecycle, even on a shared endpoint.
        const resident = expectedModels.get(provider.id) === route.model && engineReady(provider.id);
        const preferred = matchesConfiguredModel(route, planner);
        const baseRank = preference(route, provider, profile, workload);
        const specialist = status !== 'busy' && (workload === 'frontend' && baseRank === 0 ||
            workload === 'coding' && profile?.tier === 'balanced' || workload === 'deep' && profile?.tier === 'strong');
        const rank = preferred || chatDefault && specialist ? -2 : chatDefault && isDefault(route) ? -1 : baseRank;
        return [{ route, rank, busy: status === 'busy', resident }];
    });
    const selected = curated.sort((a, b) => a.rank - b.rank ||
        Number(a.busy) - Number(b.busy) || Number(b.resident) - Number(a.resident) ||
        a.route.model.localeCompare(b.route.model) || a.route.id.localeCompare(b.route.id))[0]?.route;
    if (!selected) return;
    const admitted = new Set(curated.map(candidate => candidate.route.id));
    const defaultAlternative = chatDefault && !isDefault(selected) ? curated.find(candidate => isDefault(candidate.route))?.route.id : undefined;
    const alternatives = defaultAlternative ? [defaultAlternative, ...routing.fallbackRouteIds] : routing.fallbackRouteIds;
    return {
        route: selected,
        fallbackRouteIds: [...new Set(alternatives.filter(id => id !== selected.id && (!chatDefault || admitted.has(id))))],
        ...(chatDefault ? { policy: 'conversation-default' as const } : {})
    };
}
