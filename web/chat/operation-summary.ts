import type { ChatMessage, ChatMessageAction, Evidence, Run } from '../../src/contracts.ts';
import { activeRunStatuses } from '../agents/status.ts';

export interface OperationSummary {
    state: 'empty' | 'pending' | 'recorded' | 'warning' | 'uncertain' | 'unavailable';
    text: string;
    hasActivity: boolean;
}

// Preserve the original receipt. A later verification applies only to its exact operation.
export function withReconciliations(actions: ChatMessageAction[] | undefined, run?: Run) {
    if (!actions || !run?.operations?.some(op => op.state === 'reconciled')) return actions;
    const verified = new Set(run.operations.filter(op => op.state === 'reconciled').map(op => op.id));
    return actions.map(action => action.id && verified.has(action.id) ? {...action, status:'reconciled'} : action);
}

/** Describe coordinator records only. Model prose never establishes an effect. */
export function operationSummary(message: ChatMessage, run: Run | undefined, evidence: readonly Evidence[], english: boolean): OperationSummary {
    const recorded = new Set<string>();
    const proofs = new Map(evidence.filter(proof => proof.runId === message.runId).map(proof => [proof.id, proof]));
    const live = run?.tasks.flatMap(task => task.actions ?? []);
    const actions = withReconciliations(message.status === 'streaming' ? live ?? message.actions : message.actions ?? live, run) ?? [];
    const operations = run?.operations?.filter(operation => ['write', 'command', 'verify', 'deploy'].includes(operation.kind)) ?? [];
    let waiting = false, queued = false, running = false, denied = false, failed = false, rejected = false, cancelled = false, uncertain = false, unreceipted = false;
    let hasActivity = false, reconciled = false;
    function observe(status: string | undefined, evidenceId: string | undefined, key: string, terminal?: ChatMessageAction['terminal']) {
        hasActivity = true;
        const proof = evidenceId ? proofs.get(evidenceId) : undefined;
        if (status === 'uncertain') uncertain = true;
        else if (status === 'reconciled') reconciled = true;
        else if (status === 'awaiting_approval') waiting = true;
        else if (status === 'pending') queued = true;
        else if (status === 'running' || status === 'inProgress' || status === 'dispatched') running = true;
        else if (status === 'denied') denied = true;
        else if (status === 'cancelled') cancelled = true;
        else if (proof?.details?.actionRejected) rejected = true;
        else if (status === 'failed' || proof?.ok === false || terminal?.exitCode !== undefined && terminal.exitCode !== null && terminal.exitCode !== 0) failed = true;
        else if (status === 'succeeded' || status === 'completed') {
            if (evidenceId || terminal?.exitCode === 0) recorded.add(evidenceId ?? key);
            else unreceipted = true;
        } else unreceipted = true;
    }
    actions.forEach((action, index) => {
        if (action.kind !== 'status') observe(action.status, action.evidenceId, 'saved-terminal-' + index, action.terminal);
    });
    for (const operation of operations) observe(operation.state, operation.evidenceId, operation.id);
    const requestedQuery = run?.webQuery;
    const research = message.webResearch && (!requestedQuery || message.webResearch.query === requestedQuery) ? message.webResearch
        : requestedQuery && run?.webResearch?.query === requestedQuery ? run.webResearch : undefined;
    if (research?.evidenceId) observe('succeeded', research.evidenceId, research.evidenceId);
    if (run?.phase === 'Ricerca sul web' && activeRunStatuses.has(run.status)) { running = true; hasActivity = true; }
    const turnFailed = run?.status === 'failed' || message.status === 'error';
    const turnInterrupted = run?.status === 'interrupted';
    const parts: string[] = [];
    if (uncertain) parts.push(english ? 'Uncertain outcome' : 'Esito incerto');
    if (turnInterrupted) parts.push(english ? 'Turn interrupted' : 'Turno interrotto');
    else if (turnFailed) parts.push(english ? 'Turn failed' : 'Turno non riuscito');
    if (reconciled && !uncertain) parts.push(english ? 'Outcome verified' : 'Esito verificato');
    if (denied) parts.push(english ? 'Proposal denied' : 'Proposta rifiutata');
    if (rejected) parts.push(english ? 'Call rejected' : 'Chiamata rifiutata');
    if (failed) parts.push(english ? 'Action failed' : 'Azione non riuscita');
    if (cancelled) parts.push(english ? 'Action cancelled' : 'Azione annullata');
    if (waiting) parts.push(english ? 'Awaiting approval' : 'In attesa di approvazione');
    if (running && !waiting) parts.push(english ? 'Action in progress' : 'Azione in corso');
    if (queued && !running && !waiting) parts.push(english ? 'Action queued' : 'Azione in attesa');
    if (recorded.size) parts.push(english ? `${recorded.size} ${recorded.size === 1 ? 'action' : 'actions'} with receipts`
        : `${recorded.size} ${recorded.size === 1 ? 'azione con ricevuta' : 'azioni con ricevuta'}`);
    if (unreceipted) parts.push(english ? 'Activity without a receipt' : 'Attività senza ricevuta');
    const unavailable = !run && message.actions === undefined;
    if (!hasActivity) parts.push(unavailable ? (english ? 'Turn activity not loaded' : 'Attività del turno non caricata')
        : message.status === 'streaming' ? (english ? 'No tools executed yet' : 'Nessuno strumento eseguito finora')
            : (english ? 'No tools executed' : 'Nessuno strumento eseguito'));
    return { text: parts.join(' · '), hasActivity,
        state: uncertain ? 'uncertain' : turnFailed || turnInterrupted || denied || failed || rejected || cancelled || unreceipted ? 'warning' : waiting || queued || running ? 'pending'
            : recorded.size || reconciled ? 'recorded' : unavailable ? 'unavailable' : 'empty' };
}
