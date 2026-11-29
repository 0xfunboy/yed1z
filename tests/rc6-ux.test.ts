import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../web/api.ts';
import { modelChoices } from '../web/model-choices.ts';
import type { Conversation } from '../src/contracts.ts';
import type { TeamProfile, TaskMessage } from '../src/team-contracts.ts';
import type { RunAccessView } from '../src/run-access.ts';
import { now, FixtureApi, runFixture, setup } from './fixtures/control-room.ts';

test('128 tasks remain navigable with bounded cards; filtering, selection and keyboard focus survive refresh', async t => {
  const api = new FixtureApi(), run = runFixture();
  run.tasks = Array.from({length:128},(_,index)=>({...run.tasks[index%2]!,id:`task-${index}`,label:`Attività ${index}`,dependencies:[],status:index<4?'running' as const:'queued' as const}));
  api.state.runs = [run];
  const {root,buttonText,dom,app,click}=await setup(t,api);
  assert.equal(root.querySelectorAll('#team-body .task-card').length,24);
  assert.match(root.querySelector('.task-counts')!.textContent!,/128.*4.*124/);
  buttonText('Successive',root.querySelector('.task-page-controls')!).click();
  assert.ok(root.querySelector('[data-task-id="task-24"]'));
  const search=root.querySelector<HTMLInputElement>('.task-filter-bar input')!; search.focus();search.value='Attività 127';search.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelectorAll('#team-body .task-card').length,1);
  await app.refresh();assert.equal(dom.window.document.activeElement,search);assert.equal(search.value,'Attività 127');
  click('[data-task-id="task-127"]');assert.match(root.querySelector('#task-detail')!.textContent!,/Attività 127/);
  assert.ok(!root.querySelector('.task-role-overview svg'));
});

test('server conversation search reaches an old thread without increasing the bootstrap window', async t => {
  const api=new FixtureApi();api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,conversationPaging:true};
  Object.assign(api,{windowedHistory:true});
  const old:Conversation={...api.state.conversations[0]!,id:'ancient',title:'Vincolo AIR3 del primo ciclo'};
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:unknown):Promise<T>=>{
    if(path.startsWith('/api/bootstrap'))return structuredClone(api.state) as T;
    if(path.startsWith('/api/conversations?')){api.calls.push({method,path,body});const q=new URL('https://fixture'+path).searchParams.get('q');return {items:q?[old]:api.state.conversations,nextCursor:null,total:1,hasMore:false} as T;}
    return original<T>(method,path,body);
  };
  const {root,dom,flush}=await setup(t,api);await flush();
  const search=root.querySelector<HTMLInputElement>('#history-search')!;search.value='AIR3';search.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,280));await flush();
  assert.ok(root.querySelector('[data-conversation-id="ancient"]'));
  assert.ok(api.calls.some(call=>call.path.includes('q=AIR3')));
  assert.equal(api.calls.some(call=>call.path.includes('/api/bootstrap?')&&call.path.includes('limit=250')),false);
});

test('project team editor preserves server role version and closed authority while changing a budget', async t => {
  const api=new FixtureApi();api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,teamProfiles:true};
  const profile:TeamProfile={id:'team-p1',projectId:'p1',version:7,source:'configured',updatedAt:now,roles:[{id:'memory',name:'Memory engineer',instructions:'Audit memory lifetimes.',authority:'write',modelRouteIds:['qwen'],tools:['read_file','apply_patch'],maxToolRounds:8,mayDelegate:true}],limits:{maxTasks:128,maxParallel:12,maxWriterParallel:2,maxDelegationDepth:3,maxModelCalls:512,maxOutputTokens:100000,maxDurationMs:3600000,planRepairAttempts:2}};
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/team-profile')){api.calls.push({method,path,body});return structuredClone(profile) as T;}return original<T>(method,path,body);};
  const {root,click,buttonText,flush,dom}=await setup(t,api);click('[data-view="agents"]');await flush();
  assert.match(root.querySelector('.team-limit-summary')!.textContent!,/128.*12.*512/);
  buttonText('Modifica ruoli e limiti').click();
  const form=root.querySelector<HTMLFormElement>('dialog.team-profile-dialog form')!;
  const parallel=form.querySelector<HTMLInputElement>('input[max="32"]')!;parallel.value='16';
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
  const update=api.calls.find(call=>call.method==='PUT'&&call.path.endsWith('/team-profile'))!;
  assert.equal(update.body.expectedVersion,7);assert.equal(update.body.limits.maxParallel,16);
  assert.deepEqual(update.body.roles[0],profile.roles[0]);
});

