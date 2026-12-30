import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { mountApp } from '../web/app.ts';
import { createBrowserApi } from '../web/api.ts';
import type { Bootstrap, Project, Conversation, ModelRoute, Account, Provider, User } from '../src/contracts.ts';
import { recordDetails } from './fixtures/control-room.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
async function eventually(predicate: () => boolean, description: string): Promise<void> {
  const until = Date.now() + 7000;
  while (!predicate()) { if (Date.now() > until) throw new Error(description); await new Promise(resolve => setTimeout(resolve, 15)); }
}

/** JSDOM supplies DOM; requests, cookies and SSE reach the real server on loopback. */
async function realUi(t: test.TestContext, role: 'admin' | 'member' = 'member', reply = 'Risposta dalla fixture HTTP',
  catalog: 'current' | 'legacy-projects' = 'current', vision=false) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yed1z-web-http-'));
  const config = defaultConfig(); config.port = 0; config.telemetryIntervalMs = 300000;
  if (catalog === 'current') config.targets.push({id:'local',kind:'local',nodeId:'strix01',workspaceRoot:await mkdtemp(path.join(directory,'work-')),commands:[]});
  config.providers = [{ id: 'fixture', label: 'Inference fixture', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', nodeIds: [], resourceGroupIds: [], enabled: true, models: [{ model: 'fixture-chat', label: 'Fixture chat', capabilities: vision ? ['chat','vision'] : ['chat'] }] }];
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
    requests.push({ method: options.method ?? 'GET', path: relative, status: response.status, body: options.body ? JSON.parse(String(options.body)) : undefined });
    if (catalog === 'legacy-projects' && relative.startsWith('/api/bootstrap') && response.ok) {
      const state = await response.json() as Bootstrap;
      if (state.workbenchFeatures) delete state.workbenchFeatures.serverConversations;
      return Response.json(state);
    }
    return response;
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

test('activity rail follows the selected server and conversation through Explorer, Git, terminal and back',async t=>{
  const f = await realUi(t,'admin');
  const activate = (activity:string,view:string,selector:string) => {
    f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="'+activity+'"]')!.click();
    assert.equal(f.root.querySelector('#wb-activitybar [aria-pressed=true]')?.getAttribute('data-activity'),activity);
    assert.ok(f.root.querySelector(selector),selector);
    assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,view!=='control');
    const hash = new URLSearchParams(f.dom.window.location.hash.slice(1));
    assert.equal(hash.get('server'),'configured:local');
    assert.equal(hash.get('view'),view);
    assert.equal(hash.get('conversation'),chat);
  };
  let chat:string|null = null;
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  activate('explorer','explorer','#page-view .wb-folder-view');
  activate('git','workspace','#page-view .workspace-git[data-git-home]');
  activate('conversations','home','#home-new-conversation');
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(()=>f.dom.window.location.hash.includes('conversation='),'Server conversation did not open');
  chat = new URLSearchParams(f.dom.window.location.hash.slice(1)).get('conversation');
  const draft = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value = 'Bozza da conservare';
  draft.dispatchEvent(new f.dom.window.Event('input'));
  activate('explorer','explorer','#page-view .wb-folder-view');
  activate('git','workspace','#page-view .workspace-git');
  activate('terminal','terminal','#page-view .wb-terminal-page');
  activate('git','workspace','#page-view .workspace-git');
  activate('explorer','explorer','#page-view .wb-folder-view');
  await f.client.refresh();
  assert.ok(f.root.querySelector('#page-view .wb-folder-view'));
  activate('conversations','control','#control-view #message-input');
  assert.equal(f.root.querySelector<HTMLTextAreaElement>('#message-input')!.value,'Bozza da conservare');
});

test('Git home inspects the server and selected checkout in place without creating a chat or project',async t=>{
  const f=await realUi(t,'admin');
  const root=f.app.config.targets[0]!.workspaceRoot, repo=path.join(root,'demo checkout');
  await mkdir(repo);
  const git=(...args:string[])=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{
    cwd:repo,env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
  });
  git('init','--initial-branch=home-preview');
  git('commit','--allow-empty','-m','initial');
  const projects=f.app.store.all<Project>('project'), chats=f.app.store.all<Conversation>('conversation');
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="git"]')!.click();
  const panel='#page-view .workspace-git[data-git-home="local"]';
  assert.equal(f.root.querySelector(panel+' .workspace-execution .git-path')?.textContent,root);
  const selected=()=>f.root.querySelector(panel+' .git-repository .git-path')?.textContent;
  await eventually(()=>selected()===root && !!f.root.querySelector('.wb-repository button'),'Server and repository list missing');
  f.root.querySelector<HTMLButtonElement>('.wb-repository button')!.click();
  await eventually(()=>selected()===repo,'Selected repository status missing');
  assert.match(f.root.querySelector(panel+' .git-repository')!.textContent!,/home-preview/);
  assert.equal(f.root.querySelector('.wb-repository button')?.getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelector(panel+' .git-accounts'),null);
  await f.client.refresh();
  assert.equal(selected(),repo);
  f.root.querySelector<HTMLButtonElement>(panel+' .git-repository button[title="Torna alla cartella iniziale"]')!.click();
  await eventually(()=>selected()===root,'The root Git panel was not restored');
  assert.equal(f.root.querySelector('.wb-repository button')?.getAttribute('aria-pressed'),'false');
  assert.equal(f.root.querySelector('dialog[open]'),null);
  assert.deepEqual(f.app.store.all<Project>('project'),projects);
  assert.deepEqual(f.app.store.all<Conversation>('conversation'),chats);
});

test('the chat folder picker selects a real server subfolder and returns to the root over HTTP',async t=>{
  const f=await realUi(t,'admin');
  const base=f.app.config.targets[0]!.workspaceRoot,child=path.join(base,'review');
  await mkdir(child);
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  const folder=()=>f.root.querySelector<HTMLButtonElement>('#chat-folder-scope')!;
  await eventually(()=>folder().title===base,'Server root did not open');
  folder().click();
  f.button('Cambia cartella').click();
  await eventually(()=>!!f.root.querySelector('.wb-file-tree .wb-tree-row'),'Server subfolder missing');
  f.button('review',f.root.querySelector('.wb-file-tree')!).click();
  await eventually(()=>f.root.querySelector<HTMLInputElement>('.wb-picker-path input')?.value===child,'Subfolder did not open');
  f.button('Seleziona cartella').click();
  await eventually(()=>folder().title===child,'Chat did not switch to the chosen folder');
  folder().click();
  f.button('Usa la radice del server').click();
  await eventually(()=>folder().title===base,'Server root was not restored');
  const changes=f.requests.filter(call=>call.method==='PATCH' && call.path.endsWith('/workspace-scope'));
  assert.deepEqual(changes.map(call=>[call.status,call.body.path]),[[200,child],[200,null]]);
  assert.ok(changes.every(call=>typeof call.body.expectedWorkspace==='string'));
  assert.notEqual(changes[0].body.expectedWorkspace,changes[1].body.expectedWorkspace);
});

