# Modelli e coda per il team

Web e VS Code usano lo stesso picker. **Modello automatico** sceglie una
rotta per la richiesta corrente. Selezionare un modello continua a fissarne
l’identità per i turni successivi. Le conversazioni con una scelta già
salvata la conservano. Il dettaglio dell’attività mostra il modello e
l’account effettivi.

| Provider | Leggero | Bilanciato | Forte |
|---|---|---|---|
| Codex | GPT‑6 Luna | GPT‑6.1 Sol | GPT‑6.2 Astra |
| Claude API | Haiku 5.5 | Sonnet 5.5 | Opus 5.5 |
| Antigravity | Gemini 4 Hydrogen | Gemini 4 Carbon | Gemini 4 Neon |

Sono preferenze di catalogo. Il picker usa gli ID effettivamente rilevati,
ammette al massimo uno per fascia e lascia vuota una fascia senza modelli
compatibili. Per esempio, un profilo Antigravity che espone solo Hydrogen
mostra una voce. I preset richiedono effort `low`, `medium` e `high` dove il
protocollo del modello lo supporta. Gli account dello stesso modello
conservano le proprie quote e autorizzazioni.

In **Account e connessioni → Claude API** si collega una chiave Claude
Console. Il gateway usa il catalogo Anthropic e la Messages API.
L’accesso personale Antigravity passa dalla CLI ufficiale e rimane
interattivo per il titolare. La selezione automatica dei profili Codex
personali usa quelli attivi del richiedente. Per la squadra si possono
delegare gli account API configurati secondo i diritti del provider.

