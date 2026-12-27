import assert from 'node:assert/strict';
import test from 'node:test';
import type { ModelRoute } from '../src/contracts.ts';
import { defaultIntelligence } from '../src/shared/intelligent.ts';
import { teamModelProfiles } from '../src/shared/team-models.ts';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

class AccountCatalogApi extends FixtureApi {
  activationGate?: Promise<void>;
  constructor(native = false) {
    super(); this.native = native;
    this.state.workbenchFeatures = {workspaceGit:false,catalogRefresh:true,isolatedAntigravityText:true};
    this.state.providers.push({id:'agy',ownerId:'u1',label:'Antigravity fixture',kind:'antigravity',enabled:true,nodeIds:[],resourceGroupIds:[],createdAt:now});
    this.state.accounts.push({id:'personal',providerId:'agy',ownerId:'u1',label:'Replacement profile',status:'ready',shared:false,hasSecret:false,catalogObservedAt:now,
      accessPolicy:{version:1,authKind:'consumer',source:'runtime',permissions:{interactive:true,orchestrate:false,delegate:false,rotate:false},reason:'Solo chat personale.'}});
    this.state.accounts.push({...this.state.accounts.at(-1)!,id:'signed-out',label:'Disconnected profile',status:'unknown',catalogObservedAt:undefined});
    const models = ['gemini-4-hydrogen','claude-opus-4-6-thinking','claude-sonnet-4-6','gemini-3.8-flash','gpt-oss-120b-medium','gemini-2.5-pro','gemini-2.5-flash'];
    this.state.models.push(...models.map((model,i): ModelRoute => ({id:'agy-'+i,accountId:'personal',providerId:'agy',model,label:model,nodeIds:[],resourceGroupIds:[],capabilities:['chat'],enabled:false,archived:i<5,discoveryStatus:i===0?'present':'missing'})));
    this.state.models.push({...this.state.models.at(-7)!,id:'protected',accountId:'signed-out',archived:true,discoveryStatus:'missing'});
  }
  override async request<T>(method: string, path: string, body?: any): Promise<T> {
    if (method === 'PATCH' && path.startsWith('/api/models/')) {
      this.calls.push({method,path,body}); await this.activationGate;
      const model=this.state.models.find(model=>model.id===path.split('/').at(-1))!;
      Object.assign(model,{enabled:body.enabled,archived:!body.enabled}); return structuredClone(model) as T;
    }
    if (path === '/api/accounts/personal/login') { this.calls.push({method,path,body}); return {accountId:'personal',status:'pending'} as T; }
    return super.request<T>(method,path,body);
  }
}

function connectionCard(root: HTMLElement): HTMLElement {
  return Array.from(root.querySelectorAll<HTMLElement>('.connection-card')).find(card=>card.querySelector('h3')?.textContent==='Antigravity fixture')!;
}

for (const native of [false, true]) test(`explicit model uses smart management while respecting manual pins and prior rules in ${native ? 'VS Code' : 'Web'}`, async t => {
  for (const [choice,initial,selection,maxWaitMs] of [
    ['default',       'intelligent','intelligent',undefined],
    ['saved-pin',     'pinned',     'pinned',     undefined],
    ['saved-project', 'same-model', 'same-model', 15000],
    ['saved-chat',    'same-model', 'same-model', undefined],
    ['change',        'intelligent','same-model', null],
    ['reset',         'auto',       'pinned',     0],
  ] as const) {
    const api = new FixtureApi();
    api.native = native;
    if (choice === 'saved-pin') api.state.projects[0]!.routing = {strategy:'pinned', fallbackRouteIds:[]};
    if (choice === 'saved-chat') api.state.conversations[0]!.accountSelection = 'same-model';
    if (choice === 'saved-project') api.state.projects[0]!.routing = {strategy:'auto', accountSelection:'same-model', fallbackRouteIds:[], maxWaitMs:15000};
    if (choice === 'reset') api.state.projects[0]!.routing = {strategy:'auto', intentRouting:true, fallbackRouteIds:['qwen'], maxWaitMs:0};
    const {root,click,dom,flush} = await setup(t,api);
    click('#model-picker');
    const catalogue = root.querySelector<HTMLElement>('.model-picker-catalogue')!;
    assert.equal(catalogue.querySelector('.picker-policy-link'),null);
    click('.model-picker-tabs [aria-controls$="-pane-1"]');
    const selected = root.querySelector<HTMLInputElement>('.model-picker-policy:not([hidden]) .routing-strategy input:checked')!;
    assert.equal(selected.value, initial, choice);
    if (selection !== initial) click(`.routing-strategy input[value="${selection}"]`);
    click('.model-picker-tabs [aria-controls$="-pane-0"]');
    click('[data-route-id="remote"]'); await flush();
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value = 'Spiegami il contesto.'; input.dispatchEvent(new dom.window.Event('input'));
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true})); await flush();
    const {routeId,routing} = api.calls.find(call=>call.path.endsWith('/messages'))!.body;
    const pin = selection === 'pinned';
    assert.equal(routeId,'remote');
    assert.equal(routing.strategy,pin ? 'pinned' : 'auto');
    assert.equal(routing.waitOnly,choice==='reset' ? true : undefined);
    assert.equal(routing.accountSelection,selection === 'same-model' ? 'same-model' : undefined);
    assert.deepEqual(routing.intelligent,selection === 'intelligent' ? defaultIntelligence() : undefined);
    assert.deepEqual(routing.fallbackRouteIds,[]);
    assert.notEqual(routing.intentRouting,true);
    assert.equal(routing.maxWaitMs,maxWaitMs,choice);
  }
});

test('a format failure recovers the draft without switching models or replaying the turn', async t => {
  const api = new FixtureApi();
  const run = {...runFixture('failed'),mode:'chat' as const,errorCode:'TOOL_FORMAT'};
  api.state.runs = [run];
  const [request, reply] = api.state.conversations[0]!.messages;
  Object.assign(request!,{runId:run.id});
  Object.assign(reply!,{runId:run.id,status:'error',text:''});
  const ui = await setup(t, api);
  const notice = ui.root.querySelector<HTMLElement>('.chat-failure')!;
  assert.match(notice.textContent!, /Formato della risposta non valido/);
  ui.buttonText('Recupera domanda', notice).click();
  assert.equal(ui.root.querySelector<HTMLTextAreaElement>('#message-input')!.value,request!.text);
  assert.equal(ui.root.querySelector('dialog[open]'),null);
  assert.ok(api.calls.every(call=>!(call.method==='POST' && call.path.endsWith('/messages'))));
});

test('Antigravity verification points to the official client and recovers the user question', async t => {
  const api = new FixtureApi();
  const run = { ...runFixture('failed'), mode:'chat' as const, phase:'Google verification', errorCode:'ANTIGRAVITY_VERIFICATION_REQUIRED' };
  api.state.runs = [run];
  const thread=api.state.conversations[0]!;
  Object.assign(thread.messages[0]!, {runId:run.id});
  Object.assign(thread.messages[1]!, {runId:run.id,status:'error',text:''});
  const ui = await setup(t, api);
  const notice = ui.root.querySelector<HTMLElement>('.chat-failure')!;
  assert.match(notice.textContent!, /Google richiede la verifica dell’account/);
  assert.equal(notice.querySelector('a')?.href,'https://antigravity.google.com/');
  ui.buttonText('Scegli modello e recupera domanda', notice).click();
  assert.equal(ui.root.querySelector<HTMLTextAreaElement>('#message-input')!.value,thread.messages[0]!.text);
  assert.ok(ui.root.querySelector('.model-choice-dialog[open]'));
  assert.ok(api.calls.every(call=>!(call.method==='POST' && call.path.endsWith('/messages'))));
});

