# Audit provider RC6 — prove reali dopo rollout

Data:29 novembre2026. Probe API/native eseguiti dal coordinator, usando l'identità esistente funboy. Nessun login nuovo, nessun segreto nei report, nessuna modifica a modelli locali/lifecycle o ai progetti esistenti. Le sole conversazioni create dal collaudo sono state eliminate dopo aver salvato gli esiti. Discovery aggiorna cataloghi; i probe aggiornano la propria evidenza di connessione.

## Identità

- Primo runtime RC6: `c5564b0d86f6e696dff0d2c4c340f9ca4ee90301e4a615a6e5d88d983b7c6c34`: cataloghi, native, policy e prove GemRouter iniziali.
- Secondo runtime RC6: `ac603b36d624ad29c152e009d413df55f1034a5dd00b5c5f92226d08f5d089fd`: unico retry esplicito della chat GemRouter. Il principale ha verificato che server/bridge siano identici fra i due runtime; cambia il client/manuale.
- Entrambi attestano `/health` versione1.0.0-rc.6; gli script rifiutano una digest diversa prima degli invii.

## Esiti reali

| Fonte/profilo | Catalogo | Inferenza/prova | Limiti |
|---|---|---|---|
| Antigravity Principale | HTTP200,5 modelli,Hydrogen presente | Chat Hydrogen pinned succeeded; risposta attesa riconosciuta | Profilo personale,nessuna orchestrazione/delega/rotazione |
| Antigravity Account2 | HTTP200,5 modelli,Hydrogen presente | Chat Hydrogen pinned succeeded; risposta attesa riconosciuta | Stessa policy personale |
| Antigravity Account3 | HTTP200,5 modelli,Hydrogen presente | Chat Hydrogen pinned succeeded; risposta attesa riconosciuta | Stessa policy personale |
| Codex Principale | HTTP200,4 modelli | Chat pinned gpt-5.6-sol succeeded; risposta attesa riconosciuta | Prova della sessione esistente,non di un nuovo consenso |
| Codex SN | Non invocato | Non eseguita | Profilo unknown e nessuna identità autenticata precedentemente; richiede login interattivo del titolare |
| GemRouter Hydrogen | HTTP200,4 modelli nel catalogo | Prima chat:high demand upstream; unico retry:stesso esito | Nessuna generazione verificata in questo collaudo |
| GemRouter Hydrogen tool | Catalogo presente | Prova echo rifiutata HTTP400 upstream (502 `CONNECTION_TEST` dal coordinator) | Tool non verificati; non rieseguiti dopo rifiuto esplicito |

Le chat native hanno `write=false`, `commands=false`, `deploy=false`, una sola rotta/account fissata e nessuna alternativa. Il controllo del testo è quello dello script QA ereditato: verifica che la parola attesa sia presente,non certifica la forma esatta dell'intera risposta. Lo stato `succeeded` è quello osservato nel run reale.

`production-account-gates.json` contiene esiti per profilo,ID del run,percorso selezionato,permessi e cleanup. L'uguaglianza completa dei record progetto prima/dopo è vera. Non vengono alterate le pool o le preferenze storiche dei progetti.

## Policy e isolamento

`provider-policy-live.json` registra una seconda chat personale e una missione richiesta dalla stessa identità e stessa rotta Hydrogen in una conversazione temporanea su un progetto già configurato:

- chat personale succeeded;
- missione failed per policy di orchestrazione, **0 chiamate modello**, nessun permesso mutante;
- i tre account mantengono interactive=true,orchestrate/delegate/rotate=false e nessun accessIssue;
- configurazione dei progetti invariata e conversazioni temporanee rimosse.

La prova live non simula due persone condividendo la medesima identità. La negazione delle deleghe a un secondo operatore, dei grant storici, della rotazione e delle auto-dichiarazioni Enterprise è verificata con fixture SQLite/HTTP distinta.

Durante una chat personale reale sono stati osservati due processi con namespace mount/rete diversi dall'host,mount della credenziale e del workspace in sola lettura e checkout `/home/funboy/Gateway` invisibile. Il primo osservatore cercava `/runtime/node` in tutti gli argomenti e includeva anche un candidato launcher esterno; la sua aggregazione `allIsolated=false` non è una misura valida dei soli runtime. Il raw è conservato,senza correggere il passato. `native-isolation-analysis.json` distingue i due processi effettivamente osservati nel namespace privato dal candidato non classificato; il matcher futuro è stato corretto a `argv[0]` esatto. Non si deduce il ruolo preciso dei processi da dati non salvati.

La fixture `antigravity-text` eseguita su questo host completa inoltre una scrittura negativa reale (`EROFS`),verifica invisibilità del file host e isolamento del loopback,senza profili o credenziali reali. Suite policy+namespace+read-only: **12/12 passati,0 skip**, log `provider-isolation-fixtures.log`. Prove fixture e live restano separate; non è un test avversariale del binario ufficiale con tutte le possibili regole auto-allow.

## Readiness GemRouter

La prima chat fallisce per saturazione esplicitamente riportata dal servizio,non per credenziale invalida. Il successivo probe tool400 aggiorna il solo controllo tool. L'unico retry chat avviene dopo il secondo rollout e aggiorna soltanto la prova chat: la prova tool conserva lo stesso timestamp `2026-11-29T19:10:22.726Z`. Account ancora `ready`,nessun `accessIssue`,nessuna rotazione o fallback.

Le prove di raggiungibilità/identità/metriche precedentemente verificate conservano le proprie date storiche; **non sono nuove prove positive di generazione**. `gemrouter-chat-retry.json` contiene before/after completo dei controlli e dichiara i due artefatti. La regressione positiva chat200 poi tool400 che preserva chat è coperta dalla fixture RC6; questa sessione reale non ha ricevuto chat200 da Hydrogen via GemRouter.

## Limiti aperti

1. Codex SN richiede autentica identità; non è stato avviato un login sostitutivo.
2. GemRouter Hydrogen attualmente saturo e prova tool rifiutata: rendere disponibili capacità non osservate sarebbe una falsa dichiarazione. Nessuna conclusione che l'intero GemRouter sia guasto; altri modelli non sono stati generati in questa matrice.
3. Nessuna nuova misura delle quote effettive native o certificazione contrattuale dei piani. Le limitazioni Antigravity sono quelle conservatrici della RC6 documentata.
4. Qwen,GLM,contesaGPU e il canary a due writer sono gestiti dal principale e dall'agente team,non sommati a queste prove.
5. Nessun rinnovo OAuth,pagamento,revoca o modifica delle credenziali esistenti.

Script ripetibili: `live-provider.py`, `model-gates.py`, `provider-policy-live.py`, `gemrouter-chat-retry.py`. Prima di una nuova esecuzione impostare deliberatamente la digest del candidato da provare; non rimuovere il controllo d'identità.
