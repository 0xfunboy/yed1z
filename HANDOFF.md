# RC19 contributor handoff

The coordinator, web application, editor integration and Studio share this repository. A self-hosted installation supplies the state directory, machine inventory, provider accounts, optional media software and runtime services separately. No production service is selected by this checkout.

## Engineering paths

| Area | Entry points and tests |
| --- | --- |
| Access | [CLI](src/cli.ts), [credential policy](src/server/credentials.ts), [WebAuthn](src/server/passkeys.ts), [browser ceremonies](web/passkeys.ts) and [integration tests](tests/access-controls.test.ts) |
| Inference | [Gateway](src/server.ts), [facade](src/server/inference-facade.ts) and [JSON and streaming checks](tests/facade.test.ts) |
| Harness and Studio | [Operator manual](docs/STUDIO-OPERATIONS.md), [3D](docs/STUDIO-3D.md), [shots](docs/STUDIO-SHOTS.md) and [integration tests](tests/studio-production.test.ts) |
| Unreal | [Design](docs/UNREAL-PLAN.md), [editor](docs/UNREAL-EDITOR.md), [gameplay](docs/UNREAL-GAME.md) and [workstation procedure](docs/UNREAL-BUILD.md) |
| Packaging | [Build](scripts/build.ts), [VSIX writer](scripts/vsix-writer.ts), [verification](scripts/release-files.ts) and [dependency inventory](docs/DEPENDENCY-INVENTORY.md) |

## Acceptance and rollout

Start with the exact lockfile on a trusted Linux build host. Use a disposable user and an empty output directory. Run the [documented build sequence](README.md#build-and-test), inspect skipped tests and run platform-specific checks on their matching hosts. Run the browser and VS Code flows against a disposable account. Verify a non-empty retained job, a second user's denial and recovery from a snapshot. Recheck session revocation.

Before upgrading a service, review the [private worker settings](docs/STUDIO-OPERATIONS.md#private-settings-and-upgrade-from-rc18). A dual-node bridge requires the private SSH alias in `YED1Z_STRIX_PEER_HOST`. Maintain strict host-key verification. Keep ordinary accounts and browser login behavior unchanged until the [passkey recovery](docs/ACCESS-CONTROLS.md) procedure has been tested. Stop admission for the component being switched, drain active jobs and keep the previous version and a validated recovery point available. Roll back on failed authorization, a mismatched runtime, missing files or unexpected load.

Store exact digests and deployment receipts privately. A passing source build cannot establish service health, client installation or native Unreal performance. Review changes in the [changelog](CHANGELOG.md) and read the [license](LICENSE.md) before redistribution.
