import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { constants } from 'node:fs';
import { link, lstat, open, statfs, unlink, type FileHandle } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { pinnedFetch } from '../adapters/vendor/providers/transport.ts';
import { publicDocumentUrl, isPublicDocumentAddress } from '../public-web-fetch.ts';
import type { ExecutionRequest, ExecutionResult, ExecutionTarget, ToolDefinition } from './types.ts';
import { relativePath, sha256, type Workspace } from './workspace.ts';
import { workbenchProtectedPath, directoryIdentity } from './workbench-fs.ts';

export interface DownloadOperation {
    kind:'download';
    url:string;
    path:string;
    sha256?:string;
    policyDigest:string;
}
export const downloadTool:ToolDefinition = {
    name:'download_file',
    description:'Download one public HTTPS file into the selected workspace. Use an existing parent directory and a NEW file path. No credentials, execution or overwrite. Prefer a pinned revision and include sha256 when published. Wait for the verified receipt.',
    parameters:{type:'object',additionalProperties:false,required:['url','path'],properties:{
        url:{type:'string',minLength:10,maxLength:2000,description:'Public HTTPS URL without credentials, query or fragment'},
        path:{type:'string',minLength:1,maxLength:2048,description:'New relative path, including filename'},
        sha256:{type:'string',pattern:'^[a-fA-F0-9]{64}$',description:'Optional expected SHA-256 from the publisher'}
    }}
};
export const DOWNLOAD_MAX_BYTES = 256 * 1024 ** 3;
export const DOWNLOAD_DURATION_MS = 7 * 24 * 3600_000;
const reserve = 4 * 1024 ** 3;
const hex = /^[a-f0-9]{64}$/u;
class DownloadError extends Error {}
function check(ok:unknown, message:string):asserts ok { if (!ok) throw new DownloadError(message); }

export function downloadPolicy(target:ExecutionTarget):string {
    const hosts = target.workspaceDownloadHosts;
    check(Array.isArray(hosts) && hosts.length && hosts.length<=32 &&
        hosts.every(h=>typeof h==='string' && /^[a-z0-9.-]{3,253}$/u.test(h) && publicDocumentUrl('https://'+h)?.hostname===h),
        'Download non configurato per questa destinazione.');
    return sha256(JSON.stringify([target.id,target.workspaceRoot,[...hosts].sort()]));
}

function source(target:ExecutionTarget, raw:string, redirect=false) {
    // CDN redirects can include signed parameters. They stay in memory and are
    // never copied to a receipt, to a different host as headers or to the model.
    let url:URL;
    try { url = new URL(raw); } catch { throw new DownloadError('URL di download non valido.'); }
    check(!url.username && !url.password && !url.port && url.protocol==='https:' && !url.hash &&
        (redirect ? raw.length<=16384 && publicDocumentUrl(url.origin) : !url.search && publicDocumentUrl(raw)) &&
        target.workspaceDownloadHosts?.includes(url.hostname),'Origine HTTPS non autorizzata per i download di questo server.');
    return url;
}
export function checkDownload(target:ExecutionTarget, op:DownloadOperation) {
    check(op.policyDigest===downloadPolicy(target),'Configurazione del download cambiata.');
    check(typeof op.url==='string' && typeof op.path==='string' && op.path.length<=2048 &&
        !/[\x00-\x1f\x7f]/u.test(op.url+op.path) && !op.path.split('/').some(s=>!s||s.startsWith('.')) &&
        relativePath(op.path)===op.path && !workbenchProtectedPath(op.path),'Percorso di download non valido.');
    check(op.sha256===undefined || typeof op.sha256==='string' && hex.test(op.sha256),'SHA-256 atteso non valido.');
    return source(target,op.url);
}
export function downloadApproval(target:ExecutionTarget, workspace:string, op:DownloadOperation) {
    const detail=['Server '+target.id,'Cartella '+workspace,'Origine '+op.url,'Nuovo file '+op.path,
        'SHA-256 '+(op.sha256 ?? 'calcolato al termine'),'Massimo 256 GiB. Il file non verrà eseguito.'].join('\n');
    return {kind:'write' as const,targetId:target.id,workspace,title:'Scarica '+op.path,detail,digest:sha256(detail)};
}
async function resolvePublic(host:string) {
    const addresses=await lookup(host,{all:true,verbatim:true});
    check(addresses.length && addresses.length<=128 && addresses.every(a=>isIP(a.address)===a.family && isPublicDocumentAddress(a.address)),
        'Il download richiede un indirizzo pubblico.');
    return addresses;
}

