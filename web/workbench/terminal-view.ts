import type { RunEvent } from '../../src/contracts.ts';
import type { WorkbenchServer, WorkbenchTerminalSession, WorkbenchTerminalSnapshot } from '../../src/workbench-types.ts';
import { ApiError, type ClientApi, type DesktopTerminalTarget } from '../api.ts';
import { createIcon, type IconName } from '../ui/icons.ts';
import { TerminalEmulator } from './terminal-emulator.ts';

interface LiveUiSession {
  session: WorkbenchTerminalSession;
  emulator: TerminalEmulator;
  seq: number;
  writeQueue: Promise<void>;
  ready: boolean;
  gap?: { through: number; tail: string[]; size: number };
  recovering?: boolean;
  inputError?: string;
  idleWarning?: boolean;
  syncError?: string;
  closing?: boolean;
}

function liveSession(session: WorkbenchTerminalSession): LiveUiSession {
  return { session, emulator: new TerminalEmulator(session.cols, session.rows), seq: 0, writeQueue: Promise.resolve(), ready: false };
}

export interface TerminalViewOptions {
  api: ClientApi;
  doc: Document;
  t: (it: string, en: string) => string;
  copy: (text: string) => Promise<void>;
  serverName?: (serverId: string) => string | undefined;
  desktopTarget?: () => DesktopTerminalTarget | undefined;
  openTerminalView: () => void;
}

export interface TerminalController {
  readonly element: HTMLElement;
  setHandoff(card?: HTMLElement): void;
  renderSidebar(container: HTMLElement, server: WorkbenchServer | undefined, canOpenTerminal: boolean, activePath?: string): void;
  openSession(serverId: string, path?: string, serverLabel?: string, relativePath?: string): Promise<void>;
  selectSession(sessionId: string): Promise<void>;
  closeSession(sessionId: string): Promise<void>;
  handleEvent(event: RunEvent): void;
  syncVisible(visible: boolean, server?: WorkbenchServer, canOpen?: boolean, activePath?: string): void;
  refreshList(): Promise<void>;
  prepare(): Promise<void>;
  resetUser(): void;
  dispose(): void;
}

function keyToSequence(event: KeyboardEvent, appCursorKeys: boolean): string | undefined {
  if (event.isComposing || event.metaKey) return;
  if (event.ctrlKey && !event.altKey) {
    if (event.shiftKey && event.key.toUpperCase() === 'C') return;
    if (event.shiftKey && event.key.toUpperCase() === 'V') return;
    if (event.key.length === 1) {
      const code = event.key.toUpperCase().charCodeAt(0);
      if (code >= 64 && code <= 95) return String.fromCharCode(code - 64);
    }
    return;
  }
  if (event.altKey && !event.ctrlKey && event.key.length === 1) {
    return '\x1b' + event.key;
  }
  const arrowPrefix = appCursorKeys ? '\x1bO' : '\x1b[';
  switch (event.key) {
    case 'Enter': return '\r';
    case 'Backspace': return '\x7f';
    case 'Tab': return '\t';
    case 'Escape': return '\x1b';
    case 'ArrowUp': return arrowPrefix + 'A';
    case 'ArrowDown': return arrowPrefix + 'B';
    case 'ArrowRight': return arrowPrefix + 'C';
    case 'ArrowLeft': return arrowPrefix + 'D';
    case 'Home': return '\x1b[H';
    case 'End': return '\x1b[F';
    case 'Delete': return '\x1b[3~';
    case 'PageUp': return '\x1b[5~';
    case 'PageDown': return '\x1b[6~';
    case 'Insert': return '\x1b[2~';
    default:
      if (!event.ctrlKey && !event.altKey && event.key.length === 1) return event.key;
      return;
  }
}

