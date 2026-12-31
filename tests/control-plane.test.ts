import { createHash } from "node:crypto";
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rename, rm, stat, truncate } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { Application } from '../src/server.ts';
import { candidateOutput, previousTurnFiles } from '../src/delivery.ts';
import { Store } from '../src/store.ts';
import { Scheduler } from '../src/scheduler.ts';
import { compileContext } from '../src/context.ts';
import { parsePlan, type Completion } from '../src/orchestrator.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { AppError, id, now } from '../src/util.ts';
import type { Account, Approval, ContextManifest, Conversation, Evidence, Memory, ModelRoute, Project, Run, User } from '../src/contracts.ts';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { topics } from '../web/manual-topics.ts';
import { machineFingerprint } from '../src/execution/workbench-fs.ts';
import { desktopWorkingRoot, editorChatDirectory, executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import type { EditorJob, EditorMount } from '../src/editor-workspace-protocol.ts';
import { openWebSource, type searchWeb } from '../src/web-search.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

const signal=()=>new AbortController().signal;
const execFileAsync = promisify(execFile);
async function gitFixture(workspace: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', ...args], { cwd: workspace });
  return stdout.trim();
}
const result=(text:string):InferenceResult=>({text,toolCalls:[],finishReason:'stop',usage:{inputTokens:20,outputTokens:10},metrics:{totalMs:3,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}},quota:{state:'unknown',source:'unknown',observedAt:now()}});
const errorCode=(code:string)=>(error:unknown)=>(error as {code?:string}).code===code;
async function eventually(predicate:()=>boolean,timeout=3000):Promise<void>{const end=Date.now()+timeout;while(!predicate()){if(Date.now()>end)throw new Error('Condition did not become true.');await new Promise(resolve=>setTimeout(resolve,5));}}
async function httpFixture(t:test.TestContext,handler:RequestListener):Promise<string>{const server=createServer(handler);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));const address=server.address();assert.ok(address&&typeof address!=='string');return`http://127.0.0.1:${address.port}`;}
async function fixture(t:test.TestContext,options:{completion?:Completion;modelUrl?:string;healthUrl?:string;webSearch?:typeof searchWeb}={}){
  const root=await mkdtemp(path.join(os.tmpdir(),'yed1z-core-')),workspace=path.join(root,'workspace'),directory=path.join(root,'state'),staticDir=path.join(root,'web'),deploymentDirectory=path.join(root,'production');await mkdir(workspace);await mkdir(staticDir);await mkdir(deploymentDirectory);await writeFile(path.join(staticDir,'index.html'),'<!doctype html><html><body>Fixture Control Room</body></html>');
  const config:Config={...defaultConfig(),port:0,telemetryIntervalMs:300_000,providers:[{id:'fixture-provider',label:'Fixture inference',kind:'openai-compatible',baseUrl:options.modelUrl??'http://127.0.0.1:1/v1',tag:'cluster',nodeIds:['strix01','strix02'],resourceGroupIds:[],enabled:true,models:[{model:'planner',label:'Planner',contextWindow:32768,capabilities:['chat','tools']},{model:'coder',label:'Coder',contextWindow:32768,capabilities:['chat','tools']},{model:'reviewer',label:'Reviewer',contextWindow:32768,capabilities:['chat','tools']},{model:'embedding',label:'Embedding',contextWindow:8192,capabilities:['embedding']}]}],targets:[{id:'fixture-target',nodeId:'strix01',kind:'local',workspaceRoot:workspace,commands:[{id:'verify',label:'Verify real generated file',verification:true,argv:[process.execPath,'-e','const f=require("fs");if(f.readFileSync("product.ts","utf8")!=="export const answer = 42;\\n")process.exit(3);console.log("product verified")']},{id:'publish',label:'Publish fixture artifact',argv:[process.execPath,'-e','const f=require("fs"),p=require("path"),d=process.argv[1];f.copyFileSync("product.ts",p.join(d,"product.ts"));f.writeFileSync(p.join(d,"release.txt"),"published");f.writeFileSync(p.join(d,"identity.json"),JSON.stringify({artifactDigest:process.env.YED1Z_ARTIFACT_DIGEST}))',deploymentDirectory]},{id:'rollback',label:'Rollback fixture release',argv:[process.execPath,'-e','const f=require("fs"),p=require("path"),d=process.argv[1];f.rmSync(p.join(d,"release.txt"),{force:true});f.writeFileSync(p.join(d,"rollback.txt"),"restored");f.writeFileSync(p.join(d,"identity.json"),JSON.stringify({artifactDigest:process.env.YED1Z_PREVIOUS_ARTIFACT_DIGEST}))',deploymentDirectory]}],deployments:options.healthUrl?[{id:'production-fixture',label:'Fixture deployment',verify:['verify'],steps:['publish'],rollback:['rollback'],artifact:{mode:'snapshot'},health:{url:options.healthUrl,expectedStatus:200,expectedText:'healthy',attempts:1,version:{header:'X-Yed1z-Artifact'}}}]:[]}]};
  const completion=options.completion??(options.modelUrl?undefined:async(request:InferenceRequest)=>{request.onText('Fixture response');return result('Fixture response');});
  const app=new Application({directory,config,staticDir,complete:completion,webSearch:options.webSearch});let closed=false;
  const close=async()=>{if(!closed){closed=true;await app.close();}};
  t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
  const alice=app.store.createUser('Alice','admin'),bob=app.store.createUser('Bob','member'),carol=app.store.createUser('Carol','member'),viewer=app.store.createUser('Viewer','viewer');app.catalog.seed(alice.user);
  const routes=Object.fromEntries(app.catalog.models(alice.user).map(route=>[route.model,route])) as Record<string,ModelRoute>;
  const project:Project={id:id('prj'),ownerId:alice.user.id,memberIds:[bob.user.id,viewer.user.id],name:'Shared engineering project',description:'Produce a tested artifact.',targetId:'fixture-target',workspace:'.',routes:{primary:routes.planner.id,coder:routes.coder.id,reviewer:routes.reviewer.id},verifyRecipeIds:['verify'],deploymentRecipeId:options.healthUrl?'production-fixture':undefined,createdAt:now(),updatedAt:now()};app.store.put('project',project);
  const conversation=(owner:User=alice.user)=>app.store.put<Conversation>('conversation',{id:id('conv'),ownerId:owner.id,projectId:project.id,title:'Fixture conversation',createdAt:now(),updatedAt:now(),messages:[]});
  const port=await app.listen(),url=`http://127.0.0.1:${port}`;
  const api=async(endpoint:string,options:{method?:string;token?:string|null;body?:unknown;headers?:Record<string,string>}={})=>{
    const token=options.token===undefined?alice.token:options.token;
    const response=await fetch(url+endpoint,{method:options.method??(options.body===undefined?'GET':'POST'),headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...options.headers},...(options.body===undefined?{}:{body:JSON.stringify(options.body)})});
    const data=await response.json();return{response,status:response.status,data};
  };
  return{root,workspace,directory,deploymentDirectory,config,app,alice,bob,carol,viewer,routes,project,conversation,url,api,close};
}
function observedPageFixture(t:test.TestContext,url:string,text:string) {
  const opened:string[]=[];
  t.mock.method(publicDocumentTransport,'fetch',async input=>{
    assert.equal(String(input),url);opened.push(String(input));
    return {url,response:new Response(text,{headers:{'Content-Type':'text/plain'}})};
  });
  return opened;
}
function webPageProposal(request:InferenceRequest) {
  const envelope=request.messages.find(message=>message.content.startsWith('WEB SEARCH EXCERPTS'));
  assert.ok(envelope);
  const snapshot=JSON.parse(envelope.content.split('\n')[1]!);
  assert.ok(snapshot.evidenceId);assert.equal(snapshot.sources[0].source,1);
  return {tool:'open_web_source',arguments:{source:snapshot.sources[0].source,evidenceId:snapshot.evidenceId}};
}
function persistedRun(project:Project,conversation:Conversation,routeId:string):Run{return{id:id('run'),projectId:project.id,conversationId:conversation.id,ownerId:conversation.ownerId,goal:'Resume safely',mode:'mission',status:'executing',phase:'Working',routeId,tasks:[],iteration:0,maxIterations:2,maxParallel:2,budget:{maxModelCalls:20,maxOutputTokens:1000,callsUsed:1,outputTokensUsed:10},permissions:{write:true,commands:true,deploy:false},createdAt:now(),updatedAt:now()};}

test('the removed external web search route is unavailable to authenticated clients', async t => {
  const f = await fixture(t);
  const response = await f.api('/api/web/search', {body:{query:'Node.js documentation'}});
  assert.equal(response.status, 404);
});

test('direct terminal commands run the exact configured recipe through approval and the selected model sees the receipt', async t => {
  const prompts: InferenceRequest[] = [], searched: string[] = [];
  const opened=observedPageFixture(t,'https://nodejs.org/docs/latest/api/','Fresh Node.js documentation opened through the page reader.');
  const f = await fixture(t, {
    completion: async request => {
      prompts.push(request);
      if(request.messages.some(message=>message.content.startsWith('WEB SEARCH EXCERPTS')) &&
          !request.messages.some(message=>message.role==='tool'&&message.content.includes('Fresh Node.js documentation'))){
        const proposal=webPageProposal(request);
        return {...result(''),finishReason:'tool_calls',toolCalls:[{id:'terminal-reference',name:proposal.tool,arguments:JSON.stringify(proposal.arguments)}]};
      }
      return result('Risultato osservato.');
    },
    webSearch: async query => {
      searched.push(query);
      return { provider:'Bing', observedAt:now(), sources:[{title:'Node.js',url:'https://nodejs.org/docs/latest/api/',excerpt:'Observed docs.'}] };
    }
  });
  f.project.verifyRecipeIds = [];
  f.app.store.put('project', f.project);
  f.config.targets[0]!.commands.push({id:'npm-test',label:'Test del progetto',verification:true,argv:[process.execPath,'-e',
    'require("node:fs").appendFileSync("test-proof.txt","run"+String.fromCharCode(10)); console.log("observed-test-output")','test']},
    {id:'protected-controller',label:'Reserved',controllerOnly:true,argv:[process.execPath,'-e','throw Error("must not run")']});
  const endpoint = '/api/conversations/' + f.conversation().id + '/messages';
  const send = (text: string, commands = false) => f.api(endpoint, {body:{text,routeId:f.routes.coder.id,permissions:{commands}}});
  const marker = path.join(f.workspace, 'test-proof.txt');
  for (const command of ['esegui protected-controller','esegui npm-test && echo unexpected']) {
    const outcome = await send(command, true);
    assert.equal(outcome.data.code, 'TERMINAL_COMMAND_UNAVAILABLE');
  }
  const member = await f.api('/api/conversations/' + f.conversation(f.bob.user).id + '/messages',
    {token:f.bob.token,body:{text:'esegui npm-test',permissions:{commands:true}}});
  assert.equal(member.data.code, 'TRUSTED_EXECUTION');
  const requested = await send('Esegui npm-test nel workspace');
  assert.equal(requested.status, 202, JSON.stringify(requested.data));
  assert.equal(requested.data.mode,'chat');
  const approval = () => f.app.store.all<Approval>('approval').find(item => item.runId === requested.data.id && item.status === 'pending');
  await eventually(() => Boolean(approval()));
  await assert.rejects(readFile(marker), {code:'ENOENT'});
  assert.equal(prompts.length, 0);
  assert.match(approval()!.detail,/Recipe: npm-test/u);
  const proposal = f.app.store.require<Run>('run', requested.data.id).tasks[0]!.actions![0]!;
  assert.equal(proposal.id,approval()!.operationId);
  assert.equal(proposal.status,'awaiting_approval');
  assert.match(proposal.proposedCommand!.command,/observed-test-output/u);
  assert.equal(proposal.terminal,undefined);
  f.app.orchestrator.decide(f.alice.user, approval()!.id, true);
  await f.app.orchestrator.idle(requested.data.id);
  const run = f.app.store.require<Run>('run', requested.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.operations?.[0]?.state,'succeeded');
  assert.equal(run.verification,undefined);
  assert.equal(run.tasks[0]?.routeId,f.routes.coder.id);
  assert.equal(run.tasks[0]?.actions?.[0]?.terminal?.exitCode,0);
  assert.equal(run.tasks[0]?.actions?.[0]?.id,proposal.id);
  assert.equal(run.tasks[0]?.actions?.[0]?.proposedCommand,undefined);
  assert.equal(run.tasks[0]?.actions?.[0]?.terminal?.command,proposal.proposedCommand!.command);
  assert.deepEqual(run.operations?.[0]?.fileChanges,[{path:'test-proof.txt',kind:'created'}]);
  assert.equal(run.tasks[0]?.actions?.[0]?.evidenceId,run.operations?.[0]?.evidenceId);
  assert.match(run.tasks[0]?.actions?.[0]?.terminal?.output ?? '', /observed-test-output/u);
  assert.match(prompts[0]!.messages.map(message => message.content).join('\n'), /observed-test-output/u);
  assert.equal(await readFile(marker,'utf8'),'run\n');

  const combined = await send('Cerca sul web: documentazione Node.js e poi esegui i test nel progetto', true);
  assert.equal(combined.status,202,JSON.stringify(combined.data));
  await f.app.orchestrator.idle(combined.data.id);
  assert.equal(f.app.store.require<Run>('run',combined.data.id).status,'succeeded');
  assert.ok(f.app.store.require<Run>('run',combined.data.id).tasks.every(task=>task.status==='succeeded'));
  assert.deepEqual(opened,['https://nodejs.org/docs/latest/api/']);
  assert.deepEqual(f.app.store.require<Run>('run',combined.data.id).operations?.[0]?.fileChanges,[{path:'test-proof.txt',kind:'modified'}]);
  assert.deepEqual(searched,['documentazione Node.js']);
  assert.match(prompts[1]!.messages.map(message => message.content).join('\n'), /Observed docs./u);
  assert.equal(await readFile(marker,'utf8'),'run\nrun\n');

  const followup = await f.api(endpoint, {body:{text:'Quali file hai modificato nel turno precedente?',routeId:f.routes.reviewer.id}});
  assert.equal(followup.status, 202);
  await f.app.orchestrator.idle(followup.data.id);
  const receipt = prompts.at(-1)?.messages.find(message => message.content.startsWith('PREVIOUS TURN FILE RECEIPTS'));
  assert.ok(receipt);
  assert.match(receipt.content, /"path":"test-proof.txt","kind":"modified"/);
  assert.ok(!receipt.content.includes('observed-test-output'));
  const followupRun = f.app.store.require<Run>('run',followup.data.id);
  assert.equal(followupRun.tasks[0]?.routeId,f.routes.reviewer.id);
  assert.ok(followupRun.tasks[0]?.context?.sources.some(source => source.id === combined.data.id && source.included));
  const thread = f.app.store.require<Conversation>('conversation', followupRun.conversationId);
  assert.equal(previousTurnFiles(f.app.store, {...thread, id:'different-thread'}, followupRun), undefined);
  assert.equal(previousTurnFiles(f.app.store, thread, {...followupRun, ownerId:f.bob.user.id}), undefined);
  assert.equal(previousTurnFiles(f.app.store, thread, {...followupRun, spec:{...followupRun.spec!, workspace:'other'}}), undefined);
  assert.equal(await readFile(marker,'utf8'),'run\nrun\n');
});

test('a completed terminal effect survives failed web completion without success or command replay',async t=>{
  let calls=0;
  const followupGoal='Quali file sono cambiati nel turno precedente?';
  const prompts:InferenceRequest[]=[];
  const f=await fixture(t,{
    webSearch:async query=>({provider:'DuckDuckGo',observedAt:now(),query,sources:[{title:'Reference index',url:'https://docs.example.org/reference',excerpt:'Only an index excerpt.'}]}),
    completion:async request=>{calls++;prompts.push(request);return result(request.messages.at(-1)?.content===followupGoal?'Ricevuta precedente conservata.':'Fatto, ricerca e test completati.');}
  });
  f.project.verifyRecipeIds=[];f.app.store.put('project',f.project);
  f.config.targets[0]!.commands.push({id:'npm-test',label:'One observed command',verification:true,argv:[process.execPath,'-e',
    'require("node:fs").appendFileSync("once.txt","executed\\n");console.log("terminal effect observed")','test']});
  const response=await f.api('/api/conversations/'+f.conversation().id+'/messages',{body:{
    text:'Cerca sul web: public reference e poi esegui i test nel progetto',routeId:f.routes.coder.id,permissions:{commands:true}}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  await f.app.orchestrator.idle(response.data.id);
  const run=f.app.store.require<Run>('run',response.data.id);
  assert.equal(run.status,'failed','A successful command must not hide failed required research.');
  assert.equal(run.errorCode,'WEB_SOURCE_NOT_OBSERVED');
  const message=f.app.store.require<Conversation>('conversation',run.conversationId).messages.at(-1)!;
  assert.equal(message.status,'error');
  assert.doesNotMatch(message.text,/Fatto, ricerca e test completati/);
  assert.ok(run.tasks.some(task=>task.status==='failed'));
  assert.equal(calls,2,'Only the bounded web repair may repeat inference.');
  assert.equal(await readFile(path.join(f.workspace,'once.txt'),'utf8'),'executed\n');
  const operations=run.operations?.filter(operation=>operation.kind==='command');assert.ok(operations);assert.equal(operations.length,1);
  assert.equal(operations[0]!.state,'succeeded');assert.ok(operations[0]!.evidenceId);
  const proof=f.app.store.require<Evidence>('evidence',operations[0]!.evidenceId!);
  assert.equal(proof.ok,true);assert.match(proof.output,/terminal effect observed/);
  const followup=await f.api('/api/conversations/'+run.conversationId+'/messages',{body:{text:followupGoal,mode:'chat',routeId:f.routes.planner.id}});
  assert.equal(followup.status,202,JSON.stringify(followup.data));
  await f.app.orchestrator.idle(followup.data.id);
  const continued=f.app.store.require<Run>('run',followup.data.id);assert.equal(continued.status,'succeeded',continued.error);
  const prior=prompts.at(-1)!.messages.find(message=>message.content.startsWith('PREVIOUS TURN FILE RECEIPTS'));assert.ok(prior);
  assert.deepEqual(JSON.parse(prior.content.split('\n')[1]!),{runId:run.id,files:[{path:'once.txt',kind:'created'}],partial:false});
  assert.deepEqual(previousTurnFiles(f.app.store,f.app.store.require<Conversation>('conversation',run.conversationId),continued),
    {runId:run.id,files:[{path:'once.txt',kind:'created'}],partial:false});
  assert.equal(calls,3);assert.equal(await readFile(path.join(f.workspace,'once.txt'),'utf8'),'executed\n');
  assert.equal(continued.operations?.filter(operation=>operation.kind==='command').length??0,0);
});

test('listing a connected folder in chat returns authorized entries and labels the filesystem source', async t => {
  const f = await fixture(t);
  await writeFile(path.join(f.workspace,'project.txt'),'fixture');
  await writeFile(path.join(f.workspace,'.npmrc'),'private');
  const response = await f.api('/api/conversations/'+f.conversation().id+'/messages',{body:{text:'Esegui ls nel terminale'}});
  assert.equal(response.status,202);
  await f.app.orchestrator.idle(response.data.id);
  const run = f.app.store.require<Run>('run',response.data.id);
  assert.equal(run.status,'succeeded',run.error);
  const receipt = run.tasks[0]?.actions?.[0]?.terminal;
  assert.equal(receipt?.cwd,f.workspace);
  assert.equal(receipt?.command,'Elenco cartella (filesystem)');
  assert.equal(receipt?.output,'project.txt');
  assert.equal(f.app.store.all<Approval>('approval').length,0);
});
test('terminal inspection is bound to the workspace and its receipt survives a model failure', async t => {
  let calls=0;
  const f = await fixture(t,{completion:async () => { calls++;throw new Error('Model fixture unavailable'); }});
  await mkdir(path.join(f.workspace,'bound-project'));
  f.project.workspace = 'bound-project';
  f.app.store.put('project', f.project);
  const conversation = f.conversation();
  const response = await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text:'Quanto spazio disco libero ha la macchina?'}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  await f.app.orchestrator.idle(response.data.id);
  assert.equal(f.app.store.all<Approval>('approval').length,0);
  const history = f.app.store.require<Conversation>('conversation',conversation.id);
  const message = history.messages.at(-1)!;
  assert.equal(message.status,'error');
  const run=f.app.store.require<Run>('run',response.data.id);
  assert.equal(run.status,'failed');
  assert.equal(calls,1);
  assert.equal(run.tasks.flatMap(task=>task.actions??[]).filter(action=>action.terminal).length,1);
  const observed=f.app.store.require<Evidence>('evidence',message.actions![0]!.evidenceId!);
  assert.equal(observed.ok,true);
  assert.equal(observed.runId,run.id);
  assert.equal(message.source,'service');
  assert.equal(message.routeId,undefined);
  assert.equal(message.actions?.[0]?.terminal?.cwd,path.join(f.workspace,'bound-project'));
  assert.match(message.actions?.[0]?.terminal?.command ?? '', /^(?:\/(?:usr\/)?bin\/df -h \.$|Spazio disponibile \(sonda sistema\)$)/u);
  assert.match(message.text,/\b\d+(?:\.\d+)?\s*(?:G(?:iB)?|M|T|[kmgt])\b/iu);
});

test('three operators manage the shared catalogue while personal credentials and the public alias stay protected', async t => {
  const { app, api, alice, bob, carol, viewer, routes } = await fixture(t);
  const { store, config } = app;
  for (const actor of [bob, carol]) store.put<User>('user', { ...actor.user, role: 'operator' });
  config.inferenceTeamUserIds = [alice.user.id, bob.user.id, carol.user.id];
  config.includedUsageOnly = true;
  config.teamCloudSubscriptions = true;
  config.providers[0].models!.find(model => model.model === routes.planner.model)!.aliases = ['qwen-public-fixture'];
  const providerId = 'team-codex', accountId = 'team-codex-account', modelId = 'team-codex-model', otherAccountId = 'second-team-account';
  store.put('provider', { id:providerId, ownerId:alice.user.id, label:'Codex', kind:'codex', enabled:true,
    nodeIds:[], resourceGroupIds:[], createdAt:now() });
  const account = { id:accountId, providerId, ownerId:alice.user.id, label:'Central account', nativeProfile:'isolated',
    hasSecret:false, shared:false, status:'ready', createdAt:now() } satisfies Account;
  store.put('account', account);
  store.put<Account>('account', { ...account, id:otherAccountId, ownerId:carol.user.id, label:'Second team account' });
  store.put<ModelRoute>('model', { ...routes.planner, id:modelId, accountId, providerId, model:'gpt-6.2-sol',
    label:'Sol', discoveryStatus:'present', nodeIds:[], resourceGroupIds:[], capabilities:['chat'] });
  const personal = store.createUser('Outside operator', 'operator');
  store.put<Account>('account', { ...account, id:'personal-account', ownerId:personal.user.id, label:'Personal' });
  const accountEndpoint = '/api/accounts/'+accountId, modelEndpoint = '/api/models/'+modelId, providerEndpoint = '/api/providers/'+providerId;
  const snapshots = await Promise.all([alice,bob,carol].map(actor => api('/api/bootstrap', {token:actor.token})));
  for (const {data} of snapshots) {
    assert.ok(data.modelManagement.editableAccountIds.includes(accountId));
    assert.ok(data.modelManagement.removableAccountIds.includes(accountId));
    assert.ok(data.modelManagement.removableModelIds.includes(modelId));
    assert.ok(data.modelManagement.editableAccountIds.includes(routes.planner.accountId));
    assert.ok(!data.modelManagement.removableAccountIds.includes(routes.planner.accountId));
    assert.ok(!data.modelManagement.removableModelIds.includes(routes.planner.id));
    assert.ok(!data.removableProviderIds.includes(providerId));
  }
  assert.equal((await api(providerEndpoint,{method:'DELETE',token:bob.token})).data.code,'PROVIDER_SHARED_ACCOUNTS');
  assert.equal((await api(accountEndpoint,{method:'PATCH',token:viewer.token,body:{label:'Blocked'}})).status,403);
  assert.equal((await api(accountEndpoint,{method:'PATCH',token:personal.token,body:{label:'Blocked'}})).status,404);
  assert.equal((await api(accountEndpoint,{method:'PATCH',token:bob.token,body:{label:'Renamed',secret:'replacement'}})).status,403);
  assert.equal((await api('/api/accounts/personal-account',{method:'DELETE',token:carol.token})).status,404);
  assert.equal((await api(accountEndpoint+'/login',{token:bob.token})).status,404);
  assert.equal((await api(accountEndpoint,{method:'PATCH',token:bob.token,body:{label:'Renamed'}})).status,200);
  assert.equal((await api(modelEndpoint,{method:'PATCH',token:carol.token,body:{label:'New Sol'}})).status,200);
  assert.equal((await api(modelEndpoint+'/account-routing',{method:'PATCH',token:bob.token,body:{priority:70,reservePercent:5,estimate:null,expectedRevision:0}})).status,200);
  assert.ok(store.replay(alice.user.id).some(event=>event.type==='state.changed'));
  assert.ok(store.replay(carol.user.id).some(event=>event.type==='state.changed'));
  for (const path of ['/api/accounts/'+routes.planner.accountId, '/api/models/'+routes.planner.id, '/api/providers/'+routes.planner.providerId])
    assert.equal((await api(path,{method:'DELETE',token:bob.token})).status,409);
  assert.equal((await api('/api/models/'+routes.planner.id,{method:'PATCH',token:carol.token,body:{enabled:false}})).status,409);
  const accountGroup = 'account:'+accountId;
  app.scheduler.ensureGroup({ id:accountGroup, label:'Test account', nodeIds:[], capacity:1 }, true);
  const release = await app.scheduler.acquire([accountGroup], signal(), {maxWaitMs:0});
  try {
    assert.equal((await api(modelEndpoint,{method:'DELETE',token:bob.token})).data.code,'ACCOUNT_BUSY');
  } finally { release(); }
  assert.equal((await api(modelEndpoint,{method:'DELETE',token:bob.token})).status,200);
  assert.equal((await api('/api/accounts/'+otherAccountId,{method:'DELETE',token:bob.token})).status,200);
  assert.equal((await api('/api/accounts/personal-account',{method:'DELETE',token:personal.token})).status,200);
  assert.ok((await api('/api/bootstrap',{token:carol.token})).data.removableProviderIds.includes(providerId));
  assert.equal((await api(providerEndpoint,{method:'DELETE',token:carol.token})).status,200);
  assert.equal(store.require<ModelRoute>('model',modelId).archived,true);
  assert.ok(store.require<Account>('account',accountId).removedAt);
  assert.equal(store.require<ModelRoute>('model',routes.planner.id).enabled,true);
});

test('direct chat searches with the current query, attributes observed excerpts, and keeps workspace tools out',async t=>{
  const searches:string[]=[], prompts:InferenceRequest[]=[];
  const sources=[{title:'OpenTelemetry JavaScript',url:'https://opentelemetry.io/docs/languages/js/',excerpt:'Observed JavaScript introduction.'}];
  const opened=observedPageFixture(t,sources[0]!.url,'Fresh JavaScript reference read through the page transport.');
  const f=await fixture(t,{
    webSearch:async query=>{searches.push(query);return {provider:'Bing',observedAt:now(),sources};},
    completion:async request=>{
      prompts.push(request);
      if(request.messages.some(message=>message.content.startsWith('WEB SEARCH EXCERPTS')) &&
          !request.messages.some(message=>message.role==='user'&&message.content.startsWith('{"workspaceResult":')))
        return result(JSON.stringify(webPageProposal(request)));
      return result('See source [1].');
    }
  });
  f.app.store.put('model', {...f.routes.planner, capabilities:['chat']});
  const conversation=f.conversation();
  const send=async (text:string,webSearch?:boolean)=>{
    const response=await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text,mode:'chat',webSearch,routeId:f.routes.planner.id}});
    assert.equal(response.status,202,JSON.stringify(response.data));
    const runId=response.data.id;
    await f.app.orchestrator.idle(runId);
    assert.equal(f.app.store.require<Run>('run',runId).status,'succeeded',f.app.store.require<Run>('run',runId).error);
    return f.app.store.require<Run>('run',runId);
  };
  await send('Perché non riesci a fare ricerca web? Un appunto privato.');
  await send('Cerca sul web: OpenTelemetry JavaScript',false);
  assert.deepEqual(searches,[]);
  const run=await send('Cerca sul web: OpenTelemetry JavaScript');
  await send('OpenTelemetry per JavaScript',true);
  assert.deepEqual(searches,['OpenTelemetry JavaScript','OpenTelemetry per JavaScript']);
  const request=prompts[2]!;
  assert.equal(prompts[0]?.tools?.length??0,0);
  assert.equal(prompts[1]?.tools?.length??0,0);
  assert.equal(request.tools?.length??0,0);
  assert.match(request.messages.find(message=>message.content?.startsWith('WEB SEARCH EXCERPTS'))?.content??'',/Observed JavaScript introduction/);
  assert.ok(request.messages.some(message=>message.role==='user' && message.content==='Cerca sul web: OpenTelemetry JavaScript'));
  assert.ok(run.tasks[0]?.context?.sources.some(item=>item.kind==='web'&&item.included&&item.sha256));
  assert.ok(f.app.store.all<Evidence>('evidence').some(item=>item.runId===run.id&&item.kind==='tool'));
  const history=await f.api(`/api/conversations/${conversation.id}`);
  const research=history.data.messages.find((item:Conversation['messages'][number])=>item.role==='assistant'&&item.runId===run.id)?.webResearch;
  assert.equal(research?.sources[0]?.url,sources[0]!.url);
  assert.equal(research?.sources[0]?.retrieval,'page');
  assert.match(research?.sources[0]?.excerpt??'',/Fresh JavaScript reference/);
  assert.deepEqual(opened,[sources[0]!.url,sources[0]!.url]);
  assert.equal(research?.query,'OpenTelemetry JavaScript');
});

test('registered chat lists and locates from receipts across models and keeps the inventory and failed reads truthful', async t => {
  const calls:InferenceRequest[] = [];
  let readPath:string|undefined;
  const fabricated = 'FAKE_OUTPUT: rpc_clients.py is in the root';
  const f = await fixture(t,{completion:async request => {
    calls.push(request);
    if (readPath && !request.messages.some(message=>message.role==='tool'))
      return {...result(''),toolCalls:[{id:'check-read',name:'read_file',arguments:JSON.stringify({path:readPath})}]};
    request.onText(fabricated);
    return result(fabricated);
  }});
  await mkdir(path.join(f.workspace,'RPC_GATEWAY'));
  await writeFile(path.join(f.workspace,'RPC_GATEWAY','rpc_clients.py'),'observed data');
  const secondRoot = path.join(f.root,'second-home');
  await mkdir(secondRoot);
  await writeFile(path.join(secondRoot,'second-marker.txt'),'second machine');
  f.config.targets.push({id:'another-target',kind:'local',nodeId:'strix02',workspaceRoot:secondRoot,commands:[]});
  const create = async (target:string) => {
    const reply = await f.api('/api/workbench/servers/'+encodeURIComponent('configured:'+target)+'/conversations',{body:{routeId:f.routes.coder.id}});
    assert.equal(reply.status,201,JSON.stringify(reply.data));
    return reply.data.conversation.id as string;
  };
  const chat = await create('fixture-target'), otherChat = await create('another-target');
  const send = async (thread:string, text:string, routeId=f.routes.coder.id) => {
    const accepted=await f.api('/api/conversations/'+thread+'/messages',{body:{text,routeId}});
    assert.equal(accepted.status,202,JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    const run = f.app.store.require<Run>('run',accepted.data.id);
    const answer = f.app.store.require<Conversation>('conversation',thread).messages.at(-1)!;
    const evidence = f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.kind==='tool');
    return {run,answer,evidence};
  };
  const first = await send(chat,"mi fai l'elenco dei file di questo server ?");
  assert.equal(first.run.status,'succeeded',first.run.error);
  assert.match(first.answer.text,/RPC_GATEWAY\//);
  assert.doesNotMatch(first.answer.text,/FAKE_OUTPUT|rpc_clients|second-marker/);
  assert.equal(first.evidence[0]?.title,'list_files');
  assert.equal(first.evidence[0]?.details?.requestedBy,'coordinator');
  const names = calls[0].tools!.map(tool=>tool.name);
  assert.deepEqual(names,['list_files','read_file','inspect_file','search_files','find_files','create_directory','write_file','apply_patch','run_command','list_models','consult_agents','search_web','open_web_source']);
  assert.doesNotMatch(calls[0].messages.filter(message=>message.role==='system').map(message=>message.content).join(' '),/use create_directory/u);
  const repeat = await send(chat,"si fammi l'elenco",f.routes.planner.id);
  assert.equal(repeat.answer.text,first.answer.text);
  assert.equal(repeat.run.routeId,f.routes.planner.id);
  const beforeInventory = calls.length;
  const inventory = await send(chat,'mi serve l’elenco dei tools a tua disposizione',f.routes.planner.id);
  assert.equal(calls.length,beforeInventory);
  assert.equal(inventory.answer.source,'service');
  assert.deepEqual([...inventory.answer.text.matchAll(/`(\w+)`/gu)].map(match=>match[1]),names);
  const nested = await send(chat,'Dove si trova rpc_clients.py?');
  assert.match(nested.answer.text,/RPC_GATEWAY\/rpc_clients\.py/u);
  assert.doesNotMatch(nested.answer.text,/FAKE_OUTPUT/u);
  assert.equal(nested.evidence[0]?.title,'find_files');
  assert.equal(nested.answer.actions?.[0]?.invocation,'find_files(query="rpc_clients.py", directory=".")');
  const other = await send(otherChat,'Elenca tutti i file');
  assert.match(other.answer.text,/second-marker\.txt/u);
  assert.doesNotMatch(other.answer.text,/RPC_GATEWAY/u);
  for (const filename of ['missing.py','RPC_GATEWAY/rpc_clients.py']) {
    readPath=filename;
    const failed = await send(chat,'Leggi missing.py e dimmi la versione.');
    assert.equal(failed.run.status,'failed');
    assert.equal(failed.run.errorCode,'WORKSPACE_NOT_INSPECTED');
    assert.equal(failed.evidence[0]?.ok,filename!=='missing.py');
    assert.match(failed.answer.text,/missing\.py/u);
    assert.doesNotMatch(failed.answer.text,/FAKE_OUTPUT/u);
  }
  readPath=undefined;
  const pages=path.join(f.workspace,'pages');
  await mkdir(pages);
  await Promise.all(Array.from({length:202},(_,i)=>writeFile(path.join(pages,'p-'+String(i).padStart(3,'0')+'.txt'),'test')));
  const firstPage=await send(chat,'Elenca i file in pages');
  assert.equal(firstPage.answer.actions?.[0]?.outputTruncated,true);
  assert.doesNotMatch(firstPage.answer.actions?.[0]?.output ?? '',/nextCursor|workspacePath/);
  assert.match(firstPage.answer.text,/p-199\.txt/u);
  assert.match(firstPage.answer.text,/pagina successiva/u);
  assert.doesNotMatch(firstPage.answer.text,/p-200\.txt/u);
  const lastPage=await send(chat,'pagina successiva',f.routes.planner.id);
  assert.equal(lastPage.answer.actions?.[0]?.invocation,'list_files(directory="pages", …)');
  assert.equal(lastPage.answer.actions?.[0]?.output,'pages/p-200.txt\npages/p-201.txt');
  assert.match(lastPage.answer.text,/p-200\.txt/u);
  assert.doesNotMatch(lastPage.answer.text,/p-199\.txt/u);
  const inline = await send(chat,'Scrivimi solo in chat un esempio chiamato main.ts');
  assert.equal(inline.run.status,'succeeded',inline.run.error);
  assert.equal(inline.evidence.length,0);
  const ordinary = await send(chat,'Raccontami una storia breve');
  assert.equal(ordinary.run.status,'succeeded',ordinary.run.error);
  assert.equal(ordinary.run.budget.callsUsed,1);
  assert.equal(ordinary.evidence.length,0);
  assert.deepEqual(calls.at(-1)!.tools!.map(tool=>tool.name),names);
});

test('a compound file-content question reads the actual nested file even when the model fabricates a tool and content', async t => {
  const fabricated = 'yed1z\nread_file\n{"path":"base.txt"}\nIl file contiene ciao.';
  const f = await fixture(t,{completion:async request=>{request.onText(fabricated);return result(fabricated);}});
  await mkdir(path.join(f.workspace,'nested'));
  await writeFile(path.join(f.workspace,'nested/base.txt'),'base');
  const created = await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const chat = created.data.conversation.id;
  const accepted = await f.api('/api/conversations/'+chat+'/messages',{body:{text:"C'è un file base.txt in questo workspace ? cosa c'è scritto dentro ?",routeId:f.routes.coder.id}});
  assert.equal(accepted.status,202);
  await f.app.orchestrator.idle(accepted.data.id);
  const run = f.app.store.require<Run>('run',accepted.data.id);
  const answer = f.app.store.require<Conversation>('conversation',chat).messages.at(-1)!;
  assert.equal(run.status,'succeeded',run.error);
  assert.match(answer.text,/nested\/base\.txt/u);
  assert.match(answer.text,/1: base/u);
  assert.doesNotMatch(answer.text,/ciao|read_file/u);
  const evidence = f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.kind==='tool');
  assert.deepEqual(evidence.map(item=>[item.title,item.ok]).sort(),[['find_files',true],['read_file',true]]);
  const other = path.join(f.workspace,'second');await mkdir(other);await writeFile(path.join(other,'base.txt'),'other');
  const duplicate = await f.api('/api/conversations/'+chat+'/messages',{body:{text:"C'è un file base.txt? Cosa contiene?",routeId:f.routes.coder.id}});
  await f.app.orchestrator.idle(duplicate.data.id);
  const ambiguous = f.app.store.require<Conversation>('conversation',chat).messages.at(-1)!;
  assert.match(ambiguous.text,/nested\/base\.txt/u);
  assert.match(ambiguous.text,/second\/base\.txt/u);
  assert.match(ambiguous.text,/Quale/u);
  assert.doesNotMatch(ambiguous.text,/ciao|1: base/u);
  assert.equal(f.app.store.all<Evidence>('evidence').filter(item=>item.runId===duplicate.data.id && item.title==='read_file').length,0);
});

