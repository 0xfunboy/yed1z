# YED1Z API guide

[Endpoint directory](RIFERIMENTO-FUNZIONI.md) · [Access controls](ACCESS-CONTROLS.md) · [Servers](WORKBENCH-SERVER-2026-11-30.md) · [Git](WORKSPACE-GIT.md)

Use **inference** when your application owns the message history. Use **project conversations** when you need persistent turns, tools, review decisions and downloadable results. The same model can serve both workflows. The permission to call it does not grant access to a project's files.

## Make a first inference request

Send requests over HTTPS. Use a scoped inference key for an application that only needs the model API. Read `GET /v1/models` first and select an available chat route by its returned `id`. The catalog depends on the caller's permissions. A real request can consume quota.

Run this example with Node.js 24 as an ES module. Set `YED1Z_BASE_URL` to the trusted HTTPS origin and `YED1Z_INFERENCE_KEY` through a secret manager. On the first run, leave `MODEL_ID` unset to list models without generating text. On the second run, set it to the selected ID. Keep credentials out of source, logs and screenshots.

```js
const { YED1Z_BASE_URL, YED1Z_INFERENCE_KEY, MODEL_ID } = process.env
const base = new URL(YED1Z_BASE_URL)
if (base.protocol !== "https:" || !YED1Z_INFERENCE_KEY) {
  throw new Error("Configure an HTTPS origin and an inference key")
}

async function request(path, body) {
  const response = await fetch(new URL(path, base), {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      "Authorization": "Bearer " + YED1Z_INFERENCE_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  })
  if (!response.ok) throw new Error("HTTP " + response.status)
  return response.json()
}

const { data } = await request("/v1/models")
if (!MODEL_ID) {
  console.table(data.map(({ id, endpoints }) => ({ id, endpoints })))
} else {
  if (!data.some(route => route.id === MODEL_ID)) throw new Error("Unknown model")
  const reply = await request("/v1/chat/completions", {
    model: MODEL_ID,
    messages: [{ role: "user", content: "Suggest a name for a lunar observatory." }],
    max_completion_tokens: 64
  })
  console.log(reply.choices[0].message.content)
}
```

For the Responses API, send a JSON body such as the one below to `POST /v1/responses`. Substitute your model ID. To continue, send the required history again in `input`. Omit `previous_response_id`. Use `stream: true` to receive server-sent events.

```json
{
  "model": "chosen-model-id",
  "input": "Write a one-line observatory launch announcement.",
  "instructions": "Use plain English.",
  "max_output_tokens": 64,
  "store": false
}
```

## Choose a route and queue policy

A pinned request stays on its route. To allow alternatives, supply `routing.strategy` as `auto` and list explicit `fallbackRouteIds`. The coordinator still checks model capabilities, context, quotas, permissions and resource availability. On responses whose headers are still open at admission, `X-Yed1z-Route` identifies the selected route and `X-Yed1z-Queue-Ms` reports measured queue time.

Set `routing.maxWaitMs` to an integer from 0 to 120,000. Zero requests immediate admission. The [inference handler](../src/server/inference-facade.ts) applies these defaults when no wait is supplied.

| Request | Default queue budget |
| --- | --- |
| Pinned JSON Chat Completions on a managed local route | 120 seconds, or 90 seconds through Cloudflare |
| Pinned streaming Chat Completions on a local route | 120 seconds |
| Other pinned requests on a managed local route | 120 seconds |
| Remaining inference requests | 8 seconds |

A queue timeout reports `QUEUE_TIMEOUT`. Startup, generation and network deadlines also apply. The conversation scheduler makes its own admission decisions.

## Start and follow a project turn

Use a signed-in project client. Each `:id` or `{id}` in this guide is a placeholder for an authorized identifier. Encode each path component separately.

