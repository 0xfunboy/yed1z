import type { Catalog } from './catalog.ts';
import type { Account, Conversation, ModelRoute, Project, Provider, User } from './contracts.ts';
import { modelIdentity, providerModelIdentity } from './model-identity.ts';
import { routeQuotaSignal } from './account-routing-policy.ts';
import { assert } from './util.ts';

export function accountsForModel(catalog: Catalog, anchor: ModelRoute, visible: Iterable<ModelRoute>, scope: 'provider' | 'api-model' = 'provider'): ModelRoute[] {
    const providers = new Map(catalog.store.all<Provider>('provider').map(provider => [provider.id, provider]));
    const identity = (route: ModelRoute) => {
        const provider = providers.get(route.providerId);
        if (!provider) return;
        return scope === 'api-model' ? modelIdentity(route, provider) : providerModelIdentity(route, provider, catalog.config.resourceGroups);
    };
    const key = identity(anchor);
    return key ? Array.from(visible).filter(route => identity(route) === key) : [];
}

/** Only persisted project/conversation preferences may refer to another user's
 * old representative. Never translate caller-supplied private route IDs. */
export function personalModelId(catalog: Catalog, routeId: string, visible: ModelRoute[]): string {
    const usable = (model: ModelRoute) => model.enabled && !model.archived && model.discoveryStatus !== 'missing';
    if (visible.some(model => model.id === routeId && usable(model))) return routeId;
    const anchor = catalog.store.get<ModelRoute>('model', routeId);
    return (anchor && accountsForModel(catalog, anchor, visible).find(usable)?.id) ?? routeId;
}

export function personalConversationModel(catalog: Catalog, conversation: Conversation, models: ModelRoute[]): Conversation {
    if (catalog.retiredRoute(conversation.routeId))
        return {...conversation, routeId: undefined, accountSelection: undefined, intentRouting: true};
    if (conversation.accountSelection !== 'same-model' || !conversation.routeId) return conversation;
    return {...conversation, routeId:personalModelId(catalog, conversation.routeId, models)};
}

export function personalProjectModels(catalog: Catalog, user: User, project: Project, visible?: ModelRoute[], selection = project.routing): Project {
    visible ??= catalog.models(user);
    if (Object.values(project.routes).some(id => catalog.retiredRoute(id)) || selection?.fallbackRouteIds.some(id => catalog.retiredRoute(id))) {
        const primaryRetired = catalog.retiredRoute(project.routes.primary);
        const routes = Object.fromEntries(Object.entries(project.routes).filter(([, id]) => !catalog.retiredRoute(id)));
        const fallbackRouteIds = selection?.fallbackRouteIds.filter(id => !catalog.retiredRoute(id)) ?? [];
        const routing = primaryRetired ? { ...selection, strategy: 'auto' as const, intentRouting: true, accountSelection: undefined, fallbackRouteIds }
            : selection && { ...selection, fallbackRouteIds };
        project = {...project, routes, routing};
        selection = routing;
    }
    if (project.taskModelPool) {
        const pool: NonNullable<Project['taskModelPool']> = {};
        const allowed = new Set(visible.map(route => route.id));
        for (const role of ['coder','researcher'] as const) {
            if (project.taskModelPool[role]) pool[role] = [...new Set(project.taskModelPool[role]!.map(id => personalModelId(catalog,id,visible!)).filter(id => allowed.has(id)))];
        }
        project = {...project,taskModelPool:pool};
    }
    if (selection && selection.accountSelection !== 'same-model' && (selection.strategy === 'pinned' || selection.fallbackRouteIds.length)) return project;
    const routes = {...project.routes};
    for (const role of ['primary','coder','reviewer','researcher'] as const) {
        const routeId = routes[role];
        if (routeId) routes[role] = personalModelId(catalog, routeId, visible);
    }
    return {...project, routes};
}

export function validateModelSelection(catalog: Catalog, user: User, routeId: string, selection: unknown, chatPreference = false): void {
    assert(selection === undefined || selection === 'same-model' || selection === 'pinned', 400, 'ROUTING', 'Selezione account non valida.');
    if (selection === 'same-model') {
        assert(catalog.models(user).some(model => model.id === routeId), 404, 'NOT_FOUND', 'Modello non disponibile.');
    } else {
        if (chatPreference && ['admin', 'operator'].includes(user.role)) {
            const route = catalog.models(user).find(model => model.id === routeId);
            if (route && catalog.chatQuotaLimited(route, catalog.store.require<Provider>('provider', route.providerId),
                catalog.store.require<Account>('account', route.accountId))) return;
        }
        catalog.resolve(user, routeId);
    }
}

export function spendableQuota(quota: ReturnType<typeof routeQuotaSignal>, credit?: import('./quota-credit.ts').CreditCounter[]): number | undefined {
    if (quota.source !== 'observed' || !credit?.length) return quota.remaining;
    const counters = credit.filter(c => quota.unit === 'requests' ? c.dimension === 'remainingRequests'
        : quota.unit === 'tokens' && c.dimension !== 'remainingRequests');
    return counters.length ? Math.min(...counters.map(c => c.available)) : quota.remaining;
}

export function rankModelAccounts<T extends {account: Account; route: ModelRoute;credit?: import('./quota-credit.ts').CreditCounter[]}>(choices: T[], availabilityRank: (choice: T) => number): T[] {
    const at = Date.now();
    const rows = choices.map(choice => {
        const quota = routeQuotaSignal(choice.account, choice.route, at);
        quota.remaining = spendableQuota(quota,choice.credit);
        return {choice, rank: availabilityRank(choice), quota,
            sourceRank: quota.source === 'observed' ? 0 : quota.source === 'manual' ? 1 : 2,
            priority: choice.route.accountRouting?.priority ?? 50};
    });
    // Incomparable quota units get a stable slot based on configured priority.
    rows.sort((a,b) => a.rank - b.rank || a.sourceRank - b.sourceRank || b.priority - a.priority);
    const groups = new Map<string, number[]>();
    rows.forEach((row, i) => {
        if (row.quota.remaining === undefined) return;
        const key = JSON.stringify([row.rank,row.sourceRank,row.quota.unit]);
        const indices = groups.get(key) ?? [];
        indices.push(i);
        groups.set(key, indices);
    });
    const ranked = rows.map(row => row.choice);
    for (const slots of groups.values()) {
        const ordered = slots.map(i => rows[i]).sort((a,b) => b.quota.remaining! - a.quota.remaining! || b.priority - a.priority);
        slots.forEach((index,i) => { ranked[index] = ordered[i].choice; });
    }
    return ranked;
}