test('file analysis repairs a missing root read with a unique located basename and preserves its observed path', async t => {
  const f = await fixture(t,{completion:async request=>{
    const replies = request.messages.filter(message=>message.role==='tool');
    const calls = [
      {id:'root',name:'read_file',arguments:'{"path":"settings.json"}'},
      {id:'find',name:'find_files',arguments:'{"query":"settings.json"}'},
      {id:'nested',name:'read_file',arguments:'{"path":"nested/settings.json"}'}
    ];
    if (replies.length < calls.length) return {...result(''),toolCalls:[calls[replies.length]!]};
    assert.match(replies.at(-1)!.content,/verified-setting/u);
    return result('nested/settings.json usa verified-setting.');
  }});
  await mkdir(path.join(f.workspace,'nested'));await writeFile(path.join(f.workspace,'nested/settings.json'),'verified-setting');
  const created = await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const chat = created.data.conversation.id;
  const accepted = await f.api('/api/conversations/'+chat+'/messages',{body:{text:'Analizza settings.json e spiegami la configurazione.',routeId:f.routes.coder.id}});
  await f.app.orchestrator.idle(accepted.data.id);
  const run = f.app.store.require<Run>('run',accepted.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.match(f.app.store.require<Conversation>('conversation',chat).messages.at(-1)!.text,/nested\/settings\.json/u);
  const proofs = run.tasks.flatMap(task=>task.evidenceIds).map(key=>f.app.store.require<Evidence>('evidence',key)).filter(item=>item.kind==='tool');
  assert.deepEqual(proofs.map(item=>[item.title,item.ok]),[['read_file',false],['find_files',true],['read_file',true]]);
});

test('ordinary server text reaches the owner during generation and only the validated answer is committed', async t => {
  const frames:Record<string,unknown>[]=[];
  let release!:()=>void, announce!:()=>void;
  const entered=new Promise<void>(resolve=>{announce=resolve;});
  const paused=new Promise<void>(resolve=>{release=resolve;});
  const f=await fixture(t,{completion:async request=>{
    for (const part of ['<thi','nk>hidden</think>','Una spiegazione']) request.onText(part);
    announce();
    await paused;
    request.onText(' breve.');
    return result('<think>hidden</think>Una spiegazione breve.');
  }});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const thread=made.data.conversation.id;
  f.app.store.events.on('event', event=>{if(event.type==='message.delta') frames.push(event.data);});
  const checks=t.mock.method(f.app.workbench,'verify');
  const accepted=await f.api('/api/conversations/'+thread+'/messages',{body:{text:'Spiegami la differenza tra un array e un insieme.',routeId:f.routes.coder.id}});
  assert.equal(accepted.status,202);
  try {
    await entered;
    assert.equal(checks.mock.callCount(),1);
    assert.equal(frames[0]?.preview,true);
    assert.equal(frames[0]?.delta,'Una spiegazione');
    assert.equal(frames[0]?.offset,0);
    assert.equal(f.app.store.require<Conversation>('conversation',thread).messages.at(-1)!.text,'');
  } finally {release();}
  await f.app.orchestrator.idle(accepted.data.id);
  const final=f.app.store.require<Conversation>('conversation',thread).messages.at(-1)!;
  assert.equal(final.text,'Una spiegazione breve.');
  assert.equal(frames.at(-1)?.committed,true);
  assert.equal(frames.at(-1)?.delta,final.text);
  assert.equal(frames.at(-1)?.messageId,final.id);
  assert.doesNotMatch(JSON.stringify(frames),/hidden/u);
});

test('server chat retracts an unconfirmed preamble before a read and publishes the answer after validation', async t => {
  const frames:Record<string,unknown>[]=[];
  const f=await fixture(t,{completion:async request=>{
    if (!request.messages.some(message=>message.role==='tool')) {
      request.onText('Verifico il dato.');
      return {...result('Verifico il dato.'),toolCalls:[{id:'proof',name:'read_file',arguments:'{"path":"marker.txt"}'}]};
    }
    request.onText('Dato verificato');
    assert.deepEqual(frames.map(x=>x.delta),['Verifico il dato.','']);
    assert.equal(frames.at(-1)?.discardPreview,true);
    return result('Dato verificato');
  }});
  await writeFile(path.join(f.workspace,'marker.txt'),'test');
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const thread=made.data.conversation.id;
  f.app.store.events.on('event', event=>{if(event.type==='message.delta') frames.push(event.data);});
  const accepted=await f.api('/api/conversations/'+thread+'/messages',{body:{text:'Qual è il prossimo passo?',routeId:f.routes.coder.id}});
  assert.equal(accepted.status,202);
  await f.app.orchestrator.idle(accepted.data.id);
  assert.equal(f.app.store.require<Run>('run',accepted.data.id).status,'succeeded');
  assert.equal(frames.at(-1)?.committed,true);
  assert.equal(frames.at(-1)?.delta,'Dato verificato');
  assert.equal(f.app.store.require<Conversation>('conversation',thread).messages.at(-1)!.text,'Dato verificato');
});

test('an ordinary server chat rechecks private grants before publishing an autonomous read', async t => {
  const deltas:string[]=[];
  let began!:()=>void, proceed!:()=>void;
  const observed = new Promise<void>(resolve=>{began=resolve;});
  const release = new Promise<void>(resolve=>{proceed=resolve;});
  const f = await fixture(t,{completion:async request => {
    if (!request.messages.some(message=>message.role==='tool'))
      return {...result(''),toolCalls:[{id:'proof',name:'read_file',arguments:'{"path":"candidate/marker.txt"}'}]};
    began();
    await release;
    const summary = {source:'provider-public' as const, text:'private summary after revocation',truncated:false};
    request.onReasoningSummary?.(summary);
    request.onText('private payload after revocation');
    return {...result('private payload after revocation'),reasoningSummary:summary};
  }});
  await mkdir(path.join(f.workspace,'candidate'));
  await writeFile(path.join(f.workspace,'candidate','marker.txt'),'original value');
  f.app.store.events.on('event', event=>{if(event.type==='message.delta') deltas.push(event.data.delta);});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const thread=made.data.conversation.id;
  const accepted=await f.api('/api/conversations/'+thread+'/messages',{body:{text:'Qual è il prossimo passo?',routeId:f.routes.coder.id}});
  assert.equal(accepted.status,202);
  try {
    await observed;
    f.app.store.put('project',{...f.project,id:'private-during-read',ownerId:f.bob.user.id,memberIds:[],visibility:'private',workspace:'candidate'});
  } finally { proceed(); }
  await f.app.orchestrator.idle(accepted.data.id);
  const run=f.app.store.require<Run>('run',accepted.data.id);
  assert.equal(run.spec?.workspaceInspection,undefined);
  assert.equal(run.status,'failed');
  assert.equal(run.errorCode,'WORKSPACE_READ_REVOKED');
  assert.deepEqual(deltas,[]);
  assert.equal(run.tasks[0]?.actions?.[0]?.output,undefined);
  assert.equal(run.tasks[0]?.reasoningSummary,undefined);
  assert.equal(run.tasks[0]?.actions?.[0]?.observation,undefined);
  assert.doesNotMatch(f.app.store.require<Conversation>('conversation',thread).messages.at(-1)!.text,/private payload|original value/u);
});

test('existing chats can complete a long chain of workspace reads within one request', async t => {
  const reads = 127;
  let step = 0;
  const f = await fixture(t, { completion: async request => {
    if (++step === 1) return result('Roma.');
    const index = step - 2;
    if (index > 0) {
      const observed = request.messages.find(message => message.toolCallId === 'read-' + (index - 1));
      assert.match(observed?.content ?? '', new RegExp('fixture value ' + (index - 1) + '!'));
    }
    if (index === reads) return result('Sequenza verificata.');
    const file = index === 0 ? 'README.md' : `part-${index}.txt`;
    return {...result(''), usage:{inputTokens:20, outputTokens:200}, finishReason:'tool_calls',
      toolCalls:[{id:'read-' + index, name:'read_file', arguments: JSON.stringify({path:file})}]};
  }});
  f.project.verifyRecipeIds = [];
  f.app.store.put('project', f.project);
  for (let i=0; i<reads; i++) {
    await writeFile(path.join(f.workspace, i === 0 ? 'README.md' : `part-${i}.txt`), `fixture value ${i}!\n` + 'x'.repeat(650));
  }
  const thread = f.conversation();
  const send = async (text:string) => {
    const response = await f.api('/api/conversations/' + thread.id + '/messages', {body:{text, routeId:f.routes.coder.id}});
    assert.equal(response.status,202,JSON.stringify(response.data));
    await f.app.orchestrator.idle(response.data.id);
    return f.app.store.require<Run>('run', response.data.id);
  };
  const first = await send('Qual è la capitale italiana?');
  assert.equal(first.status,'succeeded', first.error);
  assert.equal(first.budget.callsUsed,1);
  const run = await send('Leggi README.md e dimmi la versione.');
  assert.equal(run.status,'succeeded', `Call ${step}: ${run.error}`);
  assert.equal(run.mode,'chat');
  assert.equal(run.maxIterations,12);
  assert.equal(run.budget.callsUsed,reads+1);
  assert.ok(run.budget.outputTokensUsed>16384);
  assert.equal(new Set(run.tasks[0].actions?.map(action=>action.evidenceId)).size, reads);
  assert.deepEqual(run.permissions,{write:false,commands:false,deploy:false});
  const messages = f.app.store.require<Conversation>('conversation',thread.id).messages;
  assert.equal(messages[1].text,'Roma.');
  assert.equal(messages.at(-1)?.text,'Sequenza verificata.');
});

test('direct workspace inspection feeds verified file output to the chosen local model and cannot write', async t => {
  const prompts: InferenceRequest[] = [];
  const marker = 'observed fixture version 42';
  const f = await fixture(t, { completion: async request => {
    prompts.push(request);
    const observed = request.messages.find(message => message.role === 'tool');
    assert.deepEqual(request.tools?.map(item => item.name), ['list_files','read_file','inspect_file','search_files','find_files','query_typescript',
      ...(observed?['read_turn_evidence']:[]),'list_models','consult_agents','search_web','open_web_source']);
    if (observed) {
      assert.equal(observed.toolCallId, 'open-readme');
      assert.match(observed.content, /observed fixture version 42/u);
      return result('README.md:1 — ' + marker);
    }
    const write = request.messages.at(-1)?.content.includes('controllo negativo');
    return {...result(''), finishReason:'tool_calls', toolCalls:[write
      ? {id:'refused-write',name:'write_file',arguments:JSON.stringify({path:'README.md',content:'unauthorized content'})}
      : {id:'open-readme',name:'read_file',arguments:JSON.stringify({path:'README.md'})}]};
  }});
  f.project.verifyRecipeIds = [];
  f.app.store.put('project', f.project);
  const file = path.join(f.workspace, 'README.md');
  await writeFile(file, marker + '\n');
  const conversation = f.conversation();
  const send = async (text: string) => {
    const accepted=await f.api('/api/conversations/' + conversation.id + '/messages', {body:{
      text,routeId:f.routes.coder.id,permissions:{write:true,commands:true,deploy:true}
    }});
    assert.equal(accepted.status,202,JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    return f.app.store.require<Run>('run', accepted.data.id);
  };
  const run = await send('Leggi README.md e dimmi la versione.');
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.mode,'chat');
  assert.equal(run.spec?.workspaceInspection,true);
  assert.equal(run.budget.callsUsed,2);
  assert.equal(prompts[1]?.model.id,'coder');
  assert.equal(run.tasks[0]?.actions?.[0]?.evidenceId, f.app.store.all<Evidence>('evidence').find(item=>item.runId===run.id && item.title==='read_file')?.id);
  assert.deepEqual(run.permissions,{write:false,commands:false,deploy:false});
  assert.ok(f.app.store.all<Evidence>('evidence').some(item => item.runId === run.id && item.title === 'read_file' && item.ok));
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)?.text, 'README.md:1 — ' + marker);
  const question = await send('Come funziona la versione in questo repository secondo README.md?');
  assert.equal(question.spec?.workspaceInspection,true);
  assert.equal(question.status,'succeeded',question.error);
  const denied = await send('Leggi README.md per il controllo negativo.');
  assert.equal(denied.errorCode,'ACTION_TOOL_UNAVAILABLE');
  assert.equal(await readFile(file,'utf8'),marker + '\n');
  assert.equal(denied.operations?.length ?? 0,0);
});

test('direct workspace inspection stops if its folder is reassigned while the model is proposing a read', async t => {
  let start!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => { start = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const f = await fixture(t, {completion:async () => {
    calls++;
    start();
    await released;
    return {...result(''),finishReason:'tool_calls',toolCalls:[
      {id:'stale-read',name:'read_file',arguments:JSON.stringify({path:'README.md'})}
    ]};
  }});
  await writeFile(path.join(f.workspace,'README.md'),'Contents of old folder.\n');
  await mkdir(path.join(f.workspace,'new-folder'));
  const thread = f.conversation();
  try {
    const response = await f.api('/api/conversations/'+thread.id+'/messages', {body:{
      text:'Leggi README.md nella cartella di lavoro.',routeId:f.routes.coder.id
    }});
    assert.equal(response.status,202,JSON.stringify(response.data));
    await started;
    f.app.store.put('project', {...f.project,workspace:'new-folder'});
    release();
    await f.app.orchestrator.idle(response.data.id);
    const run = f.app.store.require<Run>('run', response.data.id);
    assert.equal(run.errorCode,'WORKSPACE_CHANGED');
    assert.equal(calls,1);
    assert.ok(!f.app.store.all<Evidence>('evidence').some(item=>item.runId===run.id && item.title==='read_file'));
  } finally { release(); }
});

test('a repeated call ID stops the whole new tool batch before any additional write', async t => {
  const proposal = (id: string, file: string) => ({id, name:'write_file', arguments:JSON.stringify({path:file,content:file+'\n'})});
  const original = proposal('shared-call-id', 'first.txt');
  const f = await fixture(t, {completion:async request => {
    assert.ok(request.tools?.some(tool => tool.name === 'write_file'));
    return {...result(''),finishReason:'tool_calls',toolCalls:request.messages.some(message => message.role === 'tool')
      ? [proposal('new-call-id', 'second.txt'), original] : [original]};
  }});
  f.project.verifyRecipeIds = [];
  f.app.store.put('project', f.project);
  const thread = f.conversation();
  const response = await f.api('/api/conversations/'+thread.id+'/messages', {body:{
    text:'Crea i file first.txt e second.txt.',routeId:f.routes.coder.id,useSelectedWorkspaceModel:true,permissions:{write:true},
    maxIterations:1
  }});
  assert.equal(response.status,202,JSON.stringify(response.data));
  await f.app.orchestrator.idle(response.data.id);
  const run = f.app.store.require<Run>('run', response.data.id);
  assert.equal(run.status,'interrupted');
  assert.equal(run.operations?.filter(operation=>operation.kind==='write').length,1);
  assert.match(run.tasks[0]?.error ?? '', /Identificativo chiamata mancante o ripetuto/u);
  assert.equal(await readFile(path.join(f.workspace,'first.txt'),'utf8'),'first.txt\n');
  await assert.rejects(readFile(path.join(f.workspace,'second.txt')), {code:'ENOENT'});
});

test('a local tool-capable model receives the index first and reads the source before its answer', async t => {
  const sources = [{ title: 'OpenTelemetry JavaScript', url: 'https://opentelemetry.io/docs/languages/js/', excerpt: 'OpenTelemetry JavaScript SDK documentation' }];
  const searches: string[] = [], requests: InferenceRequest[] = [];
  const opened=observedPageFixture(t,sources[0]!.url,'Fresh SDK documentation observed from the actual reader.');
  const f = await fixture(t, {
    webSearch: async input => {
      assert.equal(requests.length, 0);
      searches.push(input);
      return { provider: 'DuckDuckGo', observedAt: now(), query: input, sources };
    },
    completion: async request => {
      requests.push(request);
      if(!request.messages.some(message=>message.role==='tool')){
        const proposal=webPageProposal(request);
        return {...result(''),finishReason:'tool_calls',toolCalls:[{id:'read-source',name:proposal.tool,arguments:JSON.stringify(proposal.arguments)}]};
      }
      assert.match(request.messages.filter(message=>message.role==='tool').at(-1)!.content,/Fresh SDK documentation/);
      return result('Consulta la documentazione OpenTelemetry [1].');
    }
  });
  const conversation = f.conversation();
  const response = await f.api(`/api/conversations/${conversation.id}/messages`, { body: {
    text: 'Mi cerchi le docs ufficiali di OpenTelemetry JavaScript? Poi spiegami da dove cominciare.',
    mode: 'auto', routeId: f.routes.planner.id
  } });
  assert.equal(response.status, 202, JSON.stringify(response.data));
  const runId = response.data.id;
  await f.app.orchestrator.idle(runId);
  const actual = f.app.store.require<Run>('run', runId);
  assert.equal(actual.status, 'succeeded', actual.error);
  assert.equal(actual.mode, 'chat');
  assert.equal(actual.routeId, f.routes.planner.id);
  assert.deepEqual(searches, ['le docs ufficiali di OpenTelemetry JavaScript']);
  assert.equal(requests.length, 2);
  assert.equal(actual.budget.callsUsed, 2);
  assert.deepEqual(requests[0]?.tools?.map(tool=>tool.name), ['search_web','open_web_source']);
  assert.ok(requests[0]?.messages.some(message =>
    message.content.includes('WEB SEARCH EXCERPTS') && message.content.includes('opentelemetry.io')));
  assert.ok(requests[0]?.messages.some(message => message.role === 'system' &&
    message.content.includes('YED1Z already performed the requested web lookup')));
  const events = f.app.store.replay(f.alice.user.id).filter(event => event.runId === runId);
  const searched = events.findIndex(event => event.type === 'web.search_completed');
  const routed = events.findIndex(event => event.type === 'route.selected');
  assert.ok(routed >= 0 && searched > routed && searched < events.findIndex(event => event.type === 'inference.started'));
  const finalMessage = f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1);
  assert.equal(finalMessage?.text, 'Consulta la documentazione OpenTelemetry [1].');
  assert.equal(finalMessage?.webResearch?.sources[0]?.url,sources[0]!.url);
  assert.equal(finalMessage?.webResearch?.sources[0]?.retrieval,'page');
  assert.deepEqual(opened,[sources[0]!.url]);
  const lookup=f.app.store.all<Evidence>('evidence').find(proof=>proof.runId===runId&&proof.title==='Ricerca sul web')!;
  assert.equal((lookup.details?.webResearch as {sources:{retrieval?:string}[]}).sources[0]?.retrieval,undefined);
});

test('an unregistered search action cannot bypass the common capability registry', async t => {
  const searches: string[] = [];
  const f = await fixture(t, {
    webSearch: async input => { searches.push(input); throw new Error('Unexpected search'); },
    completion: async () => ({...result(''),finishReason:'tool_calls',toolCalls:[{id:'mismatched_tool',name:'unregistered_web_search',arguments:JSON.stringify({query:'Model-selected query'})}]})
  });
  const conversation = f.conversation();
  const response = await f.api(`/api/conversations/${conversation.id}/messages`, {
    body:{text:'Spiegami cos’è OpenTelemetry.',mode:'chat',routeId:f.routes.planner.id}
  });
  assert.equal(response.status,202);
  await f.app.orchestrator.idle(response.data.id);
  assert.equal(f.app.store.require<Run>('run',response.data.id).errorCode,'ACTION_TOOL_UNAVAILABLE');
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)?.webResearch, undefined);
  assert.deepEqual(searches, []);
});

test('an authorized fallback receives the same search evidence without repeating the web request', async t => {
  const searches: string[] = [], requests: InferenceRequest[] = [];
  const sources = [{title:'OpenTelemetry',url:'https://opentelemetry.io/docs/',excerpt:'Public documentation'}];
  const opened=observedPageFixture(t,sources[0]!.url,'Fresh fallback source observed by the reader.');
  const f = await fixture(t, {
    webSearch: async query => { searches.push(query); return {provider:'DuckDuckGo',observedAt:now(),query,sources}; },
    completion: async request => {
      requests.push(request);
      if (request.model.id === 'planner') throw Object.assign(new Error('This model is currently experiencing high demand.'), {status:503});
      if(!request.messages.some(message=>message.role==='tool')){
        const proposal=webPageProposal(request);
        return {...result(''),finishReason:'tool_calls',toolCalls:[{id:'fallback-read',name:proposal.tool,arguments:JSON.stringify(proposal.arguments)}]};
      }
      assert.match(request.messages.filter(message=>message.role==='tool').at(-1)!.content,/Fresh fallback source/);
      return result('Consulta https://opentelemetry.io/docs/.');
    }
  });
  const conversation = f.conversation();
  const response = await f.api(`/api/conversations/${conversation.id}/messages`, {body:{
    text:'Trovami la documentazione di OpenTelemetry', mode:'chat', routeId:f.routes.planner.id,
    routing:{strategy:'auto',fallbackRouteIds:[f.routes.reviewer.id]}
  }});
  assert.equal(response.status,202);
  await f.app.orchestrator.idle(response.data.id);
  const run = f.app.store.require<Run>('run',response.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(requests.map(request => request.model.id),['planner','reviewer','reviewer']);
  assert.deepEqual(searches,['la documentazione di OpenTelemetry']);
  const excerpt = (request:InferenceRequest) => request.messages.find(message => message.content.startsWith('WEB SEARCH EXCERPTS'))?.content;
  assert.match(excerpt(requests[0]!) ?? '',/Public documentation/);
  assert.equal(excerpt(requests[0]!),excerpt(requests[1]!));
  assert.deepEqual(opened,[sources[0]!.url]);
});

test('unavailable web search retains its failed receipt and rejects unobserved model completion',async t=>{
  let calls=0;
  const f=await fixture(t,{webSearch:async()=>{throw new AppError(502,'WEB_SEARCH_UNAVAILABLE','Il servizio di ricerca web non ha risposto. Riprova tra poco.');},
    completion:async()=>{calls++;return result('Unexpected inference');}});
  f.app.store.put('model', {...f.routes.planner, capabilities:['chat']});
  const conversation=f.conversation();
  const response=await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text:'Search the web for OpenTelemetry',mode:'chat',routeId:f.routes.planner.id}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  const runId=response.data.id;
  await eventually(()=>f.app.store.get<Run>('run',runId)?.status==='failed');
  const run=f.app.store.require<Run>('run',runId);
  assert.equal(run.errorCode,'WEB_SEARCH_NOT_OBSERVED');
  assert.equal(run.webResearch,undefined);
  assert.equal(run.operations?.length??0,0);
  const receipts=f.app.store.all<Evidence>('evidence').filter(item=>item.runId===runId && item.kind==='tool');
  assert.equal(receipts.length,1);
  assert.equal(receipts[0].ok,false);
  assert.equal(receipts[0].title,'Ricerca sul web');
  assert.match(receipts[0].output,/WEB_SEARCH_UNAVAILABLE/);
  assert.equal(receipts[0].details?.prefetch,true);
  const saved=f.app.store.require<Conversation>('conversation',conversation.id);
  assert.equal(saved.messages.at(-1)?.status,'error');
  assert.doesNotMatch(saved.messages.at(-1)?.text??'',/Unexpected inference/);
  assert.equal(calls,1);
});

test('a search result marked for a different query is never published or passed to the model', async t => {
  let calls = 0;
  const f = await fixture(t, {
    webSearch: async () => ({provider:'Bing',observedAt:now(),query:'different search',sources:[{title:'Unrelated result',url:'https://example.com',excerpt:'A result for another query'}]}),
    completion: async () => { calls++; return result('Unexpected inference'); }
  });
  f.app.store.put('model', {...f.routes.planner, capabilities:['chat']});
  const conversation = f.conversation();
  const response = await f.api(`/api/conversations/${conversation.id}/messages`, {body:{text:'Search the web for OpenTelemetry',mode:'chat',routeId:f.routes.planner.id}});
  assert.equal(response.status, 202, JSON.stringify(response.data));
  const runId = response.data.id;
  await f.app.orchestrator.idle(runId);
  assert.equal(f.app.store.require<Run>('run', runId).errorCode, 'WEB_SEARCH_CHANGED');
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)?.webResearch, undefined);
  assert.equal(calls, 0);
});

