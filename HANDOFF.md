# YED1Z Control Room 1.0.0-rc.14 team handoff

## Turn activity and evidence, 27 December 2026

The [RC14 checks](release/evidence/yed1z-activity-2026-12-27/validation.json) cover source `d367b73d2868` and runtime `9c22e406916c`. The chat lists steps, web searches and affected files before a separate activity summary directly above the answer. Each step is an action or an update. Updates include standalone model notes and timeline events such as waiting for a model.

The green check counts confirmed successes. Select the amber badge to inspect failed attempts and clear the filter from the step list or the badge. The summary names outcomes such as expired approvals and missing receipts. Each web search shows its source count and provider. Expand it to read the query in a separate box.

RC14 retains the RC13 SSH runner, generation and journals.

The [delivery report](release/evidence/yed1z-activity-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/49e60b04a0116a975e35127dbcdfd8a2f2a5caaf/artifacts/yed1z-1.0.0-rc.14.vsix) has SHA-256 `db6d18280d99e3f63fcd80cd691ce72ad13dd8bff9e921866f45a99dc919d887`. Reload open editor windows to activate the new version.

## Chat history and opening position, 27 December 2026

The [RC13 checks](release/evidence/yed1z-chat-history-2026-12-27/validation.json) cover source `dbc05b2a1216` and runtime `c1fb27bcb894`. Opening a conversation starts at the newest message and displays up to ten messages. Reselecting the same conversation starts a new visit even if earlier pages are cached.

Scroll to the top and choose **Load 10 earlier messages**. The button shows the remaining page size and disappears at the start of the chat. Earlier messages appear above the current reading position. A split page requests only the missing rows. Live updates preserve the open history. A link to a branch origin still selects the referenced message.

RC13 retains the RC12 SSH runner, generation and journals.

The [delivery report](release/evidence/yed1z-chat-history-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/3d0ac61fe8e12ba53506dce75eeb44c5c0697373/artifacts/yed1z-1.0.0-rc.13.vsix) has SHA-256 `1df62f2e7b9e123ac81191c2158d956152c9749549086b2aa5bf9b7776fd74e2`. Reload open editor windows to activate the new version.

## Web search and Explorer uploads, 27 December 2026

The [RC12 checks](release/evidence/yed1z-search-uploads-2026-12-27/validation.json) cover source `9e83e262eb5f` and runtime `6b1e2f38c4f8`. Expand each numbered search to read its summary and sources. Page reads update their original search. Adjacent citations have separate clickable labels.

Check the highlighted destination in YED1Z Explorer. A drop on a file in the tree selects its containing folder. The upload bar shows the current file, local reading and the wait for write confirmation. Check the destination before retrying an unconfirmed file. The editor upload command still requires a trusted workspace. RC12 retains the RC11 SSH runner, generation and journals.

The [delivery report](release/evidence/yed1z-search-uploads-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/d6922f1e791f3b7ddc7c7d83e2f80bcd89b9ca12/artifacts/yed1z-1.0.0-rc.12.vsix) has SHA-256 `7df679a4360066927d8058e1aa7a14202cda11a715548dd1f9f1bdb7235f4370`. Reload open editor windows to activate the new version.

## Adaptive progress display, 27 December 2026

The [RC11 checks](release/evidence/yed1z-progress-2026-12-27/validation.json) cover source `b97a673ca0f7` and runtime `80a8e5915428`. Open the steps in the web app or VS Code to read the public updates in order. One short heading appears as plain text. Two or more consecutive headings form a visible list. Adjacent sentences flow together in paragraphs. The view adapts as updates arrive.

Expand a tool card to inspect its operation and result. The progress view keeps the provider’s original language and preserves the recorded summary. RC11 uses the same SSH runner as RC10. Keep the existing installation, generation and journals.

The [delivery report](release/evidence/yed1z-progress-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/196f62d60384ca07d784a56f543f6c45be0950ab/artifacts/yed1z-1.0.0-rc.11.vsix) has SHA-256 `92e36ac3f294ee412201a57f6c49c6cce0c7cdbb51420eda855ef5403995a6b2`. Reload open editor windows to activate the new version.

## Chat continuity and file deletion, 27 December 2026

The [RC10 checks](release/evidence/yed1z-conversation-2026-12-27/validation.json) cover source `5bde1e50f90d` and runtime `e0ff193738d9`. The web app and VS Code panel show ten messages at a time. A large message may split a page across several reads. Progress keeps public sentences and actions visible. Expand **Model headings** to review short titles.

Chat refreshes negotiate gzip for large indexes and retry interrupted reads in the background. Check the original receipt before repeating an operation. In YED1Z Explorer, right-click a writable file, select **Delete file…**, verify the path and move it to trash. The recovery path is available in the confirmation dialog. Deploy the matching SSH runner and retain the prior generation and journals for recovery.

The [delivery report](release/evidence/yed1z-conversation-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/44275fa6e3eacc109364958afb1c125d50694b9c/artifacts/yed1z-1.0.0-rc.10.vsix) has SHA-256 `e9a87da64d7daae11a5a8b4d7f7982cae95ddf924416a3215a8211d0617a8011`. Reload open editor windows to activate the new version.

## Administrator command consent, 27 December 2026

The [RC9 checks](release/evidence/yed1z-admin-commands-2026-12-27/validation.json) cover source `a3d0e310693e` and runtime `e196251d2878`. In a private administrator chat, choose **Full Access** or **Review access** for an existing grant. Select **Always** for access until revocation. Keep direct execution selected for host commands or choose isolation to restrict the process. The primary interactive agent can execute any command without further YED1Z prompts, including installation and destructive commands. The selected operating system account determines the available permissions.

Existing permissions retain their original scope. A pending operation never inherits a new grant. The coordinator rechecks ownership, private visibility, workspace, execution environment and current authorization before dispatch. Preserve the SSH runner and its journal. The editor must supply a fresh authenticated proof for each turn.

The [delivery report](release/evidence/yed1z-admin-commands-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/6541e398a75aec3eb09514b3551bf269dd162293/artifacts/yed1z-1.0.0-rc.9.vsix) has SHA-256 `0616c3fe908610c0b2df8c63493178505291eb0111b65b03f335f72f696e4534`. Reload open editor windows to activate the new version.

## Reproducible Explorer release, 27 December 2026

Use RC8 for Explorer uploads and Full Access. The [release checks](release/evidence/yed1z-explorer-release-2026-12-27/validation.json) cover source `bdc70d868336` and runtime `18fd1eadfd8f`. RC7 embedded dependency paths from a linked installation. RC8 preserves logical module paths so a fresh install and a shared dependency directory produce identical archives. The SSH runner is byte-identical to the one introduced with RC7. Keep its journal and generation.


The [delivery report](release/evidence/yed1z-explorer-release-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/1ff710ad1d05e4fe3bf542c3a49d3f03f4fe6500/artifacts/yed1z-1.0.0-rc.8.vsix) has SHA-256 `69c9c3ec4876ee85d4009629319ae2a6ee957cda4462addd36952a6641495070`. Reload open editor windows to activate the new version.

## Explorer uploads and Full Access, 27 December 2026

The [qualification record](release/evidence/yed1z-explorer-uploads-2026-12-27/validation.json) covers source `31b8575279e4` and runtime `fc1cfe026203`. Select **Upload file** in Explorer for one file or drop multiple files into a writable folder. In the native VS Code Explorer, open the YED1Z upload panel from the view title or folder menu. The picker reads bytes on the desktop, including in an SSH window. Files are created individually with a 5 MiB limit. Existing names are left intact.

Deploy the matching runner on each target before enabling uploads. Preserve its journal and generation. If a response is lost, check the operation receipt before any further write. Full Access recognizes project searches such as `git grep --untracked -n -E` for newly submitted commands with a valid grant. Pending decisions keep their original authorization requirements.


The [delivery report](release/evidence/yed1z-explorer-uploads-2026-12-27/extension-rollout.json) covers five VS Code Server installations. The qualified [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/0e6fffd2797a331071fb56e68e6e9e9a8505286b/artifacts/yed1z-1.0.0-rc.7.vsix) has SHA-256 `60e3322ad5730ea4d5e3f663e8f02c9393be4bb1826adc9f2c61ffc1808dcf8b`. Reload open editor windows to activate the new version.

## Remote sessions and cold engine readiness, 27 December 2026

The [release checks](release/evidence/yed1z-remote-session-continuity-2026-12-27/validation.json) cover source `cf3d6bc7d804` and the shared runtime `0304a6653d28`. The VSIX includes remote profile guidance. The [deployment checks](release/evidence/yed1z-remote-session-continuity-2026-12-27/extension-rollout.json) confirmed the VSIX installation, registration and gateway digest on all five target servers. Keep the runner credentials and the profile store separate. Recheck the selected account and workspace identity on every turn.

The VS Code update channel pins the unchanged VSIX to `3fdb1f603ec0`, which passed [all three workflow jobs](https://github.com/0xfunboy/yed1z/actions/runs/52114164049). The original installation receipt still references `06b1ca504ea1`. Both commits carry identical runtime and extension bytes.

Remote root downloads require a configured durable target, explicit host policy and separate operation journal. Refresh an existing same-machine runner only after verifying its original journal and separate account. An interrupted launch does not authorize inference replay.


**December 26, 2026 · Harness continuity**

With a valid Full Access grant, the coordinator can inspect ignore rules with `git status --ignored=matching` and `git check-ignore -v` inside the authorized project. The runner still checks destination, arguments and consent before execution. Changing the mode for the next message cannot authorize an earlier action.

When a long chat approaches the input limit, the coordinator can replace complete older exchanges with references to the original receipts. A command needs a confirmed exit and a write needs a confirmed success. A pending sibling keeps its entire batch in the prompt. The coordinator checks the operation journal before accepting another identical effect. A context limit waits for pending tools before recalculating the request.

Both clients label a local context limit separately from an interrupted stream. They also recognize the exact diagnostic stored by the previous coordinator. Resume a saved turn explicitly from the original destination. No rollout resumes a user task.

The [verification record](release/evidence/yed1z-harness-continuity-2026-12-26/validation.json) covers coordinator `2920f2d94247` from source `87f32332`. The VSIX includes the updated chat view. The [deployment checks](release/evidence/yed1z-harness-continuity-2026-12-26/extension-rollout.json) confirmed the VSIX installation, registration and gateway digest on all five target servers. Keep the current operation journals and grants when restoring the previous coordinator `94b6510901e5`. Restore its matching VSIX from the previous release commit if needed.

**December 26, 2026 · SSH command recovery**

The coordinator checks the native server grant again after a manual decision. If the grant has expired or been revoked, the runner receives a denial before launch. The web app and VS Code share this behavior.

After an interrupted SSH reply, the coordinator can match a terminal denial or a documented preparation failure to the original operation, server, workspace, execution mode and runner generation. The runner must confirm that no executor is alive and its journal must contain no launch records. Recovery records the command as not applied and preserves the cancelled turn. It never resubmits the command.

If a receipt arrives late, the next request for write access can recheck one unresolved command from the same project and owner. All workspace checks run again before admission. When proof is incomplete, use the authorized read tools for independent work and keep the affected workspace protected. An archive hash alone cannot verify its contents.

The [verification record](release/evidence/yed1z-ssh-command-recovery-2026-12-26/validation.json) covers coordinator `94b6510901e5` from source `0f2eeabe`. The VSIX and bridge binaries are unchanged. The [deployment checks](release/evidence/yed1z-ssh-command-recovery-2026-12-26/extension-rollout.json) confirmed the VSIX reinstall, registration and gateway digest on all five target servers. Keep the current operation journals and grants when restoring the previous coordinator `7eff251a259c`.

**December 26, 2026 · Full Access on verified terminals**

The coordinator applies the same checks to common read-only Git queries from the web app and VS Code. A valid grant covers supported searches, file listings and history or diff options once the target and working directory are verified. Searching for an installation command no longer requests permission to install software. Direct server sessions can also query user-service properties and recent log lines.

A trusted editor still needs proof for the current turn. In isolated Linux sessions, repository metadata remains hidden. When a search needs the Git index, use an explicitly authorized direct terminal or a trusted editor session. System installations, elevated privileges, destructive operations, external transfers and releases retain their separate checks.

The [verification record](release/evidence/yed1z-full-access-queries-2026-12-26/validation.json) covers coordinator `7eff251a259c` from source `14420ce6`. The VSIX and bridge binaries are unchanged. The [deployment checks](release/evidence/yed1z-full-access-queries-2026-12-26/extension-rollout.json) confirmed the VSIX reinstall, registration and gateway digest on all five target servers. Keep the current operation journals and grants when restoring the previous coordinator `49aa9483ebef`.

**December 26, 2026 · Native server Git searches**

With an active Full Access grant for a direct server terminal, the primary chat can search tracked files with `git grep`, filter `git ls-files` with common path globs after `--`, and run `git status --untracked-files=normal` without another prompt. The command still needs a matching target, workspace and execution digest. Git helpers, unsafe paths and unsupported search options continue to require review. The change leaves grant lifetimes and other approval modes intact.

The [verification record](release/evidence/yed1z-native-git-search-2026-12-26/validation.json) covers disposable local and SSH projects and the production coordinator `49aa9483ebef` from source `3bbfed6a`. Only `server.mjs` changed in the runtime. The [extension rollout](release/evidence/yed1z-native-git-search-2026-12-26/extension-rollout.json) reinstalled the same verified VSIX on all five target servers and confirmed that each reached the current coordinator. The bridges continued running. Roll back to the previous verified coordinator `69d7ca5c391e` with the current journals and grants intact. Never replay an interrupted operation automatically.

**December 26, 2026 · Personal projects under YED1Z**

The coordinator now creates personal projects under `YED1Z/workspaces` within the execution target’s authorized root. Existing projects keep their directory, owner and identifier. Both the current and previous workspace roots remain reserved for personal projects.

The [release verification record](release/evidence/yed1z-project-paths-2026-12-26/validation.json) identifies coordinator build `69d7ca5c391e` from source revision `d660be22`. The Strix bridge retained bundle `985eaf57e6e2` and its private configuration.

**Previous handoffs**

**24 dicembre 2026 · Coda condivisa e passaggio dalla replica a DeepSeek**

Il coordinatore usa il runtime `cc8eab80d4d3`, sorgenti `d59067f4`, artefatti `5c4c80de`. I bridge Strix e RTX sono rimasti in servizio. Identiche le associazioni delle chiavi, la build del bridge Strix, il runner e il pacchetto VSIX. [Prove del rilascio locale](release/evidence/yed1z-queue-guard-2026-12-24/validation.json) e [procedura di ammissione](docs/DUAL-STRIX-ADMISSION.md). Il controller sui nodi, il controllo systemd e la copia LAN sono separati dal bundle.

Una richiesta sintetica SSE di funboy con replica attiva ha ricevuto testo, motivo di fine e consumi in 63,09 secondi, di cui 1,816 in coda. Dopo la risposta, capacità 1, zero richieste attive, accodate o incerte e nessuna quarantena. Il modello resta disponibile in memoria. L’archivio può attendere anche quando lo slot è libero. Nessun reinvio della richiesta delle 14.32 UTC. Gufo coperto da catalogo e test di integrazione senza ulteriore cambio di residente.


**24 dicembre 2026 · Avvio protetto di DeepSeek e recupero della quarantena**

Il gateway e il bridge Strix eseguono il runtime `985eaf57e6e2` dai sorgenti `97a4540f`, artefatti `3adff7f8`. Il bridge RTX conserva il runtime `fc86d1a54ac0`. L’estensione, il runner SSH, le associazioni delle chiavi e la configurazione dei modelli sono invariati. Vedi [controlli di ammissione](docs/DUAL-STRIX-ADMISSION.md) e [verbale finale](release/evidence/yed1z-cold-reserve-2026-12-24/validation.json). La prima qualifica `43d7d6a4` ha chiuso la singola operazione del 24 dicembre alle 03:01 UTC dopo la verifica di entrambi gli arresti. Nessun replay. La prima prova si è fermata al controllo memoria per un errore nella preparazione del servizio systemd. Il bridge finale distingue i rifiuti prima dell’avvio dagli arresti confermati e dagli esiti incerti.

Il servizio di recupero è stato corretto sui due EVO dopo il secondo cambio di runtime. Per questo il primo campione nel verbale riporta il veto `PRESSURE_COLD_NORMAL`. Dopo l’aggiornamento il profilo operativo funboy ha verificato il caricamento da freddo tramite il gateway locale sulla rotta `nixlab-1214`, senza alternative. Risposta OK in 53,35 secondi, HTTP 200, nessuna richiesta incerta, generazione Strix 23. Anche Qwen4 già residente su aireward-llm ha risposto OK. L’ingresso pubblico è stato verificato per identità, salute e risorse web. Nessun test al contesto massimo o di saturazione, nessuna esecuzione del progetto Atelier. Le 2.585 prove applicative sono distinte dai 40 test isolati del controller e dagli 8 del servizio di recupero.

**Passaggi precedenti**

**24 dicembre 2026 · Ammissione congiunta di Dual Strix e aireward-llm**

Il gateway e i due bridge eseguono il runtime `fc86d1a54ac0` dai sorgenti `9aea3ae19b64` con artefatti qualificati `4688d4b7`. Il gateway richiede il profilo della risorsa e controlla la pressione fisica prima di inoltrare le richieste. Ogni nodo verifica localmente l’ammissione. Le [regole RTX](docs/RTX-ADMISSION.md) descrivono i margini per il cambio di motore, i limiti dell’accesso diretto e il recupero. Il commit `914e0c38` raccoglie le verifiche di produzione. VSIX, runner e modelli abilitati invariati.

Il [verbale](release/evidence/yed1z-rtx-admission-2026-12-24/validation.json) registra 2.574 test superati e quattro controlli della dashboard sui tre nodi. Cinque profili di carico osservati e quattro modelli abilitati. DeepSeek Maya XS resta archiviato sulla RTX. Un errore di lettura della ricevuta nel verificatore ha attivato il ripristino automatico al primo tentativo. Dopo la correzione, la generazione del bridge RTX è arrivata a 34 e quella Strix a 21. Conservate 717 e 4.006 operazioni, incluse tutte quelle precedenti al ripristino. Qwen4 ha mantenuto lo stesso processo. I controlli sui nodi reali hanno usato solo sonde di stato, senza generazione o saturazione forzata.

**24 dicembre 2026 · Protezione della coppia Dual Strix**

Il gateway e il bridge usano il runtime `140e50f195c2` dai sorgenti `750605513533`. Il commit degli artefatti è `142cf0b069ef`. Sul primo nodo anche Gufo richiede la prenotazione del bridge, con i due file del commit locale `d8d9f5c` nel repository del motore. I controlli dei servizi sui due nodi sono distribuiti separatamente. Le verifiche di questa fase sono registrate nel commit `97222139`. Estensione e runner invariati.

Il 23 dicembre il bridge ha ammesso una richiesta dopo i segnali di pressione delle 13:40. I 60 intervalli osservati nel registro tra le 13:12 e le 13:44 non si sovrappongono. La causa del blocco successivo rimane incerta. La [procedura operativa](docs/DUAL-STRIX-ADMISSION.md) descrive i controlli fisici, la coda, il consumo delle quote e il recupero. Utilizzare il gateway anche per le prove locali. Avviare arbitrariamente un binario o invocare direttamente una porta del motore può aggirare l’ammissione.

Il [verbale di verifica](release/evidence/yed1z-memory-admission-2026-12-24/validation.json) registra 2.561 test superati, build riproducibile e controllo dei quattro ingressi. Al riavvio ordinato dei soli servizi applicativi la generazione del bridge è passata da 19 a 20, con 4.006 operazioni conservate e nessuna incertezza pendente. Chiavi, profili e configurazione del coordinatore sono rimasti invariati. Servizi temporanei sui due nodi hanno verificato il permesso monouso con SSH inverso e registro isolato. Nessun avvio dei modelli, collaudo di saturazione, reset elettrico o prova di recupero da rete interrotta.

**23 dicembre 2026 · Ripresa del lavoro e stato dei passaggi**

Sorgenti `5e32f7649b01`, runtime `078b10178b19`, VSIX `bbb8763111d8`. Il [verbale di verifica](release/evidence/yed1z-step-recovery-2026-12-23/validation.json) distingue i test automatici dalle prove interattive.

Se il dato di carico scade, la chat con ripresa automatica richiede misure aggiornate entro un limite. Il coordinatore raccoglie i risultati dei comandi in corso anche se il modello resta indisponibile. Restano validi i vincoli di autorizzazione, le quarantene e le scadenze esplicite.

Il coordinatore rivaluta una volta il lavoro indipendente che il modello offre di rimandare a fronte di una richiesta esplicita di completamento. Le suite riconoscibili avviate dalla shell hanno fino a 25 minuti. I test annullati restano distinti dalle prove mirate.

Nella scaletta aperta lo stato rimane a sinistra e **Comprimi** a destra, anche tra due letture dei token. Il controllo interattivo copre il passaggio 156 in esecuzione su browser ed editor.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/af7836e2ecc987efa0ef9cdd3f97dbc949f8068c) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/af7836e2ecc987efa0ef9cdd3f97dbc949f8068c/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. I runner aggiornati coprono sei destinazioni su quattro host SSH. Il controllo dei pacchetti ha verificato l’impronta e la presenza di `admin-server-process-v1` su ogni host. Su ciascuna macchina una prova in sola lettura ha verificato l’utente di sistema e l’accesso al gestore dei servizi utente con il runner pubblicato e un registro temporaneo. Due ulteriori prove isolate con modello simulato hanno verificato il completamento senza client collegato durante tre errori del controllo di carico. Il comando ha prodotto una sola ricevuta sia in locale sia con il protocollo SSH di prova. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51347243809) della pubblicazione sono superate.

**Consegne precedenti**

**23 dicembre 2026 · Verifiche, ricerca e continuità tra sessioni**

Sorgenti `0096aa94b69e`, runtime `4e9ebbfb2303`, VSIX `28051964e662`. Il [verbale di verifica](release/evidence/yed1z-harness-continuity-2026-12-23/validation.json) distingue i test automatici dalle prove interattive.

Dopo la riconnessione, le operazioni parallele vengono associate alle rispettive ricevute e le misure di generazione scadute lasciano spazio ai dati nuovi. In VS Code la scelta più recente della cartella prevale sulle risposte SSH arrivate in ritardo. Le finestre di selezione e di salvataggio appartengono alla sessione che le ha aperte.

Per una richiesta esplicita di suite completa, il coordinatore distingue i test filtrati, le anteprime e le build dalle verifiche pertinenti. La ricerca di testo su un percorso esplicito legge file fino a 32 MiB e mostra la corrispondenza anche su righe molto lunghe. Le ricerche in cartella mantengono i limiti di scansione e segnalano eventuali file omessi.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/754ab4854a7f9bf42c1c65117b213fd41d42fb6c) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/754ab4854a7f9bf42c1c65117b213fd41d42fb6c/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. I runner aggiornati coprono sei destinazioni su quattro host SSH. Il controllo dei pacchetti ha verificato l’impronta e la presenza di `admin-server-process-v1` su ogni host. Su ciascuna macchina una prova in sola lettura ha verificato l’utente di sistema e l’accesso al gestore dei servizi utente con il runner pubblicato e un registro temporaneo. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51326586953) della pubblicazione sono superate.

**23 dicembre 2026 · Passaggi e verifiche del progetto**

Sorgenti `cce5335557b1`, runtime `f99d256f7bbd`, VSIX `fba3e706e201`. Il [verbale di verifica](release/evidence/yed1z-chat-trace-2026-12-23/validation.json) distingue i test automatici dalle prove interattive.

Webapp e VS Code raccolgono comandi e ricevute nei passaggi numerati. Le descrizioni riconoscono le operazioni comuni dentro Bash e PowerShell. A elenco aperto, la fase di generazione, il tempo e i token disponibili seguono i passaggi nella barra di **Comprimi**. A elenco chiuso tornano nel titolo. L’intestazione della risposta evita di ripetere il nome del modello.

Una modifica registrata nel progetto permette di rieseguire le verifiche riconosciute con esito precedente certo. Un test mirato lascia aperta una richiesta di suite completa. Il messaggio di recupero distingue le ripetizioni saltate dai problemi di accesso attuali. Il runner legge intervalli di testo da log fino a 32 MiB e calcola l’impronta dell’intero file.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/55c1d6ad2e201eff5a2a4fddb0b19a8d5eb18be6) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/55c1d6ad2e201eff5a2a4fddb0b19a8d5eb18be6/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. I runner aggiornati coprono sei destinazioni su quattro host SSH. Il controllo dei pacchetti ha verificato l’impronta e la presenza di `admin-server-process-v1` su ogni host. Su ciascuna macchina una prova in sola lettura ha verificato l’utente di sistema e l’accesso al gestore dei servizi utente con il runner pubblicato e un registro temporaneo. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51323279105) della pubblicazione sono superate.

**22 dicembre 2026 · Continuità della chat e dei comandi**

Sorgenti `a9f94663834d`, runtime `fa871bb803bd`, VSIX `60fdcdcea73c`. Il [verbale di verifica](release/evidence/yed1z-harness-audit-2026-12-22/validation.json) distingue i test automatici dalle prove interattive.

In webapp e in VS Code, la bozza attende le righe del diff o la selezione richiesta prima di consentire l’invio. Se l’editor rimane silenzioso per 15 secondi la bozza torna disponibile. La ripresa manuale fra modelli locali conserva il livello di ragionamento più vicino fra quelli compatibili. Una revoca di Full Access durante l’ammissione riporta la richiesta in coda in Manuale.

I comandi diretti cercano anche gli strumenti nelle cartelle personali `.local/bin` e `bin`. **File interessati** riporta i cambiamenti osservati nella cartella del comando entro i limiti di scansione, anche nelle chat aperte sulla home. La scansione esclude la home intera e i percorsi nascosti o protetti. VS Code scarta le risposte tronche e riparte dall’ultimo evento completo dopo una disconnessione. L’aggiornamento automatico può riprendere se l’host si ferma prima di invocare l’installazione.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/b66be1a19a9bd43354bc65c2c8e5d7720c374ea8) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/b66be1a19a9bd43354bc65c2c8e5d7720c374ea8/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. I runner aggiornati coprono sei destinazioni su quattro host SSH. Il controllo dei pacchetti ha verificato l’impronta e la presenza di `admin-server-process-v1` su ogni host. Su ciascuna macchina una prova in sola lettura ha verificato l’utente di sistema e l’accesso al gestore dei servizi utente con il runner pubblicato e un registro temporaneo. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51191316138) della pubblicazione sono superate.

**22 dicembre 2026 · Full Access sui server Linux**

Sorgenti `580e16007137`, runtime `70641c5a27bf`, VSIX `552a50f31567`. Il [verbale di verifica](release/evidence/yed1z-admin-host-2026-12-22/validation.json) distingue i test automatici dalle prove interattive.

In una propria chat privata su un server Linux, l’amministratore può attivare **Full Access** in webapp o in VS Code. Per eseguire i comandi con i permessi dell’utente del server, lascia selezionata **Esegui i comandi direttamente sul server**, verifica la destinazione, scegli la durata e conferma. I comandi possono accedere alla rete, ai servizi e ai file riservati anche fuori dalla cartella. Il modello selezionato può ricevere l’output. Restano i controlli separati per privilegi elevati, installazioni di sistema e rilasci.

Deseleziona la casella per mantenere l’isolamento. Per revocare l’autorizzazione, passa a **Manuale**. Le autorizzazioni precedenti mantengono i limiti iniziali. Per passare ai comandi diretti serve una nuova conferma. L’accesso diretto vale per l’agente principale nei nuovi turni della chat e della cartella autorizzate. Missioni, attività in background e agenti delegati restano esclusi. Gli operatori e le cartelle gestite dal computer locale conservano le protezioni esistenti.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/f0f6e8abc7962f9a07a2331c181b98941d8ca039) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/f0f6e8abc7962f9a07a2331c181b98941d8ca039/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. I runner aggiornati coprono sei destinazioni su quattro host SSH. Il controllo dei pacchetti ha verificato l’impronta e la presenza di `admin-server-process-v1` su ogni host. Su ciascuna macchina una prova in sola lettura ha verificato l’utente di sistema e l’accesso al gestore dei servizi utente con il runner pubblicato e un registro temporaneo. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51187478325) della pubblicazione sono superate.

**22 dicembre 2026 · Arresto dei comandi e passaggi della chat**

Sorgenti `bf902e613d69`, runtime `88f2cc30dc1d`, VSIX `38d285a78dcd`. Il [verbale di verifica](release/evidence/yed1z-command-result-2026-12-22/validation.json) distingue i test automatici dalle prove interattive.

