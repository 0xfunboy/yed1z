# Verificare un candidato e aggiornare un modulo condiviso

In **Workspace → Configura workspace → Workspace, verifiche e destinazione**, apri **RC, moduli e revisione**. Questa configurazione si applica alle nuove missioni. La stessa scheda è disponibile in Web e nella webview di VS Code.

1. Seleziona un target locale, **Checkout Git separato per missione** e almeno una ricetta di integrazione installata dall’operatore. Il checkout deve avere un commit di base.
2. Abilita la distinta, assegna un nome alla RC e aggiungi i moduli che vuoi tracciare. Il nome comune collega un modulo fra progetti, mentre il percorso indica dove si trova nel repository di questa RC. Se un altro progetto mantiene il modulo, selezionalo come origine. Il modulo può essere un file, un albero Git o un gitlink.
3. Per una review critica, indica i percorsi dei file testuali che il revisore deve leggere, uno per riga. Il revisore può richiedere intervalli successivi con `read_file`. Il coordinator controlla la copertura di tutte le righe e l’hash dei byte nel commit candidato. Per HTTP, un risultato arrivato solo in forma di estratto richiede una nuova lettura più breve. Codex usa il tool di workspace `yed1z_read_file`. File molto lunghi possono richiedere più letture di quelle disponibili nel budget del task.
4. Avvia una missione e apri **Workspace → Candidati e moduli condivisi → Aggiorna candidati**. Nella distinta trovi il repository, il commit base, il commit candidato, i modi e identificatori Git di ogni modulo, gli ID delle verifiche eseguite su quella RC, i riferimenti alle letture e gli SHA-256 del workspace e dell’artefatto. La distinta è inclusa anche nel dossier del run. I membri del progetto possono leggere questi metadati. Il contenuto di chat, file ed evidenze segue le autorizzazioni personali della Control Room.
5. Promuovi il worktree verificato dal dettaglio missione. Il proprietario operatore o un amministratore può ora selezionare **Pubblica versione modulo** nel progetto origine. Il coordinator verifica l’identità della distinta e della promozione Git. Se un altro operatore ha pubblicato nel frattempo, aggiorna i candidati per vedere la sua versione.
6. L’esito della pubblicazione elenca le RC accessibili che dichiarano il modulo. In una RC dipendente adotta il nuovo contenuto tramite il normale flusso Git, quindi esegui la sua missione di integrazione. Il nuovo record elenca la versione effettivamente provata, le sue ricette ed evidenze. Una promozione del catalogo moduli lascia il checkout del collega sotto il suo controllo.

| Metodo e percorso | Risultato |
|---|---|
| `PATCH /api/projects/:id` | Imposta `releaseProfile` con `label`, `modules[{name,path,originProjectId}]` e `reviewPaths`. Il valore `null` disabilita il profilo per le nuove missioni. |
| `GET /api/projects/:id/candidates` | Restituisce fino a 20 distinte e `nextCursor`. Continua con `?before=<nextCursor>`. Ciascun elemento indica eventuale promozione Git e data di rilascio registrata. |
| `POST /api/projects/:id/candidates` | Pubblica con `runId`, `module`, `billDigest` ed `expectedRevision` dalla scheda. Restituisce la revisione pubblicata e gli impatti visibili in quel momento. |

## Strumenti disponibili all’agente

**apply_patch** accetta il percorso, l’hash ottenuto da `read_file` e da 1 a 32 sostituzioni esatte `{before,after}`. Ciascun frammento deve ricorrere una sola volta nei byte iniziali. I frammenti devono essere disgiunti. Il runner presenta la normale approvazione di scrittura e ricontrolla il file al momento dell’effetto. Si applica ai file UTF-8 fino a 500 KB su target locali e SSH con il protocollo del runner corrente. I ruoli di sola lettura possono consultare i sorgenti.

**query_typescript** espone quattro operazioni sui workspace locali e sui worktree gestiti. `symbols` elenca i simboli del file indicato in `path`. `definition` e `references` usano `line` e `column` a partire da 1, con colonne in unità UTF-16. `diagnostics` restituisce codice e posizione degli errori sintattici e semantici. Per risolvere gli import relativi indica i file interessati in `files`.

Il servizio analizza una copia privata in memoria dei soli file elencati, usando TypeScript 5.9.3 con dichiarazioni standard ES5. Ogni risposta riporta file, hash, revisione dello snapshot, risultati e numero di risultati omessi. Per analizzare una modifica successiva occorre una nuova richiesta. Le dipendenze esterne, le opzioni personalizzate del tsconfig, i plugin e i tipi mancanti dal campione possono produrre diagnostica diversa da quella della build del progetto. La ricetta del progetto rimane la verifica per la consegna.

Lo snapshot ammette fino a 24 file TS, TSX, JS, JSX e relative varianti ESM/CJS, 256 KB per file e 1 MB complessivo. Sono disponibili fino a 60 risultati per interrogazione. Il worker usa un limite di 6 secondi e al massimo due interrogazioni locali concorrenti. Il coordinator ricontrolla l’accesso prima della lettura e prima del ritorno dei risultati. I target SSH mantengono lettura, ricerca, patch e ricette; questa versione elabora le query semantiche sul coordinator per i target locali.

## Prove ripetibili

```bash
node --test --test-name-pattern='critical candidate' tests/control-plane.test.ts
node --test tests/code-intelligence.test.ts tests/structured-patch.test.ts tests/execution.test.ts
node scripts/evaluate-coding-tools.ts
npm run build
npm run smoke
```

La verticale HTTP usa due repository Git distinti. Verifica il rifiuto della sola dichiarazione di review, le autorizzazioni di un viewer, la promozione Git, il controllo di revisione, la RC dipendente inizialmente pendente e le sue prove separate dopo la verifica. Cambiare i requisiti di revisione riapre la verifica pendente. La suite del servizio linguistico copre risultati fra file, cambio revisione, cancellazione, revoca, symlink e hardlink. Lo smoke avvia il worker dal pacchetto distribuito in una directory priva di sorgenti e node_modules.

L’esperimento offline confronta i payload su un esempio TypeScript di due file con un errore TS2322. La ricerca semantica restituisce i riferimenti, la definizione e la diagnostica corretti. La patch corregge l’errore. Con lo stimatore del coordinator, il payload delle informazioni selezionate vale 109 token e i due sorgenti 1.048. La richiesta di patch vale 62 e quella di riscrittura 70. Campione di un solo caso, zero generazioni. Per stimare il risparmio per consegna sul lavoro del team occorre misurare i suoi task, gli errori, i tentativi e l’intero prompt.
