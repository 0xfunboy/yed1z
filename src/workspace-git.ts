import { spawn } from 'node:child_process';
import { lstat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { hostname, networkInterfaces, tmpdir } from 'node:os';
import type { Writable } from 'node:stream';
import type { ExecutionTarget } from './execution/types.ts';
import { GATED_PROCESS } from './execution/process.ts';
import path from 'node:path';
import type { Config } from './config.ts';
import type { Project, User, GitProfile, GitSyncReceipt, GitCheckout, WorkspaceGitState } from './contracts.ts';
import type { Store } from './store.ts';
import { AppError, assert, id, hash, now, str } from './util.ts';
import { acquireGitLifecycleFence } from './execution/git-lifecycle.ts';
import { acquireWorkspace } from './execution/leases.ts';
import { workspaceRoot } from './execution/workspace.ts';
import { processGroupStillRunning } from './execution/process-identity.ts';
import { canonicalWorkspaceResource, workspaceResourcesOverlap } from './resource-quarantine.ts';

const trusted = (user: User) => user.role === 'admin' || user.role === 'operator';
const selectionKey = (userId: string, projectId: string) => 'gitpick_' + hash(JSON.stringify([userId, projectId]));
const sha = /^[a-f0-9]{40,64}$/u;
interface GitSelection { id: string; ownerId: string; projectId: string; profileId: string }
interface RunOptions { auth?: string; network?: boolean; signal: AbortSignal; onStart?: (pid: number) => void }
const active = new Set<string>();

/** All network operations run in a newly-created private bare repository.
 * Only that process receives the selected account's Authorization header. */
async function git(cwd: string, args: string[], options: RunOptions) {
    options.signal.throwIfAborted();
    const auth = options.auth;
    const command = ['--no-optional-locks', '-c','core.hooksPath=/dev/null', '-c','core.fsmonitor=false', '-c','submodule.recurse=false',
        '-c','maintenance.auto=false', '-c','gc.auto=0', '-c','credential.helper=', '-c','http.followRedirects=false',
        ...(auth ? ['--config-env=http.extraHeader=YED1Z_GIT_HEADER'] : []), ...args];
    return await new Promise<{ code: number; out: string }>((resolve, reject) => {
        const gated = !!options.onStart;
        const child = spawn(gated ? process.execPath : 'git', gated ? ['-e', GATED_PROCESS, JSON.stringify(['git',...command])] : command,
            { cwd, shell: false, detached: true, stdio: ['ignore','pipe','pipe','pipe'], env: {
            PATH: process.env.PATH, HOME: '/dev/null', LC_ALL: 'C', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
            GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: options.network ? 'https:http' : 'file',
            ...(auth ? { YED1Z_GIT_HEADER: auth } : {}) } });
        let bytes = 0; const parts: Buffer[] = [];
        const stop = () => { if (child.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ } };
        const timer = setTimeout(stop, 60000);
        options.signal.addEventListener('abort', stop, { once: true });
        const clean = () => { clearTimeout(timer); options.signal.removeEventListener('abort', stop); };
        const gate = child.stdio[3] as Writable;
        gate.on('error',()=>{});
        child.once('spawn', () => {
            try {
                if (options.signal.aborted || !child.pid) { gate.end(); stop(); return; }
                options.onStart?.(child.pid);
                gate.end(gated ? 'execute' : undefined);
            } catch { gate.end(); stop(); }
        });
        child.stdout!.on('data', (chunk: Buffer) => { bytes += chunk.length; if (bytes <= 2_000_000) parts.push(chunk); else stop(); });
        // A remote controls its stderr. Never log it, return it, or persist it in an event.
        child.stderr!.resume();
        child.once('error', () => { clean(); reject(new AppError(502,'GIT_EXEC','Git non disponibile sul coordinator.')); });
        child.once('close', code => { clean(); resolve({ code: code ?? -1, out: Buffer.concat(parts).toString('utf8').trimEnd() }); });
    });
}
async function checked(cwd: string, args: string[], opts: RunOptions) {
    const result = await git(cwd, args, opts);
    assert(result.code === 0, 409, 'GIT_COMMAND', 'Operazione Git rifiutata. Controlla accesso al repository, ramo e stato della copia locale.');
    return result.out;
}
function validBranch(value: unknown): string {
    const name = str(value,'Ramo Git',200);
    assert(/^[a-zA-Z0-9_][a-zA-Z0-9._/-]*$/u.test(name) && !name.includes('..') && !name.includes('//') &&
        !name.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock') || part.endsWith('.')) && name !== 'HEAD',
        400,'GIT_BRANCH','Ramo Git non valido.');
    return name;
}
function endpoint(raw: string, origins: string[]): string {
    const ssh = /^git@([a-zA-Z0-9.-]+):(.+)$/u.exec(raw);
    const input = ssh ? 'https://' + ssh[1] + '/' + ssh[2] : raw;
    assert(/^https?:\/\//u.test(input) && !/[\\\s%?#]/u.test(input), 400,'GIT_URL','Indica un repository HTTPS su un servizio Git abilitato.');
    let url: URL;
    try { url = new URL(input); } catch { throw new AppError(400,'GIT_URL','Indirizzo repository non valido.'); }
    assert(origins.includes(url.origin) && !url.username && !url.password && !url.search && !url.hash &&
        /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)+[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/u.test(url.pathname) && !input.split('/').some(p => p === '.' || p === '..'),
        400, 'GIT_URL', 'Repository non ammesso. Usa un host abilitato e un percorso organizzazione/repository senza credenziali.');
    return url.origin + url.pathname.replace(/\.git$/u,'') + '.git';
}
async function inspect(root: string, origins: string[], signal: AbortSignal): Promise<GitCheckout> {
    const opts = {signal}, dot = await lstat(path.join(root,'.git')).catch(() => undefined);
    if (!dot) return (await readdir(root)).length ? {state:'unavailable',reason:'not-repository'} : {state:'empty'};
    if (!dot.isDirectory()) return {state:'unavailable',reason:'linked-worktree'};
    // Local repository config is workspace input. Arbitrary filters, includes,
    // URL rewrites, helpers and external status programs must never execute.
    const config = await git(root, ['config','--local','--no-includes','--name-only','--list'],opts);
    if (config.code || config.out.split('\n').some(k => !/^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf)|remote\.[^\s]+\.(?:url|fetch|pushurl)|branch\.[^\s]+\.(?:remote|merge|pushremote|description|vscode-merge-base)|user\.(?:name|email)|pull\.ff|push\.default|init\.defaultbranch)$/iu.test(k)))
        return {state:'unavailable',reason:'custom-git-config'};
    const raw = await git(root,['config','--local','--get','remote.origin.url'],opts);
    let repository: string | undefined;
    if (raw.code === 0) { try { repository = endpoint(raw.out, origins); } catch { /* Never expose an unsanitized URL. */ } }
    const pushUrls = await git(root,['config','--local','--get-all','remote.origin.pushurl'],opts);
    const splitPushUrl = pushUrls.code === 0 && pushUrls.out.split('\n').some(raw => {
        try {return endpoint(raw,origins) !== repository;} catch {return true;}
    });
    const branch = await git(root,['symbolic-ref','--short','-q','HEAD'],opts);
    const rev = await git(root,['rev-parse','--verify','HEAD'],opts);
    const files = await checked(root,['status','--porcelain=v1','--ignore-submodules=all'],opts);
    return { state:'repository', repository, ...(splitPushUrl ? {splitPushUrl:true} : {}), branch:branch.code ? undefined : branch.out, head:sha.test(rev.out) ? rev.out : undefined, dirty:!!files };
}
/** Even a declared SSH alias of the local machine may resolve a different workspace
 * root in its node-owned config. Until the runner attests that mapping, it cannot
 * share an exclusion domain safely with a coordinator-driven Git checkout. */
