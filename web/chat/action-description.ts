import type { ChatMessageAction } from '../../src/contracts.ts';
import { historicalWorkspaceInvocation, visibleToolText, type TerminalReceipt } from '../../src/shared/turn-trace.ts';

export function stopConfirmed(receipt: TerminalReceipt) {
    return receipt.nativeStopConfirmed === true || receipt.sandboxStopConfirmed === true;
}

/** Use the same identity and state for the sentence and its disclosure. */
export function describeAction(action: ChatMessageAction, live: boolean) {
    const name = action.title.replace(/^yed1z_/, '').split(' · ', 1)[0]!;
    const listing = action.invocation?.startsWith('browse-directory(') ? action.invocation : undefined;
    const command = action.terminal || action.proposedCommand || action.kind === 'command';
    const tool = listing ? 'list_files' : command ? 'run_command'
        : name === 'Consultazione parallela' ? 'consult_agents'
        : name === 'Ricevuta' || name === 'Indice ricevute della revisione' || name === 'Indice ricevute del turno' ? 'read_turn_evidence'
        : name === 'search_web' || name === 'webSearch' ? 'web_search' : name;
    const status = action.status === 'completed' ? 'succeeded' : action.status === 'inProgress' ? 'running' : action.status;
    const active = !!status && ['pending','dispatched','running','awaiting_approval'].includes(status);
    const waiting = active && live;
    const state = active && !waiting ? 'uncertain' : status ?? '';
    const prior = action.invocation || historicalWorkspaceInvocation(action.title);
    return { name, listing, tool, waiting, state, prior };
}

// Read the bounded, display-only selectors emitted by workspaceInvocation.
// Consume whole JSON strings so punctuation inside a filename cannot create
// another selector. Ignore incomplete values in truncated or historical calls.
export function selectors(call?: string) {
    const values = new Map<string, string | number>();
    const prefix = call?.match(/^[\w-]+\(/)?.[0];
    if (!call || !prefix || call.length > 1024) return values;
    const field = /([a-zA-Z]+)=("(?:[^"\\]|\\.)*"|\d+)(?:, |\))/y;
    field.lastIndex = prefix.length;
    let match;
    while ((match = field.exec(call))) {
        try { values.set(match[1]!, JSON.parse(match[2]!)); }
        catch { break; }
    }
    return values;
}

function label(value: unknown, path = false) {
    if (typeof value !== 'string') return '';
    const text = visibleToolText(value).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
    const subject = path ? text.split(/[\\/]/).filter(Boolean).at(-1) : text;
    if (!subject || subject === '.' || subject === '[redacted]') return '';
    const chars = Array.from(subject);
    if (chars.length <= 64) return subject;
    return chars.slice(0, 40).join('') + '…' + (path ? chars.slice(-20).join('') : '');
}

// The first two forms are present and infinitive in Italian. The English
// form is the base verb. Qualify proposals and non-successes separately.
type Goal = [present: string, infinitive: string, english: string];

function terminalGoal(action: ChatMessageAction, executable: string, recipe: string): Goal {
    const command = action.terminal?.command ?? action.proposedCommand?.command ?? '';
    // Only recognize complete familiar commands. Never repeat shell arguments,
    // scripts, output or provider-private fields in the explanation.
    switch (command.trim()) {
        case 'git status': case 'git status --short': case 'git status -sb':
            return ['Controllo lo stato del repository Git', 'controllare lo stato del repository Git', 'check the Git working tree'];
        case 'git diff': case 'git diff --stat':
            return ['Confronto le modifiche locali con Git', 'confrontare le modifiche locali con Git', 'inspect the local changes with Git'];
        case 'npm test': case 'npm run test': case 'pnpm test': case 'pnpm run test': case 'yarn test': case 'node --test': case 'pytest':
            return ['Avvio i test del progetto', 'avviare i test del progetto', 'run the project tests'];
        case 'npm run build': case 'pnpm build': case 'pnpm run build': case 'yarn build':
            return ['Avvio la build del progetto', 'avviare la build del progetto', 'build the project'];
    }
    const first = /^(?:"([^"]+)"|(\S+))/.exec(command.trim());
    const program = executable || label(first?.[1] ?? first?.[2], true);
    const shell = /^(?:powershell|pwsh)(?:\.exe)?$/i.test(program) ? 'PowerShell'
        : /^(?:bash|zsh|sh|cmd|node|python3?|git|npm|pnpm|yarn)(?:\.exe)?$/i.test(program) ? program : '';
    const it = recipe ? ' il comando configurato «' + recipe + '»' : shell ? ' il comando con ' + shell : ' il comando nel terminale';
    const en = recipe ? ' the configured command “' + recipe + '”' : shell ? ' the command with ' + shell : ' the terminal command';
    return ['Eseguo' + it, 'eseguire' + it, 'run' + en];
}

