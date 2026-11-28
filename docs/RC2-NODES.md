# RC2 · Ammissione dei nodi, routing e runtime nativi

## Cambiamenti consegnati

- **Antigravity:** il contratto `readOnly` viene rifiutato prima di creare il processo ACP. La negoziazione del catalogo dichiara `readOnly:false` e `readOnlyStatus:unsupported`. Planner, reviewer e chat non lo ricevono come alternativa di sola lettura; resta il percorso writer per operatori fidati. Un prompt o il rifiuto di `request_permission` non costituiscono una barriera del filesystem. Codex conserva il proprio percorso verificato.
- **Node bridge:** tutte le chiamate di inferenza/embedding passano da un’ammissione atomica. Un journal SQLite WAL/FULL registra ID, digest della richiesta, gruppi fisici, titolare, generazione ed esito prima dell’invio. I prompt, le risposte e i token di accesso non vengono conservati nelle ricevute. I byte della risposta producono soltanto un digest.
- **Lifecycle:** le ricette switch/stop sono configurate dall’operatore. Usano gli stessi gruppi dell’inferenza e richiedono una credenziale di controllo distinta. Uno switch viene ammesso soltanto quando tutte le richieste sui gruppi interessati hanno finito; non può scaricare il modello di un collega ancora attivo. Il bridge rifiuta la contesa; l’attesa viene gestita dalla coda del coordinator.
- **Recupero:** timeout, disconnessione, EOF senza messaggio terminale, errore server o riavvio lasciano una ricevuta incerta. Nessun timeout libera implicitamente la risorsa. La generazione impedisce a un controller precedente di completare o ammettere nuovi lavori dopo il cambio di titolare.
- **Coordinator:** anche l’attivazione HTTP/SSH e l’arresto hanno un journal persistente. I modelli che condividono nodi o gruppi restano esclusi dal routing finché l’effetto incerto non è riconciliato. Il journal centrale e quello del bridge/runner usano lo stesso operation ID.
- **Routing:** Auto può confrontare stime esplicite di costo o caricamento/decode, conservando ACL, pool autorizzato, qualità minima e prenotazione di tutti i gruppi. Il modello fisso resta fisso. Quote ignote e prezzi ignoti non diventano zero. Una richiesta può attendere un’occupazione esterna osservata con `waitForExternal:true`, entro `maxWaitMs`; durante l’attesa non trattiene metà di una rotta distribuita.

## Dominio della garanzia

La garanzia del bridge riguarda gli **ingressi registrati**. L’engine grezzo deve essere raggiungibile soltanto dal bridge e dai suoi controlli autorizzati. Una richiesta che raggiunge direttamente una porta di inferenza non entra nel journal del bridge. Il report `/load` dichiara `scope:registered-ingress`; non è una misura inventata dell’intera GPU.

Usare **un’autorità di ammissione per ciascun dominio fisico**. Per CUDA, più endpoint (Qwen `8080`, DeepSeek `8085`, embedding/visione se realmente residenti sulle stesse risorse) si registrano nello stesso bridge tramite `modelUpstreams`. Non avviare due bridge indipendenti con due database per gli stessi banchi di memoria. Aprire lo stesso database da un secondo controller incrementa la generazione e mette in quarantena i lavori del precedente; non costituisce un assetto HA.

Per una rotta Dual Strix indicare insieme tutti i gruppi interessati. Il coordinator li prenota atomicamente. Il bridge che controlla l’engine distribuito deve essere l’unico ingresso di quell’engine e deve nominare entrambi i gruppi. Due database distinti su due host non forniscono una transazione distribuita fra loro: tale topologia richiede un’autorità comune o un diverso protocollo di cluster, da verificare sul runtime reale.

I client OpenAI-compatible continuano a funzionare: ogni POST ottiene una prenotazione interna, anche se non invia header speciali. Per recuperare un tentativo dopo una connessione persa, il chiamante dovrebbe assegnare `X-Yed1z-Job-Id` prima dell’invio. Riutilizzare quell’ID non ripete il lavoro: il nodo risponde `409 NODE_JOB_EXISTS` con la ricevuta. Un ID riutilizzato con una richiesta diversa produce `NODE_ID_CONFLICT`. Non viene ricostruita una risposta mancante dal suo digest.

`admission.requireGeneration:true` impone `X-Yed1z-Node-Generation` anche alle inferenze. Richiede un client che negozi il protocollo; non va attivato alla cieca sui client OpenAI generici. Switch, stop e riconciliazione richiedono sempre la generazione corrente. La capacità atomica è applicata anche in modalità compatibile.

## Installazione del nodo

Il bundle `dist/node-bridge.mjs` funziona con Node 24 senza pacchetti di sviluppo. L’esempio `examples/node-bridge.json` descrive **una configurazione di partenza**, non la topologia attestata del vostro cluster. Verificare ID effettivi dei modelli, porte, percorsi e ricette prima di usarla.

