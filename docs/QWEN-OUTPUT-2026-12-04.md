# Lingua, strumenti e reasoning di Qwen su Copilot

## Configurazione attiva dalle 15:56 Europe/Rome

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
