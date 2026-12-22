import { bindFullAccess } from '../full-access.ts';
import { taskStep } from './task-timeline.ts';
import type { Artifact, Conversation, Evidence, Run, User, ModelRoute } from '../contracts.ts';
import { ATTACHMENT_IMAGE_TOKENS, estimateTokens } from '../context.ts';
import { RouteRouter } from '../routing.ts';
import { canRelayImages } from './chat-media.ts';
import type { EditorWorkspaces } from '../editor-workspaces.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { chatCanResume, chatResumeNeedsBudget } from '../shared/chat-resume.ts';
import { resumedChatBudget } from './chat-budget.ts';
import { localHandoverEffort } from './chat-handover.ts';
import { assert, now } from '../util.ts';
import { turnAttachments } from '../attachment-scope.ts';
import { validateDiffAttachment } from '../turn-evidence.ts';
import { assertRunAuthority } from './authority.ts';
import { priorRunnerInstalls } from '../workbench-provision.ts';

export interface ResumeOptions {
    fullAccessGrantId?: unknown;
    permissions?: Record<string,unknown>;
    editorProof?: Record<string,unknown>;
    routeId?: string;
}

/** Check the new route before touching the interrupted turn. Admission still
 * rechecks the full policy after the queue and before every provider call. */
function assertResumeRoute(app:Orchestrator, actor:User, run:Run, routeId:string, files:Artifact[]) {
    const route=app.catalog.models(actor).find(model=>model.id===routeId);
    assert(route,404,'NOT_FOUND','Modello non disponibile.');
    const task=run.tasks.at(-1), spec=run.spec!;
    assert(route.id!==(task?.routeId ?? run.routeId),409,'ROUTING','Scegli un modello diverso o riprendi con quello attuale.');
    const images=new Map(files.filter(file=>file.kind==='attachment' && file.encoding && file.mime.startsWith('image/')).map(file=>[file.id,file]));
    const needVision=images.size>0 && !canRelayImages(run,images,()=>app.catalog.media?.models(actor) ?? []);
    const tokens=estimateTokens(task?.instruction ?? run.goal);
    const [report]=new RouteRouter(app.catalog).availability(actor,{
        localOnly:run.routing?.intelligent?.preference==='local-only',purpose:'chat',accessUse:'interactive',isolatedChat:true,
        nativeAllowed:!spec.editorWorkspace?.windowRoot && !spec.serverScope && !spec.serverId &&
            ['admin','operator'].includes(actor.role) && app.config.targets.some(t=>t.id===spec.targetId && t.kind==='local'),
        minimumQualityTier:run.routing?.minimumQualityTier,imageAttachments:needVision,creditTokens:Math.max(1,tokens),
        minimumContextTokens:tokens+1500+(needVision ? images.size*ATTACHMENT_IMAGE_TOKENS : 0)
    },[route]);
    assert(['available','busy','unknown'].includes(report.status),report.quotaLimited ? 429 : 409,
        report.quotaLimited ? 'QUOTA' : 'ROUTING',report.reason);
    return route;
}

export function recordedTerminal(app:Orchestrator, run:Run) {
    const task=run.tasks.at(-1);
    if(!run.spec?.terminal || !task?.chatResume) return;
    for (const key of task.evidenceIds) {
        const proof=app.store.get<Evidence>('evidence',key);
        if(proof?.runId===run.id && proof.taskId===task.id && proof.kind==='tool' && proof.details?.terminal===true) {
            const denied=typeof proof.details.denied==='boolean' ? proof.details.denied : undefined;
            return {proof,ok:proof.ok,denied,output:proof.output};
        }
    }
}

/** Called synchronously with a fresh, detached run. No partial transcript or
 * budget update is committed when a check fails. The normal drive path still
 * reacquires the workspace and checks the host after any wait. */
