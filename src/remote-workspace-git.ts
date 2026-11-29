import type { Config } from './config.ts';
import type { Store } from './store.ts';
import type { GitCheckout, GitProfile, GitSyncReceipt, Project, Run, User } from './contracts.ts';
import type { ExecutionTarget } from './execution/types.ts';
import type { RunnerReceipt } from './execution/runner-journal.ts';
import type { RemoteGitOperation } from './execution/remote-git-types.ts';
import { gitIntent } from './execution/remote-git-types.ts';
import { executeRemote } from './execution/remote.ts';
import { acquireWorkspace } from './execution/leases.ts';
import { acquireGitLifecycleFence } from './execution/git-lifecycle.ts';
import { assertWorkspaceNotQuarantined, canonicalWorkspaceResource, workspaceResourcesOverlap, type WorkspaceResource } from './resource-quarantine.ts';
import { endpoint, sha, validBranch } from './execution/git-workspace.ts';
import { assert, AppError, hash, id, now, str } from './util.ts';

const active = new Set<string>();
const equalResource = (a: WorkspaceResource, b: WorkspaceResource) => a?.path === b.path && a?.machineId === b.machineId;
function readResult<T>(result: {ok: boolean; data?: unknown}): T {
  assert(result.ok && result.data && typeof result.data === 'object', 409, 'GIT_REMOTE', 'Il runner non ha restituito una verifica Git valida.');
  const value = result.data as {receipt?:{replayed?:boolean};result?:unknown};
  return (value.receipt?.replayed ? value.result : value) as T;
}
export async function inspectRemoteGit(target: ExecutionTarget, workspace: string | undefined, origins: string[], signal: AbortSignal) {
  assert(target.resourceMachineId,409,'GIT_MACHINE','Verifica prima l’identità fisica del server SSH.');
  const result = await executeRemote({target,workspace,operation:{kind:'git-inspect',origins},signal,approve:async()=>false});
  const data = readResult<{checkout:GitCheckout;resource:WorkspaceResource}>(result);
  assert(equalResource(data.resource,await canonicalWorkspaceResource(target,workspace)),409,'GIT_MAPPING','Il runner usa una cartella o identità diversa. Verifica l’associazione del server.');
  assert(data.checkout && ['repository','empty','unavailable'].includes(data.checkout.state),502,'GIT_REMOTE','Stato Git non valido.');
  return data;
}
interface RemoteSyncContext {
  store: Store; config: Config; user: User; project: Project; target: ExecutionTarget; origins: string[];
  input: Record<string,unknown>; signal: AbortSignal;
  validate: () => GitProfile;
  auth: (profile: GitProfile, repository: string) => string | undefined;
  assertWritable: (project: Project) => Promise<void>;
}
/** The existing HTTP contract is shared by Web and VS Code. This controller
 * reserves the workspace and creates a central receipt before SSH dispatch. */
