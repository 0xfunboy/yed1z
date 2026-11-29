# yed1z 1.0.0-rc.5 · Handoff operativo

Data: **29 novembre 2026**. La base è lo ZIP RC4 fornito dal team. La consegna
contiene il monorepo aggiornato, bundle standalone, VSIX, patch, storia locale
ricostruibile e prove. Questo documento conserva le istruzioni e i gate del pacchetto originale. Il successivo **rollout del team è stato completato alle 17:33 Europe/Rome del 29 novembre**: [installazione e rollback effettivi](ROLLOUT-RC5.md), [audit live e lavoro aperto](AUDIT-PRODOTTO-RC5-LIVE.md).

[Audit e requisiti](AUDIT-RC5.md) · [Risultati esatti](VERIFICA-RC5.md) ·
[Mappa del codice](ARCHITETTURA-RC5.md) · [Manifest della confezione](../release/manifest.json)

## 1. Cosa cambia nell'uso

- Una richiesta annullata non interrompe la sonda condivisa dei colleghi. Il
  preflight di residenza rispetta il tempo concesso alla scelta della rotta.
- Ruoli e credenziali vengono ricontrollati dopo le attese. Una revoca impedisce
  nuovi dispatch, strumenti o pubblicazioni controllati dal coordinator.
- La review appartiene al tentativo e ai sorgenti effettivamente esaminati.
  Se il candidato cambia, il sistema ripete la review necessaria.
- Allegati, storico espanso, selezione della chat e inspector rimangono coerenti
  durante aggiornamenti e richieste lente. Il logout invalida le risposte private
  ancora in volo nel client.
- Un errore del motore visivo non elimina più implicitamente le immagini.
  Un client che desidera il ripiego testuale deve richiederlo esplicitamente.

Il ledger quote, le distinte dei moduli, il picker condiviso Web/VS Code e il
protocollo di nodo della RC4 sono preservati. Non sono nuove funzioni attribuite
alla RC5.

## 2. Controllare il pacchetto e ricostruire

Estrarre in una directory nuova. Dalla radice estratta:

```bash
sha256sum -c release/SHA256SUMS
node --version
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
```

Servono Node **24.15 o successiva della serie 24** e le dipendenze di sviluppo
per ricostruire. La verifica consegnata usa Node **24.22.3** e npm **11.19.1**.
I bundle in `dist/` si avviano senza installare dipendenze npm di produzione.
La ricostruzione modifica i bundle e quindi i relativi hash: verificare prima
la confezione ricevuta e conservare separatamente la ricevuta del proprio build.

Non ricostruire direttamente nella directory dalla quale il servizio sta
servendo gli asset. Usare un checkout separato o `YED1Z_BUILD_DIR` puntato a
una directory di staging. Il build esistente non promette pubblicazione atomica
di tutti i file.

Per VS Code:

```bash
code --install-extension artifacts/yed1z-control-room-1.0.0-rc.5.vsix --force
```

L'ID rimane `funboy.haloforge`. Collegare la stessa origine del coordinator e
aprire il pannello. Il comportamento di `localhost` dipende da dove gira
l'extension host; vedere [vscode/README.md](../vscode/README.md).

## 3. Aggiornamento dell'installazione esistente

La documentazione RC4 identifica `yed1z-control-room.service` come unità utente
del team. Verificare il suo `WorkingDirectory`, i drop-in, la directory di stato,
le due porte configurate e i runtime dei nodi: non assumere che i percorsi della
macchina di sviluppo siano quelli dell'installazione.

1. Preparare una copia canary con directory di stato, workspace, porta e target
   distinti. Nella prima prova usare motori controllati e ricette canary. Una
   copia della configurazione reale potrebbe ancora puntare a nodi reali.
2. Fermare nuove ammissioni; attendere i lavori in corso oppure riconciliarli.
   Verificare anche journal e processi sui runner. Un timeout del client non
   dimostra la terminazione del lavoro remoto.
3. Fermare il coordinator prima di copiare lo stato. Conservare l'intera
   directory: database, `master.key`, `accounts/`, `artifacts/`, configurazione
   e file associati; salvare anche unità e drop-in. Il solo backup SQLite non
   ricostruisce le credenziali e gli allegati.
4. Applicare il nuovo runtime nella directory predisposta mantenendo una copia
   identificabile di runtime e stato RC4. Avviare **una sola istanza** autorevole.
5. Confrontare versione e `artifactDigest` di `GET /health` con
   `release/manifest.json`; verificare anche gli asset e la stessa identità nel
   client VS Code. Il solo HTTP 200 non basta a identificare il rilascio.
6. Controllare accesso, account, quote, progetti, bozze, una conversazione lunga,
   allegati e distinte. Eseguire i gate sotto prima di allargare il traffico.

La prova automatizzata ha superato **227 invarianti RC4 → RC5 → riavvio →
ripristino RC4**, con API RC4 originali e stato sintetico. I dettagli sono in
[RC5-MIGRATION](RC5-MIGRATION.md). Non sostituisce la verifica della copia dello
stato reale e dei journal remoti del team.

## 4. Cambiamenti compatibili da conoscere

