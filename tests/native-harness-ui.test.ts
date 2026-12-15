import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { controlRoomShell } from '../web/ui/shell.ts';
import { mountWorkbench } from '../web/workbench.ts';
import { fixture, FixtureApi, setup as setupControlRoom } from './fixtures/control-room.ts';
import type { ClientApi } from '../web/api.ts';
import type { WorkspaceSelection } from '../web/workbench.ts';
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const editor = { path: '/home/dev/app', machineIdentity: 'machine-sha256:abc' };
const server = { id: 'srv', label: 'Development', targetId: 'coordinator', rootPath: '/home/dev', canBind: true, canBrowse: true };
const servers = { servers: [server], canManage: true, sshSource: 'coordinator' };
const proof = { id: 'proof', absolutePath: editor.path, relativePath: 'app', machineIdentity: editor.machineIdentity, editorMatch: true };
function setup(t: any, response?: (method: string, path: string, body?: any) => any) {
  const dom = new JSDOM('<!doctype html><html lang="it" data-theme="dark"><body><div id="app"></div></body></html>', { url: 'https://gateway.test/control' });
  const root = dom.window.document.querySelector('#app') as HTMLElement; root.innerHTML = controlRoomShell(24000);
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const calls: Array<{ method: string; path: string; body?: any }> = [], navigate: string[] = [];
  const api: ClientApi = { native: true, subscribe: () => () => {}, editorFolder: async () => editor, async request(method, path, body) { calls.push({ method, path, body }); return await (response ? response(method, path, body) : path === '/api/workbench/servers' ? servers : proof); } };
  let refreshed = 0;
  const view = mountWorkbench(root, api, { navigate: v => { navigate.push(v); return true; }, refresh() { refreshed++; } });
  const state = fixture(); view.update(state, state.projects[0], 'control', state.conversations[0]?.id);
  const button = (label: string) => { const node = [...root.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === label); assert.ok(node, label); return node; };
  t.after(() => { view.dispose(); dom.window.close(); });
  return { dom, root, view, api, state, calls, button, navigate, refreshed: () => refreshed };
}

test('Web and VS Code use the same workbench navigation, composer controls and closed panels', async t => {
  const opened: string[] = [];
  const api = Object.assign(new FixtureApi(), { openCockpit: (path: '/' | '/cockpit') => { opened.push(path); } });
  api.native = true;
  const web = await setupControlRoom(t);
  const editor = await setupControlRoom(t, api);
  for (const { root, api } of [web, editor]) {
    assert.ok(root.querySelector('#wb-activitybar'));
    assert.ok(root.querySelector('#wb-document-tabs'));
    assert.deepEqual([...root.querySelectorAll('#wb-menubar > .wb-menu')].map(menu => menu.id), ['wb-profile-menu']);
    for (const id of ['wb-toggle-sidebar', 'wb-toggle-team']) assert.equal(root.querySelector(`#${id}`)?.getAttribute('aria-expanded'), 'false');
    const ids = [...root.querySelectorAll('[id]')].map(node => node.id);
    assert.equal(new Set(ids).size, ids.length, 'Shared handlers retain one DOM target each.');
    assert.equal(api.calls.some(call => call.path.includes('/files') || call.path.includes('/api/workbench/servers')), false);
  }
  for (const selector of ['#wb-menubar .wb-menu', '#wb-activitybar', '#wb-legacy-nav', '.composer-tools']) {
    const controlMarkup = ({ root }: typeof web) => [...root.querySelectorAll(selector)].map(node => node.outerHTML);
    assert.deepEqual(controlMarkup(editor), controlMarkup(web));
  }
  const webDashboard = web.root.querySelector<HTMLAnchorElement>('#wb-menubar a#wb-engine-room')!;
  assert.equal(webDashboard.getAttribute('aria-label'), 'Engine Room');
  assert.equal(webDashboard.getAttribute('href'), '/');
  assert.equal(webDashboard.target, '_blank');
  assert.ok(webDashboard.relList.contains('noopener'));
  const editorDashboard = editor.root.querySelector<HTMLButtonElement>('#wb-menubar button#wb-engine-room')!;
  assert.equal(editorDashboard.getAttribute('aria-label'), 'Engine Room');
  editorDashboard.click();
  assert.deepEqual(opened, ['/']);
  const input = editor.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Bozza da conservare';
  const drawerButton = editor.root.querySelector<HTMLButtonElement>('#wb-toggle-sidebar')!;
  drawerButton.focus(); drawerButton.click();
  const close = editor.root.querySelector<HTMLButtonElement>('#close-navigation')!;
  close.focus();
  await editor.app.refresh();
  assert.equal(editor.dom.window.document.activeElement, close);
  assert.equal(input.value, 'Bozza da conservare');
  const shortcut = new editor.dom.window.KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true });
  input.dispatchEvent(shortcut);
  assert.equal(shortcut.defaultPrevented, false, 'Native VS Code shortcuts belong to the editor.');
});

