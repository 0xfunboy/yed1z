import type { Catalog } from './catalog.ts';
import { readablePersonalChatIds } from './chat-archive.ts';
import { inferenceOrigin } from './shared/model-identity.ts';
import type { ChatStatus, ChatStatusAccount, ChatStatusModel } from './chat-status-types.ts';
import { routeResources } from './config.ts';
import type { Provider, User } from './contracts.ts';
import type { DashboardUsage } from './dashboard-usage.ts';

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
        const reading = catalog.usageForStatus(account,provider,at);
        const age = at - Date.parse(reading.quota?.observedAt ?? '');
        authorized.set(account.id,{
            id:account.id, label:account.label, providerId:provider.id, providerLabel:provider.label, kind:provider.kind,
            tag:provider.tag, local:inferenceOrigin(provider)==='local',
            enabled:provider.enabled, status:account.status, sessionExpiresAt:account.sessionExpiresAt,
            ...reading, quotaFresh:age>=0 && age<=300_000,
        });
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
            id:route.id, label:route.label, model:route.model, providerId:provider.id, accountId:account.id,
            enabled:account.enabled && route.enabled && route.discoveryStatus!=='missing',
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
