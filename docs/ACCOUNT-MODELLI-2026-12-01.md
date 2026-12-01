# Account, modelli e quote

Aggiornamento distribuito il 1 dicembre 2026 alle 07:44 Europe/Rome.

- In **Account e connessioni → Codex**, **Aggiorna modelli e quota** legge
  il catalogo e la quota con il profilo selezionato. Il servizio usa la CLI
  ufficiale 0.172.0. Sul profilo principale ha recuperato dieci modelli e una
  finestra di quota. La CLI precedente 0.153.4 ne enumerava quattro.
- Il coordinator ricontrolla i profili Codex collegati dopo quattro minuti
  dall'ultimo tentativo, uno per ciclo di un minuto. Un account occupato
  viene ricontrollato quando si libera. Un catalogo parziale conserva
  l'ultimo elenco completo. La data della quota indica l'ultima misura
  effettivamente ricevuta dal runtime.
- Il picker mostra il limite della CLI sui progetti eseguiti via SSH e
  rimanda alla configurazione del workspace. Per usare Codex CLI scegli un
  progetto con cartella locale autorizzata sul coordinator. Per lavorare
  sulla cartella SSH puoi usare un modello via API.
- **Gemini 4 Hydrogen** raggruppa le due fonti viste in produzione.
  GemRouter è disponibile tramite il suo account API. Antigravity espone
  lo stesso modello nel catalogo personale. Se è archiviato, apri quella
  fonte e scegli **Attiva e usa in chat** per fissare il profilo alla chat.
  Le quote compaiono solo quando la fonte le comunica.
- **Antigravity → Aggiungi account → Accedi con Google** crea un profilo
  isolato e avvia l'accesso tramite la CLI ufficiale. Il nome è facoltativo.
  **Verifica account** lavora sul profilo scelto. Ripetere la stessa richiesta
  riprende il collegamento già avviato.

Il primo controllo programmato in produzione ha recuperato GPT‑6.2 Sol/Astra,
GPT‑6.1 Terra/Sol, GPT‑6 Astra/Sol/Luna e GPT‑5.6 Sol/Terra/Luna. È riuscita
anche una breve risposta GPT‑6.2 Sol attraverso l'adapter ufficiale con il
profilo Codex già collegato. Il completamento OAuth di un nuovo profilo
Antigravity resta a carico del titolare. Le prove di aggiunta usano una
fixture ACP e nessuna generazione Antigravity.

Il servizio usa il pacchetto ufficiale `@openai/codex@0.172.0` nel proprio
`PATH`. Il percorso è riportato nel [manifest](../release/manifest.json).
Per ripristinare il runtime precedente dopo aver drenato il servizio,
ripristina il drop-in `zzzzz-rc6-verified.conf` dal backup del rollout.
Esegui `systemctl --user daemon-reload` e riavvia `yed1z-control-room.service`.
Verifica il digest precedente su `/health`. Il drop-in ripristina anche la
versione Codex precedente. Conserva lo stato corrente e i profili.


La suite ha superato **755 test**. Passati anche build, smoke e VSIX,
51 scenari Chromium generali, 2 percorsi mirati Web, 2 nel VS Code ufficiale
1.148 a 297 px e 4 verifiche sul sito pubblico. Installazione VSIX verificata
su 27 file. Esegui **Developer: Reload Window** per ricaricare il pannello.
Il rollout ha conservato 134 record canonici, sessioni, configurazione,
segreti e profilo OAuth corrente. La prova editor ha verificato il rifiuto
nel workspace non attendibile e ripetuto i flussi in un'istanza QA isolata
con trust disabilitato.

Runtime `4778c3c`, sorgenti `dcd1ac2`.
Digest `b5513927767b79a19515b0d5d1a629d1baa51d67d328c05b24f63ae67f41a7d9`. [CI](https://github.com/0xfunboy/yed1z/actions/runs/46592695931).
