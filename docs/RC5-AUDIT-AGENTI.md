# Audit RC5 — squadra, orchestrazione e obiettivo multiagente

Data: 29 novembre 2026. Checkout analizzato: `/home/funboy/Gateway`; HEAD iniziale `2b05ccf478c0b15fa9053823c8ba3dc453ea93ca`, versione `1.0.0-rc.5`, working tree inizialmente pulito. Audit in lettura; nessun cambiamento a sorgenti, configurazione persistente o servizi di produzione. Le fixture sono temporanee sotto `/tmp` e usano Node `24.18.0` (il `node` predefinito della shell è 22.22.1 e non esegue direttamente questi `.ts`).

Sono stati consultati AGENTS.md, piano prodotto, contratti, handoff/audit/architettura/verifica RC5, implementazioni e test pertinenti. I risultati dei documenti RC5 sono storici; i probe descritti sotto sono stati eseguiti in questo audit.

## Esito

La lamentela dei tre agenti fissi è fondata sul modello di prodotto: esistono quattro slot di configurazione predefiniti (orchestratore, ricercatore, coder, revisore), ma il planner può istanziare solo ricercatori e coder, al massimo otto per piano. **Non sono tre processi fissi**: diverse istanze dello stesso ruolo funzionano già. I probe hanno eseguito otto task ricercatore con picco tre predefinito e sei configurato. È una base multiagente valida, con limiti espliciti, non ancora la squadra dinamica definita da ogni progetto richiesta dall'utente.

Il numero «128» è qui un obiettivo di capacità da specificare e misurare, non una caratteristica di yed1z già presente né una verifica della capacità di altri prodotti. Alzare un numero nell'interfaccia non chiude il requisito: entrano in gioco limiti del parser, budget, permessi, residenza, scritture, persistenza e rappresentazione grafica.

## Cosa esiste e va conservato

- Il coordinator rimane l'unica autorità: ruoli umani, accesso al progetto, scope dei target, account e tool vengono ricontrollati dopo attese e prima degli effetti (`src/orchestration/authority.ts:6`, `:19`; `src/orchestration/agent-execution.ts:318`). Il testo del planner non è un'autorizzazione.
- Il piano è un DAG: ID unici, dipendenze valide e aciclicità sono verificati (`src/orchestration/structured-output.ts:39`). Ogni task ha tentativi, modello effettivo, eventi, strumenti, contesto ed evidenze (`src/contracts.ts:430`).
- I modelli per task sono scelti dal planner tramite chiavi offerte dal coordinator, senza assegnare direttamente account/provider privati. Il pool è intersezione della configurazione catturata e di quella attualmente autorizzata (`src/task-model-pool.ts:62`). Gli account ruotano separatamente dal modello scelto.
- Il risultato dei predecessori entra nel contesto del task dipendente, dichiarato come rapporto del team e distinto dalle prove indipendenti (`src/orchestration/agent-execution.ts:153`, `src/context.ts:56`).
- Pausa, ripresa, steering, cancellazione e cambio modello per task esistono. Una pausa individuale conserva i fratelli e impedisce i dipendenti; i test pertinenti sono in `tests/task-control.test.ts:156`, `:205`, `:227`, `:274`.
- I writer restano seriali; i ricercatori indipendenti possono essere paralleli. Il run mantiene un workspace esclusivo, una revisione, verifiche eseguibili e una consegna attestata (`src/orchestrator.ts:297`, `:439`, `:468`, `:523`). Questa serializzazione è una protezione da preservare finché manca isolamento per task.
- Workspace personali, sviluppatori del progetto, Journey condiviso e barriere su percorsi sovrapposti esistono (`src/project-workspaces.ts`, `src/project-developers.ts`, `src/project-journey.ts`).
- Web e VS Code riutilizzano lo stesso bundle (`scripts/build.ts:31`, `:64`; `vscode/src/extension.ts:30`). Il miglioramento deve restare nel client condiviso, con prove anche nell'extension host reale.

## Finding verificabili

