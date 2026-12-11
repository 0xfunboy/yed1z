# Continuità del contesto degli strumenti

Stato: correzione nei sorgenti, qualifica e pubblicazione ancora da completare. Il coordinator in produzione usa il runtime `4b6279b551245dc4ac09c943162e430393cd71157efa39018badb5aaf1b21431`; l'estensione originale deve ancora ricevere il pacchetto della nuova consegna.

## Difetto osservato

Nella stessa conversazione privata di collaudo sono riuscite cinque letture con quattro provider e un comando approvato, con destinazione e contenuti verificati. La successiva ricerca Claude ha effettuato la ricerca nativa e letto una pagina, poi ha interrotto il turno con `CONTEXT`. La ricevuta della pagina conteneva 7.427 caratteri JSON: `excerpt`, `links`, metadati del documento e copertura. Il compattatore precedente riduceva solo il campo `output` quando era una stringa, quindi ignorava questa forma valida del protocollo.

La route non dichiarava una finestra di contesto: il limite effettivamente applicato era quello conservativo di 16.384 token, con 4.096 riservati alla risposta e margine del 15%. I limiti del provider non vengono aumentati o inventati per superare la prova.

## Contratto della correzione

La compattazione tratta sia il testo sia i payload JSON strutturati degli strumenti. Conserva coppie chiamata/risposta, argomenti originali, istruzioni, metadati di continuità del provider e metadati operativi dell'osservazione. I risultati canonici e le ricevute durabili restano immutati.

Un payload ridotto è dichiarato parziale, con hash distinti per l'osservazione originale, il payload originale e l'estratto fornito. Gli hash del documento e i campi di copertura conservati descrivono l'osservazione originale, non la porzione rimasta nel contesto. I riferimenti numerati alle fonti e la destinazione dell'operazione non vengono ricreati o rinumerati. Il modello deve consultare la ricevuta o un intervallo più mirato prima di usare dati omessi.

Un budget insufficiente per istruzioni, argomenti o metadati non comprimibili continua a produrre un errore esplicito. La compattazione non autorizza operazioni, non ripete comandi e non trasforma errori o esiti incerti in successi.

## Verifica e consegna

Le regressioni dedicate coprono la forma reale della pagina web, fonti numerate, output strutturati di squadra, risultati storici, molti campi brevi, Unicode, errori, immutabilità dei messaggi e budget impossibili. La qualifica completa deve registrare sorgente, runtime e componenti effettivamente costruiti.

Il nuovo collaudo conserva la conversazione e i journal precedenti. Il comando già eseguito rimane una prova storica e non viene rilanciato. Ricerche native, missione con approvazioni, riconnessione durante un effetto nuovo già previsto e privacy devono avere esiti effettivi. Prove UI, Desktop e runner precedenti sono riutilizzabili soltanto per componenti confrontati byte per byte, mantenendo le loro identità originali.

Il cutover conserva lo stato operativo corrente e usa il coordinator `4b6279b55124` come baseline di ripristino. Il rendering JavaScript isolato non è qualificato e resta indisponibile; HTML e PDF hanno prove separate. Il verbale finale deve sostituire questo stato provvisorio con risultati osservati, senza dichiarazioni anticipate di produzione.
