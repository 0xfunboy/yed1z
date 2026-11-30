# Harness nativo in VS Code — 30 novembre 2026

Il plugin ospita l’harness nello spazio dell’editor: progetto, conversazioni,
modello, orchestrazione, agenti, Journey, contesto e consegne. Il Web conserva il
workbench completo. Stato, autorizzazioni e API restano condivisi; la composizione
dell’interfaccia dipende dall’host.

## Come usarlo

1. Installa il VSIX della consegna e ricarica le finestre già aperte con
   **Developer: Reload Window**. L’ID rimane `funboy.haloforge`.
2. In alto scegli il progetto. Il nome della conversazione apre lo storico;
   `+` apre un nuovo thread. Il menu dell’harness contiene agenti, Journey,
   conoscenza, consegne, modelli, account, progetto/editor, cluster e manuale.
3. Scegli il modello e scrivi nel composer. Con tema Sistema, il pannello segue il tema dell’editor; un tema chiaro/scuro
   scelto esplicitamente resta una preferenza personale. La squadra si apre quando serve,
   senza occupare una colonna permanente. Il passaggio fra le viste conserva
   la bozza; lo storico espone ancora titolo completo e azioni della conversazione.
4. Espandi **Contesto di esecuzione** per leggere editor, macchina e cartella
   assegnati agli agenti. La cartella dell’editor può essere diversa.
5. In **Progetto ed editor**, **Associa la cartella di VS Code…** propone una
   cartella effettivamente aperta nell’host. Scegli il server autorizzato,
   verifica macchina e percorso e conferma l’associazione. La conferma viene
   rifiutata se la cartella o la sessione cambia durante l’operazione.
6. Per file, Source Control e Remote Explorer usa le viste native di VS Code.
   Le azioni contestuali aprono la finestra corrente e non cambiano implicitamente
   il server del progetto. Una vista assente è disabilitata; **Aggiorna viste
   dell’editor** ripete la verifica dopo l’attivazione di un’estensione.
7. **Gestisci server nel portale** apre la configurazione autorizzata del gateway.
   **Gestisci Git remoto nel portale** conserva il progetto nel collegamento.
   Profili Git del gateway e credenziali native di VS Code restano separati.

Il Web mantiene Explorer, ricerca file, barra attività, menu, schede e pannelli
ridimensionabili. Il plugin non monta questi elementi né carica un secondo
albero di file o una seconda vista Git. Il manuale IT/EN distingue ora i due
percorsi; vedere il capitolo **Harness in VS Code, bozze e contesto**.

## Responsabilità tecniche

| Modulo | Responsabilità |
|---|---|
| `web/ui/shell.ts` | Composizione Web o nativa, scelta prima del mount. |
| `web/native-harness.ts` | Navigazione e drawer dell’harness; proposta/verifica della cartella dell’host. |
| `web/native-workspace.ts` | Contesto progetto/editor, binding e collegamenti alle viste native o al portale. |
| `web/app.ts` | Stato comune, chat e funzioni dell’harness; controlli dopo le attese del dialogo progetto. |
| `vscode/src/ide-handoff.ts` | Comandi host ammessi, disponibilità reale e link verso il solo gateway configurato. |

L’host accetta solo i comandi enumerati per Explorer, Source Control e Remote
Explorer. Non accetta comandi, argomenti, percorsi o URL arbitrari dal webview.
Il coordinator continua a controllare grant, identità fisica, directory,
sovrapposizioni e quarantena prima del binding. I link non contengono la chiave
personale; non trasferiscono credenziali Git né associano automaticamente cartelle.

## Memoria del progetto per lo sviluppo

[PRODUCT-INVARIANTS.md](PRODUCT-INVARIANTS.md) raccoglie gli obiettivi accettati:
team, progetto/workspace, modello distinto dall’account, routing e quote,
contesto con provenienza, agenti, effetti incerti e consegna verificabile.
[AGENTS.md](../AGENTS.md) ne richiede la lettura insieme all’handoff corrente.

- [yed1z-product](../skills/yed1z-product/SKILL.md): sviluppo e audit dei flussi,
  scelta dell’host e conservazione delle capacità.
- [yed1z-release](../skills/yed1z-release/SKILL.md): qualificazione, identità dei
  byte, installazione, prove live e rollback.

Le skill sono canoniche nel repository e installate tramite symlink in
`~/.codex/skills/`: non ci sono copie locali divergenti. Entrambe superano il
validatore; un peer indipendente le ha applicate a tre richieste ambigue su
parità, stato live e ripristino di vecchi profili. Non concedono autorizzazioni
permanenti a deploy, push o riconnessione degli account.

## Qualifica e installazione

Il manifest della consegna e le evidenze di questo incremento distinguono
sorgenti, runtime, VSIX e osservazioni di produzione. Le prove di inferenza del
precedente rollout restano storiche: questo cambiamento non misura i modelli.