1. Read `GET /api/bootstrap`. Choose an accessible project and review the current server and folder.
2. Send `{"projectId":"project-id","title":"Review the launch plan"}` to `POST /api/conversations`. Keep the returned conversation ID.
3. Post the body below to `/api/conversations/:id/messages`. HTTP 202 acknowledges the run. A client working in a bound folder should include the current `expectedWorkspace` where required.
4. Read `GET /api/runs/:id/events?after=0` with the **run ID**. Continue from `nextCursor`. Inspect the final run and dossier for results and evidence.
5. List `GET /api/conversations/:id/deliveries` with the **conversation ID**. Use its revision when downloading. On HTTP 409, refresh the list and review what changed.

```json
{
  "mode": "chat",
  "text": "Identify the main scheduling risk in this plan.",
  "permissions": { "write": false, "commands": false, "deploy": false }
}
```

### Execution budgets

| Work | Default allowance |
| --- | --- |
| Direct chat | Seven days, 32,768 model calls and 67,108,864 cumulative output tokens. Research, retries and model changes count toward the same turn. |
| Mission | Eight hours, 64 logical tasks, 512 model calls and 1,048,576 cumulative output tokens. Child tasks and review cycles share the budget. A role defaults to 128 tool rounds including the final reply. |
| Immediate service reply | The coordinator records the answer without calling a model. |

A configured team profile can lower [chat limits](../src/orchestration/chat-budget.ts). Context size, reasoning level, tools, remaining budget and provider policy constrain each call. After a tool action the usual HTTP inactivity limit is ten minutes. New content renews that timer while the overall turn clock continues.

### Resume interrupted work

Read the latest run and its operation receipts first. Only the owner can resume the [latest eligible chat turn](../src/shared/chat-resume.ts). Some failed turns qualify, including budget exhaustion and an incomplete model stream. Send `expectedUpdatedAt` from the refreshed run to `POST /api/runs/:id/resume`. Optional fields include `permissions`, `fullAccessGrantId` and `routeId`. Editor sessions also require fresh `editorScope` and the matching `editorConversationId`.

The coordinator rechecks the workspace, permissions and receipts. An explicit chat resume starts a new execution clock, keeps cumulative usage and uses the remaining budget first. An exhausted call or output allowance can renew within team limits. A mission retains its own budget.

| Outcome | What to do |
| --- | --- |
| `RUN_CHANGED` | Refresh the run before authorizing a new action. |
| `REMOTE_UNCERTAIN` or `NATIVE_UNCERTAIN` | Confirm that the executor has stopped and inspect the real effects. Record evidence through the matching reconciliation endpoint. |
| `INFERENCE_INTERRUPTED` | Read the saved output and receipts before continuing. Never replay a deployment or repeat a completed effect to reconstruct a response. |

### Administrator consent

In an administrator's own private chat, explicit consent to `commandPolicy: "unattended-v1"` allows the primary interactive agent to run commands without another prompt. Review the folder, execution mode and duration before approving. `serverExecution: "native-v1"` runs with the server account's access, including network resources and files outside the starting directory. `isolated-v1` uses the verified sandbox.

Use `POST /api/conversations/:id/full-access` to request a grant and `DELETE` on the same path with `grantId` to revoke it. The request requires the current `expectedWorkspace`, an allowed `durationMinutes` and `confirm: true`. A replacement can include `previousGrantId` to detect a changed grant. Existing grants retain their limits until explicitly updated. Pending operations keep their original approval requirements. Managed releases require separate approval.

<!-- ## Nuove API RC2 -->

## Team tasks and grants

