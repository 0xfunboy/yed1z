# YED1Z per VS Code

Installa il VSIX, apri **YED1Z** e scegli **Accedi a yed1z.ai**. Anche in Remote SSH l’indirizzo è già impostato. VS Code ti chiede la chiave personale del portale solo quando manca o non è più valida. Puoi usare anche il comando **YED1Z: Collega il gateway**.

## Chat and file management in 1.0.0-rc.14

Opening or reselecting a chat starts at its newest message with up to ten messages visible. Scroll to the top and select **Load 10 earlier messages** to read more. The button shows the remaining count when fewer than ten are left and disappears at the start of the conversation. Loading earlier messages keeps your current text in place.

**Steps** shows the total number of rows, the action count and any standalone updates. Updates include model notes and turn events such as waiting for a model. A note attached to an action shares its row. A single title stays on its own line. Consecutive titles appear as compact bullets in their original position. Related sentences flow together. Expand a tool to inspect its receipt, or collapse the entire timeline.

The **Activity** panel sits below the evidence and above the reply. A green check shows how many actions succeeded. Select the amber failed-attempt count to inspect those rows. A completed turn can include failed attempts. The panel identifies uncertain outcomes and missing receipts separately.

Each search heading shows the source count and provider. Expand it to read the query, provider summary and sources. When a turn contains several recorded searches, each has its own numbered panel. Opening a page updates the corresponding search. Inline citations stay separated from nearby words.

In YED1Z Explorer, drop files onto a folder to upload there. Dropping onto a file in the tree targets its containing folder. Check the highlighted destination before releasing. The upload bar shows the file being read and the wait for write confirmation. For a batch, check the number of confirmed files before retrying any missing items.

The panel retries interrupted background refreshes automatically. A persistent connection problem offers a manual refresh. Check the original operation's receipt before resubmitting a command or upload.

In YED1Z Explorer, right-click a writable file and choose **Delete file…**. Check the path, select **Move to trash** and copy the recovery path from the receipt if needed. The native VS Code Explorer uses the editor's own file actions.

## Explorer uploads in 1.0.0-rc.7

In a trusted workspace, select the upload icon in the VS Code Explorer toolbar or right-click a folder and choose **YED1Z: Carica file nella cartella**. Check the destination shown in the panel. Select one file or drop several files into the panel. In Remote SSH, the destination is on the editor host. To upload to another registered server, open its Explorer in YED1Z and select the destination folder there.

Uploads support binary and empty files up to 5 MiB each. Existing entries are preserved. If the connection drops before you see a receipt, check the destination before trying again. Workspace files and chat attachments are separate.

## Administrator Full Access

In a private chat, choose **Approvals → Full Access**. For an older grant, select **Review access** once. Check the destination and duration. **Always** stays active until revoked. Choose **Manual** to revoke access.

The main agent can run arbitrary commands without further YED1Z prompts, including installs, destructive commands and Git pushes. Direct commands have the operating system permissions of the selected account. They can access files outside the starting directory and use the network. Only enable this for trusted work. Local VS Code commands still require the authenticated session for each turn. Isolation, device restrictions and the managed deployment workflow retain their own controls. Existing pending approvals remain unchanged.

## Aggiornamenti

Nelle finestre desktop attendibili YED1Z controlla gli aggiornamenti all’avvio e ogni quattro ore.
Ogni host aggiorna la propria installazione, inclusi i server Remote SSH. Quando VS Code ha installato il pacchetto, scegli tu quando ricaricare la finestra. Per un controllo immediato usa **YED1Z: Cerca e installa aggiornamenti**. Questo comando funziona anche se hai spento il controllo automatico.