test('a chat link reveals the exact new file in the server tree after a warm startup without a recursive search',async t=>{
  const f=await realUi(t,'admin','Leggi [primo](App%20One/game/main.gd:2) e [secondo](App%20Two/game/main.gd).');
  const base=f.app.config.targets[0]!.workspaceRoot;
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(()=>f.dom.window.location.hash.includes('conversation=') &&
    f.requests.some(request=>request.path.includes('/tree?') && request.status===200),'Server folder was not prepared');
  for (const app of ['App One','App Two']) {
    await mkdir(path.join(base,app,'game'),{recursive:true});
    await writeFile(path.join(base,app,'game','main.gd'),'# header\n'+app);
  }
  const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Racconta una storia di robot antichi';input.dispatchEvent(new f.dom.window.Event('input'));
  f.submit(f.root.querySelector<HTMLFormElement>('#composer')!);
  await eventually(()=>f.root.querySelectorAll('#messages .chat-file-link').length===2,'Links not received');
  const scrolled:string[]=[];
  f.dom.window.HTMLElement.prototype.scrollIntoView=function(this:HTMLElement) {
    if (this.classList.contains('wb-tree-row')) scrolled.push(this.dataset.path!);
  };
  const selected=()=>f.root.querySelector<HTMLButtonElement>('.wb-file-tree [aria-selected=true]');
  for (const app of ['App One','App Two']) {
    const file=path.join(base,app,'game','main.gd');
    f.button(app==='App One'?'primo':'secondo',f.root.querySelector('#messages')!).click();
    await eventually(()=>selected()?.dataset.path===file && scrolled.at(-1)===file,'Tree did not reveal '+file);
    assert.equal(selected()!.closest('[hidden]'),null);
    assert.equal(selected()!.tabIndex,0);
    assert.equal(f.root.querySelectorAll('.wb-file-tree [aria-current]').length,1);
    assert.equal(f.button(app,f.root.querySelector('.wb-file-tree')!).getAttribute('aria-expanded'),'true');
    assert.ok(f.root.querySelector('#wb-file-editor')?.textContent?.includes(app));
    if (app==='App One') f.button('Chat',f.root.querySelector('#wb-document-tabs')!).click();
  }
  f.root.querySelector<HTMLButtonElement>('.wb-file-tab [role=tab]')!.click();
  await eventually(()=>selected()?.dataset.path===path.join(base,'App One','game','main.gd'),'File tab did not restore selection');
  assert.equal(f.requests.filter(request=>request.path.includes('/file?')).length,2);
  assert.equal(f.requests.some(request=>request.path.includes('/files/find?')),false);
});

test('successive image pastes retain all files in order as private chat attachments over HTTP',async t=>{
  const f = await realUi(t,'admin',undefined,'current',true);
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(()=>f.dom.window.location.hash.includes('conversation='),'Chat did not open');
  const id = new URLSearchParams(f.dom.window.location.hash.slice(1)).get('conversation')!;
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Confronta le immagini'; input.dispatchEvent(new f.dom.window.Event('input'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const paste = (...names:string[]) => {
    const files = names.map(name=>new File([png],name,{type:'image/png'}));
    const event = new f.dom.window.Event('paste',{cancelable:true,bubbles:true});
    Object.defineProperty(event,'clipboardData',{value:{files}});
    input.dispatchEvent(event);
    assert.ok(event.defaultPrevented);
  };
  paste('prima.png','seconda.png');
  paste('terza');
  const chips = ()=>Array.from(f.root.querySelectorAll('#attachments-preview .attachment-chip'),chip=>chip.textContent);
  await eventually(()=>chips().length===3 && !f.root.querySelector<HTMLButtonElement>('#send')!.disabled,'Uploads did not finish');
  assert.deepEqual(chips(),['prima.png','seconda.png','terza.png']);
  const uploads = f.requests.filter(r=>r.path==='/api/artifacts' && r.method==='POST');
  assert.equal(uploads.length,3);
  assert.ok(uploads.every(r=>r.status<300 && r.body.conversationId===id && r.body.encoding==='base64' && r.body.content===png.toString('base64')));
  f.submit(f.root.querySelector<HTMLFormElement>('#composer')!);
  const message = ()=>f.app.store.require<Conversation>('conversation',id).messages[0];
  await eventually(()=>!!message()?.attachmentIds?.length,'Message did not carry the pasted files');
  const files = message()!.attachmentIds!.map(file=>f.app.knowledge.artifactBytes(f.identity.user,file).artifact);
  assert.deepEqual(files.map(a=>a.name),['prima.png','seconda.png','terza.png']);
  assert.ok(files.every(a=>a.mime==='image/png' && a.attachmentScope==='chat' && a.conversationId===id));
});

test('deleting a server chat keeps the server and folder but leaves its attachments out of the next conversation', async t => {
  const f = await realUi(t,'admin');
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  const create = async () => {
    f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
    await eventually(() => f.dom.window.location.hash.includes('conversation='),'Server conversation did not open');
    const hash = new URLSearchParams(f.dom.window.location.hash.slice(1));
    assert.equal(hash.get('server'),'configured:local');
    return f.app.store.require<Conversation>('conversation',hash.get('conversation')!);
  };
  const first = await create();
  f.root.querySelector<HTMLButtonElement>('#attach-file')!.click();
  f.root.querySelector<HTMLButtonElement>('.attachment-actions button')!.click();
  const chooser = f.root.querySelector<HTMLInputElement>('#file-input')!;
  Object.defineProperty(chooser, 'files', {value:[new File(['Solo per la prima conversazione'], 'Privato.md')]});
  chooser.dispatchEvent(new f.dom.window.Event('change'));
  await eventually(() => !!f.root.querySelector('#attachments-preview .attachment-chip'), 'Upload did not reach the composer');
  assert.equal(f.requests.find(req => req.path === '/api/artifacts' && req.method === 'POST')?.body.conversationId, first.id);
  f.root.querySelector<HTMLButtonElement>('#chat-options')!.click();
  f.button('Elimina conversazione').click();
  f.button('Conferma eliminazione').click();
  await eventually(() => !!f.root.querySelector('#home-new-conversation'),'Expected the same server after deletion');
  const hash = new URLSearchParams(f.dom.window.location.hash.slice(1));
  assert.equal(hash.get('server'),'configured:local');
  assert.equal(hash.has('conversation'),false);
  const second = await create();
  assert.notEqual(first.id,second.id);
  assert.equal(second.projectId,first.projectId);
  assert.equal(second.serverScope?.path,first.serverScope?.path);
  assert.equal(f.requests.filter(call=>call.method==='POST' && call.path==='/api/workbench/servers/configured%3Alocal/conversations').length,2);
  await f.client.refresh();
  assert.equal(f.root.querySelector('#attachments-preview .attachment-chip'), null);
  f.root.querySelector<HTMLButtonElement>('#attach-file')!.click();
  assert.doesNotMatch(f.root.querySelector('.attachment-dialog[open]')!.textContent!, /Privato\.md/);
});

