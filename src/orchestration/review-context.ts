import type { AgentTask, Artifact, Evidence, Run } from '../contracts.ts';
import type { ReviewContextScope } from '../context.ts';
import type { Retrieved } from '../knowledge.ts';
import type { Store } from '../store.ts';

/** Durable provenance for review; prior runs remain history and never become the current candidate. */
export function reviewContext(store: Store, run: Run, task: AgentTask, retrieved: readonly Retrieved[]): ReviewContextScope | undefined {
    if (task.role !== 'reviewer') return;
    const currentTasks = new Map(run.tasks.filter(item => item.id === task.id || task.dependencies.includes(item.id)).map(item => [item.id, item]));
    const receipts = [...new Set([...currentTasks.values()].flatMap(item => item.evidenceIds))]
        .map(id => store.get<Evidence>('evidence', id))
        .filter((proof): proof is Evidence => {
            if (!proof || proof.runId !== run.id || proof.projectId !== run.projectId || !proof.taskId || proof.kind !== 'tool') return false;
            const source = currentTasks.get(proof.taskId);
            const attemptId = source?.attempts?.at(-1)?.id;
            return !!source && (!attemptId || proof.details?.attemptId === attemptId);
        }).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const bounded = receipts.slice(-64);
    const observations = bounded.map(proof => {
        const details = proof.details ?? {};
        const sourceRead = details.sourceRead as {path?: unknown;sha256?: unknown;first?: unknown;last?: unknown;lines?: unknown} | undefined;
        const source = currentTasks.get(proof.taskId!)!;
        const rawChanges = Array.isArray(details.fileChanges) ? details.fileChanges : [];
        const fileChanges = rawChanges.slice(0, 32).flatMap(change => {
            if (!change || typeof change !== 'object' || typeof change.path !== 'string') return [];
            return [{ path: change.path, kind: change.kind,
                ...(typeof change.beforeSha256 === 'string' || change.beforeSha256 === null ? { beforeSha256: change.beforeSha256 } : {}),
                ...(typeof change.sha256 === 'string' || change.sha256 === null ? { sha256: change.sha256 } : {}),
            }];
        });
        return { evidenceId: proof.id, runId: proof.runId, taskId: proof.taskId, attemptId: source.attempts?.at(-1)?.id,
            tool: proof.title, ok: proof.ok, observedAt: proof.createdAt,
            ...(source.worktree ? { taskCommit: source.worktree.candidateCommit, integratedCommit: source.worktree.integratedCommit } : {}),
            ...(sourceRead && typeof sourceRead.path === 'string' && typeof sourceRead.sha256 === 'string'
                ? { read: { path: sourceRead.path, sha256: sourceRead.sha256, first: sourceRead.first, last: sourceRead.last, lines: sourceRead.lines } } : {}),
            ...(fileChanges.length ? { fileChanges, ...(rawChanges.length > fileChanges.length ? { fileChangesTruncated: true } : {}) } : {}),
        };
    });
    const sourceRuns: Record<string, string> = {};
    for (const source of retrieved) {
        const artifact = store.get<Artifact>('artifact', source.id);
        if (artifact?.runId && artifact.projectId === run.projectId) sourceRuns[source.id] = artifact.runId;
    }
    return { runId: run.id, taskId: task.id, attemptId: task.attempts?.at(-1)?.id, iteration: run.iteration,
        planRevision: run.planRevision, candidateDigest: run.checkpoint?.reviewWorkspaceDigest,
        candidateCommit: run.worktree?.candidateCommit, observations, omittedObservations: receipts.length - bounded.length, sourceRuns };
}
