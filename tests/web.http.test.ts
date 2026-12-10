import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { mountApp } from '../web/app.ts';
import { createBrowserApi } from '../web/api.ts';
import type { Bootstrap, Project, Conversation, ModelRoute, Account, Provider } from '../src/contracts.ts';
import { recordDetails } from './fixtures/control-room.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
async function eventually(predicate: () => boolean, description: string): Promise<void> {
  const until = Date.now() + 7000;
  while (!predicate()) { if (Date.now() > until) throw new Error(description); await new Promise(resolve => setTimeout(resolve, 15)); }
}

/** JSDOM supplies DOM; requests, cookies and SSE reach the real server on loopback. */
async function realUi(t: test.TestContext, role: 'admin' | 'member' = 'member', reply = 'Risposta dalla fixture HTTP') {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yed1z-web-http-'));
  const config = defaultConfig(); config.port = 0; config.telemetryIntervalMs = 300000;
  config.providers = [{ id: 'fixture', label: 'Inference fixture', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', nodeIds: [], resourceGroupIds: [], enabled: true, models: [{ model: 'fixture-chat', label: 'Fixture chat', capabilities: ['chat'] }] }];
  const app = new Application({ directory, config, complete: async request => { request.onText(reply); return { text: reply, toolCalls: [], usage: { inputTokens: 5, outputTokens: 4 }, metrics: { totalMs: 12, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } }, quota: { state: 'unknown', source: 'unknown', observedAt: new Date().toISOString() } }; } });
  const administrator = app.store.createUser('Operatore', 'admin'); app.catalog.seed(administrator.user);
  const identity = role === 'admin' ? administrator : app.store.createUser('Utente web', 'member');
  const port = await app.listen(); const origin = `http://127.0.0.1:${port}`;
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: origin, pretendToBeVisual: true });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  let cookie = '';
  const requests: Array<{ method: string; path: string; status: number; body?: any }> = [];
  dom.window.fetch = async (relative: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers); if (cookie) headers.set('Cookie', cookie); if (options.method && options.method !== 'GET') headers.set('Origin', origin);
    const response = await fetch(origin + relative, { ...options, headers }); const session = response.headers.get('set-cookie'); if (session) cookie = session.split(';')[0]!;
    requests.push({ method: options.method ?? 'GET', path: relative, status: response.status, body: options.body ? JSON.parse(String(options.body)) : undefined }); return response;
  };
  dom.window.EventSource = class {
    onopen?: () => void; onerror?: () => void; onmessage?: (event: { data: string }) => void;
    controller = new AbortController();
    constructor(relative: string) { void this.read(relative); }
    async read(relative: string) {
      try { const response = await fetch(origin + relative, { headers: { Cookie: cookie }, signal: this.controller.signal }); if (!response.ok || !response.body) throw new Error('SSE failed'); this.onopen?.(); const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; for (;;) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); let end; while ((end = buffer.indexOf('\n\n')) !== -1) { const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2); const data = frame.split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n'); if (data) this.onmessage?.({ data }); } } }
      catch { if (!this.controller.signal.aborted) this.onerror?.(); }
    }
    close() { this.controller.abort(); }
  };
  const root = dom.window.document.getElementById('root')!; const client = mountApp(root, createBrowserApi(dom.window as unknown as Window)); await client.ready;
  t.after(async () => { client.dispose(); dom.window.close(); await app.close(); await rm(directory, { recursive: true, force: true }); });
  const button = (text: string, parent: ParentNode = root) => { const result = Array.from(parent.querySelectorAll('button')).find(element => element.textContent?.trim() === text) as HTMLButtonElement | undefined; assert.ok(result, text); return result; };
  const submit = (form: HTMLFormElement) => form.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  assert.ok(root.querySelector('.login-dialog[open]'));
  assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.inert, true);
  const login = root.querySelector<HTMLInputElement>('dialog input[type="password"]')!; assert.ok(login); login.value = identity.token; submit(root.querySelector('dialog form')!); await eventually(() => !root.querySelector('dialog'), 'Login UI failed'); await client.ready;
  return { app, root, dom, client, button, submit, identity, requests, origin };
}

