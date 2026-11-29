# Audit del prodotto e rollout RC5 — 29 novembre 2026

**La RC5 è online. L'harness definitivo descritto dal team è ancora incompleto.** Il gateway, il coordinator, i client e i controlli di esecuzione costituiscono una base operativa; l'audit trova limiti funzionali e difetti riprodotti che impediscono di dichiarare chiusi squadra dinamica, collaborazione e UX enterprise.

Il riferimento è `main` a `2b05ccf478c0b15fa9053823c8ba3dc453ea93ca`, runtime `44adf1bd51bb26e6a778a370bfbe3218b8aaf046f64f34354e2c66e6b169a2fd`. [Installazione effettiva, link e rollback](ROLLOUT-RC5.md). [Audit specialistico degli agenti e riferimenti al codice](RC5-AUDIT-AGENTI.md). Le prove sono in [release/evidence/rc5/live](../release/evidence/rc5/live/).

## 1. Intento e criterio di completamento

Un utente sceglie un workspace e un progetto personale o condiviso, sceglie il modello dell'orchestratore e invia una domanda o un piano. Il coordinator seleziona gli account autorizzati secondo quota e policy, assegna lavoro a una squadra definita dal progetto, rende visibili decisioni, comunicazioni, tool, diff e prove, conserva il lavoro attraverso guasti e cambi modello, quindi consegna un artefatto verificabile. Un collega autorizzato può partecipare e assumere il controllo previsto dal proprio ruolo. Web e VS Code mostrano gli stessi dati e permettono di continuare il lavoro. Il monitor hardware e l'API pubblica restano parte del prodotto.

Il numero di agenti logici e quello delle inferenze simultanee sono dimensioni diverse. **128 è il target richiesto da qualificare**, con ruoli, budget, risorse e condizioni dichiarate. Non è una capacità attuale di yed1z né una misura verificata di un altro prodotto. Quota, GPU, permessi e isolamento stabiliscono quanti task possono essere attivi insieme.

```mermaid
flowchart LR
  U[Identità personale] --> W[Workspace locale o SSH]
  W --> P[Progetto condiviso e squadra versionata]
  P --> C[Conversazioni e Journey]
  C --> O[Orchestratore scelto]
  O --> Q[Coda durevole e budget della missione]
  Q --> A[Agenti con ruolo e scope]
  A --> R[Router modello e account autorizzato]
  A --> I[Integrazione del candidato]
  I --> V[Review e test sulla combinazione]
  V --> D[Artefatto e approvazione]
  D --> H[Deploy, health e rollback attestati]
  H --> N[Notifica e feedback del team]
```

Questo diagramma descrive il prodotto da completare. Squadra versionata, delegazione runtime, isolamento per ogni writer e controllo condiviso del run sono ancora lavori aperti.

## 2. Metodo e prove effettive

Letti AGENTS.md, piano prodotto, contratti, audit e handoff RC5; conservati sorgenti e storia integrati. L'audit combina lettura del codice, fixture con HTTP/SQLite/processi reali, browser reale, runner SSH sui due nodi e inferenza reale. Non sono stati aperti nuovi consensi OAuth, revocati utenti reali, cambiati motori o chiusi ingressi LAN durante queste prove.

