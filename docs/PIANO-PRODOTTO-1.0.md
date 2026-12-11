# Piano di produzione dell'harness YED1Z

**Decisione del team, 11 dicembre 2026.** La consegna qualifica il motore comune delle azioni per modelli, persone e workspace. I difetti segnalati sui file diventano regressioni della matrice. L'unità di rilascio comprende coordinator, adapter, runner, UI Web e VSIX coerenti.

Il risultato atteso è lavorare nella stessa conversazione con più fonti di inferenza, mantenendo strumenti, destinazione, prove e controllo umano. Non è possibile garantire l'assenza di ogni errore futuro di un modello. Il software deve impedire effetti fuori ambito, conservare gli esiti reali e rendere visibili prove mancanti, conflitti e interruzioni.

## Componenti della release

| Blocco | Comportamento richiesto | Verifica necessaria |
| --- | --- | --- |
| Registro e ammissione | Strumenti derivati da workspace e permessi; stessa offerta su richieste equivalenti e seguiti. Chat diretta capace di proporre lavoro. | Payload reali dell'adapter attraverso API del coordinator; ruolo non fidato, root privata, sottocartella e cambio di destinazione. |
| Kernel delle azioni | ID e schema validati per tutto il gruppo prima degli effetti; protocollo nativo e bridge esplicito convergenti. | Argomenti mancanti, tipi errati, campo aggiuntivo, strumento assente, ID duplicato, batch misto e correzione limitata. Zero effetti del gruppo respinto. |
| Esecuzione | Letture, cartelle, scritture, patch e ricette eseguite sul runner atteso. | Byte/hash/diff e output terminale osservati; approvazione, rifiuto, revoca e concorrente modifica del contenuto. |
| Ricerca | Capacità web usabile nel ciclo, provider e fonti attribuiti, query pubblica separata dal contesto privato. | Ricerca e apertura di fonti, richiesta composita, limiti di chiamate, URL non ammesso e errore del provider. |
| Continuità | Stessa chat attraverso modello/account/client; storia e ricevute conservate. | Cambi di fonte, quota, fallback consentito, ripresa dopo interruzione, nessuna duplicazione di effetti. |
| Team e revisione | Privacy per autore, grant correnti, lease delle risorse e prove del candidato corrente. | Due utenti, due writer, lettore condiviso, revoca, due revisioni con hash diversi, budget del contesto e omissioni. |
| Interfaccia | Workspace grande e leggibile, attività da ricevute, approvazioni e dettagli raggiungibili. | Browser e vero extension host, larghezze desktop/strette, assenza di tool distinta da attività non caricata. |
| Rilascio | Sorgenti e byte qualificati, backup coerente, aggiornamento e recupero verificabili. | Check, smoke, VSIX, riproduzione, digest pubblici, installazione editor e verifica dopo restart. |

[Architettura comune](ARCHITETTURA.md) · [Scelte e riuso upstream](evidence/HARNESS-UPSTREAM-2026-12-11.md) · [Criteri di accettazione](evidence/HARNESS-ACCEPTANCE-2026-12-11.md)

## Matrice trasversale

Ogni prova dichiara revisione, trasporto, identità sintetica, ambito, azioni, esito atteso e osservato. Fixture, modello reale, SSH, browser ed editor restano categorie separate.

| Dimensione | Casi obbligatori |
| --- | --- |
| Azioni | Elenco paginato, ricerca nome/contenuto, lettura, directory, scrittura, patch, comando, web, lettura fonti e ricevute storiche. |
| Protocolli | HTTP tool calling, callback nativo, JSON esplicitamente negoziato, testo che imita un tool, output malformato. |
| Destinazioni | Coordinator, SSH, editor; home, sottocartella, stesso percorso su due macchine, root sostituita, alias, link e directory protette. |
| Permessi | Proprietario, operatore del team, membro, lettore; default manuale, concessione esplicita, rifiuto e revoca durante attesa. |
| Ciclo di vita | Proposta, attesa, esecuzione, successo, errore, diniego, cancellazione, timeout, esito incerto e riconciliazione. |
| Contesto | Fonte attuale/storica, cambio modello, finestra corta, allegati, hash corretto di una revisione successiva. |
| Team reale | Funboy, Cooper e Math sui cinque server registrati. Apertura/albero/ACL e generazione reale sono indicate separatamente. |
| Risorse | Modello occupato, quota esaurita, alternativa consentita/vietata, concorrenti sullo stesso workspace, nessuna nuova spesa fuori politica. |

La catena positiva deve includere lettura → proposta → approvazione → modifica → verifica → risposta visibile. La catena negativa deve dimostrare assenza dell'effetto e conservazione dell'errore. Una risposta testuale plausibile o un solo health HTTP 200 non soddisfano questi criteri.

## Sequenza di qualifica e pubblicazione

1. Congelare i sorgenti dopo revisione incrociata di kernel, contesto e UI. Conservare attribuzioni e dipendenze esatte dei componenti upstream.
2. Eseguire `npm run check`, `npm run smoke` e `npm run package:vsix`, più le regressioni materiali della matrice. Non trasferire prove di byte precedenti al nuovo candidato.
3. Costruire da commit e confrontare bundle, file distribuiti e contenuto VSIX. Provare aggiornamento e ritorno alla build precedente su stato sintetico con storico e ricevute.
4. Verificare browser e vero extension host. Eseguire il collaudo con provider reali su dati sintetici e quota inclusa autorizzata; confrontare proposte e contenuti prima dell'approvazione.
5. Preparare backup coerente, osservare assenza di attività incompatibile, distribuire byte immutabili e conservare il percorso di ripristino.
6. Confrontare digest su ingressi pubblici e locali, chiavi/grant/configurazione, catalogo, VSIX installato e attivazione effettiva. Aggiornare manifest, prove e handoff; registrare commit e push.

Se un passo fallisce si conserva la prova, si individua il confine comune responsabile, si corregge e si ripetono i controlli interessati. Il piano non autorizza replay di operazioni con esito incerto né riattivazione di account disconnessi.

## Criteri di blocco

Una destinazione errata, una divulgazione tra utenti, un effetto senza autorizzazione, una scrittura duplicata, un risultato operativo falsamente attestato o un costo fuori politica bloccano la pubblicazione. Le ricevute incomplete e gli effetti incerti devono essere riconciliati. Una capacità non qualificata resta esplicitamente limitata; non viene dichiarata equivalente a un'altra famiglia di provider.

La qualità della sintesi del modello viene misurata separatamente dai byte del runner. Un reviewer che giudica male non annulla una modifica già applicata e non può sostituire una verifica eseguibile. I verbali conservano entrambe le osservazioni.

## Stato e storia

Lo stato effettivo è nel [manifest](../release/manifest.json), nelle sue evidenze e in [HANDOFF](../HANDOFF.md). La baseline del difetto resta in [SERVER-CHAT](evidence/SERVER-CHAT-2026-12-11.md). Il piano precedente centrato sulla riproduzione è recuperabile dalla storia Git; non costituisce una prova della nuova release.
