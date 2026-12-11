# Qualifica dell’harness orizzontale

<!-- yed1z-harness-live-qualification:start -->
L’ultima qualifica è stata completata sul sorgente `7f7c0115480b28f4e135ca8777467b4885fdbc06` e sul runtime `53e561c8411bcca4f89387eb905179a7a66733615bf037330c68205ab5b04792`: catena reale di nove controlli con quattro fonti di inferenza, confronto dei byte e delle approvazioni, lettura SSH supplementare, interfacce Web/VS Code e rimozione delle sole chat di collaudo. Il [verbale finale](../../release/evidence/yed1z-harness-kernel-2026-12-11/validation.json) separa queste prove dai test automatici e dai tentativi precedenti. Gli esiti negativi descritti sotto sono storico conservato; non certificano né descrivono lo stato di questa consegna.
<!-- yed1z-harness-live-qualification:end -->

La consegna deve rendere affidabile l’intero ciclo di lavoro: consultare, cercare, modificare, eseguire, ricercare sul web e riprendere il lavoro con un altro modello o client. Il catalogo degli strumenti deriva da workspace, autorizzazioni e capacità del trasporto. La formulazione della domanda non deve togliere strumenti disponibili al modello.

Il caso del file `base.txt` che la chat descriveva senza averlo letto è una regressione obbligatoria di questo contratto. Una correzione limitata a quel nome di file o a un classificatore di frasi non qualifica il prodotto.

## Contratto comune

```mermaid
flowchart LR
    U[Persona e autorizzazioni] --> D[Server e cartella del turno]
    D --> R[Registro strumenti e schemi]
    R --> P[Adattatore del modello]
    P --> V[Validazione delle chiamate strutturate]
    V --> A[Policy e approvazioni]
    A --> E[Runner autorizzato]
    E --> C[Risultato e ricevuta durevole]
    C --> P
    C --> H[Cronologia e interfaccia]
```

La modalità manuale permette letture e proposte, mentre gli effetti attendono la decisione dell’operatore. La scelta esplicita di approvazioni automatiche applica i permessi del turno entro i limiti del ruolo e della destinazione. Il deploy mantiene un’autorizzazione separata. Il coordinator rivalida la destinazione e i permessi anche immediatamente prima dell’effetto.

I blocchi di codice e le descrizioni del modello non vengono interpretati come azioni eseguite. Un’intera risposta con più chiamate supera la validazione degli argomenti prima che una sua chiamata possa richiedere approvazione o partire. Questa validazione preventiva non equivale a una transazione sul filesystem: gli errori successivi durante l’esecuzione devono conservare gli effetti già osservati, senza replay automatici.

La disponibilità degli strumenti e il completamento della richiesta sono controlli separati. Una richiesta operativa non è completata solo perché il modello ha terminato il testo: servono ricevute correnti della destinazione autorizzata. Se non ha emesso alcuna azione, il ciclo può chiedere una sola correzione strutturata; una mancata azione resta un errore esplicito. Un diniego o un effetto incerto non autorizzano il replay.

La ricerca automatica di file e report archiviati è limitata alla destinazione attestata del turno, prima del ranking e dopo eventuali attese. Stesso server e stesso nome di file non rendono equivalenti due cartelle. La cronologia conserva anche risposte inesatte, etichettate come testo storico e affiancate alle ricevute realmente registrate. Documenti allegati esplicitamente e memoria approvata restano fonti documentali, senza diventare prove del filesystem corrente.

La dichiarazione di supporto ai tool del provider non certifica la fedeltà dei valori stringa. Il profilo di trasporto dell’harness può selezionare chiamate native o proposte JSON con schema per un modello, mantenendo lo stesso catalogo, coordinator e runner. La scelta è configurata e persistente, non dedotta dal nome commerciale del modello o dalla frase dell’utente. Il contenuto proposto non viene corretto in silenzio per farlo coincidere con la richiesta.

## Dimensioni della qualifica

