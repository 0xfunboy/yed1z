# RC5 · Routing, sonde condivise e residenza

Revisione del **29 novembre 2026** sulla base effettiva
`yed1z-control-room-1.0.0-rc.4.zip`.

## Esito e perimetro

Il ledger transazionale introdotto nella RC4 è conservato. Saldi, domini,
prenotazioni e ricevute non vengono migrati o azzerati. Questa revisione corregge
i confini fra attesa, cancellazione di un chiamante, identità corrente e misure
fisiche. Tutte le riproduzioni usano SQLite e server HTTP locali temporanei;
nessun modello, account o nodo di produzione è stato contattato.

Il nuovo file `tests/routing-audit-rc5.test.ts` contiene dieci scenari. Sulla RC4
originale **otto falliscono e due controlli positivi passano**. Sul candidato
passano tutti e dieci. I diversi scenari del preflight coprono budget finito,
attesa zero, latenza evitabile quando il candidato già preferito è libero e
ricontrollo dopo la perdita della quota. Non sono cause indipendenti.

## Difetti riprodotti e correzioni

| ID | Comportamento RC4 | Correzione RC5 |
|---|---|---|
| RT1 | Il primo chiamante possedeva il segnale del GET di carico condiviso. Annullando la propria attesa interrompeva anche quella di un collega. | Il GET ha un controller proprio e sottoscrizioni indipendenti. Il chiamante annulla soltanto la propria attesa; l'ultimo sottoscrittore cancella il GET e libera lo slot. |
| RT2 | Le letture di readiness/residenza usavano il timeout del motore senza rispettare `maxWaitMs`. Un motore lento poteva impedire di scegliere un'alternativa cloud già autorizzata. Anche attesa zero effettuava I/O. | Il preflight condivide la scadenza del routing. Alla scadenza il candidato non verificato rimane indisponibile e un'alternativa ammessa può essere acquisita senza ulteriore attesa. Se il candidato già primo per la policy è libero e non richiede il preflight, viene acquisito direttamente senza sondare alternative peggiori. Attesa zero non avvia sonde di residenza. |
| RT3 | Il router conservava il vecchio oggetto `User` attraverso la coda e poteva consegnare un lease dopo la degradazione a viewer. Il chiamante avrebbe potuto avviare il lifecycle prima del successivo controllo nel round. | L'identità persistita viene riletta all'ingresso e dopo le attese. Il viewer riceve `FORBIDDEN` prima della consegna del lease e le risorse vengono liberate. |
| RT4 | Il round successivo di un lease nativo rifiutava viewer ma ammetteva un operatore diventato member. | Ogni dispatch Codex/Antigravity richiede ancora admin/operator, prima di inviare o consumare una nuova prenotazione. Gli account HTTP rimangono utilizzabili dai member autorizzati. |
| RT5 | La memoria libera era giudicata fresca rispetto a un timestamp precedente alle letture remote. Durante una readiness lenta poteva diventare vecchia e autorizzare comunque il cambio. | Freschezza della telemetria, misure dei servizi e scadenze delle attestazioni vengono ricontrollate al momento della decisione. Il nodo continua inoltre a verificare generazione e revisione nella sua transazione. |

### Cancellazione e concorrenza del monitor

La condivisione conserva un massimo di quattro GET di carico contemporanei e un
solo GET attivo per provider. Non viene creato un polling aggiuntivo per ciascun
utente. Una lettura abbandonata dall'ultimo sottoscrittore viene rimossa prima
della propagazione dell'annullamento: una nuova richiesta non eredita la vecchia
promessa rifiutata. Una lettura annullata non pubblica un campione tardivo.

La barriera di riconciliazione dopo il rilascio delle risorse resta invariata:
un campione iniziato prima del rilascio non diventa valido solo perché è arrivato
dopo. Non si sottrae arbitrariamente una richiesta dai contatori del motore.

### Significato del budget

`maxWaitMs` comprende il preflight autonomo di residenza, la riconciliazione del
carico e l'attesa dello scheduler. Non è il timeout della generazione e non è
un'autorizzazione a interrompere un cambio modello già inviato.

