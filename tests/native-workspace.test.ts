import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, recordDetails, setup } from './fixtures/control-room.ts';
import type { HostContext } from '../web/api.ts';
import type { LocalProjectFolderAction } from '../src/workbench-types.ts';

test('a project can create a folder on the local PC and open the native Explorer',async t=>{
  const api = new FixtureApi(); api.native = true;
  const project = api.state.projects[0]!;
  delete project.targetId; delete project.workspace;
  let path: string|undefined;
  const operations: LocalProjectFolderAction[] = [];
  Object.assign(api,{
    onHost(listener:(host:HostContext)=>void) {
      listener({endpoint:'https://yed1z.ai',host:'PC',trusted:true,localFolderPicker:true}); return ()=>{};
    },
    async localProjectFolder(id:string,action:LocalProjectFolderAction) {
      assert.equal(id,project.id);
      operations.push(action);
      if(action==='create') path='C:\\Users\\Cooper\\Progetto';
      return path;
    },
  });
  const f=await setup(t,api,undefined,'');
  f.click(`#native-start [data-start-project="${project.id}"]`);
  f.click('#manage-workspace');await f.flush();
  const dialog=f.root.querySelector<HTMLDialogElement>('.local-project-folder-dialog[open]')!;
  f.buttonText('Nuova cartella sul PC',dialog).click();await f.flush();
  assert.equal(dialog.querySelector('code')?.textContent,path);
  f.buttonText('Apri in Explorer di VS Code',dialog).click();await f.flush();
  assert.deepEqual(operations,['get','create','open']);
  assert.equal(api.calls.some(call=>call.path.endsWith('/folders') || call.path.endsWith('/workspace/bind')),false);
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} project picker and Home distinguish an unbound folder from an unavailable server`, async t => {
  const api = new FixtureApi();
  api.native = native;
  const project = api.state.projects[0]!;
  delete project.targetId; delete project.workspace;
  api.state.executionContexts = [{ projectId: project.id, configured: false, commands: [], deployments: [] }];
  const { root, app, click, setLanguage } = await setup(t, api, undefined, '');
  const labels = () => {
    click('#project-select');
    const picker = recordDetails(root, root.querySelector(`.working-folder-picker [data-start-project="${project.id}"]`)!);
    click('#project-select');
    const home = recordDetails(root, root.querySelector(`#native-start [data-start-project="${project.id}"]`)!);
    return [home.Macchina ?? home.Machine, picker.Macchina ?? picker.Machine];
  };
  assert.deepEqual(labels(), ['Nessuna cartella collegata', 'Nessuna cartella collegata']);
  setLanguage('en');
  assert.deepEqual(labels(), ['No linked folder', 'No linked folder']);
  project.targetId = 'retired-server'; await app.refresh();
  assert.deepEqual(labels(), ['Default server unavailable', 'Default server unavailable']);
  delete api.state.executionContexts; await app.refresh();
  assert.deepEqual(labels(), ['Default server unavailable', 'Default server unavailable']);
  delete project.targetId; project.editorFolder = {host:'Laptop', path:'/home/dev/work'};
  await app.refresh();
  assert.deepEqual(labels(), ['Laptop', 'Laptop']);
  click(`#native-start [data-start-project="${project.id}"]`);
  const fields = recordDetails(root, root.querySelector('.control-home-location')!);
  assert.equal(fields.Machine, 'Laptop');
  assert.equal(fields.Path, '/home/dev/work');
  assert.equal(api.calls.some(call => call.method !== 'GET' && /\/workspace\/bind$/.test(call.path)), false);
});

