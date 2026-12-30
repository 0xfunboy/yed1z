import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { directoryIdentity, machineFingerprint } from '../src/execution/workbench-fs.ts';
import type { Bootstrap, Conversation } from '../src/contracts.ts';
import { GatewayClient } from '../vscode/src/client.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';
import type { ChatFileTarget, HostContext } from '../web/api.ts';

const identity = 'machine-sha256:' + 'a'.repeat(64);
const other = 'machine-sha256:' + 'b'.repeat(64);
const remote: HostContext = {host:'Remote SSH',endpoint:'https://portal.example.invalid',machine:'PC',trusted:true,
  workspaceHost:true,remoteName:'ssh-remote',editorMachineIdentity:identity};

class RemoteApi extends FixtureApi {
  override native = true;
  host = remote;
  notify!: (value:HostContext) => void;
  onHost(handler: (value:HostContext) => void) {
    this.notify = handler;
    handler(this.host);
    return () => {};
  }
}

test('Remote SSH starts in the verified VS Code folder, preserves explicit roots and changes existing chats only on request',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'yed1z-chat-host-')), root = join(dir,'projects');
  const work = join(root,'INFERENCE','DS41F1214');
  await mkdir(work,{recursive:true});
  const secondRoot = join(root,'yed1z-workspaces');
  await mkdir(secondRoot);
  const app = new Application({directory:join(dir,'state'),staticDir:dir,config:{...defaultConfig(),port:0,
    targets:[{kind:'local',id:'local',nodeId:'coordinator',workspaceRoot:root,commands:[],workspaceSubdirectoriesOnly:true},
      {kind:'local',id:'second',nodeId:'coordinator',workspaceRoot:secondRoot,commands:[]}],
    providers:[],nodes:[],resourceGroups:[]}});
  t.after(async()=>{ await app.close(); await rm(dir,{recursive:true,force:true}); });
  const admin = app.store.createUser('Admin','admin');
  const client = new GatewayClient('http://127.0.0.1:' + await app.listen(),admin.token);
  const machineIdentity = await machineFingerprint();
  const proof = {machineIdentity,path:work,directoryIdentity:directoryIdentity(await stat(work))};
  const endpoint = '/api/workbench/servers/configured%3Alocal/conversations';
  const request = (method:string,path:string,body?:object) => client.request(method,path,body,AbortSignal.timeout(10_000));
  const api = new RemoteApi();
  api.host = {...remote,editorMachineIdentity:machineIdentity,activeFolder:work,folders:[{scheme:'vscode-remote',name:'Project',path:work}]};
  const fixture = api.request.bind(api);
  api.request = async (method,path,body) => {
    if (path !== '/api/bootstrap' && path !== endpoint && !path.endsWith('/workspace-scope')) return fixture(method,path,body);
    api.calls.push({method,path,body});
    const response = await request(method,path,body?.editor === null ? {...body,editor:proof} : body);
    const value = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(value));
    return value;
  };
  const f = await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="configured:local"]');
  const homePath = () => f.root.querySelector('.desktop-current-folder code')?.textContent;
  const until = async (check:()=>boolean) => {
    for(let i=0;i<500 && !check();i++) await f.flush();
    assert.ok(check(),f.root.querySelector('#banner')?.textContent ?? 'Timed out');
  };
  assert.equal(homePath(),work);
  f.click('.desktop-current-folder button');
  assert.equal(homePath(),root);
  f.click('#home-new-conversation');
  await until(()=>f.dom.window.location.hash.includes('conversation='));
  const initialId = new URLSearchParams(f.dom.window.location.hash.slice(1)).get('conversation')!;
  const conversation = () => app.store.require<Conversation>('conversation',initialId);
  assert.equal(conversation().serverScope,undefined);
  assert.equal(api.calls.find(call=>call.path===endpoint)?.body.serverPath,undefined);
  f.click('#chat-folder-scope');
  const useEditor = f.root.querySelector<HTMLButtonElement>('.chat-folder-actions button[title]');
  assert.equal(useEditor?.title,work);
  useEditor!.click();
  await until(()=>conversation().serverScope?.path === work && !f.root.querySelector('.chat-folder-dialog[open]'));
  assert.equal(conversation().serverScope?.directoryIdentity,proof.directoryIdentity);
  const patch = '/api/conversations/'+initialId+'/workspace-scope';
  const changed = {...proof,path:join(root,'INFERENCE'),directoryIdentity:'wrong'};
  const staleFolder = await request('PATCH',patch,{serverId:'configured:local',path:changed.path,editor:changed});
  assert.equal(staleFolder.status,409);
  assert.equal((await staleFolder.json()).code,'EDITOR_WORKSPACE_MISMATCH');
  assert.equal(conversation().serverScope?.path,work);
  for (const mismatch of [{machineIdentity:other},{directoryIdentity:'stale'},{path:root}]) {
    const response = await request('POST',endpoint,{serverPath:work,editor:{...proof,...mismatch}});
    assert.equal(response.status,409);
    assert.equal((await response.json()).code,'EDITOR_WORKSPACE_MISMATCH');
  }
  assert.equal(app.store.all('conversation').length,1);
  api.notify({...api.host,trusted:false});
  api.notify(api.host);
  f.click('#new-conversation');
  await until(()=>app.store.all('conversation').length===2 && !f.dom.window.location.hash.includes(initialId));
  const secondId = new URLSearchParams(f.dom.window.location.hash.slice(1)).get('conversation')!;
  const second = app.store.require<Conversation>('conversation',secondId);
  assert.equal(second.serverScope?.path,work);
  assert.equal(second.serverScope?.workspace,'INFERENCE/DS41F1214');
  assert.equal(second.serverScope?.machineIdentity,machineIdentity);
  assert.equal(api.calls.filter(call=>call.path===patch).length,1);
});

