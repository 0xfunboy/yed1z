import type { Conversation, FullAccessGrant, Project, Run, User } from './contracts.ts';
import { fullAccessCurrent, isFullAccessDuration } from './shared/full-access.ts';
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

/** Only direct project commands have a scope that the coordinator can assess.
 * Shell programs, free-form scripts and system configuration keep their prompt.
 * OS isolation, command guards and approval receipts are enforced independently. */
export function projectCommand(input:Record<string,unknown>, gitDirectoryVerified = false):boolean {
    if(typeof input.executable!=='string' || !/^[a-z0-9._+-]+(?:\.exe)?$/i.test(input.executable))return false;
    const exe=input.executable.replace(/\.exe$/i,'').toLowerCase();
    const args=input.args??[];
    if(!Array.isArray(args) || args.some(arg=>typeof arg!=='string' || /[\x00-\x1f\x7f]/.test(arg)))return false;
    const relative=(part:string)=>/^[a-z0-9_.@][a-z0-9_.@+\-/]*$/i.test(part) &&
        !part.split('/').some(s=>s==='..' || s.startsWith('.git') || s==='.ssh');
    if(input.cwd!==undefined && (typeof input.cwd!=='string'|| !relativeProjectFolder(input.cwd)))return false;
    if(exe==='git') {
        const git=projectGit(args);
        if (!git || git.directory && !gitDirectoryVerified) return false;
        const {verb,tail}=git;
        if(verb==='branch')return tail.length===1 && tail[0]==='--show-current';
        if(['status','log','diff','show','ls-files','rev-parse'].includes(verb))return tail.every(arg=>
            ['--','--short','-s','--stat','--staged','--cached','--name-only','--oneline','--show-toplevel','--abbrev-ref','--porcelain','--branch','--no-color','--no-pager','--check'].includes(arg) ||
            verb==='status' && ['-b','-sb','-bs','--porcelain=v1','--porcelain=v2'].includes(arg) ||
            verb==='log' && (arg==='-n' || /^--max-count=\d{1,3}$/u.test(arg)) ||
            /^-(?:\d{1,3}|n\d{1,3})$/.test(arg) || relative(arg));
        if(verb==='add')return tail.length>0 && tail.every(arg=>arg==='--'||relative(arg));
        return verb==='commit' && tail.length===2 && tail[0]==='-m' && !!tail[1].trim();
    }
    const [verb,...tail]=args;
    if(['npm','pnpm','yarn','bun'].includes(exe)) {
        if(['install','ci','add','i'].includes(verb))return tail.every(arg=>
            ['-D','--save-dev','--frozen-lockfile','--ignore-scripts','--no-fund','--no-audit','--offline','--prefer-offline'].includes(arg) ||
            /^(?:@[a-z\d_.-]+\/)?[a-z\d][a-z\d_.-]*(?:@[~^]?\d[\d.a-z-]*)?$/i.test(arg));
        const script=verb==='run' ? tail.shift() : verb;
        return ['test','build','check','lint','typecheck','format','verify','smoke'].includes(script) &&
            tail.every(arg=>['--','--runInBand','--run','--check','--noEmit','--silent'].includes(arg));
    }
    if(['node','python','python3','pytest','cargo','go','dotnet','tsc','cmake','rustc','gcc','java'].includes(exe) &&
        args.length===1 && ['--version','-v'].includes(verb))return true;
    if(exe==='node')return ['--test','--check'].includes(verb) && tail.every(relative);
    if(exe==='pytest')return args.every(arg=>arg==='-q' || relative(arg));
    if(exe==='tsc')return verb==='--noEmit' && !tail.length;
    if(['cargo','go','dotnet'].includes(exe))return ['test','build','check','fmt'].includes(verb) && !tail.length;
    return ['pwd','ls','wc','cat','head','tail','rg'].includes(exe) && args.every(arg=>
        ['-a','-l','-la','-al','-n','-i','--files','--hidden','--'].includes(arg) || relative(arg));
}
