import type { ChatMessageAction, Evidence, RunOperation } from '../../src/contracts.ts';
import { selectors } from './action-description.ts';

export interface Attempt {
    recoveredBy?: number;
    fileUpdatedBy?: number;
}

export interface RecordedStep {
    ordinal: number;
    action: ChatMessageAction;
    operation?: RunOperation;
    proof?: Evidence;
    failed: boolean;
}

// Digest equality includes the complete arguments, unlike the shortened
// invocation in the disclosure (which can even omit all command arguments).
function identity(step: RecordedStep) {
    const {action, operation, proof} = step;
    if (!action.evidenceId || action.observation?.alreadyApplied || action.terminal?.interruption ||
        proof?.details?.confirmedOperationId || proof?.details?.actionRejected) return;
    if (operation) {
        if (operation.state !== (step.failed ? 'failed' : 'succeeded') || operation.evidenceId !== action.evidenceId ||
            !operation.taskId || !/^[a-f0-9]{64}$/.test(operation.digest)) return;
        return JSON.stringify([operation.taskId, operation.kind, operation.digest]);
    }
    const meta = proof?.details?.action as Record<string, unknown> | undefined;
    if (!proof || !meta || !proof.taskId || proof.taskId !== meta.taskId || proof.runId !== meta.runId ||
        proof.ok === step.failed || typeof meta.tool !== 'string' || !meta.tool || !meta.ownerId ||
        typeof meta.argumentDigest !== 'string' || !/^[a-f0-9]{64}$/.test(meta.argumentDigest)) return;
    return JSON.stringify([meta.taskId, meta.ownerId, meta.serverId, meta.targetId, meta.workspace, meta.tool, meta.argumentDigest]);
}

/** One reverse pass per message. A different edit to the same file is
 * useful context but never proves that the failed operation succeeded. */
export function failedAttempts(steps: RecordedStep[]) {
    const attempts = new Map<number, Attempt>();
    const successes = new Map<string, RecordedStep>();
    const files = new Map<string, RecordedStep>();
    for (let i = steps.length - 1; i >= 0; --i) {
        const step = steps[i]!;
        const {action, operation, ordinal, failed} = step;
        const key = identity(step);
        if (!failed) {
            if (!key || action.terminal && action.terminal.exitCode !== 0) continue;
            successes.set(key,step);
            if (operation?.kind === 'write') {
                for (const change of operation.fileChanges ?? []) {
                    if (change.kind === 'created' || change.kind === 'modified')
                        files.set(JSON.stringify([operation.taskId, change.path]),step);
                }
            }
            continue;
        }
        const attempt: Attempt = {};
        attempts.set(ordinal,attempt);
        if (!key) continue;
        const next = successes.get(key);
        if (next && next.action.evidenceId !== action.evidenceId) attempt.recoveredBy = next.ordinal;
        else if (operation?.kind === 'write') {
            const path = selectors(action.invocation).get('path');
            if (typeof path !== 'string' || !path || /…|\[redacted\]/.test(path)) continue;
            const update = files.get(JSON.stringify([operation.taskId, path]));
            if (update && update.action.evidenceId !== action.evidenceId) attempt.fileUpdatedBy = update.ordinal;
        }
    }
    return attempts;
}