| Prova | Esito e confine |
|---|---|
| Qualifica prima del rollout | 588/588 test, architettura, typecheck, build, smoke e packaging; ripetuta su Node 24.18 e 24.22.3. |
| Browser/editor prima del rollout | 42 scenari Chromium, 22 viste axe senza violazioni rilevate, 10 scenari nel workbench Microsoft 1.146. Non certificano tutti i flussi quotidiani. |
| Migrazione | 227 invarianti sintetiche; canary offline sul backup completo reale; al cutover 141 record canonici identici, 13 account, 2 progetti e 3 conversazioni preservati. |
| Runner Strix02/CUDA | 19 proprietà per nodo: ricevute, patch con hash, revoca, interruzione del solo runner temporaneo, quarantena, riconciliazione, hardlink e UTF-8. Nessuna operazione incerta residua. |
| Domini pubblici | Versione/digest corretti su entrambi; home, Control Room, asset JS e preset Copilot identici al candidato. |
| API locali esposte pubblicamente | Qwen Dual Strix, GLM standard e abliterato: tre risposte con marker atteso. GLM supera anche la prova echo-tool. |
| Account nativi reali | Hydrogen risponde su tre profili Antigravity; Codex risponde sul principale. Il secondo Codex resta senza login. |
| GemRouter Hydrogen | Catalogo presente; prima chat verificata, prova tool rifiutata, seconda chat in timeout. Vedere sotto. |
| Agenti, fixture | 21 casi parser/API e 3 missioni con inferenza simulata confermano ruoli/limiti e picchi 3/6 ricercatori, 1 coder. |
| Storico e readiness, fixture | Riprodotti i difetti del tetto 250 e della prova tool che invalida una chat già verificata. |
| Browser dopo il rollout | Tooltip, picker raggruppato, manuale e sensori verificati su dati reali; trovati tooltip che blocca il menu e azioni account fuori card/viewport. |
| Verticale con Qwen reale | Due esecuzioni, **una completa su due**. La prima fallisce sul piano del secondo candidato; la seconda verifica codice, review, diff, test, viewer, deploy e rollback. |

La verticale usa due operatori e un viewer creati nello stato isolato, due repository e un'app HTTP temporanea. Le missioni A/B sono **sequenziali**. Nel primo tentativo RC A arriva al deploy; RC B termina con `PLAN` / «Task del piano non valido». La ripetizione identica completa due candidati, impedisce al viewer di pubblicare, rifiuta un artefatto alterato anche con health 200 e attesta il digest precedente dopo rollback. Non è una prova di carico, né la verticale concorrente C5 sui progetti reali. I due risultati restano entrambi nel dossier.

## 3. Finding da chiudere

Le priorità seguenti distinguono difetti riprodotti, requisiti assenti e rischi non ancora misurati. I limiti intenzionali che proteggono scritture e autorizzazioni non vanno rimossi senza sostituzione verificata.