function actionGoal(action: ChatMessageAction, { name, tool, prior, listing }: ReturnType<typeof describeAction>): Goal {
    const args = selectors(prior);
    const file = label(args.get('path'), true);
    const dir = listing ? file : label(args.get('directory'), true);
    const query = label(args.get('query'));
    const line = (key: string) => {
        const n = args.get(key);
        return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined;
    };
    const start = line('startLine'), end = line('endLine');
    const itFile = file ? '«' + file + '»' : 'il file';
    const enFile = file ? '“' + file + '”' : 'the file';
    const itFolder = dir ? ' nella cartella «' + dir + '»' : '';
    const enFolder = dir ? ' in the “' + dir + '” folder' : '';
    if (prior?.startsWith('trash-workbench-entry(')) {
        const it = file ? '«' + file + '»' : 'l’elemento selezionato';
        const en = file ? '“' + file + '”' : 'the selected item';
        return ['Sposto ' + it + ' nel cestino', 'spostare ' + it + ' nel cestino', 'move ' + en + ' to the trash'];
    }
    if (prior?.startsWith('inspect-terminal(')) {
        if (args.get('inspection') === 'disk-space') return ['Verifico lo spazio libero sul disco', 'verificare lo spazio libero sul disco', 'check available disk space'];
        if (args.get('inspection') === 'directory') return ['Verifico la cartella di lavoro del terminale', 'verificare la cartella di lavoro del terminale', 'check the terminal’s working directory'];
    }
    switch (tool) {
        case 'consult_agents': return ['Affido le attività indipendenti agli agenti','affidare le attività indipendenti agli agenti','assign independent tasks to agents'];
        case 'ask_model': return ['Chiedo un parere al modello indicato','chiedere un parere al modello indicato','consult the requested model'];
        case 'ask_models': return ['Consulto i modelli in parallelo','consultare i modelli in parallelo','consult models in parallel'];
        case 'get_task': return ['Controllo il lavoro delegato','controllare il lavoro delegato','check the delegated task'];
        case 'embed': return ['Calcolo i vettori semantici dei testi','calcolare i vettori semantici dei testi','compute text embeddings'];
        case 'download_file': return ['Scarico il file nella cartella di lavoro','scaricare il file nella cartella di lavoro','download the file into the workspace'];
        case 'export_asset': return ['Salvo il file generato nel progetto','salvare il file generato nel progetto','save the generated file in the project'];
        case 'studio_assets': return ['Consulto gli asset della chat','consultare gli asset della chat','inspect chat assets'];
        case 'studio_manifest': return ['Consulto i file del progetto iniziale','consultare i file del progetto iniziale','inspect starter project files'];
        case 'list_models': return ['Consulto i modelli disponibili','consultare i modelli disponibili','check available models'];
        case 'generate_asset': return ['Avvio la generazione multimediale locale','avviare la generazione multimediale locale','start local media generation'];
        case 'system_info': return ['Controllo le risorse del server','controllare le risorse del server','check the server resources'];
        case 'disk_usage': return ['Misuro lo spazio disponibile sui dischi','misurare lo spazio disponibile sui dischi','check free space on the server drives'];
        case 'process_list': return ['Controllo i processi sul server','controllare i processi sul server','check server processes'];
        case 'network_status': return ['Controllo le interfacce di rete','controllare le interfacce di rete','check network interfaces'];
        case 'container_status': return ['Controllo i container del server','controllare i container del server','check the server containers'];
        case 'service_status': return ['Verifico lo stato del servizio','verificare lo stato del servizio','check the service status'];
        case 'service_logs': return ['Riepilogo gli eventi del servizio','riepilogare gli eventi del servizio','summarize the service events'];
        case 'rpc_health': return ['Verifico il nodo RPC e la sincronizzazione','verificare il nodo RPC e la sincronizzazione','check the RPC node and sync status'];
        case 'infra_read_file': return ['Leggo il documento autorizzato sul server','leggere il documento autorizzato sul server','read the authorized server document'];
        case 'service_restart': return ['Riavvio il servizio selezionato','riavviare il servizio selezionato','restart the selected service'];
        case 'model_inventory': return args.get('mode')==='verify'
            ? ['Verifico dimensione e SHA-256 del file sul server remoto','verificare il file sul server remoto','verify the file on the remote server']
            : ['Controllo i pesi disponibili sul server remoto','controllare i pesi sul server remoto','check the weights on the remote server'];
        case 'inspect_file': return ['Verifico dimensione e SHA-256 del file','verificare dimensione e SHA-256 del file','check file size and SHA-256'];
        case 'read_file': {
            const range = start && end && end >= start ? (start === end ? 'la riga ' + start : 'le righe ' + start + '–' + end) : '';
            const lines = range ? (start === end ? 'line ' + start : 'lines ' + start + '–' + end) : '';
            const it = range ? range + (file ? ' di ' + itFile : ' del file') : itFile + (start ? ' dalla riga ' + start : end ? ' fino alla riga ' + end : '');
            const en = lines ? lines + ' of ' + enFile : enFile + (start ? ' from line ' + start : end ? ' through line ' + end : '');
            return ['Leggo ' + it, 'leggere ' + it, 'read ' + en];
        }
        case 'list_files': {
            const it = dir ? 'della cartella «' + dir + '»' : 'della cartella di lavoro';
            const en = dir ? 'the “' + dir + '” folder' : 'the working folder';
            return ['Esamino il contenuto ' + it, 'esaminare il contenuto ' + it, 'inspect the contents of ' + en];
        }
        case 'find_files':
        case 'search_files': {
            const names = tool === 'find_files';
            const it = names
                ? (query ? 'file e cartelle con «' + query + '» nel nome' : 'file e cartelle per nome') + itFolder
                : (query ? '«' + query + '»' : 'le corrispondenze') + ' nel codice' + (dir ? ' di «' + dir + '»' : '');
            const en = (names ? 'file names' : 'the code') + (query ? ' for “' + query + '”' : '') + enFolder;
            return ['Cerco ' + it, 'cercare ' + it, 'search ' + en];
        }
        case 'write_file': return ['Scrivo ' + itFile, 'scrivere ' + itFile, 'write ' + enFile];
        case 'apply_patch': return ['Modifico ' + itFile, 'modificare ' + itFile, 'edit ' + enFile];
        case 'create_directory': {
            const it = file ? 'la cartella «' + file + '»' : 'una nuova cartella';
            return ['Creo ' + it, 'creare ' + it, 'create ' + (file ? 'the “' + file + '” folder' : 'a new folder')];
        }
        case 'query_typescript': return ['Analizzo ' + itFile + ' con TypeScript', 'analizzare ' + itFile + ' con TypeScript', 'inspect ' + enFile + ' with TypeScript'];
        case 'web_search': {
            const it = query ? '«' + query + '» sul web' : 'fonti sul web';
            return ['Cerco ' + it, 'cercare ' + it, 'search the web' + (query ? ' for “' + query + '”' : '')];
        }
        case 'open_web_source': {
            const source = line('source');
            const url = args.get('url');
            if (typeof url === 'string' && URL.canParse(url)) {
                const { protocol, hostname } = new URL(url);
                if (protocol === 'https:' && hostname && hostname.length <= 64 && visibleToolText(hostname) === hostname)
                    return ['Consulto la pagina su ' + hostname, 'consultare la pagina su ' + hostname, 'read the page on ' + hostname];
            }
            const it = source ? 'la fonte web numero ' + source : 'la pagina web selezionata';
            return ['Consulto ' + it, 'consultare ' + it, 'read ' + (source ? 'web source ' + source : 'the selected web page')];
        }
        case 'read_turn_evidence':
            if (name === 'Indice ricevute del turno') return ['Controllo quali azioni hanno già un risultato registrato nel turno', 'controllare i risultati registrati nel turno', 'check which actions already have a recorded result in this turn'];
            if (name === 'Indice ricevute della revisione') return ['Consulto i risultati disponibili per la revisione', 'consultare i risultati disponibili per la revisione', 'check the results available for review'];
            return ['Ricontrollo il risultato di un’azione precedente', 'ricontrollare il risultato di un’azione precedente', 'review a previous action’s result'];
        case 'run_command': return terminalGoal(action, label(args.get('executable'), true), label(args.get('recipeId')));
        case 'fileChange': return ['Applico le modifiche ai file', 'applicare le modifiche ai file', 'apply the file changes'];
        case 'imageView': return ['Esamino l’immagine', 'esaminare l’immagine', 'inspect the image'];
        case 'delegate_task': return ['Assegno un’attività alla squadra', 'assegnare un’attività alla squadra', 'delegate a task to the team'];
        case 'inspect_task': return ['Controllo lo stato dell’attività', 'controllare lo stato dell’attività', 'check the task status'];
        case 'send_task_message': return ['Invio un messaggio alla squadra', 'inviare un messaggio alla squadra', 'send a message to the team'];
        case 'read_task_messages': return ['Leggo gli aggiornamenti della squadra', 'leggere gli aggiornamenti della squadra', 'read the team updates'];
        case 'cancel_task': return ['Chiedo di interrompere l’attività', 'chiedere di interrompere l’attività', 'request task cancellation'];
        case 'collabAgentToolCall': case 'collabToolCall':
            return ['Coordino il lavoro con gli altri agenti', 'coordinare il lavoro con gli altri agenti', 'coordinate with the other agents'];
        default: return action.kind === 'file'
            ? ['Eseguo l’operazione sul file', 'eseguire l’operazione sul file', 'perform the file operation']
            : ['Uso lo strumento indicato qui sotto', 'usare lo strumento indicato qui sotto', 'use the tool shown below'];
    }
}

