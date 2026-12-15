import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { InferenceRequest } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { AgentTask, Conversation, Project, Run, User } from '../src/contracts.ts';
import { consultTools, type ConsultContext } from '../src/orchestration/consult.ts';
import { delegationTools, executeDelegation, recoverDelegations, stopDelegations } from '../src/orchestration/delegation.ts';
import { Application } from '../src/server.ts';
import { defaultConsultationPolicy } from '../src/shared/consultation-policy.ts';
import { id, now } from '../src/util.ts';

const args = {modelId:'advisor', prompt:'Review the character movement rules.'};
async function setup(t:test.TestContext, block=false) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-delegation-'));
    const requests:InferenceRequest[]=[];
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'local',label:'Local',kind:'openai-compatible',tag:'local',baseUrl:'http://127.0.0.1:1/v1',
            nodeIds:['strix01'],resourceGroupIds:['strix01-memory'],maxConcurrent:1,enabled:true,
            models:[{model:'advisor',label:'Advisor',contextWindow:32000,capabilities:['chat','tools']}]},
            {id:'external',label:'External',kind:'openai-compatible',tag:'cloud',baseUrl:'http://127.0.0.1:1/v1',
                nodeIds:[],resourceGroupIds:[],enabled:true,models:[{model:'cloud-review',label:'Review',capabilities:['chat']}]}]},
        complete:async request=>{
            requests.push(request);
            if (block) await delay(10_000, undefined, {signal:request.signal});
            return {text:'Use a fixed physics step.',toolCalls:[],usage:{inputTokens:10,outputTokens:10},
                quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
        }});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const {store}=app, owner=store.createUser('Owner','admin'), other=store.createUser('Other','operator');
    app.catalog.seed(owner.user);
    const routeId=app.catalog.models(owner.user).find(model=>model.model==='advisor')!.id;
    const project=store.put<Project>('project',{id:id('prj'),ownerId:owner.user.id,memberIds:[other.user.id],
        name:'Platformer',description:'',routes:{primary:routeId},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=(actor:User)=>store.put<Conversation>('conversation',{id:id('conv'),ownerId:actor.id,projectId:project.id,
        title:'Level design',messages:[],createdAt:now(),updatedAt:now()});
    const thread=chat(owner.user);
    const turn=(user=owner.user, conversation=thread):ConsultContext=>{
        const runId=id('run');
        const task:AgentTask={id:id('task'),runId,label:'Chat',role:'primary',instruction:'Review',dependencies:[],
            routeId,status:'running',attempt:1,evidenceIds:[]};
        const run:Run={id:runId,ownerId:user.id,projectId:project.id,conversationId:conversation.id,goal:'Review',
            mode:'chat',status:'executing',phase:'chat',routeId,tasks:[task],iteration:1,maxIterations:1,maxParallel:1,
            budget:{callsUsed:1,maxModelCalls:20,outputTokensUsed:100,maxOutputTokens:100000},
            permissions:{write:false,commands:false,deploy:false},createdAt:now(),updatedAt:now()};
        store.put('run',run);
        return {orchestrator:app.orchestrator,user,run,task,signal:new AbortController().signal,checkAuthority:()=>{}};
    };
    return {app,store,owner,other,project,chat,thread,turn,requests};
}

test('project owner sets consultation limits over HTTP, rejects stale, unauthorized, malformed updates',async t=>{
    const {app,store,owner,other,project}=await setup(t);
    const port=await app.listen();
    const update=async(token:string,policy:object,expected=defaultConsultationPolicy)=>{
        const response=await fetch('http://127.0.0.1:'+port+'/api/projects/'+project.id+'/consultation',{
            method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({expected,policy})});
        await response.json();
        return response.status;
    };
    const policy={dataPolicy:'local-only',maxCalls:4,maxTokens:4000} as const;
    assert.equal(await update(other.token,policy),403);
    for (const invalid of [{dataPolicy:'allow'},{maxCalls:1000},{maxTokens:-1},{maxTokens:1.9},{ownerId:other.user.id}])
        assert.equal(await update(owner.token,{...policy,...invalid}),400);
    assert.equal(await update(owner.token,policy),200);
    assert.deepEqual(store.projectFor(owner.user,project.id).consultation,policy);
    assert.equal(await update(owner.token,{...policy,dataPolicy:'cloud-allowed'}),409);
    assert.equal(await update(owner.token,{...policy,maxCalls:0},policy),200);
});

test('one isolated consultation, one reservation and durable results across turns only in the same chat',async t=>{
    const {turn,store,owner,other,chat,requests,thread}=await setup(t);
    const ask=consultTools().find(tool=>tool.name==='ask_model')!;
    assert.deepEqual(delegationTools(ask)[0].parameters,ask.parameters);
    const context=turn();
    const first=await executeDelegation(context,'delegate_task',args);
    assert.equal(first.status,'queued');
    const taskId=first.taskId!;
    const duplicate=await executeDelegation(context,'delegate_task',{prompt:args.prompt,modelId:args.modelId});
    assert.equal(duplicate.taskId,taskId);
    const later=turn();
    const read=await executeDelegation(later,'get_task',{taskId,waitMs:2000});
    assert.equal(read.status,'succeeded',JSON.stringify(read));
    assert.equal(read.result?.output,'Use a fixed physics step.');
    assert.ok(store.get('evidence',read.result!.evidenceId));
    assert.ok(store.get('evidence',read.evidenceId));
    assert.equal(context.run.budget.callsUsed,2);
    assert.equal(requests.length,1);
    assert.deepEqual(requests[0].tools,[]);
    recoverDelegations(store);
    assert.deepEqual((await executeDelegation(later,'get_task',{taskId})).result,read.result);
    for (const peer of [turn(other.user,chat(other.user)),turn(owner.user,chat(owner.user))]) {
        for (const tool of ['get_task','cancel_task']) {
            const denied=await executeDelegation(peer,tool,{taskId});
            assert.equal(denied.status,'denied');
            assert.equal(denied.result,undefined);
        }
    }
    store.put('conversation',{...thread,historyRevision:1});
    assert.equal((await executeDelegation(later,'get_task',{taskId})).status,'denied');
});

test('cancellation aborts running inference and late completion cannot replace cancellation',async t=>{
    const {turn,requests,store}=await setup(t,true);
    const context=turn();
    const {taskId}=await executeDelegation(context,'delegate_task',args);
    const before=await executeDelegation(context,'get_task',{taskId,waitMs:5});
    assert.equal(before.status,'running',JSON.stringify(before));
    assert.equal((await executeDelegation(context,'cancel_task',{taskId})).status,'cancelled');
    await stopDelegations(store);
    assert.equal(requests.length,1);
    assert.equal(requests[0].signal.aborted,true);
    assert.equal(store.require<{status:string}>('delegated-task',taskId!).status,'cancelled');
});

test('coordinator recovers unfinished jobs without dispatch, and deletion removes the private job records',async t=>{
    const {app,store,owner,project,thread,requests}=await setup(t);
    for (const status of ['running','queued']) store.put('delegated-task',{id:id('consult'),status,
        ownerId:owner.user.id,projectId:project.id,conversationId:thread.id});
    await app.listen();
    assert.deepEqual(store.all<{status:string}>('delegated-task').map(row=>row.status),['failed','failed']);
    assert.equal(requests.length,0);
    store.deleteConversation(owner.user,thread.id);
    assert.deepEqual(store.all('delegated-task'),[]);
});

test('zero per-turn budget rejects the job immediately and never contacts the model',async t=>{
    const {turn,store,project,requests}=await setup(t);
    store.put('project',{...project,consultation:{...defaultConsultationPolicy,maxCalls:0}});
    const ctx=turn();
    const response=await executeDelegation(ctx,'delegate_task',args);
    assert.equal(response.status,'denied',JSON.stringify(response));
    assert.equal(response.ok,false);
    assert.equal((await executeDelegation(ctx,'get_task',{taskId:response.taskId})).status,'failed');
    assert.equal(requests.length,0);
    assert.equal(ctx.run.budget.callsUsed,1);
});

test('queued consultation loses authority before provider dispatch if the project policy changes',async t=>{
    const {turn,store,project,requests,app}=await setup(t);
    const ctx=turn();
    const original=app.catalog.activate.bind(app.catalog);
    let resolve!:()=>void;
    const pending=new Promise<void>(r=>{resolve=r;});
    t.mock.method(app.catalog,'activate',async (...params:Parameters<typeof original>)=>{
        await pending;
        return original(...params);
    });
    const job=await executeDelegation(ctx,'delegate_task',args);
    store.put('project',{...project,consultation:{...defaultConsultationPolicy,dataPolicy:'local-only'}});
    resolve();
    const response=await executeDelegation(ctx,'get_task',{taskId:job.taskId,waitMs:2000});
    assert.equal(response.status,'failed');
    assert.equal(requests.length,0);
});

test('HTTP tool loop can delegate and poll the same local resource without holding the chat lease',async t=>{
    const {app,thread,owner,project,requests}=await setup(t);
    const complete=app.orchestrator.completion;
    let round=0;
    app.orchestrator.completion=async request=>{
        if (!request.tools?.length) return complete(request);
        assert.ok(request.tools.find(tool=>tool.name==='delegate_task' && Array.isArray(tool.parameters.required) && tool.parameters.required.includes('modelId')));
        const tools=request.messages.filter(m=>m.role==='tool');
        const outcome=tools.length ? JSON.parse(String(tools.at(-1)!.content)) : null;
        const answer=await complete(request);
        round++;
        if (round===1) return {...answer,text:'',toolCalls:[{id:'one',name:'delegate_task',arguments:JSON.stringify(args)}]};
        if (round===2) {
            assert.ok(outcome.taskId,JSON.stringify(outcome));
            return {...answer,text:'',toolCalls:[{id:'two',name:'get_task',arguments:JSON.stringify({taskId:outcome.taskId,waitMs:1500})}]};
        }
        assert.equal(outcome.result?.output,'Use a fixed physics step.',JSON.stringify(outcome));
        return {...answer,text:'Usa un intervallo fisso per la fisica.'};
    };
    const port=await app.listen();
    const response=await fetch('http://127.0.0.1:'+port+'/api/conversations/'+thread.id+'/messages',{
        method:'POST',headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},
        body:JSON.stringify({text:'Chiedi un secondo parere al modello advisor sulla fisica del gioco.',mode:'chat',routeId:project.routes.primary,webSearch:false})});
    const body=await response.json() as {id:string};
    assert.equal(response.status,202,JSON.stringify(body));
    await app.orchestrator.idle(body.id);
    const run=app.store.require<Run>('run',body.id);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(round,3);
    assert.equal(requests.length,4);
    assert.deepEqual(run.tasks[0].actions?.map(action=>action.title),['delegate_task','get_task']);
});

