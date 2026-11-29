# yed1z Control Room · Audit e interventi RC5

**29 novembre 2026 · 1.0.0-rc.4 → 1.0.0-rc.5**

Questo è l'audit del pacchetto ricevuto. Il successivo [audit live del team](AUDIT-PRODOTTO-RC5-LIVE.md) aggiorna la matrice P1–P9, riporta il rollout effettuato, quattro difetti riprodotti e i limiti della squadra. [Analisi dei ruoli e target 128](RC5-AUDIT-AGENTI.md).

La RC4 contiene già gran parte del prodotto richiesto: coordinator distribuito,
più provider e account, ledger delle quote, progetti e distinte RC, memoria,
Web/VS Code, review, verifica e rilascio. L'audit ha trovato difetti soprattutto
nei passaggi concorrenti: attesa di una risorsa, cambio identità, ritorno di una
richiesta lenta, ripresa della review e navigazione fra conversazioni.

La RC5 corregge quei comportamenti, separa le responsabilità principali del
codice e introduce un controllo automatico dell'architettura. Non attribuisce
alla nuova versione le prove live ricevute con la RC4 e non dichiara dimostrata
l'ottimalità del routing sui lavori completi del team.

## 1. Base e metodo

Archivio ricevuto: `yed1z-control-room-1.0.0-rc.4.zip`, **12.638.387 byte**, 460 file.

```text
SHA-256
87da4c7c15db9c4729b9befc664e52362b82ea6aebd26c34cadd9bd8e8c15806
```

Il manifest ricevuto identifica la revisione remota
`136e7d9893ea0cee9c8d2401174c992cee46fa59` e il digest runtime
`f7cd985ba294cf3945e1ac381870c12e3b43cd44c2379fc7fbc80082fbf77b05`.
La copia di lavoro usa un import locale distinto,
`5c05af8819aac5eb4d21adc9a6cbddfe585062a4`: non viene presentato come commit
della storia remota del team. Lo storico incrementale originale è preservato
in `release/history/rc4/`.

Sono stati confrontati codice, piano di prodotto, documentazione funzionale,
contratti, resoconti storici e handoff allegato. L'inventario iniziale registra
54 file Markdown; le evidenze RC4 restano identificate per versione. La baseline
è stata estratta separatamente per ripetere la suite e riprodurre i problemi
senza applicarvi le correzioni del candidato.

| Verifica | RC4 ripetuta qui | RC5 |
|---|---|---|
| Suite integrata | 544 casi: 543 passati, 0 fallimenti, 1 skip | 588 casi: 587 passati, 0 fallimenti, 1 skip |
| TypeScript e build | Superati | Superati; controlli unused e fallthrough abilitati |
| Confini architetturali | Ciclo runtime adapter inferenza/Ollama individuato | 168 moduli, 538 archi runtime, 0 cicli, 0 violazioni |
| Browser reale | Le ricevute originali restano RC4 | Chromium 158: 42/42 scenari; 0 errori client e 0 richieste fallite |
| Accessibilità automatica | Ricevute originali conservate | Axe 4.14.1, 22 combinazioni vista/tema, 0 violazioni rilevate |
| Persistenza | Stato sintetico creato con API RC4 originali | 227 invarianti di aggiornamento, restart e restore RC4 |

Sono stati aggiunti **44 casi** alla suite. **28 scenari negativi** hanno
riprodotto comportamenti errati della baseline; più scenari possono appartenere
alla stessa causa. I controlli positivi proteggono il funzionamento valido,
come accettare la risposta che ha consumato l'ultimo credito. I gruppi mirati
si sovrappongono alla suite integrata e non vanno sommati come test indipendenti.

Lo skip riguarda l'isolamento Antigravity tramite namespace Linux, non disponibile
in questo host. Il test non ripiega su un'esecuzione non isolata. I dettagli e
i log sono in [VERIFICA-RC5](VERIFICA-RC5.md).

## 2. Problemi corretti

### Trasporto HTTP, identità e intento della richiesta