test('a similarly named path, another machine or an ambiguous registration cannot set the new chat folder',async t=>{
  const api = new RemoteApi();
  api.state.workbenchFeatures = {serverConversations:true};
  const root = '/home/operator', work = root+'/INFERENCE/DS41F1214';
  const server = {id:'registered',targetId:'ssh',label:'GPU',kind:'ssh' as const,source:'configured' as const,
    rootPath:root,memberIds:[],version:1,canBrowse:true,canBind:true,canManage:false,diagnostics:[],
    state:'verified' as const,observation:{schema:'yed1z.workspace.v1' as const,targetId:'ssh',machineIdentity:identity,
      hostname:'alias',rootPath:root,path:root,relativePath:'.',checkedAt:'',directoryIdentity:'one'}};
  api.state.registeredServers = [server];
  const host = (path:string) => ({...remote,activeFolder:path,folders:[{name:'project',scheme:'vscode-remote',path}]});
  api.host = host(work);
  const f = await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="registered"]');
  const path = () => f.root.querySelector('.desktop-current-folder code')?.textContent;
  assert.equal(path(),work);
  for (const change of [{editorMachineIdentity:other},{trusted:false},{workspaceHost:false},{remoteName:'wsl'},host(root+'-other/src')]) {
    api.notify({...api.host,...change});
    assert.equal(path(),undefined);
  }
  api.notify(api.host);
  assert.equal(path(),work);
  api.state.registeredServers.push({...server,id:'ambiguous',machineKey:'separate'});
  await f.app.refresh();
  assert.equal(path(),undefined);
});

