import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, unlink } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import type { MediaFile } from '../media-contracts.ts';
import { describeFile } from '../media/files.ts';
import { assert } from '../util.ts';
import type { ExecutionRequest, ExecutionResult } from './types.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import { assertNarrowWorkspace } from './workspace-scope.ts';
import { relativePath, sha256, Workspace, workspaceRoot } from './workspace.ts';

/** The coordinator resolves the receipt. Neither the bytes nor the manifest
 * come from tool arguments. SSH admission uses only their metadata and hashes. */
export interface AssetExportOperation {
    kind:'export-asset';
    path:string;
    jobId:string;
    file:MediaFile;
    manifest?:string;
}
export type AssetExportRequest = Omit<ExecutionRequest,'operation'> & {operation:AssetExportOperation};
export interface ResolvedAsset { operation:AssetExportOperation; read:()=>Promise<Buffer> }
export type AssetTransfer = Omit<AssetExportOperation,'kind'|'manifest'> & {
    kind:'receive-asset'; workspaceRoot:string; manifestSha256?:string;
};
export interface AssetDelivery { bytes:Buffer; manifest?:string }

// The coordinator checks a proposed destination before scheduling generation.
// The authorized executor checks the same rules against the actual receipt.
export function assetDestination(destination:string,extension:string) {
    const name=relativePath(destination);
    assert(name.length<=2048 && path.posix.normalize(name)===name && !workbenchProtectedPath(name) &&
        path.posix.extname(name).toLowerCase()==='.'+extension && !/[:<>?"|*\x00-\x1f\x7f]/u.test(name) &&
        !name.split('/').some(part=>/[. ]$/u.test(part)||/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)),
        403,'WORKSPACE_PATH','Scegli un percorso relativo valido e mantieni l’estensione originale.');
    return name;
}

function outputs(op:AssetExportOperation|AssetTransfer) {
    assert(typeof op.jobId==='string' && /^media_[a-f0-9]{32,64}$/u.test(op.jobId) &&
        typeof op.file?.name==='string' && typeof op.file.sha256==='string' &&
        /^[a-zA-Z0-9_-]{1,80}\.(png|glb|mp4|ogv|zip)$/u.test(op.file.name) &&
        Number.isSafeInteger(op.file.bytes) && op.file.bytes>0 && op.file.bytes<=64*1024**2 && /^[a-f0-9]{64}$/u.test(op.file.sha256) &&
        (op.kind==='receive-asset' ? op.manifestSha256===undefined || typeof op.manifestSha256==='string' && /^[a-f0-9]{64}$/u.test(op.manifestSha256)
            : op.manifest===undefined || typeof op.manifest==='string' && op.manifest.length>0 && Buffer.byteLength(op.manifest)<=64*1024),
        400,'MEDIA_OUTPUT','Ricevuta multimediale non valida.');
    const name=assetDestination(op.path,path.posix.extname(op.file.name).slice(1));
    const manifestSha256=op.kind==='receive-asset' ? op.manifestSha256 : op.manifest && sha256(op.manifest);
    return [{path:name,beforeSha256:null,sha256:op.file.sha256},...(manifestSha256 ? [
        {path:name+'.manifest.json',beforeSha256:null,sha256:manifestSha256}
    ]:[])];
}

/** The coordinator recomputes the entire proposal with the parent identity
 * attested by the executor. The confirmed dispatch must reproduce that digest. */
export function assetApproval(op:AssetExportOperation,targetId:string,workspace:string,identity:unknown){
    assert(typeof identity==='string' && /^[a-f0-9]{64}$/u.test(identity),409,'EDITOR_APPROVAL','Identità di destinazione non valida.');
    const files=outputs(op);
    const detail=['Destinazione '+targetId,'Workspace '+workspace,'Cartella '+identity,
        'Generazione '+op.jobId+' / '+op.file.name+' ('+op.file.bytes+' byte)',
        ...files.map(file=>'Crea '+file.path+' · SHA256 '+file.sha256),...(op.manifest ? [op.manifest]:[])].join('\n');
    return {kind:'write' as const,title:'Esporta '+op.path,detail,targetId,
        workspace,digest:sha256(detail)};
}

