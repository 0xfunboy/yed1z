# API di yed1z Control Room 1.0 RC6

## Aggiunte RC6

Le API precedenti restano disponibili. Il bootstrap annuncia `conversationPaging`,
`teamProfiles`, `taskMailbox` e `runGrants` in `workbenchFeatures`.

| Metodo e percorso | Contratto |
|---|---|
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

Le liste `/api/runs` e `/api/evidence`, il dossier e lo stream includono anche
le missioni esplicitamente condivise. Le conversazioni originali, gli allegati
privati e i prompt completi rimangono del titolare. Il collaboratore può leggere
risultati, prove e artefatti della missione concessa; il contesto mostra provenienza
con fonti private oscurate. La revoca è controllata anche sui frame già aperti.
Uno steering con allegati privati su una missione altrui richiede prima la
pubblicazione del documento nella conoscenza condivisa.

Per i controlli di una missione condivisa inviare `expectedUpdatedAt` della
versione letta. `RUN_CHANGED` significa che occorre ricaricare prima di intervenire.
Le vecchie chiamate del titolare restano compatibili. L'esecutore continua a usare
l'identità e i limiti del titolare; l'evento registra il collega che ha impartito
il comando. Riconciliazione degli effetti incerti, promozione Git e pulizia del
worktree restano riservate al titolare. Nessuna membership concede il deploy.

L'indice delle chat non è più limitato a 250 conversazioni: il limite di creazione
è 100.000 per persona, con pagine e ricerca autorizzata. Il bootstrap legacy rimane
compatibile; i client nuovi devono usare l'indice compatto e le pagine, non caricare
tutte le trascrizioni. Una bozza non cambia identità durante una ricerca.

Web e VS Code usano la stessa API del coordinator. I tipi pubblici sono in
[`src/contracts.ts`](../src/contracts.ts); il comportamento HTTP è in
[`src/server.ts`](../src/server.ts). Le API di prodotto `/api/` e la facade
di inferenza `/v1/` hanno finalità distinte.
I contratti di collegamento, routing e carico dei motori sono definiti anche in
[`connection-types.ts`](../src/connection-types.ts),
[`routing-types.ts`](../src/routing-types.ts) e
[`load-types.ts`](../src/load-types.ts), riesportati dai contratti condivisi.

Sul sito condiviso `/` apre l’HUD hardware storico, `/control` apre il progetto e `/cockpit` apre Fleet. Il client può raggiungere l’HUD anche da `/cockpit/classic`. [Indice completo dei metodi HTTP](RIFERIMENTO-FUNZIONI.md)

## Convenzioni, autenticazione e ruoli

I body sono oggetti JSON con `Content-Type: application/json`, entro 7 MiB;
ogni endpoint applica ulteriori limiti. Gli ID sono opachi. Gli errori prima
dell'apertura di uno stream sono `{error,code}` con stato HTTP coerente. `202`
significa attività accettata, non completamento o successo.

La RC5 ricontrolla l'identità dopo la lettura del body e le attese che precedono
un invio. Gli stream autenticati verificano la stessa chiave o sessione prima
di ogni frame/heartbeat e chiudono il canale quando viene revocata. Inferenza e
verifica del modello ricontrollano l'autorizzazione anche dopo una completion
bufferizzata. La revoca impedisce nuovi effetti controllati; non annulla
retroattivamente un comando già inviato a un runtime remoto.

| Accesso | Contratto |
| --- | --- |
| Browser | `POST /api/login {token}` → `{user}` e cookie `yed1z_session`, HttpOnly, SameSite=Strict, durata 12 ore. `Secure` dipende dalla configurazione HTTPS. |
| Client nativo | Header `Authorization: Bearer <chiave-personale-yed1z>`. Non è la chiave del provider del modello. |
| Logout | `POST /api/logout` → `{ok:true}`, revoca la sessione cookie corrente; non revoca una chiave Bearer. |
| Stato pubblico | `GET /api/health` oppure `GET /health` → `{ok,status,version,active_model}`. L’etichetta del motore è null se assente. |
| Monitor pubblico | Con `publicDashboard:true`, `GET /api/bootstrap`, `/api/events`, `/api/dashboard` e `/api/telemetry` sono accessibili senza credenziali con dati pubblici limitati, descritti sotto. |

Le mutazioni con cookie richiedono `Origin` uguale a `publicOrigin` o, se assente, all’origine HTTP del servizio. È ammessa anche un’origine loopback con host e porta corrispondenti quando la connessione stessa arriva da loopback. Anche il login controlla l'origine
quando inviata dal client. Le credenziali nelle query URL sono rifiutate.
Le API `/v1/` richiedono una chiave personale nell’header `Authorization: Bearer` oppure `X-API-Key`. I preflight CORS sono disponibili per i client browser. Il cookie del sito è riservato alla Control Room.

`publicDashboard` è `true` nella configurazione predefinita. Impostarlo a `false`
richiede autenticazione anche per il monitor; `/api/health` resta pubblico.
Su bootstrap ed eventi, una chiave o sessione presente ma invalida produce
`401 UNAUTHORIZED`: il server non la degrada a ospite. L'ospite non può accedere
alle altre risorse private o avviare inferenza.

| Ruolo | Capacità |
| --- | --- |
| `viewer` | Letture autorizzate, bootstrap, eventi, ricerca lessicale di progetto e modifica delle proprie preferenze di aspetto. |
| `member` | Propri progetti e conversazioni, chat HTTP, conoscenza autorizzata e account HTTP privati sui provider disponibili. |
| `operator` | Capacità member più configurazione autorizzata, missioni, CLI native, controlli per task e rilasci. È un operatore fidato. |
| `admin` | Capacità operator e amministrazione utenti/progetti. I controlli di proprietario degli oggetti privati rimangono validi. |

La membership di un progetto non rende leggibili le conversazioni degli altri.
Missioni e runtime Codex/Antigravity richiedono operator/admin: l'esecuzione
di script di progetto non costituisce isolamento OS fra utenti. Il confine
è descritto in [`EXECUTION.md`](EXECUTION.md).

## Bootstrap ed eventi

`GET /api/bootstrap` → `Bootstrap`: progetti autorizzati, proprie conversazioni
e missioni, account propri/condivisi, modelli accessibili, memorie visibili,
propri allegati/evidenze, nodi, collegamenti, telemetria, capacità occupate e
sommari dei target. Run ed evidenze sono limitati rispettivamente a 200 e
1.000 elementi nel bootstrap. I sommari target non espongono workspace root,
host SSH, argv o configurazioni del runner; `commands` elenca le ricette
`verification:true`.

Il bootstrap autenticato include inoltre `routeAvailability` e `providerLoads`
per gli account accessibili. I provider pubblicati non contengono `command`,
`args` o `env`; un account espone `hasSecret`, mai la credenziale.

### Contratto del monitor ospite

Senza credenziali e con monitor pubblico abilitato, il bootstrap contiene
`user.id:'guest'`, `role:'viewer'`. Progetti, conversazioni, account, run,
approvazioni, memorie, allegati, evidenze e target sono liste vuote. Sono visibili:

- nodi con ID, etichetta, tipo e capacità, senza host o configurazione delle sonde;
- collegamenti con estremi, etichetta e stato, senza indirizzo;
- gruppi di risorse e occupazione aggregata del coordinator;
- telemetria senza `error` o `details`;
- provider definiti nel file di configurazione, non nativi, associati a nodi o
  con tag `local`/`cluster`, senza URL e con proprietario rappresentato da `public`;
- modelli abilitati di questi provider, soltanto se associati ad account
  condivisi; il loro `accountId` è rappresentato da `public`.

Il bootstrap ospite ha `routeAvailability:[]` e non espone `providerLoads`.
`GET /api/dashboard` restituisce infrastruttura, motori, catalogo locale condiviso e statistiche del coordinator. `GET /api/telemetry` alimenta il monitor hardware pubblico e aggiunge lo stato dei motori, l’ora del server e il registro delle proprie sessioni dopo l’accesso.

