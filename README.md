# YED1Z · Control Room

## 1.0.0-rc.6

Il portale e l’estensione **YED1Z** condividono la Control Room per chat, modelli,
agenti e consegne. Da **Workspace e Git**, l’integrazione con VS Code apre le
viste native di Explorer, Source Control e Remote Explorer.

**Workbench del 30 novembre 2026:** server personali e condivisi, import degli alias
SSH, preparazione guidata dei runner, explorer con selezione visuale del workspace,
associazione verificata della cartella VS Code e Git remoto. La shell a quattro
colonne conserva chat, squadra e Journey, con pannelli ridimensionabili, barra
attività e menu compatti. [Guida e risultati dell’incremento](docs/WORKBENCH-SERVER-2026-11-30.md).

Dalla Home di [YED1Z](https://yed1z.ai/control) scegli il server per aprire il suo
storico e il suo albero dei file. **Nuova conversazione** parte dalla radice
autorizzata. Da **Cartella della chat** puoi limitarla a una sottocartella.
Nell’estensione desktop locale puoi anche scegliere **Questo PC**. La scelta del
modello è indipendente dalla macchina su cui si trovano i file della chat.
[Guida illustrata](https://yed1z.ai/control#view=manual&topic=server-folders) ·
[Alias SSH](https://yed1z.ai/control#view=manual&topic=ssh-alias-import) ·
[Git remoto](docs/GIT-REMOTE.md).

Le prove descritte nei paragrafi seguenti documentano il rollout iniziale RC6;
la qualificazione del workbench è separata nel resoconto collegato sopra.

Questa consegna parte dal `main` RC5 `b479a3c` fornito dal team. La Control Room
ha un'interfaccia più sobria in tema chiaro/scuro, storico ricercabile a pagine,
ruoli e budget configurabili, discussione dei task, missioni condivise tramite
deleghe esplicite e writer Git locali isolati con verifica del risultato comune.
La dashboard hardware principale mantiene i propri file e il proprio stile.

Le prove di chat e strumenti sono indipendenti. Le quote e le code rimangono
distinte dagli errori di autenticazione o dalle sospensioni del servizio. I
profili Antigravity personali/ignoti restano fuori dalla squadra e dalla
rotazione automatica: il login non concede una diversa modalità d'uso.

**RC6 installata sul team il 29 novembre 2026.** L’audit live ha chiuso anche
problemi di ricevute streaming, coda API/harness, ripresa dei writer e selezioni
legacy. **653 test**, Chromium, VS Code reale, due writer Qwen e deploy/rollback
canary verificati. Le prove e i limiti sono nel [rollout RC6](docs/ROLLOUT-RC6.md)
e nell’[audit P1–P9 del team](docs/AUDIT-RC6-TEAM.md). Il [manuale](https://yed1z.ai/control#view=manual)
contiene 35 capitoli in italiano e inglese, con schermate e collegamenti alle funzioni.

**Installazione e collaudo:** [handoff corrente](HANDOFF.md) ·
[squadre](docs/RC6-ORCHESTRATION.md) · [provider](docs/RC6-PROVIDERS.md) ·
[UX](docs/RC6-UX.md) · [istruzioni originali del pacchetto](docs/HANDOFF-RC6.md).
Le evidenze delle precedenti release mantengono date e condizioni originali.

[Catalogo del team](https://yed1z.ai/control#view=models) · [Gemini 4 Hydrogen per account](https://yed1z.ai/control#view=models&q=hydrogen) · [Squadra del progetto](https://yed1z.ai/control#view=agents) · [Workspace e Git](https://yed1z.ai/control#view=workspace) · [Manuale illustrato](https://yed1z.ai/control#view=manual)

Nel catalogo pubblico trovi i motori del cluster. Dopo l’accesso compaiono anche le rotte personali e delegate. Apri la scheda di una rotta per distinguerne fonte, account e capacità. Per scegliere chi lavora sul codice entra nel progetto, apri **Agenti → Modifica ruoli e limiti**, definisci gli incarichi e autorizza i modelli di ciascun ruolo. Le istanze degli agenti vengono create dal piano entro il budget della squadra. Il manuale ha percorsi dedicati per [collegare un account API](https://yed1z.ai/control#view=manual&topic=api-account), [autenticare una CLI](https://yed1z.ai/control#view=manual&topic=cli-account) e [sincronizzare un repository](https://yed1z.ai/control#view=manual&topic=git-sync).


[Prova i modelli sul gateway condiviso](docs/PROVA-MODELLI.md) · [Qwen su Strix](https://yed1z.ai/control#view=control&provider=strix-qwen) · [GLM standard](https://yed1z.ai/control#view=control&provider=cuda-glm&model=glm-5.3-flash) · [GLM abliterato su RTX 3090](https://yed1z.ai/control#view=control&provider=cuda-glm&model=glm-5.3-flash-abliterated)

**Un progetto, più modelli, una traccia verificabile del lavoro.** Con YED1Z puoi far pianificare una modifica a un modello remoto, affidare il codice a una GPU del tuo cluster e chiedere la revisione a un altro account. Dal browser o da VS Code ritrovi la stessa conversazione, i file forniti agli agenti, i test eseguiti e il commit candidato. La dashboard hardware mostra nel frattempo cosa sta facendo la macchina che paga il costo dell’inferenza.

**Versione 1.0.0-rc.6** · [Dashboard hardware](https://yed1z.ai/) · [Control Room](https://yed1z.ai/control) · [Manuale interattivo](https://yed1z.ai/control#view=manual) · [Documentazione](docs/README.md)

Apri il workspace, scegli il progetto e il modello che vuoi alla guida. Puoi fare una domanda in chat o affidare un piano alla squadra. In **Journey** segui il lavoro del progetto e puoi condividere un passaggio con un collega. In **Cluster** vedi le risorse in uso. Nella scheda del run trovi il worktree, gli strumenti invocati, i test e i file consegnati.

La base RC5 aveva corretto concorrenza e continuità: cancellazione indipendente delle sonde condivise, tempi di attesa del router, autorità dopo le attese, review legata al candidato e stabilità di allegati, storico e selezione della chat. Separa trasporto HTTP, orchestrazione, routing e componenti UI, con un gate automatico sui confini delle dipendenze. Il ledger delle quote, le distinte dei moduli e il picker personale condiviso introdotti nella RC4 restano presenti. [Audit RC5](docs/AUDIT-RC5.md) · [Aggiornamento e canary](docs/HANDOFF-RC5.md) · [Verifiche](docs/VERIFICA-RC5.md) · [Alberatura](docs/ARCHITETTURA-RC5.md).

**Il rollout storico RC5 è datato 29 novembre 2026, 17:33 Europe/Rome**, con runner Strix/CUDA e VSIX allineati. Il [registro di rollout](docs/ROLLOUT-RC5.md) identifica runtime, backup e prove. L'[audit live del prodotto](docs/AUDIT-PRODOTTO-RC5-LIVE.md) documenta i difetti UX ancora aperti, i limiti della squadra e il piano fino al prodotto completo. La verticale Qwen con deploy/rollback è riuscita in una delle due esecuzioni: l'esito fallito resta nel dossier. Le misure delle sezioni storiche e del [registro RC4](docs/CONSEGNA-RC4.md) mantengono condizioni e data originali.

Le precedenti [verifiche RC3](docs/VERIFICA-RC3.md), la [consegna RC2](docs/INTEGRAZIONE-GATEWAY-RC2.md) e le misure RC1 più avanti conservano le date e le condizioni originali.

![Dashboard hardware yed1z con topologia Dual Strix, stato del gateway e pannelli di telemetria](docs/media/dashboard-hardware.png)

## Scegli da dove entrare

| Ingresso | Cosa trovi | Quando usarlo |
|---|---|---|
| [Dashboard hardware · /](https://yed1z.ai/) | HUD Strix originale, topologia, strumenti dei nodi, attività e misure del gateway. Il pulsante **Control Room** apre l’applicazione. | Per vedere quale motore è acceso, leggere i sensori o tenere il cluster su un monitor dedicato. |
| [Control Room · /control](https://yed1z.ai/control) | Progetti, conversazioni, agenti, modelli e account, conoscenza, consumi e consegne. | Per lavorare su un progetto, decidere dove eseguirlo e verificare il risultato. |
| [Fleet monitor · /cockpit](https://yed1z.ai/cockpit) | Stato sintetico di nodi, engine e risorse condivise. | Per controllare la disponibilità della flotta. Il vecchio indirizzo [Cockpit Classic](https://yed1z.ai/cockpit/classic) apre la dashboard hardware completa. |
| [Estensione VS Code](vscode/README.md) | La Control Room nell’editor con accesso nativo e invio della selezione al contesto. | Per passare da un file alla conversazione e riaprire nel browser la stessa missione. |
| [API del gateway](docs/RIFERIMENTO-FUNZIONI.md) | Catalogo per utente, Chat Completions, Responses, streaming e controllo dei progetti. | Per usare il cluster da un client compatibile o integrare il coordinator nel proprio software. |

## Indice del prodotto

- [Una missione con tre fonti di inferenza](#una-missione-con-tre-fonti-di-inferenza)
- [Cosa mostra la dashboard hardware](#cosa-mostra-la-dashboard-hardware)
- [Account, quote e scelta del motore](#account-quote-e-scelta-del-motore)
- [Dalla conversazione alla consegna](#dalla-conversazione-alla-consegna)
- [Conoscenza e contesto](#conoscenza-e-contesto)
- [Prestazioni misurate](#prestazioni-misurate)
- [Installazione e primo progetto](#installazione-e-primo-progetto)
- [Collegare hardware e client](#collegare-hardware-e-client)
- [Esercizio, dati e licenza](#esercizio-dati-e-licenza)

## Una missione con tre fonti di inferenza

Nel collaudo del 18 novembre 2026 abbiamo chiesto al sistema di correggere la gestione dei fine riga in un piccolo progetto JavaScript e di preservare le righe vuote. Lo stesso obiettivo, il file allegato e il criterio di verifica sono rimasti disponibili lungo tutta la missione.

| Passaggio | Chi lo ha eseguito | Cosa ha lasciato nel progetto |
|---|---|---|
| Pianificazione | Astra via GemRouter | Piano, assegnazioni e dipendenze fra i task |
| Modifica | Qwen su Strix | Modifica di `index.js` nel worktree dedicato |
| Revisione | Codex con account autenticato | Lettura del file effettivo con `yed1z_read_file`, contenuto letto e digest SHA-256 |
| Verifica | Runner del target | Esecuzioni riuscite di `npm test` e `npm run build`, report e commit candidato |

Aprendo **Percorso del progetto** puoi selezionare il revisore nel grafo, leggere il file su cui ha basato il giudizio e passare al risultato del verificatore. Gli otto eventi di inferenza della missione corrispondono a due chiamate GemRouter, cinque Qwen e un turno nativo Codex. Un’altra missione ha verificato anche la promozione del candidato su un ramo Git dedicato. [Esiti, contatori e prove del collaudo](docs/CONSEGNA-1.0-RC1.md#missione-finale-con-tre-fonti)

## Cosa mostra la dashboard hardware

La home è il cockpit del Gateway originale. Puoi osservare i due Strix, il nodo CUDA e il percorso della richiesta, ruotare la topologia, leggere i pannelli hardware e passare dalla vista cluster al progetto senza cambiare dominio.

| Lettura | Come interpretarla |
|---|---|
| Nodi e sensori | Carico, memoria, temperatura e potenza dipendono dai sensori esposti dal nodo. L’interfaccia distingue un valore osservato pari a zero da una misura assente. |
| Motore attivo e richieste in corso | Aiutano a capire se l’attesa deriva da una risorsa occupata o dall’avvio del motore. La topologia configurata descrive le connessioni note all’operatore. |
| Oscilloscopio CRT | **Inferenza** confronta le velocità misurate sulle API e nell’harness. **Rete** segue i ping USB4 e LAN anche a GPU ferme. L’ultima misura resta datata quando la sorgente si interrompe. |
| Primo token, prefill e decode | Descrivono fasi diverse della generazione. I valori dipendono da motore, modello, contesto e dettagli restituiti dall’upstream. |
| Statistiche del gateway | Le richieste alla facciata API hanno contatori propri. Per le chiamate degli agenti e l’uso per account apri **Consumi** nella Control Room. |
| Accesso e preferenze | L’HUD e la Control Room offrono italiano e inglese. Il tema iniziale segue il sistema e il pulsante sole/luna permette di cambiarlo. La modalità ospite usa la proiezione pubblica quando abilitata. Lo switch manuale del motore richiede autorizzazione. |

[Guida alla dashboard e ai suoi comandi](docs/GUIDA-PRODOTTO.md#hud)

## Account, quote e scelta del motore

L’installazione del team pubblica le CLI ufficiali e i motori locali. Le fonti esterne ritirate rimangono soltanto come riferimenti storici.

In **Account e connessioni** colleghi un provider, scegli il profilo e interroghi il suo catalogo. La rotta identifica il modello offerto da **quell’account**. Due account possono esporre lo stesso nome di modello e avere quote, autorizzazioni e disponibilità differenti. Il modello può cambiare fra un turno e il successivo mantenendo storia e allegati nel progetto.

| Fonte | Collegamento | Evidenza RC5 del 29 novembre, salvo indicazione storica |
|---|---|---|
| Codex | Login ufficiale, profilo privato per account, catalogo e finestre di quota del runtime. | Catalogo e chat riusciti sul profilo principale. Il profilo secondario senza sessione richiede ancora il login del titolare. |
| Antigravity | Login Google dalla Control Room tramite CLI ufficiale e scoperta via ACP. Ogni nuovo account ha il proprio profilo. | Catalogo e chat Hydrogen riusciti su tre profili già autenticati. La chat testuale isolata non certifica letture arbitrarie del workspace. |
| Claude Code CLI | Chat testuale con una chiave Claude Console personale. Per l’abbonamento, accesso dal terminale ufficiale. | Haiku, Sonnet e Opus sono alias da verificare nella chat. [Accessi CLI](docs/GUIDA-PRODOTTO.md#login-claude) |
| Motori locali e remoti | Endpoint compatibile OpenAI oppure Ollama, diretto o tramite bridge installato sul nodo. | Chat pubbliche Qwen Dual Strix e GLM standard/abliterato riuscite; GLM echo-tool verificato. DeepSeek e Qwen CUDA conservano le prove storiche RC4; non sono stati caricati in questo rollout. |

Con una scelta **fissa**, il coordinator conserva la rotta richiesta. In **Auto**, competono la preferita e le sole alternative autorizzate. Il router considera ruoli, capacità del modello, quota osservata, concorrenza dell’account e risorse fisiche. Se due engine condividono la stessa memoria GPU, la prenotazione copre tutti i gruppi necessari. Una GPU indipendente può rispondere mentre l’altra ha una coda.

Puoi mantenere un account privato, concederlo a utenti specifici o condividerlo secondo la configurazione. Profili che consumano la stessa quota possono dichiarare un dominio comune. Per una 429 HTTP idonea, prima di testo o effetti, il router può selezionare un’alternativa autorizzata entro i limiti del turno. Se il provider tace sulla quota, il pannello mostra il dato come sconosciuto. [Account e login](docs/GUIDA-PRODOTTO.md#account) · [Regole del router](docs/ROUTING.md)

## Dalla conversazione alla consegna

| Funzione | Cosa puoi fare |
|---|---|
| Progetto e conversazioni | Impostare obiettivo, modelli per ruolo, destinazione di esecuzione e verifiche. Allegare un brief, proseguire lo stesso thread o creare un ramo da un turno preciso. |
| Chat e Auto | Parlare con il modello scelto. Alcune domande di stato ricevono una risposta immediata dal servizio. La modalità esplicita permette di scegliere fra conversazione e lavoro operativo. |
| Missione e squadra | Vedere il piano, seguire le dipendenze, mettere in pausa un agente supportato, modificarne istruzioni o rotta e riprenderlo. La chat e lo steering della squadra hanno comandi distinti. |
| Percorso ed evidenze | Esaminare tentativi e decisioni di routing, tornare a un evento precedente, aprire risultati degli strumenti, verifiche e file prodotti. |
| Esecuzione | Scegliere target locale o SSH separatamente dalla macchina di inferenza. Le ricette configurate dall’operatore definiscono i comandi consentiti. Un progetto Git locale può lavorare in un worktree dedicato. |
| Verifica e promozione | Eseguire le verifiche impostate, ispezionare il diff e creare un riferimento Git al candidato verificato. La promozione lascia il checkout di partenza al suo commit. |
| Rilascio e recupero | Collegare una ricetta di deploy, la sua approvazione, il controllo health e il rollback. Un effetto dall’esito incerto resta visibile e richiede riconciliazione prima di riprendere. |

[Manuale operativo](docs/GUIDA-PRODOTTO.md) · [Esecuzione locale, SSH e approvazioni](docs/EXECUTION.md)

## Conoscenza e contesto

Un allegato conserva testo, proprietario e digest. Una memoria proposta può diventare una decisione o un metodo riusabile dopo l’approvazione. Scegli tu se mantenerla privata o pubblicarla nel progetto. La ricerca applica l’accesso alla fonte e restituisce estratti citabili con revisione, posizione e hash. Il rapporto del task spiega quali fonti sono entrate nel budget di contesto.

Il lettore TypeScript adatta le idee di Memorilla al recupero di testo per modelli eterogenei. Combina ricerca lessicale e vettori quando è configurato un encoder. Nell’installazione di riferimento un MiniLM multilingue CPU su loopback produce vettori di dimensione 384. Una domanda inglese ha recuperato una procedura italiana. Il successivo passaggio di indicizzazione ha riutilizzato i vettori invariati. Il ritiro di una memoria rimuove i passaggi dall’indice corrente. [Come vengono selezionate e citate le fonti](docs/KNOWLEDGE-MEMORILLA.md) · [Riprodurre l’encoder locale](docs/ENCODER-LOCALE.md)

## Prestazioni misurate

### Collaudo RC4 sul coordinator del team

| Percorso | Condizioni | p50 | p95 |
|---|---|---:|---:|
| Saluto deterministico con SQLite | 60 richieste HTTP loopback dopo 5 warmup, nessuna inferenza | 2.05 ms | 2.66 ms |
| Apertura dell’indice chat | 2 chiamanti, 24 campioni, 125 chat per utente, 70 messaggi per chat | 5.64 ms | 7.57 ms |
| Apertura dell’indice chat | 4 chiamanti, 48 campioni, stesso corpus | 8.80 ms | 11.47 ms |

GLM-5.3 Flash ha servito **128.042 token di input** dalla RTX 3090 tramite l’API pubblica. In questa singola prova ha recuperato una parola all’inizio del contesto, con primo testo a 89,8 s e termine a 89,9 s. Il nodo esponeva uno slot da 131.072 token. [Misura e condizioni](qa/canary-rc4/glm-long-context.json)

Nel canary su tre correzioni circoscritte dei repository AIR³, CMS ed Eliza sono state eseguite due repliche per modello. Qwen ha superato gli oracoli in 4 casi su 6, GLM in 2 su 6 e Hydrogen via GemRouter in 0 su 6. I tempi di caricamento, i limiti di output e gli errori del servizio fanno parte dell’esito. Le prove native su Antigravity hanno verificato separatamente la generazione con Hydrogen su tre account personali. [Corpus e condizioni](qa/team-tasks/README.md) · [Risultati e perimetro del collaudo](docs/CONSEGNA-RC4.md)

### Misure storiche RC1


Le prove seguenti sono del **18 novembre 2026**. La prima tabella riporta singole generazioni reali con risposta attesa `OK`. Il TTFT è il tempo fino al primo token osservato. Dove riportato, l’avvio misura separatamente il tempo fino alla disponibilità del catalogo del motore.

| Motore | Modello provato | Avvio osservato | TTFT osservato |
|---|---|---:|---:|
| Strix · Qwen | `qwen38-uncensored-gufo` | Già ripristinato e pronto | 1,837 s |
| Strix · DeepSeek | `deepseek-v4.1-flash` | Non misurato in questa prova | 5,204 s |
| RTX 3090 · Qwen | `qwen3.8-flash-next-iq3_s` | 27 s | 0,911 s |
| RTX 3090 · DeepSeek | `deepseek-v4.1-flash` | 24 s | 3,977 s |

**Due utenti sul cluster reale.** Tre richieste sovrapposte sono terminate con HTTP 200. La prima richiesta Strix aveva coda 0 ms, la seconda 844 ms. La richiesta CUDA ha atteso 1 ms mentre Strix era impegnata. La prova ha attraversato Chat Completions JSON, Chat Completions in streaming e Responses JSON.

**Coda sotto carico ripetibile.** In una prova distinta due utenti condividevano un engine HTTP controllato, uno slot e risposta ritardata di 40 ms. Il p50 è la mediana e il p95 indica la soglia sotto cui cade il 95% delle osservazioni.

| Richieste concorrenti | Completate | Coda p50 / p95 | Primo contenuto p50 / p95 |
|---:|---:|---:|---:|
| 4 | 32 su 32 | 49 / 139 ms | 116 / 187 ms |
| 8 | 64 su 64 | 135 / 309 ms | 186 / 358 ms |

**Costo delle interazioni.** Nel progetto di prova, «come stai?» e «a che punto siamo?» hanno richiesto 7 e 5 ms con zero chiamate modello. Nella missione con tre fonti, GemRouter ha riportato 15.518 token di input e 469 di output, Qwen 20.506 e 1.696, Codex 35.044 e 377 per il turno nativo. L’interfaccia conserva la distinzione tra uso dichiarato dal provider e stima del contesto. Sono misure riferite a quei prompt, a quella concorrenza e a quei motori. [Ambiente, metodologia e limiti delle prove](docs/CONSEGNA-1.0-RC1.md#collaudo-sui-servizi-reali)

## Installazione e primo progetto

### Avvio locale dai bundle

Servono Linux, **Node 24.15 o successivo della serie 24** e una porta 8081 libera. Il collaudo locale della RC5 usa Node 24.22.3. Il checkout contiene i bundle eseguibili. Per una nuova installazione, dalla radice del repository:

```bash
mkdir -p "$HOME/yed1z-workspaces"
export YED1Z_STATE_DIR="$HOME/.local/share/yed1z-control-room"
node dist/cli.mjs init --name operatore --workspace "$HOME/yed1z-workspaces"
node dist/server.mjs
```

In una nuova installazione la CLI prepara il primo progetto in una sottocartella personale della radice locale. Un’installazione con soli target SSH apre il primo progetto in modalità chat e consente di scegliere il server dalla Control Room. Il comando ripetuto conserva i progetti esistenti. Per invitare i colleghi e condividere un passaggio di lavoro consulta la [guida ai progetti in team](docs/FLUSSO-ORCHESTRATORE.md#lavorare-con-un-collega).


Il primo `init` stampa una volta la chiave dell’amministratore. Apri `http://127.0.0.1:8081/` per il monitor o `http://127.0.0.1:8081/control` per entrare nel progetto. La configurazione iniziale usa loopback. Per un’installazione HTTPS configura origine pubblica, cookie e reverse proxy nell’ambiente di destinazione. Le operazioni CLI che aprono lo stato richiedono il coordinator fermo. [Comandi, configurazione e variabili](docs/RIFERIMENTO-CLI.md)

### Prima chat e prima missione

1. Entra in **Control Room** con la chiave personale. Apri **Collega modello**, scegli la fonte e completa la verifica dell’account. Seleziona uno dei modelli rilevati.
2. Crea il progetto, scegli la rotta primaria e invia una domanda in **Chat**. Sotto la risposta trovi la rotta e le misure disponibili.
3. In **Progetto** scegli target e workspace. Per il progetto JavaScript d’esempio, abilita le ricette `npm-test` e `npm-build` se corrispondono ai comandi di verifica di quel repository.
4. Allega una specifica breve, scegli i modelli per sviluppatore e revisore e invia come **Missione**. Concedi i soli permessi richiesti dal lavoro.
5. Apri **Percorso del progetto**, seleziona un nodo del grafo e segui il collegamento all’evidenza. La scheda delle consegne espone il risultato verificato e le azioni disponibili sul target.

### VS Code

Installa il VSIX con **Extensions → Install from VSIX…**. Da un clone del repository puoi costruirlo con i comandi di sviluppo riportati sotto. Da terminale, per il pacchetto appena generato:

```bash
code --install-extension artifacts/yed1z-1.0.0-rc.6.vsix --force
```

In Remote SSH apri la finestra connessa al server su cui vuoi usare YED1Z. Dopo un aggiornamento, **Developer: Reload Window** ricarica il pannello e il nome nella barra attività.

Al primo collegamento esegui **YED1Z: Collega il gateway**, indica l’origine, per esempio `https://yed1z.ai`, e la chiave. Il SecretStorage dell’extension host conserva la credenziale. Con Remote SSH, `localhost` è relativo all’host remoto. **Aggiungi selezione al contesto** allega il testo evidenziato al progetto. **Apri portale nel browser** porta alla Control Room. [Comandi e permessi dell’editor](docs/GUIDA-PRODOTTO.md#vscode)

## Collegare hardware e client

Il **provider di inferenza** genera testo o embedding, il **target di esecuzione** legge file ed esegue ricette e la **destinazione di rilascio** applica una consegna verificata. Queste tre scelte possono riferirsi a macchine diverse.

```mermaid
flowchart LR
  W[Control Room Web] --> C[Coordinator]
  V[VS Code] --> C
  A[Client API] --> C
  H[Dashboard hardware] --> C
  C --> I[Account e motori di inferenza]
  C --> T[Target locale o runner SSH]
  C --> K[SQLite, memoria ed evidenze]
  T --> D[Deploy e health check configurati]
```

- **Aggiungere un nodo.** Un motore raggiungibile può essere collegato direttamente. Su un’altra macchina puoi avviare `dist/node-bridge.mjs` e raggiungerlo da un tunnel SSH. Il bridge usa credenziali distinte per il collegamento al coordinator e per l’engine a monte. Associa alla rotta i gruppi fisici realmente occupati. [Procedura per il nodo di inferenza](docs/NODO-INFERENZA.md)
- **Eseguire sul nodo.** Il runner SSH riceve operazioni per un target registrato. Sul nodo, la configurazione locale stabilisce la radice del workspace e le ricette permesse. Il template del cluster descrive i due Strix e la RTX 3090. [Esecuzione distribuita](docs/EXECUTION.md) · [Configurazione di esempio](examples/strix-cluster.json)
- **Usare un client compatibile.** Configura la base `https://yed1z.ai/v1` o la tua origine locale. Richiedi `GET /v1/models` con la chiave personale e usa un ID restituito. La facciata espone `POST /v1/chat/completions` e `POST /v1/responses`. Il test con Codex CLI ha verificato lettura di un file tramite Responses e Qwen reale. [Contratti e compatibilità](docs/RIFERIMENTO-FUNZIONI.md) · [Canary ripetibile](scripts/canary-codex-local.ts)

## Esercizio, dati e licenza

- **Stato e accessi.** Il coordinator conserva lo stato in SQLite/WAL. Le chiavi personali sono memorizzate come hash, i segreti dei provider sono cifrati e i profili delle CLI hanno storage dedicato. Le conversazioni hanno un proprietario, le memorie condivise hanno uno stato di pubblicazione e approvazione. [Guida a utenti e permessi](docs/GUIDA-PRODOTTO.md#accesso)
- **Backup e migrazione.** La CLI esporta il database e può importare lo storico supportato attribuendolo al proprietario corretto. Per un ripristino completo servono anche configurazione, chiave master, allegati e profili pertinenti. Il collaudo su copia ha ripristinato la versione precedente con login e dati. [Esercizio e rollback](docs/CONSEGNA-1.0-RC1.md#installazione-diagnosi-e-rollback) · [Riferimento CLI](docs/RIFERIMENTO-CLI.md)
- **Confini della RC.** Un consenso OAuth richiede l’utente del provider. Le ricette di produzione, i test applicativi e il significato del relativo health check competono all’operatore del progetto. Il rollback applicativo è stato provato su un target isolato con health HTTP 503. L’esecuzione nativa e le missioni richiedono un operatore fidato. [Verifiche sul campo e prove aperte](docs/CONSEGNA-1.0-RC1.md#stato-delle-prove-del-piano)
- **Sviluppo.** Con Node 24, esegui i comandi seguenti dalla radice. `check` comprende TypeScript, suite e build. Lo smoke avvia il prodotto dai bundle su stato temporaneo e controlla anche gli ingressi Web. [Istruzioni per i contributori](AGENTS.md)

```bash
npm ci
npm run check
npm run smoke
npm run package:vsix
```

Il progetto è distribuito con **0xfunboy Non-Commercial License**. La licenza descrive le condizioni per l’uso commerciale. Gli adapter derivati da HaloForge mantengono le rispettive attribuzioni MIT. [Licenza del progetto](LICENSE.md) · [Attribuzioni degli adapter](src/adapters/vendor/NOTICE.md) · [Documentazione completa](docs/README.md)
