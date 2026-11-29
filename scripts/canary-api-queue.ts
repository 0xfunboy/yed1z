/** Two genuine API streams exercise an exclusive engine's coordinator queue.
 * Requires an idle route with a node load probe; inference consumes model quota.
 * --url is the OpenAI base URL (ending in /v1); --coordinator-url is the server base.
 * No prompt/response bodies or credentials are retained in the resulting report. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const {values}=parseArgs({options:{url:{type:'string'},'coordinator-url':{type:'string'},model:{type:'string'},'token-file':{type:'string'},output:{type:'string'},help:{type:'boolean'}}});
if(values.help) {
    console.log('Usage: node scripts/canary-api-queue.ts --url https://gateway.example/v1 --coordinator-url https://gateway.example --model model-or-route-id --token-file /private/key --output report.json\nRequires an idle exclusive engine with an observed node load/quarantine probe. Sends two real streams with a 60-second queue deadline.');
    process.exit(0);
}
assert(values.url&&values['coordinator-url']&&values.model&&values['token-file']&&values.output,'Required: --url --coordinator-url --model --token-file --output');
const checkedBase=(value:string)=>{
    const url=new URL(value);
    assert(!url.username&&!url.password&&!url.search&&!url.hash,'Base URL must not contain credentials, query parameters or fragments');
    assert(url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname),'Use HTTPS or HTTP loopback');
    url.pathname=url.pathname.replace(/\/$/u,'')+'/';return url;
};
const inference=checkedBase(values.url),coordinator=checkedBase(values['coordinator-url']);
const token=(await readFile(values['token-file'],'utf8')).trim();assert(token,'Empty credential file');
const selectedModel=values.model,startedAt=new Date().toISOString(),started=performance.now();
interface Route { id:string; model:string; providerId:string; resourceGroupIds:string[]; }
interface BootstrapProjection {
    models:Route[];
    resourceGroups:Array<{id:string;capacity:number}>;
    routeAvailability:Array<{routeId:string;activeCount:number;queueCount:number;status:string}>;
    providerLoads:Array<{providerId:string;activeRequests?:number;queuedRequests?:number;uncertainRequests?:number;capacity?:number}>;
}
interface Sample { atMs:number;routeId:string;active:number;queued:number;loadActive:number;loadQueued?:number;uncertain:number;capacity:number;status:string; }
interface RequestReport {
    name:string;startedMs:number;finishedMs?:number;httpStatus?:number;headersMs?:number;queueMs?:number;routeId?:string;
    firstContentMs?:number;bytes?:number;textSha256?:string;done?:boolean;finishReason?:string;error?:string;
    usage?:{promptTokens?:number;completionTokens?:number;totalTokens?:number};
}
const offset=()=>Math.round(performance.now()-started),samples:Sample[]=[],requests:RequestReport[]=[];
let failed=false,failure:string|undefined,secondStarted=false,firstSettled=false,secondSettled=false,selected:Route|undefined;
const redact=(error:unknown)=>String(error instanceof Error?error.message:error).split(token).join('[redacted]').replace(/Bearer\s+[^\s"']+/igu,'Bearer [redacted]').slice(0,500);
const get=async(url:URL)=>{
    const response=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000),redirect:'error'});
    assert.equal(response.status,200,'Coordinator/catalog request failed');return response.json();
};
const resolveRoute=async(data:BootstrapProjection)=>{
    const exact=data.models.filter(model=>model.id===selectedModel||model.model===selectedModel);
    if(exact.length===1)return exact[0];
    // Public aliases may differ from the underlying engine model. Resolve only
    // to a single route already visible in the authenticated coordinator.
    const catalog=await get(new URL('models',inference)) as {data:Array<{id:string;route_id?:string;aliases?:string[]}>};
    const visible=new Set(data.models.map(model=>model.id));
    const ids=new Set(catalog.data.filter(model=>model.id===selectedModel||model.aliases?.includes(selectedModel)).map(model=>model.route_id??model.id).filter(id=>visible.has(id)));
    assert.equal(ids.size,1,'Model is missing or ambiguous; select its exact route ID');
    return data.models.find(model=>ids.has(model.id))!;
};
const bootstrap=async()=>{
    const data=await get(new URL('api/bootstrap',coordinator)) as BootstrapProjection;
    selected??=await resolveRoute(data);
    assert(data.models.some(model=>model.id===selected!.id),'Selected route disappeared');
    assert(data.resourceGroups.some(group=>selected!.resourceGroupIds.includes(group.id)&&group.capacity===1),'Canary requires a registered exclusive hardware group');
    const route=data.routeAvailability.find(route=>route.routeId===selected!.id),load=data.providerLoads.find(load=>load.providerId===selected!.providerId);
    assert(route&&load,'Route availability and a node load probe are required');
    for(const value of [route.activeCount,route.queueCount,load.activeRequests,load.uncertainRequests,load.capacity])assert(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0,'Required observed load counters are missing');
    const sample:Sample={atMs:offset(),routeId:selected.id,active:route.activeCount,queued:route.queueCount,loadActive:load.activeRequests!,loadQueued:load.queuedRequests,
        uncertain:load.uncertainRequests!,capacity:load.capacity!,status:route.status};
    samples.push(sample);return sample;
};
const invoke=async(name:string,text:string,maximum:number)=>{
    const report:RequestReport={name,startedMs:offset()};requests.push(report);
    let answer='',pending='',done=false,firstContent:number|undefined;
    try {
        const response=await fetch(new URL('chat/completions',inference),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({model:selectedModel,messages:[{role:'user',content:text}],stream:true,max_tokens:maximum,temperature:0,routing:{strategy:'pinned',maxWaitMs:60000}}),signal:AbortSignal.timeout(90000),redirect:'error'});
        report.httpStatus=response.status;report.headersMs=offset();report.routeId=response.headers.get('x-yed1z-route')??undefined;
        const wait=response.headers.get('x-yed1z-queue-ms');if(wait!==null&&/^\d+$/u.test(wait))report.queueMs=Number(wait);
        if(!response.ok){report.error=redact(await response.text());throw new Error(name+' returned '+response.status+' '+report.error);}
        assert(response.body);const reader=response.body.getReader(),decoder=new TextDecoder();let eof=false;
        try {
            while(true){
                const part=await reader.read();if(part.done){eof=true;break;}pending+=decoder.decode(part.value,{stream:true});
                assert(pending.length<=1024*1024,'Oversized SSE line');let index:number;
                while((index=pending.indexOf('\n'))>=0){
                    const line=pending.slice(0,index).trim();pending=pending.slice(index+1);if(!line.startsWith('data:'))continue;
                    const value=line.slice(5).trim();if(value==='[DONE]'){done=true;continue;}
                    const packet=JSON.parse(value);if(packet.error)throw new Error(JSON.stringify(packet.error));
                    const content=packet.choices?.[0]?.delta?.content;if(typeof content==='string'&&content){firstContent??=offset();answer+=content;assert(answer.length<=4*1024*1024,'Oversized completion');}
                    if(packet.usage){
                        const numeric=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:undefined;
                        report.usage={promptTokens:numeric(packet.usage.prompt_tokens),completionTokens:numeric(packet.usage.completion_tokens),totalTokens:numeric(packet.usage.total_tokens)};
                    }
                    const finish=packet.choices?.[0]?.finish_reason;if(typeof finish==='string'&&finish.length<=64)report.finishReason=finish;
                }
            }
        }finally{if(!eof)await reader.cancel().catch(()=>{});reader.releaseLock();}
        assert(done&&answer.length>0,name+' did not return a terminal nonempty stream');
        report.firstContentMs=firstContent;report.bytes=Buffer.byteLength(answer);report.textSha256=createHash('sha256').update(answer).digest('hex');report.done=true;
    }catch(error){report.error=redact(error);throw error;}finally{report.finishedMs=offset();}
};
type Outcome={ok:true}|{error:string};
let first:Promise<Outcome>|undefined,second:Promise<Outcome>|undefined;
try {
    const initial=await bootstrap();assert.equal(initial.active,0,'Other coordinator work active before canary');assert.equal(initial.queued,0,'Other work already queued');
    assert.equal(initial.loadActive,0,'External node work active before canary');assert.equal(initial.uncertain,0,'Node quarantined before canary');
    first=invoke('first','Print the integers from 1 to 300 in ascending order, one integer per line. Do not summarize, skip values, or add an introduction.',768)
        .then<Outcome,Outcome>(()=>({ok:true}),error=>({error:redact(error)})).finally(()=>{firstSettled=true;});
    const until=Date.now()+30000;
    while(true){
        const sample=await bootstrap();if(sample.active===1&&sample.loadActive===1)break;
        assert(!firstSettled,'First response ended before a node-wide busy sample: contention not exercised');assert(Date.now()<until,'No busy sample observed');
        await new Promise(resolve=>setTimeout(resolve,150));
    }
    assert(!firstSettled,'First request already complete');secondStarted=true;
    second=invoke('second','Reply with exactly QUEUE_OK.',32).then<Outcome,Outcome>(()=>({ok:true}),error=>({error:redact(error)})).finally(()=>{secondSettled=true;});
    while(!firstSettled||!secondSettled){await bootstrap();await new Promise(resolve=>setTimeout(resolve,150));}
    const results=await Promise.all([first,second]);assert(results.every(result=>'ok' in result),JSON.stringify(results));
    const after=await bootstrap();assert.equal(after.active,0);assert.equal(after.queued,0);assert.equal(after.uncertain,0);
    assert(samples.some(sample=>sample.queued>=1),'Second request never observed in the coordinator queue');
    assert.equal(Math.max(...samples.map(sample=>sample.active)),1,'Coordinator admitted overlapping exclusive work');
    assert.equal(Math.max(...samples.map(sample=>sample.loadActive)),1,'Node observed more than one active request');
    assert((requests[1].queueMs??0)>0,'Second response lacks positive measured queue wait');
    assert(requests.every(request=>request.httpStatus===200&&request.done&&request.routeId===initial.routeId));
}catch(error){failed=true;failure=redact(error);}
finally {
    // Finish already-dispatched requests rather than abandoning compute merely
    // because a diagnostic assertion failed. No automatic retry is performed.
    await Promise.allSettled([first,second].filter(Boolean) as Promise<Outcome>[]);
    await writeFile(values.output,JSON.stringify({startedAt,finishedAt:new Date().toISOString(),ok:!failed,model:selectedModel,secondStarted,failure,
        scope:'Two real streaming requests with an explicit 60s queue deadline; selected coordinator counters only. Samples observe concurrency, not GPU kernel scheduling. This is one canary, not a latency percentile.',requests,samples},null,2)+'\n',{mode:0o600});
    await chmod(values.output,0o600);
}
if(failed)process.exitCode=1;