export async function executeAssetExport(request:Omit<ExecutionRequest,'operation'>,resolve:()=>ResolvedAsset,
    remote?:(request:AssetExportRequest,read:ResolvedAsset['read'])=>Promise<ExecutionResult>):Promise<ExecutionResult>{
    const {target,operationId,assertWritable}=request;
    assert(operationId && assertWritable && (target.kind==='local' || target.kind==='ssh' && target.sshHost && remote ||
        target.kind==='editor' && target.editorAssetExport && target.editorExport),
        403,'MEDIA_TARGET','Esportazione non disponibile. Verifica la cartella e aggiorna il runner o l’estensione di VS Code.');
    await assertWritable();
    const {operation,read}=resolve();
    const files=outputs(operation);
    const checked:AssetExportRequest={...request,operation,assertWritable:async()=>{
        await assertWritable();
        assert(isDeepStrictEqual(operation,resolve().operation),409,'MEDIA_CHANGED','Il risultato è cambiato durante la conferma.');
    }};
    const result=target.kind==='editor' ? await target.editorExport!(checked)
        : target.kind==='ssh' ? await remote!(checked,read) : await createAssetFiles(checked,read);
    if(result.ok)assert(isDeepStrictEqual(result.changedFiles,files.map(file=>file.path)) &&
        isDeepStrictEqual(result.data,{fileChanges:files}) &&
        result.evidence.some(e=>e.kind===operation.kind && e.operationId===operationId && e.targetId===target.id &&
            e.workspace===(request.workspace ?? '.') && e.outputSha256===sha256(result.output)),
        409,'EXECUTION_UNCERTAIN','Ricevuta di esportazione incompleta. Controlla la cartella prima di procedere.');
    return result;
}

/** One approval binds the generation, file hashes, names, and identity of
 * the nearest existing parent. Never replace or delete a destination, even
 * after a race. A failure after publication propagates as an uncertain write. */
export function createAssetFiles(request:AssetExportRequest,read:ResolvedAsset['read']):Promise<ExecutionResult>{
    return publishAsset(request,async identity=>{
        const approval=assetApproval(request.operation,request.target.id,request.workspace ?? '.',identity);
        if(!await request.approve(approval))return;
        request.signal.throwIfAborted();
        await request.assertWritable!();
        return {bytes:await read(),manifest:request.operation.manifest};
    });
}

