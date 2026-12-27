import type { AgentTask, Conversation, FullAccessGrant, Project, Run, User } from './contracts.ts';
import { approvalLevel, fullAccessCurrent, isFullAccessDuration } from './shared/full-access.ts';
import { conversationDestination } from './shared/conversation-destination.ts';
import type { WorkbenchServers } from './workbench-servers.ts';
import { hasRunDelegates } from './run-access.ts';
import { privateRevision } from './chat-archive.ts';
import type { Store } from './store.ts';
import { projectGit, relativeProjectFolder } from './execution/project-git.ts';
import { assert, id, now } from './util.ts';

const kind='full-access-grant';
type Grant=FullAccessGrant & { ownerId:string; projectId:string; createdAt:string; privateRevision?:number };
const denied='Full Access richiede un amministratore e una chat personale con una cartella selezionata.';
const expired='Full Access è scaduto, è stato revocato o la destinazione è cambiata. Verifica le approvazioni della chat.';

function matches(store:Store, grant:Grant, user:User, project:Project, chat:Conversation) {
    if(grant.serverExecution==='native-v1' && (!project.serverId || !project.targetId || project.editorFolder))return false;
    if((grant.serverExecution==='native-v1' || grant.commandPolicy) &&
        (grant.privateRevision===undefined || grant.privateRevision!==privateRevision(store,chat.id)))return false;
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
        const mode=input.serverExecution;
        assert(mode===undefined || mode==='native-v1' || mode==='isolated-v1',400,'FULL_ACCESS_MODE','Modalità del terminale non valida.');
        if(input.previousGrantId!==undefined)assert(previous.some(g=>g.id===input.previousGrantId &&
            matches(store,g,actor,project,chat)),409,'FULL_ACCESS_CHANGED',expired);
        const revision=privateRevision(store,chat.id);
        const policy=input.commandPolicy;
        assert(policy===undefined || policy==='unattended-v1',400,'FULL_ACCESS_POLICY','Criterio dei comandi non valido.');
        if(policy)assert(revision!==undefined,403,'FULL_ACCESS_PRIVATE',denied);
        const bound=workbench.conversationProject(actor,project,chat.serverScope);
        if(mode)assert(revision!==undefined && bound.serverId && bound.targetId && !bound.editorFolder &&
            (chat.serverScope ?? bound.serverDirectory)?.directoryIdentity,403,'FULL_ACCESS_SERVER',
            'Per il terminale del server seleziona una cartella verificata in una chat privata.');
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
            ...(mode && {serverExecution:mode}),...(policy && {commandPolicy:policy}),
            ...((mode==='native-v1' || policy) && {privateRevision:revision}),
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
        return !!chat && !!project && matches(store,grant,user,project,chat);
    });
}

/** Grants are scoped by the coordinator. A run can name one, never mint or extend one. */
export function bindFullAccess(store:Store, user:User, chat:Conversation, project:Project, key:unknown) {
    if(key===undefined)return;
    const grant=typeof key==='string' && store.get<Grant>(kind,key);
    assert(grant && matches(store,grant,store.require<User>('user',user.id),project,chat),403,'FULL_ACCESS_INVALID',expired);
    return {grantId:grant.id,expiresAt:grant.expiresAt,
        ...(grant.commandPolicy && {commandPolicy:grant.commandPolicy}),...(grant.serverExecution && {serverExecution:grant.serverExecution})};
}

export function fullAccessActive(store:Store,run:Run):boolean {
    const ref=run.fullAccess;
    if(!ref || !fullAccessCurrent(ref.expiresAt))return false;
    // The executor calls assertFullAccess again just before dispatch. Include
    // changes to delegation made while an editor or runner was preparing.
    if(ref.commandPolicy && run.mode==='chat' && hasRunDelegates(store,run))return false;
    const grant=store.get<Grant>(kind,ref.grantId);
    if(!grant || grant.commandPolicy!==ref.commandPolicy || grant.serverExecution!==ref.serverExecution || grant.ownerId!==run.ownerId || grant.conversationId!==run.conversationId ||
        grant.projectId!==run.projectId || ref.expiresAt!==grant.expiresAt)return false;
    const actor=store.get<User>('user',run.ownerId),project=store.get<Project>('project',run.projectId);
    const chat=store.get<Conversation>('conversation',run.conversationId);
    return !!actor && !!project && !!chat && matches(store,grant,actor,project,chat);
}

