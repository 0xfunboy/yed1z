import { randomUUID } from 'node:crypto';
import type { Writable } from 'node:stream';
import { isDeepStrictEqual } from 'node:util';
import { describeFile } from '../media/files.ts';
import { assert } from '../util.ts';
import { RUNNER_APPROVAL_MS } from './approval-window.ts';
import { assetApproval, type AssetDelivery, type AssetExportRequest, type AssetTransfer, type ResolvedAsset } from './asset-export.ts';
import type { ExecutionTarget } from './types.ts';
import { uploadApproval, type UploadRequest, type UploadTransfer } from './explorer-upload.ts';
import { sha256 } from './workspace.ts';

export const ASSET_TRANSFER = 'asset-export-v1';
const chunkSize = 192 * 1024;
type Frame = Record<string,unknown>;

// These are hints for the chat tool registry. Every transfer still negotiates
// the capability with the actual runner, before transmitting even metadata.
const negotiated = new WeakMap<ExecutionTarget,string>();
function binding(t:ExecutionTarget) {
    return JSON.stringify([t.id,t.nodeId,t.sshHost,t.sshPort,t.workspaceRoot,t.remoteRunner,t.remoteNode,t.remoteConfig,t.runnerGeneration]);
}
export function observeAssetSupport(target:ExecutionTarget,capabilities:unknown[]) {
    if (capabilities.includes(ASSET_TRANSFER)) negotiated.set(target,binding(target));
    else negotiated.delete(target);
}
export function supportsAssetExport(target:ExecutionTarget):boolean {
    return target.kind==='local' || (target.kind==='editor' ? target.editorAssetExport===true : negotiated.get(target)===binding(target));
}

/** Each intent has a separate capability and approval. The one-shot runner
 * receives bytes over stdin, never in argv, the journal or the initial request. */
export class AssetSender {
    readonly intent:AssetTransfer|UploadTransfer;
    private readonly request:AssetExportRequest|UploadRequest;
    private readonly read:ResolvedAsset['read'];
    private requested=false;
    confirmed=false;
    constructor(request:AssetExportRequest|UploadRequest,read:ResolvedAsset['read']) {
        this.request=request;
        this.read=read;
        if (request.operation.kind==='receive-upload') { this.intent=request.operation; return; }
        const {jobId,file,path,manifest}=request.operation;
        this.intent={kind:'receive-asset',workspaceRoot:request.target.workspaceRoot,jobId,file,path,
            ...(manifest && {manifestSha256:sha256(manifest)})};
    }

    async transfer(frame:Frame,input:Writable,approve:AssetExportRequest['approve']) {
        const {target,operation,operationId,workspace,signal,assertWritable}=this.request;
        const id=frame.id;
        assert(!this.requested && typeof id==='string' && /^[a-f0-9-]{36}$/.test(id) && frame.operationId===operationId &&
            frame.workspace===(workspace ?? '.') && frame.targetId===target.id && frame.workspaceRoot===this.intent.workspaceRoot,
            409,'MEDIA_TARGET','Richiesta di esportazione non valida.');
        this.requested=true;
        const approval=operation.kind==='receive-upload'
            ? uploadApproval(operation,target.id,workspace ?? '.',frame.identity)
            : assetApproval(operation,target.id,workspace ?? '.',frame.identity);
        const withdrawn=()=>{
            signal.throwIfAborted();
            input.write(JSON.stringify({type:'asset-decision',id,approved:false,withdrawn:true})+'\n');
        };
        const authorized=async()=>{
            signal.throwIfAborted();
            try { await assertWritable!(); }
            catch { return false; }
            signal.throwIfAborted();
            return true;
        };
        if (!await authorized()) return withdrawn();
        if (!await approve(approval)) {
            input.write(JSON.stringify({type:'asset-decision',id,approved:false})+'\n');
            return;
        }
        // A revocation after approval must release the runner's journal with
        // a definite non-write. Only the final decision permits publication.
        if (!await authorized()) return withdrawn();
        let bytes:Buffer;
        try {
            bytes=await this.read();
            if (operation.kind==='receive-upload' ? bytes.length!==operation.file.bytes || sha256(bytes)!==operation.file.sha256
                : !isDeepStrictEqual(describeFile(operation.file.name,bytes,false),operation.file)) return withdrawn();
        } catch { return withdrawn(); }
        if (!await authorized()) return withdrawn();
        for (let offset=0;offset<bytes.length;offset+=chunkSize) {
            signal.throwIfAborted();
            const base64=bytes.toString('base64',offset,offset+chunkSize);
            const line=JSON.stringify({type:'asset-chunk',id,offset,base64})+'\n';
            // Await the write to bound memory even on a slow SSH connection.
            await new Promise<void>((resolve,reject)=>input.write(line,error=>error?reject(error):resolve()));
        }
        if (!await authorized()) return withdrawn();
        this.confirmed=true;
        input.write(JSON.stringify({type:'asset-decision',id,approved:true,digest:approval.digest,manifest:operation.kind==='receive-upload' ? undefined : operation.manifest})+'\n');
    }
}