async function transfer(request:ExecutionRequest, op:DownloadOperation, handle:FileHandle, folder:string, send:typeof pinnedFetch) {
    const hash=createHash('sha256');
    const deadline=AbortSignal.timeout(DOWNLOAD_DURATION_MS);
    // Coalesce small TLS frames while keeping a fixed memory bound. Retain the
    // pending tail across a validated range retry, just like the running hash.
    const buffer=Buffer.allocUnsafe(512*1024);
    let used=0;
    const flush=async()=>{
        if (!used) return;
        await handle.writeFile(buffer.subarray(0,used)).catch(()=>{throw new DownloadError('Scrittura sul disco non riuscita.');});
        used=0;
    };
    let bytes=0, expected=op.sha256, total:number|undefined, validator:string|undefined, lastEvent=0;
    for(let attempt=0;;attempt++) {
        const idle=new AbortController();
        const signal=AbortSignal.any([request.signal,deadline,idle.signal]);
        const timer=setTimeout(()=>idle.abort(),90_000);
        let response:Response|undefined;
        try {
            let url=checkDownload(request.target,op);
            for (let hop=0;;hop++) {
                response=await send(url,{signal,redirect:'manual',headers:{'User-Agent':'YED1Z-workspace',
                    ...(bytes ? {Range:'bytes='+bytes+'-',...(validator && {'If-Range':validator})} : {})}},{resolve:resolvePublic,boundedBody:true});
                timer.refresh();
                if (![301,302,303,307,308].includes(response.status)) break;
                const location=response.headers.get('location');
                check(hop<5 && location,'Troppi reindirizzamenti o indirizzo mancante.');
                // Hugging Face returns the content digest on its public LFS redirect.
                const linked=url.hostname==='huggingface.co' && response.headers.get('x-linked-etag')?.replace(/^"|"$/gu,'');
                if (linked && hex.test(linked)) {
                    check(!expected || expected===linked,'SHA-256 della fonte diverso da quello richiesto.');
                    expected=linked;
                }
                await response.body?.cancel();
                url=source(request.target,new URL(location,url).href,true);
            }
            if ([408,429,500,502,503,504].includes(response.status) && attempt<2) throw new Error('Temporary service error');
            check(response.status===(bytes ? 206 : 200) && response.body,'Download non riuscito (HTTP '+response.status+').');
            const length=response.headers.get('content-length');
            const etag=response.headers.get('etag');
            if (bytes) {
                const range=/^bytes (\d+)-(\d+)\/(\d+)$/u.exec(response.headers.get('content-range')??'');
                check(range && Number(range[1])===bytes && Number(range[2])+1===Number(range[3]) &&
                    (!total || total===Number(range[3])) && (!validator || validator===etag),'La fonte è cambiata durante la ripresa.');
                total=Number(range[3]);
            } else {
                total=length===null ? undefined : Number(length);
                validator=etag && /^"[^"]+"$/u.test(etag) ? etag : undefined;
            }
            const disk=await statfs(folder);
            const limit=Math.min(DOWNLOAD_MAX_BYTES,bytes+disk.bavail*disk.bsize-reserve);
            check(limit>bytes && (total===undefined || Number.isSafeInteger(total) && total>0 && total<=limit),
                'File troppo grande, vuoto o spazio insufficiente. Sono riservati 4 GiB liberi.');
            let nextSpaceCheck=bytes+64*1024**2;
            const reader=response.body.getReader();
            try {
                for (;;) {
                    const {value:chunk,done}=await reader.read();
                    if (done) break;
                    timer.refresh();
                    signal.throwIfAborted();
                    check(bytes+chunk.byteLength<=(total ?? limit),'La risposta supera la dimensione consentita.');
                    if (bytes>=nextSpaceCheck) {
                        const space=await statfs(folder);
                        const pending=used+Math.min((total ?? limit)-bytes,64*1024**2);
                        check(space.bavail*space.bsize>=reserve+pending,'Spazio insufficiente. Sono riservati 4 GiB liberi.');
                        nextSpaceCheck=bytes+64*1024**2;
                    }
                    for (let offset=0;offset<chunk.byteLength;) {
                        const length=Math.min(chunk.byteLength-offset,buffer.length-used);
                        buffer.set(chunk.subarray(offset,offset+length),used);
                        used+=length;
                        offset+=length;
                        if (used===buffer.length) await flush();
                    }
                    hash.update(chunk);
                    bytes+=chunk.byteLength;
                    if (Date.now()-lastEvent>=15_000) {
                        lastEvent=Date.now();
                        request.onEvent?.({type:'execution',targetId:request.target.id,kind:'download',
                            message:'Download '+op.path+' · '+(bytes/1024**2).toFixed(1)+' MiB'+
                                (total ? ' / '+(total/1024**2).toFixed(1)+' MiB · '+(100*bytes/total).toFixed(1)+'%' : '')});
                    }
                }
            } finally { reader.releaseLock(); }
            if (total && bytes!==total) throw new Error('Incomplete body');
            await flush();
            const digest=hash.digest('hex');
            check(bytes>0 && (!expected || digest===expected),'File vuoto o SHA-256 non corrispondente. Nessun file pubblicato.');
            return {bytes,sha256:digest,verified:!!expected,beforeSha256:null};
        } catch(error) {
            if(error instanceof DownloadError) throw error;
            request.signal.throwIfAborted();
            check(attempt<2 && !deadline.aborted && (!bytes || validator || expected),
                'Trasferimento interrotto. Nessun file pubblicato.');
            await wait(1000*(attempt+1),undefined,{signal:request.signal});
        } finally {
            clearTimeout(timer);
            await response?.body?.cancel().catch(()=>{});
        }
    }
}