| Finding | Comportamento osservato nella RC4 | Intervento RC5 |
|---|---|---|
| HTTP-1 | Uno stream eventi aperto poteva continuare dopo la revoca della chiave o della sessione usata per aprirlo. | Autenticazione corrente della stessa credenziale prima di ogni frame/heartbeat; proiezione con ACL correnti e chiusura dello stream revocato. |
| HTTP-2 | Durante la ricezione lenta di un corpo JSON, un ruolo modificato non veniva necessariamente riletto prima della mutazione. | Il corpo è letto una sola volta dopo i controlli iniziali; identità e CSRF vengono ricontrollati prima del dispatch applicativo. |
| HTTP-3 | Una richiesta d'inferenza o di verifica del modello in coda poteva usare una chiave revocata nel frattempo. | Controlli del trasporto dopo le attese, prima dell'attivazione/dispatch e durante la risposta; lease rilasciato anche in errore. |
| HTTP-4 | Un provider che restituiva soltanto il risultato finale poteva completare dopo la revoca senza attraversare una callback di stream. | Ricontrollo anche dopo la completion e prima di restituire il contenuto bufferizzato. |
| HTTP-5 | Uno specifico errore della cache visiva causava un secondo invio senza immagini, senza consenso esplicito alla perdita d'input. | Errore `VISION_CONTEXT_REJECTED` per default. Ripiego solo con `vision_fallback: "text-only"`, segnalazione della degradazione e nessun replay dopo output parziale. |

Il controllo finale distingue l'autorizzazione dall'ammissione economica: una
risposta che consuma l'ultimo credito viene consegnata, mentre il nuovo cooldown
blocca gli invii successivi. Questo caso positivo evita una regressione in cui
il risultato riuscito veniva invalidato dalla quota appena consumata.

Il codice è ora in `src/server/`; le otto prove sono in
`tests/server-boundaries-rc5.test.ts`. Il default visivo è un cambiamento
intenzionale del contratto, documentato in [API](API.md).

### Router e risorse condivise

| Finding | Comportamento osservato nella RC4 | Intervento RC5 |
|---|---|---|
| RT-1 | Annullare il primo chiamante cancellava il GET di carico condiviso con un collega. | Controller della sonda indipendente e sottoscrizioni per chiamante; annullamento fisico solo quando non serve più a nessuno. |
| RT-2 | Readiness e residenza potevano superare `maxWaitMs`; attesa zero effettuava comunque I/O e un'alternativa pronta aspettava sonde peggiori. | Scadenza comune del routing; percorso immediato per il candidato già migliore secondo policy quando acquisibile senza preflight. |
| RT-3 | Un oggetto utente conservato attraverso la coda poteva concedere il lease dopo il passaggio a viewer. | Identità persistita riletta prima della consegna del lease. |
| RT-4 | Un operatore diventato member poteva ancora inviare un round nativo successivo. | Requisito operator/admin ricontrollato a ogni dispatch Codex/Antigravity. |
| RT-5 | La freschezza della memoria era calcolata rispetto a un timestamp antecedente alle letture remote. | RAM/VRAM, servizi e attestazioni ricontrollati al momento della decisione. |

L'ottimizzazione del percorso pronto non favorisce arbitrariamente il cloud:
usa l'ordinamento richiesto, inclusi least-cost e fastest. Se cambiano disponibilità
o quota, rilascia e torna alla verifica necessaria. Un preflight positivo non
autorizza da solo l'evizione: rimangono controllo sotto lease e fence del nodo.
[Contratti, dieci scenari e limiti](RC5-ROUTING.md).

### Coding, review e prove

| Finding | Comportamento osservato nella RC4 | Intervento RC5 |
|---|---|---|
| OR-1 | Un coder poteva restituire una scrittura dopo la perdita del ruolo operativo. | Autorità attuale controllata prima dell'effetto. |
| OR-2 | Una revoca della membership dopo la review non impediva alcuni passi del controller. | Guardie anche su preparazione, verifica, candidato, promozione e deploy. |
| OR-3 | La review di un nuovo tentativo poteva contare letture del tentativo precedente. | Le prove obbligatorie devono appartenere al tentativo corrente, con hash e copertura richiesti. |
| OR-4 | Una modifica esterna durante la review poteva arrivare ai test senza invalidare quella review. | Digest dei sorgenti esaminati nel checkpoint e confronto dopo review/prima dei test. |
| FS-1 | Lettura e ricerca accettavano hardlink verso contenuto esterno al workspace, a differenza di altri tool. | Lettore limitato e verificato comune, con identità del file e rifiuto degli hardlink. |
| FS-2 | UTF-8 non valido veniva sostituito durante la decodifica, alterando il significato dell'hash del contenuto letto. | Decodifica stretta con BOM/CRLF preservati; consegna binaria separata. |

