"use strict";
(() => {
  // <define:__YED1Z_MANUAL_API__>
  var define_YED1Z_MANUAL_API_default = { "GET /api/conversations": { description: "Cerca nello storico personale e carica pagine di metadati oltre le prime 250 chat, con projectId, q, cursor, limit.", rc2: false }, "GET /api/projects/{projectId}/team-profile": { description: "Legge ruoli e budget della squadra, con revisione e proiezione dei progetti precedenti.", rc2: false }, "PUT /api/projects/{projectId}/team-profile": { description: "Salva ruoli, strumenti e limiti mediante expectedVersion; non pu\xF2 concedere strumenti oltre la classe di autorit\xE0.", rc2: false }, "GET /api/runs/{runId}/tasks": { description: "Consulta i task persistenti a pagine, separando numero logico e agenti attivi.", rc2: false }, "GET /api/runs/{runId}/tasks/{taskId}/messages": { description: "Consulta la discussione e le conferme di lettura del task.", rc2: false }, "POST /api/runs/{runId}/tasks/{taskId}/messages": { description: "Invia un messaggio attribuito all\u2019operatore con idempotencyKey, testo e prove della missione.", rc2: false }, "POST /api/runs/{runId}/tasks/{taskId}/delegate": { description: "Ammette un figlio nei limiti del padre, senza creare autorit\xE0 o credito aggiuntivi.", rc2: false }, "POST /api/runs/{runId}/tasks/{taskId}/cancel-branch": { description: "Annulla il ramo selezionato e conserva prove ed eventuali effetti incerti.", rc2: false }, "GET /api/runs/{runId}/grants": { description: "Legge accessi espliciti, capacit\xE0 effettive e revisione della condivisione.", rc2: false }, "PUT /api/runs/{runId}/grants": { description: "Il titolare concede o revoca view/steer/approve/release ai membri, usando expectedRevision.", rc2: false }, "POST /api/accounts/{accountId}/access-review": { description: "Prova mirata di un accesso HTTP ripristinato sullo stesso account, con nota e confronto dell\u2019incidente. Nessun cambio di policy o rotazione.", rc2: false }, "GET /, GET /index.html, GET /cockpit/classic": { description: "Caricano l\u2019HUD hardware storico con chassis, indicatori e telemetria. Le risorse grafiche storiche usano /static/. Le pagine supportano anche HEAD.", rc2: false }, "GET /control, GET /control/, GET /control/index.html": { description: "Aprono la Control Room di progetto. Il frammento del link a una missione pu\xF2 contenere project, conversation, run e view=journey.", rc2: false }, "GET /cockpit": { description: "Apre Fleet monitor. Il server serve JS, CSS e icona dalla lista di asset /assets/. Anche Control Room, Fleet e relativi asset supportano HEAD.", rc2: false }, "GET /health, GET /api/health": { description: "Stato HTTP del coordinator, ok, status, versione e prima etichetta motore osservata oppure null. Accesso pubblico.", rc2: false }, "GET /api/dashboard": { description: "Proiezione per il monitor con infrastruttura, misure, stato motori e contatori della facciata. Richiede un utente se il monitor pubblico \xE8 disabilitato.", rc2: false }, "GET /api/telemetry": { description: "Formato per i client storici. Include motore attivo, velocit\xE0, richieste in volo, misure a monte, aggregati giornalieri (ultimi 30 giorni) e fino a 15 sessioni API del richiedente. Per l\u2019ospite le sessioni personali sono vuote.", rc2: false }, "POST /api/login, POST /api/auth/verify": { description: "Corpo con token. Accetta anche key o l\u2019alias storico admin_key. Restituisce {ok,user} e cookie di sessione per 12 ore. Le chiavi errate ripetute attivano la limitazione per indirizzo.", rc2: false }, "POST /api/logout": { description: "Chiude la sessione corrente e fa scadere il cookie. La chiave personale continua a essere la credenziale usata per un successivo login.", rc2: false }, "GET /api/bootstrap": { description: "Stato iniziale autorizzato. Il client vi trova utente, progetti, conversazioni, run, prove, connessioni, disponibilit\xE0 delle rotte, target e telemetria ammessi.", rc2: false }, "GET /api/events": { description: "Stream SSE personale o pubblico. Ripresa con ?after=ID oppure Last-Event-ID. Fino a 500 eventi arretrati, segnale replayTruncated per rileggere il bootstrap, heartbeat ogni 15 s. Limite di 8 stream per utente e 128 complessivi per gli ospiti.", rc2: false }, "POST /api/me/deliveries/{runId}/read": { description: "Il proprietario segna come letto l\u2019avviso della revisione verificata, indicando il digest della consegna. Il bootstrap contiene gli avvisi personali ancora da aprire.", rc2: false }, "GET /api/me/appearance": { description: "Preferenze del titolare, oggetto vuoto alla prima visita.", rc2: false }, "PATCH /api/me/appearance": { description: "Accetta una o entrambe le propriet\xE0 theme (system, light, dark) e motion (on, off). Unisce i campi indicati e restituisce l\u2019oggetto aggiornato, anche per un lettore autenticato.", rc2: false }, "POST /api/projects": { description: "name, eventuali description, routes e routing. Crea un progetto del richiedente e restituisce 201. Se configurata e accessibile, assegna una rotta embedding iniziale. Limite di 100 progetti propri.", rc2: false }, "PATCH /api/projects/{id}": { description: "Titolare o admin. Aggiorna nome, descrizione, rotte per primary, coder, reviewer, researcher, embedding e strategia di routing. Per le rotte un valore vuoto cancella l\u2019associazione. Impostare targetId, workspace, workspaceIsolation, verifyRecipeIds o deploymentRecipeId richiede inoltre un operatore. Il workspace \xE8 relativo al target. Un run aperto impedisce il cambio di configurazione.", rc2: false }, "GET /api/projects/developer-candidates": { description: "Per chi pu\xF2 creare progetti, restituisce i developer selezionabili al momento della creazione. Ogni persona espone ID, nome e ruolo.", rc2: false }, "GET /api/projects/{id}/developers": { description: "Mostra titolare e membri del progetto. Titolare e admin ricevono anche la lista dei candidati.", rc2: false }, "PATCH /api/projects/{id}/developers": { description: "Titolare e admin aggiungono o rimuovono gli ID indicati da add o remove. Con addAll:true si aggiungono i developer registrati in quel momento. La risposta contiene la squadra aggiornata.", rc2: false }, "POST /api/conversations": { description: "projectId, opzionali title e routeId. Crea la conversazione personale nel progetto accessibile. Restituisce 201 con il suo ID.", rc2: false }, "GET /api/conversations/{id}": { description: "Restituisce la conversazione propria, inclusi messaggi, rotte attribuite e metriche disponibili.", rc2: false }, "PATCH /api/conversations/{id}": { description: "Rinomina con title (1\u2013200 caratteri). expectedTitle facoltativo rileva le modifiche da altre finestre. Restituisce la conversazione aggiornata oppure 409 in caso di conflitto.", rc2: false }, "DELETE /api/conversations/{id}": { description: "Elimina il thread personale. Restituisce {ok:true} oppure 409 per missioni aperte o effetti incerti. Restano disponibili rami gi\xE0 creati, missioni, prove e file del progetto. Rimuove anche bozza, checkpoint e copie private del prompt assemblato.", rc2: false }, "POST /api/conversations/{id}/branch": { description: "messageId ed eventuale title. Crea un ramo personale con i messaggi fino al turno indicato incluso e un riferimento al padre. Un turno ancora in streaming impedisce la copia.", rc2: false }, "POST /api/conversations/{id}/messages": { description: "text, eventualmente mode (auto, chat, mission), routeId, routing, fino a 12 attachmentIds, permissions (write, commands, deploy), maxIterations e maxParallel da 1 a 6, parentRunId e workspaceIsolation. Restituisce 202 con il run. Le domande di stato riconosciute possono ottenere una risposta del servizio senza inferenza. Le missioni e le CLI native richiedono un operatore fidato.", rc2: false }, "GET /api/runs/{id}/events": { description: "Registro durevole JSON, ordinato per ID, fino a 200 eventi. Passa ?after=ID e continua con nextCursor fino a null. Serve per ricostruire il grafo anche dopo lo scollegamento.", rc2: false }, "POST /api/runs/{id}/pause": { description: "Richiede la pausa del run, conservando task ed evidenze.", rc2: false }, "POST /api/runs/{id}/resume": { description: "Riprende un run ammesso dalla macchina a stati. Pu\xF2 richiedere prima la riconciliazione di un effetto incerto.", rc2: false }, "POST /api/runs/{id}/cancel": { description: "Richiede la cancellazione e conserva il registro di ci\xF2 che \xE8 gi\xE0 avvenuto.", rc2: false }, "POST /api/runs/{id}/steer": { description: "text e fino a 12 attachmentIds personali nello stesso progetto. Registra istruzioni per la squadra e richiede una pausa per riallineare il lavoro.", rc2: false }, "POST /api/runs/{id}/reconcile": { description: "operationId, outcome (applied, not_applied, rolled_back) e note con prova osservata. Registra come trattare l\u2019effetto incerto. Per le operazioni Git si ripete l\u2019azione sullo stesso candidato e si riconcilia il riferimento effettivo.", rc2: false }, "POST /api/runs/{id}/promote": { description: "Richiede verificationDigest, SHA-256 della verifica. Crea il ramo al commit candidato nel worktree verificato e registra il riferimento.", rc2: false }, "POST /api/runs/{id}/cleanup": { description: "Pulisce un worktree ammesso dopo avere controllato stato e modifiche residue.", rc2: false }, "POST /api/runs/{id}/release": { description: "Avvia il rilascio verificato e restituisce 202. Accetta verificationDigest facoltativo. Controlla lo stato, il target, la ricetta e la revisione prima di seguire verifica, approvazione, deploy e health check.", rc2: false }, "POST /api/tasks/{id}/route": { description: "routeId. Assegna una rotta autorizzata al task nello stato previsto. Il registro permette di distinguere scelta iniziale e tentativi successivi.", rc2: false }, "POST /api/tasks/{id}/pause": { description: "Corpo {}. Mette in pausa un ricercatore o coder in missione attiva. Le dipendenze determinano quali altri task possono proseguire.", rc2: false }, "POST /api/tasks/{id}/resume": { description: "Corpo {}. Riprende l\u2019agente precedentemente sospeso.", rc2: false }, "POST /api/tasks/{id}/steer": { description: "text. Aggiunge istruzioni al singolo agente controllabile.", rc2: false }, "POST /api/tasks/{id}/cancel": { description: "Corpo {}. Annulla il ramo dell\u2019agente controllabile.", rc2: false }, "POST /api/approvals/{id}": { description: "approved: true oppure false. Registra la decisione del proprietario sulla richiesta pendente correlata all\u2019operazione.", rc2: false }, "GET /api/connections/options": { description: "Preset e connessioni visibili per il wizard. I membri trovano i provider HTTP utilizzabili. I preset di creazione sono per operatori. Il lettore non configura account.", rc2: false }, "POST /api/connections/detect": { description: "Corpo {}, operatore. Sonda indirizzi previsti sul coordinator e provider configurati, restituisce candidati e stato.", rc2: false }, "POST /api/connections": { description: "Crea, riutilizza o aggiorna una connessione. Campi principali preset, providerId, accountId, label, accountLabel, baseUrl, secret, shared, quotaDomain, requestId, nodeIds, resourceGroupIds, modelIds. Il risultato riporta account, catalogo, avvisi e prossimo passo. Preset Codex, Antigravity, OpenAI, Gemini, Ollama, LM Studio, GemRouter e personalizzato. Il membro collega credenziali proprie su provider HTTP gi\xE0 autorizzati. L\u2019operatore proprietario pu\xF2 associare un dominio di quota e cambiare risorse.", rc2: false }, "POST /api/providers": { description: "Operatore. label, kind, eventuali baseUrl, nodeIds, resourceGroupIds, tag. Crea il provider (201). Tipi di trasporto e configurazione nel riferimento CLI.", rc2: false }, "POST /api/accounts": { description: "providerId, label, eventuali secret e shared. Crea l\u2019account (201). La condivisione e le identit\xE0 native sono soggette ai controlli dell\u2019operatore.", rc2: false }, "GET /api/accounts/{id}/delegates": { description: "Operatore titolare. Restituisce eligible, userIds, shared. I candidati dipendono dal team e dal tipo di provider.", rc2: false }, "PUT /api/accounts/{id}/delegates": { description: "Operatore titolare. Sostituisce la lista con userIds (fino a 128) e shared booleano. Per CLI native occorrono operatori nominativi e shared: false. La revoca aggiorna le viste interessate.", rc2: false }, "POST /api/accounts/{id}/discover": { description: "Titolare. Rilegge modelli e osservazioni di quota con le credenziali dell\u2019account, fino a 45 s. Restituisce rotte, stato e avvisi, compreso standby se rilevato.", rc2: false }, "GET /api/accounts/{id}/login": { description: "Restituisce lo stato del login nativo del profilo personale.", rc2: false }, "POST /api/accounts/{id}/login": { description: "Operatore titolare. Avvia il login ufficiale del profilo e restituisce 202. Segui URL e operazione, quindi osserva lo stato o gli eventi account.login.", rc2: false }, "POST /api/accounts/{id}/login/respond": { description: "Per un login che attende input, invia operationId e code al processo dell\u2019operazione corrente (202). \xC8 il percorso utilizzato per completare il consenso Google richiesto da Antigravity.", rc2: false }, "DELETE /api/accounts/{id}/login": { description: "Annulla il tentativo di login in corso del profilo e restituisce lo stato.", rc2: false }, "POST /api/models": { description: "Operatore titolare. providerId, accountId, model, eventuali label, contextWindow, capabilities. Crea una rotta manuale (201). Un duplicato per lo stesso account restituisce 409.", rc2: false }, "PATCH /api/models/{id}/account-routing": { description: "Il titolare modifica priorit\xE0 (0\u2013100), riserva percentuale (0\u201399) e stima manuale con scadenza della singola rotta modello/account. Richiede expectedRevision, priority, reservePercent ed estimate (oggetto o null). La quota del provider conserva origine e data; un conflitto fra editor restituisce 409.", rc2: false }, "PATCH /api/models/{id}": { description: "Operatore titolare. Modifica etichetta, finestra di contesto, capacit\xE0 (chat, tools, vision, embedding), gruppi di risorse e stato enabled. Una dichiarazione esplicita delle capacit\xE0 viene conservata.", rc2: false }, "DELETE /api/models/{id}": { description: "Archivia la rotta e la disabilita. Le evidenze storiche mantengono l\u2019ID. PATCH con enabled: true la riattiva.", rc2: false }, "POST /api/artifacts": { description: "projectId, name, content testuale. Salva il documento personale nel progetto con digest, restituisce i metadati (201) e pu\xF2 accodare l\u2019indicizzazione locale.", rc2: false }, "GET /api/artifacts/{id}": { description: "Restituisce metadati e contenuto dell\u2019allegato autorizzato.", rc2: false }, "GET /api/artifacts/{id}/download": { description: "Scarica lo stesso contenuto come testo UTF-8 con nome file normalizzato.", rc2: false }, "DELETE /api/artifacts/{id}": { description: "Elimina l\u2019allegato proprio. La presenza di run personali aperti impedisce la rimozione.", rc2: false }, "POST /api/memories": { description: "projectId, title, content, kind (method, decision, brief, document), eventuali scope (private, project) e fino a 32 sourceIds personali nel progetto. Crea una candidata a revisione 1.", rc2: false }, "PATCH /api/memories/{id}": { description: "Aggiorna testo, titolo, scope o stato della propria memoria, crea la revisione e aggiorna l\u2019indice. Per pubblicare nel progetto occorre l\u2019autorit\xE0 del responsabile. Una memoria approvata e visibile pu\xF2 entrare nel contesto.", rc2: false }, "DELETE /api/memories/{id}": { description: "Dimentica la memoria propria, elimina le sue revisioni e l\u2019indice relativo. Una citazione salvata nei rapporti resta un riferimento storico sottoposto ai permessi correnti.", rc2: false }, "POST /api/memories/search": { description: "projectId, query. Contratto storico per cercare memorie visibili, una riga per memoria con punteggio, metodo e citazione. Per i lettori usare la ricerca di progetto qui sotto.", rc2: false }, "POST /api/projects/{id}/knowledge/search": { description: "query, eventuali limit (1\u201324, default 8) e maxChars (128\u201312000, default 6400). Restituisce passaggi, citazioni e rapporto di ricerca. Per i lettori la modalit\xE0 \xE8 lessicale. Gli altri clienti possono usare il lettore ibrido quando dispone di vettori compatibili.", rc2: false }, "GET /api/projects/{id}/knowledge/sources/{sourceId}": { description: "Riapre la versione consultabile della fonte. Con ?revision=N&hash=SHA256 verifica la citazione. Accesso revocato o fonte assente d\xE0 404, versione superata 409.", rc2: false }, "POST /api/projects/{id}/reindex": { description: "Aggiorna i vettori autorizzati usando la rotta embedding del progetto. Restituisce contatori di indicizzazione e riuso. ?force=1 ricostruisce anche i vettori correnti. Un progetto privo di rotta restituisce 409.", rc2: false }, "GET /api/usage": { description: "Per l\u2019utente corrente, aggrega richieste alla facciata (gateway), turni di conversazione (conversationTurns), chiamate nelle missioni (missionCalls) e storico importato (legacy). Ogni giro di un task pu\xF2 produrre una chiamata. Gli aggregati hanno perimetri diversi. Un valore nullo indica assenza di misura.", rc2: false }, "POST /api/targets/:id/inspect-ssh": { description: "Verifica in sola lettura il runner SSH del target registrato. Operatore o amministratore, corpo {}. Risposta con data, durata e causa classificata dell\u2019eventuale errore.", rc2: false }, "POST /api/telemetry/refresh": { description: "Utente abilitato alle modifiche. Esegue il refresh dei sensori configurati e restituisce {telemetry}.", rc2: false }, "POST /api/switch": { description: 'Operatore. Indica providerId oppure target e model, per esempio {"target":"strix","model":"qwen"}. aireward \xE8 un alias di cuda. action:"stop" o model:"stop" richiede una ricetta di arresto configurata. L\u2019operazione acquisisce le risorse della rotta e restituisce ok, providerId, model, stopped.', rc2: false }, "GET /api/users": { description: "Admin. Elenca gli utenti locali con ID e ruolo.", rc2: false }, "POST /api/users": { description: "Admin. Invia name e role. Crea l\u2019utente, genera la sua chiave e la restituisce nella risposta 201.", rc2: false }, "GET /v1/models": { description: "Elenca le rotte abilitate per il titolare e gli ID modello storici univoci. La voce storica riporta anche route_id. Ogni elemento include id della rotta, name, underlying_model, owned_by, aliases, eventuale context_length ed endpoints. Per generare scegliere una rotta con capacit\xE0 chat e, se richiesti, strumenti.", rc2: false }, "POST /v1/chat/completions": { description: "model, messages, eventuali tools di tipo function, stream, max_completion_tokens (alias max_tokens) e opzioni yed1z routing. Restituisce un oggetto completion o chunk SSE. I messaggi accettano i ruoli system, user, assistant e tool, inclusi risultati correlati con tool_call_id.", rc2: false }, "POST /v1/responses": { description: "model, input stringa o lista di messaggi testuali, eventuali instructions, max_output_tokens, function tool e namespace. Supporta function_call, function_call_output, risposta singola e streaming SSE. Per proseguire si ritrasmettono gli elementi necessari in input. Usare store:false e omettere previous_response_id.", rc2: false }, "GET /api/projects/:id/git": { description: "Stato locale osservato, origini abilitate, profili personali, selezione, ricevute recenti dell\u2019utente.", rc2: false }, "POST /api/git-profiles": { description: "Crea un profilo con label, origin, username e token facoltativo.", rc2: false }, "PATCH /api/git-profiles/:id": { description: "Aggiorna il proprio profilo. Omettere token conserva la credenziale. Una stringa vuota la rimuove.", rc2: false }, "DELETE /api/git-profiles/:id": { description: "Rimuove profilo, credenziale e selezioni associate. Prima occorre riconciliare eventuali operazioni incerte.", rc2: false }, "POST /api/projects/:id/git/profile": { description: "Imposta la selezione personale con profileId. Una stringa vuota la azzera.", rc2: false }, "POST /api/projects/:id/git/sync": { description: "action accetta inspect, clone, fetch, pull, push, reconcile. Ogni richiesta identifica il profileId scelto. Clone richiede repository e branch. Pull e push includono anche expectedHead. Push richiede expectedRemoteHead e confirm:true. La riconciliazione usa operationId, executorStopped:true e note.", rc2: false }, "GET /api/workbench/servers": { description: "Registro visibile con grant, stato configurato/osservato e diagnostica.", rc2: false }, "POST /api/workbench/servers": { description: "Crea metadata di un server personale; non concede autorit\xE0 SSH dal browser.", rc2: false }, "PATCH /api/workbench/servers/:id": { description: "Modifica nome, root, deleghe e stato con expectedVersion. Target e propriet\xE0 richiedono autorit\xE0 specifica.", rc2: false }, "DELETE /api/workbench/servers/:id": { description: "Archivia il server con expectedVersion; non elimina file o journal.", rc2: false }, "GET /api/workbench/server-members": { description: "Utenti selezionabili per deleghe; visibile agli operatori.", rc2: false }, "POST /api/workbench/ssh/import/preview": { description: "Analizza text del config SSH in metadati; non esegue Include, Match o ProxyCommand.", rc2: false }, "POST /api/workbench/servers/import": { description: "Importa gli aliases selezionati da text senza duplicare quelli esistenti.", rc2: false }, "GET /api/workbench/ssh/aliases": { description: "Anteprima degli alias nel config del coordinator, riservata agli amministratori.", rc2: false }, "POST /api/workbench/servers/import-coordinator": { description: "Importa gli aliases scelti dal config fidato del coordinator.", rc2: false }, "POST /api/workbench/servers/:id/provision/preview": { description: "Osserva nodo e topologia, rootPath facoltativa; restituisce anteprima privata a scadenza.", rc2: false }, "POST /api/workbench/servers/:id/provision": { description: "Conferma previewId, installa byte identificati e attesta prima di attivare il target.", rc2: false }, "GET /api/workbench/servers/:id/tree": { description: "Directory paginata sotto la root autorizzata; parametri path e cursor.", rc2: false }, "GET /api/workbench/servers/:id/file": { description: "Anteprima limitata del file indicato da path, con digest.", rc2: false }, "POST /api/workbench/servers/:id/verify": { description: "Attesta macchina, cartella, journal e generazione; path facoltativo.", rc2: false }, "GET /api/projects/:id/files": { description: "Albero paginato della cartella del progetto, path relativo e cursor facoltativi.", rc2: false }, "GET /api/projects/:id/file": { description: "File del progetto indicato da path relativo; applica ACL e protezioni filesystem.", rc2: false }, "POST /api/projects/:id/workspace/preview": { description: "Verifica serverId e path; proposta editor facoltativa confrontata con il nodo.", rc2: false }, "POST /api/projects/:id/workspace/bind": { description: "Consuma previewId, ricontrolla autorit\xE0/cartella e salva binding con impostazioni di verifica opzionali.", rc2: false }, "GET /api/runs?projectId=&conversationId=&limit=&cursor=": { description: "Pagina con items, total, hasMore, nextCursor; massimo 200.", rc2: true }, "GET /api/runs/:id": { description: "Dettaglio del proprio run con accesso corrente al progetto.", rc2: true }, "GET /api/evidence?projectId=&runId=&limit=&cursor=": { description: "Pagina autorizzata, massimo 1.000.", rc2: true }, "GET /api/evidence/:id": { description: "Evidenza autorizzata per ID.", rc2: true }, "GET /api/runs/:id/dossier": { description: "Run, manifest di contesto, prima pagina evidenze con cursore, artefatti e ricevuta di verifica.", rc2: true }, "GET /api/runs/:id/context": { description: "Metadati e digest dei prompt per tentativo/cambio rotta.", rc2: true }, "GET /api/runs/:id/context?includeMessages=true": { description: "Copia esatta privata quando tutte le fonti restano accessibili; altrimenti indicazione di indisponibilit\xE0.", rc2: true }, "GET /api/conversations/:id/checkpoint?revision=": { description: "Checkpoint corrente o revisione storica privata.", rc2: true }, "PUT /api/conversations/:id/checkpoint": { description: "objective, constraints, decisions, superseded, openWork, messageIds, sourceRefs, expectedRevision obbligatoria.", rc2: true }, "GET /api/me/position": { description: "Ultima posizione autorizzata oppure null.", rc2: true }, "PATCH /api/me/position": { description: "projectId, conversationId?, runId?, taskId?, view. Non modifica la navigazione di altri client attivi.", rc2: true }, "GET /api/projects/:id/drafts/:conversation_or_new": { description: "Bozza privata con revision.", rc2: true }, "PUT /api/projects/:id/drafts/:conversation_or_new": { description: "text, attachmentIds, routeId, expectedRevision; 409 DRAFT_CONFLICT conserva la versione concorrente.", rc2: true }, "POST /api/models/:id/verify": { description: "tools?:boolean; breve generazione esplicita, rispetta scheduler/quote. Niente esecuzione di tool con effetti. Le CLI native usano una conversazione nel workspace autorizzato.", rc2: true }, "PATCH /api/models/:id": { description: "Aggiunto routingEstimate oppure null per rimuovere la stima. Operatore autorizzato.", rc2: true }, "GET /api/lifecycle": { description: "Operatore: ricevute centrali delle commutazioni, incluse quelle incerte.", rc2: true }, "POST /api/lifecycle/:id/reconcile": { description: "Operatore: outcome=completed/not_applied/rolled_back, note, executorStopped:true. Verifica ricevuta remota prima dello sblocco centrale.", rc2: true }, "GET /": { description: "Elenco delle conversazioni del progetto dalle pi\xF9 recenti per data di creazione, con conteggio delle esecuzioni e ultima esecuzione.", rc2: true }, "GET /:threadId": { description: "Scheda della conversazione e pagina delle sue esecuzioni. I dettagli privati delle singole run restano sugli endpoint personali.", rc2: true }, "PUT /:threadId/share": { description: 'L\u2019autore pubblica o aggiorna {"title":"Verifica terreno","handoff":"Riprodurre la regressione nel chunk nord"}. I limiti sono 200 e 12.000 caratteri. Due stringhe vuote ritirano la pubblicazione.', rc2: true }, "GET /:threadId/notes": { description: "Pagina delle note condivise, dalle pi\xF9 recenti, con identit\xE0 dell\u2019autore e data.", rc2: true }, "POST /:threadId/notes": { description: 'Un developer pubblica {"text":"La fixture del chunk nord fallisce","clientId":"invio-123"}. Il testo ammette 8.000 caratteri. Con lo stesso clientId e testo, un retry restituisce la stessa nota. Il riuso con testo differente restituisce 409, il retry dopo il ritiro restituisce 410.', rc2: true }, "DELETE /:threadId/notes/:noteId": { description: "Ritira una nota. Possono ritirarla l\u2019autore, il proprietario del progetto o un amministratore abilitato.", rc2: true }, "POST /:threadId/continue": { description: `Con il corpo {} apre o ritrova il ramo personale del developer e restituisce {"conversation": \u2026}. L'operatore sceglie quando inviare il prossimo prompt.`, rc2: true } };

  // web/transport-limits.ts
  function isConversationTransfer(method, path) {
    if (typeof path !== "string") return false;
    return (method === "PUT" || method === "GET") && /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/.test(path) || method === "POST" && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(path);
  }
  function gatewayTimeoutMs(method, path) {
    return isConversationTransfer(method, path) ? 3e5 : 12e4;
  }

  // web/en.json
  var en_default = {
    "Modello automatico": "Automatic model",
    "Sceglie un modello autorizzato in base alla richiesta.": "Choose an authorized model for this request.",
    "Conversazioni \xB7 base {0}": "Conversations \xB7 default {0}",
    "Modello di base \xB7 {0}": "Default model \xB7 {0}",
    "Pianificazione missioni \xB7 preferito {0}": "Preferred mission planner \xB7 {0}",
    "Annulla attesa e scegli modello": "Leave queue and choose model",
    "Scegli dove eseguire la missione e quali verifiche eseguire.": "Choose where the mission runs and which checks it runs.",
    "Il modello \xE8 ancora occupato": "The model is still busy",
    "Chiave Claude Console": "Claude Console API key",
    "Progetto ed editor": "Project and editor",
    "In coda": "Queued",
    Pianificazione: "Planning",
    "In esecuzione": "Running",
    Revisione: "Review",
    Verifica: "Verification",
    "Pronto al rilascio": "Ready for release",
    "Rilascio in corso": "Deploying",
    Completato: "Completed",
    Errore: "Error",
    "In pausa": "Paused",
    Annullato: "Cancelled",
    Interrotto: "Interrupted",
    Bloccato: "Blocked",
    "Al lavoro": "Working",
    "Dato non recente": "Stale",
    "Non rilevato": "Unknown",
    Disponibile: "Available",
    "In attesa quota": "Waiting for quota",
    Approvata: "Approved",
    "Da confermare": "Awaiting confirmation",
    Archiviata: "Archived",
    "Da approvare": "Awaiting approval",
    Negata: "Denied",
    Scaduta: "Expired",
    Orchestratore: "Orchestrator",
    Sviluppatore: "Developer",
    Ricercatore: "Researcher",
    Revisore: "Reviewer",
    Verificatore: "Tester",
    Amministratore: "Administrator",
    Operatore: "Operator",
    Membro: "Member",
    Osservatore: "Viewer",
    "Collega un modello": "Connect a model",
    "Impostazioni del progetto": "Project settings",
    "Apri squadra": "Open team",
    "Configura connessione": "Configure connection",
    "Il contesto sar\xE0 visibile dopo la prima chiamata a un agente.": "Context will appear after the first agent call.",
    "Preferenze attive qui. Il salvataggio sul tuo account non \xE8 riuscito.": "Preferences are active here. Saving them to your account failed.",
    Aspetto: "Appearance",
    "Come il sistema": "Use system setting",
    Chiaro: "Light",
    Scuro: "Dark",
    Attivi: "On",
    Disattivati: "Off",
    Salva: "Save",
    Tema: "Theme",
    "Effetti visivi": "Visual effects",
    "Il sistema richiede movimento ridotto e limita gli effetti.": "Your system requests reduced motion and limits visual effects.",
    "Inferenza di questa attivit\xE0": "Inference for this activity",
    "Modelli, account e destinazioni osservati.": "Observed models, accounts and targets.",
    "Provider remoto": "Remote provider",
    "{0} \xB7 Attesa {1}": "{0} \xB7 Wait {1}",
    "Risorsa occupata": "Resource busy",
    "Scegli modello per la conversazione": "Select the conversation model",
    Richiesta: "Request",
    "Se il modello \xE8 occupato": "When the model is busy",
    "Quota ignota": "Unknown quota",
    "Usa un\u2019alternativa autorizzata disponibile": "Use an available authorized alternative",
    "Attendi il modello selezionato": "Wait for the selected model",
    "Instradamento quando il modello \xE8 occupato": "Routing when the model is busy",
    Comportamento: "Behavior",
    Automatico: "Automatic",
    "Attesa massima (secondi)": "Maximum wait (seconds)",
    "Vuoto usa il limite della modalit\xE0. Zero prova la disponibilit\xE0 immediata.": "Leave blank to use the mode\u2019s limit. Zero checks for immediate availability.",
    "Solo i modelli che autorizzi qui. Il servizio non sposta il contesto su altri provider senza questa scelta.": "Only models you authorize here can receive context on another provider.",
    "Alternative autorizzate": "Authorized alternatives",
    "Routing della richiesta": "Request routing",
    "Le alternative autorizzate possono ricevere il contesto della richiesta.": "Authorized alternatives can receive the request context.",
    "Usa regole del progetto": "Use project rules",
    "Usa in questa sessione": "Use for this session",
    "MODALIT\xC0 DEMO \xB7 Dati di esempio dichiarati. Nessuna connessione ai nodi reali.": "DEMO MODE \xB7 Sample data. No live node connections.",
    "Il progetto del collegamento non \xE8 disponibile per questo account.": "This account cannot access the linked project.",
    "{0}/{1} slot occupati nel coordinator. Le attivit\xE0 in eccesso attendono la disponibilit\xE0 delle risorse.": "{0}/{1} coordinator slots occupied. Other tasks wait for resources.",
    "Modalit\xE0 ospite": "Guest mode",
    "Crea un progetto": "Create a project",
    "Ospite (Cluster)": "Guest (Cluster)",
    "Sola lettura \xB7 v{0}": "Read only \xB7 v{0}",
    "Configura gateway VS Code": "Configure VS Code gateway",
    Accedi: "Sign in",
    Esci: "Sign out",
    "Accedi alla control room": "Sign in to the control room",
    "infrastruttura cluster": "cluster infrastructure",
    "il tuo workspace": "your workspace",
    "{0} elementi in attesa": "{0} pending items",
    RICONNESSIONE: "RECONNECTING",
    "Apri infrastruttura: {0}": "Open infrastructure: {0}",
    "{0} \xB7 ultimo dato {1}": "{0} \xB7 last sample {1}",
    "missione attiva": "active mission",
    "missioni attive": "active missions",
    "{0} modelli \xB7 {1} approvazioni": "{0} models \xB7 {1} approvals",
    "{0}{1} \xB7 {2} messaggi": "{0}{1} \xB7 {2} messages",
    "Ramo \xB7 ": "Branch \xB7 ",
    "Nessuna conversazione trovata.": "No conversations found.",
    "Le conversazioni di questo progetto compariranno qui.": "Conversations in this project will appear here.",
    "Nuova conversazione": "New conversation",
    "Origine del ramo \xB7 {0}": "Branch origin \xB7 {0}",
    "Il tuo primo progetto": "Your first project",
    "Scrivi una domanda o descrivi il lavoro da fare.": "Ask a question or describe the work to do.",
    "Riunisci conversazioni, fonti e missioni in un progetto.": "Keep conversations, sources and missions together in one project.",
    "Costruiamo una funzionalit\xE0": "Build a feature",
    "Definisci il risultato e i criteri di verifica.": "Define the result and how to verify it.",
    "Voglio realizzare una nuova funzionalit\xE0 in questo progetto. Aiutami a definire il risultato, poi organizza sviluppo e verifica.": "I want to build a new feature in this project. Help me define the result, then organize development and verification.",
    "Analizziamo il progetto": "Analyze the project",
    "Comprendi il codice, trova ci\xF2 che manca.": "Understand the code and find what is missing.",
    "Analizza questo progetto: individua architettura, problemi e interventi prioritari. Presentami un piano verificabile.": "Analyze this project. Identify its architecture, problems and priorities, then give me a verifiable plan.",
    "Risolviamo un problema": "Solve a problem",
    "Diagnosi, correzione e test di regressione.": "Diagnose, fix and test for regressions.",
    "Aiutami a diagnosticare e risolvere questo problema. Prima cerca la causa, poi prepara una correzione con una verifica riproducibile.": "Help me diagnose and solve this problem. Find the cause first, then prepare a fix with a reproducible check.",
    "Prepariamo una consegna": "Prepare a delivery",
    "Revisione, evidenze e rilascio controllato.": "Review, evidence and controlled release.",
    "Controlla cosa manca per consegnare questo progetto. Verifica il lavoro ed evidenzia ci\xF2 che blocca il rilascio.": "Check what remains before delivering this project. Verify the work and identify any release blockers.",
    "Crea il primo progetto": "Create your first project",
    "Mostra {0} messaggi precedenti": "Show {0} earlier messages",
    Progetto: "Project",
    "Servizio yed1z": "yed1z service",
    "Nessuna inferenza": "No inference",
    "Modello precedente": "Previous model",
    "\u26A1 AZIONI & COMANDI ({0})": "\u26A1 ACTIONS & COMMANDS ({0})",
    "Preparazione della risposta\u2026": "Preparing the response\u2026",
    Allegato: "Attachment",
    Squadra: "Team",
    Attivit\u00E0: "Activity",
    "Risposta incompleta": "Incomplete response",
    "Risposta interrotta": "Response interrupted",
    "contesto {0} / {1}{2}": "context {0} / {1}{2}",
    " \xB7 stimato": " \xB7 estimated",
    Misure: "Measurements",
    "Fonte {0}": "Source {0}",
    "non disponibile": "unavailable",
    "Squadra \xB7 solo operatori": "Team \xB7 operators only",
    "Istruzione alla squadra": "Instruction for the team",
    "Auto distingue domande e lavoro operativo. Chat risponde direttamente; Squadra pianifica ed esegue.": "Auto distinguishes questions from tasks. Chat replies directly. Team plans and executes work.",
    "Scegli modello e account": "Select model and account",
    "Modello fisso": "Fixed model",
    "Routing \xB7 {0} alternative": "Routing \xB7 {0} alternatives",
    "Invia una nuova istruzione alla squadra": "Send a new instruction to the team",
    "Invia al servizio yed1z": "Send to the yed1z service",
    "Invia all\u2019orchestratore": "Send to the orchestrator",
    "Richiesta ricevuta, avvio\u2026": "Request received, starting\u2026",
    "Risposta immediata del servizio \xB7 nessuna inferenza.": "Immediate service response \xB7 no inference.",
    "Questa istruzione mette in pausa la missione per ripianificare.": "This instruction pauses the mission for replanning.",
    " \xB7 alternative autorizzate attive": " \xB7 authorized alternatives enabled",
    " \xB7 attesa limitata, annullabile": " \xB7 bounded, cancellable wait",
    "Quota in attesa. Puoi scegliere un altro account o autorizzare un\u2019alternativa.": "Waiting for quota. Select another account or authorize an alternative.",
    "Squadra \xB7 Esecuzione su {0}": "Team \xB7 Running on {0}",
    "Chat diretta \xB7 la missione continua in parallelo.": "Direct chat \xB7 the mission continues in parallel.",
    "Chat diretta \xB7 una risposta dal modello selezionato.": "Direct chat \xB7 a response from the selected model.",
    "Crea un progetto per iniziare.": "Create a project to get started.",
    "Crea progetto": "Create project",
    "Il testo supera il limite di {0} caratteri per {1}.": "The text exceeds the {0}-character limit for {1}.",
    "questa istruzione": "this instruction",
    "il modello selezionato": "the selected model",
    "Scegli il modello e l\u2019account per questo collegamento.": "Select the model and account for this link.",
    "Nessun modello utilizzabile per {0} in questo progetto. Controlla connessione, accesso e workspace.": "No usable model for {0} in this project. Check the connection, access and workspace.",
    "Apri Account e connessioni": "Open accounts and connections",
    "Collega un modello per la prima chat. Saluti, aiuto e stato sono gi\xE0 disponibili.": "Connect a model for your first chat. Greetings, help and status are already available.",
    "In questa conversazione c\u2019\xE8 gi\xE0 una missione aperta.": "This conversation already has an open mission.",
    "Collega modello": "Connect model",
    "Apri missione": "Open mission",
    "Scegli dove eseguire la missione.": "Select where to run the mission.",
    "Scegli almeno una verifica per avviare la missione.": "Select at least one check to start the mission.",
    "Configura workspace e verifiche": "Configure workspace and checks",
    "Una risposta \xE8 gi\xE0 in corso in questa conversazione.": "A response is already in progress in this conversation.",
    "Mostra attivit\xE0": "Show activity",
    "Questo modello CLI richiede un workspace locale autorizzato.": "This CLI model requires an authorized local workspace.",
    "Scegli modello": "Select model",
    "Dai una direzione alla squadra.": "Give your team a goal.",
    "Quando avvii una missione, qui vedi chi lavora, con quale modello, da cosa dipende ogni attivit\xE0 e cosa ha prodotto.": "When you start a mission, see who is working, which model is in use, what each task depends on and what it produced.",
    "Nessuna attivit\xE0 in corso": "No activity in progress",
    MISSIONE: "MISSION",
    CONVERSAZIONE: "CONVERSATION",
    "{0}/{1} attivit\xE0": "{0}/{1} tasks",
    "Iterazione {0}/{1}": "Iteration {0}/{1}",
    "Interrompi risposta": "Stop response",
    Pausa: "Pause",
    Guida: "Steer",
    Riprendi: "Resume",
    Annulla: "Cancel",
    "Esamina la consegna": "Review delivery",
    "Metti in pausa": "Pause",
    "AGENTI E DIPENDENZE": "AGENTS AND DEPENDENCIES",
    "max {0} in parallelo": "up to {0} in parallel",
    "Verifiche eseguibili": "Executable checks",
    "Ricetta di rilascio": "Release recipe",
    "Dopo: {0}": "After: {0}",
    "Risposta diretta. Nessuna squadra avviata.": "Direct response. No team started.",
    "Risposta diretta, senza pianificazione della squadra.": "Direct response without team planning.",
    "L\u2019orchestratore sta preparando il piano di lavoro.": "The orchestrator is preparing the work plan.",
    "{0}/{1} chiamate": "{0}/{1} calls",
    "{0} token output": "{0} output tokens",
    "Chiudi dettaglio agente": "Close agent details",
    Agente: "Agent",
    Motore: "Engine",
    Modello: "Model",
    "Verifica eseguibile": "Executable check",
    "Controller di rilascio": "Release controller",
    Inferenza: "Inference",
    Stato: "Status",
    "{0} \xB7 {1} \xB7 attesa osservata {2}": "{0} \xB7 {1} \xB7 observed wait {2}",
    "Alternativa selezionata": "Alternative selected",
    "Modello selezionato": "Selected model",
    "Cambia modello / account": "Change model / account",
    "Riprendi agente": "Resume agent",
    "Pausa agente": "Pause agent",
    Istruzione: "Instruction",
    "Annulla questa attivit\xE0 e ferma le attivit\xE0 dipendenti": "Cancel this task and stop dependent tasks",
    Risultato: "Result",
    Contesto: "Context",
    "Consultazione storica. Apri le evidenze registrate.": "Historical view. Open the recorded evidence.",
    "Il risultato sar\xE0 disponibile al termine dell\u2019attivit\xE0.": "The result will be available when the task finishes.",
    "Flusso ripreso dopo una disconnessione. Il risultato completo sar\xE0 disponibile al termine.": "Stream resumed after a disconnection. The full result will be available when the task finishes.",
    "Nessun evento ricevuto per questo agente. Il flusso conserva solo gli eventi autorizzati.": "No events received for this agent. The stream includes only authorized events.",
    "Il contesto viene compilato quando l\u2019agente parte.": "Context is compiled when the agent starts.",
    Tentativi: "Attempts",
    "Tentativo {0} \xB7 {1} \xB7 {2}": "Attempt {0} \xB7 {1} \xB7 {2}",
    "Modello non disponibile": "Model unavailable",
    EVIDENZE: "EVIDENCE",
    "{0} in attesa \xB7 scade {1}": "{0} pending \xB7 expires {1}",
    Rilascio: "Release",
    Azione: "Action",
    Approva: "Approve",
    Nega: "Deny",
    "Mappa delle dipendenze della squadra": "Team dependency map",
    "Chat e squadra": "Chat and team",
    "Percorso del progetto": "Project journey",
    "Dashboard cluster": "Cluster dashboard",
    "Conoscenza del progetto": "Project knowledge",
    "Account e connessioni": "Accounts and connections",
    "Consegne e rilasci": "Deliveries and releases",
    "Missioni, rami e risultati dello stesso progetto.": "Missions, branches and results for this project.",
    PERCORSO: "JOURNEY",
    "Torna alla chat": "Back to chat",
    "Cronologia del progetto": "Project history",
    "Cerca missione, file o agente": "Find a mission, file or agent",
    "Cerca nella cronologia del progetto": "Search project history",
    "Ramo da {0}": "Branch from {0}",
    "Nessun risultato.": "No results.",
    "Le conversazioni e le missioni del progetto appariranno qui.": "Project conversations and missions will appear here.",
    "Dettaglio del percorso": "Journey details",
    "Seleziona una missione o un\u2019attivit\xE0": "Select a mission or task",
    "Apri conversazione": "Open conversation",
    "Copia collegamento": "Copy link",
    "Crea ramo dalla richiesta": "Branch from request",
    "Leggi la richiesta e gli allegati": "Read request and attachments",
    "Richiesta alla base del percorso": "Request that started this journey",
    "Precedente \xB7 {0}": "Previous \xB7 {0}",
    "Dipendenze e rami": "Dependencies and branches",
    Adesso: "Now",
    "Torna adesso": "Return to present",
    "Nessuna attivit\xE0 documentata a questo punto.": "No tasks documented at this point.",
    "Non ci sono attivit\xE0 registrate.": "No tasks recorded.",
    "Verifiche ed evidenze": "Checks and evidence",
    "Segui percorso": "Follow journey",
    "Candidato Git isolato": "Isolated Git candidate",
    " \xB7 Candidato {0}": " \xB7 Candidate {0}",
    " \xB7 Pubblicato come {0}": " \xB7 Published as {0}",
    "Apri differenze verificate": "Open verified diff",
    "File modificati ({0})": "Changed files ({0})",
    "Verifica promozione Git": "Verify Git promotion",
    "Promuovi candidato": "Promote candidate",
    "Pubblica il candidato Git?": "Publish the Git candidate?",
    "Crea un ramo gestito a partire dal candidato verificato.": "Create a managed branch from the verified candidate.",
    "Verifica pulizia Git": "Verify Git cleanup",
    "Rimuovi checkout temporaneo": "Remove temporary checkout",
    "Rimuovi il checkout temporaneo?": "Remove the temporary checkout?",
    "Il coordinator verifica che il checkout sia pulito prima di rimuoverlo.": "The coordinator checks that the checkout is clean before removing it.",
    "Registro attivit\xE0": "Activity log",
    "Caricamento del registro\u2026": "Loading log\u2026",
    "Ricarica registro": "Reload log",
    "Transizioni registrate": "Recorded transitions",
    "Nessuna transizione registrata.": "No recorded transitions.",
    "Carica altri eventi": "Load more events",
    "Collegamento alla missione": "Mission link",
    "Per aprire il percorso serve un account autorizzato a leggere la missione.": "Opening this journey requires an account with read access to the mission.",
    Indirizzo: "Address",
    Copia: "Copy",
    "Collegamento copiato.": "Link copied.",
    "Effetti da verificare": "Effects to verify",
    "Effetti registrati": "Recorded effects",
    Avviamento: "Starting",
    "Attende approvazione": "Awaiting approval",
    "In corso": "In progress",
    Riuscito: "Succeeded",
    Fallito: "Failed",
    Negato: "Denied",
    "Esito da verificare": "Outcome to verify",
    "Esito riconciliato": "Outcome reconciled",
    "Apri evidenza": "Open evidence",
    "Apri candidato Git": "Open Git candidate",
    "Usa la verifica specifica nella scheda del candidato Git.": "Use the specific check in the Git candidate panel.",
    "Registra esito verificato": "Record verified outcome",
    "Riconcilia l\u2019effetto": "Reconcile effect",
    "Verifica l\u2019operazione \xAB{0}\xBB sul target e registra ci\xF2 che hai osservato.": "Check \u201C{0}\u201D on the target and record what you observed.",
    "Scegli un esito": "Select an outcome",
    "Registra esito": "Record outcome",
    "Esito verificato": "Verified outcome",
    "Evidenza osservata": "Observed evidence",
    "Indica ci\xF2 che hai controllato sul target.": "Describe what you checked on the target.",
    "Crea ramo della conversazione": "Branch the conversation",
    "Scegli il punto da cui esplorare un\u2019alternativa. Dal nuovo ramo puoi tornare al messaggio di origine.": "Choose where to explore an alternative. The new branch links back to the original message.",
    "Es. Una seconda implementazione": "e.g. A second implementation",
    Tu: "You",
    "Crea ramo": "Create branch",
    "Da quale messaggio?": "From which message?",
    "Titolo del nuovo ramo": "Title for the new branch",
    "Nodi, collegamenti, motori e risorse condivise.": "Nodes, links, engines and shared resources.",
    "INFRASTRUTTURA DISTRIBUITA": "DISTRIBUTED INFRASTRUCTURE",
    "Aggiorna telemetria": "Refresh telemetry",
    Consumi: "Usage",
    "Dashboard hardware": "Hardware dashboard",
    "Indirizzo gestito dal server": "Server-managed address",
    "AMD Strix Halo \xB7 inferenza distribuita": "AMD Strix Halo \xB7 distributed inference",
    "NVIDIA CUDA \xB7 nodo di accelerazione": "NVIDIA CUDA \xB7 accelerator node",
    "Provider esterno \xB7 metriche fornite dal servizio": "External provider \xB7 service-reported metrics",
    "Nodo di coordinamento / esecuzione": "Coordination / execution node",
    "Utilizzo GPU": "GPU utilization",
    "Temperatura GPU": "GPU temperature",
    "Potenza GPU": "GPU power",
    "Utilizzo CPU": "CPU utilization",
    "Utilizzo GPU: ultime {0} misure della sessione": "GPU utilization: last {0} session samples",
    "GPU \xB7 {0} misure di questa sessione \xB7 scala 0\u2013100%": "GPU \xB7 {0} session samples \xB7 0\u2013100% scale",
    "Il grafico GPU compare dopo due misure reali.": "The GPU chart appears after two measured samples.",
    "Memoria GPU": "GPU memory",
    "Capacit\xE0 non dichiarate": "No declared capabilities",
    "Sono mostrate le ultime misure disponibili, non uno stato live.": "Showing the latest available samples. Live data is unavailable.",
    "Fonte legacy: alcune misure non sono verificate.": "Legacy source: some measurements are unverified.",
    "Osservato: {0} \xB7 {1}": "Observed: {0} \xB7 {1}",
    "non verificato": "unverified",
    "Interfacce e traffico di rete": "Network interfaces and traffic",
    Interfaccia: "Interface",
    Indirizzi: "Addresses",
    "Errori RX/TX": "RX/TX errors",
    "Nessun campione di rete disponibile per questo nodo.": "No network sample available for this node.",
    "Tempo della richiesta di telemetria: {0}. Include servizio e trasporto.": "Telemetry request time: {0}, including service and transport.",
    "Nessun nodo configurato. L\u2019operatore registra i nodi e gli endpoint nel file di configurazione del servizio.": "No nodes configured. An operator registers nodes and endpoints in the service configuration.",
    "Risorse condivise e parallelismo": "Shared resources and parallelism",
    "Un modello distribuito riserva tutti i nodi dichiarati": "A distributed model reserves all declared nodes",
    "Nessun gruppo di risorse configurato.": "No resource groups configured.",
    "Collegamenti di rete": "Network links",
    Da: "From",
    Collegamento: "Connection",
    Fonte: "Source",
    Osservato: "Observed",
    "Configurato, da verificare": "Configured, awaiting verification",
    "Da verificare": "Needs verification",
    "Dove vengono eseguiti i modelli": "Where models run",
    "Fornitore / account": "Provider / account",
    Nodi: "Nodes",
    Risorse: "Resources",
    "Nessuna risorsa locale riservata": "No local resources reserved",
    "Non dichiarato": "Undeclared",
    "Le connessioni di rete mostrate descrivono la topologia configurata. Non vengono dedotte latenza, banda o raggiungibilit\xE0 da un semplice nome host. Una metrica assente resta sconosciuta.": "Links reflect the configured topology. Hostnames alone do not establish latency, bandwidth or reachability. Missing measurements remain unknown.",
    "Disponibilit\xE0 di inferenza": "Inference availability",
    "Modello / account": "Model / account",
    "Coordinator \xB7 attive / in coda": "Coordinator \xB7 active / queued",
    "Motore \xB7 attive / in coda": "Engine \xB7 active / queued",
    Motivo: "Reason",
    "Slot libero": "Free slot",
    Occupato: "Busy",
    "Quota in attesa": "Waiting for quota",
    Disabilitato: "Disabled",
    "Non disponibile": "Unavailable",
    Configurazione: "Configuration",
    "Le misure del motore possono includere richieste avviate dal coordinator: i conteggi non si sommano. \u2014 indica un dato non osservato.": "Engine measurements may include requests started by the coordinator. Counts overlap. A dash indicates an unobserved value.",
    "Documenti, conversazioni, metodi e decisioni con le relative fonti.": "Documents, conversations, methods and decisions with their sources.",
    "MEMORIA E CONTESTO": "MEMORY AND CONTEXT",
    "Aggiungi conoscenza": "Add knowledge",
    "Metodi e decisioni": "Methods and decisions",
    "Allegati e documenti": "Attachments and documents",
    "Cerca nel contesto": "Search context",
    "Scegli o crea un progetto per gestirne la conoscenza.": "Select or create a project to manage its knowledge.",
    "Aggiungi una procedura, una decisione o il brief del progetto. Le nuove voci vengono proposte come candidate: le rendi disponibili agli agenti quando le approvi.": "Add a procedure, decision or project brief. New entries start as candidates and become available to agents when you approve them.",
    "Testo e Markdown \xB7 massimo 1 MiB per documento": "Text and Markdown \xB7 up to 1 MiB per document",
    "Carica documenti": "Upload documents",
    Documento: "Document",
    Evidenza: "Evidence",
    Consegna: "Delivery",
    "Apri documento": "Open document",
    "Per creare e scaricare file, seleziona Auto o Squadra.": "To create and download files, select Auto or Team.",
    "Per creare file nel workspace serve un operatore del progetto.": "A project operator can create files in the workspace.",
    "La squadra chieder\xE0 conferma prima di scrivere nel workspace.": "The team will ask for approval before writing to the workspace.",
    "Risposta ricevuta": "Reply received",
    "Apri attivit\xE0": "Open activity",
    "File non pi\xF9 disponibile": "File no longer available",
    "Scarica {0}": "Download {0}",
    "File consegnati": "Delivered files",
    "Scarica tutto (.zip)": "Download all (.zip)",
    "Elenco delle consegne non disponibile.": "Delivery list unavailable.",
    "Consegna operatore": "Operator delivery",
    "Nello ZIP: {0}": "In ZIP: {0}",
    "Mostra elenco ({0})": "Show files ({0})",
    "File non pi\xF9 disponibili: {0}": "Files no longer available: {0}",
    "Download non disponibile in questo client.": "Downloads are unavailable in this client.",
    "Percorso di download non valido.": "Invalid download path.",
    "Download non riuscito.": "Download failed.",
    "Scarica documento": "Download document",
    "Scarica JSON per Copilot Chat": "Download JSON for Copilot Chat",
    "Aggiungi il gruppo yed1z ai modelli di VS Code e configura la tua chiave yed1z.": "Add the yed1z group to your VS Code models and set your yed1z key.",
    "Dimentica questo allegato?": "Forget this attachment?",
    "Il file \u201C{0}\u201D verr\xE0 eliminato con il suo indice. Un utilizzo attivo ne impedisce la rimozione.": "\u201C{0}\u201D and its index will be deleted. The file cannot be removed while in use.",
    "Elimina documento": "Delete document",
    "Nessun documento. Carica un Markdown, un brief o un file di testo.": "No documents. Upload Markdown, a brief or a text file.",
    "Cerca una procedura, un file o una decisione\u2026": "Find a procedure, file or decision\u2026",
    "Cerca nella conoscenza del progetto": "Search project knowledge",
    Cerca: "Search",
    "Aggiorna indice vettoriale": "Update vector index",
    "{0} voci indicizzate \xB7 {1} saltate.": "{0} entries indexed \xB7 {1} skipped.",
    "Ricerca lessicale. Puoi scegliere un modello di embedding nelle impostazioni del progetto.": "Lexical search. Select an embedding model in project settings to enable vector search.",
    "{0} risultati \xB7 {1} fonti esaminate \xB7 {2}/{3} caratteri": "{0} results \xB7 {1} sources examined \xB7 {2}/{3} characters",
    "Il limite della ricerca ha escluso altre fonti o passaggi.": "The search limit excluded additional sources or passages.",
    Memoria: "Memory",
    "{0} \xB7 {1} \xB7 {2}{3} \xB7 caratteri {4}\u2013{5}": "{0} \xB7 {1} \xB7 {2}{3} \xB7 characters {4}\u2013{5}",
    "revisione {0} \xB7 ": "revision {0} \xB7 ",
    "Termini corrispondenti \xB7 {0}": "Matching terms \xB7 {0}",
    "Apri fonte citata": "Open cited source",
    "Nessuna fonte pertinente trovata.": "No relevant source found.",
    "embedding da configurare": "embedding needs configuration",
    "indice vettoriale assente": "no vector index",
    "modello di embedding non disponibile": "embedding model unavailable",
    "indice vettoriale incompatibile": "incompatible vector index",
    "indice vettoriale usato": "vector index used",
    "Ricerca {0} \xB7 {1} passaggi{2}": "{0} search \xB7 {1} passages{2}",
    "lessicale e vettoriale": "lexical and vector",
    "Fonte citata": "Cited source",
    "Fonte citata \xB7 revisione {0}": "Cited source \xB7 revision {0}",
    "Revisione {0} \xB7 {1} \xB7 {2}{3}": "Revision {0} \xB7 {1} \xB7 {2}{3}",
    "Metodo di lavoro": "Working method",
    Decisione: "Decision",
    Indicizzata: "Indexed",
    "Indice lessicale": "Lexical index",
    " \xB7 Fonti: {0}": " \xB7 Sources: {0}",
    " \xB7 Fonte: inserimento esplicito": " \xB7 Source: explicit entry",
    "Approva per il contesto": "Approve for context",
    "Ritira dal contesto": "Withdraw from context",
    Modifica: "Edit",
    Dimentica: "Forget",
    "Dimentica questa memoria?": "Forget this memory?",
    "Testo, revisioni e vettori di questa voce verranno rimossi. La cronologia della conversazione resta separata.": "This entry\u2019s text, revisions and vectors will be removed. Conversation history is stored separately.",
    "Condivisa nel progetto": "Shared with project",
    Privata: "Private",
    "Collega un provider, verifica un account e consulta quote e disponibilit\xE0.": "Connect a provider, verify an account and inspect quotas and availability.",
    CONNESSIONI: "CONNECTIONS",
    "Collega un account": "Connect an account",
    "Cerca provider, account o modello\u2026": "Search providers, accounts or models\u2026",
    "Cerca nelle connessioni": "Search connections",
    Configurato: "Configured",
    "CLI ufficiale sul server \xB7 configurazione dell\u2019operatore": "Official CLI on server \xB7 operator configuration",
    "Dominio quota \xB7 {0}": "Quota domain \xB7 {0}",
    "Profilo CLI dedicato sui processi del coordinator.": "Dedicated CLI profile on coordinator processes.",
    "Profilo CLI del servizio.": "Service CLI profile.",
    "Configura capacit\xE0 del modello": "Configure model capabilities",
    "Verifica account": "Verify account",
    "Accedi a {0}": "Sign in to {0}",
    Accesso: "Access",
    "Nessun account collegato.": "No connected accounts.",
    "Aggiungi account": "Add account",
    "Nessuna connessione corrisponde alla ricerca.": "No connections match this search.",
    "Collega il primo provider.": "Connect your first provider.",
    "Le quote sono quelle osservate dal provider, con la data dell\u2019ultimo aggiornamento. Una quota sconosciuta non significa illimitata. Il cambio account conserva la conversazione e non ripete automaticamente azioni gi\xE0 eseguite.": "Quotas come from the provider, with the last observation time. An unknown quota has no confirmed limit. Switching accounts preserves the conversation and does not replay previous actions.",
    "Utenti della control room": "Control Room users",
    "Gestisci utenti": "Manage users",
    "Identit\xE0, accessi e ruoli sono verificati sul server. Le conversazioni personali restano separate.": "The server verifies identity, access and roles. Personal conversations are stored separately.",
    "Accesso a {0}": "Access to {0}",
    "Scegli quali identit\xE0 possono usare la connessione. La gestione delle credenziali rimane al proprietario.": "Select who can use this connection. Its owner manages the credentials.",
    "Caricamento degli accessi\u2026": "Loading access\u2026",
    "Accesso per tutti gli utenti abilitati del coordinator": "Access for all enabled coordinator users",
    "Cerca nome o ruolo": "Search name or role",
    "Cerca un utente da autorizzare": "Find a user to authorize",
    "Persone autorizzate esplicitamente": "Explicitly authorized people",
    "Non ci sono altri utenti autorizzabili.": "No other users to authorize.",
    "Salva accesso": "Save access",
    "Riepilogo del gateway, delle conversazioni e degli archivi importati.": "Gateway, conversation and imported archive usage.",
    "Caricamento consumi\u2026": "Loading usage\u2026",
    Conversazioni: "Conversations",
    "Chiamate degli agenti nelle missioni": "Agent calls in missions",
    Richieste: "Requests",
    "Input misurati": "Measured inputs",
    "Input token": "Input tokens",
    "Output token": "Output tokens",
    "I token si riferiscono alle richieste misurate. \u2014 indica un dato assente.": "Tokens cover measured requests. A dash indicates a missing value.",
    "Storico importato \xB7 {0}": "Imported history \xB7 {0}",
    "Misura nell\u2019archivio": "Archived metric",
    Valore: "Value",
    "{0} giorni registrati": "{0} days recorded",
    "Quota: non comunicata dal provider": "Quota: not reported by provider",
    "{0} disponibile": "{0} available",
    "{0} richieste residue": "{0} requests remaining",
    "{0} token residui": "{0} tokens remaining",
    "Nuovo tentativo {0}": "Next attempt {0}",
    "Osservata {0}{1}": "Observed {0}{1}",
    " \xB7 dato non recente": " \xB7 stale",
    "Una consegna dimostrabile.": "Verifiable deliveries",
    "Risultati, verifiche e rilascio sono passi distinti. Ogni missione conserva le evidenze che permettono di decidere cosa portare in produzione.": "Review each mission\u2019s results and checks to decide what to release to production.",
    "CONSEGNE E PRODUZIONE": "DELIVERIES AND PRODUCTION",
    "Leggi risultato": "Read result",
    "Nessuna evidenza registrata. La consegna non \xE8 ancora verificata.": "No evidence recorded. Delivery has yet to be verified.",
    "Esamina e rilascia": "Review and release",
    "Rilascio registrato {0}": "Release recorded {0}",
    "Verifica superata": "Check passed",
    "Verifica di produzione non superata": "Production check failed",
    "Le missioni del progetto compariranno qui con i risultati e le verifiche.": "Project missions will appear here with their results and checks.",
    "Ricetta di rilascio configurata: {0}. Il rilascio richiede verifiche riuscite e un\u2019autorizzazione esplicita.": "Configured release recipe: {0}. Release requires successful checks and explicit authorization.",
    "Nessuna ricetta di rilascio configurata per questo progetto. Puoi preparare e verificare il lavoro; l\u2019operatore deve definire un percorso di deploy e controllo dell\u2019esito.": "No release recipe is configured for this project. You can prepare and verify the work. An operator must define deployment and health checks.",
    "Nessun dato disponibile.": "No data available.",
    Chiudi: "Close",
    "La tua control room.": "Your control room.",
    "Tutto il lavoro, connesso.": "All your work, connected.",
    "Accedi al tuo spazio per ritrovare progetti, conversazioni e la tua squadra di agenti.": "Sign in to access your projects, conversations and team of agents.",
    "Torna alla vista precedente": "Return to the previous view",
    "Torna al monitor pubblico": "Return to the public monitor",
    "Indirizzo e chiave del gateway si configurano nella finestra sicura di VS Code.": "Set the gateway address and key in the secure VS Code window.",
    "Chiave personale del gateway": "Personal gateway key",
    "Chiave di accesso": "Access key",
    "Il tuo spazio": "Your workspace",
    "Non connesso": "Disconnected",
    "Un posto per il tuo prossimo risultato.": "A workspace for your next project.",
    "Obiettivo, squadra e destinazione restano legati al progetto.": "The goal, team and target stay with the project.",
    "Inizia con un nome e un orchestratore. Le impostazioni avanzate possono aspettare.": "Start with a name and an orchestrator. Configure advanced settings later.",
    "Per esempio: AIR3, Portale clienti, Nuova API": "e.g. AIR3, Client portal, New API",
    "Scopo, convenzioni e criteri di riuscita del progetto": "Project scope, conventions and success criteria",
    "Scegli al primo messaggio": "Choose on first message",
    "Nome del progetto": "Project name",
    "Orchestratore primario (chat & pianificazione)": "Primary orchestrator (chat and planning)",
    "Sviluppatore (scrittura codice)": "Developer (code changes)",
    "Revisore (ispezione verifiche)": "Reviewer (verification review)",
    "Ricercatore (analisi & doc)": "Researcher (analysis and documentation)",
    "Embedding memoria": "Memory embeddings",
    "Solo ricerca lessicale": "Lexical search only",
    "Come l\u2019orchestratore": "Same as orchestrator",
    "Squadra e modelli specializzati": "Team and specialist models",
    "Workspace, verifiche e destinazione": "Workspace, checks and target",
    "Obiettivo e convenzioni": "Goal and conventions",
    "Nessuna esecuzione su filesystem": "No filesystem execution",
    "Percorso relativo alla radice autorizzata": "Path relative to the authorized root",
    "Workspace del progetto": "Project workspace",
    "Checkout Git separato per missione": "Separate Git checkout for each mission",
    "Macchina di esecuzione": "Execution machine",
    "La macchina che esegue i tool pu\xF2 essere diversa da quella che fornisce inferenza.": "The machine that runs tools can differ from the inference provider.",
    "Percorso relativo alla radice configurata dall\u2019operatore. Vuoto = radice del target.": "Path relative to the root configured by the operator. Leave blank for the target root.",
    "Isolamento Git": "Git isolation",
    "Il checkout separato richiede un repository sul target locale.": "A separate checkout requires a repository on the local target.",
    "La destinazione di esecuzione e le verifiche di questo progetto sono gestite da un operatore.": "An operator manages this project\u2019s execution target and checks.",
    "Nessun rilascio configurato": "No release configured",
    "Verifiche obbligatorie": "Required checks",
    "ID utenti separati da virgola": "Comma-separated user IDs",
    "Membri del progetto": "Project members",
    "I membri condividono risorse e memorie pubblicate del progetto. Le conversazioni personali restano separate.": "Members share project resources and published memories. Personal conversations are stored separately.",
    "Salva progetto": "Save project",
    "Modello per {0}": "Model for {0}",
    "Scegli modello e disponibilit\xE0": "Select model and availability",
    "Riassegna un\u2019attivit\xE0 in coda o in pausa.": "Reassign a queued or paused task.",
    "Il contesto resta nel progetto. Vedi subito le risorse occupate e le alternative autorizzate.": "Context stays in the project. Review occupied resources and authorized alternatives.",
    "Cerca modello, account o macchina\u2026": "Search model, account or machine\u2026",
    "Cerca un modello o un account": "Find a model or account",
    " Salva anche come modello predefinito di \xAB{0}\xBB": " Also save as the default model for \u201C{0}\u201D",
    Predefinito: "Default",
    "La CLI richiede un workspace locale autorizzato.": "The CLI requires an authorized local workspace.",
    "{0} in coda": "{0} queued",
    "Motore: {0} attive \xB7 {1} in coda": "Engine: {0} active \xB7 {1} queued",
    "Quota \xB7 {0}": "Quota \xB7 {0}",
    "{0} impostato come modello predefinito del progetto.": "{0} is now the default model for this project.",
    "Altri modelli non collegati o da verificare ({0})": "Other unconnected or unverified models ({0})",
    "Nessun modello collegato per questo ruolo. Aggiungine uno: accesso e discovery sono guidati.": "No connected model for this role. Add one to start guided sign-in and discovery.",
    "Tutti i modelli": "All models",
    "Disponibilit\xE0 osservata dal coordinator o dal motore configurato. Il motivo indica la fonte e i limiti del dato.": "Availability observed by the coordinator or configured engine. The reason identifies the data source and its limits.",
    "Verifica {0}": "Verify {0}",
    "Il coordinator verifica accesso e catalogo. La scelta del modello resta nella conversazione.": "The coordinator verifies access and the catalog. The conversation keeps its selected model.",
    "{0}: {1} modelli nel catalogo.": "{0}: {1} models in the catalog.",
    "Capacit\xE0 del modello": "Model capabilities",
    "Dichiara soltanto limiti e funzionalit\xE0 verificati sul motore.": "Declare only limits and features verified on the engine.",
    Conversazione: "Conversation",
    "Chiamata di tool verificata": "Verified tool calling",
    "Visione dichiarata dal provider": "Provider-declared vision support",
    "Nome visibile": "Display name",
    "Finestra di contesto, token": "Context window, tokens",
    "Salva capacit\xE0": "Save capabilities",
    "Aggiorna conoscenza": "Update knowledge",
    "Le nuove voci sono candidate. L\u2019approvazione le rende disponibili al contesto degli agenti.": "New entries start as candidates. Approval makes them available to agents.",
    "Per esempio: Come prepariamo una release": "e.g. How we prepare a release",
    "Procedura, decisione o regola di lavoro con informazioni verificabili\u2026": "Procedure, decision or working rule with verifiable information\u2026",
    "Brief del progetto": "Project brief",
    "Solo per me": "Only me",
    Titolo: "Title",
    Contenuto: "Content",
    Tipo: "Type",
    Visibilit\u00E0: "Visibility",
    "La condivisione richiede i permessi del progetto. Nessun dato viene promosso a memoria personale in modo nascosto.": "Sharing requires project permissions. Personal memory requires explicit action.",
    "Inserimento esplicito": "Explicit entry",
    "Conversazione \xB7 {0}": "Conversation \xB7 {0}",
    "Fonte della proposta": "Proposal source",
    "Salva revisione": "Save revision",
    "Crea proposta": "Create proposal",
    "Autonomia della prossima missione": "Autonomy for the next mission",
    "La squadra lavora entro questi limiti. Puoi intervenire in ogni momento.": "The team works within these limits. You can intervene at any time.",
    "Autorizza modifiche nel workspace del progetto": "Allow changes to the project workspace",
    "Autorizza le ricette di comando configurate": "Allow configured command recipes",
    "Consenti il percorso di rilascio configurato": "Allow the configured release workflow",
    "Le azioni non gi\xE0 autorizzate restano soggette a richiesta puntuale. Il rilascio viene valutato sui risultati delle verifiche e sulla ricetta configurata.": "Other actions require individual authorization. Release depends on the checks and configured recipe.",
    "Agenti in parallelo": "Parallel agents",
    "La capacit\xE0 dei nodi pu\xF2 ridurre il parallelismo effettivo.": "Node capacity can reduce actual parallelism.",
    "Iterazioni massime": "Maximum iterations",
    "Quando raggiunge il limite, la squadra si ferma con un resoconto.": "At the limit, the team stops and reports its progress.",
    "Usa configurazione del progetto": "Use project configuration",
    "Checkout Git separato": "Separate Git checkout",
    "Workspace della prossima missione": "Workspace for the next mission",
    "L\u2019isolamento usa un checkout Git dedicato sul target locale.": "Isolation uses a dedicated Git checkout on the local target.",
    "Usa questi limiti": "Apply these limits",
    "Limiti aggiornati per la prossima missione.": "Limits updated for the next mission.",
    "Le tue missioni": "Your missions",
    "Tutti i progetti, gli agenti attivi e le decisioni in attesa.": "All projects, active agents and pending decisions.",
    "{0} \xB7 {1} attivit\xE0 \xB7 {2}": "{0} \xB7 {1} tasks \xB7 {2}",
    "Nessuna missione avviata. Descrivi un obiettivo al tuo orchestratore per cominciare.": "No mission started. Describe a goal to your orchestrator to get started.",
    "Indicazione salvata. La missione si mette in pausa: usa Riprendi per ripianificare.": "Instruction saved. The mission is pausing. Select Resume to replan.",
    "Guida {0}": "Steer {0}",
    "L\u2019istruzione riguarda questa attivit\xE0. Se l\u2019agente \xE8 al lavoro viene messo in pausa; gli altri rami indipendenti possono continuare.": "This instruction applies to this task. An active agent pauses. Independent branches can continue.",
    "Indica cosa deve cambiare in questa attivit\xE0\u2026": "Describe what should change in this task\u2026",
    "Invia all\u2019agente": "Send to agent",
    "Guida la squadra": "Steer the team",
    "L\u2019istruzione viene conservata. La missione si mette in pausa; premi Riprendi per ripianificare il lavoro.": "Your instruction will be saved and the mission will pause. Select Resume to replan the work.",
    "Invia istruzione": "Send instruction",
    "Nuova indicazione": "New instruction",
    "Rilascio in produzione": "Production release",
    "Approvi questa consegna e la ricetta configurata, con le evidenze registrate.": "Approve this delivery and its configured recipe using the recorded evidence.",
    "Target {0} \xB7 Ricetta {1}": "Target {0} \xB7 Recipe {1}",
    "non configurato": "unconfigured",
    "non configurata": "unconfigured",
    "Il servizio eseguir\xE0 la ricetta autorizzata sul target indicato e ne registrer\xE0 l\u2019esito. La produzione sar\xE0 dichiarata riuscita soltanto dopo i controlli previsti.": "The service will run the authorized recipe on the target and record its outcome. Production succeeds after the required checks pass.",
    "Autorizza questo rilascio": "Authorize this release",
    "Aggiungi contesto al messaggio": "Add context to message",
    "Carica un documento o riutilizza un allegato del progetto.": "Upload a document or reuse a project attachment.",
    "Carica file di testo o Markdown": "Upload text or Markdown",
    "Allega la selezione di VS Code": "Attach VS Code selection",
    "Massimo 1 MiB per documento. I documenti restano associati al progetto e sono accessibili solo agli utenti autorizzati.": "Up to 1 MiB per document. Documents stay with the project and are accessible only to authorized users.",
    "{0}: supera il limite di 1 MiB.": "{0}: exceeds the 1 MiB limit.",
    "{0}: usa un file di testo UTF-8.": "{0}: use a UTF-8 text file.",
    "Scegli prima un progetto.": "Select a project first.",
    "Documento aggiunto: {0}": "Document added: {0}",
    "Rimuovi {0} dal prossimo messaggio": "Remove {0} from the next message",
    "{0} token stimati / {1} disponibili \xB7 {2} riservati alla risposta.": "{0} estimated tokens / {1} available \xB7 {2} reserved for reply.",
    "{0} Alcune fonti sono state escluse o ridotte.": "{0} Some sources were excluded or shortened.",
    " \xB7 revisione {0}": " \xB7 revision {0}",
    "Metodo di stima \xB7 {0}": "Estimation method \xB7 {0}",
    "Il contesto dell\u2019agente": "Agent context",
    "Fonti incluse, esclusioni e budget della richiesta.": "Included sources, exclusions and request budget.",
    "Ogni persona ha una chiave distinta e un ruolo verificato sul server.": "Each person has a distinct key and a server-verified role.",
    Nome: "Name",
    Ruolo: "Role",
    "Nome della persona": "Person\u2019s name",
    "Membro \xB7 progetti e agenti": "Member \xB7 projects and agents",
    "Osservatore \xB7 sola lettura": "Viewer \xB7 read only",
    "Operatore \xB7 infrastruttura e rilasci": "Operator \xB7 infrastructure and releases",
    "Crea utente": "Create user",
    "Chiave del nuovo utente": "New user\u2019s key",
    "Chiave di {0}. Copiala ora e consegnala alla persona tramite un canale appropriato.": "Key for {0}. Copy it now and deliver it through an appropriate channel.",
    "Chiave personale mostrata una sola volta": "Personal key shown once",
    "Questa chiave viene mostrata una sola volta e non sar\xE0 inclusa nello storico della chat.": "This key appears only once and will stay out of chat history.",
    "Accesso completato. Scegli il modello dell\u2019account.": "Sign-in complete. Select the account\u2019s model.",
    "Accedi con il servizio ufficiale": "Sign in through the official service",
    "Completa l\u2019autorizzazione nel sito del provider. Puoi riprendere la procedura da Account e connessioni.": "Complete authorization on the provider\u2019s site. You can resume from Accounts and connections.",
    "Codice temporaneo di accesso": "Temporary sign-in code",
    "Codice temporaneo": "Temporary code",
    "Apri autorizzazione ufficiale": "Open official authorization",
    "Accesso non riuscito.": "Sign-in failed.",
    Riprova: "Retry",
    "Attendo le istruzioni di autorizzazione\u2026": "Waiting for authorization instructions\u2026",
    "Completa l\u2019accesso nel browser, poi invia il codice restituito dal provider.": "Complete sign-in in your browser, then send the provider\u2019s code.",
    "Attendo la conferma del servizio.": "Waiting for confirmation from the service.",
    "Annulla richiesta di accesso": "Cancel sign-in request",
    "Usa il terminale del coordinator": "Use the coordinator terminal",
    "Conserva il comando, annulla la richiesta guidata ed eseguilo con l\u2019utente del servizio. Poi riapri Verifica account.": "Copy the command, cancel guided sign-in and run the command as the service user. Then open Verify account again.",
    "Codice o URL di reindirizzamento": "Code or redirect URL",
    "Risposta di autorizzazione": "Authorization response",
    "Invia codice da VS Code": "Send code from VS Code",
    "Invia codice": "Send code",
    Conferma: "Confirm",
    "Esportazione salvata.": "Export saved.",
    "Operazione non riuscita.": "Operation failed.",
    "Approvazione aggiornata": "Approval updated",
    "Tentativo avviato": "Attempt started",
    "Tentativo concluso": "Attempt finished",
    "Operazione avviata": "Operation started",
    "Operazione aggiornata": "Operation updated",
    "Effetto riconciliato": "Effect reconciled",
    "Attivit\xE0 recuperata": "Activity recovered",
    "Piano registrato": "Plan recorded",
    "Effetto applicato": "Effect applied",
    "Effetto non applicato": "Effect not applied",
    "Effetto annullato sul target": "Effect rolled back on target",
    "tra poco": "shortly",
    "In attesa di risorse": "Waiting for resources",
    "Organizza il lavoro": "Planning work",
    "Attivit\xE0 in esecuzione": "Tasks in progress",
    "Revisione del risultato": "Reviewing result",
    "Verifiche in corso": "Checks running",
    "Consegna pronta": "Delivery ready",
    "Attivit\xE0 completata": "Activity completed",
    "Serve un intervento": "Intervention needed",
    "Attivit\xE0 in pausa": "Activity paused",
    "Attivit\xE0 interrotta": "Activity interrupted",
    "Attivit\xE0 annullata": "Activity cancelled",
    "Il tuo sistema, pronto a lavorare": "Your system is ready",
    "Flusso osservato di contesto, orchestratore, modelli, agenti ed evidenze": "Observed flow of context, orchestrator, models, agents and evidence",
    "{0} fonti incluse": "{0} included sources",
    "{0} risorse": "{0} resources",
    "{0} metodi \xB7 {1} documenti": "{0} methods \xB7 {1} documents",
    ORCHESTRATORE: "ORCHESTRATOR",
    "Risposta del servizio": "Service reply",
    "Attende una risorsa": "Waiting for a resource",
    "Risposta diretta": "Direct response",
    "Coordina la squadra": "Coordinating the team",
    "In ascolto": "Listening",
    INFERENZA: "INFERENCE",
    "Scegli un modello": "Choose a model",
    "Risposta deterministica del servizio": "Deterministic service response",
    "{0} modelli coinvolti": "{0} models involved",
    "Modello e account selezionati": "Selected model and account",
    AGENTI: "AGENTS",
    "{0} al lavoro": "{0} working",
    "{0}/{1} completati": "{0}/{1} complete",
    "Su richiesta": "On demand",
    "Chat diretta, senza pianificazione": "Direct chat without planning",
    "Dipendenze e controllo dei task": "Task dependencies and controls",
    "{0}/{1} positive": "{0}/{1} passed",
    "Nessuna verifica": "No checks",
    "Rilascio registrato": "Release recorded",
    "Test, review e risultati reali": "Tests, review and results",
    "DATI DI ESEMPIO": "SAMPLE DATA",
    "STATO OSSERVATO DAL COORDINATOR": "STATE OBSERVED BY COORDINATOR",
    "L\u2019attivit\xE0 compare quando avvii una richiesta": "Activity appears when you submit a request",
    "Accedi con il tuo account": "Sign in with your account",
    "Collega la CLI ufficiale": "Connect the official CLI",
    "Basta la tua API key": "Use your API key",
    "Modelli sulla tua rete": "Models on your network",
    "Un altro fornitore di inferenza": "Another inference provider",
    "Altro endpoint": "Other endpoint",
    "API compatibile OpenAI": "OpenAI-compatible API",
    "Servizio da collegare": "Service to connect",
    "{0} \xB7 altro account": "{0} \xB7 another account",
    "Scegli il provider": "Choose a provider",
    "Usa una connessione gi\xE0 configurata": "Use an existing connection",
    Connessione: "Connection",
    "Scegli la connessione": "Choose a connection",
    "Rileva servizi locali e configurati": "Detect local and configured services",
    "Indirizzo del servizio": "Service address",
    "Raggiungibile dal coordinator yed1z, anche quando usi VS Code.": "Reachable from the yed1z coordinator, including when using VS Code.",
    "Incolla la API key": "Paste API key",
    "Richiedi la chiave nella finestra protetta di VS Code.": "Request the key in the secure VS Code window.",
    "API key, se richiesta": "API key, if required",
    "Salvata in forma cifrata sul coordinator.": "Stored encrypted on the coordinator.",
    "Personale, Lavoro, Account 2\u2026": "Personal, Work, Account 2\u2026",
    "Es. Team API": "e.g. Team API",
    "modello-a, modello-b": "model-a, model-b",
    "Personalizza nome, modelli e risorse": "Customize name, models and resources",
    "Nome account facoltativo": "Optional account name",
    "Se lo lasci vuoto viene creato un nome automatico.": "Leave blank to generate a name automatically.",
    "Nome connessione": "Connection name",
    "ID modelli manuali, facoltativi": "Optional manual model IDs",
    "Solo per servizi senza discovery. Gli ID restano dichiarati e non verificati.": "For services without discovery. Manual IDs are declared and await verification.",
    "Dominio quota condiviso": "Shared quota domain",
    "Usa lo stesso nome solo per credenziali con quota condivisa confermata dal provider.": "Use the same name only for credentials whose shared quota the provider has confirmed.",
    "Account condiviso con gli utenti autorizzati": "Account shared with authorized users",
    "Nodi di inferenza": "Inference nodes",
    "Risorse esclusive da prenotare": "Exclusive resources to reserve",
    Continua: "Continue",
    "Scegli un servizio": "Choose a service",
    "Usa il login ufficiale. Non servono URL o API key.": "Use official sign-in. No URL or API key is required.",
    "Verifichiamo la CLI e il profilo sul coordinator. Se serve il login, qui troverai il comando ufficiale.": "We check the CLI and profile on the coordinator. If sign-in is required, the official command appears here.",
    "Puoi verificare la chiave salvata o inserirne una nuova per questo account.": "Verify the saved key or enter a new one for this account.",
    "Il coordinator verifica la connessione e legge il catalogo.": "The coordinator verifies the connection and reads the catalog.",
    "Accedi con Codex": "Sign in with Codex",
    "Collega Antigravity": "Connect Antigravity",
    "Collega e trova modelli": "Connect and discover models",
    "Verifico gli indirizzi locali noti e le connessioni configurate dal coordinator\u2026": "Checking known local addresses and connections configured by the coordinator\u2026",
    "Nessun servizio rilevato. Puoi inserire l\u2019indirizzo del tuo nodo scegliendo un provider locale.": "No service found. Select a local provider and enter your node\u2019s address.",
    "Servizi da verificare": "Services to verify",
    "{0} modelli collegati": "{0} connected models",
    "Completa il collegamento": "Complete connection",
    "Comando da eseguire con l\u2019utente del servizio sul coordinator": "Command to run as the service user on the coordinator",
    "Copia comando": "Copy command",
    "Istruzioni ufficiali": "Official instructions",
    "Non disponibile per questa chat": "Unavailable for this chat",
    "Dichiarato \xB7 da verificare": "Declared \xB7 needs verification",
    "Usa nella conversazione": "Use in conversation",
    "Fatto, torna al progetto": "Done, return to project",
    "Verifica dopo l\u2019accesso": "Verify after sign-in",
    "Verifica di nuovo": "Verify again",
    "Controllo della CLI e dell\u2019accesso in corso\u2026": "Checking CLI and sign-in\u2026",
    "Verifica della connessione e ricerca dei modelli\u2026": "Verifying the connection and discovering models\u2026",
    "Collegamento non riuscito.": "Connection failed.",
    "Progetti e conversazioni": "Projects and conversations",
    "Nuovo progetto": "New project",
    Sezioni: "Sections",
    "Cerca nelle tue conversazioni\u2026": "Search your conversations\u2026",
    "Chiudi navigazione": "Close navigation",
    "Apri navigazione": "Open navigation",
    "Stato dell'infrastruttura": "Infrastructure status",
    "Chiudi avviso": "Close notification",
    "Orchestratore e conversazione": "Orchestrator and conversation",
    "Esporta conversazione": "Export conversation",
    "Contesto dell'ultima attivit\xE0": "Last activity context",
    "Dettagli del progetto": "Project details",
    Messaggi: "Messages",
    "Scrivi al tuo orchestratore\u2026": "Message your orchestrator\u2026",
    "Allega un documento": "Attach a document",
    "Disponibilit\xE0 e alternative autorizzate": "Availability and authorized alternatives",
    "Autonomia e limiti": "Autonomy and limits",
    "Invia all'orchestratore": "Send to the orchestrator",
    "Interrompi attivit\xE0": "Stop activity",
    "Squadra di agenti": "Agent team",
    "Chiudi squadra": "Close team",
    "All'orchestratore": "Skip to orchestrator",
    "IL TUO PROGETTO": "YOUR PROJECT",
    "Progetto attivo": "Active project",
    "Scegli un progetto": "Select a project",
    Conoscenza: "Knowledge",
    CONVERSAZIONI: "CONVERSATIONS",
    "Cerca una conversazione": "Find a conversation",
    "Connessione\u2026": "Connecting\u2026",
    COLLEGAMENTO: "CONNECTING",
    "Il tuo orchestratore": "Your orchestrator",
    "Un obiettivo. Una squadra. Tutto sotto controllo.": "One goal. One team. You\u2019re in control.",
    Percorso: "Journey",
    "Parla con il tuo orchestratore": "Talk to your orchestrator",
    Modalit\u00E0: "Mode",
    "Chat diretta": "Direct chat",
    "Il contesto resta nel progetto.": "Context stays in the project.",
    "Invio \u21B5 \xB7 A capo \u21E7\u21B5": "Enter \u21B5 \xB7 New line \u21E7\u21B5",
    "La tua squadra": "Your team",
    "Agenti, modelli e avanzamento in tempo reale.": "Agents, models and progress in real time.",
    "Zoom avanti": "Zoom in",
    "Zoom indietro": "Zoom out",
    completato: "completed",
    totale: "total",
    coda: "queue",
    contesto: "context",
    caricamento: "loading",
    durata: "duration",
    mai: "never",
    ora: "now",
    misurato: "measured",
    personale: "personal",
    delegato: "delegated",
    condiviso: "shared",
    lessicale: "lexical",
    "l\u2019agente": "the agent",
    "Usa tema chiaro": "Switch to light theme",
    "Usa tema scuro": "Switch to dark theme",
    "Collegamento alla control room\u2026": "Connecting to the control room\u2026",
    A: "To",
    "Fonte completa": "Full source",
    "RX/TX derivano da contatori osservati. Il valore Link \xE8 la velocit\xE0 dichiarata dall\u2019interfaccia, non un test di banda.": "RX/TX come from observed counters. Link is the interface-reported speed.",
    "Ultima misura: {0}": "Last reading: {0}",
    "Richiesta non riuscita.": "Request failed.",
    "Richiesta non riuscita ({0}).": "Request failed ({0}).",
    "Esportazione non riuscita.": "Export failed.",
    "Il server non ha risposto in tempo. Verifica lo stato prima di ripetere un\u2019operazione.": "The server timed out. Check the operation status before retrying.",
    "Completa prima l\u2019esportazione in corso.": "Finish the current export first.",
    "La vista \xE8 stata chiusa.": "The view was closed.",
    "Antigravity \xE8 disponibile per attivit\xE0 con scrittura autorizzata. La sola lettura non \xE8 garantita: questa rotta non viene usata per chat, planner o reviewer.": "Antigravity is available for authorized coding tasks. Chat, planning and review require a verified read-only runtime.",
    "Bozza sul coordinator": "Draft on the coordinator",
    "Carica altre prove": "Load more evidence",
    "Carica attivit\xE0 precedenti": "Load earlier activities",
    "Carica tutte le prove della missione": "Load all mission evidence",
    "Caricamento a freddo, secondi": "Cold start, seconds",
    "Caricamento e generazione pi\xF9 rapidi": "Fastest loading and generation",
    "Caricamento\u2026": "Loading\u2026",
    "Commutazioni registrate dal coordinator. Un esito incerto mantiene le risorse in quarantena.": "Model switches recorded by the coordinator. An uncertain outcome keeps resources in quarantine.",
    Completata: "Completed",
    "Confronta bozze": "Compare drafts",
    "Contesti dei tentativi": "Attempt contexts",
    "Contesto passato a ogni modello": "Context sent to each model",
    "Costo per milione di token input": "Cost per million input tokens",
    "Costo per milione di token output": "Cost per million output tokens",
    "Costo stimato minore": "Lowest estimated cost",
    "Da riconciliare": "Needs reconciliation",
    Decisioni: "Decisions",
    "Decisioni superate": "Superseded decisions",
    "Dichiarare una capacit\xE0 non la rende verificata. Le prove restano visibili separatamente.": "Declared capabilities and verified capabilities are shown separately.",
    "Disponibile come sviluppatore con scrittura autorizzata; sola lettura non garantita dalla CLI.": "Available as a coder with write permission. The CLI does not guarantee read-only access.",
    "Dossier consegna": "Delivery dossier",
    "Due bozze per questa conversazione": "Two drafts for this conversation",
    "Esito osservato": "Observed outcome",
    "Fra le rotte libere": "Among available routes",
    "Ho verificato che il vecchio esecutore non pu\xF2 continuare ad agire.": "I verified that the previous executor can no longer act.",
    "Ho verificato che il vecchio esecutore sia terminato o non possa pi\xF9 modificare la risorsa": "I verified that the previous executor has stopped or can no longer modify this resource",
    "Impostazioni e stime di routing": "Routing settings and estimates",
    "Indica entrambi i costi, anche zero se appropriato.": "Enter both costs, including zero when applicable.",
    "Intenti originali, senza sintesi inventate": "Original intent extracted from messages",
    "La prova usa il modello e pu\xF2 consumare quota o caricarlo sul nodo. Il tool di prova non esegue comandi n\xE9 modifica file.": "The probe runs the model and may use quota or load it on the node. Its test tool only echoes its input.",
    "Lavoro aperto": "Open work",
    "Le capacit\xE0 del runtime vengono osservate durante una conversazione nel workspace autorizzato.": "Runtime capabilities are observed during a conversation in the authorized workspace.",
    "Livello assegnato dall\u2019operatore. Non viene dedotto dal nome del modello.": "The operator assigns this level independently of the model name.",
    "Livello interno, 0\u201310": "Internal tier, 0\u201310",
    "Livello minimo del modello, 0\u201310": "Minimum model tier, 0\u201310",
    "Mantieni questa bozza": "Keep this draft",
    "Nessun effetto applicato": "No effects applied",
    "Nessun manifest registrato per questa missione precedente.": "No manifest was recorded for this earlier mission.",
    "Nessun minimo": "No minimum",
    "Nessuna commutazione registrata.": "No model switches recorded.",
    "Nessuna prova disponibile per questo collegamento.": "No evidence is available for this connection.",
    "Non applicata": "Not applied",
    "Obiettivo attuale": "Current objective",
    "Obiettivo e decisioni confermati": "Confirmed objective and decisions",
    "Ogni tentativo conserva la sua versione, la scelta di routing e il digest del prompt.": "Each attempt records its version, routing choice and prompt digest.",
    "Operazione completata e verificata": "Operation completed and verified",
    "Operazioni sui modelli": "Model operations",
    "Ordine delle alternative": "Fallback order",
    "Prova chiamata tool": "Test tool call",
    "Prova risposta": "Test response",
    "Prove dei collegamenti": "Connection probes",
    "Questa finestra": "This window",
    "Resta associato a questa conversazione e alle sue fonti quando cambi modello, account o interfaccia.": "Stays with this conversation and its sources when you switch models, accounts or clients.",
    "Ricevuta del nodo, processi terminati e stato effettivo osservato\u2026": "Node receipt, terminated processes and observed state\u2026",
    "Ricevuta riconciliata. La disponibilit\xE0 \xE8 stata rivalutata.": "Receipt reconciled. Availability has been checked again.",
    "Riconcilia commutazione": "Reconcile model switch",
    "Riconcilia esito": "Reconcile outcome",
    Ripristinata: "Restored",
    "Salva impostazioni": "Save settings",
    "Salva stato del lavoro": "Save work state",
    "Scala del team, usata come soglia minima nelle preferenze.": "Team scale used as a minimum in routing preferences.",
    "Scarica manifest": "Download manifests",
    "Senza dati confrontabili il router conserva l\u2019ordine autorizzato. Zero \xE8 un costo dichiarato, non una quota gratuita verificata.": "Without comparable data, the router keeps the authorized order. A zero price records a declared cost and does not verify free quota.",
    "Stato del collegamento, prove osservate e impostazioni del modello.": "Connection status, observed probes and model settings.",
    "Stato del lavoro": "Work state",
    "Stato del lavoro salvato con provenienza.": "Work state saved with source references.",
    "Stato e capacit\xE0 del modello": "Model status and capabilities",
    "Stato precedente ripristinato": "Previous state restored",
    "Supporto tool dichiarato": "Declared tool support",
    "Un\u2019altra finestra ha salvato una versione diversa. Entrambe restano disponibili finch\xE9 scegli.": "Another window saved a different version. Both are available until you choose.",
    "Usa la bozza del coordinator": "Use the coordinator draft",
    "Usa stime esplicite di costo e velocit\xE0": "Use explicit cost and speed estimates",
    "Usa stime esplicite e recenti. Se mancano dati comparabili mantiene l\u2019ordine.": "Uses recent explicit estimates. If data are not comparable, the router keeps the original order.",
    Valuta: "Currency",
    "Velocit\xE0 osservata, token/s": "Observed speed, tokens/s",
    "Verifica il nodo originale e termina il vecchio esecutore prima di riaprire l\u2019ammissione.": "Inspect the original node and stop the previous executor before reopening admission.",
    "Verifica ricevuta e riconcilia": "Check receipt and reconcile",
    "Vincoli correnti, uno per riga": "Current constraints, one per line",
    Visione: "Vision",
    "Attesa della prova\u2026": "Waiting for the probe\u2026",
    "Esegue una breve richiesta: pu\xF2 consumare quota o caricare il modello.": "Runs a short request and may use quota or load the model.",
    "La prova \xE8 facoltativa e usa la quota di questo account.": "This optional probe uses this account\u2019s quota.",
    "Prova completata": "Probe completed",
    "Riprova risposta": "Retry response probe",
    "{0} attivit\xE0 caricate \xB7 {1} nello storico personale": "{0} activities loaded \xB7 {1} in personal history",
    "Revisione {0} \xB7 {1} messaggi con provenienza \xB7 {2}": "Revision {0} \xB7 {1} messages with provenance \xB7 {2}",
    "Artefatto verificato \xB7 {0}": "Verified artifact \xB7 {0}",
    "{0}/{1} modelli con risposta verificata": "{0}/{1} models with a verified response",
    "Stima {0} del {1}. Le modifiche diventano nuove stime dichiarate dall\u2019operatore.": "Estimate ({0}) from {1}. Edits are saved as new operator estimates.",
    dichiarata: "declared",
    misurata: "measured",
    "Prova {0}": "Test {0}",
    "Capacit\xE0 da verificare": "Capabilities awaiting verification",
    "Catalogo verificato \xB7 risposta da provare": "Catalog verified \xB7 response untested",
    "Risposta verificata": "Response verified",
    "Risposta e strumenti verificati": "Response and tools verified",
    "Collegamento da riparare": "Connection needs repair",
    Servizio: "Service",
    Catalogo: "Catalog",
    Risposta: "Response",
    Strumenti: "Tools",
    "Arresto del lavoro remoto": "Remote cancellation",
    Metriche: "Metrics",
    "Sola lettura": "Read-only",
    Verificato: "Verified",
    Dichiarato: "Declared",
    "Non riuscito": "Failed",
    "Non ancora verificato": "Awaiting verification",
    "Modello restituito dall\u2019ultima discovery": "Model returned by the latest discovery",
    "Raggiunto durante la discovery; disponibilit\xE0 corrente nel router": "Reached during discovery. See the router for current availability.",
    "Supporto strumenti dichiarato; da esercitare": "Tool support declared and awaiting a probe",
    "Policy sandbox del runtime; verificare la CLI installata": "Runtime sandbox policy. Verify the installed CLI.",
    "Strumenti applicati dal coordinator secondo il ruolo": "The coordinator enforces role-based tool permissions",
    "Sola lettura non garantita dal runtime": "The runtime cannot guarantee read-only access",
    "Ripara l\u2019accesso di questo account": "Repair this account\u2019s access",
    PROGETTO: "PROJECT",
    CONFIGURAZIONE: "SETUP",
    "Catalogo modelli": "Model catalog",
    Agenti: "Agents",
    "Manuale interattivo": "Interactive guide",
    "Workspace e Git": "Workspace and Git",
    "Accedi per ritrovare i tuoi progetti e le tue conversazioni.": "Sign in to open your projects and conversations.",
    "Crea il progetto per assegnare ruoli, workspace e verifiche.": "Create a project to assign roles, a workspace and checks.",
    "Assegnazione del progetto salvata.": "Project assignment saved.",
    "Catalogo aggiornato per questo account.": "Catalog refreshed for this account.",
    "Stai consultando i modelli pubblici del cluster. Accedi per vedere le tue connessioni cloud e CLI.": "You are viewing the public cluster models. Sign in to see your cloud and CLI connections.",
    "Scegli il modello e l\u2019account per una chat o assegna il modello a un agente del progetto.": "Choose a model and an account for chat, or assign a model to a project agent.",
    "Gestisci account": "Manage accounts",
    "Cerca nome, ID, account o capacit\xE0": "Search name, ID, account or capability",
    "Cerca nel catalogo modelli": "Search the model catalog",
    "Tutte le fonti": "All sources",
    "Filtra per fonte": "Filter by source",
    "Origine del modello": "Model origin",
    Tutti: "All",
    Locale: "Local",
    "Inferenza su risorse locali": "Inference runs on local resources",
    "Inferenza su un provider cloud": "Inference runs on a cloud provider",
    "Origine dell\u2019inferenza non dichiarata": "Inference location is unspecified",
    "Nessun modello corrisponde alla ricerca o al filtro.": "No models match the search or filter.",
    "Guida ai modelli": "Model guide",
    "{0} collegamenti modello/account \xB7 {1} fonti": "{0} model/account connections \xB7 {1} sources",
    "Nessuna corrispondenza. Cambia ricerca o fonte.": "No matches. Change the search or source.",
    "Collega un account e aggiorna il suo catalogo per vedere i modelli.": "Connect an account and refresh its catalog to see its models.",
    "Azzera filtri": "Clear filters",
    "Aggiorna catalogo": "Refresh catalog",
    "{0} token di contesto": "{0} context tokens",
    "Sviluppatore assegnato": "Assigned as developer",
    "Usa come sviluppatore": "Assign as developer",
    "Usa in chat": "Use in chat",
    "Configura workspace locale": "Set up local workspace",
    "Agenti del progetto": "Project agents",
    "Assegna un modello e un account a ogni ruolo. Le modifiche valgono per le prossime missioni.": "Assign a model and an account to each role. Changes apply to future missions.",
    "Guida alla squadra": "Team guide",
    "Pianifica il lavoro e coordina la squadra.": "Plans work and coordinates the team.",
    "Modifica i file nel workspace autorizzato.": "Edits files in the authorized workspace.",
    "Raccoglie le fonti e ispeziona il progetto.": "Gathers sources and inspects the project.",
    "Rilegge le modifiche e registra la revisione.": "Reviews changes and records the findings.",
    "Nessun modello assegnato": "No model assigned",
    Assegna: "Assign",
    "Missioni e attivit\xE0": "Missions and tasks",
    "Prepara missione": "Prepare mission",
    "Le attivit\xE0 appariranno qui quando avvierai la prima missione.": "Tasks will appear here when you start your first mission.",
    "Ambiente di collaudo": "Test environment",
    "Questo catalogo usa dati di prova.": "This catalog uses test data.",
    "Apri i modelli del team": "Open team models",
    "Solo missioni aperte": "Open missions only",
    "Filtra missioni": "Filter missions",
    "Nessuna missione aperta.": "No open missions.",
    "Missioni recenti": "Recent missions",
    "Mostra altre missioni": "Show more missions",
    "Aggiorna il coordinator per gestire profili personali e sincronizzazione Git dal pannello.": "Update the coordinator to manage personal Git profiles and synchronization from this panel.",
    "Server SSH": "SSH servers",
    "Opzioni per \u201C{0}\u201D": "Options for \u201C{0}\u201D",
    "Opzioni conversazione": "Conversation options",
    "Salva titolo": "Save title",
    "Titolo della conversazione": "Conversation title",
    "Titolo aggiornato.": "Title updated.",
    "Conferma eliminazione": "Confirm deletion",
    "Conversazione eliminata.": "Conversation deleted.",
    "Eliminare questa conversazione?": "Delete this conversation?",
    "Eliminerai definitivamente i messaggi e la bozza di questo thread. Le missioni, i file, le prove e i rami gi\xE0 creati restano nel progetto.": "This permanently deletes the messages and draft in this thread. Missions, files, evidence and existing branches remain in the project.",
    Rinomina: "Rename",
    "Elimina conversazione": "Delete conversation",
    "Concludi le attivit\xE0 aperte prima di eliminare il thread.": "Finish the open activities before deleting the thread.",
    "Missione archiviata": "Historical mission",
    "Il thread originale \xE8 stato eliminato. I dati della missione e i suoi file restano consultabili.": "The original thread was deleted. Its mission record and files are still available.",
    "Esporta missione": "Export mission",
    "Primo messaggio": "First message",
    "Quote e priorit\xE0": "Quotas and priorities",
    "Confronta gli account dello stesso modello e configura le regole del proprietario.": "Compare accounts for the same model and configure owner policies.",
    "Seleziona modello": "Select model",
    "Modelli di questa connessione.": "Models on this connection.",
    "Il coordinator sceglie un account autorizzato per il modello selezionato.": "The coordinator chooses an authorized account for the selected model.",
    "Cerca per modello o tag": "Search by model or tag",
    "Usa come predefinito per \xAB{0}\xBB": "Use as the default for \u201C{0}\u201D",
    "{0} modelli": "{0} models",
    "{0} account abilitati": "{0} eligible accounts",
    "{0} con quota verificata": "{0} with observed quota",
    "{0} con quota dichiarata": "{0} with estimated quota",
    "Quota non comunicata": "Quota unreported",
    "Seleziona un modello per questo collegamento.": "Select a model for this connection.",
    "Nessun modello corrisponde alla ricerca.": "No models match your search.",
    "Scegli il modello per ciascun ruolo. Il coordinator assegna gli account durante la missione.": "Choose a model for each role. The coordinator assigns accounts during the mission.",
    "{0} con quota ignota": "{0} with unknown quota",
    "Workspace da configurare": "Workspace to configure",
    "Consegna verificata": "Verified delivery",
    "Apri consegna": "Open delivery",
    "Conserva il modello e scegli l\u2019account automaticamente": "Keep the model and choose the account automatically",
    "Modello selezionato \xB7 Account {0}": "Selected model \xB7 Account {0}",
    "Il modello selezionato non \xE8 disponibile in questa conversazione.": "The selected model is unavailable in this conversation.",
    "1 modello": "1 model",
    "1 account abilitato": "1 eligible account",
    "Modelli per task": "Task models",
    "Assegnato dal planner": "Assigned by planner",
    "Modelli per task \xB7 {0}": "Task models \xB7 {0}",
    "La missione richiede un revisore che possa leggere il workspace. Antigravity \xE8 configurato per la chat o lo sviluppo.": "This mission requires a reviewer that can read the workspace. Antigravity is configured for chat or development.",
    "Imposta il revisore in Agenti": "Set the reviewer in Agents",
    "Mantieni modello e account selezionati": "Keep the selected model and account",
    "Modelli di questa connessione. La scelta mantiene questo account.": "Models from this connection. Your choice keeps this account.",
    "Cambia modello senza perdere il lavoro. Le tue regole di routing restano attive.": "Change model without losing your work. Your routing rules stay active.",
    "Modello e account fissi. Nessuna rotazione automatica.": "Fixed model and account. No automatic rotation.",
    "Stesso modello, account automatico fra quelli autorizzati. Quote e occupazione decidono.": "Same model, automatic choice among authorized accounts. Quotas and occupancy decide.",
    "Auto \xB7 {0} alternative autorizzate \xB7 {1}": "Auto \xB7 {0} authorized alternatives \xB7 {1}",
    "Applica regole al modello attuale": "Apply rules to the current model",
    "Regole attive per i prossimi messaggi di questa conversazione.": "Rules active for future messages in this conversation.",
    "Candidato Git": "Git candidate",
    "Stima usata per la scelta": "Estimate used for the decision",
    "Costo stimato": "Estimated cost",
    "Rotte confrontate": "Compared routes",
    "Osservazione {0}": "Observed {0}",
    "Caricamento e generazione stimati: {0}. Coda e strumenti esclusi.": "Estimated loading and generation: {0}. Queue and tools excluded.",
    "Categoria del catalogo, non una misura di qualit\xE0 o velocit\xE0. Il router usa soltanto le stime esplicite disponibili.": "Catalog category, not a measured quality or speed rating. The router uses only available explicit estimates.",
    "Chat e pianificazione Antigravity usano un ambiente testuale isolato, senza accesso al workspace. I prerequisiti sono controllati all\u2019avvio. Lo sviluppo richiede un target locale autorizzato; per la revisione serve una rotta capace di leggere i file con i tool controllati.": "Antigravity chat and planning use an isolated text environment without workspace access. Prerequisites are checked at startup. Development requires an authorized local target; review needs a route that can read files through controlled tools.",
    "Gestisci server e cartella": "Manage server and directory",
    "Server di esecuzione": "Execution server",
    "Server e cartella": "Server and folder",
    "Cartella relativa sul server": "Relative directory on server",
    "Nessuna ricetta di verifica configurata su questo server.": "No verification recipes configured on this server.",
    "Il modello \xE8 temporaneamente saturo": "The model is temporarily at capacity",
    "Puoi attendere qualche minuto o scegliere un altro modello.": "Wait a few minutes or choose another model.",
    "La risposta si \xE8 interrotta": "The response was interrupted",
    "Puoi recuperare la domanda e riprovare.": "You can recover the question and try again.",
    "Scegli modello e recupera domanda": "Choose a model and recover the question",
    "Impostazioni progetto": "Project settings",
    "Recupera domanda": "Recover question",
    "Hai una bozza aperta. Puoi mantenerla o sostituirla con la domanda precedente.": "You have an open draft. Keep it or replace it with the previous question.",
    "Mantieni bozza": "Keep draft",
    "Sostituisci bozza": "Replace draft",
    Manuale: "Manual",
    Automatica: "Automatic",
    Personalizzata: "Custom",
    "Approvazioni per la prossima missione": "Approvals for the next mission",
    Approvazioni: "Approvals",
    "Ti chiede conferma per modifiche, comandi e rilasci.": "Ask before changes, commands and releases.",
    "Per la prossima missione, modifiche e ricette autorizzate partono in automatico. Confermi il rilascio separatamente.": "For the next mission, approved file changes and command recipes run automatically. Confirm releases separately.",
    "La prossima missione usa le autorizzazioni scelte nelle impostazioni.": "The next mission uses the permissions selected in settings.",
    "La prossima missione pu\xF2 scrivere nel workspace senza chiederti conferma.": "The next mission can write to the workspace without prompting.",
    "Serve approvazione": "Approval required",
    "Azioni con approvazione automatica": "Actions approved automatically",
    "Modifiche ai file del workspace": "Workspace file changes",
    "Ricette di comando configurate": "Configured command recipes",
    "Rilascio dopo le verifiche": "Release after verification",
    "Cluster \xB7 {0} online": "Cluster \xB7 {0} online"
  };

  // web/language.ts
  var LANGUAGE_KEY = "yed1z_lang";
  var messages = en_default;
  function readLanguage(win) {
    try {
      return win.localStorage.getItem(LANGUAGE_KEY) === "en" ? "en" : "it";
    } catch {
      return "it";
    }
  }
  function translator(doc) {
    return (text, ...values) => {
      if (typeof text === "string") return doc.documentElement.lang === "en" ? messages[text] ?? text : text;
      const key = text.reduce((result, segment, index) => result + (index ? `{${index - 1}}` : "") + segment, "");
      const template = doc.documentElement.lang === "en" ? messages[key] ?? key : key;
      return template.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));
    };
  }
  function bindShellLanguage(root, t) {
    const bindings = [];
    const walker = root.ownerDocument.createTreeWalker(
      root,
      4
      /* NodeFilter.SHOW_TEXT */
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const target = node;
      const original = target.nodeValue ?? "";
      if (Object.hasOwn(messages, original)) bindings.push(() => {
        target.nodeValue = t(original);
      });
    }
    for (const element of root.querySelectorAll("[title],[aria-label],[placeholder]")) {
      for (const attr of ["title", "aria-label", "placeholder"]) {
        const original = element.getAttribute(attr);
        if (original && Object.hasOwn(messages, original)) bindings.push(() => element.setAttribute(attr, t(original)));
      }
    }
    return () => {
      for (const update of bindings) update();
    };
  }

  // web/download.ts
  function isDeliveryDownload(path) {
    return /^\/api\/artifacts\/[a-zA-Z0-9_-]+\/download$/.test(path) || /^\/api\/conversations\/[a-zA-Z0-9_-]+\/deliveries\/download\?revision=[a-f0-9]{64}$/.test(path);
  }
  function downloadFilename(input) {
    const basename = input.replaceAll("\\", "/").split("/").pop() ?? "";
    const name = basename.replace(/[\x00-\x1f\x7f<>:"|?*]/g, "_").trim().replace(/[. ]+$/g, "") || "yed1z";
    if (name.length <= 180) return name;
    const extension = name.match(/\.[a-zA-Z0-9]{1,12}$/)?.[0] ?? "";
    return name.slice(0, 180 - extension.length) + extension;
  }
  var maxDownload = 70 * 1024 * 1024;
  async function downloadBytes(response) {
    if (!response.body || Number(response.headers.get("content-length")) > maxDownload) {
      await response.body?.cancel();
      throw new Error("Download non disponibile o troppo grande.");
    }
    const chunks = [];
    const reader = response.body.getReader();
    let length = 0;
    try {
      for (; ; ) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > maxDownload) throw new Error("Download troppo grande.");
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel().catch(() => {
      });
    }
    const data = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return data;
  }

  // web/api.ts
  var ApiError = class extends Error {
    status;
    code;
    constructor(message, status, code = "request_failed") {
      super(message);
      this.status = status;
      this.code = code;
    }
  };
  function editorHostContext(value) {
    const text = (entry, maximum) => typeof entry === "string" && entry.length <= maximum && !entry.includes("\0");
    if (!text(value.host, 512) || !text(value.endpoint, 8192)) return;
    const result = { endpoint: value.endpoint, host: value.host, scope: "editor" };
    if (text(value.workspace, 8192)) result.workspace = value.workspace;
    if (text(value.machine, 256)) result.machine = value.machine;
    if (text(value.remoteName, 128)) result.remoteName = value.remoteName;
    if (text(value.activeFolder, 8192)) result.activeFolder = value.activeFolder;
    if (typeof value.trusted === "boolean") result.trusted = value.trusted;
    if (Array.isArray(value.folders) && value.folders.length <= 256) {
      result.folders = value.folders.flatMap((folder) => {
        if (!folder || typeof folder !== "object" || Array.isArray(folder)) return [];
        const entry = folder;
        return text(entry.name, 1024) && text(entry.path, 8192) && text(entry.scheme, 128) ? [{ name: entry.name, path: entry.path, scheme: entry.scheme }] : [];
      });
    }
    return result;
  }
  function createApi(win = window) {
    const nativeWindow = win;
    if (typeof nativeWindow.acquireVsCodeApi === "function") return createNativeApi(win, nativeWindow.acquireVsCodeApi());
    return createBrowserApi(win);
  }
  function createBrowserApi(win) {
    const t = translator(win.document);
    return {
      native: false,
      windowedHistory: true,
      async request(method, path, body) {
        assertApiPath(path);
        const response = await win.fetch(path, {
          method,
          credentials: "same-origin",
          redirect: "error",
          ...method === "PATCH" && path === "/api/me/position" ? { keepalive: true } : {},
          headers: { Accept: "application/json", ...body === void 0 ? {} : { "Content-Type": "application/json" } },
          ...body === void 0 ? {} : { body: JSON.stringify(body) }
        });
        const data = await response.json();
        if (!response.ok) throw new ApiError(
          typeof data.error === "string" ? data.error : t`Richiesta non riuscita (${response.status}).`,
          response.status,
          typeof data.code === "string" ? data.code : void 0
        );
        return data;
      },
      async downloadFile(path, name) {
        if (!isDeliveryDownload(path)) throw new Error(t("Percorso di download non valido."));
        const response = await win.fetch(path, { credentials: "same-origin", redirect: "error" });
        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new ApiError(typeof error.error === "string" ? error.error : t("Download non riuscito."), response.status);
        }
        const data = await downloadBytes(response);
        const url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
        const link = win.document.createElement("a");
        link.href = url;
        link.download = downloadFilename(name);
        win.document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1e3);
      },
      subscribe(onEvent, onState) {
        let lastEventId = 0;
        let closed = false;
        const source = new win.EventSource("/api/events");
        source.onopen = () => onState?.(true);
        source.onerror = () => {
          if (!closed) onState?.(false);
        };
        source.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data);
            if (!parsed || typeof parsed.type !== "string" || !Number.isSafeInteger(parsed.id)) return;
            if (parsed.id <= lastEventId && parsed.id !== 0) return;
            if (parsed.id > 0) lastEventId = parsed.id;
            onEvent(parsed);
          } catch {
          }
        };
        return () => {
          closed = true;
          source.close();
        };
      }
    };
  }
  function createNativeApi(win, host) {
    const t = translator(win.document);
    let sequence2 = 0;
    const requests = /* @__PURE__ */ new Map();
    const events = /* @__PURE__ */ new Set();
    const selections = /* @__PURE__ */ new Set();
    const configured = /* @__PURE__ */ new Set();
    const states = /* @__PURE__ */ new Set();
    const hosts = /* @__PURE__ */ new Set();
    let hostContext;
    let saving;
    const listener = (message) => {
      const value = message.data;
      if (!value || typeof value !== "object") return;
      if (value.type === "api.result" && typeof value.id === "string") {
        const pending = requests.get(value.id);
        if (!pending) return;
        requests.delete(value.id);
        clearTimeout(pending.timeout);
        if (value.ok) pending.resolve(value.data);
        else pending.reject(new ApiError(value.data?.error ?? value.error ?? t("Richiesta non riuscita."), Number(value.status) || 500, value.data?.code));
      } else if (value.type === "event" && value.event && typeof value.event.type === "string") {
        for (const handler of events) handler(value.event);
        for (const handler of states) handler(true);
      } else if (value.type === "configured") {
        for (const handler of configured) handler();
      } else if (value.type === "selection" && typeof value.name === "string" && typeof value.content === "string") {
        for (const handler of selections) handler({ name: value.name, content: value.content });
      } else if (value.type === "connection" && typeof value.connected === "boolean") {
        for (const handler of states) handler(value.connected);
      } else if (value.type === "host-context") {
        const context = editorHostContext(value);
        if (!context) return;
        hostContext = context;
        for (const handler of hosts) handler(context);
      } else if (value.type === "savedFile" && saving) {
        const pending = saving;
        saving = void 0;
        if (value.ok) pending.resolve();
        else pending.reject(new Error(value.error ?? t("Esportazione non riuscita.")));
      }
    };
    win.addEventListener("message", listener);
    function hostRequest(message) {
      const id = `ui-${++sequence2}`;
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          requests.delete(id);
          reject(new ApiError(t("Il server non ha risposto in tempo. Verifica lo stato prima di ripetere un\u2019operazione."), 504, "timeout"));
        }, gatewayTimeoutMs(message.method, message.path));
        requests.set(id, { resolve: (value) => resolve(value), reject, timeout });
        host.postMessage({ ...message, id });
      });
    }
    return {
      native: true,
      windowedHistory: true,
      getLanguage() {
        const language = host.getState?.()?.language;
        return language === "it" || language === "en" ? language : void 0;
      },
      saveLanguage(language) {
        host.setState?.({ ...host.getState?.(), language });
      },
      request(method, path, body) {
        assertApiPath(path);
        return hostRequest({ type: "api", method, path, ...body === void 0 ? {} : { body } });
      },
      downloadFile(path, name) {
        if (!isDeliveryDownload(path)) return Promise.reject(new Error(t("Percorso di download non valido.")));
        return hostRequest({ type: "downloadFile", path, name });
      },
      subscribe(onEvent, onState) {
        events.add(onEvent);
        if (onState) states.add(onState);
        host.postMessage({ type: "subscribe" });
        return () => {
          events.delete(onEvent);
          if (onState) states.delete(onState);
          if (!events.size) host.postMessage({ type: "unsubscribe" });
        };
      },
      configure: () => host.postMessage({ type: "configure" }),
      attachSelection: () => host.postMessage({ type: "attachSelection" }),
      openAuth: (url) => host.postMessage({ type: "openAuth", url }),
      openCockpit: (path) => host.postMessage({ type: "openCockpit", path }),
      downloadCopilotConfig: () => host.postMessage({ type: "downloadCopilotConfig" }),
      copyText: (text) => host.postMessage({ type: "copyText", text }),
      openDiff: (text) => host.postMessage({ type: "openDiff", text }),
      openExtensions: () => host.postMessage({ type: "openExtensions" }),
      ideSurfaces: () => hostRequest({ type: "ideSurfaces" }),
      openIdeSurface: (surface) => hostRequest({ type: "openIdeSurface", surface }),
      openControlRoom: (context) => hostRequest({ type: "openControlRoom", context }),
      editorFolder: (interactive = true) => hostRequest({ type: "editorFolder", interactive }),
      chooseEditorFolder: () => hostRequest({ type: "chooseEditorFolder" }),
      openProjectFolder: (projectId) => hostRequest({ type: "openProjectFolder", projectId }),
      importSshConfig: () => hostRequest({ type: "importSshConfig" }),
      saveFile(name, content2, mime) {
        if (saving) return Promise.reject(new Error(t("Completa prima l\u2019esportazione in corso.")));
        return new Promise((resolve, reject) => {
          saving = { resolve, reject };
          host.postMessage({ type: "saveFile", name, content: content2, mime });
        });
      },
      onSelection(handler) {
        selections.add(handler);
        return () => selections.delete(handler);
      },
      onConfigured(handler) {
        configured.add(handler);
        return () => configured.delete(handler);
      },
      onHost(handler) {
        hosts.add(handler);
        if (hostContext) handler(hostContext);
        else host.postMessage({ type: "host-context" });
        return () => hosts.delete(handler);
      },
      dispose() {
        win.removeEventListener("message", listener);
        for (const request of requests.values()) {
          clearTimeout(request.timeout);
          request.reject(new ApiError(t("La vista \xE8 stata chiusa."), 499, "closed"));
        }
        requests.clear();
        events.clear();
        selections.clear();
        states.clear();
        configured.clear();
        hosts.clear();
        saving?.reject(new Error(t("La vista \xE8 stata chiusa.")));
        saving = void 0;
        host.postMessage({ type: "unsubscribe" });
      }
    };
  }
  function assertApiPath(path) {
    if (!path.startsWith("/api/") || path.startsWith("//") || path.includes("\\") || /[\u0000-\u001f]/.test(path)) throw new Error("Percorso API non valido.");
  }

  // src/shared/account-routing-policy.ts
  function quotaWindowLabel(window2, language) {
    const period = window2.windowMinutes === 300 ? language === "it" ? "5 ore" : "5 hours" : window2.windowMinutes === 10080 ? language === "it" ? "1 settimana" : "1 week" : void 0;
    if (!period) return window2.label;
    const suffix = window2.windowName && ` \xB7 ${window2.windowName}`;
    const group = suffix && window2.label.endsWith(suffix) ? window2.label.slice(0, -suffix.length) : window2.bucketId;
    return group ? `${group} \xB7 ${period}` : period;
  }
  function routeQuotaSignal(account, route, at = Date.now()) {
    const quota = account.quota;
    const observed = Date.parse(quota?.observedAt ?? "");
    const fresh = Number.isFinite(observed) && at >= observed && at - observed <= 3e5;
    const reserve = route.accountRouting?.reservePercent ?? 0;
    const amount = (remaining, unit, source) => ({ source, remaining, unit, blocked: remaining <= (unit === "percent" ? reserve : 0) });
    if (quota) {
      if (Date.parse(quota.cooldownUntil ?? "") > at) return { source: "observed", blocked: true };
      const liveWindows = (quota.windows ?? []).filter((w) => w.usedPercent !== void 0 && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100 && (!w.resetAt || Date.parse(w.resetAt) > at));
      const freshWindows = liveWindows.filter((window2) => {
        const timestamp = Date.parse(window2.observedAt ?? quota.observedAt);
        return Number.isFinite(timestamp) && timestamp <= at && at - timestamp <= 3e5;
      });
      if (liveWindows.some((w) => w.usedPercent === 100 && (freshWindows.includes(w) || !!w.resetAt))) return amount(0, "percent", "observed");
      const counters = [
        { remaining: quota.remainingRequests, unit: "requests", reset: quota.requestResetAt ?? quota.resetAt },
        { remaining: quota.remainingTokens, unit: "tokens", reset: quota.tokenResetAt ?? quota.resetAt },
        { remaining: quota.remainingProjectTokens, unit: "tokens", reset: quota.projectTokenResetAt ?? quota.resetAt }
      ].filter((counter) => counter.remaining !== void 0 && Number.isFinite(counter.remaining) && counter.remaining >= 0 && (!counter.reset || Date.parse(counter.reset) > at));
      for (const counter of counters)
        if (counter.remaining === 0 && (fresh || counter.reset && Date.parse(counter.reset) > at)) return amount(0, counter.unit, "observed");
      if (freshWindows.length) return amount(Math.min(...freshWindows.map((w) => 100 - w.usedPercent)), "percent", "observed");
      if (fresh) {
        const requests = counters.find((counter) => counter.unit === "requests");
        if (requests) return amount(requests.remaining, "requests", "observed");
        const tokens = counters.filter((counter) => counter.unit === "tokens");
        if (tokens.length) return amount(Math.min(...tokens.map((counter) => counter.remaining)), "tokens", "observed");
      }
    }
    if (account.status === "cooldown" && !quota?.cooldownUntil) return { source: "unknown", blocked: true };
    const estimate = route.accountRouting?.estimate;
    if (estimate && Number.isFinite(estimate.remainingPercent) && estimate.remainingPercent >= 0 && estimate.remainingPercent <= 100 && Date.parse(estimate.validUntil) > at)
      return amount(estimate.remainingPercent, "percent", "manual");
    return { source: "unknown", blocked: false };
  }

  // web/markdown.ts
  function renderMarkdown(document2, text) {
    const fragment = document2.createDocumentFragment();
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (line.startsWith("```")) {
        const language = line.slice(3).trim();
        const body2 = [];
        index++;
        while (index < lines.length && !lines[index].startsWith("```")) body2.push(lines[index++]);
        if (index < lines.length) index++;
        const pre = document2.createElement("pre");
        const code = document2.createElement("code");
        if (/^[a-z0-9+-]{1,25}$/i.test(language)) code.dataset.language = language;
        code.textContent = body2.join("\n");
        pre.append(code);
        fragment.append(pre);
        continue;
      }
      if (!line.trim()) {
        index++;
        continue;
      }
      const heading = /^(#{1,4})\s+(.+)$/.exec(line);
      if (heading) {
        const element = document2.createElement(`h${Math.min(4, heading[1].length + 1)}`);
        inline(document2, element, heading[2]);
        fragment.append(element);
        index++;
        continue;
      }
      const list = /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(line);
      if (list) {
        const ordered = /^\d/.test(line);
        const element = document2.createElement(ordered ? "ol" : "ul");
        while (index < lines.length) {
          const match = /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(lines[index]);
          if (!match) break;
          const item = document2.createElement("li");
          inline(document2, item, match[1]);
          element.append(item);
          index++;
        }
        fragment.append(element);
        continue;
      }
      if (line.startsWith("> ")) {
        const quote = document2.createElement("blockquote");
        inline(document2, quote, line.slice(2));
        fragment.append(quote);
        index++;
        continue;
      }
      const paragraph = document2.createElement("p");
      const body = [line];
      index++;
      while (index < lines.length && lines[index].trim() && !/^(?:```|#{1,4}\s|>\s|[-*+]\s|\d+[.)]\s)/.test(lines[index])) body.push(lines[index++]);
      inline(document2, paragraph, body.join("\n"));
      fragment.append(paragraph);
    }
    return fragment;
  }
  function inline(document2, parent, text) {
    const expression = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)]+\))/g;
    let previous = 0;
    let match;
    while (match = expression.exec(text)) {
      parent.append(document2.createTextNode(text.slice(previous, match.index)));
      const token = match[0];
      if (token.startsWith("`")) {
        const code = document2.createElement("code");
        code.textContent = token.slice(1, -1);
        parent.append(code);
      } else if (token.startsWith("**")) {
        const strong = document2.createElement("strong");
        strong.textContent = token.slice(2, -2);
        parent.append(strong);
      } else {
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
        try {
          const url = new URL(link[2]);
          if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Unsafe URL");
          const anchor = document2.createElement("a");
          anchor.textContent = link[1];
          anchor.href = url.href;
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
          parent.append(anchor);
        } catch {
          parent.append(document2.createTextNode(token));
        }
      }
      previous = expression.lastIndex;
    }
    parent.append(document2.createTextNode(text.slice(previous)));
  }

  // web/activity.ts
  var working = /* @__PURE__ */ new Set(["planning", "executing", "reviewing", "verifying", "deploying"]);
  var phases = {
    queued: "In attesa di risorse",
    planning: "Organizza il lavoro",
    executing: "Attivit\xE0 in esecuzione",
    reviewing: "Revisione del risultato",
    verifying: "Verifiche in corso",
    deploying: "Rilascio in corso",
    awaiting_release: "Consegna pronta",
    succeeded: "Attivit\xE0 completata",
    failed: "Serve un intervento",
    paused: "Attivit\xE0 in pausa",
    interrupted: "Attivit\xE0 interrotta",
    cancelled: "Attivit\xE0 annullata"
  };
  function activityView(document2, data, options) {
    const t = translator(document2);
    const create = (tag, className = "", text) => {
      const element = document2.createElement(tag);
      element.className = className;
      if (text !== void 0) element.textContent = text;
      return element;
    };
    const run = options.run;
    const waiting = !!run?.phase.startsWith("Attesa modello") && !run.tasks.some((task) => task.status === "running");
    const active = !!run && working.has(run.status) && !waiting;
    const sources = new Set(run?.tasks.flatMap((task) => task.context?.sources.filter((source) => source.included).map((source) => source.id) ?? []) ?? []);
    const memories = data.memories.filter((memory) => memory.projectId === options.project?.id && memory.status === "approved").length;
    const files = data.artifacts.filter((artifact) => artifact.projectId === options.project?.id && artifact.kind === "attachment").length;
    const running = run?.tasks.filter((task) => task.status === "running").length ?? 0;
    const done = run?.tasks.filter((task) => task.status === "succeeded").length ?? 0;
    const evidence = data.evidence.filter((item) => item.runId === run?.id);
    const runningTasks = run?.tasks.filter((task) => task.status === "running") ?? [];
    const usedRoutes = [...new Set(runningTasks.filter((task) => task.routeId !== "service" && !["tester", "release"].includes(task.role)).map((task) => task.routeId))];
    const serviceWork = options.serviceReply || runningTasks.length > 0 && usedRoutes.length === 0;
    const modelLabels = usedRoutes.map((id) => data.models.find((model) => model.id === id)?.label ?? t("Modello precedente"));
    const title = run?.mode === "chat" && run.status === "succeeded" ? t("Risposta ricevuta") : waiting ? run.phase : run ? phases[run.status] ? t(phases[run.status]) : run.phase : t("Il tuo sistema, pronto a lavorare");
    const section = create("section", `hud-activity ${options.expanded ? "expanded" : ""}${!options.expanded && run?.mode === "chat" ? " direct" : ""}`);
    section.dataset.activityKey = run?.id ?? "idle:" + (options.project?.id ?? "");
    section.dataset.phase = waiting ? "queued" : run?.status ?? "idle";
    section.setAttribute("aria-label", t("Flusso osservato di contesto, orchestratore, modelli, agenti ed evidenze"));
    const head = create("header", "hud-section-head");
    const caption = create("span", "hud-section-label", document2.documentElement.lang === "en" ? "ACTIVITY" : "ATTIVIT\xC0");
    const state = create("span", "hud-phase", title);
    state.prepend(create("i", `status-dot ${active ? "active" : run?.status === "failed" ? "error" : ""}`));
    head.append(caption, state);
    if (!options.expanded && run?.mode === "chat") {
      const compact = create("div", "activity-compact");
      compact.append(state);
      const model = create("button", "activity-compact-model", serviceWork ? t("Nessuna inferenza") : modelLabels[0] ?? options.routeLabel ?? t("Scegli un modello"));
      model.type = "button";
      model.dataset.activityNode = "models";
      model.addEventListener("click", () => options.onSelect("models"));
      compact.append(model);
      section.append(compact);
      return section;
    }
    const flow = create("div", "activity-flow");
    const nodes = [
      { id: "knowledge", index: "01", label: "KNOWLEDGE", value: sources.size ? t`${sources.size} fonti incluse` : t`${memories + files} risorse`, detail: t`${memories} metodi · ${files} documenti`, state: sources.size ? "linked" : "", glyph: "\u25A4" },
      { id: "orchestrator", index: "02", label: t("ORCHESTRATORE"), value: options.serviceReply ? t("Risposta del servizio") : waiting ? t("Attende una risorsa") : run ? run.mode === "chat" ? t("Risposta diretta") : t("Coordina la squadra") : t("In ascolto"), detail: title, state: active ? "live" : waiting || run?.status === "queued" ? "waiting" : "", glyph: "\u25C8" },
      { id: "models", index: "03", label: t("INFERENZA"), value: serviceWork ? t("Nessuna inferenza") : modelLabels[0] ?? options.routeLabel ?? t("Scegli un modello"), detail: serviceWork ? "Coordinator" : modelLabels.length > 1 ? t`${modelLabels.length} modelli coinvolti` : t("Modello e account selezionati"), state: "", glyph: "\u2B21" },
      { id: "team", index: "04", label: t("AGENTI"), value: running ? t`${running} al lavoro` : run?.tasks.length ? t`${done}/${run.tasks.length} completati` : t("Su richiesta"), detail: run?.mode === "chat" ? t("Chat diretta, senza pianificazione") : t("Dipendenze e controllo dei task"), state: active && running ? "live" : "", glyph: "\u2318" },
      { id: "evidence", index: "05", label: t("EVIDENZE"), value: evidence.length ? t`${evidence.filter((item) => item.ok).length}/${evidence.length} positive` : t("Nessuna verifica"), detail: run?.releasedAt ? t("Rilascio registrato") : t("Test, review e risultati reali"), state: run?.status === "verifying" || run?.status === "deploying" ? "live" : "", glyph: "\u2713" }
    ];
    for (const node of nodes) {
      const button = create("button", `activity-node ${node.state}`);
      button.type = "button";
      button.dataset.activityNode = node.id;
      const label = create("span", "activity-node-label", node.label);
      label.prepend(create("span", "activity-index", node.index));
      const symbol = create("span", "activity-glyph", node.glyph);
      symbol.setAttribute("aria-hidden", "true");
      const copy = create("span", "activity-copy");
      copy.append(create("strong", "", node.value), create("small", "", node.detail));
      button.append(label, symbol, copy);
      button.addEventListener("click", () => options.onSelect(node.id));
      flow.append(button);
    }
    const footer = create("footer", "activity-caption");
    footer.append(create("span", "", data.demo ? t("DATI DI ESEMPIO") : t("STATO OSSERVATO DAL COORDINATOR")), create("span", "", run ? `RUN ${run.id.slice(-8).toUpperCase()}` : t("L\u2019attivit\xE0 compare quando avvii una richiesta")));
    if (options.expanded) section.append(head, flow, footer);
    else {
      const details = create("details", "activity-disclosure");
      details.open = options.detailsOpen === true;
      const summary = create("summary", "activity-compact");
      summary.dataset.activityToggle = "true";
      summary.append(state);
      if (running) summary.append(create("span", "", document2.documentElement.lang === "en" ? `${running} active agents` : `${running} agenti al lavoro`));
      summary.append(create("span", "activity-compact-model", serviceWork ? t("Nessuna inferenza") : modelLabels[0] ?? options.routeLabel ?? t("Scegli un modello")));
      details.append(summary, flow, footer);
      details.addEventListener("toggle", () => {
        if (details.isConnected) options.onDetailsToggle?.(details.open);
      });
      section.append(details);
    }
    return section;
  }

  // web/provider-access.ts
  function providerAccessNotice(doc, provider, account) {
    const policy = account?.accessPolicy, issue = account?.accessIssue, en = doc.documentElement.lang === "en";
    if (provider.kind !== "antigravity" && !issue && (!policy || policy.permissions.orchestrate && policy.permissions.rotate)) return;
    const root = doc.createElement("div");
    root.className = "provider-access-note";
    root.dataset.providerAccess = issue?.kind ?? policy?.authKind ?? "unknown";
    const title = doc.createElement("strong");
    title.textContent = issue ? en ? "Provider access needs attention" : "Accesso al provider da verificare" : provider.kind === "antigravity" && !policy?.permissions.orchestrate ? en ? "Personal Antigravity \xB7 fixed account" : "Antigravity personale \xB7 account fisso" : en ? "Provider access policy" : "Regole di accesso del provider";
    const text = doc.createElement("p");
    text.textContent = issue?.message ?? policy?.reason ?? (en ? "Uses the official runtime and sign-in. Consumer accounts are not included in automatic rotation or team pools. A successful sign-in does not attest permission for external orchestration." : "Usa runtime e accesso ufficiali. Gli account personali non entrano nella rotazione automatica o nei pool del team. Il login riuscito non attesta il permesso per orchestrazione esterna.");
    root.append(title, text);
    if (provider.kind === "antigravity") {
      const hint = doc.createElement("p");
      hint.textContent = en ? "For shared orchestration, configure Gemini API or another authorized inference provider." : "Per l\u2019orchestrazione condivisa configura Gemini API o un altro provider di inferenza autorizzato.";
      const link = doc.createElement("a");
      link.href = "https://antigravity.google/docs/faq";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = en ? "Google usage conditions" : "Condizioni di utilizzo Google";
      root.append(hint, link);
    }
    return root;
  }

  // web/readiness.ts
  function readinessLabel(value) {
    if (!value) return "Capacit\xE0 da verificare";
    return { catalog: "Catalogo verificato \xB7 risposta da provare", chat: "Risposta verificata", tools: "Risposta e strumenti verificati", unavailable: "Collegamento da riparare", unknown: "Capacit\xE0 da verificare" }[value.stage];
  }
  function readinessElement(document2, value) {
    const t = translator(document2);
    const details = document2.createElement("details");
    details.className = "connection-readiness";
    const summary = document2.createElement("summary");
    summary.textContent = t(readinessLabel(value));
    details.append(summary);
    const labels2 = { reachability: "Servizio", identity: "Accesso", catalog: "Catalogo", chat: "Risposta", tools: "Strumenti", cancellation: "Arresto del lavoro remoto", metrics: "Metriche", readOnly: "Sola lettura" };
    const status = { verified: "Verificato", declared: "Dichiarato", unknown: "Da verificare", unavailable: "Non disponibile", failed: "Non riuscito" };
    for (const [key, check] of Object.entries(value.checks)) {
      const row = document2.createElement("div");
      row.className = "readiness-check";
      row.dataset.state = check.state;
      const title = document2.createElement("strong");
      title.textContent = t(labels2[key]);
      const state = document2.createElement("span");
      state.textContent = t(status[check.state]);
      const detail = document2.createElement("small");
      detail.textContent = t(check.detail) + (check.observedAt ? ` \xB7 ${new Date(check.observedAt).toLocaleString(document2.documentElement.lang || "it")}` : "");
      row.append(title, state, detail);
      details.append(row);
    }
    return details;
  }

  // web/connections.ts
  function mountConnectionWizard(options) {
    const { body, dialog, api, data } = options, document2 = body.ownerDocument;
    const t = translator(document2);
    const english = document2.documentElement.lang === "en";
    const presets = [
      { id: "codex", label: "Codex", detail: t("Accedi con il tuo account"), mark: ">_", url: "" },
      { id: "antigravity", label: "Antigravity", detail: t("Collega la CLI ufficiale"), mark: "A", url: "" },
      { id: "openai", label: "OpenAI API", detail: t("Basta la tua API key"), mark: "OAI", url: "https://api.openai.com/v1" },
      { id: "gemini", label: "Gemini API", detail: t("Basta la tua API key"), mark: "\u2726", url: "https://generativelanguage.googleapis.com/v1beta" },
      { id: "anthropic", label: "Claude API", detail: t("Chiave Claude Console"), mark: "CL", url: "https://api.anthropic.com/v1" },
      { id: "ollama", label: "Ollama", detail: t("Modelli sulla tua rete"), mark: "OL", url: "http://127.0.0.1:11434" },
      { id: "lmstudio", label: "LM Studio", detail: t("Modelli sulla tua rete"), mark: "LM", url: "http://127.0.0.1:1234/v1" },
      { id: "gemrouter", label: "GemRouter", detail: t("Un altro fornitore di inferenza"), mark: "GR", url: "" },
      { id: "custom", label: t("Altro endpoint"), detail: t("API compatibile OpenAI"), mark: "API", url: "" }
    ];
    const message = (error2) => error2 instanceof Error ? error2.message : t("Collegamento non riuscito.");
    const operator = ["admin", "operator"].includes(data.user.role);
    const element = (tag, className = "", text) => {
      const node = document2.createElement(tag);
      node.className = className;
      if (text !== void 0) node.textContent = text;
      return node;
    };
    const input = (type, placeholder = "") => {
      const node = element("input");
      node.type = type;
      node.placeholder = placeholder;
      return node;
    };
    const field = (label, control, help) => {
      const wrapper = element("label", "form-field");
      wrapper.append(element("span", "field-label", label), control);
      if (help) wrapper.append(element("span", "fine-print", help));
      return wrapper;
    };
    const form = element("form", "connection-wizard");
    body.append(form);
    const choice = element("select", "provider-select");
    choice.setAttribute("aria-label", t("Servizio da collegare"));
    for (const provider of data.providers.filter((item) => operator || !["codex", "antigravity"].includes(item.kind))) {
      const option = element("option", "", t`${provider.label} · altro account`);
      option.value = `existing:${provider.id}`;
      choice.append(option);
    }
    if (operator) for (const preset of presets) {
      const option = element("option", "", preset.label);
      option.value = preset.id;
      choice.append(option);
    }
    const choices = element("div", "provider-tiles");
    choices.setAttribute("aria-label", t("Scegli il provider"));
    if (operator) for (const preset of presets) {
      const button = element("button", "provider-tile");
      button.type = "button";
      button.dataset.preset = preset.id;
      const copy = element("span");
      copy.append(element("strong", "", preset.label), element("small", "", preset.detail));
      button.append(element("span", "provider-mark", preset.mark), copy);
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        choice.value = preset.id;
        apply();
      });
      choices.append(button);
    }
    choice.value = options.existing ? `existing:${options.existing.id}` : operator ? "codex" : choice.options[0]?.value ?? "";
    const selected = element("div", "connect-selected");
    const existingChoices = element("details", "advanced existing-connections");
    existingChoices.append(element("summary", "", t("Usa una connessione gi\xE0 configurata")), field(t("Connessione"), choice));
    existingChoices.open = !!options.existing || !operator;
    if (!data.providers.length && operator) existingChoices.hidden = true;
    form.append(element("p", "wizard-step", t("Scegli la connessione")), choices, existingChoices, selected);
    const detection = element("div", "connection-detection");
    const detect = element("button", "button subtle full", t("Rileva servizi locali e configurati"));
    detect.type = "button";
    const detected = element("div", "detected-services");
    detected.setAttribute("aria-live", "polite");
    if (operator) {
      detection.append(detect, detected);
      selected.before(detection);
    }
    const url = input("url", "http://macchina:porta/v1");
    url.setAttribute("aria-label", t("Indirizzo del servizio"));
    const urlField = field(t("Indirizzo del servizio"), url, t("Raggiungibile dal coordinator yed1z, anche quando usi VS Code."));
    const secret = input("password", t("Incolla la API key"));
    secret.autocomplete = "off";
    secret.setAttribute("aria-label", "API key");
    const requestSecret = input("checkbox");
    requestSecret.checked = api.native;
    const secretField = api.native ? field("API key", requestSecret, t("Richiedi la chiave nella finestra protetta di VS Code.")) : field(t("API key, se richiesta"), secret, t("Salvata in forma cifrata sul coordinator."));
    const accountLabel = input("text", t("Personale, Lavoro, Account 2\u2026"));
    accountLabel.maxLength = 80;
    const quotaDomain = input("text", t("Es. Team API"));
    quotaDomain.maxLength = 120;
    const providerLabel = input("text");
    providerLabel.maxLength = 120;
    const modelIds = input("text", t("modello-a, modello-b"));
    const shared = input("checkbox");
    const advanced = element("details", "advanced connect-advanced");
    advanced.append(element("summary", "", t("Personalizza nome, modelli e risorse")));
    const accountField = field(t("Nome account facoltativo"), accountLabel, t("Se lo lasci vuoto viene creato un nome automatico."));
    advanced.append(field(t("Nome connessione"), providerLabel), field(t("ID modelli manuali, facoltativi"), modelIds, t("Solo per servizi senza discovery. Gli ID restano dichiarati e non verificati.")));
    if (operator) advanced.append(field(t("Dominio quota condiviso"), quotaDomain, t("Usa lo stesso nome solo per credenziali con quota condivisa confermata dal provider.")));
    const nodeChecks = element("div", "resource-checkboxes");
    const groupChecks = element("div", "resource-checkboxes");
    for (const node of data.nodes) {
      const check = input("checkbox");
      check.value = node.id;
      nodeChecks.append(field(node.label, check));
    }
    for (const group of data.resourceGroups) {
      const check = input("checkbox");
      check.value = group.id;
      groupChecks.append(field(group.label, check));
    }
    if (operator) advanced.append(field(t("Account condiviso con gli utenti autorizzati"), shared), element("p", "fine-print", t("Nodi di inferenza")), nodeChecks, element("p", "fine-print", t("Risorse esclusive da prenotare")), groupChecks);
    const error = element("p", "form-error");
    error.hidden = true;
    error.setAttribute("role", "alert");
    const progress = element("div", "connection-progress");
    progress.hidden = true;
    progress.setAttribute("role", "status");
    const resultPanel = element("section", "connection-result");
    resultPanel.hidden = true;
    resultPanel.setAttribute("aria-live", "polite");
    const submit = element("button", "button primary full", t("Continua"));
    submit.type = "submit";
    form.append(accountField, urlField, secretField, advanced, progress, resultPanel, error, submit);
    let requestId = newId(), accountId, providerId, pending = false, detecting = false, generation = 0, nodesChanged = false, groupsChanged = false, domainChanged = false;
    const current = (attempt) => dialog.isConnected && dialog.open && generation === attempt;
    dialog.addEventListener("close", () => {
      generation++;
    });
    nodeChecks.addEventListener("change", () => {
      nodesChanged = true;
    });
    groupChecks.addEventListener("change", () => {
      groupsChanged = true;
    });
    quotaDomain.addEventListener("input", () => {
      domainChanged = true;
    });
    function apply() {
      submit.hidden = false;
      if (pending) return;
      generation++;
      nodesChanged = false;
      groupsChanged = false;
      domainChanged = false;
      detected.replaceChildren();
      const existing = data.providers.find((provider) => choice.value === `existing:${provider.id}`);
      const preset = presets.find((preset2) => preset2.id === choice.value);
      const kind = existing?.kind ?? choice.value, native = ["codex", "antigravity"].includes(kind);
      const repairing = existing && existing.id === options.existingAccount?.providerId ? options.existingAccount : void 0;
      requestId = newId();
      accountId = repairing?.id;
      providerId = existing?.id;
      secret.value = "";
      resultPanel.hidden = true;
      error.hidden = true;
      for (const tile of choices.querySelectorAll("[data-preset]")) {
        const active = tile.dataset.preset === choice.value;
        tile.classList.toggle("selected", active);
        tile.setAttribute("aria-pressed", String(active));
      }
      selected.replaceChildren(element("strong", "", repairing ? `${existing.label} \xB7 ${repairing.label}` : existing?.label ?? preset?.label ?? t("Scegli un servizio")), element("p", "", kind === "codex" ? t("Usa il login ufficiale. Non servono URL o API key.") : kind === "antigravity" ? t("Verifichiamo la CLI e il profilo sul coordinator. Se serve il login, qui troverai il comando ufficiale.") : repairing ? t("Puoi verificare la chiave salvata o inserirne una nuova per questo account.") : t("Il coordinator verifica la connessione e legge il catalogo.")));
      const accessNote = providerAccessNotice(document2, { kind: kind === "antigravity" ? "antigravity" : kind === "codex" ? "codex" : "openai-compatible" }, repairing);
      if (accessNote) selected.append(element("p", "fine-print", english ? "Personal chat \xB7 fixed account" : "Chat personale \xB7 account fisso"));
      url.value = existing?.baseUrl ?? preset?.url ?? "";
      url.required = !native && !existing;
      urlField.hidden = native || !!existing || ["openai", "gemini", "anthropic"].includes(choice.value);
      secretField.hidden = native;
      shared.disabled = native;
      shared.checked = !native && repairing?.shared === true;
      if (api.native) requestSecret.checked = !repairing;
      nodeChecks.hidden = native || !!existing;
      groupChecks.hidden = native || !!existing;
      for (const check of nodeChecks.querySelectorAll("input")) check.checked = existing?.nodeIds.includes(check.value) ?? false;
      for (const check of groupChecks.querySelectorAll("input")) check.checked = existing?.resourceGroupIds.includes(check.value) ?? false;
      modelIds.closest("label").hidden = native;
      providerLabel.disabled = !!existing;
      providerLabel.value = existing?.label ?? preset?.label ?? "";
      accountLabel.value = repairing?.label ?? "";
      accountField.querySelector(".fine-print").textContent = kind === "antigravity" ? english ? "Leave blank to use the name from your Google sign-in." : "Lascia vuoto per usare il nome suggerito dal login Google." : t("Se lo lasci vuoto viene creato un nome automatico.");
      quotaDomain.value = repairing?.quotaDomain ?? "";
      quotaDomain.closest("label").hidden = kind === "antigravity";
      const fixedNative = native && !!options.existing;
      advanced.hidden = native;
      choices.hidden = !!repairing || fixedNative;
      existingChoices.hidden = !!repairing || fixedNative || !data.providers.length && operator;
      detection.hidden = !!repairing || fixedNative;
      form.querySelector(".wizard-step").hidden = choices.hidden && existingChoices.hidden;
      if (native && !repairing) {
        selected.querySelector("p").textContent = english ? "A separate local profile will open the official sign-in for this account." : "Un profilo separato avvier\xE0 l\u2019accesso ufficiale per questo account.";
      }
      submit.textContent = repairing ? t("Verifica account") : kind === "codex" ? t("Accedi con Codex") : kind === "antigravity" ? t("Accedi con Google") : t("Collega e trova modelli");
      submit.disabled = !choice.value;
    }
    choice.addEventListener("change", apply);
    apply();
    url.addEventListener("input", () => {
      if (pending) return;
      generation++;
      requestId = newId();
      accountId = void 0;
      providerId = data.providers.find((provider) => choice.value === `existing:${provider.id}`)?.id;
      resultPanel.hidden = true;
    });
    detect.addEventListener("click", () => {
      if (pending || detecting) return;
      detecting = true;
      const attempt = generation;
      detect.disabled = true;
      detected.replaceChildren(element("p", "fine-print", t("Verifico gli indirizzi locali noti e le connessioni configurate dal coordinator\u2026")));
      void api.request("POST", "/api/connections/detect", {}).then((result) => {
        if (!current(attempt) || pending) return;
        detected.replaceChildren(element("p", "fine-print", result.scope));
        for (const candidate of result.candidates.filter((candidate2) => candidate2.status !== "unavailable")) {
          const button = element("button", "detected-service");
          button.type = "button";
          button.append(element("strong", "", candidate.label), element("span", "", candidate.message), element("small", "", candidate.baseUrl));
          button.addEventListener("click", () => {
            if (pending) return;
            choice.value = candidate.providerId && data.providers.some((provider) => provider.id === candidate.providerId) ? `existing:${candidate.providerId}` : candidate.preset;
            apply();
            url.value = candidate.baseUrl;
            selected.scrollIntoView?.({ block: "nearest" });
          });
          detected.append(button);
        }
        if (!result.candidates.some((candidate) => candidate.status !== "unavailable")) detected.append(element("p", "fine-print", t("Nessun servizio rilevato. Puoi inserire l\u2019indirizzo del tuo nodo scegliendo un provider locale.")));
        const unavailable = result.candidates.filter((candidate) => candidate.status === "unavailable");
        if (unavailable.length) {
          const details = element("details", "advanced");
          details.append(element("summary", "", t("Servizi da verificare")));
          for (const candidate of unavailable) details.append(element("p", "fine-print", `${candidate.label} \xB7 ${candidate.baseUrl} \xB7 ${candidate.message}`));
          detected.append(details);
        }
      }).catch((reason) => {
        if (current(attempt) && !pending) detected.replaceChildren(element("p", "fine-print", message(reason)));
      }).finally(() => {
        detecting = false;
        if (dialog.isConnected && dialog.open) detect.disabled = pending;
      });
    });
    async function showResult(result) {
      accountId = result.account.id;
      providerId = result.provider.id;
      resultPanel.replaceChildren();
      resultPanel.hidden = false;
      const success = result.status === "ready" || result.status === "standby";
      resultPanel.classList.toggle("success", success);
      const accessNotice = providerAccessNotice(document2, result.provider, result.account);
      if (accessNotice) resultPanel.append(accessNotice);
      resultPanel.append(element("h3", "", success ? t`${result.models.length} modelli collegati` : t("Completa il collegamento")), element("p", "", result.message));
      for (const warning of result.warnings ?? []) resultPanel.append(element("p", "fine-print", warning));
      if (result.status === "login-required" && result.nextAction?.kind === "login") {
        dialog.close();
        await options.login(result.account.id, result.nextAction);
        return;
      }
      if (result.nextAction?.command) {
        const command = result.nextAction.command;
        const code = element("pre", "connect-command", command);
        code.setAttribute("aria-label", t("Comando da eseguire con l\u2019utente del servizio sul coordinator"));
        resultPanel.append(code);
        const copy = element("button", "button small subtle", t("Copia comando"));
        copy.type = "button";
        copy.addEventListener("click", () => {
          if (api.copyText) api.copyText(command);
          else if (document2.defaultView?.navigator.clipboard) void document2.defaultView.navigator.clipboard.writeText(command);
          else {
            const selection = document2.getSelection();
            const range = document2.createRange();
            range.selectNodeContents(code);
            selection?.removeAllRanges();
            selection?.addRange(range);
          }
        });
        resultPanel.append(copy);
      }
      if (result.nextAction?.docsUrl) {
        try {
          const url2 = new URL(result.nextAction.docsUrl);
          if (url2.protocol === "https:" && !url2.username && !url2.password) {
            const link = element("a", "text-button", t("Istruzioni ufficiali"));
            link.href = url2.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            resultPanel.append(link);
          }
        } catch {
        }
      }
      if (result.models.length) {
        const list = element("div", "connected-models");
        for (const model of result.models) {
          const button = element("button", "connected-model");
          button.type = "button";
          button.dataset.connectedModel = model.id;
          const usable = model.enabled && options.canUse(model, result.provider) && (success || result.status === "unverified");
          button.disabled = !usable;
          button.append(element("span", "", model.label), element("small", "", !usable ? t("Non disponibile per questa chat") : result.status === "unverified" ? t("Dichiarato \xB7 da verificare") : t("Usa nella conversazione")));
          button.addEventListener("click", () => {
            button.disabled = true;
            void options.connected(result, model.id).then(() => dialog.close()).catch((reason) => {
              error.textContent = message(reason);
              error.hidden = false;
              button.disabled = false;
            });
          });
          list.append(button);
        }
        resultPanel.append(list);
        for (const readiness of (result.readiness ?? []).slice(0, 1)) {
          const details = readinessElement(document2, readiness);
          const model = result.models.find((model2) => model2.id === readiness.routeId);
          if (model && !["codex", "antigravity"].includes(result.provider.kind) && model.enabled && options.canUse(model, result.provider)) {
            const verify = element("button", "button small subtle", t`Prova ${model.label}`);
            verify.type = "button";
            verify.title = t("Esegue una breve richiesta: pu\xF2 consumare quota o caricare il modello.");
            verify.addEventListener("click", () => {
              verify.disabled = true;
              verify.textContent = t("Attesa della prova\u2026");
              void api.request("POST", `/api/models/${encodeURIComponent(model.id)}/verify`, {}).then((checked) => {
                if (dialog.isConnected) {
                  details.replaceWith(readinessElement(document2, checked));
                  verify.textContent = t("Prova completata");
                }
              }).catch((reason) => {
                error.textContent = message(reason);
                error.hidden = false;
                verify.textContent = t("Riprova risposta");
              }).finally(() => {
                verify.disabled = false;
              });
            });
            resultPanel.append(details, verify, element("p", "fine-print", t("La prova \xE8 facoltativa e usa la quota di questo account.")));
          } else resultPanel.append(details);
        }
        const done = element("button", "button full", t("Fatto, torna al progetto"));
        done.type = "button";
        done.addEventListener("click", () => {
          done.disabled = true;
          void options.connected(result).then(() => dialog.close()).catch((reason) => {
            error.textContent = message(reason);
            error.hidden = false;
            done.disabled = false;
          });
        });
        resultPanel.append(done);
      }
      submit.hidden = result.status === "quarantined";
      submit.textContent = result.status === "login-required" ? t("Verifica dopo l\u2019accesso") : result.nextAction?.label ?? t("Verifica di nuovo");
      resultPanel.scrollIntoView?.({ block: "nearest" });
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (pending) return;
      pending = true;
      const attempt = generation;
      const controls = Array.from(form.querySelectorAll("input, select, button")).map((control) => ({ control, disabled: control.disabled }));
      for (const { control } of controls) control.disabled = true;
      error.hidden = true;
      progress.hidden = false;
      progress.textContent = ["codex", "antigravity"].includes(choice.value) ? t("Controllo della CLI e dell\u2019accesso in corso\u2026") : t("Verifica della connessione e ricerca dei modelli\u2026");
      for (const button of choices.querySelectorAll("button")) button.disabled = true;
      choice.disabled = true;
      const existing = data.providers.find((provider) => choice.value === `existing:${provider.id}`);
      const preset = existing ? existing.kind === "openai-responses" ? "openai" : ["openai-compatible", "cluster"].includes(existing.kind) ? existing.tag === "gemrouter" ? "gemrouter" : "custom" : existing.kind : choice.value;
      const native = ["codex", "antigravity"].includes(preset);
      const payload = { preset, requestId, ...providerId ? { providerId } : {}, ...accountId ? { accountId } : {}, label: providerLabel.value.trim(), accountLabel: accountLabel.value.trim(), ...!native ? { baseUrl: url.value.trim(), modelIds: modelIds.value.split(",").map((value) => value.trim()).filter(Boolean) } : {}, shared: operator && !native && shared.checked };
      if (!accountId) payload.createAccount = true;
      if (operator && !nodeChecks.hidden && nodesChanged) payload.nodeIds = Array.from(nodeChecks.querySelectorAll("input:checked")).map((input2) => input2.value);
      if (operator && !groupChecks.hidden && groupsChanged) payload.resourceGroupIds = Array.from(groupChecks.querySelectorAll("input:checked")).map((input2) => input2.value);
      if (operator && (domainChanged || quotaDomain.value.trim())) payload.quotaDomain = quotaDomain.value.trim();
      if (!native && api.native && requestSecret.checked) payload.requestSecret = true;
      else if (!native && !api.native && secret.value) payload.secret = secret.value;
      secret.value = "";
      void api.request("POST", "/api/connections", payload).then((result) => current(attempt) ? showResult(result) : void 0).catch((reason) => {
        if (current(attempt)) {
          error.textContent = message(reason);
          error.hidden = false;
        }
      }).finally(() => {
        if (!current(attempt)) return;
        pending = false;
        for (const { control, disabled } of controls) control.disabled = disabled;
        detect.disabled = detecting;
        progress.hidden = true;
      });
    });
  }
  function newId() {
    return globalThis.crypto?.randomUUID?.() ?? `connect-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  // web/appearance.ts
  function localAppearance(win) {
    try {
      const theme = win.localStorage.getItem("theme");
      const crt = win.localStorage.getItem("crt");
      const motion = crt === "false" ? "off" : crt === "true" ? "on" : win.localStorage.getItem("yed1z.motion");
      return {
        ...theme === "dark" || theme === "light" || theme === "system" ? { theme } : {},
        ...motion === "on" || motion === "off" ? { motion } : {}
      };
    } catch {
      return {};
    }
  }
  function storeAppearance(win, appearance) {
    try {
      if (appearance.theme) win.localStorage.setItem("theme", appearance.theme);
      if (appearance.motion) {
        win.localStorage.setItem("crt", String(appearance.motion === "on"));
        win.localStorage.setItem("yed1z.motion", appearance.motion);
      }
    } catch {
    }
  }
  function createAppearance(win, render, native = false) {
    const dark = win.matchMedia?.("(prefers-color-scheme: dark)");
    const reduced = win.matchMedia?.("(prefers-reduced-motion: reduce)");
    let preference = localAppearance(win);
    const apply = () => {
      const body = win.document.body, editorKind = body.dataset.vscodeThemeKind;
      const editorTheme = native ? editorKind === "vscode-light" || editorKind === "vscode-high-contrast-light" || body.classList.contains("vscode-light") || body.classList.contains("vscode-high-contrast-light") ? "light" : editorKind === "vscode-dark" || editorKind === "vscode-high-contrast" || body.classList.contains("vscode-dark") || body.classList.contains("vscode-high-contrast") ? "dark" : void 0 : void 0;
      const theme = preference.theme === "dark" || preference.theme === "light" ? preference.theme : editorTheme ?? (dark?.matches === false ? "light" : "dark");
      const motion = preference.motion !== "off" && !reduced?.matches;
      const html = win.document.documentElement;
      html.dataset.theme = theme;
      html.dataset.motion = motion ? "on" : "off";
      render(motion);
    };
    const storage = (event) => {
      if (event.key === null || ["theme", "crt", "yed1z.motion"].includes(event.key)) {
        preference = localAppearance(win);
        apply();
      }
    };
    const Observer = win.document.defaultView?.MutationObserver;
    const editorThemeObserver = native && Observer ? new Observer(apply) : void 0;
    editorThemeObserver?.observe(win.document.body, { attributes: true, attributeFilter: ["class", "data-vscode-theme-kind"] });
    dark?.addEventListener("change", apply);
    reduced?.addEventListener("change", apply);
    win.addEventListener("storage", storage);
    apply();
    return {
      get value() {
        return { theme: preference.theme ?? "system", motion: preference.motion ?? "on" };
      },
      get reduced() {
        return reduced?.matches === true;
      },
      update(change) {
        preference = { ...preference, ...change };
        storeAppearance(win, change);
        apply();
      },
      dispose() {
        editorThemeObserver?.disconnect();
        dark?.removeEventListener("change", apply);
        reduced?.removeEventListener("change", apply);
        win.removeEventListener("storage", storage);
      }
    };
  }

  // src/shared/message-limits.ts
  var LARGE_WINDOW_TOKENS = 128e3;
  var MAX_MESSAGE_CHARS = 1e6;
  var STANDARD_MESSAGE_CHARS = 1e5;
  function conversationMessageChars(contextWindow) {
    if (!contextWindow || contextWindow < LARGE_WINDOW_TOKENS) return STANDARD_MESSAGE_CHARS;
    return Math.min(contextWindow * 3, MAX_MESSAGE_CHARS);
  }

  // src/shared/intent.ts
  function normalized(text) {
    return text.normalize("NFKC").toLocaleLowerCase("it-IT").trim().replace(/[?!.,;:]+$/u, "").replace(/\s+/gu, " ").trimEnd();
  }
  function asksForChatOnly(value) {
    return /\b(?:solo|soltanto|unicamente|only|just)\s+(?:(?:qui|here)\s+)?(?:in (?:questa |the )?chat|(?:il |the )?(?:codice|code)\s+(?:qui|here|in chat))\b/u.test(value) || /\b(?:(?:senza|non) (?:scrivere|creare|modificare|salvare) (?:(?:alcun[ae]?|nessun[ae]?) )?(?:file|cartell[ae])|(?:do not|don't|without) (?:write|create|modify|save|writing|creating|modifying|saving) (?:any )?(?:files|folders|directories))(?=$|[.,;!?])/u.test(value);
  }
  var greetingPrefix = /^(?:ciao|salve|buongiorno|buonasera|hey|ehi|hello|hi)[,!:.]\s+/u;
  var requestPrefix = /^(?:(?:per favore|per piacere|please)[, ]+)?(?:(?:potresti|puoi|riesci a|vorrei|voglio|ho bisogno di|can you|could you|i want you to|i need you to)\s+)?/u;
  var deliveryAction = /^(?:scriv(?:i|imi|ere)|prepara(?:mi|re)?|redig(?:i|ere)|produ(?:ci|cimi|rre)|esporta(?:mi|re)?|consegna(?:mi|re)?|salva(?:mi|re)?|prepare|draft|export|deliver|produce|save|programm(?:a|ami|are)|fammi|crea(?:mi|re)?|realizza(?:mi|re)?|sviluppa(?:mi|re)?|genera(?:mi|re)?|costrui(?:sci|scimi|re)|implement(?:a|are)?|corregg(?:i|ere)|ripara(?:re)?|modifica(?:re)?|aggiorna(?:re)?|aggiung(?:i|ere)|sistema(?:re)?|refactor(?:izza|are)?|write|make|build|create|code|develop|fix|update|add|modify|generate)\b/u;
  var directoryAction = /^(?:(?:mi (?:fai|crei|prepari)|fammi|crea(?:mi|re)?|aggiung(?:i|ere)|prepara(?:mi|re)?|make|create|add)(?: me)? (?:(?:un[ao]?|la|le|a|an|the|new|nuov[ae]) )*(?:cartell[ae]|folders?|director(?:y|ies))\b|mkdir\s+\S)/u;
  function requestedOutput(value) {
    if (asksForChatOnly(value)) return "inline";
    const request = value.replace(greetingPrefix, "").replace(requestPrefix, "");
    if (directoryAction.test(request)) return "directory";
    const action = deliveryAction.exec(request);
    if (!action) return;
    const object = request.slice(action[0].length).trimStart();
    if (/^(?:qui in chat|in (?:questa |the )?chat|here in chat|vedere|capire|come funziona|how (?:to|it works))\b/u.test(object)) return "inline";
    const inlineObject = /^(?:me |for me )?(?:un |uno |una |an? |the |il |lo |la |some )?(?:esempio|example|snippet|pseudocodice|pseudocode|poesia|poem|articolo|article|spiegazione|explanation|riassunto|summary|messaggio|message|email)\b/u;
    const destination = /\b(?:nel|nella|in|to|into|as|under) (?:un |una |il |la |the |a |an? )?(?:workspace|worktree|repository|repo|cartella|directory|file|progetto|project)\b/u;
    const artifact = /\b(?:sof(?:t)?ware|program(?:ma|me)?|app(?:licazione|lication)?|gioco|videogioco|game|sito|website|webapp|tool|strumento|script|engine|motore|component(?:e)?|libreria|library|plugin|pacchetto|package|progetto|project|document[oi]|documents?|documentazione|documentation|relazion[ei]|guide?|guida|report(?:s)?|manual[ei]|manuals?|presentazion[ei]|presentations?|slides?|diagramm[ai]|diagrams?|immagin[ei]|images?|tabelle?|tabella|spreadsheet(?:s)?|allegat[oi]|archivi[oi]|archives?|file|funzione|function|classe|class|codice|code|correzione|bug|patch|workspace|worktree|repo(?:sitory)?)\b/u;
    const filename = /(?:^|\s|`)[\w./-]+\.(?:[cm]?[jt]sx?|[ch](?:pp)?|py|rs|go|java|kt|sh|json|toml|ya?ml|md|html|css|sql|txt|rst|csv|pdf|docx|xlsx|pptx|odt|ods|png|jpe?g|webp|svg|zip)\b/u;
    const format = /\b(?:in|formato|as|format) (?:un |una |an? )?(?:pdf|docx|xlsx|pptx|odt|ods|csv|markdown|html|zip|svg|png)\b/u;
    if (format.test(object) || /^(?:(?:un|uno|una|il|lo|la|an?|the) )?(?:pdf|docx|xlsx|pptx|odt|ods|csv|zip|png|svg)\b/u.test(object)) return "workspace";
    if (inlineObject.test(object) && !destination.test(object) && !filename.test(object)) return "inline";
    if (artifact.test(object) || destination.test(object) || filename.test(object)) return "workspace";
  }
  function requestsWorkspaceChange(text) {
    const output = requestedOutput(normalized(text));
    return output === "workspace" || output === "directory";
  }
  function asksForAllDeliveries(text) {
    const value = normalized(text);
    return /^(?:(?:per favore|please)[, ]+)?(?:dammi|mostrami|mandami|fammi scaricare|scarica|elenca|riepiloga|dove (?:sono|trovo|posso scaricare)|show(?: me)?|download|list|give me|where (?:are|can i download)) (?:tutt[ie] (?:i |gli |le )?|all (?:the )?)(?:documenti|file|artefatti|allegati|consegne|document[s]?|files|artifacts|deliverables)(?: (?:finali|generati|prodotti|consegnati|della (?:conversazione|chat)|di (?:questa|questa conversazione|questa chat)|from (?:this|the) (?:conversation|chat)|in (?:this|the) (?:conversation|chat)))*$/u.test(value);
  }
  function asksForDeliveryReceipt(value) {
    if (asksForAllDeliveries(value)) return true;
    if (/^(?:dove (?:lo|li|la|le) scarico|dove posso scaricar(?:lo|li|la|le)|where can i download it|(?:dammi|mandami|mostrami) (?:il|i) link (?:per scaricare|di download) (?:il |la |i |gli |del |della |dei |degli )?(?:progetto|software|gioco|file|artefatti))$/u.test(value)) return true;
    const location = /^(?:dove (?:sta|sono|si trova(?:no)?|trovo|lo trovo|posso scaricare|hai (?:messo|salvato)|è)|dov['’]è|where (?:is|are|can i (?:find|download)|did you (?:put|save))|where['’]s)\s+/u;
    if (!location.test(value)) return false;
    return /\b(?:che (?:mi )?(?:avevi|hai) (?:promesso|creato|scritto|consegnato|preparato|generato)|you (?:promised|created|built|wrote|delivered|generated))\b/u.test(value) || /^(?:(?:il|i|la|gli|lo|the)\s+|l['’])?(?:(?:my|our|mio|mia)\s+)?(?:file|files|documenti|documento|document|documents|guida|relazione|report|progetto|programma|software|gioco|artefatto|artefatti|consegna|risultato|zip|download|project|program|game|artifact|artifacts|deliverable|build)(?: (?:finale|generati|generato|creati|creato|promesso|promessi))?$/u.test(value.replace(location, ""));
  }
  function classifyRequest(text, options = {}) {
    if (options.mode === "mission") return { mode: "mission", kind: "work", reason: "Squadra selezionata esplicitamente." };
    const value = normalized(text);
    if (!options.attachmentCount && value.length < 160) {
      if (asksForDeliveryReceipt(value)) return { mode: "chat", kind: "service", service: "delivery", reason: "Richiesta della consegna registrata nella conversazione." };
      const patterns = [
        ["greeting", /^(?:(?:ciao|salve|buongiorno|buonasera|hey|ehi|hello|hi)(?: yed1z)?(?:[,! ]+)?(?:come (?:stai|va)|how are you)?|come (?:stai|va)|how are you)$/u],
        ["thanks", /^(?:grazie(?: mille| di tutto)?|thank you|thanks|perfetto grazie)$/u],
        ["presence", /^(?:ci sei|sei (?:qui|online|disponibile)|are you there|are you online)$/u],
        ["help", /^(?:aiuto|help|cosa (?:puoi|sai) fare|come funzioni|what can you do)$/u],
        ["status", /^(?:a che punto (?:sei|siamo)|stato(?: della missione| dei lavori| degli agenti)?|come procede|che cosa stai facendo|cosa stai facendo|status|what are you working on)$/u],
        ["models", /^(?:quali modelli (?:hai|ci sono|sono disponibili|sono liberi)|modelli disponibili|which models are available)$/u]
      ];
      for (const [service, pattern] of patterns) if (pattern.test(value)) return { mode: "chat", kind: "service", service, reason: "Risposta diretta del servizio: nessuna inferenza o esecuzione." };
    }
    const output = requestedOutput(value);
    if (options.mode === "chat") {
      if (output === "workspace" || output === "directory") return { mode: "chat", kind: "service", service: "delivery-guidance", reason: "Indica come avviare un lavoro nel workspace." };
      return { mode: "chat", kind: "conversation", reason: "Conversazione selezionata esplicitamente." };
    }
    if (output === "inline") return { mode: "chat", kind: "conversation", reason: "Risposta richiesta in chat." };
    if (output === "directory") return { mode: "mission", kind: "work", reason: "Richiesta di creare una cartella nel workspace." };
    if (output === "workspace") return { mode: "mission", kind: "work", reason: "Richiesta di creare o modificare un artefatto nel workspace." };
    const configChange = /^(?:cambi(?:a|are)|sostituisc(?:i|imi)|sostituire)\s+(?:(?:un|il|lo|i|la|le)\s+)?(?:file|configurazione|config|impostazion[ei])\b/u;
    if (configChange.test(value.replace(requestPrefix, ""))) return { mode: "mission", kind: "work", reason: "Richiesta di modificare un file o una configurazione." };
    const directive = /^(?:(?:per favore|per piacere|please)\s+)?(?:(?:puoi|potresti|riesci a|can you|could you)\s+)?(?:implement(?:a|are)?|crea(?:mi|re)?|realizza(?:re)?|sviluppa(?:re)?|corregg(?:i|ere)|sistema(?:re)?|ripara(?:re)?|aggiorna(?:re)?|rifai|riprogetta(?:re)?|refactor(?:izza|are)?|aggiung(?:i|ere)|rimuov(?:i|ere)|modifica(?:re)?|esegui|testa|rilascia|pubblica|distribuisci|deploy|build|fix|create|develop|update|add|remove|ship)\b/u;
    const desiredWork = /^(?:voglio|vorrei|ho bisogno di)\s+(?:che tu\s+)?(?:creare|realizzare|sviluppare|implementare|correggere|aggiornare|rifare|riprogettare|rilasciare)\b/u;
    if (directive.test(value) || desiredWork.test(value)) return { mode: "mission", kind: "work", reason: "Richiesta esplicita di modifica o esecuzione." };
    return { mode: "chat", kind: "conversation", reason: "Domanda o conversazione: una risposta, senza pianificazione della squadra." };
  }

  // src/shared/team-models.ts
  function teamProvider(provider, model) {
    if (provider?.kind === "codex" || provider?.kind === "antigravity") return provider.kind;
    if (provider?.kind === "anthropic" || provider && !["local", "cluster"].includes(provider.tag ?? "") && /^claude-/i.test(model)) return "claude";
  }
  function projectConversationIntentRouting(routing, teamDefault = false) {
    if (routing?.strategy === "pinned") return false;
    return routing?.intentRouting ?? (teamDefault ? true : void 0);
  }
  function conversationIntentRouting(conversation, projectDefault) {
    return conversation?.intentRouting ?? (conversation?.routeId ? false : projectDefault);
  }

  // web/drafts.ts
  var content = (draft) => ({ text: draft.text, attachmentIds: [...draft.attachmentIds], routeId: draft.routeId, ...draft.routing && { routing: structuredClone(draft.routing) } });
  var same = (a, b) => a.text === b.text && a.routeId === b.routeId && JSON.stringify(a.routing) === JSON.stringify(b.routing) && JSON.stringify(a.attachmentIds) === JSON.stringify(b.attachmentIds);
  var DraftSync = class {
    api;
    changed;
    conflict;
    personalPicker;
    values = /* @__PURE__ */ new Map();
    revisions = /* @__PURE__ */ new Map();
    dirty = /* @__PURE__ */ new Set();
    conflicts = /* @__PURE__ */ new Set();
    pending = /* @__PURE__ */ new Map();
    disposed = false;
    forgotten = /* @__PURE__ */ new Set();
    unavailable(key) {
      return this.disposed || this.forgotten.has(key);
    }
    forget(key) {
      this.forgotten.add(key);
      this.values.delete(key);
      this.revisions.delete(key);
      this.dirty.delete(key);
      this.conflicts.delete(key);
    }
    constructor(api, changed, conflict, personalPicker = false) {
      this.personalPicker = personalPicker;
      this.api = api;
      this.changed = changed;
      this.conflict = conflict;
    }
    path(key) {
      const [project, conversation] = key.split("/");
      return `/api/projects/${encodeURIComponent(project)}/drafts/${encodeURIComponent(conversation)}`;
    }
    async load(key) {
      if (this.revisions.has(key) || this.unavailable(key)) return;
      try {
        const remote = await this.api.request("GET", this.path(key));
        if (this.unavailable(key) || this.revisions.has(key) || !remote || !Number.isInteger(remote.revision)) return;
        this.revisions.set(key, remote.revision);
        const local = this.values.get(key);
        if (this.dirty.has(key) && local && !same(local, remote)) {
          const changedPicker = remote.revision > 0 && remote.routeId && remote.routeId !== local.routeId;
          if (remote.text || remote.attachmentIds.length || remote.routing || changedPicker) {
            this.conflicts.add(key);
            this.conflict(key, remote);
          }
          return;
        }
        this.values.set(key, content(remote));
        this.changed(key, remote);
      } catch {
      }
    }
    change(key, draft) {
      if (this.unavailable(key)) return;
      if (!same(this.values.get(key) ?? { text: "", attachmentIds: [], routeId: "" }, draft)) {
        this.values.set(key, structuredClone(draft));
        this.dirty.add(key);
      }
    }
    async save(key) {
      if (this.unavailable(key) || this.conflicts.has(key)) return;
      const previous = this.pending.get(key);
      if (previous) {
        await previous;
        return this.save(key);
      }
      if (!this.dirty.has(key)) return;
      const work = this.write(key);
      this.pending.set(key, work);
      try {
        await work;
      } finally {
        this.pending.delete(key);
      }
    }
    async flush(key) {
      await this.save(key);
      return !this.unavailable(key) && !this.dirty.has(key) && !this.conflicts.has(key);
    }
    async write(key) {
      await this.load(key);
      if (this.unavailable(key) || this.conflicts.has(key) || !this.revisions.has(key)) return;
      const sent = this.values.get(key);
      if (!sent) return;
      try {
        const remote = await this.api.request("PUT", this.path(key), { ...sent, ...this.personalPicker ? { routing: sent.routing ?? null } : {}, expectedRevision: this.revisions.get(key) });
        if (this.unavailable(key) || !remote || !Number.isInteger(remote.revision)) return;
        this.revisions.set(key, remote.revision);
        if (same(this.values.get(key), sent)) this.dirty.delete(key);
      } catch (error) {
        if (!this.unavailable(key) && error.code === "DRAFT_CONFLICT") {
          this.conflicts.add(key);
          try {
            const remote = await this.api.request("GET", this.path(key));
            if (!this.unavailable(key)) this.conflict(key, remote);
          } catch {
          }
        }
      }
    }
    async resolve(key, remote, useLocal) {
      if (this.unavailable(key)) return;
      this.revisions.set(key, remote.revision);
      this.conflicts.delete(key);
      if (useLocal) {
        this.dirty.add(key);
        await this.save(key);
      } else {
        this.values.set(key, content(remote));
        this.dirty.delete(key);
        this.changed(key, remote);
      }
    }
    /** Consume only the draft actually sent. A newer local edit or remote CAS
     * conflict survives, even if the user navigated while the request ran. */
    async consume(key, sent) {
      await this.pending.get(key);
      if (this.unavailable(key) || this.conflicts.has(key)) return;
      await this.load(key);
      if (this.unavailable(key) || this.conflicts.has(key)) return;
      const current = this.values.get(key);
      if (!current || !same(current, sent)) return;
      const empty = { ...current, text: "", attachmentIds: [] };
      this.values.set(key, empty);
      this.dirty.add(key);
      this.changed(key, empty);
      await this.save(key);
    }
    dispose() {
      this.disposed = true;
      this.values.clear();
      this.dirty.clear();
      this.conflicts.clear();
      this.revisions.clear();
    }
  };

  // web/manual-topics.ts
  var c = (it, en) => [it, en];
  var groups = {
    start: c("Iniziare", "Getting started"),
    models: c("Account e connessioni", "Accounts and connections"),
    workspace: c("Workspace e Git", "Workspaces and Git"),
    mission: c("Agenti e consegne", "Agents and deliveries"),
    admin: c("Conoscenza e operativit\xE0", "Knowledge and operations")
  };
  var topics = [
    {
      id: "workbench",
      group: "start",
      title: c("Orientarsi nel workbench", "Find your way around the workbench"),
      image: "workbench-rc6",
      destination: "control",
      action: c("Apri il workbench", "Open the workbench"),
      keywords: "vscode explorer menu sidebar activitybar colonne pannelli tasti filesystem percorso file tabs editor",
      summary: c("Nel Web, quattro aree coordinate: attivit\xE0 a icone, dettaglio contestuale, chat o file e squadra. Progetto e cartella di esecuzione restano visibili nella barra di stato.", "On the Web, four coordinated areas: activity icons, contextual detail, chat or files, and team. The project and execution folder remain visible in the status bar."),
      steps: [
        c("La barra a sinistra apre Esplora file con ricerca per nome, Controllo sorgente, Server remoti ed Estensioni. In basso trovi Impostazioni e Conversazioni.", "The left activity bar opens Explorer with filename search, Source control, Remote explorer and Extensions. Settings and Conversations are at the bottom."),
        c("Trascina i divisori della barra laterale e della squadra. Da tastiera metti a fuoco il divisore e usa le frecce; Home ripristina la larghezza. Visualizza permette di nascondere i pannelli o ripristinare la disposizione.", "Drag the sidebar and team separators. With a keyboard, focus the separator and use arrow keys; Home restores its width. View lets you hide panels or reset the layout."),
        c("Un file si apre in una scheda di anteprima in sola lettura accanto a Chat. La bozza resta conservata. Tasto destro o Maiusc+F10 su un file apre Copia percorso e Copia percorso relativo.", "A file opens in a read-only preview tab next to Chat. The draft is retained. Right-click or Shift+F10 on a file opens Copy path and Copy relative path."),
        c("Su schermi stretti il dettaglio e la squadra diventano pannelli richiudibili. Il menu superiore e le icone restano disponibili; Ctrl+Maiusc+E apre Esplora file e Ctrl+B alterna la barra laterale.", "On narrow screens the detail and team become dismissible panels. The top menu and activity icons remain available; Ctrl+Shift+E opens Explorer and Ctrl+B toggles the sidebar.")
      ],
      caption: c("Workbench Web su filesystem di collaudo reale. Il plugin VS Code usa una shell harness dedicata, senza duplicare l\u2019IDE.", "Web workbench on a real test filesystem. The VS Code plugin uses a dedicated harness shell without duplicating the IDE."),
      check: c("Le verifiche sono eseguite dalla squadra con le ricette del progetto. Per installare estensioni usa il gestore di VS Code.", "The team runs verification using project recipes. Use the VS Code Extensions view to install extensions.")
    },
    {
      id: "server-folders",
      group: "workspace",
      title: c("Scegliere server e cartella senza scrivere percorsi", "Choose a server and folder without typing paths"),
      image: "server-folders-rc6",
      destination: "servers",
      action: c("Apri Server SSH", "Open SSH servers"),
      keywords: "ssh directory folder path explorer workspace filesystem root copy path editor bind fingerprint cartelle server remoti",
      summary: c("Un workspace \xE8 una cartella su un server di esecuzione autorizzato. Il modello pu\xF2 girare altrove: selezionare una GPU non seleziona il filesystem del progetto.", "A workspace is a folder on an authorized execution server. The model may run elsewhere: selecting a GPU does not select the project filesystem."),
      steps: [
        c("Sul Web apri Server remoti e scegli Connetti. Sfoglia le cartelle e apri le anteprime entro la root autorizzata. Usa il menu contestuale per copiare un percorso e Usa questa cartella per associarla al progetto. In VS Code connettiti con Remote Explorer.", "On the web, open Remote explorer and choose Connect. Browse folders and open previews within the authorized root. Use the context menu to copy a path and Use this folder to link it to the project. In VS Code, connect from the native Remote Explorer."),
        c("Seleziona la cartella del progetto e scegli Usa questa cartella per il progetto. Controlla il percorso e l\u2019identit\xE0 della macchina restituiti dal coordinator, quindi Conferma associazione.", "Select the project folder and choose Use this folder for project. Review the path and machine identity returned by the coordinator, then Confirm binding."),
        c("In VS Code apri la cartella specifica del progetto. Il pannello usa macchina e percorso dell\u2019editor per trovare un progetto gi\xE0 associato. Usa la cartella aperta permette anche di creare un progetto su un runner autorizzato.", "In VS Code, open the project folder. The panel uses the editor host and path to find a linked project. Use open folder also lets you create a project on an authorized runner."),
        c("Per condividere un server scegli Condividi server: Leggere file consente ispezione; Leggere e usare nei progetti permette agli operatori di associare le proprie cartelle. La condivisione del progetto e gli account Git restano separati.", "To share a server choose Share server: Read files allows inspection; Read and use in projects lets operators bind their own folders. Project sharing and Git accounts remain separate.")
      ],
      caption: c("Selettore di cartelle collegato al runner: i nomi provengono dal filesystem, i file riservati sono esclusi.", "Folder picker connected to the runner: names come from the filesystem and sensitive files are excluded."),
      check: c("Non selezionare tutta la home come progetto. Usa una sottocartella dedicata. Root non autorizzate, percorsi sovrapposti e risorse in quarantena vengono rifiutati dal coordinator.", "Do not select the entire home as a project. Use a dedicated subfolder. Unauthorized roots, overlapping folders and quarantined resources are rejected by the coordinator.")
    },
    {
      id: "ssh-alias-import",
      group: "workspace",
      title: c("Importare e condividere alias SSH", "Import and share SSH aliases"),
      destination: "servers",
      action: c("Apri Server SSH", "Open SSH servers"),
      keywords: "ssh config import include proxyjump windows remote explorer alias runner token private key chiave server condividi",
      summary: c("Importare un alias conserva la connessione desiderata; l\u2019esecuzione richiede un runner e una root autorizzati sul coordinator.", "Importing an alias preserves the intended connection; execution requires an authorized runner and root on the coordinator."),
      steps: [
        c("In Server remoti scegli Importa SSH, carica il file config di OpenSSH o incolla il testo. Da VS Code apri Progetto ed editor e Gestisci server nel portale; carica l\xEC la configurazione SSH. Non caricare file di chiavi private.", "In Remote explorer choose Import SSH, load your OpenSSH config file or paste its text. From VS Code open Project and editor, then Manage servers in the portal; load the SSH configuration there. Do not upload private key files."),
        c("Scegli Analizza alias. Controlla host, utente, porta e diagnostica. Include, wildcard e opzioni non supportate sono indicate. Importa solo gli alias che intendi usare.", "Choose Preview aliases. Review host, user, port and diagnostics. Include directives, wildcards and unsupported options are indicated. Import only the aliases you intend to use."),
        c("Un alias senza runner rimane in attesa. Se l\u2019alias \xE8 gi\xE0 disponibile al coordinator, l\u2019amministratore sceglie Prepara server, verifica l\u2019anteprima con identit\xE0, cartella e journal, quindi conferma Installa runner e registra server. Se mancano credenziali SSH o Node.js compatibile, il collegamento resta in attesa con un errore esplicito.", "An alias without a runner stays pending. If the alias is already available to the coordinator, the administrator chooses Prepare server, reviews the identity, folder and journal preview, then confirms Install runner and register server. If SSH credentials or compatible Node.js are missing, the connection stays pending with an explicit error."),
        c("Con Modifica aggiorni il nome e, se autorizzato, il target. Condividi server assegna permessi individuali; Archivia rimuove il collegamento operativo senza cancellare file remoti.", "Edit updates the name and, if authorized, the target. Share server grants individual permissions; Archive removes the operational connection without deleting remote files.")
      ],
      check: c("La chiave sul PC Windows non diventa automaticamente disponibile sul coordinator. Le credenziali SSH restano fuori dalla chat e dal registro degli alias.", "A key on your Windows PC does not automatically become available to the coordinator. SSH credentials stay out of chat and the alias registry.")
    },
    {
      id: "catalog",
      group: "models",
      title: c("Trovare un modello", "Find a model"),
      image: "models",
      destination: "models",
      action: c("Apri il catalogo", "Open the catalog"),
      keywords: "catalogo catalog provider gemini 4 hydrogen gemrouter antigravity qwen deepseek glm local standby",
      summary: c("Il catalogo riunisce le rotte visibili alla tua identit\xE0. Una rotta abbina modello, provider e account.", "The catalog brings together the routes your identity can access. A route pairs a model with a provider and account."),
      steps: [
        c("Apri Modelli e cerca il nome o l\u2019ID. Per esempio, cerca \u201Chydrogen\u201D per trovare gli account che lo espongono oppure \u201CGLM\u201D per il motore CUDA.", "Open Models and search for the name or ID. Try \u201Chydrogen\u201D to find the accounts that expose it, or \u201CGLM\u201D for the CUDA engine."),
        c("Confronta provider, account, capacit\xE0 e stato. Lo stesso modello via GemRouter e via Antigravity ha due rotte. Un motore locale in standby pu\xF2 richiedere un caricamento.", "Compare the provider, account, capabilities and state. A model on GemRouter and on Antigravity has two routes. A local engine on standby may need to load."),
        c("Scegli la rotta in base al lavoro. Usa una rotta HTTP per la chat o una CLI compatibile con il ruolo assegnato. Per aggiornare l\u2019elenco apri l\u2019account in Account e connessioni e verifica il catalogo.", "Choose the route for the job. Use an HTTP route for chat or a CLI compatible with the assigned role. To refresh the list, open the account in Accounts and connections and check its catalog.")
      ],
      caption: c("Leggi insieme fonte, account e ruolo disponibile nella scheda di ciascun risultato.", "Read the source, account and available role together on each result."),
      check: c("Se vedi il modello nel monitor hardware ma manca nel catalogo, confronta gateway, utente e deleghe. Un\u2019anteprima con uno stato separato pu\xF2 esporre solo modelli di collaudo.", "If the hardware monitor shows a model that you cannot find, compare gateway, identity and account grants. A preview with a separate database may expose only test models.")
    },
    {
      id: "api-account",
      group: "models",
      title: c("Aggiungere un account API", "Add an API account"),
      image: "connections",
      destination: "connections",
      action: c("Apri Account e connessioni", "Open Accounts and connections"),
      keywords: "gemrouter openai anthropic gemini ollama endpoint URL secret key token chiave API models discovery adapter",
      summary: c("Il coordinator contatta il servizio con la credenziale dell\u2019account scelto e registra i modelli restituiti.", "The coordinator contacts the service with the chosen account credential and records the returned models."),
      steps: [
        c("In Account e connessioni scegli di collegare un account. Se il provider esiste gi\xE0, apri la sua scheda e aggiungi un account a quel provider. Assegna un nome riconoscibile, per esempio \u201CLavoro\u201D.", "In Accounts and connections choose to connect an account. If its provider already exists, open the provider card and add another account there. Give it a recognizable name such as \u201CWork\u201D."),
        c("Seleziona GemRouter, Ollama o il protocollo del servizio. Inserisci l\u2019URL raggiungibile dal coordinator e, se richiesta, la chiave API. In VS Code usa la finestra protetta per la credenziale.", "Select GemRouter, Ollama or the service protocol. Enter a URL reachable from the coordinator and the API key if required. In VS Code use the protected credential prompt."),
        c("Premi \u201CCollega e trova modelli\u201D. Controlla il risultato della discovery. Per servizi senza catalogo puoi indicare gli ID nelle opzioni avanzate. Apri il modello e prova risposta e strumenti quando vuoi verificarli.", "Choose \u201CConnect and find models\u201D. Check the discovery result. For services without a catalog, specify model IDs under advanced options. Open a model and run the response and tools checks when you want to verify them.")
      ],
      caption: c("Nel wizard scegli il tipo di servizio. Il modulo sottostante cambia per URL, chiave API o login ufficiale.", "The service selected in the wizard determines whether the rest of the form asks for an endpoint, API key or official sign-in."),
      check: c("Una prova di generazione pu\xF2 consumare quota o caricare un modello. Se l\u2019accesso fallisce, ripara la connessione esistente per conservare le rotte gi\xE0 usate dai progetti.", "A generation check may consume quota or load a model. If access fails, repair the existing connection to preserve routes already used by projects.")
    },
    {
      id: "cli-account",
      image: "connections",
      caption: c("I preset Codex e Antigravity aprono il flusso specifico del profilo nativo.", "The Codex and Antigravity presets open the sign-in flow for a native profile."),
      group: "models",
      title: c("Collegare Codex e Antigravity", "Connect Codex and Antigravity"),
      destination: "connections",
      action: c("Gestisci profili CLI", "Manage CLI profiles"),
      keywords: "OAuth Google ACP Gemini Hydrogen device-code auth CLI account login profilo",
      summary: c("Ogni account nativo ha un profilo sul coordinator. Il login ufficiale stabilisce quali modelli pu\xF2 usare quell\u2019identit\xE0.", "Each native account has a profile on the coordinator. Official sign-in determines which models that identity can use."),
      steps: [
        c("Come operatore, apri Account e connessioni e scegli il preset ufficiale Codex o Antigravity. Crea un profilo con un nome distinto per ogni identit\xE0.", "As an operator, open Accounts and connections and choose the official Codex or Antigravity preset. Create a separately named profile for each identity."),
        c("Avvia l\u2019accesso dal profilo. Per Codex usa il link e il codice mostrati. Per Antigravity segui il flusso Google presentato dal runtime e completa la richiesta di quel profilo.", "Start sign-in from the profile. For Codex use the displayed link and device code. For Antigravity follow the Google flow supplied by the runtime and complete that profile\u2019s pending request."),
        c("Verifica l\u2019account dopo il consenso. Scegli il modello in chat. Il coordinator seleziona un account autorizzato che lo espone. Per Antigravity usa un ruolo coder autorizzato alla scrittura se la sola lettura risulta indisponibile.", "Check the account after consent. Choose the model in chat. The coordinator selects an authorized account that offers it. For Antigravity use a coder role authorized to write when read-only operation is unavailable.")
      ],
      check: c("La discovery mostra il catalogo dell\u2019identit\xE0 in uso. Se il runtime segnala \u201Cmodello corrente\u201D, riapri la verifica dopo il login e controlla ci\xF2 che la CLI espone.", "Discovery reports the active identity\u2019s catalog. If the runtime reports \u201Ccurrent model\u201D, verify again after login and check what the CLI exposes.")
    },
    {
      id: "routing",
      image: "quota",
      caption: c("Il profilo riporta la misura del provider, la stima con scadenza e la priorit\xE0 per il modello selezionato.", "The profile shows the provider reading, expiring estimate and priority for the selected model."),
      group: "models",
      title: c("Quote, deleghe e alternative", "Quotas, grants and alternatives"),
      destination: "connections",
      action: c("Controlla account e accesso", "Review accounts and access"),
      keywords: "pool grant delegate ACL limits priority price cost quota account fallback auto pinned",
      summary: c("Scegli Modello automatico per far valutare la richiesta al coordinator, oppure seleziona un modello preciso. Il picker propone fino a tre profili per Codex, Claude e Antigravity, oltre ai modelli locali.", "Choose Automatic model to let the coordinator assess the request, or select a specific model. The picker offers up to three profiles for Codex, Claude and Antigravity alongside local models."),
      steps: [
        c("Dalla scheda dell\u2019account apri Accesso per controllare chi pu\xF2 usarlo. Se le credenziali condividono una quota confermata dal provider, assegna lo stesso dominio quota nelle opzioni avanzate.", "From the account card open Access to review who can use it. If the provider confirms that credentials share a quota, assign the same quota domain in advanced options."),
        c("Apri Quote e priorit\xE0, scegli il modello e confronta i saldi comunicati dal provider per i diversi account. Con Modifica regola il titolare imposta priorit\xE0, riserva minima e una stima percentuale con scadenza. Un limite del provider resta vincolante.", "Open Quotas and priorities, choose a model and compare the balances reported for its accounts. With Edit rule the owner can set a priority, minimum reserve and an expiring percentage estimate. Provider limits still apply."),
        c("Dal composer scegli una sola volta il modello. A parit\xE0 di disponibilit\xE0 e fonte, il coordinator preferisce il saldo maggiore nella stessa unit\xE0. La priorit\xE0 discrimina i saldi uguali. Per passare a un altro modello autorizza le alternative previste.", "In the composer select the model once. Given equal availability and source, the coordinator prefers the highest balance in the same unit. Priority breaks ties. Authorize alternatives if another model may be used."),
        c("Nel picker apri Se il modello \xE8 occupato: scegli account fisso, stesso modello con account automatici oppure alternative autorizzate. Con Auto puoi usare stime confrontabili di costo o tempo. Svuotare attesa e soglia minima ripristina il comportamento automatico.", "In the picker open When the model is busy: choose a fixed account, the same model with automatic accounts, or authorized alternatives. Auto can use comparable cost or time estimates. Clearing wait and minimum quality restores automatic behavior."),
        c("Apri il dettaglio del task per leggere scelta effettiva, account, attesa e stima registrata. In presenza di contenuto o effetti parziali controlla il tentativo prima di riprendere.", "Open task details to see the actual route, account, wait and recorded estimate. If there is partial output or an uncertain effect, inspect the attempt before resuming.")
      ],
      check: c("Una quota ignota indica assenza di una misura. L\u2019accesso a un progetto e la delega a un account di inferenza si gestiscono separatamente.", "An unknown quota means a measurement is missing. Project membership and access to an inference account have separate settings.")
    },
    {
      id: "reserved-credit",
      group: "models",
      title: c("Leggere il credito prenotato", "Read reserved quota"),
      destination: "connections",
      action: c("Apri Account e connessioni", "Open Accounts and connections"),
      keywords: "ledger quota prenotazioni riserve credito reserved dispatched available balance cooldown",
      image: "quota",
      caption: c("Scegli il modello nel selettore indicato. Quando il provider espone contatori confrontabili, la scheda account mostra anche i crediti impegnati.", "Use the highlighted model selector. When the provider supplies comparable counters, the account card also shows committed credit."),
      summary: c("Due task possono scegliere lo stesso modello. Il coordinator prenota il credito disponibile prima di inviare ciascuna richiesta.", "Two tasks can choose the same model. The coordinator reserves available credit before dispatching each request."),
      steps: [
        c("In Account e connessioni apri \xABQuote e priorit\xE0\xBB e seleziona il modello. Individua la scheda del provider e dell\u2019account che vuoi controllare.", "Open \u201CQuotas and priorities\u201D in Accounts and connections and select the model. Find the card for the provider and account you want to inspect."),
        c("Leggi una riga per volta. Richieste, Token e Token del progetto hanno contatori distinti. \xABOsservati\xBB riporta il saldo del provider con data ed eventuale reset. \xABPrenotati\xBB copre i tentativi ammessi in attesa di invio. \xABInviati\xBB mostra il credito gi\xE0 impegnato dagli invii che il coordinator deve ancora considerare.", "Read one row at a time. Requests, Tokens and Project tokens have separate counters. \u201CObserved\u201D is the provider balance with its timestamp and reset time when available. \u201CReserved\u201D covers admitted attempts awaiting dispatch. \u201CDispatched\u201D shows credit the coordinator still needs to account for from requests already sent."),
        c("Confronta \xABDisponibili\xBB prima di avviare un altro task. Esempio con un saldo osservato di 1 richiesta e 1 prenotazione: restano 0 richieste disponibili. Una cancellazione prima dell\u2019invio libera la prenotazione. Dopo l\u2019invio contano le osservazioni del provider e la riconciliazione del consumo.", "Check \u201Cavailable\u201D before starting another task. With an observed balance of 1 request and 1 reservation, 0 requests are available. Cancelling before dispatch releases the reservation. After dispatch, the ledger uses provider observations and usage reconciliation.")
      ],
      check: c("Se vedi solo una percentuale, una stima o un dato scaduto, controllane fonte e orario. La priorit\xE0 e la riserva configurabili in \xABModifica regola\xBB sono preferenze della rotta. Le prenotazioni dei task sono registrate dal coordinator.", "If only a percentage, an estimate or an expired reading is available, check its source and timestamp. Priority and reserve under \u201CEdit rule\u201D are route preferences. Task reservations are recorded by the coordinator.")
    },
    {
      id: "access",
      group: "start",
      title: c("Accedere al gateway giusto", "Sign into the right gateway"),
      destination: "infrastructure",
      action: c("Apri il monitor del cluster", "Open the cluster monitor"),
      keywords: "ruolo role admin member viewer monitor telemetry chiave login tema inglese lingua",
      summary: c("L\u2019indirizzo e la chiave personale identificano l\u2019installazione e l\u2019utente. La dashboard hardware pu\xF2 essere consultabile anche come ospite.", "The address and personal key identify the installation and user. The hardware dashboard can also be accessible to guests."),
      steps: [
        c("Dal monitor apri Control Room. Verifica l\u2019indirizzo del gateway nella barra del browser o nelle impostazioni dell\u2019estensione. Usa la tua chiave yed1z per accedere.", "Open Control Room from the monitor. Verify the gateway address in the browser or extension settings. Sign in using your personal yed1z key."),
        c("Seleziona il progetto dalla navigazione. Il lettore pu\xF2 consultare le risorse autorizzate, il membro pu\xF2 usare la chat HTTP, l\u2019operatore pu\xF2 avviare missioni e l\u2019amministratore gestisce gli utenti.", "Select a project in navigation. A viewer can inspect authorized resources, a member can use HTTP chat, an operator can start missions and an administrator manages users."),
        c("Usa i controlli di lingua e aspetto per impostare IT/EN, tema e movimento. Su una finestra stretta apri il menu per accedere alle sezioni.", "Use language and appearance controls for IT/EN, theme and motion. Open the navigation menu in a narrow window.")
      ],
      check: c("Se mancano conversazioni attese, verifica origine, identit\xE0, progetto e proprietario del thread. Un altro utente dello stesso progetto pu\xF2 avere conversazioni personali diverse.", "If conversations appear to be missing, verify the origin, identity, project and thread owner. Another user in the same project can have different personal conversations.")
    },
    {
      id: "team",
      group: "workspace",
      title: c("Aggiungere developer a un progetto", "Add developers to a project"),
      image: "project-developers",
      destination: "journey",
      action: c("Apri Journey", "Open Journey"),
      keywords: "membri collaboratori utenti invito permessi togliere revocare cooper sharing members invite revoke everyone all",
      summary: c("Il creatore del progetto e gli amministratori possono invitare developer anche dopo l\u2019inizio del lavoro. Il selettore dei progetti indica a chi appartiene il workspace.", "The project creator and administrators can invite developers after work has begun. The project selector shows who owns the workspace."),
      steps: [
        c("Seleziona il progetto, apri Journey e premi Aggiungi developer. Controlla il nome del progetto e il proprietario.", "Select your project, open Journey and choose Add developer. Check the project name and owner."),
        c("Cerca un collega per nome oppure premi Seleziona tutti. Conferma con Aggiungi al progetto. Chi verr\xE0 registrato in futuro potr\xE0 essere invitato separatamente.", "Search by name or choose Select all. Confirm with Add to project. People who register later can be invited separately."),
        c("Per ritirare l\u2019accesso premi Rimuovi accanto al nome e conferma. Se il collega ha un\u2019operazione aperta, concludila o riconciliala prima della rimozione.", "To withdraw access choose Remove beside the name and confirm. Finish or reconcile pending work by that collaborator before removing access.")
      ],
      caption: c("Il titolare vede la squadra attuale, i developer disponibili e il pulsante che conferma gli inviti.", "The owner sees the current team, available developers, and the button that confirms invitations."),
      check: c("Aprendo il progetto dalla propria sessione, il collega vede attivit\xE0 e passaggi condivisi. Mantiene il proprio account modello, le credenziali Git e i permessi operativi del proprio ruolo.", "When opening the project in their own session, colleagues see shared activity and handoffs. They use their own model account, Git credentials and role permissions.")
    },
    {
      id: "project-journey",
      group: "workspace",
      title: c("Riprendere il lavoro di un collega nel Journey", "Continue a colleague\u2019s work in Journey"),
      image: "team-journey",
      destination: "journey",
      action: c("Apri il Journey del progetto", "Open the project journey"),
      keywords: "collaborazione team chat cronologia passaggio discussione note handoff thread collaborator",
      summary: c("Journey segue il progetto selezionato e raccoglie i thread dei suoi membri. Cluster mostra l\u2019infrastruttura. Il dossier raccoglie task, verifiche e consegna della singola missione.", "Journey follows the selected project and gathers its members\u2019 threads. Cluster shows infrastructure. A mission dossier contains that run\u2019s tasks, checks and delivery."),
      steps: [
        c("Nella tua chat usa il comando di condivisione per pubblicare un titolo e un passaggio per i colleghi. Puoi anche scegliere il testo di un messaggio.", "In your chat use the sharing action to publish a title and a handoff for colleagues. You can also choose text from a message."),
        c("Nel Journey scegli il thread. Leggi il passaggio e le note, poi scrivi una nota per il team. Gli altri membri con il progetto aperto ricevono l\u2019aggiornamento.", "In Journey choose the thread. Read its handoff and notes, then post a note for the team. Other members with the project open receive the update."),
        c("Premi Continua nella mia chat per usare il passaggio e le note correnti con il tuo modello. Torna al Journey per condividere il risultato o apri la tua missione per esaminare le prove.", "Choose Continue in my chat to use the current handoff and notes with your own model. Return to Journey to share the result or open your mission to inspect its evidence.")
      ],
      caption: c("Nella colonna sinistra scegli un thread. A destra trovi il passaggio, la discussione e le attivit\xE0 di quel thread.", "Select a thread on the left. Its handoff, discussion and activity appear on the right."),
      check: c("Il testo personale diventa visibile ai membri quando il suo autore lo pubblica. Puoi ritirare un passaggio o una nota gi\xE0 pubblicati.", "Personal text becomes visible to members when its author publishes it. A published handoff or note can be withdrawn.")
    },
    {
      id: "ssh",
      group: "workspace",
      title: c("Verificare e usare un server SSH", "Check and use an SSH server"),
      destination: "servers",
      action: c("Apri Server SSH", "Open SSH servers"),
      keywords: "target host runner remote console terminal shell server ssh remoto server connessione Windows editor configurazione",
      summary: c("Gli agenti usano il collegamento dal coordinator al server del progetto. In VS Code il runner deve vedere la stessa macchina e cartella dell\u2019editor prima di avviare il lavoro.", "Agents use the connection from the coordinator to the project server. In VS Code, the runner must observe the same host and folder as the editor before starting work."),
      steps: [
        c("Dalla chat apri Server e cartella, poi Configura workspace per scegliere il target registrato e il percorso relativo. Controlla la cartella completa mostrata nella scheda. Da Server SSH puoi anche usare Usa nel progetto; il salvataggio prepara il workspace sul target selezionato.", "From chat open Server and directory, then Configure workspace to choose the registered target and relative path. Review the full directory shown in the card. Under SSH servers you can also choose Use in project; saving prepares the workspace on that target."),
        c("Apri Server SSH. Con un profilo operatore premi Verifica SSH: data e durata indicano quando il runner ha risposto alla richiesta di telemetria. Leggere la cartella configurata non avvia questo controllo; una risposta del runner non prova ancora lettura dei file o permessi di scrittura.", "Open SSH servers. As an operator, choose Check SSH: the timestamp and duration identify the runner telemetry response. Reading the configured directory does not start this check; a runner response does not yet prove file access or write permissions."),
        c("Controlla i Comandi autorizzati nella scheda del workspace prima di chiedere build o test. Avvia una missione dalla chat e segui task e approvazioni in Agenti. Per un terminale interattivo o un explorer completo usa il tuo editor o client SSH con un account abilitato sul server.", "Check Authorized commands in the workspace card before requesting builds or tests. Start a mission from chat and follow tasks and approvals under Agents. For an interactive terminal or full file explorer, use your editor or SSH client with an account authorized on the server.")
      ],
      check: c("Il coordinator usa il proprio collegamento SSH con verifica della chiave host. Configura nuovi server e deleghe nel Web. Per attivit\xE0 fuori dal progetto, usa il terminale del tuo editor o una ricetta amministrativa autorizzata.", "The coordinator uses its own SSH connection with host key verification. Configure new servers and grants in the browser. Use your editor terminal or an authorized administrative recipe for work outside the project.")
    },
    {
      id: "project",
      group: "workspace",
      title: c("Definire il workspace", "Define a workspace"),
      image: "workspace",
      destination: "workspace",
      action: c("Apri Workspace", "Open Workspace"),
      keywords: "target directory path file cartella macchina percorso git repo worktree local ssh workspaceRoot",
      summary: c("Il workspace \xE8 una cartella su un server assegnata al progetto. Quel server pu\xF2 essere diverso sia dal PC o server aperto nell\u2019editor sia dalla macchina che ospita il modello.", "A workspace is a directory on a server assigned to the project. That server may differ from both the computer or server open in your editor and the machine hosting the model."),
      steps: [
        c("Crea o seleziona il progetto. Dalla chat apri Server e cartella, poi Configura workspace. Qui gestisci la destinazione del lavoro anche se il sync Git non \xE8 disponibile; obiettivo e modelli restano nelle impostazioni del progetto.", "Create or select the project. From chat open Server and directory, then Configure workspace. Manage the execution location here even when Git sync is unavailable; the goal and models remain in project settings."),
        c("Per un nuovo progetto scegli il server e lascia vuota la cartella per ottenere una directory personale dedicata. Su un progetto gi\xE0 configurato il campo vuoto pu\xF2 conservare la cartella esistente. Un amministratore pu\xF2 associare un checkout con un percorso relativo disgiunto. Dopo il salvataggio rileggi il percorso completo: cambiare target non trasferisce i file.", "For a new project choose the server and leave the directory blank to obtain a dedicated personal folder. On an already configured project, an empty field can preserve the existing directory. An administrator can bind a checkout with a separate relative path. After saving, review the full path: changing targets does not transfer files."),
        c("Leggi server, cartella e comandi autorizzati. Consulta ramo e commit nel pannello Git. Per Git remoto collega un profilo autorizzato e controlla il remoto prima di sincronizzare. Un repository sul coordinator pu\xF2 usare un worktree separato.", "Read the server, folder and authorized commands. Inspect the branch and commit in the Git panel. For remote Git, link an authorized profile and check the remote before syncing. A repository on the coordinator can use a separate worktree.")
      ],
      caption: c("Il progetto identifica il target e il checkout. Leggi il ramo e lo stato osservato prima della sincronizzazione.", "The project identifies the target and checkout. Inspect the branch and observed status before synchronization."),
      check: c("Il Web mostra la destinazione configurata. Il pannello VS Code riconosce i progetti gi\xE0 associati alla sua cartella. Per cambiare la destinazione condivisa serve l\u2019azione esplicita di un operatore autorizzato.", "The web shows the configured destination. The VS Code panel recognizes projects linked to its folder. Changing the shared destination requires an explicit action by an authorized operator.")
    },
    {
      id: "rc-modules",
      group: "workspace",
      destination: "workspace",
      title: c("Verificare RC e moduli condivisi", "Verify release candidates and shared modules"),
      action: c("Apri Workspace", "Open Workspace"),
      keywords: "rc modulo comune module manifest release candidate review critical worktree integration",
      summary: c("Traccia quali byte del modulo hanno superato le ricette di ciascun progetto. I membri del progetto possono consultare le distinte condivise.", "Track which module bytes passed the integration recipes of each project. Members can inspect shared manifests."),
      steps: [
        c("In Workspace e Git apri \xABConfigura workspace\xBB. In \xABWorkspace, verifiche e destinazione\xBB scegli \xABCheckout Git separato per missione\xBB su un target locale e almeno una ricetta di verifica. Apri \xABRC, moduli e revisione\xBB e attiva \xABCondividi la distinta verificata con i membri del progetto\xBB. Assegna un nome alla RC.", "In Workspace and Git open \u201CConfigure workspace\u201D. Under \u201CWorkspace, checks and target\u201D, select a separate Git checkout per mission on a local target and at least one verification recipe. Open \u201CRelease candidates, modules and review\u201D, enable \u201CShare the verified manifest with project members\u201D and name the candidate."),
        c("Inserisci un percorso relativo per riga in \xABFile critici da leggere\xBB. Con \xABAggiungi modulo\xBB registra nome comune, percorso nel repository e progetto che pubblica il modulo. Nella RC che lo usa indica lo stesso nome e il progetto di origine.", "List one repository-relative path per line under \u201CCritical files to read\u201D. With \u201CAdd module\u201D, record its shared name, path in the repository and publisher project. In the consuming candidate choose the same name and publisher project."),
        c("Promuovi il worktree verificato dal dettaglio missione. Il proprietario operatore o un amministratore pu\xF2 pubblicare il modulo dal Workspace del progetto origine. Per integrare un aggiornamento esegui le prove nella RC dipendente.", "Promote the verified worktree from the mission details. Its operator owner or an administrator can publish the module from the publisher project Workspace. Run the dependent candidate\u2019s own tests to integrate the update.")
      ],
      check: c("Nel Workspace della RC dipendente, \xABNuova versione da integrare\xBB indica un aggiornamento pubblicato. Porta i nuovi byte nel suo checkout con il normale flusso Git, avvia una missione di verifica e controlla che la nuova distinta riporti \xABTestato\xBB e l\u2019ID oggetto atteso.", "In the consuming candidate\u2019s Workspace, \u201CNew version pending integration\u201D flags a published update. Bring the new bytes into its checkout through your normal Git workflow, run verification and check that the new manifest shows \u201CTested\u201D and the expected object ID.")
    },
    {
      id: "git-account",
      image: "workspace",
      caption: c("Il selettore mostra il profilo personale utilizzato in questo progetto. Espandi \u201CAggiungi un account Git\u201D per registrare un\u2019altra identit\xE0.", "The selector shows your profile for this project. Expand \u201CAdd Git account\u201D to register another identity."),
      group: "workspace",
      title: c("Scegliere l\u2019account Git", "Choose a Git account"),
      destination: "workspace",
      action: c("Gestisci i profili Git", "Manage Git profiles"),
      keywords: "multiaccount git github gitlab pat token profilo credenziali credential private git login",
      summary: c("Lo stesso checkout pu\xF2 essere usato con pi\xF9 profili HTTPS. Ogni utente sceglie il proprio profilo per il progetto.", "You can use the same checkout with multiple HTTPS profiles. Each user chooses their own profile for the project."),
      steps: [
        c("Apri Workspace, poi i profili Git. Crea un profilo per il servizio che ospita il repository. Indica un nome che distingua l\u2019identit\xE0 personale da quella di lavoro.", "Open Workspace and find Git profiles. Create a profile for the service hosting the repository. Choose a name that distinguishes personal and work identities."),
        c("Imposta l\u2019host ammesso, il nome utente HTTPS e il token Git attraverso il modulo credenziali. Per il solo download \xE8 sufficiente il permesso di lettura del repository. Per il push occorre un token abilitato alla scrittura.", "Set the allowed host, HTTPS username and Git token in the credential form. Repository read access is sufficient for downloads. A push requires a token with write access."),
        c("Seleziona il profilo per il progetto e verifica che l\u2019host coincida con quello del remote prima del trasferimento. Per lavorare con un\u2019altra identit\xE0, cambia la selezione personale.", "Select the profile for the project and verify that its host matches the remote before transferring data. Switch your personal selection when you intend to use another identity.")
      ],
      check: c("La chiave personale apre la Control Room, l\u2019account del modello paga l\u2019inferenza e il profilo Git autentica il trasferimento del codice. Controlla quale dei tre accessi sta chiedendo la schermata.", "Your personal key opens Control Room, the model account provides inference, and the Git profile authenticates code transfers. Check which of these the current screen requests.")
    },
    {
      id: "git-sync",
      image: "workspace",
      caption: c("Con un profilo selezionato, \u201CVerifica remoto\u201D controlla il ramo prima di proporre le operazioni di sincronizzazione.", "With a profile selected, \u201CCheck remote\u201D inspects the branch before offering sync actions."),
      group: "workspace",
      title: c("Sincronizzare un repository", "Synchronize a repository"),
      destination: "workspace",
      action: c("Controlla il checkout", "Inspect the checkout"),
      keywords: "git pull ff-only fetch push branch diverged fast forward conflitti conflitto",
      summary: c("Controlla il ramo locale, l\u2019upstream e le modifiche del checkout prima di trasferire commit.", "Check the local branch, upstream and checkout changes before transferring commits."),
      steps: [
        c("Apri Workspace e controlla target, percorso del repository, ramo, HEAD e profilo Git selezionato. In una cartella vuota, inserisci URL HTTPS e ramo per clonare il repository. In un checkout gi\xE0 presente scegli \u201CVerifica remoto\u201D.", "Open Workspace and check the target, repository path, branch, HEAD and selected Git profile. In an empty folder, enter an HTTPS URL and branch to clone the repository. For an existing checkout choose \u201CCheck remote\u201D."),
        c("Usa la sincronizzazione in ingresso per avanzare il ramo con un fast-forward. Se la storia diverge o il checkout contiene modifiche bloccanti, esamina i file e integra i commit nel workspace prima di riprovare.", "Use incoming sync to advance the branch by fast-forward. If history diverges or blocking changes exist, review the files and integrate commits in the workspace before trying again."),
        c("Per pubblicare commit, verifica remote e ramo di destinazione e conferma il push. Rileggi lo stato dopo il trasferimento. Un task aperto o un effetto incerto pu\xF2 richiedere attesa o riconciliazione.", "To publish commits, verify the remote and destination branch and confirm the push. Refresh status after the transfer. An active task or uncertain effect may require waiting or reconciliation.")
      ],
      check: c("Il push aggiorna il repository remoto. La distribuzione dell\u2019applicazione passa dalle verifiche, dall\u2019approvazione del digest e dalla ricetta di rilascio.", "A push updates the remote repository. Deploying the application uses verification, digest approval and the release recipe.")
    },
    {
      id: "conversations",
      group: "start",
      title: c("Rinominare o eliminare una conversazione", "Rename or delete a conversation"),
      destination: "control",
      action: c("Apri le conversazioni", "Open conversations"),
      keywords: "thread titolo tooltip cronologia elenco cancellare menu delete rename touch history",
      summary: c("Le azioni sono nel menu \u22EF di ciascuna conversazione del progetto.", "Use the \u22EF menu on each conversation in the project history."),
      steps: [
        c("Passa sul titolo con il mouse o raggiungilo con Tab per leggerlo per intero. Sul telefono apri \u22EF.", "Hover over a title or focus it with Tab to read the full title. On a phone open \u22EF."),
        c("Dal menu puoi esportare la conversazione, rinominarla o scegliere Elimina conversazione. Per eliminarla controlla il titolo e conferma nel dialogo.", "From the menu, export or rename the conversation, or choose Delete conversation. Check the title and confirm in the dialog to delete it.")
      ],
      check: c("Il coordinator protegge le missioni o gli effetti ancora aperti. Lo storico delle prove della missione resta disponibile nel progetto.", "The coordinator protects open missions or effects. Mission evidence remains available in the project.")
    },
    {
      id: "conversation",
      image: "picker",
      caption: c("Ogni riga \xE8 un modello. Il contatore indica gli account e la provenienza della quota disponibile.", "Each row is a model. The counters identify eligible accounts and the source of their available quota."),
      group: "start",
      title: c("Parlare con l\u2019orchestratore", "Talk to the orchestrator"),
      destination: "control",
      action: c("Apri la conversazione", "Open the conversation"),
      keywords: "chat modello thread composer greeting chat Auto mission attachments allegati branch ramo",
      summary: c("Il thread conserva richieste, risposte, allegati e lavoro eseguito anche quando cambi modello.", "The thread keeps requests, replies, attachments and completed work when you switch models."),
      steps: [
        c("Apri o crea la conversazione nel progetto. Scegli il modello. Il coordinator assegna un account autorizzato al momento dell\u2019invio. Con la graffetta allega i file di riferimento e descrivi il risultato desiderato.", "Open or create a conversation in the project. Choose the model. The coordinator assigns an eligible account when you send. Attach reference files using the paperclip and describe the desired outcome."),
        c("Chat risponde alle domande. Per generare file nel workspace scegli Missione e assegna la scrittura al coder. In Auto controlla l\u2019intento che il coordinator ha attribuito al turno.", "Chat answers questions. To generate files in the workspace, choose Mission and grant writing to the coder. In Auto inspect the intent the coordinator assigned to the turn."),
        c("Apri la cronologia per ritrovare un turno. Per esplorare un\u2019alternativa crea un ramo dal messaggio desiderato e scegli in quale conversazione proseguire.", "Open history to find a turn. To explore an alternative, branch from the desired message and choose the conversation to continue.")
      ],
      check: c("Per un documento o un programma cerca i file nella consegna del thread e controlla le prove della missione.", "For a document or program, find the files in the thread delivery and review the mission evidence.")
    },
    {
      id: "task-models",
      group: "mission",
      image: "task-models",
      title: c("Scegliere i modelli per task", "Choose models for each task"),
      destination: "agents",
      action: c("Apri Agenti", "Open Agents"),
      keywords: "pool planner autorizzati sviluppatore ricercatore modelli per task",
      summary: c("Il progetto definisce quali modelli il planner pu\xF2 assegnare agli incarichi di sviluppo e ricerca.", "The project controls which models its planner may assign to development and research tasks."),
      steps: [
        c("In Agenti apri Modelli per task. Spunta i modelli consentiti per ogni ruolo e salva il progetto.", "Open Task models in Agents. Select the models allowed for each role and save the project."),
        c("Per applicare il profilo del progetto attiva \xABUsa le preferenze di lavoro del team\xBB. Il planner riceve una preferenza per Astra nelle decisioni complesse, Sol nelle implementazioni circoscritte, Hydrogen per frontend e testi, Gemma nei batch a bassa criticit\xE0. La preferenza vale soltanto per i modelli che hai gi\xE0 autorizzato per quel ruolo.", "Enable \u201CUse team workload preferences\u201D to apply the project profile. The planner receives preferences for Astra for complex decisions, Sol for focused implementation, Hydrogen for frontend and copy, and Gemma for low-risk batch work. The preference applies only to models already authorized for that role."),
        c("Allega il piano alla missione. Se due incarichi richiedono modelli diversi, descrivi nel piano i requisiti di ciascuno.", "Attach the plan to the mission. If two tasks call for different models, describe their requirements in the plan."),
        c("Apri il dettaglio del task per vedere il modello assegnato e il tentativo eseguito. Le scritture sullo stesso workspace avvengono in sequenza.", "Open a task to see its assigned model and actual attempt. Writes to the same workspace run in sequence.")
      ],
      caption: c("Le scelte valgono per questo progetto. Ogni ruolo conserva il suo modello predefinito.", "These choices apply to this project. Each role keeps its default model."),
      check: c("L\u2019assegnazione rimane consultabile nel piano della missione. Il coordinator verifica accesso, target e capacit\xE0 prima dell\u2019esecuzione.", "The mission plan retains the assignment. The coordinator checks access, target and capabilities before execution.")
    },
    {
      id: "agents",
      group: "mission",
      title: c("Assegnare e seguire gli agenti", "Assign and follow agents"),
      image: "agents",
      destination: "agents",
      action: c("Apri Agenti", "Open Agents"),
      keywords: "orchestrazione squadra team planner coder reviewer researcher tester model switch role agente task strumenti",
      summary: c("I ruoli stabiliscono chi pianifica, scrive e revisiona. Ogni task conserva la rotta effettivamente usata e i propri eventi.", "Roles determine who plans, writes and reviews. Each task records the route actually used and its own events."),
      steps: [
        c("Nelle impostazioni del progetto assegna orchestratore, coder e reviewer compatibili. In Agenti controlla la configurazione del progetto e scegli la missione che vuoi seguire.", "Assign compatible orchestrator, coder and reviewer routes in project settings. In Agents review the project team and select the mission to follow."),
        c("In Agenti \u2192 Squadra del progetto apri \u201CModifica ruoli e limiti\u201D. Aggiungi i ruoli adatti al progetto, le istruzioni e i modelli compatibili. Salva la squadra. Il planner assegna le istanze ai ruoli e il coordinator applica strumenti, budget e permessi.", "In Agents \u2192 Project team open \u201CEdit roles and limits\u201D. Add the roles, instructions and compatible models needed by the project. Save the team. The planner assigns instances to roles and the coordinator applies tools, budgets and permissions."),
        c("Apri un task per leggere obiettivo, dipendenze, modello, account e stato. Le deleghe rispecchiano il piano deciso per la missione. Una chat semplice pu\xF2 terminare con una sola risposta diretta.", "Open a task to see its objective, dependencies, model, account and state. Delegation follows the mission plan. A simple chat may complete with one direct answer."),
        c("Usa i controlli disponibili sul task per inviare istruzioni, sospendere o scegliere una rotta compatibile; usa i controlli di missione per guidare l\u2019intera squadra. Controlla il nuovo stato nel registro.", "Use the task controls to send instructions, pause or choose a compatible route. Use mission controls to steer the whole team. Check the new state in the journal.")
      ],
      caption: c("Nella vista Agenti, passa dalla configurazione dei ruoli alla squadra della missione selezionata.", "In Agents, move from project role assignments to the tasks of the selected mission."),
      check: c("Un coder autorizzato pu\xF2 scrivere nel workspace. Il reviewer verifica con una rotta compatibile con la sola lettura. Il controller esegue le ricette configurate.", "An authorized coder can write to the workspace. The reviewer verifies through a route compatible with read-only work. The controller runs the configured recipes.")
    },
    {
      id: "team-profile",
      group: "mission",
      title: c("Creare la squadra del progetto", "Build the project team"),
      destination: "agents",
      action: c("Configura la squadra", "Configure the team"),
      image: "team-profile-rc6",
      keywords: "128 agenti task ruoli frontend backend QA budget parallelismo modelli team profile roles limits",
      summary: c("Un ruolo descrive un incarico; il piano pu\xF2 creare pi\xF9 agenti dello stesso ruolo. La squadra \xE8 versionata e appartiene al progetto.", "A role describes an assignment; a plan can create multiple agents with that role. The team is versioned and belongs to the project."),
      steps: [
        c("Apri Agenti, poi \u201CModifica ruoli e limiti\u201D nella Squadra del progetto. Aggiungi un ruolo, per esempio Frontend, e scrivi il risultato atteso nelle istruzioni.", "Open Agents, then \u201CEdit roles and limits\u201D in Project team. Add a role, such as Frontend, and describe its expected result in the instructions."),
        c("Scegli la classe operativa: lettura, modifica o revisione. Controlla i modelli ammessi e, in \u201CStrumenti e delega\u201D, gli strumenti e la possibilit\xE0 di proporre sottotask. Il nome di un ruolo non concede privilegi.", "Choose an execution class: read, write or review. Check its allowed models and, under \u201CTools and delegation\u201D, tools and permission to propose subtasks. A role name does not grant privileges."),
        c("Apri \u201CDimensione della squadra e budget\u201D. Puoi ammettere fino a 128 task logici e fino a 16 attivi. Chiamate, token, durata e profondit\xE0 della delega sono limiti condivisi: prepara un budget sufficiente anche per pianificazione e review.", "Open \u201CTeam size and budget\u201D. You can admit up to 128 logical tasks and up to 16 active tasks. Calls, tokens, duration and delegation depth are shared limits: leave enough budget for planning and review."),
        c("Salva e avvia una missione. Leggi separatamente task pianificati, attivi, in attesa e conclusi. GPU, quota e isolamento possono ridurre il parallelismo effettivo. Un limite scelto esplicitamente nell\u2019Autonomia vale per quella missione.", "Save and start a mission. Read planned, active, waiting and completed tasks separately. GPU capacity, quota and isolation may reduce actual concurrency. An explicit Autonomy limit applies to that mission.")
      ],
      caption: c("Editor della squadra RC6 su un progetto di esempio. Ruoli, modelli e limiti vengono salvati nel coordinator.", "RC6 team editor on an example project. Roles, models and limits are saved in the coordinator."),
      check: c("Se un collega ha modificato la versione, ricarica e confronta la configurazione prima di salvare. I profili personali esclusi dall\u2019orchestrazione non diventano disponibili aggiungendoli al ruolo.", "If a colleague changed the version, reload and compare settings before saving. Adding a personal profile to a role does not make it eligible for orchestration.")
    },
    {
      id: "mission-access",
      group: "mission",
      title: c("Condividere il controllo di una missione", "Share control of a mission"),
      destination: "agents",
      action: c("Apri la missione e i permessi", "Open mission permissions"),
      image: "mission-access-rc6",
      keywords: "cooper funboy collega grant view steer approve release collaborazione permessi condivisi",
      summary: c("La membership del progetto e il controllo di una missione sono concessioni distinte. Il titolare sceglie chi pu\xF2 leggere, guidare, approvare o rilasciare.", "Project membership and control of a mission are separate grants. Its owner chooses who can view, guide, approve or release."),
      steps: [
        c("Aggiungi il collega al progetto tramite \u201CAggiungi developer\u201D. Apri la missione da condividere e il pannello dei permessi.", "Add the colleague to the project using \u201CAdd developer\u201D. Open the mission to share and its permissions panel."),
        c("Concedi solo le azioni necessarie: leggere il dossier, guidare e mettere in pausa, approvare operazioni, rilasciare. Un viewer resta in lettura. Salva i permessi.", "Grant only the required actions: view the dossier, guide and pause, approve operations, release. A viewer remains read-only. Save the permissions."),
        c("Il collega apre la missione condivisa e usa i controlli autorizzati. Le azioni conservano l\u2019identit\xE0 di chi le ha richieste. In caso di stato cambiato, ricarica prima di ripetere il comando.", "The colleague opens the shared mission and uses authorized controls. Actions retain the requesting identity. If state has changed, reload before repeating a command."),
        c("Per revocare l\u2019accesso modifica i permessi della stessa missione. Conversazioni private, fonti e credenziali continuano a rispettare i propri accessi.", "To revoke access, edit the same mission permissions. Private conversations, sources and credentials retain their own access rules.")
      ],
      caption: c("Permessi di una missione di esempio: consultazione, steering, approvazione e rilascio restano separati.", "Example mission permissions: viewing, steering, approval and release remain separate."),
      check: c("La revoca impedisce nuove azioni non autorizzate; non annulla effetti gi\xE0 inviati a un esecutore. Ispeziona e riconcilia un\u2019operazione incerta prima di ripartire.", "Revocation prevents new unauthorized actions; it does not undo effects already sent to an executor. Inspect and reconcile uncertain operations before resuming.")
    },
    {
      id: "task-discussion",
      group: "mission",
      title: c("Seguire discussione e deleghe dei task", "Follow task discussions and delegation"),
      destination: "agents",
      action: c("Apri il dettaglio dei task", "Open task details"),
      image: "task-discussion-rc6",
      keywords: "mailbox discussione messaggi agente orchestratore sottotask delega parent branch steering ack",
      summary: c("Il dettaglio del task collega incarico, strumenti, discussione, diff e prove. I sottotask condividono budget e limiti della missione.", "Task details connect assignments, tools, discussion, diffs and evidence. Subtasks share the mission budget and limits."),
      steps: [
        c("Seleziona la missione e apri un task. Usa \u201CDiscussione\u201D per leggere i messaggi conservati dal coordinator; controlla mittente, momento e riferimenti.", "Select a mission and open a task. Use \u201CDiscussion\u201D to read messages retained by the coordinator; inspect sender, time and references."),
        c("Se hai il permesso di guidare la missione, invia un chiarimento dal pannello. Un messaggio inviato non prova che l\u2019agente l\u2019abbia gi\xE0 letto: verifica la ricezione e il successivo lavoro osservato.", "If you may guide the mission, send a clarification from the panel. Sending a message does not prove that the agent has read it: check acknowledgement and subsequent observed work."),
        c("Un ruolo autorizzato pu\xF2 proporre sottotask entro profondit\xE0 e budget. Segui il ramo e le dipendenze; interrompere un ramo non deve cancellare il lavoro indipendente dei fratelli.", "An authorized role can propose subtasks within depth and budget limits. Follow its branch and dependencies; stopping a branch should preserve independent sibling work."),
        c("Confronta Risultato, Attivit\xE0, Diff e Prove. Una descrizione del lavoro o un messaggio fra agenti non sostituisce la lettura del codice e i test sul candidato.", "Compare Result, Activity, Diff and Evidence. A work report or message between agents does not replace code inspection and tests on the candidate.")
      ],
      caption: c("Discussione di un task di esempio. L\u2019interfaccia mostra messaggi osservati, senza inventare dialoghi o ragionamenti interni.", "Example task discussion. The interface shows observed messages without inventing dialogue or private reasoning."),
      check: c("Dopo un\u2019interruzione controlla stato e ricevute. Il recupero conserva i messaggi ma non ripete alla cieca strumenti gi\xE0 inviati.", "After interruption, inspect state and receipts. Recovery retains messages but does not blindly replay dispatched tools.")
    },
    {
      id: "parallel-writers",
      group: "mission",
      title: c("Integrare il lavoro di pi\xF9 writer", "Integrate multiple writers"),
      destination: "agents",
      action: c("Controlla writer e candidato", "Inspect writers and candidate"),
      keywords: "worktree Git parallelo isolamento integrazione conflitto merge candidato test review branch",
      summary: c("Su Git locale, i writer possono lavorare in worktree separati. Il coordinator integra i risultati e verifica il candidato comune.", "On local Git, writers can work in separate worktrees. The coordinator integrates their results and verifies the combined candidate."),
      steps: [
        c("Configura un workspace Git locale con isolamento e ricette di verifica. Nella squadra imposta quanti writer isolati possono essere attivi, entro il limite dei task.", "Configure a local Git workspace with isolation and verification recipes. Set the number of active isolated writers in the team, within the task limit."),
        c("Apri i task per controllare workspace effettivo, commit base e candidato. Due task distinti devono identificare worktree distinti.", "Open tasks to inspect the actual workspace, base commit and candidate. Separate tasks should identify separate worktrees."),
        c("Attendi l\u2019integrazione nel candidato della missione, poi review e test sulla combinazione. Un test passato nel worktree di un writer non verifica la combinazione.", "Wait for integration into the mission candidate, followed by review and tests of the combination. Passing tests in a writer worktree does not verify the combination."),
        c("In caso di conflitto ispeziona ricevuta, commit e diff conservati; non forzare una consegna. Sui target SSH o non isolabili i writer restano seriali.", "On conflict, inspect the retained receipt, commits and diffs; do not force delivery. Writers remain serial on SSH or non-isolatable targets.")
      ],
      check: c("La pulizia automatica dei worktree figli e il recupero guidato di tutti i conflitti non sono ancora disponibili. Conserva i checkout che servono a ispezionare o riprendere il lavoro.", "Automatic child-worktree cleanup and guided recovery for all conflicts are not yet available. Retain checkouts needed to inspect or resume work.")
    },
    {
      id: "permissions",
      group: "mission",
      title: c("Autonomia e approvazioni", "Autonomy and approvals"),
      destination: "control",
      action: c("Apri la missione", "Open the mission"),
      keywords: "autonomy scrittura comandi release approval owner permission sandbox",
      summary: c("Ogni missione riceve autorizzazioni esplicite e un budget. Una richiesta dell\u2019agente pu\xF2 creare un\u2019approvazione in attesa.", "Each mission has explicit permissions and a budget. An agent request can create a pending approval."),
      steps: [c("Apri Autonomia dal composer. Abilita le operazioni richieste dal lavoro e imposta i limiti di chiamate, output o iterazioni disponibili.", "Open Autonomy from the composer. Enable operations needed by the task and set the available call, output or iteration limits."), c("Avvia la missione e apri l\u2019eventuale richiesta di approvazione. Leggi azione, target e contesto prima di decidere.", "Start the mission and open any approval request. Read the action, target and context before deciding."), c("Approva o nega la singola richiesta. Controlla stato ed evidenze per vedere come l\u2019agente ha proseguito.", "Approve or deny the request. Review state and evidence to see how the agent proceeded.")],
      check: c("I comandi disponibili provengono dalle ricette registrate sul target. La richiesta in chat descrive il lavoro e il coordinator verifica il permesso effettivo.", "Available commands come from recipes registered on the target. The chat request describes the work, and the coordinator checks the effective permission.")
    },
    {
      id: "journey",
      group: "mission",
      title: c("Leggere il percorso e il dossier", "Read the journey and dossier"),
      image: "journey",
      destination: "journey",
      action: c("Apri il percorso", "Open Journey"),
      keywords: "events thread run journal dossier trace prompt evidence storico pianificazione fonti manifest",
      summary: c("Il percorso collega richiesta, fonti, decisione, inferenza, task e verifiche agli eventi della singola esecuzione.", "The journey links a request, sources, decisions, inference, tasks and checks to the events of one run."),
      steps: [c("Seleziona la conversazione e apri il percorso della missione. Usa lo storico per raggiungere esecuzioni precedenti.", "Select the conversation and open the mission journey. Use history to reach earlier runs."), c("Apri i nodi del percorso per controllare fonti incluse, rotta realmente selezionata, task e verifiche. Nel dettaglio cronologico scegli l\u2019evento da esaminare.", "Open journey nodes to inspect included sources, the actual route, tasks and checks. Select an event in the timeline to inspect it."), c("Apri il dossier per confrontare tentativi e prove. I manifest del contesto identificano il prompt assemblato per ciascuna rotta, insieme alle fonti e alle omissioni.", "Open the dossier to compare attempts and evidence. Context manifests identify the prompt assembled for each route, together with its sources and omissions.")],
      caption: c("Seleziona una fase del percorso per raggiungere la relativa osservazione nel dossier.", "Select a stage in the journey to inspect its corresponding observation in the dossier."),
      check: c("L\u2019assenza di verifiche indica che quella run non ha registrato test. Per un risultato consegnabile controlla anche la sezione file del thread.", "An empty verification section means the run recorded no tests. For a deliverable, also check the thread\u2019s files section.")
    },
    {
      id: "candidate-review",
      group: "mission",
      title: c("Seguire la review e i test del candidato", "Trace a candidate review and its tests"),
      destination: "journey",
      action: c("Apri il percorso del progetto", "Open the project journey"),
      keywords: "review read_file diff codice ricetta verificata reviewed files critical read evidenceId reviewEvidenceIds",
      image: "journey",
      caption: c("Apri il task di revisione dal percorso. Per vedere il diff dell\u2019intera missione torna alla vista senza un task selezionato.", "Open the review task from the journey. Return to the whole mission to see the candidate diff."),
      summary: c("Parti dalla missione che ha prodotto il candidato. Puoi collegare i file letti dal revisore alle prove eseguite sul suo worktree.", "Start with the mission that produced the candidate. You can trace the reviewer\u2019s file reads to the checks run on that worktree."),
      steps: [
        c("Apri Journey nel progetto e scegli la missione. Nel task di revisione cerca le letture dei file critici mediante yed1z_read_file. Confronta percorsi e digest registrati con i file richiesti nel profilo RC.", "Open Journey in the project and select the mission. In the review task, inspect the critical-file reads made with yed1z_read_file. Compare the recorded paths and digests with the files requested in the candidate profile."),
        c("Nella vista dell\u2019intera missione apri \xABCandidato Git isolato\xBB. Controlla il commit base e il candidato, espandi \xABFile modificati\xBB e scegli \xABApri differenze verificate\xBB per leggere la patch registrata.", "In the full mission view, find \u201CIsolated Git candidate\u201D. Check the base and candidate commits, expand the changed files and choose \u201COpen verified diff\u201D to read the recorded patch."),
        c("In \xABVerifiche ed evidenze\xBB apri il risultato di ogni ricetta. In Workspace e Git, espandi \xABDistinta, commit e prove\xBB della stessa RC. Abbina runId e candidateCommit alla missione, poi cerca gli ID in reviewEvidenceIds e nelle voci integrationTests.", "Under \u201CChecks and evidence\u201D, open each recipe result. In Workspace and Git expand \u201CManifest, commits and evidence\u201D for the same candidate. Match runId and candidateCommit to the mission, then locate the IDs under reviewEvidenceIds and integrationTests.")
      ],
      check: c("Prima di promuovere il candidato accerta che le ricette richieste abbiano esito positivo su quel commit. Il digest dell\u2019artefatto identifica i byte da approvare per il rilascio.", "Before promotion, confirm that all required recipes passed on that commit. The artifact digest identifies the bytes to approve for release.")
    },
    {
      id: "delivery",
      group: "mission",
      title: c("Scaricare, verificare e rilasciare", "Download, verify and release"),
      destination: "releases",
      action: c("Apri consegne e rilasci", "Open deliveries and releases"),
      keywords: "download zip binary artifact digest manifest build test release deploy health rollback promotion file documenti",
      summary: c("La consegna raccoglie i file prodotti. Il dossier collega le prove al candidato che pu\xF2 essere approvato per il rilascio.", "Delivery collects the generated files. The dossier links evidence to the candidate that can be approved for release."),
      steps: [c("Nel thread apri i file consegnati e scarica il singolo documento o lo ZIP. Leggi nome, provenienza e impronta quando disponibile.", "Open delivered files in the thread and download an individual document or the ZIP. Review its name, provenance and digest when available."), c("Apri i risultati delle ricette di verifica e il diff. Per un worktree isolato controlla il commit candidato prima della promozione.", "Open verification recipe results and the diff. For an isolated worktree check the candidate commit before promotion."), c("Se il progetto ha una ricetta di rilascio, approva l\u2019artefatto identificato dal digest. Segui il deploy e la verifica della versione. Per un ripristino controlla l\u2019artefatto attestato dal rollback.", "If the project has a release recipe, approve the artifact identified by its digest. Follow deployment and version verification. For a rollback, inspect the identity of the restored artifact.")],
      check: c("Se trovi una promessa in chat senza un file, controlla modalit\xE0 Missione, permesso di scrittura, target e stato del task coder nel dossier.", "If chat promises a file but none appears, check Mission mode, write permission, target and coder task status in the dossier.")
    },
    {
      id: "recovery",
      group: "mission",
      title: c("Riprendere dopo un\u2019interruzione", "Recover after an interruption"),
      destination: "journey",
      action: c("Ispeziona gli effetti", "Inspect effects"),
      keywords: "quarantine quarantena receipt uncertain riconciliazione riconciliare stop restart pausa guasto",
      summary: c("Un timeout pu\xF2 lasciare un comando o una commutazione in esecuzione. Il journal conserva l\u2019identit\xE0 dell\u2019operazione.", "A timeout can leave a command or model switch running. The journal retains the operation identity."),
      steps: [c("Apri la missione interrotta e leggi ID, target, ricevuta e ultima fase osservata. Ispeziona lo stato reale del workspace o del nodo.", "Open the interrupted mission and read its ID, target, receipt and last observed phase. Inspect the actual workspace or node."), c("L\u2019operatore verifica la terminazione dell\u2019esecutore precedente e gli effetti applicati. Registra esito ed evidenza nella riconciliazione.", "The operator checks that the previous executor has stopped and determines which effects were applied. Record the outcome and evidence in reconciliation."), c("Quando la risorsa torna disponibile, riprendi dal checkpoint o avvia il lavoro successivo. Controlla il nuovo tentativo nel dossier.", "When the resource becomes available, resume from its checkpoint or start the next task. Inspect the new attempt in the dossier.")],
      check: c("La quarantena protegge anche altri progetti che usano la stessa risorsa. Un workspace disgiunto pu\xF2 proseguire quando i suoi prerequisiti sono soddisfatti.", "Quarantine also protects other projects sharing the resource. An independent workspace can proceed once its prerequisites are satisfied.")
    },
    {
      id: "knowledge",
      group: "admin",
      title: c("Documenti, memorie e ricerca", "Documents, memory and search"),
      destination: "knowledge",
      action: c("Apri Knowledge", "Open Knowledge"),
      keywords: "embedding encoder memorilla memory approve publish revoke knowledge RAG search version fonte",
      summary: c("Gli allegati documentano il lavoro. Le memorie approvate conservano conoscenza riutilizzabile con ambito e proprietario espliciti.", "Attachments document the work. Approved memories preserve reusable knowledge with an explicit scope and owner."),
      steps: [c("Carica un documento nel progetto o allegalo al messaggio. Per una regola riutilizzabile crea una memoria indicando tipo, contenuto e visibilit\xE0.", "Upload a document to the project or attach it to a message. For a reusable rule, create a memory with its type, content and visibility."), c("Rivedi la proposta prima di approvarla per il progetto. Cerca per domanda e apri la citazione per leggere fonte e revisione accessibili.", "Review the proposal before approving it for the project. Search with a question and open its citation to read the accessible source and revision."), c("Se necessario modifica, ritira o elimina la memoria. Per la ricerca semantica configura l\u2019encoder e aggiorna l\u2019indice dalle azioni disponibili.", "Edit, retire or delete the memory as needed. For semantic search configure the encoder and refresh the index through the available actions.")],
      check: c("Il contesto di una run elenca le fonti effettivamente incluse. Un testo ritirato o la cui visibilit\xE0 \xE8 cambiata pu\xF2 risultare indisponibile nel dossier storico.", "A run\u2019s context lists the sources actually included. Retired text or a source whose visibility changed may become unavailable in a historical dossier.")
    },
    {
      id: "context",
      group: "admin",
      title: c("Harness in VS Code, bozze e contesto", "VS Code harness, drafts and context"),
      destination: "control",
      action: c("Apri il thread", "Open the thread"),
      keywords: "VS Code VSIX editor Remote SSH conflict draft bozza handoff checkpoint token finestra context manifest",
      summary: c("Continua lo stesso progetto e thread con la stessa identit\xE0. I checkpoint registrano vincoli attuali, correzioni e lavoro aperto.", "Continue the same project and thread with the same identity. Checkpoints record current constraints, corrections and open work."),
      steps: [c("Nel rapporto del contesto apri Stato del lavoro. Descrivi il vincolo vigente e la decisione superata. Quando cambi modello, rileggi il budget e le omissioni nel nuovo manifest.", "Open Work state from the context report. Record the current constraint and superseded decision. On a model change check the budget and omissions in the new manifest."), c("Installa il VSIX. In VS Code esegui \u201Cyed1z: Collega il gateway\u201D con la stessa origine e chiave personale. In Remote SSH considera la raggiungibilit\xE0 dal contesto dell\u2019estensione.", "Install the VSIX. In VS Code run \u201Cyed1z: Collega il gateway\u201D with the same origin and personal key. With Remote SSH check reachability from the extension host."), c("Riapri progetto e thread. Confronta le versioni se due finestre modificano la stessa bozza. Dal menu dell\u2019editor puoi aggiungere una selezione al contesto del progetto.", "Reopen the project and thread. Compare versions if two windows edit the same draft. From the editor menu you can add a selection to the project context."), c("Il pannello mostra progetto, conversazione, modello e composer. Il tema Sistema segue il tema di VS Code; una scelta esplicita chiaro/scuro continua a prevalere. Conversazioni apre lo storico; il menu Strumenti contiene agenti, Journey, conoscenza e consegne. Squadra apre il dettaglio dei task senza sottrarre una colonna permanente alla chat.", "The panel shows the project, conversation, model and composer. System theme follows VS Code; an explicit light/dark preference still takes priority. Conversations opens history; Harness tools contains agents, Journey, knowledge and deliveries. Team opens task details without taking a permanent column from chat."), c("File, Git, terminale, diff ed estensioni appartengono a VS Code. In Workspace puoi aprire Explorer, Source Control e Remote Explorer della finestra corrente. Le viste non disponibili restano disabilitate; Aggiorna viste dell\u2019editor ripete il controllo.", "Files, Git, terminal, diffs and extensions belong to VS Code. In Workspace you can open Explorer, Source Control and Remote Explorer for the current window. Unavailable views stay disabled; Refresh editor views checks them again."), c("Associa cartella dell\u2019editor confronta macchina e percorso con il server del progetto. Il cambio non \xE8 automatico. Per importare server o gestire le identit\xE0 Git del gateway apri il portale dal pannello: le credenziali native dell\u2019editor restano separate.", "Bind editor folder compares the machine and directory with the project server. The change is never automatic. To import servers or manage gateway Git identities open the portal from the panel: native editor credentials remain separate.")],
      check: c("Il manifest registra il prompt assemblato per il tentativo. L\u2019utente pu\xF2 controllare ci\xF2 che \xE8 entrato nella nuova finestra del modello.", "The manifest records the prompt assembled for an attempt. It lets you inspect what was included in the new model window.")
    },
    {
      id: "cluster",
      group: "admin",
      title: c("Leggere telemetria, coda e motori", "Read telemetry, queues and engines"),
      destination: "infrastructure",
      action: c("Apri il cluster", "Open the cluster"),
      keywords: "dashboard telemetry rpm mesh Strix GPU CUDA node bridge memory slot load idle queue switch stop",
      summary: c("Il monitor mostra misure dei nodi. Il router prenota i gruppi fisici che servono alla singola richiesta.", "The monitor shows node observations. The router reserves the physical groups needed by each request."),
      steps: [c("Apri il monitor o Cluster. Controlla nodo, ora del campione e stato di temperatura, ventole, memoria e rete. Cerca il valore osservato pi\xF9 recente se la sonda \xE8 indisponibile.", "Open the monitor or Cluster. Check the node, sample time and readings for temperature, fans, memory and network. Look for the latest observed value if a probe is unavailable."), c("Apri disponibilit\xE0 e coda per distinguere occupazione del motore, dell\u2019account e delle risorse. Il lavoro Dual Strix pu\xF2 richiedere entrambi i nodi; la GPU CUDA ha un gruppo separato.", "Inspect availability and queue to distinguish engine, account and resource occupancy. Dual Strix work can require both nodes; CUDA has a separate group."), c("Per una commutazione, verifica il motore richiesto e le richieste in corso. Usa i controlli del gateway con il ruolo autorizzato e segui l\u2019esito registrato.", "For a switch, verify the requested engine and current requests. Use the gateway controls under an authorized role and follow the recorded outcome.")],
      check: c("Un modello configurato pu\xF2 trovarsi in standby. I campioni datati hanno un orario e le metriche sconosciute rimangono distinte dalle misure a zero.", "A configured model can be on standby. Older samples have timestamps, and unknown metrics are distinct from measured zeroes.")
    },
    {
      id: "gpu-residency",
      group: "admin",
      title: c("Controllare quale modello occupa la GPU", "Check which model occupies the GPU"),
      destination: "infrastructure",
      action: c("Apri Dashboard cluster", "Open Cluster dashboard"),
      keywords: "gpu residency residenza vram eviction osservazione cuda 3090 Dual Strix quarantine",
      summary: c("La Dashboard cluster riunisce l\u2019ultima telemetria dei nodi, lo stato dei servizi configurati e i gruppi di risorse richiesti dalle rotte.", "The Cluster dashboard brings together the latest node telemetry, the state of configured services and the resource groups routes require."),
      steps: [
        c("In \xABResidenza di modelli e servizi\xBB, se configurata, individua il provider e leggi lo stato. \xABResidente\xBB indica che il controllo ha trovato il modello pronto. \xABStandby\xBB indica un modello da caricare. \xABSconosciuto\xBB indica che manca una conferma.", "Under \u201CModel and service residency\u201D, when configured, find the provider and read its state. \u201CResident\u201D means the readiness check found the model. \u201CStandby\u201D means it needs loading. \u201CUnknown\u201D means readiness could not be confirmed."),
        c("Leggi la modalit\xE0 accanto al servizio. \xABOsservazione\xBB lascia la rimozione automatica disabilitata. \xABCambio automatico con verifica di ammissione\xBB richiede un controllo aggiornato sul nodo. \xABLifecycle configurato\xBB indica che l\u2019esclusivit\xE0 fisica \xE8 ancora da verificare.", "Read the mode beside the service. \u201CObserve only\u201D disables automatic eviction. \u201CAutomatic switch requires a fresh admission check\u201D calls for a fresh check on the node. \u201CConfigured lifecycle\u201D indicates that physical exclusivity still needs verification."),
        c("Nella scheda del nodo confronta \xABOsservato\xBB, memoria GPU e utilizzo GPU. Per vedere il gruppo riservato dalla rotta apri \xABRisorse condivise e parallelismo\xBB. Un lavoro Dual Strix pu\xF2 prenotare entrambi gli Strix mentre la RTX 3090 serve una rotta indipendente.", "On the node card compare the observation time, GPU memory and GPU utilization. Find the group reserved by the route under \u201CShared resources and parallelism\u201D. A Dual Strix job can reserve both Strix nodes while the RTX 3090 serves an independent route.")
      ],
      check: c("Una GPU con utilizzo 0% pu\xF2 tenere in memoria un modello. Per decidere se commutarlo considera insieme residenza, et\xE0 del campione e ammissione. Con il ruolo operatore puoi richiedere una nuova lettura con \xABAggiorna telemetria\xBB.", "A GPU at 0% utilization can still hold a model in memory. Use residency, sample age and admission together when deciding whether to switch. Operators can request a new reading with \u201CRefresh telemetry\u201D.")
    },
    {
      id: "clients",
      group: "admin",
      title: c("Usare le API e Copilot Chat", "Use the API and Copilot Chat"),
      destination: "models",
      action: c("Controlla gli ID modello", "Inspect model IDs"),
      keywords: "Copilot OpenAI-compatible /v1/models /v1/chat/completions Responses API JSON Bearer curl discovery",
      summary: c("Un client pu\xF2 usare direttamente le rotte HTTP autorizzate tramite il gateway di inferenza.", "A client can call authorized HTTP routes directly through the inference gateway."),
      steps: [c("Dalla dashboard scarica la configurazione JSON per Copilot Chat e associa la tua chiave yed1z nel client. Per un altro client imposta la base /v1 del gateway di inferenza.", "Download the Copilot Chat JSON configuration from the dashboard and associate your yed1z key in the client. For another client set the inference gateway\u2019s /v1 base."), c("Richiedi GET /v1/models con autenticazione Bearer. Copia l\u2019ID esatto. Per pi\xF9 account con lo stesso nome seleziona l\u2019ID della rotta desiderata.", "Call GET /v1/models with Bearer authentication. Copy the exact ID. For multiple accounts with the same model name select the intended route ID."), c("Invia un messaggio breve a /v1/chat/completions, oppure usa Responses con una rotta compatibile. Attiva streaming, immagini o tool solo quando sono supportati.", "Send a short message to /v1/chat/completions, or use Responses on a compatible route. Enable streaming, images or tools when supported.")],
      check: c("Il catalogo del client dipende dalla chiave personale. Se un modello compare nella dashboard ma il client lo rifiuta, confronta l\u2019ID richiesto, l\u2019account e le capacit\xE0.", "A client\u2019s catalog depends on its personal key. If a dashboard model is rejected in the client, compare the requested ID, account and capabilities.")
    },
    {
      id: "local-node",
      group: "admin",
      title: c("Collegare un nodo di inferenza", "Connect an inference node"),
      destination: "connections",
      action: c("Collega un servizio locale", "Connect a local service"),
      keywords: "bridge engine GPU LAN tunnel SSH URL inference adapter scheduler load admission",
      summary: c("Il bridge espone il catalogo e l\u2019inferenza di un motore remoto al coordinator. Il target di esecuzione identifica separatamente il workspace.", "The bridge exposes a remote engine\u2019s catalog and inference to the coordinator. The execution target identifies the workspace separately."),
      steps: [c("Sul nodo configura il bridge con l\u2019endpoint del motore, la credenziale di ingresso e i gruppi hardware effettivamente coinvolti. Conserva il journal del nodo fra gli aggiornamenti.", "On the node configure the bridge with its engine endpoint, ingress credential and the hardware groups involved. Preserve the node journal across upgrades."), c("In Account e connessioni scegli il protocollo del servizio. Inserisci l\u2019URL del bridge raggiungibile dal coordinator e la credenziale prevista. Per un motore locale gi\xE0 registrato puoi rilevare i servizi configurati.", "Choose the service protocol in Accounts and connections. Enter the coordinator-reachable bridge URL and the required credential. For a previously registered local engine you can detect configured services."), c("Completa la discovery e confronta i modelli con quelli del nodo. Verifica una generazione breve, poi controlla nel cluster quale risorsa \xE8 stata utilizzata e quali metriche sono disponibili.", "Complete discovery and compare the models with those on the node. Test a short generation, then check which resource was used and what metrics are available in Cluster.")],
      check: c("I motori che condividono memoria devono usare gli stessi gruppi fisici. Due bridge indipendenti richiedono un dominio di ammissione comune per arbitrare la GPU.", "Engines sharing memory need the same physical groups. Independent bridges need a shared admission domain to arbitrate the GPU.")
    },
    {
      id: "users",
      group: "admin",
      title: c("Gestire utenti, ruoli e accessi", "Manage users, roles and access"),
      destination: "connections",
      action: c("Apri gli account", "Open accounts"),
      keywords: "admin amministratore users access ruoli delega viewer membri membership token new user",
      summary: c("La membership del progetto abilita le risorse di progetto. Le conversazioni personali e gli account di inferenza mantengono il proprio proprietario.", "Project membership grants access to project resources. Personal conversations and inference accounts retain their owner."),
      steps: [c("Come amministratore apri la gestione utenti da Account e connessioni. Crea l\u2019utente con il ruolo adatto e consegnagli la chiave personale restituita alla creazione.", "As an administrator open user management in Accounts and connections. Create the user with the appropriate role and deliver the personal key returned at creation."), c("Nelle impostazioni del progetto indica i membri autorizzati. Per condividere un metodo o una decisione, approva esplicitamente una memoria con ambito progetto.", "In project settings specify authorized members. To share a method or decision, explicitly approve a project-scoped memory."), c("Dalla scheda dell\u2019account di inferenza apri Accesso e controlla chi pu\xF2 usarlo. Verifica la visibilit\xE0 dal catalogo del collaboratore; quando cambia il team rimuovi la relativa delega.", "Open Access on the inference account to review who may use it. Check visibility in the colleague\u2019s catalog; remove the relevant grant when the team changes.")],
      check: c("La stessa chiave identifica lo stesso utente applicativo in ogni finestra. Usa utenti distinti per attribuire approvazioni e rilasci alle persone corrette.", "The same key identifies the same application user in each window. Use distinct users to attribute approvals and releases to the appropriate people.")
    },
    {
      id: "maintenance",
      group: "admin",
      title: c("Aggiornare, salvare e ripristinare", "Update, back up and restore"),
      destination: "infrastructure",
      action: c("Controlla lo stato del servizio", "Check service status"),
      keywords: "backup journal SQLite state upgrade restore rollback install server CLI node receipts health migrate",
      summary: c("Un aggiornamento del coordinator coinvolge binari, stato privato ed esecutori. Identifica versione e unit\xE0 effettiva prima del passaggio.", "A coordinator upgrade involves bundles, private state and executors. Identify the actual version and service unit before switching."),
      steps: [c("Controlla health, missioni, operazioni incerte e richieste dei client. Concorda una finestra per sospendere i nuovi ingressi e terminare il lavoro gi\xE0 avviato.", "Check health, missions, uncertain operations and client requests. Arrange a window to suspend new admissions and complete work already under way."), c("A coordinator fermo, conserva database, configurazione, chiave master, allegati, profili e journal in un backup privato. Installa il candidato in un percorso separato e prova la migrazione su una copia isolata.", "With the coordinator stopped, preserve the database, configuration, master key, attachments, profiles and journals in a private backup. Install the candidate separately and test migration on an isolated copy."), c("Verifica i checksum del pacchetto e la versione di Web, VSIX, runner e bridge. Per il ripristino riconcilia gli effetti gi\xE0 avviati e ripristina il backup coerente con il runtime scelto.", "Verify package checksums and the Web, VSIX, runner and bridge versions. To restore, reconcile effects already started and restore the backup matching the chosen runtime.")],
      check: c("Il rollback di un\u2019app pubblicata usa la relativa ricetta e il controllo di versione del target. Il ripristino del coordinator segue il suo backup.", "A published application rolls back through its recipe and the target\u2019s version check. The coordinator restores from its own backup.")
    },
    {
      id: "usage",
      group: "admin",
      title: c("Misurare uso e prestazioni", "Measure usage and performance"),
      destination: "usage",
      action: c("Apri i consumi", "Open usage"),
      keywords: "quota metrics latency token/s token per second throughput TTFT first token p50 p95 usage costo",
      summary: c("Leggi separatamente consumi della chat, chiamate di missione, richieste API e verifiche delle connessioni.", "Inspect chat usage, mission calls, API requests and connection checks separately."),
      steps: [c("Apri Consumi e seleziona il periodo disponibile. Controlla provider, account e modello per attribuire il lavoro.", "Open Usage and inspect the available period. Check provider, account and model to attribute work."), c("Nel turno apri Misure e osserva le voci disponibili per coda, caricamento, primo contenuto e generazione. Identifica quali valori sono misurati dal provider.", "Open Measurements for the turn and inspect the available queue, loading, first-content and generation metrics. Identify which values were measured by the provider."), c("Per confrontare modelli usa richieste e condizioni comparabili. Conserva numerosit\xE0, finestra, lunghezza della risposta e stato a caldo o a freddo con i risultati.", "Compare models under similar requests and conditions. Record the sample count, context, output length and warm or cold state with the result.")],
      check: c("Un saluto di servizio pu\xF2 rispondere senza inferenza. Le quote stimate e i campi mancanti vanno interpretati con la loro fonte.", "A service greeting can reply without inference. Interpret estimated quotas and missing metrics using their stated source.")
    }
  ];

  // web/manual.ts
  var callouts = {
    "workbench-rc6": [],
    "server-folders-rc6": [],
    "team-profile-rc6": [],
    "mission-access-rc6": [],
    "task-discussion-rc6": [],
    "project-developers": [[14, 40, ["Controlla il proprietario e i membri.", "Check the owner and members."]], [40, 70, ["Filtra per nome e seleziona i developer.", "Filter by name and select developers."]], [19, 92, ["Conferma gli inviti selezionati.", "Confirm the selected invitations."]]],
    "team-journey": [[14, 23, ["Seleziona il thread del progetto.", "Select a project thread."]], [40, 25, ["Riprendi il passaggio usando il tuo account.", "Continue the handoff with your own account."]], [62, 71, ["Scrivi una nota per i colleghi.", "Write a note for your teammates."]]],
    "task-models": [[10, 44, ["Scegli i modelli autorizzati a scrivere codice.", "Choose the models authorized to write code."]], [9, 80, ["La ricerca ha un insieme separato di modelli.", "Research has its own list of models."]], [81, 93, ["Salva le autorizzazioni del progetto.", "Save project permissions."]]],
    picker: [[86, 25, ["Cerca il modello o uno dei tag.", "Search for a model or tag."]], [48, 43, ["Controlla quanti account hanno quota verificata, stimata o ignota.", "Check how many accounts have observed, estimated or unknown quota."]], [6, 96, ["Salva il modello anche per le prossime conversazioni del progetto.", "Save the model for future conversations in this project."]]],
    quota: [[25, 24, ["Scegli il modello da configurare.", "Choose the model to configure."]], [70, 33, ["Controlla unit\xE0 e orario della misura del provider.", "Check the units and time of the provider reading."]], [78, 59, ["Configura priorit\xE0, riserva e scadenza della stima.", "Set priority, reserve and estimate expiry."]]],
    models: [[24, 24, ["Cerca per nome, ID, account o capacit\xE0.", "Search by name, ID, account or capability."]], [84, 43, ["Aggiorna il catalogo del singolo account.", "Refresh this specific account\u2019s catalog."]], [84, 85, ["Scegli l\u2019azione supportata dalla rotta.", "Choose the action supported by this route."]]],
    connections: [[36, 31, ["Per un account nativo scegli il preset della sua CLI.", "For a native account choose the corresponding CLI preset."]], [64, 50, ["Per GemRouter scegli il preset API.", "Select the API preset for GemRouter."]], [44, 66, ["Aggiungi un account a una connessione esistente.", "Add an account to an existing connection."]]],
    workspace: [[62, 12, ["Verifica il commit e lo stato dei file locali.", "Check the commit and the state of local files."]], [45, 40, ["Seleziona l\u2019identit\xE0 personale usata da questo progetto.", "Select your personal identity for this project."]], [43, 62, ["Abbina il profilo al servizio Git del remote.", "Match the profile to the remote\u2019s Git service."]]],
    agents: [[29, 44, ["Assegna modello e account al ruolo di sviluppo.", "Assign the developer role a model and account."]], [80, 38, ["Controlla chi effettua la revisione.", "Check who is responsible for review."]], [35, 82, ["Segui un task o apri tutti gli eventi della missione.", "Follow a task or open the complete mission history."]]],
    journey: [[48, 14, ["Apri il dossier con la consegna e le prove registrate.", "Open the dossier for delivery and recorded evidence."]], [51, 51, ["Seleziona un nodo per esaminare il task.", "Select a node to inspect its task."]], [37, 90, ["Il registro ordina gli eventi osservati dal coordinator.", "The journal orders the events observed by the coordinator."]]]
  };
  function normalize(text) {
    return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  }
  function renderManual(container, options) {
    const doc = container.ownerDocument;
    const lang = options.language === "en" ? 1 : 0;
    const rc1 = /^1\.0\.0-rc\.1(?:$|[+-])/.test(options.version ?? "");
    const t = (it, en) => lang ? en : it;
    const aliases = { models: "catalog", connections: "api-account", workspace: "project", git: "git-account", mission: "agents" };
    const requested = options.initialTopic ?? "catalog";
    let active = topics.find((topic) => topic.id === (aliases[requested] ?? requested)) ?? topics[0];
    let matches = [...topics];
    function el(tag, className, text) {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    }
    function button(label, style, click) {
      const result = el("button", style, label);
      result.type = "button";
      result.addEventListener("click", click);
      return result;
    }
    const root = el("section", "product-manual");
    root.setAttribute("aria-label", t("Manuale interattivo", "Interactive manual"));
    const intro = el("header", "guide-header");
    const introText = el("div");
    introText.append(el("h2", "", t("Manuale della Control Room", "Control Room guide")), el("p", "", t("Scegli un\u2019attivit\xE0 o cerca un comando, un modello o un problema.", "Choose a task or search for a command, model or problem.")));
    const searchField = el("label", "guide-search");
    const searchLabel = el("span", "", t("Cerca nel manuale", "Search the guide"));
    const search = el("input");
    search.type = "search";
    search.placeholder = t("Es. Hydrogen, Git, revisore\u2026", "e.g. Hydrogen, Git, reviewer\u2026");
    search.autocomplete = "off";
    searchField.append(searchLabel, search);
    if (options.version) introText.append(el("small", "guide-version", t("Coordinator in uso \xB7 ", "Connected coordinator \xB7 ") + options.version));
    intro.append(introText, searchField);
    const content2 = el("div", "guide-layout");
    const index = el("nav", "guide-index");
    index.setAttribute("aria-label", t("Indice degli argomenti", "Topic index"));
    const article = el("article", "guide-article");
    const status = el("p", "guide-status");
    status.setAttribute("role", "status");
    const narrow = el("details", "guide-mobile-index");
    const narrowLabel = el("summary", "", t("Indice degli argomenti", "Topic index"));
    const mobileIndex = el("nav");
    mobileIndex.setAttribute("aria-label", t("Argomenti", "Topics"));
    narrow.append(narrowLabel, mobileIndex);
    const indexNodes = [index, mobileIndex];
    const app = Array.from(doc.scripts).find((script) => /\/app\.js(?:[?#]|$)/.test(script.src));
    const mediaBase = app?.src;
    const assetVersion = app ? new URL(app.src).search : "";
    const selectTopic = (id, focus) => {
      const next = topics.find((topic) => topic.id === id);
      if (!next) return;
      active = next;
      narrow.open = false;
      renderIndex();
      renderArticle();
      if (focus) {
        const heading = article.querySelector("h3");
        heading?.focus({ preventScroll: true });
        heading?.scrollIntoView?.({ block: "nearest" });
      }
    };
    function renderIndex() {
      for (const nav of indexNodes) {
        nav.replaceChildren();
        for (const group of Object.keys(groups)) {
          const subset = matches.filter((topic) => topic.group === group);
          if (!subset.length) continue;
          const section = el("div", "guide-index-group");
          section.append(el("h4", "", groups[group][lang]));
          for (const topic of subset) {
            const link = button(topic.title[lang], "guide-topic", () => selectTopic(topic.id, true));
            link.dataset.topic = topic.id;
            if (active.id === topic.id) link.setAttribute("aria-current", "page");
            section.append(link);
          }
          nav.append(section);
        }
      }
      const hasQuery = Boolean(search.value.trim());
      status.hidden = !hasQuery;
      status.textContent = matches.length ? t(`${matches.length} argomenti trovati`, `${matches.length} matching topics`) : t("Nessuna corrispondenza. Prova \u201Caccount\u201D, \u201CGit\u201D o \u201Ctask\u201D.", "No matches. Try \u201Caccount\u201D, \u201CGit\u201D or \u201Ctask\u201D.");
      if (hasQuery && matches.length && doc.activeElement === search) narrow.open = true;
    }
    function renderArticle() {
      article.replaceChildren();
      article.hidden = !matches.length;
      if (!matches.length) return;
      const heading = el("h3", "", active.title[lang]);
      heading.tabIndex = -1;
      const lead = el("div", "guide-lead");
      lead.append(el("span", "guide-section-name", groups[active.group][lang]), heading, el("p", "", active.summary[lang]));
      const action = button(active.action[lang] + " \u2192", "button primary guide-action", () => options.onNavigate(active.destination));
      lead.append(action);
      article.append(lead);
      if (rc1) {
        const limits = {
          "api-account": t("Su RC1 verifica l\u2019accesso e aggiorna il catalogo dell\u2019account. La prova integrata di risposta e strumenti sulla scheda della rotta richiede RC2; puoi provare una normale chat HTTP dalla conversazione.", "On RC1 check sign-in and refresh the account catalog. The route card\u2019s integrated response and tools checks require RC2; you can try an ordinary HTTP chat in the conversation."),
          routing: t("Su RC1 puoi scegliere le alternative autorizzate e leggere le quote osservate. Le strategie basate sulle stime di costo e caricamento richiedono RC2.", "On RC1 you can choose permitted alternatives and inspect observed quotas. Routing policies using cost and loading estimates require RC2."),
          knowledge: t("La lettura della revisione storica di una citazione su richiesta \xE8 disponibile in RC2. Sulla RC1 verifica sempre la fonte corrente.", "Opt-in access to the historical revision of a citation is available on RC2. On RC1 always check the current source."),
          context: t("Checkpoint versionati, manifest del prompt e sincronizzazione delle bozze fra client richiedono il coordinator RC2.", "Versioned checkpoints, prompt manifests and cross-client draft sync require an RC2 coordinator."),
          journey: t("I manifest dei prompt e lo storico paginato del dossier richiedono il coordinator RC2.", "Prompt manifests and paginated dossier history require an RC2 coordinator."),
          recovery: t("La quarantena persistente fra progetti e le ricevute del runner v2 richiedono il coordinator RC2 con runner aggiornati.", "Persistent quarantine across projects and v2 runner receipts require an RC2 coordinator with updated runners."),
          delivery: t("La verifica per digest dell\u2019artefatto congelato, incluso il controllo di versione per health e rollback, richiede RC2 e una ricetta compatibile.", "Frozen-artifact digest verification, including version checks on health and rollback, requires RC2 and a compatible deployment recipe.")
        };
        if (limits[active.id]) article.append(el("p", "guide-compatibility", limits[active.id]));
      }
      const steps = el("ol", "guide-steps");
      for (const step of active.steps) steps.append(el("li", "", step[lang]));
      article.append(steps);
      if (active.image && active.caption) {
        const figure = el("figure", "guide-example");
        const img = el("img");
        img.loading = "lazy";
        img.decoding = "async";
        const filename = `guide-${active.image}.${active.image.endsWith("-rc6") ? "png" : "webp"}${assetVersion}`;
        img.src = mediaBase ? new URL(filename, mediaBase).href : `/assets/${filename}`;
        img.alt = t("Schermata di esempio. ", "Example screen. ") + active.caption[lang];
        const enlarge = button(t("Ingrandisci la schermata", "Enlarge screenshot"), "guide-zoom", () => {
          const dialog = el("dialog", "guide-image-dialog");
          dialog.setAttribute("aria-label", active.title[lang]);
          const close = button(t("Chiudi", "Close"), "button subtle", () => dialog.close());
          const image = el("img");
          image.src = img.src;
          image.alt = img.alt;
          dialog.append(close, image, el("p", "", img.alt));
          root.append(dialog);
          dialog.addEventListener("close", () => {
            dialog.remove();
            if (enlarge.isConnected) enlarge.focus();
          }, { once: true });
          dialog.showModal();
          close.focus();
        });
        enlarge.setAttribute("aria-label", t("Ingrandisci la schermata", "Enlarge screenshot"));
        enlarge.replaceChildren(img, el("span", "", t("Ingrandisci", "Enlarge")));
        const caption = el("figcaption");
        caption.append(el("strong", "", t("Progetto di esempio \xB7 interfaccia italiana", "Sample project \xB7 Italian interface")), doc.createTextNode(active.caption[lang]));
        const frame = el("div", "guide-frame");
        frame.append(enlarge);
        const guideMarks = el("div", "guide-marks");
        const explanation = el("p", "guide-mark-text");
        explanation.setAttribute("aria-live", "polite");
        const points = callouts[active.image];
        points.forEach(([x, y, label], index3) => {
          const mark = button(String(index3 + 1), "guide-mark", () => {
            for (const peer of guideMarks.querySelectorAll("button")) peer.setAttribute("aria-pressed", String(peer === mark));
            explanation.textContent = `${index3 + 1}. ${label[lang]}`;
          });
          mark.setAttribute("aria-label", `${index3 + 1}. ${label[lang]}`);
          mark.setAttribute("aria-pressed", String(index3 === 0));
          mark.style.left = x + "%";
          mark.style.top = y + "%";
          guideMarks.append(mark);
        });
        if (points.length) {
          explanation.textContent = "1. " + points[0][2][lang];
          frame.append(guideMarks);
          caption.append(explanation);
        }
        figure.append(frame, caption);
        article.append(figure);
      }
      const note = el("aside", "guide-note");
      note.append(el("strong", "", t("Cosa controllare", "What to check")), el("p", "", active.check[lang]));
      article.append(note);
      const index2 = matches.indexOf(active);
      if (matches.length > 1) {
        const related = el("nav", "guide-turn");
        related.setAttribute("aria-label", t("Sfoglia gli argomenti", "Browse topics"));
        for (const [topic, prefix] of [[matches[index2 - 1], "\u2190 "], [matches[index2 + 1], "\u2192 "]]) {
          if (topic) related.append(button(prefix + topic.title[lang], "button subtle", () => selectTopic(topic.id, true)));
        }
        article.append(related);
      }
    }
    search.addEventListener("input", () => {
      const terms = normalize(search.value).split(/\s+/).filter(Boolean);
      matches = topics.filter((topic) => {
        const termsIndex = normalize([topic.id, topic.keywords ?? "", groups[topic.group][lang], topic.title[lang], topic.summary[lang], ...topic.steps.map((step) => step[lang]), topic.check[lang]].join(" "));
        return terms.every((term) => termsIndex.includes(term));
      });
      if (matches.length && !matches.includes(active)) active = matches[0];
      renderIndex();
      renderArticle();
    });
    content2.append(index, article);
    root.append(intro, status, narrow, content2);
    const reference = typeof define_YED1Z_MANUAL_API_default === "undefined" ? [] : Object.entries(define_YED1Z_MANUAL_API_default);
    if (reference.length) {
      const detail = el("details", "guide-reference");
      detail.append(el("summary", "", t("Riferimento delle API", "API reference \xB7 Italian descriptions")));
      detail.addEventListener("toggle", () => {
        if (!detail.open || detail.childElementCount > 1) return;
        const filter = el("input", "guide-reference-search");
        filter.type = "search";
        filter.placeholder = t("Cerca metodo, percorso o funzione", "Find a method, endpoint or feature");
        filter.setAttribute("aria-label", filter.placeholder);
        const count = el("p", "guide-status");
        count.setAttribute("role", "status");
        const scope = el("label", "guide-ref-scope"), showNew = el("input");
        showNew.type = "checkbox";
        scope.append(showNew, doc.createTextNode(t("Includi le funzioni della RC2", "Include RC2 features")));
        const rows = el("div", "guide-reference-list");
        rows.tabIndex = 0;
        rows.setAttribute("aria-label", t("Endpoint documentati", "Documented endpoints"));
        function list() {
          const terms = normalize(filter.value).split(/\s+/).filter(Boolean);
          rows.replaceChildren();
          let total = 0;
          for (const [method, info] of reference) {
            if (rc1 && info.rc2 && !showNew.checked) continue;
            const item = normalize(method + " " + info.description);
            if (!terms.every((term) => item.includes(term))) continue;
            total++;
            const row = el("div", "guide-ref-row");
            row.append(el("code", "", method), el("p", "", (info.rc2 ? "RC2 \xB7 " : "") + info.description));
            rows.append(row);
          }
          count.textContent = t(`${total} endpoint documentati`, `${total} documented endpoints`);
        }
        filter.addEventListener("input", list);
        showNew.addEventListener("change", list);
        list();
        detail.append(filter);
        if (rc1 && reference.some(([, info]) => info.rc2)) detail.append(scope);
        detail.append(count, rows);
      });
      root.append(detail);
    }
    container.replaceChildren(root);
    renderIndex();
    renderArticle();
  }

  // web/cluster-reading.ts
  function rememberClusterReading(page) {
    if (!page.querySelector(".cluster-actions")) return () => {
    };
    const active = page.ownerDocument.activeElement;
    const key = (node) => [node.closest(".node-card")?.id || "", node.getAttribute("aria-label") || ""].join("/");
    const tables = new Map(Array.from(page.querySelectorAll(".table-wrap"), (node) => [key(node), { left: node.scrollLeft, focused: node === active }]));
    const networks = new Map(Array.from(page.querySelectorAll(".network-details"), (node) => [node.closest(".node-card")?.id, { open: node.open, focused: node.querySelector("summary") === active }]));
    return () => {
      for (const node of page.querySelectorAll(".network-details")) {
        const state = networks.get(node.closest(".node-card")?.id);
        if (!state) continue;
        node.open = state.open;
        if (state.focused) node.querySelector("summary")?.focus({ preventScroll: true });
      }
      for (const node of page.querySelectorAll(".table-wrap")) {
        const state = tables.get(key(node));
        if (!state) continue;
        node.scrollLeft = state.left;
        if (state.focused) node.focus({ preventScroll: true });
      }
    };
  }

  // web/ssh-targets.ts
  function sshTargetsPanel(doc, api, options) {
    const { data, project } = options;
    const t = (it, en) => options.language === "it" ? it : en;
    function el(tag, className, text) {
      const node = doc.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      return node;
    }
    function button(label, action, primary = false) {
      const btn = el("button", primary ? "button primary" : "button", label);
      btn.type = "button";
      btn.addEventListener("click", action);
      return btn;
    }
    const section = el("section", "ssh-panel");
    const intro = el("div", "page-intro");
    intro.append(
      el("h2", "", t("Server SSH", "SSH servers")),
      el("p", "muted", t("Verifica il collegamento del coordinator e scegli dove eseguire i task del progetto.", "Check the coordinator connection and choose where to run project tasks.")),
      button(t("Guida ai server", "Server guide"), options.guide)
    );
    section.append(intro);
    if (data.user.id === "guest") {
      section.append(button(t("Accedi per vedere i target", "Sign in to see execution targets"), options.signIn, true));
      return section;
    }
    const servers = data.targets.filter((target) => target.kind === "ssh");
    if (!servers.length) section.append(el("p", "info", t("Questo coordinator non ha target SSH registrati. Un amministratore pu\xF2 aggiungerli alla configurazione del nodo.", "This coordinator has no registered SSH targets. An administrator can add them to the node configuration.")));
    const grid = el("div", "cards-grid");
    const issues = {
      "host-key": t("La chiave host richiede una verifica sul coordinator.", "Verify the host key on the coordinator."),
      authentication: t("Il server ha rifiutato le credenziali SSH del coordinator.", "The server rejected the coordinator SSH credentials."),
      protocol: t("Verifica la versione del runner e la generazione configurata sui due lati.", "Check the runner version and configured generation on both sides."),
      connection: t("Verifica indirizzo, porta e raggiungibilit\xE0 dal coordinator.", "Check the address, port and reachability from the coordinator."),
      timeout: t("Il runner non ha risposto entro il termine. Controlla la rete e il servizio.", "The runner did not respond in time. Check the network and service."),
      runner: t("Controlla il runtime, il percorso del runner e la sua configurazione sul server.", "Check the runtime, runner path and node configuration on the server.")
    };
    for (const target of servers) {
      const node = data.nodes.find((n) => n.id === target.nodeId);
      const card = el("article", "card ssh-target");
      const heading = el("h3", "", node?.label || target.label);
      const summary = el("p", "fine-print", [target.id, node?.host].filter(Boolean).join(" \xB7 "));
      const status = el("p", "ssh-status");
      status.setAttribute("role", "status");
      const show = (obs) => {
        if (!obs) {
          status.textContent = t("Runner SSH ancora da verificare.", "SSH runner has not been checked yet.");
          return;
        }
        const stamp = new Date(obs.checkedAt).toLocaleString(options.language);
        status.textContent = (obs.issue ? t("Verifica fallita. ", "Check failed. ") + issues[obs.issue] : t("Runner SSH verificato.", "SSH runner verified.")) + " \xB7 " + stamp + " \xB7 " + obs.durationMs + " ms";
      };
      show(target.sshInspection);
      card.append(heading, summary, status);
      if (project?.targetId === target.id) card.append(el("p", "fine-print", t("Workspace del progetto", "Project workspace") + " \xB7 " + (project.workspace || ".")));
      const actions = el("div", "row ssh-actions");
      if (data.workbenchFeatures?.sshInspection) {
        const probe = button(t("Verifica SSH", "Check SSH"), async () => {
          probe.disabled = true;
          status.textContent = t("Connessione al runner in corso\u2026", "Connecting to the runner\u2026");
          try {
            show(await api.request("POST", "/api/targets/" + encodeURIComponent(target.id) + "/inspect-ssh", {}));
          } catch {
            status.textContent = t("Verifica non ricevuta. Controlla la sessione e riprova.", "Check was not received. Check your session and try again.");
          } finally {
            probe.disabled = false;
          }
        }, true);
        actions.append(probe);
      }
      if (options.configure) actions.append(button(project?.targetId === target.id ? t("Configura workspace", "Configure workspace") : t("Usa nel progetto", "Use in project"), () => options.configure(target.id)));
      if (actions.childElementCount) card.append(actions);
      grid.append(card);
    }
    section.append(grid);
    if (servers.length && !data.workbenchFeatures?.sshInspection)
      section.append(el("p", "fine-print", t("La verifica diretta richiede un coordinator aggiornato e un ruolo operatore.", "A direct check requires an updated coordinator and operator access.")));
    return section;
  }

  // src/shared/model-identity.ts
  function localModel(provider) {
    return provider.tag === "local" || provider.tag === "cluster" || provider.kind === "ollama" || provider.kind === "cluster";
  }
  function modelIdentity(route, provider) {
    const nativeDefault = (provider.kind === "codex" || provider.kind === "antigravity") && ["", "current", "default"].includes(route.model.toLowerCase());
    if (nativeDefault) return JSON.stringify([provider.id, route.model, route.accountId, route.id]);
    return JSON.stringify([localModel(provider) ? provider.id : null, route.model, route.mayaAbliteration?.baseModel ?? null]);
  }
  var classifications = {
    "gpt-6.2-astra": { tier: 10, label: "GPT-6.2 Astra", flagship: true },
    "gpt-6.2-sol": { tier: 9, label: "GPT-6.2 Sol" },
    "gpt-6.1-terra": { tier: 8, label: "GPT-6.1 Terra" },
    "gpt-6.1-sol": { tier: 8, label: "GPT-6.1 Sol" },
    "gpt-6-sol": { tier: 8, label: "GPT-6 Sol" },
    "gpt-6-luna": { tier: 7, label: "GPT-6 Luna" },
    "gpt-5.6-sol": { tier: 6, label: "GPT-5.6 Sol" },
    "gpt-5.6-terra": { tier: 6, label: "GPT-5.6 Terra" },
    "gpt-5.6-luna": { tier: 5, label: "GPT-5.6 Luna" },
    "gemini-4-hydrogen": { tier: 10, label: "Gemini 4 Hydrogen", flagship: true },
    "claude-opus-4-6-thinking": { tier: 10, label: "Claude Opus 4.6 (Thinking)", flagship: true },
    "claude-sonnet-4-6": { tier: 9, label: "Claude Sonnet 4.6 (Thinking)" },
    "gpt-6-astra": { tier: 9, label: "GPT-6 Astra" },
    "gemini-2.5-pro": { tier: 7, label: "Gemini 2.5 Pro" },
    "gpt-oss-120b-medium": { tier: 7, label: "GPT-OSS 120B (Medium)" },
    "gemini-3.8-flash": { tier: 7, label: "Gemini 3.8 Flash" },
    "deepseek-v4.1-flash": { tier: 7 },
    "glm-5.3-flash": { tier: 7 },
    "glm-5.3-flash-abliterated": { tier: 7 },
    "qwen4-35b-a3b-uncensored": { tier: 8, label: "Qwen4 35B A3B Uncensored" },
    "qwen38-uncensored-gufo": { tier: 6, fast: true },
    "qwen3.8-flash-next-iq3_s": { tier: 6 },
    "gemma-4-31b-it": { tier: 5, label: "Gemma 4 31B IT" },
    "gemini-2.5-flash": { tier: 4, label: "Gemini 2.5 Flash" }
  };
  function modelPresentation(route, provider, at = Date.now()) {
    const config = classifications[route.model.toLowerCase()];
    const estimate = route.routingEstimate;
    const age = estimate ? at - Date.parse(estimate.observedAt) : Infinity;
    const tier = estimate && age >= 0 && age <= (estimate.maxAgeMs ?? (estimate.source === "measured" ? 1 : 30) * 864e5) && estimate.qualityTier !== void 0 ? estimate.qualityTier : config?.tier ?? 0;
    const tags = [];
    if (config?.flagship) tags.push("SOTA");
    if (config?.fast || /(?:^|[^a-z])(?:flash|haiku|fast)(?:$|[^a-z])/i.test(route.model)) tags.push("FAST");
    if (localModel(provider)) tags.push("LOCAL");
    if (route.mayaAbliteration || /(?:abliterat|uncensored)/i.test(route.model + " " + route.label)) tags.push("NSFW");
    return { tier, tags, label: config?.label ?? route.label };
  }

  // web/account-routing-settings.ts
  function renderAccountRoutingSettings(container, api, state, refresh, language) {
    const doc = container.ownerDocument;
    const t = (it, en) => language === "it" ? it : en;
    const date = (iso) => new Date(iso).toLocaleString(language);
    const dateInput = (iso) => {
      const d = new Date(iso);
      return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 19);
    };
    function el(tag, klass = "", text = "") {
      const node = doc.createElement(tag);
      if (klass) node.className = klass;
      if (text) node.textContent = text;
      return node;
    }
    function button(label, action) {
      const btn = el("button", "button small", label);
      btn.type = "button";
      btn.addEventListener("click", action);
      return btn;
    }
    function field(label, control) {
      const item = el("label", "field");
      item.append(el("span", "field-label", label), control);
      return item;
    }
    function input(type, value, min, max) {
      const node = el("input", "input");
      node.type = type;
      node.value = value;
      node.min = String(min);
      node.max = String(max);
      return node;
    }
    function quotaAmount(n, unit) {
      return n.toLocaleString(language) + (unit === "percent" ? "%" : unit === "requests" ? t(" richieste", " requests") : " token");
    }
    const select = el("select");
    select.id = "quota-policy-model";
    const list = el("section", "account-policy-routes");
    const feedback = el("p", "fine-print");
    feedback.setAttribute("role", "status");
    const modelLabel = field(t("Modello", "Model"), select);
    const intro = el("p", "fine-print", t(
      "Il provider comunica la quota dell\u2019account. Puoi aggiungere una stima a scadenza per i modelli senza misure recenti. A parit\xE0 di quota, Auto preferisce la priorit\xE0 pi\xF9 alta.",
      "The provider reports account quota. You can add an expiring estimate for models without recent measurements. When quotas match, Auto prefers higher priority."
    ));
    const saved = /* @__PURE__ */ new Map();
    function availableModels() {
      const data = state();
      return data.models.filter((route) => !route.archived && data.accounts.some((account) => account.id === route.accountId)).flatMap((route) => {
        const provider = data.providers.find((item) => item.id === route.providerId);
        if (!provider) return [];
        const latest = saved.get(route.id);
        if (latest && latest.revision > (route.accountRouting?.revision ?? 0)) route = { ...route, accountRouting: latest };
        const label = modelPresentation(route, provider).label + (localModel(provider) ? " \xB7 " + provider.label : "");
        return [{ route, provider, key: modelIdentity(route, provider), label }];
      });
    }
    function edit(route, account, card) {
      const policy = route.accountRouting;
      const form = el("form", "account-policy-editor");
      const priority = input("number", String(policy?.priority ?? 50), 0, 100);
      priority.required = true;
      const reserve = input("number", String(policy?.reservePercent ?? 0), 0, 99);
      reserve.required = true;
      const remaining = input("number", policy?.estimate ? String(policy.estimate.remainingPercent) : "", 0, 100);
      remaining.step = "any";
      remaining.placeholder = t("Nessuna stima", "No estimate");
      const until = el("input");
      until.type = "datetime-local";
      until.step = "1";
      const existingUntil = policy?.estimate ? dateInput(policy.estimate.validUntil) : "";
      until.value = existingUntil;
      const syncDate = () => {
        until.required = !!remaining.value;
        until.disabled = !until.required;
        if (until.required && !until.value) until.value = dateInput(new Date(Date.now() + 36e5).toISOString());
      };
      remaining.addEventListener("input", syncDate);
      syncDate();
      form.append(
        field(t("Priorit\xE0 (0\u2013100)", "Priority (0\u2013100)"), priority),
        field(t("Riserva minima (%)", "Minimum reserve (%)"), reserve),
        el("p", "fine-print", t("Auto salta questa rotta quando la percentuale residua nota raggiunge la riserva. Una quota misurata in richieste o token non indica una percentuale.", "Auto skips this route when the known percentage remaining reaches the reserve. A quota measured in requests or tokens does not give a percentage.")),
        field(t("Stima manuale residua (%)", "Manual estimate remaining (%)"), remaining),
        field(t("Valida fino a (ora locale)", "Valid until (local time)"), until)
      );
      const controls = el("div", "row");
      const save = el("button", "button primary", t("Salva regola", "Save rule"));
      save.type = "submit";
      controls.append(save, button(t("Annulla", "Cancel"), () => {
        render();
        focusEdit(route.id);
      }));
      const error = el("p", "form-error");
      error.setAttribute("role", "alert");
      form.append(controls, error);
      card.append(form);
      priority.focus();
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (save.disabled || !form.reportValidity()) return;
        save.disabled = true;
        error.replaceChildren();
        feedback.textContent = "";
        try {
          const estimate = remaining.value ? { remainingPercent: Number(remaining.value), validUntil: existingUntil && existingUntil === until.value ? policy.estimate.validUntil : new Date(until.value).toISOString() } : null;
          const updated = await api.request("PATCH", "/api/models/" + encodeURIComponent(route.id) + "/account-routing", {
            priority: Number(priority.value),
            reservePercent: Number(reserve.value),
            estimate,
            expectedRevision: policy?.revision ?? 0
          });
          saved.set(route.id, updated);
          await refresh();
          if (!container.isConnected) return;
          feedback.textContent = t("Regola salvata per ", "Saved rule for ") + account.label + " \xB7 " + route.label;
          render();
          focusEdit(route.id);
        } catch (e) {
          if (!container.isConnected) return;
          const code = e.code;
          if (code === "POLICY_CONFLICT") {
            error.append(t("Un\u2019altra finestra ha aggiornato la regola. ", "Another window updated this rule. "), button(t("Carica regola corrente", "Load current rule"), async () => {
              try {
                await refresh();
                if (container.isConnected) {
                  render();
                  focusEdit(route.id);
                }
              } catch {
                error.textContent = t("Aggiornamento non riuscito. Riapri Quote e priorit\xE0.", "Refresh failed. Reopen Quotas and priorities.");
              }
            }));
          } else error.textContent = e instanceof Error ? e.message : t("Salvataggio non riuscito.", "Save failed.");
        } finally {
          save.disabled = false;
        }
      });
    }
    function focusEdit(id) {
      Array.from(list.querySelectorAll("[data-account-policy]")).find((b) => b.dataset.accountPolicy === id)?.focus();
    }
    function render() {
      list.replaceChildren();
      for (const { route, provider } of availableModels().filter((item) => item.key === select.value)) {
        let fact2 = function(name, value) {
          facts.append(el("dt", "", name), el("dd", "", value));
        };
        var fact = fact2;
        const data = state(), account = data.accounts.find((a) => a.id === route.accountId);
        const card = el("article", "account-policy-card"), policy = route.accountRouting;
        card.append(el("h3", "", account.label + " \xB7 " + (provider?.label ?? route.providerId)));
        const reported = routeQuotaSignal(account, {}), quota = account.quota;
        const evidence = reported.source === "observed" ? reported.remaining !== void 0 ? quotaAmount(reported.remaining, reported.unit) : t("In attesa del ripristino", "Waiting for reset") : t("Sconosciuta o scaduta", "Unknown or expired");
        const facts = el("dl", "account-policy-facts");
        fact2(t("Quota del provider", "Provider quota"), evidence + (quota?.observedAt ? " \xB7 " + date(quota.observedAt) : ""));
        for (const window2 of quota?.windows ?? []) {
          const reset = window2.resetAt && Date.parse(window2.resetAt) > Date.now() ? window2.resetAt : void 0;
          const remaining = window2.usedPercent === void 0 || window2.resetAt && !reset ? t("Quota ignota", "Unknown quota") : quotaAmount(100 - window2.usedPercent, "percent");
          fact2(quotaWindowLabel(window2, language), remaining + (reset ? t(" \xB7 reset ", " \xB7 resets ") + date(reset) : ""));
        }
        for (const counter of data.routeAvailability?.find((item) => item.routeId === route.id)?.credit ?? []) {
          const units = counter.dimension === "remainingRequests" ? t("Richieste", "Requests") : counter.dimension === "remainingTokens" ? t("Token", "Tokens") : t("Token del progetto", "Project tokens");
          fact2(units, t("Osservati ", "Observed ") + counter.observed.toLocaleString(language) + t(" \xB7 prenotati ", " \xB7 reserved ") + counter.reserved.toLocaleString(language) + t(" \xB7 inviati ", " \xB7 dispatched ") + (counter.committed - counter.reserved).toLocaleString(language) + t(" \xB7 disponibili ", " \xB7 available ") + counter.available.toLocaleString(language) + " \xB7 " + date(counter.observedAt) + (counter.resetAt ? t(" \xB7 reset ", " \xB7 resets ") + date(counter.resetAt) : ""));
        }
        fact2(t("Stima manuale", "Manual estimate"), policy?.estimate ? `${quotaAmount(policy.estimate.remainingPercent, "percent")} \xB7 ${Date.parse(policy.estimate.validUntil) > Date.now() ? t("fino a ", "until ") : t("scaduta ", "expired ")}${date(policy.estimate.validUntil)}` : t("Non impostata", "Not set"));
        fact2(t("Priorit\xE0 \xB7 riserva", "Priority \xB7 reserve"), (policy?.priority ?? 50) + " \xB7 " + (policy?.reservePercent ?? 0) + "%");
        card.append(facts);
        if (account.ownerId === data.user.id && data.user.role !== "viewer" && (!["codex", "antigravity"].includes(provider?.kind ?? "") || ["operator", "admin"].includes(data.user.role))) {
          const configure = button(t("Modifica regola", "Edit rule"), () => {
            render();
            const current = Array.from(list.querySelectorAll("[data-account-policy]")).find((b) => b.dataset.accountPolicy === route.id);
            if (current) {
              const parent = current.parentElement;
              current.hidden = true;
              edit(route, account, parent);
            }
          });
          configure.dataset.accountPolicy = route.id;
          card.append(configure);
        }
        list.append(card);
      }
    }
    const models = new Map(availableModels().map((m) => [m.key, m.label]));
    for (const [id, label] of [...models].sort((a, b) => a[1].localeCompare(b[1], language))) {
      const opt = el("option", "", label);
      opt.value = id;
      select.append(opt);
    }
    if (!models.size) {
      container.append(el("p", "fine-print", t("Per configurare una regola collega un account e verifica il suo catalogo.", "To configure a rule, connect an account and check its catalog.")));
      return;
    }
    container.append(intro, modelLabel, feedback, list);
    select.addEventListener("change", () => {
      feedback.textContent = "";
      render();
    });
    render();
    select.focus();
  }

  // web/workspace-git.ts
  function workspaceGitPanel(doc, api, options) {
    const t = (it, en) => options.language === "en" ? en : it;
    function el(tag, text, cls) {
      const node = doc.createElement(tag);
      if (text !== void 0) node.textContent = text;
      if (cls) node.className = cls;
      return node;
    }
    const panel = el("section", void 0, "workspace-git");
    const execution = el("div", void 0, "git-section workspace-execution"), info = el("div", void 0, "git-section"), accounts = el("div", void 0, "git-section"), feedback = el("p", "", "git-note");
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");
    panel.append(info, feedback, accounts, execution);
    const project = options.project;
    const path = project ? "/api/projects/" + encodeURIComponent(project.id) + "/git" : "";
    let state, observation;
    function button(label, click) {
      const node = el("button", label, "subtle-button");
      node.type = "button";
      node.addEventListener("click", async () => {
        if (node.disabled) return;
        node.disabled = true;
        feedback.textContent = "";
        try {
          await click();
        } catch (e) {
          feedback.textContent = e instanceof Error ? e.message : t("Operazione non riuscita.", "Operation failed.");
        } finally {
          node.disabled = false;
        }
      });
      return node;
    }
    function field(label, type = "text", value = "") {
      const wrap = el("label");
      const input = el("input");
      input.type = type;
      input.value = value;
      if (type === "password") input.autocomplete = "new-password";
      wrap.append(el("span", label), input);
      return { wrap, input };
    }
    const message = (text) => el("p", text, "git-note");
    function renderExecution() {
      execution.hidden = !project;
      if (!project) return;
      const context = options.execution?.projectId === project.id ? options.execution : void 0, target = context?.target;
      const heading = el("div", void 0, "git-row"), toolbar = el("div", void 0, "git-actions");
      if (options.canConfigureWorkspace === true) toolbar.append(button(t("Configura workspace", "Configure workspace"), options.onConfigureWorkspace));
      if (options.onOpenServers) toolbar.append(button(t("Apri server", "Open servers"), options.onOpenServers));
      heading.append(el("h2", t("Server e cartella del progetto", "Project server and directory")), toolbar);
      const list = el("dl", void 0, "git-details");
      function metric(label, value) {
        const box = el("div"), valueNode = el("dd", value);
        valueNode.title = value;
        box.append(el("dt", label), valueNode);
        list.append(box);
      }
      metric(t("Server di esecuzione", "Execution server"), target ? [target.label, target.host].filter(Boolean).join(" \xB7 ") : context ? t("Non configurato", "Not configured") : project.targetId || t("Non configurato", "Not configured"));
      metric(t("Cartella configurata", "Configured directory"), context?.directory ?? context?.relativeDirectory ?? project.workspace ?? (project.targetId ? "." : t("Non configurata", "Not configured")));
      if (target?.kind === "local") metric(t("Collegamento", "Connection"), t("Esecuzione sul coordinator", "Execution on the coordinator"));
      else if (target?.kind === "ssh") {
        const observation2 = context?.inspection?.targetId === target.id ? context.inspection : void 0;
        const status = !observation2 ? t("SSH non ancora verificato", "SSH has not been checked yet") : (observation2.issue ? t("Verifica SSH non riuscita", "SSH check failed") : t("Runner SSH raggiunto", "SSH runner reached")) + " \xB7 " + new Date(observation2.checkedAt).toLocaleString(options.language) + " \xB7 " + observation2.durationMs + " ms";
        metric(t("Ultima verifica del collegamento", "Last connection check"), status);
      }
      execution.append(heading, list);
      if (target?.kind === "ssh") execution.append(message(t(
        "Gli agenti usano la connessione SSH del coordinator verso questo server. La cartella indicata \xE8 quella configurata; la verifica SSH non certifica accesso ai file o permessi di scrittura.",
        "Agents use the coordinator SSH connection to this server. The directory shown is configured; an SSH check does not certify file access or write permissions."
      )));
      if (context) {
        const commands = el("details");
        commands.append(el("summary", t("Comandi autorizzati", "Authorized commands") + " \xB7 " + context.commands.length));
        if (context.commands.length) {
          const items = el("ul");
          for (const command of context.commands) items.append(el("li", command.label + (command.verification ? " \xB7 " + t("Ricetta di verifica", "Verification recipe") : "")));
          commands.append(items);
        } else commands.append(message(t("Nessun comando o ricetta di verifica configurato per questo server.", "No commands or verification recipes are configured for this server.")));
        execution.append(commands);
      }
    }
    function profileForm(profile) {
      const details = el("details");
      details.append(el("summary", profile ? t("Modifica o rimuovi il profilo", "Edit or remove profile") : t("Aggiungi un account Git", "Add Git account")));
      const form = el("form", void 0, "git-profile-form"), label = field(t("Nome del profilo", "Profile name"), "text", profile?.label), username = field(t("Username Git", "Git username"), "text", profile?.username), password = field(profile?.hasCredential ? t("Sostituisci il token", "Replace token") : t("Token personale (opzionale per lettura pubblica)", "Personal access token (optional for public reads)"), "password");
      const credential = el("select"), credentialLabel = el("label");
      const modes = profile ? [["keep", t("Conserva la credenziale attuale", "Keep current credential")], ["replace", t("Imposta un nuovo token", "Set a new token")], ["remove", t("Rimuovi il token salvato", "Remove saved token")]] : [["replace", t("Usa un token personale", "Use a personal access token")], ["public", t("Senza token \xB7 repository pubblici", "No token \xB7 public repositories")]];
      for (const [value, text] of modes) {
        const option = el("option", text);
        option.value = value;
        credential.append(option);
      }
      credentialLabel.append(el("span", t("Credenziale Git", "Git credential")), credential);
      const nativeHint = message(t("VS Code chieder\xE0 il token in un campo protetto. Il pannello non riceve la credenziale.", "VS Code will ask for the token in a protected input. The panel does not receive the credential."));
      const syncCredential = () => {
        password.wrap.hidden = api.native || credential.value !== "replace";
        password.input.disabled = password.wrap.hidden;
        password.input.required = !api.native && credential.value === "replace";
        nativeHint.hidden = !api.native || credential.value !== "replace";
        if (credential.value !== "replace") password.input.value = "";
      };
      credential.addEventListener("change", syncCredential);
      syncCredential();
      const origin = el("select");
      for (const value of state.origins) {
        const option = el("option", value);
        option.value = value;
        origin.append(option);
      }
      if (profile) {
        origin.value = profile.origin;
        origin.disabled = true;
      }
      const host = el("label");
      host.append(el("span", t("Servizio Git", "Git service")), origin);
      label.input.required = true;
      username.input.required = true;
      const save = el("button", t("Salva profilo", "Save profile"), "primary");
      save.type = "submit";
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (save.disabled) return;
        save.disabled = true;
        feedback.textContent = "";
        const token = password.input.value;
        password.input.value = "";
        try {
          const data = await api.request(
            profile ? "PATCH" : "POST",
            profile ? "/api/git-profiles/" + profile.id : "/api/git-profiles",
            {
              label: label.input.value,
              username: username.input.value,
              origin: origin.value,
              ...credential.value === "remove" ? { token: "" } : credential.value === "replace" ? api.native ? { requestSecret: true } : { token } : {}
            }
          );
          if (!profile) await api.request("POST", path + "/profile", { profileId: data.id });
          observation = void 0;
          await load();
          feedback.textContent = t("Profilo Git salvato.", "Git profile saved.");
        } catch (error) {
          feedback.textContent = error instanceof Error ? error.message : t("Errore profilo.", "Profile error.");
        } finally {
          save.disabled = false;
        }
      });
      form.append(label.wrap, host, username.wrap, credentialLabel, ...!api.native ? [password.wrap] : [], nativeHint, save);
      details.append(form);
      if (profile) {
        const remove = button(t("Rimuovi questo profilo", "Remove this profile"), () => {
          const confirm = button(t("Conferma rimozione", "Confirm removal"), async () => {
            await api.request("DELETE", "/api/git-profiles/" + profile.id);
            observation = void 0;
            await load();
          });
          remove.replaceWith(confirm);
          confirm.focus();
        });
        details.append(remove);
      }
      return details;
    }
    const reasons = {
      "ambiguous-target": ["Un alias del target pu\xF2 raggiungere la stessa macchina con una radice diversa. Verifica le identit\xE0 fisiche e i percorsi con l\u2019amministratore.", "A target alias may reach the same machine with a different root. Ask the administrator to verify the physical identities and paths."],
      "ssh-target": ["Il workspace \xE8 su un nodo SSH. Configura un runner compatibile per sincronizzarlo.", "This workspace is on an SSH node. Configure a compatible runner to synchronize it."],
      "GIT_MACHINE": ["Verifica l\u2019identit\xE0 fisica del server prima di usare Git remoto.", "Verify the server machine identity before using remote Git."],
      "GIT_MAPPING": ["Il runner e il coordinator non concordano su macchina o cartella. Verifica il collegamento del server.", "Runner and coordinator disagree on the machine or directory. Verify the server connection."],
      "RUNNER_PROTOCOL_REQUIRED": ["Aggiorna il runner del server per abilitare Git remoto.", "Update the server runner to enable remote Git."],
      "ssh-unreachable": ["Il server SSH non \xE8 raggiungibile. Verifica il collegamento e riprova.", "The SSH server is unreachable. Check the connection and retry."],
      "workspace-required": ["Assegna un target e un percorso al progetto.", "Assign a target and a directory to this project."],
      "not-repository": ["Questa cartella contiene file e non \xE8 un checkout Git. Seleziona un checkout oppure una cartella vuota per clonare.", "This directory contains files and has no Git checkout. Choose a checkout or an empty directory for cloning."],
      "linked-worktree": ["I worktree collegati si gestiscono nella missione. Per il sync seleziona il checkout principale.", "Manage linked worktrees in the mission. Select the primary checkout for synchronization."],
      "custom-git-config": ["La configurazione Git contiene opzioni personalizzate. Per il sync guidato scegli un checkout con configurazione standard.", "This repository uses custom Git settings. Choose a checkout with standard configuration for guided sync."],
      "operator-required": ["La gestione Git richiede un operatore del progetto.", "Git management requires a project operator."],
      "workspace-unreadable": ["Il coordinator non riesce a leggere la cartella assegnata.", "The coordinator cannot read the assigned directory."]
    };
    async function load() {
      if (!project) {
        info.replaceChildren(message(t("Seleziona o crea un progetto per il workspace.", "Select or create a project to configure its workspace.")));
        accounts.hidden = true;
        return;
      }
      const s = await api.request("GET", path);
      state = s;
      render(s);
    }
    function render(s) {
      const heading = el("div", void 0, "git-row"), toolbar = el("div", void 0, "git-actions");
      toolbar.append(button(t("Aggiorna stato", "Refresh status"), async () => {
        observation = void 0;
        await load();
      }));
      heading.append(el("h2", t("Repository Git", "Git repository")), toolbar);
      const list = el("dl", void 0, "git-details");
      function metric(label, value) {
        const box = el("div");
        box.append(el("dt", label), el("dd", value || "\u2014"));
        list.append(box);
      }
      const c2 = s.checkout;
      if (c2.state === "repository") {
        metric(t("Ramo", "Branch"), c2.branch);
        metric(t("Commit locale", "Local commit"), c2.head?.slice(0, 12));
        metric(t("Ultimo riferimento origin", "Last origin reference"), c2.trackingHead?.slice(0, 12));
        metric(t("File locali", "Local files"), c2.dirty ? c2.changedFiles ? t(`${c2.changedFiles} modificati`, `${c2.changedFiles} changed`) : t("Modifiche presenti", "Local changes") : t("Puliti", "Clean"));
        if (c2.ahead !== void 0 && c2.behind !== void 0) metric(t("Rispetto all\u2019ultimo fetch", "Compared with last fetch"), t(`${c2.ahead} avanti \xB7 ${c2.behind} indietro`, `${c2.ahead} ahead \xB7 ${c2.behind} behind`));
      }
      info.replaceChildren(heading, list);
      if (c2.repository) info.append(message(c2.repository));
      accounts.hidden = !s.canSync;
      accounts.replaceChildren();
      const selected = s.profiles.find((p) => p.id === s.selectedProfileId);
      if (s.canSync) {
        const settings = el("details");
        settings.append(el("summary", t("Account per la sincronizzazione", "Accounts for Git sync")));
        settings.open = false;
        const wrap = el("label"), sel = el("select");
        const empty = el("option", t("Scegli un profilo", "Choose a profile"));
        empty.value = "";
        sel.append(empty);
        for (const p of s.profiles) {
          const o = el("option", p.label + " \xB7 " + p.username + " \xB7 " + new URL(p.origin).host);
          o.value = p.id;
          sel.append(o);
        }
        sel.value = selected?.id ?? "";
        sel.addEventListener("change", async () => {
          sel.disabled = true;
          try {
            await api.request("POST", path + "/profile", { profileId: sel.value });
            observation = void 0;
            await load();
          } catch (e) {
            feedback.textContent = e instanceof Error ? e.message : t("Errore profilo.", "Profile error.");
            sel.value = selected?.id ?? "";
          } finally {
            sel.disabled = false;
          }
        });
        wrap.append(el("span", t("Profilo usato da te in questo progetto", "Your profile for this project")), sel);
        settings.append(wrap, profileForm());
        if (selected) settings.append(profileForm(selected));
        accounts.append(settings);
      }
      if (c2.reason) {
        const reason = reasons[c2.reason];
        info.append(message(reason ? t(...reason) : t("Lettura Git non disponibile. Verifica il server, il runner e la cartella, poi aggiorna lo stato.", "Git inspection unavailable. Check the server, runner and directory, then refresh status.")));
      }
      const tools = el("div", void 0, "git-actions");
      info.append(tools);
      const run = async (action, body = {}) => {
        const response = await api.request("POST", path + "/sync", { action, profileId: selected?.id, branch: c2.branch, expectedHead: c2.head, repository: c2.repository, ...body });
        observation = void 0;
        await load();
        feedback.textContent = (response.status === "up-to-date" ? t("Gi\xE0 aggiornato", "Already up to date") : t("Operazione completata", "Operation completed")) + (response.head ? " \xB7 " + response.head.slice(0, 12) : "");
      };
      if (c2.state !== "repository" && options.onOpenServers) {
        info.append(message(t("Scegli un repository esistente dall\u2019elenco Git. Puoi cambiare server e associarlo al progetto.", "Choose an existing repository from the Git list. You can switch servers and link a repository to the project.")));
      }
      if (selected && c2.state === "empty") {
        const url = field(t("URL HTTPS del repository", "Repository HTTPS URL"), "url"), branch = field(t("Ramo esistente", "Existing branch"), "text", "main");
        const clone = el("details");
        clone.append(el("summary", t("Clona un nuovo repository", "Clone a new repository")), url.wrap, branch.wrap, button(t("Clona nella cartella vuota", "Clone into empty directory"), () => run("clone", { repository: url.input.value, branch: branch.input.value })));
        tools.append(clone);
      } else if (c2.state === "repository" && !c2.repository) info.append(message(t("Configura un origin HTTPS abilitato nel checkout.", "Configure an allowed HTTPS origin in the checkout.")));
      else if (selected && c2.state === "repository" && c2.repository) {
        const check = button(t("Verifica remoto", "Check remote"), async () => {
          observation = await api.request("POST", path + "/sync", { action: "inspect", profileId: selected.id });
          await load();
          feedback.textContent = t("Remoto osservato", "Remote observed") + " \xB7 " + (observation.remoteHead.slice(0, 12) || t("ramo assente", "branch missing"));
        });
        tools.append(check, button(t("Fetch \xB7 aggiorna riferimenti", "Fetch \xB7 update references"), () => run("fetch")));
        if (observation?.profileId === selected.id && observation.head === c2.head && observation.repository === c2.repository) {
          const remoteHead = observation.remoteHead;
          const pull = button(t("Ricevi \xB7 fast-forward", "Pull \xB7 fast-forward"), () => run("pull"));
          const push = button(t("Pubblica commit\u2026", "Push commit\u2026"), () => {
            const box = el("div", void 0, "git-confirm");
            box.append(
              message(selected.label + " \xB7 " + c2.repository + " \xB7 " + c2.branch + " \xB7 " + (remoteHead.slice(0, 12) || t("Nuovo ramo remoto", "New remote branch")) + " \u2192 " + c2.head?.slice(0, 12)),
              button(t("Conferma push", "Confirm push"), () => run("push", { expectedRemoteHead: remoteHead, confirm: true })),
              button(t("Annulla", "Cancel"), () => render(s))
            );
            push.replaceWith(box);
          });
          pull.disabled = !!c2.dirty || !remoteHead || remoteHead === c2.head;
          push.disabled = !!c2.dirty || remoteHead === c2.head || !!c2.splitPushUrl;
          tools.append(pull, push);
          if (c2.splitPushUrl) info.append(message(t("La destinazione push configurata \xE8 diversa da origin. Per questa configurazione pubblica dall\u2019editor.", "Push and fetch destinations differ. Publish this configuration from the editor.")));
        }
      }
      if (c2.recentCommits?.length) {
        const history = el("section", void 0, "git-commits"), rows = el("ol");
        history.append(el("h3", t("Commit recenti", "Recent commits")), rows);
        for (const commit of c2.recentCommits) {
          const row = el("li");
          row.append(el("code", commit.id.slice(0, 10)), el("span", commit.subject), el("time", new Date(commit.date).toLocaleDateString(options.language)));
          rows.append(row);
        }
        info.append(history);
      }
      if (s.operations.length) {
        const history = el("details"), rows = el("ol");
        history.append(el("summary", t("Ricevute di sincronizzazione", "Sync receipts")), rows);
        for (const op of s.operations) {
          const row = el("li", op.action + " \xB7 " + op.branch + " \xB7 " + op.status + " \xB7 " + op.expected.slice(0, 12));
          if (op.status === "uncertain" && selected) {
            const note = field(t("Evidenza dell\u2019ispezione", "Inspection evidence"));
            row.append(note.wrap, button(t("Conferma arresto e verifica commit", "Confirm executor stopped and check commit"), () => run("reconcile", { operationId: op.id, executorStopped: true, note: note.input.value })));
          }
          rows.append(row);
        }
        info.append(history);
      }
    }
    renderExecution();
    info.append(message(t("Lettura del workspace\u2026", "Reading workspace\u2026")));
    accounts.hidden = true;
    void load().catch((error) => {
      info.replaceChildren(message(error instanceof Error ? error.message : t("Workspace non disponibile.", "Workspace unavailable.")), button(t("Riprova", "Retry"), load));
    });
    return panel;
  }

  // web/release-candidates.ts
  function releaseProfileEditor(doc, en, project, projects) {
    const t = (it, english) => en ? english : it;
    const root = doc.createElement("details");
    root.className = "advanced rc-profile";
    const title = doc.createElement("summary");
    title.textContent = t("RC, moduli e revisione", "Release candidates, modules and review");
    root.append(title);
    const field = (name, control) => {
      const l = doc.createElement("label");
      l.append(name, control);
      return l;
    };
    const check = doc.createElement("input");
    check.type = "checkbox";
    check.checked = !!project?.releaseProfile;
    root.append(field(t("Condividi la distinta verificata con i membri del progetto", "Share the verified manifest with project members"), check));
    const body = doc.createElement("div"), label = doc.createElement("input"), critical = doc.createElement("textarea"), rows = doc.createElement("div");
    label.maxLength = 100;
    label.value = project?.releaseProfile?.label ?? project?.name ?? "";
    critical.value = project?.releaseProfile?.reviewPaths.join("\n") ?? "";
    body.append(field(t("Nome RC", "RC name"), label), field(t("File critici da leggere, uno per riga", "Critical files to read, one per line"), critical), rows);
    const button = (text, act) => {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "button small subtle";
      b.textContent = text;
      b.onclick = act;
      return b;
    };
    function add(m) {
      const row = doc.createElement("fieldset"), name = doc.createElement("input"), path = doc.createElement("input"), origin = doc.createElement("select");
      const self = doc.createElement("option");
      self.textContent = t("Questo progetto", "This project");
      self.value = "";
      origin.append(self);
      for (const p of projects.filter((p2) => p2.id !== project?.id)) {
        const o = doc.createElement("option");
        o.value = p.id;
        o.textContent = p.name;
        origin.append(o);
      }
      name.value = m?.name ?? "";
      path.value = m?.path ?? "";
      origin.value = m?.originProjectId === project?.id ? "" : m?.originProjectId ?? "";
      if (m && m.originProjectId !== project?.id && !projects.some((p) => p.id === m.originProjectId)) {
        const old = doc.createElement("option");
        old.value = m.originProjectId;
        old.textContent = t("Origine non accessibile", "Origin unavailable");
        origin.append(old);
        origin.value = old.value;
      }
      row.append(
        field(t("Nome comune del modulo", "Shared module name"), name),
        field(t("Percorso nel repository", "Path in repository"), path),
        field(t("Progetto che pubblica il modulo", "Module publisher project"), origin),
        button(t("Rimuovi modulo", "Remove module"), () => row.remove())
      );
      rows.append(row);
    }
    project?.releaseProfile?.modules.forEach(add);
    body.append(button(t("Aggiungi modulo", "Add module"), () => add()));
    const hint = doc.createElement("p");
    hint.className = "fine-print";
    hint.textContent = t("Scegli un worktree Git locale e almeno una ricetta di integrazione. La revisione deve documentare la lettura dei file critici sul candidato.", "Choose a local Git worktree and an integration recipe. Reviewers must record reads of the critical files on that candidate.");
    body.append(hint);
    root.append(body);
    body.hidden = !check.checked;
    check.onchange = () => {
      body.hidden = !check.checked;
    };
    return { root, value: () => check.checked ? {
      label: label.value.trim(),
      reviewPaths: critical.value.split("\n").map((p) => p.trim()).filter(Boolean),
      modules: [...rows.querySelectorAll("fieldset")].map((row) => {
        const [name, path] = row.querySelectorAll("input");
        return { name: name.value.trim(), path: path.value.trim(), originProjectId: row.querySelector("select").value };
      })
    } : project?.releaseProfile ? null : void 0 };
  }
  function releaseCandidatesPanel(doc, api, project, en, canPublish) {
    const t = (it, english) => en ? english : it, root = doc.createElement("section");
    root.className = "git-section rc-ledger";
    const el = (tag, text) => {
      const node = doc.createElement(tag);
      node.textContent = text;
      return node;
    };
    const button = (label, act) => {
      const b = el("button", label);
      b.className = "button small subtle";
      b.type = "button";
      b.onclick = act;
      return b;
    };
    const path = "/api/projects/" + encodeURIComponent(project.id) + "/candidates", cards = el("div", ""), status = el("p", "");
    status.className = "fine-print";
    status.setAttribute("role", "status");
    let serial = 0, next = null;
    const more = button(t("Altre RC", "More candidates"), () => void load(true));
    function card(item) {
      const b = item.bill, node = el("article", "");
      node.className = "git-section";
      node.append(
        el("h4", b.label),
        el("p", t("Base", "Base") + " " + b.baseCommit.slice(0, 12) + " \u2192 " + b.candidateCommit.slice(0, 12)),
        el("p", t("Artefatto verificato", "Verified artifact") + " \xB7 " + b.artifactDigest),
        el("p", b.integrationTests.map((test) => test.recipeId).join(" \xB7 ") + " \xB7 " + item.verifiedAt)
      );
      for (const m of b.modules) {
        const state = item.moduleStates.find((s) => s.module === m.name);
        const text = state.state === "tested" ? t("Testato", "Tested") : state.state === "update-available" ? t("Nuova versione da integrare", "New version pending integration") : t("Origine non accessibile", "Origin unavailable");
        const row = el("p", m.name + " \xB7 " + m.path + " \xB7 " + m.objectId.slice(0, 12) + " \xB7 " + text);
        if (canPublish && item.promotedRef && m.originProjectId === project.id) {
          const action = button(t("Pubblica versione modulo", "Publish module version"), async () => {
            action.disabled = true;
            try {
              const response = await api.request("POST", path, { module: m.name, runId: b.runId, billDigest: b.digest, expectedRevision: state.currentRevision });
              await load(false);
              status.textContent = t("RC interessate", "Affected candidates") + " \xB7 " + response.impacted.map((rc) => rc.label + " (" + (rc.state === "tested" ? t("testata", "tested") : t("verifica pendente", "pending verification")) + ")").join(", ");
            } catch (e) {
              status.textContent = e instanceof Error ? e.message : String(e);
            } finally {
              action.disabled = false;
            }
          });
          row.append(" ", action);
        }
        node.append(row);
      }
      const details = el("details", "");
      details.append(el("summary", t("Distinta, commit e prove", "Manifest, commits and evidence")), el("pre", JSON.stringify(b, null, 2)));
      node.append(details);
      return node;
    }
    async function load(append) {
      const token = ++serial;
      try {
        const result = await api.request("GET", path + (append && next ? "?before=" + next : ""));
        if (token !== serial) return;
        if (!append) cards.replaceChildren();
        cards.append(...result.items.map(card));
        next = result.nextCursor;
        more.hidden = !next;
        status.textContent = cards.childElementCount ? "" : t("Nessun candidato verificato. Configura RC, moduli e revisione nelle impostazioni del progetto.", "No verified candidates. Configure the RC, modules and review in project settings.");
      } catch (e) {
        if (token === serial) status.textContent = e instanceof Error ? e.message : String(e);
      }
    }
    more.hidden = true;
    root.append(el("h3", t("Candidati e moduli condivisi", "Candidates and shared modules")), button(t("Aggiorna candidati", "Refresh candidates"), () => void load(false)), cards, more, status);
    void load(false);
    return root;
  }

  // web/conversation-history.ts
  var ConversationHistory = class {
    rows = /* @__PURE__ */ new Map();
    hint;
    anchor;
    hideTimer;
    empty;
    stop;
    list;
    activate;
    manage;
    constructor(list, activate, manage) {
      this.list = list;
      this.activate = activate;
      this.manage = manage;
      const doc = list.ownerDocument;
      this.stop = new doc.defaultView.AbortController();
      this.empty = doc.createElement("p");
      this.empty.className = "empty";
      this.hint = doc.createElement("div");
      this.hint.id = "history-title-tooltip";
      this.hint.className = "history-title-tooltip";
      this.hint.setAttribute("role", "tooltip");
      this.hint.hidden = true;
      list.closest("#shell").append(this.hint);
      doc.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && this.anchor) {
          this.hide();
          event.preventDefault();
          event.stopPropagation();
        }
      }, { capture: true, signal: this.stop.signal });
      doc.addEventListener("scroll", () => this.hide(), { capture: true, passive: true, signal: this.stop.signal });
      doc.defaultView.addEventListener("resize", () => this.hide(), { signal: this.stop.signal });
    }
    hide() {
      clearTimeout(this.hideTimer);
      this.anchor?.removeAttribute("aria-describedby");
      this.anchor = void 0;
      this.hint.hidden = true;
      this.hint.textContent = "";
    }
    leave() {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        if (this.list.ownerDocument.activeElement !== this.anchor) this.hide();
      }, 140);
    }
    show(button) {
      this.hide();
      this.anchor = button;
      this.hint.textContent = button.querySelector("strong")?.textContent ?? "";
      button.setAttribute("aria-describedby", this.hint.id);
      this.hint.hidden = false;
      const rect = (button.closest(".history-row") ?? button).getBoundingClientRect();
      const box = this.hint.getBoundingClientRect(), view = this.list.ownerDocument.defaultView;
      const beside = rect.right + box.width + 12 <= view.innerWidth;
      const left = beside ? rect.right + 8 : Math.max(6, Math.min(rect.left, view.innerWidth - box.width - 6));
      const top = beside ? rect.top : rect.bottom + box.height + 8 < view.innerHeight ? rect.bottom + 4 : rect.top - box.height - 4;
      this.hint.style.left = left + "px";
      this.hint.style.top = Math.max(6, Math.min(top, view.innerHeight - box.height - 6)) + "px";
    }
    create(id) {
      const doc = this.list.ownerDocument;
      const row = doc.createElement("div");
      row.className = "history-row";
      const open = doc.createElement("button");
      open.type = "button";
      open.className = "history-item";
      open.dataset.conversationId = id;
      const title = doc.createElement("strong");
      title.className = "truncate";
      const detail = doc.createElement("small");
      open.append(title, detail);
      const options = doc.createElement("button");
      options.type = "button";
      options.className = "history-options";
      options.dataset.conversationOptions = id;
      options.textContent = "\u22EF";
      options.setAttribute("aria-haspopup", "dialog");
      open.addEventListener("click", () => {
        this.hide();
        this.activate(id);
      });
      open.addEventListener("pointerenter", (event) => {
        if (event.pointerType !== "touch") this.show(open);
      });
      open.addEventListener("pointerleave", () => this.leave());
      open.addEventListener("focus", () => this.show(open));
      open.addEventListener("blur", () => this.hide());
      options.addEventListener("click", () => {
        this.hide();
        this.manage(id);
      });
      options.addEventListener("pointerenter", () => this.hide());
      options.addEventListener("focus", () => this.hide());
      row.append(open, options);
      return { row, open, title, detail, options };
    }
    update(conversations, selectedId, emptyMessage, detail, optionsLabel) {
      const visible = new Set(conversations.map((c2) => c2.id));
      for (const [id, item] of this.rows) if (!visible.has(id)) {
        if (this.anchor === item.open) this.hide();
        item.row.remove();
        this.rows.delete(id);
      }
      if (!conversations.length) {
        this.empty.textContent = emptyMessage;
        if (!this.empty.isConnected) this.list.append(this.empty);
        return;
      }
      this.empty.remove();
      let cursor = this.list.firstElementChild;
      for (const c2 of conversations) {
        const item = this.rows.get(c2.id) ?? this.create(c2.id);
        this.rows.set(c2.id, item);
        if (item.title.textContent !== c2.title) {
          item.title.textContent = c2.title;
          if (this.anchor === item.open) this.show(item.open);
        }
        const meta = detail(c2);
        if (item.detail.textContent !== meta) {
          item.detail.textContent = meta;
        }
        const label = optionsLabel(c2.title);
        item.options.setAttribute("aria-label", label);
        item.options.title = label;
        item.open.classList.toggle("active", c2.id === selectedId);
        if (c2.id === selectedId) item.open.setAttribute("aria-current", "true");
        else item.open.removeAttribute("aria-current");
        if (cursor !== item.row) {
          const focused = item.row.contains(this.list.ownerDocument.activeElement) ? this.list.ownerDocument.activeElement : null;
          this.list.insertBefore(item.row, cursor);
          focused?.focus({ preventScroll: true });
        }
        cursor = item.row.nextElementSibling;
      }
    }
    focus(id, options = false) {
      const item = this.rows.get(id);
      if (!item?.row.isConnected) return false;
      (options ? item.options : item.open).focus();
      return true;
    }
    clear() {
      this.hide();
      this.rows.clear();
      this.list.replaceChildren();
    }
    dispose() {
      this.clear();
      this.stop.abort();
      this.hint.remove();
    }
  };

  // web/model-choices.ts
  function pickerModelChoices(data, routes, compatible, preferredId, archivedPersonal = []) {
    const providers = new Map(data.providers.map((provider) => [provider.id, provider]));
    const grouped = /* @__PURE__ */ new Map();
    const choices = modelChoices(data, routes, compatible, preferredId, true);
    for (const model of archivedPersonal) {
      const provider = providers.get(model.providerId);
      if (!provider) continue;
      const presentation = modelPresentation(model, provider);
      choices.push({
        ...presentation,
        model,
        key: model.id,
        ids: [model.id],
        keywords: [model.model, provider.label, ...presentation.tags].join(" ").toLowerCase(),
        eligibleAccounts: 0,
        observedAvailable: 0,
        manualAvailable: 0,
        unreported: 0,
        busy: false,
        queue: 0,
        compatible: compatible(model),
        archivedCatalogueEntry: true
      });
    }
    for (const choice of choices) {
      const key = modelIdentity(choice.model, providers.get(choice.model.providerId));
      const members = grouped.get(key) ?? [];
      members.push(choice);
      grouped.set(key, members);
    }
    return [...grouped].map(([key, members]) => {
      const available = members.filter((choice) => choice.compatible && choice.eligibleAccounts > 0);
      const pool = available.length ? available : members;
      const selected = pool.find((choice) => preferredId && choice.ids.includes(preferredId)) ?? pool[0];
      return {
        ...selected,
        key,
        label: modelPresentation(selected.model, providers.get(selected.model.providerId)).label,
        ids: members.flatMap((choice) => choice.ids),
        keywords: members.map((choice) => choice.keywords).join(" "),
        compatible: members.some((choice) => choice.compatible),
        eligibleAccounts: members.reduce((sum, choice) => sum + choice.eligibleAccounts, 0),
        observedAvailable: members.reduce((sum, choice) => sum + choice.observedAvailable, 0),
        manualAvailable: members.reduce((sum, choice) => sum + choice.manualAvailable, 0),
        unreported: members.reduce((sum, choice) => sum + choice.unreported, 0),
        busy: available.length > 0 && available.every((choice) => choice.busy),
        queue: Math.max(0, ...available.map((choice) => choice.queue)),
        accessChoices: members
      };
    }).sort((a, b) => b.tier - a.tier || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  }
  function modelChoices(data, routes, compatible, preferredId, personalInteractive = false) {
    const byModel = /* @__PURE__ */ new Map();
    const providers = new Map(data.providers.map((p) => [p.id, p]));
    const accounts = new Map(data.accounts.map((a) => [a.id, a]));
    const reports = new Map(data.routeAvailability?.map((a) => [a.routeId, a]));
    if (personalInteractive) for (const report of data.interactiveRouteAvailability ?? []) {
      const route = routes.find((item) => item.id === report.routeId);
      if (route && compatible(route) && accounts.get(route.accountId)?.accessPolicy?.permissions.rotate === false) reports.set(route.id, report);
    }
    for (const route of routes) {
      const provider = providers.get(route.providerId), account = accounts.get(route.accountId);
      if (!route.enabled || route.archived || route.discoveryStatus === "missing" || !account || account.providerId !== route.providerId || !provider?.enabled) continue;
      const key = modelIdentity(route, provider) + (account.accessPolicy?.permissions.rotate === false ? ":account:" + account.id : "");
      const members = byModel.get(key) ?? [];
      members.push(route);
      byModel.set(key, members);
    }
    return Array.from(byModel, ([key, members]) => {
      const allowed = members.filter(compatible);
      const enabled = allowed.filter((route) => {
        const availability = reports.get(route.id)?.status, account = accounts.get(route.accountId);
        return !account.accessIssue && account.accessPolicy?.permissions.interactive !== false && account.status !== "error" && availability !== "disabled" && availability !== "unavailable";
      });
      const pool = enabled.length ? enabled : allowed.length ? allowed : members;
      const model = pool.find((r) => r.id === preferredId) ?? pool[0];
      const { label: modelLabel, tier, tags } = modelPresentation(model, providers.get(model.providerId));
      const personal = accounts.get(model.accountId)?.accessPolicy?.permissions.rotate === false;
      const label = personal ? modelLabel + " \xB7 " + accounts.get(model.accountId).label : modelLabel;
      const counted = /* @__PURE__ */ new Set();
      let observedAvailable = 0, manualAvailable = 0, unreported = 0, queue = 0;
      for (const route of enabled) {
        const account = accounts.get(route.accountId);
        if (counted.has(account.id)) continue;
        counted.add(account.id);
        const report = reports.get(route.id);
        queue = Math.max(queue, report?.queueCount ?? 0);
        const signal = routeQuotaSignal(account, route);
        if (signal.blocked || report?.status === "cooldown") continue;
        if (signal.source === "observed" && signal.remaining !== void 0 && signal.remaining > 0) observedAvailable++;
        else if (signal.source === "manual" && signal.remaining !== void 0 && signal.remaining > 0) manualAvailable++;
        else unreported++;
      }
      const keywords = members.flatMap((r) => [r.model, r.label, providers.get(r.providerId)?.label ?? "", ...r.nodeIds]).concat(tags).join(" ").toLocaleLowerCase();
      return {
        key,
        model,
        label,
        tier,
        tags,
        ids: members.map((r) => r.id),
        keywords,
        eligibleAccounts: counted.size,
        observedAvailable,
        manualAvailable,
        unreported,
        queue,
        busy: enabled.length > 0 && enabled.every((r) => reports.get(r.id)?.status === "busy"),
        compatible: allowed.length > 0
      };
    }).sort((a, b) => b.tier - a.tier || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  }

  // web/task-model-pool.ts
  function taskModelPoolEditor(doc, initial, english, choicesFor) {
    const say = (it, en) => english ? en : it;
    const root = doc.createElement("details");
    root.className = "advanced task-model-pool";
    const summary = doc.createElement("summary");
    summary.textContent = say("Modelli per task", "Task models");
    const help = doc.createElement("p");
    help.className = "fine-print";
    help.textContent = say(
      "Per ogni task il planner pu\xF2 scegliere uno dei modelli autorizzati per quel ruolo. Se omette la scelta, viene usato il modello predefinito del ruolo.",
      "For each task the planner can choose one of the models authorized for that role. If it omits the choice, the role default is used."
    );
    const groups2 = doc.createElement("div");
    groups2.className = "task-model-pool-groups";
    root.append(summary, help, groups2);
    const selected = { coder: new Set(initial?.coder), researcher: new Set(initial?.researcher) };
    const dirty = /* @__PURE__ */ new Set();
    function refresh() {
      groups2.replaceChildren();
      for (const role of ["coder", "researcher"]) {
        const field = doc.createElement("fieldset");
        field.dataset.taskPoolRole = role;
        const legend = doc.createElement("legend");
        legend.textContent = role === "coder" ? say("Sviluppatore", "Developer") : say("Ricercatore", "Researcher");
        const count = doc.createElement("output");
        count.setAttribute("aria-live", "polite");
        const list = doc.createElement("div");
        list.className = "task-model-pool-list";
        field.append(legend, count, list);
        const ids = selected[role], represented = /* @__PURE__ */ new Set();
        const choices = choicesFor(role);
        const sync = () => {
          count.textContent = ids.size + " / 16";
          for (const input of list.querySelectorAll("input")) input.disabled = !input.checked && (ids.size >= 16 || input.dataset.withdrawn === "true");
        };
        const add = (title, id, aliases, withdrawn = false) => {
          const input = doc.createElement("input");
          input.type = "checkbox";
          input.value = id;
          input.checked = aliases.some((alias) => ids.has(alias));
          if (withdrawn) input.dataset.withdrawn = "true";
          const label = doc.createElement("label");
          label.append(input, doc.createTextNode(title));
          list.append(label);
          input.addEventListener("change", () => {
            dirty.add(role);
            for (const alias of aliases) ids.delete(alias);
            if (input.checked) ids.add(id);
            sync();
          });
        };
        for (const choice of choices) {
          for (const id of choice.ids) represented.add(id);
          add(choice.label, choice.model.id, choice.ids);
        }
        for (const saved of ids) {
          if (!represented.has(saved)) add(say("Modello precedentemente autorizzato, ora non disponibile", "Previously authorized model, now unavailable"), saved, [saved], true);
        }
        if (!list.childElementCount) list.textContent = say("Nessun modello compatibile con il target selezionato.", "No compatible model for the selected target.");
        groups2.append(field);
        sync();
      }
    }
    refresh();
    return {
      root,
      refresh,
      changes() {
        if (!dirty.size) return;
        const patch = {};
        for (const role of dirty) patch[role] = Array.from(selected[role]);
        return patch;
      }
    };
  }

  // web/project-developers.ts
  function teamRequestId(win) {
    return Array.from(win.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function peopleControls(doc, english) {
    const say = (it, en) => english ? en : it;
    const el = (tag, className = "", text = "") => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    const button = (text, action, style = "button small subtle") => {
      const b = el("button", style, text);
      b.type = "button";
      b.addEventListener("click", () => {
        void action();
      });
      return b;
    };
    return { say, el, button };
  }
  function peoplePicker(doc, english, candidates, changed) {
    const { el, say, button } = peopleControls(doc, english), selected = /* @__PURE__ */ new Set();
    const root = el("fieldset", "project-people-picker"), list = el("div", "project-people-list");
    root.append(el("legend", "", say("Developer disponibili", "Available developers")));
    const search = el("input", "input");
    search.type = "search";
    search.placeholder = say("Cerca per nome", "Search by name");
    search.setAttribute("aria-label", search.placeholder);
    const count = el("span", "fine-print");
    count.setAttribute("aria-live", "polite");
    const update = () => {
      count.textContent = say("Selezionati", "Selected") + " \xB7 " + selected.size + " / " + candidates.length;
      changed([...selected]);
    };
    const draw = () => {
      list.replaceChildren();
      for (const person of candidates.filter((person2) => person2.name.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))) {
        const line = el("label", "project-person-option"), check = el("input");
        check.type = "checkbox";
        check.checked = selected.has(person.id);
        check.addEventListener("change", () => {
          if (check.checked) selected.add(person.id);
          else selected.delete(person.id);
          update();
        });
        line.append(check, el("span", "", person.name));
        list.append(line);
      }
      if (!list.childElementCount) list.append(el("p", "fine-print", candidates.length ? say("Nessun risultato.", "No results.") : say("Tutti i developer disponibili fanno gi\xE0 parte del progetto.", "All available developers are already on the project.")));
    };
    const all = button(say("Seleziona tutti", "Select all"), () => {
      for (const person of candidates) selected.add(person.id);
      draw();
      update();
    }, "text-button");
    const clear = button(say("Deseleziona tutti", "Clear selection"), () => {
      selected.clear();
      draw();
      update();
    }, "text-button");
    const actions = el("div", "row");
    actions.append(all, clear, count);
    if (candidates.length) root.append(search, actions);
    root.append(list);
    search.addEventListener("input", draw);
    draw();
    update();
    return root;
  }
  function creationDevelopers(doc, api, english) {
    const { el, say, button } = peopleControls(doc, english);
    const root = el("details", "advanced"), body = el("div"), summary = el("summary", "", say("Aggiungi developer", "Add developer"));
    root.append(summary, body);
    let ids = [], loading = false, loaded = false;
    async function load() {
      if (loading || loaded || !root.open) return;
      loading = true;
      body.textContent = say("Caricamento\u2026", "Loading\u2026");
      try {
        const { candidates } = await api.request("GET", "/api/projects/developer-candidates");
        if (!root.isConnected) return;
        loaded = true;
        body.replaceChildren(peoplePicker(doc, english, candidates, (values) => {
          ids = values;
        }));
      } catch {
        body.replaceChildren(button(say("Riprova il caricamento", "Retry loading"), load));
      } finally {
        loading = false;
      }
    }
    root.addEventListener("toggle", () => {
      void load();
    });
    return { root, ids: () => ids };
  }
  function editProjectDevelopers(container, api, id, english, onChange, share) {
    const doc = container.ownerDocument, { el, say, button } = peopleControls(doc, english);
    const url = "/api/projects/" + encodeURIComponent(id) + "/developers";
    const error = el("p", "form-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const state = el("div"), notice = el("p", "fine-print");
    notice.setAttribute("role", "status");
    container.append(state, error, notice);
    let pending = false, sequence2 = 0;
    async function get() {
      const request = ++sequence2;
      try {
        const team = await api.request("GET", url);
        if (container.isConnected && request === sequence2) draw(team);
      } catch (e) {
        if (!container.isConnected || request !== sequence2) return;
        state.replaceChildren(button(say("Riprova", "Retry"), get));
        error.hidden = false;
        error.textContent = e.message;
      }
    }
    async function change(patch, result) {
      if (pending) return;
      pending = true;
      const request = ++sequence2;
      error.hidden = true;
      for (const item of state.querySelectorAll("button,input")) item.disabled = true;
      try {
        const team = await api.request("PATCH", url, patch);
        await onChange();
        if (container.isConnected && request === sequence2) {
          draw(team);
          notice.textContent = result;
          state.querySelector("h3")?.focus();
        }
      } catch (e) {
        if (!container.isConnected) return;
        await get();
        error.hidden = false;
        error.textContent = e.message;
      } finally {
        pending = false;
      }
    }
    function draw(team) {
      error.hidden = true;
      state.replaceChildren();
      const title = el("h3", "", say("Team del progetto", "Project team"));
      title.tabIndex = -1;
      state.append(title);
      state.append(el("p", "fine-print", say("Chi accede vede il Journey, le discussioni e i passaggi pubblicati. Scegli tu quali messaggi personali pubblicare.", "People with access can see the Journey, discussions and published handoffs. You choose which personal messages to publish.")));
      const roster = el("ul", "project-roster");
      for (const person of [team.owner, ...team.members]) {
        const row = el("li"), identity = el("div", "grow");
        identity.append(el("strong", "", person.name), el("small", "fine-print", person.id === team.owner.id ? say("Proprietario", "Owner") : person.role === "viewer" ? say("Osservatore", "Viewer") : "Developer"));
        row.append(identity);
        if (team.canManage && person.id !== team.owner.id) {
          const remove = button(say("Rimuovi", "Remove"), () => {
            const controls = el("div", "row");
            controls.append(
              button(say("Conferma rimozione", "Confirm removal"), () => change({ remove: [person.id] }, say("Accesso rimosso.", "Access removed.")), "button small danger"),
              button(say("Annulla", "Cancel"), () => {
                controls.replaceWith(remove);
                remove.focus();
              })
            );
            remove.replaceWith(controls);
            controls.querySelector("button")?.focus();
          });
          remove.setAttribute("aria-label", say("Rimuovi ", "Remove ") + person.name);
          row.append(remove);
        }
        roster.append(row);
      }
      state.append(roster);
      if (team.canManage) {
        let selected = [];
        const add = button(say("Aggiungi al progetto", "Add to project"), () => change({ add: selected }, say("Accesso al progetto aggiornato.", "Project access updated.")), "button primary");
        state.append(peoplePicker(doc, english, team.candidates, (ids) => {
          selected = ids;
          add.disabled = !ids.length;
        }), add);
      }
      if (share) state.append(button(say("Condividi il contesto della chat corrente", "Share the current chat context"), share, "text-button"));
    }
    state.textContent = say("Caricamento del team\u2026", "Loading team\u2026");
    void get();
  }

  // web/project-journey.ts
  var ProjectJourney = class {
    root;
    ui;
    api;
    base;
    actions;
    index;
    detail;
    threads;
    input;
    more;
    status;
    rows = [];
    next = null;
    selected;
    indexGeneration = 0;
    detailGeneration = 0;
    noteDraft = "";
    draftId = "";
    active = true;
    showingRun = "";
    updatingNote = false;
    constructor(doc, api, project, workspace, english, actions) {
      this.ui = peopleControls(doc, english);
      this.api = api;
      this.actions = actions;
      this.base = "/api/projects/" + encodeURIComponent(project.id) + "/journey";
      const { el, say, button } = this.ui;
      this.root = el("section", "project-journey");
      const head = el("header", "project-journey-header"), copy = el("div", "grow");
      copy.append(el("span", "eyebrow", say("JOURNEY DEL PROGETTO", "PROJECT JOURNEY")), el("h2", "", project.name), el("p", "fine-print", workspace));
      head.append(copy, button(actions.canManage ? say("Aggiungi developer", "Add developer") : say("Team del progetto", "Project team"), actions.people));
      const layout = el("div", "project-journey-layout");
      this.index = el("section", "project-journey-index");
      this.index.setAttribute("aria-label", say("Thread del progetto", "Project threads"));
      this.input = el("input", "input");
      this.input.type = "search";
      this.input.placeholder = say("Cerca un thread o un developer", "Find a thread or developer");
      this.input.setAttribute("aria-label", this.input.placeholder);
      this.input.addEventListener("input", () => this.drawIndex());
      this.threads = el("div", "project-thread-list");
      this.status = el("p", "fine-print");
      this.status.setAttribute("role", "status");
      this.more = button(say("Carica altri thread", "Load more threads"), () => this.loadIndex(true));
      this.more.hidden = true;
      this.index.append(this.input, this.threads, this.status, this.more);
      this.detail = el("section", "project-journey-detail");
      layout.append(this.index, this.detail);
      this.root.append(head, layout);
      this.drawEmpty();
    }
    get doc() {
      return this.root.ownerDocument;
    }
    dispose() {
      this.active = false;
      this.indexGeneration++;
      this.detailGeneration++;
      this.root.remove();
      this.rows = [];
      this.selected = void 0;
      this.noteDraft = "";
      this.draftId = "";
    }
    refresh() {
      void this.loadIndex(false);
      if (this.selected) void this.loadDetail();
    }
    drawEmpty() {
      const { el, say } = this.ui;
      this.detail.replaceChildren(el("h3", "", say("Discussioni e attivit\xE0", "Discussions and activity")), el("p", "fine-print", say("Apri un thread per leggere i passaggi pubblicati, discutere con i developer o seguire le attivit\xE0.", "Open a thread to read published handoffs, discuss with developers or follow the work.")));
    }
    async loadIndex(append) {
      if (!this.active || append && !this.next) return;
      const gen = ++this.indexGeneration, { el, say, button } = this.ui, cursor = append ? this.next : null;
      this.more.disabled = true;
      if (!this.rows.length) this.status.textContent = say("Caricamento\u2026", "Loading\u2026");
      try {
        const page = await this.api.request("GET", this.base + "?limit=30" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
        if (!this.active || gen !== this.indexGeneration) return;
        this.rows = append ? [...new Map([...this.rows, ...page.items].map((row) => [row.id, row])).values()] : page.items;
        this.next = page.nextCursor;
        this.more.hidden = !this.next;
        this.drawIndex();
      } catch (e) {
        if (!this.active || gen !== this.indexGeneration) return;
        this.rows = [];
        this.threads.replaceChildren();
        this.more.hidden = true;
        this.status.replaceChildren(el("span", "", e.message), button(say("Riprova", "Retry"), () => this.loadIndex(false)));
      } finally {
        if (this.active && gen === this.indexGeneration) this.more.disabled = false;
      }
    }
    drawIndex() {
      const { el, say, button } = this.ui, q = this.input.value.trim().toLocaleLowerCase();
      const visible = this.rows.filter((row) => [row.title, row.ownerName, row.sharedTitle].some((value) => value?.toLocaleLowerCase().includes(q)));
      this.threads.replaceChildren();
      for (const row of visible) {
        const choose = button("", () => this.actions.thread(row.id), "project-thread-choice");
        choose.dataset.projectThread = row.id;
        const name = row.personal || row.sharedTitle ? row.title : say("Conversazione del progetto", "Project conversation");
        choose.title = name;
        if (this.selected?.id === row.id) choose.setAttribute("aria-current", "true");
        const facts = [row.ownerName, this.actions.date(row.updatedAt)];
        if (row.runCount) facts.push(String(row.runCount) + " " + say("attivit\xE0", "runs"));
        if (row.lastRun) facts.push(this.actions.labels[row.lastRun.status] ?? row.lastRun.status);
        choose.append(el("strong", "", name), el("small", "", facts.join(" \xB7 ")));
        this.threads.append(choose);
      }
      this.status.textContent = visible.length ? "" : q ? say("Nessun risultato tra i thread caricati.", "No results among loaded threads.") : say("Nessun thread in questo progetto.", "This project has no threads yet.");
    }
    select(id) {
      if (this.selected?.id === id) return;
      this.selected = id ? { id } : void 0;
      this.noteDraft = "";
      this.draftId = "";
      this.showingRun = "";
      this.updatingNote = false;
      this.detailGeneration++;
      this.drawIndex();
      if (!id) {
        this.drawEmpty();
        return;
      }
      this.detail.textContent = this.ui.say("Caricamento del thread\u2026", "Loading thread\u2026");
      void this.loadDetail();
    }
    get threadUrl() {
      return this.base + "/" + encodeURIComponent(this.selected.id);
    }
    async loadDetail(more) {
      const selected = this.selected;
      if (!selected || !this.active) return;
      const gen = ++this.detailGeneration, base = this.threadUrl, { el, say, button } = this.ui;
      const suffix = (cursor) => "?limit=30" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
      try {
        const [detail, notes] = await Promise.all([
          more === "notes" ? selected.detail : this.api.request("GET", base + suffix(more === "runs" ? selected.detail?.nextCursor : null)),
          more === "runs" ? selected.notes : this.api.request("GET", base + "/notes" + suffix(more === "notes" ? selected.notes?.nextCursor : null))
        ]);
        if (!this.active || this.selected !== selected || gen !== this.detailGeneration) return;
        if (detail.thread.id !== selected.id) throw new Error(say("Thread non disponibile.", "Thread unavailable."));
        const combined = (a, b) => [...new Map([...a, ...b].map((row) => [row.id, row])).values()];
        const firstVisit = !selected.detail;
        selected.detail = more === "runs" && selected.detail ? { ...detail, items: combined(selected.detail.items, detail.items) } : detail;
        selected.notes = more === "notes" && selected.notes ? { ...notes, items: combined(selected.notes.items, notes.items) } : notes;
        const editor = this.detail.querySelector("textarea"), focused = !!editor && this.doc.activeElement === editor;
        const start = editor?.selectionStart, end = editor?.selectionEnd;
        this.drawDetail(selected);
        if (firstVisit && this.index.contains(this.doc.activeElement)) {
          const heading = this.detail.querySelector("h3");
          heading?.focus({ preventScroll: true });
          if (this.doc.defaultView.innerWidth <= 820) heading?.scrollIntoView?.({ block: "start" });
        }
        if (focused) {
          const next = this.detail.querySelector("textarea");
          next?.focus({ preventScroll: true });
          if (start !== void 0 && end !== void 0) next?.setSelectionRange(start, end);
        }
      } catch (e) {
        if (!this.active || this.selected !== selected || gen !== this.detailGeneration) return;
        selected.detail = void 0;
        selected.notes = void 0;
        this.detail.replaceChildren(el("p", "form-error", e.message), button(say("Riprova", "Retry"), () => this.loadDetail()));
      }
    }
    drawDetail(selected) {
      const { el, say, button } = this.ui;
      const data = selected.detail, notes = selected.notes;
      if (!data || !notes) return;
      const thread = data.thread, mine = thread.ownerId === this.actions.ownerId;
      const threadTitle = thread.sharedTitle || (mine ? thread.title : say("Conversazione del progetto", "Project conversation"));
      const head = el("header", "project-thread-head"), title = el("h3", "", threadTitle);
      title.tabIndex = -1;
      head.append(title, el("span", "fine-print", thread.ownerName + " \xB7 " + this.actions.date(thread.createdAt)));
      const controls = el("div", "row project-thread-actions");
      head.append(controls);
      controls.append(button(say("Collegamento al thread", "Thread link"), () => this.actions.copyLink(thread.id)));
      if (mine) controls.append(button(say("Apri la mia chat", "Open my chat"), () => this.actions.myChat(thread.id)));
      if (mine && !this.actions.viewer) controls.append(button(say("Modifica passaggio condiviso", "Edit shared handoff"), () => this.actions.publish(thread)));
      const error = el("p", "form-error");
      error.setAttribute("role", "alert");
      error.hidden = true;
      const action = async (b, f) => {
        if (b.disabled) return;
        b.disabled = true;
        error.hidden = true;
        try {
          await f();
        } catch (e) {
          if (this.active && this.selected === selected) {
            error.hidden = false;
            error.textContent = e.message;
          }
        } finally {
          b.disabled = false;
        }
      };
      if (thread.sourceThreadId) controls.append(button(say("Apri discussione di origine", "Open source discussion"), () => this.actions.thread(thread.sourceThreadId)));
      if (!this.actions.viewer) {
        const continuation = mine ? say("Usa discussione con l\u2019orchestratore", "Use discussion with orchestrator") : say("Continua nella mia chat", "Continue in my chat");
        const c2 = button(continuation, () => action(c2, async () => {
          const { conversation } = await this.api.request("POST", this.threadUrl + "/continue", {});
          if (this.active && this.selected === selected) await this.actions.continued(conversation);
        }));
        controls.append(c2);
      }
      const audience = el("p", "fine-print", say("Il team vede i passaggi e le note pubblicati. Ogni developer usa il proprio account per continuare il lavoro.", "Team members see published handoffs and notes. Each developer continues work using their own account."));
      const handoff = el("section", "project-handoff");
      if (thread.handoff) {
        handoff.append(el("h4", "", say("Passaggio condiviso", "Shared handoff")), el("p", "shared-text", thread.handoff));
      }
      if (!this.actions.viewer) handoff.append(el("small", "fine-print", say("La continuazione usa il passaggio e fino a 20 note disponibili al momento dell\u2019invio.", "Continuing uses the handoff and up to 20 notes available when you send.")));
      const discussion = el("section", "project-discussion");
      discussion.append(el("h4", "", say("Discussione di progetto", "Project discussion")));
      if (notes.nextCursor) discussion.append(button(say("Carica note precedenti", "Load earlier notes"), () => this.loadDetail("notes")));
      const list = el("ol", "project-notes");
      for (const note of [...notes.items].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
        const row = el("li"), who = el("div", "row spread"), stamp = el("time", "fine-print", this.actions.date(note.createdAt));
        stamp.dateTime = note.createdAt;
        who.append(el("strong", "", note.authorName), stamp);
        row.append(who, el("p", "shared-text", note.text));
        if (!this.actions.viewer && (note.authorId === this.actions.ownerId || this.actions.canManage)) {
          const withdraw = button(say("Ritira nota", "Withdraw note"), () => {
            const yes = button(say("Conferma ritiro", "Confirm withdrawal"), () => action(yes, async () => {
              await this.api.request("DELETE", this.threadUrl + "/notes/" + encodeURIComponent(note.id));
              if (this.active && this.selected === selected) await this.loadDetail();
            }), "button small danger");
            const cancel = button(say("Annulla", "Cancel"), () => {
              yes.remove();
              cancel.replaceWith(withdraw);
              withdraw.focus();
            }, "text-button");
            withdraw.replaceWith(yes, cancel);
            cancel.focus();
          }, "text-button");
          row.append(withdraw);
        }
        list.append(row);
      }
      if (!notes.items.length) discussion.append(el("p", "fine-print", say("Ancora nessuna nota condivisa.", "No shared notes yet.")));
      discussion.append(list);
      if (!this.actions.viewer) {
        const form = el("form", "project-note-editor"), label = el("label", "", say("Nota per il team", "Note for the team")), input = el("textarea", "input");
        input.maxLength = 8e3;
        input.readOnly = this.updatingNote;
        input.required = true;
        input.rows = 2;
        input.value = this.noteDraft;
        label.append(input);
        const submit = el("button", "button small primary", say("Pubblica nota", "Post note"));
        submit.type = "submit";
        submit.disabled = !this.noteDraft.trim() || this.updatingNote;
        input.addEventListener("input", () => {
          if (input.value !== this.noteDraft) this.draftId = "";
          this.noteDraft = input.value;
          submit.disabled = !input.value.trim() || this.updatingNote;
        });
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          void action(submit, async () => {
            if (this.updatingNote) return;
            this.updatingNote = true;
            input.readOnly = true;
            const text = input.value.trim();
            this.draftId ||= teamRequestId(this.doc.defaultView);
            try {
              await this.api.request("POST", this.threadUrl + "/notes", { text, clientId: this.draftId });
              if (this.active && this.selected === selected) {
                this.noteDraft = "";
                this.draftId = "";
              }
            } finally {
              if (this.selected === selected) this.updatingNote = false;
              input.readOnly = false;
            }
            if (this.active && this.selected === selected) await this.loadDetail();
          });
        });
        form.append(label, submit);
        discussion.append(form);
      }
      const activity = el("section", "project-run-list");
      activity.append(el("h4", "", say("Attivit\xE0 del thread", "Thread activity")));
      for (const run of data.items) {
        const row = el("article", "project-run-summary");
        const b = button(this.actions.labels[run.status] ?? run.status, () => {
          if (mine) return this.actions.myRun(run.id);
          this.showingRun = this.showingRun === run.id ? "" : run.id;
          this.drawDetail(selected);
        }, "button small subtle");
        b.dataset.projectRun = run.id;
        b.setAttribute("aria-label", say("Dettaglio attivit\xE0", "Activity details") + " \xB7 " + this.actions.date(run.createdAt));
        if (!mine) b.setAttribute("aria-expanded", String(this.showingRun === run.id));
        row.append(el("time", "fine-print", this.actions.date(run.createdAt)), el("span", "", run.mode === "mission" ? say("Missione", "Mission") : "Chat"), b);
        if (!mine && this.showingRun === run.id) {
          const facts = el("div", "project-run-facts");
          facts.append(
            el("p", "", say("Verifica", "Verification") + " \xB7 " + (run.verificationPassed ? say("Superata", "Passed") : say("Senza verifica superata", "No passed verification"))),
            el("p", "", say("File consegnati", "Delivered files") + " \xB7 " + run.deliveredFiles)
          );
          for (const task of run.tasks) facts.append(el("p", "", (this.actions.labels[task.role] ?? task.role) + " \xB7 " + (this.actions.labels[task.status] ?? task.status)));
          row.append(facts);
        }
        activity.append(row);
      }
      if (!data.items.length) activity.append(el("p", "fine-print", say("Nessuna attivit\xE0 registrata.", "No recorded activity.")));
      if (data.nextCursor) activity.append(button(say("Carica altre attivit\xE0", "Load more activity"), () => this.loadDetail("runs")));
      this.detail.replaceChildren(head, audience, error, handoff, discussion, activity);
    }
  };

  // web/catalog-source.ts
  function inferenceOrigin(provider) {
    if (!provider) return "endpoint";
    if (["gemrouter", "codex", "antigravity"].includes(provider.kind) || provider.tag === "gemrouter") return "cloud";
    if (localModel(provider)) return "local";
    if (provider.tag === "cloud" || ["openai-responses", "gemini", "anthropic"].includes(provider.kind)) return "cloud";
    return "endpoint";
  }
  function catalogSource(provider, nodes) {
    if (!provider) return "";
    if (provider.kind === "antigravity") return "Antigravity";
    if (provider.kind === "codex") return "Codex";
    if (provider.tag === "gemrouter") return "GemRouter";
    const hardware = localModel(provider) ? nodes.filter((node) => provider.nodeIds.includes(node.id)) : [];
    if (hardware.length > 1 && hardware.every((node) => node.kind === "strix")) return "Dual Strix";
    const cuda = hardware.find((node) => node.kind === "cuda");
    if (cuda) return cuda.label;
    return provider.label;
  }

  // web/ui/shell.ts
  function controlRoomShell(messageLimit, native = false) {
    const projectPicker = `<label class="sr-only" for="project-select">Progetto attivo</label><select id="project-select" class="project-switch" aria-describedby="project-workspace"><option value="">Scegli un progetto</option></select>`;
    const newProject = `<button id="new-project" class="icon-button" title="Nuovo progetto" aria-label="Nuovo progetto"></button>`;
    const appearance = `<button type="button" class="language-switch" id="language-switch"><span lang="it">IT</span><i aria-hidden="true">/</i><span lang="en">EN</span></button><button type="button" class="icon-button" id="theme-switch"></button>`;
    const workflows = `<button class="button subtle" id="quick-connect"><span>Collega modello</span></button><span class="connection-state" id="connection-state"><i class="status-dot"></i>COLLEGAMENTO</span><button class="button primary" id="guest-login-btn" aria-label="Accedi" hidden><span>Accedi</span></button><button class="button subtle" id="project-settings"><span>Progetto</span></button>`;
    const nativeToolbar = `<header class="topbar native-toolbar"><div class="native-project-strip"><button class="icon-button mobile-menu" id="mobile-menu" aria-label="Apri navigazione"></button>${projectPicker}${newProject}<details class="native-actions" id="native-actions"><summary aria-label="Azioni progetto" title="Azioni progetto">\u22EF</summary><div class="native-actions-menu"><div id="native-workspace-actions"></div><div class="native-settings-actions">${workflows}<button type="button" id="manage-workspace" class="text-button manage-workspace" hidden>Gestisci server e cartella</button></div><div class="native-appearance-actions">${appearance}</div></div></details></div><div class="native-thread-strip"><button type="button" id="native-conversations" class="native-thread-button" aria-controls="navigation-sidebar"><span id="native-conversation-title">Conversazioni</span><span aria-hidden="true">\u2304</span></button><button type="button" id="native-new-conversation" class="icon-button" aria-label="Nuova conversazione" title="Nuova conversazione">+</button><button class="button subtle mobile-team-button" id="show-team"><span>Squadra</span></button></div><div class="native-page-heading"><div class="breadcrumb" id="breadcrumb">SPAZIO DI LAVORO</div><h1 id="page-title">Chat e squadra</h1></div><small id="project-workspace" class="project-workspace sr-only"></small><details class="native-context" id="native-context"><summary id="native-context-label">Contesto di esecuzione</summary><div class="native-context-body"><p class="host-context" id="host-context" hidden></p><div id="execution-location" class="execution-location" aria-label="Server di esecuzione" hidden></div><div id="project-trail" class="project-trail" aria-label="Progetto e release candidate" hidden></div><section class="fleet-ribbon" id="fleet-ribbon" aria-label="Stato dell\u2019infrastruttura"></section></div></details></header>`;
    return `<a class="skip-link" href="#message-input">All'orchestratore</a>
      <div class="shell control-room-shell ${native ? "native-harness" : "workbench-shell"}" id="shell">${native ? "" : '<header class="wb-menubar" id="wb-menubar" aria-label="Menu applicazione"></header><nav class="wb-activitybar" id="wb-activitybar" aria-label="Barra attivit\xE0"></nav>'}<aside class="sidebar" aria-label="Progetti e conversazioni">
      <div class="brand-row"><a href="#control" class="brand" aria-label="yed1z Control Room">yed1z<span class="brand-dot">.</span></a><span class="brand-tag">Control Room</span></div>
      ${native ? `<div class="native-navigation-heading"><strong id="native-navigation-title">Il tuo harness</strong><button type="button" id="close-navigation" class="icon-button" aria-label="Chiudi navigazione" title="Chiudi navigazione"></button></div><div class="native-drawer-tabs" role="tablist" aria-label="Navigazione harness"><button type="button" id="native-tab-conversations" role="tab" aria-controls="native-history" aria-selected="true">Conversazioni</button><button type="button" id="native-tab-sections" role="tab" aria-controls="native-sections" aria-selected="false" tabindex="-1">Strumenti</button></div><div id="native-sections" role="tabpanel" aria-labelledby="native-tab-sections" hidden>` : `<div class="wb-context-heading"><span id="wb-context-title">PROGETTO</span><button type="button" id="wb-collapse-sidebar" class="icon-button" aria-label="Nascondi pannello laterale" title="Nascondi pannello laterale">\u2039</button><button type="button" id="close-navigation" class="icon-button" aria-label="Chiudi navigazione" title="Chiudi navigazione"></button></div><div class="project-label"><span class="eyebrow">IL TUO PROGETTO</span>${newProject}</div>${projectPicker}<small id="project-workspace" class="project-workspace"></small><button type="button" id="manage-workspace" class="text-button manage-workspace" hidden>Gestisci server e cartella</button><nav id="wb-mobile-activities" class="wb-mobile-activities" aria-label="Barra attivit\xE0"></nav><section id="wb-context-panel" class="wb-context-panel" aria-label="Dettaglio attivit\xE0" hidden></section><div id="wb-legacy-nav">`}<nav class="nav" aria-label="Sezioni"><span class="nav-group" data-nav-area="chat">PROGETTO</span><button class="nav-item active" data-nav-area="chat" data-view="control" aria-current="page">Chat e squadra</button><button class="nav-item" data-nav-area="chat" data-view="agents">Agenti</button><button class="nav-item" data-nav-area="chat" data-view="journey">Percorso del progetto</button><button class="nav-item" data-nav-area="chat" data-view="knowledge">Conoscenza</button><button class="nav-item" data-nav-area="chat" data-view="releases">Consegne e rilasci</button><span class="nav-group" data-nav-area="settings">CONFIGURAZIONE</span><button class="nav-item" data-nav-area="settings" data-view="models">Catalogo modelli</button><button class="nav-item" data-nav-area="settings" data-view="connections">Account e connessioni</button>${native ? '<button class="nav-item" data-view="workspace">Progetto ed editor</button>' : '<button type="button" class="nav-item" id="wb-project-setup" data-nav-area="settings">Impostazioni progetto</button><button type="button" class="nav-item" id="wb-workspace-setup" data-nav-area="settings">Server e cartella</button>'}<button class="nav-item" data-nav-area="settings" data-view="infrastructure">Dashboard cluster</button><button class="nav-item guide-link" data-nav-area="settings" data-view="manual">Manuale interattivo</button></nav></div>
      <div id="${native ? "native-history" : "wb-conversations"}" class="${native ? "native-history" : "wb-conversations"}" ${native ? 'role="tabpanel" aria-labelledby="native-tab-conversations"' : ""}><div class="sidebar-line"></div><div class="history-heading"><span class="eyebrow">CONVERSAZIONI</span><button id="new-conversation" class="icon-button" title="Nuova conversazione" aria-label="Nuova conversazione"></button></div>
      <label class="sr-only" for="history-search">Cerca una conversazione</label><input id="history-search" class="history-search" type="search" placeholder="Cerca nelle tue conversazioni\u2026" autocomplete="off"><div class="history" id="history"></div><button type="button" id="older-threads" class="text-button" hidden></button>
      <section id="mission-navigation" class="mission-navigation" aria-label="RC e missioni" hidden></section></div><div class="sidebar-footer"><div class="avatar" id="user-avatar">y</div><div class="user-copy"><strong id="user-name">Il tuo spazio</strong><small id="user-role">Connessione\u2026</small></div><button class="icon-button appearance-button" id="appearance-settings" aria-label="Aspetto" aria-haspopup="dialog" title="Aspetto"></button><button class="icon-button" id="user-action" aria-label="Esci" title="Esci"></button></div>${native ? "" : '<div id="wb-sidebar-sash" class="wb-sash" role="separator" aria-label="Larghezza pannello laterale" aria-orientation="vertical" tabindex="0"></div>'}</aside>
      <div class="sidebar-backdrop" id="sidebar-backdrop" aria-hidden="true"></div>
      <main class="workspace">${native ? nativeToolbar : `<header class="topbar"><div class="row"><button class="icon-button mobile-menu" id="mobile-menu" aria-label="Apri navigazione"></button><div><div class="breadcrumb" id="breadcrumb">SPAZIO DI LAVORO</div><h1 id="page-title">Chat e squadra</h1></div></div><div class="topbar-actions"><button type="button" class="language-switch" id="language-switch"><span lang="it">IT</span><i aria-hidden="true">/</i><span lang="en">EN</span></button><button type="button" class="icon-button" id="theme-switch"></button><div class="topbar-workflows"><button class="button subtle" id="quick-connect"><span>Collega modello</span></button><span class="connection-state" id="connection-state"><i class="status-dot"></i>COLLEGAMENTO</span><button class="button primary" id="guest-login-btn" aria-label="Accedi" hidden><span>Accedi</span></button><button class="button subtle" id="project-settings"><span>Progetto</span></button><button class="button subtle mobile-team-button" id="show-team"><span>Squadra</span></button></div></div></header>`}
      <div id="preview-location" class="preview-location" hidden></div>${native ? "" : `<p class="host-context" id="host-context" hidden></p><section class="fleet-ribbon" id="fleet-ribbon" aria-label="Stato dell'infrastruttura"></section>`}<div class="banner" id="banner" role="status" hidden><span></span><button class="icon-button" id="close-banner" aria-label="Chiudi avviso"></button></div>
      <div class="content" id="content">${native ? '<section class="native-start" id="native-start" aria-labelledby="native-start-title" hidden></section>' : ""}<section class="control-room" id="control-view" aria-label="Control room"><section class="conversation" aria-label="Orchestratore e conversazione">${native ? "" : '<div id="wb-document-tabs" class="wb-document-tabs" role="tablist" aria-label="Chat e file aperti" hidden></div><section id="wb-file-editor" class="wb-file-editor" aria-label="Anteprima file" hidden></section>'}<header class="conversation-heading"><div><h2><i class="role-orb"></i>Il tuo orchestratore</h2><p id="conversation-subtitle">Il contesto del progetto, una conversazione alla volta.</p></div><div class="conversation-actions"><button id="export-conversation" class="icon-button export-button" aria-label="Esporta conversazione" title="Esporta conversazione"></button><button id="context-info" class="icon-button" aria-label="Contesto dell'ultima attivit\xE0" title="Contesto dell'ultima attivit\xE0"></button></div></header>
      ${native ? "" : '<div id="execution-location" class="execution-location" aria-label="Server di esecuzione" hidden></div><div id="project-trail" class="project-trail" aria-label="Progetto e release candidate" hidden></div>'}<div class="work-nav" aria-label="Dettagli del progetto"><button class="text-button" id="open-journey" type="button">Percorso</button><button class="text-button" id="add-developer" type="button" hidden></button><button class="text-button" id="open-cluster" type="button">Cluster</button><button class="text-button" id="branch-thread" type="button" hidden>Crea ramo</button></div><div id="activity-strip" class="activity-strip"></div><div id="messages" class="messages" role="log" aria-label="Messaggi" aria-live="off"></div><div class="composer-wrap"><aside class="inline-approvals" id="inline-approvals" aria-label="Decisioni in attesa" aria-live="polite" hidden></aside><div id="composer-next" class="composer-next" hidden></div><form id="composer" class="composer"><div id="attachments-preview" class="attachments-preview" hidden></div><label class="sr-only" for="message-input">Parla con il tuo orchestratore</label><textarea id="message-input" rows="3" maxlength="${messageLimit}" placeholder="Scrivi al tuo orchestratore\u2026" required></textarea><div class="composer-tools">
      <div class="composer-models"><button id="attach-file" class="icon-button" type="button" aria-label="Allega un documento" title="Allega un documento"></button><button id="model-picker" class="model-button" type="button" aria-haspopup="dialog"><span id="model-label">Seleziona modello</span></button></div>
      <div class="composer-options"><div class="composer-choice"><label for="mode-select">Modalit\xE0</label><select id="mode-select"><option value="auto">Auto</option><option value="chat">Chat diretta</option><option value="mission">Squadra</option></select></div><div class="composer-choice" id="approval-control" hidden><label id="approval-label" for="approval-mode">Approvazioni</label><select id="approval-mode" aria-describedby="approval-mode-hint"><option value="manual">Manuale</option><option value="automatic">Automatica</option><option value="custom" disabled hidden>Personalizzata</option></select><span id="approval-mode-hint" class="sr-only"></span></div></div>
      <div class="composer-submit"><button id="mission-settings" class="icon-button" type="button" aria-label="Autonomia e limiti" title="Autonomia e limiti"></button><button id="stop" class="send stop" type="button" aria-label="Interrompi attivit\xE0" hidden></button><button id="send" class="send" type="submit" aria-label="Invia all'orchestratore"></button></div>
      </div></form><div class="composer-caption"><span id="composer-status" role="status">Il contesto resta nel progetto.</span><span class="keyboard-hint">Invio \u21B5 \xB7 A capo \u21E7\u21B5</span></div></div></section>
      <div id="team-backdrop" class="team-backdrop" aria-hidden="true"></div><aside id="agent-drawer" class="team-panel" aria-label="Squadra di agenti">${native ? "" : '<div id="wb-inspector-sash" class="wb-sash wb-inspector-sash" role="separator" aria-label="Larghezza pannello agenti" aria-orientation="vertical" tabindex="0"></div>'}<header class="team-header"><div class="row spread"><h2 class="row" id="team-title">La tua squadra</h2><button class="icon-button close-team" id="close-team" aria-label="Chiudi squadra"></button></div><p id="team-subtitle">Agenti, modelli e avanzamento in tempo reale.</p></header><div class="team-body" id="team-body"></div><div class="task-detail" id="task-detail" hidden></div><footer class="team-footer"><span id="team-footer-left">Nessuna attivit\xE0 in corso</span><span id="team-footer-right"></span></footer></aside></section><section id="page-view" class="page" hidden></section></div></main>${native ? "" : '<footer id="wb-statusbar" class="wb-statusbar" aria-label="Stato del workspace"></footer>'}</div><div class="toast-stack" id="toasts" role="status" aria-live="polite"></div><input id="file-input" type="file" accept=".md,.txt,.json,.csv,.ts,.tsx,.js,.py,.go,.rs,.yaml,.yml,.toml,.log,text/*,application/json" multiple hidden>`;
  }

  // web/ui/dialog.ts
  var sequence = 0;
  function openDialog(root, options) {
    const document2 = root.ownerDocument;
    const active = document2.activeElement;
    const dialog = document2.createElement("dialog");
    dialog.className = `dialog ${options.className ?? ""}`;
    const header = document2.createElement("header");
    header.className = "dialog-header";
    const copy = document2.createElement("div");
    const title = document2.createElement("h2");
    title.id = `yed1z-dialog-${++sequence}`;
    title.textContent = options.title;
    dialog.setAttribute("aria-label", options.title);
    copy.append(title);
    if (options.description) {
      const description = document2.createElement("p");
      description.id = title.id + "-description";
      description.textContent = options.description;
      copy.append(description);
      dialog.setAttribute("aria-describedby", description.id);
    }
    const close = document2.createElement("button");
    close.type = "button";
    close.className = "icon-button";
    close.title = options.closeLabel;
    close.setAttribute("aria-label", options.closeLabel);
    if (options.closeIcon) close.append(options.closeIcon);
    close.addEventListener("click", () => dialog.close());
    header.append(copy, close);
    const body = document2.createElement("div");
    body.className = "dialog-body";
    dialog.append(header, body);
    root.append(dialog);
    dialog.addEventListener("close", () => {
      const focused = document2.activeElement;
      const restore = !focused || focused === document2.body || focused === document2.documentElement || dialog.contains(focused);
      dialog.remove();
      if (restore && active?.isConnected && !root.querySelector("dialog[open]")) active.focus();
    });
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    return { dialog, body };
  }

  // web/workbench.ts
  var layoutKey = "yed1z.workbench.layout.v1";
  var icons = {
    explorer: "M8 3H4v18h13V8H8z M8 3v5h9 M8 3h8l5 5v10",
    git: "M6 6v11a3 3 0 0 0 3 3h5 M6 9h9a3 3 0 0 0 3-3 M8 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M20 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M18 20a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
    remote: "M3 3h18v13H3z M8 21h8 M12 16v5 M6 7l3 3-3 3 M12 12h5",
    settings: "M10 2h4l.5 3 2 1.2 2.8-1 2 3.5-2.2 2v2.6l2.2 2-2 3.5-2.8-1-2 1.2-.5 3h-4l-.5-3-2-1.2-2.8 1-2-3.5 2.2-2v-2.6l-2.2-2 2-3.5 2.8 1 2-1.2z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    chevron: "M9 5l7 7-7 7",
    conversations: "M3 4h18v13H9l-6 4z M7 8h10 M7 12h7",
    left: "M4 4h16v16H4z M9 4v16",
    right: "M4 4h16v16H4z M15 4v16",
    more: "M5 12h.2 M12 12h.2 M19 12h.2",
    refresh: "M20 9a8 8 0 1 0 0 6 M20 3v6h-6",
    folder: "M3 5h6l2 2h10v13H3z",
    file: "M5 3h9l5 5v13H5z M14 3v5h5",
    close: "M6 6l12 12 M6 18L18 6",
    copy: "M8 8h12v13H8z M4 16H2V2h12v2"
  };
  function mountWorkbench(root, api, options) {
    const doc = root.ownerDocument, win = doc.defaultView;
    const q = (selector) => root.querySelector(selector);
    const shell = q("#shell"), panel = q("#wb-context-panel");
    const t = (it, en) => doc.documentElement.lang === "en" ? en : it;
    const el = (tag, text, className) => {
      const element = doc.createElement(tag);
      if (text !== void 0) element.textContent = text;
      if (className) element.className = className;
      return element;
    };
    const svg = (name) => {
      const node = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      node.setAttribute("viewBox", "0 0 24 24");
      node.setAttribute("aria-hidden", "true");
      node.innerHTML = `<path d="${icons[name]}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;
      return node;
    };
    const button = (label, action, icon) => {
      const node = el("button", void 0, "wb-button");
      node.type = "button";
      node.title = label;
      node.setAttribute("aria-label", label);
      if (icon) node.append(svg(icon));
      node.append(el("span", label));
      node.addEventListener("click", action);
      return node;
    };
    const iconButton = (label, action, icon) => {
      const node = button(label, action, icon);
      node.classList.add("wb-icon-button");
      return node;
    };
    let data, project, currentView = "control", identity = "", epoch = 0, paneRevision = 0, fileRequest = 0, disposed = false;
    let directory;
    const expandedFolders = /* @__PURE__ */ new Set();
    const treePages = /* @__PURE__ */ new Map();
    let currentFile, currentConversationId;
    const files = /* @__PURE__ */ new Map();
    const dialogs = /* @__PURE__ */ new Set(), cleanups = [];
    let closeContext;
    const layout = { sidebar: 260, inspector: 300, collapsed: false, inspectorHidden: false, activity: "conversations" };
    try {
      const saved = JSON.parse(win.localStorage.getItem(layoutKey) ?? "{}");
      if (Number.isFinite(saved.sidebar)) layout.sidebar = Math.min(480, Math.max(200, saved.sidebar));
      if (Number.isFinite(saved.inspector)) layout.inspector = Math.min(480, Math.max(240, saved.inspector));
      layout.collapsed = saved.collapsed === true;
      layout.inspectorHidden = saved.inspectorHidden === true;
      if (["explorer", "git", "remote", "settings", "conversations"].includes(saved.activity)) layout.activity = saved.activity;
      if (saved.activity === "search") layout.activity = "explorer";
    } catch {
    }
    let lastChromeKey = "";
    const chromeKey = () => JSON.stringify([identity, project?.name, data?.version, doc.documentElement.lang]);
    const saveLayout = () => {
      try {
        win.localStorage.setItem(layoutKey, JSON.stringify(layout));
      } catch {
      }
    };
    const applyLayout = () => {
      shell.style.setProperty("--wb-sidebar-width", `${layout.sidebar}px`);
      shell.style.setProperty("--wb-inspector-width", `${layout.inspector}px`);
      shell.classList.toggle("wb-sidebar-hidden", layout.collapsed);
      shell.classList.toggle("wb-inspector-hidden", layout.inspectorHidden);
      q("#wb-sidebar-sash").setAttribute("aria-valuenow", String(layout.sidebar));
      q("#wb-inspector-sash").setAttribute("aria-valuenow", String(layout.inspector));
    };
    const info = (parent, message) => parent.append(el("p", message, "wb-help"));
    const error = (parent, reason) => {
      const message = el("p", reason instanceof Error ? reason.message : String(reason), "wb-error");
      message.setAttribute("role", "alert");
      parent.append(message);
    };
    const dialog = (title, description) => {
      const result = openDialog(root, { title, description, className: "wb-dialog", closeLabel: t("Chiudi", "Close"), closeIcon: svg("close") });
      dialogs.add(result.dialog);
      result.dialog.addEventListener("close", () => dialogs.delete(result.dialog), { once: true });
      return result;
    };
    const copy = async (text) => {
      try {
        if (api.copyText) {
          api.copyText(text);
          return;
        }
        await win.navigator.clipboard.writeText(text);
      } catch {
        const { body } = dialog(t("Copia percorso", "Copy path"));
        const field = el("input");
        field.value = text;
        field.readOnly = true;
        field.setAttribute("aria-label", t("Percorso da copiare", "Path to copy"));
        body.append(field);
        field.focus();
        field.select();
      }
    };
    const valid = (captured) => !disposed && captured === epoch;
    const relativePath = (path, base) => path === base ? "" : path.startsWith(base.replace(/\/$/, "") + "/") ? path.slice(base.replace(/\/$/, "").length + 1) : path;
    const projectPath = () => data?.executionContexts?.find((item) => item.projectId === project?.id)?.directory ?? project?.workspace ?? "";
    const activities = ["conversations", "explorer", "git", "remote", "settings"];
    const activityLabel = (id) => ({ explorer: t("Esplora file", "Explorer"), git: "Git", remote: t("Server remoti", "Remote explorer"), settings: t("Impostazioni", "Settings"), conversations: t("Conversazioni", "Conversations") })[id];
    const focusNav = () => {
      if (win.innerWidth <= 720 && !shell.classList.contains("sidebar-open")) q("#mobile-menu").click();
    };
    const activate = (activity) => {
      layout.activity = activity;
      layout.collapsed = false;
      applyLayout();
      saveLayout();
      if (activity === "git") navigate("workspace");
      if (activity === "remote") navigate("servers");
      if (activity === "conversations" && !["control", "agents", "journey", "knowledge", "releases"].includes(currentView)) navigate("control");
      renderActivity();
      focusNav();
    };
    const navigate = (view) => {
      showFile(void 0);
      options.navigate(view);
    };
    function renderChrome() {
      for (const selector of ["#wb-activitybar", "#wb-mobile-activities"]) {
        const bar = q(selector);
        bar.replaceChildren();
        for (const id of activities) {
          const node = iconButton(activityLabel(id), () => activate(id), id);
          node.dataset.activity = id;
          node.setAttribute("aria-pressed", String(layout.activity === id));
          bar.append(node);
        }
      }
      const menu = q("#wb-menubar");
      menu.replaceChildren(el("span", "y", "wb-mark"));
      const menus = [
        ["File", [[t("Apri cartella\u2026", "Open folder\u2026"), () => {
          void openFolderPicker({ projectId: project?.id });
        }], [t("Nuovo progetto", "New project"), () => q("#new-project").click()], [t("Nuova conversazione", "New conversation"), () => q("#new-conversation").click()]]],
        [t("Modifica", "Edit"), [[t("Copia percorso workspace", "Copy workspace path"), () => {
          if (projectPath()) void copy(projectPath());
        }], [t("Impostazioni progetto", "Project settings"), options.configureProject]]],
        [t("Visualizza", "View"), [[t("Mostra/nascondi barra laterale", "Toggle primary sidebar"), () => {
          layout.collapsed = !layout.collapsed;
          applyLayout();
          saveLayout();
        }], [t("Mostra/nascondi squadra", "Toggle team inspector"), toggleInspector], [t("Ripristina disposizione", "Reset layout"), () => {
          Object.assign(layout, { sidebar: 260, inspector: 300, collapsed: false, inspectorHidden: false });
          applyLayout();
          saveLayout();
        }], ...["explorer", "remote", "settings"].map((id) => [activityLabel(id), () => activate(id)])]],
        [t("Vai", "Go"), [[t("Chat", "Chat"), () => navigate("control")], [t("Percorso del progetto", "Project Journey"), () => navigate("journey")], [t("Consegne e rilasci", "Deliveries and releases"), () => navigate("releases")]]],
        [t("Aiuto", "Help"), [[t("Manuale interattivo", "Interactive manual"), () => navigate("manual")], [t("Account e connessioni", "Accounts and connections"), () => navigate("connections")]]]
      ];
      for (const [label, entries] of menus) {
        const details = el("details", void 0, "wb-menu"), summary = el("summary", label), list = el("div", void 0, "wb-menu-items");
        list.setAttribute("role", "menu");
        for (const [text, action] of entries) {
          const item = button(text, () => {
            details.open = false;
            action();
          });
          item.setAttribute("role", "menuitem");
          list.append(item);
        }
        details.append(summary, list);
        details.addEventListener("toggle", () => {
          if (details.open) {
            for (const other of menu.querySelectorAll("details")) if (other !== details) other.open = false;
          }
        });
        details.addEventListener("keydown", (event) => {
          const items = [...list.querySelectorAll("button")];
          if (event.key === "Escape") {
            details.open = false;
            summary.focus();
            event.preventDefault();
          }
          if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            details.open = true;
            const at = items.indexOf(doc.activeElement);
            items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
          }
        });
        menu.append(details);
      }
      menu.append(el("span", project?.name ?? "yed1z", "wb-window-title"), iconButton(t("Pannello laterale", "Primary sidebar"), () => {
        layout.collapsed = !layout.collapsed;
        applyLayout();
        saveLayout();
      }, "left"), iconButton(t("Squadra", "Team inspector"), toggleInspector, "right"));
      lastChromeKey = chromeKey();
      renderStatus();
    }
    function renderStatus() {
      const status = q("#wb-statusbar");
      status.replaceChildren();
      const context = data?.executionContexts?.find((item) => item.projectId === project?.id);
      const target = data?.targets.find((item) => item.id === project?.targetId);
      const remote = button(target ? `${target.kind === "ssh" ? "SSH" : t("Locale", "Local")} \xB7 ${target.label}` : t("Seleziona server", "Select server"), () => activate("remote"), "remote");
      remote.classList.add("wb-remote-status");
      status.append(remote);
      const path = button(projectPath() || t("Nessuna cartella associata", "No folder bound"), () => {
        void openFolderPicker({ projectId: project?.id });
      }, "folder");
      path.classList.add("wb-path-status");
      path.title = projectPath() || path.title;
      status.append(path);
      if (context) status.append(el("span", t("Cartella del coordinator", "Coordinator workspace"), "wb-status-detail"));
      status.append(button(currentFile ? t("Anteprima \xB7 sola lettura", "Preview \xB7 read only") : t("Chat", "Chat"), () => showFile(void 0)), el("span", data?.version ?? "", "wb-status-version"));
    }
    function toggleInspector() {
      if (win.innerWidth <= 1020) {
        q(shell.classList.contains("team-open") ? "#close-team" : "#show-team").click();
      } else {
        layout.inspectorHidden = !layout.inspectorHidden;
        applyLayout();
        saveLayout();
      }
    }
    function renderActivity() {
      ++paneRevision;
      shell.dataset.wbActivity = layout.activity;
      for (const node of root.querySelectorAll("[data-activity]")) node.setAttribute("aria-pressed", String(node.dataset.activity === layout.activity));
      q("#wb-context-title").textContent = activityLabel(layout.activity);
      const isNavigation = ["settings", "conversations"].includes(layout.activity);
      q("#wb-legacy-nav").hidden = !isNavigation;
      for (const item of q("#wb-legacy-nav").querySelectorAll("[data-nav-area]")) {
        item.hidden = item.dataset.navArea !== (layout.activity === "settings" ? "settings" : "chat");
      }
      q("#wb-conversations").hidden = layout.activity !== "conversations";
      panel.hidden = isNavigation;
      panel.replaceChildren();
      if (isNavigation) return;
      if (!data) {
        info(panel, t("Accedi per continuare.", "Sign in to continue."));
        return;
      }
      if (layout.activity === "remote") {
        void renderServers();
        return;
      }
      if (!project) {
        info(panel, t("Scegli o crea un progetto.", "Choose or create a project."));
        panel.append(button(t("Nuovo progetto", "New project"), () => q("#new-project").click()));
        return;
      }
      if (layout.activity === "git") {
        void renderRepositories();
        return;
      }
      if (!project.targetId || !data.executionContexts?.find((item) => item.projectId === project?.id)?.configured && !project.workspace) {
        info(panel, t("Questo progetto non ha ancora una cartella di esecuzione. Associa un server e una cartella per esplorare i file.", "This project has no execution folder yet. Bind a server and folder to browse files."));
        panel.append(button(t("Scegli server e cartella", "Choose server and folder"), () => {
          void openFolderPicker({ projectId: project?.id });
        }, "folder"));
        return;
      }
      const toolbar = el("div", void 0, "wb-panel-toolbar");
      toolbar.append(iconButton(t("Aggiorna file", "Refresh files"), () => {
        directory = void 0;
        treePages.clear();
        void renderProjectFiles();
      }, "refresh"), button(t("Apri cartella\u2026", "Open folder\u2026"), () => {
        void openFolderPicker({ projectId: project?.id });
      }, "folder"));
      if ((options.bindEditor || api.editorFolder) && api.native) toolbar.append(button(t("Usa cartella dell\u2019editor", "Use editor folder"), () => {
        void (options.bindEditor ?? bindEditor)();
      }));
      panel.append(toolbar);
      void renderProjectFiles();
    }
    async function renderProjectFiles() {
      const captured = epoch, revision = paneRevision, request = ++fileRequest, selected = project;
      if (!selected) return;
      const validPane = () => valid(captured) && revision === paneRevision && request === fileRequest;
      const base = `/api/projects/${encodeURIComponent(selected.id)}/files`;
      const listing = el("div", void 0, "wb-explorer-list");
      panel.querySelector(".wb-explorer-list")?.remove();
      panel.append(listing);
      const search = el("input");
      search.type = "search";
      search.placeholder = t("Cerca per nome\u2026", "Find by name\u2026");
      search.setAttribute("aria-label", t("Cerca file per nome", "Find files by name"));
      const tree = el("div", void 0, "wb-file-tree");
      tree.setAttribute("role", "tree");
      tree.setAttribute("aria-label", t("File del progetto", "Project files"));
      listing.append(search, tree);
      const fetchPage = (key = "", cursor) => api.request(
        "GET",
        base + "?" + new URLSearchParams({ path: key, ...cursor ? { cursor } : {} })
      );
      const actions = (entry) => {
        const result = [
          { label: t("Copia percorso", "Copy path"), action: () => {
            void copy(entry.path);
          } },
          { label: t("Copia percorso relativo", "Copy relative path"), action: () => {
            void copy(relativePath(entry.path, directory.rootPath));
          } }
        ];
        if (data?.user.role === "admin" || data?.user.role === "operator" && data.user.id === selected.ownerId) {
          result.push({ label: t("Sposta nel cestino\u2026", "Move to trash\u2026"), action: () => {
            void trashFile(entry);
          } });
        }
        return result;
      };
      let searchRevision = 0, timer;
      const loadBranch = async (container, key, page) => {
        const resultRevision = searchRevision;
        if (!validPane() || !container.isConnected) return;
        if (!page) {
          container.replaceChildren();
          info(container, t("Lettura cartella\u2026", "Reading folder\u2026"));
          try {
            page = treePages.get(key) ?? await fetchPage(key);
          } catch (reason) {
            if (validPane() && container.isConnected && resultRevision === searchRevision) {
              container.replaceChildren();
              error(container, reason);
              container.append(button(t("Riprova", "Retry"), () => {
                void loadBranch(container, key);
              }));
            }
            return;
          }
        }
        if (!validPane() || !container.isConnected || resultRevision !== searchRevision) return;
        const result = page;
        treePages.set(key, result);
        if (!key) directory = result;
        renderTree(container, result, (entry) => {
          if (entry.kind === "file") void openProjectFile(entry);
        }, actions, void 0, (entry, row) => {
          const child = el("div", void 0, "wb-tree-group");
          child.setAttribute("role", "group");
          const relative = relativePath(entry.path, result.rootPath);
          child.id = "wb-folder-" + encodeURIComponent(relative);
          row.setAttribute("aria-controls", child.id);
          const toggle = (open) => {
            row.setAttribute("aria-expanded", String(open));
            child.hidden = !open;
            if (open) {
              expandedFolders.add(relative);
              if (!child.childNodes.length) void loadBranch(child, relative);
            } else expandedFolders.delete(relative);
          };
          row.addEventListener("click", () => toggle(child.hidden));
          row.addEventListener("keydown", (event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              if (event.key === "ArrowRight" && !child.hidden) child.querySelector(".wb-tree-row")?.focus();
              else if (event.key === "ArrowLeft" && child.hidden) row.parentElement?.previousElementSibling instanceof win.HTMLElement && row.parentElement.previousElementSibling.focus();
              else toggle(event.key === "ArrowRight");
            }
          });
          row.append(svg("chevron"));
          row.lastElementChild.classList.add("wb-tree-chevron");
          child.hidden = !expandedFolders.has(relative);
          row.setAttribute("aria-expanded", String(!child.hidden));
          row.after(child);
          if (!child.hidden) void loadBranch(child, relative);
        });
        if (!result.entries.length) info(container, t("Cartella vuota", "Empty folder"));
        if (result.nextCursor) {
          const more = button(t("Carica altri file", "Load more files"), () => {
            more.disabled = true;
            void fetchPage(key, result.nextCursor).then((next) => {
              if (validPane() && container.isConnected && resultRevision === searchRevision) void loadBranch(container, key, { ...next, entries: [...result.entries, ...next.entries] });
            }).catch((reason) => {
              if (validPane() && container.isConnected && resultRevision === searchRevision) {
                error(container, reason);
                more.disabled = false;
              }
            });
          });
          container.append(more);
        }
      };
      search.addEventListener("input", () => {
        clearTimeout(timer);
        const query = search.value.trim(), searchId = ++searchRevision;
        if (query.length < 2) {
          void loadBranch(tree, "");
          return;
        }
        tree.replaceChildren();
        info(tree, t("Ricerca dei file\u2026", "Searching files\u2026"));
        timer = setTimeout(() => {
          void (async () => {
            try {
              const result = await api.request("GET", base + "/find?" + new URLSearchParams({ q: query }));
              if (!validPane() || searchId !== searchRevision) return;
              renderTree(tree, { ...result, path: result.rootPath, omitted: 0 }, (entry) => {
                if (entry.kind === "file") void openProjectFile(entry);
                else {
                  const segments = relativePath(entry.path, result.rootPath).split("/");
                  for (let count = 1; count <= segments.length; count++) expandedFolders.add(segments.slice(0, count).join("/"));
                  search.value = "";
                  search.dispatchEvent(new win.Event("input"));
                }
              }, actions);
              for (const row of tree.querySelectorAll(".wb-tree-row")) {
                const path = relativePath(row.dataset.path ?? "", result.rootPath);
                const parent = path.split("/").slice(0, -1).join("/");
                if (parent) row.append(el("small", parent, "wb-search-parent"));
              }
              if (!result.entries.length) info(tree, t("Nessun file trovato", "No files found"));
              if (result.truncated) info(tree, t("Ricerca parziale. Prova con un nome pi\xF9 preciso.", "Partial search. Try a more specific name."));
            } catch (reason) {
              if (validPane() && searchId === searchRevision) {
                tree.replaceChildren();
                error(tree, reason);
              }
            }
          })();
        }, 240);
      });
      async function trashFile(entry) {
        const relative = relativePath(entry.path, directory?.rootPath ?? projectPath());
        const { dialog: modal, body } = dialog(t("Sposta nel cestino", "Move to trash"), entry.path);
        info(body, t("Il contenuto rimane recuperabile nel cestino del progetto.", "You can recover the content from the project trash."));
        const action = button(t("Sposta nel cestino", "Move to trash"), () => {
          if (!verified) return;
          action.disabled = true;
          void api.request("POST", base + "/trash", { path: relative, identity: verified.identity }).then((result) => {
            if (!validPane() || !modal.isConnected) return;
            files.delete(entry.path);
            if (currentFile === entry.path || currentFile?.startsWith(entry.path + "/")) showFile(void 0);
            treePages.clear();
            search.value = "";
            ++searchRevision;
            void loadBranch(tree, "");
            body.replaceChildren(
              el("p", t("Spostato nel cestino", "Moved to trash")),
              el("code", result.trashPath),
              button(t("Copia percorso di recupero", "Copy recovery path"), () => {
                void copy(result.trashPath);
              })
            );
          }).catch((reason) => {
            if (validPane() && modal.isConnected) {
              error(body, reason);
              action.disabled = false;
            }
          });
        });
        action.classList.add("primary");
        action.disabled = true;
        body.append(action);
        let verified;
        try {
          verified = await api.request("GET", base + "/trash?" + new URLSearchParams({ path: relative }));
          if (validPane() && modal.isConnected) {
            action.disabled = false;
            action.focus();
          }
        } catch (reason) {
          if (validPane() && modal.isConnected) error(body, reason);
        }
      }
      await loadBranch(tree, "");
    }
    async function renderRepositories() {
      const captured = epoch, revision = paneRevision, selectedProject = project;
      if (!selectedProject) return;
      const tree = el("div", void 0, "wb-repositories");
      const select = el("select");
      select.setAttribute("aria-label", t("Server dei repository", "Repository server"));
      const filter = el("input");
      filter.type = "search";
      filter.placeholder = t("Cerca repository\u2026", "Find repositories\u2026");
      filter.setAttribute("aria-label", t("Cerca repository", "Find repositories"));
      const toolbar = el("div", void 0, "wb-panel-toolbar");
      toolbar.append(iconButton(t("Aggiorna repository", "Refresh repositories"), () => {
        void load();
      }, "refresh"), select);
      panel.append(toolbar, filter, tree);
      let list, found, sequence2 = 0;
      const current = () => valid(captured) && revision === paneRevision;
      const render = () => {
        if (!found || !current()) return;
        tree.replaceChildren();
        const query = filter.value.trim().toLocaleLowerCase();
        const results = found.entries.filter((entry) => !query || entry.path.toLocaleLowerCase().includes(query));
        for (const entry of results) {
          const row = el("div", void 0, "wb-repository");
          const active = entry.path === projectPath() && list.servers.find((s) => s.id === select.value)?.targetId === project?.targetId;
          const open = button(entry.name, () => {
            if (active) {
              navigate("workspace");
              return;
            }
            if (!list.servers.find((s) => s.id === select.value)?.canBind) return;
            void openFolderPicker({ serverId: select.value, initialPath: entry.path, projectId: selectedProject.id, repository: true });
          }, "git");
          open.title = entry.path;
          if (!active && (!list.servers.find((s) => s.id === select.value)?.canBind || data?.user.id !== selectedProject.ownerId && data?.user.role !== "admin")) open.disabled = true;
          row.append(open, el("small", active ? t("Repository del progetto", "Project repository") : relativePath(entry.path, found.rootPath) || found.rootPath));
          tree.append(row);
        }
        if (!results.length) info(tree, query ? t("Nessun repository corrisponde alla ricerca.", "No repositories match.") : t("Nessun repository trovato in questa root.", "No repositories found in this root."));
        if (found.truncated) info(tree, t("Elenco parziale. Apri una cartella dal server per trovare altri repository.", "Partial listing. Open a folder on the server to find more repositories."));
      };
      async function load() {
        const id = select.value, request = ++sequence2, host = list?.servers.find((s) => s.id === id);
        found = void 0;
        tree.replaceChildren();
        if (!host) return;
        info(tree, t("Cerco i repository sul server\u2026", "Finding repositories on the server\u2026"));
        try {
          const result = await api.request("GET", `/api/workbench/servers/${encodeURIComponent(id)}/repositories`);
          if (current() && request === sequence2) {
            found = result;
            render();
          }
        } catch (reason) {
          if (current() && request === sequence2) {
            tree.replaceChildren();
            error(tree, reason);
          }
        }
      }
      try {
        list = await getServers();
        if (!current()) return;
        const servers = list.servers.filter((server) => server.canBrowse);
        for (const host of servers) {
          const option = el("option", host.label + (host.rootPath ? " \xB7 " + host.rootPath : ""));
          option.value = host.id;
          select.append(option);
        }
        if (!servers.length) {
          info(tree, t("Nessun server accessibile.", "No accessible servers."));
          return;
        }
        const path = projectPath();
        const target = data?.targets.find((t2) => t2.id === selectedProject.targetId);
        const targetsOnNode = new Set(data?.targets.filter((t2) => t2.nodeId === target?.nodeId).map((t2) => t2.id));
        const preferred = servers.filter((s) => s.targetId && targetsOnNode.has(s.targetId)).sort((a, b) => (a.rootPath?.length ?? 0) - (b.rootPath?.length ?? 0)).find((s) => !s.rootPath || path === s.rootPath || path.startsWith(s.rootPath.replace(/\/$/, "") + "/"));
        if (preferred) select.value = preferred.id;
        filter.addEventListener("input", render);
        select.addEventListener("change", () => {
          void load();
        });
        await load();
      } catch (reason) {
        if (current()) error(tree, reason);
      }
    }
    function renderTree(parent, result, open, actions, filter, directoryRow) {
      parent.replaceChildren();
      for (const entry of result.entries.filter((item) => !filter || item.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))) {
        const row = button(entry.name, () => open(entry), entry.kind === "directory" ? "folder" : "file");
        row.classList.add("wb-tree-row");
        row.title = entry.path;
        row.dataset.path = entry.path;
        row.setAttribute("role", "treeitem");
        row.setAttribute("aria-label", `${entry.name} \xB7 ${entry.kind === "directory" ? t("cartella", "folder") : t("file", "file")}`);
        row.tabIndex = parent.children.length ? -1 : 0;
        const context = (x, y) => contextMenu(row, actions(entry), x, y);
        row.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          context(event.clientX, event.clientY);
        });
        row.addEventListener("keydown", (event) => {
          const tree = parent.closest('[role="tree"]') ?? parent;
          const rows = [...tree.querySelectorAll(".wb-tree-row")].filter((item) => !item.closest("[hidden]")), at = rows.indexOf(row);
          let target;
          if (event.key === "ArrowDown") target = rows[Math.min(at + 1, rows.length - 1)];
          if (event.key === "ArrowUp") target = rows[Math.max(at - 1, 0)];
          if (event.key === "Home") target = rows[0];
          if (event.key === "End") target = rows.at(-1);
          if (target) {
            event.preventDefault();
            row.tabIndex = -1;
            target.tabIndex = 0;
            target.focus();
          }
          if (event.key === "ArrowRight" && entry.kind === "directory" && !directoryRow) {
            event.preventDefault();
            open(entry);
          }
          if (event.key === "F10" && event.shiftKey) {
            event.preventDefault();
            context();
          }
        });
        parent.append(row);
        if (directoryRow && entry.kind === "directory") directoryRow(entry, row);
      }
      if (!parent.children.length) info(parent, t("Nessun file in questa cartella.", "No files in this folder."));
      if (result.omitted) info(parent, t(`${result.omitted} voci non accessibili o filtrate.`, `${result.omitted} inaccessible or filtered entries.`));
    }
    function contextMenu(anchor, actions, x, y) {
      closeContext?.();
      const menu = el("div", void 0, "wb-context-menu");
      menu.setAttribute("role", "menu");
      const rect = anchor.getBoundingClientRect();
      menu.style.left = `${Math.max(4, Math.min(x ?? rect.left, win.innerWidth - 240))}px`;
      menu.style.top = `${Math.max(4, Math.min(y ?? rect.bottom, win.innerHeight - actions.length * 32 - 12))}px`;
      const remove = () => {
        menu.remove();
        doc.removeEventListener("pointerdown", outside);
        closeContext = void 0;
        if (anchor.isConnected) anchor.focus();
      };
      const outside = (event) => {
        if (!menu.contains(event.target)) remove();
      };
      for (const action of actions) {
        const item = button(action.label, () => {
          remove();
          action.action();
        });
        item.setAttribute("role", "menuitem");
        menu.append(item);
      }
      menu.addEventListener("keydown", (event) => {
        const items = [...menu.querySelectorAll("button")];
        if (event.key === "Escape") {
          event.preventDefault();
          remove();
        }
        if (["ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault();
          const at = items.indexOf(doc.activeElement);
          items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        }
      });
      (anchor.closest("dialog") ?? root).append(menu);
      menu.querySelector("button")?.focus();
      doc.addEventListener("pointerdown", outside);
      closeContext = remove;
    }
    async function openProjectFile(entry) {
      if (!project) return;
      const captured = epoch, projectId = project.id;
      try {
        const file = await api.request("GET", `/api/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(relativePath(entry.path, directory?.rootPath ?? projectPath()))}`);
        if (!valid(captured) || project?.id !== projectId) return;
        files.set(entry.path, file);
        options.navigate("control");
        showFile(entry.path);
      } catch (reason) {
        if (valid(captured)) error(panel, reason);
      }
    }
    function showFile(path) {
      currentFile = path;
      const conversation = q(".conversation");
      conversation.dataset.document = path ? "file" : "chat";
      const tabs = q("#wb-document-tabs"), editor = q("#wb-file-editor");
      tabs.replaceChildren();
      tabs.hidden = !files.size;
      editor.replaceChildren();
      editor.hidden = !path;
      if (files.size) {
        const chat = button(t("Chat", "Chat"), () => {
          showFile(void 0);
          tabs.querySelector('[aria-selected="true"]')?.focus();
        }, "conversations");
        chat.setAttribute("role", "tab");
        chat.setAttribute("aria-selected", String(!path));
        tabs.append(chat);
        for (const [name] of files) {
          const item = el("div", void 0, "wb-file-tab"), tab = button(name.split("/").at(-1), () => {
            showFile(name);
            tabs.querySelector('[aria-selected="true"]')?.focus();
          }, "file");
          item.setAttribute("role", "presentation");
          tab.setAttribute("role", "tab");
          tab.setAttribute("aria-selected", String(path === name));
          tab.title = name;
          item.append(tab, iconButton(t(`Chiudi ${name}`, `Close ${name}`), () => {
            files.delete(name);
            showFile(currentFile === name ? void 0 : currentFile);
            tabs.querySelector('[aria-selected="true"]')?.focus();
          }, "close"));
          tabs.append(item);
        }
      }
      const file = path ? files.get(path) : void 0;
      if (file) {
        const toolbar = el("div", void 0, "wb-file-toolbar");
        toolbar.append(el("span", file.path), iconButton(t("Copia percorso relativo", "Copy relative path"), () => {
          void copy(relativePath(path, directory?.rootPath ?? projectPath()));
        }, "copy"));
        editor.append(toolbar, el("p", t("Anteprima in sola lettura \xB7 le modifiche passano dagli agenti o dall\u2019editor collegato.", "Read-only preview \xB7 changes use agents or the connected editor."), "wb-help"));
        const pre = el("pre", file.content, "wb-code");
        pre.tabIndex = 0;
        pre.setAttribute("aria-label", t("Contenuto del file", "File content"));
        editor.append(pre, el("small", `SHA-256 ${file.sha256}`, "wb-file-digest"));
      }
      renderStatus();
    }
    async function getServers() {
      const result = await api.request("GET", "/api/workbench/servers");
      if (!Array.isArray(result.servers)) throw new Error(t("Gestione server non disponibile su questo coordinator.", "Server management is unavailable on this coordinator."));
      return result;
    }
    async function renderServers() {
      const captured = epoch, revision = paneRevision;
      panel.replaceChildren();
      info(panel, t("Lettura server\u2026", "Loading servers\u2026"));
      try {
        const result = await getServers();
        if (!valid(captured) || revision !== paneRevision) return;
        panel.replaceChildren();
        const toolbar = el("div", void 0, "wb-panel-toolbar");
        if (result.canManage) toolbar.append(button(t("Aggiungi server", "Add server"), () => serverForm()));
        const tools = [{ label: t("Aggiorna elenco", "Refresh list"), action: () => {
          void renderServers();
        } }];
        if (result.canManage) tools.push({ label: t("Importa SSH", "Import SSH"), action: () => {
          void importSsh();
        } });
        if (data?.user.role === "admin") tools.push({ label: t("Alias del coordinator", "Coordinator aliases"), action: () => {
          void importCoordinatorAliases();
        } });
        const listMenu = iconButton(t("Opzioni server", "Server options"), () => contextMenu(listMenu, tools), "more");
        listMenu.setAttribute("aria-haspopup", "menu");
        toolbar.append(listMenu);
        panel.append(toolbar);
        const archived = el("details", void 0, "wb-archived-servers");
        archived.append(el("summary", t("Server archiviati", "Archived servers")));
        const activeLabels = /* @__PURE__ */ new Map();
        for (const server of result.servers) if (server.state !== "archived") {
          activeLabels.set(server.label, (activeLabels.get(server.label) ?? 0) + 1);
        }
        for (const server of result.servers) {
          const card = el("section", void 0, "wb-server-card");
          card.append(el("strong", server.label), el("small", server.kind === "ssh" ? `SSH \xB7 ${server.sshAlias ?? server.hostname ?? ""}` : t("Locale", "Local")));
          if (server.rootPath && (activeLabels.get(server.label) ?? 0) > 1) card.append(el("code", server.rootPath));
          const state = el("span", { pending: t("Configurazione da completare", "Setup needed"), configured: t("Pronto da collegare", "Ready to connect"), verified: t("Raggiunto", "Reachable"), unavailable: t("Non raggiungibile", "Unreachable"), archived: t("Archiviato", "Archived") }[server.state], "wb-server-state");
          state.dataset.state = server.state;
          card.append(state);
          const actions = el("div", void 0, "wb-panel-toolbar");
          if (data?.user.role === "admin" && server.sshAlias && !server.targetId && server.state !== "archived") actions.append(button(t("Prepara server", "Prepare server"), () => provisionServer(server)));
          if (server.canBrowse && server.state !== "archived") actions.append(button(
            server.kind === "ssh" ? t("Connetti", "Connect") : t("Apri cartella", "Open folder"),
            () => {
              void openFolderPicker({ serverId: server.id, projectId: project?.id, connect: server.kind === "ssh" });
            },
            "folder"
          ));
          if (server.canManage) {
            const options2 = [
              { label: t("Modifica", "Edit"), action: () => serverForm(server) },
              { label: t("Condividi server", "Share server"), action: () => {
                void shareServer(server);
              } },
              server.state === "archived" ? { label: t("Ripristina collegamento", "Restore connection"), action: () => {
                void restoreServer(server, card);
              } } : { label: t("Archivia", "Archive"), action: () => archiveServer(server) }
            ];
            const menu = iconButton(t(`Opzioni di ${server.label}`, `Options for ${server.label}`), () => contextMenu(menu, options2), "more");
            menu.setAttribute("aria-haspopup", "menu");
            actions.append(menu);
          }
          card.append(actions);
          (server.state === "archived" ? archived : panel).append(card);
        }
        if (archived.childElementCount > 1) panel.append(archived);
        if (!result.servers.length) info(panel, t("Nessun server accessibile. Importa gli alias o registra un target autorizzato.", "No accessible servers. Import aliases or register an authorized target."));
      } catch (reason) {
        if (valid(captured) && revision === paneRevision) {
          panel.replaceChildren();
          error(panel, reason);
          panel.append(button(t("Riprova", "Retry"), () => {
            void renderServers();
          }));
        }
      }
    }
    function serverForm(server) {
      const { dialog: modal, body } = dialog(server ? t("Modifica server", "Edit server") : t("Registra server", "Register server"), t("Associa un runner autorizzato. Chiavi private e comandi SSH non vengono accettati da questo modulo.", "Bind an authorized runner. Private keys and SSH commands are not accepted in this form."));
      const form = el("form"), label = el("input"), target = el("select"), path = el("input");
      label.value = server?.label ?? "";
      label.required = true;
      path.value = server?.rootPath ?? "";
      path.placeholder = t("Radice registrata del runner", "Registered runner root");
      const placeholder = el("option", t("Seleziona runner autorizzato", "Select authorized runner"));
      placeholder.value = "";
      target.append(placeholder);
      for (const item of data?.targets ?? []) {
        const option = el("option", item.label);
        option.value = item.id;
        target.append(option);
      }
      target.value = server?.targetId ?? "";
      target.required = data?.user.role === "admin";
      target.disabled = data?.user.role !== "admin";
      path.readOnly = data?.user.role !== "admin";
      for (const [name, field] of [[t("Nome", "Name"), label], [t("Runner di esecuzione", "Execution runner"), target], [t("Cartella iniziale", "Initial folder"), path]]) {
        const wrap = el("label", name, "wb-field");
        wrap.append(field);
        form.append(wrap);
      }
      const submit = el("button", t("Salva server", "Save server"), "button primary");
      submit.type = "submit";
      form.append(submit);
      body.append(form);
      const captured = epoch;
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          await api.request(server ? "PATCH" : "POST", `/api/workbench/servers${server ? "/" + encodeURIComponent(server.id) : ""}`, { label: label.value, ...data?.user.role === "admin" ? { targetId: target.value, ...path.value.trim() ? { rootPath: path.value.trim() } : {} } : {}, ...server ? { expectedVersion: server.version } : {} });
          if (!valid(captured)) return;
          modal.close();
          activate("remote");
        } catch (reason) {
          if (valid(captured) && modal.isConnected) error(body, reason);
        } finally {
          submit.disabled = false;
        }
      });
    }
    async function shareServer(server) {
      const captured = epoch;
      const { dialog: modal, body } = dialog(t("Condividi server", "Share server"), t("La lettura dei file e il diritto di associare progetti sono permessi distinti. I file riservati restano esclusi.", "Reading files and binding projects are separate permissions. Sensitive files remain excluded."));
      info(body, t("Lettura collaboratori\u2026", "Loading collaborators\u2026"));
      try {
        const result = await api.request("GET", "/api/workbench/server-members");
        if (!valid(captured) || !modal.isConnected) return;
        body.replaceChildren();
        const selected = new Map([...server.memberIds.map((id) => [id, "read"]), ...(server.developerIds ?? []).map((id) => [id, "develop"])]);
        for (const user of result.users.filter((item) => item.id !== server.ownerId && item.id !== data?.user.id)) {
          const row = el("label", void 0, "wb-share-user"), select = el("select");
          for (const [value, label] of [["none", t("Nessun accesso", "No access")], ["read", t("Leggere file", "Read files")], ...["admin", "operator"].includes(user.role) ? [["develop", t("Leggere e usare nei progetti", "Read and use in projects")]] : []]) {
            const option = el("option", label);
            option.value = value;
            select.append(option);
          }
          select.value = server.developerIds?.includes(user.id) ? "develop" : server.memberIds.includes(user.id) ? "read" : "none";
          selected.set(user.id, select.value);
          select.addEventListener("change", () => selected.set(user.id, select.value));
          row.append(el("span", `${user.name} \xB7 ${user.role}`), select);
          body.append(row);
        }
        const owner = el("select");
        if (data?.user.role === "admin") {
          const wrap = el("label", t("Proprietario del server", "Server owner"), "wb-field");
          const none = el("option", t("Amministrazione del coordinator", "Coordinator administration"));
          none.value = "";
          owner.append(none);
          for (const user of result.users.filter((item) => ["admin", "operator"].includes(item.role))) {
            const item = el("option", user.name);
            item.value = user.id;
            owner.append(item);
          }
          owner.value = server.ownerId ?? "";
          wrap.append(owner);
          body.append(wrap);
        }
        const save = button(t("Salva accessi", "Save access"), () => {
          void (async () => {
            save.disabled = true;
            try {
              await api.request("PATCH", `/api/workbench/servers/${encodeURIComponent(server.id)}`, { expectedVersion: server.version, memberIds: [...selected].filter(([, role]) => role === "read").map(([id]) => id), developerIds: [...selected].filter(([, role]) => role === "develop").map(([id]) => id), ...owner.value && owner.value !== server.ownerId ? { ownerId: owner.value } : {} });
              if (valid(captured)) {
                modal.close();
                void renderServers();
              }
            } catch (reason) {
              if (valid(captured) && modal.isConnected) error(body, reason);
            } finally {
              save.disabled = false;
            }
          })();
        });
        save.classList.add("primary");
        body.append(save);
      } catch (reason) {
        if (valid(captured) && modal.isConnected) {
          body.replaceChildren();
          error(body, reason);
        }
      }
    }
    async function restoreServer(server, parent) {
      const captured = epoch;
      try {
        await api.request("PATCH", `/api/workbench/servers/${encodeURIComponent(server.id)}`, { expectedVersion: server.version, archived: false });
        if (valid(captured)) void renderServers();
      } catch (reason) {
        if (valid(captured)) error(parent, reason);
      }
    }
    function archiveServer(server) {
      const { dialog: modal, body } = dialog(t("Archivia server", "Archive server"), server.label);
      info(body, t("Il collegamento viene archiviato. I file sul server non vengono cancellati.", "The connection is archived. Server files are not deleted."));
      const captured = epoch;
      body.append(button(t("Conferma archiviazione", "Confirm archive"), () => {
        void (async () => {
          try {
            await api.request("DELETE", `/api/workbench/servers/${encodeURIComponent(server.id)}`, { expectedVersion: server.version });
            if (valid(captured)) {
              modal.close();
              void renderServers();
            }
          } catch (reason) {
            if (valid(captured)) error(body, reason);
          }
        })();
      }));
    }
    function provisionServer(server) {
      const captured = epoch;
      const { dialog: modal, body } = dialog(t("Prepara server SSH", "Prepare SSH server"), t("Il coordinator usa il proprio alias SSH e verifica la macchina. Dopo la conferma installa il runner yed1z e registra una cartella autorizzata.", "The coordinator uses its own SSH alias and verifies the machine. After confirmation it installs the yed1z runner and registers an authorized folder."));
      const rootPath = el("input");
      rootPath.placeholder = t("Home dell\u2019utente SSH (predefinita)", "SSH user home (default)");
      const field = el("label", t("Cartella autorizzata sul server", "Authorized server folder"), "wb-field");
      field.append(rootPath);
      const preview = el("div");
      body.append(el("strong", server.sshAlias), field);
      const check = button(t("Verifica e mostra anteprima", "Verify and preview"), () => {
        void (async () => {
          check.disabled = true;
          preview.replaceChildren();
          try {
            const proof = await api.request("POST", `/api/workbench/servers/${encodeURIComponent(server.id)}/provision/preview`, rootPath.value.trim() ? { rootPath: rootPath.value.trim() } : {});
            if (!valid(captured) || !modal.isConnected) return;
            for (const [name, value] of [[t("Alias SSH", "SSH alias"), proof.sshAlias], [t("Cartella", "Folder"), proof.rootPath], [t("Identit\xE0 macchina", "Machine identity"), proof.machineIdentity], ["Node.js", proof.nodeVersion], [t("Journal persistente", "Persistent journal"), proof.journalDirectory], ["Runner SHA-256", proof.runnerDigest]]) {
              const row = el("div", void 0, "wb-provision-fact");
              row.append(el("strong", name), el("code", value));
              preview.append(row);
            }
            info(preview, proof.reusesExistingJournal ? t("Il journal esistente verr\xE0 conservato.", "The existing journal will be retained.") : t("Verr\xE0 creato un journal persistente fuori dai progetti.", "A persistent journal will be created outside projects."));
            for (const diagnostic of proof.diagnostics) info(preview, diagnostic);
            const apply = button(t("Installa runner e registra server", "Install runner and register server"), () => {
              void (async () => {
                apply.disabled = true;
                try {
                  await api.request("POST", `/api/workbench/servers/${encodeURIComponent(server.id)}/provision`, { previewId: proof.id });
                  if (valid(captured)) {
                    modal.close();
                    await options.refresh();
                    activate("remote");
                  }
                } catch (reason) {
                  if (valid(captured) && modal.isConnected) error(preview, reason);
                } finally {
                  apply.disabled = false;
                }
              })();
            });
            apply.classList.add("primary");
            preview.append(apply);
          } catch (reason) {
            if (valid(captured) && modal.isConnected) error(preview, reason);
          } finally {
            check.disabled = false;
          }
        })();
      });
      body.append(check, preview);
    }
    async function importCoordinatorAliases() {
      const captured = epoch;
      const { dialog: modal, body } = dialog(t("Alias SSH del coordinator", "Coordinator SSH aliases"), t("Questi alias provengono dalla configurazione OpenSSH del coordinator. Non vengono mostrate chiavi o direttive di comando.", "These aliases come from the coordinator OpenSSH configuration. Keys and command directives are not shown."));
      info(body, t("Lettura alias\u2026", "Loading aliases\u2026"));
      try {
        const result = await api.request("GET", "/api/workbench/ssh/aliases");
        if (!valid(captured) || !modal.isConnected) return;
        body.replaceChildren();
        const selected = /* @__PURE__ */ new Set();
        for (const diagnostic of result.diagnostics) info(body, diagnostic);
        for (const alias of result.aliases) {
          const row = el("label", void 0, "wb-alias"), check = el("input");
          check.type = "checkbox";
          check.addEventListener("change", () => {
            check.checked ? selected.add(alias.alias) : selected.delete(alias.alias);
            apply.disabled = !selected.size;
          });
          row.append(check, el("span", `${alias.alias} \u2192 ${alias.hostname ?? ""}`));
          body.append(row);
          for (const diagnostic of alias.diagnostics) info(body, diagnostic);
        }
        const apply = button(t("Importa alias selezionati", "Import selected aliases"), () => {
          if (!selected.size) return;
          void (async () => {
            apply.disabled = true;
            try {
              await api.request("POST", "/api/workbench/servers/import-coordinator", { aliases: [...selected] });
              if (valid(captured)) {
                modal.close();
                activate("remote");
              }
            } catch (reason) {
              if (valid(captured) && modal.isConnected) error(body, reason);
            } finally {
              apply.disabled = false;
            }
          })();
        });
        apply.classList.add("primary");
        apply.disabled = !selected.size;
        body.append(apply);
      } catch (reason) {
        if (valid(captured) && modal.isConnected) {
          body.replaceChildren();
          error(body, reason);
        }
      }
    }
    async function importSsh() {
      const { dialog: modal, body } = dialog(t("Importa alias SSH", "Import SSH aliases"), t("Carica il file config di OpenSSH o incolla gli alias. Nessuna chiave privata. Include e regole non supportate sono segnalati prima di importare.", "Load your OpenSSH config file or paste aliases. No private keys. Unsupported Include directives and rules are reported before import."));
      const text = el("textarea"), upload = el("input"), preview = el("div"), captured = epoch;
      text.rows = 9;
      text.placeholder = "Host my-server\n  HostName server.example\n  User developer";
      text.setAttribute("aria-label", t("Configurazione SSH", "SSH configuration"));
      upload.type = "file";
      upload.setAttribute("aria-label", t("File config SSH", "SSH config file"));
      upload.addEventListener("change", async () => {
        const file = upload.files?.[0];
        if (!file) return;
        if (file.size > 128e3) {
          error(preview, t("Il file supera 128.000 byte.", "File exceeds 128,000 bytes."));
          return;
        }
        const content2 = await file.text();
        if (valid(captured) && modal.isConnected) text.value = content2;
      });
      body.append(upload, text);
      text.addEventListener("input", () => preview.replaceChildren());
      if (options.importEditorSsh || api.importSshConfig) body.append(button(t("Scegli config dall\u2019editor", "Choose config in editor"), () => {
        void (options.importEditorSsh ?? api.importSshConfig)().then((content2) => {
          if (content2 !== void 0 && valid(captured) && modal.isConnected) text.value = content2;
        }).catch((reason) => error(preview, reason));
      }));
      body.append(button(t("Analizza alias", "Preview aliases"), () => {
        void (async () => {
          preview.replaceChildren();
          const source = text.value;
          try {
            const result = await api.request("POST", "/api/workbench/ssh/import/preview", { text: source });
            if (!valid(captured) || !modal.isConnected) return;
            for (const item of result.diagnostics) info(preview, item);
            const selected = /* @__PURE__ */ new Set();
            for (const alias of result.aliases) {
              const row = el("label", void 0, "wb-alias"), check = el("input");
              check.type = "checkbox";
              check.checked = alias.supported;
              if (alias.supported) selected.add(alias.alias);
              check.addEventListener("change", () => {
                check.checked ? selected.add(alias.alias) : selected.delete(alias.alias);
                apply.disabled = !selected.size;
              });
              row.append(check, el("span", `${alias.alias} \u2192 ${alias.username ? alias.username + "@" : ""}${alias.hostname ?? "?"}:${alias.port ?? 22}`));
              preview.append(row);
              if (!alias.supported) info(preview, t("Importabile come alias in attesa: controlla la configurazione sul coordinator prima dell\u2019uso.", "May be imported as a pending alias: review coordinator configuration before use."));
              for (const item of alias.diagnostics) info(preview, item);
            }
            const apply = button(t("Importa alias selezionati", "Import selected aliases"), () => {
              void (async () => {
                apply.disabled = true;
                try {
                  await api.request("POST", "/api/workbench/servers/import", { text: source, aliases: [...selected] });
                  if (valid(captured)) {
                    modal.close();
                    activate("remote");
                  }
                } catch (reason) {
                  if (valid(captured)) error(preview, reason);
                } finally {
                  apply.disabled = false;
                }
              })();
            });
            apply.disabled = !selected.size;
            preview.append(apply);
          } catch (reason) {
            if (valid(captured) && modal.isConnected) error(preview, reason);
          }
        })();
      }));
      body.append(preview);
    }
    async function openFolderPicker(picker = {}) {
      const captured = epoch;
      const { dialog: modal, body } = dialog(picker.repository ? t("Associa repository", "Link repository") : picker.connect ? t("Connessione SSH", "SSH connection") : t("Apri cartella sul server", "Open server folder"));
      info(body, t("Lettura server\u2026", "Loading servers\u2026"));
      try {
        const available = await getServers();
        if (!valid(captured) || !modal.isConnected) return;
        body.replaceChildren();
        const select = el("select"), path = el("input"), explorer = el("div", void 0, "wb-folder-browser"), feedback = el("div");
        select.setAttribute("aria-label", t("Server", "Server"));
        path.setAttribute("aria-label", t("Percorso assoluto", "Absolute path"));
        for (const server of available.servers.filter((item) => item.canBrowse)) {
          const option = el("option", `${server.label} \xB7 ${server.rootPath ?? ""}`);
          option.value = server.id;
          select.append(option);
        }
        const requested = available.servers.find((item) => item.id === picker.serverId && item.canBrowse);
        const initial = picker.connect || picker.repository ? requested : requested ?? available.servers.find((item) => item.targetId === project?.targetId && item.canBrowse) ?? available.servers.find((item) => item.canBrowse);
        if (!initial) {
          info(body, t("Non ci sono server esplorabili. Configura un runner nella sezione Server remoti.", "No browsable servers. Configure a runner in Remote explorer."));
          body.append(button(t("Apri server remoti", "Open Remote explorer"), () => {
            modal.close();
            activate("remote");
          }));
          return;
        }
        select.value = initial.id;
        let listing, request = 0, connected = "";
        const selectedServer = () => available.servers.find((item) => item.id === select.value);
        const choose = button(picker.projectId ? t("Usa questa cartella per il progetto", "Use this folder for project") : t("Seleziona cartella", "Select folder"), () => {
          void selectFolder();
        });
        choose.classList.add("primary");
        choose.disabled = true;
        const controls = el("div", void 0, "wb-picker-path");
        controls.append(path, iconButton(t("Vai alla cartella", "Go to folder"), () => {
          void load(path.value);
        }, "folder"), iconButton(t("Copia percorso", "Copy path"), () => {
          if (listing) void copy(listing.path);
        }, "copy"));
        const footer = el("div", void 0, "wb-binding-footer");
        body.append(select, controls, explorer, feedback);
        modal.append(footer);
        footer.append(choose);
        path.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void load(path.value);
          }
        });
        select.addEventListener("change", () => {
          void load(selectedServer().rootPath);
        });
        async function load(absolutePath, append = false) {
          const sequence2 = ++request, server = selectedServer(), base = `/api/workbench/servers/${encodeURIComponent(server.id)}`;
          const connecting = picker.connect && server.kind === "ssh" && connected !== server.id;
          choose.disabled = true;
          feedback.replaceChildren();
          if (!append) explorer.replaceChildren(el("p", connecting ? t("Connessione SSH in corso\u2026", "Connecting over SSH\u2026") : t("Lettura cartella\u2026", "Reading folder\u2026"), "wb-help"));
          try {
            if (connecting) {
              const proof = await api.request("POST", base + "/verify", {});
              if (absolutePath === server.rootPath) absolutePath = proof.path;
            }
            if (!valid(captured) || !modal.isConnected || sequence2 !== request) return;
            const result = await api.request("GET", `${base}/tree?${new URLSearchParams({ ...absolutePath ? { path: absolutePath } : {}, ...append && listing?.nextCursor ? { cursor: listing.nextCursor } : {} })}`);
            if (!valid(captured) || !modal.isConnected || sequence2 !== request) return;
            if (picker.connect && server.kind === "ssh") {
              connected = server.id;
              info(feedback, t(`Connesso via SSH \xB7 ${server.label}`, `Connected via SSH \xB7 ${server.label}`));
            }
            listing = append && listing ? { ...result, entries: [...listing.entries, ...result.entries] } : result;
            path.value = listing.path;
            explorer.replaceChildren();
            const tree = el("div", void 0, "wb-file-tree");
            tree.setAttribute("role", "tree");
            tree.setAttribute("aria-label", t("Cartelle del server", "Server folders"));
            if (listing.parent !== void 0) explorer.append(button(t("Cartella superiore", "Parent folder"), () => {
              void load(listing.parent);
            }, "folder"));
            const current = listing;
            renderTree(tree, current, (entry) => {
              if (entry.kind === "directory") void load(entry.path);
              else if (picker.connect && entry.kind === "file") void previewFile(base, entry, current);
              else {
                feedback.replaceChildren();
                info(feedback, t("Seleziona una cartella, non un file.", "Choose a folder, not a file."));
              }
            }, (entry) => [{ label: t("Copia percorso", "Copy path"), action: () => {
              void copy(entry.path);
            } }, { label: t("Copia percorso relativo", "Copy relative path"), action: () => {
              void copy(entry.path.slice(current.rootPath.length).replace(/^\//, ""));
            } }, ...entry.kind === "directory" ? [{ label: t("Apri cartella", "Open folder"), action: () => {
              void load(entry.path);
            } }] : []]);
            explorer.append(tree);
            if (listing.nextCursor) explorer.append(button(t("Carica altri file", "Load more files"), () => {
              void load(listing.path, true);
            }));
            choose.disabled = !selectedServer().canBind;
            if (choose.disabled) info(feedback, t("Accesso in lettura: il titolare deve autorizzare l\u2019associazione del progetto.", "Read-only access: a server owner must authorize project binding."));
          } catch (reason) {
            if (valid(captured) && modal.isConnected && sequence2 === request) {
              connected = "";
              explorer.replaceChildren();
              error(explorer, reason);
              if (picker.connect) explorer.append(button(t("Riconnetti", "Reconnect"), () => {
                void load(absolutePath);
              }));
            }
          }
        }
        async function previewFile(base, entry, current) {
          const sequence2 = ++request;
          choose.disabled = true;
          try {
            const file = await api.request("GET", base + "/file?path=" + encodeURIComponent(entry.path));
            if (!valid(captured) || !modal.isConnected || sequence2 !== request) return;
            const pre = el("pre", file.content, "wb-code");
            pre.tabIndex = 0;
            explorer.replaceChildren(
              button(t("Torna alla cartella", "Back to folder"), () => {
                void load(current.path);
              }),
              el("p", file.path, "wb-help"),
              pre
            );
          } catch (reason) {
            if (valid(captured) && modal.isConnected && sequence2 === request) error(feedback, reason);
          }
        }
        async function selectFolder() {
          if (!listing) return;
          const sequence2 = ++request;
          choose.disabled = true;
          feedback.replaceChildren();
          const server = selectedServer();
          const selection = { serverId: server.id, targetId: server.targetId, path: listing.path, relativePath: relativePath(listing.path, listing.rootPath) };
          let confirmation = false;
          try {
            if (!picker.projectId) {
              picker.onSelect?.(selection);
              modal.close();
              return;
            }
            info(feedback, t("Controllo della cartella\u2026", "Checking the folder\u2026"));
            const base = `/api/projects/${encodeURIComponent(picker.projectId)}/workspace`;
            const proof = await api.request("POST", base + "/preview", { serverId: selection.serverId, path: selection.path, ...picker.editor ? { editor: picker.editor } : {} });
            if (!valid(captured) || !modal.isConnected || sequence2 !== request) return;
            if (picker.editor && proof.editorMatch !== true) throw new Error(t("La cartella dell\u2019editor non corrisponde al server verificato.", "The editor folder does not match the verified server."));
            confirmation = true;
            for (const element of [select, controls, explorer]) element.hidden = true;
            feedback.replaceChildren(
              el("strong", t("Cartella verificata", "Folder verified")),
              el("p", server.label, "wb-binding-server"),
              el("code", proof.absolutePath)
            );
            info(feedback, t("I prossimi lavori di questo progetto useranno questa cartella. Chat e prove restano nel progetto.", "Future work for this project uses this folder. Chats and evidence stay in the project."));
            const back = button(t("Cambia cartella", "Change folder"), () => {
              for (const element of [select, controls, explorer]) element.hidden = false;
              footer.replaceChildren(choose);
              void load(selection.path);
            });
            const confirm = button(t("Conferma associazione", "Confirm binding"), () => {
              confirm.disabled = back.disabled = true;
              void (async () => {
                try {
                  if (picker.editor) {
                    const currentEditor = await api.editorFolder?.();
                    if (!valid(captured) || !modal.isConnected) return;
                    if (!currentEditor || currentEditor.machineIdentity !== picker.editor.machineIdentity || currentEditor.path !== picker.editor.path)
                      throw new Error(t("La cartella dell\u2019editor \xE8 cambiata. Riapri l\u2019associazione.", "The editor folder changed. Reopen the binding."));
                  }
                  await api.request("POST", base + "/bind", { previewId: proof.id });
                  if (!valid(captured)) return;
                  picker.onSelect?.({ ...selection, relativePath: proof.relativePath });
                  modal.close();
                  await options.refresh();
                  directory = void 0;
                  treePages.clear();
                  renderActivity();
                } catch (reason) {
                  if (valid(captured) && modal.isConnected) {
                    error(feedback, reason);
                    confirm.disabled = back.disabled = false;
                  }
                }
              })();
            });
            confirm.classList.add("primary");
            footer.replaceChildren(back, confirm);
            confirm.focus({ preventScroll: true });
          } catch (reason) {
            if (valid(captured) && modal.isConnected && sequence2 === request) {
              feedback.replaceChildren();
              error(feedback, reason);
            }
          } finally {
            if (!confirmation && sequence2 === request && modal.isConnected) choose.disabled = !selectedServer().canBind;
          }
        }
        await load(picker.initialPath ?? (picker.projectId === project?.id && initial.targetId === project?.targetId && !picker.serverId ? projectPath() : initial.rootPath));
        if (picker.repository && listing && !choose.disabled) await selectFolder();
      } catch (reason) {
        if (valid(captured) && modal.isConnected) {
          body.replaceChildren();
          error(body, reason);
        }
      }
    }
    async function bindEditor() {
      if (!api.editorFolder || !project) return;
      const captured = epoch;
      try {
        const editor = await api.editorFolder();
        if (editor && valid(captured)) await openFolderPicker({ projectId: project.id, initialPath: editor.path, editor });
      } catch (reason) {
        if (valid(captured)) {
          const { body } = dialog(t("Associazione editor", "Editor binding"));
          error(body, reason);
        }
      }
    }
    function resize(handle, key, min) {
      handle.setAttribute("aria-valuemin", String(min));
      handle.setAttribute("aria-valuemax", "480");
      const set = (value) => {
        layout[key] = Math.round(Math.min(480, Math.max(min, value)));
        applyLayout();
        saveLayout();
      };
      handle.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          set(layout[key] + (event.key === "ArrowRight" ? 16 : -16) * (key === "inspector" ? -1 : 1));
        }
        if (event.key === "Home") {
          event.preventDefault();
          set(key === "sidebar" ? 260 : 300);
        }
      });
      handle.addEventListener("dblclick", () => set(key === "sidebar" ? 260 : 300));
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const start = event.clientX, width = layout[key];
        const move = (next) => set(width + (next.clientX - start) * (key === "inspector" ? -1 : 1));
        const end = () => {
          win.removeEventListener("pointermove", move);
          win.removeEventListener("pointerup", end);
          shell.classList.remove("wb-resizing");
        };
        win.addEventListener("pointermove", move);
        win.addEventListener("pointerup", end, { once: true });
        cleanups.push(end);
        shell.classList.add("wb-resizing");
      });
    }
    q("#wb-document-tabs").addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const tabs = [...q("#wb-document-tabs").querySelectorAll("[role=tab]")], at = tabs.indexOf(doc.activeElement);
      if (at < 0) return;
      event.preventDefault();
      tabs[event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (at + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]?.focus();
    });
    resize(q("#wb-sidebar-sash"), "sidebar", 200);
    resize(q("#wb-inspector-sash"), "inspector", 240);
    q("#wb-project-setup")?.addEventListener("click", options.configureProject);
    q("#wb-workspace-setup")?.addEventListener("click", () => {
      void openFolderPicker({ projectId: project?.id });
    });
    q("#wb-collapse-sidebar").addEventListener("click", () => {
      if (win.innerWidth <= 720) q("#close-navigation").click();
      else {
        layout.collapsed = true;
        applyLayout();
        saveLayout();
      }
    });
    const overlayObserver = new win.MutationObserver(() => {
      const overlay = win.innerWidth <= 720 && shell.classList.contains("sidebar-open") || win.innerWidth <= 1020 && shell.classList.contains("team-open");
      for (const id of ["#wb-menubar", "#wb-activitybar", "#wb-statusbar"]) q(id).inert = overlay;
    });
    overlayObserver.observe(shell, { attributes: true, attributeFilter: ["class"] });
    const languageObserver = new win.MutationObserver(() => {
      renderChrome();
      renderActivity();
    });
    languageObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ["lang"] });
    const keyboard = (event) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "e") {
        event.preventDefault();
        activate("explorer");
      }
      if (event.ctrlKey && event.key.toLowerCase() === "b" && !event.shiftKey) {
        event.preventDefault();
        layout.collapsed = !layout.collapsed;
        applyLayout();
        saveLayout();
      }
    };
    root.addEventListener("keydown", keyboard);
    applyLayout();
    renderChrome();
    return {
      update(next, selected, view, conversationId) {
        const nextIdentity = JSON.stringify([next.user.id, next.user.role, selected?.id, selected?.membershipRevision, selected?.targetId, selected?.workspace, next.executionContexts?.find((item) => item.projectId === selected?.id)?.directory]);
        if (identity && identity !== nextIdentity) {
          this.clear();
        }
        const changed = identity !== nextIdentity || project?.updatedAt !== selected?.updatedAt;
        identity = nextIdentity;
        const previousView = currentView;
        data = next;
        project = selected;
        currentView = view;
        const openServers = previousView !== view && view === "servers";
        if (openServers) {
          layout.activity = "remote";
          layout.collapsed = false;
          applyLayout();
        }
        const area = ["models", "connections", "manual", "infrastructure"].includes(view) ? "settings" : view === "workspace" ? "git" : view === "control" && layout.activity === "settings" ? "conversations" : void 0;
        const areaChanged = previousView !== view && area !== void 0 && layout.activity !== area;
        if (areaChanged) layout.activity = area;
        if ((currentView !== "control" || currentConversationId !== conversationId) && currentFile) showFile(void 0);
        currentConversationId = conversationId;
        if (lastChromeKey !== chromeKey()) renderChrome();
        if (changed || openServers || areaChanged || !panel.childNodes.length) {
          directory = void 0;
          renderActivity();
        }
      },
      clear() {
        ++epoch;
        ++paneRevision;
        closeContext?.();
        for (const modal of dialogs) {
          if (typeof modal.close === "function") modal.close();
          modal.remove();
        }
        dialogs.clear();
        data = void 0;
        project = void 0;
        directory = void 0;
        treePages.clear();
        expandedFolders.clear();
        files.clear();
        identity = "";
        currentConversationId = void 0;
        panel.replaceChildren();
        showFile(void 0);
        renderStatus();
      },
      dispose() {
        this.clear();
        disposed = true;
        for (const cleanup of cleanups) cleanup();
        overlayObserver.disconnect();
        languageObserver.disconnect();
        root.removeEventListener("keydown", keyboard);
      },
      openFolderPicker,
      bindEditor
    };
  }

  // web/native-harness.ts
  function mountNativeHarness(root, api, options) {
    const doc = root.ownerDocument, win = doc.defaultView;
    const q = (selector) => root.querySelector(selector);
    const t = (it, en) => doc.documentElement.lang === "en" ? en : it;
    const el = (tag, text, className) => {
      const node = doc.createElement(tag);
      if (text !== void 0) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const button = (label, action, className = "button") => {
      const node = el("button", label, className);
      node.type = "button";
      node.addEventListener("click", action);
      return node;
    };
    const listen = (node, type, action) => {
      node.addEventListener(type, action);
      cleanups.push(() => node.removeEventListener(type, action));
    };
    let data, project, conversationId;
    let identity = "", epoch = 0, disposed = false, drawer = "conversations", actionsKey = "";
    const cleanups = [], dialogs = /* @__PURE__ */ new Set();
    const menu = q("#native-actions");
    const valid = (captured, modal) => !disposed && captured === epoch && (!modal || modal.isConnected && modal.open);
    const showError = (parent, error) => {
      const node = el("p", error instanceof Error ? error.message : String(error), "form-error");
      node.setAttribute("role", "alert");
      parent.append(node);
    };
    const dialog = (title, description) => {
      const result = openDialog(root, { title, description, closeLabel: t("Chiudi", "Close"), className: "native-binding-dialog" });
      const close = result.dialog.querySelector(".dialog-header button");
      close.textContent = "\xD7";
      dialogs.add(result.dialog);
      result.dialog.addEventListener("close", () => dialogs.delete(result.dialog), { once: true });
      return result;
    };
    function selectDrawer(next, focus = false) {
      const starting = q("#shell").hasAttribute("data-native-start");
      drawer = starting ? "sections" : next;
      for (const name of ["conversations", "sections"]) {
        const selected = name === drawer, tab = q(`#native-tab-${name}`);
        tab.hidden = starting && name === "conversations";
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        const panel = q(name === "conversations" ? "#native-history" : "#native-sections");
        if (!q("#native-start").contains(panel)) panel.hidden = !selected;
      }
      if (focus) q(drawer === "conversations" ? "#history-search" : '#native-sections [aria-current="page"]')?.focus();
    }
    function openDrawer(next) {
      q("#mobile-menu").click();
      selectDrawer(next, true);
    }
    function render() {
      const title = data?.conversations.find((item) => item.id === conversationId && item.projectId === project?.id)?.title ?? t("Nuova conversazione", "New conversation");
      q("#native-conversation-title").textContent = title;
      q("#native-conversations").title = title;
      q("#native-conversations").setAttribute("aria-label", `${t("Conversazioni", "Conversations")}: ${title}`);
      q("#native-tab-conversations").textContent = t("Conversazioni", "Conversations");
      q("#native-tab-sections").textContent = t("Strumenti", "Harness tools");
      q("#native-navigation-title").textContent = t("Il tuo harness", "Your harness");
      if (!data?.workbenchFeatures?.editorWorkspace) q("#native-context-label").textContent = t("Contesto di esecuzione", "Execution context");
      q("#native-new-conversation").title = t("Nuova conversazione", "New conversation");
      q("#native-new-conversation").setAttribute("aria-label", t("Nuova conversazione", "New conversation"));
      q("#native-actions summary").title = t("Azioni progetto", "Project actions");
      q("#native-actions summary").setAttribute("aria-label", t("Azioni progetto", "Project actions"));
      const manage = !!project && !!data && data.user.role !== "viewer" && (data.user.role === "admin" || project.ownerId === data.user.id);
      const nextActionsKey = JSON.stringify([doc.documentElement.lang, identity, manage]);
      selectDrawer(drawer);
      if (actionsKey === nextActionsKey) return;
      actionsKey = nextActionsKey;
      const actions = q("#native-workspace-actions");
      actions.replaceChildren();
      if (api.editorFolder && !data?.workbenchFeatures?.editorWorkspace) {
        const bind = button(t("Associa cartella dell\u2019editor\u2026", "Bind editor folder\u2026"), () => {
          menu.open = false;
          void bindEditor();
        });
        bind.disabled = !manage;
        actions.append(bind);
      }
    }
    async function openFolderPicker(picker = {}) {
      const captured = epoch;
      const { dialog: modal, body } = dialog(t("Associa cartella dell\u2019editor", "Bind editor folder"), t("Scegli la cartella in VS Code. Il coordinator verifica che il runner veda la stessa macchina e la stessa cartella prima di usarla per il progetto.", "Choose the folder in VS Code. The coordinator verifies that the runner sees the same machine and folder before using it for the project."));
      body.append(el("p", t("Lettura cartella dell\u2019editor\u2026", "Reading editor folder\u2026"), "fine-print"));
      try {
        const editor = picker.editor ?? await api.editorFolder?.();
        if (!valid(captured, modal)) return;
        if (!editor) {
          body.replaceChildren(el("p", t("Apri una cartella in VS Code e ripeti l\u2019associazione. Nessun progetto \xE8 stato modificato.", "Open a folder in VS Code and repeat binding. No project has been changed."), "fine-print"));
          return;
        }
        const available = await api.request("GET", "/api/workbench/servers");
        if (!valid(captured, modal)) return;
        body.replaceChildren();
        const path = el("code", editor.path, "native-binding-path");
        const select = el("select");
        select.setAttribute("aria-label", t("Server autorizzato", "Authorized server"));
        const eligible = available.servers.filter((server) => server.canBind && server.canBrowse && server.targetId);
        for (const server of eligible) {
          const item = el("option", `${server.label} \xB7 ${server.rootPath ?? ""}`);
          item.value = server.id;
          select.append(item);
        }
        const initial = eligible.find((server) => server.id === picker.serverId) ?? eligible.find((server) => server.targetId === project?.targetId) ?? eligible[0];
        body.append(el("strong", t("Cartella aperta in VS Code", "Folder open in VS Code")), path);
        if (!initial) {
          body.append(el("p", t("Nessun server \xE8 autorizzato ad associare progetti per questo account. Chiedi al titolare del server l\u2019accesso developer.", "No server authorizes project binding for this account. Ask the server owner for developer access."), "fine-print"));
          body.append(button(t("Configurazione esecuzione", "Execution configuration"), () => {
            modal.close();
            options.navigate("servers");
          }));
          return;
        }
        select.value = initial.id;
        const field = el("label", t("Server del runner", "Runner server"), "native-binding-field");
        field.append(select);
        body.append(field);
        const feedback = el("div", void 0, "native-binding-feedback");
        let request = 0;
        const choose = button(t("Verifica associazione", "Verify binding"), () => {
          void preview();
        });
        choose.classList.add("primary");
        body.append(choose, feedback);
        select.addEventListener("change", () => {
          ++request;
          feedback.replaceChildren();
          choose.disabled = false;
        });
        async function currentEditor() {
          const current = await api.editorFolder?.();
          if (!current || current.machineIdentity !== editor.machineIdentity || current.path !== editor.path) throw new Error(t("La cartella dell\u2019editor \xE8 cambiata. Chiudi e ripeti l\u2019associazione dalla cartella corrente.", "The editor folder changed. Close and repeat binding from the current folder."));
        }
        async function preview() {
          const sequence2 = ++request, selected = eligible.find((server) => server.id === select.value);
          choose.disabled = true;
          feedback.replaceChildren();
          try {
            await currentEditor();
            if (!valid(captured, modal) || sequence2 !== request) return;
            const proof = picker.projectId ? await api.request("POST", `/api/projects/${encodeURIComponent(picker.projectId)}/workspace/preview`, { serverId: selected.id, path: editor.path, editor }) : await api.request("POST", `/api/workbench/servers/${encodeURIComponent(selected.id)}/verify`, { path: editor.path });
            if (!valid(captured, modal) || sequence2 !== request) return;
            const absolutePath = "absolutePath" in proof ? proof.absolutePath : proof.path;
            if (proof.machineIdentity !== editor.machineIdentity || absolutePath !== editor.path || picker.projectId && (!("editorMatch" in proof) || proof.editorMatch !== true)) throw new Error(t("La cartella dell\u2019editor non corrisponde al server verificato.", "The editor folder does not match the verified server."));
            feedback.append(el("strong", t("Macchina e cartella corrispondono", "Machine and folder match")), el("code", absolutePath), el("p", proof.machineIdentity, "fine-print"));
            feedback.append(el("p", picker.projectId ? t("I prossimi lavori useranno questa cartella. Conversazioni e prove esistenti restano conservate.", "Future work uses this folder. Existing conversations and evidence are retained.") : t("La cartella sar\xE0 proposta nel progetto. Il salvataggio eseguir\xE0 di nuovo la verifica prima dell\u2019associazione.", "The folder will be proposed for the project. Saving verifies it again before binding."), "fine-print"));
            const confirm = button(picker.projectId ? t("Conferma associazione", "Confirm binding") : t("Usa questa cartella", "Use this folder"), () => {
              void confirmBinding();
            });
            feedback.append(confirm);
            confirm.focus();
            async function confirmBinding() {
              confirm.disabled = true;
              try {
                await currentEditor();
                if (!valid(captured, modal) || sequence2 !== request) return;
                if ("id" in proof) await api.request("POST", `/api/projects/${encodeURIComponent(picker.projectId)}/workspace/bind`, { previewId: proof.id });
                if (!valid(captured, modal) || sequence2 !== request) return;
                const selection = { serverId: selected.id, targetId: selected.targetId, path: absolutePath, relativePath: proof.relativePath, editor };
                picker.onSelect?.(selection);
                modal.close();
                if (picker.projectId) await options.refresh();
              } catch (error) {
                if (valid(captured, modal) && sequence2 === request) showError(feedback, error);
              } finally {
                if (valid(captured, modal) && sequence2 === request) confirm.disabled = false;
              }
            }
          } catch (error) {
            if (valid(captured, modal) && sequence2 === request) showError(feedback, error);
          } finally {
            if (valid(captured, modal) && sequence2 === request) choose.disabled = false;
          }
        }
      } catch (error) {
        if (valid(captured, modal)) {
          body.replaceChildren();
          showError(body, error);
        }
      }
    }
    async function bindEditor() {
      if (data?.workbenchFeatures?.editorWorkspace && options.openEditorProject) await options.openEditorProject();
      else if (project) await openFolderPicker({ projectId: project.id });
    }
    listen(q("#mobile-menu"), "click", () => selectDrawer("conversations", true));
    listen(q("#native-conversations"), "click", () => openDrawer("conversations"));
    listen(q("#native-new-conversation"), "click", () => q("#new-conversation").click());
    for (const name of ["conversations", "sections"]) {
      const tab = q(`#native-tab-${name}`);
      listen(tab, "click", () => selectDrawer(name));
      listen(tab, "keydown", (raw) => {
        const event = raw;
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const next = event.key === "Home" ? "conversations" : event.key === "End" ? "sections" : name === "conversations" ? "sections" : "conversations";
          selectDrawer(next);
          q(`#native-tab-${drawer}`).focus();
        }
      });
    }
    listen(menu, "keydown", (raw) => {
      const event = raw;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        menu.open = false;
        q("#native-actions summary").focus();
      }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        menu.open = true;
        const controls = [...menu.querySelectorAll("button:not(:disabled)")].filter((node) => !node.closest("[hidden]"));
        const index = controls.indexOf(doc.activeElement);
        controls[event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1 : (index + (event.key === "ArrowDown" ? 1 : controls.length - 1)) % controls.length]?.focus();
      }
    });
    listen(doc, "pointerdown", (event) => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    listen(root, "keydown", (raw) => {
      const event = raw;
      if (event.altKey && event.shiftKey && event.key.toLowerCase() === "h" && !root.querySelector("dialog[open]")) {
        event.preventDefault();
        openDrawer("conversations");
      }
    });
    const language = new win.MutationObserver(render);
    language.observe(doc.documentElement, { attributes: true, attributeFilter: ["lang"] });
    render();
    return {
      update(next, selected, view, thread) {
        const key = JSON.stringify([next.user.id, next.user.role, selected?.id, selected?.membershipRevision, selected?.targetId, selected?.workspace]);
        if (identity && identity !== key) this.clear();
        identity = key;
        data = next;
        project = selected;
        conversationId = thread;
        q("#shell").dataset.harnessView = view;
        render();
      },
      clear() {
        ++epoch;
        identity = "";
        actionsKey = "";
        data = void 0;
        project = void 0;
        conversationId = void 0;
        menu.open = false;
        for (const modal of dialogs) {
          modal.close();
          modal.remove();
        }
        dialogs.clear();
        render();
      },
      dispose() {
        this.clear();
        disposed = true;
        language.disconnect();
        for (const cleanup of cleanups) cleanup();
      },
      openFolderPicker,
      bindEditor
    };
  }

  // web/native-workspace.ts
  function nativeWorkspacePanel(doc, api, options) {
    const t = (it, en) => options.english ? en : it;
    const el = (tag, text, className) => {
      const node = doc.createElement(tag);
      if (text !== void 0) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const panel = el("section", void 0, "native-workspace"), feedback = el("p", "", "fine-print");
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");
    const action = (label, run, disabled = false) => {
      const button = el("button", label, "button subtle");
      button.type = "button";
      button.disabled = disabled;
      button.addEventListener("click", async () => {
        if (button.disabled || !options.current()) return;
        button.disabled = true;
        feedback.textContent = "";
        try {
          await run();
        } catch (error) {
          if (options.current()) feedback.textContent = error instanceof Error ? error.message : t("Azione non disponibile.", "Action unavailable.");
        } finally {
          if (options.current()) button.disabled = disabled;
        }
      });
      return button;
    };
    panel.append(el("h2", options.editorScoped ? t("Cartella dell\u2019editor", "Editor folder") : t("Progetto ed editor", "Project and editor")));
    if (!options.editorScoped) panel.append(el("p", t("File, Git e connessioni remote si gestiscono in VS Code.", "Manage files, Git and remote connections in VS Code."), "fine-print"));
    const facts = el("dl", void 0, "git-details");
    const fact = (label, value) => {
      const row = el("div"), valueNode = el("dd", value);
      valueNode.title = value;
      row.append(el("dt", label), valueNode);
      facts.append(row);
    };
    const execution = options.execution, target = execution?.target;
    fact(t("Editor corrente", "Current editor"), [options.host?.machine || options.host?.host, options.host?.activeFolder || options.host?.folders?.map((folder) => folder.path).join(" \xB7 ") || options.host?.workspace].filter(Boolean).join(" \xB7 ") || t("Contesto editor non ancora ricevuto", "Editor context not received yet"));
    fact(t("Progetto", "Project"), options.project?.name ?? t("Nessun progetto selezionato", "No project selected"));
    if (!options.editorScoped) {
      fact(t("Esecuzione degli agenti", "Agent execution"), target ? [target.label, target.kind === "ssh" ? "SSH" : "coordinator", target.host].filter(Boolean).join(" \xB7 ") : t("Non configurata", "Not configured"));
      fact(t("Cartella del progetto", "Project directory"), execution?.directory ?? options.project?.workspace ?? t("Non configurata", "Not configured"));
    }
    panel.append(facts);
    if (options.editorScoped) panel.append(el("p", options.editorMatch ? t("La squadra pu\xF2 lavorare in questa cartella con i permessi del progetto.", "The team can work here with project permissions.") : t("I lavori avviati qui usano la root aperta in VS Code.", "Work started here uses the open VS Code workspace root."), "fine-print"));
    const binding = el("div", void 0, "row");
    if (options.canConfigure && (!options.editorScoped || options.editorMatch)) binding.append(action(options.editorScoped ? t("Imposta le verifiche", "Set verification") : t("Configura workspace", "Configure workspace"), options.configure));
    if (!options.editorScoped && options.project && options.canConfigure) binding.append(action(t("Associa la cartella di VS Code\u2026", "Bind the VS Code folder\u2026"), options.bindEditor, !api.editorFolder));
    panel.append(binding);
    if (execution && (!options.editorScoped || options.editorMatch)) {
      const recipes = el("details");
      recipes.append(el("summary", t("Comandi autorizzati agli agenti", "Commands authorized for agents") + " \xB7 " + execution.commands.length));
      if (execution.commands.length) {
        const list = el("ul");
        for (const command of execution.commands) list.append(el("li", command.label));
        recipes.append(list);
      } else recipes.append(el("p", t("Nessun comando o ricetta di verifica configurato per questo server.", "No commands or verification recipes are configured for this server."), "fine-print"));
      panel.append(recipes);
    }
    const ide = el("div", void 0, "native-workspace-actions");
    ide.append(el("h3", t("Nella finestra VS Code corrente", "In the current VS Code window")));
    const surfaceButtons = /* @__PURE__ */ new Map();
    for (const [surface, label] of [
      ["explorer", t("Apri Explorer di VS Code", "Open VS Code Explorer")],
      ["sourceControl", t("Apri Source Control di VS Code", "Open VS Code Source Control")],
      ["remoteExplorer", t("Apri Remote Explorer di VS Code", "Open VS Code Remote Explorer")]
    ]) {
      const button = action(label, () => api.openIdeSurface?.(surface), !api.openIdeSurface);
      surfaceButtons.set(surface, button);
      ide.append(button);
    }
    if (api.ideSurfaces) {
      const refresh = async () => {
        for (const button of surfaceButtons.values()) button.disabled = true;
        const surfaces = await api.ideSurfaces();
        if (!options.current()) return;
        for (const [surface, button] of surfaceButtons) {
          const state = surfaces.find((item) => item.surface === surface);
          button.disabled = !api.openIdeSurface || !state?.available;
          button.title = state?.available ? "" : t("Vista non disponibile in questo editor. Verifica che l\u2019estensione corrispondente sia attiva.", "View unavailable in this editor. Check that its extension is active.");
        }
      };
      ide.append(action(t("Aggiorna viste dell\u2019editor", "Refresh editor views"), refresh));
      void refresh().catch(() => {
        if (options.current()) feedback.textContent = t("Viste dell\u2019editor non verificate. Usa Aggiorna viste dell\u2019editor per riprovare.", "Editor views were not checked. Use Refresh editor views to retry.");
      });
    }
    panel.append(ide);
    const portal = el("div", void 0, "native-workspace-actions");
    portal.append(el("h3", t("Gestione nel gateway", "Gateway management")));
    portal.append(el("p", t("Il portale gestisce server autorizzati e sincronizzazioni Git dei progetti remoti. I profili Git del gateway restano separati dalle credenziali Git di VS Code.", "The portal manages authorized servers and Git synchronization for remote projects. Gateway Git profiles remain separate from VS Code Git credentials."), "fine-print"));
    for (const [view, label] of [["servers", t("Gestisci server nel portale", "Manage servers in the portal")], ["workspace", t("Gestisci Git remoto nel portale", "Manage remote Git in the portal")]])
      portal.append(action(label, () => api.openControlRoom?.({ view, projectId: options.project?.id }), !api.openControlRoom || view === "workspace" && !options.project));
    panel.append(portal, feedback);
    return panel;
  }

  // web/chat/message-view.ts
  function renderMessage(message, ui) {
    const request = message.role === "user";
    const service = message.source === "service";
    const label = request ? ui.t("Richiesta") : message.role === "system" ? ui.t("Progetto") : service ? ui.t("Servizio yed1z") : ui.t("Orchestratore");
    const article = ui.el("article", `message ${message.role}${service ? " service" : ""}${message.status === "streaming" ? " pending" : ""}`);
    article.dataset.messageId = message.id;
    article.setAttribute("aria-label", label);
    const meta = ui.el("header", "message-meta");
    const avatar = ui.el("span", "message-avatar");
    avatar.setAttribute("aria-hidden", "true");
    if (request) avatar.append(ui.icon("people"));
    else avatar.textContent = "y";
    const timestamp = ui.el("time", "timestamp", ui.time(message.createdAt));
    timestamp.dateTime = message.createdAt;
    meta.append(avatar, ui.el("strong", "", label), timestamp);
    if (ui.edit) {
      const title = ui.document.documentElement.lang === "en" ? "Edit message" : "Modifica messaggio";
      meta.append(ui.button("", ui.edit, { className: "icon-button chat-message-edit", icon: "edit", title }));
    }
    article.append(meta);
    if (message.role === "assistant" && (service || message.routeId)) {
      const route = ui.el("div", "message-route");
      if (service) route.append(ui.el("span", "service-label", ui.t("Nessuna inferenza")));
      else {
        const label2 = [ui.modelLabel ?? ui.t("Modello precedente"), ui.accountLabel].filter(Boolean).join(" \xB7 ");
        const name = ui.el("span", "message-model", label2);
        route.append(name);
        if (ui.inferenceBadge) route.append(ui.inferenceBadge);
      }
      article.append(route);
    }
    if (message.actions?.length) {
      const details = ui.el("details", "message-actions");
      const summary = ui.el("summary", "actions-summary");
      summary.append(ui.el("span", "summary-badge", ui.t`⚡ AZIONI & COMANDI (${message.actions.length})`));
      const list = ui.el("div", "actions-list");
      for (const act of message.actions) {
        const item = ui.el("div", "action-item");
        const header = ui.el("div", "action-header");
        header.append(ui.el("code", "action-cmd", act.title), ui.pill(act.status === "inProgress" ? "pending" : act.status === "failed" ? "error" : "ready", act.status ?? ui.t("completato")));
        item.append(header);
        if (act.detail && act.detail !== act.title) {
          const pre = ui.el("pre", "action-detail");
          pre.textContent = act.detail;
          item.append(pre);
        }
        list.append(item);
      }
      details.append(summary, list);
      article.append(details);
    }
    const failed = message.role === "assistant" && ui.run?.mode === "chat" && ["failed", "interrupted"].includes(ui.run.status);
    const body = ui.el("div", "message-body");
    body.append(renderMarkdown(ui.document, message.text || (message.status === "streaming" && !failed ? ui.t("Preparazione della risposta\u2026") : "")));
    article.append(body);
    if (failed) {
      const capacity = ui.run?.errorCode === "MODEL_CAPACITY" || /model is currently experiencing high demand/i.test(ui.run?.error ?? "");
      const queueTimeout = ui.run?.errorCode === "QUEUE_TIMEOUT";
      const notice = ui.el("div", "chat-failure");
      notice.append(
        ui.el("strong", "", queueTimeout ? ui.t("Il modello \xE8 ancora occupato") : capacity ? ui.t("Il modello \xE8 temporaneamente saturo") : ui.t("La risposta si \xE8 interrotta")),
        ui.el("p", "", capacity ? ui.t("Puoi attendere qualche minuto o scegliere un altro modello.") : ui.run?.error || ui.t("Puoi recuperare la domanda e riprovare."))
      );
      if (ui.recover) notice.append(ui.button(ui.t("Scegli modello e recupera domanda"), ui.recover, { className: "button small", icon: "chip" }));
      article.append(notice);
    }
    if (message.attachmentIds?.length) {
      const files = ui.el("div", "response-metrics");
      for (const id of message.attachmentIds) {
        const artifact = ui.artifacts.find((item) => item.id === id);
        if (!artifact) {
          files.append(ui.el("span", "fine-print", ui.t("File non pi\xF9 disponibile")));
          continue;
        }
        if (message.role === "assistant") {
          files.append(ui.button(ui.t`Scarica ${artifact.name}`, () => ui.downloadArtifact(artifact), { className: "context-chip", icon: "download", title: `${artifact.bytes} B \xB7 SHA-256 ${artifact.sha256}` }));
        } else {
          files.append(ui.button(artifact.name, () => ui.openArtifact(id), { className: "context-chip", icon: "file" }));
        }
      }
      article.append(files);
    }
    if (ui.share) article.append(ui.button(ui.document.documentElement.lang === "en" ? "Share with project" : "Condividi nel progetto", ui.share, { className: "text-button message-share", icon: "people" }));
    if (message.metrics) article.append(renderMetrics(message.metrics, ui));
    if (message.runId) {
      const run = ui.run;
      if (run) {
        const row = ui.el("div", "response-metrics");
        const label2 = run.mode === "chat" && run.status === "succeeded" ? request ? ui.t("Apri attivit\xE0") : ui.t("Risposta ricevuta") : `${run.mode === "mission" ? ui.t("Squadra") : ui.t("Attivit\xE0")} \xB7 ${ui.labels[run.status]}`;
        row.append(ui.button(label2, () => ui.openRun(run), { className: "context-chip message-activity", icon: "activity" }));
        article.append(row);
      }
    }
    if (message.status === "error" || message.status === "cancelled") {
      const row = ui.el("div", "response-metrics");
      row.append(ui.pill(message.status, message.status === "error" ? ui.t("Risposta incompleta") : ui.t("Risposta interrotta")));
      article.append(row);
    }
    return article;
  }
  function renderMetrics(metrics, ui) {
    const row = ui.el("div", "response-metrics stats-bar");
    if (!metrics) return row;
    const add = (parent, label, amount, suffix, digits = 1) => {
      if (amount === void 0 || !Number.isFinite(amount)) return;
      const chip = ui.el("span", "stat-chip", `${label} `);
      chip.append(ui.el("b", "", ui.value(amount, suffix, digits)));
      parent.append(chip);
    };
    const seconds = (milliseconds) => milliseconds === void 0 ? void 0 : milliseconds / 1e3;
    add(row, "in", metrics.inputTokens, " token", 0);
    add(row, "out", metrics.outputTokens, " token", 0);
    add(row, "decode", metrics.decodeTokensPerSecond, " tok/s");
    if (metrics.prefillTokensPerSecond !== void 0) add(row, "prefill", metrics.prefillTokensPerSecond, " tok/s");
    else add(row, "prefill", seconds(metrics.prefillMs), " s", 2);
    if (metrics.contextWindow !== void 0) row.append(ui.el("span", "stat-chip", ui.t`contesto ${ui.value(metrics.contextUsed)} / ${ui.formatNumber(metrics.contextWindow)}${metrics.contextSource === "estimated" ? ui.t(" \xB7 stimato") : ""}`));
    const details = ui.el("details", "measure-details");
    details.append(ui.el("summary", "", ui.t("Misure")));
    const more = ui.el("div", "measure-values");
    add(more, ui.t("totale"), metrics.totalTokens ?? (metrics.inputTokens === void 0 || metrics.outputTokens === void 0 ? void 0 : metrics.inputTokens + metrics.outputTokens), " token", 0);
    add(more, "cache", metrics.cachedInputTokens, " token", 0);
    add(more, ui.t("coda"), seconds(metrics.queueMs), " s", 2);
    add(more, ui.t("contesto"), seconds(metrics.contextMs), " s", 2);
    add(more, ui.t("caricamento"), seconds(metrics.loadMs), " s", 2);
    add(more, "TTFT", seconds(metrics.ttftMs), " s", 2);
    add(more, ui.t("durata"), seconds(metrics.durationMs), " s", 2);
    more.append(ui.el("span", "fine-print", ui.t`Fonte ${metrics.source === "unknown" ? ui.t("non disponibile") : metrics.source}`));
    details.append(more);
    row.append(details);
    return row;
  }

  // web/chat/history-window.ts
  function mergeWindows(older, current) {
    if (!older.messageWindow || !current.messageWindow || !older.messages.length || !current.messages.length) return;
    const a = older.messageWindow.before, b = current.messageWindow.before;
    const endA = a + older.messages.length, endB = b + current.messages.length;
    if (endA < b || endB < a) return;
    for (let index = Math.max(a, b); index < Math.min(endA, endB); index++) {
      if (older.messages[index - a].id !== current.messages[index - b].id) return;
    }
    const start = Math.min(a, b), end = Math.max(endA, endB);
    const messages2 = Array.from({ length: end - start }, (_, offset) => {
      const index = start + offset;
      return index >= b && index < endB ? current.messages[index - b] : older.messages[index - a];
    });
    return { messages: messages2, messageWindow: { total: current.messageWindow.total, before: start } };
  }
  var MessageHistory = class {
    api;
    context;
    generation = 0;
    pending = /* @__PURE__ */ new Map();
    previous = /* @__PURE__ */ new Map();
    failures = /* @__PURE__ */ new Set();
    constructor(api, context) {
      this.api = api;
      this.context = context;
    }
    adopt(next, previous) {
      if (!next.messageWindow || !previous?.messageWindow || next.ownerId !== previous.ownerId || next.projectId !== previous.projectId) return;
      if ((next.historyRevision ?? 0) !== (previous.historyRevision ?? 0)) {
        this.forget(next.id);
        return;
      }
      if (previous.updatedAt === next.updatedAt && previous.messageWindow.total === next.messageWindow.total) {
        next.messages = previous.messages;
        next.messageWindow = previous.messageWindow;
      } else if (previous.messages.length && previous.messageWindow.total <= next.messageWindow.total) {
        this.previous.set(next.id, previous);
      } else this.previous.delete(next.id);
    }
    failed(id) {
      return this.failures.has(id);
    }
    forget(id) {
      this.previous.delete(id);
      this.failures.delete(id);
    }
    clear() {
      this.generation++;
      this.previous.clear();
      this.failures.clear();
      this.pending.clear();
    }
    async read(chat) {
      if (!chat.messageWindow?.before) return this.context.current(chat.id);
      const generation = this.generation, before = chat.messageWindow.before, revision = chat.historyRevision ?? 0;
      const key = `${generation}/${chat.id}/${revision}/${before}`;
      const pending = this.pending.get(key);
      if (pending) return pending;
      const work = this.api.request("GET", `/api/conversations/${encodeURIComponent(chat.id)}/window?before=${before}`).then((page) => {
        if (generation !== this.generation) return;
        const current = this.context.current(chat.id);
        if (!current || current.ownerId !== chat.ownerId || current.projectId !== chat.projectId) return;
        if ((current.historyRevision ?? 0) !== revision || (page.historyRevision ?? 0) !== revision) return current;
        const window2 = page.messageWindow;
        if (page.id !== chat.id || page.ownerId !== chat.ownerId || page.projectId !== chat.projectId || !window2 || !Number.isSafeInteger(window2.before) || window2.before < 0 || window2.before >= before || window2.total < before || window2.before + page.messages.length !== before || new Set(page.messages.map((message) => message.id)).size !== page.messages.length) throw new Error(this.context.invalid());
        if (!current.messageWindow) return current;
        let result;
        if (!current.messages.length && current.messageWindow.before === before) {
          result = page;
          const previous = this.previous.get(chat.id);
          if (previous?.messageWindow && previous.messageWindow.total <= window2.total) result = mergeWindows(previous, page) ?? page;
        } else result = mergeWindows(page, current);
        if (!result) return current;
        current.messages = result.messages;
        current.messageWindow = result.messageWindow;
        this.previous.delete(chat.id);
        this.failures.delete(chat.id);
        return current;
      }).catch((error) => {
        const current = this.context.current(chat.id);
        if (generation === this.generation && current && (current.historyRevision ?? 0) === revision) {
          this.failures.add(chat.id);
          this.context.error(chat.id, error);
        }
        throw error;
      }).finally(() => {
        this.pending.delete(key);
      });
      this.pending.set(key, work);
      return work;
    }
  };

  // web/agents/status.ts
  var activeRunStatuses = /* @__PURE__ */ new Set(["queued", "planning", "executing", "reviewing", "verifying", "deploying"]);
  var closedRunStatuses = /* @__PURE__ */ new Set(["succeeded", "failed", "cancelled"]);
  function taskPaused(task) {
    return "control" in task && task.control === "paused";
  }
  function statusTone(status) {
    return ["online", "succeeded", "ready", "approved"].includes(status) ? "good" : ["running", "executing", "planning", "reviewing", "verifying", "deploying", "streaming"].includes(status) ? "active" : ["paused", "blocked", "cooldown", "stale", "pending", "awaiting_release", "candidate", "interrupted"].includes(status) ? "warning" : ["failed", "error", "offline", "denied", "expired"].includes(status) ? "error" : "";
  }

  // web/agents/task-browser.ts
  var TASK_PAGE_SIZE = 24;
  function taskState(task) {
    return taskPaused(task) ? "paused" : task.status;
  }
  function taskRoleLabel(task, labels2) {
    return task.roleDefinition?.name ?? labels2[task.role] ?? task.role;
  }
  function taskMatches(task, state, role, query) {
    const status = taskState(task);
    if (state === "active" && status !== "running") return false;
    if (state === "queued" && status !== "queued") return false;
    if (state === "attention" && !["paused", "blocked", "failed", "interrupted"].includes(status)) return false;
    if (state === "complete" && !["succeeded", "cancelled"].includes(status)) return false;
    if (role && (task.roleId ?? task.role) !== role) return false;
    return !query || [task.label, task.instruction, task.roleDefinition?.name, task.id].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase());
  }
  var TaskBrowser = class {
    root;
    counts;
    search;
    status;
    roles;
    list;
    pageLabel;
    previous;
    next;
    run;
    ui;
    selected = "";
    page = 0;
    selectTask = () => {
    };
    routeLabel = () => void 0;
    constructor(ui) {
      this.ui = ui;
      this.root = ui.el("section", "task-browser");
      this.counts = ui.el("div", "task-counts");
      const filters = ui.el("div", "task-filter-bar");
      this.search = ui.el("input");
      this.search.type = "search";
      const en = ui.document.documentElement.lang === "en";
      this.root.setAttribute("aria-label", en ? "Mission tasks" : "Attivit\xE0 della missione");
      this.search.placeholder = en ? "Search tasks\u2026" : "Cerca attivit\xE0\u2026";
      this.search.setAttribute("aria-label", en ? "Search tasks" : "Cerca attivit\xE0");
      this.status = ui.el("select");
      this.status.setAttribute("aria-label", en ? "Task status" : "Stato delle attivit\xE0");
      for (const [value, label] of [["all", en ? "All states" : "Tutti gli stati"], ["active", en ? "Working" : "Al lavoro"], ["queued", en ? "Queued" : "In coda"], ["attention", en ? "Needs attention" : "Da controllare"], ["complete", en ? "Finished" : "Concluse"]]) {
        const option = ui.el("option", "", label);
        option.value = value;
        this.status.append(option);
      }
      this.roles = ui.el("select");
      this.roles.setAttribute("aria-label", en ? "Task role" : "Ruolo delle attivit\xE0");
      filters.append(this.search, this.status, this.roles);
      this.list = ui.el("div", "task-list");
      this.list.setAttribute("role", "list");
      const paging = ui.el("div", "task-page-controls");
      this.previous = ui.button(en ? "Previous" : "Precedenti", () => {
        this.page--;
        this.render();
      }, { className: "button small subtle" });
      this.next = ui.button(en ? "Next" : "Successive", () => {
        this.page++;
        this.render();
      }, { className: "button small subtle" });
      this.pageLabel = ui.el("span");
      this.pageLabel.setAttribute("role", "status");
      paging.append(this.previous, this.pageLabel, this.next);
      const note = ui.el("p", "task-limit-note", en ? "Logical tasks. Parallel work is limited by account, hardware and workspace policies." : "Attivit\xE0 logiche. Il parallelismo dipende da account, hardware e regole del workspace.");
      this.root.append(this.counts, filters, this.list, paging, note);
      for (const input of [this.search, this.status, this.roles]) input.addEventListener(input === this.search ? "input" : "change", () => {
        this.page = 0;
        this.render();
      });
    }
    update(run, selected, ui, selectTask, routeLabel) {
      const changed = this.run?.id !== run.id;
      if (changed) {
        this.page = 0;
        this.search.value = "";
        this.status.value = "all";
        this.roles.value = "";
      }
      this.run = run;
      this.ui = ui;
      this.selectTask = selectTask;
      this.routeLabel = routeLabel;
      const role = this.roles.value;
      const choices = new Map(run.tasks.map((task) => [task.roleId ?? task.role, taskRoleLabel(task, ui.roleLabels)]));
      const signature = JSON.stringify([...choices]);
      if (this.roles.dataset.choices !== signature) {
        this.roles.replaceChildren();
        const all = ui.el("option", "", ui.document.documentElement.lang === "en" ? "All roles" : "Tutti i ruoli");
        all.value = "";
        this.roles.append(all);
        for (const [id, name] of choices) {
          const option = ui.el("option", "", name);
          option.value = id;
          this.roles.append(option);
        }
        this.roles.value = choices.has(role) ? role : "";
        this.roles.dataset.choices = signature;
      }
      if (selected && selected !== this.selected) {
        const task = run.tasks.find((t) => t.id === selected);
        if (task && !taskMatches(task, this.status.value, this.roles.value, this.search.value)) {
          this.status.value = "all";
          this.roles.value = "";
          this.search.value = "";
        }
        const index = this.filtered().findIndex((task2) => task2.id === selected);
        if (index >= 0) this.page = Math.floor(index / TASK_PAGE_SIZE);
      }
      this.selected = selected;
      this.render();
    }
    filtered() {
      return this.run?.tasks.filter((task) => taskMatches(task, this.status.value, this.roles.value, this.search.value.trim())) ?? [];
    }
    render() {
      const ui = this.ui, run = this.run;
      if (!run) return;
      const en = ui.document.documentElement.lang === "en";
      const tasks = this.filtered();
      this.page = Math.max(0, Math.min(this.page, Math.max(0, Math.ceil(tasks.length / TASK_PAGE_SIZE) - 1)));
      this.counts.replaceChildren();
      for (const [value, name] of [[run.tasks.length, en ? "planned" : "pianificate"], [run.tasks.filter((t) => taskState(t) === "running").length, en ? "active" : "attive"], [run.tasks.filter((t) => taskState(t) === "queued").length, en ? "queued" : "in coda"], [run.tasks.filter((t) => taskState(t) === "succeeded").length, en ? "done" : "concluse"]]) {
        const stat = ui.el("span");
        stat.append(ui.el("strong", "", String(value)), " " + name);
        this.counts.append(stat);
      }
      const focused = this.list.contains(ui.document.activeElement) ? ui.document.activeElement.dataset.taskId : void 0;
      this.list.replaceChildren();
      const start = this.page * TASK_PAGE_SIZE, visible = tasks.slice(start, start + TASK_PAGE_SIZE);
      let previousRole = "";
      for (const task of visible) {
        const role = taskRoleLabel(task, ui.roleLabels), state = taskState(task);
        if (role !== previousRole) {
          this.list.append(ui.el("h4", "task-group-label", role));
          previousRole = role;
        }
        const item = ui.el("div");
        item.setAttribute("role", "listitem");
        item.setAttribute("aria-posinset", String(tasks.indexOf(task) + 1));
        item.setAttribute("aria-setsize", String(tasks.length));
        const button = ui.el("button", `task-card ${state}${task.id === this.selected ? " selected" : ""}`);
        button.type = "button";
        button.dataset.taskId = task.id;
        button.setAttribute("aria-pressed", String(task.id === this.selected));
        const heading = ui.el("div", "task-role");
        heading.append(ui.el("i", `status-dot ${statusTone(state)}`), ui.el("span", "", role), ui.el("span", "task-number", String(run.tasks.indexOf(task) + 1).padStart(2, "0")));
        const footer = ui.el("div", "task-footer");
        footer.append(ui.el("span", "task-model", this.routeLabel(task.routeId) ?? (task.routeId === "service" ? "Coordinator" : task.routeId)), ui.el("span", "", ui.labels[state] ?? state));
        button.append(heading, ui.el("p", "task-title", task.label), footer);
        if (task.dependencies.length) button.append(ui.el("p", "task-deps", (en ? "After: " : "Dopo: ") + task.dependencies.map((id) => run.tasks.find((t) => t.id === id)?.label ?? id).join(" \xB7 ")));
        button.addEventListener("click", () => this.selectTask(task.id));
        item.append(button);
        this.list.append(item);
      }
      if (!tasks.length) this.list.append(ui.el("p", "fine-print", en ? "No tasks match these filters." : "Nessuna attivit\xE0 corrisponde ai filtri."));
      this.pageLabel.textContent = tasks.length ? `${start + 1}\u2013${start + visible.length} / ${tasks.length}` : "0";
      this.previous.disabled = this.page === 0;
      this.next.disabled = start + visible.length >= tasks.length;
      this.previous.hidden = this.next.hidden = tasks.length <= TASK_PAGE_SIZE;
      if (focused) [...this.list.querySelectorAll("[data-task-id]")].find((b) => b.dataset.taskId === focused)?.focus({ preventScroll: true });
    }
  };
  var browsers = /* @__PURE__ */ new WeakMap();
  function taskBrowser(host, run, selected, ui, selectTask, routeLabel) {
    let browser = browsers.get(host);
    if (!browser || browser.root.lang !== ui.document.documentElement.lang) {
      browser = new TaskBrowser(ui);
      browser.root.lang = ui.document.documentElement.lang;
      browsers.set(host, browser);
    }
    browser.update(run, selected, ui, selectTask, routeLabel);
    return browser.root;
  }

  // web/agents/team-view.ts
  function renderTeamPanel(body, ui, options) {
    const scrollTop = body.scrollTop;
    const focusedControl = body.contains(ui.document.activeElement) ? ui.document.activeElement : void 0;
    const focusedTask = body.contains(ui.document.activeElement) ? ui.document.activeElement?.closest("[data-graph-task], [data-task-id]") : void 0;
    const focusKey = focusedTask?.getAttribute("data-graph-task") ?? focusedTask?.getAttribute("data-task-id");
    const run = options.run;
    body.replaceChildren(...options.approvals);
    if (!run) {
      const empty = ui.el("div", "team-empty");
      empty.append(ui.icon("people"), ui.el("strong", "", ui.t("Dai una direzione alla squadra.")), ui.el("p", "", ui.t("Quando avvii una missione, qui vedi chi lavora, con quale modello, da cosa dipende ogni attivit\xE0 e cosa ha prodotto.")));
      body.append(empty);
      return { left: ui.t("Nessuna attivit\xE0 in corso"), right: "" };
    }
    const card = ui.el("div", "run-card");
    const header = ui.el("div", "row spread");
    header.append(ui.el("span", "eyebrow", run.mode === "mission" ? ui.t("MISSIONE") : ui.t("CONVERSAZIONE")), ui.pill(run.status));
    card.append(header, ui.el("h3", "", run.goal));
    const complete = run.tasks.filter((item) => item.status === "succeeded").length;
    if (run.tasks.length) {
      const meter = ui.progress(complete / run.tasks.length * 100);
      meter.classList.add("progress-line");
      const copy = ui.el("div", "progress-copy");
      copy.append(ui.el("span", "", ui.t`${complete}/${run.tasks.length} attività`), ui.el("span", "", ui.t`Iterazione ${run.iteration}/${run.maxIterations}`));
      card.append(meter, copy);
    }
    const controls = ui.el("div", "run-controls");
    if (run.mode === "chat") {
      if (!closedRunStatuses.has(run.status)) controls.append(ui.button(ui.t("Interrompi risposta"), () => options.runAction(run, "cancel"), { className: "button small danger", icon: "stop", disabled: !options.canWrite }));
    } else if (activeRunStatuses.has(run.status)) controls.append(ui.button(ui.t("Pausa"), () => options.runAction(run, "pause"), { className: "button small subtle", icon: "pause", disabled: !options.canWrite }), ui.button(ui.t("Guida"), () => options.steerDialog(run), { className: "button small subtle", icon: "edit", disabled: !options.canWrite }), ui.button("Stop", () => options.runAction(run, "cancel"), { className: "button small danger", icon: "stop", disabled: !options.canWrite }));
    else if (["paused", "interrupted"].includes(run.status)) controls.append(ui.button(ui.t("Riprendi"), () => options.runAction(run, "resume"), { className: "button small primary", icon: "play", disabled: !options.canWrite || !!run.operations?.some((operation) => operation.state === "uncertain") }), ui.button(ui.t("Annulla"), () => options.runAction(run, "cancel"), { className: "button small danger", disabled: !options.canWrite }));
    else if (run.status === "awaiting_release") controls.append(ui.button(ui.t("Esamina la consegna"), options.openReleases, { className: "button small primary", icon: "rocket" }), ui.button(ui.t("Annulla"), () => options.runAction(run, "cancel"), { className: "button small subtle", disabled: !options.canWrite }));
    else if (!closedRunStatuses.has(run.status)) controls.append(ui.button(ui.t("Metti in pausa"), () => options.runAction(run, "pause"), { className: "button small", icon: "pause", disabled: !options.canWrite }), ui.button(ui.t("Annulla"), () => options.runAction(run, "cancel"), { className: "button small danger", disabled: !options.canWrite }));
    if (options.accessDialog) controls.append(ui.button(ui.document.documentElement.lang === "en" ? "Team access" : "Accesso alla missione", () => options.accessDialog(run), { className: "button small subtle", icon: "people" }));
    if (run.phase && run.phase !== run.status) card.append(ui.el("p", "run-phase", run.phase));
    if (run.error) card.append(ui.el("p", "fine-print", run.error));
    if (controls.childElementCount) card.append(controls);
    body.append(card);
    options.renderRunOperations(body, run, true);
    const heading = ui.el("div", "section-heading");
    heading.append(ui.el("span", "eyebrow", ui.t("AGENTI E DIPENDENZE")), ui.el("span", "fine-print", ui.t`max ${run.maxParallel} in parallelo`));
    body.append(heading);
    if (run.tasks.length > 1) body.append(renderTaskGraph(run, ui, { selectedTaskId: options.selectedTaskId, width: options.width, selectTask: options.selectTask }));
    if (run.tasks.length) body.append(taskBrowser(body, run, options.selectedTaskId, ui, options.selectTask, options.routeLabel));
    else body.append(ui.el("p", "empty", run.mode === "chat" ? closedRunStatuses.has(run.status) ? ui.t("Risposta diretta. Nessuna squadra avviata.") : ui.t("Risposta diretta, senza pianificazione della squadra.") : ui.t("L\u2019orchestratore sta preparando il piano di lavoro.")));
    const left = ui.t`${run.budget.callsUsed}/${run.budget.maxModelCalls} chiamate`;
    const right = ui.t`${ui.formatNumber(run.budget.outputTokensUsed)} token output`;
    body.scrollTop = scrollTop;
    if (focusedControl?.isConnected && body.contains(focusedControl)) focusedControl.focus({ preventScroll: true });
    if (focusKey) Array.from(body.querySelectorAll("[data-graph-task], [data-task-id]")).find((element) => (focusedTask?.hasAttribute("data-graph-task") ? element.getAttribute("data-graph-task") : element.getAttribute("data-task-id")) === focusKey)?.focus({ preventScroll: true });
    return { left, right };
  }
  function renderAgentDetail(target, ui, options) {
    const { run, historical } = options;
    const sameTask = target.dataset.detailTask === options.selectedTaskId;
    const focusTab = sameTask && target.contains(ui.document.activeElement) ? ui.document.activeElement?.dataset.taskTab : void 0;
    const expanded = sameTask ? [...target.querySelectorAll("details[data-detail-section][open]")].map((item) => item.dataset.detailSection) : [];
    target.dataset.detailTask = options.selectedTaskId;
    const task = run?.tasks.find((item) => item.id === options.selectedTaskId);
    target.replaceChildren();
    target.hidden = !task;
    if (!task || !run) return;
    const heading = ui.el("div", "row spread");
    heading.append(ui.el("h3", "", task.label), ui.button("", options.close, { className: "icon-button", icon: "close", title: ui.t("Chiudi dettaglio agente") }));
    target.append(heading, ui.pill(taskState(task)));
    const route = options.route(task.routeId);
    const account = options.account(route?.accountId);
    const meta = ui.el("dl", "detail-meta");
    const coordinatorPlan = task.routeId === "service";
    const deterministic = coordinatorPlan || ["tester", "release"].includes(task.role);
    const targetConfig = options.data?.targets.find((item) => item.id === (run.spec?.targetId ?? options.project?.targetId));
    const nodeNames = route?.nodeIds.map((id) => options.data?.nodes.find((item) => item.id === id)?.label ?? id).join(", ");
    for (const [label, text] of [[ui.t("Agente"), taskRoleLabel(task, ui.roleLabels)], [deterministic ? ui.t("Motore") : ui.t("Modello"), coordinatorPlan ? "Coordinator" : deterministic ? task.role === "tester" ? ui.t("Verifica eseguibile") : ui.t("Controller di rilascio") : route?.label ?? (task.routeId || "\u2014")], ["Account", deterministic ? "\u2014" : account?.label ?? "\u2014"], [ui.t("Inferenza"), nodeNames || (route && !deterministic ? ui.t("Provider remoto") : "\u2014")], ["Workspace", !coordinatorPlan && targetConfig && run.mode === "mission" ? `${targetConfig.label} \xB7 ${task.worktree?.workspace ?? run.worktree?.workspace ?? run.spec?.workspace ?? options.project?.workspace ?? "."}` : "\u2014"], [ui.t("Stato"), taskPaused(task) ? ui.t("In pausa") : ui.labels[task.status] ?? task.status]]) meta.append(ui.el("dt", "", label), ui.el("dd", "", text));
    if (run.mode === "mission") meta.append(ui.el("dt", "", ui.t("Missione")), ui.el("dd", "", run.id));
    const taskWorktree = task.worktree ?? run.worktree;
    if (taskWorktree) {
      meta.append(ui.el("dt", "", "Base Git"), ui.el("dd", "", taskWorktree.baseCommit.slice(0, 12)));
      if (taskWorktree.candidateCommit) meta.append(ui.el("dt", "", ui.t("Candidato Git")), ui.el("dd", "", taskWorktree.candidateCommit.slice(0, 12)));
    }
    if (task.plannerModel) meta.append(ui.el("dt", "", ui.t("Assegnato dal planner")), ui.el("dd", "", task.plannerModel.label));
    const routePanel = ui.el("div", "inspector-routing");
    routePanel.append(meta);
    if (task.routing) {
      const decision = task.routing;
      const selection = decision.accountDecision ? ui.t`Modello selezionato · Account ${options.account(decision.accountDecision.accountId)?.label ?? decision.accountDecision.accountId}` : decision.switched ? ui.t("Alternativa selezionata") : ui.t("Modello selezionato");
      routePanel.append(ui.el("p", "routing-decision", ui.t`${selection} · ${decision.reason} · attesa osservata ${ui.value(decision.waitMs / 1e3, " s")}`));
    }
    if (task.routing?.estimate) {
      const estimate = task.routing.estimate;
      const detail = ui.el("details", "routing-estimate advanced");
      detail.dataset.detailSection = "routing-estimate";
      detail.append(
        ui.el("summary", "", ui.t("Stima usata per la scelta")),
        ui.el(
          "p",
          "fine-print",
          `${ui.t("Costo stimato")}: ${estimate.cost.toLocaleString(ui.document.documentElement.lang, { maximumFractionDigits: 6 })} ${estimate.currency} \xB7 ${ui.formatNumber(estimate.inputTokens)} in / ${ui.formatNumber(estimate.outputTokens)} out \xB7 ${ui.t("Rotte confrontate")}: ${estimate.candidatesCompared}`
        ),
        ui.el("p", "fine-print", ui.t`Osservazione ${ui.dateTime(estimate.observedAt)}`)
      );
      if (estimate.serviceMs !== void 0) detail.append(ui.el("p", "fine-print", ui.t`Caricamento e generazione stimati: ${ui.value(estimate.serviceMs / 1e3, " s")}. Coda e strumenti esclusi.`));
      routePanel.append(detail);
    }
    const provenance = ui.el("details", "task-provenance");
    provenance.dataset.detailSection = "provenance";
    provenance.open = options.tab === "routing";
    provenance.append(ui.el("summary", "", (ui.document.documentElement.lang === "en" ? "Execution \xB7 " : "Esecuzione \xB7 ") + (coordinatorPlan ? "Coordinator" : route?.label ?? task.routeId)), routePanel);
    target.append(provenance);
    if (!historical && !deterministic && (task.status === "queued" || taskPaused(task))) target.append(ui.button(ui.t("Cambia modello"), () => options.modelDialog(task), { className: "text-button", disabled: !options.operator }));
    const individualControl = !historical && options.operator && (!!task.roleId || ["researcher", "coder"].includes(task.role)) && run.mode === "mission" && activeRunStatuses.has(run.status) && (taskPaused(task) || ["queued", "running"].includes(task.status));
    if (individualControl) {
      const controls = ui.el("div", "run-controls agent-controls");
      controls.append(ui.button(taskPaused(task) ? ui.t("Riprendi agente") : ui.t("Pausa agente"), () => options.taskAction(task, taskPaused(task) ? "resume" : "pause"), { className: `button small ${taskPaused(task) ? "primary" : "subtle"}`, icon: taskPaused(task) ? "play" : "pause" }), ui.button(ui.t("Istruzione"), () => options.taskSteerDialog(task), { className: "button small subtle", icon: "edit" }), ui.button(ui.t("Annulla"), () => options.taskAction(task, "cancel"), { className: "button small danger", icon: "stop", title: ui.t("Annulla questa attivit\xE0 e ferma le attivit\xE0 dipendenti") }));
      target.append(controls);
    }
    const en = ui.document.documentElement.lang === "en";
    const instruction = ui.el("details", "task-instruction");
    instruction.dataset.detailSection = "instruction";
    instruction.append(ui.el("summary", "", en ? "Assignment and scope" : "Incarico e ambito"), ui.el("p", "", task.instruction));
    if (task.roleDefinition) instruction.append(ui.el("p", "fine-print", `${task.roleDefinition.name} \xB7 ${task.roleDefinition.authority} \xB7 ${en ? "profile version" : "profilo versione"} ${task.roleVersion ?? "\u2014"}`));
    if (task.parentTaskId) instruction.append(ui.el("p", "fine-print", (en ? "Delegated by: " : "Delegato da: ") + (run.tasks.find((item) => item.id === task.parentTaskId)?.label ?? task.parentTaskId)));
    target.append(instruction);
    const tabs = ui.el("div", "detail-tabs");
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", en ? "Task details" : "Dettagli attivit\xE0");
    for (const [id, title] of [["output", ui.t("Risultato")], ["events", ui.t("Attivit\xE0")], ["discussion", en ? "Discussion" : "Discussione"], ["context", ui.t("Contesto")], ["changes", "Diff"], ["evidence", en ? "Evidence" : "Prove"], ["routing", "Routing"]]) {
      const button = ui.button(title, () => options.selectTab(id), { className: options.tab === id ? "active" : "" });
      button.dataset.taskTab = id;
      button.setAttribute("aria-pressed", String(options.tab === id));
      tabs.append(button);
    }
    target.append(tabs);
    if (options.tab === "output") {
      const progress = historical ? void 0 : options.progress;
      const content2 = ui.el("div", "message-body");
      content2.style.paddingLeft = "0";
      content2.append(renderMarkdown(ui.document, task.output ?? task.error ?? progress?.text ?? (historical ? ui.t("Consultazione storica. Apri le evidenze registrate.") : ui.t("Il risultato sar\xE0 disponibile al termine dell\u2019attivit\xE0."))));
      target.append(content2);
      if (!task.output && progress?.incomplete) target.append(ui.el("p", "fine-print", ui.t("Flusso ripreso dopo una disconnessione. Il risultato completo sar\xE0 disponibile al termine.")));
    } else if (options.tab === "events") {
      const events = options.events.filter((item) => item.taskId === task.id && (!historical || item.id > 0 && item.id <= (options.journeyEventId ?? 0))).slice(-40);
      for (const event of events) {
        const row = ui.el("div", "event-line");
        row.append(ui.el("time", "", ui.time(event.createdAt)), ui.el("strong", "", event.text ?? event.type));
        target.append(row);
      }
      if (!events.length) target.append(ui.el("p", "fine-print", ui.t("Nessun evento ricevuto per questo agente. Il flusso conserva solo gli eventi autorizzati.")));
    } else if (options.tab === "context") {
      if (task.context) target.append(options.contextElement(task.context));
      else target.append(ui.el("p", "fine-print", ui.t("Il contesto viene compilato quando l\u2019agente parte.")));
    } else if (options.tab === "routing") {
      if (!task.routing) target.append(ui.el("p", "fine-print", en ? "The coordinator records the effective route when dispatching this task." : "Il coordinator registra la rotta effettiva quando invia questa attivit\xE0."));
    } else if (options.tab === "discussion") {
      if (!historical && options.discussion) options.discussion(target, run, task);
      else target.append(ui.el("p", "fine-print", en ? "Messages are available in the current mission. This is a historical snapshot." : "I messaggi sono consultabili nella missione corrente. Questa \xE8 una vista storica."));
    } else if (options.tab === "changes") {
      const worktree = task.worktree ?? run.worktree;
      target.append(ui.el("p", "fine-print", task.worktree ? en ? "Changes in this task\u2019s isolated checkout." : "Modifiche nel checkout isolato di questa attivit\xE0." : en ? "Changes in the mission candidate; they are not attributed to this task alone." : "Modifiche del candidato della missione, non attribuite soltanto a questa attivit\xE0."));
      if (worktree?.changedFiles?.length) {
        const files = ui.el("ul", "inspector-file-list");
        for (const file of worktree.changedFiles) files.append(ui.el("li", "", file));
        target.append(files);
      }
      if (worktree?.reviewArtifactId && options.openArtifact) target.append(ui.button(en ? "Open recorded diff" : "Apri diff registrato", () => options.openArtifact(worktree.reviewArtifactId, true), { className: "button small subtle", icon: "code" }));
      else target.append(ui.el("p", "fine-print", en ? "No recorded diff is available yet." : "Non \xE8 ancora disponibile un diff registrato."));
      for (const receipt of run.integration?.filter((item) => item.taskId === task.id) ?? []) target.append(ui.el("p", "fine-print", `${receipt.state} \xB7 ${receipt.detail}`));
    }
    const evidence = options.data?.evidence.filter((item) => task.evidenceIds.includes(item.id)) ?? [];
    if (task.attempts?.length) {
      const history = ui.el("details", "advanced");
      history.dataset.detailSection = "attempts";
      history.append(ui.el("summary", "", ui.t("Tentativi")));
      for (const attempt of task.attempts) {
        const row = ui.el("div", "event-line");
        row.append(ui.el("time", "", ui.dateTime(attempt.startedAt)), ui.el("strong", "", ui.t`Tentativo ${attempt.number} · ${ui.labels[attempt.status] ?? attempt.status} · ${options.route(attempt.routeId ?? attempt.requestedRouteId)?.label ?? ui.t("Modello non disponibile")}`));
        history.append(row);
        if (attempt.error) history.append(ui.el("p", "fine-print", attempt.error));
      }
      target.append(history);
    }
    if (options.tab === "evidence" && !evidence.length) target.append(ui.el("p", "fine-print", en ? "No evidence recorded for this task yet. A model response is not an executable check." : "Nessuna prova registrata per questa attivit\xE0. La risposta del modello non \xE8 una verifica eseguibile."));
    if (options.tab === "evidence" && evidence.length) {
      target.append(ui.el("div", "eyebrow", ui.t("EVIDENZE")));
      for (const item of evidence) target.append(ui.button(`${item.ok ? "\u2713" : "!"} ${item.title}`, () => options.textDialog(item.title, item.output), { className: "text-button" }));
    }
    for (const details of target.querySelectorAll("details[data-detail-section]")) if (expanded.includes(details.dataset.detailSection)) details.open = true;
    if (focusTab) [...tabs.querySelectorAll("[data-task-tab]")].find((button) => button.dataset.taskTab === focusTab)?.focus({ preventScroll: true });
  }
  function renderTaskGraph(run, ui, options) {
    const journey = options.journey === true;
    if (run.tasks.length > 24) {
      const overview = ui.el("div", "task-role-overview");
      overview.setAttribute("aria-label", ui.document.documentElement.lang === "en" ? "Tasks grouped by role" : "Attivit\xE0 raggruppate per ruolo");
      const groups2 = /* @__PURE__ */ new Map();
      for (const task of run.tasks) {
        const key = task.roleId ?? task.role;
        groups2.set(key, [...groups2.get(key) ?? [], task]);
      }
      for (const tasks2 of groups2.values()) {
        const active = tasks2.filter((task) => taskState(task) === "running").length;
        const done = tasks2.filter((task) => task.status === "succeeded").length;
        const destination = tasks2.find((task) => taskState(task) === "running") ?? tasks2.find((task) => ["failed", "paused", "blocked"].includes(taskState(task))) ?? tasks2[0];
        const button = ui.button("", () => options.selectTask(destination.id), { className: "task-role-summary" });
        button.append(ui.el("strong", "", taskRoleLabel(tasks2[0], ui.roleLabels)), ui.el("small", "", ui.document.documentElement.lang === "en" ? `${tasks2.length} tasks \xB7 ${active} active \xB7 ${done} done` : `${tasks2.length} attivit\xE0 \xB7 ${active} attive \xB7 ${done} concluse`));
        overview.append(button);
      }
      return overview;
    }
    const wrapper = ui.el("div", `task-graph${journey ? " journey-graph" : ""}`);
    const svgNode = (name, attributes = {}) => {
      const node = ui.document.createElementNS("http://www.w3.org/2000/svg", name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
      return node;
    };
    const svg = svgNode("svg", { role: "group", "aria-label": ui.t("Mappa delle dipendenze della squadra") });
    const markerId = `task-arrow-${journey ? "journey" : "team"}-${run.id.replace(/[^a-z0-9_-]/gi, "")}`;
    const defs = svgNode("defs");
    const marker = svgNode("marker", { id: markerId, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 5, markerHeight: 5, orient: "auto" });
    marker.append(svgNode("path", { d: "M0 0L8 4L0 8z", fill: "#658099" }));
    defs.append(marker);
    svg.append(defs);
    const tasks = new Map(run.tasks.map((task) => [task.id, task]));
    const depths = /* @__PURE__ */ new Map();
    const visiting = /* @__PURE__ */ new Set();
    const depth = (id) => {
      const cached = depths.get(id);
      if (cached !== void 0) return cached;
      const task = tasks.get(id);
      if (!task || visiting.has(id)) return 0;
      visiting.add(id);
      const parents = task.dependencies.filter((parent) => tasks.has(parent));
      const level = parents.length ? Math.max(...parents.map(depth)) + 1 : 0;
      visiting.delete(id);
      depths.set(id, level);
      return level;
    };
    const trail = /* @__PURE__ */ new Set();
    const trace = (id) => {
      if (trail.has(id)) return;
      const task = tasks.get(id);
      if (!task) return;
      trail.add(id);
      task.dependencies.forEach(trace);
    };
    if (journey && options.selectedTaskId) trace(options.selectedTaskId);
    for (const task of run.tasks) depth(task.id);
    const wide = journey && options.width >= 900;
    const width = wide ? 620 : 280;
    const nodeWidth = wide ? 154 : 84;
    const nodeHeight = wide ? 41 : 30;
    const gap = wide ? 20 : 8;
    const rowHeight = wide ? 58 : 47;
    const positions = /* @__PURE__ */ new Map();
    const levels = Array.from(new Set(depths.values())).sort((a, b) => a - b);
    let y = 8;
    for (const level of levels) {
      const items = run.tasks.filter((task) => depths.get(task.id) === level);
      for (const [index, item] of items.entries()) {
        const row = Math.floor(index / 3);
        const rowCount = Math.min(3, items.length - row * 3);
        const x = (width - rowCount * nodeWidth - (rowCount - 1) * gap) / 2 + index % 3 * (nodeWidth + gap);
        positions.set(item.id, { x, y: y + row * rowHeight });
      }
      y += Math.ceil(items.length / 3) * rowHeight + 9;
    }
    svg.setAttribute("viewBox", `0 0 ${width} ${y}`);
    const midpoint = nodeWidth / 2;
    for (const task of run.tasks) for (const dependency of task.dependencies) {
      const from = positions.get(dependency), to = positions.get(task.id);
      if (!from || !to) continue;
      const follows = trail.has(task.id) && trail.has(dependency);
      const working2 = task.status === "running" && !taskPaused(task) && tasks.get(dependency)?.status === "succeeded";
      const start = from.x + midpoint, end = to.x + midpoint;
      const y1 = from.y + nodeHeight, y2 = to.y;
      svg.append(svgNode("path", {
        d: `M${start},${y1} C${start},${y1 + 14} ${end},${y2 - 14} ${end},${y2}`,
        class: `graph-edge${follows ? " traced" : trail.size ? " quiet" : ""}${working2 ? " working" : ""}`,
        "marker-end": `url(#${markerId})`
      }));
    }
    for (const [index, task] of run.tasks.entries()) {
      const status = taskPaused(task) ? "paused" : task.status;
      const role = ui.roleLabels[task.role] ?? task.role;
      const state = ui.labels[status] ?? status;
      const position = positions.get(task.id);
      const group = svgNode("g", {
        class: `graph-task ${statusTone(status)}${task.id === options.selectedTaskId ? " selected" : ""}${trail.size && !trail.has(task.id) ? " quiet" : ""}`,
        transform: `translate(${position.x},${position.y})`,
        role: "button",
        tabindex: 0,
        "aria-label": `${role}. ${task.label}. ${state}`,
        "aria-pressed": String(task.id === options.selectedTaskId),
        "data-graph-task": task.id
      });
      if (journey) group.id = `journey-graph-${task.id}`;
      const title = svgNode("title");
      title.textContent = `${task.label} \xB7 ${state}`;
      const rect = svgNode("rect", { width: nodeWidth, height: nodeHeight, rx: 2 });
      const heading = svgNode("text", { x: midpoint, y: wide ? 16 : 13 });
      heading.textContent = wide ? task.label.length > 23 ? `${task.label.slice(0, 22)}\u2026` : task.label : `${index + 1} ${role}`;
      const detail = svgNode("text", { x: midpoint, y: wide ? 30 : 24, class: "graph-status" });
      detail.textContent = state;
      group.append(title, rect, heading, detail);
      const select = () => options.selectTask(task.id);
      group.addEventListener("click", select);
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      });
      svg.append(group);
    }
    wrapper.append(svg);
    return wrapper;
  }

  // web/agents/task-mailbox.ts
  function createTaskMailbox(options) {
    const { ui, api, run, task } = options, en = ui.document.documentElement.lang === "en";
    const root = ui.el("section", "task-mailbox");
    const description = ui.el("p", "fine-print", en ? "Recorded messages and delivery acknowledgements. Instructions remain subject to the current task scope." : "Messaggi registrati e conferme di lettura. Le istruzioni restano entro l\u2019ambito autorizzato dell\u2019attivit\xE0.");
    const list = ui.el("div", "task-message-list");
    list.setAttribute("aria-label", en ? "Task discussion" : "Discussione attivit\xE0");
    const status = ui.el("p", "fine-print");
    status.setAttribute("role", "status");
    const textarea = ui.el("textarea");
    textarea.rows = 3;
    textarea.maxLength = 6e3;
    textarea.setAttribute("aria-label", en ? "Message to this task" : "Messaggio a questa attivit\xE0");
    textarea.placeholder = en ? "Add an instruction or clarification\u2026" : "Aggiungi un\u2019istruzione o un chiarimento\u2026";
    const form = ui.el("form", "task-message-form");
    const send = ui.el("button", "button small primary", en ? "Send message" : "Invia messaggio");
    send.type = "submit";
    const refreshButton = ui.button(en ? "Refresh discussion" : "Aggiorna discussione", () => refresh(true), { className: "text-button" });
    const more = ui.button(en ? "Load earlier messages" : "Carica altri messaggi", () => refresh(true, true), { className: "text-button" });
    more.hidden = true;
    form.append(textarea, send);
    root.append(description, refreshButton, list, more, status, form);
    let messages2 = [], nextCursor, loading = false, lastLoaded = 0, serial = 0, sending = false;
    let pending;
    const endpoint = `/api/runs/${encodeURIComponent(run.id)}/tasks/${encodeURIComponent(task.id)}/messages`;
    function render() {
      const scrollTop = list.scrollTop, nearBottom = list.scrollHeight - list.clientHeight - scrollTop < 30;
      list.replaceChildren();
      for (const message of messages2.toSorted((a, b) => a.sequence - b.sequence)) {
        const row = ui.el("article", "task-message");
        row.dataset.messageId = message.id;
        const sender = message.senderTaskId ? run.tasks.find((task2) => task2.id === message.senderTaskId)?.label ?? message.senderTaskId : message.senderUserId === options.userId ? en ? "You" : "Tu" : `${en ? "User" : "Utente"} ${message.senderUserId}`;
        const meta = ui.el("div", "task-message-meta");
        meta.append(ui.el("strong", "", sender), ui.el("time", "", ui.dateTime(message.createdAt)));
        row.append(meta, renderMarkdown(ui.document, message.text), ui.el("small", "fine-print", message.acknowledgedAt ? en ? "Read by the task" : "Letto dall\u2019attivit\xE0" : en ? "Recorded \xB7 waiting to be read" : "Registrato \xB7 in attesa di lettura"));
        if (message.evidenceIds.length) row.append(ui.el("p", "fine-print", `${en ? "Evidence references" : "Riferimenti alle prove"}: ${message.evidenceIds.join(", ")}`));
        list.append(row);
      }
      if (!messages2.length && !loading) list.append(ui.el("p", "fine-print", en ? "No messages recorded." : "Nessun messaggio registrato."));
      if (nearBottom) list.scrollTop = list.scrollHeight;
      else list.scrollTop = scrollTop;
      more.hidden = !nextCursor;
      more.disabled = loading;
      textarea.disabled = !options.canSend() || sending;
      send.disabled = !options.canSend() || sending;
      form.hidden = !options.canSend();
    }
    async function refresh(force = false, append = false) {
      if (!options.current() || loading || !force && Date.now() - lastLoaded < 2e3) {
        render();
        return;
      }
      loading = true;
      const attempt = ++serial;
      status.textContent = en ? "Loading discussion\u2026" : "Caricamento discussione\u2026";
      try {
        const page = await api.request("GET", endpoint + (append && nextCursor ? "?cursor=" + encodeURIComponent(nextCursor) : ""));
        if (!options.current() || attempt !== serial) return;
        messages2 = [...new Map([...messages2, ...page.items].map((message) => [message.id, message])).values()];
        nextCursor = page.nextCursor;
        lastLoaded = Date.now();
        status.textContent = "";
      } catch (error) {
        if (options.current()) status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        loading = false;
        if (options.current()) render();
      }
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = textarea.value.trim();
      if (!text || sending || !options.current() || !options.canSend()) return;
      pending = pending?.text === text ? pending : { text, id: ui.document.defaultView.crypto.randomUUID() };
      sending = true;
      render();
      void api.request("POST", endpoint, { text, idempotencyKey: pending.id, ...options.revision?.() }).then(async () => {
        if (!options.current()) return;
        if (textarea.value.trim() === text) textarea.value = "";
        pending = void 0;
        status.textContent = en ? "Message recorded." : "Messaggio registrato.";
        await refresh(true);
      }).catch((error) => {
        if (options.current()) status.textContent = error instanceof Error ? error.message : String(error);
      }).finally(() => {
        sending = false;
        if (options.current()) render();
      });
    });
    render();
    return { element: root, refresh };
  }

  // web/agents/team-profile.ts
  var readTools = ["list_files", "read_file", "search_files", "query_typescript"];
  var writeTools = [...readTools, "write_file", "apply_patch", "run_command", "create_directory"];
  function teamProfilePanel(options) {
    const { ui, api, project } = options, en = ui.document.documentElement.lang === "en";
    const t = (it, english) => en ? english : it;
    const root = ui.el("section", "team-profile-panel");
    const status = ui.el("p", "fine-print", t("Caricamento squadra\u2026", "Loading team\u2026"));
    status.setAttribute("role", "status");
    root.append(status);
    const endpoint = `/api/projects/${encodeURIComponent(project.id)}/team-profile`;
    let profile;
    async function load() {
      try {
        const value = await api.request("GET", endpoint);
        if (!options.current()) return;
        profile = value;
        render();
      } catch (error) {
        if (options.current()) {
          status.textContent = error instanceof Error ? error.message : String(error);
          root.replaceChildren(status, ui.button(t("Riprova", "Retry"), load));
        }
      }
    }
    function render() {
      if (!profile) return;
      root.replaceChildren();
      const header = ui.el("div", "section-heading");
      header.append(ui.el("h3", "", t("Squadra del progetto", "Project team")), ui.el("span", "fine-print", profile.source === "legacy" ? t("Configurazione esistente", "Existing configuration") : `v${profile.version}`));
      if (options.canManage) header.append(ui.button(t("Modifica ruoli e limiti", "Edit roles and limits"), edit, { className: "button small subtle", icon: "settings" }));
      root.append(header, ui.el("p", "fine-print", t("I ruoli definiscono incarichi e modelli ammessi. Le istanze nascono dal piano e condividono il budget della missione.", "Roles define assignments and permitted models. Instances are created by the plan and share the mission budget.")));
      const grid = ui.el("div", "agent-roster");
      for (const role of profile.roles) {
        const card = ui.el("article", "agent-role");
        card.dataset.roleDefinition = role.id;
        card.append(ui.el("h3", "", role.name), ui.el("span", "pill", role.authority === "write" ? t("Lettura e modifiche", "Read and write") : role.authority === "review" ? t("Revisione", "Review") : t("Sola lettura", "Read only")));
        if (role.instructions) card.append(ui.el("p", "", role.instructions));
        const models = role.modelRouteIds.map((id) => options.models.find((model) => model.id === id)?.label ?? t("Modello non accessibile", "Unavailable model"));
        card.append(ui.el("p", "fine-print", models.join(" \xB7 ") || t("Modello del progetto", "Project model")));
        card.append(ui.el("small", "", `${role.maxToolRounds} ${t("giri strumenti", "tool rounds")} \xB7 ${role.mayDelegate ? t("delega consentita", "delegation enabled") : t("delega disattivata", "delegation disabled")}`));
        grid.append(card);
      }
      root.append(grid, ui.el("p", "team-limit-summary", `${profile.limits.maxTasks} ${t("task logici massimi", "maximum logical tasks")} \xB7 ${profile.limits.maxParallel} ${t("attivi al massimo", "maximum active")} \xB7 ${profile.limits.maxModelCalls} ${t("chiamate modello", "model calls")}`));
    }
    function edit() {
      if (!profile || !options.canManage) return;
      const captured = profile;
      const { dialog, body } = options.modal(t("Squadra del progetto", "Project team"), t("Ruoli, modelli e budget condivisi tra Web e VS Code.", "Roles, models and budgets shared between Web and VS Code."), "team-profile-dialog");
      dialog.dataset.teamProject = project.id;
      const form = ui.el("form"), roles = ui.el("div", "role-editor-list");
      const readers = [];
      const field = (label, control) => {
        const node = ui.el("label", "form-field");
        node.append(ui.el("span", "field-label", label), control);
        return node;
      };
      function addRole(initial) {
        const node = ui.el("details", "role-editor");
        node.open = !initial;
        const heading = ui.el("summary", "", initial?.name ?? t("Nuovo ruolo", "New role"));
        const name = ui.el("input");
        name.required = true;
        name.maxLength = 120;
        name.value = initial?.name ?? "";
        name.addEventListener("input", () => heading.textContent = name.value || t("Nuovo ruolo", "New role"));
        const id = initial?.id ?? `role_${ui.document.defaultView.crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
        const instructions = ui.el("textarea");
        instructions.rows = 3;
        instructions.maxLength = 8e3;
        instructions.value = initial?.instructions ?? "";
        const authority = ui.el("select");
        for (const [value, label] of [["read", t("Leggere e ricercare", "Read and research")], ["write", t("Modificare il codice", "Write code")], ["review", t("Revisionare", "Review")]]) {
          const option = ui.el("option", "", label);
          option.value = value;
          authority.append(option);
        }
        authority.value = initial?.authority ?? "read";
        const models = ui.el("div", "role-model-options");
        const selected = new Set(initial?.modelRouteIds ?? []);
        const renderModels = () => {
          models.replaceChildren();
          const available = options.models.filter((model) => options.canUse(model, authority.value));
          for (const model of available) {
            const checkbox = ui.el("input");
            checkbox.type = "checkbox";
            checkbox.checked = selected.has(model.id);
            const label = ui.el("label", "fallback-choice");
            label.append(checkbox, ui.el("span", "", model.label));
            models.append(label);
            checkbox.addEventListener("change", () => {
              if (checkbox.checked) selected.add(model.id);
              else selected.delete(model.id);
            });
          }
          for (const id2 of selected) {
            if (available.some((model2) => model2.id === id2)) continue;
            const model = options.models.find((model2) => model2.id === id2);
            const reason = model ? options.unavailableReason?.(model, authority.value) ?? t("Non compatibile con questa classe o connessione.", "Not compatible with this execution class or connection.") : t("Il modello salvato non \xE8 pi\xF9 accessibile nel catalogo.", "The saved model is no longer accessible in the catalog.");
            const checkbox = ui.el("input");
            checkbox.type = "checkbox";
            checkbox.checked = true;
            const label = ui.el("label", "fallback-choice");
            label.dataset.unavailableModel = id2;
            const copy = ui.el("span"), detail = ui.el("small", "fine-print", reason + " " + t("Deseleziona per rimuovere questa scelta prima di salvare.", "Uncheck to remove this choice before saving."));
            copy.append(ui.el("strong", "", model?.label ?? t("Modello non accessibile", "Unavailable model")), ui.el("br"), detail);
            label.append(checkbox, copy);
            models.append(label);
            checkbox.addEventListener("change", () => {
              if (!checkbox.checked) {
                selected.delete(id2);
                checkbox.disabled = true;
                detail.textContent = t("Scelta rimossa nella bozza. Salva la squadra per confermare.", "Choice removed from the draft. Save the team to confirm.");
              }
            });
          }
          if (!models.childElementCount) models.append(ui.el("p", "fine-print", t("Nessun modello compatibile disponibile. Collega e verifica prima un provider.", "No compatible model available. Connect and verify a provider first.")));
        };
        const tools = ui.el("div", "role-tool-options");
        let selectedTools = new Set(initial?.tools ?? readTools);
        let previousAuthority = authority.value;
        const toolsByAuthority = /* @__PURE__ */ new Map([[previousAuthority, new Set(selectedTools)]]);
        const renderTools = () => {
          const allowed = authority.value === "write" ? writeTools : readTools;
          selectedTools = new Set([...selectedTools].filter((tool) => allowed.includes(tool)));
          tools.replaceChildren();
          for (const tool of allowed) {
            const checkbox = ui.el("input");
            checkbox.type = "checkbox";
            checkbox.checked = selectedTools.has(tool);
            const label = ui.el("label", "fallback-choice");
            label.append(checkbox, ui.el("span", "", tool));
            tools.append(label);
            checkbox.addEventListener("change", () => {
              if (checkbox.checked) selectedTools.add(tool);
              else selectedTools.delete(tool);
            });
          }
        };
        authority.addEventListener("change", () => {
          toolsByAuthority.set(previousAuthority, new Set(selectedTools));
          previousAuthority = authority.value;
          selectedTools = new Set(toolsByAuthority.get(previousAuthority) ?? (previousAuthority === "write" ? writeTools : readTools));
          for (const id2 of selected) if (!options.models.some((m) => m.id === id2 && options.canUse(m, previousAuthority))) selected.delete(id2);
          renderTools();
          renderModels();
        });
        const rounds = ui.el("input");
        rounds.type = "number";
        rounds.min = "1";
        rounds.max = "30";
        rounds.required = true;
        rounds.value = String(initial?.maxToolRounds ?? 10);
        const delegation = ui.el("input");
        delegation.type = "checkbox";
        delegation.checked = initial?.mayDelegate ?? false;
        const advanced = ui.el("details", "advanced");
        advanced.append(ui.el("summary", "", t("Strumenti e delega", "Tools and delegation")), tools, field(t("Giri strumenti massimi", "Maximum tool rounds"), rounds), field(t("Pu\xF2 proporre sottotask entro il budget", "May propose subtasks within the budget"), delegation));
        node.append(heading, field(t("Nome del ruolo", "Role name"), name), field(t("Incarico e istruzioni", "Assignment and instructions"), instructions), field(t("Classe operativa", "Execution class"), authority), ui.el("p", "field-label", t("Modelli ammessi", "Allowed models")), models, ui.el("p", "fine-print", t("Senza selezione si eredita il modello compatibile del progetto. Gli account vengono assegnati dal coordinator.", "With no selection, the compatible project model is inherited. Accounts are assigned by the coordinator.")), advanced);
        node.append(ui.button(t("Rimuovi ruolo", "Remove role"), () => node.remove(), { className: "text-button" }));
        roles.append(node);
        renderTools();
        renderModels();
        readers.push({ node, value: () => ({ id, name: name.value.trim(), instructions: instructions.value, authority: authority.value, modelRouteIds: [...selected], tools: [...selectedTools], maxToolRounds: rounds.valueAsNumber, mayDelegate: delegation.checked }) });
      }
      captured.roles.forEach(addRole);
      form.append(roles, ui.button(t("Aggiungi ruolo", "Add role"), () => addRole(), { className: "button small subtle", icon: "plus" }));
      const limits = ui.el("details", "advanced team-limits");
      limits.append(ui.el("summary", "", t("Dimensione della squadra e budget", "Team size and budget")));
      const values = /* @__PURE__ */ new Map();
      for (const [key, label, min, max, divisor] of [
        ["maxTasks", t("Task logici per missione", "Logical tasks per mission"), 1, 128, 1],
        ["maxParallel", t("Task attivi al massimo", "Maximum active tasks"), 1, 16, 1],
        ["maxWriterParallel", t("Writer isolati al massimo", "Maximum isolated writers"), 1, 16, 1],
        ["maxModelCalls", t("Chiamate modello", "Model calls"), 4, 4096, 1],
        ["maxOutputTokens", t("Token output totali", "Total output tokens"), 1024, 8e6, 1],
        ["maxDurationMs", t("Durata massima, minuti", "Maximum duration, minutes"), 1, 480, 6e4],
        ["maxDelegationDepth", t("Profondit\xE0 della delega", "Delegation depth"), 0, 8, 1],
        ["planRepairAttempts", t("Riparazioni del piano", "Plan repair attempts"), 0, 3, 1]
      ]) {
        const input = ui.el("input");
        input.type = "number";
        input.min = String(min);
        input.max = String(max);
        input.required = true;
        input.value = String(captured.limits[key] / divisor);
        input.dataset.divisor = String(divisor);
        input.dataset.teamLimit = key;
        values.set(key, input);
        limits.append(field(label, input));
      }
      limits.append(ui.el("p", "fine-print", t("128 indica attivit\xE0 logiche, non 128 inferenze contemporanee. I writer paralleli richiedono checkout isolati e integrazione verificata. Il budget deve coprire almeno task + 2 chiamate e 128 token per task.", "128 means logical tasks, not 128 concurrent inferences. Parallel writers require isolated checkouts and verified integration. Budget must cover at least tasks + 2 calls and 128 tokens per task.")));
      const error = ui.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      const save = ui.el("button", "button primary", t("Salva squadra", "Save team"));
      save.type = "submit";
      form.append(limits, error, save);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        save.disabled = true;
        error.hidden = true;
        const limits2 = { ...captured.limits };
        for (const [key, input] of values) limits2[key] = input.valueAsNumber * Number(input.dataset.divisor);
        void api.request("PUT", endpoint, { expectedVersion: captured.version, roles: readers.filter((reader) => roles.contains(reader.node)).map((reader) => reader.value()), limits: limits2 }).then(async (value) => {
          if (!options.current() || !dialog.isConnected) return;
          profile = value;
          render();
          dialog.close();
          await options.saved();
        }).catch((reason) => {
          if (dialog.isConnected && options.current()) {
            error.textContent = reason instanceof Error ? reason.message : String(reason);
            error.hidden = false;
          }
        }).finally(() => {
          save.disabled = false;
        });
      });
    }
    void load();
    return root;
  }

  // web/agents/run-access.ts
  function renderRunAccess(options) {
    const { body, ui, api, run } = options, en = ui.document.documentElement.lang === "en";
    const endpoint = `/api/runs/${encodeURIComponent(run.id)}/grants`;
    const copy = en ? { view: "View dossier", steer: "Guide and pause", approve: "Approve operations", release: "Release" } : { view: "Leggere il dossier", steer: "Guidare e mettere in pausa", approve: "Approvare operazioni", release: "Rilasciare" };
    async function load() {
      body.replaceChildren(ui.el("p", "fine-print", en ? "Loading permissions\u2026" : "Caricamento permessi\u2026"));
      try {
        const access = await api.request("GET", endpoint);
        if (!options.current()) return;
        options.changed(access);
        body.replaceChildren();
        body.append(ui.el("p", "fine-print", en ? "Access applies to this mission, its tasks and authorized evidence. Private conversations, sources and provider accounts keep their own permissions." : "L\u2019accesso riguarda questa missione, le attivit\xE0 e le prove autorizzate. Conversazioni private, fonti e account dei provider mantengono i propri permessi."));
        body.append(ui.el("p", "fine-print", (en ? "Your permissions: " : "I tuoi permessi: ") + access.capabilities.map((cap) => copy[cap]).join(" \xB7 ")));
        if (!access.canManage) {
          body.append(ui.el("p", "fine-print", en ? "Only the mission owner can change these permissions." : "Solo il titolare della missione pu\xF2 modificare questi permessi."));
          return;
        }
        const form = ui.el("form", "run-grants-form");
        const inputs = /* @__PURE__ */ new Map();
        for (const candidate of access.candidates) {
          const section = ui.el("fieldset", "run-grant-person");
          section.append(ui.el("legend", "", candidate.name + " \xB7 " + candidate.role));
          const checks = /* @__PURE__ */ new Map();
          for (const cap of ["view", "steer", "approve", "release"]) {
            const label = ui.el("label", "check-row"), input = ui.el("input");
            input.type = "checkbox";
            input.checked = access.grants.some((grant) => grant.userId === candidate.id && grant.capabilities.includes(cap));
            input.disabled = cap !== "view" && (candidate.role === "viewer" || (cap !== "steer" || run.mode === "mission") && !["admin", "operator"].includes(candidate.role));
            checks.set(cap, input);
            label.append(input, ui.el("span", "", copy[cap]));
            section.append(label);
            input.addEventListener("change", () => {
              if (cap !== "view" && input.checked) checks.get("view").checked = true;
              if (cap === "view" && !input.checked) {
                for (const [other, item] of checks) if (other !== "view") item.checked = false;
              }
            });
          }
          inputs.set(candidate.id, checks);
          form.append(section);
        }
        if (!access.candidates.length) form.append(ui.el("p", "fine-print", en ? "Add collaborators to the project to share a mission with them." : "Aggiungi collaboratori al progetto per condividere una missione."));
        const status = ui.el("p", "form-error");
        status.setAttribute("role", "status");
        status.hidden = true;
        const save = ui.el("button", "button primary", en ? "Save permissions" : "Salva permessi");
        save.type = "submit";
        save.disabled = !access.candidates.length;
        form.append(status, save, ui.button(en ? "Reload permissions" : "Ricarica permessi", load, { className: "button subtle" }));
        body.append(form);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          if (!options.current()) return;
          save.disabled = true;
          status.textContent = "";
          status.hidden = true;
          const grants = [...inputs].map(([userId, values]) => ({ userId, capabilities: [...values].filter(([, input]) => input.checked && !input.disabled).map(([cap]) => cap) })).filter((grant) => grant.capabilities.length);
          void api.request("PUT", endpoint, { expectedRevision: access.revision, grants }).then((value) => {
            if (!options.current()) return;
            options.changed(value);
            return load();
          }).catch((error) => {
            if (options.current()) {
              status.textContent = error instanceof Error ? error.message : String(error);
              status.hidden = false;
            }
          }).finally(() => {
            if (options.current()) save.disabled = false;
          });
        });
      } catch (error) {
        if (!options.current()) return;
        body.replaceChildren(ui.el("p", "form-error", error instanceof Error ? error.message : String(error)), ui.button(en ? "Retry" : "Riprova", load, { className: "button" }));
      }
    }
    void load();
  }

  // web/app.ts
  var views = ["control", "agents", "journey", "knowledge", "releases", "models", "connections", "workspace", "infrastructure", "servers", "manual"];
  var labels = { queued: "In coda", planning: "Pianificazione", executing: "In esecuzione", reviewing: "Revisione", verifying: "Verifica", awaiting_release: "Pronto al rilascio", deploying: "Rilascio in corso", succeeded: "Completato", failed: "Errore", paused: "In pausa", cancelled: "Annullato", interrupted: "Interrotto", blocked: "Bloccato", running: "Al lavoro", online: "Online", offline: "Offline", stale: "Dato non recente", unknown: "Non rilevato", ready: "Disponibile", cooldown: "In attesa quota", approved: "Approvata", candidate: "Da confermare", retired: "Archiviata", pending: "Da approvare", denied: "Negata", expired: "Scaduta" };
  var roleLabels = { primary: "Orchestratore", coder: "Sviluppatore", researcher: "Ricercatore", reviewer: "Revisore", tester: "Verificatore", release: "Release", admin: "Amministratore", operator: "Operatore", member: "Membro", viewer: "Osservatore" };
  var paths = { grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z", activity: "M2 12h4l3-8 5 16 3-8h5", layers: "m12 3 10 6-10 6L2 9zM2 15l10 6 10-6M2 12l10 6 10-6", plug: "M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v5", rocket: "M14 4c3-2 6-2 6-2s0 3-2 6l-6 6-5-5zM8 8l-4 1-2 4 5-1M14 14l-1 5-4 2 1-6M5 16l-2 5 5-2M14 6h.01", plus: "M12 5v14M5 12h14", sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5", moon: "M20.8 13a8.5 8.5 0 0 1-9.9-9.9A9 9 0 1 0 20.8 13z", close: "m6 6 12 12M6 18 18 6", menu: "M4 6h16M4 12h16M4 18h16", down: "m6 9 6 6 6-6", up: "m6 15 6-6 6 6M12 9v12", arrow: "M5 12h14m-6-6 6 6-6 6", refresh: "M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 2M18 18A8 8 0 0 1 5 16", server: "M4 3h16v7H4zM4 14h16v7H4zM7 6h.01M7 17h.01M11 6h6M11 17h6", chip: "M6 6h12v12H6zM9 9h6v6H9zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4", cloud: "M6 18a4 4 0 0 1-1-8 7 7 0 0 1 13-2 5 5 0 0 1 0 10z", people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8", code: "m8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18", check: "m5 12 4 4L19 6", checkSquare: "M9 11l3 3L22 4M21 12v8H3V2h12", file: "M14 2H5v20h14V7zM14 2v6h5M8 12h8M8 16h6", upload: "M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5", download: "M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5", search: "M21 21l-6-6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0", settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2", logout: "M9 3H3v18h6M9 12h13m-4-4 4 4-4 4", paperclip: "m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9M6 15l9-9", pause: "M7 4v16M17 4v16", play: "m6 3 15 9-15 9z", stop: "M5 5h14v14H5z", edit: "m15 4 5 5M3 21l6-1L21 8a3 3 0 0 0-5-5L4 15z", trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7", info: "M12 8h.01M12 11v6M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", book: "M3 3h6a3 3 0 0 1 3 3v15a3 3 0 0 0-3-3H3zM21 3h-6a3 3 0 0 0-3 3v15a3 3 0 0 1 3-3h6z", terminal: "m4 5 6 7-6 7M12 19h8", share: "M6 12h12M12 6v12M6 3h.01M18 3h.01", shield: "m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6zM8 12l3 3 5-6", appearance: "M12 3a9 9 0 1 0 0 18V3zm0 0a9 9 0 0 1 0 18" };
  function mountApp(root, api) {
    return new ControlRoom(root, api);
  }
  var ControlRoom = class {
    t;
    labels = {};
    roleLabels = {};
    updateShellLanguage;
    root;
    api;
    document;
    win;
    data;
    projectId = "";
    conversationId = "";
    routeId = "";
    shortcutProvider = "";
    shortcutModel = "";
    runId = "";
    taskId = "";
    view = "control";
    knowledgeTab = "memories";
    taskTab = "output";
    selectedAttachments = [];
    events = [];
    taskProgress = /* @__PURE__ */ new Map();
    telemetryHistory = /* @__PURE__ */ new Map();
    deliveryState;
    deliveriesExpanded = false;
    drafts = /* @__PURE__ */ new Map();
    draftSync;
    draftTimer;
    draftTimerKey;
    draftConflicts = /* @__PURE__ */ new Map();
    remotePosition;
    disposers = [];
    subscription;
    refreshTimer;
    loading;
    loginDialog;
    disposed = false;
    sending = false;
    connected = false;
    searchQuery = "";
    searchResults;
    sourceDialog;
    knowledgeEpoch = 0;
    historicRuns = /* @__PURE__ */ new Map();
    historicEvidence = /* @__PURE__ */ new Map();
    historyCursor;
    historyLoading = false;
    evidencePages = /* @__PURE__ */ new Map();
    autonomy = { maxIterations: 3, maxParallel: 3 };
    nextApproval;
    inlineApprovalKey = "";
    nextWorkspaceIsolation;
    customParallel = false;
    accountLoginDialog;
    loginAccountId;
    loginTimer;
    loginFingerprint;
    loginFallback;
    accountSearch = "";
    expandedAccountDetails = /* @__PURE__ */ new Set();
    roleEdits = /* @__PURE__ */ new Map();
    missionLimit = 6;
    agentRunFilter = "recent";
    taskMailboxes = /* @__PURE__ */ new Map();
    runAccess = /* @__PURE__ */ new Map();
    runAccessLoading = /* @__PURE__ */ new Set();
    teamProfileView;
    catalogQuery = "";
    catalogFamily = "";
    sshPanel;
    workspacePanel;
    manualKey = "";
    manualTopic = "";
    discovering = /* @__PURE__ */ new Set();
    routingOverrides = /* @__PURE__ */ new Map();
    streamFrame;
    packetTimer;
    motionEnabled = true;
    appearance;
    appearanceRevision = 0;
    activityOpenRuns = /* @__PURE__ */ new Set();
    appearanceWrites = 0;
    appearanceQueue = Promise.resolve();
    messageLimit = 80;
    modelPickerRender;
    teamJourney;
    teamRefresh;
    teamThread = "";
    teamRun = "";
    journeyQuery = "";
    journeyEventId;
    journal = /* @__PURE__ */ new Map();
    journalLoading = /* @__PURE__ */ new Set();
    journalErrors = /* @__PURE__ */ new Map();
    host;
    nativeStart = "project";
    nativeStartKey = "";
    editorLookup;
    identityEpoch = 0;
    conversationHistory;
    messageHistory;
    workbench;
    conversationPages = /* @__PURE__ */ new Map();
    conversationPagingAvailable = true;
    threadSearchTimer;
    projectSelections = /* @__PURE__ */ new Map();
    creatingConversation = false;
    renderedConversationId = "";
    renderedHistoryRevision = 0;
    renderedMessages = /* @__PURE__ */ new Map();
    constructor(root, api) {
      this.root = root;
      this.api = api;
      this.document = root.ownerDocument;
      this.win = this.document.defaultView;
      this.t = translator(this.document);
      this.messageHistory = new MessageHistory(api, {
        current: (id) => this.data?.conversations.find((chat) => chat.id === id),
        error: (id, error) => {
          if (!this.disposed && this.conversationId === id) this.showBanner(this.errorMessage(error), true);
        },
        invalid: () => this.english ? "Invalid history cursor" : "Cursore storico non valido"
      });
      root.innerHTML = controlRoomShell(STANDARD_MESSAGE_CHARS, api.native);
      const findConversation = (id) => this.data?.conversations.find((c2) => c2.id === id);
      this.conversationHistory = new ConversationHistory(this.q("#history"), (id) => {
        const c2 = findConversation(id);
        if (c2) this.selectConversation(c2);
      }, (id) => {
        const c2 = findConversation(id);
        if (c2) this.conversationOptions(c2);
      });
      this.installIcons();
      this.bind();
      this.workbench = (api.native ? mountNativeHarness : mountWorkbench)(root, api, {
        navigate: (view) => {
          if (views.includes(view)) this.setView(view);
        },
        configureProject: () => this.projectDialog(this.project, "execution"),
        refresh: () => this.refresh(),
        openEditorProject: () => this.openEditorProject(),
        openExtensions: api.openExtensions,
        importEditorSsh: api.importSshConfig
      });
      this.disposers.push(() => this.workbench.dispose());
      this.updateShellLanguage = bindShellLanguage(root, this.t);
      this.setLanguage(this.api.getLanguage?.() ?? readLanguage(this.win));
      this.syncNavigation();
      this.appearance = createAppearance(this.win, (enabled) => this.applyMotion(enabled), api.native);
      this.disposers.push(() => this.appearance.dispose());
      if (api.onSelection) this.disposers.push(api.onSelection((selection) => {
        void this.uploadText(selection.name, selection.content, true);
      }));
      if (api.onHost) this.disposers.push(api.onHost((host) => {
        this.host = host;
        this.syncEditorWorkspace();
        this.renderHost();
        if (this.api.native && ["workspace", "servers"].includes(this.view)) this.renderPage();
      }));
      if (api.onConfigured) this.disposers.push(api.onConfigured(() => {
        this.clearPrivateView();
        void this.refresh(true);
      }));
      void this.refresh(true);
    }
    errorMessage(error) {
      return error instanceof Error ? error.message : this.t("Operazione non riuscita.");
    }
    value(input, suffix = "", digits = 1) {
      return typeof input === "number" && Number.isFinite(input) ? `${this.formatNumber(input, digits)}${suffix}` : "\u2014";
    }
    formatNumber(input, digits = 0) {
      return input.toLocaleString(this.document.documentElement.lang, { maximumFractionDigits: digits });
    }
    bytes(input) {
      if (input === void 0 || !Number.isFinite(input)) return "\u2014";
      if (input < 1024) return `${input} B`;
      if (input < 1024 ** 2) return `${this.formatNumber(input / 1024, 1)} KB`;
      if (input < 1024 ** 3) return `${this.formatNumber(input / 1024 ** 2, 1)} MB`;
      return `${this.formatNumber(input / 1024 ** 3, 1)} GB`;
    }
    time(date) {
      if (!date) return "\u2014";
      const value = new Date(date);
      return Number.isFinite(value.getTime()) ? value.toLocaleTimeString(this.document.documentElement.lang, { hour: "2-digit", minute: "2-digit" }) : "\u2014";
    }
    dateTime(date) {
      const value = new Date(date);
      return Number.isFinite(value.getTime()) ? value.toLocaleString(this.document.documentElement.lang, { dateStyle: "short", timeStyle: "short" }) : "\u2014";
    }
    eventTitle(type) {
      const titles = { "approval.decided": this.t("Approvazione aggiornata"), "task.attempt_started": this.t("Tentativo avviato"), "task.attempt_finished": this.t("Tentativo concluso"), "operation.started": this.t("Operazione avviata"), "operation.updated": this.t("Operazione aggiornata"), "operation.reconciled": this.t("Effetto riconciliato"), "run.recovered": this.t("Attivit\xE0 recuperata"), "plan.created": this.t("Piano registrato") };
      return titles[type] ?? type;
    }
    reconciliationLabel(outcome) {
      return { applied: this.t("Effetto applicato"), not_applied: this.t("Effetto non applicato"), rolled_back: this.t("Effetto annullato sul target") }[outcome];
    }
    relativeTime(date) {
      if (!date) return this.t("mai");
      const timestamp = new Date(date).getTime();
      if (!Number.isFinite(timestamp)) return "\u2014";
      const seconds = Math.round((timestamp - Date.now()) / 1e3);
      const relative = new Intl.RelativeTimeFormat(this.document.documentElement.lang, { numeric: "auto" });
      if (Math.abs(seconds) < 60) return seconds > 0 ? this.t("tra poco") : this.t("ora");
      if (Math.abs(seconds) < 3600) return relative.format(Math.round(seconds / 60), "minute");
      if (Math.abs(seconds) < 86400) return relative.format(Math.round(seconds / 3600), "hour");
      return relative.format(Math.round(seconds / 86400), "day");
    }
    q(selector) {
      const node = this.root.querySelector(selector);
      if (!node) throw new Error(`UI node missing: ${selector}`);
      return node;
    }
    el(tag, className = "", text) {
      const node = this.document.createElement(tag);
      if (className) node.className = className;
      if (text !== void 0) node.textContent = text;
      return node;
    }
    icon(name) {
      const svg = this.document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("class", "icon");
      svg.setAttribute("aria-hidden", "true");
      const path = this.document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", paths[name] ?? paths.info);
      svg.append(path);
      return svg;
    }
    inferenceBadge(origin, compact = false) {
      const badge = this.el("span", "inference-origin" + (compact ? " inference-origin-compact" : ""));
      badge.dataset.inferenceOrigin = origin;
      const label = origin === "local" ? this.t("Locale") : origin === "cloud" ? "Cloud" : "Endpoint";
      badge.title = origin === "local" ? this.t("Inferenza su risorse locali") : origin === "cloud" ? this.t("Inferenza su un provider cloud") : this.t("Origine dell\u2019inferenza non dichiarata");
      badge.append(
        this.icon(origin === "local" ? "chip" : origin === "cloud" ? "cloud" : "plug"),
        this.el("span", compact ? "sr-only" : "", label)
      );
      return badge;
    }
    button(label, action, options = {}) {
      const button = this.el("button", options.className ?? "button", label);
      button.type = "button";
      if (options.icon) button.prepend(this.icon(options.icon));
      if (options.disabled) button.disabled = true;
      if (options.title) {
        button.title = options.title;
        if (!label) button.setAttribute("aria-label", options.title);
      }
      button.addEventListener("click", () => {
        void this.perform(button, action);
      });
      return button;
    }
    pill(status, text) {
      return this.el("span", `pill ${statusTone(status)}`, text ?? this.labels[status] ?? status);
    }
    field(label, input, note) {
      const field = this.el("div", "form-field");
      input.id ||= `field-${Math.random().toString(36).slice(2)}`;
      const labelNode = this.el("label", "", label);
      labelNode.htmlFor = input.id;
      field.append(labelNode, input);
      if (note) {
        const help = this.el("p", "fine-print", note);
        help.id = input.id + "-help";
        input.setAttribute("aria-describedby", [input.getAttribute("aria-describedby"), help.id].filter(Boolean).join(" "));
        field.append(help);
      }
      return field;
    }
    input(type, value = "", placeholder = "") {
      const input = this.el("input");
      input.type = type;
      input.value = value;
      input.placeholder = placeholder;
      return input;
    }
    select(options, value = "") {
      const select = this.el("select");
      for (const item of options) {
        const option = this.el("option", "", item.label);
        option.value = item.value;
        select.append(option);
      }
      select.value = value;
      return select;
    }
    viewControls() {
      return {
        document: this.document,
        t: this.t,
        el: this.el.bind(this),
        button: this.button.bind(this),
        icon: this.icon.bind(this),
        pill: this.pill.bind(this),
        progress: this.progress.bind(this),
        time: this.time.bind(this),
        dateTime: this.dateTime.bind(this),
        value: this.value.bind(this),
        formatNumber: this.formatNumber.bind(this)
      };
    }
    agentViewControls() {
      return { ...this.viewControls(), labels: this.labels, roleLabels: this.roleLabels };
    }
    installIcons() {
      const ids = { "close-navigation": "close", "new-project": "plus", "new-conversation": "plus", "user-action": this.api.native ? "settings" : "logout", "mobile-menu": "menu", "project-settings": "settings", "show-team": "people", "close-banner": "close", "export-conversation": "download", "context-info": "layers", "attach-file": "paperclip", "mission-settings": "settings", send: "up", stop: "stop", "close-team": "close", "guest-login-btn": "shield", "quick-connect": "plug", "appearance-settings": "appearance" };
      for (const [id, icon] of Object.entries(ids)) this.q(`#${id}`).prepend(this.icon(icon));
      this.q("#team-title").prepend(this.icon("people"));
      const navigation = { control: "grid", journey: "layers", infrastructure: "activity", knowledge: "book", connections: "plug", releases: "rocket", models: "chip", agents: "people", workspace: "code", servers: "chip", manual: "info" };
      for (const [view, icon] of Object.entries(navigation)) this.root.querySelector(`[data-view="${view}"]`)?.prepend(this.icon(icon));
      this.root.querySelector("#wb-project-setup")?.prepend(this.icon("settings"));
      this.root.querySelector("#wb-workspace-setup")?.prepend(this.icon("file"));
      this.q("#model-picker").append(this.icon("down"));
      this.q("#quick-connect").setAttribute("aria-label", this.t("Collega modello"));
      this.q("#project-settings").setAttribute("aria-label", this.t("Impostazioni del progetto"));
      this.q("#show-team").setAttribute("aria-label", this.t("Apri squadra"));
      this.q("#show-team").setAttribute("aria-controls", "agent-drawer");
      this.q(".sidebar").id = "navigation-sidebar";
      this.q("#mobile-menu").setAttribute("aria-controls", "navigation-sidebar");
      for (const control of this.root.querySelectorAll("button[aria-label]:not([title])")) {
        control.title = control.getAttribute("aria-label");
      }
    }
    bind() {
      const followHash = () => {
        if (this.data) this.applyShortcut();
      };
      this.win.addEventListener("hashchange", followHash);
      this.disposers.push(() => this.win.removeEventListener("hashchange", followHash));
      this.q(".brand").addEventListener("click", (event) => {
        event.preventDefault();
        this.setView("control");
      });
      this.q(".skip-link").addEventListener("click", (event) => {
        event.preventDefault();
        this.setView("control");
        this.q(this.choosingNativeStart ? "#native-start-title" : "#message-input").focus();
      });
      if (this.api.native) {
        this.q("#user-action").setAttribute("aria-label", this.t("Configura connessione"));
        this.q("#user-action").title = this.t("Configura connessione");
      }
      for (const item of this.root.querySelectorAll("[data-view]")) item.addEventListener("click", () => {
        const view = item.dataset.view;
        if (view === "journey" && this.data?.workbenchFeatures?.projectJourney) {
          this.openProjectJourney();
          return;
        }
        const hash = new URLSearchParams(this.win.location.hash.slice(1));
        for (const key of ["view", "q", "source", "topic", "model", "provider", "route", "thread", "project", "conversation", "task", "run"]) hash.delete(key);
        hash.set("view", view);
        this.win.history.replaceState(this.win.history.state, "", "#" + hash);
        this.setView(view);
      });
      this.q("#project-select").addEventListener("change", (event) => {
        this.projectSelections.set(this.projectId, { conversationId: this.conversationId, runId: this.runId, taskId: this.taskId });
        this.clearTeamJourney();
        this.saveDraft();
        this.leaveModelShortcut();
        this.projectId = event.target.value;
        const remembered = this.projectSelections.get(this.projectId);
        this.conversationId = remembered?.conversationId ?? "";
        this.runId = remembered?.runId ?? "";
        this.taskId = remembered?.taskId ?? "";
        this.journeyEventId = void 0;
        this.searchQuery = "";
        this.searchResults = void 0;
        this.q("#history-search").value = "";
        if (this.editorWorkspaceEnabled) this.nativeStart = "conversation";
        this.chooseConversation();
        this.restoreDraft();
        if (this.editorWorkspaceEnabled) this.setView("control", false);
        else if (this.view === "journey" && this.data?.workbenchFeatures?.projectJourney) this.openProjectJourney();
        else this.win.history.replaceState(this.win.history.state, "", "#" + new URLSearchParams({ project: this.projectId, view: this.view }));
        this.savePosition();
        this.render();
        this.loadJournalIfVisible();
      });
      this.q("#history-search").addEventListener("input", () => {
        clearTimeout(this.threadSearchTimer);
        this.renderHistory(false);
        this.threadSearchTimer = setTimeout(() => {
          void this.loadConversationPage(false, true);
        }, 240);
      });
      this.q("#older-threads").addEventListener("click", () => {
        if (this.api.windowedHistory && this.data?.workbenchFeatures?.conversationPaging && this.conversationPagingAvailable) void this.loadConversationPage(true);
        else {
          this.threadLimit = Math.min(250, this.threadLimit + 24);
          void this.refreshThreads();
        }
      });
      this.q("#new-project").addEventListener("click", () => this.editorWorkspaceEnabled ? this.openEditorProject(true) : this.projectDialog());
      this.q("#project-settings").addEventListener("click", () => this.projectDialog(this.project));
      this.q("#manage-workspace").addEventListener("click", () => this.api.native ? this.setView("workspace") : this.projectDialog(this.project, "execution"));
      this.q("#new-conversation").addEventListener("click", () => {
        void this.newConversation();
      });
      this.q("#model-picker").addEventListener("click", () => {
        if (this.data?.user.id === "guest") this.showLogin();
        else if (this.routeId || !this.shortcutProvider && this.data?.models.some((model) => this.usableRoute(model))) this.modelDialog();
        else if (this.shortcutProvider) this.modelDialog(void 0, void 0, this.shortcutProvider);
        else this.connectionDialog();
      });
      this.q("#quick-connect").addEventListener("click", () => this.data?.user.id === "guest" ? this.showLogin() : this.connectionDialog());
      this.q("#appearance-settings").addEventListener("click", () => this.appearanceDialog());
      this.q("#language-switch").addEventListener("click", () => this.toggleLanguage());
      this.q("#theme-switch").addEventListener("click", () => {
        const next = this.document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        const system = this.win.matchMedia?.("(prefers-color-scheme: dark)").matches === false ? "light" : "dark";
        void this.saveAppearance({ theme: next === system ? "system" : next });
      });
      const storage = (event) => {
        if (event.key !== null && event.key !== LANGUAGE_KEY) return;
        const language = readLanguage(this.win);
        const modal = this.root.querySelector("dialog[open]");
        if (modal && modal !== this.loginDialog) modal.addEventListener("close", () => this.setLanguage(readLanguage(this.win)), { once: true });
        else this.setLanguage(language);
      };
      this.win.addEventListener("storage", storage);
      this.disposers.push(() => this.win.removeEventListener("storage", storage));
      this.q("#composer").addEventListener("submit", (event) => {
        event.preventDefault();
        void this.send();
      });
      this.q("#message-input").addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          this.q("#composer").requestSubmit();
        }
      });
      this.q("#message-input").addEventListener("input", () => {
        this.updateComposer();
        this.saveDraft();
      });
      this.q("#message-input").addEventListener("click", () => {
        if (this.data?.user.id === "guest") this.showLogin();
      });
      this.q("#mode-select").addEventListener("change", () => this.updateComposer());
      this.q("#stop").addEventListener("click", () => {
        const run = this.activeChat ?? this.activeMission;
        if (run) void this.runAction(run, "cancel");
      });
      this.q("#open-journey").addEventListener("click", () => this.openProjectJourney());
      this.q("#add-developer").addEventListener("click", () => this.projectPeopleDialog());
      this.q("#open-cluster").addEventListener("click", () => {
        this.win.history.replaceState(this.win.history.state, "", "#view=infrastructure");
        this.setView("infrastructure");
      });
      this.q("#branch-thread").addEventListener("click", () => this.branchDialog());
      this.q("#attach-file").addEventListener("click", () => this.attachmentDialog());
      this.q("#file-input").addEventListener("change", (event) => {
        const input = event.target;
        const files = Array.from(input.files ?? []);
        input.value = "";
        void this.uploadFiles(files);
      });
      this.q("#mission-settings").addEventListener("click", () => this.autonomyDialog());
      this.q("#approval-mode").addEventListener("change", (event) => {
        if (!this.operator || !this.project) return;
        const automatic = event.target.value === "automatic";
        this.nextApproval = { key: this.routingKey, permissions: { write: automatic, commands: automatic, deploy: false } };
        this.updateComposer();
      });
      this.q("#context-info").addEventListener("click", () => {
        const task = this.currentRun?.tasks.findLast((item) => item.context);
        if (task?.context) this.contextDialog(task.context);
        else void this.checkpointDialog().catch((error) => this.showBanner(this.errorMessage(error), true));
      });
      this.q("#export-conversation").addEventListener("click", () => {
        if (this.conversation) void this.fullChat(this.conversation).then((chat) => this.downloadJson(`${safeFilename(chat.title)}.json`, chat)).catch((error) => this.showBanner(this.errorMessage(error), true));
      });
      this.q("#user-action").addEventListener("click", () => {
        if (this.api.native) this.api.configure?.();
        else if (this.data?.user.id === "guest") this.showLogin();
        else void this.logout();
      });
      this.q("#guest-login-btn").addEventListener("click", () => this.showLogin());
      const closeNavigation = () => {
        this.q("#shell").classList.remove("sidebar-open");
        this.syncNavigation();
        this.q("#mobile-menu").focus();
      };
      this.q("#mobile-menu").addEventListener("click", () => {
        this.q("#shell").classList.add("sidebar-open");
        this.syncNavigation();
        const current = this.root.querySelector('.sidebar [aria-current="page"]');
        const active = this.root.querySelector('#wb-mobile-activities [aria-pressed="true"]');
        (current && !current.closest("[hidden]") ? current : active ?? this.q("#close-navigation")).focus();
      });
      this.q("#close-navigation").addEventListener("click", closeNavigation);
      this.q("#sidebar-backdrop").addEventListener("click", closeNavigation);
      const resize = () => this.syncNavigation();
      this.win.addEventListener("resize", resize);
      this.disposers.push(() => this.win.removeEventListener("resize", resize));
      const focused = () => {
        if (this.data && !this.disposed) void this.refresh();
      };
      this.win.addEventListener("focus", focused);
      this.disposers.push(() => this.win.removeEventListener("focus", focused));
      const drawerKey = (event) => {
        if (this.root.querySelector("dialog[open]")) return;
        const open = this.root.querySelector('.sidebar[aria-modal="true"], .team-panel[aria-modal="true"]');
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          if (open.matches(".sidebar")) closeNavigation();
          else this.setTeamDrawer(false);
        } else if (event.key === "Tab") {
          const controls = [...open.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')].filter((node) => node.getClientRects().length > 0 && !node.closest("[inert],[hidden]"));
          const first = controls[0], last = controls.at(-1);
          if (first && last && (event.shiftKey ? this.document.activeElement === first : this.document.activeElement === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          }
        }
      };
      this.document.addEventListener("keydown", drawerKey);
      this.disposers.push(() => this.document.removeEventListener("keydown", drawerKey));
      this.q("#show-team").addEventListener("click", () => {
        this.setView("control");
        this.setTeamDrawer(true);
      });
      this.q("#close-team").addEventListener("click", () => this.setTeamDrawer(false));
      this.q("#team-backdrop").addEventListener("click", () => this.setTeamDrawer(false));
      this.q("#close-banner").addEventListener("click", () => {
        this.q("#banner").hidden = true;
      });
    }
    syncNavigation() {
      const shell = this.q("#shell"), sidebar = this.q(".sidebar"), team = this.q(".team-panel");
      const compact = this.api.native || this.win.innerWidth <= 720, hasTeamDrawer = this.api.native || this.win.innerWidth <= 1020;
      if (!compact) shell.classList.remove("sidebar-open");
      if (!hasTeamDrawer || this.view !== "control") shell.classList.remove("team-open");
      const navOpen = compact && shell.classList.contains("sidebar-open");
      const teamOpen = hasTeamDrawer && shell.classList.contains("team-open");
      this.q(".workspace").inert = navOpen;
      this.q(".skip-link").inert = navOpen || teamOpen;
      for (const background of this.root.querySelectorAll(".topbar, #preview-location, #host-context, #fleet-ribbon, #banner, .conversation")) background.inert = teamOpen;
      const navHidden = compact && !navOpen || teamOpen;
      if (navHidden && !teamOpen && sidebar.contains(this.document.activeElement)) this.q("#mobile-menu").focus();
      sidebar.inert = navHidden;
      sidebar.setAttribute("aria-hidden", String(navHidden));
      team.inert = hasTeamDrawer && !teamOpen;
      for (const [panel, open] of [[sidebar, navOpen], [team, teamOpen]]) {
        if (open) {
          panel.setAttribute("role", "dialog");
          panel.setAttribute("aria-modal", "true");
        } else {
          panel.removeAttribute("role");
          panel.removeAttribute("aria-modal");
        }
      }
      this.q("#mobile-menu").setAttribute("aria-expanded", String(navOpen));
      this.q("#show-team").setAttribute("aria-expanded", String(teamOpen));
    }
    setTeamDrawer(open) {
      if (!this.api.native && this.win.innerWidth > 1020) return;
      this.q("#shell").classList.toggle("team-open", open);
      this.syncNavigation();
      this.q(open ? "#close-team" : "#show-team").focus();
    }
    get ready() {
      return this.loading ?? Promise.resolve();
    }
    get project() {
      return this.data?.projects.find((item) => item.id === this.projectId);
    }
    get editorWorkspaceEnabled() {
      return this.api.native && this.data?.workbenchFeatures?.editorWorkspace === true;
    }
    get choosingNativeStart() {
      return this.editorWorkspaceEnabled && this.data?.user.id !== "guest" && this.nativeStart !== "done";
    }
    get editorProjectMatch() {
      return !!this.projectId && this.editorLookup?.projectId === this.projectId;
    }
    get conversation() {
      return this.data?.conversations.find((item) => item.id === this.conversationId);
    }
    get conversationRuns() {
      return this.data?.runs.filter((item) => item.conversationId === this.conversationId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) ?? [];
    }
    get activeMission() {
      return this.conversationRuns.find((run) => run.mode === "mission" && !closedRunStatuses.has(run.status));
    }
    get activeChat() {
      return this.conversationRuns.find((run) => run.mode === "chat" && !closedRunStatuses.has(run.status));
    }
    get currentRun() {
      return this.data?.runs.find((item) => item.id === this.runId && item.projectId === this.projectId) ?? this.activeMission ?? this.conversationRuns[0];
    }
    canControlRun(run, capability = "steer") {
      if (!run || !this.canWrite) return false;
      if ((capability === "approve" || capability === "release" || capability === "steer" && run.mode === "mission") && !this.operator) return false;
      return run.ownerId === this.data?.user.id || this.runAccess.get(run.id)?.capabilities.includes(capability) === true;
    }
    controlRevision(run) {
      return run && this.data?.workbenchFeatures?.runGrants ? { expectedUpdatedAt: run.updatedAt } : {};
    }
    get canWrite() {
      return !!this.data && this.data.user.role !== "viewer";
    }
    get operator() {
      return !!this.data && ["admin", "operator"].includes(this.data.user.role);
    }
    get approvalPermissions() {
      return this.operator && this.nextApproval?.key === this.routingKey ? this.nextApproval.permissions : { write: false, commands: false, deploy: false };
    }
    route(id) {
      return this.data?.models.find((item) => item.id === id);
    }
    account(id) {
      return this.data?.accounts.find((item) => item.id === id);
    }
    provider(id) {
      return this.data?.providers.find((item) => item.id === id);
    }
    usableRoute(route, writeRole = false, textOnly = true) {
      const kind = this.provider(route.providerId)?.kind;
      return !this.account(route.accountId)?.accessIssue && this.account(route.accountId)?.accessPolicy?.permissions.interactive !== false && route.enabled && !route.archived && route.discoveryStatus !== "missing" && !((route.effectiveCapabilities ?? route.capabilities).includes("embedding") && !(route.effectiveCapabilities ?? route.capabilities).includes("chat")) && (this.operator || !["codex", "antigravity"].includes(kind ?? "")) && (!writeRole || ["codex", "antigravity"].includes(kind ?? "") || (route.effectiveCapabilities ?? route.capabilities).includes("tools")) && (kind !== "antigravity" || writeRole || textOnly && this.data?.workbenchFeatures?.isolatedAntigravityText === true);
    }
    routeCompatible(route) {
      const kind = this.provider(route.providerId)?.kind;
      return !["codex", "antigravity"].includes(kind ?? "") || (!this.editorWorkspaceEnabled || this.editorProjectMatch) && this.data?.targets.some((target) => target.id === this.project?.targetId && target.kind === "local") === true;
    }
    nativeWorkspaceReason() {
      const target = this.data?.targets.find((item) => item.id === this.project?.targetId);
      if (this.editorWorkspaceEnabled && !this.editorProjectMatch) return this.english ? "Choose an API model to work in the open editor folder." : "Scegli un modello via API per lavorare nella cartella aperta in VS Code.";
      if (target?.kind === "ssh") return this.english ? "This project uses SSH. The CLI runs on the coordinator. For this workspace, choose an API model." : "Questo progetto usa SSH. La CLI gira sul coordinator. Per questa cartella scegli un modello via API.";
      return this.english ? "Choose a project with an authorized local workspace to use the CLI." : "Per usare la CLI scegli un progetto con una cartella locale autorizzata.";
    }
    get routingKey() {
      return this.projectId + "/" + (this.conversationId || "new");
    }
    get routing() {
      const explicit = this.routingOverrides.get(this.routingKey);
      if (explicit) return explicit;
      if (this.conversation?.accountSelection === "pinned") return { strategy: "pinned", fallbackRouteIds: [] };
      if (this.conversation?.accountSelection === "same-model" && (!this.data?.conversationDefaults || this.conversation?.intentRouting !== true))
        return { strategy: "auto", accountSelection: "same-model", fallbackRouteIds: [] };
      const configured = this.project?.routing;
      if (configured && (configured.strategy === "pinned" || configured.fallbackRouteIds.length)) return configured;
      return { ...configured, strategy: "auto", accountSelection: "same-model", fallbackRouteIds: [] };
    }
    get automaticModel() {
      if (!this.data?.teamModels || this.shortcutProvider) return false;
      const explicit = this.routingOverrides.get(this.routingKey);
      if (explicit) return explicit.intentRouting === true;
      return conversationIntentRouting(this.conversation, projectConversationIntentRouting(
        this.project?.routing,
        Boolean(this.data.conversationDefaults)
      )) ?? !this.project?.routes.primary;
    }
    modelOnTeamPicker(route) {
      return !this.data?.teamModels || !teamProvider(this.provider(route.providerId), route.model) || !!this.data.teamModels[route.id];
    }
    teamModelDetail(profile) {
      const tier = this.english ? { light: "Light", balanced: "Balanced", strong: "Strong" } : { light: "Leggero", balanced: "Bilanciato", strong: "Forte" };
      return `${tier[profile.tier]} \xB7 ${this.english ? "Effort" : "Ragionamento"} ${profile.effort}`;
    }
    groupedOptions(routes, preferred) {
      if (!this.data) return [];
      return modelChoices(this.data, routes, () => true, preferred).map((choice) => ({ value: choice.model.id, label: choice.label }));
    }
    availability(routeId, personalInteractive = false) {
      const route = this.route(routeId);
      if (personalInteractive && route && this.account(route.accountId)?.accessPolicy?.permissions.rotate === false && this.routeCompatible(route)) {
        const report = this.data?.interactiveRouteAvailability?.find((item) => item.routeId === routeId);
        if (report) return report;
      }
      return this.data?.routeAvailability?.find((item) => item.routeId === routeId);
    }
    applyMotion(enabled) {
      this.motionEnabled = enabled;
      this.root.dataset.motion = enabled ? "on" : "off";
      this.updateThemeButton();
    }
    updateThemeButton() {
      const dark = this.document.documentElement.dataset.theme === "dark";
      const button = this.q("#theme-switch");
      button.replaceChildren(this.icon(dark ? "sun" : "moon"));
      button.title = this.t(dark ? "Usa tema chiaro" : "Usa tema scuro");
      button.setAttribute("aria-label", button.title);
    }
    toggleLanguage() {
      const next = this.document.documentElement.lang === "en" ? "it" : "en";
      try {
        this.win.localStorage.setItem(LANGUAGE_KEY, next);
      } catch {
      }
      this.api.saveLanguage?.(next);
      this.setLanguage(next);
    }
    setLanguage(language) {
      this.document.documentElement.lang = language;
      const translateLabels = (entries) => Object.fromEntries(Object.entries(entries).map(([key, label]) => [key, this.t(label)]));
      this.labels = translateLabels(labels);
      this.roleLabels = translateLabels(roleLabels);
      this.updateShellLanguage();
      const button = this.q("#language-switch");
      button.title = language === "en" ? "Passa all\u2019italiano" : "Switch to English";
      button.setAttribute("aria-description", button.title);
      this.updateThemeButton();
      this.render();
      if (this.loginDialog?.open) {
        const token = this.loginDialog.querySelector('input[type="password"]')?.value;
        this.loginDialog.close();
        this.loginDialog = void 0;
        this.showLogin();
        const field = this.root.querySelector('dialog[open] input[type="password"]');
        if (field && token) field.value = token;
        this.root.querySelector("dialog[open] .login-language")?.focus();
      }
    }
    async saveAppearance(change) {
      if (!Object.keys(change).length) return;
      const revision = ++this.appearanceRevision;
      this.appearance.update(change);
      if (!this.data?.user.id || this.data.user.id === "guest") return;
      const epoch = this.identityEpoch;
      this.appearanceWrites++;
      this.appearanceQueue = this.appearanceQueue.then(async () => {
        try {
          if (this.disposed || epoch !== this.identityEpoch) return;
          const saved = await this.api.request("PATCH", "/api/me/appearance", change);
          if (!this.disposed && epoch === this.identityEpoch && revision === this.appearanceRevision && saved) this.appearance.update(saved);
        } catch {
          if (!this.disposed && epoch === this.identityEpoch) this.showBanner(this.t("Preferenze attive qui. Il salvataggio sul tuo account non \xE8 riuscito."), true);
        } finally {
          this.appearanceWrites--;
        }
      });
      await this.appearanceQueue;
    }
    appearanceDialog() {
      const { dialog, body } = this.modal(this.t("Aspetto"), "", "appearance-dialog");
      const previous = this.appearance.value;
      const theme = this.select([{ value: "system", label: this.t("Come il sistema") }, { value: "light", label: this.t("Chiaro") }, { value: "dark", label: this.t("Scuro") }], previous.theme);
      const motion = this.select([{ value: "on", label: this.t("Attivi") }, { value: "off", label: this.t("Disattivati") }], previous.motion);
      theme.id = "appearance-theme";
      motion.id = "appearance-motion";
      const form = this.el("form");
      const save = this.el("button", "button primary", this.t("Salva"));
      save.type = "submit";
      const actions = this.el("div", "dialog-actions");
      actions.append(save);
      form.append(this.field(this.t("Tema"), theme), this.field(this.t("Effetti visivi"), motion, this.appearance.reduced ? this.t("Il sistema richiede movimento ridotto e limita gli effetti.") : void 0), actions);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const change = {};
        if (theme.value !== previous.theme) change.theme = theme.value;
        if (motion.value !== previous.motion) change.motion = motion.value;
        dialog.close();
        void this.saveAppearance(change);
      });
      theme.focus();
    }
    paintStream() {
      if (this.streamFrame !== void 0 || this.disposed) return;
      this.streamFrame = this.win.requestAnimationFrame(() => {
        this.streamFrame = void 0;
        if (this.disposed) return;
        if (this.view === "control") {
          this.renderMessages();
          if (this.taskId) this.renderTaskDetail();
        } else if (this.view === "journey" && this.journeyEventId === void 0) {
          const detail = this.root.querySelector("#journey-active-task");
          if (detail && this.taskTab === "output") this.renderTaskDetail(detail);
        }
      });
    }
    pulseActivity(destination) {
      if (!this.motionEnabled || this.disposed) return;
      for (const node of this.root.querySelectorAll("[data-activity-node]")) node.classList.toggle("packet", node.dataset.activityNode === destination);
      if (this.packetTimer) clearTimeout(this.packetTimer);
      this.packetTimer = setTimeout(() => {
        this.packetTimer = void 0;
        for (const node of this.root.querySelectorAll(".activity-node.packet")) node.classList.remove("packet");
      }, 650);
    }
    createActivity(expanded = false) {
      const run = this.currentRun;
      const activityKey = run?.id ?? "idle:" + this.projectId;
      return activityView(this.document, this.data, {
        project: this.project,
        run,
        routeLabel: this.route(run?.routeId ?? this.routeId)?.label,
        expanded,
        detailsOpen: this.activityOpenRuns.has(activityKey),
        onDetailsToggle: (open) => {
          if (open) this.activityOpenRuns.add(activityKey);
          else this.activityOpenRuns.delete(activityKey);
        },
        serviceReply: !!run && this.conversation?.messages.some((message) => message.runId === run.id && message.source === "service"),
        onSelect: (destination) => {
          if (destination === "knowledge") {
            const report = run?.tasks.findLast((task) => task.context)?.context;
            if (report) this.contextDialog(report);
            else this.setView("knowledge");
          } else if (destination === "models") {
            if (this.data?.user.id === "guest") this.showLogin();
            else if (run?.tasks.some((task) => task.routeId && this.route(task.routeId))) this.runRoutesDialog(run);
            else this.modelDialog();
          } else if (destination === "evidence") {
            if (run) this.openRun(run, "journey");
            else this.setView("releases");
          } else {
            this.setView("control");
            if (destination === "team") this.setTeamDrawer(true);
            else this.q("#message-input").focus();
          }
        }
      });
    }
    renderActivity() {
      if (!this.data) return;
      const host = this.q("#activity-strip"), focused = host.contains(this.document.activeElement) ? this.document.activeElement : void 0;
      const destination = focused?.dataset.activityNode, toggle = focused?.hasAttribute("data-activity-toggle");
      const oldDetails = host.querySelector(".activity-disclosure");
      const key = this.currentRun?.id ?? "idle:" + this.projectId;
      if (oldDetails?.closest("[data-activity-key]")?.dataset.activityKey === key) {
        if (oldDetails.open) this.activityOpenRuns.add(key);
        else this.activityOpenRuns.delete(key);
      }
      host.replaceChildren(this.createActivity());
      if (toggle) host.querySelector("[data-activity-toggle]")?.focus({ preventScroll: true });
      else if (destination) [...host.querySelectorAll("[data-activity-node]")].find((node) => node.dataset.activityNode === destination)?.focus({ preventScroll: true });
    }
    runRoutesDialog(run) {
      const { dialog, body } = this.modal(this.t("Inferenza di questa attivit\xE0"), this.t("Modelli, account e destinazioni osservati."));
      for (const task of run.tasks) {
        const route = this.route(task.routeId);
        if (!route) continue;
        const detail = this.el("article", "run-operation");
        const target = route.nodeIds.map((id) => this.data?.nodes.find((item) => item.id === id)?.label ?? id).join(" \xB7 ") || this.provider(route.providerId)?.label || this.t("Provider remoto");
        detail.append(this.el("strong", "", task.label), this.el("span", "fine-print", `${route.label} \xB7 ${this.account(route.accountId)?.label ?? "Account"} \xB7 ${target}`));
        if (task.routing) detail.append(this.el("p", "fine-print", this.t`${task.routing.reason} · Attesa ${this.value(task.routing.waitMs / 1e3, " s")}`));
        if (this.availability(route.id)?.status === "busy") detail.append(this.pill("queued", this.t("Risorsa occupata")));
        body.append(detail);
      }
      body.append(this.button(this.t("Scegli modello per la conversazione"), () => {
        dialog.close();
        this.modelDialog();
      }, { className: "button small" }));
    }
    routingEditor(initial, onChange) {
      const wrapper = this.el("details", "routing-editor advanced");
      wrapper.append(this.el("summary", "", this.t("Se il modello \xE8 occupato")));
      const strategy = this.select([{ value: "same-model", label: this.t("Conserva il modello e scegli l\u2019account automaticamente") }, { value: "auto", label: this.t("Usa un\u2019alternativa autorizzata disponibile") }, { value: "pinned", label: this.t("Mantieni modello e account selezionati") }], initial.accountSelection === "same-model" ? "same-model" : initial.strategy);
      strategy.setAttribute("aria-label", this.t("Instradamento quando il modello \xE8 occupato"));
      wrapper.append(this.field(this.t("Comportamento"), strategy));
      const optimization = this.select([{ value: "ordered", label: this.t("Ordine delle alternative") }, { value: "least-cost", label: this.t("Costo stimato minore") }, { value: "fastest", label: this.t("Caricamento e generazione pi\xF9 rapidi") }], initial.optimization ?? "ordered");
      const quality = this.input("number", initial.minimumQualityTier?.toString() ?? "", this.t("Nessun minimo"));
      quality.min = "0";
      quality.max = "10";
      quality.step = "1";
      wrapper.append(this.field(this.t("Fra le rotte libere"), optimization, this.t("Usa stime esplicite e recenti. Se mancano dati comparabili mantiene l\u2019ordine.")), this.field(this.t("Livello minimo del modello, 0\u201310"), quality, this.t("Livello assegnato dall\u2019operatore. Non viene dedotto dal nome del modello.")));
      const wait = this.input("number", initial.maxWaitMs == null ? "" : String(initial.maxWaitMs / 1e3), this.t("Automatico"));
      wait.min = "0";
      wait.max = "120";
      wait.step = "0.001";
      wrapper.append(this.field(this.t("Attesa massima (secondi)"), wait, this.t("Vuoto usa il limite della modalit\xE0. Zero prova la disponibilit\xE0 immediata.")));
      const choices = this.el("div", "fallback-choices");
      for (const route of this.data?.models.filter((route2) => this.usableRoute(route2) && this.account(route2.accountId)?.accessPolicy?.permissions.rotate !== false) ?? []) {
        const checkbox = this.input("checkbox");
        checkbox.value = route.id;
        checkbox.checked = initial.fallbackRouteIds.includes(route.id);
        const label = this.el("label", "fallback-choice");
        label.append(checkbox, this.el("span", "", `${route.label} \xB7 ${this.account(route.accountId)?.label ?? ""}`));
        choices.append(label);
      }
      const help = this.el("p", "fine-print", this.t("Solo i modelli che autorizzi qui. Il servizio non sposta il contesto su altri provider senza questa scelta."));
      wrapper.append(this.el("p", "field-label", this.t("Alternative autorizzate")), choices, help);
      const update = () => {
        choices.hidden = strategy.value !== "auto";
        optimization.disabled = strategy.value !== "auto";
        if (!wait.validity.valid || !quality.validity.valid) return;
        onChange({ ...initial, optimization: optimization.value, minimumQualityTier: quality.value ? quality.valueAsNumber : null, strategy: strategy.value === "pinned" ? "pinned" : "auto", accountSelection: strategy.value === "same-model" ? "same-model" : void 0, fallbackRouteIds: strategy.value === "same-model" ? [] : Array.from(choices.querySelectorAll("input:checked")).map((input) => input.value), maxWaitMs: wait.value === "" ? null : Math.round(wait.valueAsNumber * 1e3) });
      };
      optimization.disabled = strategy.value !== "auto";
      optimization.addEventListener("change", update);
      quality.addEventListener("input", update);
      strategy.addEventListener("change", update);
      choices.addEventListener("change", update);
      wait.addEventListener("input", update);
      choices.hidden = strategy.value !== "auto";
      return wrapper;
    }
    threadLimit = 24;
    async refreshThreads() {
      await this.loading;
      if (!this.disposed) await this.refresh();
    }
    get bootstrapPath() {
      if (!this.api.windowedHistory) return "/api/bootstrap";
      const params = new URLSearchParams({ threads: "index", limit: String(this.threadLimit) });
      const selected = this.conversationId || new URLSearchParams(this.win.location.hash.slice(1)).get("conversation");
      if (selected && /^[a-zA-Z0-9_-]{1,200}$/.test(selected)) params.set("selected", selected);
      return "/api/bootstrap?" + params;
    }
    async refresh(initial = false) {
      if (this.disposed) return;
      if (this.loading) return this.loading;
      const epoch = this.identityEpoch;
      const appearanceRevision = this.appearanceRevision;
      this.loading = (async () => {
        try {
          const data = await this.api.request("GET", this.bootstrapPath);
          if (this.disposed || epoch !== this.identityEpoch) return;
          const previousUser = this.data?.user.id;
          const wasGuest = previousUser === "guest";
          const previousThreads = previousUser === data.user.id ? this.data?.conversations ?? [] : [];
          const incomingIds = new Set(data.chatArchive?.ids ?? data.conversations.map((c2) => c2.id));
          const removed = previousThreads.filter((c2) => !incomingIds.has(c2.id));
          const removedSelection = removed.find((c2) => c2.id === this.conversationId);
          for (const c2 of removed) this.forgetConversation(c2);
          if (previousUser && previousUser !== data.user.id) {
            this.clearPrivateView();
            await this.refresh(true);
            return;
          }
          const allowedProjects = new Set(data.projects.map((project) => project.id)), allowedConversations = incomingIds;
          for (const [id, run] of this.historicRuns) if (!allowedProjects.has(run.projectId) || !allowedConversations.has(run.conversationId)) this.historicRuns.delete(id);
          for (const [id, evidence] of this.historicEvidence) if (!allowedProjects.has(evidence.projectId)) this.historicEvidence.delete(id);
          data.runs = [...new Map([...this.historicRuns.values(), ...data.runs].map((run) => [run.id, run])).values()];
          data.evidence = [...new Map([...this.historicEvidence.values(), ...data.evidence].map((evidence) => [evidence.id, evidence])).values()];
          if (this.historyCursor === void 0) this.historyCursor = data.history?.runs.nextCursor;
          const previousRuns = previousUser === data.user.id ? this.data?.runs : void 0;
          for (const summary of data.conversations) {
            const previous = previousThreads.find((chat) => chat.id === summary.id);
            this.messageHistory.adopt(summary, previous);
          }
          if (data.chatArchive && previousUser === data.user.id) {
            data.conversations = [...new Map([...previousThreads.filter((chat) => incomingIds.has(chat.id)), ...data.conversations].map((chat) => [chat.id, chat])).values()];
            for (const page of this.conversationPages.values()) page.items = page.items.filter((chat) => incomingIds.has(chat.id));
          }
          this.data = data;
          if (previousRuns || data.pendingDeliveries) this.updateDeliveryNotices(previousRuns ?? [], data.runs);
          if (!this.appearanceWrites && appearanceRevision === this.appearanceRevision && data.user.appearance) this.appearance.update(data.user.appearance);
          if (wasGuest && data.user.id !== "guest") {
            this.view = "control";
            this.q("#mode-select").value = ["admin", "operator"].includes(data.user.role) ? "auto" : "chat";
          }
          if (previousUser !== data.user.id && data.user.id !== "guest") {
            this.q("#mode-select").value = ["admin", "operator"].includes(data.user.role) ? "auto" : "chat";
            try {
              this.remotePosition = await this.api.request("GET", "/api/me/position");
            } catch {
              this.remotePosition = void 0;
            }
            if (this.disposed || epoch !== this.identityEpoch) return;
            this.initDraftSync();
            this.restorePosition();
            if (this.choosingNativeStart) {
              this.view = "control";
              this.chooseConversation();
            }
          }
          if (this.runId && !data.runs.some((run) => run.id === this.runId)) {
            const id = this.runId;
            const run = await this.api.request("GET", `/api/runs/${encodeURIComponent(id)}`).catch(() => void 0);
            if (this.disposed || epoch !== this.identityEpoch) return;
            if (run?.id === id && (this.teamRun !== id || run.projectId === this.projectId && run.conversationId === this.conversationId)) {
              data.runs.push(run);
              this.historicRuns.set(id, run);
            } else if (this.teamRun === id) {
              this.teamRun = "";
            }
          }
          for (const dialog of this.root.querySelectorAll("dialog[data-team-project][open]")) {
            if (!data.projects.some((item) => item.id === dialog.dataset.teamProject)) dialog.close();
          }
          if (!data.projects.some((item) => item.id === this.projectId)) {
            if (this.choosingNativeStart) this.nativeStart = "project";
            this.clearTeamJourney();
            this.projectId = data.projects[0]?.id ?? "";
          }
          if (this.conversationId && incomingIds.has(this.conversationId) && !data.conversations.some((c2) => c2.id === this.conversationId)) {
            const chat = await this.api.request("GET", "/api/conversations/" + encodeURIComponent(this.conversationId) + "/window");
            if (this.disposed || epoch !== this.identityEpoch) return;
            data.conversations.push(chat);
          }
          this.chooseConversation();
          const selectedChat = this.conversation;
          if (selectedChat?.messageWindow?.before && !selectedChat.messages.length) await this.readPage(selectedChat).catch(() => {
          });
          if (this.disposed || epoch !== this.identityEpoch) return;
          if (removedSelection) this.restoreAfterRemoval(removedSelection.id);
          if (previousUser !== data.user.id && data.user.id !== "guest") this.restoreDraft();
          if (this.shortcutProvider && !this.shortcutRoutes(this.shortcutProvider).some((route) => route.id === this.routeId)) this.routeId = "";
          if (!this.shortcutProvider && !this.data.models.some((item) => item.id === this.routeId && this.usableRoute(item))) {
            const suggested = this.routeId || this.conversation?.routeId || this.project?.routes.primary;
            this.routeId = suggested || data.models.find((item) => this.usableRoute(item))?.id || "";
          }
          if (data.user.id !== "guest") {
            this.loginDialog?.close();
            this.loginDialog = void 0;
          }
          if (initial && data.user.id === "guest") {
            this.view = "infrastructure";
          }
          this.render();
          for (const dialog of this.root.querySelectorAll("dialog[data-managed-conversation][open]")) {
            if (!incomingIds.has(dialog.dataset.managedConversation)) dialog.close();
          }
          this.loadJournalIfVisible();
          if (!this.subscription) this.subscription = this.api.subscribe((event) => {
            if (epoch === this.identityEpoch && !this.disposed) this.onEvent(event);
          }, (connected) => {
            if (epoch !== this.identityEpoch || this.disposed) return;
            const reconnected = connected && !this.connected;
            this.connected = connected;
            this.renderConnection();
            if (!connected || reconnected) this.scheduleRefresh();
            if (reconnected && this.view === "journey") this.teamJourney?.panel.refresh();
          });
          if (previousUser !== data.user.id) this.applyShortcut();
          if (initial && data.demo) this.showBanner(this.t("MODALIT\xC0 DEMO \xB7 Dati di esempio dichiarati. Nessuna connessione ai nodi reali."));
        } catch (error) {
          if (epoch !== this.identityEpoch) return;
          if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
            if (this.data?.user.id && this.data.user.id !== "guest") this.clearPrivateView();
            this.showLogin();
          } else {
            this.showBanner(this.errorMessage(error), true);
            if (initial && this.api.native) this.showLogin();
          }
        } finally {
          if (epoch === this.identityEpoch) this.loading = void 0;
        }
      })();
      return this.loading;
    }
    chooseConversation() {
      if (!this.data) return;
      if (this.choosingNativeStart) {
        this.conversationId = "";
        this.runId = "";
        this.taskId = "";
        return;
      }
      const shared = this.data.runs.find((run) => run.id === this.runId && run.projectId === this.projectId && run.ownerId !== this.data.user.id);
      if (shared && !this.data.conversations.some((chat) => chat.id === shared.conversationId)) {
        this.conversationId = "";
        return;
      }
      const conversations = this.data.conversations.filter((item) => item.projectId === this.projectId);
      if (!conversations.some((item) => item.id === this.conversationId)) this.conversationId = conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ?? "";
      if (this.runId && !this.data.runs.some((item) => item.id === this.runId && item.conversationId === this.conversationId)) this.runId = "";
    }
    async savePosition() {
      const userId = this.data?.user.id;
      if (!userId || userId === "guest" || this.choosingNativeStart) return;
      try {
        this.win.localStorage.setItem(`yed1z.position.${this.host?.endpoint ?? "web"}.${userId}`, JSON.stringify({ project: this.projectId, conversation: this.conversationId, run: this.runId, view: this.view }));
      } catch {
      }
      if (this.projectId) await this.api.request("PATCH", "/api/me/position", {
        projectId: this.projectId,
        conversationId: this.conversationId || void 0,
        runId: this.runId || void 0,
        taskId: this.runId ? this.taskId || void 0 : void 0,
        view: this.view
      }).catch(() => {
      });
    }
    restorePosition() {
      const hash = new URLSearchParams(this.win.location.hash.slice(1));
      let previous = {};
      try {
        previous = JSON.parse(this.win.localStorage.getItem(`yed1z.position.${this.host?.endpoint ?? "web"}.${this.data.user.id}`) ?? "{}") ?? {};
      } catch {
      }
      const remote = this.remotePosition;
      const position = hash.has("project") ? Object.fromEntries(hash) : remote?.projectId ? {
        project: remote.projectId,
        conversation: remote.conversationId,
        run: remote.runId,
        task: remote.taskId,
        view: remote.view
      } : previous;
      if (typeof position.project === "string" && this.data.projects.some((project) => project.id === position.project)) {
        this.projectId = position.project;
        this.conversationId = typeof position.conversation === "string" ? position.conversation : "";
        this.runId = typeof position.run === "string" ? position.run : "";
        this.taskId = typeof position.task === "string" ? position.task : "";
        if (views.some((view) => view === position.view)) this.view = position.view;
      }
    }
    shortcutRoutes(provider) {
      if (!this.canWrite) return [];
      return this.data.models.filter((model) => {
        const owner = this.provider(model.providerId);
        const account = this.account(model.accountId);
        return owner?.enabled && (owner.id === provider || ["codex", "antigravity"].includes(provider) && owner.kind === provider || provider === "gemrouter-inference" && owner.tag === "gemrouter") && (!this.shortcutModel || model.model === this.shortcutModel) && account?.providerId === owner.id && account.status !== "error" && !model.archived && model.discoveryStatus !== "missing" && this.usableRoute(model) && this.routeCompatible(model);
      });
    }
    applyShortcut() {
      const hash = new URLSearchParams(this.win.location.hash.slice(1));
      const view = hash.get("view"), provider = hash.get("provider") ?? "";
      if (!provider && view === "journey" && !hash.has("project") && this.data?.workbenchFeatures?.projectJourney) {
        this.openProjectJourney();
        return;
      }
      if (!provider && (view === "journey" || view === "control") && hash.has("project") && this.data?.workbenchFeatures?.projectJourney) {
        const project = this.data.projects.find((item) => item.id === hash.get("project"));
        if (!project) {
          this.clearTeamJourney();
          this.setView("workspace");
          this.showBanner(this.t("Il progetto del collegamento non \xE8 disponibile per questo account."), true);
          return;
        }
        if (this.projectId !== project.id) {
          this.saveDraft();
          this.clearTeamJourney();
          this.projectId = project.id;
          this.conversationId = "";
          this.runId = "";
          this.taskId = "";
          this.chooseConversation();
          this.restoreDraft();
          this.render();
        }
        const run = this.data.runs.find((r) => r.id === hash.get("run") && r.projectId === project.id);
        if (run && (!hash.get("conversation") || run.conversationId === hash.get("conversation"))) {
          this.openRun(run, view);
          return;
        }
        if (view === "journey" && hash.get("run")) {
          const requested = hash.get("run"), conversation = hash.get("conversation"), epoch = this.identityEpoch;
          const isCurrent = () => !this.disposed && epoch === this.identityEpoch && this.project?.id === project.id && new URLSearchParams(this.win.location.hash.slice(1)).get("run") === requested;
          void this.api.request("GET", "/api/runs/" + encodeURIComponent(requested)).then((candidate) => {
            if (!isCurrent()) return;
            if (candidate?.id !== requested || candidate.projectId !== project.id || conversation && candidate.conversationId !== conversation) throw new Error();
            if (!this.data.runs.some((r) => r.id === requested)) this.data.runs.push(candidate);
            this.openRun(candidate, "journey");
          }).catch(() => {
            if (isCurrent()) {
              this.openProjectJourney();
              this.showBanner(this.english ? "The activity is unavailable for this account." : "Attivit\xE0 non disponibile per questo account.", true);
            }
          });
          return;
        }
        if (view === "journey") this.openProjectJourney(hash.get("thread") || "");
        else {
          const chat = this.data.conversations.find((c2) => c2.id === hash.get("conversation") && c2.projectId === project.id);
          if (chat && this.conversationId !== chat.id) this.selectConversation(chat);
          else this.setView("control");
        }
        return;
      }
      if (!provider && view === "infrastructure") {
        this.setView("infrastructure");
        return;
      }
      if (!provider && view && ["models", "agents", "workspace", "servers", "manual"].includes(view)) {
        if (view === "models") {
          this.catalogQuery = hash.get("q") ?? "";
          this.catalogFamily = hash.get("source") ?? "";
        }
        if (view === "manual") {
          this.manualTopic = hash.get("topic") ?? "";
          this.manualKey = "";
        }
        this.setView(view, false);
        return;
      }
      if (!provider && view !== "connections" && view !== "usage") return;
      if (this.data?.user.id === "guest") {
        this.showLogin();
        return;
      }
      if (hash.has("project") && !this.data?.projects.some((project) => project.id === hash.get("project"))) {
        this.setView("connections", false);
        this.showBanner(this.t("Il progetto del collegamento non \xE8 disponibile per questo account."), true);
        return;
      }
      if (hash.has("project") && this.projectId !== hash.get("project")) {
        this.saveDraft();
        this.restorePosition();
        this.chooseConversation();
        this.restoreDraft();
        this.render();
      }
      for (const dialog of this.root.querySelectorAll("dialog[open]")) dialog.close();
      if (view === "connections" || view === "usage") {
        this.setView("connections", false);
        if (view === "usage") void this.usageDialog();
        return;
      }
      this.shortcutProvider = provider;
      this.shortcutModel = hash.get("model") ?? "";
      this.setView("control", false);
      const routes = this.shortcutRoutes(provider);
      const specified = hash.get("route");
      const models = this.groupedOptions(routes);
      const selected = specified ? routes.find((route) => route.id === specified) : models.length === 1 ? routes.find((route) => route.id === models[0].value) : void 0;
      this.routeId = selected?.id ?? "";
      this.setShortcutScope(Boolean(specified));
      this.q("#mode-select").value = "chat";
      this.updateComposer();
      if (!specified && !selected && routes.length) this.modelDialog(void 0, void 0, provider);
    }
    setShortcutScope(pinned) {
      this.routingOverrides.set(this.routingKey, pinned ? { strategy: "pinned", fallbackRouteIds: [] } : { strategy: "auto", accountSelection: "same-model", fallbackRouteIds: [] });
    }
    recordShortcutSelection(route) {
      if (!this.shortcutProvider) return;
      const hash = new URLSearchParams(this.win.location.hash.slice(1));
      if (this.shortcutRoutes(this.shortcutProvider).some((allowed) => allowed.id === route.id)) {
        if (this.routing.strategy === "pinned") hash.set("route", route.id);
        else hash.delete("route");
        hash.set("model", route.model);
        this.shortcutModel = route.model;
      } else {
        this.shortcutProvider = "";
        this.shortcutModel = "";
        hash.delete("provider");
        hash.delete("route");
        hash.delete("model");
      }
      this.win.history.replaceState(this.win.history.state, "", "#" + hash);
    }
    leaveModelShortcut() {
      if (!this.shortcutProvider) return;
      this.shortcutProvider = "";
      this.shortcutModel = "";
      const hash = new URLSearchParams(this.win.location.hash.slice(1));
      for (const key of ["provider", "route", "model"]) hash.delete(key);
      this.win.history.replaceState(this.win.history.state, "", "#" + hash);
    }
    selectConversation(conversation) {
      if (!this.data?.conversations.some((c2) => c2.id === conversation.id)) return;
      const fromStart = this.choosingNativeStart;
      this.nativeStart = "done";
      this.saveDraft();
      if (this.conversationId !== conversation.id) this.leaveModelShortcut();
      this.projectId = conversation.projectId;
      this.conversationId = conversation.id;
      this.runId = "";
      this.taskId = "";
      this.journeyEventId = void 0;
      this.restoreDraft();
      this.setView("control");
      if (this.data?.workbenchFeatures?.projectJourney && this.api.native === false) {
        this.win.history.replaceState(this.win.history.state, "", "#" + new URLSearchParams({ view: "control", project: conversation.projectId, conversation: conversation.id }));
      }
      this.render();
      if (fromStart) this.q("#message-input").focus();
    }
    openRun(run, view) {
      this.nativeStart = "done";
      if (this.data?.workbenchFeatures?.runGrants && run.ownerId !== this.data.user.id) {
        this.saveDraft();
        this.leaveModelShortcut();
        this.projectId = run.projectId;
        this.conversationId = "";
        if (this.runId !== run.id) {
          this.taskId = "";
          this.journeyEventId = void 0;
        }
        this.runId = run.id;
        this.teamRun = run.id;
        this.teamThread = "";
        this.win.history.replaceState(this.win.history.state, "", "#" + new URLSearchParams({ view: "journey", project: run.projectId, run: run.id }));
        void this.loadRunAccess(run);
        void this.loadEvidence(run.id);
        this.setView("journey");
        this.render();
        return;
      }
      if (!this.data?.conversations.some((c2) => c2.id === run.conversationId)) {
        if (this.data?.chatArchive?.ids.includes(run.conversationId)) {
          const epoch = this.identityEpoch, currentProject = this.projectId, currentChat = this.conversationId;
          void this.api.request("GET", "/api/conversations/" + encodeURIComponent(run.conversationId) + "/window").then((chat) => {
            if (this.disposed || epoch !== this.identityEpoch || currentProject !== this.projectId || currentChat !== this.conversationId || !this.data?.chatArchive?.ids.includes(chat.id)) return;
            if (!this.data.conversations.some((c2) => c2.id === chat.id)) this.data.conversations.push(chat);
            this.openRun(run, view);
          }).catch((error) => {
            if (epoch === this.identityEpoch) this.showBanner(this.errorMessage(error), true);
          });
          return;
        }
        const { body } = this.modal(this.t("Missione archiviata"), run.goal);
        body.append(this.info(this.t("Il thread originale \xE8 stato eliminato. I dati della missione e i suoi file restano consultabili.")), this.pill(run.status));
        for (const task of run.tasks) body.append(this.el("p", "", task.label + " \xB7 " + (this.labels[task.status] ?? task.status)));
        body.append(this.button(this.t("Esporta missione"), () => this.downloadJson(run.id + ".json", run), { icon: "download" }));
        for (const artifact of this.data?.artifacts.filter((a) => a.runId === run.id) ?? [])
          body.append(this.button(artifact.name, () => this.downloadArtifact(artifact), { icon: "download" }));
        return;
      }
      if (this.conversationId !== run.conversationId) {
        this.saveDraft();
        this.leaveModelShortcut();
        this.projectId = run.projectId;
        this.conversationId = run.conversationId;
        this.restoreDraft();
      }
      if (this.runId !== run.id) {
        this.taskId = "";
        this.journeyEventId = void 0;
      }
      this.runId = run.id;
      void this.loadRunAccess(run);
      if (view === "journey" && this.data?.workbenchFeatures?.projectJourney) {
        this.teamRun = run.id;
        this.teamThread = run.conversationId;
        this.win.history.replaceState(this.win.history.state, "", "#" + new URLSearchParams({ view, project: run.projectId, conversation: run.conversationId, run: run.id }));
      }
      void this.loadEvidence(run.id);
      this.setView(view);
      this.render();
      if (view === "control") this.setTeamDrawer(true);
    }
    scheduleRefresh() {
      if (this.refreshTimer || this.disposed) return;
      const epoch = this.identityEpoch;
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = void 0;
        void Promise.resolve(this.loading).then(() => {
          if (!this.disposed && epoch === this.identityEpoch) return this.refresh();
        });
      }, 250);
    }
    onEvent(event) {
      if (event.type === "run.grants_changed" && event.runId) {
        this.runAccess.delete(event.runId);
        this.taskMailboxes.clear();
        for (const dialog of this.root.querySelectorAll("dialog[data-run-access][open]")) if (dialog.dataset.runAccess === event.runId) dialog.close();
        this.scheduleRefresh();
      }
      if (this.view === "journey" && this.teamJourney && !this.teamRun && (!event.projectId || event.projectId === this.projectId) && ["project.journey.updated", "state.changed", "run.updated"].includes(event.type)) {
        if (!this.teamRefresh) this.teamRefresh = setTimeout(() => {
          this.teamRefresh = void 0;
          this.teamJourney?.panel.refresh();
        }, 250);
      }
      if (event.type === "project.journey.updated") return;
      if (event.type === "account.login") {
        this.loginEvent(event);
        return;
      }
      if (event.type === "state.changed" && event.data?.knowledgeChanged === true && (!event.projectId || event.projectId === this.projectId)) {
        this.knowledgeEpoch++;
        this.searchResults = void 0;
        this.sourceDialog?.close();
        for (const dialog of this.root.querySelectorAll("dialog.context-source[open]")) dialog.close();
        if (this.view === "knowledge") this.renderPage();
      }
      if ((event.type === "telemetry" || event.type === "routing.updated") && this.data && event.data) {
        const observation = event.data;
        if (Array.isArray(observation.telemetry)) this.data.telemetry = observation.telemetry;
        if (Array.isArray(observation.routeAvailability)) this.data.routeAvailability = observation.routeAvailability;
        if (Array.isArray(observation.providerLoads)) this.data.providerLoads = observation.providerLoads;
        if (observation.resourceUsage && typeof observation.resourceUsage === "object" && !Array.isArray(observation.resourceUsage)) this.data.resourceUsage = observation.resourceUsage;
        if (event.type === "telemetry") {
          this.renderFleet();
          if (this.view === "infrastructure") this.renderPage();
        } else if (this.view === "infrastructure") {
          const table = this.root.querySelector("#route-availability");
          if (table) this.renderRouteAvailability(table);
          for (const pool of this.root.querySelectorAll("[data-resource-group]")) {
            const group = this.data.resourceGroups.find((item) => item.id === pool.dataset.resourceGroup), usage = pool.querySelector(".pool-usage");
            if (group && usage) usage.textContent = this.t`${this.data.resourceUsage[group.id] ?? 0}/${group.capacity} slot occupati nel coordinator. Le attività in eccesso attendono la disponibilità delle risorse.`;
          }
        }
        this.modelPickerRender?.();
        this.updateComposer();
        return;
      }
      if (!event.runId || event.runId === this.currentRun?.id || event.runId === this.activeMission?.id || event.runId === this.activeChat?.id) {
        if (event.type.endsWith(".delta")) this.pulseActivity(event.type === "message.delta" ? "orchestrator" : "models");
        else if (event.type.startsWith("context.") || event.type.startsWith("memory.")) this.pulseActivity("knowledge");
        else if (event.type.startsWith("route.")) this.pulseActivity("models");
        else if (event.type.startsWith("tool.")) this.pulseActivity("team");
        else if (event.type === "evidence.created") this.pulseActivity("evidence");
      }
      if (!event.type.endsWith(".delta")) {
        this.events.push(event);
        if (this.events.length > 300) this.events.splice(0, this.events.length - 300);
      }
      if (event.type === "message.delta" && event.data && this.data) {
        const { messageId, delta, offset } = event.data;
        if (typeof messageId === "string" && typeof delta === "string") {
          let found = false;
          for (const conversation of this.data.conversations) {
            const message = conversation.messages.find((item) => item.id === messageId);
            if (message) {
              found = true;
              if (typeof offset === "number" && Number.isSafeInteger(offset)) {
                if (offset > message.text.length) {
                  this.scheduleRefresh();
                  break;
                }
                if (offset + delta.length <= message.text.length) break;
                message.text += delta.slice(message.text.length - offset);
              } else message.text += delta;
              message.status = "streaming";
              if (conversation.id === this.conversationId) this.paintStream();
              break;
            }
          }
          if (!found) this.scheduleRefresh();
        }
      } else if (event.type === "task.delta" && event.taskId && typeof event.data?.delta === "string") {
        const progress = this.taskProgress.get(event.taskId) ?? { text: "", cursor: 0, incomplete: false };
        const offset = typeof event.data.offset === "number" ? event.data.offset : progress.cursor;
        const delta = event.data.delta;
        if (offset > progress.cursor) {
          progress.incomplete = true;
          progress.cursor = offset;
        }
        if (offset + delta.length > progress.cursor) {
          progress.text += delta.slice(Math.max(0, progress.cursor - offset));
          progress.cursor = offset + delta.length;
        }
        this.taskProgress.set(event.taskId, progress);
        if (this.taskId === event.taskId) this.paintStream();
      } else this.scheduleRefresh();
      if (this.taskId && this.taskTab === "events") this.renderTaskDetail();
    }
    render() {
      if (!this.data) return;
      const isGuest = this.data.user.id === "guest";
      this.root.dataset.guest = String(isGuest);
      const preview = this.q("#preview-location");
      preview.hidden = !this.data.demo;
      if (this.data.demo) {
        preview.replaceChildren(this.el("strong", "", this.t("Ambiente di collaudo")), this.el("span", "", this.t("Questo catalogo usa dati di prova.")));
        if (this.data.teamControlUrl) {
          const url = new URL(this.data.teamControlUrl);
          if (["https:", "http:"].includes(url.protocol)) {
            url.hash = "view=models";
            const link = this.el("a", "", this.t("Apri i modelli del team"));
            link.href = url.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            preview.append(link);
          }
        }
      }
      const guestBtn = this.q("#guest-login-btn");
      if (guestBtn) guestBtn.hidden = !isGuest;
      const projectSelect = this.q("#project-select");
      projectSelect.replaceChildren();
      if (!this.data.projects.length) {
        const option = this.el("option", "", isGuest ? this.t("Modalit\xE0 ospite") : this.t("Crea un progetto"));
        option.value = "";
        projectSelect.append(option);
      }
      const groups2 = /* @__PURE__ */ new Map();
      const scope = this.q("#project-workspace");
      scope.textContent = "";
      scope.removeAttribute("title");
      scope.hidden = !this.project;
      for (const project of this.data.projects) {
        const location = this.workspaceLabel(project);
        const key = this.data.executionContexts ? JSON.stringify([project.ownerId, project.targetId]) : project.workspaceId ?? JSON.stringify([project.ownerId, project.targetId, project.workspace]);
        let group = groups2.get(key);
        if (!group) {
          group = this.el("optgroup");
          group.label = location;
          groups2.set(key, group);
          projectSelect.append(group);
        }
        const option = this.el("option", "", project.name);
        option.value = project.id;
        group.append(option);
        const projectLocation = this.workspaceLabel(project, true);
        option.title = projectLocation;
        if (project.id === this.projectId) {
          scope.textContent = projectLocation;
          scope.title = projectLocation;
        }
      }
      projectSelect.value = this.projectId;
      this.q("#manage-workspace").hidden = !this.project;
      this.renderExecutionLocation();
      this.q("#user-name").textContent = isGuest ? this.t("Ospite (Cluster)") : this.data.user.name;
      this.q("#user-role").textContent = isGuest ? this.t`Sola lettura · v${this.data.version}` : `${this.roleLabels[this.data.user.role]} \xB7 v${this.data.version}`;
      this.q("#user-avatar").textContent = isGuest ? "\u26A1" : initials(this.data.user.name);
      this.q("#user-action").setAttribute("aria-label", this.api.native ? this.t("Configura gateway VS Code") : isGuest ? this.t("Accedi") : this.t("Esci"));
      this.q("#user-action").title = this.api.native ? this.t("Configura gateway VS Code") : isGuest ? this.t("Accedi alla control room") : this.t("Esci");
      this.q("#breadcrumb").textContent = `yed1z / ${this.project?.name ?? (isGuest ? this.t("infrastruttura cluster") : this.t("il tuo workspace"))}`;
      this.q("#quick-connect").disabled = !isGuest && !this.canWrite;
      this.q("#new-project").disabled = !this.canWrite;
      this.q("#project-settings").disabled = !this.project || !this.canWrite || this.project.ownerId !== this.data.user.id && this.data.user.role !== "admin";
      this.q("#new-conversation").disabled = !this.project || !this.canWrite;
      for (const view of ["knowledge", "releases"]) {
        const nav = this.q(`[data-view="${view}"]`);
        nav.querySelector(".dot-badge")?.remove();
        const count = view === "knowledge" ? this.data.memories.filter((item) => item.projectId === this.projectId && item.status === "candidate").length : this.data.runs.filter((item) => item.projectId === this.projectId && item.status === "awaiting_release").length;
        if (count) {
          const badge = this.el("span", "dot-badge", String(count));
          badge.setAttribute("aria-label", this.t`${count} elementi in attesa`);
          nav.append(badge);
        }
      }
      this.syncView();
      this.renderConnection();
      this.renderHost();
      this.renderFleet();
      this.renderHistory();
      this.renderTeam();
      this.renderActivity();
      this.updateComposer();
      this.renderAttachments();
      this.renderMessages();
      this.renderPage();
      this.modelPickerRender?.();
      this.workbench.update(this.data, this.project, this.view, this.conversationId);
      this.syncEditorWorkspace();
    }
    syncEditorWorkspace() {
      if (!this.editorWorkspaceEnabled || !this.data || this.data.user.id === "guest") return;
      const key = JSON.stringify([
        this.host?.machine,
        this.host?.folders,
        this.host?.activeFolder,
        this.host?.trusted,
        this.data.executionContexts?.map((context) => [context.projectId, context.target?.id, context.directory])
      ]);
      if (key === this.editorLookup?.key) return;
      const lookup = { key, pending: true };
      this.editorLookup = lookup;
      if (this.host?.trusted === false) {
        lookup.pending = false;
        this.updateComposer();
        return;
      }
      void this.api.request("POST", "/api/workbench/editor", { editor: null }).then((result) => {
        if (this.disposed || this.editorLookup !== lookup) return;
        lookup.projectId = result.projectId;
      }).catch(() => {
      }).finally(() => {
        if (this.disposed || this.editorLookup !== lookup) return;
        lookup.pending = false;
        this.renderNativeStart();
        this.renderHost();
        this.updateComposer();
        this.modelPickerRender?.();
        if (this.view === "workspace") this.renderPage();
      });
    }
    useEditorProject(projectId) {
      const select = this.q("#project-select");
      select.value = projectId;
      if (select.value !== projectId) return;
      const changed = this.document.createEvent("Event");
      changed.initEvent("change", true, false);
      select.dispatchEvent(changed);
    }
    async openEditorProject(create = false) {
      const epoch = this.identityEpoch;
      const { dialog, body } = this.modal(create ? this.english ? "New project" : "Nuovo progetto" : this.english ? "Project for this workspace" : "Progetto per questo workspace", "");
      const current = () => !this.disposed && epoch === this.identityEpoch && dialog.open;
      const discover = () => this.api.request("POST", "/api/workbench/editor", { editor: null, discover: true });
      let found;
      try {
        if (!create) {
          const waiting = this.el("p", "fine-print", this.english ? "Finding project\u2026" : "Ricerca del progetto\u2026");
          waiting.setAttribute("role", "status");
          body.append(waiting);
          found = await discover();
          if (!current()) return;
          if (found.projectId) {
            dialog.close();
            this.useEditorProject(found.projectId);
            return;
          }
          body.replaceChildren();
        }
        const location = found?.editor?.path ?? this.host?.activeFolder ?? this.host?.folders?.[0]?.path;
        if (location) body.append(this.el("code", "native-binding-path", location));
        const form = this.el("form");
        const name = this.input("text", create ? "" : location?.split("/").filter(Boolean).at(-1)?.slice(0, 100) ?? "");
        name.required = true;
        name.maxLength = 100;
        const submit = this.el("button", "button primary full", this.english ? "Create project" : "Crea progetto");
        submit.type = "submit";
        const error = this.el("p", "form-error");
        error.hidden = true;
        let saved;
        form.append(this.field(this.english ? "Project name" : "Nome del progetto", name), error, submit);
        body.append(form);
        name.focus();
        const observed = found?.editor;
        const binding = this.operator && observed ? found?.binding : void 0;
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          void this.formAction(submit, error, async () => {
            if (!name.value.trim()) throw new Error(this.english ? "Enter a project name." : "Inserisci il nome del progetto.");
            if (!current()) return;
            const checkFolder = async () => {
              const folder = await this.api.editorFolder?.(false);
              if (!current() || !folder || folder.path !== observed?.path || folder.machineIdentity !== observed.machineIdentity)
                throw new Error(this.english ? "The open folder changed. Reopen this action from the current folder." : "La cartella aperta \xE8 cambiata. Ripeti l\u2019azione dalla cartella corrente.");
            };
            if (binding) await checkFolder();
            saved ??= await this.api.request("POST", "/api/projects", { name: name.value.trim() });
            name.disabled = true;
            if (binding) {
              const base = `/api/projects/${encodeURIComponent(saved.id)}/workspace`;
              await checkFolder();
              const preview = await this.api.request(
                "POST",
                base + "/preview",
                { serverId: binding.serverId, path: binding.path, editor: observed }
              );
              await checkFolder();
              saved = await this.api.request("POST", base + "/bind", { previewId: preview.id });
            }
            await this.loading;
            await this.refresh();
            if (current()) {
              dialog.close();
              this.useEditorProject(saved.id);
              this.root.querySelector("#native-start-title")?.focus({ preventScroll: true });
            }
          });
        });
      } catch (error) {
        if (current()) body.replaceChildren(this.el("p", "form-error", this.errorMessage(error)));
      }
    }
    renderHost() {
      const context = this.q("#host-context");
      context.hidden = !this.host;
      context.removeAttribute("title");
      if (this.host) {
        const folders = this.host.folders?.map((folder) => (folder.scheme === "file" || folder.scheme === "vscode-remote" ? "" : folder.scheme + ": ") + folder.path).join(" \xB7 ") || this.host.workspace;
        const label = `VS Code \xB7 ${this.host.machine || this.host.host}${folders ? " \xB7 " + (this.host.activeFolder || folders) : ""}`;
        if (this.editorWorkspaceEnabled) {
          const summary = this.q("#native-context-label");
          summary.textContent = label;
          summary.title = label;
          context.textContent = this.host.trusted === false ? this.english ? "Restricted Mode. Use Manage Workspace Trust in VS Code to enable project work." : "Modalit\xE0 con restrizioni. Usa Gestisci attendibilit\xE0 area di lavoro in VS Code per abilitare il lavoro." : this.editorProjectMatch ? this.english ? "Project linked to this editor folder." : "Progetto associato alla cartella di questo editor." : this.editorLookup?.pending ? this.english ? "Looking for the project on this host\u2026" : "Ricerca del progetto su questo host\u2026" : this.english ? "Requests use the root of this VS Code window." : "Le richieste usano la root di questa finestra di VS Code.";
        } else context.textContent = `VS Code \xB7 Editor: ${this.host.machine || this.host.host}${folders ? " \xB7 " + folders : ""} \xB7 Gateway ${this.host.endpoint}. ` + (this.english ? "Agent execution uses the project server below." : "Gli agenti eseguono sul server configurato nel progetto.");
        context.title = context.textContent;
      }
    }
    renderExecutionLocation() {
      const strip = this.q("#execution-location");
      strip.hidden = !this.project || this.editorWorkspaceEnabled;
      if (strip.hidden || !this.project) {
        strip.replaceChildren();
        delete strip.dataset.executionKey;
        return;
      }
      const context = this.data?.executionContexts?.find((item) => item.projectId === this.projectId);
      const heading = this.english ? "File and commands" : "File e comandi";
      const label = context?.target ? `${heading} \xB7 ${context.target.label} \xB7 ${context.target.kind === "ssh" ? "SSH" : "coordinator"}` : this.workspaceLabel(this.project);
      const key = JSON.stringify([this.projectId, label, context?.directory, this.english]);
      if (strip.dataset.executionKey === key) return;
      strip.dataset.executionKey = key;
      strip.replaceChildren();
      const copy = this.el("div", "execution-copy");
      copy.title = label + (context?.directory ? " \xB7 " + context.directory : "");
      copy.append(this.el("strong", "", label));
      if (context) copy.append(this.el("code", "", context.directory ?? (this.english ? "No execution directory configured" : "Cartella di esecuzione non configurata")));
      strip.append(copy, this.button(this.english ? "Server and directory" : "Server e cartella", () => this.api.native ? this.setView("workspace") : this.projectDialog(this.project, "execution"), { icon: "settings" }));
    }
    renderConnection() {
      const target = this.q("#connection-state");
      target.replaceChildren();
      const dot = this.el("i", `status-dot ${this.connected ? "good" : ""}`);
      target.append(dot, this.document.createTextNode(this.data?.demo ? "DEMO" : this.connected ? "LIVE" : this.t("RICONNESSIONE")));
    }
    renderFleet() {
      const ribbon = this.q("#fleet-ribbon");
      ribbon.replaceChildren();
      if (!this.api.native) {
        const online = this.data?.telemetry.filter((item) => item.status === "online").length ?? 0;
        const summary = this.button(this.t`Cluster · ${online} online`, () => this.setView("infrastructure"), { className: "fleet-compact", icon: "chip" });
        ribbon.append(summary);
      }
      for (const node of this.data?.nodes ?? []) {
        const telemetry = this.data?.telemetry.find((item) => item.nodeId === node.id);
        const gpuAt = telemetry?.metricObservedAt?.gpuPercent ?? telemetry?.observedAt;
        if (telemetry?.status === "online" && telemetry.quality === "measured" && gpuAt && typeof telemetry.gpuPercent === "number" && Number.isFinite(telemetry.gpuPercent)) {
          const history = this.telemetryHistory.get(node.id) ?? [];
          if (!history.length || new Date(history.at(-1).observedAt).getTime() < new Date(gpuAt).getTime()) history.push({ observedAt: gpuAt, gpuPercent: telemetry.gpuPercent });
          if (history.length > 60) history.splice(0, history.length - 60);
          this.telemetryHistory.set(node.id, history);
        }
        const cell2 = this.el("button", "fleet-mini");
        cell2.type = "button";
        cell2.title = this.t`Apri infrastruttura: ${node.label}`;
        const symbol = this.el("span", "fleet-mini-icon");
        symbol.append(this.icon(node.kind === "cloud" ? "cloud" : node.kind === "server" ? "server" : "chip"));
        const copy2 = this.el("div");
        const title = this.el("strong");
        title.append(this.el("i", `status-dot ${statusTone(telemetry?.status ?? "unknown")}`), this.document.createTextNode(node.label));
        const fields = ["gpuPercent", "gpuTempC", "gpuPowerW"];
        const readings = fields.flatMap((field, index) => typeof telemetry?.[field] === "number" ? [this.value(telemetry[field], ["% GPU", "\xB0C", " W"][index])] : []);
        const sampleTimes = fields.flatMap((field) => telemetry?.[field] !== void 0 ? [telemetry.metricObservedAt?.[field] ?? telemetry.observedAt] : []).filter((at) => !!at).sort();
        const archived = telemetry?.status !== "online" || sampleTimes[0] !== telemetry?.observedAt;
        const metrics = this.el("p", "", readings.length ? readings.join(" \xB7 ") : this.labels[telemetry?.status ?? "unknown"]);
        if (archived && readings.length) {
          const last = this.t`Ultima misura: ${this.dateTime(sampleTimes[0] ?? telemetry?.observedAt ?? "")}`;
          metrics.textContent = [this.labels[telemetry?.status ?? "unknown"], ...readings, last].join(" \xB7 ");
          cell2.title += " \xB7 " + last;
        }
        copy2.append(title, metrics);
        cell2.append(symbol, copy2);
        cell2.addEventListener("click", () => {
          this.setView("infrastructure");
          const detail = this.document.getElementById(`cluster-node-${node.id}`);
          detail?.focus();
          detail?.scrollIntoView?.({ block: "nearest" });
        });
        ribbon.append(cell2);
      }
      const active = this.data?.runs.filter((item) => item.mode === "mission" && activeRunStatuses.has(item.status)).length ?? 0;
      const cell = this.el("button", "fleet-mini badged");
      cell.type = "button";
      const copy = this.el("div");
      copy.append(this.el("strong", "", `${active} ${active === 1 ? this.t("missione attiva") : this.t("missioni attive")}`), this.el("p", "", this.t`${this.data?.models.filter((item) => item.enabled).length ?? 0} modelli · ${this.data?.approvals.filter((item) => item.status === "pending").length ?? 0} approvazioni`));
      cell.append(copy);
      cell.addEventListener("click", () => this.runsDialog());
      ribbon.append(cell);
    }
    get threadPageKey() {
      return this.projectId + "\0" + this.q("#history-search").value.trim();
    }
    async loadConversationPage(append = false, refresh = false) {
      if (!this.data || this.data.user.id === "guest" || !this.projectId || !this.api.windowedHistory || !this.data.workbenchFeatures?.conversationPaging || !this.conversationPagingAvailable) return;
      const key = this.threadPageKey, projectId = this.projectId, query = this.q("#history-search").value.trim();
      let page = this.conversationPages.get(key);
      if (page?.loading || !append && page && !refresh || append && page && !page.nextCursor && !page.error) return;
      page ??= { items: [], nextCursor: null, total: 0, loading: false };
      this.conversationPages.set(key, page);
      page.loading = true;
      page.error = void 0;
      const epoch = this.identityEpoch, params = new URLSearchParams({ projectId, limit: "24" });
      if (query) params.set("q", query);
      if (append && page.nextCursor) params.set("cursor", page.nextCursor);
      this.renderHistory(false);
      try {
        const result = await this.api.request("GET", "/api/conversations?" + params);
        if (this.disposed || epoch !== this.identityEpoch || !this.data?.projects.some((item) => item.id === projectId)) return;
        if (!Array.isArray(result.items)) throw new Error(this.english ? "Invalid conversation page." : "Pagina conversazioni non valida.");
        page.items = [...new Map([...append ? page.items : [], ...result.items].map((chat) => [chat.id, chat])).values()];
        page.nextCursor = result.nextCursor ?? null;
        page.total = result.total;
        for (const summary of result.items) {
          const existing = this.data.conversations.find((chat) => chat.id === summary.id);
          if (!existing) this.data.conversations.push(summary);
        }
      } catch (error) {
        if (epoch !== this.identityEpoch) return;
        if (error instanceof ApiError && error.status === 404) this.conversationPagingAvailable = false;
        else page.error = this.errorMessage(error);
      } finally {
        page.loading = false;
        if (!this.disposed && epoch === this.identityEpoch && key === this.threadPageKey) this.renderHistory(false);
      }
    }
    renderHistory(load = true) {
      const query = this.q("#history-search").value.trim().toLocaleLowerCase();
      const paged = this.api.windowedHistory && this.data?.workbenchFeatures?.conversationPaging && this.conversationPagingAvailable && this.data?.user.id !== "guest";
      const page = paged ? this.conversationPages.get(this.threadPageKey) : void 0;
      const local = this.data?.conversations.filter((item) => item.projectId === this.projectId && item.title.toLocaleLowerCase().includes(query)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) ?? [];
      const conversations = page ? page.items.map((item) => this.data?.conversations.find((chat) => chat.id === item.id) ?? item) : local;
      const more = this.q("#older-threads"), total = this.data?.chatArchive?.totals[this.projectId] ?? 0;
      more.hidden = page ? !page.nextCursor && !page.error && !page.loading : total <= this.threadLimit;
      more.disabled = !!page?.loading;
      more.textContent = page?.loading ? this.english ? "Loading\u2026" : "Caricamento\u2026" : page?.error ? this.english ? "Retry loading" : "Riprova caricamento" : this.english ? "Load earlier conversations" : "Carica conversazioni precedenti";
      more.title = page?.error ?? "";
      this.conversationHistory.update(
        conversations,
        this.conversationId,
        page?.loading ? this.english ? "Searching your conversations\u2026" : "Ricerca nelle tue conversazioni\u2026" : query ? this.t("Nessuna conversazione trovata.") : this.t("Le conversazioni di questo progetto compariranno qui."),
        (c2) => this.t`${c2.branch ? this.t("Ramo \xB7 ") : ""}${this.relativeTime(c2.updatedAt)} · ${c2.messageWindow?.total ?? c2.messages.length} messaggi`,
        (title) => this.t`Opzioni per “${title}”`
      );
      this.renderMissionNavigation();
      if (load && paged && !page && this.projectId) void this.loadConversationPage();
    }
    renderMissionNavigation() {
      const host = this.q("#mission-navigation"), trail = this.q("#project-trail");
      const project = this.project, run = this.currentRun;
      const label = run?.spec?.releaseProfile?.label ?? project?.releaseProfile?.label;
      trail.replaceChildren();
      trail.hidden = !project || !label && run?.mode !== "mission";
      if (project && !trail.hidden) {
        trail.append(this.el("strong", "", project.name));
        if (label) trail.append(this.el("span", "", label));
        if (run?.mode === "mission") trail.append(this.el("span", "", this.labels[run.status] ?? run.status));
      }
      const opened = new Set([...host.querySelectorAll("details[open]")].map((item) => item.dataset.rc));
      const focused = host.contains(this.document.activeElement) ? this.document.activeElement?.dataset.runId : void 0;
      const hadGroups = host.childElementCount > 0;
      host.replaceChildren();
      const missions = this.data?.runs.filter((item) => item.projectId === this.projectId && item.mode === "mission").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 24) ?? [];
      host.hidden = !missions.length;
      if (!missions.length) return;
      host.append(this.el("h3", "", this.english ? "RELEASES & MISSIONS" : "RC E MISSIONI"));
      const groups2 = /* @__PURE__ */ new Map();
      for (const mission of missions) {
        const label2 = mission.spec?.releaseProfile?.label ?? (this.english ? "No release candidate" : "Senza RC");
        groups2.set(label2, [...groups2.get(label2) ?? [], mission]);
      }
      for (const [label2, items] of groups2) {
        const group = this.el("details", "mission-group");
        group.dataset.rc = label2;
        group.open = opened.has(label2) || !hadGroups || items.some((item) => item.id === run?.id);
        group.append(this.el("summary", "", `${label2} \xB7 ${items.length}`));
        for (const mission of items) {
          const button = this.button("", () => this.openRun(mission, "control"), { className: "mission-link", title: mission.goal });
          button.dataset.runId = mission.id;
          button.setAttribute("aria-current", String(mission.id === run?.id));
          button.append(this.el("i", `status-dot ${statusTone(mission.status)}`), this.el("span", "", mission.goal));
          group.append(button);
        }
        host.append(group);
      }
      if (focused) [...host.querySelectorAll("[data-run-id]")].find((item) => item.dataset.runId === focused)?.focus({ preventScroll: true });
    }
    forgetConversation(conversation) {
      this.messageHistory.forget(conversation.id);
      for (const page of this.conversationPages.values()) page.items = page.items.filter((item) => item.id !== conversation.id);
      const key = conversation.projectId + "/" + conversation.id;
      this.routingOverrides.delete(key);
      this.drafts.delete(key);
      if (this.draftTimerKey === key) {
        clearTimeout(this.draftTimer);
        this.draftTimer = void 0;
        this.draftTimerKey = void 0;
      }
      this.draftConflicts.delete(key);
      this.draftSync?.forget(key);
      if (this.deliveryState?.conversationId === conversation.id) this.deliveryState = void 0;
    }
    restoreAfterRemoval(deletedId) {
      this.runId = "";
      this.taskId = "";
      this.journeyEventId = void 0;
      this.restoreDraft();
      const hash = new URLSearchParams(this.win.location.hash.slice(1));
      if (hash.get("conversation") === deletedId) {
        hash.delete("run");
        hash.delete("task");
        if (this.conversationId) hash.set("conversation", this.conversationId);
        else hash.delete("conversation");
        this.win.history.replaceState(this.win.history.state, "", "#" + hash);
      }
      this.savePosition();
    }
    conversationOptions(conversation) {
      const epoch = this.identityEpoch;
      const { dialog, body } = this.modal(this.t("Opzioni conversazione"), conversation.title, "conversation-options-dialog");
      dialog.dataset.managedConversation = conversation.id;
      const canManage = this.canWrite && this.data?.user.id === conversation.ownerId;
      const path = "/api/conversations/" + encodeURIComponent(conversation.id);
      const latest = () => this.data?.conversations.find((item) => item.id === conversation.id);
      const error = this.el("p", "form-error");
      error.setAttribute("role", "alert");
      error.hidden = true;
      let deleted = false;
      dialog.addEventListener("close", () => {
        if (this.identityEpoch !== epoch || this.disposed || this.projectId !== conversation.projectId) return;
        if (!this.conversationHistory.focus(deleted || !latest() ? this.conversationId : conversation.id, !deleted && !!latest())) this.q("#history-search").focus();
      });
      const cancel = () => this.button(this.t("Annulla"), () => dialog.close(), { className: "button subtle" });
      const rename = () => {
        const original = latest();
        if (!original) {
          dialog.close();
          return;
        }
        const form = this.el("form"), input = this.input("text", original.title);
        input.maxLength = 200;
        input.required = true;
        const save = this.el("button", "button primary", this.t("Salva titolo"));
        save.type = "submit";
        save.disabled = true;
        input.addEventListener("input", () => {
          save.disabled = !input.value.trim() || input.value.trim() === original.title;
        });
        const actions2 = this.el("div", "dialog-actions");
        actions2.append(cancel(), save);
        form.append(this.field(this.t("Titolo della conversazione"), input), error, actions2);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          if (save.disabled) return;
          void this.formAction(save, error, async () => {
            const changed = await this.api.request("PATCH", path, { title: input.value.trim(), expectedTitle: original.title });
            if (this.disposed || this.identityEpoch !== epoch) return;
            const current = latest();
            if (current) current.title = changed.title;
            this.render();
            dialog.close();
            this.toast(this.t("Titolo aggiornato."));
            await this.loading;
            await this.refresh();
          });
        });
        body.replaceChildren(form);
        input.focus();
        input.select();
      };
      const deletion = () => {
        const actions2 = this.el("div", "dialog-actions"), back = cancel();
        const confirm = this.button(this.t("Conferma eliminazione"), () => this.formAction(confirm, error, async () => {
          await this.api.request("DELETE", path);
          await this.loading;
          if (this.disposed || this.identityEpoch !== epoch || !this.data) return;
          deleted = true;
          const selected = this.conversationId === conversation.id;
          this.forgetConversation(conversation);
          this.data.conversations = this.data.conversations.filter((c2) => c2.id !== conversation.id);
          if (selected) {
            this.chooseConversation();
            this.restoreAfterRemoval(conversation.id);
          }
          this.render();
          dialog.close();
          this.toast(this.t("Conversazione eliminata."));
          await this.refresh();
        }), { className: "button danger" });
        actions2.append(back, confirm);
        body.replaceChildren(
          this.el("h3", "", this.t("Eliminare questa conversazione?")),
          this.el("p", "fine-print", this.t("Eliminerai definitivamente i messaggi e la bozza di questo thread. Le missioni, i file, le prove e i rami gi\xE0 creati restano nel progetto.")),
          error,
          actions2
        );
        if (this.data?.workbenchFeatures?.projectJourney) body.insertBefore(this.el("p", "fine-print", this.english ? "The shared handoff and discussion notes on this thread will also be withdrawn." : "Verranno ritirati anche il passaggio condiviso e le note della discussione su questo thread."), actions2);
        back.focus();
      };
      const actions = this.el("div", "history-command-list");
      if (canManage && this.project && this.data?.workbenchFeatures?.projectJourney) {
        const project = this.project;
        actions.append(this.button(this.english ? "Share a handoff" : "Condividi un passaggio", () => {
          dialog.close();
          void this.editHandoff(project, conversation);
        }, { icon: "people" }));
      }
      if (canManage && this.data?.workbenchFeatures?.conversationRename) actions.append(this.button(this.t("Rinomina"), rename, { icon: "edit" }));
      actions.append(this.button(this.t("Esporta conversazione"), async () => {
        const c2 = latest();
        if (c2) await this.downloadJson(safeFilename(c2.title) + ".json", c2);
      }, { icon: "download" }));
      if (canManage) {
        const busy = this.data?.runs.some((r) => r.conversationId === conversation.id && !closedRunStatuses.has(r.status));
        const remove = this.button(this.t("Elimina conversazione"), deletion, { icon: "trash", className: "button danger", disabled: busy });
        actions.append(remove);
        if (busy) actions.append(this.el("p", "fine-print", this.t("Concludi le attivit\xE0 aperte prima di eliminare il thread.")));
      }
      const first = conversation.messages.find((m) => m.role === "user")?.text.trim();
      const prefix = conversation.title.replace(/(?:…|\.{3})$/u, "").trim();
      if (first && prefix && first.length > prefix.length && first.replace(/\s+/gu, " ").startsWith(prefix.replace(/\s+/gu, " "))) {
        const preview = this.el("details", "history-first-message");
        preview.append(this.el("summary", "", this.t("Primo messaggio")), this.el("p", "", first));
        body.append(preview);
      }
      body.append(actions);
    }
    async readPage(chat) {
      const current = await this.messageHistory.read(chat);
      if (current && this.conversation === current) this.messageLimit = Math.max(this.messageLimit, current.messages.length);
    }
    async expandChat(chat) {
      try {
        const current = await this.messageHistory.read(chat);
        if (current && this.conversation === current) {
          this.messageLimit = Math.max(this.messageLimit, current.messages.length);
          this.renderMessages();
        }
      } catch {
      }
    }
    async fullChat(chat) {
      const epoch = this.identityEpoch, owner = this.data?.user.id;
      const full = structuredClone(chat);
      while (full.messageWindow?.before) {
        const before = full.messageWindow.before;
        const page = await this.api.request("GET", "/api/conversations/" + encodeURIComponent(chat.id) + "/window?before=" + before);
        if (this.disposed || epoch !== this.identityEpoch || this.data?.user.id !== owner || !this.data?.conversations.some((c2) => c2.id === chat.id) || (page.historyRevision ?? 0) !== (full.historyRevision ?? 0) || !page.messageWindow || page.messageWindow.before >= before) throw new Error(this.t("Conversazione non disponibile."));
        full.messages = [...page.messages, ...full.messages];
        full.messageWindow.before = page.messageWindow.before;
      }
      delete full.messageWindow;
      return full;
    }
    renderMessages() {
      const messages2 = this.q("#messages");
      const conversation = this.conversation, historyRevision = conversation?.historyRevision ?? 0;
      const changed = this.renderedConversationId !== this.conversationId || this.renderedHistoryRevision !== historyRevision;
      const scrollAtBottom = changed || messages2.scrollHeight - messages2.scrollTop - messages2.clientHeight < 100;
      this.renderedConversationId = this.conversationId;
      this.renderedHistoryRevision = historyRevision;
      const previousScrollTop = messages2.scrollTop;
      const viewportTop = messages2.getBoundingClientRect().top;
      const anchor = Array.from(messages2.querySelectorAll("[data-message-id]")).find((node) => node.getBoundingClientRect().bottom > viewportTop);
      const anchorTop = anchor?.getBoundingClientRect().top;
      if (changed) this.renderedMessages.clear();
      const next = [];
      this.q("#conversation-subtitle").textContent = conversation?.title ?? this.t("Nuova conversazione");
      this.q("#branch-thread").hidden = !conversation?.messages.length || !this.canWrite;
      this.q("#open-journey").hidden = !this.project;
      const people = this.q("#add-developer");
      people.hidden = !this.project || !this.data?.workbenchFeatures?.projectDevelopers;
      people.textContent = this.managesProject ? this.english ? "Add developer" : "Aggiungi developer" : this.english ? "Project team" : "Team del progetto";
      if (conversation?.journeySourceThreadId && this.data?.workbenchFeatures?.projectJourney) next.push(
        this.button(this.english ? "Open shared project discussion" : "Apri discussione condivisa del progetto", () => this.openProjectJourney(conversation.journeySourceThreadId), { className: "text-button branch-origin", icon: "people" })
      );
      if (conversation?.branch) {
        const parent = this.data?.conversations.find((item) => item.id === conversation.branch?.conversationId);
        if (parent) next.push(this.button(this.t`Origine del ramo · ${parent.title}`, async () => {
          const complete = parent.messageWindow?.before ? await this.fullChat(parent) : parent;
          if (this.conversation !== conversation || !this.data?.conversations.includes(parent)) return;
          parent.messages = complete.messages;
          if (parent.messageWindow) parent.messageWindow.before = 0;
          const index = parent.messages.findIndex((message) => message.id === conversation.branch?.messageId);
          this.messageLimit = Math.max(80, parent.messages.length - index);
          this.selectConversation(parent);
          const origin = Array.from(messages2.querySelectorAll("[data-message-id]")).find((item) => item.dataset.messageId === conversation.branch?.messageId);
          if (origin) {
            origin.tabIndex = -1;
            origin.focus();
            origin.scrollIntoView?.({ block: "center" });
          }
        }, { className: "text-button branch-origin", icon: "layers" }));
      }
      if (conversation?.messageWindow?.before && !conversation.messages.length) {
        if (this.messageHistory.failed(conversation.id)) next.push(this.button(this.english ? "Retry loading messages" : "Riprova a caricare i messaggi", () => this.expandChat(conversation)));
        else {
          next.push(this.info(this.english ? "Loading messages\u2026" : "Caricamento messaggi\u2026"));
          void this.expandChat(conversation);
        }
      } else if (!conversation?.messages.length) {
        const welcome = this.el("div", "welcome");
        welcome.append(this.el("h2", "", this.project?.name ?? this.t("Il tuo primo progetto")));
        welcome.append(this.el("p", "", this.project ? this.t("Scrivi una domanda o descrivi il lavoro da fare.") : this.t("Riunisci conversazioni, fonti e missioni in un progetto.")));
        const starters = this.el("div", "welcome-grid");
        for (const entry of [{ title: this.t("Costruiamo una funzionalit\xE0"), text: this.t("Definisci il risultato e i criteri di verifica."), icon: "code", prompt: this.t("Voglio realizzare una nuova funzionalit\xE0 in questo progetto. Aiutami a definire il risultato, poi organizza sviluppo e verifica.") }, { title: this.t("Analizziamo il progetto"), text: this.t("Comprendi il codice, trova ci\xF2 che manca."), icon: "layers", prompt: this.t("Analizza questo progetto: individua architettura, problemi e interventi prioritari. Presentami un piano verificabile.") }, { title: this.t("Risolviamo un problema"), text: this.t("Diagnosi, correzione e test di regressione."), icon: "activity", prompt: this.t("Aiutami a diagnosticare e risolvere questo problema. Prima cerca la causa, poi prepara una correzione con una verifica riproducibile.") }, { title: this.t("Prepariamo una consegna"), text: this.t("Revisione, evidenze e rilascio controllato."), icon: "rocket", prompt: this.t("Controlla cosa manca per consegnare questo progetto. Verifica il lavoro ed evidenzia ci\xF2 che blocca il rilascio.") }]) {
          if (!this.project || !this.routeId || !this.operator || !this.project.targetId || !this.project.verifyRecipeIds.length) break;
          const button = this.el("button", "starter");
          button.type = "button";
          const copy = this.el("span");
          copy.append(this.el("strong", "", entry.title), this.el("small", "", entry.text));
          button.append(this.icon(entry.icon), copy);
          button.addEventListener("click", () => {
            this.q("#message-input").value = entry.prompt;
            this.q("#message-input").focus();
            this.updateComposer();
          });
          starters.append(button);
        }
        welcome.append(starters);
        if (!this.project) welcome.append(this.button(this.t("Crea il primo progetto"), () => this.projectDialog(), { className: "button primary", icon: "plus", disabled: !this.canWrite }));
        next.push(welcome);
      } else {
        if (conversation.messageWindow?.before) next.push(this.button(this.english ? "Load earlier messages" : "Carica messaggi precedenti", () => this.expandChat(conversation), { className: "history-more" }));
        if (conversation.messages.length > this.messageLimit) next.push(this.button(this.t`Mostra ${Math.min(80, conversation.messages.length - this.messageLimit)} messaggi precedenti`, () => {
          this.messageLimit += 80;
          this.renderMessages();
        }, { className: "history-more" }));
        for (const message of conversation.messages.slice(-this.messageLimit)) {
          const route = this.route(message.routeId), run = this.data?.runs.find((item) => item.id === message.runId);
          const key = JSON.stringify([
            message,
            this.document.documentElement.lang,
            this.canWrite,
            this.data?.workbenchFeatures?.projectJourney,
            this.data?.workbenchFeatures?.messageEditing,
            route?.label,
            this.account(route?.accountId)?.label,
            inferenceOrigin(this.provider(route?.providerId)),
            run?.sourceMessageId,
            run?.mode,
            run?.status,
            run?.error,
            run?.error && !!this.activeChat,
            message.attachmentIds?.map((id) => this.data?.artifacts.find((item) => item.id === id))
          ]);
          let rendered = this.renderedMessages.get(message.id);
          if (!rendered || rendered.key !== key) {
            rendered = { key, element: this.messageElement(message) };
            this.renderedMessages.set(message.id, rendered);
          }
          next.push(rendered.element);
        }
        const deliveries = !changed && messages2.querySelector(".thread-deliveries");
        if (deliveries) next.push(deliveries);
      }
      const retained = new Set(next);
      for (const child of Array.from(messages2.children)) if (!retained.has(child)) child.remove();
      let cursor = messages2.firstElementChild;
      for (const child of next) {
        if (child !== cursor) messages2.insertBefore(child, cursor);
        cursor = child.nextElementSibling;
      }
      for (const [id, item] of this.renderedMessages) if (!retained.has(item.element)) this.renderedMessages.delete(id);
      if (conversation?.messages.length) this.appendThreadDeliveries(messages2, conversation, changed);
      if (scrollAtBottom) messages2.scrollTop = messages2.scrollHeight;
      else if (anchor?.isConnected && anchorTop !== void 0) messages2.scrollTop = previousScrollTop + anchor.getBoundingClientRect().top - anchorTop;
      else messages2.scrollTop = previousScrollTop;
    }
    appendThreadDeliveries(messages2, conversation, changed) {
      if (!this.data || this.data.user.id === "guest") return;
      if (changed) this.deliveriesExpanded = false;
      const artifacts = this.data.artifacts.filter((file) => file.projectId === conversation.projectId);
      const key = JSON.stringify([this.data.user.id, conversation.id, conversation.historyRevision, conversation.updatedAt, artifacts.map((file) => file.id)]);
      const previous = messages2.querySelector(".thread-deliveries");
      if (!changed && previous && previous.dataset.language === this.document.documentElement.lang && this.deliveryState?.key === key) return;
      previous?.remove();
      const panel = this.el("section", "thread-deliveries");
      panel.dataset.language = this.document.documentElement.lang;
      panel.hidden = true;
      panel.setAttribute("aria-label", this.t("File consegnati"));
      messages2.append(panel);
      if (this.deliveryState?.key === key) {
        this.showThreadDeliveries(panel, this.deliveryState);
        return;
      }
      const state = { key, conversationId: conversation.id };
      this.deliveryState = state;
      const epoch = this.identityEpoch;
      void this.api.request("GET", `/api/conversations/${encodeURIComponent(conversation.id)}/deliveries`).then((manifest) => {
        if (manifest.conversationId !== conversation.id || !Array.isArray(manifest.files)) throw new Error(this.t("Elenco delle consegne non disponibile."));
        state.manifest = manifest;
      }).catch((error) => {
        state.error = this.errorMessage(error);
      }).finally(() => {
        if (this.disposed || epoch !== this.identityEpoch || this.deliveryState !== state || this.conversationId !== conversation.id) return;
        const current = messages2.querySelector(".thread-deliveries");
        if (!current) return;
        const atBottom = messages2.scrollHeight - messages2.scrollTop - messages2.clientHeight < 100;
        this.showThreadDeliveries(current, state);
        if (atBottom) messages2.scrollTop = messages2.scrollHeight;
      });
    }
    showThreadDeliveries(panel, state) {
      panel.replaceChildren();
      const manifest = state.manifest;
      if (state.error) {
        panel.hidden = false;
        panel.append(this.el("span", "fine-print", this.t("Elenco delle consegne non disponibile.")), this.button(this.t("Riprova"), () => {
          this.deliveryState = void 0;
          this.renderMessages();
        }, { className: "text-button", title: state.error }));
        return;
      }
      if (!manifest || !manifest.files.length && !manifest.unavailableCount) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
      const head = this.el("div", "delivery-head");
      const heading = this.el("h3", "", this.t("File consegnati"));
      heading.append(this.el("span", "delivery-count", String(manifest.files.length)));
      head.append(heading);
      if (manifest.files.length) {
        head.append(this.button(this.t("Scarica tutto (.zip)"), async () => {
          const url = `/api/conversations/${encodeURIComponent(state.conversationId)}/deliveries/download?revision=${manifest.revision}`;
          try {
            await this.saveDownload(url, safeFilename(this.conversation?.title ?? "yed1z") + ".zip");
          } catch (error) {
            if (error instanceof ApiError && error.status === 409 && this.deliveryState === state) {
              this.deliveryState = void 0;
              this.renderMessages();
            }
            throw error;
          }
        }, { className: "button small subtle", icon: "download" }));
      }
      panel.append(head);
      const list = this.el("ul", "delivery-files");
      for (const file of manifest.files) {
        const item = this.el("li");
        const copy = this.el("div", "delivery-file");
        copy.append(this.el("code", "", file.path));
        const meta = [this.bytes(file.bytes), file.source === "operator" ? this.t("Consegna operatore") : this.t("Missione"), this.time(file.createdAt)].join(" \xB7 ");
        copy.append(this.el("small", "", meta));
        if (file.archivePath !== file.path) copy.append(this.el("small", "delivery-archive-path", this.t`Nello ZIP: ${file.archivePath}`));
        const download = this.button("", () => this.saveDownload(`/api/artifacts/${encodeURIComponent(file.artifactId)}/download`, file.path.split("/").pop()), {
          className: "icon-button",
          icon: "download",
          title: this.t`Scarica ${file.archivePath}`
        });
        item.title = "SHA-256 " + file.sha256;
        item.append(copy, download);
        list.append(item);
      }
      if (manifest.files.length > 8) {
        const details = this.el("details");
        details.open = this.deliveriesExpanded;
        const summary = this.el("summary", "", this.t`Mostra elenco (${manifest.files.length})`);
        details.append(summary, list);
        details.addEventListener("toggle", () => {
          if (details.isConnected) this.deliveriesExpanded = details.open;
        });
        panel.append(details);
      } else if (manifest.files.length) panel.append(list);
      if (manifest.unavailableCount) panel.append(this.el("p", "fine-print", this.t`File non più disponibili: ${manifest.unavailableCount}`));
    }
    async saveDownload(url, name) {
      if (!this.api.downloadFile) throw new Error(this.t("Download non disponibile in questo client."));
      await this.api.downloadFile(url, downloadFilename(name));
    }
    messageElement(message) {
      const route = this.route(message.routeId), project = this.project, chat = this.conversation;
      const run = this.data?.runs.find((item) => item.id === message.runId);
      const original = chat?.messages.find((m) => m.role === "user" && m.runId === message.runId);
      const recover = original && this.canWrite && !this.activeChat ? () => this.recoverChatRequest(original) : void 0;
      const share = project && chat && chat.ownerId === this.data?.user.id && this.canWrite && this.data?.workbenchFeatures?.projectJourney && message.text && message.status !== "streaming" && message.role !== "system" ? () => this.shareMessage(project, chat, message) : void 0;
      const edit = this.canWrite && this.data?.workbenchFeatures?.messageEditing && chat && chat.ownerId === this.data.user.id && message.role === "user" && (!run?.sourceMessageId || run.sourceMessageId === message.id) ? () => this.editMessage(message.id) : void 0;
      return renderMessage(message, {
        ...this.viewControls(),
        modelLabel: route?.label,
        accountLabel: this.account(route?.accountId)?.label,
        inferenceBadge: route && message.role === "assistant" && message.source !== "service" ? this.inferenceBadge(inferenceOrigin(this.provider(route.providerId))) : void 0,
        artifacts: this.data?.artifacts ?? [],
        run,
        labels: this.labels,
        downloadArtifact: this.downloadArtifact.bind(this),
        openArtifact: this.openArtifact.bind(this),
        openRun: (run2) => this.openRun(this.data?.runs.find((item) => item.id === run2.id) ?? run2, "control"),
        share,
        recover,
        edit
      });
    }
    editMessage(messageId) {
      const chat = this.conversation;
      const message = chat?.messages.find((item) => item.id === messageId && item.role === "user");
      const last = chat?.messages.at(-1);
      if (!chat || !message || !last || chat.ownerId !== this.data?.user.id || !this.canWrite) return;
      const epoch = this.identityEpoch;
      const { dialog, body } = this.modal(this.english ? "Edit message" : "Modifica messaggio", this.english ? "The conversation continues from this message. Later messages leave the chat. Any work already done stays in the project." : "La conversazione riparte da qui. I messaggi successivi escono dalla chat. Il lavoro gi\xE0 eseguito resta nel progetto.", "message-rewrite-dialog");
      const form = this.el("form");
      const text = this.el("textarea");
      text.rows = 7;
      text.required = true;
      text.value = message.text;
      text.maxLength = conversationMessageChars(this.automaticModel ? void 0 : this.route(this.routeId)?.contextWindow);
      const error = this.el("p", "form-error");
      error.hidden = true;
      const save = this.el("button", "button primary", this.english ? "Save and resend" : "Salva e reinvia");
      save.type = "submit";
      const actions = this.el("div", "dialog-actions");
      actions.append(this.button(this.t("Annulla"), () => dialog.close(), { className: "button subtle" }), save);
      const validText = () => !!text.value.trim() && text.value !== message.text;
      const syncSubmit = () => {
        save.disabled = !validText() || this.sending;
      };
      text.addEventListener("input", syncSubmit);
      form.append(this.field(this.english ? "Your message" : "Il tuo messaggio", text), error, actions);
      body.append(form);
      syncSubmit();
      text.focus();
      const stillViewing = () => !this.disposed && epoch === this.identityEpoch && this.conversationId === chat.id && this.projectId === chat.projectId;
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!validText() || this.sending || !stillViewing()) return;
        void this.formAction(save, error, async () => {
          const selected = this.q("#mode-select").value;
          const mode = selected === "steer" ? "auto" : selected;
          const attachmentCount = message.attachmentIds?.filter((id) => this.data?.artifacts.some((artifact) => artifact.id === id)).length;
          const intent = classifyRequest(text.value, { mode, attachmentCount });
          if (this.activeChat || this.activeMission) throw new Error(this.english ? "Finish the open activity before replacing this part of the chat." : "Concludi le attivit\xE0 aperte prima di sostituire questa parte della chat.");
          const blocker = this.composerBlocker(intent, false, text.value.length);
          if (blocker) throw new Error(blocker.text);
          const approval = this.nextApproval;
          text.readOnly = true;
          this.sending = true;
          this.updateComposer();
          try {
            const workspaceIsolation = intent.mode === "mission" ? this.nextWorkspaceIsolation : void 0;
            const run = await this.api.request("POST", `/api/conversations/${encodeURIComponent(chat.id)}/rewrite`, {
              ...this.turnSettings(intent.mode === "mission"),
              text: text.value,
              mode,
              ...workspaceIsolation ? { workspaceIsolation } : {},
              messageId,
              expectedHistoryRevision: chat.historyRevision ?? 0,
              expectedLastMessageId: last.id
            });
            if (run.mode === "mission" && this.nextApproval === approval) this.nextApproval = void 0;
            if (!stillViewing()) return;
            if (intent.mode === "mission") this.nextWorkspaceIsolation = void 0;
            this.customParallel = false;
            this.runId = run.id;
            this.taskId = "";
            dialog.close();
            void this.savePosition();
            await this.loading;
            await this.refresh();
            if (stillViewing()) this.q("#message-input").focus();
          } finally {
            text.readOnly = false;
            if (!this.disposed && epoch === this.identityEpoch) {
              this.sending = false;
              this.updateComposer();
            }
          }
        }).finally(syncSubmit);
      });
    }
    recoverChatRequest(original) {
      const input = this.q("#message-input");
      const restore = () => {
        input.value = original.text;
        this.selectedAttachments = (original.attachmentIds ?? []).flatMap((id) => this.data?.artifacts.find((a) => a.id === id) ?? []);
        input.dispatchEvent(new this.document.defaultView.Event("input", { bubbles: true }));
        this.renderAttachments();
        this.modelDialog();
      };
      if (input.value.trim() || this.selectedAttachments.length) {
        const { dialog, body } = this.modal(this.t("Recupera domanda"), this.t("Hai una bozza aperta. Puoi mantenerla o sostituirla con la domanda precedente."));
        body.append(
          this.button(this.t("Mantieni bozza"), () => dialog.close()),
          this.button(this.t("Sostituisci bozza"), () => {
            dialog.close();
            restore();
          }, { className: "button primary" })
        );
      } else {
        restore();
      }
    }
    async changeQueuedChatModel(run) {
      const scope = this.routingKey, epoch = this.identityEpoch;
      const request = this.conversation?.messages.find((message) => message.id === run.sourceMessageId && message.role === "user");
      if (!request || !this.activeChat?.tasks.some((task) => task.status === "queued")) return;
      try {
        await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/cancel`, this.controlRevision(run));
        await this.refresh();
        if (!this.disposed && scope === this.routingKey && epoch === this.identityEpoch) this.recoverChatRequest(request);
      } catch (error) {
        this.showBanner(this.errorMessage(error), true);
      }
    }
    updateComposer() {
      const input = this.q("#message-input");
      const mode = this.q("#mode-select");
      const mission = mode.querySelector('[value="mission"]');
      mission.disabled = !this.operator;
      mission.textContent = this.operator ? this.t("Squadra") : this.t("Squadra \xB7 solo operatori");
      let steer = mode.querySelector('[value="steer"]');
      if (this.activeMission && this.operator && this.activeMission.status !== "deploying" && !this.activeMission.operations?.some((operation) => operation.state === "uncertain")) {
        if (!steer) {
          steer = this.el("option", "", this.t("Istruzione alla squadra"));
          steer.value = "steer";
          mode.append(steer);
        }
      } else if (steer) {
        if (mode.value === "steer") mode.value = "auto";
        steer.remove();
      }
      if (!this.operator) mode.value = "chat";
      const intent = this.requestIntent();
      const service = intent.kind === "service";
      const active = this.activeChat ?? this.activeMission;
      const guide = mode.value === "steer" && !service;
      const route = this.route(this.routeId), provider = this.provider(route?.providerId), availability = this.availability(this.routeId, intent.mode === "chat" && this.routing.strategy === "pinned");
      input.maxLength = guide ? 12e3 : conversationMessageChars(this.automaticModel ? void 0 : route?.contextWindow);
      const blocker = this.composerBlocker(intent, guide);
      const approvalMode = this.q("#approval-mode"), permissions = this.approvalPermissions;
      const approveManually = !permissions.write && !permissions.commands && !permissions.deploy;
      const approveAutomatically = permissions.write && permissions.commands && !permissions.deploy;
      this.q("#approval-control").hidden = !this.operator || !this.project || mode.value === "chat" || guide;
      this.q("#mission-settings").disabled = !this.operator || !this.project || this.sending;
      approvalMode.disabled = this.sending;
      approvalMode.options[0].textContent = this.t("Manuale");
      approvalMode.options[1].textContent = this.t("Automatica");
      approvalMode.options[2].textContent = this.t("Personalizzata");
      approvalMode.options[2].hidden = approveManually || approveAutomatically;
      approvalMode.value = approveManually ? "manual" : approveAutomatically ? "automatic" : "custom";
      approvalMode.title = this.t("Approvazioni per la prossima missione");
      this.q("#approval-label").textContent = this.t("Approvazioni");
      this.q("#approval-mode-hint").textContent = approveManually ? this.t("Ti chiede conferma per modifiche, comandi e rilasci.") : approveAutomatically ? this.t("Per la prossima missione, modifiche e ricette autorizzate partono in automatico. Confermi il rilascio separatamente.") : this.t("La prossima missione usa le autorizzazioni scelte nelle impostazioni.");
      mode.title = this.t("Auto distingue domande e lavoro operativo. Chat risponde direttamente; Squadra pianifica ed esegue.");
      const automatic = this.automaticModel, modelLabel = this.q("#model-label");
      modelLabel.textContent = automatic ? this.t("Modello automatico") : route ? this.routing.strategy === "pinned" ? [route.label, this.account(route.accountId)?.label].filter(Boolean).join(" \xB7 ") : provider ? modelPresentation(route, provider).label : route.label : this.shortcutProvider ? this.t("Seleziona modello") : this.t("Collega un modello");
      const currentOrigin = !automatic && route ? inferenceOrigin(provider) : void 0;
      const badge = this.q("#model-picker").querySelector(".inference-origin");
      if (badge?.dataset.inferenceOrigin !== currentOrigin || badge?.lang !== this.document.documentElement.lang) {
        badge?.remove();
        if (currentOrigin) {
          const indicator = this.inferenceBadge(currentOrigin, true);
          indicator.lang = this.document.documentElement.lang;
          modelLabel.before(indicator);
        }
      }
      this.q("#send").hidden = false;
      this.q("#stop").hidden = !active;
      const sendButton = this.q("#send");
      sendButton.title = guide ? this.t("Invia una nuova istruzione alla squadra") : service ? this.t("Invia al servizio yed1z") : this.t("Invia all\u2019orchestratore");
      sendButton.setAttribute("aria-label", sendButton.title);
      this.q("#send").disabled = this.sending || !this.canWrite || !!blocker || !input.value.trim();
      this.q("#stop").disabled = this.sending;
      this.q("#attach-file").disabled = !this.project || !this.canWrite;
      this.q("#composer-status").textContent = this.sending ? this.t("Richiesta ricevuta, avvio\u2026") : blocker ? "" : service ? this.t("Risposta immediata del servizio \xB7 nessuna inferenza.") : guide ? this.t("Questa istruzione mette in pausa la missione per ripianificare.") : availability?.status === "busy" ? `${availability.reason}${this.routing.strategy === "auto" && this.routing.fallbackRouteIds.length ? this.t(" \xB7 alternative autorizzate attive") : this.t(" \xB7 attesa limitata, annullabile")}` : this.routing.strategy === "pinned" && this.account(route?.accountId)?.status === "cooldown" ? this.t("Quota in attesa") : intent.mode === "mission" ? this.editorWorkspaceEnabled ? this.english ? "Team \xB7 VS Code workspace" : "Squadra \xB7 Workspace VS Code" : this.t`Squadra · Esecuzione su ${this.data?.targets.find((target) => target.id === this.project?.targetId)?.label ?? this.project?.targetId}` : this.activeMission ? this.t("Chat diretta \xB7 la missione continua in parallelo.") : this.t("Chat diretta \xB7 una risposta dal modello selezionato.");
      if (!this.sending && !blocker && !guide && requestsWorkspaceChange(input.value)) {
        if (mode.value === "chat") {
          this.q("#composer-status").textContent = this.operator ? this.english ? "To change files or folders, select Auto or Team." : "Per modificare file o cartelle, seleziona Auto o Squadra." : this.english ? "Changing the workspace requires a project operator." : "Per modificare il workspace serve un operatore del progetto.";
        } else if (!permissions.write) {
          this.q("#composer-status").textContent = this.t("La squadra chieder\xE0 conferma prima di scrivere nel workspace.");
        } else {
          this.q("#composer-status").textContent = this.t("La prossima missione pu\xF2 scrivere nel workspace senza chiederti conferma.");
        }
      }
      if (!this.sending && !blocker && !guide && automatic && !service && intent.mode === "chat" && !this.activeMission) {
        const base = this.route(this.data?.conversationDefaults?.preferredRouteId);
        if (base) this.q("#composer-status").textContent = this.t`Modello di base · ${base.label}`;
      }
      const next = this.q("#composer-next");
      next.hidden = !blocker || this.data?.user.id === "guest";
      if (blocker && next.dataset.blocker !== blocker.text) {
        next.dataset.blocker = blocker.text;
        next.replaceChildren(this.el("span", "", blocker.text));
        if (blocker.action) next.append(this.button(blocker.label, blocker.action, { className: "button small subtle" }));
      }
      this.renderInlineApprovals();
    }
    requestIntent() {
      const selected = this.q("#mode-select").value;
      return classifyRequest(this.q("#message-input").value, { mode: selected === "steer" ? "auto" : selected, attachmentCount: this.selectedAttachments.length });
    }
    needsControlledReviewer(primary) {
      if (!this.data?.workbenchFeatures?.isolatedAntigravityText) return false;
      const reviewer = this.route(this.project?.routes.reviewer || primary.id);
      const source = this.provider(reviewer?.providerId);
      if (!reviewer || source?.kind !== "antigravity") return false;
      const policy = this.routing;
      if (policy.strategy === "pinned") return true;
      return !this.data.models.some((route) => {
        const provider = this.provider(route.providerId);
        const account = this.account(route.accountId);
        if (!provider?.enabled || !account || account.providerId !== provider.id || account.status === "error") return false;
        if (!this.usableRoute(route, false, false) || !this.routeCompatible(route)) return false;
        if ((route.effectiveCapabilities ?? route.capabilities).length && !(route.effectiveCapabilities ?? route.capabilities).includes("chat")) return false;
        return policy.accountSelection === "same-model" ? modelIdentity(route, provider) === modelIdentity(reviewer, source) : policy.fallbackRouteIds.includes(route.id);
      });
    }
    composerBlocker(intent, guide, textLength = this.q("#message-input").value.length) {
      if (this.choosingNativeStart) return { text: this.english ? "Choose a project and conversation." : "Scegli un progetto e una conversazione.", label: "" };
      if (!this.project) return { text: this.t("Crea un progetto per iniziare."), label: this.t("Crea progetto"), action: this.canWrite ? () => this.editorWorkspaceEnabled ? this.openEditorProject() : this.projectDialog() : void 0 };
      const route = this.route(this.routeId);
      if (this.currentRun && this.currentRun.ownerId !== this.data?.user.id && !this.conversation) return { text: this.english ? "This shared mission has a private conversation. Use task discussions or open your own conversation." : "La conversazione di questa missione condivisa \xE8 privata. Usa le discussioni delle attivit\xE0 o apri una tua conversazione.", label: this.t("Nuova conversazione"), action: () => {
        void this.newConversation();
      } };
      const maxChars = guide ? 12e3 : conversationMessageChars(this.automaticModel ? void 0 : route?.contextWindow);
      if (textLength > maxChars)
        return { text: this.t`Il testo supera il limite di ${maxChars.toLocaleString(this.document.documentElement.lang)} caratteri per ${guide ? this.t("questa istruzione") : this.t("il modello selezionato")}.`, label: "" };
      if (this.shortcutProvider) {
        const choices = this.shortcutRoutes(this.shortcutProvider);
        if (!choices.some((choice) => choice.id === this.routeId)) {
          if (choices.length) return { text: this.t("Seleziona un modello per questo collegamento."), label: this.t("Seleziona modello"), action: () => this.modelDialog(void 0, void 0, this.shortcutProvider) };
          return { text: this.t`Nessun modello utilizzabile per ${this.shortcutModel || this.shortcutProvider} in questo progetto. Controlla connessione, accesso e workspace.`, label: this.t("Apri Account e connessioni"), action: () => this.setView("connections", false) };
        }
      }
      if (intent.kind === "service" || guide) return;
      if (this.editorWorkspaceEnabled && this.host?.trusted === false) return {
        text: this.english ? "VS Code is in Restricted Mode. Open Manage Workspace Trust to send messages." : "VS Code \xE8 in modalit\xE0 con restrizioni. Apri Gestisci attendibilit\xE0 area di lavoro per inviare messaggi.",
        label: ""
      };
      if (this.editorWorkspaceEnabled && intent.mode === "mission" && this.host?.folders?.length === 0)
        return { text: this.english ? "Open a workspace in this VS Code window to use filesystem tools." : "Apri un workspace in questa finestra di VS Code per usare gli strumenti sui file.", label: "" };
      if (intent.mode === "chat" && this.activeChat?.phase.startsWith("Attesa modello") && this.activeChat.tasks.some((task) => task.status === "queued")) {
        const active = this.activeChat;
        return { text: active.phase, label: this.t("Annulla attesa e scegli modello"), action: () => {
          void this.changeQueuedChatModel(active);
        } };
      }
      if (this.automaticModel && this.data?.models.some((model) => this.modelOnTeamPicker(model) && this.usableRoute(model))) {
        if (intent.mode === "chat" && this.activeChat) return { text: this.t("Una risposta \xE8 gi\xE0 in corso in questa conversazione."), label: this.t("Mostra attivit\xE0"), action: () => this.openRun(this.activeChat, "control") };
        if (intent.mode === "mission" && this.activeMission) return { text: this.t("In questa conversazione c\u2019\xE8 gi\xE0 una missione aperta."), label: this.t("Apri missione"), action: () => this.openRun(this.activeMission, "control") };
        if (intent.mode === "mission" && !this.editorWorkspaceEnabled && (!this.project.targetId || !this.project.verifyRecipeIds.length)) return { text: this.t("Scegli dove eseguire la missione e quali verifiche eseguire."), label: this.t("Configura workspace e verifiche"), action: () => this.projectDialog(this.project, "execution") };
        return;
      }
      if (this.routeId && (!route || !this.usableRoute(route))) return { text: this.t("Il modello selezionato non \xE8 disponibile in questa conversazione."), label: this.t("Scegli modello"), action: () => this.modelDialog() };
      if (!route || !this.usableRoute(route)) return { text: this.t("Collega un modello per la prima chat. Saluti, aiuto e stato sono gi\xE0 disponibili."), label: this.t("Collega modello"), action: this.canWrite ? () => this.connectionDialog() : void 0 };
      if (intent.mode === "mission" && this.account(route.accountId)?.accessPolicy?.permissions.orchestrate === false) return { text: this.account(route.accountId).accessPolicy.reason, label: this.english ? "Choose an orchestration provider" : "Scegli un provider per la squadra", action: () => this.modelDialog() };
      if (this.account(route.accountId)?.accessPolicy?.permissions.rotate === false && this.routing.strategy !== "pinned") return { text: this.english ? "This personal provider requires a fixed account. Your existing automatic routing preference has been kept." : "Questo provider personale richiede un account fisso. La tua preferenza di routing automatico \xE8 stata conservata.", label: this.english ? "Use fixed account" : "Usa account fisso", action: () => {
        this.routingOverrides.set(this.routingKey, { strategy: "pinned", fallbackRouteIds: [] });
        this.saveDraft();
        this.updateComposer();
      } };
      if (intent.mode === "mission" && this.activeMission) return { text: this.t("In questa conversazione c\u2019\xE8 gi\xE0 una missione aperta."), label: this.t("Apri missione"), action: () => this.openRun(this.activeMission, "control") };
      if (intent.mode === "mission" && !this.editorWorkspaceEnabled && (!this.project.targetId || !this.project.verifyRecipeIds.length)) return { text: !this.project.targetId ? this.t("Scegli dove eseguire la missione.") : this.t("Scegli almeno una verifica per avviare la missione."), label: this.t("Configura workspace e verifiche"), action: () => this.projectDialog(this.project, "execution") };
      if (intent.mode === "mission" && this.needsControlledReviewer(route)) {
        return { text: this.t("La missione richiede un revisore che possa leggere il workspace. Antigravity \xE8 configurato per la chat o lo sviluppo."), label: this.t("Imposta il revisore in Agenti"), action: () => {
          this.setView("agents");
          this.root.querySelector("#agent-pick-reviewer")?.focus();
        } };
      }
      if (intent.mode === "chat" && this.activeChat) return { text: this.t("Una risposta \xE8 gi\xE0 in corso in questa conversazione."), label: this.t("Mostra attivit\xE0"), action: () => this.openRun(this.activeChat, "control") };
      const currentProvider = this.provider(route.providerId);
      const familyIsCompatible = this.routing.accountSelection === "same-model" && currentProvider && this.data?.models.some((other) => {
        const provider = this.provider(other.providerId);
        return provider?.enabled && this.account(other.accountId)?.providerId === provider.id && this.usableRoute(other) && this.routeCompatible(other) && modelIdentity(route, currentProvider) === modelIdentity(other, provider);
      });
      if (!this.routeCompatible(route) && !familyIsCompatible && (this.routing.strategy === "pinned" || !this.routing.fallbackRouteIds.some((id) => {
        const alternative = this.route(id);
        return !!alternative && this.routeCompatible(alternative);
      }))) return { text: this.nativeWorkspaceReason(), label: this.t("Scegli modello"), action: () => this.modelDialog() };
    }
    renderTeam() {
      const run = this.currentRun;
      if (run && run.ownerId !== this.data?.user.id && this.data?.workbenchFeatures?.runGrants) void this.loadRunAccess(run);
      const footer = renderTeamPanel(this.q("#team-body"), this.agentViewControls(), {
        run,
        selectedTaskId: this.taskId,
        width: this.win.innerWidth,
        canWrite: this.canControlRun(run),
        approvals: (this.data?.approvals.filter((item) => item.status === "pending" && item.projectId === this.projectId && (!run || item.runId === run.id)) ?? []).map((item) => this.approvalElement(item)),
        routeLabel: (id) => this.route(id)?.label,
        runAction: this.runAction.bind(this),
        steerDialog: this.steerDialog.bind(this),
        accessDialog: this.data?.workbenchFeatures?.runGrants ? this.runAccessDialog.bind(this) : void 0,
        openReleases: () => this.setView("releases"),
        renderRunOperations: this.renderRunOperations.bind(this),
        selectTask: (id) => {
          this.taskId = id;
          this.taskTab = "output";
          this.renderTeam();
        }
      });
      this.q("#team-footer-left").textContent = footer.left;
      this.q("#team-footer-right").textContent = footer.right;
      this.renderTaskDetail();
    }
    renderTaskDetail(target = this.q("#task-detail"), run = this.currentRun, historical = false) {
      const redraw = () => {
        if (this.view === "journey") this.renderPage();
        else this.renderTeam();
      };
      renderAgentDetail(target, this.agentViewControls(), {
        selectedTaskId: this.taskId,
        tab: this.taskTab,
        historical,
        run,
        project: this.project,
        data: this.data,
        operator: this.canControlRun(run),
        route: this.route.bind(this),
        account: this.account.bind(this),
        progress: this.taskProgress.get(this.taskId),
        events: [...run ? this.runEvents(run.id) : [], ...this.events.filter((item) => item.id === 0)],
        journeyEventId: this.journeyEventId,
        close: () => {
          this.taskId = "";
          redraw();
        },
        selectTab: (tab) => {
          this.taskTab = tab;
          this.renderTaskDetail(target, run, historical);
        },
        contextElement: this.contextElement.bind(this),
        modelDialog: this.modelDialog.bind(this),
        taskAction: this.taskAction.bind(this),
        taskSteerDialog: this.taskSteerDialog.bind(this),
        textDialog: this.textDialog.bind(this),
        openArtifact: this.openArtifact.bind(this),
        discussion: (parent, run2, task) => this.renderTaskDiscussion(parent, run2, task)
      });
    }
    renderTaskDiscussion(parent, run, task) {
      if (!this.data?.workbenchFeatures?.taskMailbox) {
        parent.append(this.el("p", "fine-print", this.english ? "This coordinator does not expose a task mailbox." : "Questo coordinator non espone una mailbox delle attivit\xE0."));
        return;
      }
      const key = [this.identityEpoch, run.id, task.id, this.document.documentElement.lang].join(":");
      let mailbox = this.taskMailboxes.get(key);
      if (!mailbox) {
        const epoch = this.identityEpoch;
        mailbox = createTaskMailbox({
          ui: this.viewControls(),
          api: this.api,
          run,
          task,
          userId: this.data.user.id,
          current: () => !this.disposed && this.identityEpoch === epoch && !!this.data?.projects.some((project) => project.id === run.projectId),
          canSend: () => this.canControlRun(this.data?.runs.find((item) => item.id === run.id)) && !closedRunStatuses.has(this.data?.runs.find((item) => item.id === run.id)?.status ?? run.status),
          revision: () => this.controlRevision(this.data?.runs.find((item) => item.id === run.id))
        });
        this.taskMailboxes.set(key, mailbox);
      }
      parent.append(mailbox.element);
      void mailbox.refresh();
    }
    async loadRunAccess(run) {
      if (!this.data?.workbenchFeatures?.runGrants || this.runAccess.has(run.id) || this.runAccessLoading.has(run.id)) return;
      const epoch = this.identityEpoch;
      this.runAccessLoading.add(run.id);
      try {
        const access = await this.api.request("GET", `/api/runs/${encodeURIComponent(run.id)}/grants`);
        if (this.disposed || epoch !== this.identityEpoch || !this.data?.runs.some((item) => item.id === run.id)) return;
        this.runAccess.set(run.id, access);
        this.renderTeam();
        this.renderInlineApprovals();
        if (this.view === "journey") this.renderPage();
      } catch {
      } finally {
        if (epoch === this.identityEpoch) this.runAccessLoading.delete(run.id);
      }
    }
    runAccessDialog(run) {
      const { dialog, body } = this.modal(this.english ? "Mission access" : "Accesso alla missione", run.goal);
      dialog.dataset.runAccess = run.id;
      const epoch = this.identityEpoch;
      renderRunAccess({
        body,
        ui: this.viewControls(),
        api: this.api,
        run,
        current: () => !this.disposed && dialog.open && epoch === this.identityEpoch && !!this.data?.runs.some((item) => item.id === run.id),
        changed: (access) => {
          this.runAccess.set(run.id, access);
          this.renderTeam();
          this.renderInlineApprovals();
        }
      });
    }
    renderInlineApprovals() {
      const panel = this.q("#inline-approvals");
      const approvals = this.data?.approvals.filter((item) => this.canApproveInComposer(item)) ?? [];
      panel.hidden = !approvals.length;
      const key = JSON.stringify([this.identityEpoch, this.english, approvals.map((item) => item.id)]);
      if (key === this.inlineApprovalKey) return;
      this.inlineApprovalKey = key;
      panel.replaceChildren(...approvals.map((approval) => this.approvalElement(approval, true)));
    }
    canApproveInComposer(approval) {
      if (approval.status !== "pending" || this.view !== "control" || this.choosingNativeStart) return false;
      const run = this.data?.runs.find((run2) => run2.id === approval.runId && run2.projectId === this.projectId && (run2.conversationId === this.conversationId || run2.id === this.runId));
      const capability = ["release", "promotion", "cleanup"].includes(approval.kind) ? "release" : "approve";
      return this.canControlRun(run, capability);
    }
    approvalElement(approval, inline2 = false) {
      const card = this.el("div", inline2 ? "approval-card inline-approval" : "approval-card");
      card.dataset.approvalId = approval.id;
      if (!inline2 && this.canApproveInComposer(approval)) card.dataset.inComposer = "true";
      const detail = this.el("pre", "tool-code", approval.detail);
      if (inline2) {
        const disclosure = this.el("details");
        disclosure.append(this.el("summary", "", approval.title), detail);
        const copy = this.el("div", "inline-approval-copy");
        copy.append(this.el("strong", "", this.t("Serve approvazione")), disclosure);
        card.append(copy);
      } else card.append(this.el("h3", "", approval.title), this.el("p", "", this.t`${approval.kind === "release" ? this.t("Rilascio") : this.t("Azione")} in attesa · scade ${this.relativeTime(approval.expiresAt)}`), detail);
      const buttons = this.el("div", "row");
      for (const approved of [false, true]) buttons.append(this.button(approved ? this.t("Approva") : this.t("Nega"), async () => {
        await this.api.request("POST", `/api/approvals/${encodeURIComponent(approval.id)}`, { approved });
        await this.refresh();
      }, { className: `button small ${approved ? "primary" : "subtle"}`, disabled: !this.canWrite || approval.kind === "release" && !this.operator }));
      card.append(buttons);
      return card;
    }
    taskGraph(run, journey = false) {
      return renderTaskGraph(run, this.agentViewControls(), {
        selectedTaskId: this.taskId,
        width: this.win.innerWidth,
        journey,
        selectTask: (id) => {
          this.taskId = id;
          this.taskTab = "output";
          if (journey) this.renderPage();
          else this.renderTeam();
        }
      });
    }
    progress(percent) {
      const meter = this.el("div", "meter");
      if (percent !== void 0 && Number.isFinite(percent)) {
        const fill = this.el("div", `meter-fill ${percent >= 90 ? "hot" : ""}`);
        fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
        meter.append(fill);
      }
      return meter;
    }
    setView(view, savePosition = true) {
      if (view !== this.view) {
        this.q("#page-view").scrollTop = 0;
        this.manualKey = "";
      }
      if (view !== "journey" && this.view === "journey") {
        this.clearTeamJourney();
        const hash = new URLSearchParams(this.win.location.hash.slice(1));
        if (hash.get("view") === "journey") {
          hash.delete("thread");
          hash.delete("task");
          hash.delete("run");
          hash.delete("conversation");
          hash.set("view", view);
          this.win.history.replaceState(this.win.history.state, "", "#" + hash);
        }
      }
      if (view !== "servers") this.sshPanel = void 0;
      this.view = view;
      this.q("#shell").classList.remove("sidebar-open");
      this.syncNavigation();
      this.syncView();
      this.renderInlineApprovals();
      if (savePosition) this.savePosition();
      this.renderPage();
      this.loadJournalIfVisible();
      if (this.data) this.workbench?.update(this.data, this.project, this.view, this.conversationId);
    }
    syncView() {
      const titles = { control: this.t("Chat e squadra"), journey: this.t("Percorso del progetto"), infrastructure: this.t("Dashboard cluster"), knowledge: this.t("Conoscenza del progetto"), connections: this.t("Account e connessioni"), releases: this.t("Consegne e rilasci"), models: this.t("Catalogo modelli"), agents: this.t("Agenti"), workspace: this.api.native ? this.t("Progetto ed editor") : this.t("Workspace e Git"), servers: this.api.native ? this.t("Progetto ed editor") : this.t("Server SSH"), manual: this.t("Manuale interattivo") };
      this.q("#page-title").textContent = titles[this.view];
      for (const item of this.root.querySelectorAll("[data-view]")) {
        const selected = item.dataset.view === (this.api.native && this.view === "servers" ? "workspace" : this.view);
        item.classList.toggle("active", selected);
        if (selected) item.setAttribute("aria-current", "page");
        else item.removeAttribute("aria-current");
      }
      this.renderNativeStart();
      this.q("#control-view").hidden = this.view !== "control" || this.choosingNativeStart;
      this.q("#page-view").hidden = this.view === "control";
    }
    renderNativeStart() {
      if (!this.api.native) return;
      const pane = this.q("#native-start"), history = this.q("#native-history");
      const active = this.choosingNativeStart && this.view === "control";
      const conversation = active && this.nativeStart === "conversation" && !!this.project;
      pane.hidden = !active;
      this.q("#shell").toggleAttribute("data-native-start", active);
      if (!conversation && pane.contains(history)) {
        this.q(".sidebar-footer").before(history);
        history.setAttribute("role", "tabpanel");
        history.setAttribute("aria-labelledby", "native-tab-conversations");
        history.hidden = this.q("#native-tab-conversations").getAttribute("aria-selected") !== "true";
      }
      if (!active) {
        pane.replaceChildren();
        this.nativeStartKey = "";
        return;
      }
      const projects = this.data.projects;
      const key = JSON.stringify([this.document.documentElement.lang, this.canWrite, conversation ? [this.project?.id, this.project?.name] : [projects.map((p) => [p.id, p.name]), this.editorLookup?.projectId]]);
      if (key === this.nativeStartKey) return;
      const previous = this.nativeStartKey;
      const focus = pane.contains(this.document.activeElement) ? this.document.activeElement : void 0;
      this.nativeStartKey = key;
      const title = this.el("h2", "", conversation ? this.english ? "Choose a conversation" : "Scegli una conversazione" : this.english ? "Choose a project" : "Scegli un progetto");
      title.id = "native-start-title";
      title.tabIndex = -1;
      const inner = this.el("div", "native-start-inner");
      if (conversation) {
        inner.append(this.button(this.english ? "\u2039 Projects" : "\u2039 Progetti", () => {
          this.nativeStart = "project";
          this.syncView();
        }, { className: "text-button native-start-back" }));
      }
      inner.append(title);
      if (conversation) {
        inner.append(this.el("p", "native-start-name", this.project.name));
        if (this.canWrite) inner.append(this.button(this.t("Nuova conversazione"), async () => {
          await this.newConversation();
        }, { className: "button primary", icon: "plus" }));
        history.removeAttribute("role");
        history.removeAttribute("aria-labelledby");
        history.hidden = false;
        inner.append(history);
      } else {
        if (this.canWrite) inner.append(this.button(this.english ? "New project" : "Nuovo progetto", () => this.openEditorProject(true), { className: "button primary", icon: "plus" }));
        if (projects.length) {
          const list = this.el("ul", "native-start-projects");
          for (const project of projects) {
            const item = this.el("li");
            const open = this.button("", () => this.useEditorProject(project.id), { className: "button native-start-project" });
            open.dataset.startProject = project.id;
            open.append(this.el("span", "", project.name));
            if (project.id === this.editorLookup?.projectId) open.append(this.el("small", "", this.english ? "Open editor folder" : "Cartella aperta nell\u2019editor"));
            item.append(open);
            list.append(item);
          }
          inner.append(list);
        } else if (!this.canWrite) {
          inner.append(this.el("p", "fine-print", this.english ? "Ask a project owner to share a project with you." : "Chiedi al titolare di un progetto di condividerlo con te."));
        }
      }
      pane.replaceChildren(inner);
      if (focus && previous) {
        const replacement = focus.isConnected ? focus : [...inner.querySelectorAll("[data-start-project]")].find((button) => button.dataset.startProject === focus.dataset.startProject);
        (replacement ?? title).focus({ preventScroll: true });
      }
    }
    get english() {
      return this.document.documentElement.lang === "en";
    }
    workspaceLabel(project, includeProject = false) {
      const workspace = this.data?.workspaces?.find((item) => item.id === project.workspaceId);
      const execution = this.data?.executionContexts?.find((item) => item.projectId === project.id);
      if (execution) return [workspace?.ownerName, execution.target?.label ?? (this.english ? "Chat only" : "Solo chat"), includeProject ? execution.directory : void 0].filter(Boolean).join(" \xB7 ");
      const server = this.data?.targets.find((item) => item.id === project.targetId)?.label;
      if (workspace) return [workspace.ownerName, server ?? (this.english ? "Chat workspace" : "Workspace chat"), (includeProject ? project.workspace : void 0) || workspace.path].filter(Boolean).join(" \xB7 ");
      return server ? [server, project.workspace || "."].join(" / ") : this.t("Workspace da configurare");
    }
    get managesProject() {
      const user = this.data?.user;
      return !!this.project && !!user && user.role !== "viewer" && (user.id === this.project.ownerId || user.role === "admin");
    }
    clearTeamJourney() {
      if (this.teamRefresh) clearTimeout(this.teamRefresh);
      this.teamRefresh = void 0;
      this.teamJourney?.panel.dispose();
      this.teamJourney = void 0;
      this.teamThread = "";
      this.teamRun = "";
    }
    openProjectJourney(thread = "") {
      if (!this.project || !this.data?.workbenchFeatures?.projectJourney) {
        this.setView("journey");
        return;
      }
      this.teamRun = "";
      this.teamThread = thread;
      const hash = new URLSearchParams({ project: this.project.id, view: "journey" });
      if (thread) hash.set("thread", thread);
      this.win.history.replaceState(this.win.history.state, "", "#" + hash);
      this.setView("journey");
    }
    renderProjectJourney(page, project) {
      const data = this.data;
      const workspace = this.workspaceLabel(project, true);
      const key = JSON.stringify([this.identityEpoch, data.user.id, project.id, project.name, workspace, this.managesProject, this.english, data.user.role]);
      if (this.teamJourney?.key !== key) {
        const epoch = this.identityEpoch;
        const current = () => !this.disposed && epoch === this.identityEpoch && this.project?.id === project.id;
        this.teamJourney?.panel.dispose();
        const panel2 = new ProjectJourney(this.document, this.api, project, workspace, this.english, {
          ownerId: data.user.id,
          viewer: !this.canWrite,
          canManage: this.managesProject,
          labels: { ...this.labels, ...this.roleLabels },
          date: (date) => this.dateTime(date),
          thread: (id) => this.openProjectJourney(id),
          people: () => this.projectPeopleDialog(),
          copyLink: (id) => this.shareJourneyLink(
            new URLSearchParams({ project: project.id, view: "journey", thread: id }),
            this.english ? "Project thread link" : "Collegamento al thread",
            this.english ? "This link opens the discussion for people with project access." : "Questo link apre la discussione per chi ha accesso al progetto."
          ),
          publish: (thread) => this.shareHandoffDialog(project, thread),
          myChat: (id) => {
            const chat = this.data?.conversations.find((chat2) => chat2.projectId === project.id && chat2.id === id);
            if (current() && chat) this.selectConversation(chat);
          },
          myRun: async (id) => {
            try {
              const run = this.data?.runs.find((run2) => run2.id === id) ?? await this.api.request("GET", "/api/runs/" + encodeURIComponent(id));
              if (current() && run.id === id && run.projectId === project.id && run.conversationId === this.teamThread) {
                if (!this.data.runs.some((item) => item.id === id)) this.data.runs.push(run);
                this.openRun(run, "journey");
              }
            } catch (e) {
              if (current()) this.showBanner(this.errorMessage(e), true);
            }
          },
          continued: async (conversation) => {
            await this.refresh();
            if (!current()) return;
            const chat = this.data?.conversations.find((c2) => c2.id === conversation.id && c2.projectId === project.id);
            if (chat) {
              this.selectConversation(chat);
              this.q("#message-input").focus();
            }
          }
        });
        this.teamJourney = { key, panel: panel2 };
        page.replaceChildren(panel2.root);
        panel2.refresh();
      }
      const panel = this.teamJourney.panel;
      if (page.firstElementChild !== panel.root) page.replaceChildren(panel.root);
      panel.select(this.teamThread);
    }
    projectPeopleDialog() {
      const project = this.project;
      if (!project || !this.data?.workbenchFeatures?.projectDevelopers) return;
      const title = this.managesProject ? this.english ? "Add developer" : "Aggiungi developer" : this.english ? "Project team" : "Team del progetto";
      const { dialog, body } = this.modal(title, project.name);
      dialog.dataset.teamProject = project.id;
      const chat = this.conversation;
      const share = chat && chat.ownerId === this.data.user.id && this.canWrite && this.data.workbenchFeatures.projectJourney ? () => {
        dialog.close();
        void this.editHandoff(project, chat);
      } : void 0;
      editProjectDevelopers(body, this.api, project.id, this.english, () => this.refresh(), share);
    }
    async editHandoff(project, chat) {
      const epoch = this.identityEpoch;
      try {
        const { thread } = await this.api.request("GET", "/api/projects/" + encodeURIComponent(project.id) + "/journey/" + encodeURIComponent(chat.id) + "?limit=1");
        if (this.identityEpoch === epoch && !this.disposed && this.project?.id === project.id && thread.id === chat.id) this.shareHandoffDialog(project, thread);
      } catch (e) {
        if (this.identityEpoch === epoch && this.project?.id === project.id) this.showBanner(this.errorMessage(e), true);
      }
    }
    shareHandoffDialog(project, thread) {
      const { say, el, button } = peopleControls(this.document, this.english);
      const { dialog, body } = this.modal(say("Condividi un passaggio", "Share a handoff"), project.name);
      dialog.dataset.teamProject = project.id;
      const title = this.input("text", thread.sharedTitle ?? "");
      title.maxLength = 200;
      const handoff = el("textarea");
      handoff.value = thread.handoff ?? "";
      handoff.rows = 5;
      handoff.maxLength = 12e3;
      const form = el("form"), error = el("p", "form-error"), actions = el("div", "dialog-actions");
      error.hidden = true;
      const submit = el("button", "button primary", say("Pubblica passaggio", "Publish handoff"));
      submit.type = "submit";
      const update = async (withdraw) => {
        await this.api.request("PUT", "/api/projects/" + encodeURIComponent(project.id) + "/journey/" + encodeURIComponent(thread.id) + "/share", { title: withdraw ? "" : title.value.trim(), handoff: withdraw ? "" : handoff.value.trim() });
        if (!dialog.isConnected || this.project?.id !== project.id) return;
        dialog.close();
        this.openProjectJourney(thread.id);
        this.teamJourney?.panel.refresh();
      };
      if (thread.handoff || thread.sharedTitle) {
        const remove = button(say("Ritira passaggio", "Withdraw handoff"), () => {
          const confirm = button(say("Conferma ritiro", "Confirm withdrawal"), () => this.formAction(confirm, error, () => update(true)), "button small danger");
          remove.replaceWith(confirm);
          confirm.focus();
        });
        actions.append(remove);
      }
      const check = () => {
        submit.disabled = !title.value.trim() && !handoff.value.trim();
      };
      title.addEventListener("input", check);
      handoff.addEventListener("input", check);
      check();
      actions.append(submit);
      form.append(el("p", "fine-print", say("Questo titolo e questo testo saranno leggibili da chi ha accesso al progetto. La cronologia personale resta privata. Puoi aggiornare o ritirare il passaggio.", "Everyone with access to the project can read this title and text. Your personal chat history stays private. You can update or withdraw the handoff.")), this.field(say("Titolo condiviso", "Shared title"), title), this.field(say("Passaggio per il team", "Handoff for the team"), handoff), error, actions);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!submit.disabled) void this.formAction(submit, error, () => update(false));
      });
      body.append(form);
      title.focus();
    }
    shareMessage(project, conversation, message) {
      const { say, el } = peopleControls(this.document, this.english);
      const { dialog, body } = this.modal(say("Condividi nel progetto", "Share with project"), project.name);
      dialog.dataset.teamProject = project.id;
      const form = el("form"), text = el("textarea");
      text.rows = 6;
      text.value = message.text;
      const error = el("p", "form-error"), count = el("small", "fine-print");
      error.hidden = true;
      let requestId = teamRequestId(this.win);
      const submit = el("button", "button primary", say("Pubblica nota", "Post note"));
      submit.type = "submit";
      const check = () => {
        const size = text.value.trim().length;
        count.textContent = size + " / 8000";
        submit.disabled = !size || size > 8e3;
      };
      text.addEventListener("input", () => {
        requestId = teamRequestId(this.win);
        check();
      });
      check();
      form.append(this.field(say("Testo da condividere", "Text to share"), text, say("Rileggi e modifica il testo. Sar\xE0 visibile al team nella discussione di questo thread.", "Review and edit this text. It will be visible to the team in this thread\u2019s discussion.")), count, error, submit);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (submit.disabled) return;
        void this.formAction(submit, error, async () => {
          await this.api.request("POST", "/api/projects/" + encodeURIComponent(project.id) + "/journey/" + encodeURIComponent(conversation.id) + "/notes", { text: text.value.trim(), clientId: requestId });
          if (dialog.isConnected && this.project?.id === project.id) {
            dialog.close();
            this.openProjectJourney(conversation.id);
            this.teamJourney?.panel.refresh();
          }
        });
      });
      body.append(form);
      text.focus();
    }
    renderPage() {
      const page = this.q("#page-view");
      if (this.view === "control" || !this.data) return;
      const language = this.document.documentElement.lang === "en" ? "en" : "it";
      if (this.view === "journey" && !this.project && this.data.workbenchFeatures?.projectJourney) {
        page.replaceChildren();
        this.projectRequired(page);
        return;
      }
      if (this.view === "manual") {
        const key = JSON.stringify([language, this.manualTopic, this.identityEpoch]);
        if (this.manualKey !== key) {
          this.manualKey = key;
          page.replaceChildren();
          renderManual(page, { language, version: this.data.version, initialTopic: this.manualTopic || void 0, onNavigate: (destination) => {
            if (destination === "usage") {
              this.setView("connections");
              if (this.data?.user.id === "guest") this.showLogin();
              else void this.usageDialog();
            } else this.setView(destination);
          } });
        }
        return;
      }
      this.manualKey = "";
      if (this.view === "journey" && this.project && this.data.workbenchFeatures?.projectJourney && !this.teamRun) {
        this.renderProjectJourney(page, this.project);
        return;
      }
      if (this.api.native && (this.view === "workspace" || this.view === "servers")) {
        const project = this.project, execution = this.data.executionContexts?.find((item) => item.projectId === project?.id);
        const key = JSON.stringify(["native", this.identityEpoch, this.data.user.id, this.data.user.role, project?.id, project?.updatedAt, execution, this.host, language, this.view, this.editorProjectMatch]);
        if (this.workspacePanel?.key !== key) {
          const epoch = this.identityEpoch, projectId = project?.id, view = this.view;
          const element = nativeWorkspacePanel(this.document, this.api, {
            project,
            execution,
            host: this.host,
            english: this.english,
            editorScoped: this.editorWorkspaceEnabled,
            editorMatch: this.editorProjectMatch,
            canConfigure: !!project && this.canConfigureTeam(),
            configure: () => this.projectDialog(this.project, "execution"),
            bindEditor: () => this.workbench.bindEditor(),
            current: () => !this.disposed && epoch === this.identityEpoch && this.project?.id === projectId && this.view === view
          });
          if (project && this.data.workbenchFeatures?.releaseCandidates) element.append(releaseCandidatesPanel(this.document, this.api, project, this.english, this.operator && this.canConfigureTeam()));
          this.workspacePanel = { key, element };
        }
        if (page.firstElementChild !== this.workspacePanel.element) page.replaceChildren(this.workspacePanel.element);
        return;
      }
      if (this.view === "servers") {
        const data = this.data, project = this.project;
        const key = JSON.stringify([this.identityEpoch, language, data.user.id, data.user.role, project?.id, project?.workspace, project?.targetId, this.canConfigureTeam(), data.workbenchFeatures?.sshInspection, data.targets.map(({ id, kind, nodeId, label }) => [id, kind, nodeId, label]), data.nodes.map((n) => [n.id, n.label, n.host])]);
        if (this.sshPanel?.key !== key) this.sshPanel = { key, element: sshTargetsPanel(this.document, this.api, {
          data,
          project,
          language,
          guide: () => this.openGuide("ssh"),
          signIn: () => this.showLogin(),
          configure: this.operator && (!project || this.canConfigureTeam()) ? (id) => this.projectDialog(project, "execution", id) : void 0
        }) };
        if (page.firstElementChild !== this.sshPanel.element) page.replaceChildren(this.sshPanel.element);
        return;
      }
      if (this.view === "workspace" && this.project) {
        const project = this.project;
        if (!this.data.workbenchFeatures?.workspaceGit) {
          page.replaceChildren(
            this.pageIntro(
              this.t("Workspace e Git"),
              [project.name, project.workspace || project.targetId].filter(Boolean).join(" \xB7 "),
              this.t("PROGETTO"),
              this.button(this.t("Impostazioni del progetto"), () => this.projectDialog(project, "execution"), { icon: "settings", disabled: !this.canConfigureTeam() })
            ),
            this.info(this.t("Aggiorna il coordinator per gestire profili personali e sincronizzazione Git dal pannello."))
          );
          return;
        }
        const execution = this.data.executionContexts?.find((item) => item.projectId === project.id);
        const key = JSON.stringify([this.identityEpoch, this.data.user.id, project.id, project.targetId, project.workspace, project.workspaceIsolation, project.releaseProfile, this.data.workbenchFeatures.releaseCandidates, language, this.data.user.role, project.ownerId, execution]);
        if (this.workspacePanel?.key !== key) {
          const element = workspaceGitPanel(this.document, this.api, {
            project,
            language,
            execution,
            canConfigureWorkspace: this.canConfigureTeam(),
            onConfigureWorkspace: () => this.projectDialog(this.project, "execution"),
            onOpenServers: () => this.setView("servers")
          });
          if (this.data.workbenchFeatures.releaseCandidates) element.append(releaseCandidatesPanel(this.document, this.api, project, this.english, this.operator && this.canConfigureTeam()));
          this.workspacePanel = { key, element };
        }
        if (page.firstElementChild !== this.workspacePanel.element) page.replaceChildren(this.workspacePanel.element);
        return;
      }
      const active = this.document.activeElement;
      const activeId = active && page.contains(active) ? active.id : "";
      const selection = activeId && active?.tagName === "INPUT" && active.type === "search" ? [active.selectionStart, active.selectionEnd] : void 0;
      const scrollTop = page.scrollTop;
      const restoreCluster = this.view === "infrastructure" ? rememberClusterReading(page) : void 0;
      page.replaceChildren();
      if (this.view === "models") this.renderCatalog(page);
      else if (this.view === "agents") this.renderAgents(page);
      else if (this.view === "workspace") this.projectRequired(page);
      else if (this.view === "journey") this.renderJourney(page);
      else if (this.view === "infrastructure") this.renderInfrastructure(page);
      else if (this.view === "knowledge") this.renderKnowledge(page);
      else if (this.view === "connections") this.renderConnections(page);
      else this.renderReleases(page);
      restoreCluster?.();
      if (activeId) {
        const replacement = page.querySelector(`#${activeId}`);
        if (replacement) {
          replacement.focus();
          if (selection && replacement.type === "search") replacement.setSelectionRange(selection[0] ?? 0, selection[1] ?? 0);
        }
      }
      page.scrollTop = scrollTop;
    }
    loadJournalIfVisible() {
      const run = this.currentRun;
      if (this.view === "journey" && (!this.data?.workbenchFeatures?.projectJourney || this.teamRun === run?.id) && run && !this.journal.has(run.id) && !this.journalErrors.has(run.id)) void this.loadJournal(run);
    }
    async loadJournal(run, after = 0) {
      if (this.journalLoading.has(run.id)) return;
      this.journalLoading.add(run.id);
      this.journalErrors.delete(run.id);
      const epoch = this.identityEpoch;
      this.renderPage();
      try {
        const response = await this.api.request("GET", `/api/runs/${encodeURIComponent(run.id)}/events?after=${after}`);
        if (epoch !== this.identityEpoch) return;
        this.journal.set(run.id, { events: [...after ? this.journal.get(run.id)?.events ?? [] : [], ...response.events], nextCursor: response.nextCursor });
        if (this.journal.size > 50) this.journal.delete(this.journal.keys().next().value);
      } catch (error) {
        if (epoch === this.identityEpoch) this.journalErrors.set(run.id, this.errorMessage(error));
      } finally {
        if (epoch === this.identityEpoch) {
          this.journalLoading.delete(run.id);
          if (!this.disposed && this.view === "journey" && this.currentRun?.id === run.id) this.renderPage();
        }
      }
    }
    runEvents(runId) {
      const events = this.journal.get(runId)?.events ?? [];
      const liveEvents = this.events.filter((event) => event.runId === runId && event.id > 0);
      return Array.from(new Map([...events, ...liveEvents].map((event) => [event.id, event])).values()).sort((a, b) => a.id - b.id);
    }
    renderJourney(page) {
      const project = this.project;
      if (this.data?.workbenchFeatures?.projectJourney && project && this.teamRun) {
        const run = this.data.runs.find((r) => r.id === this.teamRun && r.projectId === project.id);
        page.append(this.button(this.english ? "Back to project Journey" : "Torna al Journey del progetto", () => this.openProjectJourney(this.teamThread), { icon: "layers", className: "button small subtle" }));
        if (run) {
          const inspect2 = this.el("section", "journey-inspector");
          page.append(inspect2);
          this.renderJourneyRun(inspect2, run);
        }
        return;
      }
      page.append(this.pageIntro(project?.name ?? this.t("Percorso del progetto"), this.t("Missioni, rami e risultati dello stesso progetto."), this.t("PERCORSO"), this.button(this.t("Torna alla chat"), () => this.setView("control"), { icon: "arrow" })));
      if (!project || !this.data) return;
      const columns = this.el("div", "journey-layout");
      const index = this.el("aside", "journey-index");
      index.setAttribute("aria-label", this.t("Cronologia del progetto"));
      const filter = this.input("search", this.journeyQuery, this.t("Cerca missione, file o agente"));
      filter.id = "journey-search";
      filter.setAttribute("aria-label", this.t("Cerca nella cronologia del progetto"));
      filter.addEventListener("input", () => {
        this.journeyQuery = filter.value;
        this.renderPage();
      });
      index.append(filter);
      const query = this.journeyQuery.trim().toLocaleLowerCase();
      const conversations = this.data.conversations.filter((item) => item.projectId === project.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const runs = this.data.runs.filter((item) => item.projectId === project.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const activeRun = this.currentRun;
      for (const conversation of conversations) {
        const allRuns = runs.filter((run) => run.conversationId === conversation.id);
        const matchingRuns = conversation.title.toLocaleLowerCase().includes(query) ? allRuns : allRuns.filter((run) => [run.goal, ...run.tasks.map((task) => task.label), ...this.data.artifacts.filter((item) => item.runId === run.id).map((item) => item.name)].join(" ").toLocaleLowerCase().includes(query));
        if (query && !matchingRuns.length && !conversation.title.toLocaleLowerCase().includes(query)) continue;
        const section = this.el("section", `journey-thread${conversation.branch ? " branch" : ""}`);
        const title = this.button("", () => this.selectConversation(conversation), { className: "text-button thread-title", icon: conversation.branch ? "layers" : "book", title: conversation.title });
        title.append(this.el("span", "journey-thread-title", conversation.title));
        section.append(title);
        if (conversation.branch) {
          const parent = conversations.find((item) => item.id === conversation.branch?.conversationId);
          if (parent) section.append(this.el("small", "", this.t`Ramo da ${parent.title}`));
        }
        for (const run of matchingRuns) {
          const control = this.button("", () => this.openRun(run, "journey"), { className: "journey-run", title: run.goal });
          control.id = `journey-run-${run.id}`;
          control.setAttribute("aria-label", `${run.goal} \xB7 ${this.labels[run.status] ?? run.status}`);
          if (activeRun?.id === run.id) control.setAttribute("aria-current", "true");
          control.append(this.el("span", "journey-run-title", run.goal), this.el("time", "", this.dateTime(run.createdAt)), this.pill(run.status));
          section.append(control);
        }
        index.append(section);
      }
      if (this.data.history) index.append(this.el("p", "fine-print", this.t`${this.data.runs.length} attività caricate · ${this.data.history.runs.total} nello storico personale`));
      if (this.historyCursor) index.append(this.button(this.historyLoading ? this.t("Caricamento\u2026") : this.t("Carica attivit\xE0 precedenti"), () => this.loadHistory(), { className: "button small full", disabled: this.historyLoading }));
      if (index.childElementCount === 1) index.append(this.el("p", "empty", query ? this.t("Nessun risultato.") : this.t("Le conversazioni e le missioni del progetto appariranno qui.")));
      const inspect = this.el("section", "journey-main");
      inspect.setAttribute("aria-label", this.t("Dettaglio del percorso"));
      if (activeRun) this.renderJourneyRun(inspect, activeRun);
      else inspect.append(this.el("h3", "", this.t("Seleziona una missione o un\u2019attivit\xE0")));
      columns.append(index, inspect);
      page.append(columns);
    }
    async loadHistory() {
      if (!this.historyCursor || this.historyLoading) return;
      this.historyLoading = true;
      const epoch = this.identityEpoch;
      try {
        const page = await this.api.request("GET", `/api/runs?limit=200&cursor=${encodeURIComponent(this.historyCursor)}`);
        if (!this.data || epoch !== this.identityEpoch) return;
        for (const run of page.items) this.historicRuns.set(run.id, run);
        this.data.runs = [...new Map([...this.data.runs, ...page.items].map((run) => [run.id, run])).values()];
        this.historyCursor = page.nextCursor;
      } catch (error) {
        if (!this.disposed && epoch === this.identityEpoch) this.showBanner(this.errorMessage(error), true);
      } finally {
        if (!this.disposed && epoch === this.identityEpoch) {
          this.historyLoading = false;
          this.renderPage();
        }
      }
    }
    async loadEvidence(runId, cursor) {
      const epoch = this.identityEpoch;
      try {
        const page = await this.api.request("GET", `/api/evidence?runId=${encodeURIComponent(runId)}&limit=100${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
        if (!this.data || epoch !== this.identityEpoch || !page?.items) return;
        for (const evidence of page.items) this.historicEvidence.set(evidence.id, evidence);
        this.data.evidence = [...new Map([...this.data.evidence, ...page.items].map((evidence) => [evidence.id, evidence])).values()];
        this.evidencePages.set(runId, { nextCursor: page.nextCursor, total: page.total });
        if (this.view === "journey" && this.currentRun?.id === runId) this.renderPage();
      } catch (error) {
        if (!this.disposed && epoch === this.identityEpoch) this.showBanner(this.errorMessage(error), true);
      }
    }
    contextStillVisible(conversationId) {
      const identity = this.identityEpoch, knowledge = this.knowledgeEpoch;
      return () => !this.disposed && this.identityEpoch === identity && this.knowledgeEpoch === knowledge && this.conversationId === conversationId;
    }
    async manifestsDialog(run) {
      const current = this.runStillVisible(run);
      const manifests = await this.api.request("GET", `/api/runs/${encodeURIComponent(run.id)}/context`);
      if (!current()) return;
      const { body } = this.modal(this.t("Contesto passato a ogni modello"), this.t("Ogni tentativo conserva la sua versione, la scelta di routing e il digest del prompt."), "context-source");
      if (!manifests?.length) {
        body.append(this.el("p", "empty", this.t("Nessun manifest registrato per questa missione precedente.")));
        return;
      }
      for (const manifest of manifests) {
        const details = this.el("details", "context-manifest");
        details.append(this.el("summary", "", `${this.route(manifest.routeId)?.label ?? manifest.routeId} \xB7 ${this.dateTime(manifest.createdAt)}`), this.el("code", "release-digest", manifest.promptDigest), this.contextElement(manifest.report));
        if (manifest.routing) details.append(this.el("p", "fine-print", manifest.routing.reason));
        body.append(details);
      }
      body.append(this.button(this.t("Scarica manifest"), () => this.downloadJson(`contesti-${run.id}.json`, manifests), { className: "button subtle", icon: "download" }));
    }
    runStillVisible(run) {
      const epoch = this.identityEpoch, knowledge = this.knowledgeEpoch;
      return () => !this.disposed && epoch === this.identityEpoch && knowledge === this.knowledgeEpoch && this.currentRun?.id === run.id && !!this.data?.runs.some((item) => item.id === run.id);
    }
    async checkpointDialog() {
      if (!this.conversationId) return;
      const conversationId = this.conversationId;
      const current = this.contextStillVisible(conversationId);
      const checkpoint = await this.api.request("GET", `/api/conversations/${encodeURIComponent(conversationId)}/checkpoint`);
      if (!current()) return;
      const { dialog, body } = this.modal(this.t("Stato del lavoro"), this.t("Resta associato a questa conversazione e alle sue fonti quando cambi modello, account o interfaccia."), "context-source");
      if (checkpoint) body.append(this.el("p", "fine-print", this.t`Revisione ${checkpoint.revision} · ${checkpoint.messageRefs.length} messaggi con provenienza · ${checkpoint.method === "extractive" ? this.t("Intenti originali, senza sintesi inventate") : this.t("Obiettivo e decisioni confermati")}`));
      const form = this.el("form"), objective = this.el("textarea");
      objective.rows = 3;
      objective.value = checkpoint?.objective ?? "";
      const fields = Object.fromEntries(["constraints", "decisions", "superseded", "openWork"].map((key) => {
        const area = this.el("textarea");
        area.rows = 3;
        area.value = checkpoint?.[key].join("\n") ?? "";
        return [key, area];
      }));
      form.append(this.field(this.t("Obiettivo attuale"), objective), this.field(this.t("Vincoli correnti, uno per riga"), fields.constraints), this.field(this.t("Decisioni"), fields.decisions), this.field(this.t("Decisioni superate"), fields.superseded), this.field(this.t("Lavoro aperto"), fields.openWork));
      if (this.canWrite) {
        const error = this.el("p", "form-error");
        error.hidden = true;
        const save = this.el("button", "button primary", this.t("Salva stato del lavoro"));
        save.type = "submit";
        form.append(error, save);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          void this.formAction(save, error, async () => {
            await this.api.request("PUT", `/api/conversations/${encodeURIComponent(conversationId)}/checkpoint`, { objective: objective.value, ...Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value.split("\n").map((value) => value.trim()).filter(Boolean)])), expectedRevision: checkpoint?.revision ?? 0, sourceRefs: checkpoint?.sourceRefs ?? [] });
            dialog.close();
            this.toast(this.t("Stato del lavoro salvato con provenienza."));
          });
        });
      } else {
        objective.readOnly = true;
        for (const field of Object.values(fields)) field.readOnly = true;
      }
      body.append(form);
    }
    renderJourneyRun(inspect, run) {
      const head = this.el("div", "journey-run-heading");
      head.append(this.el("h3", "", run.goal), this.pill(run.status));
      const buttons = this.el("div", "row");
      if (this.data?.conversations.some((chat) => chat.id === run.conversationId)) buttons.append(this.button(this.t("Apri conversazione"), () => this.openRun(run, "control"), { icon: "arrow", className: "button small" }));
      else inspect.append(this.info(this.english ? "Shared mission. The owner\u2019s private conversation is not included." : "Missione condivisa. La conversazione privata del titolare non \xE8 inclusa."));
      buttons.append(this.button(this.t("Copia collegamento"), () => this.runLink(run), { icon: "share", className: "button small subtle" }));
      buttons.append(this.button(this.t("Dossier consegna"), async () => {
        const current = this.runStillVisible(run);
        const dossier = await this.api.request("GET", `/api/runs/${encodeURIComponent(run.id)}/dossier`);
        if (current()) await this.downloadJson(`consegna-${run.id}.json`, dossier);
      }, { className: "button small subtle", icon: "download" }), this.button(this.t("Contesti dei tentativi"), () => this.manifestsDialog(run), { className: "button small subtle", icon: "layers" }));
      if (this.data?.workbenchFeatures?.runGrants) buttons.append(this.button(this.english ? "Mission access" : "Accesso alla missione", () => this.runAccessDialog(run), { className: "button small subtle", icon: "people" }));
      if (this.canControlRun(run) && !closedRunStatuses.has(run.status)) {
        const paused = ["paused", "interrupted"].includes(run.status);
        buttons.append(this.button(paused ? this.t("Riprendi") : this.t("Pausa"), () => this.runAction(run, paused ? "resume" : "pause"), { className: "button small subtle", icon: paused ? "play" : "pause" }), this.button(this.t("Guida"), () => this.steerDialog(run), { className: "button small subtle", icon: "edit" }));
      }
      inspect.append(head, buttons);
      const thread = this.conversation;
      const source = thread?.messages.find((message) => message.id === run.sourceMessageId || message.role === "user" && message.runId === run.id);
      if (source && this.canWrite) buttons.append(this.button(this.t("Crea ramo dalla richiesta"), () => this.branchDialog(source.id), { icon: "layers", className: "button small subtle" }));
      if (source) inspect.append(this.button(this.t("Leggi la richiesta e gli allegati"), () => {
        const { body } = this.modal(this.t("Richiesta alla base del percorso"));
        body.append(renderMarkdown(this.document, source.text));
        for (const id of source.attachmentIds ?? []) {
          const name = this.data?.artifacts.find((item) => item.id === id)?.name;
          if (name) body.append(this.button(name, () => this.openArtifact(id), { className: "text-button", icon: "file" }));
        }
      }, { className: "text-button", icon: "file" }));
      if (run.parentRunId) {
        const parent = this.data?.runs.find((item) => item.id === run.parentRunId);
        if (parent) inspect.append(this.button(this.t`Precedente · ${parent.goal}`, () => this.openRun(parent, "journey"), { className: "text-button", icon: "layers" }));
      }
      if (run.spec?.targetId) inspect.append(this.el("p", "journey-workspace", `Workspace ${run.worktree?.workspace ?? run.spec.workspace ?? "."} \xB7 ${this.data?.targets.find((target) => target.id === run.spec?.targetId)?.label ?? run.spec.targetId}`));
      const events = this.runEvents(run.id);
      const selected = events.find((event) => event.id === this.journeyEventId);
      const slice = selected ? events.filter((event) => event.id <= selected.id) : events;
      const visible = selected ? this.historicalRun(run, slice) : run;
      const mapLabel = this.el("div", "journey-section");
      mapLabel.append(this.el("h4", "", this.t("Dipendenze e rami")), this.el("span", "pill", selected ? this.dateTime(selected.createdAt) : this.t("Adesso")));
      if (selected) {
        const live = this.button(this.t("Torna adesso"), () => {
          this.journeyEventId = void 0;
          this.renderPage();
        }, { className: "button small subtle" });
        live.id = "journey-live";
        mapLabel.append(live);
      }
      inspect.append(mapLabel);
      if (visible.tasks.length) {
        inspect.append(this.taskGraph(visible, true));
        if (visible.tasks.length > 24) inspect.append(taskBrowser(this.q("#page-view"), visible, this.taskId, this.agentViewControls(), (id) => {
          this.taskId = id;
          this.taskTab = "output";
          this.renderPage();
        }, (id) => this.route(id)?.label));
      } else inspect.append(this.el("p", "empty", selected ? this.t("Nessuna attivit\xE0 documentata a questo punto.") : this.t("Non ci sono attivit\xE0 registrate.")));
      if (this.taskId && visible.tasks.some((task) => task.id === this.taskId)) {
        const taskPanel = this.el("div", "journey-task");
        taskPanel.id = "journey-active-task";
        inspect.append(taskPanel);
        this.renderTaskDetail(taskPanel, visible, !!selected);
      }
      this.renderJourneyEvents(inspect, run, events, selected);
      const evidenceIds = new Set(slice.flatMap((event) => typeof event.data?.evidenceId === "string" ? [event.data.evidenceId] : []));
      const artifactIds = new Set(slice.flatMap((event) => typeof event.data?.artifactId === "string" ? [event.data.artifactId] : []));
      const evidence = this.data?.evidence.filter((item) => item.runId === run.id && (!selected || evidenceIds.has(item.id))) ?? [];
      if (evidence.length) {
        inspect.append(this.el("h4", "", this.t("Verifiche ed evidenze")));
        for (const item of evidence) {
          const row = this.el("div", "journey-evidence");
          row.append(this.pill(item.ok ? "succeeded" : "failed"), this.button(item.title, () => this.textDialog(item.title, item.output), { className: "text-button" }));
          const task = visible.tasks.find((task2) => task2.id === item.taskId);
          if (task) row.append(this.button(this.t("Segui percorso"), () => {
            this.taskId = task.id;
            this.taskTab = "output";
            this.renderPage();
            this.document.getElementById(`journey-graph-${task.id}`)?.focus();
          }, { className: "text-button trace-evidence" }));
          inspect.append(row);
        }
      }
      for (const file of this.data?.artifacts.filter((item) => item.runId === run.id && (!selected || artifactIds.has(item.id))) ?? []) inspect.append(this.button(file.name, () => this.openArtifact(file.id), { icon: "file", className: "text-button journey-artifact" }));
      if (!selected) {
        const page = this.evidencePages.get(run.id);
        if (!page || page.nextCursor) inspect.append(this.button(page ? this.t("Carica altre prove") : this.t("Carica tutte le prove della missione"), () => this.loadEvidence(run.id, page?.nextCursor ?? void 0), { className: "button small subtle" }));
        if (run.verification?.artifactDigest) inspect.append(this.el("p", "fine-print release-digest", this.t`Artefatto verificato · ${run.verification.artifactDigest}`));
        this.renderWorktree(inspect, run);
        this.renderRunOperations(inspect, run);
      }
    }
    renderWorktree(parent, run) {
      const worktree = run.worktree;
      if (!worktree) return;
      const box = this.el("section", "journey-operations");
      box.append(this.el("h4", "", this.t("Candidato Git isolato")), this.el("p", "fine-print", `Base ${worktree.baseCommit.slice(0, 12)}${worktree.candidateCommit ? this.t` · Candidato ${worktree.candidateCommit.slice(0, 12)}` : ""}${worktree.promotedRef ? this.t` · Pubblicato come ${worktree.promotedRef}` : ""}`));
      const artifact = this.data?.artifacts.find((item) => item.id === worktree.reviewArtifactId);
      if (artifact) box.append(this.button(this.t("Apri differenze verificate"), () => this.openArtifact(artifact.id, true), { className: "text-button", icon: "code" }));
      if (worktree.changedFiles?.length) {
        const details = this.el("details", "advanced");
        details.append(this.el("summary", "", this.t`File modificati (${worktree.changedFiles.length})`));
        const files = this.el("ul");
        for (const file of worktree.changedFiles) {
          const item = this.el("li");
          item.append(this.el("code", "", file));
          files.append(item);
        }
        details.append(files);
        box.append(details);
      }
      const uncertain = run.operations?.some((operation) => operation.state === "uncertain");
      if (!uncertain && worktree.state === "verified" && run.verification && this.operator) {
        const verificationDigest = run.verification.digest;
        box.append(this.button(this.t("Promuovi candidato"), () => this.confirm(this.t("Pubblica il candidato Git?"), this.t("Crea un ramo gestito a partire dal candidato verificato."), async () => {
          await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/promote`, { verificationDigest });
          await this.refresh();
        }), { className: "button small primary", icon: "check" }));
      }
      if (!uncertain && worktree.state === "promoted" && closedRunStatuses.has(run.status) && this.operator) {
        box.append(this.button(this.t("Rimuovi checkout temporaneo"), () => this.confirm(this.t("Rimuovi il checkout temporaneo?"), this.t("Il coordinator verifica che il checkout sia pulito prima di rimuoverlo."), async () => {
          await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/cleanup`, {});
          await this.refresh();
        }), { className: "text-button", icon: "trash" }));
      }
      parent.append(box);
    }
    renderJourneyEvents(inspect, run, events, selected) {
      const heading = this.el("div", "journey-section");
      heading.append(this.el("h4", "", this.t("Registro attivit\xE0")));
      inspect.append(heading);
      if (this.journalLoading.has(run.id)) inspect.append(this.el("p", "fine-print", this.t("Caricamento del registro\u2026")));
      const error = this.journalErrors.get(run.id);
      if (error) inspect.append(this.el("p", "form-error", error), this.button(this.t("Ricarica registro"), () => this.loadJournal(run), { className: "button small" }));
      if (selected) {
        const eventDetail = this.el("div", "journey-event-detail");
        eventDetail.append(this.el("time", "", this.dateTime(selected.createdAt)), this.el("p", "", selected.text ?? this.eventTitle(selected.type)));
        inspect.append(eventDetail);
      }
      const recorded = events.filter((event) => event.type !== "state.changed");
      const list = this.el("div", "journey-events");
      list.setAttribute("aria-label", this.t("Transizioni registrate"));
      for (const event of recorded) {
        const card = this.button(event.text ?? this.eventTitle(event.type), () => {
          this.journeyEventId = event.id;
          this.taskId = event.taskId ?? "";
          this.taskTab = "events";
          this.renderPage();
        }, { className: "journey-event" });
        card.id = `journal-event-${event.id}`;
        card.prepend(this.el("time", "", this.time(event.createdAt)));
        if (event.id === selected?.id) card.setAttribute("aria-current", "true");
        list.append(card);
      }
      if (recorded.length) inspect.append(list);
      else if (!this.journalLoading.has(run.id) && !error) inspect.append(this.el("p", "empty", this.t("Nessuna transizione registrata.")));
      const cursor = this.journal.get(run.id)?.nextCursor;
      if (cursor != null) inspect.append(this.button(this.t("Carica altri eventi"), () => this.loadJournal(run, cursor), { className: "button small" }));
    }
    historicalRun(run, events) {
      const planned = new Set(events.flatMap((event) => event.type === "plan.created" && Array.isArray(event.data?.taskIds) ? event.data.taskIds.filter((id) => typeof id === "string") : []));
      const tasks = run.tasks.flatMap((task) => {
        const history = events.filter((event) => event.taskId === task.id);
        const transition = history.findLast((event) => ["route.queued", "task.updated", "task.attempt_started", "task.attempt_finished"].includes(event.type));
        if (!transition && !planned.has(task.id)) return [];
        const state = transition?.type === "task.attempt_started" ? "running" : transition?.type === "route.queued" || !transition ? "queued" : transition?.data?.status;
        const route = history.findLast((event) => event.type === "route.selected")?.data?.chosenRouteId;
        const status = ["queued", "running", "succeeded", "failed", "cancelled", "blocked"].find((value) => value === state);
        const recordedEvidence = history.flatMap((event) => event.type === "evidence.created" && typeof event.data?.evidenceId === "string" ? [event.data.evidenceId] : []);
        return [{ ...task, status: status ?? "queued", control: transition?.data?.control === "paused" ? "paused" : void 0, routeId: typeof route === "string" ? route : "", evidenceIds: recordedEvidence, attempts: void 0, output: void 0, error: void 0, context: void 0, routing: void 0 }];
      });
      return { ...run, tasks };
    }
    runLink(run) {
      const fragment = new URLSearchParams({ project: run.projectId, conversation: run.conversationId, run: run.id, view: "journey" });
      this.shareJourneyLink(fragment, this.t("Collegamento alla missione"), this.t("Per aprire il percorso serve un account autorizzato a leggere la missione."));
    }
    shareJourneyLink(fragment, title, description) {
      const origin = this.host?.endpoint ?? this.win.location.origin;
      const { dialog, body } = this.modal(title, description);
      dialog.dataset.teamProject = fragment.get("project") ?? "";
      const field = this.input("text", origin + "/control#" + fragment.toString());
      field.readOnly = true;
      body.append(this.field(this.t("Indirizzo"), field));
      field.focus();
      field.select();
      body.append(this.button(this.t("Copia"), async () => {
        try {
          if (this.api.copyText) await this.api.copyText(field.value);
          else await this.win.navigator.clipboard.writeText(field.value);
          this.toast(this.t("Collegamento copiato."));
        } catch {
          field.focus();
          field.select();
          this.toast(this.english ? "Use the copy command for the selected link." : "Usa il comando Copia sul collegamento selezionato.");
        }
      }, { className: "button primary" }));
    }
    renderRunOperations(parent, run, uncertainOnly = false) {
      const operations = run.operations?.filter((operation) => !uncertainOnly || operation.state === "uncertain") ?? [];
      if (!operations.length) return;
      const section = this.el("section", "journey-operations");
      section.append(this.el("h4", "", uncertainOnly ? this.t("Effetti da verificare") : this.t("Effetti registrati")));
      const states = { dispatched: this.t("Avviamento"), awaiting_approval: this.t("Attende approvazione"), running: this.t("In corso"), succeeded: this.t("Riuscito"), failed: this.t("Fallito"), denied: this.t("Negato"), uncertain: this.t("Esito da verificare"), reconciled: this.t("Esito riconciliato") };
      for (const operation of operations) {
        const row = this.el("article", "run-operation");
        row.append(this.el("strong", "", operation.label), this.el("span", "fine-print", `${states[operation.state]} \xB7 ${this.dateTime(operation.finishedAt ?? operation.startedAt)}`));
        if (operation.reconciliation) row.append(this.el("p", "fine-print", `${this.reconciliationLabel(operation.reconciliation.outcome)} \xB7 ${operation.reconciliation.note}`));
        if (operation.evidenceId) {
          const evidence = this.data?.evidence.find((item) => item.id === operation.evidenceId);
          if (evidence) row.append(this.button(this.t("Apri evidenza"), () => this.textDialog(evidence.title, evidence.output), { className: "text-button" }));
        }
        if (operation.state === "uncertain" && this.operator) {
          row.append(this.button(this.t("Registra esito verificato"), () => this.reconcileDialog(run, operation), { className: "button small subtle", icon: "check" }));
        }
        section.append(row);
      }
      parent.append(section);
    }
    reconcileDialog(run, operation) {
      const { dialog, body } = this.modal(this.t("Riconcilia l\u2019effetto"), this.t`Verifica l’operazione «${operation.label}» sul target e registra ciò che hai osservato.`);
      const form = this.el("form");
      const outcome = this.select([{ value: "", label: this.t("Scegli un esito") }, ...["applied", "not_applied", "rolled_back"].map((value) => ({ value, label: this.reconciliationLabel(value) }))], "");
      outcome.required = true;
      const note = this.el("textarea");
      note.required = true;
      note.maxLength = 4e3;
      note.rows = 4;
      const stopped = this.input("checkbox");
      stopped.required = true;
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      const save = this.el("button", "button primary", this.t("Registra esito"));
      save.type = "submit";
      form.append(this.field(this.t("Esito verificato"), outcome), this.field(this.t("Evidenza osservata"), note, this.t("Indica ci\xF2 che hai controllato sul target.")), this.field(this.t("Ho verificato che il vecchio esecutore sia terminato o non possa pi\xF9 modificare la risorsa"), stopped), error, save);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(save, error, async () => {
          await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/reconcile`, { operationId: operation.id, outcome: outcome.value, note: note.value.trim(), executorStopped: stopped.checked });
          dialog.close();
          await this.refresh();
        });
      });
      outcome.focus();
    }
    branchDialog(preferredMessageId) {
      const conversation = this.conversation;
      if (!conversation || !this.canWrite || !conversation.messages.length) return;
      const { dialog, body } = this.modal(this.t("Crea ramo della conversazione"), this.t("Scegli il punto da cui esplorare un\u2019alternativa. Dal nuovo ramo puoi tornare al messaggio di origine."));
      const form = this.el("form");
      const title = this.input("text", "", this.t("Es. Una seconda implementazione"));
      title.maxLength = 120;
      const streaming = conversation.messages.findIndex((message) => message.status === "streaming");
      const complete = streaming >= 0 ? conversation.messages.slice(0, streaming) : conversation.messages;
      const messages2 = complete.slice(-60).reverse();
      const preferred = complete.find((message) => message.id === preferredMessageId);
      if (preferred && !messages2.includes(preferred)) messages2.push(preferred);
      const anchor = this.select(messages2.map((message) => ({ value: message.id, label: `${message.role === "user" ? this.t("Tu") : this.t("Orchestratore")} \xB7 ${message.text.replace(/\s+/g, " ").slice(0, 100)}` })), preferred?.id ?? messages2[0]?.id ?? "");
      anchor.required = true;
      const submit = this.el("button", "button primary", this.t("Crea ramo"));
      submit.type = "submit";
      submit.disabled = !messages2.length;
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      form.append(this.field(this.t("Da quale messaggio?"), anchor), this.field(this.t("Titolo del nuovo ramo"), title), error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          const branch = await this.api.request("POST", `/api/conversations/${encodeURIComponent(conversation.id)}/branch`, { messageId: anchor.value, ...title.value.trim() ? { title: title.value.trim() } : {} });
          dialog.close();
          await this.refresh();
          this.selectConversation(branch);
        });
      });
      anchor.focus();
    }
    pageIntro(title, subtitle, eyebrow, action) {
      const intro = this.el("header", "page-intro");
      const copy = this.el("div");
      copy.append(this.el("div", "eyebrow", eyebrow), this.el("h2", "", title), this.el("p", "", subtitle));
      intro.append(copy);
      if (action) intro.append(action);
      return intro;
    }
    renderInfrastructure(page) {
      page.append(this.pageIntro("Cluster", this.t("Nodi, collegamenti, motori e risorse condivise."), this.t("INFRASTRUTTURA DISTRIBUITA")));
      const actions = this.el("div", "row cluster-actions");
      if (this.operator) actions.append(this.button(this.t("Aggiorna telemetria"), async () => {
        await this.api.request("POST", "/api/telemetry/refresh", {});
        await this.refresh();
      }, { icon: "refresh" }), this.button(this.t("Operazioni sui modelli"), () => this.lifecycleDialog(), { icon: "layers" }));
      if (this.data?.user.id !== "guest") actions.append(this.button(this.t("Consumi"), () => this.usageDialog(), { icon: "activity" }));
      for (const [label, path] of [[this.t("Dashboard hardware"), "/"], ["Fleet monitor", "/cockpit"]]) {
        if (this.api.native && this.api.openCockpit) actions.append(this.button(label, () => this.api.openCockpit?.(path), { icon: "activity" }));
        else if (!this.api.native) {
          const link = this.el("a", "button", label);
          link.href = path;
          actions.append(link);
        }
      }
      page.append(actions);
      page.append(this.createActivity(true));
      if (this.data?.residency?.length) {
        const residency = this.el("section", "card");
        residency.append(this.el("h3", "", this.english ? "Model and service residency" : "Residenza di modelli e servizi"));
        for (const service of this.data.residency) {
          const model = this.data.providers.find((p) => p.id === service.providerId);
          const row = this.el("div", "row spread");
          const status = service.ready === "ready" ? this.english ? "Resident" : "Residente" : service.ready === "standby" ? "Standby" : this.english ? "Unknown" : "Sconosciuto";
          const mode = service.control === "guarded" ? this.english ? "Automatic switch requires a fresh admission check" : "Cambio automatico con verifica di ammissione" : service.control === "observe" ? this.english ? "Observe only \xB7 automatic eviction disabled" : "Osservazione \xB7 rimozione automatica disabilitata" : this.english ? "Configured lifecycle \xB7 physical exclusivity unverified" : "Lifecycle configurato \xB7 esclusivit\xE0 fisica non verificata";
          row.append(this.el("strong", "", model?.label ?? service.providerId), this.el("span", "mono", status), this.el("span", "fine-print", mode));
          residency.append(row);
        }
        page.append(residency);
      }
      const grid = this.el("div", "cards-grid");
      for (const node of this.data.nodes) {
        const telemetry = this.data.telemetry.find((item) => item.nodeId === node.id);
        const card = this.el("article", "card node-card");
        card.dataset.nodeId = node.id;
        card.id = `cluster-node-${node.id}`;
        card.tabIndex = -1;
        const head = this.el("div", "row spread");
        const copy = this.el("div");
        const title = this.el("h3", "node-title");
        title.append(this.icon(node.kind === "cloud" ? "cloud" : "chip"), this.document.createTextNode(node.label));
        copy.append(title, this.el("p", "node-subtitle mono", node.host ?? this.t("Indirizzo gestito dal server")));
        head.append(copy, this.pill(telemetry?.status ?? "unknown"));
        card.append(head);
        card.append(this.el("p", "node-hardware", node.kind === "strix" ? this.t("AMD Strix Halo \xB7 inferenza distribuita") : node.kind === "cuda" ? this.t("NVIDIA CUDA \xB7 nodo di accelerazione") : node.kind === "cloud" ? this.t("Provider esterno \xB7 metriche fornite dal servizio") : this.t("Nodo di coordinamento / esecuzione")));
        const metrics = this.el("div", "metrics-grid");
        const specs = [
          [this.t("Utilizzo GPU"), "gpuPercent", "%"],
          [this.t("Temperatura GPU"), "gpuTempC", "\xB0C"],
          [this.t("Potenza GPU"), "gpuPowerW", "W"],
          [this.t("Utilizzo CPU"), "cpuPercent", "%"]
        ];
        for (const [name, field, suffix] of specs) {
          const item = this.el("div"), amount = telemetry?.[field];
          const number = this.el("div", "metric-value", this.value(amount));
          if (amount !== void 0) number.append(this.el("small", "", suffix));
          item.append(number, this.el("div", "metric-label", name));
          const at = telemetry?.metricObservedAt?.[field] ?? telemetry?.observedAt;
          if (amount !== void 0 && at && (telemetry?.status !== "online" || at !== telemetry.observedAt)) {
            const stamp = this.el("time", "fine-print", this.t`Ultima misura: ${this.time(at)}`);
            stamp.dateTime = at;
            stamp.title = this.dateTime(at);
            item.append(stamp);
          }
          metrics.append(item);
        }
        card.append(metrics);
        const history = this.telemetryHistory.get(node.id) ?? [];
        const chart = this.el("div", "telemetry-history");
        if (history.length >= 2) {
          const svg = this.document.createElementNS("http://www.w3.org/2000/svg", "svg");
          svg.setAttribute("viewBox", "0 0 250 45");
          svg.setAttribute("role", "img");
          svg.setAttribute("aria-label", this.t`Utilizzo GPU: ultime ${history.length} misure della sessione`);
          const start = new Date(history[0].observedAt).getTime();
          const end = new Date(history.at(-1).observedAt).getTime();
          const line = this.document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          line.setAttribute("points", history.map((point) => `${2 + (new Date(point.observedAt).getTime() - start) / Math.max(1, end - start) * 246},${42 - Math.max(0, Math.min(100, point.gpuPercent)) * 0.39}`).join(" "));
          line.setAttribute("fill", "none");
          line.setAttribute("stroke", "currentColor");
          line.setAttribute("stroke-width", "1.5");
          svg.append(line);
          chart.append(svg, this.el("p", "fine-print", this.t`GPU · ${history.length} misure di questa sessione · scala 0–100%`));
        } else chart.append(this.el("p", "fine-print", this.t("Il grafico GPU compare dopo due misure reali.")));
        card.append(chart);
        for (const [name, used, total] of [["RAM", telemetry?.ramUsedBytes, telemetry?.ramTotalBytes], [this.t("Memoria GPU"), telemetry?.gpuMemoryUsedBytes, telemetry?.gpuMemoryTotalBytes]]) {
          const row = this.el("div", "quota-meter");
          const label = this.el("div", "meter-label");
          label.append(this.el("span", "", name), this.el("span", "mono", `${this.bytes(used)} / ${this.bytes(total)}`));
          row.append(label, this.progress(used === void 0 || !total ? void 0 : used / total * 100));
          card.append(row);
        }
        const detail = this.el("div", "node-detail");
        detail.append(this.el("div", "", node.capabilities.length ? node.capabilities.join(" \xB7 ") : this.t("Capacit\xE0 non dichiarate")));
        if (telemetry && telemetry.status !== "online") detail.append(this.el("p", "fine-print", this.t("Sono mostrate le ultime misure disponibili, non uno stato live.")));
        if (telemetry?.quality === "legacy-unverified") detail.append(this.el("p", "fine-print", this.t("Fonte legacy: alcune misure non sono verificate.")));
        if (telemetry?.error) detail.append(this.el("p", "fine-print", telemetry.error));
        card.append(detail, this.el("p", "node-time", this.t`Osservato: ${telemetry?.observedAt ? new Date(telemetry.observedAt).toLocaleString(this.document.documentElement.lang) : this.t("mai")} · ${telemetry?.quality === "measured" ? this.t("misurato") : this.t("non verificato")}`));
        grid.append(card);
        const interfaces = telemetry?.details?.network;
        const network = this.el("details", "advanced network-details");
        network.append(this.el("summary", "", this.t("Interfacce e traffico di rete")));
        if (Array.isArray(interfaces) && interfaces.length) {
          const rows = interfaces.filter((item) => item && typeof item === "object").map((item) => {
            const n = item;
            return [typeof n.name === "string" ? n.name : "\u2014", typeof n.up === "boolean" ? n.up ? "UP" : "DOWN" : "\u2014", Array.isArray(n.addresses) ? n.addresses.filter((value) => typeof value === "string").join(", ") : "\u2014", this.value(n.speedMbps, " Mbps"), typeof n.rxBytesPerSecond === "number" ? `${this.bytes(n.rxBytesPerSecond)}/s` : "\u2014", typeof n.txBytesPerSecond === "number" ? `${this.bytes(n.txBytesPerSecond)}/s` : "\u2014", `${this.value(n.rxErrors)} / ${this.value(n.txErrors)}`];
          });
          network.append(this.table([this.t("Interfaccia"), this.t("Stato"), this.t("Indirizzi"), "Link", "RX", "TX", this.t("Errori RX/TX")], rows), this.el("p", "fine-print", this.t("RX/TX derivano da contatori osservati. Il valore Link \xE8 la velocit\xE0 dichiarata dall\u2019interfaccia, non un test di banda.")));
        } else network.append(this.el("p", "fine-print", this.t("Nessun campione di rete disponibile per questo nodo.")));
        if (typeof telemetry?.details?.probeMs === "number") network.append(this.el("p", "fine-print", this.t`Tempo della richiesta di telemetria: ${this.value(telemetry.details.probeMs, " ms")}. Include servizio e trasporto.`));
        card.append(network);
      }
      if (!this.data.nodes.length) grid.append(this.el("p", "empty", this.t("Nessun nodo configurato. L\u2019operatore registra i nodi e gli endpoint nel file di configurazione del servizio.")));
      page.append(grid);
      const section = this.el("section", "page-section");
      const heading = this.el("div", "section-heading");
      heading.append(this.el("h3", "", this.t("Risorse condivise e parallelismo")), this.el("span", "fine-print", this.t("Un modello distribuito riserva tutti i nodi dichiarati")));
      section.append(heading);
      const pools = this.el("div", "topology");
      for (const group of this.data.resourceGroups) {
        const card = this.el("article", "pool-card");
        card.dataset.resourceGroup = group.id;
        const title = this.el("h3");
        title.append(this.icon("layers"), this.document.createTextNode(group.label));
        const used = this.data.resourceUsage[group.id] ?? 0;
        card.append(title, this.el("p", "pool-usage", this.t`${used}/${group.capacity} slot occupati nel coordinator. Le attività in eccesso attendono la disponibilità delle risorse.`));
        const nodes = this.el("div", "pool-nodes");
        for (const nodeId of group.nodeIds) nodes.append(this.pill("unknown", this.data.nodes.find((item) => item.id === nodeId)?.label ?? nodeId));
        card.append(nodes);
        pools.append(card);
      }
      if (!this.data.resourceGroups.length) pools.append(this.el("p", "empty", this.t("Nessun gruppo di risorse configurato.")));
      section.append(pools);
      page.append(section);
      if (this.data.links.length) {
        const network = this.el("section", "page-section");
        network.append(this.el("div", "section-heading", this.t("Collegamenti di rete")));
        network.append(this.table([this.t("Da"), this.t("A"), this.t("Collegamento"), this.t("Indirizzo"), this.t("Fonte")], this.data.links.map((link) => [this.data.nodes.find((node) => node.id === link.from)?.label ?? link.from, this.data.nodes.find((node) => node.id === link.to)?.label ?? link.to, link.label, link.address ?? "\u2014", link.status === "observed" ? this.t("Osservato") : link.status === "configured" ? this.t("Configurato, da verificare") : this.t("Da verificare")])));
        page.append(network);
      }
      const routes = this.el("section", "page-section");
      routes.append(this.el("div", "section-heading", this.t("Dove vengono eseguiti i modelli")));
      const availability = this.el("section", "page-section");
      availability.id = "route-availability";
      this.renderRouteAvailability(availability);
      page.append(availability);
      routes.append(this.table([this.t("Modello"), this.t("Fornitore / account"), this.t("Nodi"), this.t("Risorse"), this.t("Contesto")], this.data.models.map((model) => [model.label, `${this.provider(model.providerId)?.label ?? model.providerId} \xB7 ${this.account(model.accountId)?.label ?? ""}`, model.nodeIds.map((id) => this.data.nodes.find((node) => node.id === id)?.label ?? id).join(" + ") || this.t("Provider remoto"), model.resourceGroupIds.map((id) => this.data.resourceGroups.find((group) => group.id === id)?.label ?? id).join(", ") || this.t("Nessuna risorsa locale riservata"), model.contextWindow ? this.formatNumber(model.contextWindow) : this.t("Non dichiarato")])));
      page.append(routes);
      page.append(this.info(this.t("Le connessioni di rete mostrate descrivono la topologia configurata. Non vengono dedotte latenza, banda o raggiungibilit\xE0 da un semplice nome host. Una metrica assente resta sconosciuta.")));
    }
    renderRouteAvailability(section) {
      section.replaceChildren();
      section.hidden = !this.data?.routeAvailability?.length;
      if (section.hidden) return;
      section.append(this.el("div", "section-heading", this.t("Disponibilit\xE0 di inferenza")), this.table(
        [this.t("Modello / account"), this.t("Stato"), this.t("Coordinator \xB7 attive / in coda"), this.t("Motore \xB7 attive / in coda"), this.t("Motivo"), this.t("Fonte")],
        this.data.routeAvailability.map((item) => [
          this.route(item.routeId)?.label ?? item.routeId,
          { available: this.t("Slot libero"), busy: this.t("Occupato"), cooldown: this.t("Quota in attesa"), disabled: this.t("Disabilitato"), unavailable: this.t("Non disponibile"), unknown: this.t("Da verificare") }[item.status],
          `${item.activeCount} / ${item.queueCount}`,
          `${item.externalActiveRequests ?? "\u2014"} / ${item.externalQueuedRequests ?? "\u2014"}`,
          item.reason,
          item.source === "provider" ? "Provider" : item.source === "coordinator" ? "Coordinator" : this.t("Configurazione")
        ])
      ), this.el("p", "fine-print", this.t("Le misure del motore possono includere richieste avviate dal coordinator: i conteggi non si sommano. \u2014 indica un dato non osservato.")));
    }
    renderKnowledge(page) {
      page.append(this.pageIntro(this.t("Conoscenza del progetto"), this.t("Documenti, conversazioni, metodi e decisioni con le relative fonti."), this.t("MEMORIA E CONTESTO"), this.button(this.t("Aggiungi conoscenza"), () => this.memoryDialog(), { className: "button primary", icon: "plus", disabled: !this.project || !this.canWrite })));
      const tabs = this.el("div", "knowledge-tabs");
      for (const [id, text] of [["memories", this.t("Metodi e decisioni")], ["files", this.t("Allegati e documenti")], ["search", this.t("Cerca nel contesto")]]) tabs.append(this.button(text, () => {
        this.knowledgeTab = id;
        this.renderPage();
      }, { className: this.knowledgeTab === id ? "active" : "" }));
      page.append(tabs);
      if (!this.project) {
        page.append(this.el("p", "empty", this.t("Scegli o crea un progetto per gestirne la conoscenza.")));
        return;
      }
      if (this.knowledgeTab === "memories") {
        const memories = this.data.memories.filter((item) => item.projectId === this.projectId);
        if (!memories.length) page.append(this.info(this.t("Aggiungi una procedura, una decisione o il brief del progetto. Le nuove voci vengono proposte come candidate: le rendi disponibili agli agenti quando le approvi.")));
        for (const memory of memories.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) page.append(this.memoryCard(memory));
      } else if (this.knowledgeTab === "files") {
        const toolbar = this.el("div", "page-toolbar");
        toolbar.append(this.el("span", "grow fine-print", this.t("Testo e Markdown \xB7 massimo 1 MiB per documento")), this.button(this.t("Carica documenti"), () => this.q("#file-input").click(), { icon: "upload", disabled: !this.canWrite }));
        page.append(toolbar);
        const artifacts = this.data.artifacts.filter((item) => item.projectId === this.projectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        for (const artifact of artifacts) {
          const card = this.el("article", "file-card");
          const info = this.el("div", "grow");
          info.append(this.el("h3", "", artifact.name), this.el("p", "", `${this.bytes(artifact.bytes)} \xB7 ${this.relativeTime(artifact.createdAt)} \xB7 ${artifact.kind === "attachment" ? this.t("Documento") : artifact.kind === "evidence" ? this.t("Evidenza") : this.t("Consegna")}`));
          const actions = this.el("div", "file-actions");
          if (artifact.encoding !== "base64") actions.append(this.button("", () => this.openArtifact(artifact.id), { className: "icon-button", icon: "file", title: this.t("Apri documento") }));
          actions.append(this.button("", () => this.downloadArtifact(artifact), { className: "icon-button", icon: "download", title: this.t("Scarica documento") }));
          if (artifact.kind === "attachment") actions.append(this.button("", () => this.confirm(this.t("Dimentica questo allegato?"), this.t`Il file “${artifact.name}” verrà eliminato con il suo indice. Un utilizzo attivo ne impedisce la rimozione.`, async () => {
            await this.api.request("DELETE", `/api/artifacts/${encodeURIComponent(artifact.id)}`);
            this.selectedAttachments = this.selectedAttachments.filter((item) => item.id !== artifact.id);
            await this.refresh();
          }), { className: "icon-button", icon: "trash", title: this.t("Elimina documento"), disabled: !this.canWrite }));
          card.append(this.el("div", "file-icon", artifact.name.split(".").pop()?.slice(0, 4).toUpperCase() ?? "TXT"), info, actions);
          page.append(card);
        }
        if (!artifacts.length) page.append(this.el("p", "empty", this.t("Nessun documento. Carica un Markdown, un brief o un file di testo.")));
      } else {
        this.renderKnowledgeSearch(page, this.project);
      }
    }
    renderKnowledgeSearch(page, project) {
      const path = `/api/projects/${encodeURIComponent(project.id)}`;
      const form = this.el("form", "page-toolbar");
      const input = this.input("search", this.searchQuery, this.t("Cerca una procedura, un file o una decisione\u2026"));
      input.id = "memory-search";
      input.required = true;
      input.setAttribute("aria-label", this.t("Cerca nella conoscenza del progetto"));
      input.addEventListener("input", () => {
        this.searchQuery = input.value;
      });
      const submit = this.el("button", "button primary", this.t("Cerca"));
      submit.type = "submit";
      form.append(input, submit);
      page.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const query = input.value.trim();
        if (!query) return;
        const epoch = this.identityEpoch;
        const knowledgeEpoch = this.knowledgeEpoch;
        void this.perform(submit, async () => {
          const value = await this.api.request("POST", `${path}/knowledge/search`, { query });
          if (this.projectId === project.id && this.identityEpoch === epoch && this.knowledgeEpoch === knowledgeEpoch) {
            this.searchResults = { projectId: project.id, value };
            this.renderPage();
          }
        });
      });
      const embedding = this.route(project.routes.embedding);
      if (embedding) page.append(this.button(this.t("Aggiorna indice vettoriale"), async () => {
        const result = await this.api.request("POST", `${path}/reindex`, {});
        this.toast(this.t`${result.indexed} voci indicizzate · ${result.skipped} saltate.`);
        await this.refresh();
      }, { icon: "refresh", disabled: !this.canWrite }));
      else page.append(this.info(this.t("Ricerca lessicale. Puoi scegliere un modello di embedding nelle impostazioni del progetto.")));
      if (this.searchResults?.projectId !== project.id) return;
      const { results, report } = this.searchResults.value;
      page.append(this.el("p", "search-count", this.t`${results.length} risultati · ${report.scannedSources} fonti esaminate · ${report.usedChars}/${report.maxChars} caratteri`));
      if (report.truncated) page.append(this.el("p", "fine-print", this.t("Il limite della ricerca ha escluso altre fonti o passaggi.")));
      for (const item of results) {
        const card = this.el("article", "knowledge-card");
        const citation = item.citation;
        const kind = item.kind === "memory" ? this.t("Memoria") : this.t("Allegato");
        card.append(this.el("h3", "", item.title), this.el("div", "body", item.text), this.el("p", "provenance", this.t`${kind} · ${item.method} · ${citation.revision === void 0 ? "" : this.t`revisione ${citation.revision} · `}${citation.scope === "project" ? "progetto" : "privata"} · caratteri ${citation.start}–${citation.end}`));
        if (item.signals?.matchingTerms.length) card.append(this.el("p", "fine-print", this.t`Termini corrispondenti · ${item.signals.matchingTerms.join(", ")}`));
        card.append(this.button(this.t("Apri fonte citata"), () => this.openKnowledgeSource(project.id, citation), { className: "text-button", icon: "file" }));
        page.append(card);
      }
      if (!results.length) page.append(this.el("p", "empty", this.t("Nessuna fonte pertinente trovata.")));
      const embeddingState = { "not-configured": this.t("embedding da configurare"), "not-indexed": this.t("indice vettoriale assente"), unavailable: this.t("modello di embedding non disponibile"), incompatible: this.t("indice vettoriale incompatibile"), used: this.t("indice vettoriale usato") };
      page.append(this.el("p", "fine-print", this.t`Ricerca ${report.mode === "hybrid" ? this.t("lessicale e vettoriale") : this.t("lessicale")} · ${report.scannedPassages} passaggi${embeddingState[report.embeddingStatus] ? ` \xB7 ${embeddingState[report.embeddingStatus]}` : ""}`));
    }
    async openKnowledgeSource(projectId, citation) {
      const epoch = this.identityEpoch, knowledgeEpoch = this.knowledgeEpoch;
      const query = new URLSearchParams({ hash: citation.sourceHash, historical: "true" });
      if (citation.revision !== void 0) query.set("revision", String(citation.revision));
      const result = await this.api.request("GET", `/api/projects/${encodeURIComponent(projectId)}/knowledge/sources/${encodeURIComponent(citation.sourceId)}?${query.toString()}`);
      if (this.identityEpoch !== epoch || this.knowledgeEpoch !== knowledgeEpoch || this.projectId !== projectId) return;
      const { dialog, body } = this.modal(result.source.title, result.source.revision === void 0 ? this.t("Fonte citata") : this.t`Fonte citata · revisione ${result.source.revision}`);
      this.sourceDialog = dialog;
      dialog.addEventListener("close", () => {
        if (this.sourceDialog === dialog) this.sourceDialog = void 0;
      });
      const quote = this.el("blockquote", "knowledge-quote", result.content.slice(citation.start, citation.end));
      body.append(quote, this.el("p", "fine-print", `SHA-256 \xB7 ${citation.sourceHash}`));
      const complete = this.el("details", "advanced");
      complete.append(this.el("summary", "", this.t("Fonte completa")));
      complete.addEventListener("toggle", () => {
        if (complete.open && complete.childElementCount === 1) complete.append(renderMarkdown(this.document, result.content));
      });
      body.append(complete);
    }
    memoryCard(memory) {
      const card = this.el("article", "knowledge-card");
      card.dataset.memoryId = memory.id;
      const head = this.el("div", "row spread");
      head.append(this.el("h3", "", memory.title), this.pill(memory.status));
      card.append(head, this.el("div", "body", memory.content));
      const sources = memory.sourceIds.map((id) => this.data.artifacts.find((item) => item.id === id)?.name ?? this.data.runs.find((item) => item.id === id)?.goal ?? this.data.conversations.find((item) => item.id === id)?.title ?? id);
      card.append(this.el("p", "provenance", this.t`Revisione ${memory.revision} · ${memory.kind === "method" ? this.t("Metodo di lavoro") : memory.kind === "decision" ? this.t("Decisione") : memory.kind === "brief" ? "Brief" : this.t("Documento")} · ${memory.indexed ? this.t("Indicizzata") : this.t("Indice lessicale")}${sources.length ? this.t` · Fonti: ${sources.join(", ")}` : this.t(" \xB7 Fonte: inserimento esplicito")}`));
      const actions = this.el("div", "card-actions");
      const mayManage = this.canWrite && (memory.ownerId === this.data.user.id || this.data.user.role === "admin");
      if (memory.status === "candidate") actions.append(this.button(this.t("Approva per il contesto"), async () => {
        await this.api.request("PATCH", `/api/memories/${encodeURIComponent(memory.id)}`, { status: "approved" });
        await this.refresh();
      }, { className: "button small primary", icon: "check", disabled: !mayManage }));
      if (memory.status === "approved" && mayManage) actions.append(this.button(this.t("Ritira dal contesto"), async () => {
        await this.api.request("PATCH", `/api/memories/${encodeURIComponent(memory.id)}`, { status: "retired" });
        this.searchResults = void 0;
        await this.refresh();
      }, { className: "button small subtle" }));
      actions.append(this.button(this.t("Modifica"), () => this.memoryDialog(memory), { className: "button small subtle", icon: "edit", disabled: !mayManage }), this.button(this.t("Dimentica"), () => this.confirm(this.t("Dimentica questa memoria?"), this.t("Testo, revisioni e vettori di questa voce verranno rimossi. La cronologia della conversazione resta separata."), async () => {
        await this.api.request("DELETE", `/api/memories/${encodeURIComponent(memory.id)}`);
        this.searchResults = void 0;
        await this.refresh();
      }), { className: "button small subtle", icon: "trash", disabled: !mayManage }), this.el("span", "memory-scope", memory.scope === "project" ? this.t("Condivisa nel progetto") : this.t("Privata")));
      card.append(actions);
      return card;
    }
    projectRequired(page) {
      const guest = this.data?.user.id === "guest";
      page.append(this.pageIntro(
        this.t("Scegli un progetto"),
        guest ? this.t("Accedi per ritrovare i tuoi progetti e le tue conversazioni.") : this.t("Crea il progetto per assegnare ruoli, workspace e verifiche."),
        this.t("PROGETTO"),
        this.button(guest ? this.t("Accedi") : this.t("Nuovo progetto"), () => guest ? this.showLogin() : this.projectDialog(), { icon: "plus", disabled: !guest && !this.canWrite })
      ));
    }
    openGuide(topic) {
      this.manualTopic = topic;
      this.manualKey = "";
      this.setView("manual");
    }
    useCatalogChat(model) {
      this.routeId = model.id;
      this.setShortcutScope(true);
      this.recordShortcutSelection(model);
      this.q("#mode-select").value = "chat";
      this.saveDraft();
      this.setView("control");
      this.updateComposer();
      this.renderActivity();
      this.q("#message-input").focus();
    }
    canConfigureTeam() {
      return !!this.project && this.operator && (this.project.ownerId === this.data.user.id || this.data.user.role === "admin");
    }
    async assignRole(role, routeId) {
      const project = this.project;
      if (!project || !this.canConfigureTeam()) return;
      const epoch = this.identityEpoch;
      const routing = project.routing?.strategy === "pinned" || project.routing?.fallbackRouteIds.length ? project.routing : { ...project.routing, strategy: "auto", accountSelection: "same-model", fallbackRouteIds: [] };
      await this.api.request("PATCH", "/api/projects/" + encodeURIComponent(project.id), { routes: { [role]: routeId }, routing });
      if (epoch !== this.identityEpoch || project.id !== this.projectId) return;
      this.roleEdits.delete(project.id + ":" + role);
      await this.refresh();
      this.toast(this.t("Assegnazione del progetto salvata."));
    }
    async refreshCatalog(account) {
      if (this.discovering.has(account.id)) return;
      const epoch = this.identityEpoch;
      this.discovering.add(account.id);
      try {
        const result = await this.api.request("POST", "/api/accounts/" + encodeURIComponent(account.id) + "/discover", {});
        if (this.identityEpoch !== epoch) return;
        await this.refresh();
        if (this.identityEpoch !== epoch) return;
        this.toast(result?.warnings?.join(" ") || this.t("Catalogo aggiornato per questo account."));
      } finally {
        this.discovering.delete(account.id);
        if (this.identityEpoch === epoch) this.renderPage();
      }
    }
    renderCatalog(page) {
      const data = this.data, guest = data.user.id === "guest";
      const providers = new Map(data.providers.map((p) => [p.id, p]));
      const family = (m) => catalogSource(providers.get(m.providerId), data.nodes);
      const routes = data.models.filter((m) => !m.archived && this.modelOnTeamPicker(m) && providers.has(m.providerId) && (guest || this.account(m.accountId)));
      const heading = this.pageIntro(
        this.t("Catalogo modelli"),
        guest ? this.t("Stai consultando i modelli pubblici del cluster. Accedi per vedere le tue connessioni cloud e CLI.") : this.t("Scegli il modello e l\u2019account per una chat o assegna il modello a un agente del progetto."),
        this.t("INFERENZA"),
        this.button(guest ? this.t("Accedi") : this.t("Gestisci account"), () => guest ? this.showLogin() : this.setView("connections"), { icon: guest ? "shield" : "plug" })
      );
      page.append(heading);
      const toolbar = this.el("div", "catalog-toolbar");
      const search = this.input("search", this.catalogQuery, this.t("Cerca nome, ID, account o capacit\xE0"));
      search.id = "catalog-search";
      search.setAttribute("aria-label", this.t("Cerca nel catalogo modelli"));
      search.addEventListener("input", () => {
        this.catalogQuery = search.value;
        this.renderPage();
      });
      const families = Array.from(new Set(routes.map(family))).sort((a, b) => a.localeCompare(b));
      const filter = this.select([{ value: "", label: this.t("Tutte le fonti") }, ...families.map((value) => ({ value, label: value }))], this.catalogFamily);
      filter.id = "catalog-source";
      filter.setAttribute("aria-label", this.t("Filtra per fonte"));
      filter.addEventListener("change", () => {
        this.catalogFamily = filter.value;
        this.renderPage();
      });
      toolbar.append(search, filter, this.button(this.t("Guida ai modelli"), () => this.openGuide("models"), { icon: "book", className: "button subtle" }));
      page.append(toolbar);
      const words = this.catalogQuery.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
      const groups2 = /* @__PURE__ */ new Map();
      for (const model of routes) {
        const name = family(model);
        const origin = inferenceOrigin(providers.get(model.providerId));
        const text = [
          name,
          model.label,
          model.model,
          model.id,
          model.providerId,
          providers.get(model.providerId)?.label,
          this.account(model.accountId)?.label,
          origin,
          origin === "local" ? this.t("Locale") : "",
          ...model.capabilities
        ].join(" ").toLocaleLowerCase();
        if (this.catalogFamily && name !== this.catalogFamily || !words.every((word) => text.includes(word))) continue;
        const group = groups2.get(name) ?? [];
        group.push(model);
        groups2.set(name, group);
      }
      const count = Array.from(groups2.values()).reduce((total, group) => total + group.length, 0);
      const summary = this.el("div", "catalog-summary", this.t`${count} collegamenti modello/account · ${groups2.size} fonti`);
      summary.setAttribute("role", "status");
      page.append(summary);
      if (!count) {
        page.append(this.info(routes.length ? this.t("Nessuna corrispondenza. Cambia ricerca o fonte.") : this.t("Collega un account e aggiorna il suo catalogo per vedere i modelli.")));
        if (routes.length) page.append(this.button(this.t("Azzera filtri"), () => {
          this.catalogQuery = "";
          this.catalogFamily = "";
          this.renderPage();
        }));
        return;
      }
      for (const [source, models] of groups2) {
        const section = this.el("section", "catalog-group"), head = this.el("header", "catalog-heading");
        const origins = new Set(models.map((model) => inferenceOrigin(providers.get(model.providerId))));
        head.append(this.el("h3", "", source));
        if (origins.size === 1) head.append(this.inferenceBadge(origins.values().next().value));
        section.append(head);
        const byAccount = /* @__PURE__ */ new Map();
        for (const model of models) {
          const list = byAccount.get(model.accountId) ?? [];
          list.push(model);
          byAccount.set(model.accountId, list);
        }
        for (const [accountId, list] of byAccount) {
          const account = this.account(accountId);
          if (account) {
            const row = this.el("div", "catalog-account");
            row.append(this.el("strong", "", account.label), this.el("span", "", account.shared ? this.t("condiviso") : account.ownerId === data.user.id ? this.t("personale") : this.t("delegato")));
            if (account.catalogObservedAt) row.append(this.el("time", "", this.dateTime(account.catalogObservedAt)));
            const provider = providers.get(account.providerId);
            if (this.canWrite && account.ownerId === data.user.id && (!["codex", "antigravity"].includes(provider?.kind ?? "") || this.operator))
              row.append(this.button(this.t("Aggiorna catalogo"), () => this.refreshCatalog(account), { className: "text-button", icon: "refresh", disabled: this.discovering.has(accountId) }));
            section.append(row);
          }
          for (const model of list.sort((a, b) => a.label.localeCompare(b.label))) {
            const row = this.el("article", "catalog-route");
            row.dataset.catalogRoute = model.id;
            const what = this.el("div", "catalog-name");
            what.append(this.el("strong", "", model.label), this.el("code", "", model.model));
            const facts = this.el("div", "catalog-facts");
            if (origins.size > 1) facts.append(this.inferenceBadge(inferenceOrigin(providers.get(model.providerId))));
            const profile = data.teamModels?.[model.id];
            if (profile) facts.append(this.el("span", "role-tag", this.teamModelDetail(profile)));
            if (model.contextWindow) facts.append(this.el("span", "", this.t`${model.contextWindow.toLocaleString(this.document.documentElement.lang)} token di contesto`));
            for (const cap of model.capabilities) facts.append(this.el("span", "", cap));
            const provider = providers.get(model.providerId);
            const acp = provider?.kind === "antigravity";
            if (acp) facts.append(this.el("span", "role-tag", this.t("Sviluppatore")));
            const selectable = model.enabled && provider?.enabled && model.discoveryStatus !== "missing" && account?.status !== "error";
            const available = this.availability(model.id);
            if (!model.enabled || model.discoveryStatus === "missing" || provider?.enabled === false || account?.status === "error") facts.append(this.pill("unknown", this.t("Non disponibile")));
            else if (available?.status === "busy" || available?.status === "cooldown") facts.append(this.pill("pending", this.t("In attesa")));
            const actions = this.el("div", "catalog-actions");
            if (!guest) {
              actions.append(this.button(this.t("Dettagli"), () => this.modelSettingsDialog(model), { className: "button small subtle" }));
              if (this.canWrite && this.project && selectable && this.routeCompatible(model)) {
                if (acp && this.canConfigureTeam() && this.routeCompatible(model)) actions.append(this.button(this.project.routes.coder === model.id ? this.t("Sviluppatore assegnato") : this.t("Usa come sviluppatore"), () => this.assignRole("coder", model.id), { className: "button small", disabled: this.project.routes.coder === model.id }));
                if (this.usableRoute(model)) actions.append(this.button(this.t("Usa in chat"), () => this.useCatalogChat(model), { className: "button small", icon: "arrow" }));
              } else if (this.canWrite && !this.project) actions.append(this.button(this.t("Crea un progetto"), () => this.projectDialog(), { className: "text-button" }));
              else if (this.canConfigureTeam() && selectable && !this.routeCompatible(model)) actions.append(this.button(this.t("Configura workspace locale"), () => this.setView("workspace"), { className: "text-button" }));
            }
            what.append(facts);
            row.append(what, actions);
            section.append(row);
          }
        }
        page.append(section);
      }
    }
    taskPoolChoices(role, targetId) {
      if (!this.data) return [];
      const local = this.data.targets.some((target) => target.id === targetId && target.kind === "local");
      const routes = this.data.models.filter((route) => {
        if (!this.modelOnTeamPicker(route) || !this.usableRoute(route, role === "coder", false) || this.account(route.accountId)?.status === "error") return false;
        const kind = this.provider(route.providerId)?.kind;
        const native = kind === "codex" || kind === "antigravity";
        if (native) return local && !["", "current", "default"].includes(route.model.toLowerCase());
        return (route.effectiveCapabilities ?? route.capabilities).includes("chat") || role === "researcher" && !(route.effectiveCapabilities ?? route.capabilities).length;
      });
      return modelChoices(this.data, routes, () => true);
    }
    editTaskModelPool(project) {
      if (!this.canConfigureTeam() || !this.data?.workbenchFeatures?.taskModelPool) return;
      const { dialog, body } = this.modal(this.t("Modelli per task"), project.name);
      const pool = taskModelPoolEditor(this.document, project.taskModelPool, this.document.documentElement.lang === "en", (role) => this.taskPoolChoices(role, project.targetId));
      pool.root.open = true;
      pool.root.querySelector("summary").hidden = true;
      const form = this.el("form");
      const save = this.el("button", "button primary full", this.t("Salva progetto"));
      save.type = "submit";
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      form.append(pool.root);
      const guidance = this.el("input");
      guidance.type = "checkbox";
      guidance.checked = project.teamModelGuidance === true;
      if (this.data.workbenchFeatures.teamModelGuidance) {
        const label = this.el("label", "fallback-choice");
        label.append(guidance, this.document.createTextNode(this.english ? "Use team workload preferences" : "Usa le preferenze di lavoro del team"));
        form.append(label, this.el("p", "fine-print", this.english ? "Reserve Astra for complex decisions, use Sol for scoped implementation, Hydrogen for frontend and copy, and Gemma for low-impact batch work. Applies to authorized models." : "Riserva Astra alle decisioni complesse, Sol all\u2019implementazione circoscritta, Hydrogen a frontend e testi, Gemma alle elaborazioni massive a basso impatto. Vale per i modelli autorizzati."));
      }
      form.append(error, save);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(save, error, async () => {
          const taskModelPool = pool.changes();
          const guidanceChanged = guidance.checked !== (project.teamModelGuidance === true);
          if (taskModelPool || guidanceChanged) {
            await this.api.request("PATCH", `/api/projects/${encodeURIComponent(project.id)}`, {
              ...taskModelPool ? { taskModelPool } : {},
              ...guidanceChanged ? { teamModelGuidance: guidance.checked } : {}
            });
            await this.refresh();
          }
          dialog.close();
        });
      });
      (pool.root.querySelector("input:enabled") ?? save).focus();
    }
    renderAgents(page) {
      const project = this.project;
      if (!project) {
        this.projectRequired(page);
        return;
      }
      page.append(this.pageIntro(
        this.t("Agenti del progetto"),
        this.t("Scegli il modello per ciascun ruolo. Il coordinator assegna gli account durante la missione."),
        project.name,
        this.button(this.t("Guida alla squadra"), () => this.openGuide("agents"), { icon: "book" })
      ));
      if (this.canConfigureTeam() && this.data?.workbenchFeatures?.taskModelPool) {
        page.append(this.button(this.t("Modelli per task"), () => this.editTaskModelPool(project), { className: "button small subtle", icon: "settings" }));
      }
      const dynamicTeam = this.data?.workbenchFeatures?.teamProfiles === true;
      if (dynamicTeam) {
        const key = [this.identityEpoch, project.id, project.updatedAt, this.canConfigureTeam(), this.document.documentElement.lang].join(":");
        if (this.teamProfileView?.key !== key) {
          const epoch = this.identityEpoch;
          this.teamProfileView = { key, element: teamProfilePanel({
            api: this.api,
            ui: this.viewControls(),
            project,
            models: this.data.models,
            canManage: this.canConfigureTeam(),
            current: () => !this.disposed && this.identityEpoch === epoch && !!this.data?.projects.some((p) => p.id === project.id),
            saved: () => this.refresh(),
            modal: this.modal.bind(this),
            canUse: (model, authority) => this.usableRoute(model, authority === "write") && this.routeCompatible(model) && this.account(model.accountId)?.accessPolicy?.permissions.orchestrate !== false,
            unavailableReason: (model) => {
              const account = this.account(model.accountId);
              if (account?.accessPolicy?.permissions.orchestrate === false) return account.accessPolicy.reason;
              if (account?.accessIssue) return account.accessIssue.message;
              if (model.archived) return this.english ? "This model has been archived." : "Questo modello \xE8 stato archiviato.";
              if (model.discoveryStatus === "missing") return this.english ? "This model was not found in the latest catalog." : "Questo modello non \xE8 presente nell\u2019ultimo catalogo.";
              return this.routeCompatible(model) ? this.english ? "Not compatible with this execution class or connection." : "Non compatibile con questa classe o connessione." : this.t("La CLI richiede un workspace locale autorizzato.");
            }
          }) };
        }
        page.append(this.teamProfileView.element);
        page.append(this.el("h3", "", this.english ? "Orchestration and review" : "Orchestrazione e revisione"));
      }
      const grid = this.el("div", "agent-roster");
      for (const [role, icon, description] of [
        ["primary", "layers", "Pianifica il lavoro e coordina la squadra."],
        ["coder", "code", "Modifica i file nel workspace autorizzato."],
        ["researcher", "search", "Raccoglie le fonti e ispeziona il progetto."],
        ["reviewer", "shield", "Rilegge le modifiche e registra la revisione."]
      ]) {
        if (dynamicTeam && (role === "researcher" || role === "coder")) continue;
        const card = this.el("article", "agent-role");
        card.dataset.agentRole = role;
        const title = this.el("h3");
        title.append(this.icon(icon), this.document.createTextNode(this.roleLabels[role]));
        card.append(title, this.el("p", "", this.t(description)));
        const model = this.route(project.routes[role]);
        if (model) card.append(this.el("strong", "agent-model", model.label));
        else card.append(this.el("span", "agent-unassigned", this.t("Nessun modello assegnato")));
        if (role === "coder" || role === "researcher") {
          const authorized = new Set(project.taskModelPool?.[role]);
          const listed = this.taskPoolChoices(role, project.targetId).filter((choice) => choice.ids.some((id) => authorized.has(id))).map((choice) => choice.label);
          if (listed.length) card.append(this.el("p", "fine-print", this.t`Modelli per task · ${listed.join(", ")}`));
        }
        if (this.canConfigureTeam()) {
          const choices = this.data.models.filter((m) => this.account(m.accountId)?.accessPolicy?.permissions.orchestrate !== false && this.provider(m.providerId)?.enabled && this.account(m.accountId)?.status !== "error" && !m.archived && m.discoveryStatus !== "missing" && this.usableRoute(m, role === "coder", role === "primary") && this.routeCompatible(m) && (role !== "coder" || ["codex", "antigravity"].includes(this.provider(m.providerId)?.kind ?? "") || m.capabilities.includes("tools")));
          const editKey = project.id + ":" + role;
          const pending = this.roleEdits.get(editKey);
          const selected = pending && choices.some((m) => m.id === pending) ? pending : model?.id;
          const pick = this.select([{ value: "", label: this.t("Seleziona modello") }, ...this.groupedOptions(choices, selected)], selected);
          pick.id = "agent-pick-" + role;
          pick.setAttribute("aria-label", this.roleLabels[role]);
          const save = this.button(this.t("Assegna"), () => this.assignRole(role, pick.value), { className: "button small", disabled: !pick.value || pick.value === project.routes[role] });
          pick.addEventListener("change", () => {
            this.roleEdits.set(editKey, pick.value);
            save.disabled = !pick.value || pick.value === project.routes[role];
          });
          const form = this.el("div", "agent-assignment");
          form.append(pick, save);
          card.append(form);
        }
        grid.append(card);
      }
      page.append(grid);
      const header = this.el("div", "section-heading");
      header.append(this.el("h3", "", this.t("Missioni e attivit\xE0")));
      if (this.operator) header.append(this.button(this.t("Prepara missione"), () => {
        this.setView("control");
        this.q("#mode-select").value = "mission";
        this.updateComposer();
        this.q("#message-input").focus();
      }, { className: "button small", icon: "plus" }));
      page.append(header);
      const runs = this.data.runs.filter((r) => r.projectId === project.id && r.mode === "mission").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      if (!runs.length) page.append(this.info(this.t("Le attivit\xE0 appariranno qui quando avvierai la prima missione.")));
      if (runs.length) {
        const filter = this.select([{ value: "recent", label: this.t("Missioni recenti") }, { value: "open", label: this.t("Solo missioni aperte") }], this.agentRunFilter);
        filter.id = "agent-run-filter";
        filter.setAttribute("aria-label", this.t("Filtra missioni"));
        filter.addEventListener("change", () => {
          this.agentRunFilter = filter.value;
          this.missionLimit = 6;
          this.renderPage();
        });
        page.append(filter);
      }
      const visible = this.agentRunFilter === "open" ? runs.filter((r) => !closedRunStatuses.has(r.status)) : runs;
      if (runs.length && !visible.length) page.append(this.info(this.t("Nessuna missione aperta.")));
      for (const run of visible.slice(0, this.missionLimit)) {
        const item = this.el("article", "agent-run");
        const heading = this.el("div", "row spread");
        heading.append(this.el("h4", "", run.goal), this.pill(run.status));
        item.append(heading);
        const tasks = this.el("div", "agent-task-list");
        for (const task of run.tasks.slice(0, 12)) {
          const label = [task.roleDefinition?.name ?? this.roleLabels[task.role], task.label, this.labels[taskPaused(task) ? "paused" : task.status] ?? task.status].join(" \xB7 ");
          const action = this.button(label, () => {
            this.openRun(run, "control");
            if (this.conversationId !== run.conversationId) return;
            this.taskId = task.id;
            this.taskTab = "output";
            this.renderTeam();
            this.savePosition();
            this.q("#task-detail").scrollIntoView?.({ block: "nearest" });
          }, { className: "agent-task", icon: "arrow" });
          tasks.append(action);
        }
        if (run.tasks.length > 12) tasks.append(this.el("span", "fine-print", this.english ? `+${run.tasks.length - 12} tasks in the mission inspector` : `+${run.tasks.length - 12} attivit\xE0 nel dettaglio della missione`));
        item.append(tasks, this.button(this.t("Apri missione"), () => this.openRun(run, "journey"), { className: "text-button" }));
        page.append(item);
      }
      if (visible.length > this.missionLimit) page.append(this.button(this.t("Mostra altre missioni"), () => {
        this.missionLimit += 12;
        this.renderPage();
      }));
      else if (this.historyCursor) page.append(this.button(this.t("Carica attivit\xE0 precedenti"), () => this.loadHistory(), { disabled: this.historyLoading }));
    }
    renderConnections(page) {
      page.append(this.pageIntro(this.t("Account e connessioni"), this.english ? "Manage accounts and see which providers are available." : "Gestisci gli account e vedi quali sorgenti sono disponibili.", this.t("CONNESSIONI"), this.button(this.t("Collega un account"), () => this.connectionDialog(), { className: "button primary", icon: "plus", disabled: !this.canWrite })));
      const search = this.input("search", this.accountSearch, this.t("Cerca provider, account o modello\u2026"));
      search.id = "accounts-search";
      search.classList.add("accounts-search");
      search.setAttribute("aria-label", this.t("Cerca nelle connessioni"));
      search.addEventListener("input", () => {
        this.accountSearch = search.value;
        this.renderPage();
      });
      const toolbar = this.el("div", "row accounts-toolbar");
      toolbar.append(search);
      if (this.data?.workbenchFeatures?.accountRouting && this.data.user.id !== "guest") {
        toolbar.append(this.button(this.t("Quote e priorit\xE0"), () => {
          const { body } = this.modal(this.t("Quote e priorit\xE0"), this.t("Confronta gli account dello stesso modello e configura le regole del proprietario."), "account-routing-dialog");
          renderAccountRoutingSettings(body, this.api, () => this.data, () => this.refresh(), this.document.documentElement.lang === "en" ? "en" : "it");
        }, { icon: "settings" }));
      }
      if (this.data?.user.id !== "guest") toolbar.append(this.button(this.t("Consumi"), () => this.usageDialog(), { icon: "activity" }));
      page.append(toolbar);
      const copilot = this.el("div", "copilot-config");
      const downloadLabel = this.t("Scarica JSON per Copilot Chat");
      const hint = this.el("small", "fine-print", this.t("Aggiungi il gruppo yed1z ai modelli di VS Code e configura la tua chiave yed1z."));
      hint.id = "copilot-config-help";
      if (this.api.native) {
        const button = this.button(downloadLabel, () => this.api.downloadCopilotConfig?.(), { icon: "download" });
        button.setAttribute("aria-describedby", hint.id);
        copilot.append(button);
      } else {
        const link = this.el("a", "button", downloadLabel);
        link.href = "/downloads/chatLanguageModels.json";
        link.download = "chatLanguageModels.json";
        link.setAttribute("aria-describedby", hint.id);
        link.prepend(this.icon("download"));
        copilot.append(link);
      }
      copilot.append(hint);
      page.append(copilot);
      const query = this.accountSearch.trim().toLocaleLowerCase();
      const grid = this.el("div", "cards-grid");
      for (const provider of this.data.providers) {
        const origin = inferenceOrigin(provider);
        const providerSearch = [provider.label, provider.kind, provider.tag, provider.baseUrl, origin, origin === "local" ? this.t("Locale") : ""].join(" ").toLocaleLowerCase();
        const providerAccounts = this.data.accounts.filter((item) => item.providerId === provider.id);
        const accounts = providerSearch.includes(query) ? providerAccounts : providerAccounts.filter((account) => [account.label, this.labels[account.status], this.data.user.id === account.ownerId ? this.t("personale") : "", account.shared ? this.t("condiviso") : "", ...this.data.models.filter((model) => model.accountId === account.id).flatMap((route) => [route.label, route.model, ...route.capabilities])].join(" ").toLocaleLowerCase().includes(query));
        if (query && !accounts.length && !providerSearch.includes(query)) continue;
        const card = this.el("article", "card connection-card"), heading = this.el("div", "row"), copy = this.el("div", "grow");
        const source = this.el("p", "provider-kind");
        source.append(this.inferenceBadge(origin), this.el("span", "", provider.kind));
        copy.append(this.el("h3", "", provider.label), source);
        heading.append(this.el("div", "provider-logo", initials(provider.label)), copy, this.pill(provider.enabled ? "ready" : "unknown", provider.enabled ? this.t("Configurato") : this.t("Disabilitato")));
        card.append(heading);
        for (const account of accounts) {
          const owned = account.ownerId === this.data.user.id;
          const native = provider.kind === "codex" || provider.kind === "antigravity";
          const scope = account.shared ? this.t("condiviso") : !owned || account.grantedUserIds?.length ? this.t("delegato") : this.t("personale");
          const row = this.el("section", "connection-account");
          const status = account.accessIssue?.kind === "authentication" || native && account.status === "unknown" ? this.english ? "Sign-in needed" : "Accesso richiesto" : account.catalogProblem ? this.english ? "Catalogue unavailable" : "Catalogo non raggiungibile" : void 0;
          const accountRow = this.el("div", "account-row");
          accountRow.append(this.el("strong", "", account.label), this.pill(account.catalogProblem ? "unknown" : account.status, status));
          row.append(accountRow);
          const models = this.data.models.filter((item) => item.accountId === account.id);
          const found = models.filter((model) => model.discoveryStatus === "present").length;
          row.append(this.el("p", "fine-print", [
            scope,
            this.english ? `${found} in catalogue` : `${found} a catalogo`,
            account.catalogObservedAt && (this.english ? `Updated ${this.relativeTime(account.catalogObservedAt)}` : `Aggiornato ${this.relativeTime(account.catalogObservedAt)}`)
          ].filter(Boolean).join(" \xB7 ")));
          if (account.accessIssue) row.append(this.el("p", "fine-print", account.accessIssue.message));
          const details = this.el("details", "account-connection-details");
          details.open = this.expandedAccountDetails.has(account.id);
          details.addEventListener("toggle", () => {
            if (!details.isConnected) return;
            if (details.open) this.expandedAccountDetails.add(account.id);
            else this.expandedAccountDetails.delete(account.id);
          });
          details.append(this.el("summary", "", this.english ? "Models and quota" : "Modelli e quote"), this.quotaElement(account));
          if (provider.baseUrl) details.append(this.el("p", "provider-url", provider.baseUrl));
          if (account.quotaDomain && owned) details.append(this.el("p", "fine-print", this.t`Dominio quota · ${account.quotaDomain}`));
          const tags = this.el("div", "model-tags");
          for (const model of models.filter((item) => item.discoveryStatus !== "missing")) tags.append(this.button(model.label, () => this.modelSettingsDialog(model), { className: "model-tag", title: this.operator ? this.t("Configura capacit\xE0 del modello") : this.t("Stato e capacit\xE0 del modello") }));
          details.append(tags);
          const readiness = this.data?.connectionHealth?.filter((value) => value.accountId === account.id) ?? [];
          if (readiness.length) details.append(this.el("p", "fine-print", this.t`${readiness.filter((value) => value.stage === "chat" || value.stage === "tools").length}/${readiness.length} modelli con risposta verificata`));
          const accessNote = providerAccessNotice(this.document, provider, account);
          if (accessNote) details.append(accessNote);
          const actions = this.el("div", "card-actions");
          actions.append(this.button(this.t("Scegli modello"), () => this.modelDialog(void 0, account.id), { className: "button small", icon: "chip", disabled: !owned && !models.length }));
          if (owned && this.canWrite && (!native || this.operator)) {
            actions.append(this.button(this.t("Modifica"), () => this.editAccountDialog(provider, account), { className: "button small subtle" }));
            if (native && (account.status === "unknown" || account.accessIssue?.kind === "authentication")) actions.append(this.button(this.t`Accedi a ${provider.kind === "codex" ? "Codex" : "Antigravity"}`, () => this.startAccountLogin(account.id), { className: "button small subtle" }));
            if (account.accessIssue && !native && this.operator && !provider.resourceGroupIds.length && !provider.nodeIds.length && models.some((model) => !model.resourceGroupIds.length && !model.nodeIds.length)) actions.append(this.button(this.english ? "Restore access" : "Ripristina accesso", () => this.accessReviewDialog(account, models), { className: "button small subtle" }));
            if (this.operator && account.accessPolicy?.permissions.delegate !== false) details.append(this.button(this.t("Accesso"), () => this.delegatesDialog(account, native), { className: "text-button", icon: "people" }));
          }
          row.append(actions, details);
          card.append(row);
        }
        if (!accounts.length) card.append(this.el("p", "fine-print", this.t("Nessun account collegato.")));
        card.append(this.button(this.t("Aggiungi account"), () => this.connectionDialog(provider), { className: "text-button", disabled: !this.canWrite || ["codex", "antigravity"].includes(provider.kind) && !this.operator }));
        grid.append(card);
      }
      if (!grid.childElementCount) grid.append(this.el("p", "empty", query ? this.t("Nessuna connessione corrisponde alla ricerca.") : this.t("Collega il primo provider.")));
      page.append(grid, this.info(this.t("Le quote sono quelle osservate dal provider, con la data dell\u2019ultimo aggiornamento. Una quota sconosciuta non significa illimitata. Il cambio account conserva la conversazione e non ripete automaticamente azioni gi\xE0 eseguite.")));
      if (this.data.user.role === "admin") {
        const section = this.el("section", "page-section");
        const heading = this.el("div", "section-heading");
        heading.append(this.el("h3", "", this.t("Utenti della control room")), this.button(this.t("Gestisci utenti"), () => this.usersDialog(), { icon: "people" }));
        section.append(heading, this.el("p", "fine-print", this.t("Identit\xE0, accessi e ruoli sono verificati sul server. Le conversazioni personali restano separate.")));
        page.append(section);
      }
    }
    editAccountDialog(provider, account) {
      const native = ["codex", "antigravity"].includes(provider.kind);
      const { dialog, body } = this.modal(this.english ? `Edit ${account.label}` : `Modifica ${account.label}`, provider.label, "account-edit-dialog");
      const epoch = this.identityEpoch;
      const form = this.el("form"), name = this.input("text", account.label), error = this.el("p", "form-error");
      name.required = true;
      name.maxLength = 120;
      error.hidden = true;
      error.setAttribute("role", "alert");
      form.append(this.field(this.english ? "Account name" : "Nome account", name));
      if (account.suggestedLabel && account.suggestedLabel !== account.label) form.append(this.button(
        this.english ? `Use ${account.suggestedLabel}` : `Usa ${account.suggestedLabel}`,
        () => {
          name.value = account.suggestedLabel;
          name.focus();
        },
        { className: "text-button" }
      ));
      const secret = this.input(this.api.native ? "checkbox" : "password");
      secret.autocomplete = "off";
      if (!native) {
        const keyOptions = this.el("details", "advanced");
        keyOptions.append(
          this.el("summary", "", this.english ? "Replace API key" : "Cambia chiave API"),
          this.field(this.api.native ? this.english ? "Enter a new key in VS Code" : "Inserisci una nuova chiave in VS Code" : "API key", secret)
        );
        form.append(keyOptions);
      }
      const quotaDomain = this.input("text", account.quotaDomain ?? "");
      quotaDomain.maxLength = 120;
      if (this.operator && provider.kind !== "antigravity") {
        const options = this.el("details", "advanced");
        options.append(this.el("summary", "", this.english ? "Quota settings" : "Impostazioni quota"), this.field(this.t("Dominio quota condiviso"), quotaDomain));
        form.append(options);
      }
      const save = this.el("button", "button primary", this.english ? "Save changes" : "Salva modifiche");
      save.type = "submit";
      const endpoint = "/api/accounts/" + encodeURIComponent(account.id);
      const actions = this.el("div", "row actions");
      actions.append(save, this.button(this.english ? "Remove from yed1z" : "Rimuovi da yed1z", () => {
        dialog.close();
        this.confirm(
          this.english ? `Remove ${account.label}?` : `Rimuovere ${account.label}?`,
          this.english ? "yed1z stops using this account. Conversation history stays available." : "yed1z smette di usare questo account. Lo storico delle conversazioni resta disponibile.",
          async () => {
            if (epoch !== this.identityEpoch) return;
            await this.api.request("DELETE", endpoint);
            if (epoch === this.identityEpoch) await this.refresh();
          }
        );
      }, { className: "button subtle" }));
      if (native && (!account.accessIssue || account.accessIssue.kind === "authentication")) actions.append(this.button(
        this.english ? "Sign in again" : "Accedi di nuovo",
        () => {
          dialog.close();
          return this.startAccountLogin(account.id);
        },
        { className: "button subtle" }
      ));
      form.append(error, actions);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(save, error, async () => {
          await this.api.request("PATCH", endpoint, { label: name.value, ...this.operator && provider.kind !== "antigravity" && quotaDomain.value !== (account.quotaDomain ?? "") ? { quotaDomain: quotaDomain.value } : {}, ...!native && (this.api.native ? secret.checked ? { requestSecret: true } : {} : secret.value ? { secret: secret.value } : {}) });
          secret.value = "";
          if (epoch !== this.identityEpoch) return;
          dialog.close();
          await this.refresh();
        });
      });
      name.focus();
      name.select();
    }
    accessReviewDialog(account, models) {
      if (!account.accessIssue) return;
      const issue = account.accessIssue, epoch = this.identityEpoch;
      const { dialog, body } = this.modal(this.english ? "Verify restored provider access" : "Verifica accesso al provider ripristinato", this.english ? "After resolving the restriction with the provider, run one recorded chat test using this account. It can consume quota. An unsuccessful test keeps the restriction active." : "Dopo aver risolto la restrizione con il provider, esegui una sola prova chat registrata su questo account. Pu\xF2 consumare quota. Un esito negativo mantiene la restrizione attiva.");
      const candidates = models.filter((model) => model.enabled && !model.archived && model.discoveryStatus !== "missing" && !model.resourceGroupIds.length && !model.nodeIds.length);
      const form = this.el("form"), route = this.select(candidates.map((model) => ({ value: model.id, label: model.label })), candidates[0]?.id);
      route.required = true;
      const note = this.el("textarea");
      note.rows = 4;
      note.required = true;
      note.minLength = 20;
      note.maxLength = 2e3;
      const error = this.el("p", "form-error"), submit = this.el("button", "button primary", this.english ? "Run one access test" : "Esegui una prova di accesso");
      submit.type = "submit";
      submit.disabled = !route.options.length;
      form.append(this.field(this.t("Modello"), route), this.field(this.english ? "How the restriction was resolved" : "Come \xE8 stata risolta la restrizione", note), error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        void this.formAction(submit, error, async () => {
          await this.api.request("POST", `/api/accounts/${encodeURIComponent(account.id)}/access-review`, { expectedIssueObservedAt: issue.observedAt, routeId: route.value, note: note.value });
          if (epoch !== this.identityEpoch || this.disposed) return;
          dialog.close();
          await this.refresh();
          this.toast(this.english ? "Chat access verified. Tool verification is separate." : "Accesso chat verificato. La verifica degli strumenti resta separata.");
        });
      });
    }
    async delegatesDialog(account, native) {
      const { dialog, body } = this.modal(this.t`Accesso a ${account.label}`, this.t("Scegli quali identit\xE0 possono usare la connessione. La gestione delle credenziali rimane al proprietario."));
      const path = `/api/accounts/${encodeURIComponent(account.id)}/delegates`;
      const status = this.el("p", "fine-print", this.t("Caricamento degli accessi\u2026"));
      status.setAttribute("role", "status");
      body.append(status);
      let access;
      try {
        access = await this.api.request("GET", path);
      } catch (error2) {
        if (dialog.isConnected) {
          status.className = "form-error";
          status.textContent = this.errorMessage(error2);
        }
        return;
      }
      if (!dialog.isConnected) return;
      status.remove();
      const form = this.el("form");
      const shared = this.input("checkbox");
      shared.checked = !native && access.shared;
      if (!native) form.append(this.field(this.t("Accesso per tutti gli utenti abilitati del coordinator"), shared));
      const search = this.input("search", "", this.t("Cerca nome o ruolo"));
      search.setAttribute("aria-label", this.t("Cerca un utente da autorizzare"));
      const list = this.el("fieldset", "delegate-list");
      list.append(this.el("legend", "", this.t("Persone autorizzate esplicitamente")));
      const selected = new Set(access.userIds.filter((id) => access.eligible.some((user) => user.id === id)));
      const options = access.eligible.map((user) => {
        const check = this.input("checkbox");
        check.checked = selected.has(user.id);
        const label = `${user.name} \xB7 ${this.roleLabels[user.role] ?? user.role}`;
        const row = this.field(label, check);
        row.classList.add("delegate");
        list.append(row);
        check.addEventListener("change", () => {
          if (check.checked) selected.add(user.id);
          else selected.delete(user.id);
        });
        return { row, label };
      });
      search.addEventListener("input", () => {
        const query = search.value.trim().toLocaleLowerCase();
        for (const option of options) option.row.hidden = !option.label.toLocaleLowerCase().includes(query);
      });
      if (!options.length) list.append(this.el("p", "fine-print", this.t("Non ci sono altri utenti autorizzabili.")));
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      const save = this.el("button", "button primary", this.t("Salva accesso"));
      save.type = "submit";
      form.append(search, list, error, save);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(save, error, async () => {
          await this.api.request("PUT", path, { userIds: [...selected], shared: shared.checked });
          dialog.close();
          await this.refresh();
        });
      });
      search.focus();
    }
    async usageDialog() {
      if (!this.data || this.data.user.id === "guest") return;
      const { dialog, body } = this.modal(this.t("Consumi"), this.t("Riepilogo del gateway, delle conversazioni e degli archivi importati."));
      const status = this.el("p", "fine-print", this.t("Caricamento consumi\u2026"));
      status.setAttribute("role", "status");
      body.append(status);
      let report;
      try {
        report = await this.api.request("GET", "/api/usage");
      } catch (error) {
        if (dialog.isConnected) {
          status.className = "form-error";
          status.textContent = this.errorMessage(error);
        }
        return;
      }
      if (!dialog.isConnected) return;
      status.remove();
      for (const [name, values] of [["Gateway API", report.gateway], [this.t("Conversazioni"), report.conversationTurns], [this.t("Chiamate degli agenti nelle missioni"), report.missionCalls ?? []], [this.t("Prove dei collegamenti"), report.connectionChecks ?? []]]) {
        body.append(this.el("h3", "", name));
        body.append(this.table(["Account", this.t("Modello"), this.t("Richieste"), this.t("Input misurati"), this.t("Input token"), this.t("Output token")], values.map((row) => [
          this.account(row.account ?? void 0)?.label ?? row.account ?? "\u2014",
          this.route(row.route ?? void 0)?.label ?? row.route ?? "\u2014",
          this.value(row.requests),
          this.value(row.measuredRequests),
          this.value(row.inputTokens),
          this.value(row.outputTokens)
        ])));
      }
      body.append(this.el("p", "fine-print", this.t("I token si riferiscono alle richieste misurate. \u2014 indica un dato assente.")));
      for (const legacy of report.legacy) {
        const details = this.el("details", "advanced usage-import");
        details.append(this.el("summary", "", this.t`Storico importato · ${this.dateTime(legacy.importedAt)}`), this.el("p", "fine-print", legacy.source));
        const totals = legacy.totals && typeof legacy.totals === "object" ? Object.entries(legacy.totals).filter(([, amount]) => typeof amount === "number") : [];
        details.append(this.table([this.t("Misura nell\u2019archivio"), this.t("Valore")], totals.map(([key, amount]) => [key.replaceAll("_", " "), this.value(amount)])));
        if (legacy.days && typeof legacy.days === "object") details.append(this.el("p", "fine-print", this.t`${Object.keys(legacy.days).length} giorni registrati`));
        body.append(details);
      }
    }
    quotaElement(account) {
      const element = this.el("div", "quota-meter");
      const quota = account.quota;
      if (!quota) {
        element.append(this.el("p", "fine-print", this.t("Quota: non comunicata dal provider")));
        return element;
      }
      for (const window2 of quota.windows ?? []) {
        const observedAt = window2.observedAt ?? quota.observedAt;
        const expired = window2.resetAt && Date.parse(window2.resetAt) <= Date.now();
        const remaining = expired || window2.usedPercent === void 0 ? void 0 : Math.max(0, 100 - window2.usedPercent);
        const label = this.el("div", "meter-label");
        label.append(
          this.el("span", "", quotaWindowLabel(window2, this.english ? "en" : "it")),
          this.el("span", "mono", remaining === void 0 ? this.t("Quota ignota") : this.t`${this.value(remaining, "%")} disponibile`)
        );
        element.append(label, this.progress(remaining));
        if (window2.resetAt) {
          const reset = this.el("p", "fine-print", `Reset ${this.dateTime(window2.resetAt)}`);
          reset.title = this.t`Osservata ${this.relativeTime(observedAt)}`;
          element.append(reset);
        }
      }
      if (quota.remainingRequests !== void 0) element.append(this.el("p", "fine-print", this.t`${this.formatNumber(quota.remainingRequests)} richieste residue`));
      if (quota.remainingTokens !== void 0) element.append(this.el("p", "fine-print", this.t`${this.formatNumber(quota.remainingTokens)} token residui`));
      if (quota.cooldownUntil) element.append(this.el("p", "fine-print", this.t`Nuovo tentativo ${this.relativeTime(quota.cooldownUntil)}`));
      const stale = Date.now() - new Date(quota.observedAt).getTime() > 3e5;
      element.append(this.el("p", "fine-print", this.t`Osservata ${this.relativeTime(quota.observedAt)}${stale ? this.t(" \xB7 dato non recente") : ""}`));
      return element;
    }
    renderReleases(page) {
      page.append(this.pageIntro(this.t("Una consegna dimostrabile."), this.t("Risultati, verifiche e rilascio sono passi distinti. Ogni missione conserva le evidenze che permettono di decidere cosa portare in produzione."), this.t("CONSEGNE E PRODUZIONE")));
      const runs = this.data.runs.filter((item) => item.projectId === this.projectId && item.mode === "mission").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const run of runs) {
        const card = this.el("article", "release-card");
        const heading = this.el("div", "row spread");
        heading.append(this.el("h3", "", run.goal), this.pill(run.status));
        card.append(heading);
        if (run.summary || run.error) card.append(this.el("p", "release-goal", run.summary ?? run.error));
        const evidence = this.data.evidence.filter((item) => item.runId === run.id);
        const evidenceList = this.el("div", "release-evidence");
        for (const item of evidence) {
          const element = this.el("article", "evidence-item");
          const title = this.el("div", "row");
          title.append(this.el("i", `status-dot ${item.ok ? "good" : "error"}`), this.el("strong", "", item.title));
          element.append(title, this.el("p", "", `${item.kind} \xB7 ${this.relativeTime(item.createdAt)}`), this.button(this.t("Leggi risultato"), () => this.textDialog(item.title, item.output), { className: "text-button" }));
          evidenceList.append(element);
        }
        if (!evidence.length) evidenceList.append(this.el("p", "fine-print", this.t("Nessuna evidenza registrata. La consegna non \xE8 ancora verificata.")));
        card.append(evidenceList);
        this.renderWorktree(card, run);
        const actions = this.el("div", "row actions");
        actions.append(this.button(this.t("Apri missione"), () => this.openRun(run, "journey"), { icon: "people", className: "button small" }));
        if (run.status === "awaiting_release") actions.append(this.button(this.t("Esamina e rilascia"), () => this.releaseDialog(run), { icon: "rocket", className: "button small primary", disabled: !this.operator || !run.verificationPassed || !!run.worktree && run.worktree.state !== "promoted" }));
        const label = run.releasedAt ? this.t`Rilascio registrato ${this.relativeTime(run.releasedAt)}` : run.verificationPassed ? this.t("Verifica superata") : this.t("Verifica di produzione non superata");
        actions.append(this.el("span", "fine-print", label));
        card.append(actions);
        page.append(card);
      }
      if (!runs.length) page.append(this.el("p", "empty", this.t("Le missioni del progetto compariranno qui con i risultati e le verifiche.")));
      const project = this.project;
      if (project) page.append(this.info(project.deploymentRecipeId ? this.t`Ricetta di rilascio configurata: ${project.deploymentRecipeId}. Il rilascio richiede verifiche riuscite e un’autorizzazione esplicita.` : this.t("Nessuna ricetta di rilascio configurata per questo progetto. Puoi preparare e verificare il lavoro; l\u2019operatore deve definire un percorso di deploy e controllo dell\u2019esito.")));
    }
    table(headers, rows) {
      const wrapper = this.el("div", "table-wrap");
      wrapper.tabIndex = 0;
      wrapper.setAttribute("role", "region");
      wrapper.setAttribute("aria-label", headers.join(" \xB7 "));
      const table = this.el("table", "data-table");
      const thead = this.el("thead");
      const header = this.el("tr");
      for (const text of headers) header.append(this.el("th", "", text));
      thead.append(header);
      const tbody = this.el("tbody");
      for (const values of rows) {
        const row = this.el("tr");
        for (const text of values) row.append(this.el("td", "", text));
        tbody.append(row);
      }
      if (!rows.length) {
        const row = this.el("tr");
        const cell = this.el("td", "empty", this.t("Nessun dato disponibile."));
        cell.colSpan = headers.length;
        row.append(cell);
        tbody.append(row);
      }
      table.append(thead, tbody);
      wrapper.append(table);
      return wrapper;
    }
    info(text) {
      const info = this.el("div", "info-card");
      info.append(this.icon("info"), this.el("p", "", text));
      return info;
    }
    modal(title, description = "", className = "") {
      return openDialog(this.root, { title, description, className, closeLabel: this.t("Chiudi"), closeIcon: this.icon("close") });
    }
    showLogin() {
      if (this.loginDialog?.isConnected) return;
      const guest = this.data?.user.id === "guest";
      this.subscription?.();
      this.subscription = void 0;
      const { dialog, body } = this.modal(this.t("La tua control room."), "", "login-dialog");
      this.loginDialog = dialog;
      dialog.querySelector(".dialog-header")?.remove();
      body.append(this.el("div", "login-symbol", "y"), this.el("div", "eyebrow", "YED1Z CONTROL ROOM"), this.el("h1", "", this.t("Tutto il lavoro, connesso.")), this.el("p", "login-note", this.t("Accedi al tuo spazio per ritrovare progetti, conversazioni e la tua squadra di agenti.")));
      body.prepend(this.button(this.document.documentElement.lang === "en" ? "IT" : "EN", () => this.toggleLanguage(), { className: "button subtle login-language", title: this.q("#language-switch").title }));
      const returnView = this.view;
      const dismiss = () => {
        dialog.close();
        this.loginDialog = void 0;
        this.setView(returnView);
        void this.refresh();
      };
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        if (guest) dismiss();
      });
      body.append(this.button(this.t("Manuale interattivo"), () => {
        const help = this.modal(this.t("Manuale interattivo"), "", "login-guide");
        renderManual(help.body, {
          language: this.document.documentElement.lang === "en" ? "en" : "it",
          version: this.data?.version,
          onNavigate: (destination) => {
            help.dialog.close();
            if (!guest || destination !== "models" && destination !== "infrastructure") return;
            dialog.close();
            this.loginDialog = void 0;
            this.setView(destination);
            void this.refresh();
          }
        });
      }, { className: "text-button login-guide-link", icon: "book" }));
      if (guest) body.append(this.button(this.t(returnView === "infrastructure" ? "Torna al monitor pubblico" : "Torna alla vista precedente"), dismiss, { className: "button subtle full" }));
      if (this.api.native) {
        body.append(this.el("p", "fine-print", this.t("Indirizzo e chiave del gateway si configurano nella finestra sicura di VS Code.")), this.button(this.t("Configura connessione"), () => this.api.configure?.(), { className: "button primary full", icon: "plug" }));
        return;
      }
      const form = this.el("form");
      const token = this.input("password", "", this.t("Chiave personale del gateway"));
      token.autocomplete = "current-password";
      token.required = true;
      const submit = this.el("button", "button primary full", this.t("Accedi"));
      submit.type = "submit";
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      form.append(this.field(this.t("Chiave di accesso"), token), error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const secret = token.value;
        token.value = "";
        error.hidden = true;
        submit.disabled = true;
        void this.api.request("POST", "/api/login", { token: secret }).then(async () => {
          dialog.close();
          this.loginDialog = void 0;
          await this.refresh(true);
        }).catch((reason) => {
          error.textContent = this.errorMessage(reason);
          error.hidden = false;
        }).finally(() => {
          submit.disabled = false;
        });
      });
      token.focus();
    }
    clearPrivateView() {
      this.workbench.clear();
      this.clearTeamJourney();
      this.conversationHistory.clear();
      this.teamProfileView = void 0;
      this.taskMailboxes.clear();
      this.runAccess.clear();
      this.runAccessLoading.clear();
      this.activityOpenRuns.clear();
      this.conversationPages.clear();
      this.projectSelections.clear();
      clearTimeout(this.threadSearchTimer);
      this.conversationPagingAvailable = true;
      this.identityEpoch++;
      this.messageHistory.clear();
      this.deliveryState = void 0;
      this.renderedMessages.clear();
      this.editorLookup = void 0;
      this.nativeStart = "project";
      this.draftSync?.dispose();
      this.draftSync = void 0;
      this.draftConflicts.clear();
      this.remotePosition = void 0;
      if (this.draftTimer) {
        clearTimeout(this.draftTimer);
        this.draftTimer = void 0;
      }
      this.subscription?.();
      this.subscription = void 0;
      if (this.refreshTimer) {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = void 0;
      }
      this.loading = void 0;
      this.data = void 0;
      this.connected = false;
      this.sending = false;
      this.creatingConversation = false;
      this.projectId = "";
      this.conversationId = "";
      this.runId = "";
      this.taskId = "";
      this.routeId = "";
      this.shortcutProvider = "";
      this.shortcutModel = "";
      this.renderedConversationId = "";
      this.view = "control";
      this.events = [];
      this.selectedAttachments = [];
      this.journeyEventId = void 0;
      this.journal.clear();
      this.journalLoading.clear();
      this.journalErrors.clear();
      this.historyLoading = false;
      this.historicRuns.clear();
      this.historicEvidence.clear();
      this.evidencePages.clear();
      this.historyCursor = void 0;
      this.threadLimit = 24;
      this.taskProgress.clear();
      this.telemetryHistory.clear();
      this.drafts.clear();
      this.routingOverrides.clear();
      this.searchResults = void 0;
      this.searchQuery = "";
      this.journeyQuery = "";
      this.accountSearch = "";
      this.expandedAccountDetails.clear();
      this.catalogQuery = "";
      this.catalogFamily = "";
      this.workspacePanel = void 0;
      this.sshPanel = void 0;
      this.manualKey = "";
      this.manualTopic = "";
      this.discovering.clear();
      this.roleEdits.clear();
      this.agentRunFilter = "recent";
      this.missionLimit = 6;
      this.autonomy = { maxIterations: 3, maxParallel: 3 };
      this.nextApproval = void 0;
      this.nextWorkspaceIsolation = void 0;
      this.customParallel = false;
      this.root.querySelectorAll("dialog").forEach((dialog) => dialog.close());
      this.loginDialog = void 0;
      for (const id of ["history", "messages", "team-body", "page-view", "fleet-ribbon", "task-detail", "project-select", "attachments-preview", "activity-strip", "composer-next"]) this.q(`#${id}`).replaceChildren();
      const scope = this.q("#project-workspace");
      scope.replaceChildren();
      scope.removeAttribute("title");
      scope.hidden = true;
      this.q("#manage-workspace").hidden = true;
      this.renderExecutionLocation();
      this.q("#composer-next").removeAttribute("data-blocker");
      this.q("#message-input").value = "";
      this.q("#history-search").value = "";
      this.q("#user-name").textContent = this.t("Il tuo spazio");
      this.q("#user-role").textContent = this.t("Non connesso");
      this.q("#user-avatar").textContent = "y";
      this.q("#breadcrumb").textContent = "yed1z";
      this.q("#conversation-subtitle").textContent = "";
      this.q("#team-footer-left").textContent = "";
      this.q("#team-footer-right").textContent = "";
      this.q("#banner").hidden = true;
      this.q("#toasts").replaceChildren();
      this.renderConnection();
      this.updateComposer();
      this.syncView();
    }
    async logout() {
      try {
        await this.api.request("POST", "/api/logout", {});
        this.clearPrivateView();
        this.showLogin();
      } catch (error) {
        this.showBanner(this.errorMessage(error), true);
      }
    }
    projectDialog(project, focus, suggestedTarget) {
      if (!this.data || !this.canWrite) return;
      const { dialog, body } = this.modal(project ? this.t("Impostazioni del progetto") : this.t("Un posto per il tuo prossimo risultato."), project ? this.t("Obiettivo, squadra e destinazione restano legati al progetto.") : this.t("Inizia con un nome e un orchestratore. Le impostazioni avanzate possono aspettare."));
      const dialogEpoch = this.identityEpoch, dialogProjectId = this.projectId;
      const form = this.el("form");
      const name = this.input("text", project?.name ?? "", this.t("Per esempio: AIR3, Portale clienti, Nuova API"));
      name.required = true;
      name.maxLength = 100;
      const description = this.el("textarea");
      description.value = project?.description ?? "";
      description.rows = 3;
      description.placeholder = this.t("Scopo, convenzioni e criteri di riuscita del progetto");
      const options = [{ value: "", label: this.t("Scegli al primo messaggio") }, ...this.groupedOptions(this.data.models.filter((item) => this.usableRoute(item)), project?.routes.primary)];
      const primary = this.select(options, project?.routes.primary ?? this.routeId);
      form.append(this.field(this.t("Nome del progetto"), name), this.field(this.t("Orchestratore primario (chat & pianificazione)"), primary));
      const roleInputs = {};
      const roles = this.el("div", "form-grid");
      for (const [role, label] of [["coder", this.t("Sviluppatore (scrittura codice)")], ["reviewer", this.t("Revisore (ispezione verifiche)")], ["researcher", this.t("Ricercatore (analisi & doc)")], ["embedding", this.t("Embedding memoria")]]) {
        const candidates = this.data.models.filter((item) => role === "embedding" ? item.enabled && item.capabilities.includes("embedding") : this.usableRoute(item, role === "coder", false));
        const choices = this.groupedOptions(candidates, project?.routes[role]);
        const input = this.select([{ value: "", label: role === "embedding" ? this.t("Solo ricerca lessicale") : this.t("Come l\u2019orchestratore") }, ...choices], project?.routes[role] ?? "");
        roleInputs[role] = input;
        roles.append(this.field(label, input));
      }
      form.append(this.el("div", "field-label", this.t("Squadra e modelli specializzati")), roles);
      let routing = { ...project?.routing ?? { strategy: "auto", accountSelection: "same-model", fallbackRouteIds: [] }, fallbackRouteIds: [...project?.routing?.fallbackRouteIds ?? []] };
      form.append(this.routingEditor(routing, (value) => {
        routing = value;
      }));
      const editorScoped = this.editorWorkspaceEnabled;
      const advanced = this.el("details", "advanced");
      advanced.append(this.el("summary", "", editorScoped ? this.english ? "Verification and commands" : "Verifiche e comandi" : this.t("Server e cartella")));
      advanced.open = focus === "execution";
      advanced.append(this.field(this.t("Obiettivo e convenzioni"), description));
      const newPersonal = !project && !!this.data.workspaces && this.operator;
      const currentArea = this.data.workspaces?.find((area) => area.id === this.project?.workspaceId && area.ownerId === this.data.user.id && area.kind === "personal");
      const target = this.select([{ value: "", label: newPersonal ? this.english ? "Personal chat workspace" : "Workspace personale per la chat" : this.t("Nessuna esecuzione su filesystem") }, ...this.data.targets.map((item) => ({ value: item.id, label: (this.data.nodes.find((node) => node.id === item.nodeId)?.label ?? item.label) + (item.kind === "ssh" ? " \xB7 SSH" : " \xB7 coordinator") }))], suggestedTarget ?? project?.targetId ?? (newPersonal ? currentArea?.targetId : "") ?? "");
      if (newPersonal && !editorScoped) {
        const choice = this.field(this.english ? "Workspace for this project" : "Workspace di questo progetto", target, this.english ? "Select a server to create an isolated project directory in your personal workspace." : "Scegli un server per creare una cartella isolata per il progetto nel tuo workspace personale.");
        form.insertBefore(choice, form.firstElementChild);
      }
      const workspace = this.input("text", suggestedTarget && suggestedTarget !== project?.targetId ? "" : project?.workspace ?? "", this.t("Percorso relativo alla radice autorizzata"));
      let pickedWorkspace;
      let savedProject;
      const pickedPath = this.el("p", "fine-print");
      if (this.operator && this.data.workbenchFeatures?.serverExplorer && !editorScoped) {
        const browse = this.button(this.api.native ? this.english ? "Use a folder open in VS Code\u2026" : "Usa una cartella aperta in VS Code\u2026" : this.english ? "Browse server folders\u2026" : "Sfoglia cartelle del server\u2026", () => this.workbench.openFolderPicker({
          serverId: target.value ? "configured:" + target.value : void 0,
          onSelect: (selection) => {
            pickedWorkspace = selection;
            if (selection.targetId) target.value = selection.targetId;
            workspace.value = selection.relativePath ?? "";
            pickedPath.textContent = selection.path;
            const changed = this.document.createEvent("Event");
            changed.initEvent("change", true, false);
            target.dispatchEvent(changed);
          }
        }), { icon: "file" });
        advanced.append(browse, pickedPath);
        workspace.addEventListener("input", () => {
          pickedWorkspace = void 0;
          pickedPath.textContent = "";
        });
      }
      const isolation = this.select([{ value: "shared", label: this.t("Workspace del progetto") }, { value: "git-worktree", label: this.t("Checkout Git separato per missione") }], project?.workspaceIsolation ?? "shared");
      if (this.operator && !newPersonal && !editorScoped) advanced.append(this.field(this.t("Macchina di esecuzione"), target, this.t("La macchina che esegue i tool pu\xF2 essere diversa da quella che fornisce inferenza.")));
      if (this.operator) {
        if (!editorScoped) advanced.append(this.field(this.t("Cartella relativa sul server"), workspace, this.data.workspaces ? this.english ? "Leave empty for a new personal directory on the selected server. An administrator can bind an existing checkout." : "Lascia vuoto per creare una cartella personale sul server selezionato. Un amministratore pu\xF2 collegare un checkout esistente." : this.t("Percorso relativo alla radice configurata dall\u2019operatore. Vuoto = radice del target.")));
        advanced.append(this.field(this.t("Isolamento Git"), isolation, this.t("Il checkout separato richiede un repository sul target locale.")));
      } else if (project?.targetId) advanced.append(this.info(this.t("La destinazione di esecuzione e le verifiche di questo progetto sono gestite da un operatore.")));
      const currentExecution = this.data.executionContexts?.find((item) => item.projectId === project?.id);
      if (currentExecution?.directory) advanced.append(this.info((this.english ? "Currently configured directory: " : "Cartella attualmente configurata: ") + currentExecution.directory));
      const recipes = this.el("div");
      const deployments = this.select([{ value: "", label: this.t("Nessun rilascio configurato") }], project?.deploymentRecipeId ?? "");
      const renderRecipes = () => {
        recipes.replaceChildren();
        const targetConfig = this.data.targets.find((item) => item.id === target.value);
        if (targetConfig && !targetConfig.commands.length) recipes.append(this.info(this.t("Nessuna ricetta di verifica configurata su questo server.")));
        for (const recipe of targetConfig?.commands ?? []) {
          const label = this.el("label", "row fine-print");
          const checkbox = this.input("checkbox");
          checkbox.value = recipe.id;
          checkbox.checked = target.value === project?.targetId && project.verifyRecipeIds.includes(recipe.id);
          checkbox.disabled = !this.operator;
          label.append(checkbox, this.document.createTextNode(recipe.label));
          recipes.append(label);
        }
        deployments.replaceChildren();
        const none = this.el("option", "", this.t("Nessun rilascio configurato"));
        none.value = "";
        deployments.append(none);
        for (const recipe of targetConfig?.deployments ?? []) {
          const option = this.el("option", "", recipe.label);
          option.value = recipe.id;
          deployments.append(option);
        }
        deployments.value = target.value === project?.targetId ? project.deploymentRecipeId ?? "" : "";
        deployments.disabled = !this.operator;
      };
      const refreshTarget = () => {
        renderRecipes();
        const local = this.data.targets.some((item) => item.id === target.value && item.kind === "local");
        isolation.querySelector('[value="git-worktree"]').disabled = !local;
        if (!local && isolation.value === "git-worktree") isolation.value = "shared";
      };
      target.addEventListener("change", () => {
        if (pickedWorkspace && pickedWorkspace.targetId !== target.value) {
          pickedWorkspace = void 0;
          workspace.value = "";
          pickedPath.textContent = "";
        }
        refreshTarget();
      });
      refreshTarget();
      if (this.operator || project?.verifyRecipeIds.length || project?.deploymentRecipeId) {
        advanced.append(this.el("p", "field-label", this.t("Verifiche obbligatorie")), recipes, this.field(this.t("Ricetta di rilascio"), deployments));
      }
      const releaseEditor = this.operator && (!project || this.canConfigureTeam()) && this.data.workbenchFeatures?.releaseCandidates ? releaseProfileEditor(this.document, this.english, project, this.data.projects) : void 0;
      if (releaseEditor) advanced.append(releaseEditor.root);
      const people = !project && this.data.workbenchFeatures?.projectDevelopers ? creationDevelopers(this.document, this.api, this.english) : void 0;
      if (people) form.append(people.root);
      if (project && this.data.workbenchFeatures?.projectDevelopers) form.append(this.button(this.english ? "Project team" : "Team del progetto", () => this.projectPeopleDialog(), { icon: "people" }));
      const pool = this.operator && (!project || this.canConfigureTeam()) && this.data.workbenchFeatures?.taskModelPool ? taskModelPoolEditor(this.document, project?.taskModelPool, this.document.documentElement.lang === "en", (role) => this.taskPoolChoices(role, target.value)) : void 0;
      if (pool) {
        form.append(pool.root);
        target.addEventListener("change", pool.refresh);
      }
      if (focus === "execution") form.prepend(advanced);
      else form.append(advanced);
      const submit = this.el("button", "button primary full", project ? this.t("Salva progetto") : this.t("Crea progetto"));
      submit.type = "submit";
      const error = this.el("p", "form-error");
      error.hidden = true;
      form.append(error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          const selection = pickedWorkspace, selectedTarget = target.value, selectedWorkspace = workspace.value;
          const guard = () => {
            if (this.disposed || this.identityEpoch !== dialogEpoch || this.projectId !== dialogProjectId || !dialog.isConnected || !dialog.open || selection !== pickedWorkspace || target.value !== selectedTarget || workspace.value !== selectedWorkspace)
              throw new Error(this.english ? "The project, editor or session changed. Reopen the project settings." : "Il progetto, l\u2019editor o la sessione sono cambiati. Riapri le impostazioni del progetto.");
          };
          const verifyEditorSelection = async () => {
            guard();
            if (!selection?.editor) return;
            const current = await this.api.editorFolder?.();
            guard();
            if (!current || current.path !== selection.editor.path || current.machineIdentity !== selection.editor.machineIdentity)
              throw new Error(this.english ? "The editor folder changed. Select and verify it again before saving." : "La cartella dell\u2019editor \xE8 cambiata. Selezionala e verificala di nuovo prima di salvare.");
          };
          guard();
          const routes = { primary: primary.value };
          for (const [role, input] of Object.entries(roleInputs)) routes[role] = input.value;
          const value = { name: name.value.trim(), description: description.value.trim(), routes, routing };
          const releaseProfile = releaseEditor?.value();
          if (releaseProfile !== void 0) value.releaseProfile = releaseProfile;
          const poolChange = pool?.changes();
          if (poolChange) value.taskModelPool = poolChange;
          if (this.operator) {
            value.targetId = target.value;
            value.workspace = workspace.value.trim();
            value.verifyRecipeIds = Array.from(recipes.querySelectorAll("input:checked")).map((item) => item.value);
            value.deploymentRecipeId = deployments.value;
            if (project?.workspaceIsolation !== void 0 || isolation.value !== "shared") value.workspaceIsolation = isolation.value;
          }
          if (people?.ids().length) value.memberIds = people.ids();
          const existing = savedProject ?? project;
          const bindingSettings = pickedWorkspace ? { verifyRecipeIds: value.verifyRecipeIds, deploymentRecipeId: value.deploymentRecipeId, workspaceIsolation: isolation.value } : void 0;
          if (pickedWorkspace) {
            value.targetId = existing?.targetId ?? "";
            value.workspace = existing?.workspace ?? "";
            value.verifyRecipeIds = existing?.verifyRecipeIds ?? [];
            value.deploymentRecipeId = existing?.deploymentRecipeId ?? "";
            value.workspaceIsolation = existing?.workspaceIsolation ?? "shared";
          }
          await verifyEditorSelection();
          let saved = await this.api.request(existing ? "PATCH" : "POST", existing ? `/api/projects/${encodeURIComponent(existing.id)}` : "/api/projects", value);
          guard();
          savedProject = saved;
          if (selection) {
            const preview = await this.api.request("POST", `/api/projects/${encodeURIComponent(saved.id)}/workspace/preview`, { serverId: selection.serverId, path: selection.path, ...selection.editor ? { editor: selection.editor } : {} });
            await verifyEditorSelection();
            saved = await this.api.request("POST", `/api/projects/${encodeURIComponent(saved.id)}/workspace/bind`, { previewId: preview.id, ...bindingSettings });
            guard();
            savedProject = saved;
          }
          if (saved.id === this.projectId) {
            this.routingOverrides.delete(this.routingKey);
            this.saveDraft();
          }
          const changed = saved.id !== this.projectId;
          if (changed) this.saveDraft();
          this.projectId = saved.id;
          this.routeId = saved.routes.primary ?? this.routeId;
          if (changed) {
            this.conversationId = "";
            this.runId = "";
          }
          await this.refresh();
          if (this.disposed || this.identityEpoch !== dialogEpoch || !dialog.isConnected || !dialog.open) return;
          dialog.close();
          if (changed) this.restoreDraft();
          this.setView("control");
          this.updateComposer();
        });
      });
      (focus === "execution" && this.operator ? editorScoped ? advanced.querySelector("summary") ?? name : target : name).focus();
    }
    modelDialog(task, accountId, providerFilter) {
      const dialogEpoch = this.identityEpoch, dialogScope = this.routingKey;
      const { dialog, body } = this.modal(
        task ? this.t`Modello per ${task.label}` : this.t("Seleziona modello"),
        accountId ? this.t("Modelli di questa connessione. La scelta mantiene questo account.") : task ? this.t("Il coordinator sceglie un account autorizzato per il modello selezionato.") : this.t("Cambia modello senza perdere il lavoro. Le tue regole di routing restano attive."),
        "model-choice-dialog"
      );
      const searchWrap = this.el("div", "model-search");
      const search = this.input("search", "", this.t("Cerca per modello o tag"));
      search.setAttribute("aria-label", this.t("Cerca per modello o tag"));
      searchWrap.append(search);
      let originFilter = "";
      if (!accountId && !providerFilter) {
        const filters = this.el("div", "model-origin-filter");
        filters.setAttribute("role", "group");
        filters.setAttribute("aria-label", this.t("Origine del modello"));
        for (const [value, label, icon] of [["", this.t("Tutti"), void 0], ["cloud", "Cloud", "cloud"], ["local", this.t("Locale"), "chip"]]) {
          const filter = this.button(label, () => {
            originFilter = value;
            for (const button of filters.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button === filter));
            list.scrollTop = 0;
            render();
          }, { icon });
          filter.dataset.originFilter = value || "all";
          filter.setAttribute("aria-pressed", String(value === originFilter));
          filters.append(filter);
        }
        searchWrap.append(filters);
      }
      const list = this.el("div", "model-options");
      const footer = this.el("div", "model-choice-footer");
      let pendingPolicy = accountId ? { strategy: "pinned", fallbackRouteIds: [] } : { ...this.routing, fallbackRouteIds: [...this.routing.fallbackRouteIds] };
      const policySummary = this.el("p", "fine-print model-policy-summary");
      const describePolicy = () => {
        policySummary.textContent = pendingPolicy.strategy === "pinned" ? this.t("Modello e account fissi. Nessuna rotazione automatica.") : pendingPolicy.accountSelection === "same-model" ? this.t("Stesso modello, account automatico fra quelli autorizzati. Quote e occupazione decidono.") : this.t`Auto · ${pendingPolicy.fallbackRouteIds.length} alternative autorizzate · ${pendingPolicy.optimization === "least-cost" ? this.t("Costo stimato minore") : pendingPolicy.optimization === "fastest" ? this.t("Caricamento e generazione pi\xF9 rapidi") : this.t("Ordine delle alternative")}`;
      };
      describePolicy();
      if (!task) {
        footer.append(policySummary);
        if (!accountId) footer.append(this.routingEditor(pendingPolicy, (policy) => {
          pendingPolicy = policy;
          describePolicy();
        }));
      }
      const defaultCheck = this.input("checkbox");
      defaultCheck.id = "make-default-orchestrator";
      if (!task && this.project && this.canWrite && (this.project.ownerId === this.data?.user.id || this.data?.user.role === "admin")) {
        const label = this.el("label", "default-checkbox-label");
        label.append(defaultCheck, this.document.createTextNode(this.t`Usa come predefinito per «${this.project.name}»`));
        footer.append(label);
      }
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      const summary = this.el("p", "fine-print model-choice-count");
      summary.setAttribute("role", "status");
      searchWrap.append(summary);
      body.append(searchWrap, list, footer, error);
      const current = () => !this.disposed && dialogEpoch === this.identityEpoch && dialogScope === this.routingKey && dialog.isConnected && dialog.open;
      let selectionPending = false;
      const selectModel = (model, button, feedback = error, accessDialog, automatic = false, activate = false) => {
        if (!current() || selectionPending) return;
        if (!Array.from(footer.querySelectorAll("input")).every((input) => input.reportValidity())) return;
        const scope = this.routingKey, epoch = this.identityEpoch, project = this.project;
        selectionPending = true;
        void this.formAction(button, feedback, async () => {
          if (accountId && !activate) {
            const route = this.route(model.id);
            if (!route || route.accountId !== accountId || !route.enabled || route.archived || accountModelReason(route)) throw new Error(this.english ? "This model is no longer available for this chat." : "Questo modello non \xE8 pi\xF9 disponibile per questa chat.");
          }
          if (activate) {
            const route = this.route(model.id);
            if (!route || route.accountId !== accountId || accountModelReason(route, true)) throw new Error(this.english ? "This model can no longer be activated. Refresh this account\u2019s catalogue." : "Questo modello non pu\xF2 pi\xF9 essere attivato. Aggiorna il catalogo di questo account.");
            await this.api.request("PATCH", `/api/models/${encodeURIComponent(route.id)}`, { enabled: true });
            if (!current()) return;
            await this.refresh();
            if (!current()) return;
            const updated = this.route(route.id);
            if (!updated || accountModelReason(updated) || !this.usableRoute(updated, false, true)) throw new Error(this.english ? "Model updated. Its availability changed before selection; review the account." : "Modello aggiornato. La disponibilit\xE0 \xE8 cambiata prima della selezione: verifica l\u2019account.");
            model = updated;
          }
          if (!current()) return;
          const pinned = Boolean(accountId) || this.account(model.accountId)?.accessPolicy?.permissions.rotate === false;
          const policy = pinned ? { strategy: "pinned", fallbackRouteIds: [] } : automatic ? { ...pendingPolicy, strategy: "auto", accountSelection: pendingPolicy.fallbackRouteIds.length ? void 0 : "same-model", fallbackRouteIds: [...pendingPolicy.fallbackRouteIds] } : { ...pendingPolicy, fallbackRouteIds: [...pendingPolicy.fallbackRouteIds] };
          if (this.data?.teamModels) policy.intentRouting = false;
          if (task) await this.api.request("POST", `/api/tasks/${encodeURIComponent(task.id)}/route`, { routeId: model.id, ...!pinned ? { accountSelection: "same-model" } : {}, ...this.controlRevision(this.data?.runs.find((run) => run.tasks.some((item) => item.id === task.id))) });
          else {
            if (defaultCheck.checked && this.project && this.canWrite) {
              const saved = await this.api.request("PATCH", `/api/projects/${encodeURIComponent(this.project.id)}`, { routes: { primary: model.id }, routing: policy });
              if (epoch !== this.identityEpoch || scope !== this.routingKey || this.disposed || project?.id !== saved.id) return;
              this.project.routes.primary = saved.routes.primary;
              this.project.routing = saved.routing;
            }
            this.routeId = model.id;
            this.routingOverrides.set(this.routingKey, policy);
            this.recordShortcutSelection(model);
            this.saveDraft();
          }
          accessDialog?.close();
          dialog.close();
          if (task) await this.refresh();
          else if (accountId && (this.view === "connections" || this.view === "models")) this.setView("control");
          this.updateComposer();
          this.renderActivity();
        }).finally(() => {
          selectionPending = false;
          if (current()) render();
        });
      };
      const compatibilityReason = (model) => {
        if (!this.routeCompatible(model)) return this.nativeWorkspaceReason();
        if (!task && this.requestIntent().mode === "mission") {
          if (this.account(model.accountId)?.accessPolicy?.permissions.orchestrate === false)
            return this.english ? "Personal chat only; not available for missions" : "Solo chat personale; non disponibile per missioni";
          const tools = this.data?.connectionHealth?.find((value) => value.routeId === model.id)?.checks.tools;
          if (!["codex", "antigravity"].includes(this.provider(model.providerId)?.kind ?? "") && (!(model.effectiveCapabilities ?? model.capabilities).includes("tools") || tools?.state === "failed" || tools?.state === "unavailable"))
            return this.english ? "Tools unavailable for this mission. Check the connection or select another model." : "Strumenti non disponibili per questa missione. Verifica la connessione o scegli un altro modello.";
        }
      };
      const accountModelReason = (model, activating = false) => {
        const account = this.account(model.accountId), provider = this.provider(model.providerId);
        if (!account || !provider?.enabled) return this.english ? "Connection unavailable." : "Connessione non disponibile.";
        if (account.accessIssue) return account.accessIssue.message;
        if (account.accessPolicy?.permissions.interactive === false) return account.accessPolicy.reason;
        if (account.accessPolicy?.permissions.delegate === false && account.ownerId !== this.data?.user.id) return this.english ? "Personal profile: only its owner can use it." : "Profilo personale: utilizzabile soltanto dal titolare.";
        if (model.discoveryStatus === "missing") return this.english ? "Absent from the latest catalogue; retained in history." : "Non presente nell\u2019ultimo catalogo; conservato nello storico.";
        if (account.status === "error" || account.status === "unknown" && ["codex", "antigravity"].includes(provider.kind)) return this.english ? "Account access has not been verified. Check this account." : "Accesso dell\u2019account non verificato. Verifica questo account.";
        if (activating) {
          if (!this.operator || account.ownerId !== this.data?.user.id) return this.english ? "Only the account owner with an operator role can activate it." : "Pu\xF2 attivarlo soltanto il titolare dell\u2019account con ruolo operatore.";
          if (account.status !== "ready" || !account.catalogObservedAt || !Number.isFinite(Date.parse(account.catalogObservedAt)) || model.discoveryStatus !== "present") return this.english ? "Refresh this account\u2019s catalogue before activating this model." : "Aggiorna il catalogo di questo account prima di attivare il modello.";
        }
        if (task && account.accessPolicy?.permissions.orchestrate === false) return this.english ? "Personal chat only; not available for missions." : "Solo chat personale; non disponibile per missioni.";
        if (["codex", "antigravity"].includes(provider.kind) && !this.operator) return this.english ? "This runtime requires an operator role." : "Questo runtime richiede il ruolo operatore.";
        const writes = task?.roleDefinition ? task.roleDefinition.authority === "write" : task?.role === "coder";
        if (provider.kind === "antigravity" && !writes && (task || this.data?.workbenchFeatures?.isolatedAntigravityText !== true)) return this.english ? "Read-only isolation is unavailable for this runtime." : "Isolamento in sola lettura non disponibile per questo runtime.";
        const capabilities = model.effectiveCapabilities ?? model.capabilities;
        if (capabilities.includes("embedding") && !capabilities.includes("chat")) return this.english ? "Embedding model: unavailable for chat." : "Modello embedding: non disponibile per la chat.";
        if (!activating && model.enabled && !model.archived) {
          const availability = this.availability(model.id, !task);
          if (availability?.status === "disabled" || availability?.status === "unavailable") return availability.reason;
        }
        return compatibilityReason(model);
      };
      const chooseAccess = (label, choices, ownerButton) => {
        const opened = this.modal(
          this.english ? `Access to ${label}` : `Accesso a ${label}`,
          this.english ? "Automatic routing uses authorized API accounts. Personal profiles require an explicit choice and remain fixed for this conversation." : "Il routing automatico usa gli account API autorizzati. I profili personali richiedono una scelta esplicita e restano fissi per questa conversazione.",
          "model-access-dialog"
        );
        const options = this.el("div", "model-options"), feedback = this.el("p", "form-error");
        feedback.hidden = true;
        feedback.setAttribute("role", "alert");
        for (const choice of choices) {
          const model = choice.model, personal = this.account(model.accountId)?.accessPolicy?.permissions.rotate === false;
          const blocked = compatibilityReason(model);
          const recover = choice.archivedCatalogueEntry && !accountModelReason(model, true);
          const permitted = choice.compatible && (choice.eligibleAccounts > 0 || recover) && !blocked;
          const button = this.el("button", "model-option");
          button.type = "button";
          button.dataset.accessRouteId = model.id;
          button.disabled = !permitted;
          const text = this.el("span", "model-choice-text");
          const title = personal ? this.account(model.accountId)?.label ?? choice.label : this.english ? "Automatic accounts" : "Account automatici";
          text.append(this.el("strong", "model-choice-name", title));
          const facts = personal ? [this.provider(model.providerId)?.label, this.english ? "Personal chat only \xB7 fixed account" : "Solo chat personale \xB7 account fisso", ...this.routeId === model.id ? [this.english ? "Current profile" : "Profilo attuale"] : []] : [...new Set(choice.ids.map((id) => this.provider(this.route(id)?.providerId)?.label)), this.english ? `${choice.eligibleAccounts} authorized accounts for this model` : `${choice.eligibleAccounts} account autorizzati per questo modello`];
          if (choice.unreported) facts.push(this.english ? "Quota not reported for all accounts" : "Quota non comunicata per tutti gli account");
          if (recover) facts.push(this.english ? "In catalogue \xB7 activate for chat" : "Nel catalogo \xB7 attiva per la chat");
          else if (blocked) facts.push(blocked);
          else if (choice.archivedCatalogueEntry) facts.push(accountModelReason(model, true) ?? (this.english ? "Archived" : "Archiviato"));
          else if (!permitted) facts.push(this.availability(model.id, personal)?.reason ?? (this.english ? "Currently unavailable" : "Al momento non disponibile"));
          else if (choice.busy) facts.push(this.t("Occupato"));
          const toolState = this.data?.connectionHealth?.find((value) => value.routeId === model.id)?.checks.tools.state;
          if (toolState) facts.push((this.english ? "Tools: " : "Strumenti: ") + (this.english ? { verified: "verified", failed: "unavailable", unavailable: "unavailable", unknown: "unverified", declared: "declared" } : { verified: "verificati", failed: "non disponibili", unavailable: "non disponibili", unknown: "non verificati", declared: "dichiarati" })[toolState]);
          text.append(this.el("small", "model-choice-detail", facts.filter(Boolean).join(" \xB7 ")));
          button.append(text);
          button.addEventListener("click", () => {
            if (button.disabled) return;
            if (recover && current()) {
              opened.dialog.close();
              dialog.close();
              this.modelDialog(void 0, model.accountId);
            } else selectModel(model, button, feedback, opened.dialog, !personal);
          });
          options.append(button);
        }
        opened.body.append(options, feedback, this.button(this.english ? "Back to models" : "Torna ai modelli", () => opened.dialog.close(), { className: "button subtle" }));
        opened.dialog.addEventListener("close", () => {
          if (dialog.open && ownerButton.isConnected && [this.document.body, this.document.documentElement].includes(this.document.activeElement)) ownerButton.focus();
        }, { once: true });
      };
      const render = () => {
        if (!this.data || !current()) return;
        const focusedKey = list.contains(this.document.activeElement) ? this.document.activeElement?.closest("[data-model-key]")?.dataset.modelKey : void 0;
        const scroll = list.scrollTop;
        const words = search.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
        const source = (providerFilter ? this.shortcutRoutes(providerFilter) : this.data.models).filter((route) => this.modelOnTeamPicker(route));
        const taskWrites = task?.roleDefinition ? task.roleDefinition.authority === "write" : task?.role === "coder";
        if (accountId) {
          const account = this.account(accountId), provider = this.provider(account?.providerId);
          const historyOpen = list.querySelector(".account-catalog-history")?.open ?? false;
          const catalogue = source.filter((route) => route.accountId === accountId).map((model) => ({ model, ...modelPresentation(model, provider ?? { id: model.providerId, kind: "openai-compatible" }) })).filter((item) => words.every((word) => [
            item.label,
            item.model.model,
            ...item.tags,
            inferenceOrigin(provider),
            inferenceOrigin(provider) === "local" ? this.t("Locale") : ""
          ].join(" ").toLocaleLowerCase().includes(word))).sort((a, b) => b.tier - a.tier || a.label.localeCompare(b.label));
          const selectable = (model) => !accountModelReason(model) && this.usableRoute(model, taskWrites, !task);
          const present = catalogue.filter((item) => item.model.discoveryStatus === "present");
          const historical = catalogue.filter((item) => item.model.discoveryStatus === "missing");
          const registered = catalogue.filter((item) => item.model.discoveryStatus !== "missing");
          const usable = registered.filter((item) => selectable(item.model)).length;
          summary.textContent = account?.catalogObservedAt ? this.english ? `${present.length} models in the catalogue \xB7 ${usable} selectable` : `${present.length} modelli nel catalogo \xB7 ${usable} selezionabili` : this.english ? `${registered.length} registered models \xB7 ${usable} selectable \xB7 catalogue unverified` : `${registered.length} modelli registrati \xB7 ${usable} selezionabili \xB7 catalogo non verificato`;
          list.replaceChildren();
          if (registered.some((item) => item.model.archived || !item.model.enabled)) list.append(this.el("p", "fine-print", this.english ? "Signing in preserves disabled models. Activate only the model you want to use; other accounts remain unchanged." : "L\u2019accesso conserva i modelli disattivati. Attiva solo il modello che vuoi usare; gli altri account restano invariati."));
          const row = (item) => {
            const model = item.model, inactive = !!model.archived || !model.enabled;
            const reason = accountModelReason(model, inactive);
            const canActivate = inactive && !task && !reason;
            const selected = model.id === (task?.routeId ?? this.routeId);
            const option = this.el("button", "model-option" + (selected ? " selected" : ""));
            option.type = "button";
            option.dataset.modelKey = model.id;
            option.dataset.routeId = model.id;
            option.disabled = selectionPending || !(canActivate || selectable(model));
            option.setAttribute("aria-pressed", String(selected));
            if (canActivate) option.dataset.activateRouteId = model.id;
            const text = this.el("span", "model-choice-text"), head = this.el("span", "model-choice-head"), tags = this.el("span", "model-choice-tags");
            tags.append(this.inferenceBadge(inferenceOrigin(provider)));
            for (const tag of item.tags.filter((tag2) => tag2 !== "LOCAL")) tags.append(this.el("span", "model-choice-tag tag-" + tag.toLowerCase(), tag));
            head.append(this.el("strong", "model-choice-name", item.label), tags);
            text.append(head);
            const profile = this.data?.teamModels?.[model.id];
            const facts = [reason || (inactive ? this.english ? "Disabled in yed1z \xB7 reported by the provider" : "Disattivato in yed1z \xB7 rilevato dal provider" : this.english ? "Selectable for this chat" : "Selezionabile per questa chat")];
            if (profile) facts.unshift(this.teamModelDetail(profile));
            if (account?.accessPolicy?.permissions.rotate === false) facts.push(this.english ? "Personal chat \xB7 fixed account" : "Chat personale \xB7 account fisso");
            const availability = this.availability(model.id, !task);
            if (!inactive && !reason && (availability?.status === "busy" || availability?.status === "cooldown")) facts.push(availability.reason);
            text.append(this.el("small", "model-choice-detail", facts.join(" \xB7 ")));
            if (canActivate) text.append(this.el("span", "text-button", this.english ? "Activate and use in chat" : "Attiva e usa in chat"));
            option.append(text);
            option.addEventListener("click", () => {
              if (!option.disabled) selectModel(model, option, error, void 0, false, canActivate);
            });
            return option;
          };
          for (const item of registered) list.append(row(item));
          if (historical.length) {
            const history = this.el("details", "account-catalog-history");
            history.open = historyOpen || !!words.length;
            history.append(this.el("summary", "fine-print", this.english ? `${historical.length} models absent from the latest catalogue` : `${historical.length} modelli non presenti nell\u2019ultimo catalogo`));
            for (const item of historical) history.append(row(item));
            list.append(history);
          }
          if (!registered.length) list.prepend(this.el("p", "empty", words.length ? this.t("Nessun modello corrisponde alla ricerca.") : this.english ? "No current models reported for this account. Refresh its catalogue or check its access; historical entries are retained." : "Nessun modello corrente rilevato per questo account. Aggiorna il suo catalogo o verifica l\u2019accesso; lo storico resta conservato."));
          if (focusedKey) Array.from(list.querySelectorAll("[data-model-key]")).find((element) => element.dataset.modelKey === focusedKey)?.focus({ preventScroll: true });
          list.scrollTop = scroll;
          return;
        }
        const routes = source.filter((route) => (!task || this.account(route.accountId)?.accessPolicy?.permissions.orchestrate !== false) && (!accountId || route.accountId === accountId) && this.usableRoute(route, taskWrites, !task));
        const selectedId = task?.routeId ?? this.routeId;
        const archivedPersonal = !task && this.operator ? source.filter((route) => {
          const account = this.account(route.accountId);
          return route.archived && route.discoveryStatus === "present" && account?.ownerId === this.data?.user.id && account?.status === "ready" && !account.accessIssue && account.accessPolicy?.permissions.rotate === false && this.provider(route.providerId)?.enabled;
        }) : [];
        const originsByRoute = new Map([...routes, ...archivedPersonal].map((route) => [route.id, inferenceOrigin(this.provider(route.providerId))]));
        const choices = (!task ? pickerModelChoices(this.data, routes, (route) => !compatibilityReason(route), selectedId, archivedPersonal) : modelChoices(this.data, routes, (route) => !compatibilityReason(route), selectedId, !task).map((choice) => ({ ...choice, accessChoices: [choice] }))).map((choice) => ({ ...choice, origins: new Set(choice.ids.map((id) => originsByRoute.get(id) ?? "endpoint")) })).filter((choice) => {
          const keywords = [choice.label, choice.keywords, ...choice.origins, choice.origins.has("local") ? this.t("Locale") : ""].join(" ").toLocaleLowerCase();
          return (!originFilter || choice.origins.has(originFilter)) && words.every((word) => keywords.includes(word));
        });
        summary.textContent = choices.length === 1 ? this.t("1 modello") : this.t`${choices.length} modelli`;
        const alternateCuda = this.el("details", "account-catalog-history cuda-model-alternatives");
        alternateCuda.open = list.querySelector(".cuda-model-alternatives")?.open ?? false;
        alternateCuda.append(this.el("summary", "fine-print", this.english ? "More RTX 3090 models" : "Altri modelli RTX 3090"));
        const curateCuda = !this.data.teamModels && !task && !providerFilter && !originFilter && !words.length && choices.some((choice) => choice.compatible && choice.eligibleAccounts > 0 && choice.model.providerId === "cuda-glm");
        list.replaceChildren();
        if (!task && !accountId && !providerFilter && !originFilter && this.data.teamModels && words.every((word) => "modello automatico automatic model auto".includes(word))) {
          const option = this.el("button", "model-option team-auto-option" + (this.automaticModel ? " selected" : ""));
          option.type = "button";
          option.dataset.modelKey = "team-auto";
          option.setAttribute("aria-pressed", String(this.automaticModel));
          const description = this.el("span", "model-choice-text");
          description.append(
            this.el("strong", "model-choice-name", this.t("Modello automatico")),
            this.el("small", "model-choice-detail", this.t("Sceglie un modello autorizzato in base alla richiesta."))
          );
          const base = this.route(this.data.conversationDefaults?.preferredRouteId);
          if (base) description.append(this.el("small", "model-choice-detail", this.t`Conversazioni · base ${base.label}`));
          const planner = this.route(this.data.defaultMissionPlannerRouteId);
          if (planner) description.append(this.el("small", "model-choice-detail", this.t`Pianificazione missioni · preferito ${planner.label}`));
          option.append(description);
          option.addEventListener("click", () => {
            void this.formAction(option, error, async () => {
              if (!current()) return;
              const policy = { ...pendingPolicy, strategy: "auto", accountSelection: pendingPolicy.fallbackRouteIds.length ? void 0 : "same-model", intentRouting: true, fallbackRouteIds: [...pendingPolicy.fallbackRouteIds] };
              if (defaultCheck.checked && this.project && this.canWrite) {
                const saved = await this.api.request("PATCH", `/api/projects/${encodeURIComponent(this.project.id)}`, { routing: policy });
                if (!current() || this.project?.id !== saved.id) return;
                this.project.routing = saved.routing;
              }
              this.routingOverrides.set(this.routingKey, policy);
              this.saveDraft();
              dialog.close();
              this.updateComposer();
            });
          });
          list.append(option);
        }
        for (const choice of choices) {
          const model = choice.model;
          const personalChoices = choice.accessChoices.filter((item) => this.account(item.model.accountId)?.accessPolicy?.permissions.rotate === false);
          const needsAccessChoice = !task && !accountId && personalChoices.length > 0;
          const automaticChoices = choice.accessChoices.filter((item) => !personalChoices.includes(item));
          const selected = Boolean(selectedId && choice.ids.includes(selectedId));
          const option = this.el("button", "model-option" + (selected ? " selected" : ""));
          option.type = "button";
          option.dataset.modelKey = choice.key;
          option.dataset.routeId = model.id;
          const chatAccess = needsAccessChoice && this.requestIntent().mode !== "mission";
          option.setAttribute("aria-pressed", String(selected));
          option.disabled = !chatAccess && (!choice.compatible || !choice.eligibleAccounts);
          const text = this.el("span", "model-choice-text");
          const title = this.el("strong", "model-choice-name", choice.label);
          const tags = this.el("span", "model-choice-tags");
          for (const origin of choice.origins) tags.append(this.inferenceBadge(origin));
          for (const tag of choice.tags.filter((tag2) => tag2 !== "LOCAL")) {
            const chip = this.el("span", "model-choice-tag tag-" + tag.toLowerCase(), tag);
            if (tag === "SOTA" || tag === "FAST") chip.title = this.t("Categoria del catalogo, non una misura di qualit\xE0 o velocit\xE0. Il router usa soltanto le stime esplicite disponibili.");
            tags.append(chip);
          }
          const head = this.el("span", "model-choice-head");
          head.append(title, tags);
          const detail = this.el("small", "model-choice-detail");
          const facts = [];
          const profile = this.data.teamModels?.[model.id];
          if (profile) facts.push(this.teamModelDetail(profile));
          if (!choice.compatible && !chatAccess) facts.push(compatibilityReason(automaticChoices[0]?.model ?? model) ?? this.nativeWorkspaceReason());
          else if (needsAccessChoice) {
            const automaticAccounts = automaticChoices.reduce((sum, item) => sum + item.eligibleAccounts, 0);
            if (automaticAccounts) facts.push(this.english ? `${automaticAccounts} automatic accounts` : `${automaticAccounts} account automatici`);
            const profiles = personalChoices.length === 1 ? this.english ? "1 personal profile" : "1 profilo personale" : this.english ? `${personalChoices.length} personal profiles` : `${personalChoices.length} profili personali`;
            facts.push(profiles);
            if (personalChoices.some((item) => item.archivedCatalogueEntry)) facts.push(this.english ? "activation required" : "da attivare");
            const current2 = personalChoices.find((item) => item.ids.includes(this.routeId));
            if (current2) facts.push((this.english ? "Current profile: " : "Profilo attuale: ") + this.account(current2.model.accountId)?.label);
            if (choice.busy) facts.push(this.t("Occupato"));
          } else {
            if (this.account(model.accountId)?.accessPolicy?.permissions.rotate === false) facts.push(this.english ? "Personal access \xB7 fixed account" : "Accesso personale \xB7 account fisso");
            facts.push(choice.eligibleAccounts === 1 ? this.t("1 account abilitato") : this.t`${choice.eligibleAccounts} account abilitati`);
            if (choice.observedAvailable) facts.push(this.t`${choice.observedAvailable} con quota verificata`);
            if (choice.manualAvailable) facts.push(this.t`${choice.manualAvailable} con quota dichiarata`);
            if (choice.unreported) facts.push(this.t`${choice.unreported} con quota ignota`);
            if (choice.eligibleAccounts && !choice.unreported && !choice.observedAvailable && !choice.manualAvailable) facts.push(this.t("Quota in attesa"));
            if (choice.busy) facts.push(this.t("Occupato"));
            if (choice.queue) facts.push(this.t`${choice.queue} in coda`);
          }
          const report = needsAccessChoice ? void 0 : this.availability(model.id, !task);
          if (report && (report.externalActiveRequests !== void 0 || report.externalQueuedRequests !== void 0)) facts.push(this.t`Motore: ${report.externalActiveRequests ?? "\u2014"} attive · ${report.externalQueuedRequests ?? "\u2014"} in coda`);
          detail.textContent = facts.join(" \xB7 ");
          text.append(head, detail);
          option.append(text);
          if (selected) {
            const check = this.el("span", "check");
            check.append(this.icon("check"));
            option.append(check);
          }
          option.addEventListener("click", () => {
            if (option.disabled) return;
            if (needsAccessChoice) chooseAccess(choice.label, choice.accessChoices, option);
            else selectModel(model, option);
          });
          const secondary = curateCuda && !selected && choice.ids.every((id) => {
            const provider = this.route(id)?.providerId;
            return provider === "cuda-deepseek" || provider === "cuda-qwen";
          });
          (secondary ? alternateCuda : list).append(option);
        }
        if (alternateCuda.childElementCount > 1) list.append(alternateCuda);
        if (!choices.length) list.append(this.el("p", "empty", words.length || originFilter ? this.t("Nessun modello corrisponde alla ricerca o al filtro.") : this.t("Nessun modello collegato per questo ruolo. Aggiungine uno: accesso e discovery sono guidati.")));
        if (choices.some((choice) => choice.accessChoices.some((access) => !access.compatible && !this.routeCompatible(access.model)))) {
          const hint = this.el("p", "fine-print", this.nativeWorkspaceReason());
          if (this.canConfigureTeam() && !this.editorWorkspaceEnabled) hint.append(" ", this.button(this.t("Configura workspace"), () => {
            dialog.close();
            this.projectDialog(this.project, "execution");
          }, { className: "text-button" }));
          list.append(hint);
        }
        if (focusedKey) Array.from(list.querySelectorAll("[data-model-key]")).find((element) => element.dataset.modelKey === focusedKey)?.focus({ preventScroll: true });
        list.scrollTop = scroll;
      };
      search.addEventListener("input", render);
      this.modelPickerRender = render;
      dialog.addEventListener("close", () => {
        if (this.modelPickerRender === render) this.modelPickerRender = void 0;
      }, { once: true });
      if (!task && !accountId) footer.append(this.button(this.t("Applica regole al modello attuale"), () => {
        if (!this.route(this.routeId)) return;
        if (!Array.from(footer.querySelectorAll("input")).every((input) => input.reportValidity())) return;
        this.routingOverrides.set(this.routingKey, { ...pendingPolicy, fallbackRouteIds: [...pendingPolicy.fallbackRouteIds] });
        this.saveDraft();
        dialog.close();
        this.updateComposer();
        this.toast(this.t("Regole attive per i prossimi messaggi di questa conversazione."));
      }, { className: "button small subtle", disabled: !this.route(this.routeId) }));
      const scopedAccount = this.account(accountId), scopedProvider = this.provider(scopedAccount?.providerId);
      if (scopedAccount && scopedProvider && this.canWrite && scopedAccount.ownerId === this.data?.user.id && (!["codex", "antigravity"].includes(scopedProvider.kind) || this.operator)) {
        const refresh = this.button(this.t("Aggiorna catalogo"), () => this.formAction(refresh, error, async () => {
          if (!current() || this.account(scopedAccount.id)?.ownerId !== this.data?.user.id) return;
          await this.refreshCatalog(scopedAccount);
          if (current()) render();
        }), { className: "button small subtle", icon: "refresh" });
        const details = this.el("details", "advanced");
        details.append(this.el("summary", "", this.english ? "Account options" : "Opzioni account"), refresh, this.button(this.t("Modifica"), () => {
          if (current()) {
            dialog.close();
            this.editAccountDialog(scopedProvider, scopedAccount);
          }
        }, { className: "button small subtle" }));
        footer.append(details);
      } else if (!accountId && this.canWrite) footer.append(this.button(this.t("Collega un account"), () => {
        dialog.close();
        this.connectionDialog();
      }, { className: "button small subtle", icon: "plug" }));
      if (providerFilter) footer.append(this.button(this.t("Tutti i modelli"), () => {
        dialog.close();
        this.modelDialog();
      }, { className: "text-button" }));
      render();
      search.focus();
    }
    connectionDialog(existing) {
      if (!this.data || !this.canWrite) return;
      const title = existing ? this.english ? `Add an account \xB7 ${existing.label}` : `Aggiungi account \xB7 ${existing.label}` : this.t("Collega un account");
      const { dialog, body } = this.modal(title, void 0, "connection-dialog");
      mountConnectionWizard({
        body,
        dialog,
        api: this.api,
        data: this.data,
        existing,
        canUse: (model, provider) => !((model.effectiveCapabilities ?? model.capabilities).includes("embedding") && !(model.effectiveCapabilities ?? model.capabilities).includes("chat")) && (provider.kind !== "antigravity" && provider.kind !== "codex" || this.operator && (provider.kind !== "antigravity" || this.data?.workbenchFeatures?.isolatedAntigravityText === true) && this.data?.targets.some((target) => target.id === this.project?.targetId && target.kind === "local") === true),
        connected: async (result, routeId) => {
          await this.refresh();
          const route = this.route(routeId);
          if (route && this.usableRoute(route) && this.routeCompatible(route)) {
            this.routeId = route.id;
            this.recordShortcutSelection(route);
            this.saveDraft();
          }
          this.updateComposer();
          this.renderActivity();
          this.toast(this.t`${result.provider.label}: ${result.models.length} modelli nel catalogo.`);
        },
        login: (accountId, fallback) => this.startAccountLogin(accountId, fallback)
      });
    }
    modelSettingsDialog(model) {
      const { dialog, body } = this.modal(model.label, this.t("Stato del collegamento, prove osservate e impostazioni del modello."));
      const health = this.el("div");
      const drawHealth = (value) => {
        health.replaceChildren();
        if (value) health.append(readinessElement(this.document, value));
        else health.append(this.info(this.t("Nessuna prova disponibile per questo collegamento.")));
      };
      drawHealth(this.data?.connectionHealth?.find((item) => item.routeId === model.id));
      body.append(health);
      const provider = this.provider(model.providerId), native = provider && ["codex", "antigravity"].includes(provider.kind);
      if (native) {
        const access = providerAccessNotice(this.document, provider, this.account(model.accountId));
        if (access) body.append(access);
        body.append(this.info(provider?.kind === "antigravity" ? this.english ? "Personal interactive use requires the official runtime and the isolated environment verified by the coordinator. A valid login does not grant orchestration, delegation or automatic rotation." : "L\u2019uso personale interattivo richiede il runtime ufficiale e l\u2019ambiente isolato verificato dal coordinator. Il login valido non autorizza orchestrazione, deleghe o rotazione automatica." : this.t("Le capacit\xE0 del runtime vengono osservate durante una conversazione nel workspace autorizzato.")));
      } else if (this.canWrite && ((model.effectiveCapabilities ?? model.capabilities).includes("chat") || !model.capabilities.length && (!model.capabilitySource || model.capabilitySource === "unknown"))) {
        const probes = this.el("div", "row");
        for (const [tools, label2] of [[false, this.t("Prova risposta")], [true, this.t("Prova chiamata tool")]]) {
          const button = this.button(label2, async () => {
            const value = await this.api.request("POST", `/api/models/${encodeURIComponent(model.id)}/verify`, { tools });
            drawHealth(value);
            await this.refresh();
          }, { icon: "check" });
          probes.append(button);
        }
        if (this.account(model.accountId)?.ownerId === this.data?.user.id && this.data?.connectionHealth?.find((h) => h.routeId === model.id)?.checkedAt) {
          probes.append(this.button(this.english ? "Clear verification" : "Azzera verifica", async () => {
            const value = await this.api.request("DELETE", `/api/models/${encodeURIComponent(model.id)}/verify`);
            drawHealth(value);
            await this.refresh();
          }));
        }
        body.append(this.el("p", "fine-print", this.t("La prova usa il modello e pu\xF2 consumare quota o caricarlo sul nodo. Il tool di prova non esegue comandi n\xE9 modifica file.")), probes);
      }
      if (!this.operator) return;
      const details = this.el("details", "advanced");
      details.append(this.el("summary", "", this.t("Impostazioni e stime di routing")));
      const form = this.el("form");
      const label = this.input("text", model.label);
      const context = this.input("number", model.contextWindow?.toString() ?? "", this.t("Non dichiarato"));
      context.min = "4096";
      context.max = "2000000";
      const capabilities = this.el("div");
      for (const capability of ["chat", "tools", "embedding", "vision"]) {
        const row = this.el("label", "row fine-print");
        const check = this.input("checkbox");
        check.value = capability;
        check.checked = model.capabilities.includes(capability);
        row.append(check, this.document.createTextNode(capability === "chat" ? this.t("Conversazione") : capability === "tools" ? this.t("Supporto tool dichiarato") : capability === "embedding" ? "Embedding" : this.t("Visione")));
        capabilities.append(row);
      }
      form.append(this.field(this.t("Nome visibile"), label), this.field(this.t("Finestra di contesto, token"), context), capabilities, this.el("p", "fine-print", this.t("Dichiarare una capacit\xE0 non la rende verificata. Le prove restano visibili separatamente.")));
      const estimate = model.routingEstimate, enabled = this.input("checkbox");
      enabled.checked = !!estimate;
      const switchRow = this.el("label", "row fine-print");
      switchRow.append(enabled, this.document.createTextNode(this.t("Usa stime esplicite di costo e velocit\xE0")));
      form.append(switchRow);
      const estimates = this.el("div", "form-grid");
      const currency = this.select([{ value: "EUR", label: "EUR" }, { value: "USD", label: "USD" }, ...estimate && !["EUR", "USD"].includes(estimate.currency) ? [{ value: estimate.currency, label: estimate.currency }] : []], estimate?.currency ?? "EUR");
      const numeric = (value, max = 1e6) => {
        const field = this.input("number", value === void 0 ? "" : String(value), this.t("Non dichiarato"));
        field.min = "0";
        field.max = String(max);
        field.step = "any";
        return field;
      };
      const inputPrice = numeric(estimate?.inputPerMillion), outputPrice = numeric(estimate?.outputPerMillion), speed = numeric(estimate?.tokensPerSecond), load = numeric(estimate?.loadMs === void 0 ? void 0 : estimate.loadMs / 1e3, 3600), quality = numeric(estimate?.qualityTier, 10);
      quality.step = "1";
      estimates.append(this.field(this.t("Valuta"), currency), this.field(this.t("Costo per milione di token input"), inputPrice), this.field(this.t("Costo per milione di token output"), outputPrice), this.field(this.t("Velocit\xE0 osservata, token/s"), speed), this.field(this.t("Caricamento a freddo, secondi"), load), this.field(this.t("Livello interno, 0\u201310"), quality, this.t("Scala del team, usata come soglia minima nelle preferenze.")));
      estimates.hidden = !enabled.checked;
      enabled.addEventListener("change", () => {
        estimates.hidden = !enabled.checked;
      });
      form.append(estimates, this.el("p", "fine-print", estimate ? this.t`Stima ${estimate.source === "measured" ? this.t("misurata") : this.t("dichiarata")} del ${this.dateTime(estimate.observedAt)}. Le modifiche diventano nuove stime dichiarate dall’operatore.` : this.t("Senza dati confrontabili il router conserva l\u2019ordine autorizzato. Zero \xE8 un costo dichiarato, non una quota gratuita verificata.")));
      const submit = this.el("button", "button primary full", this.t("Salva impostazioni"));
      submit.type = "submit";
      const error = this.el("p", "form-error");
      error.hidden = true;
      form.append(error, submit);
      details.append(form);
      body.append(details);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          const declared = Array.from(capabilities.querySelectorAll("input:checked")).map((item) => item.value);
          if (enabled.checked && (!inputPrice.value || !outputPrice.value)) throw new Error(this.t("Indica entrambi i costi, anche zero se appropriato."));
          const candidate = enabled.checked ? { currency: currency.value, inputPerMillion: Number(inputPrice.value), outputPerMillion: Number(outputPrice.value), ...speed.value ? { tokensPerSecond: Number(speed.value) } : {}, ...load.value ? { loadMs: Number(load.value) * 1e3 } : {}, ...quality.value ? { qualityTier: Number(quality.value) } : {} } : null;
          const unchanged = candidate && estimate && ["currency", "inputPerMillion", "outputPerMillion", "tokensPerSecond", "loadMs", "qualityTier"].every((key) => candidate[key] === estimate[key]);
          const routingEstimate = candidate ? unchanged ? estimate : { ...candidate, source: "operator", observedAt: (/* @__PURE__ */ new Date()).toISOString() } : null;
          await this.api.request("PATCH", `/api/models/${encodeURIComponent(model.id)}`, { label: label.value.trim(), ...context.value ? { contextWindow: Number(context.value) } : {}, capabilities: declared, routingEstimate });
          dialog.close();
          await this.refresh();
        });
      });
    }
    async lifecycleDialog() {
      if (!this.operator) return;
      const { body } = this.modal(this.t("Operazioni sui modelli"), this.t("Commutazioni registrate dal coordinator. Un esito incerto mantiene le risorse in quarantena."));
      const list = await this.api.request("GET", "/api/lifecycle");
      if (!list.length) {
        body.append(this.info(this.t("Nessuna commutazione registrata.")));
        return;
      }
      for (const operation of list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
        const card = this.el("article", "card lifecycle-card");
        const status = { running: this.t("In corso"), completed: this.t("Completata"), uncertain: this.t("Da riconciliare"), not_applied: this.t("Non applicata"), rolled_back: this.t("Ripristinata") }[operation.state];
        card.append(this.el("h3", "", `${this.provider(operation.providerId)?.label ?? operation.providerId} \xB7 ${status}`), this.el("p", "fine-print", `${this.dateTime(operation.createdAt)} \xB7 ${operation.resources.join(" \xB7 ")}`));
        if (operation.error) card.append(this.el("p", "fine-print", operation.error));
        if (operation.state === "uncertain") card.append(this.button(this.t("Riconcilia esito"), () => this.reconcileLifecycleDialog(operation), { icon: "shield" }));
        if (operation.reconciliation) card.append(this.el("p", "fine-print", operation.reconciliation.note));
        body.append(card);
      }
    }
    reconcileLifecycleDialog(operation) {
      const { dialog, body } = this.modal(this.t("Riconcilia commutazione"), this.t("Verifica il nodo originale e termina il vecchio esecutore prima di riaprire l\u2019ammissione."));
      const form = this.el("form");
      const outcome = this.select([{ value: "completed", label: this.t("Operazione completata e verificata") }, { value: "not_applied", label: this.t("Nessun effetto applicato") }, { value: "rolled_back", label: this.t("Stato precedente ripristinato") }], "");
      const note = this.el("textarea");
      note.required = true;
      note.minLength = 8;
      note.maxLength = 4e3;
      note.rows = 4;
      note.placeholder = this.t("Ricevuta del nodo, processi terminati e stato effettivo osservato\u2026");
      const stopped = this.input("checkbox");
      stopped.required = true;
      const confirm = this.el("label", "row fine-print");
      confirm.append(stopped, this.document.createTextNode(this.t("Ho verificato che il vecchio esecutore non pu\xF2 continuare ad agire.")));
      const submit = this.el("button", "button primary full", this.t("Verifica ricevuta e riconcilia"));
      submit.type = "submit";
      const error = this.el("p", "form-error");
      error.hidden = true;
      form.append(this.field(this.t("Esito osservato"), outcome), this.field(this.t("Evidenza"), note), confirm, error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          await this.api.request("POST", `/api/lifecycle/${encodeURIComponent(operation.id)}/reconcile`, { outcome: outcome.value, note: note.value, executorStopped: stopped.checked });
          dialog.close();
          await this.refresh();
          this.toast(this.t("Ricevuta riconciliata. La disponibilit\xE0 \xE8 stata rivalutata."));
        });
      });
    }
    memoryDialog(memory) {
      if (!this.project) return;
      const { dialog, body } = this.modal(memory ? this.t("Aggiorna conoscenza") : this.t("Aggiungi conoscenza"), this.t("Le nuove voci sono candidate. L\u2019approvazione le rende disponibili al contesto degli agenti."));
      const form = this.el("form");
      const title = this.input("text", memory?.title ?? "", this.t("Per esempio: Come prepariamo una release"));
      title.required = true;
      title.maxLength = 200;
      const content2 = this.el("textarea");
      content2.value = memory?.content ?? "";
      content2.required = true;
      content2.rows = 8;
      content2.maxLength = 3e5;
      content2.placeholder = this.t("Procedura, decisione o regola di lavoro con informazioni verificabili\u2026");
      const kind = this.select([{ value: "method", label: this.t("Metodo di lavoro") }, { value: "decision", label: this.t("Decisione") }, { value: "brief", label: this.t("Brief del progetto") }, { value: "document", label: this.t("Documento") }], memory?.kind ?? "method");
      kind.disabled = !!memory;
      const scope = this.select([{ value: "private", label: this.t("Solo per me") }, { value: "project", label: this.t("Condivisa nel progetto") }], memory?.scope ?? "private");
      form.append(this.field(this.t("Titolo"), title), this.field(this.t("Contenuto"), content2), this.field(this.t("Tipo"), kind), this.field(this.t("Visibilit\xE0"), scope, this.t("La condivisione richiede i permessi del progetto. Nessun dato viene promosso a memoria personale in modo nascosto.")));
      const source = this.select([
        { value: "", label: this.t("Inserimento esplicito") },
        ...this.data.artifacts.filter((item) => item.projectId === this.projectId).map((item) => ({ value: item.id, label: item.name })),
        ...this.data.conversations.filter((item) => item.projectId === this.projectId).map((item) => ({ value: item.id, label: this.t`Conversazione · ${item.title}` }))
      ], memory?.sourceIds[0] ?? "");
      if (!memory) form.append(this.field(this.t("Fonte della proposta"), source));
      const error = this.el("p", "form-error");
      error.hidden = true;
      const submit = this.el("button", "button primary full", memory ? this.t("Salva revisione") : this.t("Crea proposta"));
      submit.type = "submit";
      form.append(error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          await this.api.request(memory ? "PATCH" : "POST", memory ? `/api/memories/${encodeURIComponent(memory.id)}` : "/api/memories", memory ? { title: title.value.trim(), content: content2.value, scope: scope.value } : { projectId: this.projectId, title: title.value.trim(), content: content2.value, kind: kind.value, scope: scope.value, sourceIds: source.value ? [source.value] : [] });
          await this.refresh();
          dialog.close();
        });
      });
    }
    autonomyDialog() {
      if (!this.operator || !this.project) return;
      const key = this.routingKey, permissions = this.approvalPermissions;
      const { dialog, body } = this.modal(this.t("Autonomia della prossima missione"), this.t("La squadra lavora entro questi limiti. Puoi intervenire in ogni momento."));
      const form = this.el("form", "autonomy-form");
      const checks = {};
      const actions = this.el("fieldset", "autonomy-actions");
      actions.append(this.el("legend", "", this.t("Azioni con approvazione automatica")));
      for (const [id, label] of [["write", this.t("Modifiche ai file del workspace")], ["commands", this.t("Ricette di comando configurate")], ["deploy", this.t("Rilascio dopo le verifiche")]]) {
        const row = this.el("label", "check-row");
        const input = this.input("checkbox");
        input.checked = permissions[id];
        checks[id] = input;
        row.append(input, this.document.createTextNode(label));
        actions.append(row);
      }
      form.append(actions);
      const teamLimits = this.data?.workbenchFeatures?.teamProfiles === true;
      const inheritedParallel = this.project?.teamProfile?.limits.maxParallel ?? 3;
      const inherit = this.input("checkbox");
      inherit.checked = !this.customParallel;
      const parallel = this.input("number", String(teamLimits && inherit.checked ? inheritedParallel : this.autonomy.maxParallel));
      parallel.min = "1";
      parallel.max = teamLimits ? "16" : "6";
      parallel.required = true;
      parallel.dataset.missionParallel = "";
      if (teamLimits) {
        const label = this.el("label", "check-row");
        label.append(inherit, this.document.createTextNode(this.english ? `Use the project team limit (${inheritedParallel})` : `Usa il limite della squadra del progetto (${inheritedParallel})`));
        form.append(label);
        const update = () => {
          parallel.disabled = inherit.checked;
          if (inherit.checked) parallel.value = String(inheritedParallel);
        };
        inherit.addEventListener("change", update);
        update();
      }
      const iterations = this.input("number", String(this.autonomy.maxIterations));
      iterations.min = "1";
      iterations.max = "6";
      iterations.required = true;
      const grid = this.el("div", "form-grid");
      grid.append(this.field(this.t("Agenti in parallelo"), parallel, this.t("La capacit\xE0 dei nodi pu\xF2 ridurre il parallelismo effettivo.")), this.field(this.t("Iterazioni massime"), iterations, this.t("Quando raggiunge il limite, la squadra si ferma con un resoconto.")));
      form.append(grid);
      const local = this.data?.targets.some((target) => target.id === this.project?.targetId && target.kind === "local");
      const isolation = this.select([{ value: "", label: this.t("Usa configurazione del progetto") }, { value: "shared", label: this.t("Workspace del progetto") }, { value: "git-worktree", label: this.t("Checkout Git separato") }], this.nextWorkspaceIsolation ?? "");
      if (local) form.append(this.field(this.t("Workspace della prossima missione"), isolation, this.t("L\u2019isolamento usa un checkout Git dedicato sul target locale.")));
      const submit = this.el("button", "button primary full", this.t("Usa questi limiti"));
      submit.type = "submit";
      form.append(submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!form.reportValidity() || !this.operator || key !== this.routingKey) return;
        this.nextApproval = { key, permissions: { write: checks.write.checked, commands: checks.commands.checked, deploy: checks.deploy.checked } };
        this.autonomy = { maxParallel: Number(parallel.value), maxIterations: Number(iterations.value) };
        this.customParallel = !teamLimits || !inherit.checked;
        this.nextWorkspaceIsolation = local && (isolation.value === "shared" || isolation.value === "git-worktree") ? isolation.value : void 0;
        dialog.close();
        this.updateComposer();
        this.toast(this.t("Limiti aggiornati per la prossima missione."));
      });
    }
    async newConversation() {
      if (!this.projectId || !this.canWrite || this.creatingConversation) return;
      const epoch = this.identityEpoch, projectId = this.projectId, previousChat = this.conversationId;
      const inheritsTeamDefault = !!this.data?.conversationDefaults && !this.shortcutProvider;
      const auto = inheritsTeamDefault ? projectConversationIntentRouting(this.project?.routing, true) === true : this.automaticModel || !!this.data?.teamModels && !this.shortcutProvider && !this.project?.routes.primary && this.project?.routing?.intentRouting !== false;
      const routeId = auto ? "" : inheritsTeamDefault ? this.project?.routes.primary : this.routeId;
      const routing = inheritsTeamDefault ? this.project?.routing : this.routing;
      const viewing = () => !this.disposed && epoch === this.identityEpoch && projectId === this.projectId && previousChat === this.conversationId;
      this.saveDraft();
      this.creatingConversation = true;
      try {
        const conversation = await this.api.request("POST", "/api/conversations", {
          projectId,
          routeId: routeId || void 0,
          ...auto ? { intentRouting: true } : {},
          ...routeId ? { accountSelection: routing?.strategy === "pinned" ? "pinned" : routing?.accountSelection } : {}
        });
        if (this.disposed || epoch !== this.identityEpoch) return;
        if (!viewing()) {
          await this.refresh();
          return conversation;
        }
        this.saveDraft();
        this.conversationId = conversation.id;
        this.runId = "";
        this.taskId = "";
        this.nativeStart = "done";
        for (const [key, page] of this.conversationPages) if (key === projectId + "\0") {
          page.items = [conversation, ...page.items.filter((item) => item.id !== conversation.id)];
          page.total++;
        }
        await this.refresh();
        if (this.disposed || epoch !== this.identityEpoch || this.projectId !== projectId || this.conversationId !== conversation.id) return conversation;
        this.restoreDraft();
        this.setView("control");
        this.updateComposer();
        this.q("#message-input").focus();
        return conversation;
      } catch (error) {
        if (epoch === this.identityEpoch && !this.disposed) this.showBanner(this.errorMessage(error), true);
        return;
      } finally {
        if (epoch === this.identityEpoch) this.creatingConversation = false;
      }
    }
    runsDialog() {
      const { dialog, body } = this.modal(this.t("Le tue missioni"), this.t("Tutti i progetti, gli agenti attivi e le decisioni in attesa."));
      const runs = [...this.data?.runs ?? []].sort((a, b) => Number(activeRunStatuses.has(b.status)) - Number(activeRunStatuses.has(a.status)) || b.updatedAt.localeCompare(a.updatedAt));
      for (const run of runs.slice(0, 40)) {
        const button = this.el("button", "model-option");
        button.type = "button";
        const copy = this.el("div", "grow");
        copy.append(this.el("h3", "", run.goal), this.el("p", "", this.t`${this.data?.projects.find((item) => item.id === run.projectId)?.name ?? this.t("Progetto")} · ${run.tasks.length} attività · ${this.relativeTime(run.updatedAt)}`));
        button.append(copy, this.pill(run.status));
        button.addEventListener("click", () => {
          dialog.close();
          this.openRun(run, "control");
        });
        body.append(button);
      }
      if (!runs.length) body.append(this.el("p", "empty", this.t("Nessuna missione avviata. Descrivi un obiettivo al tuo orchestratore per cominciare.")));
      const pending = this.data?.approvals.filter((item) => item.status === "pending") ?? [];
      if (pending.length) {
        body.append(this.el("div", "section-heading", "Decisioni in attesa"));
        for (const approval of pending) body.append(this.approvalElement(approval));
      }
    }
    turnSettings(mission) {
      const auto = this.automaticModel, routing = this.routing, autonomy = this.autonomy;
      return {
        routeId: auto ? "" : this.routeId,
        routing: auto ? { ...routing, strategy: "auto", intentRouting: true, accountSelection: routing.fallbackRouteIds.length ? void 0 : "same-model" } : routing,
        permissions: mission ? this.approvalPermissions : { write: false, commands: false, deploy: false },
        maxIterations: autonomy.maxIterations,
        ...!this.data?.workbenchFeatures?.teamProfiles || this.customParallel ? { maxParallel: autonomy.maxParallel } : {},
        ...this.editorWorkspaceEnabled ? { editorScope: null } : {}
      };
    }
    async send() {
      if (this.data?.user.id === "guest") {
        this.showLogin();
        return;
      }
      if (this.sending || !this.canWrite || !this.project) return;
      const input = this.q("#message-input");
      const text = input.value;
      if (!text.trim()) return;
      const mode = this.q("#mode-select").value;
      const intent = this.requestIntent();
      const mission = this.activeMission;
      const steer = mode === "steer" && intent.kind !== "service" ? mission : void 0;
      const blocker = this.composerBlocker(intent, !!steer);
      if (blocker) {
        blocker.action?.();
        return;
      }
      const epoch = this.identityEpoch, projectId = this.projectId, originalThread = this.conversationId;
      const auto = this.automaticModel;
      const settings = this.turnSettings(intent.mode === "mission");
      const approval = this.nextApproval;
      const { routeId, routing } = settings;
      const attachmentIds = this.selectedAttachments.map((item) => item.id);
      const sentDraft = { text: input.value, attachmentIds, routeId: this.routeId, ...this.personalPickerDraft() };
      this.saveDraft();
      const branch = this.conversation?.branch;
      let parentId = branch && this.data?.conversations.find((item) => item.id === branch.conversationId)?.messages.find((message) => message.id === branch.messageId)?.runId;
      const workspaceIsolation = intent.mode === "mission" ? this.nextWorkspaceIsolation : void 0;
      const viewing = () => !this.disposed && epoch === this.identityEpoch && this.projectId === projectId && this.conversationId === thread;
      let thread = originalThread;
      this.sending = true;
      this.updateComposer();
      try {
        let run;
        if (branch && !parentId && this.data?.chatArchive?.ids.includes(branch.conversationId)) {
          const origin = await this.api.request("GET", "/api/conversations/" + encodeURIComponent(branch.conversationId));
          if (epoch !== this.identityEpoch || !viewing()) return;
          parentId = origin.messages.find((m) => m.id === branch.messageId)?.runId;
        }
        const parentRunId = parentId;
        if (steer) await this.api.request("POST", `/api/runs/${encodeURIComponent(steer.id)}/steer`, { text, attachmentIds });
        else {
          if (!thread) {
            const conversation = await this.api.request("POST", "/api/conversations", { projectId, routeId, ...auto ? { intentRouting: true } : routeId ? { accountSelection: routing.strategy === "pinned" ? "pinned" : routing.accountSelection } : {} });
            if (epoch !== this.identityEpoch) return;
            if (viewing()) this.conversationId = conversation.id;
            thread = conversation.id;
            if (approval?.key === `${projectId}/new` && this.nextApproval === approval) approval.key = `${projectId}/${thread}`;
          }
          run = await this.api.request("POST", `/api/conversations/${encodeURIComponent(thread)}/messages`, { ...settings, text, mode: mode === "steer" ? "auto" : mode, attachmentIds, ...workspaceIsolation ? { workspaceIsolation } : {}, ...parentRunId ? { parentRunId } : {} });
        }
        if (epoch !== this.identityEpoch) return;
        if (run?.mode === "mission" && this.nextApproval === approval) this.nextApproval = void 0;
        if (intent.mode === "mission") this.nextWorkspaceIsolation = void 0;
        this.customParallel = false;
        const draftKey = `${projectId}/${originalThread || "new"}`;
        const draft = this.drafts.get(draftKey);
        if (draft?.text === text && draft.attachmentIds.join("/") === attachmentIds.join("/")) this.drafts.delete(draftKey);
        if (viewing() && run && (!mission || intent.mode === "mission")) {
          this.runId = run.id;
          this.taskId = "";
        }
        if (!originalThread && thread && sentDraft.routing) this.routingOverrides.set(projectId + "/" + thread, structuredClone(sentDraft.routing));
        await this.draftSync?.consume(draftKey, sentDraft);
        if (this.disposed || epoch !== this.identityEpoch) return;
        if (viewing()) {
          if (input.value === sentDraft.text && this.routeId === sentDraft.routeId && this.selectedAttachments.map((item) => item.id).join("/") === attachmentIds.join("/")) {
            input.value = "";
            this.selectedAttachments = [];
          }
          this.saveDraft();
          this.renderAttachments();
          if (steer) this.toast(this.t("Indicazione salvata. La missione si mette in pausa: usa Riprendi per ripianificare."));
          this.savePosition();
        }
        await this.refresh();
      } catch (error) {
        if (epoch === this.identityEpoch) this.showBanner(this.errorMessage(error), true);
      } finally {
        if (!this.disposed && epoch === this.identityEpoch) {
          this.sending = false;
          this.updateComposer();
        }
      }
    }
    async runAction(run, action) {
      try {
        await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/${action}`, this.controlRevision(run));
        await this.refresh();
      } catch (error) {
        this.showBanner(this.errorMessage(error), true);
      }
    }
    async taskAction(task, action) {
      await this.api.request("POST", `/api/tasks/${encodeURIComponent(task.id)}/${action}`, this.controlRevision(this.data?.runs.find((run) => run.tasks.some((item) => item.id === task.id))));
      if (action === "resume") this.taskProgress.delete(task.id);
      await this.refresh();
    }
    taskSteerDialog(task) {
      const { dialog, body } = this.modal(this.t`Guida ${this.roleLabels[task.role] ?? this.t("l\u2019agente")}`, this.t("L\u2019istruzione riguarda questa attivit\xE0. Se l\u2019agente \xE8 al lavoro viene messo in pausa; gli altri rami indipendenti possono continuare."));
      const form = this.el("form");
      const text = this.el("textarea");
      text.rows = 5;
      text.required = true;
      text.maxLength = 12e3;
      text.placeholder = this.t("Indica cosa deve cambiare in questa attivit\xE0\u2026");
      const error = this.el("p", "form-error");
      error.hidden = true;
      const submit = this.el("button", "button primary full", this.t("Invia all\u2019agente"));
      submit.type = "submit";
      form.append(this.field(task.label, text), error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          await this.api.request("POST", `/api/tasks/${encodeURIComponent(task.id)}/steer`, { text: text.value, ...this.controlRevision(this.data?.runs.find((run) => run.tasks.some((item) => item.id === task.id))) });
          await this.refresh();
          dialog.close();
        });
      });
      text.focus();
    }
    initDraftSync() {
      this.draftSync?.dispose();
      this.draftConflicts.clear();
      const epoch = this.identityEpoch;
      this.draftSync = new DraftSync(this.api, (key, draft) => {
        if (epoch !== this.identityEpoch || this.disposed) return;
        this.drafts.set(key, draft);
        if (this.data?.workbenchFeatures?.personalPicker) {
          if (draft.routing) this.routingOverrides.set(key, structuredClone(draft.routing));
          else this.routingOverrides.delete(key);
        }
        if (key === `${this.projectId}/${this.conversationId || "new"}`) {
          this.restoreDraft(false);
          this.renderAttachments();
          this.updateComposer();
        }
      }, (key, remote) => {
        if (epoch !== this.identityEpoch || this.disposed) return;
        this.draftConflicts.set(key, remote);
        this.renderDraftConflict();
      }, this.data?.workbenchFeatures?.personalPicker === true);
      if (!this.root.querySelector("#draft-conflict")) {
        const button = this.button(this.t("Confronta bozze"), () => this.draftConflictDialog(), { className: "text-button" });
        button.id = "draft-conflict";
        button.hidden = true;
        this.q(".composer-caption").append(button);
      }
    }
    renderDraftConflict() {
      const button = this.root.querySelector("#draft-conflict");
      if (button) button.hidden = !this.draftConflicts.has(`${this.projectId}/${this.conversationId || "new"}`);
    }
    draftConflictDialog() {
      const key = `${this.projectId}/${this.conversationId || "new"}`, remote = this.draftConflicts.get(key);
      if (!remote) return;
      const { dialog, body } = this.modal(this.t("Due bozze per questa conversazione"), this.t("Un\u2019altra finestra ha salvato una versione diversa. Entrambe restano disponibili finch\xE9 scegli."));
      const local = this.el("textarea");
      local.readOnly = true;
      local.rows = 7;
      local.value = this.drafts.get(key)?.text ?? "";
      const other = this.el("textarea");
      other.readOnly = true;
      other.rows = 7;
      other.value = remote.text;
      body.append(this.field(this.t("Questa finestra"), local), this.field(this.t("Bozza sul coordinator"), other));
      for (const useLocal of [true, false]) body.append(this.button(useLocal ? this.t("Mantieni questa bozza") : this.t("Usa la bozza del coordinator"), async () => {
        this.draftConflicts.delete(key);
        await this.draftSync?.resolve(key, remote, useLocal);
        this.renderDraftConflict();
        dialog.close();
      }, { className: "button full" }));
    }
    personalPickerDraft() {
      const routing = this.data?.workbenchFeatures?.personalPicker && this.routingOverrides.get(this.routingKey);
      return routing ? { routing: structuredClone(routing) } : {};
    }
    saveDraft() {
      if (!this.projectId || !this.canWrite) return;
      const key = `${this.projectId}/${this.conversationId || "new"}`;
      const draft = { text: this.q("#message-input").value, attachmentIds: this.selectedAttachments.map((item) => item.id), routeId: this.routeId, ...this.personalPickerDraft() };
      this.drafts.set(key, draft);
      this.draftSync?.change(key, draft);
      if (this.drafts.size > 100) this.drafts.delete(this.drafts.keys().next().value);
      if (this.draftTimer) {
        clearTimeout(this.draftTimer);
        if (this.draftTimerKey && this.draftTimerKey !== key) void this.draftSync?.save(this.draftTimerKey);
      }
      this.draftTimerKey = key;
      this.draftTimer = setTimeout(() => {
        this.draftTimer = void 0;
        void this.draftSync?.save(key);
      }, 500);
    }
    restoreDraft(loadRemote = true) {
      const key = `${this.projectId}/${this.conversationId || "new"}`, draft = this.drafts.get(key);
      this.q("#message-input").value = draft?.text ?? "";
      this.selectedAttachments = this.data?.artifacts.filter((item) => item.projectId === this.projectId && draft?.attachmentIds.includes(item.id)) ?? [];
      if (this.shortcutProvider) {
        this.setShortcutScope(new URLSearchParams(this.win.location.hash.slice(1)).has("route"));
        if (!this.shortcutRoutes(this.shortcutProvider).some((route) => route.id === this.routeId)) this.routeId = "";
      } else {
        this.routeId = draft?.routeId || this.conversation?.routeId || this.project?.routes.primary || this.data?.models.find((item) => this.usableRoute(item))?.id || "";
      }
      this.renderDraftConflict();
      if (loadRemote && this.projectId && this.canWrite) void this.draftSync?.load(key);
    }
    steerDialog(run) {
      const { dialog, body } = this.modal(this.t("Guida la squadra"), this.t("L\u2019istruzione viene conservata. La missione si mette in pausa; premi Riprendi per ripianificare il lavoro."));
      const form = this.el("form");
      const text = this.el("textarea");
      text.rows = 5;
      text.required = true;
      text.maxLength = 12e3;
      const submit = this.el("button", "button primary full", this.t("Invia istruzione"));
      submit.type = "submit";
      const error = this.el("p", "form-error");
      error.hidden = true;
      form.append(this.field(this.t("Nuova indicazione"), text), error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/steer`, { text: text.value, ...this.controlRevision(run) });
          dialog.close();
          await this.refresh();
        });
      });
      text.focus();
    }
    releaseDialog(run) {
      const project = this.data.projects.find((item) => item.id === run.projectId);
      const target = this.data.targets.find((item) => item.id === (run.spec?.targetId ?? project?.targetId));
      const recipe = run.spec?.deploymentRecipeId ?? project?.deploymentRecipeId;
      const { dialog, body } = this.modal(this.t("Rilascio in produzione"), this.t("Approvi questa consegna e la ricetta configurata, con le evidenze registrate."));
      body.append(this.el("h3", "", run.goal), this.el("p", "fine-print", this.t`Target ${target?.label ?? this.t("non configurato")} · Ricetta ${recipe ?? this.t("non configurata")}`));
      if (run.verification?.digest) body.append(this.el("p", "fine-print", "Revisione verificata"), this.el("code", "release-digest", run.verification.digest));
      for (const evidence of this.data.evidence.filter((item) => item.runId === run.id)) {
        const row = this.el("p", "fine-print");
        row.textContent = `${evidence.ok ? "\u2713" : "!"} ${evidence.title}`;
        body.append(row);
      }
      body.append(this.info(this.t("Il servizio eseguir\xE0 la ricetta autorizzata sul target indicato e ne registrer\xE0 l\u2019esito. La produzione sar\xE0 dichiarata riuscita soltanto dopo i controlli previsti.")));
      const error = this.el("p", "form-error");
      error.hidden = true;
      body.append(error);
      const button = this.button(this.t("Autorizza questo rilascio"), () => this.formAction(button, error, async () => {
        await this.api.request("POST", `/api/runs/${encodeURIComponent(run.id)}/release`, run.verification ? { verificationDigest: run.verification.digest } : {});
        dialog.close();
        await this.refresh();
      }), { className: "button primary full", icon: "rocket", disabled: !this.operator || !run.verificationPassed || !recipe });
      body.append(button);
    }
    attachmentDialog() {
      if (!this.project) return;
      const { dialog, body } = this.modal(this.t("Aggiungi contesto al messaggio"), this.t("Carica un documento o riutilizza un allegato del progetto."));
      body.append(this.button(this.t("Carica file di testo o Markdown"), () => {
        dialog.close();
        this.q("#file-input").click();
      }, { className: "button primary full", icon: "upload" }));
      if (this.api.native && this.api.attachSelection) body.append(this.button(this.t("Allega la selezione di VS Code"), () => {
        dialog.close();
        this.api.attachSelection?.();
      }, { className: "button full", icon: "code" }));
      const files = this.data.artifacts.filter((item) => item.projectId === this.projectId && item.kind === "attachment");
      for (const file of files) body.append(this.button(file.name, () => {
        if (!this.selectedAttachments.some((item) => item.id === file.id)) this.selectedAttachments.push(file);
        this.saveDraft();
        this.renderAttachments();
        dialog.close();
      }, { className: "model-option", icon: "file" }));
      body.append(this.el("p", "fine-print", this.t("Massimo 1 MiB per documento. I documenti restano associati al progetto e sono accessibili solo agli utenti autorizzati.")));
    }
    uploadScope() {
      return { epoch: this.identityEpoch, projectId: this.projectId, conversationId: this.conversationId, attach: this.view === "control" };
    }
    async uploadFiles(files) {
      const scope = this.uploadScope();
      this.saveDraft();
      for (const file of files) {
        try {
          if (scope.epoch !== this.identityEpoch || this.disposed) return;
          if (file.size > 1024 * 1024) throw new Error(this.t`${file.name}: supera il limite di 1 MiB.`);
          const content2 = await file.text();
          if (content2.includes("\0") || content2.includes("\uFFFD")) throw new Error(this.t`${file.name}: usa un file di testo UTF-8.`);
          await this.uploadText(file.name, content2, scope.attach, scope);
        } catch (error) {
          if (scope.epoch === this.identityEpoch && !this.disposed) this.showBanner(this.errorMessage(error), true);
        }
      }
    }
    async uploadText(name, content2, attach, scope = this.uploadScope()) {
      if (!scope.projectId) {
        this.toast(this.t("Scegli prima un progetto."), true);
        return;
      }
      if (this.disposed || scope.epoch !== this.identityEpoch || !this.data?.projects.some((project) => project.id === scope.projectId)) return;
      const selected = () => this.projectId === scope.projectId && this.conversationId === scope.conversationId;
      if (selected()) this.saveDraft();
      try {
        const artifact = await this.api.request("POST", "/api/artifacts", { projectId: scope.projectId, name, content: content2, kind: "attachment" });
        if (this.disposed || scope.epoch !== this.identityEpoch || !this.data?.projects.some((project) => project.id === scope.projectId)) return;
        if (artifact.projectId !== scope.projectId) throw new Error(this.t("Conversazione non disponibile."));
        if (!this.data.artifacts.some((item) => item.id === artifact.id)) this.data.artifacts.push(artifact);
        const exists = !scope.conversationId || (this.data.chatArchive?.ids.includes(scope.conversationId) ?? this.data.conversations.some((chat) => chat.id === scope.conversationId));
        if (attach && exists) {
          if (selected()) {
            if (!this.selectedAttachments.some((item) => item.id === artifact.id)) this.selectedAttachments.push(artifact);
            this.saveDraft();
            this.renderAttachments();
          } else {
            const key = `${scope.projectId}/${scope.conversationId || "new"}`, previous = this.drafts.get(key);
            if (previous && !previous.attachmentIds.includes(artifact.id)) {
              const draft = { ...previous, attachmentIds: [...previous.attachmentIds, artifact.id] };
              this.drafts.set(key, draft);
              this.draftSync?.change(key, draft);
              await this.draftSync?.save(key);
            }
          }
        }
        await this.refresh();
        if (scope.epoch === this.identityEpoch && !this.disposed) this.toast(this.t`Documento aggiunto: ${artifact.name}`);
      } catch (error) {
        if (scope.epoch === this.identityEpoch && !this.disposed) this.showBanner(this.errorMessage(error), true);
      }
    }
    renderAttachments() {
      const container = this.q("#attachments-preview");
      container.replaceChildren();
      container.hidden = !this.selectedAttachments.length;
      for (const artifact of this.selectedAttachments) {
        const chip = this.el("span", "attachment-chip");
        chip.append(this.icon("file"), this.el("span", "truncate", artifact.name), this.button("", () => {
          this.selectedAttachments = this.selectedAttachments.filter((item) => item.id !== artifact.id);
          this.saveDraft();
          this.renderAttachments();
        }, { className: "icon-button", icon: "close", title: this.t`Rimuovi ${artifact.name} dal prossimo messaggio` }));
        container.append(chip);
      }
    }
    async openArtifact(id, diff = false) {
      const epoch = this.identityEpoch;
      const current = () => !this.disposed && epoch === this.identityEpoch;
      const metadata = this.data?.artifacts.find((file) => file.id === id);
      if (metadata?.encoding === "base64") {
        await this.downloadArtifact(metadata);
        return;
      }
      let artifact;
      try {
        artifact = await this.api.request("GET", `/api/artifacts/${encodeURIComponent(id)}`);
      } catch (error) {
        if (current()) throw error;
        return;
      }
      if (!current()) return;
      if (artifact.encoding === "base64") {
        await this.downloadArtifact(artifact);
        return;
      }
      if (!diff) {
        this.textDialog(artifact.name, artifact.content);
        return;
      }
      if (this.api.openDiff) {
        this.api.openDiff(artifact.content);
        return;
      }
      const { body } = this.modal(artifact.name);
      const preview = this.el("pre", "verified-diff");
      preview.append(this.el("code", "", artifact.content));
      body.append(preview);
    }
    async downloadArtifact(artifact) {
      await this.saveDownload(`/api/artifacts/${encodeURIComponent(artifact.id)}/download`, artifact.path?.split("/").pop() || artifact.name);
    }
    contextElement(report) {
      const summary = this.el("div");
      const budget = this.t`${this.formatNumber(report.estimatedTokens)} token stimati / ${this.formatNumber(report.budgetTokens)} disponibili · ${this.formatNumber(report.reservedOutputTokens)} riservati alla risposta.`;
      summary.append(this.el("p", "context-summary", report.truncated ? this.t`${budget} Alcune fonti sono state escluse o ridotte.` : budget));
      const list = this.el("ul", "context-list");
      const projectId = this.projectId;
      for (const source of report.sources) {
        const item = this.el("li");
        const copy = this.el("span", "", `${source.included ? "\u2713" : "\u2212"} ${source.title}`);
        copy.append(this.el("p", "fine-print", `${source.reason}${source.revision === void 0 ? "" : this.t` · revisione ${source.revision}`}`));
        const citation = source.citation;
        if (citation) copy.append(this.button(this.t("Apri fonte citata"), () => this.openKnowledgeSource(projectId, citation), { className: "text-button" }));
        item.append(copy, this.el("small", "", `${this.formatNumber(source.estimatedTokens)} tok`));
        list.append(item);
      }
      summary.append(list, this.el("p", "fine-print", this.t`Metodo di stima · ${report.estimator}`));
      return summary;
    }
    contextDialog(report) {
      const { body } = this.modal(this.t("Il contesto dell\u2019agente"), this.t("Fonti incluse, esclusioni e budget della richiesta."), "context-source");
      body.append(this.contextElement(report));
      if (this.conversationId) body.append(this.button(this.t("Stato del lavoro"), () => this.checkpointDialog(), { className: "button subtle", icon: "layers" }));
    }
    textDialog(title, text) {
      const { body } = this.modal(title);
      const content2 = this.el("div", "message-body");
      content2.style.paddingLeft = "0";
      content2.append(renderMarkdown(this.document, text));
      body.append(content2);
    }
    async usersDialog() {
      const result = await this.api.request("GET", "/api/users");
      const users = Array.isArray(result) ? result : result.users;
      const { dialog, body } = this.modal(this.t("Utenti della control room"), this.t("Ogni persona ha una chiave distinta e un ruolo verificato sul server."));
      body.append(this.table([this.t("Nome"), this.t("Ruolo"), "ID"], users.map((item) => [item.name, this.roleLabels[item.role] ?? item.role, item.id])));
      const form = this.el("form");
      const name = this.input("text", "", this.t("Nome della persona"));
      name.required = true;
      const role = this.select([{ value: "member", label: this.t("Membro \xB7 progetti e agenti") }, { value: "viewer", label: this.t("Osservatore \xB7 sola lettura") }, { value: "operator", label: this.t("Operatore \xB7 infrastruttura e rilasci") }, { value: "admin", label: this.t("Amministratore") }], "member");
      const error = this.el("p", "form-error");
      error.hidden = true;
      const submit = this.el("button", "button primary full", this.t("Crea utente"));
      submit.type = "submit";
      form.append(this.field(this.t("Nome"), name), this.field(this.t("Ruolo"), role), error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this.formAction(submit, error, async () => {
          const result2 = await this.api.request("POST", "/api/users", { name: name.value, role: role.value });
          dialog.close();
          const secret = this.modal(this.t("Chiave del nuovo utente"), this.t`Chiave di ${result2.user.name}. Copiala ora e consegnala alla persona tramite un canale appropriato.`);
          const input = this.input("text", result2.token);
          input.readOnly = true;
          input.setAttribute("aria-label", this.t("Chiave personale mostrata una sola volta"));
          secret.body.append(input, this.el("p", "fine-print", this.t("Questa chiave viene mostrata una sola volta e non sar\xE0 inclusa nello storico della chat.")));
          input.select();
        });
      });
    }
    async startAccountLogin(accountId, fallback) {
      const previous = this.accountLoginDialog;
      this.accountLoginDialog = void 0;
      previous?.close();
      this.loginAccountId = accountId;
      this.loginFallback = fallback;
      this.loginFingerprint = void 0;
      this.renderLoginSnapshot({ accountId, status: "starting" });
      const loginPath = `/api/accounts/${encodeURIComponent(accountId)}/login`;
      try {
        const pending = await this.api.request("GET", loginPath);
        if (this.loginAccountId !== accountId) return;
        if (pending.status === "starting" || pending.status === "pending") {
          this.renderLoginSnapshot(pending);
          return;
        }
        const login = await this.api.request("POST", loginPath, {});
        if (this.loginAccountId === accountId && typeof login.status === "string") this.renderLoginSnapshot(login);
      } catch (error) {
        if (this.loginAccountId === accountId) this.renderLoginSnapshot({ accountId, status: "error", message: this.errorMessage(error) });
      }
    }
    loginEvent(event) {
      const data = event.data;
      if (!data || typeof data.accountId === "string" && data.accountId !== this.loginAccountId) return;
      this.renderLoginSnapshot(data);
    }
    renderLoginSnapshot(data) {
      const accountId = typeof data.accountId === "string" ? data.accountId : this.loginAccountId;
      if (data.status === "complete" || data.status === "cancelled") {
        this.accountLoginDialog?.close();
        this.accountLoginDialog = void 0;
        this.loginAccountId = void 0;
        this.loginFallback = void 0;
        this.loginFingerprint = void 0;
        if (this.loginTimer) clearTimeout(this.loginTimer);
        if (data.status === "complete") {
          this.toast(this.t("Accesso completato. Scegli il modello dell\u2019account."));
          const epoch = this.identityEpoch, scope = this.routingKey;
          void this.refresh().then(() => {
            if (!this.disposed && epoch === this.identityEpoch && scope === this.routingKey && accountId && this.account(accountId)) this.modelDialog(void 0, accountId);
          });
        }
        return;
      }
      const pending = data.status === "pending" || data.status === "starting";
      if (!pending && data.status !== "error") return;
      if (!this.accountLoginDialog?.isConnected) {
        const { dialog } = this.modal(this.t("Accedi con il servizio ufficiale"), this.t("Completa l\u2019autorizzazione nel sito del provider. Puoi riprendere la procedura da Account e connessioni."), "login-dialog");
        this.accountLoginDialog = dialog;
        dialog.addEventListener("close", () => {
          if (this.accountLoginDialog === dialog) {
            this.accountLoginDialog = void 0;
            this.loginAccountId = void 0;
            this.loginFallback = void 0;
            this.loginFingerprint = void 0;
            if (this.loginTimer) clearTimeout(this.loginTimer);
          }
        });
      }
      const fingerprint = JSON.stringify([accountId, data.status, data.operationId, data.userCode, data.verificationUri, data.responseRequired, data.message]);
      this.scheduleLoginCheck(pending ? accountId : void 0);
      if (this.loginFingerprint === fingerprint) return;
      this.loginFingerprint = fingerprint;
      const body = this.accountLoginDialog.querySelector(".dialog-body");
      body.replaceChildren();
      if (typeof data.userCode === "string") {
        const code = this.input("text", data.userCode);
        code.readOnly = true;
        code.setAttribute("aria-label", this.t("Codice temporaneo di accesso"));
        body.append(this.field(this.t("Codice temporaneo"), code));
      }
      if (typeof data.verificationUri === "string") {
        try {
          const url = new URL(data.verificationUri);
          if (url.protocol === "https:" && !url.port && !url.username && !url.password && ["auth.openai.com", "auth0.openai.com", "chatgpt.com", "accounts.google.com"].includes(url.hostname)) {
            if (this.api.native && this.api.openAuth) body.append(this.button(this.t("Apri autorizzazione ufficiale"), () => this.api.openAuth?.(url.href), { className: "button primary full" }));
            else {
              const link = this.el("a", "button primary full", this.t("Apri autorizzazione ufficiale"));
              link.href = url.href;
              link.target = "_blank";
              link.rel = "noopener noreferrer";
              body.append(link);
            }
          }
        } catch {
        }
      }
      if (data.responseRequired === true && pending && accountId && typeof data.operationId === "string") this.loginResponseForm(body, accountId, data.operationId);
      if (data.status === "error") {
        const error = this.el("p", "form-error", typeof data.message === "string" ? data.message : this.t("Accesso non riuscito."));
        error.setAttribute("role", "alert");
        body.append(error);
        if (accountId) body.append(this.button(this.t("Riprova"), () => this.startAccountLogin(accountId, this.loginFallback), { className: "button primary" }));
      } else {
        const status = this.el("p", "fine-print", data.status === "starting" ? this.t("Attendo le istruzioni di autorizzazione\u2026") : data.responseRequired ? this.t("Completa l\u2019accesso nel browser, poi invia il codice restituito dal provider.") : this.t("Attendo la conferma del servizio."));
        status.setAttribute("role", "status");
        body.append(status);
        if (accountId) body.append(this.button(this.t("Annulla richiesta di accesso"), async () => {
          const snapshot = await this.api.request("DELETE", `/api/accounts/${encodeURIComponent(accountId)}/login`);
          this.renderLoginSnapshot({ accountId, ...snapshot, status: snapshot.status ?? "cancelled" });
        }, { className: "button subtle" }));
      }
      if (this.loginFallback?.command) {
        const fallback = this.el("details", "advanced");
        fallback.append(this.el("summary", "", this.t("Usa il terminale del coordinator")), this.el("p", "fine-print", this.t("Conserva il comando, annulla la richiesta guidata ed eseguilo con l\u2019utente del servizio. Poi riapri Verifica account.")), this.el("pre", "connect-command", this.loginFallback.command));
        body.append(fallback);
      }
    }
    scheduleLoginCheck(accountId) {
      if (this.loginTimer) clearTimeout(this.loginTimer);
      if (accountId) this.loginTimer = setTimeout(() => {
        if (this.loginAccountId !== accountId || this.disposed) return;
        void this.api.request("GET", `/api/accounts/${encodeURIComponent(accountId)}/login`).then((snapshot) => {
          if (this.loginAccountId === accountId && ["starting", "pending", "error", "cancelled", "complete"].includes(String(snapshot.status))) this.renderLoginSnapshot(snapshot);
        }).catch(() => {
          if (this.loginAccountId === accountId) this.scheduleLoginCheck(accountId);
        });
      }, 3e3);
    }
    loginResponseForm(body, accountId, operationId) {
      const form = this.el("form", "login-response-form");
      const code = this.input("password", "", this.t("Codice o URL di reindirizzamento"));
      code.maxLength = 4096;
      code.required = true;
      code.autocomplete = "off";
      if (!this.api.native) form.append(this.field(this.t("Risposta di autorizzazione"), code));
      const error = this.el("p", "form-error");
      error.hidden = true;
      error.setAttribute("role", "alert");
      const submit = this.el("button", "button primary full", this.api.native ? this.t("Invia codice da VS Code") : this.t("Invia codice"));
      submit.type = "submit";
      form.append(error, submit);
      body.append(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const value = code.value.trim();
        code.value = "";
        if (!this.api.native && !value) return;
        void this.formAction(submit, error, async () => {
          const result = await this.api.request("POST", `/api/accounts/${encodeURIComponent(accountId)}/login/respond`, { operationId, ...this.api.native ? { requestCode: true } : { code: value } });
          if (typeof result.status === "string" && accountId === this.loginAccountId) this.renderLoginSnapshot(result);
        });
      });
    }
    confirm(title, detail, action) {
      const { dialog, body } = this.modal(title, detail);
      const error = this.el("p", "form-error");
      error.hidden = true;
      const actions = this.el("div", "dialog-actions");
      const confirm = this.button(this.t("Conferma"), () => this.formAction(confirm, error, async () => {
        await action();
        dialog.close();
      }), { className: "button danger" });
      actions.append(this.button(this.t("Annulla"), () => dialog.close(), { className: "button subtle" }), confirm);
      body.append(error, actions);
    }
    async formAction(button, error, action) {
      button.disabled = true;
      error.setAttribute("role", "alert");
      error.hidden = true;
      try {
        await action();
      } catch (reason) {
        error.textContent = this.errorMessage(reason);
        error.hidden = false;
      } finally {
        button.disabled = false;
      }
    }
    async perform(button, action) {
      if (button.disabled) return;
      const dialog = button.closest("dialog[open]");
      dialog?.querySelector(".dialog-action-error")?.remove();
      button.disabled = true;
      try {
        await action();
      } catch (error) {
        const message = this.errorMessage(error);
        if (dialog?.isConnected && dialog.hasAttribute("open")) {
          const feedback = this.el("p", "form-error dialog-action-error");
          feedback.setAttribute("role", "alert");
          (dialog.querySelector(".dialog-body") ?? dialog).prepend(feedback);
          feedback.textContent = message;
          feedback.scrollIntoView?.({ block: "nearest" });
        } else {
          this.showBanner(message, true);
        }
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    }
    updateDeliveryNotices(previous, current) {
      const verified = (run) => run.mode === "mission" && run.verificationPassed === true && (run.status === "succeeded" || run.status === "awaiting_release") && !!run.verification?.outputFiles?.length;
      const notices = this.q("#toasts");
      const before = new Map(previous.map((run) => [run.id, run]));
      const durable = this.data?.pendingDeliveries;
      const rows = durable ?? current.filter((run) => {
        if (!verified(run)) return false;
        const last = before.get(run.id);
        return last ? !verified(last) : this.events.some((event) => event.runId === run.id && event.type === "verification.recorded");
      }).map((run) => ({ runId: run.id, projectId: run.projectId, goal: run.goal, digest: run.verification.digest }));
      for (const notice of notices.querySelectorAll("[data-delivery-notice]")) {
        const keep = durable ? durable.some((row) => row.runId === notice.dataset.deliveryNotice && row.digest === notice.dataset.digest) : current.some((run) => run.id === notice.dataset.deliveryNotice && verified(run));
        if (!keep) notice.remove();
      }
      const epoch = this.identityEpoch;
      for (const row of rows) {
        if (Array.from(notices.children).some((el) => el.dataset.deliveryNotice === row.runId)) continue;
        const notice = this.el("div", "toast delivery-notice");
        notice.dataset.deliveryNotice = row.runId;
        notice.dataset.digest = row.digest;
        const project = this.data?.projects.find((project2) => project2.id === row.projectId);
        notice.append(this.el("strong", "", this.t("Consegna verificata")), this.el("span", "", [project?.name, row.goal].filter(Boolean).join(" \xB7 ")));
        const finish = async (open) => {
          const run = open && (this.data?.runs.find((run2) => run2.id === row.runId) ?? await this.api.request("GET", "/api/runs/" + encodeURIComponent(row.runId)));
          if (epoch !== this.identityEpoch || this.disposed) return;
          if (durable) await this.api.request("POST", "/api/me/deliveries/" + encodeURIComponent(row.runId) + "/read", { digest: row.digest });
          if (epoch !== this.identityEpoch || this.disposed) return;
          notice.remove();
          if (run) {
            this.openRun(run, "control");
            this.setTeamDrawer(false);
            this.root.querySelector(".thread-deliveries")?.scrollIntoView?.({ block: "nearest" });
          }
          if (durable) this.scheduleRefresh();
        };
        const actions = this.el("div", "row");
        actions.append(
          this.button(this.t("Apri consegna"), () => finish(true), { className: "button small" }),
          this.button(this.t("Chiudi"), () => finish(false), { className: "text-button small" })
        );
        notice.append(actions);
        notices.append(notice);
      }
    }
    toast(text, error = false) {
      const toast = this.el("div", `toast ${error ? "error" : ""}`, text);
      this.q("#toasts").append(toast);
      setTimeout(() => toast.remove(), 5500);
    }
    showBanner(message, error = false) {
      const banner = this.q("#banner");
      banner.hidden = false;
      banner.classList.toggle("error", error);
      this.q("#banner > span").textContent = message;
    }
    async downloadJson(name, value) {
      await this.downloadText(name, JSON.stringify(value, null, 2), "application/json");
    }
    async downloadText(name, text, mime) {
      if (this.api.native && this.api.saveFile) {
        await this.api.saveFile(name, text, mime);
        this.toast(this.t("Esportazione salvata."));
        return;
      }
      const url = URL.createObjectURL(new Blob([text], { type: mime }));
      const link = this.el("a");
      link.href = url;
      link.download = safeFilename(name);
      this.root.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
    }
    dispose() {
      this.disposed = true;
      this.messageHistory.clear();
      this.renderedMessages.clear();
      this.clearTeamJourney();
      this.conversationHistory.dispose();
      this.draftSync?.dispose();
      if (this.draftTimer) clearTimeout(this.draftTimer);
      this.subscription?.();
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      if (this.packetTimer) clearTimeout(this.packetTimer);
      if (this.loginTimer) clearTimeout(this.loginTimer);
      if (this.streamFrame !== void 0) this.win.cancelAnimationFrame(this.streamFrame);
      for (const dispose of this.disposers) dispose();
      this.api.dispose?.();
      this.root.replaceChildren();
    }
  };
  function initials(name) {
    return name.trim().split(/\s+/).slice(0, 2).map((item) => item.charAt(0).toUpperCase()).join("") || "y";
  }
  function safeFilename(input) {
    return input.replace(/[^\p{L}\p{N}._-]/gu, "-").slice(0, 80) || "conversazione";
  }
  if (typeof document !== "undefined") {
    const root = document.getElementById("app");
    if (root && !root.dataset.mounted) {
      root.dataset.mounted = "true";
      mountApp(root, createApi());
    }
  }
})();
