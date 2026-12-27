import { adminPreviewAllowed, directoryIdentity, workbenchProtectedPath } from './workbench-protection.ts';
import { workspaceImage } from '../workbench-image.ts';
import { explorerImageMime } from '../shared/explorer-image.ts';
import { locateFile } from './locate-file.ts';
export { directoryIdentity, workbenchProtectedPath } from './workbench-protection.ts';
import path from 'node:path';
import os from 'node:os';
import { lstat, mkdir, opendir, readFile, realpath, rename, rmdir } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import type { ExecutionRequest, ExecutionResult } from './types.ts';
import { WORKBENCH_TRASH, Workspace, WorkspaceReader, sha256, workspaceRoot } from './workspace.ts';
import type { DirectoryListing, ServerAttestation, WorkbenchDirectoryEntry, WorkbenchEntryIdentity, WorkbenchScan, WorkspaceFile } from '../workbench-types.ts';
import { AppError, assert } from '../util.ts';

/** Shared with the extension host. Hostnames and SSH aliases are never identity proof. */
export async function machineFingerprint(): Promise<string> {
    const value = (await readFile('/etc/machine-id', 'utf8')).trim();
    assert(/^[a-f0-9]{32}$/iu.test(value), 503, 'MACHINE_IDENTITY', 'Identità fisica del server non disponibile.');
    return 'machine-sha256:' + sha256('yed1z-machine-v1\0' + value.toLowerCase());
}

export function isWorkbenchRead(kind: string): boolean { return ['browse-directory', 'attest-workspace', 'inspect-file', 'scan-workbench', 'inspect-workbench-entry'].includes(kind); }

async function entryIdentity(workspace: WorkspaceReader, relative: string): Promise<WorkbenchEntryIdentity> {
    const absolute = await workspace.resolve(relative);
    assert(absolute !== workspace.root && !workbenchProtectedPath(relative), 403, 'PROTECTED_PATH', 'Seleziona un file o una sottocartella del progetto.');
    const s = await lstat(absolute);
    assert(!s.isSymbolicLink() && (s.isFile() || s.isDirectory()), 403, 'PROTECTED_PATH', 'Il percorso non è un file o una directory reale.');
    return {path:absolute,name:path.basename(absolute),kind:s.isDirectory()?'directory':'file',identity:sha256(JSON.stringify([absolute,s.dev,s.ino,s.ctimeMs,s.mtimeMs,s.size]))};
}

export async function executeWorkbenchTrash(request: ExecutionRequest): Promise<ExecutionResult> {
    const {operation:op,operationId,signal}=request;
    assert(op.kind==='trash-workbench-entry' && operationId && /^trash_[a-f0-9]{32}$/u.test(operationId),400,'RUNNER_REQUEST','Identificativo cestino non valido.');
    const startedAt=new Date().toISOString();
    const root=await workspaceRoot(request.target.workspaceRoot,request.workspace);
    assert(!workbenchProtectedPath(root),403,'PROTECTED_PATH','La root contiene dati riservati.');
    const workspace=new Workspace(root,signal);
    const item=await entryIdentity(workspace,op.path);
    const journal=request.target.runnerStateDirectory ? await realpath(request.target.runnerStateDirectory).catch(()=>path.resolve(request.target.runnerStateDirectory!)) : undefined;
    assert(!journal || !(journal===item.path || journal.startsWith(item.path+path.sep) || item.path.startsWith(journal+path.sep)),403,'RUNNER_STATE_PROTECTED','Il journal del nodo è protetto.');
    const unchanged=()=>({ok:false,output:'Il file è cambiato. Riapri la conferma.',evidence:[]});
    const parentMatches=async()=>!op.boundedPath || (await realpath(root)===root && directoryIdentity(await lstat(root))===op.directoryIdentity);
    if(op.boundedPath) {
        assert(item.kind==='file' && item.name===op.path && (await lstat(item.path)).nlink===1,
            403,'PROTECTED_PATH','Seleziona un singolo file regolare.');
        if(await machineFingerprint()!==op.machineIdentity || !await parentMatches())return unchanged();
    }
    if(item.identity!==op.identity)return unchanged();
    const approved=await request.approve({kind:'write',title:'Sposta nel cestino',detail:item.path,targetId:request.target.id,workspace:request.workspace??'.',digest:item.identity});
    if(!approved)return {ok:false,denied:true,output:'Operazione annullata.',evidence:[]};
    await request.assertWritable?.();
    signal.throwIfAborted();
    if(!await parentMatches() || (await entryIdentity(workspace,op.path)).identity!==op.identity)return unchanged();
    const metadata=path.join(root,'.git');
    const git=await lstat(metadata).catch(()=>undefined);
    const trash=path.join(git?.isDirectory() && !git.isSymbolicLink() && await realpath(metadata)===metadata ? metadata : root,WORKBENCH_TRASH);
    assert(!journal || !(journal===trash || journal.startsWith(trash+path.sep) || trash.startsWith(journal+path.sep)),403,'RUNNER_STATE_PROTECTED','Il journal del nodo è protetto.');
    await mkdir(trash,{mode:0o700}).catch(error=>{if(error?.code!=='EEXIST')throw error;});
    const location=await lstat(trash);
    assert(location.isDirectory() && !location.isSymbolicLink() && await realpath(trash)===trash,403,'PROTECTED_PATH','Il cestino del progetto deve essere una directory reale.');
    const slot=path.join(trash,operationId);
    await mkdir(slot,{mode:0o700});
    const destination=path.join(slot,item.name);
    try {
        if(!await parentMatches() || await realpath(slot)!==slot || (await entryIdentity(workspace,op.path)).identity!==op.identity) {
            await rmdir(slot).catch(()=>{});
            return unchanged();
        }
        signal.throwIfAborted();
        await rename(item.path,destination);
    }
    catch(error) { await rmdir(slot).catch(()=>{}); throw error; }
    const data={path:item.path,trashPath:destination};
    return {ok:true,output:'Spostato nel cestino.',data,evidence:[{kind:op.kind,targetId:request.target.id,workspace:request.workspace??'.',operationId,startedAt,finishedAt:new Date().toISOString()}]};
}

