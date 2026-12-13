import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Application} from '../src/server.ts';
import {defaultConfig,type Config} from '../src/config.ts';
import type {Approval,Conversation,Project,Run} from '../src/contracts.ts';
import {validateActionArguments} from '../src/action-validation.ts';
import {parsePlan} from '../src/orchestration/structured-output.ts';
import {codexWorkspaceReply,codexWorkspaceSchema,completeWorkspaceText,workspaceProposalSchema,workspaceTextReply,type WorkspaceResponsePurpose} from '../src/orchestration/text-workspace-tools.ts';

const purpose:WorkspaceResponsePurpose={kind:'plan',maxTasks:1,roles:[{id:'implementer',modelKeys:['m_'+ 'a'.repeat(24)]}]};
const plan={tasks:[{id:'write',title:'Implement',role:'implementer',instruction:'Create the requested file after approval.',dependsOn:[] as string[],modelKey:'m_'+'a'.repeat(24)}]};
const read={name:'read_file',description:'Read an observed file.',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}};

test('plan schema and text decoder preserve tasks, optional model keys and the old answer-wrapped plan without executing them',()=>{
 const schema=workspaceProposalSchema([read],purpose);
 for(const value of [plan,{tasks:plan.tasks.map(({modelKey,...task})=>task)},{tool:'read_file',arguments:{path:'base.txt'}}])validateActionArguments({name:'plan-response',parameters:schema},value);
 for(const value of [{answer:'Work completed.'},{tasks:[{...plan.tasks[0],role:'admin'}]},{tasks:[{...plan.tasks[0],modelKey:'m_'+'b'.repeat(24)}]},
  {tasks:[{...plan.tasks[0],accountId:'forged'}]},{tasks:[...plan.tasks,...plan.tasks]}])assert.throws(()=>validateActionArguments({name:'plan-response',parameters:schema},value));
 for(const value of [JSON.stringify(plan),JSON.stringify({answer:JSON.stringify(plan)})]){
  const decoded=workspaceTextReply(value,[read],purpose);assert.equal(decoded.malformed,false);assert.deepEqual(JSON.parse(decoded.text),plan);assert.deepEqual(decoded.calls,[]);
 }
 assert.equal(workspaceTextReply('I created the file.',[read],purpose,true).malformed,true);
 const cycle={tasks:[{...plan.tasks[0],role:'coder',dependsOn:['write']}]};
 const decoded=workspaceTextReply(JSON.stringify(cycle),[read],purpose);assert.equal(decoded.malformed,false);assert.throws(()=>parsePlan(decoded.text),/ciclo|Dipendenze/);
});

test('Codex plan_json keeps plan data separate from tool calls and rejects unoffered roles or model keys',()=>{
 const schema=codexWorkspaceSchema([read],purpose),wrap=(value:unknown)=>JSON.stringify({response:value});
 const encoded=wrap({plan_json:JSON.stringify(plan)});validateActionArguments({name:'codex-plan',parameters:schema},JSON.parse(encoded));
 assert.deepEqual(JSON.parse(codexWorkspaceReply(encoded,[read],purpose)!),plan);
 assert.equal(codexWorkspaceReply(wrap({plan_json:JSON.stringify({tasks:[{...plan.tasks[0],modelKey:'m_'+'b'.repeat(24)}]})}),[read],purpose),undefined);
 for(const value of [{answer:'done'},{review_json:'{}'},{plan_json:'prose'},{tool:'write_file',arguments_json:'{}'}])assert.equal(codexWorkspaceReply(wrap(value),[read],purpose),undefined);
 assert.equal(workspaceTextReply(codexWorkspaceReply(wrap({tool:'read_file',arguments_json:'{"path":"base.txt"}'}),[read],purpose)!,[read],purpose).calls[0].name,'read_file');
});

test('buffered workspace provider observes split thinking tags without streaming thoughts or tool proposals',async()=>{
 let active=0;
 await completeWorkspaceText({connection:{id:'local',kind:'openai-compatible',label:'Fixture'},model:{id:'model'},
  messages:[{role:'user',content:'Inspect the file'}],tools:[read],signal:new AbortController().signal,
  onText:()=>assert.fail('buffered text must remain private'),onReasoningActivity:()=>active++},
  async request=>{
   request.onText('<thi');request.onText('nk>Private</think>{"answer":"Done"}');
   return {text:'{"answer":"Done"}',toolCalls:[],quota:{state:'unknown',source:'unknown'}};
  },0,()=>{},purpose);
 assert.equal(active,1);
});

