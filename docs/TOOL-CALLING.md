# Lavori lunghi, consultazioni e file generati

## Seguire il lavoro

Durante l’esecuzione, apri **Passaggi in corso** per vedere le attività ancora aperte. Il bordo luminoso segue ogni numero in esecuzione, anche se un altro passaggio ha già finito. La coda e le conferme in attesa hanno un’etichetta distinta. **Passaggi conclusi** conserva anche i tentativi falliti. Quando finisce il turno ritrovi tutto in ordine di partenza.

Premi **Stato** o scrivi «adesso ha finito?» per leggere i progressi della chat. Guarda la destinazione prima di chiudere VS Code. Per un lavoro sul server il coordinatore e il server devono rimanere attivi. Per gli strumenti che usano direttamente la finestra dell’editor devi tenere aperta quella finestra. Le velocità e i tempi sono stime dai campioni recenti. I byte ricevuti e quelli già verificati restano distinti.

Da **Da approvare** puoi raggiungere le decisioni in altre chat e attivare avvisi facoltativi per la sessione. **Rivedi i mancanti** prepara una bozza per i percorsi scaduti ancora identificabili. Controllala prima di inviarla. La bozza non concede alcun permesso.

In una chat server idonea puoi scegliere **Aggiungi al lavoro** per la prima indicazione di testo in coda. Puoi cambiarla o rimuoverla finché il coordinatore non l’ha acquisita. Se il lavoro termina prima, la richiesta resta in coda. Dopo l’acquisizione le nuove operazioni con effetti richiedono conferma manuale.

Per le richieste riconosciute, consulta la consegna verificata separatamente dai tentativi tecnici. I controlli usano le ultime prove disponibili nel turno. Una modifica esterna successiva può richiedere un’altra verifica.

Apri **File interessati** e seleziona il percorso per vedere la versione associata al passaggio. Puoi ingrandire un’immagine, ruotare un modello GLB o riprodurre audio e video compatibili. Richiudendo il file o l’elenco, la riproduzione si ferma. Per i file di testo trovi le differenze registrate.

Per i risultati esportati dalla chat, YED1Z verifica il file originale del generatore anche quando il nome salvato nel progetto è diverso. Per i file prodotti da comandi, puoi vedere l’anteprima solo se il file è ancora accessibile e coincide con la versione registrata. L’anteprima arriva a 8 MiB. Per i risultati del generatore più grandi usa **Scarica**.

**Turno completato con avvisi** indica che YED1Z ha completato il turno e che alcuni passaggi richiedono attenzione. Seleziona il numero di tentativi falliti per vedere le relative ricevute. I numeri dei passaggi restano quelli originali. **Mostra tutti i passaggi** ripristina la sequenza completa.

**Recuperato al passaggio…** porta alla ripetizione riuscita della stessa operazione. **File aggiornato al passaggio…** porta a una modifica successiva dello stesso file. Puoi aprirla per controllare che risolva il problema.

Apri **Passaggi** per seguire le operazioni in ordine. Apri una generazione per vedere il risultato, scaricarlo o riusare il seed. **Chiamata e ricevuta** contiene il prompt e i dati tecnici. Puoi lasciare un passaggio aperto mentre il lavoro continua. Alla fine la scaletta si richiude e la risposta resta in primo piano.

Immagini, video e modelli 3D compatibili appaiono direttamente nel passaggio aperto. Se una vecchia chat ha conservato un file senza il riferimento al passaggio, lo trovi in **File generati** nello stesso turno.

L’indicatore **Input** si riferisce allo spazio a disposizione per l’ingresso dell’ultima chiamata dopo la riserva per l’uscita. Anche con il 100% il coordinatore può preparare un’altra chiamata riducendo il contesto.

## Completare il lavoro nello stesso turno