| ID / priorità | Finding | Evidenza | Effetto sul requisito |
|---|---|---|---|
| AG-01 / P1 prodotto | Ruoli di progetto non configurabili. `Project.routes` e roster hanno slot fissi; `AgentTask.role` è un'unione chiusa. Il planner ammette solo `researcher`/`coder`. | `src/contracts.ts:236`, `:245`, `:438`; `web/app.ts:2493`; `src/orchestration/structured-output.ts:33`. Probe custom `designer` e `security-reviewer` respinti. | Architetto, frontend, backend, QA, security, documentazione ecc. possono essere descritti nel testo di un task, ma non esistono come profili versionati di progetto con strumenti/modelli/budget propri. |
| AG-02 / P1 prodotto | Il planner accetta 1–8 task per piano; API e UI limitano parallelismo e iterazioni a 1–6, default 3. | `src/orchestration/structured-output.ts:30`; `src/orchestrator.ts:387`; `src/server.ts:845`; `web/app.ts:3089`. | Un piano con 9 o 128 task fallisce. Le iterazioni sono cicli di riparazione/revisione, non un modo corretto per schedulare 128 task di un piano. |
| AG-03 / P1 architettura | Budget di missione fisso: 48 chiamate modello e 64.000 token output; durata 60 minuti. 10 giri tool per agente HTTP. | `src/orchestrator.ts:146`, `:285`, `:686`, `:740`; `src/orchestration/agent-execution.ts:301`. | Anche togliendo il limite di otto, 128 task da una chiamata ciascuno non entrano nel budget. Delegazione ricorsiva richiede budget padre/figli condiviso e prenotazioni atomiche, non 128 budget indipendenti. |
| AG-04 / P1 architettura | Nessuna delegazione runtime esplicita/task child/mailbox. Il piano viene materializzato prima del ciclo di esecuzione. `parentRunId` è continuità fra run, non gerarchia di worker. | `src/orchestrator.ts:410`, `:425`; `src/contracts.ts:430`, `:465`; strumenti esposti `src/execution/index.ts:25`. | Un agente non può aprire subtasks, chiedere un'altra analisi o discutere tramite un canale strutturato del coordinator. Esiste passaggio di rapporti lungo le dipendenze e feedback del revisore. |
| AG-05 / P1 isolamento | Il worktree è del run, non del task. Un coder pronto viene eseguito da solo; altrimenti batch di lettori fino al limite. Worktree gestiti solo su target locale. | `src/contracts.ts:413`, `:470`; `src/orchestrator.ts:134`, `:301`, `:439`. Probe 4 coder con parallelismo6: picco1. | È corretto per la sicurezza attuale, ma non consegna coding parallelo con integrazione controllata. Non rimuovere la serializzazione per migliorare il contatore. |
| AG-06 / P1 collaborazione | Membri di progetto possono consultare Journey, condividere handoff e proseguire in una propria conversazione; non co-controllano il run altrui. | `src/project-journey.ts:129`, `:202`; `src/orchestrator.ts:692`, `:1030`; `src/server.ts:720`; test `tests/task-control.test.ts:257`. | «Aggiungi developer» non equivale a «Cooper può mettere in pausa/riprendere/approvare questa stessa missione». Il comportamento attuale è intenzionalmente protettivo; l'eventuale delega deve essere esplicita e revocabile. |
| AG-07 / P1 UX | La schermata Agenti presenta quattro ruoli come card; il grafo/lista delle istanze è separato. Lo stato di autonomia è locale al client, default3 e reimpostato al cambio identità. | `web/app.ts:107`, `:2484`, `:2766`, `:3084`; `web/agents/team-view.ts:72`. | L'utente interpreta correttamente la schermata come un roster rigido. Mancano squadra versionata del progetto e distinzione evidente fra ruolo, istanze, coda, concorrenza e saturazione hardware. |
| AG-08 / P2 scala | Tutti i task del run sono contenuti nel medesimo record; aggiornamenti streaming salvano il run completo ogni 500ms per task. UI lista tutte le istanze e grafo con tre colonne per livello. | `src/contracts.ts:478`; `src/orchestration/agent-execution.ts:42`; `web/agents/team-view.ts:75`, `:196`, `:231`. | La resa/persistenza a 128 non è misurata. Rischio di grandi record ripetuti e grafi eccessivamente alti. È un rischio dedotto dalla struttura, non un degrado prestazionale già misurato. |
| AG-09 / P2 equità | Il scheduler prenota gruppi atomici e gestisce classi di priorità; manca una dimensione tenant/progetto nel waiter. Limite ammissione: 32 run globali, 4 per utente. | `src/scheduler.ts:17`, `:23`, `:44`; `src/orchestrator.ts:110`. | Il limite di run protegge il servizio, ma non dimostra equità tra team/progetti quando una missione genera molti task. Non moltiplicare 32×6 e presentarlo come prova di 192 worker. |
| AG-10 / P2 capacità | Tool HTTP: lettura/ricerca, query TS locale, scrittura, patch con hash, ricette. Nessun tool di collaborazione; pool solo due ruoli e massimo16 route inserite per ruolo. CLI native legate a target locali; Antigravity non è ammesso per letture arbitrarie del progetto. | `src/execution/index.ts:25`; `src/task-model-pool.ts:15`, `:25`, `:33`; `src/orchestration/agent-execution.ts:133`. | Non tutti i modelli/native harness offrono tutti i ruoli. Preservare capability dichiarata/verificata/ignota e mostrare il motivo, evitando un falso «qualsiasi modello fa tutto». |

