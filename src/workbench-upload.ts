import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Run } from './contracts.ts';
import { acquireGitLifecycleFence } from './execution/git-lifecycle.ts';
import { acquireWorkspace } from './execution/leases.ts';
import { publishUpload, uploadApproval, type UploadRequest, type UploadTransfer } from './execution/explorer-upload.ts';
import { runnerRequestDigest, type RunnerReceipt } from './execution/runner-journal.ts';
import { executeRemote, executeRemoteAsset, RemoteExecutionUncertainError } from './execution/remote.ts';
import type { ExecutionTarget } from './execution/types.ts';
import type { UploadReceipt, parseUpload } from './execution/upload-file.ts';
import { assertNarrowWorkspace } from './execution/workspace-scope.ts';
import { assertWorkspaceNotQuarantined, canonicalWorkspaceResource, workspaceEffects,
    WorkspaceQuarantinedError, workspaceResourcesOverlap } from './resource-quarantine.ts';
import { AppError, assert, id, now } from './util.ts';
import type { WorkbenchServers } from './workbench-servers.ts';
import type { ServerAttestation } from './workbench-types.ts';

interface UploadContext {
    ownerId:string;
    projectId?:string;
    serverId?:string;
    target:ExecutionTarget;
    workspace:string;
    signal:AbortSignal;
    validate:()=>Promise<void>;
    attest:()=>Promise<ServerAttestation>;
}

function failure(data:unknown) {
    switch ((data as {code?:unknown} | undefined)?.code) {
        case 'FILE_EXISTS': return new AppError(409,'FILE_EXISTS','An entry with that name already exists.');
        case 'WORKSPACE_CHANGED': return new AppError(409,'WORKSPACE_CHANGED','The destination folder changed.');
        case 'UPLOAD_DATA': return new AppError(400,'UPLOAD_DATA','Upload verification failed.');
        case 'FORBIDDEN': return new AppError(403,'FORBIDDEN','Upload authorization changed.');
        default: return new AppError(409,'UPLOAD_FAILED','Could not save this file. Check the destination and permissions.');
    }
}

