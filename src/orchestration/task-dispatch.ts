import type { Orchestrator } from '../orchestrator.ts';
import type { AgentTask, Project, Run, User } from '../contracts.ts';
import { captureTaskCandidate, integrateTaskCandidate, prepareTaskWorktree } from './worktree-runtime.ts';
import { acquireWorkspace } from '../execution/index.ts';
import { sha256 } from '../execution/workspace.ts';
import { AppError, assert, safeError } from '../util.ts';
import { uncertainCodes } from './policy.ts';
import { runTeamProfile } from '../team-profile.ts';

// Readers see the stable common candidate while writers work in private
// checkouts. Never overlap a reader with an in-place writer or integration.
export function readyWorkerBatch(ready:AgentTask[],maxParallel:number,writerLimit:number,isolated:boolean) {
    const writers=ready.filter(t=>t.role==='coder');
    if (!writers.length) return ready.slice(0,maxParallel);
    const batch=writers.slice(0,isolated ? Math.min(maxParallel,writerLimit) : 1);
    if (isolated && writerLimit>1 && batch.length<maxParallel)
        batch.push(...ready.filter(t=>t.role==='researcher' && !t.worktree).slice(0,maxParallel-batch.length));
    return batch;
}

export async function executeWorkerBatch(this: Orchestrator, user: User, project: Project, run: Run, batch: AgentTask[], signal: AbortSignal): Promise<PromiseSettledResult<{ text: string }>[]> {
    const profile = runTeamProfile(this.store, run);
    const writers = batch.filter(task => task.role === 'coder');
    const isolated = writers.length > 0 && profile.limits.maxWriterParallel > 1 && !!run.worktree;
    assert(!writers.length || writers.length===batch.length || isolated && batch.every(task=>task.role==='coder' ||
        task.role==='researcher' && !task.worktree),409,'TASK_ISOLATION','Il lotto richiede una cartella separata per ogni writer.');
    if (!isolated) return await Promise.allSettled(batch.map(task => this.agent(user, project, run, task, task.role !== 'coder', signal)));
    for (const task of writers) {
        signal.throwIfAborted();
        await this.assertExecutionWritable(project, run);
        if (!task.worktree) {
            const source={...project,workspace:run.spec?.workspace};
            task.worktree = await this.worktreeMutation(run,source,'Prepara checkout del writer',key => prepareTaskWorktree(this.target(project), source.workspace, run.worktree!, task.id, signal,key),task);
            this.store.put('run', run);
            this.emit(run, 'task.worktree_prepared', task.label, { workspace: task.worktree.workspace, baseCommit: task.worktree.baseCommit }, task.id);
        }
    }
    const results = await Promise.allSettled(batch.map(async task => {
        if (task.role==='researcher') return this.agent(user,project,run,task,true,signal);
        const execution = { ...project, workspace: task.worktree!.workspace };
        const unlock = await acquireWorkspace(this.target(execution), execution.workspace, signal);
        try {
            await this.assertExecutionWritable(execution, run);
            return await this.agent(user, execution, run, task, false, signal);
        } finally { unlock(); }
    }));
    // No combination is published after an uncertain sibling. Its exclusive
    // resource stays quarantined by the existing operation journal.
    if (results.some(result => result.status === 'rejected')) return results;
    await integrateCompletedWriters.call(this, user, project, run, signal);
    return results;
}

/** A completed worker may have been persisted just before pause/restart, before
 * its batch could integrate. Drain those candidates without invoking it again.
 * Prepared siblings still paused/running must finish before the batch is joined. */
export async function integrateCompletedWriters(this: Orchestrator, user: User, project: Project, run: Run, signal: AbortSignal): Promise<void> {
    if (!run.worktree) return;
    const current = run.tasks.filter(task => run.checkpoint?.taskIds?.includes(task.id));
    if (current.some(task => task.worktree && !task.worktree.integratedCommit && task.status !== 'succeeded')) return;
    const pending = run.tasks.filter(task => run.checkpoint?.taskIds?.includes(task.id) && task.role === 'coder' && task.status === 'succeeded' && task.worktree && !task.worktree.integratedCommit);
    for (const task of pending) {
        signal.throwIfAborted();
        await this.assertExecutionWritable({ ...project, workspace: task.worktree!.workspace }, run);
        const capture = this.beginOperation(run, task, 'command', 'Identifica candidato del writer', sha256(JSON.stringify([task.id, task.worktree!.baseCommit, 'capture'])));
        try {
            task.worktree = await captureTaskCandidate(this.target(project), task.worktree!, signal, capture.remoteOperationId);
            const evidence = this.evidence(run, task, 'tool', 'Candidato del writer', true, task.worktree.candidateCommit!, { commit: task.worktree.candidateCommit, baseCommit: task.worktree.baseCommit, files: task.worktree.changedFiles });
            this.finishOperation(run, capture, 'succeeded', evidence.id);
        } catch (error) {
            this.finishOperation(run, capture, 'uncertain');
            throw new AppError(409, 'EXECUTION_UNCERTAIN', 'Identificazione del candidato interrotta: riconcilia il worktree del task. ' + safeError(error));
        }
        await this.assertExecutionWritable(project, run);
        const operation = this.beginOperation(run, task, 'command', 'Integra writer isolato', sha256(JSON.stringify([task.id, task.worktree.baseCommit, task.worktree.candidateCommit, run.worktree!.candidateCommit ?? run.worktree!.baseCommit])));
        // Integration affects the common candidate, not the child's checkout.
        operation.resource = structuredClone(run.spec!.resource!);
        this.store.put('run', run);
        try {
            const receipt = await integrateTaskCandidate(this.target(project), run.worktree!, task.worktree, task.id, signal, operation.remoteOperationId);
            (run.integration ??= []).push(receipt);
            const evidence = this.evidence(run, task, 'tool', 'Integrazione del writer', receipt.state === 'integrated', receipt.detail, { integration: receipt });
            this.finishOperation(run, operation, receipt.state === 'integrated' ? 'succeeded' : 'failed', evidence.id);
            if (receipt.state === 'conflict') {
                task.status = 'blocked';
                task.error = 'Conflitto di integrazione: i worktree e le prove sono conservati. Serve una decisione sul candidato comune.';
                this.emit(run, 'task.integration_conflict', task.error, { taskId: task.id, evidenceId: evidence.id }, task.id);
                throw new AppError(409, 'TASK_INTEGRATION_CONFLICT', task.error);
            }
            task.worktree.integratedCommit = receipt.integratedCommit;
            run.worktree!.candidateCommit = receipt.integratedCommit;
            this.store.put('run', run);
            this.emit(run, 'task.integrated', task.label, { taskId: task.id, commit: receipt.integratedCommit, evidenceId: evidence.id }, task.id);
        } catch (error) {
            if (!operation.finishedAt) this.finishOperation(run, operation, uncertainCodes.has(String((error as { code?: string }).code)) || signal.aborted ? 'uncertain' : 'failed');
            throw error instanceof AppError ? error : new AppError(409, 'EXECUTION_UNCERTAIN', safeError(error));
        }
    }
    if (pending.length) await this.captureCandidate(user, project, run, signal);
}
