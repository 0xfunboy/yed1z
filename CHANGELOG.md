# Changelog

## 1.0.0-rc.6 · 29 novembre 2026

Base del team `main-b479a3c`, con dati e dashboard principale preservati.
[Handoff](docs/HANDOFF-RC6.md) · [Requisiti](docs/REQUISITI-RC6.md) ·
[Verifiche](docs/VERIFICA-RC6.md) · [Architettura](docs/ARCHITETTURA-RC6.md).

- Control Room più sobria, temi neutri, attività compatta, task a pagine e
  dettagli progressivi. Corrette navigazione stretta, menu, login e reflow.
- Storico SQL ricercabile e paginato oltre il bootstrap; cursori coerenti
  durante modifiche concorrenti, senza caricare trascrizioni nell'indice.
- Profili squadra versionati, 128 task logici, delega/mailbox persistenti,
  budget condivisi e riparazione limitata dei piani prima degli effetti.
- Writer locali in worktree separati, integrazione controllata e verifiche
  sul candidato comune; conflitti conservati, target remoti ancora seriali.
- Grant per missione, revisione attesa sui comandi, attore distinto dal
  titolare, revoca live e redazione delle fonti private su tutte le viste.
- Checkpoint di testo per task, recupero dopo restart e rilascio corretto
  delle prenotazioni abbandonate. Revoche modello/tool applicate in corsa.
- Equità di ammissione fra utenti/progetti, risorse multiple atomiche,
  limiti di coda e preservazione delle strategie di routing autorizzate.
- Chat e tool verificati separatamente. Antigravity consumer/ignoto fuori
  da pool e rotazione; enforcement distinto da quota, riparazione esplicita.
- Bundle Web/VSCode allineati, API protette e packaging completo. Nessuna
  nuova dipendenza runtime o modifica a servizi e account reali.
- Gate finale: 626 test passati, 0 fallimenti, 1 skip namespace; Chromium
  43/43; upgrade/restore 227; dashboard byte-identica 17/17. Canary live RC6
  ancora da eseguire sul vostro ambiente.

## 1.0.0-rc.5 · 29 novembre 2026

Revisione della RC4 fornita dal team, con le sue variazioni conservate.
[Audit](docs/AUDIT-RC5.md) · [Handoff](docs/HANDOFF-RC5.md) ·
[Alberatura](docs/ARCHITETTURA-RC5.md) · [Verifiche](docs/VERIFICA-RC5.md).

- Router: cancellazione indipendente delle sonde condivise, deadline del
  preflight, attesa zero senza I/O superfluo e acquisizione immediata del
  candidato già migliore secondo policy. Quote e residenza ricontrollate dopo
  le attese; dati fisici scaduti non autorizzano uno switch.
- Identità: chiavi/sessioni e ruoli ricontrollati dopo upload, coda, completion,
  approvazioni e prima di nuovi effetti. Gli stream privati chiudono alla revoca.
- Review legata al tentativo corrente e al digest dei sorgenti esaminati;
  ripresa con nuova review quando cambia il candidato, senza ripetere i writer
  conclusi. Letture testo coerenti con hash dei byte, limiti e confine workspace.
- Integrità visiva: nessuna eliminazione implicita delle immagini dopo un
  errore dell'engine. Il ripiego testuale richiede opt-in ed espone la degradazione.
- UI: allegati e bozza conservati nella conversazione d'origine, storico
  espanso stabile, riconnessione canonica, risposte private invalidate al logout,
  focus e sezioni dell'inspector preservati.
- Separati moduli HTTP, esecuzione agente, routing, codice puro condiviso,
  storico e componenti della squadra. Gate AST su dipendenze e cicli, controlli
  TypeScript aggiuntivi, versione comune e workflow CI.
- Suite integrata: 587 passati, 0 fallimenti, 1 skip esplicito; Chromium 42/42;
  aggiornamento RC4 e restore con 227 invarianti. Le prove RC4 ricevute restano
  storiche. Nessun deploy o nuovo collaudo live di account/nodi eseguito qui.

## 1.0.0-rc.4 · 29 novembre 2026

- Il coordinator prenota il credito disponibile e conserva le ricevute di ammissione, invio e riconciliazione.
- Il progetto collega revisioni dei moduli, modifiche, lettura del codice in review, test e artefatti.
- Web e VS Code condividono le preferenze personali del picker, le bozze e la navigazione nello storico paginato.
- La commutazione di Qwen e DeepSeek sul gateway pubblico è stata provata con richieste concorrenti. Il monitor conserva il valore e la data dell’ultima lettura tachimetrica quando il sensore smette di rispondere.
- Aggiornamento, rollback, requisiti P1–P9 e vincoli osservati sugli account e sul cluster sono nella [consegna RC4](docs/CONSEGNA-RC4.md).

## 1.0.0-rc.3 · 28 novembre 2026

Revisione dell'archivio `StrixHaloCluGateway-main_4.zip`, preservando le modifiche
integrate dal team. [Audit](docs/AUDIT-RC3.md) · [Handoff](docs/HANDOFF-RC3.md).

