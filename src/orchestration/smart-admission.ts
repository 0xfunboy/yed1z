import { localInferenceSource } from '../inference-sources.ts';
import { isAdmissionContention } from '../shared/chat-resume.ts';
import type { AgentTask, ModelRoute, Provider, Run } from '../contracts.ts';
import type { Catalog } from '../catalog.ts';
import type { RouteRouter, RoutingRequest, RouteReservation } from '../routing.ts';
import { AppError } from '../util.ts';
import { settleStep, taskStep } from './task-timeline.ts';

/** No inference call, credit, or GPU lease is held across admission attempts.
 * Give local hardware a head start, then open the full approved pool. */
export async function smartAdmission(catalog:Catalog,router:RouteRouter,run:Run,task:AgentTask,request:RoutingRequest,canTransfer?:()=>boolean):Promise<RouteReservation> {
    const policy=run.routing?.intelligent;
    // Recheck the source even on direct routing paths (e.g. the first
    // reservation after a resume), and again after the queue grants a lease.
    // An explicitly pinned replacement is a fresh choice by the owner.
    if (policy && run.infrastructurePrivate && task.accountSelection!=='pinned') {
        request={...request,privateSourceRouteId:task.attempts?.findLast(a=>a.routeId)?.routeId ?? task.routeId};
    }
    const automaticWait=run.routing?.maxWaitMs===undefined;
    if (!policy && !(automaticWait && run.mode==='chat' && (run.routing?.waitOnly || task.chatResume))) return router.reserve(request);
    const started=Date.now();
    const interval=(policy?.reevaluateSeconds ?? 0)*1000;
    const maximum=automaticWait ? Math.max(interval*2,request.maxWaitMs ?? 120000) : run.routing!.maxWaitMs!;
    const isLocal=(id:string)=>{
        const route=catalog.store.get<ModelRoute>('model',id);
        const provider=route && catalog.store.get<Provider>('provider',route.providerId);
        return !!provider && localInferenceSource(provider);
    };
    const localFirst=!!policy && policy.preference!=='local-only' && (policy.saveQuota || policy.preference==='prefer-local') &&
        request.strategy==='auto' && isLocal(request.preferredRouteId) && request.alternativeRouteIds?.some(key=>!isLocal(key));
    const inspectQueue=automaticWait && canTransfer && run.mode==='chat' && policy?.switchModel &&
        run.routing?.strategy==='auto' && !run.routing.accountSelection && !task.accountSelection &&
        run.routing.fallbackRouteIds.some(id=>id!==request.preferredRouteId) &&
        (request.reasoningSelection || request.strategy==='pinned' && policy.resume);
    let restricted=localFirst && maximum>interval;
    let queue:ReturnType<typeof taskStep>|undefined;
    let lastWait='', lastUpdate=0;
    for(;;) {
        request.signal.throwIfAborted();
        const windowStart=Date.now(), elapsed=windowStart-started;
        const remaining=automaticWait ? maximum : Math.max(0,maximum-elapsed);
        const maxWaitMs=restricted || inspectQueue ? Math.min(interval,remaining) : remaining;
        const reconsidered=!!queue && !!policy?.switchModel;
        let waited=false;
        try {
            const result=await router.reserve({...request,maxWaitMs,localOnly:request.localOnly || policy?.preference==='local-only',
                refreshUnavailableLoad:automaticWait && run.mode==='chat' && (policy?.resume ?? true),
                reservePercent:policy?.saveQuota ? policy.reservePercent : request.reservePercent,
                alternativeRouteIds:restricted ? request.alternativeRouteIds?.filter(isLocal) : request.alternativeRouteIds,
                onQueued:wait=>{
                    waited=true;
                    const reason=wait.refreshingLoad ? 'Aggiorno la disponibilità del motore prima di proseguire.' :
                        (restricted ? 'Priorità locale. ' : reconsidered ? 'Alternative rivalutate. ' : '') +
                        (wait.protectionReason ?? (wait.positionKnown===false?'Motore occupato.':'Posizione in coda '+wait.position+'.'));
                    // Keep the live position, but don't persist the complete
                    // transcript on every 250 ms sample of a busy engine.
                    const signature=JSON.stringify([reason,wait.source,wait.candidateIds,wait.busyResourceIds]);
                    const now=Date.now();
                    if (signature===lastWait && now-lastUpdate<3000) return;
                    lastWait=signature;
                    lastUpdate=now;
                    queue=taskStep(task,'queue',{state:'waiting',reason,durationMs:now-started});
                    request.onQueued?.({...wait,queuedAt:new Date(started).toISOString(),waitedMs:elapsed+wait.waitedMs});
                }});
            settleStep(queue);
            result.waitMs+=elapsed;
            return result;
        } catch(error) {
            // A reevaluation is not a user deadline. Renew only a window
            // spent waiting on real contention, never a denial, quarantine,
            // stale probe, abort or explicit timeout. The turn clock still runs.
            if (automaticWait && run.mode==='chat' && !request.signal.aborted && waited &&
                error instanceof AppError && isAdmissionContention(error.code) && Date.now()-windowStart>=maxWaitMs-10) {
                if (inspectQueue && canTransfer()) {
                    settleStep(queue);
                    throw error;
                }
                restricted=false;
                continue;
            }
            if(request.signal.aborted || !(error instanceof AppError) || !restricted ||
                !['QUEUE_TIMEOUT','MODEL_CAPACITY','EXTERNAL_BUSY','LOAD_UNAVAILABLE','LIFECYCLE_BUSY','RESIDENCY_WAIT','QUOTA','QUOTA_RESERVE'].includes(error.code)) {
                settleStep(queue,false);
                throw error;
            }
            // A confirmed quota or load denial does not benefit from waiting.
            restricted=false;
        }
    }
}
