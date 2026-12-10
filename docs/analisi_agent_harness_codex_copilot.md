# Analisi del codice sorgente di OpenAI Codex e GitHub Copilot

## Obiettivo e istruzioni per Codex

Agisci come software architect e ricercatore di sistemi agentici. Approfondisci il codice sorgente pubblico di OpenAI Codex e GitHub Copilot Chat / VS Code per ricostruire come gestiscono le sessioni di chat con modelli capaci di utilizzare strumenti: ricerca web, lettura e scrittura di file sul PC, esecuzione di comandi, accesso ad API e MCP, operazioni iterative e streaming dei risultati.

L'obiettivo è comprendere l'architettura effettiva di questi prodotti e ricavare indicazioni concrete per progettare un eventuale sistema di chat agentica analogo. Non limitarti alla documentazione o a una descrizione generica del function calling: segui il flusso di esecuzione nel codice sorgente, individua le strutture dati e le funzioni responsabili delle singole operazioni e confronta le implementazioni.

Questi sistemi sono spesso descritti come **Agent Harness**, **Agent Runtime**, **Agentic Runtime** o **Agent Orchestration Layer**. Sono l'infrastruttura che circonda il modello AI: il modello propone azioni, mentre il runtime gestisce sessioni, strumenti, contesto, esecuzione, permessi e persistenza.

### Metodo di lavoro richiesto

- Verifica lo stato attuale dei repository ufficiali, le licenze, i branch e i percorsi dei file. I riferimenti riportati qui sono punti di partenza: potrebbero essere stati spostati, rinominati o superati.
- Registra branch, commit SHA e data dell'analisi. Per le conclusioni importanti, fornisci permalink GitHub al commit e alle righe di codice rilevanti.
- Se possibile, usa il codice già presente nel workspace; altrimenti consulta o clona i repository in cartelle separate, senza sovrascrivere file esistenti. Se l'accesso alla rete non è disponibile o richiede approvazione, segnalalo.
- Distingui sempre ciò che è verificato nel codice, ciò che è documentato, ciò che è dedotto e ciò che appartiene a backend proprietari non pubblici.
- Non confondere Codex CLI, Codex App Server, Codex cloud, ChatGPT, Copilot Chat in VS Code e GitHub Copilot CLI: possono utilizzare componenti o protocolli differenti.
- Non eseguire script di installazione, build o comandi distruttivi non necessari. L'analisi iniziale è in sola lettura.

## 1. Repository ufficiali

| Progetto | Repository | Linguaggio principale | Licenza indicativa |
|---|---|---|---|
| OpenAI Codex | https://github.com/openai/codex | Rust | Apache 2.0 |
| GitHub Copilot Chat | https://github.com/microsoft/vscode-copilot-chat | TypeScript | MIT |
| Visual Studio Code con Copilot | https://github.com/microsoft/vscode | TypeScript | MIT |

