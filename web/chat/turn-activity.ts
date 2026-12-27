import { operationMatcher, type OperationSummary } from './operation-summary.ts';
import { transferSample } from './work-status.ts';
import { eventExplanation, taskEvent, taskEvents } from './task-step.ts';
import { stepReference } from './activity-filter.ts';
import type { Attempt } from './attempts.ts';
import type { StepMedia } from './media.ts';
import { actionPreview, fileChangesWarning, terminalRow, toolNames } from './action-preview.ts';
import { actionExplanation, describeAction } from './action-description.ts';
import type { AgentTask, ChatMessage, ChatMessageAction, Evidence, Run, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import { isPublicSummary, publicActionUpdate, type ProviderSummary } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { diffView } from './diff-view.ts';

type Controls = Pick<ViewControls, 'document' | 'el' | 'button' | 'time' | 'pill'> & Partial<Pick<TraceAccess, 'readEvidence' | 'targetName' | 'links' | 'askAboutDiff'>> & { copyText?(text: string): Promise<void> };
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
    executionRun?: Run;
    timeline?: AgentTask['timeline'];
    finished?: boolean;
    attempts?: ReadonlyMap<number, Attempt>;
    media?: ReadonlyMap<string,StepMedia>;
    liveStatus?: string;
    messageStatus?: ChatMessage['status'];
    observation?: OperationSummary['state'];
    taskLabel?: string;
}

// A closed turn can still have outstanding work. Do not equate the end of
// the reply with verified delivery or a successful command.
function outcome(progress:Progress,en:boolean) {
    const {executionRun:run,taskId,messageStatus,observation}=progress;
    const task=run?.tasks.find(t=>t.id===taskId);
    if (observation==='uncertain') return en?'Outcome uncertain':'Esito incerto';
    if (run?.status==='interrupted') return en?'Turn interrupted':'Turno interrotto';
    if (run?.status==='cancelled' || messageStatus==='cancelled' || task?.status==='cancelled')
        return en?'Cancelled':'Annullato';
    if (run?.status==='paused' || task?.control==='paused') return en?'Paused':'In pausa';
    if (run?.status==='awaiting_release') return en?'Awaiting release':'In attesa del rilascio';
    if (run?.status==='blocked' || task?.status==='blocked' || run?.delivery?.status==='blocked')
        return en?'Action required':'Intervento richiesto';
    if (run?.delivery?.status==='partial') return en?'Partial delivery':'Consegna parziale';
    if (run?.status==='failed' || task?.status==='failed' || messageStatus==='error') return en?'Incomplete reply':'Risposta incompleta';
    if (observation==='warning') return en?'Ended with warnings':'Concluso con avvisi';
    if (run?.status==='queued' || task?.status==='queued') return en?'Queued':'In coda';
    if (messageStatus==='complete' || task?.status==='succeeded' || run?.status==='succeeded') return en?'Completed':'Completato';
    return en?'Recorded steps':'Passaggi registrati';
}

export const hasPublicProgress = isPublicSummary;

function blocks(ui: Controls, text: string) {
    const result: Element[] = [];
    for (const block of renderMarkdown(ui.document, text, undefined, ui.links).children) {
        if (block.matches('hr') || !block.textContent?.trim()) continue;
        // Providers may send successive titles as paragraphs or as bold
        // lines in one paragraph. Work on safe Markdown nodes, never on raw
        // model output. Leave inline emphasis, code and nested markup alone.
        if (block.matches('p')) {
            while (block.firstElementChild?.matches('strong') && block.firstChild === block.firstElementChild) {
                const title = block.firstElementChild;
                const next = title.nextSibling;
                if (next && next.nodeName !== 'BR' && !(next.nodeType === 3 && /^\s*\n/u.test(next.textContent!))) break;
                if (!briefTitle(title)) break;
                title.remove();
                result.push(title);
                if (next?.nodeName === 'BR') next.remove();
                else if (next) {
                    next.textContent = next.textContent!.trimStart();
                    if (!next.textContent) next.remove();
                }
            }
        }
        if (block.textContent?.trim()) result.push(block);
    }
    return result;
}

