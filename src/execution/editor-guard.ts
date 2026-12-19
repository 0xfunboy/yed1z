import path from 'node:path';
import type { EditorJob, EditorMount } from '../editor-workspace-protocol.ts';
import { AppError } from '../util.ts';
import { validateProposedProcess } from './controlled-command.ts';
import { projectGit } from './project-git.ts';
import { checkEditorCommand } from './editor-command-guard.ts';
import { checkEditorMutation, editorProtection } from './editor-protection.ts';

/** Supplied by the extension host, never by a job, the model or the workspace. */
export interface EditorGuardSettings {
    enableFolderGuard: boolean;
    protectedFolders: readonly string[];
    requireIsolatedCommands: boolean;
}

export function editorGuard(mount:EditorMount, job:EditorJob, settings?:()=>EditorGuardSettings) {
    const operation = job.operation;
    const root = job.folder?.path ?? mount.path;
    let executable: string | undefined;
    return async (resolved?:string) => {
        if (operation.kind!=='export-asset' && operation.kind!=='write' && operation.kind!=='create-directory' &&
            operation.kind!=='trash-workbench-entry' && operation.kind!=='process') return;
        if (operation.kind==='process') validateProposedProcess(operation);
        if (resolved) executable = resolved;
        const options = settings?.();
        // Keep explicit machine restrictions across upgrades. Re-read them
        // after any consent prompt, even if the first check was a no-op.
        if (!options || (!options.enableFolderGuard && !options.protectedFolders.length && !options.requireIsolatedCommands)) return;
        const policy = editorProtection(options.protectedFolders);
        if (operation.kind!=='process') {
            await checkEditorMutation(policy,path.resolve(root,operation.path));
            if(operation.kind==='export-asset' && operation.manifest)
                await checkEditorMutation(policy,path.resolve(root,operation.path+'.manifest.json'));
            return;
        }
        if (!mount.commandSandbox && options.requireIsolatedCommands)
            throw new AppError(403,'EDITOR_PROTECTED','La protezione di questo PC richiede un ambiente isolato. Usa gli strumenti per i file o un esecutore isolato.');
        const cwd = path.resolve(root,operation.cwd ?? '.');
        // A sandbox can write to its entire project mount. In isolation-only
        // mode require a disjoint mount. Otherwise check the working directory
        // and individual operands, allowing work beside a protected folder.
        if (options.requireIsolatedCommands) await checkEditorMutation(policy,root,{writableMount:true});
        await checkEditorMutation(policy,cwd,{workingDirectory:true});
        if (/^git(?:\.exe)?$/iu.test(operation.executable)) {
            const directory=projectGit(operation.args)?.directory;
            if (directory) await checkEditorMutation(policy,path.resolve(cwd,directory),{workingDirectory:true});
        }
        await checkEditorCommand(policy,operation.executable,operation.args,cwd,root);
        if (executable && executable!==operation.executable)
            await checkEditorCommand(policy,executable,operation.args,cwd,root);
    };
}
