> Copia storica della nota presente nell'input RC2. I file di evidenza citati qui
> non erano nello ZIP ricevuto. Non sono prove ripetute dalla revisione RC3.

# Consegna integrata nel Gateway, 28 novembre 2026

La versione è 1.0.0-rc.2. Il manifest dentro lo ZIP identifica il commit usato per costruire server, CLI, runner SSH, bridge, HUD, client Web e VSIX. La directory che contiene lo ZIP include un secondo SHA256SUMS per verificare l'archivio prima di estrarlo.

Dalla radice del pacchetto estratto:

    sha256sum --check release/SHA256SUMS

## Prove della revisione integrata

| File in `release/evidence/` | Cosa verifica |
|---|---|
| `check.txt`, `smoke.txt`, `vsix.txt` | Typecheck, suite completa, build, avvio dei bundle senza dipendenze e confezione dell'estensione. |
| `browser-smoke.json` | Chromium reale, dimensioni e hash degli asset, layout, tastiera, movimento ridotto e flussi della Control Room. |
| `upgrade.json`, `upgrade-gateway.json` | Creazione di dati sintetici in due basi RC1, aggiornamento e ripristino offline con verifica di accesso, progetti, memoria, allegati e profili. |
| `benchmark.json` | Tempi di servizio e di coda misurati localmente, con numerosità e condizioni. |
| `cluster-readonly.json`, `ssh-inventory.json` | Letture sul servizio preesistente, catalogo e negoziazione dei due runner installati. |
| `vscode-live.json`, `preview.json` | Installazione del VSIX e apertura del pannello nel workbench ufficiale. Chat HTTP sul simulatore dedicato e dossier persistente della preview. |
| `validation.json` | Indice delle verifiche eseguite e dei gate aperti. |

I risultati del candidato proposto con commit `6b3c0d7` sono storici. La prova della build integrata si trova nei file elencati sopra. Il pacchetto include una fotografia Git esportabile della revisione distribuita e di quella precedente all'integrazione, con il relativo diff sorgente.

## Riproduzione

Usare Node 24.15 o successivo della serie 24. In un checkout isolato:

    npm ci --ignore-scripts --no-audit --no-fund
    npm run check
    npm run smoke
    npm run package:vsix
    node scripts/benchmark-control-room.ts --output release/evidence/benchmark.json

Per separare la compilazione dai file letti da un servizio in esecuzione, impostare `YED1Z_BUILD_DIR` oppure scrivere il percorso in `.yed1z-build-dir` nella radice del checkout. Build, smoke, test Chromium e packaging VSIX usano quella directory. Un pacchetto estratto senza questa impostazione usa `dist/`, `vscode/` e `artifacts/` nella propria radice.

[Guida alla prova su questo Gateway](../docs/INTEGRAZIONE-GATEWAY-RC2.md) · [Verifiche browser](../docs/BROWSER-QA.md) · [Procedura di aggiornamento e rollback](../docs/HANDOFF-RC2.md)