Alla ripresa di un candidato modificato, planner e writer conclusi restano
conservati ma il revisore riparte sui sorgenti correnti. I checkpoint precedenti
senza `reviewWorkspaceDigest` restano leggibili e richiedono quella verifica.
Una modifica durante la review in corso genera `REVIEW_SOURCE_CHANGED`.

Queste guardie controllano nuovi effetti del coordinator. Non annullano
retroattivamente processi inviati e non trasformano una CLI fidata in un sandbox.
[Prove e semantica di ripresa](RC5-ORCHESTRATION.md).

### Esperienza del team

Sono stati riprodotti e corretti sette problemi: bozza con soli allegati non
salvata; upload concluso nella RC sbagliata; creazione tardiva di una chat che
sottraeva la selezione; pagina dello storico persa durante un refresh; nuovo
messaggio che richiudeva lo storico espanso; riconnessione SSE senza riallineamento
della chat; artefatto privato riaperto da una risposta arrivata dopo il logout.

I dodici nuovi scenari comprendono inoltre risposta upload dopo logout, pagina
di un'altra conversazione, aggiornamento del tratto sovrapposto dello storico,
conflitto della sola scelta modello e focus/sezioni aperte dell'inspector.
La UI conserva lo stile HUD e le animazioni associate agli eventi.
[Moduli, risultati e QA](RC5-UX.md).

## 3. Confronto con il piano originale P1–P9

