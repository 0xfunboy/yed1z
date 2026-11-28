# Provare la RC2 integrata sul Gateway

## Revisione del codice

Per lavorare sul Gateway usa `main`. Gli aggiornamenti del repository e l'attivazione di un nuovo runtime sul cluster sono due operazioni distinte.

| Installazione verificata il 28 novembre 2026 | Revisione distribuita |
|---|---|
| Control Room del team, porta 8081 · VSIX `1.0.0-rc.1.4` | [4359b30](https://github.com/0xfunboy/StrixHaloCluGateway/commit/4359b302b613268083188d05f2b82943a10ca79b) |
| Anteprima RC2, porta 18095 · VSIX `1.0.0-rc.2.4` | [86f5264](https://github.com/0xfunboy/StrixHaloCluGateway/commit/86f5264b816cb8f705587e9ff11adae76254eef7) |

## Accessi

| Dove | Cosa trovi |
|---|---|
| [Control Room RC2 sul coordinator](http://127.0.0.1:18095/control) e [versione](http://127.0.0.1:18095/health) | Anteprima privata con chiave, progetto, stato e workspace di collaudo propri. Dal pannello Porte di VS Code Remote SSH inoltra la porta 18095 al tuo computer. |
| [Dashboard hardware](https://yed1z.ai/) e [Control Room del team](https://yed1z.ai/control) | Servizio condiviso sulla 8081. Da qui continuano le conversazioni dei progetti reali. |
| [Catalogo API](https://inference.yed1z.ai/v1/models) e [configurazione Copilot Chat](https://yed1z.ai/downloads/chatLanguageModels.json) | Il catalogo richiede la chiave personale del gateway. I client esistenti usano lo stesso URL e gli stessi nomi dei modelli. |

La chiave della preview è nel file privato `/home/funboy/.local/share/yed1z-ops/rc2-integrazione-20261128/preview/access.key`. Nell'anteprima apri **Collaudo RC2 · Control Room**. Per una domanda libera seleziona il modello di collaudo. Il simulatore locale risponde con un messaggio esplicito. Il traffico della preview resta separato dai modelli del cluster. Invia «come stai?» per provare il turno di servizio, poi apri il dossier del turno. Scrivi una seconda richiesta senza inviarla, apri lo stesso progetto e la stessa conversazione in un'altra finestra con la stessa identità e controlla la bozza. Per provare in VS Code installa il VSIX del pacchetto integrato in un profilo di test e usa **yed1z: Collega il gateway** con l'indirizzo di loopback del coordinator nel contesto Remote SSH.

Sul coordinator il checkout è `/home/funboy/Gateway`. Il runtime della preview e la consegna sono in `/home/funboy/yed1z-lab/consegne/2026-11-28-rc2-gateway/`. La directory locale `release/candidate/` del checkout riceve le compilazioni successive. Il runtime installato della preview rimane legato alla consegna collaudata.

## Esiti del 28 novembre 2026

- Node 24.18.0 ha completato typecheck, 403 test, build, smoke dei bundle e packaging VSIX.
- Chromium 158 ha completato 25 scenari. Microsoft VS Code 1.146 ha installato e attivato lo stesso VSIX in un profilo isolato, registrato quattro comandi e visualizzato la webview. L’accesso interattivo da un secondo host Remote SSH rimane da collaudare.
- Ciascuna delle due basi RC1 ha superato 127 controlli di migrazione e ripristino su stato sintetico.
- La preview sulla porta 18095 ha completato una conversazione sul simulatore. Il dossier contiene il manifest del contesto e 13 eventi. Il campionamento della 8081 e del catalogo 18561 è registrato separatamente.

## Integrazione

La proposta parte da RC1 `d6ad5bab` e termina a `6b3c0d7e`. Il Gateway installato partiva da `1edeb806` più otto file in lavorazione. La combinazione conserva dashboard classica, telemetria, selettore lingua, collegamenti ai modelli, API per Copilot, Maya standard e abliterato, finestre lunghe e download privati per thread. Il candidato incorpora checkpoint e dossier, sincronizzazione delle bozze, storico paginato, autorizzazioni della conoscenza, prenotazioni per gruppi, ricevute dei runner e pubblicazione per digest.

Il catalogo reale sulla porta 18561 ha restituito 33 voci. I sei ID di compatibilità comprendono Qwen e DeepSeek sui Dual Strix, Qwen e DeepSeek su CUDA e i due profili GLM. Entrambi i GLM dichiarano 131.072 token. La verifica ha letto il catalogo. L'inferenza a piena finestra richiede un carico di prova dedicato.

Antigravity resta collegabile tramite il profilo ufficiale e può fare da coder con scrittura autorizzata. In chat diretta, pianificazione in sola lettura e revisione seleziona una rotta compatibile. La RC2 rifiuta ACP prima di avviare il processo quando il ruolo richiede sola lettura. Le missioni di sviluppo con Antigravity possono usare il piano del coordinator e un revisore indipendente.

## Stato dei gate di promozione

| Gate | Prova e operazione ancora necessaria per la promozione |
|---|---|
| C1, C2 | Inventario del coordinator, dei target SSH, degli alias e del catalogo in lettura. La contesa è stata esercitata in fixture. Verificare gli ingressi effettivi dei motori e la contesa fra client reali sulle due risorse fisiche. |
| C3 | Esercitati la selezione della quota e il divieto di ripetere una richiesta dopo output parziale. Serve la prova con due account cloud reali del team. |
| C4 | Verificati contesto lungo, manifest, fonti, budget, cambio finestra e trasferimento bozze su HTTP/RPC. Le prove browser indicano i percorsi esercitati. |
| C5 | Fixture ACP scrivente respinta prima dello spawn. La verifica in una sessione reale con le regole personali di auto-allow resta aperta. |
| C6 | Verificati ricevute, restart, riconciliazione e blocco delle scritture su risorse sovrapposte in fixture. Entrambi i runner reali rifiutano il protocollo 2. |
| C7 | Bundle alterato, versione health errata e rollback provati con processi e filesystem di collaudo. Nessuno dei due progetti reali osservati ha una ricetta di deploy. Prima della promozione serve un'app canary con una ricetta e un digest attestabile. |
| C8 | Verificati owner, viewer, ritiro delle fonti, riferimenti storici e ACL sugli endpoint. |
| C9 | Report Chromium e test del trasporto VS Code nel pacchetto. Il report `validation.json` distingue le prove effettive dell'editor. |
| C10 | Verificato il ripristino offline dello stato sintetico creato sia con la base RC1 della proposta sia con i moduli del Gateway locale. Un cambio della produzione richiede il backup coerente dello stato reale e dei journal. |

Strix 02 usa Node 22.22.1 nel PATH SSH e CUDA usa Node 24.18.0. Prima di abilitare task mutanti remoti, predisporre Node 24 supportato su Strix 02 e i runner v2 su entrambi. Allineare `workspaceRoot` ai workspace reali, `resourceMachineId`, generazione e directory persistente dei journal. Per il passaggio sulla 8081 prevedere una finestra controllata per le nuove ammissioni. La RC1 osservata interrompe il lavoro attivo alla ricezione di SIGTERM.

[Esiti e formato del pacchetto](../release/README.md) · [Matrice P1–P9](REQUISITI-RC2.md) · [Gate e rollback](HANDOFF-RC2.md)