| Campo | Interpretazione |
|---|---|
| `telemetry[].metricObservedAt` | Ora UTC dell’ultima lettura valida per ogni sensore. Anche una misura pari a zero ha un timestamp. Se manca il sensore, manca il valore. |
| `telemetry[].fanRpm`, `telemetry[].fanEstimate` | Il primo campo contiene gli RPM osservati. Sui due EVO-X3, in assenza del tachimetro, il secondo conserva la stima della curva storica, con `rpm`, `source`, `observedAt`, `cpuTempC` e `apuPowerW`. |
| `telemetry[].status`, `lastAttemptAt` | Stato del nodo e ora dell’ultimo tentativo. Una lettura parziale, un guasto o un riavvio mantengono le misure precedenti legate alla stessa sorgente. |
| `links[].rttMs`, `rttObservedAt`, `rttStatus` | Ping osservato dal coordinator verso il peer configurato. `speedMbps` è la velocità dell’interfaccia riportata dal kernel, quando disponibile. Su `/api/telemetry` una sessione autenticata vede anche il peer configurato e, quando verificabile, la sottorete IPv4 locale. |
| `speculative` | Conteggi accettati e proposti dall’avvio del motore identificato, percentuale, stato e ora di lettura. L’alias storico `speeds.dspark_acc` espone la stessa percentuale. |
| `stats.activity` | Chiamate API e chiamate modello dell’harness completate, richieste API in corso e run attive. Ogni round con il modello può produrre una misura. |
| `stats.totals`, `stats.daily_tokens` | Consumi osservati su entrambe le sorgenti. Il totale token è `null` finché manca una misura. I saluti serviti localmente e le copie delle conversazioni non generano nuove chiamate. |
| `stats.samples`, `stats.lastMeasured` | Fino a 120 completamenti con velocità decode o prefill disponibile, in ordine cronologico. L’ultima misura di ogni canale conserva valore, sorgente e ora, anche quando un completamento più recente omette quella metrica. |
| `stats.legacy` | Solo su `/api/telemetry`, per il proprietario dell’archivio. Riporta i totali dell’ultima importazione con la data e la provenienza, separatamente dai conteggi correnti. |
| `stats.recent_sessions` | Solo su `/api/telemetry`. Fino a 15 completamenti API e harness dell’utente autenticato. Per un ospite è una lista vuota. |

Le statistiche coprono il traffico che passa dal coordinator. Una chiamata diretta alla porta nativa del modello può influire sui sensori fisici, ma la sua generazione non compare nel registro del gateway. I probe dei modelli, le letture hardware e le richieste HTTP alla dashboard non incrementano i contatori di inferenza.


### Stream SSE

`GET /api/events?after=N` apre SSE; accetta anche `Last-Event-ID`, con precedenza
di `after`. Il cursore è un intero non negativo. Il limite è **otto stream per
utente autenticato** e **128 stream complessivi per tutti gli ospiti**, non 128
per IP. Il superamento restituisce `429 STREAMS` prima di aprire lo stream.

```text
id: 42
data: {"id":42,"runId":"run_...","type":"run.updated","createdAt":"...","data":{"status":"executing"}}

```

Il payload è `RunEvent` senza `ownerId`, filtrato sul proprietario autenticato.
Gli eventi durevoli hanno ID positivo. Testo in streaming, telemetria, routing e login
possono essere effimeri con `id:0`, senza campo SSE `id`: non azzerare il cursore
durevole. Il replay è limitato a 500 eventi; raggiunto il limite, un evento
`state.changed` con `data.replayTruncated:true` richiede di rileggere lo stato.
Sono presenti heartbeat ogni 15 secondi.

Gli heartbeat a 15 secondi sono commenti SSE di mantenimento della connessione.
Separatamente, `routing.updated` viene emesso ogni **due secondi**, con `id:0`,
usando lo stato corrente di scheduler e sonde. Non crea un nuovo campione di
telemetria, non è persistito nella timeline e non va interpretato come progresso
di un agente. Per l'utente autenticato, `data` contiene
`{resourceUsage,routeAvailability,providerLoads}` filtrato per accesso. Per
l'ospite contiene soltanto `{resourceUsage}`.

`telemetry` segue il refresh configurato delle sonde (`telemetryIntervalMs`,
default 10 secondi). Agli autenticati invia telemetria, occupazione,
disponibilità e carico dei provider accessibili; all'ospite soltanto telemetria
pubblica e occupazione aggregata. L'ospite non riceve gli eventi privati degli
utenti, compresi delta, istruzioni e codici di login.

La UI usa `message.delta`, `task.delta`, `task.updated`, `run.updated`,
`approval.created`, `evidence.created`, `account.login`, `telemetry`,
`state.changed`. Ricaricare bootstrap/conversazione ai cambiamenti rilevanti,
raggruppando gli aggiornamenti: i delta non sostituiscono lo stato persistito.

Gli eventi seguenti rendono osservabili le fasi del lavoro.

| Evento | Dati e significato |
| --- | --- |
| `request.classified` | `{mode,requestedMode,intent}`; scelta del percorso chat/missione. |
| `service.reply` | `{intent}`; risposta deterministica, senza chiamare un modello. |
| `context.started` | Avvio della ricerca del contesto per il task. |
| `context.warning` | `{error}`; per esempio, ricerca vettoriale non disponibile e ripiego lessicale. |
| `context.ready` | `{includedSources,estimatedTokens,contextMs}`; contesto compilato, token stimati. |
| `route.queued` | `{queuedAt,waitedMs,position,candidateIds,busyResourceIds}`; attesa effettiva sulle risorse condivise dalle alternative. La posizione non è una stima del tempo residuo. |
| `route.selected` | Decisione registrata nel task: `{requestedRouteId,chosenRouteId,switched,waitMs,reason}` quando viene effettuata la selezione iniziale; le prenotazioni successive mantengono la route scelta. |
| `inference.started` | `{routeId}` e, nel percorso HTTP, `queueMs`/`loadMs`. |
| `inference.completed` | Sui percorsi HTTP e nativo, `{routeId,accountId,durationMs}` e contatori `inputTokens`, `outputTokens` quando misurati. I record storici possono contenere meno campi. |
| `routing.updated` | Snapshot effimero di disponibilità; contratto distinto dalla telemetria hardware. |

`message.delta` contiene `{messageId,delta,offset}`; usare l'offset per non
duplicare frammenti già compresi in uno snapshot. `task.delta` contiene `delta`
e può includere l'offset del runtime. Le metriche della risposta possono
includere `queueMs`, `contextMs`, `loadMs`, token, TTFT e prefill secondo quanto
effettivamente osservato. Un campo assente resta sconosciuto; i token stimati del
contesto non sono misure di memoria GPU.

## Progetti e workspace

| Endpoint | Contratto |
| --- | --- |
| `POST /api/projects` | `{name,description?,memberIds?,routes?,routing?,targetId?,workspace?,workspaceIsolation?,verifyRecipeIds?,deploymentRecipeId?}` → `201 Project`. `workspaceIsolation` accetta `shared` e `git-worktree`. |
| `PATCH /api/projects/:id` | Stessi campi modificabili → `200 Project`; proprietario del progetto o admin. |
| `GET /api/projects/developer-candidates` | Utente autenticato abilitato a creare progetti. Restituisce `{candidates:[{id,name,role}]}` per la creazione con `memberIds`. |
| `GET /api/projects/:id/developers` | `{projectId,owner,members,candidates,canManage}`. Ogni persona contiene solo `id`, `name` e `role`. I candidati sono visibili al titolare e agli amministratori. |
| `PATCH /api/projects/:id/developers` | Titolare o amministratore. Una sola azione tra `{"add":["usr_…"]}`, `{"remove":["usr_…"]}` e `{"addAll":true}`. Aggiornamento atomico del solo progetto, anche durante il lavoro degli altri membri. Una revoca con lavoro attivo o effetti incerti del developer restituisce 409. |
| `POST /api/projects/:id/reindex` | `{}` → `{indexed,skipped}`; utente non viewer autorizzato, route embedding configurata. |

`routes` accetta `primary`, `researcher`, `coder`, `reviewer`, `embedding`, ciascuno
con ID route accessibile; `""` rimuove l'assegnazione. Modificare `memberIds`,
target, workspace e ricette richiede inoltre operator/admin. Un member può
creare un progetto per chat senza campi esecutivi. Massimo 100 progetti posseduti
per utente.

`targetId` sceglie un target operatore preconfigurato. `workspace` è relativo
alla sua radice. Alla creazione un valore vuoto genera una cartella personale
dedicata al progetto; `.` indica esplicitamente la radice e ne richiede i permessi.
I percorsi condivisi sono soggetti alle verifiche di proprietà e sovrapposizione. Percorsi assoluti,
traversal e accessi tramite symlink controllati dal runner sono rifiutati.

Alla creazione con target, e al PATCH di target/workspace, il server esegue
**`prepare`**: verifica la radice operatore già esistente e crea la sottodirectory
eventualmente mancante. La richiesta esplicita dell'operatore autorizza questa
preparazione, senza una seconda approvazione in chat. La radice non è creata
automaticamente. L'operazione usa l'executor locale/SSH, ha limite 30 secondi e
deve riuscire prima del salvataggio del progetto.

Le verifiche devono essere ricette del target con `verification:true`; il deploy
deve riferirsi a una sua ricetta dichiarata. **Qualsiasi PATCH del progetto è
bloccato mentre contiene run non terminali**, inclusi paused, interrupted e
awaiting_release. Gli stati terminali sono `succeeded`, `failed`, `cancelled`.

## Disponibilità e preferenze di routing

Il progetto può conservare `routing`. Il body di un messaggio può fornire una
preferenza per quella richiesta; in sua assenza si usano le preferenze del
progetto, filtrando le route non accessibili al chiamante.