for (const native of [false, true]) test(`${native ? 'VS Code' : 'Web'} can bind a folder inside the selected project without opening a conversation`, async t => {
  const api = new FixtureApi();
  api.native = native;
  const project = api.state.projects[0]!;
  delete project.targetId; delete project.workspace;
  api.state.executionContexts = [{ projectId: project.id, configured: false, commands: [], deployments: [] }];
  const server = {id:'local-server', label:'Server di sviluppo', rootPath:'/workspaces', targetId:'local', kind:'local', canBrowse:true, canBind:true};
  const directory = '/workspaces/project';
  const base = `/api/projects/${project.id}/workspace`;
  const requests: {method:string;path:string;body?:unknown}[] = [];
  const fallback = api.request.bind(api);
  api.request = async <T>(method: string, path: string, body?: unknown) => {
    requests.push({method,path,body});
    if (path === '/api/workbench/servers') return {servers:[server]} as T;
    if (path.startsWith('/api/workbench/servers/local-server/tree?')) {
      const current = new URLSearchParams(path.split('?')[1]).get('path') ?? server.rootPath;
      const entries = current === server.rootPath ? [{name:'project',path:directory,kind:'directory'}] : [];
      return {path:current,rootPath:server.rootPath,entries} as T;
    }
    if (path === base+'/preview') return {id:'preview-1',absolutePath:directory,relativePath:'project'} as T;
    if (path === base+'/bind') {
      Object.assign(project, {targetId:server.targetId,workspace:'project'});
      api.state.executionContexts![0] = {
        projectId:project.id, configured:true, target:{id:'local',label:server.label,kind:'local'}, directory, commands:[],deployments:[],
      };
      return project as T;
    }
    return fallback<T>(method,path,body);
  };
  const f = await setup(t, api, undefined, '');
  for (const id of ['explorer','git']) {
    const button = f.root.querySelector<HTMLButtonElement>(`#wb-activitybar [data-activity="${id}"]`)!;
    assert.equal(button.disabled,true);
    assert.equal(button.title,'Apri prima una cartella di lavoro');
  }
  assert.equal(f.root.querySelector<HTMLButtonElement>('#wb-activitybar [data-activity="remote"]')!.disabled,false);
  assert.equal(f.root.querySelector<HTMLElement>('#folder-options')!.hidden,true);
  f.click(`#native-start [data-start-project="${project.id}"]`);
  assert.equal(f.root.querySelector<HTMLElement>('#folder-options')!.hidden,false);
  assert.equal(f.root.querySelector('#manage-workspace')?.textContent,'Collega una cartella');
  f.click('#manage-workspace'); await f.flush();
  const dialog = f.root.querySelector<HTMLDialogElement>('dialog[open]')!;
  assert.match(dialog.textContent ?? '', new RegExp(project.name));
  f.buttonText('project',dialog).click(); await f.flush();
  f.buttonText('Usa questa cartella per il progetto',dialog).click(); await f.flush();
  assert.deepEqual(requests.find(call => call.path === base+'/preview')?.body,{serverId:server.id,path:directory});
  assert.equal(requests.some(call => call.path === base+'/bind'),false);
  f.buttonText('Conferma associazione',dialog).click(); await f.flush();
  assert.deepEqual(requests.find(call => call.path === base+'/bind')?.body,{previewId:'preview-1'});
  assert.equal(f.root.querySelector<HTMLElement>('#manage-workspace')!.hidden,true);
  assert.equal(recordDetails(f.root, f.root.querySelector('.control-home-location')!).Percorso, directory);
  f.click('#view-back');
  assert.equal(recordDetails(f.root, f.root.querySelector(`#native-start [data-start-project="${project.id}"]`)!).Percorso, directory);
  assert.equal(requests.some(call => call.method === 'POST' && call.path === '/api/conversations'),false);
});

