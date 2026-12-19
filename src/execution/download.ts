import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { constants } from 'node:fs';
import { link, lstat, open, statfs, unlink, type FileHandle } from 'node:fs/promises';
import timers from 'node:timers/promises';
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
const MiB=1024**2;
const consecutiveRetries=6, maxRetries=128;
const temporaryStatuses=new Set([408,429,500,502,503,504]);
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

async function available(folder:string) {
    const disk=await statfs(folder).catch(()=>{throw new DownloadError('Impossibile verificare lo spazio disponibile.');});
    return disk.bavail*disk.bsize-reserve;
}

function retryDelay(response:Response|undefined, failures:number) {
    const backoff=1000*2**(failures-1);
    if (!response || !temporaryStatuses.has(response.status)) return backoff;
    const after=response.headers.get('retry-after');
    if (!after) return backoff;
    const delay=/^\d+$/u.test(after) ? Number(after)*1000 : Date.parse(after)-Date.now();
    if (Number.isNaN(delay)) return backoff;
    check(delay<=DOWNLOAD_DURATION_MS,'La fonte richiede di attendere oltre la durata massima del download. Nessun file pubblicato.');
    return Math.max(backoff,delay);
}

async function transfer(request:ExecutionRequest, op:DownloadOperation, handle:FileHandle, folder:string, send:typeof pinnedFetch) {
    const hash=createHash('sha256');
    const lifetime=AbortSignal.any([request.signal,AbortSignal.timeout(DOWNLOAD_DURATION_MS)]);
    const progress=(message:string)=>request.onEvent?.({type:'execution',targetId:request.target.id,kind:'download',message});
    // Coalesce small TLS frames while keeping a fixed memory bound. Retain the
    // pending tail across a validated range retry, just like the running hash.
    const buffer=Buffer.allocUnsafe(512*1024);
    let used=0;
    const flush=async()=>{
        if (!used) return;
        const block=buffer.subarray(0,used);
        await handle.writeFile(block).catch(()=>{throw new DownloadError('Scrittura sul disco non riuscita.');});
        hash.update(block);
        used=0;
    };
    let bytes=0, expected=op.sha256, total:number|undefined, lastEvent=0;
    let validator:{url:string;etag:string}|undefined;
    let retries=0, failures=0, checkpoint=0, segments=0, lastBytes=0;
    for(;;) {
        lifetime.throwIfAborted();
        const idle=new AbortController();
        const signal=AbortSignal.any([lifetime,idle.signal]);
        const timer=setTimeout(()=>idle.abort(),90_000);
        let response:Response|undefined;
        let delay:number;
        try {
            let url=checkDownload(request.target,op);
            for (let hop=0;;hop++) {
                response=await send(url,{signal,redirect:'manual',headers:{'User-Agent':'YED1Z-workspace',
                    ...(bytes ? {Range:'bytes='+bytes+'-',...(validator?.url===url.href && {'If-Range':validator.etag})} : {})}},{resolve:resolvePublic,boundedBody:true});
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
            if (temporaryStatuses.has(response.status)) throw new Error('Temporary service error');
            check(response.status===(bytes ? 206 : 200) && response.body,'Download non riuscito (HTTP '+response.status+').');
            const length=response.headers.get('content-length');
            check(length===null || /^\d+$/u.test(length),'Dimensione del download non valida.');
            const etag=response.headers.get('etag');
            let end:number|undefined;
            if (bytes) {
                const range=/^bytes (\d+)-(\d+)\/(\d+)$/u.exec(response.headers.get('content-range')??'');
                // ETags are scoped to one resource. A fresh signed URL needs a pinned digest.
                check(range && Number(range[1])===bytes && (total===undefined || total===Number(range[3])) &&
                    (!validator || validator.etag===etag && (validator.url===url.href || expected)),
                    'La fonte è cambiata durante la ripresa.');
                total=Number(range[3]);
                end=Number(range[2])+1;
                check(end>bytes && end<=total && (length===null || Number(length)===end-bytes),
                    'Intervallo di ripresa non valido. Nessun file pubblicato.');
            } else {
                end=total=length===null ? undefined : Number(length);
                validator=etag && /^"[^"]+"$/u.test(etag) ? {url:url.href,etag} : undefined;
            }
            const limit=Math.min(DOWNLOAD_MAX_BYTES,bytes-used+await available(folder));
            check(limit>bytes && (total===undefined || Number.isSafeInteger(total) && total>0 && total<=limit),
                'File troppo grande, vuoto o spazio insufficiente. Sono riservati 4 GiB liberi.');
            let nextSpaceCheck=bytes+64*MiB;
            const reader=response.body.getReader();
            try {
                for (;;) {
                    const {value:chunk,done}=await reader.read();
                    if (done) break;
                    timer.refresh();
                    signal.throwIfAborted();
                    check(bytes+chunk.byteLength<=(end ?? limit),'La risposta supera la dimensione consentita.');
                    if (bytes>=nextSpaceCheck) {
                        const pending=used+Math.min((total ?? limit)-bytes,64*MiB);
                        check(await available(folder)>=pending,'Spazio insufficiente. Sono riservati 4 GiB liberi.');
                        nextSpaceCheck=bytes+64*MiB;
                    }
                    for (let offset=0;offset<chunk.byteLength;) {
                        const length=Math.min(chunk.byteLength-offset,buffer.length-used);
                        buffer.set(chunk.subarray(offset,offset+length),used);
                        used+=length;
                        offset+=length;
                        if (used===buffer.length) await flush();
                    }
                    bytes+=chunk.byteLength;
                    const now=Date.now();
                    if (now-lastEvent>=15_000) {
                        const rate=lastEvent ? (bytes-lastBytes)*1000/(now-lastEvent)/MiB : 0;
                        progress('Download '+op.path+' · '+(bytes/MiB).toFixed(1)+' MiB'+
                            (total ? ' / '+(total/MiB).toFixed(1)+' MiB · '+(100*bytes/total).toFixed(1)+'%' : '')+
                            (rate ? ' · '+rate.toFixed(2)+' MiB/s' : ''));
                        lastEvent=now;
                        lastBytes=bytes;
                    }
                }
            } finally { reader.releaseLock(); }
            if (end!==undefined && bytes!==end) throw new Error('Incomplete body');
            if (total && bytes<total) {
                // A CDN can cap a valid 206. Bound tiny segments independently of outages.
                check(++segments<=128+Math.floor(bytes/MiB),'La fonte restituisce intervalli troppo piccoli. Nessun file pubblicato.');
                continue;
            }
            lifetime.throwIfAborted();
            await flush();
            const digest=hash.digest('hex');
            check(bytes>0 && (!expected || digest===expected),'File vuoto o SHA-256 non corrispondente. Nessun file pubblicato.');
            return {bytes,sha256:digest,verified:!!expected,beforeSha256:null};
        } catch(error) {
            if(error instanceof DownloadError) throw error;
            lifetime.throwIfAborted();
            check(!bytes || validator || expected,'Trasferimento interrotto senza una versione verificabile. Nessun file pubblicato.');
            // A short outage hours later should not consume the same consecutive budget.
            if (bytes-checkpoint>=MiB) { failures=0; checkpoint=bytes; }
            check(++failures<=consecutiveRetries && ++retries<=maxRetries,
                'Trasferimento interrotto'+(response && temporaryStatuses.has(response.status) ? ' (HTTP '+response.status+')' : '')+
                '. Tentativi di ripresa esauriti. Nessun file pubblicato.');
            delay=retryDelay(response,failures);
        } finally {
            clearTimeout(timer);
            await response?.body?.cancel().catch(()=>{});
        }
        progress('Download '+op.path+' · nuovo tentativo tra '+Math.ceil(delay/1000)+' s · '+bytes+' byte ricevuti');
        await timers.setTimeout(delay,undefined,{signal:lifetime});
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