test('personal views belong to the authenticated actor and reflect folder access changes', async t => {
  const f = await realUi(t);
  const peer = f.app.store.createUser('Cooper', 'operator');
  const request = (token: string, method: string, endpoint: string, data?: object) => fetch(f.origin + endpoint, {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
  });
  const response = await request(peer.token, 'POST', '/api/projects', { name: 'Shared folder' });
  assert.equal(response.status, 201);
  const folder = await response.json() as Project;
  const endpoint = '/api/me/views';
  const input = { name: 'Cooper', projectIds: [folder.id] };
  assert.equal((await request(f.identity.token, 'POST', endpoint, input)).status, 404);
  f.app.store.put('project', { ...folder, memberIds: [f.identity.user.id] });
  const saved = await request(f.identity.token, 'POST', endpoint, input);
  assert.equal(saved.status, 200);
  const view = await saved.json();
  assert.equal(view.name, input.name);
  assert.deepEqual(await (await request(peer.token, 'GET', endpoint)).json(), []);
  assert.equal((await request(peer.token, 'POST', endpoint, { ...input, id: view.id })).status, 404);
  assert.equal((await request(peer.token, 'DELETE', endpoint + '/' + view.id)).status, 404);
  f.app.store.put('project', folder);
  const listed = await request(f.identity.token, 'GET', endpoint);
  assert.equal(listed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await listed.json(), [{ id: view.id, name: input.name, projectIds: [] }]);
  assert.equal((await request(f.identity.token, 'DELETE', endpoint + '/' + view.id)).status, 200);
});

test('unbound team and legacy folders attribute their creator to anyone granted access', async t => {
  const f = await realUi(t);
  const creator = f.app.store.createUser('Cooper', 'operator');
  const viewer = f.app.store.createUser('Controllo', 'viewer');
  const outsider = f.app.store.createUser('Altra squadra', 'member');
  f.app.config.workspaceTeamUserIds = [creator.user.id, f.identity.user.id, viewer.user.id];
  const headers = { Authorization: 'Bearer ' + creator.token, 'Content-Type': 'application/json' };
  const response = await fetch(f.origin + '/api/projects', { method:'POST', headers,
    body:JSON.stringify({name:'Cartella senza percorso', visibility:'team'}) });
  assert.equal(response.status, 201);
  const team = await response.json() as Project;
  assert.equal(team.targetId, undefined);
  const { visibility: _visibility, ...withoutVisibility } = team;
  const legacy = f.app.store.put<Project>('project', { ...withoutVisibility, id:'legacy-shared-creator', name:'Cartella importata' });
  for (const token of [f.identity.token, viewer.token, outsider.token]) {
    const bootstrap = await fetch(f.origin + '/api/bootstrap?threads=index', { headers:{ Authorization:'Bearer ' + token } });
    assert.equal(bootstrap.status, 200);
    const state = await bootstrap.json() as Bootstrap;
    const workspace = state.workspaces?.find(item => item.ownerId === creator.user.id);
    if (token === outsider.token) assert.equal(workspace, undefined);
    else {
      assert.equal(workspace?.ownerName, creator.user.name);
      assert.deepEqual(new Set(workspace?.projectIds), new Set([team.id, legacy.id]));
    }
  }
  await f.client.refresh();
  for (const id of [team.id, legacy.id]) {
    const row = f.root.querySelector(`#native-start [data-start-project="${id}"]`)!;
    assert.doesNotMatch(row.textContent ?? '', /Cooper/);
    assert.equal(recordDetails(f.root, row).Creatore, creator.user.name);
  }
  f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${team.id}"]`)!.click();
  const fields = recordDetails(f.root, f.root.querySelector('.control-home-location')!);
  assert.equal(fields.Creatore, creator.user.name);
  assert.equal(fields.Visibilità, 'Team');
  assert.equal(recordDetails(f.root, f.root.querySelector('#project-select')!).Creatore, creator.user.name);
});

