import { lstat, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { WorkbenchScan } from '../workbench-types.ts';
import { assert } from '../util.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import { Workspace } from './workspace.ts';

/** Look up the exact basename of an abbreviated chat reference. A single
 * metadata pass includes Artifacts. The caller must authorize the selected
 * path separately before opening any bytes. */
export async function locateFile(root: string, name: string, signal: AbortSignal,
    reserved: (absolute: string) => boolean = () => false): Promise<WorkbenchScan> {
    signal.throwIfAborted();
    assert(typeof name === 'string' && name.length >= 2 && name.length <= 120 && name.trim() === name &&
        !/[:/\\\p{Cc}]/u.test(name) && name !== '..', 400, 'FILE_QUERY', 'Indica il nome del file o della cartella.');
    assert(path.isAbsolute(root) && !workbenchProtectedPath(root) && !reserved(root) && await realpath(root) === root,
        403, 'PATH_BOUNDARY', 'Cartella non accessibile.');
    const before = await lstat(root);
    assert(before.isDirectory() && !before.isSymbolicLink(), 403, 'PATH_BOUNDARY', 'Cartella non accessibile.');
    const workspace = new Workspace(root,signal);
    const entries: WorkbenchScan['entries'] = [];
    const key = (part:string) => process.platform === 'win32' ? part.toLowerCase() : part;
    const expected = key(name);
    let examined = 0, truncated = false;
    const pending = [{relative:'.',depth:0}];
    const full = () => examined >= 12_000 || entries.length >= 100;
    const visit = async ({relative,depth}:typeof pending[number]) => {
        signal.throwIfAborted();
        const folder = await workspace.resolve(relative).catch(()=>undefined);
        if (!folder || folder !== path.resolve(root,relative)) { truncated = true; return; }
        if (reserved(folder)) return;
        const stream = await opendir(folder,{bufferSize:128}).catch(()=>undefined);
        if (!stream) { truncated = true; return; }
        for await (const item of stream) {
            signal.throwIfAborted();
            if (full()) { truncated = true; return; }
            ++examined;
            if (item.isSymbolicLink() || !(item.isFile() || item.isDirectory()) ||
                item.name.includes('\\') || workbenchProtectedPath(item.name)) continue;
            const absolute = path.join(folder,item.name);
            if (reserved(absolute)) continue;
            if (key(item.name) === expected)
                entries.push({name:item.name,path:absolute,kind:item.isDirectory()?'directory':'file'});
            if (!item.isDirectory()) continue;
            // Spend the same bounded effort as Explorer on project files,
            // including generated images that the generic index skips.
            if (depth >= 8 || pending.length >= 600 || absolute.length > 4096 ||
                /^(?:vendor|coverage|__pycache__)$/i.test(item.name)) {
                truncated = true;
                continue;
            }
            pending.push({relative:path.posix.join(relative,item.name),depth:depth+1});
        }
    };
    // Small batches overlap filesystem latency while retaining global limits.
    for (let index=0; index<pending.length;) {
        if (full()) { truncated = true; break; }
        const batch = pending.slice(index,index+6);
        index += batch.length;
        await Promise.all(batch.map(visit));
    }
    signal.throwIfAborted();
    assert(await realpath(root) === root && directoryIdentity(await lstat(root)) === directoryIdentity(before),
        409, 'DIRECTORY_CHANGED', 'La cartella è cambiata. Aggiorna la vista.');
    return {rootPath:root,entries:entries.sort((a,b)=>a.path.localeCompare(b.path,'en')),truncated,coverageVerified:true};
}
