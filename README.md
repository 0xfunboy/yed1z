# YED1Z Control Room

**YED1Z è un harness distribuito per agenti di sviluppo**, accessibile dal web e da VS Code. Puoi usare Codex, Claude, Antigravity e modelli locali nella stessa conversazione. Il server scelto stabilisce dove lavorano gli strumenti e dove restano i file. Il modello scelto stabilisce chi risponde.

Puoi chiedere a un modello locale di esaminare una modifica e poi passare a un modello cloud autorizzato per discutere l’esito dei test. La conversazione mantiene la cartella di lavoro, la cronologia, le approvazioni e le ricevute degli strumenti. Il [coordinatore](docs/ARCHITETTURA.md) verifica quali strumenti e risorse sono disponibili per il nuovo turno.

## Aprire una conversazione

1. Accedi con la tua chiave personale e scegli un server dalla Home. Per verificare quale macchina risponde, apri **Gestisci server**. [Control Room](https://yed1z.ai/control) · [Gestisci server](https://yed1z.ai/control#view=servers)
2. Riprendi una conversazione oppure scegli **Nuova conversazione**. L’Explorer parte dalla radice autorizzata del server. Per lavorare in una sottocartella usa **Cartella della chat**. Il desktop locale di VS Code offre anche **Questo PC**. [Guida a server e conversazioni](docs/GUIDA-PRODOTTO.md)
3. Scegli il modello nel compositore. Se la rotta raggiunge la quota, le alternative utilizzabili dipendono dagli account autorizzati e dalla disponibilità degli strumenti richiesti. [Scelta del modello e alternative autorizzate](docs/GUIDA-PRODOTTO.md#routing)
4. Per controllare una risposta sui file, apri il risultato dello strumento nel turno e confronta percorso ed esito con l’Explorer. Se manca la ricevuta, l’operazione resta da verificare. Una riga di shell nel testo della risposta, da sola, documenta soltanto il comando proposto. [Manuale interattivo](https://yed1z.ai/control#view=manual)

## Capire il prodotto

| Domanda | Documento |
|---|---|
| Dove lavoro, chi può intervenire e che cosa vedo cambiando modello? | [Guida e mappa del prodotto](docs/GUIDA-PRODOTTO.md) |
| Come arriva un’operazione al server della conversazione? | [Architettura dell’harness](docs/ARCHITETTURA.md) |
| Quali vincoli deve rispettare anche una nuova integrazione? | [Invarianti di prodotto](docs/PRODUCT-INVARIANTS.md) |
| Quali interventi e prove mancano prima della produzione? | [Piano e criteri di accettazione](docs/PIANO-PRODOTTO-1.0.md) |
| Quale build è stata qualificata e quali percorsi sono stati esercitati? | [Manifest di rilascio](release/manifest.json) · [Registro delle prove](release/README.md) |

Il campo `verification` del manifest identifica la prova del candidato. La verifica del registro server, per esempio, riguarda le macchine mostrate e le azioni esercitate. La capacità di un modello di elencare davvero i file su quelle macchine richiede un turno con una ricevuta del runner. [Passaggio di consegne](HANDOFF.md)

## Avviare un’istanza locale

Per provare i bundle da un checkout Linux servono Node.js dalla 24.15 alla fine della serie 24 e la porta locale 8081 libera. L’esempio usa una directory dedicata ai file di lavoro e una seconda directory per lo stato del coordinatore. Esegui i comandi dalla radice del repository su una nuova installazione.

```bash
mkdir -p "$HOME/yed1z-workspaces"
export YED1Z_STATE_DIR="$HOME/.local/share/yed1z-control-room"
node dist/cli.mjs init --name operatore --workspace "$HOME/yed1z-workspaces"
node dist/server.mjs
```

Al primo avvio, `init` mostra la chiave dell’amministratore una sola volta. Usala su `http://127.0.0.1:8081/control`. Il monitor hardware è disponibile su `http://127.0.0.1:8081/`. Le operazioni CLI che aprono lo stato richiedono il coordinatore fermo. [Configurazione, backup e comandi CLI](docs/RIFERIMENTO-CLI.md)

Per VS Code installa il VSIX indicato nel manifest, apri **YED1Z** e scegli **Accedi a yed1z.ai**. Al primo accesso basta la chiave personale. Per un altro indirizzo usa **Configura connessione**. In Remote SSH, verifica in quale extension host è installato il pacchetto. [Istruzioni dell’estensione](vscode/README.md) · [Pacchetto qualificato e checksum](release/manifest.json)

## Sviluppare e verificare

```bash
npm ci
npm run check
npm run smoke
npm run package:vsix
```

`check` controlla architettura e tipi, esegue i test e ricostruisce i bundle. Lo smoke test avvia il prodotto compilato con stato temporaneo. Per una verifica sul campo, registra client, identità, server e fonte di inferenza effettivi insieme alla ricevuta dell’operazione. [Istruzioni per chi contribuisce](AGENTS.md) · [Indice tecnico e operativo](docs/README.md)

Il codice è distribuito con la **0xfunboy Non-Commercial License**. Gli adapter derivati da HaloForge conservano le proprie attribuzioni MIT. [Licenza](LICENSE.md) · [Attribuzioni](src/adapters/vendor/NOTICE.md)