test('a Remote SSH window on the coordinator groups its accessible local registration before the first chat',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'yed1z-editor-host-')), folder = join(dir,'projects');
  await mkdir(folder);
  const app = new Application({directory:join(dir,'state'),staticDir:dir,config:{...defaultConfig(),port:0,
    targets:[{kind:'local',id:'local',nodeId:'coordinator',workspaceRoot:folder,commands:[]}],
    providers:[],nodes:[],resourceGroups:[]}});
  t.after(async()=>{ await app.close(); await rm(dir,{recursive:true,force:true}); });
  const admin = app.store.createUser('Admin','admin'), otherUser = app.store.createUser('Other','operator');
  const origin = 'http://127.0.0.1:' + await app.listen();
  const bootstrap = async (token:string) => {
    const response = await new GatewayClient(origin,token).request('GET','/api/bootstrap',undefined,AbortSignal.timeout(10_000));
    assert.equal(response.status,200);
    return await response.json() as Bootstrap;
  };
  const api = new RemoteApi();
  api.state = await bootstrap(admin.token);
  const fingerprint = await machineFingerprint();
  assert.equal(api.state.coordinatorMachineIdentity,fingerprint);
  assert.equal(api.state.registeredServers?.[0]?.observation,undefined);
  assert.equal((await bootstrap(otherUser.token)).coordinatorMachineIdentity,undefined);
  const web = await fetch(origin+'/api/bootstrap',{headers:{authorization:'Bearer '+admin.token}});
  assert.equal((await web.json() as Bootstrap).coordinatorMachineIdentity,undefined);

  api.host = {...remote,editorMachineIdentity:fingerprint,machine:'Unrelated display name'};
  const f = await setup(t,api,undefined,'');
  const item = '.desktop-directory [data-start-server="configured:local"]';
  assert.equal(f.root.querySelector('#native-start-title')?.textContent,'Questo PC');
  assert.equal(f.root.querySelectorAll('#native-start [data-start-server]').length,1);
  assert.equal(f.root.querySelector('#native-start '+item+' .server-root-path')?.textContent,folder);
  assert.equal(f.root.querySelector('#native-start '+item+' .server-entry-name')?.textContent,'local');
  assert.ok(!f.root.querySelector('#native-start')?.textContent?.includes('Nessun server registrato'));
  f.click('#project-select');
  assert.equal(f.root.querySelectorAll('#working-folder-picker [data-start-server]').length,1);
  f.click('#working-folder-picker '+item);
  await f.flush();
  assert.equal(f.root.querySelector('.desktop-workspace-dialog'),null);
  assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('server'),'configured:local');
  assert.ok(api.calls.some(call=>call.path.startsWith('/api/workbench/servers/configured%3Alocal/conversations?')));
  assert.equal(f.root.querySelector<HTMLButtonElement>('#home-new-conversation')?.disabled,false);
});

test('Remote SSH grouping requires a trusted matching workspace host and retains read-only grants',async t=>{
  const api = new RemoteApi();
  api.state.workbenchFeatures = {serverConversations:true};
  api.state.coordinatorMachineIdentity = other;
  const server = {id:'registered',targetId:'ssh',label:'Studio',kind:'ssh' as const,source:'configured' as const,
    rootPath:'/home/dev',memberIds:[],version:1,canBrowse:true,canBind:false,canManage:false,diagnostics:[],
    state:'verified' as const,observation:{schema:'yed1z.workspace.v1' as const,targetId:'ssh',machineIdentity:identity,
      hostname:'alias',rootPath:'/home/dev',path:'/home/dev',relativePath:'.',checkedAt:'',directoryIdentity:'one'}};
  api.state.registeredServers = [server,{...server,id:'coordinator',targetId:'main',label:'PC',kind:'local',observation:undefined}];
  api.host = {...remote,editorMachineIdentity:undefined};
  const f = await setup(t,api,undefined,'');
  f.click('#project-select');
  const groups = () => [...f.root.querySelectorAll<HTMLElement>('.desktop-directory [data-start-server]')].map(e=>e.dataset.startServer);
  assert.deepEqual(groups(),[]);
  api.notify(remote);
  assert.deepEqual(groups(),['registered','registered']);
  assert.equal(f.root.querySelectorAll('#native-start [data-start-server="registered"]').length,1);
  assert.equal(f.root.querySelectorAll('#working-folder-picker [data-start-server="registered"]').length,1);
  for (const change of [{trusted:false},{workspaceHost:false},{remoteName:'dev-container'},{remoteName:'wsl'},
    {editorMachineIdentity:'machine-sha256:'+'c'.repeat(64)}]) {
    api.notify({...remote,...change});
    assert.deepEqual(groups(),[]);
  }
  api.notify(remote);
  server.canBrowse = false;
  await f.app.refresh();
  assert.deepEqual(groups(),[]);
  server.canBrowse = true;
  api.state.registeredServers.push({...server,id:'ambiguous',machineKey:'separate'});
  await f.app.refresh();
  assert.deepEqual(groups(),[]);
  api.state.registeredServers.pop();
  await f.app.refresh();
  assert.deepEqual(groups(),['registered','registered']);
  f.click('#working-folder-picker .desktop-directory [data-start-server]');
  assert.equal(f.root.querySelector('#home-new-conversation'),null);
  assert.equal(f.root.querySelector('#project-select')?.getAttribute('data-server-id'),'registered');
  assert.equal(f.root.querySelector('.desktop-workspace-dialog'),null);
  assert.equal(api.calls.some(call=>call.path.includes('/servers/desktop/')),false);
});