| Caso | Comportamento RC5 |
|---|---|
| Checkpoint precedente senza digest della review | Rimane leggibile. Alla ripresa viene ripetuta la review necessaria sul candidato attuale. |
| Sorgenti modificati durante la review | `REVIEW_SOURCE_CHANGED` prima di avviare le verifiche; nessuna vecchia review attribuita ai nuovi byte. |
| Ruolo diventato member durante un'operazione nativa | Nuovi dispatch nativi respinti; le CLI richiedono ancora operator/admin. La chat HTTP del member autorizzato rimane consentita. |
| Lettura di testo con byte UTF-8 non validi o hardlink | Lettura testuale rifiutata; la ricerca non espone quel contenuto. La consegna binaria conserva il suo percorso distinto. |
| Errore visivo `stable prefix is not a token boundary` | HTTP 502 `VISION_CONTEXT_REJECTED`, senza secondo invio privo di immagini. |
| Client che desidera il ripiego visivo testuale | Invia `vision_fallback: "text-only"`. La risposta espone `X-Yed1z-Degraded: vision-omitted` e, nel JSON, i metadati della degradazione. Nessun ripiego dopo output parziale. |
| Ultimo credito consumato da una richiesta riuscita | La risposta rimane valida; il cooldown impedisce nuovi invii. La verifica finale dell'identità non riapplica l'ammissione alla risposta già ottenuta. |

Non sono richiesti reset del ledger, esportazioni delle chat o nuovi login per
effetto della sola versione. Una credenziale scaduta continua a richiedere il
flusso ufficiale del provider.

## 5. Gate da eseguire sul cluster

| Gate | Procedura concreta | Esito atteso |
|---|---|---|
| C1 · Due utenti in coda | Con due identità autorizzate attendere la stessa sonda Strix; annullare il primo chiamante. | Il secondo continua; la sonda condivisa non viene cancellata finché serve. CUDA indipendente resta utilizzabile. |
| C2 · Deadline e scelta | Rallentare la readiness in canary, impostare un budget di attesa breve e ammettere un'alternativa. Ripetere con attesa zero. | Nessuna sonda di residenza oltre il budget; alternativa scelta soltanto secondo policy e autorizzazioni, con motivazione osservabile. |
| C3 · Account e quote | Esaurire una quota di prova, passare al secondo account autorizzato dello stesso modello e controllare ricevute/saldo dopo restart. | Nessun credito ricreato e nessun doppio invio; quote non osservabili restano sconosciute. |
| C4 · Revoca durante l'attesa | Revocare chiave/sessione, ruolo o membership mentre una richiesta aspetta e prima del prossimo effetto. | Stream privato chiuso; nessun nuovo dispatch o tool non autorizzato. Riconciliare eventuali effetti già inviati. |
| C5 · Due RC concorrenti | Due operatori avviano lavori sovrapposti su copie RC diverse con un modulo comune; un viewer consulta. | Distinte, diff, test e candidati attribuiti alla RC corretta; il viewer non pubblica; nessuna integrazione implicita fra versioni. |
| C6 · Review e modifica esterna | Modificare un sorgente dalla shell durante la review; poi riprendere un candidato cambiato dopo una prima verifica. | Prima consegna bloccata; nella ripresa nuovo tentativo di review con letture attuali, senza ripetere i writer già conclusi. |
| C7 · UI quotidiana | Con upload e storico lento, cambiare progetto e chat, ricaricare, passare fra Web e VS Code, scollegarsi. | Allegato e bozza restano nella conversazione d'origine; nessuna riapertura privata dopo logout; storico e focus stabili. |
| C8 · Eviction reale | Inventariare tutti gli ingressi 3090/Strix, compresi 8080/8085 e client esterni; provare journal, lease e fencing sul nodo. | Una richiesta esterna attiva impedisce l'evizione incompatibile. Telemetria scaduta o esito incerto non diventano autorizzazione. |
| C9 · Consegna e rollback | Su app canary: modifica, review, test/build, approvazione dell'artefatto, deploy, health con versione errata e rollback. | La versione errata è respinta anche con 200; il ripristino identifica l'artefatto precedente. |
| C10 · Editor e accessibilità | Workbench Microsoft, Remote SSH, tastiera, zoom e lettore di schermo; scenari di coda e cambio account. | Stesso stato del Web, segreti nell'host, nessuna perdita di focus o azione irraggiungibile. |

I gate C5 e C8 sono prioritari per il vostro modo di lavorare. Il canary RC4
sulle due RC esegue le missioni in successione; la prova di contesa fisica è un
altro scenario. In questa consegna non vengono fusi in una prova concorrente
completa che non è stata eseguita.

## 6. Ripristino

Fermare nuove ammissioni, riconciliare gli effetti remoti e salvare anche lo stato
RC5 corrente. Arrestare il coordinator; ripristinare insieme runtime,
configurazione e copia completa RC4. Non aprire con il vecchio runtime il
database già modificato e presumere un downgrade automatico. Avviare una sola
istanza e verificare versione, hash, accessi, quote e inventario.

Il restore torna all'istante della copia: le scritture successive vanno
conservate separatamente e riconciliate. Il rollback dell'applicazione
distribuita è distinto da quello del coordinator.

## 7. Priorità del prossimo incremento

1. Chiudere e attestare gli ingressi fisici che possono aggirare l'ammissione
   prima di abilitare l'eviction autonoma sul servizio del team.
2. Eseguire una verticale realmente concorrente su due RC e un modulo comune,
   con due operatori e un viewer, fino a candidato e rollback.
3. Ampliare il corpus AIR3/Eliza/Polar con lavori completi, commit iniziale,
   criteri di accettazione e costi confrontabili; misurare il costo per consegna
   riuscita, includendo retry, attesa e caricamenti.
4. Continuare le estrazioni coese da `web/app.ts` e `src/server.ts`, mantenendo i
   gate di dipendenza e le regressioni di navigazione.
5. Verificare il workbench nativo e l'isolamento Antigravity sul runtime del
   team. Il test di namespace non disponibile qui resta dichiarato come skip.

La release è pronta per il canary con queste verifiche esplicite. Le evidenze
storiche RC4 sono conservate e non vengono presentate come esecuzioni RC5.
