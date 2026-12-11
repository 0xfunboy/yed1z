# RC6 · Accesso ai provider e verifica delle capacità

La RC6 iniziale ha chiuso CON-01 dell’[audit live RC5](AUDIT-PRODOTTO-RC5-LIVE.md) e introdotto una policy applicata dal backend agli account Antigravity. L’incremento dell’11 dicembre 2026 aggiunge le **missioni native isolate autorizzate dall’amministratore**, descritte sotto. Identità, directory dei profili, chat e provenienza delle prove restano conservate. La qualifica del nuovo incremento è distinta dalle prove storiche: vedere il [verbale di parità dell’harness](evidence/HARNESS-PARITY-2026-12-11.md).

## Due autorizzazioni distinte

L’ACL di yed1z stabilisce chi può usare una risorsa nel team. Non concede diritti che il contratto del provider non prevede. Un login riuscito prova l’accesso al runtime; non attesta automaticamente uso condiviso, orchestrazione o rotazione.

La FAQ aggiornata ammette l’uso della CLI originale attraverso ACP e headless e vieta l’uso come proxy di inferenza e la condivisione delle quote individuali. [FAQ Antigravity](https://antigravity.google/docs/faq/#can-i-use-antigravity-cli-headless-mode-from-another-harness-or-share-accounts) · [Documentazione ACP](https://antigravity.google/docs/ide/extensions/acp/)

La policy predefinita riserva i profili personali al titolare; la configurazione esplicita del team abilita i percorsi indicati sotto. L’accesso applicativo non prova che il provider autorizzi la modalità d’uso. Una concessione YED1Z non modifica il contratto commerciale né rimuove un blocco del provider.

## Contratto applicato

`Account.accessPolicy` espone versione, `authKind` (`consumer`, `api`, `cloud`, `enterprise`, `unknown`), provenienza e quattro permessi: `interactive`, `orchestrate`, `delegate`, `rotate`. È una proiezione determinata dal server; i payload di connessione e creazione account non possono impostarla. Nessun campo browser consente di dichiararsi Enterprise.

| Connessione | Comportamento RC6 |
|---|---|
| Antigravity consumer o metodo ignoto | Account fisso. Chat del titolare o del team configurato; missione soltanto con concessione amministrativa esplicita e trasporto isolato. Niente delega delle credenziali o selezione automatica dell’account. |
| Antigravity marcato API/Cloud/Enterprise | Rifiutato dall’adapter attuale: quel metodo non viene realmente negoziato. Un’etichetta non abilita una capacità. |
| Gemini API | Adapter HTTP con la chiave API effettivamente trasmessa. Può partecipare al routing autorizzato e al budget del team. |
| Codex con solo uso incluso | Inferenza ufficiale isolata; gli strumenti di workspace passano dal coordinator. Chat secondo la configurazione del team; missioni secondo il grant separato. Configurare `codexNoReloadProfiles` con il digest dell’identità il cui titolare ha disattivato la ricarica automatica. Identità, quota inclusa e saldo vengono ricontrollati dal runtime. |
| Claude Pro | Profilo ufficiale configurato per il titolare con utilizzo extra disattivato. Chat diretta o missione isolata con grant amministrativo; account fisso e strumenti del coordinator. Un collegamento Claude Console rimane distinto e non viene abilitato alle missioni da questo grant. |
| Altri endpoint | Conservano la policy applicativa esistente. |

Il chiamante fidato del router distingue `accessUse: interactive | orchestration | probe`. L’assenza del campo è conservativa. `auto`, `same-model` e alternative automatiche non sono ammessi per un account Antigravity personale. Il controllo viene ripetuto dopo la coda e prima di ogni invio. L’API HTTP compatibile OpenAI continua a escludere i runtime nativi.

### Connessioni del team

L’opzione del coordinator `teamCloudSubscriptions: true`, con `includedUsageOnly: true` e `inferenceTeamUserIds` configurato, espone i profili nativi isolati dei membri abilitati alla chat diretta del team. Le tre chiavi YED1Z restano personali. Il coordinatore usa un solo profilo per la connessione scelta e lo stesso limite di concorrenza e credito per ogni membro che lo usa.

Il titolare collega e rinnova l’accesso ufficiale. Gli altri membri selezionano il modello in chat. Per Codex il profilo condiviso usa la quota inclusa e ricontrolla l’identità ufficiale. Se il profilo figura in `codexExtraCreditsProfiles`, il saldo extra può essere presente e il team può avviare un turno soltanto con quota inclusa osservata e residuo superiore alla riserva, che per quel percorso è almeno del 5%. Per Antigravity serve il percorso isolato `isolatedAntigravityText`. Claude usa il profilo ufficiale configurato sul coordinator con Utilizzo extra disattivato. Logout, rimozione, scadenze e blocchi del provider si riflettono su tutte le chiavi. Se un membro viene rimosso dall’elenco, una sua richiesta già in coda deve superare il nuovo controllo prima di partire.

Il coordinator aggiorna periodicamente il catalogo dei profili Antigravity attivi e legge le quote dei profili isolati con `agy usage --json`. Appena Google richiede la verifica dell’account, il titolare può aprire il collegamento ufficiale da YED1Z e ricontrollare lo stato. Il controllo delle quote può avvenire senza inviare domande al modello. [Quote della CLI Antigravity](https://antigravity.google/docs/cli/commands/usage/)

Con il modello locale predefinito configurato, una chat diretta prosegue sul locale dal 95% di utilizzo della quota ufficiale, con una riserva predefinita del 5%. Si applica l’eventuale soglia esplicita del modello. Il passaggio avviene prima di qualsiasi risposta o operazione e conserva cronologia, richiesta e provenienza. Per Antigravity le finestre Gemini e Claude/GPT si applicano ai rispettivi gruppi. Codex, Claude e Antigravity usano soltanto le quote comunicate dai provider. Le quote assenti restano sconosciute.

I rinnovi supportati passano dai runtime ufficiali. In VS Code il titolare può avviare `claude auth login --claudeai` dal pannello di connessione. Sul Web lo stesso pannello indica il comando da eseguire sul server che ospita la CLI. [Autenticazione Claude Code](https://code.claude.com/docs/en/authentication#check-when-a-stored-login-ends)

L’accesso interattivo non rimuove i vincoli di esecuzione. La modalità testuale Antigravity richiede `isolatedAntigravityText` e il preflight Bubblewrap; non viene attivata automaticamente dalla migrazione. Le missioni autorizzate riutilizzano questo trasporto isolato e gli strumenti del coordinator, compresi i ruoli di lettura. Il percorso legacy che concede direttamente un workspace alla CLI conserva i propri limiti. Il percorso testuale monta in sola lettura il file di credenziali della CLI e inoltra TLS verso host configurati: non va presentato come un’integrazione che non interagisce mai con lo storage delle credenziali. La sicurezza del filesystem non certifica il contratto del provider.

## Missioni native isolate: concessione separata

La chat condivisa non autorizza implicitamente una missione. `Account.isolatedMissionGrant` è un record amministrativo opzionale con `userIds`, `grantedBy`, `grantedAt`, `revision` e `binding`. Mancanza del record, elenco vuoto, configurazione cambiata o operatore non più idoneo producono un diniego. Il bootstrap espone soltanto `isolatedMissionAllowed: true` per l’operatore effettivamente autorizzato; non espone l’elenco del grant o l’impronta. Una creazione, modifica o connessione account ordinaria non accetta questi campi.

La UI **Account e connessioni → Missioni isolate** è riservata all’amministratore. L’API corrispondente è:

```http
GET /api/accounts/:id/isolated-missions
POST /api/accounts/:id/isolated-missions
Content-Type: application/json

{"userIds":["id-operatore-configurato"],"expectedRevision":0}
```

Il salvataggio confronta la revisione corrente, valida gli operatori del team e ricalcola l’impronta lato server. `userIds: []` revoca gli accessi e incrementa la revisione; una pagina amministrativa rimasta aperta non può ripristinarli con una versione vecchia. Per nuove concessioni sono necessari account `ready`, profilo nativo isolato, `includedUsageOnly: true`, `teamCloudSubscriptions: true`, appartenenza corrente a `inferenceTeamUserIds` e ruolo amministratore/operatore. Non sono ammessi segreti API, quarantene o metodi di autenticazione non supportati.

Il router distingue lo scope fidato `isolatedMission: true` da una selezione del modello. L’ammissione e ogni invio ricontrollano grant, ruolo e identità configurata. Il ciclo degli strumenti ripete il controllo prima degli effetti, anche dopo l’approvazione. I profili Claude e Antigravity restano fissi; un task non li trasforma in un pool `same-model`. Il grant lascia `delegate: false`: l’eventuale delegazione di task è gestita dal coordinator con i ruoli e budget della missione, senza consegnare credenziali ai figli. I ruoli possono lavorare su server SSH o cartelle editor tramite lo stesso esecutore attestato; il filesystem della CLI di inferenza non diventa il workspace.

Codex in missione usa il percorso di sola quota inclusa anche per il titolare autorizzato ai crediti extra nella propria chat diretta. Non si configurano ricariche, crediti o nuove chiavi. Claude Console a consumo non acquisisce missioni attraverso questa funzionalità. Le API compatibili OpenAI non ricevono lo scope di missione e continuano a escludere i runtime nativi.

Il grant è legato alla configurazione del profilo e non passa a un account creato successivamente. L’avvio di un nuovo login ufficiale gestito da YED1Z lo revoca prima di contattare il provider. Codex e Claude mantengono le rispettive verifiche native dell’identità; un intervento manuale esterno sulla directory Antigravity rimane un’operazione dell’amministratore del sistema operativo e richiede una nuova verifica. Il login non rimuove una quarantena del provider.

## Migrazione senza spostare credenziali

Gli account RC5 senza policy vengono arricchiti al primo accesso al catalogo. Per Antigravity la provenienza è `migration`, il metodo resta `unknown` e i permessi sono quelli personali conservativi. Non cambiano ID, proprietario, directory nativa, segreti, saldo o storico.

I grant storici sono conservati nel record per ispezione, ma non autorizzano più un collega a usare un profilo Antigravity personale. Il titolare può revocarli; non può crearne di nuovi. Le preferenze di progetto e le pool storiche non vengono riscritte silenziosamente: una scelta non più ammissibile viene spiegata e deve essere sostituita da una connessione autorizzata.

La procedura seguente documenta il cutover storico RC5 → RC6, prima dell’introduzione delle concessioni isolate. Per una release corrente si applicano anche la concessione e la qualifica descritte sopra:

1. Eseguire il backup offline previsto dal prodotto.
2. Inventariare gli account Antigravity, i titolari e le assegnazioni del progetto. La presenza di un dominio Workspace non dimostra una licenza Enterprise.
3. Configurare Gemini API o un endpoint consentito per i ruoli autonomi che prima usavano Antigravity consumer. Conservare il profilo personale per l’uso interattivo compatibile.
4. Verificare con due operatori che i vecchi grant non rendano il profilo visibile al collega, e che le pool non lo usino come fallback.
5. Provare una chat personale fissa, separatamente dalla missione con provider API. Se mancano runtime o sandbox, riportare il limite; non abilitare fallback non isolati.

Un rollback al codice RC5 non applica queste nuove policy, anche se i campi aggiunti restano nel database. Per mantenere la restrizione durante un rollback, disabilitare preventivamente i provider Antigravity nella configurazione del candidato RC5 e verificarne il catalogo prima di riaprire il traffico. Non cancellare profili o chiavi per eseguire il rollback.

## Quota, autenticazione e sospensione

`Account.accessIssue` distingue:

- `authentication`: accesso rifiutato, riparabile con nuova credenziale o login ufficiale. `PROVIDER_AUTH_REQUIRED` usa HTTP 502 per non confondere l’errore del provider con la sessione del portale.
- `service-disabled`: il provider ha esplicitamente disabilitato o sospeso il servizio.
- `terms-restricted`: errore esplicito relativo alle condizioni di accesso.

Gli ultimi due casi mettono l’account in quarantena persistente (`PROVIDER_SUSPENDED`, HTTP 403). Non generano retry né selezione di un altro account, anche se il messaggio è arrivato con HTTP 429. Una quota positiva, una risposta in volo riuscita, un nuovo catalogo o la sostituzione della chiave non cancellano la quarantena. Lo stato è riferito all’account che ha ricevuto l’errore; non disabilita arbitrariamente tutte le identità del provider.

Le error response HTTP e ACP sono classificate prima che i payload vengano scartati. Nel record persistono codice e messaggio generico, senza body, token o stderr. Una 429 ordinaria mantiene il comportamento quota/cooldown; non viene classificata come ban per deduzione.

Per il profilo Claude del titolare, il controllo automatico usa `claude auth status` senza generare un turno. Dalla versione 2.1.318 la CLI può riportare la fine prevista del login. La scheda suggerisce di rinnovarlo tre giorni prima, perché la sessione può terminare già in quella finestra. La CLI gestisce i propri token durante la validità della sessione. La scadenza definitiva o la revoca richiedono un nuovo accesso ufficiale. [Autenticazione Claude Code](https://code.claude.com/docs/en/authentication#check-when-a-stored-login-ends)

Durante un turno, YED1Z registra le percentuali e gli eventuali reset delle finestre di cinque ore e sette giorni che la CLI ufficiale comunica. I campi assenti restano ignoti. Un rifiuto esplicito registra il limite raggiunto e usa la data di reset comunicata, quando disponibile. [Eventi di limite Claude Code](https://code.claude.com/docs/en/agent-sdk/python#ratelimitinfo)

## Revisione esplicita di un accesso ripristinato

Per un endpoint HTTP senza lifecycle o risorse hardware registrate è disponibile:

```http
POST /api/accounts/:id/access-review
Content-Type: application/json

{
  "expectedIssueObservedAt": "data esatta restituita da account.accessIssue",
  "routeId": "ID di un modello dello stesso account",
  "note": "Evidenza della verifica con il provider e del ripristino"
}
```

La nota deve contenere almeno 20 caratteri. Serve il proprietario con ruolo operatore o amministratore; la delega di un account non delega il potere di ripararlo. Lo stato è confrontato prima e dopo l’invio, insieme a credenziale e configurazione. Due revisioni simultanee vengono serializzate.

La revisione rispetta quota e lease, invia **una** richiesta di testo allo stesso account/modello, senza strumenti e senza alternative, poi conserva una ricevuta `provider-access-review`. Se il provider rifiuta o la configurazione cambia, la quarantena resta. Soltanto una risposta valida rimuove l’issue; la policy di accesso resta invariata. Viene riverificata la chat: gli strumenti tornano `unknown` e richiedono una prova separata. Un esito storico positivo non viene inventato per la nuova credenziale.

La revisione non chiama endpoint privati delle quote. Non aggira un cooldown ancora valido. Una vecchia versione dell’issue riceve `ACCESS_REVIEW_CHANGED`; una connessione nativa o con risorse del cluster riceve `ACCESS_REVIEW_UNSUPPORTED` prima di qualsiasi invio.

### Procedura per profili nativi e nodi del cluster

Per questi casi la RC6 mantiene la quarantena. La sola discovery ACP non dimostra che l’inferenza sia stata riabilitata; un probe che aggirasse il lifecycle del nodo non sarebbe una prova corretta.

L’operatore deve conservare ID account, codice/data dell’issue e ricevuta di supporto; verificare lo **stesso** profilo nella CLI ufficiale o con l’amministratore del nodo, senza creare identità alternative; mantenere il provider escluso dalle missioni e proseguire sul provider API autorizzato. La riattivazione nel coordinator richiede una revisione operativa del runtime con un probe nativo/di nodo verificato. Questa consegna non include un comando per eliminare ciecamente l’issue dal database. Non usare una modifica SQL, un nuovo account o un rollback per far apparire risolto il problema.

## CON-01: capacità indipendenti

`POST /api/models/:id/verify` con `{}` esercita solo chat; con `{ "tools": true }` esercita solo la chiamata echo controllata. Il successo dei tool non promuove automaticamente una chat mai provata. Un rifiuto 400 dei tool aggiorna solo quella prova: la chat precedentemente verificata e il suo timestamp restano disponibili. Un errore di autenticazione o una sospensione rende invece entrambe non utilizzabili finché l’accesso non viene riparato.

Le prove restano legate a account, credenziale, modello e configurazione. Il cambio di chiave invalida i risultati precedenti. Cancellazione della verifica, cambio del contratto o un probe concorrente non possono salvare un risultato ormai obsoleto.

## Identità del client

Discovery, login Codex e backend nativi usano `NATIVE_CLIENT_INFO` con nome `yed1z`, titolo `yed1z Control Room` e versione da `src/version.ts`/`package.json`. Non dichiarano HaloForge, una vecchia versione o un altro editor. Questo identifica il client; non attesta la firma del binario installato né concede accesso a modelli non pubblicati dalla sessione.

## Prove ripetibili e limiti

```sh
node --test tests/provider-access-rc6.test.ts tests/connection-health.test.ts tests/connections.test.ts tests/verified-admission.test.ts tests/adapters-native.test.ts tests/routing.test.ts tests/facade.test.ts tests/isolated-mission-access.test.ts tests/web-isolated-missions.test.ts tests/team-orchestration.test.ts
```

La suite RC6 aggiunge HTTP reale su loopback, Store SQLite e processi ACP locali per policy, anti-escalation, migrazione, quote/enforcement, revisione CAS, credenziale Gemini API effettiva, separazione chat/tool e metadata della release. Le fixture non dimostrano che un account Google reale sia stato sbloccato né qualificano il contratto del team. Il collaudo del runtime ufficiale installato, della sandbox sul coordinator e dei piani effettivi resta nel handoff sul cluster.