test('Antigravity checks the failed profile and opens the official verification without starting OAuth or resending', async t => {
  const verificationPath = '/api/accounts/personal/verification';
  const googleVerification = 'https://accounts.google.com/v3/signin/continue?continue=https%3A%2F%2Fdevelopers.google.com%2Fprofile';
  class VerificationApi extends AccountCatalogApi {
    verification = googleVerification;
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path === verificationPath) {
        this.calls.push({method,path,body});
        return {chatAccess:'verification-required',accountVerificationUri:this.verification} as T;
      }
      return super.request<T>(method,path,body);
    }
  }
  for (const ownerId of ['u1','u2']) await t.test(ownerId === 'u1' ? 'owner' : 'another account', async t => {
    const api = new VerificationApi();
    Object.assign(api.state.accounts.find(account => account.id === 'personal')!, {ownerId,nativeProfile:'isolated'});
    Object.assign(api.state.models.find(model => model.id === 'agy-0')!, {archived:false,enabled:true});
    const run = { ...runFixture('failed'), mode:'chat' as const, errorCode:'ANTIGRAVITY_VERIFICATION_REQUIRED' };
    run.tasks[0]!.attempts = [{id:'attempt',number:1,requestedRouteId:'qwen',routeId:'agy-0',status:'failed',startedAt:now}];
    api.state.runs = [run];
    const thread = api.state.conversations[0]!;
    Object.assign(thread.messages[0]!, {runId:run.id});
    Object.assign(thread.messages[1]!, {runId:run.id,status:'error',text:''});
    const ui = await setup(t, api);
    const notice = ui.root.querySelector<HTMLElement>('.chat-failure')!;
    if (ownerId !== 'u1') {
      assert.equal(notice.querySelector('button.primary'),null);
      assert.equal(notice.querySelector('a')?.href,'https://antigravity.google.com/');
      return;
    }
    const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value = 'Bozza da conservare';
    input.dispatchEvent(new ui.dom.window.Event('input'));
    ui.buttonText('Completa verifica Google', notice).click();
    await ui.flush();
    assert.deepEqual(api.calls.filter(call => call.path === verificationPath).map(call => call.method), ['POST']);
    assert.ok(!api.calls.some(call => call.path.endsWith('/login')));
    const dialog = ui.root.querySelector<HTMLDialogElement>('.login-dialog[open]')!;
    assert.match(dialog.textContent!, /Verifica Google richiesta/);
    assert.equal(dialog.querySelector('a')?.href, googleVerification);
    assert.equal(dialog.querySelector('a')?.rel, 'noopener noreferrer');
    api.verification = 'https://accounts.google.com/v3/signin/continue?continue=https%3A%2F%2Fevil.invalid';
    ui.buttonText('Ricontrolla accesso alla chat', dialog).click();
    await ui.flush();
    const retry = ui.root.querySelector<HTMLDialogElement>('.login-dialog[open]')!;
    assert.equal(retry.querySelector('a')?.href, 'https://antigravity.google.com/');
    ui.buttonText('Torna alla chat', retry).click();
    await ui.flush();
    assert.equal(ui.root.querySelector('dialog[open]'),null);
    assert.equal(ui.root.querySelector<HTMLTextAreaElement>('#message-input')!.value,'Bozza da conservare');
    assert.ok(api.calls.every(call=>!(call.method==='POST' && call.path.endsWith('/messages'))));
  });
});

for (const native of [false, true]) test(`reasoning choices follow the model and are sent with the turn in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  api.state.conversationDefaults = {preferredRouteId:'qwen'};
  const qwen = api.state.models.find(model => model.id === 'qwen')!;
  qwen.supportedReasoningEfforts = ['none', 'low', 'medium', 'xhigh'];
  api.state.models.push({...qwen, id:'other-effort', model:'second-engine', label:'Second engine', supportedReasoningEfforts:['minimal', 'high']});
  api.state.models.push({...qwen, id:'no-effort', model:'third-engine', label:'Third engine', supportedReasoningEfforts:undefined});
  const ui = await setup(t, api);
  const effort = ui.root.querySelector<HTMLSelectElement>('#reasoning-effort')!;
  const control = ui.root.querySelector<HTMLElement>('#effort-control')!;
  const available = () => [...effort.options].map(option => [option.value, option.textContent]);
  const selectModel = async (id: string) => {
    ui.click('#model-picker');
    ui.click(`dialog[open] [data-route-id="${id}"]`);
    await ui.flush();
  };
  await selectModel('qwen');
  assert.equal(control.hidden, false);
  assert.deepEqual(available(), [['none', 'Nessuno'], ['low', 'Basso'], ['medium', 'Medio'], ['xhigh', 'Extra alto']]);
  assert.equal(effort.value, 'low');
  assert.equal(effort.querySelector('option[data-peak]')?.getAttribute('aria-label'),'Extra alto · Massimo');
  assert.match(effort.title,/Extra alto/);
  effort.value = 'xhigh';
  effort.dispatchEvent(new ui.dom.window.Event('change'));
  await selectModel('other-effort');
  assert.deepEqual(available(), [['', 'Predefinito'], ['minimal', 'Minimo'], ['high', 'Alto']]);
  assert.equal(effort.value, '');
  assert.equal(effort.querySelector('option[data-peak]')?.getAttribute('aria-label'),'Alto · Massimo');
  await selectModel('no-effort');
  assert.equal(control.hidden, true);
  await selectModel('qwen');
  assert.equal(effort.value, 'xhigh');
  effort.value = 'medium';
  effort.dispatchEvent(new ui.dom.window.Event('change'));
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Spiega la differenza tra un thread e un processo.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#send');
  await ui.flush();
  const sent = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
  assert.equal(sent?.body.routeId, 'qwen');
  assert.equal(sent?.body.reasoningEffort, 'medium');
});

for (const native of [false, true]) test(`Nixlab exposes the native effort range and sends the selected maximum in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  const route = api.state.models.find(m => m.id === 'qwen')!;
  route.model = 'deepseek-v4.1-flash-1214-strixfold';
  route.label = 'Nixlab Obliterated';
  route.contextWindow = 1_048_558;
  route.supportedReasoningEfforts = ['none','low','high','max','medium','minimal','xhigh','high'];
  route.reasoningEffortFormat = 'chat-completions';
  const ui = await setup(t, api);
  ui.click('#model-picker');
  const choice = 'dialog[open] [data-route-id="qwen"]';
  assert.match(ui.root.querySelector(choice)!.textContent!, /Minimo.+Massimo/);
  ui.click(choice);
  await ui.flush();
  const control = ui.root.querySelector<HTMLSelectElement>('#reasoning-effort')!;
  assert.deepEqual([...control.options].map(o=>o.textContent),['Nessuno','Minimo','Basso','Medio','Alto','Extra alto','Massimo']);
  assert.equal(control.value,'low');
  control.value='max';
  control.dispatchEvent(new ui.dom.window.Event('change'));
  await ui.app.refresh();
  assert.equal(control.value,'max');
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  assert.equal(input.maxLength,1_000_000);
  input.value = 'Spiega il flusso di esecuzione.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#send');
  await ui.flush();
  assert.equal(api.calls.find(c=>c.method==='POST' && c.path.endsWith('/messages'))?.body.reasoningEffort,'max');
});

