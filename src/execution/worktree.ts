import { createHash } from 'node:crypto';
import { lstat,mkdir,realpath } from 'node:fs/promises';
import path from 'node:path';
import type { RunWorktree } from '../contracts.ts';
import type { ReleaseProfile } from '../release-candidates.ts';
import { assert,now } from '../util.ts';
import { runProcess } from './process.ts';
import { gitProcessRecorder } from './worktree-process.ts';
import type { ExecutionTarget } from './types.ts';
import { protectedPath,relativePath,sha256,Workspace,workspaceRoot,WORKTREE_DIRECTORY } from './workspace.ts';

const GIT_ID = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;

async function git(cwd: string, args: string[], signal: AbortSignal, input?: string) {
    return runProcess(['git', '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'user.name=yed1z', '-c', 'user.email=yed1z@localhost', ...args], { cwd, signal, timeoutMs: 60000, input, onProcess:gitProcessRecorder.getStore() });
}

async function gitOutput(cwd: string, args: string[], signal: AbortSignal, errorCode = 'WORKTREE'): Promise<string> {
    const result = await git(cwd, args, signal);
    signal.throwIfAborted();
    assert(result.ok && !result.truncated, 409, errorCode, result.truncated ? 'Risultato Git troppo grande per questa operazione.' : `Git: ${result.output.trim().slice(-1200)}`);
    return result.output;
}

async function hasPath(file: string): Promise<boolean> {
    try { await lstat(file); return true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}

export async function repositoryIdentity(directory: string, signal: AbortSignal): Promise<string> {
    const commonDir = (await gitOutput(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir'], signal)).trim();
    return sha256(await realpath(commonDir));
}

export function worktreePath(sourceWorkspace = '.', runId: string): string {
    assert(/^run_[a-f0-9]{32}$/u.test(runId), 400, 'WORKTREE', 'Identificatore del worktree non valido.');
    return path.posix.join(sourceWorkspace, '.git', WORKTREE_DIRECTORY, runId);
}

export async function identifyWorktree(target: ExecutionTarget, sourceWorkspace: string | undefined, runId: string, signal: AbortSignal): Promise<RunWorktree> {
    assert(target.kind === 'local', 409, 'WORKTREE_TARGET', 'I worktree gestiti richiedono un target Git locale.');
    const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
    const top = (await gitOutput(source, ['rev-parse', '--show-toplevel'], signal)).trim();
    assert(await realpath(top) === source, 409, 'WORKTREE_ROOT', 'Per un worktree usa la radice di un repository Git.');
    const commonDir = (await gitOutput(source, ['rev-parse', '--path-format=absolute', '--git-common-dir'], signal)).trim();
    assert(await realpath(commonDir) === path.join(source, '.git'), 409, 'WORKTREE_ROOT', 'Seleziona il checkout Git principale con metadata locali.');
    const baseCommit = (await gitOutput(source, ['rev-parse', '--verify', 'HEAD'], signal)).trim();
    assert(GIT_ID.test(baseCommit), 409, 'WORKTREE_BASE', 'Il repository richiede un commit di partenza.');
    const ref = await git(source, ['symbolic-ref', '--quiet', 'HEAD'], signal);
    const sourceRef = ref.ok && ref.output.trim().startsWith('refs/heads/') ? ref.output.trim() : undefined;
    return { workspace: worktreePath(sourceWorkspace, runId), baseCommit, sourceRef, sourceRepository: await repositoryIdentity(source, signal), state: 'preparing', createdAt: now() };
}

export async function ensureWorktree(target: ExecutionTarget, sourceWorkspace: string | undefined, info: RunWorktree, runId: string, signal: AbortSignal): Promise<void> {
    assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.state !== 'removed', 409, 'WORKTREE', 'Il worktree della missione non è disponibile.');
    const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
    assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il repository di origine è cambiato.');
    const root = await realpath(target.workspaceRoot);
    const parent = path.dirname(path.join(root, info.workspace));
    await mkdir(parent, { mode: 0o700, recursive: true });
    assert(await realpath(parent) === parent, 409, 'WORKTREE', 'La directory dei worktree deve essere locale e senza collegamenti simbolici.');
    const checkout = path.join(root, info.workspace);
    if (!await hasPath(checkout)) {
        assert(info.state === 'preparing', 409, 'WORKTREE_MISSING', 'Il worktree è stato spostato o rimosso. Recuperalo prima di riprendere.');
        await gitOutput(source, ['worktree', 'add', '--detach', '--', checkout, info.baseCommit], signal);
    }
    assert(await realpath(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il percorso del worktree non corrisponde al repository di origine.');
}

export async function createCandidate(target: ExecutionTarget, info: RunWorktree, runId: string, signal: AbortSignal): Promise<{ commit: string; ref: string; files: string[]; diff: string; truncated: boolean }> {
    const suffix = worktreePath('.', runId);
    assert(info.workspace === suffix || info.workspace.endsWith('/' + suffix), 409, 'WORKTREE', 'Percorso del worktree non valido.');
    const checkout = await workspaceRoot(target.workspaceRoot, info.workspace);
    assert(await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il repository di lavoro è cambiato.');
    const head = (await gitOutput(checkout, ['rev-parse', '--verify', 'HEAD'], signal)).trim();
    const detached = await git(checkout, ['symbolic-ref', '--quiet', 'HEAD'], signal);
    assert(!detached.ok, 409, 'WORKTREE_HEAD', 'Il checkout è passato a un ramo. Consultalo prima di creare una consegna.');
    if (head !== info.baseCommit && head !== info.candidateCommit) {
        // A crash may occur after Git writes the private ref and moves detached HEAD.
        const priorCandidates = (await gitOutput(checkout, ['for-each-ref', '--format=%(objectname)', `refs/yed1z/runs/${runId}/`], signal)).trim().split('\n');
        assert(priorCandidates.includes(head), 409, 'WORKTREE_HEAD', 'Il checkout è passato a un commit esterno. Consultalo prima di creare una consegna.');
    }
    await gitOutput(checkout, ['read-tree', info.baseCommit], signal);
    const edited = (await gitOutput(checkout, ['ls-files', '-m', '-d', '-z'], signal)).split('\0').filter(Boolean);
    const untracked = (await gitOutput(checkout, ['ls-files', '-o', '--exclude-standard', '-z'], signal)).split('\0').filter(Boolean);
    assert(edited.every(file => !protectedPath(file)), 409, 'WORKTREE_PROTECTED', 'La modifica contiene file protetti. Riesamina il worktree prima di creare una consegna.');
    const files = [...new Set([...edited, ...untracked.filter(file => !protectedPath(file))])].sort();
    for (let start = 0; start < files.length; start += 50) {
        await gitOutput(checkout, ['--literal-pathspecs', 'add', '-A', '--', ...files.slice(start, start + 50)], signal);
    }
    const tree = (await gitOutput(checkout, ['write-tree'], signal)).trim();
    assert(GIT_ID.test(tree), 409, 'WORKTREE', 'Git non ha restituito un digest valido per la consegna.');
    const ref = `refs/yed1z/runs/${runId}/${tree}`;
    const existing = await git(checkout, ['rev-parse', '--verify', '--quiet', ref], signal);
    const commit = existing.ok ? existing.output.trim() : (await gitOutput(checkout, ['commit-tree', tree, '-p', info.baseCommit, '-m', `yed1z mission ${runId}`], signal)).trim();
    const expectedTree = (await gitOutput(checkout, ['rev-parse', `${commit}^{tree}`], signal)).trim();
    assert(GIT_ID.test(commit) && expectedTree === tree, 409, 'WORKTREE', 'Il riferimento della consegna non corrisponde ai file staged.');
    if (!existing.ok) await gitOutput(checkout, ['update-ref', ref, commit, '0'.repeat(commit.length)], signal);
    if (head !== commit) await gitOutput(checkout, ['update-ref', '--no-deref', 'HEAD', commit, head], signal);
    const diff = await git(checkout, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--binary', info.baseCommit, commit, '--'], signal);
    signal.throwIfAborted();
    assert(diff.ok, 409, 'WORKTREE', 'Git non ha prodotto la revisione del diff.');
    return { commit, ref, files, diff: diff.output, truncated: diff.truncated };
}

function candidateBranch(runId: string, commit: string): string {
    return `refs/heads/yed1z/${runId}-${commit.slice(0, 12)}`;
}

/** Observe a previously authorized Git effect without creating refs or touching the checkout. */
export async function inspectWorktreeEffect(target: ExecutionTarget, sourceWorkspace: string | undefined, info: RunWorktree, runId: string, kind: 'promotion' | 'cleanup', signal: AbortSignal) {
    assert(target.kind === 'local' && info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, 'WORKTREE', 'Candidato Git non valido.');
    const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
    assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il repository di origine è cambiato.');
    const branch = candidateBranch(runId, info.candidateCommit);
    const ref = await git(source, ['rev-parse', '--verify', '--quiet', branch], signal);
    signal.throwIfAborted();
    const absent = ref.exitCode === 1 && !ref.output.trim() && !ref.timedOut && !ref.cancelled;
    const matches = ref.ok && ref.output.trim() === info.candidateCommit;
    assert(matches || (kind === 'promotion' && absent), 409, 'WORKTREE_CONFLICT', 'Il riferimento di consegna non permette di confermare l’esito.');
    if (kind === 'promotion') return { applied: matches, branch, evidence: matches ? `${branch} = ${info.candidateCommit}` : `Riferimento assente: ${branch}` };
    const checkout = path.join(await realpath(target.workspaceRoot), info.workspace);
    const listing = await gitOutput(source, ['worktree', 'list', '--porcelain', '-z'], signal);
    const registered = listing.split('\0').includes('worktree ' + checkout);
    const present = await hasPath(checkout);
    assert(registered === present, 409, 'WORKTREE_CONFLICT', 'Il registro Git e il filesystem riportano stati diversi per il worktree.');
    if (present) assert(await realpath(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il worktree di lavoro è cambiato.');
    return { applied: !present, branch, evidence: `Worktree ${info.workspace}: ${present ? 'presente e registrato' : 'assente dal filesystem e dal registro Git'}; ${branch} = ${info.candidateCommit}` };
}

export async function promoteCandidate(target: ExecutionTarget, sourceWorkspace: string | undefined, info: RunWorktree, runId: string, signal: AbortSignal): Promise<string> {
    assert(info.candidateCommit && GIT_ID.test(info.candidateCommit) && info.workspace === worktreePath(sourceWorkspace, runId), 409, 'WORKTREE', 'Nessun commit candidato per questa missione.');
    const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
    assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il repository di origine è cambiato.');
    const branch = candidateBranch(runId, info.candidateCommit);
    const prior = await git(source, ['rev-parse', '--verify', '--quiet', branch], signal);
    if (prior.ok) {
        assert(prior.output.trim() === info.candidateCommit, 409, 'WORKTREE_CONFLICT', 'Il branch di consegna esiste già con un commit diverso.');
        return branch;
    }
    const ref = info.sourceRef ?? 'HEAD';
    assert(ref === 'HEAD' || ref.startsWith('refs/heads/') && !/[\x00-\x20\x7f]/u.test(ref), 409, 'WORKTREE', 'Riferimento Git di origine non valido.');
    const command = `start\nverify ${ref} ${info.baseCommit}\ncreate ${branch} ${info.candidateCommit}\nprepare\ncommit\n`;
    const result = await git(source, ['update-ref', '--stdin'], signal, command);
    signal.throwIfAborted();
    assert(result.ok, 409, 'WORKTREE_DRIFT', 'La base Git è avanzata o il branch di consegna è già occupato. Il checkout di origine non è stato modificato.');
    return branch;
}

export async function promotedSource(target: ExecutionTarget, sourceWorkspace: string | undefined, info: RunWorktree, signal: AbortSignal): Promise<string> {
    assert(info.promotedRef && info.candidateCommit, 409, 'WORKTREE_PROMOTION', 'La consegna Git non è stata promossa.');
    const source = await workspaceRoot(target.workspaceRoot, sourceWorkspace);
    assert(await repositoryIdentity(source, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il repository di origine è cambiato.');
    const promoted = await git(source, ['rev-parse', '--verify', '--quiet', info.promotedRef], signal);
    assert(promoted.ok && promoted.output.trim() === info.candidateCommit, 409, 'WORKTREE_PROMOTION', 'Il riferimento promosso non identifica più la consegna.');
    return source;
}

export async function removeWorktree(target: ExecutionTarget, sourceWorkspace: string | undefined, info: RunWorktree, runId: string, signal: AbortSignal): Promise<void> {
    assert(info.workspace === worktreePath(sourceWorkspace, runId) && info.promotedRef && info.candidateCommit, 409, 'WORKTREE', 'La pulizia richiede una consegna promossa.');
    const source = await promotedSource(target, sourceWorkspace, info, signal);
    const checkout = path.join(await realpath(target.workspaceRoot), info.workspace);
    if (!await hasPath(checkout)) return;
    assert(await realpath(checkout) === checkout && await repositoryIdentity(checkout, signal) === info.sourceRepository, 409, 'WORKTREE_REPOSITORY', 'Il worktree di lavoro è cambiato.');
    const status = await gitOutput(checkout, ['status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching'], signal);
    assert(!status.trim(), 409, 'WORKTREE_DIRTY', 'Il worktree contiene modifiche o file aggiuntivi. Rivedili prima della pulizia.');
    await gitOutput(source, ['worktree', 'remove', '--', checkout], signal, 'WORKTREE_DIRTY');
}

/** Read module identities from the immutable Git tree. Review hashes describe the
 * same bytes read from the assigned checkout; filters or changed files fail closed. */
export async function inspectReleaseTree(target:ExecutionTarget,info:RunWorktree,profile:ReleaseProfile,signal:AbortSignal) {
    const commit=info.candidateCommit;
    assert(target.kind==='local' && commit && GIT_ID.test(commit),409,'RC_WORKTREE','Serve un candidato Git verificabile.');
    const directory=await workspaceRoot(target.workspaceRoot,info.workspace);
    assert(await repositoryIdentity(directory,signal)===info.sourceRepository,409,'RC_REPOSITORY','Il repository candidato è cambiato.');
    const paths=[...new Set([...profile.modules.map(m=>m.path),...profile.reviewPaths])];
    const objects=new Map<string,{objectId:string;objectType:'blob'|'tree'|'commit';mode:string}>();
    for (const file of paths) {
        const listing=await gitOutput(directory,['ls-tree','-z','--full-tree',commit,'--',':(literal)'+relativePath(file)],signal);
        const m=/^(100644|100755|040000|160000) (blob|tree|commit) ([a-f0-9]{40}(?:[a-f0-9]{24})?)\t([^\0]+)\0$/u.exec(listing);
        assert(m && m[4]===file,409,'RC_MODULE','Percorso assente o tipo di oggetto Git non supportato: '+file);
        objects.set(file,{mode:m[1],objectType:m[2] as 'blob'|'tree'|'commit',objectId:m[3]});
    }
    const modules=profile.modules.map(module=>{
        const obj=objects.get(module.path);assert(obj,409,'RC_MODULE','Modulo assente dal commit candidato: '+module.path);
        return {...module,...obj};
    });
    const critical=new Map<string,string>(),workspace=new Workspace(directory,signal);
    for(const file of profile.reviewPaths){
        const obj=objects.get(file);
        assert(obj?.objectType==='blob',409,'RC_REVIEW_PATH','File critico assente dal candidato: '+file);
        const bytes=await workspace.readOutput(file);
        assert(bytes.length<=500000 && !bytes.includes(0),409,'RC_REVIEW_PATH','La revisione del sorgente richiede un file di testo entro 500 KB.');
        const gitHash=createHash(obj.objectId.length===40?'sha1':'sha256').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
        assert(gitHash===obj.objectId,409,'RC_REVIEW_CHANGED','I byte del file critico differiscono dal commit candidato: '+file);
        critical.set(file,sha256(bytes));
    }
    return {modules,critical};
}
