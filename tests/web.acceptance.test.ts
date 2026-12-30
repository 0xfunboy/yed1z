import { defaultIntelligence } from '../src/shared/intelligent.ts';
import { shortConversationTitle } from '../src/shared/conversation-title.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createNativeApi, createBrowserApi, type ClientApi, type HostContext } from '../web/api.ts';
import { renderMarkdown, updateStreamingMarkdown } from '../web/markdown.ts';
import type { Bootstrap, RunEvent, Run, Conversation, ConversationDeliveries, ModelRoute, Artifact, WorkspaceGitState } from '../src/contracts.ts';

import { JSDOM, now, fixture, runFixture, FixtureApi, recordDetails, setup } from './fixtures/control-room.ts';

class SshWorkspaceApi extends FixtureApi {
  constructor(native = false) {
    super(); this.native = native;
    this.state.workbenchFeatures = { workspaceGit: true, catalogRefresh: true, sshInspection: true };
    Object.assign(this.state.projects[0]!, { targetId: 'cuda-node', workspace: 'yed1z-workspaces', verifyRecipeIds: [], deploymentRecipeId: undefined });
    this.state.targets.push({ id: 'cuda-node', label: 'accelerator-llm', nodeId: 'cuda', kind: 'ssh', commands: [], deployments: [] });
    this.state.executionContexts = [{
      projectId: 'p1', configured: true,
      target: { id: 'cuda-node', label: 'accelerator-llm', nodeId: 'cuda', kind: 'ssh', host: '192.0.2.47' },
      directory: '/home/operator/yed1z-workspaces/yed1z-workspaces', relativeDirectory: 'yed1z-workspaces', commands: [], deployments: [],
    }];
  }
  override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (method === 'GET' && path === '/api/projects/p1/git') {
      this.calls.push({ method, path, body });
      const state: WorkspaceGitState = { canSync: false, origins: [], profiles: [], checkout: { state: 'unavailable', reason: 'ssh-target' }, operations: [] };
      return state as T;
    }
    return super.request<T>(method, path, body);
  }
}

test('active streams leave the toolbars quiet and only interruptions appear in the primary menu', async t => {
  const api = new FixtureApi();
  api.state.demo = false;
  const { root, app } = await setup(t, api);
  const indicator = root.querySelector<HTMLElement>('#wb-menubar #connection-state')!;
  assert.ok(indicator.hidden);
  assert.equal(root.querySelector('.topbar #connection-state'), null);
  api.connectionListener?.(false);
  assert.equal(indicator.hidden, false);
  assert.equal(indicator.textContent, 'Riconnessione…');
  await app.refresh();
  assert.equal(root.querySelector('#wb-menubar #connection-state'), indicator);
  assert.equal(indicator.hidden, false);
  api.connectionListener?.(true);
  assert.ok(indicator.hidden);
  assert.equal(indicator.textContent, '');
});

test('conversation rows show the title and open author, visibility and last update in a separate dialog', async t => {
  const { root } = await setup(t);
  const item = root.querySelector('#history .history-item[data-conversation-id="c1"]')!;
  assert.equal(item.textContent, fixture().conversations[0]!.title);
  const row = item.closest('.record-row')!;
  assert.equal(row.querySelectorAll(':scope > button').length, 2);
  assert.equal(row.textContent, item.textContent);
  const fields = recordDetails(root, item);
  assert.equal(fields.Autore, 'Renata');
  assert.equal(fields.Visibilità, 'Privata');
  assert.match(fields['Ultimo aggiornamento'] ?? '', /\S/u);
  assert.equal(item.getAttribute('aria-current'), 'true');
});

