import type { ChatMessageAction, Evidence } from '../../src/contracts.ts';
import { visibleToolText as displayText, workspaceToolExcerpt, type TerminalReceipt } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';

type Controls = Pick<ViewControls, 'document'|'el'|'button'|'pill'> & {
    copyText?(text: string): Promise<void>;
    targetName?(id: string): string | undefined;
    readEvidence?(id: string): Promise<Evidence>;
};

const outcomes = new Map<string,[string,string]>([
    ['running',['In corso','Running']], ['awaiting_approval',['In attesa di approvazione','Awaiting approval']],
    ['pending',['In attesa','Pending']], ['succeeded',['Completato','Completed']],
    ['failed',['Errore','Failed']], ['denied',['Rifiutato','Denied']], ['cancelled',['Interrotto','Cancelled']],
    ['uncertain',['Esito incerto','Outcome unknown']], ['reconciled',['Verificato','Reconciled']],
]);

const toolNames = new Map<string, [string,string]>([
    ['read_file',['Lettura file','Reading file']], ['list_files',['Esplorazione cartella','Browsing folder']],
    ['find_files',['Ricerca file','Finding files']], ['search_files',['Ricerca nel codice','Searching code']],
    ['write_file',['Scrittura file','Writing file']], ['apply_patch',['Modifica del codice','Editing code']],
    ['fileChange',['Modifica file','Editing files']], ['run_command',['Terminale','Terminal']],
    ['web_search',['Ricerca sul web','Web search']], ['open_web_source',['Consultazione fonte web','Reading web source']],
    ['query_typescript',['Analisi TypeScript','TypeScript inspection']], ['create_directory',['Creazione cartella','Creating folder']],
    ['read_turn_evidence',['Verifica dei risultati','Checking results']],
]);

function field(ui: Controls, row: HTMLElement, label: string, value: string, output: boolean) {
    const text = displayText(value);
    const bar = ui.el('div','trace-field');
    bar.append(ui.el('span','trace-command-label',label));
    if (ui.copyText) {
        const title = (ui.document.documentElement.lang === 'en' ? 'Copy ' : 'Copia ') + label.toLowerCase();
        bar.append(ui.button('',()=>ui.copyText!(text),{icon:'copy',title,
            className:'icon-button trace-copy-' + (output ? 'output' : 'command')}));
    }
    const pre = ui.el('pre',output ? 'trace-output' : 'trace-shell',text);
    pre.dir = 'ltr';
    row.append(bar, pre);
}

function result(ui: Controls, row: HTMLElement, output: string | undefined, truncated: boolean, waiting: boolean) {
    const en = ui.document.documentElement.lang === 'en';
    if (output === undefined && waiting) return;
    if (output) field(ui, row, 'Output', output, true);
    else row.append(ui.el('small','fine-print', output === undefined
        ? (en ? 'Output unavailable' : 'Output non comunicato') : (en ? 'No output' : 'Nessun output')));
    if (truncated) row.append(ui.el('small','fine-print', en ? 'Partial output' : 'Output parziale'));
}

export function terminalRow(receipt: TerminalReceipt, ui: Controls, source: string, waiting = false): HTMLElement {
    const en = ui.document.documentElement.lang === 'en';
    const row = ui.el('div', 'trace-command');
    const metadata = [source, receipt.cwd, typeof receipt.exitCode === 'number' ? 'exit ' + receipt.exitCode : ''].filter(Boolean).join(' · ');
    if (metadata) row.append(ui.el('small', 'trace-command-meta', displayText(metadata)));
    field(ui, row, en ? 'Command' : 'Comando', receipt.command, false);
    result(ui, row, receipt.output, receipt.outputTruncated, waiting);
    return row;
}

function recordedOutput(name: string, proof: Evidence) {
    // Web receipts contain provider and paging metadata as well as the actual
    // results. Display the observed titles, addresses and excerpts as text.
    const raw = proof.output ?? '';
    if (['search_web','web_search','open_web_source'].includes(name) && raw.trimStart().startsWith('{')) {
        try {
            const data = JSON.parse(raw);
            const sources = Array.isArray(data.sources) ? data.sources : [data];
            const lines = [data.error, data.summary, ...sources.flatMap((source: Record<string,unknown>) =>
                [source?.title,source?.url,source?.excerpt])].filter(item=>typeof item === 'string' && item);
            if (lines.length) return workspaceToolExcerpt(name,lines.join('\n'),undefined,32768);
        } catch { return; }
    }
    return workspaceToolExcerpt(name,raw,proof.details?.workspaceObservation,32768);
}

interface Scope { runId?: string; taskId?: string; liveStatus?: string; }
type FetchOutput = () => Promise<void>;
const pending = new WeakMap<HTMLElement, FetchOutput>();
const records = new WeakMap<HTMLElement,string>();

/** Reuse the whole body so an outstanding request still resolves into the
 * visible card. Keep authorization scope, language and action state identical. */
