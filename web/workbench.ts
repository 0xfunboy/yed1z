import type { ClientApi } from './api.ts';
import type { Bootstrap, Project } from '../src/contracts.ts';
import type { DirectoryListing, ServerAttestation, WorkbenchDirectoryEntry, WorkbenchServer, WorkbenchServersView, WorkspaceBindingPreview, WorkspaceFile, SshImportPreview, WorkspaceEditorProposal, ServerProvisionPreview, WorkbenchScan, WorkbenchEntryIdentity, WorkbenchTrashResult } from '../src/workbench-types.ts';
import { openDialog } from './ui/dialog.ts';

export interface WorkspaceSelection { serverId: string; targetId?: string; path: string; relativePath?: string; editor?: WorkspaceEditorProposal; }
export interface FolderPickerOptions { serverId?: string; initialPath?: string; projectId?: string; editor?: WorkspaceEditorProposal; connect?: boolean; repository?: boolean; onSelect?: (selection: WorkspaceSelection) => void; }
export interface WorkbenchOptions {
  navigate(view: string): void;
  configureProject(): void;
  refresh(): void | Promise<void>;
  openExtensions?(): void;
  bindEditor?(): void | Promise<void>;
  openEditorProject?(): void | Promise<void>;
  importEditorSsh?(): Promise<string | undefined>;
}
export interface Workbench {
  update(data: Bootstrap, project: Project | undefined, view: string, conversationId?: string): void;
  clear(): void;
  dispose(): void;
  openFolderPicker(options?: FolderPickerOptions): Promise<void>;
  bindEditor(): Promise<void>;
}
type Activity = 'explorer' | 'git' | 'remote' | 'settings' | 'conversations';
type Layout = { sidebar: number; inspector: number; collapsed: boolean; inspectorHidden: boolean; activity: Activity };
const layoutKey = 'yed1z.workbench.layout.v1';
const icons: Record<Activity | 'left' | 'right' | 'refresh' | 'folder' | 'file' | 'close' | 'copy' | 'more' | 'chevron', string> = {
  explorer: 'M8 3H4v18h13V8H8z M8 3v5h9 M8 3h8l5 5v10',
  git: 'M6 6v11a3 3 0 0 0 3 3h5 M6 9h9a3 3 0 0 0 3-3 M8 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M20 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M18 20a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  remote: 'M3 3h18v13H3z M8 21h8 M12 16v5 M6 7l3 3-3 3 M12 12h5',
  settings: 'M10 2h4l.5 3 2 1.2 2.8-1 2 3.5-2.2 2v2.6l2.2 2-2 3.5-2.8-1-2 1.2-.5 3h-4l-.5-3-2-1.2-2.8 1-2-3.5 2.2-2v-2.6l-2.2-2 2-3.5 2.8 1 2-1.2z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  chevron: 'M9 5l7 7-7 7',
  conversations: 'M3 4h18v13H9l-6 4z M7 8h10 M7 12h7',
  left: 'M4 4h16v16H4z M9 4v16', right: 'M4 4h16v16H4z M15 4v16',
  more: 'M5 12h.2 M12 12h.2 M19 12h.2',
  refresh: 'M20 9a8 8 0 1 0 0 6 M20 3v6h-6', folder: 'M3 5h6l2 2h10v13H3z', file: 'M5 3h9l5 5v13H5z M14 3v5h5', close: 'M6 6l12 12 M6 18L18 6', copy: 'M8 8h12v13H8z M4 16H2V2h12v2',
};

