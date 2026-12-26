# YED1Z Control Room

**YED1Z lets you work with coding agents in a browser or VS Code.** Use Codex, Claude, Antigravity and local models in the same conversation. Your server selection determines where tools run and files reside. The model you choose generates the response.

For example, ask a local model to review a change, then switch to an authorized cloud model to discuss the test results. The conversation keeps its working directory, history, approvals and tool receipts. The [coordinator](docs/ARCHITETTURA.md) checks which tools and resources are available for each turn.

## Start a conversation

1. Sign in to the [Control Room](https://yed1z.ai/control) with your personal key and choose a server on the Home screen. Open [**Gestisci server**](https://yed1z.ai/control#view=servers) to confirm which machine is responding.
2. Resume a conversation or select **Nuova conversazione**. The Explorer opens at the authorized root on the selected server. Choose **Cartella della chat** to work in a subdirectory. A local VS Code desktop session also offers **Questo PC**. See [Servers and conversations](docs/GUIDA-PRODOTTO.md).
3. Select a model in the message composer. If the current route reaches its quota, your authorized accounts and the tools required for the task determine which [alternatives](docs/GUIDA-PRODOTTO.md#routing) are available.
4. To verify a file operation, open the tool result in the conversation and check the path and outcome against the Explorer. A shell command in a reply describes a proposed action. Without a tool receipt, execution remains unverified. See the [interactive manual](https://yed1z.ai/control#view=manual).

## Understand the system

| Question | Reference |
|---|---|
| Where does my work run, who can participate and what carries over when I switch models? | [Product guide](docs/GUIDA-PRODOTTO.md) |
| How does a tool request reach the server assigned to my conversation? | [Architecture](docs/ARCHITETTURA.md) |
| Which behaviors must new integrations preserve? | [Product invariants](docs/PRODUCT-INVARIANTS.md) |
| What work and verification remain before production rollout? | [Roadmap and acceptance criteria](docs/PIANO-PRODOTTO-1.0.md) |
| Which build passed qualification and what did the tests cover? | [Release manifest](release/manifest.json) · [Verification records](release/README.md) |

Follow the manifest’s `verification` field to the evidence for that build. A server registry test covers the machines and actions exercised in the interface. To confirm that a model can list files on a particular machine, look for a runner receipt from a conversation on that machine. See the [team handoff](HANDOFF.md) for the latest recorded deployment.

<a id="avviare-unistanza-locale"></a>

## Run a local instance

The bundled application requires Linux, Node.js 24.15.0 or later within the 24.x series, and an available local port 8081. For a fresh installation, run the following commands from the repository root. The example uses separate directories for workspace files and coordinator state.

```bash
mkdir -p "$HOME/yed1z-workspaces"
export YED1Z_STATE_DIR="$HOME/.local/share/yed1z-control-room"
node dist/cli.mjs init --name operatore --workspace "$HOME/yed1z-workspaces"
node dist/server.mjs
```

On first initialization, `init` displays the administrator key once. Save it securely and use it to sign in at `http://127.0.0.1:8081/control`. The hardware monitor is available at `http://127.0.0.1:8081/`. Stop the coordinator before running CLI commands that open its state. See [Configuration, backups and CLI commands](docs/RIFERIMENTO-CLI.md).

In VS Code, install the VSIX listed in the manifest, open **YED1Z** and select **Accedi a yed1z.ai**. You only need your personal key for the first sign-in. To use a different address, choose **Configura connessione**. With Remote SSH, check which extension host has the package installed. See the [extension guide](vscode/README.md) and [package checksum](release/manifest.json).

## Develop and verify

```bash
npm ci
npm run check
npm run smoke
npm run package:vsix
```

`check` validates the architecture and types, runs the test suite and rebuilds the bundles. The smoke test starts the compiled application with temporary state. For a live check, record the client, identity, server and inference provider used, together with the tool receipt. See the [contributor instructions](AGENTS.md) and [technical documentation](docs/README.md).

YED1Z is distributed under the **0xfunboy Non-Commercial License**. Adapters derived from HaloForge retain their MIT attribution. See the [license](LICENSE.md) and [notices](src/adapters/vendor/NOTICE.md).
