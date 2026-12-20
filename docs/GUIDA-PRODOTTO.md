# Lavorare con YED1Z

YED1Z è l’ambiente in cui una persona o una squadra conversa, legge file e consegna modifiche sulla macchina scelta. Si entra da un **server**, si apre una **conversazione** e si lavora nella **cartella della chat**. Il modello si sceglie dentro la conversazione. Questo vale sia nel browser sia nel pannello YED1Z di VS Code.

## Mappa del prodotto

```mermaid
flowchart TD
    U["Persona · identità e ruolo YED1Z"] --> S["Server registrato accessibile al team"]
    S --> C["Conversazione · autore, visibilità, cronologia"]
    C --> W["Workspace · macchina e cartella autorizzata"]
    C --> H["Coordinatore · prepara e registra ogni turno"]
    W --> H
    H --> I["Inferenza · modello locale o profilo cloud ammesso"]
    I -->|"propone uno strumento"| H
    H -->|"verifica permessi e destinazione"| E["Esecutore del workspace"]
    E -->|"esito e percorso osservati"| H
    H --> P["Attività, file, diff e verifiche nella conversazione"]
    P --> C
```

Per esempio, **Qwen4 35B A3B · RTX 3090** genera la risposta su **Server-Prod-GPU**. Se nella testata leggi **Server-Dev-RPC · /home/funboy**, la lettura dei file avviene in quella cartella su Server-Dev-RPC. Se al turno successivo scegli Codex per analizzare un file trovato da Qwen4, restano la stessa conversazione, lo stesso server e la stessa cartella. Per sapere dove si trova un file conta il percorso restituito dal server in quel turno. Il modello può riprendere una lettura precedente identificandola come tale.

**Come riconoscere la destinazione.** Prima del titolo trovi il nome della macchina e la cartella della conversazione. Su schermi stretti va a capo e il percorso resta leggibile. Se il collegamento è riservato o non verificabile, leggi lo stato prima di agire. Se qualcuno cambia la cartella mentre scrivi, la bozza resta disponibile e richiede una scelta esplicita sul nuovo workspace. Le versioni distribuite e i risultati del collaudo sono nel registro delle consegne. [Handoff](../HANDOFF.md)

<a id="ingressi"></a>
<a id="progetto"></a>
## Aprire una conversazione e scegliere dove lavora

1. Accedi alla Control Room con la tua identità. Dalla Home scegli il server per nome. Il registro del team comprende **01-EVO-X3**, **02-EVO-X3**, **Server-Dev-RPC**, **Server-Prod-GPU** e **Server-VPS**. In **Gestisci server** puoi verificare il collegamento.
2. In VS Code puoi anche aprire **Questo PC** e scegliere la cartella locale. La selezione resta disponibile per le nuove chat. Apri una conversazione o creane una. Le nuove chat partono private. Le conversazioni archiviate si consultano dalla macchina di origine.
3. Controlla macchina e percorso nella testata. In **Esplora file** puoi vedere e cercare anche i nomi di percorsi protetti, collegamenti simbolici e file speciali. Passa sull’icona per identificarli. Il tasto destro o **Maiusc+F10** permette di copiarne il percorso assoluto o relativo. Le cartelle private di altri utenti restano visibili solo a chi ha accesso.
4. Scrivi la richiesta e, per un’operazione sui file, apri l’attività associata alla risposta. Cerca percorso, esito ed eventuali limiti di lettura. Per una modifica guarda anche il diff e la verifica eseguita.

Quando scegli un server, YED1Z prepara in parallelo lo storico personale e condiviso, la cartella iniziale e i repository Git. Sul Web e per le altre macchine, YED1Z prepara il terminale integrato se autorizzato. Su Questo PC e sullo stesso host verificato di VS Code, scegli **Terminale** per aprire o richiamare la sessione nativa nella cartella di avvio. Puoi cominciare a lavorare mentre termina la scansione dei server più grandi.

Quando premi **Invia**, la richiesta e gli allegati appaiono subito in chat. Puoi già scrivere il messaggio successivo. Se manca la conferma di consegna, ritrovi la bozza nel campo di testo. Se stai già scrivendo, usa **Recupera bozza** dopo aver conservato il nuovo testo. La risposta compare appena arrivano i primi frammenti del turno confermato.

**Approvazioni** offre tre livelli, uguali sul Web e nell’estensione.