/** Shared authenticated workbench. Paths and editor metadata are never execution authority. */
export function mountWorkbench(root: HTMLElement, api: ClientApi, options: WorkbenchOptions): Workbench {
  const doc = root.ownerDocument, win = doc.defaultView!;
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const shell = q('#shell'), panel = q('#wb-context-panel');
  const t = (it: string, en: string) => doc.documentElement.lang === 'en' ? en : it;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag); if (text !== undefined) element.textContent = text; if (className) element.className = className; return element;
  };
  const svg = (name: keyof typeof icons) => {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); node.setAttribute('viewBox', '0 0 24 24'); node.setAttribute('aria-hidden', 'true');
    node.innerHTML = `<path d="${icons[name]}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`; return node;
  };
  const button = (label: string, action: () => void, icon?: keyof typeof icons) => {
    const node = el('button', undefined, 'wb-button'); node.type = 'button'; node.title = label; node.setAttribute('aria-label', label);
    if (icon) node.append(svg(icon)); node.append(el('span', label)); node.addEventListener('click', action); return node;
  };
  const iconButton = (label: string, action: () => void, icon: keyof typeof icons) => { const node = button(label, action, icon); node.classList.add('wb-icon-button'); return node; };
  let data: Bootstrap | undefined, project: Project | undefined, currentView = 'control', identity = '', epoch = 0, paneRevision = 0, fileRequest = 0, disposed = false;
  let directory: DirectoryListing | undefined;
  const expandedFolders = new Set<string>();
  const treePages = new Map<string, DirectoryListing>();
  let currentFile: string | undefined, currentConversationId: string | undefined;
  const files = new Map<string, WorkspaceFile>();
  const dialogs = new Set<HTMLDialogElement>(), cleanups: Array<() => void> = [];
  let closeContext: (() => void) | undefined;
  const layout: Layout = { sidebar: 260, inspector: 300, collapsed: false, inspectorHidden: false, activity: 'conversations' };
  try {
    const saved = JSON.parse(win.localStorage.getItem(layoutKey) ?? '{}');
    if (Number.isFinite(saved.sidebar)) layout.sidebar = Math.min(480, Math.max(200, saved.sidebar));
    if (Number.isFinite(saved.inspector)) layout.inspector = Math.min(480, Math.max(240, saved.inspector));
    layout.collapsed = saved.collapsed === true; layout.inspectorHidden = saved.inspectorHidden === true;
    if (['explorer','git','remote','settings','conversations'].includes(saved.activity)) layout.activity = saved.activity;
    if (saved.activity === 'search') layout.activity = 'explorer';
  } catch { /* Layout storage is optional; it never holds project data. */ }
  let lastChromeKey = '';
  const chromeKey = () => JSON.stringify([identity, project?.name, data?.version, doc.documentElement.lang]);
  const saveLayout = () => { try { win.localStorage.setItem(layoutKey, JSON.stringify(layout)); } catch { /* Private browsing. */ } };
  const applyLayout = () => {
    shell.style.setProperty('--wb-sidebar-width', `${layout.sidebar}px`); shell.style.setProperty('--wb-inspector-width', `${layout.inspector}px`);
    shell.classList.toggle('wb-sidebar-hidden', layout.collapsed); shell.classList.toggle('wb-inspector-hidden', layout.inspectorHidden);
    q('#wb-sidebar-sash').setAttribute('aria-valuenow', String(layout.sidebar)); q('#wb-inspector-sash').setAttribute('aria-valuenow', String(layout.inspector));
  };
  const info = (parent: HTMLElement, message: string) => parent.append(el('p', message, 'wb-help'));
  const error = (parent: HTMLElement, reason: unknown) => { const message = el('p', reason instanceof Error ? reason.message : String(reason), 'wb-error'); message.setAttribute('role', 'alert'); parent.append(message); };
  const dialog = (title: string, description?: string) => {
    const result = openDialog(root, { title, description, className: 'wb-dialog', closeLabel: t('Chiudi', 'Close'), closeIcon: svg('close') });
    dialogs.add(result.dialog); result.dialog.addEventListener('close', () => dialogs.delete(result.dialog), { once: true }); return result;
  };
  const copy = async (text: string) => {
    try { if (api.copyText) { await api.copyText(text); return; } await win.navigator.clipboard.writeText(text); }
    catch { const { body } = dialog(t('Copia percorso', 'Copy path')); const field = el('input'); field.value = text; field.readOnly = true; field.setAttribute('aria-label', t('Percorso da copiare', 'Path to copy')); body.append(field); field.focus(); field.select(); }
  };
  const valid = (captured: number) => !disposed && captured === epoch;
  const relativePath = (path: string, base: string) => path === base ? '' : path.startsWith(base.replace(/\/$/, '') + '/') ? path.slice(base.replace(/\/$/, '').length + 1) : path;
  const projectPath = () => data?.executionContexts?.find(item => item.projectId === project?.id)?.directory ?? project?.workspace ?? '';
  const activities: readonly Activity[] = ['conversations', 'explorer', 'git', 'remote', 'settings'];
  const activityLabel = (id: Activity): string => ({ explorer: t('Esplora file', 'Explorer'), git: 'Git', remote: t('Server remoti', 'Remote explorer'), settings: t('Impostazioni', 'Settings'), conversations: t('Conversazioni', 'Conversations') })[id];
  const focusNav = () => { if (win.innerWidth <= 720 && !shell.classList.contains('sidebar-open')) q('#mobile-menu').click(); };
  const activate = (activity: Activity) => {
    layout.activity = activity; layout.collapsed = false; applyLayout(); saveLayout();
    if (activity === 'git') navigate('workspace');
    if (activity === 'remote') navigate('servers');
    if (activity === 'conversations' && !['control','agents','journey','knowledge','releases'].includes(currentView)) navigate('control');
    renderActivity(); focusNav();
  };
  const navigate = (view: string) => { showFile(undefined); options.navigate(view); };

  function renderChrome() {
    for (const selector of ['#wb-activitybar','#wb-mobile-activities']) {
      const bar = q(selector); bar.replaceChildren();
      for (const id of activities) {
        const node = iconButton(activityLabel(id), () => activate(id), id);
        node.dataset.activity = id; node.setAttribute('aria-pressed', String(layout.activity === id)); bar.append(node);
      }
    }
    const menu = q('#wb-menubar'); menu.replaceChildren(el('span', 'y', 'wb-mark'));
    const menus: Array<[string, Array<[string, () => void]>]> = [
      ['File', [[t('Apri cartella…', 'Open folder…'), () => { void openFolderPicker({ projectId: project?.id }); }], [t('Nuovo progetto', 'New project'), () => q('#new-project').click()], [t('Nuova conversazione', 'New conversation'), () => q('#new-conversation').click()]]],
      [t('Modifica', 'Edit'), [[t('Copia percorso workspace', 'Copy workspace path'), () => { if (projectPath()) void copy(projectPath()); }], [t('Impostazioni progetto', 'Project settings'), options.configureProject]]],
      [t('Visualizza', 'View'), [[t('Mostra/nascondi barra laterale', 'Toggle primary sidebar'), () => { layout.collapsed = !layout.collapsed; applyLayout(); saveLayout(); }], [t('Mostra/nascondi squadra', 'Toggle team inspector'), toggleInspector], [t('Ripristina disposizione', 'Reset layout'), () => { Object.assign(layout, { sidebar: 260, inspector: 300, collapsed: false, inspectorHidden: false }); applyLayout(); saveLayout(); }], ...(['explorer', 'remote', 'settings'] as Activity[]).map(id => [activityLabel(id), () => activate(id)] as [string, () => void])]],
      [t('Vai', 'Go'), [[t('Chat', 'Chat'), () => navigate('control')], [t('Percorso del progetto', 'Project Journey'), () => navigate('journey')], [t('Consegne e rilasci', 'Deliveries and releases'), () => navigate('releases')]]],
      [t('Aiuto', 'Help'), [[t('Manuale interattivo', 'Interactive manual'), () => navigate('manual')], [t('Account e connessioni', 'Accounts and connections'), () => navigate('connections')]]],
    ];
    for (const [label, entries] of menus) {
      const details = el('details', undefined, 'wb-menu'), summary = el('summary', label), list = el('div', undefined, 'wb-menu-items');
      list.setAttribute('role', 'menu');
      for (const [text, action] of entries) { const item = button(text, () => { details.open = false; action(); }); item.setAttribute('role', 'menuitem'); list.append(item); }
      details.append(summary, list); details.addEventListener('toggle', () => { if (details.open) for (const other of menu.querySelectorAll<HTMLDetailsElement>('details')) if (other !== details) other.open = false; });
      details.addEventListener('keydown', event => { const items = [...list.querySelectorAll<HTMLButtonElement>('button')]; if (event.key === 'Escape') { details.open = false; summary.focus(); event.preventDefault(); } if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); details.open = true; const at = items.indexOf(doc.activeElement as HTMLButtonElement); items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); } });
      menu.append(details);
    }
    menu.append(el('span', project?.name ?? 'yed1z', 'wb-window-title'), iconButton(t('Pannello laterale', 'Primary sidebar'), () => { layout.collapsed = !layout.collapsed; applyLayout(); saveLayout(); }, 'left'), iconButton(t('Squadra', 'Team inspector'), toggleInspector, 'right'));
    lastChromeKey = chromeKey(); renderStatus();
  }
  function renderStatus() {
    const status = q('#wb-statusbar'); status.replaceChildren();
    const context = data?.executionContexts?.find(item => item.projectId === project?.id);
    const target = data?.targets.find(item => item.id === project?.targetId);
    const remote = button(target ? `${target.kind === 'ssh' ? 'SSH' : t('Locale', 'Local')} · ${target.label}` : t('Seleziona server', 'Select server'), () => activate('remote'), 'remote'); remote.classList.add('wb-remote-status'); status.append(remote);
    const path = button(projectPath() || t('Nessuna cartella associata', 'No folder bound'), () => { void openFolderPicker({ projectId: project?.id }); }, 'folder'); path.classList.add('wb-path-status'); path.title = projectPath() || path.title; status.append(path);
    if (context) status.append(el('span', t('Cartella del coordinator', 'Coordinator workspace'), 'wb-status-detail'));
    status.append(button(currentFile ? t('Anteprima · sola lettura', 'Preview · read only') : t('Chat', 'Chat'), () => showFile(undefined)), el('span', data?.version ?? '', 'wb-status-version'));
  }
  function toggleInspector() { if (win.innerWidth <= 1020) { q(shell.classList.contains('team-open') ? '#close-team' : '#show-team').click(); } else { layout.inspectorHidden = !layout.inspectorHidden; applyLayout(); saveLayout(); } }
  function renderActivity() {
    ++paneRevision;
    shell.dataset.wbActivity = layout.activity;
    for (const node of root.querySelectorAll<HTMLElement>('[data-activity]')) node.setAttribute('aria-pressed', String(node.dataset.activity === layout.activity));
    q('#wb-context-title').textContent = activityLabel(layout.activity);
    const isNavigation = ['settings','conversations'].includes(layout.activity);
    q('#wb-legacy-nav').hidden = !isNavigation;
    for (const item of q('#wb-legacy-nav').querySelectorAll<HTMLElement>('[data-nav-area]')) {
      item.hidden = item.dataset.navArea !== (layout.activity === 'settings' ? 'settings' : 'chat');
    }
    q('#wb-conversations').hidden = layout.activity !== 'conversations';
    panel.hidden = isNavigation; panel.replaceChildren();
    if (isNavigation) return;
    if (!data) { info(panel, t('Accedi per continuare.', 'Sign in to continue.')); return; }
    if (layout.activity === 'remote') { void renderServers(); return; }
    if (!project) { info(panel, t('Scegli o crea un progetto.', 'Choose or create a project.')); panel.append(button(t('Nuovo progetto', 'New project'), () => q('#new-project').click())); return; }
    if (layout.activity === 'git') {
      void renderRepositories();
      return;
    }
    if (!project.targetId || !data.executionContexts?.find(item => item.projectId === project?.id)?.configured && !project.workspace) {
      info(panel, t('Questo progetto non ha ancora una cartella di esecuzione. Associa un server e una cartella per esplorare i file.', 'This project has no execution folder yet. Bind a server and folder to browse files.'));
      panel.append(button(t('Scegli server e cartella', 'Choose server and folder'), () => { void openFolderPicker({ projectId: project?.id }); }, 'folder')); return;
    }
    const toolbar = el('div', undefined, 'wb-panel-toolbar'); toolbar.append(iconButton(t('Aggiorna file', 'Refresh files'), () => { directory = undefined; treePages.clear(); void renderProjectFiles(); }, 'refresh'), button(t('Apri cartella…', 'Open folder…'), () => { void openFolderPicker({ projectId: project?.id }); }, 'folder'));
    if ((options.bindEditor || api.editorFolder) && api.native) toolbar.append(button(t('Usa cartella dell’editor', 'Use editor folder'), () => { void (options.bindEditor ?? bindEditor)(); }));
    panel.append(toolbar);
    void renderProjectFiles();
  }
  async function renderProjectFiles() {
    const captured = epoch, revision = paneRevision, request = ++fileRequest, selected = project;
    if (!selected) return;
    const validPane = () => valid(captured) && revision === paneRevision && request === fileRequest;
    const base = `/api/projects/${encodeURIComponent(selected.id)}/files`;
    const listing = el('div', undefined, 'wb-explorer-list');
    panel.querySelector('.wb-explorer-list')?.remove(); panel.append(listing);
    const search = el('input'); search.type='search'; search.placeholder=t('Cerca per nome…','Find by name…');
    search.setAttribute('aria-label',t('Cerca file per nome','Find files by name'));
    const tree = el('div',undefined,'wb-file-tree');
    tree.setAttribute('role','tree'); tree.setAttribute('aria-label',t('File del progetto','Project files'));
    listing.append(search,tree);
    const fetchPage = (key = '', cursor?: string) => api.request<DirectoryListing>('GET',
      base+'?'+new URLSearchParams({path:key,...(cursor?{cursor}:{})}));
    const actions = (entry: WorkbenchDirectoryEntry) => {
      const result = [{label:t('Copia percorso','Copy path'),action:()=>{void copy(entry.path);}},
        {label:t('Copia percorso relativo','Copy relative path'),action:()=>{void copy(relativePath(entry.path,directory!.rootPath));}}];
      if (data?.user.role==='admin' || (data?.user.role==='operator' && data.user.id===selected.ownerId)) {
        result.push({label:t('Sposta nel cestino…','Move to trash…'),action:()=>{void trashFile(entry);}});
      }
      return result;
    };
    let searchRevision=0, timer: ReturnType<typeof setTimeout>;
    const loadBranch = async (container: HTMLElement, key: string, page?: DirectoryListing) => {
      const resultRevision=searchRevision;
      if (!validPane() || !container.isConnected) return;
      if (!page) {
        container.replaceChildren(); info(container,t('Lettura cartella…','Reading folder…'));
        try { page=treePages.get(key) ?? await fetchPage(key); }
        catch(reason) {
          if(validPane() && container.isConnected && resultRevision===searchRevision) {container.replaceChildren();error(container,reason);container.append(button(t('Riprova','Retry'),()=>{void loadBranch(container,key);}));}
          return;
        }
      }
      if (!validPane() || !container.isConnected || resultRevision!==searchRevision) return;
      const result = page;
      treePages.set(key,result);
      if (!key) directory = result;
      renderTree(container,result,entry=>{if(entry.kind==='file')void openProjectFile(entry);},actions,undefined,(entry,row)=>{
        const child = el('div',undefined,'wb-tree-group');
        child.setAttribute('role','group');
        const relative = relativePath(entry.path,result.rootPath);
        child.id='wb-folder-'+encodeURIComponent(relative);
        row.setAttribute('aria-controls',child.id);
        const toggle = (open: boolean) => {
          row.setAttribute('aria-expanded',String(open)); child.hidden=!open;
          if (open) {expandedFolders.add(relative);if(!child.childNodes.length)void loadBranch(child,relative);}
          else expandedFolders.delete(relative);
        };
        row.addEventListener('click',()=>toggle(child.hidden));
        row.addEventListener('keydown',event=>{
          if(event.key==='ArrowRight' || event.key==='ArrowLeft') {
            event.preventDefault();
            if (event.key==='ArrowRight' && !child.hidden) child.querySelector<HTMLElement>('.wb-tree-row')?.focus();
            else if (event.key==='ArrowLeft' && child.hidden) row.parentElement?.previousElementSibling instanceof win.HTMLElement && row.parentElement.previousElementSibling.focus();
            else toggle(event.key==='ArrowRight');
          }
        });
        row.append(svg('chevron')); row.lastElementChild!.classList.add('wb-tree-chevron');
        child.hidden=!expandedFolders.has(relative);
        row.setAttribute('aria-expanded',String(!child.hidden));
        row.after(child);
        if (!child.hidden) void loadBranch(child,relative);
      });
      if (!result.entries.length) info(container,t('Cartella vuota','Empty folder'));
      if (result.nextCursor) {
        const more=button(t('Carica altri file','Load more files'),()=>{
          more.disabled=true;
          void fetchPage(key,result.nextCursor).then(next=>{
            if(validPane() && container.isConnected && resultRevision===searchRevision)void loadBranch(container,key,{...next,entries:[...result.entries,...next.entries]});
          }).catch(reason=>{if(validPane() && container.isConnected && resultRevision===searchRevision){error(container,reason);more.disabled=false;}});
        });
        container.append(more);
      }
    };
    search.addEventListener('input',()=>{
      clearTimeout(timer);
      const query=search.value.trim(), searchId=++searchRevision;
      if(query.length<2){void loadBranch(tree,'');return;}
      tree.replaceChildren(); info(tree,t('Ricerca dei file…','Searching files…'));
      timer=setTimeout(()=>{void (async()=>{
        try {
          const result=await api.request<WorkbenchScan>('GET',base+'/find?'+new URLSearchParams({q:query}));
          if(!validPane() || searchId!==searchRevision)return;
          renderTree(tree,{...result,path:result.rootPath,omitted:0},entry=>{
            if(entry.kind==='file')void openProjectFile(entry);
            else {
              const segments=relativePath(entry.path,result.rootPath).split('/');
              for (let count=1;count<=segments.length;count++) expandedFolders.add(segments.slice(0,count).join('/'));
              search.value=''; search.dispatchEvent(new win.Event('input'));
            }
          },actions);
          for (const row of tree.querySelectorAll<HTMLButtonElement>('.wb-tree-row')) {
            const path = relativePath(row.dataset.path ?? '',result.rootPath);
            const parent = path.split('/').slice(0,-1).join('/');
            if (parent) row.append(el('small',parent,'wb-search-parent'));
          }
          if(!result.entries.length)info(tree,t('Nessun file trovato','No files found'));
          if(result.truncated)info(tree,t('Ricerca parziale. Prova con un nome più preciso.','Partial search. Try a more specific name.'));
        } catch(reason){if(validPane() && searchId===searchRevision){tree.replaceChildren();error(tree,reason);}}
      })();},240);
    });
    async function trashFile(entry: WorkbenchDirectoryEntry) {
      const relative=relativePath(entry.path,directory?.rootPath??projectPath());
      const {dialog:modal,body}=dialog(t('Sposta nel cestino','Move to trash'),entry.path);
      info(body,t('Il contenuto rimane recuperabile nel cestino del progetto.','You can recover the content from the project trash.'));
      const action=button(t('Sposta nel cestino','Move to trash'),()=>{
        if (!verified) return;
        action.disabled=true;
        void api.request<WorkbenchTrashResult>('POST',base+'/trash',{path:relative,identity:verified.identity}).then(result=>{
          if(!validPane() || !modal.isConnected)return;
          files.delete(entry.path);
          if(currentFile===entry.path || currentFile?.startsWith(entry.path+'/'))showFile(undefined);
          treePages.clear(); search.value=''; ++searchRevision; void loadBranch(tree,'');
          body.replaceChildren(el('p',t('Spostato nel cestino','Moved to trash')),el('code',result.trashPath),
            button(t('Copia percorso di recupero','Copy recovery path'),()=>{void copy(result.trashPath);}));
        }).catch(reason=>{if(validPane() && modal.isConnected){error(body,reason);action.disabled=false;}});
      });
      action.classList.add('primary'); action.disabled=true; body.append(action);
      let verified: WorkbenchEntryIdentity | undefined;
      try {
        verified=await api.request('GET',base+'/trash?'+new URLSearchParams({path:relative}));
        if(validPane() && modal.isConnected){action.disabled=false;action.focus();}
      } catch(reason){if(validPane() && modal.isConnected)error(body,reason);}
    }
    await loadBranch(tree,'');
  }
  async function renderRepositories() {
    const captured=epoch, revision=paneRevision, selectedProject=project;
    if(!selectedProject)return;
    const tree=el('div',undefined,'wb-repositories');
    const select=el('select'); select.setAttribute('aria-label',t('Server dei repository','Repository server'));
    const filter=el('input'); filter.type='search';filter.placeholder=t('Cerca repository…','Find repositories…');
    filter.setAttribute('aria-label',t('Cerca repository','Find repositories'));
    const toolbar=el('div',undefined,'wb-panel-toolbar');
    toolbar.append(iconButton(t('Aggiorna repository','Refresh repositories'),()=>{void load();},'refresh'),select);
    panel.append(toolbar,filter,tree);
    let list:WorkbenchServersView, found:WorkbenchScan|undefined, sequence=0;
    const current=()=>valid(captured) && revision===paneRevision;
    const render=()=>{
      if(!found || !current())return;
      tree.replaceChildren();
      const query=filter.value.trim().toLocaleLowerCase();
      const results=found.entries.filter(entry=>!query || entry.path.toLocaleLowerCase().includes(query));
      for(const entry of results){
        const row=el('div',undefined,'wb-repository');
        const active=entry.path===projectPath() && list.servers.find(s=>s.id===select.value)?.targetId===project?.targetId;
        const open=button(entry.name,()=>{
          if(active){navigate('workspace');return;}
          if(!list.servers.find(s=>s.id===select.value)?.canBind)return;
          void openFolderPicker({serverId:select.value,initialPath:entry.path,projectId:selectedProject.id,repository:true});
        },'git');
        open.title=entry.path;
        if(!active && (!list.servers.find(s=>s.id===select.value)?.canBind || (data?.user.id!==selectedProject.ownerId && data?.user.role!=='admin')))open.disabled=true;
        row.append(open,el('small',active?t('Repository del progetto','Project repository'):relativePath(entry.path,found.rootPath)||found.rootPath));tree.append(row);
      }
      if(!results.length)info(tree,query?t('Nessun repository corrisponde alla ricerca.','No repositories match.'):t('Nessun repository trovato in questa root.','No repositories found in this root.'));
      if(found.truncated)info(tree,t('Elenco parziale. Apri una cartella dal server per trovare altri repository.','Partial listing. Open a folder on the server to find more repositories.'));
    };
    async function load(){
      const id=select.value, request=++sequence, host=list?.servers.find(s=>s.id===id);
      found=undefined;tree.replaceChildren();
      if(!host)return;
      info(tree,t('Cerco i repository sul server…','Finding repositories on the server…'));
      try{
        const result=await api.request<WorkbenchScan>('GET',`/api/workbench/servers/${encodeURIComponent(id)}/repositories`);
        if(current() && request===sequence){found=result;render();}
      }catch(reason){if(current() && request===sequence){tree.replaceChildren();error(tree,reason);}}
    }
    try{
      list=await getServers(); if(!current())return;
      const servers=list.servers.filter(server=>server.canBrowse);
      for(const host of servers){const option=el('option',host.label+(host.rootPath?' · '+host.rootPath:''));option.value=host.id;select.append(option);}
      if (!servers.length) {info(tree,t('Nessun server accessibile.','No accessible servers.'));return;}
      const path=projectPath();
      const target = data?.targets.find(t=>t.id===selectedProject.targetId);
      const targetsOnNode = new Set(data?.targets.filter(t=>t.nodeId===target?.nodeId).map(t=>t.id));
      const preferred=servers.filter(s=>s.targetId && targetsOnNode.has(s.targetId)).sort((a,b)=>(a.rootPath?.length??0)-(b.rootPath?.length??0))
        .find(s=>!s.rootPath || path===s.rootPath || path.startsWith(s.rootPath.replace(/\/$/,'')+'/'));
      if(preferred)select.value=preferred.id;
      filter.addEventListener('input',render);select.addEventListener('change',()=>{void load();});
      await load();
    }catch(reason){if(current())error(tree,reason);}
  }
  function renderTree(parent: HTMLElement, result: DirectoryListing, open: (entry: WorkbenchDirectoryEntry) => void, actions: (entry: WorkbenchDirectoryEntry) => Array<{ label: string; action(): void }>, filter?: string, directoryRow?: (entry: WorkbenchDirectoryEntry,row: HTMLButtonElement)=>void) {
    parent.replaceChildren();
    for (const entry of result.entries.filter(item => !filter || item.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))) {
      const row = button(entry.name, () => open(entry), entry.kind === 'directory' ? 'folder' : 'file'); row.classList.add('wb-tree-row'); row.title = entry.path; row.dataset.path = entry.path; row.setAttribute('role', 'treeitem'); row.setAttribute('aria-label', `${entry.name} · ${entry.kind === 'directory' ? t('cartella', 'folder') : t('file', 'file')}`); row.tabIndex = parent.children.length ? -1 : 0;
      const context = (x?: number, y?: number) => contextMenu(row, actions(entry), x, y);
      row.addEventListener('contextmenu', event => { event.preventDefault(); context(event.clientX, event.clientY); });
      row.addEventListener('keydown', event => {
        const tree = parent.closest('[role="tree"]') ?? parent;
        const rows = [...tree.querySelectorAll<HTMLButtonElement>('.wb-tree-row')].filter(item=>!item.closest('[hidden]')), at = rows.indexOf(row);
        let target: HTMLButtonElement | undefined;
        if (event.key === 'ArrowDown') target = rows[Math.min(at + 1, rows.length - 1)];
        if (event.key === 'ArrowUp') target = rows[Math.max(at - 1, 0)];
        if (event.key === 'Home') target = rows[0]; if (event.key === 'End') target = rows.at(-1);
        if (target) { event.preventDefault(); row.tabIndex = -1; target.tabIndex = 0; target.focus(); }
        if (event.key === 'ArrowRight' && entry.kind === 'directory' && !directoryRow) { event.preventDefault(); open(entry); }
        if (event.key === 'F10' && event.shiftKey) { event.preventDefault(); context(); }
      }); parent.append(row);
      if(directoryRow && entry.kind==='directory')directoryRow(entry,row);
    }
    if (!parent.children.length) info(parent, t('Nessun file in questa cartella.', 'No files in this folder.'));
    if (result.omitted) info(parent, t(`${result.omitted} voci non accessibili o filtrate.`, `${result.omitted} inaccessible or filtered entries.`));
  }
  function contextMenu(anchor: HTMLElement, actions: Array<{ label: string; action(): void }>, x?: number, y?: number) {
    closeContext?.(); const menu = el('div', undefined, 'wb-context-menu'); menu.setAttribute('role', 'menu'); const rect = anchor.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x ?? rect.left, win.innerWidth - 240))}px`; menu.style.top = `${Math.max(4, Math.min(y ?? rect.bottom, win.innerHeight - actions.length * 32 - 12))}px`;
    const remove = () => { menu.remove(); doc.removeEventListener('pointerdown', outside); closeContext = undefined; if (anchor.isConnected) anchor.focus(); };
    const outside = (event: Event) => { if (!menu.contains(event.target as Node)) remove(); };
    for (const action of actions) { const item = button(action.label, () => { remove(); action.action(); }); item.setAttribute('role', 'menuitem'); menu.append(item); }
    menu.addEventListener('keydown', event => { const items = [...menu.querySelectorAll<HTMLButtonElement>('button')]; if (event.key === 'Escape') { event.preventDefault(); remove(); } if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); const at = items.indexOf(doc.activeElement as HTMLButtonElement); items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); } });
    (anchor.closest('dialog') ?? root).append(menu); menu.querySelector('button')?.focus(); doc.addEventListener('pointerdown', outside); closeContext = remove;
  }
  async function openProjectFile(entry: WorkbenchDirectoryEntry) {
    if (!project) return; const captured = epoch, projectId = project.id;
    try { const file = await api.request<WorkspaceFile>('GET', `/api/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(relativePath(entry.path, directory?.rootPath ?? projectPath()))}`); if (!valid(captured) || project?.id !== projectId) return; files.set(entry.path, file); options.navigate('control'); showFile(entry.path); }
    catch (reason) { if (valid(captured)) error(panel, reason); }
  }
  function showFile(path: string | undefined) {
    currentFile = path; const conversation = q('.conversation'); conversation.dataset.document = path ? 'file' : 'chat';
    const tabs = q('#wb-document-tabs'), editor = q('#wb-file-editor'); tabs.replaceChildren(); tabs.hidden = !files.size; editor.replaceChildren(); editor.hidden = !path;
    if (files.size) {
      const chat = button(t('Chat', 'Chat'), () => { showFile(undefined); tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }, 'conversations'); chat.setAttribute('role', 'tab'); chat.setAttribute('aria-selected', String(!path)); tabs.append(chat);
      for (const [name] of files) { const item = el('div', undefined, 'wb-file-tab'), tab = button(name.split('/').at(-1)!, () => { showFile(name); tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }, 'file'); item.setAttribute('role', 'presentation'); tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', String(path === name)); tab.title = name; item.append(tab, iconButton(t(`Chiudi ${name}`, `Close ${name}`), () => { files.delete(name); showFile(currentFile === name ? undefined : currentFile); tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }, 'close')); tabs.append(item); }
    }
    const file = path ? files.get(path) : undefined;
    if (file) {
      const toolbar = el('div', undefined, 'wb-file-toolbar'); toolbar.append(el('span', file.path), iconButton(t('Copia percorso relativo', 'Copy relative path'), () => { void copy(relativePath(path!, directory?.rootPath ?? projectPath())); }, 'copy')); editor.append(toolbar, el('p', t('Anteprima in sola lettura · le modifiche passano dagli agenti o dall’editor collegato.', 'Read-only preview · changes use agents or the connected editor.'), 'wb-help'));
      const pre = el('pre', file.content, 'wb-code'); pre.tabIndex = 0; pre.setAttribute('aria-label', t('Contenuto del file', 'File content')); editor.append(pre, el('small', `SHA-256 ${file.sha256}`, 'wb-file-digest'));
    }
    renderStatus();
  }
  async function getServers(): Promise<WorkbenchServersView> { const result = await api.request<WorkbenchServersView>('GET', '/api/workbench/servers'); if (!Array.isArray(result.servers)) throw new Error(t('Gestione server non disponibile su questo coordinator.', 'Server management is unavailable on this coordinator.')); return result; }
  async function renderServers() {
    const captured = epoch, revision = paneRevision; panel.replaceChildren(); info(panel, t('Lettura server…', 'Loading servers…'));
    try { const result = await getServers(); if (!valid(captured) || revision !== paneRevision) return; panel.replaceChildren();
      const toolbar = el('div', undefined, 'wb-panel-toolbar');
      if (result.canManage) toolbar.append(button(t('Aggiungi server', 'Add server'), () => serverForm()));
      const tools = [{label:t('Aggiorna elenco','Refresh list'),action:()=>{void renderServers();}}];
      if (result.canManage) tools.push({label:t('Importa SSH','Import SSH'),action:()=>{void importSsh();}});
      if (data?.user.role === 'admin') tools.push({label:t('Alias del coordinator','Coordinator aliases'),action:()=>{void importCoordinatorAliases();}});
      const listMenu = iconButton(t('Opzioni server','Server options'), () => contextMenu(listMenu,tools), 'more');
      listMenu.setAttribute('aria-haspopup','menu'); toolbar.append(listMenu); panel.append(toolbar);
      const archived = el('details',undefined,'wb-archived-servers');
      archived.append(el('summary',t('Server archiviati','Archived servers')));
      const activeLabels = new Map<string, number>();
      for (const server of result.servers) if (server.state !== 'archived') {
        activeLabels.set(server.label, (activeLabels.get(server.label) ?? 0) + 1);
      }
      for (const server of result.servers) {
        const card = el('section', undefined, 'wb-server-card');
        card.append(el('strong', server.label), el('small', server.kind === 'ssh' ? `SSH · ${server.sshAlias ?? server.hostname ?? ''}` : t('Locale','Local')));
        if (server.rootPath && (activeLabels.get(server.label) ?? 0) > 1) card.append(el('code', server.rootPath));
        const state = el('span', ({pending:t('Configurazione da completare', 'Setup needed'),configured:t('Pronto da collegare', 'Ready to connect'),verified:t('Raggiunto', 'Reachable'),unavailable:t('Non raggiungibile', 'Unreachable'),archived:t('Archiviato', 'Archived')})[server.state], 'wb-server-state'); state.dataset.state = server.state; card.append(state);
        const actions = el('div', undefined, 'wb-panel-toolbar');
        if (data?.user.role === 'admin' && server.sshAlias && !server.targetId && server.state !== 'archived') actions.append(button(t('Prepara server', 'Prepare server'), () => provisionServer(server)));
        if (server.canBrowse && server.state !== 'archived') actions.append(button(server.kind === 'ssh' ? t('Connetti', 'Connect') : t('Apri cartella','Open folder'),
          () => { void openFolderPicker({ serverId: server.id, projectId: project?.id, connect: server.kind === 'ssh' }); }, 'folder'));
        if (server.canManage) {
          const options = [
            {label:t('Modifica','Edit'),action:()=>serverForm(server)},
            {label:t('Condividi server','Share server'),action:()=>{void shareServer(server);}},
            server.state === 'archived' ? {label:t('Ripristina collegamento','Restore connection'),action:()=>{void restoreServer(server,card);}}
              : {label:t('Archivia','Archive'),action:()=>archiveServer(server)},
          ];
          const menu = iconButton(t(`Opzioni di ${server.label}`,`Options for ${server.label}`),()=>contextMenu(menu,options),'more');
          menu.setAttribute('aria-haspopup','menu'); actions.append(menu);
        }
        card.append(actions);
        (server.state === 'archived' ? archived : panel).append(card);
      }
      if (archived.childElementCount > 1) panel.append(archived);
      if (!result.servers.length) info(panel, t('Nessun server accessibile. Importa gli alias o registra un target autorizzato.', 'No accessible servers. Import aliases or register an authorized target.'));
    } catch (reason) { if (valid(captured) && revision === paneRevision) { panel.replaceChildren(); error(panel, reason); panel.append(button(t('Riprova', 'Retry'), () => { void renderServers(); })); } }
  }
  function serverForm(server?: WorkbenchServer) {
    const { dialog: modal, body } = dialog(server ? t('Modifica server', 'Edit server') : t('Registra server', 'Register server'), t('Associa un runner autorizzato. Chiavi private e comandi SSH non vengono accettati da questo modulo.', 'Bind an authorized runner. Private keys and SSH commands are not accepted in this form.'));
    const form = el('form'), label = el('input'), target = el('select'), path = el('input'); label.value = server?.label ?? ''; label.required = true; path.value = server?.rootPath ?? ''; path.placeholder = t('Radice registrata del runner', 'Registered runner root');
    const placeholder = el('option', t('Seleziona runner autorizzato', 'Select authorized runner')); placeholder.value = ''; target.append(placeholder);
    for (const item of data?.targets ?? []) { const option = el('option', item.label); option.value = item.id; target.append(option); } target.value = server?.targetId ?? ''; target.required = data?.user.role === 'admin'; target.disabled = data?.user.role !== 'admin'; path.readOnly = data?.user.role !== 'admin';
    for (const [name, field] of [[t('Nome', 'Name'), label], [t('Runner di esecuzione', 'Execution runner'), target], [t('Cartella iniziale', 'Initial folder'), path]] as const) { const wrap = el('label', name, 'wb-field'); wrap.append(field); form.append(wrap); }
    const submit = el('button', t('Salva server', 'Save server'), 'button primary'); submit.type = 'submit'; form.append(submit); body.append(form); const captured = epoch;
    form.addEventListener('submit', async event => { event.preventDefault(); submit.disabled = true; try { await api.request(server ? 'PATCH' : 'POST', `/api/workbench/servers${server ? '/' + encodeURIComponent(server.id) : ''}`, { label: label.value, ...(data?.user.role === 'admin' ? { targetId: target.value, ...(path.value.trim() ? { rootPath: path.value.trim() } : {}) } : {}), ...(server ? { expectedVersion: server.version } : {}) }); if (!valid(captured)) return; modal.close(); activate('remote'); } catch (reason) { if (valid(captured) && modal.isConnected) error(body, reason); } finally { submit.disabled = false; } });
  }
  async function shareServer(server: WorkbenchServer) {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Condividi server', 'Share server'), t('La lettura dei file e il diritto di associare progetti sono permessi distinti. I file riservati restano esclusi.', 'Reading files and binding projects are separate permissions. Sensitive files remain excluded.'));
    info(body, t('Lettura collaboratori…', 'Loading collaborators…'));
    try {
      const result = await api.request<{ users: Array<{id:string;name:string;role:string}> }>('GET', '/api/workbench/server-members');
      if (!valid(captured) || !modal.isConnected) return; body.replaceChildren();
      const selected = new Map<string,string>([...server.memberIds.map(id => [id, 'read'] as [string,string]), ...(server.developerIds ?? []).map(id => [id, 'develop'] as [string,string])]);
      for (const user of result.users.filter(item => item.id !== server.ownerId && item.id !== data?.user.id)) {
        const row = el('label', undefined, 'wb-share-user'), select = el('select');
        for (const [value, label] of [['none', t('Nessun accesso', 'No access')], ['read', t('Leggere file', 'Read files')], ...(['admin','operator'].includes(user.role) ? [['develop', t('Leggere e usare nei progetti', 'Read and use in projects')]] : [])]) { const option = el('option', label); option.value = value; select.append(option); }
        select.value = server.developerIds?.includes(user.id) ? 'develop' : server.memberIds.includes(user.id) ? 'read' : 'none'; selected.set(user.id, select.value); select.addEventListener('change', () => selected.set(user.id, select.value)); row.append(el('span', `${user.name} · ${user.role}`), select); body.append(row);
      }
      const owner = el('select');
      if (data?.user.role === 'admin') { const wrap = el('label', t('Proprietario del server', 'Server owner'), 'wb-field'); const none = el('option', t('Amministrazione del coordinator', 'Coordinator administration')); none.value = ''; owner.append(none); for (const user of result.users.filter(item => ['admin','operator'].includes(item.role))) { const item = el('option', user.name); item.value = user.id; owner.append(item); } owner.value = server.ownerId ?? ''; wrap.append(owner); body.append(wrap); }
      const save = button(t('Salva accessi', 'Save access'), () => { void (async () => { save.disabled = true; try { await api.request('PATCH', `/api/workbench/servers/${encodeURIComponent(server.id)}`, { expectedVersion:server.version, memberIds:[...selected].filter(([,role])=>role==='read').map(([id])=>id), developerIds:[...selected].filter(([,role])=>role==='develop').map(([id])=>id), ...(owner.value && owner.value !== server.ownerId ? {ownerId:owner.value} : {}) }); if (valid(captured)) { modal.close(); void renderServers(); } } catch (reason) { if (valid(captured) && modal.isConnected) error(body, reason); } finally { save.disabled = false; } })(); }); save.classList.add('primary'); body.append(save);
    } catch (reason) { if (valid(captured) && modal.isConnected) { body.replaceChildren(); error(body, reason); } }
  }
  async function restoreServer(server: WorkbenchServer, parent: HTMLElement) { const captured=epoch; try { await api.request('PATCH', `/api/workbench/servers/${encodeURIComponent(server.id)}`, {expectedVersion:server.version,archived:false});if(valid(captured))void renderServers(); } catch(reason) { if(valid(captured))error(parent,reason); } }
  function archiveServer(server: WorkbenchServer) { const { dialog: modal, body } = dialog(t('Archivia server', 'Archive server'), server.label); info(body, t('Il collegamento viene archiviato. I file sul server non vengono cancellati.', 'The connection is archived. Server files are not deleted.')); const captured = epoch; body.append(button(t('Conferma archiviazione', 'Confirm archive'), () => { void (async () => { try { await api.request('DELETE', `/api/workbench/servers/${encodeURIComponent(server.id)}`, { expectedVersion: server.version }); if (valid(captured)) { modal.close(); void renderServers(); } } catch (reason) { if (valid(captured)) error(body, reason); } })(); })); }
  function provisionServer(server: WorkbenchServer) {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Prepara server SSH', 'Prepare SSH server'), t('Il coordinator usa il proprio alias SSH e verifica la macchina. Dopo la conferma installa il runner yed1z e registra una cartella autorizzata.', 'The coordinator uses its own SSH alias and verifies the machine. After confirmation it installs the yed1z runner and registers an authorized folder.'));
    const rootPath = el('input'); rootPath.placeholder = t('Home dell’utente SSH (predefinita)', 'SSH user home (default)'); const field = el('label', t('Cartella autorizzata sul server', 'Authorized server folder'), 'wb-field'); field.append(rootPath); const preview = el('div'); body.append(el('strong', server.sshAlias), field);
    const check = button(t('Verifica e mostra anteprima', 'Verify and preview'), () => { void (async () => { check.disabled = true; preview.replaceChildren(); try {
      const proof = await api.request<ServerProvisionPreview>('POST', `/api/workbench/servers/${encodeURIComponent(server.id)}/provision/preview`, rootPath.value.trim() ? {rootPath:rootPath.value.trim()} : {});
      if (!valid(captured) || !modal.isConnected) return;
      for (const [name,value] of [[t('Alias SSH', 'SSH alias'),proof.sshAlias],[t('Cartella', 'Folder'),proof.rootPath],[t('Identità macchina', 'Machine identity'),proof.machineIdentity],['Node.js',proof.nodeVersion],[t('Journal persistente', 'Persistent journal'),proof.journalDirectory],['Runner SHA-256',proof.runnerDigest]]) { const row = el('div', undefined, 'wb-provision-fact'); row.append(el('strong',name),el('code',value)); preview.append(row); }
      info(preview, proof.reusesExistingJournal ? t('Il journal esistente verrà conservato.', 'The existing journal will be retained.') : t('Verrà creato un journal persistente fuori dai progetti.', 'A persistent journal will be created outside projects.'));
      for (const diagnostic of proof.diagnostics) info(preview,diagnostic);
      const apply = button(t('Installa runner e registra server', 'Install runner and register server'), () => { void (async () => { apply.disabled = true; try { await api.request('POST', `/api/workbench/servers/${encodeURIComponent(server.id)}/provision`, {previewId:proof.id}); if (valid(captured)) { modal.close(); await options.refresh(); activate('remote'); } } catch (reason) { if (valid(captured) && modal.isConnected) error(preview,reason); } finally { apply.disabled = false; } })(); }); apply.classList.add('primary'); preview.append(apply);
    } catch (reason) { if (valid(captured) && modal.isConnected) error(preview,reason); } finally { check.disabled = false; } })(); }); body.append(check,preview);
  }
  async function importCoordinatorAliases() {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Alias SSH del coordinator', 'Coordinator SSH aliases'), t('Questi alias provengono dalla configurazione OpenSSH del coordinator. Non vengono mostrate chiavi o direttive di comando.', 'These aliases come from the coordinator OpenSSH configuration. Keys and command directives are not shown.'));
    info(body, t('Lettura alias…', 'Loading aliases…'));
    try { const result = await api.request<SshImportPreview>('GET', '/api/workbench/ssh/aliases'); if (!valid(captured) || !modal.isConnected) return; body.replaceChildren(); const selected = new Set<string>();
      for (const diagnostic of result.diagnostics) info(body,diagnostic);
      for (const alias of result.aliases) { const row=el('label',undefined,'wb-alias'),check=el('input');check.type='checkbox';check.addEventListener('change',()=>{check.checked?selected.add(alias.alias):selected.delete(alias.alias);apply.disabled=!selected.size;});row.append(check,el('span',`${alias.alias} → ${alias.hostname ?? ''}`));body.append(row);for(const diagnostic of alias.diagnostics)info(body,diagnostic); }
      const apply = button(t('Importa alias selezionati', 'Import selected aliases'), () => { if (!selected.size) return; void (async () => { apply.disabled=true;try{await api.request('POST','/api/workbench/servers/import-coordinator',{aliases:[...selected]});if(valid(captured)){modal.close();activate('remote');}}catch(reason){if(valid(captured)&&modal.isConnected)error(body,reason);}finally{apply.disabled=false;} })(); }); apply.classList.add('primary'); apply.disabled = !selected.size; body.append(apply);
    } catch (reason) { if (valid(captured) && modal.isConnected) { body.replaceChildren(); error(body,reason); } }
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
      const apply = button(t('Importa alias selezionati', 'Import selected aliases'), () => { void (async () => { apply.disabled = true; try { await api.request('POST', '/api/workbench/servers/import', { text: source, aliases: [...selected] }); if (valid(captured)) { modal.close(); activate('remote'); } } catch (reason) { if (valid(captured)) error(preview, reason); } finally { apply.disabled = false; } })(); }); apply.disabled = !selected.size; preview.append(apply);
    } catch (reason) { if (valid(captured) && modal.isConnected) error(preview, reason); } })(); })); body.append(preview);
  }
  async function openFolderPicker(picker: FolderPickerOptions = {}) {
    const captured = epoch;
    const { dialog: modal, body } = dialog(picker.repository ? t('Associa repository','Link repository') : picker.connect ? t('Connessione SSH','SSH connection') : t('Apri cartella sul server', 'Open server folder'));
    info(body, t('Lettura server…', 'Loading servers…'));
    try {
      const available = await getServers(); if (!valid(captured) || !modal.isConnected) return; body.replaceChildren();
      const select = el('select'), path = el('input'), explorer = el('div', undefined, 'wb-folder-browser'), feedback = el('div'); select.setAttribute('aria-label', t('Server', 'Server')); path.setAttribute('aria-label', t('Percorso assoluto', 'Absolute path'));
      for (const server of available.servers.filter(item => item.canBrowse)) { const option = el('option', `${server.label} · ${server.rootPath ?? ''}`); option.value = server.id; select.append(option); }
      const requested = available.servers.find(item => item.id === picker.serverId && item.canBrowse);
      const initial = picker.connect || picker.repository ? requested : requested ?? available.servers.find(item => item.targetId === project?.targetId && item.canBrowse) ?? available.servers.find(item => item.canBrowse);
      if (!initial) { info(body, t('Non ci sono server esplorabili. Configura un runner nella sezione Server remoti.', 'No browsable servers. Configure a runner in Remote explorer.')); body.append(button(t('Apri server remoti', 'Open Remote explorer'), () => { modal.close(); activate('remote'); })); return; }
      select.value = initial.id;
      let listing: DirectoryListing | undefined, request = 0, connected = '';
      const selectedServer = () => available.servers.find(item => item.id === select.value)!;
      const choose = button(picker.projectId ? t('Usa questa cartella per il progetto', 'Use this folder for project') : t('Seleziona cartella', 'Select folder'), () => { void selectFolder(); }); choose.classList.add('primary'); choose.disabled = true;
      const controls = el('div', undefined, 'wb-picker-path'); controls.append(path, iconButton(t('Vai alla cartella', 'Go to folder'), () => { void load(path.value); }, 'folder'), iconButton(t('Copia percorso', 'Copy path'), () => { if (listing) void copy(listing.path); }, 'copy'));
      const footer = el('div', undefined, 'wb-binding-footer');
      body.append(select, controls, explorer, feedback); modal.append(footer);
      footer.append(choose);
      path.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void load(path.value); } }); select.addEventListener('change', () => { void load(selectedServer().rootPath); });
      async function load(absolutePath?: string, append = false) {
        const sequence = ++request, server = selectedServer(), base = `/api/workbench/servers/${encodeURIComponent(server.id)}`;
        const connecting = picker.connect && server.kind === 'ssh' && connected !== server.id;
        choose.disabled = true; feedback.replaceChildren();
        if (!append) explorer.replaceChildren(el('p', connecting ? t('Connessione SSH in corso…','Connecting over SSH…') : t('Lettura cartella…', 'Reading folder…'), 'wb-help'));
        try {
          if (connecting) {
            const proof = await api.request<ServerAttestation>('POST',base + '/verify',{});
            if (absolutePath === server.rootPath) absolutePath = proof.path;
          }
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          const result = await api.request<DirectoryListing>('GET', `${base}/tree?${new URLSearchParams({ ...(absolutePath ? { path: absolutePath } : {}), ...(append && listing?.nextCursor ? { cursor: listing.nextCursor } : {}) })}`);
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          if (picker.connect && server.kind === 'ssh') { connected = server.id; info(feedback,t(`Connesso via SSH · ${server.label}`,`Connected via SSH · ${server.label}`)); }
          listing = append && listing ? { ...result, entries: [...listing.entries, ...result.entries] } : result; path.value = listing.path; explorer.replaceChildren(); const tree = el('div', undefined, 'wb-file-tree'); tree.setAttribute('role', 'tree'); tree.setAttribute('aria-label', t('Cartelle del server', 'Server folders'));
          if (listing.parent !== undefined) explorer.append(button(t('Cartella superiore', 'Parent folder'), () => { void load(listing!.parent); }, 'folder'));
          const current = listing;
          renderTree(tree, current, entry => { if (entry.kind === 'directory') void load(entry.path); else if (picker.connect && entry.kind === 'file') void previewFile(base,entry,current); else { feedback.replaceChildren(); info(feedback, t('Seleziona una cartella, non un file.', 'Choose a folder, not a file.')); } }, entry => [{ label: t('Copia percorso', 'Copy path'), action: () => { void copy(entry.path); } }, { label: t('Copia percorso relativo', 'Copy relative path'), action: () => { void copy(entry.path.slice(current.rootPath.length).replace(/^\//, '')); } }, ...(entry.kind === 'directory' ? [{ label: t('Apri cartella', 'Open folder'), action: () => { void load(entry.path); } }] : [])]); explorer.append(tree);
          if (listing.nextCursor) explorer.append(button(t('Carica altri file', 'Load more files'), () => { void load(listing!.path, true); })); choose.disabled = !selectedServer().canBind;
          if (choose.disabled) info(feedback, t('Accesso in lettura: il titolare deve autorizzare l’associazione del progetto.', 'Read-only access: a server owner must authorize project binding.'));
        } catch (reason) { if (valid(captured) && modal.isConnected && sequence === request) {
          connected = ''; explorer.replaceChildren(); error(explorer, reason);
          if (picker.connect) explorer.append(button(t('Riconnetti','Reconnect'),()=>{void load(absolutePath);}));
        } }
      }
      async function previewFile(base: string, entry: WorkbenchDirectoryEntry, current: DirectoryListing) {
        const sequence = ++request; choose.disabled = true;
        try {
          const file = await api.request<WorkspaceFile>('GET',base + '/file?path=' + encodeURIComponent(entry.path));
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          const pre = el('pre',file.content,'wb-code'); pre.tabIndex = 0;
          explorer.replaceChildren(button(t('Torna alla cartella','Back to folder'),()=>{void load(current.path);}),
            el('p',file.path,'wb-help'),pre);
        } catch (reason) { if (valid(captured) && modal.isConnected && sequence === request) error(feedback,reason); }
      }
      async function selectFolder() {
        if (!listing) return;
        const sequence = ++request;
        choose.disabled = true; feedback.replaceChildren();
        const server = selectedServer();
        const selection: WorkspaceSelection = { serverId: server.id, targetId: server.targetId, path: listing.path, relativePath: relativePath(listing.path,listing.rootPath) };
        let confirmation = false;
        try {
          if (!picker.projectId) { picker.onSelect?.(selection); modal.close(); return; }
          info(feedback,t('Controllo della cartella…','Checking the folder…'));
          const base = `/api/projects/${encodeURIComponent(picker.projectId)}/workspace`;
          const proof = await api.request<WorkspaceBindingPreview>('POST', base+'/preview', { serverId: selection.serverId, path: selection.path, ...(picker.editor ? { editor: picker.editor } : {}) });
          if (!valid(captured) || !modal.isConnected || sequence !== request) return;
          if (picker.editor && proof.editorMatch !== true) throw new Error(t('La cartella dell’editor non corrisponde al server verificato.', 'The editor folder does not match the verified server.'));
          confirmation = true;
          for (const element of [select,controls,explorer]) element.hidden=true;
          feedback.replaceChildren(el('strong', t('Cartella verificata', 'Folder verified')),
            el('p',server.label,'wb-binding-server'),el('code', proof.absolutePath));
          info(feedback,t('I prossimi lavori di questo progetto useranno questa cartella. Chat e prove restano nel progetto.','Future work for this project uses this folder. Chats and evidence stay in the project.'));
          const back = button(t('Cambia cartella','Change folder'),()=>{
            for (const element of [select,controls,explorer]) element.hidden=false;
            footer.replaceChildren(choose);
            void load(selection.path);
          });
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
          confirm.focus({preventScroll:true});
        } catch (reason) {
          if (valid(captured) && modal.isConnected && sequence===request) { feedback.replaceChildren(); error(feedback, reason); }
        } finally {
          if (!confirmation && sequence===request && modal.isConnected) choose.disabled=!selectedServer().canBind;
        }
      }
      await load(picker.initialPath ?? (picker.projectId === project?.id && initial.targetId === project?.targetId && !picker.serverId ? projectPath() : initial.rootPath));
      if(picker.repository && listing && !choose.disabled) await selectFolder();
    } catch (reason) { if (valid(captured) && modal.isConnected) { body.replaceChildren(); error(body, reason); } }
  }
  async function bindEditor() {
    if (!api.editorFolder || !project) return; const captured = epoch;
    try { const editor = await api.editorFolder(); if (editor && valid(captured)) await openFolderPicker({ projectId: project.id, initialPath: editor.path, editor }); }
    catch (reason) { if (valid(captured)) { const { body } = dialog(t('Associazione editor', 'Editor binding')); error(body, reason); } }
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
  q('#wb-project-setup')?.addEventListener('click', options.configureProject);
  q('#wb-workspace-setup')?.addEventListener('click', () => { void openFolderPicker({ projectId: project?.id }); });
  q('#wb-collapse-sidebar').addEventListener('click', () => { if (win.innerWidth <= 720) q('#close-navigation').click(); else { layout.collapsed = true; applyLayout(); saveLayout(); } });
  const overlayObserver = new win.MutationObserver(() => { const overlay = (win.innerWidth <= 720 && shell.classList.contains('sidebar-open')) || (win.innerWidth <= 1020 && shell.classList.contains('team-open')); for (const id of ['#wb-menubar', '#wb-activitybar', '#wb-statusbar']) q(id).inert = overlay; });
  overlayObserver.observe(shell, { attributes: true, attributeFilter: ['class'] });
  const languageObserver = new win.MutationObserver(() => { renderChrome(); renderActivity(); }); languageObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const keyboard = (event: KeyboardEvent) => { if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'e') { event.preventDefault(); activate('explorer'); } if (event.ctrlKey && event.key.toLowerCase() === 'b' && !event.shiftKey) { event.preventDefault(); layout.collapsed = !layout.collapsed; applyLayout(); saveLayout(); } };
  root.addEventListener('keydown', keyboard);
  applyLayout(); renderChrome();
  return {
    update(next, selected, view, conversationId) {
      const nextIdentity = JSON.stringify([next.user.id,next.user.role,selected?.id,selected?.membershipRevision,selected?.targetId,selected?.workspace,next.executionContexts?.find(item=>item.projectId===selected?.id)?.directory]);
      if (identity && identity !== nextIdentity) { this.clear(); }
      const changed = identity !== nextIdentity || project?.updatedAt !== selected?.updatedAt; identity = nextIdentity;
      const previousView = currentView; data = next; project = selected; currentView = view;
      const openServers = previousView !== view && view === 'servers';
      if (openServers) { layout.activity = 'remote'; layout.collapsed = false; applyLayout(); }
      const area = ['models','connections','manual','infrastructure'].includes(view) ? 'settings' : view === 'workspace' ? 'git'
        : view === 'control' && layout.activity === 'settings' ? 'conversations' : undefined;
      const areaChanged = previousView !== view && area !== undefined && layout.activity !== area;
      if (areaChanged) layout.activity = area;
      if ((currentView !== 'control' || currentConversationId !== conversationId) && currentFile) showFile(undefined);
      currentConversationId = conversationId;
      if (lastChromeKey !== chromeKey()) renderChrome(); if (changed || openServers || areaChanged || !panel.childNodes.length) { directory = undefined; renderActivity(); }
    },
    clear() { ++epoch; ++paneRevision; closeContext?.(); for (const modal of dialogs) { if (typeof modal.close === 'function') modal.close(); modal.remove(); } dialogs.clear(); data = undefined; project = undefined; directory = undefined; treePages.clear(); expandedFolders.clear(); files.clear(); identity = ''; currentConversationId = undefined; panel.replaceChildren(); showFile(undefined); renderStatus(); },
    dispose() { this.clear(); disposed = true; for (const cleanup of cleanups) cleanup(); overlayObserver.disconnect(); languageObserver.disconnect(); root.removeEventListener('keydown', keyboard); },
    openFolderPicker, bindEditor,
  };
}
