import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { controlRoomShell } from '../web/ui/shell.ts';
import { mountWorkbench } from '../web/workbench.ts';
import { fixture, now } from './fixtures/control-room.ts';
import type { ClientApi } from '../web/api.ts';
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
function setup(t: any, handler?: (method: string, path: string, body?: any) => unknown, restoreLayout = false) {
  const dom = new JSDOM('<!doctype html><html lang="it" data-theme="dark"><body><div id="app"></div></body></html>', { url: 'https://gateway.test/control' });
  const root = dom.window.document.querySelector('#app') as HTMLElement; root.innerHTML = controlRoomShell(24000);
  if (restoreLayout) dom.window.localStorage.setItem('yed1z.workbench.layout.v1', JSON.stringify({
    sidebar: 276, inspector: 320, collapsed: false, inspectorHidden: false, activity: 'explorer',
  }));
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const calls: Array<{method:string;path:string;body:any}> = [], copied: string[] = [], navigated: string[] = [];
  const api: ClientApi = { native: false, subscribe: () => () => {}, copyText: text => copied.push(text), async request(method,path,body) { calls.push({method,path,body}); return await handler?.(method,path,body) as any; } };
  const view = mountWorkbench(root, api, {
    navigate: path => { navigated.push(path); return true; }, refresh() {},
    profile: { openPersonalViews() {}, signOut() {}, roleLabel: role => role },
  });
  const state = fixture(); state.workbenchFeatures = { workspaceGit:true, catalogRefresh:true, serverExplorer:true } as any;
  view.update(state,state.projects[0],'control');
  if (!restoreLayout) root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  t.after(() => { view.dispose(); dom.window.close(); });
  const button = (text:string,parent:ParentNode=root) => { const result=[...parent.querySelectorAll<HTMLButtonElement>('button')].find(item=>item.textContent?.trim()===text); assert.ok(result,`Button: ${text}`); return result; };
  const openServers = () => {
    root.querySelector('#page-view')!.replaceChildren(view.serverRegistry);
    view.update(state, state.projects[0], 'servers');
    view.showServerRegistry();
  };
  return {dom,root,view,state,api,calls,copied,navigated,button,openServers};
}
const listing = {rootPath:'/home/dev/app',path:'/home/dev/app',entries:[{name:'src',path:'/home/dev/app/src',kind:'directory'},{name:'README.md',path:'/home/dev/app/README.md',kind:'file'}],omitted:0};
const servers = {servers:[{id:'srv',label:'Development',kind:'ssh',targetId:'coordinator',rootPath:'/home/dev',canManage:true,canBrowse:true,canBind:true,version:1,memberIds:[],state:'verified',diagnostics:[]}],canManage:true,sshSource:'coordinator'};

