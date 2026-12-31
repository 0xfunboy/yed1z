# Find related repositories

Open **Git** on a selected server or in the linked VS Code folder. **All repositories** keeps every checkout returned by the authorized scan visible. The optional **Filter by project** control appears when at least two sibling checkouts share an exact prefix and distinct role suffixes.

| Example checkout | Section |
| --- | --- |
| `Orchid/Orchid_app` | Product |
| `Orchid/Orchid_inference` | Inference |
| `Orchid/Orchid_operations` | Operations |

Choose **Orchid** to group those checkouts and their nested sources. Identical project names in different directories include their parent paths. The filter also recognizes siblings in an existing layout such as `Orchid/development/Orchid_app`.

**History** starts collapsed. It includes checkouts in the matching project's `archive/`, `history/`, `legacy/`, `release/` and `releases/` folders. With the modules directly under `Orchid/`, it also includes checkouts in `Orchid/development/`. A source checkout under `Orchid/Orchid_inference/development/` stays in **Inference**. Each module's own `archive/`, `history/`, `legacy/` and `releases/deliveries/` checkouts go to **History**.

A search opens matching history entries. Other checkouts remain available through **All repositories**. A refresh starts a new scan and clears the project filter.

Filtering affects the list in this view only. It sends no extra requests, changes no chat binding and grants no permissions. The details card keeps its current selection until you explicitly pick a repository. Check the displayed folder and branch before acting. An unopened desktop repository can have unavailable branch details. Open it in VS Code and inspect the checkout before editing. Server push confirmation repeats the selected directory when available. Switching branches after a remote inspection requires another check.