| Request | Description |
| --- | --- |
| `GET /api/chat-status/quota/:routeId` | Read `observedAt`, `accounts` and `models` for the authorized cloud account. Count each shared `quotaBucketIds` window once. Local or inaccessible routes return empty lists. |
| `GET /api/conversations` | Search your titles and messages with `projectId`, `q`, `cursor` and `limit` from 1 to 100. Returns `items`, `nextCursor`, `total` and `hasMore` without transcripts. A cursor belongs to the same user, project and search. |
| `GET /api/projects/:id/team-profile` | Read the versioned team profile. Older projects can return a version-zero view without a write. |
| `PUT /api/projects/:id/team-profile` | Save `expectedVersion`, `roles` and `limits` as an authorized owner or administrator. The coordinator enforces tool permissions and ceilings of 128 logical tasks and 16 concurrent tasks. |
| `GET /api/runs/:id/tasks` | Page through the persistent task graph with `cursor` and `limit`. The result includes `items`, `total` and an optional `nextCursor`. |
| `GET /api/runs/:id/tasks/:taskId/messages` | Read the persistent task discussion within the mission. |
| `POST /api/runs/:id/tasks/:taskId/messages` | Post `text` and `idempotencyKey` with optional `evidenceIds` and `expectedUpdatedAt`. The URL fixes the recipient. Evidence must belong to this mission. |
| `POST /api/runs/:id/tasks/:taskId/delegate` | Delegate with `roleId`, `title`, `instruction` and `idempotencyKey`. Optional fields include `modelKey` and `expectedUpdatedAt`. The child shares the parent's authority, depth limits and mission budget. |
| `POST /api/runs/:id/tasks/:taskId/cancel-branch` | Cancel the selected task branch with optional `expectedUpdatedAt`. Sibling permissions remain unchanged. |
| `GET /api/runs/:id/grants` | Read `revision`, `grants`, `canManage`, `capabilities` and eligible candidates. Capabilities include `view`, `steer`, `approve` and `release`. |
| `PUT /api/runs/:id/grants` | As the owner, replace grants for current members with `expectedRevision` and a `grants` array of `userId` and `capabilities` entries. |
| `POST /api/accounts/:id/access-review` | Verify restored HTTP access with `routeId`, `expectedIssueObservedAt` and a 20–2,000 character `note`. This can consume quota and cannot change provider entitlements. |

## Projects and conversations

| Request | Description |
| --- | --- |
| `POST /api/projects` | Create a project with `name` and optional `description`, `memberIds`, `routes` or `routing`. Authorized operators can set `targetId`, `workspace`, `workspaceIsolation`, `verifyRecipeIds` and `deploymentRecipeId`. Isolation accepts `shared` or `git-worktree`. Returns 201. |
| `PATCH /api/projects/:id` | Update an existing project as its owner or an administrator. The coordinator rechecks authority for execution settings. Returns the updated project. |
| `GET /api/projects/developer-candidates` | List eligible developers for `memberIds` when creating a project. Candidates expose ID, name and role only. |
| `GET /api/projects/:id/developers` | Read the owner, members and `canManage`. Only owners and administrators see candidates. |
| `PATCH /api/projects/:id/developers` | Apply one membership change with `add`, `remove` or `addAll: true`. Revoking a developer with active work or uncertain effects returns 409. |
| `POST /api/projects/:id/reindex` | Rebuild authorized embeddings using the configured project route. A non-viewer receives indexing and skip counts. |
| `POST /api/conversations` | Create a conversation with `projectId` and optional `title` and `routeId`. The default `visibility` is `private`. Sharing with the project is explicit. The personal archive limit is 100,000. Returns 201. |
| `GET /api/conversations/:id` | Open your conversation with its messages and available measurements. |
| `PATCH /api/conversations/:id` | Rename with a `title` of 1–200 characters. Supply `expectedTitle` to catch conflicting edits with HTTP 409. |
| `DELETE /api/conversations/:id` | Delete your thread, draft, checkpoints and private prompt copies. Open work or uncertain effects block deletion. Existing branches, runs, evidence and project files remain. |
| `POST /api/conversations/:id/messages` | Submit `text` and optional mode, attachments, routing and permissions. Returns 202 with a run. Follow the run events to completion. |

## Connections and model discovery

| Request | Description |
| --- | --- |
| `GET /api/connections/options` | List `presets`, `configured` connections and `detectionScope`. Operators can add providers. Members use approved HTTP providers. |
| `POST /api/connections/detect` | Send `{}` as an operator to check local Ollama and LM Studio endpoints and visible configured services. The eight-second check avoids LAN scans and model startup. |
| `POST /api/connections` | Create, reuse or update a connection subject to role and ownership checks. Verification has a 15-second timeout. |
| `POST /api/providers` | Create a provider with `label` and `kind`. Optional fields include `baseUrl`, `tag`, `nodeIds` and `resourceGroupIds`. Requires an operator or administrator. |
| `POST /api/accounts` | Create a private account with `providerId`, `label` and optional `secret`. Sharing requires operator authority. |
| `POST /api/accounts/:id/discover` | Discover available models for your account. Returns models, account state and warnings within a 45-second limit. Native clients require operator access. |
| `POST /api/accounts/:id/login` | As the owning operator, start a native login. HTTP 202 returns the operation and account IDs. Follow `account.login` events. |
| `PATCH /api/models/:id` | The authorized account owner can update `label`, `enabled`, `contextWindow`, `capabilities`, `resourceGroupIds` and `routingEstimate`. Send `null` to clear the estimate. |

