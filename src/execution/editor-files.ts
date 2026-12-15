import { lstat, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { type EditorChatFolder, type EditorMount, type EditorJob, type EditorJobResult, editorOperation } from '../editor-workspace-protocol.ts';
import { createAssetFiles, type AssetExportOperation } from './asset-export.ts';
import { executeLocal } from './local.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import type { ExecutionApproval, ExecutionRequest } from './types.ts';
import { COMMAND_SANDBOX } from './controlled-command.ts';
import { executeEditorNativeCommand } from './editor-native-command.ts';
import { editorGuard, type EditorGuardSettings } from './editor-guard.ts';
import { AppError } from '../util.ts';

export function desktopWorkingRoot(platform: NodeJS.Platform = process.platform, home = homedir()): string {
    // Keep the registered Windows device for standard profiles and their existing conversations.
    return platform === 'win32' && path.win32.dirname(path.win32.normalize(home)).toLowerCase() === 'c:\\users' ? 'C:\\Users' : home;
}

export async function selectedDirectory(directory: string, deviceRoot = false) {
    const canonical = await realpath(directory);
    const entry = await lstat(canonical);
    const home = await realpath(homedir());
    if (deviceRoot) {
        const expected = await realpath(desktopWorkingRoot(process.platform,home));
        if (entry.isDirectory() && canonical === expected && canonical !== path.parse(canonical).root && !workbenchProtectedPath(canonical))
            return {path:canonical,directoryIdentity:directoryIdentity(entry)};
        throw new Error('La radice del computer locale è cambiata.');
    }
    const relative = path.relative(canonical,home);
    const system = process.platform === 'win32' && [process.env.SystemRoot,process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.ProgramData]
        .some(directory=>directory && (canonical.toLowerCase()===directory.toLowerCase() || canonical.toLowerCase().startsWith(directory.toLowerCase()+path.sep)));
    if (!entry.isDirectory() || system || (process.getuid && entry.uid !== process.getuid()) ||
        !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..'+path.sep)) ||
        workbenchProtectedPath(canonical) || (process.platform === 'win32' && !/^[a-z]:\\/i.test(canonical)))
        throw new Error('Scegli una cartella di progetto sul computer, separata dalla home e dalle cartelle di sistema.');
    return {path:canonical,directoryIdentity:directoryIdentity(entry)};
}

function normalizedDrive(directory: string): string {
    return process.platform === 'win32' ? directory.replace(/^[a-z]:/u, drive=>drive.toUpperCase()) : directory;
}

export async function editorChatDirectory(mount: Pick<EditorMount,'path'|'directoryIdentity'|'deviceRoot'>, directory: string,
    options: {allowLegacyRoot?:boolean} = {}): Promise<EditorChatFolder> {
    const current = await selectedDirectory(mount.path,mount.deviceRoot);
    if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity)
        throw new Error('La radice del progetto è cambiata.');
    // VS Code can lowercase the drive letter in Uri.fsPath. Do not ignore differences in folder names.
    const resolved = normalizedDrive(path.resolve(directory));
    const profile = mount.deviceRoot ? normalizedDrive(await realpath(homedir())) : normalizedDrive(current.path);
    const legacy = options.allowLegacyRoot && resolved === normalizedDrive(current.path);
    if (!path.isAbsolute(directory) || directory.split(path.sep).includes('..') || workbenchProtectedPath(directory) ||
        (!legacy && resolved !== profile && !resolved.startsWith(profile + path.sep)))
        throw new Error('Scegli una cartella interna alla radice del progetto.');
    const canonical = await realpath(resolved);
    const relative = path.relative(current.path,canonical);
    if (resolved !== normalizedDrive(canonical) || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..'+path.sep) || workbenchProtectedPath(canonical))
        throw new Error('Scegli una cartella interna alla radice del progetto.');
    const entry = await lstat(canonical);
    if (!entry.isDirectory()) throw new Error('Seleziona una cartella.');
    return {path:canonical,workspace:relative.split(path.sep).join('/') || '.',directoryIdentity:directoryIdentity(entry),rootIdentity:current.directoryIdentity};
}

function protectedJob(reason:string): EditorJobResult {
    return {result:{ok:false,denied:true,evidence:[],
        output:'Protezione del PC. '+reason+' Operazione non eseguita.'}};
}

export async function executeEditorJob(mount: EditorMount, projectId: string, job: EditorJob, signal: AbortSignal,
    confirmWrite: (proposal:ExecutionApproval, recheck:()=>Promise<void>) => Promise<void | false>,
    settings?:()=>EditorGuardSettings,
    downloadAsset?:(operation:AssetExportOperation)=>Promise<Buffer>): Promise<EditorJobResult> {
    if (!job.operation || !editorOperation(job.operation)) return {error:'Strumento non autorizzato per questo progetto.'};
    const op = job.operation;
    const nativeShell=op.kind==='process' && !mount.commandSandbox ? mount.nativeShell : undefined;
    if (op.kind==='process' && (mount.platform!==process.platform ||
        (!nativeShell && (process.platform!=='linux' || mount.commandSandbox!==COMMAND_SANDBOX)) ||
        (nativeShell && mount.deviceRoot && !job.folder)))
        return {error:'Il PC non offre una shell utilizzabile per questa cartella. Verifica la cartella e la sessione di VS Code.'};
    if ('path' in op && op.path !== undefined && (typeof op.path !== 'string' || /[:\\\x00-\x1f\x7f]/u.test(op.path) || workbenchProtectedPath(op.path) ||
        process.platform === 'win32' && op.path.split('/').some(part=>part!=='.' && (/[<>?"|*]|[. ]$/u.test(part) ||
            /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)))))
        return op.kind==='export-asset' || op.kind==='write' || op.kind==='create-directory' || op.kind==='trash-workbench-entry'
            ? protectedJob('Il percorso richiesto non è consentito.') : {error:'Il percorso richiesto non è consentito.'};
    const check = async () => {
        signal.throwIfAborted();
        if (!Number.isSafeInteger(job.expiresAt) || Date.now() >= job.expiresAt) throw new Error('L’operazione è scaduta.');
        const current = await selectedDirectory(mount.path,mount.deviceRoot);
        if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity)
            throw new Error('La cartella del progetto è stata sostituita. Ricollegala da VS Code.');
        if (job.folder) {
            const observed = await editorChatDirectory(mount,job.folder.path);
            if (observed.workspace !== job.folder.workspace || observed.directoryIdentity !== job.folder.directoryIdentity || observed.rootIdentity !== job.folder.rootIdentity)
                throw new Error('La cartella della chat è cambiata. Selezionala di nuovo.');
        }
    };
    const guard = editorGuard(mount,job,settings);
    let confirmed = false;
    try {
        await check();
        await guard();
        let approval: ExecutionApproval | undefined;
        const request:Omit<ExecutionRequest,'operation'> = {
            target:{id:'editor:'+projectId,nodeId:'editor',kind:'local',workspaceRoot:mount.path,commands:[],
                ...(mount.deviceRoot && op.kind==='process' ? {workspaceSubdirectoriesOnly:true} : {})},
            workspace:job.folder?.workspace ?? '.',operationId:job.operationId,signal,assertWritable:check,
            approve:async proposed=>{
                if (!job.approvalDigest) { approval=proposed;return false; }
                if (proposed.digest !== job.approvalDigest) return false;
                await guard();
                confirmed = await confirmWrite(proposed,guard)!==false;
                return confirmed;
            },
        };
        if(op.kind==='export-asset' && (!downloadAsset || mount.deviceRoot && !job.folder))
            return protectedJob('Scegli una cartella per la chat e aggiorna l’estensione.');
        const result = op.kind==='export-asset' ? await createAssetFiles({...request,operation:op,
            assertWritable:async()=>{await check();await guard();}},()=>downloadAsset!(op))
            : nativeShell ? await executeEditorNativeCommand({...request,operation:op},nativeShell,guard)
            : await executeLocal({...request,operation:op});
        await check();
        if (JSON.stringify(result).length > 2_000_000) return {error:'Il risultato supera il limite della sessione di VS Code.'};
        return {result,...(approval ? {approval} : {})};
    } catch (error) {
        if (!confirmed && error instanceof AppError && error.code==='EDITOR_PROTECTED') return protectedJob(error.message);
        return {error:error instanceof Error ? error.message : 'Operazione sulla cartella non riuscita.'};
    }
}

