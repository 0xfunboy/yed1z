# RC5 · Orchestrazione, autorità corrente e identità della review

## Perimetro

Revisione del 29 novembre 2026 sulla RC4 allegata, con sorgenti e test locali.
Sei regressioni nuove falliscono sulla copia originale RC4 e passano sul
candidato. Le prove usano SQLite, richieste di inferenza simulate, filesystem,
processi di verifica e repository Git temporanei. Nessun modello commerciale,
account del team o nodo fisico è stato coinvolto.

## Problemi riprodotti

| ID | Comportamento RC4 | Correzione RC5 |
|---|---|---|
| O1 | Un operatore declassato a `member` mentre il coder rispondeva poteva eseguire il `write_file` restituito. Il controllo corrente escludeva soltanto il viewer. | Ogni passaggio della missione verifica ancora il ruolo operator/admin e la membership attuale. La scrittura restituita non crea il file. La chat ordinaria resta disponibile ai member. |
| O2 | La revoca dell'accesso al progetto appena dopo la risposta del revisore non impediva al controller di eseguire la ricetta di verifica. | I controlli si applicano anche fuori dal giro inferenza/tool: preparazione, verifica, cattura del candidato, promozione e deploy. La ricetta non crea il marker di prova dopo la revoca. |
| O3 | Un reviewer ripreso su un nuovo tentativo poteva approvare usando le ricevute di lettura del tentativo precedente, pur ricevendo solo estratti del vecchio lavoro. | Le letture richieste dalla review critica devono appartenere al tentativo attuale del revisore, con gli hash e la copertura di righe già previsti. La storia precedente rimane consultabile, senza attestare una nuova ispezione. |
| O4 | Un file modificato da un editor esterno mentre il revisore rispondeva poteva essere certificato dai test eseguiti dopo la review. Il digest veniva acquisito troppo tardi. | Il checkpoint conserva il digest della revisione sottoposta alla review. Il coordinator lo confronta dopo la review e prima dei test. Una variazione durante quel passaggio interrompe la consegna prima della verifica eseguibile. |
| O5 | `read_file` e `search_files` potevano leggere un hardlink nel workspace verso un file esterno, mentre patch e diagnostica lo rifiutavano. | Un solo lettore binario con limiti, controllo inode/identità e rifiuto degli hardlink alimenta testo e allegati. La ricerca non restituisce il marker esterno. |
| O6 | La lettura testo decodificava UTF-8 non valido sostituendo i byte; il suo hash poteva quindi descrivere il testo sostituito anziché i byte originali. | Decodifica UTF-8 stretta, BOM preservato e limiti controllati prima dell'allocazione. Il payload binario di consegna mantiene il suo contratto. |

Le prove negative sono in `release/evidence/rc5-orchestration-baseline.txt`.
Sono quattro failure intenzionali della stessa selezione su una copia RC4;
i file originali della base sono rimasti intatti. Il test aggiunto alla base
si chiama `tests/rc5-orchestration-probes.test.ts` ed è soltanto materiale di
riproduzione. Nel candidato i casi sono in `tests/orchestration-audit.test.ts`.

## Autorità dopo le attese

`src/orchestration/authority.ts` concentra il recupero dell'identità corrente:

- `currentActor` rilegge l'utente dal database, verifica il ruolo richiesto e
  l'accesso al progetto. È una guardia di esecuzione, non il filtro per le
  consultazioni consentite a un viewer.
- `assertRunAuthority` applica la regola appropriata al tipo di run.
- `authorizeNativeAction` ricontrolla l'autorità prima e dopo una risposta di
  approvazione. Anche un permesso già dato alla missione richiede che il
  titolare sia ancora autorizzato quando viene chiesto l'effetto.

Il coordinator mantiene le verifiche di conoscenza e provenienza. Nei passaggi
controller ricontrolla anche le fonti dei task dell'iterazione corrente, oltre
alla quarantena del workspace. Le callback di approvazione native usano la
stessa regola e ricontrollano l'accesso alla rotta.

Questi controlli impediscono nuove azioni controllate dopo una revoca osservata.
Non annullano un processo già inviato e non trasformano una CLI fidata in un
sandbox: operazioni native che il runtime esegue senza callback rimangono nel
contratto del runtime. Gli esiti incerti conservano le regole di riconciliazione
esistenti. Non viene promesso un annullamento retroattivo degli effetti.

## Candidato e ripresa

Il campo opzionale `RunCheckpoint.reviewWorkspaceDigest` è additivo. I record
storici e le vecchie distinte restano leggibili. La review di una nuova missione
è legata al digest dei sorgenti; per i worktree il commit candidato viene creato
prima della review, anche senza un profilo moduli critici.

