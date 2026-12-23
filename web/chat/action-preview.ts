import type { StepMedia } from './media.ts';
import type { ChatMessageAction, Evidence, RunOperation } from '../../src/contracts.ts';
import type { ExecutionEvidence } from '../../src/execution/types.ts';
import { dependencyLinkCounts, historicalWorkspaceInvocation, visibleToolText as displayText, workspaceToolExcerpt, type TerminalReceipt } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';
import { describeAction, stopConfirmed } from './action-description.ts';
import { actionOutcome } from './action-outcome.ts';

type Controls = Pick<ViewControls, 'document'|'el'|'button'|'pill'> & {
    copyText?(text: string): Promise<void>;
    targetName?(id: string): string | undefined;
    readEvidence?(id: string): Promise<Evidence>;
};

const outcomes = new Map<string,[string,string]>([
    ['dispatched',['In corso','Running']], ['running',['In corso','Running']], ['awaiting_approval',['In attesa di approvazione','Awaiting approval']],
    ['pending',['In coda','Queued']], ['succeeded',['Completato','Completed']],
    ['failed',['Tentativo fallito','Attempt failed']], ['denied',['Rifiutato','Denied']], ['cancelled',['Annullato','Cancelled']],
    ['retrying',['Fallito, ma ritento','Failed, retrying']], ['recovered',['Recuperato','Recovered']],
    ['final',['Fallito definitivamente','Failed permanently']],
    ['expired',['Approvazione scaduta','Approval expired']],
    ['uncertain',['Esito incerto','Outcome unknown']], ['reconciled',['Verificato','Reconciled']],
]);