## Files, memory and administration

| Request | Description |
| --- | --- |
| `POST /api/artifacts` | Upload `projectId`, `name` and `content`. Optional fields include `conversationId`, `attachmentScope` and `encoding`. Text and Markdown allow 1 MiB. Use `base64` for PDF, DOCX, PNG, JPEG, WebP or GIF up to 5 MiB. |
| `GET /api/artifacts/:id` | Read authorized metadata and `content`. Binary JSON responses specify `encoding: "base64"`. |
| `GET /api/artifacts/:id/download` | Download the original bytes with their MIME type and attachment disposition after ownership and SHA-256 checks. |
| `DELETE /api/artifacts/:id` | Delete your attachment. An open run under your account blocks removal. |
| `POST /api/memories` | Propose a memory with `projectId`, `title`, `content`, `kind` and optional `scope` and `sourceIds`. Returns 201. |
| `PATCH /api/memories/:id` | Update your memory's title, content, scope or status. Each edit creates a revision. |
| `DELETE /api/memories/:id` | Delete your memory, revisions, chunks, index entries and vectors. Original documents and conversations remain. |
| `POST /api/memories/search` | Search visible approved memories with `projectId` and `query`. Results include the memory, score and retrieval method. |
| `POST /api/telemetry/refresh` | Refresh the configured probes as an authorized non-viewer. The coordinator selects the hosts. |
| `GET /api/users` | Administrators can list local users and roles. |
| `POST /api/users` | Administrators can create a user with `name` and `role`. Save the returned key securely when it appears in the 201 response. |

## Deliveries, branches and account activity

| Request | Description |
| --- | --- |
| `GET /api/conversations/:id/deliveries` | Get the collection revision, files and `unavailableCount`. Each entry records paths, artifact ID, size, MIME type, SHA-256, source, message and timestamp. |
| `GET /api/conversations/:id/deliveries/download?revision=<revision>` | Download the ZIP at the listed revision. A stale revision returns 409. An empty collection returns 404. |
| `POST /api/conversations/:id/deliveries` | The owning operator can attach up to 12 eligible project uploads to a user message with `messageId` and `attachmentIds`. A new receipt returns 201 and an identical retry returns 200. |
| `POST /api/conversations/:id/branch` | Branch through `messageId` inclusive with optional `title` and `expectedHistoryRevision`. The new thread records its origin and one-based message number. A revision mismatch returns `409 CONVERSATION_CHANGED`. Branching requires fewer than 250 of your conversations in this project. |
| `GET /api/runs/:id/events?after=N` | Read up to 200 ordered run events after ID `N` and continue from `nextCursor`. |
| `GET /api/accounts/:id/login` | Recover the owner's current login prompt after refreshing the client. |
| `POST /api/accounts/:id/login/respond` | Complete a pending Google consent step with `operationId` and `code` or its matching callback URL. |
| `DELETE /api/accounts/:id/login` | Cancel the active login attempt for this account. |
| `GET /api/usage` | Inspect your usage by account and route. Conversation turns are deduplicated across branches. |

## Inference and engine controls

| Request | Description |
| --- | --- |
| `POST /api/switch` | Supply an explicit operator or administrator bearer key and `providerId` to activate a configured engine. A cookie alone returns 401. Stopping requires a configured stop and health check. A resource lease covers the operation. |
| `POST /v1/responses` | Send stateless text `input` with optional `instructions`, function tools, namespaces and `function_call_output`. Streaming uses SSE. Keep the history in your client. |
| `POST /v1/chat/completions` e `POST /v1/responses` | For either endpoint, set `routing.strategy` to `auto` and supply `fallbackRouteIds` to permit alternatives. Pinned requests stay on the selected route. Check `X-Yed1z-Route` and `X-Yed1z-Queue-Ms` when present. |
| `GET /v1/models` | List authorized routes, upstream model names, compatible aliases and endpoints. Invoke native CLI tools through a project. |

