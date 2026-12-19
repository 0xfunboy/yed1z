// Preload only in the SSH fixture. Keep the actual runner, journal, publisher
// and integrity checks while replacing the outgoing HTTP request with bytes.
import path from 'node:path';
import fs, { existsSync,appendFileSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { Socket } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';

const log=path.join(path.dirname(process.argv[process.argv.indexOf('--config')+1]),'frames');
const link=fs.linkSync;
fs.linkSync=(from,to)=>{
    link(from,to);
    if(existsSync(log+'.crashAtLink')) {
        fs.unlinkSync(log+'.crashAtLink');
        process.kill(process.pid,'SIGKILL');
    }
};
if(existsSync(log+'.full'))fs.promises.statfs=async()=>{throw new Error('No space');};
if(existsSync(log+'.onefile')) fs.statfsSync=(()=>({bavail:4*1024**3+16,bsize:1})) as unknown as typeof fs.statfsSync;
syncBuiltinESMExports();
Socket.prototype.connect=()=>{throw new Error('No external network in the download fixture.');};
registerHooks({resolve(specifier,context,next) {
    if (context.parentURL?.endsWith('/execution/download.ts') && specifier==='../adapters/vendor/providers/transport.ts')
        return {shortCircuit:true,url:import.meta.url};
    return next(specifier,context);
}});

export async function pinnedFetch(url:URL,{signal,headers}:{signal:AbortSignal;headers:Record<string,string>}) {
    const released=async()=>{while(!existsSync(log+'.release'))await wait(25,undefined,{signal});};
    const bytes=url.pathname.split('/').at(-1)!;
    if(process.argv.includes('--download-worker')){
        appendFileSync(log+'.worker',JSON.stringify({pid:process.pid,range:headers.Range})+'\n');
        if(headers.Range) {
            const start=Number(headers.Range.slice(6,-1));
            const status=existsSync(log+'.ignoreRange')?200:206;
            return new Response(bytes.slice(start),{status,headers:{
                'Content-Range':'bytes '+start+'-'+(bytes.length-1)+'/'+bytes.length,
                ETag:existsSync(log+'.changed')?'"v2"':'"v1"'}});
        }
        let began=false;
        return new Response(new ReadableStream({
            async pull(controller) {
                if(!began) {
                    began=true;
                    controller.enqueue(Buffer.from(bytes.slice(0,3)));
                } else {
                    await released();
                    controller.enqueue(Buffer.from(bytes.slice(3)));
                    controller.close();
                }
            }
        }),{headers:{'Content-Length':String(bytes.length),ETag:'"v1"'}});
    }
    await released();
    return new Response(bytes,{headers:{'Content-Length':String(bytes.length)}});
}