```json
{
  "strategy": "auto",
  "fallbackRouteIds": ["mdl_account_alternativo"],
  "maxWaitMs": 8000
}
```

`strategy` accetta `auto` o `pinned`. Il default è `auto` con una lista vuota:
non autorizza l'uso di tutti i modelli disponibili. `auto` può selezionare
soltanto la route richiesta e le alternative esplicitamente indicate, fino a
32 ID; `pinned` attende esclusivamente la route richiesta. Le alternative
esplicite non accessibili producono errore. Ruolo del task, capacità, contesto,
permessi dei runtime nativi, stato account, quote e risorse restano controllati dal router. In Auto, a parità di disponibilità, provider, modello e unità di misura, le osservazioni di quota degli ultimi cinque minuti possono privilegiare l’account con più margine. I candidati con quota sconosciuta restano nella propria posizione. [Regole di selezione e dominio di quota](ROUTING.md)

`maxWaitMs` è un intero da 0 a 120.000. Se non configurato, l'attesa massima di
prenotazione è 8 secondi per chat e 30 secondi per gli altri ruoli; zero richiede
disponibilità immediata. Il tempo trascorso è osservato, non una previsione.
Scaduta l'attesa, il risultato è `QUEUE_TIMEOUT`; una scelta diversa è possibile
prima dell'inferenza, senza spostare silenziosamente una risposta già iniziata.

Per `maxWaitMs`, `minimumQualityTier`, `inputTokensEstimate`,
`outputTokensEstimate` e `optimization`, un campo omesso eredita il valore del
progetto; un `null` esplicito lo rimuove per quella richiesta. Il valore `0`
resta distinto da `null`. Il formato persistito usa campi opzionali, senza null.

Ogni elemento di `Bootstrap.routeAvailability` comprende:

| Campo | Significato |
| --- | --- |
| `routeId`, `status` | `available`, `busy`, `cooldown`, `disabled`, `unavailable` o `unknown`. |
| `activeCount`, `queueCount` | Prenotazioni e richieste in coda osservate dal coordinator. |
| `externalActiveRequests`, `externalQueuedRequests` | Contatori opzionali del motore; possono includere richieste avviate dal coordinator e non vanno sommati ai precedenti. |
| `resourceGroupIds`, `busyResourceIds`, `busyResourceLabels` | Risorse della route e risorse occupate osservate. |
| `oldestWaitMs`, `cooldownUntil` | Attesa già trascorsa e termine del cooldown, quando noti. |
| `reason`, `observedAt`, `source` | Motivo, istante e fonte: `coordinator`, `provider` o `configuration`. |

`available` secondo il coordinator non costituisce un test di salute del
provider. Le percentuali GPU non provano da sole che un motore sia libero o
occupato. Le sonde di carico, quando definite nel file operatore, possono
contribuire con occupazione effettiva del motore; una sonda configurata con dato
ignoto o scaduto non viene trattata come disponibilità verificata.

`providerLoads` contiene osservazioni `source:'engine'`, `providerId`,
`kind:'llama-slots'|'json'`, `status:'available'|'busy'|'unknown'|'stale'`, motivo,
istanti e contatori opzionali `activeRequests`, `queuedRequests`, `capacity`.
Non contiene URL delle sonde, prompt o parametri grezzi degli slot. Gli endpoint
delle sonde sono configurazione operatore, non campi accettati dal messaggio.

## Conversazioni e avvio del lavoro

| Endpoint | Contratto |
| --- | --- |
| `POST /api/conversations` | `{projectId,title?,routeId?}` → `201 Conversation`, privata del richiedente; massimo 250 per utente. |
| `GET /api/conversations/:id` | `Conversation`, solo proprietario. |
| `PATCH /api/conversations/:id` | Rinomina con `title` (1–200 caratteri). `expectedTitle` facoltativo rileva le modifiche da altre finestre. Restituisce la conversazione aggiornata oppure 409 in caso di conflitto. |
| `DELETE /api/conversations/:id` | Elimina il thread personale. Restituisce `{ok:true}` oppure 409 per missioni aperte o effetti incerti. Restano disponibili rami già creati, missioni, prove e file del progetto. Rimuove anche bozza, checkpoint e copie private del prompt assemblato. |
| `POST /api/conversations/:id/messages` | Body seguente → `202 Run`, solo proprietario autorizzato. |

```json
{
  "text": "Implementa e verifica la modifica richiesta",
  "routeId": "mdl_...",
  "mode": "auto",
  "routing": {"strategy": "auto", "fallbackRouteIds": []},
  "attachmentIds": ["art_..."],
  "permissions": {"write": true, "commands": true, "deploy": false},
  "workspaceIsolation": "git-worktree",
  "maxIterations": 12,
  "maxParallel": 3
}
```

`mode` accetta `auto` (predefinito), `chat` o `mission`. Il limite di `text` vale sia per il composer web sia per questo endpoint. Si applica alla rotta indicata da `routeId`, oppure alla rotta ereditata dalla conversazione e infine alla primaria del progetto.

- Senza rotta, con finestra sconosciuta o sotto 128.000 token, il limite resta 100.000 unità UTF-16 per messaggio.
- Da 128.000 token il limite per messaggio è tre volte la finestra dichiarata, fino a 1.000.000 di unità UTF-16. Per GLM da 131.072 token il composer ammette quindi 393.216 unità. Il server verifica separatamente il budget di contesto stimato, inclusi istruzioni, cronologia e spazio riservato alla risposta.
- Le istruzioni di guida della missione e del singolo agente (`steer`) accettano fino a 12.000 unità UTF-16.

Il corpo JSON completo è soggetto al limite HTTP di 7 MiB. Il pannello VS Code applica anche il limite di trasporto del proprio host di 3.000.000 byte per ogni richiesta HTTP. Gli allegati sono al massimo 12, dello stesso proprietario e progetto.

La risposta iniziale espone la soglia `workbenchFeatures.automaticCompactionPercent`.
Il campo facoltativo `contextWindow` della rotta indica la finestra del modello.
Se manca, il coordinatore usa 16.384 token. Quando il valore deriva dal catalogo
locale dell’account Codex o dal valore predefinito di Claude, `contextWindowSource`
ne indica l’origine. Le scelte esplicite hanno la precedenza.

Il rapporto `task.context` distingue `estimatedTokens` e `budgetTokens` del prefisso
da `requestTokens` e `requestBudgetTokens` dell’ultimo invio. Questi ultimi comprendono
il protocollo e gli strumenti stimabili dal coordinatore. I passaggi interni delle CLI
restano fuori dalla stima. I vecchi rapporti possono contenere soltanto il prefisso.
All’85% del budget effettivo del prefisso, YED1Z prova a scendere al 70% mediante
estratti temporanei delle risposte più vecchie. `automaticCompaction` registra
`replyCount` ed `estimatedTokensSaved` quando applicabile. Quando il minimo obbligatorio
non entra più, solo gli scambi completi di letture riuscite con ricevuta possono uscire
dal prompt attivo. L’evento `context.tools_compacted` registra riferimenti e digest.
Gli originali restano consultabili. Scritture, errori, dinieghi ed esiti incerti
restano nel turno. Se gli elementi obbligatori non entrano, la richiesta si ferma.

`maxIterations` ammette da 1 a 32 cicli di revisione, con 12 come valore predefinito.
`maxParallel` ammette da 1 a 16 agenti attivi entro il limite della squadra.
Se omesso, usa il minore fra 3 e il limite della squadra. Le autorizzazioni omesse sono
false. `write`/`commands` possono preautorizzare i tool previsti; `deploy` è il
grant esplicito per la ricetta di rilascio della missione, mantenendo i gate
di verifica del controller.

`workspaceIsolation` omesso eredita il progetto. Il valore `shared` usa il
workspace configurato. Il valore `git-worktree` crea un checkout separato alla
radice Git locale. `parentRunId` facoltativo collega la richiesta a un run di
origine del proprietario nello stesso progetto.

Auto usa il classificatore deterministico condiviso in
[`intent.ts`](../src/intent.ts): le normali domande vanno in chat; le direttive
esplicite di modifica/esecuzione possono aprire una missione. `mission` forza
quel percorso; `chat` mantiene il percorso conversazione. La scelta del
percorso non concede alcun permesso di scrittura o rilascio.

Saluti brevi, ringraziamenti, presenza, aiuto e forme riconosciute di richiesta
stato/modelli, senza allegati, usano una risposta deterministica del servizio.
Anche con `mode:'chat'` possono usare questo percorso; `mode:'mission'` lo
esclude. Non è un classificatore semantico generale: una domanda diversa viene
inoltrata alla chat del modello.

Una risposta del servizio non richiede un modello disponibile, non prenota
inferenza o workspace e può essere aggiunta alla stessa conversazione mentre
una missione resta aperta, senza metterla in pausa. L'endpoint restituisce
comunque `202 Run`, già `succeeded`, e persiste la risposta con
`ChatMessage.source:'service'`, senza route o metriche inventate. Le risposte
chat del modello hanno `source:'model'`; il campo rimane opzionale per messaggi
storici e altri risultati. Il run conserva `requestedMode`, il `mode` risolto e
`intent:'conversation'|'work'|'service'`.

