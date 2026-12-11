# Completamento delle capacità dell’harness

**Stato: candidato applicativo qualificato; browser amministrativo e qualifica di produzione ancora da completare.** L’utente ha richiesto il completamento dei tre blocchi residui e del collaudo aggiuntivo dopo la consegna `bd1e9a55b52f70863189f85c9e63275b974656db`. La baseline distribuita è il runtime `53e561c8411bcca4f89387eb905179a7a66733615bf037330c68205ab5b04792`, costruito dai sorgenti `7f7c0115480b28f4e135ca8777467b4885fdbc06`. Le sue 1.196 prove e i precedenti scenari reali restano evidenze della baseline, non del nuovo candidato.

## Stato verificato prima del cutover

**Aggiornamento operativo, 11 dicembre alle 12:25 Europe/Rome:** sito pubblico e loopback sono sul candidato sotto, con sei puntatori dei runner aggiornati in modo coordinato. Chiavi persistenti, alias Cooper, registro e autorizzazioni delle macchine sono invariati; backup verificato. I grant di missione sui tre profili cloud già attivi sono stati applicati ai tre operatori tramite API amministrativa con revisione e rilettura. Sono riuscite letture reali HTML IANA e PDF W3C con hash e testo osservato. Su indicazione dell'utente, il browser JavaScript viene trattato come capacità **indisponibile**, con prova negativa del renderer effettivo (`WEB_BROWSER_UNAVAILABLE`, zero richieste documenti); non è certificato come funzionante. Il suo verificatore ha ulteriori correzioni offline, ma non sono stati richiesti altri tentativi amministrativi. Il collaudo dei provider e l'attivazione dell'estensione proseguono separatamente.

Il candidato congelato proviene da `57d5e116f7a0242be69380805e7f20213a2b9574`: runtime `4b6279b551245dc4ac09c943162e430393cd71157efa39018badb5aaf1b21431`, VSIX `814d65f67f316effa3a519cfe82b5f652a63f04f9916ea2f339ee7a7c23a878e` e runner `9fecdeb4e7c8b25176718795c1cb6aaff698d2e0ef2350bc53f6c55e08233062`.

- `check`, smoke e packaging: **1.241/1.241 test**, senza salti; CI del sorgente superata.
- Interfaccia Chromium reale: **71/71 controlli**, senza errori client o richieste fallite.
- Riproduzione dei bundle e sequenza baseline → upgrade → rollback → riapplicazione: superate su istanze isolate, conservando dati e ricevute sintetici.
- Desktop Linux reale: **P1/P2/S2 superati**, con ricerca file, comando confinato, diniego, cancellazione, revoca e ripresa SSE senza ripetere l'effetto. Approvazioni gestite dalla fixture, nessuna generazione LLM reale attribuita a questa prova.
- SSH: sei registrazioni su quattro macchine hanno superato il probe delle capacità del nuovo runner; **quattro canary filesystem su quattro** superati e file sintetici rimossi. I puntatori di produzione non sono stati cambiati.

