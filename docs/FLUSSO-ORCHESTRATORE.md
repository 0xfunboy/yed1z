# Una modifica seguita da due persone nella stessa squadra

Questo esempio segue una richiesta dall’apertura della conversazione fino a una consegna verificabile. I percorsi e i file dell’esercizio appartengono a una cartella di prova. Per la terminologia, le capacità già osservate e i limiti della versione attuale consultare la guida. [Guida del prodotto](GUIDA-PRODOTTO.md) · [Piano e prove obbligatorie](PIANO-PRODOTTO-1.0.md)

## 1. Scegliere la macchina e fissare il risultato

L’autrice apre il server dalla Home e avvia una conversazione privata. In **Cartella della chat** sceglie una sottocartella di prova. La testata deve mostrare il server e quel percorso. Può ora allegare una breve specifica e indicare come controllare il risultato.

> Nel file `docs/esempio.csv` servono l’intestazione `id,data` e due righe con date ISO. Prima controlla i file presenti nella cartella. Poi prepara la modifica e verifica che ogni riga contenga due colonne. Fermati alla consegna del file verificato.

Aprire la stessa cartella nell’editor aiuta a confrontare il risultato. L’esecuzione usa il collegamento registrato per la chat. Se la directory include aree private con permessi diversi, scegliere una sottocartella autorizzata per l’operazione. [Server e cartelle](GUIDA-PRODOTTO.md#progetto)

## 2. Scegliere chi lavora

L’autrice può lavorare con il modello scelto oppure affidare piano, sviluppo e revisione alla squadra. In **Agenti → Modelli per task** si definiscono i modelli che il planner può assegnare ai ruoli supportati. Le rotte utilizzabili dipendono da permessi, capacità, account e risorse disponibili. Una lettura, una scrittura, l’esecuzione di una ricetta e il rilascio hanno condizioni distinte.

Se un collega deve seguire il lavoro, l’autrice rende accessibile la conversazione o pubblica il passaggio previsto dal team. Per permettergli di guidare o approvare la missione occorre il relativo accesso. La ricevuta del turno conserva l’autore dell’azione. [Ruoli e deleghe](RC6-ORCHESTRATION.md) · [Modelli e account](GUIDA-PRODOTTO.md#routing)

## 3. Controllare le azioni durante il turno

| Momento | Cosa deve poter verificare chi lavora |
|---|---|
| Lettura iniziale | Operazione di elenco sulla directory della conversazione, risultato e copertura. Se il modello dichiara di aver letto i file ma manca l’attività, considerare quella parte ancora aperta. |
| Proposta | Percorso relativo, contenuto o diff e motivo. Un comando riportato nel testo è soltanto una proposta finché il runner ne documenta l’esecuzione. |
| Approvazione | Persona autorizzata, operazione esatta e destinazione. Una modifica alla proposta richiede di rivalutare la decisione applicabile. |
| Esecuzione | Workspace effettivo, file creato o modificato, esito ed eventuale errore. Due task che scrivono sullo stesso albero richiedono serializzazione o isolamento verificato. |
| Review e test | Il revisore confronta il file con la richiesta. L’esito della ricetta sul candidato registra la verifica eseguita. Il team può così distinguere il giudizio del revisore dalla prova sul contenuto del CSV. |

In **Squadra** si aprono task, dipendenze, assegnazioni e attese. **Guida** e **Istruzione** consentono gli interventi autorizzati. Per ricostruire il lavoro nel tempo, aprire **Percorso** e seguire gli eventi dallo stesso thread. [Missioni](https://yed1z.ai/control#view=manual&topic=agents) · [Review e verifiche](https://yed1z.ai/control#view=manual&topic=candidate-review)

## 4. Cambiare modello o riprendere da VS Code

Per far spiegare l’ultima modifica a un altro modello, l’autrice mantiene la conversazione aperta, seleziona il modello autorizzato e richiama il diff osservato. Nel passaggio si conservano cartella, autore, storico e origine della prova. Una lettura precedente va datata se il contenuto può essere cambiato.

Dopo una disconnessione, riaprire la conversazione dal server e controllare lo stato dell’operazione. Se il runner può avere già scritto il file, confrontare la ricevuta e la versione sul target prima di decidere come ripartire. Con esito ancora incerto l’operatore mantiene il blocco sull’effetto. [Ripresa](GUIDA-PRODOTTO.md#ripresa)

## 5. Consegnare al collega

Il passaggio contiene il server e la cartella, il percorso `docs/esempio.csv`, la revisione o il digest osservato, il risultato della verifica sulle due colonne e le eventuali attività aperte. Dalla consegna l’utente autorizzato apre il file o scarica i risultati. Un rilascio applicativo ulteriore richiede una destinazione, autorizzazione e verifica propria. [Consegna](GUIDA-PRODOTTO.md#consegne) · [Workspace e Git](WORKSPACE-GIT.md)
