import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { validFolderName } from '../../src/shared/folder-name.ts';
import { executeWorkbenchRead, workbenchProtectedPath } from '../../src/execution/workbench-fs.ts';
import { buildDirectory } from '../../src/shared/chat-destination.ts';
import { locateFile } from '../../src/execution/locate-file.ts';
import { sha256, Workspace } from '../../src/execution/workspace.ts';
import { explorerImageMime } from '../../src/shared/explorer-image.ts';
import { previewMime } from '../../src/shared/preview-media.ts';
import { previewDigest } from '../../src/shared/preview-query.ts';
import { workspaceImage, workspacePreview } from '../../src/workbench-image.ts';
import type { DirectoryListing, WorkbenchScan } from '../../src/workbench-types.ts';

export function portablePath(value: string) {
    return value.length <= 4096 && !workbenchProtectedPath(value) && value.split('/').every(part =>
        part && part !== '.' && part !== '..' && !/[:\\\p{Cc}]/u.test(part) &&
        (process.platform !== 'win32' || !/[<>?"|*]|[. ]$/u.test(part) && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)));
}

export async function assertDesktopRoot(root: string) {
    if (workbenchProtectedPath(root) || root !== await realpath(root) || root === path.parse(root).root)
        throw new Error('Scegli una cartella di lavoro valida.');
    if (process.platform === 'win32') {
        const fromProfile = path.relative(await realpath(homedir()),root);
        if (fromProfile === '..' || fromProfile.startsWith('..\\') || path.isAbsolute(fromProfile))
            throw new Error('Seleziona una cartella nel tuo profilo di Windows.');
    }
}

/** Local previews stay between the authorized extension host and its webview. */
export async function desktopText(root: string, relativePath: unknown) {
    if (typeof relativePath !== 'string' || !portablePath(relativePath) || explorerImageMime(relativePath))
        throw new Error('Percorso del file non consentito per questa cartella.');
    await assertDesktopRoot(root);
    const workspace = new Workspace(root,AbortSignal.timeout(15_000));
    const content = await workspace.read(relativePath);
    return {path:relativePath,content,sha256:sha256(content),bytes:Buffer.byteLength(content)};
}

export async function desktopImage(root: string, relativePath: unknown) {
    if (typeof relativePath !== 'string' || !portablePath(relativePath) || !explorerImageMime(relativePath))
        throw new Error('Percorso immagine non consentito per questa cartella.');
    return workspaceImage(relativePath,await readPreview(root,relativePath));
}

export async function desktopPreview(root: string, relativePath: unknown, sha256: unknown) {
    if (typeof relativePath !== 'string' || !portablePath(relativePath) || !previewMime(relativePath) || !previewDigest(sha256))
        throw new Error('Richiesta di anteprima non valida.');
    return workspacePreview(relativePath,await readPreview(root,relativePath),sha256);
}

async function readPreview(root: string, relativePath: string) {
    await assertDesktopRoot(root);
    const workspace = new Workspace(root,AbortSignal.timeout(15_000));
    return workspace.readOutput(relativePath).catch(() => {
        throw new Error('File non leggibile. Scegli un file fino a 8 MiB senza collegamenti.');
    });
}

/** The extension has already verified the operator and the native folder selection or chat.
 * The webview supplies only portable paths inside that selection, never a root or file contents. */
export async function desktopFiles(root: string, action: unknown, relativePath: unknown, cursor?: unknown):
    Promise<(DirectoryListing & {truncated?: boolean}) | undefined> {
    if (typeof relativePath !== 'string' || (cursor !== undefined &&
        (action !== 'list' || typeof cursor !== 'string' || !/^[a-zA-Z0-9_-]{1,2048}$/u.test(cursor))))
        throw new Error('Richiesta Explorer non valida.');
    if (action === 'locateOutput' && buildDirectory.test(relativePath)) {
        await assertDesktopRoot(root);
        return {...await locateFile(root,relativePath,AbortSignal.timeout(15_000)),path:root,omitted:0};
    }
    if (action !== 'find' && !(action === 'list' && (relativePath === '' || relativePath === '.')) && !portablePath(relativePath))
        throw new Error('Percorso non consentito per questa cartella.');
    await assertDesktopRoot(root);

    const signal = AbortSignal.timeout(15_000);
    if (action === 'locate' && relativePath.includes('/')) throw new Error('Indica solo il nome del file.');
    if (action === 'locate' || action === 'locatePath')
        return {...await locateFile(root,relativePath,signal),path:root,omitted:0};
    if (action === 'list' || action === 'find') {
        const result = await executeWorkbenchRead({
            target:{id:'desktop',nodeId:'editor',kind:'local',workspaceRoot:root,commands:[]},
            signal, approve:async () => false,
            operation:action === 'list' ? {kind:'browse-directory',path:relativePath || '.',cursor,view:'explorer'}
                : {kind:'scan-workbench',query:relativePath,view:'explorer'},
        });
        if (action === 'list') return result.data as DirectoryListing;
        const scan = result.data as WorkbenchScan;
        return {...scan,path:root,omitted:0};
    }

    const workspace = new Workspace(root,signal);
    if (action === 'open') {
        // Check a plain text file through the same bounded, link-free path used for server previews.
        // Only VS Code receives the file. No editor contents go to the gateway or the webview.
        await workspace.read(relativePath);
        const file = await workspace.resolve(relativePath);
        if (file !== await realpath(file)) throw new Error('Il file è cambiato. Aggiorna la cartella.');
        const vscode = require('vscode') as typeof import('vscode');
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        await vscode.window.showTextDocument(document,{preview:true});
        return;
    }
    if (action !== 'file' && action !== 'directory') throw new Error('Azione Explorer non valida.');
    const name = path.posix.basename(relativePath);
    if (!validFolderName(name)) throw new Error('Inserisci un nome, senza percorso.');
    const directory = await workspace.resolve(path.posix.dirname(relativePath));
    const parent = await lstat(directory);
    if (!parent.isDirectory() || parent.isSymbolicLink() || directory !== await realpath(directory))
        throw new Error('La cartella è cambiata. Aggiorna la vista.');
    // Keep the parent pinned through creation on Linux. Never open an existing file for writing.
    const handle = process.platform === 'linux'
        ? await open(directory,constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW) : undefined;
    try {
        if (handle) {
            const current = await handle.stat();
            if (current.dev !== parent.dev || current.ino !== parent.ino) throw new Error('La cartella è cambiata. Aggiorna la vista.');
        }
        const dest = path.join(handle ? '/proc/self/fd/' + handle.fd : directory,name);
        if (action === 'directory') await mkdir(dest,{mode:0o700});
        else await (await open(dest,'wx',0o600)).close();
    } catch (reason) {
        if ((reason as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Esiste già una voce con questo nome.');
        throw reason;
    } finally { await handle?.close(); }
}