| Dimensione | Copertura richiesta |
| --- | --- |
| Inferenza | Locale HTTP, Claude, Antigravity e Codex condividono il contratto di strumenti e ricevute. Le differenze di trasporto e le capacità mancanti restano dichiarate. Ogni trasporto viene verificato sul candidato; il comportamento di un provider non certifica gli altri. |
| Persone | Funboy, Cooper e Math vedono il catalogo autorizzato. Chat private, contenuti condivisi e grant sul filesystem rimangono distinti. I test HTTP includono ruoli diversi e revoche. |
| Server | `01-EVO-X3`, `02-EVO-X3`, `Server-Dev-RPC`, `Server-Prod-GPU`, `Server-VPS`, in ordine alfabetico. Home e sottocartella conservano la stessa identità di macchina; due macchine con lo stesso percorso rimangono distinte. |
| Client | Web desktop, Web mobile e VS Code reale mostrano la stessa conversazione e le stesse ricevute, con indicatore evidente di server e percorso. |
| Autonomia | Manuale, permesso esplicito, approvazione concessa, negata, scaduta o superata; ruolo o grant revocato prima dell’effetto. |
| Ciclo di vita | Risposta normale, errore modello o tool, coda, annullamento, rete interrotta, riavvio e riconciliazione. Uno stato incerto impedisce il replay dell’effetto. |

La qualifica combina test deterministici ai confini HTTP/RPC/filesystem e prove reali mirate. Non richiede il prodotto cartesiano di tutte le combinazioni live. Ogni prova reale identifica commit e digest dell’artefatto: un risultato della release precedente non certifica automaticamente quella nuova.

## Matrice dei comportamenti

| Area | Percorso positivo | Confine o fallimento | Evidenza necessaria |
| --- | --- | --- | --- |
| Catalogo strumenti | Domanda generica, richiesta di consultazione e richiesta operativa vedono lo stesso catalogo autorizzato. | Tool non supportato, ruolo limitato, permesso revocato; il testo del modello non conferisce autorità. | Schema inviato all’adattatore e inventario registrato dal coordinator. |
| Lettura | File annidato, Unicode, BOM/CRLF e intervalli di righe. | File assente, binario, troppo grande, protetto o raggiunto tramite collegamento fuori root. | Percorso effettivo, SHA dei byte e output osservato. Un errore non diventa contenuto inventato. |
| Ricerca | Ricerca per nome e contenuto, percorsi relativi e paginazione coerente. | Nessun risultato, più omonimi, copertura limitata, directory negata. | Risultato o limite esplicito; scelta richiesta quando i percorsi sono ambigui. |
| Modifica | Lettura → hash → proposta concreta → approvazione → write/patch → riscontro. | Hash superato, patch ambigua, argomenti invalidi, diniego o cambio di server. | File e diff corrispondono ai byte approvati; nessun effetto prima della decisione o dopo un rifiuto. |
| Comando | Ricetta configurata nel workspace, inclusa una sottocartella della home. | Ricetta inesistente o riservata al controller, shell arbitraria, argomenti aggiuntivi, diniego o cancellazione. | Destinazione, cwd, output, exit code e conteggio degli effetti. |
| Web | Richiesta naturale, ricerca disponibile per il provider, apertura della fonte e citazione. | URL privato, errore di ricerca, pagina non letta; nessun invio di file o conversazione privata nella query pubblica. | Motore, query pubblica, URL e fonti effettivamente osservate. |
| Continuità | Cambio modello o client conserva intento, correzioni, tool-call/result e provenienza. | Memoria o chat privata non condivisa; compattazione che perde un risultato o lo separa dalla chiamata. | Stessi run e ricevute, cronologia accessibile correttamente, omissioni dichiarate. |
| Errori | Errore degli argomenti o del runner restituito al modello e alla UI. | Nessun dispatch per schema invalido; nessuna pseudo-chiamata ricavata dalla prosa. | Errore strutturato, call ID e ricevuta fallita; nessuna falsa attività completata. |
| Approvazioni | L’operatore vede server, percorso e modifica/comando concreto. | Approvatore non autorizzato, contenuto cambiato, decisione vecchia, effetto incerto. | Decisione associata all’operazione, rivalidazione del runner e journal durevole. |
| Routing | Cambio provider conserva destinazione e contesto; alternativa autorizzata prima degli effetti. | Quota inclusa sotto riserva, account disabilitato, credenziali personali o risposta già parziale. | Rotta effettiva nella risposta; controllo quota e nessun replay su un altro modello. |
| Revisione | Revisore identifica run, task, tentativo e candidato correnti e legge i sorgenti. | Report o hash storici confusi con il file modificato; tentativo precedente trattato come corrente. | Ricevute correnti separate dalla storia, provenienza degli artefatti, confronto sul candidato reale. |
| Attività lunghe | Il lavoro sopravvive al polling o alla riapertura del client; osservazioni recenti hanno priorità nel budget di contesto. | Timeout di trasporto scambiato per fine esecuzione; ripresa senza riconciliazione; contesto troppo grande. | Stato durevole, lease, checkpoint e omissioni tracciate, senza doppio effetto. |
| Interfaccia | Badge grande con server e percorso; attività, terminale, diff e file modificati derivano dalle ricevute. | Scheda superata, bozza per altra cartella, viewport stretta, reload o cronologia non caricata. | Browser ed editor reali; uno stato non caricato è distinto da nessun tool eseguito. |

