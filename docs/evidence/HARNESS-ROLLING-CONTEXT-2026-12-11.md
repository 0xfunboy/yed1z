# Budget del contesto durante le operazioni

Stato: correzione in verifica; consegna non ancora conclusa.

Il runtime `b8d089244866` ha pianificato una missione sul server GPU ed eseguito sei strumenti, comprese scrittura e comando approvati. Il processo è terminato una volta con exit code 0. La chiamata successiva al modello è stata fermata dal limite di contesto prima della revisione. Il run resta `interrupted`, le ricevute e i file rimangono conservati: non si ripetono gli effetti per recuperare una risposta.

Il prefisso iniziale della richiesta occupava 5.171 token stimati in una finestra configurata di 16.384. Le nuove chiamate e ricevute si aggiungevano a quel prefisso, mentre il riduttore poteva accorciare soltanto i risultati degli strumenti. Inoltre il conteggio precedeva la preparazione del trasporto CLI, che aggiunge istruzioni e struttura. Una riduzione dei soli estratti web non copre queste due cause.

Il contratto richiesto è comune a chat, planner, worker e reviewer: misurare la richiesta preparata per il trasporto effettivo, riservare risposta e protocollo, quindi ricompilare dagli input iniziali le sole fonti facoltative quando crescono i risultati correnti. Obiettivo, istruzioni obbligatorie, destinazione, autorizzazioni e argomenti delle chiamate restano preservati. Le omissioni devono apparire nel manifest del contesto; letture e permessi rimangono verificati. Se il minimo obbligatorio non entra, la chiamata non parte e le operazioni concluse non vengono ripetute.

La qualifica richiede prove deterministiche della richiesta completa e dei giri successivi con ricevute strutturate, seguite da una missione reale conclusa, revisione indipendente, riconnessione e privacy. La precedente interruzione rimane nel verbale. La correzione del solo osservatore SSE ha già superato una prova locale con EventSource e Chromium reali: un evento effimero con ID zero non azzera il cursore persistente. Questo non costituisce ancora una prova di riconnessione della missione interrotta.

JavaScript isolato resta indisponibile; non sono richiesti ulteriori interventi sudo per il rilascio del nucleo dell’harness.
