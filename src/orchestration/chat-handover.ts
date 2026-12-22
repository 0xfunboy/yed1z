import type { AgentTask,ChatMessage,Conversation,ModelRoute,Provider,Run } from '../contracts.ts';
import { localInferenceSource } from '../inference-sources.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { compatibleModelProfile,RouteRouter } from '../routing.ts';
import { reasoningScale } from '../shared/reasoning.ts';
import { AppError,now } from '../util.ts';
import { assertRunAuthority } from './authority.ts';
import { MAX_QUOTA_RESELECTIONS } from './policy.ts';
import { taskStep } from './task-timeline.ts';

const quota=new Set(['QUOTA','QUOTA_RESERVE']);
const capacity=new Set(['MODEL_CAPACITY','QUEUE_TIMEOUT','EXTERNAL_BUSY','LOAD_UNAVAILABLE','RESIDENCY_WAIT','LIFECYCLE_BUSY']);
const incomplete=new Set(['MODEL_IDLE_TIMEOUT','MODEL_STREAM_INCOMPLETE','OUTPUT_LIMIT']);

const effortLabels={none:'Nessuno',minimal:'Minimo',low:'Basso',medium:'Medio',high:'Alto',xhigh:'Extra alto',max:'Massimo'};

/** Automatic and explicit changes between local engines use the same scale.
 * A removed source route must not prevent an explicit recovery. */
export function localHandoverEffort(app:Orchestrator,original:ModelRoute|undefined,next:ModelRoute,requested?:string) {
    const level=reasoningScale.find(item=>item===requested);
    if (!level || !original || ![original,next].every(route=>{
        const provider=app.store.get<Provider>('provider',route.providerId);
        return provider && localInferenceSource(provider);
    })) return {};
    const supported=reasoningScale.filter(item=>next.supportedReasoningEfforts?.includes(item) && (item==='none')===(level==='none'));
    const effort=supported.findLast(item=>reasoningScale.indexOf(item)<=reasoningScale.indexOf(level)) ?? supported[0];
    const adjustment=effort===level ? '' : effort ? ' Ragionamento adattato da '+effortLabels[level]+' a '+effortLabels[effort]+'.' :
        ' Il nuovo modello non offre questo livello di ragionamento. Uso la sua impostazione predefinita.';
    return {effort,adjustment};
}

function replacement(app:Orchestrator,run:Run,task:AgentTask,code:string,message?:ChatMessage) {
    const policy=run.routing?.intelligent;
    if (!policy?.switchModel || run.routing?.strategy!=='auto' || run.routing.accountSelection ||
        task.accountSelection || task.control || message?.text || task.output ||
        (!quota.has(code) && !capacity.has(code) && !incomplete.has(code)) ||
        run.budget.callsUsed>=run.budget.maxModelCalls ||
        run.budget.maxOutputTokens-run.budget.outputTokensUsed<256) return false;
    const progressed=!!(task.actions?.length || task.evidenceIds.length || run.operations?.length);
    if ((progressed || incomplete.has(code)) && !policy.resume) return false;
    if (task.actions?.some(a=>!a.evidenceId || !['succeeded','failed','expired','denied'].includes(a.status ?? '')) ||
        run.operations?.some(op=>!op.finishedAt || !op.evidenceId || !task.evidenceIds.includes(op.evidenceId) ||
            !['succeeded','failed','denied'].includes(op.state))) return false;
    const actor=assertRunAuthority(app.store,run);
    const thread=app.store.own<Conversation>(actor,'conversation',run.conversationId);
    const current=thread.messages.at(-1);
    if (!current || current.runId!==run.id || current.status!=='streaming' || current.text ||
        message && (current.id!==message.id || message.status!=='streaming')) return false;
    if(task.context) app.assertCurrentInputs(actor,thread,task.context,run);
    const routes=new Map(app.catalog.models(actor).map(route=>[route.id,route]));
    const original=routes.get(task.routeId);
    if(!original) return false;
    // Resuming on the same model doesn't use a model change. Still cap the
    // distinct routes tried, and never automatically return to a failed one.
    const failed=new Set(task.attempts?.map(a=>a.routeId ?? a.requestedRouteId));
    if (failed.size>MAX_QUOTA_RESELECTIONS) return false;
    const candidates=run.routing.fallbackRouteIds.map(id=>routes.get(id)).filter((route):route is ModelRoute=>
        !!route && route.id!==original.id && !failed.has(route.id) && compatibleModelProfile(original,route) &&
        (!quota.has(code) || route.accountId!==original.accountId));
    const reports=new RouteRouter(app.catalog).availability(actor,{
        purpose:'chat',accessUse:'interactive',isolatedChat:true,nativeAllowed:false,ownCodexOnly:true,accessAccountRotation:true,
        privateSourceRouteId:run.infrastructurePrivate ? original.id : undefined,
        minimumQualityTier:run.routing.minimumQualityTier,minimumContextTokens:Math.ceil(task.instruction.length/3)+1500,
        localOnly:policy.preference==='local-only',reservePercent:policy.saveQuota ? policy.reservePercent : undefined
    },candidates);
    const ready=candidates.find(route=>reports.some(r=>r.routeId===route.id && ['available','unknown'].includes(r.status)));
    const next=ready ?? (message && candidates.find(route=>reports.some(r=>r.routeId===route.id && r.status==='busy')));
    if (!next) return false;
    return {original,next,thread,progressed};
}

