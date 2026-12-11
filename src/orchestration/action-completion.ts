import type { AgentTask, Evidence, Run } from '../contracts.ts';

const writes = new Set(['write_file', 'apply_patch', 'create_directory']);

/** Completion is an observation of the coordinator ledger, never a model claim. */
export function workspaceCompletion(run: Run, task: AgentTask, receipts: readonly Evidence[]) {
    const attemptId = task.attempts?.at(-1)?.id;
    const current = receipts.filter(receipt => {
        const action = receipt.details?.action as Record<string, unknown> | undefined;
        return receipt.kind === 'tool' && receipt.runId === run.id && receipt.projectId === run.projectId && receipt.taskId === task.id &&
            action?.runId === run.id && action.taskId === task.id && action.ownerId === run.ownerId && action.attemptId === attemptId &&
            action.serverId === run.spec?.serverId && action.targetId === run.spec?.targetId &&
            (action.workspace ?? '.') === (run.spec?.workspace ?? '.');
    });
    const mutations = current.filter(receipt => writes.has(receipt.title) || receipt.title === 'run_command');
    const effects = (run.operations ?? []).filter(operation => operation.taskId === task.id && ['write','command','native'].includes(operation.kind));
    const completed = mutations.filter(receipt => {
        if (!receipt.ok || receipt.details?.denied || receipt.details?.actionRejected) return false;
        const operationId = receipt.details?.operationId ?? receipt.details?.confirmedOperationId;
        const operation = effects.find(item => item.id === operationId);
        return !!operation && (operation.state === 'succeeded' || operation.reconciliation?.outcome === 'applied') &&
            (writes.has(receipt.title) || Array.isArray(receipt.details?.fileChanges) && receipt.details.fileChanges.length > 0);
    });
    return {
        completed: completed.map(receipt => receipt.id),
        observations: current.map(receipt => ({evidenceId:receipt.id,tool:receipt.title,ok:receipt.ok,
            denied:receipt.details?.denied === true})),
        // A missing-final-answer repair must never re-enter a mutation after
        // dispatch, denial, uncertainty, or an observed write in this task.
        mayRepair: effects.length === 0 && mutations.length === 0,
    };
}

/** Opaque receipt references in operational prose must exist in its supplied ledger. */
export function unknownReceiptReferences(text: string, known: ReadonlySet<string>): string[] {
    // Code examples are inert content, not completion claims.
    const prose = text.replace(/(^|\n)( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2\3[^\n]*(?=\n|$)/gu, '$1');
    return [...new Set(prose.match(/\bev_[a-f0-9]{32}\b/gu) ?? [])].filter(id => !known.has(id));
}
