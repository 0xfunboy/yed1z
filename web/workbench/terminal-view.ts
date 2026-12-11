import type { RunEvent } from '../../src/contracts.ts';
import type { WorkbenchServer, WorkbenchTerminalSession, WorkbenchTerminalSnapshot } from '../../src/workbench-types.ts';
import type { ClientApi } from '../api.ts';
import { createIcon, type IconName } from '../ui/icons.ts';
import { TerminalEmulator } from './terminal-emulator.ts';

interface LiveUiSession {
  session: WorkbenchTerminalSession;
  emulator: TerminalEmulator;
  seq: number;
  writeQueue: Promise<void>;
  error?: string;
}

export interface TerminalViewOptions {
  api: ClientApi;
  doc: Document;
  t: (it: string, en: string) => string;
  copy: (text: string) => Promise<void>;
  openTerminalView: () => void;
  onSessionsChanged?: () => void;
}

export interface TerminalController {
  readonly element: HTMLElement;
  renderSidebar(container: HTMLElement, server: WorkbenchServer | undefined, canOpenTerminal: boolean, activePath?: string): void;
  openSession(serverId: string, path?: string, serverLabel?: string): Promise<void>;
  selectSession(sessionId: string): Promise<void>;
  closeSession(sessionId: string): Promise<void>;
  handleEvent(event: RunEvent): void;
  syncVisible(visible: boolean, server?: WorkbenchServer, canOpen?: boolean, activePath?: string): void;
  refreshList(): Promise<void>;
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
  const { api, doc, t, copy, openTerminalView } = options;
  const win = doc.defaultView!;
  const sessions = new Map<string, LiveUiSession>();
  let activeId = '';
  let visible = false;
  let activeServer: WorkbenchServer | undefined;
  let activeCanOpen = false;
  let activeServerPath: string | undefined;
  let sidebarContainer: HTMLElement | undefined;
  let renderScheduled = false;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let focused = false;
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
  const tabsBar = el('div', 'wb-terminal-tabs');
  tabsBar.setAttribute('role', 'tablist');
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
  const quickKeys = el('div', 'wb-terminal-quickkeys');
  viewport.append(probe, screen, ime);
  element.append(header, tabsBar, statusBanner, viewport, quickKeys);

