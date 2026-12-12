# RC6 — squadra versionata, delegazione e candidati integrati

## Obiettivo e confine

La RC6 aggiunge ruoli di progetto, un limite configurabile fino a 128 task logici,
delegazione e messaggi persistenti, riparazione limitata dei piani e writer locali
con worktree separati. Il coordinator conserva autorità, budget, permessi,
prenotazioni di inferenza, journal degli effetti e gate di revisione/verifica.

128 indica il numero massimo di incarichi ammessi nella missione, comprese le
deleghe e le nuove assegnazioni dei cicli di correzione. Non indica 128 modelli o
GPU attivi. Il limite degli agenti attivi è distinto (1–16); account, quote e
gruppi hardware possono ridurre ulteriormente il parallelismo. I writer isolati
hanno un limite separato e non superano quello totale.

## Contratti e organizzazione

- `src/team-contracts.ts`: contratti dati di ruolo, profilo, mailbox e integrazione.
- `src/team-profile.ts`: validazione, versioni, proiezione legacy e intersezione
  delle capacità correnti con quelle catturate dalla missione.
- `src/orchestration/structured-output.ts`: validazione del DAG, ID, ruoli e chiavi
  modello; nessuna autorizzazione ottenuta dal testo del planner.
- `src/orchestration/plan-repair.ts`: diagnostica persistente e tentativi limitati
  di riparazione della struttura del piano, prima di ammettere gli incarichi.
- `src/orchestration/team-runtime.ts`: delegazione, budget condiviso, paginazione,
  mailbox e strumenti di collaborazione del coordinator.
- `src/orchestration/task-dispatch.ts`: preparazione seriale dei checkout,
  esecuzione parallela e integrazione controllata.
- `src/execution/task-worktree.ts`: operazioni Git locali senza shell e senza
  importare il coordinator.

`AgentTask.role` rimane la classe esecutiva compatibile con i client precedenti.
`roleId`, `roleVersion` e `roleDefinition` identificano invece il ruolo di prodotto
e il profilo catturato. Un ruolo chiamato “admin” non ottiene autorità aggiuntiva.

## Profilo del progetto

L'apertura di un progetto RC5 restituisce una proiezione `source: legacy`, versione
0, dei ruoli researcher/coder e delle route correnti. Non riscrive il progetto né
le missioni storiche. La prima modifica esplicita crea una versione configurata;
ogni successivo aggiornamento richiede `expectedVersion` e conserva la revisione
precedente nell'archivio `team-profile-version`.

Ogni ruolo contiene nome, istruzioni, autorità `read`/`write`/`review`, pool di
modelli, strumenti ammessi, limite dei giri tool HTTP e facoltà di delega. Se il
pool è omesso, il coordinator eredita il modello pertinente del progetto e lo
valida. Non si possono inserire host, comandi arbitrari, percorsi del workspace,
ambienti CLI, account privati o autorizzazioni di rilascio.

Gli strumenti di un ruolo in lettura o review non comprendono scritture e
comandi. Il pool esclude provider non autorizzati all'orchestrazione. I modelli
nativi richiedono un target locale; i ruoli con un sottoinsieme arbitrario di
strumenti usano il percorso HTTP, perché la CLI nativa non garantisce quella
restrizione granulare. Le capacità del provider restano un gate separato.

Le istruzioni della versione catturata restano stabili. Le revoche di strumenti,
ruoli e accessi sono ricontrollate prima del dispatch e degli effetti. Una revoca
di capacità durante un task attivo richiede la cancellazione del suo esecutore;
un esito nativo incerto mantiene la quarantena, senza dichiarare annullata una
scrittura che potrebbe essere già avvenuta.

## Budget e piani

Il profilo configura `maxTasks`, `maxParallel`, `maxWriterParallel`,
`maxDelegationDepth`, `maxModelCalls`, `maxOutputTokens`, `maxDurationMs` e
`planRepairAttempts`. In assenza di un profilo personalizzato, una missione
dispone di 64 incarichi, massimo 6 attivi, writer seriali, 512 chiamate,
1.048.576 token di output cumulativi e 8 ore. La singola richiesta parte con
un massimo di 3 agenti attivi e 12 cicli di revisione. Il piano di ogni ciclo
riceve il numero di incarichi ancora disponibili dopo aver contato i task
precedenti e le loro deleghe. Ogni ruolo dispone di 128 giri per impostazione predefinita,
configurabili da 1 a 256 tramite `maxToolRounds`. La risposta finale occupa un giro.
I valori predefiniti valgono anche per nuove richieste nelle chat esistenti.
I limiti personalizzati e i budget delle esecuzioni già avviate restano invariati.

