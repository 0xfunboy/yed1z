import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { buildDirectory } from './shared/chat-destination.ts';
import { locateFile, locationParts } from './execution/locate-file.ts';
import { uploadToWorkspace } from './workbench-upload.ts';
import { parseUpload } from './execution/upload-file.ts';
import { workspaceRoot } from './execution/workspace.ts';
import type { Config } from './config.ts';
import type { Conversation, Project, Run, User } from './contracts.ts';
import type { EditorMount } from './editor-workspace-protocol.ts';
import { acquireWorkspace, execute, RemoteExecutionUncertainError, type ExecutionTarget, type ExecutionResult, type Operation } from './execution/index.ts';
import type { Store } from './store.ts';
import { AppError, assert, hash, id, now, object, str, textList } from './util.ts';
import { assertWorkspaceCompatibility, assertWorkspaceRebindable, canonicalProjectPath, describeWorkspace, privateFolderIndex, privateProjectFolders } from './project-workspaces.ts';
import type { ServerRootFileGrant } from './project-workspaces.ts';
import { workspaceEffects, assertWorkspaceNotQuarantined } from './resource-quarantine.ts';
import { assertNarrowWorkspace } from './execution/workspace-scope.ts';
import { adminPreviewAllowed, workbenchProtectedPath } from './execution/workbench-protection.ts';
import { decodeOutput } from './output-file.ts';
import { explorerImageMime } from './shared/explorer-image.ts';
import { workspaceImage, workspacePreview } from './workbench-image.ts';
import { previewMime } from './shared/preview-media.ts';
import type { WorkbenchEntryIdentity } from './workbench-types.ts';
import { previewSshImport } from './workbench-server-import.ts';
import { WorkbenchProvisioner } from './workbench-provision.ts';
import { projectExecutionContext } from './project-execution-context.ts';
import { canSeeProject } from './project-access.ts';
import { archivedProjectServer } from './shared/conversation-archive.ts';
import { validFolderName } from './shared/folder-name.ts';
import { serverNames } from './shared/server-groups.ts';
import type { ConversationServerScope, DirectoryListing, EditorExecutionScope, EditorWorkspaceContext, ServerAttestation, WorkbenchScan, WorkbenchServer, WorkbenchServersView, WorkspaceBindingPreview, WorkspaceEditorProposal, WorkspaceFile, WorkspaceFileObservation } from './workbench-types.ts';

type ServerRecord = Omit<WorkbenchServer, 'canManage' | 'canBrowse' | 'canBind' | 'machineKey' | 'rootFilesShared'> & { rootFileGrant?: ServerRootFileGrant };
interface BindingRecord extends WorkspaceBindingPreview {
    ownerId: string; projectDigest: string; serverVersion: number; targetDigest: string;
    directoryIdentity: string; editor?: WorkspaceEditorProposal;
}
const terminal = new Set(['succeeded','failed','cancelled']);
const serverKind = 'workbench-server', previewKind = 'workbench-binding';
function configuredMachineKey(target: ExecutionTarget | undefined, record: ServerRecord): string {
    if (target?.resourceMachineId) return hash('resource:'+target.resourceMachineId);
    if (target?.kind === 'local') return hash('coordinator');
    return hash(target ? 'target:'+target.id : 'registration:'+record.id);
}

function observedMachineKey(record: ServerRecord): string | undefined {
    const observed = record.observation;
    if (observed?.machineIdentity && observed.targetId === record.targetId) return hash('attested:'+observed.machineIdentity);
}

function machineKey(record: ServerRecord, target: ExecutionTarget | undefined, verified?: ReadonlyMap<string,string | null>): string {
    const configured = configuredMachineKey(target,record);
    const inherited = verified?.get(configured);
    return observedMachineKey(record) ?? (inherited === null ? hash('registration:'+record.id) : inherited ?? configured);
}

function operator(user: User): void { assert(['admin','operator'].includes(user.role),403,'OPERATOR_REQUIRED','Operazione riservata a un operatore.'); }
function relative(root: string, proposed: string): string {
    assert(path.posix.isAbsolute(proposed) && proposed.length <= 4096 && !proposed.includes('\\') && !proposed.includes('\0') && !proposed.split('/').includes('..'),400,'WORKSPACE_PATH','Seleziona un percorso assoluto senza attraversamenti.');
    const normalized = path.posix.normalize(proposed), base = path.posix.normalize(root), value = path.posix.relative(base,normalized);
    assert(!value.startsWith('../') && value !== '..' && !path.posix.isAbsolute(value),403,'WORKSPACE_ROOT','La cartella è fuori dalle root autorizzate del server.');
    return value || '.';
}
function includesFolder(root: string, directory: string): boolean {
    const suffix = path.posix.relative(root, directory);
    return suffix !== '..' && !suffix.startsWith('../') && !path.posix.isAbsolute(suffix);
}
function legacyRootProjects(projects: Project[], targetId: string, workspace: string): Project[] {
    const root = path.posix.resolve('/',workspace);
    return projects.filter(project => !project.serverId && project.targetId === targetId && path.posix.resolve('/',project.workspace || '.') === root);
}
function defaultDirectory(record: ServerRecord, target?: ExecutionTarget): string | undefined {
    const root = record.rootPath ?? target?.workspaceRoot, home = record.observation?.homePath;
    return root && home && includesFolder(root,home) ? home : root;
}
function folderHidden(hidden: ReadonlySet<string>, directory: string): boolean {
    if (!hidden.size) return false;
    let current = path.posix.resolve(directory);
    while (!hidden.has(current)) {
        const parent = path.posix.dirname(current);
        if (parent === current) return false;
        current = parent;
    }
    return true;
}
export function editorProposal(input: unknown): WorkspaceEditorProposal {
    const value = object(input), machineIdentity = str(value.machineIdentity, 'Identità editor', 100);
    assert(/^machine-sha256:[a-f0-9]{64}$/u.test(machineIdentity), 400, 'EDITOR_IDENTITY', 'Identità editor non valida.');
    const directory = str(value.path, 'Cartella editor', 4096);
    return { machineIdentity, path: path.posix.resolve('/', relative('/', directory)) };
}

/** Optional constraint on an already authorized chat destination. The runner
 * independently observes the directory, even when two hosts share a path. */
export function checkChatEditorFolder(input: unknown, proof: ServerAttestation): void {
    if (input === undefined) return;
    const editor = editorProposal(input);
    assert(proof.machineIdentity === editor.machineIdentity && proof.path === editor.path &&
        proof.directoryIdentity === object(input).directoryIdentity, 409, 'EDITOR_WORKSPACE_MISMATCH',
        'Il server e VS Code non vedono la stessa cartella. Verifica il server e la cartella aperta.');
}

/** Shared server catalogue. Grants independently authorize access to each registered target;
 * they never create SSH command authority or enlarge a node-owned filesystem root. */
export class WorkbenchServers {
    readonly store: Store; readonly config: Config;
    readonly provisioner:WorkbenchProvisioner;
    constructor(store: Store, config: Config) { this.store=store; this.config=config;this.provisioner=new WorkbenchProvisioner(store,config); }
    private actor(user: User): User { return this.store.require<User>('user',user.id); }
    private configured(target: ExecutionTarget): ServerRecord {
        assert(target.kind !== 'editor',400,'TARGET','Il target dell’editor è limitato al suo progetto.');
        return {id:'configured:'+target.id,label:this.config.nodes.find(n=>n.id===target.nodeId)?.label || target.id,
            targetId:target.id,kind:target.kind,source:'configured',memberIds:[],sshAlias:target.sshHost,rootPath:target.workspaceRoot,
            state:'configured',version:1,diagnostics:[]};
    }
    private records(): ServerRecord[] {
        const saved=this.store.all<ServerRecord>(serverKind), known=new Set(saved.map(s=>s.id));
        const managed = new Set(this.store.all<{id:string;target:{id:string}}>('workbench-target').map(record=>record.target.id));
        return [...this.config.targets.filter(t=>!known.has('configured:'+t.id) && !managed.has(t.id)).map(t=>this.configured(t)),...saved];
    }
    private provisioned(targetId: string): boolean {
        return this.store.all<{id:string;target:{id:string}}>('workbench-target').some(record=>record.target.id===targetId);
    }
    private inheritsServer(user: User, record: ServerRecord): boolean {
        return user.role === 'operator' && this.config.workspaceTeamUserIds?.includes(user.id) === true &&
            record.source === 'configured' && !!record.targetId && record.id === 'configured:' + record.targetId &&
            !record.ownerId && record.state !== 'archived' && !this.provisioned(record.targetId) &&
            this.config.targets.some(target => target.id === record.targetId);
    }
    private visible(user: User, record: ServerRecord): boolean { return user.role==='admin' || record.ownerId===user.id || record.memberIds.includes(user.id) || !!record.developerIds?.includes(user.id) || this.inheritsServer(user,record); }
    private manageable(user: User, record: ServerRecord): boolean { return user.role==='admin' || user.role==='operator' && record.ownerId===user.id; }
    private usable(user:User,record:ServerRecord):boolean { return this.manageable(user,record) || user.role==='operator' && !!record.developerIds?.includes(user.id) || this.inheritsServer(user,record); }
    private record(user: User, serverId: string, manage=false): ServerRecord {
        const actor=this.actor(user), record=this.records().find(s=>s.id===serverId);
        assert(record && this.visible(actor,record),404,'SERVER_NOT_FOUND','Server non trovato.');
        if(manage) assert(this.manageable(actor,record),403,'SERVER_OWNER','Modifica riservata al proprietario del server.');
        return record;
    }
    private view(user: User, record: ServerRecord, verified?: ReadonlyMap<string,string | null>,
        folders?: (target: ExecutionTarget) => ReadonlySet<string>, projects?: Project[]): WorkbenchServer {
        const target=this.config.targets.find(t=>t.id===record.targetId);
        const key = machineKey(record,target,verified);
        if (!this.visible(user,record)) {
            return {id:record.id,machineKey:key,label:record.label,kind:record.kind,source:record.source,state:record.state,version:record.version,
                memberIds:[],diagnostics:[],canBrowse:false,canBind:false,canManage:false};
        }
        const defaultPath = defaultDirectory(record,target);
        let restricted = false;
        if (folders && target && defaultPath && record.state !== 'archived') {
            try {
                const hidden = folders(target);
                restricted = folderHidden(hidden,hidden.size && target.kind === 'local' ? canonicalProjectPath(defaultPath) : defaultPath);
            }
            catch (error) {
                // Topology checks still run on each file operation. An unobservable alias must not hide chat history.
                if (!(error instanceof AppError) || error.code !== 'TOPOLOGY_UNVERIFIED') throw error;
            }
        }
        const {rootFileGrant,...publicRecord} = record;
        const showRootShare = user.role==='admin' && target && record.state!=='archived' &&
            (rootFileGrant || legacyRootProjects(projects ?? this.store.all<Project>('project'),target.id,this.root(record,target).workspace).length);
        return {...publicRecord,...(showRootShare ? {rootFilesShared:!!rootFileGrant} : {}),machineKey:key,...(target?.kind==='ssh' && {sshAlias:target.sshHost}),defaultPath,...(restricted && {rootAccess:'restricted'}),canManage:this.manageable(user,record),canBrowse:!!target && record.state!=='archived',canBind:!!target && record.state!=='archived' && this.usable(user,record),
            ...(user.role==='admin' && target && this.provisioner.canUpdate(record) && {canUpdateRunner:true}),
            diagnostics:target || !record.targetId ? record.diagnostics : [...record.diagnostics,'Target non più configurato nel coordinator.']};
    }
    private verifiedMachineKeys(records: ServerRecord[]): ReadonlyMap<string,string | null> {
        const verified=new Map<string,string | null>();
        for (const record of records) {
            const observed=observedMachineKey(record);
            if (!observed || record.state==='archived') continue;
            const configured=configuredMachineKey(this.config.targets.find(t=>t.id===record.targetId),record);
            // A conflicting attestation keeps unverified registrations separate.
            verified.set(configured,verified.has(configured) && verified.get(configured)!==observed ? null : observed);
        }
        return verified;
    }