test('task mailbox retries the same instruction with one idempotency key and the current run revision', async t => {
  const api=new FixtureApi(),run=runFixture();api.state.runs=[run];api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,taskMailbox:true,runGrants:true};
  const original=api.request.bind(api);let attempts=0;const messages:TaskMessage[]=[];
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{
    if(path.endsWith('/grants'))return {capabilities:['view','steer'],grants:[],candidates:[],canManage:true,revision:0} as T;
    if(path.endsWith('/messages')&&path.includes('/tasks/')){api.calls.push({method,path,body});if(method==='GET')return {items:messages} as T;if(++attempts===1)throw new ApiError(503,'OFFLINE','Temporary outage');return {ok:true} as T;}
    return original<T>(method,path,body);
  };
  const {root,click,buttonText,dom,flush}=await setup(t,api);click('[data-task-id="t2"]');buttonText('Discussione').click();await flush();
  const input=root.querySelector<HTMLTextAreaElement>('.task-message-form textarea')!;input.value='Conserva il contratto della RC Polar.';
  const form=root.querySelector<HTMLFormElement>('.task-message-form')!;
  form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();assert.equal(input.value,'Conserva il contratto della RC Polar.');
  form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  const sent=api.calls.filter(call=>call.method==='POST'&&call.path.includes('/tasks/')&&call.path.endsWith('/messages'));
  assert.equal(sent.length,2);assert.equal(sent[0]!.body.idempotencyKey,sent[1]!.body.idempotencyKey);assert.equal(sent[1]!.body.expectedUpdatedAt,run.updatedAt);assert.equal(input.value,'');
});

test('explicit shared mission opens its dossier without loading a private chat and applies control CAS', async t => {
  const api=new FixtureApi(),run={...runFixture(),id:'shared-run',ownerId:'u2',conversationId:'private-colleague-chat'};run.tasks=run.tasks.map(task=>({...task,runId:run.id}));
  api.state.runs=[run];api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,runGrants:true};
  const access:RunAccessView={id:'grant',ownerId:'u2',projectId:'p1',runId:run.id,revision:2,grants:[],updatedAt:now,canManage:false,capabilities:['view','steer'],candidates:[]};
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/grants')){api.calls.push({method,path,body});return access as T;}return original<T>(method,path,body);};
  const {root,click,flush,buttonText}=await setup(t,api);click('[data-run-id="shared-run"]');await flush();
  assert.match(root.querySelector('#page-view')!.textContent!,/Missione condivisa/);
  assert.equal(api.calls.some(call=>call.path.startsWith('/api/conversations/private-colleague-chat')),false);
  buttonText('Pausa',root.querySelector('#page-view')!).click();await flush();
  assert.equal(api.calls.find(call=>call.path==='/api/runs/shared-run/pause')!.body.expectedUpdatedAt,run.updatedAt);
  assert.equal([...root.querySelectorAll('#page-view button')].some(item=>item.textContent==='Apri conversazione'),false);
});