test('cloud preflight waits for an explicit decision before returning a job or dispatching',async t=>{
    const {turn,requests}=await setup(t);
    const context=turn();
    const request=Promise.withResolvers<void>(), decision=Promise.withResolvers<boolean>();
    context.approveCloud=async()=>{ request.resolve(); return decision.promise; };
    let returned=false;
    const pending=executeDelegation(context,'delegate_task',{...args,modelId:'cloud-review'})
        .then(job=>{ returned=true; return job; });
    await Promise.race([request.promise,pending]);
    assert.equal(requests.length,0);
    assert.equal(returned,false);
    decision.resolve(false);
    const job=await pending;
    assert.equal(job.status,'denied');
    assert.equal(requests.length,0);
});

test('a provider timeout is returned as a bounded job failure without interrupting the parent',async t=>{
    const {turn,requests,store}=await setup(t,true);
    const context=turn();
    const job=await executeDelegation(context,'delegate_task',{...args,timeoutMs:1000});
    const result=await executeDelegation(context,'get_task',{taskId:job.taskId,waitMs:5000});
    assert.equal(result.status,'failed');
    assert.equal(result.result?.status,'timeout');
    assert.equal(requests.length,1);
    assert.equal(requests[0].signal.aborted,true);
    assert.equal(store.require<Run>('run',context.run.id).status,'executing');
});
