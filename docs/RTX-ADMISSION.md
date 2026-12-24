# Ammissione di aireward-llm nel gateway YED1Z

Il gateway sceglie fra le destinazioni autorizzate usando le stesse regole per la chat e per le API. [Dual Strix](DUAL-STRIX-ADMISSION.md) e RTX 3090 hanno registri indipendenti. Una richiesta che occupa la RTX impedisce cambi e generazioni concorrenti sulla stessa scheda, anche se le richieste indicano modelli diversi. Gli Strix possono restare disponibili. Il cambio di modello o di provider segue le autorizzazioni della richiesta e la politica di coda e quote già configurata.

## Configurazione

| Destinazioni | Profilo richiesto | Risorse esclusive |
|---|---|---|
| Qwen4, DeepSeek 1214 Maya XS e GLM Flash su aireward-llm | `rtx-3090-v1` | `cuda3090-memory` |
| Gufo e DeepSeek 1214 StrixFold | `dual-strix-v1` | `strix01-memory` e `strix02-memory` |

Sul bridge impostare il profilo in `pressureGuard.profile` e in `YED1Z_REQUIRE_PRESSURE_GUARD`. Sul gateway usare per ciascun provider `loadProbe.kind=json`, il relativo `loadProbe.pressureProfile` e la sonda autenticata `/load`. Verificare che gli identificativi dei motori coincidano con quelli dichiarati nelle azioni di attivazione. Conservare file privati e chiavi sul nodo, fuori dal repository. La chiave del motore locale si legge su richiesta dal file privato tramite `secretFile` e `modelsSecretFile`. I due percorsi devono coincidere.

Il gateway scarta letture scadute, profili errati, nodi incompleti e contatori incoerenti. Il bridge della RTX verifica di nuovo le condizioni dopo la prenotazione esclusiva e prima di inviare un cambio. Le rotte del modello, gli alias e le richieste di controllo registrate dell’agente nativo condividono la prenotazione. Le letture simultanee dello stato possono condividere un solo campione per un secondo. Il tempo massimo della rilevazione locale è 800 ms.

## Interpretazione dei segnali

- Con un modello in memoria, il bridge verifica il processo CUDA, il servizio proprietario della porta, l’identità del modello, gli slot e l’eventuale coda Maya. Una scheda già allocata può eseguire il modello residente. Sono richiesti almeno 96 MiB liberi e utilizzo inferiore all’80%.
- Con scheda vuota o per il passaggio a un altro motore occorrono 24.000 MiB di VRAM utilizzabile. Per il cambio sono richiesti anche 4 GiB di swap libera, PSI memoria full su 10 secondi inferiore all’1% e 32 GiB di RAM per Qwen4 o 115 GiB per Maya. Il calcolo include solo la memoria GPU e le pagine anonime recuperabili dal motore uscente identificato. Se il margine manca soltanto per un cambio, `pressure.blockedSwitches` indica quali modelli attendono. Il modello residente resta utilizzabile se le altre verifiche passano.
- Il bridge ferma le ammissioni a 84 °C, sotto 8 GiB di RAM disponibile, sotto 256 MiB di riserva della zona Normal o con PSI full a 10 secondi almeno al 5%. Sotto 20 GiB di RAM bastano PSI almeno allo 0,5% o meno di 3 GiB di swap libera.
- Un processo estraneo, un errore della sonda o un motore non identificato sospendono le nuove richieste. Queste anomalie da sole non autorizzano lo scaricamento di un modello.

## Recupero

Con pressione persistente di RAM, swap, PSI o temperatura il supervisore richiede due rilevazioni distanziate, lo stesso residente inattivo e un registro senza attività né esiti incerti. Ripete il controllo sotto prenotazione. Dopo un arresto ordinato richiede ricevuta dell’agente e verifica della memoria GPU, quindi applica una pausa persistente di dieci minuti. Se manca la prova dopo l’invio, la GPU rimane in quarantena.

Verificare il motivo in `/load` e gli eventi `node.pressure` e `node.pressure_release`. Per una lettura mancante controllare tunnel, servizio, chiavi, driver e identità del processo. Per una ricevuta incerta verificare sul nodo che l’esecutore abbia terminato, poi riconciliare il registro con le prove osservate. Conservare sempre il registro, anche durante il ripristino di un bundle precedente. Aggiornare insieme il profilo del gateway e i bridge a code vuote. Dopo un riavvio controllare generazione, storico, quote, identità del residente e tutti i provider.

## Confine della protezione

I limiti sono preventivi e specifici di questa macchina. La memoria futura di un kernel GPU non è prevedibile con certezza. Usare il gateway per Codex e per le API interne ed esterne. Un client che raggiunge direttamente una porta del motore, o un processo avviato fuori dai servizi registrati, può aggirare la prenotazione. La sonda può rilevare lavoro estraneo già in corso. L’isolamento delle porte native e dei processi richiede anche controlli dell’host.
