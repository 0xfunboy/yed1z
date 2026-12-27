import { confirmedProcessStop } from './process-outcome.ts';
import { noLiveCommandScopes } from './process-resources.ts';
import { checkDownload } from './download.ts';
import { boundedWritePath } from './workspace-scope.ts';
import { gitIntent, isRemoteGit, type RemoteGitOperation } from './remote-git-types.ts';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { sha256 } from './workspace.ts';
import { workspaceResourcesOverlap, type WorkspaceResource } from '../resource-quarantine.ts';
import { validOperationId, type ExecutionResult, type ExecutionStepReceipt, type ExecutionTarget, type Operation } from './types.ts';
import { infrastructurePolicyDigest, requireInfrastructureOperation } from './infrastructure-policy.ts';
import { processIdentity, processStillRunning, processGroupStillRunning } from './process-identity.ts';

export interface RunnerReceipt {
  protocol: 2;
  operationId: string;
  requestDigest: string;
  resource: WorkspaceResource;
  /** Locks the same service across different aliases and workspaces on this node. */
  serviceDigest?: string;
  /** Only controlled processes with a durable recordProcess gate can prove a negative. */
  processGate?: {targetId:string; workspace:string; nativeServer?:true};
  /** The process stopped. Files may still have changed. */
  stopVerifiedAt?: string;
  /** Captured before staging to protect recovery from a replaced directory. */
  downloadParentIdentity?: string;
  /** Coordinator-derived owner, project and conversation partition. */
  downloadScope?: string;
  downloadStage?: string;
  generation: number;
  state: 'running' | 'succeeded' | 'failed' | 'denied' | 'uncertain' | 'reconciled';
  runnerPid: number;
  processIdentity?: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  steps: ExecutionStepReceipt[];
  processes: { pid: number; identity?: string; startedAt: string; closedAt?: string }[];
  result?: ExecutionResult;
  error?: string;
  reconciliation?: { outcome: 'applied' | 'not_applied' | 'rolled_back'; note: string; executorStopped: true; actorId: string; decidedAt: string };
}
export { validOperationId };
function error(code: string, message: string): Error { return Object.assign(new Error(message), { code, effectDispatched: false }); }

/** Downloads and bounded file/directory changes each have one publication
 * point. Every unbounded mutation still conflicts with all child paths. */
export function runnerReservation(target:ExecutionTarget, resource:WorkspaceResource, operation:Operation):WorkspaceResource {
  if ((operation.kind === 'create-directory' || operation.kind==='write' || operation.kind==='receive-upload') && operation.boundedPath) {
    const leaf=boundedWritePath(operation);
    if (leaf) return {...resource,path:path.join(resource.path,leaf)};
  }
  if (operation.kind !== 'download') return resource;
  try { checkDownload(target,operation); }
  catch { throw error('RUNNER_REQUEST','Download origin, path or policy does not match the authorized target.'); }
  return {...resource,path:path.join(resource.path,operation.path)};
}

export function runnerRequestDigest(target:ExecutionTarget, workspace:string, intent:unknown, generation:number):string {
  // Retain the protocol 2 encoding to match receipts from earlier runners.
  return sha256(JSON.stringify([target.id, target.nodeId, target.workspaceRoot, target.commands, target.deployments, workspace, intent, generation,...(target.workspaceSubdirectoriesOnly===true?['subdirectories-only']:[])]));
}

const journalTimeoutMs = 5_000;

/** Concurrent one-shot runners can race both the initial WAL conversion and
 * WAL recovery. Some lock upgrades return SQLITE_BUSY without invoking the
 * busy handler. Only these idempotent setup statements may be retried. */
