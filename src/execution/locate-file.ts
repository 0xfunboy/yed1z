import { lstat, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { WorkbenchScan } from '../workbench-types.ts';
import { assert } from '../util.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import { Workspace } from './workspace.ts';

export function locationParts(query: string) {
    const parts = typeof query === 'string' ? query.split('/') : [];
    assert(parts.length > 0 && parts.length <= 32 && query.length <= 500 && parts.at(-1)!.length >= 2 && parts.at(-1)!.length <= 120 &&
        parts.every(part=>part && part !== '.' && part !== '..' && part.trim() === part &&
            !/[:\\\p{Cc}]/u.test(part) && !workbenchProtectedPath(part)),
        400,'FILE_QUERY','Indica il nome o il percorso relativo del file o della cartella.');
    return parts;
}

/** Look up the exact suffix of an abbreviated chat reference. A single
 * metadata pass includes Artifacts. The caller must authorize the selected
 * path separately before opening any bytes. */
export async function locateFile(root: string, name: string, signal: AbortSignal,
    reserved: (absolute: string) => boolean = () => false): Promise<WorkbenchScan> {
    signal.throwIfAborted();
    const parts = locationParts(name);
    assert(path.isAbsolute(root) && !workbenchProtectedPath(root) && !reserved(root) && await realpath(root) === root,
        403, 'PATH_BOUNDARY', 'Cartella non accessibile.');
    const before = await lstat(root);
    assert(before.isDirectory() && !before.isSymbolicLink(), 403, 'PATH_BOUNDARY', 'Cartella non accessibile.');
    const workspace = new Workspace(root,signal);
    const entries: WorkbenchScan['entries'] = [];
    const key = (part:string) => process.platform === 'win32' ? part.toLowerCase() : part;
    const expected = key(parts[0]!);
    const directoryLimit = 600;
    // When the link already gives a directory, probe its remaining components
    // directly. Do not spend the traversal budget on unrelated siblings first.
    let probes = 0;
    async function probe(directory: string) {
        if (++probes > directoryLimit) { truncated = true; return; }
        let file = directory;
        for (const part of parts.slice(1)) {
            signal.throwIfAborted();
            file = path.join(file,part);
            if (reserved(file) || file.length > 4096) return;
        }
        const relative = path.relative(root,file).split(path.sep).join('/');
        try {
            const resolved = await workspace.resolve(relative);
            if (resolved !== file) return;
            const stat = await lstat(resolved);
            if (stat.isSymbolicLink() || !stat.isDirectory() && !stat.isFile()) return;
            if (entries.length >= 100) { truncated = true; return; }
            entries.push({name:path.basename(file),path:file,kind:stat.isDirectory()?'directory':'file'});
        } catch (reason) {
            signal.throwIfAborted();
            if (!['ENOENT','ENOTDIR'].includes((reason as NodeJS.ErrnoException).code ?? '')) truncated = true;
        }
    }
    let examined = 0, visited = 0, truncated = false;
    const pending = [{relative:'.',depth:0,priority:0}];
    const full = () => examined >= 12_000 || entries.length >= 100;
    const visit = async ({relative,depth,priority}:typeof pending[number]) => {
        signal.throwIfAborted();
        const folder = await workspace.resolve(relative).catch(()=>undefined);
        if (!folder || folder !== path.resolve(root,relative)) { truncated = true; return; }
        if (reserved(folder)) return;
        const stream = await opendir(folder,{bufferSize:128}).catch(()=>undefined);
        if (!stream) { truncated = true; return; }
        let children = 0;
        for await (const item of stream) {
            signal.throwIfAborted();
            if (full()) { truncated = true; return; }
            ++examined;
            if (item.isSymbolicLink() || !(item.isFile() || item.isDirectory()) ||
                item.name.includes('\\') || workbenchProtectedPath(item.name)) continue;
            const absolute = path.join(folder,item.name);
            if (reserved(absolute)) continue;
            if (key(item.name) === expected) {
                if (parts.length === 1) entries.push({name:item.name,path:absolute,kind:item.isDirectory()?'directory':'file'});
                else if (item.isDirectory()) await probe(absolute);
            }
            if (!item.isDirectory()) continue;
            // Spend the same bounded effort as Explorer on project files,
            // including generated images that the generic index skips.
            if (depth >= 8 || children >= directoryLimit - visited || absolute.length > 4096 ||
                /^(?:vendor|coverage|__pycache__)$/i.test(item.name)) {
                truncated = true;
                continue;
            }
            // Start every top-level project equally. Below it, interleave
            // siblings with deeper branches instead of letting the first
            // few wide projects reserve every remaining directory visit.
            const rank = priority + 1 + (depth ? children : 0);
            pending.push({relative:path.posix.join(relative,item.name),depth:depth+1,priority:rank});
            ++children;
        }
    };
    // Small batches overlap filesystem latency while retaining global limits.
    while (pending.length) {
        if (full()) { truncated = true; break; }
        const batch = pending.splice(0,6);
        visited += batch.length;
        await Promise.all(batch.map(visit));
        pending.sort((a,b)=>a.priority-b.priority);
        if (pending.length > directoryLimit - visited) {
            pending.length = directoryLimit - visited;
            truncated = true;
        }
    }
    signal.throwIfAborted();
    assert(await realpath(root) === root && directoryIdentity(await lstat(root)) === directoryIdentity(before),
        409, 'DIRECTORY_CHANGED', 'La cartella è cambiata. Aggiorna la vista.');
    return {rootPath:root,entries:entries.sort((a,b)=>a.path.localeCompare(b.path,'en')),truncated,coverageVerified:true};
}
