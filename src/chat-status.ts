import type { Catalog } from './catalog.ts';
import { readablePersonalChatIds } from './chat-archive.ts';
import { inferenceOrigin } from './shared/model-identity.ts';
import type { ChatQuotaStatus, ChatStatus, ChatStatusAccount, ChatStatusModel } from './chat-status-types.ts';
import { quotaBucketIds } from './subscription-usage.ts';
import { routeResources } from './config.ts';
import type { Account, ModelRoute, Provider, User } from './contracts.ts';
import type { DashboardUsage } from './dashboard-usage.ts';

function statusAccount(catalog:Catalog, account:Account, provider:Provider, at:number):ChatStatusAccount {
    const reading = catalog.usageForStatus(account,provider,at);
    const q=reading.quota;
    const age = at - Date.parse(q?.observedAt ?? '');
    const available:NonNullable<ChatStatusAccount['available']>={};
    if(q && age>=0 && age<=300_000 && (q.remainingTokens!==undefined || q.remainingRequests!==undefined || q.remainingProjectTokens!==undefined)) {
        for(const counter of catalog.credits.inspect(account,q)) {
            const reported=q[counter.dimension];
            if (reported!==undefined && Date.parse(counter.observedAt)===Date.parse(q.observedAt) && counter.available<reported)
                available[counter.dimension]=counter.available;
        }
    }
    return {
        id:account.id, label:account.label, providerId:provider.id, providerLabel:provider.label, kind:provider.kind,
        tag:provider.tag, local:inferenceOrigin(provider)==='local',
        enabled:provider.enabled, status:account.status, sessionExpiresAt:account.sessionExpiresAt,
        ...reading, ...(Object.keys(available).length && {available}), quotaFresh:age>=0 && age<=300_000,
    };
}

function statusModel(route:ModelRoute, account:ChatStatusAccount) {
    return {
        id:route.id, label:route.label, model:route.model, providerId:route.providerId, accountId:account.id,
        enabled:account.enabled && route.enabled && route.discoveryStatus!=='missing',
        quotaBucketIds:quotaBucketIds(account,route.model),
    };
}

/** Frequent composer refreshes need neither chat history nor model capabilities.
 * Bind to the exact authorized route, never to a same-named model on another account. */
export function chatQuotaStatus(catalog:Catalog, user:User, routeId:string):ChatQuotaStatus {
    const at = Date.now();
    const result:ChatQuotaStatus = {observedAt:new Date(at).toISOString(),accounts:[],models:[]};
    const route = catalog.store.get<ModelRoute>('model',routeId);
    if (!route || route.archived || !route.enabled || route.discoveryStatus==='missing') return result;
    const provider = catalog.store.get<Provider>('provider',route.providerId);
    if (!provider?.enabled || inferenceOrigin(provider)==='local' || !catalog.teamCanAccess(user,provider)) return result;
    const [visible] = catalog.accounts(user,false,route.accountId);
    if (!visible || visible.providerId!==provider.id || visible.accessIssue ||
        (visible.status!=='ready' && visible.status!=='cooldown')) return result;
    const account = statusAccount(catalog,visible,provider,at);
    result.accounts.push(account);
    for (const model of catalog.store.all<ModelRoute>('model')) {
        if (model.accountId!==account.id || model.providerId!==provider.id || model.archived ||
            !model.enabled || model.discoveryStatus==='missing') continue;
        result.models.push(statusModel(model,account));
    }
    return result;
}

/** Synchronous, read-only snapshot. No account refresh, model admission, CLI
 * invocation, hardware probe or implicit retry of a disconnected profile. */
export function chatStatus(catalog:Catalog, usage:DashboardUsage, user:User,
    engineStatus:(providerId:string)=>'ready'|'unknown'|'standby'): ChatStatus {
    const at = Date.now(), observedAt = new Date(at).toISOString();
    const recentSince = new Date(at - 60 * 60_000).toISOString();
    const visible = catalog.statusSelection(user);
    const providers = new Map(catalog.store.all<Provider>('provider').map(provider=>[provider.id,provider]));
    const authorized = new Map<string,ChatStatusAccount>();
    for (const account of visible.accounts) {
        const provider = providers.get(account.providerId);
        if (!provider || !catalog.teamCanAccess(user,provider)) continue;
        authorized.set(account.id,statusAccount(catalog,account,provider,at));
    }

    const recent:Map<string,NonNullable<ChatStatusModel['recent']>> = usage.recentByRoute(user.id,recentSince,observedAt);
    const personal = usage.recentByChat(user.id,recentSince,observedAt);
    const chats = catalog.chatActivity.personalChats(user.id);
    for (const {conversationId} of personal) chats.add(conversationId);
    const readable = readablePersonalChatIds(catalog.store,user,chats);
    for (const {routeId,conversationId,calls} of personal) {
        const stats = recent.get(routeId);
        if (stats && readable.has(conversationId)) (stats.mineByChat ??= []).push({conversationId,calls});
    }
    const loads = new Map(catalog.loadMonitor.snapshot(catalog.config.providers).map(load=>[load.providerId,load]));
    const models:ChatStatusModel[] = [];
    const peers = new Map<string,Set<string>>();
    for (const route of visible.models) {
        const account = authorized.get(route.accountId);
        if (!account || route.providerId!==account.providerId || route.archived) continue;
        const provider = providers.get(account.providerId)!;
        const groups = routeResources(route,catalog.config,provider);
        const load = loads.get(provider.id);
        const model:ChatStatusModel = {
            ...statusModel(route,account),
            resourceGroupIds:groups, recent:recent.get(route.id),
            activity:catalog.chatActivity.summary(user.id,new Set([route.id]),readable),
        };
        if (account.local) {
            for (const group of groups) {
                if (!peers.has(group)) peers.set(group,new Set());
                peers.get(group)!.add(route.id);
            }
            if (load) {
                // A shared inference server can report a resident model outside this user's catalog.
                const residentModel = visible.models.some(m=>!m.archived && authorized.has(m.accountId) && m.model===load.residentModel)
                    ? load.residentModel : undefined;
                model.load = {...load,residentModel};
            }
            if (catalog.config.providers.some(item=>item.id===provider.id && item.activation))
                model.ready = engineStatus(provider.id);
        }
        models.push(model);
    }
    for (const model of models) {
        if (!authorized.get(model.accountId)!.local) continue;
        const related = new Set(model.resourceGroupIds.flatMap(group=>[...peers.get(group)!]));
        related.delete(model.id);
        if (related.size) model.sharedActivity = catalog.chatActivity.summary(user.id,related,readable);
    }
    return {observedAt,recentSince,accounts:[...authorized.values()],models};
}
