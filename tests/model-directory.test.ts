import assert from 'node:assert/strict';
import test from 'node:test';
import { teamModelProfiles } from '../src/shared/team-models.ts';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';

const groups = (node: ParentNode) => [...node.querySelectorAll<HTMLElement>('[data-model-section]')].map(section => section.dataset.modelSection);

test('model probe and reset immediately refresh the same dialog from the returned evidence', async t => {
  const api = new FixtureApi();
  const request = api.request.bind(api);
  const unknown = {state:'unknown' as const,detail:'Da verificare'};
  const verified = {state:'verified' as const,detail:'Risposta ricevuta',observedAt:now};
  api.request = async <T>(method: string, path: string, body?: any): Promise<T> => {
    if (path !== '/api/models/remote/verify') return request<T>(method, path, body);
    const tested = method === 'POST';
    const result = {routeId:'remote', accountId:'work', providerId:'gemrouter',
      stage:tested ? 'chat' as const : 'catalog' as const, checkedAt:tested ? now : undefined,
      checks:{reachability:unknown,identity:verified,catalog:verified,chat:tested ? verified : unknown,
        tools:unknown,cancellation:unknown,metrics:unknown,readOnly:unknown}};
    api.state.connectionHealth = [result];
    return result as T;
  };
  const {root,click,buttonText,flush} = await setup(t,api);
  click('[data-view="models"]');
  buttonText('Dettagli',root.querySelector('[data-catalog-route="remote"]')!).click();
  const dialog = root.querySelector<HTMLDialogElement>('.model-settings-dialog[open]')!;
  const clear = dialog.querySelector<HTMLButtonElement>('.model-probe-actions button:last-child')!;
  assert.equal(clear.textContent,'Azzera verifica');
  assert.ok(clear.hidden);
  buttonText('Prova risposta',dialog).click(); await flush();
  assert.equal(clear.hidden,false);
  assert.equal(dialog.querySelector('.connection-readiness summary')?.textContent,'Risposta verificata');
  dialog.querySelector<HTMLDetailsElement>('.connection-readiness')!.open = true;
  clear.click(); await flush();
  assert.ok(clear.hidden && dialog.open);
  assert.match(dialog.querySelector('.connection-readiness[open] summary')!.textContent!,/risposta da provare/);
});

test('model settings describe a binary engine without overriding its reasoning contract', async t => {
  const api = new FixtureApi();
  const model = api.state.models[0]!;
  model.reasoningEffortFormat = 'toggle';
  model.supportedReasoningEfforts = ['none','low'];
  api.state.modelManagement = {editableAccountIds:[model.accountId],removableAccountIds:[],removableModelIds:[]};
  const {root,click,buttonText,flush} = await setup(t,api);
  click('[data-view="models"]');
  buttonText('Dettagli',root.querySelector('[data-catalog-route="qwen"]')!).click();
  const dialog = root.querySelector<HTMLDialogElement>('.model-settings-dialog[open]')!;
  assert.match(dialog.querySelector('.model-settings-identity')!.textContent!,/Disattivato, Attivo/);
  dialog.querySelector<HTMLDetailsElement>('.model-routing')!.open = true;
  await flush();
  buttonText('Salva impostazioni',dialog).click();
  await flush();
  const patch = api.calls.find(call=>call.method==='PATCH' && call.path==='/api/models/qwen')!;
  assert.ok(patch);
  assert.ok(!('supportedReasoningEfforts' in patch.body) && !('reasoningEffortFormat' in patch.body));
});

