import path from 'node:path';
import { constants, type Stats } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { canonicalWorkspaceResource } from '../resource-quarantine.ts';
import { checkDownload, DOWNLOAD_MAX_BYTES } from './download.ts';
import { detachPublishedStage } from './download-stage.ts';
import { processStillRunning } from './process-identity.ts';
import { RunnerJournal, runnerRequestDigest, runnerReservation, type RunnerReceipt } from './runner-journal.ts';
import type { ExecutionTarget, Operation } from './types.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import { Workspace, workspaceRoot } from './workspace.ts';

type Inspect = Extract<Operation,{kind:'inspect_download'}>;
function requireProof(condition:unknown,message:string,code='RUNNER_RECONCILIATION'):asserts condition {
    if (!condition) throw Object.assign(new Error(message),{code,effectDispatched:false});
}
function sameFile(original:Stats, current:Stats | undefined) {
    return current?.isFile() && current.nlink===1 && original.dev===current.dev && original.ino===current.ino &&
        original.ctimeMs===current.ctimeMs && original.mtimeMs===current.mtimeMs && original.size===current.size;
}

/** Never retries, deletes or publishes a workspace file. Protocol 2 downloads have a single
 * atomic publish point. Recover a lost reply only from that exact intent when
 * the original runner cannot write again. Legacy rows reserved the workspace. */
export async function inspectDownload(journal:RunnerJournal,target:ExecutionTarget,workspace:string,
    op:Inspect,generation:number,signal:AbortSignal):Promise<RunnerReceipt> {
    const {download,operationId,actorId}=op;
    requireProof(process.platform==='linux' && target.kind==='local' && download?.kind==='download' &&
        workspace && path.normalize(workspace)!=='.' && !workbenchProtectedPath(workspace) &&
        typeof actorId==='string' && actorId.trim() && actorId.length<=256,'Richiesta di verifica download non valida.');
    checkDownload(target,download);
    const receipt=journal.get(operationId);
    requireProof(receipt,'Ricevuta download non trovata.','RUNNER_NOT_FOUND');
    const resource=await canonicalWorkspaceResource(target,workspace);
    journal.assertWorkspaceScope(target,resource,download);
    const destination=runnerReservation(target,resource,download);
    // The coordinator can rebuild the proposal from an action whose keys were
    // sorted for storage. Compare the original executeTool wire order as well.
    const {url,path:file,sha256,policyDigest}=download;
    const matches=(intent:unknown)=>receipt.requestDigest===runnerRequestDigest(target,workspace,intent,receipt.generation);
    requireProof(receipt.resource.machineId===resource.machineId &&
        (receipt.resource.path===resource.path || receipt.resource.path===destination.path) &&
        (matches(download) || matches({kind:'download',url,path:file,sha256,policyDigest})),
        'La richiesta non corrisponde al download registrato.','RUNNER_ID_CONFLICT');
    const verifySuccess=receipt.state==='succeeded' && !!receipt.downloadScope;
    if (!verifySuccess && receipt.state!=='running' && receipt.state!=='uncertain') return receipt;
    requireProof(!receipt.processes?.length && !receipt.steps.length && !processStillRunning(receipt.runnerPid,receipt.processIdentity),
        'Esecutore del download ancora attivo.','RUNNER_STILL_RUNNING');

    const parent=path.dirname(download.path);
    const resolveParent=async()=>{
        const root=await workspaceRoot(target.workspaceRoot,workspace);
        requireProof(root===resource.path,'Workspace del download cambiato.');
        return new Workspace(root,signal).resolve(parent);
    };
    const dir=await open(await resolveParent(),constants.O_DIRECTORY|constants.O_NOFOLLOW|constants.O_RDONLY);
    try {
        const original=await dir.stat();
        requireProof(receipt.downloadParentIdentity ? receipt.downloadParentIdentity===directoryIdentity(original)
            : original.birthtimeMs<=Date.parse(receipt.startedAt)+1,'La cartella del download è stata sostituita.');
        const file=path.join('/proc/self/fd/'+dir.fd,path.basename(download.path));
        const inspect=()=>lstat(file).catch((e:NodeJS.ErrnoException)=>{if(e.code!=='ENOENT')throw e;return undefined;});
        if(receipt.downloadStage)detachPublishedStage(journal,operationId,file);
        const entry=await inspect();
        requireProof(!verifySuccess || entry,'File confermato non più presente.');
        if (entry) {
            requireProof(download.sha256 && entry.isFile() && entry.nlink===1 && entry.size>0 && entry.size<=DOWNLOAD_MAX_BYTES,
                'Esiste un file che non può essere verificato automaticamente.');
            const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
            try {
                requireProof(sameFile(entry,await handle.stat()),'File del download cambiato.');
                const hash=createHash('sha256');
                signal.throwIfAborted();
                for await(const chunk of handle.createReadStream({signal,autoClose:false,highWaterMark:1024**2,end:entry.size-1})) hash.update(chunk);
                requireProof(hash.digest('hex')===download.sha256,'SHA-256 del file diverso da quello richiesto.');
            } finally { await handle.close(); }
        }
        const current=await inspect();
        requireProof((entry ? sameFile(entry,current) : !current) &&
            directoryIdentity(await lstat(await resolveParent()))===directoryIdentity(original),
            'Percorso del download cambiato durante la verifica.');
        signal.throwIfAborted();
        if(verifySuccess)return receipt;
        const note='Verifica automatica, esecutore terminato. '+download.path+
            (entry ? ' · '+entry.size+' byte · SHA-256 verificato '+download.sha256 : ' · destinazione assente, nessun file pubblicato.');
        return journal.reconcile({kind:'reconcile_receipt',operationId,actorId,executorStopped:true,
            outcome:entry?'applied':'not_applied',note},generation);
    } finally { await dir.close(); }
}
