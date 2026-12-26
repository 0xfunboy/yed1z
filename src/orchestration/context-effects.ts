import type { AgentTask, Evidence, Run } from '../contracts.ts';
import type { VerifyContextEffect } from '../tool-context.ts';
import type { ActionScope, PreparedAction } from './action-kernel.ts';

/** A short prompt is disposable. Authority, execution state and the original
 * receipt stay in the coordinator. Never trust a model-visible status alone. */
export function contextEffects(run: Run, task: AgentTask, scope: ActionScope,
    read: (id:string) => (Evidence & {ownerId?:string}) | undefined) {
    const retired = new Set<string>();
    const matchesScope = (proof: Evidence & {ownerId?:string}) => {
        const origin = proof.details?.action as PreparedAction['provenance'] | undefined;
        return proof.kind==='tool' && proof.projectId===run.projectId && proof.runId===run.id && proof.taskId===task.id &&
            (proof.ownerId===undefined || proof.ownerId===scope.ownerId) &&
            origin?.ownerId===scope.ownerId && origin.runId===run.id && origin.taskId===task.id &&
            origin.attemptId===scope.attemptId && origin.targetId===scope.targetId &&
            origin.serverId===scope.serverId && (origin.workspace ?? '.')===(scope.workspace ?? '.');
    };
    const confirmed = (proof: Evidence, candidate?: Parameters<VerifyContextEffect>[0]) => {
        const details=proof.details;
        const origin=details?.action as PreparedAction['provenance'] | undefined;
        if (!matchesScope(proof) || !scope.attemptId || scope.attemptId!==task.attempts?.at(-1)?.id ||
            run.mode!=='chat' || run.ownerId!==scope.ownerId || task.runId!==run.id ||
            !details || details.attemptId!==scope.attemptId || !origin || origin.tool!==proof.title ||
            !task.evidenceIds.includes(proof.id) || !details.operationId || details.denied || details.approvalExpired ||
            details.confirmedOperationId || details.actionRejected) return false;
        const command=origin.tool==='run_command';
        if (!command && !['write_file','apply_patch','create_directory'].includes(origin.tool)) return false;
        const op=run.operations?.find(item=>item.id===details.operationId);
        if (!op || op.taskId!==task.id || op.attemptId!==scope.attemptId || !op.finishedAt ||
            op.kind!==(command?'command':'write') || op.evidenceId!==proof.id || op.approvalExpired || op.reconciliation ||
            op.state!==(proof.ok?'succeeded':'failed') || (!command && !proof.ok)) return false;
        if (candidate && (candidate.evidenceId!==proof.id || candidate.tool!==origin.tool ||
            candidate.callId!==origin.callId || candidate.status!==op.state ||
            candidate.argumentDigest!==origin.argumentDigest)) return false;
        const action=task.actions?.find(item=>item.id===op.id);
        if (!action || action.evidenceId!==proof.id || action.status!==op.state) return false;
        if (!command) return action.kind==='tool';
        const terminal=action.terminal;
        return action.kind==='command' && !!terminal && !terminal.interruption && !terminal.nativeStopConfirmed &&
            !terminal.sandboxStopConfirmed && Number.isInteger(terminal.exitCode) && (terminal.exitCode===0)===proof.ok;
    };
    const verify: VerifyContextEffect = candidate => {
        const proof=read(candidate.evidenceId);
        return !!proof && confirmed(proof,candidate);
    };
    return {
        verify, matchesScope,
        // Called only for the final pack, never for a speculative budget probe.
        retire(ids?:string[]) { for (const id of ids ?? []) retired.add(id); },
        visible: (proof:Evidence) => retired.has(proof.id) && confirmed(proof),
        prior(proposal:PreparedAction, commandKey?:string) {
            if (!proposal.effect || !retired.size) return;
            return run.operations?.findLast(op=>op.taskId===task.id && op.attemptId===scope.attemptId &&
                !!op.evidenceId && retired.has(op.evidenceId) &&
                (op.digest===proposal.digest || op.digest===proposal.legacyDigest ||
                    !!commandKey && op.kind==='command' && op.commandFingerprint===commandKey));
        }
    };
}
