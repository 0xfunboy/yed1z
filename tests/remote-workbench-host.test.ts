import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { machineFingerprint } from '../src/execution/workbench-fs.ts';
import type { Bootstrap } from '../src/contracts.ts';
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
