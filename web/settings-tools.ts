import type { MediaType, SettingsTool } from '../src/contracts.ts';
import type { ClientApi } from './api.ts';
import { catalogTitles } from './catalog-groups.ts';
import type { ComposerCommand } from './chat/composer-shortcuts.ts';
import { mediaTypeLabel } from './chat/media.ts';
import { createIcon, type IconName } from './ui/icons.ts';

type Command = Pick<ComposerCommand, 'name' | 'label'>;
type Entry = SettingsTool | (Command & {kind:'commands'});
type Kind = Entry['kind'];
type Copy = [it:string, en:string];
type DirectoryMode = 'tools' | 'mcp';

// Human examples are presentation only. The coordinator and the composer's
// own command list decide which entries exist, including newly added tools.
const examples: Record<string, Copy> = {
  studio_manifest: ['Elenca i progetti iniziali di Game Studio e i controlli per Godot e Unreal Engine.', 'List the Game Studio starter projects and the checks for Godot and Unreal Engine.'],
  studio_file: ['Crea il file iniziale del puzzle di Game Studio nella cartella demo.', 'Create the Game Studio puzzle starter file in the demo folder.'],
  studio_assets: ['Mostrami gli asset di Game Studio generati in questa chat e le loro dipendenze.', 'Show the Game Studio assets generated in this chat and their dependencies.'],
  generate_asset: ['Genera un’anteprima di un bosco al tramonto per il mio gioco.', 'Generate a preview of a forest at sunset for my game.'],
  export_asset: ['Salva l’immagine appena generata in assets/bosco.png.', 'Save the image you just generated to assets/forest.png.'],
  model_inventory: ['Controlla quali pesi sono già presenti sul server indicato e verifica il file scelto.', 'List the weights on the named server and verify the selected file.'],
  list_models: ['Quali modelli, generatori e strumenti puoi usare in questa chat?', 'Which models, generators and tools can you use in this chat?'],
  consult_agents: ['Usa più agenti per proporre in parallelo il codice e i test del sistema di salvataggio.', 'Use multiple agents to propose implementation code and tests for the save system in parallel.'],
  ask_model: ['Chiedi a un altro modello locale un secondo parere sulla soluzione.', 'Ask another local model for a second opinion on the solution.'],
  ask_models: ['Confronta le proposte di due modelli locali per il sistema di salvataggio.', 'Compare two local models’ proposals for a save system.'],
  embed: ['Calcola gli embedding di «mare» e «oceano» con un modello locale.', 'Calculate embeddings for “sea” and “ocean” using a local model.'],
  delegate_task: ['Delega a un modello locale una revisione del piano.', 'Delegate a review of the plan to a local model.'],
  get_task: ['Controlla se è pronto il secondo parere del modello delegato.', 'Check whether the delegated model’s second opinion is ready.'],
  cancel_task: ['Annulla la consultazione delegata ancora in coda.', 'Cancel the delegated consultation still in the queue.'],
  list_files: ['Elenca i file e le cartelle del progetto.', 'List the files and folders in this project.'],
  read_file: ['Leggi le prime 40 righe di README.md.', 'Read the first 40 lines of README.md.'],
  search_files: ['Cerca «TODO» nel codice del progetto.', 'Search the project code for “TODO”.'],
  find_files: ['Trova i file e le cartelle con «scene» nel nome.', 'Find files and folders with “scene” in their names.'],
  query_typescript: ['Elenca i simboli TypeScript definiti in src/main.ts.', 'List the TypeScript symbols defined in src/main.ts.'],
  download_file: ['Scarica il file dal link pubblico in modelli/config.json.', 'Download the file from the public link into models/config.json.'],
  create_directory: ['Crea la cartella assets nel progetto.', 'Create the assets folder in the project.'],
  write_file: ['Crea NOTE.md con le istruzioni per avviare il progetto.', 'Create NOTES.md with instructions for starting the project.'],
  apply_patch: ['Aggiorna solo la sezione dei test nel README.md.', 'Update just the testing section in README.md.'],
  run_command: ['Esegui i test del progetto e mostrami il risultato.', 'Run the project tests and show me the result.'],
  read_turn_evidence: ['Recupera l’esito dell’ultimo test senza eseguirlo di nuovo.', 'Retrieve the last test result without running it again.'],
  search_web: ['Cerca nel web la documentazione ufficiale di Godot.', 'Search the web for the official Godot documentation.'],
  open_web_source: ['Apri la prima fonte della ricerca web e riassumila.', 'Open the first web search result and summarize it.'],
  system_info: ['Controlla CPU, memoria e sistema operativo del server.', 'Check the server CPU, memory and operating system.'],
  disk_usage: ['Quanto spazio libero rimane sul disco del progetto?', 'How much space is left on the project drive?'],
  process_list: ['Elenca i processi visibili sul server.', 'List the visible processes on the server.'],
  network_status: ['Mostra lo stato delle interfacce di rete del server.', 'Show the status of the server network interfaces.'],
  container_status: ['Controlla i container Docker visibili sul server.', 'Check the Docker containers visible on the server.'],
  service_status: ['Controlla lo stato del servizio indicato.', 'Check the status of the specified service.'],
  service_logs: ['Riassumi gli ultimi eventi del servizio indicato.', 'Summarize recent events for the specified service.'],
  rpc_health: ['Controlla lo stato di sincronizzazione del nodo RPC.', 'Check the synchronization status of the RPC node.'],
  infra_read_file: ['Leggi il documento del server con l’alias indicato.', 'Read the server document with the specified alias.'],
  service_restart: ['Riavvia il servizio <alias>', 'Restart the service <alias>'],
  inspect_task: ['Controlla lo stato dell’attività di revisione.', 'Check the status of the review task.'],
  send_task_message: ['Invia al revisore i riferimenti ai risultati dei test.', 'Send the test result references to the reviewer.'],
  read_task_messages: ['Leggi i messaggi ricevuti per questa attività.', 'Read the messages for this task.'],
  'team/delegate_task': ['Assegna la revisione del codice a un agente della squadra.', 'Assign a code review to a team agent.'],
  'team/cancel_task': ['Annulla la sottoattività di revisione.', 'Cancel the review subtask.'],
};