Dopo un timeout, la conferma di arresto permette al modello di usare i risultati parziali e proseguire con verifiche indipendenti. Le suite e le build dirette riconosciute dispongono di 25 minuti, salvo limiti espliciti più brevi. Il recupero dei turni SSH interrotti usa il registro di esecuzione. Una ricevuta senza prove sufficienti mantiene la protezione della risorsa e la chat resta disponibile.

Ogni passaggio numerato ha una spiegazione. L’attività è indicata sulla singola riga e con un punto quando l’elenco è chiuso. La verifica manuale facoltativa è nei dettagli dell’operazione.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/910bd082e77ba3752d948d8f02afd35ba733d118) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/910bd082e77ba3752d948d8f02afd35ba733d118/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. I runner aggiornati coprono sei destinazioni su quattro host SSH. Il recupero ha confermato l’arresto del comando scaduto, mantenendo la ricevuta e l’output parziale. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51126332361) della pubblicazione sono superate.

**22 dicembre 2026 · Chiusura della scaletta dei passaggi**

Sorgenti `f8cffc76d6e8`, runtime `279adc88e5f6`, VSIX `6502faedb24a`. Il [verbale di verifica](release/evidence/yed1z-step-footer-2026-12-22/validation.json) distingue i test automatici dalle prove interattive.

In webapp e in VS Code, **Comprimi** segue direttamente la lista anche oltre otto passaggi. Lo stato resta sulla destra di ciascuna azione e il riepilogo della scaletta indica il passaggio attivo. **Vai al passaggio attivo** resta accanto ad **Attività**. Con più azioni in corso si può premere più volte per scorrerle.

