---
name: yed1z-release
description: Qualifica build, ZIP, VSIX, rollout e rollback di yed1z confrontando artefatti e runtime osservati. Usa per consegne o verifiche di produzione richieste; non attivare un rollout per una normale modifica locale.
---

# yed1z — consegna verificabile

Leggere [HANDOFF.md](../../HANDOFF.md) e il suo documento operativo corrente, [invarianti di prodotto](../../docs/PRODUCT-INVARIANTS.md), [release/README.md](../../release/README.md) e [manifest](../../release/manifest.json). Risolvere il percorso reale di questa skill prima dei riferimenti relativi quando l’installazione è un symlink al repository.

## Identificare il candidato reale

Distinguere e registrare:

| Identità | Evidenza da confrontare |
|---|---|
| Checkout corrente | Branch, HEAD, modifiche locali e stato remoto se push/merge rientrano nella richiesta. |
| Sorgenti qualificati | `sourceRevision`/tree dichiarati nel manifest e diff rispetto al checkout. I successivi commit documentali possono essere distinti. |
| Runtime costruito | `dist/build.json`, digest dei byte e revisione che contiene i bundle qualificati. La versione nominale RC può essere uguale per build diverse. |
| VSIX e ZIP | Contenuto, checksum e riferimenti ai sorgenti/bundle effettivamente inclusi; VSIX installato e VSIX prodotto sono prove diverse. |
| Servizio in esecuzione | Unità, percorso runtime, ingressi e identità restituita dal servizio osservati adesso. HEAD locale o un vecchio report non provano il rollout. |

Se manifest, prove, bundle e checkout non coincidono, spiegare la differenza e qualificare il candidato corretto. Non aggiornare soltanto etichetta o checksum per attribuire prove storiche a byte nuovi. Non ricompilare automaticamente per soli documenti: conservare l’identità dei bundle invariati e distinguere il commit di esportazione.

## Qualificare senza confondere le prove

Usare la versione Node dichiarata dal progetto e i comandi reali in `package.json`. Per una consegna applicativa eseguire `npm run check`, `npm run smoke` e `npm run package:vsix`, più le regressioni e i gate pertinenti all’incremento. Se codice o asset cambiano dopo la verifica, ripetere i controlli che ne dipendono.

Separare suite automatica, browser reale, VS Code reale, migrazione/restore, fixture SSH/inferenza e prove sul cluster. Annotare revisione, condizioni, numerosità ed esiti; non sommare categorie come se fossero un’unica suite. Un server HTTP fixture raggiunto da un nodo reale resta un remoto fixture. Non dedurre latenza dei modelli da benchmark loopback o riusare account disconnessi per completare la matrice.

Per UI condivisa provare il flusso nel browser e nel vero extension host: Web/mobile workbench e pannello harness VS Code hanno composizioni diverse. Il controllo del browser stretto non attesta da solo l’integrazione nativa.

Per cambi a gateway o ammissione Strix, verificare l’alias API di Cooper su catalogo, JSON e SSE. Provare in fixture Qwen richiesto da standby, contesa con DeepSeek e disconnessione prima del primo token. Sul nodo reale provare il caricamento da standby nella finestra autorizzata. Confrontare le associazioni delle chiavi prima e dopo e indicare quale credenziale autorizzata ha eseguito il collaudo.

## Distribuire nel perimetro autorizzato

Rilevare l’unità e il runtime attivi dai servizi e dal documento operativo corrente; non applicare porte, nomi o percorsi copiati da una vecchia RC. Conservare configurazione, identità, master key, database, allegati, profili e journal secondo il backup coerente previsto. Una copia canary dello stato non deve inviare comandi a target di produzione per errore.

Pubblicare byte qualificati da un runtime separato/immutabile e mantenere un ripristino concreto. Dopo il cutover verificare gli ingressi interessati, l’identità dell’artefatto, le API compatibili, dashboard e client coinvolti. Un health HTTP 200 con digest diverso è un fallimento. Dichiarare «live» solo dopo queste osservazioni, indicando eventuali verifiche non eseguite.

Per il rollback conservare ricevute e generazioni correnti, fermare nuove ammissioni e riconciliare gli effetti incerti prima di riprendere lavoro incompatibile. Non cancellare journal, abbassare fencing o riattivare profili disconnessi per far partire il vecchio binario. Il ripristino del coordinator non annulla una release applicativa già eseguita: verificarne separatamente la versione ripristinata.

## Documentare la consegna

Aggiornare manifest, checksum, indice delle prove e handoff del candidato effettivo. Escludere segreti, profili OAuth, database operativi e backup privati da repository/ZIP/VSIX. Conservare i resoconti precedenti come storici, attribuiti alla loro revisione. Riportare separatamente ciò che è compilato, testato, installato e osservato in produzione.

La skill definisce il metodo, non concede autorizzazioni permanenti a push, merge, installazioni o restart. Procedere sulle azioni già autorizzate dall’utente nella sessione; se manca l’autorizzazione a un’azione esterna, completare prima il candidato verificabile e chiarire soltanto quell’azione. Un esito incerto richiede ispezione e riconciliazione, non retry cieco.