Non ho identificato in questi probe una nuova regressione di blocco o autorizzazione. Le P1 sopra indicano requisiti di prodotto ancora incompleti. La RC5 può essere distribuita come incremento conservativo senza dichiarare chiuso l'harness definitivo.

## Prove eseguite ora

### Confini HTTP e parser — 21 casi, tutti passati

Script `qa/audit-rc5/agent-limits.ts`; report `release/evidence/rc5/live/agent-limits.json`.

- Parser reale: 1/8 task accettati; 9/128 respinti con `PLAN`.
- Ruoli: `coder`/`researcher` accettati; `designer`/`security-reviewer`/`reviewer` non pianificabili respinti con `PLAN`. Il revisore viene aggiunto dal controller, non dal planner.
- HTTP reale su listener loopback effimero: `maxParallel` e `maxIterations` omessi producono3; 1/6 accettati; 0/7/128 HTTP400 `INVALID`.
- Stato SQLite sintetico, nessun provider, nessun target, richieste di saluto deterministiche; zero chiamate inferenza. Stato temporaneo eliminato a fine prova.

### Esecuzione del DAG — 3 missioni, tutte completate

Script `qa/audit-rc5/agent-dispatch.ts`; report `release/evidence/rc5/live/agent-dispatch.json`.

| Fixture | Task del piano | Parallelismo impostato | Picco task osservato | Chiamate alla callback finta | Esito |
|---|---:|---:|---:|---:|---|
| Ricercatori indipendenti | 8 | default3 | 3 | 10 | succeeded |
| Ricercatori indipendenti | 8 | 6 | 6 | 10 | succeeded |
| Coder senza effetti | 4 | 6 | 1 | 6 | succeeded |

Queste missioni eseguono il coordinator reale e un verificatore che avvia un processo Node locale con uscita0; il modello è una callback deterministica e il suo lavoro attende50ms. Nessuna generazione, consumo account, switch GPU, SSH o scrittura su un repository reale. Il terzo scenario verifica la serializzazione del dispatcher per il ruolo writer: non certifica scritture concorrenti, perché quelle non sono ammesse. Non sono benchmark di throughput o valutazioni dei modelli.

Ripetizione:

```bash
/home/funboy/.local/node-v24.18.0-linux-x64/bin/node qa/audit-rc5/agent-limits.ts
/home/funboy/.local/node-v24.18.0-linux-x64/bin/node qa/audit-rc5/agent-dispatch.ts
```

## Evoluzione incrementale proposta

### Incremento A — squadra comprensibile e profili di progetto

Mantenere il contratto API RC5. Aggiungere entità/versione `TeamProfile` del progetto; vecchi `routes` si proiettano come profilo legacy senza alterare record storici. Ogni `RoleDefinition` ha ID, nome, istruzioni, classe esecutiva, pool modelli autorizzato, tool ammessi, limiti e riferimenti di policy. Distinguere il nome umano «Frontend» dalla classe di autorità `read`/`write`/`review`; un nuovo nome non concede permessi.

UI: nella scheda **Squadra del progetto** mostrare profili e pulsante **Aggiungi ruolo**. Nella missione mostrare **istanze** e contatori separati «12 pianificati · 3 attivi · 7 in coda · 2 conclusi». Esporre chiaramente «writer seriali» e causa del limite effettivo (budget/account/GPU/workspace). Salvare profilo e limiti nel coordinator per continuità Web–VSCode. La scelta modello resta unica; account e quote rimangono nelle connessioni/policy.

Accettazione: migrazione di un progetto RC5 identica; nuovo ruolo `Frontend` utilizzabile e riapribile in Web/VSCode; revoca del suo pool prima del dispatch impedisce invio; un ruolo chiamato «admin» non acquisisce privilegi. Mappa/task detail mostrano ID ruolo/versione e policy effettiva del run.

### Incremento B — capacità di molti task con limiti verificabili

Separare numero totale di task ammessi, numero pronti e numero attivi. Introdurre una queue durevole del team e limiti configurati dall'operatore: totale per run, profondità delegazione, task attivi per utente/progetto, chiamate/output/costo massimo, scadenza. Continuare a usare scheduler delle risorse e ledger quota RC4; non crearne uno concorrente.

Un task proposto dal planner viene ammesso in transazione sotto il budget della missione. Le riserve padre/figlio non possono duplicare credito; una cancellazione prima del dispatch libera solo il non inviato. Permessi efficaci = intersezione autorità corrente, progetto, profilo catturato, scope del task e concessione della missione. La review e il deploy restano gate del controller.

