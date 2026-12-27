import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bootstrap, Conversation } from '../src/contracts.ts';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';
import { ApiError, createBrowserApi, createNativeApi } from '../web/api.ts';
import { DraftSync } from '../web/drafts.ts';
import { teamModelProfiles } from '../src/shared/team-models.ts';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
async function until(predicate: () => boolean, message: string) {
  const end = Date.now() + 2500;
  while (!predicate()) { assert.ok(Date.now() < end, message); await new Promise(resolve => setTimeout(resolve, 10)); }
}
function secondThread(api: FixtureApi, separateProject = false) {
  if (separateProject) api.state.projects.push({ ...api.state.projects[0]!, id: 'p2', name: 'Polar RC parallela' });
  api.state.conversations.push({ ...api.state.conversations[0]!, id: 'other', projectId: separateProject ? 'p2' : 'p1', title: 'Altra RC', messages: [] });
}

class DraftApi extends FixtureApi {
  drafts = new Map<string, any>();
  override async request<T>(method: string, path: string, body?: any): Promise<T> {
    if (/\/drafts\//.test(path)) {
      this.calls.push({ method, path, body });
      const previous = this.drafts.get(path) ?? { text: '', attachmentIds: [], routeId: 'qwen', revision: 0 };
      if (method === 'PUT') { const next = { ...body, revision: previous.revision + 1 }; this.drafts.set(path, next); return structuredClone(next) as T; }
      return structuredClone(previous) as T;
    }
    return super.request<T>(method, path, body);
  }
}

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} retains the selected draft model across chat switches, refresh and submission`, async t => {
  const api = new DraftApi();
  api.native = native;
  api.state.workbenchFeatures = { personalPicker: true, accountRouting: true };
  api.state.teamModels = teamModelProfiles(api.state.models, api.state.providers);
  api.state.conversationDefaults = {preferredRouteId:'qwen'};
  secondThread(api);
  const { root, click, flush, dom, app } = await setup(t, api, undefined, '#view=control&project=p1&conversation=c1');
  click('#model-picker'); click('[data-route-id="remote"]'); await flush();
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Continua la bozza'; input.dispatchEvent(new dom.window.Event('input'));
  await app.refresh();
  click('.history-item[data-conversation-id="other"]'); await flush();
  assert.match(root.querySelector('#model-label')!.textContent!, /Qwen/);
  click('.history-item[data-conversation-id="c1"]'); await flush();
  await app.refresh();
  assert.equal(input.value, 'Continua la bozza');
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini/);
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true })); await flush();
  const sent = api.calls.find(call => call.path === '/api/conversations/c1/messages');
  assert.equal(sent?.body.routeId, 'remote');
  assert.equal(sent?.body.text, 'Continua la bozza');
});

class ConcurrentDraftApi extends DraftApi {
  writes: string[] = [];
  override async request<T>(method: string, path: string, body?: any): Promise<T> {
    if (path.includes('/drafts/') && method === 'PUT') {
      this.writes.push(path);
      if (body.expectedRevision !== (this.drafts.get(path)?.revision ?? 0))
        throw Object.assign(new Error('Concurrent draft'), {code:'DRAFT_CONFLICT'});
    }
    return super.request<T>(method,path,body);
  }
}

test('navigating past an untouched empty composer never stages a draft for the inherited model', async t => {
  const api = new ConcurrentDraftApi(), path = '/api/projects/p1/drafts/c1';
  api.drafts.set(path,{text:'',attachmentIds:[],routeId:'',revision:0});
  secondThread(api);
  const {root,click,flush} = await setup(t,api);
  api.drafts.set(path,{text:'Salvato nell’altra finestra',attachmentIds:[],routeId:'remote',revision:1});
  click('.history-item[data-conversation-id="other"]'); await flush();
  click('.history-item[data-conversation-id="c1"]'); await flush();
  assert.equal(api.writes.includes(path),false);
  assert.ok(root.querySelector<HTMLButtonElement>('#draft-conflict')!.hidden);
});

test('a concurrent save of identical draft content does not leave a phantom conflict', async () => {
  const api = new ConcurrentDraftApi(), path = '/api/projects/p1/drafts/c1', key = 'p1/c1';
  const sync = new DraftSync(api, () => {}, () => assert.fail('Identical content should not need a comparison'), true);
  await sync.load(key);
  const local = {text:'Stessa richiesta', attachmentIds:[], routeId:'qwen', routing:{strategy:'auto' as const,fallbackRouteIds:[]}};
  sync.change(key, local);
  api.drafts.set(path, {...local, revision:3, routing:{fallbackRouteIds:[],strategy:'auto'}});
  assert.ok(await sync.flush(key));
  assert.equal(api.drafts.get(path).revision,3);
  sync.change(key, {...local,text:'Nuova richiesta'});
  assert.ok(await sync.flush(key));
  assert.equal(api.drafts.get(path).revision,4);
  sync.dispose();
});

for (const native of [false,true]) test(`${native?'VS Code':'Web'} only shows a compact draft comparison in the affected composer and never sends the choice`, async t => {
  const api = new ConcurrentDraftApi(), path = '/api/projects/p1/drafts/c1';
  api.native = native;
  secondThread(api);
  const {root,click,dom,flush} = await setup(t,api);
  const button = root.querySelector<HTMLButtonElement>('#composer .composer-tools #draft-conflict')!;
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  assert.ok(button.hidden);
  api.drafts.set(path,{text:'Altra finestra',attachmentIds:['doc1'],routeId:'remote',revision:2});
  input.value='Testo locale'; input.dispatchEvent(new dom.window.Event('input'));
  await until(() => !button.hidden,'Missing comparison after a concurrent edit');
  assert.equal(button.getAttribute('aria-label'),'Confronta bozze');
  assert.equal(button.type,'button');
  assert.equal(input.value,'Testo locale');
  click('.history-item[data-conversation-id="other"]'); await flush();
  assert.ok(button.hidden);
  click('.history-item[data-conversation-id="c1"]'); await flush();
  click('#draft-conflict');
  const dialog=root.querySelector<HTMLDialogElement>('.draft-comparison[open]')!;
  assert.deepEqual([...dialog.querySelectorAll('textarea')].map(field=>field.value),['Testo locale','Altra finestra']);
  assert.match(dialog.textContent!,/Metodo.md/);
  click('.draft-comparison .dialog-actions button:last-child'); await flush();
  assert.ok(button.hidden);
  assert.equal(input.value,'Altra finestra');
  assert.match(root.querySelector('#attachments-preview')!.textContent!,/Metodo.md/);
  assert.equal(api.calls.some(call=>call.path.endsWith('/messages')),false);
  assert.equal(api.drafts.get(path).revision,2);
});

test('a remote picker-only draft survives refresh, a missing route requires an explicit new selection', async t => {
  const api = new DraftApi();
  api.state.workbenchFeatures = { personalPicker: true };
  api.drafts.set('/api/projects/p1/drafts/c1', {
    text: '', attachmentIds: [], routeId: 'remote', revision: 3, routing: {strategy:'pinned',fallbackRouteIds:[]},
  });
  const { app, root, dom, flush } = await setup(t, api);
  await flush(); await app.refresh();
  assert.match(root.querySelector('#model-label')!.textContent!, /Gemini/);
  api.state.models = api.state.models.filter(model => model.id !== 'remote');
  await app.refresh();
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Attendi conferma'; input.dispatchEvent(new dom.window.Event('input'));
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled, true);
  assert.match(root.querySelector('#composer-next')!.textContent!, /non è disponibile/);
});

test('attachment-only edits are persisted without requiring text input, including removal', async t => {
  const api = new DraftApi(), { root, click, buttonText } = await setup(t, api);
  click('#attach-file'); buttonText('Metodo.md', root.querySelector('dialog')!).click();
  const path = '/api/projects/p1/drafts/c1';
  await until(() => api.drafts.get(path)?.attachmentIds.includes('doc1'), 'Attaching an existing document must save its draft');
  click('#attachments-preview .attachment-remove');
  await until(() => api.drafts.get(path)?.attachmentIds.length === 0, 'Removing the document must save its draft');
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} scopes the picker, draft restoration and submitted attachments to the current chat`, async t => {
  const api = new DraftApi();
  api.native = native;
  secondThread(api);
  const file = api.state.artifacts[0]!;
  api.state.artifacts.push(
    {...file, id:'first', name:'Prima.md', attachmentScope:'chat', conversationId:'c1'},
    {...file, id:'first-copy', name:'Prima.md', attachmentScope:'chat', conversationId:'c1'},
    {...file, id:'other-file', name:'Seconda.md', attachmentScope:'chat', conversationId:'other'},
    {...file, id:'pending', name:'Bozza.md', attachmentScope:'chat', conversationId:'new'},
    {...file, id:'legacy', name:'Esistente.md', attachmentScope:undefined},
    {...file, id:'orphan', name:'Archiviato.md', attachmentScope:undefined},
  );
  api.state.conversations[0]!.messages[0]!.attachmentIds = ['legacy'];
  api.drafts.set('/api/projects/p1/drafts/other', {
    text:'Richiesta nella seconda chat', attachmentIds:['first','pending','legacy','orphan','doc1'], routeId:'qwen', revision:1
  });
  const {root,click,buttonText,dom,flush} = await setup(t, api);
  const options = () => [...root.querySelectorAll('.attachment-dialog[open] .attachment-library button:not(.attachment-open)')].map(button => button.textContent?.trim()).sort();
  click('#attach-file');
  assert.deepEqual(options(), ['Esistente.md','Metodo.md','Prima.md']);
  assert.deepEqual([...root.querySelectorAll('.attachment-library summary')].map(item => item.textContent), ['File di questa chat','File del progetto']);
  const stale = buttonText('Prima.md', root.querySelector('.attachment-library')!);
  click('.history-item[data-conversation-id="other"]'); await flush();
  stale.click();
  assert.deepEqual([...root.querySelectorAll('#attachments-preview .attachment-chip')].map(chip => chip.textContent), ['Metodo.md']);
  click('#attach-file');
  assert.deepEqual(options(), ['Metodo.md','Seconda.md']);
  root.querySelector<HTMLDialogElement>('.attachment-dialog[open]')!.close();
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', {cancelable:true}));
  await flush();
  const sent = api.calls.find(call => call.path === '/api/conversations/other/messages');
  assert.deepEqual(sent?.body.attachmentIds, ['doc1']);
});