export async function syncRemoteGit(context: RemoteSyncContext) {
  const {store, config, user, project, origins, input:b, signal} = context;
  const target = structuredClone(context.target), targetDigest = hash(JSON.stringify(target));
  const action = b.action;
  assert(['clone','fetch','pull','push','inspect','reconcile'].includes(String(action)),400,'GIT_ACTION','Azione Git sconosciuta.');
  const profileId = str(b.profileId,'Profilo Git');
  const validate = () => {
    const current = config.targets.find(t => t.id === target.id);
    assert(current && hash(JSON.stringify(current)) === targetDigest,409,'GIT_MOVED','La configurazione del server è cambiata.');
    return context.validate();
  };
  const unlock = await acquireWorkspace(target,project.workspace,signal);
  let dispatched = false;
  let receipt: GitSyncReceipt | undefined, fence: (()=>void) | undefined;
  try {
    validate();
    if (action !== 'inspect' && action !== 'reconcile') await context.assertWritable(project);
    const {checkout:c,resource} = await inspectRemoteGit(target,project.workspace,origins,signal), clone = action === 'clone';
    const old = action === 'reconcile' ? store.own<GitSyncReceipt>(user,'git-operation',str(b.operationId,'Operazione')) : undefined;
    if (old) {
      assert(old.projectId === project.id && old.profileId === profileId && old.status === 'uncertain' && !active.has(old.id) && old.remote?.targetId === target.id &&
        old.remote.generation <= (target.runnerGeneration ?? 1) && equalResource(old.resource,resource),409,'GIT_STATE','Ripristina il target e la ricevuta originali prima di riconciliare.');
    } else assert(clone ? c.state === 'empty' : c.state === 'repository' && c.branch && c.head && c.repository,409,'GIT_CHECKOUT','Serve un repository Git valido, oppure una cartella vuota per clonare.');
    const repository = endpoint(old?.repository ?? (clone ? str(b.repository,'Repository',1200) : c.repository!),origins);
    const branch = validBranch(old?.branch ?? (clone ? b.branch : c.branch));
    const auth = context.auth(validate(),repository);
    const observe = async () => {
      validate();
      const observation = readResult<{remoteHead:string;resource:WorkspaceResource}>(await executeRemote({target,workspace:project.workspace,
        operation:{kind:'git-observe',origins,repository,branch,auth},signal,approve:async()=>false}));
      assert(equalResource(observation.resource,resource) && typeof observation.remoteHead === 'string' && (!observation.remoteHead || sha.test(observation.remoteHead)),502,'GIT_REMOTE','Identità remota non valida.');
      return observation.remoteHead;
    };
    const upstream = await observe();
    if (action === 'inspect') return {branch,head:c.head,remoteHead:upstream,repository,profileId,observedAt:now()};
    if (old) {
      assert(b.executorStopped === true,409,'GIT_EXECUTOR','Conferma l’arresto del vecchio esecutore.');
      const note = str(b.note,'Evidenza della riconciliazione',1200);
      assert(note.trim().length >= 8,400,'GIT_NOTE','Descrivi il controllo effettuato.');
      const node = readResult<RunnerReceipt>(await executeRemote({target,workspace:project.workspace,operation:{kind:'receipt',operationId:old.remote!.operationId},signal,approve:async()=>false}));
      assert(node.operationId === old.remote!.operationId && node.generation === old.remote!.generation && equalResource(node.resource,resource),409,'GIT_RECEIPT','Ricevuta del nodo assente o diversa. Nessun replay automatico.');
      const observed = old.action === 'push' ? upstream : old.action === 'fetch' ? c.trackingHead ?? '' : c.head ?? '';
      assert((observed === old.expected || observed === old.before) && (old.action === 'push' || c.state === 'empty' || c.repository === repository && c.branch === branch && (old.action === 'fetch' || !c.dirty)),409,'GIT_DIVERGED','Lo stato osservato richiede ispezione manuale.');
      // Stopping the local SSH/Git client is not proof that a remote Git server
      // stopped receive-pack. Only a positively observed pushed commit is automatic.
      assert(old.action !== 'push' || observed === old.expected,409,'GIT_PUSH_UNCERTAIN','Pubblicazione non osservata: verifica anche il servizio Git remoto prima di una nuova pubblicazione.');
      validate();
      await executeRemote({target,workspace:project.workspace,signal,approve:async()=>false,operation:{kind:'reconcile_receipt',operationId:old.remote!.operationId,
        outcome:observed === old.expected ? 'applied' : 'not_applied',note,executorStopped:true,actorId:user.id}});
      store.put('git-operation',{...old,status:'reconciled',note,finishedAt:now()});
      return {status:'reconciled',head:observed};
    }
    assert(action === 'clone' || action === 'fetch' || action === 'pull' || action === 'push',400,'GIT_ACTION','Azione Git sconosciuta.');
    assert(action === 'push' || sha.test(upstream),409,'GIT_BRANCH','Il ramo da ricevere deve esistere sul remoto.');
    if (!clone) {
      assert(c.head === b.expectedHead && branch === b.branch && repository === b.repository,409,'GIT_CHANGED','Ricarica ramo e commit prima di confermare.');
      assert(action === 'fetch' || !c.dirty,409,'GIT_DIRTY','Conserva o committa prima le modifiche locali.');
    }
    if (action === 'push') {
      assert(!c.splitPushUrl,409,'GIT_PUSH_URL','La destinazione push è diversa da origin.');
      assert(b.confirm === true && upstream === b.expectedRemoteHead,409,'GIT_CONFIRM','Conferma il commit remoto osservato prima di pubblicare.');
    }
    const expected = action === 'push' ? c.head! : upstream, before = action === 'push' ? upstream : action === 'fetch' ? c.trackingHead ?? '' : c.head ?? '';
    if (before === expected) return {status:'up-to-date',head:expected};
    fence = await acquireGitLifecycleFence(target,project.workspace ?? '.','git');
    await context.assertWritable(project);
    const checkAuthority = async () => {
      const profile = validate();
      assert(context.auth(profile,repository) === auth,409,'GIT_ACCOUNT_CHANGED','La credenziale Git è cambiata durante l’attesa.');
      await assertWorkspaceNotQuarantined(target,project.workspace,store.all<Run>('run'),key=>config.targets.find(t=>t.id===key),
        store.all<GitSyncReceipt>('git-operation').filter(op=>op.id !== receipt?.id));
      for (const launch of store.all<{id:string;targetId?:string;recipeId?:string;state:string}>('lifecycle-operation')) {
        if (!launch.targetId || !launch.recipeId || !['running','uncertain'].includes(launch.state)) continue;
        const original = config.targets.find(t=>t.id===launch.targetId);
        assert(original && !workspaceResourcesOverlap(resource,await canonicalWorkspaceResource(original,'.')),409,'LIFECYCLE_UNCERTAIN','Una ricetta sul target richiede riconciliazione.');
      }
    };
    await checkAuthority();
    const operation: RemoteGitOperation = {kind:'git-sync',action,origins,repository,branch,profileId,auth,expectedHead:c.head ?? '', ...(action === 'fetch' ? {expectedTrackingHead:c.trackingHead ?? ''} : {}), expectedRemoteHead:upstream,expected};
    const operationId = id('gitnode'), approvalDigest = hash(JSON.stringify(gitIntent(operation)));
    receipt = {id:id('gitsync'),ownerId:user.id,projectId:project.id,profileId,action,repository,branch,before,expected,resource,status:'running',createdAt:now(),
      remote:{targetId:target.id,operationId,generation:target.runnerGeneration ?? 1}};
    const beforeDispatch = async () => {
      await checkAuthority();
      if (!dispatched) { store.put('git-operation',receipt!); active.add(receipt!.id); dispatched = true; }
    };
    const result = await executeRemote({target,workspace:project.workspace,operation,operationId,signal,assertWritable:beforeDispatch,
      approve:async approval => {await checkAuthority(); return approval.kind === 'write' && approval.digest === approvalDigest;}});
    if (result.denied) {
      receipt.status = 'reconciled'; receipt.note = 'Node denied the operation before any workspace or upstream effect.'; receipt.finishedAt = now(); store.put('git-operation',receipt);
      throw new AppError(409,'GIT_DENIED','Operazione Git non autorizzata sul nodo.');
    }
    const final = readResult<{head:string;resource:WorkspaceResource}>(result);
    assert(final.head === expected && equalResource(final.resource,resource),409,'GIT_OBSERVATION','Il risultato del nodo richiede riconciliazione.');
    receipt.status = 'succeeded'; receipt.finishedAt = now(); store.put('git-operation',receipt);
    return {status:receipt.status,operationId:receipt.id,head:expected};
  } catch(error) {
    if (dispatched && receipt && receipt.status === 'running') {
      if ((error as {effectDispatched?:boolean})?.effectDispatched === false) {
        const code=(error as {code?:string}).code || 'GIT_ADMISSION';
        receipt.status='reconciled';receipt.finishedAt=now();receipt.note='Node rejected admission before any Git effect ('+code+').';store.put('git-operation',receipt);
        throw new AppError(409,code,'Il nodo ha rifiutato l’ammissione prima di eseguire Git. Controlla root, generazione e ricevute del server.');
      }
      receipt.status = 'uncertain'; store.put('git-operation',receipt);
      throw new AppError(409,'GIT_UNCERTAIN','Esito Git SSH da riconciliare prima di scrivere. La ricevuta del nodo conserva l’operazione senza credenziali.');
    }
    throw error;
  } finally {if (receipt) active.delete(receipt.id); fence?.(); unlock();}
}
