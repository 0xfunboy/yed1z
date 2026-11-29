# RC6 — Control Room, continuità del lavoro e controllo della squadra

## Perimetro

La revisione riguarda il client condiviso Web / estensione VS Code. La home della dashboard hardware, `web/classic-hud.ts`, `web/cockpit.*` e i relativi asset pubblici non sono stati ridisegnati. La palette della Control Room è neutra, con superfici grigie, un accento blu desaturato, tipografia senza maiuscole decorative e temi chiaro e scuro. I colori di stato continuano a distinguere attesa, errore e completamento.

Non si tratta di un nuovo frontend parallelo: chat, fonti, catalogo, account, workspace Git, server, Journey, verifiche e consegne restano nel client esistente. Le funzionalità nuove sono annunciate dal coordinator tramite `workbenchFeatures`; dove un coordinator precedente non le espone, restano disponibili i percorsi legacy.

## Cambiamenti visibili

### Chat e attività

L’attività vicino alla chat occupa una riga compatta: stato osservato e modello; quando una missione ha agenti realmente in esecuzione, compare anche il numero degli agenti attivi. Le cinque fasi di contesto, orchestratore, inferenza, squadra e prove sono un dettaglio espandibile delle missioni. L’utente può aprirlo con mouse o tastiera; la scelta e il focus rimangono stabili durante gli aggiornamenti SSE.

Una risposta diretta, compreso il saluto deterministico, non disegna una squadra al lavoro. La risposta del servizio indica «Nessuna inferenza». Non vengono inventati tempi di attesa, completamenti, letture dei messaggi o percentuali di avanzamento. Gli impulsi visivi continuano a dipendere dagli eventi ricevuti e rispettano le preferenze di movimento ridotto.

Le azioni e gli output degli strumenti nella chat utilizzano le stesse superfici del resto dell’app. Il modello, l’account effettivo e la provenienza dell’esecuzione rimangono consultabili.

Un aggiornamento in background della vista ospite non chiude più il login durante l’inserimento della chiave. La finestra viene chiusa dopo il passaggio a un’identità autenticata; testo e focus rimangono al loro posto durante un refresh ancora anonimo.

### Navigazione tra progetto, RC e missioni

Il progetto selezionato, il contesto della RC e la missione sono leggibili nel percorso sopra la conversazione. La sidebar raggruppa le missioni per la RC catturata nella specifica della run, senza attribuire retroattivamente una missione alla configurazione corrente del progetto. Le missioni prive di quel dato sono indicate come «Senza RC».

Quando si cambia progetto, il client conserva la selezione locale di conversazione, missione e attività. Il percorso esistente di bozze e posizione persistite sul coordinator continua a servire Web e VS Code. Lo storico completo rimane nel Journey; la sidebar mostra un insieme recente e compatto.

La ricerca delle conversazioni usa `GET /api/conversations` con progetto, query, cursore e pagina di 24 elementi. Cerca anche nel contenuto autorizzato sul server: non si ferma alle conversazioni già caricate nel bootstrap. Il cursore del server ordina per identità e data di creazione immutabile per evitare salti durante aggiornamenti concorrenti. Un client precedente può continuare a usare il bootstrap legacy.

Il tooltip del titolo è posizionato rispetto all’intera riga, incluso il menu `⋯`; non intercetta il puntatore e si chiude quando si raggiunge il menu. Le azioni degli account vanno a capo entro la scheda, anche a 320 px.

### Squadra configurabile e 128 attività

La pagina Agenti legge il `TeamProfile` del progetto. Il titolare autorizzato può modificare nomi, incarichi, autorità chiusa di lettura/scrittura/revisione, strumenti, modelli ammessi, delega e budget. La scrittura usa la versione letta dal server (`expectedVersion`): un form vecchio non sovrascrive silenziosamente una configurazione modificata da un collega.

Il numero di attività logiche è distinto dal parallelismo. La UI non equipara «128 task» a «128 processi simultanei»: visualizza il limite di esecuzione e ricorda che account, hardware, isolamento del workspace e budget possono restringerlo. Per le nuove missioni il limite del profilo viene rispettato, salvo un limite per la missione esplicitamente scelto dall’utente. Orchestratore e revisore restano distinti dai ruoli delegabili del profilo.