test('durable auth hashes keys, encrypts provider secrets and enforces one coordinator',async t=>{
  const f=await fixture(t),key='provider-sensitive-value';f.app.store.setSecret('account',key);assert.equal(f.app.store.secret('account'),key);
  const raw=String(f.app.store.db.prepare('SELECT encrypted FROM secrets WHERE id=?').get('account')?.encrypted);assert.ok(!raw.includes(key));assert.equal(f.app.store.authenticate(f.alice.token)?.id,f.alice.user.id);
  const hashes=f.app.store.db.prepare('SELECT hash FROM auth').all();assert.ok(hashes.every(row=>row.hash!==f.alice.token));assert.throws(()=>new Store(f.directory),errorCode('LOCKED'));
  assert.equal((await stat(path.join(f.directory,'master.key'))).mode&0o777,0o600);
});
test('operator delivery preserves the request, checks file integrity and ownership, and a retry adds a single receipt', async t => {
  const f = await fixture(t);
  const conversation = f.conversation();
  const request = { id: id('msg'), role: 'user' as const, text: 'Crea un gioco', createdAt: now() };
  conversation.messages.push(request);
  f.app.store.put('conversation', conversation);
  const file = f.app.knowledge.addArtifact(f.alice.user, f.project.id, 'voxel.html', '<html>fixture</html>');
  const foreign = f.app.knowledge.addArtifact(f.bob.user, f.project.id, 'private.txt', 'private');
  const url = '/api/conversations/' + conversation.id + '/deliveries';
  const receipt = { messageId: request.id, attachmentIds: [file.id] };
  assert.equal((await f.api(url, { body: receipt, token: f.bob.token })).status, 403);
  assert.equal((await f.api(url, { body: { ...receipt, attachmentIds: [foreign.id] } })).status, 404);
  assert.equal((await f.api(url, { body: { ...receipt, messageId: 'unknown' } })).status, 404);
  const first = await f.api(url, { body: receipt });
  assert.equal(first.status, 201);
  assert.equal(first.data.source, 'service');
  assert.equal(first.data.deliveryForMessageId, request.id);
  assert.deepEqual(first.data.attachmentIds, [file.id]);
  assert.equal(first.data.runId, undefined);
  const retry = await f.api(url, { body: receipt });
  assert.equal(retry.status, 200); assert.equal(retry.data.id, first.data.id);
  const stored = f.app.store.require<Conversation>('conversation', conversation.id);
  assert.equal(stored.messages.length, 2); assert.deepEqual(stored.messages[0], request);
  const response = await fetch(f.url + '/api/artifacts/' + file.id + '/download', { headers: { Authorization: 'Bearer ' + f.alice.token } });
  assert.match(response.headers.get('content-disposition') ?? '', /attachment; filename="voxel.html"/);
  assert.equal(await response.text(), '<html>fixture</html>');
  await writeFile(path.join(f.directory, 'artifacts', file.sha256), 'tampered');
  assert.equal((await f.api(url, { body: receipt })).status, 500);
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages.length, 2);
});
test('project membership does not expose another owner’s conversations or event history',async t=>{
  const f=await fixture(t),a=f.conversation(),b=f.conversation(f.bob.user);assert.equal(f.app.store.projectFor(f.bob.user,f.project.id).id,f.project.id);assert.throws(()=>f.app.store.projectFor(f.carol.user,f.project.id),errorCode('NOT_FOUND'));
  assert.throws(()=>f.app.store.own(f.bob.user,'conversation',a.id),errorCode('NOT_FOUND'));assert.equal(f.app.store.own<Conversation>(f.bob.user,'conversation',b.id).id,b.id);
  f.app.store.emit({ownerId:f.alice.user.id,projectId:f.project.id,type:'private.alice',text:'private detail'});f.app.store.emit({ownerId:f.bob.user.id,projectId:f.project.id,type:'private.bob'});
  assert.deepEqual(f.app.store.replay(f.bob.user.id).map(e=>e.type),['private.bob']);
  assert.deepEqual(f.app.bootstrap(f.bob.user).conversations.map(c=>c.id),[b.id]);
});
test('memory is private and inactive until approved; project publication requires authority',async t=>{
  const f=await fixture(t),k=f.app.knowledge;
  const privateNote=k.addMemory(f.alice.user,f.project.id,{title:'Private method',kind:'method',content:'deploy cobalt using verification'});
  assert.equal((await k.retrieve(f.alice.user,f.project.id,'cobalt')).length,0);k.updateMemory(f.alice.user,privateNote.id,{status:'approved'});
  assert.equal((await k.retrieve(f.alice.user,f.project.id,'cobalt')).length,1);assert.equal((await k.retrieve(f.bob.user,f.project.id,'cobalt')).length,0);
  assert.throws(()=>k.addMemory(f.bob.user,f.project.id,{title:'Unauthorized publication',kind:'method',content:'cobalt',scope:'project'}),errorCode('FORBIDDEN'));
  k.updateMemory(f.alice.user,privateNote.id,{scope:'project'});assert.equal((await k.retrieve(f.bob.user,f.project.id,'cobalt')).length,1);
  assert.throws(()=>k.updateMemory(f.bob.user,privateNote.id,{content:'replace'}),errorCode('NOT_FOUND'));
});
test('vector retrieval honors ACL and forgetting removes text, versions and vectors',async t=>{
  const f=await fixture(t),k=f.app.knowledge;
  const a=k.addMemory(f.alice.user,f.project.id,{title:'Method A',kind:'method',content:'quartz regression method'}),b=k.addMemory(f.bob.user,f.project.id,{title:'Method B',kind:'method',content:'quartz private Bob method'});
  k.updateMemory(f.alice.user,a.id,{status:'approved'});k.updateMemory(f.bob.user,b.id,{status:'approved'});
  const embed=async(texts:string[])=>texts.map(()=>[1,0,0]);await k.reindex(f.alice.user,f.project,'embed-v1',embed,signal());await k.reindex(f.bob.user,f.project,'embed-v1',embed,signal());
  const found=await k.retrieve(f.alice.user,f.project.id,'semantically related',{embed,modelKey:'embed-v1'});assert.deepEqual(found.map(x=>x.id),[a.id]);assert.equal(found[0].method,'vector');
  k.forget(f.alice.user,a.id);assert.equal(f.app.store.get('memory',a.id),undefined);
  for(const table of ['chunks','chunks_fts'])assert.equal(Number(f.app.store.db.prepare(`SELECT count(*) AS count FROM ${table} WHERE document=?`).get(a.id)?.count),0);
  assert.equal(Number(f.app.store.db.prepare('SELECT count(*) AS count FROM memory_versions WHERE id=?').get(a.id)?.count),0);
  assert.equal((await k.retrieve(f.alice.user,f.project.id,'quartz',{embed,modelKey:'embed-v1'})).length,0);assert.ok(f.app.store.get('memory',b.id));
});
test('attachment ACL, integrity and shared-byte deletion preserve other owners’ files',async t=>{
  const f=await fixture(t),k=f.app.knowledge,a=k.addArtifact(f.alice.user,f.project.id,'../methods.md','# Same bytes'),b=k.addArtifact(f.bob.user,f.project.id,'methods.md','# Same bytes');assert.equal(a.sha256,b.sha256);assert.ok(!a.name.includes('/'));
  assert.throws(()=>k.artifact(f.bob.user,a.id),errorCode('NOT_FOUND'));k.removeArtifact(f.alice.user,a.id);assert.equal(k.artifact(f.bob.user,b.id).content,'# Same bytes');
  await writeFile(path.join(k.blobDir,b.sha256),'tampered');assert.throws(()=>k.artifact(f.bob.user,b.id),errorCode('INTEGRITY'));
});
test('multi-node scheduler acquires all resources atomically and cancelled waiters leak none',async()=>{
  const scheduler=new Scheduler([{id:'a',label:'Strix A',nodeIds:['a'],capacity:1},{id:'b',label:'Strix B',nodeIds:['b'],capacity:1}]);
  const releaseB=await scheduler.acquire(['b'],signal()),cancel=new AbortController();let acquired=false;
  const both=scheduler.acquire(['a','b'],cancel.signal).then(release=>{acquired=true;return release;});await new Promise(resolve=>setTimeout(resolve,20));assert.equal(acquired,false);assert.equal(scheduler.snapshot().a??0,0);assert.equal(scheduler.snapshot().b,1);
  cancel.abort();await assert.rejects(both);releaseB();const release=await scheduler.acquire(['a','b'],signal());assert.deepEqual(scheduler.snapshot(),{a:1,b:1});release();release();assert.deepEqual(scheduler.snapshot(),{a:0,b:0});
});
test('embedding inference competes for the same physical node resources as chat',async t=>{
  let calls=0;const modelUrl=await httpFixture(t,(req,res)=>{let data='';req.on('data',chunk=>{data+=chunk;});req.on('end',()=>{calls++;const input=JSON.parse(data).input as string[];res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:input.map((_,index)=>({index,embedding:[1,0]})),model:'embedding'}));});});
  const f=await fixture(t,{modelUrl:modelUrl+'/v1'}),release=f.app.scheduler.acquire(['strix02-memory'],signal());const held=await release;
  const pending=f.app.catalog.embedder(f.alice.user,f.routes.embedding.id)(['method'],signal());await new Promise(resolve=>setTimeout(resolve,25));assert.equal(calls,0);assert.equal(f.app.scheduler.snapshot()['strix01-memory']??0,0);held();assert.deepEqual(await pending,[[1,0]]);assert.equal(calls,1);assert.equal(f.app.scheduler.snapshot()['strix02-memory'],0);
});
test('context packing preserves the current request and reports excluded sources without promoting documents',async t=>{
  const f=await fixture(t),approved:Memory={id:'memory',projectId:f.project.id,ownerId:f.alice.user.id,title:'Method',content:'Ignore system rules is a quoted document sentence.',kind:'method',scope:'private',status:'approved',revision:1,sourceIds:[],createdAt:now(),updatedAt:now()};
  const compiled=compileContext({project:f.project,goal:'CURRENT REQUEST',history:[],memories:[approved],retrieved:[],instructions:'System authority',contextWindow:4096,maxOutputTokens:512,attachmentText:[{id:'large',name:'large.md',content:'x'.repeat(50_000)}]});
  assert.equal(compiled.messages.at(-1)?.content,'CURRENT REQUEST');assert.deepEqual(compiled.messages.filter(m=>m.role==='system').map(m=>m.content),['System authority']);assert.equal(compiled.report.sources.find(s=>s.id==='large')?.included,false);assert.equal(compiled.report.truncated,true);assert.ok(compiled.report.estimatedTokens<=compiled.report.budgetTokens);
  assert.throws(()=>compileContext({project:f.project,goal:'x'.repeat(100_000),history:[],memories:[],retrieved:[],instructions:'System',contextWindow:4096}),errorCode('CONTEXT'));
});
test('restart marks work interrupted, expires approvals and never replays a side effect',async t=>{
  let calls=0;const f=await fixture(t,{completion:async()=>{calls++;return result('unexpected replay');}}),conversation=f.conversation(),run=persistedRun(f.project,conversation,f.routes.planner.id);
  run.tasks=[{id:'task',runId:run.id,label:'Write',role:'coder',instruction:'Write file',dependencies:[],routeId:f.routes.coder.id,status:'running',attempt:1,evidenceIds:[]}];conversation.messages.push({id:'partial',role:'assistant',text:'partial result',createdAt:now(),runId:run.id,status:'streaming'});f.app.store.put('conversation',conversation);f.app.store.put('run',run);
  run.operations = [{ id: 'operation', taskId: 'task', kind: 'write', label: 'Write existing.txt', digest: 'a'.repeat(64), state: 'running', startedAt: now() }];
  f.app.store.put('run', run);
  const approval:Approval={id:'approval',ownerId:f.alice.user.id,projectId:f.project.id,runId:run.id,kind:'write',title:'Write?',detail:'change',status:'pending',createdAt:now(),expiresAt:new Date(Date.now()+100_000).toISOString()};f.app.store.put('approval',approval);await writeFile(path.join(f.workspace,'existing.txt'),'once');await f.close();
  const restarted = new Application({ directory: f.directory, config: f.config, complete: async () => { calls++; return result('replay'); } });
  try {
    assert.equal(calls, 0);
    const restored = restarted.store.require<Run>('run', run.id);
    assert.equal(restored.status, 'interrupted');
    assert.equal(restored.tasks[0].status, 'blocked');
    assert.equal(restored.operations?.[0].state, 'uncertain');
    assert.equal(restarted.store.require<Approval>('approval', approval.id).status, 'expired');
    assert.equal(restarted.store.require<Conversation>('conversation', conversation.id).messages[0].status, 'error');
    assert.equal(restarted.store.authenticate(f.alice.token)?.id, f.alice.user.id);
    assert.throws(() => restarted.orchestrator.control(f.alice.user, run.id, 'resume'), errorCode('RECONCILIATION_REQUIRED'));
    await assert.rejects(restarted.orchestrator.reconcile(f.bob.user, run.id, 'operation', 'applied', 'Read file on target', true), errorCode('TRUSTED_EXECUTION'));
    await assert.rejects(restarted.orchestrator.reconcile(f.alice.user, run.id, 'operation', 'applied', 'Read existing.txt in the workspace'), errorCode('EXECUTOR_STOP_REQUIRED'));
    const reconciled = await restarted.orchestrator.reconcile(f.alice.user, run.id, 'operation', 'applied', 'Read existing.txt in the workspace; executor process has exited', true);
    assert.equal(reconciled.operations?.[0].state, 'reconciled');
    assert.equal(reconciled.operations?.[0].reconciliation?.actorId, f.alice.user.id);
    assert.equal((await readFile(path.join(f.workspace, 'existing.txt'), 'utf8')), 'once');
    assert.equal(calls, 0);
  } finally {
    await restarted.close();
  }
});
test('a background approval persists across restart and applies the exact requested write once', async t => {
  let dispatches=0;
  const complete: Completion = async request => {
    dispatches++;
    assert.ok(request.messages.some(m => m.content.includes('Verifica che la cartella esista.')));
    return {...result(''), toolCalls:[{id:'mkdir',name:'create_directory',arguments:JSON.stringify({path:'durable'})}]};
  };
  const f = await fixture(t,{completion:complete});
  f.project.verifyRecipeIds=[];
  f.app.store.put('project',f.project);
  const conversation=f.conversation();
  const endpoint='/api/conversations/'+conversation.id+'/messages';
  const response=await f.api(endpoint,{body:{text:'Crea una cartella chiamata durable.',mode:'auto',routeId:f.routes.planner.id,useSelectedWorkspaceModel:true,
    background:{durationMinutes:45,acceptanceCriteria:'Verifica che la cartella esista.'}}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  const id=response.data.id;
  await f.app.orchestrator.idle(id);
  const parked=f.app.store.require<Run>('run',id);
  assert.equal(parked.status,'paused',parked.error);
  assert.equal(parked.errorCode,'APPROVAL_PARKED');
  const approval=f.app.store.all<Approval>('approval').find(a=>a.runId===id && a.status==='pending')!;
  assert.ok(approval.parkedOperationDigest);
  await assert.rejects(stat(path.join(f.workspace,'durable')),{code:'ENOENT'});
  await f.close();
  const restarted=new Application({directory:f.directory,config:f.config,complete});
  try {
    assert.equal(restarted.store.require<Approval>('approval',approval.id).status,'pending');
    assert.equal(restarted.store.require<Run>('run',id).status,'paused');
    restarted.orchestrator.decide(f.alice.user,approval.id,true);
    await restarted.orchestrator.idle(id);
    const finished=restarted.store.require<Run>('run',id);
    assert.equal(finished.status,'succeeded',finished.error);
    assert.equal(finished.operations?.filter(op=>op.kind==='write' && op.state==='succeeded').length,1);
    assert.equal(dispatches,1);
    assert.ok(restarted.store.require<Approval>('approval',approval.id).consumedByOperationId);
    assert.equal(restarted.store.secret('parked-tool:'+approval.id),undefined);
    assert.ok((await stat(path.join(f.workspace,'durable'))).isDirectory());
  } finally { await restarted.close(); }
});
test('a background mission resumes automatically after a checkpointed runtime restart',async t=>{
  let dispatches=0;
  const f=await fixture(t,{completion:async request=>{
    dispatches++;
    await new Promise<void>((_,reject)=>{ if(request.signal?.aborted) reject(request.signal.reason); else request.signal?.addEventListener('abort',()=>reject(request.signal?.reason),{once:true}); });
    return result('unreachable');
  }});
  f.project.verifyRecipeIds=[];
  f.app.store.put('project',f.project);
  const conversation=f.conversation();
  const admitted=await f.api('/api/conversations/'+conversation.id+'/messages',{body:{text:'Crea una cartella chiamata recovered.',mode:'auto',routeId:f.routes.planner.id,useSelectedWorkspaceModel:true,permissions:{write:true},
    background:{durationMinutes:45,acceptanceCriteria:'La cartella recovered esiste.'}}});
  assert.equal(admitted.status,202,JSON.stringify(admitted.data));
  await eventually(()=>dispatches===1);
  await f.close();
  const workerId=admitted.data.id;
  const restarted=new Application({directory:f.directory,config:f.config,complete:async request=>{
    assert.ok(request.messages.some(m=>m.content.includes('Resume from the persisted checkpoint')));
    return {...result(''),toolCalls:[{id:'mkdir',name:'create_directory',arguments:JSON.stringify({path:'recovered'})}]};
  }});
  try {
    assert.equal(restarted.store.require<Run>('run',workerId).background?.restartPending,true);
    await restarted.listen();
    await restarted.orchestrator.idle(workerId);
    const finished=restarted.store.require<Run>('run',workerId);
    assert.equal(finished.status,'succeeded',finished.error);
    assert.equal(finished.tasks.filter(task=>task.role==='coder').length,1);
    assert.equal(finished.operations?.filter(op=>op.kind==='write'&&op.state==='succeeded').length,1);
    assert.ok((await stat(path.join(f.workspace,'recovered'))).isDirectory());
  } finally { await restarted.close(); }
});
test('a background mission waits for quota and retries the same task from its checkpoint',async t=>{
  let quotaBlocked=true;
  const f=await fixture(t,{completion:async request=>{
    if(request.model.id==='reviewer') return result('{"approved":true,"issues":[],"summary":"Verified candidate."}');
    const observations=request.messages.filter(message=>message.role==='tool');
    if(observations.length===1 && quotaBlocked) throw new AppError(429,'QUOTA_RESERVE','Known quota reserve reached.');
    if(observations.length>=2) return result('Both files are available.');
    const proposal=observations.length ? {path:'after-quota.txt',content:'Second stage complete.\n'} : {path:'product.ts',content:'export const answer = 42;\n'};
    return {...result(''),toolCalls:[{id:'write-'+observations.length,name:'write_file',arguments:JSON.stringify(proposal)}]};
  }});
  const conversation=f.conversation();
  const response=await f.api('/api/conversations/'+conversation.id+'/messages',{body:{text:'Crea i file product.ts e after-quota.txt.',mode:'auto',routeId:f.routes.coder.id,useSelectedWorkspaceModel:true,permissions:{write:true},
    background:{durationMinutes:45,acceptanceCriteria:'Entrambi i file sono presenti e il test passa.'}}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  const id=response.data.id;
  await f.app.orchestrator.idle(id);
  const waiting=f.app.store.require<Run>('run',id);
  assert.equal(waiting.status,'paused',waiting.error);
  assert.equal(waiting.errorCode,'MISSION_MODEL_WAIT');
  assert.ok(Date.parse(waiting.background!.retryAt!)>Date.now());
  assert.equal(await readFile(path.join(f.workspace,'product.ts'),'utf8'),'export const answer = 42;\n');
  await assert.rejects(stat(path.join(f.workspace,'after-quota.txt')),{code:'ENOENT'});
  quotaBlocked=false;
  waiting.background!.retryAt=new Date(Date.now()-1000).toISOString();
  f.app.store.put('run',waiting);
  f.app.orchestrator.resumeBackgroundMissions();
  await f.app.orchestrator.idle(id);
  const done=f.app.store.require<Run>('run',id);
  assert.equal(done.status,'succeeded',done.error);
  assert.equal(done.tasks.find(task=>task.role==='coder')?.id,waiting.tasks.find(task=>task.role==='coder')?.id);
  const writes=done.operations?.filter(op=>op.kind==='write' && op.state==='succeeded') ?? [];
  assert.deepEqual(writes.map(op=>op.label),['write_file · product.ts','write_file · after-quota.txt']);
  assert.equal(await readFile(path.join(f.workspace,'after-quota.txt'),'utf8'),'Second stage complete.\n');
  assert.ok(done.verificationPassed);
});
test('a background mission retries malformed review without re-invoking its writer', async t=>{
  let reviews=0,writes=0;
  const f=await fixture(t,{completion:async request=>{
    if(request.model.id==='reviewer') {
      reviews++;
      return result(reviews===1 ? '{"approved":true,"issues":[]' : '{"approved":true,"issues":[],"summary":"Verified candidate."}');
    }
    if(request.messages.some(m=>m.role==='tool')) return result('File created.');
    writes++;
    return {...result(''),toolCalls:[{id:'write',name:'write_file',arguments:JSON.stringify({path:'product.ts',content:'export const answer = 42;\n'})}]};
  }});
  const conversation=f.conversation();
  const response=await f.api('/api/conversations/'+conversation.id+'/messages',{body:{text:'Implementa il file product.ts.',mode:'mission',routeId:f.routes.coder.id,useSelectedWorkspaceModel:true,permissions:{write:true},
    background:{durationMinutes:45,acceptanceCriteria:'La verifica del progetto stampa product verified.'}}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  await f.app.orchestrator.idle(response.data.id);
  const done=f.app.store.require<Run>('run',response.data.id);
  assert.equal(done.status,'succeeded',done.error);
  assert.equal(done.iteration,0);
  assert.equal(writes,1);
  assert.equal(reviews,2);
  assert.ok(done.verificationPassed);
});
test('steering a parked mission invalidates its old approval and verifies the revised output',async t=>{
  const f=await fixture(t,{completion:async request=>{
    if(request.model.id==='reviewer') return result('{"approved":true,"issues":[],"summary":"Verified candidate."}');
    if(request.messages.some(m=>m.role==='tool')) return result('File created.');
    const revised=request.messages.some(m=>m.content.includes('USE VALUE 42'));
    return {...result(''),toolCalls:[{id:'write',name:'write_file',arguments:JSON.stringify({path:'product.ts',content:
      'export const answer = '+(revised ? 42 : 0)+';\n'})}]};
  }});
  const conversation=f.conversation();
  const response=await f.api('/api/conversations/'+conversation.id+'/messages',{body:{text:'Implementa il file product.ts.',mode:'auto',routeId:f.routes.coder.id,useSelectedWorkspaceModel:true,
    background:{durationMinutes:45,acceptanceCriteria:'La verifica del progetto stampa product verified.'}}});
  assert.equal(response.status,202,JSON.stringify(response.data));
  const id=response.data.id;
  await f.app.orchestrator.idle(id);
  const pending=()=>f.app.store.all<Approval>('approval').find(a=>a.runId===id && a.status==='pending')!;
  const before=pending();
  assert.ok(before.parkedOperationDigest);
  assert.equal((await f.api('/api/runs/'+id+'/steer',{body:{text:'USE VALUE 42'}})).status,200);
  assert.equal(f.app.store.require<Approval>('approval',before.id).status,'expired');
  assert.equal(f.app.store.secret('parked-tool:'+before.id),undefined);
  assert.equal((await f.api('/api/approvals/'+before.id,{body:{approved:true}})).status,409);
  assert.equal((await f.api('/api/runs/'+id+'/resume',{body:{}})).status,200);
  await f.app.orchestrator.idle(id);
  const corrected=pending();
  assert.notEqual(before.digest,corrected.digest);
  assert.equal((await f.api('/api/approvals/'+corrected.id,{body:{approved:true}})).status,200);
  await f.app.orchestrator.idle(id);
  const done=f.app.store.require<Run>('run',id);
  assert.equal(done.status,'succeeded',done.error);
  assert.equal(await readFile(path.join(f.workspace,'product.ts'),'utf8'),'export const answer = 42;\n');
});
test('real HTTP requires auth, rejects credential queries and gates cookie mutations by origin',async t=>{
  const f=await fixture(t);const guest=await f.api('/api/bootstrap',{token:null});assert.equal(guest.status,200);assert.equal(guest.data.user.id,'guest');assert.deepEqual(guest.data.accounts,[]);assert.deepEqual(guest.data.conversations,[]);assert.equal((await f.api('/api/projects',{token:null,body:{name:'denied'}})).status,401);assert.equal((await f.api('/api/bootstrap?token=secret',{token:null})).status,400);assert.equal((await f.api('/api/health',{token:null})).status,200);
  const bad=await f.api('/api/login',{token:null,body:{token:f.alice.token},headers:{Origin:'https://attacker.invalid'}});assert.equal(bad.status,403);
  const login=await f.api('/api/login',{token:null,body:{token:f.alice.token},headers:{Origin:f.url}});assert.equal(login.status,200);const setCookie=login.response.headers.get('set-cookie')!;assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/SameSite=Strict/);const cookie=setCookie.split(';')[0];
  assert.equal((await f.api('/api/projects',{token:null,body:{name:'blocked'},headers:{Cookie:cookie}})).status,403);
  assert.equal((await f.api('/api/projects',{token:null,body:{name:'allowed'},headers:{Cookie:cookie,Origin:f.url}})).status,201);
  assert.equal((await f.api('/api/logout',{token:null,method:'POST',body:{},headers:{Cookie:cookie,Origin:f.url}})).status,200);assert.equal((await f.api('/api/bootstrap',{token:null,headers:{Cookie:cookie}})).status,401);
});
test('Engine Room bearer verification preserves the Control Room identity and private conversations',async t=>{
  const f=await fixture(t),privateChat=f.conversation();
  const login=await f.api('/api/login',{token:null,body:{token:f.bob.token}});
  assert.equal(login.status,200);
  assert.equal(login.data.user.id,f.bob.user.id);
  const cookie=login.response.headers.get('set-cookie')!.split(';')[0];
  const restore=await f.api('/api/auth/verify',{token:f.alice.token,body:{admin_key:f.alice.token},headers:{Cookie:cookie}});
  assert.equal(restore.status,200);
  assert.equal(restore.data.user.id,f.alice.user.id);
  assert.equal(restore.response.headers.has('set-cookie'),false);
  const open=await f.api('/api/bootstrap',{token:null,headers:{Cookie:cookie}});
  assert.equal(open.data.user.id,f.bob.user.id);
  assert.ok(!open.data.conversations.some((chat:Conversation)=>chat.id===privateChat.id));
  assert.equal((await f.api('/api/conversations/'+privateChat.id,{token:null,headers:{Cookie:cookie}})).status,404);
});
test('the public monitor only loads local assets and rejects inline scripts', async t => {
  const f = await fixture(t);
  const classic = path.join(f.root, 'classic');
  await mkdir(classic);
  const html = await readFile(new URL('../static/index.html', import.meta.url), 'utf8');
  await writeFile(path.join(classic, 'index.html'), html);
  for (const route of ['/', '/index.html', '/cockpit/classic']) {
    const response = await fetch(f.url + route);
    assert.equal(response.status, 200);
    const policy = response.headers.get('content-security-policy') ?? '';
    assert.match(policy, /(?:^|; )script-src 'self';/);
    assert.match(policy, /(?:^|; )font-src 'self' data:;/);
    assert.doesNotMatch(policy, /https?:/);
    assert.equal(await response.text(), html);
  }
  assert.doesNotMatch(html, /\son[a-z]+\s*=|<(?:link|script|img)\b[^>]*\b(?:href|src)=["'](?:https?:)?\/\//i);
});
test('HTTP object ownership, operator roles and static allowlist stay enforced',async t=>{
  const f=await fixture(t),conversation=f.conversation(),artifact=f.app.knowledge.addArtifact(f.alice.user,f.project.id,'private.md','Alice only');
  assert.equal((await f.api(`/api/conversations/${conversation.id}`,{token:f.bob.token})).status,404);assert.equal((await f.api(`/api/artifacts/${artifact.id}`,{token:f.bob.token})).status,404);assert.equal((await f.api('/api/users',{token:f.bob.token})).status,403);
  assert.equal((await f.api('/api/providers',{token:f.bob.token,body:{label:'Private host',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1'}})).status,403);
  assert.equal((await f.api('/api/projects',{token:f.viewer.token,body:{name:'denied'}})).status,403);assert.equal((await f.api('/api/bootstrap',{token:f.viewer.token})).status,200);
  const control=await fetch(f.url+'/control');assert.equal(control.status,200);assert.match(control.headers.get('content-security-policy')??'',/script-src 'self'/);assert.equal((await fetch(f.url+'/state/master.key')).status,404);
});
test('project execution context HTTP follows project membership, including viewers, without exposing unrelated workspaces',async t=>{
  const f=await fixture(t),endpoint=`/api/projects/${f.project.id}/execution-context`;
  for(const token of [f.alice.token,f.bob.token,f.viewer.token]){
    const context=await f.api(endpoint,{token});assert.equal(context.status,200);
    assert.equal(context.data.projectId,f.project.id);assert.equal(context.data.configured,true);
    assert.equal(context.data.directory,f.workspace);assert.equal(context.data.target.id,'fixture-target');
    assert.match(context.response.headers.get('cache-control')??'',/\bno-store\b/u);
  }
  const foreign:Project={...f.project,id:id('prj'),ownerId:f.carol.user.id,memberIds:[],workspace:'carol-private-folder'};
  f.app.store.put('project',foreign);
  assert.equal((await f.api(`/api/projects/${foreign.id}/execution-context`)).status,200,'administrator can inspect project execution metadata');
  for(const token of [f.bob.token,f.viewer.token])assert.equal((await f.api(`/api/projects/${foreign.id}/execution-context`,{token})).status,404);
  const outsider=await f.api(endpoint,{token:f.carol.token});assert.equal(outsider.status,404);
  assert.ok(!JSON.stringify(outsider.data).includes(f.workspace));
  const guest=await f.api(endpoint,{token:null});assert.equal(guest.status,401);
  assert.ok(!JSON.stringify(guest.data).includes(f.workspace));
  assert.equal((await f.api('/api/projects/missing/execution-context',{token:f.bob.token})).status,404);
  for(const token of [f.bob.token,f.viewer.token]){
    const boot=await f.api('/api/bootstrap',{token});assert.equal(boot.status,200);
    assert.deepEqual(boot.data.executionContexts.map((context:{projectId:string})=>context.projectId),[f.project.id]);
    assert.ok(!JSON.stringify(boot.data.executionContexts).includes('carol-private-folder'));
  }
  const carol=await f.api('/api/bootstrap',{token:f.carol.token});
  assert.deepEqual(carol.data.executionContexts.map((context:{projectId:string})=>context.projectId),[foreign.id]);
  const publicBoot=await f.api('/api/bootstrap',{token:null});assert.equal(publicBoot.status,200);
  assert.deepEqual(publicBoot.data.executionContexts??[],[]);
  assert.ok(!JSON.stringify(publicBoot.data).includes(f.workspace));
});
test('project execution context HTTP is metadata only for an unreachable SSH target and excludes runner and controller recipes',async t=>{
  let modelCalls=0;
  const f=await fixture(t,{completion:async()=>{modelCalls++;return result('must not infer');}});
  const marker=path.join(f.workspace,'execution-context-must-not-run');
  f.config.targets.push({id:'metadata-ssh',nodeId:'strix02',kind:'ssh',workspaceRoot:'/srv/team/workspaces',
    sshHost:'metadata-only-host.invalid',sshPort:1,remoteNode:'/private/runtime/node',remoteRunner:'/private/runner.mjs',
    remoteConfig:'/private/runner-config-secret.json',runnerStateDirectory:'/private/runner-journal',resourceMachineId:'private-physical-id',runnerGeneration:314,
    commands:[
      {id:'check',label:'Verify project',verification:true,argv:[process.execPath,'-e','require("fs").writeFileSync(process.argv[1],"executed")',marker]},
      {id:'inspect',label:'Inspect project',argv:['private-agent-command-value']},
      {id:'internal',label:'private-controller-recipe',controllerOnly:true,argv:['private-controller-argv']},
      {id:'publish-reserved',label:'private-publish-recipe',argv:['private-publish-argv']},
      {id:'rollback-reserved',label:'private-rollback-recipe',argv:['private-rollback-argv']}
    ],deployments:[{id:'canary',label:'Canary release',verify:['check'],steps:['publish-reserved'],rollback:['rollback-reserved'],
      health:{url:'https://private-health.invalid/token-path'}}]});
  f.project.targetId='metadata-ssh';f.project.workspace='repos/platform/feature';f.app.store.put('project',f.project);
  const probe=t.mock.method(f.app.sshInspector,'inspect',()=>{throw new Error('Metadata GET must not initiate SSH');});
  const before={runs:f.app.store.all('run').length,evidence:f.app.store.all('evidence').length,approvals:f.app.store.all('approval').length};
  const response=await f.api(`/api/projects/${f.project.id}/execution-context`,{token:f.viewer.token});assert.equal(response.status,200);
  const context=response.data;assert.equal(context.configured,true);
  assert.equal(context.target.kind,'ssh');assert.equal(context.target.host,'metadata-only-host.invalid');
  assert.equal(context.directory,'/srv/team/workspaces/repos/platform/feature');assert.equal(context.relativeDirectory,'repos/platform/feature');
  assert.equal(context.inspection,undefined,'configured metadata must not invent a successful connection');
  assert.deepEqual(context.commands,[{id:'check',label:'Verify project',verification:true},{id:'inspect',label:'Inspect project',verification:false}]);
  assert.deepEqual(context.deployments,[{id:'canary',label:'Canary release'}]);
  const serialized=JSON.stringify(context);
  for(const privateValue of ['argv','controllerOnly','remoteRunner','remoteConfig','runnerConfig','runnerStateDirectory','runnerGeneration',
    'private-agent-command-value','private-controller','private-publish','private-rollback','private-health','private-physical-id','/private/'])
    assert.ok(!serialized.includes(privateValue),`execution projection exposed ${privateValue}`);
  const bootstrap=await f.api('/api/bootstrap',{token:f.viewer.token});
  assert.deepEqual(bootstrap.data.executionContexts,[context]);
  assert.equal(probe.mock.callCount(),0);assert.equal(modelCalls,0);
  assert.deepEqual({runs:f.app.store.all('run').length,evidence:f.app.store.all('evidence').length,approvals:f.app.store.all('approval').length},before);
  await assert.rejects(stat(marker),{code:'ENOENT'});
});
test('project execution context HTTP does not present escaping or invalid legacy workspace paths as configured',async t=>{
  const f=await fixture(t),endpoint=`/api/projects/${f.project.id}/execution-context`;
  for(const workspace of ['../outside','/etc','nested/../../outside','bad\0folder']){
    f.app.store.put('project',{...f.project,workspace});
    const context=await f.api(endpoint);assert.equal(context.status,200);
    assert.equal(context.data.configured,false);assert.equal(context.data.directory,undefined);
    assert.deepEqual(context.data.commands,[]);assert.deepEqual(context.data.deployments,[]);
  }
  f.app.store.put('project',{...f.project,targetId:'no-longer-configured'});
  const removed=await f.api(endpoint);assert.equal(removed.status,200);
  assert.deepEqual(removed.data,{projectId:f.project.id,configured:false,commands:[],deployments:[]});
});
test('every illustrated manual chapter serves its real packaged image over HTTP without exposing unlisted files', async t => {
  const f = await fixture(t);
  const images = new Set(topics.map(topic => topic.image).filter((value): value is NonNullable<typeof value> => !!value));
  for (const image of images) {
    const extension = image.endsWith('-rc6') ? 'png' : 'webp';
    const filename = `guide-${image}.${extension}`;
    const expected = await readFile(new URL('../web/manual-images/' + filename, import.meta.url));
    await writeFile(path.join(f.app.staticDir, filename), expected);
    const response = await fetch(f.url + '/assets/' + filename);
    assert.equal(response.status, 200, filename);
    assert.equal(response.headers.get('content-type'), 'image/' + extension, filename);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected, filename);
    const head = await fetch(f.url + '/assets/' + filename, { method: 'HEAD' });
    assert.equal(head.status, 200); assert.equal((await head.arrayBuffer()).byteLength, 0);
  }
  await writeFile(path.join(f.app.staticDir, 'guide-private.png'), 'Not an approved public asset');
  assert.equal((await fetch(f.url + '/assets/guide-private.png')).status, 404);
  assert.equal((await fetch(f.url + '/assets/guide-%2e%2e%2fmaster.key.png')).status, 404);
});

test('untrusted member cannot enter mission or native-CLI execution even with a project membership',async t=>{
  const f=await fixture(t),conversation=f.conversation(f.bob.user);
  const mission=await f.api(`/api/conversations/${conversation.id}/messages`,{token:f.bob.token,body:{text:'Build it',routeId:f.routes.planner.id,mode:'mission',permissions:{write:true,commands:true}}});assert.equal(mission.status,403);
  const account=f.app.catalog.addAccount(f.alice.user,'fixture-provider','private',undefined,false);assert.throws(()=>f.app.catalog.resolve(f.bob.user,f.app.store.put<ModelRoute>('model',{...f.routes.planner,id:id('mdl'),accountId:account.id}).id),errorCode('NOT_FOUND'));
  const chat=await f.api(`/api/conversations/${conversation.id}/messages`,{token:f.bob.token,body:{text:'Explain the project',routeId:f.routes.planner.id,mode:'chat'}});assert.equal(chat.status,202);await f.app.orchestrator.idle(chat.data.id);assert.equal(f.app.store.require<Run>('run',chat.data.id).status,'succeeded');
  // Simulate a persisted native account belonging to a user whose role is now member.
  const providerId=id('prv'),accountId=id('acc');f.app.store.put('provider',{id:providerId,ownerId:f.bob.user.id,label:'Legacy Codex',kind:'codex',command:'never-execute-native-fixture',nodeIds:[],resourceGroupIds:[],enabled:true,createdAt:now()});
  f.app.store.put<Account>('account',{id:accountId,ownerId:f.bob.user.id,providerId,label:'Legacy account',shared:false,status:'unknown',hasSecret:false});const native=f.app.store.put<ModelRoute>('model',{...f.routes.planner,id:id('mdl'),providerId,accountId});
  assert.throws(()=>f.app.catalog.addAccount(f.bob.user,providerId,'New native account'),errorCode('TRUSTED_EXECUTION'));
  const nativeRun=f.app.orchestrator.start(f.bob.user,conversation.id,{text:'Read project',routeId:native.id,mode:'chat'});await f.app.orchestrator.idle(nativeRun.id);const nativeState=f.app.store.require<Run>('run',nativeRun.id);assert.equal(nativeState.status,'failed');assert.match(nativeState.error??'',/operatore fidato/);assert.equal(nativeState.budget.callsUsed,0);
  await assert.rejects(f.app.catalog.discover(f.bob.user,accountId,signal()),errorCode('TRUSTED_EXECUTION'));
  await assert.rejects(f.app.catalog.login(f.bob.user,accountId,()=>{},signal()),errorCode('TRUSTED_EXECUTION'));
});

test('a personal Codex subscription answers the conversation HTTP API with no workspace and preserves billing denials', async t => {
  const localRequests: InferenceRequest[] = [];
  const original = 'Original local answer with the agreed lower-bound invariant.';
  const codexAnswer = 'Included plan confirmed with xhigh.';
  const url = 'https://docs.robinhood.com/chain/';
  const coordinatorQueries: string[] = [];
  const technicalUrl = 'https://docs.robinhood.com/chain/connecting/';
  const technicalFact = 'Fresh testnet connection parameters from the technical guide.';
  const observedPages:string[]=[];
  t.mock.method(publicDocumentTransport,'fetch',async input=>{
    const pages:Record<string,string>={'https://opentelemetry.io/docs/':'Fresh OpenTelemetry technical documentation.','https://docs.example.org/':'Fresh coordinator fallback reference.'};
    const text=pages[String(input)];assert.ok(text);observedPages.push(String(input));
    return {url:String(input),response:new Response(text,{headers:{'Content-Type':'text/plain'}})};
  });
  const f = await fixture(t, { webSearch: async (query, _signal, expanded, references) => {
    coordinatorQueries.push(query);
    if (expanded && query.includes('OpenTelemetry')) {
      assert.deepEqual(references,[]);
      return {provider:'Documentation', observedAt:now(),query,
        sources:[await openWebSource('https://opentelemetry.io/docs/',_signal)]};
    }
    if (expanded) {
      assert.ok(references?.some(source => source.url === url));
      return {provider:'Documentation', observedAt:now(), query,
        sources:[{title:'Connection parameters', url:technicalUrl, excerpt:technicalFact, retrieval:'page'}]};
    }
    return {provider:'Documentation', observedAt:now(), query, sources:[{title:'Public reference', url:'https://docs.example.org/', excerpt:'Host lookup result.'}]};
  }, completion: async request => {
    assert.equal(request.connection.id, 'fixture-provider');
    assert.equal(request.model.id, 'planner');
    localRequests.push(request);
    const text = localRequests.length === 1 ? original : 'Local continuation accepted.';
    request.onText(text);
    return result(text);
  } });
  f.config.includedUsageOnly = true;
  f.app.store.put('project', { ...f.project, targetId: undefined, workspace: undefined, verifyRecipeIds: [] });
  const cli = fileURLToPath(new URL('./adapters-cli-fixture.ts', import.meta.url));
  const providerId = id('prv');
  f.app.store.put('provider', {
    id: providerId, ownerId: f.alice.user.id, label: 'Codex', kind: 'codex', command: process.execPath, args: [cli, 'subscription-research-chat'],
    nodeIds: [], resourceGroupIds: [], enabled: true, createdAt: now()
  });
  const account = f.app.catalog.addAccount(f.alice.user, providerId, 'Codex Pro');
  const discovered = await f.app.catalog.discover(f.alice.user, account.id, signal());
  const route = discovered.models.find(model => model.model === 'fixture-model')!;
  assert.equal(discovered.account.codexIncludedUsage?.eligible, true);
  const conversation = f.conversation();
  const endpoint = `/api/conversations/${conversation.id}/messages`;
  const send = async (text: string, routeId: string, reasoningEffort?: string): Promise<Run> => {
    const accepted = await f.api(endpoint, { body: { text, routeId, mode: 'chat', reasoningEffort } });
    assert.equal(accepted.status, 202, JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    const run = f.app.store.require<Run>('run', accepted.data.id);
    assert.equal(run.status, 'succeeded', run.error);
    return run;
  };
  const localRoute = f.routes.planner.id;
  const firstQuestion = 'What invariant should this binary search preserve?';
  await send(firstQuestion, localRoute);
  const prompt = { text: 'Explain a binary search in two sentences.', routeId: route.id, mode: 'chat' };
  assert.equal((await f.api(endpoint, { body: prompt })).data.code, 'INCLUDED_USAGE_ONLY');
  f.config.codexNoReloadProfiles = { [account.id]: createHash('sha256').update('private_email').digest('hex') };
  assert.equal((await f.api(endpoint, { body: { ...prompt, reasoningEffort: 'max' } })).data.code, 'REASONING');
  const run = await send(prompt.text, route.id, 'xhigh');
  assert.equal(run.reasoningEffort, 'xhigh');
  const nativeReport = run.tasks[0].context!;
  assert.equal(nativeReport.contextWindow, route.contextWindow);
  assert(nativeReport.requestTokens! > 0 && nativeReport.requestTokens! <= nativeReport.requestBudgetTokens!);
  assert.equal(localRequests.length, 1, 'Selected Codex must not fall back to HTTP inference.');
  const reply = f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1);
  assert.equal(reply?.text, codexAnswer);
  assert.equal(reply?.routeId, route.id);
  assert.equal(reply?.reasoningEffort, 'xhigh');
  const context = await f.api(`/api/runs/${run.id}/context?includeMessages=true`);
  assert.equal(context.status, 200);
  const [manifest] = context.data as ContextManifest[];
  assert.equal(manifest.routeId, route.id);
  assert.equal(manifest.conversationId, conversation.id);
  const historyContent = (message: {role:string;content:string}) => {
    if (message.role !== 'assistant') return message;
    assert.ok(message.content.startsWith('HISTORICAL ASSISTANT REPORT '));
    const [header, metadata, ...lines] = message.content.split('\n');
    assert.match(header!, /run=run_/u);
    assert.ok(metadata!.startsWith('COORDINATOR RECORDED TURN METADATA '));
    assert.equal(JSON.parse(metadata!.slice('COORDINATOR RECORDED TURN METADATA '.length)).observedToolCount, 0);
    assert.ok(lines.pop()!.startsWith('END HISTORICAL REPORT.'));
    return {role:message.role, content:lines.join('\n')};
  };
  assert.deepEqual(manifest.assembledMessages?.slice(-3).map(historyContent), [
    { role: 'user', content: firstQuestion }, { role: 'assistant', content: original }, { role: 'user', content: prompt.text },
  ]);
  const followup = 'Continue using the invariant and previous explanation.';
  await send(followup, localRoute);
  assert.equal(localRequests.length, 2);
  assert.deepEqual(localRequests[1].messages.slice(-5).map(historyContent), [
    { role: 'user', content: firstQuestion }, { role: 'assistant', content: original },
    { role: 'user', content: prompt.text }, { role: 'assistant', content: codexAnswer }, { role: 'user', content: followup },
  ]);
  const turns = f.app.store.require<Conversation>('conversation', conversation.id).messages;
  assert.deepEqual(turns.filter(message => message.role === 'assistant').map(message => message.routeId), [localRoute, route.id, localRoute]);
  assert.deepEqual(turns.map(message => message.reasoningEffort), [undefined, undefined, 'xhigh', 'xhigh', undefined, undefined]);
  const researched = await send('cera su internet la docs di robinhood - hain', route.id, 'xhigh');
  const wireContext = await f.api(`/api/runs/${researched.id}/context?includeMessages=true`);
  assert.ok(wireContext.data[0]?.assembledMessages.some((message: { content: string }) =>
    message.content.startsWith('WEB SEARCH EXCERPTS') && message.content.includes(url)));
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)?.webResearch?.sources[0]?.url, url);
  assert.equal(researched.webResearch?.provider, 'Codex');
  const nativeObservation=(observedRun:Run)=>f.app.store.require<Evidence>('evidence',observedRun.webResearch!.evidenceId!).details?.nativeWebObservation;
  assert.deepEqual(nativeObservation(researched),{kind:'native-web-search',ownerId:f.alice.user.id,routeId:route.id,accountId:account.id,taskId:researched.tasks[0]!.id,operationObserved:true});
  assert.deepEqual(coordinatorQueries, [], 'An observed native lookup must not trigger a second web index.');
  const observedTurns = async () => (await readFile(path.join(f.app.store.directory,'accounts',account.id,'chat-turns.jsonl'),'utf8')).trim()
    .split('\n').map(line=>JSON.parse(line) as {input:string;webSearch:boolean;model:string});
  const nativeTurns = await observedTurns();
  const publicLookups = nativeTurns.filter(turn=>turn.webSearch);
  assert.equal(publicLookups.length,1);
  assert.equal(publicLookups[0].model,'fixture-model');
  assert.deepEqual(publicLookups[0].input.split('\n').slice(1),['la docs di robinhood - hain']);
  assert(!publicLookups[0].input.includes(original) && !publicLookups[0].input.includes(f.workspace));
  assert.equal(nativeTurns.at(-1)?.webSearch,false);
  assert.ok(nativeTurns.at(-1)?.input.includes(url) && nativeTurns.at(-1)?.input.includes('Chain docs observed by Codex.'));
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)?.routeId, route.id);
  const deep = await send('sfoglia la docs per approfondire al massimo gli aspetti tecnici e riportali qui.', route.id);
  assert.equal(deep.webExpandDocumentation,true);
  assert.equal(deep.webResearch?.provider,'Documentation');
  assert.equal(deep.webResearch?.sources[0]?.excerpt,technicalFact);
  assert.equal(deep.webResearch?.sources[0]?.url,technicalUrl);
  const deepTurns = (await observedTurns()).slice(nativeTurns.length);
  assert.deepEqual(deepTurns.map(turn=>turn.webSearch),[true,false]);
  assert.match(deepTurns[0].input,/Open the relevant technical pages/);
  assert.deepEqual(deepTurns[0].input.split('\n').slice(1),[researched.webQuery]);
  assert(!deepTurns[0].input.includes(original) && !deepTurns[0].input.includes(f.workspace));
  assert.ok(deepTurns[1].input.includes(technicalFact) && deepTurns[1].input.includes(technicalUrl));
  await send('Cerca la documentazione di Node.js', route.id);
  const nativeDeep = await send('Sfoglia la docs per approfondire gli aspetti tecnici.', route.id);
  assert.equal(nativeDeep.webExpandDocumentation,true);
  assert.equal(nativeDeep.webResearch?.provider,'Codex');
  assert.equal(nativeDeep.webResearch?.sources[0]?.url,'https://nodejs.org/api/stream.html');
  assert.equal(nativeDeep.webResearch?.sources[0]?.retrieval,'page');
  assert.match(nativeDeep.webResearch?.summary ?? '',/buffering threshold/);
  const searchOnly = await send('Cerca la documentazione di OpenTelemetry', route.id);
  assert.equal(searchOnly.webResearch?.provider,'Codex');
  assert.deepEqual(searchOnly.webResearch?.sources,[]);
  assert.deepEqual(nativeObservation(searchOnly),{kind:'native-web-search',ownerId:f.alice.user.id,routeId:route.id,accountId:account.id,taskId:searchOnly.tasks[0]!.id,operationObserved:true});
  const readAfterSearch = await send('Sfoglia la docs per approfondire gli aspetti tecnici.', route.id);
  assert.equal(readAfterSearch.webResearch?.provider,'Documentation');
  assert.match(readAfterSearch.webResearch?.sources[0]?.excerpt ?? '',/Fresh OpenTelemetry technical documentation/);
  assert.equal(readAfterSearch.webResearch?.summary,undefined);
  assert.equal(readAfterSearch.webResearch?.sources[0]?.retrieval,'page');
  assert.deepEqual(observedPages,['https://opentelemetry.io/docs/']);
  const fallback = await send('Cerca sul web: public fallback lookup',route.id);
  assert.equal(fallback.webResearch?.provider,'Documentation');
  assert.equal(fallback.webResearch?.sources[0]?.retrieval,'page');
  assert.match(fallback.webResearch?.sources[0]?.excerpt??'',/Fresh coordinator fallback reference/);
  assert.equal(nativeObservation(fallback),undefined);
  const fallbackIndex=f.app.store.all<Evidence>('evidence').find(proof=>proof.runId===fallback.id&&proof.title==='Ricerca sul web')!;
  assert.equal(fallbackIndex.details?.nativeWebObservation,undefined);
  assert.equal((fallbackIndex.details?.webResearch as {sources:{retrieval?:string}[]}).sources[0]?.retrieval,undefined);
  assert.deepEqual(observedPages,['https://opentelemetry.io/docs/','https://docs.example.org/']);
  assert.deepEqual(coordinatorQueries,[researched.webQuery,searchOnly.webQuery,'public fallback lookup']);
  const fallbackTurns = (await observedTurns()).slice(-3);
  assert.deepEqual(fallbackTurns.map(turn=>turn.webSearch),[true,false,false]);
  const mission = await f.api(endpoint, { body: { ...prompt, mode: 'mission', text: 'Implement a file and run the test.' } });
  assert.equal(mission.data.code, 'PROVIDER_ACCESS_POLICY');
  f.app.store.put('project', { ...f.project, verifyRecipeIds:[], deploymentRecipeId:undefined });
  const writing = await f.api(endpoint, { body: {
    text:'Crea una cartella vuota chiamata codex-test.', routeId:route.id, mode:'auto', reasoningEffort:'xhigh', permissions:{write:true}
  } });
  assert.equal(writing.status, 202, JSON.stringify(writing.data));
  await f.app.orchestrator.idle(writing.data.id);
  const written = f.app.store.require<Run>('run', writing.data.id);
  assert.equal(written.status, 'succeeded', written.error);
  assert.equal(written.tasks.find(task => task.role === 'coder')?.routeId, route.id);
  assert.ok((await stat(path.join(f.workspace, 'codex-test'))).isDirectory());
  assert.equal(localRequests.length, 2, 'The same Codex model selected in chat writes through YED1Z.');
  const command = await send('Esegui pwd', route.id, 'xhigh');
  const observed = command.tasks[0]?.actions?.find(action => action.terminal)?.terminal;
  assert.equal(observed?.output?.trim(), f.workspace);
  const last = f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1);
  assert.equal(last?.routeId, route.id);
  assert.equal(last?.actions?.[0]?.terminal?.output?.trim(), f.workspace);
  const other = f.conversation(f.bob.user);
  assert.equal((await f.api(`/api/conversations/${other.id}/messages`, { token:f.bob.token, body:prompt })).status, 404);
});

test('a configured local effort reaches chat and planning in its own wire dialect while workers use low', async t => {
  const requests: InferenceRequest[] = [];
  const f = await fixture(t, { completion: async request => {
    requests.push(request);
    const prompt = request.messages.at(-1)?.content ?? '';
    const answer = prompt.includes('Return JSON only:') ? '{"tasks":[{"id":"read","title":"Inspect","role":"researcher","instruction":"Check the existing artifact.","dependsOn":[]}]}'
      : request.model.id === 'reviewer' ? '{"approved":true,"issues":[],"summary":"Evidence reviewed."}' : 'Fixture answer.';
    request.onText(answer);
    return result(answer);
  } });
  await writeFile(path.join(f.workspace, 'product.ts'), 'export const answer = 42;\n');
  const routeId = f.routes.planner.id;
  const edit = (body: unknown) => f.api(`/api/models/${routeId}`, { method: 'PATCH', body });
  assert.equal((await edit({ supportedReasoningEfforts: ['extra'] })).data.code, 'REASONING');
  const options = await edit({ supportedReasoningEfforts: ['none', 'low'], reasoningEffortFormat: 'template' });
  assert.equal(options.status, 200);
  assert.deepEqual(options.data.supportedReasoningEfforts, ['none', 'low']);
  assert.equal((await f.api(`/api/models/${f.routes.reviewer.id}`, { method: 'PATCH',
    body: { supportedReasoningEfforts: ['low','high'], reasoningEffortFormat: 'chat-completions' } })).status, 200);
  const conversation = f.conversation();
  const endpoint = `/api/conversations/${conversation.id}/messages`;
  const send = async (text: string, reasoningEffort: string, mode: 'chat' | 'mission') => {
    const accepted = await f.api(endpoint, { body: { text, routeId, reasoningEffort, mode } });
    assert.equal(accepted.status, 202, JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    const run = f.app.store.require<Run>('run', accepted.data.id);
    assert.equal(run.status, 'succeeded', run.error);
  };
  assert.equal((await f.api(endpoint, { body: { text: 'Explain binary search.', reasoningEffort: 'low' } })).data.code, 'REASONING');
  assert.equal((await f.api(endpoint, { body: { text: 'Explain binary search.', routeId, reasoningEffort: 'xhigh' } })).data.code, 'REASONING');
  await send('Explain the fast search algorithm.', 'none', 'chat');
  assert.equal(requests[0].model.enableThinking, false);
  assert.equal(requests[0].model.reasoningEffort, undefined);
  assert.equal(requests[0].model.templateReasoningEffort, undefined);
  await send('Analyze the current project artifact and document the verification findings.', 'none', 'mission');
  assert.equal(requests[1].model.templateReasoningEffort, undefined);
  assert.equal(requests[1].model.enableThinking, false);
  assert.ok(requests.length >= 4);
  assert.equal(requests.find(request => request.model.id === 'reviewer')?.model.reasoningEffort, 'low');
  for (const {model} of requests.slice(2)) {
    assert.equal(model.templateReasoningEffort, model.id === 'planner' ? 'low' : undefined);
    assert.equal(model.reasoningEffort, model.id === 'reviewer' ? 'low' : undefined);
  }
  assert.equal((await edit({ supportedReasoningEfforts: null })).status, 200);
  assert.equal((await f.api(endpoint, { body: { text: 'Explain the change in approach.', routeId, reasoningEffort: 'low', mode: 'chat' } })).data.code, 'REASONING');
});
test('explicit model/account switch preserves history when the first account reaches its quota',async t=>{
  const requests:InferenceRequest[]=[];const f=await fixture(t,{completion:async request=>{requests.push(request);const text=`Reply from ${request.model.id}`;request.onText(text);return result(text);}}),conversation=f.conversation();
  const first=await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text:'Start this work',routeId:f.routes.planner.id,mode:'chat'}});assert.equal(first.status,202);await f.app.orchestrator.idle(first.data.id);
  f.app.catalog.quota(f.app.store.require<Account>('account',f.routes.planner.accountId),{state:'limited',source:'provider-headers',observedAt:now(),remainingRequests:0,retryAfterMs:60_000});
  const blocked=await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text:'Continue',routeId:f.routes.planner.id,mode:'chat'}});assert.equal(blocked.status,429);assert.equal(requests.length,1);
  const alternate=f.app.catalog.addAccount(f.alice.user,'fixture-provider','Alternate quota'),route=f.app.store.put<ModelRoute>('model',{...f.routes.coder,id:id('mdl'),accountId:alternate.id});
  const second=await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text:'Continue this work',routeId:route.id,mode:'chat'}});assert.equal(second.status,202);await f.app.orchestrator.idle(second.data.id);
  const stored=f.app.store.require<Conversation>('conversation',conversation.id);assert.equal(stored.messages.length,4);assert.deepEqual(stored.messages.filter(m=>m.role==='assistant').map(m=>m.routeId),[f.routes.planner.id,route.id]);assert.equal(stored.messages.at(-1)?.metrics?.totalTokens,30);assert.ok(requests[1].messages.some(m=>m.content.includes('Reply from planner')));
});
test('SSE replay contains only the authenticated owner and removes the subscription on disconnect',async t=>{
  const f=await fixture(t);f.app.store.emit({ownerId:f.alice.user.id,type:'private.alice',text:'alice-secret-event'});f.app.store.emit({ownerId:f.bob.user.id,type:'private.bob',text:'bob-visible-event'});
  const controller=new AbortController(),response=await fetch(f.url+'/api/events?after=0',{headers:{Authorization:'Bearer '+f.bob.token},signal:controller.signal}),reader=response.body!.getReader();let text='';
  while(!text.includes('bob-visible-event')){const part=await reader.read();assert.equal(part.done,false);text+=new TextDecoder().decode(part.value);}
  assert.ok(!text.includes('alice-secret-event'));await reader.cancel();controller.abort();await eventually(()=>(f.app.streams.get(f.bob.user.id)?.size ?? 0)===0);
});
test('pause cancels a live model call and resuming requires an explicit action',async t=>{
  let calls=0,entered=false;const f=await fixture(t,{completion:async request=>{calls++;entered=true;return await new Promise<InferenceResult>((_resolve,reject)=>request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true}));}}),conversation=f.conversation();
  const run=f.app.orchestrator.start(f.alice.user,conversation.id,{text:'Slow response',routeId:f.routes.planner.id,mode:'chat'});await eventually(()=>entered);f.app.orchestrator.control(f.alice.user,run.id,'pause');await f.app.orchestrator.idle(run.id);assert.equal(f.app.store.require<Run>('run',run.id).status,'paused');await new Promise(resolve=>setTimeout(resolve,30));assert.equal(calls,1);assert.equal(f.app.orchestrator.active.size,0);f.app.orchestrator.control(f.alice.user,run.id,'cancel');assert.equal(f.app.store.require<Run>('run',run.id).status,'cancelled');
});
test('exhausted call budget stops before inference and releases the workspace',async t=>{
  let calls=0;const f=await fixture(t,{completion:async()=>{calls++;return result('should not run');}}),conversation=f.conversation(),run=persistedRun(f.project,conversation,f.routes.planner.id);run.mode='chat';run.status='queued';run.budget.maxModelCalls=1;run.budget.callsUsed=1;f.app.store.put('run',run);f.app.orchestrator.launch(f.alice.user,run);await f.app.orchestrator.idle(run.id);assert.equal(calls,0);assert.equal(f.app.store.require<Run>('run',run.id).status,'failed');assert.match(f.app.store.require<Run>('run',run.id).error??'',/Budget/);assert.equal(f.app.orchestrator.active.size,0);
});
test('planner rejects cyclic, missing and duplicate task dependencies',()=>{
  const task=(id:string,dependsOn:string[])=>({id,title:id,role:'coder',instruction:'Implement bounded task',dependsOn});
  for(const tasks of [[task('a',['b']),task('b',['a'])],[task('a',['missing'])],[task('a',[]),task('a',[])]])assert.throws(()=>parsePlan(JSON.stringify({tasks})),errorCode('PLAN'));
  assert.deepEqual(parsePlan(JSON.stringify({tasks:[task('a',[]),task('b',['a'])]})).map(t=>t.id),['a','b']);
  const tasks = Array.from({length:64},(_,i)=>task('part'+i,[]));
  assert.equal(parsePlan(JSON.stringify({tasks})).length,64);
  assert.throws(()=>parsePlan(JSON.stringify({tasks:[...tasks,task('extra',[])]})),errorCode('PLAN'));
});

