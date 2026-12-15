import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../web/api.ts';
import { modelChoices, pickerModelChoices } from '../web/model-choices.ts';
import type { Conversation } from '../src/contracts.ts';
import type { TeamProfile, TaskMessage } from '../src/team-contracts.ts';
import type { RunAccessView } from '../src/run-access.ts';
import { now, FixtureApi, runFixture, setup } from './fixtures/control-room.ts';

test('project mission and release cards use the conversation title and retain opened details during refresh', async t => {
  const api = new FixtureApi(), run = runFixture('succeeded');
  api.state.conversations[0]!.title = 'Nuovo nome della conversazione';
  api.state.runs = [run];
  api.state.evidence = [{ id:'check', projectId:run.projectId, runId:run.id, kind:'test', title:'Verifica locale', ok:true, output:'Test OK', createdAt:now }];
  const { root, click, app, dom, buttonText } = await setup(t, api);
  click('[data-view="agents"]');
  assert.equal(root.querySelector('.agent-run h3')?.textContent, api.state.conversations[0]!.title);
  const summary = root.querySelector<HTMLElement>('.agent-run details > summary')!;
  const detail = summary.parentElement as HTMLDetailsElement;
  assert.equal(detail.open, false);
  detail.open = true;
  summary.focus();
  await app.refresh();
  assert.equal(root.querySelector<HTMLDetailsElement>('.agent-run details')?.open, true);
  assert.equal(dom.window.document.activeElement, root.querySelector('.agent-run details > summary'));
  click('[data-view="releases"]');
  assert.equal(root.querySelector('.release-card h2')?.textContent, api.state.conversations[0]!.title);
  const evidence = root.querySelector<HTMLDetailsElement>('.release-card details')!;
  assert.equal(evidence.open, false);
  evidence.open = true;
  buttonText('Leggi risultato', evidence).click();
  assert.match(root.querySelector('dialog[open]')!.textContent!, /Test OK/);
});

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
  const parallel=form.querySelector<HTMLInputElement>('[data-team-limit="maxParallel"]')!;
  parallel.value='17';assert.equal(form.checkValidity(),false);
  parallel.value='16';assert.equal(form.checkValidity(),true);
  assert.equal(form.querySelector<HTMLInputElement>('.role-editor input:not([type])')!.maxLength,120);
  assert.equal(form.querySelector<HTMLTextAreaElement>('.role-editor textarea')!.maxLength,8000);
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
  const update=api.calls.find(call=>call.method==='PUT'&&call.path.endsWith('/team-profile'))!;
  assert.equal(update.body.expectedVersion,7);assert.equal(update.body.limits.maxParallel,16);
  assert.deepEqual(update.body.roles[0],profile.roles[0]);
});

test('a new writer receives writing tools while explicit restrictions survive execution-class changes', async t => {
  const api=new FixtureApi();api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,teamProfiles:true};
  const profile:TeamProfile={id:'team-p1',projectId:'p1',version:1,source:'configured',updatedAt:now,
    roles:[{id:'reader',name:'Reader',instructions:'Inspect files.',authority:'read',modelRouteIds:['qwen'],tools:['read_file'],maxToolRounds:8,mayDelegate:false}],
    limits:{maxTasks:8,maxParallel:6,maxWriterParallel:1,maxDelegationDepth:3,maxModelCalls:48,maxOutputTokens:64000,maxDurationMs:3600000,planRepairAttempts:2}};
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/team-profile')){api.calls.push({method,path,body});return structuredClone(profile) as T;}return original<T>(method,path,body);};
  const {root,click,buttonText,flush,dom}=await setup(t,api);click('[data-view="agents"]');await flush();
  buttonText('Modifica ruoli e limiti').click();buttonText('Aggiungi ruolo').click();
  const form=root.querySelector<HTMLFormElement>('dialog.team-profile-dialog form')!,role=form.querySelector<HTMLElement>('.role-editor:last-child')!;
  role.querySelector<HTMLInputElement>('input:not([type])')!.value='Frontend developer';
  const authority=role.querySelector<HTMLSelectElement>('select')!;
  const choose=(value:string)=>{authority.value=value;authority.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  const tool=(name:string)=>[...role.querySelectorAll<HTMLLabelElement>('.role-tool-options label')].find(item=>item.textContent===name)?.querySelector<HTMLInputElement>('input');
  choose('write');assert.equal(tool('write_file')!.checked,true);assert.equal(tool('apply_patch')!.checked,true);
  tool('run_command')!.click();assert.equal(tool('run_command')!.checked,false);
  choose('read');assert.equal(tool('write_file'),undefined);
  choose('write');assert.equal(tool('write_file')!.checked,true);assert.equal(tool('run_command')!.checked,false);
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
  const update=api.calls.find(call=>call.method==='PUT'&&call.path.endsWith('/team-profile'))!;
  assert.deepEqual(update.body.roles[0],profile.roles[0]);
  assert.equal(update.body.roles[1].authority,'write');assert.ok(update.body.roles[1].tools.includes('write_file'));assert.ok(!update.body.roles[1].tools.includes('run_command'));
});

