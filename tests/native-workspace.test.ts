import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, recordDetails, runFixture, setup } from './fixtures/control-room.ts';
import type { HostContext } from '../web/api.ts';
import type { LocalProjectFolderAction } from '../src/workbench-types.ts';

function requestAutomatic(f: Awaited<ReturnType<typeof setup>>) {
  const approval = f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  approval.value = 'automatic';
  approval.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(approval.value, 'manual', 'Choosing Automatic still requires confirmation.');
  const dialog = f.root.querySelector<HTMLDialogElement>('dialog.automatic-approval-dialog[open]');
  assert.ok(dialog);
  return dialog;
}

for (const text of ['Controlla il materiale disponibile per questo turno.','Crea il file approved.txt con il contenuto concordato.'])
for (const automatic of [false,true]) test(`linked desktop chat preserves the selected mode and authenticated session with ${automatic ? 'explicit automatic' : 'manual default'} approvals: ${text}`,async t=>{
  const api=new FixtureApi();api.native=true;
  api.state.workbenchFeatures={editorWorkspace:true,editorSessions:true};
  const project=api.state.projects[0]!;
  delete project.targetId;delete project.workspace;
  project.editorFolder={path:'/home/operator',host:'Desktop'};
  api.state.executionContexts=[{projectId:project.id,configured:false,commands:[],deployments:[]}];
  Object.assign(api,{onHost(listener:(host:HostContext)=>void){
    listener({endpoint:'https://portal.example.invalid',host:'Desktop',trusted:true,localFolderPicker:true,
      folders:[{name:'operator',path:'/home/operator',scheme:'file'}]});return()=>{};
  }});
  const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  await f.flush();
  const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const mode=f.root.querySelector<HTMLSelectElement>('#mode-select')!;
  mode.value='chat';mode.dispatchEvent(new f.dom.window.Event('change'));
  input.value=text;
  input.dispatchEvent(new f.dom.window.Event('input'));
  const approval=f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  assert.equal(approval.value,'manual');
  if(automatic) f.buttonText('Attiva', requestAutomatic(f)).click();
  assert.equal(f.root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
  f.root.querySelector('#composer')!.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
  await f.flush();
  const message=api.calls.find(call=>call.method==='POST'&&call.path.endsWith('/messages'))?.body;
  assert.ok(message);
  assert.equal(message.mode,'chat','A workspace action does not override the selected Chat workflow.');
  assert.equal(message.editorProjectId,project.id,'The host must connect the project session even without a lexical filesystem intent.');
  assert.equal(message.editorScope,null,'Only the extension host may supply the editor credential.');
  assert.equal(message.editorRootHint,undefined);
  assert.deepEqual(message.editorAutomatic,automatic ? {path:project.editorFolder.path} : undefined);
  assert.deepEqual(message.permissions,{write:automatic,commands:automatic,deploy:false});
  assert.equal(approval.value,automatic ? 'automatic' : 'manual');
});

test('registered server chat confirms automatic writes without requesting local execution',async t=>{
  const api=new FixtureApi();
  api.state.projects[0]!.serverId='configured:coordinator';
  const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  const mode=f.root.querySelector<HTMLSelectElement>('#mode-select')!;
  mode.value='chat';mode.dispatchEvent(new f.dom.window.Event('change'));
  const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Crea il file approved.txt con il contenuto concordato.';
  input.dispatchEvent(new f.dom.window.Event('input'));
  const approval=f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  const dialog = requestAutomatic(f);
  assert.doesNotMatch(dialog.textContent!, /comandi locali|file fuori dalla cartella/);
  f.buttonText('Attiva',dialog).click();
  f.root.querySelector('#composer')!.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
  await f.flush();
  const message=api.calls.find(call=>call.method==='POST'&&call.path.endsWith('/messages'))?.body;
  assert.ok(message);
  assert.equal(message.mode,'chat');
  assert.equal(message.useSelectedWorkspaceModel,undefined);
  assert.deepEqual(message.permissions,{write:true,commands:true,deploy:false});
  assert.equal('editorScope' in message,false);
  assert.equal('editorAutomatic' in message,false);
  assert.equal(approval.value,'automatic');
});

class WindowsChatApi extends FixtureApi {
  override native = true;
  root = 'C:\\Users';
  device = 'a'.repeat(64);
  folder = {path:'C:\\Users\\Bianca\\Source\\Repos', workspace:'Source/Repos', directoryIdentity:'dir1', rootIdentity:'root1'};
  constructor() {
    super();
    this.state.workbenchFeatures = {editorWorkspace:true,editorSessions:true,messageEditing:true,turnWorkspaceBinding:true};
    const project = this.state.projects[0]!;
    delete project.targetId; delete project.workspace;
    project.editorFolder = {host:'PC',path:this.root,deviceRoot:true,device:this.device};
    this.state.conversations[0]!.editorChatFolder = this.folder;
  }
  onHost(listener:(host:HostContext)=>void) {
    listener({endpoint:'https://portal.example.invalid',host:'PC',trusted:true,localServerRoot:this.root,localDevice:this.device});
    return ()=>{};
  }
  override async request<T>(method:string,path:string,body?:any):Promise<T> {
    if (method === 'POST' && /^\/api\/conversations\/c1\/(messages|rewrite)$/.test(path)) {
      this.calls.push({method,path,body});
      return (body.queue ? {queued:true,id:body.queue.id} : {...runFixture('succeeded'),mode:'chat'}) as T;
    }
    return super.request<T>(method,path,body);
  }
  get turns() { return this.calls.filter(call => call.path.endsWith('/messages') || call.path.endsWith('/rewrite')); }
}

for (const flow of ['direct','queued','rewrite','terminal']) test('Windows chat keeps confirmed automation after a '+flow+' request until Manual is selected', async t => {
  const api = new WindowsChatApi();
  if (flow === 'queued') {
    api.state.followupQueues = {c1:{items:[]}};
    api.state.runs.push({...runFixture(),mode:'chat'});
  }
  const f = await setup(t,api);
  const approval = f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  const notice = f.root.querySelector<HTMLElement>('#composer-next')!;
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const prompt = flow === 'terminal' ? 'Terminale: Get-Command Godot' : 'Controlla con PowerShell se Godot è installato.';
  const dialog = requestAutomatic(f);
  assert.match(dialog.textContent!,/senza altre conferme.*rete.*file fuori dalla cartella/);
  f.buttonText('Attiva',dialog).click();
  assert.equal(approval.value,'automatic');
  assert.equal(notice.hidden,true);
  assert.doesNotMatch(f.root.textContent!,/senza altre conferme.*rete.*file fuori dalla cartella/);
  if (flow === 'rewrite') {
    f.click('.chat-message-edit');
    const edit = f.root.querySelector<HTMLTextAreaElement>('.message-rewrite-dialog textarea')!;
    edit.value=prompt; edit.dispatchEvent(new f.dom.window.Event('input'));
    assert.equal(f.root.querySelector('.message-rewrite-dialog .composer-next'),null);
    f.buttonText('Salva e reinvia').click();
  } else {
    input.value=prompt; input.dispatchEvent(new f.dom.window.Event('input')); f.click('#send');
  }
  await f.flush();
  const first = api.turns[0]!;
  assert.ok(first);
  assert.equal(first.path.endsWith('/rewrite'),flow==='rewrite');
  assert.equal(!!first.body.queue,flow==='queued');
  assert.deepEqual(first.body.editorAutomatic,{path:api.folder.path,directoryIdentity:api.folder.directoryIdentity});
  assert.deepEqual(first.body.permissions,{write:flow!=='terminal',commands:true,deploy:false});
  assert.equal(first.body.editorProjectId,'p1');
  assert.equal(first.body.editorScope,null);
  assert.equal(approval.value,'automatic');
  assert.equal(notice.hidden,true);
  input.value='Controlla anche Blender.'; input.dispatchEvent(new f.dom.window.Event('input'));
  f.click('#send'); await f.flush();
  assert.equal(api.turns.length,2);
  assert.deepEqual(api.turns[1]!.body.editorAutomatic,first.body.editorAutomatic);
  assert.deepEqual(api.turns[1]!.body.permissions,{write:true,commands:true,deploy:false});
  assert.equal(f.root.querySelector('.automatic-approval-dialog[open]'),null);

  approval.value='manual'; approval.dispatchEvent(new f.dom.window.Event('change'));
  input.value='Controlla la versione.'; input.dispatchEvent(new f.dom.window.Event('input'));
  f.click('#send'); await f.flush();
  assert.equal(api.turns.length,3);
  assert.equal('editorAutomatic' in api.turns[2]!.body,false);
  assert.deepEqual(api.turns[2]!.body.permissions,{write:false,commands:false,deploy:false});
  assert.equal(approval.value,'manual');
});

for (const action of ['cancel','close','change folder']) test('Windows chat stays manual on unconfirmed automation: '+action,async t=>{
  const api = new WindowsChatApi();
  const f = await setup(t,api);
  const dialog = requestAutomatic(f);
  if (action==='cancel') f.buttonText('Annulla',dialog).click();
  else if (action==='close') dialog.close();
  else {
    api.folder.directoryIdentity = 'dir2';
    await f.app.refresh();
    if (dialog.open) f.buttonText('Attiva',dialog).click();
  }
  assert.equal(f.root.querySelector<HTMLSelectElement>('#approval-mode')!.value,'manual');
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Controlla la versione di PowerShell.'; input.dispatchEvent(new f.dom.window.Event('input'));
  f.click('#send'); await f.flush();
  assert.equal(api.turns.length,1);
  assert.equal('editorAutomatic' in api.turns[0]!.body,false);
  assert.deepEqual(api.turns[0]!.body.permissions,{write:false,commands:false,deploy:false});
});

test('Windows chat restores only the same user, device and directory after reopening',async t=>{
  const first = await setup(t,new WindowsChatApi());
  const dialog = requestAutomatic(first);
  assert.equal(dialog.querySelector('.conversation-tool-location code')?.textContent,new WindowsChatApi().folder.path);
  first.buttonText('Attiva',dialog).click();
  const saved = {...first.dom.window.localStorage};
  for (const change of ['none','device','directory','user']) {
    const api = new WindowsChatApi();
    if (change==='device') api.device='b'.repeat(64);
    if (change==='directory') api.folder.directoryIdentity='different';
    if (change==='user') {
      api.state.user.id='u2';
      api.state.projects[0]!.ownerId='u2';
      api.state.conversations[0]!.ownerId='u2';
    }
    const f=await setup(t,api,win=>Object.assign(win.localStorage,saved));
    const approval=f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
    assert.equal(approval.value,change==='none'?'automatic':'manual',change);
    if (change==='none') {
      f.click('#mission-settings');
      f.buttonText('Usa questi limiti').click();
      assert.equal(approval.value,'automatic','Saving unrelated limits preserves the choice.');
    }
  }
});

test('a custom turn pauses native automation without replacing the confirmed chat preference',async t=>{
  const api = new WindowsChatApi();
  const f = await setup(t,api);
  f.buttonText('Attiva', requestAutomatic(f)).click();
  f.click('#mission-settings');
  const commands = f.root.querySelectorAll<HTMLInputElement>('.autonomy-actions input')[1]!;
  assert.equal(commands.checked,true);
  commands.click();
  f.buttonText('Usa questi limiti').click();
  const approval = f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  assert.equal(approval.value,'custom');
  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Controlla la versione di PowerShell.'; input.dispatchEvent(new f.dom.window.Event('input'));
  f.click('#send'); await f.flush();
  assert.equal('editorAutomatic' in api.turns[0]!.body,false);
  assert.deepEqual(api.turns[0]!.body.permissions,{write:true,commands:false,deploy:false});
  assert.equal(approval.value,'automatic');
});

for (const change of ['folder','unselected','trash','custom']) test('no native automation for '+change+' in a desktop chat',async t=>{
  const api = new WindowsChatApi();
  if (change==='unselected') delete api.state.conversations[0]!.editorChatFolder;
  const f = await setup(t,api);
  const approval = f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
  if (change==='custom') {
    f.click('#mission-settings');
    const actions = f.root.querySelectorAll<HTMLInputElement>('.autonomy-actions input');
    actions[0]!.click(); actions[1]!.click();
    f.buttonText('Usa questi limiti').click();
    assert.equal(approval.value,'custom');
  } else if (change==='unselected') {
    assert.equal(approval.querySelector<HTMLOptionElement>('option[value=automatic]')!.disabled,true);
    assert.equal(approval.value,'manual');
  } else {
    f.buttonText('Attiva',requestAutomatic(f)).click();
  }
  if (change==='folder') {
    api.folder.directoryIdentity='dir2';
    await f.app.refresh();
    assert.equal(approval.value,'manual');
  }
  const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value=change==='trash'?'Elimina il file notes.txt':'Controlla la versione di PowerShell.';
  input.dispatchEvent(new f.dom.window.Event('input'));
  f.click('#send'); await f.flush();
  assert.equal(api.turns.length,1);
  assert.equal('editorAutomatic' in api.turns[0]!.body,false);
  if (change==='folder' || change==='trash') assert.deepEqual(api.turns[0]!.body.permissions,{write:false,commands:false,deploy:false});
  if (change==='trash') assert.equal(approval.value,'automatic');
});

test('a project can create a folder on the local PC and open the native Explorer',async t=>{
  const api = new FixtureApi(); api.native = true;
  const project = api.state.projects[0]!;
  delete project.targetId; delete project.workspace;
  let path: string|undefined;
  const operations: LocalProjectFolderAction[] = [];
  Object.assign(api,{
    onHost(listener:(host:HostContext)=>void) {
      listener({endpoint:'https://portal.example.invalid',host:'PC',trusted:true,localFolderPicker:true}); return ()=>{};
    },
    async localProjectFolder(id:string,action:LocalProjectFolderAction) {
      assert.equal(id,project.id);
      operations.push(action);
      if(action==='create') path='C:\\Users\\Bianca\\Progetto';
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

for (const home of ['C:\\Users\\Bianca','/home/artist']) test('desktop selection scopes new chats and Explorer to the selected folder under '+home,async t=>{
  const windows = home.startsWith('C:'), root = windows ? 'C:\\Users' : home;
  const path = home + (windows ? '\\Lavoro' : '/Lavoro'), device = 'a'.repeat(64);
  class DesktopApi extends FixtureApi {
    override native = true;
    opened:string[] = [];
    terminals:unknown[] = [];
    cancelled = true;
    choices = 0;
    remembered?: string;
    created = 0;
    onHost(listener:(host:HostContext)=>void) {
      listener({endpoint:'https://portal.example.invalid',host:'Desktop',machine:'PC-WORK',trusted:true,localServerRoot:root,localUserHome:home,localDevice:device});
      return ()=>{};
    }
    async chooseDesktopWorkspace(action:string) {
      if (action === 'restore') return this.remembered ? {id:'renewed',path:this.remembered} : undefined;
      this.choices++;
      if (this.cancelled) return;
      this.remembered = action==='choose' ? path : home;
      return {id:'choice',path:this.remembered};
    }
    async openDesktopRoot(folder:string) { this.opened.push(folder); return 'requested' as const; }
    async openDesktopTerminal(target:unknown) { this.terminals.push(target); }
    override async request<T>(method:string,url:string,body?:any):Promise<T> {
      if (url !== '/api/conversations/editor') return super.request<T>(method,url,body);
      this.calls.push({method,path:url,body});
      const chat = {...this.state.conversations[0]!,id:'new-local-chat-'+(++this.created),messages:[],
        editorChatFolder:{path,workspace:'Lavoro',directoryIdentity:'one',rootIdentity:'two'}};
      this.state.conversations.push(chat);
      return structuredClone(chat) as T;
    }
  }
  const api = new DesktopApi(), scans:unknown[] = [];
  Object.assign(api, {
    desktopRepositories:async (scope:unknown) => {
      scans.push(scope);
      return {rootPath:path,directoryIdentity:'one',gitAvailable:true,truncated:false,entries:[
        {id:'a',name:'app',relativePath:'app',action:'sourceControl',branch:'stable',changedFiles:0}
      ]};
    }
  });
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,serverConversations:true,editorWorkspace:true,editorSessions:true,turnWorkspaceBinding:true};
  const project = api.state.projects[0]!;
  delete project.targetId; delete project.workspace;
  project.editorFolder = {host:'PC-WORK',path:root,device,deviceRoot:true};
  const f = await setup(t,api,undefined,'');
  const dialog = '.desktop-workspace-dialog[open]';
  assert.equal(f.root.querySelector('#native-start .desktop-directory .server-entry-name')?.textContent,'PC-WORK');
  f.click('#native-start [data-start-server="desktop"]');
  assert.equal(f.root.querySelector(dialog+' code')?.textContent,home);
  f.click('[data-desktop-action=choose]'); await f.flush();
  assert.ok(f.root.querySelector(dialog));
  assert.equal(f.root.querySelector('#home-new-conversation'),null);
  api.cancelled = false;
  f.click('[data-desktop-action=choose]'); await f.flush();
  assert.equal(f.root.querySelector(dialog),null);
  assert.equal(f.root.querySelector('.desktop-current-folder code')?.textContent,path);
  f.click('#wb-activitybar [data-activity="explorer"]');
  assert.ok(f.root.querySelector('#page-view .wb-folder-view'));
  assert.ok(f.root.querySelector<HTMLElement>('#native-start')!.hidden);
  f.buttonText('Apri',f.root.querySelector('#wb-context-panel')!).click();
  assert.deepEqual(api.opened,[path]);
  f.click('#wb-context-panel .wb-editor-terminal');
  await f.flush();
  assert.deepEqual(api.terminals,[{userId:api.state.user.id,path,choiceId:'choice'}]);
  assert.equal(f.root.querySelector('#wb-context-panel code')?.textContent,path);
  f.click('#wb-activitybar [data-activity="git"]'); await f.flush();
  assert.deepEqual(scans,[{userId:api.state.user.id,path,choiceId:'choice'}]);
  const panel=f.root.querySelector('#page-view .workspace-git[data-git-home="desktop"]')!;
  assert.equal(panel.querySelector('.workspace-execution .git-path')?.textContent,path);
  assert.match(panel.querySelector('.workspace-execution')!.textContent!,/PC-WORK/);
  assert.match(panel.querySelector('.desktop-git-details')!.textContent!,/stable/);
  assert.ok(f.root.querySelector('#wb-context-panel .wb-repository'));
  assert.equal(api.calls.some(call=>call.method==='POST' && ['/api/projects','/api/conversations','/api/conversations/editor'].includes(call.path)),false);
  f.click('#wb-activitybar [data-activity="conversations"]');
  assert.equal(f.root.querySelector<HTMLElement>('#native-start')!.hidden,false);
  f.click('#home-new-conversation'); await f.flush();
  assert.deepEqual(api.calls.find(call=>call.path==='/api/conversations/editor')?.body,{projectId:project.id,desktopChoice:'choice'});
  assert.equal(api.state.conversations[0]?.editorChatFolder,undefined);
  f.click('#wb-activitybar [data-activity="explorer"]');
  assert.equal(f.root.querySelector('#wb-context-panel code')?.textContent,path);
  assert.ok(f.root.querySelector<HTMLElement>('#control-view')!.hidden);
  f.click('#wb-activitybar [data-activity="git"]'); await f.flush();
  assert.equal(scans.length,1,'The chat shares the verified desktop folder, even when the panel changes');
  assert.match(f.root.querySelector('#page-view .desktop-git-details')!.textContent!,/stable/);
  f.click('[aria-label="Aggiorna repository"]'); await f.flush();
  assert.deepEqual(scans[1],{userId:api.state.user.id,path,conversationId:'new-local-chat-1'});
  assert.ok(f.root.querySelector('#page-view .desktop-git-details'));
  assert.equal(f.root.querySelector('#page-view .wb-folder-view'),null);
  f.click('#wb-activitybar [data-activity="terminal"]');
  assert.equal(f.root.querySelector('#wb-context-panel .wb-terminal-sidebar-path')?.textContent,path);
  f.click('#wb-context-panel .wb-terminal-native-open');
  await f.flush();
  assert.deepEqual(api.terminals[1],{userId:api.state.user.id,path,conversationId:'new-local-chat-1'});
  assert.ok(f.root.querySelector('#page-view .wb-terminal-page'));
  f.click('#wb-activitybar [data-activity="conversations"]');
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,false);
  assert.equal(api.calls.some(call=>call.path.startsWith('/api/workbench/terminals')),false);
  f.click('#chat-options');
  f.buttonText('Elimina conversazione').click();
  f.buttonText('Conferma eliminazione').click(); await f.flush();
  assert.equal(f.root.querySelector('.desktop-current-folder code')?.textContent,path);
  assert.equal(new URLSearchParams(f.dom.window.location.hash.slice(1)).get('server'),'desktop');
  assert.equal(f.root.querySelector('#history [aria-current]'),null);
  f.click('#home-new-conversation'); await f.flush();
  assert.equal(f.root.querySelector(dialog),null);
  assert.equal(api.choices,2,'Only the initial cancellation and explicit selection open the picker');
  assert.equal(api.created,2);
  assert.equal(f.root.querySelector('#workspace-context-name')?.textContent,path);
  assert.equal(api.state.conversations[0]?.editorChatFolder,undefined);
  // A deletion from another window follows the same navigation path.
  api.state.conversations = api.state.conversations.filter(c=>c.id!=='new-local-chat-2');
  await f.app.refresh();
  assert.equal(f.root.querySelector('.desktop-current-folder code')?.textContent,path);
  f.click('#home-new-conversation'); await f.flush();
  assert.equal(api.created,3);
  assert.equal(api.choices,2);
  const resumed = await setup(t,api,undefined,'');
  assert.equal(resumed.root.querySelector('#native-start .desktop-directory .server-root-path')?.textContent,path);
  resumed.click('#native-start [data-start-server="desktop"]');
  assert.equal(resumed.root.querySelector(dialog),null);
  assert.equal(resumed.root.querySelector('.desktop-current-folder code')?.textContent,path);
  resumed.click('#home-new-conversation'); await resumed.flush();
  assert.deepEqual(api.calls.filter(c=>c.path==='/api/conversations/editor').at(-1)?.body,{projectId:project.id,desktopChoice:'renewed'});
  assert.equal(api.choices,2);
  const linked = await setup(t,api,undefined,'#view=home&server=desktop');
  assert.equal(linked.root.querySelector('.desktop-current-folder code')?.textContent,path);
  linked.click('.desktop-current-folder button');
  linked.click('[data-desktop-action=home]'); await linked.flush();
  assert.equal(linked.root.querySelector('.desktop-current-folder code')?.textContent,home);
  assert.equal(api.state.conversations.at(-1)?.editorChatFolder?.path,path);
});

test('opening a server project from desktop VS Code asks for its verified folder',async t=>{
  const api = new FixtureApi(); api.native=true;
  const project=api.state.projects[0]!;
  project.targetId='remote-b';
  project.workspace='.';
  const opened:string[]=[];
  Object.assign(api,{
    onHost(listener:(host:HostContext)=>void) {
      listener({endpoint:'https://portal.example.invalid',host:'Desktop A',trusted:true,localFolderPicker:true}); return ()=>{};
    },
    async openProjectFolder(id:string) { opened.push(id); throw new Error('Il progetto è su un altro server.'); },
    async localProjectFolder() { assert.fail('A registered project must not open the local PC folder picker'); },
  });
  const f=await setup(t,api,undefined,'');
  f.click(`#native-start [data-start-project="${project.id}"]`);
  assert.match(f.root.querySelector('#manage-workspace')!.textContent!,/Apri cartella in VS Code/);
  f.click('#manage-workspace'); await f.flush();
  assert.deepEqual(opened,[project.id]);
  assert.equal(f.root.querySelector('.local-project-folder-dialog[open]'),null);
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
  const server = {id:'local-server', label:'Server di sviluppo', rootPath:'/workspaces', targetId:api.state.targets[0]!.id, kind:'local', canBrowse:true, canBind:true};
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
        projectId:project.id, configured:true, target:{id:server.targetId,label:server.label,kind:'local'}, directory, commands:[],deployments:[],
      };
      return project as T;
    }
    return fallback<T>(method,path,body);
  };
  const f = await setup(t, api, undefined, '');
  for (const id of ['explorer','git']) {
    const button = f.root.querySelector<HTMLButtonElement>(`#wb-activitybar [data-activity="${id}"]`)!;
    assert.equal(button.disabled,true);
    assert.equal(button.title,'Apri prima un progetto');
  }
  assert.equal(f.root.querySelector('[data-activity="remote"]'),null);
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
  const configure=f.root.querySelector<HTMLButtonElement>('#manage-workspace')!;
  assert.equal(configure.hidden,false);
  assert.equal(configure.textContent,'Configura workspace e verifiche');
  configure.click(); await f.flush();
  const settings=f.root.querySelector<HTMLDialogElement>('dialog[open]')!;
  const execution=Array.from(settings.querySelectorAll<HTMLDetailsElement>('details[open]')).find(detail=>detail.querySelector('summary')?.textContent==='Server e cartella');
  assert.equal(execution?.querySelector('select')?.value,server.targetId);
  assert.equal(execution?.querySelector<HTMLInputElement>('input[placeholder="Percorso relativo alla radice autorizzata"]')?.value,'project');
  settings.close();
  const location=recordDetails(f.root,f.root.querySelector('.control-home-location')!);
  assert.equal(location.Macchina,server.label);
  assert.equal(location.Percorso,directory);
  f.click('#view-back');
  assert.equal(recordDetails(f.root, f.root.querySelector(`#native-start [data-start-project="${project.id}"]`)!).Percorso, directory);
  assert.equal(requests.some(call => call.method === 'POST' && call.path === '/api/conversations'),false);
});

test('native Explorer handoff keeps the active icon, a retry button and the original draft when the host fails', async t=>{
  const api=new FixtureApi();
  api.native=true;
  const project=api.state.projects[0]!;
  delete project.targetId;delete project.workspace;
  project.editorFolder={path:'/home/operator',host:'Desktop'};
  const requests:string[]=[];
  Object.assign(api,{openIdeSurface:async (surface:string)=>{
    requests.push(surface);
    if (requests.length===1) throw Error('Explorer not available');
  }});
  const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  const draft=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value='Da conservare';
  draft.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('#wb-activitybar [data-activity="explorer"]');
  await f.flush();
  assert.deepEqual(requests,['explorer']);
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,true);
  assert.equal(f.root.querySelector<HTMLElement>('#page-view')!.hidden,false);
  assert.equal(f.root.querySelectorAll('[data-activity="explorer"][aria-pressed="true"]').length,2);
  assert.equal(f.root.querySelector('.wb-folder-view,.wb-explorer-list,.wb-file-tree'),null);
  await f.app.refresh();
  assert.deepEqual(requests,['explorer']);
  f.buttonText('Apri Explorer di VS Code').click();
  await f.flush();
  assert.deepEqual(requests,['explorer','explorer']);
  f.click('#view-back');
  await f.flush();
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,false);
  assert.equal(f.root.querySelectorAll('[data-activity="conversations"][aria-pressed="true"]').length,2);
  assert.equal(draft.value,'Da conservare');
  assert.equal(api.calls.some(call=>call.path.includes('/tree')||call.path.includes('/files')),false);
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
      handler({endpoint:'http://127.0.0.1:8081',host:'Remote SSH',machine:'01-COMPUTE',folders:[{name:'checkout',path:'/home/operator/checkout',scheme:'file'}]});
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
  assert.match(f.root.querySelector('#native-start')!.textContent!, /Server e progetti/);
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
  assert.equal(api.calls.find(call=>call.path.endsWith('/messages'))?.body.editorRootHint, '/home/operator/checkout');
  assert.equal(f.root.querySelector('dialog[open]'), null);
  assert.equal(api.calls.some(call=>call.path.endsWith('/workspace/bind')),false);
});

