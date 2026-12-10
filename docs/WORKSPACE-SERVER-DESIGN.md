# Server, cartella e progetto: contratto di esecuzione e piano UX

> Il flusso corrente apre le conversazioni e i file direttamente dal server. [Guida a server e conversazioni](GUIDA-PRODOTTO.md#progetto)

> Documento storico del primo incremento. Il [workbench del 30 novembre](WORKBENCH-SERVER-2026-11-30.md) aggiunge registro server, provisioning SSH, explorer, binding verificato e Git remoto. Le lacune descritte sotto si riferiscono alla ricognizione precedente.

Data: 29 novembre 2026. Ambito: checkout RC6, client Web/VS Code condiviso e configurazione locale del coordinator. Questo documento distingue quanto è implementato, quanto è stato letto nella configurazione e quanto richiede ancora sviluppo o una verifica sul server. L'inventario seguente non è un nuovo collaudo SSH: durante questa ricognizione non sono stati contattati i nodi né eseguiti comandi sui progetti.

## Incremento implementato in questo checkout

Il primo incremento rende esplicito il luogo di esecuzione senza cambiare i binding dei progetti o le configurazioni dei nodi:

- Il contratto `ProjectExecutionContext` descrive target, host, tipo di collegamento, percorso relativo e percorso assoluto composto, ricette e ultima osservazione SSH disponibile. La proiezione viene restituita nel bootstrap per i progetti visibili e da `GET /api/projects/:id/execution-context`, con controllo dell'accesso al progetto e risposta `Cache-Control: no-store`.
- La lettura di questo contesto non esegue sonde SSH, non legge il filesystem e non certifica la raggiungibilità o i permessi della cartella. Le credenziali, gli argomenti dei comandi e i percorsi del runtime restano fuori dalla proiezione.
- Il pannello workspace contiene una scheda **Server e cartella del progetto**, con collegamento ai server, ultima verifica osservata e ricette configurate. **Configura workspace** dipende dal permesso di configurare il progetto e resta disponibile anche quando mancano i permessi Git o la lettura dello stato Git fallisce. Il campo legacy `canSync` indica il permesso dell’operatore: su SSH può essere `true` pur con checkout `unavailable/ssh-target`; non attesta il supporto alla sincronizzazione remota.
- L'estensione VS Code comunica hostname dell'extension host, percorso e schema URI delle cartelle aperte, tipo remoto e ambito `editor`. Il contesto viene aggiornato quando cambiano le cartelle del workspace e può essere richiesto nuovamente dal client. Questi sono metadati dell'editor, non credenziali o autorità per cambiare il target.

Riferimenti dell'incremento: [proiezione del contesto](../src/project-execution-context.ts), [contratto condiviso](../src/contracts.ts), [API autorizzata](../src/server.ts), [scheda workspace](../web/workspace-git.ts) e [metadati dell'extension host](../vscode/src/extension.ts). Le prove e il rollout del candidato effettivamente distribuito vanno consultati nel [resoconto operativo RC6](ROLLOUT-RC6.md); la presenza del codice qui descritta non sostituisce una prova live.

Restano aperti **associazione verificata della cartella dell'editor, registro modificabile dei server, import dei metadati SSH, explorer Web, avvio dei comandi dal pannello, Git e worktree SSH, connector uscente**. Gli incrementi sotto specificano come completarli. Il semplice elenco delle ricette non costituisce un terminale e la visualizzazione dell'hostname dell'editor non associa automaticamente il progetto a quella macchina.

## Il flusso che l'utente deve riconoscere

L'utente sceglie il **server di lavoro**, poi una **cartella autorizzata** su quel server, quindi apre o crea il **progetto**. Chat, squadra, Journey, fonti e consegne appartengono a quel progetto. Una missione può usare la cartella assegnata o un proprio worktree, quando il trasporto supporta l'isolamento richiesto. Il modello che risponde può essere ospitato altrove.

```mermaid
flowchart TD
    U[Identità personale e accessi] --> S[Server di esecuzione autorizzato]
    S --> W[Cartella workspace sul server]
    W --> P[Progetto e membri del team]
    P --> C[Conversazioni e Journey]
    P --> M[Missione e squadra]
    M --> E[Cartella effettiva oppure worktree isolato]
    E --> A[Diff, test, artefatto e consegna]
    I[Provider e account di inferenza] --> M
```