export async function publishAsset(request:Omit<ExecutionRequest,'operation'> & {operation:AssetExportOperation|AssetTransfer},
    deliver:(identity:string)=>Promise<AssetDelivery|undefined>,beforeEffect?:()=>void):Promise<ExecutionResult>{
    const {target,operation:op,signal,operationId,assertWritable}=request;
    const files=outputs(op),startedAt=new Date().toISOString();
    assert(target.kind==='local' && assertWritable && operationId,403,'MEDIA_TARGET','Destinazione non autorizzata.');
    const check=async()=>{
        signal.throwIfAborted();
        await assertWritable();
        for(const file of files)await assertNarrowWorkspace(target,request.workspace,{kind:'write',boundedPath:true,path:file.path,content:''});
        signal.throwIfAborted();
    };
    await check();
    const root=await workspaceRoot(target.workspaceRoot,request.workspace),ws=new Workspace(root,signal);
    const rootId=directoryIdentity(await lstat(root));
    const parent=path.posix.dirname(op.path);
    const inspect=async()=>{
        assert(await workspaceRoot(target.workspaceRoot,request.workspace)===root && directoryIdentity(await lstat(root))===rootId,
            409,'MEDIA_FOLDER','La cartella del progetto è cambiata.');
        for(const file of files){
            const destination=await ws.resolve(file.path,true);
            const stat=await lstat(destination).catch(error=>{if(error.code!=='ENOENT')throw error;});
            assert(!stat,409,'MEDIA_EXISTS','Destinazione già esistente. Scegli un nuovo nome per il file e il manifest.');
        }
        let current=parent;
        while(true){
            try{
                const stat=await lstat(await ws.resolve(current));
                assert(stat.isDirectory(),409,'MEDIA_FOLDER','Scegli una cartella di destinazione.');
                return sha256(JSON.stringify([current,directoryIdentity(stat)]));
            }catch(error){
                if(current==='.' || (error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
                current=path.posix.dirname(current);
            }
        }
    };
    const identity=await inspect();
    const delivery=await deliver(identity);
    if(!delivery)return {ok:false,denied:true,evidence:[],output:'Esportazione non approvata.',data:{identity}};
    const {bytes,manifest}=delivery;
    assert(isDeepStrictEqual(outputs({kind:'export-asset',path:op.path,jobId:op.jobId,file:op.file,manifest}),files),
        409,'MEDIA_DIGEST','Manifest diverso dalla ricevuta originale.');
    assert(isDeepStrictEqual(describeFile(op.file.name,bytes,false),op.file),409,'MEDIA_DIGEST','File diverso dalla ricevuta originale.');
    await check();
    assert(await inspect()===identity,409,'MEDIA_FOLDER','La cartella è cambiata durante l’approvazione.');
    const destinationFolder=await ws.resolve(parent,true);
    signal.throwIfAborted();
    beforeEffect?.();
    await mkdir(destinationFolder,{recursive:true,mode:0o700});
    const folder=await ws.resolve(parent),folderId=directoryIdentity(await lstat(folder));
    const contents=[bytes,...(manifest ? [Buffer.from(manifest)]:[])];
    const staged:Array<{name:string;identity:string;destination:string}>=[];
    try {
        for(const [index,file] of files.entries()){
            signal.throwIfAborted();
            const destination=await ws.resolve(file.path,true);
            const name=path.join(folder,'.yed1z-'+randomUUID()+'.tmp');
            const handle=await open(name,'wx',0o600);
            try{
                staged.push({name,identity:directoryIdentity(await handle.stat()),destination});
                await handle.writeFile(contents[index],{signal});
                await handle.sync();
            }finally{await handle.close();}
        }
        await check();
        for(const file of staged){
            signal.throwIfAborted();
            const stat=await lstat(file.name);
            assert(await ws.resolve(parent)===folder && directoryIdentity(await lstat(folder))===folderId &&
                directoryIdentity(stat)===file.identity && stat.nlink===1 && stat.isFile(),409,'MEDIA_CHANGED','Destinazione cambiata.');
            await link(file.name,file.destination);
        }
    } finally {
        for(const file of staged){
            const stat=await lstat(file.name).catch(()=>undefined);
            if(stat && directoryIdentity(stat)===file.identity)await unlink(file.name);
        }
    }
    for(const [index,file] of files.entries()){
        const handle=await open(await ws.resolve(file.path),constants.O_RDONLY|constants.O_NONBLOCK|(constants.O_NOFOLLOW ?? 0));
        try {
            const stat=await handle.stat();
            assert(stat.isFile() && stat.nlink===1 && directoryIdentity(stat)===staged[index].identity &&
                stat.size===contents[index].length,409,'EXECUTION_UNCERTAIN','File esportato non verificabile.');
            const digest=createHash('sha256');
            signal.throwIfAborted();
            for await(const chunk of handle.createReadStream({signal,autoClose:false,end:stat.size-1}))digest.update(chunk);
            const saved=await lstat(await ws.resolve(file.path));
            assert(directoryIdentity(saved)===staged[index].identity && saved.nlink===1 && saved.ctimeMs===stat.ctimeMs &&
                digest.digest('hex')===file.sha256,409,'EXECUTION_UNCERTAIN','Contenuto esportato non verificabile.');
        }finally{await handle.close();}
    }
    const output=files.map(file=>`Creato ${file.path} · SHA256 ${file.sha256}`).join('\n');
    return {ok:true,output,data:{fileChanges:files},changedFiles:files.map(file=>file.path),
        evidence:[{kind:'export-asset',operationId,targetId:target.id,workspace:request.workspace ?? '.',startedAt,
            finishedAt:new Date().toISOString(),outputSha256:sha256(output)}]};
}
