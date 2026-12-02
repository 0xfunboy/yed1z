# Cartella VS Code, Control Room e inventario del cluster

## Da dove parte il lavoro

In VS Code apri la cartella del repository con **File → Apri cartella**, anche
in una finestra Remote SSH. Il pannello yed1z mostra nome macchina e percorso e
cerca il progetto della stessa cartella. In una finestra con più cartelle usa
quella del file attivo. Apri **Usa la cartella aperta** per passare al progetto
corrispondente o crearlo con il nome proposto. La disponibilità del runner
dipende dal server e dalla delega configurati nel gateway.

Se apri una conversazione di un progetto che lavora altrove, puoi continuare
a leggerla e parlare con un modello HTTP. Per avviare la squadra devi aprire
la cartella del progetto o scegliere quello già associato all’editor. La chat
e le bozze restano nel progetto originale. Un run avviato registra il runner
effettivo e la directory attestata. Un worktree configurato può isolare i file
della singola missione.

Aprire `/home/funboy` in Remote SSH ti permette di navigare nella home come
l’utente SSH. Per un intervento su `/etc` o su servizi di sistema usa il
terminale di VS Code con il tuo account oppure una ricetta amministrativa
esplicitamente autorizzata nel gateway. I percorsi di sistema e l’elevazione
dei privilegi dipendono dalle regole del runner. Le missioni mantengono le
verifiche configurate per il progetto.

Nel Web la barra **File e comandi** mostra dove la squadra accede al
filesystem e l’azione **Server e cartella** apre subito quella sezione.
Il modello nel composer indica la sorgente di inferenza. Il pannello Cluster
resta il punto di accesso per lo stato degli engine. Il browser gestisce
server SSH, cartelle, Git e configurazione del progetto.

## Inventario operativo del 2 dicembre

| Percorso sul coordinator | Uso osservato |
|---|---|
| `~/Gateway` | Checkout canonico di yed1z su `main`. |
| `~/yed1z-lab` | Runtime del servizio pubblico in `consegne/`, rollback, laboratorio RC2 su loopback, workspace personali e archivio. |
| `~/StrixHaloQw38FN` | Directory di lavoro di `qwen-gufo.service`. Il checkout contiene modifiche utente al runtime Gufo. |
| `~/StrixHaloClusterDS41Kirei` | Launcher DeepSeek, librerie ROCm e strumenti della coppia Strix. |
| `~/StrixHaloClusterDS41` | Directory vendor con `ds4` e `ds4-server` usati dal launcher precedente. |
| `~/models` | Pesi e asset, inclusi DeepSeek Q2 iMatrix e il relativo encoder visivo. |

Il nodo `aireward-llm` esegue Maya sulla RTX 3090 da
`~/INFERENCE/MAYA-v1.1.78`. La configurazione dell’agente CUDA fa riferimento
alle sue directory locali `INFERENCE/{STRATA,MAYA,MAYA-v1.1.78,KIREI}`.

In `~/yed1z-lab/archivio/2026-12-02/` si trovano il checkout sorgente
locale `KireiStrataDS41-CUDA3090`,
`outputs` con i materiali RC1 e gli appunti di progetto, e il canary
`yed1z-rc1-canary-2mmvFZ`. In quest’ultimo sono state riparate e ricontrollate
le otto associazioni Git dei worktree. I 23 run storici che citano il percorso
sono terminali e conservano i riferimenti originali. Se serve ripristinare il
vecchio percorso, riportare la cartella nella home e ripetere
`git worktree repair` indicando i worktree nella posizione ripristinata.

## Modelli locali

La tabella usa le misure di decode nel registro del gateway fino
all’inventario. I prompt, il contesto, la concorrenza e le date dei campioni
variano, quindi i valori descrivono l’uso osservato e non costituiscono un
benchmark comparativo o una misura di qualità.

