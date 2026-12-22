import { ActionValidationError, validateActionArguments } from '../action-validation.ts';
import type { ConsultationPolicy, Evidence, User } from '../contracts.ts';
import { defaultConsultationPolicy, sameConsultationPolicy } from '../shared/consultation-policy.ts';
import { AppError, hash, id, now } from '../util.ts';
import {
    type Arguments, type ConsultContext, type ConsultResult, type Target,
    ConsultError, consultTools, requireConsult, responseDecoder
} from './consult-contract.ts';
import { consultInput, type ConsultInput, publicText } from './consult-input.ts';
import { promptTokenBudget } from '../shared/context-budget.ts';
import { availableToolBudget } from './chat-budget.ts';
import { consultModel, selectModel, type SelectedModel } from './consult-model.ts';

export { consultTools, type ConsultContext, type ConsultResult };

type Outcome={ok:boolean;status:string;message?:string;[key:string]:unknown};
type Job={target:Target;selected?:SelectedModel;issue?:Outcome};
type Dispatch=(signal:AbortSignal)=>Promise<ConsultResult>;
const failure=(status:string,message:string):Outcome=>({ok:false,status,message});

function problem(error:unknown,signal:AbortSignal):Outcome {
    if (signal.aborted) return signal.reason?.name==='TimeoutError' ? failure('timeout','Tempo di consultazione scaduto.') :
        failure('cancelled','Consultazione annullata.');
    if (error instanceof ActionValidationError) return failure('denied','Parametri di consultazione non validi.');
    if (error instanceof ConsultError) return failure(error.status,error.message);
    if (error instanceof AppError) {
        if (['QUEUE_TIMEOUT','MODEL_CAPACITY','EXTERNAL_BUSY','LIFECYCLE_BUSY','RESIDENCY_WAIT'].includes(error.code))
            return failure('busy','Modello occupato. Riprova più tardi.');
        if ([401,403].includes(error.status) || ['PROVIDER_ACCESS_POLICY','ISOLATED_MISSION_ACCESS'].includes(error.code))
            return failure('denied','Consultazione non autorizzata.');
        if (error.code==='CONTEXT') return failure('denied','Riduci il numero di file o il limite di risposta.');
        return failure('unavailable','Modello o dati richiesti non disponibili per questa consultazione.');
    }
    return failure('failed','Consultazione non riuscita. Controlla argomenti e disponibilità del modello.');
}

function policyFor(ctx:ConsultContext) {
    const {store}=ctx.orchestrator;
    const project=store.projectFor(store.require<User>('user',ctx.user.id),ctx.run.projectId);
    return project.consultation ?? defaultConsultationPolicy;
}

interface Budget {calls:number;tokens:number;dispatched:string[]}

// Retain the dispatch identity even when a crash prevents an answer receipt.
// Async delegation already uses its own durable idempotency key.
function ledger(ctx:ConsultContext) {
    const key='consult_budget_'+ctx.run.id;
    const prior=ctx.orchestrator.store.get<Budget>('consult-budget',key)
        ?? {calls:0,tokens:0,dispatched:[]};
    const digest=ctx.background ? undefined : ctx.digest;
    requireConsult(!digest || !prior.dispatched.includes(digest),
        'Consultazione già autorizzata o avviata in questo turno. Nessun nuovo invio.');
    return {key,prior,digest};
}

function checkBudget(ctx:ConsultContext,policy:ConsultationPolicy,models:SelectedModel[],inputTokens=0) {
    const {prior,key,digest}=ledger(ctx);
    const available=availableToolBudget(ctx.orchestrator,ctx.run,ctx.task);
    const output=models.reduce((sum,m)=>sum+m.maximum,0);
    const tokens=inputTokens*models.length+output;
    requireConsult(prior.calls+models.length<=policy.maxCalls && prior.tokens+tokens<=policy.maxTokens &&
        models.length<=available.calls && output<=available.outputTokens,
        'Budget di consultazione del turno esaurito. Riduci il numero di modelli o il limite di risposta.');
    const spare=Math.min(available.outputTokens-output,policy.maxTokens-prior.tokens-tokens);
    return {prior,key,digest,output,tokens,spare};
}

// Persist reservations before handing off detached work. They survive a retry
// of the primary run and cannot be double-spent by parallel fan-outs.
function reserve(ctx:ConsultContext,policy:ConsultationPolicy,models:SelectedModel[],input:ConsultInput) {
    const {store}=ctx.orchestrator;
    const {run}=ctx;
    const updated=store.transaction(()=>{
        const {key,prior,digest,output,tokens}=checkBudget(ctx,policy,models,input.inputTokens);
        store.put('consult-budget',{id:key,ownerId:run.ownerId,projectId:run.projectId,conversationId:run.conversationId,runId:run.id,
            calls:prior.calls+models.length,tokens:prior.tokens+tokens,
            dispatched:digest ? [...prior.dispatched,digest] : prior.dispatched});
        // The parent must still have room to give its own final answer.
        // Detached jobs never update the live run after preparation.
        const budget={...run.budget,callsUsed:run.budget.callsUsed+models.length,
            outputTokensUsed:run.budget.outputTokensUsed+output};
        store.put('run',{...run,budget});
        return budget;
    });
    Object.assign(run.budget,updated);
}

