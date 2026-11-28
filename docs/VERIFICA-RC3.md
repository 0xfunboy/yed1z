# Verifica 1.0.0-rc.3

**28 novembre 2026 · Linux · Node 24.22.3 · npm 11.19.1.**
Base: archivio utente `StrixHaloCluGateway-main_4.zip`, coordinator RC2.

## Risultati del candidato

| Gate | Esito e perimetro |
|---|---|
| TypeScript | Superato, `tsc --noEmit`. |
| Suite completa | **508 test: 507 passati, 0 falliti, 1 saltato**, zero cancellati/todo. |
| Build | Superata per server, CLI, runner, bridge, Web, HUD e VS Code. |
| Smoke bundle | Superato: avvio isolato con soli bundle, senza sorgenti o `node_modules`; setup, login, HTTP/CSP, workspace e shutdown. |
| VSIX | Confezionato `yed1z-control-room-1.0.0-rc.3.vsix`; stessa identità `funboy.haloforge`. |
| Chromium | **40/40 scenari**, Chromium 158.0.8127.0, quattro larghezze e hash degli asset registrati. |
| Accessibilità automatica | Axe 4.14.1, **22 viste, zero violazioni automatiche**; controlli incompleti conservati per verifica manuale. |
| Upgrade/restart/rollback | **157 invarianti**, stato sintetico creato con i moduli RC2 originali e riaperto con RC3; ripristino completo verificato con RC2. |
| Benchmark saluto | 60 campioni dopo 5 warmup; zero inferenza; HTTP loopback p50 **2,48 ms**, p95 **3,61 ms**. |
| Integrità confezione | Manifest, checksum, patch e Git bundle; verifica di corrispondenza asset VSIX/Web/report browser. |
| Cluster/OAuth/editor nativo/produzione | Non eseguiti qui; gate operativi nell'handoff. |

Le categorie non vanno sommate come un'unica suite. I test mirati ripetono casi
presenti nella suite completa e non aumentano il totale. Il singolo skip non è
un test di isolamento superato.

## Il gate Antigravity non eseguibile

Il preflight reale di `bwrap` fallisce perché l'ambiente non permette di creare
il socket `NETLINK_ROUTE` necessario al namespace. La suite registra:

> Sandbox prerequisite unavailable in this host: namespaces.

Il test completo di isolamento filesystem/loopback è saltato dopo questo
riscontro. La RC3 restituisce `ANTIGRAVITY_SANDBOX_UNAVAILABLE` e non esegue la
CLI senza barriera. Le verifiche di annullamento e rifiuto della modalità non
supportata sono eseguite. Il test completo deve passare sotto l'utente e l'unità
systemd effettivi prima di abilitare il percorso testuale isolato in esercizio.

## Baseline e riproduzioni negative

`npm run check` sulla base ricevuta: TypeScript passato; **468 test, 462 passati,
6 falliti**. Cinque errori erano legati a `os.networkInterfaces()` negato; un
altro alle primitive native richieste dal test Antigravity. La build non è
stata raggiunta da quel comando. Il log originale è conservato integralmente.

Sono state poi eseguite sul codice della baseline tre prove di routing: saldo/
riserva ignorati da alcune strategie, timestamp futuro nel ranking, cooldown
cancellato da successo concorrente. Tutte e tre falliscono nel punto previsto.

Tre prove di orchestrazione falliscono per precedenza invertita degli intenti,
memoria ritirata ancora inviata dopo l'attesa, sorgenti modificabili dalla
verifica dopo la review. Il controllo positivo che genera solo un file in
`dist` passa anche sulla baseline. Gli stessi difetti sono coperti e corretti
nel candidato. I sorgenti delle riproduzioni sono in `release/evidence/probes`.

## Prove aggiunte e rafforzate

- Vincoli quota applicati a `pinned`, `same-model` e pool esplicito; contatori
  richieste/token/progetto, reset indipendenti e risposta tardiva.
- Menu planner con soli profili autorizzati, dati ignoti espliciti e provenienza
  delle stime; nessun ID account o segreto nel menu.
- Badge di connessione invalidato da variazioni del contratto/login e timestamp
  non ammissibili; riammissione manuale distinta dall'archiviazione.
- Correzione recente dopo l'istruzione vecchia nel prompt; memoria revocata
  durante attesa e approvazione non usata per nuovi effetti.
