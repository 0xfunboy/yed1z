# RC6 — audit UI e miglioramento verificato

29 novembre 2026. Audit su RC6 integrata nel checkout `/home/funboy/Gateway`; correzioni sul client TypeScript condiviso Web/VS Code. Nessuna modifica alla produzione da questa sessione QA. Dati, utenti e osservazioni dei test sono sintetici; zero chiamate ai modelli, CLI native o motori fisici.

## Problemi materiali corretti

1. **Scrittura dei nuovi ruoli:** selezionare «Modificare il codice» lasciava il set degli strumenti in sola lettura. Il nuovo ruolo non poteva scrivere. Ogni classe parte ora con strumenti utilizzabili; un cambio successivo conserva le restrizioni esplicite dell'operatore per quella classe. I ruoli già salvati mantengono i propri tool.
2. **Form non coerente con il server:** il profilo permetteva parallelismo 32 contro il limite server 16, istruzioni 12.000 contro 8.000, nome 80 contro 120. I limiti sono allineati e la validazione è precedente alla richiesta.
3. **Limite involontario della missione:** salvare Autonomia per modificare i permessi trasformava il default locale 3 in un override, anche con un profilo squadra 16. Ora la scelta «Usa il limite della squadra del progetto» è esplicita e inizialmente attiva. Un limite specifico della missione resta possibile e viene inviato soltanto se scelto.
4. **Duplicati nel picker:** profili personali dello stesso modello ricreavano più righe Opus/Sonnet/Hydrogen. Il primo passo presenta un solo modello logico; il secondo distingue account API automatici autorizzati e profili personali da fissare esplicitamente. La separazione dei pool e le policy del coordinator restano intatte. Annullare il secondo passo non cambia selezione, alternative o limiti; scegliere API conserva alternative e soglie, scegliendo same-model automatico. I profili personali non vengono usati nelle missioni.
5. **Disponibilità dei gruppi misti:** un profilo personale occupato non fa risultare occupato il modello con API utilizzabile; un'API con strumenti indisponibili non rende il modello utilizzabile in una missione tramite il profilo personale. Le motivazioni vengono mostrate, senza fallback silenzioso.
6. **Controlli dei reviewer personalizzati:** l’inspector limitava Pausa/Istruzione/Annulla ai ruoli legacy coder/researcher. Il backend ammette anche i ruoli definiti nel progetto; ora il client mostra gli stessi controlli per i task con roleId. La prova browser attraversa il vero task-control su un record volatile attivo sintetico e conferma il passaggio a blocked.
7. **Falso allarme nel dialogo permessi:** l'elemento errore vuoto appariva come fascia rossa anche prima di interagire. Ora resta nascosto fino a un errore reale.

8. **Selezioni legacy invisibili:** un ruolo con un modello personale, archiviato, scomparso o non più accessibile conservava l’ID senza mostrarlo tra le opzioni. Il salvataggio poteva fallire senza un modo diretto di rimuoverlo. Ora ogni scelta salvata indisponibile resta visibile con motivo e checkbox di rimozione esplicita; nessuna cancellazione all’apertura. Prova HTTP/SQLite con tre rimozioni e un modello valido conservato.

## Prove

- RC6 originale: `scripts/browser-smoke.ts`, **43/43** scenari Chromium riusciti, zero errori client/HTTP, zero inferenza (`browser-input.json`).
- Correzioni: TypeScript riuscito; `tests/rc6-ux.test.ts` + `tests/web.acceptance.test.ts`, **96/96**, nessun salto (`ux-fix-tests.log`). Le regressioni coprono limiti positivi/negativi, tool del writer, cancel del picker, profilo personale fisso, missioni negate, pool misto, conservazione del routing e limite squadra ereditato/esplicito.
- Bundle aggiornato: **43/43** scenari Chromium, zero errori client/HTTP, zero inferenza (`browser-fixed.json`), incluse 128 attività, pagine da 24 card, tooltip/menu, azioni account 320/480/1440, due temi, tastiera e reflow equivalente 200% (non zoom nativo).
- Sonda aggiuntiva `ux-human.ts`: **10 gruppi** di interazioni reali Chromium (`human-ux.json`). Salvataggio ruolo writer e profilo versione 2 via HTTP/SQLite; max17 rifiutato/max16 valido; ereditarietà limite 16; permessi di operator/viewer; messaggio task durevole; 480 e 320 senza overflow documento; modello unico con tre accessi, annullamento, pin personale, blocco missione personale e ritorno API automatico. Le osservazioni di disponibilità native sono fixture esplicite; non attestano CLI o OAuth reali.
- `git diff --check` riuscito.

## Illustrazioni del manuale

Tre PNG catturati dall'interfaccia reale con soli utenti e contenuti dimostrativi, 1440 px di larghezza, copiati in `web/manual-images/`: `guide-team-profile-rc6.png`, `guide-mission-access-rc6.png`, `guide-task-discussion-rc6.png`. Il profilo mostra quattro ruoli, 128 task logici e 16 attivi; il messaggio task è esplicitamente in attesa di lettura e non un'attività eseguita. Nessun segreto o contenuto privato dei progetti.

