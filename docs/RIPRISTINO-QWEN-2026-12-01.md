# Ripristino Qwen su Dual Strix

Il gateway restituiva `409 LIFECYCLE_UNCERTAIN` per Qwen perché la
commutazione DeepSeek delle 09:09 aveva fermato Qwen e si era interrotta
durante il caricamento. Il worker remoto ha scritto il proprio ultimo
errore di connessione alle 09:16. Il bridge ha mantenuto la quarantena
su entrambi i gruppi di memoria.

Per riconciliare la commutazione sono stati verificati entrambi gli host,
il lock delle commutazioni, il cgroup del bridge, i job systemd, i
processi, i container e le porte del motore. Con esecutore terminato
e DeepSeek assente, il coordinator ha registrato `not_applied` e
il bridge `cancelled`. Una nuova richiesta autorizzata a `/api/switch`
ha avviato Qwen e ottenuto la conferma del modello atteso.

Il dashboard poteva interrompere anche uno switch già ammesso chiudendo
la sua connessione HTTP. Il coordinator ora conserva la prenotazione fino
alla ricevuta terminale per le attivazioni gestite dal controller.
L’attivazione mantiene la scadenza configurata e acquisisce una ricevuta
incerta se perde il contatto con l’esecutore. La riconciliazione aggiorna
subito i probe di carico delle risorse coinvolte.

## Prove

- L’endpoint pubblico `/v1/chat/completions` ha restituito HTTP 200 con
  contenuto e terminazione sia in JSON sia in streaming per il modello
  `qwen38-uncensored-gufo`. Le prove sono state ripetute dopo il rollout.
- Una fixture interrompe il socket del dashboard con uno switch in corso.
  Conferma una sola chiamata al nodo, la prenotazione fino al completamento
  e lo stesso esito terminale nel bridge e nel coordinator.
- 761 test, typecheck, build e smoke superati. Il VSIX ripacchettato contiene
  gli stessi 29 file del VSIX già installato.

Il ripristino del solo coordinator usa il drop-in precedente e verifica
il digest di `/health`. Il backup offline e i digest sono nel
[manifest](../release/manifest.json). Il rollback del software conserva
lo stato attuale del motore e le ricevute riconciliate.
