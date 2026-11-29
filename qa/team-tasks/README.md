# Valutazioni sui task del team

Il corpus v1 misura se il modello consegna una funzione che supera i controlli
del caso. Le credenziali, i prompt privati dei progetti e il testo generato
restano fuori dai report. Ogni esecuzione conserva digest della funzione,
numero di prove superate, esito ed eventuale categoria di errore.

| Caso | Origine e criterio |
|---|---|
| AIR3, trascrizioni Sherpa | Un frame può contenere JSON o testo libero. Trim, priorità dei campi e sentinella vuota derivano dalla correzione. [Commit AIR3](https://github.com/0xfunboy/airifica-web/commit/56ee80e4edf8b0b450ee70974c56c8f5680845aa) |
| Eliza, endpoint WebSocket Moshi | Il browser deve mantenere porta, host IPv6 e protocollo passandoli al WebSocket. [Commit Eliza](https://github.com/0xfunboy/eliza-amica/commit/48d56c86b4fc8a87e0130e18c76c4314d3d51f60) |
| CMS, messaggio di riepilogo | La UI accetta una stringa valida o visualizza il fallback secondo le regole della funzione corretta. [Commit AIRewebCMS](https://github.com/0xfunboy/AIRewebCMS/commit/b365a0e35e9ea7cce3a7d2aca5adeb4e569a3f0c) |
| Diagnostica coda, migrazione bozze, risoluzione moduli, memoria C | Fixture sintetiche con esiti eseguibili. Il caso C controlla ordine, valore di ritorno, celle liberate e sentinelle ai bordi dell'array. |

Per i tre task storici il JSON riporta repository, percorso, commit prima e
dopo e SHA-256 di entrambi i file. Le funzioni nel corpus riproducono il
contratto interessato in isolamento. Una regressione dell'app completa richiede
ancora i suoi test d'integrazione. La ricerca pubblica dell'account 0xfunboy
non ha individuato un repository chiamato Polar.

## Esecuzione

Servono Linux, Node 24, Bubblewrap con namespace disponibili, prlimit e GCC.
Gli argomenti dell'eseguibile consentono esclusivamente l'esecuzione nel
sandbox. La directory temporanea da 32 MiB è privata. Il runner monta in sola
lettura il runtime, usa un ambiente vuoto con PATH e LANG espliciti, un namespace
di rete separato e limita memoria, processi, CPU, tempo e output. La compilazione
C e l'esecuzione del candidato avvengono qui. Le prove di riferimento falliscono
in un ambiente privo del necessario isolamento.

Dalla radice del checkout:

```bash
node scripts/evaluate-team-tasks.ts --check-sources --output /tmp/yed1z-eval-oracles.json
export YED1Z_EVAL_TOKEN_FILE=/percorso/privato/chiave-del-gateway
export YED1Z_EVAL_URL=http://127.0.0.1:8081/v1/chat/completions
node scripts/evaluate-team-tasks.ts --live \
  --model qwen38-uncensored-gufo --model glm-5.3-flash --model gemini-4-hydrogen \
  --cases air-sherpa,eliza-moshi,cms-summary --repeat 2 --repairs 0 --max-calls 18 \
  --output /tmp/yed1z-eval-canary.json
node scripts/compare-team-policies.ts --report /tmp/yed1z-eval-canary.json \
  --policies qa/team-tasks/canary-policies.json --output /tmp/yed1z-eval-policies.json
```

Il runner invia una richiesta alla volta. Prima di interrogare un modello prova
i candidati di riferimento e richiede almeno un fallimento nel caso iniziale.
`--check-sources` verifica anche i sei file GitHub fissati. `--repairs 1` o
`2` ammette una correzione sullo stesso modello quando il codice consegnato
fallisce i controlli. Un errore di rete, un rifiuto del provider o una risposta
priva di codice chiude il tentativo. `--max-calls` comprende tutti i tentativi
potenziali.

## Interpretazione

Ogni riga misura il tempo client dalla richiesta alla verifica e separa
`serviceMs` (chiamata gateway con streaming), `queueMs` (header coordinator),
`ttftMs` (richiesta → primo testo visibile), `decodeMs` (primo → ultimo
frammento di testo) e `verifyMs` (sandbox e controlli). Il tempo di
caricamento resta sconosciuto se manca una misura dedicata. Il costo richiede
token osservati e prezzi espliciti in USD per milione di token. Impostare
`YED1Z_EVAL_RATES` con una mappa JSON per modello contenente
`inputPerMillionUSD` e `outputPerMillionUSD` per dichiarare i prezzi
applicabili alla prova. Con dati incompleti il costo rimane `null`, anche
per i modelli locali. Le distribuzioni usano i ranghi interi più vicini per
eccesso e riportano il numero di misure.

Il confronto riusa gli esiti degli stessi casi misurati, compresi i fallimenti.
Le tre policy valutate sono modello fisso, minor prezzo stimato sul budget
dichiarato e assegnazione esplicita delle categorie. Il confronto economico
richiede prezzi comparabili per tutti i candidati. La scelta per categoria
è una preferenza di prova da registrare prima degli invii. Il profilo d'esempio
include esclusivamente le tre rotte del canary. Per una prova successiva il team
può assegnare Astra a casi di frontiera, Sol ai casi bilanciati, Hydrogen al
frontend e Gemma alle lavorazioni ripetitive, usando gli ID delle rotte
autorizzate e un budget esplicito. L'esito di queste fixture non cambia la
policy di un progetto.

Il browser, i test end-to-end dei repository e l'uso dei tool nativi sono
fuori dal perimetro di questi task ridotti. Un modello valutato in due sole
repliche ha due campioni per caso. Lo stesso valore p95 su pochi campioni va
letto insieme a questa numerosità. Un caso C superato dimostra i comportamenti
coperti dai quattro input e dai controlli delle sentinelle.

## Canary del 29 novembre 2026

Dalle 08:24 alle 08:31 UTC il runner ha inviato 18 chiamate seriali alla porta
8081 del coordinator esistente. Il suo endpoint health riportava 1.0.0-rc.1.
Erano già residenti Qwen sul Dual Strix e GLM sulla RTX 3090. Il terzo modello
ha usato l'account GemRouter del gateway. Ogni modello ha ricevuto i tre casi
storici due volte con temperatura 0 e massimo 700 token, un invio per caso,
nessuna riparazione e impostazioni di ragionamento predefinite del gateway.
Le quattro fixture sintetiche sono state collaudate solo con i riferimenti.

| Modello | Consegne superate | Totale p50 / p95 su 6 invii | Primo testo p50 / p95 | Coda coordinator p50 / p95 su 6 invii |
|---|---:|---:|---:|---:|
| Qwen Gufo, Dual Strix | 4/6 | 15,55 / 18,70 s | 14,45 / 14,90 s, n=4 | 0 / 1 ms |
| GLM-5.3 Flash, RTX 3090 | 2/6 | 15,32 / 25,82 s | 13,40 / 14,96 s, n=6 | 0 / 1 ms |
| Gemini 4 Hydrogen, GemRouter | 0/6 | 17,12 / 66,55 s | 4,23 s, n=1 | 1 / 1 ms |

Qwen ha superato entrambe le repliche di Moshi e del riepilogo CMS. Nei due
casi Sherpa ha esaurito i 700 token senza consegnare codice visibile. GLM ha
superato entrambe le repliche CMS e fallito controlli sui casi Sherpa e Moshi.
Per Hydrogen cinque richieste hanno restituito un errore upstream nello stream
e la sesta ha prodotto testo che falliva i controlli. Un'ulteriore prova
diagnostica JSON senza streaming, con 32 token massimi, è scaduta lato client
dopo 40 secondi ed è esclusa dai 18 campioni.

La policy fissa Qwen avrebbe consegnato 4 casi su 6. Il profilo dichiarato,
che assegna integrazione a GLM, frontend a Hydrogen e correzione locale a Qwen,
ne avrebbe consegnati 2 su 6. Mancavano prezzi comparabili per le tre rotte.
La policy least-cost ha quindi zero confronti misurabili e il costo per consegna
riuscita rimane sconosciuto. Il timestamp di caricamento dei pesi non è stato
osservato. Nessun modello ha usato tool remoti in questa prova.
Il canary precede il cutover della RC4. I file riportano il digest del corpus;
il digest dello script di valutazione è stato aggiunto dopo la campagna ed è
presente nella successiva riesecuzione locale dei riferimenti.

[Esiti e tempi per invio](canary.json) · [Confronto delle policy](comparison.json) · [Verifiche degli oracoli](oracles.json)

### Verifica diretta di Hydrogen

Un'ulteriore diagnostica autenticata ha interrogato l'endpoint GemRouter
registrato, direttamente dal coordinator. Il catalogo ha risposto HTTP 200 e
conteneva l'ID esatto `gemini-4-hydrogen`. Una richiesta di solo testo con
32 token massimi ha aperto uno stream HTTP 200 che dopo 5,61 s ha comunicato
alta domanda sul modello, senza testo di risposta. Una richiesta con il tool
echo è stata rifiutata dal servizio in 68 ms con HTTP 400. La ripetizione in
streaming ha dato HTTP 400 in 59 ms indicando che tale superficie del router
non supporta il tool calling. Queste chiamate diagnostiche sono escluse
dai risultati dei 18 campioni. Il catalogo da solo non dimostra l'idoneità
della rotta a un task coder.

Il coordinator RC4 isolato ha poi riletto il catalogo per GLM-5.3 sulla
RTX 3090 già residente. Con le dichiarazioni di capacità vuote nella copia
di prova, il POST di verifica ha ricevuto il tool echo con argomenti corretti,
registrato chat e strumenti come verificati e ammesso il coder. L'intero
passaggio dopo il catalogo ha richiesto 3,35 secondi. [Ricevute diagnostiche](model-probe-canary.json)
