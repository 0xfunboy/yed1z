# Contributor handoff

Begin with [the first session](docs/GETTING-STARTED.md) and [the system boundaries](docs/ARCHITECTURE.md). Use a temporary state directory and fixture accounts. Keep operator configuration and real user data out of this checkout.

## Find the owner of a change

| Area | Source | First verification |
| --- | --- | --- |
| Identity | [Credentials](src/server/credentials.ts), [passkeys](src/server/passkeys.ts), [browser enrollment](web/passkeys.ts) | [Access tests](tests/access-controls.test.ts) and an independent recovery device |
| Inference | [Gateway](src/server.ts) and [facade](src/server/inference-facade.ts) | [JSON and streaming behavior](tests/facade.test.ts) under separate identities |
| Harness | [Orchestrator](src/orchestrator.ts) and [modules](src/orchestration) | Verify task dependencies, approval and interruption behavior |
| Web and editor | [Web application](web/app.ts) and [extension](vscode/src/extension.ts) | Compare a browser session with a disposable editor profile |
| Creative tools | [Studio operations](docs/STUDIO-OPERATIONS.md) and [Unreal design](docs/UNREAL-PLAN.md) | [Worker tests](tests/studio-production.test.ts) and separate [native checks](docs/UNREAL-BUILD.md) |
| Packaging | [Build](scripts/build.ts), [VSIX writer](scripts/vsix-writer.ts) and [release files](scripts/release-files.ts) | [Independent build](README.md#build-and-test) and [dependency inventory](docs/DEPENDENCY-INVENTORY.md) |

## Qualify a change

1. Record the starting revision and working tree. Reproduce the issue against a disposable project.
2. Add a check at the affected boundary. Exercise failure, cancellation and another user's access where applicable.
3. Run the [build sequence](README.md#build-and-test). Review skipped tests and optional tools explicitly. The four API tables in the documentation feed the embedded manual. Rebuild the web client and extension after changing them.
4. Keep source identity, runtime digest, extension checksum and observed service identity together in a private release record. Never infer deployment from a branch name.
5. For a running installation, preserve a rollback package and a tested recovery point. Check that the selected instance is the only writer. Verify the served digest, permissions and client behavior after a controlled rollout.

Use the [security reporting process](SECURITY.md) for sensitive findings. Include only synthetic evidence in public changes.