test('workbench starts with closed panels and loads a remembered activity when opened', async t => {
  const f = setup(t, () => listing, true);
  await tick();
  const sidebar = f.root.querySelector<HTMLButtonElement>('#wb-toggle-sidebar')!;
  const team = f.root.querySelector<HTMLButtonElement>('#wb-toggle-team')!;
  assert.equal(sidebar.getAttribute('aria-expanded'), 'false');
  assert.equal(team.getAttribute('aria-expanded'), 'false');
  assert.equal(f.root.querySelector('#wb-sidebar-sash')?.getAttribute('aria-valuenow'), '276');
  assert.equal(f.calls.length, 0);
  sidebar.click();
  await tick();
  assert.equal(sidebar.getAttribute('aria-expanded'), 'true');
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0]!.path, /\/api\/projects\/p1\/files/);
});
test('desktop Explorer keeps the chosen path and a compact Open action together across folder changes', async t => {
  const f = setup(t, () => listing, true);
  const paths: string[] = [];
  const first = Promise.withResolvers<'requested'>();
  const windows = 'C:\\Users\\Bianca\\Source\\Long folder name\\Viewer', linux = '/home/artist/Documents/Viewer';
  Object.assign(f.api, { native: true, openDesktopRoot(path: string) {
    paths.push(path);
    return path === windows ? first.promise : Promise.resolve('requested');
  } });
  f.state.workbenchFeatures!.serverConversations = true;
  f.view.update(f.state, undefined, 'control', undefined, undefined, windows);
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  const row = () => f.root.querySelector<HTMLElement>('#wb-context-panel .wb-editor-explorer')!;
  const location = row().querySelector<HTMLElement>('.wb-explorer-path')!;
  assert.equal(location.title, windows);
  assert.equal(location.textContent, windows);
  const open = f.button('Apri', row());
  assert.equal(open.getAttribute('aria-label'), 'Apri in Explorer di VS Code');
  assert.equal(open.title, open.getAttribute('aria-label'));
  open.click();
  assert.ok(open.disabled);
  f.view.update(f.state, undefined, 'control', undefined, undefined, linux);
  first.reject(new Error('Previous folder'));
  await tick();
  assert.equal(f.root.querySelector('#wb-context-panel .wb-error'), null);
  assert.equal(row().querySelector('code')?.textContent, linux);
  open.click();
  f.button('Apri', row()).click();
  assert.deepEqual(paths, [windows, linux]);
  assert.deepEqual(f.calls, []);
});
test('desktop Explorer uses the server toolbar and handles Windows paths, nested actions and refresh entirely in the editor', async t => {
  const f = setup(t, undefined, true);
  const folder = 'C:\\Users\\Bianca\\Source\\Viewer';
  const calls: string[][] = [], opened: string[] = [];
  Object.assign(f.api, {
    native:true, openDesktopTerminal: async () => {},
    openDesktopRoot: async (path:string) => { opened.push(path); return 'requested'; },
    desktopFiles: async (target: {path:string},action:string,relative:string) => {
      assert.equal(target.path,folder);
      calls.push([action,relative]);
      if (action !== 'list') return;
      const path = relative ? folder+'\\'+relative : folder;
      const entry = relative ? {kind:'file',name:'test.ts'} : {kind:'directory',name:'src'};
      return {rootPath:folder,path,entries:[{...entry,path:path+'\\'+entry.name}],omitted:0};
    },
  });
  f.state.workbenchFeatures!.serverConversations = true;
  f.view.update(f.state,undefined,'control',undefined,undefined,folder,'selection');
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  await tick();
  const toolbar = f.root.querySelector('.wb-editor-explorer')!;
  const actions = [...toolbar.querySelectorAll<HTMLButtonElement>('.wb-explorer-actions > button')];
  assert.deepEqual(actions.map(action=>action.title),['Aggiorna file','Nuovo file…','Nuova cartella…','Copia percorso','Apri terminale qui']);
  assert.ok(actions.every(action=>action.querySelector('svg')));
  toolbar.querySelector<HTMLButtonElement>('.wb-explorer-path')!.click();
  actions[3]!.click();
  assert.deepEqual(opened,[folder]);
  assert.deepEqual(f.copied,[folder]);
  f.button('src').click();
  await tick();
  f.button('test.ts').click();
  assert.deepEqual(calls,[['list',''],['list','src'],['open','src/test.ts']]);
  const create = async (value:string) => {
    const form = f.root.querySelector<HTMLFormElement>('dialog[open] .wb-folder-create')!;
    const field = form.querySelector('input')!;
    assert.equal(f.dom.window.document.activeElement,field);
    field.value = value;
    form.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true,bubbles:true}));
    await tick();
    assert.equal(form.isConnected,false);
  };
  f.button('src').dispatchEvent(new f.dom.window.MouseEvent('contextmenu',{bubbles:true}));
  f.button('Nuova cartella…',f.root.querySelector('.wb-context-menu')!).click();
  await create('second');
  assert.ok(calls.some(([type,path])=>type==='directory' && path==='src/second'));
  actions[1]!.click();
  await create('file.txt');
  assert.ok(calls.some(([type,path])=>type==='file' && path==='file.txt'));
  const reads = calls.filter(([action])=>action==='list').length;
  actions[0]!.click();
  await tick();
  assert.ok(calls.filter(([action])=>action==='list').length > reads);
  assert.deepEqual(f.calls,[]);
});
test('VS Code uses only native Explorer from both activity bars and for Windows chat links',async t=>{
  const f=setup(t,undefined,true);
  const folder='C:\\Users\\Ada\\My Projects';
  const project=f.state.projects[0]!,chat=f.state.conversations[0]!;
  delete project.targetId;
  project.editorFolder={host:'desktop',path:folder,device:'a'.repeat(64),deviceRoot:true};
  f.state.workbenchFeatures!.serverConversations=true;
  const target={userId:f.state.user.id,projectId:project.id,conversationId:chat.id,path:folder};
  const calls:unknown[]=[];
  Object.assign(f.api,{
    native:true,
    openIdeSurface:async (surface:string)=>{ calls.push(surface); },
    openChatFile:async (_target:unknown,path:string,line?:number,column?:number,directory?:boolean)=>{
      calls.push([path,line,column,directory]);
    },
    desktopFiles:async ()=>{ calls.push('unexpected desktop listing'); },
  });
  f.view.update(f.state,project,'control',chat.id,undefined,folder);
  const draft=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value='Da conservare';
  await f.view.preloadExplorer();
  for(const button of f.root.querySelectorAll<HTMLButtonElement>('[data-activity="explorer"]')) button.click();
  const origin=f.root.querySelector('button')!;
  await f.view.openChatFile(target,{path:'Assets/hero (2).png'},origin,'m2');
  await f.view.openChatFile(target,{path:'game/play.gd',line:9,column:3},origin,'m2');
  await f.view.openChatFile(target,{path:'game/reports',directory:true},origin,'m2');
  assert.deepEqual(calls,['explorer','explorer',['Assets/hero (2).png',undefined,undefined,undefined],
    ['game/play.gd',9,3,undefined],['game/reports',undefined,undefined,true]]);
  assert.deepEqual(f.navigated,['explorer','explorer']);
  assert.equal(f.root.querySelectorAll('[data-activity="explorer"][aria-pressed="true"]').length,2);
  assert.equal(f.root.querySelector('#shell')!.classList.contains('sidebar-open'),false);
  f.view.update(f.state,project,'explorer',chat.id,undefined,folder);
  const page = f.view.explorerView;
  assert.equal(page.querySelector('h2')?.textContent,'Esplora file in VS Code');
  assert.equal(page.querySelector('.wb-folder-view,#wb-document-tabs'),null);
  f.button('Apri Explorer di VS Code',page).click();
  assert.equal(calls.length,6);
  f.dom.window.document.documentElement.lang='en';
  await tick();
  assert.equal(page.querySelector('h2')?.textContent,'Explore files in VS Code');
  f.button('Open VS Code Explorer',page);
  assert.equal(calls.length,6);
  assert.equal(f.root.querySelector('.wb-file-tree,.wb-explorer-list'),null);
  assert.equal(draft.value,'Da conservare');
  assert.deepEqual(f.calls,[]);
});
test('local terminals follow the displayed chat folder across target and role changes without issuing server shell requests', async t => {
  const f = setup(t, undefined, true);
  const paths: string[] = [];
  const first = Promise.withResolvers<void>();
  const home = '/home/ada', folder = home + '/Repo';
  Object.assign(f.api, {native:true, openDesktopTerminal({path}: {path:string}) {
    paths.push(path);
    return paths.length === 1 ? first.promise : Promise.resolve();
  }});
  f.state.workbenchFeatures!.serverConversations = true;
  f.root.querySelector('#page-view')!.replaceChildren(f.view.terminalView);
  f.view.update(f.state,undefined,'terminal',undefined,undefined,home,'selection');
  await tick();
  const nativeOpen = () => f.view.terminalView.querySelector<HTMLButtonElement>('.wb-terminal-native-open');
  const before = nativeOpen()!;
  before.click();
  assert.equal(before.disabled,true);
  const p = f.state.projects[0]!, chat = f.state.conversations[0]!;
  delete p.targetId;
  p.editorFolder = {host:'desktop',path:home,device:'a'.repeat(64),deviceRoot:true};
  chat.editorChatFolder = {path:folder,workspace:'Repo',directoryIdentity:'one',rootIdentity:'two'};
  f.view.update(f.state,p,'terminal',chat.id,undefined,folder);
  first.reject(new Error('old folder'));
  await tick();
  assert.equal(f.view.terminalView.querySelector('.wb-error'),null);
  assert.equal(f.view.terminalView.querySelector('.wb-terminal-cwd')?.textContent,folder);
  before.click();
  nativeOpen()!.click();
  f.state.user.role='viewer';
  f.view.update(f.state,p,'terminal',chat.id,undefined,folder);
  await tick();
  assert.equal(nativeOpen(),null);
  assert.ok(f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="terminal"]')!.disabled);
  assert.deepEqual(paths,[home,folder]);
  assert.deepEqual(f.calls,[]);
});
test('workbench browses absolute directory responses using relative project API paths; keeps chat draft while previewing files',async t=>{
  const f=setup(t,(_method,path)=>path.includes('/file?')?{path:'/home/dev/app/README.md',content:'<script>not executed</script>\nhello',sha256:'a'.repeat(64),bytes:44}:path.includes('path=src')?{...listing,path:'/home/dev/app/src',parent:'/home/dev/app',entries:[]}:listing);
  await tick(); const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!; input.value='unsent draft';
  f.button('README.md').click(); await tick();
  assert.equal(f.calls.at(-1)?.path,'/api/projects/p1/file?path=README.md&view=explorer');
  assert.equal(f.root.querySelector('.wb-code')?.textContent,'<script>not executed</script>\nhello'); assert.equal(f.root.querySelector('.wb-code script'),null);
  assert.equal(input.value,'unsent draft'); assert.equal(f.root.querySelector('.conversation')?.getAttribute('data-document'),'file');
  f.button('Chat',f.root.querySelector('#wb-document-tabs')!).click(); assert.equal(input.value,'unsent draft');
  f.button('src').click(); await tick(); assert.equal(f.calls.at(-1)?.path,'/api/projects/p1/files?path=src&view=explorer');
});
const previewContent = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const previewImage = {imageMime:'image/gif',content:previewContent,bytes:Buffer.from(previewContent,'base64').length,sha256:'a'.repeat(64)};
test('Explorer opens images on request, supports fit and actual size, and never shows base64 or unverified MIME', async t => {
  const entry = {name:'logo.gif',path:'/home/dev/app/logo.gif',kind:'file'};
  const file = {...previewImage,path:entry.path};
  const f = setup(t,(_method,path) => path.includes('/file?') ? file : {...listing,entries:[entry]});
  await tick();
  assert.equal(f.calls.some(call=>call.path.includes('/file?')),false);
  assert.ok(f.button('logo.gif').querySelector('[data-icon="image"]'));
  f.button('logo.gif').click(); await tick();
  const image = f.root.querySelector<HTMLImageElement>('#wb-file-editor .wb-image-preview img')!;
  assert.equal(image.alt,entry.name);
  assert.equal(image.src,'data:image/gif;base64,'+previewContent);
  const figure = image.closest('figure')!;
  assert.equal(figure.dataset.zoom,'fit');
  f.button('100%',figure).click();
  assert.equal(figure.dataset.zoom,'actual');
  assert.equal(f.button('Adatta',figure).getAttribute('aria-pressed'),'false');
  image.dispatchEvent(new f.dom.window.Event('error'));
  assert.match(figure.textContent!,/danneggiato/);
  file.imageMime = 'image/svg+xml';
  f.button('logo.gif',f.root.querySelector('#wb-context-panel')!).click(); await tick();
  assert.equal(f.root.querySelector('#wb-file-editor img'),null);
  assert.equal(f.root.textContent?.includes(previewContent),false);
});

test('desktop Explorer previews local Windows images before opening a chat, without a gateway file request', async t => {
  const f = setup(t, undefined, true);
  const folder = 'C:\\Users\\Bianca\\Source';
  const calls: string[] = [];
  Object.assign(f.api, {
    native:true, openDesktopTerminal: async () => {}, openDesktopRoot:async () => {},
    desktopFiles:async () => ({rootPath:folder,path:folder,omitted:0,
      entries:[{kind:'file',name:'logo.gif',path:folder+'\\logo.gif'}]}),
    desktopImage:async (_target:unknown,path:string) => {
      calls.push(path);
      return {...previewImage,path};
    },
  });
  f.state.workbenchFeatures!.serverConversations = true;
  f.root.querySelector('#shell')!.setAttribute('data-awaiting-chat','');
  f.view.update(f.state,undefined,'control',undefined,undefined,folder,'selection');
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  await tick();
  f.button('logo.gif').click(); await tick();
  assert.deepEqual(calls,['logo.gif']);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.dom.window.document.querySelector('dialog[open] .wb-image-preview img')?.alt,'logo.gif');
});