| Rotta | Campioni con decode | Mediana | Uso suggerito |
|---|---:|---:|---|
| Qwen 3.8 Gufo uncensored su Strix | 1.723 | 36,4 tok/s | Prima scelta Strix per chat e coding. L’alias pubblico di Copilot è `qwen38-uncensored-gufo`. |
| GLM-5.3 Flash Abliterated su RTX 3090 | 15 | 38,0 tok/s | Prima scelta CUDA abliterata, anche quando lo Strix è occupato. |
| GLM-5.3 Flash su RTX 3090 | 45 | 35,2 tok/s | Variante pubblica con ID distinto. |
| Qwen 3.8 Strata su RTX 3090 | 5 | 41,3 tok/s | Alternativa CUDA da mantenere disponibile. Il campione è piccolo. |
| DeepSeek V4.1 Strata su RTX 3090 | 3 | 8,0 tok/s | Alternativa per lavori in cui conta la variante DeepSeek. |
| DeepSeek V4.1 Flash Abliterated Q2 sul Dual Strix | 0 su 15 chiamate | — | Alternativa specialistica distribuita con visione. |

L’autore del launcher Strix riporta fino a 70,6 tok/s in generazione di codice
con DSpark MTP. Il rapporto Maya sul nodo CUDA registra tre ripetizioni e un
picco di 39,71 tok/s nel profilo `coding_32k`. I parametri dei due rapporti
sono diversi. Durante questo inventario non sono state provocate
commutazioni di engine. Il profilo GLM abliterato usa lo stesso modello
fisico di GLM Flash con ablazione per richiesta.

Nel selettore chat, quando GLM è utilizzabile, Qwen Strata e DeepSeek Strata
sono sotto **Altri modelli RTX 3090**. La ricerca li mostra direttamente e
la selezione attuale rimane visibile. Dashboard, orchestrazione e API
continuano a usare tutte le rotte registrate.

## Consegna verificata

- **Sorgenti** `66f7a73`, **runtime** `07df2e2`. Il digest attestato da
  `/health` è `231cca7145388dbfd0fd0b91735ae4c5904dff988e225a7a3ba212ff195f302d`.
- Architettura, typecheck, 763 test, build, smoke e VSIX superati.
  Chromium ha passato i 51 scenari del workbench. VS Code ufficiale
  1.148.0 ha passato cinque scenari con runner locale e inferenza fixture,
  inclusi riconoscimento cartella, blocco del progetto diverso, chat
  testuale e associazione di un nuovo checkout.
- Il pannello Web pubblico ha passato la verifica di identità, i
  controlli di configurazione della cartella e del selettore modelli,
  il layout mobile e il monitor hardware. Qwen ha risposto in JSON e
  streaming, entrambe le rotte GLM in JSON. La rotta DeepSeek Strix
  è a catalogo. Nessuna commutazione DeepSeek è stata usata nel collaudo.
- Il controllo live ha rilevato una ricevuta Qwen incerta emessa alle
  23:02 del 1 dicembre Europe/Rome, prima dell’aggiornamento. L’operatore
  ha osservato tre letture idle degli slot e verificato che il
  secondo Strix fosse privo di worker. Il bridge ha registrato
  l’esito fallito nella generazione già attiva. Le richieste
  successive sono terminate regolarmente.
- Il rollout ha preservato i 163 record canonici controllati e i valori
  di configurazione, autenticazione e profili. Il VSIX installato su
  `01-EVO-X3` è stato confrontato con i 27 file del pacchetto.
  Windows con VS Code Remote SSH non è stato usato in questo collaudo.

Le evidenze e il riferimento alla CI sono nel
[manifest](../release/manifest.json) e nel
[dossier del 2 dicembre](../release/evidence/editor-2026-12-02/).

Per ripristinare il software, usare il drop-in systemd precedente
del backup offline, ricaricare il manager utente e riavviare
`yed1z-control-room.service` a coda scarica. Verificare su
`/health` il digest `42a61287be09efc129700a7058a496c30c6b1451aa32df614679439bbc91c79e`.
Il coordinatore aggiornato non cambia lo schema SQLite.
Conservare il journal e lo stato corrente per mantenere la
riconciliazione Qwen. L’estensione precedente è nella consegna del
1 dicembre se serve reinstallarla.