const explorer = '#wb-activitybar [data-activity="explorer"]';
const registration = (id:string,machineIdentity:string) => ({
  id,targetId:id,label:id,kind:'ssh' as const,source:'configured' as const,machineKey:id,rootPath:'/home/dev',
  memberIds:[],version:1,canBrowse:true,canBind:true,canManage:false,diagnostics:[],state:'verified' as const,
  observation:{schema:'yed1z.workspace.v1' as const,targetId:id,machineIdentity,hostname:'alias',
    rootPath:'/home/dev',path:'/home/dev',relativePath:'.',checkedAt:'',directoryIdentity:id},
});

// Both machines deliberately share paths, hostname and filenames. Only the
// verified machine and the selected registration can disambiguate them.
class ExplorerApi extends RemoteApi {
  surfaces:string[]=[];
  opened:Array<{server?:string;root:string;path:string}>=[];
  openIdeSurface = async (surface:string)=>{ this.surfaces.push(surface); };
  openChatFile = async (target:ChatFileTarget,path:string)=>{ this.opened.push({server:target.serverId,root:target.path,path}); };
  constructor(host:HostContext,chatServer='far') {
    super();
    this.host=host;
    this.state.workbenchFeatures={serverConversations:true,serverExplorer:true};
    const servers=this.state.registeredServers=[registration('near',identity),registration('far',other)];
    const server=servers.find(server=>server.id===chatServer)!;
    Object.assign(this.state.projects[0]!,{serverId:server.id,targetId:server.id,serverConversationHome:true,workspace:'.',
      serverDirectory:{path:server.rootPath,machineIdentity:server.observation.machineIdentity,directoryIdentity:server.id}});
    const chat=this.state.conversations[0]!;
    chat.serverId=server.id;
    chat.messages[1]!.text='Leggi `README.md`.';
  }
  override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
    const route=/^\/api\/workbench\/servers\/(near|far)\/(tree|file|conversations)\?/.exec(path);
    if (!route) return super.request<T>(method,path,body);
    this.calls.push({method,path,body});
    const [,serverId,action]=route;
    const url=new URL(path,'https://portal.test');
    const requested=url.searchParams.get('path');
    if (action==='conversations') {
      const items=url.searchParams.get('scope')==='mine' ? this.state.conversations.filter(chat=>chat.serverId===serverId):[];
      return {items,total:items.length,nextCursor:null} as T;
    }
    if (action==='tree') return {serverId,path:requested,rootPath:'/home/dev',omitted:0,
      entries:[{kind:'file',name:'README.md',path:requested+'/README.md'}]} as T;
    return {path:requested,content:'hello-'+serverId,bytes:('hello-'+serverId).length,sha256:'c'.repeat(64)} as T;
  }
}

for (const [label,host] of [
  ['local VS Code',{host:'PC',trusted:true,endpoint:remote.endpoint,localServerRoot:'C:\\Users',localDevice:'d'.repeat(64)}],
  ['Remote SSH on another server',remote],
  ['Remote SSH without identity',{...remote,editorMachineIdentity:undefined}],
  ['Remote SSH without workspace trust',{...remote,editorMachineIdentity:other,trusted:false}],
  ['VS Code outside the SSH workspace host',{...remote,editorMachineIdentity:other,workspaceHost:false}],
] as const) test(label+' browses a registered server and previews its files inside YED1Z before opening a chat',async t=>{
  const api=new ExplorerApi(host);
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="far"]');
  await f.flush();
  f.click(explorer); await f.flush();
  assert.deepEqual(api.surfaces,[]);
  assert.equal(f.root.querySelector('.wb-native-explorer'),null);
  assert.ok(f.root.querySelector('.wb-folder-tile'));
  f.click('.wb-file-tree .wb-tree-row'); await f.flush();
  assert.match(f.root.querySelector('.wb-preview-dialog[open]')?.textContent ?? '',/hello-far/);
  assert.deepEqual(api.opened,[]);
  assert.ok(api.calls.some(c=>c.path==='/api/workbench/servers/far/file?path=%2Fhome%2Fdev%2FREADME.md&view=explorer'));
});