export const toolNames: ReadonlyMap<string, [string,string]> = new Map([
    ['consult_agents',['Consultazione parallela','Parallel consultation']],
    ['ask_model',['Consultazione modello','Model consultation']],
    ['ask_models',['Confronto tra modelli','Model comparison']],
    ['get_task',['Stato della delega','Delegation status']],
    ['embed',['Vettori semantici','Text embeddings']],
    ['download_file',['Download nel progetto','Download to workspace']],
    ['export_asset',['Esportazione nel progetto','Export to workspace']],
    ['studio_assets',['Registro degli asset','Asset registry']],
    ['studio_manifest',['Progetto di partenza','Starter project']],
    ['list_models',['Catalogo modelli','Model catalogue']],
    ['generate_asset',['Generazione multimediale','Media generation']],
    ['system_info',['Sistema','System']], ['disk_usage',['Spazio su disco','Disk usage']],
    ['process_list',['Processi','Processes']], ['network_status',['Interfacce di rete','Network interfaces']],
    ['container_status',['Container','Containers']], ['service_status',['Stato servizio','Service status']],
    ['service_logs',['Eventi servizio','Service events']], ['rpc_health',['Stato RPC','RPC status']],
    ['infra_read_file',['File del server','Server file']], ['service_restart',['Riavvio servizio','Service restart']],
    ['model_inventory',['Archivio modelli remoto','Remote model store']],
    ['inspect_file',['Verifica SHA-256','Verify SHA-256']],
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

function result(ui: Controls, row: HTMLElement, output: string | undefined, waiting: boolean) {
    const en = ui.document.documentElement.lang === 'en';
    if (output === undefined && waiting) return;
    if (output) field(ui, row, 'Output', output, true);
    else row.append(ui.el('small','fine-print', output === undefined
        ? (en ? 'Output unavailable' : 'Output non comunicato') : (en ? 'No output' : 'Nessun output')));
}

export function terminalRow(receipt: TerminalReceipt, ui: Controls, source: string, waiting = false): HTMLElement {
    const en = ui.document.documentElement.lang === 'en';
    const row = ui.el('div', 'trace-command');
    const interrupted = receipt.interruption==='timeout' ? (en ? 'Timed out' : 'Tempo scaduto')
        : receipt.interruption==='cancelled' ? (en ? 'Cancelled' : 'Annullato') : '';
    const metadata = [source,receipt.cwd,interrupted,
        stopConfirmed(receipt) && (en ? 'Process stopped' : 'Processo terminato'),
        typeof receipt.exitCode === 'number' ? 'exit ' + receipt.exitCode : ''].filter(Boolean).join(' · ');
    if (metadata) row.append(outcomeBox(ui,metadata,true));
    const links=dependencyLinkCounts(receipt);
    if (links) {
        const details=[
            links.readOnly && (en ? 'Read-only dependency links' : 'Collegamenti alle dipendenze in sola lettura')+' · '+links.readOnly,
            links.masked && (en ? 'Protected links' : 'Collegamenti protetti')+' · '+links.masked,
        ].filter(Boolean).join(' · ');
        row.append(ui.el('small','fine-print',details+(links.masked ? (en ?
            '. For a complete check use dependencies installed as copies.' :
            '. Per una verifica completa servono dipendenze installate come copie.') : '')));
    }
    field(ui, row, en ? 'Command' : 'Comando', receipt.command, false);
    result(ui, row, receipt.output, waiting);
    return row;
}

function recordedOutput(name: string, proof: Evidence, infrastructure: boolean) {
    const raw = proof.output ?? '';
    // The coordinator stores up to 64k characters. Do not cut the receipt
    // a second time when the reader explicitly asks for the rest.
    const limit = 64000;
    // Match the inline presentation of infrastructure receipts. The
    // serialized envelope is not part of the observed file.
    if (infrastructure && proof.ok) {
        try {
            const data = JSON.parse(raw);
            const text = name === 'infra_read_file' ? data.text : JSON.stringify(data,null,2);
            if (typeof text === 'string') return workspaceToolExcerpt(name,text,data,limit);
        } catch { /* Do not display a partial serialized envelope. */ }
        return;
    }
    // Display observed web titles, addresses and excerpts, never the
    // provider or paging metadata in the envelope.
    if (['search_web','web_search','webSearch','open_web_source'].includes(name) && raw.trimStart().startsWith('{')) {
        try {
            const data = JSON.parse(raw);
            const sources = Array.isArray(data.sources) ? data.sources : [data];
            const lines = [data.error, data.summary, ...sources.flatMap((source: Record<string,unknown>) =>
                [source?.title,source?.url,source?.excerpt])].filter(item=>typeof item === 'string' && item);
            return workspaceToolExcerpt(name,lines.join('\n'),undefined,limit);
        } catch { return; }
    }
    return workspaceToolExcerpt(name,raw,proof.details?.workspaceObservation,limit);
}

function recordedPreview(action: ChatMessageAction, name: string, proof: Evidence) {
    const records: ExecutionEvidence[] = Array.isArray(proof.details?.execution) ? proof.details.execution : [];
    const storedPartial = proof.details?.storedOutputTruncated === true ||
        typeof proof.details?.originalOutputCharacters === 'number' && proof.details.originalOutputCharacters > (proof.output?.length ?? 0);
    const commands = records.filter(record => record?.terminal?.command);
    if (commands.length) {
        // A terminal receipt is a tail, whereas a tool preview is a prefix.
        // Only use longer stdout from the same command, never an execution envelope.
        const [record] = commands;
        if (commands.length !== 1 || !record?.terminal) return;
        const terminal = record.terminal;
        if (action.terminal && displayText(action.terminal.command) !== displayText(terminal.command)) return;
        let output = terminal.output === undefined ? undefined : displayText(terminal.output);
        if (proof.title === 'run_command' && output && proof.output && !storedPartial) {
            const stdout = displayText(proof.output);
            if (stdout.length > output.length && stdout.endsWith(output)) output = stdout;
        }
        return {terminal:{...terminal,...action.terminal,output},targetId:record.targetId,output};
    }
    if (action.terminal) return;
    const excerpt = recordedOutput(name, proof, !!records[0]?.infrastructure);
    if (excerpt) return {output:excerpt.output};
}

interface Scope { runId?: string; taskId?: string; liveStatus?: string; }
interface Disclosure {
    key: string;
    signature: string;
    mediaKey?: string;
    mount(preview?: HTMLElement): void;
}
const disclosures = new WeakMap<HTMLDetailsElement,Disclosure>();
let outputSequence = 0;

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
        const prior = disclosures.get(old)!;
        if (prior.signature === record.signature) {
            if (focused) focus = active;
            card.replaceWith(old);
        } else {
            if (old.open) {
                card.open = true;
                // A job can finish before its tool receipt arrives. Keep the
                // same preview (including any pending fetch) across that update.
                const preview = record.mediaKey && record.mediaKey === prior.mediaKey
                    ? old.querySelector<HTMLElement>(':scope > .media-job') : null;
                record.mount(preview ?? undefined);
                const receipt = card.querySelector<HTMLDetailsElement>('.trace-media-receipt');
                if (receipt && old.querySelector('.trace-media-receipt[open]')) receipt.open = true;
            }
            if (focused && card.contains(active)) focus = active;
            else if (focused) {
                const control = ['trace-copy-command','trace-copy-output','trace-load'].find(name=>active.classList.contains(name));
                focus = (control && card.querySelector<HTMLElement>('.' + control)) || card.querySelector('summary')!;
            }
        }
    }
    return focus;
}

