# RC5 · Struttura della codebase e confini verificabili

La RC5 conserva un coordinator autorevole, applicazione TypeScript, SQLite,
client Web condiviso con VS Code e adapter distinti per inferenza ed esecuzione.
La riorganizzazione segue responsabilità e cicli di vita già presenti. Non
introduce servizi da amministrare, un framework UI o dipendenze runtime nuove.

## Mappa per chi sviluppa

| Percorso | Responsabilità e confine |
|---|---|
| `src/contracts.ts` | Contratti persistenti e di prodotto. Le aggiunte compatibili non riscrivono la storia dei record. |
| `src/shared/` | Funzioni pure di intento, identità dei modelli, policy degli account e limiti dei messaggi, utilizzabili anche nel browser. Non importa coordinator, filesystem o VS Code. |
| `src/server.ts` | Composizione del servizio e registrazione dei percorsi applicativi. Mantiene le API pubbliche esistenti. |
| `src/server/http.ts` | Corpo HTTP con limite e cache per richiesta, JSON ed errori. |
| `src/server/auth.ts` | Credenziali del trasporto, cookie e controlli HTTP comuni. |
| `src/server/event-stream.ts` | Apertura, autorizzazione corrente, proiezione e chiusura degli stream di eventi. |
| `src/server/inference-facade.ts` | Chat Completions/Responses, streaming, ciclo del lease e integrità dell'input visivo. |
| `src/server/routes/connections.ts` | Wizard, account, catalogo e verifica delle capacità, con dipendenze esplicite. |
| `src/orchestrator.ts` | Stato della missione, dipendenze, comandi utente, verifica e rilascio. |
| `src/orchestration/` | Invocazione dell'agente, autorità attuale, provenienza della review, parsing strutturato e policy del ciclo. |
| `src/routing.ts` | Ammissibilità delle rotte, accessi, acquisizione e consegna del lease. |
| `src/routing/` | Ordinamento, preflight di residenza, osservazioni di carico e cancellazione delle sonde condivise. |
| `src/quota-lease.ts`, `src/quota-credit.ts` | Dispatch e contabilità delle prenotazioni di quota. Il ledger RC4 rimane autorevole. |
| `src/adapters/` | Contratti dei provider e trasporti; le metriche comuni sono in `metrics.ts`. Nessun adapter orchestra missioni. |
| `src/execution/` | Workspace, strumenti, processi, worktree, artefatti e runner remoti. Non dipende dal controller HTTP. |
| `src/residency.ts`, `src/node-bridge.ts` | Policy di residenza e ammissione sui nodi, con i confini fisici configurati. |
| `web/app.ts` | Controller del client: navigazione, stato della vista e composizione dei moduli. Non decide autorizzazioni o occupazione della GPU. |
| `web/chat/` | Finestra paginata dello storico, riconciliazione e presentazione dei messaggi. |
| `web/agents/` | Squadra, grafo, inspector e stati condivisi. |
| `web/ui/` | Shell, dialoghi e contratto dei controlli comuni. |
| `vscode/src/` | Host dell'estensione, SecretStorage, trust e trasporto verso il coordinator. Il webview riutilizza il client comune. |
| `tests/fixtures/` | Fixture riusabili, separate dai file che registrano i test. |
| `scripts/architecture/` | Analisi statica dei confini e dei cicli; nessuna dipendenza dell'applicazione da questi script. |
| `scripts/upgrade-fixtures/` | Preparazione dello stato con le API della versione precedente. Backup e ripristino rimangono nel percorso comune di `verify-upgrade.ts`. |
| `docs/`, `release/evidence/`, `qa/` | Contratti, prove della versione, corpus e collaudi storici con provenienza distinta. |

I vecchi import di `src/intent.ts`, `src/model-identity.ts`,
`src/account-routing-policy.ts`, `src/message-limits.ts` e
`src/inference-load.ts` continuano a funzionare tramite re-export. Le
implementazioni sono uniche: le facciate non mantengono copie della logica.

## Riduzione dei punti di accoppiamento

