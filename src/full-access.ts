import type { AgentTask, Conversation, FullAccessGrant, Project, Run, User } from './contracts.ts';
import { approvalLevel, fullAccessCurrent, isFullAccessDuration } from './shared/full-access.ts';
import { conversationDestination } from './shared/conversation-destination.ts';
import type { WorkbenchServers } from './workbench-servers.ts';
import type { Store } from './store.ts';
import { projectGit, relativeProjectFolder } from './execution/project-git.ts';
import { assert, id, now } from './util.ts';

const kind='full-access-grant';
type Grant=FullAccessGrant & { ownerId:string; projectId:string; createdAt:string };
const denied='Full Access richiede un amministratore e una chat personale con una cartella selezionata.';
const expired='Full Access è scaduto, è stato revocato o la destinazione è cambiata. Verifica le approvazioni della chat.';

function matches(grant:Grant, user:User, project:Project, chat:Conversation) {
    return user.role==='admin' && user.id===grant.ownerId && user.id===chat.ownerId &&
        chat.id===grant.conversationId && chat.projectId===grant.projectId && project.id===grant.projectId &&
        fullAccessCurrent(grant.expiresAt) && grant.expectedWorkspace===conversationDestination(project,chat);
}

export function changeFullAccess(workbench:WorkbenchServers, user:User, chatId:string, revoke:boolean, input:Record<string,unknown>) {
    const store=workbench.store;
    return store.transaction(()=>{
        const actor=store.require<User>('user',user.id);
        const chat=store.own<Conversation>(actor,'conversation',chatId);
        const project=store.projectFor(actor,chat.projectId);
        const previous=store.all<Grant>(kind).filter(g=>g.conversationId===chat.id && g.ownerId===actor.id);
        if(revoke) {
            const grant=previous.find(g=>g.id===input.grantId);
            assert(grant,409,'FULL_ACCESS_CHANGED',expired);
            store.remove(kind,grant.id);
            return {projectId:project.id,response:{ok:true}};
        }
        assert(actor.role==='admin',403,'FULL_ACCESS_ADMIN',denied);
        const expectedWorkspace=conversationDestination(project,chat);
        assert(input.expectedWorkspace===expectedWorkspace,409,'WORKSPACE_CHANGED','Controlla la cartella della chat e riprova.');
        const duration=input.durationMinutes;
        assert(input.confirm===true && isFullAccessDuration(duration),
            400,'FULL_ACCESS_CONFIRM','Conferma la destinazione e la durata di Full Access.');
        const bound=workbench.conversationProject(actor,project,chat.serverScope);
        if(bound.serverId && bound.targetId) {
            const directory=chat.serverScope?.path ?? bound.serverDirectory?.path;
            assert(directory,409,'FULL_ACCESS_FOLDER',denied);
            workbench.assertDestination(actor,bound.serverId,bound.targetId,directory);
        } else if(project.editorFolder) {
            assert(!project.targetId && project.ownerId===actor.id && (!project.editorFolder.deviceRoot || chat.editorChatFolder),
                403,'FULL_ACCESS_FOLDER',denied);
        } else assert(project.targetId && project.workspace,409,'FULL_ACCESS_FOLDER',denied);
        for(const grant of previous)store.remove(kind,grant.id);
        const grant:Grant={id:id('full'),ownerId:actor.id,conversationId:chatId,projectId:project.id,expectedWorkspace,
            createdAt:now(),expiresAt:duration==='always' ? null : new Date(Date.now()+duration*60_000).toISOString()};
        store.put(kind,grant);
        return {projectId:project.id,response:{grant}};
    });
}

export function fullAccessGrants(store:Store,user:User):FullAccessGrant[] {
    if(user.role!=='admin')return [];
    return store.all<Grant>(kind).filter(grant=>{
        if(grant.ownerId!==user.id || !fullAccessCurrent(grant.expiresAt))return false;
        const chat=store.get<Conversation>('conversation',grant.conversationId);
        const project=store.get<Project>('project',grant.projectId);
        return !!chat && !!project && matches(grant,user,project,chat);
    });
}

/** Grants are scoped by the coordinator. A run can name one, never mint or extend one. */
export function bindFullAccess(store:Store, user:User, chat:Conversation, project:Project, key:unknown) {
    if(key===undefined)return;
    const grant=typeof key==='string' && store.get<Grant>(kind,key);
    assert(grant && matches(grant,store.require<User>('user',user.id),project,chat),403,'FULL_ACCESS_INVALID',expired);
    return {grantId:grant.id,expiresAt:grant.expiresAt};
}

