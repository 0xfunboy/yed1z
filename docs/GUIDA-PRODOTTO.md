# Manuale d’uso di yed1z Control Room

Versione di riferimento **1.0.0-rc.3**. Le misure sul cluster citate nel testo conservano data e provenienza originali: non sono un nuovo collaudo di questa release. Per verificare un lavoro parti dal progetto. Per controllare se una macchina è accesa, quanto sta consumando o quale motore è pronto, parti dalla dashboard hardware.

| Voglio… | Dove andare |
|---|---|
| Vedere l’hardware e cambiare motore | [Dashboard storica](#hud) · [Fleet e cluster](#infrastruttura) |
| Collegare un modello e usarlo nel progetto | [Progetti](#progetto) · [Wizard](#connessioni) · [Selettore e routing](#routing) |
| Aggiungere altre identità o dividere le quote | [Codex](#login-codex) · [Antigravity](#login-antigravity) · [Account, deleghe e quote](#account) |
| Conversare, allegare file o provare un’alternativa | [Chat](#chat) · [Rami](#rami) · [Conoscenza](#conoscenza) |
| Affidare una modifica alla squadra | [Autonomia](#autonomia) · [Task e approvazioni](#squadra) · [Percorso visivo](#percorso) |
| Controllare risultato, consumo e rilascio | [Consegne](#consegne) · [Ripresa](#ripresa) · [Consumi](#consumi) |
| Lavorare dall’editor, da un client o con un altro utente | [VS Code](#vscode) · [API](#api) · [Ruoli e accessi](#accesso) |
| Capire perché un’azione è bloccata | [Diagnosi](#diagnosi) |

<a id="ingressi"></a>
## Gli ingressi al servizio

| Indirizzo sul coordinator | Cosa trovi | Come proseguire |
|---|---|---|
| `/` | **Engine Room**, la dashboard hardware Quantum // Halo con chassis Strix, quadranti e pannello di commutazione | **Control Room** apre i progetti su `/control`. |
| `/control` | Conversazioni, squadra, conoscenza, connessioni, consumi e rilasci | **Engine Room** nella barra superiore apre la sala macchine. |
| `/cockpit` | Fleet monitor compatto di nodi, link e motori | **Attiva** o **Arresta** agisce sui motori configurati per quell’operazione. |
| `/cockpit/classic` | Accesso diretto alla stessa dashboard storica presente alla radice | Utile per i segnalibri già salvati e i monitor dedicati. |

<a id="hud"></a>
## Dashboard hardware storica

### Leggere il monitor

Nell’HUD, **Master arbitration** riporta i motori rilevati pronti. La sezione del percorso client–gateway–cluster mostra le richieste in volo e l’ultima misura di velocità o di tempo al primo token. L’animazione centrale reagisce all’attività. Per conoscere il carico usa le misure numeriche e il relativo nodo. L’immagine dell’hardware e le etichette USB4 descrivono la topologia.

L’ispettore consente di alternare la foto del **cluster** e lo schema del **die**. I punti evidenziati identificano i due nodi e il collegamento nella prima vista e i blocchi del chip nella seconda. Sotto ciascun nodo trovi i sensori esposti dalla macchina, fra cui temperatura, utilizzo GPU, potenza, RAM, VRAM e disco. Il monitor interroga la telemetria ogni due secondi. I campioni a zero sono misure valide. Un trattino indica che manca il valore, inclusi i campi per cui il sensore non fornisce alcun dato.

### Cambiare motore

Nel pannello di controllo scegli la famiglia sul gruppo Strix o sul gruppo CUDA. Con i controlli bloccati, **Unlock** apre l’accesso operatore. Inserisci la chiave personale del gateway e controlla il motore richiesto prima di procedere. Il coordinator verifica i permessi e la disponibilità delle risorse, poi esegue la ricetta installata. Attendi la conferma e ricontrolla i motori attivi. L’avvio di un motore può sostituire quello già caricato sullo stesso hardware. Nel Fleet monitor è presente anche **Arresta** quando la ricetta lo supporta.

### Analitiche e aspetto dell’HUD

L’oscilloscopio offre due viste. **Inferenza** disegna prefill e decode dei completamenti API e harness che riportano la velocità. **Rete** segue il ping USB4 e LAN in millisecondi mentre il monitor è aperto, anche con le GPU a riposo. Il tooltip della percentuale speculativa riporta quanti token proposti dal modello draft sono stati accettati dall’avvio del motore osservato. Se un probe si interrompe, il monitor conserva il valore precedente con la sua data. Per un sensore mai letto mostra la misura mancante. Sui due Strix il quadrante **SMART EC FAN** usa gli RPM del tachimetro quando il firmware li espone. Quando il tachimetro manca, il quadrante usa la curva storica del monitor applicata a temperatura Tctl e potenza APU dello stesso campione. Passa sugli RPM per vedere origine, data e ingressi della curva. Se il campione è storico, la data rimane visibile anche sul quadrante. Sulla RTX anche lo 0% della ventola è una misura valida.

Il grafico giornaliero riassume i token osservati su API e harness; ogni chiamata modello di una missione contribuisce una volta. Il registro personale mostra fino a 15 completamenti con modello, token, durata e velocità disponibili. Il proprietario dell’archivio importato vede separatamente i totali storici e la data dell’importazione. Apri **Consumi** in Control Room per il dettaglio per account e rotta.

Usa **IT / EN** nell’intestazione del monitor o della Control Room. Il browser conserva la lingua quando passi da una pagina all’altra. Il pannello VS Code conserva la propria preferenza. Con la lingua cambiano anche wizard, descrizioni e date nell’interfaccia del progetto. L’icona sole/luna alterna il tema. Il tema iniziale segue il sistema e torna a seguirlo quando selezioni il colore del sistema. In Control Room apri **Aspetto** per regolare anche il movimento. La preferenza di sistema per il movimento ridotto ha priorità.

Il collaudo pubblico include sensori dei tre nodi, traffico API, una conversazione harness e una disconnessione simulata nella sola scheda Firefox. [Misure e prove del 20 novembre 2026](evidence/operations/hud-2026-11-20.json)

<a id="accesso"></a>
## Accesso, utenti e ruoli

Apri **Accedi** e inserisci la chiave personale di yed1z. Sul Web il server crea una sessione con cookie. **Esci** chiude la sessione Web. La chiave personale identifica l’utente presso il gateway. Le chiavi dei provider e i consensi Codex o Google si configurano successivamente nella scheda dell’account di inferenza.

| Identità | Operazioni disponibili |
|---|---|
| Ospite | Consulta le informazioni esposte dal monitor pubblico, se abilitato. Per progetti e dati personali effettua l’accesso. |
| Osservatore | Legge le risorse autorizzate e può salvare le proprie preferenze di aspetto. La ricerca Knowledge tramite API è lessicale. |
| Membro | Può creare progetti e conversazioni, usare modelli HTTP accessibili e gestire i propri documenti o memorie. L’esecuzione di missioni e CLI native richiede un operatore. |
| Operatore | Può inoltre configurare l’esecuzione autorizzata, usare i profili nativi consentiti, controllare i motori e avviare missioni. |
| Amministratore | Può gestire utenti, consultare e amministrare i progetti secondo le regole del coordinator. Le conversazioni, le run e i consumi personali mantengono la propria identità. |

In **Account e connessioni → Gestisci utenti**, l’amministratore consulta nomi, ruoli e ID. Per aggiungere una persona sceglie nome e ruolo e consegna al titolare la chiave restituita alla creazione. L’ID utente serve per la membership del progetto. La delega di un account di inferenza si gestisce separatamente dal pannello **Accesso** di quell’account.

<a id="progetto"></a>
## Creare e configurare un progetto

Apri **Home → Server e progetti** e premi **Nuovo progetto** accanto alla macchina desiderata. Se la macchina offre più radici, nel modulo puoi scegliere il percorso prima di confermare. Il nome identifica il progetto in YED1Z. Tutti vedono il catalogo dei server registrati. Per aprire file o creare un progetto su un server occorre il relativo accesso.

La finestra desktop locale e attendibile di VS Code mostra anche **Questo PC**, con la home Linux o `C:\Users` su Windows. Una finestra remota mostra i server registrati. In una conversazione, **Cartella della chat** apre la scelta della destinazione. Puoi creare una sottocartella per quel lavoro e lasciare le altre chat nella radice. Per ripristinarla scegli **Usa la radice del progetto**.


Per cambiare il nome, dalla Home premi la matita accanto al progetto. Se hai già aperto il progetto, scegli **Rinomina progetto** accanto al suo nome nella schermata delle conversazioni. Inserisci il nuovo nome e premi **Salva**. Il proprietario e gli amministratori possono farlo anche durante una missione. La cartella, le chat e i permessi restano associati allo stesso progetto.

Per assegnare una cartella, apri prima il progetto. Accanto al suo nome, nella schermata delle conversazioni, scegli **Imposta cartella predefinita**. Sfoglia le cartelle del server, scegli il percorso e conferma l’associazione. Puoi farlo prima di creare una conversazione.

Per eliminare un progetto premi il cestino sulla sua riga nella Home, oppure **Elimina progetto** nella schermata delle conversazioni. La conferma riporta il nome del progetto. L’eliminazione riguarda tutti i membri e include conversazioni private e condivise, bozze, missioni, prove, conoscenze e allegati. I file del workspace e il repository Git restano sul server. L’azione è riservata al titolare o a un amministratore. Se sono presenti missioni aperte, operazioni Git o file in corso, oppure una commutazione del modello con esito incerto, la finestra mostra il motivo del blocco.

1. Apri il pulsante **+** accanto ai progetti. Inserisci un nome. Puoi scegliere subito l’orchestratore primario oppure rimandare al primo messaggio.
2. Nelle impostazioni assegna, se disponibili, i modelli **Sviluppatore**, **Revisore**, **Ricercatore** ed **Embedding memoria**. Le scelte includono l’account. Il modello embedding serve all’indice e alla ricerca.
3. In **Workspace, verifiche e destinazione** scrivi obiettivo e convenzioni. Per una missione l’operatore sceglie un target e un workspace relativo alla radice autorizzata. Seleziona i comandi di verifica disponibili e, per distribuire il risultato, una ricetta di rilascio.
4. Per Git sul target locale puoi scegliere un **checkout separato per missione**. Il progetto può anche lavorare nel workspace condiviso. Valuta quest’ultima scelta se altri processi hanno accesso agli stessi file.
5. Configura le alternative di routing e, quando il ruolo lo consente, i membri del progetto. Salva. Dal selettore laterale puoi passare a un altro progetto. **Progetto** riapre le impostazioni per il responsabile autorizzato.

La macchina che genera testo, quella che ospita il workspace e il target finale del rilascio possono avere funzioni diverse. Un modello che risponde in chat può quindi essere utilizzabile prima che il progetto sia configurato per eseguire test o scrivere file. Se il salvataggio segnala attività aperte, concludi o annulla la missione prima di modificare le impostazioni del progetto.

<a id="connessioni"></a>
## Collegare un modello con il wizard

Apri **Impostazioni app → Account e modelli → Account e connessioni → Collega un account**. Scegli il preset, completa l’accesso e seleziona il modello dal composer della chat. Una rotta identifica modello, provider e account. Nel selettore della chat i modelli sono raggruppati per CLI o macchina di inferenza locale. All’interno del provider, gli account autorizzati per lo stesso modello possono comparire su una sola riga.

Per i modelli locali cerca il nome della macchina. Sotto **aireward-llm** trovi i modelli eseguiti dalla 3090 e il Qwen4 su CPU. **Dual Strix** contiene i modelli eseguiti dai due Strix insieme. Un modello che gira sul solo 01-EVO-X3 compare nella sezione di quel nodo. La scelta della fonte di inferenza conserva il workspace del progetto.

| Preset | Cosa inserire o verificare |
|---|---|
| Codex ufficiale | Profilo CLI sul coordinator, abilitato a usare il runtime ufficiale. Completa il [device login](#login-codex). |
| Antigravity ufficiale | Profilo CLI sul coordinator, consenso Google e risposta al login in corso. Vedi [accesso Antigravity](#login-antigravity). |
| Claude Code CLI | Apri la CLI ufficiale nel terminale con il tuo [abbonamento personale](#login-claude). |
| Ollama, LM Studio | Indica la base raggiungibile dal coordinator. Il rilevamento cerca i servizi locali previsti e gli endpoint già configurati. Per un altro host inserisci il suo indirizzo o quello del bridge. |
| Altro server locale | Indica l’URL del servizio compatibile e la credenziale richiesta. Un motore privo di catalogo può usare ID modello dichiarati esplicitamente dall’operatore. |

Nelle opzioni avanzate puoi distinguere il nome della connessione e l’etichetta dell’account, associare nodi e gruppi di risorse o specificare ID modello. La ricerca rapida verifica la raggiungibilità del catalogo. Per provare anche la generazione usa un turno di chat con la rotta selezionata oppure il comando di prova del gateway. Se il servizio risponde 401/403, riapri **Verifica account** e correggi la credenziale del profilo esistente. Il progetto e la sessione yed1z rimangono utilizzabili.

**Stati del collegamento.** Un catalogo verificato rende disponibili i modelli rilevati. Un motore in standby richiede l’attivazione prevista. Una CLI può segnalare accesso richiesto oppure installazione/configurazione incompleta. Un ID dichiarato manualmente resta da verificare. Se la discovery conferma che un modello è scomparso, la sua vecchia rotta rimane nella cronologia. Le capacità includono solo quelle riportate dal servizio o dichiarate dall’operatore. [Contratto delle connessioni e stati](CONNECTIONS.md)

<a id="login-codex"></a>
### Login Codex

In **Account e connessioni** apri la scheda del tuo profilo Codex e scegli **Accedi a Codex**. Usa il sito ufficiale e il codice temporaneo mostrati nella finestra. Quando il titolare completa il device login, il coordinator interroga il runtime. Controlla il catalogo, le eventuali finestre di quota e il nome del profilo prima di usarlo nel progetto. Per un secondo account scegli **Aggiungi account**, assegna un’etichetta distinta e ripeti il consenso. Un profilo nativo usa un solo turno per volta.

In Web e VS Code scegli un modello **Codex** nella chat del progetto. Il profilo con solo uso incluso avvia una sessione testuale personale e isolata, anche con una cartella remota o senza cartella. Per lavorare direttamente sui file usa il terminale della macchina interessata o scegli un modello abilitato alla squadra.

La CLI osserva la quota prima di ogni turno. Per impostazione predefinita valgono i limiti **Solo quota inclusa**. Con il consenso del titolare, l’amministratore può autorizzare i crediti extra per una specifica identità Codex. Quel profilo appare con **Crediti extra consentiti** in **Account e connessioni** e nel selettore dei modelli. OpenAI gestisce saldo e ricariche dalle impostazioni dell’account. [Impostazioni utilizzo](https://chatgpt.com/settings/usage) · [Come funzionano i crediti](https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-personal-plans)

<a id="login-antigravity"></a>
### Login Antigravity

Scegli **Accedi ad Antigravity** dalla scheda del profilo oppure l’azione di login proposta dal wizard. Completa il consenso all’indirizzo Google ufficiale. Quando viene richiesto, riporta il codice o la pagina di ritorno nella finestra del login attivo. La risposta va nel campo dedicato all’operazione. Al termine il coordinator verifica la sessione e richiede i modelli al runtime ACP. Se il consenso scade, annulla quel login e avviane uno nuovo per lo stesso profilo.

I nuovi profili hanno directory distinte. Quando la chat isolata è attiva, puoi scegliere un profilo personale Antigravity nella conversazione anche con un progetto SSH o senza cartella. Vale per il testo della chat. Le richieste che modificano i file usano un modello abilitato alla squadra.

Google può chiedere una verifica dell’account anche dopo aver accettato il codice di accesso e mostrato il catalogo. Nella risposta interrotta o nella scheda della connessione scegli **Completa verifica Google**. Apri la pagina ufficiale proposta da YED1Z e completa la verifica con lo stesso account. Rientra in YED1Z, ricontrolla lo stato e poi reinvia la domanda nella stessa chat. Il controllo interroga la CLI senza inviare domande al modello. Usa **Accedi di nuovo** quando devi cambiare account o riparare il login. [Accesso ufficiale Antigravity](https://antigravity.google/docs/ide/extensions/acp/#authentication) · [Controllo quote dalla CLI](https://antigravity.google/docs/cli/commands/usage/#checking-usage-from-your-shell)

<a id="login-claude"></a>
### Login Claude Code

Su `01-EVO-X3` apri il terminale SSH e controlla `claude --version`. Per usare il tuo abbonamento nella CLI esegui `claude auth login`, completa il consenso sul sito Anthropic e controlla lo stato con `claude auth status --text`. Apri il progetto desiderato e avvia `claude`.

Se il coordinator è associato al tuo login personale, nel selettore della chat trovi **Claude Haiku**, **Claude Sonnet** e **Claude Opus**. Scegli il modello, resta in **Chat diretta** e continua il thread aperto. Il coordinator passa il contesto della conversazione alla CLI ufficiale. Puoi tornare a un altro modello al turno successivo.

Per continuare nel terminale puoi aprire la sessione ufficiale di Claude Code con la macchina e la cartella correnti, anche su Remote SSH. Con **Controllo remoto** Claude Code pubblica un collegamento personale per continuare sul Web, lasciando attivo il terminale. [Claude Code Remote Control](https://code.claude.com/docs/en/remote-control)

Mantieni **Utilizzo extra** disattivato nelle impostazioni Anthropic. Per registrare il profilo nel coordinator, configura una sorgente `claude-cli` con binario ufficiale e directory privata del profilo, l’identità del titolare YED1Z, l’impronta dell’identità restituita da `claude auth status` e la conferma `extraUsageDisabled`. La CLI verifica l’identità all’invio. Le quote rimanenti e lo stato dell’Utilizzo extra sono gestiti da Anthropic. [Impostazioni utilizzo](https://claude.ai/settings/usage) · [Condizioni di integrazione](https://code.claude.com/docs/en/legal-and-compliance)

<a id="account"></a>
## Account, deleghe e quote

L’installazione del team usa `includedUsageOnly` per ammettere i motori locali dichiarati dal coordinator ed escludere le fonti a consumo. `inferenceTeamUserIds` dà a funboy, Cooper e Math accesso a questi motori tramite i rispettivi utenti. Codex ammette la chat personale alle condizioni osservate dal runtime. Antigravity personale in sandbox usa `useG1Credits: false`.

In **Account e connessioni** puoi cercare una connessione, esaminare i modelli di un account, verificarlo, aggiungere un altro profilo o aprire **Consumi**. Un operatore può aprire un modello e correggere il nome visibile, la finestra di contesto o le capacità dichiarate di conversazione, chiamata di tool, embedding e visione. Usa valori verificati per la specifica versione del motore.

**Rimuovi provider** nelle schede **Catalogo modelli** e **Account e connessioni** richiede conferma. La connessione e i suoi account escono dal catalogo, le chiavi API salvate nella Control Room vengono rimosse e lo storico resta consultabile. L’azione è disponibile per gli operatori titolari delle connessioni rimovibili.

L’azione **Accesso** presenta gli utenti delegabili al proprietario autorizzato. Seleziona le persone autorizzate a usare il profilo. L’operatore vede gli utenti abilitati con cui condivide un progetto, l’amministratore può scegliere fra gli utenti abilitati del coordinator. Per i provider HTTP puoi anche condividere con gli utenti abilitati. Per i profili nativi scegli esplicitamente gli operatori autorizzati. Rimuovi una selezione e salva per revocare l’uso futuro. Per aggiornare una chiave senza creare un altro account modifica la connessione esistente. Usa una diversa etichetta quando vuoi invece un secondo profilo.

Apri **Account e connessioni → Quote e priorità** e scegli un modello per confrontare i profili che lo espongono. **Modifica regola** salva una preferenza del titolare per quella coppia account/modello. La priorità va da 0 a 100 (predefinita 50). La riserva minima va da 0 a 99% (predefinita 0%). Quando una percentuale residua nota raggiunge la soglia, il router esclude la rotta. Se manca una misura recente puoi indicare il residuo manuale e la sua scadenza in ora locale. Per cancellarlo svuota il campo e salva. Il saldo osservato resta separato e un blocco o un esaurimento comunicato dal provider ha precedenza. Se apri due finestre e modifichi la stessa regola, la seconda ti permette di ricaricare la versione già salvata.

Leggi insieme la fonte della quota, la data di osservazione, l’eventuale finestra di ripristino e lo stato. Se due profili dello stesso proprietario dipendono dallo stesso limite, associa il medesimo dominio quota nelle opzioni dell’account. Un limite osservato si propaga tra i profili di quel dominio. Un dato assente resta sconosciuto. Una risposta del provider che segnala congestione può rendere inutilizzabile un modello anche quando il catalogo è raggiungibile.

<a id="routing"></a>
## Scegliere una rotta e autorizzare le alternative

Nel composer apri il selettore del modello. Cerca il modello per nome, controlla la disponibilità dei suoi account e selezionalo. L’account effettivo appare nel percorso della missione. Lo stesso selettore può essere aperto da un account o dal dettaglio di un agente. Una scelta per la conversazione agisce sui turni successivi. Per cambiare l’orchestratore condiviso del progetto usa l’opzione esplicita per salvarlo come predefinito, se autorizzato.

Puoi alternare modelli nella stessa conversazione. YED1Z ricompone il contesto per la finestra del modello scelto e conserva l’attribuzione delle risposte già ricevute. La selezione di un profilo personale Codex o Antigravity fissa quell’account per il nuovo turno. Quando passi a una rotta ordinaria, valgono le regole del progetto.

Con Antigravity selezioni direttamente il modello se ha un solo profilo utilizzabile. Quando cambi modello, il selettore conserva il profilo fissato nella conversazione se offre anche quel modello. La scelta del profilo compare quando ci sono più identità possibili e manca una preferenza valida.

Accanto a **Modalità** e **Approvazioni** compare **Ragionamento** quando il modello scelto espone livelli selezionabili. **Predefinito** usa il livello previsto dalla configurazione. Gli altri livelli dipendono dal modello e possono includere **Basso**, **Medio**, **Alto** ed **Extra alto**. La scelta vale per i prossimi invii sul modello selezionato e il coordinator può ancora scegliere un account autorizzato per lo stesso modello, se il profilo lo consente. La scelta si sincronizza con la bozza tra Web e VS Code. In modalità **Squadra** imposta il ragionamento della pianificazione. Gli altri ruoli mantengono le proprie impostazioni.

| Strategia | Decisione del coordinator |
|---|---|
| **Fisso** | Prova la rotta selezionata. Attende le risorse entro il limite previsto, oppure segnala perché la scelta è incompatibile o indisponibile. |
| **Stesso modello, account automatico** | Conserva l’identità del modello e seleziona uno degli account autorizzati che lo espongono, rispettando quote, riserve e occupazione. Non abilita modelli diversi. |
| **Auto** | Considera la preferita e le alternative autorizzate. Valuta accesso, capacità, contesto, quota osservata, carico e disponibilità dei gruppi di risorse. Un motore distribuito riserva insieme tutti i gruppi richiesti. |

Il selettore mostra la strategia attiva e conserva le tue regole quando cambi
modello. Apri **Se il modello è occupato** per modificare strategia, alternative,
attesa e soglia di qualità. **Applica regole al modello attuale** cambia i prossimi
turni della conversazione; la selezione di un altro modello applica le stesse
regole alla nuova scelta. La bozza personale revisionata conserva anche queste
preferenze e permette di ritrovarle nel Web o in VS Code con la stessa identità.
Un conflitto conserva la scelta concorrente finché non viene risolto. Le
impostazioni del progetto restano il punto in cui salvare una politica condivisa. **Collega un account** è disponibile direttamente
nel selettore, anche quando il catalogo è vuoto.

Con Auto puoi preferire il costo stimato minore o il tempo stimato di caricamento
e generazione. Servono dati espliciti e confrontabili: il nome o il badge del
modello non costituisce una misura. Nel dettaglio del task compare la stima
registrata al momento della scelta, con token previsti, valuta, data e numero di
rotte confrontate. Non è un importo fatturato e il tempo non comprende coda e tool.

In **Se il modello è occupato** scegli **Attendi il modello selezionato** o **Usa un’alternativa autorizzata disponibile**. In **Attesa massima (secondi)** il campo vuoto usa il limite della modalità e zero richiede la disponibilità immediata. La politica del progetto può essere sostituita per la richiesta. Se il contenuto deve restare sul cluster, autorizza esclusivamente rotte locali. Un fallback cloud autorizza l’invio del contesto a quel servizio. Su HTTP una 429 prima dell’emissione di contenuto o di effetti può consentire una nuova selezione fra le alternative. Nel dettaglio del task puoi confrontare la rotta richiesta e quella effettivamente scelta e leggere la motivazione disponibile. [Routing, code e sonde](ROUTING.md)

<a id="chat"></a>
## Chat, contesto e allegati

Le richieste riportano il nome di chi le ha inviate. Sotto **YED1Z**, ogni risposta indica il provider e il modello usati, con il badge **Cloud** o **Locale** quando l’origine è nota. I messaggi di stato e delle consegne provengono dal **Servizio YED1Z** e mostrano **Nessuna inferenza**. Se vuoi provare un modello anche con un saluto, selezionalo e usa **Chat diretta**.

In **Chat e squadra** scegli una conversazione dalla cronologia oppure usa **+** accanto a **Conversazioni**. La ricerca laterale filtra le tue conversazioni del progetto. La bozza viene salvata per la tua identità sul coordinator e può riaprirsi da Web o VS Code. Modifiche concorrenti vengono presentate come conflitto, senza sostituire silenziosamente il testo. Durante lo streaming i messaggi precedenti rimangono montati: dettagli aperti, focus e selezione del testo non vengono ricreati a ogni delta. Usa **Invio** per inviare e **Maiusc+Invio** per andare a capo.

| Modalità | Quando usarla | Cosa succede |
|---|---|---|
| **Auto** | Vuoi che il gateway interpreti la richiesta | Un intento di stato riconosciuto ottiene una risposta di servizio. Una domanda ordinaria usa la chat. Una richiesta di lavoro può richiedere la configurazione di una missione. |
| **Chat** | Vuoi discutere o interrogare il modello selezionato | Il turno prosegue nella conversazione. Puoi fare una domanda anche mentre una missione è in corso. |
| **Missione** | Vuoi affidare un obiettivo verificabile alla squadra | Il coordinator controlla configurazione, permessi e rotta. Se manca un prerequisito il composer indica l’azione per completarlo. |
| **Istruzioni alla squadra** | Vuoi correggere la missione aperta | L’indicazione viene associata alla missione. Al momento della ripresa la squadra può ripianificare. |

Una richiesta di stato come «a che punto siamo?» può essere soddisfatta dal servizio con zero chiamate modello. Sotto un turno di inferenza trovi le misure disponibili e l’origine dei dati. **Interrompi risposta** interrompe un turno in corso. Se ci sono operazioni già inviate al runner, controllane l’esito nel Percorso.

Per chiedere un programma da scaricare usa **Auto** o **Squadra**. Ad esempio, «scrivi un software in C» avvia una missione nel workspace autorizzato. Le scritture richiedono approvazione secondo le impostazioni di autonomia. Scegli una ricetta che compili o eserciti il programma richiesto. A fine missione puoi scaricare i file raccolti dal coordinator direttamente sotto il messaggio. Il pulsante mostra nome e, nel tooltip, dimensione e SHA-256. **Risposta ricevuta** indica il completamento di un turno di chat.

«Dove sta il gioco che mi avevi promesso?» consulta le consegne registrate nella conversazione anche dopo un cambio di modello. Una consegna aggiunta successivamente da un operatore compare in un nuovo messaggio firmato dal servizio con il nome dell’operatore. I messaggi originari conservano data e contenuto.

### Cercare sul web dalla chat

Nel Web e nel pannello VS Code basta scrivere **«Cerca sul web Apollo 11»**. Per consultare un repository pubblico puoi chiedere **«Leggi https://github.com/openai/codex»**. Apri **Attività degli strumenti** per seguire il lavoro e **Risultati della ricerca web** per consultare le fonti registrate nel turno.

Quando il modello usa la ricerca nativa, il pannello riporta il nome del provider e i collegamenti che ha restituito. Una **Sintesi della ricerca del provider** può comparire anche se il provider ha confermato l’esecuzione fornendo soltanto testo.

Quando la ricerca passa dal coordinator, YED1Z usa la query pubblica del turno. Può consultare la documentazione ufficiale configurata, i repository pubblici su GitHub e, per le ricerche generiche, DuckDuckGo o Brave Search. Nella risposta trovi il servizio che ha restituito i risultati e i collegamenti disponibili. Se il servizio restituisce un errore, **Recupera domanda** riporta il testo nel composer.


### Scaricare tutti i documenti della conversazione

Al termine di ogni missione verificata, le scritture registrate dalla squadra e i file del candidato Git confluiscono in **File consegnati**, sotto l’ultimo messaggio. Da lì puoi scaricare un singolo file o l’intero ZIP con **Scarica tutto (.zip)**. Il pannello resta disponibile dopo nuovi turni, cambio di modello e riapertura dal web o da VS Code. «Mostrami tutti i documenti della conversazione» consulta lo stesso registro.

Per esempio, chiedi «Prepara una guida in `docs/guida.md` e una tabella in `dati/costi.csv`». I due percorsi restano distinguibili. Se un turno successivo produce una nuova versione, lo ZIP conserva entrambe le consegne in cartelle numerate. Una conversazione ramificata eredita solo le consegne dei messaggi copiati nel ramo. Il pannello segnala i file ritirati. Se il contenuto della raccolta cambia durante il download, aggiorna l’elenco per scaricare la nuova revisione.

Puoi consegnare testi, sorgenti e file binari come PDF, DOCX, immagini e ZIP prodotti nel workspace. Il coordinator conserva i byte e il digest SHA-256 osservati, fino a 8 MiB per file, 256 file e 16 MiB per missione. Fai produrre i documenti prima della verifica in una cartella del progetto, per esempio `consegne/`. Il runner esclude cache di build come `dist/` e `build/`, credenziali e collegamenti simbolici. Configura sul progetto una verifica che apra, compili o controlli i documenti richiesti. Testo libero della chat, documenti caricati come input e prove tecniche hanno una funzione separata. L’operatore può collegare un allegato a una richiesta con una ricevuta esplicita.

Con la **graffetta**, seleziona un allegato del progetto oppure carica un documento di testo o Markdown. Il limite indicato dalla UI è 1 MiB per documento. In VS Code puoi aggiungere la selezione dell’editor. I file scelti compaiono nel composer e possono essere rimossi dalla richiesta successiva. La scheda Conoscenza consente di gestire il documento archiviato. **Contesto** apre il rapporto dell’ultimo task disponibile con fonti, budget ed esclusioni. **Esporta conversazione** salva in JSON la conversazione selezionata.

<a id="rami"></a>
### Creare e riaprire un ramo

I tre puntini aprono le opzioni della conversazione, tra cui visibilità, esportazione e contesto. In **Squadra**, apri **Contesto di esecuzione** per vedere il server del progetto e trovare i collegamenti a Percorso, membri e cluster.

Apri i tre puntini in alto a destra e scegli **Crea ramo**, oppure usa **Crea ramo dalla richiesta** nel Percorso. Il dialogo mostra la conversazione di origine. Scegli l’ultimo messaggio da includere e controllane il numero e l’anteprima. Se scegli il messaggio 4, il ramo conterrà i messaggi da 1 a 4 inclusi. Puoi assegnargli un titolo prima di premere **Crea e apri ramo**.

Il ramo si apre come conversazione separata nello stesso progetto. Il collegamento nel riquadro delle azioni riporta al messaggio preciso nella conversazione di origine, anche dopo aver riaperto il ramo. Gli allegati e il workspace continuano a seguire le regole del progetto. Per cambiare anche l’isolamento dei file scegli il worktree nelle impostazioni della missione.

<a id="autonomia"></a>
## Autonomia e prima missione

Per una prima prova scegli un repository locale autorizzato, una ricetta di test già configurata e un piccolo difetto osservabile. Un obiettivo adatto è «Correggi la normalizzazione delle righe in `index.js`. Conserva le righe vuote e verifica con il test del progetto». Allega la specifica e indica il risultato atteso.

1. In **Progetto** controlla il primario, il coder, il reviewer e almeno una verifica per il lavoro eseguibile. Il coder HTTP deve offrire strumenti compatibili.
2. Dal composer apri **Autonomia della prossima missione**. Scegli i permessi di scrittura, comando e rilascio richiesti, il massimo di agenti paralleli e il limite di iterazioni. La UI permette da 1 a 6 per parallelismo e iterazioni. La capacità effettiva dipende anche dal target, dai nodi, dagli account disponibili e dai budget del run.
3. Per un target locale puoi scegliere il checkout della prossima missione e sovrascrivere il default del progetto. Il checkout Git separato richiede un repository utilizzabile sul target.
4. Invia in modalità **Missione**. Il piano appare nella squadra con attività, dipendenze e modelli assegnati. Osserva i risultati di review e delle verifiche. Se la ricetta di rilascio è prevista, esamina separatamente la revisione e l’approvazione del deploy.

La specifica conservata dal run identifica le decisioni in vigore all’avvio. Il contesto effettivamente consegnato a un particolare modello dipende dalla sua finestra, dal budget, dalla richiesta, dalle dipendenze e dalle fonti accessibili in quel momento.

<a id="squadra"></a>
## Controllare squadra, task e approvazioni

Apri **Squadra** nella vista chat. Nei pannelli stretti puoi aprire e chiudere questa vista per lasciare spazio al composer. Le schede mostrano ruolo, stato, modello e attività da cui il task dipende. Il verificatore identifica le ricette di test configurate e il rilascio identifica una ricetta eseguibile. In fondo trovi le chiamate consumate rispetto al budget e i token di output disponibili nel run.

**Contesto di esecuzione** mostra host, cartella, hardware e percorso del lavoro. Nei pannelli stretti le schede si dispongono su più righe e scorrono insieme al resto di **Squadra**. Il pulsante di chiusura resta visibile.

| Azione | Effetto e verifica |
|---|---|
| Selezionare un task | Le schede di dettaglio mostrano output, eventi e contesto disponibili. Leggi il risultato nel task che lo ha prodotto. |
| Mettere in pausa o annullare | Puoi agire sull’intera missione o su un singolo agente dove il suo stato lo consente. Una pausa selettiva può lasciare avanzare attività indipendenti. Le dipendenze continuano a vincolare quelle successive. |
| **Guida** o **Istruzione** | Usa **Guida** per aggiornare la direzione della squadra e **Istruzione** dal task per indirizzare il singolo agente. Controlla lo stato prima di premere **Riprendi**. |
| **Cambia modello / account** | Scegli una rotta compatibile per il task. Il cambio di una fase registra la decisione nel run. Le fasi di verifica e rilascio dipendono dalle loro ricette. |
| **Approva** o **Nega** | Leggi operazione proposta, motivazione e relativo task. La decisione vale per quella richiesta correlata. In seguito apri l’evidenza che documenta cosa ha eseguito il runner. |

Il coordinator può riprendere il lavoro dai checkpoint e distinguere più tentativi di uno stesso task. Per un effetto dal risultato incerto segui la [procedura di riconciliazione](#ripresa).

Il dettaglio di ciascun task operativo riporta l’ID della missione. Se lavora in
un checkout isolato mostra il percorso effettivo del worktree, la base Git e il
commit candidato quando disponibile. Questi riferimenti distinguono le RC in
parallelo; un candidato presente non significa che tutte le integrazioni fra
moduli siano state provate.

<a id="percorso"></a>
## Leggere graficamente il percorso di un progetto

1. Apri **Percorso del progetto**. Cerca una run (un’esecuzione) e selezionala dall’elenco. **Leggi la richiesta e gli allegati** riporta all’obiettivo originale.
2. Nel grafo **Dipendenze e rami**, seleziona un nodo. Le frecce seguono le dipendenze fra task. L’evidenziazione consente di seguire la catena che porta al nodo scelto. Controlla nome del task, stato, modello e tentativi nella vista di dettaglio.
3. Nel **Registro attività** scegli un evento per leggere lo stato ricostruito fino a quella transizione. **Carica altri eventi** amplia la porzione di registro disponibile. **Torna adesso** riporta alla situazione corrente prima di operare sulla missione.
4. Apri un’evidenza collegata. Per una lettura controlla percorso e digest. Per una verifica controlla il comando autorizzato e il risultato del processo. Un task completato e un’operazione eseguita con successo hanno evidenze distinte.
5. Usa **Apri conversazione** per riprendere il dialogo e **Copia collegamento** per riaprire la stessa vista da altro client. L’indirizzo identifica progetto, conversazione e run. Per leggere i dettagli occorre l’identità autorizzata. Un ramo mostra il collegamento con la richiesta di origine.

Per ripercorrere la prova svolta sul cluster, apri la missione con planner Astra, coder Qwen e reviewer Codex riportata nell’handoff. Troverai otto chiamate misurate, una lettura del file nel worktree e le verifiche del candidato. [Missione e risultati del collaudo](CONSEGNA-1.0-RC1.md#missione-finale-con-tre-fonti)

<a id="ripresa"></a>
### Riprendere dopo una disconnessione o un’interruzione

Riapri la conversazione e il registro della run. Una disconnessione del browser può interrompere la visualizzazione dello stream mentre il coordinator continua a lavorare. Un arresto del coordinator o la perdita del runner durante una scrittura può invece lasciare incerto l’effetto sul target.

In **Effetti da verificare**, apri l’operazione e controlla il target effettivo. Per esempio, confronta il digest del file e il contenuto atteso oppure verifica il riferimento Git creato da una promozione. **Registra esito verificato** consente di indicare applicato, non applicato o annullato tramite rollback, con una nota che descrive l’evidenza osservata. Usa poi la ripresa prevista dal run. Promozione e pulizia Git hanno controlli specifici per verificarne l’esito. [Esecuzione, checkpoint e strumenti](EXECUTION.md)

<a id="conoscenza"></a>
## Conoscenza del progetto

### Documenti e allegati

In **Conoscenza → Allegati e documenti**, usa **Carica documenti** per inserire testo o Markdown. La scheda mostra nome, dimensione e tipo. **Apri** consente di leggere il contenuto e **Scarica** di salvarlo. La rimozione di un allegato cancella il suo indice e viene bloccata se il file è in uso. I documenti, le evidenze e le consegne compaiono con tipi distinti.

### Metodi, decisioni, brief e revisioni

In **Metodi e decisioni → Aggiungi conoscenza** scegli tipo, titolo, testo, visibilità e una fonte disponibile, per esempio un allegato o una conversazione. Le nuove voci sono proposte. Controlla il testo, poi usa **Approva per il contesto** per renderle recuperabili. La pubblicazione di una voce condivisa richiede il responsabile del progetto o un ruolo autorizzato. Un documento usato come fonte conserva la propria visibilità anche quando una memoria approvata è condivisa.

**Modifica** salva una revisione. **Ritira dal contesto** esclude la voce dalle ricerche successive. **Dimentica** elimina la memoria, le revisioni e i vettori memorizzati. I rapporti delle vecchie esecuzioni conservano il riferimento storico. Una citazione aperta in seguito viene controllata con le autorizzazioni e la revisione correnti.

### Cercare, citare e aggiornare l’indice

In **Cerca nel contesto**, inserisci una domanda relativa al progetto. Per ciascun risultato leggi l’estratto, la fonte, il metodo e le informazioni di revisione. **Apri fonte citata** verifica la fonte e mostra il passaggio originale. Una fonte ritirata, modificata o divenuta inaccessibile può quindi richiedere una nuova ricerca.

Con un encoder assegnato al progetto e vettori disponibili, il lettore interno combina indizi testuali e vettoriali. Un encoder assente o temporaneamente indisponibile lascia disponibile il recupero lessicale. Con il default locale configurato, il caricamento di un documento o l’approvazione di una memoria avvia l’indicizzazione in background. **Aggiorna indice vettoriale** consente al titolare autorizzato di richiedere un nuovo passaggio sull’indice. Il rapporto distingue i risultati disponibili e il budget testuale. Il collaudo ha incluso il recupero di testo italiano tramite domanda inglese. [Funzionamento del lettore](KNOWLEDGE-MEMORILLA.md) · [Encoder locale](ENCODER-LOCALE.md)

<a id="infrastruttura"></a>
## Dashboard cluster, Fleet e nodi remoti

**Dashboard cluster** mostra i nodi configurati e il campione di telemetria quando disponibile. Per ciascuna macchina leggi stato, utilizzo, temperatura, potenza, memoria e ora dell’osservazione. I piccoli grafici si basano sui campioni disponibili durante la sessione. **Aggiorna telemetria** richiede una nuova osservazione se il ruolo lo consente. Le linee di rete rappresentano collegamenti configurati. Una descrizione come «USB4» identifica il tipo di interconnessione e lascia la misura della banda a una sonda dedicata.

**Risorse condivise e parallelismo** mostra slot occupati e capacità dei gruppi gestiti dal coordinator. Il selettore delle rotte e la tabella di disponibilità riportano anche dati del motore quando sono configurate le relative sonde. Due motori con gruppi indipendenti possono lavorare contemporaneamente. Due richieste per lo stesso gruppo a capacità uno devono dividersi lo slot.

Usa **Fleet monitor** per consultare da un’altra schermata metriche aggregate della facciata, nodi, collegamenti, motori e ultimi campioni. La pagina aggiorna i dati ogni quattro secondi quando è visibile. Un motore può offrire **Attiva** e, se previsto dalla sua ricetta, **Arresta**. Il monitor acquisisce la sessione operatore prima di completare una richiesta protetta.

Per aggiungere un’altra macchina che offre inferenza, pubblica la sua API supportata con il bridge di nodo, direttamente sul collegamento autorizzato oppure tramite il tunnel descritto nella guida. Configura base URL, autenticazione, modello e risorse nel coordinator, verifica il catalogo e prova una generazione. Per eseguire anche strumenti o test su quel nodo occorrono un target di esecuzione e il relativo runner. [Adapter di inferenza per un nodo](NODO-INFERENZA.md) · [Runner e ricette](EXECUTION.md)

<a id="consumi"></a>
## Consumi e prestazioni osservabili

Apri **Consumi** da **Account e connessioni** o **Dashboard cluster**. Per la tua identità, il pannello raggruppa i dati per rotta e account. Le colonne indicano richieste, richieste con input misurato e token di input e output riportati.

| Sezione | Unità contata |
|---|---|
| **Gateway API** | Richieste alla facciata di inferenza. |
| **Conversazioni** | Turni di assistente con metriche, deduplicati quando la cronologia viene ramificata. |
| **Chiamate degli agenti nelle missioni** | Ogni invocazione completata con evento registrato. Più giri di uno stesso coder possono produrre più chiamate. Per i runtime nativi l’unità osservata può essere un turno del runtime. |
| **Storico importato** | Totali e giornate attribuiti al proprietario durante la migrazione, con provenienza separata. |

Per capire un’attesa, controlla **coda** per il tempo prima dell’assegnazione, **TTFT** per il primo token e **durata** per l’intera chiamata. Prefill e decode descrivono fasi diverse, quando il motore le espone. Il contesto può essere riportato dal provider oppure stimato. Leggi l’origine indicata accanto al valore. Un trattino segnala un dato assente. I dettagli dei test reali riportano modello, hardware, carico, modalità e limiti di riproducibilità. [Prestazioni e conteggi del collaudo](CONSEGNA-1.0-RC1.md)

<a id="consegne"></a>
## Consegne, Git e rilascio applicativo

In **Consegne e rilasci** seleziona la missione del progetto, poi **Leggi risultato**, **Apri missione** o **Esamina e rilascia** secondo lo stato. Il risultato dell’agente, la prova eseguibile, la promozione Git e la disponibilità dell’applicazione sul target sono registrati in fasi distinte.

- **Verificare il candidato.** Apri l’output della review e i risultati delle ricette di verifica. Nel checkout Git dedicato puoi leggere i file modificati, il diff o il rapporto salvato e il commit verificato quando disponibili.
- **Promuovere in Git.** Nel Percorso, **Promuovi candidato** associa il digest verificato a un ramo gestito. Per integrare quel ramo nel ramo principale del repository si usa il normale flusso Git del progetto.
- **Distribuire l’applicazione.** Nella finestra **Rilascio in produzione** controlla obiettivo, target, ricetta, digest ed evidenze. **Autorizza questo rilascio** invia l’approvazione per quella revisione. Il runner esegue deploy e health check secondo la ricetta. Se il controllo fallisce, consulta il risultato del rollback previsto.
- **Pulire il checkout.** Dopo promozione e chiusura della missione, **Rimuovi checkout temporaneo** verifica lo stato del checkout prima della pulizia. La missione mantiene il rapporto e le evidenze.

Un progetto privo di ricetta di produzione può rendere verificabile la modifica e promuovere il candidato Git. Per distribuire sul target l’operatore deve prima configurare una ricetta compatibile. [Esecuzione e criteri di rilascio](EXECUTION.md)

<a id="vscode"></a>
## Pannello VS Code e Remote SSH

Installa il VSIX distribuito insieme a questa versione del coordinator. In ambiente Remote SSH installalo sul target dell’extension host. Dalla palette scegli **YED1Z: Collega il gateway**, inserisci l’origine del coordinator, per esempio `https://yed1z.ai`, e la chiave personale. La chiave viene salvata nel SecretStorage dell’host associata a quell’origine. Un indirizzo loopback punta alla macchina su cui gira l’extension host.

| Comando o funzione | Come usarlo |
|---|---|
| **YED1Z: Apri Control Room** | Apre il pannello YED1Z nell’Activity Bar. Scegli lo stesso progetto del browser per riprenderne conversazioni, missioni e prove autorizzate. |
| **YED1Z: Collega il gateway** | Imposta o cambia origine e credenziale. Per un’origine già nota il dialogo consente di conservare la chiave salvata. |
| **YED1Z: Aggiungi selezione al contesto** | Seleziona il testo nell’editor e usa il menu contestuale o la palette. Il pannello riceve quella selezione come allegato. È richiesto un workspace attendibile. |
| **YED1Z: Apri portale nel browser** | Apre la Control Room Web del gateway configurato. La sessione Web usa il proprio login. |
| **Evidenze e file** | Apri gli artefatti dal pannello. Le azioni di salvataggio usano il dialogo nativo. Le patch si aprono come documento diff testuale nell’editor; non è un confronto nativo affiancato fra due revisioni. |

In modalità limitata puoi consultare monitor e cronologia e regolare l’aspetto. Invio di attività, allegati e modifiche al gateway richiedono un workspace attendibile. Consultazione, download ed esportazioni rimangono consentiti. In una barra stretta usa il menu per cambiare sezione e **Squadra** per il dettaglio degli agenti. Le finestre supportano tabulazione ed Escape con ritorno al controllo di apertura. [Estensione VS Code](../vscode/README.md)

<a id="api"></a>
## Usare il gateway da altri client

1. Configura il client con la base API del coordinator, per esempio `https://yed1z.ai/v1`, e la chiave personale yed1z nel campo di autenticazione Bearer.
2. Richiedi `GET /v1/models` e scegli una rotta accessibile a quell’identità. Se più account espongono lo stesso nome modello, usa l’ID della rotta per eliminare l’ambiguità.
3. Usa `POST /v1/chat/completions` oppure `POST /v1/responses` secondo il contratto supportato dalla rotta e dal client. Le risposte in streaming permettono di misurare l’arrivo del primo contenuto. Per usare Qwen locale da Codex occorre una rotta compatibile con il protocollo Responses e con gli strumenti richiesti.
4. Per creare un progetto o seguire una missione da un client personalizzato usa le API `/api/`. Gli eventi del coordinator ricostruiscono i passaggi persistiti dopo una riconnessione. Quote, compatibilità e permessi restano verificati sul server. [Riferimento delle API](API.md)

<a id="diagnosi"></a>
## Diagnosi per sintomo

| Sintomo | Verifica concreta |
|---|---|
| Il monitor si apre ma i quadranti mostrano trattini | Verifica lo stato di collegamento e l’ultimo campione del nodo in **Dashboard cluster**. Un identificativo configurato può esistere anche in assenza di un sensore attivo. |
| Non trovo il progetto di un collega | Controlla origine, identità e membership. I thread e i run personali restano legati al titolare. Per rendere riutilizzabile una decisione nel team, pubblica esplicitamente una memoria approvata di progetto. |
| Trovo il modello su un account e non sull’altro | Esegui **Verifica account** su ciascun profilo e controlla login, catalogo e delega. L’abilitazione vale per la combinazione modello/provider/account. |
| Il catalogo è pronto ma la chat fallisce | Prova una generazione breve fissando la rotta. Verifica messaggio del provider, eventuale alta domanda o cooldown, metadati e finestra di contesto. |
| La chat funziona ma **Missione** è bloccata | Controlla ruolo, target, workspace, ricette di verifica e capacità del coder. Apri l’azione indicata dal composer e completa il prerequisito segnalato. |
| Il nodo sembra libero ma il modello resta in coda | Esamina insieme gruppo hardware, account nativo già occupato, motori che condividono la memoria, stato della sonda esterna e alternative consentite. |
| Una memoria approvata non compare | Verifica progetto, identità, visibilità e domanda. Guarda modalità e budget di recupero. Se è configurato l’encoder controllalo e aggiorna l’indice dai comandi del progetto. |
| Dopo una disconnessione un task richiede verifica | Apri il registro degli effetti e controlla sul target ciò che è stato applicato. Registra l’esito con evidenza prima della ripresa. |
| Il test è verde ma manca il rilascio | Controlla che il progetto abbia una ricetta di deploy e che l’approvazione riguardi il digest effettivamente verificato. Poi esamina l’health check del target. |
