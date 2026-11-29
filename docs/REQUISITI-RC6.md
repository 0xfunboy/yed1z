# RC6 · requisiti e limiti della consegna

> Documento della confezione RC6 originale. Per l’installazione del team, le correzioni successive e le prove realmente eseguite il 29 novembre consulta [Rollout RC6](ROLLOUT-RC6.md) e [Audit del team](AUDIT-RC6-TEAM.md). Le affermazioni qui sotto mantengono il perimetro storico della confezione.

Base: archivio `yed1z-control-room-1.0.0-rc.5-main-b479a3c.zip`, SHA-256
`862a28ec5d2413449b3361e3ea4f089b27e4ae7aa0e307ecd7986431d773d3c9`.
Gli audit live e il rollout RC5 ricevuti restano conservati. La RC6 è una nuova
consegna locale; nessun servizio del cluster è stato riavviato per produrla.

| Richiesta / finding | Risultato RC6 | Prova o limite |
|---|---|---|
| Control Room più professionale e leggera | Palette neutra, chiaro/scuro, meno bordi, attività compatta e dettagli progressivi, chat centrale | Chromium reale e regressioni del client; dashboard principale esclusa dal restyling |
| Dashboard principale intatta | Stessi sorgenti e asset della base RC5 | `scripts/verify-dashboard.ts` confronta i byte della base esplicita |
| UX01 · menu coperto dal tooltip | Tooltip non intercetta il puntatore; menu e tastiera accessibili | Click/hover e controlli browser |
| UX02 · storico fermo a 250 chat | Pagine SQL con cursore, ricerca su titolo/contenuto, dettaglio autorizzato, cache UI coerente | 1.201 conversazioni, modifica durante il paging, ricerca di una chat vecchia, revoca e cursori errati |
| UX03 · azioni degli account fuori card | Azioni adattive e pannello meno denso | Larghezze 320, 480 e desktop; tema chiaro/scuro |
| CON01 · strumenti falliti invalidano la chat | Readiness indipendente, prove positive e negative per ogni capacità | Entrambi gli ordini chat→tool e tool→chat; autentica invalidata soltanto da errori pertinenti |
| Provider e divieti di servizio | Policy d'accesso distinta da quota, quarantena persistente per enforcement, nessun fallback da sospensione | HTTP e ACP fixture, errore ToS anche quando trasportato come 429 |
| Antigravity personale | Profilo e titolare conservati; uso interattivo fissato e verificato, fuori da delega/pool/auto | Nessuna certificazione del contratto Google; sandbox nativa da verificare sul coordinator |
| Riparare una connessione bloccata | Verifica esplicita HTTP sullo stesso account, CAS, nota e audit; non cambia policy | Una chat senza tool, nessuna identità alternativa; runtime nativi/nodi hanno una procedura separata |
| TEAM01 · ruoli fissi e piano di otto task | Profilo versionato, nomi e istruzioni dei ruoli separati dall'autorità, fino a 128 task logici | 1–16 attivi configurabili, budget comuni; limiti reali di account/GPU restano vincolanti |
| ORCH01 · piano non valido | Diagnostica persistente, riparazioni limitate prima degli effetti, arresto esplicito all'esaurimento | Assegnazioni non autorizzate non innescano retry verso altri modelli |
| TEAM02 · colleghi senza co-controllo | Grant per missione view/steer/approve/release, CAS, attribuzione, revoca anche live | Ruoli correnti e membership ricontrollati; chat e credenziali private restano separate |
| TEAM03 · agenti senza delega e discussione | Figli con parent, mailbox e ack persistenti, idempotenza, cancellazione del ramo | Il figlio non ottiene un budget indipendente; non attende sincronicamente il padre |
| TEAM03 · writer nello stesso checkout | Worktree per writer locale, ricevuta di integrazione, conflitti conservati, review/test comuni | Due writer veri simultanei; SSH/workspace condiviso mantengono writer seriali |
| SCALE01 · squadre grandi e record riscritto continuamente | Task browser a pagine/filtri, riepilogo ruoli, checkpoint di testo per singolo task | 128 worker fixture; restart SQLite e isolamento dei tentativi |
| Equità tra persone e progetti | Fairness della coda con protezione dall'attesa indefinita, limiti di ammissione | Prenotazione atomica dual Strix conservata, CUDA indipendente |
| Scelta efficiente di modello e account | Pool per ruolo, diritti verificati, quota/occupazione, least-cost/fastest conservati, percorso diretto per i saluti | Nessuna graduatoria di qualità inventata; tarare sui task reali del team |
| Web e VS Code | Stesso bundle e contratti nuovi nel trasporto protetto dell'estensione | Test host/trasporto e packaging; nuova prova nel VS Code reale del team nel canary |
| RC/moduli e consegna verificata | Conservati manifest, commit, evidenze e gate di artefatto/deploy/rollback | Integrazione dei writer precede i test comuni; ricette produttive devono essere quelle dell'app reale |
| Continuità del contesto | Conservati checkpoint, ledger dell'intento, prove e cronologia; mailbox aggiunge contesto esplicito | Nessuna promessa di equivalenza semantica perfetta fra modelli; verifica sui task reali |
| Migrazione e ripristino | Estensioni additive; progetti legacy proiettati senza riscrittura distruttiva | Gate sulla RC5 ricevuta e restore del backup completo; nessun downgrade in-place certificato |

## Ciò che richiede il vostro ambiente

L'archivio contiene implementazione, test e procedure, senza le credenziali o la
rete del cluster. Non sono stati ripetuti sulla RC6 il login di due identità Codex,
le generazioni Antigravity reali, la contesa delle GPU con client LAN esterni,
un cambio di residenza reale o il deploy di AIR3/Polar/Eliza.

In particolare restano vincoli operativi già indicati dagli audit:

- Le policy di residenza `observe` non diventano un'autorità esclusiva della GPU.
  Occorre inventariare i client e collaudare `guarded`/ammissione prima di abilitare
  eviction automatiche. La RC6 non chiude porte o ferma motori di un collega.
- L'esecuzione SSH esistente continua; Git multiaccount remoto e integrazione di
  worktree per writer sul runner remoto non hanno qui una parità nuova. Il fallback
  seriale resta esplicito.
- Le ricette di produzione applicative e gli health che attestano la versione
  devono essere configurati e provati sui target reali. I test fixture non li
  sostituiscono.
- Non sono state aggiunte notifiche Telegram, una PWA installabile o un terminale
  SSH arbitrario. Servono flussi di consenso, destinatari/identità e contratti
  distinti; non sono prerequisiti nascosti per usare la RC6.
- La pulizia automatica dei checkout figli e il recupero guidato dei conflitti
  restano un incremento successivo. I checkout e le prove sono conservati.

Questi punti sono esposti nell'handoff e non sono marcati come collaudati live.
