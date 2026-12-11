# Architettura di YED1Z

YED1Z è un harness di lavoro condiviso. La persona sceglie un server, apre una conversazione e può restringere la cartella. Modelli locali e account cloud autorizzati lavorano nello stesso contesto attraverso gli strumenti del coordinator. Il cambio di modello conserva destinazione, storia, approvazioni ed effetti già osservati.

Questa pagina descrive il contratto architetturale del sorgente. Revisione costruita, prove, installazione e runtime effettivamente attivo sono registrati in [HANDOFF](../HANDOFF.md) e nel [manifest di release](../release/manifest.json). Il [piano di qualifica](PIANO-PRODOTTO-1.0.md) distingue implementazione, prove e criteri di rilascio.

## Identità separate e un solo contesto

| Entità | Responsabilità |
| --- | --- |
| Persona e team | La chiave identifica autore e ruolo. I grant decidono server, file, conversazioni e interventi consentiti. Un account di inferenza condiviso non concede accesso ai dati di un altro utente. |
| Server | Registrazione, target e identità osservata della macchina. Più alias possono rappresentare la stessa macchina; il nome visualizzato non decide dove eseguire. |
| Workspace | Macchina, percorso canonico e identità della directory. La home è la destinazione iniziale autorizzata; una sottocartella restringe la conversazione. |
| Conversazione | Proprietario, visibilità, destinazione, messaggi, fonti e riferimenti alle ricevute. Parte privata. Il cambio di modello non crea un nuovo archivio. |
| Route di inferenza | Modello, provider, account e capacità osservate. La macchina su cui gira Qwen non diventa il server dei file. |
| Run, task e tentativo | Una richiesta, gli incarichi necessari e le loro esecuzioni. Ogni tentativo conserva budget, contesto, route e risultati. |
| Azione e operazione | La proposta validata e l'eventuale effetto persistente. ID, digest, approvazioni e journal permettono di riconciliare senza ripetere una scrittura. |
| Ricevuta | Esito osservato, origine, destinazione e contenuti verificabili. Una frase del modello non sostituisce una ricevuta. |

Il tipo storico `Project` resta un contenitore tecnico di permessi, configurazione, memoria e compatibilità. La navigazione del prodotto è **server → conversazione → eventuale sottocartella**. I cinque nomi dell'installazione sono `01-EVO-X3`, `02-EVO-X3`, `Server-Dev-RPC`, `Server-Prod-GPU` e `Server-VPS`, ordinati alfabeticamente. Le identità operative del registro restano distinte dalle etichette.

## Il percorso comune delle azioni

```mermaid
flowchart TD
  U[Persona · Web o VS Code] --> D[Destinazione visibile e revisione della conversazione]
  D --> C[Coordinator · identità, grant, budget, lease]
  C --> R[Registro effettivo degli strumenti]
  R --> P[Adapter del modello autorizzato]
  P --> V[Proposta strutturata · validazione dell'intero gruppo]
  V --> A[Controllo corrente e approvazione]
  A --> X[Runner locale, SSH o editor / ricerca della route]
  X --> E[Ricevuta, evento e stato persistente]
  E --> P
  E --> UI[Attività, diff, file, terminale e fonti]
  P --> F[Conclusione · controllo delle ricevute correnti]
  E --> F
  F --> UI
```

1. Il coordinator risolve autore, conversazione, server, cartella e modello. Confronta la destinazione vista dal client e quella registrata. Il badge Workspace mostra server e percorso; una bozza preparata altrove richiede una nuova scelta esplicita.
2. Il registro deriva da destinazione, permessi, ruolo e trasporto. In una chat su un workspace attestato gli strumenti sono disponibili anche per seguiti brevi o richieste composite. Il classificatore può scegliere un workflow o anticipare una lettura semplice; non concede autorità e non abilita gli strumenti mediante parole chiave.
3. La proposta entra nel kernel comune. Schema, tipo degli argomenti, campi aggiuntivi, limiti e ID sono verificati prima del primo effetto del gruppo. Gli argomenti non vengono convertiti implicitamente. Codice o XML stampati in una risposta restano testo. Un bridge JSON deve essere negoziato esplicitamente con l'adapter.
4. Prima dell'effetto si ricontrollano permessi, configurazione e identità del workspace. Le modifiche richiedono approvazione manuale salvo concessione automatica esplicita dell'operatore. Il rilascio ha il proprio percorso. Un ruolo di revisione conserva la sola lettura.
5. Il runner restituisce risultato, errore, diniego o esito incerto. Il modello riceve quella risposta strutturata. La UI presenta le ricevute e distingue una generazione conclusa da un'azione eseguita.
6. La conclusione verifica il contratto della richiesta. Una richiesta riconosciuta di modifica richiede una ricevuta mutante riuscita del tentativo e della destinazione correnti; una lettura o una ricevuta storica non bastano. Senza azioni è consentita una sola correzione strutturata, poi il turno termina con errore esplicito. Un diniego o un effetto incerto non autorizzano un nuovo tentativo automatico. I riferimenti operativi devono esistere nel registro delle ricevute. La normale conversazione può terminare senza strumenti.

Questo controllo dimostra gli effetti osservati; non certifica che il modello abbia interpretato perfettamente ogni requisito del testo. Le proposte restano verificabili prima dell'approvazione e i byte risultanti restano separati dalla descrizione del modello.

