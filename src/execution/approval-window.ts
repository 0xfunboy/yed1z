// The coordinator owns the decision. The runner must wait a little longer
// for the correlated reply, even for long, interactive workspace turns.
export const CHAT_APPROVAL_MS = 60 * 60_000;
export const RUNNER_APPROVAL_MS = CHAT_APPROVAL_MS + 60_000;
export const LEGACY_REMOTE_APPROVAL_MS = 300_000 - 30_000;
export const APPROVAL_CAPABILITY = 'approval-window-v1';

export interface ApprovalWindow {
    maxWaitMs: number;
    /** Closed if the remote process returns, disconnects or stops waiting. */
    signal: AbortSignal;
}

export const EXPIRED_APPROVAL_MESSAGE = 'Tempo per l’approvazione scaduto. Operazione non eseguita. Per procedere invia una nuova richiesta.';