test('conversation details disappear if access to its unselected row is withdrawn', async t => {
  const api = new FixtureApi();
  const peerChat = { ...api.state.conversations[0]!, id:'c2', ownerId:'u2', ownerLabel:'Bianca', visibility:'project' as const };
  api.state.conversations.push(peerChat);
  const { root, app, click } = await setup(t, api, undefined, '#view=control&project=p1&conversation=c1');
  click('#history-scopes [data-history-scope="team"]');
  click('#history .record-row:has([data-conversation-id="c2"]) .record-info-button');
  assert.match(root.querySelector('.record-details-dialog[open]')?.textContent ?? '', /Bianca/);
  api.state.conversations = api.state.conversations.filter(chat => chat.id !== peerChat.id);
  await app.refresh();
  assert.equal(root.querySelector('.record-details-dialog'), null);
  assert.equal(root.querySelector('#history [data-conversation-id="c2"]'), null);
  assert.equal(root.querySelector('#page-title')?.textContent, fixture().conversations[0]!.title);
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} keeps SSH execution location and workspace configuration available without Git sync`, async t => {
  const api = new SshWorkspaceApi(native);
  const { root, click, flush, app } = await setup(t, api);
  const status = root.querySelector<HTMLElement>('#wb-statusbar')!;
  const expectedDirectory = '/home/operator/yed1z-workspaces/yed1z-workspaces';
  assert.equal(root.querySelector('#agent-drawer #execution-context'), null);
  assert.match(status.textContent!, /SSH · accelerator-llm/);
  assert.equal(status.querySelector<HTMLElement>('.wb-path-status')?.title, expectedDirectory);
  const action = status.querySelector<HTMLButtonElement>('.wb-remote-status')!; action.focus();
  await app.refresh();
  assert.equal(status.querySelector('.wb-remote-status'), action);
  assert.equal(root.ownerDocument.activeElement, action, 'A bootstrap refresh preserves keyboard focus on the workspace action.');
  assert.doesNotMatch(status.textContent!, /Dual Strix|Qwen/, 'Inference hardware must not replace the execution server.');
  click('#project-select');
  const folder = root.querySelector('.working-folder-picker [data-start-project="p1"]')!;
  const fields = recordDetails(root, folder);
  assert.equal(fields.Macchina, 'accelerator-llm');
  assert.equal(fields.Percorso, expectedDirectory);
  click('#project-select');
  click('#manage-workspace'); await flush();
  assert.equal(api.calls.some(call=>call.path==='/api/projects/p1/git'),false);
  assert.ok(root.querySelector('dialog[open]'));
  const details = Array.from(root.querySelectorAll<HTMLDetailsElement>('dialog details'));
  const execution = details.find(item => item.querySelector('summary')?.textContent === 'Server e cartella');
  assert.equal(execution?.open, true);
  assert.ok(execution?.textContent?.includes('Cartella attualmente configurata: ' + expectedDirectory));
  const target = execution?.querySelector<HTMLSelectElement>('select');
  assert.equal(target?.value, 'cuda-node');
  assert.equal(execution?.querySelector<HTMLInputElement>('input[placeholder="Percorso relativo alla radice autorizzata"]')?.value, 'yed1z-workspaces');
  assert.equal(api.calls.some(call => call.method !== 'GET' && /^\/api\/(projects|targets|runs)(?:\/|$)/.test(call.path)), false);
  root.querySelector('dialog')!.close();
  click('#folder-options-panel [data-view="workspace"]'); await flush();
  assert.match(root.querySelector('.workspace-execution')?.textContent ?? '', /accelerator-llm/);
  assert.ok(root.querySelector('.workspace-execution')?.textContent?.includes(expectedDirectory));
});

test('VS Code editor machine and folder remain distinct from the selected project SSH execution context', async t => {
  const api = new SshWorkspaceApi(true);
  let reportHost: ((context: HostContext) => void) | undefined;
  const editor: HostContext = {
    endpoint: 'https://portal.example.invalid', host: 'Host remoto (ssh-remote)', scope: 'editor', machine: '01-COMPUTE', remoteName: 'ssh-remote',
    folders: [{ name: 'Gateway', path: '/home/operator/Gateway', scheme: 'file' }],
  };
  Object.assign(api, { onHost(handler: (context: HostContext) => void) { reportHost = handler; handler(editor); return () => { reportHost = undefined; }; } });
  const { root, click, flush } = await setup(t, api);
  click('#folder-options-panel [data-view="workspace"]'); await flush();
  const banner = () => root.querySelector<HTMLElement>('.native-workspace')!, execution = root.querySelector('.workspace-execution')!;
  assert.match(banner().textContent!, /Editor corrente01-COMPUTE · \/home\/operator\/Gateway/);
  assert.match(execution.textContent!, /accelerator-llm/);
  assert.doesNotMatch(execution.textContent!, /01-COMPUTE|\/home\/operator\/Gateway/);
  reportHost!({ ...editor, machine: 'other-editor', folders: [{ name: 'Virtual', path: '/team/preview', scheme: 'github' }] });
  await flush();
  assert.match(banner().textContent!, /other-editor · github: \/team\/preview/);
  assert.ok(execution.textContent?.includes('/home/operator/yed1z-workspaces/yed1z-workspaces'));
  assert.equal(root.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId, 'p1');
  assert.equal(api.state.projects[0]!.targetId, 'cuda-node');
  assert.equal(api.calls.some(call => call.method !== 'GET' && /^\/api\/(projects|targets|runs)(?:\/|$)/.test(call.path)), false);
});

function assertNoPrivateExecutionLocation(root: HTMLElement): void {
  assert.equal(root.querySelector('#wb-statusbar .wb-path-status'), null);
  const info = root.querySelector<HTMLButtonElement>('#working-folder-info')!;
  assert.equal(info.hidden, true);
  assert.equal(info.getAttribute('aria-label'), null);
  assert.equal(root.querySelector('.record-details-dialog'), null);
  assert.equal(root.querySelector<HTMLButtonElement>('#manage-workspace')!.hidden, true);
  assert.doesNotMatch(root.innerHTML, /\/home\/operator\/yed1z-workspaces|accelerator-llm/, 'Private execution data must be removed from hidden DOM, titles and datasets too.');
}

function removeWorkspaceAccess(api: SshWorkspaceApi): void {
  api.state.projects = []; api.state.conversations = []; api.state.executionContexts = []; api.state.workspaces = [];
  api.state.targets = []; api.state.runs = []; api.state.artifacts = []; api.state.memories = []; api.state.evidence = [];
}

test('Web logout removes private execution location from visible and hidden DOM while retaining the login', async t => {
  const api = new SshWorkspaceApi();
  const { root, click, flush, dom } = await setup(t, api);
  click('#manage-workspace'); await flush();
  assert.match(root.innerHTML, /accelerator-llm/);
  click('#user-action'); await flush();
  assert.ok(api.calls.some(call => call.method === 'POST' && call.path === '/api/logout'));
  assertNoPrivateExecutionLocation(root);
  const login = root.querySelector<HTMLDialogElement>('dialog.login-dialog[open]')!; assert.ok(login);
  login.dispatchEvent(new dom.window.Event('cancel', { cancelable: true }));
  assert.equal(login.open, true);
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} session expiration removes private execution location and keeps access prompt`, async t => {
  const api = new SshWorkspaceApi(native);
  const { root, app, click, flush, dom } = await setup(t, api);
  click('#manage-workspace'); await flush();
  assert.match(root.innerHTML, /accelerator-llm/);
  api.fault = (_method, path) => path === '/api/bootstrap' ? new ApiError('Sessione scaduta', 401, 'SESSION') : undefined;
  await app.refresh();
  assertNoPrivateExecutionLocation(root);
  const login = root.querySelector<HTMLDialogElement>('dialog.login-dialog[open]')!; assert.ok(login);
  login.dispatchEvent(new dom.window.Event('cancel', { cancelable: true }));
  assert.equal(login.open, true);
  if (native) {
    assert.match(login.textContent!, /Configura connessione/);
    assert.equal(login.querySelector('input'),null);
    const configure = t.mock.method(api, 'configure');
    login.querySelector<HTMLButtonElement>('.editor-sign-in .primary')!.click();
    assert.deepEqual(configure.mock.calls[0]?.arguments,['portal']);
  }
  else assert.ok(login.querySelector('input[type="password"]'));
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} identity change to an empty project list clears the previous SSH location`, async t => {
  const api = new SshWorkspaceApi(native);
  const { root, app, click, flush } = await setup(t, api);
  click('#manage-workspace'); await flush();
  api.state.user = { ...api.state.user, id: 'u2', name: 'Second operator', role: 'operator' };
  removeWorkspaceAccess(api);
  await app.refresh(); await flush();
  assertNoPrivateExecutionLocation(root);
  assert.equal(root.querySelector('#wb-profile-menu .wb-profile-name')!.textContent, 'Second operator');
  assert.equal(root.querySelector('dialog.login-dialog'), null, 'The new authenticated identity remains usable.');
});

test('revoking the last project from the same identity clears its open details and cached DOM', async t => {
  const api = new SshWorkspaceApi();
  const { root, app, click } = await setup(t, api);
  click('#project-select');
  assert.ok(root.querySelector('.working-folder-picker:not([hidden]) [data-start-project="p1"]'));
  click('.working-folder-picker .record-row:has([data-start-project="p1"]) .record-info-button');
  assert.match(root.querySelector('.record-details-dialog[open]')?.textContent ?? '', /accelerator-llm/);
  removeWorkspaceAccess(api);
  await app.refresh();
  assertNoPrivateExecutionLocation(root);
  assert.equal(root.querySelector('.record-details-dialog'), null);
  assert.equal(root.querySelector('#wb-profile-menu .wb-profile-name')!.textContent, 'Renata');
  assert.equal(root.querySelector('dialog.login-dialog'), null);
});

test('revoking another working folder clears its details, updates the open picker and preserves the current choice', async t => {
  const api = new SshWorkspaceApi();
  const remaining = { ...fixture().projects[0]!, id: 'p2', name: 'Cartella accessibile' };
  api.state.projects.push(remaining);
  const { root, app, click } = await setup(t, api, undefined, '#view=control&project=p2');
  click('#project-select');
  assert.ok(root.querySelector('.working-folder-picker:not([hidden]) [data-start-project="p1"]'));
  click('.working-folder-picker .record-row:has([data-start-project="p1"]) .record-info-button');
  assert.match(root.querySelector('.record-details-dialog[open]')?.textContent ?? '', /accelerator-llm/);
  removeWorkspaceAccess(api);
  api.state.projects = [remaining];
  await app.refresh();
  assert.equal(root.querySelector('.working-folder-picker [data-start-project="p1"]'), null);
  assert.ok(root.querySelector('.working-folder-picker:not([hidden]) [data-start-project="p2"][aria-current="true"]'));
  assert.equal(root.querySelector('.record-details-dialog'), null);
  assert.doesNotMatch(root.innerHTML, /\/home\/operator\/yed1z-workspaces|accelerator-llm/);
});

test('cockpit mostra tutti i nodi, distingue zero da misure ignote e non interpreta markup del modello', async t => {
  const { root, click } = await setup(t);
  assert.equal(root.querySelector('#agent-drawer #fleet-ribbon'), null);
  assert.equal(root.querySelector('#wb-engine-room')?.getAttribute('href'), '/');
  assert.equal(root.querySelector('.message-body img'), null);
  assert.match(root.querySelector('.message-body')!.parentElement!.parentElement!.textContent!, /contesto da mantenere/);
  const measurements = root.querySelector<HTMLElement>('.measure-details')!;
  assert.equal(measurements.hidden, true);
  click('.message-measure-toggle');
  assert.equal(measurements.hidden, false);
  assert.match(measurements.textContent!, /Input 0 token/);
  click('[data-view="infrastructure"]');
  const dashboard = root.querySelector('#page-view')!;
  assert.match(dashboard.textContent!, /01-COMPUTE/); assert.match(dashboard.textContent!, /02-COMPUTE/); assert.match(dashboard.textContent!, /RTX 3090/);
  assert.equal(dashboard.querySelector('#cluster-node-strix01 .metric-value')?.textContent, '0%');
  assert.match(dashboard.textContent!, /Non rilevato/); assert.match(dashboard.textContent!, /Offline/);
  const hardwareLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('.cluster-actions a'), link => [link.textContent, link.getAttribute('href')]);
  assert.deepEqual(hardwareLinks, [['Monitor flotta', '/cockpit']]);
  assert.equal(dashboard.querySelector('details#cluster-links')?.hasAttribute('open'), false);
  assert.doesNotMatch(dashboard.textContent!, /Dove vengono eseguiti i modelli|Missioni e decisioni/);
  assert.equal(root.querySelectorAll('.node-card').length, 3); assert.match(root.querySelector('#page-view')!.textContent!, /Configurato, da verificare/); assert.match(root.querySelector('#page-view')!.textContent!, /Dual Strix · modello distribuito/);
});

test('switch modello conserva conversazione e invia la route scelta al prossimo messaggio', async t => {
  const { root, click, api, flush, dom } = await setup(t);
  click('#model-picker'); click('[data-route-id="remote"]'); await flush();
  assert.match(root.querySelector('#messages')!.textContent!, /Questo è il contesto da mantenere/);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Continua il lavoro'; input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const sent = api.calls.find(call => call.path.endsWith('/messages'))!; assert.equal(sent.path, '/api/conversations/c1/messages'); assert.equal(sent.body.routeId, 'remote'); assert.equal(sent.body.text, 'Continua il lavoro');
  assert.deepEqual(sent.body.permissions, { write: false, commands: false, deploy: false });
});

test('picker preserves explicit efficiency rules when changing model and lets the user clear an old queue deadline', async t => {
  const api = new FixtureApi();
  api.state.projects[0]!.routing = {strategy:'auto',fallbackRouteIds:['qwen','remote'],optimization:'least-cost',minimumQualityTier:7,maxWaitMs:45000};
  const {root,dom,click,flush}=await setup(t,api);
  click('#model-picker');
  click('.model-picker-tabs [aria-controls$="-pane-1"]');
  const editor=root.querySelector<HTMLElement>('dialog section.routing-editor')!;
  assert.equal(editor.querySelector<HTMLInputElement>('.routing-strategy input:checked')!.value,'auto');
  assert.equal(editor.querySelector<HTMLInputElement>('.routing-optimization input:checked')!.value,'least-cost');
  assert.equal(editor.querySelectorAll('.fallback-choices input:checked').length,2);
  const wait=editor.querySelector<HTMLInputElement>('input[max="120"]')!;
  assert.equal(wait.value,'45');wait.value='';wait.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  click('.model-picker-tabs [aria-controls$="-pane-0"]');
  click('[data-route-id="remote"]');await flush();
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;input.value='Spiega questo errore di compilazione';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  root.querySelector('form#composer')!.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
  const request=api.calls.find(call=>call.path.endsWith('/messages'))!;
  assert.equal(request.body.routeId,'remote');
  assert.equal(request.body.routing.optimization,'least-cost');
  assert.equal(request.body.routing.minimumQualityTier,7);
  assert.deepEqual(request.body.routing.fallbackRouteIds,['qwen','remote']);
  assert.equal(request.body.routing.maxWaitMs,null);
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path==='/api/projects/p1'),false);
});

test('picker separates account rotation from model fallback and repairs an empty catalog in place', async t => {
  const {root,api,app,click,buttonText}=await setup(t);
  click('#model-picker');
  click('.model-picker-tabs [aria-controls$="-pane-1"]');
  const editor=root.querySelector<HTMLElement>('dialog section.routing-editor')!;
  assert.deepEqual(Array.from(editor.querySelectorAll<HTMLInputElement>('.routing-strategy input'),
    choice => [choice.value,choice.getAttribute('aria-label'),choice.checked]),[
    ['intelligent','Gestione intelligente',true],['pinned','Attendi il modello',false],['same-model','Account diverso',false],['auto','Alternativa autorizzata',false],
  ]);
  assert.equal(editor.querySelector<HTMLFieldSetElement>('.routing-optimization')!.disabled,true);
  assert.doesNotMatch(root.querySelector('#model-label')!.textContent!,/Cluster condiviso/);
  editor.querySelector<HTMLInputElement>('.routing-strategy input[value="same-model"]')!.click();
  buttonText('Applica alla chat').click();
  assert.doesNotMatch(root.querySelector('#model-label')!.textContent!,/Cluster condiviso/);
  api.state.models=[];await app.refresh();
  click('#model-picker');buttonText('Collega un account').click();
  assert.ok(root.querySelector('.connection-dialog'));
  assert.equal(api.calls.some(call=>call.path.endsWith('/messages')),false);
});

test('a queued dialog close does not take focus back from the next user control',async t=>{
  const {root,dom,click}=await setup(t,undefined,win=>{
    win.HTMLDialogElement.prototype.close=function(){this.open=false;};
  });
  root.querySelector<HTMLElement>('#model-picker')!.focus();click('#model-picker');
  const dialog=root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  dialog.close();
  const next=root.querySelector<HTMLElement>('#app-settings')!;next.focus();
  dialog.dispatchEvent(new dom.window.Event('close'));
  assert.equal(dom.window.document.activeElement,next);
  assert.equal(dialog.isConnected,false);
});

test('automatic approval stays with one chat and a pending decision remains actionable', async t => {
  const api = new FixtureApi();
  api.state.conversations.push({ ...api.state.conversations[0]!, id:'approval-other-thread', title:'Altra conversazione' });
  const {root, dom, app, click, flush} = await setup(t, api);
  const selector = root.querySelector<HTMLSelectElement>('#approval-mode')!;
  const choose = (value:string) => { selector.value = value; selector.dispatchEvent(new dom.window.Event('change')); };
  assert.equal(selector.value,'manual');
  choose('automatic');
  assert.equal(selector.value,'manual');
  click('.automatic-approval-dialog[open] .button.primary');
  assert.equal(selector.value,'automatic');
  click('.history-item[data-conversation-id="approval-other-thread"]');
  assert.equal(selector.value,'manual');
  click('.history-item[data-conversation-id="c1"]');
  assert.equal(selector.value,'automatic');

  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Crea la cartella di prova nel workspace.';
  input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  await flush();
  const request = api.calls.find(call => call.path.endsWith('/messages'));
  assert.deepEqual(request?.body.permissions,{write:true,commands:true,deploy:false});
  assert.equal(selector.value,'automatic');

  api.state.approvals.push({id:'approval-fixture',ownerId:'u1',projectId:'p1',runId:'r1',taskId:'t2',kind:'write',title:'Crea cartella',detail:'cartella di prova',status:'pending',createdAt:'2026-12-01T10:00:00Z',expiresAt:'2027-01-01T10:00:00Z'});
  await app.refresh();
  const inline = root.querySelector<HTMLElement>('#inline-approvals')!;
  assert.equal(inline.hidden,false);
  assert.match(inline.textContent!,/Serve approvazione/u);
  const allow = [...inline.querySelectorAll('button')].find(button=>button.textContent==='Approva')!;
  allow.focus();
  await app.refresh();
  assert.equal(dom.window.document.activeElement,allow);
  allow.click(); await flush();
  assert.deepEqual(api.calls.find(call=>call.path==='/api/approvals/approval-fixture')?.body,{approved:true});
  choose('manual');
  click('.history-item[data-conversation-id="approval-other-thread"]');
  click('.history-item[data-conversation-id="c1"]');
  assert.equal(selector.value,'manual');
});

test('il composer applica la finestra selezionata, conserva la bozza lunga e inoltra ogni carattere', async t => {
  const api = new FixtureApi();
  api.state.models[0].contextWindow = 131072;
  api.state.runs.push(runFixture());
  const { root, click, dom, flush } = await setup(t, api);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const mode = root.querySelector<HTMLSelectElement>('#mode-select')!;
  const send = root.querySelector<HTMLButtonElement>('#send')!;
  assert.equal(input.maxLength, 393216);
  const prompt = ' a'.repeat(130980);
  input.value = prompt;
  input.dispatchEvent(new dom.window.Event('input'));
  click('#model-picker'); click('[data-route-id="remote"]'); await flush();
  assert.equal(input.maxLength, 100000);
  assert.equal(send.disabled, true);
  assert.ok(input.value === prompt);
  click('#model-picker'); click('[data-route-id="qwen"]'); await flush();
  mode.value = 'steer'; mode.dispatchEvent(new dom.window.Event('change'));
  assert.equal(input.maxLength, 12000);
  assert.equal(send.disabled, true);
  mode.value = 'chat'; mode.dispatchEvent(new dom.window.Event('change'));
  assert.equal(input.maxLength, 393216);
  assert.equal(send.disabled, false);
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  await flush();
  const sent = api.calls.find(call => call.path === '/api/conversations/c1/messages')!;
  assert.equal(sent.body.routeId, 'qwen');
  assert.ok(sent.body.text === prompt);
  assert.equal(input.value, '');
});

test('l’istruzione esplicita alla squadra è persistente e non avvia una seconda missione', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture());
  const { root, dom, flush } = await setup(t, api);
  const mode = root.querySelector<HTMLSelectElement>('#mode-select')!; mode.value = 'steer'; mode.dispatchEvent(new dom.window.Event('change'));
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Dai priorità alla sicurezza'; input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.equal(api.calls.filter(call => call.path.endsWith('/messages')).length, 0); assert.deepEqual(api.calls.find(call => call.path.endsWith('/steer'))?.body, { text: 'Dai priorità alla sicurezza', attachmentIds: [] });
  assert.equal(root.querySelector<HTMLButtonElement>('#stop')!.hidden, false);
});

test('attività in coda riassegnabile e dipendenze/contesto restano visibili', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture());
  const { root, click, buttonText, flush } = await setup(t, api);
  assert.match(root.querySelector('.task-deps')!.textContent!, /Analizza i requisiti/);
  click('[data-task-id="t2"]'); buttonText('Cambia modello').click(); click('[data-route-id="remote"]'); await flush();
  assert.deepEqual(api.calls.find(call => call.path === '/api/tasks/t2/route')?.body, { routeId: 'remote',accountSelection:'same-model' });
  buttonText('Contesto').click(); assert.match(root.querySelector('#task-detail')!.textContent!, /Metodo di lavoro/); assert.match(root.querySelector('#task-detail')!.textContent!, /500 token stimati/);
});

test('task detail identifies its isolated candidate and the routing estimate actually recorded for that attempt',async t=>{
  const api=new FixtureApi(),run=runFixture();
  run.spec={capturedAt:now,targetId:'coordinator',workspace:'shared-project',routes:{primary:'qwen'},verifyRecipeIds:['test']};
  run.worktree={workspace:'.yed1z-worktrees/rc-polar',baseCommit:'a'.repeat(40),sourceRepository:'shared-project',state:'verified',createdAt:now,candidateCommit:'b'.repeat(40)};
  run.tasks[1]!.routing={requestedRouteId:'qwen',chosenRouteId:'qwen',switched:false,waitMs:1500,reason:'Stima verificabile',estimate:{policy:'least-cost',source:'estimate',currency:'EUR',cost:0.005,serviceMs:4200,inputTokens:5000,outputTokens:1000,observedAt:now,candidatesCompared:2}};
  api.state.runs.push(run);
  const {root,click}=await setup(t,api);click('[data-task-id=t2]');
  const detail=root.querySelector('#task-detail')!;
  assert.match(detail.textContent!,/\.yed1z-worktrees\/rc-polar/);assert.doesNotMatch(detail.textContent!,/workspace · shared-project/);
  assert.match(detail.textContent!,/Base Gita{12}/);assert.match(detail.textContent!,/Candidato Gitb{12}/);
  assert.match(detail.textContent!,/Costo stimato: 0,005 EUR/);assert.match(detail.textContent!,/Coda e strumenti esclusi/);
});

test('memorie candidate vengono approvate esplicitamente, con fonte visibile e contenuto inerte', async t => {
  const { root, api, click, buttonText, flush } = await setup(t);
  click('[data-view="knowledge"]'); assert.match(root.querySelector('.knowledge-card')!.textContent!, /Metodo.md/); assert.equal(root.querySelector('.knowledge-card script'), null);
  buttonText('Approva per il contesto').click(); await flush();
  assert.deepEqual(api.calls.find(call => call.path === '/api/memories/mem1')?.body, { status: 'approved' }); assert.match(root.querySelector('.knowledge-card')!.textContent!, /Approvata/);
});

test('ricerca nel progetto mostra metodo e apre la fonte con revisione e impronta', async t => {
  const { root, api, click, buttonText, flush, dom } = await setup(t);
  click('[data-view="knowledge"]'); buttonText('Cerca nel contesto').click();
  const input = root.querySelector<HTMLInputElement>('#memory-search')!; input.value = 'release'; input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector<HTMLFormElement>('.page-toolbar')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(api.calls.find(call => call.path === '/api/projects/p1/knowledge/search')?.body, { query: 'release' });
  assert.match(root.querySelector('#page-view')!.textContent!, /lexical/); assert.match(root.querySelector('#page-view')!.textContent!, /revisione 1/);
  buttonText('Apri fonte citata').click(); await flush();
  assert.ok(api.calls.some(call => call.path === `/api/projects/p1/knowledge/sources/mem1?hash=${'a'.repeat(64)}&historical=true&revision=1`));
  assert.match(root.querySelector('dialog')!.textContent!, /Estratto verificabile/);
});

test('allegato dalla selezione native viene caricato, conservato e riferito nella richiesta', async t => {
  const api = new FixtureApi(); api.native = true;
  const { root, dom, flush } = await setup(t, api);
  api.selection?.({ name: 'README.md', content: '# Linee guida\nUsa TypeScript.' }); await flush();
  assert.match(root.querySelector('#attachments-preview')!.textContent!, /README.md/);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Segui questo documento'; input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector<HTMLFormElement>('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(api.calls.find(call => call.path.endsWith('/messages'))?.body.attachmentIds, ['doc2']);
});

test('discovery native usa richiesta di segreto host senza campo API key nella webview', async t => {
  const api = new FixtureApi(); api.native = true;
  const { root, click, buttonText, flush, dom } = await setup(t, api);
  click('[data-view="connections"]'); buttonText('Collega un account').click(); const dialog = root.querySelector('dialog')!;
  const service = dialog.querySelector('select')!; service.value = 'existing:cluster'; service.dispatchEvent(new dom.window.Event('change'));
  const label = Array.from(dialog.querySelectorAll<HTMLInputElement>('input')).find(item => item.placeholder.startsWith('Personale'))!; label.value = 'Secondo account';
  const checkbox = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(item => item.parentElement!.textContent!.includes('finestra protetta'))!; checkbox.checked = true;
  assert.equal(dialog.querySelector('input[type="password"]'), null);
  dialog.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const request = api.calls.find(call => call.path === '/api/connections')!; assert.equal(request.body.requestSecret, true); assert.equal(request.body.secret, undefined); assert.equal(request.body.providerId, 'cluster'); assert.equal(api.calls.some(call => call.path === '/api/accounts'), false); assert.match(root.querySelector('.connection-result')!.textContent!, /modelli collegati/);
});

test('preset Codex avvia l’accesso ufficiale senza richiedere endpoint o chiave API', async t => {
  const { root, api, click, buttonText, flush, dom } = await setup(t);
  click('[data-view="connections"]'); buttonText('Collega un account').click(); const dialog = root.querySelector('dialog')!; const service = dialog.querySelector('select')!; service.value = 'codex'; service.dispatchEvent(new dom.window.Event('change'));
  const endpoint = dialog.querySelector<HTMLInputElement>('input[type="url"]')!; assert.equal(endpoint.required, false); assert.equal(endpoint.parentElement!.hidden, true);
  const label = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="text"]')).find(item => item.placeholder.startsWith('Personale'))!; label.value = 'Codex personale';
  dialog.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const provider = api.calls.find(item => item.path === '/api/connections')!; assert.equal(provider.body.preset, 'codex'); assert.equal('baseUrl' in provider.body, false); assert.equal('secret' in provider.body, false); assert.equal('command' in provider.body, false);
  assert.ok(api.calls.some(item => item.path === '/api/accounts/account-new/login')); assert.equal(api.calls.some(item => item.path.endsWith('/discover')), false);
});

test('connections hide empty native duplicates and keep the original provider and account bindings', async t => {
  const api = new FixtureApi();
  api.state.workbenchFeatures = { ...api.state.workbenchFeatures, accountRouting: true };
  for (const [kind, label] of [['codex', 'Codex'], ['antigravity', 'Antigravity']] as const) {
    const active = { id: kind, kind, label: label + ' ufficiale', enabled: true, nodeIds: [], resourceGroupIds: [], createdAt: now };
    api.state.providers.push(active, { ...active, id: kind + '-empty', label });
    api.state.accounts.push({
      id: kind + '-personal', providerId: kind, ownerId: api.state.user.id,
      label: 'Profilo ' + label, shared: false, hasSecret: false, status: 'ready',
    });
  }
  api.state.providers.push({ ...api.state.providers[0]!, id: 'local-empty', label: 'Server locale di riserva' });
  const { root, click, buttonText, dom } = await setup(t, api);
  click('[data-view="connections"]');
  const search = root.querySelector<HTMLInputElement>('#accounts-search')!;
  const toolbar = search.closest<HTMLElement>('.accounts-toolbar')!;
  assert.ok(toolbar.contains(buttonText('Quote e priorità', toolbar)));
  assert.ok(toolbar.contains(buttonText('Consumi', toolbar)));
  assert.ok(toolbar.contains(root.querySelector('#quick-connect')));
  for (const [kind, label] of [['codex', 'Codex'], ['antigravity', 'Antigravity']] as const) {
    const cards = [...root.querySelectorAll<HTMLElement>('.connection-card')]
      .filter(card => card.querySelector('h3')?.textContent === label);
    assert.equal(cards.length, 1);
    assert.match(cards[0]!.textContent!, new RegExp('Profilo ' + label));
    assert.doesNotMatch(cards[0]!.textContent!, /Nessun account collegato/);
    buttonText('Aggiungi account', cards[0]).click();
    const dialog = root.querySelector<HTMLDialogElement>('dialog[open]')!;
    const select = dialog.querySelector<HTMLSelectElement>('.provider-select')!;
    assert.equal(select.value, 'existing:' + kind);
    assert.ok(![...select.options].some(option => option.value === 'existing:' + kind + '-empty'));
    assert.equal(dialog.querySelector('.connect-selected strong')?.textContent, label);
    dialog.close();
  }
  assert.ok([...root.querySelectorAll('.connection-card h3')].some(title => title.textContent === 'Server locale di riserva'));
  search.focus(); search.value = 'Codex ufficiale'; search.setSelectionRange(5, 5);
  search.dispatchEvent(new dom.window.Event('input'));
  assert.equal(dom.window.document.activeElement?.id, 'accounts-search');
  assert.equal(root.querySelector<HTMLInputElement>('#accounts-search')?.selectionStart, 5);
  assert.deepEqual([...root.querySelectorAll('.connection-card h3')].map(title => title.textContent), ['Codex']);
  assert.equal(api.state.providers.find(provider => provider.id === 'codex')?.label, 'Codex ufficiale');
  assert.equal(api.calls.some(call => call.method === 'POST' && call.path === '/api/connections'), false);
});

test('una risposta 429 mantiene la bozza e non ruota né ripete il task automaticamente', async t => {
  const api = new FixtureApi(); api.fault = (_method, path) => path.endsWith('/messages') ? new ApiError('Quota esaurita', 429, 'rate_limit') : undefined;
  const { root, dom, flush } = await setup(t, api); const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Correggi il problema'; input.dispatchEvent(new dom.window.Event('input')); root.querySelector('form#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.equal(api.calls.filter(call => call.path.endsWith('/messages')).length, 1); assert.equal(input.value, 'Correggi il problema'); assert.match(root.querySelector('#banner')!.textContent!, /Quota esaurita/);
});

test('viewer ispeziona infrastruttura ma non avvia agenti o crea connessioni', async t => {
  const api = new FixtureApi(); api.state.user.role = 'viewer'; const { root, click } = await setup(t, api);
  assert.equal(root.querySelector<HTMLButtonElement>('#new-project')!.disabled, true); assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled, true);
  click('[data-view="connections"]'); const create = Array.from(root.querySelectorAll('button')).find(item => item.textContent === 'Collega un account')!; assert.equal((create as HTMLButtonElement).disabled, true);
});

test('member crea un progetto senza campi esecutivi riservati e usa chat senza missioni', async t => {
  const api = new FixtureApi(); api.state.user.role = 'member'; api.state.projectVisibility = true;
  const { root, click, flush, dom } = await setup(t, api);
  assert.equal(root.querySelector<HTMLSelectElement>('#mode-select')!.value, 'chat'); assert.equal(root.querySelector<HTMLOptionElement>('#mode-select option[value="mission"]')!.disabled, true);
  click('#new-project'); const dialog = root.querySelector('dialog')!; const name = dialog.querySelector<HTMLInputElement>('input[type="text"]')!; name.value = 'Nuovo progetto personale';
  assert.equal(dialog.getAttribute('aria-label'), 'Nuovo progetto');
  assert.equal(dialog.querySelector('.dialog-header > p'), null);
  assert.equal(dialog.querySelector<HTMLDetailsElement>('.project-create-settings')?.open, false);
  assert.equal(dialog.querySelector<HTMLInputElement>('.routing-strategy input:checked')?.value,'intelligent');
  assert.equal(dialog.querySelector<HTMLSelectElement>('.project-create-basics select')?.value, 'private');
  dialog.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const payload = api.calls.find(item => item.path === '/api/projects')!.body;
  assert.equal(payload.visibility, 'private');
  assert.equal(payload.routing,undefined,'An untouched project must not enable account rotation or override team defaults');
  for (const key of ['targetId', 'workspace', 'verifyRecipeIds', 'deploymentRecipeId', 'memberIds']) assert.equal(key in payload, false, key);
});

test('ordinary typing keeps the composer mounted and updates command approvals immediately', async t => {
  const {root, dom} = await setup(t, new FixtureApi());
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const approval = root.querySelector<HTMLSelectElement>('#approval-mode')!;
  const send = root.querySelector<HTMLButtonElement>('#send')!;
  const label = root.querySelector('#model-label')!.firstChild;
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new dom.window.Event('input'));
  };
  type('Scrivi');
  type('Scrivi una guida');
  assert.equal(send.disabled, false);
  assert.ok(label && label === root.querySelector('#model-label')!.firstChild);
  type('Elimina il file notes.txt');
  assert.equal(approval.disabled, true);
  type('');
  assert.equal(approval.disabled, false);
  assert.equal(send.disabled, true);
});

test('streamed Markdown retains completed blocks and re-evaluates late definitions and table headers', t => {
  const dom = new JSDOM('<body><div></div></body>');
  t.after(() => dom.window.close());
  const document = dom.window.document;
  const body = document.querySelector('div')!;
  let text = 'Fonte [manuale][doc]\n\n| Modello | Capacità |';
  const update = (delta: string) => {
    text += delta;
    assert.ok(updateStreamingMarkdown(body,text));
    const expected = document.createElement('div');
    expected.append(renderMarkdown(document,text));
    assert.ok(expected.isEqualNode(body));
  };
  update('');
  update('\n|---|---|\n| A | **Chat** |\n\nPrima');
  const viewport = body.querySelector<HTMLElement>('.message-table-scroll')!;
  viewport.focus();
  update(' risposta\n\n## Verifica\n\n```ts\nconst a = 1;');
  update('\n```\n\n**Esito**');
  assert.equal(document.activeElement,viewport);
  assert.equal(body.querySelector('a'),null);
  // Updating the link above a focused table asks the outer preservation
  // logic to handle the replacement with its focus and horizontal scroll.
  const definition = '\n\n[doc]: https://example.org/docs';
  assert.equal(updateStreamingMarkdown(body,text + definition),false);
  assert.equal(document.activeElement,viewport);
  const refs = document.createElement('div');
  updateStreamingMarkdown(refs,'[manuale][doc]');
  updateStreamingMarkdown(refs,'[manuale][doc]' + definition);
  assert.equal(refs.querySelector('a')?.href,'https://example.org/docs');
});

test('streamed text preserves the active turn and completed paragraphs until metadata or status changes', async t => {
  const api = new FixtureApi();
  const reply = {id:'streaming',role:'assistant' as const,text:'Inizio.\n\n**Pr',status:'streaming' as const,createdAt:now};
  api.state.conversations[0]!.messages.push(reply);
  const {root, app} = await setup(t, api);
  const turn = () => root.querySelector<HTMLElement>('[data-message-id=streaming]')!;
  const initial = turn(), first = initial.querySelector('.message-body p');
  const frame = () => new Promise(resolve => setTimeout(resolve, 40));
  for (const delta of ['ov', 'a**']) api.emit({type:'message.delta',data:{messageId:reply.id,delta}});
  await frame();
  assert.equal(turn(), initial);
  assert.ok(first && first === turn().querySelector('.message-body p'));
  assert.equal(turn().querySelector('.message-body strong')?.textContent,'Prova');
  api.emit({type:'message.delta',data:{messageId:reply.id,delta:' nuova',routeId:'qwen'}});
  api.emit({type:'message.delta',data:{messageId:reply.id,delta:' risposta'}});
  await frame();
  assert.notEqual(turn(), initial);
  assert.match(turn().textContent!,/nuova risposta/);
  api.state.conversations[0]!.messages.pop();
  api.state.conversations[0]!.messages.push({...reply,text:'Testo finale'});
  await app.refresh();
  assert.equal(turn().querySelector('.message-body')!.textContent,'Testo finale');
});

