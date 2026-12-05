# Lingua, strumenti e reasoning di Qwen su Copilot

## Lingua della risposta finale dalle 23:26 Europe/Rome

Il Gateway chiede a Qwen di usare la lingua richiesta anche nei titoli,
nelle celle delle tabelle e nei riassunti dei risultati dei tool, e di
conservare codice, identificatori, percorsi e citazioni letterali.
L’istruzione si applica alla risposta finale. L’effort resta controllabile
dal client.

Il runtime `ec33568c0295764f39c139955fad4e888a19290d21496e9381028d47194b9b71`
ha superato 767 test e lo smoke. La prova pubblica ha prodotto una tabella
italiana da un risultato tool misto, ha riprodotto `配置` come citazione
e ha risposto in inglese su richiesta. Gli stessi casi sintetici sono
passati sul runtime precedente. L’episodio intermittente segnalato non
è stato riprodotto. Sono passati anche due tool paralleli in streaming,
il turno con i loro risultati, la risposta diretta in modalità `auto`
e le richieste con e senza immagine.

Il Gateway è stato riavviato a coda vuota e i due ingressi pubblici
hanno attestato il nuovo digest. Motore e bridge hanno mantenuto i loro
processi, il Gateway ha conservato configurazione e chiavi e il VSIX
ricostruito ha gli stessi 29 file. Per il ripristino, usare il drop-in
del coordinator dal backup privato `qwen-final-language` e verificare
il digest precedente su `/health`.
[Manifest e prove runtime](../release/evidence/qwen-final-language-2026-12-04/live.json)

## Pubblicazione delle chiamate delle 16:30 Europe/Rome

