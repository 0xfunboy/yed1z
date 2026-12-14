import { actionPreview, terminalRow } from './action-preview.ts';
import { actionExplanation, describeAction } from './action-description.ts';
import type { AgentTask, ChatMessageAction, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import { publicActionUpdate, type ProviderSummary } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { diffView } from './diff-view.ts';

type Controls = Pick<ViewControls, 'document' | 'el' | 'button' | 'time' | 'pill'> & Partial<Pick<TraceAccess, 'readEvidence' | 'targetName'>> & { copyText?(text: string): Promise<void> };
export interface TraceAccess {
    askAboutDiff?(selection: import('../../src/shared/diff-lines.ts').DiffSelection): Promise<void>;
    targetName?(id: string): string | undefined;
    readEvidence(id: string): Promise<Evidence>;
    openArtifact(id: string, diff: boolean): Promise<void>;
}
interface Progress {
    runId?: string;
    taskId?: string;
    summary?: ProviderSummary;
    actions?: readonly ChatMessageAction[];
    liveStatus?: string;
    taskLabel?: string;
}

// Render first so nested lists, links and multi-paragraph code stay intact.
// A heading introduces the next step rather than getting a number of its own.
function publicSteps(ui: Controls, text: string, list: HTMLElement) {
    let heading: Element | undefined;
    let hasDescription = false;
    function append(block: Element) {
        if (block.matches('p,li,blockquote') && block.textContent?.trim() && block.textContent !== block.querySelector(':scope > code')?.textContent)
            hasDescription = true;
        const step = ui.el('li','progress-step');
        if (heading && heading !== block) step.append(heading);
        heading = undefined;
        if (block.tagName === 'LI') step.append(...Array.from(block.childNodes));
        else step.append(block);
        list.append(step);
    }
    for (const block of Array.from(renderMarkdown(ui.document, text).children)) {
        if (block.matches('hr') || !block.textContent?.trim()) continue;
        if (block.matches('h2,h3,h4,h5,h6') || (block.matches('p') && block.childNodes.length === 1 && block.firstElementChild?.matches('strong'))) {
            if (heading) append(heading);
            heading = block;
        } else if (block.matches('ol,ul')) {
            for (const item of Array.from(block.children)) append(item);
        } else append(block);
    }
    if (heading) append(heading);
    return hasDescription;
}

export function hasPublicProgress(summary?: ProviderSummary): summary is ProviderSummary {
    return (summary?.source === 'codex' || summary?.source === 'openai-responses') && !!summary.text.trim();
}

/** The coordinator records where each action occurred in the public text.
 * Without that marker, retain recorded order after the updates rather than
 * guessing a relationship from the prose. */
function stepList(ui: Controls, progress: Progress) {
    const list = ui.el('ol','trace-summary');
    const en = ui.document.documentElement.lang === 'en';
    const text = hasPublicProgress(progress.summary) ? progress.summary.text : '';
    let start = 0, actions = 0, previousUpdate: string | undefined;
    for (const [ordinal,action] of (progress.actions ?? []).entries()) {
        if (action.kind === 'status') continue;
        const offset = action.progressOffset;
        const linked = offset !== undefined && Number.isSafeInteger(offset) && offset >= start && offset <= text.length;
        const end = linked ? offset : text.length;
        const explained = end > start && publicSteps(ui, text.slice(start, end), list);
        start = end;
        const info = describeAction(action, !!progress.liveStatus);
        const update = publicActionUpdate(action.publicUpdate);
        // A summary may cover only one call in a batch. Do not assign an
        // unpositioned historical update to an arbitrary action.
        if (!linked || !explained) {
            const note = update && update !== previousUpdate ? update : undefined;
            const step = ui.el('li',note ? 'progress-step progress-update' : 'progress-step progress-explanation');
            step.title = note ? (en ? 'Model update' : 'Aggiornamento del modello')
                : (en ? 'Action described by YED1Z' : 'Descrizione dell’azione di YED1Z');
            step.append(ui.el('p','',note ?? actionExplanation(action, info, en)));
            list.append(step);
        }
        previousUpdate = update;
        const entry = ui.el('li','progress-record');
        entry.append(actionPreview(ui,action,progress,ordinal,info));
        list.append(entry);
        actions++;
    }
    if (start < text.length) publicSteps(ui,text.slice(start),list);
    return {list, updates: list.childElementCount - actions, actions};
}

export function modelActivity(ui: Controls, progress: Progress): HTMLElement | undefined {
    const {summary, liveStatus, taskLabel} = progress;
    const en = ui.document.documentElement.lang === 'en';
    const {list, updates: count, actions} = stepList(ui,progress);
    if (!count && !liveStatus) return;
    const title = en ? 'Steps' : 'Passaggi';
    const row = ui.el('span','model-progress-heading');
    const label = ui.el('span','model-progress-title', taskLabel ? title + ' · ' + taskLabel : title);
    if (count) label.append(' ', ui.el('span','progress-count',String(count)));
    if (actions && count !== actions) {
        const unit = en ? (actions === 1 ? 'action' : 'actions') : (actions === 1 ? 'azione' : 'azioni');
        label.append(ui.el('span','progress-count','· ' + actions + ' ' + unit));
    }
    row.append(label);
    if (liveStatus) {
        const status = ui.el('span','model-progress-state',liveStatus);
        status.setAttribute('role','status');
        row.append(status);
    }
    if (!count) {
        const pending = ui.el('div','model-progress progress-pending');
        pending.dataset.liveProgress = '';
        pending.append(row);
        return pending;
    }
    const panel = ui.el('details', 'turn-trace model-progress');
    panel.dataset.traceKey = hasPublicProgress(summary) ? 'summary-' : 'processing';
    const heading = ui.el('summary');
    heading.append(row);
    list.setAttribute('aria-label',en ? 'Updates and actions' : 'Aggiornamenti e azioni');
    panel.append(heading,list);
    if (actions) panel.classList.add('message-tool-activity');
    if (liveStatus) {
        panel.open = true;
        panel.dataset.liveProgress = '';
    }
    if (hasPublicProgress(summary) && summary.truncated) panel.append(ui.el('small','fine-print',en ? 'Recorded excerpt' : 'Estratto registrato'));
    return panel;
}
export function summaryDetails(summary: ProviderSummary | undefined, ui: Controls): HTMLElement | undefined {
    return modelActivity(ui, {summary});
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

export function executionDetails(run: Run, access: TraceAccess, ui: Controls, onlyTask?: AgentTask, separateFiles = false, shown?: readonly ChatMessageAction[]): HTMLElement | undefined {
    const en = ui.document.documentElement.lang === 'en';
    const tasks = onlyTask ? [onlyTask] : run.tasks;
    const displayed = new Set(shown?.map(action=>action.evidenceId).filter(Boolean));
    const ids = new Set(shown?.map(action=>action.id).filter(Boolean));
    const operations = (run.operations ?? []).filter(op =>
        (op.fileChangesUnavailable || !ids.has(op.id) && !(op.evidenceId && displayed.has(op.evidenceId))) &&
        (!onlyTask || onlyTask.id === op.taskId) && ['command','verify','deploy','write'].includes(op.kind) && !(separateFiles && op.kind === 'write' && op.fileChanges?.length));
    const operationReceipts = new Set(operations.map(operation => operation.evidenceId).filter(Boolean));
    const native = shown ? [] : tasks.flatMap(task => (task.actions ?? [])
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