/** A description of the observed request, never a provider summary or a receipt. */
export function actionExplanation(action: ChatMessageAction, info: ReturnType<typeof describeAction>, en: boolean): string {
    const [present, infinitive, english] = actionGoal(action, info);
    if (action.terminal?.interruption === 'timeout' && stopConfirmed(action.terminal)) {
        return en ? 'The command to ' + english + ' timed out. The machine confirmed that the process stopped.'
            : 'Il tempo per ' + infinitive + ' è scaduto. La macchina ha confermato l’arresto del processo.';
    }
    const state = action.proposedCommand && !action.terminal && info.waiting && info.state !== 'awaiting_approval' ? 'proposed' : info.state;
    switch (state) {
        case 'awaiting_approval': return (en ? 'I need approval to ' + english : 'Attendo conferma per ' + infinitive) + '.';
        case 'proposed': case 'pending': case 'dispatched': return (en ? 'I plan to ' + english : (infinitive.startsWith('a') ? 'Mi preparo ad ' : 'Mi preparo a ') + infinitive) + '.';
        case 'denied': return (en ? 'The request to ' + english + ' was denied' : 'La richiesta di ' + infinitive + ' è stata rifiutata') + '.';
        case 'expired': return (en ? 'The approval to ' + english + ' expired' : 'È scaduta la richiesta di conferma per ' + infinitive) + '.';
        case 'failed': case 'cancelled': case 'uncertain': case 'reconciled': case '':
            return (en ? 'The goal was to ' + english : 'L’obiettivo era ' + infinitive) + '.';
        default: return (en ? 'I’ll ' + english : present) + '.';
    }
}