test('VS Code switches Explorer with the selected server and discards another machine’s tree',async t=>{
  const api=new ExplorerApi(remote);
  const f=await setup(t,api,undefined,'');
  for(const id of ['near','far','near']) {
    f.click('#project-select');
    f.click('#working-folder-picker [data-start-server="'+id+'"]');
    await f.flush();
    f.click(explorer); await f.flush();
    assert.equal(!!f.root.querySelector('.wb-native-explorer'),id==='near',id);
    assert.equal(!!f.root.querySelector('.wb-file-tree .wb-tree-row'),id==='far',id);
    f.click('#view-back');
  }
  assert.deepEqual(api.surfaces,['explorer','explorer']);
  assert.ok(!api.calls.some(c=>c.path.startsWith('/api/workbench/servers/near/tree?')));
});

for(const id of ['near','far']) test('Remote SSH routes a chat link to the '+id+' server on the matching Explorer surface',async t=>{
  const api=new ExplorerApi(remote,id);
  const scope={serverId:id,targetId:id,projectWorkspace:'.',workspace:'project',path:'/home/dev/project',
    directoryIdentity:'project',machineIdentity:id==='near'?identity:other};
  api.state.conversations[0]!.serverScope=scope;
  const f=await setup(t,api,undefined,'#view=control&server='+id+'&conversation=c1');
  await f.flush();
  f.click('.assistant .chat-file-link'); await f.flush();
  assert.deepEqual(api.opened,id==='near'?[{server:id,root:scope.path,path:'README.md'}]:[]);
  assert.deepEqual(api.surfaces,[]);
  if(id==='near') {
    assert.equal(f.root.querySelector('.wb-file-tree'),null);
    assert.ok(!api.calls.some(c=>c.path.includes('/file?')));
  } else {
    assert.ok(api.calls.some(c=>c.path==='/api/workbench/servers/far/file?path=%2Fhome%2Fdev%2Fproject%2FREADME.md&view=explorer'));
    assert.match(f.root.querySelector('#page-view')?.textContent ?? '',/hello-far/);
    assert.ok(f.root.querySelector('.wb-file-tree .wb-tree-row[aria-selected="true"]'));
  }
});

test('This PC in a local VS Code window keeps Explorer and chat files in the native editor',async t=>{
  const root='C:\\Users', device='d'.repeat(64);
  const api=new ExplorerApi({host:'PC',trusted:true,endpoint:remote.endpoint,localServerRoot:root,localDevice:device});
  Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:true});
  const project=api.state.projects[0]!,chat=api.state.conversations[0]!;
  delete project.serverId; delete project.serverDirectory; delete project.serverConversationHome;
  delete project.workspace; delete project.targetId; delete chat.serverId;
  project.editorFolder={path:root,host:'PC',deviceRoot:true,device};
  chat.editorChatFolder={path:root+'\\Ada\\project',workspace:'Ada/project',directoryIdentity:'one',rootIdentity:'two'};
  const f=await setup(t,api,undefined,'#view=control&server=desktop&conversation=c1');
  await f.flush();
  f.click('.assistant .chat-file-link'); await f.flush();
  assert.deepEqual(api.opened,[{server:undefined,root:chat.editorChatFolder.path,path:'README.md'}]);
  f.click(explorer); await f.flush();
  assert.deepEqual(api.surfaces,['explorer']);
  assert.ok(f.root.querySelector('.wb-native-explorer'));
  assert.equal(f.root.querySelector('.wb-file-tree'),null);
  assert.ok(!api.calls.some(c=>c.path.includes('/tree?')||c.path.includes('/file?')));
});