export function resumeChat(app:Orchestrator, editor:EditorWorkspaces|undefined, user:User, run:Run, options?:ResumeOptions) {
    const {store}=app;
    assert(!app.active.has(run.id) && chatCanResume(run),409,'STATE','Il turno non è riprendibile.');
    assert(user.id===run.ownerId,403,'RUN_PERMISSION','Solo il titolare può riprendere la propria chat.');
    const actor=assertRunAuthority(store,run);
    const project=store.projectFor(actor,run.projectId);
    const thread=store.own<Conversation>(actor,'conversation',run.conversationId);
    const last=thread.messages.at(-1);
    const source=thread.messages.findLast(m=>m.role==='user');
    let task=run.tasks.at(-1);
    assert(thread.projectId===run.projectId && source && source.id===run.sourceMessageId && source.runId===run.id &&
        last?.runId===run.id && (last===source || last.role==='assistant' && last.status==='error' && task?.role==='primary'),
        409,'CONVERSATION_CHANGED','Puoi riprendere solo l’ultimo turno interrotto della conversazione.');
    assert(!thread.messages.some(m=>m.status==='streaming') && (run.status!=='failed' || !store.conversationHasOpenRuns(thread)),
        409,'ACTIVE_RUN','La conversazione ha già un’attività in corso.');
    const spec=run.spec;
    assert(spec && (!task || task.role==='primary' && task.runId===run.id),409,'STATE','Mancano i riferimenti del turno originale.');
    const files=turnAttachments(store,actor,thread,source.attachmentIds ?? []);
    for(const file of files) if(file.diffSelection) validateDiffAttachment(store,file.diffSelection,thread,run);
    const requested=options?.fullAccessGrantId;
    if (requested!==undefined) {
        bindFullAccess(store,actor,thread,project,requested);
        // A resumed turn may only keep the grant originally signed for it.
        // Never upgrade an older Manual or Automatic run by changing models.
        assert(requested===run.fullAccess?.grantId,409,'FULL_ACCESS_CHANGED',
            'Full Access è cambiato. Riprendi in Manuale o avvia un nuovo turno.');
    }
    const old=spec.editorWorkspace;
    let previousDefinitionDigest:string|undefined;
    let automatic:string|undefined;
    if(old?.sessionId) {
        assert(editor && !project.targetId && JSON.stringify(thread.editorChatFolder)===JSON.stringify(spec.editorChatFolder),
            409,'WORKSPACE_CHANGED','Ricollega la cartella originale in VS Code.');
        const binding=editor.launch(actor,project,options?.editorProof,thread.editorChatFolder);
        const fresh=binding.proof;
        assert(fresh?.sessionId && fresh.machineIdentity===old.machineIdentity && fresh.directoryIdentity===old.directoryIdentity &&
            fresh.path===old.path && binding.targetId===spec.targetId && binding.workspace===spec.workspace,
            409,'WORKSPACE_CHANGED','Riprendi dalla stessa macchina e dalla stessa cartella in VS Code.');
        automatic=fresh.automaticTurn;
        if(automatic) assert(run.permissions.commands && fresh.windowRoot && project.ownerId===actor.id &&
            ['admin','operator'].includes(actor.role) && options?.permissions?.commands===true,403,'EDITOR_AUTOMATIC',
            'La ripresa non può ampliare i permessi del turno.');
        spec.editorWorkspace={...fresh};
        delete spec.editorWorkspace.automaticTurn;
    } else {
        const destination=app.assertRunScope(actor,project,run);
        if(!old) assert(destination.targetId===spec.targetId && destination.workspace===spec.workspace,
            409,'WORKSPACE_CHANGED','Riprendi dalla cartella originale della chat.');
        // A managed SSH update installs a new content-addressed runner path.
        // Recompute the entire signed-off configuration for both versions,
        // never accepting a change of workspace, journal, permissions or host.
        if (!old && !spec.terminal && spec.serverId && spec.definitionDigest && spec.resource && spec.targetId) {
            const target=app.config.targets.find(item=>item.id===spec.targetId);
            const captured={...destination,releaseProfile:spec.releaseProfile,verifyRecipeIds:spec.verifyRecipeIds,
                deploymentRecipeId:spec.deploymentRecipeId};
            const current=app.definitionDigest(captured);
            if (current && current!==spec.definitionDigest && target && target.resourceMachineId===spec.resource.machineId &&
                priorRunnerInstalls(store,spec.serverId,target).some(previous=>
                    app.targetDefinitionDigest(captured,previous)===spec.definitionDigest)) {
                previousDefinitionDigest=spec.definitionDigest;
                spec.definitionDigest=current;
            }
        }
    }
    app.effectiveProject(actor,run);
    if (task?.context) app.assertCurrentInputs(actor,thread,task.context,run);
    const replacement=options?.routeId;
    const previousRouteId=task?.routeId ?? run.routeId;
    let adjustment:string|undefined;
    if(replacement!==undefined) {
        const route=assertResumeRoute(app,actor,run,replacement,files);
        const next=localHandoverEffort(app,store.get<ModelRoute>('model',previousRouteId),route,run.reasoningEffort);
        // A stop while waiting for the initial workspace lease has no task yet.
        if(!task) {
            assert(!run.operations?.length,409,'CHAT_RESUME','Manca il punto di ripresa delle operazioni registrate.');
            task=app.task(run,'Orchestratore','primary',run.goal,replacement,[]);
            run.tasks.push(task);
        }
        // Pin only this turn. The source message, attempt history and saved
        // conversation preference still identify the original selection.
        run.routeId=task.routeId=replacement;
        run.routing={...run.routing,strategy:'pinned',accountSelection:undefined,intentRouting:false,fallbackRouteIds:[]};
        task.accountSelection='pinned';
        delete task.routing;
        delete task.quotaFallbackFrom;
        run.reasoningEffort=next.effort;
        adjustment=next.adjustment;
    }
    if(options) {
        const keepGrant=!run.fullAccess || run.fullAccess.grantId===requested;
        if(!keepGrant)delete run.fullAccess;
        run.permissions.write &&= keepGrant && options.permissions?.write===true;
        run.permissions.commands &&= keepGrant && options.permissions?.commands===true && (!old?.sessionId || !!automatic);
        run.permissions.deploy=false;
    }

    const at=now();
    if(task) {
        const previous=last.role==='assistant' ? last : undefined;
        // A crash can leave the task's streaming checkpoint ahead of the transcript.
        const partial=previous?.source==='model'
            ? task.output?.startsWith(previous.text) ? task.output : previous.text
            : undefined;
        const text=partial && partial!==run.error ? partial : undefined;
        task.chatResume={at,actionCount:task.actions?.length ?? 0,evidenceCount:task.evidenceIds.length,
            partialText:text || task.chatResume?.partialText,reason:run.errorCode,
            ...(replacement!==undefined || task.chatResume?.modelChanged ? {modelChanged:true} : {})};
        if(spec.terminal && (run.operations?.length || task.actions?.length)) {
            assert(recordedTerminal(app,run),409,'TERMINAL_ALREADY_DISPATCHED',
                'Il comando è già stato proposto ma manca una ricevuta verificata. Controlla l’esito prima di continuare.');
        }
        if(previous) {
            if(text) (previous.interruptions ??= []).push({at:run.updatedAt,afterActions:task.chatResume.actionCount,text});
            previous.status='streaming';
            previous.text='';
            previous.source='model';
            previous.actions=task.actions;
            if(replacement!==undefined) {
                previous.routeId=replacement;
                previous.reasoningEffort=run.reasoningEffort;
            }
            delete previous.inference;
            delete previous.routingNotice;
            delete previous.metrics;
            delete previous.thinking;
            thread.updatedAt=new Date(Math.max(Date.now(),Date.parse(thread.updatedAt)+1)).toISOString();
        }
        taskStep(task,'resume',{title:replacement?'Ripresa con un altro modello':'Ripresa del turno',
            ...(replacement && {previous:store.get<ModelRoute>('model',previousRouteId)?.label,model:store.get<ModelRoute>('model',replacement)?.label}),
            reason:'Riparto dalle ricevute registrate rispettando i permessi del turno.'+(adjustment ?? '')});
        task.status='queued';
        delete task.output;
        delete task.inference;
        delete task.error;
        delete task.control;
        delete task.endedAt;
    }
    const previous=run.budget, renew=chatResumeNeedsBudget(run);
    run.budget=resumedChatBudget(run,project.teamProfile);
    run.status='queued';
    run.phase='Ripresa dal punto di interruzione';
    delete run.error;
    delete run.errorCode;
    if (automatic) editor!.bindAutomaticTurn(run,automatic);
    else if (old?.sessionId) editor!.releaseAutomaticTurn(run);
    try {
        run.updatedAt=new Date(Math.max(Date.now(),Date.parse(run.updatedAt)+1)).toISOString();
        store.transaction(()=>{
            store.put('conversation',thread);
            store.put('run',run);
        });
    } catch (error) {
        if(automatic) editor!.releaseAutomaticTurn(run);
        throw error;
    }
    app.emit(run,'run.updated',run.phase,{status:run.status});
    app.emit(run,'chat.resumed',run.phase,{actorId:actor.id,afterActions:task?.chatResume?.actionCount ?? 0,
        ...(replacement!==undefined && {previousRouteId,routeId:replacement}),
        ...(previousDefinitionDigest && {previousDefinitionDigest,definitionDigest:spec.definitionDigest}),
        budgetRenewed:renew,previousBudget:previous},task?.id);
    app.launch(actor,run);
}