test('web reale: login cookie, progetto member, memoria e conversazione attraversano API/SSE/SQLite', async t => {
  const original = 'Risposta dalla fixture HTTP' + ' inizio'.repeat(100) + 'MIDDLE-ONLY' + ' fine'.repeat(100);
  const f = await realUi(t, 'member', original);
  f.root.querySelector<HTMLButtonElement>('#new-project')!.click();
  const projectDialog = f.root.querySelector('dialog')!; projectDialog.querySelector<HTMLInputElement>('input[type="text"]')!.value = 'Progetto dall’interfaccia'; f.submit(projectDialog.querySelector('form')!);
  await eventually(() => !f.root.querySelector('dialog'), 'Project creation UI failed');
  const project = f.app.store.all<Project>('project')[0]!; assert.equal(project.ownerId, f.identity.user.id); assert.equal(project.targetId, undefined);
  const projectRequest = f.requests.find(item => item.path === '/api/projects')!; assert.equal(projectRequest.status, 201); assert.equal('workspace' in projectRequest.body, false);
  f.root.querySelector<HTMLButtonElement>('[data-view="knowledge"]')!.click(); f.button('Aggiungi conoscenza').click();
  const memoryDialog = f.root.querySelector('dialog')!; memoryDialog.querySelector<HTMLInputElement>('input[type="text"]')!.value = 'Metodo corretto'; memoryDialog.querySelector<HTMLTextAreaElement>('textarea')!.value = 'Prima il test, poi la modifica.'; f.submit(memoryDialog.querySelector('form')!);
  await eventually(() => !f.root.querySelector('dialog'), 'Memory creation failed'); await f.client.refresh();
  f.button('Approva per il contesto').click(); await eventually(() => f.app.store.all<{ status: string }>('memory')[0]?.status === 'approved', 'Memory approval failed');
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="conversations"]')!.click();
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value = 'Ciao, applica il nostro metodo.'; input.dispatchEvent(new f.dom.window.Event('input')); f.submit(f.root.querySelector('#composer')!);
  await eventually(() => f.app.store.all<Conversation>('conversation')[0]?.messages.some(message => message.role === 'assistant' && message.status === 'complete') === true, 'Chat completion failed');
  await f.client.refresh(); assert.match(f.root.querySelector('#messages')!.textContent!, /Risposta dalla fixture HTTP/);
  f.root.querySelector<HTMLButtonElement>('#composer-context')!.click();
  assert.match(f.root.querySelector('dialog')!.textContent!, /Metodo corretto/);
  const request = f.requests.find(item => item.path.endsWith('/messages'))!; assert.equal(request.status, 202); assert.equal(request.body.mode, 'chat');
  assert.equal(f.root.querySelector<HTMLSelectElement>('#mode-select')!.value, 'chat'); assert.equal(f.root.querySelector('#mission-settings'), null);
  f.root.querySelector<HTMLDialogElement>('dialog')!.close();
  const meter = f.root.querySelector<HTMLButtonElement>('#composer-context')!;
  assert.match(meter.textContent!, /(?:≈\d+|<1)%/);
  meter.click();
  f.button('Compatta contesto').click();
  await eventually(() => f.root.querySelector('dialog [role="status"]')?.textContent?.includes('Risposte compattate: 1') === true, 'Compaction feedback absent');
  assert(f.requests.some(item => item.method === 'POST' && item.path.endsWith('/compact') && item.status === 200));
  f.root.querySelector<HTMLDialogElement>('dialog')!.close();
  input.value = 'Riprendi il lavoro sul primo messaggio.';
  input.dispatchEvent(new f.dom.window.Event('input')); f.submit(f.root.querySelector('#composer')!);
  await eventually(() => f.app.store.all<Conversation>('conversation')[0]?.messages.filter(message => message.role === 'assistant' && message.status === 'complete').length === 2, 'Follow-up never finished');
  const chat = f.app.store.all<Conversation>('conversation')[0]!;
  assert.equal(chat.messages[1]?.text, original);
  const manifest = f.app.store.contextManifests(f.identity.user, chat.messages.at(-1)!.runId!, { includeMessages:true })[0]!;
  const replyExcerpt = manifest.assembledMessages?.find(message => message.role === 'assistant');
  assert(replyExcerpt?.content.includes('middle of reply omitted') && !replyExcerpt.content.includes('MIDDLE-ONLY'));
  assert.equal(manifest.report.sources.find(source => source.id === chat.messages[1]!.id)?.representation, 'checkpoint');
  assert.ok(f.requests.every(item => item.status < 400 || item.path === '/api/bootstrap'));
});