for (const native of [false,true]) test(`model details distinguish observed access from editable declarations in ${native ? 'VS Code' : 'Web'}`,async t=>{
  const api = new FixtureApi(); api.native = native;
  const provider = api.state.providers[1]!, account = api.state.accounts[1]!, model = api.state.models[1]!;
  provider.kind='claude-cli';
  api.state.modelManagement={editableAccountIds:[account.id],removableAccountIds:[],removableModelIds:[model.id]};
  const unknown = {state:'unknown' as const,detail:'Da verificare'};
  const verified = {state:'verified' as const,detail:'Risposta ricevuta',observedAt:now};
  api.state.connectionHealth=[{routeId:model.id,accountId:account.id,providerId:provider.id,stage:'chat',checks:{
    reachability:unknown,identity:verified,catalog:verified,chat:verified,tools:unknown,cancellation:unknown,metrics:unknown,readOnly:unknown,
  }}];
  const {root,click,buttonText,flush,app}=await setup(t,api);
  click('[data-view="models"]');
  const open = () => {
    buttonText('Dettagli',root.querySelector('[data-catalog-route="remote"]')!).click();
    return root.querySelector<HTMLDialogElement>('.model-settings-dialog[open]')!;
  };
  const dialog = open();
  assert.equal(dialog.querySelector('.connection-readiness summary')?.textContent,'Risposta verificata');
  assert.doesNotMatch(dialog.textContent!,/Avvia una chat diretta/);
  const settings = dialog.querySelector<HTMLDetailsElement>('.model-routing')!;
  assert.ok(!settings.open);
  const save = dialog.querySelector<HTMLButtonElement>('.dialog-actions [type=submit]')!;
  assert.ok(save.hidden);
  assert.equal(buttonText('Archivia modello',dialog).hidden,false);
  settings.open=true; await flush();
  assert.equal(save.hidden,false);
  assert.equal(dialog.querySelectorAll('.model-capabilities .check-row').length,4);
  dialog.querySelector<HTMLInputElement>('.model-capabilities input[value=vision]')!.click();
  const toggle = dialog.querySelector<HTMLInputElement>('.model-routing > .check-row input')!;
  const estimates=dialog.querySelector<HTMLFieldSetElement>('.model-estimates')!;
  assert.ok(estimates.hidden && estimates.disabled);
  toggle.click(); assert.ok(!estimates.hidden && !estimates.disabled);
  estimates.querySelector('input')!.value='-1';
  toggle.click(); assert.ok(estimates.hidden && estimates.disabled);
  save.click(); await flush();
  const patch=api.calls.find(call=>call.method==='PATCH' && call.path==='/api/models/remote')!;
  assert.deepEqual(patch.body,{label:model.label,contextWindow:model.contextWindow,capabilities:['chat','tools','vision'],routingEstimate:null});
  assert.equal(api.calls.some(call=>call.path.endsWith('/verify')),false);
  const health=api.state.connectionHealth[0]!;
  health.stage='catalog'; health.checks.chat=unknown;
  await app.refresh();
  assert.match(open().textContent!,/Avvia una chat diretta/);
});

