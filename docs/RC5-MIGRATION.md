# RC5 · verifica di aggiornamento e ripristino

La prova locale parte dai moduli originali della **1.0.0-rc.4** ricevuta e apre
solo stato sintetico in directory temporanee. La RC5 conserva quelle identità,
aggiunge nuovo stato, chiude e riapre il database; infine ripristina la copia
precedente e la riapre con il codice RC4. Il rapporto contiene **227 invarianti
superate**, non 227 prove live sul cluster.

Ricevuta: [`release/evidence/rc5-upgrade-from-rc4.json`](../release/evidence/rc5-upgrade-from-rc4.json).
Include versione dei due runtime, hash dei moduli RC4 utilizzati, fasi, numero
di file nel backup ed esito di ogni invariante. Non contiene chiavi, token,
percorsi temporanei né contenuti del master key.

## Copertura aggiunta

| Stato | Verifica eseguita |
|---|---|
| Crediti quota | Le API RC4 creano una prenotazione non inviata e una inviata usando due account dello stesso proprietario e dello stesso dominio quota. Il ledger, le finestre e il contatore d'ordine arrivano byte per dato invariati alla RC5. |
| Recupero crediti | Il recupero annulla solo la prenotazione non inviata. Quella inviata diventa incerta e continua a pesare sul saldo: rimane una richiesta disponibile su due. Un secondo riavvio conserva lo stesso saldo. Una nuova prenotazione usa l'unica richiesta residua; un'altra viene respinta. |
| Identità e domini | Le ricevute conservano account, route e autore. Il collega non legge la ricevuta privata. Un account di un proprietario diverso, pur usando la stessa etichetta di dominio, conserva il proprio saldo. |
| RC e moduli | Le API RC4 creano un profilo, due distinte con versioni diverse dello stesso modulo e due pubblicazioni. Dopo aggiornamento e riavvio sono identici profilo, commit registrati, digest, prove associate, revisioni e storico. La vecchia distinta segnala una versione disponibile; quella corrente conserva lo stato verificato. |
| Pubblicazione | Un tentativo con revisione superata viene respinto. Ripetere la pubblicazione già applicata conserva revisione e storico. Il viewer legge le distinte condivise ma non può pubblicare. |
| Picker e bozza | La RC4 salva route, alternative autorizzate, strategia, ottimizzazione, budget, qualità minima e revisione. Un client con revisione superata non può cancellare routing o bozza. La RC5 applica una modifica valida da least-cost a fastest, conserva `maxWaitMs: 0` e mantiene la nuova scelta dopo restart. Il rollback restituisce la scelta RC4 originale. |
| Stato già coperto | Conservazione di utenti, chiavi personali e sessioni, credenziali cifrate, master key, profili nativi, configurazione, conversazioni, allegati, memorie e revisioni, chunk e vettori, checkpoint, prompt esatti, note, pubblicazioni del percorso e profili Git. Recupero di un'operazione sintetica interrotta senza replay. |

La fixture RC4 è isolata in
[`scripts/upgrade-fixtures/rc4.ts`](../scripts/upgrade-fixtures/rc4.ts).
Il percorso comune di backup, apertura, riavvio e ripristino rimane uno solo in
[`scripts/verify-upgrade.ts`](../scripts/verify-upgrade.ts).

## Ripetizione

Usare un archivio originale estratto in una directory distinta dalla RC5:

```bash
node scripts/verify-upgrade.ts \
  --baseline /percorso/sorgenti-RC4-originali \
  --output release/evidence/upgrade-from-rc4.json
```

Il comando legge il codice indicato come baseline. Crea e rimuove il proprio
stato temporaneo; non apre lo stato dell'installazione e non avvia un server.
I moduli e le dipendenze devono essere presenti per entrambe le versioni.
Se fallisce, restituisce un codice diverso da zero e una ricevuta con la fase e
l'invariante fallita. Un archivio RC4 privo delle API richieste fallisce il gate.

Sono ancora accettate baseline RC1, RC2 e RC3. Per quelle versioni i tre gate
specifici RC4 sono riportati come `not-applicable`, con motivazione esplicita;
non vengono creati artificialmente record attribuiti a una API precedente.
I record di contesto e bozza già introdotti in RC2 continuano a essere
verificati con i loro moduli originali. La versione del compilatore nel
manifest è confrontata con quella effettivamente salvata dalla baseline.
In questa sessione è stato eseguito il percorso **RC4 → RC5 → ripristino RC4**:
non era disponibile un checkout originale RC2 per ripetere anche quel percorso.

## Che cosa significa il ripristino

La copia completa viene effettuata **dopo `Store.close()`** e confrontata con
l'inventario dei file originali. Comprende database, master key, allegati,
profili e configurazione. Il ripristino usa una nuova directory e il codice
della baseline; non apre con RC4 un database già modificato da RC5.

Su un'installazione reale serve lo stesso principio: drenare o riconciliare le
operazioni, chiudere il coordinator, salvare lo stato completo e riavviare una
sola istanza. I journal dei runner remoti e le operazioni effettivamente ancora
in corso richiedono la loro verifica operativa. Ripristinare il backup annulla
gli aggiornamenti allo stato successivi a quella copia: non è una fusione dei
dati nuovi con il vecchio runtime.

## Limiti della ricevuta

Le quote sono osservazioni sintetiche, i profili OAuth sono file inerti e i
commit/digest nelle distinte sono metadati sintetici. Il gate verifica
persistenza, accessi, contabilità e storia; non certifica la correttezza di
un build, di una promozione Git, di una quota restituita dal provider o di un
deployment reale. Non effettua comandi Git, richieste di inferenza, login,
SSH, switch degli engine o modifiche al servizio di produzione.

Le prove live riportate nella documentazione RC4 restano evidenze storiche RC4;
non sono state ripetute durante questa verifica. Dopo il canary locale resta
necessario un passaggio sulla copia autorizzata dell'installazione, con le
dimensioni e le configurazioni reali del team, prima del cutover operativo.
