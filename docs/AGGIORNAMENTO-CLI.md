# Aggiornamento automatico delle CLI

Il timer utente `yed1z-cli-updater.timer` controlla ogni quattro ore le
release stabili dei due runtime gestiti dal coordinator. Il ritardo casuale
massimo è di dieci minuti. Dopo un periodo offline systemd recupera un
controllo saltato. Le versioni installate si leggono nel journal del servizio.

| Runtime | Fonte e verifica |
|---|---|
| Codex | Pacchetto npm ufficiale `@openai/codex`. Versione esatta e integrità del pacchetto, verifica di app-server, profilo isolato e RPC di catalogo. |
| Antigravity | Manifest ufficiale per piattaforma del bootstrapper Google. Archivio verificato con SHA-512 e handshake ACP v1. |

Fonti vendor: [OpenAI Codex](https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex)
e [installer Antigravity](https://antigravity.google/cli/install.sh).

Le verifiche usano una directory temporanea e un profilo vuoto. Il passaggio
alla nuova versione avviene solo dopo le prove. Quando il coordinator ha
richieste o processi CLI in corso, il timer rinvia il passaggio al prossimo
ciclo. La sostituzione del collegamento è atomica. I processi già avviati
continuano con il loro binario. Il gateway usa `managed/bin` come prima
directory del proprio `PATH` e delega gli aggiornamenti Antigravity al timer.
Il timer gestisce i comandi standard `codex` e `agy` del servizio Linux.
Un percorso assoluto impostato su una connessione resta sotto il controllo
di chi la amministra.

## Controllo e ripristino

```bash
systemctl --user list-timers yed1z-cli-updater.timer
journalctl --user -u yed1z-cli-updater.service -n 30
systemctl --user start yed1z-cli-updater.service
```

Il comando di ripristino usa la versione precedente conservata in
`managed/previous` e mette in pausa gli aggiornamenti del solo runtime
selezionato. Esegui `resume codex` o `resume agy` con lo stesso launcher
per riabilitarli.

```bash
runtime_tools="$HOME/.local/share/yed1z-runtime-tools"
flock -n "$runtime_tools/managed/update.lock" \
  /usr/bin/node "$runtime_tools/updater/update-native-runtimes.mjs" rollback codex
```

Le release adottate sono conservate in `managed/releases`. La pulizia
amministrativa può rimuovere i vecchi candidati dopo aver verificato che
non siano più riferiti da `bin`, `previous` o processi in corso.

## Installazione su un altro coordinator

Compila `dist/update-native-runtimes.mjs` con `npm run build`. Installalo
in `~/.local/share/yed1z-runtime-tools/updater/` e crea la directory
`managed` privata con permessi 0700. Prepara `managed/bin` con i link
ai binari ufficiali correnti. Per Codex conserva la directory del pacchetto
nativo accanto al binario. Per Antigravity usa una copia dedicata ad yed1z.
Aggiungi `managed/bin` in testa al `PATH` del servizio Control Room e
imposta `AGY_CLI_DISABLE_AUTO_UPDATE=true` sul servizio.

Installa `systemd/yed1z-cli-updater.{service,timer}` in
`~/.config/systemd/user/`. Il servizio usa Node 22 o successivo, npm,
tar e flock. Il controllo si appoggia al dashboard loopback del
coordinator e al cgroup di `yed1z-control-room.service`. Se la porta
locale differisce da 8081, imposta `YED1Z_CLI_IDLE_URL` sul servizio updater
con il suo indirizzo `http://127.0.0.1:PORT/api/dashboard`.
Ricarica systemd, riavvia il coordinator a lavoro terminato e abilita
il timer con `systemctl --user enable --now yed1z-cli-updater.timer`.
