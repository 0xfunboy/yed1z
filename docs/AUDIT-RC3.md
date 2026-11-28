# Audit e revisione 1.0.0-rc.3

**28 novembre 2026 · base effettiva: `StrixHaloCluGateway-main_4.zip`.**

SHA-256 della base:
`902f28fb9f160a5fc9de5ee1b19c2bf9b579e47ab7c4b45775e3f7864e5565ac`.

## Esito

Il progetto è avanzato rispetto alla RC1 e alla prima proposta RC2. La base
ricevuta contiene un coordinator distribuito, account delegabili, selezione dei
modelli per task, Journey del team, workspace personali e Git, notifiche di
consegna, facciate Chat Completions/Responses, cockpit e client VS Code condiviso.
Queste funzioni sono state conservate. La RC3 interviene sui difetti osservati
nei loro confini: selezione, attesa, cambio modello, revoca, approvazione,
verifica del codice e interazione mentre arrivano eventi.

**Il risultato è un candidato migliorato e verificabile. Non è dimostrata
l'ottimalità del coding agent né della politica economica sui vostri carichi.**
Restano un registro transazionale del credito, una politica di residenza dei
modelli, valutazioni sui task del team e una gestione esplicita delle dipendenze
tra RC. Il codice locale non può attestare quali ingressi controllino oggi i
vostri engine o quali credenziali siano effettivamente autenticate.

La confezione contiene sorgenti completi, bundle, VSIX, prove, patch e storia
Git. [Handoff RC3](HANDOFF-RC3.md) descrive aggiornamento, rollback e collaudo.
I risultati esatti sono in [VERIFICA-RC3](VERIFICA-RC3.md).

## Base e metodo

L'input contiene **327 file**, compresi **41 documenti Markdown**, e dichiara
`1.0.0-rc.2` per il coordinator e `1.0.0-rc.2.5` per l'estensione. Il solo nome
RC2 non identifica quindi tutte le variazioni del checkout. La revisione usa
esattamente questo ZIP, senza recuperare una copia precedente del prodotto.

Sono stati letti i documenti del prodotto, i contratti, gli handoff, il piano
P1–P9, le guide operative, le note di licenza e i sei JSON di evidenze operative.
La revisione del codice è stata suddivisa fra orchestrazione/contesto,
routing/adapter e UX/VS Code, con verifica trasversale dei cambi. L'inventario
delle fonti documentali e i loro hash accompagnano le evidenze della confezione.

La baseline è stata estratta separatamente. Il suo `npm run check` ha superato
TypeScript e contato **468 test: 462 passati e 6 falliti**. Cinque fallimenti
derivano dall'enumerazione delle interfacce di rete negata dal sistema ospite;
il sesto coinvolge primitive Linux richieste dall'isolamento Antigravity.
Poiché `check` si interrompe al fallimento dei test, questa esecuzione **non
certifica la build della baseline**. La RC3 rende la gestione della topologia
robusta senza assumere che un alias sconosciuto sia un host distinto, e rende
esplicito il prerequisito mancante dell'isolamento senza eseguire una CLI libera.

Sono state aggiunte anche prove su comportamenti che la suite ricevuta non
controllava. Tre regressioni di routing e tre di orchestrazione falliscono sul
codice originale e passano sul candidato; un controllo positivo della build
passa su entrambi. I test usano realmente HTTP, SQLite, filesystem e processi
temporanei. Le risposte di inferenza sono fixture, non generazioni commerciali.

## Difetti corretti nel candidato

