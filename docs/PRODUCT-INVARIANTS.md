# Invarianti di prodotto yed1z

Questa è la memoria normativa degli obiettivi del titolare, non un elenco di funzioni già collaudate. Per sapere cosa è implementato, distribuito o ancora limitato leggere [HANDOFF.md](../HANDOFF.md), il suo documento operativo corrente e le prove riferite al candidato. Le istruzioni esplicite più recenti dell’utente prevalgono; una nuova decisione accettata va riportata qui senza cancellare la provenienza delle precedenti.

## Il lavoro quotidiano che deve riuscire

1. L’utente sceglie il progetto e riconosce la macchina e la cartella del workspace.
2. Sceglie il modello orchestratore; il coordinator seleziona un account autorizzato e disponibile.
3. Invia un prompt semplice, mantenendo il controllo diretto, oppure un piano per una missione.
4. Osserva la squadra formarsi, le dipendenze, le attese, l’esecuzione e le revisioni. Può approfondire messaggi tra agenti, strumenti, diff e prove.
5. Interviene con steering, pausa o cancellazione nei confini consentiti; il cambiamento resta nello storico.
6. Riceve una consegna concreta, rintracciabile e verificata, la prova e prosegue dallo stesso progetto anche cambiando client o modello.

Web e pannello yed1z in VS Code usano bordi squadrati per i controlli, i pannelli e i messaggi. Su una stessa riga pulsanti, icone, etichette e campi condividono il centro verticale. Nel pannello stretto i controlli vanno a capo in gruppi leggibili. La forma dei quadranti rappresenta la misura del sensore. Le bolle delle richieste utente si adattano al contenuto e si allineano a destra, anche nel pannello VS Code. Le risposte dei modelli occupano tutta la colonna di lettura durante e dopo lo streaming.

Dal composer, un operatore sceglie le approvazioni per la prossima missione. La modalità manuale presenta le decisioni in chat. La modalità automatica copre le modifiche e le ricette di comando autorizzate. Il rilascio ha una decisione separata e può essere configurato in modo esplicito nelle impostazioni della missione. La scelta vale per la conversazione e si consuma con l’avvio della missione.

Una risposta «l’ho fatto» senza file, artefatto o prova non soddisfa una richiesta di implementazione. Una futura notifica esterna richiede un canale configurato e l’autorizzazione applicabile; non è implicita nella chiusura della missione.

## Proprietà, macchine e confini

- L’autore può condividere il titolo e il testo di una conversazione con i membri del progetto, inclusi i lettori, e renderla nuovamente privata in qualsiasi momento. Chat preesistenti, nuove conversazioni e rami partono privati. L’accesso in lettura segue la visibilità corrente e l’appartenenza al progetto. Scrittura, bozze, allegati, strumenti e accesso alle missioni conservano i propri permessi.
- L’identità applicativa è personale. Il creatore possiede il progetto e può aggiungere developer; conversazioni, Journey, task, decisioni e consegne appartengono a quel progetto. Un account del provider condiviso non sostituisce l’identità dell’operatore che agisce.
- Un workspace identifica **macchina/esecutore e percorso canonico**, con proprietario e grant. Il progetto può essere sul coordinator o su un server SSH. Un alias, un nome di cartella o una connessione Remote SSH aperta sul PC non provano che il coordinator operi nella stessa directory.
- In VS Code ogni richiesta parte dalla root della finestra corrente, senza selettore o riapertura. Con più root si usa quella del file attivo, con la prima come predefinita. Il coordinator verifica l’identità della macchina, il percorso e i permessi del runner. Se la root è diversa dalla destinazione salvata, vale soltanto per quel lavoro. I modelli via API possono ispezionare e modificare i file consentiti, con prove sulle modifiche effettive. Le ricette e i runtime nativi legati al progetto richiedono la loro destinazione verificata. Web e VS Code gestiscono server e destinazioni condivise con gli stessi permessi e controlli del coordinator.
- Nell’elenco della Home, un progetto senza cartella è una sola riga. Dopo l’apertura del progetto, **Imposta cartella predefinita** è disponibile nella schermata delle conversazioni e nella barra laterale. Esplora file e Git indicano il blocco quando manca un progetto aperto.
- La selezione deve offrire cartelle reali, percorso copiabile e associazione verificata. L’host VS Code propone la propria cartella; il coordinator verifica identità, percorso, autorizzazioni, sovrapposizioni e quarantena. Non spostare o riassegnare automaticamente i progetti esistenti.
- Condividere un progetto concede l’accesso alla sua cartella. Condividere la lettura di un server non concede nuovi binding, comandi o scritture su altre cartelle. Anche alias e percorsi padre/figlio devono rispettare le stesse barriere fisiche.
- Il coordinator resta autorevole per autenticazione, contesto, routing, risorse, autorizzazioni ed effetti. Il client invia proposte validate; testo di progetto, memoria, tool output e webview non si concedono autorità da soli.