// Keep the full estimate for interrupted calls or missing usage. Otherwise
// reconcile the project consultation allowance to provider-reported usage.
function settle(ctx:ConsultContext,inputTokens:number,maximum:number,usage?:{inputTokens:number;outputTokens:number}) {
    if (!usage || ![usage.inputTokens,usage.outputTokens].every(n=>Number.isSafeInteger(n) && n>=0)) return;
    const {store}=ctx.orchestrator;
    const key='consult_budget_'+ctx.run.id;
    const record=store.get<Budget & {id:string}>('consult-budget',key);
    if (!record) return;
    const delta=usage.outputTokens-maximum;
    store.put('consult-budget',{...record,tokens:record.tokens+usage.inputTokens-inputTokens+delta});
    if (!ctx.background) ctx.run.budget.outputTokensUsed+=delta;
}

function receipt(ctx:ConsultContext,name:string,started:number,outcome:Outcome,input?:ConsultInput):ConsultResult {
    const {run,task,orchestrator}=ctx;
    const result={...outcome,latencyMs:Date.now()-started};
    const details={consultation:true,untrusted:true,...input?.metadata};
    const full=JSON.stringify({...input?.receipt,...result},null,2);
    // Fan-outs retain individual receipts even when the summary is too large.
    const short=full.length>64000 && Array.isArray(outcome.results) ?
        JSON.stringify({...result,results:outcome.results.map(({evidenceId,model,status})=>({evidenceId,model,status}))},null,2) : full;
    const emit=(output:string,part=false)=>{
        const detailsWithDigest=ctx.digest && !part ? {...details,consultationDigest:ctx.digest} : details;
        if (!ctx.background) return orchestrator.evidence(run,task,'tool',name,result.ok,output,detailsWithDigest).id;
        // A cancelled delegate must not recreate records after chat deletion.
        if (!orchestrator.store.get('run',run.id) || !orchestrator.store.get('conversation',run.conversationId))
            throw new ConsultError('cancelled','La conversazione non è più disponibile.');
        const proof:Evidence={id:id('ev'),projectId:run.projectId,runId:run.id,taskId:task.id,
            kind:'tool',title:name,ok:result.ok,output,createdAt:now(),details};
        orchestrator.store.put('evidence',{...proof,ownerId:run.ownerId});
        return proof.id;
    };
    if (short.length<=64000) return {...result,evidenceId:emit(short)};
    const parts:string[]=[];
    for (let start=0;start<short.length;start+=60_000) parts.push(emit(short.slice(start,start+60_000),true));
    return {...result,parts,evidenceId:emit(JSON.stringify({...input?.metadata,status:result.status,parts}))};
}

async function approve(ctx:ConsultContext,models:SelectedModel[],input:ConsultInput) {
    const targets=models.map(m=>m.model);
    const digest=hash(JSON.stringify({run:ctx.run.id,task:ctx.task.id,inputs:input.metadata,
        destinations:models.map(m=>[m.binding,m.model,m.maximum])}));
    const payload=input.texts.length ? {texts:input.texts} : {system:input.system,prompt:input.prompt};
    const summary=['Invio di dati ai modelli esterni '+targets.map(m=>m.source+' / '+m.modelId).join(', ')+'.',
        'Verifica che i dati possano uscire dalla macchina.',
        JSON.stringify({targets:models.map(m=>({...m.model,maxOutputTokens:m.maximum || undefined})),...input.metadata,
            ...payload},null,2)].join('\n\n');
    return await ctx.approveCloud?.(summary,digest)===true;
}

function safeModel(target:Target) {
    const {source,modelId,reasoning}=target;
    const data={source,modelId,reasoning};
    return publicText(JSON.stringify(data)) ? data : undefined;
}