export function preserveStepOutputs(previous: HTMLElement, next: HTMLElement): HTMLElement | undefined {
    const active = previous.ownerDocument.activeElement as HTMLElement | null;
    let focus: HTMLElement | undefined;
    const bodies = new Map<string,HTMLElement>();
    for (const body of previous.querySelectorAll<HTMLElement>('.trace-tool-body')) {
        const key = records.get(body);
        if (key && !pending.has(body)) bodies.set(key,body);
    }
    for (const body of next.querySelectorAll<HTMLElement>('.trace-tool-body')) {
        const key = records.get(body);
        if (!key) continue;
        const old = bodies.get(key);
        if (!old) continue;
        bodies.delete(key);
        if (active && old.contains(active)) focus = active;
        body.replaceWith(old);
    }
    return focus;
}

/** Historical actions may only carry a receipt ID. Resolve it once when the
 * user opens Steps. Never derive an executable shell line from a tool label. */
export function actionPreview(ui: Controls, action: ChatMessageAction, scope: Scope): HTMLElement {
    const en = ui.document.documentElement.lang === 'en';
    const index = en ? 1 : 0;
    const card = ui.el('div','trace-tool');
    const header = ui.el('div','trace-tool-header');
    const name = action.title.replace(/^yed1z_/, '').split(' · ',1)[0];
    const tool = action.terminal || action.kind === 'command' ? 'run_command'
        : name === 'search_web' || name === 'webSearch' ? 'web_search' : name;
    const title = toolNames.get(tool)?.[index] ?? (action.kind === 'file'
        ? (en ? 'File operation' : 'Operazione su file') : (en ? 'Tool' : 'Strumento'));
    const status = action.status === 'completed' ? 'succeeded' : action.status === 'inProgress' || action.status === 'dispatched' ? 'running' : action.status;
    const active = !!status && ['pending','running','awaiting_approval'].includes(status);
    const waiting = active && !!scope.liveStatus;
    const state = active && !waiting ? 'uncertain' : status ?? '';
    header.append(ui.el('strong','',title), ui.pill(state, outcomes.get(state)?.[index] ?? (en ? 'Recorded' : 'Osservato')));
    card.append(header);
    const body = ui.el('div','trace-tool-body');
    card.append(body);
    const render = (terminal?: TerminalReceipt, output?: string, truncated = false, source = '') => {
        body.replaceChildren();
        if (terminal?.command) {
            body.append(terminalRow(terminal,ui,source,waiting));
            return;
        }
        const call = action.invocation ?? action.title;
        if (call) field(ui,body,action.invocation ? (en ? 'Call' : 'Chiamata') : (en ? 'Operation' : 'Operazione'), call, false);
        if (output !== undefined) result(ui,body,output,truncated,waiting);
        else if (action.detail && action.detail !== action.title) {
            field(ui,body,en ? 'Details' : 'Dettagli',action.detail,true);
        } else if (state === 'denied') body.append(ui.el('small','fine-print',en ? 'Not executed' : 'Operazione non eseguita'));
        else if (!waiting && !(action.evidenceId && scope.runId && ui.readEvidence)) result(ui,body,undefined,false,false);
    };
    render(action.terminal, action.output, action.outputTruncated);
    const id = action.evidenceId;
    records.set(body,JSON.stringify([scope.runId,scope.taskId,ui.document.documentElement.lang,waiting,action]));
    if (id && ui.readEvidence && scope.runId && (!action.terminal && action.output === undefined || action.outputTruncated)) {
        const runId = scope.runId, read = ui.readEvidence;
        const fetch = async () => {
            if (body.dataset.loaded) return;
            body.dataset.loaded = 'loading';
            retry.hidden = true;
            const notice = ui.el('small','fine-print',en ? 'Loading output…' : 'Caricamento output…');
            body.append(notice);
            try {
                const proof = await read(id);
                if (proof.id !== id || proof.runId !== runId || (scope.taskId !== undefined && scope.taskId !== proof.taskId)) throw new Error();
                const record = Array.isArray(proof.details?.execution) && proof.details.execution.find(item=>item?.terminal?.command);
                if (record) render(record.terminal,undefined,false,ui.targetName?.(record.targetId) ?? '');
                else {
                    const excerpt = recordedOutput(name,proof);
                    if (excerpt && (!action.output || excerpt.output.length > action.output.length)) {
                        render(undefined,excerpt.output,excerpt.outputTruncated || !!proof.details?.storedOutputTruncated);
                    } else {
                        notice.remove();
                        retry.remove();
                        if (!action.output) result(ui,body,undefined,false,false);
                    }
                }
                body.dataset.loaded = 'true';
            } catch {
                delete body.dataset.loaded;
                notice.remove();
                retry.textContent = en ? 'Receipt unavailable · Retry' : 'Ricevuta non disponibile · Riprova';
                retry.hidden = false;
            }
        };
        const retry = ui.button(en ? 'Load recorded output' : 'Carica output registrato',fetch,{className:'trace-load button small subtle'});
        body.append(retry);
        if (action.output === undefined && !action.terminal) pending.set(body, fetch);
    }
    return card;
}

/** Limit automatic requests in long histories. All other results remain
 * explicitly accessible, including when a request fails. */
export function loadStepOutputs(panel: HTMLDetailsElement) {
    panel.addEventListener('toggle', async () => {
        if (!panel.open) return;
        const bodies = Array.from(panel.querySelectorAll<HTMLElement>('.trace-tool-body')).filter(body=>pending.has(body)).slice(0,8);
        for (const body of bodies) {
            if (!panel.open || !panel.isConnected) break;
            const load = pending.get(body);
            pending.delete(body);
            await load?.();
        }
    });
}
