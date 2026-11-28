# RC2 — matrice requisiti e audit

Candidato: 1.0.0-rc.2, 28 novembre 2026. La matrice originaria è stata confrontata con il checkout installato. Le verifiche ripetute e i gate fisici aperti sono nella [consegna integrata](INTEGRAZIONE-GATEWAY-RC2.md).
“Verificato in fixture” indica codice esercitato con HTTP, filesystem, SQLite e processi controllati; non significa collaudato sul cluster.

## Finding del precedente audit

| Finding | Stato RC2 | Implementazione e prova | Limite residuo |
|---|---|---|---|
| F01 Antigravity read-only non garantito | Corretto, fail-closed | Backend e wrapper rifiutano prima dello spawn; routing esclude ruoli di lettura. tests/antigravity-readonly.test.ts. | Il coder mutativo resta per operatori fidati. Una futura sandbox richiede prova sul runtime reale. |
| F02 Nuovo run scrive su workspace incerto | Corretto | Identità canonica macchina/percorso, overlap e journal; guard dopo lease e approvazione; restart + nuova missione concorrente + RC disgiunta. tests/execution-regression.test.ts. | Ricette esterne possono delegare fuori dal processo; la riconciliazione deve coprire questi effetti. |
| F03 Dist modificabile senza cambiare digest | Corretto | Digest artefatto distinto, copia congelata, approvazione riferita ai byte, health/rollback della versione. tests/execution-regression.test.ts e control-plane.test.ts. | Ricetta applicativa reale da migrare e provare; sorgenti e dipendenze non sono un'immagine arbitraria. |
| F04 Taglio silenzioso a 24 messaggi | Corretto | Selezione per budget, copertura completa, checkpoint versionati, manifest esatti ai cambi rotta. tests/context-continuity.test.ts e rc2-product.test.ts. | Sintesi estrattiva, finestre finite; copertura parziale dichiarata. Nessun trasferimento del ragionamento privato. |
| F05 Bridge autentica senza ammissione | Implementato e verificato in fixture | Gruppi atomici, journal persistente, generazioni, ricevute, disconnessione/EOF/5xx incerti, switch conteso. tests/node-admission.test.ts. | Esclusività degli ingressi/firewall da attestare su ogni macchina. Due journal indipendenti non sono una transazione distribuita. |
| F06 Switch/stop legacy senza auth | Corretto nel componente incluso | Token obbligatorio, bind loopback predefinito, body limitato, credenziali distinte. Handler Python provato con engine stub. | Aggiornare unità e chiamanti reali; il file incluso non prova quale versione è attiva sul nodo. |
| F07 Run/evidenze oltre bootstrap irraggiungibili | Corretto | Keyset pagination, conteggi/cursori, dettaglio autorizzato e caricamento nella UI. 1.000 run/5.000 evidenze in fixture. | Restano da misurare molti thread/contenuti grandi nel bootstrap. |
| F08 Citazione vecchia non consultabile | Corretto | Lettura esplicita di revisione approvata e hash originale; ACL corrente, revoca/ritiro, snapshot derivati rimossi. tests/knowledge.test.ts. | Una fonte rimossa resta non disponibile: non si ricrea il testo privato per completare il dossier. |
| F09 Ricerca viewer disabilitata in UI | Corretto | Ricerca lessicale e lettura fonti consentite; indicizzazione/authoring/agent execution ancora proibiti. DOM + HTTP. | Semantica delle fonti condivise da verificare sul corpus del team. |
| F10 Continuità UX e percorso causale | Migliorato | Stessa shell HUD, posizione/bozze su coordinator con CAS, readiness condivisa, checkpoint, manifest, dossier, artefatto/operazioni. | Non è una sala di co-controllo della stessa missione fra utenti; VS Code reale e prova con Funboy/Cooper da completare. |
| F11 Evidenze release citate ma assenti | Corretto per questa consegna | Bundle, log, riepiloghi, script, manifest, checksum e Git bundle inclusi nel pacchetto. | Le prove live RC1 non presenti nell'input non vengono inventate o dichiarate ripetute. |

## Piano originale P1–P9