Variabili del servizio, in un file privato leggibile solo dall’utente del servizio:

| Variabile | Funzione |
|---|---|
| `YED1Z_NODE_CONFIG` | Percorso del JSON del bridge. |
| `YED1Z_NODE_TOKEN` | Credenziale per inferenza, catalogo, sensori e lettura delle ricevute; almeno 24 caratteri. |
| `YED1Z_NODE_ADMIN_TOKEN` | Credenziale distinta per switch/stop/cancel/reconcile; almeno 24 caratteri. Non consegnarla ai client di chat. |
| `YED1Z_NODE_STATE` | Percorso assoluto del journal; default `~/.local/state/yed1z-node/admission.sqlite`. Directory controllata dall’utente del servizio. |
| `YED1Z_NODE_BIND` / `YED1Z_NODE_PORT` | Default `127.0.0.1` e `8181`. Esporre tramite tunnel o ingresso autenticato nella rete prevista. |
| `YED1Z_ENGINE_TOKEN` | Eventuale credenziale dell’upstream principale, distinta da quella del bridge. |
| `AIREWARD_NODE_CONTROL_TOKEN` | Credenziale del vecchio agente CUDA, se usato dietro il bridge. |

`systemd/yed1z-node.service` è un template utente: adattare utente, posizione del bundle, percorso di Node e file ambiente. Per eseguire in primo piano dopo aver caricato il proprio ambiente privato:

```bash
node dist/node-bridge.mjs
```

La funzione TypeScript `createNodeBridge()` senza `admission.statePath` usa uno stato in memoria per test e integrazioni esplicite; `/health` dichiara `durable:false`. Il comando distribuito usa sempre un file persistente. Il coordinator rifiuta un endpoint dichiarato `nodeProtocol:true` se il nodo non conferma protocollo e persistenza.

Il catalogo `GET /v1/models` viene letto dall’upstream principale. La presenza di una mappa `modelUpstreams` non inventa cataloghi o readiness per engine spenti: mantenere i modelli di standby nella configurazione del coordinator e verificarne l’attivazione.

### Migrazione dell’agente CUDA legacy

Il file Python preesistente resta un componente di compatibilità; il nuovo controllo applicativo è TypeScript. Ora:

- ascolta su loopback per default (`AIREWARD_NODE_BIND` consente un bind esplicito);
- rifiuta switch/stop con 503 se `AIREWARD_NODE_CONTROL_TOKEN` non è configurato;
- richiede `Authorization: Bearer …` per i quattro percorsi `/switch`, `/api/switch`, `/stop`, `/api/stop`;
- rifiuta JSON malformato o eccessivo e chiude la connessione dopo la risposta, evitando che il server sincrono resti monopolizzato da un keep-alive inattivo;
- il comando legacy `probe` interpreta correttamente i quattro campi restituiti dallo stato del motore.

Prima di aggiornare lo script, configurare la credenziale nel suo file ambiente e nel bridge (`switchSecretEnv` / `secretEnv`). L’unità legacy legge facoltativamente `/home/funboy/.config/yed1z-node/legacy.env`. Il coordinator può puntare il probe a `/load` con `loadProbe.secretEnv`; per l’attivazione usare il controllo del bridge con `activation.nodeProtocol:true`, `switchSecretEnv`, e un body `{}`. Il modello da avviare appartiene alla ricetta registrata sul nodo.

Un bind LAN esplicito e un token non eliminano da soli gli altri ingressi: migrare i client e verificare firewall/tunnel. Non disabilitare engine o servizi soltanto perché hanno una porta simile.

## API del bridge

| Metodo e percorso | Credenziale | Comportamento |
|---|---|---|
| `GET /health`, `GET /load` | nodo oppure controllo | Protocollo, generazione, persistenza, contatori e gruppi; include quarantena. |
| `GET /telemetry` | nodo oppure controllo | Sensori locali mediante adapter TypeScript; nessuna generazione. |
| `GET /node/v1/jobs` | nodo oppure controllo | Ultime 200 ricevute; `truncated` indica altre ricevute. |
| `GET /node/v1/jobs/:id` | nodo oppure controllo | Ricevuta esatta, anche precedente al riavvio. |
| `POST /node/v1/jobs/:id/cancel` | controllo + generazione | Richiede cancellazione del trasporto. Se l’esecuzione era partita, resta incerta. |
| `POST /node/v1/jobs/:id/reconcile` | controllo + generazione | Richiede `outcome`, `executorStopped:true`, `evidence`, `actor`. Solo per stato incerto. |
| `POST /node/v1/lifecycle/:action` | controllo + generazione | Seleziona una ricetta registrata; il client non può cambiarne URL, body o comando. Body `{}`. |

