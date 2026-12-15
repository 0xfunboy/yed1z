import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

/** Recheck replaced or modified weights. ctime also changes when the old mtime is restored. */
export async function verifyWeight(path:string,expected:{sha256:string;bytes:number},cache:string,signal:AbortSignal){
    signal.throwIfAborted();
    const marker=join(cache,'verified-'+expected.sha256);
    async function identity(){
        const file=await lstat(path,{bigint:true});
        if(!file.isFile()||file.size!==BigInt(expected.bytes))throw Error('Wrong model file');
        return [file.dev,file.ino,file.size,file.mtimeNs,file.ctimeNs].join(':');
    }
    const before=await identity();
    if(await readFile(marker,'utf8').catch(()=>null)===before)return;
    const digest=createHash('sha256');
    for await(const chunk of createReadStream(path,{signal,highWaterMark:4*1024**2}))digest.update(chunk);
    if(digest.digest('hex')!==expected.sha256 || await identity()!==before)throw Error('Model digest mismatch');
    await writeFile(marker,before,{mode:0o600});
}