test('server Home opens and creates conversations, including history across legacy project bindings', async t => {
  const f = await realUi(t,'admin');
  const start = () => f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!;
  assert.ok(start()); assert.equal(f.root.querySelector('#native-start [data-start-project], #home-new-project'),null);
  start().click(); f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(() => f.dom.window.location.hash.includes('conversation='),'Server conversation did not open');
  const chat = f.app.store.all<Conversation>('conversation')[0]!, context = f.app.store.require<Project>('project',chat.projectId);
  assert.equal(context.serverId,'configured:local');
  assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('server'),context.serverId);
  f.root.querySelector<HTMLButtonElement>('#chat-options')!.click();
  const options = f.root.querySelector<HTMLDialogElement>('.conversation-options-dialog[open]')!;
  const shortcuts = (container: ParentNode) => Array.from(container.querySelectorAll('button'))
    .filter(button => ['Agenti', 'Conoscenza'].includes(button.textContent!.trim()))
    .map(button => [button.textContent!.trim(), button.querySelector('svg')?.getAttribute('data-icon')]);
  assert.deepEqual(shortcuts(options), [['Agenti', 'people'], ['Conoscenza', 'book']]);
  assert.ok(f.root.querySelector<HTMLElement>('#folder-options')!.hidden);
  assert.deepEqual(Array.from(options.querySelectorAll<HTMLButtonElement>('[data-chat-tool]'), button => button.dataset.chatTool),
    ['workspace','agents','knowledge','journey','releases']);
  assert.equal(options.querySelector('.conversation-tool-location code')?.textContent, context.serverDirectory?.path);
  assert.doesNotMatch(options.textContent ?? '',/Configura workspace|Nuovo progetto|Impostazioni del progetto/u);
  options.close();
  assert.ok(f.requests.some(call => call.method === 'POST' && call.path === '/api/workbench/servers/configured%3Alocal/conversations' && call.status === 201));
  assert.ok(!f.requests.some(call => call.method === 'POST' && call.path === '/api/projects'));
  f.app.config.targets.push({...f.app.config.targets[0]!,id:'same-host'});
  const historical = f.app.store.put<Project>('project',{...context,id:'historic-root',name:'Historical binding',serverId:'configured:same-host',targetId:'same-host'});
  f.app.store.put<Conversation>('conversation',{...chat,id:'historic-chat',projectId:historical.id,title:'Cronologia precedente',serverId:historical.serverId});
  const unbound = f.app.store.put<Project>('project',{...context,id:'old-chat-only',serverId:undefined,targetId:undefined,serverDirectory:undefined});
  f.app.store.put<Conversation>('conversation',{...chat,id:'archive-chat',projectId:unbound.id,serverId:undefined,title:'Archivio precedente'});
  await f.client.refresh();
  f.root.querySelector<HTMLButtonElement>('#open-home')!.click();
  assert.equal(f.root.querySelectorAll('#native-start [data-start-server^="configured:"]').length,1);
  assert.equal(f.root.querySelector('#native-start [data-start-server="archive"]'),null);
  start().click();
  const previous = () => f.root.querySelector<HTMLButtonElement>('#home-history [data-conversation-id="historic-chat"]');
  await eventually(() => !!previous(),'Historical conversation missing');
  assert.ok(!f.root.querySelector('#home-history [data-conversation-id="archive-chat"]'));
  assert.ok(f.root.querySelector<HTMLButtonElement>('#home-history-archive')!.hidden);
  previous()!.click();
  assert.match(f.dom.window.location.hash,/server=configured%3Asame-host.*conversation=historic-chat/u);
  f.root.querySelector<HTMLButtonElement>('#new-conversation')!.click();
  await eventually(() => f.requests.some(call => call.method === 'POST' && call.path === '/api/workbench/servers/configured%3Asame-host/conversations' && call.status === 201),
    'Creating from the historical conversation lost its registration');
  f.root.querySelector<HTMLButtonElement>('#project-select')!.click();
  assert.ok(f.root.querySelector('#working-folder-picker [data-start-server="configured:local"]'));
  assert.equal(f.root.querySelector('#working-folder-picker [data-start-server="archive"]'),null);
  assert.ok(f.root.querySelector<HTMLButtonElement>('#history-archive')!.hidden);
});

test('both histories scope archives to the selected server, retaining the latest title and read-only original workspace', async t => {
  const f = await realUi(t,'admin');
  const response = await f.dom.window.fetch('/api/workbench/servers/configured%3Alocal/conversations', {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({title:'Conversazione precedente'})});
  assert.equal(response.status,201);
  const {conversation,project} = await response.json() as {conversation:Conversation;project:Project};
  const offline = f.app.store.put<Project>('project',{...project,id:'historic-home',serverId:'retired',name:'Server-Laboratorio',serverConversationHome:true});
  const unrelated = f.app.store.put<Project>('project',{...offline,id:'another-home',serverId:'another-retired',targetId:'another-target',serverDirectory:undefined});
  const personal = f.app.store.put<Project>('project',{...project,id:'old-pc',serverId:undefined,targetId:undefined,serverDirectory:undefined,
    serverConversationHome:undefined,editorFolder:{path:'C:/Users/Test',host:'PERSONAL-PC',deviceRoot:true,device:'other-device'}});
  for (const context of [offline, unrelated, personal]) {
    f.app.store.put<Conversation>('conversation',{...conversation,id:'chat-'+context.id,projectId:context.id,serverId:context.serverId,serverScope:undefined});
  }
  await f.client.refresh();
  assert.equal(f.root.querySelector('#native-start [data-start-server="archive"]'),null);
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  const entry = (id: string, area = '#home-history') => f.root.querySelector<HTMLButtonElement>(area+' [data-conversation-id="chat-'+id+'"]');
  const active = (area = '#home-history') => f.root.querySelector(area+' [data-conversation-id="'+conversation.id+'"]');
  const toggle = (area = '#home-history') => f.root.querySelector<HTMLButtonElement>(area+'-archive')!;
  await eventually(() => !!active(),'Current server history missing');
  assert.equal(entry(offline.id),null);
  assert.equal(toggle().hidden,false);
  assert.equal(toggle().getAttribute('aria-pressed'),'false');
  toggle().click();
  await eventually(() => !!entry(offline.id),'Missing archive on the original server');
  assert.equal(toggle().getAttribute('aria-pressed'),'true');
  assert.equal(active(),null);
  assert.equal(entry(unrelated.id),null);
  assert.equal(entry(personal.id),null);
  assert.ok(f.requests.some(call => call.method === 'GET' && call.status === 200 &&
    call.path.startsWith('/api/workbench/servers/configured%3Alocal/conversations?') && new URL(call.path,f.origin).searchParams.get('archived') === '1'));
  assert.equal(entry(offline.id)!.querySelector('.history-machine')?.textContent,'Server-Laboratorio');
  const rename = await f.dom.window.fetch('/api/conversations/chat-historic-home', {method:'PATCH',
    headers:{'content-type':'application/json'},body:JSON.stringify({title:'Migrazione completata',expectedTitle:conversation.title})});
  assert.equal(rename.status,200);
  await f.client.refresh();
  await eventually(() => entry(offline.id)?.querySelector('strong')?.textContent === 'Migrazione completata', 'Archive retained old title');
  assert.equal(entry(offline.id)!.querySelector('.history-machine')?.textContent,'Server-Laboratorio');
  entry(offline.id)!.click();
  await eventually(() => f.root.querySelector('#page-title')?.textContent === 'Migrazione completata','Archive header lost latest title');
  assert.equal(f.root.querySelector('#workspace-context-machine')?.textContent,'Server-Laboratorio');
  assert.ok(f.root.querySelector<HTMLElement>('#chat-folder-scope')!.hidden);
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Tentativo di scrittura';
  input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.root.querySelector('#composer-next')!.textContent,'Conversazioni archiviate');
  assert.ok(f.root.querySelector<HTMLButtonElement>('#send')!.disabled);
  assert.equal(f.app.store.require<Project>('project',offline.id).serverId,'retired');
  await eventually(() => !!entry(offline.id,'#history'),'Sidebar lost the machine archive');
  assert.equal(toggle('#history').hidden,false);
  assert.equal(toggle('#history').getAttribute('aria-pressed'),'true');
  assert.equal(entry(unrelated.id,'#history'),null);
  assert.equal(entry(personal.id,'#history'),null);
  toggle('#history').click();
  await eventually(() => !!active('#history'),'Could not switch back to current server history');
  assert.equal(toggle('#history').getAttribute('aria-pressed'),'false');
  assert.equal(entry(offline.id,'#history'),null);
  assert.ok(!f.requests.some(call => call.path.startsWith('/api/workbench/servers/archive/conversations')));
});

