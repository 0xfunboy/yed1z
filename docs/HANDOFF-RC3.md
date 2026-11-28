# Handoff operativo · yed1z 1.0.0-rc.3

**28 novembre 2026.** Aggiornamento della base `StrixHaloCluGateway-main_4.zip`,
coordinator RC2 ed estensione RC2.5. L'ID VS Code resta `funboy.haloforge`.

## Cosa contiene la confezione

Il monorepo completo comprende sorgenti TypeScript, test, documentazione,
configurazioni di esempio, componenti legacy, bundle in `dist/`, estensione in
`artifacts/`, prove in `release/evidence/`, manifest, checksum e Git bundle.
Sono preservate le variazioni del team: cockpit, catalogo raggruppato,
assegnazioni per task, Journey, Git personale, consegne e guide operative.

Per capire i cambi: [audit](AUDIT-RC3.md), [routing](RC3-ROUTING.md),
[orchestrazione](RC3-ORCHESTRATION.md), [UX](UX-RC3.md). Per gli esiti numerici:
[verifica RC3](VERIFICA-RC3.md). I documenti RC1, RC2 e 0.4 mantengono data e
perimetro originali e non attestano prove nuove.

Questa consegna non modifica la vostra installazione. È un candidato pronto
per il canary; i gate fisici, OAuth ed editor reale sotto restano necessari per
qualificare la configurazione che metterete in produzione.

## Compatibilità e cambi di comportamento

| Area | Comportamento RC3 / azione |
|---|---|
| Stato centrale | Estensioni additive ai record; stessi ID, chiavi, profili, conversazioni e memorie. Nessuna reimportazione 0.2 né nuova `master.key`. |
| Checkpoint/manifest | Vecchi `context-v2` leggibili; nuovi manifest `context-v3`. Il prompt passato non viene riscritto. |
| Web, server, VSIX | Distribuire la stessa release. Il VSIX da solo non aggiorna il servizio o il runner. |
| Runner/bridge | Protocollo 2 conservato. Aggiornare i bundle mantenendo journal, directory e generazione esistenti. L'approvazione SSH riconferma l'autorità prima dell'effetto. |
| Topologia | Se l'OS nega `networkInterfaces`, gli host noti funzionano; alias SSH ambigui senza `resourceMachineId` bloccano nuove assegnazioni con `TOPOLOGY_UNVERIFIED`. Assegnare identità uguali agli alias dello stesso host e distinte a host realmente differenti. |
| Quote | Riserve/saldo esaurito rispettati anche in account fisso e Auto esplicito. Un vecchio successo non annulla un cooldown attivo. |
| Routing via API | Campi omessi ereditano; `null` rimuove attesa, stime token, qualità minima o ottimizzazione. `0` resta un valore esplicito. |
| Chat Completions | Fino a 2.048 messaggi preservati; oltre, 413 `MESSAGES_LIMIT`. Il client deve ridurre consapevolmente il contesto, senza affidarsi al vecchio taglio nascosto. |
| Tool e log | Riduzione estrattiva tracciata quando la finestra non basta. Evidenze oltre 64.000 caratteri restano limitate e dichiarate. |
| Verifica del codice | Le ricette non possono modificare sorgenti dopo la review. Spostare i file generati nelle directory di build; una modifica sorgente richiede un nuovo ciclo di review. |
| Fonte ritirata/cambiata | Nuovo errore `CONTEXT_SOURCE_CHANGED` prima dei dispatch successivi. Ripartire con fonti correnti; un effetto incerto resta da riconciliare. |
| Antigravity testuale | `isolatedAntigravityText` resta opt-in Linux. Preflight del namespace obbligatorio: errore esplicito se indisponibile, nessuna esecuzione senza isolamento. |
| Git VS Code | PAT raccolto dall'host. Vuoto conserva la credenziale; sostituzione/rimozione sono azioni esplicite. |

Una enumerazione di rete negata con almeno un alias SSH irrisolto può bloccare
le nuove assegnazioni anche per un altro target: la guardia non può escludere
che si tratti della stessa macchina. Non aggirarla assegnando identità casuali;
documentare gli host fisici effettivi.