const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const screenshot = () => new File([Buffer.from(pixel,'base64')],'',{type:'image/png'});

function paste(input: HTMLElement, files: File[], itemsOnly = false) {
  const event = new input.ownerDocument.defaultView!.Event('paste',{cancelable:true,bubbles:true});
  const items = [{kind:'string', type:'text/plain'}, ...files.map(file=>({kind:'file',type:file.type,getAsFile:()=>file}))];
  Object.defineProperty(event,'clipboardData',{value:{files:itemsOnly ? [] : files,items}});
  input.dispatchEvent(event);
  return event.defaultPrevented;
}

for (const native of [false,true]) test(`${native?'VS Code':'Web'} clipboard images are scoped draft attachments`,async t=>{
  const api = new DraftApi();
  api.native = native;
  const {root,click,dom,flush} = await setup(t,api);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Controlla il layout'; input.dispatchEvent(new dom.window.Event('input'));
  const send = root.querySelector<HTMLButtonElement>('#send')!;
  assert.equal(paste(input,[]),false);
  assert.equal(paste(input,[new File(['testo'],'testo.txt',{type:'text/plain'})]),false);
  assert.equal(paste(input,[screenshot()],native),true);
  assert.ok(send.disabled);
  const submit = () => root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  const sent = () => api.calls.find(call=>call.path === '/api/conversations/c1/messages');
  submit();
  await until(()=>!send.disabled,'Composer did not unlock after pasting');
  assert.equal(sent(),undefined);
  assert.equal(input.value,'Controlla il layout');
  assert.deepEqual(api.calls.filter(c=>c.path==='/api/artifacts').map(c=>c.body),[{
    projectId:'p1',name:'image.png',content:pixel,kind:'attachment',conversationId:'c1',encoding:'base64'
  }]);
  assert.equal(root.querySelector('#attachments-preview .attachment-chip')?.textContent,'image.png');
  click('#attachments-preview .attachment-remove');
  assert.equal(root.querySelector('#attachments-preview .attachment-chip'),null);
  assert.equal(paste(input,[screenshot()]),true);
  await until(()=>!send.disabled,'Second upload did not finish');
  submit(); await flush();
  assert.deepEqual(sent()?.body.attachmentIds,['doc2']);
});

test('pasting images into a rewrite preserves the composer draft and rejects unsupported or oversized batches',async t=>{
  const api = new DraftApi();
  api.state.workbenchFeatures = {messageEditing:true};
  const {root,click,buttonText,flush} = await setup(t,api);
  click('#attach-file'); buttonText('Metodo.md',root.querySelector('dialog')!).click();
  click('.chat-message-edit');
  const input = root.querySelector<HTMLTextAreaElement>('.message-rewrite-dialog textarea')!;
  const error = root.querySelector('.message-rewrite-dialog .form-error')!;
  const save = buttonText('Salva e reinvia');
  paste(input,[new File(['<svg/>'],'unsafe.svg',{type:'image/svg+xml'})]); await flush();
  assert.match(error.textContent!,/PNG/);
  paste(input,[new File([new Uint8Array(5*1024*1024+1)],'large.png')]); await flush();
  assert.match(error.textContent!,/5 MiB/);
  paste(input,Array.from({length:13},screenshot)); await flush();
  assert.match(error.textContent!,/12/);
  assert.equal(api.calls.some(c=>c.path==='/api/artifacts'),false);
  paste(input,[screenshot()]);
  assert.ok(save.disabled);
  await until(()=>!save.disabled,'Paste into rewrite did not finish');
  assert.match(root.querySelector('.rewrite-attachments')!.textContent!,/image\.png/);
  click('.rewrite-remove');
  assert.ok(save.disabled);
  assert.equal(root.querySelector('#attachments-preview .attachment-chip')?.textContent,'Metodo.md');
});

test('VS Code waits for the editor selection before sending and unlocks after an empty reply', async t => {
  const api = new DraftApi();
  api.native=true;
  let requestId='';
  Object.assign(api,{attachSelection(id:string) {requestId=id;}});
  const {root,click,buttonText,dom,flush}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Controlla il codice'; input.dispatchEvent(new dom.window.Event('input'));
  const send=root.querySelector<HTMLButtonElement>('#send')!;
  const request=()=>{
    assert.equal(send.disabled,false);
    click('#attach-file'); buttonText('Allega la selezione di VS Code').click();
    assert.ok(requestId); assert.equal(send.disabled,true);
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    assert.equal(api.calls.some(call=>call.path.endsWith('/messages')),false);
  };
  request();
  api.selection!({requestId,name:'',content:''});
  request();
  api.selection!({requestId,name:'app.ts',content:'export const version=1;'});
  assert.equal(send.disabled,true);
  await flush(); assert.equal(send.disabled,false);
  click('#send'); await flush();
  assert.deepEqual(api.calls.find(call=>call.path.endsWith('/messages'))?.body.attachmentIds,['doc2']);
});

test('a silent editor releases the draft on timeout and a late reply cannot mutate it', async t => {
  const api = new DraftApi();
  api.native=true;
  let requestId='';
  Object.assign(api,{attachSelection(id:string) {requestId=id;}});
  const {root,click,buttonText,dom,flush}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Prima bozza'; input.dispatchEvent(new dom.window.Event('input'));
  const send=root.querySelector<HTMLButtonElement>('#send')!;
  const timeout=dom.window.setTimeout.bind(dom.window);
  let expire:(()=>void) | undefined;
  dom.window.setTimeout=(handler,ms,...args)=>{
    if (ms===15000 && typeof handler==='function') { expire=()=>handler(); return -1; }
    return timeout(handler,ms,...args);
  };
  click('#attach-file'); buttonText('Allega la selezione di VS Code').click();
  assert.ok(send.disabled && requestId && expire);
  expire();
  assert.equal(send.disabled,false);
  assert.match(root.textContent!,/VS Code non ha restituito una selezione/);
  api.selection!({requestId,name:'old.ts',content:'const stale=1;'});
  await flush();
  assert.equal(input.value,'Prima bozza');
  assert.equal(api.calls.some(call=>call.path==='/api/artifacts'),false);
});