  const activeEntry = () => (activeId ? sessions.get(activeId) : undefined);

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
    if (!entry || entry.session.status !== 'running' || !data) return;
    entry.writeQueue = entry.writeQueue
      .then(() => api.request('POST', `/api/workbench/terminals/${encodeURIComponent(sessionId)}/input`, { data }))
      .then(() => {
        if (entry.error) { entry.error = undefined; scheduleRender(); }
      })
      .catch(reason => {
        entry.error = reason instanceof Error ? reason.message : String(reason);
        scheduleRender();
      });
  };

  const requestResize = () => {
    const current = activeEntry();
    if (!current || current.session.status !== 'running' || !visible) return;
    const { cols, rows } = measureGrid();
    if (cols === current.session.cols && rows === current.session.rows) return;
    current.session.cols = cols;
    current.session.rows = rows;
    current.emulator.resize(cols, rows);
    scheduleRender();
    void api.request<WorkbenchTerminalSession>('POST', `/api/workbench/terminals/${encodeURIComponent(current.session.id)}/resize`, { cols, rows })
      .catch(() => {});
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

  for (const [label, seq] of [['Tab', '\t'], ['Ctrl+C', '\x03'], ['Esc', '\x1b'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C']] as const) {
    quickKeys.append(button(label, () => {
      const current = activeEntry();
      if (current) {
        sendInput(current.session.id, label === '↑' || label === '↓' || label === '←' || label === '→'
          ? (current.emulator.appCursorKeys ? seq.replace('[', 'O') : seq)
          : seq);
      }
      ime.focus({ preventScroll: true });
    }, undefined, 'wb-button wb-term-key'));
  }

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

  function renderMain() {
    renderScheduled = false;
    if (disposed) return;
    const current = activeEntry();
    header.replaceChildren();
    tabsBar.replaceChildren();

    const serverInfo = el('div', 'wb-terminal-server-info');
    if (current) {
      const badge = el('span', 'wb-terminal-badge', current.session.serverLabel);
      const kind = el('span', 'wb-terminal-kind', current.session.kind === 'ssh' ? 'SSH' : t('Locale', 'Local'));
      const cwd = el('code', 'wb-terminal-cwd', current.session.cwd);
      cwd.title = current.session.cwd;
      const state = el('span', `wb-terminal-state ${current.session.status}`, current.session.status === 'running' ? t('Connesso', 'Connected') : t('Chiuso', 'Closed'));
      serverInfo.append(badge, kind, cwd, state);
    } else if (activeServer) {
      serverInfo.append(el('span', 'wb-terminal-badge', activeServer.label), el('code', 'wb-terminal-cwd', activeServerPath ?? activeServer.defaultPath ?? activeServer.rootPath ?? ''));
    } else {
      serverInfo.append(el('span', 'wb-terminal-kind', t('Nessun server selezionato', 'No server selected')));
    }

    const actions = el('div', 'wb-terminal-actions');
    if (activeServer && activeCanOpen) {
      actions.append(button(t('Nuovo terminale', 'New terminal'), () => { void openSession(activeServer!.id, activeServerPath, activeServer!.label); }, 'plus'));
    }
    if (current) {
      actions.append(
        button(t('Copia percorso', 'Copy path'), () => { void copy(current.session.cwd); }, 'copy'),
        button('Ctrl+C', () => sendInput(current.session.id, '\x03'), 'stop'),
        button(t('Pulisci', 'Clear'), () => { current.emulator.clear(); scheduleRender(); ime.focus({ preventScroll: true }); }),
        button(t('Riconnetti', 'Reconnect'), () => { void syncSnapshot(current.session.id); }, 'refresh'),
        button(t('Chiudi terminale', 'Close terminal'), () => { void closeSession(current.session.id); }, 'close'),
      );
    }
    header.append(serverInfo, actions);

    for (const item of sessions.values()) {
      const tabWrap = el('div', 'wb-terminal-tab-wrap');
      const tab = button(`${item.session.serverLabel} · ${item.session.cwd.split('/').filter(Boolean).at(-1) || '/'}`, () => { void selectSession(item.session.id); }, 'terminal', 'wb-button wb-terminal-tab');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(item.session.id === activeId));
      tab.dataset.terminalSession = item.session.id;
      tab.title = `${item.session.serverLabel} · ${item.session.cwd}`;
      const closeBtn = button(t('Chiudi scheda', 'Close tab'), () => { void closeSession(item.session.id); }, 'close', 'wb-button wb-icon-button wb-terminal-tab-close');
      tabWrap.append(tab, closeBtn);
      tabsBar.append(tabWrap);
    }
    tabsBar.hidden = sessions.size === 0;

    if (viewError || current?.error) {
      statusBanner.hidden = false;
      statusBanner.textContent = viewError || current?.error || '';
    } else {
      statusBanner.hidden = true;
      statusBanner.textContent = '';
    }

    if (!current) {
      viewport.hidden = true;
      quickKeys.hidden = true;
      screen.replaceChildren();
      const empty = el('div', 'wb-terminal-empty');
      empty.id = 'wb-terminal-empty';
      empty.append(el('p', undefined, activeServer && activeCanOpen
        ? t(`Apri una sessione terminale interattiva su ${activeServer.label}.`, `Open an interactive terminal session on ${activeServer.label}.`)
        : t('Seleziona un server con accesso developer per aprire il terminale.', 'Select a server with developer access to open a terminal.')));
      if (activeServer && activeCanOpen) {
        const launch = button(t(`Apri terminale su ${activeServer.label}`, `Open terminal on ${activeServer.label}`), () => {
          void openSession(activeServer!.id, activeServerPath, activeServer!.label);
        }, 'terminal', 'wb-button primary');
        launch.dataset.openTerminal = activeServer.id;
        empty.append(launch);
      }
      element.querySelector('#wb-terminal-empty')?.remove();
      tabsBar.after(empty);
      return;
    }

    element.querySelector('#wb-terminal-empty')?.remove();
    viewport.hidden = false;
    quickKeys.hidden = false;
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
    sidebarContainer.replaceChildren();
    const toolbar = el('div', 'wb-panel-toolbar');
    if (activeServer) toolbar.append(el('code', undefined, activeServerPath ?? activeServer.defaultPath ?? activeServer.rootPath ?? activeServer.label));
    if (activeServer && activeCanOpen) {
      toolbar.append(button(t('Nuovo terminale', 'New terminal'), () => {
        void openSession(activeServer!.id, activeServerPath, activeServer!.label);
      }, 'plus', 'wb-button wb-icon-button'));
    }
    toolbar.append(button(t('Aggiorna sessioni', 'Refresh sessions'), () => { void refreshList(); }, 'refresh', 'wb-button wb-icon-button'));
    sidebarContainer.append(toolbar);

    if (!sessions.size) {
      const empty = el('p', 'wb-help', activeCanOpen && activeServer
        ? t(`Nessun terminale aperto su ${activeServer.label}.`, `No open terminals on ${activeServer.label}.`)
        : t('Nessun terminale attivo.', 'No active terminals.'));
      sidebarContainer.append(empty);
      if (activeServer && activeCanOpen) {
        const launch = button(t('Apri terminale', 'Open terminal'), () => {
          void openSession(activeServer!.id, activeServerPath, activeServer!.label);
        }, 'terminal');
        launch.classList.add('primary');
        sidebarContainer.append(launch);
      }
      return;
    }

    const list = el('div', 'wb-terminal-sidebar-list');
    for (const item of sessions.values()) {
      const row = el('div', 'wb-terminal-sidebar-row');
      const openBtn = button(`${item.session.serverLabel} · ${item.session.cwd.split('/').filter(Boolean).at(-1) || '/'}`, () => {
        void selectSession(item.session.id);
      }, 'terminal');
      openBtn.setAttribute('aria-current', String(item.session.id === activeId));
      openBtn.title = `${item.session.serverLabel} · ${item.session.cwd}`;
      const closeBtn = button(t('Chiudi', 'Close'), () => { void closeSession(item.session.id); }, 'close', 'wb-button wb-icon-button');
      row.append(openBtn, closeBtn);
      list.append(row);
    }
    sidebarContainer.append(list);
  }

  async function syncSnapshot(sessionId: string): Promise<void> {
    try {
      const snap = await api.request<WorkbenchTerminalSnapshot>('GET', `/api/workbench/terminals/${encodeURIComponent(sessionId)}`);
      if (disposed) return;
      let item = sessions.get(snap.id);
      if (!item) {
        item = { session: snap, emulator: new TerminalEmulator(snap.cols, snap.rows), seq: 0, writeQueue: Promise.resolve() };
        sessions.set(snap.id, item);
      } else {
        item.session = snap;
        item.emulator.resize(snap.cols, snap.rows);
      }
      if (snap.seq > item.seq || !item.seq) {
        item.emulator.clear();
        if (snap.buffer) item.emulator.write(snap.buffer);
        item.seq = snap.seq;
      }
      viewError = '';
      scheduleRender();
    } catch (reason) {
      viewError = reason instanceof Error ? reason.message : String(reason);
      scheduleRender();
    }
  }

  async function refreshList(): Promise<void> {
    try {
      const result = await api.request<{ sessions: WorkbenchTerminalSession[] }>('GET', '/api/workbench/terminals');
      if (disposed) return;
      const incoming = new Set(result.sessions.map(item => item.id));
      for (const id of [...sessions.keys()]) {
        if (!incoming.has(id)) sessions.delete(id);
      }
      for (const item of result.sessions) {
        const existing = sessions.get(item.id);
        if (existing) {
          existing.session = item;
        } else {
          sessions.set(item.id, { session: item, emulator: new TerminalEmulator(item.cols, item.rows), seq: 0, writeQueue: Promise.resolve() });
        }
      }
      if (activeId && !sessions.has(activeId)) activeId = '';
      if (!activeId && result.sessions.length) activeId = result.sessions[result.sessions.length - 1]!.id;
      viewError = '';
      if (activeId) await syncSnapshot(activeId);
      else scheduleRender();
    } catch {
      // Viewers/members without terminal permissions simply keep empty list.
    }
  }

  async function openSession(serverId: string, path?: string, _serverLabel?: string): Promise<void> {
    viewError = '';
    openTerminalView();
    const { cols, rows } = measureGrid();
    try {
      const created = await api.request<WorkbenchTerminalSession>('POST', `/api/workbench/servers/${encodeURIComponent(serverId)}/terminals`, {
        ...(path ? { path } : {}),
        cols,
        rows,
      });
      if (disposed) return;
      const entry: LiveUiSession = {
        session: created,
        emulator: new TerminalEmulator(created.cols, created.rows),
        seq: 0,
        writeQueue: Promise.resolve(),
      };
      sessions.set(created.id, entry);
      activeId = created.id;
      options.onSessionsChanged?.();
      scheduleRender();
      ime.focus({ preventScroll: true });
      setTimeout(() => { if (!disposed && sessions.has(created.id)) void syncSnapshot(created.id); }, 60);
    } catch (reason) {
      viewError = reason instanceof Error ? reason.message : String(reason);
      scheduleRender();
    }
  }

  async function selectSession(sessionId: string): Promise<void> {
    if (!sessions.has(sessionId)) return;
    activeId = sessionId;
    openTerminalView();
    await syncSnapshot(sessionId);
    ime.focus({ preventScroll: true });
  }

  async function closeSession(sessionId: string): Promise<void> {
    try {
      await api.request('DELETE', `/api/workbench/terminals/${encodeURIComponent(sessionId)}`);
    } catch { /* Session may already be closed/reaped. */ }
    sessions.delete(sessionId);
    if (activeId === sessionId) activeId = [...sessions.keys()].at(-1) ?? '';
    options.onSessionsChanged?.();
    scheduleRender();
  }

  function handleEvent(event: RunEvent): void {
    const data = event.data as { sessionId?: unknown; seq?: unknown; chunk?: unknown; exitCode?: unknown; signal?: unknown } | undefined;
    if (!data || typeof data.sessionId !== 'string') return;
    const entry = sessions.get(data.sessionId);
    if (!entry) return;
    if (event.type === 'terminal.output' && typeof data.chunk === 'string' && typeof data.seq === 'number') {
      if (data.seq <= entry.seq) return;
      entry.seq = data.seq;
      entry.emulator.write(data.chunk);
      scheduleRender();
    } else if (event.type === 'terminal.closed') {
      entry.session.status = 'closed';
      entry.session.exitCode = typeof data.exitCode === 'number' || data.exitCode === null ? data.exitCode : undefined;
      entry.session.signal = typeof data.signal === 'string' || data.signal === null ? data.signal : undefined;
      const code = entry.session.exitCode ?? entry.session.signal ?? 0;
      entry.emulator.write(`\r\n[${t('Sessione chiusa', 'Session closed')} (${code})]\r\n`);
      scheduleRender();
    }
  }

  return {
    element,
    renderSidebar(container, server, canOpenTerminal, activePath) {
      sidebarContainer = container;
      activeServer = server;
      activeCanOpen = canOpenTerminal;
      activeServerPath = activePath;
      renderSidebarList();
    },
    openSession,
    selectSession,
    closeSession,
    handleEvent,
    syncVisible(isVisible, server, canOpen = false, activePath) {
      visible = isVisible;
      activeServer = server;
      activeCanOpen = canOpen;
      activeServerPath = activePath;
      if (visible) {
        if (activeId && sessions.has(activeId)) void syncSnapshot(activeId);
        else void refreshList();
        scheduleResize();
      }
      scheduleRender();
    },
    refreshList,
    resetUser() {
      sessions.clear();
      activeId = '';
      viewError = '';
      scheduleRender();
    },
    dispose() {
      disposed = true;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      sessions.clear();
    },
  };
}