    publicNodeNames(nodes: readonly { id: string; label: string }[]): Record<string, string> {
        const records = this.records().filter(record => !record.ownerId && record.source === 'configured' &&
            !!record.targetId && record.id === 'configured:' + record.targetId && record.state !== 'archived');
        const verified = this.verifiedMachineKeys(records);
        const registrations = records.map(record => {
            const target = this.config.targets.find(item => item.id === record.targetId);
            return {...record, machineKey:machineKey(record,target,verified), defaultPath:defaultDirectory(record,target),
                sshAlias:undefined, hostname:undefined, canBrowse:!!target, canBind:false, canManage:false};
        });
        const names = serverNames({nodes, targets:this.config.targets, registeredServers:registrations},'it');
        return Object.fromEntries(nodes.flatMap(node => {
            const label = names.registeredNode(node.id);
            return label ? [[node.id,label]] : [];
        }));
    }

    list(user: User, includeRootAccess = true): WorkbenchServersView {
        const actor=this.actor(user);
        const records=this.records().filter(s=>s.state!=='archived' || this.manageable(actor,s));
        const verified=this.verifiedMachineKeys(records);
        const folders = includeRootAccess ? privateFolderIndex(this.store,this.config,actor) : undefined;
        const projects = actor.role==='admin' ? this.store.all<Project>('project') : undefined;
        return {servers:records.map(s=>this.view(actor,s,verified,folders,projects)),canManage:['admin','operator'].includes(actor.role),sshSource:'coordinator'};
    }
    /** Legacy editor projects store the originating PC only in the owner's mount. */
    editorArchiveDevices(user: User, projects: readonly Project[]): Record<string,string> {
        const devices: Record<string,string> = Object.create(null);
        for (const project of projects) {
            const folder = project.editorFolder;
            if (project.ownerId !== user.id || project.serverId || project.targetId || !folder || folder.deviceRoot || folder.device) continue;
            const mount = this.store.get<EditorMount & {projectId:string;ownerId:string}>('editor-mount','editor-mount:'+project.id);
            if (mount && !mount.deviceRoot && mount.ownerId === user.id && mount.projectId === project.id &&
                mount.host === folder.host && mount.path === folder.path && typeof mount.device === 'string' &&
                /^[a-f0-9]{64}$/u.test(mount.device)) devices[project.id] = mount.device;
        }
        return devices;
    }
    conversationProjects(user: User, serverId: string, device?: string, archived = false): string[] {
        const actor = this.actor(user), registrations = this.list(actor,false).servers;
        const servers = registrations.filter(server => server.canBrowse);
        const desktop = serverId === 'desktop';
        const selected = servers.find(server => server.id === serverId);
        if (!desktop) assert(selected,404,'SERVER_NOT_FOUND','Server non disponibile.');
        if (desktop) assert(device,400,'DEVICE','Indica il dispositivo di VS Code.');
        const group = selected ? servers.filter(server => server.machineKey === selected.machineKey) : [];
        const projects = this.store.all<Project>('project');
        const devices = desktop && archived ? this.editorArchiveDevices(actor,projects) : undefined;
        return projects.filter(project => {
            const transcriptOnly = !!project.serverConversationHome && !!project.serverId && servers.some(server => server.id === project.serverId);
            if (!canSeeProject(actor,project) && !transcriptOnly) return false;
            if (archived) {
                const origin = archivedProjectServer(project,registrations,desktop ? device : undefined,devices?.[project.id]);
                return desktop ? origin === 'desktop' : group.some(server => server.id === origin);
            }
            if (desktop) return !project.serverId && !project.targetId && !!project.editorFolder?.deviceRoot && project.editorFolder.device === device;
            return group.some(server => project.serverId ? project.serverId === server.id :
                !!project.targetId && project.targetId === server.targetId);
        }).map(project => project.id);
    }
    /** Configured server sharing is a coordinator policy. A project grant
     * authorizes its own folder without authorizing new server bindings. */
    canUseTarget(user:User,targetId:string|undefined):boolean {
        if(!targetId)return true;
        const provisioned=this.provisioned(targetId);
        if(!provisioned&&!this.config.requireConfiguredTargetGrants&&!this.config.workspaceTeamUserIds)return true;
        if(user.id==='guest')return false;
        const actor=this.actor(user);if(actor.role==='admin')return true;
        return this.records().some(record=>record.targetId===targetId&&(provisioned||record.id==='configured:'+targetId)&&record.state!=='archived'&&this.usable(actor,record));
    }
    assertCanUseTarget(user:User,targetId:string|undefined):void {assert(this.canUseTarget(user,targetId),403,'SERVER_USE','Questo server privato richiede una delega developer per assegnare nuovi progetti.');}
    canBrowseTarget(user:User,targetId:string):boolean {
        if(this.canUseTarget(user,targetId))return true;
        if(user.id==='guest')return false;
        const actor=this.actor(user);
        return this.records().some(record=>record.targetId===targetId&&record.state!=='archived'&&this.visible(actor,record))||this.store.all<Project>('project').some(p=>!p.serverConversationHome&&p.targetId===targetId&&(p.ownerId===actor.id||p.memberIds.includes(actor.id)));
    }
    canBrowseNode(user:User,nodeId:string):boolean {
        const privateNode=this.store.all<{id:string;node:{id:string};nodeCreated?:boolean}>('workbench-target').some(record=>record.node.id===nodeId&&record.nodeCreated===true);
        return !privateNode||this.config.targets.some(target=>target.nodeId===nodeId&&this.canBrowseTarget(user,target.id));
    }
    private target(record: ServerRecord): ExecutionTarget {
        assert(record.state!=='archived',409,'SERVER_ARCHIVED','Server archiviato: ripristinalo prima di usarlo.');
        const target=this.config.targets.find(t=>t.id===record.targetId);
        assert(target,409,'SERVER_PENDING','Configura SSH e installa il runner sul server, poi associa un target registrato. Le chiavi del PC non sono automaticamente disponibili al coordinator.');
        return target;
    }
    private root(record: ServerRecord, target: ExecutionTarget): {absolute:string;workspace:string} {
        const base=record.observation?.rootPath || target.workspaceRoot, absolute=record.rootPath || base;
        return {absolute,workspace:relative(base,absolute)};
    }
    private assertVisibleFolder(user: User, target: ExecutionTarget, directory: string, includeChildren = false, registration?: ServerRecord): void {
        const hidden = privateProjectFolders(this.store, this.config, this.actor(user), target);
        const requested = hidden.size && target.kind === 'local' ? canonicalProjectPath(directory) : directory;
        if (folderHidden(hidden,requested)) {
            const advertised = registration && [this.root(registration,target).absolute,defaultDirectory(registration,target)];
            if (advertised?.includes(directory))
                throw new AppError(403,'SERVER_ROOT_ACCESS','Non hai accesso ai file di questa radice. Puoi consultare le conversazioni disponibili o scegliere un’altra radice autorizzata.');
            throw new AppError(404,'PATH_NOT_FOUND','La cartella o il file non esiste su questo server.');
        }
        if (includeChildren) assert(![...hidden].some(root => includesFolder(requested,root)),409,'WORKSPACE_OVERLAP',
            'La cartella comprende aree private con accessi diversi. Scegli una sottocartella disgiunta del server.');
    }
    filterPrivateEntries<T extends DirectoryListing | WorkbenchScan>(user: User, target: ExecutionTarget, result: T, view?: 'explorer'): T {
        const actor = this.actor(user);
        const hidden = privateProjectFolders(this.store, this.config, actor, target);
        return {...result,entries:result.entries.filter(entry=>
            !folderHidden(hidden,entry.path) && (entry.restriction ? view === 'explorer' :
                entry.browseOnly ? view === 'explorer' && actor.role==='admin' : !workbenchProtectedPath(entry.path)))};
    }
    // A view selects the surface, never the role. Re-check the account before
    // dispatch and again before returning the result, including after SSH waits.
    private explorerAccess(user: User, view: 'explorer'|undefined, authorize:()=>void) {
        const adminBrowse = view==='explorer' && this.actor(user).role==='admin' ? true as const : undefined;
        const check = () => {
            authorize();
            if (adminBrowse) assert(this.actor(user).role==='admin',403,'EXPLORER_ROLE','Accesso alla cartella cambiato. Aggiorna Esplora file.');
        };
        return {adminBrowse,check};
    }
    inspectConversationTool(user: User, project: Project, name: string, args: Record<string,unknown> | undefined, result?: ExecutionResult): void {
        if (!project.serverConversationHome || !project.serverId) return;
        const record = this.record(user,project.serverId), target = this.target(record);
        const root = path.posix.resolve(record.observation?.rootPath ?? target.workspaceRoot,project.workspace ?? '.');
        assert(['list_files','read_file','inspect_file','search_files','find_files'].includes(name),403,'SERVER_READ','Strumento non disponibile per questa lettura.');
        const supplied = (name === 'read_file' || name === 'inspect_file' ? args?.path : args?.directory ?? '.');
        assert(typeof supplied === 'string' && !supplied.split(/[\\/]/u).includes('..'),400,'WORKSPACE_PATH',
            'Percorso non valido. Ogni ricerca parte dalla cartella della chat ("."). Non puoi risalire con "..".');
        const directory = path.posix.resolve(root,supplied);
        relative(root,directory);
        this.assertDestination(user,project.serverId,project.targetId,directory,name === 'search_files');
        if (!result?.ok || name !== 'list_files' && name !== 'find_files') return;
        const observed = this.filterPrivateEntries(user,target,result.data as DirectoryListing | WorkbenchScan);
        const listing = 'path' in observed ? observed : undefined;
        const scan = 'truncated' in observed ? observed : undefined;
        assert(name === 'list_files' ? listing?.path === directory && listing.rootPath === root : scan?.rootPath === directory,
            409,'WORKSPACE_CHANGED','La lettura restituita riguarda una directory diversa da quella richiesta.');
        const entries = observed.entries.map(entry => {
            assert(includesFolder(directory,entry.path) && entry.path !== directory && entry.name === path.posix.basename(entry.path) &&
                (!listing || path.posix.dirname(entry.path) === directory) && (entry.kind === 'file' || entry.kind === 'directory'),
                409,'WORKSPACE_CHANGED','Una voce restituita non corrisponde alla directory richiesta.');
            return {name:entry.name, path:relative(root,entry.path), kind:entry.kind,
                ...(listing && entry.kind==='file' && Number.isSafeInteger(entry.size) && entry.size!>=0 &&
                    entry.modifiedAt && Number.isFinite(Date.parse(entry.modifiedAt)) &&
                    {size:entry.size,modifiedAt:new Date(entry.modifiedAt).toISOString()})};
        });
        const projection: WorkspaceFileObservation = {
            kind:name, serverId:record.id, targetId:target.id, workspacePath:root, directory:relative(root,directory), entries,
            complete:listing ? !args?.cursor && !listing.nextCursor && !listing.omitted : scan?.coverageVerified === true && !scan.truncated,
            ...(listing?.nextCursor && {nextCursor:listing.nextCursor}),
            ...(listing && {omitted:listing.omitted}),
            ...(scan && typeof args?.query === 'string' && {query:args.query.trim()})
        };
        result.data = projection;
        result.output = JSON.stringify(projection);
    }
    assertObservationVisible(user: User, project: Project, observation: WorkspaceFileObservation): void {
        assert(project.serverConversationHome && project.serverId === observation.serverId && project.targetId === observation.targetId,
            409,'WORKSPACE_CHANGED','La destinazione della conversazione è cambiata.');
        const record = this.record(user,observation.serverId), target = this.target(record);
        const root = path.posix.resolve(record.observation?.rootPath ?? target.workspaceRoot,project.workspace ?? '.');
        assert(root === observation.workspacePath,409,'WORKSPACE_CHANGED','La cartella della conversazione è cambiata.');
        const directory = path.posix.resolve(root,observation.directory);
        relative(root,directory);
        this.assertDestination(user,record.id,target.id,directory,false);
        const hidden = privateProjectFolders(this.store,this.config,this.actor(user),target);
        assert(observation.entries.every(entry => {
            const fullPath = path.posix.resolve(root,entry.path);
            return includesFolder(directory,fullPath) && !workbenchProtectedPath(fullPath) && !folderHidden(hidden,fullPath);
        }),403,'SERVER_READ','La visibilità dei file è cambiata. Ripeti la consultazione.');
    }
    private async run<T>(target:ExecutionTarget, workspace:string, operation:Operation, readable:()=>void, signal?:AbortSignal):Promise<T> {
        readable();
        let result;
        try { result=await execute({target,workspace,operation,signal:signal || AbortSignal.timeout(30000),approve:async()=>false,assertReadable:readable}); }
        catch (error) {
            readable();
            if (operation.kind === 'read-output' && error instanceof Error && error.message.includes('Expected a regular file'))
                throw new AppError(413,'IMAGE_LIMIT','Scegli un file fino a 8 MiB senza collegamenti fisici.');
            if (error instanceof AppError || target.kind !== 'ssh') throw error;
            // SSH serializes the error code but loses the AppError prototype.
            // Restore known read outcomes without forwarding raw runner text.
            // An inaccessible path must never be treated as a missing one.
            if (operation.kind === 'inspect-file' || operation.kind === 'inspect-workbench-entry' ||
                operation.kind === 'browse-directory' || operation.kind === 'scan-workbench') {
                const code = (error as NodeJS.ErrnoException)?.code;
                switch (code) {
                    case 'PATH_NOT_FOUND': throw new AppError(404,code,'La cartella o il file non esiste su questo server.');
                    case 'PATH_BOUNDARY':
                    case 'PROTECTED_PATH':
                    case 'RUNNER_STATE_PROTECTED': throw new AppError(403,code,'Percorso non accessibile in questa cartella.');
                    case 'FILE_ENCODING': throw new AppError(415,code,'L’anteprima richiede un file di testo UTF-8.');
                    case 'FILE_LIMIT': throw new AppError(413,code,'L’anteprima supporta file regolari fino a 500 KB, senza hard link.');
                    case 'DIRECTORY': throw new AppError(400,code,'Seleziona una directory reale.');
                    case 'DIRECTORY_CHANGED': throw new AppError(409,code,'La cartella è cambiata. Aggiorna la vista.');
                    case 'DIRECTORY_LARGE': throw new AppError(413,code,'Directory con oltre 20.000 elementi: scegli una sottocartella.');
                }
            }
            if ('adminBrowse' in operation && operation.adminBrowse && error instanceof Error && error.message.includes('Runner capabilities'))
                throw new AppError(409,'RUNNER_EXPLORER_REQUIRED','Aggiorna il runner del server per esplorare questa cartella come amministratore.');
            if (operation.kind === 'scan-workbench' && error instanceof Error && error.message.includes('Runner capabilities')) {
                throw new AppError(409,'RUNNER_SCAN_REQUIRED','Aggiorna il runner per cercare file e repository su questo server.');
            }
            throw new AppError(502,'SERVER_UNREACHABLE','Server SSH non raggiungibile o runner non disponibile. Verifica il collegamento in Server remoti e riprova.');
        }
        readable(); assert(result.ok,502,'SERVER_READ','Il server non ha completato la lettura. Controlla SSH, runner e root autorizzata.');
        return result.data as T;
    }
    async create(user:User,input:Record<string,unknown>):Promise<WorkbenchServer> {
        const actor=this.actor(user); operator(actor);
        assert(this.store.all<ServerRecord>(serverKind).filter(s=>s.ownerId===actor.id).length<100,413,'SERVER_LIMIT','Limite di 100 server personali raggiunto.');
        const record:ServerRecord={id:id('srv'),label:str(input.label,'Nome server',120),ownerId:actor.id,memberIds:[],kind:'ssh',source:'manual',state:'pending',version:1,diagnostics:[]};
        await this.apply(actor,record,input); this.store.put(serverKind,record); return this.view(actor,record);
    }
    private async apply(user:User,record:ServerRecord,input:Record<string,unknown>):Promise<void> {
        const allowed=new Set(['label','ownerId','memberIds','developerIds','targetId','rootPath','sshAlias','expectedVersion','archived','shareRootFiles']);
        assert(Object.keys(input).every(k=>allowed.has(k)),400,'SERVER_INPUT','Campo server non riconosciuto. Host, comandi e chiavi non vengono importati dal browser.');
        if(input.label!==undefined) record.label=str(input.label,'Nome server',120);
        if(input.ownerId!==undefined) { assert(user.role==='admin',403,'ADMIN_REQUIRED','Solo un amministratore assegna il proprietario.'); record.ownerId=this.store.require<User>('user',str(input.ownerId,'Utente')).id; }
        if(input.memberIds!==undefined) { record.memberIds=textList(input.memberIds); for(const member of record.memberIds) this.store.require<User>('user',member); }
        if(input.developerIds!==undefined) { record.developerIds=textList(input.developerIds); for(const member of record.developerIds) this.store.require<User>('user',member); }
        if(input.sshAlias!==undefined) {
            const alias=str(input.sshAlias,'Alias SSH',250);
            assert(/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$/u.test(alias),400,'SSH_ALIAS','Alias SSH non valido.');
            const destination = this.config.targets.find(target=>target.id===(input.targetId ?? record.targetId));
            assert(!destination || destination.kind==='ssh' && destination.sshHost===alias,409,'SSH_ALIAS','L’alias deve corrispondere al target SSH selezionato.');
            record.sshAlias=alias;
        }
        const changingTarget=input.targetId!==undefined && input.targetId!==record.targetId || input.rootPath!==undefined && input.rootPath!==record.rootPath;
        if(changingTarget) {
            assert(user.role==='admin',403,'ADMIN_REQUIRED','Un amministratore deve concedere target e root del server.');
            const target=this.config.targets.find(t=>t.id===input.targetId || input.targetId===undefined && t.id===record.targetId);
            assert(target && target.kind !== 'editor',400,'TARGET','Seleziona un target registrato nel coordinator.');
            const desired=input.rootPath===undefined ? target.workspaceRoot : str(input.rootPath,'Root',4096);
            const attestation=await this.run<ServerAttestation>(target,relative(target.workspaceRoot,desired),{kind:'attest-workspace'},()=>{
                assert(this.actor(user).role==='admin',403,'ADMIN_REQUIRED','Autorizzazione amministrativa ritirata.');
            });
            record.targetId=target.id; record.kind=target.kind; record.sshAlias=target.sshHost;
            delete record.rootFileGrant;
            record.rootPath=attestation.path; record.observation=attestation; record.state='verified'; record.diagnostics=[];
        }
        if(input.archived!==undefined) { assert(typeof input.archived==='boolean',400,'SERVER_INPUT','archived deve essere booleano.'); record.state=input.archived?'archived':record.targetId?'configured':'pending'; }
        if (record.state==='archived') delete record.rootFileGrant;
        if (record.rootFileGrant) {
            const current = new Set([record.ownerId, ...record.memberIds, ...(record.developerIds ?? []), record.rootFileGrant.approvedBy]);
            record.rootFileGrant.userIds = record.rootFileGrant.userIds.filter(id=>current.has(id));
        }
        if (input.shareRootFiles !== undefined) {
            assert(user.role==='admin',403,'ADMIN_REQUIRED','Solo un amministratore può condividere i file della radice registrata.');
            assert(typeof input.shareRootFiles==='boolean',400,'SERVER_INPUT','Indica se condividere i file della radice.');
            if (input.shareRootFiles) await this.shareRootFiles(user,record);
            else delete record.rootFileGrant;
        }
        if(!record.targetId) record.diagnostics=['Alias personale salvato. Il coordinator deve disporre dell’alias SSH, dell’host verificato e del runner con una root autorizzata. Associa il target da Gestione server.'];
    }
    private async shareRootFiles(user: User, record: ServerRecord): Promise<void> {
        const target = this.target(record), scope = this.root(record,target);
        const proof = await this.run<ServerAttestation>(target,scope.workspace,{kind:'attest-workspace'},()=>{
            assert(this.actor(user).role==='admin',403,'ADMIN_REQUIRED','Autorizzazione amministrativa ritirata.');
        });
        this.checkAttestation(record,target,scope.workspace,proof);
        assert(proof.path===scope.absolute && !!proof.directoryIdentity,409,'WORKSPACE_CHANGED','La radice registrata è cambiata.');
        const projects = legacyRootProjects(this.store.all<Project>('project'),target.id,scope.workspace);
        assert(projects.length,409,'SERVER_ROOT_ACCESS','Nessun vincolo precedente sui file della radice registrata.');
        record.rootPath=proof.path; record.observation=proof; record.state='verified';
        record.rootFileGrant = {targetId:target.id, workspaceRoot:target.workspaceRoot, path:proof.path, workspace:scope.workspace,
            machineIdentity:proof.machineIdentity, directoryIdentity:proof.directoryIdentity, projectIds:projects.map(p=>p.id), approvedBy:user.id,
            userIds:[...new Set([user.id,...(record.ownerId ? [record.ownerId] : []),...record.memberIds,...(record.developerIds ?? [])])]};
    }
    /** A personal server context keeps its last visible label even after the
     * registration disappears from the catalogue. Never copy a replacement
     * machine's label, filesystem details or credentials into old history. */
    private saveRegistration(previous: ServerRecord, next: ServerRecord): void {
        this.store.transaction(() => {
            this.store.put(serverKind,next);
            if (previous.state === 'archived') return;
            for (const project of this.store.all<Project>('project')) {
                if (!project.serverConversationHome || project.serverId !== previous.id || project.targetId !== previous.targetId) continue;
                const owner = this.store.get<User>('user',project.ownerId);
                if (!owner || !this.visible(owner,previous)) continue;
                const name = next.state !== 'archived' && next.targetId === previous.targetId && this.visible(owner,next)
                    ? next.label : previous.label;
                if (project.name !== name) this.store.put('project',{...project,name});
            }
        });
    }
    async update(user:User,serverId:string,input:Record<string,unknown>):Promise<WorkbenchServer> {
        const original=this.record(user,serverId,true), record=structuredClone(original);
        assert(input.expectedVersion===original.version,409,'SERVER_CHANGED','Il server è cambiato: aggiorna prima di salvarlo.');
        await this.apply(this.actor(user),record,input);
        const current=this.record(user,serverId,true);
        if(input.shareRootFiles!==undefined) assert(this.actor(user).role==='admin',403,'ADMIN_REQUIRED','Autorizzazione amministrativa ritirata.');
        assert(current.version===original.version,409,'SERVER_CHANGED','Il server è cambiato durante la verifica.');
        record.version++; this.saveRegistration(current,record); return this.view(this.actor(user),record);
    }
    archive(user:User,serverId:string,expectedVersion:unknown):WorkbenchServer {
        const previous=this.record(user,serverId,true), record=structuredClone(previous);
        assert(expectedVersion===record.version,409,'SERVER_CHANGED','Il server è cambiato: aggiorna prima di archiviarlo.');
        record.state='archived';delete record.rootFileGrant;record.version++;this.saveRegistration(previous,record);return this.view(this.actor(user),record);
    }
    private registeredCoordinatorAliases(user: User): Set<string> {
        assert(this.actor(user).role==='admin',403,'ADMIN_REQUIRED','Gestione degli alias del coordinator riservata all’amministratore.');
        return new Set(this.records().filter(record => record.targetId || record.ownerId === user.id && record.source === 'ssh-import')
            .flatMap(record => record.sshAlias ? [record.sshAlias.toLowerCase()] : []));
    }
    async coordinatorAliases(user: User) {
        const preview = await this.provisioner.aliases(user);
        const registered = this.registeredCoordinatorAliases(user);
        return {...preview, aliases:preview.aliases.map(alias => ({...alias,registered:registered.has(alias.alias.toLowerCase())}))};
    }
    import(user:User,input:Record<string,unknown>,registered?:ReadonlySet<string>):WorkbenchServersView {
        const actor=this.actor(user);operator(actor); const preview=previewSshImport(input.text), selected=textList(input.aliases,256);
        assert(selected.length && selected.every(a=>preview.aliases.some(p=>p.alias===a)),400,'SSH_IMPORT','Seleziona alias presenti nell’anteprima.');
        this.store.transaction(()=>{
            const owned=this.store.all<ServerRecord>(serverKind).filter(s=>s.ownerId===actor.id),existing=new Set(owned.filter(s=>s.source==='ssh-import').map(s=>s.sshAlias));
            const additions = selected.filter(alias => !existing.has(alias) && !registered?.has(alias.toLowerCase()));
            assert(owned.length+additions.length<=100,413,'SERVER_LIMIT','Limite di 100 server personali raggiunto.');
            for(const alias of preview.aliases.filter(p=>additions.includes(p.alias))) {
                const previous=this.store.all<ServerRecord>(serverKind).find(s=>s.ownerId===actor.id && s.source==='ssh-import' && s.sshAlias===alias.alias);
                if(previous) continue;
                const target=actor.role==='admin'?this.config.targets.find(t=>t.kind==='ssh' && t.sshHost===alias.alias):undefined;
                this.store.put<ServerRecord>(serverKind,{id:id('srv'),label:alias.alias,ownerId:actor.id,memberIds:[],source:'ssh-import',kind:'ssh',sshAlias:alias.alias,
                    hostname:alias.hostname,username:alias.username,port:alias.port,targetId:target?.id,rootPath:target?.workspaceRoot,state:target?'configured':'pending',version:1,
                    diagnostics:[...preview.diagnostics,...alias.diagnostics,...(target?[]:['Configura questo alias sul coordinator con host verificato e runner installato; poi associa il target registrato. Nessuna chiave privata è stata importata.'])]});
            }
        });return this.list(actor);
    }
    async importCoordinator(user:User,aliases:unknown):Promise<WorkbenchServersView> {
        assert(this.actor(user).role==='admin',403,'ADMIN_REQUIRED','Import del coordinator riservato all’amministratore.');
        const text=await this.provisioner.source();
        return this.import(user,{text,aliases},this.registeredCoordinatorAliases(user));
    }
    async provisionPreview(user:User,serverId:string,rootPath?:string,signal?:AbortSignal) {
        const record=this.record(user,serverId,true);assert(record.kind==='ssh'&&record.state!=='archived',409,'SERVER_STATE','Seleziona un server SSH attivo.');
        return this.provisioner.preview(user,record,rootPath,signal);
    }
    async provision(user:User,serverId:string,previewId:string,signal?:AbortSignal):Promise<WorkbenchServer> {
        const original=this.record(user,serverId,true);assert(original.state!=='archived',409,'SERVER_ARCHIVED','Ripristina il server prima della preparazione.');
        const check=()=>{const current=this.record(user,serverId,true);assert(current.version===original.version&&current.state!=='archived',409,'SERVER_CHANGED','Il server è cambiato durante la preparazione.');};
        const target=await this.provisioner.install(user,original,previewId,signal,check);check();
        if(original.targetId===target.id)return this.view(this.actor(user),original);
        const updated={...original,targetId:target.id,rootPath:target.workspaceRoot,kind:'ssh' as const,state:'configured' as const,version:original.version+1,diagnostics:[]};
        delete updated.observation;delete updated.rootFileGrant;this.store.put(serverKind,updated);return this.view(this.actor(user),updated);
    }
    async verify(user:User,serverId:string,proposed?:string,signal?:AbortSignal):Promise<ServerAttestation> {
        const record=this.record(user,serverId),target=this.target(record),scope=this.root(record,target);
        const selected=proposed||scope.absolute; relative(scope.absolute,selected);
        const workspace=relative(record.observation?.rootPath||target.workspaceRoot,selected);
        const attestation=await this.run<ServerAttestation>(target,workspace,{kind:'attest-workspace'},()=>{
            const current=this.record(user,serverId); this.assertVisibleFolder(user,target,selected,false,current);
        },signal);
        const current=this.record(user,serverId);
        assert(current.version===record.version && this.target(current)===target,409,'SERVER_CHANGED','Configurazione server cambiata durante la verifica.');
        this.checkAttestation(current,target,workspace,attestation);
        if(!proposed || selected===scope.absolute) this.store.put(serverKind,{...current,rootPath:attestation.path,observation:attestation,state:'verified'});
        return attestation;
    }
    private checkAttestation(current: ServerRecord, target: ExecutionTarget, workspace: string, attestation: ServerAttestation): void {
        assert(attestation?.schema==='yed1z.workspace.v1' && attestation.targetId===target.id &&
            /^machine-sha256:[a-f0-9]{64}$/u.test(attestation.machineIdentity) &&
            attestation.relativePath===workspace && path.posix.isAbsolute(attestation.rootPath) &&
            attestation.path===path.posix.resolve(attestation.rootPath,workspace) &&
            (!target.resourceMachineId || !attestation.resourceMachineId || target.resourceMachineId===attestation.resourceMachineId),
            409,'WORKSPACE_CHANGED','Il runner ha risposto per una destinazione diversa da quella selezionata.');
        assert(!current.observation || current.observation.machineIdentity===attestation.machineIdentity &&
            current.observation.rootPath===attestation.rootPath,409,'SERVER_CHANGED','La macchina o la radice registrata è cambiata. Verifica il target in Gestisci server.');
    }
    assertDestination(user: User, serverId: string, targetId: string | undefined, directory?: string, includeChildren = true): void {
        const actor = this.actor(user), record = this.record(actor,serverId), target = this.target(record);
        assert(this.usable(actor,record),403,'SERVER_USE','Serve una delega developer per lavorare su questo server.');
        assert(target.id === targetId,409,'WORKSPACE_CHANGED','La destinazione del server è cambiata.');
        if (directory) {
            relative(this.root(record,target).absolute,directory);
            assert(!workbenchProtectedPath(directory),403,'PROTECTED_PATH','Seleziona una cartella di progetto.');
            this.assertVisibleFolder(actor,target,directory,includeChildren,record);
        }
    }

