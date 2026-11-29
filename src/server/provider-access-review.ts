import type { Account, ModelRoute, Provider, User } from '../contracts.ts';
import { routeResources } from '../config.ts';
import { ConnectionHealth } from '../connection-health.ts';
import { accessPolicyDenial } from '../provider-access.ts';
import { routeQuotaSignal } from '../account-routing-policy.ts';
import { AppError, assert, hash, id, now, str } from '../util.ts';
import type { ConnectionRoutesContext } from './routes/connections.ts';

/** An explicit repair probe is a single account-scoped exception to quarantine,
 * not an inference route and never a grant to rotate or share that identity. */
export async function reviewProviderAccess(context: ConnectionRoutesContext, user: User, accountId: string, input: Record<string,unknown>, signal: AbortSignal) {
    assert(['operator','admin'].includes(user.role),403,'FORBIDDEN','La revisione richiede il titolare operatore.');
    assert(Object.keys(input).every(key=>['expectedIssueObservedAt','note','routeId'].includes(key)),400,'INVALID','Campo di revisione non consentito.');
    const expected=str(input.expectedIssueObservedAt,'Versione della sospensione',64);
    const note=str(input.note,'Evidenza del ripristino',2000).trim();
    assert(note.length>=20,400,'ACCESS_REVIEW_NOTE','Descrivi la verifica effettuata con il provider, almeno 20 caratteri.');
    const routeId=str(input.routeId,'Modello');
    const store=context.store, catalog=context.catalog;
    const initial=store.own<Account>(user,'account',accountId);
    assert(initial.accessIssue?.observedAt===expected,409,'ACCESS_REVIEW_CHANGED','Lo stato di accesso è cambiato. Rileggi la connessione prima di riprovare.');
    const provider=store.require<Provider>('provider',initial.providerId);
    assert(!['codex','antigravity'].includes(provider.kind),409,'ACCESS_REVIEW_UNSUPPORTED','La discovery nativa non certifica il ripristino dell’inferenza. Verifica lo stesso profilo nella CLI ufficiale e segui la procedura operativa; il coordinator mantiene la quarantena.');
    const findRoute=()=>catalog.models(user).find(route=>route.id===routeId && route.accountId===accountId && route.enabled && !route.archived && route.discoveryStatus!=='missing');
    const route=findRoute();assert(route && provider.enabled,409,'DISABLED','Scegli un modello disponibile di questo account.');
    const fingerprint=()=>{
        const currentProvider=store.require<Provider>('provider',initial.providerId), currentRoute=store.require<ModelRoute>('model',routeId);
        return hash(JSON.stringify([currentProvider,currentRoute,store.secret(accountId)]));
    };
    const contract=fingerprint();
    const check=()=>{
        signal.throwIfAborted();
        const actor=context.authenticate();
        assert(actor.id===user.id && ['operator','admin'].includes(actor.role),403,'FORBIDDEN','La revisione non è più autorizzata.');
        const account=store.own<Account>(actor,'account',accountId);
        assert(account.accessIssue?.observedAt===expected && fingerprint()===contract && findRoute(),409,'ACCESS_REVIEW_CHANGED','Accesso o configurazione cambiati durante la revisione.');
        const denied=accessPolicyDenial(provider,account,actor.id,'probe',false);
        assert(!denied,403,'PROVIDER_ACCESS_POLICY',denied??'Revisione non consentita.');
        return account;
    };
    check();
    const quota=catalog.effectiveQuota(initial);
    assert(!(quota?.cooldownUntil && Date.parse(quota.cooldownUntil)>Date.now()) && !routeQuotaSignal({...initial,quota},route).blocked,429,'QUOTA','Attendi il ripristino della quota prima della prova mirata. La revisione non aggira i limiti del provider.');
    const groups=routeResources({...route,nodeIds:[...new Set([...route.nodeIds,...provider.nodeIds])],resourceGroupIds:[...new Set([...route.resourceGroupIds,...provider.resourceGroupIds])]},context.config);
    assert(!groups.length && !context.config.providers.find(item=>item.id===provider.id)?.activation,409,'ACCESS_REVIEW_UNSUPPORTED','Questa connessione usa risorse o lifecycle del cluster. La revisione non può aggirare ammissione e sonde del nodo; usa la procedura operativa sul target.');
    const accountGroup='account:'+accountId;
    catalog.scheduler.ensureGroup({id:accountGroup,label:'Account · '+initial.label,nodeIds:[],capacity:Number.isSafeInteger(provider.maxConcurrent)&&provider.maxConcurrent!>=1&&provider.maxConcurrent!<=16?provider.maxConcurrent!:4},true);
    const reviewGroup='access-review:'+accountId;
    catalog.scheduler.ensureGroup({id:reviewGroup,label:'Revisione privata',nodeIds:[],capacity:1},true);
    const release=await catalog.scheduler.acquire([accountGroup,reviewGroup],signal,{maxWaitMs:8000,priority:'interactive',scope:{userId:user.id}});
    const reviewId=id('access_review'),startedAt=now();
    let credit:string|undefined,dispatched=false,uncertain=true,probe:string|undefined;
    const health=new ConnectionHealth(catalog);
    try {
        store.put('provider-access-review',{id:reviewId,ownerId:user.id,accountId,routeId,expectedIssueObservedAt:expected,note,startedAt,status:'verifying'});
        const account=check(),freshQuota=catalog.effectiveQuota(account);
        assert(!(freshQuota?.cooldownUntil && Date.parse(freshQuota.cooldownUntil)>Date.now()),429,'QUOTA','La quota è cambiata durante l’attesa.');
        credit=catalog.credits.reserve(account,freshQuota,user.id,routeId,256);
        const order=catalog.credits.send(credit,account,freshQuota,256);
        dispatched=true;probe=health.begin(route,user.id);
        const result=await context.complete({connection:catalog.connection(provider,account),secret:store.secret(accountId),model:{id:route.model,maxOutputTokens:32,temperature:0},
            messages:[{role:'user',content:'Reply with OK. This is one explicit account access verification. No tools or external actions are available.'}],
            signal,timeoutMs:30000,onText:()=>{check();}});
        check();
        assert(!!result.text.trim() && !result.toolCalls.length,502,'ACCESS_REVIEW_FAILED','La prova non ha confermato una risposta testuale valida senza strumenti.');
        store.transaction(()=>{
            const current=check();
            catalog.credits.settle(credit!,false,result.usage?result.usage.inputTokens+result.usage.outputTokens:undefined);
            if(result.quota)catalog.recordQuota(current,result.quota,order);
            const latest=store.require<Account>('account',accountId);
            delete latest.accessIssue;
            latest.status=Date.parse(latest.quota?.cooldownUntil??'')>Date.now()?'cooldown':'ready';
            store.put('account',latest);
            // Revalidate only chat. Historical tool checks from before quarantine
            // cannot be silently promoted by this single text response.
            health.finishInTransaction(route,probe!,{identity:{state:'verified',detail:'Accesso confermato dalla prova esplicita sullo stesso account',source:'generation'},chat:{state:'verified',detail:'Chat verificata dopo revisione dell’accesso',source:'generation'},tools:{state:'unknown',detail:'Da verificare separatamente dopo il ripristino',source:'generation'}},user.id);
            store.put('provider-access-review',{id:reviewId,ownerId:user.id,accountId,routeId,expectedIssueObservedAt:expected,note,startedAt,endedAt:now(),status:'verified',inputTokens:result.usage?.inputTokens,outputTokens:result.usage?.outputTokens});
        });
        credit=undefined;
        context.changed(user);
        return {reviewId,account:catalog.accounts(user).find(account=>account.id===accountId)!,readiness:health.route(route)};
    } catch(error) {
        const access=catalog.accessFailure(accountId,error);
        const failure=error as {status?:number;quota?:import('../adapters/types.ts').QuotaObservation};
        uncertain=!Number.isInteger(failure?.status)||signal.aborted;
        if(!access && failure?.status===429)catalog.quota(store.require<Account>('account',accountId),{...failure.quota,state:'limited',source:failure.quota?.source??'provider-headers',observedAt:failure.quota?.observedAt??now()});
        const normalized=access??(error instanceof AppError?error:failure?.status===429
            ? new AppError(429,'QUOTA','Il provider richiede attesa prima della verifica; quarantena conservata.')
            : new AppError(502,'ACCESS_REVIEW_FAILED','La prova mirata non è riuscita; la quarantena e la configurazione sono conservate.'));
        store.put('provider-access-review',{id:reviewId,ownerId:user.id,accountId,routeId,expectedIssueObservedAt:expected,note,startedAt,endedAt:now(),status:'failed',code:normalized.code});
        throw normalized;
    } finally {
        if(credit){if(dispatched)catalog.credits.settle(credit,uncertain);else catalog.credits.cancel(credit);}
        if(probe)health.release(routeId,probe);
        release();
    }
}