test('native binding uses trusted editor metadata, verifies before confirmation and checks again before effect', async t => {
  const f = setup(t); await f.view.bindEditor(); f.button('Verifica associazione').click(); await tick();
  assert.equal(f.calls.some(call => call.path.endsWith('/bind')), false);
  assert.deepEqual(f.calls.find(call => call.path.endsWith('/preview'))?.body, { serverId: server.id, path: editor.path, editor });
  assert.equal(f.root.querySelector('[role=tree]'), null);
  f.button('Conferma associazione').click(); await tick();
  assert.deepEqual(f.calls.find(call => call.path.endsWith('/bind'))?.body, { previewId: 'proof' });
  assert.equal(f.refreshed(), 1);
  assert.equal(f.root.querySelector('dialog'), null);
});

test('native binding refuses changed editor folder and mismatched machine without mutation', async t => {
  const f = setup(t); await f.view.bindEditor(); f.button('Verifica associazione').click(); await tick();
  f.api.editorFolder = async () => ({ ...editor, path: '/different' });
  f.button('Conferma associazione').click(); await tick();
  assert.equal(f.calls.some(call => call.path.endsWith('/bind')), false);
  assert.match(f.root.querySelector('dialog')!.textContent!, /cartella dell’editor è cambiata/);
  const other = setup(t, (_method, path) => path === '/api/workbench/servers' ? servers : { ...proof, machineIdentity: 'other' });
  await other.view.bindEditor(); other.button('Verifica associazione').click(); await tick();
  assert.match(other.root.querySelector('dialog')!.textContent!, /non corrisponde/);
  assert.equal(other.calls.some(call => call.path.endsWith('/bind')), false);
});

test('new native project receives only an attested editor folder and retains its provenance for save', async t => {
  const f = setup(t, (_method, path) => path === '/api/workbench/servers' ? servers : { ...editor, relativePath: 'app', path: editor.path });
  let selected: WorkspaceSelection | undefined;
  await f.view.openEditorFolderPicker({ onSelect: value => { selected = value; } });
  f.button('Verifica associazione').click(); await tick();
  assert.equal(selected, undefined);
  assert.deepEqual(f.calls.find(call => call.path.endsWith('/verify'))?.body, { path: editor.path });
  f.button('Usa questa cartella').click(); await tick();
  assert.equal(selected?.path, editor.path); assert.deepEqual(selected?.editor, editor);
  assert.equal(f.calls.some(call => call.path.endsWith('/bind')), false, 'Project save is responsible for its own final preview and binding.');
});

test('revoked editor server cannot propose a workspace and stale identity results are discarded', async t => {
  const f = setup(t, () => ({ ...servers, servers: [{ ...server, canBind: false }] }));
  await f.view.bindEditor(); assert.match(f.root.querySelector('dialog')!.textContent!, /Nessun server è autorizzato/);
  assert.equal(f.calls.some(call => call.method === 'POST'), false);
  let resolve!: (value: any) => void;
  const other = setup(t, () => new Promise(done => { resolve = done; }));
  const pending = other.view.bindEditor(); await tick(); other.view.clear(); resolve(servers); await pending;
  assert.equal(other.root.querySelector('dialog'), null);
  assert.equal(other.root.innerHTML.includes('/home/dev/app'), false);
});

test('native server selection invalidates preview and late responses cannot bind the previous server', async t => {
  let resolve!: (value: any) => void;
  const f = setup(t, (_method, path) => path === '/api/workbench/servers' ? { ...servers, servers: [server, { ...server, id: 'second' }] } : new Promise(done => { resolve = done; }));
  await f.view.bindEditor(); f.button('Verifica associazione').click(); await tick();
  const select = f.root.querySelector<HTMLSelectElement>('dialog select')!; select.value = 'second'; select.dispatchEvent(new f.dom.window.Event('change'));
  resolve(proof); await tick();
  assert.equal([...f.root.querySelectorAll('button')].some(node => node.textContent === 'Conferma associazione'), false);
  assert.equal(f.calls.some(call => call.path.endsWith('/bind')), false);
});


test('native existing-project binding rejects a preview without explicit editor attestation', async t => {
  const { editorMatch: ignored, ...unattested } = proof;
  const f = setup(t, (_method, path) => path === '/api/workbench/servers' ? servers : unattested);
  await f.view.bindEditor(); f.button('Verifica associazione').click(); await tick();
  assert.match(f.root.querySelector('dialog')!.textContent!, /non corrisponde/);
  assert.equal([...f.root.querySelectorAll('button')].some(node => node.textContent === 'Conferma associazione'), false);
  assert.equal(f.calls.some(call => call.path.endsWith('/bind')), false);
});
