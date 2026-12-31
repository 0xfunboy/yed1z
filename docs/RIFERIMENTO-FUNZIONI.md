# Control Room endpoint directory

[API guide and examples](API.md) · [Access controls](ACCESS-CONTROLS.md) · [Server and workspace endpoints](WORKBENCH-SERVER-2026-11-30.md) · [Git endpoints](WORKSPACE-GIT.md)

Use this directory to identify a request by task. The web and editor manuals index the same tables. Replace placeholders such as `{id}` or `:id` with the appropriate resource ID, encoded as a single path segment. A route appearing here does not guarantee that the current user can call it.

| Goal | Start with | Check before continuing |
| --- | --- | --- |
| Resume work in another client | [Session and event stream](#session-and-event-stream) | Refresh the user's authorized state and latest run. |
| Coordinate people and agents | [Team and task permissions](#team-and-task-permissions) | Check membership, explicit capabilities, remaining budget and task dependencies. |
| Deliver a reviewed change | [Run controls](#run-controls) | Inspect evidence, verification digest, approval and target identity. |
| Connect a model | [Connections and routes](#connections-and-routes) | Distinguish the provider, credential owner and selectable model route. |
| Report usage | [Usage and operations](#usage-and-operations) | Check the scope and whether a measurement exists. |

## Team and task permissions

A project member can participate in shared work without gaining access to another person's private history or credentials. A mission grant limits which parts of that run the member can inspect or control. Delegation also consumes the parent's budget.

| Request | Description |
| --- | --- |
| `GET /api/conversations` | Search your conversation history across pages with `projectId`, `q`, `cursor` and `limit`. The list returns metadata without message bodies. |
| `GET /api/projects/{projectId}/team-profile` | Read team roles, budgets and revision. Earlier projects receive a compatible view. |
| `PUT /api/projects/{projectId}/team-profile` | Save roles, tools and limits with `expectedVersion`. The coordinator restricts tools to the role's authority. |
| `GET /api/runs/{runId}/tasks` | Page through saved tasks. The number of logical tasks can exceed the number of active agents. |
| `GET /api/runs/{runId}/tasks/{taskId}/messages` | Read the task discussion and read receipts. |
| `POST /api/runs/{runId}/tasks/{taskId}/messages` | Send `text` with `idempotencyKey` and optional mission evidence. The coordinator attributes the message to the authenticated sender. |
| `POST /api/runs/{runId}/tasks/{taskId}/delegate` | Create a child task under the parent's permissions and remaining budget. |
| `POST /api/runs/{runId}/tasks/{taskId}/cancel-branch` | Stop the selected branch. Existing evidence and unresolved effects remain available for review. |
| `GET /api/runs/{runId}/grants` | Inspect explicit grants, effective capabilities and the current sharing revision. |
| `PUT /api/runs/{runId}/grants` | As the owner, set `view`, `steer`, `approve` or `release` for current members. Supply `expectedRevision` to detect concurrent updates. |
| `POST /api/accounts/{accountId}/access-review` | Verify restored HTTP access on the affected account with a note, route ID and incident timestamp. The check leaves provider policy and account credentials unchanged. |

## Pages and status

| Request | Description |
| --- | --- |
| `GET /`, `GET /index.html`, `GET /cockpit/classic` | Open the hardware dashboard. Static resources use `/static/`. The pages also support HEAD requests. |
| `GET /control`, `GET /control/`, `GET /control/index.html` | Open the project Control Room. A mission link can carry `project`, `conversation`, `run` and `view=journey` in its fragment. |
| `GET /cockpit` | Open the fleet monitor. The server serves approved client assets under `/assets/`. These pages and assets support HEAD. |
| `GET /health`, `GET /api/health` | Inspect public coordinator health, including `ok`, `status`, version, artifact digest and the first observed engine label when available. |
| `GET /api/dashboard` | Read the dashboard view of hardware, measurements, engine state and gateway activity. Private dashboards require authentication. |
| `GET /api/telemetry` | Read engine activity, rates, in-flight work, upstream measurements, daily totals and up to 15 personal API sessions. Guests receive no personal sessions. |

## Session and event stream

Recover an interrupted connection by sending the last processed event ID. A truncated replay means the client needs a fresh bootstrap. The per-run JSON event log below remains available for a detailed reconstruction.

| Request | Description |
| --- | --- |
| `POST /api/login`, `POST /api/auth/verify` | Where key login is enabled, submit `token`, `key` or `admin_key` for a session lasting up to 12 hours. An explicit bearer check at `/api/auth/verify` validates the key without setting a cookie. Failed key attempts are rate limited. |
| `POST /api/logout` | End the current browser session and expire its cookie. Logout leaves the user's key in place. |
| `GET /api/bootstrap` | Read the signed-in user's projects, conversations, runs, evidence, connections, available routes, targets and telemetry. |
| `GET /api/events` | Subscribe to authorized SSE updates. Resume with `?after=ID` or `Last-Event-ID`. Replay covers up to 500 events. Refresh bootstrap on `replayTruncated`. Heartbeats arrive every 15 seconds. Limits are eight streams per user and 128 across guests. |
| `POST /api/me/deliveries/{runId}/read` | Mark a verified delivery notification as read using its digest. Bootstrap lists pending notices for the owner. |
| `GET /api/me/appearance` | Read personal appearance preferences. The result is empty before the first save. |
| `PATCH /api/me/appearance` | Update `theme` to `system`, `light` or `dark`, and `motion` to `on` or `off`. Omitted preferences stay unchanged. Authenticated viewers can save their own choices. |

## Projects and membership

Removing project access can affect running work. If the coordinator reports a conflict, review the open runs and uncertain operations before retrying.

| Request | Description |
| --- | --- |
| `POST /api/projects` | Create a project with `name` and optional `description`, `routes` and `routing`. A permitted embedding route can be assigned at creation. Returns 201. Each owner may have up to 100 projects. |
| `PATCH /api/projects/{id}` | Owners and administrators can change project details and routing for `primary`, `coder`, `reviewer`, `researcher` and `embedding`. Clear an assignment with an empty value. Execution settings require operator authority. Open work can block configuration changes. |
| `GET /api/projects/developer-candidates` | List developers available for a new project by ID, name and role. |
| `GET /api/projects/{id}/developers` | Read the project owner and members. Owners and administrators can also see candidates. |
| `DELETE /api/projects/{id}` | Delete the project and related records as an owner or administrator. An authorized retry returns 200. Open work or unresolved effects return 409. Workspace files, repositories, shared credentials, node journals and backups remain separate. |
| `PATCH /api/projects/{id}/developers` | Add or remove IDs using `add` or `remove`. Use `addAll: true` for all currently eligible developers. Returns the updated team. |

## Conversations

| Request | Description |
| --- | --- |
| `POST /api/conversations` | Start a personal conversation in an accessible project with `projectId` and optional `title` and `routeId`. Returns 201. |
| `GET /api/conversations/{id}` | Read your messages, attributed routes and available metrics. |
| `PATCH /api/conversations/{id}` | Set a `title` of 1–200 characters. Optional `expectedTitle` detects changes from other clients and returns 409 on conflict. |
| `DELETE /api/conversations/{id}` | Delete your thread, draft, checkpoints and private prompt copies. Open runs or uncertain effects return 409. Existing branches, runs, evidence and project files remain. |
| `POST /api/conversations/{id}/branch` | Copy the conversation through `messageId` inclusive. Supply optional `title` and `expectedHistoryRevision`. A stale revision or streaming message in the selected prefix blocks branching. |
| `POST /api/conversations/{id}/messages` | Submit `text`, optional `mode` of `auto`, `chat` or `mission`, `routeId`, `routing`, up to 12 `attachmentIds` and `permissions` for writing, commands and deployment. Options include `maxIterations` from 1 to 32, `maxParallel` from 1 to 16 within team limits, `parentRunId` and `workspaceIsolation`. Returns 202. Missions and native CLIs require a trusted operator. |

## Run controls

An accepted request may still be waiting for an active operation to finish. Read the next event before assuming that work has stopped. Include the current `expectedUpdatedAt` when acting on shared work. For a chat resume, follow the [resume procedure](API.md#resume-interrupted-work).

| Request | Description |
| --- | --- |
| `GET /api/runs/{id}/events` | Read up to 200 durable JSON events ordered by ID. Start with `?after=ID` and follow `nextCursor` until it is null. |
| `POST /api/runs/{id}/pause` | Request a pause. The coordinator keeps completed tasks and evidence. |
| `POST /api/runs/{id}/resume` | Resume an eligible chat with required `expectedUpdatedAt` or continue a paused or interrupted mission. Resolve uncertain effects first. |
| `POST /api/runs/{id}/cancel` | Request cancellation and preserve the record of completed work. |
| `POST /api/runs/{id}/steer` | Add `text` up to 12,000 characters and request a pause. The owner can attach up to 12 personal project files. Resume explicitly to continue. |
| `POST /api/runs/{id}/reconcile` | Record `operationId`, an evidence `note`, `executorStopped: true` and the observed `outcome` of `applied`, `not_applied` or `rolled_back`. Reconcile Git references through the Git workflow. |
| `POST /api/runs/{id}/promote` | Send the SHA-256 `verificationDigest` to create a branch at the verified candidate commit. The receipt identifies the resulting reference. |
| `POST /api/runs/{id}/cleanup` | Clean up an eligible worktree after checking its state and outstanding edits. |
| `POST /api/runs/{id}/release` | Request a managed release with optional `verificationDigest`. HTTP 202 starts the applicable verification, approval, deployment and health checks. |

## Individual agents and approvals

| Request | Description |
| --- | --- |
| `POST /api/tasks/{id}/route` | Assign an authorized `routeId` to an eligible task. The journal preserves earlier attempts. |
| `POST /api/tasks/{id}/pause` | Pause a controllable researcher or coder in an active mission. Independent tasks may continue. |
| `POST /api/tasks/{id}/resume` | Resume a suspended agent after checking dependencies. |
| `POST /api/tasks/{id}/steer` | Send `text` to steer a single controllable agent. |
| `POST /api/tasks/{id}/cancel` | Cancel the selected agent's branch. |
| `POST /api/approvals/{id}` | Record an authorized decision with boolean `approved` on the specific pending operation. |

## Connections and routes

A provider describes a transport. An account supplies access. A model route selects a model through an account. Discovery checks availability and may return warnings. An explicit verification can consume model quota.

| Request | Description |
| --- | --- |
| `GET /api/connections/options` | Read visible connection presets and services. Members can attach credentials to approved HTTP services. Operators can configure providers. |
| `POST /api/connections/detect` | Send `{}` as an operator to check supported local addresses and configured providers. Read the detected candidates and scope. |
| `POST /api/connections` | Create, reuse or update a connection using `preset`, `providerId`, `accountId`, labels and applicable connection settings. Optional fields include `baseUrl`, `secret`, `shared`, `quotaDomain`, `requestId`, `nodeIds`, `resourceGroupIds` and `modelIds`. Review the returned account, catalog, warnings and next action. |
| `POST /api/providers` | Create a provider with `label` and `kind` plus optional `baseUrl`, `nodeIds`, `resourceGroupIds` and `tag`. Requires an operator. Returns 201. |
| `POST /api/accounts` | Create an account with `providerId`, `label` and optional `secret` and `shared`. Sharing and native identities require operator authority. |
| `GET /api/accounts/{id}/delegates` | As the owning operator, inspect `eligible` users, `userIds` and `shared` for this provider. |
| `PUT /api/accounts/{id}/delegates` | Replace delegates with up to 128 `userIds` and boolean `shared`. Native CLI access requires named operators and `shared: false`. |
| `POST /api/accounts/{id}/discover` | Refresh models and quota observations for your account. The 45-second check returns routes, state and warnings including observed standby. |
| `GET /api/accounts/{id}/login` | Read the current native login state for your own profile. |
| `POST /api/accounts/{id}/login` | Start an authorized provider login as the owning operator. Follow the returned operation and watch `account.login` events after HTTP 202. |
| `POST /api/accounts/{id}/login/respond` | Complete a pending consent step with `operationId` and `code`. For a supported Google flow, the matching callback URL is also accepted. |
| `DELETE /api/accounts/{id}/login` | Cancel the profile's active login attempt and read its state. |
| `POST /api/models` | As an authorized owner, create a route with `providerId`, `accountId`, `model` and optional `label`, `contextWindow` and `capabilities`. A duplicate on the same account returns 409. |
| `PATCH /api/models/{id}/account-routing` | Save `expectedRevision`, `priority` from 0 to 100, `reservePercent` from 0 to 99 and a time-limited `estimate` or `null`. Provider observations retain their source and timestamp. Conflicts return 409. |
| `PATCH /api/models/{id}` | Edit the route label, context, `chat`, `tools`, `vision` or `embedding` capabilities, resource groups and enabled state as an authorized owner. |
| `DELETE /api/models/{id}` | Archive an eligible route while preserving historical references. An authorized PATCH with `enabled: true` can reactivate it. |

## Artifacts and project knowledge

| Request | Description |
| --- | --- |
| `POST /api/artifacts` | Save a personal attachment with `projectId`, `name` and `content`. The 201 response includes metadata and a digest. Binary uploads require `encoding: "base64"`. |
| `GET /api/artifacts/{id}` | Read authorized attachment metadata and content. Check the encoding for binary responses. |
| `GET /api/artifacts/{id}/download` | Download original bytes with a normalized filename after integrity and ownership checks. |
| `DELETE /api/artifacts/{id}` | Delete your attachment when no personal run is open. |
| `POST /api/memories` | Propose a memory with `projectId`, `title`, `content` and `kind` of `method`, `decision`, `brief` or `document`. Select `private` or `project` scope and up to 32 personal project `sourceIds`. |
| `PATCH /api/memories/{id}` | Revise your memory's title, content, scope or status. Publishing requires authority. Approved, visible material can enter the model context. |
| `DELETE /api/memories/{id}` | Remove your memory, revisions and index entries. Historical citations remain subject to current permissions. |
| `POST /api/memories/search` | Search approved visible memories using `projectId` and `query`. Each result includes score and method. Viewers can use project knowledge search. |
| `POST /api/projects/{id}/knowledge/search` | Search passages using `query`, optional `limit` from 1 to 24 with default 8, and `maxChars` from 128 to 12,000 with default 6,400. Viewers use lexical retrieval. Eligible clients can use compatible vectors. |
| `GET /api/projects/{id}/knowledge/sources/{sourceId}` | Reopen an accessible source. Check a citation with `?revision=N&hash=SHA256`. Missing or revoked sources return 404. A stale version returns 409. |
| `POST /api/projects/{id}/reindex` | Update authorized vectors using the project embedding route. `?force=1` also rebuilds current vectors. A missing route returns 409. |

## Usage and operations

| Request | Description |
| --- | --- |
| `GET /api/usage` | Review `gateway`, `conversationTurns`, `missionCalls` and `legacy` separately. Their scopes differ. A null value means no measurement was available. |
| `POST /api/targets/:id/inspect-ssh` | As an operator or administrator, send `{}` for a read-only check of the configured SSH runner. Inspect the timestamp, duration and any classified failure. |
| `POST /api/telemetry/refresh` | Refresh the configured hardware probes and retrieve `telemetry`. Requires permission to make changes. |
| `POST /api/switch` | Supply an operator or administrator bearer key. Choose `providerId` or a configured `target` and `model`. Stopping with `action: "stop"` requires an approved stop operation. The coordinator holds the required resources during the change. |
| `GET /api/users` | Administrators can list local identities and roles. |
| `POST /api/users` | As an administrator, send `name` and `role` to create a user. Save the key securely when returned in the 201 response. |

## Model API

| Request | Description |
| --- | --- |
| `GET /v1/models` | List authorized model IDs, route IDs, names, upstream models, owners, aliases, optional context lengths and supported endpoints. Select a route with the capabilities your client needs. |
| `POST /v1/chat/completions` | Supply `model` and `messages` with system, user, assistant or tool roles. Optional fields include function `tools`, `stream`, `max_completion_tokens` or its alias `max_tokens`, and `routing`. Match tool results by `tool_call_id`. |
| `POST /v1/responses` | Supply `model` and `input` as text or message items. Options include `instructions`, `max_output_tokens`, function tools, namespaces and SSE. Continue with the required history and `function_call_output` items. Set `store: false` and omit `previous_response_id`. |