test('new VS Code project recommends the active remote root and opens on the explicitly chosen workspace', async t => {
  const api = new FixtureApi(); api.native = true;
  api.state.workbenchFeatures = {workspaceGit:true,editorWorkspace:true,editorSessions:true};
  const openPath = '/srv/team/active';
  const binding = {serverId:'registered',targetId:'ssh-project',path:'/srv/team/selected',relativePath:'selected'};
  const target = {id:binding.targetId,label:'Registered SSH',kind:'ssh' as const,nodeId:'runner'};
  api.state.targets.push({...target,commands:[],deployments:[]});
  const choices: Array<string | undefined> = [];
  Object.assign(api, {
    onHost(listener: (host: HostContext) => void) {
      listener({endpoint:'https://portal.example.invalid',host:'editor',machine:'Server One',remoteName:'ssh-remote',trusted:true,activeFolder:openPath,
        folders:[{name:'first',path:'/srv/team/first',scheme:'vscode-remote'},{name:'active',path:openPath,scheme:'vscode-remote'}]});
      return () => {};
    },
    async chooseEditorProjectFolder(expected?: string) {
      choices.push(expected);
      const selected = expected ? {...binding,path:expected,relativePath:'active'} : binding;
      return {id:expected ? 'active-choice' : 'picked-choice',path:selected.path,binding:selected,editor:{path:selected.path,machineIdentity:'machine-sha256:observed'}};
    },
  });
  const fallback = api.request.bind(api);
  const previews: unknown[] = [];
  api.request = async <T>(method: string, path: string, body?: any) => {
    if (path.endsWith('/workspace/preview')) { previews.push(body); return {id:'preview-selected'} as T; }
    if (path.endsWith('/workspace/bind')) {
      assert.equal(body.previewId, 'preview-selected');
      const created = api.state.projects.find(project => project.id === 'p2')!;
      Object.assign(created,{targetId:binding.targetId,workspace:binding.relativePath});
      api.state.executionContexts = [{projectId:created.id,configured:true,target,directory:binding.path,commands:[],deployments:[]}];
      return created as T;
    }
    return fallback<T>(method,path,body);
  };
  const f = await setup(t,api,undefined,'');
  f.click('#home-new-project');
  const dialog = f.root.querySelector<HTMLDialogElement>('.project-create-dialog[open]')!;
  assert.match(dialog.querySelector('.editor-project-folder')!.textContent!, /Cartella consigliata.*Server One · \/srv\/team\/active/su);
  f.buttonText('Usa cartella aperta',dialog).click(); await f.flush();
  assert.match(dialog.querySelector('.editor-project-folder')!.textContent!, /Cartella da collegare/u);
  f.buttonText('Sfoglia questo server…',dialog).click(); await f.flush();
  assert.deepEqual(choices,[openPath,undefined]);
  const form = dialog.querySelector('form')!;
  form.querySelector('input')!.value = 'Workspace SSH';
  form.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
  await f.flush();
  assert.deepEqual(previews,[{serverId:binding.serverId,path:binding.path,editorFolderChoice:'picked-choice'}]);
  assert.equal(f.root.querySelector<HTMLElement>('#workspace-context')!.dataset.kind,'ssh');
  assert.equal(f.root.querySelector('#workspace-context-path')!.textContent,binding.path);
});