- Quote e riserve rispettate in ogni strategia, contatori e reset distinti,
  cooldown concorrenti conservati e dati futuri/scaduti esclusi dal ranking.
- Planner informato da capacità, contesto, disponibilità e stime autorizzate;
  invalidazione delle prove di connessione dopo cambi di contratto o login.
- Ordine delle correzioni preservato, fonti riconfermate al dispatch e dopo
  approvazione, budget per tool/output ed estratti dei log con provenienza.
- Storico della facciata preservato fino a 2.048 messaggi; niente taglio nascosto.
- Verifica dei sorgenti anche in workspace condivisi e ricontrollo SSH prima
  di trasmettere l'approvazione. Identità host robuste con topologia ambigua negata.
- Picker con regole conservate e reset espliciti, cronologia stabile durante
  SSE, PAT Git nell'host VS Code, cartella/commit reali del task e focus/accessibilità.
- Preflight dell'isolamento Antigravity senza fallback non isolato. Il gate Linux
  non eseguibile nell'ambiente è dichiarato separatamente dai test superati.
- Prova di upgrade dalla RC2 effettiva, conservazione di profili Git, checkpoint,
  manifest v2, bozze e stato del team; rollback tramite backup completo.

Nessuna dipendenza runtime aggiunta, modifica ai servizi di produzione o
autenticazione commerciale effettuata. Risultati consolidati in
[VERIFICA-RC3](docs/VERIFICA-RC3.md).

## 1.0.0-rc.2 · 28 novembre 2026

- Corretto il taglio silenzioso della conversazione; checkpoint privati versionati, copertura esplicita e manifest per tentativo/rotta.
- Quarantena persistente dei workspace con identità canonica e blocco dei nuovi run sovrapposti.
- Artefatti con digest distinto dai sorgenti, copia congelata, health/rollback della versione e ricevute dei passi.
- Runner SSH protocollo 2 con journal, ammissione, ricevute, processi figli e generazioni; nessun replay cieco.
- Bridge con ammissione di inferenza/lifecycle, gestione durabile degli esiti incerti e riconciliazione coordinata.
- Antigravity read-only rifiutato prima dello spawn; legacy CUDA con token e bind loopback predefinito.
- Routing con attesa delle richieste esterne e confronto di stime esplicite costo/tempo/qualità.
- Storico paginato, citazioni storiche autorizzate, ricerca viewer corretta, dossier e readiness condivisa.
- Posizione/bozze Web–VS Code persistenti con CAS, consumo corretto al primo invio e reset privato al cambio identità.
- Prove locali, browser reale, aggiornamento/rollback, VSIX e manifest di release inclusi; gate live separati.

## 1.0.0-rc.1 · 18 novembre 2026

Il progetto collega chat, percorso degli agenti ed evidenze verificabili sul Web e in VS Code. Il router gestisce profili, quote, motori locali e remoti e la facciata Responses. La Knowledge accetta un encoder locale per la ricerca con citazioni. L’handoff descrive la migrazione sulla porta 8081, il collaudo sui diversi provider e i limiti osservati. [Consegna RC1](docs/CONSEGNA-1.0-RC1.md)

### Ripristino della home hardware

La radice e `/index.html` servono l’HUD originale Dual Strix. `/control` apre il prodotto e `/cockpit` la vista Fleet. I segnalibri storici con `#project=…` riaprono il progetto nella Control Room. Il comando VS Code per aprire il portale e i collegamenti di missione generati dall’app puntano a `/control`. Il nuovo README raccoglie i benchmark e l’indice collega le funzioni dell’interfaccia ai contratti HTTP e ai comandi di amministrazione. [Documentazione del prodotto](docs/README.md)

## 0.4.0 · 17 novembre 2026

### Base della modifica

La base è il tuo archivio installato e modificato
`StrixHaloCluGateway-feature-distributed-control-room.zip`, registrato nel commit
`eb9f7f9e4bd96d252aad7c809fc94ec74fae06a0`. Il confronto visivo e infrastrutturale
usa anche `StrixHaloCluGateway-main_2.zip`. Non è stata sostituita la tua base con
una copia precedente del progetto.

Conservati: vista ospite, API di monitor, intento del collegamento Antigravity
dalla UI, modello di dati 0.3 e identità dell'estensione `funboy.haloforge`.

### Esperienza d'uso

- Tema HUD comune a conversazioni, infrastruttura, squadra, memoria e connessioni,
  coerente con palette e geometrie della dashboard storica.
- Flusso di attività animato da eventi reali; contesto, inferenza, strumenti ed
  evidenze distinguibili. FX disattivabile e reduced motion rispettato.
- Modalità Auto: saluti/stato del servizio immediati e attribuiti, domande in chat,
  richieste operative in missione senza concedere automaticamente permessi.
- Picker con disponibilità, code, cooldown e alternative autorizzate. Aggiornamenti
  live senza ricreare form, perdere focus, scroll o ricerca.
- Collegamento in un'operazione: preset, endpoint precompilati dove noti,
  rilevamento limitato, credenziali, discovery e scelta del modello.
