# Continuità dell’API Qwen per Cooper

Il client Copilot Chat continua a usare `qwen38-uncensored-gufo` su
`https://inference.yed1z.ai/v1/chat/completions` con la chiave già configurata.
Quando il modello è in standby, la richiesta attende l’ammissione sui due
Strix e il gateway lo carica. Le missioni dell’harness e l’API condividono
l’ammissione. Una richiesta resta in coda entro la scadenza prevista mentre
un’altra occupa la risorsa. Lo stream invia keepalive durante l’attesa.

## Causa e correzione

La sera del 3 dicembre il bridge ha perso l’osservazione della generazione
`96d55219-84e7-42b0-8400-e2121c81aff9` dopo circa 60 secondi. La ricevuta
incerta ha bloccato nuove ammissioni in entrambi i gruppi Strix, anche dopo
il riavvio del bridge. La causa esatta della disconnessione originaria è
ignota. Prima della riconciliazione sono state verificate la fine dell’esecutore
su entrambi i nodi e l’assenza di attività ammessa. Il ripristino ha lasciato
che fosse una normale richiesta pubblica a ricaricare Qwen.

Il bridge ora conserva l’ammissione e osserva il flusso del motore anche
quando il client chiude il proprio socket. Con l’esito terminale registra
la ricevuta e libera la risorsa. Se il nodo rifiuta una commutazione per
contesa prima dell’avvio, il gateway può accodare di nuovo lo stesso modello
entro la scadenza. La perdita di contatto con un motore già avviato senza esito
terminale confermato mantiene la quarantena, così uno switch incompatibile
non può interrompere un calcolo ancora in corso.

## Prove in produzione

| Caso | Esito dopo il rollout |
|---|---|
| `GET /v1/models` | HTTP 200, alias `qwen38-uncensored-gufo` presente |
| Qwen spento, richiesta SSE pubblica | HTTP 200, caricamento su richiesta e `[DONE]` in 27,323 s |
| Qwen già caricato, richiesta JSON pubblica | HTTP 200, contenuto e terminazione in 240 ms |
| Disconnessione dopo il primo contenuto | Ricevuta ancora `running` dopo la chiusura, poi `completed` nella stessa generazione |
| Nuova richiesta durante la generazione precedente | Keepalive durante la coda, HTTP 200 e `[DONE]` in 15,724 s, zero ricevute incerte |
| Compatibilità delle chiavi | Utenti, associazioni e ricevute di migrazione identici prima e dopo, con tre associazioni legacy attive per Cooper |

I tempi sono singole osservazioni sul cluster. Le richieste pubbliche sono
state eseguite con una credenziale autorizzata del proprietario. La sessione
Copilot e le chiavi private di Cooper non sono state usate per il collaudo.
Le fixture verificano anche un secondo operatore, la contesa durante una
commutazione e la disconnessione durante il prefill. Typecheck, 765 test,
build, smoke e packaging VSIX superati. Il VSIX ricostruito contiene gli
stessi 29 membri del pacchetto già qualificato.

## Runtime e ripristino

Il coordinator `yed1z-control-room.service` e il bridge
`yed1z-strix-admission.service` usano i bundle di `74d6e56`. L’health pubblico
attesta il digest `2a956e5e2875ed007c8bcc272792c5ef685264e53732df654cb90922e7b7957f`.
Configurazione e associazioni delle chiavi sono state preservate. Il bridge
ha conservato il journal avanzando dalla generazione 7 alla 8.

Per un rollback fermare le nuove richieste e verificare che coordinator e
bridge siano inattivi rispetto alle ammissioni. Ripristinare i due drop-in
dal backup privato del rollout e conservare database e journal correnti.
Avviare prima il bridge e poi il coordinator. Verificare il digest precedente
`231cca7145388dbfd0fd0b91735ae4c5904dff988e225a7a3ba212ff195f302d` a `/health`,
le ricevute del bridge e una risposta pubblica Qwen. Il backup offline dello
stato è riservato al ripristino di emergenza.

[Manifest e risultati](../release/manifest.json) · [Invarianti di prodotto](PRODUCT-INVARIANTS.md#modelli-account-e-risorse)