export function fileChangesWarning(ui: Controls) {
    return ui.el('small','fine-print',ui.document.documentElement.lang === 'en'
        ? 'File changes could not be measured for this command.' : 'Il runner non ha potuto rilevare i file cambiati da questo comando.');
}

/** Never synthesize a shell command from a tool name. On older turns the
 * actual command may only be available in the selected execution receipt. */
export function actionPreview(ui: Controls, action: ChatMessageAction, scope: Scope, ordinal: number,
    info = describeAction(action, !!scope.liveStatus), media?: StepMedia, display = info.state, operation?: RunOperation): HTMLDetailsElement {
    const {fullAccessApproved, fileChangesUnavailable, kind} = operation ?? {};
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
    const label = media ? title + ' · ' + media.name : title;
    const proposed = en ? 'Proposed command' : 'Comando proposto';
    const setPreview = (value: string, proposal = false) => {
        caption.textContent = proposal ? proposed : label;
        preview.title = preview.textContent = displayText(value);
    };
    setPreview(listing || action.terminal?.command || action.proposedCommand?.command || prior || action.title,
        !action.terminal && !!action.proposedCommand);
    const tone = display === 'recovered' ? 'succeeded' : display === 'final' ? 'failed' : display === 'dispatched' ? 'running'
        : display === 'retrying' || display === 'awaiting_approval' ? 'pending' : display === 'pending' ? 'queued' : display;
    const timedOut = (display === 'failed' || display === 'final') && action.terminal?.interruption === 'timeout' &&
        stopConfirmed(action.terminal);
    const status = timedOut ? (en ? 'Timed out' : 'Tempo scaduto') : outcomes.get(display)?.[index];
    header.append(caption,preview,ui.pill(tone, status ?? (en ? 'Recorded' : 'Osservato')));
    card.append(header);
    const mount = (previousMedia?: HTMLElement) => {
        if (card.childElementCount > 1) return;
        const body = ui.el('div','trace-tool-body');
        if (media) {
            // Keep the preview independent of pagination of the raw output.
            // A transfer is started only when its own action is expanded.
            card.append(previousMedia ?? media.render(true));
            const receipt = ui.el('details','trace-media-receipt');
            receipt.append(ui.el('summary','',en ? 'Call and receipt' : 'Chiamata e ricevuta'),body);
            card.append(receipt);
        } else card.append(body);
        const outcome = actionOutcome(action,!!scope.liveStatus,en,info);
        const render = (terminal?: TerminalReceipt, output?: string, historical?: string, source = '') => {
            body.replaceChildren();
            if (fullAccessApproved) body.append(ui.el('small','fine-print full-access-receipt',
                en ? 'Approved with Full Access' : 'Approvazione con Full Access'));
            if (fileChangesUnavailable) body.append(fileChangesWarning(ui));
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
                result(ui,body,terminal.output,waiting);
                return;
            }
            if (action.proposedCommand) {
                const {command,cwd} = action.proposedCommand;
                if (cwd) body.append(ui.el('small','trace-command-meta',displayText(cwd)));
                field(ui,body,proposed,command,false);
            } else {
                const call = action.invocation || (historical ?? prior);
                const label = action.invocation ? (en ? 'Call' : 'Chiamata')
                    : call ? (en ? 'Partial call' : 'Chiamata parziale') : (en ? 'Recorded label' : 'Descrizione registrata');
                setPreview(call || action.title);
                field(ui,body,label,call || action.title,false);
            }
            if (media?.prompt) field(ui,body,'Prompt',media.prompt,false);
            if (state === 'expired') result(ui,body,en ? 'Approval expired. This operation was not executed. Send a new request to proceed.'
                : 'Approvazione scaduta. Operazione non eseguita. Per procedere invia una nuova richiesta.',false);
            else if (output !== undefined) result(ui,body,output,waiting);
            else if (action.detail && action.detail !== action.title) {
                field(ui,body,en ? 'Details' : 'Dettagli',action.detail,true);
            } else if (state !== 'denied' && (historical !== undefined || !(action.evidenceId && scope.runId && ui.readEvidence))) {
                result(ui,body,undefined,waiting);
            }
        };
        const showPreview = () => render(action.terminal, action.output);
        showPreview();
        const {runId,taskId = operation?.taskId} = scope, read = ui.readEvidence, id = action.evidenceId;
        if (!id || !read || !runId) return;
        const existing = action.terminal ? action.terminal.output : action.output;
        const partial = action.terminal ? action.terminal.outputTruncated : action.outputTruncated;
        // Old command actions can store only a short result. The exact
        // executed argv and exit status still belong to their receipt.
        const missingCommand = kind === 'command' && !action.terminal;
        if (!missingCommand && existing !== undefined && (!partial || action.terminal?.interruption)) return;
        // A partial observation (page, selected lines, bounded search) need
        // not have a longer recording. Check just this opened action once.
        const fetch = async () => {
            const notice = existing === undefined ? ui.el('small','fine-print',en ? 'Loading output…' : 'Caricamento output…') : undefined;
            if (notice) body.append(notice);
            try {
                const proof = await read(id);
                if (!card.isConnected) return;
                if (proof.id !== id || proof.runId !== runId || (taskId !== undefined && taskId !== proof.taskId)) throw new Error();
                const next = recordedPreview(action,name,proof);
                if (action.terminal && !next?.terminal) return;
                const historical = historicalWorkspaceInvocation(action.title,proof) ?? '';
                const terminal = next?.terminal;
                const source = next?.targetId ? ui.targetName?.(next.targetId) : undefined;
                const showFull = () => render(terminal,next?.output,historical,source);
                if (existing === undefined) return showFull();
                if (missingCommand && terminal) return render({...terminal,output:terminal.output ?? existing},undefined,historical,source);
                const visible = displayText(existing);
                const longer = next?.output;
                if (!longer || longer.length <= visible.length || !!terminal !== !!action.terminal ||
                    !(terminal ? longer.endsWith(visible) : longer.startsWith(visible))) return;
                const extra = terminal ? longer.slice(0,longer.length-visible.length) : longer.slice(visible.length);
                if (!extra.trim()) return;
                // Keep a single control mounted and focused while replacing the
                // displayed receipt and its copy handlers. No second request.
                body.id = 'trace-output-' + ++outputSequence;
                const more = en ? 'Show full output' : 'Mostra output completo';
                const less = en ? 'Hide full output' : 'Nascondi output completo';
                const toggle = ui.el('button','trace-load button small subtle',more);
                toggle.type = 'button';
                toggle.setAttribute('aria-controls',body.id);
                toggle.setAttribute('aria-expanded','false');
                toggle.addEventListener('click',()=>{
                    const expand = toggle.getAttribute('aria-expanded') === 'false';
                    if (expand) showFull();
                    else showPreview();
                    toggle.textContent = expand ? less : more;
                    toggle.setAttribute('aria-expanded',String(expand));
                });
                body.after(toggle);
            } catch {
                if (existing === undefined) {
                    const retry = ui.button(en ? 'Receipt unavailable · Retry' : 'Ricevuta non disponibile · Riprova',()=>{
                        retry.remove();
                        return fetch();
                    },{className:'trace-load button small subtle'});
                    body.append(retry);
                }
            } finally {
                notice?.remove();
            }
        };
        void fetch();
    };
    // Older turns have no stable action id. Scope their observations to this
    // occurrence so repeated identical calls never inherit each other's output.
    const key = JSON.stringify([scope.runId,scope.taskId,action.id ?? [ordinal,action.title,action.evidenceId]]);
    disclosures.set(card,{key,mediaKey:media?.key,signature:JSON.stringify([en,waiting,display,fullAccessApproved,fileChangesUnavailable,kind,!!ui.readEvidence,!!ui.copyText,action,media?.key]),mount});
    card.addEventListener('toggle',()=>{
        if (card.open) mount();
        else if (media) for (const video of card.querySelectorAll('video')) if (!video.paused) video.pause();
    });
    return card;
}
