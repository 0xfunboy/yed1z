# Prove canoniche disponibili al revisore

Stato: correzione in verifica, consegna ancora aperta.

Il runtime `6a0c764d7478` ha completato pianificazione ed esecuzione della missione sul server GPU: ricerca del file, lettura, scrittura approvata, comando approvato eseguito una sola volta e consultazione di una fonte pubblica. Il revisore ha restituito un verdetto negativo valido. Quel run resta fallito e i suoi effetti riusciti restano registrati.

Il collaudo aveva un'incongruenza: vietava altri file ma il comando preparato creava intenzionalmente `command-once.txt`. Il modello ha segnalato correttamente questa differenza. La prova successiva deve dichiarare esplicitamente tutti gli effetti previsti e usare nomi nuovi; non deve ripetere scrittura o comando già completati.

È emersa anche una lacuna del contesto di revisione: la proiezione delle ricevute riportava stato e file modificati, ma non output, directory e codice di uscita del terminale. Lo strumento per consultare le ricevute storiche non dava accesso alle prove del run corrente. Il revisore poteva leggere i file, ma non aveva richiesto quelle letture. Nessuno strumento risultava negato.

La correzione rende disponibili osservazioni canoniche del comando e un lettore delle ricevute autorizzate al revisore. L'output è limitato e dichiara eventuali omissioni; hash del testo registrato e dell'estratto hanno significati distinti. Utente, conversazione, progetto, run, task e tentativo devono corrispondere. Il lettore dello storico conserva i propri confini. Leggere una ricevuta non esegue nuovamente l'operazione e non trasforma il report di un collega in una prova.

La qualifica richiede regressioni sulla provenienza, sui limiti degli estratti e sui rifiuti fuori ambito, seguite dalla missione reale con revisione dei file e della ricevuta del comando. Il collaudo conserva le diciotto esecuzioni precedenti e verifica un nuovo effetto esplicitamente descritto, nella stessa conversazione e cartella. Solo i risultati osservati possono chiudere consegna, riconnessione e privacy. JavaScript rimane indisponibile; Antigravity conserva il fallback di ricerca qualificato separatamente dalla capacità nativa.
