import path from 'node:path';
import type { Config } from './config.ts';
import type { Project, Run, User } from './contracts.ts';
import type { GitSyncReceipt } from './git-contracts.ts';
import { execute, type ExecutionTarget, type Operation } from './execution/index.ts';
import type { Store } from './store.ts';
import { assert, hash, id, now, object, str, textList } from './util.ts';
import { assertDisjointWorkspace, assertWorkspaceRebindable, describeWorkspace } from './project-workspaces.ts';
import { assertWorkspaceNotQuarantined } from './resource-quarantine.ts';
import { assertNarrowWorkspace } from './execution/workspace-scope.ts';
import { previewSshImport } from './workbench-server-import.ts';
import type { DirectoryListing, ServerAttestation, WorkbenchServer, WorkbenchServersView, WorkspaceBindingPreview, WorkspaceEditorProposal, WorkspaceFile } from './workbench-types.ts';

type ServerRecord = Omit<WorkbenchServer, 'canManage' | 'canBrowse' | 'canBind'>;
interface BindingRecord extends WorkspaceBindingPreview {
    ownerId: string; projectDigest: string; serverVersion: number; targetDigest: string;
    directoryIdentity: string; editor?: WorkspaceEditorProposal;
}
const terminal = new Set(['succeeded','failed','cancelled']);
const serverKind = 'workbench-server', previewKind = 'workbench-binding';
function operator(user: User): void { assert(['admin','operator'].includes(user.role),403,'OPERATOR_REQUIRED','Operazione riservata a un operatore.'); }
function relative(root: string, proposed: string): string {
    assert(path.posix.isAbsolute(proposed) && proposed.length <= 4096 && !proposed.includes('\\') && !proposed.includes('\0') && !proposed.split('/').includes('..'),400,'WORKSPACE_PATH','Seleziona un percorso assoluto senza attraversamenti.');
    const normalized = path.posix.normalize(proposed), base = path.posix.normalize(root), value = path.posix.relative(base,normalized);
    assert(!value.startsWith('../') && value !== '..' && !path.posix.isAbsolute(value),403,'WORKSPACE_ROOT','La cartella è fuori dalle root autorizzate del server.');
    return value || '.';
}

/** Durable personal server catalogue. Its records can narrow registered targets;
 * they never create SSH command authority or enlarge a node-owned filesystem root. */
