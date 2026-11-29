# Residenza e ammissione di servizi GPU

Apri **Cluster → Residenza di modelli e servizi** nel Web o nell’estensione VS Code. Ogni riga visibile all’utente riporta l’ultimo stato di readiness del modello e il controllo configurato. Standby deriva dal catalogo del motore. Sconosciuto significa che manca una misura recente. Il pannello occupazione riporta separatamente RAM, VRAM e utilizzo GPU.

## Regole degli ingressi

Un client API che indica un modello preciso e un operatore che usa **Operazioni sui modelli** possono ancora chiedere la commutazione esplicita. Una scelta esplicita del modello con rotazione dei suoi account conserva questo comportamento. L’allocazione passa sempre attraverso i controlli già presenti di ACL, quota, gruppi hardware, coda e quarantena.

La selezione Auto tra modelli differenti, i worker assegnati dal planner e il caricamento in background per embedding sono autonomi. In modalità osservazione un motore già residente può servire richieste. A freddo, il router seleziona un’alternativa autorizzata disponibile oppure attende entro il budget configurato quando è consentita l’attesa. L’utente può interrompere la coda o selezionare esplicitamente la rotta.

La configurazione si applica per provider nella configurazione privata del coordinator. Per un dominio con altri ingressi o con inventario incompleto usare:

```json
"residency": {
  "mode": "observe",
  "service": "chat",
  "priority": 50,
  "evictable": false
}
```

Il ruolo può essere `chat`, `embedding` o `vision`. Una priorità maggiore protegge il servizio dalla rimozione da parte di servizi di rango inferiore o uguale. Senza una configurazione esplicita vale il lifecycle già configurato durante la migrazione.

## Abilitare la commutazione automatica verificata

1. Inventaria gli ingressi per ciascun gruppo fisico. Devono condividere una singola ammissione durevole per inferenza e lifecycle. Verifica le porte raw anche dalla LAN e dagli altri coordinator, le ricette SSH, i tunnel, le unità locali e i client indipendenti. Conserva il rapporto datato. Una API che richiede un token può ancora aggirare l’ordine delle ammissioni.
2. Registra sul bridge una sola azione di switch fidata con tutti i gruppi coinvolti. Il catalogo e la generazione di ogni servizio devono usare il medesimo dominio verificato. Per un gruppo distribuito la verifica copre ciascun host. Un bridge deve restituire `durable: true`, generazione e `admissionRevision`.
3. Misura per ogni servizio il picco di memoria necessario, la quantità minima recuperata alla rimozione e il tempo di caricamento nella configurazione effettiva. Misura la memoria unificata per gli Strix e la VRAM per CUDA, in MiB. Inserisci zero per il recupero se manca una misura affidabile. I dati delle ultime sette giornate sono ammissibili.
4. Imposta `residency.mode=guarded` su tutti i provider sovrapposti con lo stesso audit e con azioni autorizzate sullo stesso bridge. In `admissionAudit` inserisci `digest` SHA-256 del rapporto con `at` ed `expiresAt` ISO-8601, validità massima 30 giorni. `measured` contiene `at`, `reloadMs` e `byGroupMiB` con i campi `peak` e `reclaimFloor` per ogni gruppo. `maxReloadMs` è il limite applicato separatamente al tempo misurato di caricamento del candidato e a quello di ciascun servizio potenzialmente rimosso. Non è la somma dei tempi e non programma il ripristino automatico dei servizi rimossi.
5. Prima di inviare lo switch il coordinator legge la generazione e la revisione di ammissione del bridge. Il nodo deve confermare capacità esclusiva, zero operazioni attive e assenza di quarantena sui gruppi esatti. Ogni altro servizio potenzialmente coinvolto deve essere configurato come esplicitamente rimovibile, avere priorità inferiore e costo di ricarico entro il budget. Le misure della memoria libera devono avere meno di 30 secondi. Il recupero stimato viene accreditato solo a servizi residenti rilevati sul motore. Per alias sovrapposti si accredita un solo valore massimo.
6. Giunto il comando, il nodo ricontrolla generazione, gruppi ed esatta revisione nella stessa transazione di ammissione. Una nuova ammissione intervenuta dopo la misura invalida la decisione. Un rifiuto attestato prima dell’invio all’engine viene registrato come non applicato. La perdita della connessione dopo il possibile invio conserva la quarantena.

La decisione è conservativa. Una rotta con alti costi o servizi non censiti può restare in osservazione. Per sospendere nuove rimozioni autonome reimposta `mode: observe` e ricarica il coordinator con la procedura di drain. Conserva i journal correnti e riconcilia separatamente le operazioni incerte.

## Aggiornamento RC5

Il preflight autonomo di residenza rispetta ora la stessa scadenza
`routing.maxWaitMs` della prenotazione. Con attesa zero non avvia letture remote;
un'alternativa già ammissibile può essere scelta senza dichiarare residente il
motore non verificato. Se il candidato già primo per la policy è libero e non
richiede il preflight, il router lo prenota senza sondare alternative peggiori.
Il caricamento successivo conserva il proprio ciclo di vita e l'attivazione
ripete il controllo sotto il lease.

La freschezza della RAM/VRAM, delle misure di caricamento e delle attestazioni
viene ricontrollata dopo le letture remote, al momento della decisione. Il
fence del nodo resta obbligatorio. Le prove nuove sono fixture locali, distinte
dai collaudi storici del cluster. [Correzioni e prove RC5](RC5-ROUTING.md)