`routeId` è facoltativo nel body: per l'inferenza viene cercato anche nella
conversazione e nel progetto. Se non esiste una route, una domanda che richiede
inferenza riceve `409 MODEL_REQUIRED`; il percorso servizio resta utilizzabile.

La chat HTTP non esegue tool. Le missioni richiedono operator/admin, target e
almeno una ricetta di verifica eseguibile. Anche le CLI native fuori dalle
missioni richiedono operator/admin e mantengono i limiti dell'adapter:
Codex usa la modalità di sola lettura prevista dal suo adapter sul target locale.
Antigravity con workspace nativo non garantisce questo contratto e viene rifiutato
nei ruoli di sola lettura. Con `isolatedAntigravityText:true`, solo chat e planner
possono usare il percorso testuale isolato Linux, dopo il controllo effettivo dei
prerequisiti. Se il sandbox non è disponibile si riceve
`ANTIGRAVITY_SANDBOX_UNAVAILABLE`, senza ripiegare sul workspace reale.
Ricerca e revisione devono usare una rotta compatibile con i propri strumenti.
Una richiesta accettata può fallire nel controllo delle capacità; la causa appare nel run.

Una conversazione può avere una chat e una missione aperte contemporaneamente. Un secondo run non terminale della stessa modalità restituisce `ACTIVE_RUN`. Una risposta di servizio riconosciuta rimane disponibile. Il coordinator limita le attività attive a quattro per utente e 32 totali, escludendo da questi slot le risposte immediate del servizio.

| Percorso | Budget e timeout |
| --- | --- |
| Chat | Fino a 128 giri del modello compresa la risposta finale. La ricerca web, il recupero della cronologia e i tentativi su account autorizzati possono disporre di chiamate aggiuntive entro il tetto della squadra. La singola chiamata richiede al massimo 4.096 token di output. Il turno ordinario dispone di 120 secondi. Per il modello predefinito e i contesti lunghi sono previsti fino a 600 secondi per la chiamata HTTP più l’attesa di routing. Per l’ispezione e le operazioni con strumenti vale la durata della squadra, a partire dall’avvio del turno. |
| Missione | Fino a 64 task logici e 512 chiamate per richiesta con i valori predefiniti. Ogni ciclo di revisione e ogni delega consumano lo stesso budget. |
| Risposta del servizio | Zero chiamate modello consumate; risposta calcolata dal coordinator e salvata subito. |

Senza personalizzazioni, la squadra consente fino a 1.048.576 token di output
cumulativi e 8 ore per richiesta. Anche nelle conversazioni esistenti, i nuovi
valori valgono dalla richiesta successiva. I profili salvati e i budget delle
esecuzioni già avviate restano invariati.

Questi sono limiti di esecuzione del prodotto, non il saldo commerciale del
provider. I limiti del modello e il budget residuo possono ridurre ulteriormente
l'output.

## Controlli del run

I controlli operano sui run del proprietario. Un member può controllare la
propria chat HTTP; le missioni sono riservate agli operatori fidati.

| Endpoint POST | Body | Effetto |
| --- | --- | --- |
| `/api/runs/:id/pause` | `{}` | Richiede l'interruzione e porta il run in pausa quando termina l'attività corrente. |
| `/api/runs/:id/resume` | `{}` | Da `paused`/`interrupted` con budget residuo. Riparte dal checkpoint conservando piano, task conclusi ed evidenze. Richiede la riconciliazione delle operazioni incerte. |
| `/api/runs/:id/cancel` | `{}` | Annulla un run non terminale, interrompendone l'attività se presente. |
| `/api/runs/:id/steer` | `{text,attachmentIds?}` | Persiste l'istruzione nella conversazione e nell'obiettivo, e richiede la pausa. Serve poi una ripresa esplicita. |
| `/api/runs/:id/reconcile` | `{operationId,outcome,note,executorStopped:true}` | Operator/admin proprietario. Registra l'esito osservato e la conferma che il vecchio esecutore non possa continuare. `outcome` accetta `applied`, `not_applied` o `rolled_back`. |
| `/api/runs/:id/promote` | `{verificationDigest}` | Su un worktree verificato pubblica un nuovo branch Git riferito al candidato. Rifiuta conflitto e drift della base → `200 Run`. |
| `/api/runs/:id/cleanup` | `{}` | Su un run concluso con worktree promosso, rimuove un checkout pulito mantenendo il commit e il branch → `200 Run`. |
| `/api/runs/:id/release` | `{verificationDigest?}` | Operator/admin, run `awaiting_release`, verifiche superate, nessun task attivo. In modalità worktree richiede la promozione → `202 Run`. |

Gli altri controlli restituiscono `200 Run`. La risposta a pause/cancel può
precedere lo stato finale: osservare gli eventi. Lo steer accetta massimo
12.000 caratteri e 12 allegati propri dello stesso progetto; funziona anche
durante l'attesa di rilascio senza creare una missione in conflitto.

La ripresa non reinvia lo stesso RPC né ripete automaticamente un deploy.
Esiti `REMOTE_UNCERTAIN`/`NATIVE_UNCERTAIN` mantengono il run `interrupted` e
richiedono di verificare lo stato effettivo. Un run fallito non è riprendibile
con questo endpoint: avviare un nuovo obiettivo considerando le evidenze.

`INFERENCE_INTERRUPTED` interrompe il run quando si verifica un errore dopo
output parziale o dopo un tool che ha modificato il workspace. Output ed
evidenze sono conservati; il controller non ripete automaticamente la chiamata
né passa a un altro account per ricominciare lo stesso lavoro. Prima di una
ripresa esplicita occorre considerare l'esito già prodotto e il budget residuo.
Una chat che ha consumato la propria unica chiamata non ottiene nuovo budget
premendo resume.

## Controlli del singolo agente

Pause, resume, cancel e steer richiedono **operator/admin, proprietà del run e
missione attiva**. Si applicano ai ruoli `researcher`/`coder` in coda, attivi o
in pausa. Orchestratore, revisione, test e rilascio usano i controlli del run.

| Endpoint POST | Body | Comportamento |
| --- | --- | --- |
| `/api/tasks/:id/pause` | `{}` | Interrompe il solo sottocontroller del task, oppure blocca quello in coda. Stato confermato: `status:'blocked',control:'paused'`. |
| `/api/tasks/:id/resume` | `{}` | Task effettivamente fermo e in pausa; incrementa `attempt` e lo rimette in coda nello stesso grafo. |
| `/api/tasks/:id/cancel` | `{}` | Annulla il task; dopo il completamento delle altre attività del batch, mette la missione in pausa senza rigenerare il ramo. |
| `/api/tasks/:id/steer` | `{text}` | Massimo 12.000 caratteri; in coda è immediato, se attivo richiede la sua pausa e una ripresa esplicita. |
| `/api/tasks/:id/route` | `{routeId}` | Proprietario non viewer, route accessibile, task in coda o in pausa; cambia modello/account per il prossimo tentativo. |

Tutti restituiscono `200 Run`. I ricercatori indipendenti possono proseguire;
i dipendenti aspettano. La ripresa conserva il budget e ricompila contesto ed
evidenze, richiedendo l'ispezione dei file attuali prima di scrivere. Non congela
un processo né conserva il suo stack. L'incertezza remota prevale sulla pausa
selettiva e interrompe la missione; non si risolve con il solo resume del task.
Per cambiare route a un task attivo occorre attendere la conferma della pausa.
I task già conclusi non sono modificabili.

## Approvazioni

Un amministratore può attivare Full Access per una propria conversazione con `POST /api/conversations/:id/full-access`. Il corpo contiene `expectedWorkspace`, `confirm: true` e `durationMinutes` (15, 60, 240, 480 o 1440, oppure la stringa `"always"` se il bootstrap espone `workbenchFeatures.fullAccessAlways`). Il coordinatore restituisce `grant` con identificativo e scadenza. Solo la scelta esplicita **Sempre** restituisce `expiresAt: null`. Una durata omessa, nulla o pari a zero viene rifiutata. Il bootstrap espone in `fullAccessGrants` le autorizzazioni attive del titolare. L’invio e la ripresa possono includere `fullAccessGrantId` insieme ai permessi del turno. La ripresa non può ampliare i permessi. `DELETE` sullo stesso endpoint richiede `grantId` e revoca solo quella concessione. Le operazioni autorizzate così riportano `fullAccessApproved`.

`POST /api/approvals/:id {approved:boolean}` → `Approval`, solo proprietario,
approvazione pending non scaduta e attività ancora in attesa. Le attese scadono
dopo dieci minuti e si interrompono insieme al task. Non si possono riutilizzare
approvazioni di un processo precedente.