| ID | Evidenza e impatto | Correzione | Prova principale |
|---|---|---|---|
| R01 | Saldo esaurito e riserva erano vincolanti solo nella rotazione `same-model`; account fisso e Auto esplicito potevano superarli. | Ammissibilità uniforme prima dell'ordinamento, per tutte le strategie. | `routing.test.ts`, `account-routing-policy.test.ts` |
| R02 | Saldi con data invalida/futura potevano essere preferiti in Auto. | Confronto soltanto di osservazioni fresche e con unità comparabili; ignoto non diventa disponibilità. | `routing.test.ts` |
| R03 | Una risposta concorrente riuscita poteva cancellare il cooldown di una 429. | Cooldown attivo non abbreviato e misure vecchie non sostitutive delle nuove. | `routing.test.ts` |
| R04 | Adapter/bridge perdevano contatori token e reset distinti. | Parser comune, richieste/token/token di progetto separati, conservati anche su errore e nel bridge. | `adapters-http.test.ts`, `node-bridge.test.ts` |
| R05 | Il planner sceglieva fra nomi e chiavi, senza le proprietà operative già disponibili. | Menu dei soli modelli autorizzati con capacità, contesto, disponibilità, provenienza quota e stime fresche. Nessun segreto o account ID nel menu. | `task-model-facts.test.ts`, `interaction.test.ts` |
| R06 | Una prova di connessione poteva restare valida dopo variazioni di runtime, profilo o modello. | Fingerprint del contratto effettivo e invalidazione al nuovo login nativo. | `connection-health.test.ts` |
| R07 | Un modello aggiunto di nuovo manualmente poteva restare bloccato dal vecchio `missing`. | La dichiarazione esplicita torna `unverified`; l'archiviazione volontaria resta rispettata. | `connections.test.ts` |
| C01 | Con contesto misto, un'istruzione vecchia integrale poteva seguire una correzione nuova estratta. | Un'unica sequenza cronologica per turni integrali ed estratti; richiesta attuale ultima. | `orchestration-audit.test.ts` |
| C02 | Una memoria ritirata durante la coda GPU poteva raggiungere il provider. | Accesso, stato, revisione e digest ricontrollati prima di manifest, inferenza e tool. Il caso negativo osserva zero chiamate. | `orchestration-audit.test.ts` |
| C03 | Un log esteso poteva esaurire la finestra al giro tool successivo. | Riserva per output e schemi; riduzione dichiarata delle osservazioni verbose, con ID, hash e omissioni. Intenti, argomenti e coppie call/result rimangono. | `orchestration-audit.test.ts` |
| C04 | La facciata tagliava silenziosamente lo storico oltre 200 messaggi. | Fino a 2.048 messaggi preservati; oltre, errore 413 prima dell'inferenza. Restano i limiti di byte e contesto. | `chat-wire.test.ts` |
| E01 | Su workspace condiviso la verifica poteva cambiare i sorgenti già revisionati e dichiarare successo. | Controllo del digest sorgenti per ogni workspace; build generate ammesse, mutazione sorgenti rifiutata. | `orchestration-audit.test.ts` |
| E02 | Il trasporto SSH non riconfermava l'autorità dopo l'attesa dell'approvazione. | `assertWritable` prima di inviare il consenso al runner. Ritiro nel frattempo impedisce la scrittura. | `execution.test.ts`, runner reale via trasporto locale |
| E03 | `networkInterfaces()` negato provocava errori 500 anche su workspace locali. | Identità locale nota disponibile; alias ambigui senza identità fisica bloccati con diagnosi `TOPOLOGY_UNVERIFIED`. | `host-identity.test.ts`, `project-workspaces.test.ts`, `workspace-git.test.ts` |
| U01 | Scegliere un modello cancellava policy, alternative, costo e soglie. | Picker conserva le regole e consente di cambiarle esplicitamente. Campi vuoti inviano reset; override parziali ereditano i campi omessi. Un'unica policy determina anche la selezione iniziale della conversazione. | `web.acceptance.test.ts`, `request-policy.test.ts`, `routing-start.test.ts` |
| U02 | Ogni delta ricostruiva tutta la cronologia visibile. | Riconciliazione per messaggio; dettagli, focus e selezione dei turni invariati restano. | `web.acceptance.test.ts`, smoke Chromium/SSE |
| U03 | Il nuovo pannello Git acquisiva PAT nel webview VS Code. | Prompt protetto nell'host, trasporto diretto al server, conservazione/sostituzione/rimozione esplicite. | `vscode-host.test.ts`, `workspace-git-ui.test.ts` |
| U04 | Il dettaglio poteva mostrare la cartella di progetto al posto del worktree della missione. | Mostra cartella effettiva, base/candidato e stima di routing registrata. | `web.acceptance.test.ts` |
| U05 | Chiusura modale poteva riprendere il focus dopo una nuova interazione; alcuni nomi accessibili divergevano dal testo. | Ripristino condizionato del focus e nomi/descrizioni coerenti nei controlli verificati. | Smoke Chromium, controlli DOM e accessibilità automatica |
| D01 | API, ricetta deploy di esempio e istruzioni native contenevano descrizioni contraddittorie. | Contratti correnti riallineati; documenti storici conservati e indicizzati come tali. | Diff documentazione, build del manuale |
| D02 | L'input citava prove in `release/` che non erano nello ZIP. | Questa consegna contiene i propri log e report effettivi, hash, patch e bundle. Le vecchie prove assenti restano non verificabili dall'input. | Inventario dell'input e manifest RC3 |