test('workbench file context menu copies absolute or relative path and supports keyboard tree navigation',async t=>{
  const f=setup(t,()=>listing);await tick(); const row=f.button('src');
  row.focus();row.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));assert.equal(f.dom.window.document.activeElement?.textContent,'README.md');
  row.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true})); f.button('Copia percorso').click(); assert.equal(f.copied.at(-1),'/home/dev/app/src');
  row.dispatchEvent(new f.dom.window.MouseEvent('contextmenu',{bubbles:true,clientX:100,clientY:100}));f.button('Copia percorso dalla root').click();assert.equal(f.copied.at(-1),'src');
});
test('Explorer shows restricted names and keeps copy and keyboard navigation without opening entries', async t => {
  const entries = [
    {name:'.ssh',kind:'directory',restriction:'protected',icon:'lock',label:'cartella protetta'},
    {name:'.env',kind:'file',restriction:'protected',icon:'lock',label:'file protetto'},
    {name:'alias',kind:'file',restriction:'symlink',icon:'link',label:'collegamento simbolico'},
    {name:'data.sock',kind:'file',restriction:'special',icon:'info',label:'file speciale'},
  ];
  const f = setup(t, () => ({...listing,entries:entries.map(e=>({...e,path:listing.path+'/'+e.name}))}));
  f.state.user.role='operator';
  f.view.update(f.state,f.state.projects[0],'explorer');
  await tick();
  assert.match(f.calls.at(-1)!.path,/view=explorer/);
  const reads = f.calls.length;
  for (const entry of entries) {
    const row = f.button(entry.name);
    assert.equal(row.getAttribute('aria-label'),entry.name+' · '+entry.label+' · solo copia percorso');
    assert.equal(row.hasAttribute('aria-expanded'),false);
    assert.ok(row.querySelector('[data-icon="'+entry.icon+'"]'));
    row.focus();
    row.click();
    row.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    row.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}));
    const menu = f.root.querySelector('.wb-context-menu')!;
    assert.deepEqual([...menu.querySelectorAll('button')].map(b=>b.textContent),['Copia percorso','Copia percorso dalla root']);
    f.button('Copia percorso dalla root',menu).click();
    assert.equal(f.copied.at(-1),entry.name);
    assert.equal(f.dom.window.document.activeElement,row);
  }
  f.button('data.sock').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Home',bubbles:true}));
  assert.equal(f.dom.window.document.activeElement,f.button('.ssh'));
  assert.equal(f.calls.length,reads);
  assert.equal(f.root.querySelector('.wb-file-tree .wb-help'),null);
});
for(const serverMode of [true,false]) test('Explorer file menu confirms a recoverable move, cancels and refreshes the tree and grid in '+(serverMode?'server':'project')+' mode',async t=>{
  const server = {...servers.servers[0]!,rootPath:listing.path,defaultPath:listing.path,kind:'ssh',state:'verified',source:'manual'} as const;
  const entry=listing.entries[1],identity='a'.repeat(64),trashPath=listing.path+'/.yed1z-trash/receipt/'+entry.name;
  const endpoint=serverMode?'/api/workbench/servers/srv/trash':'/api/projects/p1/files/trash';
  const expected=serverMode?entry.path:entry.name;
  let moved=false;
  const f=setup(t,(method,path,body)=>{
    if(path.startsWith(endpoint+'?')) {
      assert.equal(method,'GET');
      assert.equal(new URL(path,'http://fixture').searchParams.get('path'),expected);
      return {...entry,identity};
    }
    if(path===endpoint) {
      assert.equal(method,'POST');
      assert.deepEqual(body,{path:expected,identity});
      moved=true;
      return {path:entry.path,trashPath};
    }
    return {...listing,serverId:'srv',entries:moved?[]:[entry]};
  },true);
  f.state.workbenchFeatures!.serverConversations=serverMode;
  f.root.querySelector('#page-view')!.replaceChildren(f.view.explorerView);
  f.view.update(f.state,serverMode?undefined:f.state.projects[0],'explorer',undefined,serverMode?server:undefined);
  await tick();
  const tree=()=>f.root.querySelector('.wb-file-tree')!,grid=()=>f.root.querySelector('.wb-folder-grid')!;
  const menu=()=>f.root.querySelector('.wb-context-menu')!;
  const modal=()=>f.root.querySelector('dialog.wb-dialog[open]')!;
  f.button(entry.name,tree()).dispatchEvent(new f.dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  f.button('Elimina file…',menu()).click();
  assert.ok(f.button('Sposta nel cestino',modal()).disabled);
  await tick();
  assert.match(modal().textContent!,/\/home\/dev\/app\/README.md/);
  assert.equal(f.dom.window.document.activeElement,f.button('Annulla',modal()));
  f.button('Annulla',modal()).click();
  assert.equal(moved,false);
  f.button(entry.name,grid()).dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}));
  f.button('Elimina file…',menu()).click();
  await tick();
  const submit=f.button('Sposta nel cestino',modal());
  submit.click();
  submit.click();
  await tick();
  assert.equal(f.calls.filter(call=>call.path===endpoint && call.method==='POST').length,1);
  assert.equal(moved,true);
  assert.equal(tree().textContent?.includes(entry.name),false);
  assert.equal(grid().textContent?.includes(entry.name),false);
  f.button('Copia percorso di recupero',modal()).click();
  assert.equal(f.copied.at(-1),trashPath);
});

test('server Explorer does not offer delete to viewers and refuses a changed file during verification',async t=>{
  const server={...servers.servers[0]!,rootPath:listing.path,defaultPath:listing.path,kind:'ssh',state:'verified',source:'manual'} as const;
  const f=setup(t,(_method,path)=>path.includes('/trash?') ? {...listing.entries[1],kind:'directory',identity:'a'.repeat(64)} : {...listing,serverId:'srv'},true);
  f.state.workbenchFeatures!.serverConversations=true;
  f.root.querySelector('#page-view')!.replaceChildren(f.view.explorerView);
  for(const role of ['viewer','admin'] as const) {
    f.state.user.role=role;
    f.view.update(f.state,undefined,'explorer',undefined,server);
    await tick();
    f.button('README.md',f.root.querySelector('.wb-file-tree')!).dispatchEvent(new f.dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    const menu=f.root.querySelector('.wb-context-menu')!;
    if(role==='viewer') {
      assert.equal(menu.querySelector('[data-danger]'),null);
      f.button('Copia percorso',menu).click();
    } else {
      f.button('Elimina file…',menu).click();
      await tick();
      assert.ok(f.button('Sposta nel cestino').disabled);
      assert.match(f.root.querySelector('.wb-error')!.textContent!,/cambiata/);
    }
  }
  assert.equal(f.calls.filter(call=>call.method==='POST').length,0);
});

test('admin Explorer browses read-only paths, never offers mutations and clears previews on a role change', async t => {
  const server = {...servers.servers[0]!,rootPath:listing.path,defaultPath:listing.path,kind:'ssh',state:'verified',source:'manual'} as const;
  const folder = {name:'build',kind:'directory',path:listing.path+'/build'};
  const text = {name:'guide.txt',kind:'file',path:folder.path+'/guide.txt',browseOnly:true};
  const binary = {name:'app.exe',kind:'file',path:folder.path+'/app.exe',browseOnly:true};
  const hidden = {name:'.env',kind:'file',path:folder.path+'/.env',restriction:'protected'};
  let admin = true;
  const f = setup(t, (_method,path) => {
    const query = new URL(path,'http://fixture').searchParams;
    if (path.includes('/file?')) return {...text,content:'Guide',sha256:'a'.repeat(64),bytes:5};
    if (query.get('path')===folder.path) return {...listing,serverId:'srv',path:folder.path,browseOnly:true,entries:[text,binary,hidden]};
    return {...listing,serverId:'srv',entries:[admin ? {...folder,browseOnly:true} : {...folder,restriction:'protected'}]};
  },true);
  f.state.workbenchFeatures!.serverConversations=true;
  f.root.querySelector('#page-view')!.replaceChildren(f.view.explorerView);
  f.view.update(f.state,undefined,'explorer',undefined,server);
  await tick();
  const tree = () => f.root.querySelector('.wb-file-tree')!;
  const grid = () => f.root.querySelector('.wb-folder-grid')!;
  const copyOnly = (row: Element) => {
    row.dispatchEvent(new f.dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    const menu = f.root.querySelector('.wb-context-menu')!;
    assert.deepEqual([...menu.querySelectorAll('button')].map(b=>b.textContent),['Copia percorso','Copia percorso dalla root']);
    f.button('Copia percorso',menu).click();
  };
  for (const root of [tree(),grid()]) {
    const row = f.button('build',root);
    assert.equal(row.getAttribute('aria-label'),'build · cartella · sola lettura');
    assert.equal(row.querySelector('[data-icon="lock"]'),null);
    copyOnly(row);
  }
  f.button('build',grid()).click();
  await tick();
  assert.match(f.root.querySelector('.wb-folder-count')!.textContent!,/Sola lettura/);
  copyOnly(grid());
  assert.equal(f.copied.at(-1),folder.path);
  for (const root of [tree(),grid()]) {
    const restricted = f.button('.env',root);
    assert.equal(restricted.getAttribute('aria-disabled'),'true');
    assert.ok(restricted.querySelector('[data-icon="info"]'));
    copyOnly(restricted);
    copyOnly(f.button('guide.txt',root));
  }
  f.button('app.exe',grid()).click();
  await tick();
  assert.match(f.root.querySelector('.wb-file-location')!.textContent!,/app\.exe/);
  assert.equal(f.calls.filter(call=>call.path.includes('/file?')).length,0);
  f.button('guide.txt',grid()).click();
  await tick();
  assert.equal(f.root.querySelector('#wb-file-editor .wb-code')?.textContent,'Guide');
  assert.ok(f.root.querySelector('.wb-reader-access [data-icon="eye"]'));
  assert.ok(f.calls.every(call=>new URL(call.path,'http://fixture').searchParams.get('view')==='explorer'));
  admin=false;
  f.state.user.role='operator';
  f.view.update(f.state,undefined,'explorer',undefined,server);
  await tick();
  for (const root of [tree(),grid()]) {
    const row=f.button('build',root);
    assert.equal(row.getAttribute('aria-disabled'),'true');
    assert.ok(row.querySelector('[data-icon="lock"]'));
    assert.doesNotMatch(root.textContent!,/guide\.txt/);
  }
  assert.equal(f.root.querySelector('#wb-file-editor .wb-code'),null);
});
test('an older server runner gets a single actionable partial listing message', async t => {
  const f = setup(t, () => ({...listing,entries:[],omitted:15}));
  await tick();
  const tree = f.root.querySelector('.wb-file-tree')!;
  assert.equal(tree.querySelectorAll('.wb-help').length,1);
  assert.match(tree.textContent ?? '',/Aggiorna il runner del server/);
});
test('workbench keeps the file context menu inside the compact sidebar and handles its own Escape', async t => {
  const f = setup(t, () => listing);
  await tick();
  const sidebar = f.root.querySelector('#navigation-sidebar')!;
  sidebar.setAttribute('aria-modal', 'true');
  const file = f.button('README.md');
  file.focus();
  file.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true }));
  const menu = sidebar.querySelector('.wb-context-menu');
  assert.ok(menu);
  let bubbled = false;
  f.root.addEventListener('keydown', () => { bubbled = true; });
  menu.querySelector('button')!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(sidebar.querySelector('.wb-context-menu'), null);
  assert.equal(f.dom.window.document.activeElement, file);
  assert.equal(bubbled, false);
});