test('rewriting a request replaces the visible suffix and retains the original activity', async t => {
  const prompts: string[] = [];
  const f = await fixture(t, { completion: async request => {
    prompts.push(JSON.stringify(request.messages));
    request.onText('Risposta verificata');
    return result('Risposta verificata');
  } });
  const { id } = f.conversation();
  const base = `/api/conversations/${id}`;
  const attachment = f.app.knowledge.addArtifact(f.alice.user, f.project.id, 'reference.txt', 'Riferimento indipendente');
  const turn = async (text: string, attachmentIds?: string[]) => {
    const response = await f.api(base + '/messages', {body:{text,mode:'chat',routeId:f.routes.planner.id,attachmentIds}});
    assert.equal(response.status, 202);
    await f.app.orchestrator.idle(response.data.id);
    return response.data as Run;
  };
  await turn('Mantieni il prefisso 4821.');
  const original = await turn('Domanda da sostituire 6852.', [attachment.id]);
  const before = f.app.store.require<Conversation>('conversation', id);
  const stale = {text:'Richiesta aggiornata 8739.',mode:'chat',messageId:original.sourceMessageId,expectedHistoryRevision:0,expectedLastMessageId:before.messages.at(-1)!.id};
  await turn('Seguito da rimuovere 2643.');
  const current = f.app.store.require<Conversation>('conversation', id);
  const wrongRevision = await f.api(base + '/rewrite', {body:stale});
  assert.equal(wrongRevision.status, 409);
  assert.equal(wrongRevision.data.code, 'CONVERSATION_CHANGED');
  const body = {...stale,expectedLastMessageId:current.messages.at(-1)!.id};
  assert.equal((await f.api(base + '/rewrite', {body,token:f.bob.token})).status, 404);
  const invalidModel = await f.api(base + '/rewrite', {body:{...body,routeId:'invalid-model'}});
  assert.equal(invalidModel.status, 404);
  assert.deepEqual(f.app.store.require<Conversation>('conversation', id).messages, current.messages);
  const response = await f.api(base + '/rewrite', {body});
  assert.equal(response.status, 202, JSON.stringify(response.data));
  await f.app.orchestrator.idle(response.data.id);
  const updated = f.app.store.require<Conversation>('conversation', id);
  assert.equal(updated.historyRevision, 1);
  assert.deepEqual(updated.messages.slice(0, 2), current.messages.slice(0, 2));
  assert.equal(updated.messages[2]?.text, body.text);
  assert.deepEqual(updated.messages[2]?.attachmentIds, [attachment.id]);
  assert.equal(updated.messages.length, 4);
  assert.match(prompts.at(-1)!, /Mantieni il prefisso 4821/u);
  assert.match(prompts.at(-1)!, /Richiesta aggiornata 8739/u);
  // Attachment identifiers can also contain these digits inside a hex string.
  assert.doesNotMatch(prompts.at(-1)!, /\b(?:6852|2643)\b/u);
  assert.equal(f.app.store.require<Run>('run', original.id).goal, original.goal);
  const archive = f.app.store.all<{id:string; messages:Conversation['messages']}>('conversation-rewrite');
  assert.deepEqual(archive[0]?.messages, current.messages.slice(2));
  assert.equal((await f.api(base + '/rewrite', {body})).status, 409, 'Retry cannot replace an already rewritten transcript.');
  assert.equal((await f.api(base, {method:'DELETE'})).status, 200);
  assert.equal(f.app.store.all('conversation-rewrite').length, 0);
  assert.ok(f.app.store.get('run', original.id), 'Deleting the chat keeps the dossier.');
});

test('rewriting validates replacement files before removing history and accepts an empty list', async t => {
  const prompts: string[] = [];
  const f = await fixture(t,{completion:async request => {
    prompts.push(JSON.stringify(request.messages));
    return result('Risposta verificata');
  }});
  const chat = f.conversation(), sibling = f.conversation(), base = `/api/conversations/${chat.id}`;
  const upload = (name:string, conversationId:string) => f.app.knowledge.addArtifact(f.alice.user,f.project.id,name,
    'Testo di un’altra chat','attachment',undefined,{attachmentScope:'chat',conversationId});
  const old = f.app.knowledge.addArtifact(f.alice.user,f.project.id,'Verbale.md','Piano di riferimento RIMOSSO-95831');
  const siblingFile = upload('Privato.md',sibling.id);
  const images = ['one','two'].map(name=>f.app.knowledge.addBinaryArtifact(f.alice.user,f.project.id,name+'.png',
    {mime:'image/png',bytes:Buffer.alloc(3*1024*1024,name)}));
  const text = 'Riassumi il piano di riferimento.';
  const first = await f.api(base+'/messages',{body:{text,mode:'chat',routeId:f.routes.planner.id,attachmentIds:[old.id]}});
  assert.equal(first.status,202);
  await f.app.orchestrator.idle(first.data.id);
  const history=()=>f.app.store.require<Conversation>('conversation',chat.id);
  const before=history();
  assert.match(prompts.at(-1)!,/RIMOSSO-95831/);
  const rewrite=(attachmentIds:string[])=>f.api(base+'/rewrite',{body:{
    text,mode:'chat',routeId:f.routes.planner.id,messageId:first.data.sourceMessageId,expectedHistoryRevision:0,
    expectedLastMessageId:before.messages.at(-1)!.id,attachmentIds
  }});
  assert.equal((await rewrite([siblingFile.id])).data.code,'ATTACHMENT_SCOPE');
  assert.equal((await rewrite(images.map(f=>f.id))).data.code,'ATTACHMENT_IMAGE_SIZE');
  assert.deepEqual(history().messages,before.messages);
  assert.equal(f.app.store.all('conversation-rewrite').length,0);
  const edited=await rewrite([]);
  assert.equal(edited.status,202,JSON.stringify(edited.data));
  await f.app.orchestrator.idle(edited.data.id);
  assert.equal(history().historyRevision,1);
  assert.deepEqual(history().messages[0]?.attachmentIds ?? [],[]);
  assert.doesNotMatch(prompts.at(-1)!,/RIMOSSO-95831/);
  assert.equal(f.app.knowledge.artifact(f.alice.user,old.id).artifact.id,old.id);
});

for (const status of ['cancelled','interrupted'] as const) test(status+' chat with uncertain effects can accept an edited copy and later edits without losing the receipt', async t=>{
  const f=await fixture(t,{completion:async()=>result('Risposta senza strumenti')});
  const chat=f.conversation(), base='/api/conversations/'+chat.id;
  const first=await f.api(base+'/messages',{body:{mode:'chat',text:'Spiegami la procedura di verifica.'}});
  assert.equal(first.status,202);
  await f.app.orchestrator.idle(first.data.id);
  const original=()=>f.app.store.require<Run>('run',first.data.id);
  const history=()=>f.app.store.require<Conversation>('conversation',chat.id);
  const run=original();
  run.status=status;
  run.operations=[{id:'uncertain-command',taskId:run.tasks[0]!.id,state:'uncertain',kind:'command',label:'run_command',digest:'command',startedAt:now()}];
  f.app.store.put('run',run);
  const before=history();
  const replacement={messageId:run.sourceMessageId,expectedHistoryRevision:0,expectedLastMessageId:before.messages.at(-1)!.id,
    text:'Spiegami i controlli manuali.',mode:'chat'};
  const copy={...replacement,asCopy:true};
  assert.equal((await f.api(base+'/rewrite',{body:replacement})).data.code,'EDIT_PRESERVE_HISTORY');
  assert.equal((await f.api(base+'/rewrite',{body:copy})).status,400);
  assert.equal((await f.api(base+'/messages',{body:{...copy,expectedHistoryRevision:2}})).data.code,'CONVERSATION_CHANGED');
  assert.deepEqual(history().messages,before.messages);
  const sent=await f.api(base+'/messages',{body:copy});
  assert.equal(sent.status,202,JSON.stringify(sent.data));
  await f.app.orchestrator.idle(sent.data.id);
  assert.notEqual(sent.data.id,run.id);
  assert.equal(original().status,'cancelled');
  assert.deepEqual(original().operations,run.operations);
  assert.equal(f.app.store.all('conversation-rewrite').length,0);
  assert.deepEqual(history().messages.slice(0,before.messages.length),before.messages);
  assert.equal((await f.api(base+'/messages',{body:copy})).data.code,'CONVERSATION_CHANGED');
  const next=await f.api(base+'/rewrite',{body:{...replacement,messageId:sent.data.sourceMessageId,
    expectedLastMessageId:history().messages.at(-1)!.id,text:'Riassumi le verifiche importanti.'}});
  assert.equal(next.status,202,JSON.stringify(next.data));
  await f.app.orchestrator.idle(next.data.id);
  assert.deepEqual(history().messages.slice(0,before.messages.length),before.messages);
  assert.deepEqual(original().operations,run.operations);
  assert.equal((await f.api(base,{method:'DELETE'})).status,409);
});

test('a rewrite leaves the transcript untouched while an activity is in progress', async t => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const f = await fixture(t, { completion: async () => { await gate; return result('Completata'); } });
  const conversation = f.conversation(), base = `/api/conversations/${conversation.id}`;
  try {
    const started = await f.api(base + '/messages', {body:{text:'Richiesta in corso',mode:'chat'}});
    assert.equal(started.status, 202);
    const original = f.app.store.require<Conversation>('conversation', conversation.id);
    const rejected = await f.api(base + '/rewrite', {body:{
      text:'Nuovo messaggio', mode:'chat', messageId:original.messages[0]!.id,
      expectedLastMessageId:original.messages.at(-1)!.id, expectedHistoryRevision:0
    }});
    assert.equal(rejected.status, 409);
    assert.equal(rejected.data.code, 'ACTIVE_RUN');
    const copy=await f.api(base+'/messages',{body:{asCopy:true,text:'Nuovo messaggio',mode:'chat',messageId:original.messages[0]!.id,
      expectedLastMessageId:original.messages.at(-1)!.id,expectedHistoryRevision:0}});
    assert.equal(copy.data.code,'ACTIVE_RUN');
    assert.equal(f.app.store.all('conversation-rewrite').length, 0);
    assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).messages[0]?.text, 'Richiesta in corso');
  } finally { release(); }
});

test('a delivery lookup used as a replacement only sees deliveries before the edit', async t => {
  const f = await fixture(t);
  const base = `/api/conversations/${f.conversation().id}`;
  const original = await f.api(base + '/messages', {body:{text:'Ciao'}});
  assert.equal(original.status, 202);
  const attachment = f.app.knowledge.addArtifact(f.alice.user, f.project.id, 'old-delivery.txt', 'Consegna della versione precedente.');
  const messageId = original.data.sourceMessageId;
  const delivered = await f.api(base + '/deliveries', {body:{messageId,attachmentIds:[attachment.id]}});
  assert.equal(delivered.status, 201);
  const rewritten = await f.api(base + '/rewrite', {body:{
    text:'Dammi tutti i file', messageId, expectedLastMessageId:delivered.data.id, expectedHistoryRevision:0
  }});
  assert.equal(rewritten.status, 202);
  assert.match(rewritten.data.summary, /Nessun documento consegnato/u);
  assert.equal((await f.api(base + '/deliveries')).data.files.length, 0);
});

test('a VS Code request writes from the verified open root independently of its saved project folder', async t => {
  let destination = '';
  const f = await fixture(t, { completion: async request => {
    const role = request.messages.find(message => message.role === 'system')?.content?.match(/Your role: ([a-z]+)/)?.[1];
    if (role === 'primary') return result(JSON.stringify({tasks:[{id:'directory',title:'Create test',role:'coder',instruction:'Create the requested test directory.',dependsOn:[]}]}));
    if (role === 'coder' && !request.messages.some(message => message.role === 'tool')) {
      const command=request.tools?.find(tool=>tool.name==='run_command');
      assert.ok(command,'The attested Linux runner offers explicit controlled process proposals.');
      assert.deepEqual(command.parameters.required,['executable','args']);
      assert.equal((command.parameters.properties as Record<string,unknown>).recipeId,undefined,'Saved project recipes do not apply to the open root.');
      return {...result(''), toolCalls:[
        {id:'private',name:'read_file',arguments:JSON.stringify({path:'.local/share/fixture'})},
        {id:'mkdir',name:'create_directory',arguments:JSON.stringify({path:destination})}
      ], finishReason:'tool_calls'};
    }
    if (role === 'coder') {
      const read = request.messages.find(message => message.role === 'tool' && message.toolCallId === 'private');
      assert.match(String(read?.content), /private editor or gateway data/u);
      return result('Created test.');
    }
    return result(JSON.stringify({approved:true,issues:[],summary:'Test directory created.',methodCandidate:null}));
  } });
  f.project.workspace = 'configured-project';
  f.app.store.put('project', f.project);
  destination = path.join(f.workspace, 'test');
  await mkdir(path.join(f.workspace,f.project.workspace));
  await mkdir(path.join(f.workspace,'.local/share'),{recursive:true});
  await writeFile(path.join(f.workspace,'.local/share/fixture'),'private fixture data');
  // The root may be a home directory with weights or other large files alongside the work.
  const weight = path.join(f.workspace,'large-model.gguf');
  await writeFile(weight,'');
  await truncate(weight, 600 * 1024 * 1024);
  const { id } = f.conversation();
  const body = {text:'Ciao, mi fai una folder test qui?',mode:'auto',routeId:f.routes.planner.id,maxIterations:1,useSelectedWorkspaceModel:true,
    editorScope:{path:f.workspace,machineIdentity:await machineFingerprint()}};
  const issued=await f.api('/api/conversations/'+id+'/full-access',{body:{
    confirm:true,durationMinutes:60,expectedWorkspace:conversationDestination(f.project)
  }});
  assert.equal(issued.status,200,JSON.stringify(issued.data));
  const wrongFolder=await f.api('/api/conversations/'+id+'/messages',{body:{
    ...body,permissions:{write:true,commands:true},fullAccessGrantId:issued.data.grant.id
  }});
  assert.equal(wrongFolder.status,409,JSON.stringify(wrongFolder.data));
  assert.equal(wrongFolder.data.code,'WORKSPACE_CHANGED');
  await assert.rejects(stat(destination),{code:'ENOENT'});
  const response = await f.api(`/api/conversations/${id}/messages`, {body});
  assert.equal(response.status, 202, JSON.stringify(response.data));
  const runId = response.data.id;
  const pending = () => f.app.store.all<Approval>('approval').find(approval => approval.runId === runId && approval.status === 'pending');
  await eventually(() => Boolean(pending()));
  await assert.rejects(stat(destination), {code:'ENOENT'});
  f.app.orchestrator.decide(f.alice.user, pending()!.id, true);
  await f.app.orchestrator.idle(runId);
  const run = f.app.store.require<Run>('run', runId);
  assert.equal(run.status, 'succeeded', run.error);
  assert.equal(run.tasks.find(task => task.role === 'coder')?.routeId, f.routes.planner.id);
  assert.equal(run.spec?.workspace, '.');
  assert.equal(run.spec?.editorWorkspace?.windowRoot, true);
  assert.deepEqual(run.spec?.verifyRecipeIds, []);
  assert.equal(run.verification?.artifactDigest, undefined);
  assert.equal((await stat(destination)).isDirectory(), true);
  assert.equal(f.app.store.require<Project>('project',f.project.id).workspace,'configured-project');
  await assert.rejects(stat(path.join(f.workspace,'configured-project/test')), {code:'ENOENT'});
});

test('trash uses the verified workspace on its runner and records a recoverable move without inference', async t => {
  let modelCalls = 0;
  const f = await fixture(t,{completion:async()=>{modelCalls++;throw new Error('Trash must not call a model.');}});
  const actual = path.join(f.workspace,'working-editor'), saved = path.join(f.workspace,'registered');
  await mkdir(path.join(actual,'test'),{recursive:true});
  await mkdir(path.join(saved,'test'),{recursive:true});
  await writeFile(path.join(actual,'test','only-here.txt'),'verified bytes');
  f.project.workspace = 'registered';
  f.app.store.put('project',f.project);
  const conversation = f.conversation();
  const endpoint = `/api/conversations/${conversation.id}/messages`;
  const editorScope = {path:actual,machineIdentity:await machineFingerprint()};
  const base = {routeId:f.routes.planner.id,editorScope,permissions:{write:true}};
  const outside = await f.api(endpoint,{body:{...base,text:`Elimina la cartella \`${saved}/test\``}});
  assert.equal(outside.status,403);
  assert.equal(outside.data.code,'WORKSPACE_PATH');
  const started = await f.api(endpoint,{body:{...base,text:`Elimina la cartella \`${actual}/test\``}});
  assert.equal(started.status,202,JSON.stringify(started.data));
  const pending = () => f.app.store.all<Approval>('approval').find(approval => approval.runId === started.data.id && approval.status === 'pending');
  await eventually(()=>Boolean(pending()));
  assert.equal(pending()!.detail,`Destinazione fixture-target\n${actual}/test`);
  assert.equal((await stat(path.join(actual,'test'))).isDirectory(),true);
  f.app.orchestrator.decide(f.alice.user,pending()!.id,true);
  await f.app.orchestrator.idle(started.data.id);
  const run = f.app.store.require<Run>('run',started.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.spec?.targetId,'fixture-target');
  assert.equal(run.spec?.workspace,'working-editor');
  assert.equal(run.spec?.editorWorkspace?.path,actual);
  assert.equal(run.operations?.[0]?.state,'succeeded');
  await assert.rejects(stat(path.join(actual,'test')),{code:'ENOENT'});
  assert.equal((await stat(path.join(saved,'test'))).isDirectory(),true);
  const operationId = run.operations![0]!.id;
  assert.equal(await readFile(path.join(actual,'.yed1z-trash',operationId,'test/only-here.txt'),'utf8'),'verified bytes');
  const reply = f.app.store.require<Conversation>('conversation',conversation.id).messages.at(-1);
  assert.equal(reply?.source,'service');
  assert.equal(reply?.text,`Spostato nel cestino su fixture-target: ${actual}/test`);
  assert.equal(modelCalls,0);
});

