# Verifica RC6 · risultati e confini della consegna

> Documento della confezione RC6 originale. Per l’installazione del team, le correzioni successive e le prove realmente eseguite il 29 novembre consulta [Rollout RC6](ROLLOUT-RC6.md) e [Audit del team](AUDIT-RC6-TEAM.md). Le affermazioni qui sotto mantengono il perimetro storico della confezione.

Data: **29 novembre 2026**. Versione: **1.0.0-rc.6**.
Base: archivio del team `yed1z-control-room-1.0.0-rc.5-main-b479a3c.zip`.

La RC6 ha superato i gate locali di codice, build, API, browser e aggiornamento.
È un candidato confezionato per il rollout controllato descritto nell'handoff.
Non è stato installato sul cluster del team in questa sessione. Le evidenze live
RC5 ricevute conservano la loro attribuzione storica.

## Gate finali

| Verifica | Risultato | Evidenza |
|---|---|---|
| `npm run check` | Superato: architettura, TypeScript, test e build | `release/evidence/rc6/check.txt` |
| Test del monorepo | 627 totali, **626 superati**, 0 falliti, **1 saltato** | Stesso log; motivo dello skip sotto |
| Architettura | 185 moduli, 611 dipendenze runtime, 0 cicli, 0 violazioni | `architecture.json` |
| Build finale dopo le correzioni UI | Superata | `build.txt`, `dist/build.json` |
| Smoke dei bundle standalone | Superato: CLI, avvio via symlink, preservazione setup, HTTP/CSP/asset, login, autorità, workspace, chiusura | `smoke.txt` |
| Packaging VSCode | Superato, ID `funboy.haloforge`, versione RC6 | `package-vsix.txt`, `vsix-identity.json` |
| Identità UI Web/VSCode | app, stile e HTML identici; stessi hash osservati nel browser finale | `asset-identity.json` |
| Chromium reale | **43/43 controlli**, 0 errori JS, 0 errori rete, 0 chiamate modello | `browser.json`, `browser.txt` |
| Aggiornamento da RC5 e restore | **227 controlli superati** su stato sintetico creato con i moduli della RC5 ricevuta | `upgrade-from-rc5.json` |
| Dashboard principale | **17/17 file identici byte per byte** alla base esplicita | `dashboard-preservation.json` |

I percorsi delle evidenze nella tabella, quando abbreviati, sono relativi a
`release/evidence/rc6/`. Il riepilogo elaborabile è `summary.json`; il manifest
in `release/manifest.json` identifica il commit e gli artefatti confezionati.

### Skip della sandbox nativa

Il test «Antigravity text namespace hides the project, protects the working
directory and isolates host loopback» non è stato eseguito: questo host non
consente i namespace Linux richiesti. **Non c'è stato un fallback non isolato.**
Il test di rifiuto preventivo quando la sandbox non è disponibile è passato.
L'isolamento effettivo deve essere ripetuto sul coordinator prima di abilitare
la chat nativa Antigravity. Il precedente collaudo RC5 non sostituisce questo gate.

## Casi sostanziali coperti

### Collaborazione e continuità

Le prove esercitano 1.201 conversazioni, ricerca di messaggi non caricati nella
sidebar, cursori legati all'utente/query/progetto, aggiornamenti concorrenti e
revoche. Una modifica durante il paging non fa sparire una chat dalla scansione.

I grant distinguono lettura, steering, approvazione e rilascio. Il server applica
membership e ruolo correnti, controlla la revisione letta dal collaboratore e
interrompe gli eventi privati dopo la revoca. L'esecuzione rimane sotto l'identità
del titolare; il collaboratore che invia il comando è registrato come attore.

Sono verificati il ritiro delle fonti e la redazione di titoli/citazioni private
in bootstrap, liste, dettagli, dossier, pagine task e risultati dei comandi.
Il prompt canonico del titolare rimane invariato. La condivisione del risultato
di una missione non apre automaticamente la conversazione o gli allegati privati.

Il recupero del testo durante lo streaming usa checkpoint per task/tentativo:
un delta non riscrive tutta la run da 128 task. La riapertura di SQLite recupera
il testo; un checkpoint vecchio non sovrascrive un tentativo nuovo o concluso.

### Squadra, budget e codice prodotto

I test coprono profili versionati, delega durevole e idempotente, mailbox,
profondità e budget comuni, riparazione limitata dei piani, modelli non autorizzati
e revoca di strumenti o modello durante l'esecuzione. Lo steering e la nuova
iterazione liberano le prenotazioni dei task abbandonati, conservando i costi
realmente consumati. Un errore di autorizzazione non avvia una ricerca opportunistica
di un altro modello.

