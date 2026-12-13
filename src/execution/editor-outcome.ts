import type { ExecutionEvidence } from './types.ts';

/** Only the authenticated editor can attest that its native process stopped.
 * Earlier clients, SSH, sandbox receipts and lost replies remain uncertain. */
export function confirmedEditorStop(entries: ExecutionEvidence[] | undefined, targetId: string | undefined,
    workspace: string | undefined, operationId: string): ExecutionEvidence | undefined {
    if (!targetId?.startsWith('editor:') || !operationId || !entries) return;
    const processes = entries.filter(entry => entry.kind === 'process' || entry.timedOut || entry.cancelled);
    const [receipt] = processes;
    if (processes.length !== 1 || receipt?.kind !== 'process' || receipt.nativeStopConfirmed !== true ||
        !(receipt.timedOut === true || receipt.cancelled === true) ||
        receipt.operationId !== operationId || receipt.targetId !== targetId || receipt.workspace !== (workspace || '.') ||
        !receipt.terminal?.command || !receipt.terminal.cwd || receipt.terminal.exitCode !== receipt.exitCode ||
        !(Date.parse(receipt.finishedAt) >= Date.parse(receipt.startedAt))) return;
    return receipt;
}
