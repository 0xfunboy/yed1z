# UX RC5 · la propria RC resta al centro del lavoro

La RC5 conserva l’HUD, il catalogo per modello, il percorso condiviso del
progetto, la gestione delle RC e le preferenze del team della base ricevuta.
Questa revisione interviene sulla continuità mentre più richieste, finestre e
conversazioni procedono in parallelo. Web e VS Code continuano a usare il
medesimo bundle e gli stessi contratti del coordinator.

## Difetti riprodotti e correzioni

I primi sei casi della tabella sono stati eseguiti prima delle correzioni:
tutti fallivano sulla RC4. Il settimo è stato riprodotto separatamente sul
percorso di lettura del documento, ancora identico alla RC4.

| Caso | Comportamento precedente | Correzione |
|---|---|---|
| Allegati senza testo | Aggiungere o rimuovere un allegato esistente non salvava la bozza finché non si digitava testo. | Entrambe le azioni salvano la bozza revisionata. Un cambio di finestra non perde la selezione. |
| Upload durante cambio RC | Il documento arrivato in ritardo veniva inserito nel compositore attualmente aperto, anche di un altro progetto. | Il caricamento conserva progetto, conversazione e identità dell’avvio. Se si naviga altrove, aggiorna la bozza originaria senza cambiare la selezione corrente. |
| Nuova conversazione lenta | La risposta del server apriva la nuova chat anche se nel frattempo l’utente ne aveva scelta un’altra. | Il thread viene creato e indicizzato; una selezione più recente rimane attiva. Gli avvii duplicati sono impediti mentre la creazione è in corso. |
| Pagina di messaggi in volo | Un aggiornamento bootstrap sostituiva l’oggetto conversazione e la pagina già richiesta veniva persa. | La richiesta usa identità della conversazione e cursore. Il risultato viene applicato alla rappresentazione corrente compatibile. |
| Nuovo messaggio durante la lettura | Una risposta canonica azzerava l’espansione dello storico, riportando la vista all’ultima pagina. | Il prefisso già caricato rimane visibile quando è contiguo e coerente con la nuova pagina. I messaggi invariati restano montati nel DOM. |
| Riconnessione della chat | Solo il Journey veniva ricaricato alla riconnessione; la chat poteva restare indietro in assenza di eventi successivi. | La riconnessione richiede lo snapshot canonico per qualunque vista. Un evento arrivato durante un refresh produce un nuovo refresh dopo quello già in corso. |
| Documento aperto prima del logout | Una risposta autorizzata ma ritardata apriva il documento privato sopra la schermata di login. | Il risultato e l’errore vengono ignorati dopo cambio d’identità o chiusura dell’app; non si apre un dialogo o un diff nativo con quella risposta. |

Altri casi coperti dalla suite nuova:

- Un upload terminato dopo il logout non ripopola il compositore e non mostra
  il nome del documento privato.
- Una correzione canonica sostituisce il testo nella parte sovrapposta dello
  storico, mantenendo il prefisso compatibile.
- Una pagina appartenente a un’altra conversazione viene rifiutata.
- Una modifica remota del solo selettore modello genera un conflitto della
  bozza quando esiste una modifica locale concorrente; non viene scartata
  perché il testo remoto è vuoto.
- L’inspector conserva il focus della scheda agente e le sezioni Tentativi e
  Routing aperte durante gli aggiornamenti. Il focus di altri controlli non
  viene richiamato nell’inspector.

## Alberatura e responsabilità

Il controller continua a decidere navigazione, selezioni e chiamate API. Il
rendering delle responsabilità estratte riceve dati e callback espliciti;
nessun componente importa `ControlRoom` o si attribuisce nuovi permessi.

| Modulo | Responsabilità |
|---|---|
| `web/chat/history-window.ts` | Richieste di pagine deduplicate per generazione, chat e cursore; validazione del risultato e fusione di finestre contigue. |
| `web/chat/message-view.ts` | Messaggio, metadata, metriche e azioni collegate, con dati e callback ricevuti dal controller. |
| `web/agents/team-view.ts` | Squadra, grafo dei task e dettaglio dell’agente. Il componente non esegue autonomamente pause, cambi rotta o deploy. |
| `web/agents/status.ts` | Stati condivisi e loro rappresentazione visiva. |
| `web/ui/shell.ts` | Struttura stabile della Control Room, condivisa dai due client. |
| `web/ui/dialog.ts` | Titolo e descrizione accessibili, apertura e ripristino condizionale del focus. |
| `web/ui/controls.ts` | Interfaccia dei controlli comuni. Le implementazioni restano uniche, senza copie di helper nei nuovi componenti. |
| `tests/fixtures/control-room.ts` | Fixture comune delle prove UI. Importarla non registra la suite di accettazione completa. |

