# Audit RC6 sul Gateway del team

> Aggiornamento 30 novembre: [workbench server/SSH e qualifica corrente](WORKBENCH-SERVER-2026-11-30.md). Il dossier sotto conserva il collaudo iniziale RC6. La lacuna Git multiaccount sui runner SSH è stata chiusa per checkout standard con canary sui due nodi e remoto Git fixture; writer paralleli SSH e verifica su repository aziendali restano distinti.


29 novembre 2026, Europe/Rome. Questo documento riguarda il checkout reale e i
collaudi sul cluster. L'[audit del pacchetto](REQUISITI-RC6.md) conserva il proprio
perimetro; le sue prove locali non vengono riclassificate come prove di produzione.

## Provenienza e metodo

Input: `yed1z-control-room-1.0.0-rc.6.zip`, SHA-256
`57cf1d02f13d2b5db086fb84062e419b5132d4618940f2a37bed89a1304aeda5`.
La revisione originale è `60f4dc57be8884a3a09cee8cda5ccb726756fb77`.
Il ramo del team partiva da `b479a3ce2f7b853506511aff6625c4c780418720`.
Importati separatamente i commit applicativi e documentali, conservando la storia
di `main`; la correzione finale dei byte della licenza era già presente e il
cherry-pick vuoto è stato saltato. Nessun reset del repository o dei dati utente.

La RC6 ricevuta ha superato qui **627/627 test**, incluso il test namespace che
nell'ambiente dell'autore era saltato. Il build ripetuto con Node 24.22.3 coincide
byte per byte con i 35 file runtime ricevuti. I miglioramenti successivi sono
collaudati con Node 24.18.0, lo stesso runtime del servizio. Le evidenze nuove sono
in `release/evidence/rc6-team/`; quelle originali rimangono in `release/evidence/rc6/`.

## Cosa cambia rispetto alla squadra di tre ruoli

Il progetto possiede una squadra versionata. Puoi definire Frontend, Backend,
Ricerca, Revisione sicurezza o altri incarichi, con istruzioni, modelli ammessi,
strumenti, delega e budget. Il nome del ruolo non concede autorità: lettura,
scrittura e review rimangono classi verificate dal coordinator.

Il limite è **128 task logici**, con **1–16 task attivi** configurabili e un limite
separato per i writer. Lo scheduler può ammetterne meno in funzione di account,
quote e hardware. Non sono stati collaudati 128 modelli simultaneamente sulle GPU.
La fixture da 128 task usa un provider deterministico; il canary sul cluster ha
usato due writer Qwen reali con worktree locali separati.

Le missioni hanno grant distinti per leggere, guidare, approvare e rilasciare.
L'aggiunta al progetto non concede implicitamente il diritto di pubblicare.
Mailbox, ricevute di integrazione, letture della review, test e identità degli
artefatti restano nel dossier. I writer SSH rimangono seriali.

## Difetti trovati e correzioni