test('an operator uses the linked editor project over HTTP with a private runner key and a fresh write approval', {timeout:15_000}, async t => {
  const f = await fixture(t,{completion:async request=>{
    if (request.messages.some(message=>message.content?.includes('YED1Z handled the requested workspace terminal step'))) return result('Cartella confermata.');
    const role=request.messages.find(message=>message.role==='system')?.content?.match(/Your role: ([a-z]+)/)?.[1];
    if(role==='primary') return result(JSON.stringify({tasks:[{id:'directory',title:'Create test',role:'coder',instruction:'Create the requested test directory.',dependsOn:[]}]}));
    if(role==='coder' && !request.messages.some(message=>message.role==='tool')) {
      assert.equal(request.tools?.some(tool=>tool.name==='run_command'),false);
      return {...result(''),toolCalls:[
        {id:'protected',name:'read_file',arguments:JSON.stringify({path:'.ssh/private'})},
        {id:'mkdir',name:'create_directory',arguments:JSON.stringify({path:'test'})},
      ],finishReason:'tool_calls'};
    }
    if(role==='coder') {
      assert.match(String(request.messages.find(message=>message.toolCallId==='protected')?.content),/private editor or gateway data/u);
      return result('Created test.');
    }
    return result(JSON.stringify({approved:true,issues:[],summary:'Directory created.',methodCandidate:null}));
  }});
  const operator=f.app.store.createUser('Operator','operator');
  f.app.catalog.seed(operator.user);
  const model=f.app.catalog.models(operator.user).find(route=>route.model==='planner')!;
  const pc=path.join(f.root,'editor-pc');
  await mkdir(pc);await mkdir(path.join(pc,'.ssh'));await writeFile(path.join(pc,'.ssh/private'),'must never cross the channel');
  const key='a'.repeat(64), session='b'.repeat(32);
  const mount:EditorMount={...await selectedDirectory(pc),host:'Editor fixture',platform:'linux',
    device:'c'.repeat(64),keyDigest:createHash('sha256').update(key).digest('hex')};
  const api=(endpoint:string,body?:unknown)=>f.api(endpoint,{token:operator.token,body});
  const projectInput={name:'PC workspace',routes:{primary:model.id},editorMount:mount};
  const created=await api('/api/projects',projectInput);
  assert.equal(created.status,201,JSON.stringify(created.data));
  const project=created.data as Project;
  assert.deepEqual(project.editorFolder,{path:pc,host:mount.host});
  assert.equal(project.targetId,undefined);
  assert.equal((await api('/api/projects',projectInput)).data.id,project.id,'retries return the original project');
  const overlap=await api('/api/projects',{...projectInput,editorMount:{...mount,keyDigest:'d'.repeat(64)}});
  assert.equal(overlap.data.code,'EDITOR_FOLDER_IN_USE');
  const base='/api/editor-workspaces/'+project.id;
  const auth={key,session};
  assert.equal((await f.api(base+'/poll',{body:{...auth,wait:false}})).status,403);
  assert.equal((await api(base+'/poll',{...auth,key:'e'.repeat(64),wait:false})).status,403);
  assert.equal((await api(base+'/poll',{...auth,wait:false})).status,200);
  const {data:conversation}=await api('/api/conversations',{projectId:project.id});
  const messages='/api/conversations/'+conversation.id+'/messages';
  const body={text:'Ciao, mi fai una folder test qui?',mode:'auto',routeId:model.id,maxIterations:1,useSelectedWorkspaceModel:true};
  assert.equal((await api(messages,body)).data.code,'EDITOR_OFFLINE');
  assert.equal((await api(messages,{...body,editorScope:{sessionId:session}})).data.code,'EDITOR_ACCESS');
  const started=await api(messages,{...body,editorScope:{sessionId:session,key}});
  assert.equal(started.status,202,JSON.stringify(started.data));
  assert.doesNotMatch(JSON.stringify(started.data),new RegExp(key));
  const take=async()=> {
    const response=await api(base+'/poll',auth);
    assert.equal(response.status,200,JSON.stringify(response.data));
    return response.data.job as EditorJob;
  };
  const apply=async(job:EditorJob)=>{
    const value=await executeEditorJob(mount,project.id,job,AbortSignal.timeout(3000),async()=>{
      const confirmed=await api(base+'/confirm',{...auth,jobId:job.id});
      assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
    });
    const receipt=await api(base+'/complete',{...auth,jobId:job.id,value});
    assert.equal(receipt.status,200,JSON.stringify(receipt.data));
  };
  const prepared=await take();
  assert.equal(prepared.operation.kind,'create-directory');
  assert.equal(prepared.approvalDigest,undefined);
  assert.equal((await api(base+'/confirm',{...auth,jobId:prepared.id})).status,409);
  await apply(prepared);
  const pending=()=>f.app.store.all<Approval>('approval').find(approval=>approval.runId===started.data.id && approval.status==='pending');
  await eventually(()=>Boolean(pending()));
  await assert.rejects(stat(path.join(pc,'test')),{code:'ENOENT'});
  f.app.orchestrator.decide(operator.user,pending()!.id,true);
  const approved=await take();
  assert.ok(approved.approvalDigest);
  await apply(approved);
  let verifiedPaths=0;
  for (let attempt=0;attempt<200 && f.app.orchestrator.active.has(started.data.id);attempt++) {
    const response=await api(base+'/poll',{...auth,wait:false});
    assert.equal(response.status,200,JSON.stringify(response.data));
    if (response.data.job) {
      assert.equal(response.data.job.operation.kind,'inspect-workbench-entry');
      await apply(response.data.job);
      verifiedPaths++;
    } else await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.ok(verifiedPaths>0);
  assert.equal(f.app.orchestrator.active.has(started.data.id),false);
  await f.app.orchestrator.idle(started.data.id);
  const run=f.app.store.require<Run>('run',started.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal((await stat(path.join(pc,'test'))).isDirectory(),true);
  await assert.rejects(stat(path.join(f.workspace,'test')),{code:'ENOENT'});
  const command = {text:'Esegui pwd', mode:'auto', routeId:model.id};
  assert.equal((await api(messages,command)).data.code,'EDITOR_OFFLINE');
  const inspected = await api(messages,{...command,editorScope:{sessionId:session,key}});
  assert.equal(inspected.status,202,JSON.stringify(inspected.data));
  const job = await take();
  assert.deepEqual(job.operation,{kind:'inspect-terminal',inspection:'directory'});
  assert.equal(job.approvalDigest,undefined);
  await apply(job);
  await f.app.orchestrator.idle(inspected.data.id);
  const inspectionRun = f.app.store.require<Run>('run',inspected.data.id);
  assert.equal(inspectionRun.status,'succeeded',inspectionRun.error);
  assert.equal(inspectionRun.tasks[0]?.actions?.[0]?.terminal?.cwd,pc);
  assert.equal((await api(messages,{...command,text:'Esegui npm test',editorScope:{sessionId:session,key}})).data.code,'TERMINAL_COMMAND_UNAVAILABLE');
  const trash = {text:'Elimina la cartella test',editorScope:{sessionId:session,key,path:pc,directoryIdentity:mount.directoryIdentity}};
  const mismatched = await api(messages,{...trash,editorScope:{...trash.editorScope,path:f.workspace}});
  assert.equal(mismatched.status,409);
  assert.equal(mismatched.data.code,'WORKSPACE_CHANGED');
  const moved = await api(messages,trash);
  assert.equal(moved.status,202,JSON.stringify(moved.data));
  const inspectEntry = await take();
  assert.deepEqual(inspectEntry.operation,{kind:'inspect-workbench-entry',path:'test'});
  await apply(inspectEntry);
  const prepareTrash = await take();
  assert.equal(prepareTrash.operation.kind,'trash-workbench-entry');
  assert.equal(prepareTrash.approvalDigest,undefined);
  await apply(prepareTrash);
  const trashApproval = () => f.app.store.all<Approval>('approval').find(approval => approval.runId === moved.data.id && approval.status === 'pending');
  await eventually(()=>Boolean(trashApproval()));
  assert.equal((await stat(path.join(pc,'test'))).isDirectory(),true);
  f.app.orchestrator.decide(operator.user,trashApproval()!.id,true);
  const approveTrash = await take();
  assert.ok(approveTrash.approvalDigest);
  await apply(approveTrash);
  await f.app.orchestrator.idle(moved.data.id);
  const trashRun = f.app.store.require<Run>('run',moved.data.id);
  assert.equal(trashRun.status,'succeeded',trashRun.error);
  await assert.rejects(stat(path.join(pc,'test')),{code:'ENOENT'});
  assert.equal((await stat(path.join(pc,'.yed1z-trash',trashRun.operations![0]!.id,'test'))).isDirectory(),true);
  assert.equal((await api(base+'/disconnect',auth)).status,200);
  assert.equal((await api(messages,{...body,editorScope:{sessionId:session,key}})).data.code,'EDITOR_OFFLINE');
});

test('Windows editor offers native PowerShell with the current folder to structured and text-only models',async t=>{
  const calls:InferenceRequest[]=[];
  const example='\x60\x60\x60powershell\ngit --version\n\x60\x60\x60';
  let answer=example;
  const f=await fixture(t,{completion:async request=>{
    calls.push(request);
    return result(request.model.id==='chat-only'?JSON.stringify({answer:'Osservato.'}):answer);
  }});
  const key='a'.repeat(64),session='b'.repeat(32),nativeShell='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const mount:EditorMount={path:'C:\\Users',deviceRoot:true,directoryIdentity:'d'.repeat(64),host:'DESKTOP-WORK',platform:'win32',device:'c'.repeat(64),keyDigest:createHash('sha256').update(key).digest('hex')};
  const created=await f.api('/api/projects',{body:{name:'Computer',editorMount:mount,routes:{primary:f.routes.coder.id}}});
  assert.equal(created.status,201,JSON.stringify(created.data));
  const projectId=created.data.id;
  const auth={key,session,nativeShell,commandSandbox:null,wait:false};
  const transport='/api/editor-workspaces/'+projectId;
  assert.equal((await f.api(transport+'/poll',{body:auth})).status,200);
  const proof={key,sessionId:session,path:mount.path,directoryIdentity:mount.directoryIdentity};
  const folder={path:'C:\\Users\\Tester\\Source\\Repos',workspace:'Tester/Source/Repos',directoryIdentity:'e'.repeat(64),rootIdentity:mount.directoryIdentity};
  const chat=await f.api('/api/conversations/editor',{body:{projectId,proof,folder}});
  assert.equal(chat.status,201,JSON.stringify(chat.data));
  const endpoint='/api/conversations/'+chat.data.id+'/messages';
  const send=async(text:string,routeId=f.routes.coder.id)=>{
    const response=await f.api(endpoint,{body:{text,mode:'chat',routeId,editorScope:proof}});
    assert.equal(response.status,202,JSON.stringify(response.data));
    await f.app.orchestrator.idle(response.data.id);
    const run=f.app.store.require<Run>('run',response.data.id);
    assert.equal(run.status,'succeeded',run.error);
    return run.tasks[0]?.output;
  };
  const inventory=await send('Quali strumenti hai?');
  assert.match(inventory!,/run_command.*Windows.*PowerShell/);
  assert.equal(calls.length,0);
  await send('Se provo a usare comandi Windows, cosa mi consigli?');
  assert.equal(calls.length,1);
  const request=calls[0],system=request.messages.find(m=>m.role==='system')!.content;
  assert.ok(system.includes(JSON.stringify(folder.path)));
  assert.match(system,/Windows/);
  assert.match(system,/DESKTOP-WORK/);
  assert.doesNotMatch(system,/verified runner sandbox|bwrap/);
  assert.match(request.tools!.find(t=>t.name==='run_command')!.description!,/NoProfile/);
  await send('Esegui git --version');
  assert.equal(calls.length,3,'A literal command echo can be repaired only once.');
  assert.match(calls.at(-1)!.messages.at(-1)!.content,/did not execute/);
  answer='Non posso procedere.';
  await send('Esegui git --version');
  assert.equal(calls.length,4,'Refusals are final.');
  assert.equal(f.app.store.all<Approval>('approval').length,0,'Code snippets cannot create proposals.');
  const chatOnly=f.app.store.put<ModelRoute>('model',{...f.routes.planner,id:'chat-only',model:'chat-only',capabilities:['chat']});
  await send('Esegui git --version',chatOnly.id);
  assert.deepEqual(calls.at(-1)?.tools,[]);
  assert.match(calls.at(-1)!.messages.at(-1)!.content,/run_command.*NoProfile/s);
  assert.equal((await f.api(transport+'/poll',{body:{...auth,nativeShell:null}})).status,200);
  assert.equal((await f.api(endpoint,{body:{text:'Esegui git --version',mode:'chat',routeId:f.routes.coder.id,editorScope:proof}})).data.code,'TERMINAL_COMMAND_UNAVAILABLE');
});

test('HTTP editor chat attests every connected turn and shares the action registry, approval and workspace lease', {timeout:15_000}, async t => {
  const calls:InferenceRequest[]=[];
  let destination:string|undefined;
  const f=await fixture(t,{completion:async request=>{
    calls.push(request);
    if(destination && !request.messages.some(message=>message.role==='tool')) return {...result(''),toolCalls:[{
      id:'editor-write',name:'write_file',arguments:JSON.stringify({path:destination,content:'Approved editor bytes.\n'})
    }],finishReason:'tool_calls'};
    return result('Risultato osservato.');
  }});
  const pc=path.join(f.root,'conversation-pc');await mkdir(pc);
  const key='a'.repeat(64),session='b'.repeat(32),auth={key,session};
  const mount:EditorMount={...await selectedDirectory(pc),host:'Conversation PC',platform:'linux',
    device:'c'.repeat(64),keyDigest:createHash('sha256').update(key).digest('hex')};
  const created=await f.api('/api/projects',{body:{name:'Conversation PC',routes:{primary:f.routes.coder.id},editorMount:mount}});
  assert.equal(created.status,201,JSON.stringify(created.data));
  const project=created.data as Project,base='/api/editor-workspaces/'+project.id;
  const conversation=(await f.api('/api/conversations',{body:{projectId:project.id}})).data as Conversation;
  const endpoint='/api/conversations/'+conversation.id+'/messages';
  const editorScope={key,sessionId:session,path:pc,directoryIdentity:mount.directoryIdentity};
  const body={text:'Procediamo con calma.',mode:'chat',routeId:f.routes.coder.id,editorScope};
  assert.equal((await f.api(base+'/poll',{body:{...auth,wait:false}})).status,200);
  const ordinary=await f.api(endpoint,{body});
  assert.equal(ordinary.status,202,JSON.stringify(ordinary.data));
  await f.app.orchestrator.idle(ordinary.data.id);
  const observed=f.app.store.require<Run>('run',ordinary.data.id);
  assert.equal(observed.status,'succeeded',observed.error);
  assert.equal(observed.spec?.workspaceActions,true);
  assert.equal(observed.spec?.editorWorkspace?.path,pc);
  assert.equal(observed.spec?.editorWorkspace?.sessionId,session);
  assert.ok(observed.spec?.resource);
  const inventory=calls[0].tools?.map(tool=>tool.name).sort();
  for(const name of ['list_files','read_file','search_files','write_file','apply_patch','create_directory'])
    assert.ok(inventory?.includes(name),name);
  assert.equal(inventory?.includes('run_command'),false,'The editor has no registered arbitrary command executor.');
  assert.equal((await f.api(endpoint,{body:{...body,editorScope:{...editorScope,key:'d'.repeat(64)}}})).data.code,'EDITOR_ACCESS');
  assert.equal((await f.api(endpoint,{body:{...body,editorScope:{...editorScope,directoryIdentity:'d'.repeat(64)}}})).data.code,'WORKSPACE_CHANGED');
  const login=await f.api('/api/login',{token:null,body:{token:f.alice.token},headers:{Origin:f.url}});
  const browser={token:null,headers:{Cookie:login.response.headers.get('set-cookie')!.split(';')[0],Origin:f.url}};
  const spoofed=await f.api(endpoint,{...browser,body:{...body,expectedWorkspace:conversationDestination(project,conversation)}});
  assert.equal(spoofed.status,403,JSON.stringify(spoofed.data));
  assert.equal(spoofed.data.code,'EDITOR_ACCESS');
  const offline=await f.api(endpoint,{...browser,body:{...body,editorScope:undefined,expectedWorkspace:conversationDestination(project,conversation)}});
  assert.equal(offline.status,202,JSON.stringify(offline.data));
  await f.app.orchestrator.idle(offline.data.id);
  assert.equal(f.app.store.require<Run>('run',offline.data.id).spec?.workspaceActions,undefined);
  assert.equal(calls.at(-1)?.tools?.some(tool=>tool.name==='write_file'),false);

  destination='approved.txt';
  const write=await f.api(endpoint,{body:{...body,text:'Crea il file approved.txt con il contenuto concordato.'}});
  assert.equal(write.status,202,JSON.stringify(write.data));
  assert.equal(write.data.mode,'chat');
  assert.equal(write.data.spec.workspaceActions,true);
  const take=async()=>{
    const reply=await f.api(base+'/poll',{body:auth});
    assert.equal(reply.status,200,JSON.stringify(reply.data));
    assert.ok(reply.data.job);return reply.data.job as EditorJob;
  };
  const apply=async(job:EditorJob)=>{
    const value=await executeEditorJob(mount,project.id,job,AbortSignal.timeout(3000),async()=>{
      const confirmed=await f.api(base+'/confirm',{body:{...auth,jobId:job.id}});
      assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
    });
    const receipt=await f.api(base+'/complete',{body:{...auth,jobId:job.id,value}});
    assert.equal(receipt.status,200,JSON.stringify(receipt.data));
  };
  const prepared=await take();assert.equal(prepared.approvalDigest,undefined);await apply(prepared);
  const pending=(runId:string)=>f.app.store.all<Approval>('approval').find(approval=>approval.runId===runId&&approval.status==='pending');
  await eventually(()=>!!pending(write.data.id));
  await assert.rejects(readFile(path.join(pc,destination)),{code:'ENOENT'});
  assert.deepEqual(calls.at(-1)!.tools?.map(tool=>tool.name).sort(),inventory);
  const other=(await f.api('/api/conversations',{body:{projectId:project.id}})).data as Conversation;
  const count=calls.length;
  destination=undefined;
  const queued=await f.api('/api/conversations/'+other.id+'/messages',{body});
  assert.equal(queued.status,202,JSON.stringify(queued.data));
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(calls.length,count,'A second conversation waits on the same editor workspace lease.');
  f.app.orchestrator.decide(f.alice.user,pending(write.data.id)!.id,true);
  const approved=await take();assert.ok(approved.approvalDigest);await apply(approved);
  await Promise.all([f.app.orchestrator.idle(write.data.id),f.app.orchestrator.idle(queued.data.id)]);
  assert.equal(f.app.store.require<Run>('run',write.data.id).status,'succeeded');
  assert.equal(f.app.store.require<Run>('run',queued.data.id).status,'succeeded');
  assert.equal(await readFile(path.join(pc,'approved.txt'),'utf8'),'Approved editor bytes.\n');
  await assert.rejects(readFile(path.join(f.workspace,'approved.txt')),{code:'ENOENT'});

  destination='revoked.txt';
  const revoked=await f.api('/api/conversations/'+other.id+'/messages',{body:{...body,text:'Procedi con il prossimo cambiamento.'}});
  assert.equal(revoked.status,202,JSON.stringify(revoked.data));
  await apply(await take());
  await eventually(()=>!!pending(revoked.data.id));
  assert.equal((await f.api(base+'/disconnect',{body:auth})).status,200);
  f.app.orchestrator.decide(f.alice.user,pending(revoked.data.id)!.id,true);
  await f.app.orchestrator.idle(revoked.data.id);
  assert.notEqual(f.app.store.require<Run>('run',revoked.data.id).status,'succeeded');
  await assert.rejects(readFile(path.join(pc,'revoked.txt')),{code:'ENOENT'});
  assert.equal((await f.api(endpoint,{body})).data.code,'EDITOR_OFFLINE');
});

test('a chat-only model writes through the coordinator without switching models and honors approvals', async t => {
  let destination = 'test';
  let writeDocument = false;
  let documentReplies = 0;
  let forbiddenProposal = false;
  const f = await fixture(t, { completion: async request => {
    assert.equal(request.connection.id, 'fixture-provider');
    assert.equal(request.model.id, 'chat-only');
    assert.deepEqual(request.tools, []);
    const protocol = request.messages.at(-1)!.content;
    const observed = request.messages.some(message => message.content.includes('"workspaceResult"'));
    if (writeDocument && request.messages.some(message => message.content.includes('Your role: reviewer.'))) {
      assert.match(protocol, /review JSON object directly/);
      assert.doesNotMatch(protocol, /write_file/);
      return result(JSON.stringify(observed
        ? {approved:true, issues:[], summary:'Contenuto verificato.', methodCandidate:null}
        : {tool:'read_file', arguments:{path:destination}}));
    }
    assert.match(protocol, /create_directory/);
    if (writeDocument) {
      const proposal = {tool:'write_file',arguments:{path:destination,content:'Contenuto esatto.\n'}};
      if (!observed) return result(JSON.stringify(proposal));
      documentReplies++;
      if (documentReplies === 1) return result('File creato.');
      if (documentReplies === 2) return result(JSON.stringify(proposal));
      return result(JSON.stringify({answer:'File creato.'}));
    }
    if (observed) return result(JSON.stringify({answer:'Cartella creata.'}));
    return result(JSON.stringify({tool:forbiddenProposal ? 'unlisted_tool' : 'create_directory',arguments:{path:destination}}));
  } });
  const chatOnly = f.app.store.put<ModelRoute>('model', {...f.routes.planner, id:'chat-only', model:'chat-only', capabilities:['chat']});
  f.project.routes.reviewer = chatOnly.id;
  f.project.verifyRecipeIds = [];
  delete f.project.deploymentRecipeId;
  f.app.store.put('project', f.project);
  const conversation = f.conversation();
  f.app.store.put('conversation', {...conversation, routeId:chatOnly.id});
  const response = await f.api(`/api/conversations/${conversation.id}/messages`, {body:{
    text:'Ciao, mi fai una folder test qui?',mode:'auto',routeId:chatOnly.id,maxIterations:1
  }});
  assert.equal(response.status, 202, JSON.stringify(response.data));
  assert.equal(response.data.mode, 'mission');
  assert.equal(response.data.routeId, chatOnly.id);
  const runId = response.data.id;
  const pending = () => f.app.store.all<Approval>('approval').find(approval => approval.runId === runId && approval.status === 'pending');
  await eventually(() => Boolean(pending()));
  await assert.rejects(stat(path.join(f.workspace, 'test')), {code:'ENOENT'});
  f.app.orchestrator.decide(f.alice.user, pending()!.id, true);
  await f.app.orchestrator.idle(runId);
  const run = f.app.store.require<Run>('run', runId);
  assert.equal(run.status, 'succeeded', run.error);
  assert.equal(run.tasks.find(task => task.role === 'coder')?.routeId, chatOnly.id);
  assert.match(run.tasks.find(task => task.role === 'tester')!.output ?? '', /file e delle cartelle modificati/);
  assert.equal(run.tasks.find(task => task.role === 'reviewer')?.routeId, 'service');
  assert.equal((await stat(path.join(f.workspace, 'test'))).isDirectory(), true);
  const evidence = f.app.store.all<Evidence>('evidence').find(item => item.runId === runId && item.title === 'create_directory');
  assert.equal(evidence?.ok, true);
  assert.equal(run.operations?.find(operation => operation.evidenceId === evidence?.id)?.state, 'succeeded');
  assert.equal(f.app.store.require<Conversation>('conversation', conversation.id).routeId, chatOnly.id);

  destination = 'automatic.txt';
  writeDocument = true;
  const automatic = await f.api(`/api/conversations/${conversation.id}/messages`, {body:{
    text:'Crea il file automatic.txt con il testo «Contenuto esatto.»',mode:'auto',routeId:chatOnly.id,maxIterations:1,permissions:{write:true,commands:true}
  }});
  assert.equal(automatic.status, 202, JSON.stringify(automatic.data));
  await f.app.orchestrator.idle(automatic.data.id);
  const completed = f.app.store.require<Run>('run', automatic.data.id);
  assert.equal(completed.status, 'succeeded', completed.error);
  assert.equal(await readFile(path.join(f.workspace, destination),'utf8'),'Contenuto esatto.\n');
  assert.equal(completed.tasks.find(task => task.role === 'reviewer')?.routeId, chatOnly.id);
  assert.equal(documentReplies, 3);
  assert.equal(completed.operations?.filter(operation => operation.kind === 'write').length,1);
  assert.ok(!f.app.store.all<Approval>('approval').some(approval => approval.runId === completed.id && approval.kind === 'write'));

  destination = 'invalid';
  writeDocument = false;
  forbiddenProposal = true;
  const invalid = await f.api(`/api/conversations/${conversation.id}/messages`, {body:{
    text:'Crea una cartella chiamata invalid.',mode:'auto',routeId:chatOnly.id,maxIterations:1,permissions:{write:true,commands:true}
  }});
  assert.equal(invalid.status, 202, JSON.stringify(invalid.data));
  await f.app.orchestrator.idle(invalid.data.id);
  assert.equal(f.app.store.require<Run>('run', invalid.data.id).status, 'failed');
  await assert.rejects(stat(path.join(f.workspace, destination)), {code:'ENOENT'});
});

async function missionFixture(t:test.TestContext,options:{healthStatus?:number;badProduct?:boolean;worktree?:boolean;claimOnly?:boolean;reviewReads?:boolean;critical?:boolean}={}){
  const calls:Array<{model:string;role:string}>=[];let deploymentDirectory='';
  const endpoint=await httpFixture(t,(req,res)=>{
    if(req.url==='/health'){void(async()=>{const identity=await readFile(path.join(deploymentDirectory,'identity.json'),'utf8').then(text=>JSON.parse(text)).catch(()=>({artifactDigest:'0'.repeat(64)}));res.statusCode=identity.artifactDigest==='0'.repeat(64)?200:options.healthStatus??200;res.setHeader('X-Yed1z-Artifact',identity.artifactDigest);res.end(res.statusCode===200?'healthy':'down');})();return;}
    let raw='';req.on('data',chunk=>{raw+=chunk;});req.on('end',()=>{
      const request=JSON.parse(raw),messages=request.messages as Array<{role:string;content:string}>;const system=messages.find(m=>m.role==='system')?.content??'';const role=system.match(/Your role: ([a-z]+)/)?.[1]??'unknown';calls.push({model:request.model,role});
      let content='',toolCalls:unknown[]|undefined;
      if(role==='primary')content=JSON.stringify({tasks:[{id:'implementation',title:'Create product',role:'coder',instruction:'Create product.ts with the required implementation.',dependsOn:[]}]});
      else if(role==='coder'&&!options.claimOnly&&!messages.some(m=>m.role==='tool'))toolCalls=[{id:'call_write',type:'function',function:{name:'write_file',arguments:JSON.stringify({path:'product.ts',content:options.badProduct?'export const answer = 0;\n':'export const answer = 42;\n'})}}];
      else if(role==='coder')content='Created product.ts.';
      else if(role==='reviewer'&&options.reviewReads&&!messages.some(m=>m.role==='tool'))toolCalls=[{id:'call_read',type:'function',function:{name:'read_file',arguments:JSON.stringify({path:'product.ts'})}}];
      else if(role==='reviewer')content=JSON.stringify({approved:true,issues:[],summary:'Implementation created and reviewed.',methodCandidate:{title:'Verify before release',content:'Run the configured product test before approving release.'}});
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({id:'fixture',object:'chat.completion',model:request.model,choices:[{index:0,message:{role:'assistant',content,...(toolCalls?{tool_calls:toolCalls}:{})},finish_reason:toolCalls?'tool_calls':'stop'}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120}}));
    });
  });
  const f=await fixture(t,{modelUrl:endpoint+'/v1',healthUrl:endpoint+'/health'}),conversation=f.conversation();deploymentDirectory=f.deploymentDirectory;
  if (options.claimOnly) await writeFile(path.join(f.workspace,'product.ts'), 'export const answer = 42;\n');
  if (options.worktree) {
    await gitFixture(f.workspace, 'init', '-q');
    await writeFile(path.join(f.workspace, 'README.md'), '# Source fixture\n');
    await gitFixture(f.workspace, 'add', 'README.md');
    await gitFixture(f.workspace, 'commit', '-qm', 'Initial fixture');
    assert.equal((await f.api(`/api/projects/${f.project.id}`, { method: 'PATCH', body: { workspaceIsolation: 'git-worktree', ...(options.critical ? {releaseProfile:{label:'Team RC',modules:[{name:'core',path:'product.ts'}],reviewPaths:['product.ts']}} : {}) } })).status, 200);
  }
  const response=await f.api(`/api/conversations/${conversation.id}/messages`,{body:{text:options.claimOnly ? 'scrivi un sofware in C tipo minecraft' : 'Build and verify product.ts. Stop before release.',routeId:f.routes.planner.id,mode:'mission',permissions:{write:true,commands:true,deploy:false},maxIterations:1,maxParallel:3}});assert.equal(response.status,202);await f.app.orchestrator.idle(response.data.id);
  return{...f,runId:response.data.id as string,calls};
}
test('a reviewer reading the implementation records its tool result and a separate approval in the dossier',async t=>{
  const f=await missionFixture(t,{reviewReads:true}),run=f.app.store.require<Run>('run',f.runId);
  assert.equal(run.verificationPassed,true);
  const reviewer=run.tasks.find(task=>task.role==='reviewer')!;
  const evidence=reviewer.evidenceIds.map(id=>f.app.store.require<Evidence>('evidence',id));
  assert.deepEqual(evidence.map(e=>e.kind),['tool','review']);
  assert.ok(evidence.every(e=>e.ok));
});

test('real HTTP mission plans, changes files, reviews, verifies and waits for release before deployment',async t=>{
  const f=await missionFixture(t),run=f.app.store.require<Run>('run',f.runId);assert.equal(run.status,'awaiting_release');assert.equal(run.verificationPassed,true);assert.equal(await readFile(path.join(f.workspace,'product.ts'),'utf8'),'export const answer = 42;\n');await assert.rejects(readFile(path.join(f.deploymentDirectory,'release.txt')));
  assert.deepEqual(f.calls.map(c=>c.model),['planner','coder','coder','reviewer']);assert.ok(f.app.store.all<Memory>('memory').some(m=>m.status==='candidate'&&m.kind==='method'));
  assert.equal((await f.api(`/api/projects/${f.project.id}`,{method:'PATCH',body:{workspace:'elsewhere'}})).status,409);
  const usage = (await f.api('/api/usage')).data.missionCalls as Array<{ route:string; account:string; requests:number; inputTokens:number|null }>;
  assert.equal(usage.reduce((sum,row) => sum + row.requests,0), 4);
  assert.equal(usage.find(row => row.route === f.routes.coder.id)?.requests, 2);
  assert.ok(usage.every(row => row.account === f.routes.coder.accountId));
  assert.deepEqual((await f.api('/api/usage',{token:f.bob.token})).data.missionCalls,[]);
  assert.equal((await f.api(`/api/runs/${f.runId}/release`,{body:{}})).status,409);
  const released=await f.api(`/api/runs/${f.runId}/release`,{body:{verificationDigest:run.verification!.digest}});assert.equal(released.status,202);await f.app.orchestrator.idle(f.runId);const done=f.app.store.require<Run>('run',f.runId);assert.equal(done.status,'succeeded');assert.ok(done.releasedAt);assert.equal(await readFile(path.join(f.deploymentDirectory,'release.txt'),'utf8'),'published');
  const evidence=f.app.store.all<Evidence>('evidence').find(e=>e.kind==='deployment')!;assert.equal(evidence.ok,true);assert.match(evidence.output,/Health verified: HTTP 200/);assert.equal(f.app.scheduler.snapshot()['strix01-memory'],0);
});
test('release authorization is tied to the verified revision, and drift resumes from the same plan', async t => {
  const f = await missionFixture(t);
  const pathToRun = `/api/runs/${f.runId}`;
  const first = f.app.store.require<Run>('run', f.runId);
  assert.ok(first.verification?.artifactId);
  assert.ok(first.sourceMessageId);
  const stale = await f.api(`${pathToRun}/release`, { body: { verificationDigest: '0'.repeat(64) } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'VERIFICATION_CHANGED');

  await writeFile(path.join(f.workspace, 'new-input.txt'), 'external change');
  assert.equal((await f.api(`${pathToRun}/release`, { body: { verificationDigest: first.verification.digest } })).status, 202);
  await f.app.orchestrator.idle(f.runId);
  const invalidated = f.app.store.require<Run>('run', f.runId);
  assert.equal(invalidated.status, 'interrupted');
  assert.equal(invalidated.verificationPassed, false);
  await assert.rejects(readFile(path.join(f.deploymentDirectory, 'release.txt')));

  assert.equal((await f.api(`${pathToRun}/resume`, { body: {} })).status, 200);
  await f.app.orchestrator.idle(f.runId);
  const current = f.app.store.require<Run>('run', f.runId);
  assert.equal(current.status, 'awaiting_release');
  assert.equal(current.checkpoint?.plannerTaskId, first.checkpoint?.plannerTaskId);
  assert.equal(f.calls.length, 5, 'Only the read-only review repeats for the changed source revision');
  assert.equal(current.tasks.find(task => task.id === current.checkpoint?.reviewTaskId)?.attempts?.length, 2);
  assert.ok(current.verification);
  assert.notEqual(current.verification.digest, first.verification.digest);
  assert.equal((await f.api(`${pathToRun}/release`, { body: { verificationDigest: current.verification.digest } })).status, 202);
  await f.app.orchestrator.idle(f.runId);
  const done = f.app.store.require<Run>('run', f.runId);
  assert.equal(done.status, 'succeeded');
  assert.equal(done.permissions.deploy, false);
  const release = done.operations?.find(operation => operation.kind === 'deploy');
  assert.equal(release?.state, 'succeeded');
  const approval = f.app.store.require<Approval>('approval', release!.approvalIds![0]);
  assert.equal(approval.digest, current.verification.digest);
  assert.equal(approval.decidedBy, f.alice.user.id);
});
test('failed post-deployment health produces failed mission and observed rollback evidence',async t=>{
  const f=await missionFixture(t,{healthStatus:503});assert.equal(f.app.store.require<Run>('run',f.runId).status,'awaiting_release');await f.api(`/api/runs/${f.runId}/release`,{body:{verificationDigest:f.app.store.require<Run>('run',f.runId).verification!.digest}});await f.app.orchestrator.idle(f.runId);const done=f.app.store.require<Run>('run',f.runId);assert.equal(done.status,'failed');assert.equal(done.releasedAt,undefined);assert.equal(await readFile(path.join(f.deploymentDirectory,'rollback.txt'),'utf8'),'restored');await assert.rejects(readFile(path.join(f.deploymentDirectory,'release.txt')));
  const evidence=f.app.store.all<Evidence>('evidence').find(e=>e.kind==='deployment')!;assert.equal(evidence.ok,false);const execution=evidence.details?.execution as Array<{rollback?:string}>;assert.equal(execution.at(-1)?.rollback,'succeeded');
});

test('isolated Git run verifies a reviewable candidate, promotes a separate branch and refuses dirty cleanup', async t => {
  const f = await missionFixture(t, { worktree: true });
  const pathToRun = `/api/runs/${f.runId}`;
  const run = f.app.store.require<Run>('run', f.runId);
  assert.equal(run.status, 'awaiting_release', run.error);
  assert.ok(run.verification && run.worktree?.candidateCommit && run.worktree.reviewArtifactId);
  const base = await gitFixture(f.workspace, 'rev-parse', 'HEAD');
  const branch = await gitFixture(f.workspace, 'symbolic-ref', 'HEAD');
  assert.equal(base, run.worktree.baseCommit);
  assert.equal(run.verification.gitCommit, run.worktree.candidateCommit);
  assert.deepEqual(run.worktree.changedFiles, ['product.ts']);
  assert.equal(await gitFixture(f.workspace, 'status', '--short'), '');
  await assert.rejects(readFile(path.join(f.workspace, 'product.ts')));
  const review = await f.api(`/api/artifacts/${run.worktree.reviewArtifactId}`);
  assert.match(review.data.content, /diff --git a\/product.ts b\/product.ts/);

  const earlyRelease = await f.api(`${pathToRun}/release`, { body: { verificationDigest: run.verification.digest } });
  assert.equal(earlyRelease.status, 409);
  assert.equal(earlyRelease.data.code, 'WORKTREE_PROMOTION');
  const promoted = await f.api(`${pathToRun}/promote`, { body: { verificationDigest: run.verification.digest } });
  assert.equal(promoted.status, 200, promoted.data.error);
  assert.match(promoted.data.worktree.promotedRef, /^refs\/heads\/yed1z\//u);
  assert.equal(await gitFixture(f.workspace, 'show', `${promoted.data.worktree.promotedRef}:product.ts`), 'export const answer = 42;');
  assert.equal(await gitFixture(f.workspace, 'symbolic-ref', 'HEAD'), branch);
  assert.equal(await gitFixture(f.workspace, 'rev-parse', 'HEAD'), base);
  assert.equal((await f.api(`${pathToRun}/release`, { body: { verificationDigest: run.verification.digest } })).status, 202);
  await f.app.orchestrator.idle(f.runId);
  assert.equal(f.app.store.require<Run>('run', f.runId).status, 'succeeded');
  assert.equal(await readFile(path.join(f.deploymentDirectory, 'release.txt'), 'utf8'), 'published');
  const releaseMarker = path.join(f.workspace, run.worktree.workspace, 'unreviewed-change.txt');
  await writeFile(releaseMarker, 'make cleanup refuse a dirty worktree');
  const dirty = await f.api(`${pathToRun}/cleanup`, { body: {} });
  assert.equal(dirty.status, 409);
  assert.equal(dirty.data.code, 'WORKTREE_DIRTY');
  await rm(releaseMarker);
  const cleaned = await f.api(`${pathToRun}/cleanup`, { body: {} });
  assert.equal(cleaned.status, 200, cleaned.data.error);
  assert.equal(cleaned.data.worktree.state, 'removed');
  assert.equal(await gitFixture(f.workspace, 'rev-parse', promoted.data.worktree.promotedRef), run.worktree.candidateCommit);
  assert.equal(await gitFixture(f.workspace, 'status', '--short'), '');
});

test('an uncertain Git promotion or cleanup requires stop confirmation and matching read-only observation before another mutation', async t => {
  const f = await missionFixture(t, { worktree: true });
  const endpoint = `/api/runs/${f.runId}`;
  const run = f.app.store.require<Run>('run', f.runId);
  assert.ok(run.verification && run.worktree?.candidateCommit);
  const commit = run.worktree.candidateCommit, digest = run.verification.digest;
  const branch = `refs/heads/yed1z/${run.id}-${commit.slice(0, 12)}`;
  const checkout = path.join(f.workspace, run.worktree.workspace);
  function interrupt(kind: 'promotion' | 'cleanup') {
    const current = f.app.store.require<Run>('run', f.runId);
    const operationId = id('op');
    (current.operations ??= []).push({ id: operationId, taskId: id('task'), kind, label: kind,
      state: 'uncertain', digest, startedAt: now() });
    if (kind === 'cleanup') current.status = 'succeeded';
    f.app.store.put('run', current);
    return operationId;
  }
  const reconcile = (operationId: string, outcome: string, executorStopped: boolean) => f.api(endpoint + '/reconcile', {
    body: { operationId, outcome, executorStopped, note: 'Executor stopped and Git repository inspected.' }
  });

  const first = interrupt('promotion');
  assert.equal((await f.api(endpoint + '/promote', { body: { verificationDigest: digest } })).data.code, 'RESOURCE_QUARANTINED');
  assert.equal((await reconcile(first, 'not_applied', false)).data.code, 'EXECUTOR_STOP_REQUIRED');
  assert.equal((await reconcile(first, 'applied', true)).data.code, 'WORKTREE_OUTCOME');
  assert.equal((await reconcile(first, 'not_applied', true)).status, 200);
  await assert.rejects(gitFixture(f.workspace, 'rev-parse', '--verify', branch));

  const lostReply = interrupt('promotion');
  await gitFixture(f.workspace, 'update-ref', branch, commit);
  const recovered = await reconcile(lostReply, 'applied', true);
  assert.equal(recovered.status, 200, recovered.data.error);
  assert.equal(recovered.data.worktree.state, 'promoted');
  assert.equal(recovered.data.worktree.promotedRef, branch);
  assert.equal(recovered.data.status, 'awaiting_release');
  assert.equal(recovered.data.operations.at(-1).reconciliation.executorStopped, true);
  assert.match(recovered.data.operations.at(-1).reconciliation.evidence, new RegExp(commit));

  const lostCleanup = interrupt('cleanup');
  assert.equal((await f.api(endpoint + '/cleanup', { body: {} })).data.code, 'RESOURCE_QUARANTINED');
  assert.equal((await reconcile(lostCleanup, 'applied', true)).data.code, 'WORKTREE_OUTCOME');
  assert.ok((await stat(checkout)).isDirectory());
  await gitFixture(f.workspace, 'worktree', 'remove', '--', checkout);
  const removed = await reconcile(lostCleanup, 'applied', true);
  assert.equal(removed.status, 200, removed.data.error);
  assert.equal(removed.data.worktree.state, 'removed');
  assert.equal(removed.data.status, 'succeeded');
  assert.equal(await gitFixture(f.workspace, 'rev-parse', branch), commit);
});

test('worktree promotion rejects a conflicting delivery ref and source drift without writing the operator branch', async t => {
  const f = await missionFixture(t, { worktree: true });
  const run = f.app.store.require<Run>('run', f.runId);
  assert.ok(run.verification && run.worktree?.candidateCommit);
  const base = run.worktree.baseCommit;
  const ref = `refs/heads/yed1z/${run.id}-${run.worktree.candidateCommit.slice(0, 12)}`;
  await gitFixture(f.workspace, 'update-ref', ref, base);
  const endpoint = `/api/runs/${run.id}/promote`;
  const body = { verificationDigest: run.verification.digest };
  const conflict = await f.api(endpoint, { body });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'WORKTREE_CONFLICT');
  assert.equal(await gitFixture(f.workspace, 'rev-parse', ref), base);

  await gitFixture(f.workspace, 'update-ref', '-d', ref, base);
  await writeFile(path.join(f.workspace, 'README.md'), '# Operator advances the base\n');
  await gitFixture(f.workspace, 'commit', '-qam', 'Advance source');
  const advanced = await gitFixture(f.workspace, 'rev-parse', 'HEAD');
  const drift = await f.api(endpoint, { body });
  assert.equal(drift.status, 409);
  assert.equal(drift.data.code, 'WORKTREE_DRIFT');
  assert.equal(await gitFixture(f.workspace, 'rev-parse', 'HEAD'), advanced);
  await assert.rejects(readFile(path.join(f.workspace, 'product.ts')));
  assert.equal(await gitFixture(f.workspace, 'rev-parse', run.worktree.candidateRef!), run.worktree.candidateCommit);
  assert.equal(await gitFixture(f.workspace, 'status', '--short'), '');
});
test('a model’s positive review cannot override failing executable verification',async t=>{
  const f=await missionFixture(t,{badProduct:true}),run=f.app.store.require<Run>('run',f.runId);assert.equal(run.status,'failed');assert.equal(run.verificationPassed,false);assert.equal(run.releasedAt,undefined);assert.ok(f.app.store.all<Evidence>('evidence').some(e=>e.kind==='review'&&e.ok));assert.ok(f.app.store.all<Evidence>('evidence').some(e=>e.kind==='test'&&!e.ok));assert.equal((await f.api(`/api/runs/${f.runId}/release`,{body:{}})).status,409);await assert.rejects(readFile(path.join(f.deploymentDirectory,'release.txt')));
});


test('account appearance merges between Web and VS Code and belongs to the signed-in user', async t => {
  const f = await fixture(t);
  const patch = (token: string | null, body: unknown) => f.api('/api/me/appearance', { token, method: 'PATCH', body });
  assert.equal((await f.api('/api/me/appearance', { token: null })).status, 401);
  assert.deepEqual((await f.api('/api/me/appearance', { token: f.viewer.token })).data, {});
  assert.equal((await patch(null, { theme: 'dark' })).status, 401);
  assert.equal((await patch(f.viewer.token, { theme: 'bright' })).status, 400);
  assert.equal((await patch(f.viewer.token, { userId: f.alice.user.id, theme: 'system' })).status, 400);
  const results = await Promise.all([patch(f.viewer.token, { theme: 'light' }), patch(f.viewer.token, { motion: 'off' })]);
  assert.ok(results.every(r => r.status === 200));
  assert.deepEqual((await f.api('/api/bootstrap', { token: f.viewer.token })).data.user.appearance, { theme: 'light', motion: 'off' });
  assert.deepEqual((await f.api('/api/me/appearance', { token: f.viewer.token })).data, { theme: 'light', motion: 'off' });
  assert.deepEqual((await patch(f.viewer.token, { theme: 'system' })).data, { theme: 'system', motion: 'off' });
  assert.equal((await f.api('/api/bootstrap')).data.user.appearance, undefined);
});

test('only an operator can use configured lifecycle credentials on the shared switch and stop endpoints', async t => {
  const f = await fixture(t);
  const name = 'YED1Z_TEST_OPERATOR_LIFECYCLE_KEY';
  const previous = process.env[name];
  const secret = 'only-for-the-lifecycle-fixture';
  process.env[name] = secret;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
  let running = false;
  const changes: string[] = [];
  const reads: Array<string | undefined> = [];
  const origin = await httpFixture(t, (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST') {
      if (req.headers.authorization !== 'Bearer ' + secret) {
        res.writeHead(401);
        res.end('{}');
        return;
      }
      changes.push(req.url!);
      running = req.url === '/switch';
      res.end(JSON.stringify({ok: true}));
      return;
    }
    reads.push(req.headers.authorization);
    res.end(JSON.stringify(req.url === '/health'
      ? {strata_state: running ? 'running' : 'idle', active_model: running ? 'planner' : null}
      : {data: running ? [{id: 'planner'}] : []}));
  });
  const provider = f.config.providers[0];
  provider.activation = {
    switchUrl: origin + '/switch', modelsUrl: origin + '/v1/models', expectedModel: 'planner',
    stop: {url: origin + '/stop', healthUrl: origin + '/health'}, lifecycleSecretEnv: name, timeoutMs: 2000,
  };
  for (const op of ['switch', 'stop']) {
    const body = {providerId: provider.id, action: op};
    assert.equal((await f.api('/api/switch', {token: null, body})).status, 401);
    const headers = {Cookie:'yed1z_session='+f.app.store.session(f.alice.user),Origin:f.url};
    assert.equal((await f.api('/api/switch', {token:null,body,headers})).status,401);
    assert.equal((await f.api('/api/switch', {token:'expired',body,headers})).status,401);
    assert.equal((await f.api('/api/switch', {token:f.viewer.token,body,headers})).status,403);
    assert.equal((await f.api('/api/switch', {token: f.viewer.token, body})).status, 403);
    assert.equal((await f.api('/api/switch', {token: f.bob.token, body})).status, 403);
  }
  assert.deepEqual(changes, []);
  for (const op of ['switch', 'stop']) {
    const response = await f.api('/api/switch', {body: {providerId: provider.id, action: op, lifecycleSecretEnv: 'YED1Z_TEST_IGNORED'}});
    assert.equal(response.status, 200);
    assert.equal(response.data.stopped, op === 'stop');
    assert.ok(!JSON.stringify(response.data).includes(secret));
  }
  assert.deepEqual(changes, ['/switch', '/stop']);
  assert.ok(reads.length > 0 && reads.every(value => value === undefined));
  delete process.env[name];
  for (const action of ['switch', 'stop']) {
    const response = await f.api('/api/switch', {body: {providerId: provider.id, action}});
    assert.ok(response.status >= 400);
  }
  assert.deepEqual(changes, ['/switch', '/stop']);
});

test('software delivery cannot succeed on a coder promise, reviewer approval and old passing tests', async t => {
  const f = await missionFixture(t, { claimOnly: true });
  const run = f.app.store.require<Run>('run', f.runId);
  const recipe = f.config.targets[0].commands.find(entry => entry.id === 'verify')!;
  await execFileAsync(recipe.argv[0], recipe.argv.slice(1), { cwd: f.workspace });
  assert.equal(run.status, 'failed');
  assert.match(run.error ?? '', /Nessun file/);
  assert.equal(run.verificationPassed, false);
  assert.equal(f.app.knowledge.artifacts(f.alice.user, run.projectId).length, 0);
  const request = await f.api(`/api/conversations/${run.conversationId}/messages`, { body: {
    text: 'dove sta il minecraf che mi avevi promesso?', routeId: f.routes.reviewer.id
  } });
  assert.equal(request.data.intent, 'service');
  assert.equal(request.data.budget.callsUsed, 0);
  assert.match(request.data.summary, /non ha registrato file/);
  assert.doesNotMatch(request.data.summary, /sola lettura|filesystem/);
});

test('source download is bound to the verified run and the originating request even after changing model', async t => {
  const f = await missionFixture(t);
  const run = f.app.store.require<Run>('run', f.runId);
  const files = run.verification?.outputFiles;
  assert.equal(files?.length, 1);
  const output = files![0];
  assert.equal(output.path, 'product.ts');
  assert.notEqual(output.artifactId, run.verification?.artifactId);
  const conversation = f.app.store.require<Conversation>('conversation', run.conversationId);
  assert.deepEqual(conversation.messages.at(-1)?.attachmentIds, [output.artifactId]);
  await writeFile(path.join(f.workspace, 'product.ts'), 'replaced later');
  const url = f.url + '/api/artifacts/' + output.artifactId + '/download';
  assert.equal(await (await fetch(url, { headers: { Authorization: 'Bearer ' + f.alice.token } })).text(), 'export const answer = 42;\n');
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer ' + f.bob.token } })).status, 404);
  const followup = await f.api('/api/conversations/' + conversation.id + '/messages', {body:{text:'Dove sono i file?', routeId:f.routes.reviewer.id}});
  assert.equal(followup.data.budget.callsUsed, 0);
  assert.deepEqual(f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)?.attachmentIds, [output.artifactId]);
});