// Never demote a complete sentence or a paragraph just because it is bold.
function briefTitle(block: Element) {
    const text = block.textContent!.trim();
    return text.length > 0 && text.length <= 160 && !text.includes('\n') && !/[.!?…。！？][”’»"')\]]*$/u.test(text);
}

function isHeading(block?: Element) {
    return block?.matches('strong,h2,h3,h4,h5,h6') && briefTitle(block);
}

function headingDetails(ui: Controls, titles: Element[], key: string) {
    const en = ui.document.documentElement.lang === 'en';
    const details = ui.el('details','progress-headings');
    details.dataset.traceKey = key;
    const label = en ? 'Model headings' : 'Titoli del modello';
    details.append(ui.el('summary','',label + ' · ' + titles.length));
    const body = ui.el('div');
    for (const title of titles) {
        if (body.hasChildNodes()) body.append(' · ');
        body.append(...Array.from(title.childNodes));
    }
    details.append(body);
    return details;
}

// Outside a tool round a single update can itself contain a list of steps.
// Keep headings with the following paragraph and nested markup intact.
function standalone(ui: Controls, text: string, key: string, append: (elements: Node[]) => void) {
    let headings: Element[] = [];
    let section = 0;
    function flush(content: Node[]) {
        if (headings.length === 1 && (!content.length || !headings[0]!.matches('strong'))) content.unshift(headings[0]!);
        else if (headings.length) content.push(headingDetails(ui,headings,key + section++));
        append(content);
        headings = [];
    }
    function put(block: Element) {
        if (!block.textContent?.trim()) return;
        const content:Node[] = block.tagName === 'LI' ? Array.from(block.childNodes) : [block];
        if (!headings.length && block.matches('pre,.message-table-scroll')) {
            const en = ui.document.documentElement.lang === 'en';
            const intro = block.matches('pre')
                ? (en ? 'The model shared this excerpt.' : 'Il modello ha condiviso questo estratto.')
                : (en ? 'The model provided this table.' : 'Il modello ha fornito questa tabella.');
            content.unshift(ui.el('p','',intro));
        }
        flush(content);
    }
    for (const block of blocks(ui,text)) {
        if (isHeading(block)) {
            headings.push(block);
        } else if (block.matches('ol,ul')) {
            for (const item of Array.from(block.children)) put(item);
        } else put(block);
    }
    if (headings.length) flush([]);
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
    // Match receipts only within this task. Parallel commands may have exactly
    // the same label, arguments and timestamps. Keep original action ordinals
    // intact for timeline events, retries and public progress offsets.
    const run = progress.executionRun;
    const operations = run?.operations?.filter(op => progress.taskId !== undefined
        ? op.taskId === progress.taskId
        : run.mode !== 'mission' || !run.tasks.some(task => task.id === op.taskId)) ?? [];
    const match = operationMatcher(operations);
    const linkedOperations = new Set<RunOperation>();
    const item = (source:'public'|'update'|'explanation', content:Node[]) => {
        const group = ui.el('li','progress-item');
        group.value = list.childElementCount + 1;
        group.dataset.step = String(group.value);
        list.append(group);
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
    const headingKey = (offset: number) => JSON.stringify(['headings',progress.runId,progress.taskId,offset]) + '-';
    const remaining = () => {
        if (start < text.length) standalone(ui,text.slice(start),headingKey(start),content=>item('public',content));
        start = text.length;
    };
    const attached = new Set<string>();
    const events = taskEvents(progress.timeline);
    const recovery = new Map<string, HTMLLIElement>();
    let cursor = 0;
    function insertEvents(before: number) {
        while (cursor < events.length && events[cursor]!.afterActions <= before) {
            const event = events[cursor++]!;
            const group = item('explanation',[ui.el('p','',eventExplanation(event,en,live))]);
            taskEvent(ui,group,event,progress.taskId,live);
            if (event.kind === 'recover') recovery.set(event.id,group);
        }
    }
    for (const {action,ordinal} of calls) {
        const operation = match(action);
        if (operation) linkedOperations.add(operation);
        insertEvents(ordinal);
        if (ordinal > lastPosition) remaining();
        const offset = action.progressOffset;
        const end = valid(offset) ? offset : start;
        const linked = end > start ? blocks(ui,text.slice(start,end)) : [];
        const from = start;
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
        // Preserve real section headings between paragraphs. Only a run of
        // titles, or a detached bold line, belongs in the short disclosure.
        const headings: Element[] = [], content: Element[] = [];
        for (const [index,block] of linked.entries()) {
            if (isHeading(block) && (block.matches('strong') || isHeading(linked[index-1]) || isHeading(linked[index+1])))
                headings.push(block);
            else content.push(block);
        }
        const explained = content.some(block => block.matches('p,ol,ul,blockquote') &&
            block.textContent !== block.querySelector(':scope > code')?.textContent);
        const source = content.length ? 'public' : notes.length ? 'update' : 'explanation';
        for (const note of notes) content.push(ui.el('p','',note));
        if (!notes.length && !explained) content.push(ui.el('p','',actionExplanation(action, info, en)));
        if (headings.length) content.push(headingDetails(ui,headings,headingKey(from) + '0'));
        const group = item(source, content);
        const waitingForSlot=info.waiting && info.tool==='download_file' && action.output?.endsWith(' · in attesa di uno spazio libero');
        if (info.waiting) {
            group.dataset.phase = waitingForSlot ? 'pending' : info.state;
            const sample=transferSample(action,en);
            if (sample) group.querySelector('.progress-step')?.append(ui.el('small','transfer-sample',sample));
            if (!waitingForSlot && (info.state === 'running' || info.state === 'dispatched'))
                group.dataset.executing = toolNames.get(info.tool)?.[en ? 1 : 0] ?? '';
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
        entry.append(actionPreview(ui,action,progress,ordinal,info,result,display,operation));
        group.append(entry);
    }
    insertEvents(Infinity);
    remaining();
    // An older turn or a standalone verification can have a receipt but no
    // recorded action. Give it its own step without guessing a text boundary.
    let additional = 0;
    if (run && ui.readEvidence) for (const op of operations) {
        if (linkedOperations.has(op) || !isExecution(op) || (op.kind === 'write' && op.fileChanges?.length)) continue;
        const description = en ? 'The runner recorded the operation “' + op.label + '”.'
            : 'Il runner ha registrato l’operazione «' + op.label + '».';
        const group = item('explanation',[ui.el('p','',description)]);
        if (live && ['dispatched','running','awaiting_approval'].includes(op.state)) {
            group.dataset.phase = op.state;
            if (op.state !== 'awaiting_approval') group.dataset.executing = '';
        }
        const entry = ui.el('div','progress-record');
        entry.append(operationRow(run, op, {readEvidence:ui.readEvidence, targetName:ui.targetName, askAboutDiff:ui.askAboutDiff}, ui));
        group.append(entry);
        additional++;
    }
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
    return {list, actions:calls.length + additional};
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
        // A running action has its own status on the numbered row. When the
        // list is collapsed, a single dot keeps the live signal visible.
        const running = list.querySelectorAll<HTMLElement>(':scope > [data-executing]');
        if (running.length) {
            status.dataset.activeStep = '';
            const title = running[0]!.dataset.executing || running[0]!.querySelector('.trace-event .trace-tool-title')?.textContent;
            const phase = running.length > 1 ? (en ? 'Running tools in parallel' : 'Esecuzione in parallelo')
                : title ? (en ? 'In progress · ' : 'In corso · ') + title : liveStatus;
            status.setAttribute('aria-label',phase);
        } else {
            const waiting = list.querySelectorAll<HTMLLIElement>(':scope > [data-phase]');
            const current = waiting[0];
            const caption = ui.el('span','model-progress-label',liveStatus);
            status.append(caption);
            if (current) {
                status.dataset.waiting = '';
                caption.textContent = current.dataset.phase === 'awaiting_approval' ? (en ? 'Awaiting approval' : 'Da approvare')
                    : current.dataset.phase === 'retrying' ? (en ? 'Retrying' : 'Nuovo tentativo')
                    : current.dataset.phase === 'waiting' && current.querySelector('.trace-event') ? (en ? 'Waiting for model' : 'In attesa del modello')
                    : current.dataset.phase === 'pending' ? (en ? 'Action queued' : 'Azione in coda')
                    : (en ? 'Waiting' : 'In attesa');
            }
            // Never replace an active tool or an approval prompt with model telemetry.
            if (!current || (waiting.length===1 && current.dataset.phase==='waiting' && current.querySelector('.trace-event'))) {
                status.dataset.inference=caption.textContent!;
                const reading=ui.el('span','model-progress-reading');
                reading.hidden=true;
                reading.setAttribute('aria-live','off');
                caption.after(' ',reading);
            }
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
    } else panel.dataset.outcome=outcome(progress,en);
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

function isExecution(op: RunOperation) {
    return ['command','verify','deploy','write'].includes(op.kind);
}

function operationRow(run: Run, operation: RunOperation, access: Pick<TraceAccess,'readEvidence'|'targetName'|'askAboutDiff'>, ui: Controls): HTMLElement {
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
    if (operation.fileChangesUnavailable) row.append(fileChangesWarning(ui));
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
    return row;
}

export function executionDetails(run: Run, access: TraceAccess, ui: Controls, onlyTask?: AgentTask): HTMLElement | undefined {
    const en = ui.document.documentElement.lang === 'en';
    const tasks = onlyTask ? [onlyTask] : run.tasks;
    const operations = (run.operations ?? []).filter(op => (!onlyTask || onlyTask.id === op.taskId) && isExecution(op));
    const operationReceipts = new Set(operations.map(operation => operation.evidenceId).filter(Boolean));
    const native = tasks.flatMap(task => (task.actions ?? [])
        .filter(action => action.terminal && !(action.evidenceId && operationReceipts.has(action.evidenceId)))
        .map(action => ({task, action})));
    const patches = new Map<string,string>();
    // A task without an isolated patch can still reference the common candidate.
    for (const worktree of [...tasks.map(task => task.worktree), run.worktree]) {
        if (worktree?.reviewArtifactId) patches.set(worktree.reviewArtifactId, worktree.candidateCommit?.slice(0,12) ?? '');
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