La [pubblicazione](https://github.com/0xfunboy/yed1z/commit/d69853924940d8bf878c8607dfbc3f2e88300adb) è attiva sui quattro ingressi verificati. Il [VSIX](https://raw.githubusercontent.com/0xfunboy/yed1z/d69853924940d8bf878c8607dfbc3f2e88300adb/artifacts/yed1z-1.0.0-rc.6.vsix) è installato sui cinque server. Le finestre già aperte possono richiedere **Developer: Reload Window**. Il runner SSH è invariato. Le [verifiche automatiche](https://github.com/0xfunboy/yed1z/actions/runs/51107730687) della pubblicazione sono superate.

**22 dicembre 2026 · Avanzamento e ripresa delle chat locali**

Sorgenti `3128a2ae4bb5`, runtime `d7bf57d867c2`, VSIX `1b6a932fb954`. Il [verbale di verifica](release/evidence/yed1z-recovery-2026-12-22/validation.json) distingue le prove isolate dai controlli sui server.

L’ammissione distingue l’intervallo di rivalutazione dalla scadenza esplicita. Una chat in attesa può ripartire dalle ricevute dopo un errore di occupazione. Il nodo Strix comunica solo contatori riferibili alla richiesta in corso. Il coordinatore rinnova il tempo di inattività quando la generazione avanza. In presenza di una proposta troncata tenta passi più brevi. Il passaggio automatico con dati infrastrutturali privati resta confinato ai motori locali gestiti e autorizzati.

Il runner SSH espone alla sandbox copie temporanee in sola lettura delle dipendenze pnpm verificate. Dopo un aggiornamento centralizzato, la ripresa richiede l’attestazione della transizione tra bundle nel record amministrativo del target. Una variazione di macchina, cartella o regole invalida la corrispondenza.

Il runtime pubblicato in `5d98d9d09abd` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. I nuovi runner su quattro host SSH servono le sei destinazioni esistenti. Le identità e i registri dei runner sono stati preservati. La verifica in sola lettura ha simulato la ripresa di un turno esistente con il nuovo runner. Il nodo Strix ha conservato il registro. Con un limite di inattività di 9 secondi impostato solo per il collaudo, DeepSeek ha restituito una proposta dopo 13,86 secondi. Il contatore di token ha permesso al client di inferenza di rilevare l’avanzamento. La prova ha usato il client di inferenza qualificato, senza eseguire la proposta. La sandbox sul server SSH ha reso leggibili tutte le 953 dichiarazioni TypeScript sintetiche della prova, preservando la protezione del collegamento esterno.

Le verifiche API hanno coperto 19 combinazioni di profilo e livello, incluso il livello più alto di ogni profilo con limite esplicito di 65.536 token. Le richieste brevi verificano l’accettazione del limite. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere un ricaricamento.

**22 dicembre 2026 · Livelli di ragionamento e spazio per la risposta**

Sorgenti `7fb80f6254c6`, runtime `15367dd29095`, VSIX `414726235017`. Il [verbale di verifica](release/evidence/yed1z-thinking-2026-12-22/validation.json) distingue le prove isolate dai controlli sui server.

Il selettore della chat nella webapp e in VS Code indica il massimo offerto dal profilo attivo. Nixlab e GLM arrivano a **Massimo** (`max`). Gufo e Qwen4 arrivano a **Extra alto** (`xhigh`). Il valore iniziale resta **Basso** quando supportato.

Ai livelli più alti la chat locale può assegnare alla generazione fino a 65.536 token per chiamata. Il coordinatore calcola lo spazio disponibile dopo aver composto la richiesta e rispetta la finestra del modello, i limiti impostati e il budget residuo. I token effettivamente usati dipendono anche dal motore. Con gli identificativi dinamici dell’API, il chiamante può indicare il proprio limite di uscita. Le richieste ai livelli più alti prive di limite esplicito possono usare il margine aggiuntivo.

Nelle installazioni che autorizzano l’adattatore HTTP di Anthropic, il coordinatore trasmette anche `xhigh` e `max` quando presenti nel catalogo del profilo. Le prove dell’adattatore e della CLI Claude Code usano rispettivamente un server HTTP locale e un processo di prova. Restano valide le autorizzazioni e le quote di ciascun account.

L’alias storico `qwen38-uncensored-gufo` conserva 252.928 token in ingresso, 8.192 in uscita e 1.024 di margine. Per il ripristino, il pacchetto precedente coincide con quello in esercizio prima del rilascio.

Le prove in produzione hanno coperto 19 combinazioni di profilo e livello. Per ciascuno dei quattro profili locali due richieste aritmetiche al livello più alto hanno restituito il risultato corretto. La prima ha usato il budget automatico e la seconda ha richiesto un limite di 65.536 token. Le prove brevi verificano l’accettazione del limite. Il conteggio comprende ragionamento e risposta. La soglia interna del profilo GLM Flash Maya-XS resta di 8.192 token di ragionamento, con un margine di 512 per concludere.

Il runtime pubblicato in `133a5d4af8a2` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner sui quattro nodi SSH è rimasto invariato. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**22 dicembre 2026 · Catalogo locale, contesto e ragionamento**

Sorgenti `c02b5770aa0c`, runtime `ae778172f155`, VSIX `04f5df694864`. Il [verbale di verifica](release/evidence/yed1z-catalog-effort-2026-12-22/validation.json) distingue le prove isolate dai controlli sui server.

Questa consegna include la correzione locale `464f08bb3e30` descritta nella voce precedente. Il coordinatore e i due client usano il catalogo autorizzato per mostrare la finestra effettiva e i livelli di ragionamento di ciascun profilo. La tabella riporta i valori del catalogo previsto per il rilascio, compresi i livelli espliciti del protocollo API.

| Profilo locale | Finestra complessiva in token | Livelli |
|---|---:|---|
| DeepSeek V4.1 Flash 1214 Nixlab Obliterated | 1.048.558 | `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` |
| Qwen3.8 Gufo | 262.144 | `none`, `low`, `medium`, `xhigh` |
| Qwen4 sulla RTX 3090 | 106.496 | `none`, `low`, `high`, `xhigh` |
| GLM 5.3 Flash Abliterated | 262.144 | `none`, `low`, `high`, `max` |

L’alias storico `qwen38-uncensored-gufo` riserva 8.192 token per l’uscita e 1.024 per il margine, con 252.928 token disponibili per l’ingresso. La prova di ripristino in ambiente isolato usa il precedente pacchetto pubblicato. Il verbale distingue questo pacchetto dalla build operativa presente prima della consegna. Per un eventuale ripristino in esercizio conservare anche la configurazione dei profili associata alla build operativa.

Il runtime pubblicato in `58221a5b47c6` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner sui quattro nodi SSH è rimasto invariato. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**22 dicembre 2026 · Finestre dei modelli locali di 01-EVO-X3**

Il coordinatore usa la build operativa locale `464f08bb3e30`, basata su `8366d008` con le modifiche a gateway, catalogo e compositore presenti nel checkout. Il fascicolo operativo `2026-12-22-finestre-locali` contiene la patch, il manifest e le verifiche. La release pubblicata e le estensioni installate restano quelle precedenti. Includere queste modifiche nella prossima build. I runner SSH e i bridge restano invariati.

Qwen4 sulla RTX usa 106.496 posizioni F16. Conservare la compatibilità API dei profili da 98.304 e 106.496 e la prenotazione della finestra qualificata. Per Gufo a 262.144 il nome storico dichiara 252.928 in ingresso e 8.192 in uscita, lasciando 1.024 posizioni di margine.

Per scelta dell’operatore, sui due EVO è attivo solo **DeepSeek V4.1 Flash 1214 Nixlab Obliterated** per la famiglia Nixlab. La revisione `ee93818b` conserva la rotta e l’alias `nixlab-1214`, predefinito anche quando si omette il modello sulla porta 18561. Il profilo `wide` offre 1.048.558 posizioni utili complessive. Il confronto storico evidenzia un calo nella generazione su alcuni carichi. I pesi precedenti `31507125` sono stati rimossi da entrambi i nodi. Evitare il ripristino dei vecchi percorsi. Gufo (`qwen`) gestisce le immagini. Il cambio tra i due profili è stato verificato in entrambe le direzioni. Le misure e le verifiche sono in `~/scripts/modelli-5-nodi/solo-obliterated-20261222/` su EVO 01.

GLM 5.3 Flash Abliterated è attivo su richiesta a 262.144 posizioni. Il gateway espone solo la variante con vettore. Conservare la base archiviata e gli alias della variante. Per richieste gestite con destinazione unica oltre 500.000 caratteri, il tempo massimo di GLM è 20 minuti. L’agente RTX e Maya usano blocchi di lettura da 4.096 token e sei thread di calcolo degli esperti sui processori logici 16–25. Sul gateway il recupero dei tre valori a 261.607 token è riuscito senza riuso della cache. Qwen4 è tornato residente. Il rapporto operativo su EVO 01 è in `~/scripts/modelli-5-nodi/glm-live-20261222/REPORT.md`.

**21 dicembre 2026 · Recupero dei turni in chat**

Sorgenti `a9d20e5f6eb7`, runtime `001dac67e465`, VSIX `fadf9dbacd21`. Il [verbale di verifica](release/evidence/yed1z-turn-recovery-2026-12-21/validation.json) distingue le prove isolate dai controlli sui server.

Una scelta esplicita nella chat consente l’avvio da standby anche quando la gestione intelligente prevede alternative. L’avvio riguarda solo il modello scelto. Ogni alternativa automatica conserva i controlli sulla disponibilità dei nodi e sulla sostituzione del modello residente.

Il runner SSH gestisce la scadenza della lettura dei file durante il controllo della cartella. Se scade un controllo facoltativo, il risultato disponibile del comando resta registrato. La verifica automatica può escludere l’avvio solo se identità, destinazione e generazione coincidono, il runner è terminato e il registro conferma che nessun processo è stato autorizzato. Quando manca una conferma dell’effetto, la verifica resta aperta e il comando non viene ripetuto automaticamente.

Dopo un turno interrotto è possibile inviare una richiesta modificata come nuovo messaggio. Questa scelta conserva la conversazione precedente, le ricevute e le verifiche ancora da fare. Un turno realmente in esecuzione mantiene il blocco della modifica.

Il runtime pubblicato in `327e2f35c9db` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. I nuovi runner su quattro host SSH servono le sei destinazioni esistenti. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**21 dicembre 2026 · Catalogo dei motori locali**

Sorgenti `d77ca6124358`, runtime `f0e6d22d8e9e`, VSIX `b9aa20a972a1`. Il [verbale di verifica](release/evidence/yed1z-engine-catalog-2026-12-21/validation.json) distingue le prove isolate dai controlli sui server.

La ricerca del modello in chat e nelle impostazioni riconosce gli alias autorizzati. Per le finestre effettive si può consultare anche `/modelli`. I valori comprendono istruzioni, storia, strumenti e risposta. L'operatore può ridurre il limite di un profilo gestito. Il vincolo del motore prevale su un valore superiore osservato durante l’aggiornamento. L'encoder MiniLM usa 512 token e rimane dedicato agli embedding.

| Profili chat | Esecuzione | Contesto totale |
|---|---|---:|
| `nixlab-1214` | StrixFold, EVO 01 e 02 | 1.048.558 |
| `deepseek-q2-kirei` | Kirei, EVO 01 e 02 | 1.048.576 |
| `qwen4-evo` | EVO 01 | 1.048.576 |
| `deepseek` con visione | EVO 01 e 02 | 262.144 |
| `qwen38-uncensored-gufo` con visione | EVO 01 | 262.144 |
| Qwen4 35B | RTX 3090 | 98.304 |
| DeepSeek 1214 Maya-XS, GLM e GLM Abliterated | RTX 3090 | 131.072 |

StrixFold riserva internamente 18 posizioni. Gufo conserva i limiti storici di ingresso e uscita per Copilot. La sede è separata dai gruppi di risorse. Tutti i profili EVO prenotano entrambi i gruppi e coordinano anche i lavori multimediali. Le richieste lunghe sui profili EVO configurati possono attendere fino a 50 minuti, entro il budget del turno. I limiti dei messaggi e la capacità del modello restano misure distinte. Per la RTX conservare le finestre verificate dopo il precedente riavvio durante una prova estesa di GLM.

Il runtime pubblicato in `c046b4b0290b` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner sui quattro nodi SSH è rimasto invariato. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**21 dicembre 2026 · Profili locali sul coordinatore di 01-EVO-X3**

Alle 21.26 CET il coordinatore usava la build locale `5b6e6350d778`, ricavata da `4a1effa2a1e7` con le modifiche a limiti delle richieste e ammissione multimediale. Il pacchetto pubblicato e l’estensione installata restano quelli della consegna precedente. L’archivio operativo `2026-12-21-nixlab-1214` contiene la patch dei sorgenti, il manifest locale, le verifiche e le impronte SHA-256. Prima di un aggiornamento del servizio includere le modifiche nel candidato successivo.

Le rotte aggiuntive sono `nixlab-1214`, `deepseek-q2-kirei` e `qwen4-evo`. Le tre prenotano entrambi i gruppi Strix. Anche i lavori CPU del nodo multimediale attendono il rilascio del blocco condiviso. Gufo conserva il nome storico e le associazioni delle chiavi. Qwen4 sulla RTX usa 98.304 posizioni. Le due modalità GLM e Maya-XS rimangono a 131.072 dopo un riavvio del nodo GPU durante la prova di GLM esteso. La causa resta da accertare.

**Consegna pubblicata precedente**

**21 dicembre 2026 · Un’unica scaletta degli aggiornamenti**

Sorgenti `d63f9520ba00`, runtime `32fdbb36b3b0`, VSIX `d5bd44bd9de3`. Il [verbale di verifica](release/evidence/yed1z-step-notes-2026-12-21/validation.json) distingue le prove in ambiente isolato dai controlli sui server.

In **Passaggi** le note pubbliche e le sintesi del modello si leggono direttamente nella scaletta. La chat e le missioni usano la stessa presentazione. Gli aggiornamenti già collegati a un’azione restano accanto al relativo dettaglio. Le chat salvate usano la nuova vista senza migrazioni. Quando il modello comunica un tempo di ragionamento, la chat lo mostra in **Misure**.

Al momento della consegna il runtime pubblicato in `59a4e4125502` era attivo. Gli ingressi locali e pubblici esponevano lo stesso digest. Il runner sui quattro nodi SSH è rimasto invariato. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS Intel. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**21 dicembre 2026 · Sezioni richiudibili in chat e comandi nelle cartelle di progetto**

Sorgenti `a3f5d9d051b8`, runtime `f16fdf0302f8`, VSIX `018a3c9e16c1`. Il [verbale di verifica](release/evidence/yed1z-shell-chat-2026-12-21/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

In fondo alle sezioni principali della risposta, **Comprimi** chiude il riquadro e riporta il focus al titolo. Nelle chat aperte sulla radice di un server che consente i comandi soltanto nelle sottocartelle, Bash può lavorare in una cartella di progetto esplicita e verificata. Restano validi i vincoli del server e le approvazioni della chat.

Il commit `87dc7d67` riproduce il runtime già in uso prima della consegna. L’aggiornamento mantiene il catalogo RTX, le attese per il caricamento dei modelli locali e tutti i file della vista classica di Engine Room.

Il runtime pubblicato in `165389fb1977` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner sui quattro nodi SSH è rimasto invariato. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**21 dicembre 2026 · Trasferimenti dal coordinatore e continuità del lavoro in chat**

Sorgenti `9786eba3ae8a`, runtime `4f2e5c3a3e49`, VSIX `5e35e6be3b2e`. Il [verbale di verifica](release/evidence/yed1z-execution-2026-12-21/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

La chat può usare il trasferimento HTTPS del coordinatore quando il server abilita le origini previste. La chat mantiene aperto l’obiettivo quando riceve un invito a eseguire il trasferimento a mano e può verificare i file già presenti. Un rifiuto esplicito ferma l’operazione. Le misure del trasferimento distinguono ricezione, ripresa e verifica. L’inventario dei modelli segue le autorizzazioni della macchina. I comandi segnalano i limiti di visibilità della sandbox.

Il runtime pubblicato in `cf9a993cfff8` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il coordinatore usa lo stesso elenco di 13 origini HTTPS già autorizzate per il server GPU. Il coordinatore conserva i parziali dei trasferimenti verificabili. L’archivio locale è configurato nella cartella models del nodo, sullo stesso volume. I nuovi runner su quattro host SSH servono le sei destinazioni esistenti. Le identità e i registri dei runner sono stati preservati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**20 dicembre 2026 · Scelta del modello e ragionamento in chat**

Sorgenti `ffa5e3db2ec3`, runtime `ab4550dfc7b6`, VSIX `3d681cca833b`. Il [verbale di verifica](release/evidence/yed1z-chat-progress-2026-12-20/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

Nella webapp e in VS Code, una frase nel primo passaggio spiega la scelta del modello. Nella stessa scaletta, le sezioni richiudibili mostrano le sintesi pubbliche disponibili e le attività osservate. Il ragionamento privato del modello resta escluso dalla chat.

Il runtime pubblicato in `205a716c69ea` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**20 dicembre 2026 · Nomi delle modalità di approvazione**

Sorgenti `abc43936697e`, runtime `3360e15e54ab`, VSIX `9a8e63170ac1`. Il [verbale di verifica](release/evidence/yed1z-approval-labels-2026-12-20/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

Nella webapp e in VS Code, il menu Approvazioni e la guida mostrano **Manuale**, **Automatica** e **Full Access** senza numeri. L’ordine e i permessi restano invariati. Il selettore rimane arancione quando Full Access è attivo.

Il runtime pubblicato in `181e50cb52d8` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**20 dicembre 2026 · Livelli di approvazione**

Sorgenti `0d804e9fa25e`, runtime `4764e664088e`, VSIX `91324cf6badc`. Il [verbale di verifica](release/evidence/yed1z-permission-levels-2026-12-20/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

La webapp e l’estensione VS Code seguono gli stessi livelli di approvazione. **Manuale** richiede conferma per le azioni soggette ad approvazione. **Automatica** autorizza direttamente le operazioni previste dalle regole. **Full Access** include le operazioni già consentite in Automatica e amplia i permessi nella chat e nella cartella confermate.

Il runtime pubblicato in `cfa28dd8a807` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**20 dicembre 2026 · Full Access e attività in chat**

Sorgenti `e247d1de05f1`, runtime `ceb65f06e7f1`, VSIX `014ccbfcd50d`. Il [verbale di verifica](release/evidence/yed1z-access-activity-2026-12-20/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

In **Full Access** YED1Z verifica le autorizzazioni della chat e della cartella prima di eseguire i comandi. Il selettore arancione segnala che l’accesso è attivo. Il riepilogo evidenzia il lavoro in corso e lascia i dettagli delle autorizzazioni ai singoli passaggi.

Il runtime pubblicato in `2afb2902a34d` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Avvio simultaneo dei runner SSH**

Sorgenti `f544dbe75991`, runtime `4faf0e39777a`, VSIX invariato `a8467c9b5d77`. Il [verbale di verifica](release/evidence/yed1z-runner-journal-2026-12-19/validation.json) distingue le prove di concorrenza in ambiente isolato dalla preparazione del runner sui quattro host SSH.

Se due runner aprono insieme lo stesso registro SQLite, ciascuno attende fino a cinque secondi complessivi in caso di contesa. Il runner riprova solo le istruzioni di inizializzazione. Comandi, download e operazioni Git conservano le precedenti regole di esecuzione e registrazione.

Il runtime pubblicato in `7326eaea283e` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. I quattro host SSH usano il nuovo runner per tutte e sei le destinazioni. Le configurazioni dei nodi e le generazioni dei registri sono rimaste invariate. La CI ha superato i controlli su Linux, Windows e macOS. Il VSIX è lo stesso della versione precedente ed è stato verificato file per file sui cinque server.

**19 dicembre 2026 · Terminale, chat e Full Access**

Sorgenti `6f2fa49da6b9`, runtime `549730cd6728`, VSIX `a8467c9b5d77`. Il [verbale di verifica](release/evidence/yed1z-terminal-chat-2026-12-19/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

Il **Terminale** segue la macchina selezionata. Su **Questo PC** o sul server verificato della finestra VS Code si apre il terminale nativo. Sul sito e per le altre macchine usi il terminale di YED1Z. La chat mostra subito il messaggio inviato e aggiorna la risposta durante la generazione. Il selettore arancione segnala **Full Access**. Restano validi i vincoli di autorizzazione della chat e della cartella confermate.

Il runtime pubblicato in `0770fa876b44` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Explorer per macchina selezionata**

Sorgenti `3b8d8a549913`, runtime `31502d5451b7`, VSIX `2a6a3722c6db`. Il [verbale di verifica](release/evidence/yed1z-explorer-target-2026-12-19/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

Sul sito e nell’estensione VS Code, **Esplora file** segue la macchina selezionata in YED1Z. Quando cambi macchina, la navigazione passa alla cartella di lavoro della nuova destinazione.

Il runtime pubblicato in `ffb8f5af715d` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Allegati in chat**

Sorgenti `81a65426769c`, runtime `5dcfbc38b2b6`, VSIX `681f38c26cdd`. Il [verbale di verifica](release/evidence/yed1z-chat-attachments-2026-12-19/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

Sul sito e nell’estensione VS Code la bozza della chat conserva gli allegati. Prima di inviare il messaggio puoi aprire i file per controllarne il contenuto. Nel selettore, la scheda **Modelli** mostra il catalogo senza ripetere l’avviso sulla gestione del modello occupato.

Il runtime pubblicato in `b49deab199bd` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Full Access fino a revoca**

Sorgenti `99e34d8eb064`, runtime `295ec5bf60ee`, VSIX `35a670251320`. Il [verbale di verifica](release/evidence/yed1z-full-access-always-2026-12-19/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

**Manuale** resta la scelta iniziale. Il menu della durata di Full Access propone un’ora e aggiunge **Sempre** dopo le 24 ore. Solo la selezione esplicita di Sempre confermata dall’amministratore genera una concessione senza scadenza per quella chat e quella cartella. Il coordinatore la conserva anche dopo un riavvio e ricontrolla i permessi a ogni azione. **Revoca** o **Manuale** disattivano la concessione per le azioni successive. Le autorizzazioni temporanee esistenti conservano la scadenza.

Il runtime pubblicato in `d540645fc570` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Windows e macOS. Su Linux la prima esecuzione ha visto quattro delle cinque approvazioni attese nel test dei download SSH simulati. La verifica è passata ripetendola sullo stesso commit. Anche tre prove locali mirate sono passate. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Modalità di approvazione**

Sorgenti `609a4ffb8118`, runtime `368b05508822`, VSIX `5b631f9f5ed2`. Il [verbale di verifica](release/evidence/yed1z-full-access-2026-12-19/validation.json) distingue le prove in ambiente isolato dai controlli in sola lettura sui quattro host SSH.

**Manuale** resta la scelta iniziale. **Automatica** conserva le regole del singolo dispositivo. Gli amministratori possono attivare **Full Access** per una propria chat e la cartella confermata. La concessione ha una scadenza, è revocabile durante il turno e viene verificata sul coordinatore. In VS Code i comandi locali girano con i permessi dell’utente. Le azioni già avviate non vengono annullate.

Nell’estensione **Esplora file** seleziona la pagina informativa e apre Explorer di VS Code. Se le due viste condividono la barra principale, si alternano. Il sito mantiene il proprio albero. Il popup dei dettagli della conversazione dispone etichette e valori su righe separate negli spazi stretti.

Il runtime pubblicato in `8a5da3c37b80` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il runner e le configurazioni sui quattro nodi SSH sono rimasti invariati. La CI ha superato i controlli su Linux, Windows e macOS. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Esplora file per ruolo**

Sorgenti `de2e7b2018f7`, runtime `4cb1279a4ee5`, VSIX `a7657dbc0a3e`. Il [verbale di verifica](release/evidence/yed1z-admin-explorer-2026-12-19/validation.json) distingue le prove in ambiente isolato dai controlli sui quattro host SSH.

In **Esplora file** gli amministratori possono sfogliare in sola lettura anche le cartelle protette nella radice autorizzata. I testi e le immagini consentiti nelle cartelle di build e dipendenze hanno l’anteprima. Per i file riservati e gli archivi privati sono visibili solo nomi e metadati. Restano esclusi lo stato del runner, i percorsi fuori dalla radice e le cartelle senza permessi di sistema. I collegamenti simbolici non vengono seguiti.

Gli operatori conservano i lucchetti. Il coordinatore verifica il ruolo a ogni richiesta. VS Code mantiene il proprio Explorer nativo. Approvazioni, strumenti degli agenti, terminali e selezione delle cartelle di lavoro conservano le regole precedenti.

La prova di riavvio del coordinatore attende l’approvazione del download e la registrazione dei primi byte nel journal prima di simulare l’arresto. La prova passa anche con un ritardo di avvio simulato di 11 secondi. Il runtime e il VSIX sono identici a quelli installati.

Il runtime pubblicato in `c181331d715d` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. I quattro nodi SSH usano il runner con `admin-explorer-read-v1`. I controlli CI su Linux, Windows e macOS sono superati. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Scelta del modello e scaletta unica**

Sorgenti `f725c77b0295`, runtime `394ccc5e301c`, VSIX `0d8d7090ce90`. Il [verbale di verifica](release/evidence/yed1z-intelligent-2026-12-19/validation.json) distingue i test automatici, le prove con provider simulati e i controlli in sola lettura sui quattro host SSH.

In Automatico il coordinatore valuta la richiesta e il catalogo autorizzato. La gestione intelligente parte da **Bilanciato**, con risparmio delle quote cloud, riserva personale del 10% e rivalutazione dopo 30 secondi. Una soglia amministrativa più alta resta vincolante. Il profilo personale si configura in **Impostazioni app → Orchestrazione**. Il selettore applica le scelte alla chat oppure al solo turno successivo. Restano disponibili le regole esplicite di attesa, account e alternative.

**Passaggi** riunisce le attività e mostra le attese, il cambio di modello e il recupero dei tentativi. Il coordinatore può proseguire da ricevute confermate con un modello autorizzato. Le operazioni dall’esito incerto restano da verificare. Una risposta già parzialmente trasmessa e un profilo vincolato richiedono la ripresa esplicita per il cambio di modello.

Il runtime pubblicato in `f093cfe48cc9` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. La CI ha superato le verifiche Linux, macOS e Windows. Sui quattro nodi SSH il runner e le configurazioni restano invariati. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Percorsi verificati e ripresa con un altro modello**

Sorgenti `cd0e0c011895`, runtime `bd7a140bb898`, VSIX `a27975dc7425`. Il [verbale di verifica](release/evidence/yed1z-links-resume-2026-12-19/validation.json) distingue i test automatici, le prove interattive con modelli simulati e i controlli in sola lettura su quattro host SSH.

I link abbreviati verificano il percorso completo prima di offrire una scelta. Per le cartelle di output protette il nuovo runner espone `chat-destination-v1` per verificare i metadati. VS Code seleziona un eseguibile senza avviarlo. Nel sito si vedono la cartella e il percorso verificato.

Dopo una quota esaurita si può usare **Riprendi con altro modello**. La scelta vale per il turno corrente. Il coordinatore verifica l’accesso e il workspace prima di proseguire con le ricevute già registrate. Restano le protezioni per le operazioni dall’esito incerto.

Il runtime pubblicato in `5732f204c023` è attivo. Gli ingressi locali e pubblici espongono lo stesso digest. Il controllo dei percorsi è attivo sui quattro nodi SSH. Sui cinque server è registrata una copia dell’estensione, verificata file per file. Le finestre già aperte possono richiedere **Developer: Reload Window**.

**19 dicembre 2026 · Continuità del lavoro e attività parallele**

Candidato su `feat/continuous-work`, base `c9a525cad3d0`. La scaletta nel web e in VS Code separa attività in corso e cronologia mantenendo i numeri. **Stato**, le integrazioni esplicite della coda e le approvazioni personali seguono il lavoro già autorizzato. Il coordinatore distingue ricevute ed esito della consegna. Per ambiti e limiti vedi [Lavori lunghi](docs/TOOL-CALLING.md) e [invarianti](docs/PRODUCT-INVARIANTS.md).

Le prove di guasto usano un coordinatore e un runner Linux isolati. La capacità `workspace-download-resume-v1` richiede attivazione sui due lati, registro privato sul volume dati e SHA-256 previsto. Lasciare concludere i lavori preesistenti prima dell’attivazione. Controllare compatibilità del registro, generazione, spazio e impronta con un piccolo trasferimento autorizzato. Preservare il registro in caso di rollback. Il manifest di produzione precedente documenta esclusivamente la propria revisione.

**19 dicembre 2026 · Download di più file**

Per i download SSH indipendenti in chat, le conferme arrivano prima di occupare i due posti di trasferimento. In webapp e VS Code si possono esaminare insieme le proposte con SHA-256. Ogni decisione resta legata al singolo file. Il runner riprende le risposte HTTP interrotte nella stessa esecuzione quando può verificare i byte già ricevuti. [Esecuzione degli strumenti](docs/TOOL-CALLING.md)

Il candidato `c96ff7893f75` dai sorgenti `2882444be04f` ha superato 2169 test e 80 verifiche in Chromium. Il VSIX è stato verificato in un profilo isolato di VS Code per Linux. Il verbale distingue la verifica del nuovo runner SSH dalle prove di installazione. [Verbale](release/evidence/yed1z-transfers-2026-12-19/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**18 dicembre 2026 · Consegne verificate e quote cloud**

Quando le stesse operazioni smettono di produrre risultati, il coordinatore invita il modello a cambiare strategia con gli strumenti ancora disponibili. Prima di accettare una consegna parziale confronta gli elementi richiesti con le ricevute. Su un runner compatibile inspect_file verifica dimensione e SHA-256 nel server di esecuzione. [Esecuzione degli strumenti](docs/TOOL-CALLING.md)

Accanto al modello cloud compare il consumo disponibile per l’account selezionato. Il dettaglio distingue le finestre condivise, il rinnovo e i valori non disponibili.

Il candidato `6719465160fa` dai sorgenti `52fd2e95edbf` ha superato 2149 test e 80 verifiche in Chromium. Il VSIX è stato verificato in un profilo isolato di VS Code per Linux. Il verbale distingue la verifica del nuovo runner SSH dalle prove di installazione. [Verbale](release/evidence/yed1z-objectives-2026-12-18/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `6719465160fa` è attivo sul coordinatore. Il pacchetto pubblicato e installato su Server-Prod-GPU è stato verificato file per file. Il runtime Node di VS Code Server ha raggiunto il portale. Sul nodo GPU il runner ha gestito due scritture su file distinti con approvazioni simultanee. Le ricevute e i contenuti sono stati verificati e inspect_file ha confermato entrambi gli hash. Per le finestre già aperte basta **Developer: Reload Window**.

**18 dicembre 2026 · Strumenti in parallelo e aggiornamenti VS Code**

Il coordinatore avvia insieme le azioni indipendenti e attende le ricevute prima di usare i risultati. Le consultazioni di gruppo distribuiscono analisi, proposte e verifiche agli assistenti autorizzati. Le letture in VS Code possono sovrapporsi quando entrambi gli host supportano il nuovo protocollo. [Esecuzione degli strumenti](docs/TOOL-CALLING.md)

Dopo la prima installazione di questo VSIX, il comando **YED1Z: Cerca e installa aggiornamenti** permette di controllare il rilascio anche manualmente. Il controllo automatico rispetta le preferenze di VS Code. [Dettagli](vscode/README.md)

Il candidato `9ccca6d62263` dai sorgenti `fa2814e36ac3` ha superato 2129 test e 80 verifiche in Chromium. Il VSIX è stato verificato in un profilo isolato di VS Code per Linux. Il verbale distingue la verifica del nuovo runner SSH dalle prove di installazione. [Verbale](release/evidence/yed1z-parallel-2026-12-18/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `9ccca6d62263` era attivo sul coordinatore. Il pacchetto pubblicato e installato su Server-Prod-GPU è stato verificato file per file. Il runtime Node di VS Code Server ha raggiunto il portale. Sul nodo GPU il runner ha gestito due scritture su file distinti con approvazioni simultanee. Entrambe le ricevute e i contenuti sono stati verificati. Per le finestre già aperte basta **Developer: Reload Window**.

**18 dicembre 2026 · Continuità della chat e dei download**

Dopo un’operazione dall’esito incerto puoi inviare una nuova richiesta o scegliere **Chiudi turno**. La ricevuta resta nella conversazione e **Verifica esito** permette di completare il controllo in seguito. Le scritture incompatibili restano protette. I download mostrano l’avanzamento nel dettaglio dell’azione. Gli operatori possono configurare una cartella per i modelli su ciascuna macchina. La chat può consultare assistenti autorizzati per attività indipendenti e leggere estratti mirati da sorgenti di grandi dimensioni.

Il candidato `a9653d801079` dai sorgenti `44b15ee38cb6` ha superato 2097 test e 80 verifiche in Chromium. Il VSIX è stato verificato in un profilo isolato di VS Code per Linux. Il verbale distingue la verifica del nuovo runner SSH dalle prove di installazione. [Verbale](release/evidence/yed1z-continuity-2026-12-18/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `a9653d801079` era attivo sul coordinatore. Il pacchetto pubblicato e installato su Server-Prod-GPU è stato verificato file per file. Il runtime Node di VS Code Server ha raggiunto il portale. Sul nodo GPU il runner ha confermato che il download interrotto non aveva pubblicato il file. La chat è di nuovo disponibile. Due download di prova simultanei hanno superato la verifica SHA-256. Per le finestre già aperte basta **Developer: Reload Window**.

**18 dicembre 2026 · Accesso a YED1Z in VS Code**

L’estensione apre il portale condiviso su `https://yed1z.ai`. **Accedi a yed1z.ai** chiede soltanto la chiave personale se manca o se è scaduta. Chi ha già scelto un altro gateway mantiene la configurazione. Se il vecchio indirizzo locale non risponde da Remote SSH, lo stesso pulsante consente di passare al portale senza trasferire chiavi tra indirizzi. **Configura connessione** conserva l’accesso agli altri gateway.

Il candidato `46571045c129` dai sorgenti `7e3f619f191d` ha superato 2069 test e 80 verifiche in Chromium. In VS Code per Linux sono stati verificati primo accesso, recupero da gateway irraggiungibile, annullamento, connessione personalizzata e riapertura. [Verbale](release/evidence/yed1z-portal-2026-12-18/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `46571045c129` era attivo sul coordinatore. Il pacchetto pubblicato e installato su Server-Prod-GPU è stato verificato file per file. Il runtime Node di VS Code Server ha raggiunto il portale. Per le finestre già aperte basta **Developer: Reload Window**.

**18 dicembre 2026 · Cartella, approvazioni e download su Remote SSH**

Il candidato `ce520b3ff7a8` dai sorgenti `61c873c086ec` ha superato 2065 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-gpu-workspace-2026-12-18/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In Remote SSH le nuove chat possono usare la cartella attiva verificata. Le chat esistenti conservano la propria destinazione. Il runner aggiornato distingue le approvazioni scadute e riceve i file generati. Per le origini abilitate, `download_file` scarica direttamente nella sottocartella scelta. Sul server GPU il candidato ha creato e riletto un file, esportato un PNG di prova e scaricato un JSON pubblico con revisione fissata. I dati temporanei sono stati rimossi. [Dettagli operativi](docs/TOOL-CALLING.md)

Il runtime `ce520b3ff7a8` era attivo sul coordinatore. Server-Prod-GPU usa il runner aggiornato sulle due radici esistenti, con lo stesso journal. Il VSIX in GitHub corrisponde ai 29 file installati sul VS Code Server del nodo GPU. Una finestra Linux isolata ha avviato e ricaricato il pacchetto recuperato da quel nodo. Quattro prove HTTP con modello simulato hanno scaricato un file reale sul server via SSH, in modalità manuale e automatica. Per una finestra Remote SSH già aperta serve **Developer: Reload Window**.

**17 dicembre 2026 · Chat e codice · Studio creativo**

Il candidato `a288937a8714` dai sorgenti `bfce2083240e` ha superato 2047 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-creative-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il selettore, il catalogo, /status e /studio condividono le sezioni **Chat e codice** e **Studio creativo**. La ricerca combina macchina, modello e capacità. In Modelli e strumenti, **Strumenti** e **Integrazioni MCP** hanno pagine dedicate. Il controllo sul registro autorizzato di EVO02 ha classificato sei generatori. Le prove interattive usano dati isolati.

Il runtime `a288937a8714` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato i gruppi nel selettore e nel catalogo, la pagina MCP e la selezione dei file in Explorer nativo. Il runner SSH è rimasto invariato. Il confronto con il backup conferma che la missione già interrotta è rimasta intatta.

**17 dicembre 2026 · Catalogo dei modelli e strumenti nelle impostazioni**

Il candidato `59da36daa11d` dai sorgenti `8801a601c960` ha superato 2041 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-settings-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In Impostazioni app, Modelli e strumenti raccoglie account, catalogo per macchina e funzione, strumenti della chat e MCP. Le prove usano un registro temporaneo e dati isolati su web ed estensione. Il catalogo elenca le funzioni del coordinatore. La chat applica le autorizzazioni del turno.

Il runtime `59da36daa11d` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato il catalogo, gli strumenti, le conversazioni e la selezione dei file in Explorer nativo. Il runner SSH è rimasto invariato.

**17 dicembre 2026 · Audit dei percorsi e della selezione dei file**

Il candidato `b0a3210d97b2` dai sorgenti `d344f46f9ae1` ha superato 2035 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-links-audit-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il collaudo comprende percorsi Windows, cartelle con molti progetti e il caso di un file appena creato mentre il sito carica ancora l’albero. In VS Code verifica l’apertura e la selezione nella finestra dell’editor. I risultati in ambiente isolato e quelli del servizio attivo sono registrati separatamente.

Il runtime `b0a3210d97b2` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato le conversazioni e la selezione dei file in Explorer nativo. Il runner SSH è rimasto invariato.

**17 dicembre 2026 · Collegamenti abbreviati ed Explorer nativo**

Il candidato `f42380a33eaa` dai sorgenti `06b1adf98335` ha superato 2027 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-native-links-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

I collegamenti in chat aprono Esplora file sul sito e l’editor con Explorer nativo nell’estensione. Le prove includono percorsi abbreviati in una cartella con più progetti. I risultati in ambiente isolato e quelli del servizio attivo sono registrati separatamente.

Il runtime `f42380a33eaa` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato le conversazioni e la selezione dei file in Explorer nativo. Il runner SSH è rimasto invariato.

**17 dicembre 2026 · Contesto Gemini e visualizzazione dei file**

Il candidato `cc867073d097` dai sorgenti `6ed345f16e49` ha superato 2023 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-file-viewer-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il verbale distingue le verifiche del contesto di Gemini dalle prove di apertura dei file dalla chat in Chromium e nel pannello di VS Code. I risultati in ambiente isolato e quelli del servizio attivo sono registrati separatamente.

Il runtime `cc867073d097` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato le conversazioni e il visualizzatore di file. Il runner SSH è rimasto invariato.

**17 dicembre 2026 · Audit di continuità fra chat, modelli e workspace**

Il candidato `e7b020b2ff0e` dai sorgenti `76faa649f5bd` ha superato 2014 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-client-audit-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il verbale documenta le prove di continuità della chat, la verifica del catalogo e i controlli su webapp ed estensione. I risultati delle simulazioni e quelli del servizio attivo sono registrati separatamente.

Il runtime `e7b020b2ff0e` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato le conversazioni e la ricerca nel catalogo di /studio. Il runner SSH è rimasto invariato.

**17 dicembre 2026 · Client Windows e modelli locali su Linux**

Il candidato `198e2c3df007` dai sorgenti `b53b7b1e24f7` ha superato 2008 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-windows-linux-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

La scelta dei modelli è distinta dalla macchina che ospita i file. Il verbale separa i controlli in ambiente isolato dalle prove sul servizio attivo.

Il runtime `198e2c3df007` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato le conversazioni e il filtro dei modelli in /studio. Il runner SSH è rimasto invariato.

**17 dicembre 2026 · Catalogo e produzione di giochi in chat**

Il candidato `8d4a5c65a524` dai sorgenti `fb31c223982f` ha superato 1999 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-studio-2026-12-17/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il catalogo usa le autorizzazioni della conversazione. Il verbale distingue le prove del codice, le verifiche di interfaccia su profili isolati e le limitazioni dei componenti esterni.

Il runtime `8d4a5c65a524` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Dopo l’installazione, una finestra di prova di VS Code su Linux ha ricaricato i file della nuova estensione e verificato la visualizzazione delle conversazioni. Il runner SSH è rimasto invariato.

**16 dicembre 2026 · Apertura diretta dei file dalla chat**

Il candidato `210aaff3ac97` dai sorgenti `dfaf81d3cba9` ha superato 1985 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-instant-files-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Seleziona un collegamento in chat per aprire il file in Esplora file sul sito o in VS Code nell’estensione. Se il percorso è noto o la ricerca trova un solo file accessibile, il file si apre senza chiedere conferma. La verifica della cartella e dei permessi resta attiva anche sulle conversazioni precedenti.

Il runtime `210aaff3ac97` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato. Dopo l’installazione, VS Code su Linux ha aperto il testo alla riga 2 e alla colonna 3 e visualizzato un PNG sia per la cartella locale sia per un server esterno di prova.

I test automatici hanno verificato l’incollaggio nelle bozze su web e VS Code e nella modifica dei messaggi. Una prova HTTP ha controllato l’ordine dei tre allegati dopo due operazioni di incolla. I controlli delle anteprime e delle schede Git in Chromium e VS Code usano repository temporanei e risposte simulate. Dopo la pubblicazione, una finestra di prova di VS Code ha ricaricato il pacchetto installato e verificato la ripresa di un turno lungo, il filtro e il riuso dell’elenco Git di Questo PC anche dopo 62 secondi.

In VS Code su Linux, con il pacchetto installato, entrambi i PNG nelle sottocartelle di prova si sono aperti senza conferma. Le prove riguardano sia Questo PC sia un server di prova, con la cartella citata nel messaggio e con il solo nome da cercare. La bozza è rimasta intatta.

**16 dicembre 2026 · Collegamenti ai file nelle sottocartelle**

Il candidato `32b38f1d2905` dai sorgenti `c3a599ff775d` ha superato 1979 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-file-destinations-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In chat puoi aprire un file anche quando la risposta cita solo il nome e il percorso si trova in una sottocartella del progetto. Sul sito usi **Esplora file** e nell’estensione usi VS Code. Con più corrispondenze o una ricerca incompleta scegli il percorso. Su Questo PC il collegamento a un eseguibile lo seleziona nel gestore file senza avviarlo. Per una cartella di compilazione protetta sul server, Esplora file mostra la cartella e permette di copiare il percorso indicato nella chat.

Il runtime `32b38f1d2905` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato. Dopo l’installazione, VS Code su Linux ha aperto il testo alla riga 2 e alla colonna 3 e visualizzato un PNG sia per la cartella locale sia per un server esterno di prova.

I test automatici hanno verificato l’incollaggio nelle bozze su web e VS Code e nella modifica dei messaggi. Una prova HTTP ha controllato l’ordine dei tre allegati dopo due operazioni di incolla. I controlli delle anteprime e delle schede Git in Chromium e VS Code usano repository temporanei e risposte simulate. Dopo la pubblicazione, una finestra di prova di VS Code ha ricaricato il pacchetto installato e verificato la ripresa di un turno lungo, il filtro e il riuso dell’elenco Git di Questo PC anche dopo 62 secondi.

Con i file del VSIX installato, VS Code su Linux ha aperto anche i due PNG nelle sottocartelle dello scenario segnalato. Le prove riguardano sia Questo PC sia un server di prova, con la cartella citata nel messaggio e con il solo nome da cercare. La bozza è rimasta intatta.

**16 dicembre 2026 · Percorsi in chat, immagini incollate e schede Git**

Il candidato `972a12657a44` dai sorgenti `faf5785cb0bf` ha superato 1976 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-links-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In chat puoi aprire i collegamenti web e selezionare un percorso per vedere il file in VS Code o, sul sito, in **Esplora file**. Incolla una o più immagini nel messaggio o durante la modifica per aggiungerle agli allegati. In **Git** il passaggio del mouse evidenzia la scheda del repository e lascia invariato il riquadro dei dettagli.

Il runtime `972a12657a44` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato. Dopo l’installazione, VS Code su Linux ha aperto il testo alla riga 2 e alla colonna 3 e visualizzato un PNG sia per la cartella locale sia per un server esterno di prova.

I test automatici hanno verificato l’incollaggio nelle bozze su web e VS Code e nella modifica dei messaggi. Una prova HTTP ha controllato l’ordine dei tre allegati dopo due operazioni di incolla. I controlli delle anteprime e delle schede Git in Chromium e VS Code usano repository temporanei e risposte simulate. Dopo la pubblicazione, una finestra di prova di VS Code ha ricaricato il pacchetto installato e verificato la ripresa di un turno lungo, il filtro e il riuso dell’elenco Git di Questo PC anche dopo 62 secondi.

**16 dicembre 2026 · Anteprime nei file interessati e schede Git**

Il candidato `8f0d7e7bf4f8` dai sorgenti `1ad5b512743f` ha superato 1968 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-file-previews-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Apri **File interessati** e seleziona un’immagine, un video o un modello 3D esportato per vedere l’anteprima disponibile. I file di testo mantengono il confronto delle modifiche. In **Git** ogni repository ha una scheda con il nome in alto e i dettagli in un riquadro sotto.

Il runtime `8f0d7e7bf4f8` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

Prima della pubblicazione, Chromium a 360 e 1366 pixel ha verificato le anteprime PNG e MP4 in **File interessati**. VS Code su Linux ha verificato PNG e GLB. Entrambi hanno controllato le anteprime dopo il ricaricamento e le schede Git. Le prove usano repository temporanei e risposte simulate. Dopo la pubblicazione, una finestra di prova di VS Code ha ricaricato il pacchetto installato e verificato la ripresa di un turno lungo, il filtro e il riuso dell’elenco Git di Questo PC anche dopo 62 secondi.

**16 dicembre 2026 · Esito del turno e Git pronto all’apertura**

Il candidato `daf95b289361` dai sorgenti `867360287f88` ha superato 1961 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-turn-status-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Se il turno termina con una risposta ma alcuni tentativi falliscono, **Attività** indica **Turno completato con avvisi**. Il filtro mostra i tentativi e permette di tornare a tutti i passaggi senza ripetere le chiamate. Sul server selezionato e sul PC locale, Git riusa l’elenco dei repository caricato all’apertura. **Aggiorna repository** avvia una nuova scansione.

Il runtime `daf95b289361` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

Prima della pubblicazione, Chromium a 360 e 1366 pixel e VS Code su Linux hanno verificato il filtro dei tentativi prima e dopo il ricaricamento e il riuso della scansione Git. Le prove usano repository temporanei e risposte simulate. Dopo la pubblicazione, una finestra di prova di VS Code ha ricaricato il pacchetto installato e verificato la ripresa di un turno lungo, il filtro e il riuso dell’elenco Git di Questo PC anche dopo 62 secondi.

**16 dicembre 2026 · Anteprime e salvataggio nel progetto**

Il candidato `d90790a06d98` dai sorgenti `013d87db23f0` ha superato 1954 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-media-placement-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Aprendo il passaggio appaiono direttamente le anteprime disponibili. Per le vecchie risposte con una conclusione esplicita, la chat mostra solo la conclusione sotto la scaletta. Il modello può indicare il percorso di un nuovo file del progetto durante la generazione. La scrittura rispetta le approvazioni della chat e produce una ricevuta separata. In VS Code il comando **Salva** consente di scegliere la destinazione. Consulta la [guida alle chiamate e alla ripresa](docs/TOOL-CALLING.md).

Il runtime `d90790a06d98` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

Chromium a 360 e 1366 pixel ha verificato anteprime PNG, GLB e MP4 e il salvataggio con approvazioni manuali e automatiche. VS Code su Linux ha verificato il selettore di destinazione e il contenuto del PNG. Il pacchetto installato è stato ricaricato in una finestra di prova.

In una prova separata Qwen 3.8 locale ha letto il percorso della schermata iniziale dal file Godot e ha fatto salvare il PNG in un progetto temporaneo. Il generatore era simulato. La prova ha verificato il percorso e i byte del file.

**16 dicembre 2026 · Un solo flusso per attività e risposta**

Il candidato `cd05d9b9bca4` dai sorgenti `347e5b71c055` ha superato 1946 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-turn-flow-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Le note accompagnano le azioni nei passaggi. Aprendo una generazione si trovano anteprima, comandi e ricevuta. La conclusione resta separata e l’indicatore di contesto distingue il budget di ingresso dalla riserva per la risposta. Consulta la [guida alle chiamate e alla ripresa](docs/TOOL-CALLING.md).

Il runtime `cd05d9b9bca4` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In Chromium a 360 e 1366 pixel il collaudo ha verificato l’ordine dei passaggi, la risposta separata e la riapertura di immagini e mesh storiche. Le prove usano risposte native e un generatore simulati in un ambiente isolato. Il pacchetto installato è stato ricaricato in una finestra di prova di VS Code su Linux.

In due prove separate Qwen 3.8 locale ha letto due file temporanei con e senza aggiornamenti del modello. In entrambe la chat ha mostrato una descrizione per ogni passaggio e conservato come risposta solo il numero richiesto. Il controllo della presentazione di questi due turni ha usato il client condiviso in JSDOM.

**16 dicembre 2026 · Continuità dei lavori locali e strumenti per la chat**

Il candidato `dc0eb57524bd` dai sorgenti `e074abd625a7` ha superato 1938 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-tool-continuity-2026-12-16/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

La chat recupera le proposte troncate e consente di consultare altri modelli ed esportare file generati. Consulta la [guida alle chiamate e alla ripresa](docs/TOOL-CALLING.md).

Il runtime `dc0eb57524bd` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

Qwen 3.8 locale ha creato in progetti temporanei un gioco Godot con tre file e due versioni HTML. Godot 4.5.1 su Linux ha raggiunto 5 punti dopo cinque pressioni simulate. In una prova HTML e in quella Godot una generazione è stata troncata intenzionalmente. Ogni file del gioco Godot è stato scritto una sola volta. Le versioni HTML hanno risposto ai clic in Chromium a 360 e 1366 pixel. I test su altri provider usano fixture isolate.

**15 dicembre 2026 · Asset di gioco e catalogo modelli nella chat**

Il candidato `c9d0079c5289` dai sorgenti `bd2e2c19126c` ha superato 1898 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-media-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Multimediali locali** si trova nel selettore della chat. Il coordinatore espone ai modelli il catalogo autorizzato e coordina la coda con Dual Strix. Per le prove su hardware, i limiti e le istruzioni di ripristino consulta il [rapporto multimediale](docs/MEDIA-LOCALE.md).

Il runtime `c9d0079c5289` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In Chromium a 1366 e 360 pixel e in VS Code su Linux ho verificato il caricamento su sfondo opaco, l’apertura di Git prima della chat e la visualizzazione di immagini. Il test di VS Code ha aperto sia un server configurato sia Questo PC con cartelle temporanee. Le prove della chat hanno usato un coordinatore isolato con modelli simulati.

**15 dicembre 2026 · Git senza chat, anteprime e attesa del modello**

Il candidato `5223331a6278` dai sorgenti `0811757a65c9` ha superato 1855 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-git-preview-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

La sezione **Git** si apre direttamente sulla macchina scelta. In **Esplora file** puoi adattare le immagini alla finestra o vederle al 100%. Durante il caricamento l’indicatore al centro copre l’interfaccia. Per un modello specifico la prima scelta predefinita è **Attendi il modello**. **Account diverso** resta disponibile e le preferenze esplicite vengono conservate.

Il runtime `5223331a6278` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In Chromium a 1366 e 360 pixel e in VS Code su Linux ho verificato il caricamento su sfondo opaco, l’apertura di Git prima della chat e la visualizzazione di immagini. Il test di VS Code ha aperto sia un server configurato sia Questo PC con cartelle temporanee. Le prove della chat hanno usato un coordinatore isolato con modelli simulati.

**15 dicembre 2026 · Caricamento del server, Esplora file e chat**

Il candidato `029c3bf30442` dai sorgenti `891a4d1f5b39` ha superato 1846 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-workbench-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Selezionando una macchina, YED1Z prepara le conversazioni, la cartella iniziale e i repository Git e apre o riprende la sessione del terminale quando il profilo lo consente. Da **Esplora file** puoi usare la griglia centrale per navigare tra le cartelle e aprire i file.

Il runtime `029c3bf30442` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In Chromium a 1366 e 360 pixel e in VS Code su Linux, il collaudo ha rilevato la cartella iniziale, la ricerca Git su più pagine e il terminale già in funzione prima di aprire le sezioni. La navigazione ha conservato la bozza, la risposta e la stessa sessione di terminale. Le prove hanno usato cartelle temporanee e un coordinatore isolato.

**15 dicembre 2026 · Quote di Claude Code e Antigravity in /status**

Il candidato `01ff3cfde3fc` dai sorgenti `7e06fbae9084` ha superato 1838 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-provider-usage-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Scrivi `/status` per vedere le quote degli account accessibili. Il pannello mostra la percentuale residua per ciascuna finestra osservata e la data di rinnovo quando fornita. Le finestre di Antigravity sono distinte per gruppo di modelli.

Il runtime `01ff3cfde3fc` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In Chromium a 1366 e 360 pixel e in VS Code su Linux, le prove con dati simulati hanno verificato due finestre di Claude Code e quattro di Antigravity anche dopo il ricaricamento. I filtri separano cloud e modelli locali. Le prove hanno mantenuto esclusi gli account rimossi. In una prova separata con i profili autorizzati, Chromium ha mostrato le sei finestre restituite dalle CLI e le barre della quota residua hanno coinciso con i valori dell’API a entrambe le larghezze.

**15 dicembre 2026 · Ripresa dopo risposte non valide, Esplora file e Git**

Il candidato `2a094ce90d95` dai sorgenti `dbcc24e14eb1` ha superato 1833 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-recovery-nav-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Se il modello restituisce una proposta malformata dopo la ripresa, il coordinatore gli chiede di correggere il formato usando le ricevute già disponibili. I tentativi sono limitati. Verificare sempre gli esiti incerti prima di proseguire.

Il pannello principale segue l’attività selezionata. Esplora file lascia spazio alla consultazione della cartella, Git cerca anche i repository annidati nelle cartelle autorizzate e tornando alla chat si ritrovano la bozza e la risposta.

Il runtime `2a094ce90d95` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Anche il runner SSH del server gestito è stato aggiornato.

Il collaudo con risposte simulate ha verificato la ripresa, due correzioni consecutive del formato e 130 ricevute distinte senza ripetere la scrittura iniziale. Il cambio tra Esplora file, Git, Terminale e Chat ha mantenuto la bozza e la risposta sia in Chromium a 1366 e 360 pixel sia in VS Code su Linux. Le verifiche sul servizio in uso sono riportate nel verbale.

**15 dicembre 2026 · Turni di chat fino a sette giorni**

Il candidato `4eb6085cdac1` dai sorgenti `92afc1e0158d` ha superato 1823 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-long-chat-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Ogni nuovo turno delle chat esistenti e delle nuove chat dispone per impostazione predefinita di sette giorni, 32.768 chiamate al modello e 67.108.864 token di output complessivi. Il comando `/status` mostra i limiti della chat. Restano validi i limiti personalizzati della squadra e i budget separati delle missioni.

Per un turno interrotto con i vecchi limiti scegli «Riprendi turno». I consumi, i passaggi e le ricevute restano nel turno. Le attività ferme attendono una scelta esplicita. Le quote dei provider e i controlli sulle operazioni senza progressi possono concludere il turno prima di raggiungere i limiti.

Il runtime `4eb6085cdac1` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In VS Code su Linux il coordinatore ha impostato i timer di sette giorni sia all’avvio sia alla ripresa. Dopo l’interruzione simulata alla 128ª azione sono rimaste 130 ricevute distinte e una sola risposta finale. In Chromium a 1366 e 360 pixel la prova ha verificato il budget anche nei turni successivi della stessa chat. In entrambe le interfacce /status ha mostrato i limiti anche dopo il ricaricamento. Le prove hanno usato dati e risposte simulate e hanno verificato i timer senza attendere sette giorni.

**15 dicembre 2026 · Ripresa del turno interrotto**

Il candidato `35f9fd7a512e` dai sorgenti `491dd4597383` ha superato 1811 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-resume-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Se si interrompe l’ultimo turno, «Riprendi turno» continua il lavoro nello stesso messaggio e nello stesso task. Puoi riaprire i passaggi, le ricevute e le risposte parziali anche dopo aver ricaricato la chat. «Chiudi turno» conserva la cronologia e libera la chat senza ripetere le azioni. La bozza resta separata.

La ripresa ricostruisce il contesto dai risultati salvati. Lo stato interno del modello non è recuperabile. Prima di procedere occorre verificare le operazioni con esito incerto. Se il budget è esaurito, la scelta esplicita di riprendere autorizza un nuovo margine entro i limiti del team e conserva i consumi già registrati.

Il runtime `35f9fd7a512e` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In VS Code su Linux la prova ha interrotto il provider dopo 128 azioni. La ripresa ha aggiunto due azioni nello stesso messaggio, con 130 ricevute distinte e una sola risposta finale anche dopo il ricaricamento. In Chromium a 1366 e 360 pixel sono stati verificati ripresa, chiusura, doppio clic, richiesta obsoleta e ripresa dopo il limite di strumenti con una sola scrittura. Le prove usano dati e risposte simulate.

**15 dicembre 2026 · Stato dei modelli, output e allegati**

Il candidato `76fa1eb20346` dai sorgenti `2243ab4bd265` ha superato 1798 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-status-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il comando `/status` apre le quote comunicate dai provider accessibili, le code osservate dal coordinatore e le chiamate dell’ultima ora. Le chat personali sono filtrate per accesso attuale. Le altre sono aggregate. La consultazione si aggiorna mentre il pannello è visibile e non richiama il modello.

La matita consente di aggiungere o rimuovere allegati e reinviare anche a testo invariato. La bozza resta separata. In Passaggi, «Mostra output completo» e «Nascondi output completo» alternano anteprima e testo registrato quando esiste altro testo disponibile. Il tema scuro usa un fondo antracite con pannelli più chiari.

Il runtime `76fa1eb20346` era attivo sul coordinatore. Il pacchetto scaricato da GitHub corrisponde al VSIX installato sul server. Il runner SSH è rimasto invariato.

In VS Code su Linux ho verificato il comando /status e l’output del passo 130 prima e dopo il ricaricamento. Ho provato la modifica degli allegati nel pannello e il reinvio a 1366 e 360 pixel in Chromium. Le prove usano dati e risposte simulate, senza consumare quote di produzione.

**15 dicembre 2026 · Git sul PC e continuità delle chat**

Il candidato `c6f1c4b86323` dai sorgenti `697c2a715551` ha superato 1788 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-git-continuity-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il pannello Git elenca i repository della cartella scelta su Questo PC. In Git puoi associare il nome GitHub alle tue chat private. Il collegamento è separato dagli account per il pull e il push. Con un unico account GitHub già autorizzato in VS Code il collegamento è automatico. Se lo scolleghi, la scelta resta valida dopo il riavvio.

Le chat locali e cloud possono proseguire oltre 128 iterazioni entro il budget della squadra. Dopo otto cicli senza nuove osservazioni o all’ultima chiamata disponibile, YED1Z chiede al modello una sintesi dei risultati verificati. «Prepara continuazione» genera una bozza modificabile quando il turno finisce per un limite esplicito.

Il runtime `c6f1c4b86323` era attivo sul coordinatore. Runner SSH e cronologia dei turni interrotti sono rimasti invariati. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux, dopo il ricaricamento della finestra, restano consultabili i due repository di prova, l’errore recuperabile al passo 20 e l’output del passo 130. Le risposte dei modelli e il servizio di verifica GitHub sono simulati. Il test in Chromium conferma il collegamento e la revoca del profilo su schermo largo e stretto.

**15 dicembre 2026 · Audit dei provider e recupero delle chat**

Il candidato `44f87a23fe65` dai sorgenti `304ea270cfa6` ha superato 1770 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-provider-audit-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Se la generazione si interrompe durante una proposta senza effetti sul sistema, la chat accetta una nuova domanda. YED1Z scarta le chiamate incomplete. Se una scrittura è già partita, conserva le ricevute e richiede una verifica prima di proseguire. Anche dopo le ricerche web, il modello ha dieci minuti di inattività prima dell’interruzione. I nuovi contenuti rinnovano l’attesa.

Con risposte simulate, 7 configurazioni su 32 richiedevano una chiusura esplicita dopo una proposta interrotta prima dell’esecuzione. Ora tutte e 32 accettano il messaggio successivo. Nelle quattro prove con interruzione successiva alla scrittura, il file è stato scritto una sola volta. Dopo 39 letture, quattro flussi attivi hanno concluso una generazione di 18 minuti con orologio simulato.

Il runtime `44f87a23fe65` era attivo sul coordinatore. Il pacchetto attivo ha riprodotto gli otto risultati del test di durata con orologio simulato. Runner SSH e cronologia dei turni interrotti sono rimasti invariati. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Nel test con 28 azioni, la risposta e il dettaglio del passo 20 restano disponibili anche dopo il ricaricamento. Il collaudo desktop usa dati di prova.

In due prove con dati sintetici sul server aggiornato, Gufo e Qwen4 su GPU hanno ricevuto una sequenza simulata di 20 azioni, conclusa da una ricerca respinta. Con due chiamate reali ciascuno, entrambi hanno scelto una lettura valida e riportato il codice di controllo del file. I modelli residenti sono rimasti invariati.

Sul pacchetto installato il coordinatore ha superato le verifiche simulate sulle 24 configurazioni cloud e sulle 8 locali o distribuite, sia con chiamate native sia con proposte JSON. Tutte le chat sono tornate disponibili dopo una proposta interrotta prima dell’esecuzione. Nei quattro casi con scrittura già eseguita si è verificata una sola modifica per file.

**15 dicembre 2026 · Turni lunghi e inattività dei modelli**

Il candidato `a8d3ebd1fb53` dai sorgenti `bc60dce90de6` ha superato 1736 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-timeouts-2026-12-15/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Dopo una chiamata a uno strumento la chat attende fino a dieci minuti senza nuovi contenuti del modello. Ogni progresso rinnova il tempo di attesa. Le sole notifiche di connessione lasciano scadere il turno. Restano validi annullamento, scadenze dei comandi e limiti del team. Se Claude esaurisce lo spazio senza restituire una proposta valida, YED1Z può chiedere una sola riformulazione breve conservando le ricevute precedenti.

Con orologio simulato, dopo 39 letture, quattro flussi attivi hanno concluso una generazione di 18 minuti. Le quattro prove con soli messaggi di connessione dopo il primo contenuto si sono fermate dopo dieci minuti di inattività. Le prove dei provider cloud usano risposte simulate.

Il runtime `a8d3ebd1fb53` era attivo sul coordinatore. Il pacchetto attivo ha riprodotto gli otto risultati del test di durata con orologio simulato. Runner SSH e cronologia dei turni interrotti sono rimasti invariati. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Nel test con 28 azioni, la risposta e il dettaglio del passo 20 restano disponibili anche dopo il ricaricamento. Il collaudo desktop usa dati di prova. In una prova separata con il server aggiornato e dati sintetici, Gufo ha chiesto una lettura valida dopo la ricerca respinta al passo 20 e ha riportato il codice di controllo del file. Con una simulazione separata sono passati i 32 casi ricavati dalle configurazioni di chat abilitate, con 8 configurazioni locali o distribuite e 24 cloud. La prova verifica il coordinatore con proposte native e JSON.

**14 dicembre 2026 · Strumenti e prerequisiti della macchina**

Il candidato `c2673e503589` dai sorgenti `1f322ee88703` ha superato 1722 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-capabilities-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

La chat usa i prerequisiti osservati dal runner per proporre controlli disponibili sulla macchina. Se manca un comando, cerca un’alternativa autorizzata. Le letture rifiutate lasciano visibili i risultati validi. I comandi riconosciuti come installazioni di sistema su Questo PC richiedono conferma anche in Automatica. Uno script può nascondere l’installazione.

Le prove con dati sintetici comprendono un turno di 28 azioni in Chromium e VS Code e un turno di 21 azioni con un parametro di ricerca alternativo e un percorso respinto prima dell’invio al runner. I test dei provider cloud usano risposte simulate.

Il runtime `c2673e503589` era attivo sul coordinatore. Aggiornato un solo runner SSH, verificando identità, configurazione, RPC e disco. Il runner ha segnalato l’assenza del comando Docker. L’inventario ha escluso il controllo dei container, mantenendo RPC e disco. Gli altri server sono rimasti invariati. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Nel test con 28 azioni, la risposta e il dettaglio del passo 20 restano disponibili anche dopo il ricaricamento. Il collaudo desktop usa dati di prova. In una prova separata con il server aggiornato e dati sintetici, Gufo ha chiesto una lettura valida dopo la ricerca respinta al passo 20 e ha riportato il codice di controllo del file. Con una simulazione separata sono passati i 32 casi ricavati dalle configurazioni di chat abilitate, con 8 configurazioni locali o distribuite e 24 cloud. La prova verifica il coordinatore con proposte native e JSON.

**14 dicembre 2026 · Letture nei turni lunghi**

Il candidato `b6bc47d70b3e` dai sorgenti `08e8a604d368` ha superato 1699 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-long-reads-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Un errore di ricerca facoltativa resta nei passaggi. Se le verifiche richieste sono riuscite, la chat conserva la risposta. Un percorso con `..` resta fuori ambito. Le letture obbligatorie mancanti indicano il documento da verificare. Quando sul server manca il comando Docker o il socket, il runner aggiornato segnala che il numero di container è sconosciuto.

Le prove comparative hanno raggiunto 65 azioni con modelli simulati e filesystem di prova. In una verifica distinta con 28 azioni proposte da uno script, Gufo ha generato la risposta finale dal dato letto nell’ultima azione.

Il runtime `b6bc47d70b3e` era attivo sul coordinatore. Aggiornato un solo runner SSH, verificando identità, configurazione, RPC e disco. Il runner ha segnalato che il comando Docker è assente. Gli altri server sono rimasti invariati. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Nel test con 28 azioni, la risposta e il dettaglio del passo 20 restano disponibili anche dopo il ricaricamento. Il collaudo desktop usa dati di prova. In una prova separata con il server aggiornato e dati sintetici, Gufo ha chiesto una lettura valida dopo la ricerca respinta al passo 20 e ha riportato il codice di controllo del file.

**14 dicembre 2026 · Tempo di risposta della chat**

Il candidato `a8c7d78bc239` dai sorgenti `6392b09136c5` ha superato 1689 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-first-reply-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Nelle chat server il testo ordinario può apparire mentre il modello lo genera. Se segue una chiamata a uno strumento, l’anteprima viene ritirata. Quando la risposta richiede una verifica o usa un formato strutturato, il coordinatore invia il testo appena convalidato e salvato. Gli eventi ricevuti durante il caricamento della cronologia vengono associati solo al turno autorizzato.

Nella prova Chromium con rete simulata, il tempo mediano dall’invio al primo testo è sceso da 1529 a 321 ms. In una prova separata sul modello Gufo, il primo testo di una risposta di 90 parole è arrivato 3,41 secondi prima della conferma finale. Il verbale distingue i tempi del client e quelli delle prove sui due modelli locali residenti.

Il runtime `a8c7d78bc239` era attivo sul coordinatore. Con i file scaricati dal sito pubblico sono stati riprodotti in Chromium i risultati di esempio a 1366 e 360 px. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Il collaudo desktop usa dati di prova. Le chiamate di inferenza locali sono documentate separatamente.

**14 dicembre 2026 · Fonti web locali e invio dei messaggi**

Il candidato `227fbb3d7dd4` dai sorgenti `22e4e5f064e5` ha superato 1683 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-web-speed-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

I modelli locali ricevono un selettore obbligatorio per leggere le fonti pubbliche. Se la pagina è indisponibile, il modello può scegliere un altro risultato mantenendo i numeri originali. Una ricerca senza lettura resta distinta da una pagina verificata.

Dopo l’invio, la chat aggiorna insieme indice e messaggi senza attendere la sincronizzazione della bozza. Una risposta fuori revisione viene scartata. Per i tempi della prova in Chromium con ritardo di rete simulato e per i casi con Qwen reale su pagine di prova, vedi il verbale.

Il runtime `227fbb3d7dd4` era attivo sul coordinatore. Con i file scaricati dal sito pubblico sono stati riprodotti in Chromium i risultati di esempio a 1366 e 360 px. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Il collaudo desktop usa dati di prova. Le chiamate di inferenza locali sono documentate separatamente.

**14 dicembre 2026 · Formattazione dei risultati web**

Il candidato `c6a959fba93b` dai sorgenti `e1ec68cbe622` ha superato 1678 test, 80 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-web-results-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In **Risultati della ricerca web**, la sintesi e gli estratti mostrano titoli, tabelle, elenchi, grassetto e codice copiabile. La lista separa le fonti della ricerca dai link citati nel testo. **Pagina consultata** richiede una lettura osservata. Lo stesso formato si applica alle conversazioni salvate e alle missioni, nel browser e in VS Code.

Il runtime `c6a959fba93b` era attivo sul coordinatore. Con i file scaricati dal sito pubblico sono stati riprodotti in Chromium i risultati di esempio a 1366 e 360 px. Verificati il VSIX scaricato e il pacchetto aggiornato su VS Code Server. Le finestre già aperte richiedono `Developer: Reload Window`.

In VS Code su Linux sono state verificate le risposte simulate di otto provider prima e dopo il ricaricamento della finestra, con altre due prove nel pannello largo. Nessuna chiamata ai modelli.

**14 dicembre 2026 · Continuità dei turni e output registrato**

Il candidato `188a47d5bdf6` dai sorgenti `bca0fac820dd` ha superato 1677 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-tool-continuity-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Se il modello sbaglia il formato, ogni nuova lettura riuscita permette una correzione entro il budget del turno. Se l’errore si ripete, nelle chat di consultazione YED1Z può chiedere una risposta conclusiva con i risultati verificati, a strumenti disattivati. **Recupera domanda** ripristina la bozza senza inviarla.

In **Passaggi** apri la singola azione. **Mostra output registrato** compare solo se la ricevuta accessibile contiene altro testo. Quando è visibile l’intero risultato, l’avviso **Output parziale** scompare.

Il runtime `188a47d5bdf6` era attivo sul coordinatore e verificato sugli indirizzi pubblici. Verificati il VSIX scaricato e il caricamento del pacchetto installato in VS Code su Linux. Le finestre già aperte richiedono `Developer: Reload Window`.

Durante lo sviluppo, 22 configurazioni cloud su 23 e 7 locali su 7 hanno restituito il nome casuale di una funzione letta da un file di prova. Claude Fable ha segnalato un limite del provider. Alcune verifiche hanno usato richieste ridotte o hanno preceduto gli ultimi ritocchi. Le prove degli errori ripetuti usano risposte simulate. Verificata anche la lettura di Qwen4 tramite Chat Completions dopo il rilascio.

**14 dicembre 2026 · Risultati nel dettaglio delle azioni**

Il candidato `b36785de828a` dai sorgenti `b766d8b2f3d5` ha superato 1657 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-action-details-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In **Passaggi** apri una singola azione per vedere il riquadro **Risultato** con il numero di voci, le righe lette o le corrispondenze. Per i comandi trovi i dati del terminale nel riquadro **Esecuzione**. Quando richiudi la riga restano visibili la spiegazione, l’anteprima e lo stato.

Il runtime `b36785de828a` era attivo sul coordinatore e verificato sugli indirizzi pubblici. Verificati il VSIX scaricato e il caricamento del pacchetto installato in VS Code su Linux. Le finestre già aperte richiedono `Developer: Reload Window`.

**14 dicembre 2026 · Ricerca nei file e sul web**

Il candidato `f2c3e9164a6a` dai sorgenti `d8012278885f` ha superato 1657 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-tool-resilience-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

La ricerca nel codice accetta anche un file singolo e non estende la scansione alle cartelle vicine. In caso di interruzione recuperabile della ricerca nativa, il coordinatore può consultare un indice pubblico per la stessa query autorizzata. I comandi già eseguiti restano registrati. La correzione di proposte malformate richiede risultati verificati per poter continuare e non esegue testo libero.

Il runtime `f2c3e9164a6a` era attivo sul coordinatore e verificato sugli indirizzi pubblici. Verificati il VSIX scaricato e il caricamento del pacchetto installato in VS Code su Linux. Le finestre già aperte richiedono `Developer: Reload Window`.

Prove con file sintetici e modelli reali durante lo sviluppo. Hanno completato ricerca nel file, ricerca web e lettura di una pagina 22 configurazioni cloud su 23 e 7 locali su 7. Claude Fable ha restituito un limite del provider. Verificato anche MiniLM per gli embedding. Alcune prove precedono le modifiche finali. Dopo un riavvio inatteso del nodo GPU durante una prova GLM, la sola richiesta di test interrotta è stata riconciliata. Le due varianti GLM hanno superato prove brevi. La causa del riavvio resta da accertare.

**14 dicembre 2026 · Spiegazioni dei passaggi e output parziale**

Il candidato `3feaf4971cb6` dai sorgenti `ce5fc298b447` ha superato 1.640 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-step-details-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In **Passaggi** le note pubbliche possono avere più paragrafi. Ogni azione conserva la propria spiegazione anche se il modello propone più chiamate insieme. Se manca una nota utilizzabile, YED1Z descrive l’operazione dai dati disponibili. «Output parziale» compare solo accanto all’estratto quando apri la singola azione.

Il runtime `3feaf4971cb6` era attivo sul coordinatore e verificato sugli indirizzi pubblici. Verificati in VS Code su Linux i paragrafi associati all’azione e l’avviso visibile solo nel dettaglio aperto, anche dopo la ricarica. Le finestre già aperte richiedono `Developer: Reload Window`.

**14 dicembre 2026 · Diagnostica delle chat server**

Il candidato `4e1c10b19f42` dai sorgenti `bfec10ac2a6b` ha superato 1.634 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-infra-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix) · [Configurazione e revoca](docs/INFRASTRUCTURE.md)

In chat privata la diagnostica usa il server selezionato anche dalla home SSH. L’amministratore può leggere le misure abilitate. Per gli altri account servono deleghe specifiche. La manutenzione richiede un servizio registrato e una richiesta esplicita. Le autorizzazioni agli strumenti di sistema restano separate dalla cartella della chat.

Il selettore salva la sottocartella e consente il ritorno alla radice. Dopo due proposte web con parametri errati YED1Z disattiva lo strumento per il turno. Una richiesta esplicita di lettura web richiede sempre una ricevuta valida.

Il runtime `4e1c10b19f42` era attivo sul coordinatore e verificato sugli indirizzi pubblici. Un solo runner SSH è stato aggiornato conservando server, cartella e journal. Verificate le letture RPC e disco su un server reale, senza chiamare un modello o modificare la chat. Nessun servizio di destinazione abilitato al riavvio. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Ricarica le finestre già aperte con `Developer: Reload Window`.

**14 dicembre 2026 · Passaggi e risultati per tutti i modelli**

Il candidato `f33334fdf0a1` dai sorgenti `32d2811ef461` ha superato 1594 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-uniform-steps-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In **Passaggi** ogni numero raggruppa le spiegazioni pubbliche, la chiamata e il risultato osservato. Per i modelli senza commenti pubblici YED1Z descrive le azioni con i dati disponibili. Installa il VSIX sul PC e ricarica la finestra.

Il runtime `f33334fdf0a1` era attivo sul servizio locale e verificato sugli indirizzi pubblici. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Verifiche su Windows, macOS e Linux in CI. Spiegazioni verificate nel pannello Linux durante il lavoro, alla riapertura e dopo la ricarica. Comandi nativi e autorizzazioni per singolo invio verificati con API di VS Code simulate. Ricarica le finestre già aperte.

**14 dicembre 2026 · Spiegazione di ogni azione**

Il candidato `0b2447ee5e16` dai sorgenti `6f42c40b52c8` ha superato 1582 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-action-explanations-2026-12-14/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

In **Passaggi** ogni azione visibile ha una frase anche se il modello invia solo la chiamata. Il protocollo delle proposte supporta un aggiornamento pubblico separato dai parametri. Se manca, YED1Z descrive la richiesta dai dati visibili, anche nello storico. Lo stato e la ricevuta restano separati. Installa il VSIX sul PC e ricarica la finestra.

Il runtime `0b2447ee5e16` era attivo sul servizio locale e verificato sugli indirizzi pubblici. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Verifiche su Windows, macOS e Linux in CI. Spiegazioni verificate nel pannello Linux durante il lavoro, alla riapertura e dopo la ricarica. Comandi nativi e autorizzazioni per singolo invio verificati con API di VS Code simulate. Ricarica le finestre già aperte.

**13 dicembre 2026 · Reattività della chat e filtro PC facoltativo**

Il candidato `5b502b614760` dai sorgenti `80bc0ec27a24` ha superato 1576 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-speed-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Installa il VSIX sul PC e ricarica la finestra. Il filtro aggiuntivo dei comandi locali è disattivato di default. Puoi riattivarlo con `yed1z.enableFolderGuard`. Le cartelle protette e la richiesta di isolamento già impostate restano valide. In Automatica i comandi nativi possono usare la rete e i permessi del tuo utente fuori dalla cartella. Per rivedere ogni comando scegli Manuale.

Il runtime `5b502b614760` era attivo sul servizio locale e verificato sugli indirizzi pubblici. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Verifiche su Windows, macOS e Linux in CI. Conferma iniziale e persistenza verificate nel pannello Linux. Comandi nativi e autorizzazioni per singolo invio verificati con API di VS Code simulate. Ricarica le finestre già aperte.

**13 dicembre 2026 · Approvazioni per conversazione**

Il candidato `dfed90811394` dai sorgenti `1eddb329ddbb` ha superato 1569 test, 79 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-approval-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Installa il VSIX sul PC e ricarica la finestra. Per la chat aperta scegli **Approvazioni → Automatica** e conferma con **Attiva**. La preferenza resta in questo client per utente, chat e destinazione. Torna a **Manuale** per disattivarla. Le altre conversazioni mantengono le proprie scelte. Ogni invio ottiene una nuova autorizzazione. Restano attive le protezioni delle cartelle e le decisioni separate per i rilasci.

Il runtime `dfed90811394` era attivo sul servizio locale e verificato sugli indirizzi pubblici. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Verifiche su Windows, macOS e Linux in CI. Conferma iniziale e persistenza verificate nel pannello Linux. Comandi nativi e autorizzazioni per singolo invio verificati con API di VS Code simulate. Ricarica le finestre già aperte.

**13 dicembre 2026 · Protezione delle cartelle locali**

Il candidato `8d9aa665f469` dai sorgenti `693b3360025d` ha superato 1564 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-editor-protection-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Installa il VSIX sulla macchina di lavoro e ricarica la finestra. La protezione locale vale in Manuale e in Automatica. Aggiungi le cartelle personali in `yed1z.protectedFolders`. Uno script nativo può aggirare il controllo dei comandi. Per bloccare i processi senza isolamento verificato abilita `yed1z.requireIsolatedCommands`. I runner SSH restano invariati.

Il runtime `8d9aa665f469` era attivo sul servizio locale e verificato sugli indirizzi pubblici. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Verifiche su Windows, macOS e Linux in CI. Consenso di VS Code provato con API simulate. Ricarica le finestre già aperte.

**13 dicembre 2026 · Approvazioni locali per richiesta**

Il candidato `e3916291fecd` dai sorgenti `095971b2f798` ha superato 1552 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-editor-automatic-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Installa il VSIX sul PC che esegue i comandi e ricarica VS Code. In Manuale conferma ogni comando nativo. Scegli Approvazioni → Automatica prima di inviare per autorizzare i comandi locali per tutta la richiesta senza altri popup. Il consenso è legato alla chat, alla cartella e alla connessione. I processi nativi possono usare la rete e file esterni alla cartella con i tuoi permessi. I runner SSH restano invariati.

Il runtime `e3916291fecd` era attivo sul servizio locale e verificato sugli indirizzi pubblici. Estensione installata sul server e ricaricata in una finestra isolata di VS Code su Linux. Verifiche PowerShell su Windows in CI, consenso provato con API simulate. Ricarica le finestre già aperte.

**13 dicembre 2026 · Ripresa dopo un comando interrotto**

Il candidato `b7934bb9298c` dai sorgenti `166d0d868adc` ha superato 1537 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-command-recovery-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Installa il VSIX sul PC che esegue i comandi. Il tempo per confermare in VS Code è separato dalla durata del processo. Dopo un timeout con arresto confermato il modello riceve i risultati parziali. Se manca la conferma, il titolare può verificare l’esito e chiudere il turno. I runner SSH restano invariati.

Il runtime `b7934bb9298c` era attivo sul servizio locale e verificato sugli indirizzi pubblici. La CI ha verificato PowerShell su Windows, compresi arresto e output parziale. Il VSIX pubblicato è stato verificato, installato sul server e ricaricato in una finestra di collaudo di VS Code Linux. Le finestre già aperte richiedono un ricaricamento. Il recupero del turno segnalato ha conservato messaggi e ricevute senza rieseguire il comando.

**13 dicembre 2026 · Comandi nativi su Questo PC**

Il candidato `9008ec7c5a7b` dai sorgenti `e392b115caa5` ha superato 1524 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-editor-native-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il nuovo VSIX va installato sul PC locale. La chat identifica la macchina e la shell della cartella collegata. Per i processi nativi richiede una decisione sul comando e il consenso locale nella finestra attendibile. I permessi del processo sono quelli dell’utente. Le installazioni dei runner SSH restano invariate.

Il runtime `9008ec7c5a7b` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il VSIX pubblicato in `0d5c21199a23` è stato reinstallato e ricaricato in un profilo VS Code Linux di prova. [GitHub Actions](https://github.com/0xfunboy/yed1z/actions/runs/49124621390) ha eseguito PowerShell su Windows e verificato il consenso con una simulazione delle API di VS Code. Una finestra desktop Windows reale e macOS restano da verificare. La verifica successiva attende l’apertura della singola azione invece di affidarsi a una pausa fissa. Il runtime e il VSIX ricostruiti coincidono con quelli installati.

**13 dicembre 2026 · Continuità delle sessioni locali**

Il candidato `a29b31fe9c44` dai sorgenti `9069922a67b7` ha superato 1513 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-sessions-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `a29b31fe9c44` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il VSIX pubblicato in `8d7c17d77498` è stato reinstallato e verificato anche dopo il ricaricamento in VS Code Linux.

Prima del rilascio, sui sette modelli reali sono stati provati 29 livelli complessivi, una chiamata a uno strumento per modello, una ricerca con lettura della pagina e tre domande su 101 scambi sintetici per profilo. Dopo il rilascio Qwen4 e Qwen Dual Strix hanno recuperato una correzione successiva al salvataggio dello stato in chat compattate di prova. I sette profili risultavano disponibili ed entrambi i gruppi senza richieste incerte.

Server-Prod-GPU si è riavviato alle 14:23 italiane durante la ricerca con GLM alternativo. È stata riconciliata la sola prova interrotta. Il controllo successivo ha usato estratti di 1.024 caratteri. La causa del riavvio resta da accertare e la stabilità sotto carico prolungato va ancora verificata.

Il contesto dà precedenza alle correzioni arrivate dopo il salvataggio dello stato e riserva lo spazio per le selezioni di codice e le immagini prima degli allegati facoltativi. Le prove con cronologie sintetiche e strumenti coprono i sette profili locali. Il VSIX ha gli stessi byte perché le modifiche sono nel coordinator.

**13 dicembre 2026 · Avvio a freddo e ricerca locale**

Il candidato `5953a6542da9` dai sorgenti `4cc0042a30b3` ha superato 1511 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-web-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `5953a6542da9` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Dopo il riavvio sono stati ricontrollati i profili di tutti e sette i modelli, il ragionamento e gli strumenti di Qwen4, oltre al catalogo e alle risposte JSON e SSE dell’alias pubblico Qwen con accesso del proprietario. Le associazioni delle chiavi sono invariate. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

Tutti e sette i modelli di chat hanno completato una ricerca web e letto almeno una pagina in conversazioni di prova. Dopo il riavvio esterno di Server-Prod-GPU la RTX 3090 è tornata operativa con il driver 595.112.07. Il collegamento Thunderbolt ha registrato errori in ricezione. DeepSeek su Dual Strix usa i binari originali e scambia i dati tra le GPU via SSH sulla rete Ethernet privata. Questa modifica riguarda solo il lanciatore dei nodi. La verifica copre la richiesta riprodotta, senza un collaudo a contesto pieno.

La chat locale tiene conto della coda e del caricamento a freddo. Quando il modello chiama la lettura web con argomenti vuoti, il tentativo di correzione richiede un solo selettore valido. Una proposta vuota non autorizza alcuna lettura. Il pacchetto VSIX rimane identico alla pubblicazione precedente perché la correzione riguarda il coordinator.

**13 dicembre 2026 · Modelli locali e file interessati**

Il candidato `9db41b531069` dai sorgenti `a68767c2d21f` ha superato 1509 test, 78 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-models-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `9db41b531069` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Dopo il riavvio sono stati ricontrollati i profili di tutti e sette i modelli, il ragionamento e gli strumenti di Qwen4, oltre al catalogo e alle risposte JSON e SSE dell’alias pubblico Qwen con accesso del proprietario. Le associazioni delle chiavi sono invariate. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

Dual Strix mantiene prenotati entrambi i nodi durante un cambio già avviato anche se la chat viene annullata. Un esito incerto richiede la riconciliazione. Le chat dei sette modelli locali offrono i livelli del rispettivo motore. Qwen4 35B usa **Basso** come impostazione iniziale. I test reali hanno verificato una funzione di prova su ciascun modello e una ricerca web con Qwen4. DeepSeek su Dual Strix usa una finestra di 131.072 token. **File interessati** elenca tutte le modifiche senza gruppi intermedi.

**13 dicembre 2026 · Passaggi e allegati della chat**

Il candidato `6bda846e0c1f` dai sorgenti `ad3c393490df` ha superato 1496 test, 77 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-isolation-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `6bda846e0c1f` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Chromium e VS Code hanno verificato l’espansione da 24 a 25 azioni, la chiusura a fine turno e la creazione di una chat senza gli allegati della precedente. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

Durante il lavoro **Passaggi** cresce insieme alla chat. Alla fine del turno le azioni si richiudono e si possono riaprire singolarmente. La graffetta associa i file alla conversazione. Le altre chat escludono questi allegati da bozze, selettore e contesto automatico. I rami conservano i riferimenti dei messaggi copiati. Per riusare i propri documenti nel progetto si usa **Conoscenza**. I test hanno usato dati di prova e provider simulati.

**13 dicembre 2026 · Azioni espandibili in diretta**

Il candidato `da6f4cfdc4c4` dai sorgenti `198f1c9bc0bc` ha superato 1490 test, 77 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-disclosures-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `da6f4cfdc4c4` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. In Chromium un risultato aperto su 24 azioni è rimasto visibile dopo la venticinquesima e alla conclusione del turno. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

In **Attività**, ogni azione si apre separatamente e rimane consultabile mentre arriva la risposta. Il terminale distingue la proposta dal comando eseguito. Le chiamate storiche segnalano eventuali parametri mancanti. La risposta finale segue le attività. I test hanno usato conversazioni di prova, comandi locali e provider simulati.

**13 dicembre 2026 · Comandi, risultati e immagini in chat**

Il candidato `9dc1c380bdfe` dai sorgenti `bc140382dd33` ha superato 1485 test, 76 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-output-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `9dc1c380bdfe` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il collaudo ha verificato la copia dell’output e le anteprime delle immagini su desktop e su schermo stretto. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

In **Attività**, **Passaggi** riunisce gli aggiornamenti pubblici e le chiamate agli strumenti con i rispettivi risultati. I comandi e gli output si copiano separatamente. Le immagini allegate e quelle incorporate nelle risposte si aprono dalla miniatura. I test hanno usato conversazioni di prova, comandi locali e provider simulati.

**13 dicembre 2026 · Passaggi della risposta**

Il candidato `9bd812cbb4bf` dai sorgenti `f48d4eeb16b2` ha superato 1474 test, 75 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-steps-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `9bd812cbb4bf` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il collaudo ha verificato i passaggi in diretta e la risposta finale su desktop e su schermo stretto. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

In **Attività**, **Passaggi** riunisce gli aggiornamenti pubblici del modello oppure le azioni osservate. Il pannello si richiude alla fine del turno. Tempi e token restano in **Misure**. Il collaudo ha usato dati di prova e un simulatore del protocollo Codex.

**13 dicembre 2026 · Azioni della discussione condivisa**

Il candidato `7e23a0285881` dai sorgenti `6c9f8e9e0212` ha superato 1469 test, 75 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-thread-actions-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `7e23a0285881` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il collaudo ha verificato i tre comandi per l’autore su desktop e su schermo stretto. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

In **Percorso di lavoro**, **Apri la mia chat** riporta alla conversazione originale. **Continua nella mia chat** è disponibile sui passaggi dei colleghi per chi può creare una conversazione.

**13 dicembre 2026 · Risposte in chat e attività del modello**

Il candidato `f2e1f0faae18` dai sorgenti `d39106ef2ebb` ha superato 1469 test, 75 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-progress-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `f2e1f0faae18` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il collaudo ha verificato la sintesi in tempo reale, la chiusura del riquadro a fine turno e la formattazione della risposta. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

In **Attività**, il riquadro del modello resta visibile durante il lavoro e si richiude alla fine. Le sintesi pubbliche di Codex e OpenAI Responses compaiono quando fornite. Gli altri modelli mostrano le fasi osservate e i tempi disponibili. Il testo salvato resta disponibile per la copia in Markdown. Le prove dei provider usano dati di collaudo senza chiamate ai modelli in produzione.

**13 dicembre 2026 · Nomi e ricerca in Esplora file**

Il candidato `50fb65f353b1` dai sorgenti `d8d81369ae51` ha superato 1458 test, 74 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-explorer-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `50fb65f353b1` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il collaudo ha verificato l’elenco e la ricerca sulle cinque cartelle iniziali. Le sei registrazioni SSH sui quattro nodi remoti usano il runner aggiornato. Il VSIX installato su 01-EVO-X3 è stato avviato e ricaricato in un profilo Linux isolato. Le finestre già aperte caricano la versione aggiornata al ricaricamento.

In **Esplora file** ogni percorso protetto, link simbolico e file speciale nella cartella accessibile compare con il proprio nome e una piccola icona. Il menu consente di copiare il percorso assoluto o relativo. Restano riservati i progetti privati degli altri utenti e lo stato interno del runner. La chat e la selezione delle cartelle mantengono i consueti filtri.

**13 dicembre 2026 · Qwen4 sulla RTX 3090 e Cartella e Git**

Il candidato `8aa5af3708d7` dai sorgenti `832a22dcdfc8` ha superato 1455 test, 74 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-qwen4-gpu-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `8aa5af3708d7` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Tre richieste di prova con il nome GPU e i due alias storici hanno restituito il risultato atteso sulla stessa rotta, anche in streaming. Il nuovo VSIX è installato su 01-EVO-X3. Il pannello è stato avviato e collaudato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Qwen4 35B A3B sulla RTX 3090 di Server-Prod-GPU è il modello preferito per chat Auto e pianificazione. La telemetria mostra il modello CUDA attivo e il catalogo conserva la priorità del 35B. **Cartella e Git** raccoglie i comandi nelle intestazioni e gli account nella scheda Git.

**13 dicembre 2026 · Ritorno alle impostazioni della conversazione**

Il candidato `12222d0f9340` dai sorgenti `2aa4dd04a2d3` ha superato 1453 test, 74 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-settings-back-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `12222d0f9340` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il pannello è stato avviato e collaudato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La freccia **Indietro** riapre le impostazioni della stessa chat sulla voce scelta. Il menu viene ricostruito con i permessi correnti. Il cambio di conversazione e i collegamenti diretti mantengono separati i percorsi di navigazione. Guida aggiornata in italiano e inglese.

**13 dicembre 2026 · Profilo bilanciato e identità del PC**

Il candidato `cf1c01b760d8` dai sorgenti `5b0cb519e8ec` ha superato 1453 test, 74 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-balanced-team-2026-12-13/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `cf1c01b760d8` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il pannello è stato avviato e collaudato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il profilo **Bilanciato · Auto** viene calcolato per operatore a ogni nuova missione, anche nelle chat esistenti. Conserva le scelte manuali e i permessi di progetto. I test coprono anche il solo profilo Claude isolato, i modelli revocati e i progetti su Questo PC. I controlli delle autorizzazioni e dei modelli hanno intestazioni interne. La chat identifica il PC con il nome del dispositivo quando disponibile. Aggiornata la guida nelle due lingue.

**12 dicembre 2026 · Interfaccia condivisa e manuale operativo**

Il candidato `e8ba4c148fa9` dai sorgenti `2773838303b1` ha superato 1446 test, 74 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-control-room-ui-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `e8ba4c148fa9` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il pannello è stato avviato e collaudato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La sezione **Utenti della control room** precede gli account di inferenza. Il percorso di lavoro riunisce le azioni della discussione e la barra della chat collegata permette di riaprirla. Conoscenza raccoglie i limiti degli allegati nella finestra di caricamento. Aggiornati il pannello delle prove dei modelli, il manuale in entrambe le lingue e le immagini.

**12 dicembre 2026 · Explorer e terminale su Questo PC**

Il candidato `e8ff01da8505` dai sorgenti `7eec7aacd71f` ha superato 1435 test, 73 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-native-workbench-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `e8ff01da8505` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il terminale integrato è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il terminale interattivo di **Questo PC** gira dentro YED1Z. L’Explorer locale ha gli stessi cinque pulsanti del server. In Remote SSH una macchina verificata compare sotto Questo PC e conserva registrazione e cronologia. Verificati in VS Code su Linux input, percorso, output, riconnessione e comandi della chat con approvazione separata. Percorsi e configurazione della shell Windows e contesto Remote SSH simulati.

**12 dicembre 2026 · Archivio per PC e server**

Il candidato `f39276c85e63` dai sorgenti `f8ada2bdcd73` ha superato 1424 test, 73 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-machine-archive-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `f39276c85e63` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. L’archivio della macchina è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il filtro **Archiviate** compare nella cronologia del PC o del server quando sono presenti chat associate alla macchina. Le conversazioni prive di un riferimento univoco restano salvate e non vengono elencate. Le prove usano macchine di test con percorsi identici. Il VSIX è stato collaudato su Linux, con percorsi Windows simulati.

**12 dicembre 2026 · Cartella locale e controlli condivisi**

Il candidato `2ccb50ccae6e` dai sorgenti `fdd7626a5720` ha superato 1423 test, 73 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-desktop-folder-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `2ccb50ccae6e` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il ripristino della cartella al riavvio è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La scelta iniziale su Questo PC rimane nel profilo locale per account, gateway e dispositivo. Dopo il riavvio VS Code verifica il percorso e l’identità della cartella. Le singole chat conservano la propria destinazione. I due comandi secondari occupano insieme la larghezza della finestra di dialogo. I controlli visivi usano dati di prova. Il VSIX è stato collaudato su Linux, con percorsi Windows simulati.

**12 dicembre 2026 · Terminale locale e continuità delle chat**

Il candidato `9b74bd95bf09` dai sorgenti `3dd5ef0f8f20` ha superato 1423 test, 73 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-chat-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `9b74bd95bf09` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il terminale locale è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Su Questo PC il terminale integrato parte nella cartella scelta. Eliminare una chat riapre la cronologia della macchina e conserva la selezione iniziale. I titoli automatici hanno fino a cinque parole. L’archivio mostra l’ultimo nome e la macchina quando nota. Il confronto delle bozze compare accanto agli allegati in caso di conflitto. I controlli visivi usano dati di prova. Il VSIX è stato collaudato su Linux, senza una prova nativa su Windows.

**12 dicembre 2026 · Explorer, account e dashboard cluster**

Il candidato `e98d13d1ec4e` dai sorgenti `ce92bb4f61a1` ha superato 1413 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-workbench-details-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `e98d13d1ec4e` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il menu dell’Explorer è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il menu dell’Explorer raggruppa le azioni in una colonna. I moduli Git e i pulsanti dei provider usano gli stessi controlli su web ed estensione. La Dashboard cluster raccoglie i dettagli nel popup di ciascun nodo e conserva la posizione di lettura durante gli aggiornamenti. I controlli visivi usano dati di prova. Il VSIX è stato collaudato su Linux, senza una prova nativa su Windows.

**12 dicembre 2026 · Contesto per modello e richieste lunghe**

Il candidato `2ef77dffc4c8` dai sorgenti `a8dddc73c20d` ha superato 1412 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-model-context-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `2ef77dffc4c8` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il pannello del contesto è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il contatore segue il modello scelto e distingue il budget della prossima richiesta dal prompt precedente. Il coordinatore compatta la cronologia sotto pressione senza modificare gli originali. I nuovi limiti valgono dal prossimo invio anche nelle conversazioni esistenti, nel rispetto dei profili configurati. I test su 127 letture, 40 scritture e 42 task in 7 cicli usano modelli simulati. Il pacchetto è stato collaudato con VS Code su Linux. Nessuna prova nativa su Windows.

**12 dicembre 2026 · Questo PC e cartella di lavoro locale**

Il candidato `d7736e94a02f` dai sorgenti `a992acf569ae` ha superato 1400 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-local-workspace-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `d7736e94a02f` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il selettore di cartella è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La sezione Questo PC è sopra i server in una finestra locale attendibile. Il selettore parte dal profilo del sistema operativo e consente di scegliere una sottocartella per le nuove chat. Le conversazioni esistenti conservano la propria destinazione. L’Explorer e le impostazioni mostrano la cartella della conversazione. Il collaudo con VS Code è stato eseguito su Linux. I percorsi Windows sono coperti da test simulati.

**12 dicembre 2026 · Menu del profilo e modello predefinito**

Il candidato `be32bf4096cf` dai sorgenti `8ff0c0d5cfcf` ha superato 1396 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-profile-menu-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `be32bf4096cf` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. Il menu utente è stato verificato anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il menu del profilo in modalità server mostra il nome, il ruolo e il solo comando Esci. Le conversazioni personali e di squadra restano nello storico del server. Nel selettore del modello, un bordo racchiude la preferenza e il nome del server anche quando la casella è vuota.

**12 dicembre 2026 · Aspetto e pulsanti dei dialoghi**

Il candidato `edbfacc46aa2` dai sorgenti `8298eb2b4411` ha superato 1396 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-appearance-actions-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `edbfacc46aa2` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. I pulsanti di Aspetto sono stati verificati anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Salva e Ripristina disposizione occupano due colonne uguali allineate ai campi in Aspetto. La conferma del ripristino resta visibile dentro la finestra. Le coppie di pulsanti nei dialoghi condividono la stessa griglia. Rivisti anche divisori, margini e comandi di account, catalogo, terminale, guida e pannelli di stato.

**12 dicembre 2026 · Strumenti della conversazione e spaziature**

Il candidato `95d9fee0cde5` dai sorgenti `70ed61d00670` ha superato 1396 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-conversation-tools-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `95d9fee0cde5` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. I menu sono stati verificati anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

I cinque strumenti della cartella si aprono dai tre puntini nella chat, secondo i permessi. Il percorso di lavoro, le missioni e le consegne seguono la conversazione. Il pannello Git verifica la destinazione e nelle sottocartelle è in sola lettura. Squadra e conoscenza approvata restano condivise. Pagine e dialoghi usano spaziature e divisori comuni.

**12 dicembre 2026 · Menu, ricerca Git e spaziature**

Il candidato `7da47311bf34` dai sorgenti `4c2a4f301dee` ha superato 1392 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-ui-consistency-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `7da47311bf34` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato su 01-EVO-X3. I menu sono stati verificati anche dopo l’installazione, con un profilo VS Code isolato. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La ricerca Git affianca il comando di aggiornamento e conserva il filtro. Agenti e Conoscenza seguono lo stesso ordine nei menu della cartella e della chat. Le pagine e i dialoghi condividono spaziature e divisori. Il menu dell’Explorer funziona anche nello spazio vuoto.

**12 dicembre 2026 · Explorer, Connessioni e diff**

Il candidato `64a91375f4ed` dai sorgenti `4cda462e5d6d` ha superato 1392 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-explorer-diff-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `64a91375f4ed` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

L’Explorer distingue il percorso dalle azioni della cartella. I filtri di Connessioni terminano senza separatore. Nei diff, Chiedi in chat appare con una selezione valida.

**12 dicembre 2026 · Barra superiore essenziale**

Il candidato `3ee6d6725805` dai sorgenti `796071d8d0c9` ha superato 1392 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-menubar-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `3ee6d6725805` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La barra superiore ospita Engine Room, impostazioni, profilo e i controlli contestuali. Ripristina disposizione è disponibile in Impostazioni app, Generali, Aspetto.

**12 dicembre 2026 · Selezione server e barra attività**

Il candidato `c3c53e04730b` dai sorgenti `83e524e692b3` ha superato 1392 test, 72 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-server-rail-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `c3c53e04730b` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La barra attività e il controllo della barra laterale si attivano dopo la selezione di un server. Tornando all’elenco si bloccano di nuovo. Git richiede una conversazione e il terminale richiede un operatore.

**12 dicembre 2026 · Contesto, conoscenza e approvazioni**

Il candidato `09e5b0bc68ac` dai sorgenti `c566f1b9a4f3` ha superato 1392 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-approval-activity-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `09e5b0bc68ac` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il contesto del turno mostra Stato del lavoro a tutta larghezza. Aggiungi conoscenza è nella testata. Le approvazioni mostrano la destinazione e i due pulsanti affiancati nel footer. Le attività distinguono strumenti, ricevute, comandi ed esiti.

**12 dicembre 2026 · Terminale e guida**

Il candidato `ce13fe88b394` dai sorgenti `778dde54b254` ha superato 1392 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-terminal-guide-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `ce13fe88b394` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Il terminale mostra sessioni e percorso di avvio in riquadri separati. La Guida nelle impostazioni parte dalla prima sezione e descrive i flussi attuali.

**12 dicembre 2026 · Nomi dei server e terminale**

Il candidato `06494f8f4a58` dai sorgenti `f58cca42f6ae` ha superato 1392 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-server-names-terminal-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `06494f8f4a58` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La Home fornisce i nomi dei server in tutto il portale. Il terminale raccoglie sessioni e tasti rapidi. Le azioni della Dashboard e dei Modelli si allineano a destra.

**12 dicembre 2026 · Sezioni della chat**

Il candidato `7ba3fee413b2` dai sorgenti `8a4ebe936397` ha superato 1387 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-section-boxes-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `7ba3fee413b2` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

I riquadri e i separatori distinguono le sezioni della chat e mantengono leggibili i gruppi nel pannello stretto.

**12 dicembre 2026 · Testate, messaggi, connessioni e quote**

Il candidato `fd22968554ce` dai sorgenti `e9e834eed10d` ha superato 1387 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-chat-connections-polish-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `fd22968554ce` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

La testata della chat mostra server, cartella e titolo in quest’ordine. La trascrizione distingue autore, contenuto, attività e ricevute. Connessioni raggruppa ricerca e azioni. Quote e priorità organizza la scelta per sorgente e separa quota, priorità e riserva.

**12 dicembre 2026 · Barra laterale del terminale**

Il candidato `2133219dd12f` dai sorgenti `bd9c2f086d6f` ha superato 1387 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-terminal-sidebar-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `2133219dd12f` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. Le finestre remote già aperte caricano il nuovo pacchetto al ricaricamento.

Quando non ci sono sessioni, il percorso e il pulsante Apri sono sulla stessa riga. I controlli delle sessioni appaiono quando servono.

**12 dicembre 2026 · Comandi nella home e interfaccia del workbench**

Il candidato `63b3fb8dc6df` dai sorgenti `d6277fba96ae` ha superato 1386 test, 71 controlli in Chromium e il collaudo con VS Code su Linux. [Verbale](release/evidence/yed1z-compact-workbench-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il runtime `63b3fb8dc6df` era attivo sul servizio locale, sul sito, sull’API e sul dominio di inferenza. Il nuovo VSIX è installato e verificato su 01-EVO-X3. L’host VS Code condiviso con Antigravity richiede il ricaricamento delle finestre remote già aperte.

I comandi approvati possono avviarsi nella home del coordinatore. La ricevuta di approvazione mostra le sottocartelle incluse. L’Explorer crea file vuoti e sospende la creazione di conversazioni durante l’anteprima. Terminale, messaggi, menu e dialoghi condividono la stessa impaginazione tra web e pannello YED1Z.

**12 dicembre 2026 · Continuità del lavoro e verifica delle consegne**

Il candidato `6632295de816` dai sorgenti `c03ebb71d6fa` ha superato 1384 test, smoke, 71 controlli Chromium e la prova in VS Code su Linux con profilo isolato. Due build pulite hanno prodotto gli stessi byte. Il ripristino su SQLite sintetico conserva cronologia e ricevute incerte. [Verbale](release/evidence/yed1z-harness-continuity-scope-2026-12-12/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Al rilascio, il servizio locale, il sito, l’API e il dominio di inferenza esponevano `6632295de816`. Controllati i 42 file del runtime e il VSIX sul server. Superate 15 verifiche di accesso, 5 sessioni di terminale e la lettura di due file omonimi sui due EVO. L’alias di Cooper ha risposto in JSON e streaming. La prova in chat ha confermato 4/4 letture della pagina Node.js con citazione. Claude Sonnet ha interrotto una ricerca nativa. La prova successiva usa Haiku nella stessa conversazione. Il verbale distingue le fonti native dalle letture del coordinatore. Le finestre VS Code aperte prima dell’installazione richiedono un ricaricamento.

La chat distingue una consegna parziale e conserva le modifiche già confermate. La bozza mantiene il modello scelto. Dopo una perdita di input il terminale richiede una riconnessione esplicita e mostra la cartella iniziale. La revisione usa le prove relative ai cambiamenti effettivi. Link web e nomi di tecnologie in una ricerca vengono separati dai file locali esplicitamente richiesti. Le fonti aperte hanno precedenza sugli estratti. Il lettore HTML ammette documenti fino a 2 MiB e limita gli estratti a 12 KiB.

## Consegne precedenti

**11 dicembre 2026 · Notifiche consegna cliccabili, chiusura automatica in chat e badge workspace compatto su una riga.**

Il candidato `090be411b430` dai sorgenti `42e516ce3e8c` ha superato **1.353/1.353 test**, smoke test, **71/71 controlli Chromium reali** e packaging VSIX (`aca7fe37b3b6`, 2.280.447 byte) ed era attivo in produzione su `yed1z.ai`, sul servizio locale e sui due server VS Code su `01-EVO-X3`. Ripristinati `pointer-events` sui toast di consegna, chiusura automatica all’apertura o creazione di una conversazione (con rimozione resiliente anche in caso di errore API) e testata chat compatta su una sola riga con nome server colorato della stessa dimensione del percorso e percorso fuori dal box accanto al controllo cartella. [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix) · [Invarianti](docs/PRODUCT-INVARIANTS.md)

**11 dicembre 2026 · Chiusura parità harness, azioni rapide server/Explorer, terminale PTY integrato e browser JavaScript isolato.**

Il candidato `45a94751bf1f` dai sorgenti `6a1f13b05174` ha superato **1.352/1.352 test**, smoke test e packaging VSIX (`dc3a1f6ba0ef`, 2.280.022 byte) ed era attivo in produzione su `yed1z.ai`, sul servizio locale e su VS Code Server. Verificati dal vivo: matrice `15/15` utenti/server, terminale PTY interattivo locale e SSH sui cinque server registrati, creazione rapida cartelle, browser JavaScript Chromium isolato (`12/12` processi verificati con `NS_GET_PARENT`), ripresa ricevute su `resume`, retry copertura revisore e banner SSE transitorio. Restano intenzionalmente fuori perimetro: terminale controllato locale Windows e i tre profili Antigravity disconnessi. [Qualifica e prove live](release/evidence/yed1z-harness-terminal-closure-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**11 dicembre 2026 · Etichetta accanto al titolo della chat.**

Il riquadro colorato mostra il nome del server e il percorso. Il candidato `8d1c00f56137` dai sorgenti `d1124330235c` ha superato 1339 test, smoke test e packaging VSIX. [Qualifica](release/evidence/yed1z-workspace-badge-text-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**11 dicembre 2026 · Navigazione nello storico dei server.**

Lo storico usa la freccia Indietro per tornare alla lista. La pagina usa la cartella iniziale del server senza un selettore di radici. Il candidato `b339d1bc163b` dai sorgenti `f16fe6df7aa7` ha superato 1339 test, smoke test e packaging VSIX. [Qualifica](release/evidence/yed1z-server-home-cleanup-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

<!-- yed1z-harness-review-verdict-2026-12-11:start -->
**11 dicembre 2026 · Harness qualificato con limiti dichiarati.**

Runtime `dccfb3db4127` dai sorgenti `6a67c8a9771f`: 1339 test sui sorgenti qualificati e ricostruzione verificata. La nuova missione produttiva Codex GPT-6.2-Astra in sola lettura ha qualificato scoperta delle ricevute, letture indipendenti, revisione, riconnessione pubblica e privacy. Le cinque letture fra quattro provider e il worker con scrittura/comando riusciti restano prove del runtime8c0e; la sua missione negativa non è stata riscritta. Le otto prove funzionali precedenti restano attribuite a runtimefd6933. L’estensione originale ha una nuova attivazione verificata in VS Code 1.150.0; Desktop1.146 e runner conservano le prove sui byte identici. Web nativo Claude/Codex qualificato storicamente; Antigravity con fallback e capacità nativa non qualificata. JavaScript resta **indisponibile**. [Prove e limiti](release/evidence/yed1z-harness-review-verdict-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)
<!-- yed1z-harness-review-verdict-2026-12-11:end -->

## Storico delle consegne

Le consegne sotto appartengono ai rispettivi runtime e non descrivono lo stato attuale.

<!-- yed1z-harness-review-discovery-2026-12-11:start -->
**11 dicembre 2026 · Individuazione delle ricevute del revisore, verifica in corso.**

Sul runtime `8c0e7c6d347c` le cinque letture attraverso quattro provider e il worker della missione sono riusciti. La revisione è fallita: il contesto ridotto ometteva gli identificativi delle ricevute, richiesti dal lettore. La correzione conserva un indice compatto e offre la scoperta paginata nello scope corrente, senza ripetere gli effetti o modificare il verdetto precedente. L'estensione originale deve ancora essere aggiornata; il browser JavaScript resta indisponibile. [Difetto e criteri](docs/evidence/HARNESS-REVIEW-DISCOVERY-2026-12-11.md).
<!-- yed1z-harness-review-discovery-2026-12-11:end -->

<!-- yed1z-harness-context-floor-2026-12-11:start -->
**11 dicembre 2026 · Contesto minimo e ricevute senza codifica ridondante, verifica in corso.**

Il runtime `50f386a1caac` ha verificato cinque letture attraverso quattro provider. La missione successiva ha completato scrittura e comando approvati, ma il worker si è fermato dopo la settima ricevuta. La riproduzione esatta distingue due cause: il calcolo saltava il prefisso minimo e il trasporto codificava ripetutamente il JSON delle osservazioni. La correzione verifica il minimo obbligatorio ed elimina una codifica solo quando il contenuto è preservato byte per byte. Nessun aumento della finestra o della riserva di risposta. Gli effetti precedenti restano conservati. [Diagnosi e criteri](docs/evidence/HARNESS-CONTEXT-FLOOR-2026-12-11.md).
<!-- yed1z-harness-context-floor-2026-12-11:end -->

<!-- yed1z-harness-rolling-context-2026-12-11:start -->
**11 dicembre 2026 · Budget del contesto a ogni passaggio, verifica in corso.**

Il runtime `b8d089244866` ha completato sei operazioni del worker, inclusi scrittura e comando approvati, ma il contesto ha impedito la chiamata successiva. Le ricevute restano valide e gli effetti non vengono ripetuti. Il completamento richiede il ricalcolo del prefisso facoltativo e la misura della richiesta preparata dal trasporto, oltre a missione, revisione e riconnessione concluse. [Difetto e criteri](docs/evidence/HARNESS-ROLLING-CONTEXT-2026-12-11.md).
<!-- yed1z-harness-rolling-context-2026-12-11:end -->

<!-- yed1z-harness-review-evidence-2026-12-11:start -->
**11 dicembre 2026 · Ricevute canoniche per la revisione, verifica in corso.**

Sul runtime `6a0c764d7478` piano, worker, scrittura e comando approvati hanno funzionato. La revisione ha segnalato un effetto non descritto nel prompt di collaudo e l'assenza dell'output canonico del terminale nel proprio contesto. Il test viene corretto usando nuovi file, conservando gli effetti già completati. Il coordinatore rende consultabili al revisore le ricevute correnti autorizzate con provenienza ed estratti dichiarati. La consegna richiede ancora qualifica, missione riuscita, riconnessione e attivazione dell'estensione. [Diagnosi e criteri](docs/evidence/HARNESS-REVIEW-EVIDENCE-2026-12-11.md).
<!-- yed1z-harness-review-evidence-2026-12-11:end -->

<!-- yed1z-harness-mission-contract-2026-12-11:start -->
**11 dicembre 2026 · Contratto del piano nelle missioni, verifica in corso.**

Il runtime `fd6933fcbeac` ha completato le otto prove funzionali di lettura e ricerca nella stessa conversazione. La missione è fallita con `PLAN_REPAIR_EXHAUSTED`: lo schema del trasporto CLI non rappresentava il piano richiesto dal coordinatore. Nessun worker, approvazione o effetto è stato avviato. La correzione distingue piano, risposta e revisione nel trasporto comune e mantiene l'ammissione e le approvazioni esistenti. Il nuovo candidato deve superare la qualifica e la missione reale prima della chiusura. [Difetto e criteri di verifica](docs/evidence/HARNESS-MISSION-CONTRACT-2026-12-11.md).
<!-- yed1z-harness-mission-contract-2026-12-11:end -->

<!-- yed1z-harness-context-closure-2026-12-11:start -->
**11 dicembre 2026 · Correzione del budget dei risultati strutturati, qualifica in corso.**

Il collaudo del runtime `4b6279b55124` ha verificato cinque letture nella stessa conversazione passando da Qwen ad Antigravity, Claude, Codex e di nuovo Qwen, più un comando approvato ed eseguito una sola volta. La successiva ricerca Claude ha fallito con `CONTEXT`: il compattatore gestiva `output` testuale ma non gli estratti web e gli altri risultati JSON strutturati. La correzione conserva ricevute, argomenti e metadati operativi e dichiara gli estratti parziali senza aumentare la finestra del modello. Il nuovo candidato richiede qualifica e collaudo propri; le prove precedenti restano attribuite ai byte originali. Il comando già riuscito non va ripetuto. JavaScript isolato rimane indisponibile; nessun ulteriore intervento amministrativo è richiesto per questa consegna. [Difetto, correzione e criteri di verifica](docs/evidence/HARNESS-CONTEXT-CLOSURE-2026-12-11.md).
<!-- yed1z-harness-context-closure-2026-12-11:end -->

<!-- yed1z-harness-parity-2026-12-11:start -->
**11 dicembre 2026 · Completamento della parità: sito e runner aggiornati, collaudo live in corso.**

Il candidato applicativo `57d5e116f7a0`, runtime `4b6279b55124`, ha superato 1.241 test, 71 controlli Chromium, riproduzione dei bundle, upgrade/rollback isolato e prove Desktop reali P1/P2/S2. Sito e sei registrazioni dei runner su quattro macchine remote sono stati aggiornati alle 12:25 Europe/Rome, preservando chiavi, registro, permessi e journal. I tre operatori hanno ricevuto la concessione amministrativa alle missioni sui tre profili cloud già connessi, senza nuovi login o crediti. HTML e PDF pubblici sono qualificati. Il browser JavaScript resta **indisponibile e non qualificato**; il suo fallimento non blocca più il rilascio del nucleo dell'harness. Il collaudo pubblico dei provider e il riavvio dell'estensione originale restano da concludere. La consegna sotto documenta la baseline precedente, ancora installata nell'estensione. [Matrice e stato del lavoro](docs/evidence/HARNESS-PARITY-2026-12-11.md).
<!-- yed1z-harness-parity-2026-12-11:end -->

<!-- yed1z-harness-kernel-2026-12-11:start -->
**11 dicembre 2026 · Kernel comune degli strumenti e controllo del workspace.**

La chat usa un catalogo comune per letture, ricerche, modifiche, comandi configurati e web. Gli argomenti sono validati prima degli effetti; le proposte manuali attendono approvazione. Ricevute e contesto conservano destinazione, modello e tentativo, separando i report storici dal candidato attuale. Il sorgente `7f7c0115480b` riproduce il runtime `53e561c8411b` osservato sul sito e nell’estensione installata. Il commit dei bundle verificati è `59a948c73ad7`. Superati 1196 test automatici e 71 controlli Chromium; il verbale separa prove live, fixture e restore isolato. Il canary precedente resta registrato come fallito. [Prove](release/evidence/yed1z-harness-kernel-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)
<!-- yed1z-harness-kernel-2026-12-11:end -->

**11 dicembre 2026 · Workspace della conversazione in produzione.**

La chat mostra il server e il percorso effettivo accanto al titolo. Il coordinatore protegge gli invii da una scheda con destinazione superata. Una bozza riferita a un’altra cartella chiede conferma esplicita. Il sito e l’estensione installata su 01-EVO-X3 servono la release di sicurezza `57bb42008277`, digest `497e99223af9`. Superati 1057 test e 71 controlli Chromium. [Prove](release/evidence/yed1z-workspace-safety-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

Il candidato strumenti `4a905f9` è disponibile nei sorgenti di main. La prova SSH su Server-Dev-RPC ha trovato il percorso segnalato sotto RPC_GATEWAY. La prova di aggiornamento e ritorno alla versione precedente ha conservato chat, bozza e ricevuta. La generazione sulla sottoscrizione Codex in sola quota inclusa è ancora da qualificare. [Verbale del candidato](release/evidence/yed1z-workspace-turns-2026-12-11/validation.json)

**11 dicembre 2026 · Registro unico delle macchine in Gestisci server.**

Gestisci server raggruppa le registrazioni per macchina. Ogni riga presenta il nome del server e l’azione per verificarne il collegamento. Dal commit `85fc93df19ad` si ricostruisce il runtime `4a6c33d37347`. Superati 1054 test locali e 71 controlli Chromium. Verificato il VSIX in VS Code Server e Desktop Linux 1.146.0. Il sito serve questa build. Su 01-evo-x3, un client VS Code Server 1.146.0 ha attivato il pacchetto installato alle 01:35:16 (ora italiana). Su sito e webview VS Code la pagina elenca cinque macchine in ordine alfabetico, ciascuna con il pulsante di verifica. Le sette registrazioni e le deleghe sono state confrontate prima e dopo la pubblicazione. Ogni comando Apri file ha mostrato la radice della macchina selezionata. Le cinque verifiche del collegamento hanno confermato la macchina attesa. GitHub Actions ha completato la verifica. [Prove](release/evidence/yed1z-unified-server-page-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**11 dicembre 2026 · Collegamento del VPS e accesso del team alle radici.**

Il coordinator riconosce le installazioni Node compatibili nella home del runner SSH e permette di autorizzare il team a usare la radice iniziale del server. Dal commit `65a46d618856` si ricostruisce il runtime `7ac214b945d7`. Superati 1048 test locali e 71 controlli Chromium. Verificato il VSIX in VS Code Server e Desktop Linux 1.146.0. Il sito serve questa build. Su 01-evo-x3, VS Code 1.150.0 ha attivato il pacchetto alle 01:05:30 (ora italiana). La Home presenta le cinque macchine in ordine alfabetico. Il collaudo ha aperto ciascuna scheda e verificato l’albero, inclusa la home di Server-VPS. Per i tre utenti sono state verificate tutte le 15 combinazioni di accesso a radice e destinazione della chat. GitHub Actions ha superato tutti i 1.048 test, lo smoke test e il packaging del VSIX usando i convertitori PDF/DOCX nel profilo Ubuntu dedicato. [Prove](release/evidence/yed1z-server-team-access-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**11 dicembre 2026 · Catalogo server in ordine alfabetico.**

La Home e il registro ordinano i nomi delle macchine con le regole della lingua attiva e i numeri in ordine naturale. La selezione conserva la registrazione e la relativa radice. Da Aggiungi server un amministratore può importare più alias SSH dal coordinator e vedere quali sono già registrati. Dal commit `a2da119405b4` si ricostruisce il runtime `04c610e59213`. Superati 1046 test locali e 71 controlli Chromium. Verificato il VSIX in VS Code Server e Desktop Linux 1.146.0. Il sito serve questa build. Su 01-evo-x3, VS Code 1.150.0 ha attivato il pacchetto alle 00:41:56 (ora italiana). In produzione sono state osservate 5 macchine nella Home e 7 registrazioni attive nel registro, in ordine alfabetico. ServerDevRPC ha restituito l’albero della radice registrata. ServerVPS è registrato e attende il collegamento SSH. Il CI del pacchetto riporta 4 test PDF/DOCX già falliti nella revisione precedente e 2 test saltati. [Prove](release/evidence/yed1z-server-order-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**11 dicembre 2026 · Accesso alla cartella iniziale del server.**

Il catalogo, lo storico e l’Explorer segnalano quando l’utente può consultare le conversazioni ma una cartella privata preesistente protegge la radice iniziale del server. La creazione di chat su quella radice è disabilitata. Dal commit `70a623c7ad7d` si ricostruisce il runtime `b3ea3a5096a9`. Superati 1042 test. In Chromium sono passati due scenari del nuovo flusso a 1.366 e 360 px e 69 verifiche con il bootstrap del coordinator precedente. Il VSIX è stato verificato in VS Code Server e Desktop Linux 1.146.0. Il sito serve questa build. Su 01-evo-x3, VS Code 1.150.0 ha attivato il pacchetto alle 00:31:15 (ora italiana). Il coordinator ha restituito lo storico per 3 macchine e l’albero per 2. Una conversazione privata di prova risultava solo su 02-EVO-X3 ed è stata eliminata. Su 01-EVO-X3 il catalogo ha segnalato la cartella iniziale riservata e ha preservato l’accesso allo storico. Il CI del pacchetto riporta 4 test PDF/DOCX già falliti nella revisione precedente e 2 test saltati. [Prove](release/evidence/yed1z-server-root-access-2026-12-11/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**11 dicembre 2026 · Conversazioni e file per server.**

Dalla Home si sceglie una macchina e si accede alle sue conversazioni. L’albero si apre dalla radice del server. Le chat già presenti nelle diverse registrazioni della stessa macchina sono consultabili nello storico. Dal commit `9895097997e4` si ricostruisce il runtime `e8814370fa13`. Superati 1040 test. In Chromium sono passati due scenari del nuovo flusso a 1.366 e 360 px e 69 verifiche con il bootstrap del coordinator precedente. Il VSIX è stato verificato in VS Code Server e Desktop Linux 1.146.0. Il sito serve questa build. Su 01-evo-x3, VS Code 1.150.0 ha attivato il pacchetto alle 00:21:49 (ora italiana). Il coordinator ha restituito lo storico per 3 macchine e l’albero per 2. Una conversazione privata di prova risultava solo su 02-EVO-X3 ed è stata eliminata. Su 01-EVO-X3 un vincolo privato preesistente copre la home e impedisce l’accesso ad altri utenti. Il CI del pacchetto riporta 4 test PDF/DOCX già falliti nella revisione precedente e 2 test saltati. [Prove](release/evidence/yed1z-server-conversations-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**10 dicembre 2026 · Selezione del server e della cartella.**

La Home raggruppa i progetti per macchina. Le registrazioni con radici diverse sullo stesso server restano selezionabili nel modulo del progetto. Nel collaudo con due ambienti aventi la stessa home, la cartella è stata creata sul server scelto. Dal commit `6f896c2509bb` si ricostruisce il runtime `c1b73ef77ae3`. Superati 1032 test e 69 controlli Chromium. Il VSIX è stato verificato in VS Code Server 1.146.0. Il sito serve questa build. Su 01-evo-x3, VS Code 1.150.0 ha attivato il pacchetto alle 23:54:50 (ora italiana). Il collaudo operativo ha creato le due cartelle di prova del progetto e della chat su 02-EVO-X3 e ne ha verificato l’assenza sugli altri due nodi. Il CI del pacchetto riporta 4 test PDF/DOCX già falliti nella revisione precedente e 2 test saltati. [Prove](release/evidence/yed1z-server-destination-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**10 dicembre 2026 · Consultazione della documentazione in chat.**

La richiesta «sfoglia la docs» riprende la ricerca pubblica della conversazione. Nella verifica del lettore, la frase dello screenshot ha aperto 5 pagine ufficiali di Robinhood Chain. Il riquadro delle fonti indica quali pagine sono state lette. Dal commit `3e35c53e360e` si ricostruisce il runtime `8fd3ab6e94d1`. Superati 1025 test e 69 controlli Chromium. Il VSIX è stato verificato in VS Code Server 1.146.0. Il sito serve questa build. Su 01-evo-x3, VS Code 1.150.0 ha attivato il pacchetto alle 23:32:41 (ora italiana). In chat diretta su Codex GPT-6.2-Astra, la ricevuta del secondo turno registra l’apertura di una pagina. Nella risposta di 5312 caratteri compaiono 7 collegamenti alla documentazione e 5 temi tecnici. Il controllo successivo ha verificato titolo e risposta HTTP 200 di tutti i collegamenti. Il CI GitHub del pacchetto registra quattro errori PDF/DOCX già presenti nella qualifica precedente e due test saltati. [Prove](release/evidence/yed1z-docs-followup-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Rilascio del 10/12/2026 Europe/Rome · Server e progetti.**

I nuovi progetti partono dalla radice autorizzata del server. Ogni chat può scegliere una propria sottocartella. La Home mostra il catalogo comune e, nelle finestre desktop locali, il PC dell’utente. I modelli possono riprendere le prove del turno precedente e ricevere righe selezionate dal diff. In chat diretta è possibile accodare il prossimo messaggio.

Il commit `783035aabe04` riproduce il runtime `7d9c0b73c880`. Superati 1.023 test, 69 controlli Chromium e il flusso su VS Code Server 1.146.0 con il VSIX candidato. Il sito pubblico e il gateway locale servono lo stesso runtime. Il catalogo autenticato espone cinque server. Il nuovo extension host di VS Code 1.150.0 su 01-EVO-X3 ha attivato YED1Z alle 23:08. [Prove di qualifica e rollout](release/evidence/yed1z-server-chat-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 10/12/2026 Europe/Rome.**

Le richieste di ricerca web e di documentazione pubblica partono automaticamente. Il coordinator cerca prima dell’inferenza e passa gli estratti osservati al modello selezionato. Il globo controlla il singolo messaggio.

Il sito serve il runtime `fa76b5c3e141`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 945 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Sul sito Cooper ha chiesto documentazione senza premere il globo e ha ricevuto fonti e risposta con Qwen Gufo. Il rapporto riporta l’esito di ciascuna prova cloud. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-web-search-chat-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 10/12/2026 Europe/Rome.**

L’interfaccia chiama **Cartella di lavoro** lo spazio che raccoglie conversazioni, squadra e impostazioni. La Home mostra il percorso dei file collegati o lo stato **Nessuna cartella collegata**. I comandi per rinominare e rimuovere indicano esplicitamente che si applicano in YED1Z.

Il sito serve il runtime `68295a1c59ec`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 946 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato con le chiavi di Cooper e Math. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-working-folder-labels-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 10/12/2026 Europe/Rome.**

Il selettore mostra il catalogo delle connessioni autorizzate. I gruppi cloud e locali partono chiusi e la ricerca apre i risultati. In chat il ragionamento parte da **Basso** quando il modello offre `low`. Il coordinator aggiorna la disponibilità dai cataloghi e conserva l’ultimo elenco completo in caso di errore.

Il sito serve il runtime `ba013c2fb9ee`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 946 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il catalogo Claude aggiornato in produzione include Fable 5.2, rilevato dalla CLI durante il controllo periodico. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-provider-catalogues-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 10/12/2026 Europe/Rome.**

Claude Code mostra **Opus 5.5**, **Sonnet 5.5** e **Haiku 5.5**. Il runtime dell’abbonamento invoca gli ID completi mentre le conversazioni salvate conservano la propria rotta. Il collaudo ha verificato l’argomento della CLI con una fixture, senza generare su Claude in produzione.

Il sito serve il runtime `109486c84a80`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 945 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-claude-versions-2026-12-10/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 23:12 Europe/Rome.**

Nel selettore modelli, le righe del catalogo tengono l’altezza del contenuto. **Modello automatico** ha più spazio sopra e sotto il testo. La verifica misura i margini con il catalogo scorrevole sul sito e in VS Code.

Il sito serve il runtime `0be330bf77ae`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 945 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-auto-card-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 23:08 Europe/Rome.**

Da **Nuovo progetto** in VS Code, **Scegli cartella su questo computer** collega la directory scelta al progetto. Il collaudo ha usato una chiave operatore, il selettore nativo e una missione con approvazione manuale. L’estensione ha creato la cartella di prova sul proprio host e la sessione è scaduta dopo l’arresto dell’host di test. La prova in VS Code ha usato Linux.

Il sito serve il runtime `708a729382b1`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 945 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-editor-session-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 22:48 Europe/Rome.**

Il selettore apre il catalogo con ricerca, filtri e modelli raggruppati. La scheda **Se il modello è occupato** raccoglie le scelte, l’attesa e le alternative. I passaggi fra le schede conservano la ricerca e le modifiche in corso. **Applica alla chat** aggiorna le regole del modello corrente.

Il sito serve il runtime `55662411072a`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 944 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-picker-redesign-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 22:28 Europe/Rome.**

Nel selettore modelli la sezione **Se il modello è occupato** mostra le tre scelte direttamente. La spunta per salvare il predefinito del progetto ha una riga dedicata. L’avviso sulla chat corrente appare sulla singola scelta di Claude quando la spunta è attiva.

Il sito serve il runtime `8bc5d2bd2f6f`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 944 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-routing-ui-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 22:19 Europe/Rome.**

Nel dialogo Contesto della chat, **Compatta contesto** occupa tutta la riga. Il composer e i campi di scrittura conservano il contorno quando ricevono il cursore. I pulsanti e le caselle di selezione mostrano il focus da tastiera.

Il sito serve il runtime `d9e58e4f409f`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 944 test, 62 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-context-style-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 22:09 Europe/Rome.**

La freccia **Indietro** è nella testata, accanto a **Home**. Chiude l’anteprima di un file, risale dal dettaglio di una missione al percorso del progetto e permette di tornare dalla chat alle conversazioni e ai progetti. La scritta di stato sotto il composer è stata rimossa. Avvisi e approvazioni che richiedono un’azione compaiono sopra il campo.

Il sito serve il runtime `88ec26eedd2a`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 944 test, 61 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-navigation-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 20:31 Europe/Rome.**

Nei pannelli stretti, **File** raccoglie il collegamento dei modelli e le impostazioni del progetto. **Visualizza** contiene lingua e tema. L’intestazione della chat lascia spazio al titolo e alle azioni della conversazione. La schermata della chat vuota e il composer hanno gli stessi margini. Cambiare larghezza mantiene visibile l’ultima risposta durante la lettura in fondo, e conserva la posizione durante la lettura dei turni precedenti.

I dialoghi lunghi mantengono titolo e chiusura visibili durante lo scorrimento. Il selettore modelli allinea ricerca, filtri, elenco e regole. La freccia Indietro compare nei passaggi con una schermata precedente.

Il sito serve il runtime `49bf489691e8`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 943 test, 61 scenari Chromium e la prova in VS Code 1.146.0 a 297 px. Il sito pubblico è stato controllato a 320 e 1440 px. L’API Qwen di Cooper ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-frontend-audit-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 19:54 Europe/Rome.**

Funboy, Cooper e Math possono associare progetti **Del team** con gli stessi partecipanti alla stessa cartella o a una sua sottocartella. La cartella di Test Cooper resta `/home/funboy`. I progetti privati usano cartelle separate. Le chat private restano visibili al loro autore.

Il sito serve il runtime `a487e3f6ae17`. Il VSIX corrispondente è installato su 01-EVO-X3. Math e Cooper hanno confermato le associazioni sul sito e Funboy ha associato la stessa sottocartella via API. L’API Qwen di Cooper ha risposto in JSON e SSE. Superati 943 test, 61 scenari Chromium e la prova di associazione in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-team-folders-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 19:41 Europe/Rome.**

La creazione di un progetto può partire senza un target. Il selettore del server apre la cartella corrente e offre **Nuova cartella**. Le cartelle distinte possono convivere sulla stessa macchina. Le missioni già avviate conservano la propria destinazione. In una finestra VS Code locale si può scegliere o creare una cartella del PC e aprirla nell’Explorer. Il percorso è salvato dall’estensione per l’utente e il progetto. Gli strumenti sui file richiedono un runner autorizzato.

Il sito serve il runtime `3baea81b649d`. Il VSIX corrispondente è installato su 01-EVO-X3. Creazione verificata sui runner Strix02 e RTX 3090. La scelta locale è coperta da prove del bridge su un filesystem di test. Cooper ha aperto il selettore sul sito e la sua chiave ha ricevuto risposte Qwen in JSON e SSE. Superati 942 test, 61 scenari Chromium e la prova del selettore remoto in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-project-folders-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 18:35 Europe/Rome.**

Funboy, Cooper e Math vedono le stesse azioni di gestione per i modelli condivisi. Il gateway verifica i permessi di modifica, priorità, archiviazione e rimozione. Il titolare gestisce il login e la sostituzione delle credenziali. Alias pubblici, account dei motori configurati e operazioni in corso sono protetti.

Il sito serve il runtime `e602dc1087f2`. Il VSIX corrispondente è installato su 01-EVO-X3. I menu di Codex e Claude sono stati aperti con le tre identità sul sito. In produzione Antigravity è senza account attivi. Le tre CLI sono state provate con profili di test nell’editor. Rimozione e archiviazione sono state esercitate su fonti isolate. La chiave di Cooper ha ricevuto risposte Qwen in JSON e SSE. Superati 937 test, 61 scenari Chromium e la prova in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-team-model-management-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 18:23 Europe/Rome.**

Il sito e l’estensione mostrano le connessioni YED1Z senza il blocco di configurazione Copilot. La ricerca web si usa nella chat YED1Z. Il tool Copilot e il relativo download sono stati rimossi. L’API Qwen di Cooper ha risposto in JSON e SSE con la sua chiave.

Il sito serve il runtime `3f96d726b700`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 934 test, 61 scenari Chromium e la prova della pagina connessioni in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-remove-copilot-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 17:21 Europe/Rome.**

**Avvia una missione in background** è disponibile nelle impostazioni della prossima missione. Puoi indicare durata e criteri di completamento. Le approvazioni persistono e si riferiscono alla proposta esatta. La ripresa automatica controlla checkpoint, permessi, scadenza e ricevute.

Il sito serve il runtime `64cf47d56a79`. Il VSIX corrispondente è installato su 01-EVO-X3. I runner Strix02 e RTX 3090 hanno integrato due checkout isolati ciascuno e verificato i simboli del candidato. Cooper ha completato una missione in background sul sito e l’API Qwen per Copilot ha risposto in JSON e SSE. Superati 934 test, 61 scenari Chromium e la prova in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-background-missions-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 16:18 Europe/Rome.**

Una richiesta di modifica usa il modello scelto nella chat. Per i profili testuali il coordinator traduce le proposte in operazioni sul workspace e applica il criterio **Manuale** o **Automatica** impostato nella chat.

Il sito serve il runtime `5847551139ca`. Il VSIX corrispondente è installato su 01-EVO-X3. Sul sito pubblico Cooper ha approvato modifiche in un workspace temporaneo con Qwen4 35B A3B Uncensored, Claude Haiku, Gemini 4 Hydrogen. Il runner ha verificato la creazione delle cartelle. Prove con approvazione automatica e verifica del contenuto del file superate con Claude Haiku, Gemini 4 Hydrogen. L’API Qwen per Copilot ha risposto in JSON e SSE. Superati 929 test, 61 scenari Chromium e la prova in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-selected-workspace-final-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 15:42 Europe/Rome.**

Il composer mostra **Approvazioni** con **Manuale** e **Automatica**. Una richiesta di modifica avvia il lavoro nel workspace e usa, quando necessario, il modello locale configurato. La selezione del modello per le risposte resta salvata.

Il sito serve il runtime `ce51407f5615`. Il VSIX corrispondente è installato su 01-EVO-X3. Sul sito pubblico Cooper ha approvato una creazione di cartella in un workspace temporaneo senza ricette di verifica. Il coordinator ha verificato il percorso creato. L’API Qwen per Copilot ha risposto in JSON e SSE. Superati 929 test, 61 scenari Chromium e la prova in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-composer-approvals-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 15:20 Europe/Rome.**

I modelli cloud con quota limitata si possono scegliere. La chat diretta tenta un’alternativa autorizzata o il modello locale predefinito. Il turno indica il modello che ha risposto e la preferenza della conversazione resta salvata.

Il sito serve il runtime `7b6c7a195810`. Il VSIX corrispondente è installato su 01-EVO-X3. La prova pubblica con Cooper ha commutato da GPT-6-Luna a Qwen4 35B A3B Uncensored in una sola inferenza. L’API Qwen per Copilot ha risposto in JSON e SSE. Superati 929 test, 61 scenari Chromium e la prova in VS Code 1.146.0. [Evidenze](release/evidence/yed1z-quota-fallback-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento operativo del 09/12/2026 alle 14:57 Europe/Rome.**

Il gateway serve le connessioni cloud del team a Funboy, Cooper e Math. Claude Haiku e Gemini 4 Hydrogen hanno completato quattro chat di collaudo con le chiavi di Cooper e Math. Il selettore pubblico li offre a entrambe le identità. Il profilo Codex compare anche nel team. Al momento del collaudo la quota settimanale era allo 0% con ripristino previsto il 10/12/2026 alle 09:09. Il runtime rileva inoltre crediti extra disponibili. L’uso incluso richiede saldo extra a zero e attestazione della ricarica automatica disattivata.

Il rollout della configurazione usa il runtime `418b5e685ac4`. Qwen ha risposto in JSON e streaming con una chiave di Cooper. [Evidenze](release/evidence/yed1z-team-cloud-live-2026-12-09/validation.json)

**Aggiornamento corrente del 09/12/2026 alle 14:39 Europe/Rome.**

Funboy, Cooper e Math vedono il catalogo cloud e l’elenco del team. I nuovi progetti propongono **Del team** e **Privato**. Il proprietario può cambiare la visibilità. Le chat private rimangono accessibili all’autore anche nei progetti del team. I progetti esistenti sono classificati come privati con gli inviti già presenti.

Il sito serve il runtime `418b5e685ac4`. Il VSIX corrispondente è installato su 01-EVO-X3. Superati 929 test, 61 scenari Chromium e la prova in VS Code 1.146.0. Il browser autenticato ha verificato catalogo, elenco del team e passaggio da condiviso a privato. L’API Qwen ha risposto in JSON e SSE con una chiave di Cooper. [Evidenze](release/evidence/yed1z-team-visibility-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento precedente del 09/12/2026 alle 14:18 Europe/Rome.**

Funboy, Cooper e Math ereditano dal coordinator le cinque destinazioni di lavoro registrate per tre server. Cooper ha associato una cartella a un progetto di collaudo dal portale. Le impostazioni del server sono riservate agli amministratori. Le chat seguono l’identità personale e la visibilità scelta dall’autore.

Il sito serve il runtime `8df5296bcd3d`. Gli asset del VSIX già installato su 01-EVO-X3 coincidono con quelli compilati per questa consegna. Superati 927 test e 61 scenari Chromium. Qwen ha risposto in JSON e streaming con una chiave di Cooper. [Evidenze](release/evidence/yed1z-team-workspaces-2026-12-09/validation.json)

**Aggiornamento precedente del 09/12/2026 alle 12:56 Europe/Rome.**

La Home mostra l’identità autenticata nella scelta del progetto e della conversazione. **Cambia utente** permette di entrare con un’altra chiave personale. Il ripristino automatico della Engine Room usa la propria chiave. Il browser della Control Room conserva la sessione scelta.

Il sito serve il runtime `e6049c3199b2`. Il VSIX corrispondente è installato su 01-EVO-X3. Le finestre VS Code già aperte possono caricarlo con **Developer: Reload Window**. Superati 925 test, 61 scenari Chromium e la prova in VS Code 1.146.0. Sul portale pubblico sono stati provati il cambio utente e il ripristino della Engine Room nello stesso browser. L’alias pubblico Qwen ha risposto in JSON e SSE. [Evidenze](release/evidence/yed1z-identity-home-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento precedente del 09/12/2026 alle 12:38 Europe/Rome.**

La barra superiore mostra l’identità connessa e apre **Le mie conversazioni**, **Impostazioni**, **Aspetto** ed **Esci**. Il progetto distingue le chat personali dalle chat condivise esplicitamente con il team.

Il sito serve il runtime `05ba71bc2600`. Il VSIX corrispondente è installato su 01-EVO-X3. Le finestre VS Code già aperte possono caricarlo con **Developer: Reload Window**. Superati 923 test, 60 scenari Chromium e la prova in VS Code 1.146.0. Il browser autenticato ha verificato il menu sul portale pubblico a 390 e 1.366 px. L’alias pubblico Qwen ha risposto in JSON e SSE. La configurazione cloud di produzione conserva la riserva al 5% e la condivisione dei profili nativi è disattivata. [Evidenze](release/evidence/yed1z-profile-menu-2026-12-09/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento precedente del 08/12/2026 alle 21:34 Europe/Rome.**

Codex, Claude e Antigravity usano una riserva predefinita del 5%. Al 95% di utilizzo di una finestra rilevata, le nuove chat dirette passano al modello locale configurato. La quota resta sconosciuta in assenza dei dati del provider. [Regole delle connessioni](docs/RC6-PROVIDERS.md)

Il runtime `0572ec68a88f` e il VSIX corrispondente sono installati su 01-EVO-X3. L'API pubblica Qwen ha risposto in JSON e streaming e il passaggio da Codex a Qwen4 35B è stato verificato in produzione. [Evidenze](release/evidence/yed1z-measured-reserve-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento precedente del 08/12/2026 alle 19:25 Europe/Rome.**

Le quote ufficiali di 5 ore e 7 giorni hanno una riserva predefinita del 10%. Una chat diretta può continuare sul modello locale configurato mentre la quota cloud è in riserva. Il cambio è visibile nella conversazione. Le connessioni native mantengono le sessioni ufficiali e mostrano quando serve l'intervento del titolare. [Dettagli delle connessioni](docs/RC6-PROVIDERS.md)

Il runtime `479f9fb5cccd` e il VSIX corrispondente sono installati su 01-EVO-X3. I risultati registrano la coda locale, le risposte osservate nella conversazione multimodello e i blocchi restituiti dai provider. [Evidenze](release/evidence/yed1z-quota-reconnect-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix)

**Aggiornamento precedente del 08/12/2026 alle 17:50 Europe/Rome.**

Le richieste mostrano l’autore e le risposte mostrano il provider e il modello effettivo. Il saluto in Chat diretta con modello selezionato chiama quell’inferenza. I messaggi di stato restano attribuiti al Servizio YED1Z. Il collaudo ha alternato Qwen, Codex, Antigravity, Claude Haiku e Qwen nella stessa conversazione. Qwen, Codex e Claude hanno risposto. La CLI di Antigravity richiede ancora la verifica Google. [Guida alla chat](docs/GUIDA-PRODOTTO.md#chat)

Superati 905 test, 58 scenari Chromium e la prova a pannello stretto in VS Code 1.146.0. Verificata la selezione sul sito pubblico e la risposta dell’API Qwen in JSON e streaming. Il runtime pubblico `7f4aff8612c5` corrisponde a `f0098a9abf05`. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte usa **Reload Window**. [Evidenze](release/evidence/yed1z-turn-provenance-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 17:39 Europe/Rome.**

Claude Haiku, Sonnet e Opus compaiono nel selettore della chat testuale del titolare del profilo Claude Code Pro. Il coordinator usa il binario ufficiale, rilegge l’identità prima della generazione e conserva la conversazione passando da un modello all’altro. Il profilo resta personale. Il collaudo pubblico ha completato Qwen, Codex, Claude Haiku e ancora Qwen, con la risposta precedente nel prompt di ciascun turno. Per Antigravity la CLI ufficiale richiede ancora la verifica Google. La risposta fallita offre **Accedi di nuovo** per il profilo usato. [Guida a Claude](docs/GUIDA-PRODOTTO.md#login-claude) · [Guida ad Antigravity](docs/GUIDA-PRODOTTO.md#login-antigravity)

Superati 904 test, 58 scenari Chromium e la prova a pannello stretto in VS Code 1.146.0. Verificata la selezione sul sito pubblico e la risposta dell’API Qwen in JSON e streaming. Il runtime pubblico `2b9f3767d6e6` corrisponde a `f21913bee4c9`. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte usa **Reload Window**. [Evidenze](release/evidence/yed1z-claude-personal-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 17:17 Europe/Rome.**

Il selettore Antigravity sceglie il modello direttamente quando ha un solo profilo utilizzabile o quando vale il profilo già fissato nella conversazione. La bozza resta nella stessa chat e il turno personale conserva la rotta scelta. Il collaudo pubblico ha alternato Qwen, Codex, Antigravity e di nuovo Qwen nello stesso thread, verificando il contesto assemblato per ciascun tentativo. Nel collaudo del turno Antigravity Google ha chiesto la verifica dell’account. Claude Pro continua ad aprire la sessione ufficiale. [Guida a selezione e routing](docs/GUIDA-PRODOTTO.md#routing)

Superati 896 test, 58 scenari Chromium e la prova a pannello stretto in VS Code 1.146.0. Verificata la selezione sul sito pubblico e la risposta dell’API Qwen in JSON e streaming. Il runtime pubblico `88f229ed4768` corrisponde a `8e1a0ae34d5c`. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte usa **Reload Window**. [Evidenze](release/evidence/yed1z-model-only-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 17:09 Europe/Rome.**

Il profilo Codex autorizzato completa la chat diretta con crediti extra consentiti. Google richiede ancora la verifica dell’account Antigravity e la chat mostra come completarla. Claude Code nella sessione personale mostra lo stato del login su VS Code e può ricevere la bozza tramite copia esplicita. **Rimuovi provider** presenta una conferma nel catalogo e in Account e connessioni e conserva lo storico. Le fonti del gateway pubblico e i lavori attivi sono protetti. [Guida a Codex](docs/GUIDA-PRODOTTO.md#login-codex) · [Guida a Claude](docs/GUIDA-PRODOTTO.md#login-claude) · [Guida alle connessioni](docs/GUIDA-PRODOTTO.md#account)

Superati 895 test, 58 scenari Chromium e la prova a pannello stretto in VS Code 1.146.0. Confermate l’API pubblica Qwen in JSON e streaming e le tre associazioni di Cooper. Il runtime pubblico `2a935a508eef` corrisponde a `d4a1d1d491e5`. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte usa **Reload Window**. [Evidenze](release/evidence/yed1z-provider-controls-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 16:50 Europe/Rome.**

**Account e connessioni** mostra una sola scheda per **Codex** e **Antigravity** quando esiste un profilo collegato. **Ragionamento**, accanto a **Modalità** e **Approvazioni**, mostra i livelli disponibili per il modello selezionato. Il profilo Qwen4 35B parte con il ragionamento disattivato. In **Squadra**, il contesto, le schede hardware e le fasi scorrono nello stesso pannello. [Guida a routing e livelli](docs/GUIDA-PRODOTTO.md#routing) · [Guida alla squadra](docs/GUIDA-PRODOTTO.md#controllare-squadra-task-e-approvazioni)

Superati 889 test, 58 scenari Chromium e la prova a pannello stretto in VS Code 1.146.0. Sul portale pubblico sono stati verificati le schede account, il layout, il catalogo Codex e un turno Qwen con il livello scelto. L’API Qwen risponde in JSON e streaming e conserva le tre associazioni di Cooper. Il runtime pubblico `48455b5afdcb` corrisponde a `bf7ef8139615`. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte usa **Reload Window**. [Evidenze](release/evidence/yed1z-connections-effort-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 16:37 Europe/Rome.**

**Tutti**, **Cloud** e **Locale** occupano l’intera larghezza del selettore in una sola riga. I profili personali isolati Antigravity e Codex possono servire la chat senza cartella di progetto. Quando si torna a un modello ordinario il selettore riprende la politica del progetto. Il collaudo con fixture controlla i prompt nel passaggio locale, Codex e locale nella stessa conversazione. In produzione la conversazione Qwen, Antigravity e Qwen ha conservato i prompt. Antigravity ha richiesto la verifica dell’account. YED1Z ha mostrato la richiesta di verifica e la chat è proseguita con Qwen.

Il profilo reale Codex segnala ancora crediti extra spendibili. Claude Pro usa la sessione personale ufficiale. [Guida a Codex](docs/GUIDA-PRODOTTO.md#login-codex) · [Guida a Claude](docs/GUIDA-PRODOTTO.md#login-claude)

Superati 885 test, 58 scenari Chromium e la prova a pannello stretto in VS Code 1.146.0. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Verificati Qwen pubblico in JSON e streaming e le tre associazioni di Cooper. Il runtime pubblico `0da9149cf4a7` corrisponde a `ed690376707f`. [Evidenze](release/evidence/yed1z-picker-switch-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 16:22 Europe/Rome.**

Codex entra nella chat testuale personale di YED1Z dal Web e da VS Code. Una prova HTTP con il processo app-server di test ha verificato la risposta anche senza cartella. In produzione, la CLI ha confermato il login ChatGPT, il catalogo e la presenza di crediti extra spendibili. La richiesta è stata bloccata prima dell’invio al modello. Per abilitare l’uso incluso servono l’assenza di crediti extra spendibili e la conferma del titolare che la ricarica automatica è disattivata. [Guida a Codex](docs/GUIDA-PRODOTTO.md#login-codex)

La CLI ufficiale di Claude ha risposto con Haiku usando l’abbonamento Pro. YED1Z apre il percorso personale attraverso il terminale o Controllo remoto. Sono verificati il comando e la partenza dal vero host VS Code con una fixture. La registrazione di una sessione remota sul servizio Anthropic resta da confermare. [Guida a Claude](docs/GUIDA-PRODOTTO.md#login-claude)

Superati 883 test, 58 scenari Chromium e la prova in VS Code 1.146.0. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Verificati Qwen pubblico in JSON e streaming e le tre associazioni di Cooper. Il runtime pubblico `906a60dd3546` corrisponde a `5fb5808d5566`. [Evidenze](release/evidence/yed1z-native-subscriptions-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 16:10 Europe/Rome.**

Chat, Agenti e Percorso mostrano il titolo salvato della conversazione. Le missioni conservano la richiesta originale, accessibile dai dettagli. Agenti, Conoscenza, Consegne e Workspace e Git condividono la stessa struttura e adattano le colonne allo spazio disponibile. Da **Workspace e Git** si apre direttamente l’elenco dei repository. Il runtime pubblico `fbf4e290a159` corrisponde a `b7ea569e44c1`.

In VS Code, Copilot Agent può allegare `#yed1z_web_search` e cercare usando il gateway YED1Z. VS Code chiede conferma per ogni query. Le richieste di documentazione riconosciute consultano le fonti ufficiali. Per le ricerche generiche, in produzione è attivo **DuckDuckGo**. La fonte effettiva compare accanto ai risultati. Verificati i risultati per NASA, GNU Make e GitHub Actions sul gateway pubblico e una citazione NASA in chat con Qwen. [Guida alla ricerca in Copilot](docs/GUIDA-PRODOTTO.md#cercare-sul-web-dalla-chat)

Superati 881 test e 58 scenari Chromium. Verificati layout sul sito pubblico e in VS Code 1.146.0, integrazione dello strumento con l’API dell’editor e risposta del gateway pubblico. La prova in VS Code usa un gateway di test. Resta la prova di una conversazione Copilot con account GitHub autenticato. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Verificati catalogo Qwen, risposte JSON e SSE e le tre associazioni API di Cooper. [Evidenze](release/evidence/yed1z-project-search-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 16:03 Europe/Rome.**

Chat, Agenti e Percorso mostrano il titolo salvato della conversazione. Le missioni conservano la richiesta originale, accessibile dai dettagli. Agenti, Conoscenza, Consegne e Workspace e Git condividono la stessa struttura e adattano le colonne allo spazio disponibile. Da **Workspace e Git** si apre direttamente l’elenco dei repository. Il runtime pubblico `5abd9afdcd7a` corrisponde a `8b71182c8b2b`.

In VS Code, Copilot Agent può allegare `#yed1z_web_search` e cercare usando il gateway YED1Z. VS Code chiede conferma per ogni query. Le richieste di documentazione riconosciute consultano le fonti ufficiali. Per le altre ricerche è usato il motore indicato nel composer. [Guida alla ricerca in Copilot](docs/GUIDA-PRODOTTO.md#cercare-sul-web-dalla-chat)

Superati 880 test e 58 scenari Chromium. Verificati layout sul sito pubblico e in VS Code 1.146.0, integrazione dello strumento con l’API dell’editor e risposta del gateway pubblico. La prova in VS Code usa un gateway di test. Resta la prova di una conversazione Copilot con account GitHub autenticato. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Verificati catalogo Qwen, risposte JSON e SSE e le tre associazioni API di Cooper. [Evidenze](release/evidence/yed1z-project-workspace-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 15:45 Europe/Rome.**

**Collega un account** presenta Claude Code con la stessa scheda di Codex e Antigravity. Il selettore e il catalogo indicano **Cloud** per Codex e Claude Code. La richiesta «Cerca le docs di Robinhood Chain online» completata con Qwen 3.8 Gufo restituisce le fonti ufficiali e gli estratti osservati. Gli abbonamenti personali Codex e Claude Code si aprono nel terminale. Il runtime pubblico `ff0b3c2bb447` corrisponde a `c79a888654b5`. [Guida a Codex e Claude](docs/GUIDA-PRODOTTO.md#login-codex)

Superati 877 test e 58 scenari Chromium. Verificate schede e badge sul sito pubblico e in VS Code 1.146.0. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Verificati catalogo Qwen, risposte JSON e SSE con credenziale operatore e le tre associazioni API di Cooper. [Evidenze](release/evidence/yed1z-docs-search-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 15:33 Europe/Rome.**

Nelle domande, le righe sopra e sotto il testo hanno più contrasto in entrambi i temi. **Codex** e **Claude Code** aprono il terminale personale dal selettore modelli e dal catalogo in VS Code. Dal Web si può copiare il comando per la sessione SSH. I due login ufficiali su 01-EVO-X3 sono attivi. La regola di solo uso incluso protegge l’invio dalla chat e dalle missioni. Il runtime pubblico `de24caeb378f` corrisponde a `166dc3327a36`. [Guida a Codex e Claude](docs/GUIDA-PRODOTTO.md#login-codex)

Superati 874 test e 58 scenari Chromium. Verificati in VS Code 1.146.0 l’apertura del terminale con modello e cartella corretti tramite fixture. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Il catalogo Qwen pubblico e le tre associazioni API di Cooper sono stati verificati. [Evidenze](release/evidence/yed1z-personal-cli-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 15:20 Europe/Rome.**

Su `/control`, senza sessione, si apre il dialogo di accesso con chiave personale. Il dialogo conserva la schermata di accesso dopo **Esc** e dopo una chiave errata. In **Condividi nel progetto**, il contatore e il pulsante **Pubblica nota** hanno una riga di azioni dedicata. Il runtime pubblico `385c79ab3a72` corrisponde a `7e30a89813a4`.

Verificati accesso anonimo, accesso con chiave e spaziatura nel browser reale. Superati 871 test e 58 scenari Chromium. Il VSIX corrispondente è stato verificato in VS Code 1.146.0 ed è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. [Evidenze](release/evidence/yed1z-login-share-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 15:04 Europe/Rome.**

Il pannello **Misure** di domande e risposte mostra i dati del turno senza la riga **Fonte provider**. Il runtime pubblico `7d5e0d348dc1` corrisponde a `ef5423e7d94b`.

Verificato sul sito pubblico e in italiano e inglese su Chromium e VS Code. Superati 871 test e 56 scenari Chromium. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. [Evidenze](release/evidence/yed1z-metrics-caption-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 14:59 Europe/Rome.**

**Engine Room** nella barra superiore della Control Room apre la dashboard hardware Quantum // Halo nel browser. Su Web apre una nuova scheda e conserva la conversazione aperta con la sua bozza. In VS Code apre la dashboard del gateway configurato. Nelle finestre strette il collegamento è riconoscibile dall’icona del server. Il runtime pubblico `16834fb8c74a` corrisponde a `5f669e5c07ad`.

Il collegamento e il ritorno alla Control Room sono stati verificati sul sito pubblico. Superati 871 test, 56 scenari Chromium e la prova nel pannello VS Code 1.146.0 da 297 px. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Il backup privato conserva stato, configurazione systemd e VSIX precedente. [Evidenze](release/evidence/yed1z-engine-room-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 14:51 Europe/Rome.**

Domande e risposte hanno un’intestazione e un piè di pagina separati dal testo. Il mittente della risposta è **YED1Z** e il riquadro mantiene modello, account e sede dell’inferenza. Nel piè di pagina **Condividi** apre la conferma di condivisione, **Risposta** apre i dettagli del turno e **Misure** mostra su richiesta i dati disponibili. Riaprire una chat parte dall’ultimo scambio e conserva la bozza. Il runtime pubblico `5da4a4f4dd2b` corrisponde a `991b1e7430cd`.

Superati 871 test, 56 scenari Chromium e la prova nel pannello VS Code 1.146.0 da 297 px. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. Catalogo, risposta JSON e SSE dell’alias di Cooper verificati con la chiave dell’operatore. Il backup privato conserva stato, configurazione systemd e VSIX precedente. [Evidenze](release/evidence/yed1z-message-layout-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 14:38 Europe/Rome.**

La chat esegue la ricerca Web autorizzata anche con i modelli locali che supportano gli strumenti. Su Qwen 3.8 Gufo la ricerca è stata osservata fra la chiamata strutturata e il turno che usa i risultati. La Control Room e VS Code mostrano attività, fonti e sintesi del provider in pannelli separati. Il runtime pubblico `da5baf3aa8b6` corrisponde a `9bb225c8d9fe`. [Come usare la ricerca](docs/GUIDA-PRODOTTO.md#cercare-sul-web-dalla-chat).

Superati 870 test, 55 scenari Chromium e la prova nel pannello VS Code 1.146.0. Il VSIX corrispondente è installato su 01-EVO-X3. Nelle finestre già aperte esegui **Developer: Reload Window**. L’alias Qwen pubblico ha completato la chiamata strumento e la risposta SSE con la credenziale dell’operatore. Le tre associazioni API di Cooper sono state verificate attraverso la distribuzione. Il backup privato conserva stato, configurazione systemd e VSIX precedente. [Evidenze](release/evidence/yed1z-local-tools-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 14:23 Europe/Rome.**

Il selettore e il catalogo mostrano **Claude Opus, Sonnet e Haiku** come scelte per il terminale personale. VS Code apre la CLI con il modello scelto e il portale mostra il comando equivalente. I modelli **Codex** rilevati tornano visibili nel selettore con lo stato di invio sospeso. La politica che esclude l’uso a consumo e la configurazione del team mantengono gli stessi byte. Il runtime pubblico `efaf7cea6c8d` corrisponde a `71424a8971f4`. [Guida ai collegamenti](docs/GUIDA-PRODOTTO.md#login-claude).

La suite ha superato 853 test. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. L'alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell'operatore. Il backup privato del rollout conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-subscription-picker-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 14:12 Europe/Rome.**

Il coordinator blocca le fonti a consumo e i collegamenti HTTP arbitrari. I motori locali dichiarati sono disponibili a funboy, Cooper e Math con i rispettivi utenti. I profili cloud restano personali. Codex conserva il catalogo con l’inferenza sospesa finché il runtime non consente di garantire il blocco degli extra. Antigravity personale in sandbox usa `useG1Credits: false`. Claude Pro usa il terminale personale e le impostazioni del titolare. Il runtime pubblico `799aa164eaae` corrisponde a `11585f400e67`. [Guida ai collegamenti](docs/GUIDA-PRODOTTO.md#login-claude).

La suite ha superato 853 test. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. L'alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell'operatore. Il backup privato del rollout conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-included-usage-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 14:01 Europe/Rome.**

L’azione **Usa abbonamento Claude** apre il binario ufficiale nel terminale integrato di VS Code. Mostra macchina e cartella prima dell’avvio e richiede una sessione personale valida sulla stessa macchina. Sul Web l’azione mostra il percorso tramite VS Code o SSH. La sessione nativa resta nel terminale e le quote dell’abbonamento restano fuori dalla coda delle missioni. Il runtime pubblico `3ce7d764bbf8` corrisponde a `26a8fb4a1258`. [Guida ai collegamenti](docs/GUIDA-PRODOTTO.md#login-claude).

La suite ha superato 852 test. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. L'alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell'operatore. Il backup privato del rollout conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-claude-subscription-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 13:26 Europe/Rome.**

La configurazione attiva ammette Codex CLI, Antigravity CLI, Claude Code e inferenza locale. GemRouter è stato rimosso dalla configurazione, dal catalogo attivo e dal nuovo collegamento. Le conversazioni storiche conservano messaggi e provenienza. Un nuovo turno con una vecchia rotta GemRouter torna al modello automatico del progetto. Il runtime pubblico `5ea7c11219a6` corrisponde a `11375079e978`.

Codex `funPRO` e Antigravity con profilo isolato risultano collegati. Claude Code 2.1.332 è installato su 01-EVO-X3. L'uso personale da terminale segue `claude auth login`. Per YED1Z si usa una chiave Claude Console e il test di generazione reale resta da fare con una chiave autorizzata. [Guida ai collegamenti](docs/GUIDA-PRODOTTO.md).

La suite ha superato 851 test. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. L'alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell'operatore. Il backup privato del rollout conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-cli-sources-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 13:01 Europe/Rome.**

Nella barra laterale scorrono gli elenchi. Intestazione, profilo, Aspetto ed Esci rimangono in aree proprie, anche in Git con molti repository e nelle finestre strette. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `bb0178b5efbd` corrisponde a `c4156dd70a59`.

Lo scorrimento è stato verificato in produzione su 18 repository e in locale con 36 repository in Chromium e VS Code 1.146.0. L’estensione legge l’elenco Git anche dai server configurati, attraverso gli stessi controlli di accesso del coordinator. La suite ha superato 849 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `sidebar-scroll-20261208T130139-o7u4vz93` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-sidebar-scroll-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 12:54 Europe/Rome.**

La Home mostra la riga del progetto senza l’azione di configurazione della cartella. Dopo aver aperto il progetto, **Imposta cartella predefinita** apre il selettore autorizzato dalla schermata delle conversazioni e dalla barra laterale. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `e1494a53f042` corrisponde a `96f885549d89`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 849 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `project-folder-20261208T125358-bghvn9j2` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-project-folder-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 12:39 Europe/Rome.**

La chat diretta lascia lo stato della risposta nel thread. Il menu con i tre puntini riunisce le opzioni della conversazione. Contesto di esecuzione, percorso, membri, cluster e stato delle missioni sono riuniti nel pannello Squadra. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `dbf62e9c223f` corrisponde a `23cb4a5a9952`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 849 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `chat-navigation-20261208T123941-kk1fsehk` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-chat-navigation-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 12:14 Europe/Rome.**

Nel composer della chat diretta sono state rimosse la descrizione della modalità e la scritta con le scorciatoie. Il footer vuoto ha altezza zero. Le scorciatoie da tastiera conservano il comportamento esistente. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `fa0458ad7ae4` corrisponde a `e1bf06f952a5`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 849 test. Il VSIX corrispondente è installato su 01-EVO-X3. La prima prova di Qwen dopo il riavvio ha restituito HTTP 503. La ripetizione con la chiave dell’operatore ha restituito HTTP 200 in JSON e streaming. Il backup privato `composer-caption-20261208T121451-2jdp9s9j` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-composer-caption-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 12:11 Europe/Rome.**

Il riquadro delle azioni del progetto ha 6 px di spazio sopra e sotto nella chat. Il riepilogo **Repository Git** usa un padding più compatto e salta le righe vuote del riepilogo. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `119a09c32df8` corrisponde a `817101befef8`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 849 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico di Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `panel-spacing-20261208T121107-21uji1i2` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-panel-spacing-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 12:06 Europe/Rome.**

Esplora file e Git mostrano il cursore di divieto quando manca un progetto. **Imposta cartella predefinita** apre il selettore dei server autorizzati dalla Home e dalla barra laterale del progetto. L’associazione richiede la conferma della cartella verificata. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `c30e7751bc42` corrisponde a `0a47c01342e0`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 849 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico di Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `default-folder-20261208T120620-7fw5f0f_` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-default-folder-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente del 08/12/2026 alle 12:00 Europe/Rome.**

La Control Room e l’estensione per VS Code si chiamano **YED1Z**. L’elenco Estensioni, la barra attività, il pannello e i comandi usano il nuovo nome. L’ID `funboy.haloforge` conserva la configurazione installata. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Il runtime pubblico `1ea37f83bc80` corrisponde a `f0de0b7177bd`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 847 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico di Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `editor-brand-20261208T120001-no3mpwsr` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-editor-brand-2026-12-08/validation.json) · [VSIX](artifacts/yed1z-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 11:47 Europe/Rome.**

La Control Room Web e le due dashboard si chiamano **YED1Z**. In VS Code l’estensione si chiama **OMNIREIN** e il comando per collegarla apre la configurazione del portale YED1Z. Il runtime pubblico `691c9c211598` corrisponde a `d8d731e196c1`.

Verificati i titoli e le intestazioni pubbliche in Chromium e il pannello in VS Code 1.146.0. La suite ha superato 847 test. Il VSIX corrispondente è installato su 01-EVO-X3. L’alias pubblico di Qwen ha risposto in JSON e streaming con la chiave dell’operatore. Il backup privato `portal-brand-20261208T114704-jqk3d45k` conserva stato, configurazione systemd e VSIX precedente. [Verifiche](release/evidence/yed1z-portal-brand-2026-12-08/validation.json) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 02:34 Europe/Rome.**

Nel catalogo e nei selettori Web e VS Code ogni provider cloud ha la propria sezione. I modelli locali sono raggruppati per la macchina che fornisce inferenza. Per i modelli distribuiti compare il gruppo completo dei nodi. Su aireward-llm i modelli della 3090 e Qwen4 su CPU condividono la sezione del server; Dual Strix riunisce i modelli che richiedono entrambi gli Strix. Scegliendo una macchina, la rotazione fra account resta su quella installazione. Un cambio di destinazione richiede un’alternativa autorizzata.

Il runtime pubblico `3826d48fbcfb` corrisponde alla revisione `a68bf7bf3e8b`. Sul nodo 01-EVO-X3 è installato il VSIX corrispondente. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Passati 847 test automatici, 54 scenari Chromium e 216 controlli visivi e di interazione. I 23 asset Web inclusi nel VSIX coincidono con quelli del runtime. La prova pubblica di Qwen con la credenziale dell’operatore comprende risposta JSON e streaming.

Il backup privato `inference-providers-20261208T023428-9rvuzxxk` contiene lo stato verificato con SQLite, il drop-in systemd e il VSIX precedente. Il rollback del solo runtime ripristina `dc4143dc4c30`; questo incremento utilizza lo schema dati esistente. [Verifiche e identità del runtime](release/evidence/omnirein-inference-providers-2026-12-08/validation.json) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 02:20 Europe/Rome.**

La Home mostra la cartella predefinita accanto al nome di ciascun progetto. Con un server associato indica la macchina e il percorso disponibili. In assenza di una cartella predefinita lo segnala esplicitamente. L’estensione indica separatamente quando il progetto corrisponde alla cartella aperta nell’editor.

Il runtime pubblico `dc4143dc4c30` corrisponde alla revisione `c2bda7cd6192`. Sul nodo 01-EVO-X3 è installato il VSIX corrispondente. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Passati 842 test automatici, 54 scenari Chromium e 114 controlli visivi e di interazione. I 23 asset Web inclusi nel VSIX coincidono con quelli del runtime. La prova pubblica di Qwen con la credenziale dell’operatore comprende risposta JSON e streaming.

Il backup privato `workspace-label-20261208T022028-lmvyjm_b` contiene lo stato verificato con SQLite, il drop-in systemd e il VSIX precedente. Il rollback del solo runtime ripristina `ee488b63b483`; la migrazione additiva introdotta nella consegna precedente è compatibile con entrambi i runtime. [Verifiche e identità del runtime](release/evidence/omnirein-workspace-label-2026-12-08/validation.json) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 02:14 Europe/Rome.**

Nella Home, il titolare o un amministratore può scegliere **Elimina progetto** accanto a **Rinomina**. Il dialogo identifica il progetto e le conseguenze per i membri. La cartella sul server e il repository Git rimangono disponibili. Le missioni aperte e gli effetti incerti impediscono l’eliminazione. La modifica SQLite è additiva. Per un ripristino dei dati a un punto precedente serve il backup completo, da provare prima in isolamento.

**Missioni recenti** elenca direttamente i lavori ordinari. Una versione candidata al rilascio (RC) è facoltativa e raggruppa le missioni che verificano quella versione. Nelle impostazioni, lingua e aspetto condividono la stessa riga. In Agenti, titolo, stato del profilo e azioni riferite alla squadra si leggono nello stesso gruppo.

Il runtime pubblico `ee488b63b483` corrisponde alla revisione `054bbf8751b4`. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**. Sono passati 840 test automatici, 54 scenari Chromium e 102 verifiche interattive su Web e pannello di VS Code. L’eliminazione è stata esercitata su progetti di prova. Dopo il rollout l’alias Qwen usato da Cooper ha risposto alle prove JSON e streaming con la chiave dell’operatore. Il backup privato `project-order-20261208T021406-cqi6end4` conserva i file per il ripristino. [Verifiche e identità del runtime](release/evidence/omnirein-project-order-2026-12-08/validation.json) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 01:52 Europe/Rome.**

Nella chat, l’icona dell’occhio permette all’autore di condividere titolo e messaggi con i membri del progetto e di renderli nuovamente privati. Il composer mostra la percentuale stimata di contesto e apre il comando per compattare la cronologia. Nella risposta trovi la sintesi del provider quando disponibile e puoi espandere i comandi e i diff registrati. Il selettore separa i provider, compreso GemRouter. Indietro riapre la schermata precedente. Dalla Home, le impostazioni del progetto si abilitano dopo averlo scelto.

Il runtime pubblico `6fb66e32b189` corrisponde alla revisione `aed5af647952`. Il VSIX corrispondente è installato su 01-EVO-X3. Per aprirlo in una finestra di VS Code già attiva esegui **Developer: Reload Window**. Sono passati 837 test automatici, 54 scenari del browser e 66 verifiche di interazione tra desktop, mobile, pannello stretto ed extension host VS Code 1.146.0. I test interattivi usano un progetto sintetico.

Il browser sul sito pubblico ha eseguito 10 verifiche in sola lettura. La ricerca di Hydrogen ha mostrato una voce in Antigravity e una in GemRouter. Entrambi i runner SSH hanno eseguito operazioni in cartelle canary isolate. Dopo il rollout i quattro alias hanno restituito l’elenco richiesto sul rispettivo server. Sul servizio pubblico, l’alias Qwen di Cooper ha risposto alle prove JSON e streaming con la credenziale dell’operatore. Il backup privato `room-ui-20261208T015232-ga26qzu3` conserva i file per il ripristino. [Verifiche e identità del runtime](release/evidence/omnirein-chat-workbench-2026-12-08/validation.json) · [Selettore per provider](release/evidence/omnirein-chat-workbench-2026-12-08/desktop-providers.png) · [Diff in VS Code](release/evidence/omnirein-chat-workbench-2026-12-08/vscode-diff.png) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 01:31 Europe/Rome.**

Il riquadro delle azioni riunisce Percorso, Aggiungi developer, Cluster e Crea ramo. Il dialogo mostra la conversazione di origine, il numero dell’ultimo messaggio da copiare e la sua anteprima. Con **Crea e apri ramo** la nuova conversazione si apre nello stesso progetto. Il collegamento Origine del ramo riporta al messaggio scelto. Il sito pubblico usa il runtime `fced2b75`, revisione `523466a`. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**.

Il backup privato `conversation-branch-20261208T013057-z2xjh0_q` conserva i file per il ripristino. [Verifiche e identità del runtime](release/evidence/omnirein-conversation-branch-2026-12-08/validation.json) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 01:19 Europe/Rome.**

Aprendo una conversazione completata si leggono direttamente i messaggi. Il riquadro di contesto riunisce i dettagli dell’esecuzione, l’esportazione e il contesto dell’attività. Il sito pubblico usa il runtime `27d0b208`, revisione `657d6a0`. Il VSIX corrispondente è installato su 01-EVO-X3. In una finestra di VS Code già aperta esegui **Developer: Reload Window**.

Il backup privato `execution-context-20261208T011905-zqzgl6j3` conserva i file per il ripristino. [Verifiche e identità del runtime](release/evidence/omnirein-execution-context-2026-12-08/validation.json) · [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix).

**Aggiornamento precedente dell’8 dicembre 2026 alle 01:07 Europe/Rome.**
OMNIREIN è online su [yed1z.ai/control](https://yed1z.ai/control) con il runtime `a454d387` e la revisione `e6741da`.
Dalla Home o dall’elenco delle conversazioni, la matita rinomina il progetto conservando ID e chat, anche durante una missione.
I due pulsanti Home occupano l’intera larghezza della lista. All’apertura della chat la domanda compare una sola volta e al passaggio sui titoli la cronologia resta leggibile. Il logo PNG lascia trasparire il tema chiaro o scuro.

Il [VSIX](artifacts/omnirein-1.0.0-rc.6.vsix) è installato sull’host Remote SSH 01-EVO-X3. Per aggiornare una finestra già aperta, esegui **Developer: Reload Window**.
Il collaudo comprende 823 test automatici, 53 scenari Chromium e la prova nel workbench VS Code 1.146.0.
Il backup privato `home-chat-20261208T010754-mfb43rl_` conserva stato, configurazione del servizio e VSIX precedenti. [Misure, verifica pubblica e CI](release/evidence/omnirein-home-chat-2026-12-08/validation.json) · [Home desktop](release/evidence/omnirein-home-chat-2026-12-08/desktop-home.png) · [Chat VS Code](release/evidence/omnirein-home-chat-2026-12-08/vscode-chat.png).

**Aggiornamento precedente dell’8 dicembre 2026 alle 00:39 Europe/Rome.**
OMNIREIN è online su [yed1z.ai/control](https://yed1z.ai/control) con il
runtime **0a298dad**. Sito ed estensione condividono logo, interfaccia e
Home con accesso a Tutte le impostazioni. Il coordinatore ha superato la
verifica pubblica su desktop e mobile. Il VSIX corrispondente è stato
collaudato in un profilo VS Code isolato. L’8 dicembre è stato installato anche
nel profilo Remote SSH di funboy su 01-EVO-X3. La scheda dell’estensione e la
barra attività registrano entrambe il nome OMNIREIN. Il backup privato
`omnirein-20261208T003721-7OlVbZ` conserva lo stato e il drop-in precedente
per il ripristino. [Verifiche e identità del runtime](release/evidence/omnirein-2026-12-08/validation.json).

**Aggiornamento precedente del 7 dicembre 2026 alle 23:49 Europe/Rome.**
Runtime **25ce57d**. Le tabelle della chat si adattano al contenuto e quelle ampie scorrono dentro il messaggio. I selettori Modalità e Approvazione sono centrati sul Web e nel pannello VS Code. Il logo è centrato nella barra del sito. [Guida e schermate](docs/PROFILI-TEAM.md#consultare-una-tabella-nel-pannello-di-vs-code) · [Misure e collaudo](release/evidence/table-controls-2026-12-07/validation.json). Il backup privato `table-controls-*` conserva il drop-in e il VSIX precedenti per il ripristino.

**Aggiornamento precedente del 7 dicembre 2026 alle 23:41 Europe/Rome.**
Runtime **4923e6f**. Le richieste utente sono compatte e allineate a destra, mentre le risposte dei modelli occupano tutta la colonna di lettura sul Web e nel pannello VS Code. [Guida e schermate](docs/PROFILI-TEAM.md#leggere-le-risposte-nella-chat) · [Misure e collaudo](release/evidence/user-bubbles-2026-12-07/validation.json). Per il ripristino il backup privato `user-bubbles-*` conserva il drop-in precedente e il relativo VSIX.

**Aggiornamento precedente del 7 dicembre 2026 alle 23:35 Europe/Rome.**
Runtime **ddc7de0**. Le risposte dei modelli occupano una colonna più stretta sul sito e nel pannello VS Code. Per Antigravity il profilo attivo espone Hydrogen con quattro effort. [Guida e schermate](docs/PROFILI-TEAM.md#leggere-le-risposte-nella-chat) · [Misure e collaudo](release/evidence/chat-width-2026-12-07/validation.json). Per il ripristino il backup privato `chat-width-*` conserva il drop-in precedente e il relativo VSIX.

**Aggiornamento precedente del 7 dicembre 2026 alle 21:55 Europe/Rome.**
Runtime **7669faf**. Nel catalogo compaiono prima Claude e poi i modelli locali raggruppati per macchina. In produzione, la CLI Antigravity di Robinx espone Gemini 4 Hydrogen con quattro livelli di effort. Il catalogo mostra la copertura di una delle tre fasce del team. [Guida e schermate](docs/PROFILI-TEAM.md#scegliere-per-famiglia-e-macchina) · [Dossier di verifica](release/evidence/model-directory-2026-12-07/validation.json).

**Aggiornamento precedente del 7 dicembre 2026 alle 21:32 Europe/Rome.**
Runtime **6384118**. La Control Room Web e l’estensione supportano il menu
`/`, il richiamo del prompt con ↑ e la copia delle risposte e dei blocchi
di codice. Bordi squadrati e righe allineate su entrambi i client e
sulle dashboard. [Guida e schermate](docs/PROFILI-TEAM.md#comandi-e-lettura-delle-risposte)
· [Prove del candidato](release/evidence/square-workbench-2026-12-07/validation.json).

**Aggiornamento precedente del 7 dicembre 2026 alle 21:09 Europe/Rome.**
Runtime **d58beb0**. Qwen4 può rispondere con estratti e link della
ricerca web. Cronologia e comandi di invio sono allineati su Web e
VS Code. [Uso, prove e rollback](docs/PROFILI-TEAM.md#ricerca-web-in-chat).

**Aggiornamento precedente del 7 dicembre 2026 alle 20:10 Europe/Rome.**
Runtime **57aafb6**. Web e VS Code hanno un composer condiviso con scelta
rapida delle approvazioni e decisioni in chat. La dashboard hardware e il
monitor del cluster seguono la nuova griglia responsive.
[Uso, prove e rollback](docs/PROFILI-TEAM.md#interfaccia-e-approvazioni).

**Aggiornamento precedente del 7 dicembre 2026 alle 19:49 Europe/Rome.**
Runtime **5de716f**. Il pannello VS Code apre la scelta del progetto,
seguita dalla scelta della conversazione. [Uso, prove e rollback](docs/PROFILI-TEAM.md#avvio-guidato-in-vs-code).

**Aggiornamento precedente del 7 dicembre 2026 alle 19:35 Europe/Rome.**
Runtime **20470de**. In VS Code le richieste usano la root già aperta
nella finestra. Il gateway verifica la destinazione durante l’invio.
[Uso, prove e rollback](docs/PROFILI-TEAM.md#root-della-finestra-vs-code).

**Aggiornamento precedente del 7 dicembre 2026 alle 19:08 Europe/Rome.**
Runtime **5d60d62**. Da una richiesta personale puoi aprire **Modifica
messaggio** e scegliere **Salva e reinvia**. La conversazione riparte dal
messaggio corretto. [Uso, prove e rollback](docs/PROFILI-TEAM.md#modifica-e-reinvio-in-chat).

**Aggiornamento precedente del 7 dicembre 2026 alle 18:55 Europe/Rome.**
Runtime **c142d2b**. Dal compositore di VS Code si apre direttamente la
cartella associata al progetto dopo il controllo della macchina. La
bozza viene salvata prima di riaprire la finestra. [Uso, prove e rollback](docs/PROFILI-TEAM.md#apertura-della-cartella-da-vs-code).

**Aggiornamento precedente del 7 dicembre 2026 alle 18:40 Europe/Rome.**
Runtime **07ed8df**. Auto riconosce le richieste di creare cartelle e avvia
la squadra nel workspace autorizzato. Il selettore della modalità segue
il tema e il menu sinistro di VS Code apre Conversazioni. [Uso, prove e rollback](docs/PROFILI-TEAM.md#scrittura-nel-workspace-e-menu-di-vs-code).

**Aggiornamento precedente del 7 dicembre 2026 alle 18:02 Europe/Rome.**
Runtime **b4385b2**. Qwen4 35B A3B è il modello di base delle conversazioni
Auto del team e il planner preferito delle missioni Auto. Le nuove chat
ereditano il progetto. Ogni conversazione esistente conserva la scelta
salvata. [Politica, prove e rollback](docs/PROFILI-TEAM.md#predefinito-delle-conversazioni).

**Aggiornamento precedente del 7 dicembre 2026 alle 17:39 Europe/Rome.**
Runtime **6c02f03**. Qwen4 35B A3B Uncensored è disponibile nel catalogo
Locale ed è il planner preferito per le missioni Auto. La chat distingue
richieste e risposte su Web e VS Code. Le conversazioni riaperte conservano
il modello esplicito. [Uso, collaudo e rollback](docs/PROFILI-TEAM.md#qwen4-come-orchestratore).

**Aggiornamento precedente del 7 dicembre 2026 alle 16:58 Europe/Rome.**
Runtime **982af2e**. Cloud e Locale sono riconoscibili nel selettore modelli,
nel catalogo, nelle connessioni e nelle risposte. Il VSIX è aggiornato
sull’host SSH del Gateway. Ricaricare le finestre aperte con **Developer:
Reload Window**. [Uso, collaudo e rollback](docs/PROFILI-TEAM.md#origine-dellinferenza).

**Aggiornamento precedente del 7 dicembre 2026 alle 16:14 Europe/Rome.**
Runtime **c5aaa36**. Auto conserva le alternative approvate. Quote 5 ore e
1 settimana sono mostrate e mantenute separatamente quando osservate.
Math partecipa al progetto condiviso e vede il suo server. GemRouter è
condiviso nominativamente con Cooper e Math. [Collaudo e rollback](docs/PROFILI-TEAM.md#aggiornamento-team-e-quote).

**Aggiornamento precedente del 7 dicembre 2026 alle 15:22 Europe/Rome.**
Runtime **7411bc4**. A pari priorità e disponibilità, Auto preferisce il
modello il cui caricamento è stato osservato. Verificati chat Auto live,
Web e VS Code, continuità Qwen e tre associazioni API di Cooper.
[Collaudo, limiti e rollback](docs/PROFILI-TEAM.md#collaudo-operativo-del-7-dicembre-2026).

**Aggiornamento precedente del 7 dicembre 2026 alle 14:49 Europe/Rome.**
Runtime **cc33c10**. Web e VS Code propongono i profili leggero,
bilanciato e forte per Codex, Claude e Antigravity, con scelta del
modello per richiesta e coda locale fino a 120 secondi.
Qwen per Copilot verificato sull’API pubblica dopo il rollout.
[Uso, prove e rollback](docs/PROFILI-TEAM.md).

**Aggiornamento precedente del 4 dicembre 2026 alle 23:26 Europe/Rome.**
Il Gateway chiede a Qwen di mantenere la lingua della risposta anche in
tabelle e riassunti dei tool, preservando codice e citazioni letterali.
Verificati 767 test e otto richieste sull’API pubblica.
[Prove, manifest del runtime e ripristino](docs/QWEN-OUTPUT-2026-12-04.md).

**Aggiornamento precedente del 4 dicembre 2026 alle 16:30 Europe/Rome.**
Il gateway invia a Copilot le chiamate Qwen complete per conservare
l’associazione tra argomenti e ID. Verificati 767 test e due tool paralleli
sull’API pubblica.
[Prove, manifest del runtime e ripristino](docs/QWEN-OUTPUT-2026-12-04.md).

**Aggiornamento precedente del 4 dicembre 2026 alle 15:56 Europe/Rome.**
Il gateway lascia a Gufo il default di reasoning Qwen. Un budget separato
si applica quando il chiamante lo richiede. Verificati 766 test, streaming
e un giro di tool sull’API pubblica.
[Prove, manifest del runtime e ripristino](docs/QWEN-OUTPUT-2026-12-04.md).

**Aggiornamento precedente del 4 dicembre 2026 alle 15:42 Europe/Rome.**
Il profilo Qwen per Copilot segue la lingua richiesta e usa un budget
separato per il reasoning. Gufo filtra il blocco ibrido di un tool nella
risposta testuale. Il gateway e Gufo sono attivi, con prova di caricamento
da standby attraverso il bridge esistente.
[Prove, manifest del runtime e ripristino](docs/QWEN-OUTPUT-2026-12-04.md).

**Aggiornamento precedente del 4 dicembre 2026 alle 12:25 Europe/Rome.**
Runtime **74d6e56**. Il gateway carica Qwen su richiesta dall’API pubblica
e il bridge Strix attende l’esito di una generazione già ammessa anche se
il client si scollega. Restano valide le chiavi esistenti di Cooper e il
modello `qwen38-uncensored-gufo`. [Prove, requisiti e rollback](docs/CONTINUITA-QWEN-2026-12-04.md).

**Aggiornamento precedente del 2 dicembre 2026 alle 04:50 Europe/Rome.**
Runtime **07df2e2**. VS Code riconosce la cartella aperta e associa solo
progetti verificati dal loro runner. Il Web mostra separatamente la
destinazione di file e comandi e il modello usato per l’inferenza.
763 test, 51 scenari Chromium e 5 nel VS Code ufficiale. VSIX installato
sullo Strix. Ricaricare le finestre aperte con **Developer: Reload Window**.
[Guida, inventario, prove e rollback](docs/EDITOR-CLUSTER-2026-12-02.md).

**Aggiornamento precedente del 1 dicembre 2026 alle 17:57 Europe/Rome.**
Runtime **09dd38d**. Qwen ripristinato dopo la riconciliazione della
commutazione DeepSeek, con prove pubbliche JSON e streaming. Uno switch
ammesso dal nodo prosegue se si chiude la pagina.
[Incidente, ripristino e verifica](docs/RIPRISTINO-QWEN-2026-12-01.md).

**Aggiornamento precedente del 1 dicembre 2026 alle 12:55 Europe/Rome.**
Runtime **702417b**. Recupero della domanda dopo un errore, navigazione
separata, Explorer con albero e ricerca, inventario Git via SSH e conferma
cartella in evidenza. Runner aggiornati sui due nodi SSH.
[Percorsi, prove e rollback](docs/WORKBENCH-USO-2026-12-01.md).

**Aggiornamento precedente del 1 dicembre 2026 alle 08:39 Europe/Rome.**
Runtime **354c2fe**. Stato degli account aggiornato dal coordinator,
gestione separata da login e catalogo, connessione SSH dal Web con navigazione
e anteprima file. [Percorsi, prove e rollback](docs/CONNESSIONI-UX-2026-12-01.md).

**Aggiornamento precedente del 1 dicembre 2026 alle 08:00 Europe/Rome.**
Runtime **eef48ca**. Codex e Antigravity sono gestiti da un timer che verifica
le release ufficiali ogni quattro ore. Il primo controllo in produzione è riuscito.
[Installazione, prove e rollback](docs/AGGIORNAMENTO-CLI.md).

**Aggiornamento precedente del 1 dicembre 2026 alle 07:44 Europe/Rome.**
Codex CLI ufficiale 0.172.0, aggiornamento automatico di catalogo e quote,
accessi Hydrogen distinti e collegamento Antigravity su profilo separato.
[Guida e prove](docs/ACCOUNT-MODELLI-2026-12-01.md). Runtime **4778c3c** su
[yed1z.ai/control](https://yed1z.ai/control).
Il VSIX è aggiornato. Esegui **Developer: Reload Window**.

**Aggiornamento precedente: catalogo Antigravity, 1 dicembre 2026, 06:29 Europe/Rome.**
Corretto il falso «0 modelli» dopo il login: catalogo distinto dall'attivazione,
storico esplicito, ripristino del singolo modello e retry sulla stessa connessione.
[Guida, prove, identità e rollback](docs/ANTIGRAVITY-CATALOGO-2026-12-01.md).

- Live su [yed1z.ai/control](https://yed1z.ai/control), runtime **14ec401**, sorgenti **e122553**; CI verde.
- **751 test**, **51 regressioni Chromium**, **6 casi catalogo Web**, **6 nel VS Code ufficiale**, **12 controlli pubblici**.
- VSIX aggiornato e installato: **Developer: Reload Window** nelle finestre aperte.
- Il nuovo login dell'utente espone Hydrogen; gli altri profili rimangono disconnessi.
  Nessuna generazione live in questo incremento. [Manifest corrente](release/manifest.json).

I resoconti seguenti rimangono storici, compreso lo stato dei login del 30 novembre.

**Aggiornamento precedente: harness nativo VS Code, 30 novembre 2026, 11:20 Europe/Rome.**
Il Web conserva il workbench completo; il plugin mostra progetto, chat, modelli,
squadra, Journey e consegne, usando Explorer/Git/Remote Explorer dell’editor.
[Guida, identità, prove e rollback](docs/NATIVE-HARNESS-2026-11-30.md).

- **735 test**, **51 scenari Chromium**, **17 nel VS Code ufficiale 1.146**,
  **18 controlli sul sito pubblico**.
- Cartella dell’editor verificata e persistente; bozze, modello e progetto conservati.
- Tema Sistema collegato al tema dell’editor; comandi visibili anche nel pannello stretto.
- Runtime **5b4fda0**, sorgenti **b1dafea**, CI verde. [Manifest](release/manifest.json).
- VSIX installato nell’host SSH e confrontato con il pacchetto. Eseguire
  **Developer: Reload Window** nelle finestre aperte.
- Skill [yed1z-product](skills/yed1z-product/SKILL.md) e
  [yed1z-release](skills/yed1z-release/SKILL.md) installate; obiettivi in
  [PRODUCT-INVARIANTS](docs/PRODUCT-INVARIANTS.md).

```text
21c0b7e59508bdd0292a525c731792a5a1f3f55c7f381f180bddbfad8fb91b4b
```

Tre profili Antigravity restano disconnessi, con 17 rotte archiviate. Il backup
corrente è successivo a tutte le disconnessioni. Nessuna inferenza in questo
incremento; le prove live dei modelli riportate sotto rimangono storiche.

Le sezioni seguenti conservano la provenienza delle consegne precedenti e non
identificano il runtime attuale.

**Aggiornamento precedente: workbench server/SSH, 30 novembre 2026, 01:04 Europe/Rome.**
È live su [yed1z.ai/control](https://yed1z.ai/control), con shell a quattro colonne,
registro server, import SSH, explorer, selettore cartelle, binding verificato della
cartella VS Code e Git remoto. [Guida operativa, prove e rollback](docs/WORKBENCH-SERVER-2026-11-30.md).

- **715 test**, **51 scenari Chromium**, **8 nel VS Code reale**, **15 sul sito pubblico**.
- Git sui nodi reali: **25 controlli Strix02 e 25 CUDA**, remoto Git fixture; nessuna inferenza.
- Preparazione runner e navigazione delle home provate sui nodi; 150 record conservati al cutover.
- Commit runtime **b9eedd8**, sorgenti **fe651e0**, CI verde. [Manifest](release/manifest.json).
- VSIX installato nell’host SSH: eseguire **Developer: Reload Window** nelle finestre aperte.
- [Manuale illustrato IT/EN: 38 capitoli](https://yed1z.ai/control#view=manual) e [come scegliere server/cartella](https://yed1z.ai/control#view=manual&topic=server-folders).

```text
d21be109a86f7ad6e4f12231fe243b7362402cf9cc749c4b5c49189f3cc8b194
```

Le anteprime file Web sono in sola lettura. Terminale PTY, debugger Web ed extension
host nel browser restano fuori da questa consegna. Un nuovo server richiede alias,
credenziali SSH e host key già verificati dal coordinator; il provisioning non
trasferisce le chiavi del PC. Le ricette vanno configurate da chi amministra il nodo.

Aggiornamento account del 30 novembre, successivo al rollout: tutti e tre i
profili Antigravity del coordinator sono disconnessi; le 17 rotte sono archiviate.
Non ripristinare le credenziali dai backup antecedenti alle disconnessioni. Questo
non attesta il logout nell’IDE Windows né revoca il consenso Google.

Il [precedente incremento server/workspace](docs/ROLLOUT-WORKSPACE-SSH.md) e le
sezioni seguenti conservano la qualifica storica del 29 novembre. Non descrivono
il digest o il numero di account autenticati attualmente in produzione.

**Installazione iniziale collaudata il 29 novembre 2026** su [yed1z.ai](https://yed1z.ai/)
e [Control Room](https://yed1z.ai/control). Il checkout resta `/home/funboy/Gateway`,
ramo `main`, repository `0xfunboy/yed1z`. Il servizio usa un runtime immutabile
separato dal checkout, con backup precedente conservato.

- [Link per provarla, installazione effettiva, prove e rollback](docs/ROLLOUT-RC6.md)
- [Audit del team, correzioni e matrice P1–P9](docs/AUDIT-RC6-TEAM.md)
- [Squadre configurabili, delega, mailbox, writer e integrazione](docs/RC6-ORCHESTRATION.md)
- [Regole di accesso ai provider](docs/RC6-PROVIDERS.md)
- [Indice completo della documentazione](docs/README.md)
- [Manuale interattivo: 35 capitoli IT/EN](https://yed1z.ai/control#view=manual)
- [Manifest della consegna](release/manifest.json) e [contenuto dell'archivio](release/README.md)

**653/653 test**, build, smoke standalone e VSIX passati. Chromium **43/43**,
scenari aggiuntivi UI **10/10**, workbench Microsoft VS Code **12/12**, browser
pubblico **9/9**. Migrazione sintetica: **227 invarianti**. Copia del backup reale:
apertura, aggiornamento, riavvio e restore verificati. Le categorie sono distinte.

Due writer Qwen reali hanno integrato il codice in un candidato comune, letto dal
revisore e verificato da un oracle eseguibile. Una verticale separata ha provato
deploy e rollback con digest su un target temporaneo. Due richieste pubbliche
concorrenti hanno verificato la coda, senza falsa quarantena o perdita del posto.
Qwen, GLM e alias GLM abliterato hanno risposto sull'API pubblica.

Digest del runtime iniziale, sostituito dall’incremento server/workspace:

```text
33fe6e9177acf0ae5852c1d794b61055cfe998af0c6c96c311d6269613f9828d
```

Il VSIX finale è `artifacts/yed1z-control-room-1.0.0-rc.6.vsix`, già installato
nell'host SSH dell'utente. **Ricaricare le finestre VS Code aperte**. ID invariato:
`funboy.haloforge`.

GemRouter Hydrogen è a catalogo ma non qualificato per i tool e ha restituito
sovraccarico nelle prove chat. Nel collaudo storico i tre profili Antigravity funzionavano come chat
personali fissate; il pacchetto li esclude da missioni e rotazione. Codex
principale funziona; un altro profilo necessita del login del titolare.

128 è il limite dei **task logici**, non una misura di 128 inferenze simultanee.
Writer paralleli SSH, dominio esclusivo di tutti gli ingressi GPU, ricette delle
applicazioni reali, notifiche esterne e app mobile rimangono incrementi dichiarati
nell'audit. Non sono presentati come completati dalle fixture.

Le istruzioni e i risultati della confezione ricevuta rimangono in
[HANDOFF-RC6](docs/HANDOFF-RC6.md), [VERIFICA-RC6](docs/VERIFICA-RC6.md) e
`release/history/rc6-input/`. Le evidenze nuove sono in `release/evidence/rc6-team/`.
