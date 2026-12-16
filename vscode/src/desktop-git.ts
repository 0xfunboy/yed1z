import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import type * as vscode from 'vscode';
import { directoryIdentity, executeWorkbenchRead } from '../../src/execution/workbench-fs.ts';
import { Workspace, sha256 } from '../../src/execution/workspace.ts';
import type { DesktopRepositories, DesktopRepository, WorkbenchScan } from '../../src/workbench-types.ts';
import { assertDesktopRoot, portablePath } from './desktop-files.ts';

// The built-in vscode.git API v1. Only the small public subset used here is required.
type Change = {uri: vscode.Uri};
interface Repository {
    rootUri: vscode.Uri;
    state: {
        HEAD?: { name?: string; commit?: string; ahead?: number; behind?: number };
        workingTreeChanges: Change[]; indexChanges: Change[]; mergeChanges: Change[]; untrackedChanges?: Change[];
    };
}
interface GitApi {
    repositories: Repository[];
    openRepository(uri: vscode.Uri): Promise<Repository | null>;
}
type GitExtension = {enabled: boolean; getAPI(version: 1): GitApi};

function matches(repo: Repository, directory: string) {
    return repo.rootUri.scheme === 'file' && path.relative(directory,repo.rootUri.fsPath) === '';
}

// Look at the HEAD reference of an unopened checkout only. Never resolve a gitdir
// pointer, load repository config, or run Git in a folder merely because it was found.
async function headReference(directory: string, signal: AbortSignal) {
    const file = await lstat(path.join(directory,'HEAD'));
    if (!file.isFile() || file.nlink !== 1 || file.size > 512) return;
    const value = (await new Workspace(directory,signal).read('HEAD')).trimEnd();
    const branch = /^ref: refs\/heads\/([^\s\p{Cc}]{1,250})$/u.exec(value)?.[1];
    if (branch) return {branch};
    if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value)) return {commit:value};
}

export async function desktopGit(
    host: typeof vscode, root: string, action: unknown, repositoryId: unknown,
    current: () => boolean, location?: unknown
): Promise<DesktopRepositories | void> {
    if (action !== 'scan' && (action !== 'sourceControl' && action !== 'openFolder' ||
        typeof repositoryId !== 'string' || !/^[a-f0-9]{64}$/u.test(repositoryId))) throw new Error('Richiesta Git non valida.');
    const check = () => {
        if (!current() || !host.workspace.isTrusted || host.env.remoteName) throw new Error('Verifica la connessione a Questo PC.');
    };
    check();
    await assertDesktopRoot(root);
    const signal = AbortSignal.timeout(15_000);
    const identity = directoryIdentity(await lstat(root));
    if (location !== undefined && (typeof location !== 'string' || location !== '.' && !portablePath(location)))
        throw new Error('Percorso Git non valido.');
    let result: WorkbenchScan;
    if (action !== 'scan' && location !== undefined) {
        // A selected checkout can be thousands of directories from the root.
        // Revalidate that directory and the original identity, never run a new
        // full scan or accept the webview's path as authority.
        const directory = await new Workspace(root,signal).resolve(location);
        result = {rootPath:root,truncated:false,entries:[{path:directory,kind:'directory',name:path.basename(directory)}]};
    } else {
        const scan = await executeWorkbenchRead({
            target:{id:'desktop',nodeId:'editor',kind:'local',workspaceRoot:root,commands:[]}, signal,
            approve:async () => false, operation:{kind:'scan-workbench',repositories:true,cursor:location},
        });
        result = scan.data as WorkbenchScan;
    }
    check();
    if (result.rootPath !== root) throw new Error('La cartella è cambiata. Aggiorna i repository.');
    let git: GitApi | undefined;
    try {
        const extension = await host.extensions.getExtension<GitExtension>('vscode.git')?.activate();
        if (extension?.enabled) git = extension.getAPI(1);
    } catch { /* Discovery stays available when VS Code's Git integration is disabled. */ }
    const entries: DesktopRepository[] = [];
    let truncated = result.truncated;
    for (const item of result.entries) {
        signal.throwIfAborted();
        const directory = item.path, uri = host.Uri.file(directory), markerPath = path.join(directory,'.git');
        const folder = await lstat(directory).catch(()=>undefined);
        const marker = await lstat(markerPath).catch(()=>undefined);
        if (!folder?.isDirectory() || !marker || !marker.isDirectory() && !marker.isFile() ||
            await realpath(markerPath).catch(()=>undefined) !== markerPath) {
            truncated = true; continue;
        }
        const id = sha256(JSON.stringify([directory,directoryIdentity(folder),directoryIdentity(marker)]));
        const active = git?.repositories.find(repo=>matches(repo,directory));
        const inWorkspace = !!host.workspace.getWorkspaceFolder(uri);
        const open = active || git && inWorkspace && marker.isDirectory() ? 'sourceControl' : 'openFolder';
        if (action !== 'scan') {
            if (id !== repositoryId || action !== open) continue;
            check();
            if (action === 'openFolder') {
                await host.commands.executeCommand('vscode.openFolder',uri,{forceNewWindow:true}).then(undefined,()=>{
                    throw new Error('Impossibile aprire la cartella in VS Code.');
                });
            } else {
                const repo = active ?? await git?.openRepository(uri).catch(()=>undefined);
                if (!repo || !matches(repo,directory)) throw new Error('VS Code non ha aperto il repository selezionato.');
                check();
                await host.commands.executeCommand('workbench.view.scm').then(undefined,()=>{
                    throw new Error('Controllo codice sorgente non disponibile in questa finestra.');
                });
            }
            return;
        }
        const relativePath = path.relative(root,directory).split(path.sep).join('/') || '.';
        const entry: DesktopRepository = {id,name:item.name,relativePath,action:open};
        if (active) {
            const {HEAD,indexChanges,workingTreeChanges,mergeChanges,untrackedChanges} = active.state;
            const files = new Set([indexChanges,workingTreeChanges,mergeChanges,untrackedChanges ?? []]
                .flatMap(changes=>changes.map(change=>change.uri.fsPath)));
            if (files.size || HEAD) entry.changedFiles = files.size;
            entry.branch = HEAD?.name;
            entry.commit = HEAD?.commit;
            entry.ahead = HEAD?.ahead;
            entry.behind = HEAD?.behind;
        } else if (marker.isDirectory()) {
            Object.assign(entry,await headReference(markerPath,signal).catch(()=>undefined));
        }
        entries.push(entry);
    }
    check();
    if (action !== 'scan') throw new Error('Il repository è cambiato. Aggiorna e selezionalo di nuovo.');
    if (identity !== directoryIdentity(await lstat(root))) throw new Error('La cartella è cambiata. Aggiorna i repository.');
    check();
    return {rootPath:root,directoryIdentity:identity,entries,truncated,gitAvailable:!!git,nextCursor:result.nextCursor};
}
