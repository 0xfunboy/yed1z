import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createTerminalController } from '../web/workbench/terminal-view.ts';
import type { ClientApi, DesktopTerminalRequest, DesktopTerminalTarget } from '../web/api.ts';
import type { WorkbenchServer, WorkbenchTerminalSnapshot } from '../src/workbench-types.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const home = '/home/test';
const server = (id: string): WorkbenchServer => ({
  id, label: id, kind: 'ssh', source: 'configured', state: 'verified', memberIds: [], version: 1,
  canBind: true, canBrowse: true, canManage: false, diagnostics: [], rootPath: home,
});
const snapshot = (id: string, serverId: string, cwd = home): WorkbenchTerminalSnapshot => ({
  id, serverId, serverLabel: serverId, cwd, kind: 'ssh', cols: 100, rows: 30, status: 'running',
  seq: 1, buffer: 'one', createdAt: '', updatedAt: '',
});

test('Windows desktop PTY stays in the workbench, scoped to the chat even when paths coincide', async t => {
  const dom = new JSDOM('<body/>', { pretendToBeVisual:true });
  const doc = dom.window.document;
  const root = 'C:\\Users\\Ada\\Repo';
  let target:DesktopTerminalTarget = { userId:'operator',conversationId:'first',path:root };
  let emit: Parameters<NonNullable<ClientApi['onDesktopTerminal']>>[0] | undefined;
  const requests: DesktopTerminalRequest[] = [];
  const pty = {...snapshot('desktop-1','desktop',root+'\\src\\nested'), kind:'local' as const};
  let external = 0, saved='';
  const api: ClientApi = {
    async saveFile(name,text) { assert.equal(name,'terminal.txt'); saved=text; },
    native:true, subscribe:()=>()=>{},
    async request(){ external++; throw new Error('Unexpected gateway call'); },
    async openDesktopTerminal(){ external++; },
    onDesktopTerminal(handler){ emit=handler; return ()=>{ emit=undefined; }; },
    async desktopPty<T>(to: DesktopTerminalTarget, req: DesktopTerminalRequest) {
      assert.deepEqual(to,target);
      requests.push(req);
      return (req.action==='list' ? {sessions:[]} : pty) as T;
    },
  };
  const controller = createTerminalController({api,doc,t:it=>it,copy:async()=>{},openTerminalView:()=>{},desktopTarget:()=>target});
  t.after(()=>{controller.dispose();dom.window.close();});
  doc.body.append(controller.element);
  const frame = () => new Promise(resolve=>dom.window.requestAnimationFrame(resolve));
  const input = doc.querySelector('textarea')!;
  const screen = () => doc.querySelector('.wb-terminal-screen')!.textContent!.trim();
  const event = (chunk:string) => ({id:0,ownerId:'operator',type:'terminal.output' as const,createdAt:'',
    data:{sessionId:pty.id,seq:2,chunk}});
  controller.syncVisible(true);
  await controller.openSession('desktop',root,undefined,'src/nested');
  await frame();
  assert.equal(requests.find(r=>r.action==='open')?.relativePath,'src/nested');
  assert.equal(screen(),'one');
  emit!({...event(''),type:'terminal.idle'});
  await frame();
  assert.match(doc.querySelector('.wb-terminal-status')!.textContent!,/inattività/);
  const save=[...doc.querySelectorAll('button')].find(item=>item.textContent?.includes('Salva log disponibile'));
  save!.click();
  assert.equal(saved,'one');
  controller.handleEvent(event('gateway'));
  emit!(event(' local'));
  input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'a',bubbles:true}));
  await frame();
  assert.equal(screen(),'one local');
  assert.equal(doc.querySelector('.wb-terminal-status')!.textContent,'');
  assert.deepEqual(requests.find(r=>r.action==='input'),{action:'input',sessionId:pty.id,data:'a'});
  target = {...target,conversationId:'second'};
  controller.syncVisible(true);
  emit!(event('old chat'));
  await frame();
  assert.equal(screen(),'');
  assert.equal(input.disabled,true);
  await controller.openSession('desktop',root,undefined,'src/nested');
  await controller.closeSession(pty.id);
  await frame();
  assert.equal(screen(),'');
  assert.ok(requests.some(r=>r.action==='close'));
  assert.equal(external,0);
});