| File | Righe RC4 | Righe RC5 | Responsabilità estratta |
|---|---:|---:|---|
| `src/server.ts` | 1.873 | 1.297 | HTTP, autenticazione, SSE, facciata inferenza, connessioni. |
| `src/orchestrator.ts` | 1.723 | 1.260 | Esecuzione dell'agente, autorità, review e parsing. |
| `src/routing.ts` | 424 | 387 | Tipi del candidato, ordinamento e preflight. |
| `src/inference-load.ts` | 193 | 4 | Osservazioni e monitor spostati nei rispettivi moduli. |
| `web/app.ts` | 3.755 | 3.557 | Storico, messaggi, squadra, shell e dialoghi; il totale comprende le correzioni di concorrenza. |

Il numero di righe serve a localizzare il lavoro, non misura da solo la qualità.
Ogni estrazione conserva un proprietario dello stato e rende esplicite le
dipendenze. `agent-execution.ts` usa un import di tipo del coordinator, senza
caricarne la classe a runtime. I componenti Web non importano `app.ts`.

È stato eliminato un ciclo reale fra gli adapter `inference.ts` e `ollama.ts`:
entrambi usano ora il modulo delle metriche. Gli export precedenti rimangono
compatibili.

## Gate automatico dell'architettura

```bash
npm run architecture
npm run check
```

`check` esegue nell'ordine architettura, TypeScript, test e build. Il report della
RC5 comprende **168 moduli, 538 dipendenze runtime, zero cicli e zero violazioni**.

L'analisi usa l'AST TypeScript, distingue gli import di tipo, considera
re-export, import dinamici letterali e `require` letterali. Verifica percorsi
risolti e componenti fortemente connesse del grafo runtime. Le regole impediscono:

- dipendenze Node/VS Code nei moduli browser o condivisi;
- import runtime del backend nel client, oltre alle quattro facciate pure compatibili;
- dipendenze del codice condiviso da server, orchestrazione o UI;
- import della UI nel server;
- dipendenze di adapter ed esecuzione dal coordinator o dal controller HTTP;
- nuovi cicli runtime e percorsi di import locali non risolti.

Cinque test del checker verificano casi ammessi e violazioni. Il gate non
dimostra l'assenza di ogni forma di accoppiamento: import costruiti dinamicamente,
protocolli esterni e dipendenze semantiche richiedono ancora review.

TypeScript applica anche `noUnusedLocals`, `noUnusedParameters` e
`noFallthroughCasesInSwitch`. `.editorconfig` e `.gitattributes` stabiliscono
fine riga e formattazione di base; non è stata applicata una riscrittura estetica
di tutta la codebase. La versione del runtime deriva da `package.json` tramite
`src/version.ts`; il packaging respinge una versione VSIX diversa.

La workflow `.github/workflows/verify.yml` ripete check, smoke e packaging su
Node 24.22.3 con permessi di lettura del repository. È inclusa nel sorgente;
questa consegna ne ha eseguito i comandi localmente, non una run su GitHub.

## Cosa conviene separare nel prossimo ciclo

`web/app.ts` e `src/server.ts` restano ampi. La prossima estrazione utile è
catalogo/connessioni o impostazioni di progetto nel client, e una famiglia
coerente di route nel server. Ogni passaggio deve preservare selezione, bozza,
identità e contratti HTTP, con prove sul comportamento interessato.

La suddivisione in più package npm non risolve un requisito attuale: i client
usano una build coordinata e il backend mantiene un solo proprietario dello
stato. Un package separato ha senso quando esiste un contratto da versionare o
distribuire indipendentemente, per esempio l'SDK pubblico o il protocollo nodo.

I componenti Python storici restano nei percorsi originali perché appartengono
all'infrastruttura installata. L'applicazione corrente resta TypeScript; la
rimozione degli adapter legacy richiede l'inventario operativo dei loro client.
La descrizione dell'architettura 0.4 è conservata in [ARCHITETTURA.md](ARCHITETTURA.md).