test('stream con offset ignora delta già compresi nello snapshot e conserva il risultato', async t => {
  const api = new FixtureApi(); api.state.conversations[0]!.messages[1]!.text = 'Risposta'; const { root } = await setup(t, api);
  api.emit({ type: 'message.delta', data: { messageId: 'm2', delta: 'posta', offset: 3 } });
  api.emit({ type: 'message.delta', data: { messageId: 'm2', delta: ' completa', offset: 8 } });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(root.querySelector('[data-message-id="m2"] .message-body')!.textContent, 'Risposta completa');
});

test('streaming updates only the changed turn and preserves expanded evidence, focus and selection in older messages',async t=>{
  const api=new FixtureApi();api.state.conversations[0]!.messages.push({id:'streaming',role:'assistant',text:'Inizio',status:'streaming',createdAt:now});
  const {root,dom,app}=await setup(t,api);
  const earlier=root.querySelector<HTMLElement>('[data-message-id=m2]')!;
  const measures=earlier.querySelector<HTMLElement>('.measure-details')!;
  const toggle=earlier.querySelector<HTMLButtonElement>('.message-measure-toggle')!;toggle.click();toggle.focus();
  const text=earlier.querySelector('.message-body p')!.firstChild!;
  const selection=dom.window.getSelection()!,range=dom.window.document.createRange();range.selectNodeContents(text);selection.removeAllRanges();selection.addRange(range);
  const selected=selection.toString();
  api.emit({type:'message.delta',data:{messageId:'streaming',delta:' nuovo testo',offset:6}});
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(root.querySelector('[data-message-id=m2]'),earlier);assert.equal(measures.hidden,false);assert.equal(dom.window.document.activeElement,toggle);assert.equal(selection.toString(),selected);
  assert.match(root.querySelector('[data-message-id=streaming]')!.textContent!,/Inizio nuovo testo/);
  // Revalidation still replaces stale content, instead of preserving withdrawn data.
  api.state.conversations[0]!.messages[1]!.text='Risposta corretta';await app.refresh();
  assert.notEqual(root.querySelector('[data-message-id=m2]'),earlier);assert.match(root.querySelector('[data-message-id=m2]')!.textContent!,/Risposta corretta/);
  assert.equal(root.querySelector('[data-message-id=m2] .message-measure-toggle')?.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.window.document.activeElement, root.querySelector('[data-message-id=m2] .message-measure-toggle'));
});

test('request and response expose the metrics for their own turn only in the footer', async t => {
  const api = new FixtureApi();
  api.state.workbenchFeatures = { ...api.state.workbenchFeatures, projectJourney: true };
  const run: Run = { ...runFixture('succeeded'), mode: 'chat' };
  api.state.runs.push(run);
  const [request, response] = api.state.conversations[0]!.messages;
  request!.runId = response!.runId = run.id;
  response!.metrics = { inputTokens: 184, outputTokens: 0, ttftMs: 200, source: 'provider' };
  api.state.conversations[0]!.messages.push({ ...request!, id: 'm3', runId: 'other-run', text: 'Una domanda diversa' });
  const { root, flush } = await setup(t, api);
  for (const id of ['m1', 'm2']) {
    const message = root.querySelector(`[data-message-id="${id}"]`)!;
    const footer = message.querySelector('footer.message-footer')!;
    const measurements = footer.querySelector<HTMLElement>('.measure-details')!;
    const toggle = footer.querySelector<HTMLButtonElement>('.message-measure-toggle')!;
    assert.deepEqual(Array.from(footer.querySelectorAll('.message-footer-actions > button'), button => button.textContent), ['Condividi', 'Misure']);
    assert.equal(measurements.querySelector(':scope > button.turn-collapse')?.textContent,'Comprimi');
    assert.equal(message.querySelectorAll('.stat-chip').length, measurements.querySelectorAll('.stat-chip').length);
    assert.equal(measurements.hidden, true);
    assert.equal(toggle.getAttribute('aria-controls'), measurements.id);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    toggle.click(); await flush();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(measurements.hidden, false);
    assert.match(measurements.textContent!, /Input 184 token/);
    assert.match(measurements.textContent!, /Output 0 token/);
    assert.doesNotMatch(measurements.textContent!, /Fonte provider|Source provider/u);
  }
  assert.equal(root.querySelector('[data-message-id="m2"] .message-header .message-meta strong')?.textContent, 'YED1Z');
  assert.equal(root.querySelector('[data-message-id="m3"] .measure-details'), null);
  assert.equal(root.querySelector<HTMLButtonElement>('#wb-toggle-team')?.hidden, true);
  assert.equal(root.querySelector('#agent-drawer')?.getAttribute('aria-hidden'), 'true');
});

test('grafo usa le dipendenze effettive e il dettaglio agente riceve output live', async t => {
  const api = new FixtureApi(); const run = runFixture(); run.tasks[1]!.status = 'running'; api.state.runs.push(run);
  const { root, click } = await setup(t, api);
  assert.equal(root.querySelectorAll('.graph-edge').length, 1); assert.equal(root.querySelectorAll('.graph-task').length, 2);
  click('[data-task-id="t2"]');
  api.emit({ type: 'task.delta', taskId: 't2', data: { delta: 'Sto verificando', offset: 0 } });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.match(root.querySelector('#task-detail')!.textContent!, /Sto verificando/);
  api.emit({ type: 'task.delta', taskId: 't2', data: { delta: ' il codice.', offset: 15 } });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.match(root.querySelector('#task-detail')!.textContent!, /Sto verificando il codice/);
});

test('un agente può essere messo in pausa, riassegnato e ripreso senza fermare l’intera missione', async t => {
  const api = new FixtureApi(); const run = runFixture(); run.tasks[1]!.status = 'running'; api.state.runs.push(run);
  const { root, click, buttonText, flush } = await setup(t, api);
  click('[data-task-id="t2"]'); buttonText('Pausa agente').click(); await flush();
  assert.ok(api.calls.some(item => item.path === '/api/tasks/t2/pause')); assert.equal(api.calls.some(item => item.path === '/api/runs/r1/pause'), false);
  assert.match(root.querySelector('#task-detail')!.textContent!, /In pausa/); assert.ok(buttonText('Cambia modello'));
  buttonText('Riprendi agente').click(); await flush(); assert.ok(api.calls.some(item => item.path === '/api/tasks/t2/resume')); assert.equal(api.state.runs[0]!.status, 'executing');
});

test('una missione in attesa di rilascio riceve istruzioni senza tentare una nuova missione in conflitto', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture('awaiting_release'));
  const { root, dom, flush } = await setup(t, api); root.querySelector<HTMLSelectElement>('#mode-select')!.value = 'steer'; const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Aggiungi un controllo prima del rilascio'; input.dispatchEvent(new dom.window.Event('input')); root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.ok(api.calls.some(item => item.path === '/api/runs/r1/steer')); assert.equal(api.calls.some(item => item.path.endsWith('/messages')), false);
});

test('la rete distingue velocità nominale, traffico osservato e contatori mancanti', async t => {
  const api = new FixtureApi(); api.state.telemetry[0]!.details = { probeMs: 12.3, network: [{ name: 'eth0', up: true, addresses: ['192.0.2.77/24'], speedMbps: 2500, rxBytesPerSecond: 0, txBytesPerSecond: 1024, rxErrors: 0, txErrors: 0 }, { name: 'tb0', addresses: ['198.51.100.1/30'] }] };
  const { root, click } = await setup(t, api);
  click('[data-view="infrastructure"]');
  click('#cluster-node-strix01 .node-open');
  const dialog = root.querySelector('dialog.cluster-node-dialog[open]')!;
  assert.match(dialog.textContent!, /2[.\u00a0]?500 Mbps/); assert.match(dialog.textContent!, /0 B\/s/); assert.match(dialog.textContent!, /1 KB\/s/); assert.match(dialog.textContent!, /192.0.2.77\/24/); assert.match(dialog.textContent!, /12,3 ms/); assert.match(dialog.textContent!, /non un test di banda/);
});

test('cambiare progetto separa le bozze e non invia per errore il contesto di un altro workspace', async t => {
  const api = new FixtureApi(); api.state.projects.push({ ...api.state.projects[0]!, id: 'p2', name: 'Altro progetto' });
  const { root, click } = await setup(t, api); const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Bozza privata del progetto uno';
  click('#project-select'); click('.working-folder-picker [data-start-project="p2"]'); assert.equal(input.value, '');
  input.value = 'Bozza del progetto due';
  click('#project-select'); click('.working-folder-picker [data-start-project="p1"]'); assert.equal(input.value, 'Bozza privata del progetto uno');
});

test('rilascio mostra target e verifiche prima dell’autorizzazione concreta', async t => {
  const api = new FixtureApi(); const run = runFixture('awaiting_release'); run.verificationPassed = true; api.state.runs.push(run); api.state.evidence.push({ id: 'e1', projectId: 'p1', runId: 'r1', kind: 'test', title: 'Suite integrazione', ok: true, output: '20 pass', createdAt: now });
  const { root, click, buttonText, flush } = await setup(t, api);
  click('[data-view="releases"]'); buttonText('Esamina e rilascia').click(); assert.match(root.querySelector('dialog')!.textContent!, /Coordinator · workspace/); assert.match(root.querySelector('dialog')!.textContent!, /Suite integrazione/); assert.equal(api.calls.filter(call => call.path.endsWith('/release')).length, 0);
  buttonText('Autorizza questo rilascio').click(); await flush(); assert.equal(api.calls.filter(call => call.path === '/api/runs/r1/release').length, 1);
});

test('accesso OAuth effimero non finisce nella conversazione e non apre URL non HTTPS', async t => {
  const api = new FixtureApi();
  Object.assign(api.state.providers.find(provider => provider.id === 'gemrouter')!, {kind:'codex',label:'Codex',tag:'cloud'});
  Object.assign(api.state.accounts.find(account => account.id === 'work')!, {hasSecret:false,status:'unknown',nativeProfile:'isolated'});
  const { root, click, buttonText, flush } = await setup(t, api);
  api.emit({ type: 'account.login', data: { status: 'pending', userCode: 'ABCD-1234', verificationUri: 'javascript:alert(1)' } });
  assert.equal(root.querySelector('.login-dialog[open]'), null, 'Unsolicited OAuth updates must not open a dialog');
  click('[data-view="connections"]');
  buttonText('Accedi a Codex').click();
  await flush();
  api.emit({ type: 'account.login', data: { accountId:'work',operationId:'fixture-login',status: 'pending', userCode: 'ABCD-1234', verificationUri: 'javascript:alert(1)' } });
  assert.equal(root.querySelector('dialog a'), null); assert.equal(root.querySelector<HTMLInputElement>('dialog input')!.value, 'ABCD-1234'); assert.doesNotMatch(root.querySelector('#messages')!.textContent!, /ABCD/);
  api.emit({ type: 'account.login', data: { accountId:'work',operationId:'fixture-login',status: 'complete' } }); assert.equal(root.querySelector('.login-dialog[open]'), null);
});

test('esportazione da VSCode usa la finestra native e conserva il testo della conversazione', async t => {
  const api = new FixtureApi(); api.native = true; const { click, flush } = await setup(t, api);
  click('#chat-options'); click('#export-conversation'); await flush(); assert.match(api.saved!.name, /\.json$/); assert.equal(JSON.parse(api.saved!.content).id, 'c1');
});

test('renderer Markdown lascia HTML inerte e rifiuta link eseguibili o con credenziali', () => {
  const dom = new JSDOM('<body></body>'); const body = dom.window.document.body;
  body.append(renderMarkdown(dom.window.document, '# Titolo\n<script>window.pwned=1</script>\n\n[pericolo](javascript:alert) [credenziali](https://u:p@example.com) [valido](https://example.com/a)\n\n```ts\n<img src=x onerror=alert()>\n```'));
  assert.equal(body.querySelector('script'), null); assert.equal(body.querySelector('img'), null); assert.equal(body.querySelectorAll('a').length, 1); assert.equal(body.querySelector('a')!.getAttribute('rel'), 'noopener noreferrer'); assert.match(body.querySelector('pre')!.textContent!, /<img/); dom.window.close();
});

test('accounts and connections shows provider controls without Copilot configuration in either client', async t => {
  for (const isNative of [false, true]) {
    const api = new FixtureApi();
    api.native = isNative;
    const {root, click, setLanguage} = await setup(t, api);
    click('[data-view="connections"]');
    assert.ok(root.querySelector('#accounts-search'));
    assert.doesNotMatch(root.textContent!, /Copilot Chat|yed1z_web_search/u);
    setLanguage('en');
    assert.doesNotMatch(root.textContent!, /Copilot Chat|yed1z_web_search/u);
  }
});

test('transport native correla richieste, sottoscrizione, salvataggio e cancella risposte non richieste', async () => {
  const dom = new JSDOM('<body></body>'); const sent: any[] = []; const api = createNativeApi(dom.window as unknown as Window, { postMessage: message => sent.push(message) });
  const result = api.request<{ ok: boolean }>('GET', '/api/bootstrap'); const id = sent[0].id;
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: 'api.result', id: 'unknown', ok: true, data: { bad: true } } }));
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: 'api.result', id, ok: true, status: 200, data: { ok: true } } })); assert.deepEqual(await result, { ok: true });
  let count = 0; const unsubscribe = api.subscribe(() => count++); dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: 'event', event: { id: 0, type: 'telemetry' } } })); assert.equal(count, 1); unsubscribe();
  const saved = api.saveFile!('chat.json', '{}'); assert.equal(sent.at(-1).type, 'saveFile'); dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: 'savedFile', ok: true } })); await saved;
  assert.throws(() => api.request('GET', 'https://elsewhere.test/api/steal'), /Percorso/); api.dispose?.(); dom.window.close();
});

test('transport browser include cookie, vieta redirect e non azzera il replay cursor per eventi effimeri', async () => {
  const dom = new JSDOM('<body></body>'); let fetchOptions: any; let eventSource: any;
  dom.window.fetch = async (_path: string, options: any) => { fetchOptions = options; return { ok: true, json: async () => ({ ok: true }) }; };
  dom.window.EventSource = class { onmessage: any; onopen: any; onerror: any; constructor() { eventSource = this; } close() {} };
  const api = createBrowserApi(dom.window as unknown as Window); await api.request('POST', '/api/login', { token: 'fixture-only' }); assert.equal(fetchOptions.credentials, 'same-origin'); assert.equal(fetchOptions.redirect, 'error');
  const received: number[] = []; const close = api.subscribe(event => received.push(event.id));
  for (const id of [2, 0, 1, 3]) eventSource.onmessage({ data: JSON.stringify({ id, type: 'telemetry' }) });
  assert.deepEqual(received, [2, 0, 3]); close(); dom.window.close();
});

test('Auto risponde ai saluti senza modello e senza sospendere la missione aperta', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture()); api.state.models = []; api.state.projects[0]!.routes = {};
  const { root, dom, flush } = await setup(t, api);
  assert.equal(root.querySelector<HTMLSelectElement>('#mode-select')!.value, 'auto');
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Come stai?'; input.dispatchEvent(new dom.window.Event('input'));
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled, false);
  assert.equal(root.querySelector('#composer')?.nextElementSibling, null);
  root.querySelector('form#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const request = api.calls.find(call => call.path.endsWith('/messages'))!; assert.ok(request); assert.equal(request.body.mode, 'auto');
  assert.equal(api.calls.some(call => call.path.endsWith('/steer')), false); assert.equal(api.calls.some(call => call.path.endsWith('/pause')), false);
});

test('il picker mostra occupazione reale e conserva il modello scelto come prima scelta della gestione intelligente', async t => {
  const api = new FixtureApi(); api.state.routeAvailability = [
    { routeId: 'qwen', status: 'busy', activeCount: 1, queueCount: 2, resourceGroupIds: ['dual'], busyResourceIds: ['dual'], busyResourceLabels: ['Dual Strix'], reason: 'Dual Strix occupato da una richiesta.', observedAt: now, source: 'coordinator' },
    { routeId: 'remote', status: 'available', activeCount: 0, queueCount: 0, resourceGroupIds: [], busyResourceIds: [], busyResourceLabels: [], reason: 'Slot libero nel coordinator.', observedAt: now, source: 'coordinator' }
  ];
  const { root, click, dom, flush } = await setup(t, api); click('#model-picker');
  const dialog = root.querySelector('dialog')!;
  assert.match(dialog.querySelector('[data-route-id="qwen"]')!.textContent!, /Occupato/); assert.match(dialog.textContent!, /2 in coda/);
  assert.equal(dialog.querySelector<HTMLElement>('.routing-alternatives')!.hidden, true);
  (dialog.querySelector('[data-route-id="qwen"]') as HTMLButtonElement).click(); await flush();
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Spiegami come funziona il contesto.'; input.dispatchEvent(new dom.window.Event('input')); root.querySelector('form#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const request = api.calls.find(call => call.path.endsWith('/messages'))!;
  assert.equal(request.body.routeId,'qwen');
  assert.deepEqual(request.body.routing,{strategy:'auto',intelligent:defaultIntelligence(),fallbackRouteIds:[]});
});

test('il flusso HUD distingue attesa e attività, gli impulsi arrivano dagli eventi e possono essere disattivati', async t => {
  const api = new FixtureApi(); const run = runFixture('queued'); api.state.runs.push(run);
  const { root, click } = await setup(t, api);
  assert.equal(root.querySelectorAll('#activity-strip .activity-node.live').length, 0);
  assert.match(root.querySelector('#activity-strip')!.textContent!, /In attesa di risorse/);
  api.emit({ type: 'task.delta', taskId: 't2', data: { delta: 'test', offset: 0 } });
  assert.equal(root.querySelector('#activity-strip [data-activity-node="models"]')!.classList.contains('packet'), true);
  click('#appearance-settings');
  const form = root.querySelector<HTMLFormElement>('.appearance-dialog form')!;
  form.querySelector<HTMLSelectElement>('#appearance-motion')!.value = 'off';
  form.requestSubmit();
  assert.equal(root.dataset.motion, 'off');
  api.emit({ type: 'context.warning', taskId: 't2', message: 'Ricerca lessicale' });
  assert.equal(root.querySelector('#activity-strip [data-activity-node="knowledge"]')!.classList.contains('packet'), false);
});

test('la chat lascia la risposta conclusa nella cronologia e mostra soltanto il lavoro aperto o l’ultimo errore del thread', async t => {
  const api = new FixtureApi();
  const chat = api.state.conversations[0]!;
  const { root, app } = await setup(t, api);
  const strip = root.querySelector<HTMLElement>('#activity-strip')!;
  assert.equal(strip.hidden, true);
  const completed: Run = {...runFixture('succeeded'), mode:'chat'};
  chat.messages[1]!.runId = completed.id;
  const historicalFailure = {...completed, id:'older', status:'failed' as const, createdAt:'2020-01-01T00:00:00Z'};
  const other = {...runFixture('executing'), id:'elsewhere', conversationId:'c2'};
  api.state.runs.push(completed, historicalFailure, other);
  api.state.approvals.push({id:'unrelated-decision',ownerId:'u1',projectId:'p1',runId:other.id,taskId:'t2',kind:'write',title:'Approvazione di un’altra chat',detail:'Dettagli della seconda chat',status:'pending',createdAt:now,expiresAt:'2027-01-01T10:00:00Z'});
  await app.refresh();
  assert.equal(root.querySelector('#agent-drawer [data-approval-id="unrelated-decision"]'), null);
  assert.equal(root.querySelector('#inline-approvals [data-approval-id="unrelated-decision"]'), null);
  assert.equal(root.querySelector('#team-body .task-browser'), null);
  assert.equal(root.querySelector<HTMLButtonElement>('#wb-toggle-team')!.hidden, true);
  assert.equal(strip.hidden, true);
  assert.equal(strip.childElementCount, 0);
  const runningChat: Run = {...completed, id:'working', status:'executing', createdAt:'2098-01-01T00:00:00Z'};
  api.state.runs.push(runningChat);
  await app.refresh();
  assert.equal(strip.hidden, true, 'Ordinary chat activity never gets a separate banner');
  runningChat.status = 'succeeded';
  assert.equal(strip.closest('#agent-drawer')?.id, 'agent-drawer');
  const reply = root.querySelector<HTMLElement>('#messages .message.assistant')!;
  assert.match(reply.textContent!, /Qwen/);
  assert.equal(reply.querySelector('.message-activity'), null);
  const current: Run = {...runFixture('queued'), id:'current', createdAt:'2099-01-01T00:00:00Z', phase:'Attesa modello · Strix'};
  api.state.runs.push(current);
  await app.refresh();
  assert.equal(root.querySelector<HTMLButtonElement>('#wb-toggle-team')!.hidden, false);
  assert.equal(strip.hidden, false);
  assert.equal(strip.querySelector<HTMLElement>('[data-activity-key]')?.dataset.activityKey, current.id);
  assert.match(strip.textContent!, /Attesa modello · Strix/);
  current.status = 'failed';
  await app.refresh();
  assert.match(strip.textContent!, /Serve un intervento/);
  current.status = 'cancelled';
  await app.refresh();
  assert.equal(strip.hidden, true);
  assert.equal(strip.childElementCount, 0);
});

