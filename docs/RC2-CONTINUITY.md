# RC2 · Continuità, storico e prove del contesto

## Comportamento implementato

Il compilatore non applica più il taglio preventivo a 24 messaggi. Considera tutta
la cronologia fornita, riserva le istruzioni del controller e la richiesta attuale,
seleziona turni completi secondo il budget e conserva l'ordine originale. Un turno
escluso, una risposta senza richiesta e un messaggio ancora in streaming hanno
sempre una voce nel rapporto. `coverage` riporta messaggi completi, intenti nel
checkpoint e messaggi non rappresentati. `truncated` è vero quando rimane uno
scarto. L'estimatore resta una stima UTF-8, non il tokenizer del provider.

Il checkpoint è privato e versionato per conversazione. Il percorso automatico
registra ID, hash, ruolo e ordine dei messaggi originali; non chiama un modello e
non copia i documenti della Knowledge. Quando il contesto non basta, può
conservare gli intenti utente esatti prima delle risposte lunghe. Il rapporto
indica chiaramente che le risposte omesse non sono state riassunte. Le correzioni
recenti hanno precedenza nel budget; gli originali rimangono consultabili.

Un checkpoint esplicito può registrare obiettivo, vincoli correnti, decisioni,
decisioni superate, lavoro aperto e citazioni. Ha controllo di revisione,
riferimenti ai messaggi e convalida delle fonti. Questi dati sono contesto, mai
permessi per gli strumenti e mai memoria di progetto pubblicata implicitamente.
Il controller continua a decidere gli effetti consentiti.

Ogni tentativo può conservare un `ContextManifest`: modello/account scelto,
routing, budget, rapporto, provenienza, digest e copia esatta privata del prompt.
La lettura normale restituisce soltanto metadata e hash; la copia del prompt
richiede un accesso esplicito e la riconferma dei diritti sulle fonti. I manifest
non entrano nel bootstrap e non sono inviati alla telemetria esterna.

## Revoche e revisione delle fonti

- La lettura normale di una citazione vecchia continua a restituire un conflitto:
  non viene mai sostituito il vecchio contenuto con quello attuale.
- La lettura **storica esplicita** recupera la revisione approvata originale,
  verificandone digest, progetto, titolare e pubblicazione.
- L'accesso attuale è sempre richiesto. Una revisione privata o candidata non
  diventa pubblica retroattivamente perché il documento è stato pubblicato dopo.
- Ritiro, cambio di scope o cancellazione impediscono il recupero per chi non ha
  più accesso. La cancellazione rimuove anche versioni e vettori.
- Ogni modifica/ritiro/cancellazione di una fonte citata elimina il testo derivato
  nei checkpoint e le copie dei prompt che la contenevano. Restano ID, hash e
  motivo di indisponibilità. La cronologia originale di conversazione conserva
  le proprie regole: questa funzione non è una cancellazione di frasi che gli
  utenti hanno scritto personalmente in una chat.

## Pagine di storico

`Store.listRuns` e `Store.listEvidence` restituiscono `items`, `total`, `hasMore`
e un `nextCursor` opaco. Il cursore usa data di creazione e ID, quindi un
aggiornamento del risultato non fa saltare o duplicare una missione fra pagine.
Ogni pagina verifica nuovamente utente e accesso al progetto. Un account admin
non riceve automaticamente le conversazioni personali degli altri utenti.

Il filtro può essere progetto/conversazione per le missioni e progetto/missione
per le prove. Il dettaglio per ID continua a utilizzare l'autorizzazione owner.
Non è necessario caricare tutte le missioni per aprire una vecchia consegna.

## Migrazione e rollback

Le entità aggiunte sono `context-checkpoint` e `context-manifest`. Indici
SQLite accelerano le liste e i riferimenti di conversazione. Non vengono
trasformate o eliminate le tabelle preesistenti. I campi dei contratti precedenti
restano compatibili e facoltativi. Il ripristino operativo usa comunque il
backup coerente dello stato precedente insieme alla versione del servizio.