| ID | Priorità e tipo | Evidenza e conseguenza | Chiusura richiesta |
|---|---|---|---|
| UX-01 | P1, difetto live | Il tooltip del titolo si posiziona sopra «⋯» e riceve i pointer event. Chromium non riesce a cliccare il menu dopo hover. `web/conversation-history.ts:68`, `web/style.css:4751`. | Posizionamento rispetto alla riga completa, controlli sempre raggiungibili, tooltip leggibile con tastiera. Probe browser hover→menu→annulla/elimina, mobile e zoom. |
| UX-02 | P1, difetto fixture | Con 300 conversazioni vengono caricati solo 250 metadati. «Carica altre» rimane visibile ma 250→250; ricerca locale ignora i titoli esclusi. I dati esistono ancora per ID. `src/chat-archive.ts:18`, `web/app.ts:270`. | Paginazione per cursore e ricerca autorizzata lato server; ordine stabile durante nuovi eventi, nessun duplicato/omissione, migliaia di chat su Web/VS Code. |
| UX-03 | P1, difetto live | In Account e connessioni a 1440 px le azioni superano le card; tre pulsanti Accesso arrivano oltre il viewport. `web/style.css:1597`. | Layout delle azioni adattivo con wrap e priorità, nessun controllo coperto o fuori schermo su desktop, pannello stretto e zoom. |
| CON-01 | P1, difetto live+fixture | Una prova chat riuscita diventa `failed` quando il provider rifiuta la richiesta separata con tool. Con capacità iniziali ignote si perde anche la capacità chat effettiva. `src/server/routes/connections.ts:99`, `src/connection-health.ts:62`. | Esiti separati per capacità e provenienza. Un rifiuto specifico dei tool non cancella la prova chat; errori generali/auth devono restare rappresentati correttamente. |
| ORCH-01 | P1, affidabilità live | La prima verticale fallisce su output strutturato Qwen non valido; la seconda riesce. Un piano di una modifica semplice richiede più chiamate di riparazione. | Conservare diagnosi/payload del piano rifiutato, riparazione limitata prima degli effetti, escalation autorizzata con budget e prove. Non aggirare lo schema o ripetere writer già conclusi. Misurare successo e costo su più task. |
| TEAM-01 | P1, requisito assente | Quattro slot di configurazione fissi; il planner può creare solo coder/ricercatori e al massimo 8 task. API parallelismo 1–6, default 3; budget 48 chiamate/64k output/60 minuti. | Profili di ruolo di progetto, istanze persistenti, coda e budget gerarchico. Qualificare 8→32→128 task logici. Dettaglio [audit agenti](RC5-AUDIT-AGENTI.md). |
| TEAM-02 | P1, requisito parziale | Journey condiviso e handoff esistono; conversazioni, steering e approvazioni del run restano prevalentemente del titolare. | Grant espliciti di consultazione/controllo/approvazione con attribuzione, revoca e gestione di comandi concorrenti. Aggiungere developer non deve concedere implicitamente deploy. |
| TEAM-03 | P1, isolamento mancante per concorrenza | Worktree per missione, writer seriali, nessuna delega/mailbox runtime. Un aumento del parallelismo non rende sicuri writer simultanei. | Worktree per writer e integrazione controllata, review e test sul candidato comune, gerarchia task e messaggi durevoli. Preservare writer seriali fino al superamento dei gate. |
| SSH-01 | P1, requisito parziale | Target SSH funzionano per probe e runner; Git multiaccount e worktree gestiti sono limitati ai workspace locali. | Parità Git sul runner con profili per utente/host, host key e autorizzazione per operazione; fork/clone/sync/worktree/push con ricevute. Un probe SSH non è un terminale Web completo. |
| REL-01 | P1, configurazione incompleta | I tre target reali non hanno ricette deploy applicative configurate. La verticale usa una ricetta temporanea. | Onboarding di un target applicativo reale con verifica, build, snapshot, health/versione e rollback; test con il suo proprietario e dati canary. |
| INF-01 | P1, dominio non qualificato | Ingressi grezzi dei motori e client LAN possono aggirare l'ammissione. Le cinque policy di residenza reali restano `observe`. | Inventario completo, migrazione dei client e chiusura dei bypass prima di `guarded`/eviction autonoma. Non interrompere Cooper o chiamanti legacy per fare apparire il dominio esclusivo. |
| ROUTE-01 | P1, qualificazione e prodotto | Quote/ledger e rotazione same-model esistono. Mancano seconda identità Codex autenticata, affidabilità strumenti GemRouter e una policy generale misurata di escalation per esito. | Gate per account e capacità reali, corpus del team con oracoli indipendenti, costo per consegna accettata. Preferenze Astra/Sol/Hydrogen/locali restano policy dichiarate da confrontare con misure. |
| SCALE-01 | P2, rischio da misurare | Task nel record run, aggiornamenti frequenti dell'intero record, grafo non virtualizzato; nessuna equità per progetto dimostrata a 128. | Stato per task/eventi paginati, limiti per utente/progetto, carico concorrente, memoria/DB/latenza pausa/SSE misurati, grafo raggruppabile e lista accessibile. |
| NOTIFY-01 | P2, requisito parziale | Notifiche persistenti in-app per missioni verificate con file; nessuna integrazione Telegram/WebPush. | Sottoscrizioni personali esplicite, deduplicazione per digest, accesso ricontrollato, link al dossier. Non inviare messaggi esterni senza configurazione/consenso del titolare. |
| MOBILE-01 | P2, requisito assente | UI Web stretta e proposta di app mobile; nessuna app remota completa o terminale SSH mobile consegnato. | Prima controllo remoto responsive con sessioni/revoca/approvazioni; eventuale PWA/app e terminale come capacità amministrativa distinta, con audit. |
| HW-01 | P2, fonte di telemetria parziale | Gli RPM dei due Strix sono visibili ma derivati dalla curva termica storica, con provenienza nel tooltip. Non sono una lettura del tachimetro. NVMe e SCLK risultano misurati. `src/hardware-observations.ts:40`. | Qualificare una lettura EC/hwmon se resa disponibile dall'hardware; mantenere separate misura, derivazione e ultimo campione. Rimuovere un'etichetta non aggiunge una misura fisica. |

