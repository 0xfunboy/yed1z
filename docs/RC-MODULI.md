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

## Canary su Dual Strix e sul secondo host via SSH

Il 29 novembre 2026, sul coordinator del team, due identità operatore temporanee hanno creato due progetti e repository Git disgiunti. Una terza identità viewer ha letto la distinta e ricevuto HTTP 403 alla pubblicazione. I tre utenti e i due progetti risiedevano in un database canary separato. L’inferenza è transitata dalla facciata autenticata del Gateway attivo, usando Qwen Dual Strix. La chat ha usato una chiamata, la missione A nove e la missione B dieci. La prova completa ha richiesto circa 141 secondi. [Report della verticale](../qa/canary-rc4/team-release-qwen.json)

L’operatore A ha inviato uno steering e ripreso la missione. Il coder ha scritto `module.js`, il revisore ha letto il file e la ricetta di integrazione ha verificato i byte. Il coordinator ha conservato diff, distinta e riferimenti alle prove. Dopo la promozione, il modulo della RC A era pendente per la RC B. L’operatore B ha verificato la propria combinazione in un secondo worktree con una prova indipendente. Il server HTTP dell’app di test calcolava il digest dalla directory effettivamente servita. La prima pubblicazione ha installato la RC A. Nella seconda pubblicazione il test ha alterato intenzionalmente il file installato nel solo target canary. La risposta HTTP 200 ha riportato un digest diverso da quello approvato e la procedura ha ripristinato la RC A. Il contenuto servito e il digest `4e7ce99594539c9126a02b4628b2c8023c73a1a5afc646cbaf65c7166eefb698` sono stati verificati dopo il rollback.

Durante i tentativi precedenti GemRouter Gemini Flash ha completato la chat, mentre il catalogo produttivo dichiarava solo chat e la facciata ha respinto la chiamata del planner con HTTP 409. Una seconda prova Qwen ha individuato che “UTF-8 file” era letto come una richiesta di otto file. Il parser ora riconosce il file testuale esplicito e i test richiedono il nome corretto. Una richiesta di un programma in C continua a richiedere i sorgenti. [Gate GemRouter](../qa/canary-rc4/gemrouter-tool-gate.json) · [Regressione UTF-8 osservata](../qa/canary-rc4/utf8-file-regression.json)

Su **02-EVO-X3** il workbench Web ufficiale Microsoft VS Code 1.146.0 ha avviato il VSIX RC4 nell’extension host della macchina remota. Chromium sul coordinator ha raggiunto il workbench attraverso un tunnel SSH autenticato. Il processo dell’estensione sul nodo ha ricevuto URL e chiave mediante i prompt nativi, raggiunto il coordinator canary attraverso il tunnel inverso e mostrato il progetto nel pannello da 290 px. Il VSIX testato ha SHA-256 `7febe3c11884ed982bca0afcb04bc8b62c2921f22918c651d621dfa7f6b70cfe`. L’apertura da un client desktop con l’estensione Microsoft Remote-SSH è un percorso distinto ancora da qualificare. [Report editor remoto](../qa/canary-rc4/remote-vscode.json)

Per ripetere, prepara un account autorizzato alla facciata, seleziona l’ID esatto di una rotta con chat e tool attivi e conserva la sua credenziale in un file privato. La prova crea sotto `/tmp` un coordinator separato, due workspace, due worktree per le missioni e una piccola applicazione HTTP. Usa un modello già caricato se il cluster è condiviso. Per il collaudo editor indica un host SSH autorizzato in grado di accettare forward loopback, un archivio ufficiale Linux x64 di VS Code Server **web**, il VSIX candidato, Playwright e Chromium già installati. Il comando avvia l’editor con la licenza Microsoft accettata per il test e usa un profilo temporaneo sul nodo. Il piccolo driver di prova viene compilato dal sorgente nella cartella QA.

```bash
node scripts/canary-team-release.ts --model "$TEST_MODEL_ROUTE" \
  --url "$TEST_GATEWAY_BASE_URL" --token-file "$TEST_GATEWAY_KEY_FILE" \
  --output team-release-report.json

node scripts/canary-ssh-editor.ts --host "$TEST_SSH_HOST" \
  --official-server-tar "$VSCODE_WEB_SERVER_TARBALL" --vsix "$CANDIDATE_VSIX" \
  --playwright "$PLAYWRIGHT_PACKAGE" --chromium "$CHROMIUM_BIN" \
  --output remote-editor-report.json
```

## Contesa dalla configurazione pubblica di Cooper

Il 29 novembre 2026 la facciata RC4 ha elencato gli ID `qwen38-uncensored-gufo` e `ds41-abliterated-q2-imatrix`. Il test ha aperto lo stream DeepSeek dopo il primo contenuto Qwen, con entrambe le richieste HTTP ancora aperte. Sul coordinator è stata osservata una richiesta attiva e una in coda con i gruppi `strix01-memory` e `strix02-memory` occupati. DeepSeek ha prodotto il primo contenuto dopo la fine di Qwen. Le tre generazioni, compresa la richiesta finale per tornare a Qwen, hanno restituito testo, conteggio token e `[DONE]`. Il journal del bridge conserva tre ricevute di inferenza e due di cambio modello, tutte completate nella generazione 2. Il report identifica anche il digest del coordinator pubblico interrogato. [Evidenza SSE, attese e ricevute](../qa/canary-rc4/public-strix-stream.json)

Le letture su entrambe le macchine hanno rilevato il server DeepSeek su 01 e il processo worker su 02. Al ritorno a Qwen, la ricetta installata ha avviato Gufo su 01 e rilasciato il worker DeepSeek su 02. Un primo tentativo aveva esposto un descrittore ereditato dal demone dopo l’uscita del launcher. La correzione apre il canale di autorizzazione del processo soltanto per i comandi con ricevuta di avvio. La quarantena è stata riconciliata dopo il ripristino sotto lock e le ricevute precedenti sono state conservate. [Prova negativa del launcher](../qa/canary-rc4/strix-launcher-regression.json)

Per ripetere la contesa, riserva i due Strix e avvia il comando dal coordinator con il file di accesso privato. Il test attiva DeepSeek e riporta Qwen in servizio. Scrive solo statistiche e tempi degli stream nel report.

```bash
node scripts/canary-strix-stream.ts --token-file "$TEST_GATEWAY_KEY_FILE" --output dual-strix-stream.json
```