## Modelli, account e risorse

- **Scegliere un modello non significa scegliere un account.** Il picker raggruppa per provider e riunisce gli account dello stesso modello dentro ciascun provider. La rotazione automatica di quel modello usa gli account autorizzati della fonte scelta. Quote, priorità, deleghe e preferenze degli account hanno una sezione dedicata.
- Quando un modello Antigravity ha un solo profilo personale utilizzabile, il picker di chat lo seleziona direttamente. Se la conversazione ha già un profilo personale fissato e quel profilo espone il modello scelto, usa lo stesso accesso. Chiedi una scelta esplicita solo quando ci sono più identità utilizzabili senza un profilo valido già fissato o quando va attivata una rotta archiviata.
- YED1Z amministra il catalogo e l’infrastruttura di inferenza dal coordinator. I motori locali autorizzati sono condivisi fra funboy, Cooper e Math. I nomi degli operatori compaiono sulle richieste e il coordinator usa i rispettivi ID per attribuzione e permessi. L’accesso cloud per tutto il team richiede abilitazioni del provider per gli operatori. Gli abbonamenti individuali restano associati al titolare.
- La chat mostra il modello e il provider effettivi di ogni risposta. Un saluto in Chat diretta con modello selezionato chiama quel modello. La Control Room continua a rispondere direttamente alle domande sullo stato e sulle consegne osservate.
- Il coordinator blocca le sorgenti cloud HTTP a consumo, le chiavi API cloud e la gestione delle ricariche tramite l’harness. Il cluster usa endpoint locali dichiarati dal coordinator. Codex ammette il titolare in una chat isolata attraverso il login ufficiale e rilegge la quota prima del turno. Per un profilo Codex esplicitamente autorizzato dal titolare, il saldo dei crediti extra può essere usato secondo le impostazioni OpenAI dell’identità confermata. Gli altri profili conservano il limite alla quota inclusa. Antigravity personale usa il sandbox con gli extra disabilitati. Claude Code può servire la chat testuale del titolare attraverso il binario ufficiale sul coordinator con profilo privato, identità verificata prima dell’invio e Utilizzo extra disattivato su Anthropic. Il profilo resta escluso da deleghe, missioni, rotazione e API di inferenza. Il terminale personale e Remote Control restano disponibili.
- La selezione del team offre fino a tre modelli per Codex, Claude e Antigravity, con profili leggero, bilanciato e forte. I modelli locali restano disponibili. Il catalogo originale e le rotte salvate restano consultabili per operazioni e storico. La scelta automatica per richiesta parte da una categoria di lavoro e rispetta account, capacità e permessi; un classificatore locale può suggerire solo la categoria.
- Codex, Claude e Antigravity hanno una riserva predefinita del 5%. Al 95% di utilizzo di una finestra applicabile, le nuove chat dirette passano al modello locale configurato e mostrano un avviso. Il coordinator si basa sui dati delle CLI ufficiali. Una quota assente resta sconosciuta e le stime manuali sono escluse per questi abbonamenti.
- Per le missioni Auto il coordinator può preferire Qwen4 35B A3B locale per elaborare il piano. Deve rispettare visibilità, capacità e disponibilità. Il modello scelto esplicitamente dall’operatore prevale. I ruoli della squadra conservano i propri modelli.
- Qwen4 35B A3B locale è la base delle conversazioni Auto del team. Le nuove chat ereditano le regole del progetto, mentre le conversazioni esistenti conservano la propria scelta. Il coordinator considera specialisti e finestre più ampie tra le alternative autorizzate per la richiesta. L’API Copilot conserva un default indipendente.
- La UI mantiene l’attesa sul modello locale scelto. L’operatore può uscire dalla coda e recuperare la domanda per inviarla con un’altra rotta. Il coordinator mantiene i limiti di concorrenza anche quando Web, VS Code e API esterne servono utenti diversi.
- Nel catalogo e nel selettore chat ogni provider ha la propria sezione. Per i provider locali mostra la macchina o il gruppo di macchine e il dispositivo dichiarato. Il posizionamento fisico è informativo e la prenotazione continua a seguire le risorse configurate.
- La scelta automatica considera quote osservate, riserve, cooldown e ammissioni. Distingue saldi osservati, stime e dati ignoti. Usa soltanto alternative autorizzate; dopo testo o effetti parziali non ripete automaticamente il lavoro su un altro account o modello.
- L’installazione del team usa Codex CLI, Antigravity CLI, Claude Code CLI e inferenza locale, inclusi i motori sugli altri nodi. I provider cloud HTTP storici, incluso GemRouter, escono da catalogo, discovery e routing. Le conversazioni con una rotta ritirata tornano alla scelta automatica per i nuovi turni e conservano le prove storiche. Catalogo, chat, tool, cancellazione e metriche sono capacità distinte.
- Mantenere aggiornate le CLI ufficiali gestite dal servizio. Verificare i candidati prima di adottarli, conservare i profili account e una versione ripristinabile. I lavori in corso completano con il runtime già avviato.
- La UI offre azioni orientate alla persona. Aggiungere, modificare, ricollegare e rimuovere un account sono operazioni diverse. Il coordinator controlla automaticamente accesso e catalogo e pubblica il risultato. Usa il nome suggerito dal login quando manca un nome scelto.
- Nell’accesso Antigravity la conferma OAuth, il catalogo della CLI e l’idoneità alla chat sono osservazioni distinte. Quando Google chiede una verifica separata, il titolare ottiene il collegamento ufficiale della CLI e può ricontrollare l’account senza ricominciare OAuth o consumare una chiamata al modello. Il collegamento è temporaneo e visibile al solo titolare.
- Il titolare può rimuovere una connessione intera con conferma da Web o VS Code. Lo storico conserva i riferimenti al provider e alle richieste già eseguite. L’operazione rispetta account altrui, lavori in corso e fonti vincolate all’infrastruttura o al gateway pubblico.
- Ordine, etichette SOTA/FAST/LOCAL/NSFW e preferenze di costo derivano da metadata o policy esplicite. Non trasformare preferenze sui modelli in misure inventate. I modelli locali restano parte dell’orchestrazione; un rifiuto non autorizza replay di effetti o estensione dei permessi.
- Catalogo e selettori raggruppano i modelli cloud per provider e quelli locali per macchina di inferenza. Un modello distribuito compare sotto il gruppo delle macchine che lo eseguono insieme. Un host che serve CPU e GPU ha una sezione comune. Collegamenti senza una collocazione dichiarata restano riconoscibili.
- Web e VS Code distinguono inferenza cloud e locale con testo e icone nel picker, nel catalogo e nelle risposte. La posizione del workspace è indipendente dalla sede di inferenza. Un endpoint generico resta senza origine assegnata finché il provider non la dichiara.
- In Web e VS Code la cronologia distingue richieste, risposte di YED1Z e messaggi del servizio mediante etichette e spaziatura. L’intestazione della richiesta riporta l’autore registrato. Quella della risposta mostra il provider, il modello e la sede dell’inferenza. I messaggi raccolgono le azioni autorizzate nel piè di pagina e mostrano le misure del turno su richiesta.
- La cronologia mostra modello ed esito nel messaggio pertinente. Il pannello Squadra riunisce i dettagli di esecuzione, le risorse e lo stato delle missioni. La chat diretta mostra la risposta in corso nella cronologia.
- Percorso, gestione del team e Cluster sono disponibili in Squadra. Il menu della conversazione riunisce visibilità, esportazione, contesto e creazione di un ramo. Prima di aprire un ramo si vedono la conversazione sorgente e l’ultimo messaggio incluso. Nel ramo il collegamento al punto di partenza rimane raggiungibile mentre si scorre la cronologia e rispetta l’accesso alla conversazione sorgente.
- Nodi di inferenza, target di esecuzione e destinazioni di rilascio sono entità diverse. Strix distribuito e CUDA indipendente mantengono i rispettivi domini di esclusività. Timeout o trasporto perso non provano la fine del calcolo.
- L’accesso API autorizzato di Cooper è un requisito di produzione. La configurazione Copilot esistente usa `qwen38-uncensored-gufo` su `inference.yed1z.ai/v1/chat/completions`. Il gateway conserva chiavi, alias, capacità e formato JSON/SSE. Una richiesta per Qwen in standby attende la risorsa condivisa e avvia il modello richiesto dopo l’ammissione. Il bridge osserva l’esito di una generazione già ammessa anche quando il client si scollega. Un esito del motore privo di conferma resta soggetto alla quarantena esistente.

