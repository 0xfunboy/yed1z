# API pubblica e contesa con l'harness — RC6

## Evidenza live e causa

Durante un canary Qwen sul coordinator,il curl pubblico delle19:14:48UTC restituisce HTTP503 `EXTERNAL_BUSY` dopo8.11s. Il testo originario attribuisce il carico a un altro motore,ma i log nativi mostrano Qwen in esecuzione sullo stesso modello. Le ricevute di quel periodo sono completate,non incerte. StrixDeepSeek e StrixQwen condividono correttamente il medesimo probe del dominio di ammissione `/load`.

`externalLoad()` includeva anche il lavoro già prenotato dallo scheduler locale. Con un campione busy,il candidato veniva escluso prima di poter entrare nella coda comune con priorità ed equità. Il percorso `waitForExternal` controllava il nodo ogni250ms; fra due giri tool,un altro giro dell'harness poteva acquisire il lease durante la breve finestra libera. La richiesta API restava fuori dalla coda e scadeva,anche se aveva la stessa priorità di risorsa del lavoro locale.

Il403 Cloudflare1010 osservato con Python urllib è un problema separato del livello edge/user-agent; la risposta503 JSON arriva invece dal coordinator. Nessuna impostazione Cloudflare è stata modificata e nessuna policy edge viene dedotta dal singolo client.

## Correzione

La costruzione iniziale dei candidati permette a un lavoro con `EXTERNAL_BUSY` di entrare nella coda solo se l'hardware corrispondente è già occupato nello scheduler locale. Questo concede una posizione in coda,non accesso al motore.

Dopo la concessione del lease resta obbligatorio il normale controllo,senza questa eccezione. Il rilascio precedente segna una barriera sul load monitor: un campione iniziato prima del rilascio non basta; serve la lettura successiva. Se il lavoro esterno continua,`EXTERNAL_BUSY` permane. Se la risorsa è incerta,`NODE_QUARANTINED` resta bloccante. Non vengono sottratti contatori stimati e non vengono allentati i vincoli per modelli diversi.

Il messaggio di carico ora descrive le risorse condivise senza dedurre che si tratti di un modello differente.

File: `src/routing.ts`, `tests/facade.test.ts`, `tests/inference-load.test.ts`.

## Prove fixture

Suite facade+load: **43/43 passati**,zero skip,log `api-fair-queue-tests.log`.

- API HTTP reale entra nella coda mentre un lease harness produce il campione busy; viene servita prima del successivo giro harness.
- Due provider osservano il medesimo probe node-wide: il successore viene ammesso solo dopo rilascio e lettura idle aggiornata.
- Un altro motore sulle stesse risorse non ottiene accesso se rimane lavoro esterno dopo il rilascio.
- Un'incertezza apparsa durante l'attesa produce `NODE_QUARANTINED`; nessun dispatch e nessun lease rimasto occupato.
- Suite esistente conserva cancellazione,deadline,sonde stale,fencing e assenza di contatori inventati.

La prova live positiva dopo il nuovo build è assegnata al principale; non è anticipata da questa fixture.

## Budget API esistente, non modificato

`src/server/inference-facade.ts` usa8s per l'ammissione ordinaria e120s per ChatCompletions streaming pinned su provider local/cluster. `routing.maxWaitMs` consente un override esplicito0–120000. Il budget riguarda coda/ammissione,non l'intera generazione.

Per un test JSON in contesa usare per esempio:

```json
{"model":"qwen38-uncensored-gufo","messages":[{"role":"user","content":"Return YED1Z_OK"}],"max_tokens":512,"routing":{"strategy":"pinned","maxWaitMs":60000}}
```

Il timer separato90s per il caricamento JSON dietro edge non è una deadline universale della generazione. Il fix non estende arbitrariamente i tempi né sostiene che qualsiasi risposta JSON lunga possa attraversare qualunque timeout dell'edge.

Review indipendente dell’agente team: nessun finding aggiuntivo;8 regressioni mirate passate. Lo scheduler non promette FIFO globale rigorosa: applica priorità ed equità già configurate.

Controllo edge read-only: stesso curl suGET `/health`,HTTP1.1 eHTTP2. User-agent predefinito→200 inentrambi;`Python-urllib/3.14`→403Cloudflare1010 inentrambi. Evidenza `public-edge-readonly-matrix.json`. Questo distingue un filtro dipendente dallo user-agent dal problema di coda del coordinator; nessuna policy edge è stata modificata.