- Cronologia lunga mostrata progressivamente; streaming raggruppato per frame.
- Correzioni di accessibilità e layout stretto: sidebar inattiva fuori dal tab
  order, nomi accessibili dei pulsanti iconici, pannello squadra confinato al
  viewport, ritorno ospite dal login, protezione da risposte tardive del wizard.

### Connessioni e catalogo

- Servizio `Connections`, tipi condivisi e API `options`, `detect`, `connect`.
- Retry idempotenti senza duplicare account/provider; credenziali correggibili
  sullo stesso account. Il rifiuto del provider non disconnette il portale.
- Codex: profili privati per account, login ufficiale, discovery automatica dopo
  conferma, stato occupato distinguibile da login mancante.
- Antigravity: verifica ACP reale; rimossi il catalogo inventato e il falso esito
  di login. CLI mancante, login necessario e protocollo non compatibile hanno
  azioni distinte. Mantiene i limiti di profilo unico e ruolo sviluppatore.
- Ollama: arricchimento limitato dei metadati con `/api/show`, senza generazione
  o caricamento. Capacità e contesto restano ignoti quando non dichiarati.
- Standby distinto da autenticazione/readiness riuscite; ammesso solo dove esiste
  un'attivazione configurata. Un 401/403 non diventa un successo da cache.
- Una discovery completa disabilita le route assenti preservandone gli ID per la
  cronologia; un riavvio non le rende nuovamente disponibili. Le dichiarazioni
  esplicite dell'operatore restano distinguibili dai metadati del provider.
- Modifica delle associazioni hardware sui provider UI propri e inattivi;
  configurazioni da file protette, variazioni durante lease/code/run rifiutate.
- Il bridge VSCode richiede i segreti nel processo host anche per la nuova API.

### Routing e tempi

- Prenotazione atomica di un candidato fra modello scelto e alternative esplicite.
- Vincoli dell'intero provider e di tutti i nodi preservati anche con override
  della route; semaforo per account oltre ai gruppi hardware.
- Quote, accesso, capacità e topologia ricontrollati dopo l'attesa.
- Priorità interattiva con limite ai sorpassi, code cancellabili e con scadenza.
- Probe opzionali dell'engine, indipendenti dalla GPU%; carico esterno distinto
  dai conteggi del coordinator e dalle metriche delle risposte.
- Snapshot di disponibilità ogni due secondi, senza nuovi campioni hardware finti
  né eventi di heartbeat nella cronologia dell'agente.
- Chat con una completion, retrieval vettoriale opzionale limitato a 600 ms e
  contesto FTS disponibile se il modello embedding è occupato.
- Quote/prestazioni mancanti rimangono ignote; nessun cambio account dopo un
  errore di streaming o una chiamata a tool eseguita.
- Interruzioni dopo testo parziale o effetto mutativo conservate come checkpoint:
  il ciclo di riparazione non ripete silenziosamente un comando completato.

### Monitor e rilascio

- Dashboard pubblica preservata, con rimozione di dati privati, URL, indirizzi,
  identità account e dettagli/errori dei sensori. Disattivabile da configurazione.
- Budget SSE ospite separato da quello per account autenticato.
- Template corretto: Qwen del sorgente allegato usa Strix 01; DeepSeek distribuito
  prenota entrambi. È un riferimento da verificare contro l'installazione reale.
- Versioni coordinate di server, CLI, manifest npm e VSIX. Pacchetto completo con
  bundle, test, documentazione e handoff di collaudo/migrazione.

### Stato di verifica

Risultati esatti e log in [`docs/VERIFICA.md`](docs/VERIFICA.md) e
[`docs/VALIDATION.txt`](docs/VALIDATION.txt). Nessun collaudo dei tuoi account,
sensori o engine di produzione è sostituito dai test locali. La revisione grafica
in browser/VSCode reale resta da eseguire: il browser non era avviabile/autorizzato
nell'ambiente di sviluppo. Nessun servizio del cluster è stato fermato o modificato.

## 0.3.0 · 16 novembre 2026

- Sostituito il coordinator Python con un unico runtime TypeScript.
- Separati nodi, risorse di inferenza, account/model route, target di esecuzione e destinazioni di rilascio.
- Introdotti scheduler atomico, missioni persistenti, DAG, controllo per task e ciclo review/verifica/riparazione/rilascio.
- Aggiunti workspace locali/SSH con runner stateless, gestione esiti incerti, ricette e lease anche su directory sovrapposte.
- Ripensata l'interfaccia come Control Room condivisa da web e VS Code.
- Aggiunti allegati, memoria revisionata, ricerca testuale/vettoriale, contesto ispezionabile e report di consegna.
- Implementata telemetria TypeScript, comprese interfacce e contatori di rete; fallback legacy marcati non verificati.
- Conservati adapter ufficiali Codex/Antigravity e provider HTTP, con limiti espliciti di account/sandbox.
- Introdotti ruoli, cifratura dei segreti e import idempotente dello storico 0.2.
- Nessun aggiornamento della produzione o rimozione di servizi è stato eseguito durante la preparazione.
