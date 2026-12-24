import { randomUUID } from 'node:crypto';
import type { Config } from './config.ts';
import type { Provider } from './contracts.ts';
import type { Store } from './store.ts';
import { AppError, now } from './util.ts';
import type { Catalog } from './catalog.ts';
import { confirmedStrixStop, LifecycleNotAdmitted, lifecycleSecret, reconcileNodeLifecycle, stopStrataEngine } from './adapters/lifecycle.ts';
import { execute } from './execution/index.ts';

export interface LifecycleOperation {
    id: string;
    ownerId: string;
    providerId: string;
    runId?: string;
    taskId?: string;
    resources: string[];
    targetId?: string;
    recipeId?: string;
    controlEndpoint?: string;
    nodeProtocol?: boolean;
    nodeGeneration?: number;
    action?: 'activate' | 'stop';
    state: 'running' | 'completed' | 'uncertain' | 'not_applied' | 'rolled_back';
    instanceId: string;
    createdAt: string;
    updatedAt: string;
    error?: string;
    reconciliation?: { actorId: string; note: string; executorStopped: true; at: string };
}
const instances = new WeakMap<Store, LifecycleJournal>();
export function lifecycleResources(provider: Pick<Provider, 'nodeIds' | 'resourceGroupIds'>, config: Config): string[] {
    const groups = config.resourceGroups.filter(g => provider.resourceGroupIds.includes(g.id) || g.nodeIds.some(node => provider.nodeIds.includes(node)));
    return [...new Set([...provider.resourceGroupIds.map(id => 'group:' + id), ...groups.map(g => 'group:' + g.id), ...provider.nodeIds.map(id => 'node:' + id), ...groups.flatMap(g => g.nodeIds.map(id => 'node:' + id))])].sort();
}
export function lifecycleJournal(store: Store): LifecycleJournal {
    let journal = instances.get(store);
    if (!journal) { journal = new LifecycleJournal(store); instances.set(store, journal); }
    return journal;
}
/** Lifecycle effects can outlive HTTP and SSH. Keep their hardware quarantined
 * independently of an individual run or an in-memory scheduler lease. */
export class LifecycleJournal {
    readonly instanceId = randomUUID();
    readonly store: Store;
    constructor(store: Store) {
        this.store = store;
        for (const operation of store.all<LifecycleOperation>('lifecycle-operation')) if (operation.state === 'running')
            store.put('lifecycle-operation', { ...operation, state: 'uncertain', updatedAt: now(), error: 'Coordinator ripartito prima di confermare l’esito della commutazione.' });
    }
    list(): LifecycleOperation[] { return this.store.all<LifecycleOperation>('lifecycle-operation'); }
    assertAvailable(resources: string[], excludeId?: string): void {
        const blocking = this.list().find(op => op.id !== excludeId && ['running','uncertain'].includes(op.state) && op.resources.some(resource => resources.includes(resource)));
        if (!blocking) return;
        throw new AppError(blocking.state === 'uncertain' ? 409 : 503, blocking.state === 'uncertain' ? 'LIFECYCLE_UNCERTAIN' : 'LIFECYCLE_BUSY', blocking.state === 'uncertain'
            ? 'Risorsa in quarantena: una commutazione precedente richiede riconciliazione e conferma della fine dell’esecutore.'
            : 'Una commutazione è in corso sulle risorse richieste.');
    }
    begin(input: Pick<LifecycleOperation, 'ownerId'|'providerId'|'resources'|'targetId'|'recipeId'|'runId'|'taskId'|'controlEndpoint'|'nodeProtocol'|'action'>): LifecycleOperation {
        if (!input.resources.length) throw new AppError(409, 'LIFECYCLE_RESOURCE', 'La commutazione richiede gruppi hardware espliciti.');
        this.assertAvailable(input.resources);
        const at = now();
        return this.store.put<LifecycleOperation>('lifecycle-operation', { ...input, resources:[...input.resources], id:'life_'+randomUUID().replaceAll('-',''), instanceId:this.instanceId, state:'running', createdAt:at, updatedAt:at });
    }
    complete(id: string, state: 'completed'|'not_applied'='completed'): void {
        const current = this.store.require<LifecycleOperation>('lifecycle-operation',id);
        if (current.instanceId !== this.instanceId || current.state !== 'running') throw new AppError(409,'LIFECYCLE_FENCED','La commutazione non appartiene più all’esecutore corrente.');
        this.store.put('lifecycle-operation',{...current,state,updatedAt:now()});
    }
    recordGeneration(id: string, generation: number): void {
        const op = this.store.require<LifecycleOperation>('lifecycle-operation',id);
        if (op.instanceId !== this.instanceId || op.state !== 'running' || op.nodeGeneration !== undefined ||
            !op.nodeProtocol || !Number.isSafeInteger(generation) || generation < 1)
            throw new AppError(409,'LIFECYCLE_FENCED','Generazione del nodo non confermata.');
        this.store.put('lifecycle-operation',{...op,nodeGeneration:generation,updatedAt:now()});
    }
    uncertain(id: string): void {
        const current = this.store.require<LifecycleOperation>('lifecycle-operation',id);
        if (current.instanceId !== this.instanceId || current.state !== 'running') return;
        this.store.put('lifecycle-operation',{...current,state:'uncertain',updatedAt:now(),error:'Esito della commutazione non confermato. Non ripetere automaticamente il comando.'});
    }
    reconcile(id: string, input: {outcome:'completed'|'not_applied'|'rolled_back';actorId:string;note:string;executorStopped:boolean}): LifecycleOperation {
        const current = this.store.require<LifecycleOperation>('lifecycle-operation',id);
        if (current.state !== 'uncertain') throw new AppError(409,'LIFECYCLE_STATE','Soltanto una commutazione incerta può essere riconciliata.');
        if (!['completed','not_applied','rolled_back'].includes(input.outcome) || input.executorStopped !== true || typeof input.actorId !== 'string' || !input.actorId || typeof input.note !== 'string' || input.note.trim().length < 8 || input.note.length > 4000)
            throw new AppError(400,'LIFECYCLE_RECONCILIATION','Servono esito osservato, prova della terminazione e attore responsabile.');
        const at=now();
        return this.store.put<LifecycleOperation>('lifecycle-operation',{...current,state:input.outcome,updatedAt:at,reconciliation:{actorId:input.actorId,note:input.note.trim(),executorStopped:true,at}});
    }
}

