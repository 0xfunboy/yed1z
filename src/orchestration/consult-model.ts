import { embed, normalizeNativeQuota, runNativeAgent } from '../adapters/index.ts';
import type { Account, ModelRoute, Provider, User } from '../contracts.ts';
import type { Catalog } from '../catalog.ts';
import { localInferenceSource } from '../inference-sources.ts';
import { inferenceOrigin } from '../model-identity.ts';
import { reasoningDispatch, reasoningOutputTarget, validReasoningEffort } from '../model-reasoning.ts';
import { accessPolicyDenial } from '../provider-access.ts';
import { RouteRouter, type RouteRequirements } from '../routing.ts';
import { observedQuotaReservePercent } from '../shared/account-routing-policy.ts';
import { DEFAULT_CONTEXT_WINDOW, reservedResponseTokens } from '../shared/context-budget.ts';
import { hash } from '../util.ts';
import { type Arguments, type ConsultContext, type Target, requireConsult } from './consult-contract.ts';
import { type ConsultInput, publicText } from './consult-input.ts';
import { visibleAnswer } from './visible-answer.ts';

function binding(route:ModelRoute,provider:Provider) {
    return hash(JSON.stringify([route.id,route.model,route.accountId,route.providerId,route.reasoningEffortFormat,
        route.maxOutputTokens,provider.kind,provider.tag,provider.baseUrl]));
}

function requirements(embedding:boolean,images:boolean):RouteRequirements {
    // This is a delegated call, even when the primary is an interactive chat.
    // Personal CLI sessions are ineligible without an explicit isolated grant.
    const purpose=embedding ? 'embedding' : 'chat';
    return {purpose,requiredCapabilities:[purpose],accessUse:'orchestration',nativeAllowed:false,
        isolatedMission:!embedding,imageAttachments:images};
}

export function canConsult(catalog:Catalog,user:User,provider:Provider,route:ModelRoute,embedding:boolean) {
    if (user.role==='viewer') return false;
    const account=catalog.store.require<Account>('account',route.accountId);
    const isolatedMissionAllowed=!embedding && catalog.isolatedMissionAllowed(user,provider,account);
    if (['claude-cli','codex','antigravity'].includes(provider.kind) && !isolatedMissionAllowed) return false;
    if (embedding && !['ollama','gemrouter','openai-compatible','openai-responses'].includes(provider.kind)) return false;
    return !accessPolicyDenial(provider,catalog.accountAccess(account,user),user.id,'orchestration',false,false,
        {includedUsageOnly:catalog.config.includedUsageOnly,isolatedMissionAllowed});
}

export function selectModel(ctx:ConsultContext,target:Target,embedding:boolean,args:Arguments) {
    const {catalog,store}=ctx.orchestrator;
    const user=store.require<User>('user',ctx.user.id);
    const router=new RouteRouter(catalog);
    requireConsult(user.role!=='viewer' && publicText(target.modelId) && !/@|:\/\/|^(?:[a-z]:)?[\\/]|[\p{Cc}\p{Cf}]/iu.test(target.modelId),
        'Scegli un modello dal catalogo autorizzato.');
    const candidates=catalog.models(user).filter(route=>(!ctx.exactRouteId || route.id===ctx.exactRouteId) &&
        route.model===target.modelId && route.enabled &&
        !route.archived && route.discoveryStatus!=='missing').map(route=>{
            const provider=store.require<Provider>('provider',route.providerId);
            return {route,provider,source:inferenceOrigin(provider)==='local' ? 'local' : provider.kind};
        }).filter(item=>!target.source || item.source===target.source);
    const sources=[...new Set(candidates.map(item=>item.source))].sort();
    requireConsult(sources.length<=1,'Nome ambiguo. Specifica source tra '+sources.join(', ')+'.');
    requireConsult(candidates.length,'Modello assente dal catalogo autorizzato.','unavailable');
    const smart=ctx.run.routing?.intelligent;
    const req={...requirements(embedding,!!args.images?.length),localOnly:smart?.preference==='local-only',
        reservePercent:smart?.saveQuota ? smart.reservePercent : undefined};
    const allowed=candidates.filter(({provider,route})=>canConsult(catalog,user,provider,route,embedding));
    requireConsult(allowed.length,'Il profilo non consente deleghe. Usa un modello autorizzato per l’orchestrazione.');
    const rank=['available','unknown','busy','cooldown','unavailable','disabled'];
    const options=allowed.filter(({route})=>!target.reasoning ||
        validReasoningEffort(target.reasoning) && route.supportedReasoningEfforts?.includes(target.reasoning))
        .map(item=>({...item,status:router.availability(user,req,[item.route])[0].status}))
        .sort((a,b)=>rank.indexOf(a.status)-rank.indexOf(b.status) || a.route.id.localeCompare(b.route.id));
    requireConsult(options.length,'Livello di ragionamento non supportato. Controlla list_models.');
    const {route,provider,source,status}=options[0];
    requireConsult(ctx.background || status!=='busy','Modello occupato. Riprova più tardi o usa delegate_task.','busy');
    requireConsult(['available','unknown','busy'].includes(status),
        'Il profilo o la capacità richiesta non è disponibile. Controlla quota, accessi e compatibilità.','unavailable');
    const external=!localInferenceSource(provider);
    const targetOutput=external || embedding ? 0 : reasoningOutputTarget(route,target.reasoning);
    const limit=route.maxOutputTokens ?? Math.max(8192,targetOutput);
    const maximum=embedding ? 0 : args.maxOutputTokens ?? Math.min(4096,reservedResponseTokens(route.contextWindow ?? DEFAULT_CONTEXT_WINDOW,limit));
    requireConsult(maximum<=limit,'Limite di generazione superiore al massimo del modello.');
    return {route,model:{source,modelId:route.model,...(target.reasoning && {reasoning:target.reasoning})},
        external,binding:binding(route,provider),maximum,targetOutput,req,embedding};
}

