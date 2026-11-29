# yed1z Control Room 1.0.0-rc.6

Monorepo, bundle standalone e VSIX sono inclusi in questa confezione. La base
è la RC5 `main-b479a3c` fornita dal team. La RC6 ha superato i gate locali;
non è stata distribuita sul cluster durante questa sessione.

- [Installazione, aggiornamento, canary e rollback](docs/HANDOFF-RC6.md)
- [Matrice dei requisiti e limiti](docs/REQUISITI-RC6.md)
- [Verifiche ripetibili e risultati](docs/VERIFICA-RC6.md)
- [Alberatura e confini del codice](docs/ARCHITETTURA-RC6.md)
- [Squadre, delega, budget e writer](docs/RC6-ORCHESTRATION.md)
- [Provider, Antigravity e riparazione accessi](docs/RC6-PROVIDERS.md)
- [Interfaccia e prove UX](docs/RC6-UX.md)
- [Manifest, Git e contenuto della confezione](release/README.md)

**626 test superati, 0 fallimenti, 1 skip namespace dichiarato; 43/43 controlli
Chromium; 227 controlli di upgrade/restore; 17/17 file della dashboard invariati.**

La certificazione sul vostro ambiente richiede i canary nell'handoff: account
reali, namespace, nodi, runner, VSCode e ricette di produzione. La revisione
riguarda la Control Room; la dashboard principale conserva byte e stile.

Il [rollout RC5](docs/ROLLOUT-RC5.md) e gli [audit ricevuti](docs/AUDIT-PRODOTTO-RC5-LIVE.md)
restano documentazione storica. Il vecchio handoff della radice è preservato in
`release/history/rc5/HANDOFF.md`.
