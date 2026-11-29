# RC3 · Quote, rotazione degli account e scelta dei modelli

Questa revisione conserva le rotte, i profili nativi, i gruppi fisici e i pool
aggiunti dal team. Corregge le decisioni del router e rende più informato il
planner senza ampliare le connessioni autorizzate.

## Problemi riprodotti e correzioni

| Problema nella base ricevuta | Comportamento aggiornato | Prova |
|---|---|---|
| Riserva e saldo esaurito applicati soltanto alla selezione `same-model` | Stessi vincoli per account fisso, rotazione dello stesso modello e pool esplicito. `pinned` non autorizza a consumare la riserva. | `tests/routing.test.ts`, caso `every routing strategy` |
| Auto promuoveva un account con timestamp quota invalido o futuro | Solo osservazioni fresche e confrontabili influenzano l'ordine. Le quote ignote restano tali. | Caso `explicit Auto never` |
| Una risposta riuscita concorrente cancellava il cooldown registrato da una 429 | Il cooldown attivo non viene abbreviato; una risposta vecchia non riscrive il saldo nuovo. Alla scadenza torna possibile tentare, senza dichiarare credito ripristinato. | Casi `late successful` e `catalog preserves` |
| Adapter e bridge conservavano solo le richieste residue | Conservazione distinta dei contatori richiesta/token/token di progetto e delle relative scadenze, anche su errore. | `tests/adapters-http.test.ts`, `tests/node-bridge.test.ts` |
| Il planner riceveva soltanto nomi e chiavi opache dei modelli | Riceve metadati verificabili e stime dichiarate per le alternative autorizzate, con assenze esplicite. | `tests/task-model-facts.test.ts`, percorso di missione con tool fixture in `tests/interaction.test.ts` |
| Un badge verificato poteva sopravvivere a un cambiamento di variante/capacità/runtime | Fingerprint esteso al contratto del modello, ambiente, topologia e profilo; nuovo login invalida le vecchie prove. | `tests/connection-health.test.ts` |

I primi tre casi sono stati eseguiti **prima** della correzione e sono falliti
sul codice ricevuto. Le prove sono deterministiche su Store SQLite, scheduler
e server HTTP di fixture. Non sono una misura delle quote commerciali del team.

## Contratto delle quote

La struttura `Quota` mantiene compatibilità con gli oggetti salvati e aggiunge:

- `remainingProjectTokens`;
- `requestResetAt`, `tokenResetAt`, `projectTokenResetAt`.

Gli adapter interpretano gli header `x-ratelimit-remaining-*` e
`x-ratelimit-reset-*` per richieste, token e token di progetto. I reset sono
durate come `250ms`, `1s` o `6m0s`, convertite in date rispetto all'osservazione
degli header, non alla fine dello streaming. `Retry-After` resta distinto.
Valori negativi, infiniti, contatori fuori dall'intervallo intero sicuro e
durate malformate non diventano capacità disponibile. Sono accettate durate
fino a 366 giorni; oltre tale limite il dato non viene interpretato.

Ogni contatore scade con la propria finestra. Un saldo zero ancora valido è
vincolante anche se un altro contatore è positivo. Le misure positive influenzano
l'ordine soltanto per cinque minuti. Le percentuali e le quote native restano
osservazioni separate; nessuna percentuale Antigravity viene dedotta da un
numero di messaggi locali. `resetAt` è mantenuto per i dati preesistenti.

Il dominio quota resta esplicito e limitato allo stesso proprietario. Una
quota non dimostra che due credenziali siano identità commerciali indipendenti.
Le autorizzazioni di condivisione/delega restano obbligatorie.

## Che cosa può sapere il planner

`PlannedModel.facts` contiene un timestamp e fino a sedici profili autorizzati
per lo stesso modello: capacità con provenienza, contesto quando noto,
disponibilità, segnale di quota e stima economica/prestazionale fresca quando
esistente. Gli ulteriori profili sono rendicontati da `omittedProfiles`.
Il menu non contiene ID degli account, etichette private, URL, credenziali o
ID delle route interne. Le chiavi opache continuano a limitare le deleghe al
pool catturato e ancora ammesso dal progetto.

Il planner è istruito a scegliere una capacità sufficiente all'incarico e ai
vincoli di qualità, poi il costo. Dati assenti non equivalgono a costo zero,
contesto illimitato o qualità attestata. Un `qualityTier` è una dichiarazione
dell'operatore o una stima, non una certificazione del ragionamento del modello.
Disponibilità, quota e autorizzazioni vengono ricontrollate quando parte il
task: il menu è una fotografia, non una prenotazione.

## Prenotazione del credito nel coordinator

In **Connessioni → Quote e priorità** ogni contatore numerico mostra il saldo
riferito dal provider, l'importo prenotato, l'importo già inviato che resta da
contabilizzare e il credito utilizzabile. Gli importi sono espressi nell'unità
del contatore. Per i token il coordinator prenota una stima dell'input più il
massimo output richiesto e la sostituisce con il consumo comunicato dal
provider, se presente. Le percentuali commerciali restano percentuali.
Il limite commerciale totale compare soltanto se la fonte lo comunica.

