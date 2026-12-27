import { isDeepStrictEqual } from 'node:util';
import { workspaceActionResult } from './workspace-tool-trace.ts';
import { lstat } from 'node:fs/promises';
import { Workspace } from '../execution/workspace.ts';
import { directoryIdentity } from '../execution/workbench-protection.ts';
import { inspectFile } from '../execution/file-inspection.ts';
import { posix } from 'node:path';
import type { Approval, Evidence, Run, RunOperation, Conversation } from '../contracts.ts';
import { inspectRemoteProcess } from '../execution/remote.ts';
import { execute } from '../execution/index.ts';
import { checkDownload, coordinatorDownloads, downloadApproval, downloadPolicy } from '../execution/download.ts';
import type { RunnerReceipt } from '../execution/runner-journal.ts';
import type { ExecutionTarget } from '../execution/types.ts';
import { canonicalWorkspaceResource } from '../resource-quarantine.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { modelDestination } from './model-storage.ts';
import { rootDownloadContext } from './root-download.ts';
import { currentActor } from './authority.ts';
import { now } from '../util.ts';

const inspector = 'system:download-inspector';

// Pre-upgrade turns retained the approved intent, but not a structured copy.
// Require the entire original approval to round-trip, never infer from a label.
export function approvedDownload(target:ExecutionTarget, run:Run, op:RunOperation, approval:Approval) {
    if (approval.operationId!==op.id || approval.runId!==run.id || approval.ownerId!==run.ownerId ||
        approval.kind!=='write' || approval.status!=='approved') return;
    const workspace=run.spec?.workspace;
    const parts=approval.detail.split('\n');
    if (!workspace || parts.length!==6) return;
    const request={kind:'download' as const,url:parts[2].slice('Origine '.length),path:parts[3].slice('Nuovo file '.length),
        sha256:parts[4].slice('SHA-256 '.length),policyDigest:downloadPolicy(target)};
    const expected=downloadApproval(target,workspace,request);
    if (approval.detail===expected.detail && approval.digest===expected.digest && approval.title===expected.title &&
        op.label==='download_file · '+request.path) return {workspace,request};
}

export function needsDownloadCheck(op:RunOperation) {
    return op.kind==='write' && op.state==='uncertain' && (
        op.remoteOperationId===op.id && (!!op.download || op.label.startsWith('download_file · ')) ||
        !op.remoteOperationId && !!op.download?.localParentIdentity);
}

export function needsOperationCheck(op:RunOperation) {
    return needsDownloadCheck(op) || op.kind==='command' && op.state==='uncertain' &&
        op.remoteOperationId===op.id && !!op.resource;
}

const commandInspector='system:command-inspector';
const noLaunchNote='Il server ha registrato il rifiuto o un errore di preparazione prima di avviare il comando.';

// A terminal denial can reach the durable journal just before SSH disconnects.
// The older inspect_process protocol only covers a missing result or a confirmed
// stop. Read the original receipt, then let its runner check liveness under the
// generation fence. A failed exit, an empty transcript or stderr is not proof.
export function unstartedCommandReceipt(r:RunnerReceipt|undefined, target:ExecutionTarget, workspace:string,
    op:RunOperation,native:boolean):r is RunnerReceipt {
    const gate={targetId:target.id,workspace,...(native && {nativeServer:true})};
    if (!r || r.protocol!==2 || r.operationId!==op.id || op.remoteOperationId!==op.id ||
        r.generation!==(target.runnerGeneration??1) || !/^[a-f0-9]{64}$/u.test(r.requestDigest) ||
        !op.resource || op.resource.machineId!==target.resourceMachineId || !isDeepStrictEqual(r.resource,op.resource) ||
        !isDeepStrictEqual(r.processGate,gate) || !r.processIdentity || !Number.isSafeInteger(r.runnerPid) || r.runnerPid<=0 ||
        !r.finishedAt || !(Date.parse(r.startedAt)<=Date.parse(r.finishedAt)) || r.error || r.stopVerifiedAt ||
        r.serviceDigest || r.downloadScope || !isDeepStrictEqual(r.steps,[]) || !isDeepStrictEqual(r.processes,[])) return false;
    const result=r.result;
    if (!result || result.ok!==false || typeof result.output!=='string' || !isDeepStrictEqual(result.evidence,[]) ||
        result.exitCode!==undefined || result.changedFiles!==undefined) return false;
    if (r.state==='denied') return result.denied===true && result.data===undefined;
    return r.state==='failed' && !result.denied &&
        ['preparation_failed','executable_unavailable','workspace_limit'].some(reason=>
            isDeepStrictEqual(result.data,{notStarted:true,reason}));
}