test('native harness can use the registered server instead of the open editor root', async t => {
  const api = new FixtureApi(); api.native = true;
  const host: HostContext = {endpoint:'https://portal.example.invalid',host:'PC',machine:'Laptop',trusted:true,
    folders:[{name:'Editor checkout',path:'/home/operator/editor',scheme:'file'}]};
  let reportHost: ((context: HostContext) => void) | undefined;
  Object.assign(api,{onHost(handler: (context: HostContext) => void) {
    reportHost = handler; handler(host); return () => { reportHost = undefined; };
  }});
  api.state.workbenchFeatures = {workspaceGit:true,editorWorkspace:true};
  const target = {id:'qa-workspace-server',label:'Server del progetto',nodeId:'cuda',kind:'ssh' as const,host:'remote-server'};
  api.state.targets.push({...target,commands:[],deployments:[]});
  Object.assign(api.state.projects[0],{targetId:target.id,workspace:'checkout',verifyRecipeIds:[],deploymentRecipeId:undefined});
  api.state.executionContexts = [{projectId:'p1',configured:true,target,directory:'/srv/project/checkout',commands:[],deployments:[]}];
  const f = await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  await f.flush();
  const context = f.root.querySelector<HTMLElement>('#workspace-context')!;
  assert.equal(context.dataset.kind,'editor');
  assert.equal(context.firstElementChild?.id,'workspace-context-machine');
  assert.equal(context.firstElementChild?.textContent,'Laptop');
  assert.equal(context.querySelector('summary:not([hidden]), button:not([hidden]), select:not([hidden])'),null);
  reportHost!({...host,folders:[]});
  await f.flush();

  const input = f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = 'Leggi package.json';
  input.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(f.root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
  assert.match(f.root.querySelector('#composer-next')?.textContent ?? '', /Apri un workspace/u);

  f.click('#chat-options');
  const dialog = f.root.querySelector<HTMLDialogElement>('.conversation-options-dialog[open]')!;
  const editor = f.buttonText('Editor VS Code', dialog);
  const saved = f.buttonText('Cartella salvata', dialog);
  assert.equal(editor.getAttribute('aria-pressed'),'true');
  saved.click();
  assert.equal(saved.getAttribute('aria-pressed'),'true');
  assert.equal(context.dataset.kind,'ssh');
  assert.equal(context.firstElementChild?.textContent,'Server del progetto');
  dialog.close();
  assert.equal(f.root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
  assert.equal(f.root.querySelector<HTMLElement>('#composer-next')!.hidden,true);
  f.root.querySelector('#composer')!.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
  await f.flush();
  const message = api.calls.find(call => call.path.endsWith('/messages'))?.body;
  assert.ok(message);
  assert.equal(message.routeId,'qwen','the model still runs on Strix while the tool destination is on another registered node');
  assert.equal('editorScope' in message,false);
  assert.equal('editorProjectId' in message,false);
  assert.equal(api.state.projects[0].targetId,target.id);
  assert.equal(api.calls.some(call=>call.path.endsWith('/workspace/bind')),false);
});

test('native startup creates a named project and waits for an explicit new conversation', async t => {
  const api = new FixtureApi(); api.native = true; api.state.projectVisibility = true;
  api.state.workbenchFeatures = {workspaceGit:true,catalogRefresh:true,editorWorkspace:true};
  const f = await setup(t,api,undefined,'');
  f.click('#home-new-project');
  const form = f.root.querySelector<HTMLFormElement>('dialog[open] form')!;
  form.querySelector('input')!.value = 'Progetto nuovo';
  const visibility = form.querySelector<HTMLSelectElement>('.project-create-basics select')!;
  assert.equal(visibility.value, 'private');
  visibility.value = 'team';
  form.dispatchEvent(new f.dom.window.Event('submit', {cancelable:true}));
  await f.flush();
  assert.match(f.root.querySelector('#native-start')!.textContent!, /Scegli una conversazione.*Progetto nuovo/su);
  assert.equal(api.calls.filter(call=>call.method==='POST'&&call.path==='/api/projects').length,1);
  assert.equal(api.calls.find(call=>call.method==='POST'&&call.path==='/api/projects')?.body.visibility,'team');
  assert.equal(api.calls.some(call=>call.path==='/api/conversations'),false);
  assert.equal(f.root.querySelector('#home-history [data-conversation-id]'),null);
  f.click('#home-new-conversation'); await f.flush();
  assert.equal(api.calls.find(call=>call.method==='POST'&&call.path==='/api/conversations')?.body.projectId,'p2');
  assert.equal(f.root.querySelector<HTMLElement>('#native-start')!.hidden,true);
  assert.equal(f.root.querySelector<HTMLElement>('#control-view')!.hidden,false);
  assert.equal(f.root.querySelector('#home-history'),null);
});

test('existing project on an authorized registered server offers chat scope and keeps its saved checkout in a local window', async t=>{
  const api = new FixtureApi(); api.native=true;
  const target={id:'legacy-server',nodeId:'node',label:'Server esistente',kind:'ssh' as const};
  const project=api.state.projects[0]!;
  Object.assign(project,{targetId:target.id,workspace:'checkout'});
  api.state.workbenchFeatures={editorWorkspace:true};
  api.state.registeredServers=[{id:'configured:'+target.id,targetId:target.id,label:target.label,kind:'ssh',source:'configured',state:'configured',
    memberIds:[],version:1,canManage:false,canBind:true,canBrowse:true,diagnostics:[]}];
  api.state.executionContexts=[{projectId:project.id,target,directory:'/srv/team/checkout',configured:true,commands:[],deployments:[]}];
  Object.assign(api,{onHost(handler:(context:HostContext)=>void) {
    handler({endpoint:'https://portal.example.invalid',host:'PC',machine:'Laptop',trusted:true,folders:[{name:'Altro',path:'/home/test/altro',scheme:'file'}]});
    return ()=>{};
  }});
  const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  const scope=f.root.querySelector<HTMLButtonElement>('#chat-folder-scope')!;
  assert.equal(scope.hidden,false);
  assert.equal(scope.title,'/srv/team/checkout');
  scope.click();
  const dialog=f.root.querySelector('dialog[open]')!;
  assert.ok(f.buttonText('Cambia cartella',dialog));
  assert.equal(project.serverId,undefined);
});

test('Windows Git shows repositories in the active desktop chat without requiring a registered server',async t=>{
  const api = new WindowsChatApi();
  Object.assign(api.state.workbenchFeatures!,{workspaceGit:true,serverConversations:true});
  const scans:unknown[] = [], opens:unknown[] = [];
  const target = {userId:'u1',path:api.folder.path,conversationId:'c1'};
  Object.assign(api,{
    desktopRepositories:async (scope:unknown,cursor?:string) => {
      scans.push([scope,cursor]);
      if (!cursor) return {rootPath:api.folder.path,gitAvailable:true,truncated:false,entries:[],nextCursor:'first'};
      assert.equal(cursor,'first');
      return {rootPath:api.folder.path,gitAvailable:true,truncated:false,entries:[
        {id:'a',name:'app',relativePath:'app',action:'sourceControl',branch:'main',changedFiles:0},
        {id:'b',name:'lib',relativePath:'other/lib',action:'openFolder',branch:'feature/test',changedFiles:3},
        {id:'c',name:'unopened',relativePath:'unopened',action:'openFolder'}
      ]};
    },
    openDesktopRepository:async (...args:unknown[])=>{opens.push(args);}
  });
  const f = await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  assert.deepEqual(scans,[[target,undefined],[target,'first']],'The boot spinner waits for both pages before Git opens');
  f.click('[data-activity="git"]'); await f.flush();
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  f.click('[data-activity="conversations"]'); await f.flush();
  t.mock.timers.tick(180_000);
  f.click('[data-activity="git"]'); await f.flush();
  assert.deepEqual(scans,[[target,undefined],[target,'first']]);
  assert.doesNotMatch(f.root.textContent!,/Nessun server accessibile/);
  const card = f.root.querySelector('.workspace-git .desktop-git-details')!;
  assert.match(card.textContent!,/Nessuna modifica/);
  const rows = [...f.root.querySelectorAll('.wb-repositories > .wb-repository')];
  assert.equal(rows.length,3);
  const descriptions = rows.map(row=>{
    const detail = row.querySelector('.wb-repository-detail')!;
    const button = row.querySelector('button')!;
    assert.ok(detail.id);
    assert.equal(button.getAttribute('aria-describedby'),detail.id);
    assert.equal(f.root.ownerDocument.getElementById(detail.id),detail);
    return [button.getAttribute('aria-pressed'),detail.textContent];
  });
  assert.deepEqual(descriptions,[['true','main · Nessuna modifica'],['false','feature/test · 3 file modificati'],['false','Stato Git non disponibile']]);
  const query = f.root.querySelector<HTMLInputElement>('.wb-repository-toolbar input')!;
  query.value='LIB'; query.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(f.root.querySelectorAll('.wb-repositories .wb-repository').length,1);
  f.click('.wb-repository button');
  assert.equal(f.root.querySelector('.wb-repository button[aria-pressed=true]')?.textContent,'other/lib');
  assert.match(card.textContent!,/feature\/test/);
  f.click('.desktop-git-details > button'); await f.flush();
  assert.deepEqual(opens,[[target,'b','openFolder','other/lib']]);
  f.click('[aria-label="Aggiorna repository"]'); await f.flush();
  assert.deepEqual(scans,[[target,undefined],[target,'first'],[target,undefined],[target,'first']]);
  assert.equal(card.querySelector('select')?.value,'b');
  assert.equal(api.calls.some(c=>c.path.endsWith('/git/state') || c.path.includes('/repositories')),false);
});

test('desktop Git distinguishes identical project names and keeps the selected path bound to the native authorization',async t=>{
  const api=new WindowsChatApi();
  Object.assign(api.state.workbenchFeatures!,{workspaceGit:true,serverConversations:true});
  const opens:unknown[]=[];
  const target={userId:'u1',path:api.folder.path,conversationId:'c1'};
  const paths=['work/Maple_inference','work/Maple_app','old/Maple_app','old/Maple_operations','independent'];
  Object.assign(api,{
    desktopRepositories:async()=>({rootPath:api.folder.path,gitAvailable:true,truncated:false,
      entries:paths.map((relativePath,i)=>({id:String(i),name:relativePath.split('/').at(-1),relativePath,
        action:'openFolder',branch:i===1?'review-only':undefined}))}),
    openDesktopRepository:async (...args:unknown[])=>{opens.push(args);}
  });
  const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  f.click('[data-activity="git"]');await f.flush();
  const filter=f.root.querySelector<HTMLSelectElement>('.wb-repository-project')!;
  assert.deepEqual([...filter.options].slice(1).map(o=>o.textContent),['Maple · work/','Maple · old/']);
  filter.selectedIndex=1;filter.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(f.root.querySelectorAll('.wb-repository button').length,2);
  assert.deepEqual(opens,[]);
  f.click('.wb-repository button');
  const card=f.root.querySelector('.desktop-git-details')!;
  assert.ok(card.textContent!.includes(api.folder.path+'\\work\\Maple_app'));
  assert.match(card.textContent!,/review-only/);
  f.click('.desktop-git-details > button');await f.flush();
  assert.deepEqual(opens,[[target,'1','openFolder','work/Maple_app']]);
});

test('desktop Git recognizes direct modules relative to the selected project root',async t=>{
  const api=new WindowsChatApi();
  Object.assign(api.state.workbenchFeatures!,{workspaceGit:true,serverConversations:true});
  const paths=['Repos_inference','Repos_app','development/branch','releases/build','archive/old','other/development/branch'];
  const opens:unknown[]=[];
  Object.assign(api,{
    desktopRepositories:async()=>({rootPath:api.folder.path,gitAvailable:true,truncated:false,
      entries:paths.map((relativePath,i)=>({id:String(i),name:relativePath.split('/').at(-1),relativePath,action:'openFolder'}))}),
    openDesktopRepository:async (...args:unknown[])=>{opens.push(args);}
  });
  const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  f.click('[data-activity="git"]');await f.flush();
  const filter=f.root.querySelector<HTMLSelectElement>('.wb-repository-project')!;
  filter.selectedIndex=1;filter.dispatchEvent(new f.dom.window.Event('change'));
  const tree=f.root.querySelector('.wb-repositories')!;
  assert.equal(tree.querySelector('details')?.open,false);
  assert.deepEqual([...tree.querySelectorAll('details button')].map(b=>b.title),paths.slice(2,5));
  assert.deepEqual([...tree.querySelectorAll('section.wb-repository-group button')].map(b=>b.title),['Repos_app','Repos_inference']);
  assert.deepEqual(opens,[]);
});
