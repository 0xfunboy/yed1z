# Workbench, server e cartelle — incremento del 30 novembre 2026

Base: `main` a `6bee2a5dd6ab5d734a2ad3f4cb008d2d18d71cd5`, checkout inizialmente pulito. Il precedente incremento esponeva il luogo di esecuzione; questo completa l'esplorazione, la scelta osservata della cartella e Git sui runner SSH. Il modello d'inferenza rimane indipendente dal server del progetto.

## Contratto di prodotto

1. Barra attività, pannello contestuale, area centrale e ispettore squadra, con dimensioni e visibilità configurabili. Menu superiore, stato inferiore, tipografia compatta, tastiera e reduced motion; stesso bundle in Web e VS Code.
2. Registro server personale: creazione, modifica con controllo di versione, archiviazione, condivisione della lettura e autorizzazione distinta a usare una root per i propri progetti. Un alias importato senza runner/configurazione raggiungibile resta esplicitamente da preparare.
3. Import dei metadati SSH dal file scelto dall'utente; nessuna importazione di chiavi, esecuzione di `ProxyCommand` o espansione implicita di `Include`. Il file del PC e quello dell'extension host remoto sono distinti.
4. Explorer reale e selettore cartelle su root autorizzate, paginazione, percorso completo, menu contestuale e copia percorso. Lettura dei file del progetto soggetta alle sue ACL. Cartelle credenziali, database del coordinator e symlink non diventano contenuti condivisibili.
5. Binding in due fasi: osservazione del runner, anteprima privata con scadenza, nuova verifica prima del salvataggio. Controlli su macchina, directory, revisione del progetto, accessi, lavori attivi, sovrapposizioni e quarantena. Nessuno spostamento automatico dei file esistenti.
6. VS Code propone esclusivamente una cartella realmente aperta nell'extension host. Il coordinator confronta identità macchina e percorso canonico; un hostname uguale non basta. Su host senza identità verificabile il collegamento automatico viene rifiutato.
7. Git remoto usa profili personali, lo stesso pannello e gli stessi endpoint del Git locale. Clone, osservazione, pull e push attraversano il runner; ricevute e controllo dei commit precedono gli effetti. Una disconnessione non equivale a cancellazione del lavoro.

## Piano di consegna

- [x] Registrare HEAD e preservare le modifiche esistenti.
- [x] Disconnettere i profili Antigravity richiesti presenti sul coordinator; conservare gli altri account.
- [x] Chiudere le regressioni backend su filesystem, autorizzazioni, binding e Git SSH.
- [x] Verificare interazioni e layout in Chromium e nel workbench ufficiale VS Code.
- [x] Collaudare runner aggiornati sui nodi registrati e Git in cartelle canary disgiunte.
- [x] Build, smoke, VSIX e verifiche dell'identità dei bundle.
- [x] Commit separabili su main, push e rollout con backup consistente, verifica pubblica e dossier dei risultati.

## Disconnessione Antigravity

Due dei profili personali indicati dal titolare sono stati trovati nel gateway e disconnessi. Nessuna missione risultava attiva. Le dodici rotte collegate sono state archiviate; le credenziali attive dei profili e lo stato ACP di autenticazione sono stati rimossi, senza copiarli nel repository o nel dossier. La discovery successiva ha confermato accesso richiesto, rotte disabilitate e account non pronti. Il terzo indirizzo richiesto non era presente nei profili attivi esaminati; il restante account è stato conservato.

La verifica riguarda il coordinator Linux. Non attesta il logout dell'IDE installato sul PC Windows, né revoca il consenso globale dell'account Google. Un rollback di produzione deve usare il backup successivo alla disconnessione; ripristinare vecchie credenziali annullerebbe la richiesta dell'utente.

## Confini dell'interfaccia

L'organizzazione riprende i componenti familiari descritti dalla [documentazione di VS Code](https://code.visualstudio.com/docs/editing/getting-started/userinterface). Il [codice sorgente VS Code è MIT](https://github.com/microsoft/vscode/blob/main/LICENSE.txt); la shell usa componenti TypeScript e icone già presenti nel progetto. Non distribuisce il prodotto Microsoft né dichiara compatibili con il browser estensioni che richiedono il suo extension host.

Il pannello Run mostra le ricette effettivamente configurate. Non deve presentare un terminale o un debugger simulati. Nel plugin, Estensioni apre il gestore nativo di VS Code; nel browser deve rendere esplicita la disponibilità delle integrazioni del gateway e del VSIX.