Il pannello usa pagine di 24 schede, ricerca e filtri per stato e ruolo. Per più di 24 task il grafo SVG completo è sostituito da un riepilogo per ruolo; tutte le attività restano raggiungibili attraverso ricerca e pagine. Le schede espongono posizione, dimensione dell’insieme, selezione e stato alle tecnologie assistive. Filtri, selezione e focus sopravvivono agli aggiornamenti del server.

L’inspector distingue:

- **Risultato**: risposta o errore del task, inclusa la provenienza dell’esecuzione.
- **Attività**: eventi realmente registrati.
- **Discussione**: messaggi registrati e conferme di lettura del task.
- **Contesto**: rapporto compilato e fonti autorizzate.
- **Diff**: checkout del task quando presente, altrimenti candidato della missione esplicitamente identificato come tale; diff e ricevute di integrazione disponibili.
- **Prove**: evidenze registrate per quel task. Una risposta del modello non diventa una verifica eseguibile.
- **Routing**: scelta effettiva, attesa osservata, account e stime registrate; costi dichiarati come stime e coda/strumenti distinti dalla stima di servizio.

La discussione usa una chiave di idempotenza stabile al retry. Un errore di rete conserva il testo; riprovare la stessa istruzione non crea intenzionalmente una nuova identità di messaggio. Il backend decide lettura e ammissione, e il client mostra la conferma solo quando registrata.

### Missioni condivise

La finestra «Accesso alla missione» legge i permessi reali e permette al titolare di assegnare separatamente lettura, guida/pausa, approvazione e rilascio ai membri del progetto. Un viewer può soltanto leggere. Anche qui il salvataggio usa la revisione osservata.

Una missione di un collega si apre come dossier autonomo. Il client non carica la sua conversazione privata e non presenta il pulsante per aprirla quando non è autorizzata. Fonti e account del provider mantengono i propri confini. Le azioni di controllo includono `expectedUpdatedAt`; il backend può rifiutare un comando basato su una revisione superata. La revoca invalida la vista dei permessi e le discussioni caricate.

### Accesso ai provider e Antigravity

La UI mostra `accessPolicy` e `accessIssue` restituiti dal coordinator. Non offre una casella per dichiarare autonomamente un piano Enterprise/API, né considera il solo login un’autorizzazione a orchestrare.

I profili personali Antigravity sono separati nel picker per account, senza aggregazione in un pool. Una scelta esplicita nel picker fissa quell’account. Una conversazione legacy con Auto mantiene la preferenza esistente e chiede l’azione «Usa account fisso» prima di inviare; la preferenza non viene riscritta in silenzio. La disponibilità interattiva del server viene usata soltanto per la selezione personale compatibile: non abilita planner, deleghe o rotazione. Se l’ambiente testuale isolato non è disponibile, il client non dichiara pronta una chat Antigravity.

Una sospensione o restrizione dei termini è mostrata separatamente da una quota esaurita. I pulsanti di login nativo non vengono suggeriti come riparazione di una sospensione del servizio. È presente il collegamento alla FAQ ufficiale e l’alternativa Gemini API per l’orchestrazione condivisa.

Per un account HTTP senza risorse hardware associate, il titolare operatore può richiedere **una** prova di accesso dopo aver risolto il problema con il provider. La richiesta include nota, modello e timestamp dell’errore precedente. I modelli in quarantena hanno capacità effettive vuote: la riparazione usa i candidati di catalogo, non richiede erroneamente una capacità chat già verificata. Il test resta nello stesso account, può consumare quota e non riabilita implicitamente gli strumenti. Il server è l’unica autorità per rimuovere la quarantena.

## Moduli e responsabilità

| Modulo | Responsabilità |
| --- | --- |
| `web/agents/task-browser.ts` | Filtro, paginazione e accessibilità dell’elenco task |
| `web/agents/team-profile.ts` | Lettura ed editing versionato del profilo del progetto |
| `web/agents/task-mailbox.ts` | Discussione persistente, retry e conferme osservate |
| `web/agents/run-access.ts` | Form dei permessi espliciti della missione |
| `web/agents/team-view.ts` | Presentazione della squadra e inspector |
| `web/provider-access.ts` | Presentazione delle regole e restrizioni dei provider |
| `web/app.ts` | Composizione delle viste e connessione con lo stato autorizzato |