/** Isolated GET, never a network-enabled shell. No workspace data is uploaded.
 * On Linux pin the directory by descriptor even during a multi-hour transfer. */
export async function executeDownload(request:ExecutionRequest, workspace:Workspace, op:DownloadOperation,
    send:typeof pinnedFetch=pinnedFetch): Promise<ExecutionResult> {
    const startedAt=new Date().toISOString();
    const relative=request.workspace ?? '.';
    let publishing=false,cleanupFailed=false;
    try {
        checkDownload(request.target,op);
        check(process.platform==='linux' && request.target.kind==='local' && request.operationId &&
            request.assertWritable && relative!=='.' && path.posix.normalize(relative)!=='.' && !workbenchProtectedPath(relative),'Scegli una sottocartella autorizzata sul server Linux.');
        const parent=path.dirname(op.path);
        const folder=await workspace.resolve(parent);
        const directory=await open(folder,constants.O_DIRECTORY|constants.O_NOFOLLOW|constants.O_RDONLY);
        try {
            const identity=directoryIdentity(await directory.stat());
            const pinned='/proc/self/fd/'+directory.fd;
            const destination=path.join(pinned,path.basename(op.path));
            const validate=async()=>{
                request.signal.throwIfAborted();
                await request.assertWritable!();
                check(directoryIdentity(await lstat(await workspace.resolve(parent)))===identity,'Cartella di destinazione cambiata.');
                check(!await lstat(destination).catch((e:NodeJS.ErrnoException)=>{if(e.code!=='ENOENT')throw e;}),
                    'Il file esiste già. Scegli un nuovo nome.');
            };
            await validate();
            const approved=await request.approve(downloadApproval(request.target,relative,op));
            request.signal.throwIfAborted();
            if (!approved)
                return {ok:false,denied:true,output:'Download non autorizzato. Non ripetere la richiesta.',evidence:[]};
            await validate();
            request.recordDownloadParent?.(identity);
            const temp=path.join(pinned,'.yed1z-download-'+randomUUID());
            const handle=await open(temp,'wx',0o600);
            try {
                const data=await transfer(request,op,handle,pinned,send);
                await handle.sync();
                await validate();
                const stat=await handle.stat(), entry=await lstat(temp);
                check(stat.ino===entry.ino && stat.dev===entry.dev && stat.nlink===1 && stat.size===data.bytes,
                    'File temporaneo cambiato durante il download.');
                request.signal.throwIfAborted();
                publishing=true;
                await link(temp,destination);
                const output='Scaricato '+op.path+' · '+data.bytes+' byte · SHA-256 '+data.sha256+(data.verified?' verificato':' calcolato');
                return {ok:true,output,data,changedFiles:[op.path],evidence:[{kind:'download',targetId:request.target.id,
                    workspace:relative,startedAt,finishedAt:new Date().toISOString(),outputSha256:sha256(output)}]};
            } finally {
                await handle.close().catch(()=>{});
                await unlink(temp).catch((error:NodeJS.ErrnoException)=>{
                    if(error.code!=='ENOENT') {cleanupFailed=true;throw new Error('Pulizia del download temporaneo non confermata.');}
                });
            }
        } finally { await directory.close().catch(()=>{}); }
    } catch(error) {
        // Abort before link(2) is a known failure once staging has been removed.
        // Never reinterpret an ambiguous publish or cleanup as a clean rollback.
        if (cleanupFailed || publishing && (error as NodeJS.ErrnoException)?.code!=='EEXIST') throw error;
        const output=request.signal.aborted ? 'Download interrotto prima della pubblicazione. Nessun file creato.' :
            error instanceof DownloadError ? error.message :
            (error as NodeJS.ErrnoException)?.code==='ENOENT' ? 'Crea prima la cartella di destinazione.' : 'Download non riuscito. Verifica percorso, permessi e spazio libero.';
        return {ok:false,output,evidence:[]};
    }
}