Il repository storico di Copilot Chat è stato indicato come archiviato il 20 maggio 2026; il codice aggiornato è indicato nel repository di VS Code, in [`extensions/copilot`](https://github.com/microsoft/vscode/tree/main/extensions/copilot). Verificare questa informazione e il percorso effettivo prima di procedere. Anche il core di VS Code può contenere componenti fondamentali della gestione della chat, separati dall'estensione Copilot.

Comandi opzionali per ottenere i sorgenti:

```bash
git clone https://github.com/openai/codex.git
git clone https://github.com/microsoft/vscode-copilot-chat.git
git clone https://github.com/microsoft/vscode.git
```

Il repository VS Code può essere grande: valuta un clone superficiale o sparse checkout se appropriato. Conserva comunque il riferimento preciso al commit analizzato.

## 2. OpenAI Codex: file e componenti da studiare

I seguenti percorsi sono riferimenti iniziali da verificare sul branch effettivo. In caso di link non più valido, individua il componente equivalente tramite `rg`, la struttura delle crate e la cronologia Git.

| Componente | Riferimento iniziale | Cosa studiare |
|---|---|---|
| Session Manager | [session.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/session/session.rs) | Creazione, stato, isolamento e gestione delle sessioni |
| Agent Loop | [turn.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/session/turn.rs) | Ciclo di inferenza, chiamate agli strumenti e condizioni di arresto |
| Context Manager | [context_manager/mod.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/context_manager/mod.rs) | Costruzione del contesto, cronologia, budget token, compattazione |
| Tool Router | [tools/router.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/router.rs) | Dispatch, validazione e routing degli strumenti |
| Rollout Recorder | [recorder.rs](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/recorder.rs) | Registrazione, persistenza e ripristino delle sessioni |
| App Server | [codex-rs/app-server](https://github.com/openai/codex/tree/main/codex-rs/app-server) | Comunicazione tra backend e interfaccia client |
| App Server Protocol | [codex-rs/app-server-protocol](https://github.com/openai/codex/tree/main/codex-rs/app-server-protocol) | Schemi, richieste, risposte ed eventi |

Documentazione da consultare:

- [Repository Codex](https://github.com/openai/codex)
- [Codex App Server — documentazione](https://learn.chatgpt.com/docs/app-server) (verificare eventuali redirect o nuova URL ufficiale)
- [README App Server](https://github.com/openai/codex/tree/main/codex-rs/app-server)

Individua anche i componenti effettivi che gestiscono client API dei modelli, sandbox, approvazioni, processi terminale, patch dei file, MCP, ricerca web, gestione degli errori, task concorrenti e subagenti.

## 3. Architettura generale di una chat agentica

Il diagramma rappresenta un modello concettuale, non una riproduzione esatta dell'implementazione di Codex o Copilot.

```mermaid
flowchart TD
    UI[Interfaccia chat] --> SM[Session Manager: ID, stato, cronologia]
    SM --> AL[Agent Loop / Orchestratore]
    AL --> CM[Context Manager]
    CM --> LLM[LLM / Model API]
    LLM --> DEC{Risposta o tool call?}
    DEC -->|Risposta finale| UI
    DEC -->|Tool call| TR[Tool Router: validazione, policy, permessi]
    TR --> WEB[Ricerca web]
    TR --> FS[File system]
    TR --> TERM[Terminale]
    TR --> MCP[MCP / API esterne]
    WEB --> RES[Risultati degli strumenti]
    FS --> RES
    TERM --> RES
    MCP --> RES
    RES --> AL
    SM <--> DB[(Persistenza sessioni)]
    AL -. Eventi in streaming .-> UI
```

Il modello non scrive necessariamente direttamente sul PC: produce richieste strutturate che l'infrastruttura può interpretare ed eseguire secondo i permessi dell'ambiente. Alcuni strumenti possono invece essere ospitati dal provider del modello ed eseguiti lato server. Verificare quali strumenti ricadono in ciascuna categoria nei due progetti.

Quando l'utente chiede «Cerca informazioni sul web e scrivimi un report sul desktop», un singolo turno può contenere più richieste al modello, ricerche, letture, scritture e verifiche. I risultati intermedi vengono utilizzati per decidere le operazioni successive.

### Pseudocodice semplificato dell'agent loop

Il seguente codice è illustrativo, non è il sorgente originale dei prodotti. Non include tutte le condizioni di produzione (cancellazione, timeout, streaming, retry, limiti, concorrenza, sicurezza, strumenti hosted ecc.).

```python
while True:
    response = model.generate(
        messages=session.history,
        tools=available_tools
    )

    session.history.append(response)
    session.save()

    if not response.tool_calls:
        return response.text

    for call in response.tool_calls:
        result = execute_tool(
            call.name,
            call.arguments
        )

        session.history.append({
            "role": "tool",
            "tool_call_id": call.id,
            "content": result
        })
        session.save()
```

Approfondire come il codice reale differisce da questo esempio: come riconosce le tool call durante lo streaming, quando esegue più strumenti in parallelo, come associa l'output alla chiamata, come mantiene l'ordine degli eventi, come termina o interrompe il turno e come gestisce la persistenza senza duplicare operazioni con effetti collaterali.

## 4. Gestione delle sessioni: Thread, Turn e Item

Nel modello esposto da Codex App Server, è particolarmente interessante la distinzione tra:

- **Thread:** l'intera conversazione, che può contenere più turni.
- **Turn:** una singola richiesta dell'utente e l'attività dell'agente associata.
- **Item:** un elemento strutturato del turno, ad esempio un messaggio, una ricerca web, un comando o una modifica di file.

Esempio concettuale:

```text
Thread
├── Turn 1 — Cerca informazioni e crea un file
│   ├── userMessage
│   ├── webSearch
│   ├── commandExecution
│   ├── fileChange
│   └── agentMessage
└── Turn 2 — Modifica il file appena creato
    ├── userMessage
    ├── fileChange
    └── agentMessage
```

Verifica i nomi e le proprietà degli item realmente disponibili nella versione analizzata. Non assumere che la cronologia visualizzata nella chat coincida con tutti gli elementi persistiti o con i messaggi esattamente inviati al modello.

### Codex App Server: protocollo JSON-RPC

| Metodo o evento indicativo | Funzione |
|---|---|
| `thread/start` | Crea una conversazione |
| `thread/resume` | Riprende una sessione precedente |
| `thread/fork` | Crea una diramazione della chat |
| `thread/list` | Elenca le sessioni |
| `turn/start` | Avvia una richiesta all'agente |
| `turn/interrupt` | Interrompe l'esecuzione |
| `turn/completed` | Notifica la conclusione del turno |
| `item/commandExecution/outputDelta` | Trasmette l'output del terminale in streaming |

Controlla questi metodi e gli eventi effettivi nello schema del protocollo, comprese le notifiche di avvio e completamento degli item, le richieste di approvazione e le notifiche di errore.

Codex utilizza anche log persistenti in formato JSONL per le sessioni. Verifica quali elementi sono registrati, il percorso effettivo dei log, eventuali database/indici associati, modalità di replay, compatibilità tra versioni e criteri di recupero delle sessioni. Non presumere che il ripristino di un thread riprenda automaticamente un comando interrotto o un processo ancora in esecuzione.

### Domande centrali sulle sessioni

1. Qual è la struttura dati canonica della sessione e dove risiede durante l'esecuzione?
2. Come vengono generati e propagati thread ID, turn ID, item ID, request ID e tool call ID?
3. Quali dati sono mantenuti solo in RAM, quali sul disco, quali sul server e quali vengono inviati al modello?
4. Quando arriva il secondo messaggio dell'utente, si ricostruisce la cronologia completa, si invia solo un delta o si riutilizza un riferimento lato provider? Quali strategie cambiano per provider/API?
5. Come vengono salvati testo, richieste agli strumenti, risultati, modifiche dei file, allegati, metadati, stato di esecuzione e riferimenti agli output voluminosi?
6. Come vengono applicati budget token, truncation, summarization e context compaction senza perdere informazioni necessarie per completare il lavoro?
7. Qual è la relazione tra sessione di chat, workspace, directory di lavoro, processo locale, shell, sandbox e configurazione del modello?
8. È possibile cambiare modello durante una conversazione? Come cambia il contesto e quali dati possono essere incompatibili?
9. Come funzionano resume, fork, cancellazione e interruzione? Cosa succede dopo un crash o dopo la chiusura dell'interfaccia?
10. Come vengono gestiti due messaggi concorrenti nello stesso thread e più thread in parallelo? Esiste una coda, un lock, un meccanismo di steering o di sostituzione del turno?
11. Come si mantiene sincronizzata la UI dopo una disconnessione o un reload? È disponibile un replay degli eventi o solo uno snapshot della cronologia?
12. Come sono evitati retry duplicati di operazioni con effetti collaterali, ad esempio una seconda scrittura di un file o un secondo comando?

## 5. GitHub Copilot Chat / VS Code: file da studiare

Copilot è interessante anche perché buona parte del codice pubblico è in TypeScript. Alcuni link puntano al repository storico: cercare i componenti equivalenti nel repository attuale.

| Componente | Riferimento iniziale | Cosa studiare |
|---|---|---|
| Tool Calling Loop | [toolCallingLoop.ts](https://github.com/microsoft/vscode/blob/main/extensions/copilot/src/extension/intents/node/toolCallingLoop.ts) | Ciclo delle chiamate al modello e agli strumenti |
| Agent Prompt | [prompts/node/agent](https://github.com/microsoft/vscode-copilot-chat/tree/main/src/extension/prompts/node/agent) | Composizione del prompt e delle istruzioni agentiche |
| Chat Sessions | [chatSessions.ts](https://github.com/microsoft/vscode-copilot-chat/blob/main/src/extension/chatSessions/vscode-node/chatSessions.ts) | Gestione delle sessioni |
| Summarizer | [summarizer.ts](https://github.com/microsoft/vscode-copilot-chat/blob/main/src/extension/prompt/node/summarizer.ts) | Riassunto e compattazione della cronologia |
| Tools Service | [toolsService.ts](https://github.com/microsoft/vscode-copilot-chat/blob/main/src/extension/tools/vscode-node/toolsService.ts) | Registrazione e invocazione degli strumenti |
| Contributing | [CONTRIBUTING.md](https://github.com/microsoft/vscode/blob/main/extensions/copilot/CONTRIBUTING.md) | Struttura del codice |

Esamina inoltre il core di VS Code, specialmente la parte workbench dedicata alla chat e le API delle estensioni per chat, language model e language model tools. Cerca i servizi responsabili di modello della conversazione, storage, session provider, invocazione dei tool, conferme dell'utente, rendering degli eventi e gestione degli editor/terminali.

### Aspetti specifici di Copilot da confrontare

- Confine fra estensione Copilot, extension host, workbench di VS Code e servizi remoti di GitHub.
- Gestione dei modelli di chat e trasformazione della cronologia per il provider.
- Integrazione con strumenti incorporati in VS Code e strumenti forniti da altre estensioni o server MCP.
- Composizione dinamica del prompt (incluso eventuale uso di prompt-tsx), gestione del budget token e compattazione.
- Scrittura di file, applicazione di modifiche/diff, feedback dell'editor e possibilità di annullare modifiche.
- Terminale, sessioni dei processi, permessi, conferme, cancellazione e protezione dai comandi pericolosi.

## 6. Meccanismi architetturali da approfondire

| Meccanismo | Aspetto da indagare |
|---|---|
| Session management | Persistenza, ripristino, isolamento, fork, stato e lifecycle |
| Context management | Cronologia, token, compattazione, istruzioni e recupero delle informazioni |
| Agent loop | Iterazioni, arresto, limiti, errori, cancellazione e retry |
| Tool calling | Schemi, validazione, call ID, esecuzione e risultati |
| Tool discovery | Registrazione e scoperta dinamica, selezione degli strumenti |
| Sandboxing | Accesso controllato al PC, rete, directory e processi |
| Human-in-the-loop | Autorizzazioni, approvazioni, rifiuti e ripresa del lavoro |
| Event streaming | Aggiornamenti parziali, progressi, output terminale, sequenze di eventi |
| Multi-agent | Subagenti, delega, isolamento dei contesti, raccolta dei risultati |
| MCP | Scoperta e utilizzo di strumenti, risorse e servizi esterni |
| Model adapter | Differenze tra API e provider, messaggi, streaming e tool call |
| Storage | Log, database, riferimenti a output, migrazioni e ricostruzione dello stato |
| Affidabilità | Timeout, idempotenza, deduplicazione, retry, crash recovery |
| Sicurezza | Trust boundary, prompt injection, validazione degli input, dati sensibili e permessi |

### Ricerca web e strumenti locali: distinzione importante

Determina dove viene eseguito ogni strumento:

- **Hosted tool:** eseguito dal provider del modello, come può accadere per la ricerca web nativa. Il client può ricevere eventi o risultati senza implementare direttamente il motore di ricerca.
- **Local tool:** eseguito nel runtime sul PC o nel workspace, come lettura/scrittura di file, applicazione di patch o comandi shell.
- **Remote tool:** eseguito da servizi esterni, server MCP o API.

Per ogni categoria documenta: chi registra lo strumento, chi lo invoca, come sono trasmessi input/output, come vengono applicati i permessi, cosa appare nella UI e cosa viene conservato nella sessione. Non inferire il comportamento interno di servizi proprietari dal solo schema di integrazione.

## 7. Caso di studio end-to-end da ricostruire

Ricostruisci, per entrambi i progetti, un flusso equivalente alla seguente richiesta ipotetica:

> Cerca sul web informazioni su un argomento, confronta le fonti e crea un report Markdown nella cartella di lavoro. Poi, nel turno successivo, modifica il report aggiungendo una sezione.

Segui ogni passaggio nel sorgente, senza dover eseguire davvero la richiesta sui servizi di produzione:

1. Inserimento della richiesta nella UI o nella CLI.
2. Creazione/ripristino della sessione e avvio del turno.
3. Costruzione del contesto e selezione degli strumenti.
4. Invio della richiesta al modello e ricezione in streaming.
5. Interpretazione della chiamata allo strumento di ricerca web (oppure percorso equivalente, se disponibile).
6. Esecuzione della ricerca e acquisizione dei risultati.
7. Nuova inferenza con i risultati disponibili.
8. Richiesta di scrittura del file o di applicazione della patch, con verifica dei permessi.
9. Esecuzione, output, eventi di completamento, eventuali errori e retry.
10. Risposta finale, conclusione del turno e persistenza della sessione.
11. Arrivo della seconda richiesta, ricostruzione del contesto e modifica del file.

Per ogni passaggio indica: modulo/file, classe/funzione, struttura dati in input e output, processo responsabile, eventi emessi, persistenza e confini di sicurezza. Se un percorso non è disponibile nel codice pubblico, esplicitalo e non inventare implementazioni.

## 8. Deliverable richiesti a Codex

Produci un report Markdown approfondito in italiano, con nomi dei simboli e del codice in lingua originale. Se puoi scrivere nel workspace, salva il report come `report_analisi_agent_harness.md`, evitando di sovrascrivere eventuali file esistenti senza autorizzazione.

Il report dovrebbe includere:

1. **Executive summary:** principali conclusioni e differenze fra Codex e Copilot.
2. **Mappa dei sorgenti:** repository, commit, file, classi, funzioni, responsabilità e permalink alle righe.
3. **Architettura di ciascun sistema:** diagramma Mermaid dei componenti e dei confini fra client, runtime, modello e servizi esterni.
4. **Lifecycle di una sessione:** diagramma di stato, creazione, turni, persistenza, ripristino, fork, interruzione e chiusura.
5. **Sequence diagram end-to-end:** una richiesta che esegue ricerca web e scrittura di file, seguito da un secondo turno.
6. **Agent loop reale:** spiegazione delle funzioni principali, condizioni di arresto, tool call, output e streaming; includere pseudocodice fedele ai sorgenti.
7. **Modello dati:** esempi JSON realistici, ricavati dagli schemi pubblici, di thread, turn, item, eventi, tool call e risultati. Separare i formati del protocollo client, dello storage e del provider del modello.
8. **Persistenza e context management:** come si ricostruisce la conversazione, come si gestisce il limite dei token, quali dati restano sul PC e quali arrivano al modello.
9. **Tool execution e sicurezza:** tool registry, discovery, approvazioni, sandbox, processi, MCP e distinzione local/hosted/remote.
10. **Confronto sistematico:** tabella Codex vs Copilot, con vantaggi, svantaggi, limiti e parti non pubbliche.
11. **Architettura di riferimento proposta:** una soluzione indipendente dai due prodotti, motivata dalle evidenze, con interfacce e componenti minimi per implementare una chat agentica.
12. **Roadmap di implementazione:** MVP per chat multi-turn con strumenti, poi streaming, persistenza, compattazione, sicurezza, ripristino e subagenti. Suggerisci test per ogni componente.
13. **Limiti dell'analisi:** link non disponibili, differenze di versione, codice proprietario, comportamenti non verificabili e domande aperte.

### Architettura di riferimento da valutare

Per la proposta finale, considera una separazione delle responsabilità di questo tipo, senza imporla se il confronto dei sorgenti suggerisce alternative migliori:

```text
Chat Client
  └── Chat API / Event Stream
        ├── Session Service
        ├── Turn Orchestrator / Agent Loop
        │     ├── Context Builder / Compactor
        │     ├── Model Provider Adapter
        │     └── Tool Registry / Dispatcher
        │           ├── Web Search Adapter
        │           ├── File System Tool
        │           ├── Terminal Tool
        │           └── MCP Client
        ├── Approval / Permission / Sandbox Layer
        ├── Session Store / Event Log
        └── Artifact Store
```

Valuta separatamente l'uso di un event log append-only e di uno snapshot/materialized view per le sessioni. Spiega come correlare gli eventi, ricostruire la UI, riconciliare lo stato dopo un crash e impedire che il replay riesegua accidentalmente strumenti con effetti collaterali. Proponi un modello dati minimo e uno schema di eventi, specificando quali decisioni sono progettuali e quali sono direttamente ispirate ai sorgenti.

Non serve implementare una nuova applicazione in questa fase: prima occorre comprendere bene le implementazioni esistenti. Eventuali esempi di codice devono essere funzionali alla comprensione, non sostituire l'analisi dei sorgenti.

## 9. Limiti e ordine di lettura consigliato

Non tutto il sistema è open source. Il repository Codex rende disponibili componenti del runtime e della CLI, ma ciò non implica che siano pubblici i pesi dei modelli, il motore di ricerca web, l'intera infrastruttura cloud o il backend di ChatGPT. Analogamente, il codice pubblico di Copilot Chat/VS Code non implica che sia disponibile il backend proprietario di GitHub Copilot.

Parti dal protocollo App Server e dall'agent loop di Codex, quindi dal tool calling loop e dai servizi di sessione di Copilot. Risali dai punti di ingresso della chat fino agli strumenti e alla persistenza, utilizzando anche i test per comprendere i comportamenti attesi. Infine confronta i due sistemi per ricavare un'architettura riutilizzabile.

**Priorità assoluta:** comprendere come la sessione mantiene la continuità fra messaggi dell'utente, inferenze del modello, chiamate agli strumenti, risultati intermedi e stato persistente, distinguendo la cronologia mostrata in chat dal contesto effettivamente inviato al modello e dallo stato operativo dell'agente.