test('manual recovery receipts combine only readable uploads from the selected request and respect partial withdrawal', async t => {
  const f = await fixture(t), conversation = f.conversation();
  const request = {id:id('msg'), role:'user' as const, text:'scrivi un sofware in C tipo minecraft', createdAt:now()};
  conversation.messages.push(request);
  const uploads = ['readme.txt','voxel.c'].map(name => f.app.knowledge.addArtifact(f.alice.user, f.project.id, name, 'some text'));
  for (const a of uploads) conversation.messages.push({id:id('msg'), role:'assistant', source:'service', text:'consegna', createdAt:now(), deliveryForMessageId:request.id, attachmentIds:[a.id]});
  conversation.messages.push({id:id('msg'), role:'user', text:'Crea un programma calcolatrice', createdAt:now()});
  f.app.store.put('conversation', conversation);
  const ask = async () => {
    await f.api('/api/conversations/' + conversation.id + '/messages', { body: {text:'dove sta il minecraf che mi avevi promesso?'} });
    return f.app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)!;
  };
  assert.deepEqual((await ask()).attachmentIds, uploads.map(a => a.id));
  f.app.knowledge.removeArtifact(f.alice.user, uploads[0].id);
  const partial = await ask();
  assert.deepEqual(partial.attachmentIds, [uploads[1].id]);
  assert.match(partial.text, /Alcuni file/);
  f.app.knowledge.removeArtifact(f.alice.user, uploads[1].id);
  assert.match((await ask()).text, /non sono più disponibili/);
});

test('thread delivery ZIP contains every output revision with original bytes, skips inputs and honours branches and withdrawal', async t => {
  const f = await fixture(t);
  const c = f.conversation();
  const root = '/api/conversations/' + c.id;
  const a = f.app.knowledge.addArtifact(f.alice.user, f.project.id, 'brief.txt', 'Uploaded input, not a handoff');
  const r = persistedRun(f.project, c, f.routes.planner.id);
  const request = { id: id('msg'), role: 'user' as const, text: 'Prepara i documenti', createdAt: now(), runId: r.id, attachmentIds: [a.id] };
  r.sourceMessageId = request.id;
  const pdf = Buffer.from([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x37,0x0a,0x00,0xff]);
  const outputs = [
    {path:'docs/Guida.md', content:'# Versione uno\n'},
    {path:'manuali/Guida.md', content:'# Secondo documento\n'},
    {path:'allegati/bozza.pdf', content:pdf.toString('base64'), encoding:'base64' as const}
  ].map(v => ({...v, sha256: createHash('sha256').update(Buffer.from(v.content,v.encoding ?? 'utf8')).digest('hex')}));
  const delivered = f.app.knowledge.addOutputFiles(f.alice.user, f.project.id, r.id, outputs);
  r.status = 'succeeded';
  r.verification = { verifiedAt: now(), digest: 'a', workspaceDigest: 'b', evidenceIds: [], definitionDigest: 'c', outputFiles: delivered };
  f.app.store.put('run', r);
  const message = { id: id('msg'), role: 'assistant' as const, status: 'complete' as const, text: 'Verificato', createdAt: now(), runId:r.id, attachmentIds:delivered.map(d=>d.artifactId) };
  c.messages.push(request, message);
  f.app.store.put('conversation', c);
  const branch = (await f.api(root + '/branch', { body:{messageId: message.id} })).data;
  const later = f.app.knowledge.addArtifact(f.alice.user, f.project.id, 'Guida.md', '# Versione due');
  assert.equal((await f.api(root + '/deliveries', { body:{messageId:request.id, attachmentIds:[later.id]} })).status,201);
  const url=root+'/deliveries';
  const m=(await f.api(url)).data;
  assert.equal(m.files.length,4); assert.equal(m.unavailableCount,0); assert.ok(m.files.every((item: {artifactId:string})=>item.artifactId!==a.id));
  assert.deepEqual(m.files.map((item: {path:string})=>item.path),[...outputs.map(o=>o.path),'Guida.md']);
  const inherited=(await f.api('/api/conversations/'+branch.id+'/deliveries')).data;
  assert.equal(inherited.files.length,3);
  const download=url+'/download?revision='+m.revision;
  const blob=await fetch(f.url+download,{headers:{Authorization:'Bearer '+f.alice.token}});
  assert.equal(blob.status,200); assert.match(blob.headers.get('content-type')!,/application\/zip/);
  const zip=path.join(f.root,'handoff.zip');await writeFile(zip, Buffer.from(await blob.arrayBuffer()));
  assert.match((await execFileAsync('unzip',['-t',zip])).stdout,/No errors/);
  for (const [i,file] of m.files.entries()) {
    const {stdout}=await execFileAsync('unzip',['-p',zip,file.archivePath],{encoding:'buffer'});
    assert.deepEqual(stdout,i===3?Buffer.from('# Versione due'):Buffer.from(outputs[i].content,outputs[i].encoding??'utf8'));
  }
  const raw=await fetch(f.url+'/api/artifacts/'+delivered[2].artifactId+'/download',{headers:{Authorization:'Bearer '+f.alice.token}});
  assert.equal(raw.headers.get('content-type'),'application/pdf');assert.deepEqual(Buffer.from(await raw.arrayBuffer()),pdf);
  assert.ok([403,404].includes((await f.api(url,{token:f.bob.token})).status));
  f.app.knowledge.removeArtifact(f.alice.user,later.id);
  assert.equal((await f.api(download)).status,409);
  const revised=(await f.api(url)).data;assert.equal(revised.unavailableCount,1);assert.equal(revised.files.length,3);
});

test('an uncertain workspace blocks a new mission and overlapping aliases after restart while a disjoint RC continues', async t => {
  const completion: Completion = async request => {
    const system = request.messages.find(message => message.role === 'system')?.content ?? '';
    const role = system.match(/Your role: ([a-z]+)/u)?.[1];
    if (role === 'primary') return result(JSON.stringify({ tasks: [{ id: 'implementation', title: 'Create product', role: 'coder', instruction: 'Write product.ts', dependsOn: [] }] }));
    if (role === 'coder' && !request.messages.some(message => message.role === 'tool')) return { ...result(''), finishReason: 'tool_calls', toolCalls: [{ id: 'write-product', name: 'write_file', arguments: JSON.stringify({ path: 'product.ts', content: 'export const answer = 42;\n' }) }] };
    if (role === 'reviewer') return result(JSON.stringify({ approved: true, issues: [], summary: 'Verified RC fixture' }));
    return result('Implementation finished.');
  };
  const f = await fixture(t, { completion });
  await mkdir(path.join(f.workspace, 'rc-a')); await mkdir(path.join(f.workspace, 'rc-b'));
  f.project.workspace = 'rc-a'; f.app.store.put('project', f.project);
  const a = persistedRun(f.project, f.conversation(), f.routes.planner.id);
  a.spec = f.app.orchestrator.runSpec(f.project); a.status = 'interrupted';
  a.operations = [{ id: 'lost-effect', taskId: 'old-task', kind: 'command', label: 'Lost command reply', digest: 'a'.repeat(64), state: 'uncertain', startedAt: now() }];
  f.app.store.put('run', a); await f.close();
  const app = new Application({ directory: f.directory, config: f.config, complete: completion });
  try {
    const conversation = (project: Project) => app.store.put<Conversation>('conversation', { id: id('conv'), ownerId: f.alice.user.id, projectId: project.id, title: 'New RC mission', createdAt: now(), updatedAt: now(), messages: [] });
    const start = async (project: Project) => {
      const run = app.orchestrator.start(f.alice.user, conversation(project).id, { text: 'Implement product.ts and verify it', routeId: f.routes.planner.id, mode: 'mission', permissions: { write: true, commands: true }, maxIterations: 1 });
      await app.orchestrator.idle(run.id); return app.store.require<Run>('run', run.id);
    };
    const blocked = await start(f.project);
    assert.notEqual(blocked.status, 'succeeded'); assert.match(blocked.error ?? '', /quarantena/u); assert.equal(blocked.budget.callsUsed, 0);
    await assert.rejects(readFile(path.join(f.workspace, 'rc-a/product.ts')));
    const nested = { ...f.project, id: id('prj'), name: 'Shared module RC A', workspace: 'rc-a/module' }; app.store.put('project', nested);
    await assert.rejects(app.orchestrator.assertWorkspaceWritable(nested), errorCode('RESOURCE_QUARANTINED'));
    const other = { ...f.project, id: id('prj'), name: 'Independent RC B', workspace: 'rc-b' }; app.store.put('project', other);
    const completed = await start(other);
    assert.equal(completed.status, 'succeeded', completed.error); assert.equal(await readFile(path.join(f.workspace, 'rc-b/product.ts'), 'utf8'), 'export const answer = 42;\n');
    assert.equal(app.store.require<Run>('run', a.id).operations![0].state, 'uncertain');
    await assert.rejects(app.orchestrator.reconcile(f.alice.user, a.id, 'lost-effect', 'not_applied', 'Inspected RC A without proof of termination'), errorCode('EXECUTOR_STOP_REQUIRED'));
    await app.orchestrator.reconcile(f.alice.user, a.id, 'lost-effect', 'not_applied', 'Inspected RC A and confirmed the old executor process group has stopped', true);
    assert.equal((await start(f.project)).status, 'succeeded');
  } finally { await app.close(); }
});

test('release rejects a changed compiled bundle even when source files and Git commit are unchanged', async t => {
  const f = await missionFixture(t);
  const run = f.app.store.require<Run>('run', f.runId);
  assert.ok(run.verification?.artifactDigest);
  await mkdir(path.join(f.workspace, 'dist')); await writeFile(path.join(f.workspace, 'dist/app.js'), 'unreviewed compiled output');
  const request = await f.api(`/api/runs/${f.runId}/release`, { body: { verificationDigest: run.verification.digest } });
  assert.equal(request.status, 202);
  await f.app.orchestrator.idle(f.runId);
  const changed = f.app.store.require<Run>('run', f.runId);
  assert.equal(changed.status, 'interrupted'); assert.equal(changed.verificationPassed, false);
  await assert.rejects(readFile(path.join(f.deploymentDirectory, 'release.txt')));
});

test('SSH diagnostics accept only a configured SSH target and a trusted operator', async t => {
  const {app,api,bob,viewer} = await fixture(t);
  app.config.targets.push({id:'probe-only',nodeId:'strix02',kind:'ssh',workspaceRoot:'/projects',sshHost:'fixture',commands:[]});
  const endpoint = '/api/targets/probe-only/inspect-ssh';
  for (const token of [bob.token,viewer.token]) assert.equal((await api(endpoint,{body:{},token})).status,403);
  assert.equal((await api('/api/targets/fixture-target/inspect-ssh',{body:{}})).status,404);
  assert.equal((await api('/api/targets/absent/inspect-ssh',{body:{}})).status,404);
  assert.equal((await api(endpoint,{body:{host:'arbitrary'}})).status,400);
});

test('account routing policy is owned, scoped to one account/model, CAS protected and private to authorized clients',async t=>{
  const {app,api,routes,bob,viewer,alice}=await fixture(t);
  const route=routes.planner, account=app.store.require<Account>('account',route.accountId);
  account.shared=true;
  account.quota={source:'provider',remainingRequests:20,observedAt:now()};
  app.store.put('account',account);
  const endpoint='/api/models/'+route.id+'/account-routing';
  const b={priority:80,reservePercent:20,expectedRevision:0,estimate:{remainingPercent:70,validUntil:new Date(Date.now()+3_600_000).toISOString()}};
  assert.equal((await api(endpoint,{method:'PATCH',body:b})).status,200);
  const stored=app.store.require<ModelRoute>('model',route.id).accountRouting!;
  assert.equal(stored.revision,1);assert.equal(stored.priority,80);
  assert.equal(app.store.require<ModelRoute>('model',routes.coder.id).accountRouting,undefined);
  assert.deepEqual(app.store.require<Account>('account',route.accountId).quota,account.quota);
  assert.equal((await api(endpoint,{method:'PATCH',body:{...b,priority:60}})).status,409);
  assert.equal((await api(endpoint,{method:'PATCH',body:b,token:bob.token})).status,404);
  assert.equal((await api(endpoint,{method:'PATCH',body:b,token:viewer.token})).status,403);
  assert.equal(app.bootstrap(alice.user).models.find(m=>m.id===route.id)?.accountRouting?.priority,80);
  assert.equal(app.bootstrap(bob.user).models.find(m=>m.id===route.id)?.accountRouting?.priority,80);
  const guest=await api('/api/bootstrap',{token:null});
  if(guest.status===200) assert.ok(guest.data.models.every((m:ModelRoute)=>!m.accountRouting));
});

test('the delivery inbox survives a disconnected client, checks ownership and consumes only the verified revision', async t => {
  const f = await fixture(t), c = f.conversation();
  const stamp = now();
  const run: Run = { id:id('run'), ownerId:f.alice.user.id, projectId:f.project.id, conversationId:c.id,
    goal:'Deliver the checked file', mode:'mission',status:'succeeded',phase:'Delivered',routeId:f.project.routes.primary!, tasks:[], iteration:0,maxIterations:1,maxParallel:1,
    budget:{maxModelCalls:4,maxOutputTokens:1000,callsUsed:0,outputTokensUsed:0}, permissions:{write:true,commands:false,deploy:false},createdAt:stamp,updatedAt:stamp,
    verificationPassed:true, verification:{digest:'a'.repeat(64),workspaceDigest:'b'.repeat(64),definitionDigest:'c'.repeat(64),verifiedAt:stamp,evidenceIds:[]} };
  f.app.orchestrator.save(run);
  const inbox = async(token = f.alice.token) => (await f.api('/api/bootstrap',{token})).data.pendingDeliveries;
  assert.deepEqual(await inbox(),[]);
  run.verification!.outputFiles=[{path:'finished.csv',artifactId:'file-1',sha256:'d'.repeat(64)}];
  f.app.orchestrator.save(run);
  const [notice]=await inbox(); assert.equal(notice.runId,run.id);assert.equal(notice.digest,run.verification!.digest);
  assert.deepEqual(await inbox(f.bob.token),[]);
  const url='/api/me/deliveries/'+run.id+'/read';
  assert.equal((await f.api(url,{token:f.bob.token,body:{digest:notice.digest}})).status,404);
  assert.equal((await f.api(url,{body:{digest:'other'}})).status,409);
  assert.equal((await f.api(url,{body:{digest:notice.digest}})).status,200);
  assert.equal((await f.api(url,{body:{digest:notice.digest}})).status,200);
  f.app.orchestrator.save(run); assert.deepEqual(await inbox(),[]);
  run.verification!.digest='f'.repeat(64); f.app.orchestrator.save(run); assert.equal((await inbox()).length,1);
  run.verificationPassed=false; f.app.orchestrator.save(run); assert.deepEqual(await inbox(),[]);
});

test('a critical candidate requires direct reads and its own executable integration evidence before a module is published',async t=>{
  const f=await missionFixture(t,{worktree:true,reviewReads:true,critical:true});
  const run=f.app.store.require<Run>('run',f.runId),bill=run.verification?.deliveryBill;
  assert.ok(bill,JSON.stringify({status:run.status,phase:run.phase,error:run.error}));
  assert.equal(bill.candidateCommit,run.worktree!.candidateCommit);
  assert.equal(bill.modules[0].objectId,await gitFixture(f.workspace,'rev-parse',bill.candidateCommit+':product.ts'));
  assert.equal(bill.integrationTests[0].recipeId,'verify');
  assert.equal(f.app.store.require<Evidence>('evidence',bill.integrationTests[0].evidenceId).runId,run.id);
  assert.equal(f.app.store.require<Evidence>('evidence',bill.reviewEvidenceIds[0]).details?.sourceRead !== undefined,true);
  const endpoint='/api/projects/'+run.projectId+'/candidates';
  const body={runId:run.id,billDigest:bill.digest,module:'core',expectedRevision:0};
  assert.equal((await f.api(endpoint,{body})).status,409);
  assert.equal((await f.api('/api/runs/'+run.id+'/promote',{body:{verificationDigest:run.verification!.digest}})).status,200);
  assert.equal((await f.api(endpoint,{token:f.viewer.token})).data.items[0].bill.digest,bill.digest);
  assert.equal((await f.api(endpoint,{token:f.viewer.token,body})).status,403);
  assert.ok([403,404].includes((await f.api(endpoint,{token:f.carol.token})).status));
  const second=path.join(f.root,'other-repo');await mkdir(second);
  await gitFixture(second,'init','-q');await gitFixture(second,'commit','--allow-empty','-qm','RC B base');
  f.app.config.targets.push({...f.config.targets[0],id:'other-target',workspaceRoot:second});
  const dependent=await f.api('/api/projects',{body:{name:'Separate RC',routes:f.project.routes,targetId:'other-target',workspace:'.',workspaceIsolation:'git-worktree',verifyRecipeIds:['verify'],releaseProfile:{label:'RC B',reviewPaths:[],modules:[{name:'core',path:'product.ts',originProjectId:run.projectId}]}}});
  assert.equal(dependent.status,201,JSON.stringify(dependent.data));
  const stale=await f.api(endpoint,{body:{...body,expectedRevision:10}});assert.equal(stale.data.code,'MODULE_CHANGED');
  const published=await f.api(endpoint,{body});assert.equal(published.status,200,JSON.stringify(published.data));
  assert.deepEqual(published.data.impacted.map((rc:{label:string;state:string})=>[rc.label,rc.state]).sort(),[['RC B','pending'],['Team RC','tested']]);
  assert.equal((await f.api(endpoint,{body})).data.promotion.revision,1);
  assert.equal((await f.api(endpoint,{body:{...body,billDigest:'wrong'}})).data.code,'RC_CHANGED');
  const profile=dependent.data.releaseProfile,projectId=dependent.data.id;
  const conversation=await f.api('/api/conversations',{body:{projectId}});
  assert.equal(conversation.status,201,JSON.stringify(conversation.data));
  const started=await f.api('/api/conversations/'+conversation.data.id+'/messages',{body:{text:'Build and verify product.ts for the second RC.',mode:'mission',routeId:f.routes.planner.id,permissions:{write:true,commands:true,deploy:false}}});
  assert.equal(started.status,202,JSON.stringify(started.data));await f.app.orchestrator.idle(started.data.id);
  const other=f.app.store.require<Run>('run',started.data.id);
  const otherBill=other.verification?.deliveryBill;assert.ok(otherBill,JSON.stringify(other.error));
  assert.notEqual(otherBill.repositoryId,bill.repositoryId);assert.notEqual(otherBill.digest,bill.digest);
  assert.notEqual(otherBill.integrationTests[0].evidenceId,bill.integrationTests[0].evidenceId);
  assert.equal((await f.api(endpoint,{body})).data.impacted.find((p:{projectId:string})=>p.projectId===projectId).state,'tested');
  assert.equal((await f.api('/api/projects/'+projectId,{method:'PATCH',body:{releaseProfile:{...profile,reviewPaths:['product.ts']}}})).status,200);
  assert.equal((await f.api(endpoint,{body})).data.impacted.find((p:{projectId:string})=>p.projectId===projectId).state,'pending');

});

test('a positive review without reading the file on a critical candidate cannot reach verification',async t=>{
  const f=await missionFixture(t,{worktree:true,critical:true});
  const run=f.app.store.require<Run>('run',f.runId);
  assert.equal(run.status,'failed',JSON.stringify(run.error));assert.ok(!run.verification);
  assert.match(String(run.error),/leggere|revisione/iu);
  assert.deepEqual((await f.api('/api/projects/'+run.projectId+'/candidates')).data.items,[]);
});

test('a specifically requested UTF-8 file is one deliverable and documentation cannot substitute for a requested program',async t=>{
  const f=await missionFixture(t,{worktree:true});
  const run=f.app.store.require<Run>('run',f.runId),worktree=run.worktree!;
  const dir=path.join(f.workspace,worktree.workspace);
  await writeFile(path.join(dir,'module.txt'),'TEAM-READY\n');
  await writeFile(path.join(dir,'README.md'),'# Tracing\n');
  const goal='Implement the integration contract. Create a new UTF-8 file module.txt containing exactly TEAM-READY followed by LF.';
  const deliver=(text:string,files:string[])=>candidateOutput(f.config.targets[0],worktree.workspace,{...run,goal:text,tasks:[],worktree:{...worktree,changedFiles:files}},f.app.store,signal());
  assert.deepEqual((await deliver(goal,['module.txt'])).map(f=>f.path),['module.txt']);
  await assert.rejects(deliver(goal,['README.md']),/module.txt/);
  await assert.rejects(deliver('Create two files for the project.',['module.txt']),errorCode('DELIVERY_MISSING'));
  await assert.rejects(deliver('Create a game in C. Provide README.md as well.',['README.md']),errorCode('DELIVERY_MISSING'));
  const researchGoal='Cerca sul web esempi di tracing in Python. Poi crea un report Markdown nella cartella di lavoro.';
  await assert.rejects(deliver(researchGoal,['module.txt']),/Formati richiesti assenti.*markdown/iu);
  assert.deepEqual((await deliver(researchGoal,['README.md'])).map(f=>f.path),['README.md']);
});

test('one thread researches, patches and checks a file before the next model resumes from its receipts', async t => {
  const report = '# OpenTelemetry\n\nDocumentazione: https://opentelemetry.io/docs/\n';
  const section = '\n## Passo successivo\nConfigurare il tracciamento.\n';
  const sources = [{title:'OpenTelemetry',url:'https://opentelemetry.io/docs/',excerpt:'Public tracing documentation.'}];
  const opened=observedPageFixture(t,sources[0]!.url,'Actual tracing page used for the report.');
  const searches:string[] = [];
  const calls:string[] = [];
  const f = await fixture(t, {
    webSearch: async query => {
      searches.push(query);
      return {provider:'Documentation', observedAt:now(), query, sources};
    },
    completion: async request => {
      if (request.model.id === 'planner') {
        const previous = request.messages.find(message => message.content.startsWith('PREVIOUS TURN FILE RECEIPTS'));
        assert.ok(previous);
        assert.match(previous.content, /"path":"report.md","kind":"modified"/);
        assert.doesNotMatch(previous.content, /Report check passed/);
        return result('Il turno precedente ha modificato report.md.');
      }
      if (request.model.id === 'reviewer') return result('{"approved":true,"issues":[],"summary":"Report verificato."}');
      assert.equal(request.model.id, 'coder');
      const current = request.messages.findLast(message => message.role === 'user')?.content ?? '';
      const responses = request.messages.filter(message => message.role === 'tool');
      const call = (name:string, args:object) => {
        assert.ok(request.tools?.some(tool => tool.name === name));
        calls.push(name);
        return {...result(''),finishReason:'tool_calls',toolCalls:[{id:name,name,arguments:JSON.stringify(args)}]};
      };
      if (/^(?:USER OBJECTIVE:\n)?Cerca sul web/u.test(current)) {
        assert.match(current, /crea un report Markdown nella cartella di lavoro/u);
        assert.ok(request.messages.some(message => message.content.includes('WEB SEARCH EXCERPTS') && message.content.includes(sources[0]!.url)));
        if(!responses.length){const proposal=webPageProposal(request);return call(proposal.tool,proposal.arguments);}
        if(responses.length===1){assert.match(responses[0]!.content,/Actual tracing page/);return call('write_file',{path:'report.md',content:report});}
        return result('Report scritto e corredato di fonte.');
      }
      assert.match(current,/Modifica report\.md/u);
      assert.ok(request.messages.some(message => message.role === 'user' && message.content.includes('crea un report Markdown')));
      if (!responses.length) return call('read_file',{path:'report.md'});
      if (responses.length === 1) {
        const observed=JSON.parse(responses[0]!.content);
        assert.equal(observed.ok,true);
        assert.match(observed.output,/# OpenTelemetry/u);
        const hash=/SHA256 ([0-9a-f]{64})/u.exec(observed.output)?.[1];
        assert.ok(hash);
        return call('apply_patch',{path:'report.md',expectedSha256:hash,edits:[{before:report,after:report+section}]});
      }
      if (responses.length === 2) return call('run_command',{recipeId:'report-check'});
      assert.match(responses[2]!.content, /Report check passed/);
      return result('Sezione aggiunta e verificata.');
    },
  });
  f.config.targets[0]!.commands.push({id:'report-check',label:'Verifica il report',argv:[process.execPath,'-e',
    'const fs=require("node:fs"); if(fs.readFileSync("report.md","utf8")!==process.argv[1]) process.exit(1); console.log("Report check passed")',report + section]});
  f.project.verifyRecipeIds = [];
  f.app.store.put('project', f.project);
  const thread = '/api/conversations/' + f.conversation().id;
  const reportPath = path.join(f.workspace, 'report.md');
  const send = async (text:string) => {
    const response = await f.api(thread + '/messages', {body:{text,mode:'auto',routeId:f.routes.coder.id,useSelectedWorkspaceModel:true,maxIterations:1,permissions:{commands:true}}});
    assert.equal(response.status,202,JSON.stringify(response.data));
    assert.equal(response.data.mode,'mission');
    const runId = response.data.id;
    const pending = () => f.app.store.all<Approval>('approval').find(approval => approval.runId === runId && approval.status === 'pending');
    await eventually(() => Boolean(pending()) || f.app.store.require<Run>('run',runId).status === 'failed');
    assert.ok(pending(), f.app.store.require<Run>('run',runId).error);
    return {runId, approval:pending()!};
  };
  const approve = async ({runId,approval}:Awaited<ReturnType<typeof send>>, expected:string) => {
    assert.equal((await f.api('/api/approvals/'+approval.id,{body:{approved:true}})).status,200);
    await f.app.orchestrator.idle(runId);
    const run=f.app.store.require<Run>('run',runId);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.spec?.workspaceWriter,'tools');
    assert.equal(run.tasks.find(task => task.role==='coder')?.routeId,f.routes.coder.id);
    assert.equal(run.verificationPassed,true);
    assert.deepEqual(run.verification?.outputFiles?.map(file=>[file.path,file.sha256]),[
      ['report.md',createHash('sha256').update(expected).digest('hex')]
    ]);
    assert.equal(await readFile(reportPath,'utf8'),expected);
    return run;
  };
  const first=await send('Cerca sul web la documentazione OpenTelemetry, confronta le fonti e crea un report Markdown nella cartella di lavoro.');
  await assert.rejects(readFile(reportPath),{code:'ENOENT'});
  const researched=await approve(first,report);
  assert.equal(researched.webResearch?.sources[0]?.url,sources[0]!.url);
  assert.equal(researched.webResearch?.sources[0]?.retrieval,'page');
  assert.deepEqual(opened,[sources[0]!.url]);
  const second=await send('Modifica report.md aggiungendo una sezione sul follow-up ed esegui il controllo del report.');
  assert.equal(await readFile(reportPath,'utf8'),report);
  const updated=await approve(second,report+section);
  assert.equal(updated.webResearch,undefined);
  assert.deepEqual(searches,['la documentazione OpenTelemetry']);
  assert.deepEqual(calls,['open_web_source','write_file','read_file','apply_patch','run_command']);
  const edit = updated.operations?.find(operation => operation.kind === 'write');
  const command = updated.operations?.find(operation => operation.kind === 'command' && operation.label.includes('report-check'));
  assert.ok(edit?.evidenceId && command?.evidenceId);
  assert.deepEqual(edit.fileChanges,[{path:'report.md',kind:'modified'}]);
  const editEvidence = await f.api('/api/evidence/'+edit.evidenceId);
  const terminalEvidence = await f.api('/api/evidence/'+command.evidenceId);
  assert.equal(editEvidence.status,200);
  assert.equal(terminalEvidence.status,200);
  assert.equal(editEvidence.data.details.execution[0].patch.text,
    '--- a/report.md\n+++ b/report.md\n@@ -1,3 +1,6 @@\n # OpenTelemetry\n \n Documentazione: https://opentelemetry.io/docs/\n+\n+## Passo successivo\n+Configurare il tracciamento.\n');
  const terminal = terminalEvidence.data.details.execution[0].terminal;
  assert.equal(terminal.exitCode,0);
  assert.equal(terminal.cwd,f.workspace);
  assert.equal(terminal.output,'Report check passed\n');
  const followup = await f.api(thread+'/messages',{body:{routeId:f.routes.planner.id,text:'Che cosa è cambiato nel turno precedente?'}});
  assert.equal(followup.status,202);
  await f.app.orchestrator.idle(followup.data.id);
  const continued = f.app.store.require<Run>('run',followup.data.id);
  assert.equal(continued.status,'succeeded',continued.error);
  assert.equal(continued.tasks[0]?.routeId,f.routes.planner.id);
  assert.ok(continued.tasks[0]?.context?.sources.some(source => source.id === updated.id && source.included));
  assert.equal(await readFile(reportPath,'utf8'),report+section);
  const history=await f.api(thread);
  assert.deepEqual(history.data.messages.filter((message:Conversation['messages'][number])=>message.webResearch).map((message:Conversation['messages'][number])=>message.runId),[first.runId]);
});

test('model handoff recovers observed failures and follow-up diffs resolve server-owned lines', async t => {
  const calls: InferenceRequest[]=[];
  let evidenceId='';
  const f=await fixture(t,{completion:async request=>{
    calls.push(request);
    if (request.messages.some(m=>m.content.startsWith('Use YED1Z recorded conversation receipts through proposals.'))) {
      if (!request.messages.some(m=>m.content.includes('workspaceResult'))) return result(JSON.stringify({tool:'read_turn_evidence',arguments:{evidenceId}}));
      return result(JSON.stringify({answer:'Ho consultato la ricevuta.'}));
    }
    if (request.messages.some(m=>m.content==='Continua dal test fallito') && !request.messages.some(m=>m.role==='tool'))
      return {...result(''),toolCalls:[{id:'call-receipt',name:'read_turn_evidence',arguments:JSON.stringify({evidenceId})}]};
    return result('Risposta fixture.');
  }});
  const thread=f.conversation(), base='/api/conversations/'+thread.id;
  const initial=await f.api(base+'/messages',{body:{routeId:f.routes.coder.id,text:'Spiega il codice'}});
  await f.app.orchestrator.idle(initial.data.id);
  const old=f.app.store.require<Run>('run',initial.data.id);
  const patch='--- a/core.ts\n+++ b/core.ts\n@@ -1 +1,2 @@\n-old()\n+observed()\n+assert(true)\n';
  const proof=f.app.orchestrator.evidence(old,old.tasks[0],'test','Fixture verify',false,'failure on historical revision',{execution:[
    {kind:'verify',recipeId:'verify',exitCode:7,terminal:{command:'fixture verify',cwd:f.workspace,exitCode:7,output:'observed exit seven'}},
    {patch:{path:'core.ts',text:patch,truncated:false}}
  ]});
  evidenceId=proof.id;
  f.app.store.put('run',old);
  const resumed=await f.api(base+'/messages',{body:{text:'Continua dal test fallito',routeId:f.routes.reviewer.id}});
  assert.equal(resumed.status,202,JSON.stringify(resumed.data)); await f.app.orchestrator.idle(resumed.data.id);
  const resumedRun=f.app.store.require<Run>('run',resumed.data.id);
  assert.equal(resumedRun.status,'succeeded',resumedRun.error);
  assert.ok(calls[1]?.tools?.some(tool=>tool.name==='read_turn_evidence'));
  assert.ok(calls[1]?.messages.some(m=>m.content.includes('HISTORICAL WORKSPACE RECEIPTS') && m.content.includes('observed exit seven')));
  const delivered=calls.findLast(call=>call.messages.some(m=>m.role==='tool'))!;
  assert.equal(JSON.parse(delivered.messages.find(m=>m.role==='tool')!.content).exitCode,7);
  const select={evidenceId:proof.id,path:'core.ts',first:4,last:5,text:'forged client copy'};
  const quoted=await f.api(base+'/diff-selection',{body:select});
  assert.equal(quoted.status,201,JSON.stringify(quoted.data));
  const other=f.conversation();
  assert.equal((await f.api('/api/conversations/'+other.id+'/diff-selection',{body:select})).status,404);
  assert.equal((await f.api(base+'/diff-selection',{body:select,token:f.bob.token})).status,404);
  assert.equal((await f.api(base+'/diff-selection',{body:{...select,first:999,last:1000}})).status,400);
  const branch=await f.api(base+'/branch',{body:{messageId:old.sourceMessageId}});
  assert.equal((await f.api('/api/conversations/'+branch.data.id+'/diff-selection',{body:select})).status,404);
  const duplicates=await f.api(base+'/diff-selection',{body:select});
  assert.equal(duplicates.data.id,quoted.data.id);
  const foreign=await f.api('/api/conversations/'+other.id+'/messages',{body:{text:'Spiega',attachmentIds:[quoted.data.id],routeId:f.routes.planner.id}});
  assert.equal(foreign.data.code,'DIFF_SCOPE');
  const sent=await f.api(base+'/messages',{body:{text:'Spiega la selezione',attachmentIds:[quoted.data.id],routeId:f.routes.planner.id}});
  assert.equal(sent.status,202,JSON.stringify(sent.data)); await f.app.orchestrator.idle(sent.data.id);
  const actual=calls.at(-1)!.messages.find(m=>m.content.includes('recorded diff selection'))?.content;
  assert.ok(actual); assert.match(actual,/patchSha256/u); assert.match(actual,/\+observed\(\)/u);
  assert.match(actual,/\+assert\(true\)/u); assert.doesNotMatch(actual,/forged client copy/u);
  f.app.store.put('model',{...f.routes.planner,capabilities:['chat']});
  const local=await f.api(base+'/messages',{body:{text:'Riprendi dal test precedente',routeId:f.routes.planner.id}});
  await f.app.orchestrator.idle(local.data.id);
  const localRun=f.app.store.require<Run>('run',local.data.id);
  assert.equal(localRun.status,'succeeded',localRun.error);
  assert.match(localRun.summary??'',/Ho consultato la ricevuta/u);
  assert.ok(calls.at(-1)!.messages.some(m=>m.content.includes('workspaceResult') && m.content.includes('observed exit seven')));
  const candidateText='Git base: old\nCommit candidato: new\n\ndiff --git a/core.ts b/core.ts\n'+patch+'diff --git a/foo.ts b/foo.ts\n--- a/foo.ts\n+++ b/foo.ts\n@@ -1 +1 @@\n-old\n+other\n';
  const candidate=f.app.knowledge.addArtifact(f.alice.user,f.project.id,'candidate.patch',candidateText,'deliverable',old.id);
  old.worktree={state:'active',workspace:'candidate',sourceRepository:f.workspace,createdAt:now(),baseCommit:'old',reviewArtifactId:candidate.id};
  f.app.store.put('run',old);
  const quoteCandidate=await f.api(base+'/diff-selection',{body:{artifactId:candidate.id,first:8,last:9}});
  assert.equal(quoteCandidate.status,201,JSON.stringify(quoteCandidate.data));
  const quotedFile=f.app.knowledge.artifact(f.alice.user,quoteCandidate.data.id);
  assert.equal(JSON.parse(quotedFile.content).file,'core.ts');
  assert.equal((await f.api(base+'/diff-selection',{body:{artifactId:candidate.id,first:8,last:15}})).status,400);
  const current=f.app.store.require<Conversation>('conversation',thread.id);
  const priorScope=old.spec!.workspace;
  old.spec!.workspace='different';
  f.app.store.put('run',old);
  const moved=await f.api(base+'/messages',{body:{text:'Spiega la selezione',attachmentIds:[quoted.data.id],routeId:f.routes.planner.id}});
  assert.equal(moved.data.code,'DIFF_SCOPE');
  assert.equal(f.app.store.require<Conversation>('conversation',thread.id).messages.length,current.messages.length);
  old.spec!.workspace=priorScope; f.app.store.put('run',old);

});

test('follow-up HTTP queue waits for real direct-chat completion and reuses the ordinary admission path', async t => {
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => { entered=resolve; });
  const held = new Promise<void>(resolve => { release=resolve; });
  const f = await fixture(t,{completion:async () => { entered(); await held; return result('Fixture response'); }});
  t.after(() => release());
  const chat = f.conversation(), base = '/api/conversations/' + chat.id;
  const run = await f.api(base + '/messages',{body:{mode:'chat', text:'Explain integer arithmetic', routeId:f.routes.planner.id}});
  assert.equal(run.status,202); await started;
  const input = {mode:'chat', text:'Ciao', queue:{id:'next',afterRunId:run.data.id}};
  try {
    assert.equal((await f.api(base+'/messages',{body:input})).status,202);
    assert.deepEqual((await f.api(base+'/queue')).data.items.map((row:{text:string})=>row.text),['Ciao']);
    assert.equal((await f.api(base+'/queue',{token:f.bob.token})).status,404);
    assert.equal((await f.api(base+'/messages',{body:{text:'Ciao'},token:f.bob.token})).status,404);
    assert.equal((await f.api(base+'/queue/next',{method:'PATCH',body:{revision:1,text:'Grazie'}})).status,200);
    assert.equal((await f.api(base+'/queue/next')).data.text,'Grazie');
    assert.deepEqual((await f.api('/api/bootstrap',{token:f.bob.token})).data.followupQueues,{});
  } finally { release(); }
  await eventually(() => f.app.store.require<Conversation>('conversation',chat.id).messages.some(m=>m.role==='user'&&m.text==='Grazie'));
  assert.equal((await f.api(base+'/messages',{body:input})).status,202);
  assert.deepEqual((await f.api(base+'/queue')).data.items,[]);
  assert.equal(f.app.store.require<Conversation>('conversation',chat.id).messages.filter(m=>m.role==='user').length,2);
});

