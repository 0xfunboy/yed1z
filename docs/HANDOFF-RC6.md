# Handoff RC6 · installazione, test del team e rollout

> Documento della confezione RC6 originale. Per l’installazione del team, le correzioni successive e le prove realmente eseguite il 29 novembre consulta [Rollout RC6](ROLLOUT-RC6.md) e [Audit del team](AUDIT-RC6-TEAM.md). Le affermazioni qui sotto mantengono il perimetro storico della confezione.

## Consegna e base

Versione `1.0.0-rc.6`, costruita dai sorgenti RC5 `main-b479a3c` allegati e dai
tre audit operativi ricevuti. [Matrice del lavoro](REQUISITI-RC6.md),
[verifiche ripetibili](VERIFICA-RC6.md), [manifest](../release/manifest.json).
Il manifest e `dist/build.json` sono l'autorità per commit, versione, digest
runtime e VSIX: non usare i numeri del precedente `ROLLOUT-RC5.md` per attestare
la RC6.

Lo ZIP comprende sorgenti, bundle standalone, VSIX, documentazione, prove,
patch dalla base e bundle Git. L'ID dell'estensione resta `funboy.haloforge`.
Il pacchetto non include stato operativo, segreti, account nuovi o login.
Il ramo del team non è stato pubblicato o aggiornato da questa sessione.

## Cosa cambia nell'uso quotidiano

La chat è il punto centrale della Control Room. Lo stato di esecuzione è compatto;
i dettagli della squadra, del task, del contesto, delle prove e del routing si
aprono quando servono. Temi e spaziature sono più sobri. La dashboard principale
e i suoi asset restano quelli ricevuti.

La ricerca dello storico raggiunge le chat vecchie e carica solo le pagine utili.
Nelle missioni puoi configurare un profilo di ruoli e budget, aprire la discussione
di un task e condividere il controllo con un collega. La membership di progetto
consente collaborazione; i comandi su una missione altrui richiedono una delega
esplicita. La delega di rilascio è distinta dalla possibilità di dare istruzioni.

Con Git locale e isolamento abilitato, più writer possono lavorare su checkout
separati. Il coordinator integra i risultati nel candidato della missione e
richiede una revisione e verifiche sulla combinazione. In caso di conflitto
conserva il lavoro e si ferma prima di proclamare una consegna riuscita.

La distinzione tra account collegato, chat verificata e strumenti verificati è
effettiva. Una prova strumenti fallita non cancella una chat riuscita. Un errore
di sospensione/termini del provider non viene trattato come credito esaurito.
Leggere [RC6-PROVIDERS.md](RC6-PROVIDERS.md) prima di aggiornare i pool Antigravity:
profili personali o non qualificati sono esclusi dall'orchestrazione e dalla
rotazione automatica. I profili e i titolari vengono conservati.

## Verificare il pacchetto

Dalla radice estratta:

```bash
sha256sum -c release/SHA256SUMS
node --version
node dist/cli.mjs help
```

La build di consegna usa Node 24.22.3. L'app richiede la serie Node 24 indicata
in `package.json`; per riprodurre le prove usare la versione di consegna. Per i
writer paralleli il Git del coordinator deve supportare `merge-tree --write-tree`
con `--merge-base`; l'assenza della capacità provoca un rifiuto esplicito.

Per ricostruire e ripetere i gate in una copia di sviluppo:

```bash
npm ci
npm run check
npm run smoke
npm run package:vsix
node --test tests/team-orchestration.test.ts tests/task-worktree.test.ts
node --test tests/rc6-history-access.test.ts tests/provider-access-rc6.test.ts
```

Con una copia originale RC5 separata:

```bash
node scripts/verify-upgrade.ts --baseline /percorso/RC5 --output /tmp/rc6-upgrade.json
node scripts/verify-dashboard.ts --baseline /percorso/RC5 --output /tmp/rc6-dashboard.json
```

Il browser smoke usa Playwright esterno, senza aggiungerlo alle dipendenze del
servizio. I percorsi del browser e del package devono essere quelli installati
sulla macchina che esegue la prova:

```bash
YED1Z_PLAYWRIGHT_ROOT=/percorso/node_modules/playwright \
YED1Z_BROWSER_EXECUTABLE=/percorso/chromium \
YED1Z_BROWSER_REPORT=/tmp/rc6-browser.json \
node scripts/browser-smoke.ts
```

## Aggiornare l'installazione esistente

1. Non eseguire `init` sullo stato esistente. Prima del cambio fermare nuove
   ammissioni e attendere la conclusione delle operazioni, oppure riconciliare
   quelle incerte. Conservare ricevute e journal dei runner.
2. Inventariare il servizio corrente con `systemctl --user cat
   yed1z-control-room.service`. Il rollout RC5 ricevuto usa
   `~/.local/share/yed1z-control-room`, porte 8081 e 18561. Rileggere la
   configurazione effettiva prima di usare questi riferimenti.
3. Arrestare il coordinator al momento del cutover. Fare una copia completa e
   coerente dello stato, inclusi SQLite/WAL se presenti, `master.key`, blob,
   profili e configurazione; conservare anche unità e drop-in correnti. Non
   ricostruire identità o copiare token fra utenti.
4. Estrarre la RC6 in una directory di release distinta. Verificare i checksum
   prima di puntare `WorkingDirectory`/`ExecStart` del servizio alla release nuova.
   Mantenere `YED1Z_STATE_DIR` sulla directory operativa corretta. Non sovrascrivere
   il runtime RC5 congelato: serve per il rollback.
