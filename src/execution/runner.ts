import { serverCapability,supportsServerCommand } from './server-command.ts';
import { adminExplorerCapability, fileReservationCapability, fileInspectionCapability, fileTrashCapability } from './runner-capabilities.ts';
import { APPROVAL_CAPABILITY, RUNNER_APPROVAL_MS } from './approval-window.ts';
import { isInfrastructureOperation, isWorkspaceMutation } from './types.ts';
import { infrastructureAgreement } from './infrastructure.ts';
import { missingPrerequisites } from './infra-prerequisites.ts';
import { requireInfrastructureOperation } from './infrastructure-policy.ts';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createInterface } from 'node:readline';
import path from 'node:path';
import os from 'node:os';
import { executeLocal } from './local.ts';
import { canonicalWorkspaceResource } from '../resource-quarantine.ts';
import { downloadApproval } from './download.ts';
import { awaitStageStop, detachPublishedStage, runDownloadWorker, stopStage, superviseDownload } from './download-stage.ts';
import { inspectDownload } from './download-receipt.ts';
import { RunnerJournal, validOperationId, runnerReservation } from './runner-journal.ts';
import type { ExecutionTarget, Operation, ExecutionApproval, ExecutionRequest, ExecutionResult } from './types.ts';
import { ASSET_TRANSFER, AssetReceiver } from './asset-transfer.ts';
import { publishUpload, UPLOAD_CAPABILITY } from './explorer-upload.ts';
import { publishAsset } from './asset-export.ts';

/** One-shot SSH entry point with protocol negotiation and durable node receipts.
 * No listening socket, provider credentials or model calls. */