La migrazione del browser Chromium 160.0.8195.19 ha superato avvio, sandbox nativa, limiti di risorse e inaccessibilità di file/rete host, ma ha ripristinato l'installazione precedente perché l'inspector pretendeva capacità zero anche dal processo zygote. Il [codice ufficiale della stessa versione](https://github.com/chromium/chromium/blob/160.0.8195.19/sandbox/policy/linux/sandbox_linux.cc#L621-L654) mantiene intenzionalmente `CAP_SYS_ADMIN` nel namespace utente ulteriormente annidato dello zygote. Il verificatore corretto richiede eseguibile installato, ruolo, parentela dei namespace, mappe UID/GID ristrette, profilo AppArmor e `NoNewPrivs`; tutti gli altri processi devono avere capacità zero e i renderer un filtro seccomp. Le **50 prove dedicate**, inclusi 48 casi negativi, sono superate; insieme alla suite applicativa il totale è **1.291/1.291**. Queste prove non sostituiscono la nuova ispezione amministrativa dei processi effettivi.

Restano da concludere il browser installato e la lettura pubblica PDF/JavaScript, l'attivazione coordinata di sito e runner, i grant amministrativi delle missioni per i tre operatori, i quattro provider nella medesima conversazione, ricerca nativa, SSE pubblico/privacy, compatibilità API Cooper e riavvio verificato dell'estensione originale. Non sono ancora risultati di produzione del nuovo candidato.

## Ambito e responsabilità

| Blocco | Risultato da consegnare | Responsabilità di verifica |
| --- | --- | --- |
| Terminale e PC | Comandi concreti autorizzati, con executable, argomenti e directory, più ricerca per nome e comandi sul runner del PC. | Runner, coordinator, sessione editor e UI di approvazione devono concordare su identità, proposta e risultato. |
| Web esteso | Documenti PDF e pagine JavaScript consultabili attraverso il medesimo registro delle azioni. | Trasporto pubblico controllato, isolamento effettivo del parser/browser, limiti di risorse e prove della pagina estratta. |
| Missioni CLI | Il modello riceve soltanto strumenti realmente montati; chat e missioni usano gli stessi contratti dove il trasporto lo permette. | Inventario, callback, esecuzione, account e quota. Un test della chat non certifica la missione. |
| Collaudo aggiuntivo | Quattro provider nella stessa conversazione, ricerca nativa osservata e riconnessione reale. | QA indipendente, browser e VS Code effettivi, API pubbliche ordinarie e ricevute del candidato congelato. |

Gli account disconnessi e i grant esistenti non vengono modificati per far riuscire il collaudo. Il codice non può dichiarare sandbox un semplice `cwd` o un elenco di argomenti. La concessione automatica attuale non deve autorizzare implicitamente la nuova capacità di comando.

## Matrice di accettazione

Ogni riga deve registrare commit sorgente, digest candidato, ambiente, controllo effettivamente eseguito ed esito. Lo stato iniziale di tutte le righe seguenti è **da eseguire**.

| ID | Percorso positivo | Confine o fallimento obbligatorio | Evidenza |
| --- | --- | --- | --- |
| T1 | Proposta strutturata di un comando non presente nelle ricette, approvazione concreta, esecuzione sul server e `cwd` attestati. | Nessun effetto prima della decisione; ruolo non idoneo; comando o directory cambiati dopo la proposta. | Proposta approvata, hash degli argomenti, runner, exit code, output, stato finale. |
| T2 | Comando nella sottocartella della conversazione, con argomenti Unicode e spazi preservati. | Percorso fuori ambito, radice sostituita, alias di un’altra macchina, directory riservata. | Identità macchina/directory e confronto esatto degli argomenti. |
| T3 | Comando interrotto entro deadline e uscita non zero distinguibile dal successo. | Revoca durante l’attesa; cancellazione; perdita del client dopo l’avvio; output eccessivo. | Journal durevole, limiti osservati, effetto noto o incerto senza replay. |
| T4 | Ricette esistenti e relative autorizzazioni continuano a funzionare. | La modalità automatica preesistente non concede il nuovo terminale senza policy esplicita. | Regressioni legacy e diniego senza effetto. |
| P1 | `find_files` trova un file annidato nel PC con percorso e copertura espliciti. | Symlink fuori root, ambiguità, file assente, sessione editor scaduta. | Risultato effettivo del runner desktop; nessuna enumerazione su altro host. |
| P2 | `run_command` sul PC usa la sessione attendibile e la cartella associata. | Finestra non attendibile, Remote SSH non equivalente al PC, proprietario differente, chiave/sessione revocata. | Vero extension host, proposta/decisione/risultato e contenuto del marker. |
| W1 | PDF pubblico scaricato, estratto e citato con pagina o intervallo leggibile. | PDF invalido, cifrato o senza testo; limite di byte, CPU, memoria e tempo. | Hash dei byte, formato, estrattore, testo osservato e limite esplicito. |
| W2 | Pagina pubblica che richiede JavaScript restituisce il contenuto generato. | Risorse private, metadata, redirect, websocket, service worker, download e protocolli non ammessi. | Browser isolato, destinazioni delle richieste consentite/respinte, DOM finale e fonte. |
| W3 | Il rendering non usa cookie, profili o credenziali dell’operatore. | Il contenuto web non può raggiungere file locali o servizi interni, né ampliare l’inventario. | Profilo effimero, confine di rete verificato, assenza di persistenza e cleanup del browser. |
| M1 | Missione CLI locale usa lettura, ricerca, comando approvato e callback web realmente montati. | Callback mancante, output in prosa che imita strumenti, errore del provider dopo un effetto. | Inventario inviato, callback osservate e ricevute del runner. |
| M2 | Missione cloud compatibile conserva account, proprietà, quota e destinazione. | Account condiviso autorizzato alla sola chat non diventa autorizzazione alla missione. | Decisione di ammissione; capacità mancanti restano dichiarate. |
| C1 | Qwen → Antigravity → Claude → Codex → Qwen nella stessa conversazione e directory. | Nessuna sostituzione di chat, cartella o account per nascondere un esito negativo. | Identico conversation ID, destinazione attestata e ricevute correnti per ogni passaggio. |
| C2 | Ricerca nativa Claude, Codex e Antigravity produce attività e fonti osservate. | Il fallback del coordinator non viene attribuito al provider nativo. | Provenienza dell’operazione nativa, rotta/account/task coerenti e fonti della ricevuta. |
| S1 | Browser pubblico perde la rete durante un turno, si riconnette e mostra il risultato canonico. | Nessun nuovo POST del messaggio e nessuna seconda esecuzione dell’effetto. | EventSource reale, disconnessione/riapertura, run/message/receipt ID invariati, hash e conteggio effetti. |
| S2 | VS Code riprende lo stream con il cursore osservato e aggiorna la chat. | Stream terminato, frame frammentato, replay e cambio d’identità. | Extension host reale, endpoint `/api/events`, cursor e risultato senza duplicati. |
| S3 | Un altro utente non riceve testo o ricevute private durante il replay. | Accesso API 404, revoca della sessione attiva, grant superato. | Stream autenticati separati; test HTTP di revoca e confronto della proiezione autorizzata. |
| R1 | Pacchetto riproducibile, upgrade/restore, sito e VSIX coerenti. | Candidato diverso da quello testato, backup incoerente, effetti incerti prima del riavvio. | Build/check/smoke/VSIX, digest, manifest, attivazione effettiva, CI finale. |

## Catena operativa proposta

La conversazione principale usa l’operatore **Math** se il preflight conferma i quattro provider già autorizzati. Questo mantiene Codex nella politica condivisa con sola quota inclusa e permette il passaggio fra i quattro provider nella medesima chat. La disponibilità degli altri provider va osservata prima dell’invio; nessun login o riattivazione è implicito nel piano. Se il preflight non conferma questa combinazione, si conserva il blocco e si sceglie una configurazione autorizzata senza alterare la policy.

Il preflight in sola lettura dell’11 dicembre alle 11:07 Europe/Rome ha confermato per Math le quattro rotte della baseline come `ready`: Qwen locale, Antigravity personale già attivo, Claude condiviso e Codex condiviso isolato. Codex riportava l’87% residuo con riserva al 5%; le altre quote erano ignote e non sono state stimate. Non sono state eseguite generazioni o modifiche della configurazione. Il primo controllo QA richiedeva erroneamente un campo privato di idoneità Codex nel bootstrap condiviso; la proiezione espone invece la policy interattiva, mentre l’idoneità inclusa è ricontrollata dal coordinator al dispatch. Il rapporto negativo è conservato con la correzione del controllo. Questa osservazione non certifica la futura ammissione o il nuovo candidato.

I dati cloud sono sintetici in una directory temporanea dedicata. L’eventuale contenitore interno viene creato privato tramite API ordinarie per evitare che documenti di chat esistenti entrino nel contesto. Lettura, creazione, patch, comando, diniego e rilettura confrontano i byte integrali prima dell’approvazione e dopo l’effetto. Un marker scritto dal comando deve comparire una sola volta.

La prova di rete interrompe soltanto il client di collaudo. Il turno continua sul coordinator. Il browser usa la pagina pubblica e l’autenticazione ordinaria: non vengono sostituiti bootstrap, risposte JSON o stream con fixture. Il recupero deve aggiornare messaggi e ricevute reali, senza reinviare il messaggio. Le catture pubblicabili mostrano esclusivamente la chat sintetica.

Il terminale proposto richiede un confine OS effettivo. Il candidato iniziale mira a Linux con sandbox verificato. Su Windows la ricerca e gli strumenti sui file devono essere qualificati separatamente; un comando non può essere eseguito senza confinamento per dichiarare una parità inesistente. Una piattaforma priva del confine richiesto deve mostrare la capacità indisponibile e il rimedio, senza fallback implicito alla shell.

Le ricerche native usano argomenti pubblici preregistrati e budget limitati. Un esito privo dell’attestazione nativa viene registrato come fallback o fallimento della prova nativa, anche quando il risultato finale è utile. PDF e JavaScript hanno prove deterministiche separate dalla disponibilità del sito pubblico scelto per il collaudo.

## Controlli SSE già presenti e lacuna della baseline

Il server in [event-stream.ts](../../src/server/event-stream.ts) accetta `Last-Event-ID` o `after`, rivalida credenziale e accesso per ogni frame e segnala il replay troncato oltre 500 eventi. Il browser in [api.ts](../../web/api.ts) usa `EventSource` e filtra gli ID duplicati; l’app aggiorna la proiezione canonica alla riconnessione. Il client VS Code riprende con il cursore dopo l’interruzione.

Le fixture [server-boundaries-rc5](../../tests/server-boundaries-rc5.test.ts) coprono revoca di chiave e sessione attive; [web-continuity](../../tests/web-continuity.test.ts) verifica l’aggiornamento della chat anche senza un evento rigiocato. Il precedente controllo visivo della produzione usava invece un proxy GET che escludeva `/api/events`: il suo esito positivo non certifica la riconnessione reale. Questa release deve colmare la lacuna con S1–S3.

## Pubblicazione

La nuova qualifica conserva gli helper e i rapporti della baseline invariati. Ogni tentativo registra un journal esclusivo prima del primo effetto; un’interruzione richiede riconciliazione, non il rilancio cieco dello script. I dati sintetici necessari alle verifiche visive rimangono fino alla loro conclusione. La pulizia rimuove soltanto gli oggetti elencati nel nuovo journal e non cancella directory o progetti condivisi.

Il verbale finale deve sostituire lo stato «da eseguire» con risultati effettivi, distinguendo test deterministici, modello reale, SSH, browser, editor, upgrade e produzione. Commit/push, riavvio del sito e dell’estensione e CI chiudono il rilascio soltanto dopo queste prove.

## Autorizzazione delle missioni native

Il candidato introduce una concessione amministrativa distinta dalla chat condivisa. La concessione manca per impostazione predefinita e riguarda account, operatori correnti del team e configurazione del profilo isolato. `Account.isolatedMissionAllowed` nel bootstrap è una proiezione calcolata per l’operatore; non può essere scritto dal client e non costituisce da solo l’autorità di esecuzione.

L’amministratore apre **Account e connessioni → Missioni isolate**, sceglie i singoli operatori e salva una revisione verificata. L’API dedicata è `GET/POST /api/accounts/:id/isolated-missions`; la scrittura richiede `userIds` ed `expectedRevision`. Il record conserva autore, data, revisione e impronta della configurazione. Una revoca vuota conserva la revisione per impedire che una finestra vecchia ripristini gli accessi. Nuove identità non ereditano il grant; l’avvio di un nuovo login ufficiale gestito da YED1Z lo revoca prima di contattare il provider. Codex e Claude mantengono le rispettive verifiche di identità native; una modifica manuale esterna al profilo Antigravity resta un’operazione amministrativa del sistema operativo e non simula un evento di login del portale.

Il percorso richiede `includedUsageOnly`, `teamCloudSubscriptions`, team corrente, profilo isolato attivo e assenza di quarantena o credenziali API. La concessione non abilita Claude Console a consumo e non concede credenziali al modello o ai task. Claude e Antigravity conservano l’account fisso senza rotazione implicita. Codex forza il percorso di sola quota inclusa anche quando il titolare può usare crediti extra nella propria chat diretta. Coda, ammissione e ogni giro d’inferenza rivalidano il grant; la revoca blocca ulteriori chiamate. Il coordinator mantiene i controlli separati sui ruoli, gli strumenti, le approvazioni e il workspace.

Prove locali eseguite sui sorgenti in lavorazione dell’11 dicembre, da ricondurre al candidato congelato nel collaudo finale:

- `isolated-mission-access.test.ts` e `web-isolated-missions.test.ts`: **11 prove superate**, con HTTP loopback e Store reale; UI Web ed editor in JSDOM. Coprono concessione amministrativa, conflitto di revisione, proiezioni contraffatte, revoca fra due invii, nuovo login, account fisso SSH, quota inclusa del titolare Codex e diniego Console. Non contattano provider commerciali.
- `provider-access-rc6.test.ts`, `interaction.test.ts` e versione iniziale della nuova suite grant: **91 prove superate**; regressioni su ACL, quote, routing, contesto e assenza di replay dopo effetti.
- `web.acceptance.test.ts`, `web-isolated-missions.test.ts`, `team-orchestration.test.ts`: **135 prove superate**, comprese missioni CLI fixture con strumenti comuni. JSDOM e processi sintetici non attestano un browser o un runtime commerciale reale.
- TypeScript: verifica senza errori durante questa iterazione. La qualifica completa `check/smoke/VSIX` resta del rilascio finale.

La successiva verifica dei ruoli ha trovato anche un diniego nel salvataggio del profilo squadra: la UI poteva mostrare un modello autorizzato mentre il backend richiedeva ancora la vicinanza fisica della CLI al workspace. Il salvataggio ora riconosce il grant isolato per SSH, ruoli Antigravity di lettura e writer Claude; i vincoli preesistenti restano per i profili senza grant. I tre nuovi casi HTTP sono superati. L’esecuzione finale di `isolated-mission-access.test.ts` insieme a `team-orchestration.test.ts` ha completato **38 prove**; la suite squadra include **27 prove**, fra cui revoca del grant durante la risposta e dopo la proposta in attesa di approvazione. Questi conteggi comprendono prove già citate e non vanno sommati.

Il piano live preparato usa una sola conversazione privata di Math su **Server-Prod-GPU**, parametrizzabile con l’ID della registrazione. Il contenitore interno privato è nuovo, così il collaudo non eredita artifact e ruoli di conversazioni reali. La preparazione dei soli file sintetici passa dal runner registrato e viene annotata separatamente dalle operazioni dei modelli. Prima dell’inferenza lo script confronta il digest del runner SSH con quello del candidato e richiede il probe positivo di sandbox/capacità. Esegue cinque letture nuove nella sequenza Qwen → Antigravity → Claude → Codex → Qwen, tre ricerche native osservate e una missione Claude isolata con approvazioni concrete di scrittura/comando. Un fallback web utile non supera il criterio di ricerca nativa. Nessun grant, login, riavvio o cancellazione viene effettuato da questo helper. Lo script è preparato e ne è stata verificata soltanto la sintassi; non costituisce una prova di produzione.

Il verbale di release deve comprendere anche gli hash esterni del browser, del launcher e del profilo AppArmor effettivamente qualificati. Il loro provisioning non è attestato dal solo digest del bundle applicativo; le prove finali devono identificare il confine OS installato insieme a sorgenti, runtime, runner e VSIX.

Nessuna concessione di produzione è stata attivata durante questi controlli; le righe M1/M2 e C1–S3 richiedono ancora le prove effettive del candidato.
