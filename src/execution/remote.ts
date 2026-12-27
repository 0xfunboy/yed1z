import { serverCapability,serverCommandDigest } from './server-command.ts';
import { sha256 } from './workspace.ts';
import { confirmedProcessStop } from './process-outcome.ts';
import { canonicalWorkspaceResource } from '../resource-quarantine.ts';
import { INSPECTION_DURATION_MS, validateFileInspection } from './file-inspection.ts';
import { workbenchProtectedPath } from './workbench-protection.ts';
import { adminExplorerCapability, fileInspectionCapability, fileReservationCapability, fileTrashCapability, observeRunnerFileCapabilities, supportsFileReservations } from './runner-capabilities.ts';
import { checkDownload, downloadApproval, DOWNLOAD_DURATION_MS } from './download.ts';
import { APPROVAL_CAPABILITY, CHAT_APPROVAL_MS, LEGACY_REMOTE_APPROVAL_MS, RUNNER_APPROVAL_MS } from './approval-window.ts';
import { isInfrastructureOperation, isWorkspaceMutation, validOperationId } from './types.ts';
import { isDeepStrictEqual } from 'node:util';
import { ASSET_TRANSFER, AssetSender, observeAssetSupport } from './asset-transfer.ts';
import { UPLOAD_CAPABILITY, type UploadRequest } from './explorer-upload.ts';
import type { AssetExportRequest, ResolvedAsset } from './asset-export.ts';
import { infrastructureAgreement, restartApproval, validateInfrastructureResult } from './infrastructure.ts';
import { rememberPrerequisites } from './infra-prerequisites.ts';
import { requireInfrastructureOperation, type InfrastructureOperation } from './infrastructure-policy.ts';
import { isRemoteGit } from './remote-git-types.ts';
import { setTimeout as wait } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { MAX_OUTPUT_BYTES } from '../output-file.ts';
import { randomUUID } from 'node:crypto';
import { cleanEnvironment } from './process.ts';
import type { ExecutionApproval, ExecutionRequest, ExecutionResult, ExecutionTarget } from './types.ts';

const MAX_FRAME = 2_000_000;
export class RemoteExecutionUncertainError extends Error {
  readonly code='REMOTE_UNCERTAIN';
  readonly operationId?:string;
  constructor(message:string,operationId?:string){super(message);this.name='RemoteExecutionUncertainError';this.operationId=operationId;}
}
export function quoteRemote(value: string): string {
  if (!value || value.includes('\0') || /[\r\n]/.test(value) || value.length > 4096) throw new Error('Invalid configured SSH argument.');
  return "'" + value.replace(/'/g, "'\\''") + "'";
}
export function sshArguments(target: ExecutionTarget): string[] {
  const host = target.sshHost;
  if (!host || !/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,250}$/.test(host)) throw new Error('SSH requires a preconfigured host alias, not a URL or shell expression.');
  const port = target.sshPort;
  if (port !== undefined && (!Number.isSafeInteger(port) || port < 1 || port > 65535)) throw new Error('Invalid configured SSH port.');
  const argv = ['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2'];
  if (port !== undefined) argv.push('-p', String(port));
  const remote = [target.remoteNode ?? 'node',target.remoteRunner ?? '/opt/yed1z/dist/runner.mjs','--config',target.remoteConfig ?? '/etc/yed1z/node.json','--target',target.id].map(quoteRemote).join(' ');
  argv.push('--',host,remote);return argv;
}
export function executeRemoteAsset(request:AssetExportRequest|UploadRequest, read:ResolvedAsset['read']):Promise<ExecutionResult> {
  const asset=new AssetSender(request,read);
  return executeRemote({...request,operation:asset.intent},asset);
}
/** Inspect only the original, journal-gated process. Never resubmit its argv. */
export async function inspectRemoteProcess(target:ExecutionTarget, workspace:string, operationId:string, signal:AbortSignal) {
  if (target.kind!=='ssh' || !target.resourceMachineId || !validOperationId(operationId)) return;
  const resource=await canonicalWorkspaceResource(target,workspace);
  const proof=await executeRemoteOnce({target,workspace,signal,operation:{kind:'inspect_process',operationId,resource,includeStopped:true},approve:async()=>false});
  if (!proof.ok || !proof.data || signal.aborted) return;
  const {stopped,notStarted,...binding}=proof.data as {stopped?:ExecutionResult;notStarted?:boolean};
  if (!isDeepStrictEqual(binding,{operationId,generation:target.runnerGeneration??1,targetId:target.id,workspace,resource})) return;
  if (notStarted===true && !stopped) return {notStarted:true} as const;
  if (notStarted===false && stopped?.ok===false && !stopped.denied && typeof stopped.output==='string' &&
      confirmedProcessStop(stopped.evidence,target.id,workspace,operationId,(stopped.data as {serverExecution?:string})?.serverExecution==='native-v1')) return {notStarted:false,stopped} as const;
}

