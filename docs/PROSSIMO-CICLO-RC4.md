# Prossimo incremento · efficienza misurata e consegne fra RC

Questo è un mandato per il ciclo successivo, non una dichiarazione di funzioni
già presenti. La baseline è la RC3 identificata dal manifest della confezione.

## Obiettivo di prodotto

Funboy e Cooper lavorano da Web e VS Code su RC differenti di Eliza/AIR3/Polar.
Un task diagnostico economico può procedere mentre un modello forte tratta una
modifica complessa. Tutte le richieste rispettano account/deleghe, saldo,
priorità, occupazione e identità delle risorse. Una modifica al modulo comune
non è considerata integrata finché la combinazione della RC non è stata testata.
L'interfaccia rende visibili scelte, attese, costo stimato/osservato e stato di
verifica, senza obbligare l'utente a orchestrare manualmente ogni passaggio.

## Istruzioni per chi implementa

Lavora sul checkout corrente, leggi AGENTS.md, AUDIT-RC3.md e l'handoff.
Registra HEAD e variazioni locali; conserva il lavoro successivo alla RC3.
Mantieni TypeScript, coordinator autorevole, contratti condivisi e API
compatibili. Prima riproduci le lacune, poi consegna incrementi separabili.
Non usare quote dichiarate o benchmark fittizi come misure operative.

### Incremento A · credito e ammissione

Implementa un registro di prenotazione per account/dominio e ambito quota
effettivo del provider. Ogni tentativo ha identità stabile e stati almeno:
prenotato, inviato, terminato, annullato prima dell'invio, esito incerto.

Il caso iniziale da risolvere è `remainingRequests:1`, `maxConcurrent:4`:
richieste concorrenti del coordinator non devono tutte consumare lo stesso
credito noto. Il rilascio di una risorsa non restituisce automaticamente una
richiesta già inviata. Due account nello stesso quotaDomain condividono questa
contabilità; domini differenti restano indipendenti.

Definisci come un'osservazione include richieste già in volo e come si gestiscono
header fuori ordine, reset indipendenti, riavvio e assenza di nuove misure.
Mantieni distinti limite, saldo osservato, costo stimato e prenotazioni.
Non promettere controllo del traffico esterno non censito.

Accettazione: test concorrenti su saldo1, annullamento prima/dopo dispatch,
assenza header, reset, 429, successo tardivo, restart, account delegati e domini
condivisi. Ogni rinvio mostra un motivo comprensibile e rimane cancellabile.

### Incremento B · valutare la scelta del modello

Raccogli con il team un corpus iniziale versionato di task accettati/falliti:
diagnostica log, bug locale, memoria C, refactor fra moduli, migrazione dati,
regressione di frontend e integrazione di una dipendenza comune. Usa fixture
pubblicabili o dati redatti, con criteri d'esito eseguibili e budget.

Confronta policy fissa, least-cost e selezione per competenza. Misura successo
sul candidato, regressioni, chiamate, token reali, costo quando noto, attesa,
caricamento, primo contenuto e tempo alla consegna. Ripeti i casi: una singola
risposta riuscita non è una classifica di qualità. Se mancano campioni, dichiara
incertezza e conserva la policy esplicita dell'utente.

Il planner può delegare la diagnosi a un modello meno costoso con obiettivo,
vincoli e riferimenti alle prove; il primario riceve conclusioni tracciabili e
può richiedere altri intervalli di log. Non riversare sempre tutta la chat in
ogni worker né ridurre il compito a un riepilogo privo delle decisioni vigenti.

### Incremento C · residenza e memoria hardware

Definisci per modello/servizio memoria richiesta, gruppi fisici, stato di
residenza, capacità, costo/tempo di load/unload misurati e priorità. Inferenza,
embedding e visione devono rispettare la stessa autorità sulle risorse.

Prima di eviction, verifica assenza di lease incompatibili e attività esterna,
conferma sul nodo e preserva quarantena negli esiti incerti. Considera tempo
di ricaricamento e rischio di continui switch. Non arrestare un servizio usato
dal collega perché una sonda istantanea mostra GPU0%. Un timeout HTTP non è la
conferma che il calcolo sia finito.

Accettazione: Qwen attivo sul primo Strix, richiesta DeepSeek distribuita,
diagnosi cloud ammessa, CUDA con embedding/visione, arrivi simultanei e
annullamento durante load. Confronta con baseline su stesso hardware, senza
retrocedere equità e vincoli di qualità per un miglioramento medio apparente.

### Incremento D · qualità del codice e RC

Introduci una distinta verificabile della consegna: RC, repository, commit
base, versioni dei moduli, candidato, test d'integrazione, artefatto e release.
Ogni promozione di modulo comune elenca le RC impattate e la loro verifica
pendente. Un esito ottenuto su un'altra combinazione resta una prova separata.

Per modifiche critiche aggiungi un profilo di review che richieda evidenza
effettiva sul diff/sorgente, oltre al giudizio del modello. Le ricette di verifica
rimangono operator-owned e legate al candidato.

Valuta due tool di coding con ritorno concreto: patch strutturata con hash e
precondizioni; interrogazioni di simboli/riferimenti/diagnostica LSP per workspace
e revisione. Mantieni ACL, confini filesystem e timeout. Misura token e qualità
prima di rendere obbligatorio un nuovo indice o servizio.

Scrittori paralleli richiedono isolamento per task e un passo di integrazione
con test sul candidato comune. Non basta un worktree per missione per rendere
sicuri due coder che scrivono nello stesso checkout.

### Incremento E · continuità della UX e scala

Persisti le preferenze di routing temporanee fra Web/VS Code con revisione e
conflitti espliciti, separatamente dalle policy condivise di progetto. Evita che
un cambio vista o una risposta tardiva cambi modello/bozza di un'altra chat.

Pagina messaggi e conversazioni nel bootstrap usando query autorizzate sul
database; l'archivio completo deve restare raggiungibile e il compilatore deve
conoscere la copertura effettiva. Misura apertura progetto, memoria e p95 sotto
il picco del team e al doppio del carico osservato.

Usa la grafica per spiegare stato reale: modello/account, nodo, RC, motivo della
coda, dipendenza e verifica mancante. Animazioni da eventi, reduced motion,
tastiera, zoom e lettore di schermo. Verifica il flusso in VS Code reale e Remote
SSH oltre al browser.

## Consegna e gate finale

Per ogni incremento: commit revisionabile, regressione negativa/positiva,
contratto, compatibilità, migrazione e limite. Mantieni un registro dei finding
aperti; non riaprire test già sufficienti senza un rischio concreto.

Gate finale: due operatori e un viewer, due RC e un modulo comune; account
delegati, quota prossima all'esaurimento, Dual Strix conteso, CUDA indipendente,
cambio modello, revoca, crash, recupero, review, test, consegna, deploy e rollback
con digest attestato. Usa prima fixture, poi canary autorizzato. Se manca accesso
consegna il test ripetibile e segnalo come non eseguito.

Consegna monorepo, ZIP e VSIX, manifest/hash, storia Git, evidenze separate fra
fixture e live, handoff e risultati del confronto. Il criterio è il prodotto
osservato sul candidato, non l'affermazione dell'agente di avere finito.