test('native workspace delegates fixed IDE views and contextual portal links without loading filesystem or gateway Git credentials',async t=>{
  const api=new FixtureApi();api.native=true;const actions:unknown[]=[];
  Object.assign(api,{ideSurfaces:async()=>['explorer','sourceControl','remoteExplorer'].map(surface=>({surface,available:true})),
    openIdeSurface:async(surface:string)=>{actions.push(surface);},openControlRoom:async(link:unknown)=>{actions.push(link);}});
  const f=await setup(t,api);f.click('[data-view="workspace"]');await f.flush();
  const editor=f.root.querySelector<HTMLDetailsElement>('.editor-workspace-section')!;
  assert.ok(editor.querySelector('.native-workspace'));assert.equal(editor.open,false);
  editor.open=true;
  for(const text of ['Apri Explorer di VS Code','Apri Source Control di VS Code','Apri Remote Explorer di VS Code','Gestisci server nel portale','Gestisci Git remoto nel portale']){f.buttonText(text).click();await f.flush();}
  assert.deepEqual(actions,['explorer','sourceControl','remoteExplorer',{view:'servers',projectId:'p1'},{view:'workspace',projectId:'p1'}]);
  assert.equal(api.calls.some(c=>c.path.includes('/git')||c.path.includes('/tree')||c.path.includes('/files')),false);
});

test('native IDE availability can be retried after an extension activates or the host check fails',async t=>{
  const api=new FixtureApi();api.native=true;let available=false,fail=true,requests=0;
  Object.assign(api,{ideSurfaces:async()=>{requests++;if(fail)throw Error('host temporarily unavailable');return [{surface:'remoteExplorer',available,reason:'command-unavailable'}];},openIdeSurface:async()=>{}});
  const f=await setup(t,api);f.click('[data-view="workspace"]');await f.flush();
  const remote=f.buttonText('Apri Remote Explorer di VS Code');assert.equal(remote.disabled,true);
  assert.match(f.root.querySelector('.native-workspace [role="status"]')!.textContent!,/Aggiorna viste/);
  fail=false;f.buttonText('Aggiorna viste dell’editor').click();await f.flush();assert.equal(remote.disabled,true);assert.doesNotMatch(remote.title,/command-unavailable/);
  available=true;f.buttonText('Aggiorna viste dell’editor').click();await f.flush();assert.equal(remote.disabled,false);assert.equal(requests,3);
});

test('native project view shows the actual editor folder paths even when the workspace display name differs',async t=>{
  const api=new FixtureApi();api.native=true;
  Object.assign(api,{openIdeSurface:async()=>{},onHost(handler:(value:unknown)=>void){handler({host:'Remote SSH',machine:'editor-machine',workspace:'friendly.code-workspace',folders:[{name:'checkout',path:'/srv/team/existing-checkout',scheme:'file'}]});return()=>{};}});
  const f=await setup(t,api);f.click('[data-view="workspace"]');await f.flush();
  const panel=f.root.querySelector('.native-workspace')!;assert.match(panel.textContent!,/editor-machine · \/srv\/team\/existing-checkout/);
  assert.equal(api.calls.some(c=>c.method!=='GET'&&c.path.includes('/workspace/')),false);
});