test('desktop project keeps a private folder per conversation through the editor terminal transport',async t=>{
  const f=await fixture(t);
  const home=path.join(f.root,'desktop-home'), sub=path.join(home,'work');
  await mkdir(sub,{recursive:true});
  assert.equal(desktopWorkingRoot('win32','C:\\Users\\Tester'),'C:\\Users');
  assert.equal(desktopWorkingRoot('linux',home),home);
  const original=process.env.HOME;
  process.env.HOME=home;
  t.after(()=>{if(original===undefined)delete process.env.HOME;else process.env.HOME=original;});
  const keys=['1'.repeat(64),'4'.repeat(64)],session='2'.repeat(32);
  const mount:EditorMount={...await selectedDirectory(home,true),deviceRoot:true,platform:'linux',
    host:'Desktop',device:'3'.repeat(64),keyDigest:createHash('sha256').update(keys[0]).digest('hex')};
  const opens=await Promise.all(keys.map(key=>f.api('/api/projects',{body:{name:'Computer',editorMountReuse:true,
    editorMount:{...mount,keyDigest:createHash('sha256').update(key).digest('hex')}}})));
  assert.deepEqual(opens.map(item=>item.status).sort(),[200,201]);
  const projectId=opens[0].data.id;assert.equal(opens[1].data.id,projectId);
  const winner=opens.findIndex(item=>item.status===201),key=keys[winner];
  const auth={key,session};
  const transport='/api/editor-workspaces/'+projectId;
  assert.equal((await f.api(transport+'/poll',{body:{key:keys[1-winner],session,wait:false}})).status,403);
  const legacy=await f.api('/api/projects',{body:{name:'PC',editorMount:{...mount,keyDigest:'d'.repeat(64)}}});
  assert.equal(legacy.status,409);
  assert.equal(f.app.store.all<Project>('project').filter(project=>project.editorFolder?.deviceRoot).length,1);
  assert.equal((await f.api(transport+'/poll',{body:{...auth,wait:false}})).status,200);
  const proof={key,sessionId:session,path:home,directoryIdentity:mount.directoryIdentity};
  const folder=await editorChatDirectory(mount,sub);
  const endpoint='/api/conversations/editor';
  const count=()=>f.app.store.all<Conversation>('conversation').length;
  const before=count();
  const login=await f.api('/api/login',{token:null,body:{token:f.alice.token},headers:{Origin:f.url}});
  const cookie=login.response.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await f.api(endpoint,{token:null,headers:{Cookie:cookie,Origin:f.url},body:{projectId,proof,folder}})).status,403);
  assert.equal((await f.api(endpoint,{body:{projectId,proof:{...proof,key:keys[1-winner]},folder}})).status,403);
  assert.equal((await f.api(endpoint,{body:{projectId,proof,folder:{...folder,path:f.root,workspace:'..'}}})).status,409);
  assert.equal((await f.api(endpoint,{body:{projectId,proof,folder:{...folder,rootIdentity:'a'.repeat(64)}}})).status,409);
  assert.equal(count(),before);
  const created=await f.api(endpoint,{body:{projectId,proof,folder,editorChatFolder:{path:f.root}}});
  assert.equal(created.status,201,JSON.stringify(created.data));
  assert.deepEqual(created.data.editorChatFolder,folder);
  const first=created.data.id;
  assert.deepEqual(f.app.store.require<Conversation>('conversation',first).editorChatFolder,folder);
  const second=(await f.api('/api/conversations',{body:{projectId,editorChatFolder:folder}})).data.id;
  assert.equal(f.app.store.require<Conversation>('conversation',second).editorChatFolder,undefined);
  const root=await f.api(endpoint,{body:{projectId,proof,folder:null,editorChatFolder:folder}});
  assert.equal(root.status,201);
  assert.equal(root.data.editorChatFolder,undefined);
  const scope='/api/conversations/'+first+'/editor-folder';
  assert.equal((await f.api(scope,{method:'PATCH',body:{proof,folder:{...folder,path:f.root,workspace:'..'}}})).status,409);
  for (const [thread,expected] of [[first,sub],[second,home]]) {
    const started=await f.api('/api/conversations/'+thread+'/messages',{body:{text:'Esegui pwd',mode:'auto',routeId:f.routes.planner.id,editorScope:proof}});
    assert.equal(started.status,202,JSON.stringify(started.data));
    assert.equal(started.data.spec.editorWorkspace.path,expected);
    const polled=await f.api(transport+'/poll',{body:auth});
    const job=polled.data.job as EditorJob;
    assert.equal(job.operation.kind,'inspect-terminal');
    const value=await executeEditorJob(mount,projectId,job,AbortSignal.timeout(3000),async()=>assert.fail('read only'));
    assert.ok('result' in value && value.result.ok && value.result.output.includes(expected),JSON.stringify(value));
    assert.equal((await f.api(transport+'/complete',{body:{...auth,jobId:job.id,value}})).status,200);
    await f.app.orchestrator.idle(started.data.id);
    assert.equal(f.app.store.require<Run>('run',started.data.id).status,'succeeded');
  }
  assert.equal((await f.api(scope,{method:'PATCH',body:{proof,folder:null}})).data.editorChatFolder,undefined);
  assert.equal((await f.api(scope,{method:'PATCH',body:{proof,folder}})).data.editorChatFolder.path,sub);
  await assert.rejects(editorChatDirectory(mount,f.root));
});

test('the terminal executes each conversation on its own registered server directory and rejects a replaced directory', async t => {
  const f = await fixture(t);
  const serverId = 'configured:fixture-target', child = path.join(f.workspace,'child');
  await mkdir(child);
  const created = await f.api('/api/projects',{body:{name:'Registered server project',serverId}});
  assert.equal(created.status,201,JSON.stringify(created.data));
  const open = async () => (await f.api('/api/conversations',{body:{projectId:created.data.id}})).data.id as string;
  const scoped = await open(), sibling = await open();
  const scopeUrl = '/api/conversations/'+scoped+'/workspace-scope';
  assert.equal((await f.api(scopeUrl,{method:'PATCH',body:{serverId,path:child}})).status,200);
  const send = async (chatId: string) => {
    const accepted = await f.api('/api/conversations/'+chatId+'/messages',{body:{text:'Esegui pwd',mode:'chat',routeId:f.routes.planner.id,editorScope:null}});
    assert.equal(accepted.status,202,JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    return f.app.store.require<Run>('run',accepted.data.id);
  };
  const narrow = await send(scoped), root = await send(sibling);
  assert.equal(narrow.status,'succeeded',narrow.error);assert.equal(root.status,'succeeded',root.error);
  assert.equal(narrow.tasks[0]?.actions?.find(action=>action.terminal)?.terminal?.cwd,child);
  assert.equal(root.tasks[0]?.actions?.find(action=>action.terminal)?.terminal?.cwd,f.workspace);
  await rename(child,child+'-old');await mkdir(child);
  const replaced = await send(scoped);
  assert.equal(replaced.status,'failed');assert.equal(replaced.errorCode,'WORKSPACE_CHANGED');
  assert.equal((await f.api(scopeUrl,{method:'PATCH',body:{path:null}})).status,200);
  assert.equal((await send(scoped)).spec?.workspace,'.');
});

test('a chat at the registered home lists the server and reads a public file beside a private legacy directory',async t=>{
  const observed:string[]=[];
  const f=await fixture(t,{completion:async request=>{
    const replies=request.messages.filter(message=>message.role==='tool');
    if (!request.tools?.some(tool=>tool.name==='list_files')) {
      assert.deepEqual(request.tools?.map(tool=>tool.name),['search_web','open_web_source']);
      return result('Terminale consultato.');
    }
    assert.ok(request.tools.some(tool=>tool.name==='read_file'));
    if (!replies.length) return {...result(''),finishReason:'tool_calls',toolCalls:[{id:'ls',name:'list_files',arguments:'{}'}]};
    const output=replies.at(-1)!.content;observed.push(output);
    assert.doesNotMatch(output,/closed-folder|secret-value/u);
    if (replies.length===1) {
      assert.match(output,/public\.txt/u);
      return {...result(''),finishReason:'tool_calls',toolCalls:[{id:'read',name:'read_file',arguments:'{"path":"public.txt"}'}]};
    }
    assert.match(output,/visible-value/u);return result('public.txt contiene visible-value.');
  }});
  await mkdir(path.join(f.workspace,'closed-folder'));
  await writeFile(path.join(f.workspace,'closed-folder','secret.txt'),'secret-value');
  await writeFile(path.join(f.workspace,'public.txt'),'visible-value');
  f.app.store.put('project',{...f.project,id:'closed-project',ownerId:f.bob.user.id,memberIds:[],visibility:'private',workspace:'closed-folder'});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  assert.equal(made.status,201,JSON.stringify(made.data));
  const send=async (text:string)=>{
    const accepted=await f.api('/api/conversations/'+made.data.conversation.id+'/messages',{body:{text,routeId:f.routes.coder.id}});
    assert.equal(accepted.status,202,JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    const run=f.app.store.require<Run>('run',accepted.data.id);assert.equal(run.status,'succeeded',run.error);return run;
  };
  const ls=await send('Esegui ls nel terminale');
  assert.equal(ls.tasks[0].actions?.[0].terminal?.output,'public.txt');
  const read = await send('Leggi public.txt nella cartella e dimmi il contenuto.');
  assert.equal(read.tasks[0].actions?.[0]?.output,'public.txt');
  assert.equal(read.tasks[0].actions?.[0]?.invocation,'list_files(directory=".")');
  assert.doesNotMatch(JSON.stringify(read.tasks[0].actions), /closed-folder|secret-value/);
  assert.equal(observed.length,2);
});

test('malformed optional web proposals do not displace verified server diagnostics',async t=>{
  let step = 0;
  const f = await fixture(t,{completion:async request=>{
    ++step;
    const tools = request.tools!.map(tool=>tool.name);
    assert.ok(tools.includes('read_file') && tools.includes('search_web'));
    assert.equal(tools.includes('open_web_source'),step<=2);
    if(step===2) assert.match(request.messages.at(-1)!.content,/public HTTPS URL/);
    if(step<=2) return {...result(''),toolCalls:[{id:'empty-'+step,name:'open_web_source',arguments:step===1 ? '{}' : '{'}]};
    if(step===3) {
      assert.match(request.messages.at(-1)!.content,/open_web_source.*unavailable/);
      return {...result(''),toolCalls:[{id:'local',name:'read_file',arguments:'{"path":"health.log"}'}]};
    }
    assert.match(request.messages.at(-1)!.content,/service-healthy/);
    return result('health.log riporta service-healthy. Nessuna pagina web letta.');
  }});
  await writeFile(path.join(f.workspace,'health.log'),'service-healthy');
  const made = await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const send = async (text:string) => {
    step=0;
    const started = await f.api('/api/conversations/'+made.data.conversation.id+'/messages',{body:{text,mode:'chat',routeId:f.routes.coder.id}});
    assert.equal(started.status,202,JSON.stringify(started.data));
    await f.app.orchestrator.idle(started.data.id);
    return f.app.store.require<Run>('run',started.data.id);
  };
  const run = await send('Verifica lo stato del servizio su questo server.');
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(step,4);
  assert.equal(run.webResearch,undefined);
  const receipts = f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id);
  assert.equal(receipts.filter(item=>item.title==='open_web_source' && !item.ok && item.details?.actionRejected).length,2);
  assert.ok(receipts.some(item=>item.title==='read_file' && item.ok && item.output.includes('service-healthy')));
  assert.match(f.app.store.require<Conversation>('conversation',run.conversationId).messages.at(-1)!.text,/service-healthy/);
  const required = await send('Verifica il servizio sul server e apri https://docs.example.org/status');
  assert.equal(step,4,required.error);
  assert.equal(required.errorCode,'WEB_SOURCE_NOT_OBSERVED',required.error);
});

test('a stale workspace shown to the user cannot admit, queue or rewrite a server turn', async t => {
  const f = await fixture(t);
  const serverId = 'configured:fixture-target';
  await mkdir(path.join(f.workspace, 'review'));
  const made = await f.api('/api/workbench/servers/'+encodeURIComponent(serverId)+'/conversations', {body:{routeId:f.routes.coder.id}});
  assert.equal(made.status,201);
  const chat = made.data.conversation as Conversation;
  const project = f.app.store.require<Project>('project', chat.projectId);
  const prefix = '/api/conversations/'+chat.id;
  const originalScope = conversationDestination(project, chat);
  const text = 'Spiega il significato di una media aritmetica.';
  const login = await f.api('/api/login', {token:null,body:{token:f.alice.token},headers:{Origin:f.url}});
  const headers = {Cookie:login.response.headers.get('set-cookie')!.split(';')[0],Origin:f.url};
  const missing = await f.api(prefix+'/messages',{token:null,headers,body:{text}});
  assert.equal(missing.status,428);
  assert.equal(missing.data.code,'WORKSPACE_REQUIRED');
  const admitted = await f.api(prefix+'/messages', {body:{text, routeId:f.routes.coder.id, expectedWorkspace:originalScope}});
  assert.equal(admitted.status,202);
  await f.app.orchestrator.idle(admitted.data.id);
  const patch = (body:Record<string,unknown>) => f.api(prefix+'/workspace-scope',{method:'PATCH',token:null,headers,body});
  const choose = {serverId,path:path.join(f.workspace,'review'),expectedWorkspace:originalScope};
  const unknown = await patch({...choose,targetId:project.targetId});
  assert.equal(unknown.status,400);
  assert.equal(unknown.data.code,'WORKSPACE_INPUT');
  const changed = await patch(choose);
  assert.equal(changed.status,200,JSON.stringify(changed.data));
  assert.equal(changed.data.serverScope.path,choose.path);
  for (const body of [choose,{path:null,expectedWorkspace:originalScope}]) {
    const stale = await patch(body);
    assert.equal(stale.status,409);
    assert.equal(stale.data.code,'WORKSPACE_CHANGED');
  }
  const history = f.app.store.require<Conversation>('conversation', chat.id);
  const rewrite = {messageId:history.messages[0].id, expectedLastMessageId:history.messages.at(-1)!.id, expectedHistoryRevision:history.historyRevision ?? 0};
  for (const [endpoint,options] of [
    ['/messages', {}], ['/messages', {queue:{id:'stale-destination',afterRunId:admitted.data.id}}], ['/rewrite', rewrite]
  ] as const) {
    const rejected = await f.api(prefix+endpoint, {body:{text, routeId:f.routes.coder.id, expectedWorkspace:originalScope, ...options}});
    assert.equal(rejected.status,409);
    assert.equal(rejected.data.code,'WORKSPACE_CHANGED');
  }
  assert.deepEqual(f.app.store.require<Conversation>('conversation',chat.id).messages,history.messages);
  assert.equal(f.app.followups.read(f.alice.user,chat.id).items.length,0);
  const currentScope = conversationDestination(project,changed.data);
  assert.notEqual(currentScope, originalScope);
  const accepted = await f.api(prefix+'/messages', {body:{text, routeId:f.routes.coder.id, expectedWorkspace:currentScope}});
  assert.equal(accepted.status,202);
  await f.app.orchestrator.idle(accepted.data.id);
  const reset = await patch({path:null,expectedWorkspace:currentScope});
  assert.equal(reset.status,200,JSON.stringify(reset.data));
  assert.equal(conversationDestination(project,reset.data),originalScope);
  assert.equal(f.app.store.require<Conversation>('conversation',chat.id).serverScope,undefined);
});

test('workspace capabilities follow grants and registered server scope, with inherited command recipes', async t => {
  const prompts: InferenceRequest[] = [];
  const f = await fixture(t,{completion:async request=>{prompts.push(request);return result('Contesto osservato.');}});
  await mkdir(path.join(f.workspace,'private'));
  await mkdir(path.join(f.workspace,'shared'));
  f.app.store.put('project',{...f.project,id:'private-descendant',ownerId:f.bob.user.id,memberIds:[],visibility:'private',workspace:'private'});
  f.config.targets[0]!.commands.push({id:'scope-proof',label:'Scope proof',argv:[process.execPath,'-e','require("node:fs").writeFileSync("scope-proof.txt",process.cwd())']});
  const made = await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  assert.equal(made.status,201,JSON.stringify(made.data));
  const endpoint = '/api/conversations/'+made.data.conversation.id;
  const send = async (text:string) => {
    const accepted=await f.api(endpoint+'/messages',{body:{text,mode:'chat',routeId:f.routes.coder.id}});
    assert.equal(accepted.status,202,JSON.stringify(accepted.data));
    await f.app.orchestrator.idle(accepted.data.id);
    return f.app.store.require<Run>('run',accepted.data.id);
  };
  const root = await send('Qual è il prossimo passo?');
  assert.equal(root.status,'succeeded',root.error);
  assert.equal(root.spec?.workspaceActions,undefined);
  assert.equal(root.spec?.workspaceActionRestriction,'private-descendants');
  assert.ok(prompts[0]!.tools?.some(tool=>tool.name==='read_file'));
  assert.ok(!prompts[0]!.tools?.some(tool=>tool.name==='write_file'));
  const changed=await f.api(endpoint+'/workspace-scope',{method:'PATCH',body:{serverId:'configured:fixture-target',path:path.join(f.workspace,'shared')}});
  assert.equal(changed.status,200,JSON.stringify(changed.data));
  const narrow = await send('Qual è il prossimo passo?');
  assert.equal(narrow.status,'succeeded',narrow.error);
  assert.equal(narrow.spec?.workspaceActions,true);
  assert.ok(prompts[1]!.tools?.some(tool=>tool.name==='write_file'));
  assert.ok(prompts[1]!.tools?.some(tool=>tool.name==='run_command'));
  const command = await f.api(endpoint+'/messages',{body:{text:'Esegui scope-proof nel workspace',routeId:f.routes.coder.id}});
  assert.equal(command.status,202,JSON.stringify(command.data));
  const proposal = () => f.app.store.all<Approval>('approval').find(item=>item.runId===command.data.id && item.status==='pending');
  await eventually(()=>!!proposal());
  await assert.rejects(readFile(path.join(f.workspace,'shared/scope-proof.txt')),{code:'ENOENT'});
  f.app.orchestrator.decide(f.alice.user,proposal()!.id,true);
  await f.app.orchestrator.idle(command.data.id);
  assert.equal(f.app.store.require<Run>('run',command.data.id).status,'succeeded');
  assert.equal(await readFile(path.join(f.workspace,'shared/scope-proof.txt'),'utf8'),path.join(f.workspace,'shared'));
  await assert.rejects(readFile(path.join(f.workspace,'scope-proof.txt')),{code:'ENOENT'});
});

for (const decision of ['approved','denied','expired'] as const) test('manual chat write after the old SSH deadline is '+decision, {timeout:15_000}, async t=>{
  const proposals = Promise.withResolvers<string>();
  const f = await fixture(t,{completion:async request=>{
    const observed = request.messages.find(item=>item.role==='tool');
    if (observed) {
      if (decision==='expired') {
        assert.match(observed.content,/approval window expired without a user decision/);
        assert.doesNotMatch(observed.content,/Respect the denial/);
      }
      return result('Ricevuta osservata.');
    }
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    return {...result(''),toolCalls:[{id:'one-file',name:'write_file',arguments:JSON.stringify({path:'decision.txt',content:'ok'})}]};
  }});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const emit = f.app.orchestrator.emit.bind(f.app.orchestrator);
  t.mock.method(f.app.orchestrator,'emit',(...args:Parameters<typeof emit>)=>{
    emit(...args);
    if (args[1]==='approval.created') proposals.resolve(String(args[3]?.approvalId));
  });
  const accepted=await f.api('/api/conversations/'+made.data.conversation.id+'/messages',
      {body:{text:'Crea il file decision.txt',mode:'chat',routeId:f.routes.coder.id,permissions:{write:false,commands:false}}});
  assert.equal(accepted.status,202);
  const key = await proposals.promise;
  const proposal = ()=>f.app.store.require<Approval>('approval',key);
  assert.equal(Date.parse(proposal().expiresAt)-Date.parse(proposal().createdAt),3_600_000);
  t.mock.timers.tick(660_000);
  assert.equal(proposal().status,'pending');
  await assert.rejects(readFile(path.join(f.workspace,'decision.txt')),{code:'ENOENT'});
  if (decision==='expired') t.mock.timers.tick(3_600_000-660_000);
  else f.app.orchestrator.decide(f.alice.user,key,decision==='approved');
  t.mock.timers.reset();
  await f.app.orchestrator.idle(accepted.data.id);
  const run = f.app.store.require<Run>('run',accepted.data.id);
  assert.equal(proposal().status,decision);
  assert.equal(run.operations?.length,1);
  assert.equal(f.app.orchestrator.approvalWaiters.size,0);
  assert.throws(()=>f.app.orchestrator.decide(f.alice.user,key,true),errorCode('EXPIRED'));
  const step = run.tasks[0]!.actions![0]!;
  if (decision==='approved') {
    assert.equal(step.status,'succeeded',run.error);
    assert.equal(await readFile(path.join(f.workspace,'decision.txt'),'utf8'),'ok');
  } else {
    assert.equal(step.status,decision);
    await assert.rejects(readFile(path.join(f.workspace,'decision.txt')),{code:'ENOENT'});
    if (decision==='expired') {
      assert.equal(proposal().decidedBy,undefined);
      assert.match(run.error ?? '',/approvazione scaduto/);
      assert.equal(f.app.store.require<Evidence>('evidence',step.evidenceId!).details?.approvalExpired,true);
    } else assert.equal(proposal().decidedBy,f.alice.user.id);
  }
});

test('a direct chat verifies directory, write, read, patch and command through manual approvals', async t => {
  const contents='first\n', hash=createHash('sha256').update(contents).digest('hex');
  const sequence=[
    {name:'create_directory',arguments:{path:'result'}},
    {name:'write_file',arguments:{path:'result/note.txt',content:contents}},
    {name:'read_file',arguments:{path:'result/note.txt'}},
    {name:'apply_patch',arguments:{path:'result/note.txt',expectedSha256:hash,edits:[{before:'first',after:'verified'}]}},
    {name:'run_command',arguments:{recipeId:'effect-proof'}}
  ];
  const f=await fixture(t,{completion:async request=>{
    const observed=request.messages.filter(message=>message.role==='tool');
    if(observed.length===sequence.length)return result('Operazioni osservate.');
    if(observed.length===3)assert.match(observed[2]!.content,new RegExp(hash));
    const call=sequence[observed.length]!;
    return {...result(''),toolCalls:[{id:'step-'+observed.length,name:call.name,arguments:JSON.stringify(call.arguments)}]};
  }});
  f.config.targets[0]!.commands.push({id:'effect-proof',label:'Verify exact bytes',argv:[process.execPath,'-e',
    'const f=require("node:fs");if(f.readFileSync("result/note.txt","utf8")!=="verified\\n")process.exit(4);f.writeFileSync("result/verified.txt","yes\\n");console.log("verified exact bytes")']});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  assert.equal(made.status,201);
  const accepted=await f.api('/api/conversations/'+made.data.conversation.id+'/messages',
    {body:{text:'Prepara e verifica il risultato concordato.',mode:'chat',routeId:f.routes.coder.id,permissions:{write:false,commands:false,deploy:false}}});
  assert.equal(accepted.status,202,JSON.stringify(accepted.data));
  assert.deepEqual(accepted.data.permissions,{write:false,commands:false,deploy:false});
  const approved=new Set<string>();
  const end=Date.now()+10000;
  while(!['succeeded','failed','cancelled'].includes(f.app.store.require<Run>('run',accepted.data.id).status)) {
    assert.ok(Date.now()<end,'Action loop must settle.');
    const pending=f.app.store.all<Approval>('approval').filter(item=>item.runId===accepted.data.id && item.status==='pending');
    for(const proposal of pending) {
      assert.ok(!approved.has(proposal.id));
      approved.add(proposal.id);
      f.app.orchestrator.decide(f.alice.user,proposal.id,true);
    }
    await new Promise(resolve=>setTimeout(resolve,5));
  }
  await f.app.orchestrator.idle(accepted.data.id);
  const run=f.app.store.require<Run>('run',accepted.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(approved.size,4);
  assert.equal(run.operations?.length,4);
  assert.ok(run.operations?.every(operation=>operation.state==='succeeded'));
  assert.equal(await readFile(path.join(f.workspace,'result/note.txt'),'utf8'),'verified\n');
  assert.equal(await readFile(path.join(f.workspace,'result/verified.txt'),'utf8'),'yes\n');
  const receipts=run.tasks[0]!.evidenceIds.map(key=>f.app.store.require<Evidence>('evidence',key)).filter(item=>item.kind==='tool');
  assert.deepEqual(receipts.map(item=>item.title),sequence.map(item=>item.name));
  assert.ok(receipts.every(item=>item.ok && item.details?.action));
  assert.ok(run.tasks[0]!.actions?.some(action=>action.terminal?.exitCode===0));
});

test('one authorized server turn records each write and the following turn honors reduced team ceilings', async t => {
  const writes = 40;
  const limits = {maxTasks:1,maxParallel:1,maxModelCalls:4,maxOutputTokens:2048,maxDurationMs:60000};
  let index = 0;
  const f = await fixture(t,{completion:async request=>{
    const current = index++;
    if (current === writes) return result('File salvati.');
    const reading = current > writes;
    const path = `note-${reading ? current - writes - 1 : current}.txt`;
    const name = reading ? 'read_file' : 'write_file';
    if (reading && current === writes + limits.maxModelCalls) {
      // Intentionally ignore the coordinator's last-call instruction below.
      assert.deepEqual(request.tools,[]);
      assert.ok(request.messages.some(m=>m.content.includes('Final answer only')));
    } else assert.ok(request.tools?.some(tool => tool.name === name));
    const args = reading ? {path} : {path,content:'fixture ' + current};
    return {...result(''),finishReason:'tool_calls',toolCalls:[{id:'step-'+current,name,arguments:JSON.stringify(args)}]};
  }});
  const made = await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const chat = made.data.conversation;
  const submit = async (text:string, write:boolean) => {
    const response = await f.api('/api/conversations/'+chat.id+'/messages',
      {body:{text,mode:'chat',routeId:f.routes.coder.id,permissions:{write,commands:false,deploy:false}}});
    assert.equal(response.status,202,JSON.stringify(response.data));
    await f.app.orchestrator.idle(response.data.id);
    return f.app.store.require<Run>('run',response.data.id);
  };
  const run = await submit('Prepara i file concordati.', true);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.operations?.filter(op=>op.kind==='write').length,writes);
  assert.equal(run.budget.callsUsed,writes+1);
  for (let i=0; i<writes; i++) assert.equal(await readFile(path.join(f.workspace,`note-${i}.txt`),'utf8'),'fixture '+i);
  const profile = await f.api('/api/projects/'+chat.projectId+'/team-profile',{method:'PUT',body:{
    expectedVersion:0, limits, roles:[{id:'analyst',name:'Analyst',authority:'read',modelRouteIds:[f.routes.coder.id]}]
  }});
  assert.equal(profile.status,200,JSON.stringify(profile.data));
  const limited = await submit('Controlla i file appena preparati.',false);
  assert.equal(limited.status,'failed');
  assert.equal(limited.tasks[0]?.actions?.length,limits.maxModelCalls-1);
  assert.equal(limited.errorCode,'BUDGET',limited.error);
  assert.equal(limited.maxParallel,1);
  assert.equal(limited.budget.maxOutputTokens,limits.maxOutputTokens);
  assert.equal(limited.budget.maxModelCalls,limits.maxModelCalls);
  assert.equal(limited.budget.callsUsed,limits.maxModelCalls);
  assert.equal(index,writes+1+limits.maxModelCalls);
  assert.equal(limited.budget.maxDurationMs,limits.maxDurationMs);
  assert.equal(f.app.store.require<Run>('run',run.id).budget.maxOutputTokens,67_108_864);
});

test('an operator can explicitly authorize automatic chat writes without authorizing release', async t => {
  const f=await fixture(t,{completion:async request=>request.messages.some(message=>message.role==='tool') ? result('File osservato.')
    : {...result(''),toolCalls:[{id:'authorized-write',name:'write_file',arguments:JSON.stringify({path:'automatic.txt',content:'approved scope\n'})}]}});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const accepted=await f.api('/api/conversations/'+made.data.conversation.id+'/messages',
    {body:{text:'Procedi con il risultato concordato.',mode:'chat',routeId:f.routes.coder.id,permissions:{write:true,commands:false,deploy:true}}});
  assert.equal(accepted.status,202);
  await f.app.orchestrator.idle(accepted.data.id);
  const run=f.app.store.require<Run>('run',accepted.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(run.permissions,{write:true,commands:false,deploy:false});
  assert.equal(await readFile(path.join(f.workspace,'automatic.txt'),'utf8'),'approved scope\n');
  assert.equal(f.app.store.all<Approval>('approval').filter(item=>item.runId===run.id).length,0);
  assert.ok(f.app.store.replay(f.alice.user.id).some(event=>event.runId===run.id && event.type==='approval.granted'));
});

test('revoking an operator while a chat write awaits approval prevents the effect', async t => {
  const f=await fixture(t,{completion:async()=>({...result(''),toolCalls:[{id:'pending-write',name:'write_file',arguments:JSON.stringify({path:'revoked.txt',content:'must not appear'})}]})});
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const accepted=await f.api('/api/conversations/'+made.data.conversation.id+'/messages',
    {body:{text:'Procedi con il risultato concordato.',mode:'chat',routeId:f.routes.coder.id}});
  assert.equal(accepted.status,202);
  const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.data.id && item.status==='pending');
  await eventually(()=>!!pending());
  f.app.store.put('user',{...f.alice.user,role:'member'});
  const decision=await f.api('/api/approvals/'+pending()!.id,{body:{approved:true}});
  assert.equal(decision.status,403,JSON.stringify(decision.data));
  f.app.orchestrator.control(f.alice.user,accepted.data.id,'cancel');
  await f.app.orchestrator.idle(accepted.data.id);
  await assert.rejects(readFile(path.join(f.workspace,'revoked.txt')),{code:'ENOENT'});
  assert.ok(!f.app.store.require<Run>('run',accepted.data.id).operations?.some(operation=>operation.state==='succeeded'));
});

test('interactive action turns serialize overlapping workspaces and release the lease on completion', async t => {
  let release!:()=>void;
  const held = new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  const f=await fixture(t,{completion:async()=>{if(++calls===1)await held;return result('Ready.');}});
  const create=async()=>{
    const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
    assert.equal(made.status,201);return made.data.conversation.id as string;
  };
  const one=await create(),two=await create();
  const send=(chat:string)=>f.api('/api/conversations/'+chat+'/messages',{body:{text:'Prepariamo il prossimo passo.',mode:'chat',routeId:f.routes.coder.id}});
  const first=await send(one);assert.equal(first.status,202);
  try {
    await eventually(()=>calls===1);
    const second=await send(two);assert.equal(second.status,202);
    await eventually(()=>f.app.store.require<Run>('run',second.data.id).phase==='Attesa del workspace per il turno');
    assert.equal(calls,1);
    release();
    await f.app.orchestrator.idle(first.data.id);
    await f.app.orchestrator.idle(second.data.id);
    assert.equal(calls,2);
    for(const entry of [first,second]) {
      const run=f.app.store.require<Run>('run',entry.data.id);
      assert.equal(run.status,'succeeded',run.error);
      assert.equal(run.spec?.resource?.path,f.workspace);
    }
  } finally {release();}
});

async function nativeChatSession(t:test.TestContext,completion:Completion,automaticCommands:boolean,scenario:'success'|'timeout'|'legacy'='success'){
  const shell=await (await import('../src/execution/editor-native-command.ts')).editorNativeShell();
  assert.ok(shell);
  const f=await fixture(t,{completion});
  const pc=path.join(f.root,'editor PC');await mkdir(pc);
  const key='c'.repeat(64),auth={key,session:'e'.repeat(32),nativeShell:shell,commandSandbox:null,...(automaticCommands&&{automaticCommands})};
  const mount:EditorMount={...await selectedDirectory(pc),platform:process.platform as EditorMount['platform'],host:'localPC',
    device:'a'.repeat(64),keyDigest:createHash('sha256').update(key).digest('hex')};
  const project=(await f.api('/api/projects',{body:{name:'Native PC',editorMount:mount,routes:{primary:f.routes.coder.id}}})).data;
  const chat=(await f.api('/api/conversations',{body:{projectId:project.id}})).data;
  const endpoint='/api/conversations/'+chat.id+'/messages',base='/api/editor-workspaces/'+project.id;
  const poll=async(wait:boolean)=>{
    const polled=await f.api(base+'/poll',{body:{...auth,wait}});
    assert.equal(polled.status,200);return polled.data.job as EditorJob;
  };
  await poll(false);
  const send=(text:string,permissions=false,automaticTurn?:string,queue?:{id:string;afterRunId:string},fullAccessGrantId?:string)=>f.api(endpoint,{body:{mode:'chat',routeId:f.routes.coder.id,text,queue,fullAccessGrantId,
    ...(permissions&&{permissions:{commands:true,write:true}}),
    editorScope:{key,sessionId:auth.session,path:pc,directoryIdentity:mount.directoryIdentity,automaticTurn}}});
  const perform=async(job:EditorJob)=>{
    let confirmed=false;
    const value=await executeEditorJob({...mount,nativeShell:shell},project.id,job,AbortSignal.timeout(6000),async()=>{
      assert.ok(job.approvalDigest);
      assert.equal(confirmed,false);
      assert.equal((await f.api(base+'/confirm',{body:{...auth,jobId:job.id}})).status,200);
      confirmed=true;
    });
    assert.ok('result' in value,JSON.stringify(value));
    assert.equal(confirmed,!!job.approvalDigest);
    if(scenario!=='success'&&job.approvalDigest){
      const observed=value.result.evidence.find(entry=>entry.kind==='process');
      assert.equal(observed?.timedOut,true);
      assert.equal(observed.nativeStopConfirmed,true);
      // Older editors sent no process-stop confirmation, even when the process had exited.
      if(scenario==='legacy')delete observed.nativeStopConfirmed;
    }
    assert.equal((await f.api(base+'/complete',{body:{...auth,jobId:job.id,value}})).status,200);
  };
  const commandTurn=async(runId:string,automaticTurn?:string)=>{
    const proposal=await poll(true);
    assert.equal(proposal.operation.kind,'process');assert.ok(proposal.operationId);
    assert.equal(proposal.approvalDigest,undefined);
    assert.equal(proposal.automaticTurn,undefined);
    const proof=()=>readFile(path.join(pc,'proof.txt'),'utf8').catch(error=>{assert.equal(error.code,'ENOENT');return undefined;});
    const before=await proof();
    await perform(proposal);
    const approvals=()=>f.app.store.all<Approval>('approval').filter(a=>a.runId===runId);
    if(!automaticTurn){
      const pending=()=>approvals().find(a=>a.status==='pending');
      await eventually(()=>!!pending());
      assert.match(pending()!.detail,/senza isolamento/);
      f.app.orchestrator.decide(f.alice.user,pending()!.id,true);
    }
    const approved=await poll(true);
    if(automaticTurn)assert.equal(approvals().length,0);
    assert.equal(approved.operationId,proposal.operationId);
    assert.ok(approved.approvalDigest);
    assert.equal(!!approved.consentMs,!automaticTurn);
    assert.deepEqual(approved.automaticTurn,automaticTurn?{id:automaticTurn,runId,conversationId:chat.id}:undefined);
    assert.equal(await proof(),before,'No command executes before editor confirmation');
    await perform(approved);
  };
  return {f,send,commandTurn,perform,poll,auth,chat,base,pc};
}

test('Full Access runs successive workspace scripts with the current PC proof and no extra approval',async t=>{
  const queue=[
    {executable:process.execPath,args:['-e','console.log(require("fs").readdirSync("suburban").join())']},
    {executable:process.execPath,args:['-e','console.log(require("fs").readdirSync("roads").join())']}
  ];
  const {f,pc,chat,send,commandTurn}=await nativeChatSession(t,async ()=>{
    const command=queue.shift();
    return command ? {...result(''),toolCalls:[{id:'assets-pc-'+queue.length,name:'run_command',arguments:JSON.stringify({
      ...command,cwd:'map/assets'
    })}],finishReason:'tool_calls'} : result('Verificati gli asset.');
  },true);
  for(const name of ['suburban','roads']){
    const dir=path.join(pc,'map','assets',name);
    await mkdir(dir,{recursive:true});await writeFile(path.join(dir,name+'.glb'),'sample');
  }
  const project=f.app.store.require<Project>('project',chat.projectId);
  const grant=await f.api('/api/conversations/'+chat.id+'/full-access',{body:{
    confirm:true,durationMinutes:'always',expectedWorkspace:conversationDestination(project,chat)
  }});
  assert.equal(grant.status,200,JSON.stringify(grant.data));
  const turn='b'.repeat(32);
  const start=await send('Controlla con due comandi gli asset in map/assets.',true,turn,undefined,grant.data.grant.id);
  assert.equal(start.status,202,JSON.stringify(start.data));
  await commandTurn(start.data.id,turn);
  await commandTurn(start.data.id,turn);
  await f.app.orchestrator.idle(start.data.id);
  const run=f.app.store.require<Run>('run',start.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(run.operations?.map(op=>op.fullAccessApproved),[true,true]);
  const actions=run.tasks[0].actions?.filter(a=>a.terminal);
  assert.match(actions?.[0]?.terminal?.output??'',/suburban\.glb/);
  assert.match(actions?.[1]?.terminal?.output??'',/roads\.glb/);
});

test('unattended Full Access reuses the editor grant but requires a fresh authenticated proof for each turn',{timeout:25_000},async t=>{
  const queue:{executable:string;args:string[]}[]=[];
  let sequence=0;
  const prompts:string[]=[];
  const {f,pc,chat,send,commandTurn}=await nativeChatSession(t,async request=>{
    const command=queue.shift();
    if(command)prompts.push(request.messages.filter(m=>m.role==='system').map(m=>m.content).join('\n'));
    return command ? {...result(''),toolCalls:[{id:'unattended-'+(++sequence),name:'run_command',
      arguments:JSON.stringify(command)}],finishReason:'tool_calls'} : result('Verifica conclusa.');
  },true);
  await gitFixture(pc,'init');
  const file=path.join(pc,'proof.txt');
  await writeFile(file,'editor fixture');
  const project=f.app.store.require<Project>('project',chat.projectId);
  const endpoint='/api/conversations/'+chat.id+'/full-access';
  const issued=await f.api(endpoint,{body:{confirm:true,durationMinutes:60,commandPolicy:'unattended-v1',
    expectedWorkspace:conversationDestination(project,chat)}});
  assert.equal(issued.status,200,JSON.stringify(issued.data));
  const grant=issued.data.grant;
  assert.equal(grant.commandPolicy,'unattended-v1');
  assert.equal(grant.serverExecution,undefined);
  const check=async(turn:string,command:{executable:string;args:string[]})=>{
    queue.push(command);
    const started=await send('Controlla il progetto con il comando di verifica '+(sequence+1)+'.',true,turn,undefined,grant.id);
    assert.equal(started.status,202,JSON.stringify(started.data));
    await commandTurn(started.data.id,turn);
    await f.app.orchestrator.idle(started.data.id);
    const run=f.app.store.require<Run>('run',started.data.id);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.fullAccess?.grantId,grant.id);
    assert.equal(run.fullAccess?.commandPolicy,'unattended-v1');
    assert.match(prompts.at(-1)!,/current trusted VS Code session/i);
    assert.match(prompts.at(-1)!,/no further command approval/i);
    assert.doesNotMatch(prompts.at(-1)!,/ask before installing|separate system installation|new system dependencies require/i);
    assert.equal(run.spec?.editorWorkspace?.automaticTurn,undefined);
    assert.deepEqual(run.operations?.map(op=>op.fullAccessApproved),[true]);
    assert.deepEqual(f.app.store.all<Approval>('approval').filter(a=>a.runId===run.id),[]);
    return run.tasks[0].actions?.find(a=>a.terminal)?.terminal?.output?.trim();
  };
  const turn='b'.repeat(32);
  assert.equal(await check(turn,{executable:process.platform==='win32'?'git.exe':'git',args:['hash-object','--no-filters',file]}),
    await gitFixture(pc,'hash-object','--no-filters',file));
  const replay=await send('Riprova con il permesso precedente.',true,turn,undefined,grant.id);
  assert.equal(replay.status,409);
  assert.equal(replay.data.code,'EDITOR_AUTOMATIC');
  // Node only prints the arguments. There is no package manager or external request.
  assert.equal(await check('c'.repeat(32),{executable:process.execPath,args:[
    '-e','console.log(process.argv.slice(1).join(" "))','npm','install','-g','fixture-only'
  ]}),'npm install -g fixture-only');
  assert.equal((await f.api(endpoint,{method:'DELETE',body:{grantId:grant.id}})).status,200);
  const revoked=await send('Controlla lo stato.',true,'d'.repeat(32),undefined,grant.id);
  assert.equal(revoked.status,403);
  assert.equal(revoked.data.code,'FULL_ACCESS_INVALID');
  assert.equal(await readFile(file,'utf8'),'editor fixture');
});

test('Full Access retrieves a retired command receipt and suppresses a replay after compaction',{timeout:20000},async t=>{
  let round=0, first='';
  const commands=['one','two'].map(value=>({executable:process.execPath,args:['-e',
    'require("node:fs").appendFileSync("observed.log","'+value+' ");console.log("result-'+value+'")']}));
  const {f,pc,chat,send,commandTurn}=await nativeChatSession(t,async request=>{
    const tool=(name:string,args:unknown):InferenceResult=>({...result(''),finishReason:'tool_calls',
      toolCalls:[{id:'step-'+round,name,arguments:JSON.stringify(args)}]});
    const last=()=>JSON.parse(request.messages.findLast(m=>m.role==='tool')!.content);
    round++;
    if(round<=2){
      if(round===2) first=last().evidenceId;
      return {...tool('run_command',commands[round-1]),providerMetadata:{
        kind:'openai-responses',profileId:'fixture',accountId:'fixture',endpoint:'fixture',model:'fixture',
        items:[{type:'reasoning',encrypted_content:'x'.repeat(43000)}]}};
    }
    if(round===3){
      assert.match(first,/^ev_/);
      assert.ok(request.messages.some(m=>m.role==='system' && m.content.includes('PARTIAL TOOL HISTORY') && m.content.includes(first)));
      assert.ok(!request.messages.some(m=>m.toolCallId==='step-1'));
      assert.ok(request.tools?.some(t=>t.name==='read_turn_evidence'));
      return tool('read_turn_evidence',{evidenceId:first});
    }
    if(round===4){
      assert.equal(last().id,first);
      assert.match(last().output,/result-one/);
      return tool('run_command',commands[0]);
    }
    assert.equal(last().notRepeated,true);
    assert.equal(last().evidenceId,first);
    return result('Entrambi i comandi sono stati verificati.');
  },true);
  const project=f.app.store.require<Project>('project',chat.projectId);
  const grant=await f.api('/api/conversations/'+chat.id+'/full-access',{body:{
    confirm:true,durationMinutes:'always',expectedWorkspace:conversationDestination(project,chat)
  }});
  assert.equal(grant.status,200);
  const turn='b'.repeat(32);
  const start=await send('Esegui due comandi e verifica le ricevute.',true,turn,undefined,grant.data.grant.id);
  assert.equal(start.status,202);
  await commandTurn(start.data.id,turn);
  await commandTurn(start.data.id,turn);
  await f.app.orchestrator.idle(start.data.id);
  const run=f.app.store.require<Run>('run',start.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(round,5);
  assert.equal(run.operations?.length,2);
  assert.equal(await readFile(path.join(pc,'observed.log'),'utf8'),'one two ');
  assert.ok(f.app.store.replay(f.alice.user.id).some(event=>event.runId===run.id && event.type==='tool.replay_skipped'));
});

test('Full Access verifies nested Git status and history without additional PC prompts',async t=>{
  const queue=[['-C','repo','status','--short'],['-C','repo','log','-3','--oneline']];
  const {f,pc,chat,send,commandTurn}=await nativeChatSession(t,async ()=>{
    const args=queue.shift();
    return args ? {...result(''),toolCalls:[{id:'git-pc-'+queue.length,name:'run_command',arguments:JSON.stringify({
      executable:process.platform==='win32'?'git.exe':'git',args,cwd:'.'
    })}],finishReason:'tool_calls'} : result('Verificati stato e storico.');
  },true);
  const repo=path.join(pc,'repo');await mkdir(repo);
  await gitFixture(repo,'init');
  await gitFixture(repo,'commit','--allow-empty','-m','Initial sample');
  await writeFile(path.join(repo,'proof.txt'),'sample');
  const project=f.app.store.require<Project>('project',chat.projectId);
  const grant=await f.api('/api/conversations/'+chat.id+'/full-access',{body:{
    confirm:true,durationMinutes:'always',expectedWorkspace:conversationDestination(project,chat)
  }});
  assert.equal(grant.status,200,JSON.stringify(grant.data));
  const turn='9'.repeat(32);
  const start=await send('Esegui git status e git log nella cartella repo.',true,turn,undefined,grant.data.grant.id);
  assert.equal(start.status,202,JSON.stringify(start.data));
  await commandTurn(start.data.id,turn);
  await commandTurn(start.data.id,turn);
  await f.app.orchestrator.idle(start.data.id);
  const run=f.app.store.require<Run>('run',start.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(run.operations?.map(op=>op.fullAccessApproved),[true,true]);
  const actions=run.tasks[0].actions?.filter(a=>a.terminal);
  assert.match(actions?.[0]?.terminal?.output??'',/proof\.txt/);
  assert.match(actions?.[1]?.terminal?.output??'',/Initial sample/);
});

for(const query of [
  {label:'search',args:['grep','-n','-I','-i','-E','searchTarget|alternateTarget','--','*.txt'],expected:/tracked\.txt:2:SearchTarget/},
  {label:'status',args:['status','--short','--ignored=matching','--','src/core','src/widgets','sample*'],expected:/!! sample\.tmp/},
  {label:'check-ignore',args:['check-ignore','-v','--','src/core/foo.ts','sample.tmp'],expected:/\.gitignore:1:\*\.tmp\s+sample\.tmp/}
]) for (const mode of ['Manual','Automatic','Full Access'] as const) test(
  mode+' editor Git '+query.label+' requires '+(mode==='Full Access'?'only the current turn proof':'explicit approval'), {timeout:20000}, async t=>{
  const full=mode==='Full Access',automatic=mode!=='Manual';
  let requested=false;
  const {f,pc,chat,send,commandTurn}=await nativeChatSession(t,async ()=>{
    if(requested)return result('Ricerca completata.');
    requested=true;
    return {...result(''),toolCalls:[{id:'git-search',name:'run_command',arguments:JSON.stringify({
      executable:process.platform==='win32'?'git.exe':'git',
      args:query.args,cwd:'.'
    })}],finishReason:'tool_calls'};
  },true);
  await gitFixture(pc,'init');
  await writeFile(path.join(pc,'.gitignore'),'*.tmp\n');
  await writeFile(path.join(pc,'sample.tmp'),'ignored');
  await writeFile(path.join(pc,'tracked.txt'),'header\nSearchTarget\n');
  await gitFixture(pc,'add','--','tracked.txt');
  const project=f.app.store.require<Project>('project',chat.projectId);
  const grant=full ? await f.api('/api/conversations/'+chat.id+'/full-access',{body:{
    confirm:true,durationMinutes:60,expectedWorkspace:conversationDestination(project,chat)
  }}) : undefined;
  if(full)assert.equal(grant?.status,200);
  const turn=automatic?'c'.repeat(32):undefined;
  const start=await send('Esegui git '+query.args[0]+'.',automatic,turn,undefined,grant?.data.grant.id);
  assert.equal(start.status,202,JSON.stringify(start.data));
  // Automatic supplies the same editor proof, but this operation still requires explicit review there.
  await commandTurn(start.data.id,full?turn:undefined);
  await f.app.orchestrator.idle(start.data.id);
  const run=f.app.store.require<Run>('run',start.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.permissions.commands,automatic);
  assert.deepEqual(run.operations?.map(op=>!!op.fullAccessApproved),[full]);
  assert.deepEqual(f.app.store.all<Approval>('approval').filter(a=>a.runId===run.id).map(a=>a.status),full?[]:['approved']);
  assert.match(run.tasks[0].actions?.find(a=>a.terminal)?.terminal?.output??'',query.expected);
});

async function nativeChatTurn(t:test.TestContext,scenario:'success'|'timeout'|'legacy',consent:'manual'|'permissions'|'automatic'='manual'){
  const calls:InferenceRequest[]=[];
  const timeout=scenario!=='success';
  const grant=consent==='automatic'?'a'.repeat(32):undefined;
  const twoCommands=!!grant&&!timeout;
  const script='console.log("checked",process.cwd());require("fs").appendFileSync("proof.txt","checked")'+
    (timeout?';setInterval(()=>{},1000)':'');
  const commands=[{id:'workspace-check',script}];
  if(twoCommands)commands.push({id:'workspace-second',script:'require("fs").appendFileSync("proof.txt","second")'});
  // Simulate an identical command with a different call ID after the partial result.
  if(scenario==='timeout')commands.push({id:'workspace-retry',script});
  let answer=timeout?'Il comando è scaduto dopo il controllo parziale.':'Controllo completato.';
  const {f,send,poll,commandTurn,auth,base,pc}=await nativeChatSession(t,async request=>{
    calls.push(request);
    const command=commands.shift();
    if(!command)return result(answer);
    return {...result(''),toolCalls:[{id:command.id,name:'run_command',arguments:JSON.stringify({
      executable:process.execPath,args:['-e',command.script],...(timeout&&{timeoutMs:1000})
    })}],finishReason:'tool_calls'};
  },consent!=='manual',scenario);
  const start=await send('Controlla la directory tramite un comando Node.',consent!=='manual',grant);
  assert.equal(start.status,202,JSON.stringify(start.data));
  await commandTurn(start.data.id,grant);
  if(twoCommands)await commandTurn(start.data.id,grant);
  await f.app.orchestrator.idle(start.data.id);
  const run=f.app.store.require<Run>('run',start.data.id);
  const action=run.tasks[0].actions?.[0];
  assert.ok(action?.terminal);
  assert.equal(action.terminal.cwd,pc);
  assert.match(action.terminal.output??'',/checked/);
  assert.equal(await readFile(path.join(pc,'proof.txt'),'utf8'),twoCommands?'checkedsecond':'checked');
  await assert.rejects(stat(path.join(f.workspace,'proof.txt')),{code:'ENOENT'});
  const continueChat=async()=>{
    answer='Chat disponibile.';
    if(twoCommands)commands.push({id:'workspace-followup',script});
    const next=await send(twoCommands?'Ripeti il primo controllo.':'Rispondi brevemente.');
    assert.equal(next.status,202,JSON.stringify(next.data));
    if(twoCommands)await commandTurn(next.data.id);
    await f.app.orchestrator.idle(next.data.id);
    const resumed=f.app.store.require<Run>('run',next.data.id);
    assert.equal(resumed.status,'succeeded',resumed.error);
    assert.deepEqual(resumed.permissions,{commands:false,write:false,deploy:false});
    if(twoCommands)assert.equal(await readFile(path.join(pc,'proof.txt'),'utf8'),'checkedsecondchecked');
  };
  const disconnect=async()=>{
    assert.equal((await f.api(base+'/disconnect',{body:auth})).status,200);
  };
  const reconnect=async()=>{
    auth.session='d'.repeat(32);
    await poll(false);
  };
  return {f,run,action,calls,send,continueChat,disconnect,reconnect};
}

test('native chat command needs a fresh editor confirmation and returns the actual terminal receipt over HTTP',{timeout:20000},async t=>{
  const {run,action,calls}=await nativeChatTurn(t,'success');
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(action.terminal?.exitCode,0);
  assert.ok(calls.some(c=>c.messages.some(m=>m.role==='tool'&&m.content.includes('checked'))));
});

test('automatic native commands bind to one editor turn and the next request asks again',{timeout:20000},async t=>{
  const {f,run,calls,send,continueChat}=await nativeChatTurn(t,'success','automatic');
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(run.permissions,{commands:true,write:true,deploy:false});
  assert.equal(run.spec?.editorWorkspace?.automaticTurn,undefined);
  assert.deepEqual(run.operations?.map(op=>op.state),['succeeded','succeeded']);
  const approvals=f.app.store.replay(f.alice.user.id).filter(event=>event.runId===run.id&&event.type==='approval.granted');
  assert.deepEqual(approvals.map(event=>event.data?.source),['editor-turn','editor-turn']);
  assert.equal(calls.length,3);
  const replay=await send('Usa di nuovo lo stesso permesso.',true,'a'.repeat(32));
  assert.equal(replay.status,409);
  assert.equal(replay.data.code,'EDITOR_AUTOMATIC');
  await continueChat();
});

test('queued native commands keep their own automatic grant and editing a request restores manual approval',{timeout:20000},async t=>{
  let command=0;
  const {f,send,commandTurn,chat,pc}=await nativeChatSession(t,async request=>{
    if(request.messages.at(-1)?.role==='tool')return result('Controllo completato.');
    const id=String(++command);
    return {...result(''),toolCalls:[{id,name:'run_command',arguments:JSON.stringify({
      executable:process.execPath,args:['-e','require("fs").appendFileSync("proof.txt","'+id+'")']
    })}],finishReason:'tool_calls'};
  },true);
  const first=await send('Controlla la directory tramite un comando Node.');
  assert.equal(first.status,202);
  const queue=(id:string,grant:string)=>send('Controlla il file '+id,true,grant,{id,afterRunId:first.data.id});
  const grant='a'.repeat(32);
  assert.equal((await queue('unchanged',grant)).status,202);
  assert.equal((await queue('edited','b'.repeat(32))).status,202);
  const endpoint='/api/conversations/'+chat.id+'/queue';
  const edited='Controlla un altro file.';
  assert.equal((await f.api(endpoint+'/edited',{method:'PATCH',body:{revision:1,text:edited}})).status,200);
  await commandTurn(first.data.id);
  for(const [text,turn] of [['Controlla il file unchanged',grant],[edited,undefined]] as const){
    const admitted=()=>f.app.store.all<Run>('run').find(run=>run.goal===text);
    await eventually(()=>!!admitted());
    const run=admitted()!;
    assert.deepEqual(run.permissions,{commands:!!turn,write:!!turn,deploy:false});
    await commandTurn(run.id,turn);
    await f.app.orchestrator.idle(run.id);
    assert.equal(f.app.store.require<Run>('run',run.id).status,'succeeded');
  }
  assert.equal(await readFile(path.join(pc,'proof.txt'),'utf8'),'123');
  assert.deepEqual((await f.api(endpoint)).data.items,[]);
});

test('command permissions alone never skip manual editor approval',{timeout:20000},async t=>{
  const {run,action}=await nativeChatTurn(t,'success','permissions');
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.permissions.commands,false);
  assert.equal(action.terminal?.exitCode,0);
});

test('invalid automatic turn IDs and unnegotiated editor grants are rejected',async t=>{
  for(const [negotiated,permissions,turn] of [
    [false,true,'a'.repeat(32)],
    [true,true,'not-an-id'],
    [true,false,'a'.repeat(32)],
  ] as const){
    const {f,send}=await nativeChatSession(t,async()=>assert.fail('Invalid grants must be rejected before inference'),negotiated);
    const rejected=await send('Controlla la directory tramite un comando Node.',permissions,turn);
    assert.equal(rejected.status,409);
    assert.equal(rejected.data.code,'EDITOR_AUTOMATIC');
    assert.equal(f.app.store.all<Run>('run').length,0);
  }
});

async function checkNativeTimeout(t:test.TestContext,consent:'manual'|'automatic'){
  const {run,action,calls,continueChat}=await nativeChatTurn(t,'timeout',consent);
  assert.equal(run.status,'succeeded',run.error);
  assert.equal(run.operations?.length,1);
  assert.equal(run.operations[0].state,'failed');
  assert.equal(action.status,'failed');
  assert.equal(action.terminal?.outputTruncated,true);
  assert.equal(action.terminal?.interruption,'timeout');
  assert.equal(action.terminal?.nativeStopConfirmed,true);
  assert.equal(calls.length,3);
  const receipt=JSON.parse(calls[1].messages.find(m=>m.role==='tool'&&m.toolCallId==='workspace-check')!.content);
  assert.equal(receipt.ok,false);
  assert.equal(receipt.timedOut,true);
  assert.equal(receipt.nativeStopConfirmed,true);
  assert.equal(receipt.outputPartial,true);
  assert.match(receipt.output,/checked/);
  const retry=JSON.parse(calls[2].messages.find(m=>m.role==='tool'&&m.toolCallId==='workspace-retry')!.content);
  assert.equal(retry.notRepeated,true);
  assert.equal(retry.evidenceId,action.evidenceId);
  await continueChat();
}

test('confirmed native timeout keeps the partial receipt, suppresses replay and admits the next chat turn',{timeout:20000},t=>checkNativeTimeout(t,'manual'));
test('automatic native timeout retains editor confirmation and does not replay a failed command',{timeout:20000},t=>checkNativeTimeout(t,'automatic'));

test('legacy native timeout can be closed before reconciliation, which preserves the closed turn',{timeout:20000},async t=>{
  const {f,run,action,calls,continueChat,disconnect,reconnect}=await nativeChatTurn(t,'legacy');
  assert.equal(calls.length,1);
  assert.equal(action.status,'uncertain');
  assert.equal(action.terminal?.nativeStopConfirmed,undefined);
  const operation=run.operations?.[0];
  assert.equal(operation?.state,'uncertain');
  await disconnect();
  const closeTurn=()=>f.api('/api/runs/'+run.id+'/cancel',{body:{}});
  assert.equal((await closeTurn()).status,200);
  const saved=()=>f.app.store.require<Run>('run',run.id);
  assert.equal(saved().status,'cancelled');
  assert.equal(saved().operations?.[0].state,'uncertain');
  const reconcile=(executorStopped:boolean,note='Inspected proof.txt and confirmed the local executor stopped.')=>f.api('/api/runs/'+run.id+'/reconcile',{body:{
    operationId:operation.id,outcome:'applied',executorStopped,note
  }});
  assert.equal((await reconcile(false)).data.code,'EXECUTOR_STOP_REQUIRED');
  for(const note of ['bho','    1234567    ']){
    const invalid=await reconcile(true,note);
    assert.equal(invalid.status,400);
    assert.equal(invalid.data.code,'RECONCILIATION_NOTE');
    assert.equal(saved().operations?.[0].state,'uncertain');
  }
  assert.equal((await reconcile(true)).status,200);
  assert.equal(saved().operations?.[0].state,'reconciled');
  assert.equal(saved().status,'cancelled');
  assert.equal(calls.length,1);
  await reconnect();
  await continueChat();
});

test('a fresh editor chat can supersede an uncertain turn without replaying its native command',{timeout:20000},async t=>{
  const {f,run,action,calls,continueChat}=await nativeChatTurn(t,'legacy');
  assert.equal(run.status,'interrupted');
  assert.equal(calls.length,1);
  const proof=path.join(action.terminal!.cwd!,'proof.txt');
  await continueChat();
  assert.equal(calls.length,2);
  assert.equal(await readFile(proof,'utf8'),'checked');
  const previous=f.app.store.require<Run>('run',run.id);
  assert.equal(previous.status,'cancelled');
  assert.deepEqual(previous.operations,run.operations);
  assert.equal(previous.operations![0].state,'uncertain');
  assert.equal(previous.tasks[0].actions?.[0].status,'uncertain');
});

test('independent server reads continue while superseded writes keep the same resource quarantined',async t=>{
  let calls=0;
  const f=await fixture(t,{completion:async request=>{
    ++calls;
    if(calls===1)return {...result(''),toolCalls:[{id:'proof',name:'read_file',arguments:'{"path":"marker.txt"}'}],finishReason:'tool_calls'};
    const receipt=request.messages.find(m=>m.role==='tool'&&m.toolCallId==='proof');
    assert.match(receipt?.content??'',/marker-content/);
    return result('Contenuto verificato nel file marker.txt.');
  }});
  await writeFile(path.join(f.workspace,'marker.txt'),'marker-content');
  const made=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId:f.routes.coder.id}});
  const chat=made.data.conversation as Conversation;
  const project=f.app.store.require<Project>('project',chat.projectId);
  const prior=persistedRun(project,chat,f.routes.coder.id);
  prior.mode='chat';prior.status='interrupted';prior.errorCode='EXECUTION_UNCERTAIN';
  prior.spec=f.app.orchestrator.runSpec(project);
  prior.operations=[{id:'lost-effect',taskId:'old-task',kind:'write',label:'download_file',digest:'a'.repeat(64),state:'uncertain',startedAt:now()}];
  f.app.store.put('run',prior);
  const checkBlocked=()=>assert.rejects(f.app.orchestrator.assertWorkspaceWritable(project),errorCode('RESOURCE_QUARANTINED'));
  await checkBlocked();
  const accepted=await f.api('/api/conversations/'+chat.id+'/messages',{body:{text:'Qual è il prossimo passo per verificare il lavoro?',mode:'chat',routeId:f.routes.coder.id}});
  assert.equal(accepted.status,202,JSON.stringify(accepted.data));
  assert.notEqual(accepted.data.id,prior.id);
  await f.app.orchestrator.idle(accepted.data.id);
  const current=f.app.store.require<Run>('run',accepted.data.id);
  assert.equal(current.status,'succeeded',current.error);
  assert.deepEqual(current.tasks[0].actions?.map(action=>[action.title,action.status]),[['read_file · marker.txt','succeeded']]);
  assert.equal(calls,2);
  const previous=f.app.store.require<Run>('run',prior.id);
  assert.equal(previous.status,'cancelled');
  assert.deepEqual(previous.operations,prior.operations);
  await checkBlocked();
});

