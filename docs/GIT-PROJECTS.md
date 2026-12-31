# Find the right checkout

[Documentation](README.md) · [Git actions](WORKSPACE-GIT.md) · [Editor setup](../vscode/README.md)

Open **Git** on a server or in your linked VS Code folder. Start with **All repositories** to see everything returned by the authorized scan. Use **Filter by project** when at least two sibling checkouts have the same prefix and different recognized roles.

## Read the project list

| Example path | Section | Typical change |
| --- | --- | --- |
| `Orchid/Orchid_app` | Product | Server, API or client |
| `Orchid/Orchid_inference` | Inference | Engine integration or profile |
| `Orchid/Orchid_operations` | Operations | Deployment or recovery tooling |
| `Orchid/releases/deliveries/sample` | History | Review an older checkout |

Selecting **Orchid** groups the modules and their nested sources. Identical project names in different locations include the parent path. An older layout with siblings under `Orchid/development/` is also supported.

**History** starts collapsed. It groups checkouts under `archive/`, `history/`, `legacy/`, `release/` and `releases/` at project level. With direct modules, checkouts in the project's `development/` also appear there. Within a module, `archive/`, `history/`, `legacy/` and `releases/deliveries/` are historical. A nested source such as `Orchid/Orchid_inference/development/` stays under Inference.

## Before you commit or synchronize

1. Search for the folder. A match can expand historical results. Refreshing the list starts a new scan and clears the project filter.
2. Select the intended repository explicitly. Filtering alone leaves the details panel on the previous checkout. It sends no extra requests, changes no chat binding and grants no permissions.
3. Check the directory, branch and working changes. If a desktop repository lacks branch details, open it in VS Code before editing.
4. Inspect the remote for that branch. When available, the server repeats the selected directory in the push confirmation. If you switch branches, inspect the remote again.

A grouped project may span several repositories. Each one has its own history, branch and publication rules.