test('Claude plan transport advertises a plan final object instead of an answer and preserves the planner assignment',async()=>{
 let captured:any;
 const result=await completeWorkspaceText({connection:{id:'claude',kind:'claude-cli',label:'Fixture'},model:{id:'model'},
  messages:[{role:'user',content:'ASSIGNMENT: plan the work; do not execute it.'}],tools:[read],signal:new AbortController().signal,onText:()=>{}},
  async request=>{captured=request;return{text:JSON.stringify(plan),toolCalls:[],quota:{state:'unknown',source:'unknown'}};},0,()=>{},purpose);
 assert.equal(captured.messages[0].content,'ASSIGNMENT: plan the work; do not execute it.');
 assert.match(captured.messages.at(-1).content,/mission planning phase/);assert.doesNotMatch(captured.messages.at(-1).content,/finish with \{"answer"/);
 validateActionArguments({name:'claude-plan',parameters:captured.outputSchema},JSON.parse(result.text));
 assert.deepEqual(workspaceTextReply(result.text,[read],purpose).calls,[]);
});

async function eventually(predicate:()=>boolean){const end=Date.now()+10000;while(!predicate()){assert(Date.now()<end,'Expected state did not appear');await new Promise(r=>setTimeout(r,5));}}

for(const outcome of ['approve','reject','conflict'] as const)test(`16k HTTP mission bounds review repair (${outcome}) without repeating six worker tools or approvals`,async t=>{
 const bytes='exact worker output\r\n東京\n';let plans=0,workerCalls=0,reviewCalls=0,searches=0,streamedConflicts=0;const observedRoles:string[]=[];
 const nonblockingNote='Hashes were observed through the canonical read tools; no separate hashing command was executed.';
 const expectedCommandOutput=outcome==='reject'?'required command output\n':'canonical command output\n';
 let reviewAttemptId:string|undefined,workerReceiptIds:string[]=[];
 let app:Application;
 const engine=createServer(async(req,res)=>{
  try{
   let body='';for await(const chunk of req)body+=chunk;const request=JSON.parse(body),schema=request.response_format?.json_schema?.schema;
   assert.equal(request.response_format?.type,'json_schema');assert.equal(request.response_format.json_schema.strict,true);assert.deepEqual(request.tools,undefined);
   const inventoryLine=request.messages.at(-1).content.split('\n').find((line:string)=>line.startsWith('Allowed tools and schemas: '));
   assert(inventoryLine,'A compatible engine may apply grammar without putting its schema into model context');
   const inventory=JSON.parse(inventoryLine.slice('Allowed tools and schemas: '.length));
   for(const tool of inventory){
    const branch=schema.anyOf.find((item:any)=>item.properties?.tool?.enum.includes(tool.name));assert(branch);
    assert.deepEqual(tool.parameters,branch.properties.arguments,'HTTP prompt and decoding schema must expose identical argument contracts');
   }

   const role=request.messages.find((m:any)=>m.role==='system')?.content.match(/Your role: ([a-z]+)/)?.[1];observedRoles.push(role);
   let value:unknown;
   if(role==='primary'){
    plans++;assert.equal(workerCalls,0);assert.equal(searches,0,'Planner must not perform the workers public search');
    const finals=schema.anyOf.find((branch:any)=>branch.properties?.tasks);assert(finals,'Planner needs its own final schema');
    const offered=finals.properties.tasks.items.anyOf.find((branch:any)=>branch.properties.role.enum.includes('implementer'));assert(offered);
    assert(!schema.anyOf.some((branch:any)=>['write_file','run_command'].includes(branch.properties?.tool?.enum[0])));
    assert.match(request.messages.at(-1).content,/mission planning phase/);
    if(plans===2)assert(request.messages.some((m:any)=>m.content.includes('coordinator rejected the previous plan')));
    value={tasks:[{id:'write',title:'Implement',role:'implementer',instruction:'Create product.txt with the exact requested bytes. Return observed result.',dependsOn:plans===1?['write']:[],modelKey:offered.properties.modelKey.enum[0]}]};
   }else if(role==='coder'){
    workerCalls++;assert.equal(plans,2);assert(app.store.replay(owner.user.id).some(event=>event.type==='plan.created'));
    value=workerCalls===1?{tool:'write_file',arguments:{path:'product.txt',content:bytes}}:
      workerCalls===2?{tool:'read_file',arguments:{path:'product.txt'}}:
      workerCalls===3?{tool:'find_files',arguments:{query:'product'}}:
      workerCalls===4?{tool:'run_command',arguments:{recipeId:'observed-command'}}:
      workerCalls===5?{tool:'search_files',arguments:{query:'exact worker output'}}:
      workerCalls===6?{tool:'list_files',arguments:{directory:'.'}}:
      {answer:'Created product.txt. The command supposedly printed INVENTED OUTPUT.'};
   }else{
    assert.equal(role,'reviewer');reviewCalls++;
    const activeRun=app.store.all<Run>('run').find(run=>run.tasks.some(task=>task.role==='reviewer'&&task.status==='running'))!;
    const activeReviewer=activeRun.tasks.find(task=>task.role==='reviewer')!;
    const attemptId=activeReviewer.attempts!.at(-1)!.id;
    if(reviewCalls===1){reviewAttemptId=attemptId;workerReceiptIds=[...activeRun.tasks.find(task=>task.role==='coder')!.evidenceIds];}
    assert.equal(attemptId,reviewAttemptId,'Review format repair must preserve the current attempt and its receipt scope');
    assert.deepEqual(activeRun.tasks.find(task=>task.role==='coder')!.evidenceIds,workerReceiptIds,'A format repair cannot re-execute the worker');
    const receipt=app.store.all<any>('evidence').find(proof=>proof.title==='run_command');assert(receipt);
    const metadata=request.messages.find((m:any)=>m.content.startsWith('CURRENT RUN RECEIPT METADATA')&&m.content.includes(receipt.id));
    assert(metadata);assert.match(metadata.content,/canonical command output/);assert.doesNotMatch(metadata.content,/INVENTED/);
    assert(schema.anyOf.some((branch:any)=>branch.properties?.tool?.enum.includes('read_turn_evidence')));
    assert(!schema.anyOf.some((branch:any)=>['write_file','run_command'].includes(branch.properties?.tool?.enum[0])));
    if(reviewCalls===1)value={tool:'read_turn_evidence',arguments:{}};
    else if(reviewCalls===2){
      const observed=request.messages.filter((m:any)=>m.content.startsWith('{"workspaceResult"')).at(-1);
      assert(observed,'The reviewer must receive the actual discovery result');
      const observation=JSON.parse(observed.content).workspaceResult;
      const index=typeof observation==='string'?JSON.parse(observation):observation;
      assert.equal(index.kind,'index');
      const command=index.receipts.find((item:any)=>item.tool==='run_command');assert(command);
      assert.equal(command.evidenceId,receipt.id);assert.equal(command.ok,true);
      value={tool:'read_turn_evidence',arguments:{evidenceId:command.evidenceId}};
    }
    else {
      const observed=request.messages.filter((m:any)=>m.content.startsWith('{"workspaceResult"')).at(-1);
      assert(observed,'The reviewer must receive the actual reader tool result');
      const observation=JSON.parse(observed.content).workspaceResult;
      const canonical=typeof observation==='string'?JSON.parse(observation):observation;
      assert.equal(canonical.id,receipt.id);assert.equal(canonical.output,'canonical command output\n');assert.equal(canonical.exitCode,0);assert.equal(canonical.partial,false);
      if(reviewCalls===3)value={approved:true,issues:[nonblockingNote],summary:'The candidate meets the goal.',methodCandidate:null};
      else{
       assert.equal(reviewCalls,4,'Only one bounded repair is required');
       const retries=app.store.replay(owner.user.id).filter(event=>event.runId===activeRun.id&&event.type==='review.format_retry');
       assert.equal(retries.length,1);assert.equal(retries[0].taskId,activeReviewer.id);
       if(outcome==='reject'){
        assert.notEqual(canonical.output,expectedCommandOutput,'The negative verdict must identify an observed, actual goal mismatch');
        value={approved:false,issues:['The canonical command output differs from the exact output required in the goal.'],notes:[nonblockingNote],summary:'The command completed but its observed output does not satisfy the goal.',methodCandidate:null};
       }else if(outcome==='conflict')value={approved:true,issues:[nonblockingNote],summary:'The candidate meets the goal.',methodCandidate:null};
       else value={approved:true,issues:[],notes:[nonblockingNote],summary:'Verified the actual command receipt, not the teammate narrative.',methodCandidate:null};
      }
    }
   }
   if(role==='reviewer'&&(reviewCalls===3||(outcome==='conflict'&&reviewCalls===4))){
    // Simulate an engine violating its negotiated schema. The coordinator must
    // request a consistent verdict, never silently approve or rerun effects.
    assert.throws(()=>validateActionArguments({name:'observed-wire-response',parameters:schema},value));
   }else validateActionArguments({name:'observed-wire-response',parameters:schema},value);
   if(role==='reviewer'&&outcome==='conflict'&&reviewCalls===4){
    assert.equal(request.stream,true);streamedConflicts++;
    const encoded=JSON.stringify(value),midpoint=Math.floor(encoded.length/2);
    const frame=(delta:unknown,finish_reason:string|null=null)=>'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\n';
    res.writeHead(200,{'content-type':'text/event-stream'});res.flushHeaders();
    res.write(frame({reasoning_content:'Synthetic provider activity.'}));
    res.write(frame({content:encoded.slice(0,midpoint)}));
    await new Promise(resolve=>setTimeout(resolve,5));
    res.end(frame({content:encoded.slice(midpoint)},'stop')+'data: '+JSON.stringify({choices:[],usage:{prompt_tokens:100,completion_tokens:100}})+'\n\ndata: [DONE]\n\n');
   }else{
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(value)},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:100}}));
   }
  }catch(error){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:{message:String(error)}}));}
 });
 engine.listen(0,'127.0.0.1');await once(engine,'listening');t.after(async()=>{engine.closeAllConnections();await new Promise<void>(r=>engine.close(()=>r()));});
 const address=engine.address();assert(address&&typeof address!=='string');const root=await mkdtemp(path.join(os.tmpdir(),'mission-contract-')),workspace=path.join(root,'workspace');await mkdir(workspace);
 const config:Config={...defaultConfig(),port:0,telemetryIntervalMs:300000,providers:[{id:'json-engine',label:'JSON fixture',kind:'openai-compatible',baseUrl:`http://127.0.0.1:${address.port}/v1`,enabled:true,nodeIds:[],resourceGroupIds:[],
  models:[{model:'contract-model',label:'Contract model',contextWindow:16384,capabilities:['chat','tools'],harnessToolTransport:'json-proposals'}]}],targets:[{id:'server',kind:'local',nodeId:'strix01',workspaceRoot:workspace,
   commands:[{id:'observed-command',label:'Synthetic read-only command',argv:[process.execPath,'-e','process.stdout.write("canonical command output\\n")']}]}]};
 app=new Application({directory:path.join(root,'state'),config,webSearch:async query=>{searches++;assert.equal(plans,2);assert(app.store.replay(owner.user.id).some(event=>event.type==='plan.created'));return{provider:'Fixture index',query,observedAt:new Date().toISOString(),sources:[{url:'https://example.org/reference',title:'Fixture page',excerpt:'Verified fixture observation.',retrieval:'page'}]};}});
 t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});const owner=app.store.createUser('Planner operator','admin');app.catalog.seed(owner.user);const route=app.catalog.models(owner.user)[0];
 const port=await app.listen();const api=async(endpoint:string,body:unknown,method='POST')=>{const response=await fetch(`http://127.0.0.1:${port}`+endpoint,{method,headers:{authorization:'Bearer '+owner.token,'content-type':'application/json'},body:JSON.stringify(body)});return{status:response.status,data:await response.json()};};
 const opened=await api('/api/workbench/servers/configured%3Aserver/conversations',{routeId:route.id,visibility:'private'});assert.equal(opened.status,201,JSON.stringify(opened.data));
 const chat=app.store.require<Conversation>('conversation',opened.data.conversation.id);
 chat.messages=Array.from({length:24},(_,index)=>[
  {id:'history-user-'+index,role:'user' as const,runId:'historical-'+index,text:('Previous bounded instruction '+index+'. ').repeat(10),createdAt:new Date().toISOString(),status:'complete' as const},
  {id:'history-assistant-'+index,role:'assistant' as const,runId:'historical-'+index,text:'Historical report only; not current execution evidence. '.repeat(40),createdAt:new Date().toISOString(),status:'complete' as const}
 ]).flat();app.store.put('conversation',chat);
 const project=app.store.require<Project>('project',opened.data.project.id);project.routes={primary:route.id,coder:route.id,reviewer:route.id,researcher:route.id};app.store.put('project',project);
 const profile=await api('/api/projects/'+project.id+'/team-profile',{expectedVersion:0,roles:[{id:'implementer',name:'Implementer',authority:'write',modelRouteIds:[route.id],tools:['read_file','write_file','run_command','find_files','search_files','list_files'],maxToolRounds:8,mayDelegate:false}],limits:{maxTasks:1,maxParallel:1,maxWriterParallel:1,planRepairAttempts:1}},'PUT');assert.equal(profile.status,200,JSON.stringify(profile.data));
 const started=await api('/api/conversations/'+opened.data.conversation.id+'/messages',{mode:'mission',text:'Crea product.txt con questi byte: '+JSON.stringify(bytes)+'. Il comando deve produrre esattamente '+JSON.stringify(expectedCommandOutput)+'. Cerca sul web Node.js path.basename.',routeId:route.id,maxIterations:1,maxParallel:1,permissions:{write:false,commands:false,deploy:false}});assert.equal(started.status,202,JSON.stringify(started.data));
 const pending=()=>app.store.all<Approval>('approval').find(a=>a.runId===started.data.id&&a.status==='pending');
 await eventually(()=>!!pending()||app.store.require<Run>('run',started.data.id).status==='failed');
 assert(pending(),app.store.require<Run>('run',started.data.id).error);assert.equal(pending()!.kind,'write');assert.equal(plans,2);await assert.rejects(readFile(path.join(workspace,'product.txt')),{code:'ENOENT'});
 const before=app.store.require<Run>('run',started.data.id);assert(before.tasks.filter(task=>task.role==='primary').every(task=>task.evidenceIds.every(id=>app.store.require<{title:string}>('evidence',id).title==='Diagnostica piano')));
 assert.equal((await api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
 await eventually(()=>!!pending()||app.store.require<Run>('run',started.data.id).status==='failed');
 assert(pending(),app.store.require<Run>('run',started.data.id).error);assert.equal(pending()!.kind,'command');
 assert.equal((await api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
 await app.orchestrator.idle(started.data.id);const run=app.store.require<Run>('run',started.data.id);assert.equal(run.status,outcome==='approve'?'succeeded':'failed',run.error);
 if(outcome!=='approve')assert.equal(run.errorCode,outcome==='reject'?'REVIEW_FAILED':'REVIEW_DECISION_CONFLICT',run.error);
 assert.deepEqual(await readFile(path.join(workspace,'product.txt')),Buffer.from(bytes));assert.equal(workerCalls,7);assert.equal(reviewCalls,4);
 assert.deepEqual(observedRoles,['primary','primary',...Array(7).fill('coder'),...Array(4).fill('reviewer')]);assert.equal(app.store.replay(owner.user.id).filter(e=>e.runId===run.id&&e.type==='plan.rejected').length,1);
 assert.equal(app.store.replay(owner.user.id).filter(event=>event.runId===run.id&&event.type==='review.format_retry').length,1);
 const finalReviewer=run.tasks.find(task=>task.role==='reviewer')!;
 assert.equal(finalReviewer.attempts!.length,1);assert.equal(finalReviewer.attempts![0].id,reviewAttemptId);
 if(outcome==='conflict'){
  assert.equal(streamedConflicts,1);
  assert.equal(app.store.replay(owner.user.id).filter(event=>event.runId===run.id&&event.taskId===finalReviewer.id&&event.type==='task.reasoning_started').length,1,'Real SSE deltas must reach the activity callback before the deterministic verdict error');
  assert.equal(finalReviewer.status,'failed','A second conflicting verdict is not a resumable inference interruption');
 }
 if(outcome!=='conflict')assert.deepEqual(JSON.parse(finalReviewer.output!).notes,[nonblockingNote]);
 if(outcome==='approve')assert(run.summary?.includes(nonblockingNote),'The final result must retain the reviewer caveat');
 const repacks=app.store.replay(owner.user.id).filter(event=>event.runId===run.id&&event.type==='context.repacked');
 assert(repacks.some(event=>event.taskId===run.tasks.find(task=>task.role==='coder')!.id),'Current worker receipts must reclaim optional history budget');
 const manifests=app.store.contextManifests(owner.user,run.id,{includeMessages:true});
 assert(manifests.some(manifest=>manifest.taskId===run.tasks.find(task=>task.role==='coder')!.id&&manifest.report.coverage!.omittedMessages>0));
 assert.equal(run.tasks.filter(task=>task.role==='coder').length,1);assert.equal(app.store.all<Approval>('approval').filter(a=>a.runId===run.id).length,2);
 assert.equal(app.store.all<any>('evidence').filter(proof=>proof.runId===run.id&&proof.title==='run_command').length,1,'Reading a receipt never repeats its command');
 assert.equal(app.store.all<any>('evidence').filter(proof=>proof.runId===run.id&&proof.title==='write_file').length,1);
 assert.equal(workerReceiptIds.length,6);assert.deepEqual(run.tasks.find(task=>task.role==='coder')!.evidenceIds,workerReceiptIds);
 assert.equal(run.operations?.length,2);assert(run.operations!.every(operation=>operation.state==='succeeded'));
 const index=app.store.all<any>('evidence').find(proof=>proof.runId===run.id&&proof.details?.reviewEvidenceIndex);
 assert(index);assert.equal(index.details.sourceEvidenceId,undefined,'An index is not evidence that any individual receipt was read');
});
