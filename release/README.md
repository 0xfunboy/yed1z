# Confezione Control Room 1.0.0-rc.6

Questa release parte dall'archivio RC5 `main-b479a3c` fornito dal team. Il
[manifest](manifest.json) identifica la nuova revisione locale, il digest dei
bundle e le verifiche. Non attribuisce i collaudi live RC5 alla RC6.

Lo ZIP contiene sorgenti, bundle standalone, VSIX, documentazione, evidenze,
patch e storia Git locale clonabile. Non contiene `node_modules`, database
operativi, profili di login o credenziali. La dashboard hardware principale
è confrontata byte per byte con la base ricevuta.

| Percorso | Contenuto |
|---|---|
| `release/manifest.json` | Versione, commit locale, base ricevuta, runtime, VSIX e gate. |
| `release/SHA256SUMS` | Hash di tutti i file confezionati, esclusa la lista stessa. |
| `dist/build.json` | Identità degli entrypoint e degli asset distribuiti. |
| `dist/` | Coordinator, CLI, runner, bridge e client Web pronti all'avvio. |
| `artifacts/yed1z-control-room-1.0.0-rc.6.vsix` | Estensione, con ID invariato `funboy.haloforge`. |
| `release/source.bundle` | Import locale della RC5 fornita e commit RC6; non è la storia remota completa. |
| `release/changes-from-rc5.patch` | Differenza applicabile alla base ricevuta, inclusi i bundle aggiornati. |
| `release/evidence/rc6/` | Gate finali, migrazione, browser, prestazioni fixture e screenshot selezionati. |
| `release/history/rc5/` | Manifest, checksum, README e bundle originali RC5, conservati prima dell'aggiornamento. |
| `release/evidence/rc5/`, `qa/`, `docs/evidence/` | Prove storiche ricevute, con attribuzione e data originali. |
| `release/history/rc4/`, patch precedenti | Provenienza storica già inclusa nell'archivio del team. |

## Verifica e integrazione

```bash
sha256sum -c release/SHA256SUMS
git clone release/source.bundle /percorso/nuovo-checkout-rc6
```

Il bundle è autonomo; il suo commit iniziale importa l'archivio ricevuto e non
pretende di ricostruire la storia privata del team. Le evidenze ignorate da Git
e i VSIX sono nello ZIP: una clone del bundle da sola non li contiene.

Per integrare nel repository del team, esaminare la patch oppure importare e
selezionare i commit successivi alla base locale. Non unire implicitamente le
due radici Git. Conservare prima le modifiche locali e verificare eventuali
avanzamenti del ramo remoto rispetto a `b479a3c`.

`GET /health` e l'header `X-Yed1z-Artifact` devono corrispondere al manifest
quando il team avvia questa release. Non è stato effettuato un deployment
sulla vostra infrastruttura durante la confezione RC6. Il candidato ha superato
i gate locali indicati nel [rapporto](../docs/VERIFICA-RC6.md); la promozione in
produzione richiede i canary dell'[handoff](../docs/HANDOFF-RC6.md).

Gli screenshot rappresentano dati sintetici: documentano la UI e non mostrano
inferenze reali o attività effettuate sul cluster.
