import { localInferenceSource } from '../inference-sources.ts';
import type { AgentTask, ModelRoute, Provider, Run } from '../contracts.ts';
import type { Catalog } from '../catalog.ts';
import type { RouteRouter, RoutingRequest, RouteReservation } from '../routing.ts';
import { AppError } from '../util.ts';
import { settleStep, taskStep } from './task-timeline.ts';

/** No inference call, credit, or GPU lease is held across admission attempts.
 * Give local hardware a head start, then open the full approved pool. */
export async function smartAdmission(catalog:Catalog,router:RouteRouter,run:Run,task:AgentTask,request:RoutingRequest,canTransfer?:()=>boolean):Promise<RouteReservation> {
    const policy=run.routing?.intelligent;
    if (!policy) return router.reserve(request);
    const started=Date.now();
    let windowStart=started;
    const interval=policy.reevaluateSeconds*1000;
    const automaticWait=run.routing?.maxWaitMs===undefined;
    const maximum=automaticWait ? Math.max(interval*2,request.maxWaitMs ?? 120000) : request.maxWaitMs!;
    const isLocal=(id:string)=>{
        const route=catalog.store.get<ModelRoute>('model',id);
        const provider=route && catalog.store.get<Provider>('provider',route.providerId);
        return !!provider && localInferenceSource(provider);
    };
    const localFirst=policy.preference!=='local-only' && (policy.saveQuota || policy.preference==='prefer-local') &&
        request.strategy==='auto' && isLocal(request.preferredRouteId) && request.alternativeRouteIds?.some(key=>!isLocal(key));
    const inspectQueue=automaticWait && canTransfer && run.mode==='chat' && policy.switchModel &&
        run.routing?.strategy==='auto' && !run.routing.accountSelection && !task.accountSelection &&
        run.routing.fallbackRouteIds.some(id=>id!==request.preferredRouteId) &&
        (request.reasoningSelection || request.strategy==='pinned' && policy.resume);
    let restricted=localFirst && maximum>interval;
    let queue:ReturnType<typeof taskStep>|undefined;
    for(;;) {
        const elapsed=Date.now()-started;
        const remaining=Math.max(0,maximum-(Date.now()-windowStart));
        const maxWaitMs=restricted || inspectQueue ? Math.min(interval,remaining) : remaining;
        const previous=queue;
        try {
            const result=await router.reserve({...request,maxWaitMs,localOnly:policy.preference==='local-only',
                reservePercent:policy.saveQuota ? policy.reservePercent : undefined,
                alternativeRouteIds:restricted ? request.alternativeRouteIds?.filter(isLocal) : request.alternativeRouteIds,
                onQueued:wait=>{
                    const reason=(restricted ? 'Priorità locale. ' : previous ? 'Alternative rivalutate. ' : '') +
                        (wait.positionKnown===false?'Motore occupato.':'Posizione in coda '+wait.position+'.');
                    queue=taskStep(task,'queue',{state:'waiting',reason,durationMs:Date.now()-started});
                    request.onQueued?.({...wait,waitedMs:elapsed+wait.waitedMs});
                }});
            settleStep(queue);
            result.waitMs+=elapsed;
            return result;
        } catch(error) {
            if (inspectQueue && queue && !request.signal.aborted && error instanceof AppError &&
                error.code==='QUEUE_TIMEOUT' && Date.now()-started>=interval-10) {
                if (canTransfer()) {
                    settleStep(queue);
                    throw error;
                }
                restricted=false;
                windowStart=Date.now();
                continue;
            }
            // Once all authorized models are admitted, the scheduler wakes on
            // every release. Only renew an expired wait for actual contention,
            // never a permanent denial, a cancellation or an explicit limit.
            if (automaticWait && !restricted && run.mode==='chat' && !request.signal.aborted && queue &&
                error instanceof AppError && error.code==='QUEUE_TIMEOUT' && Date.now()-windowStart>=maximum-10) {
                windowStart=Date.now();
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
