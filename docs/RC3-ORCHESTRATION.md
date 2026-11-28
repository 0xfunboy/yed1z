# RC3 · Intento, contesto e verifica della squadra

Questa revisione parte dall’archivio `StrixHaloCluGateway-main_4.zip` ricevuto,
versione dichiarata `1.0.0-rc.2`. Mantiene missioni, task, Journey, utenti,
profili, checkpoint e ricette già presenti. Le prove descritte qui usano
coordinator e filesystem temporanei; non sono misure del cluster di produzione.

## Difetti riprodotti e correzioni

| Caso | Nella base ricevuta | Comportamento RC3 |
|---|---|---|
| Cronologia mista, parte integrale e parte estrattiva | Tutti gli intenti estratti precedevano i turni integrali. Una vecchia istruzione poteva apparire dopo la correzione più recente. | Entrambe le rappresentazioni condividono l’ordine originale dei messaggi. La richiesta attuale rimane ultima; il rapporto distingue ancora incluso, estratto e omesso. |
| Fonte condivisa ritirata durante la coda GPU | Il retrieval avveniva prima della prenotazione; il controllo al dispatch copriva le note Journey ma non tutte le fonti Knowledge. | Il controller riconferma accesso al progetto, ruolo corrente, pubblicazione, revisione, digest ed estratto prima del manifest, dell’inferenza e di ogni strumento. Il test con ritiro in coda osserva zero chiamate al provider. |
| Verifica che modifica il sorgente su workspace condiviso | La stabilità del digest sorgenti era imposta solo ai worktree Git. | `VERIFICATION_SOURCE_CHANGED` blocca la certificazione anche sui workspace condivisi. Nessun ciclo automatico ripete la verifica dopo questa modifica. Build in `dist`, `build`, `.next` possono invece produrre l’artefatto previsto. |
| Lettura di un log esteso | Il ciclo controllava il contesto dopo gli strumenti, senza riserva per definizioni e output. La missione poteva fermarsi dopo una sola lettura. | La richiesta successiva riserva output e schemi tool. Quando occorre, osservazioni verbose diventano estratti espliciti con ID dell’evidenza, digest e numero di caratteri omessi. |
| Chat Completions con più di 200 messaggi | Il gateway eliminava vecchi scambi senza comunicarlo; blocchi iniziali di istruzioni potevano anche eludere il limite. | Sono ammessi fino a 2048 messaggi, tutti preservati. Oltre il limite il gateway risponde 413 `MESSAGES_LIMIT`, prima dell’inferenza. Restano i limiti del corpo e della finestra del modello. |

I manifest nuovi indicano `assemblerVersion: context-v3`. Quelli precedenti
restano `context-v2`, con il loro prompt e digest originari. Nessuna migrazione
riscrive la rappresentazione del passato.

## Budget effettivo dei tool

Il calcolo applica un margine sulla finestra dichiarata, riserva l’output e tiene
conto anche delle definizioni degli strumenti, degli argomenti e dei metadata
restituiti dal provider. `reservedToolTokens` rende visibile la parte destinata
agli schemi. Le cifre sono stime UTF-8 con overhead, non misure del tokenizer.

La riduzione avviene **prima della chiamata successiva**. Parte dagli output
precedenti e mantiene, finché il budget lo consente, l’ultima osservazione
completa. Conserva sempre ID e ordine di call/result, argomenti originali,
esito booleano, istruzioni, richiesta utente e metadata del provider. Non
riassume semanticamente il codice e non inventa una conclusione nel posto delle
righe eliminate. Quando si riduce un’osservazione, il modello riceve una nota
esplicita che invita a consultare l’evidenza o a leggere un intervallo preciso.

L’evento `context.tools_compacted` registra giro, budget, digest dell’output,
ID del tool e dell’evidenza, caratteri originali e mantenuti. Il risultato
originale rimane nel ciclo in memoria; l’archivio delle evidenze mantiene il suo
limite di 64.000 caratteri per output. Se questo limite viene raggiunto,
`storedOutputTruncated: true` e `originalOutputCharacters` lo dichiarano:
**il link non promette un log integrale archiviato oltre quel limite**.

Se istruzioni, argomenti e parti indivisibili eccedono comunque la finestra,
l’harness si ferma con errore esplicito. Non taglia autorizzazioni, non spezza
le coppie del protocollo e non ripete effetti compiuti su un altro account.
Per una diagnosi lunga conviene assegnare un task di ricerca a una rotta adatta
nel pool; l’estrazione locale riduce i token, ma non sostituisce la valutazione
della capacità del modello sul problema concreto.