I tre profili Antigravity del coordinator restano disconnessi e le 17 rotte
archiviate. Nessuna prova di questo incremento ne richiede la riattivazione.
Il backup del rollout deve essere successivo all’ultima disconnessione; i vecchi
backup non devono essere usati per recuperare implicitamente quei login.

Il plugin usa Explorer, editor, diff, terminali ed estensioni già presenti in
VS Code. Questa consegna non introduce un nuovo extension host, terminale PTY o
debugger nel browser, né un’app mobile/desktop autonoma.

## Prove della consegna

| Verifica ripetuta | Risultato |
|---|---|
| Architettura, TypeScript, suite, build | 735/735 test; nessun fallimento o skip. |
| Smoke standalone e packaging | Superati; bundle senza dipendenze runtime esterne, VSIX prodotto. |
| Chromium con HTTP/SQLite reali | 51/51 scenari, zero errori client/rete inattesi. |
| VS Code ufficiale 1.146 | 17 scenari sul VSIX finale, 297 px osservati; Explorer/SCM, binding, chat, Journey, tema editor e layout. |
| Sito pubblico | 18/18 controlli: digest, dashboard, Web completo, conversazioni esistenti, manuale, catalogo API e profili disconnessi. |
| Quattro azioni del progetto | 10 combinazioni IT/EN fino a 240×450 in Chromium; focus Tab, composer e invio raggiungibili. |
| Installazione VSIX sul coordinator | 27 file confrontati con il pacchetto; esclusi solo i metadata aggiunti dall’installer a package.json. |
| Cutover | 150 record canonici e config conservati; tre profili disconnessi, zero rotte Antigravity abilitate. |
| Skill | Due validazioni, 25 riferimenti locali e tre casi applicati da un peer indipendente. |

Le categorie sono separate. Le fixture native e browser non effettuano inferenza.
I fallimenti intermedi del driver editor (Workspace Trust, grant della fixture,
attese dopo refresh e selector SCM/tema) restano attribuiti alla QA nelle prove.
La revisione visiva ha inoltre trovato una riga di azioni tagliata e l’inset del
webview: entrambi corretti, con nuova build e prove sui byte finali.

![Plugin nel vero VS Code, con dati sintetici di collaudo](../release/evidence/native-harness-2026-11-30/native-harness-final.png)

[Report editor](../release/evidence/native-harness-2026-11-30/native-harness-proof.json) ·
[Report browser](../release/evidence/native-harness-2026-11-30/browser-final.json) ·
[CI runtime](https://github.com/0xfunboy/yed1z/actions/runs/46398956402).

## Runtime e ripristino

Rollout eseguito il 30 novembre 2026 alle 11:20 Europe/Rome sul servizio utente
`yed1z-control-room.service`, porta 8081. L’ingresso API rimane sulla 18561.
I sorgenti sono `b1dafea5c99f9647d4352bafd4dacf08629d9e21`; il commit che contiene
il runtime verificato è `5b4fda09fc049b2c5e6ded5d06637646f731d222`.

```text
Runtime: 21c0b7e59508bdd0292a525c731792a5a1f3f55c7f381f180bddbfad8fb91b4b
VSIX:    e70bcab2739a21c306a7674fd7f1bc705d662b65c256aea49a43004b6f4f242e
```

Runtime immutabile:
`/home/funboy/yed1z-lab/consegne/2026-11-30-native-harness/runtime/21c0b7e59508bdd0292a525c731792a5a1f3f55c7f381f180bddbfad8fb91b4b/`.
Backup privato coerente, creato a coordinator fermo:
`/home/funboy/.local/share/yed1z-private-backups/rc6-native-harness-team-20261130T112031/`.
Non include questo backup nel repository o nell’archivio di consegna.

Coordinator, runner, bridge e i sei file runtime della dashboard hardware
conservano i byte precedenti. Sono cambiati gli asset della UI e la presentazione
nativa; non ci sono migrazioni di schema o configurazione in questo incremento.
La confezione conserva sorgenti, bundle, manifest e checksum coerenti.

Per ripristinare l’interfaccia precedente, prima drenare il servizio e accertare
l’assenza di effetti incerti. Ripristinare i drop-in del servizio dal backup
corrente, eseguire daemon-reload e riavviare. Il runtime precedente è
`d21be109a86f7ad6e4f12231fe243b7362402cf9cc749c4b5c49189f3cc8b194`;
verificarlo su `/health`. Reinstallare il VSIX precedente dalla consegna workbench
e ricaricare l’editor. Mantenere lo stato e i journal correnti: un rollback della
sola UI non richiede di sostituire SQLite o ripristinare credenziali eliminate.
Il rollback di questo incremento non è stato eseguito in produzione.