test('workbench postpones a queued search when the sidebar is closed and drops it when the activity changes', async t => {
  const f = setup(t, () => listing);
  await tick();
  const sidebar = f.root.querySelector<HTMLButtonElement>('#wb-toggle-sidebar')!;
  const search = f.root.querySelector<HTMLInputElement>('.wb-explorer-list input')!;
  const searches = () => f.calls.filter(call => call.path.includes('/find?'));
  t.mock.timers.enable({ apis: ['setTimeout'] });

  search.value = 'readme';
  search.dispatchEvent(new f.dom.window.Event('input'));
  sidebar.click();
  t.mock.timers.tick(250);
  assert.equal(searches().length, 0);
  await Promise.resolve();
  sidebar.click();
  await Promise.resolve();
  assert.equal(searches().length, 1);
  assert.match(searches()[0]!.path, /q=readme/);
  assert.match(searches()[0]!.path, /view=explorer/);

  search.value = 'stale';
  search.dispatchEvent(new f.dom.window.Event('input'));
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="conversations"]')!.click();
  t.mock.timers.tick(250);
  assert.equal(searches().length, 1);
});

test('workbench discards stale file previews after another selection or navigation', async t => {
  const responses = Array.from({ length: 3 }, () => Promise.withResolvers<unknown>());
  let nextResponse = 0;
  const other = { name: 'other.md', path: '/home/dev/app/other.md', kind: 'file' };
  const f = setup(t, (_method, path) => path.includes('/file?')
    ? responses[nextResponse++]!.promise : { ...listing, entries: [...listing.entries, other] });
  const preview = (name: string) => ({ path: '/home/dev/app/' + name, content: name, sha256: 'a'.repeat(64), bytes: name.length });
  await tick();

  f.button('README.md').click();
  f.button(other.name).click();
  responses[1]!.resolve(preview(other.name));
  await tick();
  responses[0]!.resolve(preview('README.md'));
  await tick();
  assert.equal(f.root.querySelector('.wb-code')?.textContent, other.name);
  assert.deepEqual(f.navigated, ['explorer']);

  f.button('README.md').click();
  f.view.update(f.state, f.state.projects[0], 'settings');
  responses[2]!.resolve(preview('README.md'));
  await tick();
  assert.equal(f.root.querySelector('.wb-code'), null);
  assert.deepEqual(f.navigated, ['explorer']);
});

test('workbench clear drops file content and rejects late directory data from previous identity',async t=>{
  let resolve!:(value:any)=>void; const pending=new Promise(done=>resolve=done);
  const f=setup(t,()=>pending);f.view.clear();resolve(listing);await tick();assert.equal(f.root.querySelector('#wb-context-panel')?.textContent,'');assert.equal(f.root.querySelector('#wb-file-editor')?.textContent,'');assert.equal(f.root.querySelector('#wb-statusbar')?.textContent?.includes('/home/dev'),false);
});
test('workbench folder binding requires server preview and separate confirmation; viewer grant cannot bind',async t=>{
  const child = '/home/dev/app/subfolder';
  const f=setup(t,(method,path)=>path==='/api/workbench/servers'?servers:path.endsWith('/workspace/preview')?{id:'preview',absolutePath:child,relativePath:'app/subfolder',machineIdentity:'machine-sha256:abc'}:path.endsWith('/workspace/bind')?{}:
    new URL(path,'http://fixture').searchParams.get('path')===child?{...listing,path:child,parent:listing.path}:listing);
  await tick();await f.view.openFolderPicker({serverId:'srv',projectId:'p1'});
  const field=f.root.querySelector<HTMLInputElement>('.wb-dialog input[aria-label="Percorso assoluto"]')!;
  field.value=child;
  f.button('Usa questa cartella per il progetto').click();await tick();
  assert.equal(f.calls.some(c=>c.path.endsWith('/workspace/preview')),false);
  assert.equal(field.value,child);
  f.button('Usa questa cartella per il progetto').click();await tick();
  assert.equal(f.calls.filter(c=>c.path.endsWith('/workspace/bind')).length,0); assert.deepEqual(f.calls.find(c=>c.path.endsWith('/workspace/preview'))?.body,{serverId:'srv',path:child});
  f.button('Conferma associazione').click();await tick();assert.deepEqual(f.calls.find(c=>c.path.endsWith('/workspace/bind'))?.body,{previewId:'preview'});
  servers.servers[0].canBind=false;
  await f.view.openFolderPicker({serverId:'srv',projectId:'p1'});assert.equal(f.button('Usa questa cartella per il progetto').disabled,true);servers.servers[0].canBind=true;
});
test('a requested server that became inaccessible cannot browse or create on another machine',async t=>{
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:listing);
  await f.view.openFolderPicker({serverId:'missing',projectId:'p1'});
  assert.match(f.root.querySelector('.wb-dialog')!.textContent!,/Il server selezionato non è disponibile/);
  assert.equal(f.calls.some(call=>call.path.includes('/tree')||call.path.endsWith('/folders')),false);
  assert.equal(f.root.querySelector('.wb-dialog .wb-folder-create'),null);
});
test('a listing for another server cannot enable folder creation even when the paths match',async t=>{
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:{...listing,serverId:'other-host'});
  await f.view.openFolderPicker({serverId:'srv',projectId:'p1'});
  assert.match(f.root.querySelector('.wb-dialog')!.textContent!,/server della cartella non corrisponde/);
  assert.equal(f.button('Nuova cartella').disabled,true);
});