La barra di contesto deve rendere sempre visibili **server, percorso assoluto effettivo e stato della connessione osservata**. Nel flusso completo le azioni immediate saranno **Gestisci workspace**, **Esplora file**, **Comandi disponibili** e, quando verificabile, **Apri in VS Code**. L'incremento attuale espone la configurazione e l'elenco delle ricette; explorer, binding dell'editor e avvio dei comandi dal pannello restano da implementare. La configurazione salvata e l'ultima verifica di raggiungibilità sono informazioni diverse: leggere il progetto non avvia automaticamente un collegamento SSH.

Esempio di informazioni da mostrare, senza implicare una connessione verificata:

> Esecuzione: aireward-llm · SSH dal coordinator  
> Cartella configurata: /home/funboy/yed1z-workspaces/yed1z-workspaces  
> Runner: da verificare · Comandi per gli agenti: nessuno configurato

Il server che ospita la GPU, il server che contiene il repository e il target di pubblicazione restano entità separate. Se Gemini risponde via GemRouter e il codice risiede su aireward-llm, i file appartengono ad aireward-llm: non al provider di Gemini e non al computer che apre il browser.

## Cosa fa già il prodotto

| Area | Comportamento nel codice esaminato | Limite da comunicare |
|---|---|---|
| Esecuzione locale | Il coordinator opera sotto la radice configurata del target locale. | «Locale» significa locale al coordinator, non al PC del browser. |
| Esecuzione SSH | Il coordinator avvia `ssh` verso un alias registrato, esegue il runner remoto e scambia messaggi di protocollo. | È un runner per operazione, senza terminale interattivo o sessione PTY persistente. |
| Continuità remota | Protocollo 2, generazione del controller, journal e ricevute persistenti precedono le mutazioni. | Un errore di connessione dopo il dispatch può lasciare un effetto incerto e richiedere riconciliazione. |
| File per gli agenti | Elenco, lettura, ricerca, scrittura e patch con precondizioni, nei limiti del workspace e del ruolo. | Non esiste ancora un file explorer generale equivalente a quello dell'editor nel client Web. |
| Comandi per gli agenti | Gli agenti possono scegliere ricette predisposte dall'operatore. Le ricette infrastrutturali e di release sono escluse. | Una cartella assegnata non garantisce che vi siano comandi disponibili. Non c'è una shell arbitraria disponibile agli agenti. |
| Server SSH nella UI | Schede dei target configurati, verifica del runner e accesso alle impostazioni del progetto. | Non è un registro modificabile dei dieci host presenti nel Remote Explorer dell'utente. |
| Workspace | Il progetto contiene target e percorso relativo. Il contesto autorizzato espone il percorso assoluto composto e la scheda mantiene accessibili le impostazioni anche senza sync Git. La lista dei workspace è derivata dai progetti visibili. | Non è ancora un'entità indipendente con un ciclo completo di creazione, modifica, archiviazione e delega. |
| Git personale | Profili multipli per utente, clone e sync guidato sui target locali supportati. | Il sync Git del pannello non è implementato per i target SSH. |
| VS Code | La stessa applicazione usa il trasporto dell'extension host; riceve hostname, percorsi, schemi URI e tipo remoto, aggiornati al cambio delle cartelle. | Questi metadati descrivono l'editor: non costituiscono un'associazione verificata con il target del coordinator. |

Riferimenti: [tipi dei target](../src/execution/types.ts), [trasporto SSH](../src/execution/remote.ts), [runner](../src/execution/runner.ts), [tool disponibili](../src/execution/index.ts), [binding dei workspace](../src/project-workspaces.ts), [ispezione SSH](../src/ssh-inspection.ts), [client VS Code](../vscode/src/extension.ts), [Git personale](WORKSPACE-GIT.md).

La voce `run_command` viene aggiunta soltanto se `agentCommandRecipes(target)` contiene almeno una ricetta. Questo è un contratto applicativo reale, non un limite da nascondere nel prompt. Un modello capace di usare strumenti non può inventare una ricetta assente. Allo stesso modo, una capacità nativa di un altro adapter non va dichiarata disponibile su un target remoto senza un percorso di esecuzione supportato e verificato.

## Inventario locale osservato

Origine: campi non segreti del config attivo e record dei due progetti esistenti. Non sono stati letti o riportati token, chiavi private o password. Le disponibilità riportate sono configurazioni, non prove di raggiungibilità o di correttezza dei runner remoti.

