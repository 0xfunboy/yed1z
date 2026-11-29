import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assert, hash, now } from '../util.ts';
import { canonicalWorkspaceResource } from '../resource-quarantine.ts';
import { workspaceRoot } from './workspace.ts';
import { git, checked, inspect, endpoint, validBranch, sha, type RunOptions } from './git-workspace.ts';
import { gitIntent, type RemoteGitOperation } from './remote-git-types.ts';
import type { ExecutionRequest, ExecutionResult } from './types.ts';

/** Executed by the node-owned runner. No shell, arbitrary argv or workspace
 * credential helper is accepted. Network Git always uses a fresh private bare repo. */
export async function executeRemoteGit(request: ExecutionRequest): Promise<ExecutionResult> {
  const op = request.operation as RemoteGitOperation, startedAt = now();
  assert(Array.isArray(op.origins) && op.origins.length <= 128 && op.origins.every(origin => {
    try { const u = new URL(origin); return ['http:', 'https:'].includes(u.protocol) && u.origin === origin; } catch { return false; }
  }), 400, 'GIT_ORIGINS', 'Host Git non validi.');
  const root = await workspaceRoot(request.target.workspaceRoot, request.workspace);
  const resource = await canonicalWorkspaceResource(request.target, request.workspace);
  const result = (data: unknown): ExecutionResult => ({ok: true, output: 'Git operation observed on execution target.', data,
    evidence: [{kind: op.kind, targetId: request.target.id, workspace: request.workspace ?? '.', startedAt, finishedAt: now()}]});
  await request.assertReadable?.();
  if (op.kind === 'git-inspect') return result({checkout: await inspect(root, op.origins, request.signal), resource});
  const repository = endpoint(op.repository, op.origins), branch = validBranch(op.branch);
  assert(op.auth === undefined || typeof op.auth === 'string' && op.auth.length <= 6000 && /^Authorization: Basic [A-Za-z0-9+/]+={0,2}$/u.test(op.auth), 400, 'GIT_AUTH', 'Credenziale Git non valida.');
  const temp = await mkdtemp(path.join(tmpdir(), 'yed1z-git-account-'));
  const local: RunOptions = {signal: request.signal};
  const remote: RunOptions = {...local, network: true, auth: op.auth};
  const observe = async () => {
    const head = (await checked(temp, ['ls-remote', '--heads', repository, 'refs/heads/' + branch], remote)).split('\t')[0];
    assert(!head || sha.test(head), 502, 'GIT_REMOTE', 'Identità remota non valida.'); return head;
  };
  try {
    await checked(temp, ['init', '--bare', '--template=', '.'], local);
    const upstream = await observe();
    if (op.kind === 'git-observe') return result({remoteHead: upstream, resource});
    assert(['clone','fetch','pull','push'].includes(op.action) && typeof op.profileId === 'string' && op.profileId.length <= 200 &&
      typeof op.expectedHead === 'string' && (!op.expectedHead || sha.test(op.expectedHead)) &&
      typeof op.expectedRemoteHead === 'string' && (!op.expectedRemoteHead || sha.test(op.expectedRemoteHead)) && sha.test(op.expected), 400, 'GIT_REQUEST', 'Intento Git non valido.');
    assert(op.action !== 'fetch' || typeof op.expectedTrackingHead === 'string' && (!op.expectedTrackingHead || sha.test(op.expectedTrackingHead)),400,'GIT_REQUEST','Riferimento Git osservato non valido.');
    const clone = op.action === 'clone', checkout = await inspect(root, op.origins, request.signal);
    const consistent = async () => {
      const current = await inspect(root, op.origins, request.signal);
      assert(clone ? current.state === 'empty' : current.state === 'repository' && current.head === op.expectedHead &&
        current.branch === branch && current.repository === repository && (op.action === 'fetch' || !current.dirty) && (op.action !== 'fetch' || (current.trackingHead ?? '') === op.expectedTrackingHead) && (op.action !== 'push' || !current.splitPushUrl),
        409, 'GIT_CHANGED', 'Il checkout remoto è cambiato: ripeti la verifica.');
    };
    assert(clone ? !op.expectedHead && checkout.state === 'empty' : checkout.head === op.expectedHead, 409, 'GIT_CHANGED', 'Il commit del target è cambiato.');
    assert(upstream === op.expectedRemoteHead && (op.action === 'push' ? op.expected === op.expectedHead : op.expected === upstream), 409, 'GIT_CHANGED', 'Il ramo remoto è cambiato.');
    await consistent();
    if (upstream) {
      await checked(temp, ['fetch','--no-tags','--no-recurse-submodules',repository,'refs/heads/'+branch+':refs/heads/'+branch],remote);
      assert(await checked(temp,['rev-parse','refs/heads/'+branch],local) === upstream,409,'GIT_CHANGED','Il ramo remoto è cambiato.');
    }
    if (!clone) {
      await checked(temp,['fetch','--no-tags','--no-recurse-submodules',root,'HEAD:refs/yed1z/local'],local);
      assert(await checked(temp,['rev-parse','refs/yed1z/local'],local) === op.expectedHead,409,'GIT_CHANGED','Il commit locale è cambiato.');
      const before = op.action === 'push' ? upstream : op.expectedHead;
      assert(op.action === 'fetch' || !before || (await git(temp,['merge-base','--is-ancestor',before,op.expected],local)).code === 0,409,'GIT_DIVERGED','È consentito solo il fast-forward.');
    }
    const allowed = await request.approve({kind: 'write', title: 'Git '+op.action, detail: JSON.stringify(gitIntent(op)),
      targetId: request.target.id, workspace: request.workspace ?? '.', digest: hash(JSON.stringify(gitIntent(op)))});
    if (!allowed) return {ok:false, denied:true, output:'Git operation not approved.', evidence:[]};
    await request.assertWritable?.(); request.signal.throwIfAborted(); await consistent();
    const processes = {onStart: (pid: number) => request.recordProcess?.({pid, state:'started'}), onClose: (pid: number) => request.recordProcess?.({pid,state:'closed'})};
    if (op.action === 'push') {
      await checked(temp,['push','--porcelain','--force-with-lease=refs/heads/'+branch+':'+upstream,repository,op.expected+':refs/heads/'+branch],{...remote,...processes});
      assert(await observe() === op.expected,409,'GIT_OBSERVATION','Commit remoto da riconciliare.');
    } else if (op.action === 'fetch') {
      await checked(root,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules',temp,op.expected],{...local,...processes});
      await consistent();
      await checked(root,['update-ref','refs/remotes/origin/'+branch,op.expected,op.expectedTrackingHead || '0'.repeat(op.expected.length)],{...local,...processes});
    } else if (clone) {
      await checked(root,['clone','--template=','--no-hardlinks','--single-branch','--branch',branch,temp,'.'],{...local,...processes});
      await checked(root,['remote','set-url','origin',repository],{...local,...processes});
    } else {
      await checked(root,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules',temp,op.expected],{...local,...processes});
      await consistent();
      await checked(root,['merge','--ff-only','--no-edit',op.expected],{...local,...processes});
    }
    if (op.action !== 'push') {
      const last = await inspect(root,op.origins,request.signal);
      assert(last.head === (op.action === 'fetch' ? op.expectedHead : op.expected) && (op.action !== 'fetch' || last.trackingHead === op.expected) && last.branch === branch && last.repository === repository && (op.action === 'fetch' || !last.dirty),409,'GIT_OBSERVATION','Checkout da riconciliare.');
    }
    return result({head: op.expected, resource});
  } finally { await rm(temp,{recursive:true,force:true}); }
}