Il grant di rilascio non elimina controlli di ruolo, ricetta, test e salute.
Le ricette controller di attivazione/deploy/rollback sono escluse dal tool
generico di comando dei modelli.

## Provider, account e modelli

### Percorso guidato di collegamento

Il client usa un'unica operazione recuperabile per creare o riutilizzare
provider/account, verificare l'accesso e scoprire i modelli. I dettagli dei
runtime, degli stati e del collaudo sono in
[`CONNECTIONS.md`](CONNECTIONS.md).

| Endpoint | Contratto |
| --- | --- |
| `GET /api/connections/options` | `{presets,configured,detectionScope}`; utente non viewer. I preset per nuovi provider sono disponibili agli operator/admin; i member vedono connessioni HTTP già disponibili. |
| `POST /api/connections/detect` | `{}` → `{candidates,scope}`; operator/admin. Verifica Ollama/LM Studio sul loopback del coordinator e gli endpoint configurati visibili, senza scansione LAN o avvio di modelli. Timeout complessivo 8 secondi. |
| `POST /api/connections` | `ConnectionInput` → `200 ConnectionResult`; utente non viewer, con ulteriori controlli di ruolo/proprietà. Timeout della verifica 15 secondi. |

Esempio di collegamento di un servizio locale, raggiungibile dal coordinator:

```json
{
  "preset": "ollama",
  "baseUrl": "http://01-evo-x3:11434",
  "accountLabel": "Principale",
  "requestId": "identita-stabile-del-tentativo"
}
```

I preset sono `codex`, `antigravity`, `openai`, `gemini`, `ollama`, `lmstudio`,
`gemrouter`, `custom`. Il body può contenere anche `providerId`, `accountId`, `quotaDomain`,
`label`, `secret`, `shared`, `nodeIds`, `resourceGroupIds`, `modelIds`. Gli alias
`openai-compatible` e `openai-responses` corrispondono a `custom` e `openai`.
Comandi, argv, environment e indirizzi delle sonde non sono accettati.

OpenAI, Gemini, Ollama e LM Studio hanno URL predefiniti; per un servizio su
un'altra macchina fornire il suo indirizzo. Codex/Antigravity usano la CLI sul
coordinator e non accettano una chiave API come sostituto del login ufficiale.
Un member può collegare il proprio account HTTP a un provider disponibile;
creare un nuovo endpoint, usare native o condividere account richiede
operator/admin.

La risposta contiene sempre `provider`, `account`, `models`, `status`,
`message`, `warnings` e `reused:{provider,account}` una volta registrato il
collegamento. Può contenere `nextAction:{kind,label,accountId?,command?,docsUrl?}`:

| Stato | Significato |
| --- | --- |
| `ready` | Discovery completata; i modelli restituiti sono quelli osservati. |
| `standby` | Motore configurato con attivazione su richiesta; la disponibilità attuale non è stata osservata. |
| `login-required` | Serve il login ufficiale; `nextAction.kind:'login'` identifica il percorso guidato disponibile. |
| `setup-required` | Runtime o configurazione da completare; per esempio, istruzioni ufficiali del profilo Antigravity. |
| `unverified` | ID modello dichiarati manualmente quando la discovery non è disponibile; non è un esito di inferenza verificato. |
| `unavailable` | Verifica non riuscita; il collegamento registrato rimane recuperabile tramite retry. |

Questi esiti recuperabili possono essere HTTP 200. Payload non valido, permessi
insufficienti, conflitti o limiti del servizio conservano gli errori HTTP
appropriati. Non interpretare il solo 200 come `status:'ready'`.

`requestId` conserva l'identità dell'iscrizione per utente e impedisce di creare
duplicati durante retry. Ripetere la richiesta verifica nuovamente il
collegamento; non equivale a un cache hit della precedente discovery.
`accountId` permette di correggere il segreto dello stesso account. Cambiare
l'URL di un provider già registrato è rifiutato con `ENDPOINT_CHANGED`: iniziare
un nuovo collegamento. Per un secondo account usare un nome distinto; il nome
predefinito `Principale` può riutilizzare il proprio account esistente.

Omettere `nodeIds`/`resourceGroupIds` conserva le assegnazioni esistenti; `[]`
è una rimozione esplicita. Un operatore proprietario può aggiornare questi
campi per un provider creato dalla UI solo quando non ha richieste/run aperti;
altrimenti riceve `TOPOLOGY_BUSY`. Le assegnazioni di provider definiti nel file
di configurazione non sono modificabili da questo percorso
(`CONFIGURED_PROVIDER`). `modelIds` è una dichiarazione manuale per endpoint
senza catalogo, fino a 32 ID; non è accettato per le CLI native.

Ogni candidato del rilevamento contiene
`{preset,label,baseUrl,providerId?,modelCount,status,message}`. Qui `status` è
`available`, `standby` o `unavailable`: è il risultato della verifica del
catalogo, distinto dalla disponibilità di una route nello scheduler.

### Endpoint di catalogo e gestione account

Restano disponibili gli endpoint separati, anche se il wizard usa il percorso
guidato precedente:

| Endpoint | Contratto |
| --- | --- |
| `POST /api/providers` | Operator/admin. `{label,kind,baseUrl?,tag?,nodeIds?,resourceGroupIds?}` → `201 Provider`. |
| `POST /api/accounts` | `{providerId,label,secret?,shared?}` → `201 Account`; privato su provider disponibile, condivisione solo operator/admin. |
| `POST /api/accounts/:id/discover` | Proprietario; `{}` → `{models,account,warnings}`, limite 45 secondi. Native solo operator/admin. |
| `POST /api/accounts/:id/login` | Operatore o admin titolare. `{}` → 202 con stato, `operationId` e `accountId`. L’esito arriva attraverso `account.login`. |
| `PATCH /api/models/:id` | Operator/admin e proprietario dell'account; `{label?,enabled?,contextWindow?,capabilities?,resourceGroupIds?}` → `ModelRoute`. |

Provider HTTP: `openai-compatible`, `openai-responses`, `ollama`, `gemini`.
Codex e Antigravity sono entrambi creabili dall'operatore, anche da
`POST /api/providers`, con comando ufficiale fisso rispettivamente `codex` e
`agy`. Il runtime deve essere installato e disponibile al processo coordinator;
creare il record non installa la CLI e non completa l'autenticazione.
Comandi CLI, argv ed environment arbitrari non sono campi della UI.
`tag` è `gemrouter`, `cluster`, `cloud` o `local`; GemRouter è un provider
`openai-compatible` con relativo tag.

Gli account nativi hanno un titolare e ammettono deleghe nominative a operatori autorizzati. L’opzione di condivisione generale resta riservata agli account HTTP. La gestione del login e la discovery spettano al titolare. Codex utilizza un `CODEX_HOME` privato per account. I nuovi account Antigravity utilizzano directory private per il profilo ACP e lo stato XDG. Il profilo storico continua a usare la configurazione originaria.

Il login guidato Codex inoltra il device code ufficiale. Per Antigravity, il coordinator avvia `agy acp --login` sul profilo scelto e inoltra l’URL Google al titolare. Se la CLI richiede la risposta, inviare `POST /api/accounts/:id/login/respond` con `operationId` e `code`. Anche il webview dispone di questo flusso, con input protetto dell’host. `GET /api/accounts/:id/login` recupera lo stato e `DELETE` annulla l’operazione. Per entrambi, 202 conferma l’avvio. A login concluso viene eseguita la discovery. ACP espone la lista disponibile oppure `current` per il modello corrente della sessione autenticata. La discovery lascia la quota numerica Antigravity sconosciuta. [Stato dei collaudi con account reali](CONSEGNA-1.0-RC1.md)

`account.login` contiene `operationId`, `accountId` e `status`. `pending` può
contenere URL/codice temporanei; `complete` viene emesso soltanto dopo discovery
riuscita e contiene `discovered:true`, `models`, `warnings`. Un errore produce
`status:'error'` con `message`. Il client non deve avviare una seconda discovery
al ricevimento di `complete`.

Il catalogo restituisce `hasSecret`, mai il segreto. Nell'endpoint separato
`/api/accounts/:id/discover`, un errore di autenticazione del provider
diventa `502 UPSTREAM`, distinto dal `401` di login yed1z; un limite di quota
osservato diventa `429 QUOTA` e aggiorna il cooldown.

Capacità modificabili: `chat`, `tools`, `embedding`, `vision`; `contextWindow`
da 4.096 a 2.000.000. Dichiarare una capacità non prova il comportamento reale
del modello. Quote ignote rimangono ignote; lo switch di account è esplicito
o limitato alle alternative di routing autorizzate, e non ripete automaticamente
il lavoro già iniziato. `capabilitySource:'provider'|'operator'|'unknown'`
indica la provenienza delle capacità; un catalogo che espone solo ID non prova
tool calling o ampiezza del contesto.

## Allegati, memoria, telemetria e utenti