test('Home renames only the chosen project and honors project ownership across refreshes', async t => {
  const f = await realUi(t);
  const teammate = f.app.store.createUser('Collega', 'member');
  const create = async (token: string, name: string, memberId: string): Promise<Project> => {
    const response = await fetch(f.origin + '/api/projects', { method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ name, description: 'Brief condiviso', memberIds: [memberId] }) });
    assert.equal(response.status, 201);
    return await response.json() as Project;
  };
  const own = await create(f.identity.token, 'Primo progetto', teammate.user.id);
  const shared = await create(teammate.token, 'Progetto del collega', f.identity.user.id);
  await f.client.refresh();
  f.root.querySelector<HTMLButtonElement>('#open-home')!.click();
  assert.equal(f.root.querySelector('#native-start [data-rename-project]'), null);
  f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${shared.id}"]`)!.click();
  assert.equal(f.root.querySelector<HTMLElement>('#folder-management')!.hidden, true);
  f.root.querySelector<HTMLButtonElement>('#open-home')!.click();
  f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${own.id}"]`)!.click();
  const rename = f.root.querySelector<HTMLButtonElement>('#folder-rename')!;
  f.root.querySelector<HTMLElement>('#folder-options-trigger')!.click();
  rename.click();
  const form = f.root.querySelector<HTMLFormElement>('.project-rename-dialog form')!;
  const name = form.elements.namedItem('name') as HTMLInputElement;
  const save = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  assert.equal(f.dom.window.document.activeElement, name);
  assert.equal(name.value, 'Primo progetto'); assert.equal(save.disabled, true);
  name.value = '   '; name.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(save.disabled, true);
  name.value = '  Atlante  '; name.dispatchEvent(new f.dom.window.Event('input')); f.submit(form);
  await eventually(() => f.root.querySelector('.control-home-project-name')?.textContent === 'Atlante', 'Renamed folder did not appear in the selection');
  assert.equal(f.root.querySelector<HTMLButtonElement>('#project-select')!.dataset.projectId, own.id);
  const request = f.requests.find(call => call.method === 'PATCH' && call.path === '/api/projects/' + own.id)!;
  assert.equal(request.status, 200); assert.deepEqual(request.body, { name: 'Atlante' });
  const saved = f.app.store.require<Project>('project', own.id);
  assert.deepEqual({ ...saved, name: own.name, updatedAt: own.updatedAt }, own);
  assert.equal(f.app.bootstrap(teammate.user).projects.find(item => item.id === own.id)?.name, 'Atlante');

  f.root.querySelector<HTMLButtonElement>('#app-settings')!.click();
  const language = f.root.querySelector<HTMLSelectElement>('#settings-language')!;
  language.value = 'en'; language.dispatchEvent(new f.dom.window.Event('change'));
  f.root.querySelector<HTMLButtonElement>('#view-back')!.click();
  const folderRename = f.root.querySelector<HTMLButtonElement>('#folder-rename')!;
  assert.equal(folderRename.textContent, 'Rename in YED1Z');
  folderRename.click(); f.button('Cancel', f.root.querySelector('dialog')!).click();
  assert.equal(f.root.querySelector('.control-home-project-name')!.textContent, 'Atlante');
  f.root.querySelector<HTMLButtonElement>('#open-home')!.click();
  f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${shared.id}"]`)!.click();
  assert.equal(f.root.querySelector<HTMLElement>('#folder-management')!.hidden, true);
  const denied = await f.dom.window.fetch('/api/projects/' + shared.id, { method: 'PATCH',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Tentativo' }) });
  assert.equal(denied.status, 403);
  assert.equal(f.app.store.require<Project>('project', shared.id).name, shared.name);
});

test('Home confirms project deletion by name and keeps an active project available after a declined request', async t => {
  const f = await realUi(t);
  const created = await f.dom.window.fetch('/api/projects', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({name:'Test Cooper'}) });
  const project = await created.json() as Project;
  await f.client.refresh();
  f.root.querySelector<HTMLButtonElement>('#open-home')!.click();
  const select = () => f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${project.id}"]`);
  assert.equal(f.root.querySelector('#native-start [data-delete-project]'), null);
  select()!.click();
  const remove = () => f.root.querySelector<HTMLButtonElement>('#folder-delete')!;
  const dialog = () => f.root.querySelector<HTMLDialogElement>('.project-delete-dialog[open]')!;
  remove().click();
  assert.equal(dialog().getAttribute('aria-label'),'Rimuovere “Test Cooper” da YED1Z?');
  assert.match(dialog().textContent ?? '', /I file e il repository Git restano nella loro posizione/);
  assert.equal(f.dom.window.document.activeElement, f.button('Annulla', dialog()));
  f.button('Annulla', dialog()).click();
  assert.equal(f.requests.filter(item=>item.method==='DELETE').length,0);
  f.root.querySelector<HTMLButtonElement>('#app-settings')!.click();
  const language = f.root.querySelector<HTMLSelectElement>('#settings-language')!;
  language.value = 'en'; language.dispatchEvent(new f.dom.window.Event('change'));
  f.root.querySelector<HTMLButtonElement>('#view-back')!.click();
  const receipt = {id:'file-busy',ownerId:f.identity.user.id,projectId:project.id,status:'uncertain'};
  f.app.store.put('file-operation',receipt);
  f.root.querySelector<HTMLButtonElement>('#folder-delete')!.click();
  assert.equal(dialog().getAttribute('aria-label'),'Remove “Test Cooper” from YED1Z?');
  f.button('Remove from YED1Z',dialog()).click();
  await eventually(()=>!!dialog()?.querySelector('[role="alert"]')?.textContent,'Busy project error missing');
  assert.ok(f.app.store.get('project',project.id));
  f.app.store.put('file-operation',{...receipt,status:'reconciled'});
  f.button('Remove from YED1Z',dialog()).click();
  await eventually(()=>!dialog() && !!f.root.querySelector('#native-start [data-create-on-server], #home-new-project') && !select(),'Home did not reflect removal');
  assert.deepEqual(f.requests.filter(item=>item.method==='DELETE').map(item=>item.status),[409,200]);
  await f.client.refresh(); assert.equal(select(),null);
});

