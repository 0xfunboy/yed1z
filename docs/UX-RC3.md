# UX RC3 · continuità operativa senza perdere le scelte

La revisione conserva l’HUD, la navigazione, il catalogo raggruppato per modello,
il Journey condiviso e il workspace Git aggiunti nella base ricevuta. Interviene
su difetti osservabili nelle azioni dell’utente, senza sostituire il prodotto.

## Risultati dell’audit e correzioni

| Area | Problema nella base ricevuta | Comportamento della RC3 |
|---|---|---|
| Cambio modello | Ogni clic nel picker riscriveva la policy come `same-model`, perdendo alternative, criterio di costo, attesa e soglia di qualità già configurati. | Cambiare modello conserva le regole. La strategia è visibile e modificabile nel picker; solo una scelta esplicita cambia fra account fisso, account automatici dello stesso modello e alternative autorizzate. |
| Attesa automatica | Svuotare il campo manteneva il `maxWaitMs` precedente per via dello spread dell’oggetto iniziale. | Il client invia `null` come cancellazione esplicita; il coordinator lo normalizza prima dell’esecuzione. Lo stesso vale per la soglia minima di qualità. |
| Aggiunta account | Il picker senza modelli invitava ad aggiungerli ma non offriva l’azione nel dialogo. | **Collega un account** apre il wizard direttamente. |
| Lettura mentre arriva una risposta | Ogni delta ricostruiva tutti i messaggi visibili, perdendo dettagli aperti, focus e selezione. | Riconciliazione per messaggio: i turni invariati rimangono montati. Il testo o i metadata modificati vengono aggiornati e i contenuti non più disponibili vengono rimossi. Il registro non è una cache di autorizzazioni. |
| RC e workspace | Il dettaglio task poteva mostrare il workspace del progetto anche quando il run aveva un worktree isolato. | Percorso del worktree effettivo, ID missione, base e candidato Git nel dettaglio. |
| Costo della scelta | Il record conteneva la stima, ma la UI mostrava soltanto la motivazione testuale. | Dettaglio della stima registrata: valuta, token, tempo di servizio, data e rotte confrontate. Il tempo esclude coda e tool; non è una fattura. |
| Credenziali Git in VS Code | Il nuovo form chiedeva il PAT nel webview, mentre i segreti dei provider erano già raccolti dall’host. | PAT raccolto da input nativo e inviato al gateway dall’host. Il webview non lo riceve; l’annullamento non modifica il profilo. Scelte esplicite per conservare, sostituire o rimuovere la credenziale. |
| Focus dei dialoghi | Il ripristino asincrono poteva riprendere il focus da un nuovo controllo o dialogo. | Il ripristino avviene solo se il focus è rimasto nel dialogo chiuso o non è più su un controllo. |
| Nomi accessibili | L’audit Chromium/axe ha rilevato nomi che non comprendevano il testo visibile della cronologia, della lingua, del collegamento e dei nodi HUD. | Nomi naturali o comprensivi del testo visibile; i suggerimenti diventano descrizioni. Questo rende coerenti la lettura assistita e i comandi vocali basati sull’etichetta. |

## Prove e confini

Le regressioni attraversano l’applicazione DOM, il pannello Git e il vero bundle
dell’extension host con server HTTP locale. Controllano il body di routing
effettivamente inviato, la conservazione del testo e degli elementi DOM, il
workspace mostrato e l’assenza dei token nei messaggi verso il webview.

`scripts/browser-smoke.ts` verifica il rendering in Chromium sul servizio HTTP e
SQLite reali con dati fittizi. La modalità opzionale `YED1Z_AXE_SCRIPT` produce
anche un rapporto automatico di accessibilità. I risultati consolidati e le
versioni dei bundle sono nelle evidenze della release; una suite DOM non attesta
il rendering e uno scanner automatico non attesta tutta l’accessibilità.
Lo scanner segnala separatamente i controlli che richiedono una valutazione
umana, compresi i contrasti che non riesce a determinare dal DOM.

La sessione nativa VS Code/Remote SSH, i dispositivi touch fisici, i consensi OAuth,
le quote reali e i tempi sotto contesa GPU richiedono il collaudo sul cluster.
La categoria di catalogo SOTA/FAST è curatoriale, non una prova di qualità o
velocità. Le regole della finestra non diventano automaticamente una nuova
politica condivisa del progetto. Le persone che usano la stessa identità
applicativa rimangono la stessa identità nel registro delle azioni.

## Prossime priorità di prodotto

1. Eseguire il percorso end-to-end con due operatori, due RC e un modulo comune:
   assegnazione, contesa, cambio account, review, test e promozione verificata.
2. Esporre una vista comparata delle consegne per base/candidato/artefatto, con
   dipendenze tra moduli e prove dell’integrazione comune, senza dedurre lo stato
   di una RC dai test di un’altra.
3. Valutare un set reale di task del team per misurare successo, latenza, consumo,
   cambi modello e carichi a freddo; usare quei dati per calibrare il router.
4. Persistenza esplicita delle preferenze temporanee di routing fra interfacce,
   con gestione dei conflitti separata dalla bozza testuale.
5. Un confronto visivo in VS Code nativo e test manuali con lettore di schermo e
   zoom, mantenendo una chat leggibile anche quando la squadra è numerosa.

## Documentazione letta per questa revisione

`AGENTS.md`, `UX.md`, `GUIDA-PRODOTTO.md`, `APP-MOBILE.md`, `BROWSER-QA.md`,
`WORKSPACE-GIT.md`, `GAP_AUDIT.md`, `RIFERIMENTO-CLI.md`, `vscode/README.md`;
anche i testi del manuale interattivo e i contratti dei componenti interessati
sono stati confrontati con i flussi effettivi.

Le fonti storiche restano consultabili con data e limiti originali. Il piano
mobile è una proposta, non un’app mobile nativa già distribuita.
