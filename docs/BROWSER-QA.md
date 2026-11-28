# Verifica nel browser reale

`scripts/browser-smoke.ts` esegue Chromium headless contro la vera `Application`, con API HTTP, bundle compilato e SQLite in una directory temporanea. Crea operatori, un viewer, un progetto, una conversazione privata e 205 attività storiche fittizie. Nessun account, motore di inferenza, nodo fisico o deployment di produzione viene contattato. Una chiamata al modello fa fallire la verifica.

Playwright è una dipendenza **opzionale di QA**, separata dalle dipendenze del prodotto. Con Node 24:

```sh
npm ci
npm run build
npm install --prefix /tmp/yed1z-browser-qa playwright
node /tmp/yed1z-browser-qa/node_modules/playwright/cli.js install chromium --only-shell
YED1Z_PLAYWRIGHT_ROOT=/tmp/yed1z-browser-qa/node_modules node scripts/browser-smoke.ts
```

`YED1Z_PLAYWRIGHT_ROOT` accetta la directory `node_modules` oppure la directory del pacchetto `playwright`. Senza la variabile viene cercato il pacchetto installato normalmente. Per usare un browser già installato, impostare `YED1Z_BROWSER_EXECUTABLE` al suo eseguibile effettivo; verificare che non sia un wrapper privo del binario sottostante. Chromium deve avere disponibili le proprie librerie di sistema.

Il report JSON è scritto in `release/evidence/browser-smoke.json`. `YED1Z_BROWSER_REPORT` può cambiare la destinazione. Include gli hash SHA-256 dei bundle realmente esercitati, i risultati per scenario, il browser, gli errori client e le richieste fallite. Il processo termina con codice diverso da zero per overflow del documento, dialoghi fuori dal viewport, errori JavaScript, errori HTTP o scenari falliti. Le interruzioni attese dei GET durante navigazione/chiusura di uno stream non sono errori di applicazione.

Per ispezione visiva locale:

```sh
YED1Z_PLAYWRIGHT_ROOT=/tmp/yed1z-browser-qa/node_modules \
YED1Z_BROWSER_SCREENSHOTS=/tmp/yed1z-browser-screenshots \
node scripts/browser-smoke.ts
```

Gli screenshot non entrano nel pacchetto release: restano artefatti di ispezione nel percorso scelto. Non usare una destinazione interna alla release.

Per aggiungere i controlli automatici di accessibilità, installare `axe-core`
nella stessa directory esterna e impostare `YED1Z_AXE_SCRIPT` al percorso di
`axe.min.js`. Il gate visita undici viste in tema chiaro a 1366 px e scuro a
390 px e fallisce se trova una violazione. Scrive anche un rapporto
`.accessibility.json`; i controlli incompleti rimangono da valutare manualmente.

## Cosa viene verificato

- Login e selezione del progetto; la conversazione privata non compare nel bootstrap dell'altro operatore.
- Saluto deterministico via UI/API, completato con zero chiamate al modello.
- Chat a 1366, 390, 320 e 480 pixel, in tema chiaro e scuro; contenuto lungo, composer e invio contenuti nel viewport.
- Wizard account Codex, Antigravity, API key e endpoint personalizzato, senza avviare login OAuth o discovery. Apertura da tastiera, Escape e ritorno del focus.
- Stato espanso delle capacità del modello, con prove assenti indicate come tali; HUD infrastruttura agli stessi quattro viewport.
- Preferenza di movimento ridotto: nessuna animazione in esecuzione anche se la preferenza applicativa era attiva.
- Caricamento delle attività oltre le prime 200, consultazione della più vecchia, download del dossier con la relativa evidenza e layout del percorso a tutte le larghezze.
- Bozza salvata sul coordinator e ripresa da una seconda tab autenticata sullo stesso utente.
- Picker espanso alle quattro larghezze: account fisso, rotazione degli account,
  alternative autorizzate e criterio di costo leggibili e modificabili.
- Venti delta SSE sintetici sul server reale: un turno precedente conserva nodo
  DOM, dettagli aperti, focus e selezione del testo mentre la nuova risposta si
  aggiorna. La prova non avvia inferenza.

I viewport da 320 e 480 pixel esercitano il bundle web a larghezza simile a una webview. **Non sono una sessione nativa dell'extension host di VS Code.** Il packaging VSIX è un gate distinto; una sessione reale dell'editor, OAuth, contesa GPU, latenza cloud e ricette di produzione richiedono il canary sul sistema di destinazione. Questa verifica non è una certificazione di accessibilità o della totalità dei percorsi UX.
