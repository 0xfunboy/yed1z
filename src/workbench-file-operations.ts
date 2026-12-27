import path from 'node:path';
import type { WorkbenchServers } from './workbench-servers.ts';
import { validPreviewPath } from './shared/preview-query.ts';
import { assertNarrowWorkspace } from './execution/workspace-scope.ts';
import type { Config } from './config.ts';
import type { Project, Run, User } from './contracts.ts';
import { acquireWorkspace, execute, type Operation } from './execution/index.ts';
import { acquireGitLifecycleFence } from './execution/git-lifecycle.ts';
import type { RunnerReceipt } from './execution/runner-journal.ts';
import { assertWorkspaceNotQuarantined, canonicalWorkspaceResource, workspaceEffects, workspaceResourcesOverlap, WorkspaceQuarantinedError, type WorkspaceEffect } from './resource-quarantine.ts';
import type { Store } from './store.ts';
import { AppError, assert, id, now, str } from './util.ts';
import type { WorkbenchEntryIdentity, WorkbenchTrashResult } from './workbench-types.ts';

type Selection = {projectId:string} | {serverId:string};
interface Receipt extends WorkspaceEffect {
    serverId?: string;
    ownerId: string;
    targetId: string;
    workspace?: string;
    generation: number;
    status: 'running' | 'uncertain' | 'succeeded' | 'failed';
    result?: WorkbenchTrashResult;
    path: string;
    createdAt: string;
}

export class WorkbenchFileOperations {
    private readonly store: Store;
    private readonly config: Config;
    private readonly servers: WorkbenchServers;
    constructor(servers: WorkbenchServers) { this.servers=servers;this.store=servers.store;this.config=servers.config; }

    private project(user: User, projectId: string): Project {
        const actor = this.store.require<User>('user', user.id);
        const project = this.store.projectFor(actor, projectId);
        this.servers.assertProjectFiles(actor,project,true);
        assert(actor.role === 'admin' || (actor.role === 'operator' && project.ownerId === actor.id),
            403,'PROJECT_OWNER','Il cestino è disponibile al proprietario del progetto e agli amministratori.');
        return project;
    }