function ambiguousTarget(target: ExecutionTarget, config:Config) {
    const machine = target.resourceMachineId ?? 'local:'+hostname();
    const localNames = new Set(['localhost','127.0.0.1','::1',hostname().toLowerCase(),hostname().split('.')[0].toLowerCase()]);
    const localNode=config.nodes.find(node=>node.id===target.nodeId);
    if(localNode?.host)localNames.add(localNode.host.toLowerCase());
    for (const entries of Object.values(networkInterfaces())) for(const entry of entries ?? []) localNames.add(entry.address.toLowerCase());
    return config.targets.some(other => {
        if (other.id===target.id) return false;
        if (other.kind==='local') return (other.resourceMachineId ?? 'local:'+hostname())!==machine;
        const node=config.nodes.find(n=>n.id===other.nodeId);
        const names=[other.sshHost,node?.host].filter((s):s is string=>!!s).map(s=>s.toLowerCase().split('@').at(-1)!.replace(/^\[(.*)\]$/u,'$1'));
        return other.nodeId===target.nodeId || other.resourceMachineId===machine || names.some(name=>localNames.has(name)||/^127\./u.test(name));
    });
}
export class WorkspaceGit {
    readonly store: Store;
    readonly config: Config;
    readonly assertWritable: (project: Project) => Promise<void>;
    constructor(store: Store, config: Config, assertWritable: (project: Project) => Promise<void>) {
        this.store = store; this.config = config; this.assertWritable = assertWritable;
    }
    get origins() { return [...new Set(['https://github.com','https://gitlab.com',...(this.config.gitOrigins ?? [])])]; }
    private profiles(user: User) { return this.store.all<GitProfile>('git-profile').filter(p => p.ownerId === user.id); }
    private profile(user: User, key: string) {
        const value = this.store.get<GitProfile>('git-profile',key);
        assert(value?.ownerId === user.id,404,'GIT_PROFILE','Profilo Git personale non disponibile.'); return value;
    }
    saveProfile(user: User, b: Record<string,unknown>, key?: string): GitProfile {
        assert(trusted(user),403,'FORBIDDEN','I profili Git richiedono il ruolo operatore.');
        const prior = key ? this.profile(user,key) : undefined;
        assert(prior || this.profiles(user).length < 64, 409,'GIT_LIMIT','Limite profili Git personali raggiunto.');
        const label = str(b.label ?? prior?.label,'Nome profilo',100), origin = str(b.origin ?? prior?.origin,'Host',300);
        const username = str(b.username ?? prior?.username,'Utente Git',160);
        assert(this.origins.includes(origin) && !/[:\s\u0000-\u001f]/u.test(username),400,'GIT_PROFILE','Host o username Git non valido.');
        if (prior && origin !== prior.origin) assert(b.token !== undefined,400,'GIT_HOST','Inserisci una nuova credenziale per il nuovo host.');
        const token = b.token === undefined ? undefined : str(b.token,'Token Git',4096,true);
        assert(!token || !/[\r\n]/u.test(token),400,'GIT_PROFILE','Token Git non valido.');
        const p: GitProfile = {id: prior?.id ?? id('gitacct'), ownerId:user.id, label,origin,username,hasCredential:token === undefined ? prior?.hasCredential ?? false : !!token};
        this.store.transaction(() => {
            if (token) this.store.setSecret(p.id, token);
            else if (token === '') this.store.db.prepare('DELETE FROM secrets WHERE id=?').run(p.id);
            this.store.put('git-profile',p);
        });
        return p;
    }
    removeProfile(user: User,key: string) {
        assert(trusted(user),403,'FORBIDDEN','Ruolo operatore richiesto.');
        this.profile(user,key);
        assert(!this.store.all<GitSyncReceipt>('git-operation').some(op => op.profileId===key && ['running','uncertain'].includes(op.status)),409,'GIT_BUSY','Riconcilia prima la sincronizzazione aperta.');
        this.store.transaction(() => {
            this.store.remove('git-profile',key);
            this.store.db.prepare('DELETE FROM secrets WHERE id=?').run(key);
            for (const selection of this.store.all<GitSelection>('git-selection')) if (selection.profileId === key) this.store.remove('git-selection',selection.id);
        });
    }
    select(user: User,project: Project,key: string) {
        assert(trusted(user),403,'FORBIDDEN','Ruolo operatore richiesto.');
        if (key) this.profile(user,key);
        this.store.put<GitSelection>('git-selection',{id:selectionKey(user.id,project.id),ownerId:user.id,projectId:project.id,profileId:key});
    }
    private selected(user: User,project: Project) { return this.store.get<GitSelection>('git-selection',selectionKey(user.id,project.id))?.profileId; }
    async state(user: User,project: Project,signal: AbortSignal): Promise<WorkspaceGitState> {
        const target = this.config.targets.find(t => t.id === project.targetId);
        const canSync = trusted(user);
        let checkout: GitCheckout = {state:'unavailable',reason:target?.kind === 'ssh' ? 'ssh-target' : 'workspace-required'};
        if (target?.kind === 'local' && canSync && ambiguousTarget(target,this.config)) {
            checkout = {state:'unavailable',reason:'ambiguous-target'};
        } else if (target?.kind === 'local' && canSync) {
            try { checkout = await inspect(await workspaceRoot(target.workspaceRoot,project.workspace), this.origins,signal); }
            catch { checkout = {state:'unavailable',reason:'workspace-unreadable'}; }
        } else if (!canSync) checkout = {state:'unavailable',reason:'operator-required'};
        return {origins:this.origins, profiles:canSync ? this.profiles(user) : [], selectedProfileId:this.selected(user,project), checkout, canSync,
            operations:this.store.all<GitSyncReceipt>('git-operation').filter(op=>op.projectId===project.id && op.ownerId===user.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,15)
                .map(({id,action,branch,status,createdAt,expected})=>({id,action,branch,status,createdAt,expected}))};
    }
    private auth(p: GitProfile, url: string) {
        assert(new URL(url).origin === p.origin,409,'GIT_HOST','Il profilo selezionato deve appartenere all’host del repository.');
        const token = this.store.secret(p.id);
        assert(!p.hasCredential || token,409,'GIT_AUTH','Aggiorna la credenziale del profilo Git.');
        return token ? 'Authorization: Basic '+Buffer.from(p.username+':'+token).toString('base64') : undefined;
    }
    private async remoteHead(dir:string, url:string,branch:string, opts:RunOptions) {
        const result = await checked(dir,['ls-remote','--heads',url,'refs/heads/'+branch],opts);
        const head = result.split('\t')[0];
        assert(!head || sha.test(head),502,'GIT_REMOTE','Identità remota non valida.');
        return head;
    }
    async sync(user:User, project:Project,b:Record<string,unknown>,signal:AbortSignal) {
        assert(trusted(user),403,'FORBIDDEN','Ruolo operatore richiesto.');
        const target = this.config.targets.find(t=>t.id===project.targetId);
        assert(target?.kind==='local',409,'GIT_TARGET','Seleziona un workspace locale al coordinator.');
        assert(!ambiguousTarget(target,this.config),409,'GIT_ALIASES','Target locale con alias fisico ambiguo. Occorre attestare il dominio di esclusività.');
        const action = b.action;
        assert(action==='clone'||action==='pull'||action==='push'||action==='inspect'||action==='reconcile',400,'GIT_ACTION','Azione Git sconosciuta.');
        const profileId = str(b.profileId,'Profilo Git');
        const selected = () => {
            assert(this.selected(user,project)===profileId,409,'GIT_ACCOUNT_CHANGED','Ricarica il profilo personale selezionato.');
            return this.profile(user,profileId);
        };
        selected();
        const unlock = await acquireWorkspace(target,project.workspace,signal);
        let temp: string | undefined, op: GitSyncReceipt | undefined, releaseFence: (() => void) | undefined;
        try {
            const validate = () => {
                const identity = this.store.require<User>('user',user.id);
                assert(trusted(identity),403,'FORBIDDEN','Il ruolo operatore è cambiato.');
                const current = this.store.projectFor(identity,project.id);
                assert(current.targetId===project.targetId && current.workspace===project.workspace,409,'GIT_MOVED','Il workspace del progetto è cambiato.');
                return selected();
            };
            if (action !== 'inspect' && action !== 'reconcile') await this.assertWritable(project);
            const currentProfile = validate(), root = await workspaceRoot(target.workspaceRoot, project.workspace);
            const c = await inspect(root,this.origins,signal), clone = action==='clone';
            const oldReceipt = action==='reconcile' ? this.store.own<GitSyncReceipt>(user,'git-operation',str(b.operationId,'Operazione')) : undefined;
            if (oldReceipt) {
                assert(oldReceipt.projectId===project.id && oldReceipt.profileId===profileId && oldReceipt.status==='uncertain' && !active.has(oldReceipt.id),409,'GIT_STATE','Ricevuta non riconciliabile.');
                const resource = await canonicalWorkspaceResource(target,project.workspace);
                assert(oldReceipt.resource.path===resource.path && oldReceipt.resource.machineId===resource.machineId,409,'GIT_MOVED','Ripristina il target originale.');
            } else assert(clone ? c.state==='empty' : c.state==='repository' && c.branch && c.head && c.repository,409,'GIT_CHECKOUT','Serve un checkout Git con origin abilitato e ramo attivo, oppure una cartella vuota per la clonazione.');
            const url = endpoint(oldReceipt?.repository ?? (clone ? str(b.repository,'Repository',1200) : c.repository!),this.origins);
            const branch = validBranch(oldReceipt?.branch ?? (clone ? b.branch : c.branch));
            temp = await mkdtemp(path.join(tmpdir(),'yed1z-git-account-'));
            const local = {signal}, remote = {signal,network:true,auth:this.auth(currentProfile,url)};
            await checked(temp,['init','--bare','--template=','.'],local);
            const upstream = await this.remoteHead(temp,url,branch,remote);
            if (action==='inspect') return {branch,head:c.head,remoteHead:upstream,repository:url,profileId,observedAt:now()};
            if (oldReceipt) {
                assert(b.executorStopped===true && (!oldReceipt.pid || !processGroupStillRunning(oldReceipt.pid)),409,'GIT_EXECUTOR','Conferma l’arresto del vecchio esecutore.');
                const note=str(b.note,'Evidenza della riconciliazione',1200); assert(note.trim().length>=8,400,'GIT_NOTE','Descrivi il controllo effettuato.');
                const observed = oldReceipt.action==='push' ? upstream : c.head ?? '';
                assert((observed===oldReceipt.expected || observed===oldReceipt.before) &&
                    (oldReceipt.action==='push' || (c.state==='empty' || c.repository===url && c.branch===branch && c.dirty===false)),409,'GIT_DIVERGED','Lo stato osservato richiede ispezione manuale del workspace e del remoto.');
                this.store.put('git-operation',{...oldReceipt,status:'reconciled',note,finishedAt:now()});
                return {status:'reconciled',head:observed};
            }
            assert(action==='clone'||action==='pull'||action==='push',409,'GIT_STATE','Ricevuta Git richiesta.');
            assert(action === 'push' || sha.test(upstream), 409, 'GIT_BRANCH', 'Il ramo da ricevere deve esistere sul remoto.');
            if (!clone) {
                assert(c.head===b.expectedHead && branch===b.branch && url===b.repository,409,'GIT_CHANGED','Ricarica ramo, repository e commit prima di confermare.');
                assert(!c.dirty,409,'GIT_DIRTY','Conserva o committa le modifiche locali prima della sincronizzazione.');
            }
            if (action==='push') assert(!c.splitPushUrl,409,'GIT_PUSH_URL','La destinazione push configurata è diversa da origin. Pubblica esplicitamente dal tuo editor.');
            if (action==='push') assert(b.confirm===true && upstream===b.expectedRemoteHead,409,'GIT_CONFIRM','Verifica e conferma il commit remoto prima della pubblicazione.');
            const expected = action==='push' ? c.head! : upstream, before = action==='push' ? upstream : c.head ?? '';
            if (before===expected) return {status:'up-to-date',head:expected};
            if (upstream) {
                await checked(temp,['fetch','--no-tags','--no-recurse-submodules',url,'refs/heads/'+branch+':refs/heads/'+branch],remote);
                assert(await checked(temp,['rev-parse','refs/heads/'+branch],local)===upstream,409,'GIT_CHANGED','Il ramo remoto è cambiato. Ripeti la verifica.');
            }
            if (!clone) {
                await checked(temp,['fetch','--no-tags','--no-recurse-submodules',root,'HEAD:refs/yed1z/local'],local);
                assert(await checked(temp,['rev-parse','refs/yed1z/local'],local)===c.head,409,'GIT_CHANGED','Il commit locale è cambiato.');
                if (before) {
                    const ancestor=await git(temp,['merge-base','--is-ancestor',before,expected],local);
                    assert(ancestor.code===0,409,'GIT_DIVERGED','I rami richiedono integrazione manuale. È consentito solo il fast-forward.');
                }
            }
            releaseFence = await acquireGitLifecycleFence(target, project.workspace ?? '.', 'git');
            await this.assertWritable(project);
            const resource = await canonicalWorkspaceResource(target,project.workspace);
            // The RC2 lifecycle journal is durable. A previous coordinator's
            // unresolved recipe can still touch its target after the restart.
            for (const launch of this.store.all<{id:string; targetId?:string; recipeId?:string; state:string}>('lifecycle-operation')) {
                if (!launch.targetId || !launch.recipeId || !['running','uncertain'].includes(launch.state)) continue;
                const original = this.config.targets.find(t => t.id === launch.targetId);
                assert(original && !workspaceResourcesOverlap(resource, await canonicalWorkspaceResource(original, '.')), 409, 'LIFECYCLE_UNCERTAIN',
                    'Una ricetta sul target richiede riconciliazione prima della scrittura Git.');
            }
            validate();
            op={id:id('gitsync'),ownerId:user.id,projectId:project.id,profileId,action,repository:url,branch,before,expected,resource,status:'running',createdAt:now()};
            this.store.put('git-operation',op); active.add(op.id);
            const onStart = (pid:number) => { if(op) {op.pid=pid;this.store.put('git-operation',op);} };
            if (action==='push') {
                // The explicit lease is a compare-and-swap against the observed remote
                // commit. The ancestor check above independently forbids history rewrites.
                await checked(temp,['push','--porcelain','--force-with-lease=refs/heads/'+branch+':'+upstream,url,expected+':refs/heads/'+branch],{...remote,onStart});
                assert(await this.remoteHead(temp,url,branch,remote)===expected,409,'GIT_OBSERVATION','Commit remoto da riconciliare.');
            } else if (clone) {
                await checked(root,['clone','--template=','--no-hardlinks','--single-branch','--branch',branch,temp,'.'],{...local,onStart});
                await checked(root,['remote','set-url','origin',url],{...local,onStart});
            } else {
                await checked(root,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules',temp,expected],{...local,onStart});
                const latest = await inspect(root,this.origins,signal);
                assert(latest.head===before && latest.branch===branch && latest.repository===url && !latest.dirty,409,'GIT_CHANGED','Il checkout locale è cambiato.');
                await checked(root,['merge','--ff-only','--no-edit',expected],{...local,onStart});
            }
            if(action!=='push') {
                const last=await inspect(root,this.origins,signal);
                assert(last.head===expected && last.branch===branch && last.repository===url,409,'GIT_OBSERVATION','Commit locale da riconciliare.');
            }
            op.status='succeeded'; op.finishedAt=now(); this.store.put('git-operation',op);
            return {status:op.status,operationId:op.id,head:expected};
        } catch (error) {
            if (op) { op.status='uncertain'; this.store.put('git-operation',op); throw new AppError(409,'GIT_UNCERTAIN','Esito da riconciliare prima della prossima scrittura. Consulta la ricevuta Git.'); }
            throw error;
        } finally {
            if (op) active.delete(op.id);
            releaseFence?.();
            if(temp) await rm(temp,{recursive:true,force:true}).catch(()=>{});
            unlock();
        }
    }
}
