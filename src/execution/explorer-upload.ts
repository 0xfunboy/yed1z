import { lstat } from 'node:fs/promises';
import { MAX_EXPLORER_UPLOAD_BYTES } from '../shared/explorer-upload.ts';
import { AppError, assert, now } from '../util.ts';
import type { AssetDelivery } from './asset-export.ts';
import type { ExecutionRequest, ExecutionResult } from './types.ts';
import { assertUploadDestination, createUploadFile } from './upload-file.ts';
import { directoryIdentity, machineFingerprint } from './workbench-fs.ts';
import { sha256, workspaceRoot } from './workspace.ts';
import { assertNarrowWorkspace } from './workspace-scope.ts';

export const UPLOAD_CAPABILITY='workbench-upload-v1';
export interface UploadTransfer {
    kind:'receive-upload';
    workspaceRoot:string;
    parent:string;
    path:string;
    boundedPath:true;
    machineIdentity:string;
    directoryIdentity:string;
    file:{bytes:number;sha256:string};
}
export type UploadRequest=Omit<ExecutionRequest,'operation'> & {operation:UploadTransfer};

export function uploadApproval(operation:UploadTransfer,targetId:string,workspace:string,identity:unknown) {
    assertUploadDestination(operation.parent,operation.path);
    assert(typeof identity==='string' && /^[a-f0-9]{64}$/u.test(identity) && identity===operation.directoryIdentity,
        409,'WORKSPACE_CHANGED','The destination folder changed.');
    const {file}=operation;
    assert(Object.keys(operation).every(key=>['kind','workspaceRoot','parent','path','boundedPath','machineIdentity','directoryIdentity','file'].includes(key)) &&
        operation.boundedPath===true && Number.isSafeInteger(file?.bytes) && Object.keys(file).every(key=>key==='bytes' || key==='sha256') && file.bytes>=0 &&
        file.bytes<=MAX_EXPLORER_UPLOAD_BYTES && typeof file.sha256==='string' && /^[a-f0-9]{64}$/u.test(file.sha256),
        400,'UPLOAD_DATA','Invalid upload metadata.');
    const detail=JSON.stringify([UPLOAD_CAPABILITY,targetId,workspace,operation.workspaceRoot,operation.parent,
        operation.machineIdentity,identity,operation.path,file.bytes,file.sha256]);
    return {kind:'write' as const,title:'Upload file',detail,targetId,workspace,digest:sha256(detail)};
}

/** Independent checks on the host which will create the file. The durable
 * operation contains the approved size and digest, never the payload. */
export async function publishUpload(request:UploadRequest,deliver:(identity:string)=>Promise<AssetDelivery|undefined>,
    published?:()=>void):Promise<ExecutionResult> {
    const {target,workspace='.',operation,operationId,signal}=request,startedAt=now();
    const check=async()=>{
        signal.throwIfAborted();
        assert(target.kind==='local' && target.workspaceRoot===operation.workspaceRoot && operationId &&
            /^upload_[a-f0-9]{32}$/u.test(operationId) && request.assertWritable,409,'WORKSPACE_CHANGED','Upload target mismatch.');
        await request.assertWritable();
        await assertNarrowWorkspace(target,workspace,operation);
        const parent=await workspaceRoot(target.workspaceRoot,workspace);
        assert(parent===operation.parent && await machineFingerprint()===operation.machineIdentity &&
            directoryIdentity(await lstat(parent))===operation.directoryIdentity,409,'WORKSPACE_CHANGED','The upload destination changed.');
    };
    try {
        uploadApproval(operation,target.id,workspace,operation.directoryIdentity);
        await check();
        const delivery=await deliver(operation.directoryIdentity);
        assert(delivery && delivery.manifest===undefined && delivery.bytes.length===operation.file.bytes,
            403,'FORBIDDEN','Upload authorization or content changed.');
        const data=await createUploadFile(operation.parent,operation.path,delivery.bytes,operation.file.sha256,check,signal);
        published?.();
        return {ok:true,output:'File uploaded.',data,changedFiles:[operation.path],evidence:[
            {kind:operation.kind,operationId,targetId:target.id,workspace,startedAt,finishedAt:now(),outputSha256:data.sha256}
        ]};
    } catch (error) {
        if (error instanceof AppError && error.code==='UPLOAD_UNCERTAIN') { published?.(); throw error; }
        const code=error instanceof AppError ? error.code : 'UPLOAD_FAILED';
        return {ok:false,output:'Upload failed.',data:{code},evidence:[]};
    }
}
