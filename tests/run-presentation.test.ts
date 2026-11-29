import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { ContextReport, Conversation, Memory, Project, Run } from '../src/contracts.ts';
import { replaceRunGrants } from '../src/run-access.ts';
import { now } from '../src/util.ts';

test('shared run views redact private context sources across bootstrap, history, detail, tasks and controls without changing execution state', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-context-view-'));
    const app = new Application({directory,config:{...defaultConfig(),port:0,nodes:[],links:[],providers:[],targets:[],resourceGroups:[]}});
    t.after(async () => { await app.close(); await rm(directory,{recursive:true,force:true}); });
    const owner = app.store.createUser('Owner','operator'), colleague = app.store.createUser('Colleague','operator');
    const stamp = now();
    const project: Project = {id:'project-view',ownerId:owner.user.id,memberIds:[colleague.user.id],name:'Shared work',description:'',routes:{},verifyRecipeIds:[],createdAt:stamp,updatedAt:stamp};
    app.store.put('project',project);
    const conversation: Conversation = {id:'chat-private',ownerId:owner.user.id,projectId:project.id,title:'Private conversation title',messages:[],createdAt:stamp,updatedAt:stamp};
    app.store.put('conversation',conversation);
    const artifact = app.knowledge.addArtifact(owner.user,project.id,'PRIVATE_ATTACHMENT_TITLE.md','Private attachment text');
    const memory: Memory = {id:'private-memory',projectId:project.id,ownerId:owner.user.id,scope:'private',kind:'brief',title:'PRIVATE_MEMORY_TITLE',content:'Private memory text',status:'approved',revision:1,sourceIds:[],createdAt:stamp,updatedAt:stamp};
    app.store.put('memory',memory);
    const shared = {...memory,id:'shared-memory',scope:'project' as const,title:'PUBLIC_PROJECT_NOTE'};
    app.store.put('memory',shared);
    const citation = (sourceId:string) => ({sourceId,passageId:'passage-private',sourceHash:'source-private-hash',excerptHash:'excerpt-private-hash',scope:'private' as const,start:0,end:10});
    const report: ContextReport = {budgetTokens:10000,estimatedTokens:100,reservedOutputTokens:1000,estimator:'fixture',truncated:false,sources:[
        {id:artifact.id,kind:'attachment',title:artifact.name,included:true,estimatedTokens:10,reason:'Included',sha256:artifact.sha256,citation:citation(artifact.id)},
        {id:memory.id,kind:'memory',title:memory.title,included:true,estimatedTokens:10,reason:'Included',revision:1,sha256:'private-memory-hash',citation:citation(memory.id)},
        {id:shared.id,kind:'memory',title:shared.title,included:true,estimatedTokens:10,reason:'Included',revision:1},
        {id:'old-message',kind:'history',title:'OLD_PRIVATE_CHAT_TITLE',included:true,estimatedTokens:10,reason:'Included',sha256:'private-chat-hash'}
    ]};
    const run: Run = {id:'run-view',ownerId:owner.user.id,projectId:project.id,conversationId:conversation.id,goal:'Visible mission goal',mode:'mission',status:'queued',phase:'Queued',routeId:'route',iteration:0,maxIterations:3,maxParallel:1,
        budget:{maxModelCalls:48,maxOutputTokens:64000,callsUsed:0,outputTokensUsed:0},permissions:{write:false,commands:false,deploy:false},createdAt:stamp,updatedAt:stamp,
        tasks:[{id:'task-view',runId:'run-view',label:'Visible assignment',instruction:'Visible task instructions',role:'researcher',routeId:'route',dependencies:[],status:'queued',attempt:1,evidenceIds:[],context:report}]};
    app.store.put('run',run);
    app.store.recordContextManifest(owner.user,{runId:run.id,taskId:run.tasks[0].id,routeId:run.routeId,report,messages:[{role:'user',content:'PRIVATE_EXACT_PROMPT'}]});
    replaceRunGrants(app.store,owner.user,run.id,{expectedRevision:0,grants:[{userId:colleague.user.id,capabilities:['steer']}]});
    const base = 'http://127.0.0.1:' + await app.listen(), headers = {authorization:'Bearer '+colleague.token,'content-type':'application/json'};
    const safe = (value:unknown) => {
        const text = JSON.stringify(value);
        assert.doesNotMatch(text,/PRIVATE_ATTACHMENT_TITLE|PRIVATE_MEMORY_TITLE|OLD_PRIVATE_CHAT_TITLE|private-(?:chat|memory)-hash|source-private-hash|excerpt-private-hash|PRIVATE_EXACT_PROMPT/);
        assert.match(text,/PUBLIC_PROJECT_NOTE/);
    };
    for (const url of ['/api/bootstrap','/api/runs','/api/runs/'+run.id,'/api/runs/'+run.id+'/dossier','/api/runs/'+run.id+'/tasks','/api/runs/'+run.id+'/context?includeMessages=true']) {
        const response = await fetch(base+url,{headers}); assert.equal(response.status,200,url); safe(await response.json());
    }
    const pause = await fetch(base+'/api/runs/'+run.id+'/pause',{method:'POST',headers,body:JSON.stringify({expectedUpdatedAt:run.updatedAt})});
    assert.equal(pause.status,200); safe(await pause.json());
    // The coordinator's full prompt and provenance were not mutated by a viewer.
    assert.equal(app.store.require<Run>('run',run.id).tasks[0].context!.sources[0].title,artifact.name);
    assert.equal(app.store.contextManifests(owner.user,run.id,{includeMessages:true})[0].assembledMessages![0].content,'PRIVATE_EXACT_PROMPT');
    // A previously shared memory loses its title immediately after withdrawal.
    app.store.put('memory',{...shared,status:'retired'});
    const withdrawn = await fetch(base+'/api/runs/'+run.id,{headers});
    assert.doesNotMatch(await withdrawn.text(),/PUBLIC_PROJECT_NOTE/);
    replaceRunGrants(app.store,owner.user,run.id,{expectedRevision:1,grants:[]});
    assert.equal((await fetch(base+'/api/runs/'+run.id,{headers})).status,404);
});
