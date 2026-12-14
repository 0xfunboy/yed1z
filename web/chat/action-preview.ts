import type { ChatMessageAction, Evidence } from '../../src/contracts.ts';
import { historicalWorkspaceInvocation, visibleToolText as displayText, workspaceToolExcerpt, type TerminalReceipt } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { describeAction } from './action-description.ts';
import { actionOutcome } from './action-outcome.ts';

type Controls = Pick<ViewControls, 'document'|'el'|'button'|'pill'> & {
    copyText?(text: string): Promise<void>;
    targetName?(id: string): string | undefined;
    readEvidence?(id: string): Promise<Evidence>;
};

const outcomes = new Map<string,[string,string]>([
    ['dispatched',['Inviato','Dispatched']], ['running',['In corso','Running']], ['awaiting_approval',['In attesa di approvazione','Awaiting approval']],
    ['pending',['In attesa','Pending']], ['succeeded',['Completato','Completed']],
    ['failed',['Errore','Failed']], ['denied',['Rifiutato','Denied']], ['cancelled',['Interrotto','Cancelled']],
    ['uncertain',['Esito incerto','Outcome unknown']], ['reconciled',['Verificato','Reconciled']],
]);

const toolNames = new Map<string, [string,string]>([
    ['system_info',['Sistema','System']], ['disk_usage',['Spazio su disco','Disk usage']],
    ['process_list',['Processi','Processes']], ['network_status',['Interfacce di rete','Network interfaces']],
    ['container_status',['Container','Containers']], ['service_status',['Stato servizio','Service status']],
    ['service_logs',['Eventi servizio','Service events']], ['rpc_health',['Stato RPC','RPC status']],
    ['infra_read_file',['File del server','Server file']], ['service_restart',['Riavvio servizio','Service restart']],
    ['read_file',['Lettura file','Reading file']], ['list_files',['Esplorazione cartella','Browsing folder']],
    ['find_files',['Ricerca file','Finding files']], ['search_files',['Ricerca nel codice','Searching code']],
    ['write_file',['Scrittura file','Writing file']], ['apply_patch',['Modifica del codice','Editing code']],
    ['fileChange',['Modifica file','Editing files']], ['run_command',['Terminale','Terminal']],
    ['web_search',['Ricerca sul web','Web search']], ['open_web_source',['Consultazione fonte web','Reading web source']],
    ['query_typescript',['Analisi TypeScript','TypeScript inspection']], ['create_directory',['Creazione cartella','Creating folder']],
    ['read_turn_evidence',['Verifica dei risultati','Checking results']],
    ['delegate_task',['Delega','Delegation']], ['inspect_task',['Stato attività','Task status']],
    ['send_task_message',['Invio messaggio','Sending message']], ['read_task_messages',['Messaggi della squadra','Team messages']],
    ['cancel_task',['Annullamento attività','Task cancellation']], ['imageView',['Anteprima immagine','Image preview']],
]);

function outcomeBox(ui: Controls, value: string, command = false) {
    const en = ui.document.documentElement.lang === 'en';
    const box = ui.el('div','trace-result');
    const label = command ? (en ? 'Execution' : 'Esecuzione') : (en ? 'Result' : 'Risultato');
    box.append(ui.el('span','trace-result-label',label),
        ui.el('span',command ? 'progress-outcome trace-command-meta' : 'progress-outcome',displayText(value)));
    return box;
}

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
    const interrupted = receipt.interruption==='timeout' ? (en ? 'Timed out' : 'Tempo scaduto')
        : receipt.interruption==='cancelled' ? (en ? 'Cancelled' : 'Annullato') : '';
    const metadata = [source,receipt.cwd,interrupted,
        receipt.nativeStopConfirmed && (en ? 'Process stopped' : 'Processo terminato'),
        typeof receipt.exitCode === 'number' ? 'exit ' + receipt.exitCode : ''].filter(Boolean).join(' · ');
    if (metadata) row.append(outcomeBox(ui,metadata,true));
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
interface Disclosure {
    key: string;
    signature: string;
    mount(): void;
}
const disclosures = new WeakMap<HTMLDetailsElement,Disclosure>();

/** Preserve independent disclosures across streamed snapshots. Only move a
 * mounted card (including any pending receipt request) if its data is identical.
 * For status transitions, mount the new card and leave the old request behind. */
export function preserveStepOutputs(previous: HTMLElement, next: HTMLElement): HTMLElement | undefined {
    const active = previous.ownerDocument.activeElement as HTMLElement | null;
    let focus: HTMLElement | undefined;
    const cards = new Map<string,HTMLDetailsElement>();
    for (const card of previous.querySelectorAll<HTMLDetailsElement>('details.trace-tool')) {
        const record = disclosures.get(card);
        if (record) cards.set(record.key,card);
    }
    for (const card of next.querySelectorAll<HTMLDetailsElement>('details.trace-tool')) {
        const record = disclosures.get(card);
        if (!record) continue;
        const old = cards.get(record.key);
        if (!old) continue;
        cards.delete(record.key);
        const focused = active && old.contains(active);
        if (disclosures.get(old)?.signature === record.signature) {
            if (focused) focus = active;
            card.replaceWith(old);
        } else {
            if (old.open) {
                card.open = true;
                record.mount();
            }
            if (focused) {
                const control = ['trace-copy-command','trace-copy-output','trace-load'].find(name=>active.classList.contains(name));
                focus = (control && card.querySelector<HTMLElement>('.' + control)) || card.querySelector('summary')!;
            }
        }
    }
    return focus;
}

/** Never synthesize a shell command from a tool name. On older turns the
 * actual command may only be available in the selected execution receipt. */
