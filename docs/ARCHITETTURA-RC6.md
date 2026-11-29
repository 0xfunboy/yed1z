# RC6 · confini, code e persistenza

La codebase conserva TypeScript applicativo, coordinator autorevole, SQLite,
runner di esecuzione e adapter di inferenza distinti, client condiviso Web/VSCode.
Le aggiunte non introducono servizi obbligatori o dipendenze runtime esterne.

| Percorso | Responsabilità |
|---|---|
| `src/team-contracts.ts` | Ruoli, budget, deleghe, mailbox e ricevute dei writer. Contratti importabili come tipi dal client. |
| `src/team-profile.ts` | Validazione e versioni del profilo; intersezione del profilo catturato con i permessi correnti. |
| `src/orchestration/team-runtime.ts` | Ammissione dei figli, budget comuni, messaggi persistenti e controllo dei rami. |
| `src/orchestration/plan-repair.ts` | Diagnostica e riparazioni limitate prima dell'esecuzione; errori di autorizzazione non sono riparati cambiando modello. |
| `src/orchestration/task-dispatch.ts` | Preparazione dei writer e integrazione seriale dei risultati nel candidato comune. |
| `src/execution/task-worktree.ts` | Git reale, identità dei commit, conflitti, ricevute; nessun merge sul checkout di origine implicito. |
| `src/run-access.ts` | Grant persistenti per missione, revoca corrente e concorrenza ottimistica. Non dipende dal controller HTTP. |
| `src/run-presentation.ts` | Proiezione autorizzata di run e rapporti del contesto, senza mutare i prompt canonici. |
| `src/server/routes/team.ts` | API di squadra, mailbox e grant; delega l'autorità ai servizi, non al browser. |
| `src/provider-access.ts` | Distinzione dei diritti d'uso del provider dall'accesso al portale; incidenti separati da quote. |
| `src/chat-archive.ts` | Indice SQL senza trascrizioni, ricerca autorizzata e cursori con ordinamento immutabile. |
| `web/agents/` | Presentazione della squadra, task a finestre, editor del profilo e collaborazione esplicita. |
| `vscode/src/client.ts` | Trasporto verso la sola origine configurata, query validate e PUT limitati ai contratti dichiarati. |

## Persistenza durante lo streaming

Il record `run` continua a essere il checkpoint canonico di piano, task, journal,
approvazioni e risultato. Durante i delta di testo `Store.checkpointTask` aggiorna
un piccolo record `task-progress`, invece di serializzare l'intera squadra più
volte ogni 500 ms. La lettura idrata soltanto il task in esecuzione dello stesso
tentativo. Un checkpoint più vecchio non può sostituire un risultato completo,
un altro tentativo o il contenuto di un altro run.

I salvataggi completi ai confini operativi conservano il testo e rimuovono i
checkpoint transitori. Il recupero dopo restart idrata il progresso prima di
marcare la missione interrotta. Il journal degli effetti conserva le garanzie
precedenti: non viene spostato su uno stream volatile e non viene riprodotto
automaticamente. La prova con 128 task verifica che un delta non riscriva il
record completo, poi chiude SQLite, lo riapre e controlla il testo recuperato.

È un'aggiunta compatibile allo schema `entities`; gli indici sono creati con
`IF NOT EXISTS`. Non viene riclassificata la storia delle missioni passate.
La presenza di uno schema compatibile non certifica il downgrade: per tornare
alla RC5 usare il backup completo precedente, come indicato nell'handoff.

## Equità della coda

Le prenotazioni mantengono l'atomicità su tutti i gruppi di una rotta. Una richiesta
dei due Strix occupa il gruppo distribuito; CUDA continua come risorsa indipendente.
La coda riceve l'identità dell'utente e, per una missione, del progetto. Fra richieste
di pari priorità dà spazio a utenti e progetti serviti meno recentemente. Un'attesa
scavalcata tre volte è protetta. La capacità hardware, il semaforo dell'account e
il ledger delle quote rimangono vincoli effettivi.

Il limite è 4.096 richieste in attesa sul coordinator e 256 per utente; superarlo
restituisce `QUEUE_LIMIT` senza creare un lease. L'identità usata dall'equità non
viene pubblicata agli altri utenti. La prova usa due gruppi prenotati insieme e
verifica che un collega e un secondo progetto procedano senza doppie ammissioni.

Il router mantiene `least-cost`/`fastest` e le stime con provenienza e scadenza.
Non è stata inventata una graduatoria di modelli o un prezzo per i piani del team.
La qualità, il costo per task riuscito e i tempi di caricamento vanno misurati sui
task canary di AIR3/Polar/Eliza prima di allargare una policy automatica.

## Qualità del contratto

Il gate `npm run architecture` controlla dipendenze runtime, import host nel browser,
adapter che dipendono dal controller e cicli. `npm run check` comprende questo gate,
TypeScript, suite e build. Nuove funzioni sono in moduli con una responsabilità
riconoscibile; la separazione in molti package npm non è necessaria per questa
distribuzione coordinata. I test di regressione coprono i confini reali
HTTP/SQLite/Git/filesystem oltre alla presentazione in JSDOM e Chromium.
