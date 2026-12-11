# Documentazione di YED1Z

## Documenti di riferimento

| Per sapere… | Apri |
|---|---|
| Come si lavora in un server, da soli o con il team, e cosa deve ritrovare chi riprende la chat | [Guida e mappa del prodotto](GUIDA-PRODOTTO.md) |
| Come il coordinatore costruisce il contesto, sceglie un adapter e affida le operazioni al runner del workspace | [Architettura dell’harness](ARCHITETTURA.md) |
| Quali comportamenti devono essere preservati nel tempo | [Invarianti di prodotto](PRODUCT-INVARIANTS.md) |
| In quale ordine colmare le lacune e con quale prova accettare ogni modifica | [Piano verso la produzione](PIANO-PRODOTTO-1.0.md) |
| Quale build è stata qualificata, con quale VSIX e per quali operazioni | [Manifest di rilascio](../release/manifest.json) · [Handoff del team](../HANDOFF.md) |

Il piano descrive il risultato atteso. Per una verifica sulla versione distribuita, parti dal campo `verification` del manifest e leggi l’esito dell’operazione che ti interessa. Per identificare il runtime servito, confronta `artifactDigest` di `GET /health` con `runtimeArtifactDigest` nel manifest. Per esempio, aprire la radice dalla pagina **Gestisci server** e ottenere dal modello l’elenco dei file della stessa radice richiedono due prove distinte. [Registro di qualifica e ricevute](../release/README.md)

## Per chi lavora nella Control Room

| Operazione | Dove andare |
|---|---|
| Scegliere la macchina, aprire una chat privata o restringerla a una cartella | [Server e cartelle](https://yed1z.ai/control#view=manual&topic=server-folders) · [Conversazioni](https://yed1z.ai/control#view=manual&topic=conversations) |
| Verificare un collegamento o registrare un alias SSH | [Gestisci server](https://yed1z.ai/control#view=servers) · [Procedura nel manuale](https://yed1z.ai/control#view=manual&topic=ssh-alias-import) |
| Collegare VS Code allo stesso coordinatore e usare il PC locale o un extension host remoto | [Guida dell’estensione](../vscode/README.md) |
| Capire chi può usare un account, quali modelli può scegliere e cosa accade alla quota | [Account e deleghe](GUIDA-PRODOTTO.md#account) · [Selezione e alternative](GUIDA-PRODOTTO.md#routing) |
| Affidare un’attività alla squadra, seguire i task o concedere una delega | [Flusso dell’orchestratore](FLUSSO-ORCHESTRATORE.md) · [Ruoli e deleghe delle missioni](RC6-ORCHESTRATION.md) |
| Esaminare lo stato Git e le ricevute delle operazioni sul server | [Git remoto](GIT-REMOTE.md) |
| Controllare quali informazioni del team entrano nel contesto | [Memoria e pubblicazione delle fonti](KNOWLEDGE-MEMORILLA.md) |
| Vedere i motori e le risorse hardware impegnate | [Monitor hardware](https://yed1z.ai/) · [Stato della flotta](https://yed1z.ai/cockpit) |

## Per chi gestisce o sviluppa l’installazione

| Attività | Riferimenti |
|---|---|
| Installare, creare utenti, esportare lo stato o preparare un ripristino | [Avvio locale](../README.md#avviare-unistanza-locale) · [CLI](RIFERIMENTO-CLI.md) · [Preparazione e rollback della RC6](HANDOFF-RC6.md) |
| Collegare un engine o verificare come un adapter segnala capacità e disponibilità | [Nodo di inferenza](NODO-INFERENZA.md) · [Adapter](ADAPTERS.md) · [Routing](ROUTING.md) · [Procedura CUDA 8090](OPERAZIONI-CUDA-8090.md) |
| Configurare il target su cui operano gli strumenti | [Runner ed esecuzione](EXECUTION.md) |
| Integrare un client via HTTP e verificare parametri, autenticazione e risultati | [API del coordinatore](API.md) · [Riferimento funzioni e client compatibili](RIFERIMENTO-FUNZIONI.md) |
| Modificare il codice e verificare l’interfaccia nel browser | [Convenzioni del repository](../AGENTS.md) · [Qualifica in Chromium](BROWSER-QA.md) |
| Ricostruire un difetto nella scelta degli strumenti o nel passaggio tra modelli | [Riprodurre il caso Server-Dev-RPC](evidence/SERVER-CHAT-2026-12-11.md) · [Audit della chat del 10 dicembre](AUDIT-CHAT-HARNESS-2026-12-10.md) |

Nei contratti API e nelle procedure di migrazione compare ancora `projectId`. È un identificatore interno che serve anche a recuperare dati esistenti. Nel flusso di lavoro una persona sceglie il server e apre una conversazione. [Architettura](ARCHITETTURA.md)

## Storico e prove

Questi documenti conservano le decisioni, i collaudi e i limiti delle rispettive versioni. Per ripetere una prova, usa la revisione e le condizioni indicate nel relativo resoconto.

| Periodo | Materiale |
|---|---|
| Aggiornamenti successivi a RC6 | [Handoff cronologico](../HANDOFF.md) · [Indice delle verifiche](../release/README.md) · [Ricevute originali](../release/evidence/) |
| RC6 | [Rollout](ROLLOUT-RC6.md) · [Audit del team](AUDIT-RC6-TEAM.md) · [Verifiche della consegna](VERIFICA-RC6.md) |
| RC5 | [Rollout](ROLLOUT-RC5.md) · [Prove e limiti del ripristino](RC5-MIGRATION.md) |
| RC3 e RC4 | [Verifica RC3](VERIFICA-RC3.md) · [Consegna RC4](CONSEGNA-RC4.md) |
| RC1, RC2 e gateway precedente | [Consegna RC1 e benchmark](CONSEGNA-1.0-RC1.md) · [Handoff RC2](HANDOFF-RC2.md) · [Integrazione del gateway](INTEGRAZIONE-GATEWAY-RC2.md) |
| Gateway 0.4 e precedenti | [Verifica 0.4](VERIFICA.md) · [Migrazione storica](MIGRATION.md) · [Servizio Python originario](../gateway.py) |
| Evoluzione del workbench | [Primo disegno server/cartella](WORKSPACE-SERVER-DESIGN.md) · [Audit delle conversazioni](AUDIT-UX-CONVERSAZIONI.md) |

Per risalire a una modifica specifica consulta il changelog e le copie delle consegne precedenti. [Changelog](../CHANGELOG.md) · [Archivio di rilascio](../release/history/)
