# Architettura di YED1Z

Una persona apre una conversazione su un server. Può cambiare modello o account nello stesso filo, chiedere una lettura, poi affidare una modifica a una squadra. Il lavoro conserva autore, destinazione, autorizzazioni e risultati. Il coordinator è responsabile di questi dati. Il modello interpreta la richiesta o propone un’azione. Il runner incaricato osserva i file ed esegue le operazioni ammesse. Quando il file si trova su `Server-Dev-RPC` e Qwen gira su un’altra macchina, l’elenco richiesto deve arrivare dal runner di `Server-Dev-RPC`.

Questo riferimento descrive il codice esaminato alla revisione `7323c36`. La sezione finale indica le condizioni ancora da soddisfare per il rilascio del nuovo contratto del turno. Nei cinque turni segnalati di Server-Dev-RPC i metadati mostrano chat ordinaria e zero ricevute tool. Il difetto di selezione si riproduce con le stesse domande sull’adapter HTTP di prova. [Esiti del caso](PIANO-PRODOTTO-1.0.md) · [Riproduzione](evidence/SERVER-CHAT-2026-12-11.md)

L’incremento successivo rende esplicita la destinazione al client e al coordinatore. Il client conserva il workspace osservato con la bozza e lo invia come precondizione. Il coordinatore confronta la registrazione e le identità della cartella prima dell’ammissione e quando preleva un messaggio dalla coda. Restano necessari i grant dell’utente e l’attestazione del runner. Nelle chat su server il coordinatore costruisce l’inventario delle letture ammesse, collega elenco e ricerca per nome a risultati strutturati e verifica la pertinenza delle ricevute per le ispezioni riconosciute. [Precondizione](../src/destination-precondition.ts) · [Letture del runner](../src/workbench-servers.ts) · [Flusso del turno](../src/orchestration/agent-execution.ts)

## Persone, server e conversazioni

| Oggetto | Identità e responsabilità |
| --- | --- |
| Persona | La sessione Web o VS Code identifica un utente YED1Z. Il ruolo globale è `admin`, `operator`, `member` o `viewer`. L’account del provider scelto per generare una risposta è un’identità separata. |
| Server e macchina | La registrazione identifica il server selezionabile. Il target identifica il canale di esecuzione e la sua root consentita. Il registro può raggruppare alias della stessa macchina nella lista per l’utente. Ogni azione deve ancora risolvere la registrazione e il target concessi. |
| Cartella di lavoro | La conversazione parte dalla home osservata quando è compresa nella radice autorizzata, altrimenti dalla radice ammessa. L’utente può restringerla a una sottocartella dello stesso server. L’attestazione conserva percorso, target e identità osservate di macchina e directory. Lo stesso percorso assoluto può esistere su più macchine. |
| Conversazione | Ha proprietario, server, eventuale sottocartella e storia. L’archivio è privato per impostazione iniziale. Il titolare può condividere la trascrizione con gli utenti ammessi. Il lettore condiviso riceve una proiezione dei messaggi. Ricevute dettagliate, interventi sulla missione e accesso ai file seguono i rispettivi permessi. |
| Workspace nel codice | Il tipo storico `Project` e `projectId` restano chiavi per autorizzazioni, impostazioni, memoria, allegati e compatibilità. `serverConversationHome` indica il contenitore delle chat del server. Nel percorso normale la persona sceglie **server → conversazione → eventuale sottocartella**. |
| Turno e azioni | Un messaggio avvia un `Run`, con modalità, obiettivo, destinazione, route, budget e permessi. Un task identifica l’incarico e i suoi tentativi. Un’operazione registra un possibile effetto. Una ricevuta descrive l’esito osservato e il suo ambito. |

I controlli sono indipendenti. Due utenti possono lavorare sulla stessa home e mantenere private le rispettive conversazioni. Per una missione condivisa il titolare può delegare capacità distinte, soggette anche al ruolo corrente. La concessione dei file radice riguarda gli utenti e l’identità attestata della directory. Cambiare permessi, revisione o destinazione può quindi invalidare un’operazione già proposta. [Contratti](../src/contracts.ts) · [Registro e ambiti delle chat](../src/workbench-servers.ts) · [Compatibilità delle radici](../src/project-workspaces.ts) · [Proiezione della trascrizione](../src/chat-archive.ts) · [Deleghe per run](../src/run-access.ts)

## Dove gira ciascuna cosa