## Prove automatiche e operative

Le regressioni [harness-action-contract](../../tests/harness-action-contract.test.ts) attraversano HTTP e filesystem: inventario indipendente dalla frase, lettura manuale con SHA, proposta di scrittura, diniego, approvatore estraneo, argomenti invalidi e rifiuto di un batch completo prima degli effetti. I test [review-context](../../tests/review-context.test.ts) verificano due versioni reali dello stesso file, separazione delle ricevute per tentativo e budget di una revisione lunga. Si affiancano alle suite esistenti di esecuzione, adattatori, destinazioni, concorrenza, continuità e interfaccia; non le sostituiscono.

Le regressioni [context-provenance](../../tests/context-provenance.test.ts) verificano file omonimi in cartelle diverse dello stesso server, identità macchina/directory cambiate, scope legacy sconosciuti, rivalidazione dopo embedding e conservazione della cronologia con un ID di ricevuta inventato. Il metadata del coordinator deve mostrare zero strumenti realmente osservati per quella risposta, senza cancellare o riscrivere il messaggio originale.

Lo smoke del nuovo candidato esegue una catena read/create/patch/command con approvazioni manuali concrete, un diniego e una rilettura dopo il cambio di modello. Il contenuto richiesto viene confrontato integralmente con la proposta prima di approvarla e con i byte finali dopo l’effetto. La ricerca web naturale e la lettura Codex reale completano il controllo dei percorsi di inferenza. Il test Codex usa l’identità di un altro operatore autorizzato del team e il vincolo `codexSharedIncludedOnly`, con verifica della quota al dispatch.

Le fixture cloud contengono esclusivamente testi sintetici e fonti con provenienza da quei collaudi. Il solo controllo del caso reale legge tramite il modello locale il file indicato dall’utente. Ogni turno registra versione, modello effettivo, destinazione, tool, esiti, SHA e asserzioni. Le chat sintetiche necessarie al controllo visivo restano disponibili fino al termine della verifica; le altre vengono rimosse tramite le API ordinarie.

Il lettore supporta documenti HTTPS pubblici statici HTML, XHTML, testo e Markdown. La ricerca del coordinator interroga prima l'indice con la query pubblica originale: riconoscere un prodotto non la sostituisce con pagine fisse. Un indice indisponibile resta un errore osservato; il modello può proseguire con una lettura diretta pubblica e controllata. `open_web_source` accetta una fonte numerata con ricevuta oppure un URL HTTPS; un URL proposto diventa fonte letta solo dopo un fetch riuscito. I link estratti dalla pagina restano osservazioni e non avviano fetch impliciti.

Il contratto predefinito della ricerca tramite indice richiede almeno una pagina letta prima di dichiarare completato il turno. Una promessa come «leggo ora» senza chiamata strutturata produce una sola richiesta di correzione, poi un errore esplicito se manca ancora la ricevuta. I test coprono anche domande senza verbi di consultazione, ricerche proposte dal modello e indici con etichette di provider nativi: nessuna etichetta sostituisce l'evidenza. L'eccezione per la ricerca nativa richiede un'operazione realmente osservata e attestata dal coordinator con task, route, account e proprietario coerenti. Una consultazione esplicita o tentata richiede comunque una pagina. Questo default può aggiungere una lettura anche quando si desidera soltanto un elenco di link; un contratto separato per la sola scoperta non è esposto in questa release.

Il risultato del terminale non sostituisce il completamento delle altre parti del turno. Se il modello o un controllo di completamento fallisce dopo un comando riuscito, la ricevuta, l'output e i file modificati restano disponibili, mentre il turno conserva l'errore effettivo. Il messaggio attribuisce l'output al servizio e segnala l'incompletezza; non ripete il comando. Le regressioni [control-plane](../../tests/control-plane.test.ts) verificano sia il lavoro composto web e terminale sia l'indisponibilità del modello dopo un'ispezione del filesystem.