## Agenti, contesto e consegna

- Squadre e ruoli sono definiti dal progetto e dal piano, con budget, dipendenze e limiti osservabili. Non ridurre il prodotto a tre agenti fissi. Il numero di task logici non equivale al numero di inferenze simultanee.
- I writer restano seriali finché il percorso concreto non dispone di isolamento per task, integrazione controllata e verifiche sul candidato comune. Una capacità locale verificata non dimostra la stessa capacità SSH.
- Conversazioni e checkpoint sono canonici nel coordinator. Cambio di modello/account/client conserva intento, correzioni, fonti e lavoro aperto. Rendicontare le omissioni di contesto e mantenere originali e coppie tool-call/result. Una sintesi non diventa memoria condivisa approvata né autorizzazione ai tool.
- Chi ha inviato una richiesta nella propria chat può correggerla e reinviarla nella stessa conversazione. La risposta riparte dall'intento corretto, con il prefisso precedente come contesto. La cronologia sostituita resta privata e le attività concluse sono rintracciabili dalle prove del progetto. Le attività aperte vanno concluse prima di riscrivere il thread.
- Review, test e approvazione riguardano il candidato identificato. La consegna collega richiesta, piano, tentativi, fonti revisionate, diff, verifiche, artefatto, approvazione e release. Health e rollback attestano la versione effettiva; HTTP 200 da un altro artefatto non basta.
- Gli effetti incerti mantengono quarantena e ricevute attraverso nuovi run, alias, progetti e restart. Nessun replay cieco, cancellazione di journal o riduzione della generazione per superare un blocco.