Nell’installazione descritta il coordinator gira su `01-EVO-X3`. Il registro qualificato presenta, in ordine alfabetico, `01-EVO-X3`, `02-EVO-X3`, `Server-Dev-RPC`, `Server-Prod-GPU` e `Server-VPS`. I nomi sono dati di questa installazione. Il prodotto usa le identità del registro per scegliere la destinazione. L’evidenza di rilascio della pagina server documenta la lista e le prove eseguite su quella superficie. [Registro nel client](../web/server-groups.ts) · [Qualifica della pagina server](../release/evidence/yed1z-unified-server-page-2026-12-11/validation.json)

| Componente | Cosa gli compete |
| --- | --- |
| Web e VS Code | Mostrare server, percorso, chat, autore, modello, approvazioni e risultati nello stesso contesto di lavoro. La webview usa il client comune. In un desktop VS Code locale attendibile compare **Questo PC**, con home dell’utente su Linux e `C:\Users` su Windows. In Remote SSH, WSL, container e VS Code Web si usano i server registrati. Il bridge verifica dispositivo e sessione per le operazioni affidate all’editor. |
| Coordinator | Autenticare la persona, risolvere il server e il percorso, ammettere il run, assemblare il contesto, selezionare la route, verificare i permessi e registrare eventi, stato, ricevute e riferimenti agli artefatti. SQLite conserva lo stato operativo. La coda e le prenotazioni sono legate al processo attivo. |
| Provider e host di inferenza | Una route combina modello, provider e account autorizzato. Il provider può essere un servizio cloud, una CLI con profilo dedicato o un motore locale su CPU/GPU. Lo scheduler ammette l’uso in base a risorse, disponibilità e politica dell’account. La posizione fisica del modello non determina il filesystem di lavoro. |
| Runner | `execute` sceglie il trasporto configurato per il target. I percorsi supportati comprendono runner locale al coordinator, runner SSH sul server e sessione editor abilitata. Il runner riceve l’operazione con il workspace già risolto e restituisce dati, esito ed eventuali effetti osservati. |

La facciata di inferenza `/v1` serve anche client esterni. Una richiesta a un endpoint di generazione e un messaggio inviato alla Control Room entrano da percorsi distinti. Per collaudare la chat servono l’ammissione del messaggio, il runner e la ricevuta visualizzata nel client. [Ammissione della chat](../src/server/admit-message.ts) · [Facciata di inferenza](../src/server/inference-facade.ts) · [Trasporti di esecuzione](../src/execution/index.ts) · [Sessioni editor](../src/editor-workspaces.ts) · [Persistenza e scheduler](ARCHITETTURA-RC6.md)

## Il percorso di un turno

```mermaid
flowchart TD
    U["Persona · Web o VS Code"] --> A["Coordinator · autentica e apre la conversazione"]
    A --> B["Risolve server, target, root e ambito della chat"]
    B --> C["Classifica la richiesta e registra il run"]
    C --> D["Chat · risposta, consultazione o terminale"]
    C --> E["Missione · piano, ruoli e task"]
    D --> F["Contesto autorizzato, route e strumenti offerti"]
    E --> F
    F --> G["Adapter del modello"]
    G -->|proposta di strumento| H["Coordinator · verifica schema, permessi e approvazione"]
    D -->|terminale riconosciuto| H
    H --> I["Runner sul workspace selezionato"]
    I --> J["Risultato osservato o errore"]
    J -->|ricevuta e stato| K["Archivio del turno e interfaccia"]
    J -->|risultato al task| F
    G -->|risposta o riepilogo| K
```