test('the folder-plus control creates a child on the selected server and opens it for binding',async t=>{
  const child='/home/dev/app/Nuova cartella';
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:path.endsWith('/folders')?{path:child}:
    new URL(path,'http://fixture').searchParams.get('path')===child?{...listing,path:child,parent:listing.path,entries:[]}:listing);
  await f.view.openFolderPicker({serverId:'srv',projectId:'p1'});
  const plus=f.button('Nuova cartella') as HTMLButtonElement;
  assert.ok(plus.querySelector('[data-icon="folderPlus"]'));
  plus.click();
  const input=f.root.querySelector<HTMLInputElement>('.wb-folder-create input')!;
  input.value='Nuova cartella';
  f.button('Crea cartella').click();await tick();
  assert.deepEqual(f.calls.find(call=>call.path.endsWith('/folders'))?.body,{parent:'/home/dev/app',name:'Nuova cartella',projectId:'p1'});
  assert.equal(f.root.querySelector<HTMLInputElement>('.wb-dialog input[aria-label="Percorso assoluto"]')?.value,child);
  assert.equal((f.button('Usa questa cartella per il progetto') as HTMLButtonElement).disabled,false);
  assert.equal(f.calls.some(call=>call.path.endsWith('/workspace/bind')),false);
});
test('workbench resize is keyboard operable; bootstrap refresh preserves profile focus and does not list unconfigured projects',async t=>{
  const f=setup(t,()=>listing);await tick();const sash=f.root.querySelector('#wb-sidebar-sash')!;sash.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.equal(sash.getAttribute('aria-valuenow'),'276');
  const summary=f.root.querySelector<HTMLElement>('#wb-profile-menu > summary')!; summary.focus();f.view.update(f.state,f.state.projects[0],'control');assert.equal(f.dom.window.document.activeElement,summary);
  const project={...f.state.projects[0],targetId:undefined,workspace:undefined,id:'new'};const before=f.calls.length;f.view.update({...f.state,projects:[project]},project,'control');await tick();assert.equal(f.calls.length,before);assert.match(f.root.querySelector('#wb-context-panel')?.textContent??'',/Collega una cartella sul server/);
  assert.match(f.dom.window.localStorage.getItem('yed1z.workbench.layout.v1'),/276/);assert.equal(f.dom.window.localStorage.getItem('yed1z.workbench.layout.v1').includes('project'),false);
});
test('workbench verified editor binding rejects mismatched machine before confirmation',async t=>{
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:path.endsWith('/workspace/preview')?{id:'bad',absolutePath:'/home/dev/app',relativePath:'app',machineIdentity:'other-machine',editorMatch:false}:listing);f.api.editorFolder=async()=>({machineIdentity:'editor-machine',path:'/home/dev/app'});await tick();await f.view.bindEditor();
  f.button('Verifica associazione').click();await tick();assert.match(f.root.querySelector('dialog')?.textContent??'',/non corrisponde/);assert.equal(f.calls.some(c=>c.path.endsWith('/workspace/bind')),false);assert.equal([...f.root.querySelectorAll('button')].some(item=>item.textContent==='Conferma associazione'),false);
});

test('workbench does not repaint the Explorer when a server restore completes after navigation', async t => {
  const restore = Promise.withResolvers<unknown>();
  const archived = { ...servers, servers: [{ ...servers.servers[0], state: 'archived' }] };
  const f = setup(t, (method, path) => method === 'PATCH' ? restore.promise : path === '/api/workbench/servers' ? archived : listing);
  f.openServers();
  await tick();
  const archivedServers = f.root.querySelector<HTMLDetailsElement>('.wb-archived-servers')!;
  archivedServers.open = true;
  archivedServers.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
  f.button('Ripristina collegamento').click();
  f.view.update(f.state,f.state.projects[0],'control');
  f.view.serverRegistry.remove();
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  await tick();

  restore.resolve({});
  await tick();
  assert.ok(f.root.querySelector('.wb-file-tree'));
  assert.equal(f.root.querySelector('.wb-server-card'), null);
  assert.equal(f.calls.filter(call => call.path === '/api/workbench/servers').length, 1);
});

test('server sharing separates read access and project binding and preserves hidden existing grants',async t=>{
  const registered={...servers,servers:[{...servers.servers[0],ownerId:'u1',memberIds:['hidden-user']}]};
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?registered:path==='/api/workbench/server-members'?{users:[{id:'u1',name:'Renata',role:'admin'},{id:'u2',name:'Bianca',role:'operator'},{id:'u3',name:'Viewer',role:'viewer'}]}:listing);await tick();f.openServers();await tick();f.root.querySelector<HTMLButtonElement>('.wb-server-card [aria-haspopup=menu]')!.click(); f.button('Condividi server').click();await tick();
  const rows=[...f.root.querySelectorAll('.wb-share-user')];const bianca=rows.find(row=>row.textContent?.includes('Bianca'))!.querySelector('select')!;bianca.value='develop';bianca.dispatchEvent(new f.dom.window.Event('change'));const viewer=rows.find(row=>row.textContent?.includes('Viewer'))!.querySelector('select')!;assert.equal(viewer.querySelector('[value="develop"]'),null);viewer.value='read';viewer.dispatchEvent(new f.dom.window.Event('change'));f.button('Salva accessi').click();await tick();
  assert.deepEqual(f.calls.find(c=>c.method==='PATCH')?.body,{expectedVersion:1,memberIds:['hidden-user','u3'],developerIds:['u2']});
});

test('native editor folder changed after preview refuses bind without submitting stale proof',async t=>{
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:path.endsWith('/workspace/preview')?{id:'good',absolutePath:'/home/dev/app',relativePath:'app',machineIdentity:'editor-machine',editorMatch:true}:listing);let folder='/home/dev/app';f.api.editorFolder=async()=>({machineIdentity:'editor-machine',path:folder});await tick();await f.view.bindEditor();f.button('Verifica associazione').click();await tick();folder='/home/dev/other';f.button('Conferma associazione').click();await tick();assert.equal(f.calls.some(c=>c.path.endsWith('/workspace/bind')),false);assert.match(f.root.querySelector('dialog')?.textContent??'',/cartella dell’editor è cambiata/);
});
test('pending SSH alias provisioning shows identity, root and journal before explicit installation',async t=>{
  const pending={...servers,servers:[{...servers.servers[0],id:'pending',targetId:undefined,sshAlias:'my-dev',state:'pending',canBrowse:false}]};
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?pending:path.endsWith('/provision/preview')?{id:'proof',sshAlias:'my-dev',rootPath:'/home/dev',nodeVersion:'v24.18.0',machineIdentity:'machine-1',journalDirectory:'/home/dev/.local/state/yed1z',runnerDigest:'a'.repeat(64),reusesExistingJournal:true,diagnostics:[]}:listing);await tick();f.openServers();await tick();f.button('Prepara server').click();f.button('Verifica e mostra anteprima').click();await tick();assert.equal(f.calls.some(c=>c.path.endsWith('/provision')),false);assert.match(f.root.querySelector('dialog')?.textContent??'',/journal esistente verrà conservato/);f.button('Installa runner e registra server').click();await tick();assert.deepEqual(f.calls.find(c=>c.path.endsWith('/provision'))?.body,{previewId:'proof'});
});

test('rebinding the same project clears previous workspace file previews and tab keyboard navigation retains focus',async t=>{
  const f=setup(t,(_method,path)=>path.includes('/file?')?{path:'/home/dev/app/README.md',content:'private old workspace',sha256:'a'.repeat(64),bytes:21}:listing);await tick();f.button('README.md').click();await tick();const tabs=f.root.querySelector('#wb-document-tabs')!;f.button('Chat',tabs).click();assert.equal(f.dom.window.document.activeElement?.getAttribute('role'),'tab');f.dom.window.document.activeElement?.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.match(f.dom.window.document.activeElement?.textContent??'',/README/);f.view.update({...f.state,projects:[{...f.state.projects[0],workspace:'different'}]},{...f.state.projects[0],workspace:'different'},'control');assert.equal(f.root.querySelector('#wb-file-editor')?.textContent,'');assert.equal(f.root.querySelector('#wb-document-tabs')?.textContent,'');
});
test('Add server shows coordinator SSH ports, skips registered aliases and imports only the selection',async t=>{
  const list=[
    {alias:'rpc',hostname:'192.0.2.1',username:'dev',port:4444,diagnostics:[]},
    {alias:'gpu',hostname:'192.0.2.1',username:'dev',port:6666,registered:true,diagnostics:[]},
    {alias:'vps',hostname:'host.example',diagnostics:[]},
  ];
  const f=setup(t,(_method,path)=>path==='/api/workbench/ssh/aliases'?{aliases:list,diagnostics:[]}:path.startsWith('/api/workbench/servers')?servers:listing);
  f.openServers();await tick();f.button('Aggiungi server').click();await tick();
  const dialog=f.root.querySelector<HTMLDialogElement>('dialog[open]')!;
  const rows=[...dialog.querySelectorAll<HTMLLabelElement>('label')];
  assert.deepEqual(rows.map(row=>row.textContent),['gpu · dev@192.0.2.1:6666 · Già registrato','rpc · dev@192.0.2.1:4444','vps · host.example:22']);
  assert.ok(rows[0].querySelector('input')!.disabled);
  const apply=f.button('Importa alias selezionati',dialog);
  assert.ok(apply.disabled);rows[1].querySelector('input')!.click();apply.click();await tick();
  assert.deepEqual(f.calls.filter(call=>call.method==='POST').map(call=>[call.path,call.body]),[['/api/workbench/servers/import-coordinator',{aliases:['rpc']}]]);
});