test('l’aspetto sincronizza preferenze parziali e rispetta il movimento ridotto del sistema', async t => {
  const api = new FixtureApi();
  api.state.user.appearance = { theme: 'system' };
  const { root, dom, click, flush } = await setup(t, api, win => {
    win.localStorage.setItem('theme', 'dark');
    win.localStorage.setItem('yed1z.motion', 'off');
    win.matchMedia = query => ({
      matches: query.includes('reduced-motion'),
      addEventListener() {},
      removeEventListener() {}
    }) as unknown as MediaQueryList;
  });
  assert.equal(dom.window.document.documentElement.dataset.theme, 'light');
  assert.equal(root.dataset.motion, 'off');
  click('#appearance-settings');
  const dialog = root.querySelector<HTMLDialogElement>('.appearance-dialog')!;
  assert.equal(dialog.getAttribute('aria-label'), 'Aspetto');
  assert.match(dialog.textContent!, /movimento ridotto/);
  assert.equal(dialog.querySelector<HTMLSelectElement>('#appearance-motion')!.value, 'off');
  dialog.querySelector<HTMLSelectElement>('#appearance-theme')!.value = 'dark';
  dialog.querySelector<HTMLSelectElement>('#appearance-motion')!.value = 'on';
  dialog.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  await flush();
  assert.equal(dom.window.document.documentElement.dataset.theme, 'dark');
  assert.equal(root.dataset.motion, 'off');
  assert.equal(dom.window.localStorage.getItem('theme'), 'dark');
  assert.equal(dom.window.localStorage.getItem('crt'), 'true');
  assert.deepEqual(api.calls.filter(call => call.path === '/api/me/appearance').map(call => call.body), [{ theme: 'dark', motion: 'on' }]);
  click('#appearance-settings');
  const themeOnly = root.querySelector<HTMLDialogElement>('.appearance-dialog')!;
  themeOnly.querySelector<HTMLSelectElement>('#appearance-theme')!.value = 'light';
  themeOnly.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  await flush();
  assert.deepEqual(api.calls.filter(call => call.path === '/api/me/appearance').at(-1)?.body, { theme: 'light' });
});

test('la lingua condivisa del monitor aggiorna la console, i dialoghi e le etichette senza modificare progetto, messaggi o bozze', async t => {
  const api = new FixtureApi();
  api.state.projects[0]!.name = 'Conoscenza';
  api.state.conversations[0]!.title = 'Revisione del portale';
  api.state.conversations[0]!.messages[0]!.text = 'Squadra';
  const { root, dom, click, setLanguage } = await setup(t, api, win => win.localStorage.setItem('yed1z_lang', 'en'));
  assert.equal(dom.window.document.documentElement.lang, 'en');
  assert.equal(root.querySelector('#page-title')!.textContent, 'Revisione del portale');
  click('#project-select');
  assert.equal(root.querySelector('.working-folder-picker .working-folder-choice')?.textContent, 'Conoscenza');
  click('#project-select');
  assert.match(root.querySelector('[data-message-id=m1] .message-body')!.textContent!, /Squadra/);
  const draft = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value = 'Conoscenza';
  assert.equal(draft.placeholder, 'Write a message, or type / for commands…');
  click('[data-view=knowledge]');
  assert.equal(root.querySelector('#page-title')!.textContent, 'Shared knowledge');
  setLanguage('it');
  assert.equal(dom.window.localStorage.getItem('yed1z_lang'), 'it');
  assert.equal(root.querySelector('#page-title')!.textContent, 'Conoscenza condivisa');
  assert.equal(draft.value, 'Conoscenza');
  dom.window.localStorage.setItem('yed1z_lang', 'en');
  dom.window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'yed1z_lang', newValue: 'en' }));
  click('#quick-connect');
  assert.equal(root.querySelector('dialog')?.getAttribute('aria-label'), 'Connect an account');
  assert.equal(root.querySelector('dialog [data-preset=codex] small')?.textContent, 'Sign in with your account');
  assert.equal(root.querySelector('dialog button[type=submit]')?.textContent, 'Sign in with Codex');
  assert.equal(root.querySelector('dialog .provider-select')?.getAttribute('aria-label'), 'Service to connect');
});

test('il controllo Aspetto torna a seguire il sistema quando viene scelto il colore del sistema', async t => {
  const { root, dom, click, flush, buttonText } = await setup(t, new FixtureApi(), win => {
    win.matchMedia = query => ({matches: query.includes('color-scheme'), addEventListener() {}, removeEventListener() {}}) as unknown as MediaQueryList;
  });
  assert.equal(dom.window.document.documentElement.dataset.theme, 'dark');
  const theme = async (value: string) => {
    click('#appearance-settings');
    root.querySelector<HTMLSelectElement>('#appearance-theme')!.value = value;
    buttonText('Salva', root.querySelector('dialog[open]')!).click();
    await flush();
  };
  await theme('light');
  assert.equal(dom.window.localStorage.getItem('theme'), 'light');
  await theme('system');
  assert.equal(dom.window.localStorage.getItem('theme'), 'system');
  assert.equal(dom.window.document.documentElement.dataset.theme, 'dark');
  assert.equal(root.querySelector('.topbar #fx-toggle'), null);
});

test('il webview di VS Code ritrova la lingua quando il pannello viene ricreato', () => {
  const dom = new JSDOM('<body></body>');
  let state: Record<string, unknown> = { retained: 'workspace' };
  const host = {
    postMessage() {},
    getState: () => state,
    setState: (next: Record<string, unknown>) => { state = next; }
  };
  const first = createNativeApi(dom.window as unknown as Window, host);
  assert.equal(first.getLanguage?.(), undefined);
  first.saveLanguage?.('en'); first.dispose?.();
  const second = createNativeApi(dom.window as unknown as Window, host);
  assert.equal(second.getLanguage?.(), 'en');
  assert.equal(state.retained, 'workspace');
  second.dispose?.(); dom.window.close();
});

test('il login usa le preferenze esistenti senza modificare il coordinator', async t => {
  const api = new FixtureApi(); api.state.user.id = 'guest'; api.state.user.role = 'viewer';
  const { dom, root } = await setup(t, api, win => {
    win.localStorage.setItem('theme', 'light'); win.localStorage.setItem('crt', 'false');
  });
  assert.equal(dom.window.document.documentElement.dataset.theme, 'light');
  assert.equal(root.dataset.motion, 'off');
  assert.ok(root.querySelector('.login-dialog[open]'));
  assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.hidden, true);
  assert.equal(dom.window.localStorage.getItem('theme'), 'light');
  assert.equal(api.calls.some(call => call.path === '/api/me/appearance'), false);
});

test('la chat distingue autore, provider e modello effettivi dalle risposte locali del servizio', async t => {
  const api = new FixtureApi(), [question, message] = api.state.conversations[0]!.messages;
  question!.routeId = 'qwen';
  question!.authorLabel = 'Bianca';
  api.state.conversations[0]!.messages.push({
    id: 'historical-cloud', role: 'assistant', text: 'Risposta del modello cloud.', createdAt: now,
    routeId: 'archived-antigravity-route', source: 'model', status: 'complete',
    inference: { providerLabel: 'Antigravity', modelLabel: 'Gemini 4 Hydrogen', origin: 'cloud' },
  });
  const { root, app } = await setup(t, api);
  const request = root.querySelector('[data-message-id="m1"]')!;
  assert.equal(request.getAttribute('aria-label'), 'Richiesta');
  assert.equal(request.querySelector('.message-author')?.textContent, 'Bianca');
  assert.equal(request.querySelector('.message-model'), null);
  assert.equal(root.querySelector('[data-message-id="m2"]')?.getAttribute('aria-label'), 'YED1Z');
  assert.equal(root.querySelector('[data-message-id="m2"] .message-provider')?.textContent, 'Dual Strix');
  assert.equal(root.querySelector('[data-message-id="m2"] .message-model')?.textContent, 'Qwen · Dual Strix');
  assert.equal(root.querySelector('[data-message-id="m2"] .message-route [data-inference-origin="local"]')?.textContent, 'Locale');
  const historical = root.querySelector('[data-message-id="historical-cloud"]')!;
  assert.equal(historical.querySelector('.message-provider')?.textContent, 'Antigravity');
  assert.equal(historical.querySelector('.message-model')?.textContent, 'Gemini 4 Hydrogen');
  assert.equal(historical.querySelector('[data-inference-origin="cloud"]')?.textContent, 'Cloud');
  const model='DeepSeek V4.1 Flash 1214 Nixlab Obliterated';
  Object.assign(message!,{inference:{providerLabel:'  '+model.toUpperCase()+' ',modelLabel:model,origin:'local'}});
  await app.refresh();
  const names=root.querySelector('[data-message-id="m2"] .message-route-names')!;
  assert.equal(names.querySelector('.message-provider'),null);
  assert.equal(names.querySelector('.message-model')?.textContent,model);
  assert.ok(root.querySelector('[data-message-id="m2"] [data-inference-origin="local"]'));
  Object.assign(message!, { source: 'service', metrics: undefined });
  await app.refresh();
  const response = root.querySelector('[data-message-id="m2"]')!;
  assert.match(response.textContent!, /Servizio YED1Z/); assert.match(response.textContent!, /Nessuna inferenza/);
  assert.equal(response.querySelector('.message-model, .message-provider, [data-inference-origin]'), null);
  assert.equal(response.querySelector('.response-metrics'), null);
});

test('la cronologia lunga carica progressivamente i messaggi senza alterare il contesto inviato', async t => {
  const api = new FixtureApi(); api.state.conversations[0]!.messages = Array.from({ length: 95 }, (_, index) => ({ id: `long-${index}`, role: index % 2 ? 'assistant' : 'user', text: `Messaggio ${index}`, createdAt: now }));
  const { root, buttonText } = await setup(t, api);
  assert.equal(root.querySelectorAll('.message').length, 10); assert.equal(root.querySelector('[data-message-id="long-0"]'), null);
  for (let count = 20; count <= 90; count += 10) {
    buttonText('Carica i 10 messaggi precedenti').click();
    assert.equal(root.querySelectorAll('.message').length, count);
  }
  buttonText('Carica i 5 messaggi precedenti').click(); assert.equal(root.querySelectorAll('.message').length, 95);
  assert.equal(api.state.conversations[0]!.messages.length, 95);
});

test('il wizard nasconde configurazione superflua e conserva l’identità del tentativo per il retry', async t => {
  const { root, click, api, dom, flush } = await setup(t); click('#quick-connect');
  const dialog = root.querySelector('dialog')!; (dialog.querySelector('[data-preset="openai"]') as HTMLButtonElement).click();
  assert.equal(dialog.querySelector<HTMLInputElement>('input[type="url"]')!.parentElement!.hidden, true);
  assert.equal(dialog.querySelector<HTMLInputElement>('input[placeholder^="Personale"]')!.required, false);
  const form = dialog.querySelector('form')!; form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const calls = api.calls.filter(call => call.path === '/api/connections'); assert.equal(calls.length, 2); assert.equal(calls[0].body.requestId, calls[1].body.requestId); assert.equal(calls[1].body.accountId, 'account-new');
  assert.equal(api.calls.some(call => call.path === '/api/providers' || call.path === '/api/accounts'), false);
});

