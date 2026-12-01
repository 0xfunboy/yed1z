# Catalogo Antigravity dopo il login — 1 dicembre 2026

Il selettore della singola connessione distingue il catalogo restituito dal
provider dai modelli attivi nella chat. Un login riuscito aggiorna il catalogo,
ma non annulla un'archiviazione precedente. Prima della correzione, il selettore
eliminava i modelli archiviati prima di contarli: poteva quindi mostrare «0
modelli» anche con un catalogo correttamente recuperato.

## Percorso utente

1. In **Modelli e account**, aprire **Scegli modello** della connessione.
2. Leggere il numero di modelli nel catalogo e quello dei modelli selezionabili.
   Un modello archiviato, tuttora presente e compatibile con il progetto offre
   **Attiva e usa in chat** al titolare autorizzato dell'account.
3. La scelta attiva soltanto quel modello. La chat mantiene l'account scelto;
   gli altri modelli archiviati e gli altri profili rimangono invariati.
4. I modelli assenti dall'ultimo catalogo rimangono in una sezione storica
   espandibile, disabilitati e con il motivo visibile.
5. **Aggiorna catalogo** interroga la stessa connessione. **Verifica account**
   apre la sua configurazione: nessuna nuova connessione viene creata dal retry.

Il catalogo non certifica la generazione, la quota o la disponibilità degli
strumenti. Un vincolo del progetto, del ruolo o dell'isolamento viene mostrato
senza far sparire il modello. Web e plugin VS Code usano lo stesso selettore,
nelle rispettive shell. Un cambio di identità o progetto invalida una selezione
ancora in attesa; non viene applicata alla nuova conversazione.

## Osservazione live e limiti

Il nuovo login effettuato dall'utente riutilizza la connessione principale.
L'identità corrente è stata confrontata privatamente con quelle che l'utente
aveva chiesto di disconnettere: non coincide. Nessuna credenziale precedente è
stata recuperata. Questo aggiornamento non richiede un nuovo login.

La discovery ACP ripetuta il 1 dicembre restituisce **Gemini 4 Hydrogen**.
Il comando ufficiale `agy models`, interrogato senza prompt, restituisce la
stessa famiglia con livelli Low, Medium, High e XHigh. Le altre sei voci
storiche della connessione non sono presenti nel catalogo osservato. Non vengono
aggiunti Sonnet, Opus o altri modelli sulla base di nomi storici.

Queste sono verifiche del catalogo, non prove di generazione. L'incremento non
cambia le regole dei profili personali Antigravity, i contratti delle API, lo
schema SQLite, il runner o i bridge. Le informazioni del precedente handoff
sui tre profili disconnessi descrivono il 30 novembre, prima del nuovo login
effettuato dall'utente il 1 dicembre.

## Consegna e ripristino

Le identità del runtime e del VSIX e le prove ripetute sono registrate nel
[manifest corrente](../release/manifest.json). Il rollback dell'interfaccia
deve conservare lo stato corrente, incluso il nuovo login e le scelte esplicite
successive dell'utente. Non ripristinare il database o i profili da un backup
anteriore per annullare una modifica dell'interfaccia.