Introdurre prove con 8,32,128 task **logici**; capacità attiva configurabile e inferenze simulate inizialmente. Il target128 deve riportare risorse/client/carico e misure. Non promettere128 inferenze hardware simultanee: risorse fisiche e quote ne determinano il parallelismo utile.

Accettazione: run da128 task completato entro budget dichiarato; task129 respinto o messo in coda secondo policy esplicita; massimo attivo mai superato; due operatori/progetti ottengono progresso; saturazione di Strix non blocca CUDA disgiunta; stop/restart, callback tardive, account revocato, quota esaurita, double-click e replay messaggi non causano nuovo effetto. Misurare RAM, CPU, latenza API/SSE, dimensione DB e tempo di risposta del controllo pausa/cancel, separando queue/load/generation/tool.

### Incremento C — delegazione e comunicazione osservabili

Aggiungere `parentTaskId`, revisione del piano, motivo della delega e riferimenti alle evidenze. Strumenti espliciti `delegate_task`, `inspect_task`, `send_task_message`, `cancel_task` passano sempre dal coordinator. Le richieste hanno chiavi idempotenti, actor/task ID e scope; i messaggi hanno mittente, destinatario, timestamp, riferimenti e ack. Vietare cicli di dipendenza, profondità oltre policy, escalation e accesso a progetti estranei. Il primario può ampliare/ripianificare solo la parte non inviata; tentativi/evidenze già prodotti rimangono immutabili.

UI: task detail con «Incarico / Discussione / Strumenti / Diff / Prove / Routing», filtrabili anche per discendenti. Le decisioni e il reasoning effettivamente esposto dal provider possono essere mostrati con provenienza; non inventare ragionamenti interni o dialoghi mai avvenuti.

Accettazione: due sottogruppi con ruoli diversi; richiesta chiarimento conservata dopo restart; sterzata di un ramo non cancella il fratello; la cancellazione discendente attende conferma della fine dell'esecutore oppure mette la risorsa in quarantena. Nessuna promessa exactly-once per comandi arbitrari.

### Incremento D — coding parallelo soltanto con integrazione

Aggiungere worktree per task writer, basati su commit immutabile e scope esplicito; serializzare la creazione sul repository Git e il successivo passo di integrazione. Il candidato comune nasce da commit/patch dei task, registra conflitti e diff, poi ripete review e test sulla combinazione. Una prova positiva sui figli non verifica la combinazione. SSH richiede una implementazione equivalente nel runner, con identità macchina e journal condivisi, prima di dichiarare parità con locale.

Accettazione: due writer su file disgiunti integrati e testati; due writer sullo stesso file producono conflitto controllato; base cambiata rifiutata; nessun push/merge implicito; guasto di un writer mantiene la sua quarantena; la consegna finale identifica esattamente i byte integrati.

### Incremento E — collaborazione di team e UX a128

Aggiungere grant espliciti `view_run`, `steer_run`, `approve_step`, `release_candidate` per utenti del progetto, con scadenza/revoca/audit, conservando la privacy delle conversazioni come default. L'aggiunta developer non deve divulgare segreti o automaticamente autorizzare release. Gestire due comandi concorrenti tramite revisioni del run e conflitto visibile.

Paginare/virtualizzare liste e caricare dettaglio/log on demand. Grafo con gruppi espandibili per ruolo/sottosquadra/ramo e una modalità elenco accessibile: tre colonne con128 nodi non è una UX finale. Preservare selezione/bozza/focus e usare eventi reali. Eseguire browser e workbench/Remote SSH reali a320/480px, zoom200%, tastiera e reduced motion; testare128 istanze, non soltanto128 card statiche.

Accettazione: Funboy e Cooper possono collaborare sul medesimo run solo con grant esplicito; viewer consulta senza effetti; revoca interrompe nuovi dispatch e stream; steering conflittuale richiede nuova revisione; titolo completo, stato esatto e dettaglio della selezione restano leggibili durante output simultanei.

## Definizione di completamento pertinente a questo audit

Il requisito è chiuso quando un progetto ha una squadra versionata con più di tre ruoli definiti dal team, può assegnare task a modelli autorizzati senza scegliere manualmente l'account, mostra le istanze e le comunicazioni reali, controlla quote/budget/risorse per tutti i figli, conserva steering e provenienza dopo guasto, e consegna un candidato integrato/revisionato/testato verificabile. Il target128 richiede una prova di carico descritta e ripetibile; la qualifica del cluster e dei provider reali rimane distinta dalle fixture.

L'architettura esistente non va sostituita: contratti additivi, coordinator unico, TypeScript, SQLite, lease e journal attuali, API retrocompatibili, bundle Web/VSCode unico. È coerente con il piano prodotto già scritto (`docs/PIANO-PRODOTTO-1.0.md:154` e `:156`) e chiude una distanza ancora reale fra quel piano e la RC5.
