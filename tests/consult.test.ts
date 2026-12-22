import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { AgentTask, Conversation, Evidence, ModelRoute, Project, Run } from '../src/contracts.ts';
import { consult, prepareConsult, type ConsultContext } from '../src/orchestration/consult.ts';
import { chatModelDirectory } from '../src/orchestration/chat-models.ts';
import { projectTeamProfile } from '../src/team-profile.ts';
import { consultAgents } from '../src/orchestration/consult-agents.ts';
import { RouteRouter } from '../src/routing.ts';
import { Application } from '../src/server.ts';
import { hash, id, now } from '../src/util.ts';

const ask={modelId:'local-a',prompt:'Review the collision function.'};
async function fixture(t:test.TestContext,port=1,onCall?:()=>Promise<void>) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-consult-'));
    const calls:InferenceRequest[]=[];
    const next:Partial<InferenceResult>={text:'Looks good.'};
    const endpoint={kind:'openai-compatible' as const,baseUrl:'http://127.0.0.1:'+port+'/v1',enabled:true,
        nodeIds:[],resourceGroupIds:[],maxConcurrent:2};
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,targets:[],telemetryIntervalMs:300000,
        providers:[{...endpoint,id:'engine',label:'Private provider label',tag:'local',models:[
            {model:'local-a',label:'A',capabilities:['chat','tools','vision']},
            {model:'local-b',label:'B',capabilities:['chat']},
            {model:'vectors',label:'Vectors',capabilities:['embedding']}]},
        {...endpoint,id:'external',label:'External',tag:'cloud',models:[
            {model:'local-b',label:'B',capabilities:['chat']},{model:'review',label:'Cloud',capabilities:['chat']}]}]},
        complete:async input=>{
            calls.push(input);
            if (onCall) await onCall();
            return {text:'',toolCalls:[],usage:{inputTokens:16,outputTokens:7},
                quota:{state:'unknown',observedAt:now(),source:'unknown'},
                metrics:{totalMs:10,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}},...next};
        }});
    t.after(async()=>{await app.close();await rm(directory,{force:true,recursive:true});});
    const {user}=app.store.createUser('Tester','admin');
    app.catalog.seed(user);
    const route=app.catalog.models(user).find(r=>r.model==='local-a')!;
    app.store.put<ModelRoute>('model',{...route,supportedReasoningEfforts:['medium','high']});
    const project=app.store.put<Project>('project',{id:id('prj'),ownerId:user.id,memberIds:[],name:'Example',
        description:'',routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=app.store.put<Conversation>('conversation',{id:id('conv'),projectId:project.id,ownerId:user.id,
        title:'Chat',messages:[],createdAt:now(),updatedAt:now()});
    const task:AgentTask={id:id('task'),runId:id('run'),label:'Consult',role:'primary',instruction:'Private original request',
        dependencies:[],routeId:route.id,status:'running',attempt:1,evidenceIds:[]};
    const run:Run={id:task.runId,ownerId:user.id,projectId:project.id,conversationId:chat.id,routeId:route.id,goal:task.instruction,
        mode:'chat',status:'executing',phase:'Testing',tasks:[task],iteration:0,maxIterations:32,maxParallel:1,
        budget:{maxModelCalls:50,callsUsed:0,maxOutputTokens:100000,outputTokensUsed:0},
        permissions:{write:true,commands:true,deploy:false},createdAt:now(),updatedAt:now()};
    app.store.put('run',run);
    const ctx:ConsultContext={orchestrator:app.orchestrator,user,run,task,signal:new AbortController().signal,
        checkAuthority:()=>{},readFile:async()=> 'function collide() {}'};
    const proof=(key:string)=>app.store.require<Evidence>('evidence',key);
    return {app,ctx,chat,project,calls,next,proof,route};
}

test('isolated pinned consultation returns visible answer and hashed file receipt, preserves primary route',async t=>{
    const {ctx,calls,next,proof}=await fixture(t);
    ctx.digest=hash('proposal');
    const prior=ctx.run.routeId;
    next.text='<think>private notes</think>Reviewed';
    const result=await consult(ctx,'ask_model',{...ask,reasoning:'medium',files:['game/src.js'],maxOutputTokens:1000});
    assert.equal(result.status,'succeeded',JSON.stringify(result));
    assert.equal(result.output,'Reviewed');
    assert.equal(ctx.run.budget.outputTokensUsed,7);
    assert.equal(ctx.orchestrator.store.require<{tokens:number}>('consult-budget','consult_budget_'+ctx.run.id).tokens,23);
    assert.equal(ctx.run.routeId,prior);
    assert.deepEqual(result.files,[{path:'game/src.js',sha256:hash('function collide() {}')}]);
    assert.deepEqual(result.model,{source:'local',modelId:'local-a',reasoning:'medium'});
    assert.equal(calls.length,1);
    assert.equal(calls[0].model.reasoningEffort,'medium');
    assert.equal(calls[0].model.maxOutputTokens,1000);
    assert.deepEqual(calls[0].tools,[]);
    assert.match(calls[0].messages[1].content,/function collide/);
    assert.doesNotMatch(JSON.stringify(calls[0]),/Private original request/);
    const record=proof(result.evidenceId);
    assert.equal(record.details?.consultationDigest,ctx.digest);
    assert.match(record.output,/Review the collision/);
    assert.doesNotMatch(record.output,/private notes/);
});

test('consultations recheck the effective reasoning format even when absent from the stored route',async t=>{
    const {app,ctx,route,calls}=await fixture(t);
    const model=app.catalog.config.providers.find(p=>p.id===route.providerId)!.models!.find(m=>m.model===route.model)!;
    Object.assign(model,{supportedReasoningEfforts:['medium'],reasoningEffortFormat:'template'});
    assert.equal(app.store.require<ModelRoute>('model',route.id).reasoningEffortFormat,undefined);
    const result=await consult(ctx,'ask_model',{...ask,reasoning:'medium'});
    assert.equal(result.status,'succeeded',JSON.stringify(result));
    assert.equal(calls.length,1);
    assert.equal(calls[0].model.templateReasoningEffort,'medium');
});

test('busy route does not redirect, ambiguous model lists sources, independent fan-out has an aggregate receipt',async t=>{
    const {app,ctx,route,calls,proof}=await fixture(t);
    const leases=[];
    try {
        for (let i=0;i<2;i++) leases.push(await new RouteRouter(app.catalog).reserve({preferredRouteId:route.id,
            purpose:'chat',user:ctx.user,signal:ctx.signal,maxWaitMs:0}));
        assert.equal((await consult(ctx,'ask_model',ask)).status,'busy');
        assert.equal(calls.length,0);
    } finally {for (const lease of leases) lease.release();}
    const ambiguous=await consult(ctx,'ask_model',{...ask,modelId:'local-b'});
    assert.match(ambiguous.message!,/local, openai-compatible/);
    ctx.digest=hash('fanout');
    const result=await consult(ctx,'ask_models',{prompt:ask.prompt,targets:[
        {modelId:'local-a'},{modelId:'missing'},{modelId:'local-b',source:'local'}]});
    assert.equal(result.status,'partial',JSON.stringify(result));
    assert.deepEqual(result.results?.map(r=>r.status),['succeeded','unavailable','succeeded']);
    assert.equal(new Set(result.results!.map(r=>r.evidenceId)).size,3);
    assert.equal(proof(result.evidenceId).details?.consultationDigest,ctx.digest);
    assert.equal(calls.length,2);
});

test('sensitive and escaping inputs fail closed, default cloud policy covers prompt and files, revision change blocks dispatch',async t=>{
    const {ctx,app,calls,project,proof}=await fixture(t);
    const external={...ask,modelId:'review'};
    for (const path of ['../test','.env.local','etc/key.pem','repo/id_ed25519','C:\\test','secrets.txt']) {
        assert.equal((await consult(ctx,'ask_model',{...ask,files:[path]})).status,'denied');
    }
    const blocked=await consult({...ctx,readFile:async()=>'API_KEY=never-send-me'},'ask_model',{...ask,files:['notes.txt']});
    assert.equal(blocked.status,'denied');
    assert.doesNotMatch(proof(blocked.evidenceId).output,/never-send-me/);
    assert.equal((await consult(ctx,'ask_model',external)).status,'denied');
    ctx.approveCloud=async (summary,digest)=>{
        assert.match(summary,/openai-compatible \/ review/);
        assert.match(summary,/src.js/);
        assert.match(summary,new RegExp(hash('function collide() {}')));
        assert.match(digest,/^[0-9a-f]{64}$/);
        return true;
    };
    const dispatch=await prepareConsult(ctx,'ask_model',{...external,files:['src.js']});
    app.store.put('project',{...project,consultation:{dataPolicy:'local-only',maxCalls:4,maxTokens:40000}});
    assert.equal((await dispatch(ctx.signal)).status,'denied');
    assert.equal((await consult(ctx,'ask_model',external)).status,'denied');
    assert.equal(calls.length,0);
    app.store.put('project',project);
    const accepted=await consult(ctx,'ask_model',{...external,files:['src.js']});
    assert.equal(accepted.ok,true,JSON.stringify(accepted));
    assert.equal(calls.length,1);
});

test('subordinate cannot call tools or execute arbitrary schemas and invalid JSON is isolated',async t=>{
    const {ctx,next,calls}=await fixture(t);
    const args={...ask,responseFormat:'json',jsonSchema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']}};
    for (const jsonSchema of [{pattern:'(x+)+'},{$ref:'https://example.com'},{properties:{x:{format:'url'}}}]) {
        assert.equal((await consult(ctx,'ask_model',{...args,jsonSchema})).status,'denied');
    }
    assert.equal(calls.length,0);
    next.text='{"ok":"true"}';
    assert.equal((await consult(ctx,'ask_model',args)).status,'invalid_output');
    next.text='{"ok":true}';
    assert.deepEqual((await consult(ctx,'ask_model',args)).output,{ok:true});
    next.toolCalls=[{id:'recursive',name:'ask_model',arguments:JSON.stringify(ask)}];
    assert.equal((await consult(ctx,'ask_model',ask)).status,'invalid_output');
    assert.equal(calls.length,3);
});

test('run-level budgets survive preparation, concurrent dispatch and resumed attempts',async t=>{
    const {ctx,app,calls,project}=await fixture(t);
    app.store.put('project',{...project,consultation:{dataPolicy:'ask',maxCalls:1,maxTokens:1000}});
    assert.equal((await consult(ctx,'ask_model',ask)).status,'denied');
    const prep=await prepareConsult(ctx,'ask_model',{...ask,maxOutputTokens:500});
    assert.equal((await consult(ctx,'ask_model',{...ask,maxOutputTokens:500})).status,'denied');
    assert.equal((await prep(ctx.signal)).status,'succeeded');
    assert.equal((await prep(ctx.signal)).status,'denied');
    assert.equal(calls.length,1);
});

test('embedding uses the configured local HTTP adapter and returns per-chunk hashes and dimensions',async t=>{
    let sent:string[]=[];
    const server=createServer(async (req,res)=>{
        const parts:Buffer[]=[];
        for await (const part of req) parts.push(part);
        sent=JSON.parse(Buffer.concat(parts).toString()).input;
        res.writeHead(200,{'content-type':'application/json'});
        res.end(JSON.stringify({model:'vectors',data:sent.map((_,index)=>({index,embedding:[index,0.5]}))}));
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>server.close());
    const {ctx}=await fixture(t,(server.address() as AddressInfo).port);
    ctx.readFile=async()=>'x'.repeat(1400);
    const output=await consult(ctx,'embed',{modelId:'vectors',files:['notes.md']});
    assert.equal(output.status,'succeeded',JSON.stringify(output));
    assert.deepEqual(output.vectors,[[0,0.5],[1,0.5]]);
    assert.equal(output.dimensions,2);
    assert.deepEqual(output.blocks,sent.map((text,index)=>({path:'notes.md',index,sha256:hash(text)})));
});

test('only images already sent in this conversation are passed to vision routes and revocation prevents dispatch',async t=>{
    const {app,ctx,chat,project,calls}=await fixture(t);
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const artifact=app.knowledge.addBinaryArtifact(ctx.user,project.id,'art.png',
        {bytes:Buffer.from(png,'base64'),mime:'image/png'},{attachmentScope:'chat',conversationId:chat.id});
    const args={...ask,images:[artifact.id]};
    const draft=await consult(ctx,'ask_model',args);
    assert.equal(draft.ok,false);
    app.store.put('conversation',{...chat,messages:[{role:'user',attachmentIds:[artifact.id],runId:ctx.run.id}]});
    assert.equal((await consult(ctx,'ask_model',{...args,source:'local',modelId:'local-b'})).ok,false);
    const accepted=await consult(ctx,'ask_model',args);
    assert.equal(accepted.ok,true,JSON.stringify(accepted));
    assert.match(JSON.stringify(calls[0].messages),/data:image\/png;base64/);
    assert.ok(!JSON.stringify(accepted).includes(png));
    const prepared=await prepareConsult(ctx,'ask_model',args);
    app.store.put('conversation',chat);
    assert.equal((await prepared(ctx.signal)).ok,false);
    assert.equal(calls.length,1);
});

test('isolation checks include account orchestration rights and detached jobs skip stale writes',async t=>{
    const {app,ctx,calls,route}=await fixture(t);
    const before=app.store.require<Run>('run',ctx.run.id);
    let rejected=0;
    ctx.onRejected=()=>{rejected++;};
    const dispatch=await prepareConsult({...ctx,background:true},'ask_model',ask);
    const account=app.store.require<import('../src/contracts.ts').Account>('account',route.accountId);
    app.store.put('account',{...account,accessPolicy:{version:1,source:'configuration',reason:'test',
        authKind:'api',permissions:{interactive:true,orchestrate:false,rotate:false,delegate:false}}});
    app.store.put('run',{...before,status:'succeeded'});
    const result=await dispatch(ctx.signal);
    assert.equal(result.status,'denied',JSON.stringify(result));
    assert.equal(app.store.require<Run>('run',ctx.run.id).status,'succeeded');
    await prepareConsult({...ctx,background:true},'ask_model',ask);
    assert.equal(rejected,1);
    assert.equal(calls.length,0);
});

test('a crash after reservation but before receipt cannot replay the same consultation',async t=>{
    const {app,ctx,calls}=await fixture(t);
    ctx.digest=hash('interrupted-action');
    await prepareConsult(ctx,'ask_model',ask);
    const run=app.store.require<Run>('run',ctx.run.id);
    assert.deepEqual(run.tasks[0].evidenceIds,[]);
    const second=await consult({...ctx,run,task:run.tasks[0]},'ask_model',ask);
    assert.equal(second.status,'denied');
    assert.match(second.message!,/Nessun nuovo invio/);
    assert.equal(calls.length,0);
    assert.equal(run.budget.callsUsed,1);
});

test('catalog indicates delegation access only on demand and approval includes complete payload',async t=>{
    const {app,ctx}=await fixture(t);
    const plain=chatModelDirectory(app.catalog,ctx.user,false);
    assert.ok(plain.inference.every(item=>item.delegation===undefined));
    const list=chatModelDirectory(app.catalog,ctx.user,false,true);
    assert.equal(list.inference.find(m=>m.name==='local-a')?.delegation,'allowed');
    assert.equal(list.inference.find(m=>m.name==='review')?.delegation,'ask');
    const local=chatModelDirectory(app.catalog,ctx.user,false,{dataPolicy:'local-only',maxCalls:10,maxTokens:20_000});
    assert.equal(local.inference.find(m=>m.name==='review')?.delegation,'denied');
    let approval='';
    ctx.approveCloud=async detail=>{approval=detail;return false;};
    const result=await consult(ctx,'ask_model',{modelId:'review',prompt:'A'.repeat(1000)+'prompt end',
        system:'B'.repeat(1000)+'system end',responseFormat:'json',jsonSchema:{type:'string',description:'schema end'}});
    assert.equal(result.status,'denied');
    for (const suffix of ['prompt end','system end','schema end']) assert.ok(approval.includes(suffix));
});

test('independent assistants use only selected or authorized routes, share the budget and keep tools and history private',async t=>{
    const {app,ctx,route,calls,project}=await fixture(t);
    const localB=app.catalog.models(ctx.user).find(r=>r.model==='local-b' && r.providerId===route.providerId)!;
    app.store.put('project',{...project,routes:{...project.routes,coder:localB.id}});
    const questions=[
        {question:'Describe linear interpolation.',category:'analysis',difficulty:'easy'},
        {question:'Give a scalar interpolation formula.',category:'code',difficulty:'hard'}
    ];
    const run=(batch:typeof questions)=>consultAgents({...ctx,host:app.orchestrator,routeId:route.id,args:{questions:batch}});
    ctx.run.routing={strategy:'pinned',fallbackRouteIds:[localB.id]};
    const pinned=await run([questions[1]]);
    assert.ok(pinned.ok,pinned.output);
    assert.equal(calls[0].model.id,route.model);
    assert.equal(ctx.run.budget.callsUsed,1);
    ctx.run.routing.strategy='auto';
    const batch=[questions[0],{...questions[1],question:'Write the interpolation formula in TypeScript.'}];
    const result=await run(batch);
    assert.ok(result.ok,result.output);
    assert.equal(JSON.parse(result.output).untrusted,true);
    assert.deepEqual(JSON.parse(result.output).answers.map((answer:{model:{modelId:string}})=>answer.model.modelId),['local-a','local-b']);
    assert.equal(ctx.run.budget.callsUsed,3);
    assert.equal(ctx.run.budget.outputTokensUsed,21);
    assert.equal(ctx.task.routeId,route.id);
    for(const input of calls) {
        assert.deepEqual(input.tools,[]);
        assert.doesNotMatch(JSON.stringify(input.messages),/Private original request/);
        assert.equal(input.messages.length,2);
    }
    const duplicate=await run(batch);
    assert.equal(duplicate.ok,false);
    assert.equal(calls.length,3);
});

test('assistant routing rejects private data, automatic cloud dispatch under ask policy, unauthorized team role and exhausted budget',async t=>{
    const {app,ctx,route,calls,project}=await fixture(t);
    const cloud=app.catalog.models(ctx.user).find(r=>r.model==='review')!;
    const run=(question:string,routeId=route.id)=>consultAgents({...ctx,host:app.orchestrator,routeId,
        args:{questions:[{question,category:'review',difficulty:'medium'}]}});
    assert.equal((await run('Authorization: example')).ok,false);
    assert.equal((await run('Public question',cloud.id)).ok,false);
    ctx.run.infrastructurePrivate=true;
    assert.equal((await run('Private context')).ok,false);
    delete ctx.run.infrastructurePrivate;
    app.store.put('project',{...project,teamProfile:{...projectTeamProfile(project),source:'configured',roles:[]}});
    assert.equal((await run('Denied role')).ok,false);
    app.store.put('project',project);
    ctx.run.budget.maxModelCalls=1;
    assert.equal((await run('Exhausted quota')).ok,false);
    assert.equal(calls.length,0);
});

test('assistant scheduling runs two independent questions at once, releases capacity and preserves request order', {timeout:8000},async t=>{
    let active=0,peak=0;
    const ready=Promise.withResolvers<void>();
    const {app,ctx,route,calls}=await fixture(t,1,async()=>{
        peak=Math.max(peak,++active);
        if (active===2) ready.resolve();
        await ready.promise;
        active--;
    });
    const questions=['First','Second','Third'].map(question=>({question,category:'code',difficulty:'medium'}));
    const reply=await consultAgents({...ctx,host:app.orchestrator,routeId:route.id,args:{questions}});
    assert.equal(reply.ok,true);
    assert.equal(peak,2);
    assert.equal(calls.length,3);
    assert.equal(active,0);
    assert.deepEqual(JSON.parse(reply.output).answers.map((answer:{index:number})=>answer.index),[0,1,2]);
});

test('assistant groups fill authorized slots and queue overflow without dropping work', {timeout:8000},async t=>{
    let active=0,peak=0;
    const ready=Promise.withResolvers<void>();
    const {app,ctx,route,project,calls}=await fixture(t,1,async()=>{
        peak=Math.max(peak,++active);
        if (active===4) ready.resolve();
        await ready.promise;
        active--;
    });
    const cloud=app.catalog.models(ctx.user).find(r=>r.model==='review')!;
    ctx.run.routing={strategy:'auto',fallbackRouteIds:[cloud.id]};
    app.store.put('project',{...project,consultation:{dataPolicy:'cloud-allowed',maxCalls:8,maxTokens:100_000}});
    const questions=['analysis','planning','testing','code','review','planning','analysis']
        .map((category,index)=>({question:'Subtask '+index,category}));
    const output=await consultAgents({...ctx,host:app.orchestrator,routeId:route.id,args:{questions}});
    const {answers}=JSON.parse(output.output);
    assert.deepEqual(answers.map((answer:{category:string})=>answer.category),questions.map(q=>q.category));
    assert.ok(answers.every((answer:{ok:boolean})=>answer.ok),output.output);
    assert.equal(peak,4);
    assert.equal(active,0);
    assert.equal(calls.length,7);
    assert.equal(ctx.run.budget.callsUsed,7);
    assert.equal(calls.slice(0,4).filter(call=>call.model.id===cloud.model).length,2);
});

test('each local agent sees only the assigned verified snapshot and sensitive files stay blocked',async t=>{
    const {app,ctx,route,calls,proof}=await fixture(t);
    const reads:string[]=[];
    ctx.readFile=async path=>{reads.push(path);return 'export const name = "'+path+'";';};
    const request=(files:string[])=>({files,question:'Suggest tests.'});
    const questions=[request(['a.ts']),request(['b.ts']),request(['a.ts']),request(['.env']),request(['../a.ts'])];
    const reply=await consultAgents({...ctx,host:app.orchestrator,routeId:route.id,args:{questions}});
    const {answers}=JSON.parse(reply.output);
    assert.deepEqual(answers.map((answer:{status:string})=>answer.status),['succeeded','succeeded','duplicate','denied','denied']);
    assert.deepEqual(reads,['a.ts','b.ts']);
    assert.equal(calls.length,2);
    for(const [index,name] of reads.entries()) {
        const input=calls.find(call=>JSON.stringify(call.messages).includes(name))!;
        assert.deepEqual(input.tools,[]);
        assert.doesNotMatch(JSON.stringify(input.messages),/Private original request/);
        assert.equal(JSON.stringify(input.messages).includes(reads[1-index]),false);
        const info=JSON.parse(proof(answers[index].evidenceId).output);
        assert.deepEqual(info.files,[{path:name,sha256:hash('export const name = "'+name+'";')}]);
    }
});

test('explicit cloud consultations require separate consent and never receive local agent snapshots',async t=>{
    const {app,ctx,calls,project}=await fixture(t);
    const cloud=app.catalog.models(ctx.user).find(r=>r.model==='review')!;
    const approvals:string[]=[];
    let reads=0;
    ctx.readFile=async()=>{reads++;return 'text';};
    ctx.approveCloud=async detail=>{approvals.push(detail);return detail.includes('accept');};
    const questions=[{question:'reject'}, {question:'accept'}, {question:'read file',files:['notes.txt']}];
    const reply=await consultAgents({...ctx,host:app.orchestrator,routeId:cloud.id,args:{questions}});
    assert.deepEqual(JSON.parse(reply.output).answers.map((r:{status:string})=>r.status),['denied','succeeded','unavailable']);
    assert.equal(approvals.length,2);
    assert.equal(calls.length,1);
    assert.match(JSON.stringify(calls[0].messages),/accept/);
    app.store.put('project',{...project,consultation:{dataPolicy:'cloud-allowed',maxCalls:5,maxTokens:100_000}});
    const blocked=await consultAgents({...ctx,host:app.orchestrator,routeId:cloud.id,args:{questions:[questions[2]]}});
    assert.equal(blocked.ok,false);
    assert.equal(reads,0);
    assert.equal(calls.length,1);
});

test('project concurrency, role tools and the consultation budget bound independent assistant jobs',async t=>{
    let active=0,peak=0;
    const {app,ctx,calls,project,route}=await fixture(t,1,async()=>{
        peak=Math.max(peak,++active);
        await new Promise<void>(resolve=>setImmediate(resolve));
        active--;
    });
    const team=projectTeamProfile(project);
    team.source='configured';
    team.limits.maxParallel=1;
    team.roles=[{...team.roles[0],modelRouteIds:[route.id],tools:[]}];
    app.store.put('project',{...project,teamProfile:team,consultation:{dataPolicy:'local-only',maxCalls:2,maxTokens:100_000}});
    const questions=[{question:'Read this file',files:['index.ts']},{question:'Analyze'},{question:'Plan',category:'planning'},
        {question:'Over budget'},{question:'Write',category:'code'}];
    const reply=await consultAgents({...ctx,host:app.orchestrator,routeId:route.id,args:{questions}});
    assert.deepEqual(JSON.parse(reply.output).answers.map((r:{status:string})=>r.status),
        ['unavailable','succeeded','succeeded','denied','unavailable']);
    assert.equal(calls.length,2);
    assert.equal(peak,1);
});

test('a visual subtask selects only a local vision-capable assistant for images in the active conversation',async t=>{
    const {app,ctx,route,calls,chat,project}=await fixture(t);
    const localB=app.catalog.models(ctx.user).find(r=>r.model==='local-b' && r.providerId===route.providerId)!;
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const artifact=app.knowledge.addBinaryArtifact(ctx.user,project.id,'art.png',
        {bytes:Buffer.from(png,'base64'),mime:'image/png'},{attachmentScope:'chat',conversationId:chat.id});
    const questions=[{question:'Describe the image.',images:[artifact.id]}];
    const dispatch=()=>consultAgents({...ctx,host:app.orchestrator,routeId:localB.id,args:{questions}});
    ctx.run.routing={strategy:'auto',fallbackRouteIds:[route.id]};
    assert.equal((await dispatch()).ok,false);
    app.store.put('conversation',{...chat,messages:[{role:'user',attachmentIds:[artifact.id],runId:ctx.run.id}]});
    assert.equal((await dispatch()).ok,true);
    assert.equal(calls.length,1);
    assert.equal(calls[0].model.id,route.model);
    assert.match(JSON.stringify(calls[0].messages),/image_url/);
});

test('assistant reservations respect native web output in flight and leave space for the parent answer',async t=>{
    const {app,ctx,route,calls}=await fixture(t);
    const {run,task}=ctx;
    run.budget.maxOutputTokens=1200+512+256;
    run.budget.maxModelCalls=3;
    assert.equal(app.orchestrator.reserveOutput(run,1200,task),1200);
    app.orchestrator.reserveCall(run,task);
    const dispatch=(difficulty:string)=>consultAgents({...ctx,host:app.orchestrator,routeId:route.id,
        args:{questions:[{question:'Plan the interfaces.',difficulty}]}});
    assert.equal((await dispatch('medium')).ok,false);
    assert.equal(calls.length,0);
    assert.equal((await dispatch('easy')).ok,true);
    assert.equal(run.budget.callsUsed,2);
    assert.equal(run.budget.outputTokensUsed,7);
    assert.equal(calls.length,1);
});

test('isolated high-effort advice fits spare policy tokens and preserves explicit response limits',async t=>{
    const {app,ctx,route,calls,project}=await fixture(t);
    app.store.put('model',{...route,contextWindow:262144,supportedReasoningEfforts:['low','max']});
    app.store.put('project',{...project,consultation:{dataPolicy:'local-only',maxCalls:4,maxTokens:40000}});
    assert.equal((await consult(ctx,'ask_model',{...ask,reasoning:'max'})).status,'succeeded');
    assert.equal(calls[0].model.reasoningEffort,'max');
    assert.ok(calls[0].model.maxOutputTokens!>39000 && calls[0].model.maxOutputTokens!<40000);
    assert.equal((await consult(ctx,'ask_model',{...ask,reasoning:'max',maxOutputTokens:12345})).status,'succeeded');
    assert.equal(calls[1].model.maxOutputTokens,12345);
    assert.equal(ctx.run.budget.outputTokensUsed,14);
});

test('hard advice on a compatible local model inherits the requested effort without inflating easy checks',async t=>{
    const {app,ctx,route,calls}=await fixture(t);
    app.store.put('model',{...route,contextWindow:262144,supportedReasoningEfforts:['low','max']});
    ctx.run.reasoningEffort='max';
    const askAgent=async(difficulty:string)=>{
        const questions=[{question:'Review '+difficulty,category:'code',difficulty}];
        const reply=await consultAgents({...ctx,host:app.orchestrator,routeId:route.id,args:{questions}});
        assert.ok(reply.ok,reply.output);
        return calls.at(-1)!.model;
    };
    const hard=await askAgent('hard');
    assert.equal(hard.reasoningEffort,'max');
    assert.equal(hard.maxOutputTokens,65536);
    assert.equal((await askAgent('easy')).maxOutputTokens,512);
});
