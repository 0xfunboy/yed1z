# Contesto minimo e trasporto delle ricevute

Stato: correzione in verifica; consegna non ancora conclusa.

La missione sul runtime `50f386a1caac` ha completato sette strumenti, inclusi una scrittura e un comando approvati. Prima della chiamata successiva il controllo del contesto ha interrotto il worker. Il comando è stato eseguito una sola volta; file e ricevute sono conservati. Il revisore non era ancora partito.

La ricostruzione offline coincide con il prefisso e con i digest degli argomenti e dei cataloghi reali. Con finestra 16.384 e riserva di risposta 4.096, il budget di input è 9.830 token stimati. Il prefisso obbligatorio e le sette ricevute occupavano 10.057 token nel trasporto, anche dopo gli estratti dichiarati. Inoltre sottrarre l'eccesso del trasporto dai token logici del prefisso poteva saltare una soluzione valida: una regressione separata dimostra questo falso rifiuto.

Il compilatore espone una variante senza fonti facoltative, mantenendo istruzioni, obiettivo, provenienza e allegati obbligatori. Il pianificatore del budget misura questa variante prima di dichiarare la richiesta impossibile. Il trasporto incorpora oggetti e array JSON direttamente soltanto se la loro serializzazione restituisce esattamente il testo originale. JSON non canonico, valori scalari e testo restano invariati. Argomenti, ricevute persistenti, autorizzazioni e finestra del modello non cambiano.

Le riproduzioni della richiesta con sette ricevute e della precedente con sei entrano nel budget con la correzione. Queste prove sono offline e non certificano la missione completa: occorrono ancora qualifica del candidato, cinque letture reali attraverso quattro provider, nuova missione con effetti distinti, revisione, riconnessione e privacy. I tentativi falliti mantengono le proprie identità. Il rifiuto `ACTIVE_RUN` del collaudo precedente è documentato separatamente come errore nell'ordine delle operazioni di prova, senza nuovo run o effetto.

JavaScript isolato resta indisponibile. Le prove precedenti su interfaccia, Desktop e runner conservano i digest originali e possono essere riutilizzate soltanto per componenti identici.
