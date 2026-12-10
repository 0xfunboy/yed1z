import { writePatch } from './write-patch.ts';
import { sha256, type Workspace } from './workspace.ts';
import type { ExecutionEvidence } from './types.ts';
import { workbenchProtectedPath } from './workbench-fs.ts';

export interface FileObservation { path: string; beforeSha256: string | null; sha256: string | null }
const digest = /^[0-9a-f]{64}$/u;

export function isFileObservation(value: unknown): value is FileObservation {
    if (!value || typeof value !== 'object') return false;
    const change = value as Partial<FileObservation>;
    return typeof change.path === 'string' && change.path.length > 0 && change.path.length <= 4096
        && !change.path.startsWith('/') && !change.path.split('/').some(part => !part || part === '.' || part === '..')
        && !/[\\:\x00-\x1f\x7f]/u.test(change.path) && !workbenchProtectedPath(change.path)
        && change.beforeSha256 !== change.sha256
        && (change.beforeSha256 === null || typeof change.beforeSha256 === 'string' && digest.test(change.beforeSha256))
        && (change.sha256 === null || typeof change.sha256 === 'string' && digest.test(change.sha256));
}

export function compareFileSnapshots(before: Map<string, string>, after: Map<string, string>): FileObservation[] {
    const changes: FileObservation[] = [];
    for (const [path, sha256] of after) {
        const previous = before.get(path);
        if (previous !== sha256) changes.push({ path, beforeSha256: previous ?? null, sha256 });
    }
    for (const [path, beforeSha256] of before) {
        if (!after.has(path)) changes.push({ path, beforeSha256, sha256: null });
    }
    return changes;
}

/** Only text within a small shared budget is kept in memory, until the command
 * finishes. The evidence store receives diffs for observed changes only. */
export function previousTextSnapshot() {
    const texts = new Map<string,string>();
    let bytes = 0;
    return {
        texts,
        canRememberText: (path:string, size:number) => texts.size < 256 && size <= 128_000 &&
            bytes + size <= 2_000_000 && !workbenchProtectedPath(path),
        rememberText: (path:string, content:Buffer) => {
            if (content.includes(0)) return;
            try {
                const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(content);
                texts.set(path,text);
                bytes += content.length;
            } catch { /* Binary data is identified by its hash only. */ }
        }
    };
}

export async function observedPatches(workspace: Workspace, previous: Map<string,string>, changes: FileObservation[],
    observation: Pick<ExecutionEvidence,'targetId'|'workspace'|'startedAt'|'finishedAt'>): Promise<ExecutionEvidence[]> {
    const evidence: ExecutionEvidence[] = [];
    // Bound the additional reads as well as the size of the wire receipt.
    for (const change of changes.slice(0, 8)) {
        if (!isFileObservation(change)) continue;
        const before = previous.get(change.path);
        if (change.beforeSha256 !== null && (before === undefined || sha256(before) !== change.beforeSha256)) continue;
        let after: string | undefined;
        if (change.sha256 !== null) {
            try { after = await workspace.read(change.path); } catch { workspace.signal.throwIfAborted(); continue; }
            if (sha256(after) !== change.sha256) continue;
        }
        evidence.push({...observation,kind:'file-change',patch:writePatch(change.path,before,after)});
    }
    return evidence;
}
