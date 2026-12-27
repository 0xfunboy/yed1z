# YED1Z RC14 release verification

This release preserves the `0xfunboy/yed1z` monorepo and its `main` history. It integrates the supplied RC6 package and the fixes identified in the [live audit](../docs/AUDIT-RC6-TEAM.md). The [team handoff](../HANDOFF.md) records the deployment history. The [continuity log](../docs/CONTINUITA-QWEN-2026-12-04.md) covers the December checks of the Strix bridge.

For the current release, follow the `verification` field in the [manifest](manifest.json). Compare the runtime digest in that record with `dist/build.json` and the `artifactDigest` returned by `GET /health`. The manifest also identifies the qualified VSIX and its checksum. Each record in the index applies to the revision it names.

## Turn activity in RC14

The [Italian example](evidence/yed1z-activity-2026-12-27/summary-it.png) shows a synthetic turn with 892 steps. The 881 actions comprise 859 successes and 22 failed attempts. One model note and ten timeline events account for the other 11 steps. The query stays inside the collapsed search panel.

## Reading progress in RC11

The [Italian web example](evidence/yed1z-progress-2026-12-27/progress-it.png) shows a simulated update with two opening sentences, four headings and a follow-up sentence above the recorded file operation. The browser test uses synthetic data.

## Web and VS Code delivery

1. Test the affected flow in the web app and the workspace extension. Qualify the runtime and VSIX independently, even when the version label stays the same.
2. Check the live coordinator digest and web assets against the qualified build. Confirm that the release commit and VSIX are available on the remote branch.
3. For an authorized fleet rollout, back up each existing extension and its registration. Install the verified VSIX using the target account's VS Code Server CLI. Check the registration, installed files and gateway digest on each target.
4. Record the results separately from interactive editor tests. Supply a direct download link pinned to the release commit and the package checksum.

The VS Code updater reads the public manifest from `main`. Set `artifactPublication.status` to `qualified` and `ci.status` to `success` only after a successful workflow for the exact commit serving the VSIX. Both commit fields must identify that revision. Verify its VSIX, runtime digest, source revision and live deployment evidence together. Preserve `generatedAt` when publishing metadata for unchanged bytes so older builds keep their original order. Keep the original installation receipt tied to its release commit.