La tabella distingue presenza del codice e prova operativa. Il piano originale
rimane in [PIANO-PRODOTTO-1.0](PIANO-PRODOTTO-1.0.md); la RC4 ha una propria
[matrice storica](CONSEGNA-RC4.md#matrice-di-accettazione).

| Requisito | Stato RC5 e miglioramento | Verifica ancora necessaria |
|---|---|---|
| P1 · Continuità | Conversazioni canoniche, checkpoint, manifest del prompt, fonti revisionate e bozza condivisa presenti. RC5 corregge navigazione e persistenza concorrenti. | Nuova verticale live GPT/Gemini/Qwen e Web/VS Code; valutazione della copertura semantica delle decisioni. |
| P2 · Connessioni e utenti | Wizard, catalogo, readiness, profili, deleghe e rotazione account presenti. RC5 rinforza revoca e controlli dopo attesa. | Seconda identità Codex autenticata dove ancora assente; rinnovi e generazioni reali sulla RC5. |
| P3 · Squadra | DAG, steering, pause, tentativi e distinte RC presenti. Review ora riferita al tentativo e ai byte esaminati. | Due RC realmente concorrenti su modulo comune; co-controllo della stessa missione e writer paralleli per task restano parziali. |
| P4 · Contesa e routing | Ledger durevole, gruppi atomici, sonde, journal e policy presenti. RC5 corregge cancellazione, deadline, autorità e freschezza. | Esclusività di tutti gli ingressi fisici e qualificazione dell'eviction guarded sul servizio del team. |
| P5 · Chat e metriche | Saluti senza inferenza, chat distinta da missione e metriche con provenienza presenti. Percorso pronto evita attese inutili fra candidati. | Nuove misure RC5 con motori reali e carico del team; non sono riutilizzati come nuovi i percentili RC4. |
| P6 · UX e interfacce | Client comune, HUD, storico e squadra verificati in Chromium: 42 scenari; host VS Code verificato con API simulate. | Workbench desktop/Remote SSH RC5, lettore di schermo e prova d'uso con il team. |
| P7 · Produzione e recupero | Review, test, artefatto immutabile, approvazione, health/versione, rollback e riconciliazione presenti. RC5 chiude nuove finestre di autorità e revisione. | Ricette applicative reali e una verticale concorrente completa fino al rollback, sulla nuova versione. |
| P8 · Compatibilità e scala | API/alias, nodi distinti, paginazione e canali del gateway conservati. Regressioni dei trasporti passate. | Picco reale del team e ingressi diretti non censiti; nessuna garanzia globale derivata da un probe. |
| P9 · Consegna e upgrade | Monorepo, bundle, VSIX, manifest, checksum, patch e storia locale. 227 invarianti RC4→RC5→restore. | Canary su copia completa dello stato reale; qualifica finale di nodi, identità e editor installati. |

### Identità umane, account provider e RC

Condividere un account di inferenza è diverso da condividere l'identità yed1z.
Il primo caso mantiene attribuzione per utente mediante deleghe e ricevute; nel
secondo le azioni appartengono alla stessa identità e il servizio non può sapere
quale persona ha usato la tastiera. Per distinguere il lavoro dei collaboratori
servono utenti yed1z personali anche quando consumano lo stesso account provider.

Le distinte registrano modulo, revisione, candidato e prove della combinazione.
Pubblicare una nuova versione del modulo non aggiorna implicitamente il checkout
dell'altra RC: l'adozione e i test di integrazione di quella combinazione rimangono
azioni distinte. I writer all'interno della stessa missione sono ancora seriali;
un worktree per missione non equivale a worktree per task con integrazione comune.
Conversazioni, approvazioni e controllo del run restano prevalentemente del
titolare; la collaborazione tramite progetto/Journey non è un co-controllo libero
della stessa missione.

### Contesto e intenti

Il database e il compilatore conservano storia, fonti, budget e omissioni. Il
checkpoint automatico estrae intenti dell'utente; non garantisce di ricostruire
ogni decisione implicita e non trasferisce stato nascosto, cache o ragionamento
privato di un altro harness. La qualità si verifica sul prompt assemblato,
sulle correzioni ancora valide e sull'esito del task. È una proprietà da misurare
con casi del team, non una conseguenza automatica del riuso dello stesso thread.

## 4. Efficienza: cosa è dimostrato e cosa manca

Il router limita il pool alle rotte autorizzate, valuta capacità, contesto,
occupazione, quota e stime dichiarate. La RC5 riduce attese evitabili e impedisce
che un chiamante cancelli il lavoro di un altro. Il ledger conserva saldi e
prenotazioni dopo restart, compresi gli invii dall'esito incerto.

La scelta economicamente migliore richiede una misura diversa dal prezzo del
token: costo per consegna accettata, tentativi falliti, coda, caricamenti, durata
dei tool, verifica e correzioni. Stime in valute diverse o non osservate non
vanno convertite in una graduatoria fittizia. Il ledger non vede chiamate esterne
o sottochiamate native che il provider non espone.

Il corpus del team **esiste già** in `qa/team-tasks/`: tre correzioni storiche
ridotte AIR3/Eliza/CMS e casi sintetici. La campagna ricevuta comprende 18 invii
a modelli reali prima del cutover RC4. Nei sei casi per modello, Qwen passa 4/6,
GLM 2/6 e Hydrogen via GemRouter 0/6, con errori upstream e campioni limitati.
Il confronto ricevuto della policy per categoria non supera la baseline Qwen.
Non è una classifica generale e non è una misura della RC5; non giustifica una
policy più complessa solo perché delega a più modelli.

Il prossimo corpus deve includere lavori completi AIR3, Eliza e Polar, commit
iniziale, intenti e vincoli, prove di accettazione indipendenti, ripetizioni e
costi comparabili. Confrontare policy fissa, least-cost e policy per categoria
con escalation, includendo il costo dei fallimenti. Rendere promotabile una
nuova policy soltanto se migliora un criterio scelto senza degradare la qualità
minima concordata.

La rotazione HTTP automatica resta limitata ai confini sicuri previsti dal
prodotto, prima di contenuti o effetti parziali. Non viene ripetuta una scrittura
perché un account esaurisce quota a metà operazione. Il passaggio a una rotta
locale segue autorizzazioni e capacità configurate; la RC5 non introduce un
ripiego universale su qualunque rifiuto del provider.

Quattro richieste avanzate del progetto restano quindi da implementare o
completare, oltre ai collaudi:

- una policy esplicita per gli esiti di rifiuto e il trasferimento a una rotta
  locale autorizzata; il retry 429 attuale tratta l'esaurimento delle risorse,
  non quel comportamento;
- un ciclo generale di escalation dopo un insuccesso verificato, con budget e
  checkpoint, anziché la sola assegnazione iniziale del planner;
- la delega automatica della diagnostica a basso costo durante un task di
  coding complesso: oggi serve un task separato con la propria rotta;
- la scelta del sottoinsieme di servizi da rimuovere dalla memoria, con
  previsione di riuso e ripristino. `guarded` applica i vincoli alla ricetta
  configurata e non è ancora una policy completa di gestione della cache dei
  modelli.

Queste funzioni vanno costruite sui confini sicuri già presenti e confrontate
con la baseline. Non sono abilitate implicitamente dal nome "Auto" nel picker.

## 5. Il limite fisico della vostra infrastruttura

[RC4-CONTROLLO-NODO](RC4-CONTROLLO-NODO.md) documenta ancora gli upstream CUDA
8080/8085 raggiungibili in LAN fuori dal journal e la possibilità di ingressi
diretti sugli Strix. Il profilo operativo mantiene residenza in `observe`.
`guarded`, lease e fence sono implementati, ma non possono disciplinare client
che li aggirano.

Prima di scaricare embedding o visione per caricare un altro modello occorre
un dominio di ammissione realmente esclusivo, con tutti i chiamanti censiti,
stato attuale e risultato del lifecycle riconciliabile. Finché quel dominio
non è provato, una sonda che vede una GPU libera non è un'autorizzazione
globale a scaricare un modello.

Anche le prove multiutente vanno lette separatamente: il canary RC4 con due RC
esegue prima missione A e poi missione B. La contesa Strix/CUDA è attestata da
un'altra prova. Manca una verticale unica realmente concorrente con modulo
condiviso, quote, cambio modello, verifica e rollback.

## 6. Qualità e manutenzione

La [mappa RC5](ARCHITETTURA-RC5.md) descrive i nuovi moduli e i contratti di
dipendenza. Server, esecuzione agente, review, sonde, storico e inspector sono
separati senza cambiare i percorsi pubblici. Il gate AST impedisce cicli e import
fra livelli incompatibili. La versione deriva da una fonte comune e il VSIX
deve corrispondere al pacchetto.

La documentazione corrente è stata riallineata a codice e prove: picker personale,
trust di VS Code, diff testuale, preset API, rotazione same-model, attesa locale,
residenza e integrità visiva. I resoconti storici conservano date e risultati,
con un ingresso RC5 chiaramente distinto.

Restano controller grandi e test molto ampi. Le prossime estrazioni devono avere
un motivo funzionale e un confine verificabile; distribuire file arbitrariamente
in più package non migliora da solo comprensibilità o comportamento.

## 7. Priorità dopo questa consegna

| Priorità | Risultato richiesto |
|---|---|
| Operativa | Chiudere/attestare gli ingressi alternativi e provare ammissione fisica prima dell'eviction autonoma. |
| Collaborazione | Due operatori, due RC concorrenti, modulo comune e viewer: attribuzione, adozione e test della combinazione fino al rilascio. |
| Routing | Corpus di workflow completi e confronto del costo per esito accettato, con rollback della policy se peggiora. |
| Contesto | Valutazioni con correzioni tardive, decisioni contraddittorie e finestre diverse; copertura e provenienza ispezionabili. |
| UX | Sessione con utenti reali e VS Code/Remote SSH; misurare errori di scelta account e continuità, oltre all'aspetto grafico. |
| Codice | Estrarre catalogo/impostazioni dal controller Web e una famiglia di route HTTP, conservando i nuovi gate. |

Le procedure e gli esiti attesi sono in [HANDOFF-RC5](HANDOFF-RC5.md). Questa
consegna completa il lavoro locale e rende il candidato verificabile; il canary
fisico e gli account reali restano gate espliciti prima del passaggio operativo.