export function createTerminalController(options: TerminalViewOptions): TerminalController {
  const { api, doc, t, copy, serverName, desktopTarget, openTerminalView } = options;
  const win = doc.defaultView!;
  const sessions = new Map<string, LiveUiSession>();
  let activeId = '';
  let visible = false;
  let activeServer: Pick<WorkbenchServer,'id'|'kind'|'label'> | undefined;
  let activeDesktop: DesktopTerminalTarget | undefined;
  let activeCanOpen = false;
  let activeServerPath: string | undefined;
  let listRevision = 0;
  let listing: { revision: number; prepare: boolean; done: Promise<void> } | undefined;
  let selectionRevision = 0;
  let openingRevision: number | undefined;
  let sidebarContainer: HTMLElement | undefined;
  let renderScheduled = false;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let focused = false;
  let controlsKey = '';
  let sidebarKey = '';
  let emptyKey = '';
  let lastCols = 100;
  let lastRows = 30;
  let viewError = '';

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label: string, action: () => void, iconName?: IconName, className = 'wb-button') => {
    const node = el('button', className);
    node.type = 'button';
    node.title = label;
    node.setAttribute('aria-label', label);
    if (iconName) node.append(createIcon(doc, iconName));
    node.append(el('span', undefined, label));
    node.addEventListener('click', action);
    return node;
  };

  const element = el('section', 'wb-terminal-page');
  element.setAttribute('aria-label', t('Terminale server', 'Server terminal'));
  const header = el('div', 'wb-terminal-header');
  const statusBanner = el('p', 'wb-terminal-status');
  statusBanner.setAttribute('role', 'status');
  const viewport = el('div', 'wb-terminal-viewport');
  const screen = el('div', 'wb-terminal-screen');
  screen.setAttribute('role', 'log');
  screen.setAttribute('aria-live', 'off');
  const probe = el('span', 'wb-term-probe', 'MMMMMMMMMM');
  probe.setAttribute('aria-hidden', 'true');
  const ime = el('textarea', 'wb-term-ime');
  ime.setAttribute('aria-label', t('Input del terminale', 'Terminal input'));
  ime.setAttribute('autocapitalize', 'off');
  ime.setAttribute('autocomplete', 'off');
  ime.setAttribute('spellcheck', 'false');
  const createMenu = (kind: 'keys' | 'sessions', icon: IconName) => {
    const menu = el('details', `wb-terminal-menu wb-terminal-${kind}`);
    const trigger = el('summary', 'wb-button wb-terminal-menu-trigger');
    trigger.dataset.terminalControl = kind;
    trigger.append(createIcon(doc, icon), createIcon(doc, 'down'));
    const body = el('div', 'wb-terminal-menu-body');
    menu.append(trigger, body);
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !menu.open) return;
      event.preventDefault();
      event.stopPropagation();
      menu.open = false;
      trigger.focus({ preventScroll: true });
    });
    menu.addEventListener('focusout', event => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget as Node)) menu.open = false;
    });
    return {menu, trigger, body};
  };
  const {menu:keyMenu,trigger:keyTrigger,body:quickKeys} = createMenu('keys','keyboard');
  const {menu:sessionsMenu,trigger:sessionsTrigger,body:sessionsBody} = createMenu('sessions','layers');
  const closeMenusOutside = (event: PointerEvent) => {
    for (const menu of [keyMenu,sessionsMenu]) {
      if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
    }
  };
  doc.addEventListener('pointerdown', closeMenusOutside);
  viewport.append(probe, screen, ime);
  element.append(header, statusBanner, viewport);

  const inContext = (serverId: string, cwd: string) => {
    if (!activeCanOpen || serverId !== activeServer?.id || !activeServerPath) return false;
    const sep = activeDesktop && /^[A-Za-z]:\\/.test(activeServerPath) ? '\\' : '/';
    const root = activeServerPath.endsWith(sep) ? activeServerPath : activeServerPath + sep;
    return cwd === activeServerPath || cwd.startsWith(root);
  };
  const contextSessions = () => [...sessions.values()].filter(({ session }) => inContext(session.serverId, session.cwd));
  const displayName = (id: string, label: string) => serverName?.(id) ?? label;
  const sessionLabels = (available: LiveUiSession[]) => available.map(({session,closing}) => [
    session.id, displayName(session.serverId,session.serverLabel), session.cwd, session.status, !!closing,
  ]);
  const focusedControl = (container: HTMLElement) => container.contains(doc.activeElement)
    ? (doc.activeElement as HTMLElement).dataset.terminalControl : undefined;
  const restoreControl = (container: HTMLElement, previous: string | undefined, fallback?: HTMLElement | null) => {
    if (!previous) return;
    const control = [...container.querySelectorAll<HTMLElement>('[data-terminal-control]')]
      .find(node => node.dataset.terminalControl === previous && !node.hasAttribute('disabled'));
    (control ?? fallback)?.focus({ preventScroll: true });
  };
  const activeEntry = () => {
    const entry = sessions.get(activeId);
    return entry && inContext(entry.session.serverId, entry.session.cwd) ? entry : undefined;
  };
  const bind = (id: string) => {
    ++selectionRevision;
    activeId = id;
    const entry = sessions.get(id);
    if (entry) entry.ready = false;
    ime.value = '';
    ime.blur();
  };
  const setContext = (server: WorkbenchServer | undefined, canOpen: boolean, path?: string) => {
    const local = !server && api.native && api.desktopPty ? desktopTarget?.() : undefined;
    const destination = local ? {id:'desktop',label:t('Questo PC','This computer'),kind:'local' as const} : server;
    const directory = local?.path ?? path ?? server?.defaultPath ?? server?.rootPath;
    const enabled = !!local || canOpen;
    // Two chats can have exactly the same cwd. A local PTY belongs to its original target.
    const changed = local?.choiceId !== activeDesktop?.choiceId || local?.conversationId !== activeDesktop?.conversationId ||
      local?.userId !== activeDesktop?.userId || local?.path !== activeDesktop?.path;
    if (changed || destination?.id !== activeServer?.id || directory !== activeServerPath || enabled !== activeCanOpen) {
      ++listRevision;
      if (changed) sessions.clear();
      bind('');
      viewError = '';
    }
    activeDesktop = local;
    activeServer = destination;
    activeCanOpen = enabled;
    activeServerPath = directory;
  };
  const writable = (entry: LiveUiSession) => visible && entry === activeEntry() && entry.ready && !entry.closing &&
    !entry.inputError && !entry.syncError && !entry.gap && entry.session.status === 'running';

  const measureGrid = () => {
    const rect = viewport.getBoundingClientRect();
    const probeRect = probe.getBoundingClientRect();
    const charW = probeRect.width > 0 ? probeRect.width / 10 : 8;
    const charH = probeRect.height > 0 ? probeRect.height : 17;
    if (rect.width > 40 && rect.height > 40) {
      lastCols = Math.max(24, Math.min(240, Math.floor((rect.width - 20) / charW)));
      lastRows = Math.max(8, Math.min(100, Math.floor((rect.height - 16) / charH)));
    }
    return { cols: lastCols, rows: lastRows };
  };

  const sendInput = (sessionId: string, data: string) => {
    const entry = sessions.get(sessionId);
    if (!entry || !writable(entry) || !data) return;
    const selection = selectionRevision;
    entry.writeQueue = entry.writeQueue.then(async () => {
      // Discard the whole unsent suffix (including Enter) on failure or context change.
      // Only a successful explicit reconnect can resume input, never a background refresh.
      if (entry.inputError || entry.session.status !== 'running') return;
      if (selection !== selectionRevision || !writable(entry)) {
        entry.inputError = t('Invio interrotto.', 'Input interrupted.');
      } else {
        try {
          entry.idleWarning=false;
          if (activeDesktop) await api.desktopPty!(activeDesktop,{action:'input',sessionId,data});
          else await api.request('POST', `/api/workbench/terminals/${encodeURIComponent(sessionId)}/input`, { data });
          return;
        } catch (reason) {
          entry.inputError = reason instanceof Error ? reason.message : String(reason);
        }
      }
      scheduleRender();
    });
  };

  const requestResize = () => {
    const current = activeEntry();
    if (!current || current.session.status !== 'running' || !visible) return;
    const { cols, rows } = measureGrid();
    if (cols === current.session.cols && rows === current.session.rows) return;
    current.idleWarning=false;
    current.session.cols = cols;
    current.session.rows = rows;
    current.emulator.resize(cols, rows);
    scheduleRender();
    const sessionId = current.session.id;
    const resized = activeDesktop
      ? api.desktopPty!(activeDesktop,{action:'resize',sessionId,cols,rows})
      : api.request('POST', `/api/workbench/terminals/${encodeURIComponent(sessionId)}/resize`, {cols, rows});
    void resized.catch(() => {});
  };

  const scheduleResize = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resizeTimer = undefined; requestResize(); }, 150);
  };

  let resizeObserver: ResizeObserver | undefined;
  if (typeof win.ResizeObserver === 'function') {
    resizeObserver = new win.ResizeObserver(() => { if (visible) scheduleResize(); });
    resizeObserver.observe(viewport);
  }

  quickKeys.classList.add('wb-terminal-quickkeys');
  const keyButtons = ([
    ['Tab','\t','Tab','Tab'], ['Ctrl+C','\x03','Ctrl+C','Ctrl+C'], ['Esc','\x1b','Esc','Esc'],
    ['↑','\x1b[A','Freccia su','Up arrow'], ['↓','\x1b[B','Freccia giù','Down arrow'],
    ['←','\x1b[D','Freccia sinistra','Left arrow'], ['→','\x1b[C','Freccia destra','Right arrow'],
  ] as const).map(([label,seq,it,en]) => {
    const key = button(t(it,en), () => {
      const current = activeEntry();
      if (!current || !writable(current)) return;
      keyMenu.open = false;
      sendInput(current.session.id, current.emulator.appCursorKeys ? seq.replace('[', 'O') : seq);
      ime.focus({ preventScroll: true });
    }, undefined, 'wb-button wb-term-key');
    key.dataset.terminalControl = label;
    key.replaceChildren(el('kbd',undefined,label));
    quickKeys.append(key);
    return {key,it,en};
  });

  viewport.addEventListener('mouseup', () => {
    const selection = win.getSelection?.()?.toString() ?? '';
    if (!selection) ime.focus({ preventScroll: true });
  });
  ime.addEventListener('focus', () => { focused = true; scheduleRender(); });
  ime.addEventListener('blur', () => { focused = false; scheduleRender(); });
  ime.addEventListener('keydown', event => {
    const current = activeEntry();
    if (!current || current.session.status !== 'running') return;
    if (event.ctrlKey && !event.altKey && (event.key.toUpperCase() === 'C' || (event.shiftKey && event.key.toUpperCase() === 'C'))) {
      const selected = win.getSelection?.()?.toString() ?? '';
      if (selected || event.shiftKey) {
        if (selected) { event.preventDefault(); void copy(selected); }
        return;
      }
    }
    const seq = keyToSequence(event, current.emulator.appCursorKeys);
    if (seq !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      sendInput(current.session.id, seq);
    }
  });
  ime.addEventListener('input', () => {
    const value = ime.value;
    if (!value) return;
    ime.value = '';
    const current = activeEntry();
    if (current && current.session.status === 'running') sendInput(current.session.id, value);
  });
  ime.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    const current = activeEntry();
    if (!current || current.session.status !== 'running') return;
    const payload = current.emulator.bracketedPaste ? `\x1b[200~${text}\x1b[201~` : text;
    sendInput(current.session.id, payload);
  });

  function sessionList(available: LiveUiSession[]) {
    const list = el('div', 'wb-terminal-sidebar-list');
    list.setAttribute('role','group');
    list.setAttribute('aria-label',t('Sessioni terminale','Terminal sessions'));
    for (const item of available) {
      const { id,serverId,serverLabel,cwd } = item.session;
      const name = displayName(serverId,serverLabel);
      const separator = activeDesktop && /^[A-Za-z]:\\/.test(cwd) ? '\\' : '/';
      const folder = cwd === activeServerPath ? cwd.split(separator).filter(Boolean).at(-1) || '/' : cwd.slice((activeServerPath ?? '').length + 1);
      const sameFolder = available.filter(({session}) => session.cwd === cwd);
      const suffix = sameFolder.length > 1 ? ` · ${sameFolder.indexOf(item) + 1}` : '';
      const title = `${name} · ${cwd}${suffix}`;
      const row = el('div', 'wb-terminal-sidebar-row');
      const select = button(folder + suffix, () => { void selectSession(id); }, 'terminal', 'wb-button wb-terminal-session-choice');
      select.dataset.terminalSession = id;
      select.dataset.terminalControl = 'select:' + id;
      select.title = title;
      select.setAttribute('aria-label',title);
      if (id === activeId) select.setAttribute('aria-current','true');
      select.disabled = !!item.closing;
      const close = button(t('Chiudi sessione', 'Close session'), () => { void closeSession(id); }, 'close', 'wb-button wb-icon-button');
      close.dataset.terminalControl = 'close:' + id;
      close.title += ` · ${title}`;
      close.setAttribute('aria-description',title);
      close.disabled = !!item.closing;
      row.append(select, close);
      list.append(row);
    }
    return list;
  }

  function desktopLaunch(target: DesktopTerminalTarget, compact: boolean) {
    const launch = button(t('Apri terminale in VS Code', 'Open terminal in VS Code'), () => {
      if (!launch.isConnected || desktopTarget?.() !== target || !api.openDesktopTerminal) return;
      launch.disabled = true;
      const container = launch.parentElement!;
      container.parentElement?.querySelector('.wb-terminal-native-error')?.remove();
      void api.openDesktopTerminal(target).catch(reason => {
        if (!launch.isConnected || desktopTarget?.() !== target) return;
        const error = el('p', 'wb-error wb-terminal-native-error', reason instanceof Error ? reason.message : String(reason));
        error.setAttribute('role','alert');
        container.after(error);
      }).finally(() => { launch.disabled = false; });
    }, 'terminal', 'wb-button wb-terminal-native-open ' + (compact ? 'wb-terminal-sidebar-open' : 'primary'));
    if (compact) launch.querySelector('span')!.textContent = t('Apri', 'Open');
    launch.dataset.terminalControl = 'new';
    launch.title += ' · ' + target.path;
    return launch;
  }

  function renderControls(current: LiveUiSession | undefined, available: LiveUiSession[], enabled: boolean) {
    const desktop = desktopTarget?.();
    const serverLabel = activeServer && displayName(activeServer.id,activeServer.label);
    const opening = openingRevision === selectionRevision;
    const key = JSON.stringify([doc.documentElement.lang, activeServer?.id, serverLabel, activeServerPath,
      desktop, activeCanOpen, activeId, enabled, opening, current?.session.kind, sessionLabels(available)]);
    if (key === controlsKey) return;
    controlsKey = key;
    const keyFocus = focusedControl(header);

    const serverInfo = el('div', 'wb-terminal-server-info');
    if (activeServer || desktop) {
      const name = desktop ? t('Questo PC','This computer') : current ? displayName(current.session.serverId,current.session.serverLabel) : serverLabel!;
      const badge = el('span', 'wb-terminal-badge', name);
      badge.title = name;
      const kind = current?.session.kind ?? activeServer?.kind;
      const machine = el('span','wb-terminal-machine');
      machine.append(badge,el('span', 'wb-terminal-kind', kind === 'ssh' ? 'SSH' : t('Locale', 'Local')));
      const path = current?.session.cwd ?? desktop?.path ?? activeServerPath;
      const location = el('span', 'wb-terminal-location');
      if (path) {
        location.title = t('Cartella iniziale', 'Starting folder') + ' · ' + path;
        location.append(createIcon(doc,'folder'), el('code','wb-terminal-cwd',path));
      }
      serverInfo.append(machine,location);
      if (current) serverInfo.append(el('span', `wb-terminal-state ${enabled ? 'running' : 'closed'}`, current.session.status === 'closed'
        ? t('Chiuso','Closed') : enabled ? t('Connesso','Connected') : t('Input sospeso','Input paused')));
    } else {
      serverInfo.append(el('span', 'wb-terminal-kind', t('Nessun server selezionato', 'No server selected')));
    }

    const actions = el('div', 'wb-terminal-actions');
    const toolbarButton = (id: string, label: string, action: () => void, icon: IconName, className = '') => {
      const control = button(label,action,icon,'wb-button wb-icon-button' + className);
      control.dataset.terminalControl = id;
      return control;
    };
    if (available.length && activeServer && activeCanOpen && activeServerPath) {
      const server = activeServer, path = activeServerPath;
      const launch = toolbarButton('new', t('Nuovo terminale', 'New terminal'), () => { void openSession(server.id, path); }, 'plus', ' wb-terminal-hidden-with-sidebar');
      launch.title += ` · ${serverLabel} · ${path}`;
      launch.disabled = opening;
      sessionsTrigger.title = t('Sessioni terminale','Terminal sessions');
      sessionsTrigger.setAttribute('aria-label',sessionsTrigger.title);
      sessionsBody.replaceChildren(sessionList(available));
      if(current) {
        const transcript=()=>Array.from(screen.children,line=>line.textContent?.trimEnd()).join('\n').trimEnd();
        sessionsBody.append(button(t('Copia log disponibile','Copy available log'),()=>{
          sessionsMenu.open=false;
          if(current===activeEntry()) void copy(transcript());
        }, 'copy'));
        if(!api.native || api.saveFile) sessionsBody.append(button(t('Salva log disponibile…','Save available log…'),()=>{
          sessionsMenu.open=false;
          if(current!==activeEntry()) return;
          const name='terminal.txt', text=transcript();
          if(api.native) void api.saveFile!(name,text,'text/plain').catch(()=>{
            if(current===activeEntry()) {viewError=t('Log non salvato.','Log not saved.');scheduleRender();}
          });
          else {
            const link=doc.createElement('a');
            const url=URL.createObjectURL(new Blob([text],{type:'text/plain'}));
            link.href=url; link.download=name; link.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
          }
        },'download'));
      }
      actions.append(launch,sessionsMenu);
    } else {
      sessionsMenu.open = false;
      sessionsBody.replaceChildren();
    }
    if (current) {
      keyTrigger.title = t('Tasti rapidi','Quick keys');
      keyTrigger.setAttribute('aria-label',keyTrigger.title);
      for (const {key,it,en} of keyButtons) {
        key.title = t(it,en);
        key.setAttribute('aria-label',key.title);
      }
      actions.append(
        keyMenu,
        toolbarButton('path', t('Copia percorso iniziale', 'Copy starting path'), () => { void copy(current.session.cwd); }, 'copy'),
        toolbarButton('clear', t('Pulisci', 'Clear'), () => { current.emulator.clear(); scheduleRender(); ime.focus({ preventScroll: true }); }, 'trash'),
        toolbarButton('reconnect', t('Riconnetti', 'Reconnect'), () => { void syncSnapshot(current.session.id, true); }, 'refresh'),
      );
    }
    header.replaceChildren(serverInfo, actions);
    restoreControl(header, keyFocus, sessionsTrigger.isConnected ? sessionsTrigger : keyTrigger.isConnected ? keyTrigger : null);
  }

  function renderMain() {
    renderScheduled = false;
    if (disposed) return;
    const desktop = desktopTarget?.();
    element.setAttribute('aria-label', desktop ? t('Terminale locale','Local terminal') : t('Terminale server','Server terminal'));
    const current = activeEntry();
    const available = contextSessions();
    const returnToOpen = !available.length && !!focusedControl(header);
    const enabled = !!current && writable(current);
    ime.disabled = !enabled;
    for (const {key} of keyButtons) key.disabled = !enabled;
    renderControls(current, available, enabled);

    const inputNotice = current?.inputError && current.session.status === 'running' ? t(
      'Alcuni tasti potrebbero mancare. Seleziona Riconnetti e verifica la riga prima di continuare.',
      'Some input may be missing. Select Reconnect and check the command line before continuing.',
    ) : '';
    const idleNotice=current?.session.closeReason==='idle' ? t('Chiuso dopo 30 minuti di inattività.','Closed after 30 minutes of inactivity.')
      : current?.idleWarning && current.session.status==='running' ? t('Chiusura per inattività fra 2 minuti. Puoi copiare il log dal menu Sessioni.', 'Closing in 2 minutes due to inactivity. Copy the log from Sessions.') : '';
    statusBanner.textContent = [viewError, idleNotice, inputNotice, current?.inputError, current?.syncError,
      current?.gap && !current.syncError ? t('Recupero output…', 'Restoring output…') : ''].filter(Boolean).join(' ');
    statusBanner.hidden = !statusBanner.textContent;

    if (!current) {
      keyMenu.open = false;
      viewport.hidden = true;
      screen.replaceChildren();
      const name = activeServer && displayName(activeServer.id,activeServer.label);
      const opening = openingRevision === selectionRevision;
      const key = JSON.stringify([doc.documentElement.lang,desktop,activeServer?.id,name,activeServerPath,activeCanOpen,opening,!!available.length,!!viewError]);
      if (key === emptyKey) return;
      emptyKey = key;
      const empty = el('div', 'wb-terminal-empty');
      empty.id = 'wb-terminal-empty';
      empty.append(el('p', undefined, desktop && !activeDesktop
        ? t('Gestisci le sessioni nel pannello Terminale di VS Code.', 'Manage sessions in the VS Code Terminal panel.')
        : activeServer && activeCanOpen
        ? available.length ? t('Seleziona una sessione.','Select a session.') : t('Nessuna sessione aperta.', 'No open sessions.')
        : t('Seleziona un server con accesso developer per aprire il terminale.', 'Select a server with developer access to open a terminal.')));
      if (activeServer && activeCanOpen && activeServerPath) {
        const server = activeServer, path = activeServerPath;
        const launch = button(t(`Apri terminale su ${name}`, `Open terminal on ${name}`), () => {
          void openSession(server.id, path);
        }, 'terminal', 'wb-button primary');
        launch.querySelector('span')!.textContent = t('Apri terminale','Open terminal');
        launch.disabled = opening;
        launch.dataset.openTerminal = activeServer.id;
        empty.append(launch);
      }
      if (desktop && api.openDesktopTerminal && (!activeDesktop || viewError)) empty.append(desktopLaunch(desktop, false));
      element.querySelector('.wb-terminal-native-error')?.remove();
      element.querySelector('#wb-terminal-empty')?.remove();
      statusBanner.after(empty);
      if (returnToOpen) empty.querySelector('button')?.focus({ preventScroll: true });
      return;
    }

    element.querySelector('.wb-terminal-native-error')?.remove();
    element.querySelector('#wb-terminal-empty')?.remove();
    emptyKey = '';
    viewport.hidden = false;
    const atBottom = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 28;
    current.emulator.renderInto(screen, doc, focused);
    if (atBottom) screen.scrollTop = screen.scrollHeight;
  }

  function scheduleRender() {
    if (disposed || renderScheduled) return;
    renderScheduled = true;
    const raf = typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame.bind(win) : (cb: () => void) => setTimeout(cb, 0);
    raf(() => {
      renderMain();
      renderSidebarList();
    });
  }

  function renderSidebarList() {
    if (!sidebarContainer || !sidebarContainer.isConnected) return;
    const available = contextSessions();
    const desktop = desktopTarget?.();
    const server = activeServer, path = desktop?.path ?? activeServerPath;
    const opening = openingRevision === selectionRevision;
    const serverLabel = server && displayName(server.id,server.label);
    const key = JSON.stringify([doc.documentElement.lang,desktop,server?.id,serverLabel,path,activeCanOpen,
      activeId,opening,!!viewError,sessionLabels(available)]);
    if (key === sidebarKey) return;
    sidebarKey = key;
    const keyFocus = focusedControl(sidebarContainer);
    const rows = doc.createDocumentFragment();
    const toolbar = el('div', 'wb-panel-toolbar wb-terminal-sidebar-toolbar');
    if (server || desktop) {
      const location = el('span', 'wb-terminal-location');
      location.title = path ?? serverLabel ?? '';
      location.append(createIcon(doc,'folder'),el('code', 'wb-terminal-sidebar-path', location.title));
      toolbar.append(location);
    }
    if (desktop && !activeDesktop) toolbar.append(desktopLaunch(desktop, true));
    else if (server && activeCanOpen && path) {
      const launch = button(available.length ? t('Nuovo terminale', 'New terminal') : t('Apri terminale', 'Open terminal'), () => {
        void openSession(server.id, path);
      }, available.length ? 'plus' : 'terminal', 'wb-button ' + (available.length ? 'wb-icon-button' : 'wb-terminal-sidebar-open'));
      if (!available.length) launch.querySelector('span')!.textContent = t('Apri', 'Open');
      launch.dataset.terminalControl = 'new';
      launch.disabled = opening;
      toolbar.append(launch);
    }
    if (activeCanOpen && (available.length || viewError)) {
      const refresh = button(t('Aggiorna sessioni', 'Refresh sessions'), () => { void refreshList(); }, 'refresh', 'wb-button wb-icon-button');
      refresh.dataset.terminalControl = 'refresh';
      refresh.disabled = opening;
      toolbar.append(refresh);
    }
    if (toolbar.childElementCount) rows.append(toolbar);

    if (available.length) rows.append(sessionList(available));
    else if (desktop && !activeDesktop) rows.append(el('p', 'wb-help', t('Le sessioni si aprono nel terminale di VS Code.', 'Sessions open in the VS Code terminal.')));
    else if (!server) rows.append(el('p', 'wb-help', t('Seleziona un server.', 'Choose a server.')));
    else if (!path) rows.append(el('p', 'wb-help', t('Cartella iniziale non disponibile.', 'Starting folder unavailable.')));
    else if (!activeCanOpen) rows.append(el('p', 'wb-help', t('Serve l’accesso developer.', 'Developer access required.')));
    sidebarContainer.replaceChildren(rows);
    restoreControl(sidebarContainer, keyFocus, sidebarContainer.querySelector<HTMLElement>('[data-terminal-session]:not(:disabled), [data-terminal-control="new"]:not(:disabled)'));
  }

  async function syncSnapshot(sessionId: string, reconnect = false): Promise<void> {
    const entry = sessions.get(sessionId);
    if (!entry || entry !== activeEntry()) return;
    const selection = selectionRevision;
    const current = () => !disposed && selection === selectionRevision && entry === activeEntry();
    if (reconnect) {
      entry.ready = false;
      scheduleRender();
      await entry.writeQueue;
      if (!current()) return;
    }
    try {
      const snap = activeDesktop
        ? await api.desktopPty!<WorkbenchTerminalSnapshot>(activeDesktop,{action:'snapshot',sessionId})
        : await api.request<WorkbenchTerminalSnapshot>('GET', `/api/workbench/terminals/${encodeURIComponent(sessionId)}`);
      if (!current()) return;
      if (snap.id !== sessionId || snap.serverId !== entry.session.serverId || snap.cwd !== entry.session.cwd) {
        throw new Error(t('Destinazione del terminale cambiata. Aggiorna le sessioni.', 'Terminal destination changed. Refresh sessions.'));
      }
      if (entry.session.status === 'closed' && snap.status !== 'closed') return;
      if (entry.gap && snap.seq < entry.gap.through) {
        throw new Error(t('Output incompleto. Seleziona Riconnetti.', 'Incomplete output. Select Reconnect.'));
      }
      // Never roll back later contiguous events. A reconnect also rebuilds the
      // parser when the snapshot has the same sequence as the last event.
      if (snap.seq >= entry.seq && (reconnect || !entry.ready || snap.seq > entry.seq || entry.gap)) {
        const tail = entry.gap?.tail.slice(snap.seq - entry.gap.through) ?? [];
        entry.session = snap;
        entry.emulator = new TerminalEmulator(snap.cols, snap.rows);
        if (snap.buffer) entry.emulator.write(snap.buffer);
        for (const chunk of tail) entry.emulator.write(chunk);
        entry.seq = snap.seq + tail.length;
        entry.gap = undefined;
      }
      entry.ready = true;
      entry.syncError = undefined;
      if (reconnect) {
        entry.inputError = undefined;
        viewError = '';
      }
      ime.disabled = !writable(entry);
      scheduleRender();
    } catch (reason) {
      if (!current()) return;
      entry.syncError = reason instanceof Error ? reason.message : String(reason);
      scheduleRender();
    }
  }

  function refreshList(prepare = false): Promise<void> {
    if (listing?.revision === listRevision) {
      listing.prepare ||= prepare;
      return listing.done;
    }
    const task = {revision: ++listRevision, prepare, done: Promise.resolve()};
    listing = task;
    task.done = readList(task).finally(() => { if (listing === task) listing = undefined; });
    return task.done;
  }

  async function readList(task: {revision: number; prepare: boolean}): Promise<void> {
    if (!activeCanOpen || !activeServer || !activeServerPath || openingRevision === selectionRevision) return;
    const request = task.revision;
    try {
      const result = activeDesktop
        ? await api.desktopPty!<{ sessions: WorkbenchTerminalSession[] }>(activeDesktop,{action:'list'})
        : await api.request<{ sessions: WorkbenchTerminalSession[] }>('GET', '/api/workbench/terminals');
      if (disposed || request !== listRevision) return;
      const incoming = new Set(result.sessions.map(item => item.id));
      for (const id of sessions.keys()) {
        if (!incoming.has(id)) sessions.delete(id);
      }
      for (const item of result.sessions) {
        const existing = sessions.get(item.id);
        if (!existing) sessions.set(item.id, liveSession(item));
        else if (existing.session.status !== 'closed') existing.session = item;
      }
      // Only resume the exact selected starting directory. Child folders require
      // explicit selection through their tab or "Open terminal here".
      if (!activeEntry() || task.prepare && activeEntry()?.session.status === 'closed') {
        const match = result.sessions.findLast(item => item.status === 'running' &&
          item.serverId === activeServer?.id && item.cwd === activeServerPath);
        bind(match?.id ?? '');
      }
      viewError = '';
      scheduleRender();
      if (activeId) await syncSnapshot(activeId);
      else if (task.prepare) await openSession(activeServer.id, activeServerPath, undefined, undefined, true);
    } catch (reason) {
      if (disposed || request !== listRevision) return;
      viewError = reason instanceof Error ? reason.message : String(reason);
      bind('');
      scheduleRender();
    }
  }

  async function openSession(serverId: string, path = activeServerPath, _serverLabel?: string, relativePath?: string, prepare = false): Promise<void> {
    if (!path || !inContext(serverId, path) || openingRevision === selectionRevision) return;
    sessionsMenu.open = false;
    viewError = '';
    if (!prepare) openTerminalView();
    if (!inContext(serverId, path)) return;
    ++listRevision;
    bind('');
    scheduleRender();
    const selection = selectionRevision;
    openingRevision = selection;
    const { cols, rows } = measureGrid();
    try {
      const reuse = prepare ? {reuse:true as const} : {};
      const created = activeDesktop
        ? await api.desktopPty!<WorkbenchTerminalSession>(activeDesktop,{action:'open',relativePath,cols,rows,...reuse})
        : await api.request<WorkbenchTerminalSession>('POST', `/api/workbench/servers/${encodeURIComponent(serverId)}/terminals`, {path,cols,rows,...reuse});
      if (disposed || selection !== selectionRevision) return;
      const expected = activeDesktop && relativePath && relativePath !== '.'
        ? [path.replace(/[\\/]$/, ''),...relativePath.split('/')].join(/^[A-Za-z]:\\/.test(path) ? '\\' : '/') : path;
      if (created.serverId !== serverId || created.cwd !== expected || !inContext(serverId,created.cwd)) {
        throw new Error(t('Destinazione del terminale cambiata. Aggiorna le sessioni.', 'Terminal destination changed. Refresh sessions.'));
      }
      sessions.set(created.id, liveSession(created));
      bind(created.id);
      scheduleRender();
      await syncSnapshot(created.id);
      if (visible && activeId === created.id) {
        scheduleResize();
        if (!prepare) ime.focus({ preventScroll: true });
      }
    } catch (reason) {
      if (disposed || selection !== selectionRevision) return;
      viewError = reason instanceof Error ? reason.message : String(reason);
      scheduleRender();
    } finally {
      if (openingRevision === selection) openingRevision = undefined;
      scheduleRender();
    }
  }

  async function selectSession(sessionId: string): Promise<void> {
    const item = sessions.get(sessionId);
    if (!item || !inContext(item.session.serverId, item.session.cwd)) return;
    if (sessionsMenu.open && sessionsMenu.contains(doc.activeElement)) sessionsTrigger.focus({ preventScroll: true });
    sessionsMenu.open = false;
    openTerminalView();
    if (!inContext(item.session.serverId, item.session.cwd)) return;
    ++listRevision;
    bind(sessionId);
    scheduleRender();
    await syncSnapshot(sessionId);
    if (visible && activeId === sessionId) ime.focus({ preventScroll: true });
  }

  async function closeSession(sessionId: string): Promise<void> {
    const entry = sessions.get(sessionId);
    if (!entry || entry.closing || !inContext(entry.session.serverId, entry.session.cwd)) return;
    entry.closing = true;
    ++listRevision;
    scheduleRender();
    try {
      if (activeDesktop) await api.desktopPty!(activeDesktop,{action:'close',sessionId});
      else await api.request('DELETE', `/api/workbench/terminals/${encodeURIComponent(sessionId)}`);
    } catch (reason) {
      if (!(reason instanceof ApiError && reason.status === 404)) {
        entry.closing = false;
        entry.inputError = t('Chiusura non confermata.', 'Close not confirmed.');
        if (sessions.get(sessionId) === entry && inContext(entry.session.serverId, entry.session.cwd)) {
          viewError = reason instanceof Error ? reason.message : String(reason);
          scheduleRender();
        }
        return;
      }
    }
    if (sessions.get(sessionId) !== entry) return;
    ++listRevision;
    sessions.delete(sessionId);
    if (activeId === sessionId) bind('');
    scheduleRender();
  }

  function handleEvent(event: RunEvent): void {
    const data = event.data as { sessionId?: unknown; seq?: unknown; chunk?: unknown; exitCode?: unknown; signal?: unknown; closeReason?:unknown } | undefined;
    if (!data || typeof data.sessionId !== 'string') return;
    const entry = sessions.get(data.sessionId);
    if (!entry) return;
    if(event.type==='terminal.idle') { entry.idleWarning=true; scheduleRender(); return; }
    if (event.type === 'terminal.output' && typeof data.chunk === 'string' && typeof data.seq === 'number') {
      if (data.seq <= entry.seq) return;
      entry.idleWarning=false;
      if (entry.gap || data.seq !== entry.seq + 1) {
        // Live chunks can overtake the HTTP response. Keep a bounded contiguous
        // tail and replay only the part newer than the returned snapshot.
        const gap = entry.gap;
        if (gap && data.seq <= gap.through + gap.tail.length) return;
        if (gap && data.seq === gap.through + gap.tail.length + 1 && gap.tail.length < 128 && gap.size + data.chunk.length <= 256 * 1024) {
          gap.tail.push(data.chunk);
          gap.size += data.chunk.length;
        } else entry.gap = {through: data.seq, tail: [], size: 0};
        if (visible && entry === activeEntry() && !entry.recovering && !entry.syncError) {
          entry.recovering = true;
          void syncSnapshot(data.sessionId).finally(() => { entry.recovering = false; });
        }
        scheduleRender();
        return;
      }
      entry.seq = data.seq;
      entry.emulator.write(data.chunk);
      scheduleRender();
    } else if (event.type === 'terminal.closed') {
      entry.session.status = 'closed';
      if(data.closeReason==='idle') entry.session.closeReason='idle';
      entry.session.exitCode = typeof data.exitCode === 'number' || data.exitCode === null ? data.exitCode : undefined;
      entry.session.signal = typeof data.signal === 'string' || data.signal === null ? data.signal : undefined;
      const code = entry.session.exitCode ?? entry.session.signal ?? 0;
      entry.emulator.write(`\r\n[${t('Sessione chiusa', 'Session closed')} (${code})]\r\n`);
      scheduleRender();
    }
  }

  const unsubscribe = api.onDesktopTerminal?.(event => { if (activeDesktop) handleEvent(event); });
  return {
    element,
    setHandoff(card) {
      // Preserve the actual viewport and its listeners when the selected host changes.
      if (card && element.firstElementChild !== card) element.replaceChildren(card);
      else if (!card && element.firstElementChild !== header) element.replaceChildren(header,statusBanner,viewport);
    },
    renderSidebar(container, server, canOpenTerminal, activePath) {
      // The host panel is shared with Explorer. Only redraw our own connected subtree.
      sidebarContainer = el('div', 'wb-terminal-sidebar');
      sidebarKey = '';
      container.replaceChildren(sidebarContainer);
      setContext(server, canOpenTerminal, activePath);
      renderSidebarList();
    },
    openSession,
    selectSession,
    closeSession,
    handleEvent(event) { if (!activeDesktop) handleEvent(event); },
    syncVisible(isVisible, server, canOpen = false, activePath) {
      const wasVisible = visible, previous = selectionRevision;
      if (visible && !isVisible) {
        ++selectionRevision;
        ++listRevision;
        ime.blur();
        keyMenu.open = false;
        sessionsMenu.open = false;
      }
      visible = isVisible;
      setContext(server, canOpen, activePath);
      if (visible && activeCanOpen && (!wasVisible || previous !== selectionRevision)) {
        if (activeEntry()) void syncSnapshot(activeId);
        else void refreshList();
        scheduleResize();
      }
      if (visible || wasVisible || sidebarContainer?.isConnected) scheduleRender();
    },
    refreshList,
    prepare: () => refreshList(true),
    resetUser() {
      ++listRevision;
      sessions.clear();
      bind('');
      activeServer = undefined;
      activeDesktop = undefined;
      activeServerPath = undefined;
      activeCanOpen = false;
      viewError = '';
      scheduleRender();
    },
    dispose() {
      disposed = true;
      unsubscribe?.();
      if (resizeTimer) clearTimeout(resizeTimer);
      doc.removeEventListener('pointerdown', closeMenusOutside);
      resizeObserver?.disconnect();
      sessions.clear();
    },
  };
}