Questi finding restano aperti nel runtime RC5 distribuito. Il presente incremento pubblica prove e piano; non dichiara implementati ruoli dinamici o corretti i difetti osservati.

## 4. Matrice degli intenti del team

| Intento | Stato osservato RC5 | Prova o lavoro residuo |
|---|---|---|
| Dashboard hardware conservata sulla home | Operativa, fonti distinte | Browser pubblico RC5: RPM Strix derivati dalla curva, NVMe/SCLK misurati, RTT e ultimo campione presenti; API e harness nello stesso monitor. Vedere HW-01. |
| Compatibilità client Qwen/DeepSeek/GLM | Conservata | Catalogo/alias pubblici e preset Copilot; generazione ripetuta oggi Qwen/GLM. DeepSeek/Qwen CUDA non caricati in questo rollout, prove precedenti attribuite alla RC4. |
| GLM 128k e variante abliterata | Configurati | Finestre e alias conservati; precedente canary 128k storico. Oggi chat su entrambe le varianti e echo-tool sulla standard. |
| Tutte le fonti e account separati | Parziale ma operativa | 13 account; tre ACP e un Codex autenticati provati. Hydrogen presente sia API sia ACP. Capacità e login mancanti non vanno inventati. |
| Picker modello unico, account automatico | Presente | Browser mostra 17 gruppi, Hydrogen con 4 account, Opus/Sonnet con 3. Tag SOTA/FAST/LOCAL/NSFW; politiche account nelle impostazioni. I badge sono classificazione del prodotto, non benchmark di qualità. |
| Quota-aware e domini condivisi | Implementato, qualifica parziale | Ledger/prenotazioni/cooldown testati. Le quote native non esposte restano ignote; consumi fuori gateway non sono osservabili automaticamente. |
| Workspace personale, progetto e developer | Presente | Radici dedicate, membri e Journey. Controllo condiviso del run e Git remoto ancora incompleti. |
| Chat semplice e missione con piano | Presenti | Chat native/API riuscite; verticale locale reale con primo fallimento e ripetizione completa. |
| Squadra estesa con ruoli del progetto | Mancante | Ruoli fissi e limiti misurati; piano sotto e audit dedicato. |
| Osservare task, diff, tool, discussione | Parziale | DAG, tentativi, strumenti, diff e prove esistono. Nessuna mailbox fra agenti; mostrare soltanto reasoning effettivamente esposto dal provider. |
| Steering, stop e recupero dopo guasto | Presenti entro i confini testati | Runner quarantena/reconcile live; pause/steering e autorizzazioni nella suite. La revoca non annulla effetti già inviati. |
| Consegna verificata scaricabile | Presente | Artefatti, distinte, letture di review, test e gate deploy; non tutti i target del team sono configurati per pubblicare applicazioni. |
| Artefatto immutabile e rollback | Provati in canary live | Alterazione e health 200 di versione errata respinti; digest ripristinato attestato. |
| Lungo contesto e cambio modello | Implementati | Checkpoint, manifest, omissioni, fonti e budget nella suite. Nuova verticale 60+ turni Web→VSCode→Web con account diversi resta da qualificare sul team. |
| Knowledge interna, ACL e revoca | Presente | Implementazione nel repo, fonti revisionate e scope. Qualità di retrieval/sintesi su corpus reale e scala resta da misurare. |
| UI condivisa Web/VSCode | Presente con difetti aperti | Stesso bundle, VSIX installato, workbench provato; tre difetti UX specifici trovati su dati reali. Desktop Remote SSH non certificato qui. |
| Manuale interattivo grafico | Presente | 31 argomenti e immagini caricate; deve evolvere con squadre dinamiche, Git remoto e co-controllo. La presenza della guida non compensa un controllo coperto. |
| Notifica di prodotto finito | Parziale | In-app condizionata a verifica e output; Telegram futuro. |
| Controllo SSH da Web/mobile | Parziale | Web seleziona e verifica target registrati e invia operazioni tramite runner. Git SSH, sessione terminale interattiva e app mobile richiedono lavoro esplicito. |
| Un solo main e consegna ordinata | Conservato | Main del repo `0xfunboy/yed1z`; runtime/consegne sotto `yed1z-lab`, test temporanei sotto `/tmp`, nessun nuovo checkout RC nella home. |