for (const native of [false, true]) test(`registered server names reach inference views in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  const { state } = api;
  state.nodes.find(node => node.id === 'cuda')!.label = 'accelerator-llm · RTX 3090';
  state.targets.push({id:'gpu-home',nodeId:'cuda',label:'Old GPU target',kind:'ssh',commands:[],deployments:[]});
  state.registeredServers = [{
    id:'gpu-home-reg',targetId:'gpu-home',machineKey:'machine:gpu',label:'Accelerator-GPU',kind:'ssh',
    source:'manual',state:'configured',version:1,memberIds:[],canBrowse:true,canBind:true,canManage:true,diagnostics:[],
  }];
  const provider = {...state.providers[0]!,id:'cpu',label:'Qwen4 · accelerator-llm CPU',tag:'local' as const,
    nodeIds:[],resourceGroupIds:[],inferenceHostNodeIds:['cuda'],inferenceDevice:'cpu' as const};
  const account = {...state.accounts[0]!,id:'cpu-account',providerId:provider.id,label:'Team model account'};
  const route = {...state.models[0]!,id:'cpu-route',accountId:account.id,providerId:provider.id,nodeIds:[],resourceGroupIds:[],
    model:'qwen38-uncensored-gufo',label:'Qwen3.8 Gufo · Project Maya · accelerator-llm'};
  state.providers.push(provider);
  state.accounts.push(account);
  state.models.push(route);
  state.workbenchFeatures = {workspaceGit:false,catalogRefresh:false,accountRouting:true};
  const {root,click,buttonText,dom} = await setup(t,api,undefined,'#view=models&source=' + encodeURIComponent('accelerator-llm · RTX 3090'));
  const section = '[data-model-section="machine:cuda"]';
  assert.equal(root.querySelector<HTMLSelectElement>('#catalog-source')!.value,'machine:cuda');
  assert.match(root.querySelector(section)!.textContent!,/Accelerator-GPU.*RTX 3090/);
  assert.match(root.querySelector('[data-catalog-route="cpu-route"]')!.textContent!,/Qwen3.8 Gufo · Project Maya/);
  assert.doesNotMatch(root.querySelector(section)!.textContent!,/accelerator-llm/);
  click('[data-view="control"]'); click('#model-picker');
  const picker = root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  assert.match(picker.querySelector(section)!.textContent!,/Accelerator-GPU.*RTX 3090/);
  assert.match(picker.querySelector('[data-route-id="cpu-route"]')!.textContent!,/Qwen3.8 Gufo · Project Maya.*CPU/);
  picker.close();
  click('[data-view="connections"]');
  const connection = [...root.querySelectorAll('.connection-card')].find(card => card.textContent?.includes(account.label))!;
  assert.equal(connection.querySelector('h3')?.textContent,'Qwen4 · Accelerator-GPU CPU');
  buttonText('Quote e priorità').click();
  const quota = root.querySelector<HTMLDialogElement>('dialog[open]')!;
  const gpu = [...quota.querySelectorAll('optgroup')].find(group => group.label.includes('Accelerator-GPU'))!;
  assert.equal(gpu.label,'Accelerator-GPU · RTX 3090');
  const modelSelect = quota.querySelector<HTMLSelectElement>('#quota-policy-model')!;
  modelSelect.value = gpu.querySelector('option')!.value;
  modelSelect.dispatchEvent(new dom.window.Event('change'));
  assert.match(quota.querySelector('.account-policy-card')!.textContent!,/Team model account.*Accelerator-GPU CPU/);
  quota.close();
  click('[data-view="infrastructure"]');
  assert.deepEqual([...root.querySelectorAll('.node-title')].map(heading => heading.textContent),
    ['01-COMPUTE','02-COMPUTE','Accelerator-GPU']);
});

for (const native of [false, true]) test(`team operator sees edit and archive actions granted by the gateway in ${native ? 'VS Code' : 'Web'}`,async t => {
  const api = new FixtureApi(); api.native = native;
  const account = api.state.accounts.find(item=>item.providerId==='gemrouter')!;
  const model = api.state.models.find(item=>item.accountId===account.id)!;
  account.ownerId = 'team-owner';
  api.state.user.role = 'operator';
  api.state.modelManagement = {editableAccountIds:[account.id],removableAccountIds:[account.id],removableModelIds:[model.id]};
  api.state.removableProviderIds = ['gemrouter'];
  const { root, click, buttonText, flush } = await setup(t, api);
  click('[data-view="connections"]');
  const card = root.querySelector('button[title="Rimuovi provider · GemRouter"]')!.closest('.connection-card')!;
  buttonText('Modifica',card).click();
  const edit = root.querySelector<HTMLDialogElement>('.account-edit-dialog[open]')!;
  assert.ok(buttonText('Rimuovi da YED1Z',edit));
  assert.doesNotMatch(edit.textContent!, /Cambia chiave API|Accedi di nuovo/);
  const label = edit.querySelector<HTMLInputElement>('input[type=text]')!;
  label.value = 'Team connection';
  buttonText('Salva modifiche',edit).click();
  await flush();
  assert.deepEqual(api.calls.find(call=>call.method==='PATCH' && call.path==='/api/accounts/'+account.id)?.body,{label:'Team connection'});
  const tag = [...root.querySelectorAll<HTMLButtonElement>('.connection-card .model-tag')].find(item=>item.textContent?.trim()===model.label)!;
  tag.click();
  const settings = root.querySelector<HTMLDialogElement>('dialog[open]')!;
  buttonText('Archivia modello',settings).click();
  const confirmation = [...root.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)!;
  assert.match(confirmation.textContent!, /uscirà dal selettore di chi lo usa/);
  buttonText('Conferma',confirmation).click();
  await flush();
  assert.ok(api.calls.some(call=>call.method==='DELETE' && call.path==='/api/models/'+model.id));
});

for (const native of [false, true]) test(`provider removal confirms the exact service from catalogue or accounts in ${native ? 'VS Code' : 'Web'}`,async t => {
  const api = new FixtureApi(); api.native = native;
  api.state.removableProviderIds = ['gemrouter'];
  api.fault = (method, path) => {
    if (method === 'DELETE' && path === '/api/providers/gemrouter') {
      api.state.providers = api.state.providers.filter(item => item.id !== 'gemrouter');
      api.state.accounts = api.state.accounts.filter(item => item.providerId !== 'gemrouter');
      api.state.models = api.state.models.filter(item => item.providerId !== 'gemrouter');
      api.state.removableProviderIds = [];
    }
    return undefined;
  };
  const { root, click, buttonText, flush } = await setup(t, api);
  click('[data-view="models"]');
  const group = root.querySelector<HTMLDetailsElement>('[data-model-section="provider:gemrouter"]')!;
  group.open = true;
  buttonText('Rimuovi provider', group).click();
  const dialog = root.querySelector<HTMLDialogElement>('dialog[open]')!;
  assert.match(dialog.textContent!, /Rimuovere GemRouter\?/);
  buttonText('Annulla', dialog).click();
  assert.equal(api.calls.some(item => item.method === 'DELETE'), false);
  click('[data-view="connections"]');
  const cards = [...root.querySelectorAll('.connection-card')];
  assert.equal(cards.length, 2);
  const removable = cards.find(card => card.querySelector('button[title="Rimuovi provider · GemRouter"]'))!;
  buttonText('Rimuovi provider', removable).click();
  buttonText('Conferma', root.querySelector<HTMLDialogElement>('dialog[open]')!).click();
  await flush();
  assert.deepEqual(api.calls.filter(item => item.method === 'DELETE').map(item => item.path), ['/api/providers/gemrouter']);
  assert.doesNotMatch(root.querySelector('.cards-grid')!.textContent!, /GemRouter/);
  assert.match(root.querySelector('.cards-grid')!.textContent!, /Dual Strix/);
});

for (const native of [false, true]) test(`Claude, installed hosts and cloud share the same ordered catalogue and picker in ${native ? 'VS Code' : 'Web'}`,async t => {
  const api = new FixtureApi(); api.native = native;
  const [cluster,cloud] = api.state.providers;
  const route=api.state.models[0]!, remote=api.state.models[1]!;
  // Only the resource group reveals both physical Strix nodes.
  cluster!.nodeIds = []; route.nodeIds = [];
  api.state.nodes.find(node => node.id === 'cuda')!.label = 'accelerator-llm · RTX 3090';
  api.state.providers.push({...cluster!,id:'cpu',label:'CPU',resourceGroupIds:[],inferenceHostNodeIds:['cuda'],inferenceDevice:'cpu'});
  api.state.accounts.push({...api.state.accounts[0]!, id:'cpu-account',providerId:'cpu'});
  api.state.models.push({...route,id:'cpu-route',providerId:'cpu',accountId:'cpu-account',model:'cpu-qwen',label:'Qwen CPU',resourceGroupIds:[]});
  api.state.models.push({...remote,id:'claude-route',model:'claude-sonnet-5-5',label:'Sonnet'});
  api.state.teamModels=teamModelProfiles(api.state.models,api.state.providers);
  api.state.conversationDefaults={preferredRouteId:'qwen'};
  api.state.defaultMissionPlannerRouteId='qwen';
  const ui = await setup(t,api);
  ui.click('[data-view="models"]');
  const expected=['machine:strix01+strix02','machine:cuda','provider:gemrouter'];
  const assertHeadings = (surface: ParentNode) => {
    for (const [section, title, detail] of [
      ['machine:cuda', 'accelerator-llm', 'RTX 3090'],
      ['machine:strix01+strix02', 'Dual Strix', '01-COMPUTE + 02-COMPUTE']
    ]) {
      const heading = surface.querySelector(`[data-model-section="${section}"] > summary`)!;
      const label = heading.querySelector('.model-section-label.record-fields')!;
      assert.deepEqual([...label.children].map(field => field.textContent), [title, detail]);
      assert.equal(label.querySelector('.model-group-nodes')?.textContent, detail);
      assert.equal(heading.querySelectorAll('.inference-origin').length,1);
    }
  };
  assert.deepEqual(groups(ui.root),expected);
  assertHeadings(ui.root);
  assert.match(ui.root.querySelector('[data-model-section="provider:gemrouter"]')!.textContent!,new RegExp(cloud!.label));
  assert.match(ui.root.querySelector('[data-catalog-route="cpu-route"]')!.closest('[data-model-section]')!.textContent!,/CPU/);
  ui.click('[data-view="control"]');ui.click('#model-picker');
  const dialog=ui.root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  assert.deepEqual(groups(dialog),expected);
  assertHeadings(dialog);
  const automatic=dialog.querySelector('[data-model-key="team-auto"]')!;
  assert.match(automatic.textContent!,/Chat e pianificazione/);
  assert.equal(automatic.textContent!.split(route.label).length-1,1);

  assert.match(dialog.querySelector('[data-route-id="claude-route"]')!.closest('[data-model-section]')!.textContent!,/GemRouter/);
  assert.match(dialog.querySelector('[data-route-id="cpu-route"]')!.closest('[data-model-section]')!.textContent!,/CPU/);
  const search=dialog.querySelector<HTMLInputElement>('input[type=search]')!;
  search.value='02-COMPUTE'; search.dispatchEvent(new ui.dom.window.Event('input'));
  assert.deepEqual(groups(dialog),['machine:strix01+strix02']);
  assert.ok(dialog.querySelector('[data-route-id="qwen"]'));
  search.value='RTX 3090'; search.dispatchEvent(new ui.dom.window.Event('input'));
  assert.deepEqual(groups(dialog),['machine:cuda']);
  assert.ok(dialog.querySelector('[data-route-id="cpu-route"]'));
});

for (const native of [false, true]) test(`one header per exact inference host set, with separate deployments and a consistent source filter in ${native ? 'VS Code' : 'Web'}`,async t => {
  const api = new FixtureApi(); api.native = native;
  const [cluster, cloud] = api.state.providers;
  const base = api.state.models[0]!, account = api.state.accounts[0]!;
  api.state.routeAvailability = [{routeId:'qwen',status:'busy',reason:'Modello occupato',queueCount:2,observedAt:new Date().toISOString()}];
  // The same adapter may have a distributed route and an independent one.
  api.state.models.push({...base, id:'solo', nodeIds:['strix01'], resourceGroupIds:[]});
  // GemRouter may itself be represented by a node in the cluster dashboard.
  cloud!.nodeIds = ['cuda'];
  api.state.nodes.find(node => node.id === 'cuda')!.label = 'accelerator-llm · RTX 3090';
  for (const [id,label,device] of [['cpu','Host CPU','cpu'],['gpu','Host GPU','gpu']] as const) {
    api.state.providers.push({...cluster!,id,label,nodeIds:[],resourceGroupIds:[],inferenceHostNodeIds:['cuda'],inferenceDevice:device});
    api.state.accounts.push({...account,id,providerId:id});
    api.state.models.push({...base,id:id+'-model',providerId:id,accountId:id,label:'Mirror',model:'same-model-id',nodeIds:[],resourceGroupIds:[]});
  }
  for (const id of ['unplaced1','unplaced2']) {
    api.state.providers.push({...cluster!,id,label:id,nodeIds:[],resourceGroupIds:[]});
    api.state.accounts.push({...account,id,providerId:id});
    api.state.models.push({...base,id:id+'-model',providerId:id,accountId:id,nodeIds:[],resourceGroupIds:[]});
  }
  const {root,click,dom} = await setup(t,api,undefined,'#view=models&source=' + encodeURIComponent('accelerator-llm · RTX 3090'));
  const legacyFilter = root.querySelector<HTMLSelectElement>('#catalog-source')!;
  assert.equal(legacyFilter.value,'machine:cuda');
  assert.deepEqual(groups(root),['machine:cuda']);
  legacyFilter.value=''; legacyFilter.dispatchEvent(new dom.window.Event('change'));
  const sectionId=(route:string) => root.querySelector('[data-catalog-route="'+route+'"]')?.closest<HTMLElement>('[data-model-section]')?.dataset.modelSection;
  assert.equal(sectionId('solo'),'machine:strix01');
  assert.equal(sectionId('qwen'),'machine:strix01+strix02');
  assert.equal(sectionId('remote'),'provider:gemrouter');
  assert.equal(sectionId('unplaced1-model'),'provider:unplaced1');
  assert.equal(sectionId('unplaced2-model'),'provider:unplaced2');
  const filter=root.querySelector<HTMLSelectElement>('#catalog-source')!;
  assert.equal([...filter.options].filter(option=>option.value==='machine:cuda').length,1);
  filter.value='machine:cuda'; filter.dispatchEvent(new dom.window.Event('change'));
  assert.deepEqual(groups(root),['machine:cuda']);
  assert.deepEqual([...root.querySelectorAll<HTMLElement>('[data-catalog-route]')].map(row=>row.dataset.catalogRoute).sort(),['cpu-model','gpu-model']);
  assert.equal(root.querySelector('.catalog-summary')?.textContent,'2 modelli');
  for (const [id, label] of [['cpu','Host CPU'],['gpu','Host GPU']]) {
    assert.ok(root.querySelector('[data-catalog-route="'+id+'-model"]')!.textContent!.includes(label!));
  }

  click('[data-view="control"]'); click('#model-picker');
  const dialog=root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  assert.equal(dialog.querySelector('[data-route-id="solo"]')?.closest<HTMLElement>('[data-model-section]')?.dataset.modelSection,'machine:strix01');
  assert.equal(dialog.querySelector('[data-route-id="qwen"]')?.closest<HTMLElement>('[data-model-section]')?.dataset.modelSection,'machine:strix01+strix02');
  const localModel = dialog.querySelector('[data-route-id="qwen"]')!;
  assert.match(localModel.textContent!, /Occupato.*2 in coda/u);
  assert.doesNotMatch(localModel.textContent!, /account abilitati?|quota ignota/u);
  const installed = dialog.querySelector('[data-model-section="machine:cuda"]')!;
  assert.equal(installed.querySelectorAll('.model-option').length,2);
  assert.match(installed.querySelector('[data-route-id="cpu-model"]')!.textContent!,/Host CPU/);
  assert.match(installed.querySelector('[data-route-id="gpu-model"]')!.textContent!,/Host GPU/);
});

test('native services and same-instance GemRouter connections share headers while generic endpoints keep separate identities', async t => {
  const api = new FixtureApi();
  const provider = api.state.providers[1]!, account = api.state.accounts[1]!, route = api.state.models[1]!;
  for (const [id,label,kind] of [
    ['codex-a','Office','codex'], ['codex-b','Personal','codex'],
    ['mirror-a','Mirror','openai-compatible'], ['mirror-b','Mirror','openai-compatible']
  ] as const) {
    api.state.providers.push({...provider,id,label,kind,tag:'cloud'});
    api.state.accounts.push({...account,id,providerId:id});
    api.state.models.push({...route,id,providerId:id,accountId:id});
  }
  for (const [id, label, baseUrl] of [
    ['gemrouter-2','Other account',provider.baseUrl + '/'],
    ['gemrouter-3','Separate deployment',provider.baseUrl + '/other-project'],
  ] as const) {
    api.state.providers.push({...provider,id,label,baseUrl});
    api.state.accounts.push({...account,id,providerId:id});
    api.state.models.push({...route,id,providerId:id,accountId:id});
  }
  const {root,dom} = await setup(t,api,undefined,'#view=models&source=Codex');
  assert.deepEqual(groups(root),['service:codex']);
  for (const [id, label] of [['codex-a','Office'], ['codex-b','Personal']]) {
    assert.ok(root.querySelector('[data-catalog-route="'+id+'"]')?.textContent?.includes(label!));
  }
  const filter = root.querySelector<HTMLSelectElement>('#catalog-source')!;
  assert.equal(filter.value,'service:codex');
  const options = new Map([...filter.options].map(option => [option.value,option.textContent]));
  assert.equal(options.get('service:codex'),'Codex');
  assert.equal(options.get('provider:mirror-a'),'Mirror · mirror-a');
  assert.equal(options.get('provider:mirror-b'),'Mirror · mirror-b');
  assert.ok(options.has('provider:gemrouter'));
  assert.ok(!options.has('provider:gemrouter-2'));
  assert.ok(options.has('provider:gemrouter-3'));
  for (const [section, ids] of [['provider:gemrouter',['remote','gemrouter-2']],['provider:mirror-b',['mirror-b']]] as const) {
    const select = root.querySelector<HTMLSelectElement>('#catalog-source')!;
    select.value = section;
    select.dispatchEvent(new dom.window.Event('change'));
    assert.deepEqual(groups(root),[section]);
    assert.deepEqual([...root.querySelectorAll<HTMLElement>('[data-catalog-route]')].map(row=>row.dataset.catalogRoute).sort(),[...ids].sort());
  }
});

test('missing Claude opens its own enrollment and Antigravity reports only observed IDs and team slots',async t => {
  const api=new FixtureApi();
  api.state.workbenchFeatures={workspaceGit:false,catalogRefresh:true,isolatedAntigravityText:true};
  api.state.providers.push({...api.state.providers[1]!,id:'agy',kind:'antigravity',tag:undefined,label:'AG profile'});
  api.state.accounts.push({...api.state.accounts[1]!,id:'p1-native',providerId:'agy',catalogObservedAt:now,accessPolicy:{
    version:1,authKind:'consumer',source:'runtime',permissions:{interactive:true,orchestrate:false,rotate:false,delegate:false},reason:'personal'}});
  api.state.models.push({...api.state.models[1]!,accountId:'p1-native',providerId:'agy',id:'h',model:'gemini-4-hydrogen',label:'Hydrogen',discoveryStatus:'present',supportedReasoningEfforts:['low','medium','high','xhigh']});
  api.state.teamModels=teamModelProfiles(api.state.models,api.state.providers);
  const ui=await setup(t,api); ui.click('[data-view="models"]');
  assert.ok(groups(ui.root).indexOf('claude') > groups(ui.root).indexOf('machine:strix01+strix02'));
  assert.equal(ui.root.querySelector('[data-model-section="claude"] [data-catalog-route]'),null);
  const coverage=ui.root.querySelector('[data-antigravity-coverage="1"]')!;
  assert.match(coverage.textContent!,/1\/3.*1 modello distinto.*forte, bilanciato/);
  const model=ui.root.querySelector('[data-catalog-route="h"]')!;
  assert.doesNotMatch(model.textContent!,/Sviluppatore|Usa come sviluppatore/);
  ui.buttonText('Dettagli',model).click(); assert.match(ui.root.querySelector('dialog')!.textContent!,/Basso, Medio, Alto, Extra alto/);
  ui.root.querySelector<HTMLDialogElement>('dialog')!.close();
  ui.buttonText('Collega Claude').click();
  assert.equal(ui.root.querySelector('[data-preset="anthropic"]')?.getAttribute('aria-pressed'),'true');
  assert.equal(api.calls.some(call=>call.method==='POST' && call.path==='/api/connections'),false);
});