test('a remote read-only grant permits preview, hides writes and discards the preview after revocation',async t=>{
  const api=new ExplorerApi(remote);
  const far=api.state.registeredServers![1]!;
  far.canBind=false;
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="far"]');
  await f.flush();
  f.click(explorer); await f.flush();
  const toolbar=f.root.querySelector('.wb-explorer-toolbar');
  assert.ok(toolbar);
  assert.deepEqual([...toolbar.querySelectorAll('button')].map(button=>button.title),['Aggiorna file','Copia percorso']);
  f.click('.wb-file-tree .wb-tree-row'); await f.flush();
  assert.match(f.root.querySelector('.wb-preview-dialog[open]')?.textContent ?? '',/hello-far/);
  far.canBrowse=false;
  await f.app.refresh(); await f.flush();
  assert.equal(f.root.querySelector('.wb-preview-dialog[open],.wb-file-tree .wb-tree-row'),null);
  assert.deepEqual(api.surfaces,[]);
  assert.deepEqual(api.opened,[]);
});

test('a restricted foreign root never opens native Explorer or fetches a directory',async t=>{
  const api=new ExplorerApi(remote);
  api.state.registeredServers![1]!.rootAccess='restricted';
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="far"]');
  await f.flush();
  f.click(explorer); await f.flush();
  assert.deepEqual(api.surfaces,[]);
  assert.equal(f.root.querySelector('.wb-native-explorer,.wb-tree-row'),null);
  assert.ok(!api.calls.some(c=>c.path.includes('/tree?') || c.path.includes('/file?')));
});

test('an observation for a different target cannot trigger the native SSH handoff',async t=>{
  const api=new ExplorerApi(remote);
  api.state.registeredServers![0]!.observation!.targetId='stale';
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="near"]'); await f.flush();
  f.click(explorer); await f.flush();
  assert.deepEqual(api.surfaces,[]);
  assert.ok(f.root.querySelector('.wb-file-tree .wb-tree-row'));
});

test('a Remote SSH host change invalidates a native handoff without a new server selection',async t=>{
  const api=new ExplorerApi(remote);
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="near"]'); await f.flush();
  f.click(explorer); await f.flush();
  assert.ok(f.root.querySelector('.wb-native-explorer'));
  api.notify({...remote,editorMachineIdentity:other});
  await f.flush();
  assert.equal(f.root.querySelector('.wb-native-explorer'),null);
  assert.ok(f.root.querySelector('.wb-file-tree .wb-tree-row'));
  api.notify(remote); await f.flush();
  assert.ok(f.root.querySelector('.wb-native-explorer'));
  assert.equal(f.root.querySelector('.wb-file-tree'),null);
  assert.deepEqual(api.surfaces,['explorer'],'A background update must not focus the editor');
});

const linuxDesktop:HostContext={
  host:'PC',machine:'alias',endpoint:remote.endpoint,trusted:true,workspaceHost:true,
  editorMachineIdentity:identity,localDevice:'d'.repeat(64),localServerRoot:'/home/dev',
  folders:[{name:'dev',path:'/home/dev',scheme:'file'}],activeFolder:'/home/dev',
};
for (const [label,host] of [['Remote SSH',remote],['Linux desktop',linuxDesktop]] as const)
test(label+' recognizes a coordinator registration only while its machine proof matches',async t=>{
  const api=new ExplorerApi(host);
  const local=api.state.registeredServers![0]!;
  local.kind='local';
  local.state='configured';
  delete local.observation;
  api.state.coordinatorMachineIdentity=identity;
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="near"]'); await f.flush();
  f.click(explorer); await f.flush();
  assert.ok(f.root.querySelector('.wb-native-explorer'));
  assert.deepEqual(api.surfaces,['explorer']);
  if (host===remote) delete api.state.coordinatorMachineIdentity;
  else api.state.coordinatorMachineIdentity=other;
  await f.app.refresh(); await f.flush();
  assert.equal(f.root.querySelector('.wb-native-explorer'),null);
  assert.ok(f.root.querySelector('.wb-file-tree .wb-tree-row'));
  f.click('.wb-file-tree .wb-tree-row'); await f.flush();
  assert.match(f.root.querySelector('.wb-preview-dialog[open]')?.textContent ?? '',/hello-near/);
  assert.deepEqual(api.surfaces,['explorer']);
  assert.deepEqual(api.opened,[]);
});