test('web reale: preset GemRouter crea provider/account e scopre modelli tramite un vero upstream HTTP', async t => {
  let authorization: string | undefined;
  const upstream = createServer((req, res) => { authorization = req.headers.authorization; assert.equal(req.url, '/v1/models'); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'gemini-fixture', name: 'Gemini fixture', capabilities: ['chat', 'tools'] }] })); });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise<void>(resolve => upstream.close(() => resolve())));
  const address = upstream.address(); assert.ok(address && typeof address !== 'string');
  const f = await realUi(t, 'admin');
  f.root.querySelector<HTMLButtonElement>('#app-settings')!.click();
  f.root.querySelector<HTMLButtonElement>('[data-view="connections"]')!.click(); f.button('Collega un account').click();
  const dialog = f.root.querySelector('dialog')!; const service = dialog.querySelector<HTMLSelectElement>('select')!; service.value = 'gemrouter'; service.dispatchEvent(new f.dom.window.Event('change'));
  dialog.querySelector<HTMLInputElement>('input[type="url"]')!.value = `http://127.0.0.1:${address.port}/v1`;
  const label = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="text"]')).find(item => item.placeholder.startsWith('Personale'))!; label.value = 'Account fixture';
  dialog.querySelector<HTMLInputElement>('input[type="password"]')!.value = 'fixture-upstream-key'; f.submit(dialog.querySelector('form')!);
  await eventually(() => !!f.root.querySelector('[data-connected-model]'), 'Provider form failed: ' + f.root.querySelector('.form-error')?.textContent);
  f.button('Fatto, torna al progetto').click(); await eventually(() => !f.root.querySelector('dialog'), 'Provider setup completion failed');
  assert.equal(authorization, 'Bearer fixture-upstream-key'); const provider = f.app.store.all<Provider>('provider').find(item => item.tag === 'gemrouter')!; assert.ok(provider);
  const account = f.app.store.all<Account>('account').find(item => item.providerId === provider.id)!; assert.equal(account.label, 'Account fixture'); assert.equal(account.hasSecret, true);
  const model = f.app.store.all<ModelRoute>('model').find(item => item.providerId === provider.id)!; assert.equal(model.model, 'gemini-fixture'); assert.equal(model.capabilities.includes('tools'), true);
  await f.client.refresh(); assert.doesNotMatch(JSON.stringify(f.app.bootstrap(f.identity.user)), /fixture-upstream-key/); assert.doesNotMatch(f.root.textContent!, /fixture-upstream-key/);
  f.button(model.label).click(); const modelDialog = f.root.querySelector('dialog')!; const embedding = modelDialog.querySelector<HTMLInputElement>('input[value="embedding"]') ?? Array.from(modelDialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(item => item.value === 'embedding')!; embedding.checked = true; f.submit(modelDialog.querySelector('form')!);
  await eventually(() => !f.root.querySelector('dialog'), 'Capability update failed'); assert.ok(f.app.store.require<ModelRoute>('model', model.id).capabilities.includes('embedding'));
});

test('closing the panel while bootstrap is pending ignores a late network error', async t => {
  const dom = new JSDOM('<html><body><main></main></body></html>', { url:'http://localhost', pretendToBeVisual:true });
  t.after(() => dom.window.close());
  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  dom.window.fetch = () => { started.resolve(); return pending.promise; };
  const root = dom.window.document.querySelector('main')!;
  const client = mountApp(root, createBrowserApi(dom.window));
  await started.promise;
  client.dispose();
  pending.reject(new TypeError('Network connection closed'));
  await assert.doesNotReject(client.ready);
  assert.equal(root.childElementCount, 0);
});
