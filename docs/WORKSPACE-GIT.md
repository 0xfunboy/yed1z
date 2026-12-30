# API reference for the bundled manual

| Request | Description |
| --- | --- |
| `POST /api/conversations/:id/git/state` | Verifica `expectedWorkspace` e legge il checkout della conversazione. In una sottocartella esclude profili, origini e ricevute della radice. |
| `POST /api/conversations/:id/git/profile` | Verifica `expectedWorkspace` e seleziona `profileId` nella cartella iniziale. |
| `POST /api/conversations/:id/git/sync` | Verifica `expectedWorkspace` e applica le azioni di sincronizzazione descritte sotto, solo nella cartella iniziale. |
| `GET /api/projects/:id/git` | Stato locale osservato, origini abilitate, profili personali, selezione, ricevute recenti dell’utente. |
| `POST /api/git-profiles` | Crea un profilo con `label`, `origin`, `username` e `token` facoltativo. |
| `PATCH /api/git-profiles/:id` | Aggiorna il proprio profilo. Omettere `token` conserva la credenziale. Una stringa vuota la rimuove. |
| `DELETE /api/git-profiles/:id` | Rimuove profilo, credenziale e selezioni associate. Prima occorre riconciliare eventuali operazioni incerte. |
| `POST /api/projects/:id/git/profile` | Imposta la selezione personale con `profileId`. Una stringa vuota la azzera. |
| `POST /api/projects/:id/git/sync` | `action` accetta `inspect`, `clone`, `fetch`, `pull`, `push`, `reconcile`. Ogni richiesta identifica il `profileId` scelto. Clone richiede `repository` e `branch`. Pull e push includono anche `expectedHead`. Push richiede `expectedRemoteHead` e `confirm:true`. La riconciliazione usa `operationId`, `executorStopped:true` e `note`. |