| Verification record | Scope |
|---|---|
| [RC14 extension delivery](evidence/yed1z-activity-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Turn activity and evidence](evidence/yed1z-activity-2026-12-27/validation.json) | Step totals, outcome badges, failed attempts, search details and file counts in the browser and VS Code. |
| [RC13 extension delivery](evidence/yed1z-chat-history-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Chat history and opening position](evidence/yed1z-chat-history-2026-12-27/validation.json) | Initial position, explicit paging, reading anchors and bounded history requests in the browser and VS Code. |
| [RC12 extension delivery](evidence/yed1z-search-uploads-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Web search and Explorer uploads](evidence/yed1z-search-uploads-2026-12-27/validation.json) | Search panels, citation spacing, drop destinations and upload feedback in the browser and VS Code. |
| [RC11 extension delivery](evidence/yed1z-progress-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Adaptive progress display](evidence/yed1z-progress-2026-12-27/validation.json) | Public headings, narrative paragraphs and action details in the browser and VS Code. |
| [RC10 extension delivery](evidence/yed1z-conversation-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Chat continuity and file deletion](evidence/yed1z-conversation-2026-12-27/validation.json) | Refresh recovery, chat history, progress and recoverable file deletion. |
| [RC9 extension delivery](evidence/yed1z-admin-commands-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Administrator command consent](evidence/yed1z-admin-commands-2026-12-27/validation.json) | Multi-turn terminal permissions, editor session proofs and isolation. |
| [RC8 extension delivery](evidence/yed1z-explorer-release-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Reproducible Explorer release](evidence/yed1z-explorer-release-2026-12-27/validation.json) | Browser, editor and SSH upload handling, scoped Git queries and rollback. |
| [Explorer extension delivery](evidence/yed1z-explorer-uploads-2026-12-27/extension-rollout.json) | Five VS Code Server registrations, rollback copies and gateway checks. |
| [Explorer uploads](evidence/yed1z-explorer-uploads-2026-12-27/validation.json) | Browser, editor and SSH upload handling, scoped Git queries and rollback. |
| [Harness continuity extension delivery](evidence/yed1z-harness-continuity-2026-12-26/extension-rollout.json) | Package verification, VS Code Server registration and gateway reachability after the update. |
| [Remote sessions extension delivery](evidence/yed1z-remote-session-continuity-2026-12-27/extension-rollout.json) | Package verification, VS Code Server registration and gateway reachability after the update. |
| [Remote sessions](evidence/yed1z-remote-session-continuity-2026-12-27/validation.json) | Fixed profiles, managed downloads, cold engine readiness and private local query caching. |
| [Harness continuity](evidence/yed1z-harness-continuity-2026-12-26/validation.json) | Scoped Git queries, long tool histories, receipt retrieval, duplicate suppression and context notices on both clients. |
| [SSH recovery extension delivery](evidence/yed1z-ssh-command-recovery-2026-12-26/extension-rollout.json) | Package verification, VS Code Server registration and gateway reachability after the update. |
| [SSH command recovery](evidence/yed1z-ssh-command-recovery-2026-12-26/validation.json) | Grant revocation during approval, delayed receipts, process checks and workspace admission. |
| [Full Access extension delivery](evidence/yed1z-full-access-queries-2026-12-26/extension-rollout.json) | Package verification, VS Code Server registration and gateway reachability after the update. |
| [Full Access on verified terminals](evidence/yed1z-full-access-queries-2026-12-26/validation.json) | Editor consent, server isolation, scoped queries and installer detection. |
| [VS Code Server installations](evidence/yed1z-native-git-search-2026-12-26/extension-rollout.json) | Five verified installations and gateway responses for the native Git search release. |
| [Native server Git searches](evidence/yed1z-native-git-search-2026-12-26/validation.json) | Local and SSH approval behavior, path checks and coordinator verification. |
| [Personal project directories](evidence/yed1z-project-paths-2026-12-26/validation.json) | New workspace paths, existing project bindings and coordinator endpoints. |
| [RTX 3090 e Dual Strix](evidence/yed1z-rtx-admission-2026-12-24/validation.json) | Stato del nodo, controllo dei cambi, richieste native e ripristino del bridge. |
| [Protezione Dual Strix](evidence/yed1z-memory-admission-2026-12-24/validation.json) | Pressione fisica, prenotazioni, code e quote. |
| [Ripresa del lavoro e stato dei passaggi](evidence/yed1z-step-recovery-2026-12-23/validation.json) | Aggiornamento del carico, ricevute parallele, verifiche nella shell e passaggio 156 su web ed editor. |
| [Verifiche e continuità tra sessioni](evidence/yed1z-harness-continuity-2026-12-23/validation.json) | Suite completa, ricerca nei log, riconnessione dei passaggi e cambio di cartella in VS Code. |
| [Passaggi e verifiche del progetto](evidence/yed1z-chat-trace-2026-12-23/validation.json) | Comandi e ricevute, misure accanto a Comprimi, ripetizione dei test dopo le modifiche e lettura dei log. |
| [Continuità della chat e dei comandi](evidence/yed1z-harness-audit-2026-12-22/validation.json) | Allegati, ripresa del turno, permessi, rilevazione dei file sul server e riconnessione di VS Code. |
| [Full Access sui server Linux](evidence/yed1z-admin-host-2026-12-22/validation.json) | Comandi diretti o isolati, durata, revoca e rinnovo delle autorizzazioni precedenti in webapp e VS Code. |
| [Arresto dei comandi e passaggi](evidence/yed1z-command-result-2026-12-22/validation.json) | Risultati parziali, controllo automatico del processo e descrizioni nella scaletta di webapp e VS Code. |
| [Chiusura della scaletta](evidence/yed1z-step-footer-2026-12-22/validation.json) | Stato per azione, collegamento in alto e **Comprimi** subito sotto la lista in webapp e VS Code. |
| [Avanzamento e ripresa delle chat locali](evidence/yed1z-recovery-2026-12-22/validation.json) | Attesa del motore, passaggio tra modelli locali autorizzati, ripresa con ricevute e dipendenze pnpm in sola lettura. |
| [Livelli di ragionamento e spazio per la risposta](evidence/yed1z-thinking-2026-12-22/validation.json) | Verifiche dei limiti di generazione nella chat condivisa, dei livelli selezionabili per profilo e della compatibilità con i client API. |
| [Catalogo locale, contesto e livelli di ragionamento](evidence/yed1z-catalog-effort-2026-12-22/validation.json) | Verifiche del selettore di ragionamento in chat, delle finestre dei profili locali e della compatibilità degli alias API. |
| [Avvio del modello scelto e recupero dei turni in chat](evidence/yed1z-turn-recovery-2026-12-21/validation.json) | Avvio da standby, ricevute dei comandi SSH e invio di una copia modificata senza perdere la verifica precedente. |
| [Catalogo e finestre di contesto dei motori locali](evidence/yed1z-engine-catalog-2026-12-21/validation.json) | Selezione per alias, limiti dei profili locali, attesa per i documenti lunghi e prenotazione dei nodi EVO. |
| [Aggiornamenti del modello nei passaggi della chat](evidence/yed1z-step-notes-2026-12-21/validation.json) | Le note pubbliche compaiono una volta sola nel passaggio corrispondente. Una sola scaletta raccoglie gli aggiornamenti in diretta e quelli salvati. |
| [Sezioni richiudibili in chat e comandi nelle cartelle di progetto](evidence/yed1z-shell-chat-2026-12-21/validation.json) | Comando Comprimi a fondo sezione e Bash con cartella di lavoro verificata nelle chat aperte alla radice del server. Inclusi il catalogo RTX e la gestione delle code di inferenza già in uso. |
| [Trasferimenti dal coordinatore e continuità del lavoro in chat](evidence/yed1z-execution-2026-12-21/validation.json) | Download HTTPS dal coordinatore, archivio locale dei modelli e visibilità dei file durante le verifiche di un turno. |
| [Scelta del modello e ragionamento in chat](evidence/yed1z-chat-progress-2026-12-20/validation.json) | Nella webapp e in VS Code, il primo passaggio spiega la scelta del modello. Le sezioni richiudibili raccolgono le sintesi pubbliche disponibili e le attività osservate. |
| [Nomi delle modalità di approvazione](evidence/yed1z-approval-labels-2026-12-20/validation.json) | Il selettore mostra Manuale, Automatica e Full Access senza numeri nella webapp e in VS Code. Le regole di approvazione restano invariate. |
| [Livelli di approvazione](evidence/yed1z-permission-levels-2026-12-20/validation.json) | Manuale, Automatica e Full Access sul sito e in VS Code, con verifiche delle autorizzazioni e dei passaggi registrati. |
| [Full Access e attività in chat](evidence/yed1z-access-activity-2026-12-20/validation.json) | Autorizzazioni dei comandi nella cartella della chat e indicazione delle azioni in corso. |
| [Avvio simultaneo dei runner SSH](evidence/yed1z-runner-journal-2026-12-19/validation.json) | Attesa limitata durante l’apertura concorrente del registro SQLite, senza ripetere comandi o trasferimenti. |
| [Terminale, chat e Full Access](evidence/yed1z-terminal-chat-2026-12-19/validation.json) | Terminale della macchina selezionata, messaggi visibili subito e controlli di Full Access aggiornati. |
| [Explorer per macchina selezionata](evidence/yed1z-explorer-target-2026-12-19/validation.json) | La navigazione dei file segue la macchina scelta in YED1Z sul sito e nell’estensione VS Code. |
| [Allegati in chat](evidence/yed1z-chat-attachments-2026-12-19/validation.json) | Allegati conservati nella bozza e apribili per la verifica prima dell’invio. Avviso duplicato rimosso dalla scheda Modelli. |
| [Durata Sempre](evidence/yed1z-full-access-always-2026-12-19/validation.json) | Full Access fino a revoca per la chat e la cartella confermate, con le durate temporanee esistenti. |
| [Modalità di approvazione](evidence/yed1z-full-access-2026-12-19/validation.json) | Full Access temporaneo per gli amministratori, Explorer nativo in VS Code e dettagli conversazione adattivi. |
| [Esplora file per ruolo](evidence/yed1z-admin-explorer-2026-12-19/validation.json) | Navigazione in sola lettura per gli amministratori, anteprime delle build e restrizioni conservate per gli operatori. |
| [Modelli e passaggi](evidence/yed1z-intelligent-2026-12-19/validation.json) | Scelta automatica, risparmio delle quote cloud, cambio con ricevute e cronologia unica dei tentativi. |
| [Percorsi e ripresa del turno](evidence/yed1z-links-resume-2026-12-19/validation.json) | Verifica dei file, scelta di un altro modello dopo una quota esaurita e conservazione delle azioni già svolte. |
| [Download di più file](evidence/yed1z-transfers-2026-12-19/validation.json) | Approvazioni per file prima della coda di rete, ripresa HTTP e verifica delle ricevute su SSH. |
| [Completamento delle richieste e quote cloud](evidence/yed1z-objectives-2026-12-18/validation.json) | Verifica delle azioni richieste, controllo degli hash su SSH e consumi del modello selezionato con le quote condivise. |
| [Strumenti in parallelo e aggiornamenti di VS Code](evidence/yed1z-parallel-2026-12-18/validation.json) | Dipendenze tra strumenti, scritture SSH su file distinti, consultazioni con allegati e aggiornamento verificato del VSIX. |
| [Continuità della chat e dei download](evidence/yed1z-continuity-2026-12-18/validation.json) | Esiti incerti e verifica differita, download su SSH, archivio per i modelli, assistenti e lettura mirata di sorgenti di grandi dimensioni. |
| [Accesso diretto da VS Code](evidence/yed1z-portal-2026-12-18/validation.json) | Primo accesso, recupero di una connessione locale non raggiungibile, chiavi distinte per indirizzo e gateway personalizzati. |
| [Cartella e download su Remote SSH](evidence/yed1z-gpu-workspace-2026-12-18/validation.json) | Cartella attiva, scadenze delle approvazioni, scrittura, download HTTPS ed esportazione dei file generati. |
| [Chat e codice · Studio creativo](evidence/yed1z-creative-2026-12-17/validation.json) | Gruppi condivisi nel selettore, nelle impostazioni e nei comandi /status e /studio. Pagine dedicate a strumenti e integrazioni MCP. |
| [Catalogo dei modelli e strumenti nelle impostazioni](evidence/yed1z-settings-2026-12-17/validation.json) | Modelli e generatori per macchina e funzione, strumenti, MCP e comandi di chat. |
| [Audit dei percorsi e della selezione dei file](evidence/yed1z-links-audit-2026-12-17/validation.json) | File omonimi, cartelle con molti progetti, selezione in Explorer e clic consecutivi. |
| [Collegamenti abbreviati ed Explorer nativo](evidence/yed1z-native-links-2026-12-17/validation.json) | Apertura dei file dalla chat sul sito e in VS Code, con selezione nativa e percorsi abbreviati. |
| [Contesto Gemini e visualizzazione dei file](evidence/yed1z-file-viewer-2026-12-17/validation.json) | Contesto dei modelli Gemini, visualizzatore comune e selezione in Esplora file dai collegamenti in chat. |
| [Audit di continuità fra chat, modelli e workspace](evidence/yed1z-client-audit-2026-12-17/validation.json) | Verifica della chat e della cartella selezionata, catalogo dei modelli e continuità tra client. |
| [Client Windows e modelli locali su Linux](evidence/yed1z-windows-linux-2026-12-17/validation.json) | Cartella di lavoro e nodi di inferenza, filtro dei modelli e controlli su browser e VS Code. |
| [Catalogo e produzione di giochi in chat](evidence/yed1z-studio-2026-12-17/validation.json) | Catalogo e strumenti della chat per la produzione di giochi. Prove riproducibili, controlli del browser e di VS Code. |
| [Apertura diretta dei file dalla chat](evidence/yed1z-instant-files-2026-12-16/validation.json) | Apertura diretta in Esplora file sul sito e in VS Code. Confronto con il comportamento precedente per percorsi completi e nomi abbreviati. |
| [Collegamenti ai file nelle sottocartelle](evidence/yed1z-file-destinations-2026-12-16/validation.json) | Apertura dei file citati per nome nella chat e individuazione dei file binari nella cartella del progetto, su web e in VS Code. |
| [Percorsi in chat, immagini incollate e schede Git](evidence/yed1z-chat-links-2026-12-16/validation.json) | I percorsi nella chat aprono i file in VS Code o in Esplora file sul sito. Le immagini incollate diventano allegati. In Git il passaggio del mouse evidenzia la scheda e mantiene lo sfondo dei dettagli. |
| [Anteprime nei file interessati e schede Git](evidence/yed1z-file-previews-2026-12-16/validation.json) | Anteprime PNG, MP4 e GLB nei file interessati e repository Git con dettagli in un riquadro dedicato. |
| [Esito del turno e Git pronto all’apertura](evidence/yed1z-turn-status-2026-12-16/validation.json) | Turni completati con avvisi, filtro dei tentativi e riuso della scansione Git sul server e sul PC locale. |
| [Anteprime e salvataggio nel progetto](evidence/yed1z-media-placement-2026-12-16/validation.json) | Anteprime PNG, GLB e MP4 nei passaggi, salvataggio nel progetto e scelta del file in VS Code. |
| [Passaggi e risultati multimediali](evidence/yed1z-turn-flow-2026-12-16/validation.json) | Note e anteprime collegate alle azioni, risposta separata e indicatore del budget di ingresso. |
| [Continuità del lavoro locale](evidence/yed1z-tool-continuity-2026-12-16/validation.json) | Generazioni troncate, consultazioni e salvataggio di asset dal modello in chat. |
| [Multimediali locali](evidence/yed1z-local-media-2026-12-15/validation.json) | Generazione in chat, catalogo dei modelli, coda e salvataggio in VS Code. |
| [Git e immagini in Esplora file](evidence/yed1z-git-preview-2026-12-15/validation.json) | Caricamento, attesa del modello e Git senza chat su web e VS Code. |
| [Caricamento del server ed Esplora file](evidence/yed1z-workbench-2026-12-15/validation.json) | Conversazioni, griglia, Git e terminale su web e VS Code. |
| [Quote di Claude Code e Antigravity](evidence/yed1z-provider-usage-2026-12-15/validation.json) | Finestre di utilizzo e rinnovi nel pannello `/status` su web e VS Code. |
| [Ripresa, Esplora file e Git](evidence/yed1z-recovery-nav-2026-12-15/validation.json) | Recupero del formato dopo la ripresa, navigazione tra i pannelli e rilevamento dei repository annidati. |
| [Turni di chat fino a sette giorni](evidence/yed1z-long-chat-2026-12-15/validation.json) | Budget separati per chat e missioni, limiti in /status e verifica dei timer all’avvio e alla ripresa. |
| [Ripresa del turno interrotto](evidence/yed1z-chat-resume-2026-12-15/validation.json) | Ripresa e chiusura, rinnovo esplicito del budget e verifica delle ricevute su Web e VS Code. |
| [Stato dei modelli, output e allegati](evidence/yed1z-chat-status-2026-12-15/validation.json) | Quote e code con /status, output espandibile e modifica degli allegati. |
| [Git sul PC e continuità delle chat](evidence/yed1z-git-continuity-2026-12-15/validation.json) | Repository locali, identità GitHub nelle chat private e turni oltre 128 azioni. |
| [Audit dei provider e recupero delle chat](evidence/yed1z-provider-audit-2026-12-15/validation.json) | Recupero dopo una risposta interrotta e protezione contro la ripetizione delle scritture. |
| [Turni lunghi e inattività dei modelli](evidence/yed1z-timeouts-2026-12-15/validation.json) | Attesa rinnovata durante la generazione e recupero di una proposta Claude esaurita. |
| [Strumenti e prerequisiti della macchina](evidence/yed1z-capabilities-2026-12-14/validation.json) | Verifiche disponibili sul server, alternative autorizzate e conferma delle installazioni di sistema riconosciute. |
| [Letture nei turni lunghi](evidence/yed1z-long-reads-2026-12-14/validation.json) | Risposte dopo ricerche facoltative fallite, prove obbligatorie e disponibilità di Docker. |
| [Tempo di risposta della chat](evidence/yed1z-first-reply-2026-12-14/validation.json) | Primo testo visibile, cronologia ed eventi in Web e VS Code. |
| [Fonti web locali e invio dei messaggi](evidence/yed1z-local-web-speed-2026-12-14/validation.json) | Selettori di pagina, fonti alternative e invio della chat in Web e VS Code. |
| [Formattazione dei risultati web](evidence/yed1z-web-results-2026-12-14/validation.json) | Sintesi, tabelle, elenchi e fonti della ricerca in Web e VS Code. |
| [Continuità dei turni e output registrato](evidence/yed1z-tool-continuity-2026-12-14/validation.json) | Recupero delle risposte malformate e verifica del testo aggiuntivo prima di offrire l’espansione. |
| [Risultati nel dettaglio delle azioni](evidence/yed1z-action-details-2026-12-14/validation.json) | Conteggi e righe lette nel dettaglio dell’azione aperta, in diretta e nello storico su Web e VS Code. |
| [Ricerca nei file e sul web](evidence/yed1z-tool-resilience-2026-12-14/validation.json) | Ricerca su file singolo, recupero web e gestione degli errori in Web e VS Code. |
| [Spiegazioni dei passaggi e output parziale](evidence/yed1z-step-details-2026-12-14/validation.json) | Aggiornamenti pubblici per azione e avviso visibile solo nel dettaglio aperto, in Web e VS Code. |
| [Diagnostica e manutenzione del server](evidence/yed1z-infra-2026-12-14/validation.json) | Chat private, letture autorizzate, riavvii con approvazione, scelta della cartella e gestione degli errori web. |
| [Passaggi e risultati per tutti i modelli](evidence/yed1z-uniform-steps-2026-12-14/validation.json) | Una voce numerata per azione, commenti pubblici e risultati osservati in Web e VS Code. |
| [Spiegazione di ogni azione](evidence/yed1z-action-explanations-2026-12-14/validation.json) | Frasi prima di ogni azione, aggiornamenti pubblici e descrizioni nella lingua della chat. |
| [Reattività della chat e filtro PC facoltativo](evidence/yed1z-chat-speed-2026-12-13/validation.json) | Filtro locale facoltativo e aggiornamenti mirati durante la scrittura e la risposta. |
| [Approvazioni per conversazione](evidence/yed1z-chat-approval-2026-12-13/validation.json) | Conferma iniziale per chat, persistenza dopo il riavvio e ritorno a Manuale. |
| [Protezione delle cartelle locali](evidence/yed1z-editor-protection-2026-12-13/validation.json) | Percorsi di sistema e personali, controllo di scritture, cestino e comandi distruttivi riconoscibili. |
| [Approvazioni locali per richiesta](evidence/yed1z-editor-automatic-2026-12-13/validation.json) | Modalità manuale e automatica dei comandi locali e verifica dei permessi per ogni richiesta. |
| [Ripresa dopo un comando interrotto](evidence/yed1z-command-recovery-2026-12-13/validation.json) | Timeout con output parziale, consenso locale e recupero dei turni interrotti. |
| [Comandi nativi su Questo PC](evidence/yed1z-editor-native-2026-12-13/validation.json) | Rilevamento della shell, conferma sul PC e ricevute dei comandi della chat. |
| [Continuità delle sessioni locali](evidence/yed1z-local-sessions-2026-12-13/validation.json) | Correzioni dopo lo stato salvato, allegati obbligatori e strumenti nelle chat lunghe. |
| [Avvio a freddo e ricerca locale](evidence/yed1z-local-web-2026-12-13/validation.json) | Tempi di avvio dei modelli locali e selezione delle fonti dopo richieste vuote. |
| [Modelli locali e file interessati](evidence/yed1z-local-models-2026-12-13/validation.json) | Dual Strix, livelli del ragionamento e strumenti sui sette modelli di chat locali. Elenco completo dei file interessati. |
| [Passaggi e allegati della chat](evidence/yed1z-chat-isolation-2026-12-13/validation.json) | Passaggi senza scorrimento interno, chiusura a fine turno e isolamento di bozze, allegati e contesto. |
| [Azioni espandibili in diretta](evidence/yed1z-disclosures-2026-12-13/validation.json) | Apertura mirata, parametri registrati, stato delle azioni e risposta dopo le attività. |
| [Comandi, risultati e immagini in chat](evidence/yed1z-output-2026-12-13/validation.json) | Ordine delle azioni, output copiabile, anteprime ingrandibili e download del file originale. |
| [Passaggi della risposta](evidence/yed1z-steps-2026-12-13/validation.json) | Aggiornamenti pubblici, azioni osservate, misure separate e ricaricamento del pannello. |
| [Azioni della discussione condivisa](evidence/yed1z-thread-actions-2026-12-13/validation.json) | Comandi per autore e collaboratori, larghezza dei pulsanti e ritorno alla chat originale. |
| [Risposte in chat e attività del modello](evidence/yed1z-chat-progress-2026-12-13/validation.json) | Stile delle risposte, Markdown, sintesi pubbliche in diretta e riepilogo delle attività nel browser e in VS Code. |
| [Nomi e ricerca in Esplora file](evidence/yed1z-explorer-2026-12-13/validation.json) | Nomi protetti, link e file speciali con copia del percorso. Verifiche di accesso, ricerca e paginazione. |
| [Qwen4 sulla RTX 3090 e Cartella e Git](evidence/yed1z-qwen4-gpu-2026-12-13/validation.json) | Modello CUDA attivo, priorità di Qwen4 e comandi di Cartella e Git in Chromium e VS Code. |
| [Ritorno alle impostazioni della conversazione](evidence/yed1z-settings-back-2026-12-13/validation.json) | Ritorno al menu, ripristino del focus e cambio di chat. Prove in Chromium e VS Code su Linux. |
| [Profilo bilanciato e identità del PC](evidence/yed1z-balanced-team-2026-12-13/validation.json) | Assegnazione per operatore, modelli per task e nomi dei dispositivi. Verifiche in Chromium e VS Code su Linux. |
| [Interfaccia condivisa e manuale operativo](evidence/yed1z-control-room-ui-2026-12-12/validation.json) | Utenti, conoscenza, discussioni e modelli. Verifiche in Chromium e VS Code su Linux. |
| [Explorer e terminale su Questo PC](evidence/yed1z-native-workbench-2026-12-12/validation.json) | Barra file, terminale interattivo, riconnessione e comando approvato in VS Code su Linux. Windows e contesto Remote SSH simulati. |
| [Archivio per PC e server](evidence/yed1z-machine-archive-2026-12-12/validation.json) | Cronologia, ricerca e paginazione per macchina. Due server con lo stesso percorso in Chromium e due PC omonimi in VS Code su Linux. Dati di prova. |
| [Cartella locale e controlli condivisi](evidence/yed1z-desktop-folder-2026-12-12/validation.json) | Ripristino della cartella dopo il riavvio di VS Code e misure dei pulsanti del dialogo. Chromium e VS Code su Linux. Inferenza simulata. |
| [Terminale locale e continuità delle chat](evidence/yed1z-local-chat-2026-12-12/validation.json) | Scelta della cartella dopo l’eliminazione, titoli brevi, archivio e bozze concorrenti. Chromium e VS Code su Linux. Inferenza simulata. |
| [Explorer, account e dashboard cluster](evidence/yed1z-workbench-details-2026-12-12/validation.json) | Menu compatti, profili Git, azioni provider e telemetria nel popup del nodo. Chromium e VS Code su Linux. Inferenza simulata. |
| [Contesto per modello e richieste lunghe](evidence/yed1z-model-context-2026-12-12/validation.json) | Cambio modello, compattazione automatica e limiti dei turni. Chromium e VS Code su Linux. Inferenza simulata. |
| [Questo PC e cartella di lavoro locale](evidence/yed1z-local-workspace-2026-12-12/validation.json) | Selettore nativo e conversazioni in cartelle distinte su VS Code Linux. Percorsi Windows verificati con test simulati. |
| [Menu del profilo e modello predefinito](evidence/yed1z-profile-menu-2026-12-12/validation.json) | Menu del profilo verificato con tastiera, Chromium e VS Code. Verificata la scelta del modello predefinito con casella selezionata e vuota. |
| [Aspetto e pulsanti dei dialoghi](evidence/yed1z-appearance-actions-2026-12-12/validation.json) | Pulsanti affiancati e allineati ai campi verificati in Chromium e VS Code. Controlli di spaziatura per finestre e pagine. |
| [Strumenti della conversazione e spaziature](evidence/yed1z-conversation-tools-2026-12-12/validation.json) | Strumenti nella chat, navigazione e spaziature verificati in Chromium e VS Code. Due repository annidati per la prova HTTP del percorso Git. |
| [Menu, ricerca Git e spaziature](evidence/yed1z-ui-consistency-2026-12-12/validation.json) | Ricerca e aggiornamento Git, menu condivisi e separatori verificati in Chromium. Explorer e impostazioni chat provati anche in VS Code. |
| [Explorer, Connessioni e diff](evidence/yed1z-explorer-diff-2026-12-12/validation.json) | Riquadri dell’Explorer, filtri di Connessioni e disponibilità del pulsante nei diff verificati in Chromium. Explorer collaudato anche in VS Code. |
| [Barra superiore essenziale](evidence/yed1z-menubar-2026-12-12/validation.json) | Barra superiore e ripristino della disposizione verificati in Chromium, con collaudo del pacchetto in VS Code. |
| [Selezione server e barra attività](evidence/yed1z-server-rail-2026-12-12/validation.json) | Blocco e riattivazione delle attività con la scelta del server, verificati in Chromium e VS Code. |
| [Contesto, conoscenza e approvazioni](evidence/yed1z-approval-activity-2026-12-12/validation.json) | Azioni del contesto, conoscenza, approvazioni e attività verificate in Chromium, con collaudo del pacchetto in VS Code. |
| [Terminale e guida](evidence/yed1z-terminal-guide-2026-12-12/validation.json) | Riquadri del terminale e navigazione della Guida verificati in Chromium e VS Code. |
| [Nomi dei server e terminale](evidence/yed1z-server-names-terminal-2026-12-12/validation.json) | Nomi dei server, terminale, azioni della Dashboard e dei Modelli in Chromium e VS Code. |
| [Sezioni della chat](evidence/yed1z-chat-section-boxes-2026-12-12/validation.json) | Riquadri, separatori e flusso della conversazione verificati in Chromium e VS Code. |
| [Testate, messaggi, connessioni e quote](evidence/yed1z-chat-connections-polish-2026-12-12/validation.json) | Testata della chat, trascrizione, barra Connessioni e popup Quote e priorità, in Chromium e VS Code. |
| [Barra laterale del terminale](evidence/yed1z-terminal-sidebar-2026-12-12/validation.json) | Prima apertura del terminale e gestione delle sessioni in Chromium e VS Code. |
| [Comandi nella home e interfaccia del workbench](evidence/yed1z-compact-workbench-2026-12-12/validation.json) | Comandi approvati dalla home di 01-EVO-X3, Explorer, terminale, Chromium, VS Code e ripristino sintetico. |
| [Continuità del lavoro e verifica delle consegne](evidence/yed1z-harness-continuity-scope-2026-12-12/validation.json) | 1384 test, 71 controlli Chromium, VS Code Linux, cinque riproduzioni dell’audit, build riproducibili e ripristino sintetico. |
| [Chiusura parità harness e terminale server](evidence/yed1z-harness-terminal-closure-2026-12-11/validation.json) | 1.352 test, terminale PTY locale/SSH su 5 server, azioni rapide server/Explorer, ripresa ricevute, ricerca web nativa, browser JS Chromium isolato qualificato e 15/15 utenti/server in produzione. |
| [Etichetta della chat](evidence/yed1z-workspace-badge-text-2026-12-11/validation.json) | Nome del server e percorso nel riquadro colorato. |
| [Navigazione nello storico server](evidence/yed1z-server-home-cleanup-2026-12-11/validation.json) | Freccia Indietro e cartella iniziale della macchina. |
| [Revisione e ricevute qualificate](evidence/yed1z-harness-review-verdict-2026-12-11/validation.json) | Nuova missione in sola lettura, scoperta delle ricevute, revisione indipendente, SSE e privacy; effetti e letture multimodello precedenti mantengono le proprie identità. JavaScript indisponibile; Antigravity con fallback. |
| [Kernel orizzontale e azioni verificate](evidence/yed1z-harness-kernel-2026-12-11/validation.json) | Registro tool, approvazioni, file/diff/terminale/web, quattro provider, controlli dei client e storico dei fallimenti. |
| [Workspace visibile e invii verificati in produzione](evidence/yed1z-workspace-safety-2026-12-11/validation.json) | Release Web e VS Code. Mostra la destinazione della conversazione e blocca gli invii verso una cartella cambiata. |
| [Workspace della chat e ricevute file](evidence/yed1z-workspace-turns-2026-12-11/validation.json) | Badge a schermo intero e stretto, invii obsoleti, prove dei runner e confronto tra modelli. |
| [Registro unico delle macchine](evidence/yed1z-unified-server-page-2026-12-11/validation.json) | Riproduzione dei due elenchi precedenti, conteggio delle macchine nella pagina completa e verifica dell’azione per ciascun server. |
| [Collegamento VPS e radici del team](evidence/yed1z-server-team-access-2026-12-11/validation.json) | Rilevamento di Node su SSH, accesso alle radici registrate e verifica degli alberi delle cinque macchine. |
| [Catalogo server in ordine alfabetico](evidence/yed1z-server-order-2026-12-11/validation.json) | Ordine naturale nella Home e nel registro, identità di selezione e riscontro degli ingressi del coordinator. |
| [Accesso alla cartella iniziale del server](evidence/yed1z-server-root-access-2026-12-11/validation.json) | Segnalazione delle radici private, accesso allo storico e rifiuto della creazione sulle destinazioni riservate. |
| [Conversazioni e file per server](evidence/yed1z-server-conversations-2026-12-10/validation.json) | Accesso diretto alle conversazioni, recupero dello storico e verifica degli alberi delle macchine. |
| [Selezione del server e della cartella](evidence/yed1z-server-destination-2026-12-10/validation.json) | Una scheda per macchina, selezione della radice e verifica della destinazione di scrittura. |
| [Approfondimento della documentazione in chat](evidence/yed1z-docs-followup-2026-12-10/validation.json) | Riconoscimento della richiesta, consultazione di pagine tecniche e identità del runtime e del VSIX. |
| [Server, progetti e cartelle della chat](evidence/yed1z-server-chat-2026-12-10/validation.json) | Registro condiviso, cartelle per conversazione, ricevute tra modelli, domande sul diff e coda dei messaggi. |
| [Ricerca sul web in chat](evidence/yed1z-web-search-chat-2026-12-10/validation.json) | Rilevamento automatico e ricerca prima dell’inferenza. Verifica del riquadro Fonti web. |
| [Cartelle di lavoro](evidence/yed1z-working-folder-labels-2026-12-10/validation.json) | Terminologia Web e VS Code e percorso dei file in Home. |
| [Cataloghi dei provider](evidence/yed1z-provider-catalogues-2026-12-10/validation.json) | Sincronizzazione periodica, gruppi richiudibili, effort Basso e verifica del catalogo Claude reale. |
| [Versioni di Claude Code](evidence/yed1z-claude-versions-2026-12-10/validation.json) | Nomi completi dei tre modelli, rotte conservate e ID completi passati alla CLI. |
| [Riquadro Modello automatico](evidence/yed1z-auto-card-2026-12-09/validation.json) | Altezza adattata al testo nel catalogo Web e nel pannello VS Code. |
| [Cartella di lavoro in VS Code](evidence/yed1z-editor-session-2026-12-09/validation.json) | Scelta nativa, sessione legata all’operatore, scrittura approvata e scadenza della sessione. |
| [Selettore modelli e regole di attesa](evidence/yed1z-picker-redesign-2026-12-09/validation.json) | Catalogo e regole in due schede. Ricerca e modifiche conservate durante il passaggio. |
| [Scelte quando il modello è occupato](evidence/yed1z-routing-ui-2026-12-09/validation.json) | Sezione sempre visibile, predefinito del progetto su una riga e prova Web e VS Code. |
| [Contesto della chat e focus](evidence/yed1z-context-style-2026-12-09/validation.json) | Azione a tutta riga, contorni stabili durante la scrittura e prova Web e VS Code. |
| [Navigazione Indietro e composer](evidence/yed1z-navigation-2026-12-09/validation.json) | Barra superiore, ritorno tra progetto e conversazioni, bozza conservata e chat senza didascalia. |
| [Audit interfaccia Web e VS Code](evidence/yed1z-frontend-audit-2026-12-09/validation.json) | Pannelli stretti, titolo e margini, ridimensionamento delle chat, dialoghi e verifica sul sito pubblico. |
| [Cartelle condivise](evidence/yed1z-team-folders-2026-12-09/validation.json) | Associazioni alla stessa cartella e a sottocartelle, verifica dei permessi e prova Qwen. |
| [Cartelle dei progetti](evidence/yed1z-project-folders-2026-12-09/validation.json) | Creazione sul server, cambio cartella, selezione locale in VS Code e prova Qwen. |
| [Gestione condivisa dei modelli](evidence/yed1z-team-model-management-2026-12-09/validation.json) | Azioni uguali per i tre operatori, protezioni delle rotte pubbliche, Web, VS Code e prova Qwen. |
| [Rimozione del blocco Copilot Chat](evidence/yed1z-remove-copilot-2026-12-09/validation.json) | Pagine Web e VS Code, rimozione dello strumento e verifica dell’API Qwen di Cooper. |
| [Missioni in background e writer SSH](evidence/yed1z-background-missions-2026-12-09/validation.json) | Ripresa, approvazioni persistenti, integrazione Git remota, prova AIR3 e continuità Qwen per Cooper. |
| [Scrittura con il modello scelto](evidence/yed1z-selected-workspace-final-2026-12-09/validation.json) | Scrittura con il modello della chat, approvazioni e continuità Qwen per Cooper. |
| [Composer e approvazioni](evidence/yed1z-composer-approvals-2026-12-09/validation.json) | Scelta delle approvazioni in chat, scrittura verificata nel workspace e continuità Qwen per Cooper. |
| [Modelli e limite quota](evidence/yed1z-quota-fallback-2026-12-09/validation.json) | Modelli cloud selezionabili al limite, passaggio al locale provato sul sito e continuità Qwen per Cooper. |
| [Connessioni cloud del team](evidence/yed1z-team-cloud-live-2026-12-09/validation.json) | Attivazione centralizzata, prove Claude e Antigravity con due operatori, stato Codex e prova Qwen Copilot. |
| [Visibilità del team](evidence/yed1z-team-visibility-2026-12-09/validation.json) | Catalogo cloud comune, elenco del team, progetti condivisi o privati, chat private e continuità Qwen. |
| [Server condivisi del team](evidence/yed1z-team-workspaces-2026-12-09/validation.json) | Accesso alle cinque destinazioni, associazione Web di Cooper, confini dei progetti e prova Qwen Copilot. |
| [Identità della Home](evidence/yed1z-identity-home-2026-12-09/validation.json) | Cambio utente, sessione isolata dal ripristino della Engine Room, Web, VSIX, rollout e continuità Qwen. |
| [Menu utente e chat di progetto](evidence/yed1z-profile-menu-2026-12-09/validation.json) | Nome autenticato, accessi rapidi, chat personali e del team, VSIX, rollout e continuità Qwen. |
| [Riserva cloud al 5%](evidence/yed1z-measured-reserve-2026-12-08/validation.json) | Quote misurate, limite al 95% e passaggio a Qwen. |
| [Quote e riconnessione](evidence/yed1z-quota-reconnect-2026-12-08/validation.json) | Riserva cloud, coda Qwen e accesso guidato. |
| [Origine delle risposte](evidence/yed1z-turn-provenance-2026-12-08/validation.json) | Autore, provider e modello in chat, continuità fra fonti e verifica di Antigravity. |
| [Claude Code personale](evidence/yed1z-claude-personal-2026-12-08/validation.json) | Cambio di modello nella stessa chat, login Claude del titolare e recupero Antigravity. |
| [Selezione diretta Antigravity](evidence/yed1z-model-only-2026-12-08/validation.json) | Un clic sul modello, conservazione della bozza, cambio modello nella stessa conversazione e continuità Qwen. |
| [Controlli dei provider](evidence/yed1z-provider-controls-2026-12-08/validation.json) | Codex, diagnosi Antigravity, avvio di Claude Code, rimozione provider e continuità Qwen. |
| [Connessioni, ragionamento e Squadra](evidence/yed1z-connections-effort-2026-12-08/validation.json) | Schede native, livelli per modello, pannelli stretti, Qwen pubblico e VS Code. |
| [Selettore e cambio modello in chat](evidence/yed1z-picker-switch-2026-12-08/validation.json) | Filtri a tutta larghezza, contesto nel cambio modello, sito pubblico, VS Code e prova Qwen pubblica. |
| [Abbonamenti personali Codex e Claude](evidence/yed1z-native-subscriptions-2026-12-08/validation.json) | Chat Codex con verifica di quota, Claude Pro da terminale, comando Controllo remoto in VS Code e prova Qwen pubblica. |
| [Motore di ricerca Web e collaudo Qwen](evidence/yed1z-project-search-2026-12-08/validation.json) | Layout Web e VS Code, titoli salvati, strumento di ricerca nell’editor e verifica Qwen pubblica. |
| [Sezioni del progetto e ricerca in Copilot](evidence/yed1z-project-workspace-2026-12-08/validation.json) | Layout Web e VS Code, titoli salvati, strumento di ricerca nell’editor e verifica Qwen pubblica. |
| [Schede cloud e ricerca documentazione con Qwen](evidence/yed1z-docs-search-2026-12-08/validation.json) | Schede Cloud Web e VS Code, fonti ufficiali in chat Qwen e verifica API JSON/SSE. |
| [Terminali personali e separatori delle domande](evidence/yed1z-personal-cli-2026-12-08/validation.json) | Avvio di Codex e Claude Code in VS Code, copia del comando sul Web e contrasto delle righe. |
| [Accesso e pubblicazione nota](evidence/yed1z-login-share-2026-12-08/validation.json) | Entrata con chiave e verifica del riquadro di pubblicazione su Web e VS Code. |
| [Pannello Misure](evidence/yed1z-metrics-caption-2026-12-08/validation.json) | Misure di domande e risposte senza la didascalia del provider su Web e VS Code. |
| [Collegamento Engine Room](evidence/yed1z-engine-room-2026-12-08/validation.json) | Accesso alla dashboard hardware dalla barra superiore su Web e VS Code e prova pubblica. |
| [Intestazione, azioni e posizione della chat](evidence/yed1z-message-layout-2026-12-08/validation.json) | Azioni nei messaggi, misure su richiesta e apertura sull’ultimo scambio in Web e VS Code. |
| [Strumenti dei modelli locali](evidence/yed1z-local-tools-2026-12-08/validation.json) | Ciclo tool e ricerca Qwen, citazioni, Web, VS Code e compatibilità Copilot. |
| [Modelli Claude e Codex nel selettore](evidence/yed1z-subscription-picker-2026-12-08/validation.json) | Modelli personali, avvio Sonnet in VS Code, stato Codex e compatibilità Qwen. |
| [Politica senza uso a consumo](evidence/yed1z-included-usage-2026-12-08/validation.json) | Motori condivisi per team, blocco connessioni a consumo e compatibilità Qwen. |
| [Abbonamento Claude nel terminale](evidence/yed1z-claude-subscription-2026-12-08/validation.json) | Avvio dalla cartella dell’editor, verifica dello stato personale e compatibilità Qwen. |
| [Sorgenti CLI e locali](evidence/yed1z-cli-sources-2026-12-08/validation.json) | Verifica di catalogo, onboarding e compatibilità dell’API Qwen. |
| [Scorrimento della barra laterale](evidence/yed1z-sidebar-scroll-2026-12-08/validation.json) | Scorrimento con elenchi lunghi, separazione delle azioni account e verifica sul portale. |
| [Cartella dopo la scelta del progetto](evidence/yed1z-project-folder-2026-12-08/validation.json) | Elenco progetti, scelta della cartella nel progetto e conferma nel browser e in VS Code. |
| [Opzioni chat e Squadra](evidence/yed1z-chat-navigation-2026-12-08/validation.json) | Trascrizione, azioni della conversazione, strumenti di progetto e attività nel browser e in VS Code. |
| [Footer della chat](evidence/yed1z-composer-caption-2026-12-08/validation.json) | Ingombro del composer, avvisi e scorciatoie nel browser e in VS Code. |
| [Spaziatura chat e Git](evidence/yed1z-panel-spacing-2026-12-08/validation.json) | Misure del riquadro azioni e del riepilogo Git nel browser e in VS Code. |
| [Cartella predefinita e barra attività](evidence/yed1z-default-folder-2026-12-08/validation.json) | Selezione, conferma e stato del progetto, Web e VS Code. |
| [YED1Z in VS Code](evidence/yed1z-editor-brand-2026-12-08/validation.json) | Nome installato, comandi nell’editor, parità con il portale e controlli Qwen. |
| [Portale YED1Z](evidence/yed1z-portal-brand-2026-12-08/validation.json) | Nome pubblico nelle dashboard e nella Control Room, branding OMNIREIN in VS Code e controlli Qwen. |
| [Provider cloud e macchine di inferenza](evidence/omnirein-inference-providers-2026-12-08/validation.json) | Catalogo, selettori, rotte locali, prove Web e VS Code e controlli sulle API pubbliche. |
| [Cartella predefinita del progetto e contesto editor](evidence/omnirein-workspace-label-2026-12-08/validation.json) | Etichetta del workspace, confronto dei byte Web e VSIX, verifiche in Chromium e VS Code e controlli pubblici. |
| [Gestione progetti, missioni e layout condiviso](evidence/omnirein-project-order-2026-12-08/validation.json) | Eliminazione con conferma, selettore lingua e gerarchia di squadra, misure in Chromium e VS Code e controlli pubblici. |
| [Contesto, visibilità e attività della chat](evidence/omnirein-chat-workbench-2026-12-08/validation.json) | Web e VS Code, modelli per provider, diff e terminale, prove SSH e verifica delle API pubbliche. |
| [Azioni del progetto e origine dei rami](evidence/omnirein-conversation-branch-2026-12-08/validation.json) | Ramo della conversazione, origine, azioni del progetto, verifiche Web e VS Code e pubblicazione. |
| [Intestazione della conversazione](evidence/omnirein-execution-context-2026-12-08/validation.json) | Stato della chat, riquadro del contesto, verifiche Web e VS Code e pubblicazione. |
| [Home, rinomina e lettura della chat](evidence/omnirein-home-chat-2026-12-08/validation.json) | Larghezze e cronologia su Web e VS Code, logo PNG trasparente, rinomina con ID e messaggi conservati, installazione e verifiche pubbliche. |
| [OMNIREIN su Web e VS Code](evidence/omnirein-2026-12-08/validation.json) | Runtime pubblico, logo originale, asset condivisi con il VSIX, Home e impostazioni, controlli dal browser e riferimenti per il ripristino. |
| [Tabelle e controlli della chat](evidence/table-controls-2026-12-07/validation.json) | Leggibilità delle colonne, scorrimento durante lo streaming, allineamento del logo e dei selettori. |
| [Messaggi utente compatti a destra](evidence/user-bubbles-2026-12-07/validation.json) | Posizione e larghezza delle richieste, risposte a tutta colonna e prove su Web e VS Code. |
| [Larghezza delle risposte in chat](evidence/chat-width-2026-12-07/validation.json) | Misure Web e VS Code, verifica del CSS pubblico, catalogo Gemini osservato. |
| [Catalogo per famiglia e macchina](evidence/model-directory-2026-12-07/validation.json) | Catalogo Antigravity osservato dalla CLI, ordine dei modelli, icone, workbench VS Code e controlli pubblici. |
| [Prove del workbench e dei comandi chat](evidence/square-workbench-2026-12-07/validation.json) | Misure di layout, clipboard, pannello VS Code, dashboard e controlli dopo il rollout. |
| `release/manifest.json` | Versione, revisione qualificata di codice/bundle, runtime, VSIX, provenienza e risultati. |
| `release/checkout.json` nello ZIP | Commit effettivamente esportato con i successivi documenti e prove. |
| `release/SHA256SUMS` | Hash dei file distribuiti, esclusa la lista stessa. |
| `dist/build.json` | Digest degli entrypoint e degli asset runtime. |
| `dist/` | Coordinator, CLI, runner, bridge, dashboard e Control Room Web. |
| [YED1Z for VS Code](../artifacts/yed1z-1.0.0-rc.14.vsix) | Installable extension, ID `funboy.haloforge`. |
| `release/source.bundle` nello ZIP del 2 dicembre | Storia completa di `main` fino alla revisione `07df2e2`. Il commit corrente è su `main`. |
| `release/changes-from-rc5.patch` nello ZIP del 2 dicembre | Diff binario della revisione `07df2e2` rispetto a `b479a3c`. |
| `release/evidence/search-and-alignment-2026-12-07/` | Ricerca Qwen4, allineamenti Web e VS Code, continuità dell’API Qwen per Copilot. |
| `release/evidence/interface-2026-12-07/` | Qualifica di Web, VS Code, dashboard hardware, approvazioni in chat e continuità Qwen. |
| `release/evidence/editor-start-2026-12-07/` | Qualifica della scelta di progetto e conversazione in VS Code, VSIX, runtime e continuità Qwen. |
| `release/evidence/editor-root-2026-12-07/` | Qualifica della root della finestra VS Code, runtime pubblico, VSIX e continuità Qwen. |
| `release/evidence/default-conversation-2026-12-07/` | Qualifica del runtime attivo e del modello di base delle conversazioni del team. |
| `release/evidence/qwen4-chat-2026-12-07/` | Qualifica di Qwen4 CPU, pianificazione Auto e chat Web/VS Code. |
| `release/evidence/cloud-locale-2026-12-07/` | Qualifica dei filtri Cloud/Locale, VS Code e compatibilità Qwen pubblica. |
| `release/evidence/team-quotas-2026-12-07/` | Qualifica delle quote per finestra e delle deleghe e dei target del team. |
| `release/evidence/team-audit-2026-12-07/` | Qualifica precedente del coordinator, chat Auto, API pubbliche, browser ed editor. |
| `release/evidence/team-routing-2026-12-07/` | Qualifica del primo rollout del picker del team, VSIX e regressioni Qwen pubbliche. |
| `release/evidence/qwen-final-language-2026-12-04/` | Runtime pubblico corrente, lingua della risposta finale Qwen e prove su tabelle, citazioni e tool. |
| `release/evidence/qwen-validated-tools-2026-12-04/` | Pubblicazione dei tool Qwen completati e test di chiamate parallele. |
| `release/evidence/qwen-native-defaults-2026-12-04/` | Preset di reasoning Qwen e budget esplicito per richiesta. |
| `release/evidence/qwen-response-2026-12-04/` | Runtime precedente per lingua, strumenti e reasoning Qwen. |
| `release/evidence/qwen-continuity-2026-12-04/` | Qualifica precedente con 765 test, prove dell’API pubblica e rollout di coordinator e bridge Strix. |
| `release/evidence/editor-2026-12-02/` | Qualifica storica con 763 test, 51 scenari Chromium, 5 in VS Code, ingressi pubblici e rollout. |
| `release/evidence/antigravity-picker-2026-12-01/` | Qualifica storica del catalogo Antigravity. |
| `release/evidence/native-harness-2026-11-30/` | Qualifica storica del precedente harness nativo e delle skill. |
| `release/evidence/workbench-2026-11-30/` | Qualifica storica del workbench: fixture, SSH live, browser, editor, stato e rollout. |
| `release/evidence/rc6-team/` | Prove storiche del primo rollout RC6. |
| `release/evidence/rc6/` | Prove originali ricevute, con attribuzione conservata. |
| `release/history/rc6-input/` | Manifest, checksum, handoff, bundle e patch della confezione RC6 ricevuta. |
| `release/history/rc5/`, altre directory storiche | Provenienza delle consegne precedenti. |

