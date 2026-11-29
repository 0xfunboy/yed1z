import * as vscode from 'vscode';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function activate() {
    const workspace=vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if(!workspace || !/^\/tmp\/yed1z-vscode-[A-Za-z0-9]{6}\/qa-workspace$/u.test(workspace))return;
    const extension=vscode.extensions.getExtension('funboy.haloforge');
    if(!extension)throw new Error('Product VSIX missing in disposable remote profile.');
    await extension.activate();
    const commands=await vscode.commands.getCommands(true);
    const registeredCommands=['haloforge.open','yed1z.configure','haloforge.addSelection','yed1z.openPortal'].filter(c=>commands.includes(c));
    await vscode.commands.executeCommand('haloforge.open');
    await writeFile(path.join(workspace,'extension-host-proof.json'),JSON.stringify({active:extension.isActive,version:extension.packageJSON.version,
        editorVersion:vscode.version,remoteType:vscode.env.remoteName,registeredCommands}),{mode:0o600});
}
