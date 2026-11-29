# Controllo condiviso della RTX 3090

Per le applicazioni esterne il catalogo e la generazione passano da [API dei modelli](https://inference.yed1z.ai/v1/models). Il monitor delle macchine si trova nella [dashboard](https://yed1z.ai/) e la scelta di progetto, modello e agente nella [Control Room](https://yed1z.ai/control).

## Porte e ricevute

| Ingresso | Cosa può fare | Come verificare |
|---|---|---|
| API pubblica | Generazione OpenAI-compatible, selezione degli alias autorizzati | Conservare la fine dello stream e la ricevuta del nodo per la richiesta |
| Bridge CUDA, loopback 28181 sul nodo | Inferenza sui mount Maya/Strata e ricette registrate di switch/stop. Il tunnel autorizzato espone lo stesso journal al coordinator. | Con la chiave di lettura del nodo interrogare `GET /health` e `GET /node/v1/jobs/{id}` |
| Controllo legacy CUDA sulla LAN, 8090 | `POST /switch`, `/api/switch`, `/stop`, `/api/stop` con il bearer originale | La risposta conserva il formato dell’agente. Usare `X-Yed1z-Job-Id` e `X-Yed1z-Node-Generation` per trovare la ricevuta sul bridge |
| Broker 28183, solo loopback CUDA | Il processo di controllo registra l’operazione presso la stessa autorità fisica. Il bridge gestito può delegare uno switch registrato al medesimo controllo. | Chiave del trasporto privata. Una richiesta ordinaria senza chiave riceve HTTP 401 |
| Maya/Strata, listener nativi 8080/8085 | API upstream e operazioni amministrative proprie dell’engine | Sono raggiungibili in LAN quando attive. Le loro chiamate dirette non partecipano al journal del bridge |

L’acquisizione del controllo fisico precede la chiamata al vecchio gestore. Un secondo client con la credenziale originale può ricevere HTTP 503 e `NODE_BUSY` quando il gruppo è occupato. In presenza di quarantena riceve HTTP 423. Attendere o ispezionare la ricevuta. La perdita del trasporto o una risposta ambigua dopo l’invio lasciano la risorsa in quarantena.

L’agente preesistente può restituire il successo HTTP di uno switch mentre il caricamento è in corso. Per l’esito definitivo attendere la ricevuta. Per un avvio a freddo il nodo verifica la scomparsa degli esecutori precedenti, la proprietà del socket da parte del PID avviato e lo stato caricato del modello atteso. Per un modello già residente verifica la stessa identità di processo, socket e modello prima e dopo. Per uno stop verifica i PID precedenti, la chiusura dei listener configurati e il riscontro idle del controllo. La generazione dell’autorità viene verificata di nuovo dopo le attese.

## Installazione sul nodo

Occorrono Linux con procfs accessibile al proprietario dei servizi, il bundle Node della release, Python 3 e la versione qualificata del controller aireward. Il wrapper usa il contratto del controller installato (`engine_pids`, `ENGINE_PROCESS`, payload JSON e messaggio di idempotenza). Qualificare qualsiasi modifica a quel contratto prima di aggiornare l’installazione.

1. Individuare i due servizi effettivi con `systemctl --user cat` e verificare l’ordine di tutti i drop-in. Salvare privatamente le unità e una copia SQLite coerente. Conservare il journal autorevole nel suo percorso persistente.
2. Distribuire in una directory versionata `dist/node-bridge.mjs`, `integrations/native-http/legacy_entry.py` e `integrations/native-http/yed1z_native_ingress.py`. Lasciare il programma Python originale e i launcher dei modelli nei loro percorsi.
3. Aggiungere al config del bridge `nativeAdmission.port`, `tokenEnv`, `resources` e `control`. Configurare `control.healthUrl` sul loopback dell’agente e per ogni modello `aliases`, `expected` e `modelsUrl` sul loopback dell’engine. Usare gli ID e la capienza del journal fisico già attivo. Ricette e mount esistenti conservano la propria configurazione.
4. Usare un file environment leggibile solo dal proprietario per fornire una credenziale casuale dedicata, ad esempio `YED1Z_NATIVE_ADMISSION_TOKEN` di almeno 32 caratteri, ai due servizi. Sul controllo indicare anche `YED1Z_NATIVE_ADMISSION_PORT` e `YED1Z_NATIVE_CONTROL_PATH` con percorso assoluto del programma originale. Il controllo conserva la sua credenziale privata `YED1Z_LIFECYCLE_TOKEN`. Impostare il comando del servizio su `/usr/bin/python3 /percorso/versionato/legacy_entry.py /percorso/assoluto/aireward-node-agent.py`.
5. Drenare richieste, journal, code e occupazione esterna. Arrestare il modello incumbent tramite il vecchio percorso qualificato, verificare idle e porte libere. Applicare i drop-in al bridge e al controllo durante la finestra riservata.
6. Verificare nel PID effettivo il digest del bundle, il valore del solo `YED1Z_NODE_CONFIG` e il nuovo titolare/generazione. Verificare che il broker sia in loopback e richieda la chiave, che il vecchio `/health` risponda con `X-Yed1z-Native-Admission: 1` e che una credenziale errata sullo switch riceva 401. Provare switch diretto e gestito, contesa contro una generazione pubblica, stop e ripristino del modello originale. Verificare ogni singolo ID di ricevuta.

Per eseguire in locale le regressioni del protocollo con processi e HTTP reali usare `node --test tests/native-admission.test.ts tests/node-bridge.test.ts` con Node 24. Il collaudo del servizio Linux deve osservare anche il processo, le porte e la risposta effettiva dei modelli.

## Ripristino

Drenare le nuove ammissioni. In caso di esito incerto mantenere il journal e la quarantena. Fermare i due servizi, verificare l’estinzione del precedente titolare e degli esecutori o la compensazione documentata. Rimuovere i soli drop-in appena aggiunti, ricaricare systemd e avviare i servizi precedenti con il medesimo journal e la credenziale originaria. Verificare il modello incumbent e i PID. Una riconciliazione richiede l’ID della ricevuta, la generazione corrente, il responsabile, la prova osservata e la conferma della terminazione. Conservare il database attuale e il backup per l’audit.

## Limiti di esclusività

Sul Dual Strix il bridge registrato usa un solo journal per entrambe le risorse. Il Qwen residente espone la porta interna 18562 su loopback di Strix 01. DeepSeek usa 18231 sul coordinator e il peer di calcolo quando caricato. Un processo locale o un tunnel SSH con accesso a un listener interno può contattarlo direttamente. Sulla RTX l’upstream 8080/8085 può ricevere richieste LAN anche da client che non usano il controllo 8090, e le API native di Maya/Strata hanno una propria semantica per annullamento e amministrazione. Il profilo di produzione usa quindi la modalità di residenza `observe`.

Per qualificare `guarded` occorre prima migrare i chiamanti diretti alle facciate registrate, verificare che i listener e i launcher raw siano inaccessibili all’intero insieme di client da arbitrare e provare capacità, contesa, perdita del tunnel e riavvio. La raggiungibilità del solo endpoint pubblico non misura l’esclusività dei due pool fisici.