test('a late selection from VS Code cannot attach to another chat in the same project', async t => {
  const api = new DraftApi();
  api.native = true;
  secondThread(api);
  const requests: { type:string; requestId?:string }[] = [];
  const {root,dom,click,buttonText,flush} = await setup(t,api,win => {
    const bridge = createNativeApi(win, {postMessage: (message: any) => requests.push(message)});
    Object.assign(api, {attachSelection:bridge.attachSelection, onSelection:bridge.onSelection});
    t.after(() => bridge.dispose?.());
  });
  const request = () => {
    click('#attach-file');
    buttonText('Allega la selezione di VS Code').click();
    const message = requests.pop();
    assert.equal(message?.type,'attachSelection');
    assert.ok(message?.requestId);
    return message.requestId;
  };
  const select = (requestId:string, name:string) => dom.window.dispatchEvent(new dom.window.MessageEvent('message',
    {data:{type:'selection',requestId,name,content:'Testo selezionato'}}));
  const previous = request();
  click('.history-item[data-conversation-id="other"]'); await flush();
  const active = request();
  assert.notEqual(active,previous);
  select(previous, 'Vecchio.md');
  await flush();
  assert.equal(api.calls.some(call => call.path === '/api/artifacts'),false);
  assert.equal(root.querySelector('#attachments-preview .attachment-chip'),null);
  select(active, 'Corrente.md');
  await flush();
  assert.equal(api.calls.find(call => call.path === '/api/artifacts')?.body.conversationId,'other');
  assert.match(root.querySelector('#attachments-preview')!.textContent!,/Corrente\.md/);
  select(active, 'Corrente.md');
  await flush();
  assert.equal(api.calls.filter(call => call.path === '/api/artifacts').length,1);
});

test('a VS Code selection is bound to the exact edit dialog, including cancellation during upload', async t => {
  const gate = deferred();
  let started = false, request = '';
  class UploadApi extends DraftApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (method === 'POST' && path === '/api/artifacts') { started = true; await gate.promise; }
      return super.request<T>(method, path, body);
    }
    attachSelection(id:string) { request = id; }
  }
  const api = new UploadApi();
  api.native = true;
  api.state.workbenchFeatures = {messageEditing:true};
  api.state.conversations[0]!.messages[0]!.attachmentIds = ['doc1'];
  const {root,click,buttonText,flush} = await setup(t,api);
  const select = () => {
    click('.rewrite-attach');
    buttonText('Allega la selezione di VS Code').click();
    assert.ok(request);
    assert.ok(buttonText('Salva e reinvia').disabled);
    return request;
  };
  const respond = (requestId:string, name:string) => {
    const selection = {requestId,name,content:name ? 'Riga selezionata' : ''};
    api.selection!(selection);
  };
  click('.chat-message-edit');
  click('.rewrite-remove');
  const first = select();
  respond(first,'');
  assert.equal(buttonText('Salva e reinvia').disabled,false);
  assert.match(root.querySelector('.message-rewrite-dialog .form-error')!.textContent!,/Seleziona/);
  const second = select();
  respond(first,'Stale.md');
  assert.equal(started,false);
  respond(second,'Old.md');
  await until(()=>started,'Selection was not uploaded');
  assert.equal(buttonText('Salva e reinvia').disabled,true);
  root.querySelector<HTMLDialogElement>('.message-rewrite-dialog[open]')!.close();
  click('.chat-message-edit');
  gate.resolve(); await flush();
  const dialog=root.querySelector<HTMLDialogElement>('.message-rewrite-dialog[open]')!;
  assert.match(dialog.textContent!,/Metodo\.md/);
  assert.doesNotMatch(dialog.textContent!,/Old\.md/);
  assert.equal(buttonText('Salva e reinvia').disabled,true);
  click('.rewrite-remove');
  const third=select();
  respond(third,'New.md'); await flush();
  assert.match(dialog.textContent!,/New\.md/);
  assert.equal(buttonText('Salva e reinvia').disabled,false);
  assert.equal(root.querySelector('#attachments-preview .attachment-chip'),null);
  assert.equal(api.calls.some(call=>call.path.endsWith('/rewrite')),false);
  assert.deepEqual(api.state.conversations[0]!.messages[0]!.attachmentIds,['doc1']);
});

test('upload completion remains attached to its original thread after switching project', async t => {
  const gate = deferred(); let started = false;
  class UploadApi extends DraftApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (method === 'POST' && path === '/api/artifacts') { started = true; await gate.promise; }
      return super.request<T>(method, path, body);
    }
  }
  const api = new UploadApi(); secondThread(api, true);
  const { root, click, flush } = await setup(t, api);
  api.selection!({ name: 'change.md', content: 'Constraints for first RC only' });
  await until(() => started, 'Upload was not started');
  click('#project-select'); click('.working-folder-picker [data-start-project="p2"]');
  gate.resolve(); await flush();
  await until(() => !!api.drafts.get('/api/projects/p1/drafts/c1')?.attachmentIds.includes('doc2'), 'Original draft did not retain uploaded document');
  assert.equal(root.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId, 'p2');
  assert.equal(root.querySelectorAll('#attachments-preview .attachment-chip').length, 0, 'Another RC must not inherit the uploaded attachment');
});

for (const native of [false,true]) test(`${native?'VS Code':'Web'} opens an authorized new thread and preserves typed text while its catalog refresh is pending`, async t => {
  const gate = deferred();
  t.after(gate.resolve);
  class NewChatApi extends FixtureApi {
    created = false;
    indexing = false;
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (method === 'POST' && path === '/api/conversations') this.created = true;
      if (this.created && path === '/api/bootstrap') { this.indexing = true; await gate.promise; }
      return super.request<T>(method, path, body);
    }
  }
  const api = new NewChatApi();
  api.native = native;
  const { root, click, dom, app } = await setup(t, api);
  click('#new-conversation');
  await until(() => api.indexing, 'Creation has not returned');
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  assert.equal(dom.window.document.activeElement, input);
  assert.equal(root.querySelector('#messages [data-message-id]'), null);
  assert.equal(root.querySelector('[data-conversation-id="c2"]')?.getAttribute('aria-current'),'true');
  input.value = 'Prima bozza';
  input.dispatchEvent(new dom.window.Event('input'));
  gate.resolve();
  await app.refresh();
  assert.equal(input.value,'Prima bozza');
  assert.equal(root.querySelectorAll('.history-item[data-conversation-id="c2"]').length,1);
});

test('late creation of a conversation does not steal a newer thread selection', async t => {
  const gate = deferred(); let started = false;
  class NewChatApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (method === 'POST' && path === '/api/conversations') { started = true; await gate.promise; }
      return super.request<T>(method, path, body);
    }
  }
  const api = new NewChatApi(); secondThread(api);
  const { root, click, flush } = await setup(t, api);
  click('#new-conversation'); await until(() => started, 'Creation was not started');
  click('[data-conversation-id="other"]'); gate.resolve(); await flush();
  await until(() => api.state.conversations.some(chat => chat.id === 'c2'), 'New conversation was not created');
  assert.equal(root.querySelector('[data-conversation-id="other"]')?.getAttribute('aria-current'), 'true');
  assert.equal(root.querySelector('.conversation')?.getAttribute('aria-label'), 'Conversazione · Altra RC');
});

