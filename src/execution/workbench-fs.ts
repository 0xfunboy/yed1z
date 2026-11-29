import path from 'node:path';
import os from 'node:os';
import { lstat, opendir, readFile, realpath } from 'node:fs/promises';
import type { ExecutionRequest, ExecutionResult } from './types.ts';
import { Workspace, protectedPath, sha256, workspaceRoot } from './workspace.ts';
import type { DirectoryListing, ServerAttestation, WorkspaceFile } from '../workbench-types.ts';
import { AppError, assert } from '../util.ts';

/** Shared with the extension host. Hostnames and SSH aliases are never identity proof. */
export async function machineFingerprint(): Promise<string> {
    const value = (await readFile('/etc/machine-id', 'utf8')).trim();
    assert(/^[a-f0-9]{32}$/iu.test(value), 503, 'MACHINE_IDENTITY', 'Identità fisica del server non disponibile.');
    return 'machine-sha256:' + sha256('yed1z-machine-v1\0' + value.toLowerCase());
}

/** Home browsing has a stricter boundary than ordinary project code tools. */
export function workbenchProtectedPath(value: string): boolean {
    return protectedPath(value) || value.split(/[\\/]/u).some(part =>
        ['.local', '.config', '.cache', '.gemini', '.antigravity', '.vscode-server', '.npm', '.docker', '.kube', '.copilot', '.claude', '.codeium', '.cursor', '.cursor-server', '.continue', '.aws', '.azure'].includes(part.toLowerCase()) ||
        /^\.(?:antigravity|vscode-server|cursor|windsurf)(?:[-].*)?$/iu.test(part) ||
        /^(?:\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.bash_history|\.zsh_history|\.python_history|master\.key|control\.sqlite(?:-wal|-shm)?)$/iu.test(part));
}
export function isWorkbenchRead(kind: string): boolean { return ['browse-directory', 'attest-workspace', 'inspect-file'].includes(kind); }

