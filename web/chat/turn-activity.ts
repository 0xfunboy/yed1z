import type { AgentTask, ChatMessageAction, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import { redactSensitiveText, type ProviderSummary, type TerminalReceipt } from '../../src/shared/turn-trace.ts';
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
    actions?: readonly ChatMessageAction[];
    liveStatus?: string;
    taskLabel?: string;
}

// Render first so nested lists, links and multi-paragraph code stay intact.
// A heading introduces the next step rather than getting a number of its own.
function publicSteps(ui: Controls, text: string, list: HTMLElement) {
    let heading: Element | undefined;
    function append(block: Element) {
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
}

const toolNames = new Map<string, [string,string]>([
    ['read_file',['Lettura file','Reading file']], ['list_files',['Esplorazione cartella','Browsing folder']],
    ['find_files',['Ricerca file','Finding files']], ['search_files',['Ricerca nel codice','Searching code']],
    ['write_file',['Scrittura file','Writing file']], ['apply_patch',['Modifica del codice','Editing code']],
    ['fileChange',['Modifica file','Editing files']], ['run_command',['Comando nel terminale','Terminal command']],
    ['web_search',['Ricerca sul web','Web search']], ['open_web_source',['Consultazione fonte web','Reading web source']],
    ['read_turn_evidence',['Verifica dei risultati','Checking results']],
]);

/** Use observed operations when a provider has no public updates. Never repeat
 * arbitrary commands, arguments, private text or tool output as a step. */
function observedSteps(ui: Controls, actions: readonly ChatMessageAction[], list: HTMLElement, en: boolean, live: boolean) {
    for (const action of actions) {
        if (action.kind === 'status') continue;
        const [name, path] = action.title.replace(/^yed1z_/, '').split(' · ', 2);
        const tool = action.kind === 'command' || action.terminal ? 'run_command'
            : name === 'search_web' || name === 'webSearch' ? 'web_search' : name;
        const label = toolNames.get(tool) ?? (action.kind === 'file' ? ['Operazione su file','File operation']
            : action.kind === 'tool' ? ['Uso dello strumento','Tool use'] : undefined);
        if (!label) continue;
        const item = ui.el('li','progress-step');
        item.append(ui.el('span','',label[en ? 1 : 0]));
        if (path && ['list_files','read_file','write_file'].includes(tool))
            item.append(' ', ui.el('code','',redactSensitiveText(path).slice(0,300)));
        const state = action.status === 'completed' ? 'succeeded' : action.status === 'inProgress' ? 'running' : action.status;
        if (state && Object.hasOwn(outcomes, state)) {
            const pending = ['pending','dispatched','running','awaiting_approval'].includes(state);
            item.dataset.state = pending && !live ? 'uncertain' : state;
            item.append(' ', ui.el('small','progress-outcome',outcomes[item.dataset.state][en ? 1 : 0]));
        }
        list.append(item);
    }
}

export function hasPublicProgress(summary?: ProviderSummary): summary is ProviderSummary {
    return (summary?.source === 'codex' || summary?.source === 'openai-responses') && !!summary.text.trim();
}

export function modelActivity(ui: Controls, {summary, actions, liveStatus, taskLabel}: Progress): HTMLElement | undefined {
    const en = ui.document.documentElement.lang === 'en';
    const list = ui.el('ol','trace-summary');
    if (hasPublicProgress(summary)) publicSteps(ui, summary.text, list);
    const fromModel = list.childElementCount > 0;
    if (!fromModel && actions) observedSteps(ui, actions, list, en, !!liveStatus);
    const count = list.childElementCount;
    if (!count && !liveStatus) return;
    const title = en ? 'Steps' : 'Passaggi';
    const row = ui.el('span','model-progress-heading');
    const label = ui.el('span','model-progress-title', taskLabel ? title + ' · ' + taskLabel : title);
    if (count) label.append(' ', ui.el('span','progress-count',String(count)));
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
    panel.dataset.traceKey = fromModel ? 'summary-' : 'processing';
    if (liveStatus) {
        panel.open = true;
        panel.dataset.liveProgress = '';
    }
    const heading = ui.el('summary');
    heading.append(row);
    list.setAttribute('aria-label', fromModel ? (en ? 'Model updates' : 'Aggiornamenti del modello')
        : (en ? 'Observed actions' : 'Azioni osservate'));
    panel.append(heading,list);
    if (fromModel && summary?.truncated) panel.append(ui.el('small','fine-print',en ? 'Recorded excerpt' : 'Estratto registrato'));
    return panel;
}
export function summaryDetails(summary: ProviderSummary | undefined, ui: Controls): HTMLElement | undefined {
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
const outcomes: typeof states = {
    ...states, pending: ['In attesa','Pending'], dispatched: ['Inviato','Sent'],
    succeeded: ['OK','OK'], failed: ['Errore','Error'], denied: ['Accesso negato','Denied'],
    cancelled: ['Interrotto','Cancelled'], canceled: ['Interrotto','Cancelled'],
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