class WindowApi extends FixtureApi {
  windowedHistory = true;
  pageSize = 10;
  cursors: number[] = [];
  gate?: { before: number; value: ReturnType<typeof deferred> };
  started = false;
  constructor() {
    super();
    this.state.conversations[0]!.messages = Array.from({ length: 120 }, (_, i) => ({ id: `m${i}`, role: 'user', text: `Message ${i}`, createdAt: now }));
  }
  override async request<T>(method: string, path: string, body?: any): Promise<T> {
    if (path.startsWith('/api/bootstrap?')) {
      this.calls.push({ method, path, body });
      const result: Bootstrap = structuredClone(this.state);
      result.chatArchive = { ids: result.conversations.map(c => c.id), totals: { p1: result.conversations.length } };
      for (const chat of result.conversations) { chat.messageWindow = { before: chat.messages.length, total: chat.messages.length }; chat.messages = []; }
      return result as T;
    }
    const match = /^\/api\/conversations\/c1\/window(?:\?before=(\d+)(?:&limit=(\d+))?)?$/.exec(path);
    if (match) {
      const chat = structuredClone(this.state.conversations[0]!);
      const before = Number(match[1] ?? chat.messages.length), start = Math.max(0, before - Math.min(this.pageSize,Number(match[2] ?? 10))), total = chat.messages.length;
      this.cursors.push(before);
      chat.messages = chat.messages.slice(start, before); chat.messageWindow = { total, before: start };
      if (this.gate?.before === before) { this.started = true; await this.gate.value.promise; }
      return chat as T;
    }
    return super.request<T>(method, path, body);
  }
}

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} opens ten messages, prepends ten without a jump and starts fresh on return`, async t => {
  const api = new WindowApi(); api.native = native;
  secondThread(api);
  const { root, app, click } = await setup(t, api, undefined, '#view=control&project=p1&conversation=c1');
  const log = root.querySelector<HTMLElement>('#messages')!;
  const ids = () => Array.from(log.querySelectorAll<HTMLElement>('[data-message-id]'), el => el.dataset.messageId);
  assert.deepEqual(ids(), Array.from({length:10}, (_,i) => 'm'+(110+i)));
  Object.defineProperties(log, {
    clientHeight: {value:350},
    scrollHeight: {get: () => ids().length * 40},
  });
  await app.refresh();
  log.scrollTop = 0;
  const anchor = log.querySelector<HTMLElement>('[data-message-id=m110]')!;
  anchor.getBoundingClientRect = () => {
    const top = ids().indexOf('m110') * 40 - log.scrollTop;
    return { top, bottom: top+40 } as DOMRect;
  };
  click('.history-more');
  await until(() => ids().length === 20, 'The previous ten messages did not arrive');
  assert.equal(anchor.getBoundingClientRect().top, 0);
  assert.deepEqual(api.cursors, [120,110]);
  click('.history-more');
  await until(() => ids().length === 30, 'The third page did not arrive');
  assert.equal(ids()[0], 'm90');
  await app.refresh(); assert.equal(ids().length, 30);
  click('[data-conversation-id="other"]'); click('[data-conversation-id="c1"]');
  assert.equal(ids().length, 10);
  assert.equal(ids()[0], 'm110');
  click('.history-more');
  assert.equal(ids().length, 20);
  assert.deepEqual(api.cursors, [120,110,100], 'Cached earlier turns should not be requested again');
});

test('byte-limited single-message responses fill only the requested ten rows, with a shorter final page', async t => {
  const api = new WindowApi(); api.pageSize = 1;
  api.state.conversations[0]!.messages.length = 23;
  const { root, click, app } = await setup(t, api);
  const count = () => root.querySelectorAll('#messages [data-message-id]').length;
  await until(() => count() === 10, 'The first page stopped at the byte ceiling');
  assert.equal(api.cursors.length,10);
  click('.history-more');
  await until(() => count() === 20, 'The second page did not fill');
  await app.refresh(); assert.equal(count(),20);
  click('.history-more');
  await until(() => count() === 23, 'The final page did not arrive');
  assert.deepEqual(api.cursors,Array.from({length:23},(_,i) => 23-i));
  assert.equal(root.querySelector('.history-more'),null);
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} reconciles early frames, preview withdrawal and the verified answer`, async t => {
  const api = new WindowApi(); api.native = native;
  const { root, app, dom } = await setup(t, api);
  const chat = api.state.conversations[0]!, run = { ...runFixture(), mode: 'chat' as const };
  api.state.runs.push(run);
  chat.messages.push({ id: 'early', role: 'assistant', text: '', status: 'streaming', runId: run.id, createdAt: now });
  const blocked = deferred();
  t.after(blocked.resolve);
  api.gate = { before: chat.messages.length, value: blocked };
  const page = app.refresh();
  await until(() => api.started, 'Missing page request');
  const body = () => root.querySelector('[data-message-id=early] .message-body')?.textContent || '';
  const frame = (delta: string, offset: number, extra = {}) => api.emit({type:'message.delta', runId:run.id,
    projectId:'p1', ownerId:undefined, data:{messageId:'early', delta, offset, ...extra}});
  const paint = () => new Promise(resolve => dom.window.requestAnimationFrame(resolve));
  frame('Ritirato', 0, {preview:true});
  frame('', 0, {discardPreview:true});
  frame('Prima', 0, {preview:true});
  frame(' parte', 5, {preview:true});
  assert.equal(body(), '', 'The authorized page must arrive before rendering');
  blocked.resolve(); await page;
  assert.equal(body(), 'Prima parte');
  frame(' parte', 5, {preview:true});
  frame(' completa', 11, {preview:true});
  await paint();
  assert.equal(body(), 'Prima parte completa');
  frame('', 0, {discardPreview:true});
  await paint();
  assert.match(body(), /Preparazione della risposta/);
  frame('Riepilogo provvisorio', 0, {preview:true});
  frame('Risposta verificata', 0, {committed:true});
  await paint();
  assert.equal(body(), 'Risposta verificata');
  const reply = chat.messages.at(-1)!;
  reply.status = 'complete'; reply.text = 'Testo finale';
  chat.updatedAt = new Date(Date.parse(now) + 1000).toISOString();
  await app.refresh();
  frame('Tardivo', 0, {committed:true});
  frame(' extra', 12);
  await paint();
  assert.equal(body(), 'Testo finale');
});

