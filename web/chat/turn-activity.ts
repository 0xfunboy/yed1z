import { transferSample } from './work-status.ts';
import { taskEvent, taskEvents } from './task-step.ts';
import { stepReference } from './activity-filter.ts';
import type { Attempt } from './attempts.ts';
import type { StepMedia } from './media.ts';
import { actionPreview, terminalRow } from './action-preview.ts';
import { actionExplanation, describeAction } from './action-description.ts';
import type { AgentTask, ChatMessageAction, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import { isPublicSummary, publicActionUpdate, type ProviderSummary } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { diffView } from './diff-view.ts';

type Controls = Pick<ViewControls, 'document' | 'el' | 'button' | 'time' | 'pill'> & Partial<Pick<TraceAccess, 'readEvidence' | 'targetName' | 'links'>> & { copyText?(text: string): Promise<void> };
export interface TraceAccess {
    links?: import('./file-links.ts').ChatLinks;
    previewFile?(operation: RunOperation, proof: Evidence, path: string): HTMLElement;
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
    authorized?: readonly RunOperation[];
    timeline?: AgentTask['timeline'];
    finished?: boolean;
    attempts?: ReadonlyMap<number, Attempt>;
    media?: ReadonlyMap<string,StepMedia>;
    liveStatus?: string;
    showLastAction?: boolean;
    taskLabel?: string;
}

export const hasPublicProgress = isPublicSummary;

function blocks(ui: Controls, text: string) {
    return Array.from(renderMarkdown(ui.document, text, undefined, ui.links).children)
        .filter(block => !block.matches('hr') && block.textContent?.trim());
}

// Outside a tool round a single update can itself contain a list of steps.
// Keep headings with the following paragraph and nested markup intact.
function standalone(ui: Controls, text: string, append: (elements: Node[]) => void) {
    let heading: Element | undefined;
    function put(block: Element) {
        const content = block.tagName === 'LI' ? Array.from(block.childNodes) : [block];
        append(heading ? [heading,...content] : content);
        heading = undefined;
    }
    for (const block of blocks(ui,text)) {
        if (block.matches('h2,h3,h4,h5,h6') || (block.matches('p') && block.childNodes.length === 1 && block.firstElementChild?.matches('strong'))) {
            if (heading) append([heading]);
            heading = block;
        } else if (block.matches('ol,ul')) {
            for (const item of Array.from(block.children)) put(item);
        } else put(block);
    }
    if (heading) append([heading]);
}

/** One numbered item per call, independent of how a model splits its public
 * commentary into paragraphs. Only a recorded boundary can link prose to a
 * particular tool. Unpositioned legacy calls retain their own explanation. */
function stepList(ui: Controls, progress: Progress) {
    const list = ui.el('ol','trace-summary');
    const en = ui.document.documentElement.lang === 'en';
    const text = hasPublicProgress(progress.summary) ? progress.summary.text : '';
    const calls = (progress.actions ?? []).map((action,ordinal)=>({action,ordinal})).filter(({action})=>action.kind !== 'status');
    const live = !!progress.liveStatus;
    const groups = new Map<number, HTMLLIElement>();
    const approvedIds = new Set(progress.authorized?.map(op=>op.id));
    const approvedReceipts = new Set(progress.authorized?.map(op=>op.evidenceId));
    const newGroup = () => {
        const group = ui.el('li','progress-item');
        group.value = list.childElementCount + 1;
        group.dataset.step = String(group.value);
        list.append(group);
        return group;
    };
    const item = (source:'public'|'update'|'explanation', content:Node[]) => {
        const group = newGroup();
        const step = ui.el('div','progress-step progress-' + source);
        step.title = source === 'explanation' ? (en ? 'Action described by YED1Z' : 'Descrizione dell’azione di YED1Z')
            : (en ? 'Model update' : 'Aggiornamento del modello');
        step.setAttribute('role','group');
        step.setAttribute('aria-label',step.title);
        step.append(...content);
        group.append(step);
        return group;
    };
    let start = 0, lastPosition = -1, previousUpdate: string | undefined;
    const valid = (end?:number):end is number => end !== undefined && Number.isSafeInteger(end) &&
        end >= start && end <= text.length && !(end > 0 && /[\ud800-\udbff]/u.test(text[end-1]!));
    for (const {action,ordinal} of calls) {
        if (valid(action.progressOffset)) {
            start = action.progressOffset;
            lastPosition = ordinal;
        }
    }
    start = 0;
    const remaining = () => {
        if (start < text.length) standalone(ui,text.slice(start),content=>item('public',content));
        start = text.length;
    };
    const attached = new Set<string>();
    const events = taskEvents(progress.timeline);
    const recovery = new Map<string, HTMLLIElement>();
    let cursor = 0;
    function insertEvents(before: number) {
        while (cursor < events.length && events[cursor]!.afterActions <= before) {
            const event = events[cursor++]!;
            const group = newGroup();
            taskEvent(ui,group,event,progress.taskId,live);
            if (event.kind === 'recover') recovery.set(event.id,group);
        }
    }
    for (const {action,ordinal} of calls) {
        insertEvents(ordinal);
        if (ordinal > lastPosition) remaining();
        const offset = action.progressOffset;
        const end = valid(offset) ? offset : start;
        const linked = end > start ? blocks(ui,text.slice(start,end)) : [];
        start = end;
        const info = describeAction(action, live);
        const update = publicActionUpdate(action.publicUpdate);
        // Compare only within this action. A Markdown paragraph may contain
        // multiple soft lines that are also sent as separate public updates.
        const notes: string[] = [];
        if (update && update !== previousUpdate) {
            const lines = new Set(linked.flatMap(el => (el.textContent ?? '').split('\n').map(line=>line.trim())));
            for (const line of update.split('\n')) {
                if (!lines.has(line)) notes.push(line);
                lines.add(line);
            }
        }
        previousUpdate = update;
        const explained = linked.some(block => block.matches('p,ol,ul,blockquote') &&
            block.textContent !== block.querySelector(':scope > code')?.textContent);
        const content = [...linked];
        for (const note of notes) content.push(ui.el('p','',note));
        if (!notes.length && !explained) content.push(ui.el('p','',actionExplanation(action, info, en)));
        const group = item(linked.length ? 'public' : notes.length ? 'update' : 'explanation', content);
        const approved = !!(action.id && approvedIds.has(action.id) || action.evidenceId && approvedReceipts.has(action.evidenceId));
        const waitingForSlot=info.waiting && info.tool==='download_file' && action.output?.endsWith(' · in attesa di uno spazio libero');
        if (info.waiting) {
            group.dataset.phase = waitingForSlot ? 'pending' : info.state;
            const sample=transferSample(action,en);
            if (sample) group.querySelector('.progress-step')?.append(ui.el('small','transfer-sample',sample));
            if (!waitingForSlot && (info.state === 'running' || info.state === 'dispatched')) group.dataset.executing = '';
        }
        if (progress.attempts?.size) groups.set(ordinal,group);
        const entry = ui.el('div','progress-record');
        const result = info.tool === 'generate_asset' && action.id && !attached.has(action.id)
            ? progress.media?.get(action.id) : undefined;
        if (result && action.id) attached.add(action.id);
        const attempt = progress.attempts?.get(ordinal);
        const display = waitingForSlot ? 'pending' : attempt?.recoveredBy !== undefined ? 'recovered'
            : live && attempt?.retrying ? 'retrying'
            : (attempt || info.state === 'failed') && (progress.finished || attempt?.final) ? 'final'
            : attempt ? 'failed' : info.state;
        entry.append(actionPreview(ui,action,progress,ordinal,info,result,display,approved));
        group.append(entry);
    }
    insertEvents(Infinity);
    remaining();
    if (list.childElementCount > 999) list.dataset.long = '';
    for (const [ordinal,attempt] of progress.attempts ?? []) {
        const group = groups.get(ordinal);
        if (!group) continue;
        const recovered = attempt.recoveredBy !== undefined;
        group.dataset.attempt = recovered ? 'recovered' : live && attempt.retrying ? 'retrying' : 'failed';
        const index = attempt.recoveredBy ?? (live ? attempt.retryingAt : undefined) ?? attempt.fileUpdatedBy;
        const target = index !== undefined ? groups.get(index) : live && attempt.retryEvent && recovery.get(attempt.retryEvent);
        if (target) group.append(stepReference(ui,target,recovered,attempt.retrying));
    }
    return {list, actions:calls.length};
}

export function modelActivity(ui: Controls, progress: Progress): HTMLElement | undefined {
    const {summary, liveStatus, taskLabel} = progress;
    const en = ui.document.documentElement.lang === 'en';
    const {list, actions} = stepList(ui,progress);
    const count = list.childElementCount;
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
        const status = ui.el('span','model-progress-state');
        const caption = ui.el('span','model-progress-label',liveStatus);
        status.append(caption);
        // The latest recorded step may already be finished while an earlier
        // one is still running. Use the same order as the jump control.
        const running = list.querySelectorAll<HTMLLIElement>(':scope > [data-executing]');
        const waiting = list.querySelectorAll<HTMLLIElement>(':scope > [data-phase]:not([data-executing])');
        const current = running[0] ?? waiting[0];
        if (current) {
            const counts = [];
            if (running.length) counts.push(running.length + (en ? ' running' : ' in corso'));
            if (waiting.length) counts.push(waiting.length + (en ? ' waiting' : ' in attesa'));
            caption.textContent = counts.join(' · ');
            if (!running.length) {
                status.dataset.waiting = '';
                if (current.dataset.phase === 'awaiting_approval') caption.textContent = en ? 'Awaiting approval' : 'Da approvare';
                else if (current.dataset.phase === 'retrying') caption.textContent = en ? 'Retrying' : 'Nuovo tentativo';
            }
            const name = current.querySelector('.trace-tool-title')?.textContent;
            status.append(' ',ui.el('strong','model-progress-current','#' + current.value + (name ? ' · ' + name : '')));
        } else if (progress.showLastAction) {
            // A short call can start and finish between two snapshots. Keep
            // its recorded outcome readable without prolonging execution.
            const last = list.lastElementChild;
            const header = last?.querySelector('.progress-record .trace-tool-header');
            const name = header?.querySelector('.trace-tool-title')?.textContent;
            const outcome = header?.querySelector('.pill')?.textContent;
            if (last && name && outcome) status.append(' ',ui.el('span','model-progress-last',
                (en ? 'Last step #' : 'Ultimo passaggio #') + last.getAttribute('data-step') + ' · ' + name + ' · ' + outcome));
        }
        // Never replace an active tool or an approval prompt with model telemetry.
        if (!current || (waiting.length===1 && current.dataset.phase==='waiting' && current.querySelector('.trace-event'))) {
            status.dataset.inference=caption.textContent!;
            const reading=ui.el('span','model-progress-reading');
            reading.hidden=true;
            reading.setAttribute('aria-live','off');
            caption.after(' ',reading);
        }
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
    if (progress.media?.size) panel.addEventListener('toggle',()=>{
        if (!panel.open) for (const video of panel.querySelectorAll('video')) if (!video.paused) video.pause();
    });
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
    const expired = operation.state === 'denied' && operation.approvalExpired;
    heading.append(ui.el('span', 'trace-operation-title', operation.label), expired ?
        ui.pill('expired',en ? 'Approval expired' : 'Approvazione scaduta') : ui.pill(operation.state, states[operation.state]?.[en ? 1 : 0] ?? operation.state));
    label.append(heading);
    row.append(label, ui.el('small', 'trace-operation-meta', [run.tasks.find(task => task.id === operation.taskId)?.label,
        operation.resource?.path, operation.fullAccessApproved && 'Full Access', ui.time(operation.startedAt)].filter(Boolean).join(' · ')));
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
