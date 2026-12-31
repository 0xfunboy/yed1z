# Architecture and trust boundaries

[Documentation](README.md) · [API](API.md) · [Access controls](ACCESS-CONTROLS.md)

YED1Z separates three decisions. **Which model should respond?** **Which machine may run tools?** **Where may a reviewed artifact be delivered?** A choice in one category grants no rights in the other two.

```text
 Browser                  VS Code                  Inference client
    │                        │                            │
    └───────────┬────────────┘                            │
                │                                    JSON or SSE
                ▼                                         │
        Coordinator  ◄─────────────────────────────────────┘
         ├── Identity, project access and conversations
         ├── Model routing ─────► Local engines or authorized providers
         ├── Task execution ────► Approved runners and project folders
         └── Studio jobs ───────► Media workers and versioned artifacts
```

## Follow a request

1. **Identity.** The server checks the credential and resolves the caller's rights. A public monitor may expose aggregate telemetry. It cannot confer permission to read private conversations or change engine state.
2. **Context.** A conversation belongs to a project. The coordinator assembles permitted history, instructions and selected inputs for the next turn. External routes can receive this context. Choose a local route when that transfer would be inappropriate.
3. **Inference.** The gateway matches the request to eligible models, accounts and available hardware. A distributed route needs all its resource groups. Contention can cause a wait even when a model appears in the catalogue.
4. **Action.** The orchestration layer checks tools, grants and task dependencies. A runner works in its authorized folder. The model's proposal is input to this decision. The server independently decides whether the action can proceed.
5. **Evidence.** Reviewers can inspect tool results, changes and recorded usage. Missing measurements remain unknown. Reconcile interrupted writes against the destination before retrying them.

## Choose a client

| Client | What the user controls | Integration boundary |
| --- | --- | --- |
| Browser | Conversation, selected server, workbench and approvals | The server mediates project and filesystem access |
| VS Code | Chat alongside the open folder and native editor tools | The extension host supplies editor context and uses its own credential |
| Inference API | Model selection, request and response stream | Scoped keys operate within their owner's inference rights |

## Operate a deployment

Keep application source, immutable builds and writable state separate. Treat the state directory, backups and authentication material as private. Preserve a single active writer for a deployment. Verify both the runtime digest and the identity of the state before accepting a restore.

Provision runners and media workers independently. Application permissions complement operating-system isolation. Review tool versions, allowed folders, resource ceilings and network access on each worker. The [operator guide](STUDIO-OPERATIONS.md) covers media configuration. The [dependency inventory](DEPENDENCY-INVENTORY.md) distinguishes bundled libraries from optional software.

## Read the implementation

Start with the [server](../src/server.ts), [inference facade](../src/server/inference-facade.ts), [orchestrator](../src/orchestrator.ts), [browser application](../web/app.ts) or [editor extension](../vscode/src/extension.ts). The [contributor handoff](../HANDOFF.md) pairs each area with relevant checks.
