# API reference for the bundled manual

## Nuove API RC2

| Request | Description |
| --- | --- |
| `GET /api/chat-status/quota/:routeId` | Restituisce `{observedAt,accounts,models}` per l’account autorizzato del modello cloud selezionato. `quotaBucketIds` associa i modelli ai contatori dichiarati dal provider. Una finestra condivisa si legge una sola volta. Le selezioni locali o inaccessibili restituiscono elenchi vuoti. |
| `GET /api/conversations` | `projectId`, `q`, `cursor`, `limit` (1–100). Restituisce `{items,nextCursor,total,hasMore}` con metadati senza trascrizioni. Ricerca nei titoli e nei messaggi del titolare. Cursore legato a utente, progetto e ricerca; ordinamento per creazione immutabile e ID. |
| `GET /api/projects/:id/team-profile` | Profilo versionato della squadra, oppure proiezione legacy versione 0 senza riscrivere il progetto. |
| `PUT /api/projects/:id/team-profile` | `{expectedVersion,roles,limits}`. Gestione operatore titolare/amministratore, limiti fino a 128 task logici e 16 attivi. I permessi dei ruoli sono controllati dal coordinator. |
| `GET /api/runs/:id/tasks` | Pagina `{items,nextCursor?,total}` del DAG persistente, parametri `cursor` e `limit`. Richiede accesso alla missione. |
| `GET /api/runs/:id/tasks/:taskId/messages` | Pagina della discussione persistente del task; non una nuova conversazione privata. |
| `POST /api/runs/:id/tasks/:taskId/messages` | `{text,idempotencyKey,evidenceIds?,expectedUpdatedAt?}`. Mittente autenticato, destinatario fissato nell’URL. Le prove devono appartenere alla missione. |
| `POST /api/runs/:id/tasks/:taskId/delegate` | `{roleId,title,instruction,modelKey?,idempotencyKey,expectedUpdatedAt?}`. Figlio nei limiti del ruolo padre, della profondità e del budget della missione. Non riceve credito indipendente. |
| `POST /api/runs/:id/tasks/:taskId/cancel-branch` | `{expectedUpdatedAt?}`. Ferma il ramo selezionato senza modificare l’autorità dei fratelli. |
| `GET /api/runs/:id/grants` | `{revision,grants,canManage,capabilities,candidates,...}`. Le capacità sono `view`, `steer`, `approve`, `release`. |
| `PUT /api/runs/:id/grants` | `{expectedRevision,grants:[{userId,capabilities}]}`. Solo titolare, membri correnti del progetto, controllo di concorrenza obbligatorio. |
| `POST /api/accounts/:id/access-review` | Verifica mirata di un accesso HTTP ripristinato, con nota e confronto dell’incidente osservato. Non modifica i diritti del provider. Contratto e limiti in `RC6-PROVIDERS.md`. |
| `POST /api/projects` | `{name,description?,memberIds?,routes?,routing?,targetId?,workspace?,workspaceIsolation?,verifyRecipeIds?,deploymentRecipeId?}` → `201 Project`. `workspaceIsolation` accetta `shared` e `git-worktree`. |
| `PATCH /api/projects/:id` | Stessi campi modificabili → `200 Project`; proprietario del progetto o admin. |
| `GET /api/projects/developer-candidates` | Utente autenticato abilitato a creare progetti. Restituisce `{candidates:[{id,name,role}]}` per la creazione con `memberIds`. |
| `GET /api/projects/:id/developers` | `{projectId,owner,members,candidates,canManage}`. Ogni persona contiene solo `id`, `name` e `role`. I candidati sono visibili al titolare e agli amministratori. |
| `PATCH /api/projects/:id/developers` | Titolare o amministratore. Una sola azione tra `{"add":["usr_…"]}`, `{"remove":["usr_…"]}` e `{"addAll":true}`. Aggiornamento atomico del solo progetto, anche durante il lavoro degli altri membri. Una revoca con lavoro attivo o effetti incerti del developer restituisce 409. |
| `POST /api/projects/:id/reindex` | `{}` → `{indexed,skipped}`; utente non viewer autorizzato, route embedding configurata. |
| `POST /api/conversations` | `{projectId,title?,routeId?}` → `201 Conversation`, privata del richiedente; massimo 250 per utente. |
| `GET /api/conversations/:id` | `Conversation`, solo proprietario. |
| `PATCH /api/conversations/:id` | Rinomina con `title` (1–200 caratteri). `expectedTitle` facoltativo rileva le modifiche da altre finestre. Restituisce la conversazione aggiornata oppure 409 in caso di conflitto. |
| `DELETE /api/conversations/:id` | Elimina il thread personale. Restituisce `{ok:true}` oppure 409 per missioni aperte o effetti incerti. Restano disponibili rami già creati, missioni, prove e file del progetto. Rimuove anche bozza, checkpoint e copie private del prompt assemblato. |
| `POST /api/conversations/:id/messages` | Body seguente → `202 Run`, solo proprietario autorizzato. |
| `GET /api/connections/options` | `{presets,configured,detectionScope}`; utente non viewer. I preset per nuovi provider sono disponibili agli operator/admin; i member vedono connessioni HTTP già disponibili. |
| `POST /api/connections/detect` | `{}` → `{candidates,scope}`; operator/admin. Verifica Ollama/LM Studio sul loopback del coordinator e gli endpoint configurati visibili, senza scansione LAN o avvio di modelli. Timeout complessivo 8 secondi. |
| `POST /api/connections` | `ConnectionInput` → `200 ConnectionResult`; utente non viewer, con ulteriori controlli di ruolo/proprietà. Timeout della verifica 15 secondi. |
| `POST /api/providers` | Operator/admin. `{label,kind,baseUrl?,tag?,nodeIds?,resourceGroupIds?}` → `201 Provider`. |
| `POST /api/accounts` | `{providerId,label,secret?,shared?}` → `201 Account`; privato su provider disponibile, condivisione solo operator/admin. |
| `POST /api/accounts/:id/discover` | Proprietario; `{}` → `{models,account,warnings}`, limite 45 secondi. Native solo operator/admin. |
| `POST /api/accounts/:id/login` | Operatore o admin titolare. `{}` → 202 con stato, `operationId` e `accountId`. L’esito arriva attraverso `account.login`. |
| `PATCH /api/models/:id` | Operator/admin e proprietario dell'account; `{label?,enabled?,contextWindow?,capabilities?,resourceGroupIds?}` → `ModelRoute`. |
| `POST /api/artifacts` | `{projectId,name,content,conversationId?,attachmentScope?,encoding?}` → `201 Artifact`. Testo UTF-8 e Markdown fino a 1 MiB. Per PDF, DOCX e immagini PNG, JPEG, WebP o GIF fino a 5 MiB usare `encoding: "base64"`. |
| `GET /api/artifacts/:id` | Metadati più `content`, solo proprietario autorizzato. Per i risultati binari `encoding: "base64"` descrive il contenuto del JSON. |
| `GET /api/artifacts/:id/download` | Byte originali, MIME del file e `Content-Disposition: attachment`, con verifica SHA-256 e accesso del proprietario. |
| `DELETE /api/artifacts/:id` | `{ok:true}`; bloccato finché l'utente ha qualunque run non terminale. |
| `POST /api/memories` | `{projectId,title,content,kind,scope?,sourceIds?}` → `201 Memory` candidata. |
| `PATCH /api/memories/:id` | Proprietario; `{title?,content?,scope?,status?}` → nuova revisione di `Memory`. |
| `DELETE /api/memories/:id` | Proprietario; elimina memoria, revisioni, chunk, indice e vettori, non conversazioni o documenti sorgente. |
| `POST /api/memories/search` | `{projectId,query}` → `{results:[{memory,score,method}]}`, fra memorie approvate visibili. |
| `POST /api/telemetry/refresh` | `{}` → `{telemetry}`, sonde preconfigurate, nessun host fornito dal client; utente non viewer. |
| `GET /api/users` | Admin; `{users}`. |
| `POST /api/users` | Admin; `{name,role}` → `201 {user,token}`, nuova chiave mostrata una volta. |
| `GET /api/conversations/:id/deliveries` | `{conversationId, revision, files, unavailableCount}`. Ogni file comprende percorso originale, percorso ZIP, ID artefatto, byte, MIME, SHA-256, origine, messaggio e data. |
| `GET /api/conversations/:id/deliveries/download?revision=<revision>` | ZIP dei file disponibili a quella revisione. Una raccolta vuota restituisce 404. Una revisione superata restituisce 409. |
| `POST /api/conversations/:id/deliveries` | Un operatore proprietario collega fino a 12 allegati testuali privati del progetto a un messaggio utente con `{messageId,attachmentIds}`. Restituisce 201 alla creazione o 200 per la stessa ricevuta. |
| `POST /api/conversations/:id/branch` | Riceve `messageId`, un `title` facoltativo e, facoltativamente, `expectedHistoryRevision`. Restituisce il nuovo thread con il prefisso fino al messaggio incluso e l’origine in `branch.conversationId`, `branch.messageId` e `branch.messageNumber` (da 1). Una revisione diversa da quella attesa restituisce 409 `CONVERSATION_CHANGED`. |
| `GET /api/runs/:id/events?after=N` | Fino a 200 eventi del run del proprietario, ordinati per ID, con `nextCursor` per la pagina seguente. |
| `GET /api/accounts/:id/login` | Stato effimero accessibile al proprietario, riprende il dialogo di consenso dopo un refresh. |
| `POST /api/accounts/:id/login/respond` | Per la richiesta Google in attesa accetta `operationId` e `code`, anche come URL di ritorno corrispondente. |
| `DELETE /api/accounts/:id/login` | Annulla il processo del login relativo a quell’account. |
| `GET /api/usage` | Uso API per account e rotta del chiamante, con turni conversazionali misurati e deduplicati fra rami. |
| `POST /api/switch` | Requires an explicit operator or administrator bearer key. A browser session cookie alone returns HTTP 401. `providerId` sceglie un motore con attivazione configurata. `action: "stop"` è disponibile per un profilo Strata con endpoint di arresto e health configurati. Il lease copre l’operazione. |
| `POST /v1/responses` | Conversazioni testuali stateless con `input`, `instructions`, eventi SSE, function tools, namespace e `function_call_output`. Il client gestisce lo storico. |
| `POST /v1/chat/completions` e `POST /v1/responses` | Accettano `routing: {"strategy":"auto","fallbackRouteIds":[...]}`. Con strategia fissa un limite provider interessa soltanto la rotta richiesta. La risposta include la rotta scelta e l’attesa nelle intestazioni `X-Yed1z-Route` e `X-Yed1z-Queue-Ms`. |
| `GET /v1/models` | Elenca rotte accessibili, modelli a monte, alias per i client storici e interfacce supportate. Le CLI native si invocano tramite il progetto. |
| GET /api/runs?projectId=&conversationId=&limit=&cursor= | Pagina con items, total, hasMore, nextCursor; massimo 200. |
| GET /api/runs/:id | Dettaglio del proprio run con accesso corrente al progetto. |
| GET /api/evidence?projectId=&runId=&limit=&cursor= | Pagina autorizzata, massimo 1.000. |
| GET /api/evidence/:id | Evidenza autorizzata per ID. |
| GET /api/runs/:id/dossier | Run, manifest di contesto, prima pagina evidenze con cursore, artefatti e ricevuta di verifica. |
| GET /api/runs/:id/context | Metadati e digest dei prompt per tentativo/cambio rotta. |
| GET /api/runs/:id/context?includeMessages=true | Copia esatta privata quando tutte le fonti restano accessibili; altrimenti indicazione di indisponibilità. |
| GET /api/conversations/:id/checkpoint?revision= | Checkpoint corrente o revisione storica privata. |
| PUT /api/conversations/:id/checkpoint | objective, constraints, decisions, superseded, openWork, messageIds, sourceRefs, expectedRevision obbligatoria. |
| GET /api/me/position | Ultima posizione autorizzata oppure null. |
| PATCH /api/me/position | projectId, conversationId?, runId?, taskId?, view. Non modifica la navigazione di altri client attivi. |
| GET /api/projects/:id/drafts/:conversation_or_new | Bozza privata con revision. |
| PUT /api/projects/:id/drafts/:conversation_or_new | text, attachmentIds, routeId, expectedRevision; 409 DRAFT_CONFLICT conserva la versione concorrente. |
| POST /api/models/:id/verify | tools?:boolean; breve generazione esplicita, rispetta scheduler/quote. Niente esecuzione di tool con effetti. Le CLI native usano una conversazione nel workspace autorizzato. |
| PATCH /api/models/:id | Aggiunto routingEstimate oppure null per rimuovere la stima. Operatore autorizzato. |
| GET /api/lifecycle | Operatore: ricevute centrali delle commutazioni, incluse quelle incerte. |
| POST /api/lifecycle/:id/reconcile | Operatore: outcome=completed/not_applied/rolled_back, note, executorStopped:true. Verifica ricevuta remota prima dello sblocco centrale. |
| `GET /` | Elenco delle conversazioni del progetto dalle più recenti per data di creazione, con conteggio delle esecuzioni e ultima esecuzione. |
| `GET /:threadId` | Scheda della conversazione e pagina delle sue esecuzioni. I dettagli privati delle singole run restano sugli endpoint personali. |
| `PUT /:threadId/share` | L’autore pubblica o aggiorna `{"title":"Verifica terreno","handoff":"Riprodurre la regressione nel chunk nord"}`. I limiti sono 200 e 12.000 caratteri. Due stringhe vuote ritirano la pubblicazione. |
| `GET /:threadId/notes` | Pagina delle note condivise, dalle più recenti, con identità dell’autore e data. |
| `POST /:threadId/notes` | Un developer pubblica `{"text":"La fixture del chunk nord fallisce","clientId":"invio-123"}`. Il testo ammette 8.000 caratteri. Con lo stesso `clientId` e testo, un retry restituisce la stessa nota. Il riuso con testo differente restituisce 409, il retry dopo il ritiro restituisce 410. |
| `DELETE /:threadId/notes/:noteId` | Ritira una nota. Possono ritirarla l’autore, il proprietario del progetto o un amministratore abilitato. |
| `POST /:threadId/continue` | Con il corpo `{}` apre o ritrova il ramo personale del developer e restituisce `{"conversation": …}`. L'operatore sceglie quando inviare il prossimo prompt. |
