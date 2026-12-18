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
import type { HostContext } from '../web/api.ts';

const identity = 'machine-sha256:' + 'a'.repeat(64);
const other = 'machine-sha256:' + 'b'.repeat(64);
const remote: HostContext = {host:'Remote SSH',endpoint:'https://yed1z.ai',machine:'PC',trusted:true,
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
  const root = '/home/funboy', work = root+'/INFERENCE/DS41F1214';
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
