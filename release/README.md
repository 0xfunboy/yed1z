# Confezione Control Room 1.0.0-rc.4

Lo ZIP distribuito contiene il checkout di `main`, i bundle standalone, il VSIX, le prove redatte e i commit Git successivi al main di partenza. Il pacchetto di partenza della RC3 ha SHA-256 `6786ad49392a332d039bd629d50dcea8ec693c9b04f8d6304552d71f45447959`. La linea principale conserva anche la storia del Gateway usato dal team.

| Percorso nello ZIP | Uso |
|---|---|
| `release/manifest.json` | Commit del checkout, versione, identità runtime e digest del VSIX. |
| `release/SHA256SUMS` | Controllo di ogni file della confezione, esclusa la lista stessa. |
| `dist/build.json` | Identità ricalcolata all'avvio sui byte dei componenti, asset e dati di supporto. |
| `dist/native-http/` | Trasporto opzionale per il lifecycle Python già installato sulla 8090, con checksum per file nel manifest del runtime. |
| `release/source.bundle` | Bundle incrementale dal commit di base indicato nel manifest. Nel checkout esistente esegui `git fetch /percorso/release/source.bundle HEAD`. |
| `release/changes-from-main.patch` | Cambiamenti rispetto alla linea di produzione precedente, inclusi gli asset distribuiti. |
| `release/evidence/` | Risultati dei test, Chromium, accessibilità, editor, upgrade, cluster, rollout e rollback. |
| `qa/team-tasks/` | Corpus, oracoli e confronto limitato ai casi e alle rotte misurati. |
| `artifacts/yed1z-control-room-1.0.0-rc.4.vsix` | Estensione Web/Remote di VS Code, ID `funboy.haloforge`. |

Dalla directory estratta esegui `sha256sum -c release/SHA256SUMS`. Per verificare da fuori, confronta anche il digest dello ZIP con il file SHA256SUMS accanto alla consegna. Il servizio espone `artifactDigest` nel JSON di `GET /health` e nell'header `X-Yed1z-Artifact`.

Per ricostruire usa Node 24.15 o successiva della serie 24, poi `npm ci`, `npm run check`, `npm run smoke`, `npm run package:vsix`. In un checkout che serve traffico imposta `YED1Z_BUILD_DIR` a una directory di staging vuota. I binari del coordinator comprendono le dipendenze di runtime.

Vedi il [manuale di aggiornamento, recupero e accesso al team](../docs/CONSEGNA-RC4.md).
