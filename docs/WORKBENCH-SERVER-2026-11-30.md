# Connect a server and bind a project folder

[API guide](API.md) · [Endpoint directory](RIFERIMENTO-FUNZIONI.md) · [Git synchronization](WORKSPACE-GIT.md)

Use a server record to find an execution environment. Use a project binding to select the folder where work may run. The coordinator checks the signed-in user's access, machine identity, runner and allowed directory before it accepts a binding. Picking an inference model does not select an execution host.

## Use an existing server

1. Open the server list. Check the available actions and the most recent verification. A configured server may be offline or awaiting a runner.
2. Browse the server tree to locate the project. Verify the proposed directory. In VS Code, compare the editor folder with the location reported by the server.
3. Request a workspace preview for the project. Confirm the machine and absolute path with the user before saving.
4. Send the preview's `id` as `previewId` to the bind endpoint. Check the returned project and reopen its file tree to confirm the selection.

The following example assumes an authenticated client with `get` and `post` methods. `folder` is a directory returned by the browser. The example uses a previously registered server and requires no SSH credentials.

```js
const workspace = "/api/projects/" + encodeURIComponent(project.id) + "/workspace"
const preview = await client.post(workspace + "/preview", {
  serverId: server.id,
  path: folder.path
})
if (await reviewFolder(preview)) {
  const saved = await client.post(workspace + "/bind", { previewId: preview.id })
  await client.get("/api/projects/" + encodeURIComponent(saved.id) + "/files")
}
```

## Register a new server

Operators can import selected aliases or create a personal record. Submit only the configuration text needed to identify the aliases. Keep keys, tokens and credentials out of previews. The import reads metadata and leaves host authorization to the coordinator.

An administrator can provision a runner for an eligible host. The provisioning preview describes the host, root, runtime, runner digest, journal and expiry. Check whether it will reuse an existing journal. Confirm with the provisioning preview's own ID. Wait for successful attestation before binding a project. A workspace preview and a provisioning preview serve different operations.

## Server directory and delegated access

| Request | Description |
| --- | --- |
| `GET /api/workbench/servers` | List visible servers, grants, configured and observed state, and diagnostics. |
| `POST /api/workbench/servers` | Create a personal server record with a label and permitted metadata. The record grants no SSH access. |
| `PATCH /api/workbench/servers/:id` | Send `expectedVersion` with changes to the label, root, delegated access or status. Changing targets or ownership requires additional authority. |
| `DELETE /api/workbench/servers/:id` | Archive the record using `expectedVersion`. Files and execution journals remain on the host. |
| `GET /api/workbench/server-members` | Operators and administrators can list delegation candidates by ID, name and role. |

## SSH metadata and runner installation

| Request | Description |
| --- | --- |
| `POST /api/workbench/ssh/import/preview` | Preview SSH configuration from `text`. The importer does not execute `Include`, `Match` or `ProxyCommand` directives. |
| `POST /api/workbench/servers/import` | Send the same `text` and selected `aliases`. The importer skips existing registrations. |
| `GET /api/workbench/ssh/aliases` | Administrators can review the aliases in the coordinator's trusted configuration. |
| `POST /api/workbench/servers/import-coordinator` | Import selected `aliases` from the trusted coordinator configuration as an administrator. |
| `POST /api/workbench/servers/:id/provision/preview` | Inspect the target host and topology. Supply an optional `rootPath` and review the private, time-limited provisioning preview. |
| `POST /api/workbench/servers/:id/provision` | Confirm `previewId`. The administrator installs the identified runner and verifies its host and root before activation. |

## Directory access and workspace binding

| Request | Description |
| --- | --- |
| `GET /api/workbench/servers/:id/tree` | Browse a page under the authorized server root with `path` and optional `cursor`. |
| `GET /api/workbench/servers/:id/file` | Request a bounded preview and digest for the server file at `path`. |
| `POST /api/workbench/servers/:id/verify` | Verify the machine, directory, journal and runner generation. Supply `path` to check a specific folder. |
| `GET /api/projects/:id/files` | List project files with an optional relative `path` and pagination `cursor`. |
| `GET /api/projects/:id/file` | Open a project file by relative `path`. Project permissions and filesystem restrictions apply. |
| `POST /api/projects/:id/workspace/preview` | Send `serverId` and `path` to preview a project binding. The coordinator checks any editor proposal against the observed machine. |
| `POST /api/projects/:id/workspace/bind` | Consume `previewId` to save the binding and optional verification settings. The coordinator rechecks the directory and authority. |

## Handle changes safely

| Symptom | Response |
| --- | --- |
| The list changed while paging | Discard the cursor and read the first page again. |
| A registry edit returns `409 SERVER_CHANGED` | Reload the server and compare its version and grants with the intended change. |
| The preview expired or the directory changed | Request a fresh preview and review the new location. |
| The runner cannot attest its machine or journal | Leave execution disabled. Ask the administrator to verify the configured target and journal identity. |
| A folder opens in the editor but server access is denied | Confirm the selected host, current grant and permitted root. The editor's path alone cannot authorize server access. |
