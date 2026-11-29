# Servizio di controllo condiviso sul nodo RTX 3090

## Installazione del team · RC4 · 29 novembre 2026

Il gateway pubblico accetta le richieste di inferenza su `https://inference.yed1z.ai/v1`. Il coordinator e il laboratorio accedono all’ammissione persistente del nodo CUDA. I client di gestione LAN mantengono la porta 8090, i percorsi `/switch`, `/stop`, i rispettivi alias `/api/` e la propria credenziale legacy. L’adattatore inoltra le operazioni ammesse allo stesso handler installato sul nodo. La risposta include `X-Yed1z-Job-Id` e `X-Yed1z-Node-Generation`. Con la credenziale di lettura del bridge puoi interrogare `GET /node/v1/jobs/<id>` e seguire l’esito di quell’operazione.

Per uno switch a freddo il broker controlla l’uscita dei vecchi processi, l’identità del nuovo esecutore, il proprietario del listener e il modello effettivamente caricato. La risposta HTTP del vecchio handler può precedere la ricevuta terminale. Una perdita di connessione o la scomparsa del controller richiede di verificare la ricevuta e l’eventuale quarantena prima di procedere. Gli ingressi nativi d’inferenza e le API amministrative di Maya/Strata conservano i propri comportamenti. In questo assetto i gruppi della 3090 usano `residency.mode=observe`.

Dopo un aggiornamento verifica i due servizi utente su `aireward-llm`, il digest del file effettivamente caricato dal processo del bridge e l’identità della generazione in `/health`. Un drop-in systemd può prevalere su quello appena installato. Il broker privato risiede sul loopback del nodo e richiede una credenziale di registrazione distinta da quella LAN. Nel pacchetto i componenti sono `dist/node-bridge.mjs` e `dist/native-http/`. Il journal corrente va conservato anche durante il rollback. I rapporti della RC4 includono la prima prova a freddo, il recupero di GLM e le ricevute del nuovo controller. [Installazione e rollback del broker e dell’adattatore](RC4-CONTROLLO-NODO.md) · [Consegna e prove RC4](CONSEGNA-RC4.md)

## Installazione storica del 18 novembre

Dal 18 novembre 2026 il controller installato su `aireward-llm:8090` richiede un bearer per `POST /switch`, `POST /stop` e per i due alias `/api/`. La porta LAN è la stessa. Health e catalogo sono consultabili. Il coordinator di produzione sulla 8081 usa la RC1 con il backport `2054171`. Il controller Python proviene dalla RC2 `3e0c61b`. [Ricevuta della migrazione](evidence/operations/cuda-lifecycle-2026-11-18.json)

### Client del gateway e della LAN

L’HUD e gli operatori autenticati continuano a usare `POST /api/switch` del gateway con il proprio account. La credenziale del controller resta sul coordinator. I profili `cuda-glm`, `cuda-qwen` e `cuda-deepseek` inviano switch e stop attraverso un tunnel SSH con verifica della chiave host. Il campo `activation.lifecycleSecretEnv` indica `YED1Z_CUDA_CONTROL_TOKEN` nel processo del coordinator. L’unità CUDA legge `YED1Z_LIFECYCLE_TOKEN`. Su ciascun host l’EnvironmentFile è `~/.config/yed1z/credentials/cuda-lifecycle.env`, privato al titolare con permessi 0600.

Per un altro client LAN che deve amministrare il motore, il percorso ordinario è l’API autenticata del gateway. Un amministratore autorizzato che usa direttamente il controller può aprire un tunnel verso il loopback del nodo e inviare il bearer sul tunnel. Il bearer dà controllo sia su switch sia su stop. Questa installazione riguarda la porta di gestione. I client che inviano inferenza direttamente al motore sulla 8080 restano fuori dal controllo di ammissione del bridge RC2.

### Verificare dopo un riavvio

Sul coordinator le due unità utente sono abilitate. I comandi seguenti controllano il trasporto e lo stato del modello senza generare o fermare un modello.

```sh
systemctl --user is-active yed1z-cuda-lifecycle-tunnel yed1z-control-room
curl -fsS http://127.0.0.1:28090/health
curl -fsS http://127.0.0.1:8081/api/health
ssh aireward-llm 'systemctl --user is-active aireward-node-agent maya-local-glm'
```

Il canary ha usato il bundle installato e un account temporaneo su un coordinator isolato. Ha forzato un controllo di disponibilità inizialmente negativo, osservato l’effettivo POST autenticato via SSH e ottenuto una generazione GLM dalla facciata chat. Lo switch verso il modello già caricato ha preservato il processo di inferenza. Typecheck, 264 test, build e smoke sono passati sul checkout installato. Lo stop autenticato è coperto dai test HTTP del backport. Il collaudo sul servizio condiviso ha verificato il rifiuto dello stop privo di credenziale.

### Recupero operativo

Su entrambe le macchine il proprietario trova la copia precedente in `~/.local/share/yed1z-ops/cuda-lifecycle-20261118T191803Z/`. Sul coordinator ci sono la configurazione precedente e `config.protected.json`. Sul nodo ci sono l’unità e lo script precedenti, oltre alla copia installabile `controller.protected.py`. Il bundle del coordinator utilizzato nella prova ha SHA-256 `2448275b2440d2ec8b82265b43768e44b9bd1b669b4bb0343e2a0f0accd50d89`. Il controller protetto ha SHA-256 `13c4310fab88ba74103b80542e2db92f626e8e6271bc9790aeb1e076e00b9e7e`.

- Se cade l’SSH, controlla la raggiungibilità e la chiave host con la stessa identità del servizio, poi riavvia `yed1z-cuda-lifecycle-tunnel.service`. Health sul loopback 28090 verifica anche il collegamento all’altro host.
- Se switch risponde 401 mentre health risponde 200, verifica i due EnvironmentFile privati e i nomi delle variabili. Dopo una rotazione coordinata, riavvia `aireward-node-agent` sul nodo e `yed1z-control-room` sul coordinator.
- Se il controller deve essere ritirato, ferma **solo** `aireward-node-agent.service` sul nodo. Project Maya è nell’unità distinta `maya-local-glm.service`. Per ripristinare il servizio protetto installa atomicamente `controller.protected.py` in `~/.local/bin/aireward-node-agent.py` con permessi 0751, verifica l’hash e riavvia l’unità con il suo drop-in `80-lifecycle.conf`. La precedente implementazione priva di autenticazione richiede una rete isolata. Ripubblicarla direttamente sulla LAN riaprirebbe il controllo anonimo.
- Se il coordinator deve essere ripristinato, confronta la configurazione corrente con `config.protected.json` e recupera soltanto i campi dei tre provider CUDA. La copia `config.before.json` conserva gli indirizzi precedenti e non contiene il riferimento alla credenziale. La migrazione non ha modificato lo schema SQLite e il ripristino del controllo non richiede il rollback del database.