export type SelectedModel=ReturnType<typeof selectModel>;

export async function consultModel(ctx:ConsultContext,selected:SelectedModel,input:ConsultInput,
    signal:AbortSignal,timeoutMs:number,checkPolicy:()=>void) {
    const {catalog,store}=ctx.orchestrator;
    const {model,embedding,maximum,route}=selected;
    const user=store.require<User>('user',ctx.user.id);
    const creditTokens=input.inputTokens+maximum;
    const guard=()=>{
        signal.throwIfAborted();
        checkPolicy();
        input.recheck();
        const current=store.require<ModelRoute>('model',route.id);
        const provider=store.require<Provider>('provider',current.providerId);
        // Compare the same effective route as the picker, including engine defaults.
        const actual=catalog.withObservedCapabilities(current);
        requireConsult(binding(actual,provider)===selected.binding,'Il modello è cambiato durante l’attesa.');
        const capabilities=actual.effectiveCapabilities ?? actual.capabilities;
        requireConsult(capabilities.includes(embedding ? 'embedding' : 'chat') &&
            (!selected.req.imageAttachments || capabilities.includes('vision')) &&
            (!model.reasoning || actual.supportedReasoningEfforts?.includes(model.reasoning)),
            'Le capacità del modello sono cambiate durante l’attesa.');
    };
    guard();
    const lease=await new RouteRouter(catalog).reserve({
        ...selected.req,user,signal,preferredRouteId:route.id,projectId:ctx.run.projectId,strategy:'pinned',
        automaticSwitch:true,alternativeRouteIds:[],creditTokens,
        activity:{kind:'chat',conversationId:ctx.run.conversationId},
        ...(model.reasoning && {reasoningSelection:{providerId:route.providerId,model:route.model,effort:model.reasoning}}),
        ...(!embedding && {minimumContextTokens:creditTokens}),
        priority:ctx.background ? 'background' : 'interactive',waitForExternal:!!ctx.background,
        // A free engine can still need a residency probe. Occupied synchronous
        // routes have already returned busy, before reading or approving files.
        maxWaitMs:Math.min(timeoutMs,ctx.background ? 300_000 : 5000)
    });
    try {
        guard();
        const {connection,secret,provider}=lease;
        requireConsult(lease.route.id===route.id && !lease.switched,'Il modello selezionato non è disponibile.');
        await catalog.activate(provider.id,signal,undefined,{userId:user.id,runId:ctx.run.id,taskId:ctx.task.id,
            automaticSwitch:lease.automaticSwitch});
        guard();
        ctx.onStart?.();
        if (embedding) {
            const maxEmbeddingChars=catalog.config.providers.find(p=>p.id===provider.id)?.maxEmbeddingChars;
            const result=await embed({connection,secret,signal,model:model.modelId,texts:input.texts,maxEmbeddingChars,
                invokeBatch:(tokens,send)=>lease.invoke(tokens,()=>{guard();return send();})});
            guard();
            requireConsult(result.model===model.modelId && result.dimensions*result.vectors.length<=65_536,
                'I vettori non corrispondono al modello o superano la dimensione consentita.','invalid_output');
            return {dimensions:result.dimensions,vectors:result.vectors,
                ...(result.inputTokens!==undefined && {usage:{inputTokens:result.inputTokens,outputTokens:0}})};
        }
        const selection={id:model.modelId,contextWindow:route.contextWindow,maxOutputTokens:maximum,
            ...reasoningDispatch(route,model.reasoning)};
        const result=await lease.invoke(creditTokens,async onQuota=>{
            guard();
            if (['codex','antigravity'].includes(provider.kind)) {
                const native=await runNativeAgent({connection,model:selection,signal,isolatedText:true,readOnly:true,cwd:'.',
                    observedQuotaReservePercent:Math.max(selected.req.reservePercent ?? 0,observedQuotaReservePercent(route,provider)),approve:async()=>false,
                    onEvent:event=>{if (event.type==='quota') onQuota(normalizeNativeQuota(event.quota));},
                    turnTimeoutMs:timeoutMs,prompt:input.prompt,systemInstructions:input.system});
                return {text:native.text,usage:native.usage,quota:native.quota,toolCalls:native.actions ?? [],finishReason:undefined};
            }
            return ctx.orchestrator.completion({connection,secret,signal,model:selection,messages:structuredClone(input.messages),
                tools:[],onText:()=>{},timeoutMs});
        });
        guard();
        requireConsult(!result.toolCalls.length && !['length','max_tokens','max_output_tokens','MAX_TOKENS'].includes(result.finishReason ?? ''),
            'La consultazione richiede una risposta completa senza chiamate a strumenti.','invalid_output');
        const text=visibleAnswer(result.text);
        requireConsult(text.trim() && text.length<=48_000 && publicText(text),
            'Risposta vuota, troppo lunga o con dati sensibili.','invalid_output');
        return {text,usage:result.usage};
    } finally {lease.release();}
}