## Fonti revocate durante il lavoro

I controlli si applicano sia ai documenti privati sia alle memorie condivise
approvate. Vale anche un cambio di revisione, oltre alla cancellazione e al
ritiro. L’utente riceve un errore che richiede di ripartire con le fonti correnti.
Se il ritiro arriva durante l’approvazione di una scrittura, il controllo immediatamente prima dell’effetto impedisce la modifica. Una ricevuta già passata allo stato di esecuzione può rimanere conservativamente incerta e richiedere riconciliazione, anche quando il file locale non è cambiato.

Il contenuto già inviato prima del ritiro non può essere ritirato dal provider:
il controllo blocca i dispatch successivi. I runtime nativi controllano i
confini esposti dall’adapter; le operazioni interne di un processo già avviato
non diventano una transazione globale con il database del coordinator.

## Team, RC e qualità del risultato

La base ricevuta ha già introdotto due avanzamenti significativi: le scelte di
modello per i singoli task e un Journey del progetto con contributi condivisi,
continuazione nella propria chat e revoca dei contributi. Restano personali
conversazioni, approvazioni, bozze ed evidenze complete. Questa distinzione è
necessaria anche quando più persone usano lo stesso fornitore di inferenza.

Per due RC concorrenti servono workspace disgiunti o worktree distinti,
identità fisica corretta del target, commit di base e candidato verificato. Le
scritture nello stesso workspace restano seriali. Il sistema non propaga
implicitamente una modifica a un modulo comune in tutte le RC che ne dipendono:
pin della versione, integrazione e verifica della combinazione sono ancora un
passaggio esplicito da progettare nel repository del team.

Il giudizio del revisore è separato dalle ricette eseguibili. Un revisore con
sola capacità testuale può approvare sulla base delle informazioni fornite;
non equivale a una prova di lettura diretta del sorgente. Per lavori critici
scegliere un revisore con tool e verificare le sue evidenze. Test/build superati
attestano le ricette configurate, non la copertura completa di ogni intento.

Il checkpoint estrattivo conserva i testi originali e il loro ordine; non può
garantire che qualunque modello comprenda ogni implicazione. Non trasferisce
stati nascosti o cache private fra runtime. Occorre misurare sul corpus reale
quali vincoli sopravvivono ai cambi di finestra e quali incarichi richiedono
escalation. La RC3 migliora i confini verificabili; non dichiara ottimalità
universale del coding agent.

## Prove ripetibili

```bash
node --test tests/orchestration-audit.test.ts tests/context-continuity.test.ts \
  tests/chat-wire.test.ts tests/interaction.test.ts tests/control-plane.test.ts \
  tests/knowledge.test.ts tests/project-journey.test.ts
```

Le sette prove nuove in `orchestration-audit.test.ts` comprendono precedenza
cronologica, ritiro durante attesa, mutazione del sorgente dopo review,
produzione lecita del build, ritiro durante un’approvazione di scrittura, log di oltre 90.000 caratteri e preservazione del
protocollo con budget impossibile. Il test del log termina con due chiamate del
ricercatore: la seconda riceve un estratto identificabile entro la finestra.
Non è una misura di qualità del modello né un benchmark di latenza del cluster.

Il test del wire verifica una cronologia da 283 messaggi senza perdita,
il confine a 2048 con tool correlati e il rifiuto a 2049 anche con soli messaggi
`system`/`developer`. I test preesistenti coprono 60 turni, fallback prima
dell’output, revoche, pausa/steering, più sviluppatori e consegne verificabili.
I conteggi e l’esito della suite completa della confezione si trovano nel report
di release.

## Riferimenti usati per la revisione

- [Anthropic: Effective context engineering for AI agents](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents): contesto come risorsa limitata, strumenti con risposte compatte e conservazione del segnale utile. Qui è applicata una riduzione estrattiva deterministica con provenienza, senza dipendere da un loro provider.
- [LangGraph: Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence): distinzione fra stato del thread e conoscenza condivisa fra thread. Il coordinator conserva questa distinzione in SQLite senza introdurre un secondo orchestratore.

I riferimenti orientano il design. La prova dei comportamenti del prodotto è
nei test eseguibili e nel codice distribuito.