export class WorkbenchServers {
    readonly store: Store; readonly config: Config;
    constructor(store: Store, config: Config) { this.store=store; this.config=config; }
    private actor(user: User): User { return this.store.require<User>('user',user.id); }
    private configured(target: ExecutionTarget): ServerRecord {
        return {id:'configured:'+target.id,label:this.config.nodes.find(n=>n.id===target.nodeId)?.label || target.id,
            targetId:target.id,kind:target.kind,source:'configured',memberIds:[],sshAlias:target.sshHost,rootPath:target.workspaceRoot,
            state:'configured',version:1,diagnostics:[]};
    }
    private records(): ServerRecord[] {
        const saved=this.store.all<ServerRecord>(serverKind), known=new Set(saved.map(s=>s.id));
        return [...this.config.targets.filter(t=>!known.has('configured:'+t.id)).map(t=>this.configured(t)),...saved];
    }
    private visible(user: User, record: ServerRecord): boolean { return user.role==='admin' || record.ownerId===user.id || record.memberIds.includes(user.id) || !!record.developerIds?.includes(user.id); }
    private manageable(user: User, record: ServerRecord): boolean { return user.role==='admin' || user.role==='operator' && record.ownerId===user.id; }
    private usable(user:User,record:ServerRecord):boolean { return this.manageable(user,record) || user.role==='operator' && !!record.developerIds?.includes(user.id); }
    private record(user: User, serverId: string, manage=false): ServerRecord {
        const actor=this.actor(user), record=this.records().find(s=>s.id===serverId);
        assert(record && this.visible(actor,record),404,'SERVER_NOT_FOUND','Server non trovato.');
        if(manage) assert(this.manageable(actor,record),403,'SERVER_OWNER','Modifica riservata al proprietario del server.');
        return record;
    }
    private view(user: User, record: ServerRecord): WorkbenchServer {
        const target=this.config.targets.find(t=>t.id===record.targetId);
        return {...record,canManage:this.manageable(user,record),canBrowse:!!target && record.state!=='archived',canBind:this.usable(user,record),
            diagnostics:target || !record.targetId ? record.diagnostics : [...record.diagnostics,'Target non più configurato nel coordinator.']};
    }
    list(user: User): WorkbenchServersView {
        const actor=this.actor(user);
        return {servers:this.records().filter(s=>this.visible(actor,s)).map(s=>this.view(actor,s)),canManage:['admin','operator'].includes(actor.role),sshSource:'coordinator'};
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
    private async run<T>(target:ExecutionTarget, workspace:string, operation:Operation, readable:()=>void, signal?:AbortSignal):Promise<T> {
        readable();
        const result=await execute({target,workspace,operation,signal:signal || AbortSignal.timeout(30000),approve:async()=>false,assertReadable:readable});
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
        const allowed=new Set(['label','ownerId','memberIds','developerIds','targetId','rootPath','sshAlias','expectedVersion','archived']);
        assert(Object.keys(input).every(k=>allowed.has(k)),400,'SERVER_INPUT','Campo server non riconosciuto. Host, comandi e chiavi non vengono importati dal browser.');
        if(input.label!==undefined) record.label=str(input.label,'Nome server',120);
        if(input.ownerId!==undefined) { assert(user.role==='admin',403,'ADMIN_REQUIRED','Solo un amministratore assegna il proprietario.'); record.ownerId=this.store.require<User>('user',str(input.ownerId,'Utente')).id; }
        if(input.memberIds!==undefined) { record.memberIds=textList(input.memberIds); for(const member of record.memberIds) this.store.require<User>('user',member); }
        if(input.developerIds!==undefined) { record.developerIds=textList(input.developerIds); for(const member of record.developerIds) this.store.require<User>('user',member); }
        if(input.sshAlias!==undefined) { const alias=str(input.sshAlias,'Alias SSH',250); assert(/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$/u.test(alias),400,'SSH_ALIAS','Alias SSH non valido.'); record.sshAlias=alias; }
        const changingTarget=input.targetId!==undefined && input.targetId!==record.targetId || input.rootPath!==undefined && input.rootPath!==record.rootPath;
        if(changingTarget) {
            assert(user.role==='admin',403,'ADMIN_REQUIRED','Un amministratore deve concedere target e root del server.');
            const target=this.config.targets.find(t=>t.id===input.targetId || input.targetId===undefined && t.id===record.targetId);
            assert(target,400,'TARGET','Seleziona un target registrato nel coordinator.');
            const desired=input.rootPath===undefined ? target.workspaceRoot : str(input.rootPath,'Root',4096);
            const attestation=await this.run<ServerAttestation>(target,relative(target.workspaceRoot,desired),{kind:'attest-workspace'},()=>{
                assert(this.actor(user).role==='admin',403,'ADMIN_REQUIRED','Autorizzazione amministrativa ritirata.');
            });
            record.targetId=target.id; record.kind=target.kind; record.sshAlias=target.sshHost;
            record.rootPath=attestation.path; record.observation=attestation; record.state='verified'; record.diagnostics=[];
        }
        if(input.archived!==undefined) { assert(typeof input.archived==='boolean',400,'SERVER_INPUT','archived deve essere booleano.'); record.state=input.archived?'archived':record.targetId?'configured':'pending'; }
        if(!record.targetId) record.diagnostics=['Alias personale salvato. Il coordinator deve disporre dell’alias SSH, dell’host verificato e del runner con una root autorizzata. Associa il target da Gestione server.'];
    }
    async update(user:User,serverId:string,input:Record<string,unknown>):Promise<WorkbenchServer> {
        const original=this.record(user,serverId,true), record=structuredClone(original);
        assert(input.expectedVersion===original.version,409,'SERVER_CHANGED','Il server è cambiato: aggiorna prima di salvarlo.');
        await this.apply(this.actor(user),record,input);
        const current=this.record(user,serverId,true);
        assert(current.version===original.version,409,'SERVER_CHANGED','Il server è cambiato durante la verifica.');
        record.version++; this.store.put(serverKind,record); return this.view(this.actor(user),record);
    }
    archive(user:User,serverId:string,expectedVersion:unknown):WorkbenchServer {
        const record=this.record(user,serverId,true);
        assert(expectedVersion===record.version,409,'SERVER_CHANGED','Il server è cambiato: aggiorna prima di archiviarlo.');
        record.state='archived';record.version++;this.store.put(serverKind,record);return this.view(this.actor(user),record);
    }
    import(user:User,input:Record<string,unknown>):WorkbenchServersView {
        const actor=this.actor(user);operator(actor); const preview=previewSshImport(input.text), selected=textList(input.aliases,256);
        assert(selected.length && selected.every(a=>preview.aliases.some(p=>p.alias===a)),400,'SSH_IMPORT','Seleziona alias presenti nell’anteprima.');
        this.store.transaction(()=>{
            for(const alias of preview.aliases.filter(p=>selected.includes(p.alias))) {
                const previous=this.store.all<ServerRecord>(serverKind).find(s=>s.ownerId===actor.id && s.source==='ssh-import' && s.sshAlias===alias.alias);
                if(previous) continue;
                const target=actor.role==='admin'?this.config.targets.find(t=>t.kind==='ssh' && t.sshHost===alias.alias):undefined;
                this.store.put<ServerRecord>(serverKind,{id:id('srv'),label:alias.alias,ownerId:actor.id,memberIds:[],source:'ssh-import',kind:'ssh',sshAlias:alias.alias,
                    hostname:alias.hostname,username:alias.username,port:alias.port,targetId:target?.id,rootPath:target?.workspaceRoot,state:target?'configured':'pending',version:1,
                    diagnostics:[...preview.diagnostics,...alias.diagnostics,...(target?[]:['Configura questo alias sul coordinator con host verificato e runner installato; poi associa il target registrato. Nessuna chiave privata è stata importata.'])]});
            }
        });return this.list(actor);
    }
    async verify(user:User,serverId:string,proposed?:string,signal?:AbortSignal):Promise<ServerAttestation> {
        const record=this.record(user,serverId),target=this.target(record),scope=this.root(record,target);
        const selected=proposed||scope.absolute; relative(scope.absolute,selected);
        const attestation=await this.run<ServerAttestation>(target,relative(record.observation?.rootPath||target.workspaceRoot,selected),{kind:'attest-workspace'},()=>{this.record(user,serverId);},signal);
        const current=this.record(user,serverId);
        assert(current.version===record.version,409,'SERVER_CHANGED','Configurazione server cambiata durante la verifica.');
        if(!proposed || selected===scope.absolute) this.store.put(serverKind,{...current,rootPath:attestation.path,observation:attestation,state:'verified'});
        return attestation;
    }
    async tree(user:User,serverId:string,proposed?:string,cursor?:string,signal?:AbortSignal):Promise<DirectoryListing> {
        const record=this.record(user,serverId),target=this.target(record),scope=this.root(record,target),requested=relative(scope.absolute,proposed||scope.absolute);
        const data=await this.run<DirectoryListing>(target,scope.workspace,{kind:'browse-directory',path:requested,cursor},()=>{const current=this.record(user,serverId);assert(current.version===record.version && current.state!=='archived',409,'SERVER_CHANGED','Accesso al server cambiato.');},signal);
        return {...data,serverId};
    }
    async file(user:User,serverId:string,proposed:string,signal?:AbortSignal):Promise<WorkspaceFile> {
        const record=this.record(user,serverId),target=this.target(record),scope=this.root(record,target);
        return this.run(target,scope.workspace,{kind:'inspect-file',path:relative(scope.absolute,proposed)},()=>{const current=this.record(user,serverId);assert(current.version===record.version && current.state!=='archived',409,'SERVER_CHANGED','Accesso al server cambiato.');},signal);
    }
    async projectFiles(user:User,projectId:string,relativePath:string|undefined,cursor?:string,file=false,signal?:AbortSignal):Promise<DirectoryListing|WorkspaceFile> {
        const project=this.store.projectFor(this.actor(user),projectId),target=this.config.targets.find(t=>t.id===project.targetId);
        assert(target,409,'WORKSPACE_MISSING','Associa una cartella verificata al progetto.');
        const check=()=>{const current=this.store.projectFor(this.actor(user),projectId);assert(current.targetId===project.targetId && current.workspace===project.workspace,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');};
        return this.run(target,project.workspace||'.',file?{kind:'inspect-file',path:relativePath||'.'}:{kind:'browse-directory',path:relativePath,cursor},check,signal);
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
    async bind(user:User,projectId:string,previewId:string,signal?:AbortSignal):Promise<Project> {
        const preview=this.store.require<BindingRecord>(previewKind,previewId);
        assert(preview.ownerId===user.id && preview.projectId===projectId && Date.parse(preview.expiresAt)>Date.now(),409,'BINDING_EXPIRED','Anteprima scaduta o appartenente a un altro progetto.');
        const project=this.projectOwner(user,projectId),record=this.record(user,preview.serverId),target=this.target(record);
        const check=()=>{
            const current=this.projectOwner(user,projectId),server=this.record(user,record.id);
            assert(this.usable(this.actor(user),server),403,'SERVER_USE','Delega developer sul server ritirata.');
            assert(hash(JSON.stringify(current))===preview.projectDigest && server.version===preview.serverVersion && hash(JSON.stringify(this.target(server)))===preview.targetDigest,409,'BINDING_CHANGED','Progetto o server modificato dopo l’anteprima. Ripeti la selezione.');
            assertWorkspaceRebindable(this.store,projectId);
            assert(!this.store.all<Run>('run').some(r=>r.projectId===projectId&&!terminal.has(r.status)),409,'ACTIVE_RUN','Concludi i task aperti prima di cambiare workspace.');
        };
        check(); const attestation=await this.verify(user,record.id,preview.absolutePath,signal);check();
        assert(attestation.machineIdentity===preview.machineIdentity && attestation.path===preview.absolutePath && attestation.directoryIdentity===preview.directoryIdentity,409,'BINDING_CHANGED','Macchina o directory cambiata dopo l’anteprima.');
        const candidate={...project,targetId:target.id,workspace:attestation.relativePath};
        await assertNarrowWorkspace(target,candidate.workspace);
        await assertDisjointWorkspace(this.store,this.config,candidate);
        await assertWorkspaceNotQuarantined(target,candidate.workspace,this.store.all<Run>('run'),id=>this.config.targets.find(t=>t.id===id),this.store.all<GitSyncReceipt>('git-operation'));
        check();
        if(project.targetId!==target.id) { candidate.verifyRecipeIds=[];delete candidate.deploymentRecipeId;candidate.workspaceIsolation='shared'; }
        candidate.workspaceId=describeWorkspace(candidate).id;candidate.updatedAt=now();
        this.store.transaction(()=>{check();this.store.put('project',candidate);this.store.remove(previewKind,preview.id);this.store.emit({ownerId:project.ownerId,projectId,type:'workspace.bound',data:{actorId:user.id,targetId:target.id,path:attestation.path,machineIdentity:attestation.machineIdentity,editorMatch:preview.editorMatch===true}});});
        return candidate;
    }
}
