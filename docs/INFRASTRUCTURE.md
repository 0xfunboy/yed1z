# Diagnostica e manutenzione del server

Le chat private di un server configurato possono controllare lo stato della macchina anche dalla home SSH. La web app e l’estensione usano lo stesso coordinatore. Le interrogazioni riguardano il server selezionato nella chat. Per iniziare chiedi «Quali strumenti hai qui?» e controlla i nomi delle verifiche disponibili.

## Attivazione su un server SSH già registrato

1. Recupera gli identificativi del server e del target gestito dalla vista amministrativa dei server o dalla risposta autenticata di `GET /api/workbench/servers`. Controlla macchina e cartella autorizzata.
2. Integra la sezione seguente nella configurazione privata del coordinatore, sostituendo gli identificativi. Verifica prima sul nodo porta e rete attese. L’esempio abilita la diagnostica per gli amministratori. Non concede riavvii.
3. Distribuisci il coordinatore aggiornato con il suo bundle runner. Nel menu del server scegli **Aggiorna runner** e **Verifica e mostra anteprima**. Controlla identità, cartella, journal, impronta, deleghe e riavvii prima di confermare. Attendi che il server sia libero da attività in corso. L’installazione conserva lo stesso target e le chat esistenti.
4. Nella chat privata del server chiedi «L’RPC è sincronizzato? Quanto spazio libero c’è sul disco?». Apri le ricevute di **Stato RPC** e **Spazio su disco**. Verifica la catena attesa e il punto di montaggio effettivo. Una pagina pubblica raggiungibile da sola non misura la salute del nodo.

```json
{
  "serverInfrastructure": {
    "srv_esempio": {
      "targetId": "ssh_0123456789abcdef01234567",
      "policy": {
        "rpc": {
          "nitro": { "port": 8547, "chainId": 4663 }
        }
      }
    }
  }
}
```

Per una nuova macchina completa prima **Prepara server** per ottenere il target. I target statici usano invece `targets[].infrastructure` con il solo oggetto `policy` dell’esempio. Per limitare l’uso a un singolo server imposta anche `targets[].infrastructureServerId`. Su SSH configura gli stessi valori sul runner e sul coordinatore, con lo stesso target, nodo e root. Il protocollo richiede la funzione `infrastructure-v1` e impronte coincidenti. I target locali supportano solo le letture. Le sessioni editor «Questo PC» restano escluse.

## Cosa viene autorizzato

| Funzione | Dati restituiti |
| --- | --- |
| `system_info` | Sistema, uptime, CPU, memoria e misure GPU disponibili |
| `disk_usage` | Spazio alla radice, nella cartella e sui volumi locali selezionati, fino a 32 mount |
| `process_list` | Fino a 32 processi ordinati per memoria, senza argomenti o variabili d’ambiente |
| `network_status` | Stato delle interfacce e conteggi per famiglia di indirizzi |
| `container_status` | Fino a 32 container Docker visibili, con ID, nome e stato. Se manca il comando Docker o il socket di sistema, il runner aggiornato restituisce `available: false` e `containers: null`. Il numero di container resta sconosciuto. |
| `service_status` | Stato e contatori selezionati per un’unità systemd registrata |
| `service_logs` | Conteggio per priorità sugli ultimi 100 eventi visibili dell’ultima ora, senza messaggi grezzi |
| `rpc_health` | Chain ID, due campioni del blocco, sincronizzazione e peer disponibili |
| `infra_read_file` | Un documento pubblicato dall’operatore, su Linux, con alias e SHA-256 esatto |

Una policy assente disabilita gli strumenti. Una policy vuota abilita le prime cinque letture per gli amministratori. L’utente deve avere accesso al server e alla conversazione. Gli account con ruolo di membro o operatore richiedono anche `readers` con il loro ID e le sole letture concesse, per esempio `"readers": {"usr_esempio": ["disk_usage","rpc_health"]}`. Una delega a uno strumento copre **tutti** gli alias di quel tipo sul target. I lettori sono esclusi. Le attività con diagnostica non accettano deleghe ad altri account.

