---
name: yed1z-product
description: Progetta, implementa o audita i flussi di yed1z conservando gli obiettivi dell’harness multiutente, multiprogetto, multimodello e multiagente. Usa per modifiche di prodotto o UX a questo repository; non per attività generiche su altri progetti.
---

# yed1z — continuità del prodotto

Il risultato deve far riuscire il lavoro dell’utente senza perdere capacità esistenti. Prima di modificare il prodotto, leggere [gli invarianti](../../docs/PRODUCT-INVARIANTS.md), [AGENTS.md](../../AGENTS.md) e [HANDOFF.md](../../HANDOFF.md), seguendo il collegamento all’incremento operativo corrente.

Questa skill è canonica in `skills/yed1z-product/` del repository. Quando viene scoperta attraverso un symlink, risolvere prima il percorso reale di `SKILL.md`: i riferimenti sono relativi a quella directory. L’installazione locale non è una copia indipendente degli obiettivi.

## Applicazione al lavoro richiesto

- Registrare il checkout, HEAD e modifiche locali; distinguere richiesta corrente, funzionalità già presenti, difetto riprodotto e risultato atteso. Una vecchia confezione o un handoff storico non sostituisce il codice corrente.
- Tradurre la richiesta nel percorso **persona → server → conversazione e cartella → modello → lavoro → consegna verificata**. Intervenire sui passaggi coinvolti conservando gli altri; non ridurre gateway, fonti di inferenza, gestione account o orchestrazione per semplificare la UI.
- Se il problema riguarda il picker, separare modello da account: selezione del modello in chat, routing automatico sulle identità autorizzate, gestione di quote/priorità nelle impostazioni. Se riguarda il workspace, verificare identità dell’esecutore e percorso reale prima di cambiare l’associazione.
- Per la UI scegliere esplicitamente l’host. Web desktop/mobile hanno il proprio workbench responsive. VS Code mostra l’harness e usa file, diff, Git, terminale e Remote Explorer nativi. Condividere codice e API non richiede duplicare chrome o explorer nel webview. Provare continuità e capacità, non l’identità grafica delle shell.
- Parti dall’intento umano. Per gli account usa azioni come Aggiungi, Modifica, Accedi di nuovo e Rimuovi. Controlli di accesso, raggiungibilità e catalogo spettano al coordinator, che mostra stato, data e rimedio quando serve. Una prova che usa quota rimane un’azione esplicita. Suggerisci il nome dall’identità confermata, conservando quello scelto dall’utente.
- Nelle barre laterali mostra un’azione primaria per voce e raccogli le opzioni occasionali in un menu. Accompagna i verbi con effetti reali: su Web Connetti apre una cartella tramite il runner SSH autorizzato, in VS Code il collegamento è di competenza dell’editor.
- Per il team conservare ruoli configurabili, budget, dipendenze, isolamento e provenienza. Per il contesto verificare il prompt assemblato e le correzioni correnti. Per una richiesta di implementazione verificare file/artefatto e prove: una risposta finale del modello non è la consegna.
- Rispettare disconnessioni, archiviazioni, revoche e quarantene esistenti. Non riattivare account Antigravity disconnessi per completare un test; non usare backup o cataloghi per recuperare implicitamente la loro autorizzazione.
- Per i modelli condivisi, mostrare agli operatori del team le stesse azioni di gestione. Nelle conferme di rimozione indicare il nome e l’effetto sulla disponibilità per il team. Il coordinator protegge account personali, credenziali, richieste in corso e rotte di servizio. Lo storico conserva i riferimenti e il seed rispetta l’archiviazione.
- Per interventi su API, modelli o Strix applicare [il requisito Copilot di Cooper](../../docs/PRODUCT-INVARIANTS.md#modelli-account-e-risorse). Preservare credenziali autorizzate e alias Qwen. La richiesta API da standby deve attendere e avviare Qwen attraverso il bridge condiviso anche quando l’ultimo modello residente era DeepSeek.

## Verifica proporzionata

Riprodurre il difetto e verificare il flusso positivo e il confine che può regredire: grant revocato, account indisponibile, host errato, effetto incerto o artefatto diverso secondo il caso. Riutilizzare i test pertinenti. Per cambiamenti visivi verificare browser e/o editor reali alla larghezza interessata; per soli documenti verificare riferimenti e coerenza senza attribuire nuove prove runtime.

Concludere con comportamento ottenuto, verifiche effettivamente eseguite e limiti aperti. Aggiornare gli invarianti soltanto per nuove decisioni di prodotto accettate; usare handoff ed evidenze per revisioni, risultati e stato distribuito.

## Riferimenti quando servono

- Intenti e Journey: [piano prodotto](../../docs/PIANO-PRODOTTO-1.0.md).
- Server, cartelle e SSH: [design workspace/server](../../docs/WORKSPACE-SERVER-DESIGN.md) e [Git remoto](../../docs/GIT-REMOTE.md).
- Squadre e autorizzazioni: [orchestrazione](../../docs/RC6-ORCHESTRATION.md) e [provider](../../docs/RC6-PROVIDERS.md).
- Build, pacchetto o rollout richiesto: leggere [yed1z-release](../yed1z-release/SKILL.md) per distinguere identità del checkout, artefatti e runtime.

Questa skill non autorizza messaggi esterni, push, deploy o nuove credenziali. Conservare l’autorizzazione già data nella sessione, senza richiederla di nuovo; una proposta di prodotto non amplia da sola il perimetro operativo.