test('a restricted starting folder keeps history, suppresses file actions, and preserves explicit registration when another root is available', async t => {
  const f = await realUi(t,'admin');
  const current = f.app.config.targets[0]!, id = 'configured:' + current.id;
  const response = await f.dom.window.fetch('/api/workbench/servers/'+encodeURIComponent(id)+'/conversations',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Conversazione precedente'})});
  assert.equal(response.status,201);
  const {conversation,project} = await response.json() as {conversation:Conversation;project:Project};
  const other = f.app.store.createUser('Altro titolare','operator');
  f.app.store.put<Project>('project',{...project,id:'private-shadow',name:'Titolo riservato',ownerId:other.user.id,
    visibility:'private',workspace:'.',serverId:undefined,serverDirectory:undefined,serverConversationHome:undefined});
  await f.client.refresh();
  const select = (registration: string) => f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="'+registration+'"]');
  assert.match(select(id)?.textContent ?? '',/Cartella iniziale riservata/u);
  select(id)!.click();
  await eventually(() => !!f.root.querySelector('#home-history [data-conversation-id="'+conversation.id+'"]'),'History for the restricted root missing');
  assert.ok(f.root.querySelector('#native-start [data-server-root-access="restricted"]'));
  assert.equal(f.root.querySelector('#home-new-conversation'),null);
  assert.ok(f.root.querySelector<HTMLButtonElement>('#new-conversation')!.disabled);
  const start = f.requests.length;
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  assert.ok(f.root.querySelector('.sidebar [data-server-root-access="restricted"]'));
  assert.ok(!f.requests.slice(start).some(call => /\/tree[?]|\/folders$/u.test(call.path)));
  assert.doesNotMatch(f.root.textContent ?? '',/Titolo riservato/u);
  const sibling = await mkdtemp(path.join(path.dirname(current.workspaceRoot),'usable-'));
  f.app.config.targets.push({...current,id:'available',workspaceRoot:sibling});
  await f.client.refresh();
  assert.equal(f.root.querySelector('#home-server-root, .server-home-back'),null);
  assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('server'),id);
  const back = f.root.querySelector<HTMLButtonElement>('#view-back')!;
  assert.equal(back.disabled,false);
  back.click();
  assert.ok(f.root.querySelector('#native-start [data-server-root-access="restricted"]'));
  back.click();
  assert.ok(select('configured:available')); assert.equal(select(id),null);
  select('configured:available')!.click();
  assert.ok(f.root.querySelector('#home-new-conversation'));
  assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('server'),'configured:available');
});

test('conversation tools follow a thread across navigation and exclude missions from other chats on the same server', async t => {
  const f = await realUi(t,'admin');
  const home = f.app.config.targets[0]!.workspaceRoot, docs = path.join(home,'docs');
  await mkdir(docs);
  const create = async (title:string, serverPath?:string) => {
    const response = await f.dom.window.fetch('/api/workbench/servers/configured%3Alocal/conversations', {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({title,serverPath})});
    assert.equal(response.status,201);
    return (await response.json() as {conversation:Conversation}).conversation;
  };
  const first = await create('Prima'), second = await create('Seconda',docs);
  assert.equal(first.projectId,second.projectId);
  for (const chat of [first,second]) {
    const now = new Date().toISOString();
    f.app.store.put('run',{id:'mission-'+chat.id,ownerId:f.identity.user.id,projectId:chat.projectId,conversationId:chat.id,
      goal:'Missione '+chat.title,routeId:'fixture-chat',mode:'mission',intent:'work',status:'succeeded',phase:'Consegnato',
      tasks:[],iteration:0,maxIterations:1,maxParallel:1,budget:{callsUsed:0,outputTokensUsed:0,maxModelCalls:1,maxOutputTokens:128},
      permissions:{write:true,commands:false,deploy:false},createdAt:now,updatedAt:now});
  }
  await f.client.refresh();
  const link = (chat:Conversation,view:string) => new URLSearchParams({view,server:'configured:local',conversation:chat.id}).toString();
  const active = () => f.root.querySelector('#workspace-context-path')?.textContent;
  f.dom.window.location.hash = link(first,'knowledge');
  await eventually(() => !!f.root.querySelector('#project-knowledge-content') && active() === home,'First location');
  assert.ok(f.root.querySelector<HTMLElement>('#folder-options')!.hidden);
  assert.ok(f.root.querySelector<HTMLElement>('#chat-options')!.hidden);
  f.root.querySelector<HTMLButtonElement>('#view-back')!.click();
  assert.equal(f.root.querySelector('#page-title')?.textContent,first.title);
  const menu = () => f.root.querySelector<HTMLDialogElement>('.conversation-options-dialog[open]');
  assert.equal(menu(), null, 'A direct link has no settings menu to restore');
  f.root.querySelector<HTMLButtonElement>('#chat-options')!.click();
  for (const view of ['knowledge', 'agents', 'journey', 'releases', 'workspace']) {
    const selector = `[data-chat-tool="${view}"]`;
    menu()!.querySelector<HTMLElement>('.dialog-body')!.scrollTop = 73;
    menu()!.querySelector<HTMLButtonElement>(selector)!.click();
    assert.equal(menu(), null);
    assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('view'), view);
    f.root.querySelector<HTMLButtonElement>('#view-back')!.click();
    assert.equal(menu()?.dataset.managedConversation, first.id);
    assert.equal(menu()!.querySelector('.dialog-body')!.scrollTop, 73);
    assert.equal(f.dom.window.document.activeElement, menu()!.querySelector(selector));
    assert.equal(f.dom.window.location.hash, '#' + link(first, 'control'));
  }
  const stale = f.root.querySelector<HTMLButtonElement>('[data-chat-tool="workspace"]')!;
  assert.ok(stale);
  menu()!.querySelector<HTMLButtonElement>('[data-chat-tool="knowledge"]')!.click();
  f.dom.window.location.hash = link(second,'releases');
  await eventually(() => !!f.root.querySelector('.project-release-list') && active() === docs,'Second location');
  assert.ok(!f.root.querySelector('.conversation-options-dialog[open]'));
  stale.click();
  const list = f.root.querySelector('.project-release-list')!.textContent!;
  assert.match(list,/Seconda/u);
  assert.doesNotMatch(list,/Prima/u);
  f.root.querySelector<HTMLButtonElement>('#view-back')!.click();
  assert.equal(f.root.querySelector('#page-title')?.textContent,second.title);
  assert.equal(menu(), null, 'Switching threads discards the previous menu');
  assert.equal(active(),docs);
  f.dom.window.location.hash = link(first,'workspace')+'&project=wrong';
  await eventually(() => !!f.root.querySelector('#home-new-conversation'),'Invalid link should return to server');
  assert.ok(!f.requests.some(request => request.path.endsWith('/git/state')));
});