Con attesa zero un candidato autonomo che richiede ancora una lettura remota non
viene dichiarato residente. Se esiste un'alternativa autorizzata ammissibile,
il router può scegliere quella; altrimenti restituisce `RESIDENCY_WAIT`. La
selezione esplicita/pinned conserva il lifecycle previsto dal suo contratto.
Il preflight non autorizza da solo l'evizione: l'attivazione ripete la verifica
di residenza sotto il lease e il nodo conferma il proprio fence.

L'ottimizzazione del candidato immediato usa lo stesso ordinamento della rotta
ordinaria: non privilegia il cloud contro una policy `least-cost` o `fastest`
che preferisca un modello gestito. Acquisisce soltanto il candidato già valido.
Se la disponibilità cambia, torna al percorso con preflight; se dopo il grant
la quota viene meno, libera l'account e verifica l'alternativa. Nessun modello
viene dichiarato residente sulla base dei soli slot liberi.

### Identità e credenziali

Il router controlla l'utente corrente, le deleghe e la disponibilità del modello;
il round controlla nuovamente il ruolo per le CLI fidate. Questi controlli non
sostituiscono l'autenticazione del trasporto HTTP né il controllo della specifica
chiave/sessione revocata: il confine HTTP deve verificarli indipendentemente.
Non vengono interpretati testo del progetto o output del modello come permessi.

## Struttura del codice

Le importazioni pubbliche preesistenti rimangono valide. Sono state separate
responsabilità che avevano cicli di vita e test diversi:

| File | Responsabilità |
|---|---|
| `src/routing.ts` | Ammissibilità, ACL, acquisizione atomica, ricontrollo e consegna del lease. |
| `src/routing/candidate.ts` | Tipo interno del candidato già risolto. |
| `src/routing/candidate-order.ts` | Ordinamento del solo pool autorizzato: disponibilità, quota e stime comparabili. Non aggiunge rotte. |
| `src/routing/residency-preflight.ts` | Verifica preliminare autonoma entro la scadenza del routing. Non avvia modelli. |
| `src/routing/load-observation.ts` | Validazione del probe, lettura limitata, normalizzazione dei contatori e freschezza. |
| `src/routing/load-monitor.ts` | Coalescing, sottoscrizioni, cancellazione, concorrenza e barriera dopo rilascio. |
| `src/inference-load.ts` | Facciata compatibile per le importazioni esistenti. |
| `src/quota-lease.ts` | Un credito per round e controllo del ruolo al dispatch; semantica persistente invariata. |

L'ordinamento è stato estratto preservando gli slot delle stime ignote o in
valute differenti. Non compare un prezzo inventato né una graduatoria di qualità
derivata dal solo nome del modello.

## Ripetere le prove

```bash
node --test tests/routing-audit-rc5.test.ts tests/routing.test.ts tests/inference-load.test.ts tests/residency.test.ts tests/quota-credit.test.ts
```

Esito del gruppo mirato: **62 test passati, zero fallimenti e zero skip**.
Il controllo TypeScript passa. Il rapporto generale della release riporta la
verifica integrata e i relativi log, distinti da questo gruppo mirato.

Il caso di deadline usa un endpoint locale che non risponde, budget di 35 ms e
un timeout esterno di 1,5 s. La prova richiede selezione del cloud autorizzato
entro un margine di 600 ms per lo scheduling del sistema; non misura un SLO di
produzione. Il caso di telemetria fa avanzare soltanto l'orologio `Date` di 31 s
durante la risposta del peer e richiede il rifiuto della decisione.

## Prove sul cluster e limiti conservati

- Due utenti attendono la stessa sonda: l'annullamento del primo deve lasciare
  valida la richiesta del secondo, senza raddoppiare i GET sul nodo.
- Un endpoint di readiness rallentato non deve consumare più del budget scelto
  per il routing; verificare modello/account effettivi e tempi separati di coda,
  caricamento e generazione.
- Una degradazione del ruolo durante la coda e durante un lavoro nativo deve
  impedire nuovi lease/round non più autorizzati. Riconciliare gli effetti già
  inviati invece di presumere che la revoca li abbia annullati.
- Una misura di RAM/VRAM scaduta durante la verifica non autorizza evizioni.
  Conservare gli ingressi censiti e il journal autorevole del nodo.

Le quote OAuth ignote rimangono ignote. Il ledger non vede client esterni e
sottochiamate native che non espongono osservazioni. La convenienza economica
dei modelli richiede task reali e prezzi comparabili; questi test dimostrano i
contratti del routing, non la qualità di un modello sui progetti del team.