const scanIgnored = new Set(['node_modules', 'vendor', 'dist', 'build', 'artifacts', 'coverage', '.git', '.next', '.venv', 'venv', '__pycache__']);

// Use the parent directory's entry only. Never open, stat or follow a restricted child.
function describeEntry(entry: Dirent, full: string, relative: string, adminBrowse=false): WorkbenchDirectoryEntry {
    const restricted = workbenchProtectedPath(relative);
    const browseOnly = adminBrowse && restricted && (entry.isDirectory() || entry.isFile() && adminPreviewAllowed(relative));
    const restriction = entry.isSymbolicLink() ? 'symlink' :
        !entry.isDirectory() && !entry.isFile() ? 'special' :
        restricted && !browseOnly ? 'protected' : undefined;
    return {name: entry.name, path: full, kind: entry.isDirectory() ? 'directory' : 'file', ...(restriction && {restriction}), ...(browseOnly && {browseOnly:true})};
}

// A repository cursor is the next directory in depth-first order. Rebuild only
// its ancestors on the next request, never rescan completed subtrees. There is
// no fixed tree depth or total repository count. Per-page work and reply sizes
// stay bounded so the host, HTTP and SSH requests can finish independently.
async function repositories(workspace: Workspace, cursor: string | undefined, reserved: (absolute: string) => boolean): Promise<WorkbenchScan> {
    const start = Date.now(), rootPath = workspace.root;
    const entries: WorkbenchScan['entries'] = [];
    let visited = 0, bytes = 0, truncated = false;
    const pending: string[] = [];
    const children = async (relative: string, restoring = false) => {
        workspace.signal.throwIfAborted();
        const absolute = await workspace.resolve(relative);
        assert(absolute === path.resolve(rootPath,relative) && !reserved(absolute) && !workbenchProtectedPath(relative),
            403,'WORKSPACE_ROOT','Cartella non disponibile per la ricerca Git.');
        const folders: string[] = [];
        const stream = await opendir(absolute,{bufferSize:256});
        for await (const entry of stream) {
            workspace.signal.throwIfAborted();
            if (entry.isSymbolicLink()) continue;
            if (entry.name === '.git' || process.platform === 'win32' && entry.name.toLowerCase() === '.git') {
                if (!restoring && (entry.isDirectory() || entry.isFile()) && !reserved(path.join(absolute,entry.name))) {
                    const repo = {name:path.basename(absolute),path:absolute,kind:'directory'} as const;
                    entries.push(repo);
                    bytes += Buffer.byteLength(JSON.stringify(repo));
                }
            } else if (entry.isDirectory() && !workbenchProtectedPath(entry.name) && !reserved(path.join(absolute,entry.name))) {
                folders.push(entry.name);
            }
        }
        return folders.sort();
    };
    if (cursor !== undefined) {
        assert(typeof cursor === 'string' && cursor.length > 0 && cursor.length <= 4096 && !cursor.includes('\\') &&
            cursor.split('/').every(part => part && part !== '.' && part !== '..') && !workbenchProtectedPath(cursor),
            400,'CURSOR','Posizione di ricerca Git non valida.');
        let parent = '.';
        for (const component of cursor.split('/')) {
            const names = await children(parent,true);
            const index = names.indexOf(component);
            assert(index >= 0,409,'DIRECTORY_CHANGED','La cartella è cambiata. Aggiorna i repository.');
            for (let i=names.length-1;i>index;i--) pending.push(path.posix.join(parent,names[i]));
            parent = path.posix.join(parent,component);
        }
        pending.push(parent);
    } else pending.push('.');
    while (pending.length) {
        workspace.signal.throwIfAborted();
        const relative = pending.pop()!;
        if (relative.length > 4096 || relative.includes('\\')) { truncated = true; continue; }
        if (visited && (visited >= 1024 || entries.length >= 128 || bytes >= 300_000 || Date.now()-start >= 2000)) {
            return {rootPath,entries,truncated,nextCursor:relative,coverageVerified:true};
        }
        visited++;
        try {
            const names = await children(relative);
            for (let i=names.length-1;i>=0;i--) pending.push(path.posix.join(relative,names[i]));
        } catch (error) {
            workspace.signal.throwIfAborted();
            if (relative === '.' || error instanceof AppError) throw error;
            truncated = true;
        }
    }
    return {rootPath,entries,truncated,coverageVerified:true};
}