test('a shared transcript opens read-only from its server and disappears on revocation without exposing the private backing project', async t => {
  const f = await realUi(t);
  const owner = f.app.store.createUser('Server owner','admin');
  const record = f.app.workbench.list(owner.user).servers[0]!;
  f.app.store.put('workbench-server',{...record,memberIds:[f.identity.user.id]});
  const create = async (visibility: 'private' | 'project') => {
    const response = await fetch(f.origin + '/api/workbench/servers/configured%3Alocal/conversations',{method:'POST',
      headers:{authorization:'Bearer ' + owner.token,'content-type':'application/json'},body:JSON.stringify({title:visibility,visibility})});
    assert.equal(response.status,201); return (await response.json() as {conversation:Conversation}).conversation;
  };
  const shared = await create('project'), privateChat = await create('private');
  assert.ok(!f.app.bootstrap(f.identity.user).projects.some(project => project.id === shared.projectId));
  await f.client.refresh();
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  assert.equal(f.root.querySelector('#home-new-conversation'),null);
  f.root.querySelector<HTMLButtonElement>('#home-history-scopes [data-history-scope="team"]')!.click();
  const previous = () => f.root.querySelector<HTMLButtonElement>('#home-history [data-conversation-id="'+shared.id+'"]');
  await eventually(() => !!previous(),'Shared transcript missing from server history');
  assert.ok(!f.root.querySelector('[data-conversation-id="'+privateChat.id+'"]'));
  previous()!.click(); await f.client.refresh();
  assert.equal(f.root.querySelector('#page-title')?.textContent,'project');
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,false);
  assert.ok(f.root.querySelector<HTMLElement>('.composer-wrap')!.hidden);
  assert.match(f.root.querySelector('#shared-chat-note')?.textContent ?? '',/Sola lettura/u);
  f.root.querySelector<HTMLButtonElement>('#chat-options')!.click();
  assert.equal(f.root.querySelector('[data-chat-tool]'),null);
  f.root.querySelector<HTMLDialogElement>('.conversation-options-dialog[open]')!.close();
  assert.ok(!f.dom.window.location.hash.includes('project='));
  f.app.store.put('workbench-server',{...record,memberIds:[]});
  await f.client.refresh();
  assert.ok(!f.root.querySelector('[data-conversation-id="'+shared.id+'"]'));
  assert.notEqual(f.root.querySelector('#page-title')?.textContent,'project');
});