export function fullAccessActive(store:Store,run:Run):boolean {
    const ref=run.fullAccess;
    if(!ref || !fullAccessCurrent(ref.expiresAt))return false;
    const grant=store.get<Grant>(kind,ref.grantId);
    if(!grant || grant.ownerId!==run.ownerId || grant.conversationId!==run.conversationId ||
        grant.projectId!==run.projectId || ref.expiresAt!==grant.expiresAt)return false;
    const actor=store.get<User>('user',run.ownerId),project=store.get<Project>('project',run.projectId);
    const chat=store.get<Conversation>('conversation',run.conversationId);
    return !!actor && !!project && !!chat && matches(grant,actor,project,chat);
}

export function assertFullAccess(store:Store,run:Run):void {
    assert(fullAccessActive(store,run),403,'FULL_ACCESS_INVALID',expired);
}

export { approvalLevel };

/** A per-effect ceiling, never a client-provided rank. A revoked grant returns
 * to Manual even though the original run still has its permission flags. */
export function turnLevel(store:Store,run:Run,kind:'write'|'command'|'other'|'network') {
    const allowed = kind==='command' ? run.permissions.commands : kind==='write' && run.permissions.write;
    if(!allowed)return approvalLevel.manual;
    if(!run.fullAccess)return approvalLevel.automatic;
    return fullAccessActive(store,run) ? approvalLevel.full : approvalLevel.manual;
}

/** Only an assigned checkout replaces the original directory. A parallel
 * writer never inherits the checkout of a different task. */
export function approvalWorkspace(run:Run,task:AgentTask):string {
    if(run.mode==='mission' && run.spec?.workspaceIsolation==='git-worktree' && run.worktree)
        return task.worktree?.workspace ?? run.worktree.workspace;
    return run.spec?.workspace || '.';
}

/** An automatic process still needs a live editor turn or verified isolation.
 * The executor validates the proposal, cwd, protected paths and exact digest.
 * Do not infer consent from the interpreter or try to sandbox script text here. */
export function projectCommand(input:Record<string,unknown>, gitDirectoryVerified = false):boolean {
    if(typeof input.executable!=='string' || /[\x00-\x1f\x7f]/u.test(input.executable))return false;
    const exe=input.executable.split(/[\\/]/u).at(-1)?.replace(/\.(exe|cmd)$/iu,'').toLowerCase();
    const args=input.args??[];
    if(!exe?.trim() || !Array.isArray(args) || args.some(arg=>typeof arg!=='string' || arg.includes('\0')))return false;
    if(input.cwd!==undefined && (typeof input.cwd!=='string'|| !relativeProjectFolder(input.cwd)))return false;

    // Keep distinct confirmations for host administration and external effects.
    if(['sudo','su','runas','doas','systemctl','shutdown','reboot','rm','rmdir','del','erase'].includes(exe))return false;
    if(['npm','pnpm','yarn','bun'].includes(exe) &&
        args.some(arg=>['-g','--global','deploy','publish'].includes(arg)))return false;
    if(['cat','head','tail','ls','wc','rg'].includes(exe) &&
        args.some(arg=>/^(?:[\\/]|[a-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/iu.test(arg)))return false;
    if(exe!=='git')return true;

    if(args.length===1 && args[0]==='--version')return true;
    const git=projectGit(args);
    if(!git || git.directory && !gitDirectoryVerified)return false;
    const {verb,tail}=git;
    if(verb==='branch')return tail.every(arg=>['--show-current','--list','-a','--all','-r','--remotes','-v','-vv'].includes(arg));
    if(verb==='commit')return tail.length===2 && tail[0]==='-m' && !!tail[1].trim();
    if(!['status','log','diff','show','ls-files','rev-parse','add'].includes(verb))return false;
    if(verb==='add' && !tail.length)return false;
    return tail.every(arg=>relativeProjectFolder(arg) ||
        (verb==='add' ? ['--','-A','--all','-u','--update'].includes(arg) :
            ['--','--short','-s','--stat','--staged','--cached','--name-only','--name-status','--numstat','--shortstat','--oneline','--show-toplevel','--abbrev-ref','--porcelain','--branch','--no-color','--no-pager','--check','--color=never','--quiet','--exit-code','--no-ext-diff','-z'].includes(arg) ||
            verb==='status' && ['-b','-sb','-bs','--porcelain=v1','--porcelain=v2','-u','-uno','-uall','--untracked-files=all','--untracked-files=no','--ignored'].includes(arg) ||
            verb==='log' && (arg==='-n' || /^--max-count=\d{1,3}$/u.test(arg)) ||
            /^-(?:\d{1,3}|n\d{1,3})$/u.test(arg)));
}
