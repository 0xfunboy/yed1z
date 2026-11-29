# Audit RC6 — squadre, delega, co-controllo e integrazione

Data: 29 novembre 2026. Checkout integrato: `/home/funboy/Gateway`, base main `1633540`. Input immutato: `/tmp/yed1z-rc6.wy3ml1gl/yed1z-control-room-1.0.0-rc.6`. Questo audit non modifica servizi, account o dati di produzione.

## Ambito e capacità effettive

Letti AGENTS.md, handoff, requisiti e `docs/RC6-ORCHESTRATION.md`; esaminati profili, team-runtime, task-dispatch, agent-execution, controllo run/task, autorizzazioni condivise e integrazione Git. Le squadre configurabili sono un'implementazione effettiva: fino a 128 task logici, limiti separati per worker attivi e writer, riserve condivise di chiamate/output, delega con profondità e privilegi limitati, mailbox durevole, co-controllo per grant e revisione, writer locali su worktree distinti e revisione/verifica del candidato comune.

128 incarichi logici non significa 128 inferenze simultanee. La fixture usa provider deterministici, coordinator/SQLite/Git/processi reali locali. Non certifica i nodi o gli account reali, né le capacità interne di una CLI nativa.

## P1-TEAM-01 — riduzione live dei giri tool non applicata

**Prima della correzione:** `maxToolRounds` era letto soltanto prima del ciclo HTTP. Ridurre il limite del ruolo mentre l'agente lavorava non fermava i successivi dispatch e le scritture eccedenti il nuovo limite.

Riproduzione sull'input RC6 immutato: `round-reduction-probe.ts`. Dopo la prima risposta il profilo passava da 10 a 1 giro. Esito osservato: run riuscito, 3 chiamate worker, due file scritti, limite corrente 1. Nessun modello o filesystem di produzione coinvolto.

**Correzione:** `src/orchestration/agent-execution.ts:332` ricontrolla l'intersezione del limite catturato e corrente all'inizio del giro, dopo l'attesa/caricamento, al dispatch e prima degli effetti restituiti, anche nelle callback di lettura/scrittura dopo un'approvazione. Una risposta già inviata resta conservata; non autorizza nuovi effetti fuori dal limite. Se una prima scrittura è già avvenuta, il run resta interrotto con prove, senza replay.

**Regressione positiva/negativa:** `tests/team-orchestration.test.ts:366`, tre casi: riduzione prima del dispatch seguente; riduzione mentre una risposta è già in volo; secondo giro ancora autorizzato. Nei primi due il secondo file resta assente. Nel terzo il run termina regolarmente. Il limite è definito dal contratto sui giri HTTP; nessuna promessa nuova sul numero di tool interni alle CLI native.

## P1-TEAM-02 — resume senza task queued saltava l'integrazione

**Prima della correzione:** una pausa dopo il successo di tutti i writer ma prima dell'integrazione lasciava task riusciti e checkout separati. Al resume il controller saltava il ciclo worker e passava alla review/verifica del candidato comune ancora vuoto. Un reader dipendente da un writer riuscito poteva anche partire prima che il suo contenuto fosse integrato, mentre un fratello restava in pausa.

Riproduzione sull'input RC6 immutato: `pause-integration-probe.ts`, risultato conservato in `pause-integration-probe.json`. Due writer riusciti, un tentativo ciascuno; resume termina fallito nella verifica eseguibile; zero integrazioni; alpha/beta assenti dal candidato comune.

**Correzione:** `src/orchestration/task-dispatch.ts:43` estrae il drenaggio delle integrazioni in un percorso riusabile, con journal e controllo delle autorità esistenti. `src/orchestrator.ts:454` lo esegue prima del ciclo worker anche se non vi sono incarichi queued, e prima della review. Un writer preparato ma non concluso impedisce ancora l'integrazione dei fratelli. Le dipendenze richiedono successo e commit integrato quando esiste un worktree figlio. Un gate esplicito impedisce la review di writer non integrati. Nessun writer riuscito viene rieseguito per ottenere l'integrazione.

**Regressione positiva/negativa:** `tests/team-orchestration.test.ts:393` ferma realmente la missione nel punto fra successo e integrazione, riprende e controlla entrambe le ricevute prima della review, poi esegue una verifica dei byte comuni. Entrambi i writer hanno un solo tentativo. Il caso `:430` tiene un writer in pausa, conferma che il reader dipendente non parte, poi riprende e controlla il contenuto comune. Preservato il test preesistente sul fratello riuscito durante una pausa.

## Risultati di questa sessione

Comando: Node `/home/funboy/.local/node-v24.18.0-linux-x64/bin/node --test tests/team-orchestration.test.ts tests/task-worktree.test.ts tests/task-control.test.ts`.

