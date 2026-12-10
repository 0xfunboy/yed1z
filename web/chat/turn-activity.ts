import type { AgentTask, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import type { ProviderSummary, TerminalReceipt } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { diffView } from './diff-view.ts';

type Controls = Pick<ViewControls, 'document' | 'el' | 'button' | 'time'>;
export interface TraceAccess {
    readEvidence(id: string): Promise<Evidence>;
    openArtifact(id: string, diff: boolean): Promise<void>;
}
export function summaryDetails(value: ProviderSummary | undefined, ui: Controls, title?: string): HTMLDetailsElement | undefined {
    if (!value?.text.trim() || !['codex', 'openai-responses'].includes(value.source)) return;
    const en = ui.document.documentElement.lang === 'en';
    const panel = ui.el('details', 'turn-trace');
    panel.dataset.traceKey = 'summary-' + (title ?? '');
    panel.append(ui.el('summary', '', title ?? (en ? 'Model reasoning summary' : 'Sintesi del ragionamento')));
    panel.append(ui.el('small', 'fine-print', value.source === 'codex' ? 'Codex CLI' : 'OpenAI Responses'),
        ui.el('p', 'trace-summary', value.text));
    if (value.truncated) panel.append(ui.el('small', 'fine-print', en ? 'Recorded excerpt' : 'Estratto registrato'));
    return panel;
}
function terminalRow(receipt: TerminalReceipt, ui: Controls, source: string): HTMLElement {
    const en = ui.document.documentElement.lang === 'en';
    const row = ui.el('div', 'trace-command');
    row.append(ui.el('small', 'fine-print', [source, receipt.cwd, typeof receipt.exitCode === 'number' ? 'exit ' + receipt.exitCode : ''].filter(Boolean).join(' · ')),
        ui.el('pre', 'trace-shell', receipt.command));
    if (receipt.output?.length) row.append(ui.el('pre', 'trace-output', receipt.output));
    else row.append(ui.el('small', 'fine-print', receipt.output === undefined ? (en ? 'Output unavailable' : 'Output non comunicato') : (en ? 'No output' : 'Nessun output')));
    if (receipt.outputTruncated) row.append(ui.el('small', 'fine-print', en ? 'Showing the end of the recorded output.' : 'È visibile la parte finale dell’output.'));
    return row;
}
const states: Record<string, [string, string]> = {
    dispatched: ['Inviata', 'Dispatched'], awaiting_approval: ['In attesa di approvazione', 'Awaiting approval'],
    running: ['In corso', 'Running'], succeeded: ['Riuscita', 'Succeeded'], failed: ['Fallita', 'Failed'],
    denied: ['Rifiutata', 'Denied'], uncertain: ['Esito incerto', 'Outcome uncertain'], reconciled: ['Riconciliata', 'Reconciled'],
};
function operationRow(run: Run, operation: RunOperation, access: TraceAccess, ui: Controls): HTMLElement {
    const en = ui.document.documentElement.lang === 'en', row = ui.el('details', 'trace-operation');
    row.dataset.traceKey = operation.id;
    const label = ui.el('summary', '', operation.label);
    label.append(ui.el('small', '', states[operation.state]?.[en ? 1 : 0] ?? operation.state));
    row.append(label, ui.el('small', 'fine-print', [run.tasks.find(task => task.id === operation.taskId)?.label,
        operation.resource?.path, ui.time(operation.startedAt), operation.id].filter(Boolean).join(' · ')));
    const body = ui.el('div'); row.append(body);
    const evidenceId = operation.evidenceId;
    if (!evidenceId) {
        body.append(ui.el('p', 'fine-print', en ? 'No execution receipt is available.' : 'Nessuna ricevuta di esecuzione disponibile.'));
        return row;
    }
    let loading = false;
    row.addEventListener('toggle', async () => {
        if (!row.open || loading) return;
        loading = true;
        body.replaceChildren(ui.el('small', 'fine-print', en ? 'Loading receipt…' : 'Caricamento ricevuta…'));
        try {
            const evidence = await access.readEvidence(evidenceId);
            if (evidence.runId !== run.id || evidence.id !== evidenceId || evidence.taskId !== operation.taskId) throw new Error(en ? 'Receipt unavailable' : 'Ricevuta non disponibile');
            body.replaceChildren();
            const records: ExecutionEvidence[] = Array.isArray(evidence.details?.execution) ? evidence.details.execution : [];
            let shown = 0;
            for (const record of records) {
                if (record?.terminal?.command) { body.append(terminalRow(record.terminal, ui, record.targetId)); shown++; }
                if (record?.patch?.text && operation.kind === 'write') {
                    body.append(diffView(ui.document, record.patch.text)); shown++;
                    if (record.patch.truncated) body.append(ui.el('p', 'fine-print', en ? 'Recorded diff preview is truncated.' : 'Anteprima del diff troncata.'));
                }
            }
            if (!shown) {
                body.append(ui.el('small', 'fine-print', en ? 'Recorded evidence' : 'Evidenza registrata'));
                if (evidence.output) body.append(ui.el('pre', 'trace-output', evidence.output));
            }
        } catch (error) {
            body.replaceChildren(ui.el('p', 'form-error', error instanceof Error ? error.message : String(error)));
            loading = false;
        }
    });
    return row;
}
export function executionDetails(run: Run, access: TraceAccess, ui: Controls, onlyTask?: AgentTask): HTMLElement | undefined {
    const en = ui.document.documentElement.lang === 'en';
    const tasks = onlyTask ? [onlyTask] : run.tasks;
    const operations = (run.operations ?? []).filter(op => (!onlyTask || onlyTask.id === op.taskId) && ['command','verify','deploy','write'].includes(op.kind));
    const recordedCommand = run.spec?.terminal?.kind === 'recipe' && operations.some(operation => operation.kind === 'command');
    const native = recordedCommand ? [] : tasks.flatMap(task => (task.actions ?? []).filter(action => action.terminal).map(action => ({task, action})));
    const patches = new Map<string,string>();
    // A task without an isolated patch can still reference the common candidate.
    for (const worktree of [...tasks.map(task => task.worktree), run.worktree]) {
        if (worktree?.reviewArtifactId) patches.set(worktree.reviewArtifactId, worktree.candidateCommit?.slice(0,12) ?? '');
    }
    if (!operations.length && !native.length && !patches.size) return;
    const panel = ui.el('details', 'turn-trace'); panel.dataset.traceKey = 'execution';
    panel.append(ui.el('summary', '', run.spec?.terminal ? (en ? 'Terminal' : 'Terminale') : (en ? 'Terminal and code changes' : 'Terminale e modifiche al codice')));
    for (const [id, commit] of patches) panel.append(ui.button([en ? 'Open candidate diff' : 'Apri diff del candidato', commit].filter(Boolean).join(' · '),
        () => access.openArtifact(id, true), {className:'button small subtle',icon:'code'}));
    for (const operation of operations) panel.append(operationRow(run, operation, access, ui));
    for (const {action, task} of native) panel.append(terminalRow(action.terminal!, ui,
        run.spec?.terminal ? '' : ['Codex CLI', task.label, action.status].filter(Boolean).join(' · ')));
    return panel;
}
