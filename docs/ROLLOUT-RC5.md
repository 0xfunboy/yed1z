# RC5 installata sul servizio del team

Aggiornamento del **29 novembre 2026, ore 17:33 Europe/Rome**. Il rollout è stato autorizzato dal titolare e completato dopo il canary sulla copia dello stato reale, l'ambiente preview e i runner SSH. Questo documento aggiorna lo stato operativo; le prove contenute nello ZIP ricevuto rimangono attribuite alla loro sessione originale.

## Accesso e identità

| Ingresso | Uso |
|---|---|
| [yed1z.ai](https://yed1z.ai/) | Dashboard hardware, motori e telemetria API/harness. |
| [Control Room](https://yed1z.ai/control) | Progetti, chat, squadra, Journey e consegne. |
| [Modelli](https://yed1z.ai/control#view=models) | Catalogo e capacità delle rotte autorizzate. |
| [Manuale interattivo](https://yed1z.ai/control#view=manual) | Guide illustrate, account, workspace, Git e riferimento delle funzioni. |
| [Configurazione Copilot Chat](https://yed1z.ai/downloads/chatLanguageModels.json) | Preset pubblico; la credenziale personale si configura nell'editor. |
| [Health](https://yed1z.ai/health) | Versione e digest effettivamente serviti. |
| `https://inference.yed1z.ai/v1` | Base OpenAI compatibile per i client esistenti. |

Versione `1.0.0-rc.5`, sorgente integrato e collaudato su `main` a `2b05ccf478c0b15fa9053823c8ba3dc453ea93ca`. Il runtime è byte per byte identico al candidato RC5 qualificato. I commit successivi di audit e documentazione non modificano questo runtime.

```text
Runtime artifactDigest
44adf1bd51bb26e6a778a370bfbe3218b8aaf046f64f34354e2c66e6b169a2fd

Runner SHA-256
5f1597af195c6163f818843fba3b00214366c64dd0cfa2cc7d8cb8a31c532589

VSIX ricompilato e installato SHA-256
44090dd8db0bb90d027d293863523bd190fbf3c6ebaf1a5ed4113cc1163c3122
```

`release/manifest.json` identifica il pacchetto ricevuto, commit `e292a42…`; la [ricevuta di integrazione](../release/evidence/rc5/main.json) e le [prove live](../release/evidence/rc5/live/) identificano il checkout del team. Il manifest del build è identico usando Node 24.22.3; il servizio e i runner usano Node 24.18.0, anch'esso collaudato con 588 test riusciti.

Il processo autorevole resta `systemctl --user yed1z-control-room.service`, porte 8081 e 18561. Il runtime congelato è sotto `~/yed1z-lab/consegne/2026-11-29-control-room-rc5/runtime/<artifactDigest>/`. La directory operativa resta `~/.local/share/yed1z-control-room`; non sono state rigenerate chiavi, conversazioni o identità. La chiave personale di funboy resta nel file privato `~/.local/share/yed1z-ops/accesso-funboy/control-room.key`.

## Cosa è stato applicato

1. Verifica dell'assenza di richieste attive, operazioni incerte e risorse occupate prima del riavvio. Nessuna cancellazione forzata dei lavori del team.
2. Arresto breve del coordinator e backup offline completo di stato, configurazione, profili, master key e drop-in. Il backup privato del cutover è `~/.local/share/yed1z-private-backups/rc5-team-20261129T173312/`.
3. Installazione dei runner RC5 su Strix02 e CUDA in directory versionate. Configurazioni byte-identiche, identità fisiche e generazione 1 conservate; journal preesistenti conservati. Tutte le 21 ricevute Strix e le 17 CUDA precedenti sono rimaste identiche.
4. Applicazione dei soli percorsi runner/config nei target del coordinator e nuovo drop-in `zzzz-rc5-verified.conf`. I drop-in e il runtime RC4 rimangono disponibili per ripristino. I bridge già corrispondevano alla RC5 e non sono stati riavviati.
5. Avvio del candidato congelato, verifica di versione/digest, accesso con l'identità precedente e confronto esatto di **141 record canonici**: utenti, account, progetti, conversazioni, run, evidenze e artefatti.
6. Confronto dei byte pubblici di home, Control Room, JavaScript e download Copilot con i file qualificati. Entrambi i domini riportano il digest atteso.
7. Installazione del VSIX RC5 nel VS Code Server del coordinator. I 21 file di payload installati corrispondono al VSIX; metadati aggiunti dall'editor nel package sono trattati separatamente. La precedente RC4 è conservata. Le finestre già aperte richiedono **Developer: Reload Window**. Questo non installa automaticamente l'estensione sui computer dei colleghi.

La preview sulla porta 18095 è stata aggiornata prima del servizio del team con stato separato. L'eventuale laboratorio 18093 non identifica la produzione pubblica.

## Verifiche e limiti

Le prove sono divise in [locale qualificato](VERIFICA-RC5.md), [runner SSH reali](../release/evidence/rc5/live/ssh-runners.json), [ingressi pubblici](../release/evidence/rc5/live/public.json), [account reali](../release/evidence/rc5/live/account-generations.json) e [audit di prodotto](AUDIT-PRODOTTO-RC5-LIVE.md). Le categorie non vengono sommate in un unico numero di test.

Sono riuscite le risposte pubbliche di `qwen38-uncensored-gufo`, `glm-5.3-flash` e `glm-5.3-flash-abliterated`. Sono riuscite quattro chat native: Hydrogen su tre profili Antigravity già autenticati e Codex sul profilo principale. L'altro profilo Codex richiede il login del titolare. Il catalogo GemRouter include Hydrogen; chat e strumenti hanno esiti distinti nel report live. Una disponibilità di catalogo non certifica una consegna con tool.

I test runner hanno verificato 19 proprietà per nodo, fra cui scrittura reale in workspace temporaneo, digest UTF-8, hardlink rifiutato, revoca dopo approvazione, ricevuta dopo nuova connessione, quarantena e riconciliazione. Il processo interrotto era esclusivamente il runner canary identificato. Non sono stati cambiati i motori attivi né fermate GPU per questa prova.

La dashboard pubblica RC5 è stata riaperta in Chromium dopo il rollout: RPM, NVMe, SCLK, RTT USB4/LAN e ultimo campione sono visibili, senza errori JavaScript. Gli RPM Strix derivano dalla curva termica storica indicata nel tooltip; NVMe e SCLK sono misure. [Prova con provenienza](../release/evidence/rc5/live/hardware-browser-rc5.json).

Il collaudo precedente del client comprende 42 scenari Chromium, 22 viste axe senza violazioni rilevate e 10 scenari nel workbench Microsoft 1.146 a pannello stretto. L'audit live aggiunge controlli su dati e account reali e trova difetti che quelle suite non coprivano. Remote SSH desktop e lettore di schermo non sono certificati da una prova Web.

## Come verificare dal proprio client

```bash
curl --fail --silent https://yed1z.ai/health
curl --fail --silent https://inference.yed1z.ai/health
```

Controllare versione e digest sopra. Aprire la dashboard, poi Control Room con l'identità personale. Scegliere progetto, modello e una breve chat. Il picker riunisce gli account dello stesso modello; l'account effettivo e gli strumenti sono nel dettaglio del run. Per verificare una consegna scegliere una missione con workspace, permessi e ricette di test configurati: il solo testo «ho creato» non costituisce un artefatto.

Per ripetere la verticale isolata sul cluster, con consumo di quota/inferenza autorizzato:

```bash
node scripts/canary-team-release.ts \
  --model qwen38-uncensored-gufo \
  --url http://127.0.0.1:8081/v1 \
  --token-file "$HOME/.local/share/yed1z-ops/accesso-funboy/control-room.key" \
  --output /tmp/yed1z-team-release.json
```

Usare Node 24.15 o successivo della serie 24. Lo script crea stato, due operatori, viewer, repository e target HTTP temporanei; non modifica i progetti del team. Le missioni A e B sono sequenziali. Conservare anche report falliti: un secondo tentativo riuscito non annulla il primo.

## Rollback operativo

Non cancellare journal o ripristinare ricevute vecchie per aggirare una quarantena. Prima di un rollback fermare le nuove ammissioni, attendere o riconciliare gli effetti remoti e conservare lo stato RC5 corrente.

Arrestare il servizio. Il drop-in RC5 seleziona il runtime nuovo; rimuoverlo dal percorso attivo e ripristinare i drop-in/configurazione del backup riporta alla selezione RC4 precedente. Per un ripristino completo usare il backup coerente di stato, chiave master e profili; le scritture successive al 29 novembre alle 17:33 vanno prima conservate e riconciliate. Non applicare alla cieca questo backup a un servizio vivo.

I runner RC4 possono essere riselezionati conservando journal e generazione correnti solo dopo aver accertato la fine degli esecutori e la compatibilità delle operazioni pendenti. Il rollback dell'applicazione canary è distinto dal rollback del coordinator. Dopo il ripristino controllare accessi, dati e il digest RC4 `f7cd985ba294cf3945e1ac381870c12e3b43cd44c2379fc7fbc80082fbf77b05`.