| Endpoint | Contratto |
| --- | --- |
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

**Consegne di un thread**

| Metodo e risorsa | Risposta |
| --- | --- |
| `GET /api/conversations/:id/deliveries` | `{conversationId, revision, files, unavailableCount}`. Ogni file comprende percorso originale, percorso ZIP, ID artefatto, byte, MIME, SHA-256, origine, messaggio e data. |
| `GET /api/conversations/:id/deliveries/download?revision=<revision>` | ZIP dei file disponibili a quella revisione. Una raccolta vuota restituisce 404. Una revisione superata restituisce 409. |
| `POST /api/conversations/:id/deliveries` | Un operatore proprietario collega fino a 12 allegati testuali privati del progetto a un messaggio utente con `{messageId,attachmentIds}`. Restituisce 201 alla creazione o 200 per la stessa ricevuta. |

Le liste e i download controllano identità e accesso al progetto. Una risposta di consultazione può mostrare nuovamente un file già consegnato. Il manifesto identifica quella consegna una sola volta. Percorsi uguali in consegne successive conservano la propria revisione, con nomi distinti nello ZIP. Un file cancellato contribuisce soltanto al conteggio degli elementi indisponibili.

La graffetta invia `conversationId` e riceve un allegato con `attachmentScope: "chat"`. Per una bozza senza conversazione si usa `"new"`. Il primo invio associa il file alla chat nella stessa transazione del messaggio. Un ramo eredita i riferimenti dei soli messaggi copiati. Le selezioni dai diff restano nella chat di origine.

Conoscenza invia `attachmentScope: "project"` senza `conversationId`. Il documento è privato del proprietario e utilizzabile nelle sue chat di quel progetto. Il formato API originale senza `kind` né destinazione mantiene questo comportamento. I vecchi client che indicano solo `kind: "attachment"` producono file senza provenienza certa. La ricerca automatica in una chat può usare tali allegati solo se già citati in quella conversazione.

La memoria usa `kind:method|decision|brief|document`, scope `private|project` e
stato `candidate|approved|retired`. Default: candidato privato. Solo le approvate
entrano nel retrieval. Pubblicare nel progetto richiede il suo proprietario o
operator/admin, mantenendo la proprietà della memoria. Le fonti dichiarate
devono essere propri allegati, memorie o run dello stesso progetto.

La ricerca usa FTS5 e, se configurati/indicizzati, embeddings reali; il reindex
condivide lo scheduler di inferenza. La telemetria distingue qualità misurata,
legacy non verificata e sconosciuta. Questi POST richiedono utente non viewer.

## Facade di inferenza `/v1/`

La facade condivide account, quote, attivazioni e prenotazioni del prodotto.
Non crea conversazioni, missioni, memorie o workspace e non esegue tool. Non è
l'intera API OpenAI.

`GET /v1/models` restituisce `object:'list'` con ID di **route specifiche dell’account**. Gli ID storici non ambigui come `qwen38-uncensored-gufo` compaiono anche come voci autonome con il relativo `route_id`. I campi comprendono `name`, `owned_by`, `underlying_model`, eventuale `context_length`, `aliases` ed `endpoints`.
Usare l'ID per scegliere la quota. Il nome sottostante è accettato solo se non
ambiguo; altrimenti `400 AMBIGUOUS_MODEL`. Le route native possono comparire nel
catalogo. Il campo `endpoints` indica `conversation` per una CLI nativa. Per una richiesta fissata a questa rotta la facciata HTTP rifiuta il target nativo (`409 NATIVE_TARGET` se questo è il vincolo che fallisce).

Nel catalogo RC2 la voce `readiness` identifica la rotta e l'account autorizzati. Contiene lo stato dei singoli controlli, fra cui catalogo, chat e strumenti. Un ID storico riporta gli stessi controlli della relativa rotta canonica.

#### Profili GLM di Project Maya

Per GLM su RTX 3090, `model: "glm-5.3-flash"` seleziona il profilo standard e `model: "glm-5.3-flash-abliterated"` quello abliterato. Il catalogo restituisce due ID di rotta e lo stesso `underlying_model`. Il campo `variant: "abliterated"` identifica il secondo profilo. Il coordinator invia al motore fisico `glm-5.3-flash` con `ablate: false` oppure `ablate: true` per la singola richiesta. La selezione funziona anche tramite `/v1/responses` e nel selettore di una conversazione di progetto.