export async function startRunner(argv = process.argv.slice(2)): Promise<void> {
  const configIndex = argv.indexOf('--config'), targetIndex = argv.indexOf('--target');
  if (configIndex < 0 || targetIndex < 0 || !argv[configIndex + 1] || !argv[targetIndex + 1]) throw new Error('Runner requires --config and --target.');
  const loadConfig = async () => {
    const raw = await readFile(argv[configIndex + 1], 'utf8'); if (Buffer.byteLength(raw) > 1_000_000) throw new Error('Node configuration exceeds limit.');
    return JSON.parse(raw) as { targets?: ExecutionTarget[]; stateDirectory?: string };
  };
  const config = await loadConfig();
  const configured = config.targets?.find(target => target.id === argv[targetIndex + 1]);
  if (!configured) throw new Error('Execution target not present in the node configuration.');
  const target: ExecutionTarget = { ...configured, kind: 'local',runnerStateDirectory:configured.runnerStateDirectory ?? config.stateDirectory ?? path.join(os.homedir(), '.local', 'share', 'yed1z-runner') };
  const generation = configured.runnerGeneration ?? 1;
  if (!Number.isSafeInteger(generation) || generation < 1) throw new Error('Invalid configured runner generation.');
  const controller = new AbortController(); let started = false, finished = false, negotiated = false;
  let infrastructureBinding: string | undefined;
  const assertBinding = (current:typeof config) => {
    const matches = current.targets?.filter(item => item.id === target.id);
    if (matches?.length !== 1 || (matches[0].runnerGeneration ?? 1) !== generation ||
        matches[0].workspaceSubdirectoriesOnly !== configured.workspaceSubdirectoriesOnly ||
        (matches[0].runnerStateDirectory ?? current.stateDirectory) !== (configured.runnerStateDirectory ?? config.stateDirectory) ||
        matches[0].resourceMachineId !== configured.resourceMachineId || infrastructureAgreement(matches[0]) !== infrastructureBinding)
      throw Object.assign(new Error('Infrastructure target or policy mismatch.'), {code:'INFRA_POLICY',effectDispatched:false});
  };
  const checkInfrastructure = async () => {
    const current = await loadConfig().catch(() => { throw new Error('Infrastructure configuration unavailable.'); });
    assertBinding(current);
    getJournal().fence(generation);
  };
  let journal: RunnerJournal | undefined;
  const getJournal = () => journal ??= new RunnerJournal(configured.runnerStateDirectory ?? config.stateDirectory ?? path.join(os.homedir(), '.local', 'share', 'yed1z-runner'), (config.targets ?? []).filter(item=>item.workspaceSubdirectoriesOnly!==true).map(item => item.workspaceRoot));
  const durable=process.platform==='linux' && configured.workspaceDurableDownloads===true && !!configured.workspaceDownloadHosts?.length;
  const worker=argv.indexOf('--download-worker');
  if(worker>=0) {
    if(!durable) throw new Error('Durable downloads disabled.');
    const state=getJournal();
    try { await runDownloadWorker(state,target,argv[worker+1],Number(argv[worker+2])); }
    finally {state.close();}
    return;
  }
  let publisher:string|undefined,stopped=false;
  const pending = new Map<string, (allowed: boolean) => void>();
  const assets = new AssetReceiver();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const send = (frame: unknown) => process.stdout.write(JSON.stringify(frame) + '\n');
  const cancel = () => { controller.abort(new Error('Control-plane connection closed.')); for (const resolve of pending.values()) resolve(false); pending.clear(); };
  process.once('SIGTERM', cancel); process.once('SIGINT', cancel); process.once('SIGHUP', cancel);
  // A dropped SSH channel can make a progress write fail before stdin closes.
  process.stdout.once('error', cancel);
  rl.on('close', () => { if (!finished) cancel(); });
  try {
    await new Promise<void>((resolve, reject) => {
      const complete = (result: ExecutionResult, missing?:string[]) => { finished = true; send({ type: 'result', result, missing }); rl.close(); process.stdin.pause(); resolve(); };
      const fail = (cause: unknown) => { finished = true; cancel(); rl.close(); process.stdin.pause(); reject(cause); };
      rl.on('line', (line: string) => {
        if (finished) return;
        if (Buffer.byteLength(line) > 2_000_000) { fail(new Error('Runner frame exceeds limit.')); return; }
        let frame: Record<string, unknown>;
        try { const value: unknown = JSON.parse(line); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid runner frame.'); frame = value as Record<string, unknown>; }
        catch (error) { fail(error); return; }
        if(frame.type==='stop-download' && publisher && frame.operationId===publisher) {
          stopped=true;
          try {stopStage(getJournal(),publisher);} catch(e) {fail(e);return;}
          cancel();
          return;
        }
        if (frame.type === 'asset-chunk' || frame.type === 'asset-decision') {
          try { assets.accept(frame); } catch (error) { fail(error); }
          return;
        }
        if (frame.type === 'approval' && typeof frame.id === 'string') { pending.get(frame.id)?.(frame.approved === true); return; }
        if (frame.type === 'hello' && !negotiated && !started) {
          try {
            if (frame.protocol !== 2 || frame.generation !== generation) throw Object.assign(new Error('Runner protocol or configured controller generation differs. Upgrade both ends before dispatch.'), { code: 'RUNNER_PROTOCOL_REQUIRED', effectDispatched: false });
            if (frame.infrastructureBinding !== undefined) {
              if (typeof frame.infrastructureBinding !== 'string' ||
                  Object.keys(frame).some(key=>!['type','protocol','generation','infrastructureBinding'].includes(key)))
                throw new Error('Invalid infrastructure negotiation.');
              infrastructureBinding = frame.infrastructureBinding;
              assertBinding(config);
            }
            getJournal().fence(generation); negotiated = true;
            send({ type: 'hello', protocol: 2, generation, infrastructureBinding, capabilities: [...(supportsServerCommand() ? [serverCapability] : []), APPROVAL_CAPABILITY, ASSET_TRANSFER, UPLOAD_CAPABILITY, 'durable-receipts', ...(durable ? ['workspace-download-resume-v1'] : []), ...(target.workspaceDownloadHosts?.length ? ['workspace-download-v1','inspect-download-v1'] : []), 'workspace-admission', 'artifact-snapshot', 'version-health', 'step-receipts', 'remote-git-v1', 'workbench-read', adminExplorerCapability, 'workbench-scan', 'workbench-trash', fileTrashCapability, 'create-directory','managed-worktrees-v1','workbench-folder-create','terminal-inspection-v1','bounded-workbench-write-v1',fileReservationCapability,fileInspectionCapability,'controlled-process-v1','inspect-process-v1','workbench-scan-path-v1','chat-destination-v1','command-capability-v1', 'infrastructure-inventory-v1', ...(infrastructureBinding ? ['infrastructure-v1'] : [])] });
          } catch (error) { fail(error); }
          return;
        }
        if (frame.type !== 'start' || started) { fail(new Error('Expected exactly one start frame.')); return; }
        started = true;
        if (typeof frame.workspace !== 'string' || !frame.operation || typeof frame.operation !== 'object') { fail(new Error('Invalid execution request.')); return; }
        const operation = frame.operation as Operation, mutating = isWorkspaceMutation(operation.kind);
        const infrastructure = isInfrastructureOperation(operation);
        if (infrastructure !== Boolean(infrastructureBinding) || (!negotiated && (mutating || ['receipt', 'reconcile_receipt', 'inspect_process', 'inspect_download', 'hash-file'].includes(operation.kind))) || negotiated && frame.protocol !== 2) {
          fail(Object.assign(new Error('Protocol 2 negotiation is required before mutations or receipt control, and before file hashing. No effect was dispatched.'), { code: 'RUNNER_PROTOCOL_REQUIRED', effectDispatched: false })); return;
        }
        const attachment=durable && operation.kind==='download' && operation.sha256 && typeof frame.downloadScope==='string' &&
            /^[a-f0-9]{64}$/u.test(frame.downloadScope) ? {scope:frame.downloadScope,resume:frame.resumeDownload===true} : undefined;
        if(!attachment && (frame.downloadScope!==undefined || frame.resumeDownload!==undefined)) {
          fail(new Error('Invalid download assignment.'));return;
        }
        let downloadApproved=false;
        const approve = (approval: ExecutionApproval, lease=false): Promise<boolean> => new Promise(approvalResolve => {
          const id = randomUUID();
          const cleanup = (allowed: boolean) => {
            clearTimeout(timer); pending.delete(id); controller.signal.removeEventListener('abort', abort);
            const granted=allowed && !controller.signal.aborted;
            if (operation.kind==='download' && granted) downloadApproved=true;
            approvalResolve(granted);
          };
          const abort = () => cleanup(false), timer = setTimeout(() => cleanup(false), lease ? 25_000 : RUNNER_APPROVAL_MS);
          pending.set(id, cleanup); controller.signal.addEventListener('abort', abort, { once: true }); send({ type: lease ? 'download-lease' : 'approval', id, approval });
          if (controller.signal.aborted) abort();
        });
        const workspace = frame.workspace;
        void (async () => {
          if (infrastructure) {
            if (Object.keys(frame).some(key => !['type','protocol','operationId','workspace','operation'].includes(key)) || !validOperationId(frame.operationId))
              throw Object.assign(new Error('Invalid infrastructure frame.'), {code:'RUNNER_REQUEST',effectDispatched:false});
            requireInfrastructureOperation(operation,target.infrastructure);
          }
          if (operation.kind==='inspect_process') {
            const resource=await canonicalWorkspaceResource(target,workspace);
            const same=isDeepStrictEqual(operation.resource,resource);
            const notStarted=same && getJournal().inspectProcess(operation.operationId,target.id,workspace,resource,generation);
            const stopped=same && !notStarted && operation.includeStopped
              ? await getJournal().stoppedProcess(operation.operationId,target.id,workspace,resource,generation) : undefined;
            complete({ok:notStarted || !!stopped,output:notStarted?'Comando non avviato.':stopped?'Arresto confermato.':'Esito da verificare.',evidence:[],
              data:{notStarted,operationId:operation.operationId,generation,targetId:target.id,workspace,resource,...(stopped && {stopped})}});
            return;
          }
          if (operation.kind === 'receipt' || operation.kind === 'reconcile_receipt' || operation.kind === 'inspect_download') {
            const receipt = operation.kind === 'inspect_download'
              ? await inspectDownload(getJournal(), target, workspace, operation, generation, controller.signal)
              : operation.kind === 'receipt' ? getJournal().get(operation.operationId) : getJournal().reconcile(operation,generation);
            complete({ ok: Boolean(receipt), output: receipt ? `Operation ${receipt.operationId}: ${receipt.state}` : 'Operation receipt not found.', data: receipt ?? null, evidence: [] }); return;
          }
          let admitted = false, publishingAsset = false;
          const operationId = typeof frame.operationId === 'string' ? frame.operationId : undefined;
          try {
            if (mutating) {
              if (!validOperationId(operationId)) throw Object.assign(new Error('Mutating operations require a durable operation ID.'), { code: 'RUNNER_REQUEST', effectDispatched: false });
              const admission = getJournal().admit(operationId, target, workspace, operation, await canonicalWorkspaceResource(target, workspace), generation,attachment);
              if(admission.replay && attachment?.resume && operation.kind==='download') {
                if(admission.receipt.state==='succeeded')await inspectDownload(getJournal(),target,workspace,
                    {kind:'inspect_download',operationId,actorId:'system:download-inspector',download:operation},generation,controller.signal);
                complete(admission.receipt.result!);
                return;
              }
              if (admission.replay) { complete({ ...admission.receipt.result!, data: { result: admission.receipt.result?.data, receipt: { operationId, state: admission.receipt.state, replayed: true } } }); return; }
              admitted = true;
              if(attachment)publisher=operationId;
            }
            const request:ExecutionRequest = { target, workspace, operation, operationId, signal: controller.signal, approve:proposal=>approve(proposal),
              assertReadable: infrastructure ? checkInfrastructure : operation.kind==='hash-file' ? async()=>{
                const current=await loadConfig();
                const matches=current.targets?.filter(item=>item.id===target.id);
                if (matches?.length!==1 || !isDeepStrictEqual(matches[0],configured) ||
                    current.stateDirectory!==config.stateDirectory) throw new Error('File inspection target changed.');
              } : undefined,
              assertWritable: negotiated ? async () => {
                if(operation.kind==='process' && operation.serverExecution || operation.kind==='receive-upload' ||
                    operation.kind==='trash-workbench-entry' && operation.boundedPath) {
                  const current=await loadConfig();
                  const bindings=current.targets?.filter(item=>item.id===target.id);
                  if(bindings?.length!==1 || !isDeepStrictEqual(bindings[0],configured) || config.stateDirectory!==current.stateDirectory)
                    throw new Error('Server configuration changed.');
                }
                if(attachment) {
                  const receipt=getJournal().get(operationId!);
                  const current=await loadConfig();
                  const matches=current.targets?.filter(item=>item.id===target.id);
                  if(matches?.length!==1 || !isDeepStrictEqual(matches[0],configured) || current.stateDirectory!==config.stateDirectory ||
                      receipt?.state!=='running' || receipt.runnerPid!==process.pid || receipt.downloadScope!==attachment.scope)
                    throw new Error('Download assignment or configuration changed.');
                }
                if (infrastructure) await checkInfrastructure();
                else getJournal().fence(generation);
                const resource=await canonicalWorkspaceResource(target,workspace);
                getJournal().assertWorkspaceScope(target,resource,operation);
                if(admitted && operationId) {
                  const original=getJournal().get(operationId)?.resource;
                  const reserved=runnerReservation(target,resource,operation);
                  if(!original || original.machineId!==reserved.machineId || original.path!==reserved.path) throw Object.assign(new Error('Workspace identity changed after node admission.'),{code:'WORKSPACE_CHANGED'});
                }
              } : undefined,
              stageDownload:attachment && operation.kind==='download' ? (identity,folder)=>
                superviseDownload(getJournal(),request,operation,attachment.scope,identity,folder,argv,async()=>{
                  await request.assertWritable!();
                  if(!await approve(downloadApproval(target,workspace,operation),true)) {
                    if(!controller.signal.aborted)stopStage(getJournal(),operationId!);
                    throw new Error('Download lease expired.');
                  }
                }) : undefined,
              recordDownloadParent: admitted && operation.kind==='download'
                ? identity => {
                  getJournal().downloadParent(operationId!,identity);
                  if(attachment?.resume)detachPublishedStage(getJournal(),operationId!,getJournal().get(operationId!)!.resource.path);
                } : undefined,
              recordStep: admitted ? async step => { getJournal().step(operationId!, step); } : undefined,
              recordProcess: admitted ? event => { getJournal().process(operationId!, event); } : undefined,
              onEvent: event => send({ type: 'event', event }),
            };
            const result = operation.kind==='receive-upload'
              ? await publishUpload({...request,operation},
                identity=>assets.receive(operation,target,workspace,operationId!,identity,controller.signal,send),
                ()=>{publishingAsset=true;})
              : operation.kind==='receive-asset'
              ? await publishAsset({...request,operation},
                identity=>assets.receive(operation,target,workspace,operationId!,identity,controller.signal,send),
                ()=>{publishingAsset=true;})
              : await executeLocal(request);
            if (admitted) {
              // Lost channel: retain the original reservation for a confirmed reattachment.
              if(attachment && controller.signal.aborted && !stopped && !result.ok && (downloadApproved || attachment.resume))
                throw new Error('Download connection lost.');
              if(stopped && attachment)await awaitStageStop(getJournal(),operationId!);
              const receipt = getJournal().finish(operationId!, result);
              if (receipt.state === 'uncertain' && (result.ok || result.evidence.some(e=>e.sandboxStopConfirmed || e.serverStopConfirmed))) throw Object.assign(new Error('A command returned while a recorded process group is still alive. Reconcile the node before continuing.'), { code: 'REMOTE_UNCERTAIN' });
            }
            const inventory = negotiated && operation.kind === 'attest-workspace' && result.ok && target.infrastructure &&
              typeof frame.inventoryBinding === 'string' && frame.inventoryBinding === infrastructureAgreement(target);
            complete(result,inventory ? missingPrerequisites() : undefined);
          } catch (error) {
            if (admitted) {
              if(attachment && controller.signal.aborted && !stopped && (downloadApproved || attachment.resume))throw error;
              // No filesystem mutation before the verified delivery. A rejected
              // path, stale receipt or corrupt chunk must not quarantine the host.
              // The launch gate writes the PID before releasing the process.
              // Preparation errors have a definite outcome even after approval.
              if (operation.kind==='process') {
                const receipt=getJournal().get(operationId!);
                if (receipt?.state==='running' && receipt.processGate && !receipt.processes.length) {
                  const result={ok:false,evidence:[],output:'Comando non avviato. '+(error instanceof Error?error.message:'Preparazione interrotta.'),
                    data:{notStarted:true,reason:'preparation_failed'}};
                  getJournal().finish(operationId!,result);
                  complete(result);
                  return;
                }
              }
              if (operation.kind==='download' && !downloadApproved && getJournal().get(operationId!)?.state==='running') {
                const result={ok:false,evidence:[],output:'Download non avviato. Verifica la cartella e le autorizzazioni.'};
                getJournal().finish(operationId!,result);
                complete(result);
                return;
              }
              if ((operation.kind==='receive-asset' || operation.kind==='receive-upload') && !publishingAsset) {
                const result={ok:false,evidence:[],output:error instanceof Error?error.message:'Asset transfer failed.'};
                getJournal().finish(operationId!,result);
                complete(result);
                return;
              }
              if (getJournal().get(operationId!)?.state === 'running') getJournal().finish(operationId!, undefined, error);
              throw Object.assign(new Error(error instanceof Error ? error.message : 'Runner operation interrupted.'), { code: 'REMOTE_UNCERTAIN', effectDispatched: true });
            }
            throw error;
          }
        })().catch(fail);
      });
    });
  } finally {
    process.removeListener('SIGTERM', cancel); process.removeListener('SIGINT', cancel); process.removeListener('SIGHUP', cancel);
    process.stdout.removeListener('error', cancel);
    journal?.close();
  }
}