| Target | Trasporto e destinazione | Radice autorizzata configurata | Ricette per gli agenti |
|---|---|---|---|
| `coordinator` | Processo locale del coordinator | `/home/funboy` | `npm-test`, `npm-build` |
| `strix02` | SSH `02-evo-x3-tb` | `/home/funboy/yed1z-workspaces` | `npm-test` |
| `cuda-node` | SSH `aireward-llm` | `/home/funboy/yed1z-workspaces` | Nessuna: `commands: []` |

Le due ricette di lifecycle presenti sul coordinator sono riservate al controller; non sono normali comandi del coder. I tre target non hanno ricette di deploy configurate nell'inventario osservato.

Il progetto **Il mio progetto** usa il target locale e la cartella personale sotto `yed1z-lab/workspaces/…`. **Collaudo RC1 · inferenza e memoria**, visibile nello screenshot, usa invece `cuda-node` e il percorso relativo `yed1z-workspaces`. Unito alla radice del target, il percorso configurato risultante è:

```text
/home/funboy/yed1z-workspaces/yed1z-workspaces
```

La ripetizione del nome è un finding da mostrare all'utente e verificare sul nodo. **Non autorizza una correzione automatica del binding**: la cartella annidata può contenere file, prove e lavoro storico effettivi. Prima di cambiare percorso occorrono ispezione di entrambe le directory, verifica di missioni attive o incerte, confronto di identità canoniche e scelta esplicita del progetto a cui appartengono i file. Non spostare file o riscrivere le prove storiche per rendere il nome più gradevole.

Un secondo finding concreto è `commands: []` su CUDA: il progetto può avere un percorso di lettura/scrittura tramite runner, se il runner è raggiungibile e autorizzato, ma non una ricetta `run_command`. La UI deve mostrarlo prima di promettere build o test.

## Collegamento dal browser e da VS Code

### Canale attuale: coordinator verso il server

```mermaid
sequenceDiagram
    participant U as Browser o webview VS Code
    participant C as Coordinator
    participant S as SSH sul server registrato
    participant R as Runner e journal del nodo
    U->>C: Progetto e azione autorizzata
    C->>C: ACL, target, cartella, quarantena e approvazioni
    C->>S: SSH batch con verifica host key
    S->>R: Avvio runner configurato
    C->>R: Protocollo, generazione e operation ID
    R->>R: Ammissione, esecuzione e ricevuta
    R-->>C: Eventi, risultato o effetto incerto
    C-->>U: File, diff, output e stato osservato
```

Il coordinator usa la configurazione OpenSSH e le credenziali del proprio utente di servizio. Il trasporto corrente applica `BatchMode=yes` e `StrictHostKeyChecking=yes`: un host sconosciuto o una chiave cambiata richiede verifica e gestione sul coordinator. Non abbassare questo controllo per far diventare verde una scheda.

Il journal è persistente; la connessione del singolo runner non lo è. Per continuare dopo un guasto il coordinator interroga le ricevute e riconcilia gli effetti. L'interruzione del browser e un timeout HTTP non dimostrano che un processo sul nodo abbia terminato.

### Canale futuro: executor associato all'editor o connector uscente

Se un server è raggiungibile soltanto dal PC dell'utente, il coordinator può non avere lo stesso accesso del Remote Explorer. Un secondo canale potrà registrare un executor sull'host di lavoro, raggiungibile tramite collegamento uscente o adapter dell'extension host. **Non è implementato dal semplice messaggio `host-context`.**

Prima di usarlo per scrivere, il connector deve avere identità e autorizzazioni esplicite, radici consentite, negoziazione delle capacità, generazione del controller, operation ID, journal persistente, interrogazione delle ricevute e cancellazione attestata. Deve partecipare allo stesso dominio di quarantena del percorso SSH, usando l'identità fisica della macchina. Chiudere VS Code o riaprire il tunnel non può liberare una cartella con effetti incerti.

Questo canale deve restare distinto dal trasporto dell'interfaccia. Spostare la webview dentro VS Code non sposta automaticamente l'esecutore sul server dell'editor.

### Il file SSH di Windows

Gli alias mostrati da VS Code provengono dal contesto OpenSSH usato dall'editor. Il browser non legge automaticamente `C:\Users\funboy\.ssh\config`; il coordinator Linux ha un altro filesystem e un altro utente. Inoltre, in Remote SSH l'extension host può essere sul server remoto: il suo `~/.ssh/config` non è necessariamente quello di Windows.

Un importatore deve identificare chiaramente la sorgente scelta dall'utente, mostrare soltanto i metadati di connessione da importare e verificare sul coordinator quali host siano effettivamente raggiungibili. Una configurazione può contenere jump host, include e comandi proxy: non deve diventare codice eseguibile inviato da una webview. Le chiavi private non vanno copiate implicitamente. Il server registrato ha una credenziale o un connector esplicitamente associato e una verifica della host key.