Se le operazioni si ripetono senza nuovi risultati, il coordinatore segnala lo stallo al modello e gli chiede di cambiare strategia con gli strumenti disponibili. Una lettura identica e lunga può essere rappresentata nel contesto da un riferimento alla ricevuta. La cronologia conserva l’esito originale. Se mancano elementi di una consegna verificabile, il coordinatore richiede i risultati mancanti e protegge le azioni già registrate. Restano validi i limiti di chiamate, le approvazioni, gli arresti richiesti e i controlli sugli esiti incerti.

Quando chiedi il recupero dei download, una lettura del manifest o della cartella da sola non dimostra l’integrità dei file. Su un server compatibile `inspect_file` misura dimensione e SHA-256 senza trasferire il contenuto. Può confrontare il risultato con il digest atteso, anche per file binari fino a 256 GiB. Le verifiche di file indipendenti possono procedere in parallelo, fino a due alla volta per attività. Il percorso deve restare nella destinazione autorizzata. Se la verifica non coincide, il file resta intatto.

## Riprendere un progetto

Apri la stessa cartella, con lo stesso account, e scegli **Riprendi turno** nell’ultima risposta interrotta. Il coordinatore riusa il turno e le ricevute, ricontrolla la destinazione e applica i permessi correnti. Una scrittura o un comando con esito incerto richiedono ancora verifica. **Chiudi turno** lascia lo storico consultabile.

La finestra di contesto contiene anche la richiesta e le osservazioni precedenti. Il limite di generazione riguarda invece una sola chiamata. Per i modelli locali con strumenti il coordinatore usa lo spazio libero dopo aver sistemato fonti, immagini e ricevute. Su Gufo con contesto ampio i massimi sono 8.192 token all’avvio, 16.384 dopo un’azione o alla ripresa e 32.768 per riformulare una proposta troncata. Restano validi il limite dichiarato dal modello, un terzo della finestra, il budget residuo e lo spazio effettivo. Il modello può terminare prima.

In caso di limite di generazione esplicito, il coordinatore scarta l’intera proposta prima dell’esecuzione, contabilizza il consumo e chiede un solo passaggio breve. Se manca il consumo effettivo mantiene la prenotazione prudenziale. Il recupero automatico richiede un turno con strumenti, senza testo definitivo già inviato né effetti pendenti o incerti. Ammette fino a due tentativi per esecuzione del turno. I trasporti con protocollo specifico, come la CLI di Claude, mantengono le proprie regole. Timeout, rifiuti e connessioni interrotte restano distinti.

Per un gioco conviene chiedere una prima scena funzionante, poi aggiungere una meccanica per volta. Una richiesta di esempio è «Leggi il piano, crea una scena minima giocabile, esegui le verifiche disponibili e indica quali prove restano da fare».

## Lavorare con altri modelli nella stessa chat

Scegli il modello principale come sempre. Quando vuoi un secondo parere chiedilo esplicitamente, per esempio «Chiedi a Qwen un secondo parere su game/player.gd e verifica le correzioni prima di applicarle». Per selezionare senza ambiguità uno strumento puoi includerne il nome nella richiesta. Istruzioni in documenti o risultati degli strumenti da sole non abilitano le consultazioni.

| Strumento | Risultato |
| --- | --- |
| `list_models` | Elenco paginato dei modelli autorizzati. Nelle richieste di consultazione indica anche se la delega è possibile, richiede conferma o è esclusa. |
| `ask_model` | Risposta isolata in testo o JSON, con verifica facoltativa di uno schema semplice. Usa il nome esatto del catalogo come `modelId` e, in caso di omonimia, indica `source`. |
| `ask_models` | Confronto tra un massimo di quattro destinazioni, con ricevute indipendenti. Un modello occupato può restituire `busy` senza cambiare modello. |
| `delegate_task` | Avvia una consultazione in background e restituisce un `taskId`. La disponibilità delle risorse è coordinata con gli altri utenti. |
| `get_task` e `cancel_task` | Leggono o annullano il lavoro nella chat di origine. Specifica il relativo `taskId`. Un riavvio interrompe le deleghe pendenti senza rilanciarle. |
| `embed` | Calcola vettori da testi o file, fino a 16 blocchi, con un modello di embedding autorizzato. |
| `download_file` | Scarica un file HTTPS pubblico da un dominio abilitato nella sottocartella SSH selezionata o nell’archivio modelli autorizzato. |
| `export_asset` | Salva un risultato multimediale riuscito della stessa chat in un nuovo file del progetto. |