test('SSH aliases needing coordinator review remain selectable as pending metadata without executing SSH',async t=>{
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:path.endsWith('/import/preview')?{aliases:[{alias:'via-bastion',hostname:'server.internal',proxyJump:'bastion',supported:false,diagnostics:['ProxyJump da verificare sul coordinator']}],diagnostics:[]}:listing);await tick();f.openServers();await tick();f.root.querySelector<HTMLButtonElement>('[aria-label="Opzioni server"]')!.click(); f.button('Importa SSH').click();f.root.querySelector<HTMLTextAreaElement>('dialog textarea')!.value='Host via-bastion\n HostName server.internal\n ProxyJump bastion';f.button('Analizza alias').click();await tick();const check=f.root.querySelector<HTMLInputElement>('dialog input[type=checkbox]')!;assert.equal(check.disabled,false);assert.equal(check.checked,false);assert.equal(f.button('Importa alias selezionati').disabled,true);check.checked=true;check.dispatchEvent(new f.dom.window.Event('change'));assert.equal(f.button('Importa alias selezionati').disabled,false);f.button('Importa alias selezionati').click();await tick();assert.deepEqual(f.calls.find(c=>c.path==='/api/workbench/servers/import')?.body.aliases,['via-bastion']);assert.equal(f.calls.some(c=>c.path.includes('/provision')),false);
});

test('choosing another conversation shows chat while retaining file tabs in the same project',async t=>{
  const f=setup(t,(_method,path)=>path.includes('/file?')?{path:'/home/dev/app/README.md',content:'read me',sha256:'a'.repeat(64),bytes:7}:listing);await tick();f.view.update(f.state,f.state.projects[0],'explorer','one');f.button('README.md').click();await tick();assert.equal(f.root.querySelector('.conversation')?.getAttribute('data-document'),'file');f.view.update(f.state,f.state.projects[0],'control','two');assert.equal(f.root.querySelector('.conversation')?.getAttribute('data-document'),'chat');assert.match(f.root.querySelector('#wb-document-tabs')?.textContent??'',/README.md/);
});


test('the SSH settings registry stays open through refresh without adding a sidebar activity',async t=>{
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?servers:listing);await tick();
  f.openServers();await tick();
  assert.equal(f.root.querySelector('[data-activity="remote"]'),null);
  assert.equal(f.root.querySelector('#navigation-sidebar .wb-server-card'),null);
  const card = f.root.querySelector('#page-view .wb-server-card');
  assert.ok(card);
  f.view.update({...f.state},f.state.projects[0],'servers');await tick();
  assert.equal(f.view.serverRegistry.isConnected,true);
  assert.equal(f.root.querySelector('#page-view .wb-server-card'),card);
  assert.equal(f.calls.filter(call => call.path === '/api/workbench/servers').length, 1);
});

test('Connect opens the exact SSH server through the coordinator and previews its authorized files', async t => {
  const first = servers.servers[0];
  const other = { ...first, id: 'another-root', rootPath: '/home/dev/another' };
  const f=setup(t,(_method,path) => {
    if (path==='/api/workbench/servers') return { ...servers, servers: [first, other] };
    if (path.endsWith('/verify')) return {path:'/home/dev/app'};
    if (path.includes('/file?')) return {path:'/home/dev/app/README.md',content:'remote receipt',sha256:'a'.repeat(64),bytes:14};
    return listing;
  });
  f.openServers(); await tick();
  const cards = [...f.root.querySelectorAll('.wb-server-card')];
  assert.deepEqual(cards.map(card=>card.querySelector('code')?.textContent),[other.rootPath,first.rootPath]);
  const selected = f.root.querySelector<HTMLElement>('.wb-server-card[data-server-id="srv"]')!;
  f.button('Apri file',selected).click(); await tick();
  const dialog=f.root.querySelector('.wb-dialog')!;
  const requests=f.calls.filter(call=>call.path.startsWith('/api/workbench/servers/srv/'));
  assert.equal(requests[0]?.method,'POST');
  assert.equal(requests[0]?.path,'/api/workbench/servers/srv/verify');
  assert.match(requests[1]?.path ?? '',/\/srv\/tree\?/);
  assert.doesNotMatch(requests[1]?.path ?? '',/view=explorer/);
  assert.match(dialog.textContent ?? '',/Connesso via SSH/);
  f.button('README.md',dialog).click();await tick();
  assert.equal(dialog.querySelector('pre')?.textContent,'remote receipt');
  assert.equal(f.calls.some(call=>call.path.endsWith('/workspace/bind')),false);
});

test('registry and folder picker present servers in natural order while retaining the requested server',async t=>{
  const registrations = ['Nodo 10','03-EVO','nodo 2','Ábaco'].map((label,index)=>({...servers.servers[0],id:'host-'+index,label}));
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?{...servers,servers:registrations}:listing);
  f.openServers(); await tick();
  assert.deepEqual([...f.root.querySelectorAll('.wb-server-machine .wb-server-name')].map(el=>el.textContent),['03-EVO','Ábaco','nodo 2','Nodo 10']);
  await f.view.openFolderPicker({serverId:'host-0'});
  const server=f.root.querySelector<HTMLSelectElement>('.wb-dialog select[aria-label="Server"]')!;
  assert.deepEqual([...server.options].map(option=>option.value),['host-1','host-3','host-2','host-0']);
  assert.equal(server.value,'host-0');
});


test('management verifies the preferred registered root and keeps each historical root action tied to its own ID',async t=>{
  const primary={...servers.servers[0],machineKey:'machine',label:'Accelerator-GPU',rootPath:'/home/dev'};
  const old={...primary,id:'historical',label:'Old GPU label',rootPath:'/home/dev/workspaces'};
  const checkedAt='2026-03-20T08:15:00Z';
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers'?{...servers,servers:[old,primary]}:path.endsWith('/verify')?{checkedAt}:listing);
  f.openServers(); await tick();
  const rows=f.root.querySelectorAll<HTMLElement>('.wb-server-machine'); assert.equal(rows.length,1);
  const row=rows[0]; assert.equal(row.querySelector('.wb-server-name')?.textContent,'Accelerator-GPU');
  assert.equal(row.textContent?.includes(old.label),false);
  f.button('Verifica collegamento',row).click(); await tick();
  assert.deepEqual(f.calls.filter(call=>call.path.endsWith('/verify')), [{method:'POST',path:'/api/workbench/servers/srv/verify',body:{path:primary.rootPath}}]);
  assert.equal(row.querySelector('time')?.dateTime,checkedAt);
  f.button('Radici registrate',row).click(); await tick();
  const secondary=f.root.querySelector<HTMLElement>('dialog .wb-registration[data-server-id="historical"]'); assert.ok(secondary);
  f.button('Verifica collegamento',secondary).click(); await tick();
  assert.deepEqual(f.calls.at(-1),{method:'POST',path:'/api/workbench/servers/historical/verify',body:{path:old.rootPath}});
});

test('opening files after losing the selected registration cannot fall through to a different machine',async t=>{
  const other={...servers.servers[0],id:'other',label:'Other server'};
  let registryReads=0;
  const f=setup(t,(_method,path)=>path==='/api/workbench/servers' ? {...servers,servers:++registryReads===1 ? servers.servers : [other]} : listing);
  f.openServers(); await tick();
  f.button('Apri file',f.root.querySelector('.wb-server-machine')!).click(); await tick();
  assert.ok(registryReads>=2);
  assert.equal(f.calls.some(call=>call.path.startsWith('/api/workbench/servers/')),false);
  assert.equal(f.root.querySelector('dialog')?.textContent?.includes(other.label),false);
});