1. **Ammissione.** `admitMessage` valida modalità e opzioni. `Orchestrator.start` risolve il contesto della conversazione, verifica la destinazione e registra intento, budget e permessi. Il classificatore distingue anche consultazione, richiesta web, terminale e consegna su file. L’abilitazione del modello o del classificatore per il routing del carico è un passaggio distinto dalla classificazione di queste azioni. [Ingresso HTTP](../src/server/admit-message.ts) · [Classificazione](../src/shared/intent.ts) · [Avvio del run](../src/orchestrator.ts)
2. **Contesto e route.** Il coordinator seleziona una combinazione ammessa di modello e account, verifica la capacità richiesta e compila istruzioni, obiettivo, storia accessibile, fonti recuperate ed eventuali ricevute storiche. Tiene conto del costo degli schemi e dello spazio necessario alla risposta. Registra le fonti incluse e quelle escluse. [Router](../src/routing.ts) · [Compilatore del contesto](../src/context.ts) · [Budget degli strumenti](../src/tool-context.ts)
3. **Offerta e proposta.** Per una chat di consultazione `workspaceInspection` abilita strumenti di lettura come `list_files`, `read_file` e `search_files`. Nel ciclo del modello `executeAgent` calcola l’offerta in base a modalità, target, ruolo, adapter e capacità effettive. Una chat classificata come conversazione semplice può ricevere zero strumenti filesystem. L’Explorer conserva un proprio endpoint di lettura. [Ciclo del modello](../src/orchestration/agent-execution.ts) · [Definizione degli strumenti](../src/execution/index.ts) · [API dell’Explorer](../src/server/routes/workbench.ts)
4. **Esecuzione.** Il coordinator valida nome e argomenti, ricontrolla l’autorità corrente e l’identità del workspace, applica la politica di approvazione e invoca il trasporto. Le scritture e i comandi seguono controlli diversi dalla lettura. Una ricetta del runner, un’ispezione terminale riconosciuta e un’azione nativa hanno contratti diversi. Il testo di un blocco `bash` scritto dal modello è solo testo. [Controllo autorità](../src/orchestration/authority.ts) · [Terminale del workspace](../src/orchestration/workspace-terminal.ts) · [Esecutore](../src/execution/index.ts)
5. **Esito.** Il runner restituisce successo, rifiuto, errore o dati per riconciliare un effetto incerto. Il coordinator registra stato dell’azione e ricevuta e può fornire il risultato al modello per la risposta successiva. Il client può mostrare comando, output, codice di uscita, percorsi modificati e diff effettivamente raccolti. L’elaborazione può avere un riepilogo pubblico quando il protocollo del provider ne fornisce uno. [Ricevute e riepiloghi](../src/shared/turn-trace.ts) · [Evidenza tra turni](../src/turn-evidence.ts)

La ricerca web ha un canale dedicato. `hasNativeWeb` identifica specifiche configurazioni Codex, Claude CLI e Antigravity. Il run può usare la ricerca nativa compatibile oppure un servizio di ricerca configurato, registrando provider e fonti. Un’operazione di ricerca, l’apertura di una pagina e la lettura di un documento ricevuto in chat sono osservazioni diverse. [Ricerca della route](../src/orchestration/route-web-research.ts) · [Ricerca e apertura di fonti](../src/web-search.ts)

## Modelli e continuità del lavoro

| Percorso effettivo | Come parte un’azione | Vincolo da conservare |
| --- | --- | --- |
| API HTTP con tool calling | Il coordinator invia lo schema delle funzioni offerte, riceve una proposta, la valida e restituisce l’output dello strumento al modello. Nell’installazione del team questo percorso serve i motori locali dichiarati. Gli abbonamenti cloud passano per le rispettive CLI ufficiali. | Le capacità osservate valgono per la combinazione concreta di route, account, adapter e modalità. |
| Proposte testuali strutturate | Sui percorsi supportati `completeWorkspaceText` richiede una proposta JSON con nome e argomenti o una risposta conclusiva. Per il protocollo locale `localToolReply` tratta le forme previste. Il coordinator verifica l’offerta effettiva prima dell’esecuzione. | Un JSON malformato ha una gestione esplicita. Una risposta testuale ben formata può ancora descrivere un fatto senza averlo osservato. |
| Sessione CLI nativa | Quando ruolo, target e isolamento lo consentono, l’adapter può usare un checkout assegnato e il protocollo nativo di eventi e approvazioni. Una CLI può anche essere usata in modalità testo isolata e passare proposte attraverso il coordinator. | Il percorso va deciso al momento dell’ammissione. La disponibilità degli strumenti nella CLI installata non garantisce il loro impiego in una chat su un altro server. |

I dettagli aggiornabili dei provider e dei protocolli restano nei moduli e nei riferimenti specifici. [Adapter](../src/adapters/index.ts) · [Schema delle proposte testuali](../src/orchestration/text-workspace-tools.ts) · [Protocollo locale](../src/orchestration/local-tool-reply.ts) · [Contratti dei provider](RC6-PROVIDERS.md)

**Cambio di modello nella stessa chat.** La trascrizione resta nel coordinator. Per la nuova generazione `compileContext` la ricompone entro la finestra effettiva. Se cambia la route o la richiesta cita esiti precedenti, `evidenceHandoff` può fornire ricevute autorizzate della stessa conversazione e dello stesso workspace. `read_turn_evidence` ne legge i dettagli. Una ricevuta storica identifica un’osservazione passata. Per sapere cosa contiene la cartella adesso serve una nuova consultazione. [Contesto](../src/context.ts) · [Trasferimento delle ricevute](../src/turn-evidence.ts)