Per ammettere un piano servono almeno una chiamata e 128 token di margine per
ogni task, oltre al gate di review. Il run conserva le prenotazioni delle prime
chiamate dei task non inviati e della revisione; i giri aggiuntivi di un agente
non possono consumare quelle prenotazioni. Una delega riserva anche la
continuazione del padre. Tutti i figli consumano il budget del medesimo run.

Queste riserve sono minimi di ammissione, non una previsione del costo effettivo o
una promessa di completamento. La generazione deve rispettare anche la finestra
e il limite di output del modello. I turni CLI sono contabilizzati come
invocazioni native; il loro lavoro interno e la precisione delle metriche
dipendono dal runtime. Le quote osservate e le stime restano distinte.

Un JSON malformato o un DAG invalido riceve una diagnostica conservata come prova.
Il planner può ripararlo entro il limite del profilo senza consumare un ciclo di
implementazione/review. Un modello/account non autorizzato o revocato provoca
invece un'escalation immediata: nessun retry che provi un'altra identità. Esauriti
i tentativi, il piano resta rifiutato e nessun worker viene avviato.

## Delegazione e mailbox

Gli strumenti `delegate_task`, `inspect_task`, `send_task_message`,
`read_task_messages` e `cancel_task` sono eseguiti dal coordinator. Sono offerti
alle route HTTP con tool e, attraverso i dynamic tools, a Codex. Il trasporto
Antigravity corrente non espone questi strumenti di collaborazione: non viene
simulata una capacità assente.

Una delega contiene una chiave idempotente, un ruolo offerto, titolo, istruzione
e facoltativamente una chiave modello. Il figlio registra `parentTaskId` e la
revisione del piano. Non può ottenere scritture da un padre in lettura, strumenti
non concessi al padre, un modello estraneo al pool o una profondità oltre policy.
Una chiave già usata con un contenuto differente viene rifiutata.

**I figli iniziano dopo la risposta finale del padre.** Gli agenti ricevono
questa regola e non devono aspettare o interrogare continuamente i figli. I task
che originariamente dipendevano dal padre aspettano anche la conclusione dei
figli. Il modello non può modificare il DAG inviando dipendenze arbitrarie.

La mailbox conserva mittente umano/task, destinatario, timestamp, sequenza,
chiave idempotente e riferimenti alle evidenze della missione. La lettura da
parte dell'agente registra un ack. La consultazione dell'operatore non modifica
l'ack. Sono previsti al massimo 2.048 messaggi per missione e pagine da 1–128
elementi. I messaggi sono contesto e dichiarazioni del team: non autorizzano
strumenti e non diventano automaticamente memorie condivise.

La cancellazione di un ramo richiede lo stop dei discendenti in esecuzione.
Eventuali dipendenze interrotte mettono conservativamente in pausa la missione,
con evidenze disponibili. Non si dichiara una consegna completa saltando un
incarico necessario.

## Writer isolati e integrazione

Con `maxWriterParallel > 1`, target locale e missione `git-worktree`, ogni writer
riceve un checkout separato basato sul commit del candidato comune. Gli ID e i
percorsi sono generati dal coordinator e riusano il confine dei worktree gestiti
già verificato. Creazione e integrazione sono serializzate dal controller;
l'inferenza dei writer può procedere in parallelo.

L'integrazione usa gli oggetti Git prima di modificare il checkout comune. Un
conflitto conserva i checkout e la diagnostica, senza sovrascrivere i file con la
seconda versione. Una base avanzata o un candidato comune sporco rifiutano
l'operazione. Le modifiche del checkout di origine non vengono pubblicate con
merge o push impliciti.

L'identificazione del commit di ogni writer e l'integrazione hanno operazioni
distinte nel journal. La prima riguarda la risorsa del task; la seconda riguarda
il candidato comune. Un effetto incerto blocca la risorsa pertinente fino alla
riconciliazione. Writer riusciti mentre un fratello è in pausa sono conservati e
integrati quando il batch può proseguire in modo verificabile.

Il risultato combinato passa sempre dal reviewer del controller e dalle ricette
eseguibili sul checkout comune. Il successo dei singoli writer non certifica la
combinazione. Il digest e il commit della consegna continuano a usare i gate
esistenti di verifica, promozione e deployment.

Target SSH, workspace condivisi e profili senza parallelismo writer mantengono
l'esecuzione seriale. L'integrazione locale richiede un Git che supporti
`merge-tree --write-tree --merge-base`; una versione incompatibile viene
rifiutata, senza applicare un merge alternativo non verificato. I worktree dei
task sono conservati per ispezione: questa RC non introduce una pulizia
automatica distruttiva dei checkout figli.