- 29 test passati, 0 falliti, 0 saltati; log `team-fixed-tests.log`.
- Fixture 128: 128 worker logici, 6 attivi configurati, picco osservato 4, 130 chiamate totali, 2.983 ms, DB 3.211.264 byte, RSS 180.707.328 byte. Numeri di una singola fixture locale, non benchmark di produzione.
- `git diff --check` passato.
- Typecheck globale ripetuto dopo il completamento della lavorazione parallela UX: passato, incluso il nuovo canary TypeScript.
- File modificati da questo audit: `src/orchestration/agent-execution.ts`, `src/orchestration/task-dispatch.ts`, `src/orchestrator.ts`, `tests/team-orchestration.test.ts`. Commit e collaudo globale demandati al responsabile del rollout.

## Limiti preservati e prove ancora richieste

- Writer SSH e workspace condivisi restano seriali. L'isolamento parallelo collaudato è Git locale.
- Non è stata provata un'interruzione fisica del nodo durante l'integrazione. I percorsi di operazione incerta e quarantena esistenti restano attivi; il successo di questi test di pausa non certifica crash in qualunque istruzione Git o gap fra ricevuta e metadati del candidato.
- Worktree in conflitto vengono preservati; non viene introdotta una risoluzione automatica arbitraria o la cancellazione dei journal.
- Non sono stati rilevati nuovi P0 sulle deleghe/grant nell'ambito esaminato. Questo non equivale a una certificazione formale di assenza di difetti.
- Occorre il check completo del candidato consolidato, poi canary con account reali, due operatori e viewer, pause/steering e verifica dell'artefatto prima del rollout.

## Canary live — primo tentativo e regressione del bridge

Il 29 novembre, 18:59:54–19:00:25 UTC, lo script `scripts/canary-team-rc6.ts` ha usato il vero adapter HTTP e Qwen `qwen38-uncensored-gufo` attraverso il gateway autenticato. Stato e Git temporanei, due operatori e viewer separati. Sono stati osservati due writer distinti, picco due task attivi e due richieste HTTP in volo; ciò non dimostra due kernel GPU contemporanei. Entrambi hanno scritto nei propri worktree. Grant view/steer, messaggio del collaboratore, revoche e rifiuti 403/404 sono passati.

La settima richiesta ha ricevuto HTTP409 perché il bridge aveva registrato una richiesta incerta. La missione è rimasta interrotta senza integrazione o replay. Non è una consegna live verificata. Il JSON redatto `team-live-1.json` conserva stato, tempi, task e prove. La prima versione del canary ha eliminato lo stato temporaneo a fine test; ora gli errori conservano una root privata0700, esclusa dalla consegna perché può contenere credenziali cifrate.

L'indagine condivisa ha riprodotto il difetto con `bridge-terminal-probe.ts`: `[DONE]` seguito da EOF ritardato induce il client SSE a chiudere il reader; il vecchio bridge registrava il completamento solo a EOF e marcava erroneamente incerto un risultato concluso. Il provider agent ha corretto il bridge per persistere il marker globale prima di inoltrarlo. Review indipendente e probe aggiornato (`bridge-terminal-probe-fixed.json`) confermano completed con digest dopo `[DONE]`, e quarantena conservata in caso di interruzione prima del marker. Il solo `finish_reason` non libera anticipatamente il dominio.

Secondo canary live da eseguire solo dopo pubblicazione del bridge corretto e riconciliazione esplicita della ricevuta con prova del motore; nessuna quarantena è stata aggirata dal canary.

## Canary live — secondo tentativo dopo il cutover

Il secondo e ultimo tentativo autorizzato è passato il 29 novembre, 19:09:08.640–19:10:40.789 UTC (92,15 secondi complessivi), dopo il cutover del bridge corretto e la riconciliazione eseguita dall'operatore responsabile. Report `team-live-2.json`, run isolato `run_f8c9fb6a4e1f4a208294890a3ba72336`.

- Ruoli Frontend developer e Backend developer, due task effettivi e due worktree diversi; picco osservato due task attivi e due HTTP writer in volo. Non è una misura della contemporaneità interna alla GPU.
- Entrambi i writer hanno un solo tentativo: nessun replay. Due ricevute attestano l'integrazione seriale nel candidato comune.
- Reviewer separato con due letture `read_file` effettive; controllo eseguibile indipendente dei due file esatti nel candidato comune.
- 11 chiamate reali su budget16, 3.249 token output su24.000, prenotazioni finali vuote. Nessun modello simulato nel canary.
- OperatoreB ha inviato un messaggio alla squadra, letto/acknowledged dal task; identità del titolare del run invariata. Viewer e operatore revocato ricevono403 sulle mutazioni; dopo revoca della lettura entrambi ricevono404 sul run.
- Run succeeded, artefatto `80b748986c86a2a341936e0f6083f40f16142977f9c21149a5312351eab9c3b1`, dossier `77fd83c9bbd8c50d068964453c5d3f9bd3f4353f8e312d0ce4caf991708b90ca`.
- Nessuna ricetta deploy configurata o eseguita. Stato/Git temporanei eliminati dopo il successo; report redatto conservato.