    assertProjectFiles(user: User, project: Project, write = false): void {
        if (!project.serverId) return;
        const actor = this.actor(user), record = this.record(actor,project.serverId), target = this.target(record);
        assert(!write || this.usable(actor,record),403,'SERVER_USE','Serve una delega developer per modificare i file del server.');
        assert(target.id === project.targetId,409,'WORKSPACE_CHANGED','Il server del progetto è cambiato.');
        const directory = path.posix.resolve(record.observation?.rootPath ?? target.workspaceRoot,project.workspace ?? '.');
        relative(this.root(record,target).absolute,directory);
        assert(!project.serverDirectory || project.serverDirectory.path === directory &&
            (!record.observation || project.serverDirectory.machineIdentity===record.observation.machineIdentity),409,'WORKSPACE_CHANGED','La macchina o la radice del progetto è cambiata.');
        this.assertVisibleFolder(actor,target,directory,true);
    }

    async projectDestination(user: User, serverId: string, proposed?: string, signal?: AbortSignal, includeChildren = true): Promise<ServerAttestation> {
        const record = this.record(user,serverId), target = this.target(record);
        this.assertDestination(user,serverId,target.id,defaultDirectory(record,target),false);
        const root = await this.verify(user,serverId,undefined,signal);
        const base = root.homePath && includesFolder(root.path,root.homePath) ? root.homePath : root.path;
        const directory = proposed ?? base;
        relative(base,directory);
        this.assertDestination(user,serverId,target.id,directory,includeChildren);
        const proof = directory === root.path ? root : await this.verify(user,serverId,directory,signal);
        assert(proof.machineIdentity === root.machineIdentity && proof.path === path.posix.normalize(directory),
            409,'WORKSPACE_CHANGED','La destinazione del server è cambiata durante la verifica.');
        this.assertDestination(user,serverId,target.id,proof.path,includeChildren);
        return proof;
    }

