# Provare i modelli nella Control Room

Scegli il modello da provare. I due profili GLM condividono il motore Project Maya sulla RTX 3090. Accedi con la tua chiave personale yed1z. In **Chat e squadra**, controlla il modello e l’account accanto al campo di testo e invia `Quanto fa 17 × 23? Rispondi solo con il numero.` La risposta attesa è **391**. Una nuova conversazione per ogni modello rende il confronto ripetibile. [Qwen · Dual Strix](https://yed1z.ai/control#view=control&provider=strix-qwen) · [GLM-5.3 Flash standard](https://yed1z.ai/control#view=control&provider=cuda-glm&model=glm-5.3-flash) · [GLM-5.3 Flash abliterato](https://yed1z.ai/control#view=control&provider=cuda-glm&model=glm-5.3-flash-abliterated)

| Che cosa vuoi provare | Apri |
|---|---|
| Stato dei motori e disponibilità prima di inviare il messaggio | [Motori](https://yed1z.ai/cockpit#engines) · [Monitor hardware](https://yed1z.ai/) |
| Qwen sul nodo CUDA | [Qwen · RTX 3090](https://yed1z.ai/control#view=control&provider=cuda-qwen) |
| DeepSeek su CUDA o su Strix | [DeepSeek · RTX 3090](https://yed1z.ai/control#view=control&provider=cuda-deepseek) · [DeepSeek · Dual Strix](https://yed1z.ai/control#view=control&provider=strix-deepseek) |
| Modelli del tuo GemRouter | [Gemini 3.8 Flash](https://yed1z.ai/control#view=control&provider=gemrouter-inference&model=gemini-3.8-flash) · [Gemma 4 31B](https://yed1z.ai/control#view=control&provider=gemrouter-inference&model=gemma-4-31b-it) · [Astra](https://yed1z.ai/control#view=control&provider=gemrouter-inference&model=gpt-6.2-astra) · [Tutto GemRouter](https://yed1z.ai/control#view=control&provider=gemrouter-inference) |
| Modelli dei profili nativi | [Codex](https://yed1z.ai/control#view=control&provider=codex) · [Antigravity](https://yed1z.ai/control#view=control&provider=antigravity) |
| Collegare o verificare un account, controllare i consumi | [Account e connessioni](https://yed1z.ai/control#view=connections) · [Consumi](https://yed1z.ai/control#view=usage) |
| Controllare lo stato del gateway o richiedere il catalogo via API | [Health pubblico](https://yed1z.ai/api/health) · [Catalogo API con bearer del gateway](https://yed1z.ai/v1/models) |

Aprire un collegamento seleziona la rotta o permette di scegliere fra le rotte autorizzate. L’inferenza parte con **Invia**. Un motore in standby può richiedere lo switch del nodo durante l’avvio del turno. Per i profili Codex e Antigravity il login del provider è separato dall’accesso personale al gateway. Se il tuo account non vede una rotta, apri **Account e connessioni**. Per una prova nativa usa un tuo progetto con workspace locale autorizzato.

Per confrontare consumi e tempi, apri **Consumi** con lo stesso account. Nelle conversazioni puoi controllare la rotta effettiva e le misure disponibili per il turno. Per un collegamento preciso, `provider` identifica la fonte e il parametro facoltativo `model` usa l’ID esatto del catalogo. Quando lo stesso modello è disponibile su più account, scegli il profilo nel selettore.

## Quali modelli sono esposti dalla RTX 3090

Il nodo `aireward-llm` ha una sola RTX 3090. Apri un profilo dal monitor o usa l’ID pubblico nella richiesta a `/v1/chat/completions`. Il catalogo indica le alternative configurate. Il contrassegno **Pronto** indica quale motore è caricato.

| Profilo | ID pubblico da usare nel client | Motore |
|---|---|---|
| [Qwen 3.8 Flash Next IQ3_S](https://yed1z.ai/control#view=control&provider=cuda-qwen) | `qwen38-strata-100tps` | Strata |
| [DeepSeek V4.1 Flash](https://yed1z.ai/control#view=control&provider=cuda-deepseek) | `ds41-strata-cuda` | Kirei/Strata CUDA |
| [GLM-5.3 Flash](https://yed1z.ai/control#view=control&provider=cuda-glm&model=glm-5.3-flash) | `glm-5.3-flash` | Project Maya |
| [GLM-5.3 Flash Abliterated](https://yed1z.ai/control#view=control&provider=cuda-glm&model=glm-5.3-flash-abliterated) | `glm-5.3-flash-abliterated` | Stesso motore Maya, profilo per richiesta |

Il 20 novembre 2026 Qwen e DeepSeek hanno entrambi restituito `23` in streaming alla domanda `14 + 9` sul dominio pubblico. Il controller del nodo ha confermato l’identità del modello durante entrambe le prove e lo stato di riposo al termine. Il nome storico di Qwen contiene `100tps`; la velocità effettiva di una richiesta è quella osservata in telemetria. L’inventario del nodo include anche Qwen 27B per llama.cpp e avvii di test su loopback. Il catalogo pubblico elenca i quattro profili della tabella.

## Client API Qwen

Sul servizio condiviso usa `https://inference.yed1z.ai/v1` come base OpenAI e `qwen38-uncensored-gufo` come modello per Qwen Dual Strix. È accettato anche l’alias `qwen`. La chiave personale già assegnata al client rimane valida. Il catalogo visibile a ciascun utente si legge con `GET /v1/models`. Un ID `mdl_…` permette di scegliere una rotta precisa se più account offrono lo stesso nome.

Invia la chiave con `Authorization: Bearer …` oppure con `X-API-Key: …`. Per una prova in streaming aggiungi `stream=True` alla chiamata Python e leggi `choices[0].delta.content` dai chunk.

```python
import os
from openai import OpenAI

api = OpenAI(base_url="https://inference.yed1z.ai/v1", api_key=os.environ["YED1Z_API_KEY"])
reply = api.chat.completions.create(model="qwen38-uncensored-gufo", messages=[
    {"role": "user", "content": "Quanto fa 6 per 7? Rispondi solo con il numero."}
])
print(reply.choices[0].message.content)
```

Sulla LAN lo stesso coordinator espone anche la porta storica 18561. Usa `/v1/chat/completions` per una generazione o `/v1/models` per la lista. Il profilo di cluster indica `qwen` come default chat sulla 18561 e `deepseek` sulla 8081 per le richieste senza selezione. Un modello esplicito mantiene la precedenza su entrambe. Questo ingresso condivide con la Control Room autenticazione, coda, utilizzo per utente e limiti delle risorse. Sul modello CUDA la selezione rivolta alla RTX è `qwen38-strata-100tps`; se il modello è in standby richiede lo switch del motore.

Il 19 novembre 2026 il client ufficiale OpenAI Python ha verificato sul dominio pubblico il catalogo, la chat Qwen e lo streaming. Sullo stesso dominio il client `urllib` standard ha ricevuto un 403 Cloudflare con codice 1010 anche sull’health pubblico. Chi gestisce la zona può distinguere questo rifiuto dal 401 JSON che il gateway restituisce per una chiave assente o non valida. [Esiti del collaudo](evidence/operations/inference-api-2026-11-19.json) · [Cloudflare, errore 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/)

## Profili locali in VS Code

Scarica **chatLanguageModels.json** dal pannello **App client** del monitor hardware oppure da **Account e connessioni** nella Control Room. Il file contiene un gruppo `yed1z` con i sei modelli locali e il loro endpoint Chat Completions. [Scarica il JSON per Copilot Chat](https://yed1z.ai/downloads/chatLanguageModels.json)

In VS Code apri la palette dei comandi con **F1** e scegli **Chat: Open Language Models (JSON)**. Si apre `chatLanguageModels.json` del tuo profilo. Se contiene già gruppi come Copilot o OpenAI, aggiungi l’oggetto `yed1z` all’array e conserva le altre voci. Salva, apri **Chat: Manage Language Models** e scegli **… → Update API Key** sul gruppo `yed1z`. La chiave personale del gateway serve per tutti e sei i modelli. VS Code la conserva nel proprio archivio delle credenziali. [Guida di VS Code ai modelli personalizzati](https://code.visualstudio.com/docs/agent-customization/language-models)

Il file di esempio precedente resta disponibile per chi usa gruppi distinti per motore. [Esempio per gruppi separati](https://yed1z.ai/examples/vscode-local-models.json)

| Nome nel selettore | ID modello | Budget input | Budget output | Livelli di ragionamento del profilo |
|---|---|---:|---:|---|
| Dual Strix - Qwen | `qwen38-uncensored-gufo` | 187392 | 8192 | `none`, `low`, `medium`, `xhigh` |
| Dual Strix - DeepSeek | `ds41-abliterated-q2-imatrix` | 124928 | 6144 | `none`, `low`, `medium`, `high`, `xhigh` |
| RTX 3090 · Qwen IQ3_S | `qwen38-strata-100tps` | 122880 | 8192 | Predefinito del motore |
| RTX 3090 · DeepSeek | `ds41-strata-cuda` | 124928 | 6144 | Predefinito del motore |
| RTX 3090 - GLM · standard | `glm-5.3-flash` | 122880 | 8192 | `none`, `low`, `high`, `max` |
| RTX 3090 - GLM · abliterato | `glm-5.3-flash-abliterated` | 122880 | 8192 | `none`, `low`, `high`, `max` |

GLM ha una finestra totale di 131072 token. Entrambe le voci supportano testo, streaming e strumenti del client. Sul motore installato `medium` corrisponde a `high` e `xhigh` a `max`. Per provare entrambi, seleziona la voce desiderata e chiedi «Quanto fa 7 × 9? Rispondi solo con il numero». Il profilo abliterato applica a ogni richiesta la direzione di abliterazione caricata da Maya. I due profili condividono i pesi, l’account, la quota e la prenotazione della GPU.

Per una prova visuale con i profili Dual Strix di Qwen o DeepSeek, allega un PNG di un colore uniforme e chiedi «Di che colore è questa immagine?». Per provare gli strumenti, seleziona la modalità agente dell’editor e chiedi di leggere il titolo di un README presente nel progetto. L’editor gestisce l’accesso al file e restituisce il risultato al modello. Per provare il ragionamento, scegli `low` e invia un calcolo breve. Qwen e DeepSeek usano la stessa coppia di nodi Strix. Passare da uno all’altro può richiedere il caricamento del motore.

Il collaudo Dual Strix ha chiesto i budget di uscita indicati nella tabella usando prompt brevi. Ha verificato la lettura di due PNG di colori diversi e la continuazione dopo il risultato di uno strumento. In una prova con Qwen inizialmente attivo, la prima risposta DeepSeek in streaming è arrivata in circa 142 secondi. Per integrazioni JSON pubbliche, se ricevi `503 MODEL_LOADING`, segui l’intestazione `Retry-After` prima di ripetere la richiesta. [Risultati del collaudo dei profili Dual Strix](evidence/operations/dual-strix-customendpoint-2026-11-19.json)

Sul gateway pubblico entrambi i profili GLM hanno completato richieste JSON e streaming, una chiamata a strumento con il risultato restituito al modello e una richiesta Responses. La prova in Firefox ha verificato il modello selezionato da ciascun collegamento. Nel JSON di esempio il selettore di ragionamento GLM parte da `none`. Il motore usa `max` se il client omette il campo. [Risultati del collaudo GLM su RTX 3090](evidence/operations/glm-maya-profiles-2026-11-19.json)
