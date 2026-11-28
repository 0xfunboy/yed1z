# yed1z Control Room 1.0.0-rc.2 — handoff operativo

Data: 28 novembre 2026. Base: ZIP StrixHaloCluGateway-main_3.zip, versione 1.0.0-rc.1.
SHA-256 della base: 09e63699a5d9cda3fad212380d133652d9ec8c52236e9792d99a3e2eb5e9e3b1.

> Provenienza: il riepilogo di questa pagina descrive la proposta importata. Per il checkout integrato, le prove ripetute e lo stato del cluster, consultare la [consegna del Gateway](INTEGRAZIONE-GATEWAY-RC2.md).

## Stato della consegna

Questo archivio contiene un candidato completo: monorepo TypeScript, bundle server/CLI/runner/bridge, client Web e VS Code condiviso, VSIX, test, documentazione, storia Git esportata e prove della consegna. Il file release/manifest.json identifica revisione sorgente, ambiente e artefatti; release/SHA256SUMS permette di verificare i file distribuiti.

Le verifiche automatiche usano filesystem, SQLite, HTTP e processi reali in un ambiente controllato. Non sono stati raggiunti 01-EVO-X3, il secondo Strix, aireward-llm, yed1z.ai, account OAuth personali o un vostro target applicativo. Il candidato è installabile e collaudabile; l'idoneità della configurazione di produzione deve essere chiusa con i gate sotto. I risultati RC1 conservati nella vecchia documentazione sono resoconti storici ricevuti, non nuovi test live.

## Esiti della consegna locale

| Verifica | Risultato |
|---|---|
| Baseline RC1 ricevuta | Typecheck, 257/257 test e smoke dei bundle superati. |
| RC2 | Typecheck, 320/320 test, build, smoke standalone e packaging VSIX superati. |
| Chromium reale | 25/25 scenari, quattro larghezze, due temi, tastiera e reduced motion; nessun errore client/HTTP. |
| Aggiornamento/ripristino | 127 invarianti con Store/Knowledge della vera RC1 e backup offline completo; stato sintetico. |
| Saluto HTTP loopback | 60 campioni dopo 5 warmup, zero inferenza, p50 1,05 ms e p95 2,45 ms. Non è una misura della rete o delle GPU. |
| Cluster, OAuth, VS Code reale, deploy applicativo | Non eseguiti in questa sessione; gate C1–C10 sotto. |

I 320 test della suite, i 25 scenari browser e le 127 invarianti di migrazione sono categorie distinte e non vanno sommati come un'unica suite. I report includono ambiente, hash e condizioni. Il ripristino torna al punto del backup RC1; non è un downgrade in-place del nuovo stato.

## Cosa cambia per chi lavora

**Il lavoro resta nel progetto.** Il contesto non viene più tagliato automaticamente a 24 messaggi. La selezione rispetta il budget, conserva i turni coerenti e rende visibili tutte le omissioni. Un checkpoint privato e versionato conserva gli intenti dell'utente; la scheda del contesto permette anche di dichiarare obiettivo, vincoli, decisioni superate e lavoro aperto. Ogni tentativo e cambio rotta conserva un manifest del prompt effettivamente assemblato, con digest e fonti. Le copie del prompt rimangono private e vengono rimosse quando dipendono da una fonte ritirata o non più accessibile.

**Web ed editor condividono posizione e bozze.** Progetto, conversazione e selezione vengono salvati nel coordinator. Due finestre con la stessa identità non possono sovrascrivere silenziosamente la stessa bozza: viene richiesto un confronto delle due versioni. La bozza del primo messaggio viene consumata anche quando la conversazione è appena stata creata. Un cambio di identità rilevato durante il refresh invalida dati, timer e subscription precedenti. Le finestre già aperte mantengono la propria navigazione; non vengono trascinate continuamente dalla navigazione di un collega.

**Collegare non significa soltanto leggere un catalogo.** Wizard, schede e picker distinguono accesso, catalogo, generazione, tool, cancellazione, metriche e sola lettura. La prova risposta/tool si avvia dalla scheda del modello; può consumare quota o caricare un motore. Il tool di prova è un echo senza effetti. I consumi sono attribuiti separatamente alle prove del collegamento. Correggere una connessione mantiene gli ID esistenti.

**La scelta del modello considera risorse e stime dichiarate.** Auto resta confinato alle alternative autorizzate. Può usare ordine, costo stimato o caricamento/decode stimati, con soglia di qualità interna. Occorrono prezzi e misure comparabili e recenti; prezzi sconosciuti non diventano zero. L'occupazione esterna osservata può essere attesa entro una scadenza, senza prenotare inutilmente metà di un gruppo distribuito. La UI non inventa una posizione di coda quando quella del motore non è osservabile.