I risultati di fixture, canary e produzione sono separati nel [dossier della qualifica](../release/evidence/workbench-2026-11-30/README.md). I numeri dei collaudi precedenti restano storici e non certificano questo candidato.

## Come usarlo

1. Apri **Server remoti** nella barra verticale. Il registro contiene server personali, condivisi e target già configurati. **Importa alias SSH** legge il file scelto; **Alias del coordinator** legge i nomi disponibili sul gateway. I metadati importati conservano la distinzione fra host del PC e host del servizio.
2. Per un alias già configurato nel coordinator, un amministratore può scegliere **Prepara server**. L’anteprima mostra macchina, root, Node, journal e digest del runner. La conferma installa solo runner e configurazione immutabili; l’attestazione del nuovo processo precede l’attivazione. Sono richiesti accesso SSH non interattivo, host key verificata e Node 24.15+ della linea 24. Un alias senza queste condizioni resta da preparare con un messaggio utile. Non vengono installate chiavi private o modificate automaticamente configurazioni SSH.
3. **Sfoglia cartelle** apre l’albero reale del server: entra nelle directory, risali, cerca nel livello corrente o inserisci un percorso completo. Il menu contestuale consente **Copia percorso**. **Usa questa cartella** mostra l’anteprima dell’associazione, con macchina e percorso osservati. L’associazione non sposta né cancella i file.
4. In **Configura progetto** puoi cambiare server/cartella, ricette di verifica e isolamento. Le ricette selezionate vengono applicate insieme al binding. Cambiare server invalida la cartella precedentemente selezionata. Un nuovo progetto che richiede di ripetere la verifica non viene duplicato.
5. In VS Code **Usa cartella dell’editor** chiede all’extension host la cartella realmente aperta. Il coordinator verifica identità fisica e percorso. Se cambi cartella prima della conferma, devi ripetere l’anteprima. In modalità limitata il comando richiede prima di rendere attendibile il workspace.
6. **Source Control** apre Git del progetto: seleziona il tuo profilo, osserva il remoto, clona in una cartella vuota oppure usa fetch/pull/push. Leggi [il contratto Git SSH](GIT-REMOTE.md) per controlli e riconciliazione.
7. **Condividi server** distingue lettura dell’albero da autorizzazione developer a creare nuovi binding. La condivisione di un progetto permette di operare nella sua cartella, non di assegnarsi altri workspace su un server privato. L’archiviazione rimuove l’uso dal registro senza eliminare dati sul nodo.

La home è un contenitore navigabile, non un workspace scrivibile interamente. Sono selezionabili sottocartelle disgiunte dai progetti e dai journal esistenti. Sui nodi Strix e CUDA l’incremento aggiunge root di navigazione alla home mantenendo identità fisica, generazione e journal degli ingressi già attivi. Non modifica automaticamente i percorsi dei progetti esistenti.

## API del workbench

Tutti gli endpoint richiedono identità e ACL correnti. I viewer possono leggere soltanto server e progetti condivisi; non importano, associano o preparano server.

| Metodo e risorsa | Funzione |
|---|---|
| `GET /api/workbench/servers` | Registro visibile con grant, stato configurato/osservato e diagnostica. |
| `POST /api/workbench/servers` | Crea metadata di un server personale; non concede autorità SSH dal browser. |
| `PATCH /api/workbench/servers/:id` | Modifica nome, root, deleghe e stato con expectedVersion. Target e proprietà richiedono autorità specifica. |
| `DELETE /api/workbench/servers/:id` | Archivia il server con expectedVersion; non elimina file o journal. |
| `GET /api/workbench/server-members` | Utenti selezionabili per deleghe; visibile agli operatori. |
| `POST /api/workbench/ssh/import/preview` | Analizza text del config SSH in metadati; non esegue Include, Match o ProxyCommand. |
| `POST /api/workbench/servers/import` | Importa gli aliases selezionati da text senza duplicare quelli esistenti. |
| `GET /api/workbench/ssh/aliases` | Anteprima degli alias nel config del coordinator, riservata agli amministratori. |
| `POST /api/workbench/servers/import-coordinator` | Importa gli aliases scelti dal config fidato del coordinator. |
| `POST /api/workbench/servers/:id/provision/preview` | Osserva nodo e topologia, rootPath facoltativa; restituisce anteprima privata a scadenza. |
| `POST /api/workbench/servers/:id/provision` | Conferma previewId, installa byte identificati e attesta prima di attivare il target. |
| `GET /api/workbench/servers/:id/tree` | Directory paginata sotto la root autorizzata; parametri path e cursor. |
| `GET /api/workbench/servers/:id/file` | Anteprima limitata del file indicato da path, con digest. |
| `POST /api/workbench/servers/:id/verify` | Attesta macchina, cartella, journal e generazione; path facoltativo. |
| `GET /api/projects/:id/files` | Albero paginato della cartella del progetto, path relativo e cursor facoltativi. |
| `GET /api/projects/:id/file` | File del progetto indicato da path relativo; applica ACL e protezioni filesystem. |
| `POST /api/projects/:id/workspace/preview` | Verifica serverId e path; proposta editor facoltativa confrontata con il nodo. |
| `POST /api/projects/:id/workspace/bind` | Consuma previewId, ricontrolla autorità/cartella e salva binding con impostazioni di verifica opzionali. |

