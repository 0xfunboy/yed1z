# Game Studio nella chat di YED1Z

Digita `/studio` nella webapp o nel pannello VS Code. Puoi scaricare i sorgenti senza consumare una chiamata al modello. Estrai lo ZIP in una cartella nuova. Se preferisci lavorare in chat, scegli una cartella scrivibile e chiedi per esempio «Crea il puzzle Atlante di luce in una cartella nuova con tutti i file del manifesto. Verifica cosa hai scritto». La creazione richiede un modello con strumenti. Mantieni le modifiche in un ramo dedicato.

| Progetto | Apri | Obiettivo |
| --- | --- | --- |
| Lume di Marea | project.godot con Godot 4 | Esplora il borgo, segui la missione e affronta il combattimento |
| La baia dei venti | index.html | RPG isometrico con dialoghi e combattimento |
| Corriere lunare | index.html | Salta tra le piattaforme e recupera le stelle |
| Atlante di luce | index.html | Accendi la griglia, con indizi facoltativi |

Le guide sono incluse. I prototipi sono in italiano. Verifica il salvataggio prima di spostare i file o di cambiare browser. Lo ZIP contiene il progetto iniziale, senza eseguibili né salvataggi personali.

## Da Windows ai modelli su Linux

1. Apri una finestra locale di VS Code. Se devi collegarti per la prima volta, esegui **YED1Z: Collega il gateway** dalla tavolozza e indica `https://yed1z.ai` per l'installazione di questo team. Usa il tuo accesso personale. In una finestra Remote SSH l'estensione opera sull'host remoto.
2. Scegli **Questo PC** e la cartella di lavoro. Nel sito scegli invece un server autorizzato. Il browser da solo non dà accesso al disco del PC.
3. Digita `/model` e scegli **Locale**. Sul PC non occorre installare i pesi né avviare un motore. I nodi Linux eseguono l'inferenza. I permessi della chat regolano file e comandi sulla macchina selezionata. Installa Godot sulla macchina dove aprirai il progetto se devi eseguirlo.
4. In `/studio` controlla **File e comandi**. Cerca un modello per nome, nodo, CPU, GPU o capacità. Per esempio, cerca `RTX 3090` per trovare le installazioni associate alla scheda. **Aggiorna** rilegge il catalogo autorizzato. Per la coda usa `/status`. La presenza di un modello indica che è configurato. La disponibilità dipende dal carico e dalle autorizzazioni al momento della richiesta.
5. Con la cartella `C:\Progetti` selezionata puoi chiedere «Crea Lume di Marea nella sottocartella Giochi/Marea». L'harness traduce i separatori dei percorsi strutturati per l'editor Windows. Conserva invariati script, argomenti e contenuto dei file. Un percorso assoluto deve iniziare con la cartella esatta della chat. Usa percorsi relativi per evitare ambiguità.

### Ripresa dei progetti lunghi

Se una proposta supera il limite di generazione, il coordinatore la scarta interamente. Può chiedere al modello di dividerla in passi più piccoli, entro i limiti del turno. Un’operazione distinta e riuscita rinnova i tentativi di recupero. Ripetere la stessa consultazione non li rinnova. Restano valide le ricevute delle operazioni precedenti e le verifiche di autorizzazione.

Quando il modello chiede un file del progetto iniziale, la chat conserva il riferimento al modello di partenza e al file. Il coordinatore espande la richiesta per la scrittura e registra la ricevuta. Per esaminare il contenuto corrente il modello può leggere il file nella cartella autorizzata.

## Decisioni tecniche

- ADR-001. La chat mantiene identità, quote, coda e approvazioni del coordinatore. Il catalogo deriva dalle rotte visibili e dal registro multimediale verificato. L'elenco degli strumenti nasce dalle definizioni offerte nel turno. `list_models` permette di sfogliare i risultati e chiedere lo schema di uno strumento offerto. Un nodo configurato con lettura del carico scaduta può restare visibile anche se l'ammissione è bloccata. `/status` mostra le quote comunicate dai provider.
- ADR-002. Godot 4 è il primo motore per RPG. Per una consegna offline nel browser sono disponibili tre progetti HTML. Il trasporto MCP locale espone solo `studio_manifest` per esaminare i progetti. Avvialo da una copia dei sorgenti con Node 24 e dipendenze installate tramite `node scripts/studio-mcp.ts`. Nessuna scoperta di server privati di terzi. `studio_file` è uno strumento del coordinatore. Traduce una voce del manifesto in una normale scrittura controllata. Per i progetti esistenti usare lettura, patch e verifica.
- ADR-003. `studio.json` contiene provenienza, impronte, revisione, dipendenze tra fasi e controlli richiesti. `studio_assets` indicizza gli esiti positivi tra gli ultimi 200 lavori della conversazione, con pagine di tre voci. Usa i record privati esistenti con versione del modello, seed, impronte degli ingressi, degli output e del prompt. Le licenze dichiarate sono da verificare. Ogni progetto parte senza approvazione alla distribuzione. Il manifesto descrive i controlli previsti, non certifica un playtest.

## Nodi e carichi

Rilievo del 17 dicembre 2026. Due EVO-X3 con Ryzen AI MAX+ 395 e Radeon 8060S, 128 GB nominali per macchina, circa 122 GiB per sistema operativo. Il coordinatore riserva i gruppi Dual Strix insieme. La memoria unificata è per macchina. Il nodo CUDA è un host separato con Core i9-14900KF e RTX 3090 da 24 GiB. Nel campione risultavano occupati 22.034 MiB. Le identità dei modelli si aggiornano dal catalogo. I profili CPU e GPU sono quelli dei tre identificatori installati e vanno rivisti se si sostituiscono le macchine.

