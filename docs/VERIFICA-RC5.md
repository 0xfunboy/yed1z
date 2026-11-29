# RC5 · Verifiche eseguite e prove ancora aperte

Data: **29 novembre 2026**. Ambiente locale Linux, Node **24.22.3**, npm
**11.19.1**. La baseline è l'archivio RC4 ricevuto; la revisione e gli hash
distribuiti sono in [manifest](../release/manifest.json).

## Esito consolidato

| Gate | Risultato | Evidenza |
|---|---|---|
| Baseline `npm run check` | 543 passati, 0 fallimenti, 1 skip; typecheck/build riusciti | `release/evidence/rc5/baseline-check.log` |
| RC5 `npm run check` | **587 passati, 0 fallimenti, 1 skip**, su 588 casi; typecheck/build riusciti | `release/evidence/rc5/check.log` |
| Architettura | 168 moduli, 538 dipendenze runtime, **0 cicli / 0 violazioni** | `release/evidence/rc5/architecture.json` |
| Bundle standalone | Smoke riuscito: CLI, avvio via symlink, setup conservativo, HTTP/CSP/asset, cookie, autorizzazioni, workspace e shutdown | `release/evidence/rc5/smoke.log` |
| VSIX | Packaging riuscito, versione 1.0.0-rc.5, 24 file | `release/evidence/rc5/vsix.log` |
| Browser reale | **42/42** in Chromium **158.0.8127.0**; 0 errori client, 0 richieste fallite, 0 chiamate modello | `release/evidence/rc5/browser.json` |
| Accessibilità automatica | Axe **4.14.1**, 22 combinazioni vista/tema, **0 violazioni rilevate** | `release/evidence/rc5/browser.accessibility.json` |
| UI/client/host mirati | **112/112** | `release/evidence/rc5/ui-tests.txt` |
| Routing/carico/residenza/crediti | **62/62**; dieci scenari nuovi | `release/evidence/rc5/routing-tests.txt` |
| Confini HTTP | **8/8**, compreso consumo dell'ultimo credito | `release/evidence/rc5/http-tests.log` |
| Orchestrazione/controllo/native authority | **20/20** e sei integrazioni selezionate | `release/evidence/rc5-orchestration-tests.txt`, `rc5-orchestration-integration.txt` |
| Workspace/patch/diagnostica | **39/39** | `release/evidence/rc5-workspace-read-tests.txt` |
| Aggiornamento e restore | **227 invarianti passate** da RC4 originale, restart RC5 e ripristino RC4 | `release/evidence/rc5-upgrade-from-rc4.json` |

Le selezioni mirate si sovrappongono alla suite: non sommare queste righe.
L'incremento complessivo è di **44 casi**, da 544 a 588.

### Lo skip

Il test «Antigravity text namespace hides the project, protects the working
directory and isolates host loopback» rileva che i namespace necessari non sono
disponibili nell'host. La prova di isolamento OS **non è stata eseguita** e non
ha effettuato fallback non isolato. Lo stesso prerequisito manca nella baseline.
Le prove di policy che negano le capacità non garantite restano eseguite.

## Riproduzioni negative sulla baseline

| Area | Esito della prova RC4 | Log |
|---|---|---|
| Router | 8 failure intenzionali, 2 controlli positivi | `release/evidence/rc5/routing-baseline.txt` |
| HTTP | 7 failure intenzionali | `release/evidence/rc5/http-baseline.log` |
| Orchestrazione | 4 failure intenzionali | `release/evidence/rc5-orchestration-baseline.txt` |
| Lettura workspace | 2 failure intenzionali, 1 controllo positivo | `release/evidence/rc5-workspace-read-baseline.txt` |
| UI | 6 failure iniziali; settima riproduzione separata per artefatto dopo logout | `release/evidence/rc5/ui-baseline.txt`, `ui-artifact-baseline.txt` |

Queste **28 failure di scenari** documentano difetti riprodotti; non sono
fallimenti della RC5. Le varianti del budget di routing e i due tipi di
credenziale SSE possono condividere una causa. La baseline ha ricevuto solo
file di prova e dipendenze per eseguirli; il prodotto è stato corretto nella
directory del candidato. Il build baseline ha ricostruito i bundle: l'inventario
dell'archivio originale resta la fonte per i byte ricevuti.

## Browser, editor e asset

La QA usa un processo Chromium reale e il servizio locale di prova. I controlli
aggiunti comprendono ritorno a uno storico espanso e riallineamento dopo
riconnessione SSE. Sono stati osservati anche chat desktop scura, chat/agenti
mobile chiari, picker, wizard e cluster. Gli screenshot sono materiale interno
di ispezione, non parte della confezione.

Gli asset verificati in Chromium coincidono con quelli distribuiti:

```text
app.js     db7b29142e1d34c29894c771f80f25f68062cfdad61fc0398eff9a1ad231e75a
style.css  201561d52aafe405333f3973429da4a3a54a7b7855db9ff7cb556aa2adc4452b
index.html 8c0b4abc2e6d087a579c14fb7b3efc81df7a44d6ca0ebf9daafc71f077b25465
```

