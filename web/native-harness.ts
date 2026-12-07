import type { ClientApi } from './api.ts';
import type { Bootstrap, Project } from '../src/contracts.ts';
import type { ServerAttestation, WorkbenchServersView, WorkspaceBindingPreview, WorkspaceEditorProposal } from '../src/workbench-types.ts';
import type { FolderPickerOptions, Workbench, WorkbenchOptions, WorkspaceSelection } from './workbench.ts';
import { openDialog } from './ui/dialog.ts';

/** The editor already owns its workbench. This surface owns only harness navigation and binding. */
export function mountNativeHarness(root: HTMLElement, api: ClientApi, options: WorkbenchOptions): Workbench {
  const doc = root.ownerDocument, win = doc.defaultView!;
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const t = (it: string, en: string) => doc.documentElement.lang === 'en' ? en : it;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node;
  };
  const button = (label: string, action: () => void, className = 'button') => {
    const node = el('button', label, className); node.type = 'button'; node.addEventListener('click', action); return node;
  };
  const listen = (node: EventTarget, type: string, action: EventListener) => {
    node.addEventListener(type, action); cleanups.push(() => node.removeEventListener(type, action));
  };
  let data: Bootstrap | undefined, project: Project | undefined, conversationId: string | undefined;
  let identity = '', epoch = 0, disposed = false, drawer: 'conversations' | 'sections' = 'conversations', actionsKey = '';
  const cleanups: Array<() => void> = [], dialogs = new Set<HTMLDialogElement>();
  const menu = q<HTMLDetailsElement>('#native-actions');
  const valid = (captured: number, modal?: HTMLDialogElement) => !disposed && captured === epoch && (!modal || modal.isConnected && modal.open);
  const showError = (parent: HTMLElement, error: unknown) => {
    const node = el('p', error instanceof Error ? error.message : String(error), 'form-error'); node.setAttribute('role', 'alert'); parent.append(node);
  };
  const dialog = (title: string, description: string) => {
    const result = openDialog(root, { title, description, closeLabel: t('Chiudi', 'Close'), className: 'native-binding-dialog' });
    const close = result.dialog.querySelector<HTMLButtonElement>('.dialog-header button')!; close.textContent = '×';
    dialogs.add(result.dialog); result.dialog.addEventListener('close', () => dialogs.delete(result.dialog), { once: true }); return result;
  };

  function selectDrawer(next: typeof drawer, focus = false) {
    const starting = q('#shell').hasAttribute('data-native-start');
    drawer = starting ? 'sections' : next;
    for (const name of ['conversations', 'sections'] as const) {
      const selected = name === drawer, tab = q<HTMLButtonElement>(`#native-tab-${name}`);
      tab.hidden = starting && name === 'conversations';
      tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
      const panel = q(name === 'conversations' ? '#native-history' : '#native-sections');
      if (!q('#native-start').contains(panel)) panel.hidden = !selected;
    }
    if (focus) q(drawer === 'conversations' ? '#history-search' : '#native-sections [aria-current="page"]')?.focus();
  }
  function openDrawer(next: typeof drawer) {
    q('#mobile-menu').click(); selectDrawer(next, true);
  }
  function render() {
    const title = data?.conversations.find(item => item.id === conversationId && item.projectId === project?.id)?.title ?? t('Nuova conversazione', 'New conversation');
    q('#native-conversation-title').textContent = title;
    q('#native-conversations').title = title;
    q('#native-conversations').setAttribute('aria-label', `${t('Conversazioni', 'Conversations')}: ${title}`);
    q('#native-tab-conversations').textContent = t('Conversazioni', 'Conversations');
    q('#native-tab-sections').textContent = t('Strumenti', 'Harness tools');
    q('#native-navigation-title').textContent = t('Il tuo harness', 'Your harness');
    if (!data?.workbenchFeatures?.editorWorkspace) q('#native-context-label').textContent = t('Contesto di esecuzione', 'Execution context');
    q('#native-new-conversation').title = t('Nuova conversazione', 'New conversation');
    q('#native-new-conversation').setAttribute('aria-label', t('Nuova conversazione', 'New conversation'));
    q('#native-actions summary').title = t('Azioni progetto', 'Project actions');
    q('#native-actions summary').setAttribute('aria-label', t('Azioni progetto', 'Project actions'));
    const manage = !!project && !!data && data.user.role !== 'viewer' && (data.user.role === 'admin' || project.ownerId === data.user.id);
    const nextActionsKey = JSON.stringify([doc.documentElement.lang, identity, manage]);
    selectDrawer(drawer);
    if (actionsKey === nextActionsKey) return;
    actionsKey = nextActionsKey;
    const actions = q('#native-workspace-actions'); actions.replaceChildren();
    if (api.editorFolder && !data?.workbenchFeatures?.editorWorkspace) {
      const bind = button(t('Associa cartella dell’editor…', 'Bind editor folder…'), () => { menu.open = false; void bindEditor(); });
      bind.disabled = !manage; actions.append(bind);
    }
  }

  async function openFolderPicker(picker: FolderPickerOptions = {}) {
    const captured = epoch;
    const { dialog: modal, body } = dialog(t('Associa cartella dell’editor', 'Bind editor folder'), t('Scegli la cartella in VS Code. Il coordinator verifica che il runner veda la stessa macchina e la stessa cartella prima di usarla per il progetto.', 'Choose the folder in VS Code. The coordinator verifies that the runner sees the same machine and folder before using it for the project.'));
    body.append(el('p', t('Lettura cartella dell’editor…', 'Reading editor folder…'), 'fine-print'));
    try {
      const editor = picker.editor ?? await api.editorFolder?.();
      if (!valid(captured, modal)) return;
      if (!editor) { body.replaceChildren(el('p', t('Apri una cartella in VS Code e ripeti l’associazione. Nessun progetto è stato modificato.', 'Open a folder in VS Code and repeat binding. No project has been changed.'), 'fine-print')); return; }
      const available = await api.request<WorkbenchServersView>('GET', '/api/workbench/servers');
      if (!valid(captured, modal)) return;
      body.replaceChildren();
      const path = el('code', editor.path, 'native-binding-path');
      const select = el('select'); select.setAttribute('aria-label', t('Server autorizzato', 'Authorized server'));
      const eligible = available.servers.filter(server => server.canBind && server.canBrowse && server.targetId);
      for (const server of eligible) { const item = el('option', `${server.label} · ${server.rootPath ?? ''}`); item.value = server.id; select.append(item); }
      const initial = eligible.find(server => server.id === picker.serverId) ?? eligible.find(server => server.targetId === project?.targetId) ?? eligible[0];
      body.append(el('strong', t('Cartella aperta in VS Code', 'Folder open in VS Code')), path);
      if (!initial) {
        body.append(el('p', t('Nessun server è autorizzato ad associare progetti per questo account. Chiedi al titolare del server l’accesso developer.', 'No server authorizes project binding for this account. Ask the server owner for developer access.'), 'fine-print'));
        body.append(button(t('Configurazione esecuzione', 'Execution configuration'), () => { modal.close(); options.navigate('servers'); })); return;
      }
      select.value = initial.id;
      const field = el('label', t('Server del runner', 'Runner server'), 'native-binding-field'); field.append(select); body.append(field);
      const feedback = el('div', undefined, 'native-binding-feedback');
      let request = 0;
      const choose = button(t('Verifica associazione', 'Verify binding'), () => { void preview(); }); choose.classList.add('primary');
      body.append(choose, feedback);
      select.addEventListener('change', () => { ++request; feedback.replaceChildren(); choose.disabled = false; });
      async function currentEditor() {
        const current = await api.editorFolder?.();
        if (!current || current.machineIdentity !== editor!.machineIdentity || current.path !== editor!.path) throw new Error(t('La cartella dell’editor è cambiata. Chiudi e ripeti l’associazione dalla cartella corrente.', 'The editor folder changed. Close and repeat binding from the current folder.'));
      }
      async function preview() {
        const sequence = ++request, selected = eligible.find(server => server.id === select.value)!;
        choose.disabled = true; feedback.replaceChildren();
        try {
          await currentEditor(); if (!valid(captured, modal) || sequence !== request) return;
          const proof = picker.projectId
            ? await api.request<WorkspaceBindingPreview>('POST', `/api/projects/${encodeURIComponent(picker.projectId)}/workspace/preview`, { serverId: selected.id, path: editor!.path, editor })
            : await api.request<ServerAttestation>('POST', `/api/workbench/servers/${encodeURIComponent(selected.id)}/verify`, { path: editor!.path });
          if (!valid(captured, modal) || sequence !== request) return;
          const absolutePath = 'absolutePath' in proof ? proof.absolutePath : proof.path;
          if (proof.machineIdentity !== editor!.machineIdentity || absolutePath !== editor!.path || picker.projectId && (!('editorMatch' in proof) || proof.editorMatch !== true)) throw new Error(t('La cartella dell’editor non corrisponde al server verificato.', 'The editor folder does not match the verified server.'));
          feedback.append(el('strong', t('Macchina e cartella corrispondono', 'Machine and folder match')), el('code', absolutePath), el('p', proof.machineIdentity, 'fine-print'));
          feedback.append(el('p', picker.projectId ? t('I prossimi lavori useranno questa cartella. Conversazioni e prove esistenti restano conservate.', 'Future work uses this folder. Existing conversations and evidence are retained.') : t('La cartella sarà proposta nel progetto. Il salvataggio eseguirà di nuovo la verifica prima dell’associazione.', 'The folder will be proposed for the project. Saving verifies it again before binding.'), 'fine-print'));
          const confirm = button(picker.projectId ? t('Conferma associazione', 'Confirm binding') : t('Usa questa cartella', 'Use this folder'), () => { void confirmBinding(); });
          feedback.append(confirm); confirm.focus();
          async function confirmBinding() {
            confirm.disabled = true;
            try {
              await currentEditor(); if (!valid(captured, modal) || sequence !== request) return;
              if ('id' in proof) await api.request('POST', `/api/projects/${encodeURIComponent(picker.projectId!)}/workspace/bind`, { previewId: proof.id });
              if (!valid(captured, modal) || sequence !== request) return;
              const selection: WorkspaceSelection & { editor: WorkspaceEditorProposal } = { serverId: selected.id, targetId: selected.targetId, path: absolutePath, relativePath: proof.relativePath, editor: editor! };
              picker.onSelect?.(selection); modal.close(); if (picker.projectId) await options.refresh();
            } catch (error) { if (valid(captured, modal) && sequence === request) showError(feedback, error); }
            finally { if (valid(captured, modal) && sequence === request) confirm.disabled = false; }
          }
        } catch (error) { if (valid(captured, modal) && sequence === request) showError(feedback, error); }
        finally { if (valid(captured, modal) && sequence === request) choose.disabled = false; }
      }
    } catch (error) { if (valid(captured, modal)) { body.replaceChildren(); showError(body, error); } }
  }
  async function bindEditor() {
    if (data?.workbenchFeatures?.editorWorkspace && options.openEditorProject) await options.openEditorProject();
    else if (project) await openFolderPicker({ projectId: project.id });
  }

  listen(q('#mobile-menu'), 'click', () => selectDrawer('conversations', true));
  listen(q('#native-conversations'), 'click', () => openDrawer('conversations'));
  listen(q('#native-new-conversation'), 'click', () => q('#new-conversation').click());
  for (const name of ['conversations', 'sections'] as const) {
    const tab = q(`#native-tab-${name}`);
    listen(tab, 'click', () => selectDrawer(name));
    listen(tab, 'keydown', raw => {
      const event = raw as KeyboardEvent;
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); const next = event.key === 'Home' ? 'conversations' : event.key === 'End' ? 'sections' : name === 'conversations' ? 'sections' : 'conversations';
        selectDrawer(next); q(`#native-tab-${drawer}`).focus();
      }
    });
  }
  listen(menu, 'keydown', raw => {
    const event = raw as KeyboardEvent;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); menu.open = false; q('#native-actions summary').focus(); }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); menu.open = true;
      const controls = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(node => !node.closest('[hidden]'));
      const index = controls.indexOf(doc.activeElement as HTMLButtonElement);
      controls[event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : controls.length - 1)) % controls.length]?.focus();
    }
  });
  listen(doc, 'pointerdown', event => { if (menu.open && !menu.contains(event.target as Node)) menu.open = false; });
  listen(root, 'keydown', raw => {
    const event = raw as KeyboardEvent;
    // Do not consume VS Code's Explorer, sidebar or editor key bindings.
    if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'h' && !root.querySelector('dialog[open]')) { event.preventDefault(); openDrawer('conversations'); }
  });
  const language = new win.MutationObserver(render); language.observe(doc.documentElement, { attributes: true, attributeFilter: ['lang'] });
  render();
  return {
    update(next, selected, view, thread) {
      const key = JSON.stringify([next.user.id, next.user.role, selected?.id, selected?.membershipRevision, selected?.targetId, selected?.workspace]);
      if (identity && identity !== key) this.clear(); identity = key;
      data = next; project = selected; conversationId = thread;
      q('#shell').dataset.harnessView = view;
      render();
    },
    clear() {
      ++epoch; identity = ''; actionsKey = ''; data = undefined; project = undefined; conversationId = undefined; menu.open = false;
      for (const modal of dialogs) { modal.close(); modal.remove(); } dialogs.clear(); render();
    },
    dispose() { this.clear(); disposed = true; language.disconnect(); for (const cleanup of cleanups) cleanup(); },
    openFolderPicker, bindEditor,
  };
}