**Un'interruzione non libera automaticamente una macchina.** Il bridge e il runner conservano ricevute persistenti. Switch/stop e inferenza rispettano i gruppi registrati. Un esito incerto mantiene la quarantena attraverso nuove connessioni e riavvii. La riconciliazione nel coordinator controlla prima la ricevuta del nodo. Anche un nuovo run, un altro progetto o un percorso padre/figlio non può scrivere nello stesso workspace incerto.

**La consegna identifica i byte installati.** Digest sorgenti e digest artefatto sono separati. Quest'ultimo comprende dist/build/.next. Il deploy usa una copia congelata dei byte approvati. Health e rollback verificano l'identità dell'artefatto: HTTP 200 da una versione diversa è un errore. Manifest, step, prove e identità sono nel dossier del run.

## Modifiche di compatibilità da applicare

| Area | Azione necessaria |
|---|---|
| Runner SSH | Distribuire dist/runner.mjs RC2 e negoziare protocollo 2 prima delle mutazioni. Il vecchio runner viene rifiutato prima dell'effetto. |
| Stato del runner | Usare una directory persistente fuori dai workspace e conservarla durante aggiornamento/rollback. Gli alias della stessa macchina devono condividere identità fisica e journal. |
| Ricette deploy | Dichiarare artifact.mode=snapshot e health.version. Pubblicare dal cwd congelato, usando le variabili YED1Z_ARTIFACT_*. |
| App distribuita | Esporre il digest effettivamente installato in X-Yed1z-Artifact oppure nel campo JSON configurato. |
| Vecchie approvazioni | Ripetere la verifica: un digest dei soli sorgenti non identifica i bundle. |
| Antigravity | Sola lettura disabilitata prima dello spawn ACP. Usarlo nel ruolo coder con scrittura autorizzata; scegliere una rotta compatibile per primario, chat e reviewer. |
| Agente CUDA legacy | Configurare AIREWARD_NODE_CONTROL_TOKEN; default bind 127.0.0.1. Aggiornare chi lo chiama prima del cutover. |
| Nodo inferenza | Un solo dominio di ammissione per risorse fisiche condivise; migrare o chiudere i bypass alle porte grezze degli engine. |
| Riconciliazione API | Richiesti executorStopped:true e una prova osservata. Le operazioni RC1 prive di ricevuta remota restano esplicitamente manuali. |

La struttura SQLite centrale conserva gli ID e usa estensioni additive ai record. Non usare l'importatore storico 0.2 per aggiornare RC1 e non rigenerare chiavi, profili o conversazioni. Un rollback del solo binario non annulla effetti già applicati.

## Installazione pulita su ambiente isolato

Prerequisiti: Linux e Node 24.15 o successivo della serie 24. Questa consegna è stata verificata con Node 24.22.3. I bundle non richiedono node_modules per avviarsi.

Dalla radice estratta, usando un workspace di prova già esistente:

    node dist/cli.mjs init --name funboy --workspace /percorso/assoluto/workspace-di-prova --state /percorso/assoluto/stato-di-prova
    YED1Z_STATE_DIR=/percorso/assoluto/stato-di-prova node dist/server.mjs

La CLI mostra la chiave personale una sola volta. Conservarla privatamente. Il config generato appartiene a questa installazione; impostare bind, port e origini in base all'ambiente prima dell'esposizione.

Per VS Code: Extensions → Install from VSIX → artifacts/yed1z-control-room-1.0.0-rc.2.vsix. L'identificativo resta funboy.haloforge. Eseguire “yed1z: Collega il gateway” e indicare URL/chiave; non copiarla in chat o nel repository. In Remote SSH l'estensione gira nel contesto workspace configurato.

## Aggiornamento della vostra installazione RC1