La riconciliazione normale si fa dal coordinator: `reconcileLifecycleOperation(...)` interroga la ricevuta corrispondente del nodo/runner, la riconcilia quando necessario e **solo dopo** sblocca la risorsa centrale. Se la rete cade durante questa operazione, la risorsa centrale rimane bloccata; ripetere la riconciliazione non ripete il comando. Un endpoint modificato o una ricevuta mancante non sono prove di successo.

La conferma `executorStopped` è una dichiarazione dell’operatore sostenuta dalla prova indicata; non è un sensore universale per un engine arbitrario. L’esercitazione sul runtime reale deve accertare come verificare il termine del calcolo. Il nodo non promette exactly-once per effetti esterni arbitrari.

## Costo e qualità delle rotte

`ModelRoute.routingEstimate` conserva `currency` (codice a tre lettere), `inputPerMillion`, `outputPerMillion`, `source` (`operator` o `measured`), `observedAt`, ed eventualmente `loadMs`, `tokensPerSecond`, `qualityTier` da 0 a 10 e `maxAgeMs`.

Le preferenze di progetto/turno possono specificare `optimization:ordered|least-cost|fastest`, `inputTokensEstimate`, `outputTokensEstimate` e `minimumQualityTier`. Le stime non confrontabili conservano l’ordine autorizzato: niente conversioni di valuta implicite e niente prezzi stimati dal nome di un modello. Il valore predefinito per una comparazione è 4096 token input/1024 output quando il chiamante non fornisce una previsione; la decisione restituisce sempre questi valori come **stime**. La scadenza predefinita è un giorno per misure e 30 giorni per dichiarazioni operatore.

Il confronto `fastest` riguarda caricamento + decode stimati, **non** TTFT totale: non inventa prefill, attesa o tempo degli strumenti. Un probe può dichiarare `residentModel`; soltanto un campione disponibile e recente del modello corrispondente permette di azzerare la stima di caricamento. Un livello di qualità è una classificazione dell’operatore per le sue valutazioni, non una certificazione dell’intelligenza del modello. Capacità, ACL e disponibilità precedono l’ottimizzazione economica. I modelli già occupati non vengono sfrattati per ridurre il prezzo.

## Verifiche ripetibili

```bash
node --test tests/antigravity-readonly.test.ts tests/node-admission.test.ts tests/node-bridge.test.ts tests/lifecycle-journal.test.ts tests/routing.test.ts tests/inference-load.test.ts tests/request-policy.test.ts tests/legacy-node-auth.test.ts tests/adapters-lifecycle.test.ts
node scripts/audit-inference-node.ts
node scripts/audit-inference-node.ts --bridge http://127.0.0.1:8181 --token-env YED1Z_NODE_TOKEN
```

Lo script di audit è in sola lettura: inventaria servizi, porte e nomi dei processi senza argomenti o variabili d’ambiente; facoltativamente legge `/health`. Eseguirlo su ogni macchina. Non ferma servizi, non carica modelli, non cerca profili OAuth e non prova l’esclusività della rete da solo.

I test esercitano confini HTTP, SQLite, filesystem e processi reali, con engine/CLI **fixture**. Coprono riavvio, titolare vecchio, stesso hardware su URL distinti, switch concorrente, cancellazione con calcolo che continua, EOF parziale, richiesta duplicata, conferma di arresto, riconciliazione centrale+remota e coda esterna cancellabile. Il test Python non avvia engine né esegue `pkill`: usa stub dietro l’handler reale.

### Gate da ripetere sul cluster

1. Inventariare tutti gli ingressi di entrambi gli Strix e CUDA, comprese istanze storiche, tunnel, client diretti e azioni di controllo. Confermare quali gruppi fisici condividono RAM/VRAM e quali sono indipendenti.
2. Tenere una generazione lunga su Qwen; inviare una richiesta di un collega e una commutazione. Nessun unload durante la prima; coda visibile e cancellabile. CUDA indipendente deve continuare mentre Dual Strix è occupato.
3. Ripetere con un client esterno al coordinator che passa dal bridge. Verificare che raggiungere le porte grezze sia vietato nel perimetro richiesto.
4. Interrompere tunnel o client durante un turno. Confermare il processo reale sul nodo; nuove ammissioni incompatibili devono essere rifiutate finché la ricevuta resta incerta. La perdita TCP da sola non conclude questa prova.
5. Riavviare il bridge durante il test isolato. Verificare generazione incrementata, quarantena persistente e rifiuto del vecchio controller. Riconciliare usando evidenza reale di fine dell’esecutore.
6. Esercitare switch e stop con le tre credenziali distinte (chat, controllo bridge, controllo legacy). Nessuna credenziale deve comparire in log o UI. Il catalogo di un motore spento non deve diventare una readiness fittizia.
7. Misurare prezzi/velocità/caricamento sui modelli effettivi prima di abilitare una politica economica. Provare qualità minima, account in cooldown, modello fisso e alternativa vietata.

Nessuna di queste prove sul vostro hardware o sui vostri account è stata eseguita nella consegna locale RC2.