**Cambio imposto dalla quota.** Il runtime verifica eleggibilità, disponibilità, account e vincoli di selezione prima del fallback. Il ramo interattivo per quota tratta in modo conservativo lo stream già avviato e le azioni già osservate. Se il terminale ha già prodotto un risultato, il run lo conserva anche quando la sintesi del modello fallisce. Quando nessuna alternativa ammessa soddisfa i requisiti, la condizione d’attesa o l’errore va esposta all’utente. Il prodotto non può garantire capacità d’inferenza illimitata. [Fallback della chat](../src/orchestrator.ts) · [Politiche di selezione](../src/routing.ts)

**Scritture, ripresa e conflitti.** Il coordinator associa operazione, tentativo e digest. Il runner dispone di un journal per le operazioni previste dal suo protocollo. Effetti già applicati nelle condizioni riconosciute vengono riutilizzati o verificati. Dopo una caduta di connessione con esito incerto, la riconciliazione e la quarantena della risorsa proteggono la ripresa. Per gli stessi file tra più persone servono identità di macchina e percorso canonico, lock sulle risorse sovrapposte e controllo della revisione. [Journal del runner](../src/execution/runner-journal.ts) · [Lease di workspace](../src/execution/leases.ts) · [Quarantena](../src/resource-quarantine.ts) · [Riconciliazione](../src/orchestrator.ts)

## Squadra, memoria e consegna

- **Mandato umano.** Il proprietario sceglie gli accessi alla missione. Il coordinator controlla la capacità necessaria per osservare, indirizzare, approvare o rilasciare. Le deleghe si verificano anche dopo l’avvio. [Permessi del run](../src/run-access.ts)
- **Piano e delega fra agenti.** La missione può usare un writer dedicato o un piano con task dipendenti, ricercatori e sviluppatori. Il profilo di squadra è versionato. Ogni ruolo dichiara autorità di lettura, scrittura o revisione, modelli, strumenti e capacità di delegare. I limiti riguardano anche profondità, parallelismo, durata e chiamate. Un task può scambiare messaggi con riferimenti alle evidenze della missione. L’effetto di una revoca si calcola sul profilo catturato e sul profilo corrente. [Profili dei ruoli](../src/team-profile.ts) · [Task e deleghe](../src/orchestration/team-runtime.ts) · [Assegnazione dei lavori](../src/orchestration/task-dispatch.ts)
- **Integrazione e verifica.** Quando applicabile, il lavoro parallelo usa worktree Git gestiti e registra esito dell’integrazione o conflitto. La revisione deve riguardare il candidato corrente. I test configurati hanno un esito distinto dal giudizio del revisore. Dove è configurato un rilascio, l’autorizzazione e le relative prove si riferiscono alla revisione verificata. [Worktree dei task](../src/orchestration/worktree-runtime.ts) · [Controlli di revisione](../src/orchestration/review-evidence.ts) · [Ciclo di missione](../src/orchestrator.ts)
- **Memoria e contesto.** La storia dei messaggi conserva ciò che i partecipanti si sono detti. Artefatti e ricevute conservano ciò che una fonte o un runner ha prodotto. Una memoria proposta nasce candidata privata e ha stato, ambito e revisione. Il recupero applica visibilità e pertinenza, con ricerca testuale e vettoriale quando configurata. Il checkpoint del contesto copre un prefisso della storia e registra riferimenti e digest. Una nuova route riceve solo il materiale autorizzato che rientra nella sua finestra. [Conoscenza e stati della memoria](../src/knowledge.ts) · [Checkpoint e compilazione](../src/context.ts)

## Contratto verificato nel candidato 4a905f9

Quando l’utente apre la conversazione, Web e VS Code ricavano il badge dalla destinazione di quella chat. Il nome della macchina resta accanto al titolo anche quando il percorso va a capo. Le registrazioni omonime mostrano un identificativo aggiuntivo. Se l’utente consulta una trascrizione condivisa senza accesso ai file, l’interfaccia presenta lo stato di accesso e protegge il percorso.