1. Identificare l'unità effettiva del coordinator e il suo utente. Sono inclusi template systemd, ma non sostituiscono l'inventario dei servizi realmente attivi.
2. Mettere in pausa/drain le missioni, rilevare run e switch incerti, verificare che gli esecutori non possano continuare. Salvare prove e ricevute prima della riconciliazione.
3. Fermare il coordinator effettivo per il backup consistente. Il comando CLI backup esporta SQLite; un backup ripristinabile comprende anche config, master.key, allegati, profili nativi e journal dei nodi. Conservare tutto con permessi privati. Non inserire questi dati nello ZIP sorgente.
4. Estrarre RC2 in una directory distinta. Conservare il runtime RC1 e il backup. Usare la configurazione esistente, applicando puntualmente le nuove opzioni: non sostituirla con examples/strix-cluster.json.
5. Provare su copia isolata dello stato. La copia non deve raggiungere lifecycle, runner o deployment di produzione; disabilitare quei riferimenti e usare target canary. Non avviare due coordinator concorrenti contro gli stessi motori commutabili.
6. Aggiornare i runner e i bridge che parteciperanno al canary, conservando i journal. Allineare resourceMachineId, runnerStateDirectory e generazione per tutti gli alias della stessa macchina.
7. Configurare il contratto artefatto/health su una piccola app canary e chiudere i test di seguito.
8. Distribuire Web e VSIX della stessa versione. Verificare /health, /api/bootstrap e dist/build.json. Riprendere gradualmente le richieste solo dopo i gate.

Un aggiornamento non rimuove servizi duplicati automaticamente. Prima di disabilitarne uno, documentare porta, chiamanti, tunnel, ricetta e risorsa fisica: una porta simile non dimostra che il servizio sia ridondante.

## Ripetere le prove locali

Dipendenze di sviluppo bloccate nel package-lock:

    npm ci --ignore-scripts --no-audit --no-fund
    npm run check
    npm run smoke
    npm run package:vsix
    node scripts/benchmark-control-room.ts --output release/evidence/benchmark.json

Il test browser reale usa Chromium e Playwright come dipendenza QA esterna: vedere release/README.md e scripts/browser-smoke.ts. Non viene installato nel runtime. Le verifiche native del client VS Code nella suite passano dal suo trasporto HTTP/RPC; il test browser stretto non è una sessione reale dell'extension host.

Le prove deterministiche coprono contesa, crash, alias, prompt, revoca fonti, rollback e varianti negative. I log finali e i riepiloghi sono in release/evidence/. I percentili del benchmark sono riferiti a HTTP loopback/scheduler fittizio: non rappresentano la velocità dei vostri modelli.

## Gate sul cluster — risultati da registrare

Usare due operatori e un viewer, progetti/RC distinti e un target canary. Per ogni caso conservare configurazione pertinente redatta, revisione, run/task/operation ID, ricevuta e risultato atteso/osservato. Non registrare token OAuth, chiavi o interi log privati non necessari.

| Gate | Procedura | Esito richiesto |
|---|---|---|
| C1 — ingressi | Eseguire scripts/audit-inference-node.ts su ogni host; mappare client, tunnel, engine, encoder e porte. Verificare raggiungibilità delle porte grezze da ogni rete rilevante. | Tutti i chiamanti mutativi/inferenza del dominio passano dall'ammissione scelta; le eccezioni sono esplicite e non vengono dichiarate protette. |
| C2 — contesa | Operatore A avvia una richiesta sul gruppo Dual Strix, B richiede modello incompatibile e un client API usa lo stesso bridge. In parallelo chiedere lavoro sulla 3090 indipendente. | Nessuno scaricamento del modello di A. B attende o usa solo alternative autorizzate; CUDA prosegue se indipendente. |
| C3 — cambio account | Autenticare due identità reali; consumare/simulare in modo controllato la quota della prima prima di output. | Alternativa consentita, account effettivo visibile, stesso intento/correzioni nel manifest. Nessun retry dopo output o effetti parziali. |
| C4 — contesto | 60+ turni, vincolo iniziale corretto dopo, allegato e memoria; cambio finestra, Web → VS Code → Web. | Prompt effettivo con correzione vigente, fonti e omissioni rendicontate, originali conservati. Bozze concorrenti confrontabili. |
| C5 — sola lettura | Antigravity con regole auto-allow e fixture scrivente; Codex sulla propria configurazione ufficiale. | Antigravity rifiutato prima dello spawn per ruoli read-only. Capacità Codex verificata sul runtime reale, senza dedurla dal solo catalogo. |
| C6 — rete persa | Interrompere tunnel/SSH dopo il dispatch; interrogare ricevuta con una nuova connessione. Avviare un nuovo run sullo stesso workspace e uno disgiunto. | Workspace/risorsa incerta bloccati; RC disgiunta prosegue. Riconciliazione negata finché esecutore/gruppi o effetti delegati possono proseguire. |
| C7 — release | Verificare candidato, modificare solo dist, tentare deploy; poi candidato corretto, health con digest errato, rollback. | Bundle alterato respinto; versione errata respinta anche con HTTP 200; ripristino attestato dal digest precedente. |
| C8 — permessi | Viewer cerca e apre revisioni autorizzate, ma non scrive né avvia strumenti. Revocare una memoria/utente. | Nessun testo revocato esposto da citazioni storiche, checkpoint, prompt copiati o nuove pagine dello storico. |
| C9 — client e grafica | Browser desktop/mobile, VS Code reale 320/480 px e Remote SSH, zoom 200%, tastiera e reduced motion. | Focus/scroll/bozza preservati, nessun controllo essenziale irraggiungibile, attività grafica collegata a eventi reali. |
| C10 — rollback installazione | Fermare RC2, accertare tutti gli effetti, ripristinare versione e backup coerenti in ambiente isolato. | Accesso, conversazioni, profili e manifest ritrovati; nessun esecutore vecchio ancora attivo e nessun journal eliminato per aggirare un blocco. |