test('la Control Room apre direttamente il login e dopo l’accesso appare la Home', async t => {
  const api = new FixtureApi(); api.state.user = { ...api.state.user, id: 'guest', role: 'viewer' }; api.state.projects = []; api.state.conversations = []; api.state.models = []; api.state.providers = []; api.state.accounts = [];
  const { root, app } = await setup(t, api, undefined, '');
  const shell = root.querySelector<HTMLElement>('.control-room-interface')!;
  const login = root.querySelector<HTMLDialogElement>('.login-dialog[open]')!;
  assert.ok(login.querySelector('input[type="password"]'));
  assert.equal(shell.hidden, true); assert.equal(shell.inert, true);
  assert.equal(root.querySelectorAll('.node-card').length, 0);
  assert.equal(api.listener, undefined);
  api.state = fixture(); await app.refresh();
  assert.equal(root.querySelector('.login-dialog'), null); assert.equal(shell.hidden, false);
  assert.equal(root.querySelector<HTMLElement>('#native-start')!.hidden, false); assert.ok(root.querySelector('#app-settings')); assert.equal(root.querySelector('#native-start .control-home-identity, #home-settings'), null);
  assert.equal(root.querySelector<HTMLSelectElement>('#mode-select')!.value, 'auto');
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} mostra un errore recuperabile e apre la Home solo dopo il nuovo collegamento`, async t => {
  const api = new FixtureApi(); api.native = native;
  api.fault = (_method, path) => path === '/api/bootstrap' ? new ApiError('Gateway non raggiungibile', 502) : undefined;
  const { root, click, buttonText, flush } = await setup(t, api, undefined, '');
  const shell = root.querySelector<HTMLElement>('.control-room-interface')!;
  const loader = root.querySelector<HTMLElement>('[data-boot]')!;
  assert.equal(shell.hidden, true);
  assert.equal(shell.inert, true);
  assert.equal(loader.hidden, false);
  assert.equal(loader.querySelector('[role=alert]')?.textContent, 'Gateway non raggiungibile');
  if (native) {
    const configure = t.mock.method(api, 'configure');
    buttonText('Accedi a portal.example.invalid', loader).click();
    buttonText('Configura connessione', loader).click();
    assert.deepEqual(configure.mock.calls.map(call=>call.arguments),[['portal'],['custom']]);
  } else assert.equal(loader.querySelector('.editor-sign-in'),null);
  api.fault = undefined;
  buttonText('Riprova', loader).click(); await flush();
  assert.equal(loader.hidden, true);
  assert.equal(shell.hidden, false);
  assert.equal(shell.inert, false);
  assert.equal(root.querySelector('#native-start-title')?.textContent, 'Server e progetti');
  click('#app-settings');
  assert.equal(root.querySelector('#page-title')?.textContent, 'Impostazioni app');
  assert.equal(root.querySelector<HTMLElement>('#native-start')?.hidden, true);
});

test('Home and the server picker sort machine names naturally in both languages without a global archive', async t => {
  class LocalDesktop extends FixtureApi {
    override native = true;
    onHost(handler: (host: HostContext) => void) {
      handler({host:'desktop',endpoint:'https://gateway.test',scope:'editor',machine:'dev',trusted:true,localServerRoot:'/home/dev',localDevice:'a'.repeat(64)});
      return () => {};
    }
  }
  for (const language of ['it','en'] as const) {
    const api = new LocalDesktop();
    api.state.workbenchFeatures = {...api.state.workbenchFeatures,serverConversations:true};
    const registered = (id: string, label: string, machineKey = id) => ({
      id,machineKey,rootPath:'/home/dev',label,targetId:id,kind:'ssh' as const,source:'configured' as const,state:'configured' as const,
      memberIds:[],version:1,canBrowse:true,canBind:true,canManage:false,diagnostics:[],
    });
    api.state.registeredServers = [registered('z10','Zeta 10'),registered('s','Server farm'),registered('z2','zeta 2'),
      registered('a','Ábaco'),registered('n','02-COMPUTE'),registered('z10-work','Archivio file','z10')];
    const f = await setup(t,api,win => win.localStorage.setItem('yed1z_lang',language),'');
    const ids = (container: string) => [...f.root.querySelectorAll<HTMLButtonElement>(container+' [data-start-server]')].map(item => item.dataset.startServer);
    const expected = ['desktop','n','a','s','z2','z10'];
    assert.deepEqual(ids('#native-start'),expected);
    assert.deepEqual(ids('#native-start .desktop-directory'),['desktop']);
    f.click('#project-select');
    assert.deepEqual(ids('#working-folder-picker'),expected);
    assert.deepEqual(ids('#working-folder-picker .desktop-directory'),['desktop']);
  }
});

test('the chat badge uses the Home name while pinning the exact registration and folder', async t => {
  const api = new FixtureApi();
  api.state.workbenchFeatures = {...api.state.workbenchFeatures,serverConversations:true};
  const registration = (id: string, label: string) => ({
    id, label, machineKey:'same-machine', rootPath:'/home/dev', targetId:id, kind:'ssh' as const,
    source:'configured' as const, state:'verified' as const, memberIds:[], version:1,
    canBrowse:true, canBind:true, canManage:false, diagnostics:[],
  });
  const a = registration('a','Server A'), b = registration('b','Server B');
  api.state.registeredServers=[a,b];
  const project=api.state.projects[0]!, chat=api.state.conversations[0]!;
  Object.assign(project,{serverConversationHome:true,serverId:b.id,targetId:b.id,workspace:'.',
    serverDirectory:{path:'/home/dev',machineIdentity:'machine',directoryIdentity:'base'}});
  Object.assign(chat,{serverId:b.id,serverScope:{serverId:b.id,targetId:b.id,projectWorkspace:'.',workspace:'app',
    path:'/home/dev/app',machineIdentity:'machine',directoryIdentity:'directory'}});
  const f=await setup(t,api,undefined,'#view=control&server=b&conversation=c1');
  const label=f.root.querySelector<HTMLElement>('#workspace-context')!;
  const machine=label.querySelector('#workspace-context-machine')!, path=label.querySelector('#workspace-context-name')!;
  assert.ok(label.hasAttribute('data-chat-workspace'));
  assert.equal(machine.textContent,'Server A');
  assert.equal(path.textContent,'/home/dev/app');
  assert.doesNotMatch(label.textContent ?? '',/\bWorkspace\b/u);
  assert.equal(label.parentElement?.querySelector('#page-title')?.textContent,chat.title);
  const options = f.root.querySelector<HTMLButtonElement>('#chat-options')!;
  options.click();
  const settings = f.root.querySelector<HTMLDialogElement>('.conversation-options-dialog[open]')!;
  const title = settings.querySelector('.conversation-identity > p')!;
  const scope = settings.querySelector<HTMLElement>('.conversation-identity .conversation-tool-location')!;
  assert.equal(title.textContent, chat.title);
  assert.equal(scope.querySelector('strong')?.textContent, machine.textContent);
  assert.equal(scope.querySelector('code')?.textContent, path.textContent);
  assert.equal(scope.style.getPropertyValue('--workspace-hue'), label.style.getPropertyValue('--workspace-hue'));
  assert.equal(settings.getAttribute('aria-describedby'), title.id + ' ' + scope.id);
  settings.close();
  const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Controlla i file'; input.dispatchEvent(new f.dom.window.Event('input'));
  const send=f.root.querySelector<HTMLButtonElement>('#send')!;
  assert.equal(send.disabled,false);
  a.label=b.label; a.machineKey='other-machine';
  await f.app.refresh();
  assert.equal(machine.textContent,'Server B · b');
  a.label='Server A';
  chat.serverScope!.targetId=a.id;
  await f.app.refresh();
  assert.equal(label.dataset.kind,'missing');
  assert.equal(path.textContent,'Destinazione della chat da verificare');
  assert.equal(label.textContent!.includes('/home/dev'),false);
  assert.equal(send.disabled,true);
  chat.serverScope!.targetId=b.id;
  Object.assign(b,{rootAccess:'restricted'});
  await f.app.refresh();
  assert.equal(machine.textContent,'Server B');
  assert.equal(path.textContent,'Cartella iniziale riservata');
  assert.equal(label.title.includes('/home/dev'),false);
  assert.equal(send.disabled,true);
  options.click();
  const restricted = f.root.querySelector<HTMLDialogElement>('.conversation-options-dialog[open]')!;
  assert.equal(restricted.querySelector('.conversation-identity > p')?.textContent, chat.title);
  assert.equal(restricted.querySelector('.conversation-tool-location'), null);
  restricted.close();
});

test('Home and sidebar group verified machines while project creation pins the selected registration and root', async t => {
  const api = new FixtureApi();
  const root = (id: string, machineKey: string, rootPath: string) => ({
    id,machineKey,rootPath,label:'Build server',targetId:id,kind:'ssh' as const,source:'configured' as const,state:'configured' as const,
    memberIds:[],version:1,canBrowse:true,canBind:true,canManage:false,diagnostics:[],
  });
  const a = root('server-a','machine-a','/home/dev'), b = root('server-b','machine-b','/home/dev');
  const nested = root('server-b-narrow','machine-b','/home/dev/workspaces');
  api.state.registeredServers = [a,nested,b];
  Object.assign(api.state.projects[0],{serverId:nested.id,serverDirectory:{path:nested.rootPath}});
  const f = await setup(t,api,undefined,'');
  const machine = '#native-start [data-machine-key="machine-b"]';
  assert.equal(f.root.querySelectorAll('#native-start .server-group').length,2);
  assert.equal(f.root.querySelectorAll('#native-start [data-create-on-server]').length,2);
  assert.equal(f.root.querySelector('#home-new-project'),null);
  assert.equal(f.root.querySelector(machine+' [data-start-project] .project-location-path')?.textContent,nested.rootPath);
  f.click('#project-select');
  assert.equal(f.root.querySelectorAll('#working-folder-picker .server-group').length,2);
  f.click('#project-select');
  f.click('#new-project');
  let dialog = f.root.querySelector<HTMLDialogElement>('.project-create-dialog[open]')!;
  assert.equal(dialog.querySelector<HTMLSelectElement>('select')?.value,'');
  assert.equal(dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled,true);
  dialog.close();
  f.click(machine+' [data-create-on-server]');
  dialog = f.root.querySelector<HTMLDialogElement>('.project-create-dialog[open]')!;
  const [server, paths] = dialog.querySelectorAll<HTMLSelectElement>('select');
  assert.equal(server!.disabled,true); assert.equal(server!.value,b.machineKey); assert.equal(paths!.value,b.id);
  paths!.value=nested.id; paths!.dispatchEvent(new f.dom.window.Event('change'));
  dialog.querySelector<HTMLInputElement>('input[name=name]')!.value='New on B';
  dialog.querySelector('form')!.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
  await f.flush();
  assert.deepEqual(api.calls.find(call => call.method === 'POST' && call.path === '/api/projects')?.body,
    {name:'New on B',visibility:'private',serverId:nested.id});
});

test('la Home lascia il progetto da scegliere e il catalogo apre la chat del progetto selezionato', async t => {
  const { root, click, buttonText, dom } = await setup(t, new FixtureApi(), undefined, '');
  click('#app-settings');
  assert.equal(root.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId, '');
  assert.equal(dom.window.location.hash, '#view=settings');
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, true);
  assert.equal(buttonText('Account e connessioni', root.querySelector('#settings-models')!).disabled, false);

  click('#open-home'); click('#native-start [data-start-project="p1"]');
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, false);
  assert.equal(root.querySelector<HTMLElement>('#chat-options')!.hidden, true);
  click('#app-settings');
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, true);
  buttonText('Catalogo modelli', root.querySelector('#settings-models')!).click();
  buttonText('Usa in chat', root.querySelector('[data-catalog-route="remote"]')!).click();
  assert.equal(root.querySelector<HTMLElement>('#native-start')?.hidden, true);
  assert.equal(root.querySelector<HTMLElement>('#control-view')?.hidden, false);
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini/);
  assert.match(dom.window.location.hash, /view=control.*project=p1.*conversation=c1/);

  const fresh = await setup(t, new FixtureApi(), undefined, '#view=settings');
  assert.equal(fresh.root.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId, '');
  assert.equal(fresh.root.querySelector<HTMLElement>('#folder-options')!.hidden, true);
});

test('la freccia accanto a Home risale da impostazioni e chat alle conversazioni e ai progetti', async t => {
  const { root, click, buttonText, dom, flush } = await setup(t, new FixtureApi(), undefined, '');
  const back = root.querySelector<HTMLButtonElement>('#view-back')!;
  assert.equal(back.nextElementSibling?.id, 'open-home');
  assert.equal(back.disabled, true);
  click('#native-start [data-start-project="p1"]');
  assert.equal(back.disabled, false);
  assert.equal(dom.window.location.hash, '#view=home&project=p1');
  click('#app-settings');
  buttonText('Catalogo modelli', root.querySelector('#settings-models')!).click();
  back.click();
  assert.equal(root.querySelector('#page-title')?.textContent, 'Impostazioni app');
  back.click();
  assert.equal(root.querySelector('#native-start-title')?.textContent, 'Scegli una conversazione');
  assert.equal(root.querySelector('.control-home-back'), null);
  click('#home-history [data-conversation-id="c1"]');
  assert.equal(root.querySelector<HTMLElement>('#control-view')!.hidden, false);
  back.click();
  assert.equal(root.querySelector('#native-start-title')?.textContent, 'Scegli una conversazione');
  assert.equal(root.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId, 'p1');
  back.click();
  assert.equal(root.querySelector('#native-start-title')?.textContent, 'Server e progetti');
  assert.equal(back.disabled, true);
  dom.window.location.hash = '#view=home&project=p1'; await flush();
  assert.equal(root.querySelector('#native-start-title')?.textContent, 'Scegli una conversazione');
});

test('un collegamento aperto dalla Home recupera la conversazione autorizzata fuori finestra', async t => {
  class ArchiveApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path === '/api/conversations/archived/window') {
        this.calls.push({ method, path, body });
        return { ...this.state.conversations[0], id: 'archived', title: 'Conversazione archiviata' } as T;
      }
      return super.request<T>(method, path, body);
    }
  }
  const api = new ArchiveApi(); api.state.workbenchFeatures = { workspaceGit: true, catalogRefresh: true, projectJourney: true };
  api.state.chatArchive = { ids: ['c1', 'archived'], totals: { p1: 2 } };
  const { root, dom, flush } = await setup(t, api, undefined, '');
  dom.window.history.replaceState(null, '', '#view=control&project=p1&conversation=archived');
  dom.window.dispatchEvent(new dom.window.Event('hashchange')); await flush();
  assert.equal(api.calls.filter(call => call.path === '/api/conversations/archived/window').length, 1);
  assert.equal(root.querySelector<HTMLElement>('#control-view')?.hidden, false);
  assert.ok(root.querySelector('#history [data-conversation-id="archived"][aria-current="true"]'));
});

test('gli aggiornamenti di occupazione preservano form e focus e separano coordinator e motore', async t => {
  const { root, api, click, dom } = await setup(t);
  click('#project-settings');
  const projectInput = root.querySelector<HTMLInputElement>('dialog input[type="text"]')!; projectInput.value = 'Nome ancora in modifica'; projectInput.focus();
  const observation = { routeAvailability: [{ routeId: 'qwen', status: 'busy', activeCount: 0, queueCount: 0, externalActiveRequests: 2, externalQueuedRequests: 3, resourceGroupIds: ['dual'], busyResourceIds: ['dual'], busyResourceLabels: ['Dual Strix'], reason: 'Il motore osserva richieste esterne.', observedAt: now, source: 'provider' }], providerLoads: [], resourceUsage: { dual: 1 } };
  api.emit({ type: 'routing.updated', data: observation });
  assert.equal(root.querySelector('dialog input[type="text"]'), projectInput); assert.equal(projectInput.value, 'Nome ancora in modifica'); assert.equal(dom.window.document.activeElement, projectInput);
  (root.querySelector('dialog') as HTMLDialogElement).close(); click('#model-picker');
  let route = root.querySelector<HTMLButtonElement>('[data-route-id="qwen"]')!; route.focus();
  api.emit({ type: 'routing.updated', data: observation }); route = root.querySelector<HTMLButtonElement>('[data-route-id="qwen"]')!;
  assert.equal(dom.window.document.activeElement, route); assert.match(route.textContent!, /Motore: 2 attive · 3 in coda/);
  (root.querySelector('dialog') as HTMLDialogElement).close(); click('[data-view="infrastructure"]');
  const cells = Array.from(root.querySelectorAll('#route-availability tbody td')).map(cell => cell.textContent);
  assert.equal(cells[2], '0 / 0'); assert.equal(cells[3], '2 / 3'); assert.match(root.querySelector('.pool-usage')!.textContent!, /1\/1/);
  const calls = api.calls.length;
  api.emit({ type: 'telemetry', data: { ...observation, telemetry: [{ ...api.state.telemetry[0], gpuPercent: 73 }] } });
  assert.equal(root.querySelector('#cluster-node-strix01 .metric-value')?.textContent, '73%'); assert.equal(api.calls.length, calls);
});

test('un aggiornamento parziale o offline mantiene la lettura GPU senza inventare campioni sul grafico', async t => {
  const api = new FixtureApi();
  const sensor = api.state.telemetry[0]!;
  const first = '2026-01-01T01:00:00.000Z', second = '2026-01-01T01:00:02.000Z';
  Object.assign(sensor, { observedAt: first, gpuPercent: 23, metricObservedAt: {gpuPercent: first} });
  const { root, click } = await setup(t, api);
  click('[data-view=infrastructure]');
  const card = () => root.querySelector('#cluster-node-strix01')!;
  click('#cluster-node-strix01 .node-open');
  const dialog = root.querySelector('dialog.cluster-node-dialog')!;
  assert.equal(card().querySelector('.telemetry-history'), null);
  assert.equal(dialog.querySelector('.telemetry-history polyline'), null);
  api.emit({type: 'telemetry', data: {telemetry: [{...sensor, observedAt: second}]}});
  assert.equal(dialog.querySelector('.telemetry-history polyline'), null);
  assert.equal(card().querySelector('time[datetime]')?.getAttribute('datetime'), first);
  api.emit({type: 'telemetry', data: {telemetry: [{...sensor, status: 'offline', observedAt: second}]}});
  assert.equal(dialog.querySelector('.telemetry-history polyline'), null);
  assert.equal(card().querySelector('.metric-value')?.textContent, '23%');
  api.emit({type: 'telemetry', data: {telemetry: [{...sensor, observedAt: second, gpuPercent: 0, metricObservedAt: {gpuPercent: second}}]}});
  assert.equal(dialog.querySelector('.telemetry-history polyline')?.getAttribute('points')?.split(' ').length, 2);
  assert.equal(card().querySelector('.metric-value')?.textContent, '0%');
});

test('il popup del nodo conserva identità, scorrimento e focus durante gli aggiornamenti di telemetria', async t => {
  const api = new FixtureApi();
  const sensor = api.state.telemetry[0]!;
  const network = [{name:'eth0', up:true, rxBytesPerSecond:1024, addresses:['192.0.2.5']}];
  Object.assign(sensor,{details:{network,probeMs:4},gpuClockMHz:750,diskUsedBytes:10,diskTotalBytes:100});
  const { root, click, dom } = await setup(t, api);
  click('[data-view=infrastructure]');
  const invoke = '#cluster-node-strix01 .node-open';
  const trigger = root.querySelector<HTMLButtonElement>(invoke)!;
  assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(root.querySelector('#page-view .network-details'), null);
  click(invoke);
  const panel = root.querySelector<HTMLDialogElement>('dialog.cluster-node-dialog[open]')!;
  assert.match(panel.getAttribute('aria-label')!, /Dettagli nodo · 01-COMPUTE/);
  assert.match(panel.textContent!, /750MHz/);
  assert.match(panel.textContent!, /10 B \/ 100 B/);
  assert.match(panel.querySelector('.network-details')!.textContent!, /eth0.*192\.0\.2\.5.*1 KB\/s/);
  const body = panel.querySelector<HTMLElement>('.dialog-body')!;
  const table = () => panel.querySelector<HTMLElement>('.table-wrap')!;
  table().focus(); table().scrollLeft = 34; body.scrollTop = 90;
  api.emit({type:'telemetry',data:{telemetry:[{...sensor,nodeId:'strix02',gpuPercent:100},{...sensor,gpuPercent:34,details:{network:[{...network[0],rxBytesPerSecond:2048}]}}]}});
  assert.equal(panel.open,true);
  assert.equal(panel.querySelector('.metric-value')!.textContent, '34%');
  assert.match(table().textContent!, /2 KB\/s/);
  assert.equal(dom.window.document.activeElement,table());
  assert.equal(body.scrollTop,90);
  assert.equal(table().scrollLeft,34);
  assert.equal(trigger.isConnected,false);
  panel.close();
  assert.equal(dom.window.document.activeElement,root.querySelector(invoke));
  click('#cluster-node-strix02 .node-open');
  api.emit({type:'telemetry',data:{telemetry:[sensor]}});
  const next = root.querySelector<HTMLDialogElement>('dialog.cluster-node-dialog[open]')!;
  assert.match(next.textContent!,/Nessuna misura disponibile/);
  assert.match(next.textContent!,/Nessun campione di rete disponibile/);
  assert.equal(next.querySelector('.table-wrap'), null);
  assert.equal(next.querySelector('.metric-value'), null);
});

test('Escape mantiene l’accesso aperto per ospiti e sessioni scadute', async t => {
  const api = new FixtureApi(); api.state.user = { ...api.state.user, id: 'guest', role: 'viewer' };
  const { root, dom, flush } = await setup(t, api, undefined, '');
  const login = root.querySelector<HTMLDialogElement>('.login-dialog[open]')!;
  assert.equal(login.dispatchEvent(new dom.window.Event('cancel', { cancelable: true })), false); await flush();
  assert.equal(login.open, true); assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.hidden, true);
  assert.equal(api.listener, undefined);
  assert.equal(api.calls.some(call => call.path === '/api/login'), false);

  const privateApi = new FixtureApi(); const privateUi = await setup(t, privateApi);
  privateApi.fault = (_method, path) => path === '/api/bootstrap' ? new ApiError('Sessione scaduta', 401, 'SESSION') : undefined;
  await privateUi.app.refresh();
  privateUi.root.querySelector('dialog')!.dispatchEvent(new privateUi.dom.window.Event('cancel', { cancelable: true }));
  assert.ok(privateUi.root.querySelector('dialog[open]')); assert.doesNotMatch(privateUi.root.querySelector('dialog')!.textContent!, /Torna al monitor pubblico/);
});

test('la navigazione stretta esclude i controlli nascosti e ripristina il focus alla chiusura', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture());
  const { root, click, dom, app } = await setup(t, api);
  Object.defineProperty(dom.window, 'innerWidth', { value: 320, configurable: true }); dom.window.dispatchEvent(new dom.window.Event('resize'));
  const sidebar = root.querySelector<HTMLElement>('.sidebar')!; const menu = root.querySelector<HTMLButtonElement>('#wb-toggle-sidebar')!;
  const footer = root.querySelector<HTMLElement>('#wb-statusbar')!;
  assert.equal(sidebar.inert, true); assert.equal(sidebar.getAttribute('aria-hidden'), 'true'); assert.equal(menu.getAttribute('aria-expanded'), 'false');
  assert.equal(footer.firstElementChild, menu);
  assert.equal(menu.title, 'Mostra barra laterale');
  assert.equal(menu.querySelector('svg')?.getAttribute('data-icon'), 'expandSidebar');
  click('#wb-toggle-sidebar'); assert.equal(sidebar.inert, false); assert.equal(menu.getAttribute('aria-expanded'), 'true'); assert.ok(sidebar.contains(dom.window.document.activeElement));
  assert.equal(menu.parentElement, sidebar); assert.equal(footer.inert, true);
  assert.equal(menu.getAttribute('aria-label'), 'Nascondi barra laterale');
  assert.equal(menu.querySelector('svg')?.getAttribute('data-icon'), 'collapseSidebar');
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(sidebar.inert, true); assert.equal(dom.window.document.activeElement, menu);
  assert.equal(footer.firstElementChild, menu); assert.equal(footer.inert, false);
  assert.equal(menu.getAttribute('aria-label'), 'Mostra barra laterale');
  assert.equal(menu.querySelector('svg')?.getAttribute('data-icon'), 'expandSidebar');
  await app.refresh(); assert.equal(footer.firstElementChild, menu); assert.equal(dom.window.document.activeElement, menu);
  click('#wb-toggle-sidebar'); click('#wb-toggle-sidebar');
  assert.equal(sidebar.inert, true); assert.equal(dom.window.document.activeElement, menu);
  const area = root.querySelector<HTMLElement>('.workspace')!, team = root.querySelector<HTMLElement>('#agent-drawer')!;
  click('#wb-toggle-sidebar'); assert.equal(area.inert,true); assert.equal(sidebar.getAttribute('aria-modal'),'true');
  click('#close-navigation'); assert.equal(area.inert,false); assert.equal(dom.window.document.activeElement,menu);
  click('#wb-toggle-team'); assert.equal(team.inert,false); assert.equal(team.getAttribute('aria-modal'),'true');
  assert.equal(root.querySelector<HTMLElement>('.conversation')!.inert,true);
  assert.equal(dom.window.document.activeElement?.id,'close-team');
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(team.inert,true); assert.equal(root.querySelector<HTMLElement>('.conversation')!.inert,false);
  assert.equal(dom.window.document.activeElement?.id,'wb-toggle-team');

  for (const selector of ['#app-settings', '#folder-options-trigger', '#wb-toggle-team']) assert.ok(root.querySelector(selector)!.getAttribute('aria-label'));
  Object.defineProperty(dom.window, 'innerWidth', { value: 1280, configurable: true }); dom.window.dispatchEvent(new dom.window.Event('resize'));
  const desktopToggle = root.querySelector<HTMLButtonElement>('#wb-toggle-sidebar')!;
  assert.equal(sidebar.inert, true); assert.equal(sidebar.getAttribute('aria-hidden'), 'true');
  desktopToggle.focus(); desktopToggle.click();
  assert.equal(footer.firstElementChild,desktopToggle);
  assert.equal(sidebar.inert, false); assert.equal(sidebar.getAttribute('aria-hidden'), 'false');
  assert.equal(sidebar.hasAttribute('aria-modal'), false);
  click('#close-navigation'); assert.equal(sidebar.inert, true); assert.equal(dom.window.document.activeElement, desktopToggle);
});

test('il wizard blocca cambi durante connect e ignora risposte tardive dopo chiusura o cambio preset', async t => {
  const api = new FixtureApi(); let complete!: () => void; api.connectionGate = new Promise<void>(resolve => { complete = resolve; });
  const { root, click, dom, flush, buttonText } = await setup(t, api); click('#quick-connect');
  buttonText('Rileva servizi locali e configurati').click(); await flush();
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!; const candidate = dialog.querySelector<HTMLButtonElement>('.detected-service')!;
  dialog.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  assert.equal(candidate.disabled, true); assert.equal(dialog.querySelector<HTMLButtonElement>('[data-preset="ollama"]')!.disabled, true); assert.equal(dialog.querySelector<HTMLInputElement>('input[type="url"]')!.disabled, true);
  candidate.click(); assert.equal(dialog.querySelector('select')!.value, 'codex'); dialog.close(); complete(); await flush();
  assert.equal(root.querySelector('dialog'), null); assert.equal(api.calls.some(call => call.path.endsWith('/login')), false);

  let finishDetection!: () => void; api.detectionGate = new Promise<void>(resolve => { finishDetection = resolve; }); click('#quick-connect');
  buttonText('Rileva servizi locali e configurati').click(); click('[data-preset="openai"]'); finishDetection(); await flush();
  assert.equal(root.querySelector('.detected-service'), null); assert.equal(root.querySelector('dialog select')!.value, 'openai');
});

test('il wizard conserva hardware esistente e invia solo modifiche esplicite anche nei retry', async t => {
  const { root, click, dom, flush, api } = await setup(t); click('#quick-connect'); click('[data-preset="custom"]');
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!; const form = dialog.querySelector('form')!;
  dialog.querySelector<HTMLInputElement>('input[type="url"]')!.value = 'http://cluster.test/v1';
  const node = dialog.querySelector<HTMLInputElement>('.resource-checkboxes input[value="strix01"]')!;
  node.checked = true; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(api.calls.filter(call => call.path === '/api/connections').at(-1)!.body.nodeIds, ['strix01']);
  node.checked = false; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(api.calls.filter(call => call.path === '/api/connections').at(-1)!.body.nodeIds, []);
  click('[data-preset="openai"]'); assert.equal(dialog.querySelectorAll('.resource-checkboxes input:checked').length, 0);
  const service = dialog.querySelector('select')!; service.value = 'existing:cluster'; service.dispatchEvent(new dom.window.Event('change')); form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const existing = api.calls.filter(call => call.path === '/api/connections').at(-1)!.body;
  assert.equal('nodeIds' in existing, false); assert.equal('resourceGroupIds' in existing, false); assert.equal(existing.providerId, 'cluster');
});

test('chat esplicita e istruzioni alla squadra restano distinte durante una missione', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture());
  const { root, dom, flush } = await setup(t, api);
  const mode = root.querySelector<HTMLSelectElement>('#mode-select')!;
  mode.value = 'chat';
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Come funziona questa verifica?'; input.dispatchEvent(new dom.window.Event('input'));
  assert.equal(root.querySelector('#composer')?.nextElementSibling, null);
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.equal(api.calls.find(call => call.path.endsWith('/messages'))?.body.mode, 'chat');
  assert.equal(api.calls.some(call => call.path.endsWith('/steer')), false);
});

test('il blocco della prima missione apre la configurazione pertinente e conserva la bozza', async t => {
  const api = new FixtureApi(); api.state.projects[0]!.verifyRecipeIds = [];
  const { root, dom, buttonText } = await setup(t, api);
  root.querySelector<HTMLSelectElement>('#mode-select')!.value = 'mission';
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Correggi l’importazione'; input.dispatchEvent(new dom.window.Event('input'));
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled, true);
  buttonText('Configura workspace e verifiche').click();
  const details = Array.from(root.querySelectorAll<HTMLDetailsElement>('dialog details'));
  assert.equal(details.find(item => item.textContent?.startsWith('Server e cartella'))?.open, true);
  assert.ok(root.querySelector('dialog section.routing-editor .routing-strategy'));
  assert.equal(input.value, 'Correggi l’importazione');
});

test('la scelta locale del modello è predefinita e il rifiuto di una modifica condivisa resta visibile', async t => {
  const api = new FixtureApi();
  api.fault = (method, path) => method === 'PATCH' && path === '/api/projects/p1' ? new ApiError('Modifica respinta', 409) : undefined;
  const { root, click, flush } = await setup(t, api);
  click('#model-picker');
  const check = root.querySelector<HTMLInputElement>('#make-default-orchestrator')!;
  assert.equal(check.checked, false);
  check.checked = true; click('[data-route-id="remote"]'); await flush();
  assert.match(root.querySelector('dialog .form-error')!.textContent!, /Modifica respinta/);
  assert.match(root.querySelector('#model-label')!.textContent!, /Qwen/);
  check.checked = false; click('[data-route-id="remote"]'); await flush();
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini/);
  assert.equal(api.calls.filter(call => call.method === 'PATCH' && call.path === '/api/projects/p1').length, 1);
});

test('il percorso apre eventi durevoli, filtra il grafo alla transizione selezionata e collega i rami', async t => {
  const api = new FixtureApi(); api.state.runs.push(runFixture());
  api.journal = [
    { id: 12, ownerId: 'u1', projectId: 'p1', runId: 'r1', taskId: 't1', type: 'task.updated', text: 'Analisi completata', createdAt: now, data: { status: 'succeeded' } },
    { id: 13, ownerId: 'u1', projectId: 'p1', runId: 'r1', taskId: 't2', type: 'task.updated', text: 'Sviluppo avviato', createdAt: now, data: { status: 'running' } },
  ];
  const { root, click, buttonText, flush, dom } = await setup(t, api);
  click('[data-view="journey"]'); await flush();
  assert.equal(root.querySelector('.journey-run-heading h2')!.textContent, 'Portale distribuito');
  assert.doesNotMatch(root.querySelector('.journey-summary')!.textContent!, /Costruisci e verifica il portale/);
  buttonText('Leggi la richiesta').click();
  assert.match(root.querySelector('dialog[open]')!.textContent!, /Costruisci e verifica il portale/);
  root.querySelector<HTMLDialogElement>('dialog[open]')!.close();
  click('.journey-more summary');
  buttonText('Copia collegamento').click();
  assert.equal(root.querySelector<HTMLInputElement>('dialog input')?.value, 'https://portal.test/control#project=p1&conversation=c1&run=r1&view=journey');
  root.querySelector<HTMLDialogElement>('dialog')!.close();
  assert.ok(api.calls.some(call => call.path === '/api/runs/r1/events?after=0'));
  assert.equal(root.querySelectorAll('.journey-graph .graph-task').length, 2);
  click('#journal-event-12');
  assert.equal(root.querySelectorAll('.journey-graph .graph-task').length, 1);
  assert.equal(root.querySelector('#journal-event-12')!.getAttribute('aria-current'), 'true');
  click('#journey-live'); assert.equal(root.querySelectorAll('.journey-graph .graph-task').length, 2);
  click('[data-view="control"]'); click('#chat-options'); click('#branch-thread');
  assert.equal(root.querySelector('.branch-source-title')!.textContent, 'Portale distribuito');
  const anchor = root.querySelector<HTMLSelectElement>('select[name="messageId"]')!;
  assert.equal(anchor.value, 'm2');
  assert.match(root.querySelector('.branch-preview')!.textContent!, /da 1 a 2/);
  anchor.value = 'm1'; anchor.dispatchEvent(new dom.window.Event('change'));
  assert.match(root.querySelector('.branch-preview')!.textContent!, /primo messaggio.*Questo è il contesto/u);
  assert.equal(api.calls.some(call => call.path.endsWith('/branch')), false);
  root.querySelector('dialog form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(api.calls.find(call => call.path.endsWith('/branch'))?.body, {messageId:'m1',expectedHistoryRevision:0,title:'Ramo · Portale distribuito'});
  assert.match(root.querySelector('#chat-branch-origin .branch-origin')!.textContent!, /Portale distribuito · messaggio 1/);
  assert.ok(root.querySelector('[data-message-id="m1"]')); assert.equal(root.querySelector('[data-message-id="m2"]'),null);
  click('#chat-branch-origin button'); await flush();
  assert.equal(dom.window.document.activeElement?.getAttribute('data-message-id'), 'm1');
  assert.equal(root.querySelector<HTMLElement>('#chat-branch-origin')!.hidden, true);
});

test('Antigravity protegge la risposta di login e invia il codice solo per la richiesta attiva', async t => {
  const api = new FixtureApi();
  api.state.providers.push({ id: 'agy', ownerId: 'u1', label: 'Antigravity', kind: 'antigravity', nodeIds: [], resourceGroupIds: [], enabled: true, createdAt: now });
  api.state.accounts.push({ id: 'agy-account', providerId: 'agy', ownerId: 'u1', label: 'Antigravity personale', shared: false, status: 'unknown', hasSecret: false });
  const { root, dom, flush, click, buttonText } = await setup(t, api);
  click('[data-view="connections"]'); buttonText('Accedi a Antigravity').click(); await flush();
  api.emit({ type: 'account.login', data: { accountId: 'altro-account', status: 'pending', operationId: 'login-estraneo', responseRequired: true } });
  assert.equal(root.querySelector('dialog input[type="password"]'), null);
  api.emit({ type: 'account.login', data: { accountId: 'agy-account', status: 'pending', operationId: 'login-agy', responseRequired: true, verificationUri: 'https://accounts.google.com/o/oauth2/v2/auth' } });
  assert.equal(root.querySelector<HTMLAnchorElement>('dialog a')!.hostname, 'accounts.google.com');
  const code = root.querySelector<HTMLInputElement>('dialog input[type="password"]')!;
  code.value = 'codice-temporaneo-fixture';
  code.closest('form')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.equal(code.value, '');
  assert.doesNotMatch(root.querySelector('#messages')!.textContent!, /codice-temporaneo/);
  assert.deepEqual(api.calls.find(call => call.path === '/api/accounts/agy-account/login/respond')?.body, { operationId: 'login-agy', code: 'codice-temporaneo-fixture' });
});

test('accesso account mantiene scelte esplicite e consumi mostrano valori misurati', async t => {
  const { root, api, dom, flush, click, buttonText } = await setup(t);
  click('[data-view="connections"]');
  buttonText('Accesso').click(); await flush();
  const form = root.querySelector<HTMLFormElement>('dialog form')!;
  const [shared, bianca, alex] = Array.from(form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  assert.equal(shared!.checked, true); assert.equal(bianca!.checked, true); assert.equal(alex!.checked, false);
  shared!.click(); bianca!.click(); alex!.click();
  form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(api.calls.find(call => call.method === 'PUT')?.body, { userIds: ['u3'], shared: false });
  buttonText('Consumi').click(); await flush();
  const tables = root.querySelectorAll<HTMLTableElement>('dialog table');
  assert.equal(tables.length, 4);
  assert.deepEqual(Array.from(tables[2]!.rows[1]!.cells).slice(-2).map(cell => cell.textContent), ['12', '8']);
  assert.deepEqual(Array.from(tables[0]!.rows[1]!.cells).slice(-2).map(cell => cell.textContent), ['0', '15']);
  assert.deepEqual(Array.from(tables[1]!.rows[1]!.cells).slice(-2).map(cell => cell.textContent), ['—', '—']);
});

test('model links choose a visible route and pin an explicit chat only after login', async t => {
  const api = new FixtureApi();
  api.state.user = { ...api.state.user, id: 'guest', role: 'viewer' };
  api.state.projects = []; api.state.models = []; api.state.accounts = []; api.state.providers = [];
  const { root, app, dom, flush } = await setup(t, api, win => win.history.replaceState(null, '', '#view=control&provider=gemrouter-inference'));
  assert.ok(root.querySelector('dialog.login-dialog'));
  api.state = fixture();
  const form = root.querySelector('dialog form')!;
  form.querySelector('input')!.value = 'fixture-key';
  form.dispatchEvent(new dom.window.Event('submit', {cancelable:true})); await flush();
  assert.equal(root.querySelector('dialog'), null);
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini/); assert.doesNotMatch(root.querySelector('#model-label')!.textContent!, /Lavoro/);
  assert.equal(root.querySelector<HTMLSelectElement>('#mode-select')!.value, 'chat');
  assert.equal(root.querySelector('#routing-policy'), null);
  await app.refresh();
  assert.deepEqual(api.calls.filter(call => call.method !== 'GET').map(call => call.path), ['/api/login']);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Quanto fa 17 per 23?'; input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', {cancelable:true})); await flush();
  const sent = api.calls.find(call => call.path.endsWith('/messages'));
  assert.equal(sent?.body.routeId, 'remote'); assert.equal(sent?.body.mode,'chat');
  assert.deepEqual(sent?.body.routing,{strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[]});
});

test('key login keeps the app hidden when the browser session returns another user', async t => {
  class WrongSessionApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      if (path === '/api/login' && method === 'POST') return { ok: true, user: { ...this.state.user, id: 'key-owner' } } as T;
      return super.request<T>(method, path, body);
    }
  }
  const api = new WrongSessionApi();
  api.state = { ...api.state, user: { ...api.state.user, id: 'guest' } };
  const { root, dom, flush } = await setup(t, api);
  api.state = fixture();
  const form = root.querySelector('dialog form')!;
  form.querySelector('input')!.value = 'fixture-key';
  form.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.hidden, true);
  assert.match(root.querySelector('dialog[open] [role=alert]')!.textContent!, /sessione non corrisponde/);
  assert.equal(root.querySelector('.wb-profile-name'), null);
});

test('model shortcuts select a single logical model and explicit account links fail closed on revocation', async t => {
  const api = new FixtureApi(), original = api.state.models[1]!;
  const account = api.state.accounts.find(a=>a.id===original.accountId)!;
  api.state.accounts.push({...account,id:'second',label:'Secondo'});
  api.state.models.push({...original,id:'second-route',accountId:'second'}, {...original,id:'other-model',model:'gemma-alt'}, {...original,id:'no-grant',accountId:'missing'});
  const hash = '#view=control&provider=gemrouter-inference&model=gemini-test';
  const {root,click} = await setup(t,api,win=>win.history.replaceState(null,'',hash));
  assert.equal(root.querySelector('dialog'),null);
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini/);
  assert.doesNotMatch(root.querySelector('#model-label')!.textContent!, /Lavoro|Secondo/);
  click('#model-picker');
  const selected = root.querySelector('dialog .model-option[aria-pressed="true"]')!;
  assert.match(selected.textContent!, /2 account abilitati/);
  const exact = await setup(t,api,win=>win.history.replaceState(null,'',hash+'&route=second-route'));
  assert.match(exact.root.querySelector('#model-label')!.textContent!, /Secondo/);
  api.state.accounts = api.state.accounts.filter(a=>a.id!=='second');
  await exact.app.refresh();
  assert.doesNotMatch(exact.root.querySelector('#model-label')!.textContent!, /Gemini/);
  const message = exact.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  message.value='Quanto fa 17 per 23?'; message.dispatchEvent(new exact.dom.window.Event('input'));
  assert.equal(exact.root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
  exact.root.querySelector('#composer')!.dispatchEvent(new exact.dom.window.Event('submit',{cancelable:true}));await exact.flush();
  assert.equal(api.calls.some(call => call.path.endsWith('/messages')),false);
});

test('missing or role-incompatible linked models leave no other model selected or available to send', async t => {
  const api = new FixtureApi(); api.state.providers[1]!.kind = 'codex';
  api.state.user.role = 'member';
  const {root,dom,app,flush,buttonText} = await setup(t,api,win=>win.history.replaceState(null,'','#view=control&provider=codex'));
  for (const hash of ['#view=control&provider=codex','#view=control&provider=cluster&model=absent']) {
    dom.window.history.replaceState(null,'',hash);dom.window.dispatchEvent(new dom.window.Event('hashchange'));
    await app.refresh();
    assert.match(root.querySelector('#composer-next')!.textContent!, /Nessun modello utilizzabile/);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='Ciao';input.dispatchEvent(new dom.window.Event('input'));
    assert(root.querySelector<HTMLButtonElement>('#send')!.disabled);
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  }
  assert.deepEqual(api.calls.filter(call=>call.method!=='GET'),[]);
  buttonText('Apri Account e connessioni').click(); assert.equal(root.querySelector('#page-title')!.textContent,'Account e connessioni');
});

test('connections and usage links open the personal views without a project ID', async t => {
  const {root,api,dom,flush} = await setup(t,new FixtureApi(),win=>win.history.replaceState(null,'','#view=connections'));
  assert.equal(root.querySelector('#page-title')!.textContent,'Account e connessioni');
  dom.window.history.replaceState(null,'','#view=usage');
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));await flush();
  assert.match(root.querySelector('dialog')!.textContent!, /Consumi/);
  assert(api.calls.some(call=>call.path==='/api/usage'));assert.deepEqual(api.calls.filter(call=>call.method!=='GET'),[]);
});


test('thread footer delivers files across turns and model changes, preserves duplicate paths, and downloads the displayed revision', async t => {
  const client = new FixtureApi();
  const thread = client.state.conversations[0]!;
  const revision = 'a'.repeat(64);
  const manifest: ConversationDeliveries = {conversationId:thread.id,revision,unavailableCount:1,files:[
    {artifactId:'art_a',path:'docs/guide.pdf',archivePath:'one/docs/guide.pdf',bytes:21,sha256:'a'.repeat(64),mime:'application/pdf',source:'mission',runId:'r1',messageId:'m2',createdAt:now},
    {artifactId:'art_b',path:'docs/guide.pdf',archivePath:'two/docs/guide.pdf',bytes:57,sha256:'b'.repeat(64),mime:'application/pdf',source:'operator',messageId:'m3',createdAt:now},
  ]};
  client.deliveries.set(thread.id, manifest);
  const {root, app, flush, click, buttonText, setLanguage} = await setup(t, client);
  await flush();
  const section = () => root.querySelector<HTMLElement>('#messages > .thread-deliveries')!;
  assert.equal(root.querySelector('#messages')!.lastElementChild, section());
  assert.equal(section().querySelectorAll('li').length, 2);
  assert.match(section().textContent!, /one\/docs\/guide.pdf/);
  assert.match(section().textContent!, /two\/docs\/guide.pdf/);
  assert.match(section().textContent!, /non più disponibili: 1/);
  assert.doesNotMatch(section().textContent!, /Metodo.md/);
  const links = () => section().querySelectorAll<HTMLButtonElement>('li button');
  links()[1]!.click(); buttonText('Scarica tutto (.zip)', section()).click();
  await flush();
  assert.deepEqual(client.downloads, [['/api/artifacts/art_b/download','guide.pdf'],['/api/conversations/c1/deliveries/download?revision='+revision,'Portale-distribuito.zip']]);
  thread.routeId = 'remote'; thread.updatedAt = '2026-11-20T18:00:00Z';
  thread.messages.push({id:'m4',role:'assistant',text:'Turno successivo',routeId:'remote',createdAt:thread.updatedAt});
  await app.refresh(); await flush(); setLanguage('en');
  assert.equal(section().previousElementSibling!.getAttribute('data-message-id'), 'm4');
  assert.equal(links().length, 2); assert.match(section().textContent!, /Delivered files/);
  assert.ok(buttonText('Download all (.zip)', section()));
});

test('a late manifest response never appears on a different conversation', async t => {
  const client = new FixtureApi(); const original = client.state.conversations[0]!;
  const other = {...original,id:'c_part2',title:'Second thread'};
  client.state.conversations.push(other);
  let finish!: (v:ConversationDeliveries) => void;
  client.deliveries.set(original.id, new Promise(resolve => { finish = resolve; }));
  const {root, click, flush} = await setup(t, client);
  click('button[data-conversation-id="c_part2"]'); await flush();
  finish({conversationId:original.id,revision:'0'.repeat(64),unavailableCount:2,files:[]}); await flush();
  assert.equal(root.querySelector<HTMLElement>('.thread-deliveries')!.hidden,true);
  assert.doesNotMatch(root.querySelector('#messages')!.textContent!, /File non più disponibili/);
});

test('a coordinator delivery plan is recorded as service work in the conversation team panel', async t => {
  const client = new FixtureApi();
  const run = runFixture('planning');
  const plan = {...run.tasks[0]!, id:'plan', routeId:'service', role:'primary' as const, status:'running' as const, label:'Coordinator · piano di consegna'};
  run.tasks = [plan]; client.state.runs = [run];
  const {root, click} = await setup(t, client);
  click('.task-card[data-task-id="plan"]');
  assert.match(root.querySelector('.task-model')!.textContent!, /Coordinator/);
  assert.match(root.querySelector('#task-detail .detail-meta')!.textContent!, /MotoreCoordinatorAccount—/);
  assert.match(root.querySelector('[data-activity-node="models"]')!.textContent!, /Nessuna inferenza/);
});

test('a revoked checkpoint cannot reopen its dialog from a late response', async t => {
  const api = new FixtureApi();
  const original = api.request.bind(api);
  let finish!: (value: unknown) => void;
  const pending = new Promise(resolve => { finish = resolve; });
  api.request = async <T>(method: string, path: string, body?: unknown): Promise<T> =>
    path.endsWith('/checkpoint') ? await pending as T : original<T>(method, path, body);
  const { root, click, buttonText, flush } = await setup(t, api);
  click('#composer-context'); buttonText('Stato del lavoro').click();
  api.emit({ projectId: 'p1', data: { knowledgeChanged: true } });
  finish({ revision: 1, messageRefs: [], objective: 'withdrawn objective' });
  await flush();
  assert.equal(root.querySelector('dialog'), null);
});

test('catalogo con modelli omonimi distingue account e ruoli, e usa la rotta scelta in chat', async t => {
  const api = new FixtureApi(), base = api.state.models[1]!;
  base.model = 'gemini-4-hydrogen'; base.label = 'Gemini 4 Hydrogen';
  api.state.providers.push({...api.state.providers[1]!, id:'acp',kind:'antigravity',tag:undefined,label:'Antigravity CLI'});
  api.state.accounts.push({...api.state.accounts[1]!, id:'acp-personal',providerId:'acp',label:'Profilo personale'});
  api.state.models.push({...base,id:'native-hydrogen',providerId:'acp',accountId:'acp-personal'});
  const { root, click, buttonText, dom } = await setup(t,api,win => {win.location.hash='view=models&q=hydrogen';});
  assert.equal(root.querySelector('#page-title')?.textContent,'Catalogo modelli');
  assert.equal(root.querySelectorAll('[data-catalog-route]').length,2);
  const native=root.querySelector('[data-catalog-route="native-hydrogen"]')!;
  assert.match(native.textContent!,/Usa come sviluppatore/); assert.doesNotMatch(native.textContent!,/Usa in chat/);
  const field=root.querySelector<HTMLInputElement>('#catalog-search')!;
  field.value='inesistente'; field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelectorAll('[data-catalog-route]').length,0);
  buttonText('Azzera filtri').click();
  buttonText('Usa in chat',root.querySelector('[data-catalog-route="remote"]')!).click();
  assert.match(root.querySelector('#model-label')!.textContent!,/Hydrogen.*Lavoro/);
  assert.equal(root.querySelector<HTMLSelectElement>('#mode-select')!.value,'chat');
  click('[data-view="agents"]');
  assert.equal(root.querySelectorAll('[data-agent-role]').length,4);
  assert.equal([...root.querySelectorAll('#agent-pick-coder option')].filter(option => option.textContent?.includes('Hydrogen')).length,2);
  assert.equal(root.querySelector('#agent-pick-reviewer option[value="native-hydrogen"]'),null);
});

test('un collegamento diretto al catalogo richiede l’accesso prima di mostrare i modelli', async t => {
  const api = new FixtureApi();
  api.state.user.id='guest'; api.state.user.role='viewer'; api.state.accounts=[]; api.state.projects=[];
  api.state.models=[{...api.state.models[0]!,accountId:'public'}];
  const {root,app} = await setup(t,api,undefined,'#view=models');
  assert.ok(root.querySelector('.login-dialog[open]'));
  assert.equal(root.querySelector('[data-catalog-route="qwen"]'), null);
  assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.inert, true);
  api.state = fixture(); await app.refresh();
  assert.ok(root.querySelector('[data-catalog-route="qwen"]'));
  assert.equal(root.querySelector('.login-dialog'), null);
});

test('conversation list shows compact titles and preserves focus while settings follow the opened chat', async t => {
  const api = new FixtureApi(); api.state.workbenchFeatures = {workspaceGit:true, catalogRefresh:true, conversationRename:true};
  const second = {...api.state.conversations[0]!, id:'other', title:'Un titolo lungo con mercati, infrastruttura, consegne e <elementi> da presentare al comitato', updatedAt:'2025-10-02'};
  const originalTitle = second.title, compact = shortConversationTitle(originalTitle);
  assert.notEqual(compact, originalTitle);
  second.messages = [{...second.messages[0]!, text: originalTitle + ' il mese prossimo'}];
  api.state.conversations.push(second);
  const current = api.state.conversations[0]!;
  current.title = current.messages[0]!.text;
  const {root, app, dom, click, buttonText, flush} = await setup(t, api);
  const transcript = root.querySelector('.conversation')!;
  assert.equal(transcript.textContent!.split(current.title).length - 1, 1);
  assert.doesNotMatch(transcript.textContent!, /Il tuo orchestratore/);
  const other = root.querySelector<HTMLButtonElement>('[data-conversation-id="other"]')!;
  other.focus();
  other.dispatchEvent(new dom.window.Event('pointerenter'));
  assert.equal(other.querySelector('strong')?.textContent, compact);
  assert.equal(other.querySelector('strong')?.childElementCount, 0);
  assert.equal(root.querySelector('[role=tooltip]'), null);
  assert.equal(other.querySelector('[title]'), null);
  await app.refresh(); assert.equal(dom.window.document.activeElement, other);
  click('[data-conversation-id="other"]'); click('#chat-options');
  assert.equal(root.querySelector('.conversation-options-dialog .dialog-header p')?.textContent, compact);
  assert.equal(root.querySelector('.history-first-message'), null);
  assert.equal(root.querySelector('.history-item[aria-current]')?.getAttribute('data-conversation-id'),'other');
  assert.equal(root.querySelectorAll('[data-conversation-options]').length, 0);
  buttonText('Rinomina').click(); const field = root.querySelector<HTMLInputElement>('.conversation-options-dialog input')!;
  field.value = 'Uno due tre quattro cinque sei'; field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(buttonText('Salva titolo').disabled, true);
  assert.equal(field.getAttribute('aria-invalid'), 'true');
  field.value = 'Scelte del comitato'; field.dispatchEvent(new dom.window.Event('input',{bubbles:true})); buttonText('Salva titolo').click(); await flush();
  const renamed=root.querySelector('[data-conversation-id="other"]')!;
  assert.equal(renamed.querySelector('strong')?.textContent,field.value);
  assert.equal(renamed.hasAttribute('aria-label'),false);
  assert.deepEqual(api.calls.find(c=>c.method==='PATCH' && c.path==='/api/conversations/other')?.body,{title:field.value,expectedTitle:originalTitle});
  click('#chat-options'); buttonText('Elimina conversazione').click(); buttonText('Annulla').click();
  assert.equal(api.calls.some(c=>c.method==='DELETE'),false);
  assert.equal(dom.window.document.activeElement,buttonText('Elimina conversazione'));
  buttonText('Elimina conversazione').click(); buttonText('Conferma eliminazione').click(); await flush();
  assert.equal(root.querySelector('[data-conversation-id="other"]'),null); assert.equal(root.querySelector('#history [aria-current] strong')?.textContent, shortConversationTitle(current.title));
});

test('deleting the selected thread restores the next draft, clears a stale deep link, and preserves historic missions', async t => {
  const api = new FixtureApi(), first = api.state.conversations[0]!;
  const second = {...first,id:'other',title:'Secondo thread', updatedAt:'2025-10-02'};
  api.state.runs = [runFixture('succeeded')]; api.state.conversations.push(second);
  const {root,dom,click,buttonText,flush} = await setup(t,api,w=>w.history.replaceState(null,'','#project=p1&conversation=c1&view=control'));
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const edit = (value:string) => { input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true})); };
  click('[data-conversation-id="other"]'); edit('Bozza del secondo thread');
  click('[data-conversation-id="c1"]'); edit('Testo da cancellare');
  click('#chat-options'); buttonText('Elimina conversazione').click(); buttonText('Conferma eliminazione').click(); await flush();
  assert.equal(input.value,'Bozza del secondo thread'); assert.equal(root.querySelector('#history [aria-current] strong')?.textContent,second.title);
  assert.equal(new URLSearchParams(dom.window.location.hash.slice(1)).get('conversation'),'other');
  assert.equal(dom.window.document.activeElement?.id,'message-input');
  click('[data-view="agents"]');buttonText('Apri missione').click();
  assert.match(root.querySelector('dialog')!.textContent!,/Missione archiviata/);
  assert.equal(root.querySelector('[data-conversation-id="c1"]'),null);
  root.querySelector('dialog')!.close();
  dom.window.location.hash = '#project=p1&conversation=other&view=control'; await flush();
  click('#chat-options'); buttonText('Elimina conversazione').click(); buttonText('Conferma eliminazione').click(); await flush();
  assert.equal(root.querySelector('#page-title')?.textContent, 'Nuova conversazione');
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, true);
  assert.equal(root.querySelector<HTMLElement>('#chat-options')!.hidden, false);
  assert.equal(dom.window.document.activeElement, input);
  assert.equal(new URLSearchParams(dom.window.location.hash.slice(1)).has('conversation'), false);
  click('#chat-options');
  const options = root.querySelector('dialog[open]')!;
  assert.ok(buttonText('Autonomia e limiti', options));
  assert.doesNotMatch(options.textContent!, /Rinomina|Elimina conversazione|Esporta conversazione/);
  buttonText('Scegli un modello', options).click();
  assert.ok(root.querySelector('.model-choice-dialog[open]'));
  click('.model-choice-dialog .dialog-back');
  assert.equal(dom.window.document.activeElement,root.querySelector('#chat-choose-model'));
  click('#mission-settings');
  click('dialog[open] .dialog-back');
  assert.ok(root.querySelector('.conversation-options-dialog[open] #mission-settings:focus'));
  assert.equal(api.calls.some(c=>c.method==='POST' && c.path==='/api/conversations'),false);
});

test('conversation options handle active missions, viewers, and deletion in another client', async t => {
  const api = new FixtureApi(), first = api.state.conversations[0]!;
  api.state.runs = [runFixture('executing')];api.state.conversations.push({...first,id:'other',title:'Secondo thread',updatedAt:'2025-10-02'});
  const {root,app,dom,click,buttonText} = await setup(t,api);
  click('#chat-options'); assert.equal(buttonText('Elimina conversazione').disabled,true);
  assert.match(root.querySelector('dialog')!.textContent!,/Concludi le attività/);root.querySelector('dialog')!.close();
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Privato nel primo thread';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  api.state.conversations.splice(0,1);api.state.runs=[];await app.refresh();
  assert.equal(input.value,''); assert.equal(root.querySelector('[data-conversation-id="c1"]'),null);
  api.state.user.role='viewer';await app.refresh();click('#chat-options');
  assert.ok(buttonText('Esporta conversazione')); assert.doesNotMatch(root.querySelector('dialog')!.textContent!,/Rinomina|Elimina conversazione/);
});

test('verified delivery alert follows a live mission with real output, supports dismissal and ignores the initial history', async t => {
  const api = new FixtureApi();
  const run = runFixture('executing'); api.state.runs = [run];
  const {root, app, click} = await setup(t,api);
  assert.equal(root.querySelector('[data-delivery-notice]'),null);
  run.status = 'succeeded'; run.verificationPassed = true;
  run.verification = {digest:'a'.repeat(64),workspaceDigest:'b'.repeat(64),definitionDigest:'c'.repeat(64),verifiedAt:now,evidenceIds:[]};
  await app.refresh();
  assert.equal(root.querySelector('[data-delivery-notice]'),null);
  run.verification.outputFiles = [{path:'main.c',artifactId:'file',sha256:'d'.repeat(64)}];
  await app.refresh(); assert.match(root.querySelector('[data-delivery-notice]')!.textContent!,/Consegna verificata/);
  await app.refresh(); assert.equal(root.querySelectorAll('[data-delivery-notice]').length,1);
  click('[data-delivery-notice] button:last-child'); await app.refresh();
  assert.equal(root.querySelector('[data-delivery-notice]'),null);
  const fresh = await setup(t,api); assert.equal(fresh.root.querySelector('[data-delivery-notice]'),null);
});

test('un solo Sonnet e Opus per la chat, quote osservate distinte e ruoli nativi circoscritti al workspace locale', async t => {
  const api = new FixtureApi(), template = api.state.models[1]!, provider = api.state.providers[1]!, original = api.state.accounts[1]!;
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,isolatedAntigravityText:true};
  api.state.providers.push({...provider,id:'acp',kind:'antigravity',tag:undefined});
  const observed = new Date().toISOString(), expires = new Date(Date.now() + 60000).toISOString();
  for (const [index, profile] of ['observed','manual','unknown','exhausted'].entries()) {
    const account = {...original,id:profile,providerId:'acp',label:'private-profile-'+index,quota:undefined};
    api.state.accounts.push({...account,quota:profile === 'observed' || profile === 'exhausted' ? {source:'provider',observedAt:observed,remainingRequests:profile === 'observed' ? 15 : 0} : undefined});
    for (const model of ['claude-sonnet-4-6','claude-opus-4-6-thinking']) api.state.models.push({...template,id:profile+'-'+model,accountId:profile,providerId:'acp',model,accountRouting:profile === 'manual' ? {revision:1,updatedAt:observed,priority:50,reservePercent:0,estimate:{remainingPercent:50,validUntil:expires}} : undefined});
  }
  const local = api.state.models[0]!;
  api.state.models.push({...local,id:'glm',label:'GLM Flash',model:'glm-5.3-flash'}, {...local,id:'glm-abliterated',label:'GLM Flash Abliterated',model:'glm-5.3-flash-abliterated',mayaAbliteration:{baseModel:'glm-5.3-flash'}});
  const {root,app,click,dom,flush} = await setup(t,api); click('#model-picker');
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!;
  const choices = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.model-option'));
  const native = dialog.querySelectorAll('[data-model-section="service:antigravity"] .model-option');
  assert.match(native[0]!.textContent!, /Opus.*SOTA/);
  assert.match(native[1]!.textContent!, /Sonnet/);
  for (const name of ['Opus','Sonnet']) {
    const hits = choices.filter(row => row.querySelector('strong')!.textContent!.includes(name)); assert.equal(hits.length,1);
    const text = hits[0]!.textContent!;
    assert.match(text,/4 account abilitati/); assert.match(text,/1 con quota verificata/); assert.match(text,/2 con quota ignota/); assert.doesNotMatch(text,/quota dichiarata|private-profile/);
  }
  const search = dialog.querySelector<HTMLInputElement>('input[type=search]')!;
  search.value='local nsfw';search.dispatchEvent(new dom.window.Event('input'));
  assert.equal(dialog.querySelectorAll('.model-option').length,1); assert.equal(dialog.querySelector('.model-option')?.getAttribute('data-route-id'),'glm-abliterated');
  assert.equal(dialog.querySelector('.model-option')?.closest('[data-model-section]')?.querySelector('[data-inference-origin="local"]')?.textContent,'Locale');
  assert.deepEqual(Array.from(dialog.querySelectorAll('.model-choice-tag')).map(el=>el.textContent),['FAST','NSFW']);
  search.value='sonnet';search.dispatchEvent(new dom.window.Event('input'));
  dialog.querySelector<HTMLButtonElement>('.model-option')!.click(); await flush();
  assert.equal(root.querySelector('#model-label')!.textContent,'Claude Sonnet 4.6 (Thinking)');
  click('[data-view="agents"]');
  for (const role of ['primary','coder','reviewer','researcher']) {
    assert.equal([...root.querySelectorAll('#agent-pick-'+role+' option')].filter(option=>option.textContent?.includes('Sonnet')).length,['primary','coder'].includes(role)?1:0);
  }
  api.state.targets[0]!.kind='ssh';await app.refresh();
  click('[data-view="control"]');click('#model-picker');
  assert.equal(root.querySelector<HTMLButtonElement>('[data-route-id="observed-claude-sonnet-4-6"]')?.disabled,true);
});

test('un pin rimane nella conversazione originaria, anche dopo un cambio di conversazione e revoca', async t => {
  const api = new FixtureApi();
  api.state.conversations[0]!.accountSelection='pinned';
  api.state.conversations[0]!.routeId='remote';
  api.state.conversations.push({...api.state.conversations[0]!,id:'other',accountSelection:'same-model',routeId:'qwen',updatedAt:'2020-01-01T00:00:00Z'});
  const {root,click,dom,flush,app}=await setup(t,api,win=>win.history.replaceState(null,'','#view=control&provider=gemrouter-inference&model=gemini-test&route=remote'));
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini.*Lavoro/);
  click('#history .history-item[data-conversation-id="other"]');
  assert.doesNotMatch(dom.window.location.hash,/provider=|route=/);
  assert.match(root.querySelector('#model-label')!.textContent!, /Qwen/);
  assert.doesNotMatch(root.querySelector('#model-label')!.textContent!, /Cluster condiviso/);
  click('#history .history-item[data-conversation-id="c1"]');
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini.*Lavoro/);
  api.state.models=api.state.models.filter(m=>m.id!=='remote');await app.refresh();
  const message=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  message.value='Risolvi questa espressione';message.dispatchEvent(new dom.window.Event('input'));await flush();
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
  assert.match(root.querySelector('#composer-next')!.textContent!, /modello selezionato non è disponibile/);
});

test('il planner riceve modelli logici autorizzati per ruolo e conserva i predefiniti del progetto', async t => {
  const api = new FixtureApi();
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,taskModelPool:true,teamModelGuidance:true};
  const http = api.state.models[1]!, account = api.state.accounts[1]!, provider = api.state.providers[1]!;
  api.state.accounts.push({...account,id:'another'}, {...account,id:'native',providerId:'acp'});
  api.state.providers.push({...provider,id:'acp',tag:undefined,kind:'antigravity'});
  api.state.targets.push({...api.state.targets[0]!,id:'ssh',kind:'ssh'});
  api.state.models.push({...http,id:'duplicate',accountId:'another'},
    {...http,id:'sonnet',providerId:'acp',accountId:'native',model:'claude-sonnet-4-6'},
    {...http,id:'placeholder',providerId:'acp',accountId:'native',model:'current'},
    {...http,id:'text',model:'text-only',capabilities:['chat']},
    {...http,id:'revoked',model:'revoked',accountId:'absent'});
  api.state.projects[0]!.taskModelPool={researcher:['text']};
  const {root,click,buttonText,dom,flush}=await setup(t,api);
  click('[data-view="agents"]');buttonText('Modelli per task').click();
  const pool=root.querySelector<HTMLDetailsElement>('dialog .task-model-pool')!;
  assert(pool.open);assert.equal(dom.window.document.activeElement,pool.querySelector('input:enabled'));
  const coder=pool.querySelector('[data-task-pool-role=coder]')!,researcher=pool.querySelector('[data-task-pool-role=researcher]')!;
  const ids=(el:Element)=>[...el.querySelectorAll('input')].map(i=>i.value).sort();
  assert.deepEqual(ids(coder),['qwen','remote','sonnet']);assert.deepEqual(ids(researcher),['qwen','remote','text']);
  assert.equal(researcher.querySelector<HTMLInputElement>('input[value=text]')!.checked,true);
  const guidance=[...root.querySelectorAll<HTMLLabelElement>('dialog label')].find(label=>label.textContent?.includes('preferenze di lavoro del team'))!.querySelector('input')!;
  assert.equal(guidance.checked,false);
  guidance.click();
  coder.querySelector<HTMLInputElement>('input[value=remote]')!.click();
  buttonText('Salva impostazioni').click();await flush();
  const patch=api.calls.find(c=>c.method==='PATCH'&&c.path==='/api/projects/p1')!;
  assert.deepEqual(patch.body,{taskModelPool:{coder:['remote']},teamModelGuidance:true});assert.equal(api.state.projects[0]!.routes.primary,'qwen');
  click('#project-settings');
  const formPool=root.querySelector<HTMLDetailsElement>('dialog .task-model-pool')!; formPool.open=true;
  assert.ok(formPool.querySelector('[data-task-pool-role=coder] input[value=sonnet]'));
  const target=[...root.querySelectorAll<HTMLSelectElement>('dialog select')].find(s=>s.querySelector('option[value=ssh]'))!;
  target.value='ssh';target.dispatchEvent(new dom.window.Event('change'));
  assert.equal(formPool.querySelector('[data-task-pool-role=coder] input[value=sonnet]'),null);
  assert.equal(formPool.querySelector<HTMLInputElement>('[data-task-pool-role=coder] input[value=remote]')!.checked,true);

  assert.equal(api.calls.some(c=>c.path==='/api/accounts' || c.path.endsWith('/messages')),false);
});

test('la configurazione dei modelli per task riflette permessi, limite per ruolo e supporto del coordinator', async t => {
  const api = new FixtureApi();
  api.state.workbenchFeatures={workspaceGit:true,catalogRefresh:true,taskModelPool:true};
  const route=api.state.models[1]!;
  for(let i=0;i<17;i++)api.state.models.push({...route,id:'pool-'+i,model:'variant-'+i,label:'Variant '+i});
  const {root,click,app,buttonText}=await setup(t,api);
  click('#new-project');
  const pool=root.querySelector<HTMLDetailsElement>('dialog .task-model-pool')!;
  assert.equal(pool.open,false);pool.open=true;
  const boxes=[...pool.querySelectorAll<HTMLInputElement>('[data-task-pool-role=coder] input')];
  const count=pool.querySelector('[data-task-pool-role=coder] legend output')!;
  assert.equal(count.textContent,'0 / 16');
  for(const box of boxes.slice(0,16)) box.click();
  assert.equal(count.textContent,'16 / 16');
  assert.equal(boxes[16]!.disabled,true);boxes[0]!.click();assert.equal(boxes[16]!.disabled,false);
  assert.equal(count.textContent,'15 / 16');
  (root.querySelector('dialog') as HTMLDialogElement).close();api.state.workbenchFeatures.taskModelPool=false;await app.refresh();
  click('[data-view="agents"]');assert.doesNotMatch(root.querySelector('#page-view')!.textContent!,/Modelli per task/);
  api.state.workbenchFeatures.taskModelPool=true;api.state.user.role='viewer';await app.refresh();
  assert.doesNotMatch(root.querySelector('#page-view')!.textContent!,/Modelli per task/);
  assert.ok(buttonText('Guida alla squadra'));
});

test('opening a second client shows the persistent delivery and acknowledges it with the exact digest', async t => {
  const api = new FixtureApi();
  const run = runFixture('succeeded'); api.state.runs=[run];
  api.state.pendingDeliveries=[{runId:run.id,projectId:run.projectId,goal:run.goal,digest:'b'.repeat(64)}];
  const {root, click,flush}=await setup(t,api);
  const row=root.querySelector('[data-delivery-notice]');assert.ok(row);
  click('[data-delivery-notice] button:last-child');await flush();
  const call=api.calls.find(c=>c.path==='/api/me/deliveries/'+run.id+'/read');assert.ok(call);
  assert.deepEqual(call.body,{digest:'b'.repeat(64)});assert.equal(root.querySelector('[data-delivery-notice]'),null);
});

test('delivery opens even if reading confirmation fails and the user can retry', async t => {
  const api = new FixtureApi();
  const run = { ...runFixture('succeeded'), conversationId: 'delivered' };
  api.state.conversations.push({...api.state.conversations[0]!, id: 'delivered', title: 'Risultato verificato'});
  api.state.runs = [run];
  api.state.pendingDeliveries = [{runId:run.id,projectId:run.projectId,goal:run.goal,digest:'b'.repeat(64)}];
  const path = '/api/me/deliveries/' + run.id + '/read';
  api.fault = (method, url) => method === 'POST' && url === path ? new ApiError('offline', 503) : undefined;
  const { root, click, flush, app } = await setup(t, api, undefined, '#view=control&project=p1&conversation=c1');
  click('[data-delivery-notice] button:first-child'); await flush(); await app.refresh();
  assert.equal(root.querySelector('#page-title')!.textContent, 'Risultato verificato');
  assert.match(root.querySelector('#banner')!.textContent!, /Conferma di lettura non riuscita/);
  assert.equal(root.querySelector<HTMLButtonElement>('[data-delivery-notice] button:last-child')!.disabled, false);
  api.fault = undefined;
  click('[data-delivery-notice] button:last-child'); await flush();
  assert.equal(api.calls.filter(call => call.path === path).length, 2);
  assert.equal(root.querySelector('[data-delivery-notice]'), null);
  assert.equal(root.querySelector<HTMLElement>('#banner')!.hidden, true);
});

test('navigating from Home to a chat dismisses delivery notices and failed Chiudi never leaves stale notices stuck', async t => {
  const api = new FixtureApi();
  const run = runFixture('succeeded'); api.state.runs=[run];
  api.state.pendingDeliveries=[{runId:run.id,projectId:run.projectId,goal:run.goal,digest:'b'.repeat(64)}];
  const {root, app, click}=await setup(t,api,undefined,'');
  assert.ok(root.querySelector('[data-delivery-notice]'));
  click('#native-start [data-start-project="p1"]');
  click('#home-history [data-conversation-id="c1"]');
  assert.equal(root.querySelector('[data-delivery-notice]'),null);
  await app.refresh();
  assert.equal(root.querySelector('[data-delivery-notice]'),null);

  const failingApi = new FixtureApi();
  const second = { ...runFixture('succeeded'), id: 'run-stale' }; failingApi.state.runs=[second];
  failingApi.state.pendingDeliveries=[{runId:second.id,projectId:second.projectId,goal:second.goal,digest:'c'.repeat(64)}];
  const originalRequest = failingApi.request.bind(failingApi);
  failingApi.request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    if (path === '/api/me/deliveries/' + second.id + '/read') throw new Error('Consegna non più presente');
    return originalRequest(method, path, body);
  };
  const next = await setup(t, failingApi, undefined, '');
  assert.ok(next.root.querySelector('[data-delivery-notice]'));
  next.click('[data-delivery-notice] button:last-child');
  await next.flush();
  assert.equal(next.root.querySelector('[data-delivery-notice]'),null);
  await next.app.refresh();
  assert.equal(next.root.querySelector('[data-delivery-notice]'),null);
});

test('il composer verifica il revisore della missione prima dell’invio e conserva chat, bozza e alternative autorizzate', async t => {
  const api=new FixtureApi(), cloud=api.state.providers[1]!, http=api.state.models[1]!, account=api.state.accounts[1]!;
  api.state.workbenchFeatures={workspaceGit:true,catalogRefresh:true,isolatedAntigravityText:true};
  api.state.providers.push({...cloud,id:'acp',kind:'antigravity'}, {...cloud,id:'native-codex',kind:'codex'});
  api.state.accounts.push({...account,id:'acp-prof',providerId:'acp'}, {...account,id:'codex-prof',providerId:'native-codex'});
  const native={...http,id:'opus-acp',providerId:'acp',accountId:'acp-prof',model:'claude-opus-4-6-thinking'};
  api.state.models.push(native);
  const project=api.state.projects[0]!;
  project.routes.reviewer=native.id;
  const {root,click,app,dom,flush,buttonText}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!, mode=root.querySelector<HTMLSelectElement>('#mode-select')!;
  const send=root.querySelector<HTMLButtonElement>('#send')!;
  const changeMode=(value:string)=>{mode.value=value;mode.dispatchEvent(new dom.window.Event('change'));};
  input.value='Implementa il parser CSV nel workspace e salva i file.';input.dispatchEvent(new dom.window.Event('input'));
  for(const kind of ['mission','auto']) {
    changeMode(kind);assert.equal(send.disabled,true);
    assert.match(root.querySelector('#composer-next')!.textContent!,/revisore che possa leggere/);
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await flush();
  }
  assert.equal(api.calls.some(c=>c.path.endsWith('/messages')),false);
  buttonText('Imposta il revisore in Agenti').click();
  assert.equal(dom.window.document.activeElement?.id,'agent-pick-reviewer');
  click('[data-view=control]');assert.match(input.value,/parser CSV/);
  changeMode('chat');assert.equal(send.disabled,true);
  const task = input.value;
  input.value = 'Spiegami come funziona il parser CSV.';input.dispatchEvent(new dom.window.Event('input'));
  assert.equal(send.disabled,false);
  input.value = task;input.dispatchEvent(new dom.window.Event('input'));changeMode('mission');
  api.state.models.push({...native,id:'codex-sibling',providerId:'native-codex',accountId:'codex-prof'});
  await app.refresh();assert.equal(send.disabled,true, 'Selecting an ACP deployment never authorizes Codex');
  project.routing={strategy:'auto',fallbackRouteIds:['codex-sibling']};await app.refresh();assert.equal(send.disabled,false);
  api.state.targets[0]!.kind='ssh';await app.refresh();assert.equal(send.disabled,true);
  project.routing={strategy:'auto',fallbackRouteIds:[http.id]};await app.refresh();assert.equal(send.disabled,false);
  project.routing={strategy:'pinned',fallbackRouteIds:[http.id]};await app.refresh();assert.equal(send.disabled,true);
  api.state.models.push({...http,id:'opus-http',model:native.model});
  project.routing={strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[]};await app.refresh();assert.equal(send.disabled,true);
  project.routes.reviewer='opus-http';await app.refresh();assert.equal(send.disabled,false);

});

test('quando il revisore eredita il modello della chat il controllo considera la selezione del turno', async t => {
  const api=new FixtureApi();
  api.state.workbenchFeatures={workspaceGit:true,catalogRefresh:true,isolatedAntigravityText:true};
  api.state.providers[1]!.kind='antigravity';
  delete api.state.projects[0]!.routes.reviewer;
  const {root,click,dom,flush}=await setup(t,api);
  click('#model-picker');click('dialog [data-route-id=remote]');await flush();
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Scrivi il modulo di integrazione nel workspace.';input.dispatchEvent(new dom.window.Event('input'));
  const mode=root.querySelector<HTMLSelectElement>('#mode-select')!;mode.value='mission';mode.dispatchEvent(new dom.window.Event('change'));
  assert.match(root.querySelector('#composer-next')!.textContent!,/revisore/);assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
  click('#model-picker');click('dialog [data-route-id=qwen]');await flush();
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
});

class ProjectTeamFixture extends FixtureApi {
  grants:string[]=[];
  posts:Array<{id:string;authorId:string;authorName:string;text:string;createdAt:string}>=[];
  title='';handoff='';
  snapshots:Array<[string,string,any]>=[];
  delay?:Promise<void>;
  constructor(){
    super();
    this.state.workbenchFeatures={workspaceGit:true,catalogRefresh:true,projectJourney:true,projectDevelopers:true};
    this.state.projects[0]!.workspaceId='area';this.state.projects[0]!.workspace='personal/test/progetto';
    this.state.workspaces=[{id:'area',ownerId:'u1',ownerName:'Renata',kind:'personal',targetId:'coordinator',path:'personal/test',projectIds:['p1']}];
    this.state.projects.push({...this.state.projects[0]!,id:'p2',ownerId:'u2',name:'Second project',workspaceId:'second'});
    this.state.runs=[runFixture()];
  }
  override async request<T>(method:string,path:string,body?:any):Promise<T>{
    if(!/^\/api\/projects\/(p[12]\/(journey|developers)|developer-candidates)/.test(path))return super.request<T>(method,path,body);
    this.snapshots.push([method,path,body]);
    const people=[{id:'u2',name:'Bianca',role:'operator'},{id:'u3',name:'Alex',role:'member'}];
    if(path.endsWith('/developer-candidates'))return {candidates:people} as T;
    if(path.endsWith('/developers')){
      if(method==='PATCH'){this.grants=[...new Set([...this.grants,...(body.add??[])])].filter(id=>!body.remove?.includes(id));}
      return {projectId:'p1',owner:this.state.user,members:people.filter(p=>this.grants.includes(p.id)),candidates:people.filter(p=>!this.grants.includes(p.id)),canManage:true} as T;
    }
    const mine={id:'c1',ownerId:'u1',ownerName:'Renata',title:'Portale distribuito',sharedTitle:this.title,handoff:this.handoff,personal:true,createdAt:now,updatedAt:now,runCount:1};
    const other={id:'coworker',ownerId:'u2',ownerName:'Bianca',personal:false,title:'Handoff Bianca',sharedTitle:'Handoff Bianca',handoff:'Confermare la consegna con il team.',createdAt:now,updatedAt:now,runCount:1};
    const base=path.split('?')[0]!;
    if(base==='/api/projects/p2/journey')return {items:[],nextCursor:null} as T;
    if(base==='/api/projects/p1/journey')return {items:[mine,other],nextCursor:null} as T;
    if(base.endsWith('/notes') && method==='GET')return {items:this.posts,nextCursor:null} as T;
    if(base.endsWith('/notes') && method==='POST'){const post={id:'note'+this.posts.length,authorId:'u1',authorName:'Renata',text:body.text,createdAt:now};this.posts.push(post);return post as T;}
    if(base.endsWith('/share')){this.title=body.title;this.handoff=body.handoff;return {} as T;}
    if(base.endsWith('/continue')){
      const conv={...this.state.conversations[0]!,id:'continuation',title:'Continua il lavoro del team',messages:[],journeySourceThreadId:'coworker'};
      this.state.conversations.push(conv);return {conversation:conv} as T;
    }
    if(base.endsWith('/coworker') && this.delay)await this.delay;
    return {thread:base.endsWith('/coworker')?other:mine,items:[{id:'r1',personal:!base.endsWith('/coworker'),createdAt:now,updatedAt:now,mode:'mission',status:'succeeded',verificationPassed:true,deliveredFiles:2,tasks:[{role:'coder',status:'succeeded'}]}],nextCursor:null} as T;
  }
}

test('il team si gestisce per nome o per tutti, anche da un progetto già avviato',async t=>{
  const api=new ProjectTeamFixture(),{root,click,buttonText,flush}=await setup(t,api);
  const fields = recordDetails(root, root.querySelector('#project-select')!);
  assert.equal(fields.Macchina, 'Coordinator · workspace');
  assert.match(fields.Percorso ?? '',/personal\/test/);
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, true);
  click('#view-back');
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, false);
  click('#add-developer');await flush();
  const dialog=root.querySelector<HTMLDialogElement>('dialog[open]')!;
  assert.match(dialog.textContent!,/Bianca/);
  buttonText('Seleziona tutti',dialog).click();buttonText('Aggiungi al progetto',dialog).click();await flush();
  assert.deepEqual(api.grants,['u2','u3']);
  dialog.querySelector<HTMLButtonElement>('button[aria-label="Rimuovi Bianca"]')!.click();
  assert.deepEqual(api.grants,['u2','u3']);
  buttonText('Conferma rimozione',dialog).click();await flush();assert.deepEqual(api.grants,['u3']);
  dialog.close();
  click('#home-history [data-conversation-id="c1"]');
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden, true);
  click('#chat-options');
  buttonText('Condividi un passaggio', root.querySelector('dialog[open]')!).click();await flush();
  const handoff=root.querySelector('dialog[open]')!;
  assert.ok(handoff.querySelector('textarea'));assert.equal(handoff.querySelector('textarea')!.value,'');
  assert.ok(!api.snapshots.some(([m,path])=>m==='PUT' && path.endsWith('/share')));
});

test('journey mostra il progetto, il dossier del collega e la continuazione personale dal client condiviso',async t=>{
  const api=new ProjectTeamFixture(),{root,click,buttonText,flush,dom,app}=await setup(t,api);
  dom.window.location.hash='view=journey';await flush();assert.match(dom.window.location.hash,/project=p1/);
  assert.match(root.querySelector('.project-journey')!.textContent!,/Portale distribuito.*Handoff Bianca/);
  assert.equal(root.querySelector('.project-journey [data-project-run]'),null);
  click('[data-project-thread="coworker"]');await flush();assert.match(dom.window.location.hash,/project=p1.*thread=coworker/);
  click('[data-project-run="r1"]');assert.match(root.querySelector('.project-journey-detail')!.textContent!,/File consegnati · 2/);
  assert.ok(!api.calls.some(c=>c.path.startsWith('/api/runs/r1/events')));
  const note=root.querySelector<HTMLTextAreaElement>('.project-note-editor textarea')!;note.value='Ho verificato la build.';note.dispatchEvent(new dom.window.Event('input'));
  buttonText('Pubblica nota',root.querySelector('.project-discussion')!).click();await flush();assert.equal(api.posts[0]?.text,note.value);
  assert.match(api.snapshots.find(([m,path])=>m==='POST' && path.endsWith('/notes'))?.[2].clientId,/^[a-f0-9]{32}$/);
  buttonText('Continua nella mia chat').click();await flush();
  assert.match(root.querySelector('#history [aria-current] strong')!.textContent!,/Continua il lavoro del team/);
  assert.ok(!api.calls.some(c=>c.path.endsWith('/messages')));
  assert.equal(root.querySelector('#messages .branch-origin'),null);
  click('.topbar-actions #chat-shared-discussion:not([hidden])');await flush();
  assert.ok(root.querySelector('[data-project-thread="coworker"][aria-current]'));
  click('[data-project-thread="c1"]');await flush();
  assert.deepEqual(Array.from(root.querySelectorAll('.project-thread-actions > button'), button => button.textContent),
    ['Apri la mia chat', 'Collegamento al thread', 'Modifica passaggio condiviso']);
  click('[data-project-run="r1"]');await flush();
  assert.ok(api.calls.some(c=>c.path==='/api/runs/r1/events?after=0'));
  click('#view-back');await flush();assert.ok(root.querySelector('[data-project-thread=c1][aria-current]'));
  click('[data-project-run="r1"]');await flush();
  api.state.runs = [];
  api.fault = (_method, path) => path === '/api/runs/r1' ? new ApiError('Run non disponibile', 404) : undefined;
  await app.refresh();await flush();
  assert.ok(api.calls.some(call => call.path === '/api/runs/r1'));
  assert.ok(root.querySelector('.project-journey [data-project-thread=c1][aria-current]'));
});

for (const native of [false,true]) test((native?'VS Code':'Web')+' opens the source discussion from the chat toolbar and returns to the same server chat',async t=>{
  const api=new ProjectTeamFixture();
  api.native=native;
  api.state.workbenchFeatures!.serverConversations=true;
  api.state.registeredServers=[{id:'dev',label:'Studio',rootPath:'/home/dev',targetId:'coordinator',kind:'local',source:'configured',state:'verified',memberIds:[],version:1,canBrowse:true,canBind:true,canManage:false,diagnostics:[]}];
  const project=api.state.projects[0]!,chat=api.state.conversations[0]!;
  Object.assign(project,{serverConversationHome:true,serverId:'dev',targetId:'coordinator',workspace:'.',
    serverDirectory:{path:'/home/dev',machineIdentity:'machine',directoryIdentity:'base'}});
  Object.assign(chat,{serverId:'dev',journeySourceThreadId:'coworker'});
  const {root,click,flush,app,setLanguage,dom}=await setup(t,api,undefined,'#view=control&server=dev&conversation=c1');
  const source=root.querySelector<HTMLButtonElement>('.topbar-actions #chat-shared-discussion')!;
  assert.equal(source.hidden,false);
  assert.equal(source.title,'Apri discussione condivisa');
  assert.equal(source.getAttribute('aria-label'),source.title);
  assert.ok(source.querySelector('[data-icon="people"]'));
  assert.equal(source.textContent,'');
  assert.equal(root.querySelector('#messages button.branch-origin'),null);
  source.click();await flush();
  assert.equal(source.hidden,true);
  assert.equal(root.querySelector('.project-journey-index'),null);
  assert.equal(root.querySelector('.project-thread-head h3')?.textContent,'Handoff Bianca');
  assert.deepEqual(Array.from(root.querySelectorAll('.project-thread-actions > button'), button => button.textContent),
    ['Continua nella mia chat', 'Collegamento al thread']);
  click('#view-back');await flush();
  assert.ok(dom.window.location.hash.includes('conversation=c1'));
  assert.equal(source.hidden,false);
  setLanguage('en');await flush();
  assert.equal(source.title,'Open shared discussion');
  api.state.workbenchFeatures!.projectJourney=false;
  await app.refresh();
  assert.equal(source.hidden,true);
});

test('dati del thread e bozze personali restano separati al cambio progetto e nei collegamenti negati',async t=>{
  const api=new ProjectTeamFixture();let release!:()=>void;api.delay=new Promise<void>(resolve=>{release=resolve;});
  const {root,click,flush,dom}=await setup(t,api,win=>{win.location.hash='project=p1&view=journey&thread=coworker';});
  await flush();assert.ok(api.snapshots.some(([,p])=>p.includes('/journey/coworker?')));
  click('#project-select'); click('.working-folder-picker [data-start-project="p2"]'); await flush();
  release();await flush();assert.doesNotMatch(root.querySelector('#page-view')!.textContent!,/Handoff Bianca|Confermare la consegna/);
  assert.equal(dom.window.location.hash.includes('coworker'),false);
  dom.window.location.hash='project=forbidden&view=journey&thread=secret';await flush();assert.ok(!api.snapshots.some(([,p])=>p.includes('forbidden')||p.includes('secret')));
  click('[data-view="infrastructure"]');assert.equal(new URLSearchParams(dom.window.location.hash.slice(1)).get('view'),'infrastructure');
});

test('la pubblicazione di un messaggio personale richiede revisione e conferma esplicita',async t=>{
  const api=new ProjectTeamFixture(),{root,click,buttonText,flush,dom}=await setup(t,api);
  click('.message-share');const dialog=root.querySelector('dialog[open]')!,field=dialog.querySelector('textarea')!;
  assert.equal(field.value,'Questo è il contesto da mantenere.');assert.equal(api.posts.length,0);
  assert.equal(dialog.querySelector('.share-note-actions > small')?.textContent, `${field.value.length} / 8000`);
  assert.equal(buttonText('Pubblica nota',dialog).parentElement, dialog.querySelector('.share-note-actions'));
  field.value='Solo questo passaggio.';field.dispatchEvent(new dom.window.Event('input'));buttonText('Pubblica nota',dialog).click();await flush();
  assert.deepEqual(api.posts.map(p=>p.text),['Solo questo passaggio.']);
  assert.match(root.querySelector('.project-discussion')!.textContent!,/Solo questo passaggio/);
});

test('native system appearance follows the editor theme live while an explicit appearance remains authoritative',async t=>{
  const api=new FixtureApi();api.native=true;api.state.user.appearance={theme:'system'};
  const f=await setup(t,api,win=>{win.document.body.classList.add('vscode-dark');win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}}) as unknown as MediaQueryList;});
  assert.equal(f.dom.window.document.documentElement.dataset.theme,'dark','editor dark wins over operating-system light');
  f.dom.window.document.body.className='vscode-light';await f.flush();assert.equal(f.dom.window.document.documentElement.dataset.theme,'light');
  f.click('#appearance-settings');const dialog=f.root.querySelector<HTMLDialogElement>('.appearance-dialog')!;
  dialog.querySelector<HTMLSelectElement>('#appearance-theme')!.value='dark';dialog.querySelector('form')!.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));await f.flush();
  f.dom.window.document.body.dataset.vscodeThemeKind='vscode-high-contrast-light';await f.flush();assert.equal(f.dom.window.document.documentElement.dataset.theme,'dark','explicit user preference still wins');
  assert.deepEqual(api.calls.filter(c=>c.path==='/api/me/appearance').map(c=>c.body),[{theme:'dark'}]);
});

test('balanced team renders inherited model choices and keeps untouched defaults dynamic', async t => {
  const api = new FixtureApi();
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,taskModelPool:true,teamModelGuidance:true};
  const project = api.state.projects[0]!;
  project.routes = {};
  project.teamDefaults = {routes:{primary:'qwen',reviewer:'qwen',coder:'remote',researcher:'qwen'},taskModelPool:{coder:['remote'],researcher:['qwen']}};
  const {root,click,buttonText,flush} = await setup(t,api);
  click('[data-view="agents"]');
  assert.match(root.querySelector('[data-agent-role=primary]')!.textContent!,/Automatico · Bilanciato/);
  assert.equal(root.querySelectorAll('.agent-unassigned').length,0);
  buttonText('Modelli per task').click();
  assert.ok(root.querySelector('dialog .task-model-guidance input:checked'));
  assert.ok(root.querySelector('dialog [data-task-pool-role=coder] input[value=remote]:checked'));
  assert.ok(root.querySelector('dialog [data-task-pool-role=researcher] input[value=qwen]:checked'));
  buttonText('Salva impostazioni').click();await flush();
  assert.equal(api.calls.some(c=>c.method==='PATCH'&&c.path==='/api/projects/p1'),false);
});