I client aggiornati inviano con il testo una descrizione della destinazione vista dall’utente. Il coordinatore la confronta con conversazione, registrazione, macchina e identità della directory, anche dopo le operazioni asincrone di ammissione. Per una sessione web autenticata, un vecchio client deve aggiornarsi prima di inviare nella chat del server. Le integrazioni API con chiave possono adottare la stessa precondizione. I controlli su permessi e destinazione del runner valgono per ogni client. Una bozza registrata per un’altra cartella richiede una scelta esplicita nella UI.

Quando la domanda chiede un elenco o un percorso riconosciuto, il risultato visibile si costruisce dalle voci del runner. L’elenco dichiara filtri e paginazione. Le sintesi di contenuti letti restano testo generato dal modello. Il verbale distingue la prova del servizio file, la generazione con il provider e l’esecuzione in produzione. [Precondizione](../src/destination-precondition.ts) · [Osservazioni del runner](../src/orchestration/workspace-observation.ts) · [Qualifica](../release/evidence/yed1z-workspace-turns-2026-12-11/validation.json)

## Dalla baseline 7323c36 al contratto di produzione

| Superficie | Riscontro nel codice o nell’interfaccia | Condizione di accettazione |
| --- | --- | --- |
| Destinazione | Il Workbench attesta la directory e l’Explorer può elencarla. Il flusso del modello determina separatamente se offrire il filesystem. | Ogni turno espone a persona, modello e registri la stessa identità di server e radice autorizzata. Un target errato o scaduto ferma l’azione con una causa visibile. |
| Conoscenza degli strumenti | Eseguendo `classifyRequest` sul checkout, «mi fai l’elenco dei file di questo server?» e «si fammi l’elenco» entrano in chat ordinaria. «elenca i file del workspace» attiva `workspaceInspection`. `scopedTools` usa questa scelta per costruire l’offerta. | Una domanda come «quali strumenti hai qui?» usa l’offerta effettiva del turno. Disponibilità, divieto e necessità di approvazione risultano distinguibili. Le richieste di consultazione e i loro seguiti mantengono l’ambito corretto. |
| Risposte sui file | `inspectionAttempted` è impostato dopo i controlli preliminari, prima che l’esecutore restituisca `ok`. Il controllo finale richiede un tentativo. L’esito concreto è registrato separatamente nella ricevuta. | Un elenco riuscito deriva da una ricevuta positiva del runner per la directory richiesta. Un errore produce la causa osservata. Un percorso attribuito a un file deriva da un risultato che lo contiene. |
| Cambio di route | Sono presenti vincoli di ammissione, tutela degli effetti e trasferimento selettivo delle ricevute. | Ripetere lo stesso scenario su una route cloud e una locale autorizzata. Esaurimento quota, approvazione pendente, errore del runner e cambio manuale preservano destinazione, storia e stato dell’effetto. |
| Uso collaborativo e client | Esistono visibilità della chat, concessioni ai file, permessi per missione e verifiche su risorse concorrenti. | Due utenti con conversazioni private sulla stessa home, un lettore con sola trascrizione e due scrittori sullo stesso file producono esiti ripetibili in Web e VS Code. Ogni azione ammessa ha autore e ricevuta consultabile nei limiti del suo ruolo. |

Il caso guida è una nuova chat `Server-Dev-RPC → /home/funboy`. Alla richiesta «mi fai l’elenco dei file di questo server?» una route abilitata deve restituire voci osservate nella directory e, se l’elenco è limitato, segnalarlo. Alla domanda successiva «dove si trova `rpc_clients.py`?» deve consultare un risultato che riporti il percorso. Se la directory è inaccessibile, l’utente deve vedere quale operazione è fallita e su quale server. La prova passa dal composer fino alla ricevuta, confrontata con l’Explorer a parità di utente, scope e regole di visibilità.

## Riferimenti e storia

Per l’uso del prodotto consultare la guida e gli invarianti. I documenti di release restano riferimenti storici per l’evoluzione di continuità, routing, esecuzione e squadra. La precedente descrizione 0.4 di questo file è recuperabile con `git show 7323c36:docs/ARCHITETTURA.md`. [Guida prodotto](GUIDA-PRODOTTO.md) · [Invarianti](PRODUCT-INVARIANTS.md) · [Continuità RC2](RC2-CONTINUITY.md) · [Esecuzione RC2](RC2-EXECUTION.md) · [Routing RC3](RC3-ROUTING.md) · [Architettura RC5](ARCHITETTURA-RC5.md) · [Architettura RC6](ARCHITETTURA-RC6.md) · [Indice documentazione](README.md)