L'identità applicativa di funboy o cooper, l'utente OS della connessione SSH, il profilo Git e l'account del provider di inferenza sono distinti. La condivisione di un progetto non deve concedere automaticamente tutte le cartelle del server o la credenziale SSH del proprietario.

## Incrementi consegnabili e criteri di accettazione

### 1. Rendere visibile e modificabile il contesto reale — implementato nel checkout

Il nuovo contesto di esecuzione autorizzato per progetto espone, senza side effect di rete, server, modalità locale/SSH, percorso relativo e assoluto composto, ricette e ultima verifica SSH disponibile. Il bootstrap condiviso permette di usare gli stessi dati nel Web e nella webview. La configurazione del workspace resta disponibile a chi può modificare il progetto anche quando il sync Git non è supportato.

Il difetto individuato in `web/workspace-git.ts` legava **Configura workspace** a `canSync`, impedendo di raggiungere la configurazione proprio dal pannello di un workspace SSH. La scheda di esecuzione ora è distinta dallo stato Git e il pulsante usa il controllo dei permessi del progetto.

Criteri di accettazione da verificare sul candidato della consegna:

- Il progetto CUDA dello screenshot mostra host, percorso composto e assenza di ricette, senza dichiarare il runner online sulla base del solo config.
- Viewer e altri utenti vedono soltanto il contesto dei progetti ai quali hanno accesso. Le credenziali non fanno parte della risposta.
- Aprire o aggiornare la scheda non avvia SSH. **Verifica collegamento** rimane un'azione esplicita con data dell'osservazione.
- Le impostazioni si aprono anche su target SSH; salvare non sposta file e rispetta i blocchi per operazioni attive/incerte e sovrapposizioni.
- I client con un coordinator precedente mostrano una spiegazione compatibile, senza rompere la navigazione.

### 2. Registro dei server e gestione delle cartelle autorizzate

Separare la gestione amministrativa dei target dalla selezione quotidiana. Il registro deve mostrare nome leggibile, identità fisica, trasporto, origine della configurazione, radici autorizzate e stato verificato. L'amministratore registra o aggiorna connessione, runner e ricette; il membro del progetto sceglie soltanto riferimenti ammessi.

L'attuale contratto vieta a un frontend di imporre host SSH, radice o comando al percorso di esecuzione. Un eventuale wizard amministrativo deve tradursi in una proposta validata e applicata dal coordinator attraverso un contratto di provisioning dedicato. Non accettare questi campi nei normali endpoint di missione o dei tool.

Accettazione:

- Due alias dello stesso host condividono identità fisica e dominio delle operazioni; non risultano due server indipendenti per aggirare un blocco.
- L'importazione di dieci alias non dichiara dieci connessioni funzionanti. Ogni target conserva l'esito del proprio probe e gli interventi necessari.
- Rimuovere o cambiare un target referenziato da missioni o ricevute incerte viene rifiutato o gestito tramite un drain esplicito.
- L’operatore può associare cartelle nelle radici autorizzate. I progetti Del team con gli stessi partecipanti possono condividere la stessa cartella o usare percorsi padre/figlio sullo stesso esecutore. Si applicano i permessi del server, la verifica del percorso e il coordinamento delle scritture per macchina e cartella.
- Etichetta, cartella e condivisione sono modifiche distinte. Cambiare etichetta non cambia il path; cambiare path non migra i file implicitamente.

### 3. Explorer del progetto e collegamento con la cartella dell'editor

Aggiungere lista, lettura e ricerca nel workspace del progetto usando i tool esistenti del coordinator e runner, con paginazione e limiti espliciti. La prima verticale può essere di sola lettura. Non esporre un endpoint generico per leggere qualsiasi percorso di qualsiasi target.

In VS Code, **Associa questa cartella** deve confrontare URI e contesto effettivi con un target registrato, la sua radice e l'identità della macchina. Una cartella avente lo stesso nome su due server non è la stessa cartella. L'apertura in VS Code può usare soltanto un'associazione locale nota e verificata; non assumere che l'alias SSH del coordinator esista anche su Windows.

Accettazione:

