# Modelli e coda per il team

Web e VS Code usano lo stesso picker. **Modello automatico** sceglie una
rotta per la richiesta corrente. Selezionare un modello continua a fissarne
l’identità per i turni successivi. Le conversazioni con una scelta già
salvata la conservano. Il dettaglio dell’attività mostra il modello e
l’account effettivi.

| Provider | Leggero | Bilanciato | Forte |
|---|---|---|---|
| Codex | GPT‑6 Luna | GPT‑6.1 Sol | GPT‑6.3 Astra |
| Claude API | Haiku 5.5 | Sonnet 5.5 | Opus 5.5 |
| Antigravity | Gemini 4 Hydrogen | Gemini 4 Carbon | Gemini 4 Neon |

## Squadra bilanciata

Su un coordinator con planner configurato, **Agenti** mostra le assegnazioni di
**Bilanciato · Auto**. Per ogni nuova missione, anche nelle chat già esistenti,
il coordinator ricalcola la disponibilità per l’operatore. Preferisce il planner
locale per il piano e la ricerca, un modello di fascia bilanciata per il codice
e, se disponibile, un revisore distinto dallo sviluppatore. I modelli più
capaci sono opzioni per incarichi complessi. A parità di fascia e carico
confronta il costo di 4096 token in ingresso e 1024 in uscita solo quando
tutte le stime sono recenti ed espresse nella stessa valuta.

Il catalogo automatico include fino a 16 opzioni per ruolo fra i motori locali
con strumenti e le CLI con autorizzazione per missioni isolate. Rispetta quote,
riserve e disponibilità. Un modello fissato nella chat continua a valere.
I modelli scelti a mano per un ruolo, gli elenchi espliciti e i profili
personalizzati restano prioritari. In **Modelli per task** puoi ripristinare
gli elenchi automatici. I salvataggi del progetto non copiano le autorizzazioni
personali di chi lo apre. Le missioni già partite conservano il piano e
le verifiche di accesso.

## Fasce del catalogo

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

Il profilo generale si applica ai coordinator privi di un modello di
base configurato e alla scelta per intento delle missioni. Per le chat
del team in produzione si applica la politica di seguito.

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
    "baseUrl": "http://127.0.0.1:18781/v1",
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

## Predefinito delle conversazioni

In Web e VS Code, una nuova chat parte dalle regole del progetto. Dove
non c’è un modello di progetto esplicitamente fissato, la scelta è
**Modello automatico** con **Qwen4 35B A3B · RTX 3090** come base su **Server-Prod-GPU**.
Le chat esistenti conservano la propria scelta. Il dettaglio della
risposta indica il modello e l’account effettivi.

| Richiesta o stato | Comportamento |
|---|---|
| Saluto, stato, modelli o consegna già registrata | Risposta del servizio dai dati del coordinator, senza inferenza. |
| Domanda, sintesi, traduzione o spiegazione | Qwen4 locale. Il coordinator prepara il contesto della conversazione e conserva le fonti originali. |
| Frontend, codice o analisi approfondita | Auto può preferire uno specialista dal pool di alternative approvate, se compatibile e disponibile. La scelta avviene prima dell’invio. |
| Richiesta lunga | Il router riserva spazio per la risposta e valuta una finestra più ampia tra le alternative autorizzate. Il compilatore rende osservabili le omissioni dalla cronologia. |
| RTX 3090 occupata | Il coordinator ammette una richiesta alla volta sulla GPU condivisa da Qwen4 e dagli altri modelli. Con le impostazioni predefinite puoi attendere in coda fino a 120 secondi o annullare la richiesta. Auto può usare un’alternativa già autorizzata e disponibile. |
| Generazione Qwen4 | Fino a 10 minuti per la chiamata al modello, con un limite complessivo che include la coda. La risposta rimane in streaming e si può annullare. |
| Lavoro nel workspace | Missione con verifica dei permessi e del target. Qwen4 resta il planner preferito in Auto. I ruoli della squadra conservano i modelli impostati dal progetto. |