test('personal provider accounts stay separate; legacy Auto requires an explicit pin and cannot start a team', async t => {
  const api=new FixtureApi(), state=api.state;
  state.providers[0]!.kind='antigravity';
  state.accounts[0]!.accessPolicy={version:1,authKind:'consumer',source:'runtime',permissions:{interactive:true,orchestrate:false,delegate:false,rotate:false},reason:'Solo uso personale interattivo.'};
  state.accounts.push({...state.accounts[0]!,id:'personal-second',label:'Secondo profilo personale'});
  state.models.push({...state.models[0]!,id:'qwen-second',accountId:'personal-second'});
  state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,isolatedAntigravityText:true};
  state.routeAvailability=state.models.filter(route=>route.providerId==='cluster').map(route=>({routeId:route.id,status:'unavailable',reason:'No orchestration',queueCount:0,observedAt:now}));
  state.interactiveRouteAvailability=state.models.filter(route=>route.providerId==='cluster').map(route=>({routeId:route.id,status:'ready',reason:'Personal pinned chat',queueCount:0,observedAt:now}));
  const choices=modelChoices(state,state.models.filter(route=>route.providerId==='cluster'),()=>true,undefined,true);
  assert.equal(choices.length,2);assert.deepEqual(choices.map(choice=>choice.eligibleAccounts),[1,1]);
  assert.equal(modelChoices(state,state.models.filter(route=>route.providerId==='cluster'),()=>true).every(choice=>choice.eligibleAccounts===0),true);
  const {root,dom,buttonText,flush}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Spiegami il motivo di questo errore';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
  buttonText('Usa account fisso').click();assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
  const mode=root.querySelector<HTMLSelectElement>('#mode-select')!;mode.value='mission';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,true);assert.match(root.textContent!,/Solo uso personale interattivo/);
  mode.value='chat';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  const sent=api.calls.find(call=>call.path==='/api/conversations/c1/messages')!;
  assert.equal(sent.body.routing.strategy,'pinned');assert.deepEqual(sent.body.routing.fallbackRouteIds,[]);
});

test('quarantined HTTP account can request one explicit repair probe despite cleared effective capabilities', async t => {
  const api=new FixtureApi(), account=api.state.accounts.find(account=>account.id==='work')!;
  account.accessIssue={kind:'service-disabled',code:'SERVICE_DISABLED',message:'Provider access suspended',observedAt:now};
  account.status='error';api.state.models.find(model=>model.accountId===account.id)!.effectiveCapabilities=[];
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/access-review')){api.calls.push({method,path,body});delete account.accessIssue;account.status='ready';return {account} as T;}return original<T>(method,path,body);};
  const {root,click,buttonText,dom,flush}=await setup(t,api);click('[data-view="connections"]');buttonText('Verifica accesso ripristinato').click();
  const form=root.querySelector<HTMLFormElement>('dialog form')!;
  assert.equal(form.querySelector<HTMLSelectElement>('select')!.value,'remote');
  form.querySelector<HTMLTextAreaElement>('textarea')!.value='Supporto provider ha riabilitato il servizio sullo stesso account.';
  form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  const repair=api.calls.find(call=>call.path==='/api/accounts/work/access-review')!;
  assert.equal(repair.body.expectedIssueObservedAt,now);assert.equal(repair.body.routeId,'remote');assert.ok(repair.body.note.length>=20);
  assert.equal(api.calls.some(call=>call.path.endsWith('/messages')),false);
});

test('a guest background refresh preserves an unfinished login and keyboard focus', async t => {
  const api=new FixtureApi();api.state.user={...api.state.user,id:'guest',role:'viewer',name:'Guest'};
  api.state.projects=[];api.state.conversations=[];api.state.accounts=[];api.state.models=[];api.state.memories=[];api.state.artifacts=[];
  const {root,click,app,dom}=await setup(t,api);click('#guest-login-btn');
  const input=root.querySelector<HTMLInputElement>('.login-dialog input[type=password]')!;
  input.value='fixture-key-being-entered';input.focus();
  await app.refresh();
  assert.equal(root.querySelector<HTMLInputElement>('.login-dialog input[type=password]'),input);
  assert.equal(input.value,'fixture-key-being-entered');assert.equal(dom.window.document.activeElement,input);
});
