import { WorkbenchServers } from './workbench-servers.ts';
import { inspectRemoteGit, syncRemoteGit } from './remote-workspace-git.ts';
import { git, checked, inspect, validBranch, endpoint, sha, type RunOptions } from './execution/git-workspace.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { localHostIdentity, normalizeHost, isKnownLocalHost } from './host-identity.ts';
import type { ExecutionTarget } from './execution/types.ts';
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
interface GitSelection { id: string; ownerId: string; projectId: string; profileId: string }
const active = new Set<string>();

/** Even a declared SSH alias of the local machine may resolve a different workspace
 * root in its node-owned config. Until the runner attests that mapping, it cannot
 * share an exclusion domain safely with a coordinator-driven Git checkout. */
function ambiguousTarget(target: ExecutionTarget, config:Config) {
    const machine = target.resourceMachineId ?? 'local:'+hostname();
    const identity = localHostIdentity();
    const localNode=config.nodes.find(node=>node.id===target.nodeId);
    if(localNode?.host)identity.names.add(normalizeHost(localNode.host));
    return config.targets.some(other => {
        if (other.id===target.id) return false;
        if (other.kind==='local') return (other.resourceMachineId ?? 'local:'+hostname())!==machine;
        const node=config.nodes.find(n=>n.id===other.nodeId);
        const names=[other.sshHost,node?.host].filter((s):s is string=>!!s);
        return other.nodeId===target.nodeId || other.resourceMachineId===machine || names.some(name=>isKnownLocalHost(identity,name)) ||
            (!identity.interfacesObserved && !other.resourceMachineId);
    });
}
const gitOrigins = (config:Config) => [...new Set(['https://github.com','https://gitlab.com',...(config.gitOrigins ?? [])])];
async function inspectCheckout(config:Config, target:ExecutionTarget|undefined, workspace:string|undefined, signal:AbortSignal):Promise<GitCheckout> {
    if (!target || target.kind==='editor') return {state:'unavailable',reason:'workspace-required'};
    if (target.kind === 'local') {
        if (ambiguousTarget(target,config)) return {state:'unavailable',reason:'ambiguous-target'};
        try { return await inspect(await workspaceRoot(target.workspaceRoot,workspace),gitOrigins(config),signal); }
        catch { return {state:'unavailable',reason:'workspace-unreadable'}; }
    }
    try { return (await inspectRemoteGit(target,workspace,gitOrigins(config),signal)).checkout; }
    catch (error) { return {state:'unavailable',reason:(error as {code?:string}).code ?? 'ssh-unreachable'}; }
}

/** Server home has no project authority, profile selection or sync history. */
export async function inspectServerGit(servers:WorkbenchServers, user:User, serverId:string, version:number, directory:string, signal:AbortSignal):Promise<WorkspaceGitState> {
    const authorize = () => servers.gitDestination(user,serverId,version,directory);
    const {target,workspace} = authorize();
    const checkout = await inspectCheckout(servers.config,target,workspace,signal);
    const current = authorize();
    assert(current.target === target && current.workspace === workspace,409,'SERVER_CHANGED','Accesso al server cambiato.');
    return {checkout,canSync:false,profiles:[],origins:[],operations:[]};
}