[Accesso individuale OpenAI](https://help.openai.com/en/articles/10471989-openai-account-sharing-policy) ·
[Accesso Anthropic](https://code.claude.com/docs/en/legal-and-compliance) ·
[Piani Antigravity](https://antigravity.google/docs/plans)

## Una connessione per il team

Per condividere Claude, il titolare collega una chiave del progetto
Anthropic Console da **Account e connessioni → Claude API**. Poi apre
**Accesso** sulla scheda dell’account, sceglie Cooper e Math fra gli
utenti yed1z registrati e salva. Il titolare ha già accesso. I tre usano
lo stesso catalogo e la stessa quota del provider con le proprie
identità yed1z. Il coordinator mantiene credenziale e consumi associati
alla connessione e attribuisce i lavori alla persona che li avvia.
Una prova HTTP con Anthropic simulato verifica tre identità sullo stesso
account, conversazioni distinte, quota comune, accesso negato a un utente
esterno e revoca selettiva.

| Provider | Connessione di servizio |
|---|---|
| Claude | Chiave API Anthropic Console, già supportata e delegabile con accessi nominativi. |
| OpenAI e Codex | Una chiave di servizio OpenAI può alimentare la connessione OpenAI API esistente. Per condividere l’automazione del runtime Codex, OpenAI documenta un principal nel workspace gestito con workload identity federation. Questa modalità CLI richiede abilitazione e integrazione dedicate. |
| Google e Antigravity | Una chiave Gemini API può alimentare la connessione Gemini API esistente. Per la CLI Antigravity in ambiente Enterprise, Google documenta Application Default Credentials. Il percorso Enterprise va integrato e collaudato sul progetto Google Cloud del team. |

[Accesso Anthropic](https://code.claude.com/docs/en/legal-and-compliance) ·
[Identità di servizio OpenAI e Codex](https://developers.openai.com/api/docs/guides/workload-identity-federation) ·
[Antigravity Enterprise](https://antigravity.google/docs/enterprise/#setting-up-application-default-credentials-adc)

## Scelta automatica e coda

- **Traduzioni, sintesi ed estrazioni.** Preferenza ai modelli locali,
  con i modelli leggeri fra le altre opzioni.
- **Interfacce e copy.** Preferenza a Hydrogen sulle connessioni
  ammesse alla selezione automatica.
- **Codice e debug.** Preferenza a una fascia bilanciata.
- **Architettura, migrazioni e incidenti.** Preferenza alla fascia forte.

Il router verifica autorizzazione, quota, strumenti, destinazione di
esecuzione e spazio per la richiesta. Fra modelli con pari priorità e
disponibilità, Auto preferisce quello il cui caricamento è stato osservato
per lo stesso ID. L’inferenza su un modello locale
occupa i gruppi fisici necessari. La chat del team può attendere fino a
120 secondi con il valore predefinito. **Annulla attesa e scegli modello**
recupera il testo e gli allegati, lasciando a te la scelta di reinviare.

Nel picker puoi aprire **Se il modello è occupato**, selezionare le
alternative e poi scegliere **Modello automatico**. Auto conserva questa
scelta. Se il primo endpoint segnala saturazione o quota esaurita prima
di testo, ragionamento, chiamate o effetti, il coordinator può tentare
una di quelle rotte e registra il cambio. Una risposta parziale resta
disponibile per decidere come continuare.

## Finestre di quota

Nelle schede account, una sessione da 300 minuti appare come **5 ore** e
una da 10.080 minuti come **1 settimana**. Il coordinator conserva il
timestamp e la prossima scadenza per ogni finestra ricevuta. Su Codex il
runtime ufficiale può comunicare una sola finestra in un aggiornamento.
Le altre conservano il proprio timestamp fino alla scadenza. La soglia
applicata alla selezione considera tutte le finestre pertinenti osservate.

La CLI Antigravity espone le quote di abbonamento in `/usage`. La lettura
`agy usage --json` con il profilo isolato di produzione ha richiesto un
login per quella modalità. Il coordinator mostra quota ignota quando la
CLI non fornisce una misura utilizzabile. Claude Console comunica limiti
API di richieste e token. Le finestre 5 ore e 1 settimana del piano Claude
appartengono alla sessione Claude Code, che richiede una connessione
autorizzata specifica.

[Codex App Server](https://learn.chatgpt.com/docs/app-server#6-rate-limits-chatgpt) ·
[Antigravity CLI /usage](https://antigravity.google/docs/cli/commands/usage/) ·
[Finestre Claude](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work) ·
[Limiti Claude Console](https://platform.claude.com/docs/en/api/rate-limits).

L’API ingress usata da Copilot mantiene il modello richiesto dal client,
la chiave e il protocollo esistenti. La selezione per intento riguarda
le conversazioni dell’harness.

## Classificatore locale opzionale

Il coordinator funziona con regole locali anche a classificatore spento.
Per provare un classificatore separato, configurare un motore dedicato
compatibile Chat Completions su loopback nel `config.json` del coordinator.

```json
{
  "intentClassifier": {
    "baseUrl": "http://127.0.0.1:18780/v1",
    "model": "qwen4-35b-a3b-router",
    "timeoutMs": 1200
  }
}
```

Il classificatore riceve un estratto della domanda e restituisce
una delle cinque categorie. Timeout, risposta fuori formato e contesa
usano le regole del coordinator. Permessi, modello, account, quote e
strumenti restano responsabilità del router.

Il GGUF Q4_K_M per Qwen4 35B A3B occupa circa 36 GB su disco. Prima di
usarlo stabilmente serve misurare memoria e latenza con il carico del
cluster. L’endpoint del classificatore deve avere risorse dedicate.
[Pesi e revisione GGUF](https://huggingface.co/OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF/tree/81a0b3d826fcfb27cdc3a04ee91df94218a451d7)

## Qwen4 come orchestratore

Seleziona **Qwen4 35B A3B Uncensored** dal filtro **Locale** per usarlo
direttamente in chat. Per le missioni con **Modello automatico** è la
preferenza di pianificazione del coordinator. Una scelta esplicita nella
conversazione prevale. I ruoli della squadra conservano i modelli del progetto.
La chat Auto continua a scegliere in base al tipo di richiesta.

Il motore usa llama.cpp `b13046`, il GGUF `Q4_K_M`, una finestra di
32.768 token e uno slot sulla CPU di aireward. Il gateway lo raggiunge
via tunnel SSH privato con autenticazione. CPU e RTX 3090 hanno slot
distinti. La RAM CPU ha un limite del servizio. Durante le prove il
cgroup Qwen4 ha raggiunto circa 17 GiB. Il catalogo riporta chat e strumenti.
[Pesi GGUF](https://huggingface.co/OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF) ·
[Runtime llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13046).

Il runtime `6c02f03` è online dal 7 dicembre 2026 alle 17:39 Europe/Rome.
Le conversazioni riaperte conservano il modello scelto anche quando il
progetto usa Auto. Sono passati 778 test e 51 scenari Chromium.
La prova con i pesi reali ha coperto il catalogo con autenticazione, lo
streaming, lo strumento echo e il turno successivo. In un workspace
canary, prima della correzione della riapertura, Qwen4 ha pianificato
una missione in sola lettura, svolto l’ispezione e la revisione e
completato la verifica configurata. Sono passati il collaudo
pubblico di Qwen4, i test dell’API Qwen di Cooper in JSON e SSE e una
richiesta GLM dopo la riconnessione di aireward.

La chat usa una scheda **Richiesta** rientrata e una scheda
**Orchestratore** con modello, account e sede dell’inferenza. I messaggi
del servizio hanno una loro etichetta. Verifica eseguita a 320, 480 e
1366 px e nel workbench VS Code ufficiale. Il VSIX è aggiornato
sull’host SSH del Gateway. Eseguire **Developer: Reload Window**.

I template sono `systemd/yed1z-qwen4-cpu.service` su aireward e
`systemd/yed1z-qwen4-tunnel.service` sul coordinator. Il provider
`aireward-qwen4-cpu` usa il gruppo dedicato con capacità uno e osserva
`/slots`. La preferenza si configura con
`defaultMissionPlanner = {"providerId":"aireward-qwen4-cpu","model":"qwen4-35b-a3b-uncensored"}`.
Le credenziali rimangono nei file privati dei due host. Per ripristinare
la prima build Qwen4 usare il drop-in in `qwen4-chat-fix-20261207T173939`
e verificare il digest `e0c50ce95fc4a018d3101ae3fce3599d212a6268f53356e21b5c439ce28b22ac`.
Per ritirare anche Qwen4 disabilitare il provider, ripristinare config e
drop-in dal backup privato `qwen4-chat-20261207T173515` e verificare il digest
`e37191dd3a8c9ffd66bb5aa0d340ac9ec1d6c1327cfc34d4aca2c94d98230f06`.
Conservare database e ricevute correnti. Il backup include il VSIX precedente.
[Dati del collaudo](../release/evidence/qwen4-chat-2026-12-07/validation.json).

## Origine dell’inferenza

Il selettore modelli di Web e VS Code offre **Tutti**, **Cloud** e **Locale**.
Cloud ha l’icona della nuvola, Locale quella del chip. Catalogo e connessioni
mostrano la stessa origine. Un endpoint generico resta **Endpoint** finché
la sua origine non è dichiarata. La cartella di lavoro può essere su una
macchina diversa dal modello. Con **Modello automatico** la risposta indica
la fonte registrata dal coordinator per quel turno.

Il runtime `982af2e` fu attivato il 7 dicembre 2026 alle 16:58 Europe/Rome.
Sono passati 777 test, build, smoke, confezione VSIX e 51 scenari Chromium.
I filtri sono stati provati con tastiera a 320, 480 e 1366 px, nel sito
pubblico e nel workbench VS Code 1.146 ufficiale. Il nuovo VSIX è installato
sull’host SSH del Gateway. La prova di generazione Auto e della sua
etichetta usa una fixture. Il collaudo live ha verificato l’API pubblica
Qwen su modello residente con la chiave del titolare, in JSON e SSE. Le
tre associazioni di Cooper sono state preservate.

Per ripristinare il runtime precedente, usare il drop-in del backup privato
`cloud-locale-20261207T165802`, conservando stato e journal correnti. Verificare
il digest `b861a56a89a3bd89dc2e2646f568df3ac7e4d38f059da890ef044fa2ea549acc`
e la risposta pubblica Qwen. Il backup include anche il VSIX precedente.
[Dati del collaudo](../release/evidence/cloud-locale-2026-12-07/validation.json).

## Aggiornamento team e quote

Il runtime `c5aaa36` fu attivato il 7 dicembre 2026 alle 16:14 Europe/Rome.
Math ha un’identità personale e partecipa a «Il mio progetto» con Cooper.
Entrambi hanno una delega nominativa GemRouter. Auto ha due alternative
autorizzate di progetto, GLM-5.3 Flash e Gemini 3.8 Flash. La chat live di
Math è partita da Hydrogen e ha ottenuto una risposta da GLM-5.3 Flash.

Il coordinator usa `requireConfiguredTargetGrants: true`. I progetti
condivisi autorizzano ancora la propria cartella. Per scegliere nuove
cartelle, l’amministratore può concedere lettura o uso del server in
**Server remoti → Condividi server**. Math vede il solo target del progetto.

Il candidato ha superato 777 test, build, smoke, confezione VSIX,
51 scenari Chromium e il picker nel workbench ufficiale VS Code. Lo stesso
VSIX è stato installato sull’host e provato nel workbench reale via SSH
su Strix02. Una cartella canary sullo stesso nodo ha verificato il rifiuto
della scrittura senza approvazione, una scrittura approvata, la ricetta
di verifica byte per byte e la ricevuta del runner. L’API Qwen ha risposto in JSON e streaming con la chiave del
titolare, con tre associazioni legacy di Cooper e processi Gufo/bridge
preservati. Le prove Qwen live hanno usato il modello residente.

Per il rollback, ripristinare insieme il drop-in e l’opzione
`requireConfiguredTargetGrants` precedente dal backup privato del rollout.
Conservare stato e journal correnti. Verificare il digest precedente
`f2ffa802782f8cafc451e908f31faf6f06a9e374f5566017aa19bda2fca8a20e` e
l’API Qwen. La versione precedente del VSIX è nel backup della consegna.

[Dati del collaudo](../release/evidence/team-quotas-2026-12-07/validation.json) ·
[CI del runtime](https://github.com/0xfunboy/yed1z/actions/runs/47851596657).

## Collaudo operativo del 7 dicembre 2026

Il coordinator `7411bc4` è attivo. Il digest rilevato in locale e sul
dominio pubblico è `f2ffa802782f8cafc451e908f31faf6f06a9e374f5566017aa19bda2fca8a20e`.
Una chat Auto sul servizio reale ha scelto GLM-5.3 Flash già residente e
ha restituito la risposta. La fixture di regressione usa due modelli sulla
stessa risorsa, alterna quale risulta caricato e osserva zero switch.

| Percorso | Esito |
|---|---|
| Suite, build, smoke, VSIX | 774 test passati. 51 scenari Chromium e picker provato nel workbench ufficiale VS Code 1.146. Il VSIX installato contiene gli stessi file applicativi del pacchetto ricompilato. |
| Sito pubblico | Dashboard, accesso e picker controllati in Chromium a 320, 480 e 1366 px. I tre nodi fisici trasmettono telemetria. Il campione contiene RPM misurati sulla RTX 3090. Le sorgenti Strix forniscono il valore derivato, senza un sensore RPM esposto sul coordinator. |
| API di Cooper | Catalogo, JSON e SSE Qwen verificati prima e dopo l’aggiornamento con la chiave del titolare. Due chiamate a strumenti in parallelo e il turno successivo con entrambi i risultati sono passati. Le tre associazioni di Cooper sono presenti. Prima del rollout una disconnessione ha lasciato la ricevuta attiva e la richiesta successiva ha atteso e si è conclusa. |
| RTX 3090 | GLM-5.3 Flash e GLM-5.3 Flash Abliterated hanno risposto sull’API pubblica. |
| GemRouter | Flash 3.8 ha generato. Hydrogen ha restituito HTTP 502 al test pubblico e al coordinator locale. |
| CLI e accesso del team | Updater attivo. CLI gestite Codex 0.174.0 e Antigravity 1.5.25. Il profilo osservato espone tre fasce Codex con quota comunicata dal provider e Hydrogen in Antigravity con quota ignota. Claude condiviso resta verificato in fixture e attende la chiave Claude Console e l’identità yed1z di Math. |
| Classificatore opzionale | Qwen4 Q4_K_M scaricato e verificato con il SHA-256 della revisione fissata. Auto in produzione usa le regole del coordinator. |

Al primo controllo una fixture nativa di ammissione ha restituito 409 al
posto di 400. La prova isolata, quattro suite locali successive e la CI
del candidato sono passate. Le prove Qwen live hanno usato il modello
residente. Caricamento da standby e contesa con DeepSeek sono prove fixture.

Per il rollback usare il drop-in salvato nel backup privato del rollout e
conservare configurazione, database e journal. Verificare il digest precedente
`2a1c2e96bd57f42c3c7edfaf5fcc137a6c41e651a0a08ef2ec20c798cc620eb0` e il
completamento di una richiesta Qwen pubblica. Il rollout ha mantenuto in
esecuzione Gufo e il bridge Strix.

[Dati del collaudo](../release/evidence/team-audit-2026-12-07/validation.json) ·
[CI del runtime](https://github.com/0xfunboy/yed1z/actions/runs/47841148926).

## Consegna del 7 dicembre 2026

Il runtime `cc33c10` è attivo nella Control Room. Nel catalogo del profilo
verificato risultano tre fasce Codex e Hydrogen in Antigravity. Per attivare
Claude manca una chiave Claude Console. Il download del GGUF è avviato
con revisione e SHA-256 fissati. La produzione usa le regole del coordinator.

Sono passati 772 test, build, smoke, 51 scenari Chromium e la prova mirata
del picker a 320, 480 e 1366 px, oltre al test del VSIX nel workbench
ufficiale VS Code 1.146. Il VSIX è installato sull’host SSH del Gateway.
La prova del nuovo adapter Claude usa HTTP
fixture con catalogo paginato, quote, effort e un giro di tool. L’API
pubblica Qwen ha risposto in JSON e streaming con la credenziale
autorizzata del proprietario, prima e dopo l’aggiornamento. I processi Gufo
e bridge e le tre associazioni legacy di Cooper sono stati preservati.

Il primo avvio è stato ripristinato dopo HTTP 403 al controllo pubblico
da Python. La verifica ripetuta con il client del monitor ha attestato il
nuovo digest. Per un rollback usare il drop-in salvato nel backup
privato del coordinator, conservare lo stato corrente e verificare
il digest precedente `ec33568c0295764f39c139955fad4e888a19290d21496e9381028d47194b9b71`
e la risposta pubblica Qwen. Per ripristinare il VSIX usare la copia
precedente conservata nel backup del rollout.

[Manifest e prove](../release/manifest.json)