    conversationProject(user: User, project: Project, scope?: ConversationServerScope): Project {
        if (!scope) return project;
        assert((!project.serverId || scope.serverId === project.serverId) && scope.targetId === project.targetId &&
            (!project.serverDirectory || scope.machineIdentity===project.serverDirectory.machineIdentity) &&
            scope.projectWorkspace === (project.workspace ?? '.'),409,'WORKSPACE_CHANGED','Il progetto ha cambiato destinazione. Riseleziona la cartella della chat.');
        const record = this.record(user,scope.serverId), target = this.target(record);
        const root = record.observation?.rootPath ?? target.workspaceRoot;
        assert(scope.workspace === relative(root,scope.path),409,'WORKSPACE_CHANGED','La root del server è cambiata.');
        relative(path.posix.resolve(root,scope.projectWorkspace),scope.path);
        this.assertDestination(user,scope.serverId,project.targetId,scope.path);
        return {...project,workspace:scope.workspace,workspaceIsolation:'shared',verifyRecipeIds:[],deploymentRecipeId:undefined,releaseProfile:undefined};
    }

    async attestConversationScope(user: User, project: Project, scope: ConversationServerScope, signal: AbortSignal): Promise<void> {
        this.conversationProject(user,project,scope);
        const proof = await this.verify(user,scope.serverId,scope.path,signal);
        assert(proof.path === scope.path && proof.directoryIdentity === scope.directoryIdentity && proof.machineIdentity === scope.machineIdentity &&
            proof.relativePath === scope.workspace,409,'WORKSPACE_CHANGED','La cartella della chat è cambiata. Selezionala di nuovo.');
        this.conversationProject(user,this.store.projectFor(this.actor(user),project.id),scope);
    }

