# YED1Z documentation

## Start here

| Goal | Reference |
|---|---|
| Work on a server alone or with a team and resume a conversation | [Product guide](GUIDA-PRODOTTO.md) |
| Trace how the coordinator assembles context, selects an adapter and delegates work to a workspace runner | [Architecture](ARCHITETTURA.md) |
| Identify the behaviors every release must preserve | [Product invariants](PRODUCT-INVARIANTS.md) |
| Prioritize remaining work and check the acceptance criteria | [Production roadmap](PIANO-PRODOTTO-1.0.md) |
| Identify the qualified build, VSIX and operations tested | [Release manifest](../release/manifest.json) · [Team handoff](../HANDOFF.md) |

The roadmap describes intended behavior. To check a deployed feature, follow the manifest’s `verification` field to the record for that operation. Compare `artifactDigest` from `GET /health` with `runtimeArtifactDigest` in the manifest to identify the running build. Opening a root directory in **Gestisci server** and asking a model to list its files require separate checks. See the [verification records and receipts](../release/README.md).

## Use the Control Room

| Task | Reference |
|---|---|
| Choose a machine, start a private chat or limit it to a folder | [Servers and folders](https://yed1z.ai/control#view=manual&topic=server-folders) · [Conversations](https://yed1z.ai/control#view=manual&topic=conversations) |
| Check a connection or register an SSH alias | [Gestisci server](https://yed1z.ai/control#view=servers) · [SSH alias instructions](https://yed1z.ai/control#view=manual&topic=ssh-alias-import) |
| Connect VS Code to the same coordinator from a local PC or remote extension host | [Extension guide](../vscode/README.md) |
| Check account access, model availability and quota handling | [Accounts and delegation](GUIDA-PRODOTTO.md#account) · [Model selection and alternatives](GUIDA-PRODOTTO.md#routing) |
| Assign work to a team, track tasks or delegate permissions | [Orchestration workflow](FLUSSO-ORCHESTRATORE.md) · [Mission roles and delegation](RC6-ORCHESTRATION.md) |
| Inspect Git status and operation receipts on a server | [Remote Git](GIT-REMOTE.md) |
| Review the team information included in a model’s context | [Shared memory and source publication](KNOWLEDGE-MEMORILLA.md) |
| See which inference engines and hardware resources are in use | [Hardware monitor](https://yed1z.ai/) · [Fleet status](https://yed1z.ai/cockpit) |

## Operate and develop YED1Z

| Task | Reference |
|---|---|
| Install the application, create users, export state or prepare a restore | [Local setup](../README.md#avviare-unistanza-locale) · [CLI](RIFERIMENTO-CLI.md) · [RC6 preparation and rollback](HANDOFF-RC6.md) |
| Connect an engine or check how an adapter reports capabilities and availability | [Inference node](NODO-INFERENZA.md) · [Adapters](ADAPTERS.md) · [Routing](ROUTING.md) · [CUDA 8090 procedure](OPERAZIONI-CUDA-8090.md) |
| Configure the target where tools run | [Runners and execution](EXECUTION.md) |
| Integrate an HTTP client and verify parameters, authentication and results | [Coordinator API](API.md) · [Function reference and compatible clients](RIFERIMENTO-FUNZIONI.md) |
| Change the code and verify the browser interface | [Repository conventions](../AGENTS.md) · [Chromium checks](BROWSER-QA.md) |
| Reproduce an issue with tool selection or model switching | [Server-Dev-RPC reproduction steps](evidence/SERVER-CHAT-2026-12-11.md) · [December 10 chat audit](AUDIT-CHAT-HARNESS-2026-12-10.md) |

API contracts and migrations use `projectId` internally to retrieve existing data. In the Control Room, users select a server and open a conversation. See [Architecture](ARCHITETTURA.md) for the relationship between these concepts.

## Historical records

Each report documents the decisions, checks and limitations of a specific release. To reproduce a result, use the revision and conditions recorded in that report.

| Period | Records |
|---|---|
| Updates after RC6 | [Handoff history](../HANDOFF.md) · [Verification index](../release/README.md) · [Original receipts](../release/evidence/) |
| RC6 | [Rollout](ROLLOUT-RC6.md) · [Team audit](AUDIT-RC6-TEAM.md) · [Delivery checks](VERIFICA-RC6.md) |
| RC5 | [Rollout](ROLLOUT-RC5.md) · [Restore tests and limitations](RC5-MIGRATION.md) |
| RC3 and RC4 | [RC3 verification](VERIFICA-RC3.md) · [RC4 delivery](CONSEGNA-RC4.md) |
| RC1, RC2 and the previous gateway | [RC1 delivery and benchmarks](CONSEGNA-1.0-RC1.md) · [RC2 handoff](HANDOFF-RC2.md) · [Gateway integration](INTEGRAZIONE-GATEWAY-RC2.md) |
| Gateway 0.4 and earlier | [0.4 verification](VERIFICA.md) · [Migration history](MIGRATION.md) · [Original Python service](../gateway.py) |
| Workbench development | [Initial server and folder design](WORKSPACE-SERVER-DESIGN.md) · [Conversation audit](AUDIT-UX-CONVERSAZIONI.md) |

To trace a specific change, consult the [changelog](../CHANGELOG.md) and [release archive](../release/history/).