| Modalità | Quando intervieni |
| --- | --- |
| Manuale | Confermi le modifiche e i comandi proposti. È la scelta iniziale. |
| Automatica | YED1Z esegue le modifiche, le ricette e i comandi ordinari autorizzati nel turno. Su Questo PC verifica la sessione e la cartella di VS Code. |
| Full Access | Include i permessi di Automatica e consente anche comandi diretti e script del progetto sui server con isolamento verificato. Un amministratore lo attiva per una propria chat e per la cartella confermata. |

Il selettore arancione indica che **Full Access** è attivo. Passa il puntatore sul selettore per vedere la durata. Per revocarlo scegli **Manuale** oppure conferma il passaggio ad **Automatica**. Se il consenso scade, le azioni successive tornano in Manuale. Riprendere un turno può solo conservare o ridurre i permessi originali.

I processi locali, incluso PowerShell, hanno i permessi del tuo utente, anche fuori dalla cartella. I riavvii automatici sono limitati ai servizi già autorizzati. Installazioni di sistema, privilegi aggiuntivi e rilasci richiedono una decisione separata.

**Quale Explorer si apre?** Sul sito usi sempre l’albero di YED1Z. Nell’estensione usi Explorer di VS Code quando scegli **Questo PC** o il server verificato su cui è aperta la finestra. Per esempio, da una finestra Remote SSH sul server A, scegliendo il server B vedrai i file di B in YED1Z. Se manca la conferma della macchina, YED1Z mantiene la navigazione interna. Anche i link in chat seguono questa scelta.

In **Esplora file** apri una cartella dalla griglia centrale o dall’albero laterale. Usa il percorso in alto per risalire di più livelli. Seleziona un file per aprirlo e chiudi la scheda per ritrovare la cartella. Per PNG, APNG, JPEG, GIF, WebP, BMP, ICO e AVIF fino a 8 MiB puoi scegliere **Adatta** o **100%**. La compatibilità dipende dal formato supportato dal browser. I file SVG si aprono come testo.

Apri **Git** appena hai scelto un server o **Questo PC**. La vista mostra la cartella iniziale e i repository disponibili anche senza una conversazione. Scegli un repository dalla barra laterale per vedere i dettagli. Le operazioni disponibili dipendono dai permessi sulla cartella e dal collegamento a VS Code.

Sul server parti dalla radice autorizzata. Apri **Cartella della chat → Cambia cartella**, entra nella sottocartella e premi **Seleziona cartella**. Per tornare alla directory iniziale scegli **Usa la radice del server**. La scelta vale solo per questa conversazione. Se nel frattempo la destinazione è cambiata, ricarica la chat e verifica il percorso prima di ripetere la scelta.

