/** Live, exclusive-pool test. Requires authorization to switch Dual Strix models. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const {values:options}=parseArgs({options:{'token-file':{type:'string'},output:{type:'string'},
    origin:{type:'string',default:'https://inference.yed1z.ai'},coordinator:{type:'string',default:'http://127.0.0.1:8081'}}});
assert(options['token-file'] && options.output,'Use --token-file private/path --output report.json');
const publicOrigin=new URL(options.origin!);assert(publicOrigin.protocol==='https:' || publicOrigin.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(publicOrigin.hostname));
const local=new URL(options.coordinator!);assert(['localhost','127.0.0.1','[::1]'].includes(local.hostname));
const token=(await readFile(options['token-file'],'utf8')).trim();assert(/^[A-Za-z0-9_-]+$/u.test(token));
const qwen='qwen38-uncensored-gufo',deepseek='ds41-abliterated-q2-imatrix',clock=performance.now();
const elapsed=()=>Math.round(performance.now()-clock);
const headers={Authorization:'Bearer '+token};
async function json(path:string,origin=local){
    const r=await fetch(new URL(path,origin),{headers,signal:AbortSignal.timeout(7000)});
    assert.equal(r.status,200,path);return await r.json() as Record<string,any>;
}
const initial=await json('/api/bootstrap'),models=await json('/v1/models',publicOrigin);
const availabilityIds=new Set(initial.models.filter((m:{providerId:string})=>['strix-qwen','strix-deepseek'].includes(m.providerId)).map((m:{id:string})=>m.id));
const discovery=[qwen,deepseek].map(id=>({id,present:models.data.some((m:{id:string;aliases?:string[]})=>m.id===id||m.aliases?.includes(id))}));
assert.ok(discovery.every(m=>m.present));
interface ObservedStream {model:string;sentMs:number;firstMs?:number;endedMs?:number;characters:number;done:boolean;exit?:number|null}
const streams:ObservedStream[]=[];
function stream(model:string,prompt:string,maxTokens:number) {
    const item:ObservedStream={model,sentMs:elapsed(),characters:0,done:false};streams.push(item);
    let firstResolve!:()=>void;
    const first=new Promise<void>(resolve=>{firstResolve=resolve;});
    const body=JSON.stringify({model,messages:[{role:'user',content:prompt}],stream:true,stream_options:{include_usage:true},max_tokens:maxTokens,reasoning_effort:'none'});
    const child=spawn('curl',['-q','-NsS','--fail-with-body','--max-time','390','--connect-timeout','10','--config','-',
        '-H','Content-Type: application/json','--data-binary',body,new URL('/v1/chat/completions',publicOrigin).href],{stdio:['pipe','pipe','pipe']});
    child.stdin.end('header = "Authorization: Bearer '+token+'"\n');child.stderr.resume();
    const exited=new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    const complete=(async()=>{
        try {
            for await(const line of createInterface({input:child.stdout})){
                if(!line.startsWith('data:'))continue;
                const data=line.slice(5).trim();if(data==='[DONE]'){item.done=true;continue;}
                const packet=JSON.parse(data);assert(!packet.error,'Gateway returned a stream error.');
                for(const choice of packet.choices??[]){
                    const delta=choice.delta??{};if(!delta.content && !delta.reasoning_content)continue;
                    item.firstMs??=elapsed();firstResolve();item.characters+=delta.content?.length??0;
                }
            }
            item.exit=await exited;
        } finally {item.endedMs=elapsed();firstResolve();}
    })();
    return {first,complete};
}
const observations:Array<{ms:number;queued:number;inFlight:number;groups:number[]}>=[],errors:string[]=[];
const active:Promise<void>[]=[];
try{
    const generation=stream(qwen,'Print one line per integer from one to three hundred, spelling each in English. Start now.',1000);
    active.push(generation.complete);void generation.complete.catch(()=>{});await generation.first;
    const alternative=stream(deepseek,'Reply in one sentence: what is 2+2?',80);
    active.push(alternative.complete);void alternative.complete.catch(()=>{});
    while(streams.slice(0,2).some(s=>!s.endedMs)){
        const [b,d]=await Promise.all([json('/api/bootstrap'),json('/api/dashboard')]);
        const routed=b.routeAvailability.filter((v:{routeId:string})=>availabilityIds.has(v.routeId));
        const sample={ms:elapsed(),queued:Math.max(0,...routed.map((r:{queueCount:number})=>r.queueCount)),inFlight:d.stats.activity.api.inFlight,
            groups:['strix01-memory','strix02-memory'].map(id=>b.resourceUsage[id])};
        const old=observations.at(-1);
        if(!old || sample.queued!==old.queued || sample.inFlight!==old.inFlight || String(sample.groups)!==String(old.groups))observations.push(sample);
        await delay(220);
    }

} catch { errors.push('sampling-or-request-failed'); }
finally {
    for(const result of await Promise.allSettled(active))if(result.status==='rejected')errors.push('stream-failed');
    try{await stream(qwen,'Reply only: ready.',64).complete;}catch{errors.push('restore-failed');}}
const [a,b]=streams;
const queued=!!a?.endedMs && !!b?.endedMs && observations.some(s=>s.ms>=b.sentMs && s.ms<=a.endedMs! && s.inFlight>=1 && s.queued>=1 && s.groups.every(x=>x===1));
const ok=streams.length===3 && errors.length===0 && queued && !!b?.firstMs && b.firstMs>a.endedMs! && streams.every(s=>s.exit===0&&s.done&&s.characters>0);
await writeFile(options.output,JSON.stringify({finishedAt:new Date().toISOString(),origin:publicOrigin.origin,version:initial.version,discovery,streams,observations,queued,errors,ok},null,2)+'\n',{mode:0o600});
if(!ok)process.exitCode=1;