    async setConversationScope(user: User, conversationId: string, input: Record<string,unknown>, signal: AbortSignal): Promise<Conversation> {
        assert(Object.keys(input).every(key => ['serverId','path','editor'].includes(key)),400,'WORKSPACE_INPUT','Indica il server e la cartella.');
        const current = () => {
            const actor = this.actor(user); operator(actor);
            const conversation = this.store.own<Conversation>(actor,'conversation',conversationId);
            assert(!this.store.conversationHasOpenRuns(conversation),409,'ACTIVE_RUN','Concludi il turno prima di cambiare cartella.');
            return conversation;
        };
        const before = current(), project = this.store.projectFor(user,before.projectId);
        let scope: ConversationServerScope | undefined;
        if (project.serverConversationHome && project.serverId)
            this.assertDestination(user,project.serverId,project.targetId,project.serverDirectory?.path,false);
        if (input.path === null) assert(input.editor === undefined,400,'WORKSPACE_INPUT','Indica la cartella di VS Code.');
        else {
            const serverId = str(input.serverId,'Server'), directory = str(input.path,'Cartella',4096);
            const record = this.record(user,serverId), target = this.target(record);
            assert(!project.editorFolder && project.targetId === target.id && (!project.serverId || project.serverId === serverId),
                409,'WORKSPACE_CHANGED','Seleziona il server del progetto.');
            const root = record.observation?.rootPath ?? target.workspaceRoot;
            const projectWorkspace = project.workspace ?? '.';
            relative(path.posix.resolve(root,projectWorkspace),directory);
            this.assertDestination(user,serverId,project.targetId,directory);
            const proof = await this.verify(user,serverId,directory,signal);
            checkChatEditorFolder(input.editor,proof);
            scope = {serverId,targetId:target.id,projectWorkspace,workspace:proof.relativePath,path:proof.path,
                machineIdentity:proof.machineIdentity,directoryIdentity:proof.directoryIdentity};
            this.conversationProject(user,this.store.projectFor(user,project.id),scope);
        }
        const latest = current();
        assert(JSON.stringify(latest.serverScope) === JSON.stringify(before.serverScope),409,'WORKSPACE_CHANGED','La cartella della chat è cambiata.');
        if (JSON.stringify(scope)!==JSON.stringify(latest.serverScope)) this.store.revokeChatAccess(latest.id);
        if (scope) latest.serverScope = scope; else delete latest.serverScope;
        latest.updatedAt = now();
        return this.store.put('conversation',latest);
    }
    async tree(user:User,serverId:string,proposed?:string,cursor?:string,signal?:AbortSignal, view?: 'explorer'):Promise<DirectoryListing> {
        const record=this.record(user,serverId),target=this.target(record),scope=this.root(record,target),requested=relative(scope.absolute,proposed||scope.absolute);
        const {adminBrowse,check}=this.explorerAccess(user,view,()=>{
            const current=this.record(user,serverId); assert(current.version===record.version && current.state!=='archived',409,'SERVER_CHANGED','Accesso al server cambiato.');
            this.assertVisibleFolder(user,target,path.posix.resolve(scope.absolute,requested),false,current);
        });
        const data=await this.run<DirectoryListing>(target,scope.workspace,{kind:'browse-directory',path:requested,cursor,view,adminBrowse},check,signal);
        return {...this.filterPrivateEntries(user,target,data,view),serverId};
    }
    terminalTarget(user: User, serverId: string, requestedPath?: string): { serverId: string; label: string; target: ExecutionTarget; cwd: string } {
        const actor = this.actor(user);
        operator(actor);
        const record = this.record(actor, serverId);
        assert(this.usable(actor, record), 403, 'SERVER_USE', 'Serve l’accesso developer per aprire il terminale su questo server.');
        const target = this.target(record);
        assert(target.kind === 'local' || target.kind === 'ssh', 409, 'TERMINAL_UNAVAILABLE', 'Questo server non supporta il terminale interattivo.');
        const scope = this.root(record, target);
        const defaultDir = defaultDirectory(record, target) ?? scope.absolute;
        const cwd = requestedPath ? path.posix.resolve(scope.absolute, relative(scope.absolute, requestedPath)) : defaultDir;
        relative(scope.absolute, cwd);
        assert(!workbenchProtectedPath(cwd), 403, 'PROTECTED_PATH', 'Cartella protetta non consentita per il terminale.');
        this.assertVisibleFolder(actor, target, cwd, false, record);
        return { serverId: record.id, label: record.label, target, cwd };
    }
    async uploadFile(user:User,selection:{serverId:string}|{projectId:string},input:Record<string,unknown>,signal:AbortSignal) {
        operator(this.actor(user));
        const file=parseUpload(input);
        return uploadToWorkspace(this,this.explorerFileDestination(user,selection,file,signal),file);
    }
    /** Upload and recoverable file removal share the same registration,
     * developer grant, private workspace and host checks. */
    explorerFileDestination(user:User,selection:{serverId:string}|{projectId:string},file:{parent:string;name:string},signal:AbortSignal) {
        const actor=this.actor(user);
        operator(actor);
        const project='projectId' in selection ? this.projectOwner(actor,selection.projectId) : undefined;
        const serverId='serverId' in selection ? selection.serverId : project?.serverId;
        const record=serverId ? this.record(actor,serverId) : undefined;
        const target=record ? this.target(record) : this.config.targets.find(t=>t.id===project?.targetId);
        assert(target && (target.kind==='local' || target.kind==='ssh') && !project?.editorFolder,
            409,'WORKSPACE_CHANGED','Select an available server or project folder.');
        const binding=hash(JSON.stringify(target));
        const root=record?.observation?.rootPath ?? target.workspaceRoot;
        const workspace=relative(root,file.parent),destination=path.posix.join(file.parent,file.name);
        const check=()=>{
            const currentActor=this.actor(actor);
            operator(currentActor);
            assert(this.config.targets.find(t=>t.id===target.id)===target && hash(JSON.stringify(target))===binding,
                409,'SERVER_CHANGED','The file destination changed.');
            if (record) {
                const current=this.record(currentActor,record.id);
                assert(current.version===record.version && this.target(current)===target,409,'SERVER_CHANGED','The server changed.');
                this.assertDestination(currentActor,record.id,target.id,destination);
            }
            if (project) {
                const current=this.projectOwner(currentActor,project.id);
                assert(current.targetId===target.id && current.workspace===project.workspace && current.serverId===serverId &&
                    !current.editorFolder && JSON.stringify(current.serverDirectory)===JSON.stringify(project.serverDirectory),
                    409,'WORKSPACE_CHANGED','The project changed.');
                relative(path.posix.resolve(root,current.workspace ?? '.'),file.parent);
                if (!current.serverConversationHome) this.assertProjectFiles(currentActor,current,true);
                else assert(record && current.serverDirectory,409,'WORKSPACE_CHANGED','The conversation folder changed.');
            }
            this.assertVisibleFolder(currentActor,target,destination,true,record);
            return currentActor;
        };
        check();
        const validate=async()=>{
            const current=check(),team=this.config.workspaceTeamUserIds ?? [];
            const audience=project ? this.store.projectFor(current,project.id) : {
                id:'',ownerId:current.id,memberIds:team.filter(key=>key!==current.id && this.store.get<User>('user',key)),
                visibility:team.includes(current.id) ? 'team' as const : undefined
            };
            await assertWorkspaceCompatibility(this.store,this.config,
                {...audience,targetId:target.id,workspace:path.posix.join(workspace,file.name)},current,serverId);
            check();
        };
        const attest=async()=>{
            const proof=record ? await this.verify(actor,record.id,file.parent,signal)
                : await this.run<ServerAttestation>(target,workspace,{kind:'attest-workspace'},check,signal);
            const expected=project?.serverDirectory;
            if (expected && record) {
                const bound=expected.path===file.parent ? proof : await this.verify(actor,record.id,expected.path,signal);
                assert(bound.path===expected.path && bound.directoryIdentity===expected.directoryIdentity &&
                    proof.machineIdentity===expected.machineIdentity && bound.machineIdentity===expected.machineIdentity,
                    409,'WORKSPACE_CHANGED','The project folder changed.');
            }
            return proof;
        };
        return {ownerId:actor.id,projectId:project?.id,serverId,target,workspace,signal,validate,attest};
    }