async function confirmUnstartedCommand(target:ExecutionTarget,workspace:string,op:RunOperation,native:boolean,
    signal:AbortSignal,current:()=>boolean) {
    if (!current() || op.evidenceId) return false;
    const request={target,workspace,signal,approve:async()=>false};
    const read=await execute({...request,operation:{kind:'receipt',operationId:op.id}});
    const original=read.data as RunnerReceipt|undefined;
    if (!read.ok || !unstartedCommandReceipt(original,target,workspace,op,native) || !current()) return false;
    const decision={actorId:commandInspector,outcome:'not_applied' as const,executorStopped:true as const,note:noLaunchNote};
    const confirmed=(receipt:RunnerReceipt)=>{
        const {decidedAt,...fields}=receipt.reconciliation??{};
        return !!decidedAt && Date.parse(decidedAt)>=Date.parse(receipt.finishedAt!) && isDeepStrictEqual(fields,decision);
    };
    // A restart between the two journal commits must not overwrite an operator's decision.
    if (original.reconciliation) return confirmed(original);
    const response=await execute({...request,operation:{kind:'reconcile_receipt',operationId:op.id,...decision}});
    const final=response.data as RunnerReceipt|undefined;
    if (!response.ok || !unstartedCommandReceipt(final,target,workspace,op,native) || !confirmed(final)) return false;
    return isDeepStrictEqual(final,{...original,updatedAt:final.updatedAt,reconciliation:final.reconciliation});
}