async function scan(workspace: Workspace, mode: { repositories: true; cursor?: string } | { query: string; view?: 'explorer' }, reserved: (absolute: string) => boolean, adminRoot?: string): Promise<WorkbenchScan> {
    if ('repositories' in mode && mode.repositories === true) return repositories(workspace,mode.cursor,reserved);
    const explorer = 'view' in mode && mode.view === 'explorer';
    const query = 'query' in mode && typeof mode.query === 'string' ? mode.query.trim().toLocaleLowerCase() : '';
    assert(query.length >= 2 && query.length <= 120, 400, 'FILE_QUERY', 'Inserisci almeno due caratteri del nome.');
    const entries: WorkbenchScan['entries'] = [];
    const directories = [{ relative: '.', depth: 0 }];
    let visited = 0, examined = 0, truncated = false;
    for (const { relative, depth } of directories) {
        workspace.signal.throwIfAborted();
        if (++visited > 600 || entries.length >= 100 || examined >= 12_000) { truncated = true; break; }
        const absolute = await workspace.resolve(relative).catch(() => undefined);
        if (!absolute) { truncated = true; continue; }
        if (reserved(absolute)) continue;
        const stream = await opendir(absolute).catch(() => undefined);
        if (!stream) { truncated = true; continue; }
        for await (const entry of stream) {
            workspace.signal.throwIfAborted();
            if (++examined > 12_000 || entries.length >= 100) { truncated = true; break; }
            // Workspace.resolve takes slash-separated paths even on Windows.
            const item = path.posix.join(relative, entry.name), full = path.join(absolute, entry.name);
            if (reserved(full)) continue;
            const child = describeEntry(entry,full,adminRoot ? path.relative(adminRoot,full) : item,!!adminRoot);
            const matches = entry.name.toLocaleLowerCase().includes(query);
            if (child.restriction) {
                if (explorer && matches) entries.push(child);
                continue;
            }
            // Search can reveal a protected folder's name. Descend only when
            // the administrator starts a search inside that folder explicitly.
            if (workbenchProtectedPath(item) || scanIgnored.has(entry.name.toLowerCase())) {
                if (explorer && matches) entries.push(child);
                truncated = true;
                continue;
            }
            if (matches) entries.push(child);
            if (entry.isDirectory()) {
                if (depth < 5 && directories.length <= 600) directories.push({relative: item, depth: depth + 1});
                else truncated = true;
            }
        }
    }
    return {rootPath: workspace.root, entries: entries.sort((a,b) => a.path.localeCompare(b.path, 'en')), truncated, coverageVerified:true};
}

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
    const adminBrowse = 'adminBrowse' in operation && operation.adminBrowse === true &&
        (operation.kind === 'inspect-file' || operation.view === 'explorer' &&
            (operation.kind === 'browse-directory' || !operation.destination));
    const workspace = adminBrowse ? new WorkspaceReader(root,request.signal,adminPreviewAllowed) : new Workspace(root,request.signal);
    const journal=request.target.runnerStateDirectory ? await realpath(request.target.runnerStateDirectory).catch(()=>path.resolve(request.target.runnerStateDirectory!)) : undefined;
    const reserved=(absolute:string)=>!!journal && (absolute===journal || absolute.startsWith(journal+path.sep));
    const relative = ('path' in operation ? operation.path : undefined) || '.';
    const browseOnly = workbenchProtectedPath(relative);
    assert(!browseOnly || adminBrowse && (operation.kind!=='inspect-file' || adminPreviewAllowed(relative)),
        403,'PROTECTED_PATH','Questo percorso consente solo la consultazione del nome.');
    const resolved = await workspace.resolve(relative);
    assert(!reserved(resolved),403,'RUNNER_STATE_PROTECTED','Il journal persistente del nodo non è esposto nell’explorer.');
    let data: DirectoryListing | ServerAttestation | WorkspaceFile | WorkbenchScan | WorkbenchEntryIdentity;
    if (operation.kind === 'scan-workbench') {
        if ('query' in operation && operation.destination) {
            assert(operation.view === 'explorer' && (operation.destination === 'suffix' || operation.destination === 'exact'),
                400,'FILE_QUERY','Richiesta di ricerca non valida.');
            data = await locateFile(resolved,operation.query,request.signal,reserved,operation.destination);
        } else data = await scan(new Workspace(resolved,request.signal), operation, reserved, adminBrowse ? root : undefined);
    } else if (operation.kind === 'inspect-workbench-entry') {
        data = await entryIdentity(workspace, relative);
    } else if (operation.kind === 'inspect-file') {
        if (browseOnly && explorerImageMime(relative)) {
            data = {...workspaceImage(resolved,await workspace.readOutput(relative)),browseOnly:true};
        } else {
            const content = await workspace.read(relative);
            data = {path: resolved, content, sha256: sha256(content), bytes: Buffer.byteLength(content), ...(browseOnly && {browseOnly:true})};
        }
    } else {
        const before = await lstat(resolved);
        assert(before.isDirectory() && !before.isSymbolicLink(), 400, 'DIRECTORY', 'Seleziona una directory reale.');
        if (operation.kind === 'attest-workspace') {
            const rootPath = await realpath(request.target.workspaceRoot);
            const home = await realpath(process.platform === 'win32' ? 'C:\\Users' : os.homedir()).catch(() => undefined);
            const homeRelative = home && path.relative(rootPath,home);
            const homePath = home && homeRelative !== undefined && homeRelative !== '..' && !homeRelative.startsWith('..' + path.sep) && !path.isAbsolute(homeRelative) ? home : undefined;
            data = {schema: 'yed1z.workspace.v1', homePath, targetId: request.target.id, machineIdentity: await machineFingerprint(),
                hostname: os.hostname(), rootPath, path: await realpath(resolved),
                relativePath: path.relative(rootPath, resolved) || '.',
                checkedAt: new Date().toISOString(), directoryIdentity: directoryIdentity(before),
                runnerStateDirectory:journal,runnerGeneration:request.target.runnerGeneration||1,resourceMachineId:request.target.resourceMachineId||'local:'+os.hostname()};
        } else {
            const explorer = operation.kind === 'browse-directory' && operation.view === 'explorer';
            const entries: DirectoryListing['entries'] = []; let omitted = 0, count = 0;
            for await (const entry of await opendir(resolved)) {
                request.signal.throwIfAborted();
                assert(++count <= 20000, 413, 'DIRECTORY_LARGE', 'Directory con oltre 20.000 elementi: scegli una sottocartella.');
                const entryPath = path.join(resolved, entry.name), entryRelative = path.relative(root, entryPath);
                if (reserved(entryPath)) { if (!explorer) omitted++; continue; }
                const child = describeEntry(entry,entryPath,entryRelative,adminBrowse);
                if (child.restriction && !explorer) { omitted++; continue; }
                entries.push(child);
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
            // Partial files can grow while the name cursor is stable. Sample only
            // visible regular entries on this page, after calculating the cursor.
            if(!explorer && operation.kind==='browse-directory') {
                for(const item of page) {
                    if(item.kind!=='file' || item.restriction || item.browseOnly ||
                        !/\.(?:part|partial|crdownload|safetensors|gguf|onnx|bin|pt|pth)$/iu.test(item.name)) continue;
                    request.signal.throwIfAborted();
                    const current=await lstat(item.path).catch(()=>undefined);
                    if(current?.isFile() && current.nlink===1) {
                        item.size=current.size;
                        item.modifiedAt=current.mtime.toISOString();
                    }
                }
            }
            data = {rootPath: root, path: resolved, ...(browseOnly && {browseOnly:true}), parent: resolved === root ? undefined : path.dirname(resolved), entries: page, omitted,
                nextCursor: offset + page.length < entries.length ? Buffer.from(JSON.stringify({fingerprint,offset:offset+page.length})).toString('base64url') : undefined};
        }
        const after = await lstat(await workspace.resolve(relative));
        assert(before.dev === after.dev && before.ino === after.ino && !after.isSymbolicLink(),409,'DIRECTORY_CHANGED','La directory è cambiata durante la lettura.');
    }
    await request.assertReadable?.();
    return {ok:true,output:adminBrowse && operation.kind==='inspect-file' ? '' : JSON.stringify(data),data,evidence:[{kind:operation.kind,targetId:request.target.id,workspace:request.workspace || '.',startedAt,finishedAt:new Date().toISOString()}]};
}
