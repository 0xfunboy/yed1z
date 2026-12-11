# Contratto del verdetto di revisione — 11 dicembre 2026

Stato: incremento qualificato con limiti dichiarati. [Verbale verificato](../../release/evidence/yed1z-harness-review-verdict-2026-12-11/validation.json). I risultati precedenti restano attribuiti ai rispettivi sorgenti.

Il candidato `53c30c5`, runtime `0e0ca0ef6f7c`, ha eseguito una nuova missione produttiva in sola lettura. Il worker ha letto i due file previsti. Il revisore ha individuato l'indice delle ricevute, letto le due ricevute canoniche del worker e riletto indipendentemente entrambi i file. Tredici chiamate modello, nessuna scrittura o comando, nessuna approvazione richiesta.

Il risultato del modello conteneva `approved:true`, una sintesi positiva e un elemento in `issues` che descriveva il metodo di confronto: gli hash provenivano dal tool di lettura, senza un ricalcolo effettuato dal modello. Il parser trasformava qualsiasi lista `issues` non vuota in `approved:false`, mentre lo schema ammetteva quella combinazione. La missione è rimasta fallita; il suo esito non è stato riscritto.

## Contratto comune

- `issues` contiene difetti bloccanti o verifiche richieste ancora mancanti.
- `notes` contiene osservazioni non bloccanti ed è visibile nella conclusione.
- `approved:true` richiede `issues:[]`. Lo schema dei provider rappresenta questo vincolo.
- Il parser conserva il verdetto ricevuto e rifiuta una contraddizione, senza convertirla in successo o fallimento di merito.
- Nel ciclo comune degli agenti, una contraddizione consente una sola richiesta di chiarimento nello stesso tentativo, entro il budget e il numero di round già assegnati. Le ricevute restano nel contesto. Una seconda contraddizione blocca l'esecuzione.
- La correzione può confermare un difetto reale: in tal caso la missione resta fallita. Non si interpretano frasi per decidere automaticamente cosa sia bloccante.
- I gate delle approvazioni, delle verifiche eseguibili, della provenienza e dell'accesso alle ricevute restano separati e obbligatori.

## Qualifica eseguita e ambiti distinti

Il verbale collega test del parser e dello schema, ciclo HTTP fixture con correzione del verdetto e assenza di replay dei comandi, rifiuto di una seconda contraddizione e di un difetto confermato, verifica del budget del contesto, suite completa e riproduzione dei bundle. La nuova missione produttiva in sola lettura ha una propria identità e mantiene immutati i quindici file presenti. La correzione del verdetto è coperta dalla regressione deterministica; non si attribuisce al collaudo produttivo un ramo di riparazione non osservato. Le prove precedenti restano storiche.

Il browser JavaScript resta indisponibile. Il lavoro corrente non richiede altri comandi sudo o una migrazione della sandbox.
