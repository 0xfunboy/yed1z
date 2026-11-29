# yed1z Control Room per VS Code

Installa il VSIX **1.0.0-rc.5** insieme al coordinator RC5, poi scegli **yed1z: Collega il gateway** e inserisci l’origine e la tua chiave personale. Per il servizio condiviso l’origine è `https://yed1z.ai`; verifica la versione del coordinator prima del collegamento. Per un’origine già salvata puoi conservare la chiave lasciando vuoto il relativo campo.

Apri **yed1z: Apri Control Room** dalla palette e scegli il progetto. **Percorso del progetto** mostra i task della squadra, i rami della conversazione e i risultati di test e build. **Account e connessioni** permette di collegare provider, profili ed endpoint di inferenza; i nodi e i gruppi di risorse disponibili sono quelli configurati sul coordinator. In **Aspetto** puoi scegliere tema e movimento. Progetti, conversazioni e preferenze autorizzati sono disponibili anche nel portale Web. L’identificativo dell’estensione è `funboy.haloforge`.

La chiave del gateway è conservata nel SecretStorage dell'host VS Code. In
Remote SSH, URL localhost e storage dell'estensione sono relativi a quell'host.
Installa quindi l’estensione sull’extension host del workspace remoto.
I comandi dell'agente vengono eseguiti sul target e workspace del progetto,
non necessariamente sulla macchina che fornisce il modello o sull'editor.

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

**yed1z: Apri portale nel browser** apre la stessa origine del gateway. Il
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