async function terminal(t: test.TestContext, native = false) {
  const dom = new JSDOM('<body/>', { pretendToBeVisual: true });
  const doc = dom.window.document;
  const first = snapshot('term_a', 'A');
  const list = [first];
  const writes: Array<[string,string]> = [];
  const names = new Map<string,string>();
  const hooks: {
    read?: (item: WorkbenchTerminalSnapshot) => Promise<WorkbenchTerminalSnapshot>;
    input?: (text: string) => Promise<void>;
    close?: () => Promise<void>;
  } = {};
  const api: ClientApi = {
    native,
    subscribe: () => () => {},
    async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path === '/api/workbench/terminals') return structuredClone({ sessions:list }) as T;
      const item = list.find(entry => path.split('/')[4] === entry.id);
      if (!item) throw new Error('Unexpected request ' + method + ' ' + path);
      if (method === 'GET') return (hooks.read ? await hooks.read(item) : {...item}) as T;
      if (path.endsWith('/input')) {
        writes.push([item.id,body.data]);
        await hooks.input?.(body.data);
      } else if (method === 'DELETE') {
        await hooks.close?.();
        list.splice(list.indexOf(item), 1);
      } else if (!path.endsWith('/resize')) throw new Error('Unexpected request ' + method + ' ' + path);
      return {} as T;
    },
  };
  const controller = createTerminalController({ api, doc, t:it=>it, copy:async()=>{}, openTerminalView:()=>{}, serverName:id=>names.get(id) });
  t.after(() => { controller.dispose(); dom.window.close(); });
  doc.body.append(controller.element);
  const input = doc.querySelector('textarea')!;
  const key = (key: string) => input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles:true }));
  const click = (label: string) => doc.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
  const screen = () => doc.querySelector('.wb-terminal-screen')!.textContent!.trim();
  const status = () => doc.querySelector('.wb-terminal-status')!.textContent!;
  const bind = (id: string, path = home, canOpen = true) => controller.syncVisible(true, server(id), canOpen, path);
  const output = (seq: number, chunk: string) => controller.handleEvent({
    id: 0, ownerId:'operator', type:'terminal.output', createdAt:'', data:{sessionId:first.id,seq,chunk},
  });
  const frame = async () => {
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => dom.window.requestAnimationFrame(resolve));
  };
  bind('A');
  await frame();
  assert.equal(screen(), 'one');
  return {controller, first, list, names, writes, hooks, doc, key, click, bind, output, frame, screen, status, input};
}

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} binds terminal input to the selected server and starting folder`, async t => {
  const f = await terminal(t, native);
  f.controller.syncVisible(false, server('A'), true, home);
  f.bind('B'); await f.frame();
  f.key('x');
  assert.equal(f.doc.querySelector('.wb-terminal-badge')!.textContent, 'B');
  assert.equal(f.doc.querySelector('[data-terminal-session="term_a"]'), null);
  f.list.push(snapshot('term_b', 'B'), snapshot('term_child', 'B', home + '/sub'));
  await f.controller.refreshList(); await f.frame();
  f.key('y'); await f.frame();
  f.bind('B', home + '/sibling'); await f.frame();
  await f.controller.selectSession('term_child'); f.key('z'); await f.frame();
  assert.equal(f.input.disabled, true);
  f.bind('B', home + '/sub'); await f.frame();
  f.key('u'); await f.frame();
  f.bind('B', home + '/sub', false); f.key('v'); await f.frame();
  assert.equal(f.screen(), '');
  assert.deepEqual(f.writes, [['term_b','y'],['term_child','u']]);
});

test('failed terminal input drops queued Enter and requires successful explicit reconnect without replay', async t => {
  const f = await terminal(t);
  f.hooks.input = async text => { if (text === 'x') throw new Error('offline'); };
  f.key('x'); f.key('y'); f.key('Enter'); await f.frame();
  assert.deepEqual(f.writes, [['term_a','x']]);
  assert.match(f.status(), /offline/);
  f.bind('A'); await f.frame();
  assert.equal(f.input.disabled, true);
  f.hooks.read = async () => { throw new Error('retry later'); };
  f.click('Riconnetti'); await f.frame(); f.key('Enter'); await f.frame();
  assert.match(f.status(), /retry later/);
  assert.equal(f.input.disabled, true);
  f.hooks.read = undefined;
  f.click('Riconnetti'); await f.frame();
  assert.equal(f.status(), '');
  f.key('n'); await f.frame();
  assert.deepEqual(f.writes, [['term_a','x'],['term_a','n']]);
});

test('an output gap recovers the full snapshot, ignores duplicates and reconnect rebuilds the same sequence', async t => {
  const f = await terminal(t);
  Object.assign(f.first, {seq:3,buffer:'onetwothree'});
  f.output(3, 'three'); await f.frame();
  assert.equal(f.screen(), 'onetwothree');
  f.output(2, 'two'); f.output(3, 'three'); await f.frame();
  assert.equal(f.screen(), 'onetwothree');
  f.click('Pulisci'); await f.frame(); assert.equal(f.screen(), '');
  f.click('Riconnetti'); await f.frame();
  assert.equal(f.screen(), 'onetwothree');
});

test('the terminal sidebar offers one open action before the first session and controls once a session exists', async t => {
  const f = await terminal(t);
  const panel = f.doc.createElement('section');
  f.doc.body.append(panel);
  f.bind('B');
  f.controller.renderSidebar(panel, server('B'), true, home);
  await f.frame();
  assert.equal(panel.querySelector('code')?.textContent, home);
  assert.deepEqual([...panel.querySelectorAll('button')].map(button => button.getAttribute('aria-label')), ['Apri terminale']);
  assert.equal(panel.querySelector('.wb-help'),null);
  f.bind('A');
  f.controller.renderSidebar(panel, server('A'), true, home);
  await f.frame();
  assert.ok(panel.querySelector('[aria-label="Nuovo terminale"]'));
  assert.ok(panel.querySelector('[aria-label="Aggiorna sessioni"]'));
  assert.ok(panel.querySelector('.wb-terminal-sidebar-row [aria-current="true"]'));
  assert.equal(panel.querySelector('[aria-label="Apri terminale"]'),null);
});

test('the toolbar can switch sessions without the sidebar and keeps current server names and shortcut focus', async t => {
  const f = await terminal(t);
  const other = snapshot('term_b','A',home + '/second');
  f.list.push(other);
  f.names.set('A','Server-Dev-RPC');
  await f.controller.refreshList(); await f.frame();
  const header = f.doc.querySelector('.wb-terminal-header')!;
  assert.equal(header.querySelector('.wb-terminal-badge')?.textContent,'Server-Dev-RPC');
  assert.equal(header.querySelector('[role="tablist"]'),null);
  const sessions = header.querySelector<HTMLDetailsElement>('.wb-terminal-sessions')!;
  const trigger = sessions.querySelector('summary')!;
  trigger.click();
  assert.equal(sessions.open,true);
  const select = sessions.querySelector<HTMLButtonElement>('[data-terminal-session="term_b"]')!;
  assert.match(select.title,/^Server-Dev-RPC · .*\/second$/);
  select.click();
  await f.frame();
  assert.equal(sessions.open,false);
  assert.equal(header.querySelector('.wb-terminal-cwd')?.textContent, other.cwd);
  assert.equal(f.doc.activeElement,f.input);

  const shortcuts = header.querySelector<HTMLDetailsElement>('.wb-terminal-keys')!;
  const keyTrigger = shortcuts.querySelector('summary')!;
  keyTrigger.click();
  shortcuts.querySelector<HTMLButtonElement>('[aria-label="Freccia su"]')!.click();
  await f.frame();
  assert.equal(shortcuts.open,false);
  assert.deepEqual(f.writes,[['term_b','\x1b[A']]);
  assert.equal(f.doc.activeElement,f.input);

  keyTrigger.click();
  const arrow = shortcuts.querySelector<HTMLButtonElement>('[aria-label="Freccia su"]')!;
  arrow.focus();
  arrow.dispatchEvent(new f.doc.defaultView!.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(shortcuts.open,false);
  assert.equal(f.doc.activeElement,keyTrigger);
});

test('a late response cannot reattach a session after a server switch or replace Explorer', async t => {
  const f = await terminal(t);
  const panel = f.doc.createElement('section'); f.doc.body.append(panel);
  f.controller.renderSidebar(panel, server('A'), true, home);
  const pending = Promise.withResolvers<WorkbenchTerminalSnapshot>();
  f.hooks.read = () => pending.promise;
  const select = f.controller.selectSession('term_a');
  f.bind('B');
  panel.textContent = 'Explorer';
  pending.resolve(f.first); await select; await f.frame();
  assert.equal(f.screen(), '');
  assert.equal(panel.textContent, 'Explorer');
  assert.equal(f.doc.querySelector('.wb-terminal-badge')!.textContent, 'B');
  f.key('x'); await f.frame(); assert.deepEqual(f.writes, []);
});

test('output arriving during a gap repair is appended once and never discarded when the HTTP response is older', async t => {
  const f = await terminal(t);
  const pending = Promise.withResolvers<WorkbenchTerminalSnapshot>();
  f.hooks.read = () => pending.promise;
  f.output(3, 'three');
  f.output(4, 'four'); f.output(4, 'four'); f.output(5, 'five');
  await f.frame();
  assert.equal(f.input.disabled, true);
  pending.resolve({...f.first, seq:4, buffer:'onetwothreefour'});
  await f.frame();
  assert.equal(f.screen(), 'onetwothreefourfive');
  assert.equal(f.input.disabled, false);
  f.output(6, 'six'); await f.frame();
  assert.equal(f.screen(), 'onetwothreefourfivesix');
});

test('failed close keeps the affected tab visible and prevents writing into an uncertain session', async t => {
  const f = await terminal(t);
  f.hooks.close = async () => { throw new Error('offline'); };
  await f.controller.closeSession('term_a'); await f.frame();
  assert.match(f.status(), /Chiusura non confermata/);
  assert.ok(f.doc.querySelector('[data-terminal-session="term_a"]'));
  assert.equal(f.input.disabled, true);
  f.hooks.close = undefined;
  await f.controller.closeSession('term_a'); await f.frame();
  assert.equal(f.doc.querySelector('[data-terminal-session="term_a"]'), null);
});
