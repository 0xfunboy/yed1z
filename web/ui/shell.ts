import { ATTACHMENT_ACCEPT } from '../../src/shared/attachment-formats.ts';

// The server workbench presents these actions only in the active conversation.
export const folderToolsHeading = 'Strumenti della cartella';
export const sharedFolderTools = [
  { view: 'workspace', label: 'Cartella e Git', icon: 'git' },
  { view: 'agents', label: 'Agenti', icon: 'people' },
  { view: 'knowledge', label: 'Conoscenza', icon: 'book' },
  { view: 'journey', label: 'Percorso di lavoro', icon: 'activity' },
  { view: 'releases', label: 'Consegne e rilasci', icon: 'rocket' },
] as const;

/** Static shared Web/VS Code shell. Behavior and authenticated state are composed by ControlRoom. */
export function controlRoomShell(messageLimit: number): string {
  const projectPicker = `<div class="record-row working-folder-active">
            <button type="button" id="project-select" class="button working-folder-choice working-folder-trigger" aria-controls="working-folder-picker" aria-expanded="false" disabled>Scegli un server</button>
            <button type="button" id="working-folder-info" class="record-info-button" aria-haspopup="dialog" hidden></button>
          </div>
          <div id="working-folder-picker" class="working-folder-picker" hidden></div>`;
  const newProject = `<button id="new-project" class="icon-button" title="Nuovo progetto" aria-label="Nuovo progetto"></button>`;
  const folderMenu = `<details id="folder-options" class="wb-menu folder-options" hidden>
    <summary class="icon-button" id="folder-options-trigger" aria-controls="folder-options-panel" aria-label="Impostazioni del progetto" title="Impostazioni del progetto"></summary>
    <nav id="folder-options-panel" class="wb-menu-items folder-options-panel" aria-label="Impostazioni del progetto">
      <div class="folder-menu-group">
        <p>Configurazione e accesso</p>
        <button type="button" class="wb-button" id="project-settings">Configurazione</button>
        <button type="button" class="wb-button" id="manage-workspace" hidden><span></span></button>
        <button type="button" class="wb-button" data-view="workspace">${sharedFolderTools[0].label}</button>
        <button type="button" class="wb-button" id="add-developer" hidden>Team della cartella</button>
        <button type="button" class="wb-button" id="folder-visibility" hidden>Visibilità</button>
      </div>
      <div class="folder-menu-group">
        <p>${folderToolsHeading}</p>
        ${sharedFolderTools.slice(1).map(tool => `<button type="button" class="wb-button"${tool.view === 'journey' ? ' id="open-journey"' : ''} data-view="${tool.view}">${tool.label}</button>`).join('')}
      </div>
      <div class="folder-menu-group" id="folder-management" hidden>
        <button type="button" class="wb-button" id="folder-rename">Rinomina in YED1Z</button>
        <button type="button" class="wb-button" id="folder-delete">Rimuovi da YED1Z</button>
      </div>
    </nav>
  </details>`;
  const workspaceContext = `<div id="workspace-context" class="workspace-context" role="group" aria-label="Workspace" aria-live="polite" aria-atomic="true" hidden>
        <strong id="workspace-context-machine" hidden></strong>
        <span class="workspace-context-folder"><span id="workspace-context-name"></span></span>
        <span id="workspace-context-destination" class="sr-only"></span><span id="workspace-context-path" class="sr-only"></span>
      </div>`;
  return `<a class="skip-link" href="#message-input">All'orchestratore</a>
      <div class="shell control-room-shell workbench-shell" id="shell"><header class="wb-menubar" id="wb-menubar" aria-label="Menu applicazione"><button id="approval-inbox" class="wb-button" type="button" aria-haspopup="dialog" aria-live="polite" hidden></button><span class="wb-connection-warning" id="connection-state" role="status" hidden></span></header><nav class="wb-activitybar" id="wb-activitybar" aria-label="Barra attività"></nav><aside class="sidebar" id="navigation-sidebar" aria-label="Server e conversazioni">
      <div class="wb-context-heading"><span id="wb-context-title">Server</span><div class="sidebar-heading-actions">${newProject}<button type="button" id="close-navigation" class="icon-button" aria-label="Chiudi navigazione" title="Chiudi navigazione"></button></div></div>
      <nav id="wb-mobile-activities" class="wb-mobile-activities" aria-label="Barra attività"></nav>
      <div class="sidebar-content">
        <div class="sidebar-project-context">
          ${projectPicker}
        </div>
        <section id="wb-context-panel" class="wb-context-panel" aria-label="Dettaglio attività" hidden></section>
      <div id="wb-conversations" class="wb-conversations"><div class="history-heading"><span class="eyebrow">CONVERSAZIONI</span><button id="new-conversation" class="icon-button" title="Nuova conversazione" aria-label="Nuova conversazione"></button></div>
      <div id="history-scopes"></div><label class="sr-only" for="history-search">Cerca una conversazione</label><input id="history-search" class="history-search" type="search" placeholder="Cerca nelle tue conversazioni…" autocomplete="off"><div class="history" id="history"></div><button type="button" id="older-threads" class="text-button" hidden></button>
      </div></div><div id="wb-sidebar-sash" class="wb-sash" role="separator" aria-label="Larghezza pannello laterale" aria-orientation="vertical" tabindex="0"></div></aside>
      <div class="sidebar-backdrop" id="sidebar-backdrop" aria-hidden="true"></div>
      <main class="workspace"><header class="topbar"><div class="row topbar-context"><button type="button" class="icon-button" id="view-back" disabled></button><button type="button" class="icon-button" id="open-home" data-open-home aria-label="Home" title="Home"></button><div class="topbar-heading">${workspaceContext}<span class="topbar-context-divider" aria-hidden="true"></span><h1 id="page-title" tabindex="-1">Conversazione</h1></div></div><div class="topbar-actions"><button type="button" class="icon-button" id="chat-shared-discussion" hidden></button><button type="button" class="text-button chat-folder-scope" id="chat-folder-scope" hidden></button><button class="button primary" id="guest-login-btn" aria-label="Accedi" hidden><span>Accedi</span></button>${folderMenu}<button type="button" id="chat-options" aria-label="Impostazioni chat" title="Impostazioni chat" aria-haspopup="dialog" hidden></button></div></header>
      <div id="preview-location" class="preview-location" hidden></div><div class="banner" id="banner" role="status" hidden><span></span><button class="icon-button" id="close-banner" aria-label="Chiudi avviso"></button></div>
      <div class="content" id="content"><section class="control-home" id="native-start" aria-labelledby="native-start-title" hidden></section><section class="control-room" id="control-view" aria-label="Control room"><section class="conversation" aria-label="Orchestratore e conversazione"><div id="wb-document-tabs" class="wb-document-tabs" role="tablist" aria-label="Chat e file aperti" hidden></div><section id="wb-file-editor" class="wb-file-editor" aria-label="Anteprima file" hidden></section>
      <div id="chat-branch-origin" hidden></div><div id="messages" class="messages" role="log" aria-label="Messaggi" aria-live="off"></div><p id="shared-chat-note" class="shared-chat-note" hidden></p><div class="composer-wrap"><aside class="inline-approvals" id="inline-approvals" aria-label="Decisioni in attesa" aria-live="polite" hidden></aside><aside id="followup-queue" class="followup-queue" aria-live="polite" hidden></aside><div id="composer-next" class="composer-next" hidden></div><form id="composer" class="composer"><div id="full-access-status" hidden><span role="status"></span><button type="button" class="button small subtle" id="revoke-full-access"></button></div><div id="attachments-preview" class="attachments-preview" hidden></div><div id="composer-commands" class="composer-commands" role="listbox" aria-label="Comandi della chat" hidden></div><label class="sr-only" for="message-input">Parla con il tuo orchestratore</label><textarea id="message-input" aria-autocomplete="list" aria-controls="composer-commands" rows="3" maxlength="${messageLimit}" placeholder="Scrivi un messaggio, oppure / per i comandi…" required></textarea><div class="composer-tools">
      <div class="composer-models"><button id="attach-file" class="icon-button" type="button" aria-label="Allega file" title="Allega file"></button><button id="model-picker" class="model-button" type="button" aria-haspopup="dialog"><span id="model-label">Seleziona modello</span></button><button type="button" class="composer-context-meter" id="model-quota" aria-haspopup="dialog" hidden></button><span id="active-mission-model" class="active-mission-model" hidden></span><button type="button" class="composer-context-meter" id="composer-context" aria-haspopup="dialog"><span id="context-meter-label">Contesto</span> <span id="context-meter-value">—</span></button></div>
      <div class="composer-options"><select id="mode-select" hidden aria-label="Modalità"><option value="auto">Auto</option><option value="chat">Chat diretta</option><option value="mission">Squadra</option></select><div class="composer-choice" id="approval-control" hidden><label id="approval-label" for="approval-mode">Approvazioni</label><select id="approval-mode" aria-describedby="approval-mode-hint"><option value="manual">Manuale</option><option value="automatic">Automatica</option><option value="full" hidden disabled>Full Access</option><option value="custom" disabled hidden>Personalizzata</option></select><span id="approval-mode-hint" class="sr-only"></span></div><div class="composer-choice" id="effort-control" hidden><label for="reasoning-effort">Ragionamento</label><select id="reasoning-effort"></select></div></div>
      <div class="composer-submit"><button id="stop" class="send stop" type="button" aria-label="Interrompi attività" hidden></button><button id="send" class="send" type="submit" aria-label="Invia all'orchestratore"></button></div>
      </div></form></div></section>
      <div id="team-backdrop" class="team-backdrop" aria-hidden="true"></div><aside id="agent-drawer" class="team-panel" aria-label="Missione"><div id="wb-inspector-sash" class="wb-sash wb-inspector-sash" role="separator" aria-label="Larghezza pannello agenti" aria-orientation="vertical" tabindex="0"></div><header class="team-header"><div class="row spread"><h2 class="row" id="team-title">Missione</h2><button class="icon-button close-team" id="close-team" aria-label="Chiudi pannello missione"></button></div></header>
      <div id="activity-strip" class="activity-strip" hidden></div><div class="team-body" id="team-body"></div><div class="task-detail" id="task-detail" hidden></div></aside></section><section id="page-view" class="page" hidden></section></div></main><footer id="wb-statusbar" class="wb-statusbar" aria-label="Stato del workspace"></footer></div><div class="toast-stack" id="toasts" role="status" aria-live="polite"></div><input id="file-input" type="file" accept="${ATTACHMENT_ACCEPT}" multiple hidden>`;
}