export class WorkspaceGit {
    readonly store: Store;
    readonly config: Config;
    readonly assertWritable: (project: Project) => Promise<void>;
    private readonly servers?: WorkbenchServers;
    constructor(store: Store, config: Config, assertWritable: (project: Project) => Promise<void>, servers?: WorkbenchServers) {
        this.servers = servers;
        this.store = store; this.config = config; this.assertWritable = assertWritable;
    }
    get origins() { return gitOrigins(this.config); }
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
        if (project.serverId) (this.servers ?? new WorkbenchServers(this.store,this.config)).assertProjectFiles(user,project);
        const target = this.config.targets.find(t => t.id === project.targetId);
        const canSync = trusted(user);
        const checkout: GitCheckout = canSync ? await inspectCheckout(this.config,target,project.workspace,signal)
            : {state:'unavailable',reason:'operator-required'};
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
        const servers = project.serverId ? this.servers ?? new WorkbenchServers(this.store,this.config) : undefined;
        servers?.assertProjectFiles(user,project,true);
        assert(trusted(user),403,'FORBIDDEN','Ruolo operatore richiesto.');
        const target = this.config.targets.find(t=>t.id===project.targetId);
        assert(target,409,'GIT_TARGET','Seleziona un server di esecuzione configurato.');
        if (target.kind === 'ssh') return syncRemoteGit({store:this.store,config:this.config,user,project,target,origins:this.origins,input:b,signal,
            auth:(profile,repository)=>this.auth(profile,repository),assertWritable:this.assertWritable,
            validate:()=>{
                const identity=this.store.require<User>('user',user.id); assert(trusted(identity),403,'FORBIDDEN','Il ruolo operatore è cambiato.');
                const current=this.store.projectFor(identity,project.id);
                servers?.assertProjectFiles(identity,current,true);
                assert(current.targetId===project.targetId && current.workspace===project.workspace,409,'GIT_MOVED','Il workspace del progetto è cambiato.');
                const profileId=str(b.profileId,'Profilo Git'); assert(this.selected(user,project)===profileId,409,'GIT_ACCOUNT_CHANGED','Il profilo personale selezionato è cambiato.');
                return this.profile(user,profileId);
            }});
        assert(!ambiguousTarget(target,this.config),409,'GIT_ALIASES','Target locale con alias fisico ambiguo. Occorre attestare il dominio di esclusività.');
        const action = b.action;
        assert(action==='clone'||action==='fetch'||action==='pull'||action==='push'||action==='inspect'||action==='reconcile',400,'GIT_ACTION','Azione Git sconosciuta.');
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
                servers?.assertProjectFiles(identity,current,true);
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
                const observed = oldReceipt.action==='push' ? upstream : oldReceipt.action==='fetch' ? c.trackingHead ?? '' : c.head ?? '';
                assert((observed===oldReceipt.expected || observed===oldReceipt.before) &&
                    (oldReceipt.action==='push' || (c.state==='empty' || c.repository===url && c.branch===branch && (oldReceipt.action==='fetch' || c.dirty===false))),409,'GIT_DIVERGED','Lo stato osservato richiede ispezione manuale del workspace e del remoto.');
                this.store.put('git-operation',{...oldReceipt,status:'reconciled',note,finishedAt:now()});
                return {status:'reconciled',head:observed};
            }
            assert(action==='clone'||action==='fetch'||action==='pull'||action==='push',409,'GIT_STATE','Ricevuta Git richiesta.');
            assert(action === 'push' || sha.test(upstream), 409, 'GIT_BRANCH', 'Il ramo da ricevere deve esistere sul remoto.');
            if (!clone) {
                assert(c.head===b.expectedHead && branch===b.branch && url===b.repository,409,'GIT_CHANGED','Ricarica ramo, repository e commit prima di confermare.');
                assert(action==='fetch' || !c.dirty,409,'GIT_DIRTY','Conserva o committa le modifiche locali prima della sincronizzazione.');
            }
            if (action==='push') assert(!c.splitPushUrl,409,'GIT_PUSH_URL','La destinazione push configurata è diversa da origin. Pubblica esplicitamente dal tuo editor.');
            if (action==='push') assert(b.confirm===true && upstream===b.expectedRemoteHead,409,'GIT_CONFIRM','Verifica e conferma il commit remoto prima della pubblicazione.');
            const expected = action==='push' ? c.head! : upstream, before = action==='push' ? upstream : action==='fetch' ? c.trackingHead ?? '' : c.head ?? '';
            if (before===expected) return {status:'up-to-date',head:expected};
            if (upstream) {
                await checked(temp,['fetch','--no-tags','--no-recurse-submodules',url,'refs/heads/'+branch+':refs/heads/'+branch],remote);
                assert(await checked(temp,['rev-parse','refs/heads/'+branch],local)===upstream,409,'GIT_CHANGED','Il ramo remoto è cambiato. Ripeti la verifica.');
            }
            if (!clone) {
                await checked(temp,['fetch','--no-tags','--no-recurse-submodules',root,'HEAD:refs/yed1z/local'],local);
                assert(await checked(temp,['rev-parse','refs/yed1z/local'],local)===c.head,409,'GIT_CHANGED','Il commit locale è cambiato.');
                if (before && action!=='fetch') {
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
            } else if (action==='fetch') {
                await checked(root,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules',temp,expected],{...local,onStart});
                const latest = await inspect(root,this.origins,signal);
                assert(latest.head===c.head && latest.branch===branch && latest.repository===url && (latest.trackingHead ?? '')===before,409,'GIT_CHANGED','Il checkout locale è cambiato.');
                await checked(root,['update-ref','refs/remotes/origin/'+branch,expected,before || '0'.repeat(expected.length)],{...local,onStart});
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
                assert(last.head===(action==='fetch' ? c.head : expected) && (action!=='fetch' || last.trackingHead===expected) && last.branch===branch && last.repository===url,409,'GIT_OBSERVATION','Commit locale da riconciliare.');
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