[Kernel](../src/orchestration/action-kernel.ts) · [Validazione Pi](../src/action-validation.ts) · [Inventario ed esecuzione](../src/execution/index.ts) · [Ciclo](../src/orchestration/agent-execution.ts) · [Autorità](../src/orchestration/authority.ts)

## Strumenti, trasporti e prove

| Famiglia | Contratto comune |
| --- | --- |
| Elenco, ricerca e lettura | Percorsi del workspace, filtri di visibilità, pagine e copertura esplicite; lettura con hash e righe. Le ricevute restano associate alla macchina. |
| Cartelle, scrittura e patch | Proposta esatta, approvazione, controllo del contenuto precedente, risultato e diff quando disponibili. Una patch richiede hash e frammenti univoci. |
| Terminale | Ricette registrate sul target, ereditate nelle sottocartelle ammesse. Nessun argv arbitrario proveniente dal modello. Ricette di infrastruttura e rilascio restano ai rispettivi controller. Output, directory e codice di uscita provengono dal runner. |
| Web | Query pubblica preservata, ricerca del provider compatibile oppure indice del coordinator dichiarato. Lettura di fonti osservate o URL HTTPS pubblici, finestre per query/frammento/riga con copertura esplicita e link osservati. La ricerca riceve la query, senza invio implicito della storia o del workspace. |
| Storia e collaborazione | Ricevute accessibili, deleghe e messaggi attribuiti a run e task. Il revisore distingue candidato e tentativo correnti da documenti o rapporti storici. |

Le API con tool calling, i callback delle CLI e il bridge testuale convergono sulla stessa validazione. I runtime nativi delle missioni mantengono le proprie condizioni di isolamento e autorizzazione. L'importazione di un nuovo SDK non deve creare un secondo proprietario dei permessi, del journal o della conversazione.

La configurazione del modello può dichiarare `harnessToolTransport: "json-proposals"` su un endpoint OpenAI-compatible qualificato per `response_format` JSON Schema. Il coordinator costruisce lo schema dall'inventario autorizzato e riceve proposte JSON attraverso lo stesso kernel. Il parser nativo degli strumenti dell'endpoint non interviene. La scelta persiste ai refresh del catalogo, conserva capacità, modello, account e budget, e compare nella provenienza delle ricevute. Non cambia l'API di inferenza usata dai client esterni e non corregge silenziosamente i byte proposti.

Il riuso effettivo comprende **Pi Schema**, con versione fissata e licenze distribuite. Da T3 e Orca sono adottati i confini adapter/sessione e gli eventi del ciclo di vita, mantenendo lo stato YED1Z. La [decisione upstream](evidence/HARNESS-UPSTREAM-2026-12-11.md) riporta sorgenti, revisioni, componenti riutilizzati e dipendenze escluse. Le prove degli upstream non attestano automaticamente la nostra integrazione.

## Concorrenza, continuità e sicurezza

I turni abilitati agli effetti acquisiscono il lease del workspace; risorse sovrapposte sulla stessa macchina si serializzano. I worktree delle missioni seguono il percorso di isolamento e integrazione verificato. Le scritture conservano comunque i controlli dell'hash precedente. Directory private sotto una radice condivisa limitano le capacità: la lettura filtrata resta possibile, mentre le operazioni sull'intero albero richiedono una sottocartella disgiunta.

Ruolo e grant sono ricontrollati anche dopo attese e approvazioni. Un lettore della trascrizione non diventa esecutore. Riavvio e cambio provider conservano operazioni, ricevute e limiti di costo. Nessuna alternativa fuori politica viene ammessa per mascherare quota esaurita o capacità assenti.

Il compilatore del contesto include le fonti consentite entro il budget e segnala le omissioni. Il recupero automatico di file generati e rapporti richiede la stessa destinazione attestata prima del ranking e dopo eventuali attese; appartenere allo stesso contenitore tecnico `Project` non basta. Allegati espliciti e memoria approvata seguono i propri permessi e mantengono provenienza distinta. Le risposte precedenti sono indicate come storiche insieme allo stato e alle ricevute effettivamente registrati, senza cancellare la conversazione. Per la revisione conserva obbligatoriamente identità del run, tentativo e candidato; le osservazioni correnti hanno priorità rispetto ai rapporti precedenti. Il giudizio semantico del modello resta distinto dalla verifica eseguibile dei byte e dei comandi.

[Lease](../src/execution/leases.ts) · [Journal](../src/execution/runner-journal.ts) · [Quarantena](../src/resource-quarantine.ts) · [Contesto](../src/context.ts) · [Revisione](../src/orchestration/review-context.ts) · [Invarianti](PRODUCT-INVARIANTS.md)

## Client e superfici

Web desktop e mobile usano il workbench responsive. VS Code usa la stessa chat e aggiunge editor, diff, terminali e integrazioni native. In una finestra desktop locale attendibile può collegare Questo PC; in Remote SSH, WSL, container e Web la destinazione resta quella registrata. La presenza di una finestra SSH non prova l'identità di un runner.

Il gateway `/v1` serve anche client esterni e conserva le chiavi e gli alias autorizzati, compreso `qwen38-uncensored-gufo`. Le prove della chat e quelle del gateway qualificano ingressi diversi. La distribuzione confronta sorgenti, bundle, VSIX installato e digest del servizio osservato.

[Guida](GUIDA-PRODOTTO.md) · [Piano e matrice](PIANO-PRODOTTO-1.0.md) · [Indice](README.md) · [Documentazione tecnica storica RC6](ARCHITETTURA-RC6.md)
