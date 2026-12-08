import { groups, topics, type Copy, type GuideImage, type ManualDestination } from './manual-topics.ts';
declare const __YED1Z_MANUAL_API__: Record<string, { description: string; rc2: boolean }>;
export type { ManualDestination } from './manual-topics.ts';

type Callout = readonly [x: number, y: number, label: Copy];
const callouts: Record<GuideImage, Callout[]> = {
  'workbench-rc6': [],
  'server-folders-rc6': [],
  'team-profile-rc6': [],
  'mission-access-rc6': [],
  'task-discussion-rc6': [],
  'project-developers': [[14,40,['Controlla il proprietario e i membri.','Check the owner and members.']], [40,70,['Filtra per nome e seleziona i developer.','Filter by name and select developers.']], [19,92,['Conferma gli inviti selezionati.','Confirm the selected invitations.']]],
  'team-journey': [[14,23,['Seleziona il thread del progetto.','Select a project thread.']], [40,25,['Riprendi il passaggio usando il tuo account.','Continue the handoff with your own account.']], [62,71,['Scrivi una nota per i colleghi.','Write a note for your teammates.']]],
  'task-models': [[10,44,['Scegli i modelli autorizzati a scrivere codice.','Choose the models authorized to write code.']], [9,80,['La ricerca ha un insieme separato di modelli.','Research has its own list of models.']], [81,93,['Salva le autorizzazioni del progetto.','Save project permissions.']]],
  picker: [[86,25,['Cerca il modello o uno dei tag.','Search for a model or tag.']], [48,43,['Controlla quanti account hanno quota verificata, stimata o ignota.','Check how many accounts have observed, estimated or unknown quota.']], [6,96,['Salva il modello anche per le prossime conversazioni del progetto.','Save the model for future conversations in this project.']]],
  quota: [[25,24,['Scegli il modello da configurare.','Choose the model to configure.']], [70,33,['Controlla unità e orario della misura del provider.','Check the units and time of the provider reading.']], [78,59,['Configura priorità, riserva e scadenza della stima.','Set priority, reserve and estimate expiry.']]],
  models: [[24,24,['Cerca per nome, ID, account o capacità.','Search by name, ID, account or capability.']], [84,43,['Aggiorna il catalogo del singolo account.','Refresh this specific account’s catalog.']], [84,85,['Scegli l’azione supportata dalla rotta.','Choose the action supported by this route.']]],
  connections: [[60,25,['Per un account nativo scegli il preset della sua CLI.','For a native account choose the corresponding CLI preset.']], [86,25,['Per i motori sulla rete usa un preset locale.','Select a local preset for engines on your network.']], [29,60,['Aggiungi un account a una connessione esistente.','Add an account to an existing connection.']]],
  workspace: [[62,12,['Verifica il commit e lo stato dei file locali.','Check the commit and the state of local files.']], [45,40,['Seleziona l’identità personale usata da questo progetto.','Select your personal identity for this project.']], [43,62,['Abbina il profilo al servizio Git del remote.','Match the profile to the remote’s Git service.']]],
  agents: [[29,44,['Assegna modello e account al ruolo di sviluppo.','Assign the developer role a model and account.']], [80,38,['Controlla chi effettua la revisione.','Check who is responsible for review.']], [35,82,['Segui un task o apri tutti gli eventi della missione.','Follow a task or open the complete mission history.']]],
  journey: [[48,14,['Apri il dossier con la consegna e le prove registrate.','Open the dossier for delivery and recorded evidence.']], [51,51,['Seleziona un nodo per esaminare il task.','Select a node to inspect its task.']], [37,90,['Il registro ordina gli eventi osservati dal coordinator.','The journal orders the events observed by the coordinator.']]]
};

interface ManualOptions {
  language: 'it' | 'en';
  onNavigate(destination: ManualDestination): void;
  initialTopic?: string;
  version?: string;
}

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

