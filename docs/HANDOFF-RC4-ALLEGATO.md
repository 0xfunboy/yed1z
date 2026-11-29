# yed1z Control Room 1.0.0-rc.4

## Iniziare dal progetto

1. Apri la [dashboard hardware](https://yed1z.ai/) per vedere Strix, RTX, attività dell’harness e richieste API. Il comando **Control Room** apre la sessione personale.
2. In [Workspace](https://yed1z.ai/control#view=workspace) scegli workspace e progetto. Dal progetto apri **Aggiungi developer** per invitare un collega. Le conversazioni personali restano private. **Journey** pubblica il passaggio che hai scelto di condividere.
3. Nel selettore della chat scegli il modello una sola volta. Gli account dello stesso modello sono raggruppati. Per riserve, priorità e profili usa [Connessioni](https://yed1z.ai/control#view=connections). Le alternative fra modelli si impostano esplicitamente. Una risposta o un effetto parziali richiedono una scelta dell’operatore.
4. Scrivi la domanda oppure descrivi una consegna, specificando progetto, vincoli e risultato atteso. In [Agenti](https://yed1z.ai/control#view=agents) e in **Journey** trovi tentativi, stato, scambi visibili, strumenti, origine del contesto, review, diff e test. Il coordinatore registra la notifica di consegna quando la missione verificata produce file. Puoi scaricarli e chiedere modifiche nella stessa chat.
5. Per eliminare o rinominare una conversazione apri **Opzioni** sulla sua riga. Il titolo completo è disponibile anche da tastiera. L’archivio carica 24 titoli per progetto e pagine di 40 messaggi con un limite di byte. Puoi caricare le pagine precedenti, cercare i titoli ed esportare la conversazione intera. L’orchestratore continua a lavorare sullo storico canonico.
6. In [Server SSH](https://yed1z.ai/control#view=servers) seleziona il target e **Verifica SSH**. Nel progetto scegli quel target per le operazioni che il coordinator autorizza. Dal telefono puoi già seguire e guidare le missioni tramite la stessa UI. Le schermate previste per l’app dedicata sono nel [progetto mobile](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/docs/APP-MOBILE.md).

**Accessi rapidi.** [Control Room](https://yed1z.ai/control) · [Modelli](https://yed1z.ai/control#view=models) · [Manuale illustrato](https://yed1z.ai/control#view=manual) · [Configurazione Copilot Chat](https://yed1z.ai/downloads/chatLanguageModels.json) · [Health del gateway](https://yed1z.ai/health). Il modello, il server e la disponibilità sono visibili nel catalogo dopo l’accesso personale. Per funboy la chiave già configurata sul coordinator è nel file privato `~/.local/share/yed1z-ops/accesso-funboy/control-room.key`.

## Quote, modelli e misure

Il registro SQLite prenota il credito per dominio e account, registra l’invio, libera la prenotazione cancellata prima dell’invio e riconcilia le osservazioni del provider. Una misura vecchia non ripristina credito già riservato. Il ledger non conosce le attività avviate da un altro servizio fuori dal dominio osservato. [Contratto delle quote](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/docs/RC3-ROUTING.md)

In **Agenti → Modelli per task** autorizza i modelli per ruolo. Attiva **Usa le preferenze di lavoro del team** per indicare al planner Astra per decisioni complesse, Sol 6.1 per implementazioni circoscritte, Hydrogen per frontend e testi e Gemma per elaborazioni massive a basso impatto. Il menu del planner include il suggerimento soltanto quando quel modello è disponibile nel pool autorizzato. Il modello principale della chat si sceglie separatamente. Sono preferenze del team; prezzi osservati, stato del provider e risultati sui task restano campi distinti. Il confronto ripetibile conserva fallimenti, casi, numero di tentativi e disponibilità del prezzo. [Casi ricavati dalle correzioni del team](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/team-tasks/README.md)

Per i modelli locali usa `https://inference.yed1z.ai/v1` come base OpenAI. Cooper può mantenere la propria chiave, gli ID storici Qwen e DeepSeek e `/chat/completions`. Il catalogo espone anche `glm-5.3-flash` e `glm-5.3-flash-abliterated`. Il file Copilot scaricabile contiene gli endpoint e i parametri pubblici. Le credenziali personali si impostano nell’editor.

## Consegna del codice e confini operativi

Le missioni possono collegare RC, commit base, moduli, review, ricette, candidato e artefatto. Dopo una promozione, le RC dipendenti hanno un proprio stato di integrazione. La review critica richiede la lettura del codice pertinente. La patch controlla l'hash di partenza. Il servizio di diagnostica isolato lavora su snapshot JS/TS autorizzati nei workspace locali. [Versioni, strumenti e ricevute](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/docs/RC-MODULI.md)

Per la residenza hardware il profilo di osservazione espone la disponibilità e permette la commutazione esplicita. La rimozione autonoma di un servizio richiede un dominio esclusivo censito, una misura recente e una ricevuta del nodo. Un esito incerto mantiene la quarantena. [Gestione di RAM, VRAM e ingressi](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/docs/RC4-RESIDENZA.md)

La porta LAN 8090 ora condivide il journal della 3090 con il gateway. Durante una generazione Qwen pubblica, uno stop LAN autenticato ha ricevuto HTTP 503 `NODE_BUSY`. Lo stream ha raggiunto `[DONE]`; il successivo stop a motore libero ha ottenuto la propria ricevuta e i vecchi processi sono terminati. La richiesta pubblica successiva ha ricaricato GLM con esito verificato. Per gli ingressi amministrativi nativi ancora esterni al dominio, i provider rimangono in osservazione. [Ricevute di contesa e ripristino](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/shared-cuda-lifecycle.json) · [Guida al controllo condiviso CUDA](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/docs/OPERAZIONI-CUDA-8090.md)

## Identità, aggiornamento e ripristino

- Il file `release/manifest.json` nello ZIP lega il commit ai checksum di runtime e VSIX. `dist/build.json` descrive ogni file di runtime. Il servizio confronta i byte con il manifest prima di aprire le porte. In produzione il drop-in systemd fissa anche `YED1Z_EXPECTED_RUNTIME`. Confronta `artifactDigest` e l’header `X-Yed1z-Artifact` con il manifest.
- Il servizio team è `systemctl --user status yed1z-control-room.service`. La porta 8081 serve Web e API del coordinator. La porta 18561 serve la facciata di inferenza. La preview sulla 18095 usa un proprio stato e motori simulati. Il lab sulla 18093 usa configurazione e accesso separati.
- L’aggiornamento attende l’assenza di richieste e missioni attive, controlla operazioni incerte, ferma l’unità e copia integralmente lo stato sotto `~/.local/share/yed1z-private-backups/`. Conserva master key, profili, allegati, SQLite, unità e drop-in. I journal dei runner rimangono persistenti sui nodi. Dopo l’avvio vengono ricontrollati health, asset, accesso, catalogo, ID e bytes delle conversazioni.
- Il progetto storico «Il mio progetto» mantiene ID e membri. Per i lavori successivi il percorso autorizzato è `yed1z-lab/workspaces/<ownerId>/<projectId>` sul coordinator. I file preesistenti della home rimangono al loro posto. I riferimenti storici e i dossier antecedenti mantengono le loro origini.
- Per ripristinare dopo nuova attività, ferma le ammissioni, attendi o riconcilia operazioni reali comprese quelle sui nodi, salva una copia dello stato attuale. A coordinator fermo, ripristina runtime, configurazione e intera copia dello stato del momento scelto. Ricarica systemd, avvia una sola istanza e verifica versione, checksum dell’asset, autenticazione e inventario. L’applicazione pubblicata ha una ricetta di rollback propria. Il rapporto di deploy privato indica la directory esatta del backup. Il rollback può perdere scritture successive alla copia.
- Installa il VSIX con **Extensions → Install from VSIX**, poi esegui **yed1z: Collega il gateway** con `https://yed1z.ai` e la tua chiave. Per sistemare un login nativo usa la scheda del relativo profilo. Il consenso al provider avviene con l’identità del titolare.

## Matrice di accettazione

| Requisito | Prova e perimetro |
|---|---|
| P1 · Continuità | Prompt assemblati e correzione attiva dopo cambio di finestra su 60 turni. Pagine HTTP controllate su 121 messaggi. Il picker personale usa le stesse revisioni ottimistiche delle bozze in Web e VS Code. |
| P2 · Collegamenti e identità | Il team ha conservato 13 account. Su produzione la CLI Codex principale ha elencato i propri modelli e generato la parola di prova; tre profili Antigravity hanno fatto lo stesso usando Hydrogen. I profili Codex secondari privi di una sessione autenticata richiedono l’accesso del titolare. Il nome nel catalogo da solo non abilita un coder: una prova echo attuale può confermare i tool. |
| P3 · Squadra e steering | Due operatori, viewer, piano, steering, verifica del modulo su due RC e tentativo di pubblicazione del viewer respinto. La prova con Qwen esegue il coordinator su questo host con identità canary, usa repository temporanei e una piccola app reale via HTTP. [Report della verticale](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/team-release-qwen.json) |
| P4 · Routing e risorse | Le fixture verificano saldo 1 con richieste concorrenti, annullamento prima dell’invio, risposta tardiva e recupero. Sui nodi fisici la contesa Dual Strix lascia disponibile la 3090. Quote native ignote rimangono ignote. |
| P5 · Misure | L’apertura di 125 titoli per ciascuno di due utenti sintetici e 70 messaggi per chat è misurata sul loopback con 2 e 4 chiamanti. Il report include campioni, p50, p95, bytes e RSS del processo client/server. Separatamente il canary di routing conta 18 richieste a modelli reali. Mancano prezzi comparabili per stimare il costo per consegna. |
| P6 · Web e VS Code | Chromium copre 40 scenari e 22 combinazioni vista/tema nelle verifiche automatiche di accessibilità. Il workbench Microsoft ufficiale ha caricato il VSIX localmente e sull’extension host del secondo Strix via SSH. Il pannello osservato era largo 290 px. Il client desktop Microsoft Remote-SSH e un lettore di schermo con operatore umano richiedono una prova distinta. |
| P7 · Consegna e rollback | La prima app canary ha servito l’artefatto approvato. Alla seconda installazione è stato alterato il contenuto servito: il controllo ha respinto HTTP 200 con digest errato e verificato il digest dell’app precedente dopo il rollback. Il servizio team espone a sua volta l’identità del runtime avviato. |
| P8 · Compatibilità e scala | Contratti OpenAI, streaming, alias e file Copilot; ACL delle pagine di storico e dei dossier. Bridge e runner sui due host SSH espongono ricevute interrogabili. Gli ingressi esterni sono attestati solo dove censiti e verificati. |
| P9 · Installazione e ripristino | Build e smoke standalone, VSIX ufficiale, due percorsi di upgrade su stato sintetico, copia di stato reale in namespace di rete isolato, backup offline e restore del runtime precedente su copia separata. `release/evidence/` nello ZIP distingue dati live, fixture e prove sulla preview. |

### Interpretare le due rotte Hydrogen

Sui tre account Antigravity del team **Gemini 4 Hydrogen** ha risposto correttamente nel test di chat. L’istanza **GemRouter** lo elenca, ma l’endpoint chat ha restituito un messaggio di alta domanda durante la prova diretta e HTTP 400 per gli strumenti. Puoi vedere entrambe le fonti del modello in Connessioni. Una fonte che non ha dimostrato tool calling resta fuori dai ruoli che lo richiedono. [Ricevute redatte](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/team-tasks/model-probe-canary.json)

### Preferenze attive nel progetto personale

Per **Il mio progetto** il pool sviluppatore comprende Qwen Gufo, GLM standard, Hydrogen tramite Antigravity e GPT-6 Astra. Il pool ricercatore comprende anche Gemma tramite GemRouter. Il progetto conserva i suoi modelli di ruolo e usa le preferenze di lavoro del team nei piani futuri. GPT-6.1 Sol era assente dal catalogo autenticato al momento del controllo. Puoi modificare i due pool in **Agenti → Modelli per task**. Il progetto di collaudo sull’altro target conserva le sue impostazioni. Un ruolo nativo può richiedere un worktree e i permessi dell’incarico.

La prova di rotazione ha usato il vero router su due saldi sintetici e due account reali Antigravity. Con saldi invertiti, Hydrogen ha completato due generazioni su account differenti. Gli eventi del coordinator contengono la rotta e l’identità effettive. Il report nello ZIP è `release/evidence/antigravity-rotation-live.json`. Il comando ripetibile è `scripts/canary-antigravity-rotation.ts`.

Il catalogo Maya restituisce anche modelli registrati ma scaricati. La readiness legge lo stato annidato del modello. Per i motori che espongono gli ID residenti nel formato OpenAI standard continua a usare l’ID restituito. Il monitor attribuisce i contatori di decodifica speculativa al modello verificato prima e dopo la lettura. Nel campione Qwen del 29 novembre sono stati osservati 309 token accettati su 470 proposti, pari al 65,7%. È un contatore cumulativo dall’avvio del motore. [Prova della telemetria nel browser](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/speculative-hud.json)

## Ripetere le misure

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
node scripts/benchmark-chat-index.ts /tmp/yed1z-index.json
node scripts/verify-upgrade.ts --baseline /percorso/checkout-precedente --output /tmp/yed1z-upgrade.json
```

Per ripetere la verticale di consegna e il gate con l’editor remoto, usa le opzioni e i prerequisiti documentati nella [guida dei moduli](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/docs/RC-MODULI.md). Le richieste ai modelli consumano quota e le prove di switch impegnano il cluster. Le misure della RC3 e le prove pre-cutover hanno la rispettiva versione nelle ricevute.

### Verifica pratica del client API

Il JSON per Copilot contiene sei ID locali. Il processo Maya della RTX 3090 espone uno slot da **131.072 token** condiviso da GLM standard e abliterato. Su GLM standard una singola richiesta pubblica ha elaborato **128.042 token di input** ed emesso 3 token di risposta. Ha recuperato la parola inserita all’inizio del prompt. Il primo testo è arrivato dopo 89,8 s, lo stream è terminato dopo 89,9 s e il nodo ha confermato lo slot libero. Il profilo abliterato ha superato la prova di generazione breve. [Contesto osservato nel processo e ricevuta della richiesta lunga](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/glm-long-context.json) Un modello con reasoning può consumare tutto un limite di uscita molto basso prima del primo testo visibile. Nel collaudo Qwen con 100 token la risposta pubblica è terminata senza contenuto. Con 512 token è arrivato il marcatore atteso. Quando testi un client, controlla sia il testo sia `finish_reason`; per SSE verifica anche l’evento terminale. La dimensione massima del prompt, il budget di uscita e la velocità del motore sono grandezze distinte.

Nel collaudo finale sono passati tutti e sei gli ID pubblici. Sul Dual Strix Qwen già residente ha inviato il primo delta di contenuto o ragionamento dopo 0,39 secondi. DeepSeek, inviato mentre Qwen stava rispondendo, ha atteso entrambi i gruppi e il caricamento per circa 155 secondi prima del primo delta. Sulla 3090 gli switch a freddo hanno portato al primo testo Qwen in 16,0 s, DeepSeek in 32,2 s e GLM in 25,3 s. Si tratta di una transizione per caso sul cluster durante il collaudo. [Stream Strix e coda osservata](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/public-strix-stream.json) · [Stream CUDA e ricevute](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/public-cuda-streams.json)

Qwen Gufo riserva il dominio Strix per una commutazione compatibile. La ricetta installata lo esegue sul primo Strix. DeepSeek distribuito usa anche il worker sul secondo Strix. Il conteggio dei gruppi riservati descrive la contesa; la topologia di elaborazione dipende dalla ricetta effettivamente caricata.

### Storico Git distribuito

Il checkout completo è nello ZIP. Il bundle Git contiene i commit successivi a `0aaa32ae453892f4e09118e3c8c2c2dfed91a7e6`. Per importarlo in un clone che possiede quel commit, esegui `git bundle verify /percorso/release/source.bundle` e `git fetch /percorso/release/source.bundle HEAD`. Il manifest identifica la revisione risultante. Si evita così di ridistribuire vecchi blob con dati di accesso che appartengono alla storia precedente. I backup privati di installazione restano sul coordinator, separati dal materiale pubblicabile.

### Ventole e telemetria storica

Nel collaudo il kernel del coordinator esponeva temperatura APU, NVMe e GPU, ma nessun attributo tachimetrico `fan*_input`. Sul feed dei due Strix era presente la curva termica. Il cruscotto distingue la provenienza nel dettaglio del sensore. Un valore della curva non certifica i giri fisici. Se un tachimetro ha prodotto un campione valido prima di un’interruzione, il monitor conserva quel valore con data e ora. L’occupazione o disponibilità di un gruppo GPU non prova quale modello sia caricato: per i provider commutabili il modello attivo richiede il catalogo atteso.

Il monitor pubblico è stato collaudato in Chromium, con controllo dello stesso campione ricevuto dalle API e di entrambe le lingue. La CLI ufficiale Codex ha anche usato Qwen attraverso la facciata del gateway per leggere un marcatore da un file di prova in sola lettura. [Prova del monitor pubblico](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/public-hardware-browser.json) · [Prova con la CLI reale](https://github.com/0xfunboy/StrixHaloCluGateway/blob/136e7d9893ea0cee9c8d2401174c992cee46fa59/qa/canary-rc4/codex-local.json)