I primi tre finding R e i primi due C, insieme a E01, hanno riproduzione negativa
sulla baseline. Gli altri sono sostenuti dal confronto del codice e dalle
regressioni specifiche; non viene dichiarata una riproduzione precedente per
ogni riga della tabella.

## Quanto è vicino al piano originale

| Requisito | Stato del candidato | Cosa resta per chiuderlo nel vostro uso |
|---|---|---|
| Strix, CUDA e cloud distinti; GemRouter provider | Presente, preservato; gruppi prenotati insieme e lifecycle separato | Inventario degli ingressi reali, alias, bypass, cancellazione effettiva del calcolo |
| Conversazione indipendente dal modello/account | Presente con checkpoint, manifest e fonti; precedenza corretta | Valutare vincoli e correzioni su task reali, finestre diverse e runtime nativi |
| Aggiunta rapida provider/API/OAuth | Wizard e catalogo raggruppato; collegamento anche dal picker | Due identità reali per CLI, rinnovo, isolamento e capacità effettive |
| Quote, riserve, pool e account delegati | Vincoli uniformi; saldi/reset conservati e fallback HTTP pre-output | Registro transazionale per poche richieste residue e domini condivisi |
| Modello adatto al task e costo minimo | Pool per ruolo/task e metadati al planner; stime esplicite nel router | Corpus di valutazione della competenza, costo per esito accettato, politica adattiva |
| Modello occupato, coda, switch a freddo | Scheduler e ammissione/journal su nodi registrati | Garanzia fisica di unico dominio e gestione autonoma della residenza RAM/VRAM |
| Diagnostica economica mentre lavora un modello forte | Ricercatore separato e compattazione dei log | Misurare qualità del triage, delega semantica ed escalation; non ogni log è banale |
| Multiagente controllabile | DAG, dipendenze, pause/steer, incarichi e prove | Scrittori isolati per task e integrazione testata; co-controllo esplicito di una missione |
| RC parallele e modulo comune | Workspace/worktree e base/candidato identificati | Entità versione del modulo, pin per RC, impatto e prove d'integrazione della combinazione |
| Stessa identità su più chat/client | Thread e bozze con CAS; selezione e posizione persistenti | Stessa identità non identifica la persona fisica che ha autorizzato un'azione |
| Team su identità diverse | Membership, deleghe, Journey/estratti pubblicati e continuità personale | Revisione/consegna di team più completa, attribuzione per persona e scope di release |
| Memoria dei metodi di lavoro | Memorie approvate, revisioni, allegati, ricerca testuale/vettoriale | Valutazione retrieval, obsolescenza dei metodi, citazioni utili sul corpus reale |
| Web e VS Code coerenti con HUD | UI condivisa, interazioni corrette e rendering browser verificato | Prova nell'editor reale/Remote SSH, lettore di schermo e utilizzo quotidiano del team |
| Risposte semplici rapide | Percorso di servizio con zero inferenza e benchmark locale | Misure della rete pubblica e SLO del servizio effettivamente installato |
| Deploy legato a ciò che è testato | Snapshot artefatto, digest, approvazione, health/versione, rollback | Ricetta applicativa e canary reali, requisiti funzionali e di sicurezza del prodotto |
| Rifiuto cloud → locale | Lo stesso stato può essere ricompilato per una rotta locale ammessa | Non esiste un riconoscitore universale di rifiuti né replay automatico dopo output/effetti |

