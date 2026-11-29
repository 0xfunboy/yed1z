# RC6 del team — installazione e collaudo effettivi

**Aggiornamento successivo:** [server/workspace, cutover delle 23:16](ROLLOUT-WORKSPACE-SSH.md).
Il documento seguente conserva le prove e le identità della prima qualifica RC6.

**29 novembre 2026, Europe/Rome.** La RC6 corretta è installata sul servizio del
team. Ultimo cutover: **20:21**. Il [manifest](../release/manifest.json) identifica
la revisione qualificata; il file `release/checkout.json` dello ZIP identifica
anche il commit esportato con documentazione ed evidenze.

## Dove provarla

| Ingresso | Utilizzo |
|---|---|
| [yed1z.ai](https://yed1z.ai/) | Dashboard hardware originale, telemetria e accesso alla Control Room. |
| [Control Room](https://yed1z.ai/control) | Workspace, progetto, conversazioni, modelli e consegne. |
| [Squadra](https://yed1z.ai/control#view=agents) | Modifica ruoli e limiti del progetto, segui task, discussione e permessi. |
| [Manuale: creare la squadra](https://yed1z.ai/control#view=manual&topic=team-profile) | Configurazione illustrata di ruoli, modelli, strumenti e budget. |
| [Manuale: controllo condiviso](https://yed1z.ai/control#view=manual&topic=mission-access) | Consultazione, steering, approvazione e rilascio. |
| [Modelli](https://yed1z.ai/control#view=models) | Cataloghi, provenienza e capacità effettivamente provate. |
| [Workspace e Git](https://yed1z.ai/control#view=workspace) | Target, repository e identità Git del progetto. |
| [Health](https://yed1z.ai/health) | Versione e identità runtime installate. |
| [Configurazione Copilot](https://yed1z.ai/downloads/chatLanguageModels.json) | JSON dei modelli locali; chiave personale da configurare nel client. |

La chiave di accesso già esistente rimane nel file privato
`~/.local/share/yed1z-ops/accesso-funboy/control-room.key`. Non è inclusa negli
archivi. Nessuna chiave, conversazione o identità è stata rigenerata.

In VS Code è installato `funboy.haloforge@1.0.0-rc.6` sull'host SSH dell'utente.
Per una finestra già aperta eseguire **Developer: Reload Window**. Su un altro
computer installare il VSIX distribuito nella cartella `artifacts/` e usare
“yed1z: Collega il gateway”. Il collaudo reale usa il workbench Microsoft 1.146;
la CLI dell'host installato è 1.148. Non è stato simulato un editor usando JSDOM.

## Flusso consigliato per il primo collaudo umano

1. Apri un progetto canary in un workspace dedicato. Controlla proprietario e
   membri; usa **Aggiungi developer** per condividere il progetto.
2. Seleziona il modello. Il picker presenta un solo Hydrogen/Sonnet/Opus per
   identità di modello, con le fonti disponibili. Gli account API ammessi possono
   ruotare; i profili personali con policy interattiva richiedono una scelta
   esplicita e restano fissi. Il picker pubblico osservato contiene 17 modelli
   logici derivati da 35 rotte, con un Hydrogen e quattro accessi.
3. Apri **Agenti → Modifica ruoli e limiti**. Aggiungi Frontend, Backend o altri
   ruoli, scegli autorità e strumenti e assegna modelli compatibili. Le scelte
   legacy non più utilizzabili sono visibili e possono essere rimosse prima del
   salvataggio. Non sono eliminate automaticamente.
4. Invia una richiesta in **Chat** per una risposta diretta, oppure un piano in
   **Missione**. In Autonomia puoi ereditare il limite della squadra o sceglierne
   uno per quella missione. 128 è il limite degli incarichi logici; task attivi,
   writer, chiamate, token e durata hanno limiti distinti.
5. Segui Journey e Agenti. Apri un task per vedere file, strumenti, diff e
   discussione. Concedi a un collega il solo controllo necessario sulla missione.
   Una richiesta di pausa o un messaggio non certifica che un effetto remoto sia
   terminato: controlla eventi e ricevute.
6. Apri la consegna e le prove. Per più writer, i test devono riguardare il
   candidato comune dopo l'integrazione. Una risposta testuale dell'agente non
   equivale a file consegnati o a una release riuscita.

## Identità installate

| Componente | Identità |
|---|---|
| Versione | `1.0.0-rc.6` |
| Commit di codice e bundle qualificati | `a28e21df505d71370cbac300b5c3b023945602a9` |
| Digest runtime finale | `33fe6e9177acf0ae5852c1d794b61055cfe998af0c6c96c311d6269613f9828d` |
| SHA-256 VSIX finale | `e51a6a24d364e38d971488c38622fcff29bf25b7d880e58582be4105c6e53a9d` |
| SHA-256 bridge Strix/CUDA | `a3da06d22ed3f7b4f42a4624daa811170851652945a60a24eac778c2072584d9` |
| SHA-256 runner conservato | `5f1597af195c6163f818843fba3b00214366c64dd0cfa2cc7d8cb8a31c532589` |
| Node del servizio e dei gate finali locali | `24.18.0` |

Servizio utente: `yed1z-control-room.service`, porte 8081 e 18561. Anteprima:
`yed1z-preview-rc2.service`, porta 18095. Runtime immutabili sotto
`~/yed1z-lab/consegne/2026-11-29-control-room-rc6/runtime/<digest>/`.
Il servizio avvia il bundle da quella directory, non dal checkout in modifica.

I tre cutover hanno installato, nell'ordine, i digest `c5564b0d…`, `ac603b36…` e
`33fe6e91…`. Il bridge è stato aggiornato soltanto al primo: Strix generazione
4→5, CUDA 5→6, **68 e 45 ricevute precedenti conservate**, configurazioni
identiche e modelli residenti invariati. Nessuno switch/stop del motore durante
questo aggiornamento. Il runner era già byte-identico e non è stato sostituito.

## Verifiche finali

| Categoria | Risultato e perimetro |
|---|---|
| Architettura, typecheck, suite | **653 passati, zero fallimenti e zero skip** sul candidato finale. |
| Build, smoke standalone, packaging | Superati; runtime e VSIX identificati sopra. |
| Chromium | **43/43**, due temi, larghezze strette, tastiera, streaming e reduced motion; nessuna inferenza esterna. |
| Scenari aggiuntivi UI | **10/10**, HTTP/SQLite reali con dati sintetici: squadra, permessi, mailbox, picker, ruoli custom e riparazione legacy. |
| VS Code reale | **12/12**, pannello osservato di 290 px, 35 articoli per lingua, immagini caricate, ingrandimento e ritorno del focus. |
| Browser sul dominio pubblico | **9/9**, autenticazione e letture reali; preferenze automatiche intercettate, nessuna modifica inattesa a dati del team. |
| Migrazione sintetica RC5→RC6→restore | **227 invarianti** sui moduli reali. |
| Copia del backup operativo | Apertura RC5, aggiornamento RC6, riavvio e restore offline; 6.414 file privati confrontati, record canonici conservati salvo aggiunta della policy account prevista. |
| Cutover finale | **151 record canonici**, 13 account, 2 progetti e 3 conversazioni conservati. |
| Dashboard | **17 file** invariati rispetto alla RC5; pagina e asset pubblici confrontati con il build. |
| API pubbliche | Qwen, GLM e alias GLM abliterato rispondono con il marker atteso; DS e gli altri alias sono nel catalogo, senza accendere motori inattivi per questa prova. |
| Contesa pubblica | Due stream Qwen riusciti; secondo in coda per **10.311 ms**, picco di un lavoro sul nodo, stato finale libero e senza quarantena. |
| Squadra live | Due writer Qwen, integrazione, lettura della review e oracle comune: riuscito dopo la correzione del bridge. |
| Deploy/rollback canary | Due progetti, verifiche indipendenti, pubblicazione A attestata; B alterato rifiutato e A ripristinato con digest verificato. |

Queste categorie non vanno sommate come un'unica suite. I canary di squadra e
rilascio usano identità e workspace temporanei ma inferenza reale attraverso il
gateway. Il primo fallimento del bridge rimane nel dossier. Le prove cloud/native
precedono l'ultimo aggiornamento della coda: riguardano i relativi componenti
invariati e non sono state falsamente ristampate con un nuovo digest.

Su un solo canary riuscito da 11 chiamate Qwen, tempo complessivo per chiamata
p50 **7.402 ms**, p95 **41.450 ms**; primo contenuto p50 **5.080 ms**, p95
**24.084 ms**. Percentili nearest-rank, workload eterogeneo, motore già residente,
coda inclusa: **non sono un SLO né una classifica di convenienza dei modelli**.
La prova pubblica della coda misura separatamente 3 ms e 10.311 ms di attesa.
Caricamento a freddo, tempo puro di servizio, prefill/decode e tempo aggregato dei
tool non sono misurati separatamente in questa campagna; il dossier lo dichiara.

## Ripetere le verifiche

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
```

Per la verticale live usare un modello autorizzato e la chiave da file privato.
Questi comandi consumano inferenza; creano solo coordinator/workspace canary.

```bash
node scripts/canary-team-rc6.ts \
  --model qwen38-uncensored-gufo \
  --token-file "$YED1Z_CANARY_TOKEN_FILE" --output /tmp/team-canary.json

node scripts/canary-team-release.ts \
  --model qwen38-uncensored-gufo \
  --token-file "$YED1Z_CANARY_TOKEN_FILE" --output /tmp/release-canary.json

node scripts/canary-api-queue.ts \
  --url https://inference.yed1z.ai/v1 \
  --coordinator-url http://127.0.0.1:8081 \
  --model qwen38-uncensored-gufo \
  --token-file "$YED1Z_CANARY_TOKEN_FILE" --output /tmp/queue-canary.json
```

La sonda della coda richiede un motore inizialmente libero e un probe osservabile,
invia due stream senza retry e conserva soltanto contatori, tempi e digest. Anche
la versione CLI consegnata è stata eseguita sul dominio pubblico: entrambe le
risposte riuscite, seconda attesa 10.073 ms. Non è una campagna statistica.

La facciata JSON ha un budget di ammissione predefinito di 8 secondi; lo stream
locale fissato ha 120 secondi. Il client può scegliere esplicitamente
`routing: {"strategy":"pinned","maxWaitMs":60000}`. È il limite della coda,
non il timeout dell'intera generazione. Nessun retry automatico dopo output o
effetti parziali.

## Backup e rollback

I backup di servizio sono privati in `~/.local/share/yed1z-private-backups/`.
Quello immediatamente precedente all'ultimo cutover è
`rc6-team-20261129T202103`. I precedenti, comprese le baseline RC5, restano
conservati. Contengono stato, configurazione, chiavi, profili e drop-in; non
vengono inclusi nello ZIP o in Git.

1. Metti in drain le nuove ammissioni e accerta run, processi e operazioni
   incerte. Conserva le nuove ricevute; non cancellare journal per liberare una GPU.
2. Ferma il coordinator effettivo. Copia anche lo stato corrente prima del restore.
3. Ripristina runtime e stato coerenti dal backup scelto, includendo i drop-in;
   poi `systemctl --user daemon-reload` e avvio dell'unità.
4. Verifica health, digest, accesso, progetti, cataloghi e ricevute. Non ridurre la
   generazione dei bridge e non ripristinare un vecchio journal sopra effetti nuovi.
5. Il rollback di un'app pubblicata è distinto dal rollback del coordinator:
   esegui la ricetta dell'app e verifica il digest dell'artefatto ripristinato.

Il backup e il restore della copia sono stati provati; non si è effettuato un
rollback distruttivo della produzione con nuovi dati utente.

## Limiti da conoscere

GemRouter Hydrogen compare nel catalogo, ma nelle prove correnti la chat ha
restituito sovraccarico e il tool è stato rifiutato. I tre profili Antigravity
funzionano nella chat personale verificata; la policy del pacchetto li esclude
dalle missioni e dalla rotazione. Codex principale è stato provato; un ulteriore
profilo necessita ancora del login del suo titolare.

Git multiaccount sul runner SSH, parallelismo dei writer remoti, residenza GPU
autonoma su tutti gli ingressi, applicazioni reali da distribuire, Telegram e app
mobile non sono dichiarati completati da questo rollout. L'[audit e matrice
P1–P9](AUDIT-RC6-TEAM.md) separa questi incrementi dai difetti chiusi.