test('a stream gap reloads the same transcript revision and uses only the authorized prefix', async t => {
  const api = new WindowApi(), run = {...runFixture(), mode:'chat' as const};
  const chat = api.state.conversations[0]!;
  api.state.runs.push(run);
  chat.messages.push({id:'answer', role:'assistant', runId:run.id, text:'In', status:'streaming', createdAt:now});
  const {root,app} = await setup(t,api);
  const body = () => root.querySelector('[data-message-id=answer] .message-body')?.textContent;
  const event = {type:'message.delta',projectId:'p1',runId:run.id,data:{messageId:'answer',delta:' finale',offset:6}};
  for (const mismatch of [{ownerId:'other'}, {runId:'other'}, {projectId:'other'}])
    api.emit({...event,...mismatch,data:{messageId:'answer',delta:'riservato',offset:2}});
  api.emit(event);
  assert.equal(body(), 'In');
  chat.messages.at(-1)!.text = 'Inizio';
  await app.refresh();
  assert.equal(body(), 'Inizio finale');
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} loads an accepted turn and unlocks Stop independently of a slow draft save`, async t => {
  const post = deferred(), draft = deferred(), index = deferred();
  t.after(() => { post.resolve(); draft.resolve(); index.resolve(); });
  class SlowDraft extends WindowApi {
    submitted = 0;
    saving = false;
    indexing = false;
    reading = false;
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path.includes('/drafts/')) {
        if (method === 'PUT') { this.saving = true; await draft.promise; }
        return {text:'', attachmentIds:[], routeId:'qwen', revision: method === 'PUT' ? 1 : 0} as T;
      }
      if (path.endsWith('/messages')) {
        this.submitted++;
        await post.promise;
        const run = {...runFixture(),mode:'chat' as const,sourceMessageId:'sent'};
        this.state.runs.push(run);
        this.state.conversations[0]!.messages.push(
          {id:'sent',role:'user',text:body.text,runId:run.id,createdAt:now},
          {id:'pending',role:'assistant',text:'',status:'streaming',runId:run.id,createdAt:now});
        return run as T;
      }
      if (this.submitted && path.startsWith('/api/bootstrap?')) { this.indexing = true; await index.promise; }
      if (path.endsWith('/c1/window')) this.reading = true;
      return super.request<T>(method, path, body);
    }
  }
  const api = new SlowDraft(); api.native = native;
  const {root, dom} = await setup(t, api);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Controlla il progetto';
  input.dispatchEvent(new dom.window.Event('input'));
  const send = () => root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  send(); send();
  assert.equal(api.submitted, 1);
  assert.ok(root.querySelector('#send[aria-busy=true]:disabled'));
  assert.equal(input.value, '');
  assert.equal(root.querySelectorAll('.message.user[data-outgoing]').length,1);
  assert.equal(root.querySelector('.message.user[data-outgoing] .message-body')?.textContent,'Controlla il progetto');
  const frame=(delta:string,offset:number,extra={})=>api.emit({type:'message.delta',projectId:'p1',
    runId:'r1',data:{messageId:'pending',offset,delta,...extra}});
  const body=()=>root.querySelector('[data-outgoing=assistant] .message-body')?.textContent;
  frame('Inizio',0,{preview:true});
  assert.equal(body(),undefined,'Unconfirmed frames must wait for the owner and run binding');
  post.resolve();
  await until(() => api.indexing && api.saving && api.reading, 'Index, visible page and draft must start in parallel');
  assert.equal(input.value, '');
  assert.equal(root.querySelector('[data-message-id=sent]'), null, 'Wait for authorized index');
  assert.equal(body(),'Inizio');
  assert.ok(root.querySelector('#stop:enabled:not([hidden])'));
  frame('',0,{discardPreview:true});
  await until(()=>!body()?.includes('Inizio'),'Withdrawn preview is still visible');
  frame(' parte',5);
  frame('Prima',0);
  await until(()=>body()==='Prima parte','Stream stalled behind the index');
  input.value = 'Seguito'; input.dispatchEvent(new dom.window.Event('input'));
  index.resolve();
  await until(() => !!root.querySelector('[data-message-id=pending]'), 'Visible turn blocked by draft save');
  assert.ok(root.querySelector('#stop:enabled:not([hidden])'));
  assert.equal(root.querySelector('#send[aria-busy]'), null);
  assert.equal(root.querySelectorAll('[data-outgoing]').length,0);
  assert.equal(root.querySelectorAll('[data-message-id=sent]').length,1);
  assert.equal(root.querySelector('[data-message-id=pending] .message-body')?.textContent,'Prima parte');
  draft.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(input.value, 'Seguito');
  assert.equal(api.submitted, 1);
});

test('a send during an older bootstrap gets a fresh index and rejects a superseded parallel page', async t => {
  const older = deferred();
  t.after(older.resolve);
  class RacingWindow extends WindowApi {
    delayOnce = false;
    prefetched = false;
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (this.delayOnce && path.startsWith('/api/bootstrap?')) {
        this.delayOnce = false;
        const snapshot = await super.request<T>(method, path, body);
        await older.promise;
        return snapshot;
      }
      if (path.endsWith('/messages')) {
        this.state.conversations[0]!.messages.push({id:'fresh', role:'user', text:body.text, createdAt:now});
      }
      if (path.endsWith('/c1/window')) {
        this.prefetched = true;
        const page = await super.request<Conversation>(method, path, body);
        page.historyRevision = 777;
        page.messages.at(-1)!.text = 'Unrelated revision';
        return page as T;
      }
      return super.request<T>(method, path, body);
    }
  }
  const api = new RacingWindow();
  const {root, dom, app} = await setup(t, api);
  api.delayOnce = true;
  const refreshing = app.refresh();
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Il turno confermato';
  input.dispatchEvent(new dom.window.Event('input'));
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  assert.equal(input.value,'');
  await until(() => api.prefetched, 'Send must be acknowledged independently of the old refresh');
  assert.equal(api.prefetched, true, 'An older refresh must not delay reading the accepted transcript');
  assert.equal(root.querySelector('[data-message-id=fresh]'),null, 'A prefetched transcript must wait for the fresh index');
  older.resolve(); await refreshing;
  await until(() => !!root.querySelector('[data-message-id=fresh]'), 'Lost the accepted turn behind a stale snapshot');
  assert.equal(api.prefetched, true);
  assert.match(root.querySelector('[data-message-id=fresh]')!.textContent!, /Il turno confermato/);
  assert.doesNotMatch(root.textContent!, /Unrelated revision/);
});

test('branch selection can page back to the first message and keeps the selected anchor when loading earlier turns', async t => {
  const api = new WindowApi();
  api.state.conversations[0]!.messages.at(-1)!.status = 'streaming';
  const {root,click,dom} = await setup(t,api);
  click('#chat-options'); click('#branch-thread');
  const select = root.querySelector<HTMLSelectElement>('.branch-dialog select[name=messageId]')!;
  assert.equal(select.value,'m118');
  assert.equal(select.querySelector('option[value=m119]'),null);
  assert.match(root.querySelector('.branch-preview')!.textContent!,/da 1 a 119/);
  click('.branch-earlier');
  await until(() => !!select.querySelector('option[value=m100]'),'Second page did not reach the branch picker');
  assert.equal(select.value,'m118');
  for (let cursor = 90; cursor >= 0; cursor -= 10) {
    click('.branch-earlier');
    await until(() => !!select.querySelector('option[value=m'+cursor+']'),'Missing turn at '+cursor);
  }
  select.value='m0'; select.dispatchEvent(new dom.window.Event('change'));
  assert.match(root.querySelector('.branch-preview')!.textContent!, /primo messaggio.*Message 0/);
  assert.equal(root.querySelector<HTMLElement>('.branch-earlier')!.hidden,true);
});

test('a newly created branch appears in the cached Home and sidebar history', async t => {
  class PagedHistory extends WindowApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path.startsWith('/api/conversations?')) {
        return {items:structuredClone(this.state.conversations),nextCursor:null,total:this.state.conversations.length} as T;
      }
      if (path.startsWith('/api/conversations/branch-1/window')) return structuredClone(this.state.conversations.find(chat=>chat.id==='branch-1')) as T;
      return super.request<T>(method,path,body);
    }
  }
  const api = new PagedHistory();
  api.state.workbenchFeatures={workspaceGit:true,catalogRefresh:true,conversationPaging:true,projectJourney:true};
  const {root,click,flush} = await setup(t,api);
  click('#chat-options'); click('#branch-thread');
  click('.branch-dialog button[type=submit]'); await flush();
  assert.ok(root.querySelector('#history [data-conversation-id="branch-1"]'));
  click('#open-home'); click('#native-start [data-start-project="p1"]');
  assert.ok(root.querySelector('#home-history [data-conversation-id="branch-1"]'));
  click('#home-history [data-conversation-id="branch-1"]'); await flush();
  assert.match(root.querySelector('#chat-branch-origin')!.textContent!,/Portale distribuito/);
});

test('branch origin resolves an authorized off-page parent and focuses the specific message across history windows', async t => {
  class OffPageParent extends WindowApi {
    inaccessible = false;
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path.startsWith('/api/bootstrap?')) {
        const result = structuredClone(this.state);
        result.chatArchive = {ids:this.inaccessible ? ['child'] : ['child','c1'],totals:{p1:this.inaccessible ? 1 : 2}};
        result.conversations = result.conversations.filter(chat=>chat.id==='child');
        return result as T;
      }
      return super.request<T>(method,path,body);
    }
  }
  const api = new OffPageParent(), parent = api.state.conversations[0]!;
  api.state.conversations.push({...parent,id:'child',title:'Variante',messages:parent.messages.slice(0,4),
    branch:{conversationId:parent.id,messageId:'m3',messageNumber:4,createdAt:now}});
  const {root,click,dom,app} = await setup(t,api,undefined,'#view=control&project=p1&conversation=child');
  assert.match(root.querySelector('#chat-branch-origin')!.textContent!,/messaggio 4/);
  click('#chat-branch-origin button');
  await until(()=>dom.window.document.activeElement?.getAttribute('data-message-id')==='m3','Source message not focused');
  assert.equal(root.querySelector('.conversation')?.getAttribute('aria-label'),'Conversazione · Portale distribuito');
  click('[data-conversation-id="child"]');
  api.inaccessible=true;
  await app.refresh();
  assert.equal(root.querySelector('#chat-branch-origin button'),null);
  assert.equal(root.querySelector('#chat-branch-origin')!.textContent,'Conversazione di origine non disponibile');
  assert.ok(root.querySelector('#messages [data-message-id=m3]'));
});

test('an earlier-message page is applied when a bootstrap replaces the conversation object in flight', async t => {
  const api = new WindowApi(), { root, app, buttonText } = await setup(t, api);
  api.gate = { before: 110, value: deferred() };
  buttonText('Carica i 10 messaggi precedenti').click(); await until(() => api.started, 'Earlier page was not requested');
  await app.refresh(); api.gate.value.resolve();
  await until(() => !!root.querySelector('[data-message-id="m100"]'), 'The page was lost after concurrent bootstrap');
  assert.ok(root.querySelector('[data-message-id="m119"]'));
});

test('new canonical messages preserve the already expanded contiguous history', async t => {
  const api = new WindowApi(), { root, app, buttonText } = await setup(t, api);
  buttonText('Carica i 10 messaggi precedenti').click();
  await until(() => !!root.querySelector('[data-message-id="m100"]'), 'History did not expand');
  const chat = api.state.conversations[0]!; chat.updatedAt = new Date(Date.now() + 1000).toISOString();
  chat.messages.push({ id: 'm120', role: 'assistant', text: 'New canonical response', createdAt: chat.updatedAt });
  await app.refresh();
  assert.ok(root.querySelector('[data-message-id="m100"]'), 'A new response reset history to its last page');
  assert.ok(root.querySelector('[data-message-id="m120"]'));
});

test('a reconnect bridges missed windows without dropping expanded history or leaking the old revision', async t => {
  const api = new WindowApi(), { root, app, click } = await setup(t, api);
  const ids = () => Array.from(root.querySelectorAll<HTMLElement>('#messages [data-message-id]'), el => el.dataset.messageId);
  click('.history-more');
  await until(() => ids().length === 20, 'History did not expand');
  const chat = api.state.conversations[0]!;
  for (let i=120; i<142; i++) chat.messages.push({ id:'m'+i, role:'user', text:'Message '+i, createdAt:now });
  await app.refresh();
  assert.deepEqual(ids(), Array.from({length:42},(_,i) => 'm'+(100+i)));
  assert.deepEqual(api.cursors,[120,110,142,132,122]);
  chat.historyRevision = 1;
  chat.messages.length = 18;
  await app.refresh();
  assert.deepEqual(ids(), Array.from({length:10},(_,i) => 'm'+(8+i)));
});

test('an earlier page arriving during a new tail request joins the refreshed transcript exactly once', async t => {
  const api = new WindowApi(), { root, app, click } = await setup(t, api);
  const earlier = deferred(), latest = deferred();
  t.after(earlier.resolve); t.after(latest.resolve);
  api.gate = { before:110, value:earlier };
  click('.history-more');
  await until(() => api.started,'Earlier read did not start');
  api.started = false;
  api.gate = { before:121, value:latest };
  api.state.conversations[0]!.messages.push({ id:'m120', role:'assistant', text:'New answer', createdAt:now });
  const refreshing = app.refresh();
  await until(() => api.started,'Tail read did not start');
  earlier.resolve(); await new Promise(resolve => setImmediate(resolve));
  latest.resolve(); await refreshing;
  const ids = () => Array.from(root.querySelectorAll<HTMLElement>('#messages [data-message-id]'), el => el.dataset.messageId);
  await until(() => ids().length === 21, 'Earlier turns were lost during a tail refresh');
  assert.deepEqual(ids(),Array.from({length:21},(_,i) => 'm'+(100+i)));
  assert.deepEqual(api.cursors,[120,110,121]);
});

test('chat reconnect refreshes canonical messages even if no replayed event follows', async t => {
  const api = new FixtureApi(), { root, app } = await setup(t, api);
  api.connectionListener!(false);
  await new Promise(resolve => setTimeout(resolve, 300)); await app.ready;
  api.state.conversations[0]!.messages[1]!.text = 'Completed while connection was offline';
  api.connectionListener!(true);
  await until(() => root.querySelector('#messages')!.textContent!.includes('Completed while connection was offline'), 'Reconnection left the chat stale');
});

test('an uploaded document finishing after logout cannot reopen the private view or expose its name', async t => {
  const gate = deferred(); let started = false;
  class LogoutApi extends DraftApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (method === 'POST' && path === '/api/artifacts') { started = true; await gate.promise; }
      if (path === '/api/logout') {
        this.state.user = { ...this.state.user, id: 'guest', name: 'Ospite', role: 'viewer' };
        this.state.projects = []; this.state.conversations = []; this.state.artifacts = []; this.state.memories = [];
      }
      return super.request<T>(method, path, body);
    }
  }
  const api = new LogoutApi(), { root, click, flush } = await setup(t, api);
  api.selection!({ name: 'Private-RC-decision.md', content: 'Private source' });
  await until(() => started, 'Upload was not started');
  click('#user-action'); await flush(); gate.resolve(); await flush();
  assert.ok(root.querySelector('.login-dialog'));
  assert.doesNotMatch(root.textContent!, /Private-RC-decision/);
  assert.equal(root.querySelectorAll('#attachments-preview .attachment-chip').length, 0);
});

test('an artifact response authorized before logout cannot reopen its private document afterwards', async t => {
  const gate = deferred(); let started = false;
  class ArtifactApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path === '/api/artifacts/doc1') {
        const response = { ...this.state.artifacts[0], name: 'Private-RC-source.md', content: 'Private artifact contents received after logout' };
        started = true; await gate.promise; return response as T;
      }
      return super.request<T>(method, path, body);
    }
  }
  const api = new ArtifactApi(), { root, click, buttonText, flush } = await setup(t, api);
  click('[data-view="knowledge"]'); buttonText('Allegati e documenti').click(); click('[aria-label="Apri documento"]');
  await until(() => started, 'Artifact read was not started');
  click('#user-action'); await flush(); gate.resolve(); await flush();
  assert.ok(root.querySelector('.login-dialog'));
  assert.doesNotMatch(root.textContent!, /Private artifact contents|Private-RC-source/);
});

test('a changed canonical overlap replaces its old content while preserving compatible earlier history', async t => {
  const api = new WindowApi(), { root, app, buttonText } = await setup(t, api);
  buttonText('Carica i 10 messaggi precedenti').click();
  await until(() => !!root.querySelector('[data-message-id="m100"]'), 'History did not expand');
  const chat = api.state.conversations[0]!; chat.updatedAt = new Date(Date.now() + 1000).toISOString();
  chat.messages[115]!.text = 'Canonical corrected text';
  await app.refresh();
  assert.ok(root.querySelector('[data-message-id="m100"]'));
  assert.match(root.querySelector('[data-message-id="m115"]')!.textContent!, /Canonical corrected text/);
});

test('a malformed history cursor cannot prepend another conversation to the transcript', async t => {
  class CorruptWindowApi extends WindowApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      const result = await super.request<any>(method, path, body);
      if (path.endsWith('/window?before=110')) result.id = 'different-thread';
      return result as T;
    }
  }
  const api = new CorruptWindowApi(), { root, buttonText } = await setup(t, api);
  buttonText('Carica i 10 messaggi precedenti').click();
  await until(() => root.querySelector('#banner')!.textContent!.includes('Cursore storico non valido'), 'Invalid page was not rejected');
  assert.equal(root.querySelectorAll('[data-message-id]').length, 10);
  assert.equal(root.querySelector('[data-message-id="m100"]'), null);
});

test('a remotely saved model-only draft conflicts with a different local selection during initial loading', async () => {
  const api = new DraftApi(), path = '/api/projects/p1/drafts/c1';
  api.drafts.set(path, { text: '', attachmentIds: [], routeId: 'remote', revision: 3 });
  let conflict = false;
  const sync = new DraftSync(api, () => {}, () => { conflict = true; }, true);
  sync.change('p1/c1', { text: 'Local unsent text', attachmentIds: [], routeId: 'qwen' });
  await sync.save('p1/c1');
  assert.equal(conflict, true);
  assert.equal(api.calls.some(call => call.method === 'PUT'), false);
  assert.equal(api.drafts.get(path).routeId, 'remote');
  sync.dispose();
});

test('agent detail keeps keyboard focus and opened attempts while its live task refreshes', async t => {
  const api = new FixtureApi(), run = runFixture();
  run.tasks[1]!.attempts = [{ number: 1, startedAt: now, status: 'failed', error: 'First attempt fixture', evidenceIds: [] } as any];
  api.state.runs.push(run);
  const { root, app, click, buttonText } = await setup(t, api);
  click('[data-task-id="t2"]');
  const details = root.querySelector<HTMLDetailsElement>('#task-detail details[data-detail-section="attempts"]')!;
  details.open = true;
  const context = buttonText('Contesto', root.querySelector('#task-detail')!); context.focus(); context.click();
  assert.equal(root.ownerDocument.activeElement?.textContent, 'Contesto');
  await app.refresh();
  assert.equal(root.ownerDocument.activeElement?.textContent, 'Contesto');
  assert.equal(root.querySelector<HTMLDetailsElement>('#task-detail details[data-detail-section="attempts"]')!.open, true);
  assert.equal(root.querySelector('[data-task-tab="context"]')!.getAttribute('aria-pressed'), 'true');
});

test('the chat visibility button publishes and withdraws in place; a project reader sees a read-only transcript until revocation', async t => {
  class VisibilityApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if(method==='PATCH' && path==='/api/conversations/c1/visibility'){
        this.calls.push({method,path,body});
        const chat=this.state.conversations[0]!;
        assert.equal(body.expectedRevision,chat.visibilityRevision ?? 0);
        chat.visibility=body.visibility;chat.visibilityRevision=body.expectedRevision+1;
        return {visibility:body.visibility} as T;
      }
      return super.request<T>(method,path,body);
    }
  }
  const api=new VisibilityApi();
  api.state.workbenchFeatures={workspaceGit:true,catalogRefresh:true,conversationVisibility:true};
  const {root,click}=await setup(t,api);
  const menu = () => click('#chat-options');
  const control=()=>root.querySelector<HTMLButtonElement>('#conversation-visibility')!;
  menu(); assert.match(control().textContent!,/privat/i);
  click('#conversation-visibility');
  click('dialog[open] .button.primary');
  await until(()=>api.state.conversations[0]?.visibility==='project' && !root.querySelector('dialog[open]'),'Published visibility');
  menu(); assert.match(control().textContent!,/proget|project/i);
  click('#conversation-visibility');click('dialog[open] .button.primary');
  await until(()=>api.state.conversations[0]?.visibility==='private' && !root.querySelector('dialog[open]'),'Withdrew visibility');
  menu(); assert.match(control().textContent!,/privat/i);

  const reader=new VisibilityApi();
  reader.state.workbenchFeatures=api.state.workbenchFeatures;
  reader.state.conversations[0]!.ownerId='colleague';reader.state.conversations[0]!.visibility='project';
  const client=await setup(t,reader);
  assert.match(client.root.querySelector('#messages')!.textContent!,/contesto da mantenere/);
  assert.equal(client.root.querySelector<HTMLElement>('.composer-wrap')!.hidden,true);
  client.click('#chat-options');
  assert.equal(client.root.querySelector('#context-info'),null);
  assert.equal(client.root.querySelector('#branch-thread'),null);
  assert.ok(!reader.calls.some(call=>call.path.includes('/drafts/c1')||call.path.includes('/c1/deliveries')));
  client.click('#conversation-visibility');
  assert.equal(client.root.querySelector('dialog[open] .button.primary'),null);
  reader.state.conversations=[];
  reader.emit({type:'state.changed'});
  await until(()=>!client.root.querySelector('dialog[open]') && !client.root.querySelector('#messages')!.textContent?.includes('contesto da mantenere'),'Revoked chat and dialog disappear');
});

test('bootstrap preserves HTTP errors on HTML responses and cancels a stalled read',async t=>{
  const f=await setup(t);
  const api=createBrowserApi(f.dom.window);
  for(const status of [401,502]) {
    f.dom.window.fetch=async()=>new Response('<html>Private message</html>',{status});
    await assert.rejects(api.request('GET','/api/bootstrap'),error=>error instanceof ApiError && error.status===status && !error.message.includes('Private'));
  }
  t.mock.timers.enable({apis:['setTimeout']});
  f.dom.window.fetch=(_:unknown,options:RequestInit)=>new Promise((_,reject)=>{
    options.signal!.addEventListener('abort',()=>reject(new Error()));
  });
  const result=api.request('GET','/api/bootstrap?threads=index');
  t.mock.timers.tick(20_000);
  await assert.rejects(result,error=>error instanceof ApiError && error.code==='timeout');
});

test('web attachments and message submissions time out without replaying a write',async t=>{
  const {dom}=await setup(t);
  const api=createBrowserApi(dom.window);
  t.mock.timers.enable({apis:['setTimeout']});
  let sent=0,stopped=0;
  dom.window.fetch=(_:unknown,options:RequestInit)=>new Promise((_,reject)=>{
    sent++;
    options.signal!.addEventListener('abort',()=>{stopped++;reject(new Error());});
  });
  const attachment=api.request('POST','/api/artifacts',{name:'sample.txt'});
  const message=api.request('POST','/api/conversations/c1/messages',{text:'hello'});
  t.mock.timers.tick(120_000);
  await assert.rejects(attachment,error=>error instanceof ApiError && error.code==='timeout');
  assert.equal(stopped,1);
  t.mock.timers.tick(180_000);
  await assert.rejects(message,error=>error instanceof ApiError && error.code==='timeout');
  assert.equal(sent,2);
  assert.equal(stopped,2);
});

for(const same of [true,false]) test('session expiry keeps the local draft only for its owner · '+same,async t=>{
  const api=new DraftApi(), {root,app,dom,flush}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='draft before expired session';
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  api.fault=()=>new ApiError('Expired',401);
  await app.refresh();
  assert.equal(input.value,'');
  const form=root.querySelector<HTMLFormElement>('.login-dialog form')!;
  api.fault=undefined;
  if(!same) {
    api.state.user.id='someone';
    api.state.projects[0].ownerId='someone';
    api.state.conversations[0].ownerId='someone';
  }
  form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  await flush(); await flush();
  assert.equal(input.value,same ? 'draft before expired session':'');
  assert.equal(api.calls.some(c=>c.path.endsWith('/messages')),false);
});

test('one multi-file selection refreshes the current chat just once',async t=>{
  const api=new DraftApi(), f=await setup(t,api);
  api.calls.length=0;
  paste(f.root.querySelector<HTMLTextAreaElement>('#message-input')!,Array.from({length:5},screenshot));
  await until(()=>api.calls.some(c=>c.path==='/api/bootstrap'),'no refresh');
  await f.flush();
  assert.equal(api.calls.filter(c=>c.path==='/api/artifacts').length,5);
  assert.equal(api.calls.filter(c=>c.path==='/api/bootstrap').length,1);
  assert.equal(api.calls.filter(c=>c.path.endsWith('/deliveries')).length,1);
});

for (const native of [false,true]) test((native?'VS Code':'Web')+' keeps uploads when a new chat and its file both beat the catalog refresh',async t=>{
  const gate = deferred();
  t.after(gate.resolve);
  class SnapshotApi extends DraftApi {
    pending = false;
    override async request<T>(method:string,path:string,body?:any):Promise<T> {
      const result = await super.request<T>(method,path,body);
      if (path === '/api/conversations' && method === 'POST') this.state.chatArchive!.ids.push('c2');
      if (path === '/api/bootstrap' && this.state.chatArchive!.ids.includes('c2') && !this.pending) {
        this.pending = true;
        await gate.promise; // This immutable index predates the POST /artifacts.
      }
      return result;
    }
  }
  const api = new SnapshotApi();
  api.native = native;
  api.state.chatArchive = {ids:['c1'],totals:{p1:1}};
  const {root,click,dom,app,flush} = await setup(t,api);
  click('#new-conversation');
  await until(()=>api.pending,'New chat not ready');
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Controlla questo file';
  input.dispatchEvent(new dom.window.Event('input'));
  assert.ok(paste(input,[screenshot()]));
  await until(()=>api.drafts.has('/api/projects/p1/drafts/c2'),'Upload should save immediately, independently of refresh');
  const button = () => root.querySelector<HTMLButtonElement>('#attachments-preview .attachment-open');
  assert.equal(button()?.textContent,'image.png');
  assert.deepEqual(api.drafts.get('/api/projects/p1/drafts/c2')?.attachmentIds,['doc2']);
  const chip = button()!;
  chip.focus();
  gate.resolve();
  await app.refresh();
  await flush();
  assert.ok(chip === button(), 'The older snapshot must not replace the attachment control');
  assert.equal(root.querySelector('.attachment-unavailable'),null);
  assert.equal(input.value,'Controlla questo file');
  assert.equal(api.drafts.get('/api/projects/p1/drafts/c1')?.attachmentIds.length ?? 0,0);
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
  click('#send'); await flush();
  assert.deepEqual(api.calls.find(c=>c.path==='/api/conversations/c2/messages')?.body.attachmentIds,['doc2']);
  assert.equal(button(),null);
});

for (const native of [false,true]) test((native?'VS Code':'Web')+' blocks incomplete submissions, rechecks missing files and preserves the draft on failure',async t=>{
  const api = new DraftApi();
  api.native = native;
  const {root,click,buttonText,app,flush,dom} = await setup(t,api);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const send = root.querySelector<HTMLButtonElement>('#send')!;
  const target = '/api/conversations/c1/messages';
  const chip = () => root.querySelector<HTMLButtonElement>('#attachments-preview .attachment-open');
  input.value='Controlla i dati';
  input.dispatchEvent(new dom.window.Event('input'));
  click('#attach-file'); buttonText('Metodo.md',root.querySelector('dialog')!).click();
  const original = chip()!;
  original.focus();
  await app.refresh();
  assert.ok(original === chip() && dom.window.document.activeElement === original);
  const available = api.state.artifacts;
  api.state.artifacts = [];
  await app.refresh();
  assert.ok(send.disabled && root.querySelector('.attachment-unavailable'));
  assert.equal(chip(),null);
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  assert.ok(!api.calls.some(c=>c.path===target));
  input.value += ' più recenti';
  input.dispatchEvent(new dom.window.Event('input'));
  api.state.artifacts = available;
  buttonText('Riprova',root.querySelector('#composer-next')!).click();
  await until(()=>!!chip(),'Missing file was not restored');
  assert.ok(!send.disabled);
  api.fault=(_method,path)=>path===target ? new Error('Offline') : undefined;
  click('#send'); await flush();
  assert.equal(input.value,'Controlla i dati più recenti');
  assert.equal(chip()?.textContent,'Metodo.md');
  assert.deepEqual(api.calls.find(c=>c.path===target)?.body.attachmentIds,['doc1']);
  api.state.artifacts = [];
  await app.refresh();
  click('.attachment-unavailable .attachment-remove');
  assert.equal(send.disabled,false);
  await flush();
  assert.deepEqual(api.drafts.get('/api/projects/p1/drafts/c1')?.attachmentIds,[]);
});

for (const typed of [false,true]) test(`delivery failure protects the sent draft and subsequent input (typing: ${typed})`,async t=>{
  const gate=deferred();
  t.after(gate.resolve);
  class Offline extends WindowApi {
    override async request<T>(method:string,path:string,body?:any):Promise<T> {
      if (path.endsWith('/messages')) { await gate.promise; throw new ApiError('offline',503); }
      return super.request<T>(method,path,body);
    }
  }
  const api=new Offline();
  const {root,dom}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const write=(text:string)=>{input.value=text; input.dispatchEvent(new dom.window.Event('input'));};
  write('Prima bozza');
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  assert.equal(input.value,'');
  if (typed) write('Seconda bozza');
  gate.resolve();
  await until(()=>!root.querySelector('#send[aria-busy]'),'Send did not settle');
  if (typed) {
    assert.equal(input.value,'Seconda bozza');
    const recover=root.querySelector<HTMLButtonElement>('[data-outgoing=user] button')!;
    assert.ok(recover);
    recover.click();
    assert.equal(input.value,'Seconda bozza');
    await until(()=>!recover.disabled,'Recovery must stay available');
    write('');
    recover.click();
  }
  assert.equal(input.value,'Prima bozza');
  assert.equal(root.querySelector('[data-outgoing]'),null);
});

test('a local echo survives refresh only in the sending conversation and never overwrites a repeated draft',async t=>{
  const gate=deferred();
  t.after(gate.resolve);
  class SlowMessage extends DraftApi {
    override async request<T>(method:string,path:string,body?:any):Promise<T> {
      if (path.endsWith('/messages')) await gate.promise;
      return super.request<T>(method,path,body);
    }
  }
  const api=new SlowMessage();
  secondThread(api);
  const {root,dom,click,app}=await setup(t,api);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const write=()=>{input.value='Verifica'; input.dispatchEvent(new dom.window.Event('input'));};
  write();
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  await app.refresh();
  assert.ok(root.querySelector('[data-outgoing=user]'));
  assert.equal(input.value,'');
  click('[data-conversation-id="other"]');
  await until(()=>!root.querySelector('[data-outgoing]'),'Leaked local echo into a second chat');
  assert.equal(input.value,'');
  click('[data-conversation-id="c1"]');
  await until(()=>!!root.querySelector('[data-outgoing=user]'),'Lost pending message');
  assert.equal(input.value,'');
  write();
  gate.resolve();
  await until(()=>!root.querySelector('#send[aria-busy]'),'Send did not settle');
  assert.equal(input.value,'Verifica');
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} repairs a stalled chat read automatically and coalesces events`, async t => {
  const api = new FixtureApi();
  api.native = native;
  api.state.demo = false;
  const { root, app } = await setup(t, api);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const banner = root.querySelector<HTMLElement>('#banner')!;
  const transcript = root.querySelector('#messages')!.textContent;
  let reads = 0;
  api.fault = (method, path) => {
    if (path !== '/api/bootstrap') return;
    assert.equal(method, 'GET');
    if (++reads === 1) return new ApiError('timeout', native ? 499 : 504, native ? 'host_error' : 'timeout');
  };
  await app.refresh();
  for (let i = 0; i < 50; i++) api.emit({ type: 'state.changed' });
  assert.equal(root.querySelector('#messages')!.textContent, transcript);
  assert.equal(banner.hidden, true);
  t.mock.timers.tick(999);
  await app.ready;
  assert.equal(reads, 1);
  t.mock.timers.tick(1);
  await app.ready;
  assert.equal(reads, 2);
  assert.equal(root.querySelector<HTMLElement>('#connection-state')!.hidden, true);
  assert.equal(banner.hidden, true);
  t.mock.timers.tick(60_000);
  await app.ready;
  assert.equal(reads, 2);
});

test('prolonged refresh outages expose a retry, bound retries and stop on disposal', async t => {
  const api = new FixtureApi();
  api.state.demo = false;
  const { root, app, click } = await setup(t, api);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  api.fault = (_, path) => {
    if (path === '/api/bootstrap') { attempts++; return new ApiError('timeout', 504, 'timeout'); }
  };
  await app.refresh();
  for (const delay of [1000, 3000, 10_000, 30_000, 60_000]) {
    t.mock.timers.tick(delay);
    await app.ready;
  }
  assert.equal(attempts, 5);
  assert.match(root.querySelector('#banner')!.textContent!, /Aggiornamento della chat/);
  api.fault = undefined;
  click('.retry-refresh');
  await app.ready;
  assert.equal(root.querySelector<HTMLElement>('#banner')!.hidden, true);
  api.fault = (_, path) => {
    if (path === '/api/bootstrap') { attempts++; return new ApiError('offline', 503); }
  };
  await app.refresh();
  app.dispose();
  t.mock.timers.tick(60_000);
  assert.equal(attempts, 6);
});