test('personal views belong to the authenticated actor and reflect folder access changes', async t => {
  const f = await realUi(t);
  const peer = f.app.store.createUser('Bianca', 'operator');
  const request = (token: string, method: string, endpoint: string, data?: object) => fetch(f.origin + endpoint, {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
  });
  const response = await request(peer.token, 'POST', '/api/projects', { name: 'Shared folder' });
  assert.equal(response.status, 201);
  const folder = await response.json() as Project;
  const endpoint = '/api/me/views';
  const input = { name: 'Bianca', projectIds: [folder.id] };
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

test('legacy catalog attributes unbound team folders to their creator for users with access', async t => {
  const f = await realUi(t,'member',undefined,'legacy-projects');
  const creator = f.app.store.createUser('Bianca', 'operator');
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
    assert.doesNotMatch(row.textContent ?? '', /Bianca/);
    assert.equal(recordDetails(f.root, row).Creatore, creator.user.name);
  }
  f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${team.id}"]`)!.click();
  const fields = recordDetails(f.root, f.root.querySelector('.control-home-location')!);
  assert.equal(fields.Creatore, creator.user.name);
  assert.equal(fields.Visibilità, 'Team');
  assert.equal(recordDetails(f.root, f.root.querySelector('#project-select')!).Creatore, creator.user.name);
});

test('legacy coordinator: login cookie, progetto member, memoria e conversazione attraversano API/SSE/SQLite', async t => {
  const original = 'Risposta dalla fixture HTTP' + ' inizio'.repeat(100) + 'MIDDLE-ONLY' + ' fine'.repeat(100);
  const f = await realUi(t,'member',original,'legacy-projects');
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

test('legacy Home renames only the chosen project and honors project ownership across refreshes', async t => {
  const f = await realUi(t,'member',undefined,'legacy-projects');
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

test('legacy Home confirms project deletion by name and keeps an active project available after a declined request', async t => {
  const f = await realUi(t,'member',undefined,'legacy-projects');
  const created = await f.dom.window.fetch('/api/projects', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({name:'Test Bianca'}) });
  const project = await created.json() as Project;
  await f.client.refresh();
  f.root.querySelector<HTMLButtonElement>('#open-home')!.click();
  const select = () => f.root.querySelector<HTMLButtonElement>(`#native-start [data-start-project="${project.id}"]`);
  assert.equal(f.root.querySelector('#native-start [data-delete-project]'), null);
  select()!.click();
  const remove = () => f.root.querySelector<HTMLButtonElement>('#folder-delete')!;
  const dialog = () => f.root.querySelector<HTMLDialogElement>('.project-delete-dialog[open]')!;
  remove().click();
  assert.equal(dialog().getAttribute('aria-label'),'Rimuovere “Test Bianca” da YED1Z?');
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
  assert.equal(dialog().getAttribute('aria-label'),'Remove “Test Bianca” from YED1Z?');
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

test('transient refresh banner clears on successful refresh while persistent action errors remain visible', async t => {
  const f = await realUi(t, 'admin');
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(() => f.dom.window.location.hash.includes('conversation='), 'Server conversation did not open');

  const banner = f.root.querySelector<HTMLElement>('#banner')!;
  assert.equal(banner.hidden, true);

  const originalFetch = f.dom.window.fetch;
  f.dom.window.fetch = async (relative: string, options?: RequestInit) => {
    if (String(relative).startsWith('/api/bootstrap')) throw new TypeError('Failed to fetch');
    return originalFetch(relative, options);
  };
  await f.client.refresh();
  assert.equal(banner.hidden, true);
  assert.equal(f.root.querySelector<HTMLElement>('#connection-state')!.hidden, false);
  f.dom.window.fetch = originalFetch;
  await eventually(() => f.root.querySelector<HTMLElement>('#connection-state')!.hidden, 'Snapshot did not recover automatically');
  assert.equal(banner.hidden, true);

  // A persistent action error (failed message send) must survive a subsequent refresh.
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Trigger persistent send error';
  input.dispatchEvent(new f.dom.window.Event('input'));
  f.dom.window.fetch = async (relative: string, options?: RequestInit) => {
    if (String(relative).includes('/messages') && options?.method === 'POST') {
      return Response.json({ error: 'Errore esplicito di invio' }, { status: 409 });
    }
    return originalFetch(relative, options);
  };
  f.submit(f.root.querySelector<HTMLFormElement>('#composer')!);
  await eventually(() => !banner.hidden && /Errore esplicito di invio/u.test(banner.textContent ?? ''), 'Persistent send banner did not appear');

  f.dom.window.fetch = async (relative: string, options?: RequestInit) => {
    if (String(relative).startsWith('/api/bootstrap')) return Response.json({}, {status: 504});
    return originalFetch(relative, options);
  };
  for (let attempt = 0; attempt < 3; attempt++) await f.client.refresh();
  assert.match(banner.textContent ?? '', /Errore esplicito di invio/u);
  assert.equal(banner.querySelector('.retry-refresh'), null);
  f.dom.window.fetch = originalFetch;
  await f.client.refresh();
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent ?? '', /Errore esplicito di invio/u);
});

test('composer model picker syncs to conversation route unless user picked another draft route and shows active mission badge', async t => {
  const f = await realUi(t, 'admin');
  const firstRoute = f.app.store.all<ModelRoute>('model')[0]!;
  const secondRoute: ModelRoute = {
    ...firstRoute,
    id: 'mdl_second_mission',
    model: 'codex-mission-fixture',
    label: 'Codex Mission Fixture',
  };
  f.app.store.put('model', secondRoute);
  await f.client.refresh();

  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(() => f.dom.window.location.hash.includes('conversation='), 'Server conversation did not open');

  const chat = f.app.store.all<Conversation>('conversation')[0]!;
  const project = f.app.store.require<Project>('project', chat.projectId);
  f.app.store.put<Conversation>('conversation', { ...chat, routeId: secondRoute.id, accountSelection: 'pinned', intentRouting: false });
  f.app.store.put('run', {
    id: 'run_active_mission',
    ownerId: f.identity.user.id,
    projectId: project.id,
    conversationId: chat.id,
    goal: 'Active mission on second route',
    mode: 'mission',
    requestedMode: 'mission',
    intent: 'mission',
    status: 'running',
    phase: 'Esecuzione',
    routeId: secondRoute.id,
    tasks: [],
    iteration: 0,
    maxIterations: 3,
    maxParallel: 1,
    planRevision: 0,
    budget: { maxModelCalls: 8, maxOutputTokens: 4000, callsUsed: 0, outputTokensUsed: 0 },
    permissions: { write: false, commands: false, deploy: false },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  await f.client.refresh();
  assert.match(f.root.querySelector('#model-label')!.textContent ?? '', /^Codex Mission Fixture/u);
  const missionBadge = f.root.querySelector<HTMLElement>('#active-mission-model')!;
  assert.equal(missionBadge.hidden, true);

  // User explicitly chooses firstRoute for the next draft while the mission is still running on secondRoute.
  f.root.querySelector<HTMLButtonElement>('#model-picker')!.click();
  const dialog = f.root.querySelector<HTMLDialogElement>('.model-choice-dialog[open]')!;
  assert.ok(dialog);
  dialog.querySelector<HTMLButtonElement>(`[data-route-id="${firstRoute.id}"]`)!.click();
  await eventually(() => !f.root.querySelector('.model-choice-dialog[open]'), 'Model dialog did not close');

  assert.match(f.root.querySelector('#model-label')!.textContent ?? '', new RegExp('^' + firstRoute.label));
  assert.equal(missionBadge.hidden, false);
  assert.match(missionBadge.textContent ?? '', /Missione attiva: Codex Mission Fixture/u);

  // Refresh preserves explicit user draft choice and keeps showing the active mission model badge.
  await f.client.refresh();
  assert.match(f.root.querySelector('#model-label')!.textContent ?? '', new RegExp('^' + firstRoute.label));
  assert.equal(missionBadge.hidden, false);
});

test('server Explorer creates entries, pauses conversation creation during previews and opens terminal in the selected folder', async t => {
  const f = await realUi(t, 'admin');
  const rootPath = f.app.config.targets[0]!.workspaceRoot;
  await mkdir(path.join(rootPath, 'existing-dir'), { recursive: true });
  const copied: string[] = [];
  Object.defineProperty(f.dom.window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => { copied.push(text); } },
  });

  // Select the server on Home and inspect #project-select right-click & Shift+F10 menu
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  await eventually(() => !f.root.querySelector<HTMLButtonElement>('#project-select')!.disabled, 'Server trigger did not activate');
  const liveTerminals = () => f.app.terminals.list(f.identity.user);
  await eventually(() => liveTerminals().some(session => session.cwd === rootPath && session.status === 'running'), 'Root terminal did not start during server selection');
  assert.equal(liveTerminals().length, 1);
  const rootSession = liveTerminals()[0]!;

  const trigger = f.root.querySelector<HTMLButtonElement>('#project-select')!;
  trigger.dispatchEvent(new f.dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 80 }));
  await eventually(() => !!f.root.querySelector('.wb-context-menu'), 'Context menu did not open on #project-select');
  const labels = [...f.root.querySelectorAll('.wb-context-menu button')].map(b => b.textContent?.trim());
  assert.ok(labels.includes('Nuovo file…'));
  assert.ok(labels.includes('Nuova cartella…'));
  assert.ok(labels.includes('Copia percorso'));
  assert.ok(labels.includes('Copia percorso dalla root'));
  assert.ok(labels.includes('Apri terminale qui'));
  assert.ok(labels.includes('Esplora file'));

  f.button('Copia percorso dalla root', f.root.querySelector('.wb-context-menu')!).click();
  await eventually(() => copied.at(-1) === '.', 'Root relative path copy failed');

  // Shift+F10 also opens the quick actions menu
  trigger.focus();
  trigger.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));
  await eventually(() => !!f.root.querySelector('.wb-context-menu'), 'Shift+F10 did not open quick actions on #project-select');
  f.button('Esplora file', f.root.querySelector('.wb-context-menu')!).click();

  // In Explorer, right-click directory `existing-dir` -> Copia percorso dalla root, Nuova cartella…, Apri terminale qui
  const findButton = (text: string, parent: ParentNode = f.root) =>
    [...parent.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === text);
  await eventually(() => !!findButton('existing-dir', f.root.querySelector('#navigation-sidebar')!), 'Explorer tree missing existing-dir');
  const dirRow = f.button('existing-dir', f.root.querySelector('#navigation-sidebar')!);
  dirRow.dispatchEvent(new f.dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 120 }));
  await eventually(() => !!f.root.querySelector('.wb-context-menu'), 'Directory context menu did not open');
  f.button('Copia percorso dalla root', f.root.querySelector('.wb-context-menu')!).click();
  await eventually(() => copied.at(-1) === 'existing-dir', 'Directory relative path copy failed');

  // Create a folder inside `existing-dir` via quick action dialog
  dirRow.dispatchEvent(new f.dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 120 }));
  await eventually(() => !!f.root.querySelector('.wb-context-menu'), 'Directory context menu did not reopen');
  f.button('Nuova cartella…', f.root.querySelector('.wb-context-menu')!).click();
  const folderInput = f.root.querySelector<HTMLInputElement>('dialog[open] input');
  assert.ok(folderInput);
  folderInput.value = 'created-from-menu';
  f.root.querySelector<HTMLFormElement>('dialog[open] form')!.dispatchEvent(new f.dom.window.Event('submit', { cancelable: true }));
  await eventually(() => !f.root.querySelector('dialog[open]'), 'Create folder dialog did not close');
  const createdStat = await stat(path.join(rootPath, 'existing-dir', 'created-from-menu'));
  assert.equal(createdStat.isDirectory(), true);

  const explorer = f.root.querySelector('#navigation-sidebar')!;
  const createFile = explorer.querySelector<HTMLButtonElement>('[aria-label="Nuovo file…"]')!;
  createFile.click();
  f.root.querySelector<HTMLInputElement>('dialog[open] input')!.value = 'created.txt';
  f.root.querySelector<HTMLFormElement>('dialog[open] form')!.dispatchEvent(new f.dom.window.Event('submit', { cancelable: true }));
  await eventually(() => !!findButton('created.txt', explorer), 'New file missing in Explorer');
  assert.equal((await stat(path.join(rootPath,'created.txt'))).size, 0);
  findButton('created.txt', explorer)!.click();
  assert.ok(f.root.querySelector<HTMLElement>('#native-start')!.hidden);
  assert.ok(f.root.querySelector('#page-view .wb-folder-view'));
  const newConversation = () => f.root.querySelector<HTMLButtonElement>('#new-conversation')!;
  await eventually(() => newConversation().disabled, 'Sidebar can still open a conversation during a file preview');
  newConversation().click();
  assert.equal(f.app.store.all<Conversation>('conversation').length,0);
  f.root.querySelector<HTMLDialogElement>('dialog[open]')!.close();
  assert.equal(newConversation().disabled,false);

  // Open terminal directly in `existing-dir`
  await eventually(() => !!findButton('existing-dir', f.root.querySelector('#navigation-sidebar')!), 'Explorer tree missing existing-dir after folder creation');
  const currentDirRow = f.button('existing-dir', f.root.querySelector('#navigation-sidebar')!);
  currentDirRow.dispatchEvent(new f.dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 120 }));
  await eventually(() => !!f.root.querySelector('.wb-context-menu'), 'Directory context menu missing for terminal open');
  f.button('Apri terminale qui', f.root.querySelector('.wb-context-menu')!).click();

  await eventually(() => !!f.root.querySelector('#page-view .wb-terminal-page .wb-terminal-viewport'), 'Terminal page did not mount');
  assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('view'), 'terminal');
  await eventually(() => /existing-dir$/.test(f.root.querySelector('#page-view .wb-terminal-cwd')?.textContent ?? ''), 'Terminal cwd did not update to subdirectory');
  await eventually(() => f.app.terminals.list(f.identity.user).some(s => s.cwd.endsWith('/existing-dir')), 'Live terminal session not opened in subdirectory');

  const input = f.root.querySelector<HTMLTextAreaElement>('#page-view .wb-term-ime')!;
  await eventually(() => !input.disabled, 'Terminal input never became available');
  input.value = 'printf "PTY-%s\\n" verified';
  input.dispatchEvent(new f.dom.window.Event('input'));
  input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const screen = f.root.querySelector('.wb-terminal-screen')!;
  await eventually(() => screen.textContent!.includes('PTY-verified'), 'Shell output did not reach the terminal over SSE');
  f.button('Pulisci', f.root.querySelector('#page-view .wb-terminal-page')!).click();
  await eventually(() => !screen.textContent!.includes('PTY-verified'), 'Terminal did not clear');
  f.button('Riconnetti', f.root.querySelector('#page-view .wb-terminal-page')!).click();
  await eventually(() => screen.textContent!.includes('PTY-verified'), 'Reconnect did not restore the full terminal snapshot');

  // Return to the warmed session, then close each PTY independently.
  const sessions = f.root.querySelector<HTMLDetailsElement>('#page-view .wb-terminal-sessions')!;
  assert.equal(liveTerminals().length, 2);
  const child = liveTerminals().find(item => item.cwd === path.join(rootPath, 'existing-dir'))!;
  sessions.open = true;
  sessions.querySelector<HTMLButtonElement>(`[data-terminal-session="${rootSession.id}"]`)!.click();
  await eventually(() => f.root.querySelector('#page-view .wb-terminal-cwd')?.textContent === rootPath, 'Warmed terminal could not be selected');
  sessions.open = true;
  sessions.querySelector<HTMLButtonElement>(`[data-terminal-control="close:${child.id}"]`)!.click();
  await eventually(() => liveTerminals().length === 1 && sessions.querySelectorAll('[data-terminal-session]').length === 1, 'Subdirectory terminal did not close');
  assert.equal(liveTerminals()[0]!.id, rootSession.id);
  f.button('Chiudi sessione', sessions).click();
  await eventually(() => liveTerminals().length === 0, 'Root terminal did not close');
});

