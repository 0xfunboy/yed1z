import { spawn } from 'node:child_process';
import { constants, linkSync, lstatSync, statfsSync, unlinkSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { checkDownload, DOWNLOAD_FREE_RESERVE, DOWNLOAD_DURATION_MS, DOWNLOAD_MAX_BYTES, transfer, type DownloadOperation, type DownloadPrefix } from './download.ts';
import { processIdentity, processStillRunning } from './process-identity.ts';
import { cleanEnvironment } from './process.ts';
import { sha256 } from './workspace.ts';
import type { RunnerJournal } from './runner-journal.ts';
import type { ExecutionRequest, ExecutionTarget } from './types.ts';

// An assignment only authorizes writes in private runner storage. The worker
// never receives a workspace descriptor, approval channel or publish method.
const leaseMs=45_000, heartbeatMs=10_000, idleMs=24*3600_000;
const maxActive=2, maxIdleBytes=2*DOWNLOAD_MAX_BYTES;
interface Stage {
    key:string;
    operationId:string;
    op:DownloadOperation;
    generation:number;
    epoch:number;
    phase:'starting'|'running'|'ready'|'paused'|'failed';
    updated:number;
    until:number;
    pid?:number;
    identity?:string;
    prefix:DownloadPrefix;
    reservedThrough?:number;
    message?:string;
}
function ensure(condition:unknown,message='Trasferimento sospeso. Verifica le autorizzazioni prima di riprendere.'):asserts condition {
    if(!condition) throw Object.assign(new Error(message),{name:'DownloadStageError'});
}
function init(j:RunnerJournal) {
    j.db.exec('CREATE TABLE IF NOT EXISTS download_stages(k TEXT PRIMARY KEY,body TEXT NOT NULL)');
}
function get(j:RunnerJournal,key:string):Stage|undefined {
    const row=j.db.prepare('SELECT body FROM download_stages WHERE k=?').get(key);
    return row ? JSON.parse(String(row.body)) as Stage : undefined;
}
function put(j:RunnerJournal,row:Stage) {
    row.updated=Date.now();
    j.db.prepare('INSERT OR REPLACE INTO download_stages(k,body) VALUES(?,?)').run(row.key,JSON.stringify(row));
}
export function stageFile(j:RunnerJournal,key:string) {
    ensure(/^[0-9a-f]{64}$/u.test(key));
    return path.join(j.directory,key+'.part');
}
function live(stage:Stage) {
    return stage.phase==='starting' && stage.until>Date.now() ||
        stage.phase==='running' && stage.pid && processStillRunning(stage.pid,stage.identity);
}
// Opportunistic, under BEGIN IMMEDIATE. No deletion of an active partial, a
// path supplied by a caller, or an artifact awaiting a publisher's decision.
function sweep(j:RunnerJournal,key:string) {
    let count=0,bytes=0,idle=0;
    for(const entry of j.db.prepare('SELECT body FROM download_stages ORDER BY json_extract(body,\'$.updated\') DESC').all()) {
        const row=JSON.parse(String(entry.body)) as Stage;
        if(live(row)){count++;continue;}
        const receipt=j.get(row.operationId);
        if(row.key===key || receipt?.state==='running' && processStillRunning(receipt.runnerPid,receipt.processIdentity)) continue;
        bytes+=row.prefix.bytes;
        if(++idle<=64 && bytes<=maxIdleBytes && row.updated+idleMs>Date.now() && receipt?.state!=='succeeded') continue;
        try { unlinkSync(stageFile(j,row.key)); }
        catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
        j.db.prepare('DELETE FROM download_stages WHERE k=?').run(row.key);
    }
    return count;
}
export async function runDownloadWorker(j:RunnerJournal,target:ExecutionTarget,key:string,epoch:number) {
    const file=stageFile(j,key);
    const check=()=>{
        const row=get(j,key);
        ensure(row && row.epoch===epoch && row.until>Date.now() && row.generation===(target.runnerGeneration??1));
        j.fence(row.generation);
        return row;
    };
    const claim=j.transaction(()=>{
        const row=check();
        ensure(row.phase==='starting' && row.op.sha256);
        checkDownload(target,row.op);
        row.phase='running';
        row.pid=process.pid;
        row.identity=processIdentity(process.pid);
        ensure(row.identity);
        put(j,row);
        return row;
    });
    const abort=new AbortController();
    const timer=setInterval(()=>{try{check();}catch(e){abort.abort(e);}},1000);
    const update=(patch:Partial<Stage>)=>j.transaction(()=>{
        const row=check();
        ensure(row.phase==='running' && row.pid===process.pid);
        put(j,{...row,...patch});
    });
    // This transaction serializes admission across runner processes, owners
    // and chats on the same journal volume. statfs includes written bytes,
    // including paused partials. Only other live workers' unwritten tails
    // need additional accounting. A dead worker cannot leak a reservation.
    const reserve=(through:number,written:number)=>j.transaction(()=>{
        const row=check();
        ensure(row.phase==='running' && row.pid===process.pid);
        let free:number;
        try {
            const disk=statfsSync(j.directory);
            free=disk.bavail*disk.bsize-DOWNLOAD_FREE_RESERVE;
        } catch {return false;}
        for(const entry of j.db.prepare("SELECT body FROM download_stages WHERE k<>? AND json_extract(body,'$.phase')='running'").all(key)) {
            const other=JSON.parse(String(entry.body)) as Stage;
            if(live(other)) free-=Math.max(0,(other.reservedThrough??other.prefix.total??0)-other.prefix.bytes);
        }
        if(!Number.isFinite(free) || through-written>free) return false;
        if(row.reservedThrough!==through) put(j,{...row,reservedThrough:through});
        return true;
    });
    try {
        const handle=await open(file,constants.O_CREAT|constants.O_RDWR|constants.O_APPEND|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
        try {
            const info=await handle.stat();
            ensure(info.isFile() && info.nlink===1 && (info.mode&0o077)===0);
            await transfer({target,signal:abort.signal,operation:claim.op,approve:async()=>false},claim.op,handle,j.directory,
                undefined,{prefix:claim.prefix,reserve,save:prefix=>update({prefix})});
        } finally {await handle.close();}
        update({phase:'ready'});
    } catch(e) {
        j.transaction(()=>{
            const row=get(j,key);
            if(row?.epoch!==epoch || row.pid!==process.pid)return;
            row.phase=abort.signal.aborted || row.until<=Date.now() ? 'paused' : 'failed';
            row.message=e instanceof Error && e.name==='DownloadError' ? e.message : 'Trasferimento interrotto. Nessun file pubblicato.';
            put(j,row);
        });
    } finally {clearInterval(timer);}
}

export async function superviseDownload(j:RunnerJournal,request:ExecutionRequest,op:DownloadOperation,scope:string,
    identity:string,folder:string,argv:string[],authorize:()=>Promise<void>) {
    ensure((await stat(folder)).dev===(await stat(j.directory)).dev,
        'Il registro privato del runner deve trovarsi sullo stesso volume della destinazione.');
    const {target,operationId,workspace,signal}=request;
    ensure(operationId && op.sha256 && Object.keys(op).every(k=>['kind','path','url','sha256','policyDigest'].includes(k)));
    const generation=target.runnerGeneration??1;
    const key=sha256(JSON.stringify([scope,target.id,target.nodeId,target.resourceMachineId,target.workspaceRoot,
        workspace,identity,op.path,op.url,op.sha256,op.policyDigest]));
    const file=stageFile(j,key);
    init(j);
    const until=Date.now()+DOWNLOAD_DURATION_MS;
    let renewed=0,reported=0,starts=0,lastBytes=0,lastEpoch=0;
    for(;;) {
        signal.throwIfAborted();
        const now=Date.now();
        ensure(now<until,'Durata massima del trasferimento raggiunta.');
        const renew=now-renewed>=heartbeatMs;
        if(renew) {await authorize();renewed=Date.now();}
        signal.throwIfAborted();
        let launch=false;
        const row=j.transaction(()=>{
            j.fence(generation);
            const current=get(j,key);
            if(current?.operationId===operationId && current.phase==='failed')ensure(false,current.message);
            if(current?.operationId===operationId && current.phase==='ready')return current;
            if(current && live(current)) {
                if(current.operationId!==operationId || current.generation!==generation || current.until<=Date.now())return;
                if(renew && current.phase==='running') {
                    current.until=Math.min(until,renewed+leaseMs);
                    put(j,current);
                }
                return current;
            }
            if(sweep(j,key)>=maxActive)return;
            ensure(++starts<=3,'Il processo di trasferimento si è arrestato più volte. File parziale conservato.');
            // A new authorized operation may reuse only a valid prefix for the
            // identical account, conversation, target, directory and digest.
            const fresh=!current || current.phase==='failed' || current.updated+idleMs<Date.now() ||
                !lstatSync(file,{throwIfNoEntry:false});
            if(fresh && current) {
                try { unlinkSync(file); }
                catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
            }
            const stage:Stage={key,operationId,op,generation,epoch:(current?.epoch??0)+1,phase:'starting',updated:now,
                until:Math.min(until,renewed+leaseMs),prefix:fresh ? {bytes:0,sha256:sha256('')} : current.prefix};
            j.bindDownloadStage(operationId,key);
            put(j,stage);
            launch=true;
            return stage;
        });
        if(row?.phase==='ready') {
            ensure(row.prefix.sha256===op.sha256);
            return {file,bytes:row.prefix.bytes,confirm:async()=>{
                await authorize();
                signal.throwIfAborted();
                const current=get(j,key);
                ensure(current?.operationId===operationId && current.epoch===row.epoch && current.phase==='ready' &&
                    current.generation===generation && Date.now()<until);
                renewed=Date.now();
            },publish:(destination:string)=>j.transaction(()=>{
                j.fence(generation);
                signal.throwIfAborted();
                const current=get(j,key),receipt=j.get(operationId);
                ensure(current?.operationId===operationId && current.epoch===row.epoch && current.phase==='ready' &&
                    current.generation===generation && receipt?.state==='running' && receipt.runnerPid===process.pid &&
                    receipt.downloadStage===key && Date.now()<Math.min(until,renewed+leaseMs));
                // No reassignment or fencing can interleave with link(2).
                linkSync(file,destination);
            })};
        }
        if(row && launch) {
            const child=spawn(process.execPath,[...process.execArgv,process.argv[1],'--config',argv[argv.indexOf('--config')+1],
                '--target',target.id,'--download-worker',key,String(row.epoch)],
                {detached:true,stdio:'ignore',env:cleanEnvironment()});
            await new Promise<void>((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
            child.unref();
        }
        if(now-reported>=15_000) {
            // Report only the durable prefix. Do not mix samples from different workers.
            const bytes=row?.prefix.bytes??0;
            const elapsed=now-reported;
            const rate=row && row.epoch===lastEpoch && elapsed<=45_000 && bytes>lastBytes
                ? (bytes-lastBytes)*1000/elapsed/(1024**2) : 0;
            request.onEvent?.({type:'execution',targetId:target.id,kind:'download',message:row
                ? 'Download '+op.path+' · '+bytes+(row.prefix.total?' / '+row.prefix.total:'')+' byte confermati'+
                    (rate?' · '+rate.toFixed(2)+' MiB/s':'')
                : 'Download '+op.path+' · in attesa di uno spazio libero'});
            reported=now;
            lastBytes=bytes;
            lastEpoch=row?.epoch??0;
        }
        await wait(row?500:1000,undefined,{signal});
    }
}
export function stopStage(j:RunnerJournal,operationId:string) {
    j.transaction(()=>{
        const key=j.get(operationId)?.downloadStage;
        if(!key)return;
        const row=get(j,key);
        if(row?.operationId===operationId) put(j,{...row,until:0});
    });
}

export async function awaitStageStop(j:RunnerJournal,operationId:string) {
    const key=j.get(operationId)?.downloadStage;
    if(!key)return;
    const deadline=Date.now()+2500;
    for(;;) {
        const row=get(j,key);
        if(row?.operationId!==operationId || !live(row))return;
        ensure(Date.now()<deadline,'Stop richiesto. Attendo la conferma del runner.');
        await wait(100);
    }
}

// A crash between link(2) and the private unlink can leave both names. Only
// remove the runner's exact extra name, never a link chosen in the workspace.
export function detachPublishedStage(j:RunnerJournal,operationId:string,destination:string) {
    j.transaction(()=>{
        const key=j.get(operationId)?.downloadStage;
        if(!key)return;
        const row=get(j,key);
        if(row?.operationId!==operationId || row.phase!=='ready')return;
        const file=stageFile(j,key);
        const part=lstatSync(file,{throwIfNoEntry:false}),entry=lstatSync(destination,{throwIfNoEntry:false});
        if(part?.isFile() && part.nlink===2 && entry?.isFile() && part.dev===entry.dev && part.ino===entry.ino)
            unlinkSync(file);
    });
}
