import type { RunWorktree } from '../contracts.ts';
import type { TaskIntegrationReceipt, TaskWorktree } from '../team-contracts.ts';
import type { ExecutionTarget } from './types.ts';
import { createCandidate, ensureWorktree, identifyWorktree, repositoryIdentity } from './worktree.ts';
import { canonicalWorkspaceResource } from '../resource-quarantine.ts';
import { workspaceRoot } from './workspace.ts';
import { runProcess } from './process.ts';
import { gitProcessRecorder } from './worktree-process.ts';
import { AppError, assert, now } from '../util.ts';

const objectId = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
const git = (cwd: string, args: string[], signal: AbortSignal) => runProcess(['git', '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'user.name=yed1z', '-c', 'user.email=yed1z@localhost', ...args], { cwd, signal, timeoutMs: 60000,onProcess:gitProcessRecorder.getStore() });
async function output(cwd: string, args: string[], signal: AbortSignal): Promise<string> {
    const result = await git(cwd, args, signal);
    signal.throwIfAborted();
    assert(result.ok && !result.truncated, 409, 'TASK_WORKTREE', 'Git non ha completato l’operazione sul checkout isolato: ' + result.output.slice(-1800));
    return result.output.trim();
}

/** Creation/integration are serialized by the coordinator; inference may be concurrent. */
export async function prepareTaskWorktree(target: ExecutionTarget, sourceWorkspace: string | undefined, common: RunWorktree, taskId: string, signal: AbortSignal): Promise<TaskWorktree> {
    assert(target.kind === 'local' && /^task_[a-f0-9]{32}$/u.test(taskId), 409, 'TASK_WORKTREE', 'Il coding parallelo richiede un target Git locale e un ID del coordinator.');
    const checkout = await workspaceRoot(target.workspaceRoot, common.workspace);
    assert(await repositoryIdentity(checkout,signal)===common.sourceRepository,409,'TASK_REPOSITORY','Il repository del candidato comune è cambiato.');
    assert(!(await output(checkout, ['status', '--porcelain=v1', '--untracked-files=all'], signal)), 409, 'TASK_INTEGRATION_DIRTY', 'Il candidato comune deve essere pulito prima di isolare nuovi writer.');
    const baseCommit = await output(checkout, ['rev-parse', '--verify', 'HEAD'], signal);
    assert(objectId.test(baseCommit) && [common.baseCommit, common.candidateCommit].includes(baseCommit), 409, 'TASK_BASE_CHANGED', 'La base comune è cambiata fuori dal coordinator.');
    // Reuse the established managed-path boundary. The model cannot choose this ID.
    const managedId = 'run_' + taskId.slice('task_'.length);
    const info = await identifyWorktree(target, sourceWorkspace, managedId, signal);
    assert(info.sourceRepository === common.sourceRepository, 409, 'TASK_REPOSITORY', 'Il writer deve usare il repository della missione.');
    assert(info.baseCommit === common.baseCommit, 409, 'TASK_BASE_CHANGED', 'Il checkout di origine è avanzato: prepara una nuova missione sulla base corrente.');
    info.baseCommit = baseCommit;
    await ensureWorktree(target, sourceWorkspace, info, managedId, signal);
    return { ...info, managedId, state: 'active', resource: await canonicalWorkspaceResource(target, info.workspace) };
}

export async function captureTaskCandidate(target: ExecutionTarget, info: TaskWorktree, signal: AbortSignal): Promise<TaskWorktree> {
    const candidate = await createCandidate(target, info, info.managedId, signal);
    return { ...info, candidateCommit: candidate.commit, candidateRef: candidate.ref, changedFiles: candidate.files };
}

/** Merge in Git's object database first. Conflicts never modify the shared checkout.
 * Only a clean, still-current common candidate may receive the resulting tree. */
export async function integrateTaskCandidate(target: ExecutionTarget, common: RunWorktree, task: TaskWorktree, taskId: string, signal: AbortSignal): Promise<TaskIntegrationReceipt> {
    assert(target.kind === 'local' && task.sourceRepository === common.sourceRepository && task.candidateCommit && objectId.test(task.candidateCommit), 409, 'TASK_CANDIDATE', 'Candidato del writer non valido.');
    const checkout = await workspaceRoot(target.workspaceRoot, common.workspace);
    assert(await repositoryIdentity(checkout,signal)===common.sourceRepository,409,'TASK_REPOSITORY','Il repository del candidato comune è cambiato.');
    const expected = common.candidateCommit ?? common.baseCommit;
    const head = await output(checkout, ['rev-parse', '--verify', 'HEAD'], signal);
    assert(head === expected, 409, 'TASK_BASE_CHANGED', 'La base comune è cambiata: integrazione rifiutata.');
    assert(!(await output(checkout, ['status', '--porcelain=v1', '--untracked-files=all'], signal)), 409, 'TASK_INTEGRATION_DIRTY', 'Modifiche esterne nel candidato comune: integrazione rifiutata.');
    const receipt: TaskIntegrationReceipt = { taskId, baseCommit: task.baseCommit, candidateCommit: task.candidateCommit,
        previousCommit: head, state: 'conflict', detail: '', createdAt: now() };
    const merge = await git(checkout, ['merge-tree', '--write-tree', `--merge-base=${task.baseCommit}`, head, task.candidateCommit], signal);
    signal.throwIfAborted();
    if (merge.exitCode === 1 && !merge.timedOut && !merge.cancelled && !merge.truncated) {
        receipt.detail = merge.output.slice(0, 12000);
        return receipt;
    }
    assert(merge.ok && !merge.truncated, 409, 'TASK_INTEGRATION_UNSUPPORTED', 'Il target non supporta l’integrazione Git controllata. Mantieni i writer seriali.');
    const tree = merge.output.split('\n')[0].trim();
    assert(objectId.test(tree), 409, 'TASK_CANDIDATE', 'Git non ha restituito un albero di integrazione valido.');
    const commit = await output(checkout, ['commit-tree', tree, '-p', head, '-p', task.candidateCommit, '-m', `yed1z integrate ${taskId}`], signal);
    assert(objectId.test(commit), 409, 'TASK_CANDIDATE', 'Identità del candidato integrato non valida.');
    // Ref identity is checked again immediately before the filesystem effect.
    assert(await output(checkout, ['rev-parse', '--verify', 'HEAD'], signal) === head, 409, 'TASK_BASE_CHANGED', 'La base è avanzata durante la preparazione dell’integrazione.');
    let changed = false;
    try {
        changed = true;
        await output(checkout, ['read-tree', '-u', '-m', head, commit], signal);
        await output(checkout, ['update-ref', '--no-deref', 'HEAD', commit, head], signal);
    } catch (error) {
        if (changed) throw new AppError(409, 'EXECUTION_UNCERTAIN', 'Integrazione interrotta: riconcilia il candidato comune prima di continuare. ' + String(error));
        throw error;
    }
    return { ...receipt, state: 'integrated', integratedCommit: commit, detail: `Integrato ${task.candidateCommit} in ${commit}; revisione e test comuni ancora necessari.` };
}