Il precedente problema del taglio a 24 messaggi è risolto nella base RC2; questa
revisione corregge l'ordine della rappresentazione estrattiva e il separato
taglio della facciata a 200. Quarantena, artefatti e protocollo di nodo sono
anch'essi già presenti: la RC3 li rafforza senza attribuirsi la loro introduzione.

## Qualità del coding harness

### Punti solidi da mantenere

Il coordinator applica autorizzazioni e risorse, mentre gli adapter gestiscono
protocolli e identità. Inferenza, workspace e destinazione di rilascio sono
distinti. I test esercitano effetti osservabili e casi negativi, non soltanto
il testo finale di un agente. La provenienza di fonti, commit, artefatti e prove
è già molto più utile di un handoff Markdown non collegato all'esecuzione.

L'applicazione resta TypeScript. Il Python legacy incluso conserva il suo
ruolo di compatibilità; non sono introdotti nuovi servizi applicativi in un
altro linguaggio o un secondo coordinator. Nessuna dipendenza runtime nuova.

### Limiti da trattare come requisiti di qualità

**La review testuale non è un'ispezione indipendente del codice.** Le rotte
senza tool possono revisionare i rapporti forniti. Per modifiche critiche è
necessario un profilo che richieda lettura del diff/sorgente, evidenze e verifiche
configurate. Un booleano `approved` del modello non dimostra questa lettura.

**Il set di tool di coding è ancora essenziale.** Il percorso HTTP espone
list/read/search/write e ricette. Non ho trovato un servizio LSP del coordinator
né un tool di patch strutturata: `write_file` riscrive testo intero con hash.
Su repository ampi, simboli, riferimenti, diagnostica incrementale e patch con
precondizioni possono risparmiare token e ridurre errori. Le capacità proprie
di Codex/Antigravity non vanno attribuite automaticamente al percorso HTTP.

**Il budget migliora la continuità, non garantisce comprensione perfetta.**
Gli estratti dei tool dichiarano le omissioni; il codice non sa se la riga
omessa fosse quella decisiva. Il modello deve poter leggere intervalli mirati.
La prova del log supera 90.000 caratteri, ma le evidenze durevoli mantengono il
limite di 64.000 caratteri: hash e indicatore rendono esplicita questa differenza.
Il conteggio token è stimato e non sostituisce i tokenizer dei diversi modelli.

**Il debito di manutenzione è concentrato.** Orchestratore, server e app Web
sono file estesi che combinano più responsabilità. La prossima estrazione
dovrebbe separare l'ammissione, il giro inferenza/tool, le transizioni di run e
le viste UI mantenendo gli stessi contratti e prove. Un grande rifacimento
contemporaneo a quote e stato renderebbe più difficile attribuire regressioni.

**La scala va misurata.** Run ed evidenze sono paginati; il bootstrap delle
conversazioni carica ancora molto storico e alcuni percorsi filtrano dati dopo
la lettura. Una chat con decine di migliaia di turni e molti colleghi merita
query per proprietario/progetto e caricamento progressivo dei messaggi, senza
troncare il contesto a insaputa dell'utente.

## Le tre ottimizzazioni che contano di più ora

### 1. Prenotare il credito oltre alle risorse fisiche

`remainingRequests:1` con `maxConcurrent:4` può ancora ammettere più richieste
prima che arrivino nuovi header, anche senza client esterni. Limitare solo il
numero simultaneo al saldo sarebbe incompleto: al rilascio si riutilizzerebbe
un saldo vecchio. Serve un registro per account/dominio/finestra, con identità
del tentativo, prenotazione, dispatch, cancellazione prima dell'invio e
riconciliazione delle osservazioni fuori ordine. Il consumo stimato e quello
osservato devono restare distinti. Il provider resta autorevole sul traffico
fuori dal dominio yed1z. [Contratto e limiti](RC3-ROUTING.md).