SQLite ammette ogni tentativo con una transazione. Con un credito osservato di
una richiesta, un solo tentativo ottiene il diritto di inviare, anche se la
capacità dell'account consente quattro inferenze concorrenti. Il registro segue
il titolare della credenziale. Due account dello stesso proprietario collegati
esplicitamente allo stesso `quotaDomain` condividono il registro, anche quando
la richiesta arriva da un collega delegato. Gli account con finestre commerciali
distinte vanno configurati con domini distinti.

Ogni chiamata alla facciata HTTP, ogni round di un agente HTTP, ogni esecuzione
CLI, ciascun batch di embedding e ciascuna verifica tramite generazione ha una
ricevuta. L'header `X-Yed1z-Credit-Attempt` della facciata identifica il primo
tentativo sulla rotta restituita. Il client autenticato può aprire
`GET /api/me/quota-attempts/{id}` per leggere stato, rotta, account e token
stimati o misurati del proprio tentativo. Il ciclo di vita comprende:

| Stato | Effetto sul saldo |
|---|---|
| `reserved` | Credito assegnato in attesa dell'invio. |
| `cancelled` | Il coordinator ha annullato la prenotazione prima di inviare. Il saldo torna disponibile. |
| `sent` | L'adapter ha ricevuto l'autorizzazione all'invio. Un timeout non restituisce il credito. |
| `finished` | Esito noto. Il registro conserva il consumo o, se il provider omette l'uso, la stima. |
| `uncertain` | La connessione è caduta o il coordinator si è interrotto dopo il dispatch. Il registro continua a detrarre il tentativo. |

I tre contatori hanno confini di reset indipendenti. Un'osservazione comprende
il proprio tentativo e i tentativi definitivamente terminati prima del suo
invio. Gli altri invii sovrapposti continuano a pesare sul saldo fino a una
misura successiva. Le risposte vengono confrontate con l'ordine persistente
del dispatch e con il timestamp osservato. Un successo tardivo conserva il
cooldown attivo di una 429. Al reset esplicito il saldo torna sconosciuto fino
alla misura successiva. Senza data di reset, un saldo esaurito richiede una
nuova osservazione del provider. Il catalogo può essere aggiornato anche
quando le nuove inferenze sono bloccate.

Al riavvio del coordinator autorevole le prenotazioni senza invio passano
a `cancelled` e gli invii ancora aperti passano a `uncertain`. Il backup SQLite
include contatori e ricevute. Questo registro osserva le chiamate che passano
dal coordinator. I client diretti al provider e le sottochiamate interne delle
CLI native dipendono dalle osservazioni e dalle regole del servizio esterno.

Per ripetere i test concorrenti, il collaudo dei due endpoint HTTP e quello di
riavvio usare `node --test tests/quota-credit.test.ts`.

## Confini che restano da collaudare o sviluppare

- L'ammissione atomica e la quarantena del bridge coprono gli ingressi registrati.
  Le porte grezze e i client legacy devono passare dalla stessa autorità sul
  cluster; le ricevute operative storiche documentano ancora ingressi diretti.
- Le quote sono ancora applicate a livello account/dominio. I provider con
  contatori per gruppi di modelli richiedono un adapter che esponga quel preciso
  ambito; non viene ricostruito dal nome del modello.
- `least-cost` confronta prezzi freschi nella stessa valuta. `fastest` confronta
  caricamento e decode stimati. Non è un ottimizzatore autonomo della RAM/VRAM,
  non sfratta embedding/visione e non inventa prefill, attesa o costo elettrico.
- Nessun fallback dopo strumenti già eseguiti, testo parziale o effetti incerti.
  Il cambio di modello non recupera lo stato nascosto del modello precedente.
- Il preflight Antigravity richiede primitive Linux realmente abilitate.
  Se l'ambiente le vieta, il gate del namespace resta non eseguito e il runtime
  non procede senza isolamento. Collaudare il servizio systemd reale e due
  profili ufficiali prima di dichiarare equivalenza operativa.

## Ripetere le prove

```bash
node --test tests/routing.test.ts tests/account-routing-policy.test.ts tests/adapters-http.test.ts tests/node-bridge.test.ts tests/task-model-facts.test.ts tests/connection-health.test.ts tests/antigravity-text.test.ts tests/antigravity-readonly.test.ts
```

Sul cluster: due operatori con pool autorizzati, una quota esaurita e una
riserva configurata; una richiesta a Dual Strix occupato e una su CUDA libera;
429 prima dell'output, errore dopo output, cambio modello e annullamento
dell'attesa. Confrontare account/modello scelti, ricevute, richieste reali al
provider e prompt compilati. Non limitarsi al messaggio finale del modello.

## Riferimenti primari confrontati

- [OpenAI · Rate limits](https://developers.openai.com/api/docs/guides/rate-limits):
  contatori richiesta/token/progetto e reset distinti; `Retry-After` non è un
  saldo. L'implementazione mantiene la distinzione anche negli endpoint compatibili.
- [LiteLLM · Retries, fallbacks and cooldowns](https://docs.litellm.ai/docs/router/learn/reliability):
  distinguere tentativi, cambio di gruppo e cooldown; un solo livello decide i
  retry e verifica l'accesso alle alternative. Qui resta vietato ripetere un
  flusso già iniziato con strumenti o effetti.
- [LiteLLM · Routing strategies](https://docs.litellm.ai/docs/router/learn/strategies):
  costo, latenza e occupazione sono politiche con dati e obiettivi diversi;
  non una singola classifica universale dei modelli.

Nessun codice dei progetti citati è stato incorporato.
