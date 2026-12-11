# Ricevute rintracciabili durante la revisione

Stato: correzione in verifica; non costituisce una nuova consegna qualificata.

Il candidato `d2c413bac704f85255c8f19c0e3ae4a94e807a11`, runtime
`8c0e7c6d347c98076ba92ec071816b92b208e979c204be564cfed2c8f24fb0eb`,
ha superato 1.327 test e cinque letture nella stessa conversazione attraverso
Qwen, Antigravity, Claude, Codex e nuovamente Qwen. La missione successiva ha
completato piano e worker, con sei strumenti e due effetti approvati. La
revisione ha restituito un verdetto negativo, conservato senza alterazioni.

## Difetto osservato

Nel contesto effettivamente inviato al revisore, la compattazione aveva omesso
tutte le sei osservazioni del worker. La sezione obbligatoria conservava il
conteggio delle ricevute, ma non i loro identificativi. Lo strumento
`read_turn_evidence` richiedeva proprio uno di quegli identificativi e non
offriva un elenco. La ricevuta del comando era presente e consultabile nello
scope autorizzato: il difetto riguardava la sua individuazione.

La prima correzione, `b24d0fb`, ha superato 1.330 test ed è stata confezionata,
ma non attivata. Una verifica aggiuntiva con cinque letture consecutive ha
mostrato che gli estratti web integrali occupavano ancora il contesto minimo
obbligatorio del revisore. L'indice da solo non chiudeva quindi il difetto.

## Contratto corretto

- Il contesto minimo conserva un indice limitato delle ricevute correnti,
  distinto dal loro contenuto e dal verdetto.
- Nella revisione, le fonti web recuperabili conservano un riferimento obbligatorio
  compatto; gli estratti integrali possono essere omessi e riletti attraverso
  gli strumenti autorizzati. Le normali chat e i worker mantengono il proprio
  trattamento delle fonti web.
- Il lettore permette di scoprire le ricevute a pagine e di aprire un risultato
  specifico. L'assenza di metadati facoltativi non equivale a un'operazione fallita.
- Ogni richiesta ricontrolla proprietario, conversazione, run, assegnazione,
  dipendenze dirette e tentativi correnti. Un cursore non concede autorizzazioni.
- La lettura non esegue nuovamente comandi e non trasforma una revisione negativa
  in un'approvazione. I file correnti rimangono oggetto di lettura indipendente.

## Qualifica richiesta

Verificare il contesto minimo e il trasporto effettivo, la scoperta paginata,
le revoche e i cambi di tentativo, quindi il percorso completo proposta → indice
→ ricevuta nel coordinatore. La verifica reale della revisione deve evitare il
replay degli effetti già conclusi. Le prove precedenti restano attribuite ai
loro sorgenti; una verifica successiva non cambia il risultato storico.

Il browser JavaScript isolato resta indisponibile e fuori da questo incremento.
Le altre limitazioni documentate, incluso il recupero delle ricevute di un
precedente tentativo durante la ripresa di una missione, restano distinte.