export async function executeWorkbenchRead(request: ExecutionRequest): Promise<ExecutionResult> {
    try { return await readWorkbench(request); }
    catch(error) {
        if(error instanceof AppError) throw error;
        const code=(error as NodeJS.ErrnoException)?.code;
        if(code==='ENOENT'||code==='ENOTDIR') throw new AppError(404,'PATH_NOT_FOUND','La cartella o il file non esiste su questo server.');
        if(code==='EACCES'||code==='EPERM'||error instanceof Error && /^(Invalid |Path escapes|Symlinks are not allowed)/u.test(error.message)) throw new AppError(403,'PATH_BOUNDARY','Percorso non consentito: controlla la root autorizzata, i permessi e i collegamenti simbolici.');
        if(error instanceof Error && /^(Binary files|Workspace text)/u.test(error.message)) throw new AppError(415,'FILE_ENCODING','L’anteprima richiede un file di testo UTF-8.');
        if(error instanceof Error && /^Expected a regular file/u.test(error.message)) throw new AppError(413,'FILE_LIMIT','L’anteprima supporta file regolari fino a 500 KB, senza hard link.');
        throw error;
    }
}
async function readWorkbench(request: ExecutionRequest): Promise<ExecutionResult> {
    const startedAt = new Date().toISOString(), operation = request.operation;
    assert(isWorkbenchRead(operation.kind), 400, 'WORKBENCH_OPERATION', 'Operazione di lettura sconosciuta.');
    await request.assertReadable?.(); request.signal.throwIfAborted();
    const root = await workspaceRoot(request.target.workspaceRoot, request.workspace);
    assert(!workbenchProtectedPath(root), 403, 'PROTECTED_PATH', 'La root configurata contiene dati riservati.');
    const workspace = new Workspace(root, request.signal);
    const journal=request.target.runnerStateDirectory ? await realpath(request.target.runnerStateDirectory).catch(()=>path.resolve(request.target.runnerStateDirectory!)) : undefined;
    const reserved=(absolute:string)=>!!journal && (absolute===journal || absolute.startsWith(journal+path.sep));
    const relative = ('path' in operation ? operation.path : undefined) || '.';
    assert(!workbenchProtectedPath(relative), 403, 'PROTECTED_PATH', 'Cartella o file riservato: non esposto nell’explorer.');
    const resolved = await workspace.resolve(relative);
    assert(!reserved(resolved),403,'RUNNER_STATE_PROTECTED','Il journal persistente del nodo non è esposto nell’explorer.');
    let data: DirectoryListing | ServerAttestation | WorkspaceFile;
    if (operation.kind === 'inspect-file') {
        const content = await workspace.read(relative);
        data = {path: resolved, content, sha256: sha256(content), bytes: Buffer.byteLength(content)};
    } else {
        const before = await lstat(resolved);
        assert(before.isDirectory() && !before.isSymbolicLink(), 400, 'DIRECTORY', 'Seleziona una directory reale.');
        if (operation.kind === 'attest-workspace') {
            data = {schema: 'yed1z.workspace.v1', targetId: request.target.id, machineIdentity: await machineFingerprint(),
                hostname: os.hostname(), rootPath: await realpath(request.target.workspaceRoot), path: await realpath(resolved),
                relativePath: path.relative(await realpath(request.target.workspaceRoot), resolved) || '.',
                checkedAt: new Date().toISOString(), directoryIdentity: sha256(JSON.stringify([before.dev, before.ino, before.birthtimeMs])),
                runnerStateDirectory:journal,runnerGeneration:request.target.runnerGeneration||1,resourceMachineId:request.target.resourceMachineId||'local:'+os.hostname()};
        } else {
            const entries: DirectoryListing['entries'] = []; let omitted = 0, count = 0;
            for await (const entry of await opendir(resolved)) {
                request.signal.throwIfAborted();
                assert(++count <= 20000, 413, 'DIRECTORY_LARGE', 'Directory con oltre 20.000 elementi: scegli una sottocartella.');
                const entryPath = path.join(resolved, entry.name), entryRelative = path.relative(root, entryPath);
                if (entry.isSymbolicLink() || workbenchProtectedPath(entryRelative) || reserved(entryPath) || (!entry.isDirectory() && !entry.isFile())) { omitted++; continue; }
                entries.push({name: entry.name, path: entryPath, kind: entry.isDirectory() ? 'directory' : 'file'});
            }
            entries.sort((a,b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.name.localeCompare(b.name, 'en'));
            const fingerprint = sha256(JSON.stringify([resolved, before.dev, before.ino, before.mtimeMs, entries]));
            let offset = 0;
            if ('cursor' in operation && operation.cursor) {
                try {
                    const parsed = JSON.parse(Buffer.from(operation.cursor, 'base64url').toString('utf8')) as {fingerprint:string;offset:number};
                    assert(parsed.fingerprint === fingerprint && Number.isInteger(parsed.offset) && parsed.offset >= 0 && parsed.offset <= entries.length,
                        409, 'DIRECTORY_CHANGED', 'La cartella è cambiata: aggiornala prima di continuare.');
                    offset = parsed.offset;
                } catch (error) { if (error instanceof Error && 'status' in error) throw error; assert(false,400,'CURSOR','Cursore directory non valido.'); }
            }
            const page = entries.slice(offset, offset + 200);
            data = {rootPath: root, path: resolved, parent: resolved === root ? undefined : path.dirname(resolved), entries: page, omitted,
                nextCursor: offset + page.length < entries.length ? Buffer.from(JSON.stringify({fingerprint,offset:offset+page.length})).toString('base64url') : undefined};
        }
        const after = await lstat(await workspace.resolve(relative));
        assert(before.dev === after.dev && before.ino === after.ino && !after.isSymbolicLink(),409,'DIRECTORY_CHANGED','La directory è cambiata durante la lettura.');
    }
    await request.assertReadable?.();
    return {ok:true,output:JSON.stringify(data),data,evidence:[{kind:operation.kind,targetId:request.target.id,workspace:request.workspace || '.',startedAt,finishedAt:new Date().toISOString()}]};
}
