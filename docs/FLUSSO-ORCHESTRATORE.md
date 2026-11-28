# Una giornata di lavoro con l’orchestratore

Apri il monitor, entra in **Control Room** e accedi con la tua identità. Se lavori già da VS Code, apri il pannello yed1z collegato allo stesso coordinator. Progetti, conversazioni, bozze, permessi e risultati risiedono nel coordinator. [Monitor hardware](https://yed1z.ai/) · [Control Room](https://yed1z.ai/control) · [Manuale interattivo](https://yed1z.ai/control#view=manual)

| Cosa vuoi fare | Dove |
|---|---|
| Scegliere dove lavorare | Selettore del progetto e impostazioni **Progetto** |
| Scegliere chi orchestra il turno | Selettore del modello nel composer |
| Impostare le regole per gli account | **Account e connessioni → Quote e priorità** |
| Chiedere una spiegazione | **Chat** |
| Ottenere file modificati e verificati | **Missione**, allegato facoltativo, autorizzazioni e ricetta di verifica |
| Capire perché il lavoro è in attesa | **Squadra** e **Percorso** |
| Provare o scaricare il risultato | **File consegnati**, risultato dei test, dettaglio della consegna |

## 1. Apri il progetto e scegli il workspace

Seleziona il progetto in alto. In **Progetto** controlla target, directory e ricette consentite. Il target identifica la macchina su cui lavorerà la squadra. Il percorso identifica la directory su quella macchina. Per un nuovo progetto configura il workspace prima di chiedere scritture. Per un repository Git locale puoi impostare un worktree dedicato alla missione e verificare il candidato prima della promozione. Se il collega deve continuare il lavoro, controlla la membership del progetto e le sue deleghe ai modelli. [Workspace e Git](WORKSPACE-GIT.md)

## 2. Scegli il modello e controlla la disponibilità

Cerca per nome nel selettore della chat. I profili cloud autorizzati che espongono la stessa identità modello condividono una voce. Le distribuzioni locali possono impiegare hardware o quantizzazioni differenti e restano individuabili. SOTA identifica i modelli di punta nella classifica del catalogo, FAST le varianti rapide, LOCAL un motore locale e NSFW le varianti uncensored o abliterated.

Il coordinator verifica capacità, risorse e limiti prima di assegnare l’account. Fra saldi recenti confrontabili preferisce quello maggiore. **Account e connessioni → Quote e priorità** mostra il saldo del provider, una eventuale stima manuale a scadenza, la priorità e la riserva minima. L’uso di un modello differente richiede un’alternativa autorizzata. Nel percorso puoi leggere quale account ha servito il tentativo. [Regole di routing](GUIDA-PRODOTTO.md#routing)

## 3. Scrivi in chat o consegna un piano

Per una domanda usa **Chat**. Per esempio, chiedi «Spiegami le opzioni del formato CSV e confronta due convenzioni per le date». La risposta compare nella conversazione.

Per un deliverable scegli **Missione**. Specifica il percorso del file, il contenuto atteso e come verificarlo. Usa la graffetta per aggiungere un piano Markdown. In **Autonomia della prossima missione** scegli i permessi di scrittura, comandi e rilascio necessari e imposta il limite di iterazioni. Nel progetto assegna modelli compatibili per sviluppo e review e scegli una ricetta di verifica eseguibile. [Prima missione](GUIDA-PRODOTTO.md#autonomia)

> Crea `docs/esempio.csv` nel workspace seguendo il piano allegato. Il CSV deve avere intestazione `id,data` e due righe con date ISO. Usa un solo task coder. Il revisore controlla il contenuto e il controller esegue la verifica configurata. Fermati dopo la consegna.

## 4. Segui piano, esecuzione e verifiche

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

L’esito arriva nella conversazione e nel percorso del run. L’invio su Telegram è una proposta per una futura integrazione. Apri **File consegnati**, scarica un singolo file o **Scarica tutto (.zip)** e confronta percorso e digest con la revisione indicata. Puoi chiedere «Mostrami tutti i documenti della conversazione» anche dopo un cambio modello. Per chiedere una nuova versione, descrivi il problema nello stesso thread e allega la prova riproducibile. Per promuovere il candidato o pubblicarlo segui le azioni di approvazione previste dal progetto. [Consegne, verifiche e rilascio](GUIDA-PRODOTTO.md)