## Superfici diverse, continuità comune

Il portale Web, le dashboard e l’estensione VS Code usano il nome YED1Z. Le due superfici usano il logo trasparente da `web/logo.png`. L’estensione mantiene l’identificativo `funboy.haloforge` per gli aggiornamenti e il recupero delle preferenze e credenziali esistenti.

| Superficie | Responsabilità dell’interfaccia |
|---|---|
| Web desktop | Control Room condivisa per progetto, chat, squadra, navigazione, impostazioni, server e cartelle del coordinator. La dashboard hardware resta alla radice del sito. |
| Web mobile | Stessa Control Room con pannelli e controlli adattati alla larghezza e al touch. |
| VS Code | Stessa Control Room responsive. L’integrazione dell’editor usa il bridge per la root aperta nella finestra, le credenziali protette e i comandi nativi di Explorer, Source Control e Remote Explorer. |

**Engine Room** nella barra superiore apre la dashboard hardware del gateway nel browser. La conversazione resta aperta.

Web e VS Code montano la stessa interfaccia dallo stesso bundle. A pari larghezza, lingua, tema e autorizzazioni usano gli stessi controlli, icone, etichette, opzioni e comportamenti. Le differenze di piattaforma riguardano il collegamento al gateway e le integrazioni dell’editor. Ogni finestra mantiene la propria navigazione, mentre progetti, conversazioni, bozze e preferenze applicative seguono l’identità autorizzata.