| ID | Difetto osservato | Correzione e prova |
|---|---|---|
| TEAM-04 | Ridurre `maxToolRounds` durante il lavoro non impediva i giri e gli effetti successivi. | Controllo prima del dispatch e degli effetti, anche dopo attesa/approvazione. Prove di riduzione prima e durante una risposta; file vietato assente. |
| TEAM-05 | Pausa fra successo dei writer e integrazione: resume saltava l'integrazione se non restavano task queued. | Drenaggio delle integrazioni anche fuori dal ciclo worker; dipendenze e review richiedono il commit integrato. Nessun replay dei writer riusciti. |
| PROV-04 | Un generico HTTP 403 della singola richiesta disabilitava l'intero account. | Quarantena dell'identità solo per segnali pertinenti; negazione del catalogo separata dalla chat. 401, credenziale invalida e sospensione continuano a bloccare. Nessun fallback automatico dopo il rifiuto. |
| NODE-04 | Il client riceveva `[DONE]`, chiudeva lo stream e la ricevuta diventava incerta prima del flush EOF. | Ricevuta persistita prima di inoltrare il marcatore terminale globale. EOF ritardato ora completa; perdita prima del terminale conserva la quarantena. |
| UX-04 | La UI permetteva 32 task attivi e 12.000 caratteri di istruzioni contro limiti server di 16 e 8.000. | Form e API allineati; massimo 17 rifiutato e 16 salvato attraverso il backend reale. |
| UX-05 | Un nuovo ruolo writer ereditava soltanto strumenti di lettura; salvare l'Autonomia reimpostava implicitamente il parallelismo a 3. | Default coerenti con la classe e selezioni esplicite conservate; ereditarietà del limite del progetto visibile. |
| UX-06 | Lo stesso modello personale tornava a comparire una volta per account. | Una riga per modello; fonti API automatiche e scelta esplicita dei profili personali nel secondo passo. Alternative autorizzate e soglie conservate. |
| UX-07 | Un reviewer con ruolo personalizzato non aveva controlli individuali, pur essendo ammessi dal backend. | Inspector e picker seguono l'autorità e il ruolo effettivi. Regressione Frontend writer/Revisore sicurezza. |
| DOC-01 | Le nuove immagini senza annotazioni facevano fallire il rendering dell'articolo. | Apertura di tutti i 35 capitoli nelle due lingue; ingrandimento e ritorno del focus nel VS Code reale. |
| DOC-02 | I nuovi PNG erano nel VSIX e nel build ma assenti dall'elenco degli asset HTTP pubblici. | Allowlist e MIME aggiornati; test HTTP derivato da tutte le immagini usate nei capitoli, confronto dei byte e negazione dei file non pubblici. |
| UX-08 | Modelli legacy non più ammessi restavano selezionati ma invisibili nell'editor della squadra. | Selezioni conservate e mostrate con motivo; rimozione esplicita, provata anche con modello archiviato, scomparso e revocato. |
| API-04 | Il probe del nodo contava come esterno il lavoro già prenotato dal coordinator: una richiesta API sullo stesso Qwen restava fuori dalla coda e scadeva fra i giri dell'harness. | Ingresso nella coda quando l'occupazione è già rappresentata da un lease locale; dopo il grant resta obbligatoria la verifica fresca. Lavoro esterno residuo e quarantena continuano a bloccare. Prova pubblica con due stream riusciti, secondo in coda per 10.311 ms. |

Il primo canary con due writer ha riprodotto NODE-04 sul vecchio bridge RC5.
Il job `7f464ee7-3353-42ce-88bd-f15ed072e067` è stato riconciliato **solo dopo**
riscontro del log terminale del motore, slot inattivo, zero richieste in elaborazione
e assenza di lavoro accodato. Nessun replay, cancellazione di journal o riavvio per
aggirare il blocco. La ricevuta e la prova restano conservate. Il canary successivo
ha completato la stessa classe di lavoro con il bridge corretto.

## Prove live e loro limiti

- **Squadra:** due identità operatore e un viewer in un coordinator canary;
  inferenza Qwen attraverso il gateway reale. Due writer contemporaneamente
  attivi, 11 chiamate, 3.249 token output osservati, circa 92 secondi, due
  integrazioni, due letture della review e oracle eseguibile sui byte comuni.
  Picco di due richieste HTTP non significa due kernel GPU simultanei.
- **Co-controllo:** messaggio del collega attribuito e ricevuto; revoca dello
  steering produce 403, revoca della lettura produce 404. Il titolare di
  esecuzione resta invariato. I tre utenti sono identità canary, non persone
  fisiche davanti a tre tastiere.
- **Rilascio:** una verticale distinta con Qwen, due progetti e target HTTP
  temporaneo è passata al primo tentativo. Chat e due missioni: 18 chiamate,
  circa 132 secondi. Review e test indipendenti; pubblicazione di A attestata;
  byte errati su B respinti e rollback attestato al digest di A nonostante
  l'health risponda 200. Non è un deploy di AIR3, Polar o Eliza.
- **Provider nativi:** Codex principale e tre profili personali Antigravity hanno
  risposto alla chat canary. Cataloghi con Hydrogen presenti. La missione con
  Antigravity personale viene rifiutata con zero chiamate al modello. Un secondo
  profilo Codex privo di login non viene dichiarato autenticato.
- **GemRouter:** catalogo raggiungibile, ma Hydrogen ha restituito sovraccarico
  nella chat e HTTP 400 nella prova tool. La prova tool non modifica il risultato
  della prova chat né disabilita l'identità. Non è una fonte qualificata per
  missioni con strumenti finché quella prova non riesce.