## Run evidence and continuity

| Request | Description |
| --- | --- |
| GET /api/runs?projectId=&conversationId=&limit=&cursor= | Page through runs by project or conversation. Each page contains at most 200 items plus `total`, `hasMore` and `nextCursor`. |
| GET /api/runs/:id | Read a run under the current project and run permissions. |
| GET /api/evidence?projectId=&runId=&limit=&cursor= | List evidence by project or run with up to 1,000 items per page. |
| GET /api/evidence/:id | Read one authorized evidence record by ID. |
| GET /api/runs/:id/dossier | Open the run, context manifests, first evidence page, artifacts and verification receipt together. |
| GET /api/runs/:id/context | Inspect prompt metadata and digests for attempts and route changes. |
| GET /api/runs/:id/context?includeMessages=true | Request private prompt messages when every source remains accessible. The response indicates unavailable content. |
| GET /api/conversations/:id/checkpoint?revision= | Read the current checkpoint or a specified private revision. |
| PUT /api/conversations/:id/checkpoint | Save `objective`, `constraints`, `decisions`, `superseded`, `openWork`, `messageIds` and `sourceRefs` with required `expectedRevision`. |
| GET /api/me/position | Recover the last authorized location or `null`. |
| PATCH /api/me/position | Set `projectId` and `view` with optional `conversationId`, `runId` and `taskId`. Other active clients keep their current view. |
| GET /api/projects/:id/drafts/:conversation_or_new | Read the private draft and revision for an existing or new conversation. |
| PUT /api/projects/:id/drafts/:conversation_or_new | Save `text`, `attachmentIds` and `routeId` with `expectedRevision`. A `409 DRAFT_CONFLICT` preserves the concurrent draft. |

## Model checks and lifecycle receipts

| Request | Description |
| --- | --- |
| POST /api/models/:id/verify | Request a brief generation with optional `tools` verification. The scheduler and quotas apply. Verification does not execute tools with side effects. Test native clients in an authorized workspace. |
| PATCH /api/models/:id | The authorized account owner can update `label`, `enabled`, `contextWindow`, `capabilities`, `resourceGroupIds` and `routingEstimate`. Send `null` to clear the estimate. |
| GET /api/lifecycle | Inspect central engine-switch receipts, including uncertain operations. Operator access required. |
| POST /api/lifecycle/:id/reconcile | After checking the remote receipt, send `outcome` as `completed`, `not_applied` or `rolled_back` with `note` and `executorStopped: true`. |

## Shared project journey

The paths below are relative to `/api/projects/:id/journey`. For example, `GET /api/projects/:id/journey/:threadId/notes` reads the shared discussion. Participant visibility and access to a run's private evidence are independent.

| Request | Description |
| --- | --- |
| `GET /` | Under `/api/projects/:id/journey`, list project threads by creation time with run counts and the most recent run. |
| `GET /:threadId` | Under `/api/projects/:id/journey`, open a thread summary and a page of its runs. Personal endpoints retain private details. |
| `PUT /:threadId/share` | Publish a `title` of up to 200 characters and a `handoff` of up to 12,000. Send two empty strings to withdraw the summary. |
| `GET /:threadId/notes` | Read shared notes from newest to oldest with authors and timestamps. |
| `POST /:threadId/notes` | Post `text` of up to 8,000 characters with `clientId`. An identical retry returns the same note. Different text returns 409 and a retry after withdrawal returns 410. |
| `DELETE /:threadId/notes/:noteId` | Withdraw a note as its author, the project owner or an authorized administrator. |
| `POST /:threadId/continue` | Send `{}` to open or reuse your personal branch. Creating a new branch requires fewer than 250 conversations under your account. The client decides when to send the next prompt. |