function searchKey(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
}

const mounted = new WeakMap<Element, {identity:string; mode:DirectoryMode; english:boolean}>();

export function renderSettingsTools(page: HTMLElement, api: ClientApi, english: boolean, identity: string,
  openStudio: (() => void) | undefined, copy: (text: string) => Promise<void>, commands: Command[],
  mode: DirectoryMode = 'tools', switchDirectory?: (mode:DirectoryMode) => void) {
  // Background telemetry updates render the page repeatedly. Maintain the live
  // controls, focus and disclosures until navigation or an identity change.
  const current = page.firstElementChild && mounted.get(page.firstElementChild);
  if (current?.identity === identity && current.mode === mode && current.english === english) return;
  const mcp = mode === 'mcp';
  const doc = page.ownerDocument;
  const t = (it:string,en:string) => english ? en : it;
  const kinds: Record<Kind, [IconName,string,string]> = {
    commands: ['terminal', t('Comandi della chat','Chat commands'),
      t('In una chat scrivi / e scegli il comando. Le opzioni dipendono dal progetto e dal ruolo.',
        'In a chat, type / and choose a command. Options depend on the project and role.')],
    mcp: ['plug', t('MCP in sola lettura','Read-only MCP'),
      t('Game Studio consulta il catalogo dei progetti iniziali. Per creare file servono gli strumenti della cartella e il permesso di scrittura.',
        'Game Studio reads the starter project catalog. Creating files requires workspace tools and write access.')],
    workspace: ['explorer', t('File, codice e terminale','Files, code and terminal'),
      t('La cartella della chat determina dove leggere e scrivere. Per i comandi serve un ambiente abilitato.',
        'The chat folder determines where to read and write. Commands need an enabled environment.')],
    web: ['search', t('Ricerca sul web','Web research'),
      t('Chiedi una ricerca pubblica o indica un indirizzo HTTPS pubblico. Evita dati privati.',
        'Ask for a public search or provide a public HTTPS address. Keep private data out of searches.')],
    media: ['image', catalogTitles(english).creative,
      t('Il generatore lavora nella chat corrente. Per salvare un risultato nel progetto serve il permesso di scrittura su un server locale o in VS Code.',
        'The generator works in the current chat. Saving to the project requires write access on a local server or in VS Code.')],
    studio: ['code', 'Game Studio',
      t('Scegli un progetto iniziale con /studio e indica la cartella di destinazione. Ogni nuovo file richiede accesso in scrittura.',
        'Choose a starter project with /studio and specify a destination folder. Each new file requires write access.')],
    models: ['chip', t('Modelli e consultazioni','Models and consultations'),
      t('Il modello della chat può chiedere un parere ai modelli autorizzati. Ogni consultazione ha un budget e riceve solo i dati forniti.',
        'The chat model can consult authorized models. Each consultation has a budget and sees only the supplied inputs.')],
    infrastructure: ['server', t('Stato e servizi dei server','Server health and services'),
      t('Usa una chat privata sul server abilitato. Le risorse dipendono dai permessi e dalla configurazione del server.',
        'Use a private chat on the enabled server. Resources depend on permissions and server configuration.')],
    team: ['people', t('Missioni di squadra','Team missions'),
      t('Durante una missione gli agenti possono collaborare entro i limiti del loro ruolo.',
        'During a mission, agents can collaborate within their role limits.')],
  };
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
    const element = doc.createElement(tag);
    element.className = cls;
    element.textContent = text;
    return element;
  };
  const button = (icon: IconName, label: string) => {
    const control = make('button', 'button subtle', label);
    control.type = 'button';
    control.prepend(createIcon(doc, icon));
    return control;
  };
  const root = make('section','tools-directory');
  root.dataset.toolsMode = mode;
  const intro = make('header','page-intro page-intro-inline');
  const help = make('div');
  help.append(make('p','', mcp
    ? t('Qui trovi gli strumenti MCP registrati per il tuo profilo. Copia un esempio e incollalo in chat.',
        'These MCP tools are registered for your profile. Copy an example and paste it into chat.')
    : t('Copia un esempio o un comando e incollalo in chat. Il modello, la cartella e i permessi determinano quali strumenti puoi usare.',
        'Copy an example or a command and paste it into chat. The model, folder and permissions determine which tools you can use.')));
  const actions = make('div','page-intro-actions');
  if (switchDirectory) {
    const other = mcp ? button('layers', t('Strumenti','Tools')) : button('plug', t('Integrazioni MCP','MCP integrations'));
    other.onclick = () => switchDirectory(mcp ? 'tools' : 'mcp');
    actions.append(other);
  }
  if (openStudio) {
    const studio = button('layers', 'Game Studio');
    studio.onclick = openStudio;
    actions.append(studio);
  }
  const refresh = button('refresh', t('Aggiorna','Refresh'));
  refresh.id = 'tools-refresh';
  actions.append(refresh);
  intro.append(help, actions);
  const toolbar = make('div','catalog-toolbar');
  const search = make('input');
  search.type = 'search';
  search.id = 'tools-search';
  search.placeholder = mcp ? t('Cerca strumento MCP o parametro','Search MCP tools or parameters')
    : t('Cerca strumento o comando','Search tools or commands');
  search.setAttribute('aria-label', search.placeholder);
  const filter = mcp ? undefined : make('select');
  toolbar.append(search);
  if (filter) {
    filter.id = 'tools-kind';
    filter.setAttribute('aria-label', t('Filtra per tipo','Filter by type'));
    toolbar.append(filter);
  }
  const matches = make('div','fine-print tools-matches');
  matches.setAttribute('role','status');
  const notice = make('div','tools-notice');
  notice.setAttribute('role','alert');
  const groups = make('div','tools-groups');
  root.append(intro, toolbar, matches, notice, groups);
  page.replaceChildren(root);
  mounted.set(root, {identity, mode, english});

  const opened = new Set<Kind>();
  const entries = new Map<Kind,{entry:Entry; example:string; index:string; capabilities:string}[]>();
  const update = () => {
    const terms = searchKey(search.value.trim()).split(/\s+/).filter(Boolean);
    const filtering = !!filter?.value || !!terms.length;
    const sections: HTMLElement[] = [];
    let count = 0;
    for (const [kind, rows] of entries) {
      if (filter?.value && filter.value !== kind) continue;
      const visible = rows.filter(row => terms.every(term => row.index.includes(term)));
      if (!visible.length) continue;
      count += visible.length;
      const [icon, label, description] = kinds[kind];
      const section = make('details', 'settings-group tools-group');
      section.dataset.kind = kind;
      section.open = filtering || opened.has(kind);
      section.ontoggle = () => {
        if (!filtering && section.isConnected) {
          if (section.open) opened.add(kind);
          else opened.delete(kind);
        }
      };
      const title = make('summary');
      title.append(createIcon(doc,icon),make('span','',label),make('span','tools-count', String(visible.length)));
      const cards = make('div','tools-cards');
      for (const {entry, example, capabilities} of visible) {
        const card = make('article','tools-card');
        const command = entry.kind === 'commands';
        const id = command ? '/' + entry.name : entry.name;
        if (command) card.dataset.command = entry.name;
        else card.dataset.tool = id;
        const header = make('div','tools-card-header');
        const action = button('copy', command ? t('Copia comando','Copy command') : t('Copia esempio','Copy example'));
        action.setAttribute('aria-label', action.textContent + ' · ' + id);
        action.dataset.copy = '';
        action.onclick = async () => {
          notice.textContent = '';
          try { await copy(command ? id : example); }
          catch { notice.textContent = t('Seleziona il testo e copialo manualmente.', 'Select the text and copy it manually.'); }
        };
        header.append(make('code','',id),action);
        card.append(header, make('p','',example));
        if (capabilities) card.append(make('p','fine-print',capabilities));
        if (!command) {
          for (const [fields, caption] of [[entry.required,t('Richiesti','Required')], [entry.optional,t('Altri parametri','Other parameters')]] as const) {
            if (!fields.length) continue;
            const line = make('div','tools-parameters');
            line.append(make('span','',caption),...fields.map(field => make('code','',field)));
            card.append(line);
          }
        }
        cards.append(card);
      }
      section.append(title, make('p','tools-hint',description), cards);
      sections.push(section);
    }
    groups.replaceChildren(...sections);
    if (!count) {
      matches.textContent = filtering ? t('Nessuna corrispondenza','No matches')
        : mcp ? t('Nessuna integrazione MCP disponibile.','No MCP integrations available.')
        : t('Nessuno strumento disponibile.','No tools available.');
    } else if (mcp) {
      matches.textContent = count + (count === 1 ? t(' strumento MCP',' MCP tool') : t(' strumenti MCP',' MCP tools'));
    } else {
      matches.textContent = count + (count === 1 ? t(' voce',' entry') : t(' voci',' entries'));
    }
  };

  function populate(tools: SettingsTool[], media: {types:MediaType[]}[] = []) {
    const types = [...new Set(media.flatMap(model => model.types))];
    const items: Entry[] = tools.filter(tool => (tool.kind === 'mcp') === mcp);
    if (!mcp) items.push(...commands.map(command=>({...command,kind:'commands' as const})));
    entries.clear();
    const previous = filter?.value;
    if (filter) {
      const all = make('option','',t('Tutti i tipi','All types'));
      all.value = '';
      filter.replaceChildren(all);
    }
    for (const kind of Object.keys(kinds) as Kind[]) {
      const [, title] = kinds[kind];
      const rows = items.filter(item => item.kind === kind).map(entry => {
        const command = entry.kind === 'commands';
        const key = kind + '/' + entry.name;
        const phrase = Object.hasOwn(examples, key) ? examples[key] :
          Object.hasOwn(examples, entry.name) ? examples[entry.name] : undefined;
        const example = command ? entry.label : phrase ? t(...phrase) :
          t('Come posso usare ','How can I use ') + entry.name + t(' nella chat?', ' in chat?');
        const mediaTypes = entry.name === 'generate_asset' ? types : [];
        const capabilities = mediaTypes.map(type => mediaTypeLabel(type, english)).join(' · ');
        const index = searchKey([title,kind === 'media' ? 'media multimediali' : '', command ? '/' + entry.name : entry.name,example, capabilities,
          ...mediaTypes.flatMap(type => [type,mediaTypeLabel(type,!english)]),
          ...(command ? [] : [...entry.required,...entry.optional])].join(' '));
        return {entry,example,index,capabilities};
      });
      if (!rows.length) continue;
      entries.set(kind, rows);
      if (!filter) continue;
      const option = make('option','',title);
      option.value = kind;
      filter.append(option);
      if (kind === previous) filter.value = kind;
    }
    update();
  }

  async function load() {
    if (refresh.disabled) return;
    refresh.disabled = true;
    search.disabled = true;
    if (filter) filter.disabled = true;
    matches.textContent = t('Aggiornamento in corso…','Refreshing…');
    notice.textContent = '';
    try {
      const data = await api.request<{tools?: SettingsTool[]; mcp?: string[]; media?: {types:MediaType[]}[]}>('GET','/api/studio');
      if (!root.isConnected) return;
      if (!data.tools && !mcp) notice.textContent = t('Il server espone solo il catalogo MCP. Aggiorna il coordinatore.',
        'This server only provides the MCP catalogue. Update the coordinator.');
      populate(data.tools ?? (data.mcp ?? []).map(name => ({kind:'mcp',name,required:[],optional:[]})), data.media);
    } catch {
      if (!root.isConnected) return;
      populate([]);
      if (!entries.size) matches.textContent = '';
      notice.textContent = mcp ? t('Elenco MCP non disponibile. Riprova con Aggiorna.', 'MCP list unavailable. Try Refresh.')
        : t('Elenco strumenti non disponibile. Riprova con Aggiorna.', 'Tool list unavailable. Try Refresh.');
    } finally {
      refresh.disabled = search.disabled = false;
      if (filter) filter.disabled = false;
    }
  }
  refresh.onclick = load;
  search.oninput = update;
  if (filter) filter.onchange = update;
  void load();
}