### P1–P9 del piano originale

| Area | Stato dopo rollout | Gate ancora aperto |
|---|---|---|
| P1 Continuità | Implementata e verificata in fixture/migrazione | Copertura semantica e verticale lunga con team/editor reali. |
| P2 Connessioni | Account reali riqualificati, catalogo aggiornato | Codex secondario, strumenti GemRouter e CON-01. |
| P3 Squadra | DAG e istanze funzionanti entro limiti | Ruoli dinamici, 128 task, delega, co-controllo, isolamento per writer. |
| P4 Contesa/routing | Scheduler, ledger e ricevute conservati | Tutto il dominio fisico, eviction reale, equità per progetto e costo per esito. |
| P5 Chat/metriche | Risposte reali e telemetria visibile | Campagna RC5 con carico/ripetizioni e tutti i tempi separati. |
| P6 UX/client | Web e workbench qualificati per i casi eseguiti | UX-01/02/03, Remote SSH, lettore di schermo e prova quotidiana del team. |
| P7 Produzione/recupero | Deploy/rollback canary riusciti nel secondo tentativo | Affidabilità planner, ricette app reali e verticale concorrente. |
| P8 Compatibilità/scala | Alias e API preservati | 128 task e carico API/team realistico; storico oltre 250. |
| P9 Consegna/upgrade | RC5 realmente installata, VSIX e runner allineati | Esercitazione operativa futura con scritture post-cutover e ripristino completo. |

## 5. Prestazioni e affidabilità osservate

Le tre richieste pubbliche non streaming hanno richiesto 6,870 s Qwen, 6,496 s GLM standard e 4,333 s GLM abliterato. **Un campione per modello**, stesso marker breve, inferenza realmente eseguita, 123–281 token di completamento riportati dal provider. Non sono p50/p95, né tempi al primo token; comprendono gateway, rete, attese e generazione, con altre prove contemporanee. Le chat native hanno richiesto circa 4–6 secondi, un campione per account.

GemRouter Hydrogen ha superato una prova chat in 44,169 s e fallito la seconda alla scadenza di circa 45 s; la prova tool è stata rifiutata in 0,144 s. Due chat e una prova strumenti non permettono una stima stabile dell'affidabilità. Nella verticale Qwen la ripetizione completa dura circa 145 s e usa 8 e 9 chiamate modello per le due missioni; il primo tentativo aveva usato 9 e 12 chiamate prima del fallimento. Questi risultati motivano una valutazione del costo per esito, senza attribuire una graduatoria generale ai modelli.

La campagna successiva deve registrare separatamente servizio, coda, caricamento, primo contenuto, generazione, tool, review e test. Percentili accompagnati da numerosità, modello, finestra, hardware, account, stato caldo/freddo e concorrenza. Il target 128 richiede misure anche di RAM, SQLite, payload SSE e risposta ai comandi pausa/cancel.

