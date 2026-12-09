import { lstat, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { type EditorMount, type EditorJob, type EditorJobResult, editorOperation } from '../editor-workspace-protocol.ts';
import { executeLocal } from './local.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import type { ExecutionApproval } from './types.ts';

export async function selectedDirectory(directory: string) {
    const canonical = await realpath(directory);
    const entry = await lstat(canonical);
    const home = await realpath(homedir());
    const relative = path.relative(canonical,home);
    const system = process.platform === 'win32' && [process.env.SystemRoot,process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.ProgramData]
        .some(directory=>directory && (canonical.toLowerCase()===directory.toLowerCase() || canonical.toLowerCase().startsWith(directory.toLowerCase()+path.sep)));
    if (!entry.isDirectory() || system || (process.getuid && entry.uid !== process.getuid()) ||
        !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..'+path.sep)) ||
        workbenchProtectedPath(canonical) || (process.platform === 'win32' && !/^[a-z]:\\/i.test(canonical)))
        throw new Error('Scegli una cartella di progetto sul computer, separata dalla home e dalle cartelle di sistema.');
    return {path:canonical,directoryIdentity:directoryIdentity(entry)};
}

export async function executeEditorJob(mount: EditorMount, projectId: string, job: EditorJob, signal: AbortSignal,
    confirmWrite: () => Promise<void>): Promise<EditorJobResult> {
    if (!job.operation || !editorOperation(job.operation)) return {error:'Strumento non autorizzato per questo progetto.'};
    const op = job.operation;
    if ('path' in op && op.path !== undefined && (typeof op.path !== 'string' || /[:\\\x00-\x1f\x7f]/u.test(op.path) || workbenchProtectedPath(op.path) ||
        process.platform === 'win32' && op.path.split('/').some(part=>part!=='.' && (/[<>?"|*]|[. ]$/u.test(part) ||
            /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)))))
        return {error:'Il percorso richiesto non è consentito.'};
    const check = async () => {
        signal.throwIfAborted();
        if (!Number.isSafeInteger(job.expiresAt) || Date.now() >= job.expiresAt) throw new Error('L’operazione è scaduta.');
        const current = await selectedDirectory(mount.path);
        if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity)
            throw new Error('La cartella del progetto è stata sostituita. Ricollegala da VS Code.');
    };
    try {
        await check();
        let approval: ExecutionApproval | undefined;
        const result = await executeLocal({
            target:{id:'editor:'+projectId,nodeId:'editor',kind:'local',workspaceRoot:mount.path,commands:[]},
            workspace:'.',operation:op,operationId:job.operationId,signal,assertWritable:check,
            approve:async proposed=>{
                if (!job.approvalDigest) { approval=proposed;return false; }
                if (proposed.digest !== job.approvalDigest) return false;
                await confirmWrite();
                return true;
            },
        });
        await check();
        if (JSON.stringify(result).length > 2_000_000) return {error:'Il risultato supera il limite della sessione di VS Code.'};
        return {result,...(approval ? {approval} : {})};
    } catch (error) {
        return {error:error instanceof Error ? error.message : 'Operazione sulla cartella non riuscita.'};
    }
}