Il gate `scripts/verify-upgrade.ts` importa Store e Knowledge dalla vera base
RC1 estratta in una directory separata. Crea soltanto stato sintetico, chiude
lo Store e copia tutta la directory: database, master key, allegati, configurazione
e file di profilo fittizi. Apre la copia con RC2, controlla identità, credenziali
cifrate, documenti, revisioni, indice testuale e vettori, poi aggiunge checkpoint,
manifest e bozza e verifica un riavvio. Ripristina infine il backup completo in
una terza directory e lo riapre con RC1. Un'operazione sintetica interrotta rimane
incerta, senza eseguire comandi. Il report non contiene token, segreti o chiavi.

```bash
node scripts/verify-upgrade.ts --baseline /percorso/base-rc1 --output release/evidence/upgrade.json
```

Questa prova attesta il ripristino del punto precedente all'upgrade. Non attesta
un downgrade in-place del database già modificato da RC2 e non conserva le
modifiche successive a quel backup. I file di profilo sono fixture senza login
reale; il canary sulla copia del vostro stato resta una verifica distinta.

## Prove ripetibili

```bash
node --test tests/context-continuity.test.ts tests/knowledge.test.ts tests/rc2-product.test.ts
node scripts/benchmark-control-room.ts --output /percorso/report-fixture.json
```

Le prove coprono 60 turni completi, vincolo iniziale corretto in seguito, cambio
di finestra, omissioni esplicite, turni incompleti, checkpoint su ramo alterato,
riavvio SQLite, controllo della revisione, isolamento fra proprietari,
1.000 missioni e 5.000 prove, paginazione durante aggiornamento, citazioni
storiche, ritiro e cancellazione delle copie derivate. Il test del controller
attraversa anche il fallback del controller HTTP reale con un 429 simulato:
la completion di prova forza il limite prima dell’output, poi l’account alternativo riceve un
contesto ricompilato per una finestra minore nella stessa conversazione.
Entrambi i prompt ricevono l'ultima correzione, i due manifest rimangono
collegati al tentativo e i 122 messaggi originali/più recenti restano nel database.

Le prove HTTP e DOM esercitano il contratto del client web e quello del webview
VSCode contro il server locale, la sincronizzazione delle bozze, un conflitto
fatto da due client e la risposta tardiva di una lettura iniziale. JSDOM non
attesta la qualità del rendering visuale o il VSCode desktop reale.

I probe HTTP distinguono catalogo, chat e strumenti: la discovery non certifica
la generazione. Il controllo strumenti espone solo una funzione echo senza
effetti e registra l'uso per account senza creare missioni o conversazioni.
La riconciliazione lifecycle nega l'accesso a member/viewer e conserva la
quarantena quando manca la conferma della fine dell'esecutore. Queste sono
fixture locali: non attestano la fine di un processo sul cluster reale.

Il recupero del coordinator converte i passi di deployment ancora `running`
in `uncertain`, anche quando l'operazione esterna è già interrotta. Conserva ID,
ricetta e istante iniziale; non inventa una fine e non ripete il comando.

Il benchmark usa 60 richieste di servizio dopo cinque riscaldamenti e due code
indipendenti di 30 richieste ciascuna. Riporta n, p50/p95 e condizioni. Non
contatta modelli esterni e non misura le prestazioni delle vostre GPU.

## Limiti dichiarati

Un checkpoint estrattivo non deduce automaticamente che una frase sostituisce
una specifica decisione. Conserva l'ordine e il testo; una rappresentazione
semantica esplicita può essere registrata nel checkpoint con i riferimenti.
Nessun budget finito può contenere tutte le conversazioni: la lacuna rimane
visibile, non nascosta da una promessa di memoria al 100%. I token di pensiero
privati di un altro runtime non vengono trasferiti.

I manifest del contesto catturano l'assemblaggio all'inizio del tentativo e a
ogni cambio di rotta. Le successive chiamate interne del ciclo strumenti sono
registrate nel journal; il manifest non pretende di essere una nuova copia
integrale del prompt dopo ogni tool result.

La verifica di continuità dell'interfaccia web/VSCode e di provider OAuth reali
è distinta dai test di compilazione e persistenza descritti qui.
