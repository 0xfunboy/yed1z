![YED1Z • Self-hosted AI workspace. Change models. Keep the project in focus.](docs/brand/cover.png)

# YED1Z

**An AI workspace for teams that build software, games and visual content.** Start in the browser or VS Code, bring your own models, and see exactly which files changed, which tools ran and what still needs review.

[**Try it locally**](#build-and-test) · [**Product brief**](docs/PRODUCT-BRIEF.html) · [**Guided evaluation**](docs/EVALUATION.md) · [**Documentation**](docs/README.md) · [**Commercial licensing**](#commercial-licensing)

## One conversation, from a question to a deliverable

A developer asks a local model to investigate a failing test. An authorized runner reproduces the failure in the project folder. Another model reviews the proposed change using the same conversation. The developer checks the diff and the new test result before deciding what to commit.

![Example workflow. A local model investigates a failure, an authorized runner applies and tests the approved change, and a person reviews the result.](docs/brand/workflow.png)

| What your team needs | How YED1Z helps |
| --- | --- |
| **A choice of models** | Use local inference and authorized providers in one conversation. Inspect route availability and usage before switching. |
| **Control over execution** | Choose where tools run independently of the model. Constrain work to an authorized folder and review requests for additional access. |
| **A shared review process** | Give agents distinct roles, dependencies and budgets. Follow progress, pause a run and inspect the evidence behind the answer. |
| **A path into production tools** | Review versioned assets, shots and game projects in Studio. Export selected revisions for further work, including a native Unreal Engine project. |

## Explore by workflow

- **Engineering** · [Run a small pilot](docs/EVALUATION.md), [connect VS Code](vscode/README.md) and [find related repositories](docs/GIT-PROJECTS.md).
- **Creative production** · [Prepare a 3D asset](docs/STUDIO-3D.md), [retarget motion](docs/STUDIO-MOTION.md), [build a shot](docs/STUDIO-SHOTS.md) or [verify an Unreal project](docs/UNREAL-BUILD.md).
- **Platform teams** · [Understand the architecture](docs/ARCHITECTURE.md), [review access and recovery](docs/ACCESS-CONTROLS.md) and [integrate the API](docs/API.md).

## Build and test

Use Linux with Node.js 24.24.0 or a newer 24.x release. See the [build environment](.github/workflows/verify.yml) for Python, Git, Poppler, Bubblewrap, user namespaces and the systemd user session required by integration tests. Start in the repository root.

```sh
umask 077
export YED1Z_BUILD_DIR="$(mktemp -d)"
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
npm run verify:reproducible
```

The build writes the server to `$YED1Z_BUILD_DIR/dist` and the extension to `$YED1Z_BUILD_DIR/artifacts`. The last check compares two independent builds. [Review the build inputs](docs/DEPENDENCY-INVENTORY.md) before sharing a package.

## Start a private instance

Use the same shell in a private terminal. The first command that initializes the service displays an administrator credential. Save it in a password manager and keep terminal output private.

```sh
export YED1Z_STATE_DIR="$(mktemp -d)"
node "$YED1Z_BUILD_DIR/dist/cli.mjs" init --name admin --config examples/strix-cluster.json
node "$YED1Z_BUILD_DIR/dist/server.mjs"
```

Open [Control Room on this computer](http://127.0.0.1:8081/control). The [example configuration](examples/strix-cluster.json) starts with empty provider and runner lists. Connect a model before asking for a response. Add a runner only when you want to operate on files. Follow the [first session guide](docs/GETTING-STARTED.md) for a safe trial and persistent storage.

You supply the hosts, accounts, model weights, media workers and licensed tools. External providers receive the context you authorize for their routes. Review that boundary before working with customer data. A generated Unreal project still needs a compatible editor, compilation and testing on your workstation.

## Commercial licensing

The [0xfunboy Non-Commercial License](LICENSE.md) makes the source available for non-commercial use under its terms. Commercial use requires separate written permission from [the project owner](https://github.com/0xfunboy). For a commercial evaluation, describe your workflow, team size and integration needs. Leave customer files and credentials out of the inquiry. [Third-party terms](THIRD_PARTY_NOTICES.md) apply separately.

[Release notes](CHANGELOG.md) · [Contributor guide](HANDOFF.md) · [Report a security issue privately](SECURITY.md)