## Collaborazione umana

Controllo del run, controllo di un task, scelta del modello, decisioni di
approvazione e rilascio consultano i grant correnti del run. Un collaboratore
autorizza un'azione con la propria identità; l'esecuzione continua con l'identità
e le connessioni del titolare del run. Riprendere una missione non impersona il
collaboratore per ottenere altri account.

Le revisioni usate dai controlli sono monotone anche per due comandi nello
stesso millisecondo, incluse le deleghe che cambiano il DAG. I controlli HTTP
dei task richiedono la revisione letta dai collaboratori, come quelli del run.
Lista, bootstrap, dossier e risposte ai controlli condividono la proiezione delle
fonti: non espongono titolo, citazione o hash di allegati e memorie privati del
titolare. Il contesto interno e il prompt esatto del titolare restano integri.
Il ritiro di una fonte condivisa si applica alla lettura successiva.

Steering e sostituzione di un piano fallito liberano soltanto le prenotazioni
dei task che non verranno più eseguiti: chiamate già iniziate e token consumati
non vengono rimborsati. La revoca del modello assegnato interrompe il task anche
quando il ruolo conserva altri modelli.

Riconciliazione degli effetti incerti e promozione/pulizia
Git rimangono riservate al titolare in questa RC. Non si trasferiscono
automaticamente allegati privati di un collaboratore nello steering.

## Prove ripetibili e loro limite

```bash
node --test tests/team-orchestration.test.ts tests/task-worktree.test.ts
node --test tests/run-presentation.test.ts tests/rc6-history-access.test.ts
node --test tests/task-control.test.ts tests/orchestration-audit.test.ts
npm run check
```

Le prove nuove utilizzano SQLite reale, filesystem e Git reali, scheduler e
coordinator reali, callback di inferenza deterministiche e verifiche lanciate
come processi Node locali. Coprono:

- migrazione senza scritture, versioni del profilo e revoca di autorità;
- 128 worker logici con massimo 6 attivi e budget esatto di 130 chiamate;
- riparazione del piano ed esaurimento dei tentativi prima degli effetti;
- delegazione durevole, ordine padre/figlio/dipendente, budget e idempotenza;
- mailbox recuperabile riaprendo SQLite;
- tentativi di delega con autorità superiore, modello inventato e limite task;
- revoca di strumenti e del modello assegnato mentre il modello sta rispondendo;
- CAS nei controlli condivisi, attribuzione all'operatore ed esecuzione con
  l'autorità del titolare;
- fonti private redatte in tutte le viste del run senza mutare il prompt;
- restituzione del budget prenotato a un piano abbandonato o fallito;
- due writer simultanei su file disgiunti, integrazione e verifica eseguibile
  della combinazione;
- writer già completato preservato quando un altro writer viene messo in pausa
  e poi ripreso, senza ripetere le scritture riuscite;
- conflitto fra writer, drift del commit e modifiche comuni non salvate.

Una misurazione locale della fixture da 128 task, su Node 24.22.3, ha completato
130 chiamate simulate in circa 5,9 secondi, con picco osservato 4 (limite richiesto
6), database principale circa 3,3 MB e RSS del processo circa 164 MB. Il test
emette nuovamente le misure ad ogni esecuzione. Sono osservazioni di una fixture,
non p50/p95, throughput GPU, costi cloud o capacità certificata del cluster.

## Handoff per il cluster

Prima di aumentare i limiti, collegare task canary con esito atteso di AIR3,
Polar o Eliza e una copia del repository. Verificare due operatori e grant
revocabili, modelli HTTP reali, i dynamic tools del Codex installato, contesa sui
due Strix come gruppo e indipendenza della CUDA. Misurare attesa, caricamento,
inferenza, strumenti, API/SSE e controllo pausa separatamente.

Eseguire una prova di disconnessione/restart nel mezzo di un writer e di
un'integrazione, riconciliando il journal prima di proseguire. Controllare i
conflitti in una copia Git e attestare review e test sul candidato combinato.
SSH conserva il fallback seriale finché il runner remoto non dispone di un
protocollo equivalente per creazione, identità, ricevute e integrazione.

Restano da qualificare le generazioni native reali, la capacità hardware a
carico sostenuto, i costi osservati sui vostri task, la gestione automatica della
retention dei checkout figli e un recupero guidato dei conflitti. Le fixture non
vanno presentate come tali collaudi.
