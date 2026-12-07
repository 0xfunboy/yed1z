import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { controlRoomShell } from '../web/ui/shell.ts';
import { mountNativeHarness } from '../web/native-harness.ts';
import { fixture } from './fixtures/control-room.ts';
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
  const root = dom.window.document.querySelector('#app') as HTMLElement; root.innerHTML = controlRoomShell(24000, true);
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const calls: Array<{ method: string; path: string; body?: any }> = [], navigate: string[] = [];
  const api: ClientApi = { native: true, subscribe: () => () => {}, editorFolder: async () => editor, async request(method, path, body) { calls.push({ method, path, body }); return await (response ? response(method, path, body) : path === '/api/workbench/servers' ? servers : proof); } };
  let refreshed = 0;
  const view = mountNativeHarness(root, api, { navigate: v => navigate.push(v), configureProject() {}, refresh() { refreshed++; } });
  const state = fixture(); view.update(state, state.projects[0], 'control', state.conversations[0]?.id);
  const button = (label: string) => { const node = [...root.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === label); assert.ok(node, label); return node; };
  t.after(() => { view.dispose(); dom.window.close(); });
  return { dom, root, view, api, state, calls, button, navigate, refreshed: () => refreshed };
}

test('native shell contains the full harness without mounting Web IDE chrome; Web shell remains complete', t => {
  const f = setup(t);
  assert.equal(f.root.querySelectorAll('[id^="wb-"],.wb-sash,.wb-file-editor,.wb-activitybar').length, 0);
  assert.equal(f.root.querySelector('.workbench-shell'), null);
  for (const id of ['project-select', 'history', 'message-input', 'model-picker', 'show-team', 'team-body', 'task-detail', 'open-journey', 'context-info', 'user-action']) assert.ok(f.root.querySelector(`#${id}`), id);
  assert.deepEqual([...f.root.querySelectorAll('[data-view]')].map(node => (node as HTMLElement).dataset.view), ['control', 'agents', 'journey', 'knowledge', 'releases', 'models', 'connections', 'workspace', 'infrastructure', 'manual']);
  assert.ok(f.root.querySelector('.native-project-strip #project-select'));
  assert.equal(f.calls.length, 0, 'Mount and refresh do not list filesystem or servers.');
  const ids = [...f.root.querySelectorAll('[id]')].map(node => node.id); assert.equal(new Set(ids).size, ids.length, 'Shared handlers retain one DOM target each.');
  const web = new JSDOM(controlRoomShell(24000));
  assert.ok(web.window.document.querySelector('#wb-activitybar')); assert.ok(web.window.document.querySelector('#wb-document-tabs'));
  assert.equal(web.window.document.querySelector('.native-toolbar'), null); web.window.close();
});

test('native conversations, keyboard drawer tabs and streaming refresh preserve draft and focus', t => {
  const f = setup(t), input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'unfinished draft';
  f.root.querySelector<HTMLButtonElement>('#native-conversations')!.click();
  assert.equal(f.root.querySelector<HTMLElement>('#native-history')!.hidden, false);
  assert.equal(f.dom.window.document.activeElement?.id, 'history-search');
  const tab = f.root.querySelector<HTMLButtonElement>('#native-tab-conversations')!;
  tab.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(f.dom.window.document.activeElement?.id, 'native-tab-sections');
  assert.equal(f.root.querySelector<HTMLElement>('#native-sections')!.hidden, false);
  assert.equal(f.root.querySelector<HTMLElement>('#native-history')!.hidden, true);
  const action = f.button('Associa cartella dell’editor…'); action.focus();
  f.view.update(structuredClone(f.state), f.state.projects[0], 'control', f.state.conversations[0]!.id);
  assert.equal(f.dom.window.document.activeElement, action); assert.equal(input.value, 'unfinished draft');
  assert.equal(f.root.querySelector('#native-conversation-title')?.textContent, f.state.conversations[0]!.title);
  f.root.querySelector<HTMLButtonElement>('#mobile-menu')!.click();
  assert.equal(tab.getAttribute('aria-selected'), 'true');
  assert.equal(f.root.querySelector<HTMLElement>('#native-history')!.hidden, false);
  assert.equal(f.dom.window.document.activeElement?.id, 'history-search');
  const shortcut = new f.dom.window.KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true });
  input.dispatchEvent(shortcut); assert.equal(shortcut.defaultPrevented, false, 'Native VS Code shortcuts belong to the editor.');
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
  await f.view.openFolderPicker({ onSelect: value => { selected = value; } });
  f.button('Verifica associazione').click(); await tick();
  assert.equal(selected, undefined);
  assert.deepEqual(f.calls.find(call => call.path.endsWith('/verify'))?.body, { path: editor.path });
  f.button('Usa questa cartella').click(); await tick();
  assert.equal(selected?.path, editor.path); assert.deepEqual(selected?.editor, editor);
  assert.equal(f.calls.some(call => call.path.endsWith('/bind')), false, 'Project save is responsible for its own final preview and binding.');
});

test('native viewer or revoked server cannot propose a workspace and stale identity results are discarded', async t => {
  const f = setup(t, () => ({ ...servers, servers: [{ ...server, canBind: false }] }));
  f.state.user.role = 'viewer'; f.view.update(f.state, f.state.projects[0], 'control');
  assert.equal(f.button('Associa cartella dell’editor…').disabled, true);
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