Le prove dell'host VS Code caricano il bundle con API dell'editor simulate.
**Non è stata eseguita una nuova sessione del workbench Microsoft o Remote SSH**.
Le ricevute RC4 di editor reale restano storiche. Axe riporta anche controlli
incompleti/manuali: zero violazioni automatiche non certifica conformità WCAG
completa né sostituisce una prova con lettore di schermo.

Il browser usato per QA è esterno alle dipendenze del prodotto. Nessun pacchetto
Chromium/Playwright/axe è stato aggiunto al runtime o incluso nello ZIP.

## Persistenza

Il gate usa i moduli della baseline per creare lo stato RC4, poi apre con RC5,
modifica, riavvia e ripristina la copia precedente. Verifica utenti, chiavi,
sessioni, credenziali cifrate, profili, conversazioni, checkpoint, allegati,
memorie, revisioni, indice, quote, distinte RC e picker con CAS.

Il restore è confrontato byte per byte con il backup offline e aperto usando
nuovamente RC4. Nessuna quota viene ricreata per un invio dall'esito incerto.
Dettagli in [RC5-MIGRATION](RC5-MIGRATION.md). Le quote, i profili OAuth e i
metadati Git della fixture sono sintetici; non è un collaudo dei provider.

## Ripetere i gate locali

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
node scripts/check-architecture.ts /percorso/report-architecture.json
node scripts/verify-upgrade.ts --baseline /percorso/RC4-originale --output /percorso/upgrade-rc4.json
```

Le istruzioni per Chromium sono in [RC5-UX](RC5-UX.md). La baseline deve essere
una copia distinta della versione ricevuta. Non usare lo stato di produzione
come fixture di upgrade e non ricostruire asset direttamente nel checkout live.

## Cosa non è stato ripetuto qui

- Login, generazione e rotazione con account Codex/Antigravity/GemRouter reali.
- Inferenza e switching dei due Strix, CUDA, porte legacy o tunnel Cloudflare.
- Prestazioni e qualità sui workflow completi AIR3, Polar ed Eliza.
- Esclusività globale degli ingressi fisici, eviction autonoma in produzione,
  riconciliazione dopo una vera perdita di tunnel o ritorno di un vecchio controller.
- Due RC lavorate contemporaneamente fino a rilascio su un modulo condiviso.
- Deploy e rollback del servizio del team o delle sue applicazioni.
- Workbench VS Code nativo, Remote SSH e valutazione umana completa di accessibilità.
- Una run della nuova workflow sul servizio GitHub.

Le evidenze live già incluse nella RC4 sono preservate con la loro provenienza.
Non vengono usate per dichiarare riusciti questi gate sulla RC5. Il collaudo
operativo è descritto in [HANDOFF-RC5](HANDOFF-RC5.md).


## Replica sul coordinator del team · 29 novembre 2026

Il team ha applicato i quattro commit del bundle fino a `e292a4234f04daa86fd76e644a804839ceb38011` sulla storia di `main` a partire da `136e7d9893ea0cee9c8d2401174c992cee46fa59`. Lo ZIP ricevuto aveva SHA-256 `4b18ec6e3822e1c58ba4c5e76d5b1d142d45ccf149659046ef206cf5b98e2292`; tutti i 553 file elencati in `release/SHA256SUMS` hanno superato la verifica.

| Prova ripetuta sul checkout integrato | Esito osservato |
|---|---|
| Due build Linux, Node 24.18.0 e 24.22.3 | Per entrambe: controlli di architettura e tipi, 588/588 test, zero skip, build, avvio standalone e packaging. Con Node 24.22.3 anche `dist/build.json` coincide byte per byte con il manifest ricevuto. |
| Identità del runtime | Tutti i 35 file elencati in `dist/build.json` sono identici a quelli dello ZIP. Il runtime restituisce `44adf1bd51bb26e6a778a370bfbe3218b8aaf046f64f34354e2c66e6b169a2fd`. |
| Web | 42/42 scenari in Chromium 158.0.8127.0. Nessun errore client o di rete. Axe 4.14.1 ha esaminato 22 combinazioni vista/tema senza violazioni automatiche. I dati di questa prova sono sintetici. |
| VS Code | I 24 file interni del VSIX ricompilato coincidono con quelli del pacchetto ricevuto. Il workbench Microsoft VS Code Server 1.146.0 ha caricato il VSIX e superato 10 scenari con un pannello di 290 px. |
| Migrazione e rollback su fixture | 227 invarianti da RC4 a RC5, riapertura e ripristino RC4. |
| Copia del backup reale del team | Login, controllo SQLite e confronto di record e file privati superati dopo upgrade, riapertura e restore offline. Conservati 2 utenti, 13 account, 2 progetti, 3 conversazioni, 35 run, 72 evidenze e 14 artefatti. |

Il canary sul backup ha operato con rete e filesystem isolati. Per il rollout sui nodi, i bridge Strix e CUDA hanno già i byte della RC5. I runner SSH dei due host richiedono il nuovo bundle per applicare le correzioni alle letture e ai worktree remoti. [Procedura di aggiornamento e rollback](HANDOFF-RC5.md)
