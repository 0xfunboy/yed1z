import type { Bootstrap, ModelRoute } from '../src/contracts.ts';
import { providerModelIdentity, modelPresentation } from '../src/model-identity.ts';
import { routeQuotaSignal } from '../src/account-routing-policy.ts';

export interface ModelChoice {
    key: string;
    model: ModelRoute;
    label: string;
    tier: number;
    tags: string[];
    ids: string[];
    keywords: string;
    eligibleAccounts: number;
    observedAvailable: number;
    manualAvailable: number;
    unreported: number;
    busy: boolean;
    queue: number;
    compatible: boolean;
    archivedCatalogueEntry?: boolean;
}

export interface PickerModelChoice extends ModelChoice {
    /** Presentation alternatives only. Personal entries bind a concrete account
     * when chosen; joining rows does not create a routing pool. */
    accessChoices: ModelChoice[];
}

export function pickerModelChoices(data: Bootstrap, routes: ModelRoute[], compatible: (route: ModelRoute) => boolean, preferredId?: string, archivedPersonal: ModelRoute[] = []): PickerModelChoice[] {
    const providers = new Map(data.providers.map(provider => [provider.id, provider]));
    const grouped = new Map<string, ModelChoice[]>();
    const choices = modelChoices(data, routes, compatible, preferredId, true);
    for (const model of archivedPersonal) {
        const provider = providers.get(model.providerId);
        if (!provider) continue;
        const presentation = modelPresentation(model, provider);
        choices.push({ ...presentation, model, key: model.id, ids: [model.id], keywords: [model.model, provider.label, ...presentation.tags].join(' ').toLowerCase(),
            eligibleAccounts: 0, observedAvailable: 0, manualAvailable: 0, unreported: 0, busy: false, queue: 0, compatible: compatible(model), archivedCatalogueEntry: true });
    }
    for (const choice of choices) {
        const key = providerModelIdentity(choice.model, providers.get(choice.model.providerId)!, data.resourceGroups);
        const members = grouped.get(key) ?? []; members.push(choice); grouped.set(key, members);
    }
    return [...grouped].map(([key, members]) => {
        const available = members.filter(choice => choice.compatible && choice.eligibleAccounts > 0);
        const pool = available.length ? available : members;
        const selected = pool.find(choice => preferredId && choice.ids.includes(preferredId)) ?? pool[0]!;
        return { ...selected, key, label: modelPresentation(selected.model, providers.get(selected.model.providerId)!).label,
            ids: members.flatMap(choice => choice.ids), keywords: members.map(choice => choice.keywords).join(' '),
            compatible: members.some(choice => choice.compatible), eligibleAccounts: members.reduce((sum, choice) => sum + choice.eligibleAccounts, 0),
            observedAvailable: members.reduce((sum, choice) => sum + choice.observedAvailable, 0),
            manualAvailable: members.reduce((sum, choice) => sum + choice.manualAvailable, 0),
            unreported: members.reduce((sum, choice) => sum + choice.unreported, 0),
            busy: available.length > 0 && available.every(choice => choice.busy), queue: Math.max(0, ...available.map(choice => choice.queue)),
            accessChoices: members };
    }).sort((a, b) => b.tier - a.tier || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}

export function modelChoices(data: Bootstrap, routes: ModelRoute[], compatible: (route: ModelRoute) => boolean, preferredId?: string, personalInteractive = false): ModelChoice[] {
    const byModel = new Map<string, ModelRoute[]>();
    const providers = new Map(data.providers.map(p => [p.id,p]));
    const accounts = new Map(data.accounts.map(a => [a.id,a]));
    const reports = new Map(data.routeAvailability?.map(a => [a.routeId,a]));
    const fixedAccount = (accountId: string) => {
        const account = accounts.get(accountId);
        return account?.accessPolicy?.permissions.rotate === false || personalInteractive && account?.teamSubscription === true;
    };
    if (personalInteractive) for (const report of data.interactiveRouteAvailability ?? []) {
        const route = routes.find(item => item.id === report.routeId);
        if (route && compatible(route) && fixedAccount(route.accountId)) reports.set(route.id, report);
    }
    for (const route of routes) {
        const provider = providers.get(route.providerId), account = accounts.get(route.accountId);
        if (!route.enabled || route.archived || route.discoveryStatus === 'missing' || !account || account.providerId !== route.providerId || !provider?.enabled) continue;
        const key = providerModelIdentity(route, provider, data.resourceGroups) + (fixedAccount(account.id) ? ':account:' + account.id : '');
        const members = byModel.get(key) ?? [];
        members.push(route); byModel.set(key,members);
    }
    return Array.from(byModel, ([key,members]) => {
        const allowed = members.filter(compatible);
        const enabled = allowed.filter(route => {
            const availability = reports.get(route.id)?.status, account = accounts.get(route.accountId)!;
            return !account.accessIssue && account.accessPolicy?.permissions.interactive !== false && account.status !== 'error' && availability !== 'disabled' && availability !== 'unavailable';
        });
        const pool = enabled.length ? enabled : allowed.length ? allowed : members;
        const model = pool.find(r => r.id === preferredId) ?? pool[0]!;
        const {label: modelLabel,tier,tags} = modelPresentation(model,providers.get(model.providerId)!);
        const personal = accounts.get(model.accountId)?.accessPolicy?.permissions.rotate === false;
        const label = personal ? modelLabel + ' · ' + accounts.get(model.accountId)!.label : modelLabel;
        const counted = new Set<string>();
        let observedAvailable = 0, manualAvailable = 0, unreported = 0, queue = 0;
        for (const route of enabled) {
            const account = accounts.get(route.accountId)!;
            if (counted.has(account.id)) continue;
            counted.add(account.id);
            const report = reports.get(route.id);
            queue = Math.max(queue, report?.queueCount ?? 0);
            const signal = routeQuotaSignal(account, route, Date.now(), { provider: providers.get(route.providerId) });
            if (signal.blocked || report?.status === 'cooldown') continue;
            if (signal.source === 'observed' && signal.remaining !== undefined && signal.remaining > 0) observedAvailable++;
            else if (signal.source === 'manual' && signal.remaining !== undefined && signal.remaining > 0) manualAvailable++;
            else unreported++;
        }
        // The picker indexes physical hosts via routeTerms. Node reservations
        // can also cover machines where this model never runs.
        const keywords = members.flatMap(r => [r.model,r.label,providers.get(r.providerId)?.label ?? '',...r.searchAliases ?? []]).concat(tags).join(' ').toLocaleLowerCase();
        return {key,model,label,tier,tags,ids:members.map(r => r.id),keywords,eligibleAccounts:counted.size,observedAvailable,manualAvailable,unreported,queue,
            busy:enabled.length > 0 && enabled.every(r => reports.get(r.id)?.status === 'busy'),compatible:allowed.length>0};
    }).sort((a,b) => b.tier - a.tier || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}