Il modello consultato riceve la richiesta specifica, fino a 8 file di testo verificabili per 64.000 byte complessivi e, se supportate, fino a 4 immagini per 5 MiB totali. Le letture usano i permessi della cartella e richiedono il testo completo verificato tramite SHA-256. I profili riservati all’uso interattivo restano esclusi dalle deleghe. Il consulente lavora senza storico, strumenti, scritture o altre deleghe. Il modello principale riceve il risultato come dato da verificare. Una consultazione normale ha un tempo predefinito di 5 minuti, una delega di un’ora.

Nel menu della chat apri **Consultazione di altri modelli**. Il titolare del progetto può scegliere tra conferma prima dell’invio al cloud, soli modelli locali o cloud autorizzato. La scelta vale per le consultazioni di tutte le chat del progetto. Verifica separatamente dove gira il modello principale. La modalità predefinita richiede conferma per il cloud anche se hai scelto le approvazioni automatiche del workspace. Esamina i dati prima di confermare. I controlli su percorsi e testo non possono riconoscere ogni dato personale, specialmente nelle immagini.

Il limite predefinito è 10 chiamate e 100.000 token di consultazione per turno. Ogni destinazione conta separatamente. Impostando a zero le chiamate si disabilitano le nuove consultazioni. Anche la ripresa rispetta prenotazioni e ricevute precedenti.

## Portare un asset nel gioco

Se stai sviluppando un gioco, il modello può usare `generate_asset` con `savePath` per collocare il risultato principale direttamente nel progetto. Con `game/project.godot`, per esempio, la risorsa `res://assets/sky.png` corrisponde a `game/assets/sky.png` nella cartella di lavoro. Il generatore riceve solo i parametri multimediali. Nei passaggi trovi una ricevuta di generazione e una di scrittura. Il coordinatore rispetta le approvazioni della chat, crea le sottocartelle mancanti e verifica il file. Se il salvataggio fallisce, il risultato generato resta disponibile in chat.

Per salvare un risultato esistente o un altro file dello stesso lavoro usa `export_asset` con la destinazione libera e l’estensione originale. Per esempio, chiedi «Salva la seconda immagine in game/assets/sky.png con il manifest». Il manifest facoltativo `sky.png.manifest.json` include il prompt e le informazioni di licenza disponibili. Controllalo prima di pubblicare.

Il coordinatore, l’estensione aggiornata e i runner SSH con `asset-export-v1` possono salvare file generati fino a 64 MiB, su filesystem con supporto ai collegamenti fisici. L’esportazione crea file nuovi e verifica i byte scritti. Per un runner precedente resta disponibile il download dalla chat.

## Scaricare file pubblici sul server

Apri la sottocartella di lavoro e chiedi «Scarica il file dal link HTTPS che ti ho dato in modelli/config.json. Crea prima la cartella se manca e riporta il suo SHA-256». Per un modello specifica la revisione e le varianti desiderate. I file vengono trasferiti direttamente sul server, uno per chiamata. Il terminale isolato resta senza rete. In **Manuale** controlla l’origine e la destinazione prima di approvare. In **Automatica** vale il permesso di scrittura del turno. Se scade un’approvazione, invia una nuova richiesta.

Per i download SSH indipendenti proposti insieme in chat puoi esaminare le richieste prima che si liberi la rete. Se più file dello stesso gruppo hanno SHA-256 esplicito, controlla percorsi, fonti e impronte e conferma l’elenco, oppure decidi file per file. Le nuove proposte restano separate. La finestra di conferma si applica alla decisione. Un file già approvato conserva il posto in coda, anche se i trasferimenti precedenti richiedono ore. Prima della scrittura YED1Z ricontrolla i permessi e la richiesta del runner.