for (const native of [false, true]) test(`local reasoning follows the engine's on/off or level contract in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  const qwen = api.state.models[0]!;
  qwen.supportedReasoningEfforts = ['none','low'];
  qwen.reasoningEffortFormat = 'toggle';
  api.state.models.push({...qwen, id:'levels', model:'second-engine', label:'Second engine', reasoningEffortFormat:'template'});
  const ui = await setup(t, api);
  const control = ui.root.querySelector<HTMLSelectElement>('#reasoning-effort')!;
  const labels = () => [...control.options].map(option => option.textContent);
  const selectModel = async (id: string) => {
    ui.click('#model-picker');
    ui.click(`dialog[open] [data-route-id="${id}"]`);
    await ui.flush();
  };
  await selectModel('levels');
  assert.deepEqual(labels(), ['Nessuno', 'Basso']);
  await selectModel('qwen');
  assert.deepEqual(labels(), ['Disattivato','Attivo']);
  assert.equal(control.value, 'low');
  control.value = 'none';
  control.dispatchEvent(new ui.dom.window.Event('change'));
  await selectModel('levels');
  assert.equal(control.value, 'low');
  await selectModel('qwen');
  await ui.app.refresh();
  assert.equal(control.value, 'none');
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Cerca sul web la documentazione di Node.js';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#send');
  await ui.flush();
  const sent = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
  assert.equal(sent?.body.routeId,'qwen');
  assert.equal(sent?.body.reasoningEffort,'none');
});

for (const role of ['operator','member'] as const) test(`a shared switch blockage has a single notice and permission-aware review for ${role}`, async t => {
  class LocalApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path === '/api/lifecycle') {
        this.calls.push({method,path});
        return [] as T;
      }
      return super.request<T>(method,path,body);
    }
  }
  const api = new LocalApi();
  api.state.user.role = role;
  const qwen = api.state.models[0]!;
  api.state.models.push({...qwen, id:'deepseek', model:'other-local', label:'DeepSeek'});
  api.state.routeAvailability = ['qwen','deepseek'].map(routeId => ({
    routeId,status:'unavailable',queueCount:0,activeCount:0,resourceGroupIds:['dual'],busyResourceIds:[],busyResourceLabels:[],
    lifecycleUncertain:true,source:'configuration',reason:'Esito del cambio da verificare',observedAt:now,
  }));
  const ui = await setup(t, api);
  ui.click('#model-picker');
  const picker = ui.root.querySelector('.model-choice-dialog[open]')!;
  assert.equal(picker.querySelectorAll('.switch-blocked:disabled').length,2);
  assert.equal(picker.querySelectorAll('.model-switch-notice').length,1);
  const button = picker.querySelector<HTMLButtonElement>('.model-switch-notice button');
  assert.equal(!!button,role === 'operator');
  button?.click();
  await ui.flush();
  assert.deepEqual(api.calls.filter(c=>c.path.startsWith('/api/lifecycle')).map(c=>c.method),role === 'operator' ? ['GET'] : []);
  api.emit({type:'routing.updated',data:{routeAvailability:[]}});
  await ui.flush();
  assert.equal(picker.querySelector('.model-switch-notice'),null);
  assert.equal(picker.querySelector<HTMLButtonElement>('[data-route-id="qwen"]')!.disabled,false);
});

for (const native of [false,true]) test(`the complete catalogue opens by provider in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  api.state.workbenchFeatures = {workspaceGit:false,catalogRefresh:true,isolatedAntigravityText:true};
  for (const [family, kinds, catalog] of [
    ['codex', 'codex', ['gpt-6-luna','gpt-6.1-sol','gpt-6.2-astra','gpt-6.1-terra']],
    ['claude', 'anthropic', ['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5','claude-fable-5-2']],
    ['agy', 'antigravity', ['gemini-4-hydrogen','gemini-4-carbon','gemini-4-neon','claude-opus-5-5']]
  ] as const) {
    api.state.providers.push({id:family,ownerId:'u1',label:family,kind:kinds,enabled:true,nodeIds:[],resourceGroupIds:[],createdAt:now});
    api.state.accounts.push({id:family,providerId:family,ownerId:'u1',label:family,status:'ready',shared:false,hasSecret:true});
    api.state.models.push(...catalog.map((model, index): ModelRoute => ({
      id:`${family}-${index}`, accountId:family, providerId:family, model, label:model, nodeIds:[], resourceGroupIds:[], capabilities:['chat','tools'], enabled:true, discoveryStatus:'present'
    })));
  }
  api.state.teamModels = teamModelProfiles(api.state.models, api.state.providers);
  assert.equal(Object.keys(api.state.teamModels).length,9);
  api.state.conversationDefaults = {preferredRouteId:'qwen'};
  api.state.projects[0]!.routing = {strategy:'auto', intentRouting:true, fallbackRouteIds:[]};
  const ui = await setup(t, api);
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Qwen/);
  ui.click('#model-picker');
  const dialog = ui.root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  assert.ok(dialog.querySelector('[data-model-key="team-auto"]'));
  for (const family of ['codex','claude','agy']) {
    for (const index of [0,1,2,3]) assert.ok(dialog.querySelector(`[data-route-id="${family}-${index}"]`), family + '-' + index);
  }
  assert.match(dialog.textContent!,/Leggero/);
  assert.equal(dialog.querySelectorAll('details[data-model-section][open]').length,0);
  const search = dialog.querySelector<HTMLInputElement>('input[type=search]')!;
  search.value = 'fable';
  search.dispatchEvent(new ui.dom.window.Event('input'));
  assert.ok(dialog.querySelector('details[open] [data-route-id="claude-3"]'));
  search.value = '';
  search.dispatchEvent(new ui.dom.window.Event('input'));
  assert.equal(dialog.querySelectorAll('details[data-model-section][open]').length,0);
  assert.equal(dialog.querySelector('[data-route-id="qwen"]')?.closest('[data-model-section]')?.querySelector('[data-inference-origin="local"]')?.textContent,'Locale');
  assert.equal(dialog.querySelector('[data-route-id="codex-0"]')?.closest('[data-model-section]')?.querySelector('[data-inference-origin="cloud"]')?.textContent,'Cloud');
  ui.click('[data-origin-filter="local"]');
  assert.equal(dialog.querySelector('[data-origin-filter="local"]')?.getAttribute('aria-pressed'),'true');
  assert.ok(dialog.querySelector('[data-route-id="qwen"]'));
  assert.equal(dialog.querySelector('[data-inference-origin="cloud"]'),null);
  assert.equal(dialog.querySelector('[data-model-key="team-auto"]'),null);
  ui.click('[data-origin-filter="cloud"]');
  assert.ok(dialog.querySelector('[data-route-id="codex-0"]'));
  assert.equal(dialog.querySelector('[data-inference-origin="local"]'),null);
  ui.click('[data-origin-filter="all"]');
  ui.click('[data-model-key="team-auto"]');
  await ui.flush();
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Modello automatico/);
  assert.equal(ui.root.querySelector('#model-picker [data-inference-origin]'),null);
  ui.click('#model-picker');
  ui.click('[data-route-id="qwen"]');
  await ui.flush();
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Qwen/);
  ui.click('#wb-activitybar [data-activity="conversations"]');
  ui.click('#new-conversation');
  await ui.flush();
  const created = api.calls.find(call => call.method === 'POST' && call.path === '/api/conversations');
  assert.equal(created?.body.intentRouting,true);
  assert.equal(created?.body.routeId,undefined);
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Modello automatico/);
});
for (const native of [false, true]) test(`Codex submits included chat with a pinned profile and Claude opens its own session in ${native ? 'VS Code' : 'Web'}`, async t => {
  const opened: Array<{ model?: string; remoteControl?: boolean }> = [];
  const clipboard: string[] = [];
  let hostChecks = 0;
  const api = Object.assign(new FixtureApi(), {
    native,
    copyText: async (text: string) => { clipboard.push(text); },
    ...(native ? {
      claudeHostStatus: async () => { hostChecks++; return 'signed-in' as const; },
      openClaudeSubscription: async (model?: string, remoteControl?: boolean) => { opened.push({model,remoteControl}); return true; },
    } : {}),
  });
  api.state.includedUsageOnly = true;
  api.state.projects[0]!.targetId = undefined;
  api.state.projects[0]!.workspace = undefined;
  api.state.providers.push({ id: 'codex-personal', label: 'Codex', kind: 'codex', enabled: true, nodeIds: [], resourceGroupIds: [], createdAt: now });
  const account = {
    id:'codex-personal', providerId:'codex-personal', label:'Personale', ownerId:'u1', status:'ready', shared:false, hasSecret:false,
    accessPolicy:{version:1,authKind:'consumer',source:'runtime',permissions:{interactive:true,orchestrate:false,delegate:false,rotate:false},reason:'Solo chat diretta.'},
    codexIncludedUsage:{eligible:true,observedAt:now,reason:''},
  } satisfies typeof api.state.accounts[number];
  api.state.accounts.push(account);
  api.state.models.push({
    id: 'personal-astra', accountId: 'codex-personal', providerId: 'codex-personal', model: 'gpt-6.2-astra', label: 'GPT-6.2 Astra',
    nodeIds: [], resourceGroupIds: [], capabilities: ['chat'], enabled: true, discoveryStatus: 'present',
  });
  const ui = await setup(t, api);
  const draft = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value = 'Bozza per Claude\n';
  draft.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#model-picker');
  const picker = ui.root.querySelector('.model-choice-dialog')!;
  const route = picker.querySelector<HTMLButtonElement>('[data-route-id="personal-astra"]')!;
  assert.equal(route.disabled, false);
  assert.match(route.textContent!, /Abbonamento incluso · chat diretta/);
  assert.equal(route.closest('[data-model-section]')?.querySelector('[data-inference-origin="cloud"]')?.textContent,'Cloud');
  const external = picker.querySelector('[data-model-section="claude:subscription"]')!;
  assert.equal(external.querySelectorAll('[data-route-id]').length, 0);
  ui.buttonText('Apri Claude Code', external).click();
  const dialog = ui.root.querySelector<HTMLDialogElement>('dialog[open]')!;
  await ui.flush();
  assert.equal(hostChecks,native ? 1 : 0);
  assert.equal(dialog.querySelector('.claude-host-status')?.textContent,native ? 'Abbonamento personale Claude collegato su questa macchina.' : undefined);
  assert.deepEqual(clipboard, []);
  ui.buttonText('Copia testo della bozza',dialog).click();
  await ui.flush();
  assert.deepEqual(clipboard, ['Bozza per Claude\n']);
  assert.equal(draft.value,'Bozza per Claude\n');
  const model = dialog.querySelector<HTMLSelectElement>('select')!;
  model.value = 'sonnet'; model.dispatchEvent(new ui.dom.window.Event('change'));
  assert.equal(dialog.querySelector<HTMLAnchorElement>('a[href="https://claude.ai/code"]')?.textContent, 'Apri Claude Code sul web');
  if (native) {
    ui.buttonText('Avvia Controllo remoto', dialog).click(); await ui.flush();
    assert.deepEqual(opened, [{ model:'sonnet',remoteControl:true }]);
    assert.equal(dialog.open, false);
  } else {
    dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    assert.equal(dialog.querySelector('code')?.textContent, 'claude --remote-control --model claude-sonnet-5-5');
    assert.ok(ui.buttonText('Copia comando', dialog));
    dialog.close();
  }
  assert.equal(api.calls.some(call => call.method === 'POST' && /\/runs|\/messages|\/connections/.test(call.path)), false);
  ui.click('#model-picker');
  ui.click('[data-route-id="personal-astra"]');
  await ui.flush();
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/GPT-6.2 Astra/);
  const mode = ui.root.querySelector<HTMLSelectElement>('#mode-select')!;
  assert.equal(mode.value,'chat');
  assert.equal(mode.querySelector<HTMLOptionElement>('[value=mission]')!.disabled,true);
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Fammi un esempio di implementazione TypeScript.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#send');
  await ui.flush();
  const sent = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
  assert.equal(sent?.body.mode,'chat');
  assert.equal(sent?.body.routeId,'personal-astra');
  assert.deepEqual(sent?.body.routing,{strategy:'pinned',fallbackRouteIds:[],intentRouting:false});
  api.state.runs = [];
  account.codexIncludedUsage = { eligible:false, observedAt:now, reason:'Disattiva la ricarica automatica in Codex.' };
  await ui.app.refresh();
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/GPT-6.2 Astra/);
  input.value = 'Ripeti la spiegazione.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  assert.equal(ui.root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
  ui.click('#model-picker');
  const blocked = ui.root.querySelector<HTMLButtonElement>('dialog[open] [data-route-id="personal-astra"]')!;
  assert.equal(blocked.disabled,true);
  assert.match(blocked.textContent!,/Disattiva la ricarica automatica/);
  blocked.closest('dialog')!.close();
  ui.click('#model-picker');
  ui.click('dialog[open] [data-route-id="qwen"]');
  await ui.flush();
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Qwen/);
  assert.equal(mode.querySelector<HTMLOptionElement>('[value=auto]')!.disabled,false);
  ui.click('#model-picker');
  assert.equal(ui.root.querySelector<HTMLInputElement>('dialog[open] .routing-strategy input:checked')!.value,'intelligent');
  ui.root.querySelector<HTMLDialogElement>('dialog[open]')!.close();
  ui.click('[data-view="connections"]');
  assert.equal(ui.root.querySelector('a[href="https://chatgpt.com/settings/usage"]')?.textContent,'Utilizzo e crediti Codex');
  ui.click('#quick-connect');
  const wizard = ui.root.querySelector<HTMLDialogElement>('dialog[open]')!;
  const tiles = Array.from(wizard.querySelectorAll<HTMLButtonElement>('.provider-tiles .provider-tile'));
  assert.deepEqual(tiles.map(tile => tile.dataset.preset), ['codex', 'antigravity', 'claude-subscription']);
  assert.match(tiles[2]!.textContent!, /Claude Code.*sessione ufficiale/u);
  assert.doesNotMatch(tiles[2]!.textContent!, /Claude Code CLI/u);
  tiles[2]!.click();
  assert.match(ui.root.querySelector('dialog[open]')!.textContent!, /Apri Claude Code sul web/u);
  assert.equal(api.calls.filter(call => call.method === 'POST' && /\/runs|\/messages|\/connections/.test(call.path)).length, 1);
  wizard.close();
  ui.root.querySelector<HTMLDialogElement>('dialog[open]')?.close();
  Object.assign(account,{codexExtraCreditsEnabled:true,accessPolicy:{...account.accessPolicy,permissions:{...account.accessPolicy.permissions,interactive:true}}});
  await ui.app.refresh();
  ui.click('[data-view="control"]');
  ui.click('#model-picker');
  const availableCodex = ui.root.querySelector<HTMLButtonElement>('dialog[open] [data-route-id="personal-astra"]')!;
  assert.equal(availableCodex.disabled,false);
  assert.match(availableCodex.textContent!, /crediti extra consentiti/);
});