### 2. Minimizzare il costo per una consegna accettata

Un prezzo basso per token non dimostra un costo basso per il lavoro. La misura
utile include tentativi, riparazioni, verifiche, attesa, caricamento e successo
sul candidato. Per Eliza/AIR3/Polar partirei da casi reali: diagnostica,
correzione locale, modifica C delicata, refactor fra moduli e aggiornamento di
una dipendenza condivisa. Ogni esito deve riferirsi al diff e ai test attesi,
con più ripetizioni e confronto con una politica fissa.

Solo dopo queste misure introdurrei escalation adattiva e residenza dei
modelli: favorire il modello già carico quando soddisfa qualità e scadenza;
accodare con equità; scaricare embedding/visione solo quando non hanno lease,
le priorità lo permettono e il risparmio supera costo/tempo di ricaricamento.
Nessuna cache o consumo di un altro collega va inferito dal solo nome modello.

### 3. Fare delle RC e dei moduli oggetti del prodotto

Una consegna dovrebbe identificare `RC + commit base + versioni moduli +
commit candidato + verifiche + artefatto`. Se un agente cambia il modulo comune,
le RC dipendenti devono vedere quale versione possono adottare e quali test
di integrazione mancano. Il successo dei test sulla RC di un collega non
certifica automaticamente l'altra. Questa vista è più utile di un grafo di
agenti privo delle versioni del codice a cui stanno lavorando.

## Confronto con riferimenti esterni

Sono state usate fonti primarie, consultate il 28 novembre 2026:

- [LiteLLM, strategie](https://docs.litellm.ai/docs/router/learn/strategies):
  separare filtri di ammissibilità dalla strategia e la scelta del gruppo modello
  dalla scelta della sua istanza. La RC3 mantiene la decisione nel coordinator.
- [OpenAI, rate limits](https://developers.openai.com/api/docs/guides/rate-limits):
  richieste, token, token di progetto, reset e `Retry-After` sono informazioni
  diverse. Sono conservate senza dedurre quote OAuth non esposte.
- [Anthropic, context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents):
  selezione del contesto, riduzione delle osservazioni ridondanti e continuità
  devono essere valutate su tracce complesse. Qui la riduzione è estrattiva e
  dichiarata; non si importa la loro implementazione.
- [LangGraph, persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence):
  checkpoint del thread e conoscenza condivisa hanno ambiti differenti. La
  revisione preserva questa distinzione nel database esistente.
- [LangGraph, fault tolerance](https://github.com/langchain-ai/docs/blob/main/src/oss/langgraph/fault-tolerance.mdx):
  persistenza e retry non rendono automaticamente esattamente-unico un effetto
  esterno. Journal, ricevute e riconciliazione restano necessari.

I riferimenti motivano scelte di design; non sono prove del funzionamento di
yed1z. Non sono stati incorporati altri framework o cambiati i termini di
licenza. Il progetto conserva la licenza source-available non commerciale e
le attribuzioni delle eccezioni vendor.

## Perimetro della verifica e prossimo rilascio

Nessun account commerciale, nodo Strix, RTX 3090, servizio systemd, tunnel,
firewall o progetto di produzione è stato modificato o collaudato in questa
sessione. Le evidenze operative ricevute restano documenti storici con le loro
date. Il nuovo pacchetto distingue espressamente quelle informazioni dalle
prove ripetute qui.

La proposta per il ciclo successivo, con criteri eseguibili e consegne, è in
[PROSSIMO-CICLO-RC4](PROSSIMO-CICLO-RC4.md). Il primo gate è il canary del team:
due persone, due RC, stesso modulo, account distinti/delegati, contesa Dual
Strix e CUDA indipendente, perdita di connessione e rilascio della versione
attesa. Il risultato va misurato nel sistema che userete ogni giorno.