- **Client:** Chromium reale, fixture HTTP/SQLite, pannelli stretti e workbench
  ufficiale Microsoft con VSIX. I test pubblici preservano progetti e bozze:
  eventuali scritture automatiche di preferenze sono intercettate soltanto nella
  sonda. Non si confonde questa modalità con una prova di scrittura in produzione.

## Compatibilità dei provider personali

La RC6 introduce deliberatamente una policy più restrittiva per Antigravity
personale/ignoto: chat interattiva del titolare, profilo fisso e isolamento
verificato; niente pool, rotazione automatica o missioni. I profili e gli ID
esistenti sono conservati. Questo cambia l'ammissibilità delle vecchie rotte del
progetto «Collaudo RC1 · inferenza e memoria»: per una missione bisogna scegliere
una fonte ammessa. Non si cambia il progetto di nascosto né si inventa un piano
Enterprise per riabilitare l'orchestrazione.

Il percorso API autorizzato continua a selezionare automaticamente gli account
ammessi dello stesso modello, rispettando quote, riserve, priorità e capacità.
Le [regole del pacchetto](RC6-PROVIDERS.md) e la
[FAQ del provider](https://antigravity.google/docs/faq) restano riferimenti
distinti: il codice non certifica il contratto commerciale degli account.

## Matrice P1–P9 aggiornata

| Requisito | Verificato in RC6 | Limite aperto |
|---|---|---|
| P1 Continuità | Contesto, checkpoint, omissioni, revoca, mailbox e migrazione conservati; pausa/integrazione corretta. | Nessuna garanzia universale di equivalenza semantica fra modelli. |
| P2 Connessioni | Cataloghi reali, chat native e readiness indipendenti; profili mantenuti. | Secondo login Codex e tool GemRouter non qualificati; policy personali esplicite. |
| P3 Squadra | Ruoli configurabili, 128 task fixture, due writer live, grant e revoche. | Writer paralleli solo Git locale; 128 inferenze live non provate. |
| P4 Contesa/routing | Ledger, ricevute e risorse atomiche; falsa quarantena SSE corretta. | Ingressi grezzi esterni e residenza `observe` non costituiscono esclusività fisica. |
| P5 Chat/metriche | Generazioni reali e misure del canary conservate separatamente. | Nessun SLO p95 di produzione dedotto da pochi canary. |
| P6 UX/client | Modello unico, squadra, controllo missione, manuale illustrato, browser e VS Code reali. | Campagna con screen reader e uso quotidiano prolungato ancora da fare. |
| P7 Produzione/recupero | Rollout con digest, ricevute preservate, deploy/rollback canary attestato. | Ricette delle applicazioni reali ancora da configurare con i loro target. |
| P8 Compatibilità/scala | API/alias storici e dashboard preservati; paging e fixture a 128 task. | Carico fisico prolungato e Git multiaccount sul runner remoto. |
| P9 Consegna/upgrade | Backup, migrazione/restore su copia reale, runtime e VSIX identificati. | Ripristino dell'intero cluster dopo effetti reali distribuiti non simulato come prova distruttiva. |

## Criterio di arresto e prossime priorità

Questa consegna chiude i difetti riprodotti nelle iterazioni documentate e rende
disponibili funzioni effettivamente collaudate. Non usa «perfetto» come sinonimo
di assenza di difetti non ancora osservati.

Restano incrementi di prodotto espliciti: Git multiaccount e worktree sul runner
SSH; gestione guidata dei conflitti e ritenzione dei checkout figli; dominio
fisico esclusivo prima dell'eviction automatica; valutazioni ripetute su task del
team per costo per consegna; notifiche esterne configurabili e app mobile.
Le notifiche in-app esistenti restano disponibili. Non sono stati inviati
messaggi Telegram o altre comunicazioni a terzi.

Gli RPM Strix rimangono derivati dalla curva termica storica, con provenienza
visibile; non diventano letture del tachimetro per effetto del rollout.

L'edge Cloudflare respinge il suo user-agent `Python-urllib/3.14` con 403/1010
anche su `/health`, mentre curl raggiunge lo stesso endpoint con HTTP/1.1 e HTTP/2.
È una condizione distinta dal difetto API-04 del coordinator. La matrice in
`public-edge-readonly-matrix.json` la riproduce senza generazioni. Non sono state
disattivate globalmente le protezioni dell'edge. I client API devono presentare
un user-agent descrittivo ammesso; la compatibilità di tutti i client esterni
richiede anche la verifica delle regole della zona.
