/** Static shared Web/VS Code shell. Behavior and authenticated state are composed by ControlRoom. */
export function controlRoomShell(messageLimit: number): string {
  const projectPicker = `<label class="sr-only" for="project-select">Progetto attivo</label><select id="project-select" class="project-switch" aria-describedby="project-workspace"><option value="">Scegli un progetto</option></select>`;
  const newProject = `<button id="new-project" class="icon-button" title="Nuovo progetto" aria-label="Nuovo progetto"></button>`;
  const appearance = `<button type="button" class="language-switch" id="language-switch"><span lang="it">IT</span><i aria-hidden="true">/</i><span lang="en">EN</span></button><button type="button" class="icon-button" id="theme-switch"></button>`;
  const workflows = `<button class="button subtle" id="quick-connect"><span>Collega modello</span></button><span class="connection-state" id="connection-state"><i class="status-dot"></i>COLLEGAMENTO</span><button class="button primary" id="guest-login-btn" aria-label="Accedi" hidden><span>Accedi</span></button><button class="button subtle" id="project-settings"><span>Progetto</span></button>`;
  return `<a class="skip-link" href="#message-input">All'orchestratore</a>
      <div class="shell control-room-shell workbench-shell" id="shell"><header class="wb-menubar" id="wb-menubar" aria-label="Menu applicazione"></header><nav class="wb-activitybar" id="wb-activitybar" aria-label="Barra attività"></nav><aside class="sidebar" id="navigation-sidebar" aria-label="Progetti e conversazioni">
      <div class="wb-context-heading"><span id="wb-context-title">PROGETTO</span><button type="button" id="close-navigation" class="icon-button" aria-label="Chiudi navigazione" title="Chiudi navigazione"></button></div>
      <nav id="wb-mobile-activities" class="wb-mobile-activities" aria-label="Barra attività"></nav>
      <div class="sidebar-content">
        <div class="sidebar-project-context">
          <div class="project-label"><span class="eyebrow">Progetto attivo</span>${newProject}</div>
          ${projectPicker}<small id="project-workspace" class="project-workspace"></small>
          <button type="button" id="manage-workspace" class="text-button manage-workspace" hidden>Gestisci server e cartella</button>
        </div>
        <section id="wb-context-panel" class="wb-context-panel" aria-label="Dettaglio attività" hidden></section>
        <div id="wb-legacy-nav">
          <nav class="nav sidebar-project-nav" aria-label="Sezioni" data-nav-area="chat">
            <button type="button" class="nav-item active" data-view="control" aria-current="page">Chat e squadra</button>
            <button type="button" class="nav-item" data-view="agents">Agenti</button>
            <button type="button" class="nav-item" data-view="journey">Percorso del progetto</button>
            <button type="button" class="nav-item" data-view="knowledge">Conoscenza</button>
            <button type="button" class="nav-item" data-view="releases">Consegne e rilasci</button>
          </nav>
          <nav class="nav sidebar-project-nav" aria-label="Configurazione" data-nav-area="settings">
            <span class="nav-group">CONFIGURAZIONE</span>
            <button type="button" class="nav-item" data-view="models">Catalogo modelli</button>
            <button type="button" class="nav-item" data-view="connections">Account e connessioni</button>
            <button type="button" class="nav-item" data-view="settings">Impostazioni</button>
            <button type="button" class="nav-item" id="wb-project-setup">Impostazioni del progetto</button>
            <button type="button" class="nav-item" id="wb-workspace-setup">Server e cartella</button>
            <button type="button" class="nav-item" data-view="workspace">Workspace e Git</button>
            <button type="button" class="nav-item" data-view="servers">Server SSH</button>
            <button type="button" class="nav-item" data-view="infrastructure">Dashboard cluster</button>
            <button type="button" class="nav-item guide-link" data-view="manual">Manuale interattivo</button>
          </nav>
        </div>
      <div id="wb-conversations" class="wb-conversations"><div class="history-heading"><span class="eyebrow">CONVERSAZIONI</span><button id="new-conversation" class="icon-button" title="Nuova conversazione" aria-label="Nuova conversazione"></button></div>
      <div id="history-scopes"></div><label class="sr-only" for="history-search">Cerca una conversazione</label><input id="history-search" class="history-search" type="search" placeholder="Cerca nelle tue conversazioni…" autocomplete="off"><div class="history" id="history"></div><button type="button" id="older-threads" class="text-button" hidden></button>
      <section id="mission-navigation" class="mission-navigation" aria-label="Missioni recenti" hidden></section></div></div><div class="sidebar-footer"><div class="avatar" id="user-avatar" aria-hidden="true"></div><div class="user-copy"><strong id="user-name">Il tuo spazio</strong><small id="user-role">Connessione…</small></div><button class="icon-button appearance-button" id="appearance-settings" aria-label="Aspetto" aria-haspopup="dialog" title="Aspetto"></button><button class="icon-button" id="user-action" aria-label="Esci" title="Esci"></button></div><div id="wb-sidebar-sash" class="wb-sash" role="separator" aria-label="Larghezza pannello laterale" aria-orientation="vertical" tabindex="0"></div></aside>
      <div class="sidebar-backdrop" id="sidebar-backdrop" aria-hidden="true"></div>
      <main class="workspace"><header class="topbar"><div class="row topbar-context"><button class="icon-button mobile-menu" id="mobile-menu" aria-label="Apri navigazione"></button><button type="button" class="icon-button" id="view-back" hidden></button><button type="button" class="icon-button" id="open-home" data-open-home aria-label="Home" title="Home"></button><div class="topbar-heading"><div class="breadcrumb" id="breadcrumb">SPAZIO DI LAVORO</div><h1 id="page-title" tabindex="-1">Chat e squadra</h1></div></div><div class="topbar-actions">${appearance}<div class="topbar-workflows">${workflows}<button type="button" class="icon-button" id="chat-sharing" aria-haspopup="dialog" hidden></button><button type="button" class="icon-button" id="chat-options" aria-label="Opzioni conversazione" title="Opzioni conversazione" aria-haspopup="dialog" hidden></button><button class="button subtle mobile-team-button" id="show-team"><span>Squadra</span></button></div></div></header>
      <div id="preview-location" class="preview-location" hidden></div><div class="banner" id="banner" role="status" hidden><span></span><button class="icon-button" id="close-banner" aria-label="Chiudi avviso"></button></div>
      <div class="content" id="content"><section class="control-home" id="native-start" aria-labelledby="native-start-title" hidden></section><section class="control-room" id="control-view" aria-label="Control room"><section class="conversation" aria-label="Orchestratore e conversazione"><div id="wb-document-tabs" class="wb-document-tabs" role="tablist" aria-label="Chat e file aperti" hidden></div><section id="wb-file-editor" class="wb-file-editor" aria-label="Anteprima file" hidden></section>
      <div id="chat-branch-origin" hidden></div><div id="messages" class="messages" role="log" aria-label="Messaggi" aria-live="off"></div><p id="shared-chat-note" class="shared-chat-note" hidden></p><div class="composer-wrap"><aside class="inline-approvals" id="inline-approvals" aria-label="Decisioni in attesa" aria-live="polite" hidden></aside><div id="composer-next" class="composer-next" hidden></div><form id="composer" class="composer"><div id="attachments-preview" class="attachments-preview" hidden></div><div id="composer-commands" class="composer-commands" role="listbox" aria-label="Comandi della chat" hidden></div><label class="sr-only" for="message-input">Parla con il tuo orchestratore</label><textarea id="message-input" aria-autocomplete="list" aria-controls="composer-commands" rows="3" maxlength="${messageLimit}" placeholder="Scrivi un messaggio, oppure / per i comandi…" required></textarea><div class="composer-tools">
      <div class="composer-models"><button id="attach-file" class="icon-button" type="button" aria-label="Allega un documento" title="Allega un documento"></button><button id="web-search" class="icon-button" type="button" aria-label="Cerca sul web" aria-pressed="false"></button><button id="model-picker" class="model-button" type="button" aria-haspopup="dialog"><span id="model-label">Seleziona modello</span></button><button type="button" class="composer-context-meter" id="composer-context" aria-haspopup="dialog"><span id="context-meter-label">Contesto</span> <span id="context-meter-value">—</span></button></div>
      <div class="composer-options"><div class="composer-choice"><label for="mode-select">Modalità</label><select id="mode-select"><option value="auto">Auto</option><option value="chat">Chat diretta</option><option value="mission">Squadra</option></select></div><div class="composer-choice" id="approval-control" hidden><label id="approval-label" for="approval-mode">Approvazioni</label><select id="approval-mode" aria-describedby="approval-mode-hint"><option value="manual">Manuale</option><option value="automatic">Automatica</option><option value="custom" disabled hidden>Personalizzata</option></select><span id="approval-mode-hint" class="sr-only"></span></div><div class="composer-choice" id="effort-control" hidden><label for="reasoning-effort">Ragionamento</label><select id="reasoning-effort"></select></div></div>
      <div class="composer-submit"><button id="mission-settings" class="icon-button" type="button" aria-label="Autonomia e limiti" title="Autonomia e limiti"></button><button id="stop" class="send stop" type="button" aria-label="Interrompi attività" hidden></button><button id="send" class="send" type="submit" aria-label="Invia all'orchestratore"></button></div>
      </div></form><div class="composer-caption"><span id="composer-status" role="status"></span></div></div></section>
      <div id="team-backdrop" class="team-backdrop" aria-hidden="true"></div><aside id="agent-drawer" class="team-panel" aria-label="Squadra di agenti"><div id="wb-inspector-sash" class="wb-sash wb-inspector-sash" role="separator" aria-label="Larghezza pannello agenti" aria-orientation="vertical" tabindex="0"></div><header class="team-header"><div class="row spread"><h2 class="row" id="team-title">La tua squadra</h2><button class="icon-button close-team" id="close-team" aria-label="Chiudi squadra"></button></div></header>
      <details class="execution-context team-execution-tools" id="execution-context">
          <summary id="execution-context-label">Contesto di esecuzione</summary>
          <div class="execution-context-body">
            <div class="team-project-actions" role="group" aria-label="Dettagli del progetto">
              <button class="text-button" id="open-journey" type="button">Percorso</button>
              <button class="text-button" id="add-developer" type="button" hidden></button>
              <button class="text-button" id="open-cluster" type="button">Cluster</button>
            </div>
            <p class="host-context" id="host-context" hidden></p>
            <div id="execution-location" class="execution-location" aria-label="Server di esecuzione" hidden></div>
            <div id="project-trail" class="project-trail" aria-label="Progetto e release candidate" hidden></div>
            <section class="fleet-ribbon" id="fleet-ribbon" aria-label="Stato dell’infrastruttura"></section>
          </div>
        </details>
      <div id="activity-strip" class="activity-strip" hidden></div><div class="team-body" id="team-body"></div><div class="task-detail" id="task-detail" hidden></div><footer class="team-footer"><span id="team-footer-left">Nessuna attività in corso</span><span id="team-footer-right"></span></footer></aside></section><section id="page-view" class="page" hidden></section></div></main><footer id="wb-statusbar" class="wb-statusbar" aria-label="Stato del workspace"></footer></div><div class="toast-stack" id="toasts" role="status" aria-live="polite"></div><input id="file-input" type="file" accept=".md,.txt,.json,.csv,.ts,.tsx,.js,.py,.go,.rs,.yaml,.yml,.toml,.log,text/*,application/json" multiple hidden>`;
}