/** One-shot SSH runner. The optional asset stream is a correlated reply to an
 * approved, versioned export and cannot be invoked by an ordinary tool request. */
export async function executeRemote(request: ExecutionRequest, asset?:AssetSender): Promise<ExecutionResult> {
  if (request.operation.kind==='process' && request.operationId && !asset) {
    try { return await executeRemoteOnce(request); }
    catch (error) {
      if (!(error instanceof RemoteExecutionUncertainError) || request.signal.aborted ||
          error.operationId!==request.operationId) throw error;
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(12_000)]);
      const stopped=await inspectRemoteProcess(request.target,request.workspace??'.',request.operationId,signal).catch(()=>undefined);
      if (!stopped) throw error;
      if (!stopped.notStarted) return stopped.stopped;
      return {ok:false,output:'Comando non avviato. Il registro del server conferma che il processo non è partito.',
        data:{notStarted:true,reason:'runner_stopped'},evidence:[]};
    }
  }
  if(request.operation.kind!=='download' || !request.operation.sha256 || !request.target.workspaceDurableDownloads)
    return executeRemoteOnce(request,asset);
  if(!request.downloadScope || !/^[0-9a-f]{64}$/u.test(request.downloadScope))
    throw new Error('Missing durable download scope.');
  const continuity:DownloadAssignment={scope:request.downloadScope,resume:false,retryable:false};
  for(let attempt=0;;attempt++) {
    continuity.retryable=false;
    try {return await executeRemoteOnce(request,asset,continuity);}
    catch(e) {
      if(!continuity.intent)throw e;
      if(!continuity.retryable || request.signal.aborted || attempt>=5 || Date.now()>=continuity.deadline!)
        throw new RemoteExecutionUncertainError('Collegamento interrotto. Verifica del download sul server necessaria.',request.operationId);
      continuity.resume=true;
      request.onEvent?.({type:'execution',targetId:request.target.id,kind:'download',
        message:'Riconnessione al trasferimento in corso · tentativo '+(attempt+1)});
      await wait(500*2**attempt,undefined,{signal:request.signal}).catch(()=>{});
    }
  }
}
interface DownloadAssignment {
  scope:string;
  resume:boolean;
  retryable:boolean;
  intent?:string;
  deadline?:number;
}
async function executeRemoteOnce(request:ExecutionRequest,asset?:AssetSender,continuity?:DownloadAssignment):Promise<ExecutionResult> {
  const intent=()=>JSON.stringify([request.operationId,request.workspace,request.target.id,request.target.nodeId,
    request.target.workspaceRoot,request.target.resourceMachineId,request.target.runnerGeneration,request.downloadScope,
    sshArguments(request.target),request.operation]);
  if(continuity?.resume && continuity.intent!==intent())throw new Error('Download assignment changed.');
  request.signal.throwIfAborted(); const args=sshArguments(request.target),operationId=request.operationId??`op_${randomUUID().replaceAll('-','')}`,generation=request.target.runnerGeneration??1;
  const gitOperation = isRemoteGit(request.operation.kind);
  if ((request.operation.kind==='receive-asset' || request.operation.kind==='receive-upload' || asset) &&
      (!asset || asset.intent!==request.operation || !validOperationId(request.operationId) || !request.assertWritable))
    throw new Error('Missing authorized asset transfer.');
  let infrastructure:InfrastructureOperation|undefined, infrastructureBinding:string|undefined;
  if (isInfrastructureOperation(request.operation)) {
    requireInfrastructureOperation(request.operation,request.target.infrastructure);
    if (!validOperationId(operationId) || request.operation.kind === 'restart-service' && !request.operationId)
      throw new Error('Service restart requires a durable operation ID.');
    infrastructure = JSON.parse(JSON.stringify(request.operation));
    infrastructureBinding = infrastructureAgreement(request.target);
  }
  const requiredCapabilities = ['durable-receipts','workspace-admission','artifact-snapshot','version-health','step-receipts', ...(gitOperation ? ['remote-git-v1'] : []), ...(['browse-directory','attest-workspace','inspect-file'].includes(request.operation.kind) ? ['workbench-read'] : []), ...(request.operation.kind === 'scan-workbench' ? ['workbench-scan'] : []), ...(['trash-workbench-entry','inspect-workbench-entry'].includes(request.operation.kind) ? ['workbench-trash'] : [])];
  if (request.operation.kind === 'inspect_process') requiredCapabilities.push('inspect-process-v1');
  if (request.operation.kind === 'create-directory') requiredCapabilities.push('create-directory');
  if (request.operation.kind === 'trash-workbench-entry' && request.operation.boundedPath)
    requiredCapabilities.push(fileTrashCapability);
  const inspection=request.operation.kind==='hash-file' ? request.operation : undefined;
  if (inspection) requiredCapabilities.push(fileInspectionCapability);
  const download=request.operation.kind==='download' ? request.operation : undefined;
  if (download) {
    if (!request.assertWritable || !validOperationId(request.operationId) || !request.workspace || request.workspace==='.')
      throw new Error('Missing authorized download workspace.');
    checkDownload(request.target,download);
    requiredCapabilities.push('workspace-download-v1');
    if(continuity) requiredCapabilities.push('workspace-download-resume-v1');
  }
  if (request.operation.kind === 'inspect_download') {
    checkDownload(request.target,request.operation.download);
    requiredCapabilities.push('inspect-download-v1');
  }
  if (asset) requiredCapabilities.push(request.operation.kind==='receive-upload' ? UPLOAD_CAPABILITY : ASSET_TRANSFER);
  if (request.operation.kind==='process' && request.operation.serverExecution || request.operation.kind==='command-capability' && request.operation.direct)requiredCapabilities.push(serverCapability);
  if (request.operation.kind === 'process') requiredCapabilities.push('controlled-process-v1');
  if (request.operation.kind === 'command-capability') requiredCapabilities.push('command-capability-v1');
  if (request.operation.kind === 'scan-workbench' && 'destination' in request.operation && request.operation.destination) requiredCapabilities.push('chat-destination-v1');
  if (request.operation.kind === 'scan-workbench' && request.operation.path) requiredCapabilities.push('workbench-scan-path-v1');
  if (request.operation.kind === 'inspect-terminal') requiredCapabilities.push('terminal-inspection-v1');
  if (infrastructure) requiredCapabilities.push('infrastructure-v1');
  if ((request.operation.kind === 'write' || request.operation.kind === 'create-directory') && request.operation.boundedPath) {
    requiredCapabilities.push('bounded-workbench-write-v1');
    if (supportsFileReservations(request.target)) requiredCapabilities.push(fileReservationCapability);
  }
  if (request.operation.kind === 'prepare' && request.operation.parentIdentity !== undefined) requiredCapabilities.push('workbench-folder-create');
  if (request.operation.kind.startsWith('worktree-')) requiredCapabilities.push('managed-worktrees-v1');
  const adminRead = 'adminBrowse' in request.operation && request.operation.adminBrowse;
  // Older runners can still return their ordinary listings. Opening a protected
  // directory or file must never silently downgrade to a generic read.
  if (adminRead && 'path' in request.operation && request.operation.path && workbenchProtectedPath(request.operation.path))
    requiredCapabilities.push(adminExplorerCapability);
  const maxFrame = (request.operation.kind === 'read-output' && request.operation.raw ||
      request.operation.kind==='inspect-file' && adminRead) ? 4 * Math.ceil(MAX_OUTPUT_BYTES / 3) + 32768 : MAX_FRAME;
  let inspectionCheck:Promise<void>|undefined;
  let inventoryBinding:string|undefined, missing:unknown;
  const result = await new Promise<ExecutionResult>((resolve,reject)=>{
    const child=spawn('ssh',args,{shell:false,env:cleanEnvironment(),detached:process.platform!=='win32',stdio:['pipe','pipe','pipe']});
    let buffer='', stderr='', settled=false, done:ExecutionResult|undefined, stopping=false,dispatched=false,negotiated=false;
    const pending=new Set<string>();
    let downloadApproved:boolean|undefined;
    let downloadGrantSent=false;
    let restartApproved:boolean|undefined, serverApproved:boolean|undefined;
    const safeCodes=new Set(['RUNNER_REQUEST','RUNNER_GENERATION','RUNNER_FENCED','RUNNER_ID_CONFLICT','RESOURCE_QUARANTINED','RUNNER_PROTOCOL_REQUIRED','RUNNER_RECONCILIATION','RUNNER_STILL_RUNNING','RUNNER_RECEIPT_STATE','RUNNER_NOT_FOUND','WORKSPACE_SCOPE','RUNNER_STATE_PROTECTED']);
    if (infrastructure) safeCodes.add('INFRA_POLICY');
    const uncertain=(error:unknown)=>{
      const {effectDispatched,code} = (error ?? {}) as {effectDispatched?:boolean;code?:string};
      const rejectedBeforeEffect = restartApproved !== true && effectDispatched === false && code && safeCodes.has(code);
      return dispatched && isWorkspaceMutation(request.operation.kind) && !rejectedBeforeEffect
        ? new RemoteExecutionUncertainError(error instanceof Error?error.message:'Remote execution outcome unknown.',operationId) : error;
    };
    const stop=()=>{if(stopping)return;stopping=true;const pid=child.pid;if(pid&&process.platform!=='win32'){try{process.kill(-pid,'SIGTERM');}catch{}const timer=setTimeout(()=>{try{process.kill(-pid,'SIGKILL');}catch{}},500);timer.unref();}else child.kill('SIGKILL');};
    const fail=(error:unknown)=>{if(settled)return;settled=true;cleanup();stop();reject(uncertain(error));};
    // EOF cancels the GET on the node without destroying its reply channel.
    // Wait briefly for the durable terminal receipt. A broken transport still
    // leaves an uncertain operation for the download-only inspection protocol.
    let draining=false;
    const interrupt=(error:Error)=>{
      if (!download || !dispatched) return fail(error);
      if (draining || settled) return;
      draining=true;
      if(continuity && downloadGrantSent)request.onEvent?.({type:'execution',targetId:request.target.id,kind:'download',
        message:'Stop richiesto. Attendo la conferma del runner.'});
      approvalChannel.abort();
      clearTimeout(timer);
      timer=setTimeout(()=>fail(error),4_000);
      if (!child.stdin.writableEnded) child.stdin.end(continuity ? JSON.stringify({type:'stop-download',operationId})+'\n' : '');
    };
    const onAbort=()=>interrupt(new Error(inspection ? 'File inspection cancelled.' : 'Remote execution interrupted. Side effects may have occurred; verify before retrying.'));
    const timeoutMs = inspection ? INSPECTION_DURATION_MS+60_000 : infrastructure?.kind === 'inspect-infrastructure' ? 45_000 : infrastructure ? 375_000 : 1_800_000;
    const expire=()=>interrupt(new Error(inspection ? 'File inspection deadline exceeded.' : 'Remote runner deadline exceeded. Inspect the workspace before retrying.'));
    let timer=setTimeout(expire,timeoutMs), deadline=Date.now()+timeoutMs;
    let maxWaitMs=LEGACY_REMOTE_APPROVAL_MS;
    const approvalChannel=new AbortController();
    const approve:ExecutionRequest['approve']=async proposal=>{
      if (settled || done || approvalChannel.signal.aborted) return false;
      const remaining=Math.max(1,deadline-Date.now());
      // Only a correlated human decision can suspend the execution clock.
      // Retain a separate bounded transport deadline for an unresponsive peer.
      clearTimeout(timer);
      timer=setTimeout(expire,RUNNER_APPROVAL_MS+30_000);
      try {
        return await request.approve(proposal,{maxWaitMs,signal:approvalChannel.signal})===true &&
          !request.signal.aborted && !approvalChannel.signal.aborted;
      } finally {
        if(!settled && !draining) {
          clearTimeout(timer);
          deadline=Date.now()+remaining;
          timer=setTimeout(expire,remaining);
        }
      }
    };
    const helloTimer=setTimeout(()=>fail(new Error('Runner protocol 2 negotiation timed out. No operation was sent.')),15_000);
    const cleanup=()=>{clearTimeout(timer);clearTimeout(helloTimer);approvalChannel.abort();request.signal.removeEventListener('abort',onAbort);};
    const frame=async(line:string)=>{
      if(!line.trim()||settled)return;
      if(line.length>maxFrame)throw new Error('Remote protocol frame exceeds limit.');
      let data:unknown;
      try { data=JSON.parse(line); } catch { throw new Error('Invalid remote protocol frame.'); }
      if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Invalid remote protocol frame.');
      const value=data as Record<string,unknown>;
      if(value.type==='hello'){
        const capabilities=value.capabilities;
        if(!negotiated && value.protocol===2 && value.generation===generation && Array.isArray(capabilities))
          observeAssetSupport(request.target,capabilities);
        if(negotiated || value.protocol!==2 || value.generation!==generation || !Array.isArray(capabilities) ||
            !requiredCapabilities.every(name=>capabilities.includes(name))) {
          observeRunnerFileCapabilities(request.target,[]);
          throw new Error('Runner capabilities do not satisfy protocol 2. Upgrade the node before dispatch.');
        }
        if (infrastructure && value.infrastructureBinding !== infrastructureBinding) throw new Error('Infrastructure target or policy mismatch.');
        observeRunnerFileCapabilities(request.target,capabilities);
        if(capabilities.includes(APPROVAL_CAPABILITY))maxWaitMs=CHAT_APPROVAL_MS;
        clearTimeout(helloTimer);negotiated=true;request.signal.throwIfAborted();
        if(isWorkspaceMutation(request.operation.kind))await request.assertWritable?.();
        else await request.assertReadable?.();
        if(settled)return;
        if (infrastructure && infrastructureAgreement(request.target) !== infrastructureBinding) throw new Error('Infrastructure policy changed before dispatch.');
        if (request.operation.kind === 'attest-workspace' && request.target.infrastructure && capabilities.includes('infrastructure-inventory-v1'))
          inventoryBinding = infrastructureAgreement(request.target);
        dispatched=true;child.stdin.write(JSON.stringify({type:'start',protocol:2,operationId,workspace:request.workspace??'.',operation:infrastructure ?? request.operation,inventoryBinding,downloadScope:continuity?.scope,resumeDownload:continuity?.resume})+'\n');
      }else if(value.type==='asset-request'){
        if(!asset||!negotiated||!dispatched||done)throw new Error('Unexpected asset request.');
        await asset.transfer(value,child.stdin,approve);
      }else if(value.type==='download-lease'){
        if(!continuity?.intent || !download || !negotiated || !dispatched || !downloadGrantSent || !downloadApproved ||
            done || pending.size || typeof value.id!=='string' || value.id.length>200 ||
            !isDeepStrictEqual(value.approval,downloadApproval(request.target,request.workspace!,download)))
          throw new Error('Invalid download renewal.');
        pending.add(value.id);
        let allowed=false;
        try {
          await request.assertWritable!();
          checkDownload(request.target,download);
          allowed=continuity.intent===intent() && Date.now()<continuity.deadline! && !request.signal.aborted;
        }catch { /* Refuse renewal when access or policy changed. */ }
        finally {pending.delete(value.id);}
        if(!settled&&!done&&!draining)child.stdin.write(JSON.stringify({type:'approval',id:value.id,approved:allowed})+'\n');
      }else if(value.type==='approval'){
        if(inspection)throw new Error('Unexpected approval during read-only file verification.');
        if(asset)throw new Error('Unexpected generic approval for asset export.');
        if(!negotiated||!dispatched)throw new Error('Runner requested permission before protocol negotiation.');
        if(typeof value.id!=='string'||value.id.length>200||pending.has(value.id)||pending.size>8)throw new Error('Invalid remote approval correlation.');
        const approval=value.approval as ExecutionApproval;
        if(!approval||!['write','command','deployment'].includes(approval.kind)||typeof approval.detail!=='string'||approval.detail.length>1_200_000||approval.targetId!==request.target.id||approval.workspace!==(request.workspace??'.'))throw new Error('Invalid remote approval request.');
        if(request.operation.kind==='process' && request.operation.serverExecution &&
            (pending.size || serverApproved!==undefined || approval.serverCommandDigest!==serverCommandDigest(request,request.operation) || approval.digest!==sha256(approval.detail) ||
             !approval.detail.endsWith('\n'+approval.serverCommandDigest)))throw new Error('Invalid server command binding.');
        if(request.operation.kind==='process' && (approval.kind!=='command' || approval.requiresExplicitApproval!==true))throw new Error('Proposed process requires an explicit command approval.');
        if (infrastructure && (infrastructure.kind !== 'restart-service' || pending.size || restartApproved !== undefined ||
            infrastructureAgreement(request.target) !== infrastructureBinding || !isDeepStrictEqual(approval,restartApproval(request,infrastructure))))
          throw new Error('Invalid infrastructure approval.');
        if(download && (downloadApproved!==undefined || pending.size ||
            !isDeepStrictEqual(approval,downloadApproval(request.target,request.workspace!,download))))
          throw new Error('Invalid download approval.');
        pending.add(value.id);let allowed=false;
        try{
          allowed=continuity?.resume ? continuity.intent===intent() && Date.now()<continuity.deadline! : await approve(approval);
          if(download)downloadApproved=allowed;
          // Approval can wait while another run quarantines the workspace or
          // a source/permission is withdrawn. Revalidate at the effect boundary.
          if(allowed)await request.assertWritable?.();
          if(request.operation.kind==='process' && request.operation.serverExecution)serverApproved=allowed;
          if (infrastructure) {
            if (infrastructureAgreement(request.target) !== infrastructureBinding) throw new Error('Infrastructure policy changed during approval.');
            restartApproved = allowed;
          }
          if (!draining) request.signal.throwIfAborted();
        }catch(error){
          if (!draining) throw error;
        }finally{pending.delete(value.id);}
        if(!settled&&!done&&!draining){
          if(allowed && request.operation.kind==='download'){
            // Once the write is attempted we cannot prove the runner did
            // not receive the grant, even if the SSH pipe immediately fails.
            if(continuity){
              if(continuity.resume && continuity.intent!==intent())throw new Error('Download intent changed.');
              continuity.intent=intent();
              continuity.deadline??=Date.now()+DOWNLOAD_DURATION_MS;
            }
            downloadGrantSent=true;
            // Long transfers use the runner's deadline plus a receipt grace period.
            clearTimeout(timer);
            timer=setTimeout(expire,(continuity?.deadline ? Math.max(0,continuity.deadline-Date.now()) : DOWNLOAD_DURATION_MS)+60_000);
          }
          child.stdin.write(JSON.stringify({type:'approval',id:value.id,approved:allowed})+'\n');
        }
      }else if(value.type==='event'){
        if (infrastructure) throw new Error('Unexpected infrastructure event.');
        const event=value.event as {type:'execution';targetId:string;kind:string;message:string};
        if (inspection) {
          if (!negotiated || !dispatched || done || event?.type!=='execution' || event.kind!==inspection.kind ||
              event.targetId!==request.target.id || typeof event.message!=='string' || !/^SHA-256 · [0-9]{1,12} \/ [0-9]{1,12} byte$/u.test(event.message))
            throw new Error('Invalid remote file inspection progress.');
          inspectionCheck=(inspectionCheck??Promise.resolve()).then(async()=>{
            await request.assertReadable?.();
            request.signal.throwIfAborted();
            request.onEvent?.({type:'execution',targetId:request.target.id,kind:inspection.kind,message:event.message});
          });
          void inspectionCheck.catch(fail);
          return;
        }
        if(event&&event.targetId===request.target.id&&typeof event.message==='string')request.onEvent?.(event);
      }else if(value.type==='result'){
        if(!negotiated||!dispatched||done)throw new Error('Unexpected or duplicate execution result.');
        const result=value.result as ExecutionResult;if(!result||typeof result.ok!=='boolean'||typeof result.output!=='string'||!Array.isArray(result.evidence))throw new Error('Invalid remote execution result.');
        if(request.operation.kind==='process' && request.operation.serverExecution && (result.ok || result.evidence.length)) {
          const proof=result.evidence[0], data=result.data as {serverExecution?:string};
          if(!serverApproved || pending.size || data?.serverExecution!=='native-v1' || result.evidence.length!==1 ||
             proof?.kind!=='process' || !proof.terminal || proof.operationId!==operationId || proof.targetId!==request.target.id ||
             proof.workspace!==(request.workspace??'.') || proof.exitCode!==result.exitCode)
            throw new Error('Unconfirmed server command result.');
        }
        if (inspection) validateFileInspection(request,inspection,result);
        if (download && result.ok) {
          const saved=result.data as {sha256?:string;bytes?:number;beforeSha256?:unknown;present?:boolean};
          const present=!!continuity && saved?.present===true && !!download.sha256;
          if ((!downloadGrantSent || !downloadApproved) && !(continuity?.resume && continuity.intent===intent()) ||
              (present ? result.changedFiles!==undefined || saved.beforeSha256!==download.sha256 :
                !isDeepStrictEqual(result.changedFiles,[download.path]) || saved?.beforeSha256!==null) || !Number.isSafeInteger(saved.bytes) || !(saved.bytes!>0) ||
              !/^[a-f0-9]{64}$/u.test(saved.sha256??'') || download.sha256 && saved.sha256!==download.sha256 ||
              !result.evidence.some(e=>e.kind==='download' && e.targetId===request.target.id && e.workspace===request.workspace))
            throw new Error('Missing confirmed download receipt.');
        }
        if (infrastructure) validateInfrastructureResult({...request,operationId},infrastructure,result,restartApproved);
        if (asset && result.ok && (!asset.confirmed || result.denied)) throw new Error('Unconfirmed asset receipt.');
        if (inventoryBinding) missing = value.missing;
        done=result;approvalChannel.abort();if(!child.stdin.writableEnded)child.stdin.end();
      }else if(value.type==='error'){
        const code = typeof value.code==='string' && (!infrastructure || safeCodes.has(value.code)) ? value.code : undefined;
        if(continuity?.resume && code==='RUNNER_STILL_RUNNING')continuity.retryable=true;
        const message = infrastructure ? (code === 'INFRA_POLICY' ? 'Infrastructure target or policy mismatch.' : 'Remote infrastructure operation failed.')
          : typeof value.error==='string' ? value.error.slice(0,1000) : 'Remote execution failed.';
        throw Object.assign(new Error(message),{code,effectDispatched:value.effectDispatched===false?false:undefined});
      }
      else throw new Error('Unexpected remote protocol message.');
    };
    child.stdout.on('data',(chunk:Buffer)=>{
      buffer+=chunk.toString('utf8');if(buffer.length>maxFrame){fail(new Error('Remote protocol frame exceeds limit.'));return;}
      let index:number;while((index=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,index);buffer=buffer.slice(index+1);void frame(line).catch(fail);}
    });
    child.stderr.on('data',(chunk:Buffer)=>{if (!gitOperation && !infrastructure) stderr=(stderr+chunk.toString('utf8')).slice(-3000);});
    child.stdin.on('error',()=>{});child.on('error',fail);
    child.on('close',code=>{
      if(settled)return;
      settled=true;
      cleanup();
      if(done && code===0) return resolve(done);
      // A download can only perform its GET and publish after this exact
      // channel grants it. This includes automatic workspace approvals.
      if(download && dispatched && !done && !downloadGrantSent && !continuity?.resume)
        return resolve({ok:false,output:'Collegamento SSH interrotto prima della conferma al server. Download non avviato.',evidence:[]});
      if(continuity && !draining)continuity.retryable=true;
      reject(uncertain(new Error(`SSH runner exited ${code ?? 'without status'}${stderr?': '+stderr:''}. Verify target state before retrying.`)));
    });
    request.signal.addEventListener('abort',onAbort,{once:true});
    child.stdin.write(JSON.stringify({type:'hello',protocol:2,generation,infrastructureBinding})+'\n');
    if(request.signal.aborted)onAbort();
  });
  if (inspectionCheck) await inspectionCheck;
  if(!isWorkspaceMutation(request.operation.kind)) await request.assertReadable?.();
  if (infrastructure?.kind === 'inspect-infrastructure' && infrastructureAgreement(request.target) !== infrastructureBinding)
    throw new Error('Infrastructure policy changed during observation.');
  if (request.operation.kind === 'attest-workspace' && request.target.infrastructure) {
    const proof = result.data as {targetId?:unknown; machineIdentity?:unknown} | undefined;
    const current = result.ok && proof?.targetId === request.target.id && inventoryBinding &&
      inventoryBinding === infrastructureAgreement(request.target);
    rememberPrerequisites(request.target,current ? proof?.machineIdentity : undefined,missing);
  }
  return result;
}
