# Confronto con gli harness upstream

L’11 dicembre 2026 sono stati consultati i sorgenti ufficiali di T3 Code, Pi e Orca per correggere il percorso che porta da una richiesta sui file a un risultato osservato nel workspace. Il caso di accettazione è la domanda composta «C’è un file base.txt in questo workspace? Cosa c’è scritto dentro?» con il file in una sottocartella e contenuto noto.

## Sorgenti e licenze

| Progetto | Revisione esaminata | Licenza dichiarata |
|---|---|---|
| T3 Code | `9b4f3fb3c628ec354235afbe7e1f55f58b013c5d` | MIT, T3 Tools Inc. |
| Pi, raggiunto anche dal precedente repository `badlogic/pi-mono` | `7cf495dd7a90b837afe3ca5eaf35180f561e4b8f` | MIT, Earendil Inc. |
| Orca desktop e runtime remoto, `stablyai/orca` | `3e22d07b565c9e917c40ac32f39c0c80c5c39401` | MIT, Lovecast Inc. |

Le copie di studio sono esterne al prodotto. Le revisioni fissate rendono il confronto ripetibile. L’incremento applica i principi verificati nei tre runtime attraverso i componenti già presenti in YED1Z. Il codice applicativo modificato è scritto in questo repository. Un futuro incorporamento letterale di moduli MIT dovrà conservarne il copyright e il testo di licenza. [T3 Code](https://github.com/pingdotgg/t3code/blob/9b4f3fb3c628ec354235afbe7e1f55f58b013c5d/LICENSE) · [Pi](https://github.com/earendil-works/pi/blob/7cf495dd7a90b837afe3ca5eaf35180f561e4b8f/LICENSE) · [Orca](https://github.com/stablyai/orca/blob/3e22d07b565c9e917c40ac32f39c0c80c5c39401/LICENSE)

## Meccanismi utilizzati nel confronto

**Pi mantiene un ciclo esplicito tra proposta, esecuzione e risultato.** Il loop seleziona i blocchi strutturati `toolCall`, valida gli argomenti, applica gli hook di controllo ed esegue il tool. Conserva i risultati nella conversazione prima della generazione successiva. `finishTurn` permette di continuare il lavoro quando la condizione di conclusione richiede ulteriori operazioni. Gli argomenti incompleti per limite di output producono un errore. Per YED1Z questo implica che la ricerca di un nome e la lettura del percorso trovato siano operazioni registrate, e che il successo dipenda dalla lettura pertinente. [Loop e finalizzazione](https://github.com/earendil-works/pi/blob/7cf495dd7a90b837afe3ca5eaf35180f561e4b8f/packages/agent/src/agent-loop.ts) · [Validazione degli argomenti](https://github.com/earendil-works/pi/blob/7cf495dd7a90b837afe3ca5eaf35180f561e4b8f/packages/ai/src/utils/validation.ts)

**T3 Code affida identità e capacità al confine dell’adapter.** La policy del runtime include il workspace e la directory corrente. Gli identificativi del provider sono confinati all’istanza, alla sessione e al turno. Lo stato persistito e gli effetti hanno proprietari precisi. La conferma di ricezione di un comando precede il risultato della sua esecuzione. Per YED1Z il modello selezionato continua a usare il contesto della conversazione, mentre il coordinatore sceglie il runner autorizzato e conserva la ricevuta dell’effetto. [Contratto dell’adapter](https://github.com/pingdotgg/t3code/blob/9b4f3fb3c628ec354235afbe7e1f55f58b013c5d/packages/provider-core/src/server/ProviderAdapter.ts) · [Regole dei provider](https://github.com/pingdotgg/t3code/blob/9b4f3fb3c628ec354235afbe7e1f55f58b013c5d/docs/internals/03_providers.md) · [Effetti e conclusione del turno](https://github.com/pingdotgg/t3code/blob/9b4f3fb3c628ec354235afbe7e1f55f58b013c5d/docs/internals/01_architecture.md)

**Orca normalizza gli eventi della sessione in un journal.** Il contratto distingue apertura, aggiornamento e conclusione degli elementi, delta di testo e richieste di autorizzazione. L’esito assente resta sconosciuto. La risoluzione del workspace usa percorsi canonici e confini di sovrapposizione. Per YED1Z l’attività visibile e il risultato operativo devono derivare dagli eventi ricevuti e dall’esecutore del server associato alla chat. [Eventi del provider](https://github.com/stablyai/orca/blob/3e22d07b565c9e917c40ac32f39c0c80c5c39401/src/main/native-chat/agent-session-timeline/provider-timeline-event.ts) · [Ambito del workspace](https://github.com/stablyai/orca/blob/3e22d07b565c9e917c40ac32f39c0c80c5c39401/src/main/native-chat/checkpoints/rewind-checkpoint-workspace-scope.ts)

## Intervento sull’adapter Codex

Il callback `item/tool/call` trasformava argomenti di tipo stringa, array o `null` in un oggetto vuoto tramite `record`. Uno strumento che accetta valori predefiniti avrebbe potuto eseguire un’operazione diversa dalla proposta ricevuta. Ora il backend restituisce una risposta negativa per questi tre tipi prima di invocare l’esecutore. Il controllo si aggiunge alla verifica già presente di thread, turno, namespace e nome dello strumento. La fixture RPC invia i tre casi invalidi e una lettura valida e verifica che l’esecutore riceva soltanto la lettura valida. Le suite degli adapter HTTP e nativi hanno superato 41 controlli. [Backend Codex](../../src/adapters/vendor/backends/codex.ts) · [Fixture RPC](../../tests/adapters-cli-fixture.ts) · [Test nativi](../../tests/adapters-native.test.ts)

La qualifica del rilascio deve confrontare percorso e contenuto della risposta con le ricevute del runner, comprese ricerca annidata, ambiguità, errore e ripresa dopo cambio di modello. Il verbale della consegna registra la build effettivamente servita e i provider realmente provati. [Registro delle consegne](../../release/README.md)