Il manifest distingue il commit sorgente, il commit di pubblicazione e il digest
del programma. La CI verifica la presenza del commit sorgente nella storia,
i file distribuiti e le prove. I resoconti dei successivi controlli in produzione
possono essere pubblicati in un commit documentale con lo stesso runtime.

Per ripetere i controlli in un checkout completo e pulito usa la versione
Node del manifest e una directory di build nuova. Il ripristino usa un
database SQLite sintetico e il runtime precedente nella storia Git.

```bash
sha256sum -c release/SHA256SUMS
export YED1Z_BUILD_DIR="$(mktemp -d)"
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
npm run verify:reproducible
npm run verify:release
npm run verify:rollback
```

## Avvio Dual Strix del 24 dicembre

Il [verbale di ammissione](evidence/yed1z-safe-start-2026-12-24/validation.json) documenta la prima qualifica. Il [verbale finale](evidence/yed1z-cold-reserve-2026-12-24/validation.json) distingue il veto rilevato al cambio di runtime dalla successiva prova reale con il servizio systemd aggiornato su entrambi i nodi. La configurazione dei servizi resta esterna al pacchetto. Per diagnosi e ripristino seguire il [contratto operativo](../docs/DUAL-STRIX-ADMISSION.md).

## Archivi storici

Se hai anche lo ZIP storico, esegui `git bundle verify release/source.bundle`
nella copia che contiene il bundle. Per l'intera storia usa il ramo remoto `main`.

