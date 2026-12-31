# YED1Z documentation

[Product overview](../README.md) · [Evaluation guide](EVALUATION.md) · [Contributor handoff](../HANDOFF.md) · [Release notes](../CHANGELOG.md)

Start with the task you want to complete. These guides describe the source in this checkout. Confirm the installed version and enabled features with your operator.

| Goal | Start here | Check the result |
| --- | --- | --- |
| Evaluate YED1Z | [Product brief](PRODUCT-BRIEF.html) and [pilot](EVALUATION.md) | Compare a reviewed change with your current workflow |
| Set up the first instance | [Build](../README.md#build-and-test) and [first session](GETTING-STARTED.md) | Verify the endpoint, account and project folder |
| Work in VS Code | [Extension](../vscode/README.md) and [workspace behavior](WORKBENCH-SERVER-2026-11-30.md) | Confirm the editor and runner refer to the intended folder |
| Review changes | [Project grouping](GIT-PROJECTS.md) and [Git operations](WORKSPACE-GIT.md) | Check the selected repository, branch and diff |
| Connect an application | [Architecture](ARCHITECTURE.md), [API](API.md) and [operations reference](RIFERIMENTO-FUNZIONI.md) | Verify identity, streaming and authorization |
| Administer access | [Credentials and recovery](ACCESS-CONTROLS.md) | Rehearse revocation and lost-device recovery |

## Creative production

| Stage | Guide | Review before continuing |
| --- | --- | --- |
| Provision workers | [Studio operations](STUDIO-OPERATIONS.md), [media worker](../ops/media/README.md), [TripoSR](../ops/media/TRIPOSR.md) | Tool identity, asset rights and available compute |
| Prepare assets | [3D and games](STUDIO-3D.md) and [motion](STUDIO-MOTION.md) | Geometry, rig, scale and selected revision |
| Compose video | [Shots and VFX](STUDIO-SHOTS.md) | Timeline, tracking, layers and rendered frames |
| Generate Unreal source | [Design](UNREAL-PLAN.md), [gameplay](UNREAL-GAME.md) and [editor integration](UNREAL-EDITOR.md) | Source, asset hashes and import plan |
| Accept a native build | [Workstation guide](UNREAL-BUILD.md) | Build, import, package, launch and inspect the result |

## Release review

Use the [dependency inventory](DEPENDENCY-INVENTORY.md) to review build inputs. Read the [license](../LICENSE.md), [third-party notices](../THIRD_PARTY_NOTICES.md) and [reporting guidance](../SECURITY.md) before distribution. The printable product brief opens locally in a browser with the repository assets present.