Una lettura della ricevuta corrente aggiorna la proiezione del messaggio e i riferimenti per il turno successivo, mantenendo immutabile la ricevuta di ricerca originale. Vale anche per un ID esplicito: il riepilogo deve indicare la pagina realmente consultata. Aprire una ricevuta più vecchia dopo un'altra ricerca conserva invece la selezione recente. La regressione HTTP [route-web-actions](../../tests/route-web-actions.test.ts) verifica proposta derivata dal contesto, ricevuta, messaggio finale e contesto della consultazione successiva; questo controllo automatico non sostituisce la qualifica del nuovo artefatto distribuito.

Il parser HTML parse5 conserva sezioni, codice e tabelle. Ogni lettura restituisce una finestra di massimo 12 KiB, selezionata dalla query pubblica, dal frammento URL o dalla riga richiesta, con intervallo, totale righe, troncamento e `nextLine` espliciti. Le righe appartengono al documento estratto, non al sorgente HTML. Il trasporto controlla tutti gli indirizzi DNS e li vincola alla connessione TLS, rifiuta reti private e metadata, rivalida fino a tre redirect e limita tempo e byte. PDF, siti che richiedono JavaScript e documenti oltre 256 KiB non sono certificati: il fallimento rimane visibile, senza spacciare un estratto dell'indice per una pagina letta. Le regressioni [public-web-fetch](../../tests/public-web-fetch.test.ts) e [web-document](../../tests/web-document.test.ts) verificano questi confini senza contattare siti di terzi.

Il runner del PC collegato dall’editor offre attualmente elenco, ricerca nel testo, lettura, scrittura, patch e creazione di directory. Non offre ancora `find_files` o `run_command`; l’integrazione con il terminale nativo dell’editor è una capacità distinta. Le missioni CLI tradizionali non dichiarano callback web che non siano montati in quel trasporto. Le prove della chat con un provider non certificano la parità di missioni o runner non collaudati: il catalogo deve esporre queste differenze senza inventare capacità.

## Risultati storici precedenti alla qualifica

Sul runtime `7cac957bf6558a1107026b57f5e969839b02eb6a1b1a255936a62341705b9632` sono state osservate letture reali con Qwen, Claude e Antigravity e continuità nella stessa conversazione. La lettura su Server-Prod-GPU ha confermato il percorso indicato e i byte `base\n` tramite hash. Il primo falso negativo del test dipendeva dall’asserzione QA, che non considerava l’intestazione SHA della ricevuta; il rapporto originale è conservato.

Quel collaudo complessivo rimane **fallito**:

- Il modello ha proposto una scrittura senza LF finale nonostante la richiesta. Il QA l’ha approvata con un controllo incompleto. Il runner ha applicato fedelmente i byte approvati, ma la richiesta originale non era soddisfatta.
- Un turno successivo ha corretto i byte con una proposta verificata integralmente. La revisione ha però confrontato un report/hash precedente con le ricevute nuove e ha restituito `REVIEW_FAILED`.
- La ricetta `npm-test`, pur configurata sul target, è stata rifiutata prima dell’inferenza con `TERMINAL_COMMAND_UNAVAILABLE` nella cartella della conversazione.

La correzione della provenienza e l’ammissione orizzontale degli strumenti affrontano questi difetti. I test sul sorgente non bastano a dichiararli risolti in produzione: il nuovo artefatto deve superare la catena operativa sul proprio digest. Codex, diniego, comando e web non completati nel vecchio collaudo rimangono esplicitamente non qualificati da quella prova.

Anche il successivo runtime `87cebce6c2e7632469ba78efd1770a6ba39a9ca09c97c9d5174de6719c86ca83` ha fallito la catena completa, dopo letture reali riuscite con Qwen e Antigravity. Questa volta il controllo esatto della proposta ha rifiutato i byte senza LF **prima della scrittura**, lasciando il file assente. Nel turno di correzione Qwen ha poi dichiarato una proposta pendente e inventato un ID di ricevuta senza emettere tool; il run risultava `succeeded`. Il test si è fermato, conservando prima proposta, correzione e diagnosi come esiti negativi. Il contesto conteneva inoltre report automatici di una cartella diversa dello stesso server. Il filtro per destinazione e il controllo del completamento affrontano questi due difetti; una nuova qualifica deve dimostrarne l’effetto sul nuovo digest, senza attribuire al collaudo fallito i test non completati.