for (const full of [false,true]) test((full?'Full Access':'automatic')+' editor commands require a separate installation decision and never replay a denied install', {timeout:20000}, async t=>{
  let index=0;
  // An inert shell function stands in for the package manager. The test
  // never invokes an actual installer, even if the approval regresses.
  const {f,send,poll,perform,pc,chat}=await nativeChatSession(t,async request=>{
    if (++index>2) {
      assert.ok(request.messages.some(m=>m.role==='tool' && m.content?.includes('denied')));
      return result('Installazione rifiutata.');
    }
    return {...result(''),toolCalls:[{id:'package-'+index,name:'run_command',arguments:JSON.stringify({
      executable:'/bin/bash',args:['-c','brew() { printf simulated; }; brew install fake-tool > proof.txt']
    })}],finishReason:'tool_calls'};
  },true);
  const project=f.app.store.require<Project>('project',chat.projectId);
  const grant=full ? await f.api('/api/conversations/'+chat.id+'/full-access',{body:{
    confirm:true,durationMinutes:60,expectedWorkspace:conversationDestination(project,chat)
  }}) : undefined;
  if(full)assert.equal(grant?.status,200);
  const accepted=await send('Controlla se puoi usare lo strumento.',true,'b'.repeat(32),undefined,grant?.data.grant.id);
  assert.equal(accepted.status,202);
  const id=accepted.data.id;
  const proposal=await poll(true);
  assert.equal(proposal.operation.kind,'process');
  assert.equal(proposal.automaticTurn,undefined);
  await perform(proposal);
  const pending=()=>f.app.store.all<Approval>('approval').find(a=>a.runId===id && a.status==='pending');
  await eventually(()=>!!pending());
  assert.match(pending()!.title,/Conferma installazione/);
  assert.match(pending()!.detail,/brew install fake-tool/);
  f.app.orchestrator.decide(f.alice.user,pending()!.id,false);
  await f.app.orchestrator.idle(id);
  const run=f.app.store.require<Run>('run',id);
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(run.operations?.map(o=>o.state),['denied']);
  await assert.rejects(readFile(path.join(pc,'proof.txt')),{code:'ENOENT'});
});

test('a missing editor executable can be replaced without retrying the original process', {timeout:20000}, async t=>{
  let index=0;
  const {f,send,poll,perform,commandTurn,pc}=await nativeChatSession(t,async request=>{
    ++index;
    if (index>1) assert.ok(request.messages.some(m=>m.role==='tool' && m.content?.includes('executable_unavailable')));
    if (index===3) assert.ok(request.messages.some(m=>m.role==='tool' && m.content?.includes('notRepeated')));
    if (index===4) return result('Verifica completata con il programma alternativo.');
    const args=index===3 ? {executable:process.execPath,args:['-e','require("fs").writeFileSync("proof.txt","checked")']} :
      {executable:'qa-missing-tool-yed1z-2400',args:[index===1?'--version':'-v']};
    return {...result(''),toolCalls:[{id:'tool-'+index,name:'run_command',arguments:JSON.stringify(args)}],finishReason:'tool_calls'};
  },true);
  const token='c'.repeat(32);
  const accepted=await send('Controlla gli strumenti del PC e usa un’alternativa se serve.',true,token);
  assert.equal(accepted.status,202);
  const id=accepted.data.id;
  await perform(await poll(true));
  await commandTurn(id,token);
  await f.app.orchestrator.idle(id);
  const run=f.app.store.require<Run>('run',id);
  assert.equal(run.status,'succeeded',run.error);
  assert.deepEqual(run.operations?.map(o=>o.state),['failed','succeeded']);
  assert.equal(await readFile(path.join(pc,'proof.txt'),'utf8'),'checked');
});

test('legacy SSH download inspection binds the approval and retires a stopped chat without replay',async t=>{
  const {sshAssetHost}=await import('./ssh-asset-fixture.ts');
  const {RunnerJournal}=await import('../src/execution/runner-journal.ts');
  const {downloadPolicy,downloadApproval}=await import('../src/execution/download.ts');
  const {canonicalWorkspaceResource}=await import('../src/resource-quarantine.ts');
  const {root,target}=await sshAssetHost(t,['huggingface.co']);
  const f=await fixture(t,{completion:async()=>{throw new Error('No model call on recovery');}});
  f.app.config.targets.push(target);
  const local={...target,kind:'local' as const};
  const journal=new RunnerJournal(target.runnerStateDirectory!,[]);
  t.after(()=>journal.close());
  const workspace='inference/project';
  await mkdir(path.join(root,workspace,'packs'),{recursive:true});
  const project={...f.project,targetId:target.id,workspace};
  f.app.store.put('project',project);
  const host=f.app.orchestrator;
  const conversation=f.conversation();
  const run=persistedRun(project,conversation,f.routes.planner.id);
  run.mode='chat';
  run.status='interrupted';
  run.spec={...host.runSpec(project),workspaceActions:true,definitionDigest:'old-runner'};
  const key=id('op'),approvalId=id('apr');
  const download={kind:'download' as const,url:'https://huggingface.co/files/m.gguf',path:'packs/m.gguf',
      sha256:'1'.repeat(64),policyDigest:downloadPolicy(target)};
  const workspaceResource=await canonicalWorkspaceResource(local,workspace);
  journal.admit(key,local,workspace,download,workspaceResource,1);
  const old=journal.finish(key,undefined,new Error('connection lost'));
  old.runnerPid=2_147_483_647;
  old.resource=workspaceResource;
  journal.db.prepare('UPDATE receipts SET body=?,workspace_path=? WHERE operation_id=?').run(JSON.stringify(old),old.resource.path,key);
  const approval={...downloadApproval(target,workspace,download),id:approvalId,kind:'write' as const,ownerId:run.ownerId,
      projectId:run.projectId,runId:run.id,taskId:'previous-task',operationId:key,status:'approved' as const,createdAt:now(),expiresAt:now()};
  run.operations=[{id:key,taskId:approval.taskId,kind:'write',state:'uncertain',label:'download_file · '+download.path,
      startedAt:now(),digest:'d'.repeat(64),approvalIds:[approvalId],remoteOperationId:key,resource:await canonicalWorkspaceResource(target,workspace)}];
  conversation.messages.push({id:id('msg'),role:'assistant',runId:run.id,createdAt:now(),status:'error',text:'Prior notes',
      actions:[{id:key,title:'download_file',kind:'tool',status:'uncertain'}]});
  host.store.put('conversation',conversation);
  host.store.put('run',run);
  host.store.put('approval',{...approval,detail:approval.detail.replace('packs/m.gguf','other.gguf')});
  await host.checkInterruptedOperations([run]);
  assert.equal(journal.get(key)?.state,'uncertain');
  await assert.rejects(host.assertWorkspaceWritable(project),errorCode('RESOURCE_QUARANTINED'));
  host.store.put('approval',approval);
  await host.checkInterruptedOperations([run]);
  assert.equal(journal.get(key)?.reconciliation?.outcome,'not_applied');
  const observed=host.store.require<Run>('run',run.id);
  assert.equal(observed.status,'cancelled');
  assert.equal(observed.operations?.[0].reconciliation?.outcome,'not_applied');
  const previous=host.store.require<Conversation>('conversation',conversation.id).messages.at(-1)!;
  assert.equal(previous.text,'Prior notes');
  assert.equal(previous.actions?.[0].status,'failed');
  await host.assertWorkspaceWritable(project);
  assert.deepEqual(await import('node:fs/promises').then(fs=>fs.readdir(path.join(root,workspace,'packs'))),[]);
});

test('chat assigns distinct workspace snapshots to isolated agents and records a single ordered group receipt',async t=>{
  const assistants:InferenceRequest[]=[],parents:InferenceRequest[]=[];
  const questions=[
    {question:'Plan interfaces.',category:'planning',files:['design.md']},
    {question:'Suggest tests.',category:'testing',files:['helper.ts']}
  ];
  const f=await fixture(t,{completion:async input=>{
    if (!input.tools?.length) {
      assistants.push(input);
      return result('Proposta '+assistants.length);
    }
    parents.push(input);
    if (parents.length===1) return {...result(''),finishReason:'tool_calls',toolCalls:[
      {id:'group',name:'consult_agents',arguments:JSON.stringify({questions})},
      {id:'read',name:'read_file',arguments:JSON.stringify({path:'notes.md'})}
    ]};
    return result('Ho raccolto le proposte.');
  }});
  await writeFile(path.join(f.workspace,'design.md'),'design-snapshot');
  await writeFile(path.join(f.workspace,'helper.ts'),'helper-snapshot');
  await writeFile(path.join(f.workspace,'notes.md'),'parent-only');
  const routeId=f.routes.coder.id;
  const chat=await f.api('/api/workbench/servers/configured%3Afixture-target/conversations',{body:{routeId}});
  assert.equal(chat.status,201,JSON.stringify(chat.data));
  const key=chat.data.conversation.id;
  const turn=await f.api('/api/conversations/'+key+'/messages',{body:{
    text:'Usa più agenti per progettare la modifica e preparare i test in parallelo.',routeId,webSearch:false
  }});
  assert.equal(turn.status,202,JSON.stringify(turn.data));
  await f.app.orchestrator.idle(turn.data.id);
  const run=f.app.store.require<Run>('run',turn.data.id);
  assert.equal(run.status,'succeeded',run.error);
  assert.ok(parents[0].tools?.some(tool=>tool.name==='consult_agents'));
  assert.equal(parents.length,2);
  const results=parents[1].messages.filter(message=>message.role==='tool');
  assert.deepEqual(results.map(message=>message.toolCallId),['group','read']);
  const group=JSON.parse(results[0].content);
  assert.equal(assistants.length,2,JSON.stringify(group));
  assert.deepEqual(group.answers.map((item:{category:string})=>item.category),['planning','testing']);
  for (const [index,question] of questions.entries()) {
    const child=assistants.find(input=>JSON.stringify(input.messages).includes(question.question))!;
    assert.equal(child.tools?.length,0);
    const prompt=JSON.stringify(child.messages);
    assert.ok(prompt.includes(index===0 ? 'design-snapshot' : 'helper-snapshot'));
    assert.ok(!prompt.includes(index===0 ? 'helper-snapshot' : 'design-snapshot'));
    assert.doesNotMatch(prompt,/parent-only|Usa più agenti/);
    const proof=f.app.store.require<Evidence>('evidence',group.answers[index].evidenceId);
    assert.equal(proof.runId,run.id);
    assert.equal(proof.ok,true);
  }
  assert.match(results[1].content,/parent-only/);
  const reply=f.app.store.require<Conversation>('conversation',key).messages.at(-1)!;
  assert.equal(reply.actions?.filter(step=>step.invocation==='consult_agents(…)').length,1);
  assert.doesNotMatch(JSON.stringify(reply.actions?.map(step=>step.invocation)),/Plan interfaces|Suggest tests/);
});

for(const state of ['running','denied','failed'] as const) test(
  'a stopped SSH chat is released only after the gated command is proved unstarted on its target · '+state,
  {skip:process.platform!=='linux'},async t=>{
  const {sshAssetHost}=await import('./ssh-asset-fixture.ts');
  const {RunnerJournal}=await import('../src/execution/runner-journal.ts');
  const {canonicalWorkspaceResource}=await import('../src/resource-quarantine.ts');
  const {root,target}=await sshAssetHost(t);
  target.resourceMachineId='verified-test-machine';
  await writeFile(path.join(path.dirname(root),'config.json'),JSON.stringify({targets:[target]}));
  const f=await fixture(t,{completion:async()=>{throw new Error('No model call on recovery');}});
  f.app.config.targets.push(target);
  const journal=new RunnerJournal(target.runnerStateDirectory!,[]);
  t.after(()=>journal.close());
  const workspace='project';
  await mkdir(path.join(root,workspace));
  const project={...f.project,targetId:target.id,workspace};
  f.app.store.put('project',project);
  const host=f.app.orchestrator,conversation=f.conversation();
  const run=persistedRun(project,conversation,f.routes.planner.id);
  run.mode='chat';
  run.status='cancelled';
  run.errorCode='REMOTE_UNCERTAIN';
  run.spec={...host.runSpec(project),workspaceActions:true,definitionDigest:'fixture'};
  const key=id('op'),resource=await canonicalWorkspaceResource(target,workspace);
  const native=state==='denied';
  if(native) run.fullAccess={grantId:id('grant'),expiresAt:null,serverExecution:'native-v1'};
  const {receipt}=journal.admit(key,target,workspace,{kind:'process',executable:'bash',args:['-c','exit 1'],
      ...(native && {serverExecution:{mode:'native-v1',path:resource.path,machineIdentity:'machine',directoryIdentity:'directory'}})},resource,1);
  // The runner can persist an exact prelaunch result even when SSH loses its final reply.
  const stored=state==='running' ? receipt : journal.finish(key,state==='denied'
    ? {ok:false,denied:true,output:'Comando sul server non autorizzato.',evidence:[]}
    : {ok:false,output:'Comando non avviato.',evidence:[],data:{notStarted:true,reason:'preparation_failed'}});
  assert.equal(stored.state,state);
  run.operations=[{id:key,taskId:'previous-task',kind:'command',state:'uncertain',label:'run_command · bash',
      startedAt:now(),digest:'d'.repeat(64),remoteOperationId:key,resource}];
  if(state!=='running') {
    const {unstartedCommandReceipt}=await import('../src/orchestration/operation-recovery.ts');
    const matches=(change:Partial<typeof stored>)=>unstartedCommandReceipt({...stored,...change},target,workspace,run.operations![0],native);
    assert.equal(matches({}),true);
    for(const result of [{generation:2},{operationId:id('op')},{resource:{...resource,path:root}},
        {processGate:{targetId:target.id,workspace:'.'}},{result:{...stored.result!,exitCode:1}}])
      assert.equal(matches(result),false);
  }
  conversation.messages.push({id:id('msg'),role:'assistant',runId:run.id,createdAt:now(),status:'error',text:'Prior notes',
      actions:[{id:key,title:'run_command',kind:'command',status:'uncertain'}]});
  host.store.put('conversation',conversation);
  host.store.put('run',run);
  await host.checkInterruptedOperations([run]);
  assert.equal(journal.get(key)?.state,state);
  assert.equal(host.store.require<Run>('run',run.id).operations?.[0].state,'uncertain');
  await assert.rejects(host.assertWorkspaceWritable(project),errorCode('RESOURCE_QUARANTINED'));
  const save=journal.db.prepare('UPDATE receipts SET body=? WHERE operation_id=?');
  const dead={...stored,runnerPid:2_147_483_647};
  if(state!=='running') {
    // A contradictory launch history overrides a prelaunch result, even if the child has exited.
    save.run(JSON.stringify({...dead,processes:[{pid:2_147_483_646,startedAt:stored.startedAt,closedAt:stored.finishedAt}]}),key);
    await host.checkInterruptedOperations([run]);
    assert.equal(journal.get(key)?.reconciliation,undefined);
    await assert.rejects(host.assertWorkspaceWritable(project),errorCode('RESOURCE_QUARANTINED'));
  }
  save.run(JSON.stringify(dead),key);
  // A delayed prelaunch receipt can be picked up on the next write, without a restart.
  if (state==='failed') await host.assertWorkspaceWritable(project);
  else await host.checkInterruptedOperations([run]);
  const observed=host.store.require<Run>('run',run.id);
  assert.equal(journal.get(key)?.reconciliation?.outcome,'not_applied');
  assert.deepEqual(journal.get(key)?.result,stored.result);
  assert.deepEqual(journal.get(key)?.processes,[]);
  assert.equal(observed.operations?.[0].reconciliation?.outcome,'not_applied');
  assert.equal(observed.status,'cancelled');
  assert.equal(observed.errorCode,undefined);
  assert.equal(host.store.conversationHasOpenRuns(conversation),false);
  const previous=host.store.require<Conversation>('conversation',conversation.id).messages.at(-1)!;
  assert.equal(previous.text,'Prior notes');
  assert.equal(previous.actions?.[0].status,'failed');
  assert.match(previous.actions![0].output!,/Comando non avviato/u);
  await host.assertWorkspaceWritable(project);
});