Se una consegna cambia mentre attende il rilascio e l'operatore la riprende,
il coordinator conserva il piano e i writer conclusi, ma ripete il revisore
sulla revisione attuale. Un checkpoint precedente senza digest ripete anch'esso
la sola review. Il sistema non attribuisce ai byte attuali una vecchia approvazione.
L'evento `review.invalidated` rende esplicita questa transizione.

Il test di ripresa della consegna osserva quindi cinque chiamate invece delle
precedenti quattro: quella aggiuntiva è la nuova review, mentre il planner
mantiene lo stesso ID e il writer non viene ripetuto. Una modifica durante
la review in corso produce invece `REVIEW_SOURCE_CHANGED` prima dei test.
Le build restano autorizzate a creare gli artefatti previsti; il controllo
preesistente impedisce alle verifiche di modificare i sorgenti revisionati.

## Alberatura e dipendenze

Il coordinator era un file di 1.723 righe. Il suo nucleo è ora di 1.260 righe,
con responsabilità separate:

| Modulo | Responsabilità |
|---|---|
| `src/orchestrator.ts` | Ciclo della missione, transizioni persistenti, budget, comandi utente, verifica e rilascio. Mantiene gli export pubblici. |
| `src/orchestration/agent-execution.ts` | Selezione e invocazione del modello, contesto del tentativo, giri tool, modalità native, fallback e risultati parziali. |
| `src/orchestration/authority.ts` | Identità corrente, autorizzazione della missione e controllo delle approvazioni native. |
| `src/orchestration/review-evidence.ts` | Provenienza delle letture realmente inviate al revisore e copertura della review critica. |
| `src/orchestration/structured-output.ts` | Parsing e validazione del piano DAG, della review e degli argomenti canonici. |
| `src/orchestration/policy.ts` | Istruzioni del sistema, codici di esito incerto e limiti del ciclo di inferenza. |
| `src/release-candidates.ts` | Distinte, versioni dei moduli e pubblicazione; re-export compatibili delle funzioni di review. |

Il modulo di esecuzione importa il tipo del coordinator, non la sua classe a
runtime: la separazione non introduce un ciclo di inizializzazione. Non sono
state aggiunte dipendenze runtime, servizi o un secondo proprietario dello stato.
Il costo di questa revisione è qualche lettura di snapshot in più al confine
review/verifica: il risultato acquisisce una prova della revisione realmente
esaminata. Non sono state introdotte scansioni ricorsive a ogni delta di chat.

## Verifica mirata

```bash
node --test tests/orchestration-audit.test.ts tests/task-control.test.ts tests/native-authority.test.ts
node --test --test-name-pattern='critical candidate|positive review|real HTTP mission|release authorization|worktree' tests/control-plane.test.ts
```

Prima selezione: **20 test passati**. Seconda selezione: **6 test passati**.
I log sono `release/evidence/rc5-orchestration-tests.txt` e
`release/evidence/rc5-orchestration-integration.txt`. TypeScript è stato verificato
anche dopo l'estrazione; il rapporto generale della release riporta la suite
integrata e i gate di build. Le due prove delle approvazioni native esercitano
la callback di autorità e cancellazione; non attestano un login o una CLI reale.

## Collaudo sul cluster

Con un'applicazione canary, verificare la revoca del ruolo e della membership
sia durante una coda sia durante una richiesta di approvazione nativa. Per la
review, modificare un file dalla shell esterna mentre il revisore lavora e
verificare l'assenza di una distinta approvata. Riprendere poi una consegna
modificata dopo la prima verifica e controllare che compaia un nuovo tentativo
del revisore, con letture fresche, senza rieseguire i writer completati.

## Lettura dei file: un solo confine per testo e consegna

`Workspace.read` usa ora lo stesso lettore di byte verificati di `readOutput`,
con il limite testo di 500.000 byte applicato prima dell'allocazione. Il file
deve essere regolare, privo di hardlink e stabile fra apertura e fine lettura.
Il decoder accetta solo UTF-8 valido e conserva BOM, CRLF e caratteri Unicode,
così hash di lettura, patch e byte del candidato coincidono. I file non validi
sono esclusi dalla ricerca testuale; la consegna binaria mantiene il limite
separato di 8 MiB.

La prova negativa `rc5-workspace-read-baseline.txt` contiene due failure sulla
base RC4 e un controllo positivo. I tre casi sono in
`tests/workspace-read-boundary.test.ts`, ripetuti insieme a patch, diagnostica
e regressioni locali/SSH: **39 test passati**, log
`release/evidence/rc5-workspace-read-tests.txt`. Il collaudo non simula tutti i possibili attacchi al
filesystem e non costituisce un sandbox OS: rende coerenti i limiti dei tool
che operano nei workspace autorizzati.
