import type { Bootstrap, ModelRoute } from '../src/contracts.ts';
import { modelIdentity, modelPresentation } from '../src/model-identity.ts';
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
}

export function modelChoices(data: Bootstrap, routes: ModelRoute[], compatible: (route: ModelRoute) => boolean, preferredId?: string, personalInteractive = false): ModelChoice[] {
    const byModel = new Map<string, ModelRoute[]>();
    const providers = new Map(data.providers.map(p => [p.id,p]));
    const accounts = new Map(data.accounts.map(a => [a.id,a]));
    const reports = new Map(data.routeAvailability?.map(a => [a.routeId,a]));
    if (personalInteractive) for (const report of data.interactiveRouteAvailability ?? []) {
        const route = routes.find(item => item.id === report.routeId);
        if (route && compatible(route) && accounts.get(route.accountId)?.accessPolicy?.permissions.rotate === false) reports.set(route.id, report);
    }
    for (const route of routes) {
        const provider = providers.get(route.providerId), account = accounts.get(route.accountId);
        if (!route.enabled || route.archived || route.discoveryStatus === 'missing' || !account || account.providerId !== route.providerId || !provider?.enabled) continue;
        const key = modelIdentity(route,provider) + (account.accessPolicy?.permissions.rotate === false ? ':account:' + account.id : '');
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
            const signal = routeQuotaSignal(account,route);
            if (signal.blocked || report?.status === 'cooldown') continue;
            if (signal.source === 'observed' && signal.remaining !== undefined && signal.remaining > 0) observedAvailable++;
            else if (signal.source === 'manual' && signal.remaining !== undefined && signal.remaining > 0) manualAvailable++;
            else unreported++;
        }
        const keywords = members.flatMap(r => [r.model,r.label,providers.get(r.providerId)?.label ?? '',...r.nodeIds]).concat(tags).join(' ').toLocaleLowerCase();
        return {key,model,label,tier,tags,ids:members.map(r => r.id),keywords,eligibleAccounts:counted.size,observedAvailable,manualAvailable,unreported,queue,
            busy:enabled.length > 0 && enabled.every(r => reports.get(r.id)?.status === 'busy'),compatible:allowed.length>0};
    }).sort((a,b) => b.tier - a.tier || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}