test('Git follows server pages from the selected home folder and opens the chosen repository without a chat', async t=>{
  const selected='/home/dev/team';
  const repo=selected+'/app';
  const pages:string[]=[];
  const f=setup(t,(_,pathname)=>{
    if(pathname==='/api/workbench/servers') return servers;
    const url=new URL(pathname,'http://example.test');
    if(url.pathname.endsWith('/repositories')) {
      pages.push(pathname);
      const next=url.searchParams.has('cursor');
      return {rootPath:selected,entries:next?[
        {name:'app',path:repo,kind:'directory'},
        {name:'tool',path:selected+'/nested/tool',kind:'directory'}
      ]:[],truncated:false,
        nextCursor:next?undefined:'git_'+'a'.repeat(32)};
    }
    return {rootPath:'/home/dev',path:repo,entries:[],omitted:0};
  },true);
  f.state.workbenchFeatures!.serverConversations=true;
  f.view.update(f.state,undefined,'control',undefined,{...servers.servers[0]!,defaultPath:selected,kind:'ssh',state:'verified',source:'manual'});
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="git"]')!.click();
  await tick();
  assert.equal(pages.length,2);
  assert.ok(pages.every(url=>url.includes('?root=%2Fhome%2Fdev%2Fteam')));
  const cards=f.root.querySelectorAll('.wb-repositories > .wb-repository');
  assert.equal(cards.length,2);
  for (const [name,description] of [['app',repo],['tool','nested/tool']] as const) {
    const button=f.button(name);
    const detail=button.closest('.wb-repository')!.querySelector('.wb-repository-detail')!;
    assert.equal(detail.textContent,description);
    assert.equal(button.getAttribute('aria-describedby'),detail.id);
    assert.equal(f.root.ownerDocument.getElementById(detail.id),detail);
  }
  assert.doesNotMatch(f.root.textContent!,/Ricerca in corso|Elenco parziale/);
  f.button('app').click();
  await tick();
  const browse=f.calls.find(call=>call.path.startsWith('/api/workbench/servers/srv/tree?'));
  assert.ok(browse);
  assert.equal(new URLSearchParams(browse.path.split('?')[1]).get('path'),repo);
  assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('Git reuses the server index across tabs and chat creation until refresh or a scope change',async t=>{
  let scans=0;
  const f=setup(t,(_method,path)=>{
    if (path.endsWith('/repositories')) {
      scans++;
      return {rootPath:'/home/dev',entries:[{name:'repo'+scans,path:'/home/dev/repo'+scans,kind:'directory'}],truncated:false};
    }
    if (path==='/api/workbench/servers') return servers;
    return listing;
  });
  const state=f.state;
  const server={...servers.servers[0]!,kind:'ssh' as const,state:'verified' as const,source:'manual' as const,canBind:false};
  const home={...state.projects[0]!,id:'home',targetId:server.targetId,serverId:server.id,serverConversationHome:true as const};
  state.workbenchFeatures!.serverConversations=true;
  f.view.update(state,undefined,'control',undefined,server);
  await f.view.prepareServer();
  assert.equal(scans,1);
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  t.mock.timers.tick(180_000);
  f.view.update(state,undefined,'workspace',undefined,server);
  assert.match(f.root.querySelector('.wb-repositories')!.textContent!,/repo1/);
  state.projects.unshift(home);
  f.view.update(state,home,'control','new-chat',server);
  await f.view.prepareServer();
  f.view.update(state,home,'workspace','new-chat',server);
  await tick();
  assert.equal(scans,1);
  f.root.querySelector<HTMLButtonElement>('.wb-repository-toolbar button[aria-label="Aggiorna repository"]')!.click();
  await tick();
  assert.equal(scans,2);
  assert.match(f.root.querySelector('.wb-repositories')!.textContent!,/repo2/);
  state.projects[1]!.membershipRevision=99;
  f.view.update(state,home,'workspace','new-chat',server);
  await tick();
  assert.equal(scans,3,'Project grant changes invalidate the listing');
  f.view.update(state,home,'workspace','new-chat',{...server,version:server.version+1});
  await tick();
  assert.equal(scans,4,'Registration changes invalidate the listing');
  f.view.update({...state,user:{...state.user,id:'different'}},undefined,'workspace',undefined,server);
  await tick();
  assert.equal(scans,5);
  assert.doesNotMatch(f.root.querySelector('.wb-repositories')!.textContent!,/repo[1-4]/);
  const sameUser={...state,user:{...state.user,id:'different'}};
  const observation={schema:'yed1z.workspace.v1' as const,targetId:server.targetId,machineIdentity:'machine',
    hostname:'dev',rootPath:'/home/dev',path:'/home/dev',relativePath:'.',checkedAt:now,directoryIdentity:'root1'};
  f.view.update(sameUser,undefined,'workspace',undefined,{...server,observation});
  await tick();
  assert.equal(scans,5,'Initial verification does not switch folders');
  f.view.update(sameUser,undefined,'workspace',undefined,{...server,observation:{...observation,directoryIdentity:'root2'}});
  await tick();
  assert.equal(scans,6,'Replacing the verified directory invalidates the index');
});

test('Explorer grid and tree share warm pages and navigation, retain preview and restrict link actions', async t => {
  const page = Promise.withResolvers<unknown>();
  const root = listing.path;
  const file = {kind:'file',name:'guide.txt',path:root+'/src/guide.txt'};
  const alias = {kind:'directory',name:'alias',path:root+'/alias',restriction:'symlink'};
  const f = setup(t, (_method,path)=>{
    const query=new URL(path,'http://fixture').searchParams;
    if(path.includes('/file?')) return {...file,content:'Guide',sha256:'a'.repeat(64),bytes:5};
    if(query.get('path')==='src') return {...listing,path:root+'/src',entries:[file]};
    if(query.has('cursor')) return page.promise;
    return {...listing,entries:[listing.entries[0],alias],nextCursor:'two'};
  },true);
  await f.view.preloadExplorer();
  f.root.querySelector('#page-view')!.replaceChildren(f.view.explorerView);
  f.view.update(f.state,f.state.projects[0],'explorer');
  const grid=f.root.querySelector('.wb-folder-grid')!;
  const tree=f.root.querySelector('.wb-file-tree')!;
  const tile=(name:string)=>f.button(name,grid);
  page.resolve({...listing,entries:[listing.entries[1]]});
  await tick();
  assert.equal(f.calls.length,2);
  assert.equal(grid.children.length,3);
  assert.equal(tree.querySelectorAll('.wb-tree-row').length,3);
  assert.equal(tile('alias').getAttribute('aria-disabled'),'true');
  tile('alias').click();
  tile('alias').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}));
  const menu=f.root.querySelector('.wb-context-menu')!;
  assert.deepEqual([...menu.querySelectorAll('button')].map(b=>b.textContent),['Copia percorso','Copia percorso dalla root']);
  f.button('Copia percorso dalla root',menu).click();
  assert.equal(f.copied.at(-1),'alias');
  assert.equal(f.calls.length,2);
  tile('src').click();
  await tick();
  assert.equal(f.button('src',tree).getAttribute('aria-expanded'),'true');
  assert.equal(f.button('src',tree).getAttribute('aria-current'),'page');
  assert.equal(f.root.querySelector('.wb-folder-breadcrumbs [aria-current]')?.textContent,'src');
  assert.equal(f.calls.length,3);
  tile('guide.txt').click();
  await tick();
  assert.equal(f.root.querySelector('#wb-file-editor .wb-code')?.textContent,'Guide');
  assert.equal(tree.querySelector('[aria-selected=true]')?.getAttribute('data-path'),file.path);
  assert.equal(f.view.closeFilePreview(),true);
  assert.equal(grid.firstChild?.textContent,'guide.txt');
  f.root.querySelector<HTMLButtonElement>('.wb-folder-breadcrumbs button')!.click();
  assert.equal(tile('README.md').dataset.kind,'file');
  assert.equal(f.calls.length,4);
  f.button('src',tree).click();
  f.button('src',tree).click();
  assert.equal(grid.firstChild?.textContent,'guide.txt');
  assert.equal(f.calls.length,4);
});

test('Explorer drops previous root results on changes of server, user grants or restricted access',async t=>{
  const slow=Promise.withResolvers<unknown>();
  const f=setup(t,(_method,path)=>path.includes('/old/')?slow.promise:{...listing,serverId:'new'},true);
  f.state.workbenchFeatures!.serverConversations=true;
  const server={...servers.servers[0],id:'new',rootPath:listing.path} as any;
  f.view.update(f.state,undefined,'home',undefined,{...server,id:'old'});
  const warming=f.view.preloadExplorer();
  f.view.update(f.state,undefined,'home',undefined,server);
  await f.view.preloadExplorer();
  f.root.querySelector('#page-view')!.replaceChildren(f.view.explorerView);
  f.view.update(f.state,f.state.projects[0],'explorer',undefined,server);
  slow.resolve({...listing,serverId:'old',entries:[{kind:'file',name:'old.txt',path:listing.path+'/old.txt'}]});
  await warming;
  await tick();
  const grid=()=>f.root.querySelector('.wb-folder-grid');
  assert.match(grid()?.textContent??'',/README/);
  assert.doesNotMatch(grid()?.textContent??'',/old.txt/);
  assert.equal(f.calls.length,2);
  f.view.update(f.state,f.state.projects[0],'explorer',undefined,{...server,rootAccess:'restricted'});
  await f.view.preloadExplorer();
  assert.equal(grid(),null);
  assert.equal(f.calls.length,2);
  f.view.update(f.state,f.state.projects[0],'explorer',undefined,server);
  await tick();
  assert.equal(f.calls.length,3);
});

