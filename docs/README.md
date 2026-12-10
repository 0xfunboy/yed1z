# Documentazione di yed1z

[Gestire le conversazioni](https://yed1z.ai/control#view=manual&topic=conversations) · [Verificare e usare un server SSH](https://yed1z.ai/control#view=manual&topic=ssh) · [Proposta di app mobile](APP-MOBILE.md) · [Audit dell’esperienza Web e VS Code](AUDIT-UX-CONVERSAZIONI.md)


Il [manuale interattivo](https://yed1z.ai/control#view=manual) si apre anche dal menu della Control Room in VS Code. Cerca un argomento, seleziona i punti numerati nelle schermate e usa il pulsante dell’articolo per passare alla funzione. Per le API, apri il riferimento ricercabile in fondo al manuale.

## Consegna corrente — RC6

- [Audit della chat di sviluppo e confronto con gli harness](AUDIT-CHAT-HARNESS-2026-12-10.md)
- [Analisi architetturale Codex, Copilot e YED1Z](report_analisi_agent_harness.md) · [Traccia originale](analisi_agent_harness_codex_copilot.md)
- [Continuità dell’API Qwen per Copilot e inferenza condivisa](CONTINUITA-QWEN-2026-12-04.md)
- [Profili del team, modello automatico e coda locale](PROFILI-TEAM.md)
- [Ripristino Qwen e switch in caso di disconnessione](RIPRISTINO-QWEN-2026-12-01.md)

- [Chat, Explorer, Git e associazione SSH](WORKBENCH-USO-2026-12-01.md)

- [Gestire gli account e connettersi ai server dal Web](CONNESSIONI-UX-2026-12-01.md)

- [Aggiornamento automatico delle CLI](AGGIORNAMENTO-CLI.md)

- [Account, modelli e quote Codex e Antigravity](ACCOUNT-MODELLI-2026-12-01.md)

- [Catalogo Antigravity dopo il login: correzione, prove Web/VS Code e rollout](ANTIGRAVITY-CATALOGO-2026-12-01.md)

- [Harness nativo VS Code, Web completo e skill del progetto](NATIVE-HARNESS-2026-11-30.md)
- [Invarianti e obiettivi del prodotto](PRODUCT-INVARIANTS.md)

- [Cartella corrente in VS Code, inventario cluster e aggiornamento del 2 dicembre](EDITOR-CLUSTER-2026-12-02.md)
- [Workbench a quattro colonne, server SSH, explorer, binding editor e prove del 30 novembre](WORKBENCH-SERVER-2026-11-30.md)
- [Git sui runner SSH: profili personali, fetch, pull, push e ricevute](GIT-REMOTE.md)

- [Rollout effettivo, link di prova, risultati e backup](ROLLOUT-RC6.md)
- [Audit del team e matrice P1–P9 aggiornata](AUDIT-RC6-TEAM.md)
- [Primo incremento server/cartella: ricognizione storica del 29 novembre](WORKSPACE-SERVER-DESIGN.md)

- [Installazione, collaudo sul cluster e rollback](HANDOFF-RC6.md)
- [Requisiti, risultato e limiti del rilascio](REQUISITI-RC6.md)
- [Verifiche locali e canary ancora da eseguire](VERIFICA-RC6.md)
- [Squadra versionata, mailbox, delegazione e writer isolati](RC6-ORCHESTRATION.md)
- [Policy di accesso, capacità indipendenti e riparazione connessioni](RC6-PROVIDERS.md)
- [Control Room sobria, storico e inspector](RC6-UX.md)
- [Alberatura, persistenza e costo dello streaming](ARCHITETTURA-RC6.md)
- [Profilo squadra da adattare ai modelli del progetto](../examples/team-profile-rc6.json)

## Base storica installata e audit — RC5

- [Rollout live: ingressi, runtime installato, prove e rollback](ROLLOUT-RC5.md)
- [Audit del prodotto sul cluster, finding e piano di completamento](AUDIT-PRODOTTO-RC5-LIVE.md)
- [Squadra del progetto, ruoli e obiettivo 128 task](RC5-AUDIT-AGENTI.md)
- [Audit completo, requisiti e problemi corretti](AUDIT-RC5.md)
- [Installazione, aggiornamento, rollback e canary](HANDOFF-RC5.md)
- [Risultati e limiti delle prove](VERIFICA-RC5.md)
- [Alberatura e confini delle dipendenze](ARCHITETTURA-RC5.md)
- [Routing e sonde condivise](RC5-ROUTING.md)
- [Orchestrazione, autorità e review](RC5-ORCHESTRATION.md)
- [Continuità della UI e browser QA](RC5-UX.md)
- [Persistenza e restore da RC4](RC5-MIGRATION.md)

## Base ricevuta — RC4

- [Aprire il servizio, verificare l’artefatto e ripristinare la versione precedente](CONSEGNA-RC4.md)
- [Versioni dei moduli, review e diagnostica dei sorgenti](RC-MODULI.md)
- [Residenza dei modelli, ingressi e memoria GPU](RC4-RESIDENZA.md)
- [Installare il controllo CUDA 8090 e verificare la ricevuta del nodo](RC4-CONTROLLO-NODO.md)
- [Corpus del team, oracoli e risultati per modello](../qa/team-tasks/README.md)
- [Contenuti ed evidenze della confezione](../release/README.md)

## Consegna di partenza — RC3

- [Audit completo, requisiti e priorità](AUDIT-RC3.md)
- [Aggiornamento, rollback e gate cluster](HANDOFF-RC3.md)
- [Risultati esatti delle verifiche](VERIFICA-RC3.md)
- [Quote, account e scelta dei modelli](RC3-ROUTING.md)
- [Intento, contesto e verifica](RC3-ORCHESTRATION.md)
- [Correzioni UX e confini](UX-RC3.md)
- [Requisiti che hanno dato origine alla RC4](PROSSIMO-CICLO-RC4.md)

## Contratti e consegne precedenti

- [Accessi, prove e installazione su questo Gateway](INTEGRAZIONE-GATEWAY-RC2.md)
- [Handoff, installazione e gate cluster](HANDOFF-RC2.md)
- [Matrice requisiti e finding](REQUISITI-RC2.md)
- [Continuità, storico e fonti](RC2-CONTINUITY.md)
- [Esecuzione, quarantena e artefatti](RC2-EXECUTION.md)
- [Ammissione nodi e routing](RC2-NODES.md)
- [Browser QA](BROWSER-QA.md)
- [Evidenze della release](../release/README.md)

Le pagine RC1–RC4 conservano condizioni, date ed esiti delle verifiche precedenti. Per lo stato operativo consulta l'[audit live RC6](AUDIT-RC6-TEAM.md) e il [rollout corrente](ROLLOUT-RC6.md). La RC6 è distribuita sul servizio del team; la versione e il digest effettivi si verificano tramite health e manifest. La [matrice del pacchetto originale](AUDIT-RC5.md#3-confronto-con-il-piano-originale-p1p9) conserva il proprio perimetro di collaudo.


La [dashboard hardware](https://yed1z.ai/) mostra il cluster della macchina di riferimento. La [Control Room](https://yed1z.ai/control) apre lo spazio di lavoro. Questo indice riguarda il coordinator TypeScript **1.0.0-rc.6**, il client Web, l’estensione VS Code e i componenti di nodo. Puoi confrontare il digest restituito da [health](https://yed1z.ai/health) con quello in `release/manifest.json` nella consegna.

| Se stai cercando… | Parti da qui |
|---|---|
| Il flusso quotidiano, dal workspace alla consegna verificata | [Una giornata con l’orchestratore](FLUSSO-ORCHESTRATORE.md) |
| Una presentazione del prodotto, un caso reale e i benchmark | [README del prodotto](../README.md) |
| I passaggi da fare davanti all’interfaccia | [Manuale della Control Room](GUIDA-PRODOTTO.md) |
| Un endpoint, i campi accettati, il permesso o l’errore previsto | [Riferimento HTTP per funzione](RIFERIMENTO-FUNZIONI.md) |
| Un comando da terminale, un’opzione del servizio o il protocollo di nodo | [Riferimento CLI, nodi e VS Code](RIFERIMENTO-CLI.md) |
| I risultati del collaudo e le verifiche da completare con i titolari degli account | [Rollout e handoff RC6](ROLLOUT-RC6.md) |

Per amministrare la porta condivisa 8090 di aireward-llm, consulta la [procedura installata per i client CUDA e il ripristino](OPERAZIONI-CUDA-8090.md).

Per inviare subito una richiesta a Qwen, GLM o a un provider collegato, apri la [guida rapida con i link per modello](PROVA-MODELLI.md).

## Indice delle funzioni

### Monitor e accesso

| Funzione | Cosa spiega la guida |
|---|---|
| [Home, Control Room e Fleet](GUIDA-PRODOTTO.md#ingressi) | Come scegliere l’ingresso, passare da monitor a progetto e usare i vecchi collegamenti alle missioni. |
| [HUD hardware](GUIDA-PRODOTTO.md#hud) | Topologia, nodi, sensori, motore attivo, TTFT, prefill, decode, statistiche e controlli manuali. Le velocità nominali e le etichette della topologia storica sono riferimenti di configurazione. |
| [Sessione, utente e ruoli](GUIDA-PRODOTTO.md#accesso) | Differenze tra ospite, lettore, membro, operatore e amministratore. Chi può vedere un progetto, eseguire strumenti o gestire le connessioni. |
| [Aspetto e sessione HTTP](RIFERIMENTO-FUNZIONI.md#dashboard-sessione-e-preferenze) | Login e logout, cookie, origine ammessa, lettura dello stato iniziale, tema, movimento ed eventi. |

### Progetti, modelli e account

| Funzione | Cosa spiega la guida |
|---|---|
| [Creazione e impostazioni del progetto](GUIDA-PRODOTTO.md#progetto) | Obiettivo, workspace, modello per ruolo, encoder, verifiche e destinazione di rilascio. |
| [Wizard di collegamento](GUIDA-PRODOTTO.md#connessioni) | Scelta del preset, URL del servizio, verifica dell’accesso, scoperta del catalogo e diagnosi di un modello in standby. |
| [Login Codex](GUIDA-PRODOTTO.md#login-codex) | Avvio del login ufficiale, identità del profilo, conferma e rinnovo del catalogo. |
| [Login Antigravity](GUIDA-PRODOTTO.md#login-antigravity) | Consenso Google, consegna del codice alla richiesta attiva, attesa o annullamento e successiva scoperta ACP. |
| [Account privati, deleghe e pool](GUIDA-PRODOTTO.md#account) | Concessione e revoca, più identità per provider e condivisione esplicita dei domini di quota. |
| [Selezione, alternative e coda](GUIDA-PRODOTTO.md#routing) | Scelta per un turno o per il progetto, rotta fissa o automatica, quote sconosciute e contesa fra modelli. |
| [Capacità degli adapter](ADAPTERS.md) | Completamento, streaming, uso, strumenti, embedding, login nativo e limiti del protocollo. |
| [Regole del router](ROUTING.md) | Come vengono prenotate insieme le risorse, quando è ammesso un fallback e come un probe segnala carico esterno. |

### Conversazioni, harness e consegna

| Funzione | Cosa spiega la guida |
|---|---|
| [Chat, cronologia e rami](GUIDA-PRODOTTO.md#chat) | Invio in Auto, Chat o Missione, scelta del modello, allegati, esportazione e ripresa dal turno scelto. |
| [Autonomia e permessi](GUIDA-PRODOTTO.md#autonomia) | Cosa concedi agli agenti, limiti del lavoro e quando una proposta richiede l’intervento dell’operatore. |
| [Controllo della squadra](GUIDA-PRODOTTO.md#squadra) | Lettura del piano, dipendenze, task, istruzioni durante il lavoro, pausa e cambio rotta. |
| [Percorso e prove](GUIDA-PRODOTTO.md#percorso) | Navigazione dal grafo al task, confronto fra eventi passati e live, tentativi, effetti incerti ed evidenze. |
| [RC, moduli condivisi e revisione critica](RC-MODULI.md) | Configurare la distinta, verificare una combinazione di moduli e leggere le prove di integrazione. |
| [Workspace, sincronizzazione e account Git](WORKSPACE-GIT.md) | Per ogni progetto scegli target, cartella, profilo personale e repository. Verifica ramo, pull, push e ricevute. |
| [Server di esecuzione, cartella ed editor](WORKSPACE-SERVER-DESIGN.md) | Dove opera il coordinator, differenza rispetto al server aperto in VS Code, contesto autorizzato e limiti attuali di explorer, comandi e Git SSH. |
| [Esecuzione e worktree](EXECUTION.md) | Dove vengono letti e scritti i file, quali ricette si possono invocare, come si applicano approvazioni e verifiche. |
| [Consegne e rilasci](GUIDA-PRODOTTO.md#consegne) | Apertura del rapporto, importanza del digest, promozione del candidato, health check, rollback e recupero. |

### Knowledge, risorse e misurazione

| Funzione | Cosa spiega la guida |
|---|---|
| [Allegati e memorie](GUIDA-PRODOTTO.md#conoscenza) | Caricare testo, proporre una memoria, distinguere ambito privato e di progetto, approvare, rettificare e ritirare. |
| [Ricerca e citazioni](KNOWLEDGE-MEMORILLA.md) | Come domanda e permessi determinano il corpus, come si combinano lessico e vettori e come riaprire la fonte citata. |
| [Encoder locale](ENCODER-LOCALE.md) | Modello CPU, dimensione dei vettori, installazione riproducibile, indicizzazione incrementale e ricerca multilingue. |
| [Dashboard cluster e risorse](GUIDA-PRODOTTO.md#infrastruttura) | Leggere la topologia e distinguere una connessione configurata, la misura di un sensore e uno slot prenotato. |
| [Consumi](GUIDA-PRODOTTO.md#consumi) | Leggere l’uso per account e rotta, distinguere turno di chat, chiamata di missione, traffico API e archivio importato. |
| [Prestazioni e condizioni di misura](../README.md#prestazioni-misurate) | TTFT su Strix e CUDA, avvio dei modelli, coda reale fra utenti e percentili sotto carico controllato. |

## Integrazione e amministrazione

| Operazione | Riferimento |
|---|---|
| Configurare VS Code, Remote SSH e SecretStorage, inviare la selezione corrente, aprire il portale | [Manuale dell’editor](GUIDA-PRODOTTO.md#vscode) · [Comandi disponibili](RIFERIMENTO-CLI.md#comandi-di-vs-code) |
| Inizializzare il coordinator, aggiungere utenti, eseguire una sonda, importare gli archivi o creare un backup SQLite | [Eseguibili e comandi](RIFERIMENTO-CLI.md#eseguibili-e-comandi) |
| Configurare ascolto, origine pubblica, nodi, gruppi di risorse, target, provider, identità e ricette | [Configurazione del coordinator](RIFERIMENTO-CLI.md#configurazione-del-coordinator) · [Esempio del cluster](../examples/strix-cluster.json) |
| Esporre l’inferenza di un’altra macchina e distinguere credenziali del bridge e del motore | [Adapter di nodo con esempio SSH](NODO-INFERENZA.md) · [Endpoint del bridge](RIFERIMENTO-CLI.md#bridge-di-inferenza) |
| Eseguire operazioni sul filesystem e comandi registrati su un target locale o SSH | [Runner](RIFERIMENTO-CLI.md#runner-di-esecuzione) · [Configurazione di un nodo](../examples/node-runner.json) |
| Configurare test, deploy applicativo e rollback sul target effettivo | [Esecuzione e rilascio](EXECUTION.md) · [Ricetta di esempio](../examples/deployment-recipe.json) |
| Verificare catalogo e generazione con la CLI, analizzare quota esaurita o motore irraggiungibile | [Diagnosi per l’utente](GUIDA-PRODOTTO.md#diagnosi) · [Diagnosi da terminale](RIFERIMENTO-CLI.md#verifica-e-diagnosi) |
| Ricostruire i bundle e il VSIX, ripetere i test o controllare una consegna | [Comandi di sviluppo](../README.md#esercizio-dati-e-licenza) · [Consegna e collaudo RC5](VERIFICA-RC5.md) |

## Indice delle API

Il riferimento specifica metodo, percorso, ruolo, effetto e risultato di ogni operazione. La guida API estesa include gli esempi di payload e la semantica degli eventi. [Riferimento completo](RIFERIMENTO-FUNZIONI.md) · [Contratti ed esempi](API.md)

- [Accesso, proprietà e convenzioni delle richieste](RIFERIMENTO-FUNZIONI.md#convenzioni-di-accesso)
- [Dashboard e sessione](RIFERIMENTO-FUNZIONI.md#dashboard-sessione-e-preferenze)
- [Progetti, conversazioni, messaggi e rami](RIFERIMENTO-FUNZIONI.md#progetti-e-conversazioni)
- [Missioni, task, eventi, approvazioni e azioni su worktree](RIFERIMENTO-FUNZIONI.md#controllo-di-missioni-task-e-approvazioni)
- [Collegamenti, login, deleghe, modelli e catalogo](RIFERIMENTO-FUNZIONI.md#connessioni-account-e-catalogo)
- [Documenti, memoria e fonti citabili](RIFERIMENTO-FUNZIONI.md#documenti-memorie-e-citazioni)
- [Uso, switch motore e gestione utenti](RIFERIMENTO-FUNZIONI.md#misure-switch-e-utenti)
- [Catalogo OpenAI-compatible, Chat Completions, Responses e alias](RIFERIMENTO-FUNZIONI.md#inferenza-compatibile-openai-e-alias)
- [Errori, stati transitori e recupero](RIFERIMENTO-FUNZIONI.md#errori-e-recupero)

## Architettura, evoluzione e collaudi precedenti

Le prove sui task del team coprono correzioni pubbliche AIR3, Eliza e AIRewebCMS, casi sintetici e confronto dei modelli con costi e tempi osservabili. [Corpus e istruzioni](../qa/team-tasks/README.md)

Il [piano di prodotto](PIANO-PRODOTTO-1.0.md) collega le richieste ai criteri di accettazione. La [matrice P1–P9](CONSEGNA-1.0-RC1.md#stato-delle-prove-del-piano) documenta quali passaggi sono stati verificati sui provider, quali su fixture e quali richiedono ancora un consenso o una ricetta di destinazione.

I documenti seguenti descrivono le rispettive versioni storiche. Sono utili per ricostruire una scelta o migrare un archivio proveniente da quella versione.

| Documento | Contenuto |
|---|---|
| [Architettura 0.4](ARCHITETTURA.md) e [UX 0.4](UX.md) | Stato del coordinator, topologia distribuita, progetto e interfacce prima della RC. |
| [Migrazioni precedenti](MIGRATION.md) | Schemi dei vecchi gateway e attribuzione degli archivi di conversazione. Per migrare chiavi e contatori del gateway storico alla RC usa il comando [import-gateway](RIFERIMENTO-CLI.md#eseguibili-e-comandi). |
| [Handoff 0.4](HANDOFF-0.4.md), [verifica 0.4](VERIFICA.md) e [output della validazione](VALIDATION.txt) | Prove riproducibili e limiti della precedente distribuzione. |
| [Audit delle lacune](GAP_AUDIT.md) e [changelog](../CHANGELOG.md) | Evidenze di partenza e successione degli interventi. |

### File del Gateway Python conservati in main

Per l’installazione della Control Room l’entry point è `dist/server.mjs`. Il ramo principale conserva anche i file delle installazioni precedenti, nei loro percorsi originali.

| Componente storico | Funzione |
|---|---|
| [Gateway Python](../gateway.py) e [unità del vecchio servizio](../systemd/yed1z-gateway.service) | Implementazione originaria del gateway e del monitor. In una migrazione individua quale servizio detiene la porta 8081 prima di avviare il coordinator TypeScript. |
| [Agente Aireward](../scripts/aireward-node-agent.py) e [unità del nodo](../systemd/aireward-node-agent.service) | Forniscono telemetria e lifecycle di Strata sui nodi che usano questa infrastruttura. Il coordinator può interagire con il controller configurato. Per aggiungere un nuovo endpoint compatibile trovi anche il [bridge di inferenza TypeScript](NODO-INFERENZA.md). |
| [Test del vecchio protocollo di streaming](../scripts/test_reasoning_stream.py) | Verifica del trasporto storico contro un upstream controllato. La suite del prodotto corrente si esegue con `npm run check`. |
| [Esempio di chiavi](../data/api_keys.json.example) e [schema delle statistiche](../data/stats.json.example) | Formati di riferimento del Gateway precedente. Per attribuire dati ai proprietari durante un’importazione usa la [CLI di migrazione](RIFERIMENTO-CLI.md#eseguibili-e-comandi). |

- [Rollout server/workspace: percorso utente, build installata e collaudi](ROLLOUT-WORKSPACE-SSH.md).