    createFolder(user: User, serverId: string, input: Record<string, unknown>, signal: AbortSignal) {
        return this.createEntry(user,serverId,input,signal,'folder');
    }
    createFile(user: User, serverId: string, input: Record<string, unknown>, signal: AbortSignal) {
        return this.createEntry(user,serverId,input,signal,'file');
    }
    private async createEntry(user: User, serverId: string, input: Record<string, unknown>, signal: AbortSignal, kind: 'folder' | 'file') {
        const folder = kind === 'folder';
        const allowed = folder ? ['parent','name','projectId','rebind'] : ['parent','name'];
        assert(Object.keys(input).every(key => allowed.includes(key)) &&
            (input.rebind===undefined || input.rebind===true && input.projectId!==undefined),400,'FOLDER_INPUT','Indica la cartella superiore e il nome della nuova voce.');
        assert(validFolderName(input.name) && !workbenchProtectedPath(input.name),400,'FOLDER_NAME','Inserisci un nome valido, senza percorso.');
        const projectId = input.projectId === undefined ? undefined : str(input.projectId,'Progetto');
        const actor = this.actor(user), record = this.record(actor,serverId), target = this.target(record);
        const scope = this.root(record,target), parentPath = path.posix.resolve(scope.absolute,relative(scope.absolute,str(input.parent,'Cartella superiore',4096)));
        const destination = path.posix.join(parentPath,input.name), workspace = relative(record.observation?.rootPath || target.workspaceRoot,destination);
        const check = () => {
            const actorNow = this.actor(user), current = this.record(actorNow,serverId);
            operator(actorNow);
            assert(current.version===record.version && this.target(current)===target,409,'SERVER_CHANGED','Accesso al server cambiato.');
            assert(this.usable(actorNow,current),403,'SERVER_USE','Serve l’accesso developer per creare file e cartelle.');
            if (projectId) {
                const project = this.store.projectFor(actorNow,projectId);
                assert(!project.serverConversationHome || !input.rebind,409,'SERVER_CONTEXT','Seleziona la cartella della conversazione.');
                if (input.rebind || !project.targetId) this.projectOwner(actorNow,projectId);
                else {
                    if (!project.serverId) this.projectOwner(actorNow,projectId);
                    assert(!project.serverId || project.serverId===serverId && project.targetId===target.id,409,'WORKSPACE_CHANGED','Il server del progetto è cambiato.');
                    let projectRoot=current.observation?.rootPath ?? target.workspaceRoot;
                    if (project.targetId!==target.id) {
                        // Older projects persisted a target only. Two aliases can
                        // address its folder when their runners prove the same
                        // machine identity and the same writer lease domain.
                        const observed=current.observation;
                        const bound=observed?.resourceMachineId && this.records().find(item=>item.targetId===project.targetId &&
                            item.observation && item.observation.targetId===project.targetId && item.observation.machineIdentity===observed.machineIdentity &&
                            item.observation.resourceMachineId===observed.resourceMachineId);
                        assert(bound && bound.observation,409,'WORKSPACE_CHANGED','Il server scelto è diverso dal server del progetto.');
                        projectRoot=bound.observation.rootPath;
                    }
                    relative(path.posix.resolve(projectRoot,project.workspace ?? '.'),destination);
                }
            }
            this.assertVisibleFolder(actorNow,target,destination,true);
            assert(!workbenchProtectedPath(destination),403,'PROTECTED_PATH','Scegli una cartella di progetto.');
        };
        check();
        const assertWritable = async () => {
            signal.throwIfAborted(); check();
            const currentActor = this.actor(user);
            const team = this.config.workspaceTeamUserIds ?? [];
            const project = projectId ? this.store.projectFor(currentActor, projectId) : {
                id: '', ownerId: currentActor.id, memberIds: team.filter(id => id !== currentActor.id && this.store.get<User>('user', id)),
                visibility: team.includes(currentActor.id) ? 'team' as const : undefined,
            };
            await assertWorkspaceCompatibility(this.store,this.config,{...project,targetId:target.id,workspace,
                ...(input.rebind && 'serverId' in project && project.serverId ? {serverId} : {})},currentActor,serverId);
            await assertWorkspaceNotQuarantined(target,workspace,this.store.all<Run>('run'),id=>this.config.targets.find(t=>t.id===id),workspaceEffects(this.store));
            check(); signal.throwIfAborted();
        };
        const unlock = await acquireWorkspace(target,workspace,signal);
        try {
            await assertNarrowWorkspace(target,workspace);
            await assertWritable();
            const parent = await this.verify(actor,serverId,parentPath,signal);
            assert(parent.path===parentPath,409,'WORKSPACE_CHANGED','La cartella superiore è cambiata. Aggiorna il selettore.');
            if (projectId && !input.rebind) {
                const expected = this.store.projectFor(this.actor(user),projectId).serverDirectory;
                assert(!expected || expected.machineIdentity===parent.machineIdentity,409,'WORKSPACE_CHANGED','Il runner raggiunge una macchina diversa dal server del progetto.');
            }
            try {
                const result = folder
                    ? await execute({target,workspace,operation:{kind:'prepare',parentIdentity:parent.directoryIdentity},
                        signal,assertWritable,approve:async approval=>approval.kind==='write'})
                    : await execute({target,workspace:path.posix.dirname(workspace),operation:{kind:'write',boundedPath:true,path:path.posix.basename(workspace),content:''},
                        signal,assertWritable,approve:async approval=>{
                            if (approval.kind!=='write') return false;
                            const current=await this.verify(actor,serverId,parentPath,signal);
                            assert(parent.directoryIdentity===current.directoryIdentity && parent.machineIdentity===current.machineIdentity,
                                409,'WORKSPACE_CHANGED','La cartella superiore è cambiata. Aggiorna l’elenco.');
                            return true;
                        }});
                assert(result.ok,409,folder?'FOLDER_CREATE':'FILE_CREATE','Creazione non riuscita. Controlla il percorso e aggiorna l’elenco.');
            } catch (error) {
                if (error instanceof RemoteExecutionUncertainError) {
                    throw new AppError(409,folder?'FOLDER_CREATE_UNCERTAIN':'FILE_CREATE_UNCERTAIN','Il server non ha confermato la creazione. Aggiorna l’elenco prima di riprovare.');
                }
                if (error instanceof Error && error.message.includes('Runner capabilities'))
                    throw new AppError(409,'RUNNER_FOLDER_REQUIRED','Aggiorna il runner per creare file e cartelle su questo server.');
                if (!folder && error instanceof Error && (/EEXIST|existing file requires/u.test(error.message)))
                    throw new AppError(409,'FILE_EXISTS','Esiste già un file con questo nome.');
                throw error;
            }
            await assertWritable();
            return folder ? await this.verify(actor,serverId,destination,signal) : await this.file(actor,serverId,destination,signal);
        } finally { unlock(); }
    }
    private async previewFile(target: ExecutionTarget, workspace: string, requested: string, readable: () => void, signal?: AbortSignal, previewSha256?: string, adminBrowse?:true): Promise<WorkspaceFile> {
        if (workbenchProtectedPath(requested)) {
            assert(adminBrowse && !previewSha256 && adminPreviewAllowed(requested),403,'PROTECTED_PATH','Questo file consente solo la copia del percorso.');
            const file=await this.run<WorkspaceFile>(target,workspace,{kind:'inspect-file',path:requested,adminBrowse},readable,signal);
            assert(file.browseOnly && file.path===path.posix.resolve(target.workspaceRoot,workspace,requested),
                409,'FILE_CHANGED','Il percorso del file è cambiato. Aggiorna la cartella.');
            const verified=explorerImageMime(requested) ? workspaceImage(file.path,decodeOutput(file.content,'base64')) :
                {path:file.path,content:file.content,sha256:hash(file.content),bytes:Buffer.byteLength(file.content)};
            assert(verified.sha256===file.sha256 && verified.bytes===file.bytes,409,'FILE_CHANGED','File incompleto. Aggiorna la cartella.');
            return {...verified,browseOnly:true};
        }
        if (previewSha256 !== undefined)
            assert(previewMime(requested),415,'PREVIEW_FORMAT','Il formato del file non consente l’anteprima.');
        else if (!explorerImageMime(requested))
            return this.run(target,workspace,{kind:'inspect-file',path:requested},readable,signal);
        // The raw transport checks links and size. First apply the runner's additional
        // Explorer exclusions (including its journal) to the exact same path.
        const entry = await this.run<WorkbenchEntryIdentity>(target,workspace,{kind:'inspect-workbench-entry',path:requested},readable,signal);
        assert(entry?.kind === 'file' && entry.name === path.posix.basename(requested) && !entry.restriction,
            409,'FILE_CHANGED','Il file è cambiato. Aggiorna la cartella.');
        const raw = await this.run<{encoding?: string; content?: string; sha256?: string}>(target,workspace,
            {kind:'read-output',path:requested,raw:true},readable,signal);
        assert(raw?.encoding === 'base64' && typeof raw.content === 'string',409,'FILE_CHANGED','Il file non è più disponibile.');
        const bytes = decodeOutput(raw.content,'base64');
        const file = previewSha256 === undefined ? workspaceImage(entry.path,bytes) : workspacePreview(entry.path,bytes,previewSha256);
        assert(file.sha256 === raw.sha256,409,'FILE_CHANGED','File incompleto. Aggiorna la cartella.');
        return file;
    }
    async file(user:User,serverId:string,proposed:string,signal?:AbortSignal,previewSha256?:string,view?:'explorer'):Promise<WorkspaceFile> {
        const record=this.record(user,serverId),target=this.target(record),scope=this.root(record,target);
        const requested=relative(scope.absolute,proposed);
        const {adminBrowse,check}=this.explorerAccess(user,view,()=>{
            const current=this.record(user,serverId); assert(current.version===record.version && current.state!=='archived',409,'SERVER_CHANGED','Accesso al server cambiato.');
            this.assertVisibleFolder(user,target,path.posix.resolve(scope.absolute,requested),false,current);
        });
        return this.previewFile(target,scope.workspace,requested,check,signal,previewSha256,adminBrowse);
    }
    // The runner cursor may contain a private directory name. Hand the UI a
    // short-lived, opaque handle instead and re-authorize every page.
    private readonly repositoryPages = new Map<string,{scope:string;next:string;expires:number}>();
    /** A Git inspection can traverse the entire checkout, unlike listing a single directory. */
    gitDestination(user:User,serverId:string,version:number,requested:string) {
        const actor = this.actor(user);
        operator(actor);
        const record = this.record(actor,serverId), target = this.target(record), scope = this.root(record,target);
        assert(record.version === version,409,'SERVER_CHANGED','Accesso al server cambiato.');
        const directory = path.posix.resolve(scope.absolute,relative(scope.absolute,requested));
        assert(!workbenchProtectedPath(directory),403,'PROTECTED_PATH','Seleziona una cartella visibile.');
        this.assertVisibleFolder(actor,target,directory,true,record);
        return {target,workspace:relative(record.observation?.rootPath ?? target.workspaceRoot,directory)};
    }
    async repositories(user:User,serverId:string,signal:AbortSignal,root?:string,cursor?:string):Promise<WorkbenchScan> {
        const record = this.record(user,serverId), target = this.target(record), scope = this.root(record,target);
        const directory = path.posix.resolve(scope.absolute,relative(scope.absolute,root ?? scope.absolute));
        const workspace = relative(record.observation?.rootPath ?? target.workspaceRoot,directory);
        assert(!workbenchProtectedPath(directory),403,'PROTECTED_PATH','Seleziona una cartella visibile.');
        const key = JSON.stringify([user.id,serverId,record.version,target.id,directory]);
        const pages = this.repositoryPages;
        const previous = cursor ? pages.get(cursor) : undefined;
        assert(!cursor || previous?.scope === key && previous.expires > Date.now(),
            409,'CURSOR','La ricerca Git è scaduta. Aggiorna i repository.');
        const data = await this.run<WorkbenchScan>(target,workspace,{kind:'scan-workbench',repositories:true,cursor:previous?.next},() => {
            const current = this.record(user,serverId);
            assert(current.version===record.version && current.state!=='archived' && this.target(current)===target,
                409,'SERVER_CHANGED','Accesso al server cambiato.');
            this.assertVisibleFolder(user,target,directory,false,current);
        },signal);
        const visible = this.filterPrivateEntries(user,target,data);
        if (cursor) pages.delete(cursor);
        if (data.nextCursor) {
            assert(typeof data.nextCursor === 'string' && data.nextCursor.length <= 4096 && data.nextCursor !== previous?.next,
                409,'CURSOR','La ricerca Git non è avanzata. Aggiorna i repository.');
            for (const [handle,page] of pages) if (page.expires <= Date.now()) pages.delete(handle);
            if (pages.size >= 256) pages.delete(pages.keys().next().value!);
            visible.nextCursor = id('git');
            pages.set(visible.nextCursor,{scope:key,next:data.nextCursor,expires:Date.now()+120_000});
        }
        return visible;
    }
    /** Exact-name lookup is used only after a short chat link misses. Ordinary
     * Explorer queries and agent scans retain their own pagination and filters. */
    private async locate(user:User,target:ExecutionTarget,workspace:string,query:string,check:()=>void,signal:AbortSignal,exact:boolean):Promise<WorkbenchScan> {
        check();
        const parts = locationParts(query,exact), name = parts.at(-1)!;
        const hidden = privateProjectFolders(this.store,this.config,this.actor(user),target);
        const destination = exact ? 'exact' : 'suffix';
        try {
            let result:WorkbenchScan;
            if (target.kind === 'local') {
                const root = await workspaceRoot(target.workspaceRoot,workspace);
                const state = target.runnerStateDirectory;
                const journal = state && await realpath(state).catch(()=>path.resolve(state));
                result = await locateFile(root,query,signal,absolute=>
                    !!journal && includesFolder(journal,absolute) || folderHidden(hidden,absolute),destination);
            } else {
                result = await this.run<WorkbenchScan>(target,workspace,
                    {kind:'scan-workbench',query,view:'explorer',destination},check,signal);
                assert(result.rootPath === path.posix.resolve(target.workspaceRoot,workspace),409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
            }
            check();
            // The grant is for a specific suffix. Never expose a protected
            // ancestor, another project's private tree or an unverified child.
            const privateNow = privateProjectFolders(this.store,this.config,this.actor(user),target);
            const entries = result.entries.filter(entry=>{
                const file=entry.path;
                if (entry.restriction || entry.name!==name || !file.endsWith('/'+query) ||
                    !file.startsWith(result.rootPath.replace(/\/$/,'')+'/') || path.posix.normalize(file)!==file ||
                    folderHidden(privateNow,file)) return false;
                const parent=file.slice(0,-query.length-1);
                return (!exact || parent===result.rootPath) && !workbenchProtectedPath(parent);
            });
            return {rootPath:result.rootPath,entries,truncated:result.truncated,coverageVerified:result.coverageVerified};
        } catch (error) {
            if (!(error instanceof AppError && error.code==='RUNNER_SCAN_REQUIRED') || exact || buildDirectory.test(query)) throw error;
        }
        // Older SSH runners omit Artifacts when scanning by name. Reuse
        // their scoped scans rather than walking directories from the client.
        const scan = async (directory:string,query:string) => this.filterPrivateEntries(user,target,
            await this.run<WorkbenchScan>(target,directory,{kind:'scan-workbench',query,view:'explorer'},check,signal));
        const result = await scan(workspace,name);
        const matches = (entry:WorkbenchScan['entries'][number]) => entry.name === name && entry.path.endsWith('/'+query);
        result.entries = result.entries.filter(matches);
        if (!result.truncated || result.entries.length || target.kind!=='ssh') return result;
        // The runner skips generated artifacts when scanning from the root.
        // Keep this fallback for abbreviated paths like shots/image.png too.
        const first = parts[0]!;
        const anchors = parts.length > 1 && first.length >= 2 && first.length <= 120 && first.toLowerCase() !== 'artifacts'
            ? [first,'artifacts'] : ['artifacts'];
        let remaining = 12;
        for (const anchor of anchors) {
            if (result.entries.length || !remaining) break;
            const folders = await scan(workspace,anchor);
            assert(folders.rootPath===result.rootPath,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
            for (const dir of folders.entries) {
                if (!remaining || result.entries.length>=100) break;
                if (dir.restriction || dir.kind!=='directory' || dir.name.toLowerCase()!==anchor.toLowerCase()) continue;
                // With a known suffix, check just that entry inside the
                // original workspace. Speculative parents can be regular
                // files or deeper than the runner's recursive scan limit.
                const direct = parts.length > 1 && dir.name === first;
                const candidate = direct ? path.posix.join(dir.path,...parts.slice(1)) : dir.path;
                if (folderHidden(hidden,candidate)) continue;
                const nested = relative(result.rootPath,candidate);
                remaining--;
                if (direct) {
                    let entry:WorkbenchEntryIdentity;
                    try {
                        entry = await this.run<WorkbenchEntryIdentity>(target,workspace,
                            {kind:'inspect-workbench-entry',path:nested},check,signal);
                    } catch (error) {
                        // Ignore unrelated missing paths and symlink branches
                        // just as scan does. Never retry a failed transport.
                        if (error instanceof AppError && ['PATH_NOT_FOUND','PATH_BOUNDARY'].includes(error.code)) {
                            check();
                            continue;
                        }
                        throw error;
                    }
                    assert(entry.path===candidate && entry.name===name && !entry.restriction &&
                        (entry.kind==='file' || entry.kind==='directory'),409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
                    result.entries.push({path:candidate,name,kind:entry.kind});
                    continue;
                }
                const page = await scan(path.posix.join(workspace,nested),name);
                assert(page.rootPath===dir.path,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
                result.entries.push(...page.entries.filter(matches).slice(0,100-result.entries.length));
            }
        }
        return this.filterPrivateEntries(user,target,result);
    }
    async findServerFiles(user: User, serverId: string, proposed: string | undefined, query: string, signal: AbortSignal, view?: 'explorer', locate:boolean|'exact'=false): Promise<WorkbenchScan> {
        const record = this.record(user,serverId), target = this.target(record), root = this.root(record,target).absolute;
        const directory = path.posix.resolve(root,relative(root,proposed ?? root));
        const workspace = relative(record.observation?.rootPath ?? target.workspaceRoot,directory);
        const {adminBrowse,check}=this.explorerAccess(user,view,()=>{
            const current = this.record(user,serverId);
            assert(current.version === record.version && this.target(current) === target,409,'SERVER_CHANGED','Accesso al server cambiato.');
            this.assertVisibleFolder(user,target,directory,false,current);
        });
        const protectedRoot=workbenchProtectedPath(directory);
        assert(!protectedRoot || adminBrowse && !locate,403,'PROTECTED_PATH','Seleziona una cartella visibile.');
        if (locate && view) return this.locate(user,target,workspace,query,check,signal,locate==='exact');
        const scanRoot=protectedRoot ? this.root(record,target).workspace : workspace;
        const result = await this.run<WorkbenchScan>(target,scanRoot,{kind:'scan-workbench',query,view,adminBrowse,
            ...(protectedRoot && {path:relative(root,directory)})},check,signal);
        return this.filterPrivateEntries(user,target,result,view);
    }
    private async checkConversationHome(user: User, project: Project, signal?: AbortSignal): Promise<void> {
        const {serverId,serverDirectory} = project;
        assert(serverId && serverDirectory,409,'WORKSPACE_CHANGED','La destinazione della conversazione non è più disponibile.');
        this.assertDestination(user,serverId,project.targetId,serverDirectory.path,false);
        const proof = await this.verify(user,serverId,serverDirectory.path,signal);
        assert(proof.targetId === project.targetId && proof.path === serverDirectory.path && proof.relativePath === project.workspace &&
            proof.machineIdentity === serverDirectory.machineIdentity && proof.directoryIdentity === serverDirectory.directoryIdentity,
            409,'WORKSPACE_CHANGED','La cartella del server è cambiata. Apri una nuova conversazione sulla radice attuale.');
        this.assertDestination(user,serverId,project.targetId,serverDirectory.path,false);
    }
    async findFiles(user:User,projectId:string,query:string,signal:AbortSignal, view?: 'explorer',locate:boolean|'exact'=false):Promise<WorkbenchScan> {
        const project = this.store.projectFor(this.actor(user),projectId);
        const target = this.config.targets.find(t => t.id===project.targetId);
        assert(target,409,'WORKSPACE_MISSING','Associa una cartella al progetto.');
        if (project.serverConversationHome && project.serverId && project.serverDirectory) {
            await this.checkConversationHome(user,project,signal);
            const result = await this.findServerFiles(user,project.serverId,project.serverDirectory.path,query,signal,view,locate);
            await this.checkConversationHome(user,project,signal);
            return result;
        }
        const check = () => {
            const current=this.store.projectFor(this.actor(user),projectId);
            this.assertProjectFiles(user,current);
            assert(current.targetId===project.targetId && current.workspace===project.workspace,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
        };
        const workspace = project.workspace || '.';
        if (locate && view) return this.locate(user,target,workspace,query,check,signal,locate==='exact');
        const access=this.explorerAccess(user,view,check);
        return this.run(target,workspace,{kind:'scan-workbench',query,view,adminBrowse:access.adminBrowse},access.check,signal);
    }
    async projectFiles(user:User,projectId:string,relativePath:string|undefined,cursor?:string,file=false,signal?:AbortSignal, view?: 'explorer',previewSha256?:string):Promise<DirectoryListing|WorkspaceFile> {
        const project=this.store.projectFor(this.actor(user),projectId),target=this.config.targets.find(t=>t.id===project.targetId);
        assert(target,409,'WORKSPACE_MISSING','Associa una cartella verificata al progetto.');
        if (project.serverConversationHome && project.serverId && project.serverDirectory) {
            const directory = path.posix.resolve(project.serverDirectory.path,relativePath || '.');
            relative(project.serverDirectory.path,directory);
            await this.checkConversationHome(user,project,signal);
            const result = file ? await this.file(user,project.serverId,directory,signal,previewSha256,view) : await this.tree(user,project.serverId,directory,cursor,signal,view);
            await this.checkConversationHome(user,project,signal);
            return result;
        }
        const requested=relativePath||'.';
        const check=()=>{const current=this.store.projectFor(this.actor(user),projectId);this.assertProjectFiles(user,current);assert(current.targetId===project.targetId && current.workspace===project.workspace,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');};
        const access=this.explorerAccess(user,view,check);
        if (file) return this.previewFile(target,project.workspace||'.',requested,access.check,signal,previewSha256,access.adminBrowse);
        return this.run(target,project.workspace||'.',{kind:'browse-directory',path:relativePath,cursor,view,adminBrowse:access.adminBrowse},access.check,signal);
    }
    async attestEditorProject(user: User, project: Project, editor: WorkspaceEditorProposal, signal: AbortSignal): Promise<ServerAttestation> {
        const target = this.config.targets.find(item => item.id === project.targetId);
        assert(target && projectExecutionContext(this.config, project).directory === editor.path,
            409, 'EDITOR_WORKSPACE_MISMATCH', 'Apri in VS Code la cartella di questo progetto o scegli il progetto della cartella aperta.');
        const check = () => {
            const current = this.store.projectFor(this.actor(user), project.id);
            this.assertProjectFiles(user,current);
            assert(current.targetId === project.targetId && current.workspace === project.workspace && this.config.targets.includes(target),
                409, 'WORKSPACE_CHANGED', 'La destinazione del progetto è cambiata.');
        };
        const attestation = await this.run<ServerAttestation>(target, project.workspace || '.', { kind: 'attest-workspace' }, check, signal);
        assert(attestation.machineIdentity === editor.machineIdentity && attestation.path === editor.path,
            409, 'EDITOR_WORKSPACE_MISMATCH', 'Il runner del progetto raggiunge una macchina o una cartella diversa dall’editor.');
        return attestation;
    }

    async attestEditorRoot(user: User, projectId: string, targetId: string, workspace: string, editor: WorkspaceEditorProposal, signal: AbortSignal): Promise<ServerAttestation> {
        const target = this.config.targets.find(item => item.id === targetId);
        assert(target && relative(path.posix.resolve(target.workspaceRoot), editor.path) === workspace && !workbenchProtectedPath(editor.path),
            409, 'EDITOR_WORKSPACE_MISMATCH', 'La root di VS Code è fuori dalla destinazione autorizzata.');
        const check = () => {
            const actor = this.actor(user);
            operator(actor);
            const project = this.store.projectFor(actor, projectId);
            assert(!project.targetId || project.targetId===targetId,409,'WORKSPACE_CHANGED','La finestra di VS Code è collegata a un altro server.');
            this.assertCanUseTarget(actor, targetId);
            this.assertVisibleFolder(actor,target,editor.path,true);
            assert(this.config.targets.includes(target), 409, 'WORKSPACE_CHANGED', 'Il target dell’editor è cambiato.');
        };
        check();
        await assertNarrowWorkspace(target, workspace);
        const proof = await this.run<ServerAttestation>(target, workspace, { kind:'attest-workspace' }, check, signal);
        assert(proof.machineIdentity === editor.machineIdentity && proof.path === editor.path,
            409, 'EDITOR_WORKSPACE_MISMATCH', 'Il runner raggiunge una macchina o una root diversa dalla finestra di VS Code.');
        return proof;
    }

    async editorExecution(user: User, project: Project, editor: WorkspaceEditorProposal, signal: AbortSignal, mission: boolean): Promise<EditorExecutionScope> {
        if ((!mission || project.verifyRecipeIds.length) && projectExecutionContext(this.config, project).directory === editor.path) {
            const bound = await this.attestEditorProject(user, project, editor, signal).catch(error => {
                if (!(error instanceof AppError) || !['EDITOR_WORKSPACE_MISMATCH', 'SERVER_UNREACHABLE'].includes(error.code)) throw error;
            });
            if (bound) return { targetId: bound.targetId, workspace: project.workspace, proof: { ...editor, directoryIdentity: bound.directoryIdentity } };
        }
        // A project grant covers its saved destination. A different root requires an independent grant on that server.
        const candidates = this.config.targets.flatMap(target => {
            if (project.targetId && target.id !== project.targetId) return [];
            const root = path.posix.resolve(target.workspaceRoot);
            if ((editor.path !== root && !editor.path.startsWith(root === '/' ? '/' : root + '/')) || !this.canUseTarget(user, target.id)) return [];
            const workspace = relative(root, editor.path);
            return workspace === '.' && target.workspaceSubdirectoriesOnly ? [] : [{ target, workspace }];
        }).sort((a, b) => Number(b.target.kind === 'local') - Number(a.target.kind === 'local') || b.target.workspaceRoot.length - a.target.workspaceRoot.length);
        for (const {target, workspace} of candidates) {
            signal.throwIfAborted();
            const proof = await this.attestEditorRoot(user, project.id, target.id, workspace, editor,
                AbortSignal.any([signal, AbortSignal.timeout(3500)])).catch(() => undefined);
            if (proof) return { targetId: target.id, workspace, proof: { ...editor, directoryIdentity: proof.directoryIdentity, windowRoot:true } };
        }
        throw new AppError(409, 'EDITOR_WORKSPACE_REQUIRED', 'La root di questa finestra richiede un runner autorizzato sulla stessa macchina. Controlla Server SSH nella Control Room.');
    }

    async editorProjectFolder(user: User, projectId: string, machineIdentity: unknown, signal: AbortSignal): Promise<{ path: string }> {
        const project = this.store.projectFor(this.actor(user), projectId);
        const directory = projectExecutionContext(this.config, project).directory;
        assert(directory, 409, 'WORKSPACE_MISSING', 'Associa una cartella al progetto nella Control Room.');
        const editor = editorProposal({ path: directory, machineIdentity });
        const proof = await this.attestEditorProject(user, project, editor, signal);
        return { path: proof.path };
    }

    async editorContext(user: User, editor: WorkspaceEditorProposal, discover: boolean, signal: AbortSignal): Promise<EditorWorkspaceContext> {
        const actor = this.actor(user);
        const result: EditorWorkspaceContext = {};
        const projects = this.store.all<Project>('project').filter(project =>
            canSeeProject(actor, project) &&
            projectExecutionContext(this.config, project).directory === editor.path);
        for (const project of projects) {
            const probe = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
            const attestation = await this.attestEditorProject(actor, project, editor, probe).catch(() => undefined);
            if (attestation) { result.projectId = project.id; break; }
        }
        if (!discover || actor.role === 'viewer') return result;
        const candidates = this.records().filter(record => this.visible(actor, record) && this.usable(actor, record) &&
            record.state !== 'archived' && this.config.targets.some(target => target.id === record.targetId));
        // Prefer a previously observed identity and narrower roots. A filesystem
        // prefix or an SSH alias alone never establishes where the runner is.
        candidates.sort((a, b) => Number(b.observation?.machineIdentity === editor.machineIdentity) -
            Number(a.observation?.machineIdentity === editor.machineIdentity) || (b.rootPath?.length ?? 0) - (a.rootPath?.length ?? 0));
        for (const record of candidates) {
            signal.throwIfAborted();
            const target = this.target(record), root = this.root(record, target).absolute;
            if (!includesFolder(root, editor.path) || (editor.path === root && target.workspaceSubdirectoriesOnly)) continue;
            const probe = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
            const proof = await this.verify(actor, record.id, editor.path, probe).catch(() => undefined);
            if (proof?.machineIdentity !== editor.machineIdentity || proof.path !== editor.path) continue;
            await assertNarrowWorkspace(target, proof.relativePath);
            const current = this.record(actor, record.id);
            assert(this.usable(this.actor(actor), current), 403, 'SERVER_USE', 'L’accesso developer al server è stato ritirato.');
            return { ...result, binding: { serverId: record.id, targetId: target.id, path: proof.path, relativePath: proof.relativePath } };
        }
        return result;
    }
    private projectOwner(user:User,projectId:string):Project {
        const actor=this.actor(user); operator(actor); const project=this.store.projectFor(actor,projectId);
        assert(project.ownerId===actor.id||actor.role==='admin',403,'PROJECT_OWNER','Associazione riservata al responsabile del progetto.');return project;
    }
    async previewBinding(user:User,projectId:string,input:Record<string,unknown>,signal?:AbortSignal):Promise<WorkspaceBindingPreview> {
        const project=this.projectOwner(user,projectId),record=this.record(user,str(input.serverId,'Server')),target=this.target(record);
        assert(this.usable(this.actor(user),record),403,'SERVER_USE','Questo server è condiviso in sola lettura. Serve una delega developer per associarvi nuovi progetti.');
        const requested=str(input.path,'Cartella',4096),attestation=await this.verify(user,record.id,requested,signal);
        await assertNarrowWorkspace(target,attestation.relativePath);
        let editor:WorkspaceEditorProposal|undefined;
        if(input.editor!==undefined) { const proposal=object(input.editor);editor={machineIdentity:str(proposal.machineIdentity,'Identità editor',100),path:str(proposal.path,'Cartella editor',4096)};
            assert(editor.machineIdentity===attestation.machineIdentity && path.posix.normalize(editor.path)===attestation.path,409,'EDITOR_WORKSPACE_MISMATCH','L’editor e il runner non osservano la stessa macchina e cartella. Seleziona il server corretto.'); }
        const value:BindingRecord={id:id('binding'),ownerId:user.id,projectId,serverId:record.id,targetId:target.id,absolutePath:attestation.path,relativePath:attestation.relativePath,machineIdentity:attestation.machineIdentity,
            editorMatch:editor?true:undefined,expiresAt:new Date(Date.now()+300000).toISOString(),currentProjectUpdatedAt:project.updatedAt,projectDigest:hash(JSON.stringify(project)),serverVersion:record.version,
            targetDigest:hash(JSON.stringify(target)),directoryIdentity:attestation.directoryIdentity,editor};
        for(const old of this.store.all<BindingRecord>(previewKind).filter(p=>Date.parse(p.expiresAt)<Date.now()||p.ownerId===user.id&&p.projectId===projectId)) this.store.remove(previewKind,old.id);
        this.store.put(previewKind,value); return this.publicPreview(value);
    }
    private publicPreview(value:BindingRecord):WorkspaceBindingPreview { const {ownerId:_owner,projectDigest:_project,serverVersion:_version,targetDigest:_target,directoryIdentity:_directory,editor:_editor,...publicValue}=value;return publicValue; }
    async bind(user:User,projectId:string,previewId:string,signal?:AbortSignal,settings:Record<string,unknown>={}):Promise<Project> {
        assert(Object.keys(settings).every(key=>['verifyRecipeIds','deploymentRecipeId','workspaceIsolation'].includes(key)),400,'BINDING_SETTINGS','Impostazione di associazione non riconosciuta.');
        const preview=this.store.require<BindingRecord>(previewKind,previewId);
        assert(preview.ownerId===user.id && preview.projectId===projectId && Date.parse(preview.expiresAt)>Date.now(),409,'BINDING_EXPIRED','Anteprima scaduta o appartenente a un altro progetto.');
        const project=this.projectOwner(user,projectId),record=this.record(user,preview.serverId),target=this.target(record);
        const check=()=>{
            assert(Date.parse(preview.expiresAt)>Date.now(),409,'BINDING_EXPIRED','Anteprima scaduta: ripeti la selezione.');
            const current=this.projectOwner(user,projectId),server=this.record(user,record.id);
            assert(this.usable(this.actor(user),server),403,'SERVER_USE','Delega developer sul server ritirata.');
            assert(hash(JSON.stringify(current))===preview.projectDigest && server.version===preview.serverVersion && hash(JSON.stringify(this.target(server)))===preview.targetDigest,409,'BINDING_CHANGED','Progetto o server modificato dopo l’anteprima. Ripeti la selezione.');
            assertWorkspaceRebindable(this.store,projectId);
            assert(!this.store.all<Run>('run').some(r=>r.projectId===projectId&&!terminal.has(r.status) &&
                (r.mode === 'mission' || !!r.spec?.editorWorkspace)),409,'ACTIVE_RUN','La missione in corso continua nella cartella attuale. Potrai cambiare la cartella del progetto quando termina.');
        };
        check(); const attestation=await this.verify(user,record.id,preview.absolutePath,signal);check();
        assert(attestation.machineIdentity===preview.machineIdentity && attestation.path===preview.absolutePath && attestation.directoryIdentity===preview.directoryIdentity,409,'BINDING_CHANGED','Macchina o directory cambiata dopo l’anteprima.');
        const candidate={...project,...(project.serverId ? {serverId:record.id,serverDirectory:{path:attestation.path,machineIdentity:attestation.machineIdentity,directoryIdentity:attestation.directoryIdentity}} : {}),targetId:target.id,workspace:attestation.relativePath};
        await assertNarrowWorkspace(target,candidate.workspace);
        await assertWorkspaceCompatibility(this.store,this.config,candidate,this.actor(user));
        await assertWorkspaceNotQuarantined(target,candidate.workspace,this.store.all<Run>('run'),id=>this.config.targets.find(t=>t.id===id),workspaceEffects(this.store));
        check();
        if(project.targetId!==target.id) { candidate.verifyRecipeIds=[];delete candidate.deploymentRecipeId;candidate.workspaceIsolation='shared'; }
        if(settings.verifyRecipeIds!==undefined) candidate.verifyRecipeIds=textList(settings.verifyRecipeIds);
        assert(candidate.verifyRecipeIds.every(key=>target.commands.some(command=>command.id===key && command.verification===true)),400,'VERIFY','Ricetta di verifica non valida per il server selezionato.');
        if(settings.deploymentRecipeId!==undefined) candidate.deploymentRecipeId=settings.deploymentRecipeId?str(settings.deploymentRecipeId,'Rilascio'):undefined;
        assert(!candidate.deploymentRecipeId || target.deployments?.some(recipe=>recipe.id===candidate.deploymentRecipeId),400,'DEPLOY','Ricetta di rilascio non valida per il server selezionato.');
        if(settings.workspaceIsolation!==undefined) {
            assert(settings.workspaceIsolation==='shared' || settings.workspaceIsolation==='git-worktree',400,'INVALID','Modalità workspace non valida.');
            candidate.workspaceIsolation=settings.workspaceIsolation;
        }
        assert(!candidate.releaseProfile || candidate.workspaceIsolation==='git-worktree' && candidate.verifyRecipeIds.length>0,400,'RC_PROFILE','Una RC richiede un worktree Git e almeno una verifica sul candidato.');
        candidate.workspaceId=describeWorkspace(candidate).id;candidate.updatedAt=now();
        this.store.transaction(()=>{check();this.store.put('project',candidate);this.store.remove(previewKind,preview.id);this.store.emit({ownerId:project.ownerId,projectId,type:'workspace.bound',data:{actorId:user.id,targetId:target.id,path:attestation.path,machineIdentity:attestation.machineIdentity,editorMatch:preview.editorMatch===true}});});
        return candidate;
    }
}