export async function inspectStoppedCommand(host:Orchestrator,run:Run,op:RunOperation,signal:AbortSignal) {
    if (run.mode!=='chat' || op.kind!=='command' || !needsOperationCheck(op) || host.active.has(run.id) || !op.resource) return;
    const authorized=()=>{
        const actor=currentActor(host.store,run.ownerId,{projectId:run.projectId,trustedExecution:true});
        const project=host.assertRunScope(actor,host.store.projectFor(actor,run.projectId),run);
        const target=host.target(project);
        if (target.kind!=='ssh' || target.id!==run.spec?.targetId || project.workspace!==run.spec.workspace ||
            !target.resourceMachineId || op.resource?.machineId!==target.resourceMachineId) return;
        const workspace=op.executionWorkspace ?? project.workspace;
        if (!workspace) return;
        if (workspace!==project.workspace) {
            if (!run.spec.serverId || !target.workspaceSubdirectoriesOnly || project.workspace!=='.') return;
            host.workbench.assertDestination(actor,run.spec.serverId,target.id,op.resource.path,true);
        }
        return {target,workspace};
    };
    const scope=authorized();
    if (!scope) return;
    const {target,workspace}=scope;
    if ((await canonicalWorkspaceResource(target,workspace)).path!==op.resource.path) return;
    const check=await inspectRemoteProcess(target,workspace,op.id,signal);
    const current=()=>{
        if(signal.aborted || host.active.has(run.id))return false;
        const latest=host.store.require<Run>('run',run.id);
        const same=latest.operations?.find(item=>item.id===op.id);
        return latest.ownerId===run.ownerId && latest.projectId===run.projectId && latest.conversationId===run.conversationId &&
            latest.spec?.targetId===target.id && same?.kind==='command' && needsOperationCheck(same) &&
            same.taskId===op.taskId && same.executionWorkspace===op.executionWorkspace && same.digest===op.digest &&
            same.evidenceId===op.evidenceId && isDeepStrictEqual(same.resource,op.resource) &&
            authorized()?.target===target;
    };
    if (!authorized() || signal.aborted || host.active.has(run.id)) return;
    if (!check) {
        if (await confirmUnstartedCommand(target,workspace,op,run.fullAccess?.serverExecution==='native-v1',signal,current) && current())
            record(host,run,op,signal,{outcome:'not_applied',actorId:commandInspector,note:noLaunchNote},false);
        return;
    }
    if (!check.notStarted) {
        const latest=host.store.require<Run>('run',run.id);
        const operation=latest.operations?.find(o=>o.id===op.id);
        if (!operation || operation.kind!=='command' || !needsOperationCheck(operation) ||
            operation.resource?.path!==op.resource.path || operation.resource.machineId!==op.resource.machineId ||
            operation.taskId!==op.taskId || operation.executionWorkspace!==op.executionWorkspace ||
            operation.digest!==op.digest || operation.evidenceId!==op.evidenceId || latest.ownerId!==run.ownerId ||
            latest.projectId!==run.projectId || latest.conversationId!==run.conversationId) return;
        const task=latest.tasks.find(t=>t.id===operation.taskId);
        if (!task) return;
        const stopped=check.stopped;
        const observed=stopped.evidence[0];
        if (operation.evidenceId) {
            const saved=host.store.require<Evidence>('evidence',operation.evidenceId);
            const [process]=(saved.details?.execution ?? []) as typeof stopped.evidence;
            if (saved.ok || saved.runId!==latest.id || saved.taskId!==task.id || saved.details?.operationId!==operation.id ||
                !process || process.targetId!==target.id || process.workspace!==workspace ||
                process.outputSha256!==observed.outputSha256 || process.startedAt!==observed.startedAt ||
                process.finishedAt!==observed.finishedAt || process.timedOut!==observed.timedOut ||
                process.cancelled!==observed.cancelled || process.terminal?.command!==observed.terminal?.command) return;
        }
        const chat=host.store.require<Conversation>('conversation',run.conversationId);
        const terminal=workspaceActionResult('run_command',stopped).terminal!;
        if(observed.serverStopConfirmed)terminal.nativeStopConfirmed=true;
        else terminal.sandboxStopConfirmed=true;
        const note=observed.timedOut
            ? 'Tempo scaduto. Il server ha confermato l’arresto del comando. I risultati sono parziali.'
            : 'Il server ha confermato l’arresto del comando interrotto. I risultati sono parziali.';
        // evidence() commits its own transaction. Persist a missing receipt
        // before clearing quarantine, so a failed commit leaves the guard in place.
        if (!operation.evidenceId) operation.evidenceId=host.evidence(latest,task,'tool','run_command',false,stopped.output,
            {execution:stopped.evidence,operationId:op.id}).id;
        host.store.transaction(()=>{
            for (const row of [task,...chat.messages.filter(m=>m.runId===run.id && m.role==='assistant')]) {
                const action=row.actions?.find(a=>a.id===op.id);
                if (action) {
                    action.status='failed';
                    action.terminal=terminal;
                    action.evidenceId=operation.evidenceId;
                    delete action.proposedCommand;
                }
            }
            operation.state='failed';
            operation.fileChangesUnavailable=true;
            if (!latest.operations!.some(o=>o.state==='uncertain') && latest.status==='interrupted') {
                latest.phase=latest.error=note;
                latest.errorCode='COMMAND_STOPPED';
                if (task.error && run.error?.endsWith(task.error)) task.error=note;
            }
            chat.updatedAt=new Date(Math.max(Date.now(),Date.parse(chat.updatedAt)+1)).toISOString();
            host.store.put('conversation',chat);
            host.store.put('run',latest);
        });
        host.emit(latest,'operation.updated',note,{operationId:op.id,state:'failed',evidenceId:operation.evidenceId,stopConfirmed:true},task.id);
        host.save(latest);
        return;
    }
    record(host,run,op,signal,{outcome:'not_applied',actorId:'system:command-inspector',
        note:'Il registro del server conferma che il runner si è fermato prima dell’avvio del processo.'},false);
}

