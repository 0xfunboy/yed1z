# Una giornata di lavoro con l’orchestratore

Apri il monitor, entra in **Control Room** e accedi con la tua identità. Se lavori già da VS Code, apri il pannello yed1z collegato allo stesso coordinator. Progetti, conversazioni, bozze, permessi e risultati risiedono nel coordinator. [Monitor hardware](https://yed1z.ai/) · [Control Room](https://yed1z.ai/control) · [Manuale interattivo](https://yed1z.ai/control#view=manual)

| Cosa vuoi fare | Dove |
|---|---|
| Scegliere dove lavorare | Selettore del progetto e impostazioni **Progetto** |
| Scegliere chi orchestra il turno | Selettore del modello nel composer |
| Autorizzare i modelli che il planner può assegnare a ogni task | **Agenti → Modelli per task** |
| Impostare le regole per gli account | **Account e connessioni → Quote e priorità** |
| Chiedere una spiegazione | **Chat** |
| Ottenere file modificati e verificati | **Missione**, allegato facoltativo, autorizzazioni e ricetta di verifica |
| Capire perché il lavoro è in attesa | **Squadra** e **Percorso** |
| Provare o scaricare il risultato | **File consegnati**, risultato dei test, dettaglio della consegna |

## 1. Apri il progetto e scegli il workspace

Seleziona il progetto in alto. In **Progetto** controlla target, directory e ricette consentite. Il target identifica la macchina su cui lavorerà la squadra. Il percorso identifica la directory su quella macchina. Per un nuovo progetto configura il workspace prima di chiedere scritture. Per un repository Git locale puoi impostare un worktree dedicato alla missione e verificare il candidato prima della promozione. Se il collega deve continuare il lavoro, controlla la membership del progetto e le sue deleghe ai modelli. [Workspace e Git](WORKSPACE-GIT.md)

### Lavorare con un collega

Il selettore raggruppa i progetti per workspace e proprietario. Su un target locale o SSH già configurato, lascia vuoto il percorso quando crei il progetto. Il coordinator prepara una cartella dedicata. Lo stesso creatore può avere più progetti sul server. Un amministratore può collegare un checkout esistente usando una cartella disgiunta. I progetti creati senza target possono già ospitare chat e discussioni.

Apri **Journey → Aggiungi developer**, cerca il nome del collega e premi **Aggiungi al progetto**. **Seleziona tutti** include i developer attualmente disponibili. Puoi invitare un collega anche a lavori iniziati. Il titolare e gli amministratori gestiscono gli accessi, mentre ogni membro mantiene il proprio ruolo, i propri account modello e i profili Git. La rimozione si conferma accanto al nome. Un’operazione in corso o incerta del collega va prima conclusa o riconciliata.

![Scelta dei developer su un progetto di esempio](../web/manual-images/guide-project-developers.webp)

Il **Journey** segue il progetto selezionato anche quando cambi macchina o rientri da VS Code. Mostra chi segue i thread, lo stato dei task e i conteggi delle consegne verificate. Nella tua chat puoi pubblicare un titolo, un passaggio di consegne o il testo scelto da un messaggio. Nel Journey puoi discuterlo con il team e scegliere **Continua nella mia chat**. La nuova chat usa il tuo account e collega il passaggio e le note correnti. Conversazioni personali, bozze, allegati e approvazioni hanno permessi propri. **Cluster** apre il monitor dell’infrastruttura.

![Thread, passaggio e discussione nel Journey](../web/manual-images/guide-team-journey.webp)

Il coordinator controlla proprietario, membri e percorsi a ogni richiesta. Due progetti sulla stessa macchina devono avere cartelle distinte, anche attraverso alias configurati dello stesso host. Su macchine fisiche distinte i percorsi possono coincidere. Sugli host SSH, l’operatore deve allineare `targets[].workspaceRoot` del coordinator alla radice reale del target nel file `remoteConfig` del runner. Gli alias della stessa macchina richiedono un’identità fisica comune. L’isolamento dei processi nativi e delle ricette dipende dagli account e dai permessi del sistema operativo.


## 2. Scegli il modello e controlla la disponibilità

Cerca per nome nel selettore della chat. I profili cloud autorizzati che espongono la stessa identità modello condividono una voce. Le distribuzioni locali possono impiegare hardware o quantizzazioni differenti e restano individuabili. SOTA identifica i modelli di punta nella classifica del catalogo, FAST le varianti rapide, LOCAL un motore locale e NSFW le varianti uncensored o abliterated.

Il coordinator verifica capacità, risorse e limiti prima di assegnare l’account. Fra saldi recenti confrontabili preferisce quello maggiore. **Account e connessioni → Quote e priorità** mostra il saldo del provider, una eventuale stima manuale a scadenza, la priorità e la riserva minima. L’uso di un modello differente richiede un’alternativa autorizzata. Nel percorso puoi leggere quale account ha servito il tentativo. [Regole di routing](GUIDA-PRODOTTO.md#routing)

In **Agenti → Modelli per task** autorizza i modelli che il planner può assegnare a un singolo task da sviluppatore o ricercatore. Salva il progetto. Durante una missione il planner può usare un modello per il primo file e un altro per quello successivo, rispettando le dipendenze. Se omette la scelta si applica il modello predefinito del ruolo. Due task che scrivono nello stesso workspace procedono uno alla volta. Nel dettaglio confronta il modello richiesto dal planner con la rotta effettiva registrata dal coordinator.

## 3. Scrivi in chat o consegna un piano

Per una domanda usa **Chat**. Per esempio, chiedi «Spiegami le opzioni del formato CSV e confronta due convenzioni per le date». La risposta compare nella conversazione.

Per un deliverable scegli **Missione**. Specifica il percorso del file, il contenuto atteso e come verificarlo. Usa la graffetta per aggiungere un piano Markdown. In **Autonomia della prossima missione** scegli i permessi di scrittura, comandi e rilascio necessari e imposta il limite di iterazioni. Nel progetto assegna modelli compatibili per sviluppo e review e scegli una ricetta di verifica eseguibile. [Prima missione](GUIDA-PRODOTTO.md#autonomia)

> Crea `docs/esempio.csv` nel workspace seguendo il piano allegato. Il CSV deve avere intestazione `id,data` e due righe con date ISO. Usa un solo task coder. Il revisore controlla il contenuto e il controller esegue la verifica configurata. Fermati dopo la consegna.

### Autorizza i modelli che il planner può assegnare

Apri **Agenti → Modelli per task**. Le impostazioni del progetto contengono la stessa sezione. In **Sviluppatore** seleziona i modelli che il planner può assegnare a un task di codice. In **Ricercatore** autorizza quelli che possono analizzare il progetto. Puoi selezionare fino a 16 modelli per ruolo e salvare con **Salva progetto**. Le opzioni si aggiornano quando cambi il target del workspace. Le istanze Web e VS Code leggono la configurazione dallo stesso coordinator.

Per esempio, se il catalogo del progetto offre Sonnet con strumenti e Gemini Flash, abilita Sonnet per **Sviluppatore** e Flash per **Ricercatore**. Nella missione chiedi una ricerca sulle convenzioni delle date seguita dalla modifica del parser. Il planner può assegnare Flash alla ricerca e Sonnet al codice. Se omette la scelta o l’elenco è vuoto, il task usa il modello predefinito del ruolo. **Assegnato dal planner** nel dettaglio del task registra la scelta esplicita. **Account** e la decisione di routing mostrano chi ha servito il tentativo. I modelli aggiunti saranno disponibili per le missioni successive. Il coordinator ricontrolla le autorizzazioni prima delle assegnazioni.

![Progetto di esempio con Sonnet autorizzato per i task di sviluppo e Gemini Flash per i task di ricerca](immagini/modelli-per-task.png)

## 4. Segui piano, esecuzione e verifiche

Per un lavoro lungo, dal composer apri **Autonomia della prossima missione** e attiva **Avvia una missione in background**. Imposta i minuti disponibili e descrivi i criteri che rendono completa la consegna. Per esempio, indica il test che deve passare e il comportamento che deve essere preservato. La durata rispetta il limite del profilo del progetto.

La missione usa il server e la cartella del progetto. Nel pannello **Squadra** trovi obiettivo, scadenza, ultima tappa completata e prossimo passo. Quando il modello è occupato, puoi aspettare o scegliere un altro modello ammesso per il task. Quando serve un’approvazione, la missione libera il runner e resta in attesa nella conversazione. La decisione vale per la stessa proposta se il runner ritrova percorso, contenuto e precondizioni.

Dopo un riavvio, YED1Z riprende i checkpoint compatibili con le autorizzazioni correnti. Per un effetto incerto la missione mostra la ricevuta da riconciliare. Le verifiche restano legate al commit candidato. Per le missioni SSH con writer paralleli serve un runner che annunci `managed-worktrees-v1`.

```mermaid
flowchart LR
    Request[Richiesta e allegati] --> Plan[Piano e dipendenze]
    Plan --> Writer[Coder]
    Writer --> Review[Revisore]
    Review -->|Correzioni richieste| Plan
    Review -->|Approvazione| Verify[Test sul candidato]
    Verify -->|Superati| Delivery[File consegnati]
    Delivery -->|Ricetta e approvazione| Release[Rilascio]
```

Apri **Squadra** per vedere assegnazioni, dipendenze e attese. Seleziona il task per leggere istruzione, strumenti, risultato e prove. Apri **Percorso** per ricostruire la sequenza dagli eventi. Il dettaglio collega decisione di routing, modello, account e tentativo. La disponibilità di dettagli di ragionamento dipende dai dati pubblicati dal provider. Una modifica si controlla nel diff, nell’evidenza di scrittura o nel worktree. La review conserva il giudizio e gli eventuali rilievi. La verifica registra separatamente l’esito della ricetta.

Per cambiare direzione usa **Guida** sulla missione o **Istruzione** sul singolo task. Controlla le dipendenze prima di riprendere. In caso di perdita del collegamento riapri lo stesso run e leggi le ultime ricevute. Una scrittura con esito incerto richiede riconciliazione prima di autorizzare altre modifiche sul workspace. [Task e ripresa](GUIDA-PRODOTTO.md#percorso)

## 5. Ricevi il risultato e provalo

Quando una missione ha file verificati, il client mostra **Consegna verificata**. **Apri consegna** porta ai file nel thread. Puoi chiudere Web o VS Code e ritrovare l’avviso al prossimo accesso. **Apri consegna** e **Chiudi** segnano come letta quella revisione per la tua identità, su entrambi i client. Puoi ritrovare i risultati nel percorso del run anche dopo aver chiuso l’avviso. L’invio su Telegram è una proposta per una futura integrazione. Apri **File consegnati**, scarica un singolo file o **Scarica tutto (.zip)** e confronta percorso e digest con la revisione indicata. Puoi chiedere «Mostrami tutti i documenti della conversazione» anche dopo un cambio modello. Per chiedere una nuova versione, descrivi il problema nello stesso thread e allega la prova riproducibile. Per promuovere il candidato o pubblicarlo segui le azioni di approvazione previste dal progetto. [Consegne, verifiche e rilascio](GUIDA-PRODOTTO.md)
