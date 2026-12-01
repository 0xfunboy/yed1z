# Catalogo Antigravity dopo il login — 1 dicembre 2026

Il selettore della singola connessione distingue il catalogo restituito dal
provider dai modelli attivi nella chat. Un login riuscito aggiorna il catalogo,
ma non annulla un'archiviazione precedente. Prima della correzione, il selettore
eliminava i modelli archiviati prima di contarli: poteva quindi mostrare «0
modelli» anche con un catalogo correttamente recuperato.

## Percorso utente

1. In **Modelli e account**, aprire **Scegli modello** della connessione.
2. Leggere il numero di modelli nel catalogo e quello dei modelli selezionabili.
   Un modello archiviato, tuttora presente e compatibile con il progetto offre
   **Attiva e usa in chat** al titolare autorizzato dell'account.
3. La scelta attiva soltanto quel modello. La chat mantiene l'account scelto;
   gli altri modelli archiviati e gli altri profili rimangono invariati.
4. I modelli assenti dall'ultimo catalogo rimangono in una sezione storica
   espandibile, disabilitati e con il motivo visibile.
5. **Aggiorna catalogo** interroga la stessa connessione. **Verifica account**
   apre la sua configurazione: nessuna nuova connessione viene creata dal retry.

Il catalogo non certifica la generazione, la quota o la disponibilità degli
strumenti. Un vincolo del progetto, del ruolo o dell'isolamento viene mostrato
senza far sparire il modello. Web e plugin VS Code usano lo stesso selettore,
nelle rispettive shell. Un cambio di identità o progetto invalida una selezione
ancora in attesa; non viene applicata alla nuova conversazione.

## Osservazione live e limiti

Il nuovo login effettuato dall'utente riutilizza la connessione principale.
L'identità corrente è stata confrontata privatamente con quelle che l'utente
aveva chiesto di disconnettere: non coincide. Nessuna credenziale precedente è
stata recuperata. Questo aggiornamento non richiede un nuovo login.

La discovery ACP ripetuta il 1 dicembre restituisce **Gemini 4 Hydrogen**.
Il comando ufficiale `agy models`, interrogato senza prompt, restituisce la
stessa famiglia con livelli Low, Medium, High e XHigh. Le altre sei voci
storiche della connessione non sono presenti nel catalogo osservato. Non vengono
aggiunti Sonnet, Opus o altri modelli sulla base di nomi storici.

Queste sono verifiche del catalogo, non prove di generazione. L'incremento non
cambia le regole dei profili personali Antigravity, i contratti delle API, lo
schema SQLite, il runner o i bridge. Le informazioni del precedente handoff
sui tre profili disconnessi descrivono il 30 novembre, prima del nuovo login
effettuato dall'utente il 1 dicembre.

## Consegna e ripristino

Le identità del runtime e del VSIX e le prove ripetute sono registrate nel
[manifest corrente](../release/manifest.json). Il rollback dell'interfaccia
deve conservare lo stato corrente, incluso il nuovo login e le scelte esplicite
successive dell'utente. Non ripristinare il database o i profili da un backup
anteriore per annullare una modifica dell'interfaccia.


## Qualifica effettiva

| Prova ripetuta | Esito |
|---|---|
| Architettura, TypeScript, suite e build | 751/751 test; nessun fallimento o skip. |
| Smoke standalone e VSIX | Superati; 27 file installati confrontati con il VSIX. |
| Chromium, regressioni generali | 51/51. |
| Chromium, catalogo con HTTP/SQLite reali | 6/6; inclusi owner, storico, refresh e attivazione. |
| VS Code ufficiale 1.148 | 6/6; pannello 297 px, RPC, refresh e selezione pinned persistita. |
| Sito pubblico | 12/12; identità, dashboard, API modelli e catalogo reale; nessuna attivazione o inferenza. |
| Conservazione al cutover | 134 record canonici, sessioni, valori segreti, configurazione e nuovo profilo OAuth preservati. |

Le categorie sono distinte. Le prove positive di attivazione usano account
sintetici. Il controllo VS Code ha prima verificato il rifiuto in un workspace
non attendibile, poi autorizzato esplicitamente la sola cartella fixture.
A 320 px anche i comandi sotto lo storico espanso sono raggiungibili tramite
scroll e tastiera. Nessuna modifica CSS è stata necessaria.

![Catalogo in Chromium con dati sintetici](../release/evidence/antigravity-picker-2026-12-01/picker-geometry-1366.png)

[Report Web](../release/evidence/antigravity-picker-2026-12-01/browser-picker-report.json) ·
[Report VS Code](../release/evidence/antigravity-picker-2026-12-01/native-picker-report.json) ·
[Report pubblico](../release/evidence/antigravity-picker-2026-12-01/public-report.json).

Rollout del **1 dicembre, 06:29 Europe/Rome**, servizio utente
`yed1z-control-room.service`, porta 8081; ingresso API 18561.
Sorgenti `e122553`, runtime `14ec401`, CI verde.

```text
Runtime: 76d97bef9edcf16f7a72f794d957bd92232e758316286fa204ac996a7526206e
VSIX:    ed9514252bfff2b4d7d5eea536e5bca801526b3f8d2aaf3d5100edd4cc86e9ea
```

Sono cambiati soltanto `web/app.js` e `web/index.html` rispetto ai byte runtime
precedenti e agli asset del VSIX precedente. Gli asset VS Code versionati nel
checkout, rimasti indietro rispetto al precedente VSIX qualificato, sono stati
riallineati. Server, runner, bridge e sei file della dashboard sono identici.

Il primo cutover ha attivato il rollback automatico: il controllo QA confrontava
byte cifrati che il bootstrap ricifra con un nonce nuovo. I sei valori segreti
sono stati confrontati privatamente e risultano invariati; non sono stati
registrati nelle prove. Corretto il confronto QA, il secondo cutover ha superato
i controlli. Il primo ripristino ha attestato il digest precedente su health;
nessun database o profilo è stato ripristinato dal backup.

Backup privato corrente:
`/home/funboy/.local/share/yed1z-private-backups/antigravity-picker-20261201T062951/`.
Runtime immutabile nella directory `runtime/76d97bef…` della consegna
`/home/funboy/yed1z-lab/consegne/2026-12-01-antigravity-picker/`.
Per il rollback UI, a servizio drenato ripristinare il drop-in
`zzzzz-rc6-verified.conf` dal backup corrente, eseguire daemon-reload e restart,
e verificare il digest precedente `21c0b7e5…`. Conservare lo stato corrente.
Ripristinare anche il VSIX precedente se necessario. Dopo l'installazione di
qualsiasi VSIX eseguire **Developer: Reload Window** nelle finestre aperte.


## Archivio completo

`/home/funboy/yed1z-lab/consegne/2026-12-01-antigravity-picker/yed1z-control-room-1.0.0-rc.6-antigravity-picker-a4bf0ec.zip`

SHA-256: `119c84ed78d90834ea24691f64d31212187cdab3e1b4e088e7123f2506267ab0`.

Esportazione `a4bf0ec`, 824 file verificati oltre alla lista dei checksum, VSIX incluso. Le evidenze e i bundle storici della precedente consegna sono conservati. I commit successivi registrano questi metadati senza cambiare il runtime.