/** The node must match its durable request digest and check the executor,
 * parent identity and actual file. A missing reply never authorizes a retry. */
export async function inspectStoppedDownload(host:Orchestrator,run:Run,op:RunOperation,signal:AbortSignal) {
    if (run.mode!=='chat' || !needsDownloadCheck(op) || host.active.has(run.id) || !op.resource) return;
    const actor=currentActor(host.store,run.ownerId,{projectId:run.projectId,trustedExecution:true});
    const project=host.assertRunScope(actor,host.store.projectFor(actor,run.projectId),run);
    const target=host.target(project);
    if (target.id!==run.spec?.targetId || project.workspace!==run.spec.workspace) return;
    const intent=op.download ?? op.approvalIds?.map(key=>host.store.get<Approval>('approval',key))
        .flatMap(a=>a ? approvedDownload(target,run,op,a) ?? [] : [])[0];
    if (!intent) return;
    const {workspace,request}=intent;
    if(workspace!==project.workspace) {
        const shared=modelDestination(host.config,host.workbench,actor,target,project,run);
        if(!shared || shared.workspace!==workspace)return;
        await shared.verify(actor,signal);
    }
    checkDownload(target,request);
    const resource=await canonicalWorkspaceResource(target,workspace);
    if (resource.machineId!==op.resource.machineId || op.resource.path!==posix.join(resource.path,request.path) &&
        (op.download || op.resource.path!==resource.path)) return;
    if (target.kind==='local') {
        // The coordinator owns an exclusive store lock. There is no detached
        // executor to race after its process exits. Never dispatch a download
        // from recovery, only attest the original parent and current contents.
        if (!coordinatorDownloads(target) || !op.download?.localParentIdentity || workspace!==project.workspace ||
            op.remoteOperationId || op.download.queued || !run.spec.serverId) return;
        const root=new Workspace(resource.path,signal);
        const sameParent=async()=>{
            const dir=await root.resolve(posix.dirname(request.path));
            const stat=await lstat(dir);
            return stat.isDirectory() && directoryIdentity(stat)===op.download?.localParentIdentity;
        };
        if(!await sameParent())return;
        const entry=await lstat(await root.resolve(request.path,true)).catch((error:NodeJS.ErrnoException)=>{
            if(error.code!=='ENOENT')throw error;
        });
        if(entry) {
            if(!entry.isFile() || !request.sha256 || entry.nlink!==1)return;
            const operation={kind:'hash-file' as const,path:request.path,sha256:request.sha256};
            const data=await inspectFile({target,workspace,signal,operation,approve:async()=>false},root,operation);
            if(!data.matches || !data.bytes)return;
        }
        if(!await sameParent())return;
        const current=currentActor(host.store,run.ownerId,{projectId:run.projectId,trustedExecution:true});
        host.assertRunScope(current,host.store.projectFor(current,run.projectId),run);
        record(host,run,op,signal,{outcome:entry?'applied':'not_applied',
            note:entry?'SHA-256 e cartella verificati sul coordinatore.':'Destinazione assente nella cartella verificata.',
            actorId:inspector},!!request.sha256);
        return;
    }
    if (target.kind!=='ssh' || op.remoteOperationId!==op.id)return;
    let physical={workspace,remote:request};
    const parent=op.download?.remoteParentIdentity;
    if (workspace==='.') {
        const bind=rootDownloadContext(host.workbench,actor,target,project,run);
        if (!bind || !parent || op.executionWorkspace!==posix.dirname(request.path)) return;
        physical=await bind(request,signal,parent);
    } else if(parent) return;
    const result=await execute({target,workspace:physical.workspace,operation:{kind:'inspect_download',operationId:op.id,actorId:inspector,download:physical.remote},
        signal,approve:async()=>false});
    const receipt=result.data as RunnerReceipt|undefined;
    if (!result.ok || !receipt || receipt.protocol!==2 || receipt.operationId!==op.id ||
        parent && (receipt.generation!==(target.runnerGeneration??1) || receipt.downloadParentIdentity && receipt.downloadParentIdentity!==parent) ||
        receipt.resource.path!==op.resource.path ||
        (target.resourceMachineId ? receipt.resource.machineId!==op.resource.machineId :
            !receipt.resource.machineId.startsWith('local:') && receipt.resource.machineId!==op.resource.machineId)) return;
    const observed=receipt.state==='reconciled' && receipt.reconciliation?.executorStopped && receipt.reconciliation ||
        (['failed','denied','succeeded'].includes(receipt.state) && receipt.result && receipt.result.ok===(receipt.state==='succeeded') &&
            {outcome:receipt.result.ok?'applied' as const:'not_applied' as const,note:'Ricevuta definitiva del download sul server · '+receipt.state,actorId:inspector});
    if (observed) record(host,run,op,signal,observed,!!receipt.downloadStage);
}

