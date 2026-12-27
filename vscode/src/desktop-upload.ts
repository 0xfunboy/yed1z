import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { directoryIdentity } from '../../src/execution/workbench-protection.ts';
import { checkEditorMutation, editorProtection } from '../../src/execution/editor-protection.ts';
import type { EditorGuardSettings } from '../../src/execution/editor-guard.ts';
import { WorkspaceReader } from '../../src/execution/workspace.ts';
import { createUploadFile, parseUpload } from '../../src/execution/upload-file.ts';
import { assertDesktopRoot, portablePath } from './desktop-files.ts';

export async function desktopDirectory(root: string, relative: unknown) {
    if (typeof relative !== 'string' || (relative !== '' && !portablePath(relative)))
        throw new Error('Percorso di destinazione non consentito.');
    await assertDesktopRoot(root);
    const parent = await new WorkspaceReader(root, AbortSignal.timeout(10_000)).resolve(relative || '.');
    const info = await lstat(parent);
    if (!info.isDirectory() || info.isSymbolicLink() || parent !== path.resolve(root, String(relative)))
        throw new Error('Scegli una cartella di destinazione valida.');
    return {parent, identity:directoryIdentity(info)};
}

/** Resolve the parent on the extension host, never from an absolute webview path. */
export async function desktopUpload(root: string, relative: unknown, name: unknown, content: unknown,
    current: () => boolean, settings: () => EditorGuardSettings, expectedIdentity?: string) {
    const changed = () => new Error('La cartella è cambiata. Aggiorna la vista.');
    if (!current()) throw changed();
    const {parent, identity} = await desktopDirectory(root, relative);
    if (expectedIdentity && expectedIdentity !== identity) throw changed();
    const input = parseUpload({parent, name, content});
    if (!portablePath(input.name)) throw new Error('Nome file non valido.');
    const check = async () => {
        if (!current() || (await desktopDirectory(root, relative)).identity !== identity) throw changed();
        const guard = settings();
        if (guard.enableFolderGuard || guard.requireIsolatedCommands || guard.protectedFolders.length)
            await checkEditorMutation(editorProtection(guard.protectedFolders), path.join(parent,input.name));
        if (!current()) throw changed();
    };
    return createUploadFile(parent, input.name, input.bytes, input.sha256, check);
}