- Log oltre 90.000 caratteri: estratto con hash e ID dell'evidenza, coppie tool
  conservate, due chiamate del ricercatore; errore esplicito se il budget non può
  essere rispettato senza togliere istruzioni o protocollo.
- 283 messaggi e confine 2.048 preservati nella facciata; 2.049 rifiutati prima
  dell'inferenza, anche con blocchi iniziali di istruzioni.
- Verifica che modifica sorgenti rifiutata anche senza worktree; build generate
  permesse; consenso SSH ricontrollato prima dell'invio al runner.
- Workspace locali utilizzabili quando il sistema nega la lista interfacce,
  ma nessuna presunzione di host remoto per alias non verificabili.
- Cambio modello e reset parziali senza perdita di policy; thread precedenti
  stabili durante streaming; PAT Git assente dai messaggi verso il webview.

## Rendering e interazione

Il browser esercita `Application` con HTTP e SQLite reali, utenti e dati
fittizi, usando `dist/web`. Le larghezze sono 1366, 390, 320 e 480 px. Sono
controllati chat, temi, picker/regole, wizard da tastiera, catalogo, infrastruttura,
Journey, storico oltre 200 attività, dossier, seconda tab e reduced motion.

Venti delta SSE verificano che un turno precedente mantenga nodo DOM, dettagli
aperti, focus e selezione. Zero chiamate modello, errori client e richieste HTTP
fallite in questa prova. Le strisce interne possono scorrere; la pagina e i
controlli dei dialoghi restano entro il layout verificato.

Gli hash nel report corrispondono agli asset distribuiti. L'accessibilità
incompleta per alcuni controlli di attributi ARIA, contrasto e corrispondenza
nome/testo resta documentata; non è dichiarata conformità WCAG completa.

Non è una prova della finestra nativa VS Code. I test dell'extension host usano
il suo bundle, API VS Code simulate e server HTTP locale. Il collaudo editor/
Remote SSH è separato e rimane da fare sul vostro ambiente.

## Conservazione dello stato

Lo script `verify-upgrade.ts` importa Store, Knowledge, SessionState, compilatore
contesto e WorkspaceGit della RC2 originale. Crea realmente profilo/selezione
Git attraverso le sue API e un vecchio manifest `context-v2`; non confronta
soltanto array vuoti o oggetti non utilizzabili dal prodotto.

Dopo backup offline, RC3 deve conservare identità, sessioni/chiavi, segreti,
profili, progetti, messaggi, revisioni memoria, allegati, chunk/vettori, note
Journey, checkpoint e bozze. Verifica leggibilità del vecchio prompt, uso della
selezione Git, creazione di un nuovo manifest v3 e restart senza doppio recupero.
Il rollback riapre la copia pre-upgrade usando i moduli della vera RC2.

Non è stato aperto il vostro database di esercizio. Non è certificato un
downgrade del database modificato da RC3; il ripristino usa il backup completo.
Le credenziali sintetiche non sono stampate nei report.

## Interpretare il benchmark

Il saluto è una risposta deterministica del servizio con persistenza SQLite,
non una risposta di Qwen/Gemini/Astra. Il benchmark HTTP locale misura 60
richieste sequenziali dopo 5 warmup. Include scheduling e carico dell'host di
prova; non consente un confronto prestazionale con vecchie misure su altri host.

La coda usa 60 richieste simultanee, 30 per gruppo Dual Strix e 30 CUDA, con
occupazione artificiale richiesta di 2 ms. Serve a verificare esclusione e
indipendenza, non a stimare il caricamento dei modelli o i tempi reali della GPU.
I percentili e le condizioni complete sono in `release/evidence/benchmark.json`.

## Riproduzione e fonti della verifica

```bash
npm ci
npm run check
npm run smoke
npm run package:vsix
node scripts/verify-upgrade.ts --baseline /percorso/RC2-originale --output /percorso/upgrade.json
node scripts/benchmark-control-room.ts --output /percorso/benchmark.json
```

Per Chromium e axe: [BROWSER-QA](BROWSER-QA.md). Per il cluster, gli account reali,
le interruzioni e il deploy canary: [Handoff RC3](HANDOFF-RC3.md). L'indice dei log
è in [release/README](../release/README.md). Commit e hash del candidato sono nel
manifest; i documenti di versioni passate non vengono usati come nuovi gate.