for (const native of [false,true]) test(`one active Antigravity profile selects the model directly without a project folder in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new AccountCatalogApi(native);
  api.state.projects[0]!.targetId = undefined;
  api.state.projects[0]!.workspace = undefined;
  api.state.accounts.find(account => account.id === 'personal')!.nativeProfile = 'isolated';
  const model = api.state.models.find(model => model.id === 'agy-0')!;
  Object.assign(model, { enabled:true, archived:false });
  api.state.accounts.push({...api.state.accounts.find(account=>account.id==='personal')!,id:'owner-archive'});
  api.state.models.push({...model,id:'archived-hydrogen',accountId:'owner-archive',enabled:false,archived:true});
  const ui = await setup(t, api);
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Spiega il legame con la risposta precedente.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#model-picker');
  ui.click('dialog[open] [data-route-id="agy-0"]');
  await ui.flush();
  assert.equal(ui.root.querySelector('dialog[open].model-choice-dialog, dialog[open].model-access-dialog'),null);
  assert.equal(input.value,'Spiega il legame con la risposta precedente.');
  assert.equal(ui.root.querySelector('#model-label')!.textContent,'Gemini 4 Hydrogen');
  assert.equal(ui.root.querySelector<HTMLSelectElement>('#mode-select')!.value,'chat');
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/') || call.path.endsWith('/login') || call.path.endsWith('/messages')),false);
  ui.click('#send');
  await ui.flush();
  const turn = api.calls.find(call=>call.path === '/api/conversations/c1/messages');
  assert.equal(turn?.body.routeId,'agy-0');
  assert.equal(turn?.body.mode,'chat');
  assert.deepEqual(turn?.body.routing,{strategy:'pinned',fallbackRouteIds:[],intentRouting:false});
});

function selectAccount(ui: Awaited<ReturnType<typeof setup>>, index = 0): void {
  ui.click('[data-view="connections"]');
  const buttons=Array.from(connectionCard(ui.root).querySelectorAll<HTMLButtonElement>('button')).filter(button=>button.textContent?.trim()==='Scegli modello');
  assert.equal(buttons[index]!.disabled,false); buttons[index]!.click();
}

for (const native of [false,true]) test(`account catalogue ${native?'VS Code':'Web'} retains archived choices and restores only the explicitly selected current model`, async t => {
  const api=new AccountCatalogApi(native),ui=await setup(t,api); selectAccount(ui);
  const dialog=ui.root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  assert.match(dialog.querySelector('.model-choice-count')!.textContent!,/1 modelli nel catalogo · 0 selezionabili/);
  assert.match(dialog.textContent!,/Gemini 4 Hydrogen/);
  assert.match(dialog.querySelector('.account-catalog-history summary')!.textContent!,/6 modelli non presenti/);
  assert.equal(dialog.querySelector<HTMLDetailsElement>('.account-catalog-history')!.open,false);
  assert.equal(dialog.querySelectorAll('[data-activate-route-id]').length,1);
  assert.equal(dialog.querySelector<HTMLButtonElement>('[data-route-id="agy-1"]')!.disabled,true);
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/')),false,'Opening the catalogue must not restore any profile');
  ui.click('[data-activate-route-id="agy-0"]'); await ui.flush();
  assert.deepEqual(api.calls.filter(call=>call.path.startsWith('/api/models/')), [{method:'PATCH',path:'/api/models/agy-0',body:{enabled:true}}]);
  assert.equal(ui.root.querySelector('.model-choice-dialog'),null);
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/hydrogen/i);
  assert.equal(api.state.models.filter(model=>model.providerId==='agy'&&model.enabled).length,1);
  assert.equal(api.state.models.find(model=>model.id==='protected')!.archived,true);
  assert.equal(api.calls.some(call=>call.path.endsWith('/messages')),false,'Activation is not inference');
  ui.click('#model-picker'); assert.equal(ui.root.querySelector<HTMLInputElement>('.routing-strategy input:checked')!.value,'pinned');
});

test('completed Antigravity login confirms OAuth separately, then opens the catalogue on request', async t => {
  const api=new AccountCatalogApi(),ui=await setup(t,api);
  ui.click('[data-view="connections"]');ui.buttonText('Modifica',connectionCard(ui.root)).click();
  ui.buttonText('Accedi di nuovo',ui.root.querySelector('.account-edit-dialog')!).click();await ui.flush();
  api.emit({type:'account.login',data:{accountId:'personal',status:'complete'}});await ui.flush();
  const result = ui.root.querySelector<HTMLDialogElement>('.login-dialog[open]')!;
  assert.match(result.textContent!,/Autorizzazione Google completata/);
  assert.doesNotMatch(result.textContent!,/Accesso alla chat verificato/);
  assert.equal(ui.root.querySelector('.model-choice-dialog[open]'),null);
  ui.buttonText('Scegli modello',result).click();
  assert.ok(ui.root.querySelector('[data-activate-route-id="agy-0"]'));
  ui.buttonText('Aggiorna catalogo',ui.root.querySelector('.model-choice-dialog')!).click();await ui.flush();
  assert.equal(api.calls.filter(call=>call.method==='POST'&&call.path==='/api/accounts/personal/discover').length,1);
  assert.equal(api.calls.some(call=>call.path==='/api/connections'),false,'Retry cannot create a duplicate connection');
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/')),false);
});

test('the chat picker exposes Hydrogen via API and archived personal access without counting the latter as an active account', async t => {
  const api = new AccountCatalogApi();
  Object.assign(api.state.models.find(model=>model.id==='remote')!,{model:'gemini-4-hydrogen',label:'Gemini 4 Hydrogen'});
  const ui = await setup(t, api);
  ui.click('#model-picker');
  const personal = ui.root.querySelector<HTMLButtonElement>('[data-route-id="agy-0"]')!;
  assert.match(personal.textContent!,/1 profilo personale.*da attivare/);
  const apiRow = ui.root.querySelector('[data-route-id="remote"]')!;
  assert.match(apiRow.textContent!,/1 account abilitato/);
  assert.notEqual(personal.closest('[data-model-section]'), apiRow.closest('[data-model-section]'));
  personal.click();
  ui.click('[data-access-route-id="agy-0"]');
  await ui.flush();
  assert.ok(ui.root.querySelector('[data-activate-route-id="agy-0"]'));
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/')),false);
});

test('Add account on an Antigravity provider opens the dedicated enrollment and login for the new profile', async t => {
  const api = new AccountCatalogApi();
  const request = api.request.bind(api);
  api.request = async <T>(method: string, path: string, body?: any) => {
    if (path === '/api/connections') {
      api.calls.push({method,path,body});
      return { status:'login-required',provider:api.state.providers.at(-1),account:{id:'new-profile'},models:[],nextAction:{kind:'login',accountId:'new-profile'} } as T;
    }
    if (path === '/api/accounts/new-profile/login') {
      api.calls.push({method,path,body}); return {status:method==='GET'?'idle':'starting',accountId:'new-profile'} as T;
    }
    return request<T>(method,path,body);
  };
  const ui = await setup(t, api);
  ui.click('[data-view="connections"]');
  ui.buttonText('Aggiungi account',connectionCard(ui.root)).click();
  const dialog = ui.root.querySelector<HTMLDialogElement>('.connection-dialog')!;
  assert.equal(dialog.querySelector('h2')!.textContent,'Aggiungi account · Antigravity fixture');
  assert.equal(dialog.querySelector<HTMLElement>('.provider-tiles')!.hidden,true);
  assert.equal(dialog.querySelector<HTMLInputElement>('input[placeholder^="Personale"]')!.value,'');
  dialog.querySelector('form')!.dispatchEvent(new ui.dom.window.Event('submit',{cancelable:true}));
  await ui.flush();
  const enrollment = api.calls.find(call=>call.path==='/api/connections')!;
  assert.equal(enrollment.body.createAccount,true);
  assert.equal(enrollment.body.providerId,'agy');
  assert.equal(enrollment.body.accountId,undefined);
  assert.ok(api.calls.some(call=>call.path==='/api/accounts/new-profile/login'&&call.method==='POST'));
});

test('signed-out account, unknown catalogue, revoked access, remote workspace and missing isolation retain catalogue explanations without activation',async t=>{
  const cases: Array<[string,(api:AccountCatalogApi)=>void,RegExp]> = [
    ['signed out',api=>{api.state.accounts.find(account=>account.id==='personal')!.status='unknown';},/Accesso dell’account non verificato/],
    ['unknown catalogue',api=>{api.state.models.find(model=>model.id==='agy-0')!.discoveryStatus='unverified';},/Aggiorna il catalogo/],
    ['revoked access',api=>{api.state.accounts.find(account=>account.id==='personal')!.accessIssue={kind:'service-disabled',code:'FIXTURE_REVOKED',message:'Accesso ritirato dalla fixture',observedAt:now};},/Accesso ritirato/],
    ['remote workspace',api=>{api.state.targets[0]!.kind='ssh';},/Per SSH scegli un profilo CLI isolato autorizzato o un modello via API/],
    ['missing isolation',api=>{api.state.workbenchFeatures!.isolatedAntigravityText=false;},/Isolamento in sola lettura non disponibile/],
    ['non-owner',api=>{api.state.accounts.find(account=>account.id==='personal')!.ownerId='u2';},/soltanto dal titolare/],
  ];
  for (const [label,change,reason] of cases) await t.test(label,async t=>{
    const api=new AccountCatalogApi(); change(api); const ui=await setup(t,api);selectAccount(ui);
    const dialog=ui.root.querySelector('.model-choice-dialog')!;
    assert.match(dialog.querySelector('[data-route-id="agy-0"]')!.textContent!,reason);
    assert.equal(dialog.querySelectorAll('[data-activate-route-id]').length,0);
    assert.equal(dialog.querySelector<HTMLButtonElement>('[data-route-id="agy-0"]')!.disabled,true);
    assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/')),false);
  });
});

test('account catalogue uses coordinator availability and does not promote a missing model',async t=>{
  const api=new AccountCatalogApi();Object.assign(api.state.models.find(model=>model.id==='agy-0')!,{enabled:true,archived:false});
  api.state.interactiveRouteAvailability=[{routeId:'agy-0',status:'unavailable',reason:'Risorsa in quarantena dalla fixture',queueCount:0,observedAt:now}];
  const ui=await setup(t,api);selectAccount(ui);
  assert.equal(ui.root.querySelector<HTMLButtonElement>('[data-route-id="agy-0"]')!.disabled,true);
  assert.match(ui.root.querySelector('[data-route-id="agy-0"]')!.textContent!,/Risorsa in quarantena/);
  assert.equal(ui.root.querySelectorAll('[data-activate-route-id]').length,0);
});

for (const sharedAccess of [true, false]) test(sharedAccess
  ? 'a teammate can choose a shared Codex model from the chat without selecting or signing into a profile'
  : 'a teammate sees the Codex access blocker in the picker and in connections', async t => {
  const api = new FixtureApi();
  const reason = 'La quota inclusa non è abilitata per il team.';
  api.state.includedUsageOnly = true;
  api.state.teamCloudSubscriptions = true;
  api.state.providers.push({id:'codex-team', ownerId:'another-user', label:'Codex', kind:'codex', enabled:true,
    nodeIds:[], resourceGroupIds:[], createdAt:now});
  api.state.accounts.push({id:'team-profile', providerId:'codex-team', ownerId:'another-user', label:'Connected profile',
    shared:true, teamSubscription:true, status:'ready', hasSecret:false, nativeProfile:'isolated',
    accessPolicy:{version:1, authKind:'consumer', source:'runtime', reason:sharedAccess ? 'Team chat' : reason,
      permissions:{interactive:sharedAccess, orchestrate:false, delegate:false, rotate:sharedAccess}}});
  api.state.models.push({id:'astra-team', accountId:'team-profile', providerId:'codex-team', model:'gpt-6.2-astra',
    label:'GPT-6.2 Astra', enabled:true, nodeIds:[], resourceGroupIds:[], capabilities:['chat']});
  api.state.routeAvailability = [{routeId:'astra-team', status:'unavailable', reason:'Solo chat diretta', queueCount:0, observedAt:now}];
  api.state.interactiveRouteAvailability = [{routeId:'astra-team', status:sharedAccess ? 'available' : 'disabled', reason:sharedAccess ? 'Pronto' : reason, queueCount:0, observedAt:now}];
  const ui = await setup(t, api);
  ui.click('#model-picker');
  const option = ui.root.querySelector<HTMLButtonElement>('[data-route-id="astra-team"]')!;
  if (!sharedAccess) {
    assert.equal(option.disabled, true);
    assert.equal(option.querySelector('.model-choice-detail')?.textContent, reason);
    ui.root.querySelector<HTMLDialogElement>('.model-choice-dialog')!.close();
    ui.click('[data-view="connections"]');
    const card = [...ui.root.querySelectorAll('.connection-card')].find(item => item.querySelector('h3')?.textContent === 'Codex')!;
    assert.match(card.textContent!, /Accesso non disponibile/u);
    assert.ok(card.textContent!.includes(reason));
    return;
  }
  assert.equal(option.disabled, false);
  assert.match(option.textContent!, /Abbonamento del team/);
  assert.doesNotMatch(option.textContent!, /Connected profile/);
  option.click(); await ui.flush();
  assert.equal(ui.root.querySelector('.model-access-dialog[open]'), null);
  assert.equal(ui.root.querySelector('#model-label')!.textContent, 'GPT-6.2 Astra');
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Spiega il materiale di prova.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#send'); await ui.flush();
  const sent = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
  assert.equal(sent?.body.routeId, 'astra-team');
  assert.equal(sent?.body.mode, 'chat');
  assert.equal(sent?.body.routing.strategy, 'pinned');
});

test('a manually configured HTTP model without an enumerable catalogue remains selectable without activation',async t=>{
  const api=new FixtureApi();api.state.accounts[0]!.status='unknown';api.state.models[0]!.discoveryStatus='unverified';
  const ui=await setup(t,api);ui.click('[data-view="connections"]');ui.buttonText('Scegli modello').click();
  assert.match(ui.root.querySelector('.model-choice-count')!.textContent!,/catalogo non verificato/);
  assert.equal(ui.root.querySelector<HTMLButtonElement>('[data-route-id="qwen"]')!.disabled,false);
  ui.click('[data-route-id="qwen"]');await ui.flush();
  assert.equal(ui.root.querySelector('.model-choice-dialog'),null);
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/')),false);
});

for (const native of [false, true]) test(`Claude personal uses the current chat in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  api.state.includedUsageOnly = true;
  api.state.projects[0]!.targetId = undefined;
  api.state.projects[0]!.workspace = undefined;
  api.state.providers.push({
    id: 'claude-personal', ownerId: 'u1', label: 'Claude Code CLI', kind: 'claude-cli', claudeSubscription: true,
    enabled: true, nodeIds: [], resourceGroupIds: [], createdAt: now,
  });
  api.state.accounts.push({
    id: 'claude-owner', providerId: 'claude-personal', ownerId: 'u1', label: 'Private profile', shared: false,
    status: 'ready', hasSecret: false, accessPolicy: {
      version: 1, authKind: 'consumer', source: 'runtime', reason: 'Abbonamento personale',
      permissions: { interactive: true, orchestrate: false, delegate: false, rotate: false },
    },
  });
  api.state.models.push({
    id: 'personal-sonnet', providerId: 'claude-personal', accountId: 'claude-owner', model: 'sonnet', label: 'Claude Sonnet',
    nodeIds: [], resourceGroupIds: [], capabilities: ['chat'], supportedReasoningEfforts: ['low', 'medium', 'high'],
    enabled: true, discoveryStatus: 'present',
  });
  api.state.teamModels = teamModelProfiles(api.state.models, api.state.providers);
  api.state.routeAvailability = [{routeId:'personal-sonnet',status:'disabled',reason:'Solo chat diretta',queueCount:0,observedAt:now}];
  api.state.interactiveRouteAvailability = [{routeId:'personal-sonnet',status:'available',reason:'Abbonamento personale',queueCount:0,observedAt:now}];
  const ui = await setup(t, api);
  ui.click('#model-picker');
  const picker = ui.root.querySelector<HTMLDialogElement>('.model-choice-dialog[open]')!;
  const option = picker.querySelector<HTMLButtonElement>('[data-route-id="personal-sonnet"]')!;
  assert.equal(option.disabled, false);
  assert.match(option.textContent!, /Claude Sonnet.*Abbonamento personale · chat diretta/);
  assert.doesNotMatch(option.textContent!, /Private profile/);
  assert.equal(option.closest('[data-model-section]')?.querySelector('[data-inference-origin="cloud"]')?.textContent, 'Cloud');
  assert.equal(option.closest('[data-model-section]')?.querySelector('h3')?.textContent, 'Claude Code');
  assert.doesNotMatch(picker.textContent!, /Claude Code CLI/u);
  assert.equal(picker.querySelector('[data-model-section="claude:subscription"]'), null);
  assert.doesNotMatch(picker.textContent!, /Claude personale vale per questa conversazione/);
  picker.querySelector<HTMLInputElement>('#make-default-orchestrator')!.click();
  const currentOption = picker.querySelector<HTMLButtonElement>('[data-route-id="personal-sonnet"]')!;
  assert.match(currentOption.textContent!, /La scelta vale per la chat corrente/);
  currentOption.click(); await ui.flush();
  assert.equal(ui.root.querySelector('.model-choice-dialog[open]'), null);
  assert.equal(ui.root.querySelector('.model-access-dialog[open]'), null);
  assert.equal(ui.root.querySelector('#model-label')!.textContent, 'Claude Sonnet');
  assert.equal(ui.root.querySelector<HTMLSelectElement>('#mode-select')!.value, 'chat');
  assert.equal(ui.root.querySelector<HTMLOptionElement>('#mode-select [value=mission]')!.disabled, true);
  assert.equal(ui.root.querySelector<HTMLSelectElement>('#mode-select')!.hidden, true);
  assert.equal(ui.root.querySelector<HTMLElement>('#approval-control')!.hidden, false);
  const effort = ui.root.querySelector<HTMLSelectElement>('#reasoning-effort')!;
  effort.value = 'high';
  effort.dispatchEvent(new ui.dom.window.Event('change'));
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Continua la spiegazione del turno precedente.';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('#send'); await ui.flush();
  const call = api.calls.find(entry => entry.method === 'POST' && entry.path.endsWith('/messages'));
  assert.equal(call?.path, '/api/conversations/c1/messages');
  assert.equal(call?.body.routeId, 'personal-sonnet');
  assert.equal(call?.body.mode, 'chat');
  assert.equal(call?.body.reasoningEffort, 'high');
  assert.deepEqual(call?.body.routing, {strategy:'pinned',fallbackRouteIds:[],intentRouting:false});
  assert.equal(api.calls.some(entry => entry.method === 'PATCH' && entry.path === '/api/projects/p1'), false);

  api.state.projects[0]!.targetId = 'coordinator';
  api.state.projects[0]!.workspace = 'fixture';
  api.state.projects[0]!.verifyRecipeIds = [];
  delete api.state.projects[0]!.deploymentRecipeId;
  api.state.runs = [{ ...runFixture('succeeded'), mode:'chat' }];
  api.state.defaultMissionPlannerRouteId = 'qwen';
  api.state.providers.find(provider => provider.id === 'cluster')!.baseUrl = 'http://127.0.0.1:8082/v1';
  await ui.app.refresh();
  input.value = 'Mi scrivi un file chiamato test.txt nel progetto?';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  const approval = ui.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  assert.equal(approval.value, 'manual');
  assert.match(ui.root.querySelector('#model-label')!.textContent!, /Claude Sonnet/);
  approval.value = 'automatic';
  approval.dispatchEvent(new ui.dom.window.Event('change'));
  ui.click('.automatic-approval-dialog[open] .button.primary');
  assert.equal(approval.value, 'automatic');
  ui.click('#send'); await ui.flush();
  const workspaceRequest = api.calls.filter(entry => entry.method === 'POST' && entry.path.endsWith('/messages')).at(-1);
  assert.equal(workspaceRequest?.body.mode, 'auto');
  assert.equal(workspaceRequest?.body.routeId, 'personal-sonnet');
  assert.deepEqual(workspaceRequest?.body.permissions, {write:true,commands:true,deploy:false});
  assert.match(ui.root.querySelector('#model-label')!.textContent!, /Claude Sonnet/);
  ui.click('#model-picker');
  ui.click('dialog[open] [data-route-id="qwen"]');
  await ui.flush();
  assert.match(ui.root.querySelector('#model-label')!.textContent!, /Qwen/);
  assert.equal(approval.value, 'automatic');
  assert.equal(ui.root.querySelector<HTMLOptionElement>('#mode-select [value=auto]')!.disabled, false);
});