## Qualifica editor reale e finding sul nuovo manuale

Il candidato `candidate-1` (sorgente ccfd1f7, digest runtime c5564b0d86f6e696dff0d2c4c340f9ca4ee90301e4a615a6e5d88d983b7c6c34) passa **10 scenari** nel workbench ufficiale Microsoft VS Code 1.146.0 con VSIX 1.0.0-rc.6 installato, extension host attivo, SecretStorage e trasporto RPC reali, pannello osservato 290 px. Report `workbench.json`.

È emerso un difetto nel nuovo manuale: tre nuove immagini hanno callout vuoti, ma `renderArticle` legge sempre points[0][2], causando un TypeError aprendo quei tre argomenti. Segnalato subito al coordinatore della consegna, che sta preparando candidate-2 con regressioni su tutte le 35 guide IT/EN. Corretto nel candidato 2: **12 scenari nel workbench reale**, 35 guide IT e 35 EN, tre PNG caricati dal VSIX e ingranditi con focus restituito e dialoghi contenuti a 290 px (`workbench2.json`). Il VSIX 2 è stato installato anche nell’host SSH utente tramite CLI ufficiale VS Code 1.148.0; RC5 e metadata conservati in `/home/funboy/.local/share/yed1z-ops/backups/vscode-rc6-20261129`.

Il gate pubblico autenticato ha poi trovato un secondo difetto: le nuove PNG non erano nell’allowlist statica HTTP del server (404) anche se il VSIX le caricava correttamente. Segnalato per il candidato 3 con regressione HTTP su tutte le immagini. Nel browser pubblico sono già confermati dashboard hardware, 35 route in 17 modelli logici, Hydrogen unico con quattro modalità di accesso, GLM disponibile e squadra reale. Le scritture automatiche di posizione/bozza/preferenze sono intercettate localmente, nessun progetto/account reale modificato. Chiuso sul candidato 3: tutte le nuove immagini sono servite e decodificate dal dominio pubblico. Vedere esiti finali sotto.

## Limiti distinti

La suite browser è un controllo del client condiviso, non una sessione dell'extension host VS Code. Il workbench reale è stato provato separatamente sul VSIX 2; il bundle 3 è stato qualificato nuovamente con lo stesso workbench e con le correzioni legacy. Non ho misurato qualità, velocità o quote reali dei modelli; questo report non certifica dominio fisico, motori GPU, login personale o rollout pubblico. La finestra a 320/480 px non è un'app mobile nativa. I test di UI non costituiscono da soli una certificazione completa di accessibilità.

Per il collaudo umano successivo: usare progetti reali autorizzati e account personali distinti, aprire il modello dal workspace, controllare esplicitamente modalità Chat/Missione, scegliere la squadra del progetto, verificare discussione/diff/prove e aprire il dossier consegna. Dopo una negazione del provider, verificare che venga mostrata la ragione senza ruotare identità consumer.


## Esito finale del candidato distribuito

Candidato 3, versione `1.0.0-rc.6`, digest runtime `33fe6e9177acf0ae5852c1d794b61055cfe998af0c6c96c311d6269613f9828d`.

- `browser-final.json`: 43/43 scenari Chromium sul bundle finale; zero errori client/HTTP e zero chiamate modello.
- `human-candidate3.json`: 10/10 gruppi di interazioni usando il server.mjs finale e il client finale con stato sintetico: profili, writer, limiti, grant, mailbox, picker personale/API, reviewer custom, riparazione esplicita dei modelli legacy. Nessuna inferenza o CLI reale.
- `workbench3.json`: 12/12 scenari nel vero extension host Microsoft VS Code 1.146.0; pannello 290px, 35 guide IT e 35 EN, PNG impacchettati/zoom/focus verificati.
- `user-extension-final.json`: VSIX finale installato nell'host SSH utente con CLI ufficiale VS Code 1.148.0. Tutti i 25 file del pacchetto confrontati: byte runtime e asset identici; package identico salvo __metadata aggiunto dall'installer. SHA-256 VSIX `e51a6a24d364e38d971488c38622fcff29bf25b7d880e58582be4105c6e53a9d`. RC5 e VSIX2 conservati privatamente. Le finestre utente già aperte richiedono Reload Window per attivare il nuovo codice; non sono state interrotte automaticamente.
- `public-ui.json`: **9/9 verifiche sul dominio pubblico** con login reale e letture produzione: digest esatto, dashboard hardware, bootstrap 35 route/13 account, picker con 17 modelli logici, Hydrogen unico e 4 accessi, GLM presente, squadra del progetto, 70 aperture manuale, decode e zoom dei tre PNG nelle due lingue, 480/320px senza overflow. Zero errori client e zero mutazioni inattese.

La prova pubblica ha intercettato localmente cinque scritture automatiche di posizione; nessuna bozza è stata scritta, nessun modello/account/progetto è stato cambiato. Posizione e preferenze in produzione sono rimaste identiche alla lettura iniziale. La sessione temporanea di QA è stata chiusa. Le schermate con dati reali restano private in /tmp e non fanno parte della documentazione o del pacchetto pubblico.