    private context(user: User, selection: Selection, pathname: string, signal: AbortSignal) {
        if ('serverId' in selection) {
            assert(validPreviewPath(pathname,true),400,'WORKSPACE_PATH','Seleziona un file nel server.');
            const parent=path.posix.dirname(pathname),name=path.posix.basename(pathname);
            const scope=this.servers.explorerFileDestination(user,selection,{parent,name},signal);
            return {target:scope.target,workspace:scope.workspace,validate:scope.validate,attest:scope.attest,
                reservation:path.posix.join(scope.workspace,name),relative:name,serverId:selection.serverId,projectId:selection.serverId};
        }
        const {projectId}=selection;
        const project = this.project(user, projectId);
        const target = this.config.targets.find(t => t.id === project.targetId);
        assert(target,409,'WORKSPACE_MISSING','Associa una cartella al progetto.');
        const validate = () => {
            const current = this.project(user,projectId);
            assert(current.targetId === target.id && current.workspace === project.workspace,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
        };
        return {target,validate,workspace:project.workspace,reservation:project.workspace,relative:pathname,projectId};
    }

    async inspect(user: User, selection: Selection, pathname: string, signal: AbortSignal): Promise<WorkbenchEntryIdentity> {
        const {target,workspace,validate,relative,serverId}=this.context(user,selection,pathname,signal);
        try {
            const result=await execute({target,workspace,operation:{kind:'inspect-workbench-entry',path:relative},signal,approve:async()=>false,assertReadable:validate});
            await validate();
            const entry=result.data as WorkbenchEntryIdentity|undefined;
            assert(result.ok && entry && /^[a-f0-9]{64}$/u.test(entry.identity),409,'FILE_CHANGED','Aggiorna l’elenco dei file.');
            if(serverId) assert(entry.path===pathname && entry.kind==='file' && entry.name===relative,403,'PROTECTED_PATH','Seleziona un singolo file regolare.');
            return entry;
        } catch (error) {
            if (error instanceof Error && error.message.includes('Runner capabilities')) throw new AppError(409,'RUNNER_TRASH_REQUIRED','Aggiorna il runner per spostare file nel cestino su questo server.');
            throw error;
        }
    }

    async trash(user: User, selection: Selection, input: Record<string,unknown>, signal: AbortSignal): Promise<WorkbenchTrashResult> {
        const pathname=str(input.path,'Percorso',4096), expected=str(input.identity,'Identità file',64);
        assert(Object.keys(input).every(key=>key==='path' || key==='identity') && /^[a-f0-9]{64}$/u.test(expected),400,'FILE_IDENTITY','Riapri la conferma del file.');
        const {target,workspace,reservation,validate,attest,serverId,projectId,relative}=this.context(user,selection,pathname,signal);
        const unlock=await acquireWorkspace(target,reservation,signal);
        let releaseFence: (()=>void) | undefined, admitted: Receipt | undefined;
        try {
            if (target.kind==='local') releaseFence=await acquireGitLifecycleFence(target,reservation??'.','git');
            const resource=await canonicalWorkspaceResource(target,reservation);
            const receipt: Receipt={id:id('trash'),projectId,serverId,ownerId:user.id,targetId:target.id,workspace,
                generation:target.runnerGeneration??1,resource,path:pathname,status:'running',createdAt:now()};
            const check=async()=>{
                signal.throwIfAborted();
                await assertNarrowWorkspace(target,reservation);
                await assertWorkspaceNotQuarantined(target,reservation,this.store.all<Run>('run'),key=>this.config.targets.find(t=>t.id===key),
                    workspaceEffects(this.store).filter(e=>e.id!==receipt.id));
                for (const launch of this.store.all<{targetId?:string;recipeId?:string;state:string}>('lifecycle-operation')) {
                    if (!launch.targetId || !launch.recipeId || !['running','uncertain'].includes(launch.state)) continue;
                    const other=this.config.targets.find(t=>t.id===launch.targetId);
                    assert(other && !workspaceResourcesOverlap(resource,await canonicalWorkspaceResource(other,'.')),409,'LIFECYCLE_UNCERTAIN','Una ricetta sul server richiede riconciliazione.');
                }
                await validate();
            };
            const operation:Extract<Operation,{kind:'trash-workbench-entry'}>={kind:'trash-workbench-entry',path:relative,identity:expected};
            if (attest) {
                await check();
                const proof=await attest();
                assert(proof.path===path.posix.dirname(pathname) && proof.relativePath===workspace &&
                    (proof.runnerGeneration??1)===receipt.generation && (!target.resourceMachineId || proof.resourceMachineId===target.resourceMachineId),
                    409,'WORKSPACE_CHANGED','La cartella del file è cambiata.');
                operation.boundedPath=true;
                operation.machineIdentity=proof.machineIdentity;
                operation.directoryIdentity=proof.directoryIdentity;
            }
            const result=await execute({target,workspace,operation,
                operationId:receipt.id,signal,assertWritable:check,approve:async approval=>{
                    if(admitted || approval.kind!=='write' || approval.digest!==expected || serverId && approval.detail!==pathname)return false;
                    await check(); signal.throwIfAborted();
                    this.store.put('file-operation',receipt); admitted=receipt;
                    return true;
                }});
            const moved=result.data as WorkbenchTrashResult|undefined;
            if(result.ok)assert(admitted && moved && typeof moved.trashPath==='string' && (!serverId || moved.path===pathname),
                409,'FILE_MOVE_UNCERTAIN','Ricevuta cestino non valida.');
            if(admitted) this.store.put<Receipt>('file-operation',{...admitted,status:result.ok?'succeeded':'failed',result:result.ok?moved:undefined});
            assert(result.ok,409,'FILE_CHANGED',result.output);
            await validate();
            return moved!;
        } catch(error) {
            if (admitted) {
                const current=this.store.require<Receipt>('file-operation',admitted.id);
                if(current.status==='running') {
                    this.store.put<Receipt>('file-operation',{...current,status:'uncertain'});
                    throw new AppError(409,'FILE_MOVE_UNCERTAIN','Spostamento da riconciliare prima di modificare il workspace. Ricevuta '+current.id);
                }
            }
            if (error instanceof WorkspaceQuarantinedError) throw new AppError(409,'RESOURCE_QUARANTINED',error.message);
            if (error instanceof Error && error.message.includes('Runner capabilities')) throw new AppError(409,'RUNNER_TRASH_REQUIRED','Aggiorna il runner per spostare file nel cestino su questo server.');
            throw error;
        } finally {releaseFence?.();unlock();}
    }

    async receipt(user: User, selection: Selection, key: string, signal: AbortSignal): Promise<Receipt> {
        const entry=this.store.require<Receipt>('file-operation',key);
        assert(/^trash_[a-f0-9]{32}$/u.test(entry.id) && ('serverId' in selection
            ? entry.serverId===selection.serverId && (entry.ownerId===user.id || this.store.require<User>('user',user.id).role==='admin')
            : !entry.serverId && entry.projectId===selection.projectId),404,'NOT_FOUND','Ricevuta cestino non disponibile.');
        const {target,workspace,validate}=this.context(user,selection,entry.path,signal);
        await validate();
        assert(entry.targetId===target.id && entry.workspace===workspace,404,'NOT_FOUND','Ricevuta cestino non disponibile.');
        if (target.kind!=='ssh' || !['uncertain','running'].includes(entry.status) || entry.generation!==(target.runnerGeneration??1)) return entry;
        const observed=await execute({target,workspace,operation:{kind:'receipt',operationId:entry.id},signal,approve:async()=>false,assertReadable:validate});
        await validate();
        const node=observed.data as RunnerReceipt | undefined;
        if (!node || node.operationId!==entry.id || node.generation!==entry.generation ||
            node.resource.machineId!==entry.resource.machineId || node.resource.path!==entry.resource.path ||
            !['succeeded','failed','denied'].includes(node.state)) return entry;
        return this.store.put<Receipt>('file-operation',{...entry,status:node.state==='succeeded'?'succeeded':'failed',result:node.result?.data as WorkbenchTrashResult|undefined});
    }
}