test('This PC uses the shared text viewer and opens the native editor on explicit request',async t=>{
  const f=setup(t,undefined,true);
  const folder='C:\\Users\\Bianca\\Source';
  const actions:string[]=[];
  Object.assign(f.api,{
    native:true,openDesktopTerminal:async()=>{},openDesktopRoot:async()=>{},
    desktopFiles:async (_target:unknown,action:string,relative:string)=>{
      if(action==='open'){ actions.push(relative);return; }
      return {rootPath:folder,path:folder,omitted:0,entries:[{kind:'file',name:'app.ts',path:folder+'\\app.ts'}]};
    },
    desktopText:async (_target:unknown,path:string)=>({path,content:'export const n = 1;',bytes:19,sha256:'f'.repeat(64)}),
  });
  f.state.workbenchFeatures!.serverConversations=true;
  f.view.update(f.state,undefined,'control',undefined,undefined,folder,'selection');
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="explorer"]')!.click();
  await tick();
  f.button('app.ts').click();await tick();
  assert.equal(f.root.querySelector('.wb-code .wb-token-keyword')?.textContent,'export');
  assert.equal(f.root.querySelector('.wb-reader-path')?.textContent,'app.ts');
  assert.equal(f.root.querySelector('.wb-file-tree [aria-selected="true"]')?.getAttribute('data-path'),folder+'\\app.ts');
  assert.deepEqual(actions,[]);
  f.button('Apri in VS Code').click();await tick();
  assert.deepEqual(actions,['app.ts']);
  assert.deepEqual(f.calls,[]);
});

test('Explorer returns to the parent from a file and retains exactly one tab stop',async t=>{
  let loaded=false;
  const f=setup(t,()=>loaded ? {...listing,path:'/home/dev/app/src',entries:[{name:'child.md',path:'/home/dev/app/src/child.md',kind:'file'}]}:listing);
  await tick(); loaded=true;
  const key=async(key:string)=>{f.dom.window.document.activeElement!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,bubbles:true}));await tick();};
  const row=f.button('src');
  row.focus(); await key('ArrowRight'); await key('ArrowRight');
  assert.equal(f.dom.window.document.activeElement?.textContent,'child.md');
  await key('ArrowLeft');
  assert.equal(f.dom.window.document.activeElement,row);
  await key('ArrowDown');
  assert.equal(f.root.querySelectorAll('.wb-tree-row[tabindex="0"]').length,1);
  assert.equal(f.dom.window.document.activeElement?.textContent,'child.md');
});

test('Explorer refresh and reopening a tab revalidate only the active preview',async t=>{
  let version=1;
  const f=setup(t,(_method,path)=>path.includes('/file?') ? {path:'/home/dev/app/README.md',content:'revision'+version,sha256:String(version).repeat(64),bytes:9}:listing);
  await tick(); f.button('README.md').click(); await tick();
  const tabs=f.root.querySelector('#wb-document-tabs')!;
  const preview=f.root.querySelector('#wb-file-editor')!;
  assert.match(preview.textContent!,/revision1/);
  version++; f.button('Aggiorna file').click(); await tick();
  assert.match(preview.textContent!,/revision2/);
  f.button('Chat',tabs).click();
  version++; f.button('README.md',tabs).click();await tick();
  assert.match(preview.textContent!,/revision3/);
});

test('Git groups only visible sibling modules, preserves search and drops the project filter on refresh', async t=>{
  const selected='/workspaces/team';
  const base='Orchid/development/Orchid_';
  const folders=['A/Orchid_app',base+'inference/engines/engine',base+'app-old',
    base+'operations',base+'inference',base+'app',base+'app/archive/v1',
    'Orchid/releases/deliveries/sample','Other/archive/sample','unrelated'];
  let fresh=false;
  const f=setup(t,(_,pathname)=>{
    if(pathname==='/api/workbench/servers') return servers;
    const url=new URL(pathname,'http://example.test');
    if(url.pathname.endsWith('/repositories')) {
      const first=!fresh && !url.searchParams.has('cursor');
      const items=fresh ? ['single_app'] : first ? folders.slice(0,4) : folders.slice(4);
      return {rootPath:selected,entries:items.map(item=>({name:item.split('/').at(-1),path:selected+'/'+item,kind:'directory'})),
        truncated:false,nextCursor:first?'git_'+'a'.repeat(32):undefined};
    }
    return listing;
  },true);
  f.state.workbenchFeatures!.serverConversations=true;
  f.view.update(f.state,undefined,'control',undefined,{...servers.servers[0]!,defaultPath:selected,kind:'ssh',state:'verified',source:'manual'});
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="git"]')!.click();
  await tick();
  const picker=f.root.querySelector<HTMLSelectElement>('.wb-repository-project')!;
  const tree=f.root.querySelector('.wb-repositories')!;
  const names=()=>[...tree.querySelectorAll('button')].map(button=>button.textContent?.trim());
  assert.deepEqual([...picker.options].map(opt=>opt.textContent),['Tutti i repository','Orchid']);
  assert.equal(names().length,folders.length);
  const oldCount=f.calls.length;
  picker.selectedIndex=1;picker.dispatchEvent(new f.dom.window.Event('change'));
  assert.deepEqual([...tree.querySelectorAll('h4')].map(title=>title.textContent),['Prodotto · 1','Inferenza · 2','Operazioni · 1']);
  assert.deepEqual(names(),['Orchid_app','Orchid_inference','engine','Orchid_operations','v1','sample']);
  assert.equal(tree.querySelector('details')?.open,false);
  const input=f.root.querySelector<HTMLInputElement>('.wb-repository-toolbar input')!;
  input.value='sample';input.dispatchEvent(new f.dom.window.Event('input'));
  assert.deepEqual(names(),['sample']);
  assert.equal(tree.querySelector('details')?.open,true);
  input.value='';input.dispatchEvent(new f.dom.window.Event('input'));
  picker.value='';picker.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(names().length,folders.length);
  assert.equal(f.calls.length,oldCount);
  fresh=true;
  f.root.querySelector<HTMLButtonElement>('.wb-repository-toolbar button[aria-label="Aggiorna repository"]')!.click();
  await tick();
  assert.equal(f.root.querySelector('.wb-repository-project'),null);
  assert.deepEqual(names(),['single_app']);
  assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('Git groups direct project checkouts and collapses sibling builds without hiding module sources', async t=>{
  const selected='/workspaces/team';
  const folders=['Orchid/Orchid_operations','Orchid/Orchid_inference/development/client',
    'Orchid/Orchid_app','Orchid/Orchid_inference','Orchid/archive/v1','Orchid/development/candidate',
    'Orchid/release/v2','Orchid/releases/v3','Orchid/development-old/unrelated','Orchid/release-notes/guide',
    'Orchid-old/development/other','Other/archive/sample'];
  const f=setup(t,(_,pathname)=>{
    if (pathname==='/api/workbench/servers') return servers;
    if (new URL(pathname,'http://example.test').pathname.endsWith('/repositories'))
      return {rootPath:selected,entries:folders.map(path=>({name:path.split('/').at(-1),path:selected+'/'+path,kind:'directory'})),truncated:false};
    return listing;
  },true);
  f.state.workbenchFeatures!.serverConversations=true;
  f.view.update(f.state,undefined,'control',undefined,{...servers.servers[0]!,defaultPath:selected,kind:'ssh',state:'verified',source:'manual'});
  f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="git"]')!.click();
  await tick();
  const picker=f.root.querySelector<HTMLSelectElement>('.wb-repository-project')!;
  const tree=f.root.querySelector('.wb-repositories')!;
  const names=(selector:string)=>[...tree.querySelectorAll(selector)].map(button=>button.textContent?.trim());
  assert.equal(names('button').length,folders.length);
  picker.selectedIndex=1;picker.dispatchEvent(new f.dom.window.Event('change'));
  assert.deepEqual(names('section.wb-repository-group button'),['Orchid_app','Orchid_inference','client','Orchid_operations']);
  assert.deepEqual(names('details button'),['v1','candidate','v2','v3']);
  assert.equal(tree.querySelector('details')?.open,false);
  const input=f.root.querySelector<HTMLInputElement>('.wb-repository-toolbar input')!;
  input.value='candidate';input.dispatchEvent(new f.dom.window.Event('input'));
  assert.deepEqual(names('button'),['candidate']);
  assert.equal(tree.querySelector('details')?.open,true);
  assert.ok(f.calls.every(call=>call.method==='GET'));
});
