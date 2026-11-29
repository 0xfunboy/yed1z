# yed1z Control Room 1.0.0-rc.6 — handoff del team

**Aggiornamento più recente: server/workspace, 29 novembre 2026 alle 23:16.**
[Percorso utente, identità installata e prove](docs/ROLLOUT-WORKSPACE-SSH.md):
672 test, 50 scenari Chromium, 15 nel VS Code reale e 10 sul sito pubblico.
Runtime `1d5dda1bc6f8c99de722cc6b7312e027386a4c1ec9f492b540e109cdac56fa3c`.
Configurazione accessibile anche senza Git; contesto editor distinto dall’esecuzione.
Le sezioni seguenti conservano il collaudo iniziale RC6 precedente a questo incremento.

**Installazione iniziale collaudata il 29 novembre 2026** su [yed1z.ai](https://yed1z.ai/)
e [Control Room](https://yed1z.ai/control). Il checkout resta `/home/funboy/Gateway`,
ramo `main`, repository `0xfunboy/yed1z`. Il servizio usa un runtime immutabile
separato dal checkout, con backup precedente conservato.

- [Link per provarla, installazione effettiva, prove e rollback](docs/ROLLOUT-RC6.md)
- [Audit del team, correzioni e matrice P1–P9](docs/AUDIT-RC6-TEAM.md)
- [Squadre configurabili, delega, mailbox, writer e integrazione](docs/RC6-ORCHESTRATION.md)
- [Regole di accesso ai provider](docs/RC6-PROVIDERS.md)
- [Indice completo della documentazione](docs/README.md)
- [Manuale interattivo: 35 capitoli IT/EN](https://yed1z.ai/control#view=manual)
- [Manifest della consegna](release/manifest.json) e [contenuto dell'archivio](release/README.md)

**653/653 test**, build, smoke standalone e VSIX passati. Chromium **43/43**,
scenari aggiuntivi UI **10/10**, workbench Microsoft VS Code **12/12**, browser
pubblico **9/9**. Migrazione sintetica: **227 invarianti**. Copia del backup reale:
apertura, aggiornamento, riavvio e restore verificati. Le categorie sono distinte.

Due writer Qwen reali hanno integrato il codice in un candidato comune, letto dal
revisore e verificato da un oracle eseguibile. Una verticale separata ha provato
deploy e rollback con digest su un target temporaneo. Due richieste pubbliche
concorrenti hanno verificato la coda, senza falsa quarantena o perdita del posto.
Qwen, GLM e alias GLM abliterato hanno risposto sull'API pubblica.

Digest del runtime iniziale, sostituito dall’incremento server/workspace:

```text
33fe6e9177acf0ae5852c1d794b61055cfe998af0c6c96c311d6269613f9828d
```

Il VSIX finale è `artifacts/yed1z-control-room-1.0.0-rc.6.vsix`, già installato
nell'host SSH dell'utente. **Ricaricare le finestre VS Code aperte**. ID invariato:
`funboy.haloforge`.

GemRouter Hydrogen è a catalogo ma non qualificato per i tool e ha restituito
sovraccarico nelle prove chat. I tre profili Antigravity funzionano come chat
personali fissate; il pacchetto li esclude da missioni e rotazione. Codex
principale funziona; un altro profilo necessita del login del titolare.

128 è il limite dei **task logici**, non una misura di 128 inferenze simultanee.
Writer paralleli SSH, dominio esclusivo di tutti gli ingressi GPU, ricette delle
applicazioni reali, notifiche esterne e app mobile rimangono incrementi dichiarati
nell'audit. Non sono presentati come completati dalle fixture.

Le istruzioni e i risultati della confezione ricevuta rimangono in
[HANDOFF-RC6](docs/HANDOFF-RC6.md), [VERIFICA-RC6](docs/VERIFICA-RC6.md) e
`release/history/rc6-input/`. Le evidenze nuove sono in `release/evidence/rc6-team/`.
