import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {defaultConfig} from '../src/config.ts';
import type {AgentTask,Artifact,ContextReport,Conversation,Memory,Project,Run} from '../src/contracts.ts';
import {compileContext,contextDependencies} from '../src/context.ts';
import {Application} from '../src/server.ts';
import {addJourneyNote,journeyContext,removeJourneyNote} from '../src/project-journey.ts';
import {presentRun,presentTask} from '../src/run-presentation.ts';
import {hash,now} from '../src/util.ts';

async function fixture(t:test.TestContext){
 const directory=await mkdtemp(path.join(tmpdir(),'yed1z-context-dependency-'));
 const config={...defaultConfig(),port:0,nodes:[],providers:[],targets:[],telemetryIntervalMs:300000};
 let app=new Application({directory,config});
 t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
 const owner=app.store.createUser('Owner','operator'),member=app.store.createUser('Member','operator');
 const project=app.store.put<Project>('project',{id:'project',ownerId:owner.user.id,memberIds:[member.user.id],name:'Context fixture',description:'',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
 const thread=app.store.put<Conversation>('conversation',{id:'conversation',ownerId:owner.user.id,projectId:project.id,title:'Context fixture',messages:[],createdAt:now(),updatedAt:now()});
 const task:AgentTask={id:'worker',runId:'run',role:'coder',label:'Worker',instruction:'Read the fixture.',dependencies:[],routeId:'route',status:'succeeded',attempt:1,evidenceIds:[]};
 const run:Run={id:'run',ownerId:owner.user.id,projectId:project.id,conversationId:thread.id,goal:'Read the fixture.',mode:'mission',status:'succeeded',phase:'Done',routeId:'route',tasks:[task],iteration:0,maxIterations:1,maxParallel:1,budget:{maxModelCalls:5,maxOutputTokens:1000,callsUsed:0,outputTokensUsed:0},permissions:{write:false,commands:false,deploy:false},createdAt:now(),updatedAt:now()};
 return{get app(){return app;},owner,member,project,thread,run,task,async reload(){await app.close();app=new Application({directory,config});return app.store.require<Run>('run',run.id);}};
}
function omit(report:ContextReport):ContextReport{return {...structuredClone(report),sources:report.sources.map(s=>({...s,included:false,reason:'Omitted by rolling budget'}))};}
function retain(run:Run,report:ContextReport){const task=run.tasks[0];task.contextDependencies=contextDependencies(task.contextDependencies??[],report);task.context=omit(report);}

for(const kind of ['memory','attachment'] as const)for(const change of ['withdrawal','revision'] as const)test(`a ${kind} ${change} remains enforced after prefix omission and persisted run reload`,async t=>{
 const f=await fixture(t);let id:string,report:ContextReport;
 if(kind==='memory'){
  const memory=f.app.knowledge.addMemory(f.owner.user,f.project.id,{title:'Private method',kind:'brief',scope:'private',content:'Observe the synthetic constraint. '.repeat(60)});
  f.app.knowledge.updateMemory(f.owner.user,memory.id,{status:'approved'});const approved=f.app.store.require<Memory>('memory',memory.id);id=approved.id;
  report=compileContext({project:f.project,goal:'Read fixture.',instructions:'Use actual observations.',history:[],memories:[approved],retrieved:[]}).report;
 }else{
  const text='Synthetic confidential source. '.repeat(60),artifact=f.app.knowledge.addArtifact(f.owner.user,f.project.id,'Private source',text);id=artifact.id;
  report=compileContext({project:f.project,goal:'Read fixture.',instructions:'Use actual observations.',history:[],memories:[],retrieved:[],attachmentText:[{id,name:artifact.name,content:text,sha256:artifact.sha256}]}).report;
 }
 assert(report.sources.find(s=>s.id===id)?.included);retain(f.run,report);f.app.store.put('run',f.run);
 const restored=await f.reload();assert(restored.tasks[0].contextDependencies?.some(s=>s.id===id&&s.included));assert.equal(restored.tasks[0].context!.sources.find(s=>s.id===id)?.included,false);
 f.app.orchestrator.assertCurrentInputs(f.owner.user,f.thread,restored.tasks[0].context!,restored);
 if(kind==='memory')f.app.knowledge.updateMemory(f.owner.user,id,change==='withdrawal'?{status:'retired'}:{content:'New source revision.'});
 else if(change==='withdrawal')f.app.knowledge.removeArtifact(f.owner.user,id);
 else{const original=f.app.store.require<Artifact>('artifact',id);f.app.store.put('artifact',{...original,sha256:hash('new artifact bytes')});}
 assert.throws(()=>f.app.orchestrator.assertCurrentInputs(f.owner.user,f.thread,restored.tasks[0].context!,restored),{code:'CONTEXT_SOURCE_CHANGED'});
 assert.equal(restored.tasks[0].context!.sources.find(s=>s.id===id)?.included,false,'Visibility remains omitted; dependencies do not falsify the prompt manifest');
});

for(const change of ['withdrawal','revision'] as const)test(`a Journey note ${change} cannot be hidden by context packing or application reload`,async t=>{
 const f=await fixture(t);const source=f.app.store.put<Conversation>('conversation',{...f.thread,id:'journey-source'});
 f.thread.journeySourceThreadId=source.id;f.app.store.put('conversation',f.thread);
 const note=addJourneyNote(f.app.store,f.owner.user,f.project.id,source.id,{text:'Synthetic shared instruction. '.repeat(20),clientId:'note-1'});
 const input=journeyContext(f.app.store,f.owner.user,f.thread);assert(input.some(s=>s.id===note.id));
 const report=compileContext({project:f.project,goal:'Inspect.',instructions:'Observe provenance.',history:[],memories:[],retrieved:[],attachmentText:input}).report;
 retain(f.run,report);f.app.store.put('run',f.run);const restored=await f.reload();
 f.app.orchestrator.assertCurrentInputs(f.owner.user,f.thread,restored.tasks[0].context!,restored);
 if(change==='withdrawal')removeJourneyNote(f.app.store,f.owner.user,f.project.id,source.id,note.id);
 else{const prior=f.app.store.require<Record<string,unknown>>('journey-note',note.id);f.app.store.put('journey-note',{...prior,text:'Changed shared instruction.'});}
 assert.throws(()=>f.app.orchestrator.assertCurrentInputs(f.owner.user,f.thread,restored.tasks[0].context!,restored),{code:'JOURNEY_CHANGED'});
});

test('private dependency identities survive deduplication but never appear in run/task presentation or owner HTTP responses',async t=>{
 const f=await fixture(t);const memory=f.app.knowledge.addMemory(f.owner.user,f.project.id,{title:'Private dependency',content:'Private source',kind:'brief',scope:'private'});
 f.app.knowledge.updateMemory(f.owner.user,memory.id,{status:'approved'});const current=f.app.store.require<Memory>('memory',memory.id);
 const report=compileContext({project:f.project,goal:'Inspect.',instructions:'Observe provenance.',history:[],memories:[current],retrieved:[]}).report;
 retain(f.run,report);f.task.contextDependencies=contextDependencies(f.task.contextDependencies!,report);assert.equal(f.task.contextDependencies.length,1);
 const changed=structuredClone(report);const source=changed.sources.find(s=>s.id===memory.id)!;source.sha256=hash('different revision');source.revision=(source.revision??0)+1;
 const accumulated=contextDependencies(f.task.contextDependencies,changed);assert.equal(accumulated.length,2,'Distinct admitted revisions are not overwritten');
 assert.equal(contextDependencies(accumulated,omit(changed)).length,2,'Omission cannot erase earlier dependencies');
 const snapshot=JSON.stringify(f.run);for(const user of [f.owner.user,f.member.user]){
  assert.equal(presentRun(f.app.store,user,f.run).tasks[0].contextDependencies,undefined);
  assert.equal(presentTask(f.app.store,user,f.run,f.task).contextDependencies,undefined);
 }assert.equal(JSON.stringify(f.run),snapshot,'Presentation does not mutate the execution ledger');
 f.app.store.put('run',f.run);const port=await f.app.listen();const response=await fetch('http://127.0.0.1:'+port+'/api/runs/'+f.run.id,{headers:{authorization:'Bearer '+f.owner.token}});
 assert.equal(response.status,200);assert.doesNotMatch(JSON.stringify(await response.json()),/contextDependencies/);
});