test('native harness can send a mission from the open root without reopening the editor',async t=>{
  class NativeApi extends FixtureApi {
    native = true;
    override async request<T>(method: string, route: string, body?: any): Promise<T> {
      if (route === '/api/workbench/editor') return { projectId:'editor-project' } as T;
      return super.request<T>(method,route,body);
    }
    onHost(handler: (value: {endpoint:string;host:string;machine:string;folders: Array<{name:string;path:string;scheme:string}>}) => void) {
      handler({endpoint:'http://127.0.0.1:8081',host:'Remote SSH',machine:'01-EVO-X3',folders:[{name:'checkout',path:'/home/operator/checkout',scheme:'file'}]});
      return () => {};
    }
  }
  const api = new NativeApi();
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,editorWorkspace:true};
  api.state.projects.push({...api.state.projects[0],id:'editor-project',name:'Editor checkout'});
  api.state.conversations.push({...api.state.conversations[0]!,id:'editor-thread',projectId:'editor-project',title:'Conversazione dell’altro progetto'});
  api.state.executionContexts = [{projectId:'p1',configured:true,directory:'/srv/project',commands:[],deployments:[]}];
  const f = await setup(t,api,undefined,'');
  const picker = f.root.querySelector<HTMLButtonElement>('#project-select')!;
  await f.flush();
  assert.match(f.root.querySelector('#native-start')!.textContent!, /Scegli una cartella di lavoro/);
  assert.equal(picker.dataset.projectId, '');
  api.selection!({ name: 'selection.txt', content: 'Non ancora associata' }); await f.flush();
  assert.equal(api.calls.some(call => call.path === '/api/artifacts' && call.method === 'POST'), false);
  f.click('#native-start .record-row:has([data-start-project="editor-project"]) .record-info-button');
  assert.equal(f.root.querySelector('.record-details-dialog .record-details-note')?.textContent, 'Cartella aperta nell’editor');
  f.root.querySelector<HTMLDialogElement>('.record-details-dialog')!.close();
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,true);
  assert.equal(api.calls.some(call=>call.method==='PATCH'&&call.path==='/api/me/position'),false);
  assert.equal(f.root.querySelector('#agent-drawer #execution-context'),null);
  f.click('#native-start [data-start-project="p1"]');
  assert.equal(picker.dataset.projectId,'p1');
  assert.match(f.root.querySelector('#native-start-title')!.textContent!, /Scegli una conversazione/);
  assert.equal(f.root.querySelector('#native-start [data-conversation-id="editor-thread"]'),null);
  f.click('#view-back');
  f.click('#native-start [data-start-project="editor-project"]');
  assert.ok(f.root.querySelector('#native-start [data-conversation-id="editor-thread"]'));
  assert.equal(f.root.querySelector('#native-start [data-conversation-id="c1"]'),null);
  f.click('#view-back');
  f.click('#native-start [data-start-project="p1"]');
  f.click('#native-start [data-conversation-id="c1"]');
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Ciao, mi fai una folder test qui?';
  input.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(f.root.querySelector<HTMLButtonElement>('#send')!.disabled, false);
  assert.equal(f.root.querySelector<HTMLElement>('#composer-next')!.hidden, true);
  f.root.querySelector('#composer')!.dispatchEvent(new f.dom.window.Event('submit', {cancelable:true}));
  await f.flush();
  assert.equal(api.calls.find(call=>call.path.endsWith('/messages'))?.body.editorScope, null);
  assert.equal(f.root.querySelector('dialog[open]'), null);
  assert.equal(api.calls.some(call=>call.path.endsWith('/workspace/bind')),false);
});

test('native startup creates a named project and waits for an explicit new conversation', async t => {
  const api = new FixtureApi(); api.native = true;
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,editorWorkspace:true};
  const f = await setup(t,api,undefined,'');
  f.click('#home-new-project');
  const form = f.root.querySelector<HTMLFormElement>('dialog[open] form')!;
  form.querySelector('input')!.value = 'Progetto nuovo';
  form.dispatchEvent(new f.dom.window.Event('submit', {cancelable:true}));
  await f.flush();
  assert.match(f.root.querySelector('#native-start')!.textContent!, /Scegli una conversazione.*Progetto nuovo/su);
  assert.equal(api.calls.filter(call=>call.method==='POST'&&call.path==='/api/projects').length,1);
  assert.equal(api.calls.some(call=>call.path==='/api/conversations'),false);
  assert.equal(f.root.querySelector('#home-history [data-conversation-id]'),null);
  f.click('#home-new-conversation'); await f.flush();
  assert.equal(api.calls.find(call=>call.method==='POST'&&call.path==='/api/conversations')?.body.projectId,'p2');
  assert.equal(f.root.querySelector<HTMLElement>('#native-start')!.hidden,true);
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,false);
  assert.equal(f.root.querySelector('#home-history'),null);
});
