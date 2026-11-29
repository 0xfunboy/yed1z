import { auditSource } from './provenance.ts';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../../src/server.ts';
import { defaultConfig } from '../../src/config.ts';
import { now } from '../../src/util.ts';
import type { Run } from '../../src/contracts.ts';
const results:unknown[]=[];
for (const scenario of [{role:'researcher',parallel:undefined,expected:3,count:8},{role:'researcher',parallel:6,expected:6,count:8},{role:'coder',parallel:6,expected:1,count:4}]) {
 const root=await mkdtemp(path.join(tmpdir(),'yed1z-rc5-team-runtime-'));const workspace=path.join(root,'workspace');await mkdir(workspace);
 let mockCalls=0,running=0,maximum=0;
 const config={...defaultConfig(),port:0,nodes:[{id:'fixture',label:'Fixture',kind:'server' as const,capabilities:[]}],links:[],resourceGroups:[],targets:[{id:'target',kind:'local' as const,nodeId:'fixture',workspaceRoot:workspace,commands:[{id:'verify',label:'Isolated process exits 0',verification:true,argv:[process.execPath,'-e','process.exit(0)']}]}],providers:[{id:'fixture',label:'Fixture',kind:'openai-compatible' as const,tag:'local' as const,enabled:true,baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],maxConcurrent:16,models:[{model:'mock-model',label:'Mock',capabilities:['chat','tools'],contextWindow:32768}]}]};
 const app=new Application({directory:path.join(root,'state'),config,complete:async request=>{
   mockCalls++;const context=request.messages.map(m=>m.content).join('\n');let text='';
   if(context.includes('Your role: primary.')) text=JSON.stringify({tasks:Array.from({length:scenario.count},(_,i)=>({id:'t'+i,title:'Fixture task '+i,role:scenario.role,instruction:'Inspect fixture source '+i,dependsOn:[]}))});
   else if(context.includes('Your role: reviewer.')) text=JSON.stringify({approved:true,issues:[],summary:'Fixture completed',methodCandidate:null});
   else { running++;maximum=Math.max(maximum,running);await new Promise(resolve=>setTimeout(resolve,50));running--;text='Fixture inspection completed'; }
   request.onText(text);
   return {text,toolCalls:[],finishReason:'stop',usage:{inputTokens:80,outputTokens:80},metrics:{totalMs:50,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
 }});
 try {
   const owner=app.store.createUser('Synthetic operator','admin');app.catalog.seed(owner.user);
   for(const account of app.catalog.accounts(owner.user))app.store.put('account',{...account,status:'ready'});
   const route=app.catalog.models(owner.user)[0]!;
   const stamp=now();
   const project={id:'project',ownerId:owner.user.id,memberIds:[],name:'Isolated task scheduling',description:'Synthetic zero external inference',targetId:'target',workspace:'.',routes:{primary:route.id,coder:route.id,researcher:route.id,reviewer:route.id},verifyRecipeIds:['verify'],createdAt:stamp,updatedAt:stamp};app.store.put('project',project);
   app.store.put('conversation',{id:'conversation',ownerId:owner.user.id,projectId:project.id,title:'Fixture',messages:[],createdAt:stamp,updatedAt:stamp});
   const started=app.orchestrator.start(owner.user,'conversation',{text:'Analizza il contesto e le fonti indipendenti del progetto.',mode:'mission',maxIterations:1,...(scenario.parallel?{maxParallel:scenario.parallel}:{}),permissions:{commands:true}});
   await app.orchestrator.idle(started.id);
   const saved=app.store.require<Run>('run',started.id);
   assert.equal(saved.status,'succeeded',JSON.stringify({status:saved.status,error:saved.error}));
   assert.equal(maximum,scenario.expected);
   assert.equal(saved.tasks.filter(t=>t.role===scenario.role).length,scenario.count);
   results.push({role:scenario.role,configuredParallel:scenario.parallel??'default',runParallel:saved.maxParallel,taskCount:scenario.count,maxObservedConcurrentTasks:maximum,runStatus:saved.status,mockCalls,externalInferenceCalls:0});
 } finally {await app.close();await rm(root,{recursive:true,force:true});}
}
const report={timestamp:now(),source:auditSource(),node:process.version,result:'passed',results};
await writeFile(process.argv[2] ?? '/tmp/yed1z-rc5-team-execution-probe.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
