# Account e server remoti

## Account e connessioni

**Aggiungi account** apre il login del provider o il modulo della chiave API.
Per Antigravity, **Accedi con Google** avvia la CLI ufficiale con un profilo
isolato. Puoi lasciare vuoto il nome. Quando il profilo espone l’indirizzo
autenticato, yed1z usa la parte prima della `@`. Se l’indirizzo è assente,
usa un nome progressivo. **Modifica** consente di scegliere il nome, adottare
quello suggerito dal profilo e, per i provider API, sostituire la chiave.
Il salvataggio mantiene l’identificativo dell’account e dei modelli.

Il coordinator aggiorna accesso, catalogo e quote disponibili in background.
La sezione mostra lo stato e l’età dell’ultimo catalogo riuscito. L’intervallo
minimo è di quattro minuti per Codex e quindici per le altre sorgenti cloud
idonee, con una connessione per ciclo. Le sorgenti locali usano i controlli
di disponibilità del cluster. Il polling del catalogo lascia spenti i motori
in standby e conserva l’ultimo elenco riuscito se il provider è irraggiungibile.
Le prove del catalogo usano i runtime ufficiali e non avviano generazioni.

**Rimuovi da yed1z**, in **Modifica**, esclude l’account dalla scelta dei modelli,
dalla rotazione e dalle deleghe, elimina la chiave API salvata e conserva chat
e prove storiche. Per un login nativo conserva il profilo locale escluso dal
routing. La disconnessione dal servizio Google o OpenAI si gestisce presso
il provider. Una connessione in uso può essere rimossa a fine attività.

## Server remoti

Sul [Web](https://yed1z.ai/control#view=servers), apri **Server remoti** e scegli
**Connetti**. Il coordinator raggiunge il runner già autorizzato via SSH,
attesta la macchina e apre il browser delle cartelle. Puoi vedere le anteprime
dei file consentiti, copiare il percorso e usare **Usa questa cartella per il
progetto** per aggiornare l’associazione. I server omonimi mostrano la root
autorizzata. Il menu con i tre puntini contiene le azioni di gestione del
server e di importazione degli alias. In VS Code la connessione rimane in
**Remote Explorer**. Il pannello yed1z riusa la connessione dell’editor.

## Prove e rilascio

- 758 test, typecheck, build e smoke standalone superati. Il [rapporto Chromium](../release/evidence/human-ux-2026-12-01/browser-final.json) copre 51 scenari.
- Salvataggio del suggerimento e rimozione verificati su account di prova a 390 px sul Web e a 297 px nel VS Code ufficiale 1.148.0. Il profilo di prova è sintetico.
- Il [collaudo sul sito](../release/evidence/human-ux-2026-12-01/public-final.json) ha verificato il suggerimento in un profilo Antigravity esistente, il catalogo API pubblico e una connessione SSH a 02-EVO-X3 con elenco di cartelle reale. Nessuna generazione è stata avviata durante il collaudo.
- Il rollout ha conservato configurazione, credenziali e 142 record operativi. L’identità del runtime e quella del VSIX sono nel [manifest](../release/manifest.json).

Per ripristinare il coordinator, attendere la fine delle attività e degli
switch. Recuperare il drop-in precedente dal backup privato indicato nel
manifest, ricaricare systemd, riavviare l’unità e confrontare il digest di
`/health` con l’artefatto da ripristinare. La revisione è additiva e il
rollback del binario conserva lo stato operativo corrente. Il VSIX precedente
resta nella relativa consegna.
