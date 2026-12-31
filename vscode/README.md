# YED1Z for Visual Studio Code

Work with a YED1Z conversation beside your code. Keep the editor's native Explorer, terminal, diff viewer and Source Control panel. The coordinator authorizes model use and actions against the selected project.

## Connect a workspace

1. Build the VSIX from the matching source checkout with Node 24.24.0 or a newer 24.x release. After the build, run `npm run package:vsix`. Use **Extensions → Install from VSIX** in a trusted VS Code profile.
2. Open the project folder. For remote work, connect to the intended SSH host first and verify the host and path in the editor.
3. In the Command Palette, run **YED1Z: Configura connessione personalizzata** and enter your operator's HTTPS gateway. Confirm the destination before providing a credential.
4. Open **YED1Z: Apri Control Room** and authenticate with your personal key. The extension keeps it in VS Code secret storage. An inference-only key cannot sign in to the editor. An account with mandatory browser passkeys needs a separate authorized editor identity.
5. Select the conversation for the open folder. Start with a read-only task and check the reported path before allowing an edit.

## Review a change

Select the smallest relevant code fragment and use **YED1Z: Aggiungi selezione al contesto**. Check sensitive content before sharing it with a provider. Ask for a proposed change, inspect the diff and verify the test result before committing.

If chat works but file operations fail, compare the selected server, open folder and runner grant. Switching models cannot repair a missing folder binding.

## Studio and upgrades

Use `/studio` in an eligible private chat to inspect media revisions and export a project. Unreal Engine compilation requires a licensed workstation and a separate acceptance check.

For a source installation, obtain a verified package from the operator or build the next VSIX yourself. The public source distribution has no hosted update channel. Preserve the previous package until the new extension opens the expected workspace and reconnects successfully.