Le nuove viste non eseguono schedulazione locale, non assegnano autorità ai tool e non deducono la qualità di un modello dal suo nome.

## Verifica e riproduzione

Gli otto test di regressione in `tests/rc6-ux.test.ts` coprono ricerca server di una conversazione fuori finestra, 128 task con schede limitate e focus stabile, versione del profilo, idempotenza della mailbox, dossier condiviso senza accesso alla chat privata, pin personale esplicito, riparazione di un account con capacità effettive azzerate e conservazione del login durante un refresh ospite. La suite di accettazione Web esistente conserva le asserzioni su contesto, account, workspace isolato, stime e pausa degli agenti.

```sh
npm run typecheck
node --test tests/rc6-ux.test.ts tests/web.acceptance.test.ts
npm run build
YED1Z_PLAYWRIGHT_ROOT=/percorso/playwright \
YED1Z_BROWSER_EXECUTABLE=/percorso/chromium \
YED1Z_BROWSER_REPORT=/tmp/rc6-browser.json \
YED1Z_BROWSER_SCREENSHOTS=/tmp/rc6-screenshots \
node scripts/browser-smoke.ts
```

Lo smoke usa Chromium reale, l’applicazione HTTP reale e SQLite temporaneo, con utenti e dati di fixture. Le richieste esterne sono bloccate e qualsiasi tentativo di inferenza fa fallire la prova. Verifica temi, menu, dialoghi, keyboard focus, layout stretti, storico, dossier, bozze, upload concorrente, tooltip/menu, azioni account e inspector con 128 attività.

Per il reflow a ingrandimento 200% viene usato un viewport CSS di 720×500 a scala del dispositivo 2, equivalente alla superficie di 1440×1000. È un’emulazione del viewport effettivo, non una certificazione dello zoom nativo del browser. Il solo `CSS zoom:2` non modifica le media query e non è usato come attestazione di questa verifica. Nessun test DOM sostituisce la revisione delle immagini generate.

I risultati finali, la versione di Chromium e gli hash degli asset sono nel report browser della release. Il pacchetto elenca le immagini selezionate: sono evidenze di interfaccia con dati sintetici di fixture, non collaudi dei vostri nodi. Non sono stati eseguiti login OAuth, inferenze sul cluster, deployment di produzione o una sessione nativa dell’host VS Code.

## Handoff sul vostro ambiente

1. Aprire Control Room Web e l’estensione installata sulla stessa RC; cambiare progetto, conversazione e modello, controllando bozze e ritorno alla selezione precedente.
2. Con due operatori e un viewer, condividere una missione con sola lettura, poi concedere guida a un operatore; verificare i controlli, l’errore su revisione vecchia e la revoca a pagina aperta. La chat personale deve rimanere privata.
3. Configurare un profilo con ruoli reali e budget adeguato, avviare un canary nel checkout isolato, raggiungere gli ultimi task, inviare una precisazione e verificare la ricevuta. Una fixture di 128 schede non prova 128 esecuzioni reali.
4. Verificare la distinzione tra quota, occupazione e sospensione su provider autorizzati. I consumer Antigravity non devono comparire in pool autonomi; non usare account reali per provocare sospensioni.
5. Provare tastiera e zoom nativo 200%, temi e pannello VS Code a 320/480 px effettivi; verificare con il proprio lettore di schermo. Il test automatico non certifica conformità WCAG completa.

## Priorità successive

- Usabilità con operatori reali: tempo per trovare la RC corretta, correggere un modello occupato, recuperare una decisione e distinguere output da prove.
- Lettura progressiva dei task dal server per missioni molto grandi: il DOM è limitato a 24 schede, mentre il bootstrap mantiene i task previsti dal contratto attuale. Il limite di rendering non è una prova di consumo di memoria costante del trasporto.
- Messaggi delle attività aggiornati tramite cursori/eventi dedicati e notifiche non intrusive, conservando l’idempotenza e il controllo di accesso.
- Preferenze del dettaglio grafico e dei filtri sincronizzate tra interfacce, senza confonderle con la specifica immutabile della run.
- Prove native dell’estensione, accessibilità con tecnologie assistive e confronto su task reali AIR3/Polar/Eliza. L’inferenza locale, le quote e la qualità del codice richiedono quei collaudi separati.