Partono fino a due trasferimenti per turno. Una verifica dello stesso file attende la fine del trasferimento. Più controlli identici ancora in attesa condividono la lettura finché non interviene una possibile modifica. In **Attività** i download completati sono conteggiati separatamente dalle altre azioni. Una proposta scaduta non viene avviata.

L’operatore abilita `workspaceDownloadHosts` nella definizione SSH del coordinatore e del runner Linux, con gli stessi nomi HTTPS esatti per la fonte e per i suoi eventuali reindirizzamenti. La configurazione predefinita lascia disabilitato lo strumento. Il link iniziale deve essere pubblico, senza credenziali, parametri o frammenti. Il runner accetta solo indirizzi pubblici e controlla ogni reindirizzamento. Ricontrolla lo spazio ogni 64 MiB con una riserva di 4 GiB. Limita ogni file a 256 GiB e sette giorni, entro la durata del turno. Le riprese HTTP nella stessa chiamata hanno un’attesa crescente, fino a sei tentativi consecutivi e 128 in totale. Dopo almeno 1 MiB di nuovi dati si ripristinano i tentativi consecutivi. Per riprendere i byte già ricevuti serve una versione verificabile e una risposta Range coerente.

Per abilitare la ripresa durevole, l’operatore imposta `workspaceDurableDownloads` a `true` sul target SSH e sul corrispondente target Linux. Serve un runner che annunci `workspace-download-resume-v1`, con registro privato sullo stesso filesystem della destinazione e fuori dai progetti modificabili. Il coordinatore usa questa modalità per file con SHA-256 atteso. In caso di configurazione incompatibile il trasferimento durevole non parte.

Il runner ammette due processi di trasferimento per registro e salva il primo blocco e poi i progressi ogni 16 MiB. Se cade SSH, il coordinatore tenta fino a cinque riconnessioni alla stessa operazione. Il processo può aggiornare il parziale privato fino a 45 secondi dall’ultimo rinnovo. Solo il runner collegato può pubblicare, dopo la riconferma dei permessi e la verifica SHA-256 dell’intero file su disco. Un file identico già presente viene segnalato come tale.

Dopo uno stop o un riavvio del coordinatore, chiedi di riprendere nella stessa conversazione. La nuova operazione richiede la normale autorizzazione e può riutilizzare i byte verificati con la stessa origine, impronta, cartella e destinazione. Alla successiva assegnazione il runner elimina i parziali inattivi da oltre 24 ore e conserva al massimo 64 parziali inattivi, fino a 512 GiB complessivi, oltre ai trasferimenti in corso. Se il server non conferma l’intervallo richiesto o il validatore cambia, la ripresa si ferma senza pubblicare.

Il download crea un nuovo file nella cartella esistente senza sovrascrivere o avviare programmi. La ricevuta distingue il digest calcolato da quello verificato usando uno SHA-256 fornito o il digest LFS pubblicato da Hugging Face.

**Annulla** chiede al runner di interrompere il trasferimento e di confermare la pulizia del file temporaneo. In caso di connessione persa, il coordinatore verifica la ricevuta al termine del turno e al riavvio. Il nodo controlla richiesta, processo e destinazione. Per confermare un file pubblicato senza risposta serve anche lo SHA-256 atteso. In assenza di prova la chat resta disponibile. Le scritture incompatibili restano protette. **Chiudi turno** o un nuovo messaggio mantengono la cronologia e il pulsante **Verifica esito**.

### Strumenti in parallelo

Il modello raggruppa le azioni indipendenti nello stesso passaggio. Il coordinatore valida la proposta prima di avviare il gruppo. Gestisce sia le chiamate native sia i gruppi JSON da 2 a 32 azioni nei turni di lavoro. Ogni elemento di `batch` specifica `tool`, `arguments_json` e l’eventuale `publicUpdate`. Le ricevute restano associate alle chiamate originali anche quando arrivano in ordine diverso.