test('activation response cannot change selection after project or identity changes',async t=>{
  for (const change of ['project','identity'] as const) await t.test(change,async t=>{
    const api=new AccountCatalogApi();let release!:()=>void;api.activationGate=new Promise<void>(resolve=>{release=resolve;});
    const ui=await setup(t,api);selectAccount(ui);ui.click('[data-activate-route-id="agy-0"]');
    if(change==='identity') api.state.user={...api.state.user,id:'u2',name:'Other operator'};
    else {api.state.projects=[{...api.state.projects[0]!,id:'p2',name:'Other project'}];api.state.conversations=[{...api.state.conversations[0]!,id:'c2',projectId:'p2'}];}
    await ui.app.refresh();release();await ui.flush();
    assert.doesNotMatch(ui.root.querySelector('#model-label')!.textContent!,/hydrogen/i);
    assert.equal(api.calls.filter(call=>call.method==='PATCH'&&call.path.startsWith('/api/models/')).length,1);
    assert.equal(api.calls.some(call=>call.path.startsWith('/api/projects/')&&call.method==='PATCH'),false);
  });
});

for (const native of [false,true]) test('incomplete model replies offer editable recovery without replay in '+(native?'VS Code':'Web'), async t => {
  const api = new FixtureApi();
  api.native = native;
  const run = {...runFixture('failed'),mode:'chat' as const,errorCode:'MODEL_STREAM_INCOMPLETE'};
  api.state.runs = [run];
  const [request, reply] = api.state.conversations[0]!.messages;
  Object.assign(request!,{runId:run.id});
  Object.assign(reply!,{runId:run.id,status:'error',text:''});
  const ui = await setup(t, api);
  const notice = ui.root.querySelector<HTMLElement>('.chat-failure')!;
  assert.match(notice.textContent!, /Risposta incompleta del modello/);
  ui.buttonText('Recupera domanda',notice).click();
  assert.equal(ui.root.querySelector<HTMLTextAreaElement>('#message-input')!.value,request!.text);
  assert.equal(ui.root.querySelector('dialog[open]'),null);
  assert.equal(api.calls.some(c=>c.method==='POST' && c.path.endsWith('/messages')),false);
});

