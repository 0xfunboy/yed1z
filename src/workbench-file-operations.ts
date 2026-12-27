import type { WorkbenchServers } from './workbench-servers.ts';
import type { Config } from './config.ts';
import type { Project, Run, User } from './contracts.ts';
import { acquireWorkspace, execute } from './execution/index.ts';
import { acquireGitLifecycleFence } from './execution/git-lifecycle.ts';
import type { RunnerReceipt } from './execution/runner-journal.ts';
import { assertWorkspaceNotQuarantined, canonicalWorkspaceResource, workspaceEffects, workspaceResourcesOverlap, WorkspaceQuarantinedError, type WorkspaceEffect } from './resource-quarantine.ts';
import type { Store } from './store.ts';
import { AppError, assert, id, now, str } from './util.ts';
import type { WorkbenchEntryIdentity, WorkbenchTrashResult } from './workbench-types.ts';

interface Receipt extends WorkspaceEffect {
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

    private context(user: User, projectId: string) {
        const project = this.project(user, projectId);
        const target = this.config.targets.find(t => t.id === project.targetId);
        assert(target,409,'WORKSPACE_MISSING','Associa una cartella al progetto.');
        const validate = () => {
            const current = this.project(user,projectId);
            assert(current.targetId === target.id && current.workspace === project.workspace,409,'WORKSPACE_CHANGED','Il workspace è cambiato.');
        };
        return {project,target,validate};
    }

    async inspect(user: User, projectId: string, pathname: string, signal: AbortSignal): Promise<WorkbenchEntryIdentity> {
        const {target,project,validate}=this.context(user,projectId);
        try {
            const result=await execute({target,workspace:project.workspace,operation:{kind:'inspect-workbench-entry',path:pathname},signal,approve:async()=>false,assertReadable:validate});
            validate();
            return result.data as WorkbenchEntryIdentity;
        } catch (error) {
            if (error instanceof Error && error.message.includes('Runner capabilities')) throw new AppError(409,'RUNNER_TRASH_REQUIRED','Aggiorna il runner per spostare file nel cestino su questo server.');
            throw error;
        }
    }

    async trash(user: User, projectId: string, input: Record<string,unknown>, signal: AbortSignal): Promise<WorkbenchTrashResult> {
        const {target,project,validate}=this.context(user,projectId);
        const pathname=str(input.path,'Percorso',4096), expected=str(input.identity,'Identità file',64);
        assert(/^[a-f0-9]{64}$/u.test(expected),400,'FILE_IDENTITY','Riapri la conferma del file.');
        const unlock=await acquireWorkspace(target,project.workspace,signal);
        let releaseFence: (()=>void) | undefined, admitted: Receipt | undefined;
        try {
            if (target.kind==='local') releaseFence=await acquireGitLifecycleFence(target,project.workspace??'.','git');
            const resource=await canonicalWorkspaceResource(target,project.workspace);
            const receipt: Receipt={id:id('trash'),projectId,ownerId:user.id,targetId:target.id,workspace:project.workspace,
                generation:target.runnerGeneration??1,resource,path:pathname,status:'running',createdAt:now()};
            const check=async()=>{
                validate();
                await assertWorkspaceNotQuarantined(target,project.workspace,this.store.all<Run>('run'),key=>this.config.targets.find(t=>t.id===key),
                    workspaceEffects(this.store).filter(e=>e.id!==receipt.id));
                for (const launch of this.store.all<{targetId?:string;recipeId?:string;state:string}>('lifecycle-operation')) {
                    if (!launch.targetId || !launch.recipeId || !['running','uncertain'].includes(launch.state)) continue;
                    const other=this.config.targets.find(t=>t.id===launch.targetId);
                    assert(other && !workspaceResourcesOverlap(resource,await canonicalWorkspaceResource(other,'.')),409,'LIFECYCLE_UNCERTAIN','Una ricetta sul server richiede riconciliazione.');
                }
                validate();
            };
            const result=await execute({target,workspace:project.workspace,operation:{kind:'trash-workbench-entry',path:pathname,identity:expected},
                operationId:receipt.id,signal,assertWritable:check,approve:async approval=>{
                    if(approval.kind!=='write' || approval.digest!==expected)return false;
                    await check(); signal.throwIfAborted();
                    this.store.put('file-operation',receipt); admitted=receipt;
                    return true;
                }});
            if(admitted) this.store.put<Receipt>('file-operation',{...admitted,status:result.ok?'succeeded':'failed',result:result.ok?result.data as WorkbenchTrashResult:undefined});
            assert(result.ok,409,'FILE_CHANGED',result.output);
            return result.data as WorkbenchTrashResult;
        } catch(error) {
            if (admitted) {
                const current=this.store.require<Receipt>('file-operation',admitted.id);
                if(current.status==='running') {
                    this.store.put<Receipt>('file-operation',{...current,status:'uncertain'});
                    throw new AppError(409,'FILE_MOVE_UNCERTAIN','Spostamento da riconciliare prima di modificare il workspace. Ricevuta '+current.id);
                }
            }
            if (error instanceof WorkspaceQuarantinedError) throw new AppError(409,'RESOURCE_QUARANTINED',error.message);
            throw error;
        } finally {releaseFence?.();unlock();}
    }

    async receipt(user: User, projectId: string, key: string, signal: AbortSignal): Promise<Receipt> {
        const {target,project,validate}=this.context(user,projectId);
        const entry=this.store.require<Receipt>('file-operation',key);
        assert(/^trash_[a-f0-9]{32}$/u.test(entry.id) && entry.projectId===projectId && entry.targetId===target.id && entry.workspace===project.workspace,404,'NOT_FOUND','Ricevuta cestino non disponibile.');
        if (target.kind!=='ssh' || !['uncertain','running'].includes(entry.status) || entry.generation!==(target.runnerGeneration??1)) return entry;
        const observed=await execute({target,workspace:project.workspace,operation:{kind:'receipt',operationId:entry.id},signal,approve:async()=>false});
        validate();
        const node=observed.data as RunnerReceipt | undefined;
        if (!node || node.operationId!==entry.id || node.generation!==entry.generation ||
            node.resource.machineId!==entry.resource.machineId || node.resource.path!==entry.resource.path ||
            !['succeeded','failed','denied'].includes(node.state)) return entry;
        return this.store.put<Receipt>('file-operation',{...entry,status:node.state==='succeeded'?'succeeded':'failed',result:node.result?.data as WorkbenchTrashResult|undefined});
    }
}