export class AssetReceiver {
    private handler?:(frame:Frame)=>void;
    accept(frame:Frame) {
        if (!this.handler) throw new Error('Unexpected asset frame.');
        this.handler(frame);
    }

    // Both publishers validate their own size limit and destination before
    // accepting any bytes. Only Explorer can create an empty file.
    receive(operation:AssetTransfer|UploadTransfer,target:ExecutionTarget,workspace:string,operationId:string,identity:string,
        signal:AbortSignal,send:(frame:Frame)=>void):Promise<AssetDelivery|undefined> {
        signal.throwIfAborted();
        return new Promise((resolve,reject)=>{
            const id=randomUUID(),size=operation.file.bytes;
            let bytes=operation.kind==='receive-upload' && size===0 ? Buffer.alloc(0) : undefined, offset=0;
            const cleanup=()=>{
                clearTimeout(timer);
                signal.removeEventListener('abort',cancel);
                this.handler=undefined;
            };
            const cancel=()=>{cleanup();resolve(undefined);};
            const timer=setTimeout(cancel,RUNNER_APPROVAL_MS);
            signal.addEventListener('abort',cancel,{once:true});
            this.handler=frame=>{
                try {
                    if (frame.id!==id) throw new Error('Invalid asset correlation.');
                    if (frame.type==='asset-chunk') {
                        const expected=Math.min(chunkSize,size-offset);
                        if (!expected || offset!==frame.offset || typeof frame.base64!=='string' ||
                            frame.base64.length!==4*Math.ceil(expected/3)) throw new Error('Invalid asset chunk.');
                        const chunk=Buffer.from(frame.base64,'base64');
                        if (chunk.length!==expected || chunk.toString('base64')!==frame.base64) throw new Error('Invalid asset encoding.');
                        bytes ??= Buffer.alloc(size);
                        chunk.copy(bytes,offset);
                        offset+=chunk.length;
                        return;
                    }
                    if (frame.type!=='asset-decision') throw new Error('Invalid asset response.');
                    if (frame.approved===false) {
                        if (frame.withdrawn===true)throw new Error('Autorizzazione o risultato multimediale cambiato. Nessun file salvato.');
                        return cancel();
                    }
                    const manifest=frame.manifest;
                    if (frame.approved!==true || !bytes || offset!==size || (manifest!==undefined && typeof manifest!=='string'))
                        throw new Error('Incomplete asset transfer.');
                    if(operation.kind==='receive-upload' && manifest!==undefined) throw new Error('Unexpected upload manifest.');
                    const approved=operation.kind==='receive-upload' ? uploadApproval(operation,target.id,workspace,identity)
                        : assetApproval({kind:'export-asset',file:operation.file,path:operation.path,jobId:operation.jobId,manifest},target.id,workspace,identity);
                    if (approved.digest!==frame.digest) throw new Error('Asset approval mismatch.');
                    cleanup();
                    resolve({bytes,manifest});
                } catch(error) { cleanup();reject(error); }
            };
            send({type:'asset-request',id,operationId,targetId:target.id,workspaceRoot:target.workspaceRoot,workspace,identity});
        });
    }
}