## Verificare il pacchetto e ricostruire

Dalla radice estratta:

```bash
sha256sum -c release/SHA256SUMS
node --version
npm ci
npm run check
npm run smoke
npm run package:vsix
```

Richiesto Node **24.15+ della linea 24**, verificato con **24.22.3**. I bundle
di runtime avviano il prodotto senza `node_modules`; le dipendenze servono per
ricostruzione e test. La confezione non include stato operativo o credenziali.

La storia sorgente può essere ricostruita anche con:

```bash
git clone release/source.bundle yed1z-source
```

Il bundle Git contiene sorgenti e commit; le prove e il VSIX sono nella
confezione. `release/changes-from-rc2.patch` permette di revisionare i cambi
dall'input effettivo. `release/manifest.json` identifica revisioni e gate.

## Aggiornamento RC2 → RC3

1. Identificare unità coordinator effettiva, utente Unix, release attiva,
   `YED1Z_STATE_DIR`, config, origine pubblica, runner e journal dei nodi.
2. Drenare le nuove richieste, completare o mettere in pausa le missioni e
   controllare le operazioni incerte. Una connessione terminata non prova che
   il processo remoto abbia finito.
3. Fermare il coordinator per il backup coerente. Salvare insieme database,
   file WAL/SHM presenti, `master.key`, config, allegati e profili nativi.
   Conservare unità/env/tunnel e journal dei nodi con le stesse protezioni.
4. Estrarre la RC3 in una directory di release distinta. Conservare binari e
   backup RC2. Non sostituire il config reale con un esempio.
5. Provare una copia dello stato con porta/origine separate e target canary.
   Disabilitare in quella copia i lifecycle e deploy di produzione: due
   coordinator non devono controllare gli stessi motori commutabili.
6. Allineare i bundle dei nodi coinvolti, senza eliminare ricevute o diminuire
   generazioni per sbloccare il lavoro. Conservare identità macchina e alias.
7. Eseguire i gate C1–C12 sotto. Poi aggiornare il riferimento alla release
   nell'unità effettiva e avviare un solo coordinator autorevole.
8. Controllare `/health`, login, progetto esistente, stato della coda,
   conversazione lunga, dashboard e una consegna canary. Installare il VSIX RC3.

Per installare nell'editor locale:

```bash
code --install-extension artifacts/yed1z-control-room-1.0.0-rc.3.vsix
```

Su Remote SSH scegliere il lato workspace appropriato dall'interfaccia
dell'editor. `localhost` dell'extension host remoto non è il PC del browser.
Usare “yed1z: Collega il gateway”; conservare la chiave nel percorso protetto,
senza metterla in file di progetto o messaggi.

Per una nuova installazione canary, con workspace già esistente:

```bash
node dist/cli.mjs init --name funboy --workspace /percorso/workspace-canary --state /percorso/stato-canary
YED1Z_STATE_DIR=/percorso/stato-canary node dist/server.mjs
```

Non usare questo comando per creare una nuova identità al posto di quella della
vostra installazione esistente. Le origini HTTPS, i cookie e i bind vanno
configurati per l'ambiente realmente usato.

## Prova di migrazione ripetibile

```bash
node scripts/verify-upgrade.ts --baseline /percorso/RC2-originale --output /percorso/upgrade.json
```

Lo script importa i moduli della release precedente e usa solo stato sintetico
temporaneo. Crea chiavi/sessioni, segreti cifrati, profilo Git e selezione tramite
le API della RC2, checkpoint, un manifest `context-v2`, bozze, contributi del
team, memorie/revisioni, allegati, vettori e un'operazione interrotta. Verifica
upgrade, restart e ripristino di backup con la vecchia implementazione.

Questa prova non sostituisce il test di una copia del vostro database. Il
rollback certificato è il ripristino completo del punto di backup; non è un
downgrade in-place né conserva le modifiche avvenute successivamente.

## Gate sul cluster

Ogni riga deve registrare commit, versioni CLI/engine, identità applicativa,
config pertinente senza segreti, ID run/task/operation e risultato osservato.
Usare due operatori, un viewer, due RC e un'applicazione canary.

