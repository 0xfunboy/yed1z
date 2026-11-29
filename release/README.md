# Confezione Control Room 1.0.0-rc.5

Il [manifest del pacchetto ricevuto](manifest.json) conserva la revisione originale. La [ricevuta del build del team](evidence/rc5/main.json) identifica il commit integrato su main e il VSIX ricompilato. La tabella seguente descrive la distribuzione ZIP completa.

Lo ZIP contiene l'intera codebase aggiornata dalla RC4 ricevuta, i bundle
standalone, l'estensione VS Code, documentazione e prove. Non contiene
`node_modules`, stato operativo, nuovi profili di login o screenshot di QA.

| Percorso | Contenuto |
|---|---|
| `release/manifest.json` | Versione, revisione locale, base ricevuta, identità runtime, hash del VSIX e gate. |
| `release/SHA256SUMS` | Hash dei file della confezione, esclusa la lista stessa. |
| `dist/build.json` | Identità dei componenti e asset del runtime, verificata dal servizio. |
| `dist/` | Coordinator, CLI, runner, bridge, worker TypeScript, Web e compatibilità nativa. |
| `artifacts/yed1z-control-room-1.0.0-rc.5.vsix` | Estensione con ID invariato `funboy.haloforge`. |
| `release/source.bundle` | Storia locale autonoma: import della RC4 ricevuta e commit RC5. Non è la storia remota completa. |
| `release/changes-from-rc4.patch` | Differenza dal commit di import locale, inclusi i bundle distribuiti. |
| `release/history/rc4/` | Manifest, checksum, README e bundle incrementale originali ricevuti. |
| `release/changes-from-main.patch` | Patch storica presente nella RC4; non rappresenta le modifiche RC5. |
| `release/evidence/rc5/` | Risultati consolidati della sessione RC5 e inventari della base. |
| `release/evidence/rc5-*.txt`, `rc5-upgrade-from-rc4.json` | Prove mirate di orchestrazione, workspace e migrazione RC5. |
| Altri file in `release/evidence/`, `qa/` e `docs/evidence/` | Evidenze ricevute, conservate con la rispettiva versione. |

## Verifica

```bash
sha256sum -c release/SHA256SUMS
git clone release/source.bundle /percorso/nuovo-checkout-rc5
```

Il bundle RC5 è clonabile senza possedere la storia remota. Il commit iniziale
è un import locale del sorgente ricevuto, identificato nel manifest; non viene
attribuito alla linea `main` del repository del team. Le evidenze ignorate da Git
e il VSIX sono nello ZIP, quindi una clone del bundle da sola non li riproduce.

Il bundle originale RC4 è incrementale e richiede invece il suo commit di base,
indicato nel manifest storico. Non è stata recuperata o ridistribuita la storia
remota precedente che il team aveva escluso dalla confezione.

Per integrare nel clone del team, esaminare la patch o importare e selezionare
i commit RC5 successivi all'import. Non unire implicitamente due radici Git
come se condividessero la stessa storia.

Il servizio espone versione e `artifactDigest` in `GET /health`, oltre all'header
`X-Yed1z-Artifact`. Il manifest identifica il candidato confezionato. Nessun
servizio di produzione era stato aggiornato nella sessione di confezionamento originale. Il successivo [rollout sul team](../docs/ROLLOUT-RC5.md) ha installato la RC5 su dominio pubblico, runner e VS Code Server. Le [prove live e fixture dell'audit](evidence/rc5/live/) sono aggiunte alle evidenze ricevute, con attribuzione separata.

Per ricostruzione, canary e restore usare [HANDOFF-RC5](../docs/HANDOFF-RC5.md).
Per il dettaglio delle prove usare [VERIFICA-RC5](../docs/VERIFICA-RC5.md).
