# Git sui server di esecuzione

Per i server registrati, web e VS Code usano gli stessi endpoint Git del progetto. Il server e la cartella provengono dal progetto e dal registro del coordinator: il browser non invia un host SSH o un comando da eseguire.

Su **Questo PC** l’estensione consulta i repository della cartella della chat tramite VS Code. Il [profilo GitHub personale](GUIDA-PRODOTTO.md#consultare-git-e-collegare-il-profilo-github) identifica l’utente nelle chat private. Per autenticare i trasferimenti sui server configura il profilo HTTPS descritto qui sotto.

## Flusso operativo

1. Registra il server SSH e verifica la cartella del progetto nel pannello Server/Workspace.
2. Configura un profilo Git personale per GitHub, GitLab o un'origine aggiunta dall'amministratore in `gitOrigins`. Ogni operatore sceglie il proprio profilo per progetto; un collega non eredita il suo token.
3. Apri Git. Lo stato viene letto sulla macchina del progetto, usando il runner via SSH, e comprende ramo, commit, modifiche locali e riferimento locale `origin`.
4. Clona in una cartella vuota oppure usa Fetch per aggiornare i riferimenti senza modificare HEAD e i file di lavoro. Pull richiede un checkout pulito e un avanzamento fast-forward.
5. Prima di Push, osserva e conferma il commit remoto. La pubblicazione usa il commit selezionato e una lease esplicita sul riferimento remoto; rami divergenti, destinazioni push differenti da origin e modifiche intervenute dopo la conferma vengono rifiutati.

Il runner deve essere compilato dalla stessa versione del gateway, dichiarare `remote-git-v1` e usare protocollo 2. Il coordinator e il target nel file di configurazione del nodo devono concordare su `resourceMachineId`, percorso canonico, `runnerGeneration` e journal persistente esterno ai workspace. Git rifiuta identità o cartelle diverse. Aggiornare il VSIX non aggiorna il runner SSH.

## API condivisa

- `GET /api/projects/:id/git`: checkout remoto osservato, profili personali, profilo selezionato e ultime ricevute.
- `POST /api/projects/:id/git/profile`: selezione personale `{profileId}`.
- `POST /api/projects/:id/git/sync`: `action` può essere `inspect`, `clone`, `fetch`, `pull`, `push`, `reconcile`.
- `clone`: `profileId`, `repository`, `branch`; la cartella deve già esistere ed essere vuota.
- `fetch` / `pull`: `profileId`, `repository`, `branch`, `expectedHead` dell'ultima lettura.
- `inspect`: osserva il riferimento remoto attraverso il profilo selezionato e restituisce `remoteHead`.
- `push`: i campi di pull, `expectedRemoteHead` osservato con inspect e `confirm:true`.
- `reconcile`: `profileId`, `operationId` della ricevuta Git, `executorStopped:true`, `note` che descriva la verifica.

`trackingHead` in `GitCheckout` è un riferimento locale osservato; non è una nuova misura del server Git. Fetch può aggiornare tale riferimento conservando modifiche locali non committate. Non committa, unisce o riscrive automaticamente il lavoro dell'utente.

## Credenziali e autorizzazioni

Le credenziali sono cifrate nel coordinator. Il token attraversa soltanto lo stdin SSH e l'ambiente del singolo processo Git di rete, in una nuova repository bare privata. Non compare negli argv SSH/Git, nel workspace, nelle ricevute, nelle richieste di approvazione o nei risultati. Stderr remoto Git non viene esposto. Configurazioni Git locali con include, helper, filtri, riscritture URL o programmi arbitrari non sono ammesse; hook e configurazione globale sono disabilitati.

La verifica di ruolo, progetto, target, profilo e credenziale viene ripetuta prima dell'invio e dopo l'approvazione del runner. Sono ammesse operazioni Git strutturate: non c'è una API per inviare shell o argv arbitrari. I viewer non gestiscono credenziali o sincronizzazioni.

## Interruzioni e riconciliazione

Il coordinator registra l'intento prima del dispatch SSH. Il runner ammette la mutazione attraverso il journal persistente, con operation ID, generazione e risorsa canonica. I processi mutanti possono partire soltanto dopo aver registrato il proprio gruppo di processo. Un timeout o una connessione persa non libera automaticamente la risorsa e non causa replay automatici.

In caso incerto, nuove scritture sullo stesso workspace o percorsi sovrapposti vengono rifiutate; letture e workspace disgiunti continuano. La riconciliazione SSH verifica sia il commit osservato sia la ricevuta interrogabile del nodo. Il nodo rifiuta la riconciliazione se il vecchio runner o un gruppo di processo registrato è ancora vivo. Per Push, l'assenza del commit atteso non basta: arrestare il client non dimostra che `receive-pack` sul server Git sia terminato. Quel caso resta da ispezionare manualmente sul servizio Git.

Non eliminare journal, cambiare identità fisiche o abbassare generazioni per rimuovere una quarantena. Non è una garanzia exactly-once per comandi arbitrari.

## Verifiche e limiti

`tests/remote-workspace-git.test.ts` esegue il vero runner, Git reale e un server smart HTTP autenticato mediante uno shim del trasporto SSH, su filesystem temporanei. Copre due profili, permessi, clone/fetch/pull/push, conferme, reply perso, revoca, interruzione dopo merge, quarantena persistente del nodo, risorsa disgiunta, riconciliazione, identità discordante, compatibilità dei vecchi runner e assenza di segreti nelle ricevute/argv. `tests/workspace-git.test.ts` conserva la verticale locale e verifica anche Fetch.

Queste sono fixture locali, non una prova di accesso ai server di produzione. Il rollout deve aggiornare il runner e verificare una repository canary sul target autorizzato. Il percorso supportato resta HTTPS smart Git con token personale: SSH verso il server di esecuzione e autenticazione HTTPS al servizio Git sono due connessioni distinte. Checkout collegati con `.git` file, configurazioni Git custom e merge non fast-forward richiedono ancora l'editor. Le mutazioni esterne al dominio del runner, effettuate direttamente da altri programmi sul nodo, non diventano un lock distribuito automaticamente.
