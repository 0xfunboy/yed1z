# RC6 — audit provider, accesso e compatibilità del rollout

29 novembre 2026. Base produttiva RC5 con runtime `44adf1bd…`; input RC6 ZIP SHA256 `57cf1d02f13d2b5db086fb84062e419b5132d4618940f2a37bed89a1304aeda5`, revisione originale `60f4dc57be8884a3a09cee8cda5ccb726756fb77`. Nessuna inferenza reale, login, modifica di account o switch GPU effettuato da questo audit. Lettura del codice e dello stato vivo, fixture HTTP/SQLite locali. Prove separate dal rollout del principale.

## Compatibilità Antigravity

La nuova policy è un cambiamento funzionale deliberato. Tutti gli account Antigravity personali o con metodo ignoto diventano interattivi del titolare, account fisso. Non possono partecipare a missioni, pool, deleghe o rotazione automatica. Il codice non implementa ancora negoziazione API/Enterprise/Cloud ACP, quindi dichiarare uno di quei metodi non abilita il runtime.

Verificata la fonte primaria il 29 novembre: la [FAQ Antigravity](https://antigravity.google/docs/faq) distingue lo scripting/CI diretto dai wrapper headless e dalla rotazione sotto piani consumer. La [guida ACP](https://antigravity.google/docs/ide/extensions/acp/) documenta editor esterni e metodi OAuth personale, business, API e piattaforma cloud. La policy yed1z rimane una decisione conservativa del pacchetto, non una certificazione contrattuale delle sottoscrizioni del team. Non si deduce un piano Enterprise dal dominio email né si aggira la restrizione cambiando metadata.

Lo stato produttivo letto contiene 13 account, di cui tre Antigravity pronti, nessuno con policy precedente o grant verso altri utenti. Il profilo principale conserva il profilo storico di servizio; gli altri due le proprie directory private. La migrazione lazy aggiunge `accessPolicy` al primo catalogo: il confronto del backup deve ammettere questa aggiunta attesa, mantenendo esatti ID, titolari, profili, quote e contenuti precedenti.

Impatto concreto sui progetti:

- «Collaudo RC1 · inferenza e memoria» ha ruoli primario e coder Antigravity; le missioni con quelle rotte saranno rifiutate finché il titolare non sceglie una fonte ammessa.
- «Il mio progetto» include una rotta Antigravity nel pool coder. Il record resta, ma il menu del planner la esclude. I ruoli fissi principali di quel progetto non sono Antigravity.
- La chat personale richiede account fissato e il percorso testuale isolato verificato; il login non prova il confine filesystem.
- La UI del pacchetto separa i modelli personali per account, potenzialmente reintroducendo righe duplicate nel picker. Il responsabile UX sta correggendo la presentazione con modello unico e successiva scelta esplicita della fonte, conservando il backend pinned.

Inventario redatto in `providers-inventory.json`. Nessuna credenziale è inclusa.

## Difetto nuovo corretto — 403 non implica credenziale invalida

Il classificatore originale RC6 trattava ogni HTTP403 come autenticazione rifiutata, persistendo `account.status=error` e `accessIssue=authentication`. Una risposta che negava solo una richiesta rendeva inutilizzabile l'intera identità anche per la richiesta successiva ammessa.

Riproduzione `probe-provider-scope.ts` sull'input originale, report `probe-provider-scope.json`: prima chat200, seconda richiesta403 con codice `content_policy_violation`, terza richiesta lecita bloccata dal coordinator con502 `PROVIDER_AUTH_REQUIRED`; solo due invii upstream. Nessuna inferenza esterna. La prova non aggira il rifiuto e non chiede a un account alternativo lo stesso contenuto.

Correzione sul checkout integrato, da committare dal principale:

- `src/provider-access.ts`: persistenza del fallimento di identità per401 o segnali espliciti di autenticazione; un403 generico resta un errore della singola richiesta. Sospensione/condizioni esplicite conservano la quarantena.
- `src/catalog.ts`: un403 del solo catalogo produce `CATALOG_FORBIDDEN` e conserva identità, modelli e prove già valide. Accesso effettivamente negato continua a essere classificato prima di questo ramo.
- `src/connections.ts`: il retry della stessa connessione distingue catalogo negato da credenziale invalida; non inventa modelli manuali e non distrugge l'accesso già verificato.
- `tests/provider-access-rc6.test.ts`: due regressioni HTTP/SQLite con richieste positive e negative; nessun retry su account spare dopo rifiuto, nuova richiesta ammessa sullo stesso account,403 con credenziale esplicitamente invalida ancora bloccante, catalogo403 conserva inferenza funzionante.
- `tests/connections.test.ts`: la fixture che vuole provare una credenziale rifiutata ora restituisce un codice esplicito, invece di dedurlo da403 senza contenuto.

Suite mirata dopo la correzione: **87/87 passati**, zero fallimenti/skip (`provider-fixed-suite.log`), Node24.18.0. La suite mirata sul pacchetto originale aveva32/32 passati, confermando che il problema non era coperto dai test preesistenti. Il check completo del checkout e il build sono responsabilità del principale dopo la combinazione delle modifiche.

## Readiness, quote ed enforcement

CON-01 originale è corretto nel pacchetto: la prova tool non annulla la prova chat. Un vero errore di autenticazione invalida entrambe; fingerprint include account, credenziale e contratto. Non viene considerato verificato un tool da una risposta testuale.

La policy viene verificata all'ammissione e prima di ogni dispatch; pool del planner filtrato per autorizzazione corrente. HTTP native escluso. Il ledger esistente resta autorevole: quota positiva o successo tardivo non cancellano enforcement. Una risposta esplicita `service_disabled` o `tos_violation` non causa rotazione, anche se arrivata con429. La revisione di accesso HTTP usa CAS, lease e una sola generazione, con nessun tool o fallback. Per native e risorse fisiche non esiste ancora una riattivazione guidata equivalente: è un limite reale del pacchetto, non un invito a editare il database.

Non verificati in questo audit: rinnovi OAuth reali, secondo profilo Codex, tool live GemRouter, quote native non esposte, contratto effettivo delle sottoscrizioni. Il principale esegue i canary live successivi separatamente.

## Runner e bridge

Confronto con runtime RC5 **immutabile realmente installato**, non con `dist` del checkout in modifica:

| Componente | RC5 produttiva | RC6 input | Impatto |
|---|---|---|---|
| runner.mjs | `5f1597af195c6163f818843fba3b00214366c64dd0cfa2cc7d8cb8a31c532589` | identico | Nessun aggiornamento runner richiesto per questo input. I worktree paralleli restano locali. |
| node-bridge.mjs | `48b8f84ddda5408fb8f2fb730ac2f3775071dd8cdea5c0ec60d662c805597b6c` | `7ccee1a4a68f87630f7202a9ddb0bf30863556cb74e93cfedfeb3e2720f3813c` | Bundle differente, protocollo/journal invariati; collaudare e distribuire il build finale qualificato. |

Inventario read-only `bridge-before.json`:

- Strix, unità **locale** `yed1z-strix-admission.service`, loopback28182, generazione4,62 ricevute completate/cancellate, nessuna running/uncertain.
- CUDA `aireward-llm`, unità utente `yed1z-cuda-admission.service`, loopback28181 e broker locale28183, generazione5,45 ricevute completate/cancellate, nessuna running/uncertain.
- Cgroup di entrambe le unità contiene solo il processo bridge, nessun motore da terminare durante il riavvio.
- Configurazioni e percorsi del journal persistenti preservati; token letti soltanto internamente per health, mai registrati o riportati.

Preparato `bridge-cutover.py`: senza `--apply-after-drain` esegue solo upload immutabile; con quel flag e previa notifica del principale effettua backup coerente di config/drop-in/journal, riavvio del solo bridge, verifica PID/hash, incremento generazione, conservazione byte delle ricevute e identità dei modelli attivi. Non eseguito il cutover durante l'audit. Non tocca wrapper legacy8090, tunnel, runner o motori. L'ingresso grezzo CUDA8080/8085 e altri bypass già documentati restano un gate separato; l'aggiornamento del bridge non dimostra esclusività fisica.

## Incidente canary Qwen e correzione del confine SSE

Il canary reale dei due writer del 29 novembre, 18:59:54–19:00:25 UTC, ha individuato una falsa quarantena nel bridge RC5 ancora installato. La sesta inferenza aveva restituito il risultato completo al client, ma la ricevuta `7f464ee7-3353-42ce-88bd-f15ed072e067` era `uncertain`; la settima richiesta è stata correttamente rifiutata finché quella ricevuta restava incerta.

Diagnostica senza switch o riavvii: l'unico dispatch ammesso fra19:00:16.672 e19:00:24.888 corrisponde a Gufo `r13931`, log nativo `completed`, HTTP200, `finish=stop`,356 token,8213.4ms. Campioni diretti `/slots` mostrano slot0 libero, `id_task=-1`; `/metrics` riporta processing0/deferred0. Non è stata usata la sola chiusura HTTP come prova della fine del calcolo. Evidenza `strix-incident-evidence.json`, SHA256 `cdffa7679db42168bcff2e4bd8d1c085e9e4592d54e4f25f0806f47af02a273f`.

Dopo conferma del principale, riconciliata **soltanto quella ricevuta** tramite API amministrativa, generazione4, esito `completed`, prova della fine della richiesta conservata. Risposta e health successiva in `strix-incident-reconciliation.json`: active0, uncertain0, capacity1. Nessun replay, cancellazione del journal, riavvio o cambio modello. Il processo motore resta acceso; è terminata la specifica richiesta.

La fixture `bridge-terminal-probe` dimostra la causa: il vero adapter termina alla ricezione di `[DONE]` e annulla la lettura; il bridge aspettava invece `Transform.flush`/EOF per registrare il completamento. Con EOF ritardato la normale chiusura del client precede `flush` e produceva falsa incertezza. La correzione persiste una ricevuta al marcatore **globale** `[DONE]` prima di inoltrarlo al client. Il digest identifica i byte osservati fino al confine terminale; eventuali byte successivi di trasporto non cambiano quella ricevuta. Un semplice `finish_reason` di una scelta non anticipa il rilascio. Disconnessione prima del marcatore continua a mettere in quarantena.

Regressioni `tests/node-bridge.test.ts`: client reale + EOF trattenuto + nuova ammissione positiva; due disconnessioni negative senzaDONE, con finish null e stop. Suite bridge/admission: **16/16** passati (`bridge-fix-tests.log`). Modifica ancora da distribuire col build finale del principale; la riconciliazione da sola non corregge il vecchio bundle.


## Collaudo provider dopo rollout

Completato; rapporto dettagliato e limiti in `provider-live-audit.md`. Tre profili Antigravity personali e Codex principale verificati con chat reali; policy missione negata con zero chiamate. GemRouter catalogo200 ma Hydrogen saturo in due prove chat,tool400 separato. CodexSN non autenticato non provato. Progetti invariati e sole conversazioni del collaudo eliminate.