export async function uploadToWorkspace(servers:WorkbenchServers,scope:UploadContext,file:ReturnType<typeof parseUpload>):Promise<UploadReceipt> {
    const {store,config}=servers,{target,workspace,signal}=scope;
    const {parent,name,bytes,sha256}=file;
    const operationId=id('upload'),leaf=path.posix.join(workspace,name),destination=path.posix.join(parent,name);
    const unlock=await acquireWorkspace(target,leaf,signal);
    let releaseFence:(()=>void)|undefined;
    try {
        if (target.kind==='local') releaseFence=await acquireGitLifecycleFence(target,leaf,'git');
        const resource=await canonicalWorkspaceResource(target,leaf);
        const assertWritable=async()=>{
            signal.throwIfAborted();
            await assertNarrowWorkspace(target,leaf);
            await assertWorkspaceNotQuarantined(target,leaf,store.all<Run>('run'),key=>config.targets.find(t=>t.id===key),
                workspaceEffects(store).filter(entry=>entry.id!==operationId));
            for (const launch of store.all<{targetId?:string;recipeId?:string;state:string}>('lifecycle-operation')) {
                if (!launch.targetId || !launch.recipeId || !['running','uncertain'].includes(launch.state)) continue;
                const other=config.targets.find(t=>t.id===launch.targetId);
                assert(other && !workspaceResourcesOverlap(resource,await canonicalWorkspaceResource(other,'.')),
                    409,'LIFECYCLE_UNCERTAIN','A launch on this host requires reconciliation.');
            }
            await scope.validate();
            signal.throwIfAborted();
        };
        await assertWritable();
        const proof=await scope.attest();
        assert(proof.path===parent && proof.relativePath===workspace && proof.targetId===target.id &&
            proof.schema==='yed1z.workspace.v1' && /^machine-sha256:[a-f0-9]{64}$/u.test(proof.machineIdentity) &&
            (proof.runnerGeneration??1)===(target.runnerGeneration??1) &&
            (!target.resourceMachineId || proof.resourceMachineId===target.resourceMachineId),
            409,'WORKSPACE_CHANGED','The runner returned a different upload destination.');
        const operation:UploadTransfer={kind:'receive-upload',workspaceRoot:target.workspaceRoot,parent,path:name,boundedPath:true,
            directoryIdentity:proof.directoryIdentity,machineIdentity:proof.machineIdentity,file:{bytes:bytes.length,sha256}};
        const approval=uploadApproval(operation,target.id,workspace,proof.directoryIdentity);
        const receipt={id:operationId,kind:'upload',ownerId:scope.ownerId,projectId:scope.projectId ?? scope.serverId!,
            serverId:scope.serverId,targetId:target.id,generation:target.runnerGeneration??1,workspace,resource,
            path:destination,bytes:bytes.length,sha256,createdAt:now()};
        let running=false;
        const request:UploadRequest={target,operation,workspace,operationId,signal,assertWritable,approve:async proposal=>{
            if (running || !isDeepStrictEqual(approval,proposal)) return false;
            await assertWritable();
            store.put('file-operation',{...receipt,status:'running'});
            running=true;
            return true;
        }};
        try {
            // A lost completion frame may follow a successful publication.
            // Inspect the same journal once, never dispatch the upload again.
            const remote=async()=>{
                try { return await executeRemoteAsset(request,async()=>bytes); }
                catch (error) {
                    if (!running || !(error instanceof RemoteExecutionUncertainError) || error.operationId!==operationId) throw error;
                    await assertWritable();
                    const observed=await executeRemote({target,workspace,signal:AbortSignal.any([signal,AbortSignal.timeout(3000)]),
                        operation:{kind:'receipt',operationId},assertReadable:scope.validate,approve:async()=>false});
                    const node=observed.data as RunnerReceipt | undefined;
                    if (!observed.ok || node?.protocol!==2 || node.operationId!==operationId || node.generation!==receipt.generation ||
                        node.requestDigest!==runnerRequestDigest(target,workspace,operation,receipt.generation) ||
                        node.resource.path!==destination || node.resource.machineId!==proof.resourceMachineId ||
                        !node.finishedAt || !node.result || node.state!==(node.result.ok ? 'succeeded' : 'failed')) throw error;
                    return node.result;
                }
            };
            const result=target.kind==='ssh' ? await remote() :
                await publishUpload(request,async identity=>await request.approve(uploadApproval(operation,target.id,workspace,identity))
                    ? {bytes} : undefined);
            if (!result.ok) {
                if (running) store.put('file-operation',{...receipt,status:'failed'});
                running=false;
                throw failure(result.data);
            }
            const expected={path:destination,bytes:bytes.length,sha256};
            assert(running && isDeepStrictEqual(result.data,expected) && isDeepStrictEqual(result.changedFiles,[name]) &&
                result.evidence.some(entry=>entry.kind===operation.kind && entry.operationId===operationId &&
                    entry.targetId===target.id && entry.workspace===workspace && entry.outputSha256===sha256),
                409,'UPLOAD_UNCERTAIN','Missing upload receipt.');
            store.put('file-operation',{...receipt,status:'succeeded'});
            running=false;
            await scope.validate();
            return expected;
        } catch (error) {
            if (running) {
                store.put('file-operation',{...receipt,status:'uncertain'});
                throw new AppError(409,'UPLOAD_UNCERTAIN','Verify the destination before retrying. Receipt '+operationId);
            }
            if (error instanceof Error && error.message.includes('Runner capabilities'))
                throw new AppError(409,'RUNNER_UPLOAD_REQUIRED','Update the runner to upload files on this server.');
            if (error instanceof RemoteExecutionUncertainError) throw failure(undefined);
            throw error;
        }
    } catch (error) {
        if (error instanceof AppError) throw error;
        if (error instanceof WorkspaceQuarantinedError) throw new AppError(409,error.code,error.message);
        throw failure(undefined);
    } finally { releaseFence?.(); unlock(); }
}