- Gli stessi file e hash sono osservati via explorer, tool dell'agente e lettura diretta nel server canary.
- Symlink, attraversamenti `..`, file di credenziali e percorsi fuori dal progetto non sono leggibili attraverso l'explorer.
- Un viewer autorizzato può consultare i file consentiti senza acquisire capacità di scrittura o avvio comandi.
- Un workspace in quarantena resta ispezionabile; eventuali future scritture richiedono hash atteso, policy e ammissione canonica.
- L'extension host associato alla macchina sbagliata mostra il disallineamento; non cambia il target della missione in background.

### 4. Comandi, dipendenze e strumenti disponibili

Offrire un pannello delle ricette con ruolo, directory effettiva, stato, output, cancellazione e ricevuta. L'utente deve poter distinguere «il modello sa usare tool», «il progetto consente scritture» e «su questo server sono configurati build/test». Un inventario di Node, Git o altri strumenti è una verifica distinta dalla disponibilità del runner.

La prima implementazione deve riusare le ricette autorizzate, senza chiamare «terminale» un elenco di azioni predefinite. Un terminale PTY interattivo, l'installazione di pacchetti sul server e la gestione dei plugin dell'editor richiedono contratti specifici e non risultano disponibili dalla presenza della chat.

Accettazione:

- CUDA con `commands: []` espone chiaramente il limite; non vengono inventati `npm test` o shell arbitrarie.
- Le ricette riservate al controller o al deploy non diventano strumenti del coder.
- Revoca dei permessi durante un'attesa impedisce l'effetto; interruzione dopo dispatch conserva la ricevuta e l'eventuale quarantena.
- L'output di un comando indica server, cartella e operation ID, così da poterlo confrontare con l'editor.

### 5. Git personale e isolamento anche su SSH

Estendere il protocollo del runner per le operazioni Git supportate e per i worktree remoti prima di abilitare i relativi pulsanti. Conservare la scelta del profilo per persona e progetto. Le credenziali Git devono avere trasporto e ciclo di vita espliciti; non usare indiscriminatamente l'account OS o l'agent forwarding di chi ha aperto l'editor.

Accettazione:

- Due developer dello stesso progetto possono usare profili Git differenti; le credenziali non transitano nella webview e non compaiono nei log.
- Clone, fetch/pull e push si riferiscono al checkout remoto dichiarato e hanno precondizioni sui commit e ricevute persistenti.
- Un push interrotto non viene ripetuto ciecamente: si osserva la ref remota e si riconcilia il risultato.
- Due writer remoti usano worktree distinti solo quando il protocollo ne verifica creazione, isolamento, integrazione e test comuni. Altrimenti i writer restano seriali.

### 6. Connector per server raggiungibili dall'editor e collaudo umano completo

Implementare il secondo canale soltanto dopo il contratto di ammissione e ricevute. Eseguire una verticale con due operatori e un viewer: server registrato, cartella assegnata, chat, modifica tramite agente, comando, diff, test, passaggio Web–VS Code, perdita connessione, ripresa e consegna attestata.

Accettazione:

- Chiudere l'editor non rende disponibile una risorsa ancora occupata o incerta. Il vecchio executor non può riprendere dopo una nuova generazione.
- I percorsi SSH e connector dello stesso host non ammettono writer incompatibili sulla stessa cartella.
- Un progetto su un altro server può proseguire mentre una risorsa è in quarantena.
- Un utente riconosce senza leggere i log quale server e cartella sta usando, come editarli, quali comandi sono disponibili e dove trova l'artefatto.
- Verificare Web, VS Code Remote SSH reale, pannello 320/480 px, zoom 200%, tastiera e reduced motion. I risultati devono identificare il candidato distribuito e distinguere fixture, canary e nodi reali.

## Limite della correzione immediata

La visibilità del contesto e l'accesso alle impostazioni correggono l'ambiguità quotidiana. Non equivalgono a importare tutti i server del PC, aggiungere un explorer completo, una shell remota, Git SSH o un executor nell'extension host. Queste capacità vanno chiuse con gli incrementi e le prove sopra, mantenendo le API attuali e la stessa applicazione condivisa fra Web e VS Code.

## Verifica SSH successiva alla ricognizione

Il 29 novembre è stato verificato in sola lettura il target registrato `cuda-node`: il runner ha risposto al probe del coordinator in 298 ms e l’operazione `list` sul workspace assegnato è riuscita. Ha restituito zero percorsi di testo accessibili; questo non è un inventario completo di file binari, nascosti o esclusi dal runner. Nessuna inferenza, scrittura o ricetta di comando avviata. La configurazione continua a contenere zero comandi. Il percorso annidato è stato conservato.