5. Il coordinator resta l'unico servizio di controllo. Non cambiare tunnel,
   nomi DNS, gruppi fisici, motori o unità dei nodi per il solo restyling. Non
   sostituire alla cieca i runner remoti; verificarne prima compatibilità e
   operazioni pendenti.
6. Avviare il servizio e confrontare `GET /health` e `artifactDigest` con il
   manifest RC6. Verificare login, conversazioni, memorie e allegati esistenti.
   Aprire `/` e `/control`: la prima conserva la dashboard storica.
7. Installare `artifacts/yed1z-control-room-1.0.0-rc.6.vsix` dal comando
   **Extensions: Install from VSIX**. Le credenziali del gateway restano in
   SecretStorage. Provare il collegamento all'origine esistente e il passaggio
   fra Web e pannello editor.

Le mutazioni del profilo squadra e dei grant richiedono una revisione attesa.
`TEAM_VERSION`, `GRANTS_CHANGED` o `RUN_CHANGED` richiedono di ricaricare lo stato;
non inviare ripetutamente la stessa vecchia richiesta.

## Canary di accettazione sul cluster

Usare copie registrate dei repository e ricette canary, con esito atteso esplicito.
Non partire da un progetto reale con stato o deploy incerto. Conservare i report
falliti insieme a quelli riusciti. Questi sono i gate da eseguire prima di
promuovere la release nell'uso di produzione del team:

| Gate | Procedura | Accettazione |
|---|---|---|
| Identità e UI | Aprire Web e VSCode con due operatori e un viewer; temi, tastiera, pannello stretto, zoom nativo | Stessa bozza/selezione, niente overflow bloccante; dashboard invariata |
| Storico | Cercare una chat precedente alla pagina 250, aprirla e proseguire da editor | Contesto e allegati autorizzati recuperabili, nessun thread duplicato |
| Connessioni | GemRouter chat riuscita, prova strumenti rifiutata, nuova chat | Chat ancora utilizzabile; tool marcati separatamente, errore spiegabile |
| Codex | Due identità ufficialmente autenticate e autorizzate, stessa famiglia modello | Quota finita prima degli effetti passa al profilo ammesso; account effettivo e prove conservati |
| Antigravity | Login ufficiale sul profilo originale, verifica sandbox del coordinator, chat personale fissata | Nessuna ammissione in pool/delega consumer; quota ignota resta ignota; nessun reset o rotazione dopo enforcement |
| Squadra | Profilo da `examples/team-profile-rc6.json`, inizialmente 4–8 task reali, poi carico maggiore | Ruolo, modello, budget e stato comprensibili; nessun superamento dei lease |
| Co-controllo | Owner concede view/steer; collega interviene; terzo revocato e due comandi sulla stessa revisione | Attore registrato, dati privati protetti, comando obsoleto respinto, release distinta |
| Writer | Due modifiche disgiunte, poi una sovrapposta, su Git locale canary | Parallelismo reale, test del candidato comune; conflitto conservato senza pubblicazione |
| Coda | Richiesta di Cooper sugli Strix, altra richiesta dello stesso gruppo e una sulla CUDA | Il gruppo duale non viene spezzato o scaricato mentre è occupato; CUDA procede indipendentemente |
| Residenza | Inventario degli ingressi; prova controllata con la policy e il nodo autorizzati | Nessuna eviction basata soltanto su una sonda; `observe` non è dichiarato esclusivo |
| Interruzione | Disconnettere un esecutore canary durante uno strumento/integr. e riavviare il coordinator | Testo recuperato, nessun replay cieco, quarantena e ricevute riconciliabili |
| Produzione canary | Build, review, test, artefatto, approvazione, deploy, health e rollback | Versione sbagliata rifiutata anche con HTTP200; rollback attesta l'artefatto ripristinato |

Misurare separatamente coda, caricamento, primo contenuto, generazione e strumenti.
Per confrontare i modelli usare lo stesso task e oracolo, costi osservati o stime
etichettate, numero di tentativi e risultato del candidato combinato. Un test
passato dopo un retry non trasforma il primo tentativo fallito in un successo.

## Rollback

Fermare nuove ammissioni, identificare e fermare/riconciliare gli esecutori canary
prima di cambiare coordinator. Conservare lo stato RC6 corrente per audit. Ripristinare
insieme runtime RC5, configurazione e backup coerente precedente al cutover; controllare
master key, accessi, profili e allegati. Non avviare RC5 direttamente sul database
mutato dalla RC6 per aggirare policy o quarantene: questo downgrade non è certificato.
Le modifiche successive al backup richiedono esportazione e riconciliazione prima
di essere reintrodotte. Il rollback del coordinator è distinto da quello di
un'applicazione distribuita da una missione.

## Priorità successive

Prima: qualificare i gate reali e misurare AIR3/Polar/Eliza. Poi portare sul runner
SSH il protocollo dei worktree e delle integrazioni, completare il recupero guidato
dei conflitti e la retention dei checkout figli, rendere esclusivi gli ingressi
di inferenza dove serve. Solo con quei dati ha senso tarare ulteriormente il
routing per costo del task riuscito e qualità osservata. Notifiche esterne e PWA
restano funzioni separate, da progettare con il controllo dell'utente.