// Never infer a successful rollback from health, elapsed time or a missing
// listener. The node records this special failure only after a fenced stop.
export async function recoverStoppedStartup(catalog: Catalog, id: string, signal: AbortSignal): Promise<boolean> {
    const operation = catalog.store.require<LifecycleOperation>('lifecycle-operation',id);
    if (operation.state !== 'uncertain' || operation.action === 'stop' || !operation.nodeProtocol ||
        !operation.nodeGeneration || operation.providerId !== 'strix-nixlab1214') return false;
    const provider = catalog.config.providers.find(p=>p.id === operation.providerId);
    const spec = provider?.activation;
    if (provider?.loadProbe?.pressureProfile !== 'dual-strix-v1' || !spec?.switchUrl ||
        operation.controlEndpoint !== spec.switchUrl || !operation.resources.includes('group:strix01-memory') ||
        !operation.resources.includes('group:strix02-memory')) return false;
    if (!await confirmedStrixStop(spec,id,operation.nodeGeneration,signal)) return false;
    signal.throwIfAborted();
    const current = catalog.store.require<LifecycleOperation>('lifecycle-operation',id);
    if (current.state !== 'uncertain' || current.nodeGeneration !== operation.nodeGeneration ||
        current.instanceId !== operation.instanceId || current.updatedAt !== operation.updatedAt) return false;
    lifecycleJournal(catalog.store).reconcile(id,{
        outcome:'rolled_back', actorId:'yed1z:dual-strix-v1', executorStopped:true,
        note:'Avvio DeepSeek fallito. Il bridge ha verificato l’arresto di entrambi i processi e registrato la pausa di sicurezza nella generazione ' + operation.nodeGeneration + '.'
    });
    catalog.loadMonitor.afterRelease(catalog.config.providers.filter(p=>p.loadProbe?.pressureProfile==='dual-strix-v1').map(p=>p.id));
    return true;
}

/** One operator action reconciles the remote receipt before clearing central
 * admission. No remote command is repeated as part of this operation. */
