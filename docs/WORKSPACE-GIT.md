# Workspace e account Git

Nella chat apri i tre puntini e scegli **Strumenti della cartella → Cartella e Git**. Verifica server e percorso nella testata. Sul Web e in VS Code il pannello legge la destinazione della conversazione e mostra ramo, commit e modifiche locali se disponibili.

Nella cartella iniziale del server gli operatori autorizzati possono sincronizzare il repository. Quando la chat usa una sottocartella, il pannello permette di consultare il repository di quella cartella in sola lettura. Per una cartella gestita dall’editor usa le funzioni Git di VS Code. Se la destinazione è cambiata, riapri la conversazione e verifica il percorso prima di procedere.

## Collegare il repository

1. In **Account Git personali**, apri **Aggiungi un account Git**. Inserisci un nome riconoscibile, il servizio, lo username Git e il token personale rilasciato dal servizio. Per leggere repository pubblici puoi lasciare vuoto il token. Il servizio remoto stabilisce i permessi di lettura e scrittura.
2. Seleziona il profilo dal menu del progetto. Ogni operatore può registrare più identità, anche per lo stesso host, e scegliere profili diversi in progetti diversi. Chi condivide un progetto usa la propria selezione. La credenziale è cifrata nel coordinator e viene inviata al servizio selezionato soltanto durante l’accesso Git.
3. In una cartella vuota inserisci l’URL HTTPS del repository e il nome di un ramo già pubblicato. **Clona nella cartella vuota** crea la copia di lavoro. Una cartella contenente file propri va conservata: scegli un checkout esistente o una nuova cartella vuota.
4. Per un checkout già presente premi **Verifica remoto**. Il coordinator legge la ref del ramo dall’`origin` con il profilo scelto. Il risultato mostra il commit remoto osservato. Un profilo salvato diventa verificato per quell’operazione soltanto dopo una risposta valida dell’host.

In VS Code il token viene richiesto dal campo protetto dell’extension host: non
transita nel webview. Sul Web il campo viene svuotato appena parte l’invio, anche
se il salvataggio fallisce. **Credenziale Git** permette di conservare il token,
impostarne uno nuovo o rimuoverlo; per un nuovo profilo si può scegliere
esplicitamente l’accesso senza token ai repository pubblici. Annullare il prompt
nativo lascia il profilo invariato.

## Ricevere e pubblicare

**Fetch** aggiorna i riferimenti del repository senza modificare HEAD e file di lavoro. **Ricevi · fast-forward** aggiorna il ramo e i file quando il commit remoto discende dal commit locale. **Pubblica commit…** mostra account, repository, ramo, commit remoto atteso e commit locale. **Conferma push** pubblica i commit già presenti nel checkout. Il coordinator controlla la discendenza tra i commit e applica un controllo atomico sul valore del ramo remoto. Se il ramo remoto cambia nel frattempo serve una nuova osservazione. Puoi anche pubblicare un ramo locale ancora assente sul servizio. La conferma indica **Nuovo ramo remoto** e la pubblicazione richiede che il ramo sia ancora assente.

Il pannello richiede un checkout pulito. In caso di modifiche locali, conservale o committale nell’editor e premi **Aggiorna stato**. In caso di divergenza risolvi l’integrazione nel normale ambiente di sviluppo e ripeti **Verifica remoto**. Un worktree gestito per una missione continua ad avere i suoi comandi dedicati di promozione e pulizia.

## Ricevute e interruzioni

Apri **Ricevute di sincronizzazione** per trovare azione, ramo, commit e stato. Dopo un’interruzione durante una scrittura, il blocco vale anche per gli agenti e gli altri progetti con workspace sovrapposti. Verifica che gli esecutori locali e gli eventuali processi delegati sul servizio remoto abbiano terminato. Nel pannello della stessa identità seleziona il profilo originale, descrivi l’evidenza, quindi usa **Conferma arresto e verifica commit**. Il coordinator controlla il gruppo del processo registrato e il commit effettivo prima di rimuovere il blocco. Conserva i journal durante aggiornamento e ripristino.

## Servizi abilitati e ruoli

GitHub.com e GitLab.com sono abilitati nelle installazioni standard. Per un Git aziendale chi amministra il coordinator può aggiungere l’origine al config attivo. Per esempio:

```json
{"gitOrigins":["https://git.example.org"]}
```

Il repository deve appartenere all’host del profilo. Il trasporto usa Git smart HTTP(S). L’`origin` comune in forma `git@host:organizzazione/repo.git` viene risolto sul corrispondente HTTPS. HTTP in chiaro è disponibile solo su loopback e su origine aggiunta dall’amministratore. Clone e sincronizzazione supportano checkout standard locali e sui runner SSH aggiornati. Worktree collegati, Git LFS con filtri locali personalizzati e merge non fast-forward richiedono ancora l’editor. Per protocollo, ricevute e riconciliazione SSH consulta [Git sui server di esecuzione](GIT-REMOTE.md). Il ruolo operatore o amministratore è necessario per usare i profili e sincronizzare. Il profilo Git, il login personale della Control Room e gli account di inferenza appartengono a tre sistemi distinti.

## API

| Metodo e risorsa | Funzione |
|---|---|
| `POST /api/conversations/:id/git/state` | Verifica `expectedWorkspace` e legge il checkout della conversazione. In una sottocartella esclude profili, origini e ricevute della radice. |
| `POST /api/conversations/:id/git/profile` | Verifica `expectedWorkspace` e seleziona `profileId` nella cartella iniziale. |
| `POST /api/conversations/:id/git/sync` | Verifica `expectedWorkspace` e applica le azioni di sincronizzazione descritte sotto, solo nella cartella iniziale. |
| `GET /api/projects/:id/git` | Stato locale osservato, origini abilitate, profili personali, selezione, ricevute recenti dell’utente. |
| `POST /api/git-profiles` | Crea un profilo con `label`, `origin`, `username` e `token` facoltativo. |
| `PATCH /api/git-profiles/:id` | Aggiorna il proprio profilo. Omettere `token` conserva la credenziale. Una stringa vuota la rimuove. |
| `DELETE /api/git-profiles/:id` | Rimuove profilo, credenziale e selezioni associate. Prima occorre riconciliare eventuali operazioni incerte. |
| `POST /api/projects/:id/git/profile` | Imposta la selezione personale con `profileId`. Una stringa vuota la azzera. |
| `POST /api/projects/:id/git/sync` | `action` accetta `inspect`, `clone`, `fetch`, `pull`, `push`, `reconcile`. Ogni richiesta identifica il `profileId` scelto. Clone richiede `repository` e `branch`. Pull e push includono anche `expectedHead`. Push richiede `expectedRemoteHead` e `confirm:true`. La riconciliazione usa `operationId`, `executorStopped:true` e `note`. |

Per tracciare la versione dei moduli, pubblicare un candidato o consultare le sue prove, apri **Candidati e moduli condivisi**. [Guida alle RC e alle verifiche](RC-MODULI.md)
