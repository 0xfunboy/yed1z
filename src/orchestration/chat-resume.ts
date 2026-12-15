import type { Conversation, Evidence, Run, User } from '../contracts.ts';
import type { EditorWorkspaces } from '../editor-workspaces.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { chatCanResume, chatResumeNeedsBudget } from '../shared/chat-resume.ts';
import { projectTeamProfile, runTeamProfile } from '../team-profile.ts';
import { assert, now } from '../util.ts';
import { turnAttachments } from '../attachment-scope.ts';
import { validateDiffAttachment } from '../turn-evidence.ts';
import { assertRunAuthority } from './authority.ts';

export interface ResumeOptions {
    permissions?: Record<string,unknown>;
    editorProof?: Record<string,unknown>;
}

/** An explicit continuation uses the unspent allowance first. Old chats may
 * have captured a 128-call ceiling below the effective team limit. Never reset
 * metered totals, bill a retry implicitly or grant more than a fresh request. */
function resumeBudget(app:Orchestrator, run:Run) {
    const b=run.budget;
    const captured=runTeamProfile(app.store,run).limits;
    const current=projectTeamProfile(app.store.require('project',run.projectId)).limits;
    const calls=Math.min(current.maxModelCalls,captured.maxModelCalls);
    const tokens=Math.min(current.maxOutputTokens,captured.maxOutputTokens);
    const renew=chatResumeNeedsBudget(run);
    const previous={...b};
    if (b.callsUsed>=b.maxModelCalls) {
        b.maxModelCalls=b.callsUsed<calls ? calls : b.callsUsed+calls;
    } else b.maxModelCalls=Math.min(b.maxModelCalls,b.callsUsed+calls);
    if (b.maxOutputTokens-b.outputTokensUsed<128) b.maxOutputTokens=b.outputTokensUsed+tokens;
    else b.maxOutputTokens=Math.min(b.maxOutputTokens,b.outputTokensUsed+tokens);
    return {previous,renew};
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
    const task=run.tasks.at(-1);
    assert(thread.projectId===run.projectId && source && source.id===run.sourceMessageId && source.runId===run.id &&
        last?.runId===run.id && (last===source || last.role==='assistant' && last.status==='error' && task?.role==='primary'),
        409,'CONVERSATION_CHANGED','Puoi riprendere solo l’ultimo turno interrotto della conversazione.');
    assert(!thread.messages.some(m=>m.status==='streaming') && (run.status!=='failed' || !store.conversationHasOpenRuns(thread)),
        409,'ACTIVE_RUN','La conversazione ha già un’attività in corso.');
    const spec=run.spec;
    assert(spec && (!task || task.role==='primary' && task.runId===run.id),409,'STATE','Mancano i riferimenti del turno originale.');
    const files=turnAttachments(store,actor,thread,source.attachmentIds ?? []);
    for(const file of files) if(file.diffSelection) validateDiffAttachment(store,file.diffSelection,thread,run);
    const old=spec.editorWorkspace;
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
    }
    app.effectiveProject(actor,run);
    if (task?.context) app.assertCurrentInputs(actor,thread,task.context,run);
    if(options) {
        run.permissions.write &&= options.permissions?.write===true;
        run.permissions.commands &&= options.permissions?.commands===true && (!old?.sessionId || !!automatic);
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
            partialText:text || task.chatResume?.partialText,reason:run.errorCode};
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
            delete previous.inference;
            delete previous.routingNotice;
            delete previous.metrics;
            delete previous.thinking;
            thread.updatedAt=new Date(Math.max(Date.now(),Date.parse(thread.updatedAt)+1)).toISOString();
        }
        task.status='queued';
        delete task.output;
        delete task.inference;
        delete task.error;
        delete task.control;
        delete task.endedAt;
    }
    const {previous,renew}=resumeBudget(app,run);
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
        budgetRenewed:renew,previousBudget:previous},task?.id);
    app.launch(actor,run);
}
