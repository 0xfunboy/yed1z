# Chat, Explorer, Git e server remoti

## Conversazioni e impostazioni

**Conversazioni** apre il lavoro del progetto: chat, squadra, percorso,
conoscenza e consegne. L’ingranaggio **Impostazioni** porta a modelli,
account e configurazione del progetto. Gli agenti eseguono e verificano
dalle missioni della chat. Nel pannello VS Code continua a valere la
navigazione nativa dell’editor per Explorer, Git e Remote SSH.

Nel run segnalato alle 12:16, GemRouter ha restituito un errore di saturazione
per Gemini 4 Hydrogen dopo circa 54 secondi, senza produrre testo.
Il coordinator aveva salvato lo stato di errore, ma la revisione invariata
della conversazione faceva riusare al client il messaggio in attesa.
Ora il coordinator chiude anche il messaggio e la chat mostra il motivo.
**Scegli modello e recupera domanda** riprende domanda e allegati disponibili.
Una bozza già presente richiede una conferma per essere sostituita.

Una saturazione mette in pausa la singola rotta per 90 secondi. Auto può
usare alternative HTTP autorizzate prima di testo, ragionamento, tool o
effetti. Se non ci sono alternative, la chat chiude il turno con un errore
visibile. La stessa prova su un profilo personale Antigravity richiede
la selezione esplicita di quel profilo.

## Explorer e Git

- **Esplora file** mostra la cartella associata al progetto. Il chevron
  espande le sottocartelle in linea. La ricerca cerca per nome anche nelle
  sottocartelle. Le anteprime mantengono la bozza della chat.
- Il menu contestuale permette di copiare percorsi e spostare nel cestino
  file e sottocartelle del progetto. L’operazione è riservata al proprietario
  operatore e agli amministratori. La conferma usa l’identità osservata del
  file. Dopo lo spostamento compare il percorso da cui recuperare i byte.
- **Git** elenca le copie di lavoro trovate entro la root autorizzata del
  server scelto. Il pannello segnala quando l’inventario è parziale. Seleziona
  un checkout per associarlo al progetto. Il pannello centrale mostra ramo,
  commit, modifiche locali e distanza dall’ultimo riferimento origin, quando
  presente. Token e profili servono per sincronizzare. Il report esclude
  configurazioni Git personalizzate non gestibili dal percorso guidato.
- **Server remoti → Connetti** apre le cartelle del runner SSH. Dopo
  **Usa questa cartella per il progetto**, il server e il percorso verificati
  compaiono sopra **Conferma associazione**, unica azione primaria nel footer.

La scansione ha limiti di profondità e dimensione e salta directory tecniche
e riservate. Restano disponibili la navigazione manuale e la copia del percorso
per le cartelle oltre i limiti della scansione. Il cestino usa
`.git/.yed1z-trash` nei checkout con directory Git o `.yed1z-trash` negli
altri progetti. Il progetto applica le stesse lease e quarantene usate dalle
scritture di missione. Quando l’esito di uno spostamento remoto resta incerto,
la ricevuta può essere letta senza ripetere l’azione.

## Prove e ripristino

Build, smoke, packaging VSIX, 760 test, 51 scenari Chromium e cinque prove
mirate Web superati. Il test di associazione ha premuto la conferma a 390 px.
Nel VS Code ufficiale 1.148 il pannello a 297 px ha mostrato il motivo e
recuperato la domanda.

Sul sito sono stati verificati il run originale, la dashboard hardware,
le API pubbliche e l’inventario Git realizzato tramite runner su 02-EVO-X3
e aireward-llm. Il cestino e l’associazione con effetti sono stati provati
su dati sintetici. Due chat sintetiche live hanno completato: una su Gemini 4
Hydrogen via GemRouter con account fisso e una sulla rotta GLM-5.3 autorizzata
per la prova Auto. Nessun prompt storico è stato reinviato. Le prove sono in
[`release/evidence/workbench-ux-2026-12-01`](../release/evidence/workbench-ux-2026-12-01/).

Il rollout ha conservato 158 record operativi e modificato nel config
soltanto i quattro puntatori ai runner SSH. La quarantena della precedente
commutazione DeepSeek su Dual Strix è conservata. Nessun comando di switch
fa parte di questa consegna.
La quarantena è stata successivamente risolta nell’intervento di
[ripristino Qwen](RIPRISTINO-QWEN-2026-12-01.md).

Per ripristinare, attendere il drain, conservare le ricevute e recuperare
dal backup privato i puntatori precedenti dei runner e il drop-in systemd.
Verificare il digest di `/health` dopo il riavvio. I runner precedenti sono
rimasti installati e condividono il journal persistente già configurato.
Conservare il database corrente. Prima di tornare al vecchio binario,
riconciliare gli eventuali spostamenti di file incerti e conservare in area
privata i nuovi cestini fuori da `.git`. Identità e percorsi sono nel
[manifest](../release/manifest.json).