Il pool delle chat Auto contiene il modello base e le sole alternative
approvate per quella conversazione o progetto. Visibilità del catalogo e
autorizzazione all’uso automatico restano distinte. Dopo testo, eventi di
ragionamento osservabili o effetti parziali, il tentativo conserva il
risultato e chiede una decisione all’operatore. L’API Copilot ha un
predefinito indipendente e conserva l’accesso a `qwen38-uncensored-gufo`
su Strix con gli alias e le chiavi esistenti.

Il coordinator usa la stessa rotta GPU per le chat Auto e per la pianificazione
delle missioni. In `config.json` le due preferenze sono distinte.

```json
{
  "defaultConversationModel": {"providerId": "cuda-qwen4", "model": "qwen4-35b-a3b-uncensored-gpu"},
  "defaultMissionPlanner": {"providerId": "cuda-qwen4", "model": "qwen4-35b-a3b-uncensored-gpu"}
}
```

### Collaudo del predefinito CPU del 7 dicembre 2026

Il runtime `b4385b2` entrò in servizio alle 18:02 Europe/Rome.
Allora `defaultConversationModel` indicava il provider `aireward-qwen4-cpu`
e il modello `qwen4-35b-a3b-uncensored`.
Sono passati 779 test, 51 scenari Chromium e la prova nel workbench
VS Code ufficiale. La suite HTTP copre le tre identità del team,
la coda, lo specialista approvato, la finestra più ampia e la scelta fissa.
Il collaudo ha usato i profili Funboy e Math per verificare il default
con chat testuali sul sito pubblico. Cooper ha conservato le tre associazioni legacy e l’API Qwen
è stata collaudata in JSON e SSE con la chiave del titolare.

Per quel rilascio, il backup privato `default-conversation-20261207T180212`
conteneva `config.json`, il drop-in e il VSIX precedenti. Il ripristino
prevedeva di conservare database e ricevute e di verificare il digest
`31a793a9317f2a388a0d8bf026443dcf39eb78700c8e805784147b1f87cc98b9`.
[Prove del collaudo](../release/evidence/default-conversation-2026-12-07/validation.json).

## Qwen4 come orchestratore