test('saved personal, archived and missing team models remain visible until explicitly removed', async t => {
  const api=new FixtureApi();api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,teamProfiles:true,isolatedAntigravityText:true};
  api.state.providers[0]!.kind='antigravity';
  api.state.accounts[0]!.accessPolicy={version:1,authKind:'consumer',source:'runtime',permissions:{interactive:true,orchestrate:false,delegate:false,rotate:false},reason:'Profilo personale: le missioni non sono autorizzate.'};
  api.state.models.push({...api.state.models[1]!,id:'archived-model',label:'Modello archiviato',archived:true},{...api.state.models[1]!,id:'missing-model',label:'Modello scomparso',discoveryStatus:'missing'});
  const profile:TeamProfile={id:'team-p1',projectId:'p1',version:1,source:'configured',updatedAt:now,
    roles:[{id:'writer',name:'Legacy writer',instructions:'Preserve scope.',authority:'write',modelRouteIds:['qwen','remote','archived-model','missing-model','inaccessible-model'],tools:['read_file','write_file'],maxToolRounds:8,mayDelegate:false}],
    limits:{maxTasks:8,maxParallel:6,maxWriterParallel:1,maxDelegationDepth:3,maxModelCalls:48,maxOutputTokens:64000,maxDurationMs:3600000,planRepairAttempts:2}};
  const original=api.request.bind(api);api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/team-profile')){api.calls.push({method,path,body});return structuredClone(profile) as T;}return original<T>(method,path,body);};
  const {root,click,buttonText,flush,dom}=await setup(t,api);click('[data-view="agents"]');await flush();buttonText('Modifica ruoli e limiti').click();
  let form=root.querySelector<HTMLFormElement>('.team-profile-dialog form')!;
  assert.equal(form.querySelectorAll('[data-unavailable-model]').length,4);
  assert.match(form.querySelector('[data-unavailable-model="qwen"]')!.textContent!,/Profilo personale/);
  assert.match(form.querySelector('[data-unavailable-model="archived-model"]')!.textContent!,/archiviato/);
  assert.match(form.querySelector('[data-unavailable-model="missing-model"]')!.textContent!,/ultimo catalogo/);
  assert.match(form.querySelector('[data-unavailable-model="inaccessible-model"]')!.textContent!,/non è più accessibile/);
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
  assert.deepEqual(api.calls.find(call=>call.method==='PUT'&&call.path.endsWith('/team-profile'))!.body.roles[0].modelRouteIds,profile.roles[0]!.modelRouteIds);
  buttonText('Modifica ruoli e limiti').click();form=root.querySelector<HTMLFormElement>('.team-profile-dialog form')!;
  for(const input of form.querySelectorAll<HTMLInputElement>('[data-unavailable-model] input')){assert.equal(input.checked,true);input.click();assert.equal(input.checked,false);assert.equal(input.disabled,true);}
  assert.equal(api.calls.filter(call=>call.method==='PUT'&&call.path.endsWith('/team-profile')).length,1);
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
  const update=api.calls.filter(call=>call.method==='PUT'&&call.path.endsWith('/team-profile')).at(-1)!;
  assert.deepEqual(update.body.roles[0].modelRouteIds,['remote']);assert.deepEqual(profile.roles[0]!.modelRouteIds,['qwen','remote','archived-model','missing-model','inaccessible-model']);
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

test('custom writer uses its authority in the picker and custom reviewer has the same task controls authorized by the coordinator', async t => {
  const api=new FixtureApi(),run=runFixture();api.state.runs=[run];
  delete api.state.accounts[1]!.quota;
  api.state.models.find(route=>route.id==='remote')!.effectiveCapabilities=['chat'];
  run.tasks[1]!.roleId='frontend';
  run.tasks[1]!.roleDefinition={id:'frontend',name:'Frontend engineer',authority:'write',instructions:'Build the UI.',modelRouteIds:['qwen'],tools:['read_file','write_file'],maxToolRounds:8,mayDelegate:false};
  const {root,click,buttonText,app,flush}=await setup(t,api);click('[data-task-id="t2"]');
  assert.match(root.querySelector('#task-detail')!.textContent!,/Frontend engineer/);
  buttonText('Cambia modello',root.querySelector('#task-detail')!).click();
  assert.ok(root.querySelector('.model-choice-dialog [data-route-id="qwen"]'));assert.equal(root.querySelector('.model-choice-dialog [data-route-id="remote"]'),null);
  root.querySelector<HTMLDialogElement>('.model-choice-dialog')!.close();
  run.tasks[1]!.role='reviewer';run.tasks[1]!.roleId='security-review';
  run.tasks[1]!.roleDefinition={...run.tasks[1]!.roleDefinition,id:'security-review',name:'Security review',authority:'review',tools:['read_file']};
  await app.refresh();click('[data-task-id="t2"]');
  assert.match(root.querySelector('#task-detail')!.textContent!,/Security review/);
  buttonText('Pausa agente',root.querySelector('#task-detail')!).click();await flush();
  assert.ok(api.calls.some(call=>call.path==='/api/tasks/t2/pause'));
  assert.ok(buttonText('Istruzione',root.querySelector('#task-detail')!));
});

test('explicit shared mission opens its dossier without loading a private chat and applies control CAS', async t => {
  const api=new FixtureApi(),run={...runFixture(),id:'shared-run',ownerId:'u2',conversationId:'private-colleague-chat'};run.tasks=run.tasks.map(task=>({...task,runId:run.id}));
  api.state.runs=[run];api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,runGrants:true};
  const access:RunAccessView={id:'grant',ownerId:'u2',projectId:'p1',runId:run.id,revision:2,grants:[],updatedAt:now,canManage:false,capabilities:['view','steer'],candidates:[]};
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/grants')){api.calls.push({method,path,body});return access as T;}return original<T>(method,path,body);};
  const {root,click,flush,buttonText}=await setup(t,api);
  click('#folder-options-panel [data-view="agents"]');
  buttonText('Apri missione',root.querySelector('.project-missions')!).click();await flush();
  assert.match(root.querySelector('#page-view')!.textContent!,/Missione condivisa/);
  assert.equal(api.calls.some(call=>call.path.startsWith('/api/conversations/private-colleague-chat')),false);
  buttonText('Pausa',root.querySelector('#page-view')!).click();await flush();
  assert.equal(api.calls.find(call=>call.path==='/api/runs/shared-run/pause')!.body.expectedUpdatedAt,run.updatedAt);
  assert.equal([...root.querySelectorAll('#page-view button')].some(item=>item.textContent==='Apri conversazione'),false);
});