Le risposte degli strumenti entrano nel contesto del modello selezionato, anche quando il provider è cloud. Limita la pubblicazione a dati condivisibili con quel provider. Chi condivide in seguito il testo della chat può includere misure citate nelle risposte. Evita documenti con dati sensibili. Per pubblicare un file imposta in `files` un alias con `path` assoluto e `sha256` dei byte autorizzati. Sono ammessi testi UTF-8 fino a 16 KiB, con controlli sul percorso, sui collegamenti e sui contenuti. Una nuova versione richiede una nuova impronta e la riattivazione della policy.

Il controllo RPC usa solo HTTP verso `127.0.0.1` sul nodo e la porta registrata. Il modello non sceglie URL, credenziali, metodo o parametri. Il coordinatore può anticipare il controllo nelle richieste dirette con un solo alias disponibile. Il runner legge `eth_chainId`, `eth_blockNumber`, `eth_syncing`, `net_peerCount` e di nuovo `eth_blockNumber`. Due campioni identici in un intervallo breve non bastano a dichiarare il nodo fermo. Un metodo facoltativo assente resta indicato come non disponibile. Se mancano accessi o utility, correggi la configurazione sul server senza dare al runner privilegi aggiuntivi per comodità.

## Come YED1Z sceglie i controlli disponibili

Alla verifica della cartella il runner SSH aggiornato segnala al coordinatore se mancano `ps`, `docker`, `systemctl`, `journalctl` in `/usr/bin` o il socket `/var/run/docker.sock`. Questa verifica legge i metadati dei percorsi di sistema senza avviare programmi, aprire connessioni aggiuntive o installare software. Per i server locali registrati il coordinatore verifica direttamente gli stessi percorsi.

Per il turno corrente il modello riceve solo le funzioni autorizzate di cui risultano disponibili i prerequisiti o per le quali manca una verifica recente. Se manca Docker si può comunque controllare lo stato di un nodo tramite `rpc_health` e dell’eventuale servizio registrato tramite `service_status`. Il numero dei container resta sconosciuto. La presenza di un programma da sola non garantisce che il servizio sia attivo o che l’utente abbia i permessi necessari.

Le segnalazioni SSH valgono soltanto per la macchina e la configurazione verificate. Dopo un minuto serve una nuova verifica per applicare il filtro ai turni successivi. I runner precedenti continuano a controllare le operazioni al momento dell’uso. Se installi o attivi un prerequisito, verifica di nuovo la cartella e invia un nuovo messaggio. Ogni esecuzione resta soggetta ai permessi e alle approvazioni correnti.

## Manutenzione e revoca

Per consultare un servizio registra in `policy` una voce come `"services": {"gateway": {"unit": "gateway.service", "user": true}}`. Il flag `user` seleziona il gestore systemd dell’utente. Il gestore predefinito è quello di sistema. Aggiungi `"restart": true` solo per unità fidate. Verifica anche che eseguibili, configurazione e dipendenze del servizio siano protetti dalle modifiche degli utenti meno privilegiati.

Un amministratore può inviare **riavvia servizio gateway** come richiesta autonoma in una chat abilitata alle azioni. La modalità Manuale richiede una decisione sulla singola operazione. In modalità Automatica occorrono sia il permesso comandi del turno sia `"automatic": true` sulla stessa unità per procedere senza popup. L’esecuzione usa i permessi già presenti sul runner SSH, senza sudo. Nessuna opzione abilita comandi di sistema arbitrari o la scrittura libera fuori cartella. In caso di timeout o esito incerto controlla il servizio e riconcilia la ricevuta prima di un altro intervento.

Per revocare l’accesso su un target gestito rimuovi l’associazione da `serverInfrastructure` e ricarica il coordinatore. Se la configurazione cambia, le vecchie autorizzazioni restano inattive fino a una nuova installazione verificata. Per i target statici aggiorna entrambe le configurazioni. Conserva journal e generazione del runner.