export async function reconcileLifecycleOperation(catalog: Catalog, operationId: string, input: {outcome:'completed'|'not_applied'|'rolled_back';actorId:string;note:string;executorStopped:boolean}, signal: AbortSignal): Promise<LifecycleOperation> {
    const journal=lifecycleJournal(catalog.store), operation=catalog.store.require<LifecycleOperation>('lifecycle-operation',operationId);
    if(operation.state!=='uncertain' || input.executorStopped!==true || !['completed','not_applied','rolled_back'].includes(input.outcome) || typeof input.note!=='string' || input.note.trim().length<8 || input.note.length>4000)
        throw new AppError(409,'LIFECYCLE_RECONCILIATION','Serve una commutazione incerta con esito osservato e conferma della fine dell’esecutore.');
    if(operation.nodeProtocol){
        const activation=catalog.config.providers.find(provider=>provider.id===operation.providerId)?.activation;
        const spec=operation.action==='stop' && activation?.stop ? {...activation,switchUrl:activation.stop.url,switchSecretEnv:activation.stop.secretEnv,nodeProtocol:activation.stop.nodeProtocol} : activation;
        if(!spec?.nodeProtocol || !spec.switchUrl || spec.switchUrl!==operation.controlEndpoint)throw new AppError(409,'LIFECYCLE_SOURCE_CHANGED','Il controller della commutazione è cambiato: ripristina il riferimento corretto prima di riconciliare.');
        await reconcileNodeLifecycle(spec,operationId,input,signal);
    } else if(operation.targetId){
        const target=catalog.config.targets.find(target=>target.id===operation.targetId);
        if(!target)throw new AppError(409,'LIFECYCLE_SOURCE_CHANGED','Il target originale non è configurato.');
        if(target.kind==='ssh'){
            const read=await execute({target,workspace:'.',operation:{kind:'receipt',operationId},signal,approve:async()=>false});
            if(!read.ok || !read.data || typeof read.data!=='object')throw new AppError(409,'LIFECYCLE_RECEIPT','La ricevuta del runner non è disponibile.');
            const receipt=read.data as {operationId?:string;state?:string};
            if(receipt.operationId!==operationId)throw new AppError(409,'LIFECYCLE_RECEIPT','Ricevuta del runner non corrispondente.');
            if(receipt.state==='running' || receipt.state==='uncertain'){
                const result=await execute({target,workspace:'.',operation:{kind:'reconcile_receipt',operationId,outcome:input.outcome==='completed'?'applied':input.outcome,note:input.note,executorStopped:true,actorId:input.actorId},signal,approve:async()=>false});
                if(!result.ok)throw new AppError(409,'LIFECYCLE_RECEIPT','Il runner non ha confermato la riconciliazione.');
            } else if(!['succeeded','failed','denied','reconciled'].includes(String(receipt.state)))throw new AppError(409,'LIFECYCLE_RECEIPT','Stato della ricevuta non riconosciuto.');
        }
    }
    return journal.reconcile(operationId,input);
}

/** Caller holds the same scheduler resource groups used for inference. */
export async function stopLifecycleOperation(catalog: Catalog, providerId: string, signal: AbortSignal, actor: {userId:string;runId?:string;taskId?:string}): Promise<void> {
    const provider=catalog.store.require<Provider>('provider',providerId);
    const activation=catalog.config.providers.find(provider=>provider.id===providerId)?.activation, stop=activation?.stop;
    if(!stop)throw new AppError(409,'ENGINE_STOP','Arresto non configurato per questo motore.');
    const journal=lifecycleJournal(catalog.store),resources=lifecycleResources(provider,catalog.config);
    journal.assertAvailable(resources);signal.throwIfAborted();
    const legacySecret = stop.secretEnv ? undefined : lifecycleSecret(activation?.lifecycleSecretEnv);
    const operation=journal.begin({ownerId:actor.userId,providerId,resources,runId:actor.runId,taskId:actor.taskId,controlEndpoint:stop.url,nodeProtocol:stop.nodeProtocol,action:'stop'});
    let dispatched = false;
    try {
        await stopStrataEngine({...stop,operationId:operation.id}, signal, legacySecret,
            { shutdown: catalog.shutdown, onDispatch: () => { dispatched = true; } });
        journal.complete(operation.id);
    } catch (error) {
        if (!dispatched || error instanceof LifecycleNotAdmitted) journal.complete(operation.id, 'not_applied');
        else journal.uncertain(operation.id);
        if (error instanceof LifecycleNotAdmitted) throw new AppError(error.status ?? 503, error.code, error.message);
        throw error;
    }
}
