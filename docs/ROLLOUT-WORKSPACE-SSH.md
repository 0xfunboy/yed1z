# RC6 — server, workspace ed editor

Incremento distribuito il **29 novembre 2026 alle 23:04 Europe/Rome**, dopo il collaudo isolato. Rimane la versione `1.0.0-rc.6`; il digest distingue questa build dalla RC6 precedente.

## Percorso per l'utente

1. Aprire [Control Room](https://yed1z.ai/control) e scegliere il progetto.
2. La chat mostra **Esecuzione**, server e percorso assoluto configurato. Il selettore raggruppa i progetti per proprietario e server.
3. Premere **Server e cartella**, oppure **Gestisci server e cartella** sotto il selettore. La scheda mostra collegamento, cartella, ultima verifica SSH e ricette disponibili agli agenti.
4. Il proprietario autorizzato usa **Configura workspace** per aprire le impostazioni del progetto. La configurazione resta accessibile anche se lo stato Git fallisce o mancano i permessi Git. Il salvataggio mantiene i controlli esistenti di ruolo, sovrapposizione e quarantena.
5. In VS Code, il banner **Editor** identifica macchina e cartelle effettive dell'extension host. La destinazione degli agenti è quella del progetto, indicata separatamente. Per il plugin aggiornato già installato su `01-evo-x3`, eseguire **Developer: Reload Window** nelle finestre aperte.

Il collegamento del browser è **browser → coordinator → SSH → runner sul server**. Il collegamento Remote SSH del PC non viene riutilizzato automaticamente dal coordinator. La connessione che fornisce il modello è ancora un'altra scelta.

## Correzioni e compatibilità

- API additiva `GET /api/projects/:id/execution-context` e campo opzionale `executionContexts` nel bootstrap, filtrati dalle autorizzazioni del progetto. Nessun probe o comando implicito; nessuna esposizione di credenziali, argv o configurazione privata del runner.
- Percorso configurato distinto da raggiungibilità e permessi dei file. Una configurazione legacy fuori radice non viene presentata come valida. I comandi infrastrutturali e di deploy/rollback non vengono presentati come strumenti degli agenti.
- Scheda server indipendente dalla disponibilità Git. `canSync` è un permesso legacy: per un operatore può essere vero mentre il checkout SSH è indisponibile. I profili Git personali restano gestibili; il sync remoto non viene dichiarato implementato.
- Contesto editor aggiornato al cambio cartelle, senza associare automaticamente una macchina o concedere autorità. Il refresh della chat conserva il focus sul pulsante del workspace.
- Manuale interattivo aggiornato IT/EN. Il [piano server/workspace](WORKSPACE-SERVER-DESIGN.md) distingue ciò che esiste dagli incrementi ancora aperti.

Non sono stati spostati repository, cambiati binding, aggiunti comandi ai target o introdotte migrazioni dello stato. Dashboard hardware, runner e bridge conservano gli stessi byte della precedente build qualificata.

## Identità

| Componente | Valore |
|---|---|
| Sorgenti applicative | `2c84cdb` e `6a997c3` |
| Ulteriore correzione delle fixture browser | `ef13a9e` |
| Commit dei bundle qualificati | `e48feee85af2abdc7fd2be0479c9bdcda321dd7e` |
| Runtime pubblico | `86c9449772431442e4e3a29e65b2889ad86c5088d7be00681930473b311eeacb` |
| VSIX | `67e53fd99c11d3b0d2a194934a22478a16e74ee9c972925fcc21ccdf921236ee` |
| Runtime precedente | `33fe6e9177acf0ae5852c1d794b61055cfe998af0c6c96c311d6269613f9828d` |

La [CI del commit qualificato](https://github.com/0xfunboy/yed1z/actions/runs/46315678453) è passata. `release/manifest.json` identifica la qualifica e distingue le prove precedenti. L'archivio distribuito contiene il VSIX in `artifacts/`; non contiene credenziali o database.

## Prove ripetute

| Categoria | Risultato e ambito |
|---|---|
| `npm run check` | Architettura, typecheck, **666/666 test**, build; Node 24.18 |
| Smoke standalone e VSIX | Superati |
| Chromium reale | **49/49**; inclusi server/workspace IT/EN a 320, 480 e 1440 px, tastiera e stato immutato |
| VS Code Microsoft reale | **14/14**, Server 1.146.0, pannello 290 px; hostname/cartella editor reali, destinazione SSH sintetica distinta |
| Browser sul sito pubblico | **10/10**; login reale, cartella CUDA, impostazioni, picker, guide e layout stretti; preferenze intercettate per non cambiare il lavoro dell'utente |
| API pubblica | Health con digest atteso; catalogo HTTP 200 e alias Qwen, DeepSeek, GLM e GLM abliterato presenti; nessuna nuova generazione |
| Runner CUDA reale | Probe SSH riuscito, 298 ms; `list` riuscito, zero percorsi di testo accessibili nel workspace configurato. Non è un inventario dei file esclusi dal runner |
| Rollout | Backup offline, identità confermata, **150 record applicativi preservati**, 13 account e 2 progetti; plugin installato confrontato con i 25 file del VSIX |

Le categorie non si sommano. Le prove GPU/inferenza, migrazione e deploy applicativo della precedente RC6 restano storiche, non ripetute da questo incremento. Le prime esecuzioni dei nuovi scenari browser hanno evidenziato due errori nella fixture: inserimento dopo il bootstrap e riutilizzo dello stesso fragment senza ricaricare la pagina; sono stati corretti prima della qualifica. Non sono stati ignorati fallimenti del prodotto.

Le evidenze correnti sono in `release/evidence/workspace-ssh/`. La verifica sull'editor è sul workbench Linux ufficiale, non sul desktop Windows dell'utente. La prova CUDA reale riguarda il runner del coordinator, separatamente dal target SSH sintetico della UI.

## Ripristino operativo

Il servizio resta `yed1z-control-room.service`, porte 8081 e 18561. Il runtime immutabile è sotto `~/yed1z-lab/consegne/2026-11-29-workspace-ssh/runtime/<digest>/`. Il backup precedente al cutover è `~/.local/share/yed1z-private-backups/rc6-workspace-team-20261129T230432/`, con stato e drop-in systemd.

Per il rollback, drenare e fermare il servizio, verificare le operazioni incerte e ripristinare il drop-in del runtime precedente. Questo incremento non migra lo schema: non sovrascrivere i dati successivi al cutover con il backup. Ripristinare lo stato offline solo se necessario e dopo aver riconciliato tutti gli effetti. Il vecchio plugin è conservato in `~/.local/share/yed1z-ops/backups/vscode-workspace-20261129/`; il ripristino richiede poi il reload dell'editor. Nessun rollback distruttivo della produzione è stato eseguito come prova.

## Lacune ancora aperte

Il progetto reale su CUDA mantiene la cartella annidata `/home/funboy/yed1z-workspaces/yed1z-workspaces` e **zero ricette di comando**. L'incremento le rende visibili, non le corregge indovinando quale repository o comando intenda usare l'utente.

Restano da implementare registro modificabile dei server, import degli alias SSH come metadati, binding verificato della cartella aperta nell'editor, explorer Web, avvio guidato dei comandi, Git/worktree remoti e connector per server non raggiungibili dal coordinator. Il prodotto non viene presentato come un sostituto completo di Remote Explorer. Il [piano con criteri di accettazione](WORKSPACE-SERVER-DESIGN.md) copre questi passaggi e i confini fra utenti e progetti.
