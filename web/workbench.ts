import { createIcon, type IconName } from './ui/icons.ts';
import type { FileReference } from './chat/file-links.ts';
import { binaryFile, buildDirectory } from '../src/shared/chat-destination.ts';
import { editorOwnsServer } from './workbench/explorer-target.ts';
import { visitChatDestination } from './workbench/chat-destination.ts';
import { ApiError, type ChatFileTarget, type ClientApi, type DesktopTerminalTarget, type ExplorerUploadReceipt, type HostContext } from './api.ts';
import type { Bootstrap, Project, Role } from '../src/contracts.ts';
import type { DirectoryListing, ServerAttestation, WorkbenchDirectoryEntry, WorkbenchServer, WorkbenchServersView, WorkspaceBindingPreview, WorkspaceFile, SshImportPreview, WorkspaceEditorProposal, ServerProvisionPreview, WorkbenchScan, WorkbenchEntryIdentity, WorkbenchTrashResult } from '../src/workbench-types.ts';
import { openDialog } from './ui/dialog.ts';
import { repositoryRow } from './ui/repository-row.ts';
import { repositoryFilter } from './ui/repository-filter.ts';
import { prepareSelectLabel } from './ui/select.ts';
import { validFolderName } from '../src/shared/folder-name.ts';
import { serversByName } from './language.ts';
import { groupRegisteredServers, serverNames } from '../src/shared/server-groups.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import type { DesktopGitView } from './local-git.ts';
import { RepositoryScan } from './repository-pages.ts';
import { explorerUploads } from './workbench/file-upload.ts';
import { folderView } from './workbench/folder-view.ts';
import { filePreview } from './workbench/file-preview.ts';
import { explorerImageMime } from '../src/shared/explorer-image.ts';
import { FolderPages } from './workbench/folder-pages.ts';
import { createTerminalController } from './workbench/terminal-view.ts';
import type { RunEvent } from '../src/contracts.ts';

export function restrictedServerPath(server?: WorkbenchServer, path?: string): boolean {
  if (server?.rootAccess !== 'restricted') return false;
  const root = (server.defaultPath ?? server.rootPath)?.replace(/\/+$/u,'');
  return !path || root === undefined || path === root || path.startsWith(root+'/');
}
export const restrictedRootMessage = 'L’accesso alla cartella iniziale è limitato. Puoi consultare le conversazioni a cui hai accesso.';

export interface WorkspaceSelection { serverId: string; targetId?: string; path: string; relativePath?: string; editor?: WorkspaceEditorProposal; }
export interface FolderPickerOptions { serverId?: string; initialPath?: string; chatRoot?: string; projectId?: string; createForProjectId?: string; editor?: WorkspaceEditorProposal; connect?: boolean; browse?: boolean; repository?: boolean; onSelect?: (selection: WorkspaceSelection) => void | Promise<void>; }
export interface WorkbenchOptions {
  host?(): HostContext | undefined;
  gitAccount?(): HTMLButtonElement | undefined;
  homeRepository?(serverId:string, selectPath?:string):string | undefined;
  navigate(view: string): boolean;
  refresh(): void | Promise<void>;
  onExplorerError?(error: unknown): void;
  onUploadMessage?(message: string, failed: boolean): void;
  onFilePreviewChange?(previewing: boolean): void;
  setPanelOpen?(panel: 'sidebar' | 'team', open: boolean, trigger?: HTMLElement): void;
  hasMission?(): boolean;
  bindEditor?(): void | Promise<void>;
  openEditorProject?(): void | Promise<void>;
  importEditorSsh?(): Promise<string | undefined>;
  profile?: {
    openPersonalViews(): void | Promise<void>;
    signOut(): void;
    roleLabel(role: Role): string;
  };
}
export interface Workbench {
  readonly serverRegistry: HTMLElement;
  readonly terminalView: HTMLElement;
  readonly explorerView: HTMLElement;
  preloadExplorer(): Promise<void>;
  readonly preparationKey: string;
  readonly repositoryScan: RepositoryScan | undefined;
  prepareServer(): Promise<void>;
  showServerRegistry(): void;
  update(data: Bootstrap, project: Project | undefined, view: string, conversationId?: string, server?: WorkbenchServer, desktopRoot?: string, desktopChoiceId?: string, desktopGit?: DesktopGitView): void;
  clear(): void;
  dispose(): void;
  openFolderPicker(options?: FolderPickerOptions): Promise<void>;
  bindEditor(): Promise<void>;
  openEditorFolderPicker(options?: FolderPickerOptions): Promise<void>;
  openChatFile(target: ChatFileTarget, ref: FileReference, origin: HTMLButtonElement, messageId: string): Promise<void>;
  openRepositories(): void;
  syncRepositorySelection(path:string):void;
  openTerminal(serverId?: string, path?: string): Promise<void>;
  openServerQuickActions(anchor: HTMLElement, x?: number, y?: number): boolean;
  onTerminalEvent(event: RunEvent): void;
  closeFilePreview(): boolean;
  syncSidebarToggle(open: boolean): void;
  resetLayout(): void;
}
type Activity = 'explorer' | 'git' | 'conversations' | 'terminal';
type ExplorerTarget = WorkbenchServer | DesktopTerminalTarget;
type Layout = { sidebar: number; inspector: number; activity: Activity };
type MenuEntry = [label: string, action: () => void, icon?: IconName];
type ContextAction = { label: string; icon: IconName; group?: 'copy' | 'open' | 'danger'; action(): void };
const layoutKey = 'yed1z.workbench.layout.v1';


