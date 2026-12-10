# Report su Codex, Copilot e l’agent harness YED1Z

Analisi del 10 dicembre 2026, Europe/Rome. Il documento originale è conservato come [traccia di lavoro](analisi_agent_harness_codex_copilot.md). Le revisioni pubbliche sono fissate nelle rispettive sezioni. La ricognizione di YED1Z parte da `main` al commit `2ffa0a4786ccef14f3ac211cb275df841484cee5` e include le modifiche di questo incremento.

## Sintesi

- Codex espone thread, turni, item e approvazioni tramite App Server. L’Agent Host di VS Code espone sessioni e aggiornamenti ordinati attraverso un protocollo comune a più harness. In entrambi i casi il runtime coordina il lavoro e il client lo rappresenta. [Codex App Server](https://learn.chatgpt.com/docs/app-server) · [VS Code Agent Host](https://code.visualstudio.com/docs/agents/concepts/agent-host)
- YED1Z ha già un coordinator comune, la cronologia canonica e l’esecuzione autorizzata locale, SSH ed editor. La continuità fra modelli deriva dai messaggi e dalle prove di YED1Z, più il contesto preparato per ciascun tentativo. [Coordinator](../src/orchestrator.ts) · [Contesto](../src/context.ts) · [Persistenza](../src/store.ts)
- L’incremento corregge il percorso ricerca, report e modifica del turno successivo. La chat diretta consulta i file della cartella associata quando la richiesta lo indica. I modelli locali con tool calling usano chiamate strutturate. Le CLI isolate scambiano proposte strutturate con il coordinator, che esegue le letture sul runner autorizzato. [Intento](../src/shared/intent.ts) · [Ciclo strumenti](../src/orchestration/agent-execution.ts) · [Proposte CLI](../src/orchestration/text-workspace-tools.ts)
- La qualità si misura con ricevute di lettura, diff e hash riletti, continuità dopo riconnessione e limiti osservati. Permessi, costi e disponibilità del provider restano espliciti a ogni esecuzione. [Casi HTTP](../tests/control-plane.test.ts) · [Adapter nativi](../tests/provider-access-rc6.test.ts)


## OpenAI Codex

### Sorgenti e architettura

Il 10 dicembre 2026 il ramo predefinito del repository pubblico `openai/codex` era `main`, osservato con `git ls-remote --symref`. Ho letto il commit `3ce49efb2151da65cd03d45b6ba46441b7edcfcd`, datato 14:20 CET. Il codice Rust del runtime qui esaminato è distribuito con licenza Apache 2.0. I riferimenti fissano quel commit. La guida ufficiale dell’App Server può evolvere separatamente dal sorgente. [Commit](https://github.com/openai/codex/commit/3ce49efb2151da65cd03d45b6ba46441b7edcfcd) · [Licenza](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/LICENSE#L1-L5) · [Guida App Server](https://learn.chatgpt.com/docs/app-server)

| Parte | Simboli verificati | Responsabilità |
| --- | --- | --- |
| App Server | `thread_start`, `thread_resume`, `thread_fork` | Carica o crea il runtime del thread, riprende o dirama la cronologia e collega le notifiche al client. [Ingressi del thread](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/thread_processor.rs#L650-L725) |
| Ammissione input | `turn_start_inner`, `turn_steer_inner`, `turn_interrupt_inner` | Carica il thread, valida input e configurazione e verifica il turno attivo per steering e arresto. [Avvio](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/turn_processor.rs#L650-L711) · [Steering](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/turn_processor.rs#L1298-L1342) · [Interruzione](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/turn_processor.rs#L1693-L1778) |
| Sessione e inferenza | `Session`, `run_turn`, `SamplingInput::capture`, `build_prompt` | Tiene lo stato vivo, fotografa la cronologia per il passo, assembla prompt e strumenti visibili e decide se campionare ancora. [Loop](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/turn.rs#L649-L778) · [Prompt](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/turn.rs#L2124-L2177) |
| Tool dispatch | `handle_output_item_done`, `ToolRouter::build_tool_call`, `ToolCallRuntime`, `ToolRegistry` | Trasforma gli item completati dal provider in chiamate correlate, seleziona handler esposti e coordina i risultati. [Item completo](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/stream_events_utils.rs#L356-L427) · [Router](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/router.rs#L284-L392) · [Registry](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/registry.rs#L773-L854) |
| Permessi ed esecuzione | `ToolOrchestrator::run`, `unified_exec`, `apply_patch` | Seleziona profilo e sandbox, richiede approvazione dove prevista ed esegue il comando o la patch. [Approvazione e sandbox](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/orchestrator.rs#L112-L220) · [Terminale](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/runtimes/unified_exec.rs#L1-L45) · [Patch](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/runtimes/apply_patch.rs) |
| Persistenza | `LiveThread`, `ThreadStore`, `LocalThreadStore`, `RolloutRecorder` | Registra item canonici con append JSONL. La proiezione dei metadati interrogabili usa SQLite quando disponibile. [Contratto](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/thread-store/src/store.rs#L259-L335) · [Confine dei dati locali](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/thread-store/README.md#L1-L33) · [Recorder](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/rollout/src/recorder.rs#L1064-L1117) |

```mermaid
flowchart LR
    Client[Client CLI, IDE o applicazione] <-->|Richieste e notifiche JSON-RPC| App[Codex App Server]
    App <--> Core[Sessione e loop del turno]
    Core <--> Model[Provider Responses]
    Model --> Hosted[Ricerca web ospitata]
    Core <--> Router[Router e registry strumenti]
    Router --> Approvals[Policy e approvazioni]
    Approvals --> Workspace[Executor con sandbox]
    Router <--> MCP[Runtime e server MCP]
    Core <--> Persist[LiveThread e ThreadStore]
    Persist --> JSONL[Rollout JSONL]
    Persist --> SQLite[Indice SQLite locale]
```

### Lifecycle, contesto e persistenza

- **Thread.** App Server espone avvio, resume, fork, elenco e lettura paginata di turni e item. Il thread identifica la conversazione e il suo ambiente. Il ramo ha una nuova identità e una relazione con l’origine. Il runtime caricato mantiene stato transitorio come la coda in RAM. La lettura persistita proietta la cronologia per la UI. Al riaggancio di un thread attivo, il listener gestisce eventi correnti e recupero lato client tramite la proiezione del thread. [Resume](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/thread_processor.rs#L4189-L4260) · [Listener](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/thread_lifecycle.rs#L549-L627) · [Lettura paginata](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/thread.rs#L2016-L2236)
- **Turno e item.** Il turno distingue `inProgress`, `completed`, `interrupted` e `failed`. Gli item rappresentano messaggi, file, terminale, ricerca web e MCP. L’ID JSON-RPC correla la richiesta del client, `threadId` e `turnId` inquadrano il lavoro, `itemId` permette di aggiornare la vista e `call_id` abbina chiamata e risultato nel protocollo del modello. Una richiesta di approvazione può avere anche un identificativo proprio. La UI aggiorna lo stesso item all’arrivo dei delta e conserva il completamento come versione autorevole. [Stati e input](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/turn.rs#L30-L43) · [Item](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/item.rs#L260-L445) · [Delta e approvazioni](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/item.rs#L1640-L1721)
- **Concorrenza.** La semantica di `turn/start` può inserire input in un turno già attivo nei percorsi che accettano steering. `turn/steer` richiede `expectedTurnId`. Il loop raccoglie input in attesa ai confini dei passi e il protocollo espone una coda separata per thread. `turn/interrupt` correla l’arresto al turno di destinazione e può attendere l’evento terminale prima dell’ack. I limiti dei processi e dei provider dipendono dall’ambiente. [Steering](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/turn.rs#L330-L376) · [Coda](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/thread.rs#L1034-L1131) · [Input pendente](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/turn.rs#L563-L595)
- **Contesto inviato.** Ogni richiesta parte da una proiezione del `ContextManager` con istruzioni, input, configurazione del passo e strumenti. L’adattatore Responses costruisce richieste in streaming con `store: false` su questo percorso. La continuazione WebSocket può riutilizzare `previous_response_id` e aggiungere i soli item nuovi se la forma della richiesta lo consente. La ricostruzione del contesto usa il thread store. Il loop osserva il budget, può avviare compattazione prima o durante il campionamento e aggiorna la proiezione usata dal modello. [Request Responses](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/client.rs#L1407-L1433) · [Compatibilità WebSocket](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/client.rs#L495-L557) · [Continuazione](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/client.rs#L2625-L2678) · [Compattazione](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/turn.rs#L1824-L1967)
- **Log e recupero.** Il rollout locale contiene righe JSONL ordinate con metadati, response item, contesto ed eventi persistibili secondo la politica. Il recorder distingue append, materializzazione e flush. La ricostruzione applica checkpoint di compattazione e rollback alla storia e ricarica gli item nel contesto. Il recupero del daemon attraverso cold resume e la cattura di turni interrotti sono funzioni specifiche. Una scrittura interrotta richiede verifica del suo effetto prima di un nuovo tentativo. [Scrittura delle righe](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/rollout/src/recorder.rs#L2096-L2135) · [Ricostruzione](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/rollout_reconstruction.rs#L331-L517) · [Daemon](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/daemon_thread_recovery.rs#L1-L62) · [Turno interrotto](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/daemon_recovery.rs#L1-L62)

```mermaid
stateDiagram-v2
    [*] --> Inattivo: start o resume
    Inattivo --> InEsecuzione: turn/start
    InEsecuzione --> InEsecuzione: risultato strumento o steer accettato
    InEsecuzione --> Completato: risposta finale
    InEsecuzione --> Interrotto: turn/interrupt
    InEsecuzione --> Fallito: errore terminale
    Completato --> Inattivo
    Interrotto --> Inattivo
    Fallito --> Inattivo
    Inattivo --> Inattivo: fork crea un altro thread
```

### Loop effettivo e confini degli strumenti

Il loop accetta l’input, registra il contesto, costruisce il prompt e legge lo stream. `OutputItemDone` è il punto di passaggio al dispatcher. Il codice attende l’item completo prima di interpretare gli argomenti, preserva l’identificativo della chiamata e usa una coda di future ordinate per raccogliere i risultati. I tool abilitati al parallelo condividono il lock lettura, quelli che richiedono esclusività acquisiscono quello di scrittura. Il dispatcher può restituire un errore allo stesso `call_id` oppure terminare il turno per un errore fatale. Input pendente, budget, annullamento e hook di arresto partecipano alla decisione di proseguire. [Item e dispatch](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/turn.rs#L3614-L3743) · [Lock del dispatcher](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/parallel.rs#L337-L389) · [Output ed errori](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/parallel.rs#L510-L541) · [Completamento](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/turn.rs#L4190-L4235)

```text
accetta input iniziale e applica il contesto del passo
finché il turno rimane attivo:
    acquisisci lo snapshot della cronologia e il catalogo autorizzato
    apri lo stream del provider
    per ogni item completo:
        registra messaggi e item ospitati
        per una chiamata locale o MCP, valida e programma il dispatcher
    raccogli gli output correlati e aggiorna contesto e telemetria
    applica budget, compattazione, input pendente e condizioni di arresto
    se non serve un altro passo, esegui gli hook di arresto e concludi
```

| Tipo | Chi lo offre ed esegue | Vincoli e visibilità |
| --- | --- | --- |
| Hosted, ricerca web | Il builder crea `ToolSpec::WebSearch` in base al profilo configurato. La richiesta Responses include lo strumento. Lo stream del provider restituisce `WebSearchCall`, proiettato come item di ricerca. | Le opzioni distinguono ricerca disabilitata, cache, indice e live in questo snapshot. La egress policy del processo shell è separata. Il ranking e l’infrastruttura a monte rimangono opachi. [Specifica dello strumento](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/hosted_spec.rs#L8-L45) · [Parsing dell’item](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/stream_events_utils.rs#L514-L539) |
| Locale o su executor selezionato, file e terminale | Gli handler risolvono ambiente, schema, directory e autorità. Il runtime terminale delega il processo al manager. Il runtime patch applica modifiche nell’ambiente autorizzato. | L’orchestratore applica policy e sandbox, distingue gli esiti e può richiedere nuova approvazione per un tentativo con autorità maggiore. L’App Server traduce richieste di conferma in RPC verso il client. Il terminale emette delta, exit code e durata. La patch emette `FileChange` con cambiamenti e stato. [Approvazioni client](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/bespoke_event_handling.rs#L653-L788) · [Retry con policy](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/orchestrator.rs#L400-L502) · [Sicurezza operativa](https://learn.chatgpt.com/docs/agent-approvals-security) |
| MCP, tool e risorse | Configurazione e discovery producono strumenti esposti per ambiente. Il runtime prepara l’invocazione sul server configurato. L’item espone server, strumento, argomenti e stato. | Il server MCP può operare in un dominio separato con trasporto, credenziali e policy propri. Discovery e registrazione da sole non garantiscono autorità di esecuzione o reversibilità. [Discovery e pubblicazione](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/mcp_runtime.rs#L253-L324) · [Preparazione della chiamata](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/session/mcp_runtime.rs#L54-L78) · [Item MCP](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/item.rs#L420-L464) |

### Ricerca, scrittura e revisione del report

La sequenza ricostruisce il percorso implementato per un argomento pubblico e un file Markdown. La disponibilità degli strumenti dipende dal modello e dalla policy dell’ambiente. Nel secondo turno la cronologia dà al modello il riferimento al report e lo strumento rileva il contenuto effettivo del file prima della modifica. Un diff stabile e una verifica del file attestano il lavoro svolto. [Input del turno](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/turn.rs#L181-L245) · [Handler di patch](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/tools/handlers/apply_patch.rs) · [Eventi di turno e diff](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/v2/turn.rs#L605-L641)

```mermaid
sequenceDiagram
    participant U as Client
    participant A as App Server
    participant S as Sessione Codex
    participant M as Responses
    participant E as Executor
    participant D as ThreadStore
    U->>A: thread/start o thread/resume, poi turn/start
    A->>S: Input, ambiente e policy ammessi
    S->>D: Registra input e contesto
    S->>M: Campionamento con ricerca web e tool abilitati
    M-->>S: Item web search e risposta in streaming
    S-->>U: Notifiche item tramite App Server
    M-->>S: Richiesta strutturata di patch
    opt La policy richiede conferma
        A-->>U: item/fileChange/requestApproval
        U-->>A: Decisione per l'item
    end
    S->>E: Applica patch nella cartella consentita
    E-->>S: Esito e modifiche
    S->>D: Registra chiamata e risultato
    S->>M: Output dello strumento correlato
    M-->>S: Risposta finale
    A-->>U: Item e turn/completed
    U->>A: turn/start sullo stesso thread per aggiungere una sezione
    S->>D: Riprende la proiezione del contesto se necessario
    S->>E: Lettura del report e nuova patch autorizzata
    E-->>S: Esito della modifica
    S->>D: Registra gli item del nuovo turno
```

Gli estratti JSON mostrano ID illustrativi e campi del protocollo pubblico. I parametri esterni App Server usano campi camelCase. L’item testuale nello schema corrente conserva il campo `text_elements`. Responses usa `call_id` e argomenti JSON serializzati in una stringa. Il rollout registra timestamp e item canonici distinti dai frame JSON-RPC. [Schema App Server](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server-protocol/src/protocol/common.rs#L2204-L2220) · [Schema Responses](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/protocol/src/models.rs#L920-L946) · [Argomenti](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/protocol/src/models.rs#L1224-L1258) · [Formato del rollout](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/rollout/src/recorder.rs#L2096-L2135)

```json
{"method":"turn/start","id":7,"params":{"threadId":"thread-demo","input":[{"type":"text","text":"Aggiungi una sezione al report.","text_elements":[]}]}}
{"method":"item/commandExecution/outputDelta","params":{"threadId":"thread-demo","turnId":"turn-demo","itemId":"command-demo","delta":"README.md\n"}}
```

```json
{"type":"function_call","name":"read_workspace_file","arguments":"{\"path\":\"report.md\"}","call_id":"call-demo"}
{"type":"function_call_output","call_id":"call-demo","output":"# Report\n"}
```

`read_workspace_file` è un nome illustrativo per uno strumento applicativo. Il sorgente verifica il formato e la correlazione. I nomi degli strumenti effettivamente offerti dipendono dal runtime e dalla configurazione.

### Identità del provider e delega

App Server espone login, logout, stato del login e limiti applicati all’account tramite un processor distinto dai turni. Una risposta non autorizzata può avviare il recupero del provider e produrre eventi di stato. Per l’integrazione YED1Z questo conferma la separazione fra login ufficiale, policy del workspace e identità della persona nella Control Room. Nel runtime Codex i subagenti possono avere thread propri. Il controllo agenti registra il collegamento padre–figlio quando l’esecuzione è persistente e lo store del grafo è disponibile. [Account e quote](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/app-server/src/request_processors/account_processor.rs#L181-L230) · [Recupero dell’autenticazione](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/client.rs#L3501-L3543) · [Grafo degli agenti](https://github.com/openai/codex/blob/3ce49efb2151da65cd03d45b6ba46441b7edcfcd/codex-rs/core/src/agent/control.rs#L693-L723)

### Decisioni applicabili a YED1Z

L’unità utile da importare è il contratto di continuità del turno. Il modello propone uno strumento tipizzato, la policy ammette l’effetto, l’executor osserva il risultato e il thread conserva una ricevuta. La chat YED1Z può mantenere i propri ID per tutto il ciclo. Gli ID nativi dei runtime ufficiali e le proiezioni per provider rimangono riferimenti collegati al turno canonico. Al cambio di modello il coordinator riassembla informazioni e risultati osservati per il nuovo adattatore. Al cambio di finestra il client rilegge lo stato e i nuovi eventi. Una scrittura con effetto incerto richiede riconciliazione sul workspace prima di un altro tentativo.

Per convalidare l’integrazione servono prove separate per protocollo, modello ed executor. Una fixture può esercitare chiamate, rifiuto, annullamento, recupero e riscrittura concorrente. Una prova con servizio reale attesta gli strumenti, le autorizzazioni e il provider effettivamente usati. Rimangono fuori da questa analisi il ranking della ricerca ospitata, la gestione privata dei servizi cloud e le garanzie di un processo che sopravvive al daemon.

## GitHub Copilot in VS Code

L’analisi del 10 dicembre 2026 fissa `microsoft/vscode` al commit `a51fd10ce9818e80fda7fed03d323c206004633d` di `main`, con licenza MIT. Il repository storico `microsoft/vscode-copilot-chat`, anch’esso MIT, è in sola lettura dal 20 maggio 2026. Il suo ultimo `main` osservato è `5863f5a7088958050792b5dccbe8b46c6e13eccc`. Il README archiviato rimanda a VS Code. Il codice in `extensions/copilot` descrive tuttora il percorso nell’extension host, mentre `src/vs/platform/agentHost` espone l’integrazione dell’Agent Host dedicato. Microsoft documenta la dismissione dell’harness «Local» per febbraio 2027, con compatibilità per le sessioni create nell’architettura precedente. [Revisione VS Code](https://github.com/microsoft/vscode/commit/a51fd10ce9818e80fda7fed03d323c206004633d) · [Licenza](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/LICENSE.txt#L1-L21) · [Archivio Copilot Chat](https://github.com/microsoft/vscode-copilot-chat) · [Avviso di migrazione](https://github.com/microsoft/vscode-copilot-chat/blob/5863f5a7088958050792b5dccbe8b46c6e13eccc/README.md#L1-L7) · [Agent Host](https://code.visualstudio.com/docs/agents/concepts/agent-host)

### Confini fra UI, host e runtime

```mermaid
flowchart LR
    UI[Chat di VS Code o Agents Window]
    EH[Extension host e strumenti dell'editor]
    AH[Agent Host vicino al workspace]
    ST[(Stato AHP e metadati persistenti)]
    AD[Adattatori Copilot, Claude e Codex]
    SDK[Runtime del provider]
    M[Modello e servizi del provider]
    FS[File, terminali e MCP autorizzati]
    UI <-->|Snapshot e azioni AHP| AH
    UI --> EH
    EH <-->|Definizioni e chiamate dal client| AH
    AH <--> ST
    AH --> AD --> SDK
    SDK <--> M
    SDK <--> FS
```

L’Agent Host vive sulla macchina del workspace o nell’ambiente remoto configurato. La Chat e l’Agents Window sono client. La documentazione indica message port per l’IPC locale e JSON-RPC AHP su WebSocket per le connessioni remote. Il processo registra `CopilotAgent` e implementa l’identità e il ciclo di vita delle sessioni al di sopra dei runtime. Un tool fornito dall’editor richiede la connessione del client proprietario, mentre il lavoro che usa soltanto strumenti dell’host può proseguire con la finestra chiusa finché host e ambiente restano attivi. [Avvio e registrazione del provider](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentHostMain.ts#L245-L269) · [Agent Host e durata delle sessioni](https://code.visualstudio.com/docs/agents/concepts/agent-host#session-lifetime-and-client-dependencies)

| Percorso verificato | Simboli e responsabilità | Sorgente |
|---|---|---|
| Ingresso AHP | `ProtocolServerHandler` negozia `initialize` e `reconnect`. `AgentHostStateManager` proietta gli snapshot e ordina gli aggiornamenti. | [Handshake](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/protocolServerHandler.ts#L978-L1031) · [Snapshot e sequenza](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentHostStateManager.ts#L1155-L1188) |
| Passaggio al runtime | `AgentSideEffects` passa `ChatTurnStarted` al servizio dei turni. La chiamata a `agent.chats.sendMessage` include testo, directory, allegati, ID del turno e contesto del client. `CopilotAgentSession` traduce l’invio in `session.send` del SDK. | [Avvio](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentSideEffects.ts#L1936-L1942) · [Dispatch](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentSideEffects.ts#L2449-L2469) · [Invio al SDK](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotAgentSession.ts#L8329-L8347) |
| Streaming, annullamento e tool | `CopilotSessionWrapper` riceve gli eventi del SDK. AHP distingue parti markdown, delta, tool call, conferma, risultato e fine turno. Il completamento attende gli output pendenti. Un evento `idle` prodotto da un annullamento non viene interpretato come successo del turno cancellato. | [Eventi del runtime](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotSessionWrapper.ts#L104-L124) · [Tipi AHP](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/common/actions.ts#L47-L62) · [Completamento e cancellazione](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotAgentSession.ts#L13307-L13364) |
| Approvazione | `ChatToolCallConfirmed` viene correlato a chat e `toolCallId`. `AgentSideEffects` inoltra la decisione al runtime e conserva soltanto le concessioni ammesse. Il protocollo prevede anche un’approvazione distinta del risultato e annulla la chiamata se è negata. | [Gestione della decisione](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentSideEffects.ts#L2005-L2038) · [Conferma del risultato](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/channels-chat/actions.ts#L319-L339) |
| Terminale, file e sandbox | L’host mantiene canali terminale con o senza PTY. `AgentHostFileEditCoordinator` registra le modifiche nel database. `CopilotSessionSandbox` deriva le restrizioni del SDK e correla le concessioni alla richiesta pendente. Nel percorso Local il terminale del workbench ha preparazione e conferma proprie. | [Terminali](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentHostTerminalManager.ts#L189-L215) · [Registrazione modifiche](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/agentHostFileEditCoordinator.ts#L140-L156) · [Concessioni circoscritte](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotSessionSandbox.ts#L342-L385) · [Conferma terminale Local](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/workbench/contrib/terminalContrib/chatAgentTools/browser/tools/runInTerminalTool.ts#L1280-L1320) |
| MCP e strumenti dell’editor | Il client MCP di VS Code interroga `tools/list` con paginazione e usa `tools/call` per l’invocazione. `ExtHostLanguageModelTools` registra gli strumenti delle estensioni e attraversa il proxy del workbench anche quando lo strumento risiede in un altro extension host. | [Protocollo MCP](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/workbench/contrib/mcp/common/mcpServerRequestHandler.ts#L514-L527) · [Proxy strumenti](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/workbench/api/common/extHostLanguageModelTools.ts#L107-L133) · [API pubblica](https://code.visualstudio.com/api/extension-guides/ai/tools) |

### Sessione, persistenza e contesto

`SessionState` rappresenta la sessione operativa, `ChatState` la conversazione indirizzabile e `Turn` la coppia richiesta e risposta con parti ordinate. `ActiveTurn` conserva le parti mentre arrivano e può contenere autorizzazioni pendenti. `partId` indirizza il delta di testo e `toolCallId` correla richiesta, conferma e risultato. `clientSeq` e `serverSeq` sono numeri di sincronizzazione. Al reconnect, il server può inviare le azioni mancanti quando sono ancora nel buffer oppure ricostruire gli snapshot. Questo replay riguarda lo stato della UI. [Schema della chat e dei turni](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/channels-chat/state.ts#L756-L803) · [Correlazione delta e tool](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/channels-chat/actions.ts#L76-L101) · [Busta degli eventi](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/common/actions.ts#L167-L177) · [Ripristino del client](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/protocolServerHandler.ts#L1874-L1905)

Esempio illustrativo di notifica AHP inviata da un client. L’URI è esemplificativo e il payload appartiene alla sincronizzazione dell’interfaccia. [Schema di `dispatchAction`](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/common/commands.ts#L815-L826) · [Schema di `ChatTurnStartedAction`](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/channels-chat/actions.ts#L47-L73)

```json
{
  "jsonrpc": "2.0",
  "method": "dispatchAction",
  "params": {
    "channel": "ahp-chat://report-1/Y29waWxvdGNsaTovc2Vzc2lvbi0x",
    "clientSeq": 7,
    "action": {
      "type": "chat/turnStarted",
      "turnId": "turn-1",
      "startedAt": "2026-12-10T13:00:00Z",
      "message": {
        "text": "Confronta le fonti pubbliche e prepara report.md.",
        "origin": { "kind": "user" }
      }
    }
  }
}
```

Il formato di storage dell’host include database SQLite sotto `agentSessionData`, con strutture per turni, modifiche, output terminale e risorse dei risultati. In parallelo la cronologia Copilot è letta dal runtime con l’API eventi del SDK. Il provider supporta la riapertura tramite `resumeSession`, il fork tramite confine di evento SDK e il recupero del journal di sola lettura quando un errore rende indisponibile l’esecuzione. Il launcher ricrea una sessione con lo stesso ID solo quando l’errore attesta l’assenza di cronologia. Questi percorsi separano ripresa della trascrizione, stato operativo e ripresa effettiva del provider. [Directory dei database](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/sessionDataService.ts#L73-L104) · [Tabelle SQLite](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/sessionDatabase.ts#L79-L102) · [Output e risorse](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/sessionDatabase.ts#L242-L294) · [Ripresa](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotSessionLauncher.ts#L1367-L1402) · [Confine del fork](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotAgentSession.ts#L16141-L16167) · [Recupero in sola lettura](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotSessionHistoryRecovery.ts#L132-L169)

La composizione del prompt del percorso Local è ispezionabile. `ChatService.sendRequest` crea o adotta la richiesta, poi invoca il partecipante con storico, callback di progresso e token di cancellazione. `ChatParticipants` passa lo storico al request handler. `ToolCallingLoop.runOne` prepara il prompt e conta i token dei messaggi e degli schemi usando l’endpoint effettivo. `ChatToolCalls` interpreta gli argomenti, associa l’output a `toolCallId` e reinserisce il risultato. `run` itera quando arrivano nuove chiamate e applica limiti, cancellazione e retry circoscritti. Il riassunto può avere un confine allineato al round dei tool. Il workbench persiste il proprio `ChatModel` come JSON o JSONL secondo configurazione. Il loop dell’Agent Host basato sul SDK si vede dal confine di invio agli eventi di completamento, compattazione e utilizzo. Da quei dati non è possibile dedurre l’intero prompt effettivo o il routing interno del servizio GitHub. [ChatService](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/workbench/contrib/chat/common/chatService/chatServiceImpl.ts#L2278-L2305) · [Partecipante](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/conversation/vscode-node/chatParticipants.ts#L245-L269) · [Iterazioni](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/intents/node/toolCallingLoop.ts#L1444-L1505) · [Prompt e token](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/intents/node/toolCallingLoop.ts#L1745-L1808) · [Esecuzione nel prompt](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/prompts/node/panel/toolCalling.tsx#L276-L354) · [Confine della sintesi](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/prompts/node/agent/summarizedConversationHistory.tsx#L1069-L1100) · [Storage workbench](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/workbench/contrib/chat/common/model/chatSessionStore.ts#L360-L407) · [Compattazione SDK](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotAgentSession.ts#L13968-L14012)

### Ricerca e modifica in due turni

1. Il client avvia un turno con `chat/turnStarted`. L’host consegna testo e workspace al runtime selezionato. Il percorso remoto GitHub MCP può esporre `web_search`, mentre `web_fetch` legge una pagina nel runtime dove è abilitato. In Local, `FetchWebPageTool` inoltra al tool interno del workbench. Esiste anche un percorso BYOK Anthropic condizionale che dichiara `web_search` come strumento lato provider e riceve blocchi di risultato e citazioni. L’implementazione del motore di ricerca remoto non è visibile nei sorgenti analizzati. [GitHub MCP](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/shared/githubMcpServer.ts#L20-L83) · [Allowlist runtime](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/node/copilot/copilotBuiltinToolAllowlist.ts#L21-L43) · [Fetch dal workbench](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/tools/vscode-node/fetchWebPageTool.tsx#L63-L83) · [Strumento Anthropic](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/byok/vscode-node/anthropicProvider.ts#L193-L232) · [Risultati e citazioni](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/extensions/copilot/src/extension/byok/vscode-node/anthropicProvider.ts#L553-L635)
2. I risultati ammessi alimentano il round successivo. Per creare `report.md` il runtime propone e autorizza la modifica nello scope del workspace. Il risultato torna al modello e la UI riceve lo stato del tool e il riferimento alla modifica. Nel percorso Local, `ChatEditingService` applica le parti edit in streaming e usa i punti di undo per collegarle alla richiesta. I due percorsi rendono distinguibili testo dell’assistente e modifica osservata. [Preparazione e conferma tool](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/channels-chat/actions.ts#L173-L209) · [Modifiche dal workbench](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/workbench/contrib/chat/browser/chatEditing/chatEditingServiceImpl.ts#L292-L337)
3. Un nuovo turno nella stessa chat può aggiungere una sezione usando la cronologia disponibile e il file sul disco. Un client ricollegato si riallinea allo snapshot e alla sequenza dell’host. Se era attiva una chiamata di un’estensione, la sua disponibilità dipende dal client che la fornisce. Questa sequenza descrive il flusso consentito dai sorgenti esaminati. Il test di una particolare sottoscrizione, fonte web o modalità di esecuzione richiederebbe un’osservazione separata. [Reconnessione AHP](https://github.com/microsoft/vscode/blob/a51fd10ce9818e80fda7fed03d323c206004633d/src/vs/platform/agentHost/common/state/protocol/common/commands.ts#L547-L563) · [Disponibilità dei tool client](https://code.visualstudio.com/docs/agents/concepts/agent-host#session-lifetime-and-client-dependencies)

Per YED1Z il riferimento più utile è la separazione fra stato del turno, capacità del provider e disponibilità del tool nel suo ambiente. Il catalogo degli strumenti dovrebbe dichiarare chi esegue l’azione, cosa richiede connessione, quali permessi valgono e quale ricevuta rende il risultato ripristinabile. Una proiezione ordinata della chat consente alla UI di ricostruire il lavoro senza ripetere file write, terminale o richieste MCP.

## Confronto operativo

| Decisione | Codex locale | Copilot in VS Code | YED1Z |
| --- | --- | --- | --- |
| Identità della conversazione | Thread dell’App Server con turni e item persistiti nel rollout. | L’Agent Host pubblica sessioni con snapshot e azioni ordinate. | `Conversation` identifica la chat. `Run` associa il turno a progetto, modello, permessi e budget. [Contratti](../src/contracts.ts) |
| Modello e runtime | Il runtime costruisce richieste Responses e gestisce gli item restituiti. | Session Target sceglie l’harness. Il modello è una scelta dell’harness. | Route di modello, profilo autorizzato e destinazione d’esecuzione sono dimensioni separate. [Routing](../src/routing.ts) |
| Ricerca | Il backend può restituire gli item della ricerca ospitata. | Il percorso dipende dall’harness e può esporre strumenti del provider, dell’SDK o MCP. | Il coordinator recupera le fonti pubbliche prima dell’inferenza e registra URL, data ed evidenza. Le richieste successive possono riprendere la query pubblica della stessa chat. [Ricerca](../src/web-search.ts) · [Contesto web](../src/shared/web-research.ts) |
| File e comandi | Tool locali, approvazione e sandbox nel runtime. | Strumenti dell’editor e del runtime con conferme contestuali. | File e ricette passano per il runner del progetto o dell’editor. Il file modificato è legato alla sua impronta. Le ricette usano ID e argomenti fissati dall’operatore. [Strumenti](../src/execution/index.ts) · [Runner](../src/execution/remote.ts) |
| Contesto | Cronologia, istruzioni e compattazione secondo il percorso del provider. | Contesto della sessione e compattazione gestiti dall’harness. | Checkpoint, budget e manifest per tentativo. I risultati degli strumenti possono essere ridotti preservando la provenienza e la correlazione. [Contesto](../src/context.ts) · [Budget degli strumenti](../src/tool-context.ts) |
| Recupero | Resume, fork, steering e interruzione sono operazioni esplicite. | Il client si riallinea con snapshot o azioni mancanti. | I client recuperano eventi e stato del coordinator. Le missioni in background ripartono dai checkpoint consentiti e gli effetti incerti richiedono riconciliazione. [Store](../src/store.ts) · [Flusso delle missioni](../src/orchestrator.ts) |

## Lifecycle e formato dei dati YED1Z

```mermaid
stateDiagram-v2
    [*] --> Conversazione
    Conversazione --> InCoda: Nuovo turno autorizzato
    InCoda --> InEsecuzione: Risorse disponibili
    InEsecuzione --> InAttesa: Approvazione prima di un effetto
    InAttesa --> InEsecuzione: Decisione registrata
    InEsecuzione --> Completato: Risposta o consegna verificata
    InEsecuzione --> Interrotto: Arresto o limite
    InAttesa --> Interrotto: Cancellazione
    Interrotto --> DaRiconciliare: Effetto incerto
    DaRiconciliare --> Conversazione: Esito registrato
    Completato --> Conversazione: Prossimo turno
    Interrotto --> Conversazione: Stato conservato
```

Gli identificatori dell’esempio sono illustrativi. La risposta HTTP di avvio è un `Run` con `conversationId` e `sourceMessageId`. Il flusso di eventi aggiunge `taskId` quando pertinente. Il registro conserva l’esito dell’operazione e l’eventuale `evidenceId`. Al provider arriva la proiezione `Message[]`, che collega `toolCalls[].id` e `toolCallId`. Il manifest di contesto registra l’impronta del prompt per il tentativo. [Contratti del coordinator](../src/contracts.ts) · [Formato adapter](../src/adapters/types.ts) · [Manifest](../src/store.ts)

```json
{
  "run": {"id": "run_example", "conversationId": "conv_example", "sourceMessageId": "msg_example", "mode": "chat"},
  "event": {"type": "tool.started", "runId": "run_example", "taskId": "task_example", "text": "read_file"},
  "modelRequest": {"role": "assistant", "toolCalls": [{"id": "call_1", "name": "read_file", "arguments": "{\"path\":\"report.md\"}"}]},
  "modelResult": {"role": "tool", "toolCallId": "call_1", "content": "{\"ok\":true,\"evidenceId\":\"ev_example\"}"}
}
```

## Due turni con ricerca, scrittura e verifica

```mermaid
sequenceDiagram
    actor U as Utente
    participant UI as Web o VS Code
    participant Y as Coordinator YED1Z
    participant R as Ricerca pubblica
    participant M as Modello scelto
    participant W as Runner autorizzato
    U->>UI: Cerca, confronta e salva report.md
    UI->>Y: Turno nella conversazione corrente
    Y->>R: Query pubblica del turno
    R-->>Y: Fonti osservate
    Y->>M: Obiettivo, fonti e schemi autorizzati
    M-->>Y: Proposta di scrittura
    Y-->>UI: Approvazione con percorso
    UI->>Y: Decisione dell’operatore
    Y->>W: Scrittura autorizzata e rilettura
    W-->>Y: File osservato e SHA-256
    Y-->>UI: Risposta, fonti e consegna
    U->>UI: Aggiungi una sezione al report
    UI->>Y: Nuovo turno nella stessa conversazione
    Y->>M: Contesto del nuovo turno
    M-->>Y: Richiesta di lettura
    Y->>W: Leggi report.md
    W-->>Y: Testo e hash corrente
    Y->>M: Risultato correlato alla chiamata
    M-->>Y: Patch con l’hash osservato
    Y-->>UI: Nuova approvazione
    UI->>Y: Decisione dell’operatore
    Y->>W: Applica patch e verifica i byte
    Y-->>UI: Consegna aggiornata
```

| Passo | Implementazione | Stato conservato |
| --- | --- | --- |
| Apertura del turno | Il composer chiama `POST /api/conversations/:id/messages`. `Orchestrator.start` valida modello, cartella e autorizzazioni e separa le istruzioni rivolte alla ricerca dal lavoro locale. | Messaggio, obiettivo completo, route, target e budget del run. [HTTP](../src/server.ts) · [Classificazione](../src/shared/intent.ts) |
| Prima inferenza | `drive` esegue la ricerca. `executeAgent` assembla prompt e strumenti e trasmette i delta ammessi. | Ricevuta della ricerca e manifest di contesto con fonti incluse. [Ricerca](../src/orchestrator.ts) · [Esecuzione](../src/orchestration/agent-execution.ts) |
| Strumento e risultato | Il coordinator ricontrolla i grant prima dell’esecuzione. `write_file` e `apply_patch` hanno controllo di hash e decisione registrata. | ID dell’operazione, esito ed evidenza. Il file è consegnato dopo la verifica. Un ID di chiamata già visto ferma l’intero nuovo gruppo prima di altri effetti. [Controlli](../src/execution/index.ts) · [Consegna](../src/delivery.ts) |
| Secondo turno | Il coordinator ricostruisce il contesto canonico. Una nuova modifica parte dalla lettura del file corrente. | La seconda prova conserva la propria approvazione e l’hash del risultato aggiornato. [Regressione HTTP](../tests/control-plane.test.ts) |

## Adattatori e confini di prodotto

| Sorgente | Chat e contesto YED1Z | Strumenti sul workspace | Verifica di questo incremento |
| --- | --- | --- | --- |
| Locali OpenAI-compatible e Ollama | Il coordinator invia lo stesso contesto canonico via adapter. | Chiamate native quando la route dichiara `tools`. Compatibilità testuale limitata a proposte validate e strumenti consentiti. | Tool calling strutturato, lettura reale, scrittura approvata, verifica e patch su un secondo turno. |
| Codex | Profilo autorizzato e runtime ufficiale. Turno con contesto ricostruito dal coordinator. | Il percorso isolato delega al coordinator le proposte di lettura. Le modalità native seguono le proprie condizioni di workspace e accesso. | Codice del bridge e regressioni esistenti su profilo, quota e uso del contesto comune. |
| Claude Code | CLI ufficiale per gli abbonamenti configurati. | Proposte JSON validate dal coordinator, con il terminale della CLI separato dalla cartella YED1Z. | Processo CLI fixture con schema di sola lettura e risultato di un file effettivo. |
| Antigravity | Runtime ufficiale e profilo autorizzato, con configurazione per account. | Le proposte del percorso isolato passano per il medesimo dispatcher YED1Z. | Codice del bridge, regressioni dei profili e controlli catalogo. |

L’adapter Codex usa già App Server nei percorsi previsti. Claude Code documenta il formato eseguibile da CLI e Antigravity espone ACP su stdio. YED1Z mantiene il proprio identificatore di conversazione sopra questi protocolli. I test con modello fixture attestano esecuzione e permessi. La qualità delle proposte richiede un collaudo con il modello scelto. La parità interattiva sulle CLI dipende anche da sessione ufficiale, modalità supportata e quota misurata. [Adapter Codex](../src/adapters/vendor/backends/codex.ts) · [Claude Code](https://code.claude.com/docs/en/headless) · [Antigravity ACP](https://antigravity.google/docs/cli/acp/) · [Politica dei profili](RC6-PROVIDERS.md)

## Architettura e prove per gli incrementi successivi

| Priorità | Decisione | Prova di accettazione |
| --- | --- | --- |
| Alta | Proiettare messaggi, operazioni, approvazioni e artefatti come item correlati del turno. Il DB conserva stato e ricevute, il flusso aggiunge aggiornamenti ordinati. | Riavvio dei client durante streaming e approvazione. Stato finale identico, ID stabili e zero effetti aggiuntivi. |
| Alta | Estendere i collaudi lunghi ai tre provider cloud e ai modelli locali reali. Usare i checkpoint esistenti per misurare cambi di quota, attesa e passaggi fra modelli. | Task multi-turn reale con pausa, riconnessione e verifica finale. Riconciliare un effetto incerto prima del retry. |
| Alta | Aggiungere ricerca iterativa vincolata al tema pubblico autorizzato e distinguere ricerca, lettura di pagina e strumenti ospitati. | La fonte pubblica nuova è citata, la revoca ferma il giro e il contenuto privato resta nel workspace. |
| Media | Provare App Server e flussi di sessione nativi come adattatori opzionali. Conservare il thread canonico quando cambia il modello. | Cambio Codex, Claude, Antigravity e locale con conservazione di vincoli, fonti e lavoro aperto. |
| Media | Estendere MCP tramite servizi configurati, con capacità dichiarate, timeout e approvazioni del coordinator. | Revoca durante l’uso, schema errato e disconnessione producono un esito osservabile. Nessun servizio acquisisce un grant dal testo del modello. |
| Media | Ampliare il terminale osservabile per ricette autorizzate con output progressivo, stop e ricevute. | Arrestare un comando già avviato e leggere stato e output conservati dal runner. |

Il log dei turni deve essere leggibile anche dopo la compattazione. Lo snapshot rende rapido il bootstrap e il cursore indica quali aggiornamenti mancano. Il replay ricostruisce lo stato dai fatti registrati. Una nuova esecuzione richiede una decisione distinta e controlla la ricevuta dell’effetto precedente. L’architettura conserva quindi la separazione fra cronologia, contesto inviato al modello e stato degli strumenti.

## Limiti dell’analisi

Il confronto riguarda le revisioni pubbliche citate e il comportamento osservabile degli adapter. I servizi ospitati di ricerca, inferenza e gestione dei piani possono cambiare indipendentemente da quei repository. I client pubblici documentano ciò che ricevono o inviano su quel confine. Le prove incluse hanno durata breve e coprono continuità, routing e autorità con fixture controllate. Il benchmark di più ore con i quattro tipi di provider resta un collaudo distinto.