Diagnostica in sola lettura su ogni host, dopo aver fornito la credenziale tramite ambiente privato:

    node scripts/audit-inference-node.ts --bridge http://127.0.0.1:8181 --token-env YED1Z_NODE_TOKEN

Il report non legge profili OAuth, ambiente dei processi o argomenti della command line. Non certifica da solo firewall, Cloudflare o assenza di bypass.

## Rollback

Fermare le nuove ammissioni e il coordinator RC2. Riconciliare gli effetti già avviati usando i journal correnti; conservare una copia delle prove. Ripristinare runtime, configurazione, profili, chiave master, database e journal come un insieme coerente. Non sovrascrivere uno stato vivo con un vecchio SQLite e non usare il vecchio runner su una risorsa ancora incerta.

Se l'applicazione canary è stata pubblicata, il rollback del coordinator non la riporta indietro: applicare la ricetta di ripristino e verificare l'artefatto atteso. Non cancellare un journal del nodo o ridurre una generazione per far ripartire un comando bloccato.

## Limiti e prossime implementazioni

1. **Collaudo del dominio fisico:** protocollo e ricevute sono implementati; esclusività reale dipende da firewall, tunnel, ingressi e controlli di fine calcolo degli engine installati. Due bridge con DB diversi non sono un lock distribuito.
2. **Identità cloud reali:** il login ufficiale e i profili rimangono; due consensi reali per provider e le quote effettivamente esposte vanno verificati. Un OAuth consumer non diventa automaticamente un'API multiaccount.
3. **Routing più intelligente:** costo/velocità/qualità sono stime esplicite. Non c'è ancora un ottimizzatore della RAM che sfratta automaticamente embedding e visione, né una valutazione appresa che garantisce quale modello risolva ogni problema. Un simile passo richiede misure di workload, priorità e regole di eviction.
4. **Contesto:** conservazione dello stato osservabile e copertura del prompt non trasferiscono KV cache, firme native o ragionamento privato. I checkpoint automatici sono estrattivi; la sintesi semantica e la valutazione dei metodi del team restano da misurare. Manifest per tentativo/cambio rotta, non snapshot di ogni successivo giro tool.
5. **Concorrenza del codice:** writer sullo stesso workspace restano serializzati. RC disgiunte/worktree restano isolate; collaborazione sul modulo comune richiede versione del modulo, integrazione esplicita e test sul candidato comune. Non c'è merge automatico arbitrario di più coder.
6. **Utenti:** stessa identità significa stesso proprietario applicativo, non attribuzione affidabile alla persona fisica. Per sapere chi ha autorizzato una release usare utenti personali e deleghe. Le missioni restano personali, con memorie/risorse condivise esplicitamente; non sono ancora stanze liberamente co-controllate.
7. **Deploy:** ricette fidate; una copia congelata non sostituisce isolamento OS contro codice malevolo. Symlink rifiutati; limite 512 MiB/30.000 voci; dipendenze e segreti esclusi. Immagini grandi richiedono un adapter immutabile dedicato.
8. **Durata/scala:** lo storico di run/evidenze è paginato; il bootstrap delle conversazioni e i manifest molto lunghi meritano ulteriori limiti e misure sul corpus reale del team. I dati finali della coda non sono un SLO di produzione.

Priorità del ciclo successivo: C1–C10 sul cluster; valutazioni ripetute su lavori reali AIR3/Polar/Eliza; policy misurate di residency/eviction; integrazione dei moduli comuni e collaborazione fra operatori; adapter per artefatti grandi. Ogni fase deve aggiungere prove al dossier del candidato effettivamente distribuito.
