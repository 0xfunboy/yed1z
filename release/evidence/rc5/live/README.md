# RC5 — prove del rollout e dell'audit del team

29 novembre 2026. Sorgente/runtime qualificato su `main` a `2b05ccf478c0b15fa9053823c8ba3dc453ea93ca`. I nuovi documenti e probe sono consegnati nei commit successivi senza modificare il runtime installato. Versione `1.0.0-rc.5`, digest `44adf1bd51bb26e6a778a370bfbe3218b8aaf046f64f34354e2c66e6b169a2fd`.

| File | Confine della prova |
|---|---|
| `deploy-preview.json`, `deploy-team.json` | Cutover, versione, record canonici preservati; percorsi del backup privato omessi. |
| `public.json` | Health e byte pubblici, tre generazioni reali con marker atteso. |
| `account-generations.json` | Cataloghi e chat su profili nativi già autenticati; secondo Codex senza login esplicito. |
| `model-capabilities.json`, `gemrouter-chat-recheck.json` | Chat/tool GemRouter distinti, secondo tentativo chat scaduto; echo-tool GLM riuscito. |
| `ssh-runners.json` | 19 proprietà per nodo in workspace temporanei reali, journal precedenti conservati. |
| `vsix-installed.json` | Installazione nel VS Code Server del coordinator, confronto payload, precedente versione conservata. |
| `hardware-browser-rc5.json` | Dashboard pubblica RC5 in Chromium, valori e provenienza, ultimo campione. RPM Strix stimati da curva; NVMe/SCLK misurati. |
| `product-browser.json` | Audit UI reale aggregato senza testo delle conversazioni: tooltip/menu, picker, account, manuale. Tutte le mutazioni bloccate nel browser di audit. |
| `team-release-live.json` | Primo canary Qwen: candidato A distribuito, candidato B fallito per piano non valido. |
| `team-release-live-repeat.json` | Unica ripetizione: due candidati verificati, viewer, deploy, alterazione e rollback attestato. |
| `team-release-live-summary.json` | Riepilogo di **1 verticale completa su 2**, condizioni e limiti. |
| `agent-limits.json`, `agent-dispatch.json` | Fixture senza inferenza esterna: parser/API, ruoli, limiti e scheduling reale con modello simulato. |
| `archive-limit.json`, `readiness-independence.json` | Fixture che riproducono difetti ancora aperti. |

Non sommare i conteggi a quelli della suite di 588 test. Le missioni A/B del canary sono sequenziali; non sono un collaudo di 128 agenti. Le prove dell'audit sono ripetibili mediante [qa/audit-rc5](../../../../qa/audit-rc5/README.md); la verticale reale tramite `scripts/canary-team-release.ts` secondo il [rollout](../../../../docs/ROLLOUT-RC5.md).

Le osservazioni originali identificano il commit allora analizzato. Le nuove esecuzioni dei probe registrano separatamente baseline, HEAD corrente e presenza di modifiche tracciate. I report non includono credenziali, profili OAuth, stato operativo completo o testi delle conversazioni del team.