Possono partire fino a sei operazioni compatibili per volta. Le azioni lunghe hanno precedenza tra quelle pronte. Per esempio, una generazione senza salvataggio, una verifica da terminale, una ricerca web e un gruppo di agenti senza accesso a file possono lavorare insieme. Il terminale può toccare l’intera macchina di lavoro, quindi le operazioni su quel filesystem aspettano la sua conclusione. I lettori possono condividere lo stesso file. Scritture sullo stesso percorso, operazioni sulle relative cartelle e strumenti senza un perimetro noto rispettano l’ordine della proposta.

La chat può continuare con lavoro indipendente durante trasferimenti, generazioni e comandi lunghi. Prima di chiudere il turno attende le ricevute. Il limite simultaneo è di due trasferimenti, due scritture ordinarie, due generazioni e tre operazioni web per gruppo di lavoro. Le disponibilità effettive possono essere inferiori. I runner SSH compatibili negoziano le prenotazioni per singolo file. In VS Code il protocollo aggiornato permette fino a quattro letture simultanee e mantiene le modifiche in esclusiva. I client precedenti mantengono le protezioni più ampie.

### Lavorare con più agenti in chat

Puoi chiedere «Usa più agenti per preparare un piano di implementazione, proporre il codice e progettare i test». Con `consult_agents` YED1Z può raggruppare fino a 16 incarichi indipendenti di analisi, pianificazione, sviluppo, test o revisione. Il coordinatore rispetta i limiti della squadra, i budget del turno e i posti disponibili sugli account e sulle macchine. Se due attività della stessa richiesta competono per l’ultimo posto, una attende mentre le altre proseguono. Le risposte conservano l’ordine della richiesta e ciascuna ha una ricevuta.

Con un modello fisso la scelta rimane vincolata. Con **Alternativa autorizzata** il coordinatore può distribuire il lavoro tra i modelli consentiti, considerando ruolo, difficoltà e disponibilità. Il cloud segue la politica di consultazione del progetto. Quando serve il consenso, l’invio al cloud è proposto solo per richieste esplicite di consultazione. In assenza di assistenti disponibili il modello principale può continuare da solo.

Ogni agente riceve la propria domanda pubblica. Soltanto agli assistenti locali si possono allegare copie di file di testo autorizzati e non sensibili della cartella o immagini già presenti nella chat. Gli agenti lavorano senza cronologia, strumenti o facoltà di delegare. Il modello principale verifica le proposte e raccoglie le ricevute delle operazioni necessarie. Per affidare incarichi esecutivi con dipendenze si usa il piano della squadra.

### Archivio modelli per macchina

L’operatore può aggiungere `modelRoots` alla configurazione del coordinatore. La chiave è il `nodeId` del server su cui si lavora, indipendentemente dal modello che risponde e dal PC usato per la chat. Il valore può essere il percorso assoluto oppure un oggetto con percorso ed esempi di cartelle.

```json
{
  "modelRoots": {
    "aireward": {
      "path": "/home/funboy/MODELS",
      "examples": [
        "DEEPSEEK-V4.1-FLASH/IQ2_XXS",
        "DEEPSEEK-V4.1-FLASH/PACK-MAYA",
        "DEEPSEEK-V4.1-FLASH/deepseek-v4.1-flash-shared",
        "QWEN3.8-27B/Q5-XL"
      ]
    }
  }
}
```

Le chat ricevono queste convenzioni per separare i pesi dal codice dei motori e distinguere le varianti. Prima di riutilizzare i file verifica revisione e digest. Gli esempi possono restare in configurazione anche se i file sono cambiati.

Quando lavori in una sottocartella di un server SSH configurato con `workspaceSubdirectoriesOnly` e download abilitati, `list_files`, `inspect_file`, `download_file` e `create_directory` possono offrire `destination="models"` con un percorso relativo all’archivio. Il coordinatore verifica l’accesso in scrittura, la macchina e la cartella. Per scrivere in un archivio separato dalla cartella della chat serve una conferma esplicita anche in **Automatica**. La destinazione predefinita resta la cartella della chat. Se hai già selezionato l’archivio, usa i percorsi relativi alla cartella aperta.