## Limiti operativi espliciti

- Il webview non sostituisce l’extension host di VS Code: anteprime file in sola lettura, ricerca del livello corrente, nessun terminale PTY o debugger Web. Il pulsante Estensioni apre il gestore nativo solo nel plugin.
- Il provisioning riguarda alias già presenti nel config fidato del coordinator e root sotto la home dell’utente SSH. Configurare credenziali, host key, Node e ricette resta un’operazione amministrativa. Gli alias importati dal PC non trasferiscono automaticamente la connettività.
- Importazione di Include/Match non espansa; alias con opzioni complesse restano selezionabili come metadati e richiedono preparazione esplicita. Il provisioning non procede se non riesce ad attestare i target già registrati, per evitare journal paralleli sulla stessa macchina.
- Git remoto supporta checkout standard e ricette strutturate; writer paralleli isolati SSH e integrazione automatica di worktree remoti non sono aggiunti da questo incremento.
- Le operazioni SSH arbitrarie eseguite fuori dal runner non sono protette automaticamente dal journal del gateway. La protezione applicativa non viene presentata come isolamento completo del sistema operativo.

## Qualifica e installazione effettiva

Distribuito il **30 novembre 2026 alle 01:04 Europe/Rome** su [Control Room](https://yed1z.ai/control). Checkout `/home/funboy/Gateway`, ramo `main`, sorgenti `fe651e0`, commit di qualifica runtime `b9eedd8`. La CI di quel commit è [riuscita](https://github.com/0xfunboy/yed1z/actions/runs/46326589154). I commit successivi del dossier non cambiano i byte distribuiti.

| Prova | Risultato e perimetro |
|---|---|
| Architettura, TypeScript e suite finale | 715/715 test, zero saltati o falliti. |
| Build e smoke | Bundle standalone, startup, HTTP/CSP, accesso e arresto verificati. |
| Chromium completo | 51/51 scenari; fixture SSH offline esplicitamente distinta dagli errori inattesi. |
| Interazioni workbench | 6 scenari e 6 combinazioni di viewport, incluse 300×450 e 480×450; campo prompt e Invio raggiungibili. |
| VS Code ufficiale 1.146 | 8/8 scenari: associazione della vera cartella, trasporto nativo, SecretStorage, pannello 297 px, gestore Estensioni. |
| Git SSH Strix02 / CUDA | 25/25 controlli per nodo reale; remoto Git fixture, due operatori e viewer; zero inferenza. |
| Home Strix02 / CUDA | Navigazione fuori da yed1z-workspaces, credenziali nascoste, macchina errata e intera home rifiutate, binding isolato senza modifiche ai file remoti. |
| Preparazione CUDA | Installazione immutabile effettiva, attestazione, riuso del journal/generazione, retry stabile e persistenza dopo riavvio in stato canary. |
| Stato reale e restore | 150 record canonici e file privati invariati nella copia isolata; nessuna rete o inferenza. |
| Sito pubblico dopo rollout | 15/15 controlli, zero errori client/HTTP inattesi; preferenze e binding esistenti conservati. |
| Compatibilità | I 6 file della dashboard hardware sono identici alla versione precedente. Sei alias di inferenza del cluster presenti nel catalogo pubblico. |
| VSIX installato | 27 file confrontati con il pacchetto; metadati dell’installer esclusi. Ricaricare le finestre aperte. |

Le categorie rimangono distinte. Non sono state misurate nuove prestazioni dei modelli, eseguiti login OAuth personali o qualificati nuovi account cloud. Le prove Git live riguardano il trasporto e gli effetti sui nodi reali con un remoto fixture; non pubblicano codice nei repository personali del team.

Identità del runtime:

```text
d21be109a86f7ad6e4f12231fe243b7362402cf9cc749c4b5c49189f3cc8b194
```

SHA-256 del VSIX `artifacts/yed1z-control-room-1.0.0-rc.6.vsix`:

```text
86581567efa62169b4118db3aa70a13bd778b0ba1c9d239b228ce78835e9950f
```

Runner Strix/CUDA: `0997d027fb156cbec196156d035e957ef2a07091cc62174e93a561bd443accca`. Il cambio di CSS e navigazione successivo alle prove Git non modifica quel bundle. Il servizio `yed1z-control-room.service` avvia il runtime immutabile sotto:

```text
/home/funboy/yed1z-lab/consegne/2026-11-30-workbench/runtime/d21be109a86f7ad6e4f12231fe243b7362402cf9cc749c4b5c49189f3cc8b194
```

Il coordinator conserva 13 account, 2 progetti e 2 conversazioni. I 150 record canonici sono invariati al cutover. Le sole variazioni agli account precedono il rollout e corrispondono al logout richiesto. La configurazione conserva provider, chiavi e rotte; aggiorna i runner e aggiunge `strix02-home` e `cuda-node-home`, con gli stessi journal e identità fisiche. Nessun progetto è stato spostato automaticamente.

## Ripetizione e rollback

Per il codice: Node 24.15+ della serie 24, `npm ci --ignore-scripts --no-audit --no-fund`, `npm run check`, `npm run smoke`, `npm run package:vsix`. Il nuovo test Chromium è in `scripts/browser-smoke.ts`; strumenti e condizioni sono nel dossier. Le verifiche native usano l’extension host ufficiale; un browser stretto non lo sostituisce.

Il backup coerente, successivo alla disconnessione Antigravity, è privato:

```text
/home/funboy/.local/share/yed1z-private-backups/rc6-workbench-team-20261130T010428
```

Per tornare indietro, interrompere nuove ammissioni, attendere o riconciliare run e operazioni Git, quindi fermare il servizio effettivo. Conservare i journal correnti e le prove delle operazioni avvenute dopo il backup. Ripristinare il precedente runtime e la configurazione delle relative unità; un restore completo dello stato torna al punto del backup e non deve sovrascrivere dati nuovi senza una valutazione esplicita. Il vecchio runtime è ancora nella consegna `2026-11-29-workspace-ssh`. Verificare health contro il digest precedente `1d5dda1bc6f8c99de722cc6b7312e027386a4c1ec9f492b540e109cdac56fa3c`.

I runner precedenti e le loro configurazioni non sono stati sovrascritti. Non eliminare i journal, non abbassare generazioni e non ripristinare credenziali Antigravity da backup anteriori al logout. Il ripristino provato nel dossier è su copia isolata; la produzione non è stata riportata indietro dopo il rollout riuscito.

## Impatto sulla matrice P1–P9

| Requisito | Esito di questo incremento |
|---|---|
| P1 Continuità | Conservati chat, progetto e draft; cambiare thread riapre la chat senza perdere i tab file, cambiare binding elimina le anteprime del vecchio workspace. La suite di contesto resta verde. |
| P2 Connessioni | Registro e readiness dei server distinti dagli account modello; import dei metadata non implica autenticazione SSH. Logout richiesto eseguito sui profili presenti. |
| P3 Squadra | Ruoli, grant e Journey conservati; server condiviso in lettura distinto da autorizzazione developer. Nessuna nuova promessa di parallelismo SSH. |
| P4 Contesa/routing | Alias della stessa macchina riusano identità/journal/generazione; Git mutante attraversa ammissione e quarantena. Nessuna modifica all’arbitraggio GPU in questo incremento. |
| P5 Chat/metriche | Nessuna generazione o misura di performance aggiunta; telemetria e catalogo preservati, nessun valore inventato. |
| P6 UX/client | Quattro colonne configurabili, explorer e picker, percorso copiabile, manuale 38 capitoli, Web e VS Code qualificati. Anteprime Web ancora in sola lettura. |
| P7 Produzione/recupero | Runtime immutabile distribuito, health con digest, backup successivo al logout, journal preservati, recupero Git verificato. |
| P8 Compatibilità/scala | API esistenti mantenute; Git remoto personale provato su entrambi i runner, dashboard identica e alias cluster verificati. Non è un test di carico prolungato. |
| P9 Consegna/upgrade | ZIP/VSIX e sorgenti identificati, commit su main, prove separabili e restore su copia dello stato reale; nessuna perdita dei 150 record al rollout. |