test('Linux desktop does not trust a stale matching observation over a different coordinator identity',async t=>{
  const api=new ExplorerApi(linuxDesktop,'near');
  api.state.registeredServers![0]!.kind='local';
  api.state.coordinatorMachineIdentity=other;
  const f=await setup(t,api,undefined,'#view=control&server=near&conversation=c1');
  await f.flush();
  f.click('.assistant .chat-file-link'); await f.flush();
  assert.match(f.root.querySelector('#page-view')?.textContent ?? '',/hello-near/);
  assert.deepEqual(api.opened,[]);
  assert.deepEqual(api.surfaces,[]);
});

const terminalIcon = '#wb-activitybar [data-activity="terminal"]';
test('a late VS Code host message avoids preparing a duplicate shell when restoring an SSH conversation',async t=>{
  const api=new ExplorerApi(remote,'near');
  api.onHost=handler=>{api.notify=handler;return ()=>{};};
  const launches:unknown[]=[];
  Object.assign(api,{openServerTerminal:async(target:unknown)=>{launches.push(target);}});
  const f=await setup(t,api,undefined,'#view=control&server=near&conversation=c1');
  await f.flush();
  assert.equal(api.calls.some(c=>c.path.includes('/terminals')),false);
  api.notify(remote); await f.flush();
  assert.equal(launches.length,0);
  f.click(terminalIcon); await f.flush();
  assert.ok(f.root.querySelector('.wb-native-terminal'));
  assert.equal(launches.length,1);
  assert.equal(api.calls.some(c=>c.path.includes('/terminals')),false);
});

test('native terminal opens the current SSH folder only on click and returns to the embedded terminal on a different host',async t=>{
  const api=new ExplorerApi(remote,'near');
  const launches:unknown[]=[];
  Object.assign(api,{openServerTerminal:async(target:unknown)=>{launches.push(target);}});
  const f=await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="near"]'); await f.flush();
  assert.deepEqual(launches,[]);
  assert.equal(api.calls.some(c=>c.path.includes('/terminals')),false);
  f.click(terminalIcon); await f.flush();
  assert.ok(f.root.querySelector('#page-view .wb-native-terminal'));
  assert.equal(f.root.querySelector('.wb-terminal-viewport,.wb-terminal-sidebar'),null);
  const target={userId:api.state.user.id,serverId:'near',targetId:'near',path:'/home/dev',directoryIdentity:'near'};
  assert.deepEqual(launches,[target]);
  await f.app.refresh(); await f.flush();
  assert.equal(launches.length,1);
  f.click('#page-view .wb-native-terminal button'); await f.flush();
  assert.deepEqual(launches,[target,target]);
  assert.equal(api.calls.some(c=>c.path.includes('/terminals')),false);
  api.notify({...remote,editorMachineIdentity:other}); await f.flush();
  assert.equal(f.root.querySelector('.wb-native-terminal'),null);
  assert.ok(f.root.querySelector('.wb-terminal-page .wb-terminal-viewport'));
  assert.ok(api.calls.some(c=>c.path==='/api/workbench/terminals'));
  api.notify(remote); await f.flush();
  assert.ok(f.root.querySelector('.wb-native-terminal'));
  assert.equal(f.root.querySelector('.wb-terminal-viewport'),null);
  assert.equal(launches.length,2);
  assert.deepEqual(api.surfaces,[]);
});

test('VS Code uses the embedded terminal for another server even with the same folder and hostname',async t=>{
  const api=new ExplorerApi(remote);
  let launches=0;
  Object.assign(api,{openServerTerminal:async()=>{++launches;}});
  const f=await setup(t,api,undefined,'#view=control&server=far&conversation=c1');
  f.click(terminalIcon); await f.flush();
  assert.equal(f.root.querySelector('.wb-native-terminal'),null);
  assert.ok(f.root.querySelector('#page-view .wb-terminal-page .wb-terminal-viewport'));
  assert.ok(f.root.querySelector('#wb-context-panel .wb-terminal-sidebar'));
  assert.equal(launches,0);
  assert.ok(api.calls.some(c=>c.path==='/api/workbench/terminals'));
});

