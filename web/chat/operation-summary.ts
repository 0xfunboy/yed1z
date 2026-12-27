import type { Approval, ChatMessage, ChatMessageAction, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import { failedAttempts, type RecordedStep, type Attempt } from './attempts.ts';
import { activeRunStatuses } from '../agents/status.ts';

export interface OperationSummary {
    state: 'empty' | 'pending' | 'recorded' | 'warning' | 'uncertain' | 'unavailable';
    text: string;
    successLabel?: string;
    hasActivity: boolean;
    tone?: 'active' | 'warning' | 'danger' | 'success';
    attempts: ReadonlyMap<number, Attempt>;
    recovered: number;
}

/** A tool name, argv or timestamp cannot distinguish identical parallel calls.
 * An older action may have only a receipt. Conflicting identifiers never link. */
export function operationMatcher(operations: readonly RunOperation[]) {
    const byId = new Map(operations.map(op => [op.id,op]));
    const byReceipt = new Map<string, RunOperation | undefined>();
    for (const op of operations) {
        if (op.evidenceId) byReceipt.set(op.evidenceId,byReceipt.has(op.evidenceId) ? undefined : op);
    }
    return (action: ChatMessageAction) => {
        const exact = action.id ? byId.get(action.id) : undefined;
        if (!action.evidenceId) return exact;
        if (exact?.evidenceId) return exact.evidenceId === action.evidenceId ? exact : undefined;
        const receipt = byReceipt.get(action.evidenceId);
        return exact && receipt && receipt !== exact ? undefined : exact ?? receipt;
    };
}

// Preserve the original receipt. A later verification applies only to its exact operation.
export function withReconciliations(actions: ChatMessageAction[] | undefined, run?: Run, approvals?: readonly Approval[], taskId?: string) {
    if (!actions?.length || !run?.operations?.length) return actions;
    const match = operationMatcher(taskId === undefined ? run.operations : run.operations.filter(op=>op.taskId===taskId));
    // Older turns persisted a generic denial even when the approval timed out.
    // Match the exact proposal, not nearby timestamps or the wording of a model reply.
    const expired = new Map(approvals?.filter(a => a.runId === run.id && a.status === 'expired' && !a.decidedBy &&
        !a.parkedOperationDigest && a.decidedAt && Date.parse(a.decidedAt) >= Date.parse(a.expiresAt)).map(a=>[a.id,a.operationId]));
    return actions.map(action => {
        const op = match(action);
        if (!op || action.kind === 'status') return action;
        // A refresh can include the runner receipt before the matching task
        // snapshot. Advance only provisional states, never reopen a closed step.
        const provisional = !action.status || ['pending','dispatched','running','inProgress','awaiting_approval'].includes(action.status);
        let status = action.status;
        if (op.state === 'reconciled') status = 'reconciled';
        else if (op.state === 'denied' && (op.approvalExpired || op.approvalIds?.some(id=>expired.get(id)===op.id))) status = 'expired';
        else if (!status || provisional && (op.evidenceId || ['failed','denied','uncertain','awaiting_approval'].includes(op.state) ||
            status === 'awaiting_approval' && op.state === 'running')) status = op.state;
        const evidenceId = action.evidenceId ?? op.evidenceId;
        return status === action.status && evidenceId === action.evidenceId ? action : {...action,status,evidenceId};
    });
}

/** Describe coordinator records only. Model prose never establishes an effect. */
export function operationSummary(message: ChatMessage, run: Run | undefined, evidence: readonly Evidence[], english: boolean, actions: readonly ChatMessageAction[]): OperationSummary {
    const recorded = new Set<string>();
    const proofs = new Map(evidence.filter(proof => proof.runId === message.runId).map(proof => [proof.id, proof]));
    const operations = run?.operations?.filter(operation => ['write', 'command', 'verify', 'deploy'].includes(operation.kind)) ?? [];
    const match = operationMatcher(operations);
    const steps: RecordedStep[] = [];
    const failures = new Set<string>();
    const unconfirmed = new Set<string>();
    const shown = new Set<string>();
    let waiting = false, queued = false, running = false, denied = false, expired = false, rejected = false, cancelled = false, uncertain = false, unreceipted = false;
    const expiredIds = new Set<string>();
    const downloads = new Map<string,string>();
    const expiredOperations = new Set(actions.filter(a=>a.status==='expired').map(a=>a.id));
    let hasActivity = false, reconciled = false;
    function observe(status: string | undefined, evidenceId: string | undefined, key: string, terminal?: ChatMessageAction['terminal']) {
        hasActivity = true;
        const proof = evidenceId ? proofs.get(evidenceId) : undefined;
        const receipt = evidenceId ?? key;
        if (status === 'uncertain') uncertain = true;
        else if (status === 'reconciled') reconciled = true;
        else if (status === 'awaiting_approval') waiting = true;
        else if (status === 'pending') queued = true;
        else if (status === 'running' || status === 'inProgress' || status === 'dispatched') running = true;
        else if (status === 'denied') denied = true;
        else if (status === 'expired') expired = true;
        else if (status === 'cancelled') cancelled = true;
        else if (proof?.details?.actionRejected) rejected = true;
        else if (status === 'failed' || proof?.ok === false || terminal?.interruption ||
            terminal?.exitCode !== undefined && terminal.exitCode !== null && terminal.exitCode !== 0) {
            failures.add(receipt);
            return 'failed';
        }
        else if (status === 'succeeded' || status === 'completed') {
            if (evidenceId || terminal?.exitCode === 0) {
                recorded.add(receipt);
                return 'recorded';
            }
            else unreceipted = true;
        } else unreceipted = true;
        // A pending, denied or uncertain receipt overrides a conflicting
        // success attached to the same operation in an older message.
        unconfirmed.add(receipt);
    }
    actions.forEach((action, index) => {
        if (action.kind === 'status') return;
        const operation = match(action);
        const key = action.evidenceId ?? action.id ?? 'saved-terminal-' + index;
        if (action.status==='expired') expiredIds.add(action.id ?? key);
        if (/^download_file(?:$| · )/u.test(action.title) && action.id && action.kind==='tool')
            downloads.set(action.id,action.evidenceId && proofs.get(action.evidenceId)?.ok!==false ? action.status ?? '' : '');
        const result = observe(action.status,action.evidenceId,key,action.terminal);
        if (!result && (action.status === 'running' || action.status === 'dispatched' || action.status === 'inProgress')
            && (operation?.state === 'running' || operation?.state === 'dispatched')) {
            steps.push({ordinal:index,action,operation,failed:false});
        }
        if (!result || shown.has(key)) return;
        shown.add(key);
        steps.push({ordinal:index,action,operation,proof:action.evidenceId ? proofs.get(action.evidenceId) : undefined,failed:result === 'failed'});
    });
    for (const operation of operations) {
        const timedOut=operation.state==='denied' && (operation.approvalExpired || expiredOperations.has(operation.id));
        if (timedOut) expiredIds.add(operation.id);
        observe(timedOut ? 'expired' : operation.state, operation.evidenceId, operation.id);
    }
    const requestedQuery = run?.webQuery;
    const research = message.webResearch && (!requestedQuery || message.webResearch.query === requestedQuery) ? message.webResearch
        : requestedQuery && run?.webResearch?.query === requestedQuery ? run.webResearch : undefined;
    if (research?.evidenceId) observe('succeeded', research.evidenceId, research.evidenceId);
    if (run?.phase === 'Ricerca sul web' && activeRunStatuses.has(run.status)) { running = true; hasActivity = true; }
    for (const id of failures) recorded.delete(id);
    for (const id of unconfirmed) recorded.delete(id);
    const timeline = run?.mode === 'chat' ? run.tasks.at(-1)?.timeline : undefined;
    const attempts = failures.size ? failedAttempts(steps,timeline) : new Map<number,Attempt>();
    const recovered = [...attempts.values()].filter(item => item.recoveredBy !== undefined).length;
    // Closing an interrupted turn preserves the original message error for audit.
    // Its outcome can still need verification even though the turn is closed.
    const closedAfterError = run?.status === 'cancelled' && message.status === 'error';
    const turnFailed = run?.status === 'failed' || message.status === 'error' && !closedAfterError;
    const turnInterrupted = run?.status === 'interrupted';
    const turnCancelled = run?.status === 'cancelled' || message.status === 'cancelled';
    const active = message.status === 'streaming' || !!run && activeRunStatuses.has(run.status);
    const warnings = uncertain || denied || expired || failures.size > recovered || rejected || cancelled || unreceipted;
    const complete = !turnInterrupted && !turnFailed && !turnCancelled && !active && !waiting && !queued && !running &&
        message.status === 'complete' && (!run || run.status === 'succeeded') && hasActivity;
    const parts: string[] = [];
    if (uncertain) parts.push(english ? 'Uncertain outcome' : 'Esito incerto');
    if (turnInterrupted) parts.push(english ? 'Turn interrupted' : 'Turno interrotto');
    else if (closedAfterError) parts.push(english ? 'Turn closed' : 'Turno chiuso');
    else if (turnFailed) parts.push(english ? 'Turn failed' : 'Turno non riuscito');
    else if (turnCancelled) parts.push(english ? 'Turn cancelled' : 'Turno annullato');
    else if (complete && !uncertain) {
        if (run?.delivery?.status==='partial' || run?.delivery?.status==='blocked') parts.push(english ? 'Turn ended' : 'Turno concluso');
        else parts.push(english ? 'Turn completed' : 'Turno completato');
    } else if (active && !waiting && !queued && !running && hasActivity) parts.push(english ? 'In progress' : 'In corso');
    if (reconciled && !uncertain) parts.push(english ? 'Outcome verified' : 'Esito verificato');
    if (denied) parts.push(english ? 'Proposal denied' : 'Proposta rifiutata');
    if (downloads.size>1) {
        const done=[...downloads.values()].filter(status=>status==='succeeded' || status==='completed').length;
        parts.push(english ? `${done}/${downloads.size} downloads completed` : `Download completati ${done}/${downloads.size}`);
    }
    if (expired) parts.push(expiredIds.size>1
        ? english ? `${expiredIds.size} approvals expired` : `${expiredIds.size} approvazioni scadute`
        : english ? 'Approval expired' : 'Approvazione scaduta');
    if (rejected) parts.push(english ? 'Call rejected' : 'Chiamata rifiutata');
    const other = failures.size - attempts.size;
    if (other) parts.push(english ? `${other} failed ${other === 1 ? 'operation' : 'operations'}`
        : `${other} ${other === 1 ? 'operazione non riuscita' : 'operazioni non riuscite'}`);
    if (cancelled) parts.push(english ? 'Action cancelled' : 'Azione annullata');
    if (waiting) parts.push(english ? 'Awaiting approval' : 'In attesa di approvazione');
    if (running && !waiting) parts.push(english ? 'Action in progress' : 'Azione in corso');
    if (queued && !running && !waiting) parts.push(english ? 'Action queued' : 'Azione in attesa');
    const successLabel = !recorded.size ? undefined
        : english ? `${recorded.size} successful ${recorded.size === 1 ? 'action' : 'actions'}`
        : `${recorded.size} ${recorded.size === 1 ? 'azione riuscita' : 'azioni riuscite'}`;
    if (unreceipted) parts.push(english ? 'Activity without a receipt' : 'Attività senza ricevuta');
    const unavailable = !run && message.actions === undefined;
    if (!hasActivity) parts.push(unavailable ? (english ? 'Turn activity not loaded' : 'Attività del turno non caricata')
        : message.status === 'streaming' ? (english ? 'No tools executed yet' : 'Nessuno strumento eseguito finora')
            : (english ? 'No tools executed' : 'Nessuno strumento eseguito'));
    return { text: parts.join(' | '), successLabel, hasActivity, attempts, recovered,
        tone: turnInterrupted || uncertain ? 'warning' : turnFailed ? 'danger' : turnCancelled ? 'warning'
            : active || waiting || queued || running ? 'active' : warnings ? 'warning' : complete ? 'success' : undefined,
        state: uncertain ? 'uncertain' : turnFailed || turnInterrupted || turnCancelled || warnings ? 'warning' : waiting || queued || running ? 'pending'
            : recorded.size || reconciled ? 'recorded' : unavailable ? 'unavailable' : 'empty' };
}