| Gate | Procedura e risultato richiesto |
|---|---|
| C1 · Conservazione | Aprire account, progetto, chat lunga, bozza, nota Journey, citazione storica, profilo Git e vecchia consegna. Stessi proprietari/ID; nessuna credenziale duplicata. |
| C2 · Ingressi fisici | Censire porte grezze, tunnel, bridge, `cluster-model`, switch CUDA e tutti i client. Le richieste incompatibili devono passare dalla stessa ammissione; le eccezioni restano dichiarate. |
| C3 · Contesa | A usa Dual Strix, B chiede un modello incompatibile; una terza richiesta usa CUDA indipendente. Nessuno scaricamento durante il lavoro di A; attesa o alternativa autorizzata; CUDA può procedere. |
| C4 · Quote/account | Due profili reali; saldo zero, riserva, cooldown e 429 prima dell'output. Verificare modello/account effettivo e manifest. Registrare anche il caso poche richieste residue/concorrenza: è un limite aperto, non una garanzia già chiusa. |
| C5 · Intenti | 60+ turni con vincolo iniziale corretto, log, allegato e fonte condivisa. Cambio finestra e Web–VS Code. La correzione vigente segue quella vecchia, omissioni visibili e bozza preservata. |
| C6 · Revoca | Ritirare una memoria mentre un task aspetta la GPU e durante approvazione canary. Nessun nuovo dispatch con quella fonte; niente modifica dopo il ritiro. Riconciliare ricevute incerte senza ripetere l'effetto. |
| C7 · Coding/RC | Due worktree, modulo comune, lettura effettiva del diff da parte del revisore, test sul candidato. Una verifica che modifica sorgenti fallisce; la build normale può produrre dist. Non usare i test della RC A come prova della RC B. |
| C8 · Antigravity/Codex | Due login ufficiali separati. Eseguire il gate namespace sotto lo stesso utente/systemd del servizio, con regole auto-allow. Se il preflight fallisce, la modalità isolata deve restare indisponibile. Provare separatamente il writer fidato e il read-only Codex. |
| C9 · Rete/persistenza | Perdita di tunnel dopo dispatch, nuova connessione per ricevuta, restart e tentativo di nuovo writer. Risorsa incerta bloccata; workspace disgiunto libero. Vecchio controller respinto. |
| C10 · Artefatto | Candidato verificato, alterazione di solo dist, health 200 con digest sbagliato e rollback. Rifiuto dei byte non approvati e attestazione della versione ripristinata. |
| C11 · UX reale | Browser desktop, mobile, VS Code 320/480 px e Remote SSH; tastiera, zoom 200%, temi e reduced motion. Durante streaming leggere/copiare un turno vecchio, aprire dettagli, cambiare picker e collegare account senza perdere focus. |
| C12 · Ripristino | Fermare RC3, riconciliare effetti, conservare prove nuove e ripristinare release+backup coerente RC2. Login, storico e profili leggibili; nessun vecchio esecutore ancora attivo. |

Il test automatico di accessibilità accompagna le verifiche visuali, ma non
sostituisce lettore di schermo e uso reale. Il monitor non deve presentare
stima, assenza di dato e valore osservato zero come la stessa cosa.

## Rollback

Fermare nuove ammissioni e coordinator. Verificare gli esecutori ancora attivi e
conservare journal, ricevute e stato candidato per diagnosi. Ripristinare la
release precedente e il backup coerente completo; riavviare un solo servizio.
Un vecchio SQLite non va copiato sopra uno stato vivo. Il rollback dell'harness
non annulla un deploy applicativo: usare la sua ricetta e attestare il digest
ripristinato. Non cancellare journal, cambiare identità fisica o ridurre fencing
per forzare la ripresa.

## Passo successivo

Ordine proposto: credito transazionale, valutazioni del team e politica di
residenza, poi integrazione RC/moduli e strumenti di coding più efficienti.
Il [prompt RC4](PROSSIMO-CICLO-RC4.md) contiene scope e criteri concreti.