La richiesta può omettere `ablate`. Un valore esplicito incompatibile con il modello scelto riceve `400 MODEL_VARIANT`. Una richiesta che seleziona il modello abliterato può ruotare tra account autorizzati con lo stesso profilo. I due profili usano la medesima risorsa CUDA. Le chiavi storiche, l’alias `glm` e gli ID di rotta standard continuano a selezionare la modalità ordinaria. [Profili per VS Code](https://yed1z.ai/examples/vscode-local-models.json)

#### Parametri di `POST /v1/chat/completions`

- `model`: ID route, alias o nome sottostante univoco;
- Fino a 2.048 messaggi con ruolo `system`, `developer`, `user`, `assistant` o `tool`, conservati nell'ordine ricevuto. Oltre questo limite: HTTP 413 `MESSAGES_LIMIT`, prima dell'inferenza. Non viene tagliato lo storico automaticamente. Il coordinator tratta `developer` come istruzione di sistema; restano validi i limiti di byte e contesto.
- Il contenuto accetta testo, `null` e liste ordinate di parti. Nei messaggi utente delle rotte Chat Completions con capacità `vision`, si possono alternare parti `text` e parti `image_url`. Invia i byte dell’immagine in `image_url.url` come data URL base64 PNG, JPEG, WebP o GIF. Il motore deve supportare il formato scelto. Il dettaglio facoltativo è `auto`, `low` o `high`.
- Il client può inviare fino a 128 definizioni di funzione con nome, descrizione facoltativa, schema JSON dei parametri e flag `strict`. Per scegliere lo strumento può usare `tool_choice` con `auto`, `none`, `required` o una funzione nominata. Il flag `parallel_tool_calls` viene inoltrato al motore compatibile.
- Per proseguire dopo uno strumento, invia il messaggio `assistant` con `tool_calls` seguito dal messaggio `tool` con il risultato e lo stesso `tool_call_id`. L’esecuzione dello strumento spetta al client.
- `stream:true` per SSE;
- Il limite di uscita usa `max_completion_tokens` con precedenza su `max_tokens`. Il valore minimo è uno. Il tetto ordinario è di 32.000 token. Un motore locale configurato con una capacità maggiore usa il limite di uscita dichiarato oppure, se manca, la finestra di contesto. L’effettivo spazio di generazione dipende anche dall’input.
- Temperatura tra 0 e 2, `top_p` tra 0 e 1, fino a quattro sequenze `stop`. La chat OpenAI-compatible accetta `reasoning_effort` e le opzioni di template `enable_thinking` e `reasoning_effort`. La compatibilità delle opzioni dipende dal motore. Il gateway respinge le opzioni del template che non riconosce.

Per Qwen4 35B sulla RTX 3090 invia `reasoning_effort` con `none`, `low`, `high` o `xhigh`. Il gateway imposta anche `chat_template_kwargs.enable_thinking` e passa il livello al template quando il ragionamento è attivo. Su DeepSeek Dual Strix è disponibile anche `medium`. Per questi due modelli, un livello non supportato o una richiesta contraddittoria restituisce HTTP 400 prima del cambio di motore. Nelle richieste Responses il campo corrispondente è `reasoning.effort`.

Quando il motore invia ragionamento separato, il JSON lo espone in `message.reasoning_content`. Lo streaming usa `delta.reasoning_content` e lo stesso `cot_id` lungo la risposta. Il testo finale arriva in `delta.content` e le richieste di strumenti in `delta.tool_calls`. Dopo il primo frammento di testo, ragionamento o chiamata a strumento, un errore termina il tentativo.

Le risposte di Chat Completions e i chunk SSE identificano il modello, l’istante di creazione e la richiesta. Per una richiesta fissata a un nome storico, per esempio `qwen`, il campo `model` conserva il nome richiesto. `X-Yed1z-Route` identifica la rotta effettiva anche quando il client autorizza un fallback.

Per una chat fissata a un modello, i commenti SSE `: keepalive` tengono aperta la connessione durante l’avvio e le pause del motore. Gli eventi `data:` trasportano i frammenti del modello, i dati di utilizzo o un errore. Una richiesta JSON pubblica che passa da Cloudflare e attende ancora l’avvio della ricetta dopo 90 secondi riceve HTTP 503 con codice `MODEL_LOADING` e `Retry-After: 45`. Il coordinator completa il caricamento sotto prenotazione e scarta il prompt di quella richiesta. Il client può riprovare dopo l’attesa indicata. Una richiesta JSON diretta sulla LAN può attendere l’avvio.

Nel profilo di esempio i due avvii Dual Strix usano il bus systemd dell’utente di servizio e lo stesso lock del comando locale `cluster-model`. `flock --close` trattiene il lock durante lo switch e chiude il descrittore nei processi figli. Per installare l’esempio su un coordinator con UID diverso da 1000, usa il suo percorso `/run/user/<UID>` sia per il lock sia per `XDG_RUNTIME_DIR` nelle due ricette.

In `/v1/chat/completions` e `/v1/responses` il corpo JSON completo può occupare fino a **7 MiB in UTF-8**.
Per una rotta con finestra dichiarata inferiore a 128.000 token o sconosciuta, il testo di ciascun messaggio può contenere fino a 100.000 unità UTF-16. Il JSON dei messaggi e degli strumenti normalizzati può contenerne fino a 500.000 in tutto.
Per una rotta da almeno 128.000 token si possono inviare messaggi più lunghi entro il limite HTTP. Resta al motore il conteggio dei token effettivi di cronologia, strumenti, prompt e risposta. Se il testo o il totale supera le soglie ordinarie, anche un’eventuale rotta di fallback deve dichiarare almeno 128.000 token.

Occorrono una rotta HTTP, un account disponibile e un ruolo abilitato alla generazione. Il timeout massimo è dieci minuti. La disconnessione e la fine della richiesta rilasciano la prenotazione.

```json
{
  "model": "mdl_...",
  "messages": [{"role":"user","content":"Qual è lo stato del progetto?"}],
  "tools": [{
    "type": "function",
    "function": {
      "name": "project_status",
      "description": "Legge lo stato nel client chiamante",
      "parameters": {"type":"object","properties":{}}
    }
  }],
  "stream": true
}
```

La facade inoltra le definizioni e restituisce le chiamate del modello.
**Il client esterno autorizza ed esegue le proprie funzioni**, poi può reinviare
assistant/tool per il turno successivo. Nessuna funzione è collegata
implicitamente all'executor yed1z.

La risposta JSON contiene `object:'chat.completion'`, `model` con ID route,
`choices`, eventuali `tool_calls`, `finish_reason`, `usage` se osservato. Lo
stream invia testo in `delta.content`, chiamate complete al termine in
`delta.tool_calls` con indici, chunk finale con finish reason/uso e `[DONE]`.
Non promette streaming incrementale degli argomenti delle funzioni.

Gli errori upstream conservano uno stato valido e, quando disponibile,
`Retry-After`, aggiornando il cooldown. Se lo stream è già iniziato, l'errore
è `{error:{message,type:'upstream_error',code}}`, seguito da `[DONE]`: lo stato
HTTP già inviato non può cambiare.

`tool_choice`, `parallel_tool_calls`, `temperature` e le altre opzioni elencate
sopra sono validate e inoltrate secondo l'adapter.

Su `/v1/chat/completions`, il ponte tra due istanze YED1Z accetta il formato
interno `response_format.json_schema` con nome `yed1z_harness_action` e
`strict: true` per una rotta OpenAI-compatible fissata con `json-proposals`.
Il server ricostruisce e confronta lo schema di chat con i contratti conosciuti
prima dell’inoltro. Il limite è 32 KiB e 31 strumenti. Il formato non può essere
combinato con chiamate native. Il client resta responsabile di autorizzare
ed eseguire le azioni. Gli schemi arbitrari, gli embedding e la gestione
dei file restano fuori dal contratto di questa API.
Le immagini sono disponibili solo nel percorso Chat Completions compatibile
descritto sopra. `/v1/responses` supporta turni testuali stateless, function tools,
namespace, risultato dello strumento e streaming.
Tool interni e missioni usano le API di prodotto.

### Integrità dell'input visivo nella RC5

Un errore del motore contenente `stable prefix is not a token boundary` non
autorizza più a eliminare le immagini. Il comportamento predefinito restituisce
HTTP 502 con codice `VISION_CONTEXT_REJECTED`, senza un secondo invio testuale.
Un client che accetta esplicitamente una risposta priva dell'analisi delle
immagini può aggiungere al JSON `vision_fallback: "text-only"`.
`vision_fallback: "error"` rende esplicito il default; altri valori restituiscono
HTTP 400 `VISION_FALLBACK`.

Il ripiego è ammesso solo prima di output o effetti parziali. Conta come nuovo
invio nel ledger e inserisce nel contesto l'indicazione che le immagini non
sono disponibili. La risposta espone l'header
`X-Yed1z-Degraded: vision-omitted`; la forma JSON include anche
`yed1z: {reason: "vision-omitted", omittedImages: N}`. In streaming l'header
segnala la degradazione. Non è un meccanismo generale di retry per altri errori
e non aggiunge supporto immagini al contratto Responses.

## Bridge webview VS Code

La UI usa `acquireVsCodeApi()` una volta. Trasporto e segreti restano nell'host;
il webview non chiama i provider. La chiave yed1z è in SecretStorage per origine.

| Messaggio UI → host | Risposta/comportamento |
| --- | --- |
| `{type:'api',id,method,path,body?}` | `{type:'api.result',id,ok,status,data}`, solo percorsi relativi `/api/`. |
| `{type:'cancel-api',id}` | Cancella l'HTTP correlato, non un run già accettato; per quello serve il relativo endpoint. |
| `{type:'subscribe',after?}` / `{type:'unsubscribe'}` | `{type:'event',event}`, riconnessione dal cursore durevole. |
| `{type:'configure'}` | Dialoghi host URL/chiave; `{type:'configured'}` dopo verifica del gateway. |
| `{type:'attachSelection'}` | `{type:'selection',name,content}`, selezione esplicita dell'editor. |
| `{type:'saveFile',name,content}` | Dialogo nativo e `{type:'savedFile',ok,error?}`, massimo 16 MB. |
| `{type:'open-portal'}` | Apre `/control` nell’origine del gateway configurato. |
| `{type:'openAuth',url}` | URL HTTPS senza credenziali o porta esplicita sui domini ammessi da Codex e Google, incluso `accounts.google.com`. |

Workspace Trust precede le mutazioni operative e il trasferimento delle selezioni. Letture, preferenze personali di aspetto e logout rimangono disponibili. Il body webview di `POST /api/connections` e `POST /api/accounts`
può usare `requestSecret:true`:
l'host chiede la chiave in un input password, rimuove il flag e invia `secret`
solo al server. Il flag appartiene al bridge, non all'API pubblica.

Limiti host: 120 secondi per HTTP, 16 richieste concorrenti. HTTPS obbligatorio
per gateway pubblici, HTTP ammesso su destinazioni locali/private, redirect
rifiutati. In Remote SSH, localhost è risolto dall'extension host remoto.

Non esistono RPC pubblici per shell, host o percorsi assoluti arbitrari, né per
leggere i segreti del coordinator.

## Percorso e integrazioni nella 1.0 RC1

| Richiesta | Risultato |
|---|---|
| `POST /api/conversations/:id/branch` | Riceve `messageId`, un `title` facoltativo e, facoltativamente, `expectedHistoryRevision`. Restituisce il nuovo thread con il prefisso fino al messaggio incluso e l’origine in `branch.conversationId`, `branch.messageId` e `branch.messageNumber` (da 1). Una revisione diversa da quella attesa restituisce 409 `CONVERSATION_CHANGED`. |
| `GET /api/runs/:id/events?after=N` | Fino a 200 eventi del run del proprietario, ordinati per ID, con `nextCursor` per la pagina seguente. |
| `GET /api/accounts/:id/login` | Stato effimero accessibile al proprietario, riprende il dialogo di consenso dopo un refresh. |
| `POST /api/accounts/:id/login/respond` | Per la richiesta Google in attesa accetta `operationId` e `code`, anche come URL di ritorno corrispondente. |
| `DELETE /api/accounts/:id/login` | Annulla il processo del login relativo a quell’account. |
| `GET /api/usage` | Uso API per account e rotta del chiamante, con turni conversazionali misurati e deduplicati fra rami. |
| `POST /api/switch` | Richiede un operatore. `providerId` sceglie un motore con attivazione configurata. `action: "stop"` è disponibile per un profilo Strata con endpoint di arresto e health configurati. Il lease copre l’operazione. |
| `POST /v1/responses` | Conversazioni testuali stateless con `input`, `instructions`, eventi SSE, function tools, namespace e `function_call_output`. Il client gestisce lo storico. |
| `POST /v1/chat/completions` e `POST /v1/responses` | Accettano `routing: {"strategy":"auto","fallbackRouteIds":[...]}`. Con strategia fissa un limite provider interessa soltanto la rotta richiesta. La risposta include la rotta scelta e l’attesa nelle intestazioni `X-Yed1z-Route` e `X-Yed1z-Queue-Ms`. |
| `GET /v1/models` | Elenca rotte accessibili, modelli a monte, alias per i client storici e interfacce supportate. Le CLI native si invocano tramite il progetto. |

La configurazione di progetto, le operazioni di promozione dei worktree e la ricerca per citazione sono documentate nelle sezioni dedicate. [Handoff RC1](CONSEGNA-1.0-RC1.md) · [Knowledge](KNOWLEDGE-MEMORILLA.md)


## Preferenze personali

`PATCH /api/me/appearance` accetta le proprietà modificate del tema (`dark`, `light`, `system`) e del movimento (`on`, `off`). I campi si chiamano `theme` e `motion`. Ogni utente autenticato, inclusi i lettori, può modificare le proprie preferenze. Il cockpit legge le impostazioni con `GET /api/me/appearance`. La risposta a una modifica restituisce le preferenze aggiornate, disponibili anche in `GET /api/bootstrap` sotto `user.appearance`. Web e pannello VS Code usano la stessa identità.


Nel rapporto personale `/api/usage`, `missionCalls` aggrega per rotta e account le invocazioni completate dagli agenti in una missione. Ogni giro di un task con strumenti conta separatamente. I contatori `inputTokens` e `outputTokens` includono solo i valori dichiarati dal provider. I vecchi eventi privi di token possono contribuire al conteggio delle richieste. La vista `conversationTurns` conta i messaggi con metriche e la vista `gateway` le richieste alla facciata HTTP.


## Nuove API RC2

Tutti i percorsi applicano sessione/chiave personale, proprietà e accesso al progetto. Le mutazioni con cookie richiedono origine autorizzata. I nuovi endpoint non rendono pubbliche conversazioni, prompt o profili.

| Metodo/percorso | Risultato o payload |
|---|---|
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

Le citazioni storiche usano GET /api/projects/:id/knowledge/sources/:sourceId?hash=…&revision=…&historical=true. Senza opt-in resta la verifica della fonte corrente. Una revoca non viene aggirata usando una vecchia revisione.

Bootstrap aggiunge history e connectionHealth. /api/usage aggiunge connectionChecks, separato da gateway, conversationTurns e missionCalls. Le preferenze routing aggiungono optimization, inputTokensEstimate, outputTokensEstimate e minimumQualityTier; le regole di ACL, rotta fissa e alternative autorizzate restano prioritarie.

La riconciliazione delle operazioni run richiede executorStopped:true. I nuovi run su workspace sovrapposti possono ricevere RESOURCE_QUARANTINED; vecchi runner ricevono un errore di protocollo prima delle mutazioni; una ricetta priva del contratto artefatto/versione è rifiutata prima del deploy. Questi errori sono intenzionali e richiedono migrazione, non retry ciechi.

Il dossier indica se contiene soltanto la prima pagina delle evidenze. Per un export completo seguire nextCursor usando lo stesso utente e gli stessi filtri. I cursori non sono autorizzazioni e non vanno riutilizzati con filtri o identità diversi.

Per una selezione confermata a schermo, invia in `add` gli ID visualizzati. La squadra usa le identità esistenti del gateway. I candidati hanno ruolo `admin`, `operator` o `member`. I lettori già presenti conservano la sola lettura. I ruoli globali e le credenziali degli account continuano a essere gestiti separatamente.

I client precedenti possono inviare `memberIds` con `PATCH /api/projects/:id`. Dopo una modifica dal pannello developer, per sostituire l’intero elenco con uno differente invia anche `expectedMemberIds` con gli ID della squadra osservata. Se la squadra è cambiata viene restituito HTTP 409 `MEMBERSHIP_CHANGED`. L’endpoint delta accetta modifiche in parallelo a developer diversi.

## Avvisi di consegna

Il bootstrap autenticato include `pendingDeliveries`, fino a cinque avvisi personali alla volta. Il coordinator li registra quando una missione termina con file verificati. Alla riapertura del Web o dell’editor gli avvisi pendenti ricompaiono. Per contrassegnare una consegna come letta, invia il suo `digest` con `POST /api/me/deliveries/:runId/read`. Una revisione cambiata restituisce HTTP 409. La lettura si propaga agli altri client della stessa identità.

### Journey del progetto

Il Journey si apre nel progetto selezionato e comprende anche le conversazioni iniziate prima dell’aggiunta di un developer. I membri vedono autore, date, stato delle esecuzioni, ruoli e stato dei task, esito della verifica e numero dei file verificati. L’autore sceglie se pubblicare un titolo, un passaggio di consegne o un estratto in forma di nota. Il titolo originale, i messaggi, gli allegati, i prompt assemblati, i diff e le credenziali seguono i permessi personali. Il viewer può consultare percorso e contributi. Il bootstrap autenticato annuncia questa superficie con `workbenchFeatures.projectJourney`.

I percorsi seguenti sono relativi a `/api/projects/:projectId/journey`. Le pagine usano `?limit=30&cursor=…` con limite da 1 a 100. Il primo caricamento omette il cursore. Il server restituisce `nextCursor: null` quando lo storico è esaurito. Il cursore appartiene al lettore, al progetto, alla conversazione e al tipo di elenco che l'ha prodotto.

| Metodo e percorso | Risultato e autorizzazione |
| --- | --- |
| `GET /` | Elenco delle conversazioni del progetto dalle più recenti per data di creazione, con conteggio delle esecuzioni e ultima esecuzione. |
| `GET /:threadId` | Scheda della conversazione e pagina delle sue esecuzioni. I dettagli privati delle singole run restano sugli endpoint personali. |
| `PUT /:threadId/share` | L’autore pubblica o aggiorna `{"title":"Verifica terreno","handoff":"Riprodurre la regressione nel chunk nord"}`. I limiti sono 200 e 12.000 caratteri. Due stringhe vuote ritirano la pubblicazione. |
| `GET /:threadId/notes` | Pagina delle note condivise, dalle più recenti, con identità dell’autore e data. |
| `POST /:threadId/notes` | Un developer pubblica `{"text":"La fixture del chunk nord fallisce","clientId":"invio-123"}`. Il testo ammette 8.000 caratteri. Con lo stesso `clientId` e testo, un retry restituisce la stessa nota. Il riuso con testo differente restituisce 409, il retry dopo il ritiro restituisce 410. |
| `DELETE /:threadId/notes/:noteId` | Ritira una nota. Possono ritirarla l’autore, il proprietario del progetto o un amministratore abilitato. |
| `POST /:threadId/continue` | Con il corpo `{}` apre o ritrova il ramo personale del developer e restituisce `{"conversation": …}`. L'operatore sceglie quando inviare il prossimo prompt. |

Al successivo invio il coordinator rilegge il passaggio pubblicato e le 20 note più recenti del thread di origine. Li presenta al modello come documenti del progetto, secondo il budget, con ID e digest nel rendiconto del contesto. L’esecuzione usa l’identità del developer e le sue route autorizzate. Il ritiro di una fonte la esclude dalle nuove compilazioni. I riscontri e le risposte già recapitati restano nelle conversazioni personali che li hanno ricevuti.

Lo stream `GET /api/events` avvisa i colleghi con un evento `project.journey.updated` contenente il progetto interessato e la data. Il client ricarica la relativa pagina. L’autorizzazione viene verificata anche sulle connessioni già aperte. Il ricaricamento HTTP recupera lo stato corrente dopo una disconnessione.

### Ricevuta di quota per invio

La facciata Chat Completions e Responses restituisce l'header
`X-Yed1z-Credit-Attempt`. L'evento `route.selected` di un task include
`creditAttemptId` per correlare run, task, tentativo e prenotazione.
`GET /api/me/quota-attempts/{id}` richiede l'identità che ha inviato la
richiesta e restituisce 404 per un ID estraneo. I campi comprendono
`id`, `routeId`, `accountId`, `phase`, `estimatedTokens`, `actualTokens`,
`reservedAtMs` e `endedAtMs`. Un valore `null` indica assenza della misura.
Nel bootstrap, `routeAvailability[].credit[]` presenta separatamente
dimensione, saldo osservato, importo prenotato, totale ancora da detrarre,
disponibilità, istante dell'osservazione e reset quando noto.

### Verifica comportamentale degli strumenti

`POST /api/models/{id}/verify` con `{"tools":true}` esegue una generazione
isolata con il solo tool echo. Un tool call valido con nome e argomenti attesi
rende il modello utilizzabile per i task con strumenti. Il bootstrap conserva
le dichiarazioni in `models[].capabilities` e, quando differiscono, riporta
le capacità applicate dal coordinator in `effectiveCapabilities`.
Il pannello del modello espone la prova anche per gli endpoint che pubblicano
soltanto gli ID. Una verifica negativa del tool rimuove l'ammissione del coder.

La prova scade dopo 24 ore e vale per quella rotta, quel modello, quella
credenziale e quella configurazione runtime. Il proprietario dell'account può
usare **Azzera verifica** nella scheda del modello o
`DELETE /api/models/{id}/verify`. Una prova iniziata prima dell'azzeramento,
o prima di un cambio di configurazione, riceve 409 se prova a registrare
l'esito tardivo. Le dichiarazioni manuali dell'operatore rimangono nel catalogo.