function initializeJournal(db: DatabaseSync): void {
  const deadline = performance.now() + journalTimeoutMs;
  const backoff = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const setup = [
    'PRAGMA journal_mode=WAL',
    'PRAGMA synchronous=FULL',
    'CREATE TABLE IF NOT EXISTS receipts (operation_id TEXT PRIMARY KEY, state TEXT NOT NULL, machine_id TEXT NOT NULL, workspace_path TEXT NOT NULL, body TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS receipts_resources ON receipts(machine_id,state)',
    'CREATE TABLE IF NOT EXISTS controller (id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL)'
  ];
  for (const sql of setup) {
    let delay = 2;
    for (;;) {
      const remaining = Math.max(0, Math.floor(deadline - performance.now()));
      db.exec('PRAGMA busy_timeout=' + Math.min(250, remaining));
      try {
        db.exec(sql);
        break;
      } catch (cause) {
        // Extended codes such as SQLITE_BUSY_RECOVERY share the low byte.
        if (!(cause instanceof Error) || !('code' in cause) || cause.code !== 'ERR_SQLITE_ERROR' ||
            !('errcode' in cause) || typeof cause.errcode !== 'number' || (cause.errcode & 255) !== 5) throw cause;
        const wait = Math.min(delay, deadline - performance.now());
        if (wait <= 0) throw cause;
        Atomics.wait(backoff, 0, 0, wait);
        if (performance.now() >= deadline) throw cause;
        delay = Math.min(50, delay * 2);
      }
    }
  }
  db.exec('PRAGMA busy_timeout=' + journalTimeoutMs);
}

/** One journal is shared by all one-shot runners on a node. BEGIN IMMEDIATE
 * makes admission atomic across processes; a dead connection never expires a
 * receipt or frees its workspace. Reconciliation requires durable evidence. */
