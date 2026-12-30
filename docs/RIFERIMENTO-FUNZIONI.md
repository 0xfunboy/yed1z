# API reference for the bundled manual

| Request | Description |
| --- | --- |
| `GET /api/conversations` | Cerca nello storico personale e carica pagine di metadati oltre le prime 250 chat, con `projectId`, `q`, `cursor`, `limit`. |
| `GET /api/projects/{projectId}/team-profile` | Legge ruoli e budget della squadra, con revisione e proiezione dei progetti precedenti. |
| `PUT /api/projects/{projectId}/team-profile` | Salva ruoli, strumenti e limiti mediante `expectedVersion`; non può concedere strumenti oltre la classe di autorità. |
| `GET /api/runs/{runId}/tasks` | Consulta i task persistenti a pagine, separando numero logico e agenti attivi. |
| `GET /api/runs/{runId}/tasks/{taskId}/messages` | Consulta la discussione e le conferme di lettura del task. |
| `POST /api/runs/{runId}/tasks/{taskId}/messages` | Invia un messaggio attribuito all’operatore con `idempotencyKey`, testo e prove della missione. |
| `POST /api/runs/{runId}/tasks/{taskId}/delegate` | Ammette un figlio nei limiti del padre, senza creare autorità o credito aggiuntivi. |
| `POST /api/runs/{runId}/tasks/{taskId}/cancel-branch` | Annulla il ramo selezionato e conserva prove ed eventuali effetti incerti. |
| `GET /api/runs/{runId}/grants` | Legge accessi espliciti, capacità effettive e revisione della condivisione. |
| `PUT /api/runs/{runId}/grants` | Il titolare concede o revoca view/steer/approve/release ai membri, usando `expectedRevision`. |
| `POST /api/accounts/{accountId}/access-review` | Prova mirata di un accesso HTTP ripristinato sullo stesso account, con nota e confronto dell’incidente. Nessun cambio di policy o rotazione. |
| `GET /`, `GET /index.html`, `GET /cockpit/classic` | Caricano l’HUD hardware storico con chassis, indicatori e telemetria. Le risorse grafiche storiche usano `/static/`. Le pagine supportano anche HEAD. |
| `GET /control`, `GET /control/`, `GET /control/index.html` | Aprono la Control Room di progetto. Il frammento del link a una missione può contenere `project`, `conversation`, `run` e `view=journey`. |
| `GET /cockpit` | Apre Fleet monitor. Il server serve JS, CSS e icona dalla lista di asset `/assets/`. Anche Control Room, Fleet e relativi asset supportano HEAD. |
| `GET /health`, `GET /api/health` | Stato HTTP del coordinator, `ok`, `status`, versione e prima etichetta motore osservata oppure `null`. Accesso pubblico. |
| `GET /api/dashboard` | Proiezione per il monitor con infrastruttura, misure, stato motori e contatori della facciata. Richiede un utente se il monitor pubblico è disabilitato. |
| `GET /api/telemetry` | Formato per i client storici. Include motore attivo, velocità, richieste in volo, misure a monte, aggregati giornalieri (ultimi 30 giorni) e fino a 15 sessioni API del richiedente. Per l’ospite le sessioni personali sono vuote. |
| `POST /api/login`, `POST /api/auth/verify` | Il login con `token`, `key` o `admin_key` restituisce `{ok,user}` e un cookie di sessione per 12 ore. Su `/api/auth/verify`, `Authorization: Bearer` verifica la chiave della Engine Room e restituisce `{ok,user}` senza emettere un cookie. I tentativi con chiavi errate sono limitati per indirizzo. |
| `POST /api/logout` | Chiude la sessione corrente e fa scadere il cookie. La chiave personale continua a essere la credenziale usata per un successivo login. |
| `GET /api/bootstrap` | Stato iniziale autorizzato. Il client vi trova utente, progetti, conversazioni, run, prove, connessioni, disponibilità delle rotte, target e telemetria ammessi. |
| `GET /api/events` | Stream SSE personale o pubblico. Ripresa con `?after=ID` oppure `Last-Event-ID`. Fino a 500 eventi arretrati, segnale `replayTruncated` per rileggere il bootstrap, heartbeat ogni 15 s. Limite di 8 stream per utente e 128 complessivi per gli ospiti. |
| `POST /api/me/deliveries/{runId}/read` | Il proprietario segna come letto l’avviso della revisione verificata, indicando il digest della consegna. Il bootstrap contiene gli avvisi personali ancora da aprire. |
| `GET /api/me/appearance` | Preferenze del titolare, oggetto vuoto alla prima visita. |
| `PATCH /api/me/appearance` | Accetta una o entrambe le proprietà `theme` (`system`, `light`, `dark`) e `motion` (`on`, `off`). Unisce i campi indicati e restituisce l’oggetto aggiornato, anche per un lettore autenticato. |
| `POST /api/projects` | `name`, eventuali `description`, `routes` e `routing`. Crea un progetto del richiedente e restituisce 201. Se configurata e accessibile, assegna una rotta embedding iniziale. Limite di 100 progetti propri. |
| `PATCH /api/projects/{id}` | Titolare o admin. Aggiorna nome, descrizione, rotte per `primary`, `coder`, `reviewer`, `researcher`, `embedding` e strategia di routing. Per le rotte un valore vuoto cancella l’associazione. Impostare `targetId`, `workspace`, `workspaceIsolation`, `verifyRecipeIds` o `deploymentRecipeId` richiede inoltre un operatore. Il workspace è relativo al target. Un run aperto impedisce il cambio di configurazione. |
| `GET /api/projects/developer-candidates` | Per chi può creare progetti, restituisce i developer selezionabili al momento della creazione. Ogni persona espone ID, nome e ruolo. |
| `GET /api/projects/{id}/developers` | Mostra titolare e membri del progetto. Titolare e admin ricevono anche la lista dei candidati. |
| `DELETE /api/projects/{id}` | Titolare o admin. Elimina progetto e record collegati da tutti i client. Restituisce 200 anche al retry autorizzato. In presenza di missioni o effetti aperti risponde 409. Cartelle, checkout Git, credenziali condivise, registri operativi dei nodi e backup restano separati. |
| `PATCH /api/projects/{id}/developers` | Titolare e admin aggiungono o rimuovono gli ID indicati da `add` o `remove`. Con `addAll:true` si aggiungono i developer registrati in quel momento. La risposta contiene la squadra aggiornata. |
| `POST /api/conversations` | `projectId`, opzionali `title` e `routeId`. Crea la conversazione personale nel progetto accessibile. Restituisce 201 con il suo ID. |
| `GET /api/conversations/{id}` | Restituisce la conversazione propria, inclusi messaggi, rotte attribuite e metriche disponibili. |
| `PATCH /api/conversations/{id}` | Rinomina con `title` (1–200 caratteri). `expectedTitle` facoltativo rileva le modifiche da altre finestre. Restituisce la conversazione aggiornata oppure 409 in caso di conflitto. |
| `DELETE /api/conversations/{id}` | Elimina il thread personale. Restituisce `{ok:true}` oppure 409 per missioni aperte o effetti incerti. Restano disponibili rami già creati, missioni, prove e file del progetto. Rimuove anche bozza, checkpoint e copie private del prompt assemblato. |
| `POST /api/conversations/{id}/branch` | Copia i messaggi fino a `messageId` incluso e registra conversazione di origine, ID e numero del messaggio. Accetta `title` e `expectedHistoryRevision` facoltativi. Una riscrittura successiva alla revisione indicata o un turno ancora in streaming nel prefisso impediscono la copia. |
| `POST /api/conversations/{id}/messages` | `text`, eventualmente `mode` (`auto`, `chat`, `mission`), `routeId`, `routing`, fino a 12 `attachmentIds`, `permissions` (`write`, `commands`, `deploy`), `maxIterations` da 1 a 32, `maxParallel` da 1 a 16 entro il limite della squadra, `parentRunId` e `workspaceIsolation`. Restituisce 202 con il run. Le domande di stato riconosciute possono ottenere una risposta del servizio senza inferenza. Le missioni e le CLI native richiedono un operatore fidato. |
| `GET /api/runs/{id}/events` | Registro durevole JSON, ordinato per ID, fino a 200 eventi. Passa `?after=ID` e continua con `nextCursor` fino a `null`. Serve per ricostruire il grafo anche dopo lo scollegamento. |
| `POST /api/runs/{id}/pause` | Richiede la pausa del run, conservando task ed evidenze. |
| `POST /api/runs/{id}/resume` | Riprende un run ammesso dalla macchina a stati. Può richiedere prima la riconciliazione di un effetto incerto. |
| `POST /api/runs/{id}/cancel` | Richiede la cancellazione e conserva il registro di ciò che è già avvenuto. |
| `POST /api/runs/{id}/steer` | `text` e fino a 12 `attachmentIds` personali nello stesso progetto. Registra istruzioni per la squadra e richiede una pausa per riallineare il lavoro. |
| `POST /api/runs/{id}/reconcile` | `operationId`, `outcome` (`applied`, `not_applied`, `rolled_back`) e `note` con prova osservata. Registra come trattare l’effetto incerto. Per le operazioni Git si ripete l’azione sullo stesso candidato e si riconcilia il riferimento effettivo. |
| `POST /api/runs/{id}/promote` | Richiede `verificationDigest`, SHA-256 della verifica. Crea il ramo al commit candidato nel worktree verificato e registra il riferimento. |
| `POST /api/runs/{id}/cleanup` | Pulisce un worktree ammesso dopo avere controllato stato e modifiche residue. |
| `POST /api/runs/{id}/release` | Avvia il rilascio verificato e restituisce 202. Accetta `verificationDigest` facoltativo. Controlla lo stato, il target, la ricetta e la revisione prima di seguire verifica, approvazione, deploy e health check. |
| `POST /api/tasks/{id}/route` | `routeId`. Assegna una rotta autorizzata al task nello stato previsto. Il registro permette di distinguere scelta iniziale e tentativi successivi. |
| `POST /api/tasks/{id}/pause` | Corpo `{}`. Mette in pausa un ricercatore o coder in missione attiva. Le dipendenze determinano quali altri task possono proseguire. |
| `POST /api/tasks/{id}/resume` | Corpo `{}`. Riprende l’agente precedentemente sospeso. |
| `POST /api/tasks/{id}/steer` | `text`. Aggiunge istruzioni al singolo agente controllabile. |
| `POST /api/tasks/{id}/cancel` | Corpo `{}`. Annulla il ramo dell’agente controllabile. |
| `POST /api/approvals/{id}` | `approved: true` oppure `false`. Registra la decisione del proprietario sulla richiesta pendente correlata all’operazione. |
| `GET /api/connections/options` | Preset e connessioni visibili per il wizard. I membri trovano i provider HTTP utilizzabili. I preset di creazione sono per operatori. Il lettore non configura account. |
| `POST /api/connections/detect` | Corpo `{}`, operatore. Sonda indirizzi previsti sul coordinator e provider configurati, restituisce candidati e stato. |
| `POST /api/connections` | Crea, riutilizza o aggiorna una connessione. Campi principali `preset`, `providerId`, `accountId`, `label`, `accountLabel`, `baseUrl`, `secret`, `shared`, `quotaDomain`, `requestId`, `nodeIds`, `resourceGroupIds`, `modelIds`. Il risultato riporta account, catalogo, avvisi e prossimo passo. Preset Codex, Antigravity, OpenAI, Gemini, Ollama, LM Studio, GemRouter e personalizzato. Il membro collega credenziali proprie su provider HTTP già autorizzati. L’operatore proprietario può associare un dominio di quota e cambiare risorse. |
| `POST /api/providers` | Operatore. `label`, `kind`, eventuali `baseUrl`, `nodeIds`, `resourceGroupIds`, `tag`. Crea il provider (201). Tipi di trasporto e configurazione nel riferimento CLI. |
| `POST /api/accounts` | `providerId`, `label`, eventuali `secret` e `shared`. Crea l’account (201). La condivisione e le identità native sono soggette ai controlli dell’operatore. |
| `GET /api/accounts/{id}/delegates` | Operatore titolare. Restituisce `eligible`, `userIds`, `shared`. I candidati dipendono dal team e dal tipo di provider. |
| `PUT /api/accounts/{id}/delegates` | Operatore titolare. Sostituisce la lista con `userIds` (fino a 128) e `shared` booleano. Per CLI native occorrono operatori nominativi e `shared: false`. La revoca aggiorna le viste interessate. |
| `POST /api/accounts/{id}/discover` | Titolare. Rilegge modelli e osservazioni di quota con le credenziali dell’account, fino a 45 s. Restituisce rotte, stato e avvisi, compreso standby se rilevato. |
| `GET /api/accounts/{id}/login` | Restituisce lo stato del login nativo del profilo personale. |
| `POST /api/accounts/{id}/login` | Operatore titolare. Avvia il login ufficiale del profilo e restituisce 202. Segui URL e operazione, quindi osserva lo stato o gli eventi `account.login`. |
| `POST /api/accounts/{id}/login/respond` | Per un login che attende input, invia `operationId` e `code` al processo dell’operazione corrente (202). È il percorso utilizzato per completare il consenso Google richiesto da Antigravity. |
| `DELETE /api/accounts/{id}/login` | Annulla il tentativo di login in corso del profilo e restituisce lo stato. |
| `POST /api/models` | Operatore titolare. `providerId`, `accountId`, `model`, eventuali `label`, `contextWindow`, `capabilities`. Crea una rotta manuale (201). Un duplicato per lo stesso account restituisce 409. |
| `PATCH /api/models/{id}/account-routing` | Il titolare modifica priorità (0–100), riserva percentuale (0–99) e stima manuale con scadenza della singola rotta modello/account. Richiede expectedRevision, priority, reservePercent ed estimate (oggetto o null). La quota del provider conserva origine e data; un conflitto fra editor restituisce 409. |
| `PATCH /api/models/{id}` | Operatore titolare. Modifica etichetta, finestra di contesto, capacità (`chat`, `tools`, `vision`, `embedding`), gruppi di risorse e stato `enabled`. Una dichiarazione esplicita delle capacità viene conservata. |
| `DELETE /api/models/{id}` | Archivia la rotta e la disabilita. Le evidenze storiche mantengono l’ID. `PATCH` con `enabled: true` la riattiva. |
| `POST /api/artifacts` | `projectId`, `name`, `content` testuale. Salva il documento personale nel progetto con digest, restituisce i metadati (201) e può accodare l’indicizzazione locale. |
| `GET /api/artifacts/{id}` | Restituisce metadati e contenuto dell’allegato autorizzato. |
| `GET /api/artifacts/{id}/download` | Scarica lo stesso contenuto come testo UTF-8 con nome file normalizzato. |
| `DELETE /api/artifacts/{id}` | Elimina l’allegato proprio. La presenza di run personali aperti impedisce la rimozione. |
| `POST /api/memories` | `projectId`, `title`, `content`, `kind` (`method`, `decision`, `brief`, `document`), eventuali `scope` (`private`, `project`) e fino a 32 `sourceIds` personali nel progetto. Crea una candidata a revisione 1. |
| `PATCH /api/memories/{id}` | Aggiorna testo, titolo, scope o stato della propria memoria, crea la revisione e aggiorna l’indice. Per pubblicare nel progetto occorre l’autorità del responsabile. Una memoria approvata e visibile può entrare nel contesto. |
| `DELETE /api/memories/{id}` | Dimentica la memoria propria, elimina le sue revisioni e l’indice relativo. Una citazione salvata nei rapporti resta un riferimento storico sottoposto ai permessi correnti. |
| `POST /api/memories/search` | `projectId`, `query`. Contratto storico per cercare memorie visibili, una riga per memoria con punteggio, metodo e citazione. Per i lettori usare la ricerca di progetto qui sotto. |
| `POST /api/projects/{id}/knowledge/search` | `query`, eventuali `limit` (1–24, default 8) e `maxChars` (128–12000, default 6400). Restituisce passaggi, citazioni e rapporto di ricerca. Per i lettori la modalità è lessicale. Gli altri clienti possono usare il lettore ibrido quando dispone di vettori compatibili. |
| `GET /api/projects/{id}/knowledge/sources/{sourceId}` | Riapre la versione consultabile della fonte. Con `?revision=N&hash=SHA256` verifica la citazione. Accesso revocato o fonte assente dà 404, versione superata 409. |
| `POST /api/projects/{id}/reindex` | Aggiorna i vettori autorizzati usando la rotta embedding del progetto. Restituisce contatori di indicizzazione e riuso. `?force=1` ricostruisce anche i vettori correnti. Un progetto privo di rotta restituisce 409. |
| `GET /api/usage` | Per l’utente corrente, aggrega richieste alla facciata (`gateway`), turni di conversazione (`conversationTurns`), chiamate nelle missioni (`missionCalls`) e storico importato (`legacy`). Ogni giro di un task può produrre una chiamata. Gli aggregati hanno perimetri diversi. Un valore nullo indica assenza di misura. |
| `POST /api/targets/:id/inspect-ssh` | Verifica in sola lettura il runner SSH del target registrato. Operatore o amministratore, corpo {}. Risposta con data, durata e causa classificata dell’eventuale errore. |
| `POST /api/telemetry/refresh` | Utente abilitato alle modifiche. Esegue il refresh dei sensori configurati e restituisce `{telemetry}`. |
| `POST /api/switch` | Operatore. Indica `providerId` oppure `target` e `model`, per esempio `{"target":"strix","model":"qwen"}`. `accelerator` è un alias di `cuda`. `action:"stop"` o `model:"stop"` richiede una ricetta di arresto configurata. L’operazione acquisisce le risorse della rotta e restituisce `ok`, `providerId`, `model`, `stopped`. |
| `GET /api/users` | Admin. Elenca gli utenti locali con ID e ruolo. |
| `POST /api/users` | Admin. Invia `name` e `role`. Crea l’utente, genera la sua chiave e la restituisce nella risposta 201. |
| `GET /v1/models` | Elenca le rotte abilitate per il titolare e gli ID modello storici univoci. La voce storica riporta anche `route_id`. Ogni elemento include `id` della rotta, `name`, `underlying_model`, `owned_by`, `aliases`, eventuale `context_length` ed `endpoints`. Per generare scegliere una rotta con capacità chat e, se richiesti, strumenti. |
| `POST /v1/chat/completions` | `model`, `messages`, eventuali `tools` di tipo function, `stream`, `max_completion_tokens` (alias `max_tokens`) e opzioni yed1z `routing`. Restituisce un oggetto completion o chunk SSE. I messaggi accettano i ruoli system, user, assistant e tool, inclusi risultati correlati con `tool_call_id`. |
| `POST /v1/responses` | `model`, `input` stringa o lista di messaggi testuali, eventuali `instructions`, `max_output_tokens`, function tool e namespace. Supporta `function_call`, `function_call_output`, risposta singola e streaming SSE. Per proseguire si ritrasmettono gli elementi necessari in `input`. Usare `store:false` e omettere `previous_response_id`. |