Questa prova chiude la verticale due-writer/Qwen e co-controllo sul runtime osservato. Non certifica 128 agenti live, un altro provider, deployment applicativo o capacità native non esercitate. Il primo fallimento resta nella consegna come evidenza del problema corretto.

## Verticale live di consegna e rollback

Lo script esistente `scripts/canary-team-release.ts` è stato eseguito una sola volta contro Qwen, dopo il rollout finale, il 29 novembre 19:12:52.757–19:15:04.905 UTC. Report `team-release-live.json`: ok true. Due operatori, viewer, due progetti/Git distinti e target HTTP tutti temporanei. Nessun sorgente utente o applicazione esterna modificati.

- Chat semplice: una chiamata reale. Candidato A: otto chiamate; candidato B: nove.
- Entrambi i candidati hanno review con lettura effettiva del modulo, test eseguibili propri, artefatti identificati e promozione verso ref dedicato. Il planner ha aggiunto un researcher oltre al coder; non è stata forzata una risposta o un piano artificiale.
- Viewer: consultazione consentita, pubblicazione del candidato rifiutata403. Il modulo condiviso passa da pending a tested solo dopo le verifiche indipendenti del secondo progetto.
- Artefatto A pubblicato e attestato da health: `4e7ce99594539c9126a02b4628b2c8023c73a1a5afc646cbaf65c7166eefb698`.
- Candidato B: `f37a30935944677cfd73f65f36affd334c4dce953846984925dcd7ac685e8fac`. La ricetta canary inietta byte errati nel target pubblicato. La release viene rifiutata e il rollback ripristina l'artefatto A, attestato nuovamente da health200 e dal contenuto esatto del modulo.
- Il report della verticale conserva digest e ID delle prove; non misura un SLO né certifica altri target di deployment. La durata totale osservata è132,15s in una singola esecuzione, mentre il responsabile del rollout effettuava prove API sugli ingressi pubblici.

Nessun nuovo file sorgente è stato modificato da questa esecuzione. Stato e target temporanei sono stati rimossi dopo la conclusione positiva secondo il comportamento dello script esistente.

## Revisione e prova live della contesa API/harness

La revisione indipendente del fix routing conferma che il campione busy del nodo consente soltanto l'ingresso nella coda locale quando lo scheduler possiede già una risorsa hardware interessata. Non concede un'ammissione al motore. Dopo il grant vengono ricontrollati carico, autorità, quote e gruppi; il probe successivo al rilascio resta limitato dalla deadline. Quarantena, osservazione ignota e occupazione esterna persistente rimangono bloccanti; i rifiuti liberano il lease e nessuna alternativa estranea al pool viene introdotta. Otto regressioni mirate sono passate, incluse quota revocata, cambiamenti dei gruppi e timeout/cancellazione del probe. Restano le priorità e la fairness dello scheduler esistente: non si promette FIFO globale fra priorità diverse.

Dopo il rollout del runtime `33fe6e9177acf0ae5852c1d794b61055cfe998af0c6c96c311d6269613f9828d`, il probe privato `live-queue-canary.ts` ha inviato due vere richieste streaming a `https://inference.yed1z.ai/v1/chat/completions`, modello Qwen, routing pinned e attesa esplicita60s. La seconda è partita solo dopo l'osservazione del primo lavoro nel nodo.

Report `live-queue-canary.json`, 19:22:11.889–19:22:24.002 UTC: entrambe HTTP200, contenuto e terminatore DONE; stessa rotta. La seconda richiesta entra a0,580s e riporta10.311ms di attesa, ricevendo contenuto dopo il termine della prima. Su71 campioni,58 mostrano una richiesta accodata; picco scheduler1, coda1, nodo1; nessuna quarantena o EXTERNAL_BUSY. Il controllo successivo `live-queue-after.json` conferma rotta e nodo disponibili, active0, queue0, uncertain0.

Queste misure descrivono due richieste e la deadline selezionata. Non certificano un percentile di produzione o attesa illimitata; i limiti predefiniti delle API restano invariati. Nessun file del repository è stato modificato per questa revisione o prova.
