import type { AgentTask, Artifact, Conversation, Evidence, Run } from '../contracts.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { ReviewContextScope } from '../context.ts';
import type { Retrieved } from '../knowledge.ts';
import type { Store } from '../store.ts';
import { currentReceiptDetails } from '../turn-evidence.ts';
import { assert } from '../util.ts';

function reviewReceipts(store:Store,run:Run,task:AgentTask):Evidence[] {
    if(task.role!=='reviewer' || task.runId!==run.id || !run.tasks.some(item=>item.id===task.id && item.role==='reviewer'))return [];
    const currentTasks=new Map(run.tasks.filter(item=>item.runId===run.id && (item.id===task.id || task.dependencies.includes(item.id))).map(item=>[item.id,item]));
    return [...new Set([...currentTasks.values()].flatMap(item=>item.evidenceIds))]
        .map(id=>store.get<Evidence>('evidence',id)).filter((proof):proof is Evidence=>{
            if(!proof || proof.runId!==run.id || proof.projectId!==run.projectId || !proof.taskId || !['tool','test'].includes(proof.kind))return false;
            const source=currentTasks.get(proof.taskId),attemptId=source?.attempts?.at(-1)?.id;
            const action=proof.details?.action as {ownerId?:unknown}|undefined;
            return !!source && source.evidenceIds.includes(proof.id) && !!attemptId && proof.details?.attemptId===attemptId &&
                (action?.ownerId===undefined || action.ownerId===run.ownerId);
        }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
}

export const reviewEvidenceTool:ToolDefinition={name:'read_turn_evidence',
    description:'Read the recorded output, command result or diff of a current-run receipt belonging to this review task or its direct dependencies. Use a supplied evidenceId. This observes an immutable receipt; it never executes the command again. Output may be partial; inspect current files separately with read_file.',
    parameters:{type:'object',properties:{evidenceId:{type:'string',minLength:1,maxLength:120}},required:['evidenceId'],additionalProperties:false}};

export function readReviewEvidence(store:Store,thread:Conversation,run:Run,task:AgentTask,evidenceId:unknown) {
    const current=store.get<Run>('run',run.id),assigned=current?.tasks.find(item=>item.id===task.id);
    assert(current && assigned?.role==='reviewer' && current.mode==='mission' && current.ownerId===run.ownerId &&
        current.ownerId===thread.ownerId && current.projectId===run.projectId && current.projectId===thread.projectId &&
        current.conversationId===run.conversationId && current.conversationId===thread.id && assigned.attempts?.at(-1)?.id===task.attempts?.at(-1)?.id,
        404,'TURN_EVIDENCE','Ricevuta non disponibile in questa revisione.');
    const proof=typeof evidenceId==='string' && evidenceId.length<=120 ? reviewReceipts(store,current,assigned).find(item=>item.id===evidenceId) : undefined;
    assert(proof,404,'TURN_EVIDENCE','Ricevuta non disponibile in questa revisione.');
    return currentReceiptDetails(proof,2200);
}

/** Durable provenance for review; prior runs remain history and never become the current candidate. */
export function reviewContext(store: Store, run: Run, task: AgentTask, retrieved: readonly Retrieved[]): ReviewContextScope | undefined {
    if (task.role !== 'reviewer') return;
    const currentTasks = new Map(run.tasks.filter(item => item.id === task.id || task.dependencies.includes(item.id)).map(item => [item.id, item]));
    const receipts = reviewReceipts(store,run,task);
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
            ...(proof.kind==='test' || Array.isArray(details.execution) && details.execution.some(item=>item?.terminal)
                ? {recordedResult:currentReceiptDetails(proof)} : {}),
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
