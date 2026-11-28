# Audit UX · Web e VS Code · 28 novembre 2026

Per gestire un thread apri **⋯** sulla sua riga. Il titolo completo si legge anche con il mouse o con Tab. Nel menu trovi **Rinomina**, **Esporta conversazione** ed **Elimina conversazione**; la seconda conferma identifica la conversazione interessata. Con una missione ancora aperta il coordinator ti chiede di risolverne lo stato. [Guida alla cronologia](https://yed1z.ai/control#view=manual&topic=conversations)

## Difetti riprodotti e correzioni

| Percorso | Difetto osservato | Comportamento verificabile |
|---|---|---|
| Lista conversazioni | Il titolo troncato nella barra laterale era difficile da recuperare. L’azione di eliminazione del coordinator era assente dalla riga. | Mouse e focus mostrano il titolo. Il menu sempre visibile funziona anche su touch e con tastiera. Per un titolo auto-generato troncato, il dialogo permette di espandere il primo messaggio quando ne è disponibile il testo. |
| Proprietà, rinomina, eliminazione | Due finestre possono operare sullo stesso titolo o avere la stessa chat aperta. | Il salvataggio controlla il titolo letto, il server verifica il proprietario e blocca l’eliminazione in presenza di attività o effetti pendenti. Dopo l’eliminazione, la lista ripristina una selezione e la bozza pertinenti. Le prove storiche rimangono consultabili nel progetto. |
| Navigazione e Squadra | A larghezza ridotta il focus poteva finire dietro al pannello. Escape lasciava aperta la Squadra. | Il pannello gestisce ingresso, ciclo Tab/Shift+Tab, Escape e ritorno al comando di apertura. |
| Impostazioni e accesso | Aiuti di campo poco riconoscibili da tastiera, azioni ridotte a icone, perdita della posizione dopo il login ospite. | I moduli collegano gli aiuti ai controlli, i comandi compatti espongono il loro significato e l’accesso mantiene la destinazione richiesta. |
| Telemetria | Alcune tabelle larghe non consentivano lo scorrimento da tastiera. Un aggiornamento poteva richiudere le interfacce di rete durante la lettura. | Il contenitore della tabella riceve il focus. Dopo un campione di telemetria ritrovi il pannello di rete aperto, il focus e la posizione orizzontale della tabella. |
| Server SSH | La selezione del target era nascosta nelle impostazioni del progetto. Una misura della GPU non dimostrava la raggiungibilità del runner. | In **Server SSH** l’operatore verifica il runner dal coordinator e apre le impostazioni con il target già selezionato. La prova di connessione e il salvataggio del progetto sono azioni distinte. |

## Copertura

L’inventario comprende **Chat e squadra, Agenti, Percorso del progetto, Conoscenza, Consegne e rilasci, Catalogo modelli, Account e connessioni, Workspace e Git, Server SSH, Dashboard cluster e Manuale**. Le undici sezioni sono state aperte in Chromium alle larghezze 320, 480, 768 e 1366 px con dati sintetici. Nei 44 casi osservati i controlli visibili avevano un nome e la pagina rientrava nella larghezza disponibile. Le tabelle ampie mantengono il proprio scorrimento interno.

Il controllo con axe-core 4.10.3 ha esaminato le undici sezioni a 1366 px in tema chiaro e 390 px in tema scuro. È stato ripetuto dopo la correzione delle tabelle. Sulle 22 combinazioni finali il motore ha riportato zero violazioni automatiche nelle regole WCAG 2/2.1 A e AA applicabili. Alcuni controlli, inclusi contrasto e attributi ARIA in contesti dinamici, richiedono ispezione manuale. Questi numeri descrivono le pagine e gli stati campionati.

I 34 scenari browser con coordinator e SQLite isolati coprono anche avvio chat, wizard, disponibilità modelli, squadra, dossier, paginazione, persistenza delle bozze, riduzione movimento e rientro nella tabella alla ricezione di vera telemetria del coordinator. Rinomina e cancellazione sono state eseguite a parte su conversazioni sintetiche a 1440 px desktop e 350 px touch. Per VS Code è stato usato un host di estensione Microsoft reale, su un profilo isolato collegato al coordinator di prova. L’accesso via prompt nativo, il pannello stretto e il caricamento delle immagini dal VSIX fanno parte della verifica.

## Cosa resta da misurare

- VoiceOver e TalkBack su dispositivi fisici, NVDA su Windows e navigazione con forte ingrandimento su dispositivi touch. Il test di larghezza ridotta in Chromium copre il layout, non i gesti e gli annunci specifici di ciascuna piattaforma.
- Sessioni con operatori che entrano per la prima volta, progetti con molte missioni e cronologie al limite consentito. Misurare successo al primo tentativo e tempo per trovare un thread, identificare il nodo corretto e riconciliare un’operazione interrotta.
- Notifiche mobili e recupero dopo sospensione prolungata dell’app. Il primo percorso proposto è descritto nel [progetto mobile](APP-MOBILE.md).

## Ripetizione

Da un checkout con Node 24 e dipendenze installate, esegui `npm run check`, `npm run smoke` e `npm run package:vsix`. Il candidato RC2 include `scripts/browser-smoke.ts`. Imposta `YED1Z_PLAYWRIGHT_ROOT` sul pacchetto Playwright QA e `YED1Z_BROWSER_EXECUTABLE` sul binario Chromium. Imposta `YED1Z_BROWSER_REPORT` su un nuovo percorso JSON; per includere le regole di accessibilità imposta anche `YED1Z_AXE_SCRIPT` sul file locale `axe.min.js`. Il test lavora su uno stato temporaneo e genera il report delle regole accanto al report browser.