## 6. Piano fino al prodotto completo

Ogni incremento conserva TypeScript, coordinator autorevole, API compatibili e client comune. Le migrazioni sono additive e reversibili tramite backup qualificato; i vecchi run mantengono il proprio schema/versione e le proprie prove.

1. **Affidabilità quotidiana e UX.** Correggere UX-01/02/03 e CON-01 con regressioni positive/negative; conservare una diagnosi utile di ORCH-01 e aggiungere riparazione/escalation limitata prima di effetti. Passaggio di accettazione con funboy e Cooper: aprire chat vecchia, titolo, menu, eliminazione, login, cambio modello, ripresa e dossier. Nessun controllo fuori schermo a 320/480/1440 px e zoom 200%.
2. **Squadra definita dal progetto.** `TeamProfile` versionato e `RoleDefinition`: nome, istruzioni, classe esecutiva, pool modelli, tool, scope e budget. Profili iniziali architetto, ricerca, frontend, backend, QA, review, documentazione; modificabili dal team. I permessi sono l'intersezione dell'autorità corrente e degli scope, non il nome del ruolo. UI distinta per ruoli, istanze e attività.
3. **Molti task e delega controllata.** Queue durevole, `AgentInstance`/`parentTaskId`, versioni del piano, mailbox con riferimenti e ack, budget padre/figli atomici, limiti per utente/progetto. Riutilizzare ledger e ammissione esistenti. Accettazione 8/32/128 task logici, restart a metà, quota esaurita, revoca, callback tardiva, cancellazione di un ramo e progresso dell'altro. Nessun effetto nuovo da replay cieco.
4. **Team e codice parallelo.** Grant espliciti per vedere/steerare/approvare/rilasciare; conflitti di comandi risolti con versione del run. Worktree per writer, integrazione serializzata, conflitti visibili, review/test ripetuti sul candidato comune. Finché questi gate non passano, writer seriali. Estendere lo stesso contratto al runner SSH e ai profili Git personali.
5. **Infrastruttura e scelta economica.** Chiudere il dominio di ammissione con tutti i client censiti e migrazione compatibile; qualificare residenza/eviction su workload reali. Ampliare AIR3/Eliza/Polar con commit base e oracoli indipendenti. Confrontare policy fissa, costo e categoria/escalation. Una preferenza del team non diventa automaticamente evidenza di convenienza.
6. **Consegna e controllo remoto.** Wizard per ricette di verifica/deploy, target applicativo reale, notifiche personali e dossier; PWA/mobile dopo parità dei controlli essenziali. Sessioni SSH interattive come capacità separata con autorizzazioni e audit. Manuale aggiornato con schermate generate dal candidato effettivo.

Il gate finale unisce due operatori, viewer, due RC concorrenti e modulo comune, Strix occupato/CUDA indipendente, account in quota e account esaurito, 60+ turni con correzione, cambio modello e Web/VSCode, guasto/riconciliazione, integrazione, test, artefatto, approvazione, deploy, rollback e notifica. Si conserva ogni tentativo, compresi i fallimenti. Solo dopo questi esiti e la qualifica 128 si può dichiarare raggiunto il prodotto descritto.

## 7. Prove ripetibili e interpretazione

Le [fixture di audit](../qa/audit-rc5/README.md) non richiedono credenziali né cluster. Confermano i limiti correnti: un esito `passed` significa che la riproduzione è riuscita, non che il difetto sia stato risolto. La verticale live è descritta nel [rollout](ROLLOUT-RC5.md#come-verificare-dal-proprio-client) e usa risorse autorizzate con stato separato.

Le evidenze pubblicabili escludono chiavi, profili OAuth, stato completo e testo delle conversazioni del team. Screenshot diagnostici con dati interni restano nel workspace privato dell'audit. Il report non certifica pentest completo, assenza universale di bypass, qualità semantica di ogni modello o affidabilità a carichi non misurati.
