# yed1z Control Room 1.0.0-rc.5

Il monorepo aggiornato e i bundle sono inclusi in questa confezione. La base
è la RC4 fornita dal team. **RC5 installata sul servizio pubblico il 29 novembre 2026 alle 17:33 Europe/Rome**, con runner e VSIX allineati.

- [Rollout effettivo: link, identità, prove e rollback](docs/ROLLOUT-RC5.md)
- [Audit live del prodotto: difetti riprodotti, requisiti e piano](docs/AUDIT-PRODOTTO-RC5-LIVE.md)
- [Squadre dinamiche: limiti attuali e percorso verso 128 task](docs/RC5-AUDIT-AGENTI.md)

- [Handoff completo: installazione, upgrade, rollback e gate sul cluster](docs/HANDOFF-RC5.md)
- [Audit: requisiti originali, problemi corretti e lavoro ancora aperto](docs/AUDIT-RC5.md)
- [Verifiche eseguite e limiti](docs/VERIFICA-RC5.md)
- [Alberatura e confini del codice](docs/ARCHITETTURA-RC5.md)
- [Manifest, Git e contenuto della confezione](release/README.md)

La [replica del team sul checkout integrato](docs/VERIFICA-RC5.md#replica-sul-coordinator-del-team--29-novembre-2026) riporta 588/588 test, il confronto dei bundle, il canary sul backup reale e la prova nel workbench Microsoft.

Risultati all’origine del pacchetto: **587 test passati, 0 fallimenti, 1 skip dichiarato**;
**42 scenari Chromium passati**; **227 invarianti di upgrade/restore**.
Le prove live ricevute con la RC4 mantengono versione e condizioni originali.

Il precedente handoff 0.4 è conservato in
[docs/HANDOFF-0.4.md](docs/HANDOFF-0.4.md). L'handoff RC4 allegato dal team è in
[docs/HANDOFF-RC4-ALLEGATO.md](docs/HANDOFF-RC4-ALLEGATO.md).
