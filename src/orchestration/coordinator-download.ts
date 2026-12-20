import { constants, linkSync, lstatSync, readFileSync, readdirSync, renameSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdir, open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Run } from '../contracts.ts';
import { checkDownload, coordinatorDownloads, DOWNLOAD_FREE_RESERVE, DOWNLOAD_MAX_BYTES, transfer,
    type DownloadOperation, type DownloadPrefix } from '../execution/download.ts';
import type { ExecutionRequest, ExecutionTarget } from '../execution/types.ts';
import { sha256 } from '../execution/workspace.ts';

// One coordinator owns this state directory. A browser session owns neither
// the transfer nor the partial file. Only a fresh authorized operation with
// the same digest, conversation and physical directory can reuse a prefix.
const active=new Map<string,number>();
const day=86_400_000;
function ensure(value:unknown,message='Impossibile verificare il parziale. Nessun file pubblicato.'):asserts value {
    if(!value)throw Object.assign(new Error(message),{name:'DownloadStageError'});
}
function remove(name:string) {
    try { unlinkSync(name); } catch(error) { if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error; }
}
function sweep(root:string,keep:string) {
    const rows=readdirSync(root).filter(name=>/^[a-f0-9]{64}\.part$/u.test(name))
        .map(name=>path.join(root,name)).filter(file=>file!==keep && !active.has(file))
        .map(file=>({file,info:lstatSync(file)})).sort((a,b)=>b.info.mtimeMs-a.info.mtimeMs);
    let bytes=0;
    for(const [i,{file,info}] of rows.entries()) {
        bytes+=info.size;
        if(i<64 && bytes<=2*DOWNLOAD_MAX_BYTES && Date.now()-info.mtimeMs<=day) continue;
        remove(file);remove(file+'.json');remove(file+'.next');
    }
}

export function localStage(directory:string,target:ExecutionTarget,intent:{workspace:string;request:DownloadOperation},
    run:Pick<Run,'ownerId'|'projectId'|'conversationId'>,signal:AbortSignal,authorize:()=>Promise<void>,
    progress:(message:string)=>void,send?:Parameters<typeof transfer>[4]):NonNullable<ExecutionRequest['stageDownload']> {
    return async (identity,folder)=>{
        const {workspace,request:op}=intent;
        ensure(coordinatorDownloads(target) && op.sha256 && run.ownerId && run.projectId && run.conversationId);
        checkDownload(target,op);
        const root=path.join(directory,'download-stages');
        await mkdir(root,{mode:0o700,recursive:true});
        ensure(await realpath(root)===root && !((await stat(root)).mode&0o077));
        ensure((await stat(folder)).dev===(await stat(root)).dev,
            'Lo stato privato del coordinatore e la destinazione devono essere sullo stesso volume.');
        const key=sha256(JSON.stringify([run.ownerId,run.projectId,run.conversationId,target.nodeId,target.id,
            target.workspaceRoot,workspace,identity,op.path,op.url,op.sha256,op.policyDigest]));
        const file=path.join(root,key+'.part'),meta=file+'.json';
        let last=0;
        while(active.size>=2 || active.has(file)) {
            if(Date.now()-last>=15_000) {
                await authorize();
                progress('Download '+op.path+' · in attesa di uno spazio libero');
                last=Date.now();
            }
            await wait(1000,undefined,{signal});
        }
        active.set(file,0);
        const revoked=new AbortController();
        const lifetime=AbortSignal.any([signal,revoked.signal]);
        let checking=false,handedOff=false;
        const timer=setInterval(async()=>{
            if(checking) return;
            checking=true;
            try { await authorize(); } catch {revoked.abort();} finally {checking=false;}
        },10_000);
        try {
            await authorize();
            lifetime.throwIfAborted();
            sweep(root,file);
            let prefix:DownloadPrefix={bytes:0,sha256:sha256('')};
            const prior=lstatSync(file,{throwIfNoEntry:false});
            if(prior) {
                ensure(prior.isFile() && prior.nlink===1);
                const checkpoint=lstatSync(meta,{throwIfNoEntry:false});
                if(checkpoint?.isFile() && checkpoint.nlink===1 && checkpoint.size<=2048 && Date.now()-prior.mtimeMs<=day)
                    prefix=JSON.parse(readFileSync(meta,'utf8'));
                if(!prefix.bytes) { remove(meta);remove(file); }
            } else remove(meta);
            const handle=await open(file,constants.O_RDWR|constants.O_APPEND|constants.O_NOFOLLOW|constants.O_NONBLOCK|
                (prefix.bytes ? 0 : constants.O_CREAT|constants.O_EXCL),0o600);
            try {
                const before=await handle.stat();
                ensure(before.isFile() && before.nlink===1);
                if(prefix.bytes) progress('Download '+op.path+' · verifica di '+prefix.bytes+' byte prima della ripresa');
                const result=await transfer({signal:lifetime,target,workspace,operation:op,approve:async()=>false,
                    onEvent:e=>{if(e.message) progress(e.message);}},op,handle,root,send,{
                    prefix,save(next) {
                        lifetime.throwIfAborted();
                        remove(file+'.next');
                        writeFileSync(file+'.next',JSON.stringify(next),{flag:'wx',mode:0o600});
                        renameSync(file+'.next',meta);
                    },
                    reserve(through,written) {
                        const disk=statfsSync(root);
                        let free=disk.bsize*disk.bavail-DOWNLOAD_FREE_RESERVE;
                        for(const [other,bytes] of active) if(other!==file) free-=bytes;
                        if(through-written>free) return false;
                        active.set(file,Math.max(0,through-written));
                        return true;
                    }
                });
                ensure(result.sha256===op.sha256);
                await authorize();
                lifetime.throwIfAborted();
                await handle.close();
                progress('Download '+op.path+' · verifica SHA-256 su disco · '+result.bytes+' byte');
                handedOff=true;
                return {file,bytes:result.bytes,confirm:async()=>{
                    lifetime.throwIfAborted();
                    await authorize();
                },release:()=>{clearInterval(timer);active.delete(file);},publish(destination) {
                    lifetime.throwIfAborted();
                    linkSync(file,destination);
                    remove(meta);
                }};
            } catch(error) {
                // A failed integrity check is never a resumable checkpoint.
                if (error instanceof Error && /impronta|SHA-256 non corrispondente|parziale (?:non valido|incompleto)/iu.test(error.message)) {
                    remove(meta);remove(file);
                }
                throw error;
            } finally {if(!handedOff) await handle.close();}
        } finally { if(!handedOff) { clearInterval(timer);active.delete(file); } }
    };
}
