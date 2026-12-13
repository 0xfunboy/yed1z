import type { AgentTask, ChatMessageAction, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import type { ProviderSummary, TerminalReceipt } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { diffView } from './diff-view.ts';

type Controls = Pick<ViewControls, 'document' | 'el' | 'button' | 'time' | 'pill'>;
export interface TraceAccess {
    askAboutDiff?(selection: import('../../src/shared/diff-lines.ts').DiffSelection): Promise<void>;
    targetName?(id: string): string | undefined;
    readEvidence(id: string): Promise<Evidence>;
    openArtifact(id: string, diff: boolean): Promise<void>;
}
interface Progress {
    summary?: ProviderSummary;
    startedAt?: string;
    reasoningStartedAt?: string;
    thinkingMs?: number;
    durationMs?: number;
    contextTokens?: number;
    liveStatus?: string;
    taskLabel?: string;
}

/** Never derive a summary from private reasoning, the answer, or a tool command.
 * A provider may expose just a start signal or a measured time. */
export function modelActivity(ui: Controls, progress: Progress): HTMLDetailsElement | undefined {
    const {summary, startedAt, reasoningStartedAt, thinkingMs, durationMs, liveStatus, taskLabel} = progress;
    const value = summary?.text.trim() && (summary.source === 'codex' || summary.source === 'openai-responses') ? summary : undefined;
    const en = ui.document.documentElement.lang === 'en';
    const seconds = (ms?: number) => typeof ms === 'number' && Number.isFinite(ms) && ms > 0
        ? new Intl.NumberFormat(en ? 'en' : 'it', {maximumFractionDigits:2}).format(ms < 1000 ? ms : ms / 1000)
            + (ms < 1000 ? ' ms' : ' s') : undefined;
    const measured = seconds(thinkingMs);
    const total = seconds(durationMs);
    if (!value && !reasoningStartedAt && !measured && !startedAt && !total && !liveStatus) return;
    const panel = ui.el('details', 'turn-trace model-progress');
    panel.dataset.traceKey = value ? 'summary-' : 'processing';
    const heading = ui.el('summary');
    const label = value ? (en ? 'Model reasoning summary' : 'Sintesi del ragionamento')
        : (en ? 'Model activity' : 'Elaborazione del modello');
    const row = ui.el('span','model-progress-heading');
    row.append(ui.el('span','model-progress-title', taskLabel ? label + ' · ' + taskLabel : label));
    if (liveStatus) {
        panel.open = true;
        panel.dataset.liveProgress = '';
        const status = ui.el('span','model-progress-state',liveStatus);
        status.setAttribute('role','status');
        row.append(status);
    } else if (measured && (value || reasoningStartedAt || total)) {
        row.append(ui.el('span','model-progress-time',value ? measured : (en ? 'Reasoning' : 'Ragionamento') + ' · ' + measured));
    }
    heading.append(row);
    panel.append(heading);
    const info = ui.el('div','model-progress-info');
    if (value) {
        info.append(ui.el('span','', value.source === 'codex' ? 'Codex CLI' : 'OpenAI Responses'));
        if (value.truncated) info.append(ui.el('span','',en ? 'Recorded excerpt' : 'Estratto registrato'));
    }
    if (startedAt && !value && !reasoningStartedAt) info.append(ui.el('span','',(en ? 'Task started at ' : 'Avvio attività alle ') + ui.time(startedAt)));
    if (reasoningStartedAt) {
        const label = value ? (en ? 'Started at ' : 'Inizio alle ') : (en ? 'Reasoning started at ' : 'Inizio del ragionamento alle ');
        info.append(ui.el('span','',label + ui.time(reasoningStartedAt)));
    }
    if (!value && progress.contextTokens && progress.contextTokens > 0) {
        const tokens = progress.contextTokens.toLocaleString(en ? 'en' : 'it');
        info.append(ui.el('span','',(en ? 'Context ≈ ' : 'Contesto ≈ ') + tokens + (en ? ' tokens' : ' token')));
    }
    if (!value && !reasoningStartedAt && !total && measured) info.append(ui.el('span','',(en ? 'Reasoning time' : 'Tempo di ragionamento') + ' · ' + measured));
    if (total && !liveStatus) info.append(ui.el('span','',(en ? 'Recorded time' : 'Durata registrata') + ' · ' + total));
    if (info.childElementCount) panel.append(info);
    if (value) {
        const content = ui.el('div','trace-summary');
        content.append(renderMarkdown(ui.document,value.text));
        panel.append(content);
    }
    return panel;
}
export function summaryDetails(summary: ProviderSummary | undefined, ui: Controls): HTMLDetailsElement | undefined {
    return modelActivity(ui, {summary});
}
export function terminalRow(receipt: TerminalReceipt, ui: Controls, source: string): HTMLElement {
    const en = ui.document.documentElement.lang === 'en';
    const row = ui.el('div', 'trace-command');
    const metadata = [source, receipt.cwd, typeof receipt.exitCode === 'number' ? 'exit ' + receipt.exitCode : ''].filter(Boolean).join(' · ');
    if (metadata) row.append(ui.el('small', 'trace-command-meta', metadata));
    row.append(ui.el('span', 'trace-command-label', en ? 'Command' : 'Comando'),
        ui.el('pre', 'trace-shell', receipt.command));
    if (receipt.output?.length) row.append(ui.el('span', 'trace-command-label', 'Output'), ui.el('pre', 'trace-output', receipt.output));
    else row.append(ui.el('small', 'fine-print', receipt.output === undefined ? (en ? 'Output unavailable' : 'Output non comunicato') : (en ? 'No output' : 'Nessun output')));
    if (receipt.outputTruncated) row.append(ui.el('small', 'fine-print', en ? 'Showing the end of the recorded output.' : 'È visibile la parte finale dell’output.'));
    return row;
}
const states: Record<string, [string, string]> = {
    dispatched: ['Inviata', 'Dispatched'], awaiting_approval: ['In attesa di approvazione', 'Awaiting approval'],
    running: ['In corso', 'Running'], succeeded: ['Riuscita', 'Succeeded'], failed: ['Fallita', 'Failed'],
    denied: ['Rifiutata', 'Denied'], uncertain: ['Esito incerto', 'Outcome uncertain'], reconciled: ['Riconciliata', 'Reconciled'],
};
/** Resolve each receipt on demand and bind it to the displayed turn and task. */
export function evidenceOnExpand(row: HTMLDetailsElement, id: string, runId: string, taskId: string | undefined,
    read: TraceAccess['readEvidence'], ui: Pick<Controls, 'document' | 'el'>, render: (evidence: Evidence, body: HTMLElement) => void): void {
    const en = ui.document.documentElement.lang === 'en';
    const body = ui.el('div', 'trace-receipt'); body.dataset.receiptId = id; body.lang = ui.document.documentElement.lang; row.append(body);
    let loaded = false;
    row.addEventListener('toggle', async () => {
        if (!row.open || loaded || body.dataset.loaded) return;
        loaded = true;
        body.replaceChildren(ui.el('small','fine-print', en ? 'Loading receipt…' : 'Caricamento ricevuta…'));
        try {
            const evidence = await read(id);
            if (evidence.id !== id || evidence.runId !== runId || (taskId !== undefined && taskId !== evidence.taskId))
                throw new Error(en ? 'Receipt unavailable' : 'Ricevuta non disponibile');
            body.replaceChildren();
            render(evidence, body);
            body.dataset.loaded = 'true';
        } catch (error) {
            body.replaceChildren(ui.el('p','form-error', error instanceof Error ? error.message : String(error)));
            loaded = false;
        }
    });
}

function operationRow(run: Run, operation: RunOperation, access: TraceAccess, ui: Controls): HTMLElement {
    const en = ui.document.documentElement.lang === 'en', row = ui.el('details', 'trace-operation');
    row.dataset.traceKey = operation.id;
    const label = ui.el('summary');
    const heading = ui.el('span', 'trace-operation-heading');
    heading.append(ui.el('span', 'trace-operation-title', operation.label), ui.pill(operation.state, states[operation.state]?.[en ? 1 : 0] ?? operation.state));
    label.append(heading);
    row.append(label, ui.el('small', 'trace-operation-meta', [run.tasks.find(task => task.id === operation.taskId)?.label,
        operation.resource?.path, ui.time(operation.startedAt)].filter(Boolean).join(' · ')));
    if (!operation.evidenceId) {
        row.append(ui.el('p', 'fine-print', en ? 'No execution receipt is available.' : 'Nessuna ricevuta di esecuzione disponibile.'));
        return row;
    }
    evidenceOnExpand(row, operation.evidenceId, run.id, operation.taskId, access.readEvidence, ui, (evidence, body) => {
        const records: ExecutionEvidence[] = Array.isArray(evidence.details?.execution) ? evidence.details.execution : [];
        for (const record of records) {
            if (record?.terminal?.command) body.append(terminalRow(record.terminal, ui, access.targetName?.(record.targetId) ?? record.targetId));
            if (record?.patch?.text && operation.kind === 'write') {
                const patch = record.patch;
                body.append(diffView(ui.document,patch.text,access.askAboutDiff && ((first,last)=>access.askAboutDiff!({evidenceId:evidence.id,path:patch.path,first,last}))));
                if (record.patch.truncated) body.append(ui.el('p', 'fine-print', en ? 'Recorded diff preview is truncated.' : 'Anteprima del diff troncata.'));
            }
        }
        if (!body.childElementCount) {
            body.append(ui.el('small', 'fine-print', en ? 'Recorded evidence' : 'Evidenza registrata'));
            if (evidence.output) body.append(ui.el('pre', 'trace-output', evidence.output));
        }
    });
    if (operation.fileChangesUnavailable) row.append(ui.el('small','fine-print',en ? 'File changes could not be measured for this command.' : 'Il runner non ha potuto rilevare i file cambiati da questo comando.'));
    return row;
}

export function savedTerminalDetails(actions: ChatMessageAction[] | undefined, ui: Controls): HTMLElement | undefined {
    const commands = actions?.filter(action => action.terminal);
    if (!commands?.length) return;
    const panel = ui.el('details', 'turn-trace'); panel.dataset.traceKey = 'execution';
    panel.append(ui.el('summary', '', ui.document.documentElement.lang === 'en' ? 'Terminal' : 'Terminale'));
    for (const action of commands) panel.append(terminalRow(action.terminal!, ui, action.status ?? ''));
    return panel;
}
export function executionDetails(run: Run, access: TraceAccess, ui: Controls, onlyTask?: AgentTask, separateFiles = false): HTMLElement | undefined {
    const en = ui.document.documentElement.lang === 'en';
    const tasks = onlyTask ? [onlyTask] : run.tasks;
    const operations = (run.operations ?? []).filter(op => (!onlyTask || onlyTask.id === op.taskId) && ['command','verify','deploy','write'].includes(op.kind) && !(separateFiles && op.kind === 'write' && op.fileChanges?.length));
    const operationReceipts = new Set(operations.map(operation => operation.evidenceId).filter(Boolean));
    const native = tasks.flatMap(task => (task.actions ?? [])
        .filter(action => action.terminal && !(action.evidenceId && operationReceipts.has(action.evidenceId)))
        .map(action => ({task, action})));
    const patches = new Map<string,string>();
    // A task without an isolated patch can still reference the common candidate.
    for (const worktree of [...tasks.map(task => task.worktree), run.worktree]) {
        if (!separateFiles && worktree?.reviewArtifactId) patches.set(worktree.reviewArtifactId, worktree.candidateCommit?.slice(0,12) ?? '');
    }
    if (!operations.length && !native.length && !patches.size) return;
    const panel = ui.el('details', 'turn-trace'); panel.dataset.traceKey = 'execution';
    panel.append(ui.el('summary', '', (run.spec?.terminal || !patches.size && operations.every(operation => operation.kind !== 'write')) ? (en ? 'Terminal' : 'Terminale') : (en ? 'Terminal and code changes' : 'Terminale e modifiche al codice')));
    for (const [id, commit] of patches) panel.append(ui.button([en ? 'Open candidate diff' : 'Apri diff del candidato', commit].filter(Boolean).join(' · '),
        () => access.openArtifact(id, true), {className:'button small subtle',icon:'code'}));
    for (const operation of operations) panel.append(operationRow(run, operation, access, ui));
    for (const {action, task} of native) panel.append(terminalRow(action.terminal!, ui,
        run.spec?.terminal ? '' : [task.inference?.providerLabel, task.label, action.status].filter(Boolean).join(' · ')));
    return panel;
}