for (const errorCode of ['TOOL_LIMIT','BUDGET','INFERENCE_INTERRUPTED']) test('chat limit drafts a continuation without replay for '+errorCode, async t => {
  const api = new FixtureApi();
  api.native = errorCode !== 'BUDGET';
  const error = errorCode === 'INFERENCE_INTERRUPTED' ? 'Verifica prima di riprendere. Limite di 128 iterazioni tool raggiunto; task incompleto.' : 'Budget esaurito.';
  const run = {...runFixture('failed'),mode:'chat' as const,errorCode,error,webQuery:'query precedente'};
  api.state.runs = [run];
  const [request, reply] = api.state.conversations[0]!.messages;
  Object.assign(request!,{runId:run.id,text:'Esegui azione iniziale'});
  Object.assign(reply!,{runId:run.id,status:'error',text:''});
  const ui = await setup(t, api);
  const notice = ui.root.querySelector<HTMLElement>('.chat-failure')!;
  assert.match(notice.textContent!, /Limite del turno raggiunto/);
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  ui.buttonText('Prepara continuazione',notice).click();
  assert.match(input.value,/Completa solo ciò che manca/);
  assert.doesNotMatch(input.value,/query precedente|Esegui azione iniziale/);
  assert.equal(ui.root.querySelector('dialog[open]'),null);
  assert.equal(api.calls.some(c=>c.method==='POST' && c.path.endsWith('/messages')),false);
});

