import type { Catalog } from './catalog.ts';
import type { Account, User } from './contracts.ts';
import type { QuotaObservation } from './adapters/types.ts';
import type { CreditResult } from './quota-credit.ts';
import { quotaReserveDenial, routeQuotaSignal } from './account-routing-policy.ts';
import { AppError, now } from './util.ts';
import { accessPolicyDenial, type ProviderAccessUse } from './provider-access.ts';
import { BridgeNotDispatched } from './adapters/vendor/providers/http.ts';

export type InvokeWithCredit = <T extends CreditResult>(tokens: number, dispatch: (onQuota: (value: QuotaObservation) => void) => Promise<T>) => Promise<T>;

/** One hardware lease can serve several inference rounds. Each dispatch consumes
 * its own credit, independently of the caller's release of the scheduler lease. */
export function reserveQuotaAttempt(catalog: Catalog, actorId: string, selected: Account, routeId: string, estimate: number, signal: AbortSignal,
    access: { use?: ProviderAccessUse; automaticSelection?: boolean; isolatedChat?: boolean; isolatedMission?: boolean } = {}) {
    const credits = catalog.credits;
    const id = credits.reserve(selected,selected.quota,actorId,routeId,estimate);
    let pending: string | undefined = id;
    let released = false;

    const invoke: InvokeWithCredit = async (tokens,dispatch) => {
        signal.throwIfAborted();
        if (released) throw new AppError(409,'CREDIT_STATE','La prenotazione della rotta è scaduta.');
        const actor = catalog.store.require<User>('user',actorId);
        if (actor.role === 'viewer') throw new AppError(403,'FORBIDDEN','Il profilo lettore non può inviare richieste.');
        const {account,route,provider,connection} = catalog.resolve(actor,routeId,{isolatedMission:access.isolatedMission});
        const denied = accessPolicyDenial(provider, account, actorId, access.use, access.automaticSelection,
            access.isolatedChat === true && catalog.teamSubscription(actor, provider, account),
            {includedUsageOnly:catalog.config.includedUsageOnly,isolatedMissionAllowed:access.isolatedMission===true && catalog.isolatedMissionAllowed(actor,provider,account)});
        if (denied) throw new AppError(403, 'PROVIDER_ACCESS_POLICY', denied);
        if (['codex', 'antigravity'].includes(provider.kind) && !['admin', 'operator'].includes(actor.role))
            throw new AppError(403, 'TRUSTED_EXECUTION', 'La CLI richiede ancora un operatore fidato al momento dell’invio.');
        const quota = catalog.effectiveQuota(account);
        if (route.archived || route.discoveryStatus === 'missing') throw new AppError(409,'DISABLED','Il modello non è più disponibile.');
        const allowCodexPlanOverage = access.use === 'interactive' && !access.automaticSelection && account.codexExtraCreditsEnabled === true;
        const availability = routeQuotaSignal({...account,quota},route,Date.now(),{allowCodexPlanOverage,provider});
        const reserve = quotaReserveDenial(availability, route, provider);
        if (reserve) throw new AppError(429,'QUOTA_RESERVE',reserve + ' Attendi il ripristino o scegli un modello disponibile.');
        if (availability.blocked)
            throw new AppError(429,'QUOTA','La quota è cambiata durante l’attesa.');
        pending ??= credits.reserve(account,quota,actorId,routeId,tokens);
        const attempt = pending;
        const order = credits.send(attempt,account,quota,tokens);
        pending = undefined;
        const record = (observation: QuotaObservation) => catalog.recordQuota(account,observation,order,attempt);
        let result;
        try {
            result = await dispatch(observation => catalog.store.transaction(() => record(observation)));
        } catch (error) {
            if (error instanceof BridgeNotDispatched && error.providerId === provider.id && error.origin === connection.admissionOrigin) {
                credits.cancelBeforeDispatch(attempt);
                throw new AppError(503, 'EXTERNAL_BUSY', error.message);
            }
            if ((error instanceof AppError || provider.kind === 'codex') && (error as {code?: string})?.code === 'QUOTA_RESERVE') {
                credits.cancelBeforeDispatch(attempt);
                throw error;
            }
            const accessError = catalog.accessFailure(account.id, error);
            const failure = error as {status?: number;quota?: QuotaObservation} | undefined;
            const observed = accessError ? undefined : failure?.status === 429
                ? {...failure.quota,codexIncludedPlanWindows:undefined,state:'limited' as const,source:failure.quota?.source ?? 'provider-headers',observedAt:failure.quota?.observedAt ?? now()}
                : failure?.quota;
            catalog.store.transaction(() => {
                credits.settle(attempt, !Number.isInteger(failure?.status) || signal.aborted);
                if (observed) record(observed);
            });
            throw accessError ?? error;
        }
        catalog.store.transaction(() => {
            const usage = result.usage;
            credits.settle(attempt,false,usage ? usage.inputTokens + usage.outputTokens : result.inputTokens);
            if (result.quota) record(result.quota);
            catalog.succeeded(account);
        });
        return result;
    };
    return {
        id,invoke,
        release() {
            released = true;
            if (pending) credits.cancel(pending);
        },
    };
}