Sul runtime `0131cb1d158e8e733e179bf688c3b96777213c7fcbc2c469f72977dcb2d2d993` le due letture sono riuscite e i manifest primari hanno escluso gli artefatti di altre cartelle presenti nel corpus. La proposta di creazione è stata nuovamente rifiutata perché mancava LF. Una diagnostica separata, con due generazioni locali e **nessun tool eseguito**, ha confrontato lo stesso modello/account e lo stesso testo sintetico di 19 byte: la risposta HTTP nativa conteneva già 18 byte senza LF, mentre la proposta JSON con schema preservava tutti i 19 byte. La catena YED1Z JSON/SSE → validazione → runner ha preservato LF nelle fixture. Queste prove identificano un contratto di trasporto inadeguato a monte del coordinator; non isolano da sole la responsabilità tra generazione del modello e parser del backend.

Il backend osservato era `llama-server b13046`. L’[issue upstream 33752](https://github.com/ggml-org/llama.cpp/issues/33752), chiusa il 7 dicembre, descrive un diverso problema di delimitazione dei parametri vuoti in `b12974`: è contesto sull’ambiguità del formato XML Qwen, non la prova della causa del nostro caso. La scelta del trasporto JSON deve essere qualificata sulla catena reale, conservando gli esiti negativi precedenti.

Sul runtime `e29015cb7498709c8248f2b4f17cf7acc5004e4ef9e882e7418c5e64173b87ad` le letture Qwen e Antigravity e la creazione manuale Qwen sono riuscite: la proposta JSON, l’approvazione e il file finale hanno conservato esattamente i 24 byte richiesti, incluso LF. Il successivo cambio a Claude per leggere e modificare quel file ha prodotto due completion senza azioni eseguibili. Il coordinator ha chiuso il turno con `WORKSPACE_NOT_INSPECTED`, senza approvazioni o effetti; il file precedente è rimasto invariato. La catena è stata fermata. Le due risposte provider scartate non erano conservate: dai soli eventi e dall’errore finale non si può attribuire con certezza la causa al testo del modello.

La verifica separata dell’adattatore Claude ha reso osservabile un altro confine concreto: la CLI ufficiale `2.1.332` rifiuta con HTTP 400 uno schema con `anyOf` alla radice, prima dell’inferenza e con zero token. Uno schema oggetto con la risposta annidata è stato poi accettato dalla stessa CLI e dallo stesso account Haiku: una sola generazione ha restituito la proposta sintetica `read_file`, validata contro lo schema originale, con `--max-turns 1` e nessun tool eseguito. Il primo confronto QA trattava gli argomenti JSON serializzati come un oggetto; è stato corretto decodificando la risposta grezza già registrata, senza nuova generazione. Questa diagnostica dimostra il protocollo di output, non sostituisce la catena operativa read/patch/approval sul prossimo candidato.

Sul runtime `9eddd33d8a89b8f2ebd338f506666fc4c4a2a06ae16546e68807fb4290a89fcd` le prime sette fasi sono riuscite: lettura Qwen, lettura Antigravity, creazione Qwen, lettura e patch Claude con hash e approvazione, comando eseguito una sola volta, proposta rifiutata senza scrittura e nuova lettura Claude dopo il diniego. Il file e i diff corrispondevano ai byte approvati. La successiva lettura con Codex condiviso, inviata da Math, ha ricevuto due completion senza azioni e si è chiusa con `WORKSPACE_NOT_INSPECTED`. Il turno non ha prodotto effetti; la ricerca web e la lettura SSH supplementare non sono state eseguite. Le sette prove positive restano attribuite a questo digest, mentre la catena complessiva resta fallita. Il trasporto Codex di quel candidato chiedeva ancora proposte JSON tramite istruzioni; senza le risposte grezze scartate, questo limite strutturale non dimostra da solo la causa del comportamento osservato.

## Gate di consegna

La release richiede suite pertinenti e `npm run check` verdi, smoke reale sul candidato, verifica delle superfici Web/VS Code, identità dell’artefatto distribuito e percorso di rollback pronto. Il verbale distingue esiti positivi, negativi, prove non eseguite e capacità non disponibili. Non promette disponibilità illimitata dei provider: a quota esaurita o servizio indisponibile conserva contesto e controllo dell’utente, applicando le alternative autorizzate o un’attesa esplicita.

[Registro delle consegne](../../release/README.md) · [Architettura](../ARCHITETTURA.md) · [Piano di produzione](../PIANO-PRODOTTO-1.0.md)