class IntelligentPickerApi extends FixtureApi {
  override async request<T>(method: string, path: string, body?: any): Promise<T> {
    if (method === 'PATCH' && (path === '/api/me/intelligence' || path === '/api/conversations/c1') && 'intelligence' in body) {
      this.calls.push({method,path,body});
      const target = path.endsWith('c1') ? this.state.conversations[0]! : this.state.user;
      target.intelligence = body.intelligence ?? undefined;
      return structuredClone(body) as T;
    }
    return super.request<T>(method,path,body);
  }
}

for (const native of [false,true]) test((native?'VS Code':'Web')+' orchestration settings inherit across clients and local-only can be overridden per chat', async t=>{
  const api = new IntelligentPickerApi(); api.native = native;
  api.state.teamModels = teamModelProfiles(api.state.models,api.state.providers);
  api.state.conversations[0]!.intentRouting = true;
  const first = await setup(t,api);
  first.click('#app-settings');
  first.click('#settings-orchestration > summary');
  first.click('#settings-orchestration input[value="local-only"]');
  first.click('#settings-orchestration input[name="parallel"]');
  first.buttonText('Salva preferenze').click(); await first.flush();
  assert.deepEqual(api.state.user.intelligence,{...defaultIntelligence(),preference:'local-only',parallel:false});
  assert.equal(api.calls.some(c=>c.path==='/api/conversations/c1' && c.method==='PATCH'),false);
  api.native = !native;
  const ui = await setup(t,api);
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Modello automatico · Solo locale/);
  ui.click('#model-picker');
  assert.equal(ui.root.querySelector<HTMLButtonElement>('[data-route-id="remote"]')!.disabled,true);
  ui.click('.model-picker-tabs [aria-controls$="-pane-1"]');
  ui.click('.intelligent-fields input[value="prefer-local"]');
  const reserve = ui.root.querySelector<HTMLInputElement>('.intelligent-fields input[name="reservePercent"]')!;
  reserve.value='102'; reserve.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  ui.buttonText('Applica alla chat').click(); await ui.flush();
  assert.ok(ui.root.querySelector('dialog[open]'));
  assert.equal(api.state.conversations[0]!.intelligence,undefined);
  reserve.value='25'; reserve.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  ui.buttonText('Applica alla chat').click(); await ui.flush();
  assert.deepEqual(api.state.conversations[0]!.intelligence,{...defaultIntelligence(),preference:'prefer-local',parallel:false,reservePercent:25});
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Modello automatico · Preferisci locale/);
  ui.click('#model-picker');
  ui.click('.model-picker-tabs [aria-controls$="-pane-1"]');
  ui.buttonText('Usa le regole predefinite').click(); await ui.flush();
  assert.equal(api.state.conversations[0]!.intelligence,undefined);
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Modello automatico · Solo locale/);
});

