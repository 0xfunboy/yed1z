# API reference for the bundled manual

| Request | Description |
| --- | --- |
| `GET /api/workbench/servers` | Registro visibile con grant, stato configurato/osservato e diagnostica. |
| `POST /api/workbench/servers` | Crea metadata di un server personale; non concede autorità SSH dal browser. |
| `PATCH /api/workbench/servers/:id` | Modifica nome, root, deleghe e stato con expectedVersion. Target e proprietà richiedono autorità specifica. |
| `DELETE /api/workbench/servers/:id` | Archivia il server con expectedVersion; non elimina file o journal. |
| `GET /api/workbench/server-members` | Utenti selezionabili per deleghe; visibile agli operatori. |
| `POST /api/workbench/ssh/import/preview` | Analizza text del config SSH in metadati; non esegue Include, Match o ProxyCommand. |
| `POST /api/workbench/servers/import` | Importa gli aliases selezionati da text senza duplicare quelli esistenti. |
| `GET /api/workbench/ssh/aliases` | Anteprima degli alias nel config del coordinator, riservata agli amministratori. |
| `POST /api/workbench/servers/import-coordinator` | Importa gli aliases scelti dal config fidato del coordinator. |
| `POST /api/workbench/servers/:id/provision/preview` | Osserva nodo e topologia, rootPath facoltativa; restituisce anteprima privata a scadenza. |
| `POST /api/workbench/servers/:id/provision` | Conferma previewId, installa byte identificati e attesta prima di attivare il target. |
| `GET /api/workbench/servers/:id/tree` | Directory paginata sotto la root autorizzata; parametri path e cursor. |
| `GET /api/workbench/servers/:id/file` | Anteprima limitata del file indicato da path, con digest. |
| `POST /api/workbench/servers/:id/verify` | Attesta macchina, cartella, journal e generazione; path facoltativo. |
| `GET /api/projects/:id/files` | Albero paginato della cartella del progetto, path relativo e cursor facoltativi. |
| `GET /api/projects/:id/file` | File del progetto indicato da path relativo; applica ACL e protezioni filesystem. |
| `POST /api/projects/:id/workspace/preview` | Verifica serverId e path; proposta editor facoltativa confrontata con il nodo. |
| `POST /api/projects/:id/workspace/bind` | Consuma previewId, ricontrolla autorità/cartella e salva binding con impostazioni di verifica opzionali. |