| Gate | Evidenza disponibile RC2 | Stato complessivo |
|---|---|---|
| P1 Continuità | 60 turni, vincolo corretto, 429 prima di output, secondo account/finestra ridotta, due manifest; origini conservate. API Web/native, bozze CAS e revoche. | Locale superato. Tre runtime reali e passaggio nell'editor reale da collaudare. |
| P2 Connessioni/utenti | Profili esistenti preservati; readiness catalogo/chat/tool distinta; riparazione, ACL, consumo probe; native read-only bloccato se non garantito. | Fixture superata. Due login reali Codex/Antigravity e quota effettiva da validare. |
| P3 Controllo squadra | Suite esistente su DAG, pause, steering, reassegnazione, revisione/verifica; nuove prove/ricevute e dossier collegati. | Preservato e regressioni superate. Concorrenza live multi-client e modulo condiviso da osservare. |
| P4 Routing/contesa | Prenotazione atomica Strix, CUDA indipendente, probe esterno con attesa/cancel, lease/node journal, quote e stime esplicite. | Fixture superata. Dominio fisico e cancellazione reale da attestare. |
| P5 Chat/misure | Saluto con zero inferenza, benchmark HTTP loopback n=60; code n=30 per gruppo; dati assenti restano assenti. Consumi probe separati. | Locale superato. Niente nuovo benchmark GPU/cloud. |
| P6 Grafica | Chromium reale: 25/25 scenari passati; hash degli asset e controlli in browser-smoke.json. Stessa UI impacchettata nel VSIX. | Browser locale superato. Extension host/Remote SSH e osservazione degli utenti restano gate live. |
| P7 Produzione/recupero | Artefatto immutabile, health versione errata, rollback digest, step persistenti, crash e figlio sopravvissuto, journal interrotto. | Fixture superata. Ricetta applicativa e canary reale obbligatori prima del cutover. |
| P8 Gateway/scala | Suite compatibilità Chat Completions/Responses/streaming/alias; storico con ACL/pagine; contesa tra chiamanti del nodo. | Locale superato. Tutti i client/alias/tunnel installati da censire. |
| P9 Installazione | Typecheck, test, build, smoke, packaging; prova vera base RC1 → RC2 → backup RC1; monorepo e Git bundle. | Candidato consegnato; installazione nel vostro ambiente da validare con handoff. |

## Requisiti del vostro modo di lavorare

| Esigenza | Comportamento attuale | Passo ancora necessario |
|---|---|---|
| Stesso account, chat diverse | Thread separati, stato canonico, bozze per thread e confronto CAS quando due client scrivono la stessa bozza. | Le persone che condividono l'identità rimangono indistinguibili nei log. |
| Account diversi, risorse condivise | ACL per account/progetto, scheduler centrale, nodi e runner con ammissione. | Configurazione fisica completa e prova degli ingressi esterni. |
| RC diverse con modulo comune | Workspace/run/commit/prove attribuiti; writer isolati o serializzati; quarantena per overlap. | Registry di versioni del modulo, pin di dipendenza, integrazione sul candidato comune; nessuna deduzione dalla sola chat. |
| Astra per C complesso, altro modello per log | Ruoli/rotte e pool autorizzati, qualità minima, stime costo/tempo. | Delegazione semantica automatica da valutare su task reali; il prezzo non prova competenza. |
| Esaurimento quota | Fallback HTTP pre-output autorizzato e manifest di ogni nuova rotta. | Non estendere alla cieca a stream parziali, effetti già iniziati o sessioni native non trasferibili. |
| Qwen occupato, switch a modello grande | Attesa bounded, stesso gruppo fisico, nessuno switch ammesso sul gruppo ancora occupato nel dominio registrato. | Misure di residency e policy RAM multi-servizio per eviction di encoder/visione. |
| Rifiuto cloud → locale | Il progetto e il suo contesto rimangono disponibili per una rotta locale autorizzata. | Non è implementato un riconoscitore universale di rifiuti con replay automatico: prima vanno distinti testo finale, errore tecnico ed effetti. |
| Tutto in produzione | Evidenze, artefatto, approvazione, target, health e rollback collegati. | Target/ricette reali e requisiti del prodotto distribuito: l'harness non può certificare codice arbitrario dalla sola risposta dell'agente. |

## Ordine consigliato dopo il canary

1. Chiudere i gate hardware/OAuth/VS Code reali dell'handoff con prove correlate alla revisione.
2. Valutare routing e continuità su un corpus del team con correzioni, dipendenze comuni e task falliti.
3. Aggiungere residency/eviction osservabili e priorità dei servizi sulla 3090, con budget di memoria e costi di ricaricamento.
4. Definire RC e moduli condivisi come oggetti versionati, con test di integrazione del candidato comune.
5. Aggiungere collaborazione esplicita sulla missione, attribuzione per persona e un'integrazione di artefatti grandi in registry immutabile.