Il worker multimediale resta su EVO02. I generatori verificati includono FLUX, Qwen Image Edit, Wan, TripoSR e le trasformazioni procedurali di sprite. Rimangono attivi i [vincoli di ammissione](MEDIA-LOCALE.md). Un campione recente può bloccare un lavoro con meno di 1 GiB di spazio o meno di 2 GiB di margine sulla RAM dopo il budget del generatore. Dati mancanti non autorizzano cambi di motore. Nessuno spostamento automatico sul nodo CUDA. Ripetere il rilievo su ogni nodo con lscpu, free, df, inventario del driver e osservazioni del motore. Confrontare coda, utilizzo e impronte prima e dopo ogni prova. A carico incerto sospendere nuovi esperimenti.

## Laboratorio ripetibile

Esegui i comandi da una copia del repository su Linux. Usa directory private, senza collegamenti simbolici. Il kit richiesto e le versioni sono documentati in [studio-marea.ts](../scripts/studio-marea.ts). Il kit e gli strumenti di laboratorio restano separati dal gioco.

```sh
node --test tests/studio-*.test.ts tests/chat-media.test.ts
node scripts/studio-marea.ts "$KIT" "$LAB/Lume"
rev=$(node scripts/studio-archive.ts save "$LAB/Lume" "$LAB/objects" receipt.json)
node scripts/studio-archive.ts restore "$LAB/objects" "$rev" "$LAB/restored"
diff -qr "$LAB/Lume" "$LAB/restored"
```

Per uno ZIP estratto usa `studio.json` al posto di `receipt.json`. L'archivio memorizza i soli file elencati e il manifesto. Conserva la revisione separatamente e copia gli oggetti su un secondo supporto. Il ripristino crea una directory nuova, con bit di esecuzione disattivati. Non ripristina il database del servizio. Una modifica alla sorgente richiede una nuova ricevuta.

La prova nativa esporta una lanterna in Blender, importa il GLB, esegue il test della missione, esporta Linux e acquisisce tre schermate. Il progetto scaricabile usa anche geometrie incorporate e si apre senza Blender. L'adattatore Comfy usa il servizio multimediale esistente e convalida i PNG. Il test copre una coda reale e un worker simulato. La CLI di laboratorio è riservata all'operatore. La chat non riceve accesso remoto generico ai processi Blender o Godot.

## Piano di verifica e limiti

| Fasi | Base verificabile | Condizione per avanzare |
| --- | --- | --- |
| 0–2 | Inventario, registro, coda esistente, MCP di lettura, CLI isolate e archivio | Eseguire anche il nuovo flusso Comfy su hardware libero, provare l'arresto e il ripristino con carico sintetico, misurare la coda e validare la copia indipendente |
| 3 | Sprite e mesh esistenti, esempio GLB importato | Confrontare TRELLIS.2 e TripoSR solo dopo verifica di licenze e lease GPU. Verificare UV, collisioni, materiali, atlas e LOD |
| 4 | Rig procedurale di sprite | Verificare UniRig, Kimodo e audio su hardware compatibile, con diritti, retarget, loop, sincronizzazione e sottotitoli documentati |
| 5–7 | Prove di input, missione, salvataggio e ripresa, tre generi | Sessioni umane di 5–15 minuti, controller fisico, accessibilità, tempi dei frame prolungati e regressioni visive sui sistemi di destinazione |
| 8–10 | Proposte successive | Multiplayer isolato, motori aggiuntivi, console e VR richiedono un progetto, licenze e collaudi specifici |

Prima di pubblicare un gioco occorrono revisione umana di diritti, dipendenze, build, dati e prove sul target. Il coordinatore non distribuisce giochi automaticamente. Nessun acquisto, nuovo profilo cloud o caricamento forzato sulla RTX fa parte del flusso.

## Schermate e prove del 17 dicembre

### Lume di Marea

![Il personaggio davanti a Nami nel borgo costiero. Il sentiero è illuminato dalle lanterne importate da Blender.](media/studio/porto.png)

L'eseguibile Linux ha prodotto questa schermata a 1280 × 800. I sette sorgenti del progetto scaricato da Game Studio coincidono con quelli collaudati. Per la prova con Blender abbiamo aggiunto la lanterna GLB. Il gioco usa le geometrie incorporate quando il modello è assente. Le cinque fasi automatizzate hanno impiegato in totale 11,073 secondi. Il [rapporto dell'esportazione](media/studio/godot.json) riporta tempi, versioni identificate dalle impronte e risultati.

### Progetti web

| La baia dei venti | Corriere lunare | Atlante di luce |
| --- | --- | --- |
| ![Villaggio e comandi di movimento diagonale](media/studio/rpg-mobile.png) | ![Percorso sui tetti, stelle e bandiere](media/studio/platformer-mobile.png) | ![Prima griglia del puzzle e pulsante per gli indizi](media/studio/puzzle-mobile.png) |
| 37 comandi, campana riattivata | 1.001 fotogrammi simulati, tre stelle e zero cadute | 10 griglie in 55 mosse con indizi |

Per ogni progetto il test ha aperto il file HTML dello ZIP in Chromium, salvato a metà partita, ricaricato la pagina e confrontato lo stato ripristinato. La sequenza di input è poi arrivata alla scena finale. Le tre schermate mostrano il layout da 375 pixel. Il [rapporto dei replay](media/studio/replay.json) distingue il campionamento iniziale di 60 intervalli reali dalla riproduzione a tempo simulato. Il campione iniziale non misura le prestazioni durante una partita prolungata.
