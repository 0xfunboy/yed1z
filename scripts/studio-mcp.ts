// Local stdio only. Exposes the same public templates as the chat gateway.
import {createInterface} from 'node:readline';
import {studioSession} from '../src/studio/gateway.ts';
const handle=studioSession();
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    let reply:unknown;
    try { reply=handle(JSON.parse(line)); }
    catch { reply={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}; }
    if(reply)process.stdout.write(JSON.stringify(reply)+'\n');
}
