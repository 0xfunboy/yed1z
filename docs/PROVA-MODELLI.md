# Provare i modelli nella Control Room

Apri uno dei due modelli che il cluster segnalava come pronti il 19 novembre. Accedi con la tua chiave personale yed1z. In **Chat e squadra**, controlla il modello e l’account accanto al campo di testo e invia `Quanto fa 17 × 23? Rispondi solo con il numero.` La risposta attesa è **391**. Una nuova conversazione per ogni modello rende il confronto ripetibile. [Qwen · Dual Strix](https://yed1z.ai/control#view=control&provider=strix-qwen) · [GLM-5.3 Flash · RTX 3090](https://yed1z.ai/control#view=control&provider=cuda-glm)

| Che cosa vuoi provare | Apri |
|---|---|
| Stato dei motori e disponibilità prima di inviare il messaggio | [Motori](https://yed1z.ai/cockpit#engines) · [Monitor hardware](https://yed1z.ai/) |
| Qwen sul nodo CUDA | [Qwen · RTX 3090](https://yed1z.ai/control#view=control&provider=cuda-qwen) |
| DeepSeek su CUDA o su Strix | [DeepSeek · RTX 3090](https://yed1z.ai/control#view=control&provider=cuda-deepseek) · [DeepSeek · Dual Strix](https://yed1z.ai/control#view=control&provider=strix-deepseek) |
| Modelli del tuo GemRouter | [Gemini 3.8 Flash](https://yed1z.ai/control#view=control&provider=gemrouter-inference&model=gemini-3.8-flash) · [Gemma 4 31B](https://yed1z.ai/control#view=control&provider=gemrouter-inference&model=gemma-4-31b-it) · [Astra](https://yed1z.ai/control#view=control&provider=gemrouter-inference&model=gpt-6.2-astra) · [Tutto GemRouter](https://yed1z.ai/control#view=control&provider=gemrouter-inference) |
| Modelli dei profili nativi | [Codex](https://yed1z.ai/control#view=control&provider=codex) · [Antigravity](https://yed1z.ai/control#view=control&provider=antigravity) |
| Collegare o verificare un account, controllare i consumi | [Modelli e account](https://yed1z.ai/control#view=connections) · [Consumi](https://yed1z.ai/control#view=usage) |
| Controllare lo stato del gateway o richiedere il catalogo via API | [Health pubblico](https://yed1z.ai/api/health) · [Catalogo API con bearer del gateway](https://yed1z.ai/v1/models) |

Aprire un collegamento seleziona la rotta o permette di scegliere fra le rotte autorizzate. L’inferenza parte con **Invia**. Un motore in standby può richiedere lo switch del nodo durante l’avvio del turno. Per i profili Codex e Antigravity il login del provider è separato dall’accesso personale al gateway. Se il tuo account non vede una rotta, apri **Modelli e account**. Per una prova nativa usa un tuo progetto con workspace locale autorizzato.

Per confrontare consumi e tempi, apri **Consumi** con lo stesso account. Nelle conversazioni puoi controllare la rotta effettiva e le misure disponibili per il turno. Per un collegamento preciso, `provider` identifica la fonte e il parametro facoltativo `model` usa l’ID esatto del catalogo. Quando lo stesso modello è disponibile su più account, scegli il profilo nel selettore.

## Client API Qwen

Sul servizio condiviso usa `https://inference.yed1z.ai/v1` come base OpenAI e `qwen38-uncensored-gufo` come modello per Qwen Dual Strix. È accettato anche l’alias `qwen`. La chiave personale già assegnata al client rimane valida. Il catalogo visibile a ciascun utente si legge con `GET /v1/models`. Un ID `mdl_…` permette di scegliere una rotta precisa se più account offrono lo stesso nome.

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