test('a pending native terminal handoff is canceled on navigation without a fallback shell',async t=>{
  const api=new ExplorerApi(remote,'near');
  const gate=Promise.withResolvers<void>();
  let launches=0,cancels=0;
  Object.assign(api,{openServerTerminal:async()=>{++launches;await gate.promise;},cancelTerminalHandoff:()=>++cancels});
  const f=await setup(t,api,undefined,'#view=control&server=near&conversation=c1');
  f.click(terminalIcon); await f.flush();
  assert.ok(f.root.querySelector('.wb-native-terminal[aria-busy] button:disabled'));
  f.click(terminalIcon); await f.flush();
  assert.equal(launches,1);
  f.click('#wb-activitybar [data-activity="conversations"]');
  gate.reject(new Error('stale'));
  await f.flush();
  assert.equal(cancels,1);
  assert.equal(f.root.querySelector('.wb-native-terminal,.wb-error'),null);
  assert.equal(api.calls.some(c=>c.path.includes('/terminals')),false);
});

test('This PC uses the native terminal for the selected Windows chat folder without preparing an embedded PTY',async t=>{
  const root='C:\\Users', device='d'.repeat(64);
  const api=new ExplorerApi({host:'PC',trusted:true,endpoint:remote.endpoint,localServerRoot:root,localDevice:device});
  Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:true});
  const project=api.state.projects[0]!,chat=api.state.conversations[0]!;
  delete project.serverId;delete project.serverDirectory;delete project.serverConversationHome;
  delete project.workspace;delete project.targetId;delete chat.serverId;
  project.editorFolder={path:root,host:'PC',deviceRoot:true,device};
  chat.editorChatFolder={path:root+'\\Ada\\project',workspace:'Ada/project',directoryIdentity:'one',rootIdentity:'two'};
  const launches:unknown[]=[];
  let embedded=0;
  Object.assign(api,{desktopPty:async()=>{++embedded;},openDesktopTerminal:async(target:unknown)=>{
    launches.push(target);
    if(launches.length===1) throw Error('Cartella da verificare');
  }});
  const f=await setup(t,api,undefined,'#view=control&server=desktop&conversation=c1');
  const draft=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value='Da conservare';
  draft.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('#wb-mobile-activities [data-activity="terminal"]'); await f.flush();
  assert.match(f.root.querySelector('.wb-native-terminal .wb-error')?.textContent ?? '',/Cartella da verificare/);
  const target={userId:api.state.user.id,path:chat.editorChatFolder.path,conversationId:'c1'};
  assert.deepEqual(launches,[target]);
  f.click('.wb-native-terminal button'); await f.flush();
  assert.equal(f.root.querySelector('.wb-native-terminal .wb-error'),null);
  assert.deepEqual(launches,[target,target]);
  f.click('#view-back');await f.flush();
  assert.equal(draft.value,'Da conservare');
  assert.equal(embedded,0);
  assert.equal(api.calls.some(c=>c.path.includes('/terminals')),false);
});

for (const id of ['near','far']) test('Explorer upload uses the selected SSH registration on the '+id+' surface',async t=>{
  const api = new ExplorerApi(remote,id);
  const base = api.request.bind(api);
  const writes:unknown[] = [];
  api.request = async <T>(method:string,path:string,body?:unknown)=>{
    if (!path.endsWith('/upload')) return base<T>(method,path,body);
    writes.push({method,path,body});
    return {path:'/home/dev/report.txt',bytes:2,sha256:'f'.repeat(64)} as T;
  };
  const f = await setup(t,api,undefined,'');
  f.click('#native-start [data-start-server="'+id+'"]');
  await f.flush();
  f.click(explorer); await f.flush();
  const surface = id === 'near' ? '.wb-native-explorer' : '.wb-folder-content';
  assert.ok(f.root.querySelector('.wb-upload:not([hidden])'));
  const event = new f.dom.window.Event('drop',{bubbles:true,cancelable:true});
  Object.defineProperty(event,'dataTransfer',{value:{types:['Files'],files:[new f.dom.window.File(['ok'],'report.txt')]}});
  f.root.querySelector(surface)!.dispatchEvent(event);
  await f.flush();
  assert.deepEqual(writes,[{method:'POST',path:'/api/workbench/servers/'+id+'/upload',
    body:{parent:'/home/dev',name:'report.txt',content:'b2s='}}]);
  assert.match(f.root.querySelector('#toasts')!.textContent!,/report\.txt/);
  if (id === 'near') assert.equal(api.calls.some(call=>call.path.includes('/tree?')),false);
});
