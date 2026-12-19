import { lstat, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { WorkbenchScan } from '../workbench-types.ts';
import { assert } from '../util.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-protection.ts';
import { buildDirectory } from '../shared/chat-destination.ts';
import { Workspace } from './workspace.ts';

export function locationParts(query: string, exact = false) {
    const parts = typeof query === 'string' ? query.split('/') : [];
    assert(parts.length > 0 && parts.length <= (exact ? 256 : 32) && query.length <= (exact ? 4096 : 500) &&
        (exact || parts.at(-1)!.length >= 2 && parts.at(-1)!.length <= 255) &&
        parts.every(part=>part && part !== '.' && part !== '..' && part.trim() === part &&
            !/[:\\<>|?"*\p{Cc}\p{Cf}]/u.test(part) && !part.endsWith('.') &&
            (process.platform !== 'win32' || !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)) &&
            (buildDirectory.test(part) || !workbenchProtectedPath(part))),
        400,'FILE_QUERY','Indica il nome o il percorso relativo del file o della cartella.');
    return parts;
}

/** Look up the exact suffix of an abbreviated chat reference. A single
 * metadata pass includes Artifacts. The caller must authorize the selected
 * path separately before opening any bytes. */
export async function locateFile(root: string, name: string, signal: AbortSignal,
    reserved: (absolute: string) => boolean = () => false, mode: 'suffix'|'exact' = 'suffix'): Promise<WorkbenchScan> {
    signal.throwIfAborted();
    const parts = locationParts(name,mode === 'exact');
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
    // Only stat the named components. Generated directories remain excluded
    // from traversal, content reads, previews and ordinary Explorer queries.
    async function probe(relative: string) {
        if (++probes > directoryLimit) { truncated = true; return; }
        let file = root;
        try {
            const segments = relative.split('/');
            for (const [index,part] of segments.entries()) {
                signal.throwIfAborted();
                file = path.join(file,part);
                if (reserved(file) || file.length > 4096) return;
                const stat = await lstat(file);
                if (stat.isSymbolicLink() || !stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1)) {
                    assert(mode !== 'exact',403,'PATH_BOUNDARY','Percorso non accessibile.');
                    return;
                }
                if (index + 1 < segments.length) {
                    if (!stat.isDirectory()) return;
                    continue;
                }
                const canonical = await realpath(file);
                if (path.relative(file,canonical) !== '' || reserved(canonical)) return;
                if (entries.length >= 100) { truncated = true; return; }
                entries.push({name:path.basename(canonical),path:canonical,kind:stat.isDirectory()?'directory':'file'});
            }
        } catch (reason) {
            signal.throwIfAborted();
            if (['ENOENT','ENOTDIR'].includes((reason as NodeJS.ErrnoException).code ?? '')) return;
            if (mode === 'exact') throw reason;
            truncated = true;
        }
    }
    let examined = 0, visited = 0, truncated = false;
    const pending = mode === 'exact' ? [] : [{relative:'.',depth:0,priority:0}];
    if (mode === 'exact') await probe(name);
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
                item.name.includes('\\')) continue;
            const requested = key(item.name) === expected;
            const protectedEntry = workbenchProtectedPath(item.name);
            if (protectedEntry && !(requested && buildDirectory.test(item.name))) continue;
            const absolute = path.join(folder,item.name);
            if (reserved(absolute)) continue;
            if (requested && (parts.length === 1 || item.isDirectory()))
                await probe(path.posix.join(relative,item.name,...parts.slice(1)));
            if (protectedEntry || !item.isDirectory()) continue;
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