Lo storico conserva anche le conversazioni avviate prima della navigazione per server. Quelle senza una macchina associabile si ritrovano nell’archivio. Nelle API e negli strumenti di amministrazione si incontra ancora `projectId` come riferimento per dati e permessi storici. [Server e cartelle](https://yed1z.ai/control#view=manual&topic=server-folders)

### Consultare Git e collegare il profilo GitHub

In una finestra attendibile di VS Code, apri la tua chat su **Questo PC** e scegli **Git**. Se lavori in una cartella come `Repos`, seleziona un repository nell’elenco o in **Cartella e Git**. La cartella della chat resta invariata. Per i repository aperti in VS Code puoi controllare ramo, commit, file modificati e scostamento dall’ultimo fetch, quando disponibili. Per gli altri puoi già vedere il ramo se leggibile. Apri **Controllo codice sorgente** o la cartella in una nuova finestra per lavorarci. Su PC e server la ricerca parte dalla cartella selezionata e continua automaticamente nelle sottocartelle, anche dentro altri repository. Puoi consultare i risultati mentre arrivano. I percorsi protetti e i collegamenti simbolici restano esclusi.

Come operatore o amministratore puoi scegliere **Collega GitHub** nella sezione Git. Il modello riceve il tuo nome GitHub nei turni delle tue chat private. Il collegamento lascia invariati autore dei commit e permessi di sincronizzazione.

- In VS Code, se hai un unico account GitHub e hai già concesso l’accesso a YED1Z, il collegamento può avvenire automaticamente. Altrimenti scegli **Continua con VS Code** e conferma l’account. Il token resta nell’editor.
- Nella webapp su HTTPS o localhost inserisci un token personale GitHub nel campo dedicato e scegli **Verifica e collega**. YED1Z lo usa una sola volta e lo scarta.
- Per disattivare anche il collegamento automatico apri il nome GitHub e scegli **Scollega profilo**. Per pull e push usa le credenziali di VS Code o un account di sincronizzazione del server.

<a id="accesso"></a>
## Lavorare con altri utenti

| Livello | Cosa decide |
|---|---|
| Identità e ruolo | La chiave personale identifica l’autore. Osservatore, membro, operatore e amministratore hanno facoltà diverse nel servizio. |
| Server e cartella | Le identità del team Funboy, Cooper e Math possono lavorare sui cinque server registrati. I permessi sulla singola radice e sulle cartelle private delimitano le operazioni. **Questo PC** appartiene all’utente e al dispositivo che lo collega. |
| Conversazione | L’autore sceglie la visibilità. Un collega autorizzato può leggere una conversazione condivisa in **Chat del team**. Bozze, allegati, prove e azioni conservano i propri controlli. |
| Missione e strumenti | Vedere un risultato, guidare un task, approvare una modifica e autorizzare il rilascio sono decisioni distinte. Ogni azione deve essere attribuibile alla persona che la compie. |
| Account del modello | Il titolare o la politica del team autorizza la rotta di inferenza. Il modello scelto opera entro i permessi del turno. |

Dal menu della chat apri **Condividi un passaggio** e controlla il testo prima di pubblicarlo. In **Percorso di lavoro** trovi il passaggio, le note e le attività. Scegli **Continua nella mia chat** per riprendere la discussione di un collega. L’icona delle persone nella barra della chat collegata riapre la discussione di origine.

In **Conoscenza** trovi **Aggiungi conoscenza** sopra **Metodi e decisioni** e **Carica file** sopra **Allegati e documenti**. Apri la finestra di caricamento per verificare formati e limiti. I tuoi file restano personali nelle chat della stessa area di lavoro. In **Cerca nel contesto** l’icona accanto a **Cerca** aggiorna l’indice vettoriale quando è configurato un encoder.

Per passare il lavoro a una collega, condividi la conversazione o pubblica il passaggio consentito nel percorso di squadra. Indica server, cartella, file osservato, verifica eseguita e questione ancora aperta. Prima di consentire un’azione controlla chi la eseguirà e su quale percorso. [Ruoli e deleghe](RC6-ORCHESTRATION.md) · [Regole di accesso del prodotto](PRODUCT-INVARIANTS.md)

<a id="connessioni"></a>
<a id="account"></a>
<a id="routing"></a>
## Scegliere modello e account

Operatori e amministratori trovano **Utenti della control room** in cima ad **Account e connessioni**. **Vedi utenti** mostra identità, ruolo e facoltà. Per un amministratore il comando è **Gestisci utenti** e comprende la data di ingresso e **Crea utente**. Verifica i permessi del ruolo scelto e consegna la chiave personale soltanto al destinatario.

In **Modelli** apri **Dettagli** per consultare le prove di accesso. In **Impostazioni e stime di routing** puoi configurare le capacità dichiarate se autorizzato. La conferma di accesso e le prove delle singole capacità sono distinte.

In **Account e connessioni** si collegano e si verificano le fonti. Ogni profilo conserva identità, disponibilità e regole di spesa. Per i motori locali conta anche quale nodo ha capacità libera. Il coordinatore aggiorna il catalogo. [Collegamento delle CLI](https://yed1z.ai/control#view=manual&topic=cli-account) · [Aggiornamento delle CLI](AGGIORNAMENTO-CLI.md)

| Fonte | Come riconoscere il profilo utilizzabile |
|---|---|
| <a id="login-codex"></a>Codex | Collega il profilo previsto tramite il login ufficiale. Controlla identità, modello e regola sulla quota inclusa o sui crediti extra prima di inviare. |
| <a id="login-antigravity"></a>Antigravity | Completa il consenso Google per il profilo scelto. Se la connessione chiede la verifica dell’account, completa la verifica collegata e ricontrolla lo stato dello stesso profilo. |
| <a id="login-claude"></a>Claude Code | Il profilo della CLI deve essere associato all’identità autorizzata. Sul relativo host, `claude auth status` permette di controllare l’accesso. L’installazione del team richiede Utilizzo extra disattivato. |
| Motore locale | Controlla macchina di inferenza, modello esposto e capacità disponibile. Il server dei file è quello indicato nella testata della chat. |

Nel composer scegli un modello o lascia **Modello automatico**. In **Se il modello è occupato** la scelta iniziale per un modello specifico è **Attendi il modello** sullo stesso account entro il tempo previsto. **Account diverso** consente un altro account dello stesso provider. **Alternativa autorizzata** permette di scegliere altri modelli. Se hai già configurato una preferenza, viene mantenuta. Il cambio vale per i turni successivi. La risposta indica il modello che ha effettivamente lavorato. Se la quota è esaurita o la risorsa locale è occupata, valgono le regole della conversazione, dell’account e del team. Quando manca una rotta idonea il lavoro può restare in attesa. La cronologia resta sul coordinatore. [Routing nel manuale](https://yed1z.ai/control#view=manual&topic=routing)

Per scegliere **Qwen4 35B A3B · RTX 3090**, cerca **Server-Prod-GPU** tra i modelli locali. Con **Modello automatico**, il team usa Qwen4 come base per la chat e lo preferisce per pianificare le missioni. Una scelta esplicita ha la precedenza. Se un altro modello sta usando la RTX 3090, la richiesta a Qwen4 può restare in coda. [Configurazione e coda di Qwen4](PROFILI-TEAM.md#predefinito-delle-conversazioni)

Per regolare il ragionamento in Web e VS Code, scegli un modello locale specifico. Apri **Ragionamento** sotto il messaggio e seleziona il livello. Qwen4 35B parte da **Basso** e offre anche **Nessuno**, **Alto** ed **Extra alto**. [Livelli e finestre di contesto dei modelli locali](PROFILI-TEAM.md#ragionamento-e-strumenti-dei-modelli-locali)

<a id="cercare-sul-web-dalla-chat"></a>
<a id="chat"></a>
<a id="rami"></a>
### Consultare quote e code

Digita `/status` nella chat e premi Invio. In **Cloud** trovi il residuo per account nelle finestre che il provider comunica, per esempio cinque ore o una settimana. Controlla l’orario della misura e il prossimo rinnovo. Un saldo assente o una finestra scaduta non equivalgono a zero.

Per **Claude Code** il coordinatore consulta i limiti dell’abbonamento tramite [`/usage`](https://code.claude.com/docs/en/commands). Se Claude comunica un limite settimanale specifico per un modello, lo trovi in una riga dedicata. Per **Antigravity** usa [`agy usage`](https://antigravity.google/docs/cli/commands/usage/) e distingue le finestre condivise da Gemini da quelle di Claude e GPT. L’orario indica quando il coordinatore ha consultato la CLI. Il rinnovo compare solo se il provider ne indica la data.

Il coordinatore controlla i profili attivi in background, normalmente ogni quattro minuti. Dopo un riavvio può servire qualche istante per il primo controllo. Se un aggiornamento fallisce, il pannello segnala il problema e distingue gli ultimi dati disponibili da quelli nuovi.

In **Locali** trovi le chat in corso, la coda e l’eventuale contesa con altri modelli sulla stessa risorsa. La posizione appare quando è nota. I nomi riguardano solo le tue chat leggibili. Per gli altri utenti vedi i totali. Le chiamate completate nell’ultima ora su YED1Z includono anche le API. I contatori del motore possono comprendere le stesse richieste, quindi evita di sommarli.

Il pannello rilegge lo stato del coordinatore ogni cinque secondi mentre è visibile. Aprirlo non genera inferenze né forza l’accesso agli account.

## Chiedere, ispezionare e proseguire

- **Controllare gli allegati.** Fai clic sul nome di un allegato nella bozza, nella richiesta inviata o durante la modifica. Nella libreria della graffetta usa l’occhio per aprirlo senza aggiungerlo. Puoi controllare immagini, testo, Markdown e il testo estratto da PDF e DOCX. **Scarica** conserva l’originale, anche quando il documento è una scansione senza testo. Se un file della bozza diventa indisponibile, premi **Riprova** o rimuovilo con la croce prima di inviare.

- **Correggere gli allegati.** Premi la matita su una tua richiesta. Usa la croce per rimuovere un file dal messaggio o **Allega file** per aggiungerne altri. Puoi usare **Salva e reinvia** anche senza cambiare il testo. La conversazione riparte da quel messaggio. Le modifiche ai file già effettuate restano in vigore. Con **Annulla** conservi il messaggio iniziale e la bozza nel campo principale.

- **File del server.** Chiedi l’elenco, la lettura o la ricerca nella conversazione. Chiedi «quali strumenti hai qui?» per vedere l’inventario effettivo. «Dove si trova rpc_clients.py?» cerca per nome. Per distinguere due file omonimi usa il percorso relativo restituito dal runner. Se ci sono altre voci chiedi la pagina successiva. Un comando mostrato in un blocco di codice è testo. L’attività collegata al turno documenta la sua eventuale esecuzione.
- **Documentazione web.** Chiedi di cercare o aprire la documentazione pubblica. Apri **Risultati della ricerca web** per verificare chi ha eseguito la ricerca e leggere la sintesi, se disponibile. Le tabelle, gli elenchi e il codice sono formattati come nella risposta. In **Fonti web** il dominio e l’estratto aiutano a riconoscere ciascun risultato. La dicitura **Pagina consultata** compare solo per le pagine effettivamente aperte. Se il modello invia due volte parametri non validi allo stesso strumento web, YED1Z lo disattiva per il resto del turno. Una diagnosi locale può proseguire con i dati verificati del server. Se hai richiesto la lettura di una pagina, serve una ricevuta di lettura riuscita. [Ricerca nella chat](AUDIT-CHAT-HARNESS-2026-12-10.md)
- **Contesto.** Allega i documenti pertinenti, seleziona un estratto autorizzato o richiama una verifica precedente. Il turno usa una porzione della storia compatibile con la finestra del modello. Per un dato che può essere cambiato, chiedi una nuova osservazione. Il menu della conversazione permette di creare un ramo da un messaggio preciso. [Contesto](https://yed1z.ai/control#view=manual&topic=context)
- **Seguire il ragionamento.** In **Passaggi**, la frase sopra **Scelta del modello** spiega la selezione iniziale. Apri **Ragionamento** per leggere la sintesi pubblica. Se il modello segnala soltanto attività, vedrai questo dato e il tempo misurato quando disponibile. Le sole note operative compaiono in **Note del modello**. Seleziona una delle ultime tre note per raggiungere il passaggio completo oppure scegli **Mostra tutti gli aggiornamenti**.
- **Rendere visibile il lavoro.** Per approfondire una risposta cerca fonti web, strumenti invocati, esito, file creati o modificati e diff disponibili. In **Passaggi** ogni azione ha un numero. Sotto lo stesso numero trovi la spiegazione, la chiamata e lo stato. Quando il modello non invia un aggiornamento pubblico, YED1Z descrive l’operazione dai dati disponibili. Passa sul testo per controllarne l’origine. Apri la riga per vedere il riquadro con le righe lette, il numero di voci o il codice di uscita del comando. Se il modello propone più azioni insieme, puoi leggere la spiegazione pubblica associata a ciascuna. Se la ricevuta contiene altro testo, scegli **Mostra output completo** per leggerlo e **Nascondi output completo** per tornare all’estratto. **Copia output** copia la versione che stai leggendo. Se vedi già tutto il testo registrato, il pulsante di espansione resta nascosto. Nello storico i dati assenti restano omessi. Il ragionamento interno privato resta escluso.
- **Recuperare una risposta.** Dopo ogni nuova lettura riuscita, YED1Z può chiedere al modello di correggere una risposta malformata entro il budget del turno. Se l’errore si ripete durante una consultazione, può chiedere una risposta conclusiva basata sui risultati verificati, con gli strumenti disattivati. Se il formato rimane errato, scegli **Recupera domanda** per riportare il testo nella bozza. Controlla i passaggi prima di inviarla.

### Proseguire un lavoro lungo

Ogni turno di chat, con modelli locali o cloud, ha tre limiti predefiniti. Può durare fino a **7 giorni**, usare **32.768 chiamate** e generare **67.108.864 token in uscita** in totale. Scrivi `/status` per vedere i limiti del progetto. Un profilo personalizzato può abbassarli. La finestra di contesto resta quella del modello. Controlla costi e quote del provider prima di avviare attività lunghe.

Le chat esistenti adottano i nuovi valori al prossimo invio o quando scegli **Riprendi turno**. La ripresa conserva i consumi e le ricevute. Il conteggio della durata riparte da zero. Per lavorare su una cartella locale lascia aperto e connesso VS Code. Le singole operazioni conservano le proprie scadenze e un modello inattivo può fermarsi prima.

Dopo otto cicli consecutivi senza nuovi risultati, o all’ultima chiamata disponibile, YED1Z chiede al modello una sintesi del lavoro verificato e delle parti ancora aperte. Le missioni conservano i limiti dei singoli ruoli.

Se l’ultimo turno si interrompe, controlla i passaggi e i file interessati. **Riprendi turno** continua nello stesso messaggio a partire dall’ultimo passaggio salvato. Puoi riaprire le risposte parziali e consultare i risultati precedenti. Il modello riceve un riepilogo e può recuperare le ricevute. Se propone un’azione con un formato errato durante la ripresa, YED1Z gli concede fino a due correzioni consecutive. Una nuova azione riuscita rinnova i tentativi disponibili. La bozza resta separata. Se la chat è ancora bloccata, **Chiudi turno** la libera e conserva lo storico.

La ripresa usa prima il budget residuo. Se è esaurito, il pulsante autorizza una nuova disponibilità entro i limiti della chat. Le chiamate già effettuate restano conteggiate. Se vedi **Verifica esito**, controlla prima sulla macchina cosa è successo. Per una cartella locale di VS Code, riprendi dalla stessa macchina e cartella. Per un turno meno recente, quando disponibile, **Prepara continuazione** crea una bozza da controllare e inviare separatamente.

### Controllare lo stato del server

Dalla Home apri una conversazione privata sul server e scegli **Chat diretta**. Chiedi «Quali strumenti hai qui?» oppure «L’RPC è sincronizzato? Quanto spazio libero c’è sul disco?». In **Attività → Passaggi** apri ciascuna verifica e controlla la macchina, il disco o il servizio interessato. Se manca una misura, lo stato resta da verificare.

Sui server configurati, gli amministratori possono consultare le informazioni disponibili su sistema, dischi, processi, rete e container. Gli operatori possono eseguire solo le letture concesse esplicitamente al loro account. Per lo stato e i log dei servizi, gli endpoint RPC e i documenti di infrastruttura usa gli alias registrati da chi gestisce il server.

Solo un amministratore può chiedere il riavvio di un servizio abilitato su un server SSH, in una chat che consente azioni. Se l’alias è `gateway`, invia **riavvia servizio gateway** come messaggio a sé. In **Manuale** controlla server e servizio prima di approvare. In **Automatica** il riavvio può partire senza conferma solo se quel servizio lo consente e il turno autorizza i comandi. Se l’esito è incerto, verifica lo stato del servizio prima di riprovare. [Guida alla diagnostica](https://yed1z.ai/control#view=manual&topic=server-diagnostics)

<a id="controllare-squadra-task-e-approvazioni"></a>
<a id="autonomia"></a>
<a id="squadra"></a>
<a id="percorso"></a>
<a id="consegne"></a>
<a id="ripresa"></a>
## Dal messaggio alla consegna

Per una modifica circoscritta esplicita nella domanda file, risultato desiderato e verifica. Per lavoro in squadra specifica anche le dipendenze e il criterio di consegna. L’operatore può seguire i task, concedere le approvazioni previste e aprire i risultati. La scheda dell’operazione deve permettere di distinguere una proposta, un’esecuzione, un test riuscito e un rilascio verificato.

Ogni nuova chat parte in **Manuale**. Se sei un operatore, scegli **Approvazioni → Automatica**, controlla macchina e cartella e premi **Attiva**. Se chiudi la finestra o premi **Annulla**, la modalità resta invariata.

La scelta vale solo per te, per questa chat e per la destinazione confermata. La ritrovi alla riapertura nello stesso browser o in VS Code sullo stesso dispositivo. Se passi dal browser a VS Code o viceversa, attivala anche lì. Se YED1Z segnala che il salvataggio non è disponibile, la modifica vale solo nella finestra aperta.

Per disattivare la modalità automatica scegli **Approvazioni → Manuale**. Il cambio vale per i prossimi invii. Se imposti autorizzazioni personalizzate in **Autonomia e limiti**, valgono per un solo invio, poi ritrovi la modalità della chat.

In **Automatica** YED1Z esegue le modifiche consentite e le ricette autorizzate. Sui server devi ancora approvare i singoli comandi fuori dalle ricette. I rilasci hanno un’autorizzazione separata. In **Attività** puoi verificare ricevute, rifiuti, errori ed esiti incerti. Se l’attività storica non è caricata, apri i dettagli prima di valutarla.

Due chat possono lavorare sulla stessa macchina. Se toccano gli stessi file occorre coordinare le scritture. Le missioni possono usare worktree isolati dove supportati e verificare il candidato integrato. In caso di connessione interrotta, riapri la stessa attività. Un effetto incerto va riconciliato con il runner prima di ripetere una modifica. [Squadra e approvazioni](https://yed1z.ai/control#view=manual&topic=permissions) · [Consegna](https://yed1z.ai/control#view=manual&topic=delivery) · [Ripresa](https://yed1z.ai/control#view=manual&topic=recovery)

<a id="vscode"></a>
<a id="api"></a>
<a id="conoscenza"></a>
<a id="hud"></a>
<a id="infrastruttura"></a>
<a id="consumi"></a>
## Comandi su Questo PC

1. Installa l’estensione aggiornata in VS Code desktop e apri una finestra attendibile. Scegli **Questo PC** e la cartella di lavoro. Puoi riaprire una chat che usa già quella cartella.
2. In **Manuale** controlla ogni comando nativo in chat e confermalo nella finestra di VS Code. Se scegli **Approvazioni → Automatica**, leggi l’avviso prima di confermare. In questa chat i comandi locali ordinari partono senza altre conferme e possono usare la rete e leggere o modificare file anche fuori dalla cartella con i tuoi permessi. I comandi riconosciuti come installazioni di sistema richiedono una conferma separata anche in Automatica. Il controllo si basa sul comando visibile e può non riconoscere installazioni nascoste in uno script.
3. Prova con «Esegui git --version qui e mostrami il risultato». Lascia il PC acceso, connesso e con VS Code aperto. In **Automatica** ogni invio riceve la propria autorizzazione, anche quando il messaggio va in coda. Se modifichi il testo in coda o disconnetti l’editor, l’autorizzazione di quella richiesta decade.
4. Apri **Attività → Passaggi** per controllare comando, output e codice di uscita. Il terminale interattivo ha una sessione separata. Il modello non legge le altre schede del terminale.

Su Windows, **Programma** può indicare PowerShell in `System32`. **Cartella di avvio** indica dove parte il comando. Un percorso assoluto può puntare altrove. In modalità manuale hai due minuti per rispondere alla finestra di VS Code. Una conferma tardiva non avvia il programma.

Durante un lavoro lungo, ogni nuovo contenuto del modello rinnova l’attesa. Dopo un’azione, YED1Z aspetta fino a dieci minuti senza nuovi contenuti. Restano validi i limiti del team. Se la risposta si interrompe, apri **Passaggi**, verifica cosa è stato eseguito e chiedi di proseguire dal primo punto rimasto in sospeso.

Se il modello si ferma durante una lettura o mentre prepara una proposta, la chat rimane disponibile per un nuovo messaggio quando non ci sono operazioni da verificare. **Recupera domanda** copia la richiesta nella bozza. Puoi controllarla e modificarla prima di inviarla. Se un comando o una scrittura sono già partiti, verifica prima le ricevute e lo stato dei file.

Se scade il tempo del comando e l’estensione conferma l’arresto, il modello riceve l’output parziale. Le modifiche già effettuate possono restare sul disco. Se la connessione si interrompe e l’esito resta incerto, apri **Verifica esito**. Controlla sulla macchina indicata che il processo sia terminato e verifica i file prima di registrare l’esito. Usa **Chiudi turno** per scrivere di nuovo. Riprendi la coda solo dopo aver controllato i messaggi in attesa.

YED1Z rileva PowerShell 7 o Windows PowerShell, zsh su macOS e Bash su Linux. Su Linux usa il runner isolato quando disponibile. Se manca lo strumento, ricarica la finestra, controlla il profilo e la cartella di **Questo PC**, poi chiedi «Quali strumenti hai?». La scelta del provider non sposta l’esecuzione. Il browser da solo non dà accesso alla shell del PC.

### Proteggere le cartelle su Questo PC

Il filtro aggiuntivo è disattivato per impostazione predefinita. Per attivarlo su questo computer cerca `@id:yed1z.enableFolderGuard` nelle impostazioni utente di VS Code. In **Manuale** e **Automatica** il filtro controlla le scritture, il cestino e i comandi della chat. Blocca le operazioni distruttive riconoscibili sulle aree di sistema, sulle radici dei dischi e del profilo e sulle cartelle protette. Può fermare anche script che calcolano il percorso di destinazione. Trovi il motivo in **Attività → Passaggi**.

Per proteggere una cartella personale e le sue sottocartelle cerca `@id:yed1z.protectedFolders`. Aggiungi un percorso per voce, ad esempio `D:\Archivio` oppure `~/Documenti/Contratti`. Se hai già aggiunto cartelle o richiesto l’isolamento dei comandi, il filtro resta attivo dopo l’aggiornamento. Per tornare alle impostazioni predefinite, ripristina le tre opzioni sulla macchina in cui gira l’estensione.

Un programma nativo può nascondere le proprie operazioni e accedere ai file con i tuoi permessi. Per escludere questi processi abilita `yed1z.requireIsolatedCommands`. Senza un esecutore isolato compatibile la chat potrà comunque usare i suoi strumenti sui file. Le regole riguardano il lavoro affidato alla chat locale. I comandi che digiti nel terminale interattivo e le operazioni sui server SSH sono separati.

## Altre superfici dello stesso servizio

| Superficie | Quando usarla |
|---|---|
| VS Code | Il pannello apre le stesse chat con la stessa identità. Su desktop locale attendibile offre anche **Questo PC**, con home Linux o `C:\Users` su Windows. Su Remote SSH, WSL, container e Web il punto di partenza è il registro server. Controlla il percorso della chat anche se hai un’altra cartella aperta nell’editor. [Guida VS Code](../vscode/README.md) |
| Conoscenza | Allegati, memorie approvate e decisioni hanno origine e visibilità proprie. La pubblicazione al team è esplicita. [Conoscenza](https://yed1z.ai/control#view=manual&topic=knowledge) |
| Engine Room e consumi | Alla radice del sito trovi l’hardware e la capacità di inferenza. In Control Room trovi il consumo osservato per il turno o l’account. Una misura assente rimane sconosciuta. [Engine Room](https://yed1z.ai/) · [Consumi](https://yed1z.ai/control#view=manual&topic=usage) |
| Gateway API | I client esterni, incluso Copilot configurato sul gateway, usano le proprie credenziali e il protocollo esposto. La conversazione persistente di YED1Z, le sue approvazioni e il suo Explorer sono funzioni della Control Room e del pannello YED1Z. [API](API.md) |

<a id="diagnosi"></a>
## Capire una risposta inattesa

| Cosa osservi | Come interpretarlo |
|---|---|
| L’Explorer elenca i file, la chat dice «non ho strumenti» | La navigazione ha raggiunto il server. Controlla se il turno ha ricevuto e invocato una lettura. Il difetto osservato nella release del registro server è documentato insieme alla relativa prova. |
| «Trovato» senza percorso restituito da uno strumento, oppure con una sola lettura fallita | Il percorso dichiarato manca di verifica. Un esito tecnico del turno `succeeded` da solo non attesta il contenuto della risposta. |
| Modello locale o cloud diverso da quello atteso | Controlla rotta effettiva, strategia e disponibilità del turno. Verifica separatamente server e cartella di destinazione. |
| File assente dall’elenco | Una pagina può essere troncata o filtrata. Per affermare che un file manca servono l’ambito corretto e una ricerca completa nella porzione autorizzata. |
| Operazione interrotta dopo l’invio | Cerca la ricevuta e lo stato sul runner. Una risposta interrotta può aver già prodotto un effetto sul server. |

Per chi sviluppa l’harness, l’architettura descrive il percorso della chiamata fino al runner. Il piano specifica gli esiti da osservare prima del rilascio. [Architettura](ARCHITETTURA.md) · [Piano e prove](PIANO-PRODOTTO-1.0.md)

Il manuale operativo precedente, incluse le procedure specifiche delle versioni RC e le misure datate della dashboard, è consultabile con `git show 7323c36:docs/GUIDA-PRODOTTO.md`.
