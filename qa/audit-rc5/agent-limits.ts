import { auditSource } from './provenance.ts';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../../src/server.ts';
import { defaultConfig } from '../../src/config.ts';
import { parsePlan } from '../../src/orchestration/structured-output.ts';
import { now } from '../../src/util.ts';
const results: unknown[] = [];
const task = (i: number, role = 'researcher') => ({id:'t'+i,title:'Task '+i,role,instruction:'Inspect fixture only',dependsOn:[]});
for (const count of [1,8,9,128]) {
  let accepted = false, code: string | undefined;
  try { const parsed = parsePlan(JSON.stringify({tasks:Array.from({length:count},(_,i)=>task(i))})); accepted = true; assert.equal(parsed.length,count); }
  catch (error) {code=(error as {code:string}).code;}
  assert.equal(accepted,count<=8);
  results.push({boundary:'planner',count,accepted,code});
}
for (const role of ['coder','researcher','designer','security-reviewer','reviewer']) {
  let accepted=false,code: string | undefined;
  try {parsePlan(JSON.stringify({tasks:[task(1,role)]}));accepted=true;} catch(error) {code=(error as {code:string}).code;}
  assert.equal(accepted,['coder','researcher'].includes(role));
  results.push({boundary:'planner-role',role,accepted,code});
}
const root=await mkdtemp(path.join(tmpdir(),'yed1z-rc5-audit-agents-'));
let inferenceCalls=0;
const app=new Application({directory:path.join(root,'state'),config:{...defaultConfig(),bind:'127.0.0.1',port:0,publicDashboard:false,telemetryIntervalMs:300000,nodes:[],links:[],resourceGroups:[],targets:[],providers:[]},complete:async()=>{inferenceCalls++;throw new Error('Unexpected inference');}});
try {
 const owner=app.store.createUser('Synthetic audit operator','admin');
 app.catalog.seed(owner.user);
 const project={id:'audit-project',ownerId:owner.user.id,memberIds:[],name:'Ephemeral audit',description:'No production state',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()};
 app.store.put('project',project);
 const port=await app.listen();
 const api=async (pathname:string,body:unknown)=>{
   const r=await fetch('http://127.0.0.1:'+port+pathname,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+owner.token},body:JSON.stringify(body)});
   return {status:r.status,data:await r.json() as Record<string,unknown>};
 };
 const c=await api('/api/conversations',{projectId:project.id});assert.equal(c.status,201);
 for (const field of ['maxParallel','maxIterations']) {
   for(const value of [undefined,1,6,0,7,128]) {
     const payload={text:'come stai?',mode:'auto',...(value===undefined?{}:{[field]:value})};
     const r=await api('/api/conversations/'+c.data.id+'/messages',payload);
     const accepted=value===undefined||value>=1&&value<=6;
     assert.equal(r.status,accepted?202:400);
     if(accepted) assert.equal(r.data[field],value??3);
     results.push({boundary:'messages-http',field,value:value??'omitted',status:r.status,observed:accepted?r.data[field]:r.data});
   }
 }
 assert.equal(inferenceCalls,0);
 const report={timestamp:now(),source:auditSource(),environment:{node:process.version,isolated:true,zeroProviders:true},result:'passed',assertedCases:results.length,inferenceCalls,results};
 await writeFile(process.argv[2] ?? '/tmp/yed1z-rc5-agent-probe.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));
} finally {await app.close();await rm(root,{recursive:true,force:true});}