test('personal provider accounts stay separate; legacy Auto requires an explicit pin and cannot start a team', async t => {
  const api=new FixtureApi(), state=api.state;
  state.projects[0]!.routing={strategy:'auto', accountSelection:'same-model', fallbackRouteIds:[]};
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

function personalModelFixture() {
  const api=new FixtureApi(),state=api.state;
  Object.assign(state.providers[0]!,{kind:'antigravity',tag:'cloud',label:'Antigravity personale'});
  Object.assign(state.accounts[0]!,{label:'Profilo personale 1',accessPolicy:{version:1,authKind:'consumer',source:'runtime',permissions:{interactive:true,orchestrate:false,delegate:false,rotate:false},reason:'Solo uso personale interattivo.'}});
  delete state.accounts[1]!.quota;
  for(const model of state.models)Object.assign(model,{model:'gemini-4-hydrogen',label:'Gemini 4 Hydrogen'});
  state.accounts.push({...state.accounts[0]!,id:'personal-second',label:'Profilo personale 2'});
  state.models.push({...state.models[0]!,id:'hydrogen-personal-second',accountId:'personal-second'});
  state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,isolatedAntigravityText:true};
  state.routeAvailability=state.models.map(route=>({routeId:route.id,status:route.providerId==='cluster'?'unavailable':'ready',reason:'Fixture readiness',queueCount:0,observedAt:now}));
  state.interactiveRouteAvailability=state.models.filter(route=>route.providerId==='cluster').map(route=>({routeId:route.id,status:'ready',reason:'Personal pinned chat',queueCount:0,observedAt:now}));
  return api;
}

test('model picker separates API access and groups the personal profiles of one provider; cancel keeps routing and a personal choice pins only that account', async t => {
  const api=personalModelFixture(),state=api.state;
  state.projects[0]!.routes.primary='remote';
  state.projects[0]!.routing={strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[],optimization:'least-cost',maxWaitMs:1200};
  const choices=pickerModelChoices(state,state.models,()=>true,'remote');
  assert.equal(choices.length,2);assert.equal(choices.find(row=>row.model.providerId==='cluster')!.accessChoices.length,2);assert.equal(choices[0]!.label,'Gemini 4 Hydrogen');
  const {root,click,buttonText,flush,dom}=await setup(t,api);
  click('#model-picker');assert.equal(root.querySelectorAll('.model-choice-dialog .model-option').length,2);
  click('[data-route-id="qwen"]');assert.equal(root.querySelectorAll('.model-access-dialog [data-access-route-id]').length,2);
  buttonText('Torna ai modelli').click();await flush();
  assert.equal(root.querySelectorAll('.model-access-dialog').length,0);
  assert.equal(root.querySelector<HTMLInputElement>('.routing-strategy input:checked')!.value,'same-model');
  assert.deepEqual(state.projects[0]!.routing,{strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[],optimization:'least-cost',maxWaitMs:1200});
  click('[data-route-id="qwen"]');click('[data-access-route-id="hydrogen-personal-second"]');await flush();
  assert.equal(root.querySelectorAll('.model-choice-dialog,.model-access-dialog').length,0);
  click('#model-picker');click('[data-route-id="hydrogen-personal-second"]');await flush();
  assert.equal(root.querySelectorAll('.model-choice-dialog,.model-access-dialog').length,0,'An existing personal pin resolves the model without asking for the same profile again');
  const mode=root.querySelector<HTMLSelectElement>('#mode-select')!;mode.value='chat';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;input.value='Spiegami la differenza fra due tipi di dati';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  const sent=api.calls.find(call=>call.path==='/api/conversations/c1/messages')!;
  assert.equal(sent.body.routeId,'hydrogen-personal-second');assert.equal(sent.body.routing.strategy,'pinned');assert.deepEqual(sent.body.routing.fallbackRouteIds,[]);
});

test('the explicit API choice preserves authorized alternatives and sends a valid routing policy', async t => {
  const api=personalModelFixture();api.state.projects[0]!.routing={strategy:'auto',fallbackRouteIds:['qwen'],optimization:'least-cost',maxWaitMs:1200};
  const {root,click,buttonText,flush,dom}=await setup(t,api);
  const mode=root.querySelector<HTMLSelectElement>('#mode-select')!;mode.value='mission';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  click('#model-picker');
  assert.equal(root.querySelector<HTMLButtonElement>('[data-route-id="qwen"]')!.disabled,true);
  assert.match(root.querySelector('[data-route-id="qwen"]')!.textContent!,/non disponibile per missioni/);
  click('[data-route-id="remote"]');await flush();
  click('#model-picker');assert.equal(root.querySelector<HTMLElement>('.routing-alternatives')!.hidden,false);
  click('.model-picker-tabs [aria-controls$="-pane-1"]');
  buttonText('Applica alla chat').click();await flush();
  mode.value='chat';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;input.value='Spiegami la differenza fra due tipi di dati';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  const sent=api.calls.find(call=>call.path==='/api/conversations/c1/messages')!;
  assert.equal(sent.body.routeId,'remote');assert.equal(sent.body.routing.strategy,'auto');assert.equal(sent.body.routing.accountSelection,undefined);assert.equal(sent.body.routing.optimization,'least-cost');assert.equal(sent.body.routing.maxWaitMs,1200);assert.deepEqual(sent.body.routing.fallbackRouteIds,['qwen']);
});

test('mixed model availability reflects the usable API pool while busy personal profiles remain explicit', async t => {
  const api=personalModelFixture();
  for (const report of api.state.interactiveRouteAvailability!) report.status='busy';
  const choices=pickerModelChoices(api.state,api.state.models,()=>true,'qwen');
  assert.equal(choices.find(c=>c.model.providerId==='gemrouter')!.busy,false);
  assert.equal(choices.find(c=>c.model.providerId==='cluster')!.busy,true);
  const {root,click}=await setup(t,api);click('#model-picker');
  const apiModel=root.querySelector<HTMLButtonElement>('[data-route-id="remote"]')!;
  assert.equal(apiModel.disabled,false);assert.doesNotMatch(apiModel.textContent!,/Occupato/);
  click('[data-route-id="qwen"]');assert.match(root.querySelector('[data-access-route-id="qwen"]')!.textContent!,/Occupato/);
  assert.equal(root.querySelector('[data-access-route-id="remote"]'),null);
});

test('a mixed model with failed API tools cannot advertise a usable mission through personal chat profiles', async t => {
  const api=personalModelFixture();api.state.models.find(route=>route.id==='remote')!.effectiveCapabilities=['chat'];
  const {root,dom,click}=await setup(t,api);
  const mode=root.querySelector<HTMLSelectElement>('#mode-select')!;mode.value='mission';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  click('#model-picker');const option=root.querySelector<HTMLButtonElement>('[data-route-id="remote"]')!;
  assert.equal(option.disabled,true);assert.match(option.textContent!,/Strumenti non disponibili/);
  assert.equal(root.querySelector('.model-access-dialog'),null);
});

test('mission settings display effective defaults and respect explicit concurrency within the team limit', async t => {
  for (const custom of [false,true]) {
    const api=new FixtureApi();api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:false,teamProfiles:true};
    api.state.projects[0]!.teamProfile={id:'team-p1',projectId:'p1',version:1,source:'configured',updatedAt:now,roles:[],limits:{maxTasks:128,maxParallel:16,maxWriterParallel:2,maxModelCalls:256,maxOutputTokens:64000,maxDurationMs:3600000,maxDelegationDepth:3,planRepairAttempts:2}};
    const {root,dom,click,flush}=await setup(t,api);click('#mission-settings');
    const form=root.querySelector<HTMLFormElement>('dialog form')!;
    const parallel=form.querySelector<HTMLInputElement>('[data-mission-parallel]')!;
    assert.equal(parallel.disabled,true);assert.equal(parallel.value,'3');assert.equal(parallel.max,'16');
    form.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    if(custom){form.querySelector<HTMLInputElement>(':scope > .check-row input')!.click();parallel.value='4';}
    form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
    const mode=root.querySelector<HTMLSelectElement>('#mode-select')!;mode.value='mission';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;input.value='Implementa una pagina e verifica il risultato';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
    const sent=api.calls.find(call=>call.path==='/api/conversations/c1/messages')!;
    assert.ok(sent);assert.equal(sent.body.permissions.write,true);
    assert.equal(sent.body.maxIterations,12);
    if(custom)assert.equal(sent.body.maxParallel,4);else assert.equal('maxParallel' in sent.body,false);
  }
});

test('quarantined HTTP account can request one explicit repair probe despite cleared effective capabilities', async t => {
  const api=new FixtureApi(), account=api.state.accounts.find(account=>account.id==='work')!;
  account.accessIssue={kind:'service-disabled',code:'SERVICE_DISABLED',message:'Provider access suspended',observedAt:now};
  account.status='error';api.state.models.find(model=>model.accountId===account.id)!.effectiveCapabilities=[];
  const original=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:any):Promise<T>=>{if(path.endsWith('/access-review')){api.calls.push({method,path,body});delete account.accessIssue;account.status='ready';return {account} as T;}return original<T>(method,path,body);};
  const {root,click,buttonText,dom,flush}=await setup(t,api);click('[data-view="connections"]');buttonText('Ripristina accesso').click();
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
  const {root,app,dom}=await setup(t,api);
  const input=root.querySelector<HTMLInputElement>('.login-dialog input[type=password]')!;
  input.value='fixture-key-being-entered';input.focus();
  await app.refresh();
  assert.equal(root.querySelector<HTMLInputElement>('.login-dialog input[type=password]'),input);
  assert.equal(input.value,'fixture-key-being-entered');assert.equal(dom.window.document.activeElement,input);
});
