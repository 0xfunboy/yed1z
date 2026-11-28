# Confezione yed1z 1.0.0-rc.3

La base è `StrixHaloCluGateway-main_4.zip`, SHA-256
`902f28fb9f160a5fc9de5ee1b19c2bf9b579e47ab7c4b45775e3f7864e5565ac`.
Il manifest identifica commit candidato, build, ambiente e verifiche. Le
credenziali e lo stato dell'installazione non sono inclusi.

Dalla radice estratta:

```bash
sha256sum -c release/SHA256SUMS
```

## Materiali

| Percorso | Contenuto |
|---|---|
| `manifest.json` | Identità sorgenti, base, versione e risultati del candidato. |
| `SHA256SUMS` | Hash di tutti i file della confezione escluso il file checksum stesso. |
| `source.bundle` | Storia Git ricostruibile della base e dei commit RC3. |
| `changes-from-rc2.patch` | Diff completo dei file tracciati rispetto all'input, inclusi bundle. |
| `evidence/check.txt` | Typecheck, test completi e build definitivi. |
| `evidence/smoke.txt` | Avvio dei bundle isolati senza sorgenti/dependency runtime. |
| `evidence/vsix.txt` | Packaging dell'estensione RC3. |
| `evidence/browser-smoke.json` | Scenari Chromium con hash degli asset realmente esercitati. |
| `evidence/browser-smoke.accessibility.json` | Risultati axe e controlli incompleti da verificare manualmente. |
| `evidence/upgrade.json` | Upgrade/restart/rollback su stato sintetico creato dai moduli RC2 originali. |
| `evidence/benchmark.json` | Saluto HTTP locale e code controllate, con numerosità e condizioni. |
| `evidence/baseline-check.txt` | Risultato della suite sull'input prima delle modifiche, inclusi limiti host. |
| `evidence/routing-baseline-probes.txt`, `orchestration-baseline-probes.txt` | Difetti riprodotti sul codice originale; i fallimenti sono attesi. |
| `evidence/probes/` | Sorgenti delle riproduzioni, da copiare in `tests/` di un'estrazione originale. |
| `evidence/documentation-inventory.json` | Inventario e hash dei documenti ricevuti/aggiornati. |
| `evidence/validation.json` | Indice dei gate e limiti della verifica. |

Il pacchetto contiene l'unico VSIX RC3 in `artifacts/`; non include screenshot
interni di QA, `node_modules`, database, profili OAuth o chiavi private.

## Riprodurre

```bash
npm ci
npm run check
npm run smoke
npm run package:vsix
node scripts/verify-upgrade.ts --baseline /percorso/RC2-originale --output /percorso/upgrade.json
node scripts/benchmark-control-room.ts --output /percorso/benchmark.json
```

Per il browser seguire [BROWSER-QA](../docs/BROWSER-QA.md). Playwright, Chromium
e axe sono strumenti QA esterni; non diventano dipendenze runtime. Si può
separare la compilazione con `YED1Z_BUILD_DIR`; il pacchetto estratto usa i bundle
nella propria radice. Il gate Antigravity richiede le primitive Linux effettive:
un test saltato per prerequisiti non equivale a un isolamento verificato.

La [nota della confezione RC2](README-RC2-STORICO.md) è conservata come fonte
storica. Le evidenze live che citava non erano presenti nell'input e non sono
state ricreate o attribuite alla RC3.

[Audit](../docs/AUDIT-RC3.md) · [Verifica](../docs/VERIFICA-RC3.md) ·
[Aggiornamento e rollback](../docs/HANDOFF-RC3.md).