Due writer operano contemporaneamente in **worktree Git reali**; il risultato
combinato riceve una verifica eseguibile. Sono coperti conflitti, candidato sporco,
avanzamento esterno del commit e ripresa dopo pausa. L'inferenza è simulata;
Git, SQLite, filesystem e processo di verifica sono reali. I target SSH mantengono
il fallback seriale, senza dichiarare un isolamento remoto non implementato.

La prova di scala finale usa 128 worker logici, 6 attivi configurati e un picco
osservato di 4. Esegue 130 chiamate simulate: planner, 128 worker e reviewer.
Tempo del singolo campione: **6891 ms**; database **3276800 byte**; RSS osservata
**163061760 byte**. Non è un benchmark di modelli, GPU o throughput produttivo.

### Routing e provider

I test conservano l'ammissione atomica per risorse multiple e verificano l'equità
nelle assegnazioni fra utenti e progetti, i limiti della coda, timeout e cancellazione.
L'equità riguarda l'assegnazione dei lease: non interrompe una generazione avviata
e non garantisce uguale tempo GPU.

Chat e strumenti hanno prove indipendenti, anche quando testati nell'ordine inverso.
Autenticazione, quota e sospensione del servizio restano eventi distinti.
Gli errori di enforcement, anche ricevuti con HTTP 429, non autorizzano rotazione
e restano persistenti fino alla procedura prevista. La riparazione HTTP usa una
sola chat sullo stesso account, con lease, budget, confronto di revisione e audit.

La policy dei profili personali/ignoti Antigravity consente soltanto il percorso
interattivo fissato del titolare, quando il runtime isolato è verificato. Un'etichetta
«Enterprise» nel client non attiva un metodo di autenticazione inesistente.
Le prove sono fixture HTTP/ACP; non attestano il contratto di uno specifico account.

## UX verificata

Chromium **158.0.8127.0**, API HTTP e SQLite reali con utenti e dati sintetici.
Sono coperti temi chiaro/scuro, tastiera, hover/menu, dialoghi, ricerca, bozze,
allegati durante navigazione, squadre grandi, discussione e pannelli stretti.
La lista monta al massimo 24 schede alla volta e raggiunge l'ultimo dei 128 task.

Il test a 720×500 CSS / DPR 2 controlla il reflow corrispondente allo spazio di un
display 1440×1000 a zoom 200%: input, selettore modello e invio restano raggiungibili.
**Non equivale a una sessione con zoom nativo né a un collaudo nell'host VSCode.**
Le tabelle e le barre che richiedono scorrimento interno non sono presentate come
assenza assoluta di contenuto oltre il viewport. Non viene dichiarata conformità
formale di accessibilità.

Gli screenshot selezionati elencati in `summary.json` sono in `screenshots/`.
Rappresentano fixture, non carichi o telemetria del cluster. La dashboard principale
è preservata separatamente, senza applicarle la nuova palette.

## Latenza del percorso semplice

60 saluti HTTP loopback dopo 5 warmup, SQLite reale, richieste sequenziali,
**zero chiamate di inferenza**: p50 **1.91 ms**, p95 **3.63 ms**, massimo **5.09 ms**.
È una misura locale del percorso deterministico; non rappresenta latenza Internet,
Qwen, Codex o Gemini. Il benchmark separa anche la coda su gruppi sintetici dual
Strix e CUDA e non interpreta i timer come utilizzo di hardware reale.

## Cosa manca al via libera operativo

L'handoff contiene i canary di due operatori e un viewer, OAuth autorizzato,
quote reali, provider, contesa Strix/CUDA e ingressi esterni, residenza dei modelli,
runner, disconnessione, rilascio e rollback di un'app reale. Richiedono l'ambiente
e le credenziali del team e **non sono stati eseguiti qui**.

I casi AIR3, Polar ed Eliza con esito atteso sono necessari per misurare il costo
del task riuscito e la qualità della scelta dei modelli. La RC6 non dichiara un
«modello ottimale» sulla base di velocità, token o fixture generiche.

Prima del cutover: backup coerente dello stato e runtime RC5 conservato. Il restore
provato ripristina il backup precedente; non autorizza ad aprire con RC5 un database
che ha già ricevuto mutazioni RC6. Il sorgente, la patch e il bundle Git permettono
al team di esaminare e integrare tutte le modifiche.