/** Shared authenticated workbench. Paths and editor metadata are never execution authority. */
export function mountWorkbench(root: HTMLElement, api: ClientApi, options: WorkbenchOptions): Workbench {
  const doc = root.ownerDocument, win = doc.defaultView!;
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const shell = q('#shell'), panel = q('#wb-context-panel');
  const t = (it: string, en: string) => doc.documentElement.lang === 'en' ? en : it;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    if (tag === 'select') prepareSelectLabel(element as HTMLSelectElement);
    return element;
  };
  const svg = (name: IconName) => createIcon(doc, name);
  const button = (label: string, action: () => void, icon?: IconName) => {
    const node = el('button', undefined, 'wb-button'); node.type = 'button'; node.title = label; node.setAttribute('aria-label', label);
    if (icon) node.append(svg(icon)); node.append(el('span', label)); node.addEventListener('click', action); return node;
  };
  const iconButton = (label: string, action: () => void, icon: IconName) => { const node = button(label, action, icon); node.classList.add('wb-icon-button'); return node; };
  let data: Bootstrap | undefined, project: Project | undefined, currentView = 'control', identity = '', epoch = 0, paneRevision = 0, fileRequest = 0, previewRequest = 0, serverRequest = 0, disposed = false;
  let names = serverNames({}, doc.documentElement.lang);
  const displayServerName = (server: WorkbenchServer) => names.registration(server.id) ?? server.label;
  let fileServer: WorkbenchServer | undefined, serverRoot: string | undefined;
  let selectedDesktopRoot: string | undefined;
  let desktopTerminal: DesktopTerminalTarget | undefined;
  let desktopGit: DesktopGitView | undefined;
  const canBrowseFiles = () => Boolean(fileServer?.canBrowse || selectedDesktopRoot && (api.openDesktopRoot || api.desktopFiles && desktopTerminal));
  function restrictedRootNotice(): HTMLElement {
    const note = el('p',t(restrictedRootMessage,'Access to the starting folder is restricted. You can read conversations you have access to.'),'wb-help');
    note.dataset.serverRootAccess = 'restricted'; return note;
  }
  const serverMode = () => data?.workbenchFeatures?.serverConversations === true;
  const serverRequired = () => serverMode() && !fileServer?.canBrowse && !selectedDesktopRoot;
  const selectServerLabel = () => serverMode() ? t('Scegli prima un server', 'Choose a server first') : t('Apri prima un progetto', 'Open a project first');
  let resumeExplorerSearch: (() => void) | undefined;
  let directory: DirectoryListing | undefined;
  const expandedFolders = new Set<string>();
  const treePages = new FolderPages(() => t('La cartella è cambiata. Aggiorna la vista.','The folder changed. Refresh the view.'));
  let folderKey = '', folderScope = '', rootRevision = 0;
  let selectedEntry = '';
  const resolvedLinks = new Map<string,string>();
  let closeFileChoices: (()=>void) | undefined;
  let fileLocation: {name: string; path: string; notice: string} | undefined;
  let currentFile: string | undefined, currentConversationId: string | undefined;
  const fileDialogs = new Set<HTMLDialogElement>();
  const updatePreview = () => options.onFilePreviewChange?.(!!currentFile || fileDialogs.size > 0);
  const files = new Map<string, WorkspaceFile>();
  // The same editor and tabs move between the Explorer page and chat.
  // Keep their identities stable even while the host page is detached.
  const tabs = q('#wb-document-tabs'), editor = q('#wb-file-editor');
  const explorerView = el('section',undefined,'wb-explorer-page');
  const folders = el('section',undefined,'wb-folder-view');
  explorerView.append(folders);
  const uploads = explorerUploads(explorerView,panel,t,(message,failed)=>options.onUploadMessage?.(message,failed));
  const dialogs = new Set<HTMLDialogElement>(), cleanups: Array<() => void> = [];
  cleanups.push(uploads.dispose);
  let contextMenuState: { anchor: HTMLElement; close(): void } | undefined;
  const closeSidebarContext = () => {
    if (contextMenuState?.anchor.closest('.sidebar')) contextMenuState.close();
  };
  let nativeExplorer = false;
  const openNativeExplorer = () => {
    if (!nativeExplorer) return;
    void api.openIdeSurface!('explorer').catch(reason => options.onExplorerError?.(reason));
  };
  function renderNativeExplorer() {
    const language = doc.documentElement.lang;
    if (explorerView.querySelector('.wb-native-explorer')?.getAttribute('lang') === language) return;
    const card = el('section',undefined,'wb-native-card wb-native-explorer');
    card.lang = language;
    const title = el('h2',t('Esplora file in VS Code','Explore files in VS Code'));
    const description = el('p',t(
      'Stai usando YED1Z in VS Code. Puoi esplorare le cartelle, creare e modificare i file del workspace direttamente nell’Explorer dell’editor.',
      'You’re using YED1Z in VS Code. Browse folders, create files and edit your workspace directly in the editor’s Explorer.',
    ));
    const open = button(t('Apri Explorer di VS Code','Open VS Code Explorer'),openNativeExplorer,'explorer');
    open.classList.add('primary');
    card.append(svg('folder'),title,description,open);
    const source = explorerSource();
    const captured = epoch;
    const destination = source && bindUpload(source,()=>valid(captured) && nativeExplorer && card.isConnected,()=>treePages.clear());
    const path = source?.rootPath ?? projectExecution()?.directory;
    if (destination && path) {
      destination(path);
      card.append(el('p',t('Trascina qui i file da caricare in ','Drop files here to upload to ')+path),uploads.button,uploads.input);
    }
    explorerView.replaceChildren(card);
  }
  const layout: Layout = { sidebar: 260, inspector: 300, activity: 'conversations' };
  const setPanelOpen: NonNullable<WorkbenchOptions['setPanelOpen']> = options.setPanelOpen ?? ((name, open) => {
    shell.classList.toggle(`${name}-open`, open);
    updatePanelToggles();
  });
  try {
    const saved = JSON.parse(win.localStorage.getItem(layoutKey) ?? '{}');
    if (Number.isFinite(saved.sidebar)) layout.sidebar = Math.min(480, Math.max(200, saved.sidebar));
    if (Number.isFinite(saved.inspector)) layout.inspector = Math.min(480, Math.max(240, saved.inspector));
    if (['explorer','git','conversations','terminal'].includes(saved.activity)) layout.activity = saved.activity;
    if (saved.activity === 'search') layout.activity = 'explorer';
  } catch { /* Layout storage is optional; it never holds project data. */ }
  if (api.native && api.openIdeSurface && (layout.activity === 'explorer' || layout.activity === 'terminal')) layout.activity = 'conversations';
  let lastChromeKey = '';
  const chromeKey = () => JSON.stringify([identity, data?.user.name, project?.id, project?.name, data?.version, shell.hasAttribute('data-awaiting-chat'), doc.documentElement.lang]);
  const saveLayout = () => { try { win.localStorage.setItem(layoutKey, JSON.stringify(layout)); } catch { /* Private browsing. */ } };
  const applyLayout = () => {
    shell.style.setProperty('--wb-sidebar-width', `${layout.sidebar}px`); shell.style.setProperty('--wb-inspector-width', `${layout.inspector}px`);
    q('#wb-sidebar-sash').setAttribute('aria-valuenow', String(layout.sidebar)); q('#wb-inspector-sash').setAttribute('aria-valuenow', String(layout.inspector));
  };
  const info = (parent: HTMLElement, message: string) => parent.append(el('p', message, 'wb-help'));
  const error = (parent: HTMLElement, reason: unknown) => { const message = el('p', reason instanceof Error ? reason.message : String(reason), 'wb-error'); message.setAttribute('role', 'alert'); parent.append(message); };
  const dialog = (title: string, description?: string) => {
    const result = openDialog(root, { title, description, className: 'wb-dialog', closeLabel: t('Chiudi', 'Close') });
    dialogs.add(result.dialog); result.dialog.addEventListener('close', () => dialogs.delete(result.dialog), { once: true }); return result;
  };
  const copy = async (text: string) => {
    try { if (api.copyText) { await api.copyText(text); return; } await win.navigator.clipboard.writeText(text); }
    catch { const { body } = dialog(t('Copia percorso', 'Copy path')); const field = el('input'); field.value = text; field.readOnly = true; field.setAttribute('aria-label', t('Percorso da copiare', 'Path to copy')); body.append(field); field.focus(); field.select(); }
  };
  const valid = (captured: number) => !disposed && captured === epoch;
  const relativePath = (path: string, base: string) => {
    if (path === base) return '';
    const windows = /^[a-z]:\\/iu.test(base), separator = windows ? '\\' : '/';
    const prefix = base.endsWith(separator) ? base : base + separator;
    if (!path.startsWith(prefix)) return path;
    return windows ? path.slice(prefix.length).replaceAll('\\','/') : path.slice(prefix.length);
  };
  const projectExecution = () => data?.executionContexts?.find(item => item.projectId === project?.id);
  const projectPath = () => projectExecution()?.directory ?? project?.workspace ?? '';
  const treeKey = (path: string) => /^[a-z]:\\/i.test(selectedDesktopRoot ?? '') ? path.toLowerCase() : path;
  function treeLocation(folder: string, entry = '') {
    selectedEntry = entry;
    folderKey = folder;
    let parent = '';
    for (const part of folder ? folder.split('/') : []) {
      treePages.invalidateMissingChild(parent,part,true);
      parent = parent ? parent+'/'+part : part;
      expandedFolders.add(treeKey(parent));
    }
    if (entry) treePages.invalidateMissingChild(parent,entry.split('/').at(-1)!);
  }
  function scrollToSelection(row: HTMLElement) {
    // Keep focus on the preview or native editor. Defer scrolling until
    // both the sidebar and the page that contains this entry are visible.
    const scroll = () => {
      if (panel.contains(row) && row.getAttribute('aria-selected') === 'true' &&
          shell.classList.contains('sidebar-open') && !row.closest('[hidden]'))
        row.scrollIntoView?.({block:'nearest',inline:'nearest'});
    };
    if (win.requestAnimationFrame) win.requestAnimationFrame(scroll);
    else scroll();
  }
  function markTreeEntry(tree: Element, row: HTMLElement) {
    const previous = tree.querySelector('[aria-selected="true"]');
    previous?.removeAttribute('aria-selected');
    previous?.removeAttribute('aria-current');
    tree.querySelector<HTMLElement>('.wb-tree-row[tabindex="0"]')?.setAttribute('tabindex','-1');
    row.tabIndex = 0;
    row.setAttribute('aria-selected','true');
    row.setAttribute('aria-current',selectedEntry ? 'true' : 'page');
    scrollToSelection(row);
  }
  function selectOpenedFile(path: string) {
    if (layout.activity !== 'explorer') return;
    const previous = folderKey;
    treeLocation(path.split('/').slice(0,-1).join('/'),path);
    const tree = panel.querySelector('.wb-file-tree');
    const base = selectedDesktopRoot ?? directory?.rootPath ?? serverRoot ?? projectPath();
    const key = treeKey(path);
    const row = tree && [...tree.querySelectorAll<HTMLElement>('.wb-tree-row')].find(item =>
      treeKey(relativePath(item.dataset.path!,base)) === key && !item.closest('[hidden]'));
    const searching = panel.querySelector<HTMLInputElement>('.wb-explorer-list input')?.value.trim();
    if (tree && row && (previous === folderKey || searching)) markTreeEntry(tree,row);
    else void renderProjectFiles();
  }
  const activities: readonly Activity[] = ['conversations', 'explorer', 'git', 'terminal'];
  const activityLabel = (id: Activity): string => ({ explorer: t('Esplora file', 'Explorer'), git: 'Git', conversations: t('Conversazioni', 'Conversations'), terminal: t('Terminale', 'Terminal') })[id];
  const isOperator = () => ['admin', 'operator'].includes(data?.user.role ?? '');
  const adminExplorer = () => !nativeExplorer && data?.user.role === 'admin';
  const activityDisabledReason = (activity: Activity): string | undefined => {
    if (serverRequired()) return selectServerLabel();
    if (activity === 'terminal') return isOperator() ? undefined : t('Terminale riservato agli operatori', 'Terminal requires operator access');
    if (activity === 'conversations' || project || ((activity === 'explorer' || activity === 'git') && canBrowseFiles())) return;
    return serverMode() ? t('Apri prima una conversazione', 'Open a conversation first') : selectServerLabel();
  };
  const canCreateFolder = (server = fileServer) => Boolean(server?.canBrowse && server.canBind && !restrictedServerPath(server, serverRoot) && isOperator());
  const canUseTerminal = (server = fileServer) => Boolean(server?.canBrowse && server.canBind && !restrictedServerPath(server, serverRoot) && isOperator());
  const navigate = (view: string) => { showFile(undefined); return options.navigate(view); };
  const nativeTerminal = () => nativeExplorer && (fileServer
    ? !!api.openServerTerminal && !!fileServer.targetId && !!serverRoot && canUseTerminal()
    : !!desktopTerminal && !!api.openDesktopTerminal);
  // VS Code can restore a server before the first host message. Don't
  // pre-launch a second shell while the window identity is still on its way.
  const awaitingTerminalHost = () => api.native && !!api.onHost && !!api.openServerTerminal && !options.host?.();
  const terminal = createTerminalController({
    api,
    doc,
    t,
    copy,
    serverName: id => names.registration(id),
    desktopTarget: () => nativeTerminal() ? undefined : desktopTerminal,
    openTerminalView: () => {
      layout.activity = 'terminal';
      saveLayout();
      navigate('terminal');
      renderActivity();
    },
  });
  let terminalCard: HTMLElement | undefined;
  function clearTerminalCard() {
    if (!terminalCard) return;
    if (terminalCard.hasAttribute('aria-busy')) api.cancelTerminalHandoff?.();
    terminalCard = undefined;
    terminal.setHandoff();
  }
  async function openNativeTerminal() {
    const card = terminalCard;
    if (!card || card.hasAttribute('aria-busy') || !nativeTerminal() || currentView !== 'terminal' || !data) return;
    const launch = card.querySelector('button')!;
    launch.disabled = true;
    card.setAttribute('aria-busy','true');
    card.querySelector('.wb-error')?.remove();
    try {
      if (desktopTerminal) await api.openDesktopTerminal!(desktopTerminal);
      else if (fileServer?.targetId && serverRoot) {
        const scope = data.conversations.find(chat=>chat.id===currentConversationId)?.serverScope;
        const proof = [scope,project?.serverDirectory,fileServer.observation].find(item=>item?.path===serverRoot);
        await api.openServerTerminal!({userId:data.user.id,serverId:fileServer.id,targetId:fileServer.targetId,
          path:serverRoot,directoryIdentity:proof?.directoryIdentity});
      }
    } catch (reason) {
      if (card === terminalCard) error(card,reason);
    } finally {
      card.removeAttribute('aria-busy');
      launch.disabled = false;
    }
  }
  function renderNativeTerminal() {
    if (!nativeTerminal() || currentView !== 'terminal') { clearTerminalCard(); return; }
    if (terminalCard?.lang === doc.documentElement.lang) return;
    clearTerminalCard();
    const card = terminalCard = el('section',undefined,'wb-native-card wb-native-terminal');
    card.lang = doc.documentElement.lang;
    const open = button(t('Apri terminale di VS Code','Open VS Code terminal'),()=>void openNativeTerminal(),'terminal');
    open.classList.add('primary');
    card.append(svg('terminal'), el('h2',t('Terminale di VS Code','VS Code terminal')),
      el('p',t('La macchina selezionata è quella di questa finestra. Usa il terminale integrato di VS Code per lavorare nella cartella di avvio.',
        'This window is on the selected machine. Use the VS Code terminal to work in the starting folder.')),
      el('code',desktopTerminal?.path ?? serverRoot),open);
    terminal.setHandoff(card);
  }
  const contextMenu = (anchor: HTMLElement, actions: ContextAction[], x?: number, y?: number) => {
    contextMenuState?.close();
    const menu = el('div', undefined, 'wb-context-menu');
    menu.setAttribute('role', 'menu');
    const rect = anchor.getBoundingClientRect();
    const remove = () => {
      menu.remove();
      doc.removeEventListener('pointerdown', outside);
      win.removeEventListener('resize', remove);
      contextMenuState = undefined;
      if (anchor.isConnected) anchor.focus({preventScroll:true});
    };
    const outside = (event: Event) => { if (!menu.contains(event.target as Node)) remove(); };
    const items = actions.map((action, index) => {
      if (index && actions[index - 1].group !== action.group) {
        const divider = el('div'); divider.setAttribute('role', 'separator'); menu.append(divider);
      }
      const item = button(action.label, () => { remove(); action.action(); }, action.icon);
      item.setAttribute('role', 'menuitem'); item.tabIndex = -1;
      if (action.group === 'danger') item.dataset.danger = '';
      menu.append(item);
      return item;
    });
    menu.addEventListener('keydown', event => {
      if (event.key === 'Tab') { remove(); return; }
      if (!['Escape', 'Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Escape') { remove(); return; }
      const at = items.indexOf(doc.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      items[next]?.focus();
    });
    (anchor.closest('dialog, .sidebar[aria-modal="true"]') ?? root).append(menu);
    // Measure after wrapping and font scaling, including the menu's border and padding.
    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x ?? rect.left, win.innerWidth - box.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y ?? rect.bottom, win.innerHeight - box.height - 4))}px`;
    items[0]?.focus({preventScroll:true});
    doc.addEventListener('pointerdown', outside);
    win.addEventListener('resize', remove);
    contextMenuState = { anchor, close: remove };
  };
  function createFolderDialog(parentPath: string, server: WorkbenchServer, onCreated?: (createdPath: string) => void): void {
    createEntryDialog(parentPath, server, 'folder', onCreated);
  }
  function createEntryDialog(parentPath: string, target: ExplorerTarget, kind: 'folder' | 'file', onCreated?: (createdPath: string) => void): void {
    const captured = epoch;
    const file = kind === 'file';
    const host = 'id' in target ? displayServerName(target) : t('Questo PC','This computer');
    const { dialog: modal, body } = dialog(file ? t('Nuovo file','New file') : t('Nuova cartella', 'New folder'), host + ' · ' + parentPath);
    async function create(name: string) {
      if (!('id' in target)) {
        if (target !== desktopTerminal || !api.desktopFiles) throw new Error(t('Scegli una cartella su Questo PC.','Choose a folder on this computer.'));
        const path = [relativePath(parentPath,target.path),name].filter(Boolean).join('/');
        await api.desktopFiles(target,file ? 'file' : 'directory',path);
        return parentPath + (parentPath.includes('\\') ? '\\' : '/') + name;
      }
      const created = await api.request<ServerAttestation | WorkspaceFile>('POST', '/api/workbench/servers/' + encodeURIComponent(target.id) + (file ? '/file' : '/folders'), {parent:parentPath,name});
      if ('targetId' in created && created.targetId && created.targetId !== target.targetId)
        throw new Error(t('Il server della cartella non corrisponde alla selezione.', 'The folder server does not match your selection.'));
      return created.path;
    }
    const form = el('form', undefined, 'wb-folder-create');
    const name = el('input');
    const label = el('label', file ? t('Nome del file','File name') : t('Nome della nuova cartella', 'New folder name'), 'wb-field');
    name.required = true; name.maxLength = 120;
    label.append(name);
    const submit = el('button', file ? t('Crea file','Create file') : t('Crea cartella', 'Create folder'), 'wb-button primary');
    submit.type = 'submit';
    const cancel = button(t('Annulla', 'Cancel'), () => modal.close());
    const actionsRow = el('div', undefined, 'wb-actions');
    actionsRow.append(cancel, submit);
    const problems = el('div');
    problems.setAttribute('role', 'alert');
    form.append(label, actionsRow, problems);
    body.append(form);
    name.focus();
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (submit.disabled || !valid(captured) || !modal.isConnected) return;
      problems.replaceChildren();
      if (!validFolderName(name.value)) {
        error(problems, new Error(t('Inserisci un nome, senza percorso.', 'Enter a folder name without a path.')));
        return;
      }
      submit.disabled = cancel.disabled = true;
      void create(name.value).then(path => {
        if (!valid(captured) || !modal.isConnected) return;
        modal.close();
        onCreated?.(path);
      }).catch(reason => {
        if (valid(captured) && modal.isConnected) error(problems, reason);
      }).finally(() => {
        if (modal.isConnected) submit.disabled = cancel.disabled = false;
      });
    });
  }
  function rootActions(target: ExplorerTarget, path: string, onFolderCreated: () => void, toolbar = false): ContextAction[] {
    const result: ContextAction[] = [];
    if (!('id' in target) || canCreateFolder(target)) {
      result.push({ icon: 'filePlus', label: t('Nuovo file…', 'New file…'), action: () => createEntryDialog(path, target, 'file', onFolderCreated) });
      result.push({ icon: 'folderPlus', label: t('Nuova cartella…', 'New folder…'), action: () => createEntryDialog(path, target, 'folder', onFolderCreated) });
    }
    result.push({ icon: 'copy', group: 'copy', label: t('Copia percorso', 'Copy path'), action: () => { void copy(path); } });
    const serverBase = 'id' in target ? target.rootPath ?? target.defaultPath : target.path;
    if (!toolbar && serverBase) {
      result.push({ icon: 'copy', group: 'copy', label: t('Copia percorso dalla root', 'Copy path from root'), action: () => { void copy(relativePath(path, serverBase) || '.'); } });
    }
    if (!('id' in target) || canUseTerminal(target)) {
      result.push({ icon: 'terminal', group: 'open', label: t('Apri terminale qui', 'Open terminal here'), action: () => {
        if (nativeTerminal()) {
          if ('id' in target ? target.id === fileServer?.id && path === serverRoot : target === desktopTerminal) activate('terminal');
        } else if ('id' in target) void terminal.openSession(target.id,path,target.label);
        else if (target === desktopTerminal) void terminal.openSession('desktop',target.path,undefined,relativePath(path,target.path) || '.');
      } });
    }
    return result;
  }
  const activate = (activity: Activity) => {
    if (activityDisabledReason(activity)) return;
    const handoff = activity === 'explorer' && nativeExplorer || activity === 'terminal' && nativeTerminal();
    const revision = paneRevision;
    const destination = activity === 'git' ? 'workspace' : activity === 'conversations' ? 'control' : activity;
    if ((currentView !== destination || activity !== 'explorer' && !handoff) && !navigate(destination)) return;
    layout.activity = activity; saveLayout();
    setPanelOpen('sidebar', !handoff);
    // Navigation can already have populated the sidebar in update().
    if (revision === paneRevision || !panel.childNodes.length) renderActivity();
    // Only an explicit user action can focus the host. A restored page or a
    // background update must leave the current VS Code surface alone.
    if (handoff && activity === 'terminal') void openNativeTerminal();
    else if (handoff) openNativeExplorer();
  };
  let lastUserId = '';
  const serverRegistry = el('section', undefined, 'wb-server-registry');
  const serverList = el('div', undefined, 'wb-server-list');
  serverRegistry.append(serverList);
  let registryKey: string | undefined, registeredRootsDialog: HTMLDialogElement | undefined;
  const clearServerList = () => {
    ++serverRequest;
    registryKey = undefined;
    registeredRootsDialog?.close();
    registeredRootsDialog = undefined;
    if (contextMenuState && serverRegistry.contains(contextMenuState.anchor)) contextMenuState.close();
    serverList.replaceChildren();
  };
  const openServerRegistry = () => navigate('servers');
  const toggleSidebar = () => {
    if (!serverRequired()) setPanelOpen('sidebar', !shell.classList.contains('sidebar-open'), sidebarToggle);
  };
  const sidebarToggle = iconButton(t('Mostra barra laterale', 'Show sidebar'), toggleSidebar, 'left');
  sidebarToggle.id = 'wb-toggle-sidebar'; sidebarToggle.setAttribute('aria-controls', 'navigation-sidebar');
  const statusBar = q('#wb-statusbar');
  const navigationSidebar = q('#navigation-sidebar');
  const toggleInspector = () => setPanelOpen('team', !shell.classList.contains('team-open'), q('#wb-toggle-team'));

  function renderChrome() {
    for (const selector of ['#wb-activitybar','#wb-mobile-activities']) {
      const bar = q(selector); bar.replaceChildren();
      for (const id of activities) {
        const node = iconButton(activityLabel(id), () => activate(id), id);
        const reason = activityDisabledReason(id);
        node.disabled = reason !== undefined;
        if (reason) node.title = reason;
        node.dataset.activity = id; node.setAttribute('aria-pressed', String(!node.disabled && layout.activity === id)); bar.append(node);
      }
    }
    const menu = q('#wb-menubar');
    const connection = q('#connection-state'), approvals=q('#approval-inbox');
    const focusedMenu = Array.from(menu.querySelectorAll('.wb-menu > summary')).indexOf(doc.activeElement!);
    const brand = el('div', undefined, 'wb-brand');
    const mark = el('span', undefined, 'wb-mark');
    const logo = el('span', undefined, 'product-logo');
    logo.setAttribute('aria-hidden', 'true');
    mark.append(logo);
    brand.append(mark, el('span', 'YED1Z', 'wb-product-name'));
    menu.replaceChildren(brand);
    const user = data?.user;
    const appendMenu = (label: string, entries: MenuEntry[]) => {
      const details = el('details', undefined, 'wb-menu'), summary = el('summary', label), list = el('div', undefined, 'wb-menu-items');
      summary.setAttribute('aria-haspopup', 'menu');
      list.setAttribute('role', 'menu');
      for (const [text, action, icon] of entries) {
        const item = button(text, () => { details.open = false; summary.focus(); action(); }, icon);
        item.setAttribute('role', 'menuitem');
        list.append(item);
      }
      details.append(summary, list);
      details.addEventListener('toggle', () => {
        if (details.open) for (const other of shell.querySelectorAll<HTMLDetailsElement>('.wb-menu[open]')) if (other !== details) other.open = false;
      });
      details.addEventListener('keydown', event => {
        if (event.key === 'Escape' && details.open) {
          details.open = false;
          summary.focus();
          event.preventDefault();
          event.stopPropagation();
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const items = [...list.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
        if (!items.length) return;
        event.preventDefault();
        details.open = true;
        const at = items.indexOf(doc.activeElement as HTMLButtonElement);
        const last = items.length - 1;
        if (event.key === 'Home') items[0].focus();
        else if (event.key === 'End') items[last].focus();
        else if (event.key === 'ArrowDown') items[at === last ? 0 : at + 1].focus();
        else items[at <= 0 ? last : at - 1].focus();
      });
      menu.append(details);
      return { details, summary, list };
    };
    const inspector = iconButton(t('Missione', 'Mission'), toggleInspector, 'people');
    inspector.id = 'wb-toggle-team'; inspector.setAttribute('aria-controls','agent-drawer');
    const engineRoom = api.native
      ? api.openCockpit && button('Engine Room', () => api.openCockpit?.('/'), 'server')
      : el('a', undefined, 'wb-button');
    if (engineRoom) {
      if (engineRoom instanceof win.HTMLAnchorElement) {
        engineRoom.href = '/';
        engineRoom.target = '_blank';
        engineRoom.rel = 'noopener';
        engineRoom.append(svg('server'), el('span', 'Engine Room'));
      }
      engineRoom.id = 'wb-engine-room';
      engineRoom.setAttribute('aria-label', 'Engine Room');
      engineRoom.title = t('Engine Room · Sala macchine', 'Engine Room · Hardware dashboard');
      menu.append(engineRoom);
    }
    const settings = iconButton(t('Impostazioni app', 'App settings'), () => navigate('settings'), 'settings');
    settings.id = 'app-settings';
    menu.append(approvals, inspector, settings, connection);
    const profile = options.profile;
    if (user && user.id !== 'guest' && profile) {
      const { details, summary, list } = appendMenu(user.name, [
        ...(serverMode() ? [] : [[t('Viste personali', 'Personal views'), () => { void profile.openPersonalViews(); }, 'layers'] as MenuEntry]),
        [t('Esci', 'Sign out'), profile.signOut, 'logout'],
      ]);
      details.id = 'wb-profile-menu';
      summary.title = user.name;
      summary.setAttribute('aria-label', t(`Menu utente · ${user.name}`, `User menu · ${user.name}`));
      summary.replaceChildren(svg('person'), el('span', user.name, 'wb-profile-name'), svg('down'));
      list.querySelector('button:last-child')!.id = 'user-action';
      const header = el('div', undefined, 'wb-profile-header');
      header.append(el('strong', user.name), el('small', profile.roleLabel(user.role)));
      header.setAttribute('role', 'presentation');
      list.prepend(header);
    }
    updatePanelToggles();
    if (focusedMenu >= 0) menu.querySelectorAll<HTMLElement>('.wb-menu > summary')[focusedMenu]?.focus({preventScroll:true});
    lastChromeKey = chromeKey(); renderStatus();
  }
  function syncSidebarToggle(open: boolean) {
    const inDrawer = open && navigationSidebar.getAttribute('aria-modal') === 'true';
    const destination = inDrawer ? navigationSidebar : statusBar;
    if (sidebarToggle.parentElement !== destination) {
      const focused = doc.activeElement === sidebarToggle;
      if (inDrawer) destination.append(sidebarToggle);
      else destination.prepend(sidebarToggle);
      if (focused && !destination.inert) sidebarToggle.focus({preventScroll:true});
    }
    const expanded = String(open);
    const label = open ? t('Nascondi barra laterale', 'Hide sidebar') : t('Mostra barra laterale', 'Show sidebar');
    sidebarToggle.setAttribute('aria-label', label);
    sidebarToggle.disabled = serverRequired();
    sidebarToggle.title = sidebarToggle.disabled ? selectServerLabel() : label;
    if (sidebarToggle.getAttribute('aria-expanded') === expanded) return;
    sidebarToggle.setAttribute('aria-expanded', expanded);
    const icon = svg('left');
    icon.setAttribute('data-icon', open ? 'collapseSidebar' : 'expandSidebar');
    const arrow = doc.createElementNS(icon.namespaceURI, 'path');
    arrow.setAttribute('d', open ? 'M17 8l-4 4 4 4' : 'M13 8l4 4-4 4');
    icon.append(arrow);
    sidebarToggle.replaceChildren(icon);
  }
  function updatePanelToggles() {
    syncSidebarToggle(shell.classList.contains('sidebar-open'));
    const settings = q('#app-settings');
    if (currentView === 'settings') settings?.setAttribute('aria-current', 'page');
    else settings?.removeAttribute('aria-current');
    const team = q<HTMLButtonElement>('#wb-toggle-team');
    if (!team) return;
    team.hidden = !!options.hasMission && (currentView !== 'control' || !options.hasMission());
    team.setAttribute('aria-expanded', String(shell.classList.contains('team-open')));
    team.disabled = shell.hasAttribute('data-awaiting-chat');
  }
  function renderStatus() {
    for (const child of [...statusBar.children]) if (child !== sidebarToggle) child.remove();
    const target = projectExecution()?.target ?? data?.targets.find(item => item.id === project?.targetId);
    const editorFolder = project?.targetId ? undefined : project?.editorFolder;
    const server = fileServer ? displayServerName(fileServer) : selectedDesktopRoot ? t('Questo PC','This computer') : target ? `${target.kind === 'ssh' ? 'SSH' : target.kind === 'editor' ? 'VS Code' : t('Locale', 'Local')} · ${names.target(target.id) ?? target.label}` : editorFolder ? 'VS Code' : t('Seleziona server', 'Select server');
    const remote = button(server, () => { if (serverMode()) q('#open-home').click(); else navigate(editorFolder ? 'workspace' : 'servers'); }, 'remote');
    remote.classList.add('wb-remote-status'); remote.title = server; statusBar.append(remote);
    if (project || serverRoot || selectedDesktopRoot) {
      const location = restrictedServerPath(fileServer,serverRoot) ? t('Cartella iniziale riservata','Starting folder restricted') :
        serverRoot || selectedDesktopRoot || projectPath() || editorFolder?.path || t('Nessuna cartella associata','No folder bound');
      const path = el('span', undefined, 'wb-path-status');
      path.append(svg('folder'), el('span', api.native ? `${t('Cartella salvata', 'Saved folder')} · ${location}` : location));
      path.title = location;
      statusBar.append(path);
    }
    const label = currentFile ? t('Anteprima · sola lettura', 'Preview · read only') :
      currentView === 'explorer' ? activityLabel('explorer') : currentView === 'workspace' ? 'Git' :
      currentView === 'terminal' ? activityLabel('terminal') : t('Chat', 'Chat');
    statusBar.append(button(label, () => {
      if (currentFile || currentView === 'control') showFile(undefined);
      else if (currentView === 'terminal' && nativeTerminal()) void openNativeTerminal();
      else if (currentView === 'explorer' || currentView === 'workspace' || currentView === 'terminal') setPanelOpen('sidebar',true);
      else navigate('control');
    }));
  }
  function refreshFiles() {
    if (currentFile) void refreshPreview(currentFile);
    directory = undefined; treePages.clear(); void renderProjectFiles();
  }
  function explorerToolbar(target: ExplorerTarget, path: string) {
    const toolbar = el('div', undefined, 'wb-panel-toolbar wb-explorer-toolbar');
    const refresh = refreshFiles;
    const location = 'id' in target ? el('code',path,'wb-explorer-path') : el('button',undefined,'wb-button wb-explorer-path');
    if (location instanceof win.HTMLButtonElement) {
      toolbar.classList.add('wb-editor-explorer','wb-editor-files');
      location.type = 'button';
      location.setAttribute('aria-label',t('Apri in Explorer di VS Code','Open in VS Code Explorer'));
      const code = el('code'), text = el('bdi',path);
      text.dir = 'ltr'; code.append(text);
      location.append(svg('folder'),code);
      location.addEventListener('click',() => {
        if (!panel.contains(toolbar) || desktopTerminal !== target || !api.openDesktopRoot) return;
        panel.querySelector('.wb-error')?.remove();
        location.disabled = true;
        void api.openDesktopRoot(path).catch(reason => {
          if (panel.contains(toolbar)) error(panel,reason);
        }).finally(() => { location.disabled = false; });
      });
    }
    location.tabIndex = 0;
    location.title = path;
    location.addEventListener('contextmenu', event => {
      event.preventDefault();
      contextMenu(location,rootActions(target,path,refresh),event.clientX,event.clientY);
    });
    location.addEventListener('keydown', event => {
      if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) {
        event.preventDefault();
        contextMenu(location,rootActions(target,path,refresh));
      }
    });
    const actions = el('div',undefined,'wb-explorer-actions');
    actions.setAttribute('role','group');
    actions.setAttribute('aria-label',t('Azioni della cartella','Folder actions'));
    const buttons = rootActions(target,path,refresh,true);
    buttons.unshift({icon:'refresh',label:t('Aggiorna file','Refresh files'),action:refresh});
    for (const item of buttons) {
      const control = iconButton(item.label,() => { if (panel.contains(toolbar)) item.action(); },item.icon);
      if (item.icon === 'terminal' && !('id' in target)) control.classList.add('wb-editor-terminal');
      actions.append(control);
    }
    toolbar.append(location,actions);
    return toolbar;
  }
  /** Older extension hosts only support handing the folder off to VS Code. */
  function editorExplorer(path: string, open: () => Promise<unknown>) {
    const toolbar = el('div', undefined, 'wb-panel-toolbar wb-explorer-toolbar wb-editor-explorer wb-editor-handoff');
    const location = el('code', undefined, 'wb-explorer-path');
    location.title = path;
    location.tabIndex = 0;
    const text = el('bdi', path);
    text.dir = 'ltr';
    location.append(text);
    const action = button(t('Apri', 'Open'), () => {
      if (!panel.contains(toolbar)) return;
      action.disabled = true;
      panel.querySelector('.wb-error')?.remove();
      void open().catch(reason => {
        if (panel.contains(toolbar)) error(panel, reason);
      }).finally(() => { action.disabled = false; });
    }, 'folder');
    action.title = t('Apri in Explorer di VS Code', 'Open in VS Code Explorer');
    action.setAttribute('aria-label', action.title);
    const target = desktopTerminal;
    if (target && target.path === path) {
      const actions = el('div', undefined, 'wb-explorer-actions');
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', t('Azioni della cartella', 'Folder actions'));
      const launch = iconButton(t('Apri terminale qui', 'Open terminal here'), () => {
        if (!panel.contains(toolbar) || desktopTerminal !== target) return;
        launch.disabled = true;
        panel.querySelector('.wb-error')?.remove();
        void api.openDesktopTerminal!(target).catch(reason => {
          if (panel.contains(toolbar)) error(panel, reason);
        }).finally(() => { launch.disabled = false; });
      }, 'terminal');
      launch.classList.add('wb-editor-terminal');
      launch.querySelector('span')?.remove();
      actions.append(action, launch);
      toolbar.append(location, actions);
    } else toolbar.append(location, action);
    return toolbar;
  }
  function renderActivity() {
    ++paneRevision;
    resumeExplorerSearch = undefined;
    closeSidebarContext();
    if (contextMenuState && folders.contains(contextMenuState.anchor)) contextMenuState.close();
    if (shell.dataset.wbActivity !== layout.activity) q('.sidebar-content').scrollTop = 0;
    shell.dataset.wbActivity = layout.activity;
    for (const node of root.querySelectorAll<HTMLButtonElement>('button[data-activity]')) {
      node.setAttribute('aria-pressed', String(!node.disabled && node.dataset.activity === layout.activity));
    }
    const handoff = layout.activity === 'explorer' && nativeExplorer;
    if (handoff) renderNativeExplorer();
    renderNativeTerminal();
    const isNavigation = layout.activity === 'conversations' || handoff || layout.activity === 'terminal' && nativeTerminal();
    q('#wb-context-title').textContent = isNavigation ? (serverMode() ? t('Server','Servers') : t('Server e progetti', 'Servers and projects')) : activityLabel(layout.activity);
    q('#new-project').hidden = !isNavigation || serverMode();
    q('#wb-conversations').hidden = !isNavigation;
    panel.hidden = isNavigation; panel.replaceChildren();
    if (isNavigation || !shell.classList.contains('sidebar-open') && currentView !== 'explorer') return;
    if (!data) { info(panel, t('Accedi per continuare.', 'Sign in to continue.')); return; }
    if (layout.activity === 'terminal') {
      terminal.renderSidebar(panel, fileServer, canUseTerminal(), serverRoot ?? fileServer?.defaultPath ?? fileServer?.rootPath);
      return;
    }
    if ((layout.activity === 'explorer' || layout.activity === 'git') && restrictedServerPath(fileServer,serverRoot)) {
      panel.append(restrictedRootNotice());
      if (layout.activity === 'explorer') folders.replaceChildren(restrictedRootNotice());
      return;
    }
    if (layout.activity === 'explorer' && fileServer?.canBrowse) {
      panel.append(explorerToolbar(fileServer,serverRoot ?? fileServer.defaultPath ?? fileServer.rootPath ?? '/'));
      void renderProjectFiles();
      return;
    }
    if (layout.activity === 'explorer' && selectedDesktopRoot && canBrowseFiles()) {
      const path = selectedDesktopRoot;
      if (api.desktopFiles && desktopTerminal?.path === path) {
        panel.append(explorerToolbar(desktopTerminal,path));
        void renderProjectFiles();
      } else if (api.openDesktopRoot) {
        panel.append(editorExplorer(path, () => api.openDesktopRoot!(path)));
        folders.replaceChildren(editorExplorer(path, () => api.openDesktopRoot!(path)));
      }
      return;
    }
    if (layout.activity === 'git' && (fileServer || desktopTerminal || project)) {
      void renderRepositories();
      return;
    }
    if (serverMode() && !project) { info(panel,selectServerLabel()); return; }
    if (serverMode() && layout.activity === 'explorer' && !fileServer) {
      if (project?.editorFolder && api.native && api.openProjectFolder) {
        const id = project.id;
        panel.append(editorExplorer(project.editorFolder.path, () => api.openProjectFolder!(id)));
      } else info(panel,t('La conversazione non dispone di un server accessibile.','This conversation has no accessible server.'));
      return;
    }
    if (!project) { info(panel, t('Scegli o crea un progetto.', 'Choose or create a project.')); panel.append(button(t('Nuovo progetto', 'New project'), () => q('#new-project').click())); return; }

    if (!project.targetId || !data.executionContexts?.find(item => item.projectId === project?.id)?.configured && !project.workspace) {
      info(panel, t('Collega una cartella sul server per esplorarne i file.', 'Link a server folder to browse its files.'));
      panel.append(button(t('Scegli server e cartella', 'Choose server and folder'), () => { void openFolderPicker({ projectId: project?.id }); }, 'folder')); return;
    }
    const toolbar = el('div', undefined, 'wb-panel-toolbar'); toolbar.append(iconButton(t('Aggiorna file', 'Refresh files'), refreshFiles, 'refresh'), button(t('Apri cartella…', 'Open folder…'), () => { void openFolderPicker({ projectId: project?.id }); }, 'folder'));
    if ((options.bindEditor || api.editorFolder) && api.native) toolbar.append(button(t('Usa cartella dell’editor', 'Use editor folder'), () => { void (options.bindEditor ?? bindEditor)(); }));
    panel.append(toolbar);
    void renderProjectFiles();
  }
  function explorerSource() {
    const selected = project;
    const server = fileServer, desktop = !server && api.desktopFiles ? desktopTerminal : undefined;
    const rootPath = desktop?.path ?? serverRoot, target = desktop ?? server;
    if (!data || restrictedServerPath(server,rootPath) || (server && !server.canBrowse) ||
        !target && (serverMode() || !selected?.targetId || !(projectExecution()?.configured || selected.workspace))) return;
    const base = desktop ? '' : server ? `/api/workbench/servers/${encodeURIComponent(server.id)}` : `/api/projects/${encodeURIComponent(selected!.id)}/files`;
    const readDesktop = async (target: DesktopTerminalTarget, action: 'list' | 'find' | 'locate' | 'locatePath' | 'locateOutput', path: string, cursor?: string) => {
      const result = await api.desktopFiles!(target,action,path,cursor);
      if (!result || result.rootPath !== target.path)
        throw new Error(t('La cartella è cambiata. Aggiorna la vista.','The folder changed. Refresh the view.'));
      return result;
    };
    const fetchPage = async (key = '', cursor?: string) => {
      if (desktop) return readDesktop(desktop,'list',key,cursor);
      const path = server && rootPath ? (key ? rootPath.replace(/\/$/,'')+'/'+key : rootPath) : key;
      const result = await api.request<DirectoryListing>('GET',base+(server ? '/tree?' : '?')+new URLSearchParams({path,view:'explorer',...(cursor?{cursor}:{})}));
      if (server && (result.serverId !== server.id || rootPath && result.path !== path)) throw new Error(t('La destinazione è cambiata. Riapri il server.','The destination changed. Reopen the server.'));
      return rootPath && server ? {...result,rootPath} : result;
    };
    const find = async (query: string, locate: boolean|'exact' = false): Promise<WorkbenchScan> => {
      if (desktop) {
        const result = await readDesktop(desktop,locate ? (buildDirectory.test(query) ? 'locateOutput' : query.includes('/') ? 'locatePath' : 'locate') : 'find',query);
        return {...result,truncated:'truncated' in result && result.truncated === true};
      }
      return api.request<WorkbenchScan>('GET',base+(server ? '/files/find?' : '/find?')+new URLSearchParams({q:query,view:'explorer',...(locate ? {locate:locate==='exact'?'exact':'1'} : {}),...(server && rootPath ? {path:rootPath} : {})}));
    };
    return {selected, server, desktop, target, rootPath, base, fetchPage, find};
  }
  function bindUpload(source: NonNullable<ReturnType<typeof explorerSource>>, current: ()=>boolean, refresh: (parent:string)=>void) {
    const { server, desktop, selected, base } = source;
    const allowed = server ? canCreateFolder(server) : desktop ? !!api.desktopUpload :
      !!selected && !selected.editorFolder && (data?.user.role==='admin' || (data?.user.role==='operator' && data.user.id===selected.ownerId));
    if (!allowed) { uploads.bind(); return; }
    return uploads.bind({
      current: () => current() && layout.activity === 'explorer',
      write: (parent,name,content) => desktop
        ? api.desktopUpload!(desktop,relativePath(parent,desktop.path),name,content)
        : api.request<ExplorerUploadReceipt>('POST',base+'/upload',{parent,name,content}),
      refresh,
    });
  }
  function preloadExplorer(): Promise<void> {
    if (nativeExplorer) return Promise.resolve();
    const source = explorerSource();
    if (!source) return Promise.resolve();
    // The first page is sufficient for startup. Remaining pages join the
    // foreground reader and are invalidated with the scope or on refresh.
    return new Promise<void>((ready, reject) => {
      void treePages.load('',source.fetchPage,()=>!disposed,undefined,ready).then(ready,reject);
    });
  }
  async function renderProjectFiles() {
    if (nativeExplorer) return;
    const captured = epoch, revision = paneRevision, request = ++fileRequest;
    resumeExplorerSearch = undefined;
    const source = explorerSource();
    if (!source) return;
    const { selected, server, desktop, target, rootPath, base, fetchPage } = source;
    const validPane = () => valid(captured) && revision === paneRevision && request === fileRequest;
    if (contextMenuState && folders.contains(contextMenuState.anchor)) contextMenuState.close();
    const openFile = (entry: WorkbenchDirectoryEntry) => {
      if (!validPane()) return;
      const report = (reason: unknown) => {
        if (!validPane()) return;
        error(panel,reason);
        grid.message(reason instanceof Error ? reason.message : String(reason),()=>openFile(entry));
      };
      panel.querySelector('.wb-error')?.remove();
      if (entry.browseOnly && binaryFile.test(entry.name)) {
        const path = relativePath(entry.path,baseRoot());
        if (currentFile) showFile(undefined); else ++previewRequest;
        fileLocation = {name:entry.name,path:entry.path,notice:t('File senza anteprima','File without a preview')};
        treeLocation(path.split('/').slice(0,-1).join('/'),path);
        void renderProjectFiles();
        return;
      }
      if (!desktop || (explorerImageMime(entry.name) ? api.desktopImage : api.desktopText)) {
        void openProjectFile(entry,report,desktop);
        return;
      }
      const request=++previewRequest;
      const path = relativePath(entry.path,desktop.path);
      void api.desktopFiles!(desktop,'open',path).then(() => {
        if (request===previewRequest && validPane()) selectOpenedFile(path);
      }).catch(reason => {
        if (request===previewRequest) report(reason);
      });
    };
    const listing = el('div', undefined, 'wb-explorer-list');
    panel.querySelector('.wb-explorer-list')?.remove(); panel.append(listing);
    const search = el('input'); search.type='search'; search.placeholder=t('Cerca per nome…','Find by name…');
    search.setAttribute('aria-label',t('Cerca file per nome','Find files by name'));
    const tree = el('div',undefined,'wb-file-tree');
    tree.setAttribute('role','tree'); tree.setAttribute('aria-label',desktop ? t('File di Questo PC','Files on this computer') : server ? t('File del server','Server files') : t('File del progetto','Project files'));
    if (target && rootPath) {
      const openRootMenu = (x: number, y: number) => {
        contextMenu(tree, rootActions(target, rootPath, () => {
          directory = undefined; treePages.clear(); void renderProjectFiles();
        }), x, y);
      };
      tree.tabIndex = 0;
      listing.addEventListener('contextmenu', event => {
        if (event.defaultPrevented || (event.target as Element).closest('button, input, select, textarea, a')) return;
        event.preventDefault();
        openRootMenu(event.clientX, event.clientY);
      });
      tree.addEventListener('keydown', event => {
        if (event.target !== tree || (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey))) return;
        event.preventDefault();
        const bounds = tree.getBoundingClientRect();
        openRootMenu(bounds.left, bounds.top);
      });
    }
    listing.append(search,tree);
    const actions = (entry: WorkbenchDirectoryEntry) => {
      const baseRoot = directory?.rootPath ?? rootPath ?? '';
      const result: ContextAction[] = [];
      if (target && entry.kind === 'directory' && (desktop || canCreateFolder(server))) {
        const refreshBranch = () => {
          const rel = relativePath(entry.path, baseRoot);
          if (rel) expandedFolders.add(treeKey(rel));
          directory = undefined;
          treePages.clear();
          search.value = '';
          ++searchRevision;
          void renderProjectFiles();
        };
        result.push(
          { icon: 'filePlus', label: t('Nuovo file…','New file…'), action: () => createEntryDialog(entry.path, target, 'file', refreshBranch) },
          { icon: 'folderPlus', label: t('Nuova cartella…', 'New folder…'), action: () => createEntryDialog(entry.path, target, 'folder', refreshBranch) },
        );
      }
      result.push(
        {icon: 'copy', group: 'copy', label: t('Copia percorso','Copy path'),action:()=>{void copy(entry.path);}},
        {icon: 'copy', group: 'copy', label: t('Copia percorso dalla root','Copy path from root'),action:()=>{void copy(relativePath(entry.path,baseRoot) || '.');}},
      );
      if (desktop) {
        const path = relativePath(entry.path,desktop.path);
        const directory = entry.kind === 'directory' ? path : path.split('/').slice(0,-1).join('/') || '.';
        result.push({
          icon: 'terminal', group: 'open', label: entry.kind === 'directory' ? t('Apri terminale qui', 'Open terminal here') : t('Apri terminale nella cartella', 'Open terminal in folder'),
          action: () => { if (validPane()) void terminal.openSession('desktop',desktop.path,undefined,directory); },
        });
      } else if (server && canUseTerminal(server)) {
        const termPath = entry.kind === 'directory' ? entry.path : (entry.path.split('/').slice(0, -1).join('/') || baseRoot || '/');
        result.push({
          icon: 'terminal', group: 'open', label: entry.kind === 'directory' ? t('Apri terminale qui', 'Open terminal here') : t('Apri terminale nella cartella', 'Open terminal in folder'),
          action: () => { void terminal.openSession(server.id, termPath, server.label); },
        });
      }
      const projectTrash = !desktop && selected && !selected.editorFolder && !selected.serverConversationHome &&
        (!server || canCreateFolder(server) && projectPath()===rootPath && selected.targetId===server.targetId &&
          (entry.kind==='directory' || selected.workspace && selected.workspace!=='.') &&
          (!selected.serverId || selected.serverId===server.id)) &&
        (data?.user.role==='admin' || data?.user.role==='operator' && data.user.id===selected.ownerId);
      const file = entry.kind==='file';
      if (projectTrash || file && server && canCreateFolder(server)) {
        const endpoint = projectTrash ? '/api/projects/'+encodeURIComponent(selected.id)+'/files/trash' : base+'/trash';
        result.push({icon:'trash',group:'danger',label:file ? t('Elimina file…','Delete file…') : t('Sposta nel cestino…','Move to trash…'),
          action:()=>{void trashFile(entry,endpoint,!!projectTrash);}});
      }
      return result;
    };
    let searchRevision=0, folderRevision=0, timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      if (!validPane()) return;
      treePages.clear();
      void renderProjectFiles();
    };
    const grid = folderView(folders,{
      t, navigate:chooseFolder, refresh,
      search(value) {
        search.value = value;
        search.dispatchEvent(new win.Event('input'));
      },
      entry:entry=>entryButton(entry,openEntry,actions),
    });
    const baseRoot = () => directory?.rootPath ?? rootPath ?? projectPath();
    let browseOnly = true;
    const destination = bindUpload(source,validPane,path=>{
      const key = relativePath(path,baseRoot());
      treePages.invalidate(key);
      if (key) expandedFolders.add(treeKey(key));
      void renderProjectFiles();
    });
    if (destination) grid.refresh.before(uploads.button,uploads.input);
    if (target) grid.content.addEventListener('contextmenu',event=>{
      if (!validPane() || event.defaultPrevented || search.value.trim().length>=2 ||
          (event.target as Element).closest('button')) return;
      event.preventDefault();
      const root=baseRoot();
      const path=folderKey ? (desktop && root.includes('\\')
        ? root.replace(/\\$/u,'')+'\\'+folderKey.replaceAll('/','\\')
        : root.replace(/\/$/u,'')+'/'+folderKey) : root;
      const items = rootActions(target,path,refresh);
      contextMenu(grid.content,browseOnly ? items.filter(item=>item.group==='copy') : items,event.clientX,event.clientY);
    });
    const partialMessage = (result: DirectoryListing) => !desktop && result.omitted
      ? t('Elenco parziale. Aggiorna il runner del server per vedere tutti i nomi.',
        'Partial listing. Update the server runner to see all names.') : undefined;
    function openEntry(entry: WorkbenchDirectoryEntry) {
      if (!validPane()) return;
      if (entry.kind==='file') openFile(entry);
      else chooseFolder(relativePath(entry.path,baseRoot()));
    }
    function chooseFolder(key: string) {
      if (!validPane()) return;
      if (currentFile) showFile(undefined); else ++previewRequest;
      const reset = !!search.value;
      search.value = '';
      if (reset) { ++searchRevision; searching=false; resumeExplorerSearch=undefined; }
      fileLocation = undefined;
      treeLocation(key);
      if (reset) void loadBranch(tree,'');
      else {
        tree.querySelector('[aria-current]')?.removeAttribute('aria-current');
        tree.querySelector('[aria-selected]')?.removeAttribute('aria-selected');
        const branch = doc.getElementById('wb-folder-'+encodeURIComponent(key));
        if (branch && tree.contains(branch)) {
          branch.previousElementSibling?.setAttribute('aria-expanded','true');
          markTreeEntry(tree,branch.previousElementSibling as HTMLElement);
          branch.hidden=false;
          if (!branch.childNodes.length) void loadBranch(branch,key);
        }
      }
      void loadGrid();
    }
    async function loadGrid() {
      const currentFolder = ++folderRevision;
      const current = () => validPane() && currentFolder===folderRevision;
      browseOnly = true;
      destination?.();
      grid.start(folderKey,baseRoot());
      try {
        await treePages.load(folderKey,fetchPage,current,(result,_,more)=>{
          browseOnly = result.browseOnly === true;
          destination?.(browseOnly ? undefined : result.path);
          grid.show(result,false,more);
          if (fileLocation && (!more || result.entries.some(item=>item.name === fileLocation?.name))) {
            const {name,notice,path} = fileLocation;
            grid.reveal(name,notice+' · '+path,()=>void copy(path));
            fileLocation = undefined;
          }
          const partial = partialMessage(result);
          if (!more && partial) grid.message(partial);
        });
      } catch(reason) {
        if(current()) grid.message(reason instanceof Error ? reason.message : String(reason),refresh);
      }
    }
    const loadBranch = async (container: HTMLElement, key: string) => {
      const resultRevision=searchRevision;
      const current = () => validPane() && container.isConnected && resultRevision===searchRevision;
      if (!current()) return;
      container.replaceChildren(); info(container,t('Lettura cartella…','Reading folder…'));
      let shown = 0;
      try {
        await treePages.load(key,fetchPage,current,(result,append,more)=>{
          if (!key) directory = result;
          // An expanded branch can belong to a different directory from the grid.
          container.dataset.uploadParent = result.browseOnly ? '' : result.path;
          shown += result.entries.length;
          renderTree(container,result,entry=>{if(entry.kind==='file')openFile(entry);},actions,
            !more ? partialMessage(result) : undefined,(entry,row)=>{
            const relative = relativePath(entry.path,result.rootPath);
            if (treeKey(relative)===treeKey(selectedEntry || folderKey)) markTreeEntry(tree,row);
            if (entry.kind!=='directory' || entry.restriction) return;
            const child = el('div',undefined,'wb-tree-group');
            child.setAttribute('role','group');
            child.id='wb-folder-'+encodeURIComponent(relative);
            row.setAttribute('aria-controls',child.id);
            const toggle = (open: boolean) => {
              row.setAttribute('aria-expanded',String(open)); child.hidden=!open;
              if (open) chooseFolder(relative);
              else {
                expandedFolders.delete(treeKey(relative));
                if (treeKey(folderKey)===treeKey(relative) || treeKey(folderKey).startsWith(treeKey(relative)+'/')) chooseFolder(key);
              }
            };
            row.addEventListener('click',()=>toggle(child.hidden));
            row.addEventListener('keydown',event=>{
              if(event.key==='ArrowRight' || event.key==='ArrowLeft') {
                event.preventDefault();
                if (event.key==='ArrowRight' && !child.hidden) focusTreeRow(row,child.querySelector<HTMLElement>('.wb-tree-row'));
                else if (event.key==='ArrowLeft' && child.hidden) focusTreeRow(row,row.parentElement?.previousElementSibling);
                else toggle(event.key==='ArrowRight');
              }
            });
            row.append(svg('chevron')); row.lastElementChild!.classList.add('wb-tree-chevron');
            child.hidden=!expandedFolders.has(treeKey(relative));
            row.setAttribute('aria-expanded',String(!child.hidden));
            row.after(child);
            if (!child.hidden) void loadBranch(child,relative);
          },append);
        });
      } catch(reason) {
        if(current()) {
          if (!shown) container.replaceChildren();
          error(container,reason);
          container.append(button(t('Riprova','Retry'),refresh));
        }
      }
    };
    let searching = false;
    search.addEventListener('input',()=>{
      clearTimeout(timer);
      resumeExplorerSearch = undefined;
      const query=search.value.trim();
      if(query.length<2 && !searching){
        grid.search.value=search.value;
        return;
      }
      const searchId=++searchRevision;
      searching=query.length>=2;
      ++folderRevision;
      if(!searching){void loadBranch(tree,'');void loadGrid();grid.search.value=search.value;return;}
      destination?.();
      tree.replaceChildren(); info(tree,t('Ricerca dei file…','Searching files…'));
      grid.start('',baseRoot(),search.value);
      const current = () => validPane() && searchId === searchRevision;
      const searchFiles = async () => {
        if (!current()) return;
        try {
          const result = await source.find(query);
          if(!current())return;
          const results = {...result,path:result.rootPath,omitted:0,nextCursor:undefined};
          renderTree(tree,results,openEntry,actions);
          grid.show(results,true);
          for (const row of tree.querySelectorAll<HTMLButtonElement>('.wb-tree-row')) {
            const path = relativePath(row.dataset.path ?? '',result.rootPath);
            if (treeKey(path)===treeKey(selectedEntry || folderKey)) markTreeEntry(tree,row);
            const parent = path.split('/').slice(0,-1).join('/');
            if (parent) row.append(el('small',parent,'wb-search-parent'));
          }
          if(!result.entries.length)tree.replaceChildren(el('p',t('Nessun file trovato','No files found'),'wb-help'));
          if('truncated' in result && result.truncated) {
            const partial=t('Ricerca parziale. Prova con un nome più preciso.','Partial search. Try a more specific name.');
            info(tree,partial); grid.message(partial);
          }
        } catch(reason){
          if(current()){
            tree.replaceChildren();error(tree,reason);
            grid.message(reason instanceof Error ? reason.message : String(reason),()=>{void searchFiles();});
          }
        }
      };
      timer=setTimeout(() => {
        if (!current()) return;
        if (shell.classList.contains('sidebar-open') || currentView==='explorer') void searchFiles();
        else resumeExplorerSearch = () => { void searchFiles(); };
      }, 240);
    });
    async function trashFile(entry: WorkbenchDirectoryEntry, endpoint:string, projectTrash:boolean) {
      if (!validPane() || entry.restriction || entry.browseOnly) return;
      const relative=relativePath(entry.path,baseRoot());
      const path=projectTrash ? relative : entry.path;
      const {dialog:modal,body}=dialog(entry.kind==='file' ? t('Elimina file','Delete file') : t('Sposta nel cestino','Move to trash'),entry.path);
      const current=()=>validPane() && modal.open;
      info(body,t('Il contenuto verrà spostato nel cestino. Potrai copiare il percorso per recuperarlo.',
        'The item will move to the trash. You can copy the recovery path afterwards.'));
      const cancel=button(t('Annulla','Cancel'),()=>modal.close());
      const action=button(t('Sposta nel cestino','Move to trash'),()=>{
        if (!verified || !current() || action.disabled) return;
        action.disabled=cancel.disabled=true;
        void api.request<WorkbenchTrashResult>('POST',endpoint,{path,identity:verified.identity}).then(result=>{
          if(!valid(captured))return;
          if (result.path!==entry.path || !result.trashPath) throw new Error(t('Aggiorna l’elenco dei file.','Refresh the file list.'));
          ++previewRequest;
          const removed=(name:string)=>name===entry.path || name.startsWith(entry.path+'/');
          for(const name of files.keys()) if (removed(name)) files.delete(name);
          if (fileLocation && removed(fileLocation.path)) fileLocation=undefined;
          if (selectedEntry===relative || selectedEntry.startsWith(relative+'/')) selectedEntry='';
          if (folderKey===relative || folderKey.startsWith(relative+'/')) folderKey=relative.split('/').slice(0,-1).join('/');
          showFile(currentFile && !removed(currentFile) ? currentFile : undefined);
          treePages.clear();
          if (layout.activity==='explorer') void renderProjectFiles();
          if (!modal.open) return;
          body.replaceChildren(el('p',t('Spostato nel cestino','Moved to trash')),el('code',result.trashPath),
            button(t('Copia percorso di recupero','Copy recovery path'),()=>{void copy(result.trashPath);}));
        }).catch(reason=>{if(valid(captured) && modal.open){error(body,reason);cancel.disabled=false;}});
      });
      action.classList.add('primary'); action.disabled=true; body.append(cancel,action);
      cancel.focus();
      let verified: WorkbenchEntryIdentity | undefined;
      try {
        const item=await api.request<WorkbenchEntryIdentity>('GET',endpoint+'?'+new URLSearchParams({path}));
        if (!current()) return;
        if (item.path!==entry.path || item.kind!==entry.kind || item.name!==entry.name || item.restriction || item.browseOnly || !/^[a-f0-9]{64}$/u.test(item.identity))
          throw new Error(t('La voce è cambiata. Aggiorna l’elenco dei file.','The item changed. Refresh the file list.'));
        verified=item;
        action.disabled=false;
      } catch(reason){if(current())error(body,reason);}
    }
    await Promise.all([loadBranch(tree,''),loadGrid()]);
  }
  let preparationKey = '';
  let terminalPreparation: Promise<void> | undefined;
  let repositoryScan: RepositoryScan|undefined;
  function scanRepositories(host:WorkbenchServer, publish?:(page:WorkbenchScan)=>void, force=false) {
    const root = host.id === fileServer?.id ? serverRoot : host.defaultPath;
    if (force || !repositoryScan?.matches(host,root)) {
      const scan:RepositoryScan = new RepositoryScan(api,host,root,()=>repositoryScan===scan,
        t('Server cambiato. Aggiorna i repository.','Server changed. Refresh repositories.'));
      repositoryScan=scan;
      void scan.done.catch(()=>{ if (repositoryScan===scan) repositoryScan=undefined; });
    }
    if (publish) repositoryScan.display(publish);
    return repositoryScan.done;
  }
  async function renderRepositories() {
    const captured=epoch, revision=paneRevision, selectedProject=project;
    const account=options.gitAccount?.();
    if (account) panel.append(account);
    if (serverMode() && !fileServer && (selectedDesktopRoot || selectedProject?.editorFolder?.deviceRoot)) {
      if (desktopGit && desktopTerminal && (desktopGit.target.conversationId ?? '')===(currentConversationId ?? '') && desktopGit.target.choiceId===desktopTerminal.choiceId &&
          desktopGit.target.path===desktopTerminal.path && desktopGit.target.userId===desktopTerminal.userId)
        panel.append(desktopGit.toolbar,desktopGit.tree);
      else info(panel,t('Seleziona la cartella come operatore sul PC collegato per vedere i repository.',
        'Select the folder as an operator on the linked computer to see repositories.'));
      return;
    }
    const tree=el('div',undefined,'wb-repositories');
    const select=el('select'); select.setAttribute('aria-label',t('Server dei repository','Repository server'));
    select.hidden=serverMode();
    const filter=el('input'); filter.type='search';filter.placeholder=t('Cerca repository…','Find repositories…');
    filter.setAttribute('aria-label',t('Cerca repository','Find repositories'));
    const toolbar=el('div',undefined,'wb-panel-toolbar wb-repository-toolbar');
    const refresh=iconButton(t('Aggiorna repository','Refresh repositories'),()=>{void load(true);},'refresh');
    refresh.disabled=true;
    toolbar.append(select,filter,refresh);
    panel.append(toolbar,tree);
    let list:WorkbenchServersView, found:WorkbenchScan|undefined, sequence=0;
    const current=()=>valid(captured) && revision===paneRevision;
    const projects=repositoryFilter(toolbar,tree,t,()=>render());
    const render=()=>{
      if(!found || !current())return;
      const focused=tree.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).title : undefined;
      const top=tree.scrollTop;
      tree.replaceChildren();
      const query=filter.value.trim().toLocaleLowerCase();
      const results=projects.rows(found.entries,entry=>entry.path,query);
      const home = serverMode() && !currentConversationId && options.homeRepository;
      const selectedPath = home ? home(select.value) : undefined;
      for(const {entry,parent} of results){
        const active=selectedProject && entry.path===(select.value===fileServer?.id ? serverRoot : projectPath()) && list.servers.find(s=>s.id===select.value)?.targetId===project?.targetId;
        const open=button(entry.name,()=>{
          if(!current())return;
          if(home) {
            home(select.value,entry.path);
            return;
          }
          if(!selectedProject || serverMode() && !currentConversationId){
            void openFolderPicker({serverId:select.value,initialPath:entry.path,browse:true});
            return;
          }
          if(active){navigate('workspace');return;}
          if (serverMode()) {
            const chat=data?.conversations.find(item=>item.id===currentConversationId);
            if (!chat || !fileServer || chat.projectId!==selectedProject.id) return;
            const expectedWorkspace=data?.workbenchFeatures?.turnWorkspaceBinding ? conversationDestination(selectedProject,chat) : undefined;
            void openFolderPicker({serverId:fileServer.id,initialPath:entry.path,chatRoot:projectPath(),createForProjectId:selectedProject.id,
              onSelect:async choice=>{
                if (!valid(captured) || currentConversationId!==chat.id) throw new Error(t('La conversazione è cambiata.','The conversation has changed.'));
                await api.request('PATCH','/api/conversations/'+encodeURIComponent(chat.id)+'/workspace-scope',{serverId:choice.serverId,path:choice.path,...(expectedWorkspace && {expectedWorkspace})});
                await options.refresh();
              }});
            return;
          }
          if(!list.servers.find(s=>s.id===select.value)?.canBind)return;
          void openFolderPicker({serverId:select.value,initialPath:entry.path,projectId:selectedProject.id,repository:true});
        },'git');
        open.title=entry.path;
        if(home)open.setAttribute('aria-pressed',String(entry.path===selectedPath));
        else if(active)open.setAttribute('aria-current','true');
        if(selectedProject && !active && (!list.servers.find(s=>s.id===select.value)?.canBind || (data?.user.id!==selectedProject.ownerId && data?.user.role!=='admin')))open.disabled=true;
        const relative = relativePath(entry.path,found.rootPath);
        const detail = active ? (serverMode() ? t('Cartella in uso','Current folder') : t('Repository del progetto','Project repository'))
          : relative && relative !== entry.name ? relative : entry.path;
        parent.append(repositoryRow(open,detail));
        if(focused===entry.path) open.focus({preventScroll:true});
      }
      tree.scrollTop=top;
      if(!results.length && !found.nextCursor)info(tree,query?t('Nessun repository corrisponde alla ricerca.','No repositories match.'):t('Nessun repository trovato in questa root.','No repositories found in this root.'));
      if(found.nextCursor)info(tree,t('Ricerca in corso…','Searching…'));
      else if(found.truncated)info(tree,t('Alcune cartelle sono cambiate o non sono leggibili. Verifica anche la versione del runner.',
        'Some folders changed or could not be read. Check the runner version as well.'));
    };
    async function load(force=false){
      if (!current()) return;
      const id=select.value, request=++sequence, host=list?.servers.find(s=>s.id===id);
      found=undefined;projects.reset();tree.replaceChildren();
      refresh.disabled=true;
      if(!host)return;
      info(tree,t('Cerco i repository sul server…','Finding repositories on the server…'));
      try{
        await scanRepositories(host,result=>{
          if (!current() || request!==sequence) return;
          found=result;
          render();
        },force);
      }catch(reason){if(current() && request===sequence){found=undefined;projects.reset();tree.replaceChildren();error(tree,reason);}}
      finally{if(current() && request===sequence)refresh.disabled=false;}
    }
    try{
      list=serverMode() && fileServer ? {servers:[fileServer],canManage:fileServer.canManage,sshSource:'coordinator'} : await getServers();
      if(!current())return;
      const servers=list.servers.filter(server=>server.canBrowse && !restrictedServerPath(server,server.id === fileServer?.id ? serverRoot : undefined) && (!serverMode() || server.id === fileServer?.id));
      const directory = serverNames({registeredServers:list.servers}, doc.documentElement.lang);
      for (const host of namedRegistrations(servers, directory)) {
        const option=el('option',host.label+(host.rootPath?' · '+host.rootPath:'')); option.value=host.id; select.append(option);
      }
      if (!servers.length) {info(tree,t('Nessun server accessibile.','No accessible servers.'));return;}
      const path=projectPath();
      const target = data?.targets.find(t=>t.id===selectedProject?.targetId);
      const targetsOnNode = new Set(data?.targets.filter(t=>t.nodeId===target?.nodeId).map(t=>t.id));
      const preferred=servers.filter(s=>s.targetId && targetsOnNode.has(s.targetId)).sort((a,b)=>(a.rootPath?.length??0)-(b.rootPath?.length??0))
        .find(s=>!s.rootPath || path===s.rootPath || path.startsWith(s.rootPath.replace(/\/$/,'')+'/'));
      select.value=(preferred ?? servers[0]!).id;
      filter.addEventListener('input',render);select.addEventListener('change',()=>{void load();});
      await load();
    }catch(reason){if(current())error(tree,reason);}
  }
  function entryButton(entry: WorkbenchDirectoryEntry, open: (entry: WorkbenchDirectoryEntry) => void, actions: (entry: WorkbenchDirectoryEntry) => ContextAction[]) {
      const folder = entry.kind === 'directory', restriction = entry.restriction;
      const image = !folder && explorerImageMime(entry.name);
      const row = button(entry.name, () => { if (!restriction) open(entry); }, folder ? 'folder' : image ? 'image' : 'file');
      row.dataset.path = entry.path;
      row.dataset.kind = entry.kind;
      if (entry.restriction || entry.browseOnly) row.dataset.readOnly = 'true';
      let description = folder ? t('cartella', 'folder') : image ? t('immagine','image') : 'file';
      if (restriction) {
        const marker = svg(restriction === 'protected' && !adminExplorer() ? 'lock' : restriction === 'symlink' ? 'link' : 'info');
        marker.classList.add('wb-tree-restriction');
        row.append(marker);
        row.setAttribute('aria-disabled','true');
        description = restriction === 'symlink' ? t('collegamento simbolico','symbolic link')
          : restriction === 'special' ? t('file speciale','special file')
          : folder ? t('cartella protetta','protected folder') : t('file protetto','protected file');
        description += t(' · solo copia percorso',' · copy path only');
      } else if (entry.browseOnly) {
        description += t(' · sola lettura',' · read only');
      }
      row.title = restriction || entry.browseOnly ? entry.path + '\n' + description : entry.path;
      row.setAttribute('aria-label', entry.name + ' · ' + description);
      const context = (x?: number, y?: number) => {
        const items = actions(entry);
        contextMenu(row, restriction || entry.browseOnly ? items.filter(item => item.group === 'copy') : items, x, y);
      };
      row.addEventListener('contextmenu', event => { event.preventDefault(); context(event.clientX, event.clientY); });
      row.addEventListener('keydown', event => {
        if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) { event.preventDefault(); context(); }
      });
      return row;
  }
  function focusTreeRow(row: HTMLElement, target?: Element | null) {
    if (!(target instanceof win.HTMLElement) || !target.matches('.wb-tree-row')) return;
    const tree=row.closest('[role="tree"]') ?? row.parentElement;
    tree?.querySelectorAll<HTMLElement>('.wb-tree-row[tabindex="0"]').forEach(item=>{item.tabIndex=-1;});
    target.tabIndex=0;
    target.focus();
  }
  function renderTree(parent: HTMLElement, result: DirectoryListing, open: (entry: WorkbenchDirectoryEntry) => void, actions: (entry: WorkbenchDirectoryEntry) => ContextAction[], partialNotice?: string, onRow?: (entry: WorkbenchDirectoryEntry,row: HTMLButtonElement)=>void, append = false) {
    if (!append) parent.replaceChildren();
    for (const entry of result.entries) {
      const folder = entry.kind === 'directory', restriction = entry.restriction;
      const row = entryButton(entry,open,actions);
      row.classList.add('wb-tree-row');
      row.setAttribute('role','treeitem');
      row.tabIndex = parent.children.length || parent.getAttribute('role') === 'group' ? -1 : 0;
      row.addEventListener('keydown', event => {
        const tree = parent.closest('[role="tree"]') ?? parent;
        const rows = [...tree.querySelectorAll<HTMLButtonElement>('.wb-tree-row')].filter(item=>!item.closest('[hidden]')), at = rows.indexOf(row);
        let target: HTMLButtonElement | undefined;
        if (event.key === 'ArrowDown') target = rows[Math.min(at + 1, rows.length - 1)];
        if (event.key === 'ArrowUp') target = rows[Math.max(at - 1, 0)];
        if (event.key === 'Home') target = rows[0]; if (event.key === 'End') target = rows.at(-1);
        if (event.key==='ArrowLeft' && !row.hasAttribute('aria-expanded') && parent.getAttribute('role')==='group') {
          event.preventDefault(); focusTreeRow(row,parent.previousElementSibling);
        }
        if (target) { event.preventDefault(); focusTreeRow(row,target); }
        if (event.key === 'ArrowRight' && !restriction && folder && !onRow) { event.preventDefault(); open(entry); }
      }); parent.append(row);
      onRow?.(entry,row);
    }
    if (partialNotice) info(parent, partialNotice);
    else if (!parent.children.length) info(parent, result.omitted || result.nextCursor
      ? t('Nessuna voce visibile in questa pagina.', 'No visible entries on this page.')
      : t('Cartella vuota.', 'Empty folder.'));
  }
  function readFile(absolute: string, relative: string) {
    const url = fileServer
      ? `/api/workbench/servers/${encodeURIComponent(fileServer.id)}/file?path=${encodeURIComponent(absolute)}`
      : `/api/projects/${encodeURIComponent(project!.id)}/file?path=${encodeURIComponent(relative)}`;
    return api.request<WorkspaceFile>('GET',url+'&view=explorer');
  }

  async function openChatFile(target: ChatFileTarget, ref: FileReference, origin: HTMLButtonElement, messageId: string) {
    closeFileChoices?.();
    const captured = epoch, request = ++previewRequest;
    const key = JSON.stringify([messageId,ref.path,ref.suggestedPath,ref.fallbackPath,ref.directory]);
    const source = explorerSource();
    const local = !fileServer && !!project?.editorFolder;
    if (local && !nativeExplorer) return;
    const matches = () => valid(captured) && currentConversationId === target.conversationId &&
      project?.id === target.projectId && data?.user.id === target.userId && fileServer?.id === target.serverId &&
      (local ? selectedDesktopRoot ?? project?.editorFolder?.path : serverRoot ?? projectPath()) === target.path;
    const current = () => matches() && currentView === 'control' && request === previewRequest;
    if (!current()) return;
    const absolute = (path: string) => target.path.replace(/\/$/,'') + '/' + path;
    const show = (key: string, entry?: string) => {
      treeLocation(key,entry);
      activate('explorer');
      if (layout.activity !== 'explorer' || !matches()) return false;
      if (win.innerWidth <= 720) setPanelOpen('sidebar',false);
      return true;
    };
    const reveal = async (path: string) => {
      if (!current() || !source) return false;
      const parts = path.split('/');
      // Generated build directories can be visible but protected. Select
      // the directory entry without traversing it or fetching an executable.
      const blocked = adminExplorer() ? -1 : parts.findIndex(part=>buildDirectory.test(part));
      if (blocked >= 0) {
        const verified = await source.find(path,'exact');
        if (!current()) return false;
        if (target.path.startsWith('/') && verified.rootPath !== target.path.replace(/\/$/,'')) throw new Error(t('La cartella è cambiata. Aggiorna la vista.','The folder changed. Refresh the view.'));
        if (!verified.entries.some(entry=>!entry.restriction && entry.path===verified.rootPath.replace(/\/$/,'')+'/'+path &&
          entry.kind===(ref.directory?'directory':'file'))) throw new ApiError(t('Percorso non trovato','Path not found'),404,'PATH_NOT_FOUND');
      }
      const key = parts.slice(0,blocked >= 0 ? blocked : ref.directory ? parts.length : -1).join('/');
      const select = blocked >= 0 ? parts[blocked] : ref.directory ? undefined : parts.at(-1);
      treePages.invalidate(key);
      // Transfer the stream to Explorer as soon as the target is visible.
      // Later pages can load in the background without delaying navigation.
      let found = false;
      await treePages.load(key,source.fetchPage,()=>current() && !found,page=>{
        if (!select) { found = true; return; }
        const entry = page.entries.find(item=>item.name === select);
        if (!entry) return;
        if (entry.restriction && !(blocked >= 0 && entry.restriction === 'protected'))
          throw new Error(t('Percorso non accessibile in questa chat.','Path not accessible in this chat.'));
        found = entry.kind === (blocked >= 0 ? 'directory' : 'file');
      });
      if (!current()) return false;
      if (!found) throw new ApiError(t('Percorso non trovato','Path not found'),404,'PATH_NOT_FOUND');
      fileLocation = select ? {name:select,path:absolute(path),notice:blocked >= 0
        ? t('Percorso verificato nella cartella protetta','Verified path in protected folder')
        : t('File senza anteprima','File without a preview')} : undefined;
      return show(key,select ? [key,select].filter(Boolean).join('/') : undefined);
    };
    const open = async (path: string) => {
      if (!current()) return;
      if (!nativeExplorer && (ref.directory || binaryFile.test(path) || (!adminExplorer() && buildDirectory.test(path)))) return reveal(path);
      let file: WorkspaceFile;
      try {
        if (nativeExplorer) {
          if (!api.openChatFile) throw new Error(t('Editor non disponibile.','Editor unavailable.'));
          await api.openChatFile(target,path,ref.line,ref.column,ref.directory);
          return current();
        }
        if (!source) throw new Error(t('Cartella non disponibile.','Folder unavailable.'));
        file = await readFile(absolute(path),path);
      } catch (error) {
        if (!current()) return;
        if (!nativeExplorer && error instanceof ApiError &&
            ['chat_file_preview','FILE_ENCODING','FILE_LIMIT','IMAGE_LIMIT','IMAGE_FORMAT'].includes(error.code))
          return reveal(path);
        throw error;
      }
      if (!current()) return false;
      fileLocation = undefined;
      if (!show(path.split('/').slice(0,-1).join('/'),path)) return false;
      files.set(absolute(path),file);
      showFile(absolute(path),ref);
    };
    try {
      await visitChatDestination(ref,target.path,{
        current,open,t,previous:resolvedLinks.get(key),
        remember:path=>{
          if (!matches() || ref.exact) return;
          if (resolvedLinks.size>=128) resolvedLinks.delete(resolvedLinks.keys().next().value!);
          resolvedLinks.set(key,path);
        },
        find:async name=>{
          if (!source) throw new Error(t('File non trovato nella cartella della chat.','File not found in the chat folder.'));
          return source.find(name,true);
        },
        choose:paths=>new Promise(resolve=>{
          // Only a genuine collision needs input. Keep the choices next to
          // this link and leave the rest of the conversation usable.
          if (!origin.isConnected) { resolve(undefined); return; }
          const list = el('span',undefined,'wb-file-choices');
          const label = t('Più percorsi corrispondenti','Matching paths');
          list.setAttribute('role','group');
          list.setAttribute('aria-label',label);
          const finish = (path?: string) => {
            list.remove();
            closeFileChoices = undefined;
            resolve(path);
          };
          closeFileChoices = ()=>finish();
          const cancel = () => { finish(); origin.focus({preventScroll:true}); };
          const heading = el('span',label);
          heading.append(iconButton(t('Chiudi','Close'),cancel,'close'));
          list.append(heading);
          for (const path of paths) list.append(button(path,()=>finish(path),ref.directory?'folder':'file'));
          list.addEventListener('keydown',event=>{
            if (event.key==='Escape') {event.stopPropagation();cancel();}
          });
          origin.after(list);
          list.querySelector<HTMLButtonElement>(':scope > button')?.focus({preventScroll:true});
          list.scrollIntoView?.({block:'nearest'});
        }),
      });
    } catch (error) { if (current()) throw error; }
  }

  async function openProjectFile(entry: WorkbenchDirectoryEntry, report: (reason: unknown) => void, desktop?: DesktopTerminalTarget) {
    const selected = project, server = fileServer;
    if (!selected && !server && !desktop) return;
    const captured = epoch, revision = paneRevision, request = ++previewRequest;
    const current = () => valid(captured) && revision === paneRevision && request === previewRequest;
    const path = relativePath(entry.path, desktop?.path ?? directory?.rootPath ?? projectPath());
    try {
      const file = !desktop ? await readFile(entry.path,path) : explorerImageMime(entry.name)
        ? await api.desktopImage!(desktop,path) : await api.desktopText!(desktop,path);
      if (!current()) return;
      if (shell.hasAttribute('data-awaiting-chat')) {
        selectOpenedFile(path);
        const preview = dialog(entry.name,entry.path);
        fileDialogs.add(preview.dialog);
        updatePreview();
        preview.dialog.addEventListener('close', () => { fileDialogs.delete(preview.dialog); updatePreview(); }, { once: true });
        preview.dialog.classList.add('wb-preview-dialog');
        preview.body.append(filePreview(doc,file,t));
        if (desktop && !file.imageMime) preview.body.append(nativeFileButton(desktop,path));
        return;
      }
      files.set(entry.path, file);
      showFile(entry.path);
      if (win.innerWidth <= 720) setPanelOpen('sidebar',false);
    } catch (reason) { if (current()) report(reason); }
  }
  function nativeFileButton(target: DesktopTerminalTarget, relative:string) {
    return button(t('Apri in VS Code','Open in VS Code'),()=>{
      void api.desktopFiles!(target,'open',relative).catch(reason=>{
        if (target === desktopTerminal) error(panel,reason);
      });
    },'edit');
  }
  // Read-only previews can change outside the editor (terminal, run or other
  // window). Revalidate on explicit refresh and when returning to a cached tab.
  async function refreshPreview(path:string) {
    const cached=files.get(path);
    if (!cached || currentFile!==path || (!project && !fileServer)) return;
    const request=++previewRequest, captured=epoch;
    const local=!fileServer && desktopTerminal;
    const relative=relativePath(path,local ? local.path : directory?.rootPath ?? serverRoot ?? projectPath());
    const current=()=>valid(captured) && request===previewRequest && currentFile===path && files.get(path)===cached;
    const toolbar=editor.querySelector('.wb-file-toolbar');
    const status=el('span',t('Aggiornamento…','Refreshing…'),'wb-preview-state');
    status.setAttribute('role','status');
    toolbar?.querySelector('.wb-preview-state')?.remove();
    toolbar?.append(status);
    try {
      const file=local ? (cached.imageMime ? await api.desktopImage!(local,relative) : await api.desktopText!(local,relative))
        : await readFile(path,relative);
      if(!current()) return;
      if(file.sha256===cached.sha256) {status.remove();return;}
      const focus=doc.activeElement;
      const tab=focus?.closest('#wb-document-tabs'), reload=focus===toolbar?.querySelector('.wb-refresh-preview');
      const scroll=editor.scrollTop;
      files.set(path,file);
      showFile(path);
      editor.scrollTop=scroll;
      if(tab || reload) (reload ? editor.querySelector<HTMLElement>('.wb-refresh-preview') :
        tabs.querySelector<HTMLElement>('[aria-selected="true"]'))?.focus({preventScroll:true});
    } catch (reason) {
      if (!current()) return;
      if (reason instanceof ApiError && [401,403].includes(reason.status)) {
        files.delete(path);
        showFile(undefined);
        error(panel,reason);
      } else status.textContent=t('Anteprima non aggiornata','Preview out of date');
    }
  }
  function showFile(path: string | undefined, ref?: FileReference) {
    ++previewRequest;
    // Chat navigation already set the verified relative path before
    // activating Explorer. Tree data may still be on its way.
    if (path && !ref) selectOpenedFile(relativePath(path,selectedDesktopRoot ?? directory?.rootPath ?? serverRoot ?? projectPath()));
    currentFile = path; const conversation = q('.conversation'); conversation.dataset.document = path ? 'file' : 'chat';
    updatePreview();
    folders.hidden = !!path;
    tabs.replaceChildren(); tabs.hidden = !files.size; editor.replaceChildren(); editor.hidden = !path;
    if (files.size) {
      const chat = button(t('Chat', 'Chat'), () => { navigate('control'); tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }, 'conversations'); chat.setAttribute('role', 'tab'); chat.setAttribute('aria-selected', String(!path)); tabs.append(chat);
      for (const [name,preview] of files) {
        const item = el('div', undefined, 'wb-file-tab');
        const tab = button(name.split(/[\\/]/u).at(-1)!, () => {
          if (currentView !== 'explorer') options.navigate('explorer');
          showFile(name);
          void refreshPreview(name);
          tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
        }, preview.imageMime ? 'image' : 'file');
        item.setAttribute('role','presentation');
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-selected',String(path === name));
        tab.title = name;
        item.append(tab,iconButton(t('Chiudi '+name,'Close '+name),() => {
          files.delete(name);
          showFile(currentFile === name ? undefined : currentFile);
          tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
        },'close'));
        tabs.append(item);
      }
    }
    const file = path ? files.get(path) : undefined;
    if (file) {
      const local = !fileServer && desktopTerminal;
      const relative = relativePath(path!,local ? local.path : directory?.rootPath ?? serverRoot ?? projectPath());
      const toolbar = el('div',undefined,'wb-file-toolbar');
      const location = el('span',relative,'wb-reader-path');
      location.title = path!;
      const readonly = el('span',undefined,'wb-reader-access');
      readonly.title = t('Sola lettura','Read only');
      readonly.append(svg(adminExplorer() ? 'eye' : 'lock'),el('span',readonly.title));
      toolbar.append(svg(file.imageMime ? 'image' : 'file'),location,
        iconButton(t('Copia percorso relativo','Copy relative path'),()=>void copy(relative),'copy'),readonly);
      if (local && !file.imageMime) toolbar.append(nativeFileButton(local,relative));
      const digest = iconButton(t('Copia SHA-256','Copy SHA-256'),()=>void copy(file.sha256),'shield');
      digest.title += ' · '+file.sha256;
      const reload=iconButton(t('Ricarica anteprima','Reload preview'),()=>void refreshPreview(path!),'refresh');
      reload.classList.add('wb-refresh-preview');
      toolbar.append(digest,reload);
      const preview = filePreview(doc,file,t,ref);
      editor.append(toolbar,preview);
      tabs.querySelector('[aria-selected="true"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
      if (ref) preview.querySelector<HTMLElement>('[tabindex="0"]:not([hidden])')?.focus({preventScroll:true});
    }
    renderStatus();
  }
  async function getServers(): Promise<WorkbenchServersView> { const result = await api.request<WorkbenchServersView>('GET', '/api/workbench/servers'); if (!Array.isArray(result.servers)) throw new Error(t('Gestione server non disponibile su questo coordinator.', 'Server management is unavailable on this coordinator.')); return result; }
  function namedRegistrations(registrations: WorkbenchServer[], directory: ReturnType<typeof serverNames>): WorkbenchServer[] {
    return serversByName(registrations.map(server => ({...server,label:directory.registration(server.id) ?? server.label})),doc.documentElement.lang);
  }
  const registryVisible = () => currentView === 'servers' && serverRegistry.isConnected && !!data && data.user.id !== 'guest';
  const registrationKey = () => JSON.stringify([doc.documentElement.lang, data?.user.id, data?.user.role, data?.registeredServers, data?.targets]);
  const registeredTargets = new Map<string,{label:string;path?:string}>();
  function showServerRegistry() {
    if (registryVisible() && registryKey !== registrationKey()) void renderServers();
  }
  async function refreshServerRegistry() {
    registryKey = undefined;
    try { await options.refresh(); } finally { showServerRegistry(); }
  }
  async function renderServers() {
    if (!registryVisible()) return;
    clearServerList();
    registryKey = registrationKey();
    const captured = epoch, request = serverRequest;
    const current = () => registryVisible() && valid(captured) && request === serverRequest;
    info(serverList, t('Lettura server…', 'Loading servers…'));
    try {
      const result = await getServers();
      if (!current()) return;
      const groups = groupRegisteredServers(result.servers, doc.documentElement.lang);
      registeredTargets.clear();
      for (const group of groups) {
        for (const entry of group.roots) {
          if (!entry.targetId || registeredTargets.has(entry.targetId)) continue;
          const path = entry.canBrowse && entry.rootAccess !== 'restricted' ? entry.rootPath ?? entry.defaultPath : undefined;
          registeredTargets.set(entry.targetId,{label:group.label,path});
        }
      }
      serverList.replaceChildren();
      const toolbar = el('div', undefined, 'wb-panel-toolbar wb-registry-toolbar');
      if (result.canManage) toolbar.append(button(t('Aggiungi server', 'Add server'), () => {
        if (data?.user.role === 'admin') void importCoordinatorAliases();
        else void importSsh();
      }, 'plus'));
      const tools: ContextAction[] = [{icon: 'refresh', label: t('Aggiorna elenco','Refresh list'),action:()=>{void renderServers();}}];
      if (result.canManage) tools.push({icon: 'download', label: t('Importa SSH','Import SSH'),action:()=>{void importSsh();}});
      if (result.canManage && data?.user.role !== 'admin') tools.push({icon: 'plus', label: t('Registrazione manuale','Manual registration'),action:()=>serverForm()});
      const listMenu = iconButton(t('Opzioni server','Server options'), () => contextMenu(listMenu,tools), 'more');
      listMenu.setAttribute('aria-haspopup','menu'); toolbar.append(listMenu); serverList.append(toolbar);
      for (const group of groups) {
        const card = registrationRow(group.preferred, group.label, true);
        card.dataset.machineKey = group.key;
        const roots = group.roots.filter(entry => entry.canBrowse || entry.canManage);
        if (roots.some(entry => entry.id !== group.preferred.id)) {
          const details = button(t('Radici registrate','Registered roots'), () => {
            const modal = dialog(t('Radici registrate','Registered roots'),group.label);
            registeredRootsDialog = modal.dialog;
            for (const entry of roots) modal.body.append(registrationRow(entry,group.label,false));
          }, 'layers');
          details.dataset.action = 'registered-roots';
          card.querySelector('.wb-server-actions')!.prepend(details);
        }
        serverList.append(card);
      }
      if (!groups.length) info(serverList,t('Nessun server attivo.','No active servers.'));
      const archived = serversByName(result.servers.filter(entry => entry.state === 'archived' && entry.canManage),doc.documentElement.lang);
      if (archived.length) {
        const details = el('details',undefined,'wb-archived-servers');
        details.append(el('summary',t('Server archiviati','Archived servers')));
        for (const entry of archived) details.append(registrationRow(entry,entry.label,false));
        serverList.append(details);
      }
    } catch (reason) {
      if (current()) {
        serverList.replaceChildren(); error(serverList, reason);
        serverList.append(button(t('Riprova', 'Retry'), () => { void renderServers(); }));
      }
    } finally {
      if (request === serverRequest && !serverRegistry.isConnected) registryKey = undefined;
    }
  }
  function registrationRow(server: WorkbenchServer, name: string, machine: boolean) {
    const row = el('section',undefined,machine ? 'wb-server-card wb-server-machine' : 'wb-server-card wb-registration');
    row.dataset.serverId = server.id;
    const heading = el('h3',name,'wb-server-name');
    const actions = el('div',undefined,'wb-panel-toolbar wb-server-actions');
    const status = el('div',undefined,'wb-server-state');
    status.setAttribute('role','status');
    const archived = server.state === 'archived';
    const restricted = server.rootAccess === 'restricted' || (!server.canBrowse && !server.canManage);
    const path = restricted ? undefined : server.defaultPath ?? server.rootPath;
    row.append(heading);
    if (restricted) row.append(restrictedRootNotice());
    else if (path) row.append(el('code',path,'wb-server-path'));
    const displayState = (state: string, message: string, checkedAt?: string) => {
      status.dataset.state = state; status.replaceChildren(el('span',message));
      if (checkedAt && Number.isFinite(Date.parse(checkedAt))) {
        const time = el('time',new Intl.DateTimeFormat(doc.documentElement.lang || 'it', {dateStyle:'short', timeStyle:'short'}).format(new Date(checkedAt)));
        time.dateTime = checkedAt; status.append(doc.createTextNode(' · '),time);
      }
    };
    if (archived) displayState('archived',t('Archiviato','Archived'));
    else if (!restricted) {
      if (server.state === 'unavailable') displayState('unavailable',t('Collegamento non disponibile','Connection unavailable'));
      else if (server.state === 'pending') displayState('pending',t('Da configurare','Setup needed'));
      else if (server.observation) displayState('verified',t('Collegamento verificato','Connection verified'),server.observation.checkedAt);
      else displayState('configured',t('Da verificare','Awaiting verification'));
    }
    const canOpen = server.canBrowse && !restricted && !archived;
    if (canOpen) {
      const open = button(t('Apri file','Open files'), () => {
        void openFolderPicker({serverId:server.id, initialPath:path, browse:true, connect:server.kind === 'ssh'});
      },'folder');
      open.dataset.action = 'open-server-files'; actions.append(open);
    }
    if (!archived) {
      const verify = button(t('Verifica collegamento','Verify connection'),async () => {
        if (verify.disabled) return;
        const captured = epoch;
        verify.disabled = true;
        displayState('checking',t('Verifica in corso…','Checking connection…'));
        try {
          const proof = await api.request<ServerAttestation>('POST','/api/workbench/servers/'+encodeURIComponent(server.id)+'/verify',path ? {path} : {});
          if (valid(captured) && row.isConnected) displayState('verified',t('Collegamento verificato','Connection verified'),proof.checkedAt);
        } catch {
          if (valid(captured) && row.isConnected) displayState('unavailable',t('Verifica non riuscita','Verification failed'));
        } finally {
          if (valid(captured) && row.isConnected) verify.disabled = false;
        }
      },'activity');
      verify.dataset.action = 'verify-server'; verify.disabled = !canOpen;
      if (restricted) verify.title = t('La cartella iniziale è riservata.','Access to the starting folder is restricted.');
      else if (!canOpen) verify.title = t('Completa prima la configurazione del server.','Finish setting up the server first.');
      actions.append(verify);
      if (data?.user.role === 'admin' && server.canManage && server.sshAlias && !server.targetId) actions.append(button(t('Prepara server', 'Prepare server'), () => provisionServer(server)));
    }
    if (server.canManage) {
      const entries: ContextAction[] = [
        {icon: 'edit', label: t('Modifica','Edit'),action:()=>serverForm(server)},
        {icon: 'share', label: t('Condividi server','Share server'),action:()=>{void shareServer(server);}},
        archived ? {icon: 'refresh', label: t('Ripristina collegamento','Restore connection'),action:()=>{void restoreServer(server,row);}}
          : {icon: 'layers', group: 'danger', label: t('Archivia','Archive'),action:()=>archiveServer(server)},
      ];
      if (!archived && server.canUpdateRunner && data?.user.role==='admin')
        entries.splice(1,0,{icon:'refresh',label:t('Aggiorna runner','Update runner'),action:()=>provisionServer(server)});
      const menu = iconButton(t(`Opzioni di ${name}`,`Options for ${name}`),()=>contextMenu(menu,entries),'more');
      menu.setAttribute('aria-haspopup','menu'); actions.append(menu);
    }
    row.append(status,actions);
    return row;
  }
  function serverForm(server?: WorkbenchServer) {
    const { dialog: modal, body } = dialog(server ? t('Modifica server', 'Edit server') : t('Registra server', 'Register server'), t('Associa un runner autorizzato. Chiavi private e comandi SSH non vengono accettati da questo modulo.', 'Bind an authorized runner. Private keys and SSH commands are not accepted in this form.'));
    const form = el('form'), label = el('input'), target = el('select'), path = el('input'); label.value = server?.label ?? ''; label.required = true; path.value = server?.rootPath ?? ''; path.placeholder = t('Radice registrata del runner', 'Registered runner root');
    const placeholder = el('option', t('Seleziona runner autorizzato', 'Select authorized runner')); placeholder.value = ''; target.append(placeholder);
    const targets = (data?.targets ?? []).map(item => ({id:item.id,...(registeredTargets.get(item.id) ?? {label:item.label})}));
    for (const item of serversByName(targets,doc.documentElement.lang)) {
      const sharedName = item.path && targets.some(other => other.id !== item.id && other.label === item.label);
      const option = el('option', sharedName ? item.label + ' · ' + item.path : item.label); option.value = item.id; target.append(option); } target.value = server?.targetId ?? ''; target.required = data?.user.role === 'admin'; target.disabled = data?.user.role !== 'admin'; path.readOnly = data?.user.role !== 'admin';
    for (const [name, field] of [[t('Nome', 'Name'), label], [t('Runner di esecuzione', 'Execution runner'), target], [t('Cartella iniziale', 'Initial folder'), path]] as const) { const wrap = el('label', name, 'wb-field'); wrap.append(field); form.append(wrap); }
    const submit = el('button', t('Salva server', 'Save server'), 'button primary'); submit.type = 'submit'; form.append(submit); body.append(form); const captured = epoch;
    form.addEventListener('submit', async event => { event.preventDefault(); submit.disabled = true; try { await api.request(server ? 'PATCH' : 'POST', `/api/workbench/servers${server ? '/' + encodeURIComponent(server.id) : ''}`, { label: label.value, ...(data?.user.role === 'admin' ? { targetId: target.value, ...(path.value.trim() ? { rootPath: path.value.trim() } : {}) } : {}), ...(server ? { expectedVersion: server.version } : {}) }); if (!valid(captured)) return; modal.close(); await refreshServerRegistry(); } catch (reason) { if (valid(captured) && modal.isConnected) error(body, reason); } finally { submit.disabled = false; } });
  }
  async function shareServer(server: WorkbenchServer) {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Condividi server','Share server'),serverMode()
      ? t('Scegli chi può leggere i file e chi può avviare conversazioni di sviluppo su questo server.','Choose who can read files and who can start development conversations on this server.')
      : t('La lettura dei file e il diritto di associare progetti sono permessi distinti. I file riservati restano esclusi.', 'Reading files and binding projects are separate permissions. Sensitive files remain excluded.'));
    info(body, t('Lettura collaboratori…', 'Loading collaborators…'));
    try {
      const result = await api.request<{ users: Array<{id:string;name:string;role:string}> }>('GET', '/api/workbench/server-members');
      if (!valid(captured) || !modal.isConnected) return; body.replaceChildren();
      const selected = new Map<string,string>([...server.memberIds.map(id => [id, 'read'] as [string,string]), ...(server.developerIds ?? []).map(id => [id, 'develop'] as [string,string])]);
      for (const user of result.users.filter(item => item.id !== server.ownerId && item.id !== data?.user.id)) {
        const row = el('label', undefined, 'wb-share-user'), select = el('select');
        for (const [value, label] of [['none', t('Nessun accesso', 'No access')], ['read', t('Leggere file', 'Read files')], ...(['admin','operator'].includes(user.role) ? [['develop', serverMode() ? t('Lavorare sul server', 'Work on the server') : t('Leggere e usare nei progetti', 'Read and use in projects')]] : [])]) { const option = el('option', label); option.value = value; select.append(option); }
        select.value = server.developerIds?.includes(user.id) ? 'develop' : server.memberIds.includes(user.id) ? 'read' : 'none'; selected.set(user.id, select.value); select.addEventListener('change', () => selected.set(user.id, select.value)); row.append(el('span', `${user.name} · ${user.role}`), select); body.append(row);
      }
      const owner = el('select');
      if (data?.user.role === 'admin') { const wrap = el('label', t('Proprietario del server', 'Server owner'), 'wb-field'); const none = el('option', t('Amministrazione del coordinator', 'Coordinator administration')); none.value = ''; owner.append(none); for (const user of result.users.filter(item => ['admin','operator'].includes(item.role))) { const item = el('option', user.name); item.value = user.id; owner.append(item); } owner.value = server.ownerId ?? ''; wrap.append(owner); body.append(wrap); }
      let shareRoot: HTMLInputElement | undefined;
      if (data?.user.role === 'admin' && server.rootFilesShared !== undefined) {
        shareRoot = el('input'); shareRoot.type = 'checkbox'; shareRoot.checked = server.rootFilesShared;
        const row = el('label',undefined,'wb-alias');
        row.append(shareRoot,el('span',t('Condividi i file della radice registrata','Share files in the registered root')));
        const help = el('p',t('Salvando, applichi alla radice gli accessi scelti qui. Le sottocartelle riservate e le chat private conservano i propri permessi.',
          'Saving applies the access selected here to the root. Restricted subfolders and private chats keep their own permissions.'),'wb-help');
        help.id = 'wb-root-sharing-help-'+server.id;
        shareRoot.setAttribute('aria-describedby',help.id);
        body.append(row,help);
      }
      const save = button(t('Salva accessi', 'Save access'), async () => {
        if (save.disabled) return;
        save.disabled = true;
        try {
          await api.request('PATCH', `/api/workbench/servers/${encodeURIComponent(server.id)}`, {
            expectedVersion:server.version,
            memberIds:[...selected].filter(([,role])=>role==='read').map(([id])=>id),
            developerIds:[...selected].filter(([,role])=>role==='develop').map(([id])=>id),
            ...(owner.value && owner.value !== server.ownerId ? {ownerId:owner.value} : {}),
            ...(shareRoot && {shareRootFiles:shareRoot.checked}),
          });
          if (valid(captured) && modal.isConnected) {
            modal.close(); await refreshServerRegistry();
          }
        } catch (reason) { if (valid(captured) && modal.isConnected) error(body,reason); }
        finally { save.disabled = false; }
      });
      save.classList.add('primary'); body.append(save);
    } catch (reason) { if (valid(captured) && modal.isConnected) { body.replaceChildren(); error(body, reason); } }
  }
  async function restoreServer(server: WorkbenchServer, parent: HTMLElement) { const captured=epoch; try { await api.request('PATCH', `/api/workbench/servers/${encodeURIComponent(server.id)}`, {expectedVersion:server.version,archived:false});if(valid(captured))await refreshServerRegistry(); } catch(reason) { if(valid(captured))error(parent,reason); } }
  function archiveServer(server: WorkbenchServer) { const { dialog: modal, body } = dialog(t('Archivia server', 'Archive server'), server.label); info(body, t('Il collegamento viene archiviato. I file sul server non vengono cancellati.', 'The connection is archived. Server files are not deleted.')); const captured = epoch; body.append(button(t('Conferma archiviazione', 'Confirm archive'), () => { void (async () => { try { await api.request('DELETE', `/api/workbench/servers/${encodeURIComponent(server.id)}`, { expectedVersion: server.version }); if (valid(captured)) { modal.close(); await refreshServerRegistry(); } } catch (reason) { if (valid(captured)) error(body, reason); } })(); })); }
  function provisionServer(server: WorkbenchServer) {
    const captured = epoch;
    const update=!!server.canUpdateRunner;
    const { dialog: modal, body } = update ? dialog(t('Aggiorna runner','Update runner'),t('Verifica la macchina e le autorizzazioni prima di confermare. Il server, le cartelle e le chat restano associati.', 'Verify the machine and permissions before confirming. The server, folders and chats stay linked.')) : dialog(t('Prepara server SSH', 'Prepare SSH server'), t('Il coordinator usa il proprio alias SSH e verifica la macchina. Dopo la conferma installa il runner e registra una cartella autorizzata.', 'The coordinator uses its own SSH alias and verifies the machine. After confirmation it installs the runner and registers an authorized folder.'));
    const rootPath = el('input'); rootPath.placeholder = t('Home dell’utente SSH (predefinita)', 'SSH user home (default)'); const field = el('label', t('Cartella autorizzata sul server', 'Authorized server folder'), 'wb-field'); field.append(rootPath); const preview = el('div'); body.append(el('strong', server.sshAlias)); if(!update) body.append(field);
    const check = button(t('Verifica e mostra anteprima', 'Verify and preview'), () => { void (async () => { check.disabled = true; preview.replaceChildren(); try {
      const proof = await api.request<ServerProvisionPreview>('POST', `/api/workbench/servers/${encodeURIComponent(server.id)}/provision/preview`, rootPath.value.trim() ? {rootPath:rootPath.value.trim()} : {});
      if (!valid(captured) || !modal.isConnected) return;
      for (const [name,value] of [[t('Alias SSH', 'SSH alias'),proof.sshAlias],[t('Cartella', 'Folder'),proof.rootPath],[t('Identità macchina', 'Machine identity'),proof.machineIdentity],['Node.js',proof.nodeVersion],[t('Journal persistente', 'Persistent journal'),proof.journalDirectory],['Runner SHA-256',proof.runnerDigest]]) { const row = el('div', undefined, 'wb-provision-fact'); row.append(el('strong',name),el('code',value)); preview.append(row); }
      info(preview, proof.reusesExistingJournal ? t('Il journal esistente verrà conservato.', 'The existing journal will be retained.') : t('Verrà creato un journal persistente fuori dai progetti.', 'A persistent journal will be created outside projects.'));
      for (const diagnostic of proof.diagnostics) info(preview,diagnostic);
      const apply = button(update ? t('Conferma aggiornamento','Confirm update') : t('Installa runner e registra server', 'Install runner and register server'), () => { void (async () => { apply.disabled = true; try { await api.request('POST', `/api/workbench/servers/${encodeURIComponent(server.id)}/provision`, {previewId:proof.id}); if (valid(captured)) { modal.close(); await refreshServerRegistry(); } } catch (reason) { if (valid(captured) && modal.isConnected) error(preview,reason); } finally { apply.disabled = false; } })(); }); apply.classList.add('primary'); preview.append(apply);
    } catch (reason) { if (valid(captured) && modal.isConnected) error(preview,reason); } finally { check.disabled = false; } })(); }); body.append(check,preview);
  }
  async function importCoordinatorAliases() {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Aggiungi server', 'Add server'),
      t('Seleziona uno o più alias SSH configurati sulla macchina che ospita YED1Z. Per attivare un nuovo collegamento, scegli Prepara server dopo l’importazione.',
        'Select one or more SSH aliases configured on the machine running YED1Z. After importing, choose Prepare server to activate a new connection.'));
    const aliases = el('div');
    info(aliases,t('Lettura alias…','Loading aliases…'));
    body.append(aliases,button(t('Collega un runner già configurato','Link an existing runner'),() => { modal.close(); serverForm(); }));
    const current = () => valid(captured) && modal.isConnected;
    try {
      const result = await api.request<SshImportPreview>('GET','/api/workbench/ssh/aliases');
      if (!current()) return;
      aliases.replaceChildren();
      for (const diagnostic of result.diagnostics) info(aliases,diagnostic);
      if (!result.aliases.length) {
        info(aliases,t('Configura un alias in ~/.ssh/config sul coordinator, poi riapri questo elenco.',
          'Add an alias to ~/.ssh/config on the coordinator, then reopen this list.'));
        return;
      }
      const selected = new Set<string>();
      const apply = button(t('Importa alias selezionati','Import selected aliases'), async () => {
        if (!selected.size || apply.disabled) return;
        apply.disabled = true;
        try {
          await api.request('POST','/api/workbench/servers/import-coordinator',{aliases:[...selected]});
          if (current()) { modal.close(); await refreshServerRegistry(); }
        } catch (reason) { if (current()) { error(aliases,reason); apply.disabled = !selected.size; } }
      });
      apply.classList.add('primary'); apply.disabled = true;
      const entries = result.aliases.map(alias => ({...alias,label:alias.alias}));
      for (const alias of serversByName(entries,doc.documentElement.lang)) {
        const row = el('label',undefined,'wb-alias'), check = el('input');
        check.type = 'checkbox'; check.disabled = !!alias.registered;
        check.addEventListener('change',() => {
          if (check.checked) selected.add(alias.alias); else selected.delete(alias.alias);
          apply.disabled = !selected.size;
        });
        const host = alias.hostname?.includes(':') ? '[' + alias.hostname + ']' : alias.hostname;
        const endpoint = host && (alias.username ? alias.username + '@' : '') + host + ':' + (alias.port ?? 22);
        const status = alias.registered ? t('Già registrato','Already registered') : undefined;
        row.append(check,el('span',[alias.alias,endpoint,status].filter(Boolean).join(' · ')));
        aliases.append(row);
        for (const diagnostic of alias.diagnostics) info(aliases,diagnostic);
      }
      aliases.append(apply);
    } catch (reason) { if (current()) { aliases.replaceChildren(); error(aliases,reason); } }
  }
  async function importSsh() {
    const { dialog: modal, body } = dialog(t('Importa alias SSH', 'Import SSH aliases'), t('Carica il file config di OpenSSH o incolla gli alias. Nessuna chiave privata. Include e regole non supportate sono segnalati prima di importare.', 'Load your OpenSSH config file or paste aliases. No private keys. Unsupported Include directives and rules are reported before import.'));
    const text = el('textarea'), upload = el('input'), preview = el('div'), captured = epoch;
    text.rows = 9; text.placeholder = 'Host my-server\n  HostName server.example\n  User developer'; text.setAttribute('aria-label', t('Configurazione SSH', 'SSH configuration')); upload.type = 'file'; upload.setAttribute('aria-label', t('File config SSH', 'SSH config file'));
    upload.addEventListener('change', async () => { const file = upload.files?.[0]; if (!file) return; if (file.size > 128000) { error(preview, t('Il file supera 128.000 byte.', 'File exceeds 128,000 bytes.')); return; } const content = await file.text(); if (valid(captured) && modal.isConnected) text.value = content; });
    body.append(upload, text); text.addEventListener('input', () => preview.replaceChildren());
    if (options.importEditorSsh || api.importSshConfig) body.append(button(t('Scegli config dall’editor', 'Choose config in editor'), () => { void (options.importEditorSsh ?? api.importSshConfig)!().then(content => { if (content !== undefined && valid(captured) && modal.isConnected) text.value = content; }).catch(reason => error(preview, reason)); }));
    body.append(button(t('Analizza alias', 'Preview aliases'), () => { void (async () => { preview.replaceChildren(); const source = text.value; try { const result = await api.request<SshImportPreview>('POST', '/api/workbench/ssh/import/preview', { text: source }); if (!valid(captured) || !modal.isConnected) return;
      for (const item of result.diagnostics) info(preview, item); const selected = new Set<string>();
      for (const alias of result.aliases) { const row = el('label', undefined, 'wb-alias'), check = el('input'); check.type = 'checkbox'; check.checked = alias.supported; if (alias.supported) selected.add(alias.alias); check.addEventListener('change', () => { check.checked ? selected.add(alias.alias) : selected.delete(alias.alias); apply.disabled = !selected.size; }); row.append(check, el('span', `${alias.alias} → ${alias.username ? alias.username + '@' : ''}${alias.hostname ?? '?'}:${alias.port ?? 22}`)); preview.append(row); if (!alias.supported) info(preview, t('Importabile come alias in attesa: controlla la configurazione sul coordinator prima dell’uso.', 'May be imported as a pending alias: review coordinator configuration before use.')); for (const item of alias.diagnostics) info(preview, item); }
      const apply = button(t('Importa alias selezionati', 'Import selected aliases'), () => { void (async () => { apply.disabled = true; try { await api.request('POST', '/api/workbench/servers/import', { text: source, aliases: [...selected] }); if (valid(captured)) { modal.close(); await refreshServerRegistry(); } } catch (reason) { if (valid(captured)) error(preview, reason); } finally { apply.disabled = false; } })(); }); apply.disabled = !selected.size; preview.append(apply);
    } catch (reason) { if (valid(captured) && modal.isConnected) error(preview, reason); } })(); })); body.append(preview);
  }
  async function openFolderPicker(picker: FolderPickerOptions = {}) {
    const captured = epoch;
    const projectId = picker.projectId ?? picker.createForProjectId;
    const destination = data?.projects.find(entry => entry.id === projectId);
    const title = picker.browse ? t('File del server','Server files') : picker.chatRoot ? t('Cartella della chat','Chat folder') : picker.repository ? t('Associa repository','Link repository') : picker.connect ? t('Connessione SSH','SSH connection')
      : destination ? destination.targetId ? t('Cambia cartella collegata', 'Change linked folder') : t('Collega una cartella', 'Link a folder')
      : t('Apri cartella sul server', 'Open server folder');
    const { dialog: modal, body, back: dialogBack } = dialog(title, destination?.name);
    const openedFromDialog = !dialogBack.hidden;
    info(body, t('Lettura server…', 'Loading servers…'));
    try {
      const available = await getServers(); if (!valid(captured) || !modal.isConnected) return; body.replaceChildren();
      const select = el('select'), path = el('input'), explorer = el('div', undefined, 'wb-folder-browser'), feedback = el('div'); select.setAttribute('aria-label', t('Server', 'Server')); path.setAttribute('aria-label', t('Percorso assoluto', 'Absolute path'));
      const requestedId = picker.serverId ?? destination?.serverId;
      const requested = available.servers.find(item => item.id === requestedId && item.canBrowse && item.state !== 'archived');
      if (requested && restrictedServerPath(requested,picker.browse ? undefined : picker.initialPath ?? picker.chatRoot)) { body.append(restrictedRootNotice()); return; }
      const usable = available.servers.filter(item => item.canBrowse && item.state !== 'archived' && (item.id === requestedId || !restrictedServerPath(item)));
      const choices = usable.filter(item => !(picker.chatRoot || picker.browse) || item.id === picker.serverId);
      const directoryNames = serverNames({registeredServers:available.servers},doc.documentElement.lang);
      for (const server of namedRegistrations(choices,directoryNames)) {
        const kind = server.kind === 'ssh' ? 'SSH' : t('Locale sul coordinator', 'Local on coordinator');
        const option = el('option', [server.label, kind, server.rootPath].filter(Boolean).join(' · '));
        option.value = server.id;
        select.append(option);
      }
      const targetId = destination?.targetId ?? project?.targetId;
      const initial = requestedId || picker.browse || picker.chatRoot || picker.connect || picker.repository ? requested
        : targetId ? usable.find(item => item.targetId === targetId) : usable[0];
      if (!initial) { info(body, requestedId || targetId ? t('Il server selezionato non è disponibile.', 'The selected server is unavailable.')
        : t('Nessun server esplorabile.', 'No browsable servers.')); body.append(button(t('Gestisci server', 'Manage servers'), () => { modal.close(); openServerRegistry(); })); return; }
      const initialName = directoryNames.registration(initial.id) ?? initial.label;
      select.value = initial.id; select.disabled = !!(picker.browse || picker.chatRoot);
      let listing: DirectoryListing | undefined, request = 0, connected = '';
      const selectedServer = () => available.servers.find(item => item.id === select.value)!;
      modal.addEventListener('omnirein-back', event => {
        const previous = modal.querySelector<HTMLButtonElement>('[data-change-folder]');
        if (previous) { event.preventDefault(); previous.click(); }
      });
      const choose = button(picker.projectId ? t('Usa questa cartella per il progetto', 'Use this folder for project') : t('Seleziona cartella', 'Select folder'), () => { void selectFolder(); }); choose.classList.add('primary'); choose.disabled = true;
      const createFolder = iconButton(t('Nuova cartella', 'New folder'), showFolderForm, 'folderPlus');
      createFolder.disabled = true; createFolder.hidden = picker.repository === true;
      const go = iconButton(t('Vai alla cartella', 'Go to folder'), () => { void load(path.value); }, 'folder');
      const controls = el('div', undefined, 'wb-picker-path'); controls.append(path, go, createFolder, iconButton(t('Copia percorso', 'Copy path'), () => { if (listing) void copy(listing.path); }, 'copy'));
      const footer = el('div', undefined, 'wb-binding-footer');
      body.append(picker.browse ? el('strong',initialName,'wb-binding-server') : select, controls, explorer, feedback);
      if (!picker.browse) { modal.append(footer); footer.append(choose); }
      path.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void load(path.value); } }); select.addEventListener('change', () => { void load(selectedServer().rootPath); });
      function showFolderForm(): void {
        const parent = listing, server = selectedServer(), sequence = request;
        if (!parent || parent.serverId !== server.id || !server.canBind) return;
        if (path.value.trim() !== parent.path) { void load(path.value.trim()); return; }
        const current = () => valid(captured) && modal.isConnected && modal.open && sequence===request;
        const form = el('form', undefined, 'wb-folder-create'), name = el('input');
        const label = el('label',t('Nome della nuova cartella','New folder name'),'wb-field');
        name.required = true; name.maxLength = 120; label.append(name);
        const submit = el('button',t('Crea cartella','Create folder'),'wb-button primary'); submit.type = 'submit';
        const actions = el('div',undefined,'wb-actions');
        const cancel = button(t('Annulla','Cancel'),() => { feedback.replaceChildren(); createFolder.focus(); });
        const problems = el('div'); problems.setAttribute('role','alert');
        actions.append(cancel,submit);
        form.append(label,actions,problems); feedback.replaceChildren(form); name.focus();
        form.addEventListener('submit', event => {event.preventDefault(); void (async () => {
          if (!current() || submit.disabled) return;
          problems.replaceChildren();
          if (!validFolderName(name.value)) { error(problems,new Error(t('Inserisci un nome, senza percorso.','Enter a folder name without a path.'))); return; }
          submit.disabled = cancel.disabled = true;
          choose.disabled = createFolder.disabled = true;
          try {
            const base = destination?.serverDirectory?.path ?? data?.executionContexts?.find(context => context.projectId === projectId)?.directory;
            const rebind = destination && !picker.chatRoot && (destination.targetId !== server.targetId ||
              destination.serverId && destination.serverId !== server.id || base && parent.path !== base && !parent.path.startsWith(base.replace(/\/$/,'')+'/'));
            const created = await api.request<ServerAttestation>('POST', `/api/workbench/servers/${encodeURIComponent(server.id)}/folders`,
              {parent:parent.path,name:name.value,...(projectId ? {projectId} : {}),...(rebind ? {rebind:true} : {})});
            if (created.targetId && created.targetId !== server.targetId) throw new Error(t('Il server della cartella non corrisponde alla selezione.', 'The folder server does not match your selection.'));
            if (current()) await load(created.path);
          } catch (reason) { if (current()) error(problems,reason); }
          finally {
            submit.disabled = cancel.disabled = false;
            if (current()) choose.disabled = createFolder.disabled = !selectedServer().canBind;
          }
        })();});
      }
      async function load(absolutePath?: string, append = false) {
        if (picker.chatRoot && (!absolutePath || (absolutePath !== picker.chatRoot && !absolutePath.startsWith(picker.chatRoot.replace(/\/$/,'')+'/')) ||
          absolutePath.split('/').includes('..'))) { feedback.replaceChildren(); error(feedback,new Error(t('Scegli una cartella nel progetto.','Choose a folder inside the project.'))); return; }
        const sequence = ++request, server = selectedServer(), base = `/api/workbench/servers/${encodeURIComponent(server.id)}`;
        const connecting = picker.connect && server.kind === 'ssh' && connected !== server.id;
        path.disabled = go.disabled = choose.disabled = createFolder.disabled = true; feedback.replaceChildren();
        if (!append) listing = undefined;
        if (!append) explorer.replaceChildren(el('p', connecting ? t('Connessione SSH in corso…','Connecting over SSH…') : t('Lettura cartella…', 'Reading folder…'), 'wb-help'));
        try {
          if (connecting) {
            const proof = await api.request<ServerAttestation>('POST',base + '/verify',picker.browse && absolutePath ? {path:absolutePath} : {});
            if (!absolutePath || absolutePath === server.rootPath) absolutePath = proof.path;
          }
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          const result = await api.request<DirectoryListing>('GET', `${base}/tree?${new URLSearchParams({ ...(absolutePath ? { path: absolutePath } : {}), ...(append && listing?.nextCursor ? { cursor: listing.nextCursor } : {}) })}`);
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          if (picker.connect && server.kind === 'ssh') {
            connected = server.id;
            const label = directoryNames.registration(server.id) ?? server.label;
            info(feedback,t(`Connesso via SSH · ${label}`,`Connected via SSH · ${label}`));
          }
          if (result.serverId && result.serverId !== server.id) throw new Error(t('Il server della cartella non corrisponde alla selezione.', 'The folder server does not match your selection.'));
          listing = {...result, serverId:server.id, entries:append && listing ? [...listing.entries, ...result.entries] : result.entries}; path.value = listing.path; explorer.replaceChildren(); const tree = el('div', undefined, 'wb-file-tree'); tree.setAttribute('role', 'tree'); tree.setAttribute('aria-label', t('Cartelle del server', 'Server folders'));
          if (listing.parent !== undefined && listing.path!==picker.chatRoot) explorer.append(button(t('Cartella superiore', 'Parent folder'), () => { void load(listing!.parent); }, 'folder'));
          const current = listing;
          renderTree(tree, current, entry => { if (entry.kind === 'directory') void load(entry.path); else if ((picker.connect || picker.browse) && entry.kind === 'file') void previewFile(base,entry,current); else { feedback.replaceChildren(); info(feedback, t('Seleziona una cartella, non un file.', 'Choose a folder, not a file.')); } }, entry => [
            ...(entry.kind === 'directory' && selectedServer().canBind && isOperator() ? [{ icon: 'folderPlus' as const, label: t('Nuova cartella…', 'New folder…'), action: () => { createFolderDialog(entry.path, selectedServer(), createdPath => { void load(createdPath); }); } }] : []),
            { icon: 'copy', group: 'copy', label: t('Copia percorso', 'Copy path'), action: () => { void copy(entry.path); } },
            { icon: 'copy', group: 'copy', label: t('Copia percorso dalla root', 'Copy path from root'), action: () => { void copy(relativePath(entry.path, current.rootPath) || '.'); } },
            ...(entry.kind === 'directory' ? [{ icon: 'folder' as const, group: 'open' as const, label: t('Apri cartella', 'Open folder'), action: () => { void load(entry.path); } }] : [])
          ]); explorer.append(tree);
          if (listing.nextCursor) explorer.append(button(t('Carica altri file', 'Load more files'), () => { void load(listing!.path, true); }));
          choose.disabled = createFolder.disabled = !selectedServer().canBind;
          if (choose.disabled && !picker.browse) info(feedback, t('Accesso in lettura: il titolare deve autorizzare l’associazione del progetto.', 'Read-only access: a server owner must authorize project binding.'));
        } catch (reason) { if (valid(captured) && modal.isConnected && sequence === request) {
          connected = ''; explorer.replaceChildren(); error(explorer, reason);
          if (picker.connect) explorer.append(button(t('Riconnetti','Reconnect'),()=>{void load(absolutePath);}));
        } } finally {
          if (valid(captured) && modal.isConnected && sequence === request) path.disabled = go.disabled = false;
        }
      }
      async function previewFile(base: string, entry: WorkbenchDirectoryEntry, current: DirectoryListing) {
        const sequence = ++request; choose.disabled = createFolder.disabled = true;
        try {
          const file = await api.request<WorkspaceFile>('GET',base + '/file?path=' + encodeURIComponent(entry.path));
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          explorer.replaceChildren(button(t('Torna alla cartella','Back to folder'),()=>{void load(current.path);}),
            el('p',file.path,'wb-help'),filePreview(doc,file,t));
        } catch (reason) { if (valid(captured) && modal.isConnected && sequence === request) error(feedback,reason); }
      }
      async function selectFolder() {
        if (!listing || listing.serverId !== selectedServer().id) return;
        if (path.value.trim() !== listing.path) { await load(path.value.trim()); return; }
        const sequence = ++request;
        choose.disabled = true; feedback.replaceChildren();
        const server = selectedServer();
        const selection: WorkspaceSelection = { serverId: server.id, targetId: server.targetId, path: listing.path, relativePath: relativePath(listing.path,listing.rootPath) };
        let confirmation = false;
        try {
          if (!picker.projectId) { await picker.onSelect?.(selection); modal.close(); return; }
          info(feedback,t('Controllo della cartella…','Checking the folder…'));
          const base = `/api/projects/${encodeURIComponent(picker.projectId)}/workspace`;
          const proof = await api.request<WorkspaceBindingPreview>('POST', base+'/preview', { serverId: selection.serverId, path: selection.path, ...(picker.editor ? { editor: picker.editor } : {}) });
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          if (picker.editor && proof.editorMatch !== true) throw new Error(t('La cartella dell’editor non corrisponde al server verificato.', 'The editor folder does not match the verified server.'));
          confirmation = true;
          for (const element of [select,controls,explorer]) element.hidden=true;
          feedback.replaceChildren(el('strong', t('Cartella verificata', 'Folder verified')),
            el('p',directoryNames.registration(server.id) ?? server.label,'wb-binding-server'),el('code', proof.absolutePath));
          info(feedback,t('I prossimi lavori di questo progetto useranno questa cartella. Chat e prove restano nel progetto.','Future work for this project uses this folder. Chats and evidence stay in the project.'));
          const back = button(t('Cambia cartella','Change folder'),()=>{
            for (const element of [select,controls,explorer]) element.hidden=false;
            footer.replaceChildren(choose);
            dialogBack.hidden = !openedFromDialog;
            path.focus({preventScroll:true});
            void load(selection.path);
          });
          back.dataset.changeFolder = '';
          const confirm = button(t('Conferma associazione','Confirm binding'),()=>{
            confirm.disabled=back.disabled=true;
            void (async()=>{
              try {
                if(picker.editor){
                  const currentEditor=await api.editorFolder?.();
                  if(!valid(captured) || !modal.isConnected)return;
                  if(!currentEditor || currentEditor.machineIdentity!==picker.editor.machineIdentity || currentEditor.path!==picker.editor.path)
                    throw new Error(t('La cartella dell’editor è cambiata. Riapri l’associazione.', 'The editor folder changed. Reopen the binding.'));
                }
                await api.request('POST',base+'/bind',{previewId:proof.id});
                if (!valid(captured)) return;
                picker.onSelect?.({...selection,relativePath:proof.relativePath});
                modal.close();
                await options.refresh();
                directory=undefined;treePages.clear();renderActivity();
              } catch(reason){if(valid(captured) && modal.isConnected){error(feedback,reason);confirm.disabled=back.disabled=false;}}
            })();
          });
          confirm.classList.add('primary');
          footer.replaceChildren(back,confirm);
          dialogBack.hidden = false;
          confirm.focus({preventScroll:true});
        } catch (reason) {
          if (valid(captured) && modal.isConnected && sequence===request) { feedback.replaceChildren(); error(feedback, reason); }
        } finally {
          if (!confirmation && sequence===request && modal.isConnected) choose.disabled=createFolder.disabled=!selectedServer().canBind;
        }
      }
      await load((picker.browse ? picker.initialPath ?? initial.defaultPath ?? initial.rootPath : picker.initialPath) ?? (picker.projectId === project?.id && initial.targetId === project?.targetId && !picker.serverId ? projectPath() : initial.rootPath));
      if(picker.repository && listing && !choose.disabled) await selectFolder();
    } catch (reason) { if (valid(captured) && modal.isConnected) { body.replaceChildren(); error(body, reason); } }
  }
  async function openEditorFolderPicker(picker: FolderPickerOptions = {}) {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Associa cartella dell’editor', 'Bind editor folder'));
    const current = () => valid(captured) && modal.isConnected && modal.open;
    body.append(el('p', t('Lettura cartella dell’editor…', 'Reading editor folder…'), 'fine-print'));
    try {
      const editor = picker.editor ?? await api.editorFolder?.();
      if (!current()) return;
      if (!editor) { body.replaceChildren(el('p', t('Apri una cartella in VS Code e ripeti l’associazione. Nessun progetto è stato modificato.', 'Open a folder in VS Code and repeat binding. No project has been changed.'), 'fine-print')); return; }
      const available = await getServers();
      if (!current()) return;
      body.replaceChildren();
      const path = el('code', editor.path, 'native-binding-path');
      const select = el('select'); select.setAttribute('aria-label', t('Server autorizzato', 'Authorized server'));
      const eligible = available.servers.filter(server => server.canBind && server.canBrowse && !restrictedServerPath(server) && server.targetId);
      const directory = serverNames({registeredServers:available.servers},doc.documentElement.lang);
      for (const server of namedRegistrations(eligible,directory)) { const item = el('option', `${server.label} · ${server.rootPath ?? ''}`); item.value = server.id; select.append(item); }
      const requestedId = picker.serverId ?? data?.projects.find(entry => entry.id === picker.projectId)?.serverId;
      const initial = requestedId ? eligible.find(server => server.id === requestedId)
        : project?.targetId ? eligible.find(server => server.targetId === project?.targetId) : eligible[0];
      body.append(el('strong', t('Cartella aperta in VS Code', 'Folder open in VS Code')), path);
      if (!initial) {
        body.append(el('p', t('Nessun server è autorizzato ad associare progetti per questo account. Chiedi al titolare del server l’accesso developer.', 'No server authorizes project binding for this account. Ask the server owner for developer access.'), 'fine-print'));
        body.append(button(t('Configurazione esecuzione', 'Execution configuration'), () => { modal.close(); openServerRegistry(); })); return;
      }
      select.value = initial.id; select.disabled = !!picker.chatRoot;
      const field = el('label', t('Server del runner', 'Runner server'), 'native-binding-field'); field.append(select); body.append(field);
      const feedback = el('div', undefined, 'native-binding-feedback');
      let request = 0;
      const choose = button(t('Verifica associazione', 'Verify binding'), () => { void preview(); }); choose.classList.add('primary');
      body.append(choose, feedback);
      select.addEventListener('change', () => { ++request; feedback.replaceChildren(); choose.disabled = false; });
      async function currentEditor() {
        const observed = await api.editorFolder?.();
        if (!observed || observed.machineIdentity !== editor!.machineIdentity || observed.path !== editor!.path) throw new Error(t('La cartella dell’editor è cambiata. Chiudi e ripeti l’associazione dalla cartella corrente.', 'The editor folder changed. Close and repeat binding from the current folder.'));
      }
      async function preview() {
        const sequence = ++request, selected = eligible.find(server => server.id === select.value)!;
        choose.disabled = true; feedback.replaceChildren();
        try {
          await currentEditor(); if (!current() || sequence !== request) return;
          const proof = picker.projectId
            ? await api.request<WorkspaceBindingPreview>('POST', `/api/projects/${encodeURIComponent(picker.projectId)}/workspace/preview`, { serverId: selected.id, path: editor!.path, editor })
            : await api.request<ServerAttestation>('POST', `/api/workbench/servers/${encodeURIComponent(selected.id)}/verify`, { path: editor!.path });
          if (!current() || sequence !== request) return;
          const absolutePath = 'absolutePath' in proof ? proof.absolutePath : proof.path;
          if (proof.machineIdentity !== editor!.machineIdentity || absolutePath !== editor!.path || picker.projectId && (!('id' in proof) || typeof proof.id !== 'string' || proof.editorMatch !== true)) throw new Error(t('La cartella dell’editor non corrisponde al server verificato.', 'The editor folder does not match the verified server.'));
          feedback.append(el('strong', t('Macchina e cartella corrispondono', 'Machine and folder match')), el('code', absolutePath), el('p', proof.machineIdentity, 'fine-print'));
          feedback.append(el('p', picker.projectId ? t('I prossimi lavori useranno questa cartella. Conversazioni e prove esistenti restano conservate.', 'Future work uses this folder. Existing conversations and evidence are retained.') : t('La cartella sarà proposta nel progetto. Il salvataggio eseguirà di nuovo la verifica prima dell’associazione.', 'The folder will be proposed for the project. Saving verifies it again before binding.'), 'fine-print'));
          const confirm = button(picker.projectId ? t('Conferma associazione', 'Confirm binding') : t('Usa questa cartella', 'Use this folder'), () => { void confirmBinding(); }, 'check');
          feedback.append(confirm); confirm.focus();
          async function confirmBinding() {
            confirm.disabled = true;
            try {
              await currentEditor(); if (!current() || sequence !== request) return;
              if ('id' in proof) await api.request('POST', `/api/projects/${encodeURIComponent(picker.projectId!)}/workspace/bind`, { previewId: proof.id });
              if (!current() || sequence !== request) return;
              const selection: WorkspaceSelection & { editor: WorkspaceEditorProposal } = { serverId: selected.id, targetId: selected.targetId, path: absolutePath, relativePath: proof.relativePath, editor: editor! };
              picker.onSelect?.(selection); modal.close(); if (picker.projectId) await options.refresh();
            } catch (reason) { if (current() && sequence === request) error(feedback, reason); }
            finally { if (current() && sequence === request) confirm.disabled = false; }
          }
        } catch (reason) { if (current() && sequence === request) error(feedback, reason); }
        finally { if (current() && sequence === request) choose.disabled = false; }
      }
    } catch (reason) { if (current()) { body.replaceChildren(); error(body, reason); } }
  }
  async function bindEditor() {
    if (!api.editorFolder) return;
    if (data?.workbenchFeatures?.editorWorkspace && options.openEditorProject) await options.openEditorProject();
    else if (project) await openEditorFolderPicker({ projectId: project.id });
  }
  function resize(handle: HTMLElement, key: 'sidebar' | 'inspector', min: number) {
    handle.setAttribute('aria-valuemin', String(min)); handle.setAttribute('aria-valuemax', '480');
    const set = (value: number) => { layout[key] = Math.round(Math.min(480, Math.max(min, value))); applyLayout(); saveLayout(); };
    handle.addEventListener('keydown', event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); set(layout[key] + (event.key === 'ArrowRight' ? 16 : -16) * (key === 'inspector' ? -1 : 1)); } if (event.key === 'Home') { event.preventDefault(); set(key === 'sidebar' ? 260 : 300); } });
    handle.addEventListener('dblclick', () => set(key === 'sidebar' ? 260 : 300));
    handle.addEventListener('pointerdown', event => { if (event.button !== 0) return; event.preventDefault(); const start = event.clientX, width = layout[key]; const move = (next: PointerEvent) => set(width + (next.clientX - start) * (key === 'inspector' ? -1 : 1)); const end = () => { win.removeEventListener('pointermove', move); win.removeEventListener('pointerup', end); shell.classList.remove('wb-resizing'); }; win.addEventListener('pointermove', move); win.addEventListener('pointerup', end, { once: true }); cleanups.push(end); shell.classList.add('wb-resizing'); });
  }
  q('#wb-document-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return; const tabs = [...q('#wb-document-tabs').querySelectorAll<HTMLButtonElement>('[role=tab]')], at=tabs.indexOf(doc.activeElement as HTMLButtonElement); if(at<0)return; event.preventDefault(); tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(at+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length]?.focus();
  });
  resize(q('#wb-sidebar-sash'), 'sidebar', 200); resize(q('#wb-inspector-sash'), 'inspector', 240);
  const closeMenus = (event: Event) => {
    for (const menu of shell.querySelectorAll<HTMLDetailsElement>('.wb-menu[open]')) {
      if (!menu.contains(event.target as Node)) menu.open = false;
    }
  };
  doc.addEventListener('pointerdown', closeMenus);
  doc.addEventListener('focusin', closeMenus);
  cleanups.push(() => { doc.removeEventListener('pointerdown', closeMenus); doc.removeEventListener('focusin', closeMenus); });
  let sidebarOpen = shell.classList.contains('sidebar-open');
  const sidebarObserver = new win.MutationObserver(() => {
    const open = shell.classList.contains('sidebar-open');
    if (data && open && !sidebarOpen) {
      if (!panel.hidden && !panel.childNodes.length) renderActivity();
      const resume = resumeExplorerSearch;
      resumeExplorerSearch = undefined;
      resume?.();
      const selected = panel.querySelector<HTMLElement>('.wb-tree-row[aria-selected="true"]');
      if (selected) scrollToSelection(selected);
    }
    if (!open && sidebarOpen) closeSidebarContext();
    sidebarOpen = open;
  });
  sidebarObserver.observe(shell, { attributes: true, attributeFilter: ['class'] });
  const languageObserver = new win.MutationObserver(() => { renderChrome(); renderActivity(); showServerRegistry(); }); languageObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const keyboard = (event: KeyboardEvent) => {
    if (api.native || !event.ctrlKey || root.querySelector('dialog[open], .team-panel[aria-modal="true"]')) return;
    if (event.shiftKey && event.key.toLowerCase() === 'e') { event.preventDefault(); activate('explorer'); }
    if (!event.shiftKey && event.key.toLowerCase() === 'b') { event.preventDefault(); toggleSidebar(); }
  };
  function clearContext(preserve = false) {
    clearTerminalCard();
    ++epoch;
    ++paneRevision;
    if (!preserve) {
      repositoryScan = undefined;
      preparationKey = '';
      terminalPreparation = undefined;
      terminal.resetUser();
      treePages.clear();
    }
    resumeExplorerSearch = undefined;
    contextMenuState?.close();
    clearServerList();
    for (const modal of dialogs) {
      if (typeof modal.close === 'function') modal.close();
      modal.remove();
    }
    dialogs.clear();
    data = undefined; project = undefined; fileServer = undefined; serverRoot = undefined;
    nativeExplorer = false;
    uploads.bind();
    explorerView.querySelector('.wb-native-explorer')?.remove();
    selectedDesktopRoot = undefined; desktopTerminal = undefined; desktopGit = undefined;
    resolvedLinks.clear(); closeFileChoices?.();
    directory = undefined; fileLocation = undefined; expandedFolders.clear(); selectedEntry = folderKey = folderScope = '';
    folders.replaceChildren(); files.clear(); identity = ''; currentConversationId = undefined;
    q('#wb-profile-menu')?.remove(); panel.replaceChildren();
    showFile(undefined); renderStatus();
  }
  root.addEventListener('keydown', keyboard);
  applyLayout(); renderChrome();
  return {
    serverRegistry, showServerRegistry,
    terminalView: terminal.element, explorerView, preloadExplorer,
    get preparationKey() { return preparationKey; },
    get repositoryScan() { return repositoryScan; },
    async prepareServer() {
      if (!preparationKey || disposed || restrictedServerPath(fileServer,serverRoot)) return;
      await Promise.allSettled([preloadExplorer(), fileServer?.canBrowse ? scanRepositories(fileServer) : desktopGit?.ready,
        nativeTerminal() || awaitingTerminalHost() && currentView !== 'terminal' ? undefined : terminalPreparation ??= terminal.prepare()]);
    },
    resetLayout() {
      Object.assign(layout, { sidebar: 260, inspector: 300 });
      applyLayout(); saveLayout();
      setPanelOpen('sidebar', false);
      setPanelOpen('team', false);
    },
    update(next, selected, view, conversationId, selectedServer, desktopRoot, desktopChoiceId, nextDesktopGit) {
      if (lastUserId && lastUserId !== next.user.id) terminal.resetUser();
      lastUserId = next.user.id;
      const execution = next.executionContexts?.find(item => item.projectId === selected?.id);
      const target = execution?.target ?? next.targets.find(item => item.id === selected?.targetId);
      const chat = conversationId ? next.conversations.find(item=>item.id===conversationId) : undefined;
      const scope = chat?.serverScope;
      let nativeTarget: DesktopTerminalTarget | undefined;
      if (desktopRoot && !selectedServer && api.native && (api.desktopPty || api.openDesktopTerminal || api.desktopRepositories || api.desktopFiles) && ['admin','operator'].includes(next.user.role)) {
        const userId = next.user.id;
        if (conversationId && chat?.ownerId === userId && !chat.serverId && !scope && selected?.ownerId === userId &&
            selected.id === chat.projectId && selected.editorFolder?.deviceRoot && !selected.serverId && !selected.targetId &&
            desktopRoot === (chat.editorChatFolder?.path ?? selected.editorFolder.path)) {
          nativeTarget = { userId, path: desktopRoot, conversationId };
        } else if (!conversationId && desktopChoiceId) nativeTarget = { userId, path: desktopRoot, choiceId: desktopChoiceId };
      }
      let rootPath = selectedServer?.defaultPath ?? selectedServer?.rootPath;
      if (selectedServer) {
        if (scope?.serverId === selectedServer.id) rootPath = scope.path;
        else if (selected?.serverId === selectedServer.id && selected.serverDirectory) rootPath = selected.serverDirectory.path;
        else if (selected?.targetId === selectedServer.targetId && execution?.directory) rootPath = execution.directory;
      }
      // Cached previews may have been readable through a grant that has since been withdrawn.
      // A server conversation home is not a folder grant. Opening a chat or
      // sorting the project list by recency must not invalidate a warm index.
      const grants = selectedServer && next.projects.filter(item=>item.targetId && !item.serverConversationHome)
        .sort((a,b)=>a.id.localeCompare(b.id)).map(item=>[item.id,item.targetId,item.workspace,item.membershipRevision]);
      // A server's first successful verification may arrive after opening
      // a terminal in a subdirectory. Only replacing or losing a known
      // identity invalidates that selection and its prepared index.
      const prior = fileServer?.observation;
      if (prior && fileServer?.id === selectedServer?.id &&
          (prior.machineIdentity !== selectedServer?.observation?.machineIdentity ||
           prior.directoryIdentity !== selectedServer?.observation?.directoryIdentity)) ++rootRevision;
      const serverAccess = selectedServer && [selectedServer.id,selectedServer.targetId,selectedServer.version,
        selectedServer.canBrowse,selectedServer.canBind,selectedServer.rootAccess,selectedServer.rootPath,rootRevision];
      const nativeFolder = nativeTarget && chat?.editorChatFolder && [chat.editorChatFolder.rootIdentity,chat.editorChatFolder.directoryIdentity];
      const host = options.host?.();
      const registration = selectedServer ?? (!next.workbenchFeatures?.serverConversations && selected?.targetId
        ? next.registeredServers?.find(item=>selected.serverId ? item.id === selected.serverId : item.id === 'configured:'+selected.targetId)
        : undefined);
      // A desktop choice belongs to the window. A registered target, even one
      // called "local", requires a machine match before handing off to VS Code.
      const desktop = !selectedServer && !selected?.serverId && !scope && !host?.remoteName &&
        (!!desktopRoot || !selected?.targetId && !!selected?.editorFolder) &&
        (!host || !selected?.editorFolder?.device || host.localDevice === selected.editorFolder.device);
      const nextNative = api.native && !!api.openIdeSurface && (desktop ||
        !!registration && !restrictedServerPath(registration,rootPath) && editorOwnsServer(host,next,registration,selected,scope));
      const nextIdentity = JSON.stringify([nextNative,grants,desktopRoot,nativeTarget,nativeFolder,serverAccess,rootPath,next.workbenchFeatures?.serverConversations,next.user.id,next.user.role,selected?.id,selected?.membershipRevision,selected?.targetId,selected?.workspace,selected?.editorFolder?.path,execution?.directory,target?.label,target?.kind]);
      const nextScope = selectedServer?.canBrowse && rootPath && !restrictedServerPath(selectedServer,rootPath)
        ? JSON.stringify([next.user.id,next.user.role,grants,serverAccess,rootPath]) : '';
      if (identity && identity !== nextIdentity) {
        // A server listing belongs to its authorized root. Previews and search
        // results still expire on every conversation or workspace change.
        if (nativeExplorer !== nextNative) { treePages.clear(); terminalPreparation = undefined; }
        clearContext(!!nextScope && folderScope===nextScope);
      }
      nativeExplorer = nextNative;
      folderScope = nextScope;
      if (identity !== nextIdentity) desktopTerminal = nativeTarget;
      const changed = identity !== nextIdentity || project?.updatedAt !== selected?.updatedAt || desktopGit !== nextDesktopGit;
      preparationKey = !next.workbenchFeatures?.serverConversations ? '' :
        nextScope ? JSON.stringify([nextScope,nextNative,awaitingTerminalHost()]) :
        nativeTarget ? JSON.stringify([next.user.role,nativeTarget,nativeFolder]) : '';
      identity = nextIdentity; desktopGit = nextDesktopGit;
      const previousView = currentView;
      if (data !== next) names = serverNames(next, doc.documentElement.lang);
      data = next; project = selected; currentView = view;
      fileServer = selectedServer && {...selectedServer,label:displayServerName(selectedServer)};
      serverRoot = rootPath; selectedDesktopRoot = desktopRoot;
      if (serverRequired() && shell.classList.contains('sidebar-open')) setPanelOpen('sidebar', false);
      if (previousView === 'servers' && view !== 'servers') { clearServerList(); }
      if (view === 'servers') showServerRegistry();
      const projectSection = ['agents','journey','knowledge','releases'].includes(view);
      const area = view === 'workspace' ? 'git' : view === 'terminal' || view === 'explorer' ? view :
        projectSection || view === 'control' ? 'conversations' : undefined;
      const areaChanged = (previousView !== view || currentConversationId !== conversationId) && area !== undefined && layout.activity !== area;
      if (view === 'explorer' && !nativeExplorer) {
        if (tabs.parentNode !== explorerView || folders.parentNode !== explorerView) explorerView.replaceChildren(tabs,editor,folders);
        folders.setAttribute('aria-label',activityLabel('explorer'));
      } else if (tabs.parentNode === explorerView) q('.conversation').prepend(tabs,editor);
      if (areaChanged) layout.activity = area;
      if (previousView !== currentView || currentConversationId !== conversationId) {
        closeFileChoices?.();
        if (currentConversationId !== conversationId) { resolvedLinks.clear(); clearTerminalCard(); }
        if (currentFile) showFile(undefined);
        else ++previewRequest;
      }
      currentConversationId = conversationId;
      renderNativeTerminal();
      if (nativeTerminal()) terminal.syncVisible(false);
      else terminal.syncVisible(view === 'terminal', fileServer, canUseTerminal(), serverRoot ?? fileServer?.defaultPath ?? fileServer?.rootPath);
      if (lastChromeKey !== chromeKey()) renderChrome();
      else {
        updatePanelToggles();
        if (previousView !== view) renderStatus();
      }
      if (changed || areaChanged || !panel.childNodes.length) { directory = undefined; renderActivity(); }
    },
    clear() { clearContext(); },
    dispose() { this.clear(); terminal.dispose(); disposed = true; for (const cleanup of cleanups) cleanup(); sidebarObserver.disconnect(); languageObserver.disconnect(); root.removeEventListener('keydown', keyboard); },
    openFolderPicker, openEditorFolderPicker, bindEditor, syncSidebarToggle,
    openChatFile,
    openRepositories: () => activate('git'),
    syncRepositorySelection(path) {
      for (const item of panel.querySelectorAll<HTMLButtonElement>('.wb-repository button[aria-pressed]'))
        item.setAttribute('aria-pressed',String(item.title===path));
    },
    async openTerminal(serverId?: string, path?: string) {
      if (nativeTerminal()) {
        if ((!serverId || serverId === (fileServer?.id ?? 'desktop')) && (!path || path === (serverRoot ?? desktopTerminal?.path))) activate('terminal');
        return;
      }
      const targetId = serverId ?? fileServer?.id ?? (desktopTerminal && api.desktopPty ? 'desktop' : undefined);
      if (!targetId) { activate('terminal'); return; }
      const targetServer = data?.registeredServers?.find(item => item.id === targetId) ?? fileServer;
      await terminal.openSession(targetId, path ?? desktopTerminal?.path ?? serverRoot ?? targetServer?.defaultPath ?? targetServer?.rootPath, targetServer && displayServerName(targetServer));
    },
    openServerQuickActions(anchor: HTMLElement, x?: number, y?: number): boolean {
      if (!fileServer?.canBrowse || restrictedServerPath(fileServer, serverRoot)) return false;
      const path = serverRoot ?? fileServer.defaultPath ?? fileServer.rootPath;
      if (!path) return false;
      const list = rootActions(fileServer, path, () => {
        directory = undefined;
        treePages.clear();
        if (layout.activity === 'explorer' && (currentView === 'explorer' || shell.classList.contains('sidebar-open'))) void renderProjectFiles();
      });
      list.push({ icon: 'explorer', group: 'open', label: t('Esplora file', 'Explore files'), action: () => activate('explorer') });
      contextMenu(anchor, list, x, y);
      return true;
    },
    onTerminalEvent(event: RunEvent) { terminal.handleEvent(event); },
    closeFilePreview() {
      if (!currentFile) return false;
      showFile(undefined);
      q('#wb-document-tabs [aria-selected="true"]')?.focus({preventScroll:true});
      return true;
    },
  };
}