test('non-operator user cannot access server terminal UI or terminal quick action', async t => {
  const f = await realUi(t, 'member');
  const admin = f.app.store.all<User>('user').find(u => u.role === 'admin')!;
  const srv = f.app.workbench.list(admin).servers[0]!;
  f.app.store.put('workbench-server', { ...srv, memberIds: [f.identity.user.id], updatedAt: new Date().toISOString() });
  await f.client.refresh();

  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  await eventually(() => !f.root.querySelector<HTMLButtonElement>('#project-select')!.disabled, 'Server trigger did not activate for member');
  const trigger = f.root.querySelector<HTMLButtonElement>('#project-select')!;
  trigger.dispatchEvent(new f.dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 80 }));
  await eventually(() => !!f.root.querySelector('.wb-context-menu'), 'Context menu did not open for member');
  const labels = [...f.root.querySelectorAll('.wb-context-menu button')].map(b => b.textContent?.trim());
  assert.equal(labels.includes('Apri terminale qui'), false);
  assert.equal(labels.includes('Nuova cartella…'), false);

  const termTab = f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="terminal"]')!;
  assert.equal(termTab.disabled, true);
  assert.match(termTab.title, /Terminale riservato agli operatori/u);
});

test('editing only the attachments sends the replacement list over HTTP and keeps an unrelated draft', async t=>{
  const f = await realUi(t,'admin');
  const get = <T extends HTMLElement = HTMLButtonElement>(selector:string) => f.root.querySelector<T>(selector)!;
  get('#native-start [data-start-server="configured:local"]').click();
  get('#home-new-conversation').click();
  await eventually(()=>f.dom.window.location.hash.includes('conversation='),'Chat did not open');
  const id = new URLSearchParams(f.dom.window.location.hash.slice(1)).get('conversation')!;
  const chat = () => f.app.store.require<Conversation>('conversation',id);
  const old = f.app.knowledge.addArtifact(f.identity.user,chat().projectId,'Originale.md','Verbale riferimento vecchio ASSENTE-94527');
  const draftFile = f.app.knowledge.addArtifact(f.identity.user,chat().projectId,'Bozza.md','Materiale per il turno successivo',
    'attachment',undefined,{attachmentScope:'chat',conversationId:id});
  await f.client.refresh();
  const input = get<HTMLTextAreaElement>('#message-input');
  const type = (value:string)=>{input.value=value;input.dispatchEvent(new f.dom.window.Event('input'));};
  get('#attach-file').click();
  f.button(old.name,get('.attachment-dialog[open]')).click();
  const text = 'Riassumi il verbale di riferimento.';
  type(text);
  f.submit(get<HTMLFormElement>('#composer'));
  await eventually(()=>chat().messages.some(m=>m.role==='assistant' && m.status==='complete'),'Chat did not finish');
  await f.client.refresh();
  assert.deepEqual(chat().messages[0]?.attachmentIds,[old.id]);
  type('Appunti per dopo');
  get('#attach-file').click();
  f.button(draftFile.name,get('.attachment-dialog[open]')).click();
  get('.chat-message-edit').click();
  const dialog=get<HTMLDialogElement>('.message-rewrite-dialog[open]');
  const send=f.button('Salva e reinvia',dialog);
  assert.equal(send.disabled,true);
  assert.match(dialog.textContent!,/Originale\.md/);
  assert.doesNotMatch(dialog.textContent!,/Bozza\.md/);
  get('.rewrite-remove').click();
  assert.equal(send.disabled,false);
  get('.rewrite-attach').click();
  get('.attachment-actions button').click();
  const chooser=get<HTMLInputElement>('.message-rewrite-dialog input[type=file]');
  Object.defineProperty(chooser,'files',{value:[new File(['Documento PRESENTE-54329'],'Sostituto.md')]});
  chooser.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(send.disabled,true);
  await eventually(()=>!send.disabled && /Sostituto\.md/.test(dialog.textContent!),'Replacement file was not added');
  send.click();
  await eventually(()=>chat().historyRevision===1 && chat().messages.at(-1)?.role==='assistant' && chat().messages.at(-1)?.status==='complete','Edited turn did not finish');
  await f.client.refresh();
  const replacement=chat().messages[0]!, rewrite=f.requests.find(item=>item.path.endsWith('/rewrite'))!;
  assert.equal(rewrite.status,202);
  assert.equal(replacement.text,text);
  assert.equal(replacement.attachmentIds?.length,1);
  assert.deepEqual(replacement.attachmentIds,rewrite.body.attachmentIds);
  assert.ok(!replacement.attachmentIds?.includes(draftFile.id) && !replacement.attachmentIds?.includes(old.id));
  const manifest=f.app.store.contextManifests(f.identity.user,replacement.runId!,{includeMessages:true})[0]!;
  assert.match(JSON.stringify(manifest),/PRESENTE-54329/);
  assert.doesNotMatch(JSON.stringify(manifest),/ASSENTE-94527|Materiale per il turno successivo/);
  assert.equal(input.value,'Appunti per dopo');
  assert.match(get('#attachments-preview').textContent!,/Bozza\.md/);
  assert.doesNotMatch(get('#attachments-preview').textContent!,/Sostituto\.md/);
  assert.equal(f.app.knowledge.artifact(f.identity.user,old.id).artifact.name,old.name);
});

