# Contratto del pianificatore nelle missioni

Stato: correzione in verifica. Il runtime pubblico `fd6933fcbeac` ha completato otto scenari funzionali nella stessa conversazione; la missione successiva è fallita prima di avviare un worker. Questo documento non attesta ancora una consegna riuscita.

## Difetto osservato

Il coordinatore chiedeva al pianificatore un oggetto JSON con `tasks`, ruoli e dipendenze. Il trasporto comune delle CLI aggiungeva invece un'istruzione finale e uno schema che ammettevano proposte di strumenti, una risposta `answer` o una revisione. Non aveva un contratto per il piano. I due tentativi hanno restituito risposte valide per quel trasporto ma inutilizzabili per `parsePlan`; il tentativo di correzione conservava lo stesso conflitto.

Il pianificatore ha effettuato letture e consultazioni pubbliche, poi ha spiegato di non poter scrivere. Non è stato creato alcun worker: sette chiamate al modello, zero approvazioni e zero operazioni con effetti. La riconciliazione ha verificato l'integrità dei file di prova e l'assenza degli output previsti dalla missione. Il comando riuscito in un turno precedente resta registrato e non deve essere ripetuto.

## Contratto atteso

Il trasporto distingue risposta, piano e revisione. Schema, istruzioni e decodifica devono concordare sul risultato della fase corrente per tutti i provider che usano il ponte degli strumenti. Il pianificatore assegna il lavoro e può raccogliere osservazioni per prepararlo; le richieste di modifica competono al worker autorizzato.

Ruoli, modelli disponibili, dipendenze e budget rimangono soggetti all'ammissione del coordinatore. Un piano non concede permessi. Il worker usa lo stesso registro degli strumenti della chat; scritture e comandi restano proposte con approvazioni e ricevute. Una risposta testuale o un output non valido non diventano effetti.

## Qualifica e continuità

La regressione deve attraversare il trasporto effettivo dello schema, la correzione limitata di un piano invalido, l'ammissione del worker e una scrittura approvata. Il collaudo live riprende la stessa conversazione privata e cartella, dopo la riconciliazione dei diciassette run precedenti, ed esegue soltanto la missione ancora incompleta. Le prove precedenti conservano la propria revisione e il proprio runtime.

La chiusura richiede file e comando verificati, riconnessione del browser durante l'esecuzione, protezione della chat privata e attivazione del VSIX qualificato nell'editor originale. Il browser JavaScript rimane indisponibile; la ricerca Antigravity ha una prova funzionale tramite il coordinatore, non una qualifica della ricerca nativa. Questi limiti restano espliciti nel verbale finale.