Il controllo usa il [manifesto pubblico di rilascio](https://github.com/0xfunboy/yed1z/blob/main/release/manifest.json) e il VSIX dalla revisione indicata su GitHub. YED1Z verifica il risultato della CI, la distribuzione in produzione, la dimensione, lo SHA-256 e l’identità dell’estensione. Le build possono condividere il numero di versione. Prima di installare un pacchetto diverso, l’estensione confronta anche il digest pubblicato su `https://yed1z.ai/health`. Le richieste di aggiornamento non inviano la chiave del gateway né informazioni sul progetto.

Per disattivare i controlli in questo host, disabilita **Yed1z › Auto Update** (`yed1z.autoUpdate`) nelle impostazioni utente o remote. YED1Z rispetta anche la disattivazione generale di `extensions.autoCheckUpdates` e `extensions.autoUpdate`. Il canale GitHub è indipendente dall’interruttore Marketplace della singola estensione.

## Connessione e cartelle

Se il vecchio gateway locale non risponde, premi **Accedi a yed1z.ai** nella schermata di errore. Per un altro server scegli **Configura connessione**. Ogni indirizzo conserva la propria chiave. Il cambio di connessione avviene solo dopo la verifica.

Apri **YED1Z: Apri Control Room** dalla palette. Dalla Home scegli un server per vedere le sue conversazioni e il suo albero dei file. In una finestra desktop locale attendibile, **Questo PC** mostra il nome della macchina e la cartella utente, ad esempio `C:\Users\Ada` o `/home/ada`. Al primo accesso premi **Usa questa cartella** o **Scegli cartella…**. VS Code ricorda la scelta per le nuove chat su quel PC anche dopo il riavvio, per il tuo profilo e account sul gateway. Se la cartella è stata spostata o sostituita dovrai sceglierla di nuovo. Puoi usare **Cambia cartella** sopra la cronologia in qualsiasi momento. Nell’Explorer locale, fai clic sul percorso per aprirlo in VS Code. Le icone accanto al percorso servono ad aggiornare, creare file e cartelle, copiare il percorso e aprire il terminale. Ogni chat già creata mantiene la propria cartella. Per cambiarla usa **Cartella della chat**. Apri **Pannello laterale** per vedere le conversazioni e **Squadra** per i task. In **Workspace e Git**, la sezione **Integrazione con VS Code** apre le viste native dell’editor. L’identificativo dell’estensione è `funboy.haloforge`.

La chiave del gateway è conservata nel SecretStorage dell'host VS Code. In
Remote SSH, URL localhost e storage dell'estensione sono relativi a quell'host.
Installa quindi l’estensione sull’extension host del workspace remoto.
Quando l’identità dell’host in una finestra attendibile corrisponde a un unico
server accessibile, lo trovi in **Questo PC** con il suo nome e la sua cronologia.

In Remote SSH apri la cartella del progetto con **File → Apri cartella**.
Nella finestra attendibile, se il runner conferma macchina e percorso, la nuova
chat usa la cartella aperta. **Usa la radice del server** permette di cambiarla.
Per una conversazione esistente scegli **Cartella della chat → Usa cartella di VS Code**.
Nella webapp scegli lo stesso server e la stessa conversazione. Le autorizzazioni
e le ricevute delle operazioni sono condivise. Il collegamento usa il gateway esistente.

In una finestra desktop locale, **Terminale** usa la shell del PC direttamente
in YED1Z. In Esplora file scegli **Apri terminale qui** per una sottocartella.
Se la distribuzione di VS Code non offre il modulo PTY, puoi aprire il terminale
nativo di VS Code. La chat usa un canale separato. Su **Questo PC** rileva
PowerShell su Windows, zsh su macOS e Bash su Linux, dove dà precedenza al
runner isolato quando disponibile. In **Approvazioni → Manuale** verifica
ogni comando nativo in chat e confermalo in VS Code.

Scegli **Approvazioni → Automatica**, leggi l’avviso e premi **Attiva**.
In quella chat i comandi locali partono senza ulteriori conferme.
Possono usare la rete e accedere ai file fuori dalla cartella con i tuoi
permessi. VS Code ricorda la scelta per te su questo dispositivo, per la chat
e la cartella confermate, finché non torni a **Manuale**. Il browser conserva
una preferenza separata. Le nuove chat partono in **Manuale**.

Lascia VS Code aperto e connesso. Ogni invio automatico riceve
un’autorizzazione distinta. Scade a fine turno, alla disconnessione o se
modifichi il testo in coda. Il cambio di modalità vale per i prossimi invii.

La finestra distingue la cartella di avvio dal percorso di PowerShell. I due
minuti per confermare sono separati dal tempo del comando. Dopo un timeout con
arresto confermato, la chat riceve l’output parziale. Se l’esito resta incerto,
controlla prima il processo e le modifiche locali. Poi usa **Verifica esito**
e **Chiudi turno** nella chat.
I comandi sui file usano la macchina e la cartella della conversazione. Il modello
può essere eseguito da un altro provider o su un’altra macchina.

Il filtro aggiuntivo della chat per le cartelle di sistema è disattivato di
default. Puoi abilitarlo nelle impostazioni utente di VS Code cercando
`@id:yed1z.enableFolderGuard`. Per proteggere anche cartelle personali aggiungi
un percorso per voce in `yed1z.protectedFolders`, ad esempio `D:\Archivio`
o `~/Documenti/Contratti`. Per bloccare i processi senza isolamento verificato
abilita `yed1z.requireIsolatedCommands`. Se hai già aggiunto cartelle o richiesto
l’isolamento il filtro resta attivo sulla macchina anche dopo l’aggiornamento.

In entrambe le modalità il filtro attivo blocca scritture, spostamenti nel
cestino e comandi distruttivi riconoscibili sui percorsi protetti. Uno script
può aggirarlo. Il terminale interattivo resta sotto il tuo controllo.

L’invio di nuove attività, allegati e modifiche al gateway richiede un workspace
attendibile. Monitor, cronologia, download e salvataggio delle esportazioni
rimangono consultabili nella modalità limitata; aspetto e posizione della vista
sono preferenze personali consentite. Dal menu contestuale dell’editor puoi
aggiungere la selezione esplicita al contesto.
Il server applica sempre autenticazione, ruoli, policy e autorizzazioni proprie.

La scelta del modello e le regole personali del selettore si salvano insieme
alla bozza della conversazione, comprese le alternative autorizzate. Con la
stessa identità applicativa puoi ritrovarle fra Web e VS Code. Le modifiche
concorrenti vengono confrontate mediante revisioni; in caso di conflitto la
UI chiede quale bozza conservare. Il salvataggio della bozza richiede un
workspace attendibile nell’editor. Una preferenza personale non modifica la
politica condivisa del progetto: quella richiede l’azione esplicita e i relativi
permessi.

Il webview non espone le credenziali e non effettua connessioni di rete dirette.
Le richieste JSON e SSE passano dall'extension host al solo gateway configurato;
i redirect sono rifiutati. Il token non deve essere inserito nelle impostazioni
del progetto, negli allegati o nelle conversazioni.

Anche i token dei profili Git di **Workspace e Git** vengono raccolti
dall’extension host tramite input protetto. Il webview invia soltanto la richiesta
di inserimento o la scelta esplicita di rimozione; non riceve il token. Un
workspace non attendibile non può creare o modificare i profili.

**YED1Z: Apri portale nel browser** apre la stessa origine del gateway. Il
browser usa la propria sessione di accesso: il comando non trasferisce la
chiave da SecretStorage a un URL o alla pagina.

## Verifiche della RC5

Le prove ripetibili coprono il bundle dell’extension host con API VS Code
simulate, il client e il rendering condiviso. Chromium reale verifica il
servizio HTTP con SQLite e dati fittizi, anche a larghezze ridotte. Queste
prove sono distinte da una sessione nel workbench Microsoft: **VS Code nativo
e Remote SSH non sono stati eseguiti nel collaudo della RC5**. Le ricevute delle
versioni precedenti mantengono il proprio perimetro e non certificano questo
nuovo pacchetto.

Prima del rilascio sul cluster, ripeti collegamento, lettura della cronologia,
conflitto di bozza, upload durante cambio RC e consultazione delle evidenze
nel tuo editor e sull’host remoto. I risultati, i limiti e la sequenza di
collaudo sono in `docs/RC5-UX.md`; l’architettura di esecuzione è descritta in
`docs/EXECUTION.md` nel repository completo.