for (const native of [false,true]) test((native?'VS Code':'Web')+' a one-turn change survives a failed send and never persists to the user or chat', async t=>{
  const api = new IntelligentPickerApi(); api.native = native;
  api.state.teamModels = teamModelProfiles(api.state.models,api.state.providers);
  api.state.conversations[0]!.intentRouting = true;
  const ui = await setup(t,api);
  ui.click('#model-picker');
  ui.click('.model-picker-tabs [aria-controls$="-pane-1"]');
  ui.click('.intelligent-fields input[value="prefer-local"]');
  ui.buttonText('Solo prossimo turno').click(); await ui.flush();
  const input=ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const send = async () => {
    input.value='Spiegami il contesto';
    input.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
    ui.root.querySelector('form#composer')!.dispatchEvent(new ui.dom.window.Event('submit',{cancelable:true}));
    await ui.flush();
  };
  api.fault=(_method,path)=>path.endsWith('/messages')?new Error('Offline'):undefined;
  await send();
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Prossimo turno.*Preferisci locale/);
  api.fault=undefined;
  await send();
  const requests=api.calls.filter(call=>call.path.endsWith('/messages'));
  assert.equal(requests.length,2);
  for (const {body} of requests) {
    assert.equal(body.routeId,'');
    assert.equal(body.routing.intentRouting,true);
    assert.deepEqual(body.routing.intelligent,{...defaultIntelligence(),preference:'prefer-local'});
    assert.equal(body.routing.turnOnly,true);
    assert.equal(body.routing.accountSelection,undefined);
  }
  assert.equal(api.calls.some(c=>c.method==='PATCH' && c.body?.intelligence),false);
  assert.doesNotMatch(ui.root.querySelector('#model-label')!.textContent!,/Prossimo turno|Preferisci locale/);
});

test('explicit wait survives reloading the chat while an automatic turn shows its active workers and safe reasons', async t=>{
  const api=new IntelligentPickerApi();
  api.state.conversations[0]!.accountSelection = 'pinned';
  api.state.conversations[0]!.waitOnly = true;
  const ui=await setup(t,api);
  ui.click('#model-picker');
  assert.equal(ui.root.querySelector<HTMLInputElement>('.routing-strategy input:checked')?.value,'pinned');
  ui.root.querySelector<HTMLDialogElement>('dialog[open]')!.close();
  const input=ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Spiegami il contesto';
  input.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  ui.root.querySelector('form#composer')!.dispatchEvent(new ui.dom.window.Event('submit',{cancelable:true}));
  await ui.flush();
  assert.equal(api.calls.find(call=>call.path.endsWith('/messages'))?.body.routing.waitOnly,true);

  const active=new IntelligentPickerApi();
  active.state.teamModels=teamModelProfiles(active.state.models,active.state.providers);
  active.state.conversations[0]!.intentRouting=true;
  const run=runFixture('executing');
  for(const task of run.tasks) task.status='running';
  run.tasks[0]!.timeline=[{id:'choice',at:now,kind:'model',model:'Qwen',reason:'Modello locale disponibile',afterActions:0}];
  run.tasks[0]!.thinking='Private reasoning';
  active.state.runs=[run];
  const next=await setup(t,active);
  assert.match(next.root.querySelector('#model-label')!.textContent!,/Modello automatico · 2 agenti/);
  next.click('#model-picker');
  next.click('.picker-activity > summary');
  const panel=next.root.querySelector('.picker-activity[open]')!;
  assert.match(panel.textContent!,/Modello locale disponibile/);
  assert.equal(panel.querySelectorAll('.turn-orchestration > div').length,2);
  assert.doesNotMatch(panel.textContent!,/Private reasoning/);
});