test('explicit chat keeps a non-rotating account when routing is omitted and leaves explicit Auto unchanged',async t=>{
  const f=await realUi(t,'admin','Answer from the selected account.');
  const route=f.app.catalog.models(f.identity.user)[0]!;
  const account=f.app.store.require<Account>('account',route.accountId);
  const permissions={interactive:true,orchestrate:false,delegate:false,rotate:false};
  f.app.store.put<Account>('account',{...account,accessPolicy:{version:1,source:'configuration',authKind:'api',permissions,reason:'Fixed account'}});
  await f.client.refresh();
  f.root.querySelector<HTMLButtonElement>('#native-start [data-start-server="configured:local"]')!.click();
  f.root.querySelector<HTMLButtonElement>('#home-new-conversation')!.click();
  await eventually(()=>f.dom.window.location.hash.includes('conversation='),'Server conversation did not open');
  const chat=f.app.store.all<Conversation>('conversation')[0]!;
  f.app.store.put<Conversation>('conversation',{...chat,routeId:route.id,accountSelection:'same-model',intentRouting:false});
  const send=async(routing?:{strategy:'auto'})=>{
    const response=await fetch(f.origin+'/api/conversations/'+chat.id+'/messages',{method:'POST',
      headers:{Authorization:'Bearer '+f.identity.token,'Content-Type':'application/json'},
      body:JSON.stringify({routeId:route.id,mode:'chat',text:'Write a short greeting in English.',routing})});
    const result=await response.json();
    assert.equal(response.status,202,JSON.stringify(result));
    await f.app.orchestrator.idle(result.id);
    return f.app.store.require<import('../src/contracts.ts').Run>('run',result.id);
  };
  const direct=await send();
  assert.equal(direct.status,'succeeded',direct.error);
  assert.equal(direct.routing?.strategy,'pinned');
  assert.equal(direct.routing?.accountSelection,undefined);
  assert.deepEqual(direct.routing?.fallbackRouteIds,[]);
  assert.equal(direct.routeId,route.id);
  await f.client.refresh();
  await eventually(()=>f.root.querySelector('#messages')!.textContent!.includes('Answer from the selected account.'),'Answer missing in the shared web client');
  const automatic=await send({strategy:'auto'});
  assert.equal(automatic.routing?.strategy,'auto');
  assert.equal(automatic.status,'failed');
  assert.match(automatic.error??'',/account fisso/u);
  assert.deepEqual(f.app.store.require<Account>('account',route.accountId).accessPolicy?.permissions,permissions);
});
