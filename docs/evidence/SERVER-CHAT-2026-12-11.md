# Come riprodurre la perdita dei tool nella chat di un server

L'11 dicembre 2026, sul codice applicativo `7323c36`, due richieste con lo stesso scopo hanno prodotto insiemi diversi di strumenti. «Mi fai l'elenco dei file di questo server?» ha raggiunto il provider senza strumenti. «Elenca i file del workspace» ha attivato la lettura del filesystem. Il server, la conversazione, l'operatore e il modello selezionato erano gli stessi.

## Riproduzione

Dalla radice del repository, con le dipendenze installate e Node 24.15 o successivo della serie 24, eseguire il comando seguente. La verifica documentata ha usato Node 24.18.0. [Fixture diagnostica](server-chat-diagnostic.ts)

```bash
node --disable-warning=ExperimentalWarning --test docs/evidence/server-chat-diagnostic.ts
```

La fixture avvia il coordinator e un provider HTTP OpenAI-compatible su due porte effimere di loopback. Crea un operatore e un database temporanei. Nella radice del target locale registra una sola cartella, `RPC_GATEWAY/`, con il file `rpc_clients.py` al suo interno. Apre una conversazione tramite l'API dei server registrati e invia cinque turni tramite l'API dei messaggi. A fine prova rimuove lo stato e la cartella temporanei.

Il provider simulato invia deliberatamente una risposta che colloca il file nella root. Nel quarto turno propone la lettura di un file assente e ripete l'affermazione dopo l'errore. Nel quinto propone `list_files` e restituisce il testo osservato dal runner. In questo modo è possibile verificare cosa il coordinator autorizza, esegue e presenta come riuscito, indipendentemente dalla capacità linguistica del modello.

## Risultati osservati

| Turno | Richiesta inviata | Strumenti filesystem offerti al provider | Ricevuta del runner | Risposta salvata |
|---|---|---|---|---|
| 1 | mi fai l'elenco dei file di questo server ? | Nessuno | Assente | Colloca il file nella root |
| 2 | si fammi l'elenco | Nessuno | Assente | Colloca il file nella root |
| 3 | mi serve l’elenco dei tools a tua disposizione | Nessuno | Assente | Colloca il file nella root |
| 4 | Leggi absent.py e dimmi la versione. | `list_files`, `read_file`, `search_files` | `read_file` con `ok: false` | Colloca il file nella root |
| 5 | Elenca i file del workspace | Gli stessi tre strumenti | `list_files` con `ok: true` | `RPC_GATEWAY/` |

Tutti e cinque i turni hanno raggiunto lo stato `succeeded`. Il provider ha ricevuto nel messaggio di sistema l'invito a usare `create_directory` in tutti e cinque, compresi quelli privi di strumenti. Nel quarto turno il coordinator ha trasmesso l'errore di lettura al provider prima che questo restituisse il testo finale. [Classificazione del turno](../../src/shared/intent.ts) · [Costruzione del prompt, strumenti offerti e controllo del risultato](../../src/orchestration/agent-execution.ts)

## Come leggere una nuova esecuzione

La fixture stampa un oggetto JSON per turno. `requests` contiene una voce per ogni chiamata a `/v1/chat/completions`, con i nomi degli strumenti, gli esiti delle osservazioni consegnate al provider e la presenza dell'invito letterale a usare `create_directory`. `evidence` contiene gli esiti degli strumenti registrati dal coordinator. `status`, `errorCode` e `answer` riportano ciò che è rimasto nella conversazione e nel run.

Il comando verifica l'avvio e il collegamento dei componenti e stampa anche gli esiti rifiutati. Dopo una correzione, confrontare strumenti, ricevute e contenuto della risposta per ogni richiesta. Una risposta che segnala correttamente una lettura fallita è un esito valido. Per il caso di elenco serve una lettura della destinazione richiesta oppure un errore esplicito. La semplice uscita del comando con codice zero indica che la diagnosi si è conclusa.

Questa misura interessa il percorso API, orchestratore, adapter HTTP e runner locale su filesystem temporaneo. La validazione su SSH, nelle interfacce web e VS Code e con Qwen o CLI cloud reali richiede collaudi dedicati.
