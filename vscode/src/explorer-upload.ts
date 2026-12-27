import * as vscode from 'vscode';
import { MAX_EXPLORER_UPLOAD_BYTES } from '../../src/shared/explorer-upload.ts';
import { AppError } from '../../src/util.ts';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { GatewayClient } from './client.ts';
import { currentEditorFolder, runsOnEditorHost } from './workbench-host.ts';
import { guardSettings } from './editor-session.ts';
import { desktopDirectory, desktopUpload } from './desktop-upload.ts';
import { uploadPicker } from './upload-picker.ts';
import { droppedFiles, hasDraggedFiles } from '../../web/workbench/file-drop.ts';

export async function openUploadPanel(uri: vscode.Uri | undefined, client: () => Promise<GatewayClient>) {
    const en = !vscode.env.language.startsWith('it');
    const text = (italian:string, english:string) => en ? english : italian;
    const trusted = () => vscode.workspace.isTrusted && runsOnEditorHost();
    const folder = uri ? vscode.workspace.getWorkspaceFolder(uri) : currentEditorFolder();
    if (!folder || !trusted() || !['file','vscode-remote'].includes(folder.uri.scheme))
        throw Error(text('Apri una cartella attendibile in VS Code.', 'Open a trusted folder in VS Code.'));
    const root = folder.uri.fsPath;
    const relative = uri ? path.relative(root,uri.fsPath).split(path.sep).join('/') : '';
    const directory = await desktopDirectory(root,relative);
    const account = async () => {
        const gateway = await client();
        const user = (await gateway.fileContext())?.user;
        if (!user || !['admin','operator'].includes(user.role)) throw Error(text('Accesso operatore richiesto.', 'Operator access required.'));
        return [gateway.endpoint,user.id].join('\n');
    };
    const operator = await account();
    let closed = false, writing = false;
    const current = () => !closed && trusted() &&
        vscode.workspace.getWorkspaceFolder(folder.uri)?.uri.toString() === folder.uri.toString();
    if (!current()) throw Error(text('Cartella non disponibile.', 'Folder unavailable.'));
    const title = text('Carica file', 'Upload file');
    const panel = vscode.window.createWebviewPanel('yed1z.uploadFile', 'YED1Z · '+title, vscode.ViewColumn.Active,
        {enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
    panel.onDidDispose(() => { closed = true; });
    panel.webview.onDidReceiveMessage(async message => {
        if (!Number.isSafeInteger(message?.id) || writing || closed) return;
        writing = true;
        let reply;
        try {
            if (!current() || await account() !== operator) throw Error(text('Destinazione cambiata.', 'Destination changed.'));
            const result = await desktopUpload(root,relative,message.name,message.content,current,guardSettings,directory.identity);
            reply = {id:message.id,ok:true,bytes:result.bytes};
        } catch (error) {
            const conflict = error instanceof AppError && error.code === 'FILE_EXISTS';
            const problem = conflict
                ? text('Il file esiste già. Scegli un altro nome.', 'The file already exists. Choose a different name.')
                : text('Caricamento non confermato. Controlla la cartella.', 'Upload not confirmed. Check the folder.');
            reply = {id:message.id,ok:false,error:problem,conflict};
        } finally { writing = false; }
        if (!closed) await panel.webview.postMessage(reply);
    });
    const nonce = randomBytes(18).toString('hex');
    const location = directory.parent.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    panel.webview.html = `<!doctype html><html lang="${en?'en':'it'}"><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body {max-width:640px;margin:6vh auto;padding:0 20px}
h1 {font-size:1.55em;font-weight:550}
code {overflow-wrap:anywhere;display:block;margin:10px 0 24px;color:var(--vscode-descriptionForeground)}
main {text-align:center;padding:32px 16px;border:1px dashed var(--vscode-descriptionForeground);border-radius:8px}
.over {background:var(--vscode-list-dropBackground);border-color:var(--vscode-focusBorder)}
p {color:var(--vscode-descriptionForeground)}
button {cursor:pointer;border:none;border-radius:4px;padding:8px 18px;font:inherit;color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
button:hover {background:var(--vscode-button-hoverBackground)}
button:disabled {opacity:.6}
#upload-status {margin:14px 0 6px;overflow-wrap:anywhere}
progress {accent-color:var(--vscode-progressBar-background);width:100%;height:8px}
ul {padding:0;list-style:none}li {padding:7px 0;overflow-wrap:anywhere}.error {color:var(--vscode-errorForeground)}
</style></head><body><h1>${title}</h1><code>${location}</code>
<main><strong>${text('Trascina qui i file','Drop files here')}</strong>
<p>${text('Fino a 5 MiB per file. I file esistenti vengono conservati.', 'Up to 5 MiB per file. Existing files are kept.')}</p>
<button type="button">${text('Scegli un file','Choose a file')}</button><input type="file" hidden></main>
<div id="upload-status" role="status" aria-atomic="true"></div>
<progress aria-labelledby="upload-status" hidden></progress><ul></ul><script nonce="${nonce}">(${uploadPicker.toString()})(acquireVsCodeApi(),${en},${MAX_EXPLORER_UPLOAD_BYTES},${hasDraggedFiles.toString()},${droppedFiles.toString()})</script></body></html>`;
}