Durante l’avvio entrambi i client mostrano soltanto il caricamento fino a quando la prima schermata è pronta. La Home consente di creare o scegliere un progetto e di entrare in Tutte le impostazioni. Home, scelta della conversazione e impostazioni condividono la larghezza utile. Le azioni della Home si dividono la riga sopra l’elenco. Il proprietario e gli amministratori possono rinominare il progetto conservandone ID, cartella e conversazioni. Per eliminare il progetto dalla Control Room occorre una conferma esplicita in una finestra che identifica il progetto. Il riepilogo distingue i dati del progetto dai file di lavoro che restano sul server. Le operazioni ancora aperte o da riconciliare vanno risolte prima della rimozione.

Su `/control`, senza una sessione, è visibile soltanto il dialogo di accesso con chiave personale. Il monitor hardware pubblico è disponibile alla radice del sito.

Dopo la scelta del progetto si può creare o riprendere una conversazione. La chat ripresa apre sull’ultimo scambio e conserva la posizione quando si leggono messaggi precedenti durante lo streaming. L’anteprima si legge nell’elenco e il titolo completo è disponibile dalle azioni della conversazione. Il primo messaggio si legge direttamente nella trascrizione. In VS Code viene suggerito il progetto associato alla cartella aperta quando il coordinator può verificarlo. I collegamenti diretti aprono la schermata richiesta. Sidebar, squadra, menu e sezioni richiudibili partono chiusi e si aprono con un’azione dell’utente.

La sezione Missioni recenti elenca direttamente i lavori ordinari. Una versione candidata al rilascio è facoltativa. Il gruppo di una missione deriva dalla versione registrata al suo avvio, anche se il profilo del progetto cambia in seguito.

Chat e lavoro del progetto hanno una voce distinta dalle impostazioni in entrambi i client. L’esplorazione delle cartelle autorizzate dal coordinator include albero e ricerca per nome. Git parte dai checkout rilevati e mostra il loro stato prima di chiedere credenziali per sincronizzare. Gli agenti eseguono e verificano dalla chat. L’associazione della cartella mostra server, percorso e un solo pulsante primario di conferma.

La UX va verificata con browser ed editor reali: tastiera, focus, tooltip, scroll durante streaming, zoom, viewport stretta e reduced motion. I movimenti rappresentano eventi reali; la telemetria mostra fonte, qualità e ultimo dato disponibile. Un test JSDOM o un conteggio di controlli non certifica da solo l’esperienza visiva.

## Stato operativo da non annullare

Il 30 novembre 2026 il titolare ha richiesto la disconnessione di tre profili Antigravity del coordinator e l’archiviazione delle loro 17 rotte. Non riattivarli tramite seed, import, migrazione, ripristino di backup, refresh del catalogo o collaudo automatico. La riconnessione richiede una nuova richiesta esplicita del titolare per il profilo interessato; un’autorizzazione generale a testare o distribuire yed1z non la implica.

Questo vincolo conserva la decisione dell’utente; non prova logout sull’IDE di un altro computer o revoca del consenso presso il provider. Stato effettivo e variazioni successive appartengono all’handoff corrente. Non inserire indirizzi personali, token, profili OAuth o backup privati nei documenti, negli esempi o negli artefatti del repository.

## Riferimenti mirati

- [Piano prodotto](PIANO-PRODOTTO-1.0.md): motivazioni e percorso completo, con attribuzione storica.
- [Architettura](ARCHITETTURA-RC6.md), [contesto e continuità](RC2-CONTINUITY.md), [orchestrazione](RC6-ORCHESTRATION.md).
- [Server/workspace](WORKSPACE-SERVER-DESIGN.md), [Git remoto](GIT-REMOTE.md), [accesso ai provider](RC6-PROVIDERS.md).
- [Indice documentazione](README.md) e [manifest](../release/manifest.json): orientamento; lo stato live si verifica nuovamente sul candidato interessato.

I riferimenti RC descrivono anche limiti e prove del proprio periodo. Se una modifica cambia un comportamento normativo, aggiornare questo documento e l’handoff pertinente; se cambia soltanto l’esito di un test, registrarlo nelle evidenze del candidato senza riscrivere gli intenti del prodotto.