Nel filtro **Locale**, sotto **Server-Prod-GPU**, seleziona
**Qwen4 35B A3B · RTX 3090** per usarlo direttamente in chat.
Per le missioni con **Modello automatico** è la
preferenza di pianificazione del coordinator. Una scelta esplicita nella
conversazione prevale. I ruoli della squadra conservano i modelli del progetto.
[Politica delle chat Auto](#predefinito-delle-conversazioni).

Il catalogo dichiara chat e strumenti, con una finestra di 32.768 token.
Il provider `cuda-qwen4` usa il nodo `aireward` e dichiara
`inferenceDevice` pari a `gpu`. Il coordinator prenota il gruppo
`cuda3090-memory` con capacità uno per tutta la richiesta.
Il servizio `yed1z-cuda-admission.service` gestisce il cambio di modello
sulla RTX 3090. Il vecchio servizio CPU e il relativo tunnel sono disattivati.

### Ragionamento e strumenti dei modelli locali

In chat scegli un modello specifico e apri **Ragionamento** sotto il messaggio.
Il livello iniziale è **Basso**. Seleziona **Nessuno** per disattivarlo.
La scelta vale anche per le chiamate dopo una lettura, una ricerca o un altro
strumento. I livelli dipendono dal motore installato sulla macchina.

| Modello | Macchina | Livelli oltre a Nessuno e Basso | Contesto in token |
|---|---|---|---:|
| Qwen4 35B A3B | Server-Prod-GPU | Alto, Extra alto | 32.768 |
| Qwen 3.8 | Server-Prod-GPU | Medio, Extra alto | 131.072 |
| GLM 5.3 Flash, entrambe le varianti | Server-Prod-GPU | Alto, Massimo | 131.072 |
| DeepSeek V4.1 Flash | Server-Prod-GPU | Alto, Massimo | 131.072 |
| Qwen Gufo | Dual Strix | Medio, Extra alto | 196.608 |
| DeepSeek V4.1 Flash | Dual Strix | Medio, Alto, Extra alto | 131.072 |

Per verificare una ricerca, apri **Attività** e controlla le fonti effettivamente
lette. I permessi della conversazione continuano a valere per ogni strumento.
L’encoder locale serve alla ricerca vettoriale e non compare tra i modelli di chat.

### Cambio del modello su Dual Strix

Qwen Gufo e DeepSeek usano la stessa coppia di GPU. Il passaggio a DeepSeek a freddo può richiedere più di due minuti. Se chiudi la chat dopo l’avvio del cambio, YED1Z aspetta che il nodo confermi l’esito e rilascia le risorse. Una richiesta annullata non avvia la generazione al termine del cambio.

Se il selettore segnala una risorsa in quarantena, controlla l’operazione indicata nella gestione dei modelli. Prima di riconciliare, verifica l’esito sui due nodi e che il processo incaricato del cambio sia terminato. Un modello in standby è selezionabile. Un esito ancora incerto richiede una verifica.

Sul cluster del team, il lanciatore locale di DeepSeek avvia i due processi originali in parallelo. Quando il coordinatore è in ascolto su loopback, il lanciatore collega il secondo processo via SSH sulla rete Ethernet privata con verifica della chiave host. Il canale termina con il processo remoto. L’inoltro riguarda lo scambio dei dati tra le GPU durante l’inferenza di DeepSeek. Il trasporto di Qwen resta invariato.

Il lanciatore è una configurazione dei nodi, separata da WebApp e VSIX. Per il ripristino, attendi che la coppia sia libera, verifica le ricevute e torna a Qwen tramite il gestore. Con il blocco di commutazione acquisito, ripristina la copia privata di `cluster-model` precedente all’intervento. Ricontrolla il collegamento Thunderbolt prima di riutilizzarlo per DeepSeek.

### Collaudo dell’orchestratore CPU del 7 dicembre 2026

Il motore CPU su aireward usava llama.cpp `b13046`, il GGUF `Q4_K_M`
e un solo slot con una finestra di 32.768 token. Il gateway lo raggiungeva
via tunnel SSH privato con autenticazione. CPU e RTX 3090 avevano slot
distinti. Durante quelle prove il cgroup Qwen4 raggiunse circa 17 GiB.
[Pesi GGUF](https://huggingface.co/OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF) ·
[Runtime llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13046).

Il runtime `6c02f03` fu attivato il 7 dicembre 2026 alle 17:39 Europe/Rome.
Le conversazioni riaperte conservano il modello scelto anche quando il
progetto usa Auto. Sono passati 778 test e 51 scenari Chromium.
La prova con i pesi reali ha coperto il catalogo con autenticazione, lo
streaming, lo strumento echo e il turno successivo. In un workspace
canary, prima della correzione della riapertura, Qwen4 ha pianificato
una missione in sola lettura, svolto l’ispezione e la revisione e
completato la verifica configurata. Sono passati il collaudo
pubblico di Qwen4, i test dell’API Qwen di Cooper in JSON e SSE e una
richiesta GLM dopo la riconnessione di aireward.

Il collaudo della chat comprendeva la scheda **Richiesta** rientrata,
la scheda **Orchestratore** con modello, account e sede dell’inferenza
e le etichette dei messaggi del servizio. La verifica copriva 320, 480 e
1366 px e il workbench VS Code ufficiale. Il VSIX fu aggiornato
sull’host SSH del Gateway.

I template CPU erano `systemd/yed1z-qwen4-cpu.service` su aireward e
`systemd/yed1z-qwen4-tunnel.service` sul coordinator. Il provider
`aireward-qwen4-cpu` usava un gruppo dedicato con capacità uno e osservava
`/slots`. La preferenza `defaultMissionPlanner` indicava quel provider e
il modello `qwen4-35b-a3b-uncensored`. Le credenziali rimanevano nei file
privati dei due host.

Il ripristino della prima build CPU prevedeva il drop-in in
`qwen4-chat-fix-20261207T173939` e la verifica del digest
`e0c50ce95fc4a018d3101ae3fce3599d212a6268f53356e21b5c439ce28b22ac`.
Per ritirare anche Qwen4, la procedura del 7 dicembre prevedeva di
disabilitare il provider CPU, ripristinare config e drop-in dal backup
privato `qwen4-chat-20261207T173515` e verificare il digest
`e37191dd3a8c9ffd66bb5aa0d340ac9ec1d6c1327cfc34d4aca2c94d98230f06`.
Database e ricevute restavano invariati. Il backup includeva il VSIX precedente.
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

## Scrittura nel workspace e menu di VS Code

La richiesta «Ciao, mi fai una folder test qui? /home/funboy/» era stata
classificata come chat diretta anche con Auto selezionato. Il coordinatore
ha quindi avviato Qwen4 in lettura. Il riconoscimento condiviso ora
inoltra la richiesta di creazione alla squadra. Una domanda come «Come
faccio a creare una cartella?» resta in chat. In Chat diretta è il
coordinatore a indicare Auto o Squadra per una modifica sul disco.

In VS Code, apri la cartella associata al progetto. Il messaggio sopra il
compositore indica il percorso quando l'editor è aperto altrove. Con
Auto, «Crea una cartella test qui» può generare una richiesta di scrittura
che riporta la destinazione assoluta. Lo strumento per i modelli HTTP
accetta percorsi relativi al workspace e richiede un padre esistente.
Registra la creazione osservata e applica i permessi di scrittura
della missione, i ruoli e la quarantena già configurati. Un worktree Git
conserva nel commit le cartelle che contengono file tracciati. Per
eseguire il nuovo strumento su SSH serve il runner con capacità
`create-directory`. I runner precedenti rifiutano questa operazione prima
dell'invio e continuano a servire le operazioni già supportate.

| Collaudo | Esito |
|---|---|
| Suite, build, smoke e VSIX | 782 test superati. Bundle e VSIX prodotti e verificati. |
| Chromium | 51 scenari generali. Il menu aperto segue entrambi i temi e risponde alla tastiera. |
| VS Code 1.146 ufficiale | Tema chiaro e scuro, riapertura di Conversazioni dopo Strumenti e focus sulla ricerca. |
| Missione locale con modello fixture | Prima dell'approvazione la cartella è assente. Dopo l'approvazione il filesystem e la ricevuta attestano la creazione. |
| Produzione | Digest verificato su `yed1z.ai`. Menu verificato sul sito. Catalogo Qwen Copilot e risposte JSON e SSE hanno restituito HTTP 200 con chiave del titolare. Tre associazioni API di Cooper conservate. |

Il rollout ha aggiornato il coordinatore e il VSIX sul server 01-EVO-X3.
La prova di scrittura ha usato una cartella isolata. I runner SSH e
l'esecuzione di una missione folder con Qwen4 reale non sono stati
collaudati in produzione in questo incremento. Il precedente runtime e
il backup privato `workspace-chat-*` consentono il ripristino secondo
[la procedura di rollout RC6](ROLLOUT-RC6.md). Prima di riavviare il
coordinatore verificare l'assenza di attività e confrontare il digest
esposto da `/health` con quello del runtime ripristinato.

## Apertura della cartella da VS Code

Questa sezione documenta il runtime precedente. Il flusso corrente usa la
[root della finestra VS Code](#root-della-finestra-vs-code).

Se una richiesta di scrittura riguarda un progetto diverso dalla cartella
aperta, il compositore offre **Apri cartella del progetto**. Il dialogo
mostra il percorso registrato. Il coordinatore risolve la destinazione
del progetto e verifica l'identità della macchina prima che l'estensione
passi la cartella a VS Code. Per cambiare server si usa Remote Explorer.

Prima di aprire la cartella, l'estensione sincronizza la bozza della
conversazione. Un conflitto di bozza riporta alla chat per scegliere quale
versione conservare. La scelta manuale resta disponibile e segnala
l'annullamento o la selezione della cartella già aperta.

Il collaudo ha superato 784 test, build, smoke, packaging VSIX e 51
scenari Chromium. In VS Code 1.146 ufficiale il pulsante ha aperto nella
stessa finestra la cartella di prova. Dopo aver ricollegato il gateway
nel profilo browser di prova, il compositore ha recuperato la bozza
senza inviarla. Nel pannello di 297 px i pulsanti si dispongono su due
righe con 8 px di distanza. Le prove HTTP/RPC verificano l'autorità
Remote SSH e il rifiuto di una macchina diversa.

Il runtime pubblico e il VSIX sul server 01-EVO-X3 sono stati
aggiornati. Il coordinatore ha confermato il percorso effettivamente
associato a «Il mio progetto» e ha restituito HTTP 409 per un'identità
macchina diversa. L'API Qwen per Copilot ha risposto in JSON e SSE con
la chiave del titolare e le tre associazioni di Cooper sono preservate.

Per il rollback usare il drop-in e il VSIX precedenti nel backup privato
`editor-folder-*`. Applicare [la procedura RC6](ROLLOUT-RC6.md) durante
una finestra senza attività e verificare il digest attestato da
`/health`.

## Modifica e reinvio in chat

La matita accanto all'orario di una richiesta personale apre **Modifica
messaggio**. Dopo aver corretto il testo, **Salva e reinvia** sostituisce
la richiesta e i turni successivi. La nuova risposta usa il contesto
precedente al messaggio, gli allegati disponibili e il modello e la
modalità selezionati nella chat.

La sostituzione è atomica con la registrazione del nuovo turno. Due
finestre in conflitto ricevono una richiesta di aggiornare la chat.
Concludi le attività aperte e riconcilia gli effetti incerti prima di
riscrivere. Le prove, i file e i rilasci precedenti sono consultabili
dal progetto. La cronologia sostituita viene conservata nello storico
privato del coordinatore fino all'eliminazione della conversazione.

La suite ha superato 787 test, build, smoke e packaging VSIX. In
Chromium e in VS Code 1.146 ufficiale il collaudo ha modificato il
secondo messaggio di una conversazione, ricevuto la nuova risposta e
verificato il prefisso e la bozza separata. Il collaudo ha usato
inferenza simulata. Su produzione è stata aperta e annullata la
finestra di modifica. Catalogo e risposte Qwen JSON e SSE hanno
restituito HTTP 200 con chiave del titolare. Le tre associazioni
API di Cooper sono preservate.

Per il ripristino operativo, usare il VSIX precedente e il drop-in
nel backup privato `message-edit-*`. Applicare [la procedura RC6](ROLLOUT-RC6.md)
durante una finestra senza attività e verificare su `/health` il digest
del runtime selezionato. Il runtime precedente legge la versione
corrente del transcript; il backup è una fotografia anteriore al
rilascio.

## Root della finestra VS Code

Con `/home/funboy` già aperta nell’editor, scrivi la richiesta in **Auto**.
Il lavoro parte da quella root nella stessa finestra. Con più cartelle
aperte, il pannello usa la root del file attivo oppure la prima root.
L’eventuale approvazione di una scrittura è disponibile in **Squadra**.

Il coordinator conferma macchina, percorso e permessi del runner al
momento dell’invio. Una root diversa da quella salvata nel progetto vale
per il singolo lavoro. In quel caso si usano i modelli via API e la
verifica riguarda i percorsi modificati. Le ricette e le CLI native del
progetto richiedono la destinazione salvata e verificata. Per usare la
nuova build in una finestra già aperta, esegui **Developer: Reload Window**
una volta.

Sono passati 788 test, 51 scenari Chromium, smoke e packaging VSIX. In
VS Code 1.146 ufficiale una richiesta con inferenza simulata ha creato
`test` nella root di prova dopo l’approvazione. La finestra e la
sottocartella salvata nel progetto sono rimaste le stesse. La prova
automatica ha bloccato una lettura privata e completato la verifica
senza includere i pesi presenti nella root. In produzione, Qwen per
Copilot ha risposto in JSON e SSE con la chiave del titolare. Sono state
verificate le tre associazioni API di Cooper.

Per il rollback usare il drop-in e il VSIX precedenti nel backup privato
`editor-root-*`. Applicare [la procedura RC6](ROLLOUT-RC6.md) durante una
finestra senza attività e verificare su `/health` il digest ripristinato.

## Avvio guidato in VS Code

Apri il pannello yed1z e scegli un progetto esistente oppure **Nuovo
progetto**. La lista indica quale progetto è associato alla cartella già
aperta. Dopo la scelta, cerca una conversazione di quel progetto o
seleziona **Nuova conversazione**. Il pulsante **Progetti** riporta alla
scelta precedente. Il lavoro nell’editor usa la root della finestra
corrente. Nuovo progetto chiede il nome e usa quella root al momento
dell’invio. Le destinazioni condivise si impostano dal portale.

Sono passati 789 test locali, 51 scenari Chromium, smoke e packaging VSIX.
In VS Code 1.146 ufficiale, con un pannello di 297 px e dati di prova, il
collaudo ha scelto un progetto da tastiera, ripreso una conversazione,
verificato la separazione fra progetti e creato un progetto con una nuova
conversazione esplicita nella stessa finestra. Qwen per Copilot ha risposto
in JSON e SSE in produzione con la chiave del titolare. Sono state
verificate le tre associazioni API di Cooper.

Per il rollback usare il drop-in e il VSIX precedenti nel backup privato
`editor-start-*`. Applicare [la procedura RC6](ROLLOUT-RC6.md) durante una
finestra senza attività e verificare su `/health` il digest ripristinato.

## Interfaccia e approvazioni

Ogni nuova chat parte in **Manuale**. Quando serve una decisione, leggi
i dettagli e scegli **Approva** o **Nega** sopra il campo di testo.
Per autorizzare le modifiche consentite e le ricette di comando, scegli
**Approvazioni → Automatica** e conferma con **Attiva**. Il client ricorda la
tua scelta per quella chat e quella destinazione finché non torni a
**Manuale**. Le autorizzazioni personalizzate in **Autonomia e limiti**
valgono per un solo invio. Il rilascio richiede una decisione separata.
[Guida alle approvazioni](GUIDA-PRODOTTO.md#controllare-squadra-task-e-approvazioni)

Su Web e VS Code, messaggi, stato del lavoro e composer condividono la
stessa larghezza. Nei pannelli stretti i comandi usano due righe. Sul Web
il riepilogo del cluster permette di aprire i dati dei singoli nodi. La
dashboard hardware mantiene gli strumenti e i dati e dispone le schede
dei nodi in verticale sugli schermi più stretti.

Sono passati 790 test locali, 51 scenari Chromium, sei controlli di
layout delle dashboard, smoke e packaging VSIX. In Chromium e in VS
Code ufficiale una scrittura nel workspace di prova è rimasta in attesa
fino al clic su **Approva**. La scrittura successiva, con approvazione
automatica, è riuscita e il rilascio è rimasto privo di autorizzazione
automatica. L’inferenza era simulata. In produzione, Qwen per Copilot ha
risposto in JSON e SSE con la chiave del titolare e sono state verificate
le tre associazioni API di Cooper.

Per il rollback usare il drop-in e il VSIX precedenti nel backup privato
`interface-*`. Applicare [la procedura RC6](ROLLOUT-RC6.md) durante una
finestra senza attività e verificare su `/health` il digest ripristinato.

## Ricerca web in chat

Seleziona Qwen e scrivi «Cerca sul web la documentazione di OpenTelemetry JavaScript».
Nella risposta apri **Risultati della ricerca web** per consultare il servizio,
l’ora e i link registrati. Se il servizio è indisponibile, **Recupera domanda**
riporta il testo nel composer.

Per le ricerche pubbliche tramite il coordinator, Qwen riceve gli estratti
con i relativi link. Il coordinator può interrogare la documentazione ufficiale,
GitHub, DuckDuckGo o Brave Search secondo la richiesta e la configurazione.

I selettori **Modalità** e **Approvazioni** condividono altezza, bordo e
stile del menu. Il composer mantiene gli stessi margini della cronologia
anche quando compare la scrollbar. Nei pannelli stretti, modello e
allegati sono sulla prima riga, opzioni e invio sulla seconda. Il titolo
completo del modello è disponibile passando sul selettore.

Hanno superato il collaudo 792 test e 51 scenari Chromium. Le misure di
allineamento coprono il Web da 320 a 1920 px, i due temi e il pannello
ufficiale VS Code da 275 px. La prova in editor include il recupero
della domanda dopo un errore del motore di ricerca. Nel canary con
Qwen4 reale il coordinator ha acquisito cinque risultati e li ha
registrati nel contesto effettivo. Il catalogo pubblico e le richieste
Qwen 3.8 per Copilot hanno risposto con HTTP 200 in JSON e streaming
con la chiave del titolare. Le tre associazioni API di Cooper sono
presenti dopo il rollout. [Evidenze](../release/evidence/search-and-alignment-2026-12-07/validation.json).

Per ripristinare il rilascio precedente usa il drop-in salvato nel backup
privato `search-align-*` e il VSIX precedente. Verifica il digest su
`/health` dopo aver seguito [la procedura RC6](ROLLOUT-RC6.md).

## Comandi e lettura delle risposte

Nella chat Web e nel pannello yed1z di VS Code digita `/` all’inizio di un messaggio per vedere i comandi disponibili. Puoi scegliere con il mouse oppure con ↑, ↓ e Invio. Esc chiude il menu.

| Per fare questo | Usa |
|---|---|
| Cambiare modello | `/model` apre lo stesso selettore usato dal composer. |
| Ispezionare il contesto | `/context` apre il contesto della conversazione. |
| Configurare i permessi della missione | `/permissions` apre i controlli disponibili al tuo ruolo. |
| Tornare al percorso del progetto | `/journey` apre il Journey del progetto corrente. |
| Riutilizzare una domanda | Con il campo vuoto, ↑ recupera i tuoi prompt della conversazione. ↓ torna verso i più recenti. Modifica la bozza e premi Invio quando è pronta. |
| Copiare una risposta | A risposta conclusa, usa l’icona di copia accanto all’orario per ottenere il Markdown originale. |
| Copiare un esempio | Usa **Copia codice** sul singolo blocco. Negli appunti trovi il contenuto del blocco con gli spazi e le righe vuote visualizzate. |

Il menu compare sopra il campo della richiesta anche nel pannello stretto di VS Code. [Schermata Web](../release/evidence/square-workbench-2026-12-07/web-commands.png) · [Schermata VS Code](../release/evidence/square-workbench-2026-12-07/vscode-commands.png).

Le tabelle nelle risposte supportano intestazioni e allineamenti. Quando una tabella è più larga del messaggio puoi scorrerla orizzontalmente. Il monitor hardware mantiene i quadranti dei sensori. I controlli delle dashboard e le superfici della chat usano bordi squadrati.

La selezione da tastiera riprende un’interazione di Codex. Il richiamo della cronologia e la copia di blocchi sono presenti anche in Claude Code. [Codex](https://learn.chatgpt.com/docs/developer-commands?surface=cli) · [Claude Code, modalità interattiva](https://code.claude.com/docs/en/interactive-mode#command-history) · [Claude Code, copia delle risposte](https://code.claude.com/docs/en/commands).

Per il rollback di questo incremento, il backup privato `square-*` contiene il drop-in precedente, il pacchetto `previous.vsix` e la copia coerente dello stato. Verificare su `/health` il digest precedente registrato nel dossier. [Procedura di rollout e ripristino](ROLLOUT-RC6.md).

## Scegliere per famiglia e macchina

Apri **Catalogo modelli**. Trovi prima **Claude**, poi i modelli **locali** raggruppati per macchina. Seguono le altre famiglie cloud. Anche il selettore della chat usa questo ordine. Se la tua identità può configurare una fonte e manca Claude, **Collega Claude** apre direttamente la configurazione Claude API. Per un modello servito da un’altra fonte, puoi vedere quale connessione lo offre.

| Dove gira l’inferenza su questo impianto | Cosa trovi |
|---|---|
| 01-EVO-X3 + 02-EVO-X3 | Qwen Gufo e DeepSeek distribuiti sui due Strix. |
| Server-Prod-GPU (aireward-llm) | Qwen4 35B A3B, GLM, DeepSeek e Qwen 3.8 CUDA sulla stessa RTX 3090. |
| 01-EVO-X3 | MiniLM su CPU per gli embedding, consultabile nel catalogo. |

Quando sono dichiarati, `inferenceHostNodeIds` e `inferenceDevice` indicano macchina e dispositivo di inferenza. Il coordinator usa `nodeIds` e `resourceGroupIds` per prenotare le risorse. Su Server-Prod-GPU, anche Qwen4 prenota la RTX 3090. Un motore in standby continua a far parte del catalogo della macchina.

**Antigravity** ha tre fasce di selezione. Il modello leggero, quello bilanciato e quello forte richiedono tre identità di modello effettivamente offerte dalla CLI ufficiale. Sul profilo selezionabile al collaudo del 7 dicembre, sia `agy models` sia il selettore ACP esponevano **Gemini 4 Hydrogen**. I quattro livelli Low, Medium, High e XHigh sono impostazioni dello stesso modello. In **Dettagli** trovi i livelli osservati per il modello selezionato e nel catalogo trovi le fasce ancora scoperte. Il catalogo si aggiorna con il profilo collegato. [Guida ufficiale ai modelli Antigravity](https://antigravity.google/docs/models/).

Il collaudo con tre modelli Claude collegati è visibile in queste schermate del progetto di prova. [Catalogo Web](../release/evidence/model-directory-2026-12-07/web-catalog-fixture.png) · [Selettore in VS Code](../release/evidence/model-directory-2026-12-07/vscode-picker-fixture.png).

Il backup privato `model-layout-*` del 7 dicembre 2026 riguardava il catalogo con Qwen4 ancora su CPU. Comprendeva il drop-in, il VSIX precedente e la configurazione originale in `state/config.json`. Il dossier identifica il digest atteso per il ripristino di quella versione. [Prove e identità](../release/evidence/model-directory-2026-12-07/validation.json) · [Procedura di rollback](ROLLOUT-RC6.md).

## Leggere le risposte nella chat

I tuoi messaggi compaiono a destra. Una domanda breve occupa lo spazio del suo contenuto. Per una richiesta lunga, la bolla arriva al 94% della colonna fino a un massimo di 46 rem, poi il testo va a capo. Le risposte dell’orchestratore occupano tutta la colonna, anche durante lo streaming. Le tabelle ampie scorrono dentro il messaggio. [Esempio Web](../release/evidence/user-bubbles-2026-12-07/web.png) · [Esempio in VS Code](../release/evidence/user-bubbles-2026-12-07/vscode.png).

Per aggiungere un profilo Antigravity apri **Account e connessioni → Antigravity → Aggiungi account** e completa il login Google. Il gateway aggiorna il catalogo della connessione e propone Hydrogen, Carbon e Neon quando la CLI ufficiale li espone. Google assegna Carbon e Neon ai profili Google AI Pro idonei, Ultra ed Enterprise. In yed1z puoi anche collegare **Gemini API** con la sua chiave e il suo catalogo. [Modelli e piani Antigravity](https://antigravity.google/docs/models/).

### Consultare una tabella nel pannello di VS Code

Una tabella breve occupa la larghezza del suo contenuto. Se le colonne superano lo spazio disponibile, scorri orizzontalmente dentro la tabella. Da tastiera, raggiungila con Tab e usa ← e →. Puoi continuare a leggere la stessa colonna mentre il modello aggiunge righe. Le celle conservano gli allineamenti indicati nel Markdown anche sul sito. [Prove nel browser e in VS Code](../release/evidence/table-controls-2026-12-07/validation.json).