Con `tool_choice: auto`, Gufo lascia a Qwen la scelta tra una risposta e
una chiamata. La grammatica vincola nome e argomenti una volta raggiunto il
marcatore nativo. Il gateway pubblica le chiamate strutturate dopo la
validazione dell’adapter, in un evento SSE con ID e argomenti completi.
Testo e reasoning continuano in streaming. Copilot accetta così chiamate
parallele anche quando il provider invia frammenti di argomenti intercalati.
[Grammatica Gufo](https://github.com/gufo-org/gufo/blob/v0.18.0/src/core/json_constraint.cpp#L1999-L2046) ·
[Accumulo Copilot](https://github.com/microsoft/vscode/blob/fd90a6deb021003d28f232fd2199a70348aa3d28/extensions/copilot/src/platform/networking/node/stream.ts#L109-L131)

Il caso ibrido resta gestito dal parser Gufo. Il gateway usa il markup
letterale come testo. Il progetto Gufo ha in backlog la coerenza tra
streaming e risposta finale quando Qwen emette più blocchi con `<invoke>`.
[Issue Gufo](https://github.com/gufo-org/gufo/issues/1642)

Il runtime `38a1b75e2d6b3683421da04f9b788d76fe8d100ef22568a86094853fca7d885d`
ha superato 767 test e lo smoke. La regressione HTTP usa nomi e argomenti
intercalati e una generazione troncata. Sull’endpoint pubblico sono riusciti
due tool paralleli in un unico evento, il turno successivo con entrambi i
risultati e una risposta diretta in modalità `auto`. Il gateway è stato
riavviato a coda vuota con Gufo e il bridge già attivi. Per ripristinare
questo incremento usare il drop-in del coordinator nel backup del rollout.
[Manifest e prove runtime](../release/evidence/qwen-validated-tools-2026-12-04/live.json)

## Aggiornamento delle 15:56 Europe/Rome

Il gateway lascia a Gufo la scelta predefinita dell’effort e il suo preset
di campionamento. Qwen usa thinking attivo con `xhigh` se il chiamante
omette l’effort. Ogni richiesta può scegliere l’effort oppure passare un
`reasoning_budget_tokens` esplicito, secondo il contratto di Gufo. Il
limite predefinito complessivo del profilo è di 8.192 token di generazione.

Qwen raccomanda spazio sufficiente per ragionare sui compiti agentici e
avverte che ridurre l’effort può aumentare errori e retry nei lavori con
più turni. Gufo applica già il preset Qwen e suggerisce di mantenere stabile
l’effort tra i turni per riutilizzare la cache del prompt.
[Scheda Qwen](https://huggingface.co/Qwen/Qwen3.8-Flash-Next#best-practices) ·
[Controlli Gufo](https://github.com/gufo-org/gufo/blob/v0.18.0/docs/SERVER.md#reasoning-controls)

Il runtime `7b2996cdc74b71556863afd29ba6ff0f1cbdd19a7a536f616c1e7e120172f7f4`
ha superato 766 test, smoke, verifica dei bundle e sei richieste sull’API
pubblica. Tra queste, una risposta con thinking predefinito e una con
budget esplicito zero hanno prodotto entrambe un risultato. Il gateway è
stato riavviato a coda vuota con Gufo e il bridge già attivi. Per ripristinare
questo solo incremento usare il drop-in del coordinator nel backup privato
del rollout e verificare il digest precedente su `/health`.
[Manifest e prove runtime](../release/evidence/qwen-native-defaults-2026-12-04/live.json)

## Rollout precedente delle 15:42 Europe/Rome

Alle 15:42 Europe/Rome del 4 dicembre 2026 l’API pubblica ha completato il
collaudo del runtime `6c4fbb5f325f4ee9097274fc4c9c5eb445872804193961282fb7a8687940fd6e`
con Gufo `0.18.0-prefix-tool-fix1`. Il profilo Copilot usa la chiave e
l’alias `qwen38-uncensored-gufo` già configurati.

Il gateway chiede a Qwen di seguire la lingua della richiesta e preservare
codice, nomi, percorsi e citazioni. Il profilo Chat Completions di Qwen usa
`low` come effort predefinito. Il motore limita il reasoning a 768 token
per il default, `minimal` o `low`, 1.536 per `medium` e 3.072 per `high`, `xhigh`
o `max`, entro metà dei token di output disponibili. `none` e
`enable_thinking: false` disattivano il reasoning.

Gufo rimuove dal contenuto il blocco ibrido che apre un `<invoke>` per un
tool dichiarato e chiude con il delimitatore Qwen. La prova del parser
conferma la conservazione del testo circostante, dei blocchi Markdown e
delle chiamate strutturate, sia in JSON sia in SSE. Il campo di reasoning
mantiene le citazioni letterali del modello e resta soggetto al limite di
generazione. La regola sulla lingua è un’istruzione al modello.

### Collaudo e ripristino del rollout Gufo

- 766 test del gateway superati, con typecheck, build e smoke. Il VSIX
  ricostruito contiene gli stessi 29 file del pacchetto qualificato.
- Due suite CPU del motore coprono parser e cache, incluso un risultato
  con immagine. Una richiesta diretta sul motore si è fermata a 16 token
  di reasoning e ha prodotto una risposta.
- Sullo stesso endpoint di Copilot sono passati il caricamento Qwen da
  standby, lo streaming italiano, la riproduzione letterale di `配置`,
  un giro di tool con risultato e i casi di cache con testo e immagine.
  Le prove pubbliche usano la credenziale autorizzata del proprietario.
- Entrambi gli ingressi pubblici attestano il nuovo digest. Il bridge Strix
  ha continuato a usare lo stesso binario e a conservare le ammissioni.

Per il ripristino attendere il completamento delle richieste ammesse e
verificare che il bridge non abbia ricevute incerte. Ripristinare il drop-in
precedente del coordinator e il profilo Gufo `long-upgrade003-prefix-fix`
dal backup privato del rollout, poi verificare il digest precedente su
`/health` e una risposta Qwen pubblica. Conservare stato e journal correnti.

[Manifest e prove runtime](../release/evidence/qwen-response-2026-12-04/live.json)