export async function prepareConsult(ctx:ConsultContext,name:string,raw:Record<string,unknown>):Promise<Dispatch> {
    const started=Date.now();
    const definition=consultTools().find(tool=>tool.name===name);
    const embedding=name==='embed',fanout=name==='ask_models';
    let jobs:Job[]=[];
    let input:ConsultInput|undefined;
    let dispatch:((selected:SelectedModel,signal:AbortSignal)=>Promise<Outcome>)|undefined;
    let failed:Outcome|undefined;
    try {
        ctx.signal.throwIfAborted();
        ctx.checkAuthority();
        requireConsult(ctx.run.mode==='chat' && ctx.user.id===ctx.run.ownerId && ctx.task.runId===ctx.run.id,
            'Consultazione disponibile solo per il titolare del turno di chat.');
        requireConsult(definition,'Strumento non disponibile.');
        const args=validateActionArguments(definition,raw) as unknown as Arguments;
        const decode=responseDecoder(args);
        ledger(ctx);
        const policy=policyFor(ctx);
        requireConsult(policy.maxCalls>0,'Le consultazioni sono disattivate in questo progetto.');
        const samePolicy=()=>requireConsult(sameConsultationPolicy(policy,policyFor(ctx)),
            'I permessi di consultazione sono cambiati. Invia una nuova richiesta.');
        jobs=(args.targets ?? [args]).map(target=>{
            try {
                const selected=selectModel(ctx,target,embedding,args);
                requireConsult(!selected.external || policy.dataPolicy!=='local-only','Questo progetto consente solo consultazioni locali.');
                return {target,selected};
            } catch (error) {return {target,issue:problem(error,ctx.signal)};}
        });
        const active=()=>jobs.flatMap(job=>job.selected && !job.issue ? [job.selected] : []);
        if (active().length) {
            checkBudget(ctx,policy,active());
            const payload=input=await consultInput(ctx,args,embedding);
            const {spare}=checkBudget(ctx,policy,active(),payload.inputTokens);
            if (args.maxOutputTokens===undefined) {
                // A larger thinking allowance cannot crowd out a sibling or the parent answer.
                const extended=active().filter(m=>m.targetOutput>m.maximum);
                for (const m of extended) {
                    const room=promptTokenBudget(m.route.contextWindow ?? 0,payload.inputTokens);
                    m.maximum+=Math.max(0,Math.min(m.targetOutput-m.maximum,room-m.maximum,Math.floor(spare/extended.length)));
                }
            }
            samePolicy();
            payload.recheck();
            const external=active().filter(model=>model.external);
            if (external.length && policy.dataPolicy!=='cloud-allowed' && !await approve(ctx,external,payload))
                for (const job of jobs) if (job.selected?.external)
                    job.issue=failure('denied','Invio al modello esterno non approvato.');
            ctx.signal.throwIfAborted();
            payload.recheck();
            samePolicy();
            if (active().length) reserve(ctx,policy,active(),payload);
            dispatch=async (model,signal)=>{
                const timeout=args.timeoutMs ?? (ctx.background || (model.targetOutput>0 && model.maximum>8192) ? 3_600_000 : 300_000);
                const bounded=AbortSignal.any([signal,AbortSignal.timeout(timeout)]);
                try {
                    const result=await consultModel(ctx,model,payload,bounded,timeout,samePolicy);
                    settle(ctx,payload.inputTokens,model.maximum,result.usage);
                    const output=result.text!==undefined ? {output:decode(result.text)} :
                        {dimensions:result.dimensions,vectors:result.vectors};
                    return {ok:true,status:'succeeded',...output,usage:result.usage};
                } catch (error) {return problem(error,bounded);}
            };
        }
    } catch (error) {failed=problem(error,ctx.signal);}
    if (failed || jobs.every(job=>job.issue)) ctx.onRejected?.();
    let sent=false;
    const title=definition?.name ?? 'Consultazione';
    return async signal=>{
        if (sent) return receipt(ctx,title,started,failure('denied','Consultazione già avviata.'));
        sent=true;
        if (!jobs.length) return receipt(ctx,title,started,failed ?? failure('denied','Indica almeno un modello.'));
        const perform=async (job:typeof jobs[number])=>{
            const outcome=job.issue ?? failed ?? await dispatch!(job.selected!,signal);
            return receipt(fanout ? {...ctx,digest:undefined} : ctx,fanout ? 'ask_model' : title,started,{...outcome,
                model:job.selected?.model ?? safeModel(job.target),...input?.metadata},input);
        };
        const results:ConsultResult[]=[];
        if(ctx.run.routing?.intelligent?.parallel===false) {
            for(const job of jobs) results.push(await perform(job));
        } else results.push(...await Promise.all(jobs.map(perform)));
        if (!fanout) return results[0];
        const successes=results.filter(item=>item.ok).length;
        return receipt(ctx,title,started,{ok:successes===results.length,
            status:successes===results.length ? 'succeeded' : successes ? 'partial' : results[0].status,results});
    };
}

export async function consult(ctx:ConsultContext,name:string,args:Record<string,unknown>):Promise<ConsultResult> {
    const execute=await prepareConsult(ctx,name,args);
    return execute(ctx.signal);
}