La riduzione di `app.ts` è una conseguenza della separazione, non il criterio
di successo: il controller conserva ancora circa 3.560 righe e diversi
rendering di dominio. Una prossima estrazione sensata riguarda catalogo e
connessioni oppure le impostazioni di progetto, con gli stessi contratti
espliciti. Questa consegna non dichiara completata la modularizzazione di tutta
l’interfaccia.

## Regole di continuità

Le finestre dello storico sono unite soltanto quando sono contigue e gli ID
nella parte sovrapposta coincidono. La pagina canonica prevale sui contenuti
precedenti. Un buco, una riscrittura incompatibile o un cambio di identità non
viene nascosto ricostruendo messaggi ipotetici: il client mantiene il risultato
canonico disponibile e lascia all’utente il caricamento delle pagine mancanti.
Le cache UI non sono un’autorizzazione a rileggere un progetto revocato.

Un upload appartiene alla RC e alla conversazione da cui è iniziato, compresa
la selezione iniziale di più file. La bozza aggiornata conserva testo, rotta e
preferenze già presenti. Il documento rimane comunque un artefatto del suo
progetto. Se la conversazione è stata eliminata o l’accesso non è più presente,
il client non lo trasferisce a un’altra conversazione.

Le risposte della rete non prevalgono automaticamente su azioni successive
dell’utente. Questo principio è applicato ai percorsi corretti qui; non è una
promessa di cancellazione retroattiva di una richiesta già ricevuta dal server
o di un effetto già eseguito.

## Verifica eseguita

- **112 test passati** nel gruppo UI, continuità, client VS Code ed extension
  host: 12 nuove regressioni, suite di accettazione preesistente e prove dei
  confini host/client. Le prove dell’host usano il bundle e API simulate di
  VS Code; non costituiscono una sessione del workbench nativo.
- **42 scenari Chromium** passati sul servizio HTTP reale con SQLite
  temporaneo e utenti fittizi. Comprendono layout stretti, tastiera, focus,
  temi, modello/account, wizard, navigazione, bozze tra due tab e le due nuove
  regressioni su storico espanso e upload durante cambio RC.
- **Axe 4.14.1**: zero violazioni automatiche rilevate nelle 22 combinazioni
  controllate. Il report mantiene anche le verifiche incomplete che richiedono
  valutazione manuale. Questo risultato non certifica conformità WCAG completa.
- **Zero chiamate a modelli** durante le prove browser. Nessun account OAuth,
  nodo fisico o produzione è stato usato per questa revisione UI.

I rapporti della release indicano browser, date, hash di `app.js`, `style.css`
e `index.html`, numero di scenari e fallimenti. Le immagini per l’ispezione
visiva rimangono artefatti temporanei del collaudo; le evidenze distribuite non
contengono schermate di account o dati reali.

### Ripetere le prove

```sh
node --test tests/web-continuity.test.ts tests/web.acceptance.test.ts \
  tests/vscode-host.test.ts tests/vscode-client.test.ts
npm run build
YED1Z_BROWSER_EXECUTABLE=/percorso/chromium \
YED1Z_PLAYWRIGHT_ROOT=/percorso/playwright \
YED1Z_AXE_SCRIPT=/percorso/axe.min.js \
YED1Z_BROWSER_REPORT=/percorso/rapporto-browser.json \
  node scripts/browser-smoke.ts
```

Playwright e Axe sono strumenti di collaudo esterni: non diventano dipendenze
del runtime del prodotto. `YED1Z_BUILD_DIR` permette di controllare un build
isolato senza sovrascrivere quello della release. La prova finale deve
confrontare gli hash del rapporto con i file effettivamente distribuiti.

## Handoff sul cluster e nei client reali

1. Aprire due RC con due identità applicative e due finestre della stessa
   identità. Caricare un allegato, navigare durante il caricamento e verificare
   che rimanga nella bozza originaria. Aprire la stessa bozza in VS Code e
   provare un conflitto del solo selettore modello.
2. Espandere almeno due pagine di una chat lunga. Lasciare completare un task
   mentre si legge un vecchio turno e interrompere/ripristinare il trasporto
   SSE. La pagina deve recuperare lo stato canonico senza nascondere il
   prefisso già caricato.
3. Usare l’inspector da tastiera durante aggiornamenti frequenti, con più
   agenti. Verificare tab selezionato, dettagli aperti e collegamento corretto
   a RC, worktree, candidato e prove.
4. Ripetere i flussi nel workbench Microsoft e in Remote SSH, con una sidebar
   stretta, zoom e lettore di schermo. Le prove a 320/480 px nel browser
   controllano il layout; non sostituiscono un extension host reale.
5. Provare la revoca di sessione e l’uscita mentre un documento è in lettura:
   la vista privata deve chiudersi e una risposta tardiva non deve riaprirla.

Per la qualità del routing servono invece task con esito atteso, ricevute e
misure dei provider effettivi. Questa revisione migliora la possibilità di
capire quale modello, account e task stanno lavorando; la prova UI non
trasforma una preferenza del team in una misura universale di qualità, costo
o capacità del modello.