// The grant covers a process in a verified execution environment. Neither
// a program name nor a model-provided argument can confer this permission.
// Callers still verify the selected host, isolation or editor turn separately.
export function unattendedCommandTurn(store:Store,run:Run,task:AgentTask):boolean {
    return run.fullAccess?.commandPolicy==='unattended-v1' && run.mode==='chat' && !run.background &&
        run.permissions.commands && task.role==='primary' && task.runId===run.id &&
        fullAccessActive(store,run);
}

// A chat grant is never inherited by a mission, a scheduled run or a worker.
export function nativeServerTurn(store:Store,run:Run,task:AgentTask,targetId:string):boolean {
    const spec=run.spec;
    if(run.fullAccess?.serverExecution!=='native-v1' || run.mode!=='chat' || run.background ||
        task.role!=='primary' || !run.permissions.commands || !spec?.serverId || spec.editorWorkspace ||
        spec.targetId!==targetId || !(spec.serverScope ?? spec.serverDirectory)?.directoryIdentity ||
        !fullAccessActive(store,run) || hasRunDelegates(store,run))return false;
    const project=store.require<Project>('project',run.projectId);
    const chat=store.require<Conversation>('conversation',run.conversationId);
    return project.targetId===targetId && project.serverId===spec.serverId &&
        (chat.serverScope?.workspace ?? project.workspace ?? '.')===(spec.workspace ?? '.') &&
        JSON.stringify(spec.serverScope)===JSON.stringify(chat.serverScope) &&
        JSON.stringify(spec.serverDirectory)===JSON.stringify(project.serverDirectory);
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

// Validate explicit pathspecs and ref filters. Reduce case pairs and
// wildcards to validate the path, never to rewrite the arguments sent to Git.
function searchPathspec(value:string):boolean {
    if (value.includes('\\') || value.length>4096) return false;
    // Only relative path filters. Never permit top-level or attribute magic.
    const magic=/^:(?:[!^]|\((?:exclude|icase|glob)(?:,(?:exclude|icase|glob))*\))/u.exec(value)?.[0]??'';
    const excluding=magic===':!' || magic===':^' || magic.includes('exclude');
    let folded=value.slice(magic.length).replace(/\[([a-z])\1\]/giu,'$1');
    // An exclusion may narrow a search by omitting generated directories.
    if(excluding)folded=folded.split('/').map(part=>
        ['build','dist','node_modules','.next','.venv','venv'].includes(part)?'x':part).join('/');
    if (folded.split('/').some(part=>part.startsWith('.') && /[*?]/u.test(part))) return false;
    return relativeProjectFolder(folded.replace(/[*?]/gu,'x'));
}

// Search flags operate on the selected worktree or its index. Keep separate
// treatment for flags that consume data, so a pattern is never mistaken for
// a path, a helper, or another option. Do not follow submodules, override
// ignores, load pattern files, start pagers or enable text conversion.
const grepSwitches=new Set([
    '--exclude-standard','--cached','--no-textconv','--no-recurse-submodules',
    '--invert-match','--ignore-case','--word-regexp','--text','--recursive','--no-recursive',
    '--extended-regexp','--basic-regexp','--fixed-strings','--perl-regexp','--line-number','--column',
    '--full-name','--files-with-matches','--name-only','--files-without-match','--null','--only-matching',
    '--count','--no-color','--break','--heading','--show-function','--function-context','--quiet','--all-match',
    '--and','--or','--not','(',')'
]);
function projectGitGrep(args:readonly string[]):boolean {
    let explicit=false, untracked=false;
    const operands=(start:number)=>{
        if(start===args.length)return true;
        if(args[start]==='--')return args.slice(start+1).every(searchPathspec);
        // Git forbids revisions with --untracked. In other modes require
        // an explicit path separator so a ref cannot replace the worktree.
        return untracked && args.slice(start).every(searchPathspec);
    };
    for(let i=0;i<args.length;i++) {
        const arg=args[i]!;
        if(arg==='--') {
            if(explicit)return operands(i);
            if(!args[++i])return false;
            return operands(i+1);
        }
        if(arg==='--untracked' || arg==='--no-untracked') {
            untracked=arg==='--untracked';
            continue;
        }
        if(grepSwitches.has(arg) || /^--color(?:=(?:always|never|auto))?$/u.test(arg) || /^-\d{1,4}$/u.test(arg))continue;
        const numeric=/^--(?:after-context|before-context|context|max-count|max-depth)(?:=(\d{1,4}))?$/u.exec(arg);
        if(numeric) {
            if(!numeric[1] && !/^\d{1,4}$/u.test(args[++i]??''))return false;
            continue;
        }
        if(arg.startsWith('-')) {
            // In a short option group, the first value-taking flag consumes
            // the rest of the token, or the next argument when detached.
            const group=/^-[niIwvFGEPahlLcoHqzrpW]*(?:([eABCm])([\s\S]*))?$/u.exec(arg);
            if(!group || arg==='-')return false;
            if(!group[1])continue;
            const value=group[2] || args[++i];
            if(!value)return false;
            if(group[1]==='e')explicit=true;
            else if(!/^\d{1,4}$/u.test(value))return false;
            continue;
        }
        return !!arg && operands(explicit ? i : i+1);
    }
    return explicit;
}

// check-ignore takes literal paths. Keep the whole input in the approved argv,
// never a stream or a second set of options following a filename.
function projectGitCheckIgnore(args:readonly string[]):boolean {
    let index=0;
    while(index<args.length && args[index]!.startsWith('-')) {
        const option=args[index++]!;
        if(option==='--')break;
        if(!['-q','--quiet','-v','--verbose','-n','--non-matching','-vn','-nv','--no-index'].includes(option))return false;
    }
    return index<args.length && args.slice(index).every(relativeProjectFolder);
}

// These additional forms are only for a live Full Access turn. They never
// select a new working directory, output file, external diff driver or pager.
function gitReadArgument(verb:string,arg:string):boolean {
    if(verb==='status')return /^-[vbsz]+(?:u(?:all|normal|no)?)?$/u.test(arg) ||
        /^--ignored=(?:no|traditional|matching)$/u.test(arg) ||
        /^--ignore-submodules(?:=(?:all|none|dirty|untracked))?$/u.test(arg) ||
        ['--untracked-files','--untracked-files=normal','-unormal','--show-stash','--ahead-behind','--no-ahead-behind',
            '--verbose','--renames','--no-renames','--no-column','--long','--null'].includes(arg);
    if(verb==='ls-files')return /^-[ztvfcdmoisku]+$/u.test(arg) ||
        ['--stage','--full-name','--deduplicate','--others','--exclude-standard','--directory','--no-empty-directory',
            '--ignored','--modified','--deleted','--unmerged','--killed','--error-unmatch','--eol'].includes(arg);
    if(verb==='rev-parse')return /^--short=\d{1,2}$/u.test(arg) ||
        ['--is-inside-work-tree','--is-bare-repository','--show-toplevel','--show-prefix','--abbrev-ref','--short','--verify',
            '--quiet','--symbolic-full-name','--is-shallow-repository','--is-inside-git-dir'].includes(arg);
    if(!['log','show','diff','ls-tree','rev-list'].includes(verb))return false;
    if(/^(?:HEAD|[a-fA-F0-9]{4,64})(?:[~^]\d{0,6})+$/u.test(arg))return true;
    if(/^--abbrev(?:=\d{1,2})?$/u.test(arg))return true;
    if(verb==='ls-tree')return /^-[drtzl]+$/u.test(arg) || ['--long','--object-only','--full-name'].includes(arg);
    if(verb==='rev-list')return ['--count','--all','--branches','--tags','--remotes','--first-parent','--no-merges',
        '--left-right','--parents','--reverse','--topo-order','--date-order'].includes(arg) || /^--max-count=\d{1,4}$/u.test(arg);
    if(['--no-textconv','--no-renames','--no-patch','--patch','-p','--compact-summary','--summary','--minimal','--raw',
        '--ignore-space-change','--ignore-all-space','--ignore-space-at-eol','--ignore-blank-lines','--ignore-cr-at-eol',
        '-w','-b','-W','--function-context','--patience','--histogram','--no-prefix','--full-index'].includes(arg) ||
        /^(?:-U|--unified=)\d{1,4}$|^--diff-filter=[ACDMRTUXBacdmrtuxb]+$/u.test(arg) ||
        /^(?:-M|--find-renames)(?:=?\d{1,3}%?)?$|^--word-diff(?:=(?:plain|color|porcelain|none))?$/u.test(arg))return true;
    if(verb==='diff')return false;
    if(['--decorate','--no-decorate','--graph','--all','--first-parent','--no-merges','--reverse','--follow',
        '--branches','--tags','--remotes','--merges','--topo-order','--date-order','--abbrev-commit','--no-abbrev-commit',
        '--pretty=oneline','--pretty=short','--pretty=full','--pretty=fuller'].includes(arg) ||
        /^--date=(?:short|iso|iso-strict|relative|local|unix|default|human)$/u.test(arg) ||
        /^--(?:decorate=(?:short|full|auto|no)|(?:skip|max-count)=\d{1,4})$/u.test(arg))return true;
    if(/^--(?:format=|pretty=(?:format:|tformat:)?)(?:%(?:[hHstTpPdDn%]|[ac][ndDrtiIs])|[ ,|()-])*$/u.test(arg))return true;
    if(verb!=='show')return false;
    const colon=arg.indexOf(':');
    return colon>0 && /^[\w][\w./-]*(?:[~^]\d*)*$/u.test(arg.slice(0,colon)) &&
        !arg.includes('..') && !arg.includes('\\') && relativeProjectFolder(arg.slice(colon+1));
}

function userServiceQuery(args:readonly string[]):boolean {
    if(args.length===1 && args[0]==='--version')return true;
    let verb:string|undefined, user=false;
    for(let i=0;i<args.length;i++) {
        const arg=args[i]!;
        if(arg==='--user')user=true;
        else if(['--property','-p','--type','--state'].includes(arg)) {
            if(!/^[\w][\w,.-]*$/u.test(args[++i]??''))return false;
        } else if(arg==='--lines'||arg==='-n') {
            if(!/^\d{1,4}$/u.test(args[++i]??''))return false;
        } else if(arg.startsWith('-')) {
            if(!/^(?:--(?:no-pager|plain|full|no-legend|failed|all|value|quiet|no-block)|--(?:property|type|state|lines)=[\w,.-]+|-[alq]|-n\d{1,4})$/u.test(arg))return false;
        } else verb??=arg;
    }
    return user && !!verb && ['show','status','list-units','list-unit-files','is-active','is-enabled','is-failed','cat'].includes(verb);
}

/** Automatic execution requires an editor turn, verified isolation or an explicit server grant.
 * The executor validates the proposal, cwd, protected paths and exact digest.
 * Do not infer consent from the interpreter or try to sandbox script text here. */
export function projectCommand(input:Record<string,unknown>, gitDirectoryVerified = false, directServer=false, fullAccess=directServer):boolean {
    if(typeof input.executable!=='string' || /[\x00-\x1f\x7f]/u.test(input.executable))return false;
    const exe=input.executable.split(/[\\/]/u).at(-1)?.replace(/\.(exe|cmd)$/iu,'').toLowerCase();
    const args=input.args??[];
    if(!exe?.trim() || !Array.isArray(args) || args.some(arg=>typeof arg!=='string' || arg.includes('\0')))return false;
    if(input.cwd!==undefined && (typeof input.cwd!=='string'|| !relativeProjectFolder(input.cwd)))return false;

    // Keep distinct confirmations for host administration and external effects.
    if(directServer && exe==='systemctl')return userServiceQuery(args);
    if(['sudo','su','runas','doas','systemctl','shutdown','reboot','rm','rmdir','del','erase'].includes(exe))return false;
    if(fullAccess && exe==='npm' && ['list','ls','root','prefix'].includes(args[0]) &&
        args.slice(1).every(arg=>/^(?:-g|--global|--json|--parseable|--depth=\d{1,2})$/u.test(arg)))return true;
    if(['npm','pnpm','yarn','bun'].includes(exe)) {
        // A test filter after the script separator belongs to the project,
        // while a package manager's own -g still targets the host.
        const script=['run','run-script'].includes(args[0]) ? args[1] : args[0];
        const separator=fullAccess && /^(?:test|build|check|lint|typecheck|verify)(?::[\w.-]+)?$/u.test(script)
            ? args.indexOf('--') : -1;
        if(args.some((arg,i)=>['deploy','publish'].includes(arg) ||
            (separator<0 || i<separator) && ['-g','--global'].includes(arg)))return false;
    }
    if(directServer && exe!=='git')return !['pkexec','poweroff','halt','init','loginctl'].includes(exe);
    if(['cat','head','tail','ls','wc','rg'].includes(exe) &&
        args.some(arg=>/^(?:[\\/]|[a-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/iu.test(arg)))return false;
    if(exe!=='git')return true;

    if(args.length===1 && args[0]==='--version')return true;
    const git=projectGit(args);
    if(!git || git.directory && !gitDirectoryVerified)return false;
    const {verb,tail}=git;
    if(fullAccess && verb==='grep')return projectGitGrep(tail);
    if(fullAccess && verb==='check-ignore')return projectGitCheckIgnore(tail);
    if(directServer && verb==='rev-parse')return tail.every(arg=>gitReadArgument(verb,arg) ||
        /^(?:--(?:git-dir|absolute-git-dir)|[a-zA-Z0-9_][a-zA-Z0-9_./~^-]*)$/u.test(arg));
    if(fullAccess && (verb==='branch'||verb==='tag') && tail[0]==='--list')
        return tail.slice(1).every(arg=>searchPathspec(arg) || verb==='branch' && ['-a','--all','-r','--remotes','-v','-vv'].includes(arg));
    if(verb==='branch')return tail.every(arg=>['--show-current','--list','-a','--all','-r','--remotes','-v','-vv'].includes(arg));
    if(verb==='commit')return tail.length===2 && tail[0]==='-m' && !!tail[1].trim();
    const read=fullAccess && ['ls-files','status','log','show','diff','ls-tree','rev-list'].includes(verb);
    if(!read && !['status','log','diff','show','ls-files','rev-parse','add'].includes(verb))return false;
    if(verb==='add' && !tail.length)return false;
    const separator=read ? tail.indexOf('--') : -1;
    return tail.every((arg,index)=>separator>=0 && index>separator ? searchPathspec(arg) : relativeProjectFolder(arg) ||
        (verb==='add' ? ['--','-A','--all','-u','--update'].includes(arg) :
            ['--','--short','-s','--stat','--staged','--cached','--name-only','--name-status','--numstat','--shortstat','--oneline','--show-toplevel','--abbrev-ref','--porcelain','--branch','--no-color','--no-pager','--check','--color=never','--quiet','--exit-code','--no-ext-diff','-z'].includes(arg) ||
            fullAccess && gitReadArgument(verb,arg) ||
            verb==='status' && ['-b','-sb','-bs','--porcelain=v1','--porcelain=v2','-u','-uno','-uall','--untracked-files=all','--untracked-files=no','--ignored'].includes(arg) ||
            verb==='log' && (arg==='-n' || /^--max-count=\d{1,3}$/u.test(arg)) ||
            /^-(?:\d{1,3}|n\d{1,3})$/u.test(arg)));
}