export function renderManual(container: HTMLElement, options: ManualOptions): void {
  const doc = container.ownerDocument;
  const lang = options.language === 'en' ? 1 : 0;
  const rc1 = /^1\.0\.0-rc\.1(?:$|[+-])/.test(options.version ?? '');
  const t = (it: string, en: string) => lang ? en : it;
  const aliases: Record<string, string> = { models: 'catalog', connections: 'api-account', workspace: 'project', git: 'git-account', mission: 'agents' };
  const requested = options.initialTopic ?? 'catalog';
  let active = topics.find(topic => topic.id === (aliases[requested] ?? requested)) ?? topics[0];
  let matches = [...topics];
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function button(label: string, style: string, click: () => void) {
    const result = el('button', style, label); result.type = 'button'; result.addEventListener('click', click); return result;
  }
  const root = el('section', 'product-manual');
  root.setAttribute('aria-label', t('Manuale interattivo', 'Interactive manual'));
  const intro = el('header', 'guide-header');
  const introText = el('div');
  introText.append(el('h2', '', t('Manuale della Control Room', 'Control Room guide')), el('p', '', t('Scegli un’attività o cerca un comando, un modello o un problema.', 'Choose a task or search for a command, model or problem.')));
  const searchField = el('label', 'guide-search');
  const searchLabel = el('span', '', t('Cerca nel manuale', 'Search the guide'));
  const search = el('input');
  search.type = 'search'; search.placeholder = t('Es. Hydrogen, Git, revisore…', 'e.g. Hydrogen, Git, reviewer…'); search.autocomplete = 'off';
  searchField.append(searchLabel, search);
  if (options.version) introText.append(el('small', 'guide-version', t('Coordinator in uso · ', 'Connected coordinator · ') + options.version));
  intro.append(introText, searchField);
  const content = el('div', 'guide-layout');
  const index = el('nav', 'guide-index'); index.setAttribute('aria-label', t('Indice degli argomenti', 'Topic index'));
  const article = el('article', 'guide-article');
  const status = el('p', 'guide-status'); status.setAttribute('role', 'status');
  const narrow = el('details', 'guide-mobile-index');
  const narrowLabel = el('summary', '', t('Indice degli argomenti', 'Topic index'));
  const mobileIndex = el('nav'); mobileIndex.setAttribute('aria-label', t('Argomenti', 'Topics')); narrow.append(narrowLabel, mobileIndex);
  const indexNodes = [index, mobileIndex];
  // The extension rewrites app.js to a webview URI. Resolve its bundled sibling
  // using the actual asset location on either client.
  const app = Array.from(doc.scripts).find(script => /\/app\.js(?:[?#]|$)/.test(script.src));
  const mediaBase = app?.src;
  const assetVersion = app ? new URL(app.src).search : '';
  const selectTopic = (id: string, focus: boolean) => {
    const next = topics.find(topic => topic.id === id);
    if (!next) return;
    active = next;
    narrow.open = false;
    renderIndex();
    renderArticle();
    if (focus) {
      const heading = article.querySelector('h3');
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView?.({ block: 'nearest' });
    }
  };
  function renderIndex(): void {
    for (const nav of indexNodes) {
      nav.replaceChildren();
      for (const group of Object.keys(groups) as Array<keyof typeof groups>) {
        const subset = matches.filter(topic => topic.group === group);
        if (!subset.length) continue;
        const section = el('div', 'guide-index-group');
        section.append(el('h4', '', groups[group][lang]));
        for (const topic of subset) {
          const link = button(topic.title[lang], 'guide-topic', () => selectTopic(topic.id, true));
          link.dataset.topic = topic.id;
          if (active.id === topic.id) link.setAttribute('aria-current', 'page');
          section.append(link);
        }
        nav.append(section);
      }
    }
    const hasQuery = Boolean(search.value.trim());
    status.hidden = !hasQuery;
    status.textContent = matches.length ? t(`${matches.length} argomenti trovati`, `${matches.length} matching topics`) : t('Nessuna corrispondenza. Prova “account”, “Git” o “task”.', 'No matches. Try “account”, “Git” or “task”.');
    if (hasQuery && matches.length && doc.activeElement === search) narrow.open = true;
  }
  function renderArticle(): void {
    article.replaceChildren();
    article.hidden = !matches.length;
    if (!matches.length) return;
    const heading = el('h3', '', active.title[lang]); heading.tabIndex = -1;
    const lead = el('div', 'guide-lead');
    lead.append(el('span', 'guide-section-name', groups[active.group][lang]), heading, el('p', '', active.summary[lang]));
    const action = button(active.action[lang] + ' →', 'button primary guide-action', () => options.onNavigate(active.destination));
    lead.append(action); article.append(lead);
    if (rc1) {
      const limits: Record<string, string> = {
        'api-account': t('Su RC1 verifica l’accesso e aggiorna il catalogo dell’account. La prova integrata di risposta e strumenti sulla scheda della rotta richiede RC2; puoi provare una normale chat HTTP dalla conversazione.', 'On RC1 check sign-in and refresh the account catalog. The route card’s integrated response and tools checks require RC2; you can try an ordinary HTTP chat in the conversation.'),
        routing: t('Su RC1 puoi scegliere le alternative autorizzate e leggere le quote osservate. Le strategie basate sulle stime di costo e caricamento richiedono RC2.', 'On RC1 you can choose permitted alternatives and inspect observed quotas. Routing policies using cost and loading estimates require RC2.'),
        knowledge: t('La lettura della revisione storica di una citazione su richiesta è disponibile in RC2. Sulla RC1 verifica sempre la fonte corrente.', 'Opt-in access to the historical revision of a citation is available on RC2. On RC1 always check the current source.'),
        context: t('Checkpoint versionati, manifest del prompt e sincronizzazione delle bozze fra client richiedono il coordinator RC2.', 'Versioned checkpoints, prompt manifests and cross-client draft sync require an RC2 coordinator.'),
        journey: t('I manifest dei prompt e lo storico paginato del dossier richiedono il coordinator RC2.', 'Prompt manifests and paginated dossier history require an RC2 coordinator.'),
        recovery: t('La quarantena persistente fra progetti e le ricevute del runner v2 richiedono il coordinator RC2 con runner aggiornati.', 'Persistent quarantine across projects and v2 runner receipts require an RC2 coordinator with updated runners.'),
        delivery: t('La verifica per digest dell’artefatto congelato, incluso il controllo di versione per health e rollback, richiede RC2 e una ricetta compatibile.', 'Frozen-artifact digest verification, including version checks on health and rollback, requires RC2 and a compatible deployment recipe.')
      };
      if (limits[active.id]) article.append(el('p', 'guide-compatibility', limits[active.id]));
    }
    const steps = el('ol', 'guide-steps');
    for (const step of active.steps) steps.append(el('li', '', step[lang]));
    article.append(steps);
    if (active.image && active.caption) {
      const figure = el('figure', 'guide-example');
      const img = el('img'); img.loading = 'lazy'; img.decoding = 'async';
      const filename = `guide-${active.image}.${active.image.endsWith('-rc6') ? 'png' : 'webp'}${assetVersion}`;
      img.src = mediaBase ? new URL(filename, mediaBase).href : `/assets/${filename}`;
      img.alt = t('Schermata di esempio. ', 'Example screen. ') + active.caption[lang];
      const enlarge = button(t('Ingrandisci la schermata', 'Enlarge screenshot'), 'guide-zoom', () => {
        const dialog = el('dialog', 'guide-image-dialog');
        dialog.setAttribute('aria-label', active.title[lang]);
        const close = button(t('Chiudi', 'Close'), 'button subtle', () => dialog.close());
        const image = el('img'); image.src = img.src; image.alt = img.alt;
        dialog.append(close, image, el('p', '', img.alt));
        root.append(dialog); dialog.addEventListener('close', () => { dialog.remove(); if (enlarge.isConnected) enlarge.focus(); }, { once: true });
        dialog.showModal(); close.focus();
      });
      enlarge.setAttribute('aria-label', t('Ingrandisci la schermata', 'Enlarge screenshot')); enlarge.replaceChildren(img, el('span', '', t('Ingrandisci', 'Enlarge')));
      const caption = el('figcaption');
      caption.append(el('strong', '', t('Progetto di esempio · interfaccia italiana', 'Sample project · Italian interface')), doc.createTextNode(active.caption[lang]));
      const frame = el('div','guide-frame');
      frame.append(enlarge);
      const guideMarks = el('div','guide-marks');
      const explanation = el('p','guide-mark-text'); explanation.setAttribute('aria-live','polite');
      const points = callouts[active.image];
      points.forEach(([x, y, label], index) => {
        const mark = button(String(index+1), 'guide-mark', () => {
          for (const peer of guideMarks.querySelectorAll('button')) peer.setAttribute('aria-pressed',String(peer===mark));
          explanation.textContent = `${index+1}. ${label[lang]}`;
        });
        mark.setAttribute('aria-label', `${index+1}. ${label[lang]}`);
        mark.setAttribute('aria-pressed', String(index===0));
        mark.style.left = x+'%'; mark.style.top = y+'%'; guideMarks.append(mark);
      });
      if (points.length) {
        explanation.textContent = '1. '+points[0][2][lang];
        frame.append(guideMarks); caption.append(explanation);
      }
      figure.append(frame, caption); article.append(figure);
    }
    const note = el('aside', 'guide-note');
    note.append(el('strong', '', t('Cosa controllare', 'What to check')), el('p', '', active.check[lang]));
    article.append(note);
    const index = matches.indexOf(active);
    if (matches.length > 1) {
      const related = el('nav', 'guide-turn'); related.setAttribute('aria-label', t('Sfoglia gli argomenti', 'Browse topics'));
      for (const [topic, prefix] of [[matches[index - 1], '← '], [matches[index + 1], '→ ']] as const) {
        if (topic) related.append(button(prefix + topic.title[lang], 'button subtle', () => selectTopic(topic.id, true)));
      }
      article.append(related);
    }
  }
  search.addEventListener('input', () => {
    const terms = normalize(search.value).split(/\s+/).filter(Boolean);
    matches = topics.filter(topic => {
      const termsIndex = normalize([topic.id, topic.keywords ?? '', groups[topic.group][lang], topic.title[lang], topic.summary[lang], ...topic.steps.map(step => step[lang]), topic.check[lang]].join(' '));
      return terms.every(term => termsIndex.includes(term));
    });
    if (matches.length && !matches.includes(active)) active = matches[0];
    renderIndex(); renderArticle();
  });
  content.append(index, article); root.append(intro, status, narrow, content);
  const reference = typeof __YED1Z_MANUAL_API__ === 'undefined' ? [] : Object.entries(__YED1Z_MANUAL_API__);
  if (reference.length) {
    const detail = el('details', 'guide-reference');
    detail.append(el('summary', '', t('Riferimento delle API', 'API reference · Italian descriptions')));
    detail.addEventListener('toggle', () => {
      if (!detail.open || detail.childElementCount > 1) return;
      const filter = el('input', 'guide-reference-search');
      filter.type = 'search'; filter.placeholder = t('Cerca metodo, percorso o funzione', 'Find a method, endpoint or feature');
      filter.setAttribute('aria-label', filter.placeholder);
      const count = el('p', 'guide-status'); count.setAttribute('role','status');
      const scope = el('label', 'guide-ref-scope'), showNew = el('input');
      showNew.type = 'checkbox';
      scope.append(showNew, doc.createTextNode(t('Includi le funzioni della RC2', 'Include RC2 features')));
      const rows = el('div', 'guide-reference-list'); rows.tabIndex=0; rows.setAttribute('aria-label',t('Endpoint documentati', 'Documented endpoints'));
      function list(): void {
        const terms = normalize(filter.value).split(/\s+/).filter(Boolean);
        rows.replaceChildren(); let total = 0;
        for (const [method, info] of reference) {
          if (rc1 && info.rc2 && !showNew.checked) continue;
          const item = normalize(method + ' ' + info.description);
          if (!terms.every(term => item.includes(term))) continue;
          total++;
          const row = el('div', 'guide-ref-row');
          row.append(el('code', '', method), el('p', '', (info.rc2 ? 'RC2 · ' : '') + info.description)); rows.append(row);
        }
        count.textContent = t(`${total} endpoint documentati`, `${total} documented endpoints`);
      }
      filter.addEventListener('input', list); showNew.addEventListener('change', list); list();
      detail.append(filter); if (rc1 && reference.some(([, info]) => info.rc2)) detail.append(scope); detail.append(count,rows);
    });
    root.append(detail);
  }
  container.replaceChildren(root);
  renderIndex(); renderArticle();
}