Lo ZIP non contiene `node_modules`, database operativi, chiavi, profili OAuth,
backup privati o le root private dei canary. Gli screenshot inclusi nel manuale
usano dati sintetici. Gli endpoint pubblici sono verificati rispetto ai file di
questa consegna; il confronto del workbench conserva i 6 file runtime della dashboard precedente.

I test live non attestano tutte le combinazioni possibili di modelli e account.
Hydrogen GemRouter, il secondo login Codex e gli incrementi di terminale/debugger Web, writer SSH paralleli, mobile e residenza
mantengono i limiti dichiarati nell'handoff. I fallimenti iniziali e le relative
correzioni restano nelle evidenze, separati dalle prove finali riuscite.

`release/evidence/workspace-ssh/` contiene le verifiche ripetute nell’incremento server/workspace; quelle in `rc6-team/` conservano la qualifica precedente.

`release/changes-from-workspace.patch` isola l’incremento corrente rispetto a `6bee2a5`. Le istruzioni e i limiti operativi sono nell’handoff corrente.

`release/changes-from-workbench.patch` isola l’incremento harness nativo rispetto a `7beb09c`. Il Web mantiene la shell IDE, VS Code usa le viste native. Gli account disconnessi e i loro journal non sono inclusi negli artefatti.

`release/changes-from-native-harness.patch` isola il fix del catalogo rispetto a `5ecf95a`. Le prove live enumerano i modelli; non eseguono generazione o riattivazione degli account.

Le prove correnti sono in `release/evidence/account-paths-2026-12-01/`. L’incremento è in `release/changes-from-antigravity-picker.patch`. Codex è un runtime esterno elencato nel manifest.

Le prove dell’updater e del timer sono in `release/evidence/cli-updater-2026-12-01/`.

Le prove di gestione account sono in `release/evidence/human-ux-2026-12-01/`.

Le prove del workbench sono in `release/evidence/workbench-ux-2026-12-01/`. Il
[documento operativo](../docs/WORKBENCH-USO-2026-12-01.md) include uso, collaudo
e ripristino del coordinator e dei runner.

Le prove del 1 dicembre sono in `release/evidence/qwen-restore-2026-12-01/`.
[Ripristino Qwen](../docs/RIPRISTINO-QWEN-2026-12-01.md).