export function actionPreview(ui: Controls, action: ChatMessageAction, scope: Scope, ordinal: number,
    info = describeAction(action, !!scope.liveStatus)): HTMLDetailsElement {
    const en = ui.document.documentElement.lang === 'en';
    const index = en ? 1 : 0;
    const card = ui.el('details','trace-tool');
    const header = ui.el('summary','trace-tool-header');
    const { name, listing, tool, waiting, state, prior } = info;
    const title = toolNames.get(tool)?.[index] ?? (action.kind === 'file'
        ? (en ? 'File operation' : 'Operazione su file') : (en ? 'Tool' : 'Strumento'));
    const preview = ui.el('code','trace-tool-preview');
    preview.dir = 'ltr';
    const caption = ui.el('strong','trace-tool-title',title);
    const proposed = en ? 'Proposed command' : 'Comando proposto';
    const setPreview = (value: string, proposal = false) => {
        caption.textContent = proposal ? proposed : title;
        preview.title = preview.textContent = displayText(value);
    };
    setPreview(listing || action.terminal?.command || action.proposedCommand?.command || prior || action.title,
        !action.terminal && !!action.proposedCommand);
    header.append(caption,preview,ui.pill(state, outcomes.get(state)?.[index] ?? (en ? 'Recorded' : 'Osservato')));
    card.append(header);
    const mount = () => {
        if (card.childElementCount > 1) return;
        const body = ui.el('div','trace-tool-body');
        card.append(body);
        const outcome = actionOutcome(action,!!scope.liveStatus,en,info);
        const render = (terminal?: TerminalReceipt, output?: string, truncated = false, proof?: Evidence, source = '') => {
            body.replaceChildren();
            // Terminal receipts already include the exit status and interruption in their metadata.
            if (!listing && terminal?.command) {
                setPreview(terminal.command);
                body.append(terminalRow(terminal,ui,source,waiting));
                return;
            }
            if (outcome) body.append(outcomeBox(ui,outcome));
            if (listing && terminal) {
                if (terminal.cwd) body.append(ui.el('small','trace-command-meta',displayText(terminal.cwd)));
                field(ui,body,en ? 'Call' : 'Chiamata',listing,false);
                result(ui,body,terminal.output,terminal.outputTruncated,waiting);
                return;
            }
            if (action.proposedCommand) {
                const {command,cwd} = action.proposedCommand;
                if (cwd) body.append(ui.el('small','trace-command-meta',displayText(cwd)));
                field(ui,body,proposed,command,false);
            } else {
                const call = action.invocation || (proof ? historicalWorkspaceInvocation(action.title,proof) : prior);
                const label = action.invocation ? (en ? 'Call' : 'Chiamata')
                    : call ? (en ? 'Partial call' : 'Chiamata parziale') : (en ? 'Recorded label' : 'Descrizione registrata');
                setPreview(call || action.title);
                field(ui,body,label,call || action.title,false);
            }
            if (output !== undefined) result(ui,body,output,truncated,waiting);
            else if (action.detail && action.detail !== action.title) {
                field(ui,body,en ? 'Details' : 'Dettagli',action.detail,true);
            } else if (state !== 'denied' && (proof || !(action.evidenceId && scope.runId && ui.readEvidence))) {
                result(ui,body,undefined,false,waiting);
            }
        };
        render(action.terminal, action.output, action.outputTruncated);
        const {runId,taskId} = scope, read = ui.readEvidence, id = action.evidenceId;
        if (!id || !read || !runId) return;
        const existing = action.terminal ? action.terminal.output : action.output;
        const partial = action.terminal ? action.terminal.outputTruncated : action.outputTruncated;
        if (existing !== undefined && (!partial || action.terminal?.interruption)) return;
        const fetch = async () => {
            if (retry.hidden) return;
            retry.hidden = true;
            const notice = ui.el('small','fine-print',en ? 'Loading output…' : 'Caricamento output…');
            body.append(notice);
            try {
                const proof = await read(id);
                if (proof.id !== id || proof.runId !== runId || (taskId !== undefined && taskId !== proof.taskId)) throw new Error();
                const record = Array.isArray(proof.details?.execution) && proof.details.execution.find(item=>item?.terminal?.command);
                if (record && (!action.terminal || (record.terminal.output?.length ?? 0) > (existing?.length ?? 0))) {
                    render(record.terminal,undefined,false,proof,ui.targetName?.(record.targetId) ?? '');
                } else if (!action.terminal) {
                    const excerpt = recordedOutput(name,proof);
                    if (excerpt && (existing === undefined || excerpt.output.length > existing.length)) {
                        render(undefined,excerpt.output,excerpt.outputTruncated || !!proof.details?.storedOutputTruncated,proof);
                    } else render(undefined,existing,!!partial,proof);
                } else {
                    notice.remove();
                    retry.remove();
                }
            } catch {
                notice.remove();
                retry.textContent = en ? 'Receipt unavailable · Retry' : 'Ricevuta non disponibile · Riprova';
                retry.hidden = false;
            }
        };
        const retry = ui.button(en ? 'Load recorded output' : 'Carica output registrato',fetch,{className:'trace-load button small subtle'});
        body.append(retry);
        if (existing === undefined) void fetch();
    };
    // Older turns have no stable action id. Scope their observations to this
    // occurrence so repeated identical calls never inherit each other's output.
    const key = JSON.stringify([scope.runId,scope.taskId,action.id ?? [ordinal,action.title,action.evidenceId]]);
    disclosures.set(card,{key,signature:JSON.stringify([en,waiting,action]),mount});
    card.addEventListener('toggle',()=>{ if (card.open) mount(); });
    return card;
}
