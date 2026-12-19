import { Application } from '../../src/server.ts';
import { defaultConfig } from '../../src/config.ts';
import type { ExecutionTarget } from '../../src/execution/types.ts';
import { sha256 } from '../../src/execution/workspace.ts';
import { now } from '../../src/util.ts';
import type { Approval } from '../../src/contracts.ts';
import path from 'node:path';

const [directory,raw,filename]=process.argv.slice(2);
const target=JSON.parse(raw) as ExecutionTarget;
let count=0;
const app=new Application({directory,staticDir:directory,config:{
    ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
    providers:[{id:'offline',label:'Fixture',kind:'openai-compatible',tag:'local',
        baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
        models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:['chat','tools']}]}]},
    complete:async()=>({
        text:count?'Completato.':'',
        toolCalls:count++?[]:[{id:'one',name:'download_file',arguments:JSON.stringify({
            path:filename,sha256:sha256(filename),url:'https://huggingface.co/public/'+filename})}],
        usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
        metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
    })});
const owner=app.store.createUser('Operator','admin');
app.catalog.seed(owner.user);
const routeId=app.catalog.models(owner.user)[0]!.id;
const port=await app.listen();
app.config.targets.push(target);
async function post(endpoint:string,body:unknown) {
    const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
        headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!response.ok)throw new Error('Coordinator fixture failed '+response.status);
    return response.json();
}
const {conversation}=await post('workbench/servers/configured%3A'+target.id+'/conversations',
    {routeId,serverPath:path.join(target.workspaceRoot,'models')});
await post('conversations/'+conversation.id+'/messages',{
    text:'Scarica il file del modello.',mode:'chat',permissions:{write:false},routeId,
    webSearch:false,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
});
setInterval(()=>{
    for(const a of app.store.all<Approval>('approval'))if(a.status==='pending'){
        app.orchestrator.decide(owner.user,a.id,true);
        process.send?.('approved');
    }
},50);