// A lease tied to one model can outlive an available alternative. Probe the
// same guards as handover before giving up a wait, without moving the task.
export function replacementReady(app:Orchestrator,run:Run,task:AgentTask) {
    return !!replacement(app,run,task,'QUEUE_TIMEOUT');
}

/** Re-enter the standard agent with a fresh model context, never a partial
 * provider payload. Live workspace scope, budgets and operation IDs stay put. */
export function handover(app:Orchestrator,run:Run,task:AgentTask,message:ChatMessage,error:unknown) {
    const code=error instanceof AppError ? error.code : (error as {status?:number}|undefined)?.status===429 ? 'QUOTA' : '';
    const choice=replacement(app,run,task,code,message);
    if (!choice) return false;
    const {original,next,thread,progressed}=choice;
    const {effort,adjustment}=localHandoverEffort(app,original,next,run.reasoningEffort);
    const reason=quota.has(code)?'Riserva o quota raggiunta.':capacity.has(code)?'Modello occupato.':
        code==='OUTPUT_LIMIT'?'Limite di generazione raggiunto.':'Flusso interrotto prima della risposta.';
    if(progressed) {
        task.chatResume={at:now(),actionCount:task.actions?.length ?? 0,evidenceCount:task.evidenceIds.length,
            modelChanged:true,reason:code,partialText:task.chatResume?.partialText};
        taskStep(task,'checkpoint',{reason:'Risultati conservati. Il nuovo modello riceve le evidenze del turno.'});
    }
    taskStep(task,'switch',{previous:original.label,model:next.label,reason:reason+' Proseguo con un’alternativa autorizzata.'+(adjustment ?? ''),
        title:original.model===next.model && original.providerId===next.providerId?'Cambio account':'Cambio modello'});
    task.routeId=message.routeId=next.id;
    delete task.inference;
    delete task.error;
    delete task.endedAt;
    delete message.inference;
    message.reasoningEffort=run.reasoningEffort=effort;
    if(quota.has(code)) message.routingNotice=localInferenceSource(app.store.require<Provider>('provider',next.providerId)) ?
        'cloud-quota-local':'cloud-quota-alternative';
    task.status='queued';
    run.phase=reason+' Cambio modello';
    message.actions=task.actions;
    Object.assign(thread.messages.at(-1)!,message);
    app.store.transaction(()=>{
        app.store.put('conversation',thread);
        app.store.put('run',run);
    });
    app.emit(run,quota.has(code)?'route.quota_fallback':'route.handover',run.phase,
        {requestedRouteId:original.id,chosenRouteId:next.id,code,reasoningEffort:effort,receipts:task.evidenceIds.length},task.id);
    return true;
}