function record(host:Orchestrator,run:Run,op:RunOperation,signal:AbortSignal,
    observed:Pick<NonNullable<RunOperation['reconciliation']>,'actorId'|'outcome'|'note'>,resumable:boolean) {
    if (signal.aborted || host.active.has(run.id)) return;
    const latest=host.store.require<Run>('run',run.id);
    const operation=latest.operations?.find(o=>o.id===op.id);
    if (!operation || !needsOperationCheck(operation) || operation.digest!==op.digest || operation.kind!==op.kind ||
        operation.executionWorkspace!==op.executionWorkspace || operation.resource?.path!==op.resource?.path ||
        operation.resource?.machineId!==op.resource?.machineId) return;
    const applied=observed.outcome==='applied';
    const actionText=op.kind==='command'?'Comando non avviato.':applied?'File verificato sul server.':resumable
        ? 'Nessun file pubblicato. Puoi chiedere di riprendere il download con una nuova autorizzazione.'
        : 'Download interrotto. Nessun file pubblicato.';
    operation.reconciliation={outcome:observed.outcome,note:observed.note,actorId:observed.actorId,
        decidedAt:now(),executorStopped:true,evidence:actionText};
    const chat=host.store.require<Conversation>('conversation',run.conversationId);
    const replies=chat.messages.filter(m=>m.runId===run.id && m.role==='assistant');
    for (const row of [...latest.tasks,...replies]) {
        const action=row.actions?.find(a=>a.id===op.id);
        if (action) {action.status=applied?'succeeded':'failed'; action.output=actionText+' '+observed.note;}
    }
    operation.state='reconciled';
    if (!latest.operations!.some(o=>o.state==='uncertain')) {
        latest.phase=actionText+' Puoi continuare in chat.';
        delete latest.error;
        delete latest.errorCode;
        if (latest.status==='interrupted') latest.status='cancelled';
        if (latest.status==='cancelled') for (const message of replies) if (message.status==='error') message.status='cancelled';
    }
    chat.updatedAt=new Date(Math.max(Date.now(),Date.parse(chat.updatedAt)+1)).toISOString();
    host.store.transaction(()=>{
        host.store.put('conversation',chat);
        host.store.put('run',latest);
    });
    host.emit(latest,'operation.reconciled',observed.note,{operationId:op.id,outcome:observed.outcome,actorId:observed.actorId},op.taskId);
    host.save(latest);
}