export class RunnerJournal {
  readonly db: DatabaseSync;
  readonly directory: string;
  constructor(directory: string, workspaceRoots: string[]) {
    if (!path.isAbsolute(directory)) throw new Error('Runner state directory must be absolute.');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const canonical = realpathSync(directory);
    this.directory = canonical;
    for (const configured of workspaceRoots) {
      const root = realpathSync(configured);
      if (canonical === root || canonical.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) throw new Error('Runner state must be outside every editable workspace root.');
    }
    chmodSync(canonical, 0o700);
    const filename = path.join(canonical, 'receipts.sqlite');
    this.db = new DatabaseSync(filename);
    try {
      chmodSync(filename, 0o600);
      initializeJournal(this.db);
    } catch (cause) {
      this.db.close();
      throw cause;
    }
  }
  close(): void { this.db.close(); }
  /** Every mutating operation is checked against the actual canonical resource,
   * including explicitly broad browsing namespaces. The journal is never a
   * project and cannot be moved inside one by selecting a parent or alias. */
  assertWorkspaceScope(target: ExecutionTarget, workspaceResource: WorkspaceResource, operation?: Operation): void {
    if (operation?.kind==='receive-upload' && (operation.workspaceRoot!==target.workspaceRoot || operation.boundedPath!==true))
      throw error('WORKSPACE_SCOPE','Upload destination does not match the configured target.');
    if (operation?.kind === 'receive-asset') {
      if (operation.workspaceRoot !== target.workspaceRoot)
        throw error('WORKSPACE_SCOPE','Asset destination does not match the configured target.');
      for (const file of [operation.path,...(operation.manifestSha256 ? [operation.path+'.manifest.json'] : [])])
        this.assertWorkspaceScope(target,workspaceResource,{kind:'write',boundedPath:true,path:file,content:''});
      return;
    }
    const leaf = target.workspaceSubdirectoriesOnly && boundedWritePath(operation);
    const resource = leaf ? {...workspaceResource,path:path.resolve(workspaceResource.path,leaf)} : workspaceResource;
    const root=realpathSync(target.workspaceRoot);
    if (operation?.kind==='process' && operation.serverExecution?.mode==='native-v1' &&
        operation.serverExecution.path===root && resource.path===root && target.workspaceSubdirectoriesOnly===true &&
        root!=='/' && root!==this.directory && !root.startsWith(this.directory+path.sep))return;
    if (operation?.kind === 'restart-service') {
      requireInfrastructureOperation(operation, target.infrastructure);
      // systemctl never runs from the workspace. Its journal still records
      // the canonical workspace and may sit below the browsing root.
      if (target.workspaceSubdirectoriesOnly === true && resource.path === root && root !== this.directory && !root.startsWith(this.directory + path.sep)) return;
    }
    if (target.workspaceSubdirectoriesOnly === true && (resource.path === root || !resource.path.startsWith(root.endsWith(path.sep) ? root : root + path.sep))) {
      throw error('WORKSPACE_SCOPE','Select a project subdirectory; the server browsing root is not an editable workspace.');
    }
    if (workspaceResourcesOverlap(resource,{machineId:resource.machineId,path:this.directory})) {
      throw error('RUNNER_STATE_PROTECTED','The selected workspace overlaps the persistent runner journal. Select a disjoint project directory.');
    }
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (cause) { this.db.exec('ROLLBACK'); throw cause; }
  }
  get(operationId: string): RunnerReceipt | undefined {
    if (!validOperationId(operationId)) throw error('RUNNER_REQUEST', 'Invalid durable operation ID.');
    const row = this.db.prepare('SELECT body FROM receipts WHERE operation_id=?').get(operationId) as { body: string } | undefined;
    return row ? JSON.parse(row.body) as RunnerReceipt : undefined;
  }
  private put(receipt: RunnerReceipt): void { this.db.prepare('INSERT INTO receipts(operation_id,state,machine_id,workspace_path,body) VALUES(?,?,?,?,?) ON CONFLICT(operation_id) DO UPDATE SET state=excluded.state,machine_id=excluded.machine_id,workspace_path=excluded.workspace_path,body=excluded.body').run(receipt.operationId, receipt.state, receipt.resource.machineId, receipt.resource.path, JSON.stringify(receipt)); }
  fence(generation: number): void {
    if (!Number.isSafeInteger(generation) || generation < 1) throw error('RUNNER_GENERATION', 'Invalid controller generation.');
    this.db.prepare('INSERT INTO controller(id,generation) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation WHERE controller.generation<=excluded.generation').run(generation);
    const current = (this.db.prepare('SELECT generation FROM controller WHERE id=1').get() as { generation: number }).generation;
    if (generation < current) throw error('RUNNER_FENCED', 'This coordinator generation has been superseded.');
  }
  admit(operationId: string, target: ExecutionTarget, workspace: string, operation: Operation, resource: WorkspaceResource, generation: number, attachment?: {scope:string;resume:boolean}): { receipt: RunnerReceipt; replay: boolean } {
    if (!validOperationId(operationId)) throw error('RUNNER_REQUEST', 'Protocol 2 requires a durable operation ID.');
    this.assertWorkspaceScope(target,resource,operation);
    const service = operation.kind === 'restart-service' && target.infrastructure?.services?.[operation.resource];
    const serviceDigest = service ? sha256(JSON.stringify([service.user === true, service.unit])) : undefined;
    const intent = isRemoteGit(operation.kind) ? gitIntent(operation as RemoteGitOperation)
      : service ? [operation, infrastructurePolicyDigest(target.infrastructure)] : operation;
    const requestDigest = runnerRequestDigest(target, workspace, intent, generation);
    resource = runnerReservation(target, resource, operation);
    return this.transaction(() => {
      this.fence(generation);
      const existing = this.get(operationId);
      if (existing) {
        if (existing.requestDigest !== requestDigest || existing.downloadScope!==attachment?.scope) throw error('RUNNER_ID_CONFLICT', 'Operation ID already names a different request or recipe.');
        if (serviceDigest) throw error('REMOTE_UNCERTAIN', 'Service restart already submitted. Check the original receipt before continuing.');
        if (['succeeded', 'failed', 'denied'].includes(existing.state) && existing.result) return { receipt: existing, replay: true };
        if (attachment?.resume && existing.state==='running' && operation.kind==='download' && operation.sha256 &&
            existing.resource.machineId===resource.machineId && existing.resource.path===resource.path) {
          if (processStillRunning(existing.runnerPid,existing.processIdentity))
            throw error('RUNNER_STILL_RUNNING','Original download publisher still active.');
          existing.runnerPid=process.pid;
          existing.processIdentity=processIdentity(process.pid);
          existing.updatedAt=new Date().toISOString();
          this.put(existing);
          return {receipt:existing,replay:false};
        }
        throw error('REMOTE_UNCERTAIN', 'This operation has already been dispatched. Inspect its durable receipt; it will not be executed again.');
      }
      if (attachment?.resume) throw error('RUNNER_NOT_FOUND','Original download admission missing.');
      for (const row of this.db.prepare("SELECT operation_id,machine_id,workspace_path FROM receipts WHERE machine_id=? AND state IN ('running','uncertain')").all(resource.machineId) as { operation_id: string; machine_id: string; workspace_path: string }[]) {
        if (workspaceResourcesOverlap(resource, { machineId: row.machine_id, path: row.workspace_path }) ||
            serviceDigest && this.get(row.operation_id)?.serviceDigest === serviceDigest) {
          throw error('RESOURCE_QUARANTINED', `Execution resource is reserved or uncertain (${row.operation_id}). Inspect and reconcile its receipt.`);
        }
      }
      const time = new Date().toISOString();
      const receipt: RunnerReceipt = { protocol: 2, operationId, requestDigest, resource, generation, state: 'running', runnerPid: process.pid, processIdentity: processIdentity(process.pid), startedAt: time, updatedAt: time, steps: [], processes: [] };
      if (operation.kind==='process') receipt.processGate={targetId:target.id,workspace,...(operation.serverExecution && {nativeServer:true})};
      if (attachment) receipt.downloadScope=attachment.scope;
      if (serviceDigest) receipt.serviceDigest = serviceDigest;
      this.put(receipt); return { receipt, replay: false };
    });
  }
  downloadParent(operationId:string,identity:string):void {
    this.transaction(()=>{
      const receipt=this.get(operationId);
      if (!receipt || receipt.state!=='running' || receipt.runnerPid!==process.pid ||
          receipt.downloadParentIdentity && (!receipt.downloadScope || receipt.downloadParentIdentity!==identity))
        throw error('RUNNER_RECEIPT_STATE','Missing or duplicate download admission.');
      this.fence(receipt.generation);
      receipt.downloadParentIdentity=identity;
      receipt.updatedAt=new Date().toISOString();
      this.put(receipt);
    });
  }
  bindDownloadStage(operationId:string,key:string):void {
    const receipt=this.get(operationId);
    if (!receipt || receipt.state!=='running' || !receipt.downloadScope || receipt.runnerPid!==process.pid ||
        receipt.downloadStage && receipt.downloadStage!==key)
      throw error('RUNNER_RECEIPT_STATE','Download publisher changed.');
    receipt.downloadStage=key;
    receipt.updatedAt=new Date().toISOString();
    this.put(receipt);
  }
  process(operationId: string, event: {pid:number;state:'started'|'closed'}): void {
    this.transaction(() => {
      const receipt = this.get(operationId); if (!receipt || receipt.state !== 'running') throw error('RUNNER_RECEIPT_STATE', 'No running operation for this process.');
      if (event.state === 'started') this.fence(receipt.generation);
      const entry = (receipt.processes ??= []).find(item => item.pid === event.pid);
      if (event.state === 'started') {
        if (entry) throw error('RUNNER_PROCESS_REPLAY', 'A process ID cannot be registered twice within one operation.');
        receipt.processes.push({ pid: event.pid, identity: processIdentity(event.pid), startedAt: new Date().toISOString() });
      } else if (entry) entry.closedAt = new Date().toISOString();
      receipt.updatedAt = new Date().toISOString(); this.put(receipt);
    });
  }
  step(operationId: string, step: ExecutionStepReceipt): void {
    this.transaction(() => {
      const receipt = this.get(operationId); if (!receipt || receipt.state !== 'running') throw error('RUNNER_RECEIPT_STATE', 'No running operation for this release step.');
      this.fence(receipt.generation);
      const index = receipt.steps.findIndex(item => item.id === step.id);
      if (index >= 0) {
        if (receipt.steps[index].state !== 'running') throw error('RUNNER_STEP_REPLAY', 'A completed release step cannot be replayed.');
        receipt.steps[index] = step;
      } else { if (step.state !== 'running') throw error('RUNNER_STEP_STATE', 'Persist the release step intent before its result.'); receipt.steps.push(step); }
      receipt.updatedAt = new Date().toISOString(); this.put(receipt);
    });
  }
  finish(operationId: string, result?: ExecutionResult, failure?: unknown): RunnerReceipt {
    return this.transaction(() => {
      const receipt = this.get(operationId); if (!receipt || receipt.state !== 'running') throw error('RUNNER_RECEIPT_STATE', 'No running operation to finish.');
      const gate=receipt.processGate;
      const stopped=gate && result?.ok===false && !result.denied && !failure &&
        confirmedProcessStop(result.evidence,gate.targetId,gate.workspace,operationId,gate.nativeServer);
      const live=receipt.processes.some(item => processGroupStillRunning(item.pid));
      const settled=stopped && !live && receipt.processes.length===1 && !!receipt.processes[0].closedAt &&
        !processStillRunning(receipt.processes[0].pid,receipt.processes[0].identity) && !receipt.steps.length;
      if (settled) receipt.stopVerifiedAt=new Date().toISOString();
      const incomplete=result?.evidence.some(item => item.uncertain || !settled && (item.cancelled || item.timedOut));
      receipt.state = failure || incomplete || live || receipt.steps.some(step => step.state === 'uncertain' || step.state==='running')
        ? 'uncertain' : result?.denied ? 'denied' : result?.ok ? 'succeeded' : 'failed';
      receipt.result = result;
      receipt.error = failure instanceof Error ? failure.message.slice(0,2000) : failure ? String(failure).slice(0,2000) : undefined;
      receipt.finishedAt = receipt.updatedAt = new Date().toISOString();
      for (const step of receipt.steps) if (step.state === 'running') step.state = 'uncertain';
      this.put(receipt); return receipt;
    });
  }
  /** Recover an already closed, sandboxed process, including pre-upgrade
   * timeout receipts. A missing child, live process, ambiguous scope, lost
   * output or changed binding cannot prove termination. Never replay argv. */
  async stoppedProcess(operationId:string, targetId:string, workspace:string, resource:WorkspaceResource,
      generation:number):Promise<ExecutionResult|undefined> {
    const initial=this.get(operationId);
    if (!initial?.processGate || !initial.result || initial.result.ok) return;
    if (!initial.stopVerifiedAt && !await noLiveCommandScopes()) return;
    return this.transaction(()=>{
      this.fence(generation);
      const r=this.get(operationId);
      if (!r || r.operationId!==operationId || r.protocol!==2 || r.generation!==generation ||
          r.requestDigest!==initial.requestDigest || r.processGate?.targetId!==targetId || r.processGate.workspace!==workspace ||
          r.resource.machineId!==resource.machineId || r.resource.path!==resource.path ||
          !(r.state==='uncertain' || r.state==='failed' && r.stopVerifiedAt) ||
          r.steps.length || r.error || !r.processIdentity || !r.finishedAt || r.processes.length!==1 ||
          !Number.isSafeInteger(r.runnerPid) || r.runnerPid<=0 || processStillRunning(r.runnerPid,r.processIdentity)) return;
      const child=r.processes[0],result=r.result;
      if (!child.identity || !child.closedAt || !Number.isSafeInteger(child.pid) || child.pid<=0 ||
          processStillRunning(child.pid,child.identity) || processGroupStillRunning(child.pid) ||
          !result || result.ok!==false || result.denied || result.evidence.length!==1 ||
          (r.processGate.nativeServer ? !r.stopVerifiedAt || (result.data as {serverExecution?:string}|undefined)?.serverExecution!=='native-v1'
              : (result.data as {sandbox?:string}|undefined)?.sandbox!=='linux-bwrap-v1')) return;
      const e=result.evidence[0];
      if (e.operationId!==undefined && e.operationId!==operationId ||
          !(Date.parse(r.startedAt)<=Date.parse(e.startedAt) && Date.parse(e.startedAt)<=Date.parse(child.startedAt) &&
          Date.parse(child.startedAt)<=Date.parse(child.closedAt) && Date.parse(child.closedAt)<=Date.parse(e.finishedAt) &&
          Date.parse(e.finishedAt)<=Date.parse(r.finishedAt))) return;
      const evidence=r.processGate.nativeServer ? [e] : [{...e,operationId,sandboxStopConfirmed:true}];
      if (!confirmedProcessStop(evidence,targetId,workspace,operationId,r.processGate.nativeServer)) return;
      if (r.state==='uncertain') {
        r.state='failed';
        r.updatedAt=r.stopVerifiedAt=new Date().toISOString();
        this.put(r);
      }
      return {...result,evidence};
    });
  }
  /** The child cannot execute until process('started') has committed. Verify
   * the old executor and the empty launch history in the same write transaction.
   * Neither a missing receipt nor an unmarked legacy command is proof. */
  inspectProcess(operationId:string, targetId:string, workspace:string, resource:WorkspaceResource, generation:number):boolean {
    return this.transaction(()=>{
      this.fence(generation);
      const receipt=this.get(operationId);
      if (!receipt || receipt.protocol!==2 || receipt.operationId!==operationId || receipt.generation!==generation ||
          receipt.processGate?.targetId!==targetId || receipt.processGate.workspace!==workspace ||
          receipt.resource.machineId!==resource.machineId || receipt.resource.path!==resource.path ||
          receipt.result || receipt.steps.length || receipt.processes.length || !receipt.processIdentity ||
          !Number.isSafeInteger(receipt.runnerPid) || receipt.runnerPid<1 ||
          processStillRunning(receipt.runnerPid,receipt.processIdentity)) return false;
      const actorId='system:command-inspector';
      if (receipt.state==='reconciled') return receipt.reconciliation?.actorId===actorId &&
          receipt.reconciliation.outcome==='not_applied' && receipt.reconciliation.executorStopped===true;
      if (receipt.state!=='running' && receipt.state!=='uncertain') return false;
      const at=new Date().toISOString();
      receipt.state='reconciled';
      receipt.updatedAt=at;
      receipt.finishedAt??=at;
      receipt.reconciliation={actorId,outcome:'not_applied',executorStopped:true,decidedAt:at,
        note:'Il runner si è fermato prima di autorizzare il processo. Nessun avvio registrato.'};
      this.put(receipt);
      return true;
    });
  }
  reconcile(operation: Extract<Operation, { kind: 'reconcile_receipt' }>, generation?:number): RunnerReceipt {
    if (operation.executorStopped !== true || !['applied', 'not_applied', 'rolled_back'].includes(operation.outcome) || !operation.actorId || typeof operation.note !== 'string' || operation.note.trim().length < 8 || operation.note.length > 12000) throw error('RUNNER_RECONCILIATION', 'Explicit executor stop confirmation, actor and observed evidence are required.');
    return this.transaction(() => {
      if (generation!==undefined) this.fence(generation);
      const receipt = this.get(operation.operationId); if (!receipt) throw error('RUNNER_NOT_FOUND', 'No receipt exists for that operation.');
      if (receipt.state === 'reconciled') {
        if (receipt.reconciliation?.outcome === operation.outcome) return receipt;
        throw error('RUNNER_RECEIPT_STATE', 'This operation has already been reconciled with a different observed outcome.');
      }
      if (receipt.state === 'succeeded' && operation.outcome !== 'applied' || receipt.state === 'denied' && operation.outcome !== 'not_applied') throw error('RUNNER_RECEIPT_STATE', 'Observed outcome conflicts with the durable completed receipt.');
      if (processStillRunning(receipt.runnerPid, receipt.processIdentity) || receipt.processes?.some(item => processGroupStillRunning(item.pid))) throw error('RUNNER_STILL_RUNNING', 'The original runner or a recorded child process group is still alive. Stop or fence every executor before reconciliation.');
      if (['running', 'uncertain'].includes(receipt.state)) receipt.state = 'reconciled';
      receipt.updatedAt = new Date().toISOString();
      receipt.reconciliation = { outcome: operation.outcome, note: operation.note.trim(), actorId: operation.actorId, executorStopped: true, decidedAt: receipt.updatedAt };
      this.put(receipt); return receipt;
    });
  }
}
