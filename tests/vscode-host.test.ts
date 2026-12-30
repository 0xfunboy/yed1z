import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { link as hardlink, mkdir, mkdtemp, rm, readFile, readdir, realpath, rename, stat, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {desktopWorkingRoot,editorChatDirectory,selectedDirectory} from '../src/execution/editor-files.ts';
import {directoryIdentity,machineFingerprint} from '../src/execution/workbench-fs.ts';
import type {EditorJob, EditorJobResult, EditorMount} from '../src/editor-workspace-protocol.ts';

const require=createRequire(import.meta.url);
interface HostView {resolveWebviewView(view:unknown):Promise<void>;configure(mode?:'custom'|'portal'):Promise<void>;addSelection():Promise<void>;dispose():void;}
async function host(t:test.TestContext, noLinuxSandbox=false){
  const directory=await mkdtemp(path.join(os.tmpdir(),'yed1z-vscode-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const {build}=require('esbuild') as {build:(options:unknown)=>Promise<unknown>};
  const bundle=path.join(directory,'extension.cjs');await build({entryPoints:[path.resolve(import.meta.dirname,'../vscode/src/extension.ts')],outfile:bundle,bundle:true,platform:'node',format:'cjs',target:'node20',external:['vscode'],logLevel:'silent'});
  const external:string[]=[],posts:Record<string,unknown>[]=[],secrets=new Map<string,string>(),state=new Map<string,unknown>(),inputs:Array<string|undefined>=[],errors:string[]=[],commands:string[]=[],writes:Array<{path:string;content:string}>=[],writtenBytes:Buffer[]=[];
  const availableCommands=new Set(['workbench.view.explorer','workbench.view.scm','workbench.view.remote','workbench.view.extensions']);
  const commandCalls:Array<{command:string;args:unknown[]}>=[];
  let receive:(value:unknown)=>void=()=>{},disposeView:()=>void=()=>{};
  const folderListeners=new Set<()=>void>();
  const uri=(value:string)=>({path:value,fsPath:value,scheme:'file',toString:()=>value});
  const vscode={Uri:{joinPath:(base:{path:string},...parts:string[])=>uri([base.path,...parts].join('/')),parse:uri,file:uri},UIKind:{Desktop:1,Web:2},ExtensionKind:{UI:1,Workspace:2},
    authentication:{},
    Position:class {constructor(line:number,character:number){Object.assign(this,{line,character});}},
    Range:class {constructor(start:unknown,end:unknown){Object.assign(this,{start,end});}},
    ViewColumn:{Active:-1},
    workspace:{isTrusted:true,
      getConfiguration:(section:string)=>({inspect:(key:string)=>({
        globalValue:state.get(section+'.'+key),workspaceValue:state.get('workspace.'+section+'.'+key)
      })}),
      workspaceFolders:[] as Array<{name:string;uri:ReturnType<typeof uri>}>,onDidChangeWorkspaceFolders:(callback:()=>void)=>{folderListeners.add(callback);return{dispose:()=>{folderListeners.delete(callback);}};},asRelativePath:()=> 'src/example.ts',fs:{readFile:async()=>Buffer.from('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><link rel="icon" href="/assets/logo.png?v=123456789abcdef0"></head><body><script type="module" src="/assets/app.js?v=123456789abcdef0"></script></body></html>'),writeFile:async(target:{path:string},bytes:Uint8Array)=>{writtenBytes.push(Buffer.from(bytes));writes.push({path:target.path,content:Buffer.from(bytes).toString('utf8')});}}},
    window:{showInputBox:async()=>inputs.shift(),showSaveDialog:async(_options:unknown)=>uri('/chosen/export.md'),showErrorMessage:(message:string)=>{errors.push(message);},showInformationMessage:()=>{},activeTextEditor:undefined as unknown},
    commands:{getCommands:async()=>[...availableCommands],executeCommand:async(command:string,...args:unknown[])=>{commands.push(command);commandCalls.push({command,args});}},env:{remoteName:undefined as string|undefined,openExternal:async(target:{toString():string})=>{external.push(target.toString());return true;}}};
  const context={extensionUri:uri(directory),globalState:{get:<T>(key:string,fallback:T)=>state.has(key)?state.get(key):fallback,update:async(key:string,value:unknown)=>{state.set(key,value);}},secrets:{get:async(key:string)=>secrets.get(key),store:async(key:string,value:string)=>{secrets.set(key,value);},delete:async(key:string)=>{secrets.delete(key);}},subscriptions:[]};
  const loader=Module as unknown as {_load:(...args:unknown[])=>unknown};const original=loader._load;
  loader._load=function(name:unknown,...args:unknown[]){
    if(name==='vscode')return vscode;
    const dependency=original.call(this,name,...args);
    if(noLinuxSandbox && name==='node:fs/promises'){
      const fs=dependency as typeof import('node:fs/promises');
      return {...fs,lstat:(file:string)=>file==='/usr/bin/bwrap'?Promise.reject(new Error('no bwrap')):fs.lstat(file)};
    }
    return dependency;
  };
  let CommandView:new(context:unknown)=>HostView;try{CommandView=require(bundle).CommandView;}finally{loader._load=original;}
  const instance=new CommandView(context);t.after(()=>instance.dispose());
  const webview={html:'',options:{},cspSource:'vscode-webview://fixture',asWebviewUri:(asset:{path:string})=>uri('vscode-webview://fixture/'+path.basename(asset.path)),postMessage:async(value:Record<string,unknown>)=>{posts.push(value);return true;},onDidReceiveMessage:(callback:(value:unknown)=>void)=>{receive=callback;return{dispose(){}};}};
  await instance.resolveWebviewView({webview,onDidDispose:(callback:()=>void)=>{disposeView=callback;}});t.after(()=>disposeView());
  const wait=async(predicate:()=>boolean)=>{const until=Date.now()+3000;while(!predicate()){if(Date.now()>until)throw new Error('Host response timeout.');await new Promise(resolve=>setTimeout(resolve,5));}};
  const send=async(message:Record<string,unknown>)=>{receive(message);await wait(()=>posts.some(item=>item.id===message.id));return posts.find(item=>item.id===message.id)!;};
  const connect=(endpoint:string,token='host-private-key')=>{state.set('yed1z.endpoint',endpoint);secrets.set('yed1z.gateway.'+createHash('sha256').update(endpoint).digest('hex'),token);};
  return{writtenBytes,instance,webview,external,posts,secrets,state,inputs,errors,commands,commandCalls,availableCommands,writes,vscode,send,receive,wait,connect,uri,folderListeners};
}
function chatFileEditors(h:Awaited<ReturnType<typeof host>>) {
  type Uri = {scheme:string;path:string;authority?:string;toString():string};
  type Position = {line:number;character:number};
  type Document = {uri:Uri;content?:string};
  const opened:Array<Document & {selection?:{start:Position;end:Position}}> = [];
  let contents:(uri:Uri)=>string|undefined;
  const images:Array<{webview:{html:string};options:object}>=[];
  Object.assign(h.vscode.Uri,{from:(value:Uri)=>({...value,toString:()=>value.scheme+'://'+value.authority+value.path})});
  Object.assign(h.vscode.workspace,{
    registerTextDocumentContentProvider:(scheme:string,provider:{provideTextDocumentContent:(uri:Uri)=>string|undefined})=>{
      assert.equal(scheme,'yed1z-file');
      contents=provider.provideTextDocumentContent;
      return {dispose(){}};
    },
    openTextDocument:async(uri:Uri)=>({uri,content:uri.scheme==='yed1z-file'?contents(uri):undefined,
      validatePosition:(position:Position)=>position}),
  });
  Object.assign(h.vscode.window,{
    showTextDocument:async(doc:Document,options:{selection?:{start:Position;end:Position}})=>opened.push({...doc,...options}),
    createWebviewPanel:(_kind:string,_name:string,_column:number,options:object)=>{
      const panel={webview:{html:''},options};images.push(panel);return panel;
    },
  });
  return {opened,images,read:(uri:Uri)=>contents(uri)};
}
async function server(t:test.TestContext,handler:RequestListener){
  const app=createServer(handler);await new Promise<void>(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>app.close(()=>resolve())));const address=app.address();assert.ok(address&&typeof address!=='string');return`http://127.0.0.1:${address.port}`;
}
test('webview loads local shared UI under restrictive CSP and never embeds the gateway token',async t=>{
  const h=await host(t);h.connect('https://portal.example.invalid','secret-never-in-html');assert.match(h.webview.html,/connect-src 'none'/);assert.match(h.webview.html,/script-src 'nonce-/);assert.match(h.webview.html,/vscode-webview:\/\/fixture\/app\.js\?v=123456789abcdef0"/);assert.match(h.webview.html,/vscode-webview:\/\/fixture\/logo\.png\?v=123456789abcdef0"/);assert.doesNotMatch(h.webview.html,/secret-never-in-html/);
});
test('signing out of the webview forgets only the active gateway key', async t => {
  const h = await host(t);
  let gatewayCalls = 0;
  const endpoint = await server(t, (_req, res) => { ++gatewayCalls; res.end('{}'); });
  h.connect('https://other.example.test', 'other-key');
  h.connect(endpoint, 'active-key');
  h.vscode.workspace.isTrusted = false;
  assert.equal((await h.send({ type: 'api', id: 'logout', method: 'POST', path: '/api/logout' })).ok, true);
  assert.deepEqual([...h.secrets.values()], ['other-key']);
  assert.equal((await h.send({ type: 'api', id: 'bootstrap', method: 'GET', path: '/api/bootstrap' })).status, 401);
  assert.equal(gatewayCalls, 0);
});
test('editor context reports the actual extension host and all opened folders without rebinding the project',async t=>{
  const h=await host(t);let gatewayCalls=0;
  const endpoint=await server(t,(_req,res)=>{gatewayCalls++;res.end('{}');});h.connect(endpoint);
  h.vscode.env.remoteName='ssh-remote';
  h.vscode.workspace.workspaceFolders=[
    {name:'Gateway',uri:h.uri('/home/operator/Gateway')},
    {name:'Gateway',uri:h.uri('/srv/team/Gateway')},
    {name:'Virtual',uri:{...h.uri('/repo/project'),scheme:'github',fsPath:'/not-a-filesystem-path',toString:()=> 'github://repository/repo/project?private-token#fragment'}},
  ];
  const identity=await machineFingerprint().catch(()=>undefined);
  h.receive({type:'host-context',machine:'forged-browser-host',editorMachineIdentity:'forged-identity',folders:[{name:'Forged',path:'/etc',scheme:'file'}],targetId:'forged-target'});
  await h.wait(()=>h.posts.some(p=>p.type==='host-context'));
  assert.deepEqual(h.posts.at(-1),{
    type:'host-context',endpoint,host:'Host remoto (ssh-remote)',workspace:'Gateway, Gateway, Virtual',scope:'editor',
    ...(identity ? {editorMachineIdentity:identity} : {}),
    machine:os.hostname(),remoteName:'ssh-remote',trusted:true,workspaceHost:true,activeFolder:'/home/operator/Gateway',folders:[
      {name:'Gateway',path:'/home/operator/Gateway',scheme:'file'},
      {name:'Gateway',path:'/srv/team/Gateway',scheme:'file'},
      {name:'Virtual',path:'/repo/project',scheme:'github'},
    ],
  });
  assert.equal(gatewayCalls,0);assert.equal(h.writes.length,0);assert.equal(h.commands.length,0);
  assert.doesNotMatch(JSON.stringify(h.posts),/forged-browser-host|forged-target|private-token|host-private-key/);
  h.vscode.workspace.isTrusted=false;
  const before=h.posts.length;
  h.receive({type:'host-context'});
  await h.wait(()=>h.posts.length>before);
  assert.equal(h.posts.at(-1)?.editorMachineIdentity,undefined);
});
test('local desktop advertises its host root, registers an attested device project and reconnects only in local desktop windows', async t => {
  const local=await host(t);
  Object.assign(local.vscode.env,{uiKind:local.vscode.UIKind.Desktop,machineId:'host-fixture'});
  const expectedRoot=await realpath(desktopWorkingRoot());
  const context=async(h:typeof local)=>{
    const count=h.posts.filter(post=>post.type==='host-context').length;
    h.receive({type:'host-context',localServerRoot:'/browser-choice',localDevice:'forged'});
    await h.wait(()=>h.posts.filter(post=>post.type==='host-context').length>count);
    return h.posts.filter(post=>post.type==='host-context').at(-1)!;
  };
  const hostContext=await context(local);
  assert.equal(hostContext.editorMachineIdentity,await machineFingerprint().catch(()=>undefined));
  assert.equal(hostContext.localServerRoot,expectedRoot);
  assert.equal(hostContext.localUserHome,await realpath(os.homedir()));
  assert.match(String(hostContext.localDevice),/^[a-f0-9]{64}$/u);
  let mount:EditorMount|undefined;
  const handshakes:Array<{key:string;session:string}>=[];
  const creates:Array<Record<string,unknown>>=[];
  let secondRequest!:()=>void;
  const duplicateReceived=new Promise<void>(resolve=>{secondRequest=resolve;});
  const project=()=>({id:'mine',ownerId:'owner',editorFolder:{path:mount!.path,deviceRoot:true}});
  const endpoint=await server(t,async(req,res)=>{
    let raw='';
    for await (const chunk of req) raw+=chunk;
    const body=raw ? JSON.parse(raw) : {};
    if (req.url==='/api/projects' && req.method==='POST') {
      creates.push(body);
      if (!mount) {
        mount=body.editorMount;res.statusCode=201;
        await duplicateReceived;
      } else {
        res.statusCode=200;res.setHeader('X-Yed1z-Editor-Key-Digest',mount.keyDigest);
        secondRequest();
      }
      res.end(JSON.stringify(project())); return;
    }
    if (req.url==='/api/bootstrap') { res.end(JSON.stringify({user:{id:'owner'},projects:[project()]})); return; }
    if (req.url==='/api/editor-workspaces/mine/disconnect') { res.end('{"ok":true}'); return; }
    if (req.url==='/api/editor-workspaces/mine/poll') {
      if (body.wait===false) handshakes.push({key:body.key,session:body.session});
      else res.statusCode=403; // Close the idle poll. A new host must perform its own handshake.
      res.end('{"job":null}'); return;
    }
    res.statusCode=404; res.end('{}');
  });
  const register=(h:typeof local,id:string)=>h.send({type:'api',id,method:'POST',path:'/api/projects',
    body:{name:'Desktop',editorDeviceRoot:true,editorMount:{path:'/browser-choice',device:'forged'}}});
  local.connect(endpoint);
  const responses=await Promise.all([register(local,'create'),register(local,'create-again')]);
  assert.deepEqual(responses.map(item=>item.status).sort(),[200,201]);
  assert.ok(responses.every(item=>item.ok));
  assert.ok(creates.every(body=>body.editorMountReuse===true));
  assert.notEqual((creates[0]!.editorMount as EditorMount).keyDigest,(creates[1]!.editorMount as EditorMount).keyDigest);
  await local.wait(()=>handshakes.length>0);
  assert.equal(mount?.deviceRoot,true); assert.equal(mount?.path,expectedRoot);
  assert.equal(mount?.device,hostContext.localDevice);
  assert.ok(mount?.directoryIdentity);
  assert.equal(mount?.keyDigest,createHash('sha256').update(handshakes[0]!.key).digest('hex'));
  assert.ok(!JSON.stringify(local.posts).includes(handshakes[0]!.key));
  assert.ok(!('editorDeviceRoot' in creates[0]!));
  assert.ok(handshakes.every(handshake=>createHash('sha256').update(handshake.key).digest('hex')===mount!.keyDigest));
  const initialHandshakes=handshakes.length;
  assert.ok(![...local.secrets.keys()].some(key=>key.includes('/pending-')));
  local.instance.dispose();

  const reopened=await host(t);
  for (const [k,v] of local.state) reopened.state.set(k,v);
  for (const [k,v] of local.secrets) reopened.secrets.set(k,v);
  const bootstrap=(id:string)=>reopened.send({type:'api',id,method:'GET',path:'/api/bootstrap'});
  Object.assign(reopened.vscode.env,{uiKind:reopened.vscode.UIKind.Desktop,remoteName:'ssh-remote'});
  assert.equal((await context(reopened)).localServerRoot,undefined);
  assert.equal((await context(reopened)).localUserHome,undefined);
  assert.equal((await register(reopened,'remote-register')).ok,false);
  assert.equal((await bootstrap('remote-bootstrap')).ok,true);
  Object.assign(reopened.vscode.env,{uiKind:reopened.vscode.UIKind.Web,remoteName:undefined});
  assert.equal((await context(reopened)).localServerRoot,undefined);
  assert.equal((await register(reopened,'web-register')).ok,false);
  assert.equal((await bootstrap('web-bootstrap')).ok,true);
  assert.equal(creates.length,2); assert.equal(handshakes.length,initialHandshakes);
  Object.assign(reopened.vscode.env,{uiKind:reopened.vscode.UIKind.Desktop});
  assert.equal((await context(reopened)).localServerRoot,expectedRoot);
  assert.equal((await bootstrap('desktop-bootstrap')).ok,true);
  await reopened.wait(()=>handshakes.length>initialHandshakes);
  assert.equal(handshakes.at(-1)!.key,handshakes[0]!.key);
  assert.notEqual(handshakes.at(-1)!.session,handshakes[0]!.session);
  assert.ok(!JSON.stringify(reopened.posts).includes(handshakes[1]!.key));
});
test('desktop profiles preserve the standard Windows mount and use the actual home elsewhere',()=>{
  assert.equal(desktopWorkingRoot('win32','c:\\Users\\Ada'),'C:\\Users');
  assert.equal(desktopWorkingRoot('win32','C:\\Users\\Ada\\'),'C:\\Users');
  assert.equal(desktopWorkingRoot('win32','D:\\Users\\Ada'),'D:\\Users\\Ada');
  assert.equal(desktopWorkingRoot('win32','C:\\Profiles\\Ada'),'C:\\Profiles\\Ada');
  assert.equal(desktopWorkingRoot('linux','/home/ada'),'/home/ada');
});
test('desktop selection is native, scoped to the current profile and verified again for each chat',async t=>{
  const fixture = await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-pc-')));
  const home = path.join(fixture,'Ada'), work = path.join(home,'Mio lavoro'), link = path.join(home,'alias');
  await mkdir(work,{recursive:true});
  await mkdir(path.join(home,'.ssh'));
  await symlink(work,link,process.platform==='win32'?'junction':'dir');
  const variable = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const previous = process.env[variable];
  process.env[variable] = home;
  t.after(async()=>{
    if (previous === undefined) delete process.env[variable]; else process.env[variable] = previous;
    await rm(fixture,{recursive:true,force:true});
  });
  const h = await host(t);
  Object.assign(h.vscode.env,{uiKind:h.vscode.UIKind.Desktop,machineId:'pc'});
  const dialogs:string[]=[];
  let picked:ReturnType<typeof h.uri>|undefined;
  Object.assign(h.vscode.window,{showOpenDialog:async(options:{defaultUri:{fsPath:string}})=>{
    dialogs.push(options.defaultUri.fsPath);
    return picked ? [picked] : undefined;
  }});
  const deliveries:Array<{projectId?:string;routeId?:string;desktopChoice?:string;proof:{path:string;key:string};folder:{path:string;workspace:string;directoryIdentity:string}|null}>=[];
  const terminals:Array<{name:string;cwd:{fsPath:string}}>=[];
  Object.assign(h.vscode.window,{createTerminal:(options:typeof terminals[number])=>({show(){terminals.push(options);}})});
  let role = 'operator', userId = 'ada', contexts = 0, bootstraps = 0;
  let mount!:EditorMount;
  const endpoint = await server(t,async(req,res)=>{
    let raw='';
    for await (const chunk of req) raw+=chunk;
    const body = JSON.parse(raw || '{}');
    const context = /^\/api\/conversations\/([a-z]+)\/file-context$/.exec(req.url!);
    if (context || req.url?.startsWith('/api/bootstrap?')) {
      if (context) contexts++; else bootstraps++;
      const selected=context?.[1] ?? new URL(req.url!,'http://fixture').searchParams.get('selected');
      res.end(JSON.stringify({
        user:{id:userId,role},
        projects:mount?[{id:'mine',ownerId:'ada',editorFolder:{path:mount.path,device:mount.device,deviceRoot:true}}]:[],
        conversations:selected==='first'?[{id:'first',ownerId:'ada',projectId:'mine',editorChatFolder:deliveries[1]?.folder}]:[],
      }));
      return;
    }
    if (req.url==='/api/projects') {
      mount = body.editorMount;
      res.statusCode=201;
      res.end(JSON.stringify({id:'mine',editorFolder:{path:mount.path,deviceRoot:true}})); return;
    }
    if (req.url==='/api/editor-workspaces/mine/poll') {
      if (body.wait!==false) res.statusCode=403;
      res.end('{"job":null}');return;
    } else if (req.url==='/api/conversations/editor' || req.url==='/api/conversations/first/editor-folder') {
      deliveries.push(body);
    } else if (req.url==='/api/editor-workspaces/mine/disconnect') {res.end('{"ok":true}');return;}
    else res.statusCode=404;
    res.end('{}');
  });
  h.connect(endpoint);
  let index=0;
  const choose=(action:string)=>h.send({type:'chooseDesktopWorkspace',id:String(++index),action,path:fixture});
  const terminal=(target:Record<string,unknown>)=>h.send({type:'openDesktopTerminal',id:String(++index),
    target:{userId:'ada',path:work,...target},shellArgs:['ignored'],command:'ignored'});
  const open=(directory?:string)=>h.send({type:'openDesktopRoot',id:String(++index),path:directory});
  const create=(desktopChoice:string)=>h.send({type:'api',id:String(++index),method:'POST',path:'/api/conversations/editor',
    body:{projectId:'mine',routeId:'route',desktopChoice,proof:{key:'forged'},folder:{path:fixture}}});
  const change=(action:string)=>h.send({type:'api',id:String(++index),method:'PATCH',path:'/api/conversations/first/editor-folder',
    body:{projectId:'mine',action}});

  const bootstrap = () => h.send({type:'api',id:String(++index),method:'GET',path:'/api/bootstrap?threads=index&limit=1'});
  assert.equal((await bootstrap()).ok,true);
  assert.equal((await choose('restore')).data,undefined);
  const initial = (await choose('home')).data as {id:string;path:string};
  assert.equal(initial.path,home);
  assert.equal((await terminal({choiceId:initial.id,path:home})).ok,true);
  assert.equal(terminals[0]?.cwd.fsPath,home);
  assert.deepEqual(Object.keys(terminals[0]!).sort(),['cwd','name']);
  assert.deepEqual(Object.keys(initial).sort(),['id','path']);
  assert.equal(dialogs.length,0);
  assert.equal((await choose('choose')).data,undefined);
  assert.equal((await choose('unknown')).ok,false);
  assert.equal((await h.send({type:'api',id:'register',method:'POST',path:'/api/projects',body:{editorDeviceRoot:true}})).ok,true);
  assert.equal((await create(initial.id)).ok,true);
  assert.equal(deliveries[0]!.folder,null);
  for(const directory of [fixture,path.join(home,'.ssh'),link]) {
    picked=h.uri(directory);
    assert.equal((await choose('choose')).ok,false);
    assert.equal((await change('choose')).ok,false);
    assert.equal((await open(directory)).ok,false);
  }
  assert.equal((await open()).ok,false);
  assert.equal(h.commandCalls.length,0);
  picked=h.uri(work);
  const choice=(await choose('choose')).data as {id:string;path:string};
  assert.equal(choice.path,work);
  assert.notEqual(choice.id,initial.id);
  assert.equal((await create(initial.id)).ok,false);
  assert.equal((await create(work)).ok,false);
  assert.equal((await create(choice.id)).ok,true);
  assert.equal(deliveries.length,2);
  const delivery=deliveries[1]!;
  assert.equal(delivery.projectId,'mine');
  assert.equal(delivery.routeId,'route');
  assert.ok(!('desktopChoice' in delivery));
  assert.equal(delivery.proof.path,home);
  assert.equal(createHash('sha256').update(delivery.proof.key).digest('hex'),mount.keyDigest);
  assert.ok(!JSON.stringify(h.posts).includes(delivery.proof.key));
  assert.equal(delivery.folder?.path,work);
  assert.equal(delivery.folder?.workspace,'Mio lavoro');
  assert.ok(delivery.folder?.directoryIdentity);
  const fromChoice={choiceId:choice.id},fromChat={conversationId:'first'};
  const logo = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  await writeFile(path.join(work,'photo.gif'),Buffer.from(logo,'base64'));
  const image = (target:Record<string,unknown>)=>h.send({type:'desktopFiles',id:String(++index),action:'image',
    target:{userId:'ada',path:work,...target},relativePath:'photo.gif'});
  for (const target of [fromChoice,fromChat]) {
    const preview = await image(target);
    assert.equal(preview.ok,true);
    assert.equal((preview.data as {content:string}).content,logo);
  }
  assert.equal((await image({...fromChat,path:home})).ok,false);
  assert.equal((await image({...fromChoice,userId:'other'})).ok,false);
  const editors=chatFileEditors(h);
  h.vscode.workspace.workspaceFolders=[{name:'Work',uri:h.uri(work)}];
  await writeFile(path.join(work,'hello world.ts'),'// first line\nconst localOnly = true;');
  await symlink(path.join(work,'hello world.ts'),path.join(work,'alias.ts'));
  const chatFile = (relativePath='hello world.ts',overrides:Record<string,unknown>={},line=2)=>h.send({
    type:'openChatFile',id:String(++index),target:{userId:'ada',path:work,projectId:'mine',...fromChat,...overrides},
    relativePath,line,column:3,
  });
  const beforeClick = {contexts,bootstraps};
  assert.equal((await chatFile()).ok,true);
  assert.equal(h.commandCalls.at(-1)?.command,'revealInExplorer');
  assert.equal(h.commandCalls.at(-1)?.args[0],editors.opened[0].uri);
  assert.equal(editors.opened[0].uri.path,path.join(work,'hello world.ts'));
  assert.deepEqual({...editors.opened[0].selection!.start},{line:1,character:2});
  assert.equal(editors.opened[0].selection!.start,editors.opened[0].selection!.end);
  assert.equal((await chatFile('photo.gif')).ok,true);
  assert.equal(contexts,beforeClick.contexts+2,'recheck the selected conversation on every click');
  assert.equal(bootstraps,beforeClick.bootstraps,'opening local files never reloads the full dashboard');
  assert.equal(h.commandCalls.at(-1)?.command,'vscode.open');
  assert.equal((h.commandCalls.at(-1)?.args[0] as {path:string}).path,path.join(work,'photo.gif'));
  for(const entry of ['../hello world.ts','file:///etc/passwd','alias.ts','.ssh/id_ed25519','command:workbench.action.files.newUntitledFile'])
    assert.equal((await chatFile(entry)).ok,false,entry);
  for(const override of [{path:home},{userId:'eve'},{projectId:'other'},{conversationId:'removed'},{serverId:'configured:local'}])
    assert.equal((await chatFile(undefined,override)).ok,false);
  assert.equal((await chatFile(undefined,{},-1)).ok,false);
  assert.equal(editors.opened.length,1);
  assert.deepEqual(h.commands,['revealInExplorer','revealInExplorer','vscode.open']);
  assert.equal(h.commandCalls.at(-2)?.args[0],h.commandCalls.at(-1)?.args[0]);
  assert.ok(!JSON.stringify(h.posts).includes('localOnly'));
  const output='demo/Artifacts/build', game=output+'/Demo.exe', shots='demo/Artifacts/shots';
  await mkdir(path.join(work,output),{recursive:true});
  await mkdir(path.join(work,shots));
  await mkdir(path.join(work,'demo/dist'));
  await writeFile(path.join(work,game),Buffer.from('MZ\0binaryOnly'));
  await writeFile(path.join(work,'demo/dist/bundle.js'),'// excluded output');
  await writeFile(path.join(work,'archive.bin'),'binaryOnly');
  await writeFile(path.join(work,'invalid.png'),Buffer.from('binaryOnly\0'));
  await writeFile(path.join(work,'unknown.data'),Buffer.from('binaryOnly\0'));
  await writeFile(path.join(work,'big.txt'),'a'.repeat(500_001));
  const readText=(target:Record<string,unknown>,relativePath='source.ts')=>h.send({
    type:'desktopFiles',id:String(++index),action:'text',target:{userId:'ada',path:work,...target},relativePath,
  });
  const source='const title = "Città";';
  await writeFile(path.join(work,'source.ts'),source);
  for(const target of [fromChoice,fromChat]){
    const result=await readText(target);
    assert.equal(result.ok,true);
    assert.deepEqual(result.data,{path:'source.ts',content:source,bytes:Buffer.byteLength(source),sha256:createHash('sha256').update(source).digest('hex')});
  }
  for(const bad of [{...fromChat,path:home},{...fromChoice,userId:'other'},{conversationId:'removed'}])
    assert.equal((await readText(bad)).ok,false);
  for(const name of ['alias.ts','../source.ts','photo.gif','unknown.data','big.txt','demo/dist/bundle.js'])
    assert.equal((await readText(fromChat,name)).ok,false,name);
  assert.equal(editors.opened.length,1);

  await writeFile(path.join(work,shots,'scene.gif'),Buffer.from(logo,'base64'));
  for (const name of [game,shots,'archive.bin','big.txt','unknown.data','invalid.png','demo/dist/bundle.js']) {
    const result=await chatFile(name);
    assert.deepEqual(result.data,{revealed:true},name);
    assert.equal(h.commandCalls.at(-1)?.command,'revealInExplorer');
    assert.equal((h.commandCalls.at(-1)?.args[0] as {path:string}).path,path.join(work,name));
  }
  const beforeLookup = {contexts,bootstraps};
  const found = await h.send({type:'desktopFiles',id:String(++index),action:'locate',
    target:{userId:'ada',path:work,...fromChat},relativePath:'scene.gif'});
  assert.equal(found.ok,true);
  assert.deepEqual((found.data as {entries:unknown[]}).entries,[{kind:'file',name:'scene.gif',path:path.join(work,shots,'scene.gif')}]);
  assert.equal(contexts,beforeLookup.contexts+1);
  assert.equal(bootstraps,beforeLookup.bootstraps);
  assert.equal((await chatFile(shots+'/scene.gif')).ok,true);
  assert.equal(h.commandCalls.at(-1)?.command,'vscode.open');
  assert.equal(editors.opened.length,1);
  assert.deepEqual(h.external,[]);
  assert.ok(!JSON.stringify(h.posts).includes('binaryOnly'));
  const calls=h.commands.length;
  const [stale,latest]=await Promise.all([chatFile(game),chatFile(shots+'/scene.gif')]);
  assert.equal(stale.ok,false);
  assert.equal(latest.ok,true);
  assert.deepEqual(h.commands.slice(calls),['revealInExplorer','vscode.open']);
  const codeOf=async(name:string)=>(await chatFile(name)).data as {code:string};
  for (const name of ['scene.gif','Artifacts/shots/scene.gif',output+'/absent.exe','hello world.ts/wrong.ts'])
    assert.equal((await codeOf(name)).code,'chat_file_missing');
  const beforeBlocked=h.commands.length;
  const windows = process.platform === 'win32';
  await symlink(path.join(work,windows ? shots : 'hello world.ts'),path.join(work,output,'symlink.exe'),windows ? 'junction' : 'file');
  await symlink(path.join(work,shots),path.join(work,output,'linked'),windows ? 'junction' : 'dir');
  await hardlink(path.join(work,game),path.join(work,output,'hardlink.exe'));
  for (const name of [output+'/../ignored.exe',output+'/.env',output+'/symlink.exe',output+'/hardlink.exe',
      output+'/.ssh/secret.exe',output+'//x.exe',output+'/bad:stream.exe','/outside/build/Demo.exe',output+'/linked/scene.gif'])
    assert.equal((await codeOf(name)).code,'chat_file_access',name);
  assert.equal(h.commands.length,beforeBlocked);
  h.vscode.workspace.workspaceFolders=[{name:'Shots',uri:h.uri(path.join(work,shots))}];
  const folderLink = (relativePath:string)=>h.send({
    type:'openChatFile',id:String(++index),target:{userId:'ada',path:work,projectId:'mine',...fromChat},
    relativePath,directory:true,
  });
  assert.equal((await folderLink(shots)).ok,true);
  assert.equal(h.commandCalls.at(-1)?.command,'revealInExplorer','the requested folder itself is open in VS Code');
  assert.equal((h.commandCalls.at(-1)?.args[0] as {path:string}).path,path.join(work,shots));
  assert.equal(((await folderLink('source.ts')).data as {code:string}).code,'chat_file_missing',
    'a folder link must not open a same-named regular file');

  // Simulate an image editor that is still activating when the next click arrives.
  h.vscode.workspace.workspaceFolders=[{name:'Work',uri:h.uri(work)}];
  const execute=h.vscode.commands.executeCommand;
  const activated=Promise.withResolvers<void>(), finish=Promise.withResolvers<void>();
  const sequence:string[]=[];
  h.vscode.commands.executeCommand=async(command,...args)=>{
    await execute(command,...args);
    if(command==='vscode.open'){
      activated.resolve();
      await finish.promise;
    }
    sequence.push(command);
  };
  const first=chatFile('photo.gif');
  await activated.promise;
  const count=contexts, second=chatFile('source.ts');
  await h.wait(()=>contexts>count);
  finish.resolve();
  assert.equal((await first).ok,false);
  assert.equal((await second).ok,true);
  assert.deepEqual(sequence,['revealInExplorer','vscode.open','revealInExplorer']);
  assert.equal(editors.opened.at(-1)?.uri.path,path.join(work,'source.ts'));
  h.vscode.commands.executeCommand=execute;
  h.vscode.workspace.workspaceFolders=[];
  const outside=await chatFile('archive.bin');
  assert.equal(outside.ok,true);
  assert.equal(outside.data,undefined,'an external binary is not reported as selected');
  assert.equal(h.commandCalls.at(-1)?.command,'workbench.view.explorer');
  assert.equal((await chatFile('source.ts')).ok,true);
  assert.equal(editors.opened.at(-1)?.uri.path,path.join(work,'source.ts'));
  assert.equal(h.commands.includes('revealFileInOS'),false);
  assert.deepEqual(h.external,[]);
  const git=(target:Record<string,unknown>)=>h.send({type:'desktopGit',id:String(++index),action:'scan',
    target:{userId:'ada',path:work,...target},path:home});
  await mkdir(path.join(work,'nested','.git'),{recursive:true});
  Object.assign(h.vscode.workspace,{getWorkspaceFolder:()=>undefined});
  const snapshot = await git(fromChat);
  assert.equal(snapshot.ok,true);
  assert.equal((snapshot.data as {rootPath:string}).rootPath,work);
  assert.deepEqual((snapshot.data as {entries:{relativePath:string}[]}).entries.map(entry=>entry.relativePath),['nested']);
  assert.equal((await git({...fromChat,path:home})).ok,false);
  assert.equal((await git({conversationId:'removed'})).ok,false);
  for (const target of [fromChoice,fromChat]) {
    assert.equal((await terminal(target)).ok,true);
    assert.equal(terminals.at(-1)?.cwd.fsPath,work);
    assert.equal(terminals.at(-1)?.name,'YED1Z · Mio lavoro');
  }
  for (const target of [{}, {choiceId:initial.id}, {...fromChat,...fromChoice}, {...fromChat,path:home},
      {...fromChoice,userId:'other'}, {conversationId:'removed'}]) {
    assert.equal((await terminal(target)).ok,false);
  }
  role='viewer';
  assert.equal((await chatFile()).ok,false);
  assert.equal((await terminal(fromChat)).ok,false);
  assert.equal((await image(fromChat)).ok,false);
  assert.equal((await git(fromChat)).ok,false);
  role='operator';
  assert.equal((await open(work)).ok,true);
  assert.equal(h.commandCalls.at(-1)?.command,'vscode.openFolder');
  assert.equal((h.commandCalls.at(-1)?.args[0] as {fsPath:string}).fsPath,work);
  assert.equal((await change('choose')).ok,true);
  assert.deepEqual(deliveries.at(-1)!.folder,delivery.folder);
  h.inputs.push('Nuova');
  assert.equal((await change('create')).ok,true);
  assert.equal(deliveries.at(-1)!.folder?.path,path.join(work,'Nuova'));
  assert.ok(dialogs.every(directory=>directory===home));
  assert.equal((await change('reset')).ok,true);
  assert.equal(deliveries.at(-1)!.folder,null);
  assert.equal((await create(choice.id)).ok,true);
  const sent=deliveries.length;
  h.connect('https://other.example.test');
  assert.equal((await create(choice.id)).ok,false);
  h.connect(endpoint);
  h.vscode.workspace.isTrusted=false;
  assert.equal((await codeOf('archive.bin')).code,'chat_file_access');
  assert.equal((await choose('home')).ok,false);
  assert.equal((await terminal(fromChat)).ok,false);
  assert.equal((await open(work)).ok,false);
  h.vscode.workspace.isTrusted=true;
  h.vscode.env.remoteName='ssh-remote';
  assert.equal((await choose('home')).ok,false);
  assert.equal((await terminal(fromChoice)).ok,false);
  assert.equal((await open(work)).ok,false);
  assert.equal((await create(choice.id)).ok,false);
  h.vscode.env.remoteName=undefined;
  const before = dialogs.length;
  const restarted=await host(t);
  Object.assign(restarted.vscode.env,{uiKind:restarted.vscode.UIKind.Desktop,machineId:'pc'});
  for (const [key,value] of h.state) restarted.state.set(key,structuredClone(value));
  restarted.connect(endpoint);
  const resume=async () => {
    await restarted.send({type:'api',id:String(++index),method:'GET',path:'/api/bootstrap?threads=index&limit=1'});
    const result=await restarted.send({type:'chooseDesktopWorkspace',id:String(++index),action:'restore',path:fixture});
    assert.equal(result.ok,true);
    return result.data as {id:string;path:string}|undefined;
  };
  userId='another-user';
  assert.equal(await resume(),undefined);
  userId='ada';
  const restored = await resume();
  assert.equal(restored?.path,work,'changing one conversation leaves the PC default intact');
  assert.notEqual(restored?.id,choice.id);
  assert.equal(dialogs.length,before);
  assert.ok(!JSON.stringify([...h.state]).includes(choice.id));
  await rename(work,path.join(home,'prima'));
  await mkdir(work);
  assert.equal(await resume(),undefined,'a new folder at the same path requires a new selection');
  await writeFile(path.join(work,'hello world.ts'),'different folder');
  assert.equal((await chatFile()).ok,false);
  assert.equal((await terminal(fromChat)).ok,false);
  assert.equal((await terminal(fromChoice)).ok,false);
  assert.equal(terminals.length,3);
  assert.equal((await create(choice.id)).ok,false);
  const current=(await choose('home')).data as {id:string};
  await h.send({type:'api',id:'logout',method:'POST',path:'/api/logout'});
  h.connect(endpoint);
  assert.equal((await create(current.id)).ok,false);
  assert.equal((await bootstrap()).ok,true);
  assert.equal(((await choose('restore')).data as {path:string}).path,home);
  assert.equal(deliveries.length,sent);
});
test('chat file links open authorized server snapshots or a verified Remote SSH editor without sending contents back',async t=>{
  const h=await host(t), editors=chatFileEditors(h);
  const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-chat-file-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source='const remoteOnly = true;', picture='R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  const relativePath='app.ts', file=path.join(root,relativePath);
  await writeFile(file,source);
  const target={userId:'owner',conversationId:'chat',projectId:'mine',serverId:'configured:alpha',path:root};
  const scope={path:root,targetId:'alpha',serverId:target.serverId,projectWorkspace:'.',
    machineIdentity:'machine-sha256:'+'1'.repeat(64),directoryIdentity:directoryIdentity(await stat(root))};
  const registration={id:target.serverId,targetId:'alpha',canBrowse:true,state:'configured'};
  const chat={id:'chat',ownerId:'owner',projectId:'mine',serverScope:scope};
  const errors = new Map<string,[number,string]>([
    [root+'/missing.gif',[404,'PATH_NOT_FOUND']], [root+'/large.gif',[413,'IMAGE_LIMIT']],
    [root+'/binary',[415,'FILE_ENCODING']], [root+'/legacy-response',[500,'INTERNAL']],
    [root+'/inaccessible',[404,'SERVER_NOT_FOUND']],
  ]);
  let denied=false, wrongPath=false, reads=0, index=0, contexts=0, bootstraps=0;
  const endpoint=await server(t,(req,res)=>{
    assert.equal(req.method,'GET');
    const url=new URL(req.url!,'http://fixture');
    const context=url.pathname==='/api/conversations/chat/file-context';
    if(context || url.pathname==='/api/bootstrap') {
      if (context) contexts++; else bootstraps++;
      res.end(JSON.stringify({user:{id:'owner',role:'operator'},projects:[{id:'mine',targetId:'alpha',serverId:target.serverId}],
        conversations:context?[chat]:[],registeredServers:[registration]}));
      return;
    }
    const requested=url.searchParams.get('path')!;
    if (url.pathname==='/api/workbench/servers/configured%3Aalpha/files/find') {
      assert.equal(url.searchParams.get('locate'),'exact');
      assert.equal(requested,root);
      const entries=url.searchParams.get('q')==='Artifacts/build/game.exe'
        ? [{name:'game.exe',path:root+'/Artifacts/build/game.exe',kind:'file'}] : [];
      return res.end(JSON.stringify({rootPath:root,entries,truncated:false}));
    }
    if(url.pathname==='/api/workbench/servers/configured%3Aalpha/tree') {
      assert.equal(url.searchParams.get('view'),'explorer');
      if(requested===root+'/binary') {
        res.statusCode=400;
        return res.end(JSON.stringify({code:'DIRECTORY'}));
      }
      assert.ok([root,root+'/reports',root+'/Artifacts'].includes(requested),'never list inside build');
      if(denied)res.statusCode=403;
      const entries=requested===root+'/Artifacts'?[{name:'build',path:requested+'/build',kind:'directory',restriction:'protected'}]:
        requested===root+'/reports'?[{name:'test.md',path:requested+'/test.md',kind:'file'},
          {name:'alias',path:requested+'/alias',kind:'file',restriction:'symlink'}]:
        ['demo.exe','large.gif','binary'].map(name=>({name,path:requested+'/'+name,kind:'file'}));
      return res.end(JSON.stringify({serverId:target.serverId,path:wrongPath?root+'/invalid':requested,entries}));
    }
    assert.equal(url.pathname,'/api/workbench/servers/configured%3Aalpha/file');
    ++reads;
    const error=errors.get(requested);
    if (error) {
      res.statusCode=error[0];
      return res.end(JSON.stringify({code:error[1]}));
    }
    const image=requested===root+'/photo.gif';
    assert.ok(image || requested===file);
    const content=image?picture:source,bytes=Buffer.from(content,image?'base64':'utf8');
    if(denied)res.statusCode=403;
    res.end(JSON.stringify({path:wrongPath?file+'.bak':requested,content,bytes:bytes.length,imageMime:image?'image/gif':undefined,
      sha256:createHash('sha256').update(bytes).digest('hex')}));
  });
  h.connect(endpoint);
  await h.send({type:'api',id:'boot',method:'GET',path:'/api/bootstrap'});
  const open=(name=relativePath,directory=false)=>h.send({type:'openChatFile',id:String(++index),target,relativePath:name,line:1,directory});
  const authority='ssh-remote+alpha';
  const uri={...h.uri(root),scheme:'vscode-remote',authority,with:(change:{path:string})=>({...change,authority,scheme:'vscode-remote'})};
  h.vscode.env.remoteName='ssh-remote';
  h.vscode.workspace.workspaceFolders=[
    {name:'other',uri:{...h.uri(root+'-other'),scheme:'vscode-remote'}},
    {name:'project',uri},
  ];
  assert.equal((await open()).ok,true);
  assert.equal(editors.opened[0].uri.scheme,'yed1z-file');
  assert.equal(editors.opened[0].content,source);
  assert.equal(editors.read(editors.opened[0].uri),undefined);
  assert.equal((await open('photo.gif')).ok,true);
  assert.deepEqual(editors.images[0].options,{enableScripts:false,localResourceRoots:[]});
  assert.ok(editors.images[0].webview.html.includes('data:image/gif;base64,'+picture));
  assert.ok(!JSON.stringify(h.posts).includes(picture) && !JSON.stringify(h.posts).includes(source));
  registration.canBrowse=false;
  assert.equal((await open()).ok,false);
  registration.canBrowse=true;
  chat.ownerId='another';
  assert.equal((await open()).ok,false);
  chat.ownerId='owner';
  assert.equal(reads,2);
  assert.equal(contexts,4,'each server click gets current file permissions');
  assert.equal(bootstraps,1,'no transcript fetch during server clicks');
  denied=true;
  assert.equal(((await open()).data as {code:string}).code,'chat_file_access');
  assert.equal(((await open('reports',true)).data as {code:string}).code,'chat_file_access');
  denied=false;
  assert.equal(((await open('legacy-response')).data as {code:string}).code,'chat_file_preview');
  assert.equal(((await open('binary',true)).data as {code:string}).code,'chat_file_missing');
  assert.equal(((await open('missing.gif')).data as {code:string}).code,'chat_file_missing');
  assert.equal(((await open('inaccessible')).data as {code:string}).code,'chat_file');
  wrongPath=true;
  assert.equal((await open()).ok,false);
  assert.equal((await open('reports',true)).ok,false);
  wrongPath=false;
  assert.equal(editors.opened.length,1);
  assert.equal((await open('reports',true)).ok,true);
  assert.equal(editors.opened.at(-1)?.content,root+'/reports/\n\ntest.md');
  assert.equal((await open('Artifacts/build/game.exe')).ok,true);
  assert.match(editors.opened.at(-1)!.content!,/build\/game\.exe\n\nCartella protetta/);
  assert.equal(((await open('Artifacts/build/absent.exe')).data as {code:string}).code,'chat_file_missing');
  assert.equal((await open('demo.exe')).ok,true);
  assert.match(editors.opened.at(-1)!.content!,/demo\.exe\n\nAnteprima/);
  for (const name of ['large.gif','binary']) {
    assert.equal((await open(name)).ok,true);
    assert.ok(editors.opened.at(-1)!.content!.startsWith(root+'/'+name+'\n\nAnteprima'));
  }
  assert.equal(((await open('missing.exe')).data as {code:string}).code,'chat_file_missing');
  assert.deepEqual(h.commands,[],'unmounted servers never reveal files on a different machine');
  assert.ok(!JSON.stringify(h.posts).includes('test.md'));
  const identity=await machineFingerprint().catch(()=>undefined);
  if(identity) {
    await mkdir(path.join(root,'reports'));
    await writeFile(path.join(root,'demo.exe'),Buffer.from('MZ\0binaryOnly'));
    scope.machineIdentity=identity;
    assert.equal((await open()).ok,true);
    assert.equal(editors.opened.at(-1)?.uri.path,file);
    assert.equal(editors.opened.at(-1)?.uri.scheme,'vscode-remote');
    assert.equal(editors.opened.at(-1)?.uri.authority,authority);
    assert.equal(h.commandCalls.at(-1)?.args[0],editors.opened.at(-1)?.uri);
    const mounted=h.vscode.workspace.workspaceFolders;
    h.vscode.workspace.workspaceFolders=[{name:'Reports',uri:{...uri,...h.uri(root+'/reports'),scheme:'vscode-remote'}}];
    assert.deepEqual((await open('reports',true)).data,{revealed:true});
    assert.equal((h.commandCalls.at(-1)?.args[0] as {path:string}).path,root+'/reports');
    h.vscode.workspace.workspaceFolders=mounted;
    assert.deepEqual((await open('demo.exe')).data,{revealed:true});
    assert.deepEqual(h.commands,['revealInExplorer','revealInExplorer','revealInExplorer']);
    assert.ok(h.commandCalls.every(c=>(c.args[0] as {authority:string}).authority===authority));
    await writeFile(file,'changed');
    assert.equal((await open()).ok,false);
    assert.equal(editors.opened.length,7);
    assert.equal(h.commands.length,3,'no reveal when bytes changed');
  }
  assert.deepEqual(h.external,[]);
});
test('editor native consent in manual mode prompts for every command in the same folder and after reconnection',async t=>{
  const {h,sessions,mount,client,projectId,confirmations,shells,prompts,receipts,queue,propose}=await editorConsentFixture(t,{
    choose:(count,once)=>count===2 || count===3 ? once : undefined
  });
  await sessions.connect(client,projectId);
  await h.wait(()=>receipts.length===3);
  sessions.dispose();
  queue.push(propose('4'));
  await sessions.connect(client,projectId);
  await h.wait(()=>receipts.length===4);
  sessions.dispose();
  assert.ok(shells.length===2 && shells.every(shell=>typeof shell==='string' && path.isAbsolute(shell)));
  assert.deepEqual(confirmations,['2-approved','3-approved']);
  assert.equal(prompts.length,4);
  for(const detail of prompts){
    assert.ok(detail.includes('Cartella di avvio    '+mount.path));
    assert.ok(detail.includes('Programma    '+await realpath(process.execPath)));
    assert.equal(detail.split('console.log("native receipt")').length,2);
    assert.match(detail,/senza isolamento/);
    assert.doesNotMatch(detail,/fino alla disconnessione|Consenti per questa cartella/);
  }
  assert.deepEqual(receipts.map(r=>'result' in r && (r.result.denied?'denied':r.result.output.trim())),
    ['denied','native receipt','native receipt','denied']);
});

test('editor native consent uses only machine settings to opt into the additional PC guard',async t=>{
  const {h,sessions,client,projectId,confirmations,prompts,receipts,queue,propose}=await editorConsentFixture(t,{
    endpoint:'http://127.0.0.1:19876',
    choose:(_,once)=>once
  });
  const printHelp = {kind:'process' as const,executable:process.execPath,args:['-e','console.log("Try git clean --dry-run")']};
  h.state.set('workspace.yed1z.enableFolderGuard',true);
  queue.push({...propose('1'),operation:printHelp});
  await sessions.connect(client,projectId);
  await h.wait(()=>receipts.length===1);
  sessions.dispose();
  assert.ok('result' in receipts[0] && receipts[0].result.ok && receipts[0].result.output.trim()==='Try git clean --dry-run');
  h.state.set('yed1z.enableFolderGuard',true);
  h.state.set('workspace.yed1z.enableFolderGuard',false);
  queue.push({...propose('2'),operation:printHelp});
  await sessions.connect(client,projectId);
  await h.wait(()=>receipts.length===2);
  sessions.dispose();
  assert.ok('result' in receipts[1] && receipts[1].result.denied);
  assert.match(receipts[1].result.output,/Protezione del PC/);
  assert.equal(prompts.length,1);
  assert.deepEqual(confirmations,['1-approved']);
});

test('editor native consent respects the PC guard before prompts and rechecks after acceptance',async t=>{
  const {h,sessions,mount,client,projectId,confirmations,prompts,receipts,submit}=await editorConsentFixture(t,{
    endpoint:'http://127.0.0.1:19876',
    choose:(_,once)=>{
      h.state.set('yed1z.requireIsolatedCommands',true);
      return once;
    }
  });
  h.state.set('workspace.yed1z.protectedFolders',[]);
  h.state.set('workspace.yed1z.requireIsolatedCommands',false);
  h.state.set('yed1z.protectedFolders',[mount.path]);
  await sessions.connect(client,projectId);
  submit('1');
  await h.wait(()=>receipts.length===1);
  assert.equal(prompts.length,0);
  h.state.set('yed1z.protectedFolders',[]);
  submit('2');
  await h.wait(()=>receipts.length===2);
  assert.equal(prompts.length,1);
  submit('3');
  await h.wait(()=>receipts.length===3);
  sessions.dispose();
  assert.equal(prompts.length,1);
  assert.deepEqual(confirmations,[]);
  for(const entry of receipts){
    assert.ok('result' in entry && entry.result.denied && !entry.result.ok);
    assert.match(entry.result.output,/Protezione del PC/);
    assert.deepEqual(entry.result.evidence,[]);
  }
});

test('editor native consent expiry and cancellation release polling and late choices never authorize another command',async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const stale=Promise.withResolvers<string>(),cancelled=Promise.withResolvers<string>();
  const pendingCheck=Promise.withResolvers<void>(),third=Promise.withResolvers<string>();
  const checks:string[]=[];
  const {h,sessions,client,projectId,confirmations,prompts,receipts,queue,propose}=await editorConsentFixture(t,{
    choose:count=>[stale.promise,cancelled.promise,third.promise][count-1],
    consentMs:id=>id==='1'?20:60_000,
    confirm:input=>{
      if(input.awaitingConsent){
        checks.push(String(input.jobId));
        if(input.jobId==='2-approved')throw new Error('Richiesta interrotta.');
        return pendingCheck.promise;
      }
      if(input.jobId==='3-approved')pendingCheck.reject(new Error('Controllo precedente scaduto.'));
    }
  });
  queue.push(propose('4'));
  await sessions.connect(client,projectId);
  await h.wait(()=>prompts.length===2);
  assert.match((receipts[0] as {error:string}).error,/conferma in VS Code è scaduta/);
  t.mock.timers.tick(4000);
  await h.wait(()=>prompts.length===3);
  assert.match((receipts[1] as {error:string}).error,/Richiesta interrotta/);
  stale.resolve('Solo questo comando');
  cancelled.resolve('Solo questo comando');
  t.mock.timers.tick(4000);
  assert.deepEqual(checks,['2-approved','3-approved']);
  assert.deepEqual(confirmations,[]);
  third.resolve('Solo questo comando');
  await h.wait(()=>receipts.length===4);
  sessions.dispose();
  assert.deepEqual(confirmations,['3-approved']);
  assert.equal(prompts.length,4);
  assert.deepEqual(receipts.slice(2).map(r=>'result' in r && (r.result.denied?'denied':r.result.output.trim())),
    ['native receipt','denied']);
});

test('editor native consent automatic mode binds to one submitted turn, clears on completion and never trusts a webview proof',async t=>{
  const runId='run_'+'a'.repeat(32),otherRun='run_'+'b'.repeat(32),conversationId='chat';
  const sent:Array<{editorScope:{automaticTurn?:string};[key:string]:unknown}>=[];
  const endpoint=await server(t,async(req,res)=>{
    if(req.url==='/api/bootstrap'){
      res.end(JSON.stringify({runs:[{projectId:'local-consent',id:runId,status:'succeeded'}]}));return;
    }
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    sent.push(body);
    res.statusCode=body.text==='failed'?409:202;
    res.end(JSON.stringify({id:runId,conversationId}));
  });
  const {h,sessions,mount,client,projectId,confirmations,prompts,receipts,submit}=await editorConsentFixture(t,{
    endpoint,choose:()=>undefined
  });
  h.connect(endpoint);
  await sessions.connect(client,projectId);
  let index=0;
  const send=(changes:Record<string,unknown>={},action='messages')=>h.send({type:'api',id:String(++index),method:'POST',path:'/api/conversations/chat/'+action,
    body:{text:'status',editorProjectId:projectId,editorScope:{automaticTurn:'forged'},automaticTurn:'forged',
      editorAutomatic:{path:mount.path},permissions:{commands:true},...changes}});
  for(const changes of [{permissions:{commands:false}},{permissions:{commands:'true'}},{editorProjectId:undefined},
    {editorAutomatic:{path:mount.path,directoryIdentity:'changed'}},{editorAutomatic:{path:path.dirname(mount.path)}}])
    assert.equal((await send(changes)).ok,false);
  h.vscode.workspace.isTrusted=false;
  assert.equal((await send()).ok,false);
  h.vscode.workspace.isTrusted=true;
  assert.equal(sent.length,0);
  assert.equal((await send()).ok,true);
  const turn={id:sent[0].editorScope.automaticTurn!,runId,conversationId};
  assert.match(turn.id,/^[a-f0-9]{32}$/);
  assert.ok(!JSON.stringify(h.posts).includes(turn.id) && !JSON.stringify([...h.state]).includes(turn.id));
  assert.equal((await send({editorAutomatic:undefined})).ok,true);
  assert.equal(sent[1].editorScope.automaticTurn,undefined);
  assert.equal((await send({text:'failed'},'rewrite')).status,409);
  assert.match(sent[2].editorScope.automaticTurn!,/^[a-f0-9]{32}$/);
  assert.notEqual(sent[2].editorScope.automaticTurn,turn.id);
  for(const input of sent)for(const field of ['automaticTurn','editorProjectId','editorAutomatic'])assert.ok(!(field in input));
  submit('1',{...turn,runId:otherRun});
  submit('2',{...turn,conversationId:'unrelated'});
  submit('3',{...turn,id:sent[2].editorScope.automaticTurn!});
  submit('4',turn);
  submit('5',turn);
  submit('6'); // a manual job in the same folder still needs the operator
  await h.wait(()=>receipts.length===6);
  assert.equal((await h.send({type:'api',id:'bootstrap',method:'GET',path:'/api/bootstrap'})).ok,true);
  submit('7',turn);
  await h.wait(()=>receipts.length===7);
  const resume=await h.send({type:'api',id:'resume',method:'POST',path:'/api/runs/'+runId+'/resume',
    body:{expectedUpdatedAt:new Date().toISOString(),editorConversationId:conversationId,editorProjectId:projectId,
      editorScope:{automaticTurn:'forged'},automaticTurn:turn.id,editorAutomatic:{path:mount.path},permissions:{commands:true}}});
  assert.equal(resume.ok,true);
  const newTurn=sent.at(-1)!.editorScope.automaticTurn!;
  assert.match(newTurn,/^[a-f0-9]{32}$/);
  assert.notEqual(newTurn,turn.id);
  assert.equal(sent.at(-1)!.automaticTurn,undefined);
  assert.equal(sent.at(-1)!.editorConversationId,conversationId);
  sessions.dispose();
  assert.deepEqual(confirmations,['4-approved','5-approved']);
  assert.equal(prompts.length,1);
  assert.deepEqual(receipts.map(r=>'result' in r && (r.result.denied?'denied':r.result.output.trim())),
    ['denied','denied','denied','native receipt','native receipt','denied','denied']);
});

test('editor native consent on This PC pins queued automatic jobs to the chosen folder, first run and session',async t=>{
  let id='';
  const endpoint=await server(t,async(req,res)=>{
    let raw='';
    for await(const chunk of req)raw+=chunk;
    id=JSON.parse(raw).editorScope.automaticTurn;
    res.end(JSON.stringify({queued:true,id:'queue-id'}));
  });
  const {h,sessions,mount,client,projectId,confirmations,prompts,receipts,submit}=await editorConsentFixture(t,{
    endpoint,deviceRoot:true,choose:()=>undefined
  });
  h.connect(endpoint);
  await sessions.connect(client,projectId);
  const work=path.join(mount.path,'Work'),other=path.join(mount.path,'Other');
  await mkdir(work);await mkdir(other);
  const folder=await editorChatDirectory(mount,work),sibling=await editorChatDirectory(mount,other);
  let index=0;
  const send=(editorAutomatic:unknown)=>h.send({type:'api',id:String(++index),method:'POST',path:'/api/conversations/chat/messages',
    body:{editorProjectId:projectId,editorScope:null,editorAutomatic,permissions:{commands:true},queue:{id:'queue-id'}}});
  for(const choice of [{path:work},{path:work,directoryIdentity:sibling.directoryIdentity},{path:mount.path,directoryIdentity:mount.directoryIdentity}])
    assert.equal((await send(choice)).ok,false);
  assert.equal(id,'');
  assert.equal((await send({path:work,directoryIdentity:folder.directoryIdentity})).ok,true);
  assert.match(id,/^[a-f0-9]{32}$/);
  const turn={id,runId:'run_'+'1'.repeat(32),conversationId:'chat'},another={...turn,runId:'run_'+'2'.repeat(32)};
  submit('1',another,sibling);
  submit('2',turn,folder);
  submit('3',another,folder);
  await h.wait(()=>receipts.length===3);
  await rename(work,path.join(mount.path,'Previous'));await mkdir(work);
  const replacement=await editorChatDirectory(mount,work);
  submit('4',turn,replacement);
  await h.wait(()=>receipts.length===4);
  sessions.dispose();
  await rm(work,{recursive:true});await rename(path.join(mount.path,'Previous'),work);
  submit('5',turn,folder);
  await sessions.connect(client,projectId);
  await h.wait(()=>receipts.length===5);
  sessions.dispose();
  assert.deepEqual(confirmations,['2-approved']);
  assert.equal(prompts.length,0);
  assert.deepEqual(receipts.map(r=>'result' in r && (r.result.denied?'denied':r.result.output.trim())),
    ['denied','native receipt','denied','denied','denied']);
});

async function editorConsentFixture(t:test.TestContext,options:{
  choose(count:number,once:string):string|undefined|Promise<string>;
  endpoint?:string;
  deviceRoot?:boolean;
  consentMs?(id:string):number;
  confirm?(input:Record<string,unknown>):void|Promise<void>;
}){
  const h=await host(t,true), directory=await mkdtemp(path.join(os.tmpdir(),'yed1z-editor-consent-'));
  t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:3}));
  const endpoint=options.endpoint??'http://127.0.0.1:19876',projectId='local-consent',key='c'.repeat(64);
  if(options.deviceRoot){
    const variable=process.platform==='win32'?'USERPROFILE':'HOME',previous=process.env[variable];
    process.env[variable]=await realpath(directory);
    t.after(()=>{if(previous===undefined)delete process.env[variable];else process.env[variable]=previous;});
    Object.assign(h.vscode.env,{uiKind:h.vscode.UIKind.Desktop,machineId:'pc'});
  }
  const preference='yed1z.editor-workspace.'+createHash('sha256').update(endpoint).digest('hex')+'/'+projectId;
  const sessions=(h.instance as unknown as {editorSessions:{device():Promise<string>;connect(client:unknown,id:string):Promise<unknown>;dispose():void}}).editorSessions;
  const mount:EditorMount={...await selectedDirectory(directory,options.deviceRoot),...(options.deviceRoot?{deviceRoot:true}:{}),host:os.hostname(),device:await sessions.device(),
    platform:process.platform as EditorMount['platform'],keyDigest:createHash('sha256').update(key).digest('hex')};
  h.state.set(preference,mount);h.secrets.set(preference,key);
  const prompts:string[]=[],confirmations:string[]=[],receipts:EditorJobResult[]=[],shells:unknown[]=[];
  Object.assign(h.vscode.window,{showWarningMessage:async(_title:string,dialog:{detail:string},...actions:string[])=>{
    assert.deepEqual(actions,['Solo questo comando']);
    prompts.push(dialog.detail);
    return options.choose(prompts.length,actions[0]);
  }});
  const propose=(id:string):EditorJob=>({id,operationId:'op_'+id.padStart(32,'0'),expiresAt:Date.now()+60_000,
    operation:{kind:'process',executable:process.execPath,args:['-e','console.log("native receipt")']}});
  const queue=(options.endpoint?[]:['1','2','3']).map(propose);
  const automatic=new Map<string,EditorJob['automaticTurn']>();
  const pending=new Map<string,EditorJob>();
  let wake:(()=>void)|undefined;
  function submit(id:string,turn?:EditorJob['automaticTurn'],folder?:EditorJob['folder']){
    queue.push({...propose(id),folder});
    automatic.set(id,turn);
    wake?.();
  }
  const client={endpoint,editorRequest:async(_id:string,action:string,input:Record<string,unknown>,signal:AbortSignal)=>{
    if(action==='poll')assert.equal(input.automaticCommands,true);
    if(action==='poll'&&input.wait===false){shells.push(input.nativeShell);return {};}
    if(action==='disconnect')return {};
    if(action==='confirm'){
      if(!input.heartbeat)confirmations.push(String(input.jobId));
      await options.confirm?.(input);
      return {};
    }
    if(action==='complete'){
      const value=input.value as EditorJobResult;
      if('result' in value && value.approval){
        const job=pending.get(String(input.jobId))!;
        queue.unshift({...job,id:job.id+'-approved',automaticTurn:automatic.get(job.id),approvalDigest:value.approval.digest,consentMs:options.consentMs?.(job.id)});
      }else receipts.push(value);
      return {};
    }
    if(!queue.length)await new Promise<void>((resolve,reject)=>{
      const cancel=()=>reject(signal.reason);
      signal.addEventListener('abort',cancel,{once:true});
      wake=()=>{signal.removeEventListener('abort',cancel);wake=undefined;resolve();};
    });
    const job=queue.shift()!;
    pending.set(job.id,job);
    return {job};
  }};
  return {h,sessions,mount,client,projectId,confirmations,shells,prompts,receipts,queue,propose,submit};
}

for(const disposed of [true,false])test(`editor startup ${disposed?'cannot publish a session after disposal':'deduplicates concurrent connects after capability negotiation'}`,async t=>{
  const h=await host(t),directory=await mkdtemp(path.join(os.tmpdir(),'yed1z-editor-lifecycle-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const endpoint='http://127.0.0.1:19876',projectId='lifecycle',key='c'.repeat(64);
  const preference='yed1z.editor-workspace.'+createHash('sha256').update(endpoint).digest('hex')+'/'+projectId;
  const mount:EditorMount={...await selectedDirectory(directory),host:'fixture',device:'a'.repeat(64),platform:process.platform as EditorMount['platform'],keyDigest:createHash('sha256').update(key).digest('hex')};
  h.state.set(preference,mount);h.secrets.set(preference,key);
  const sessions=(h.instance as unknown as {editorSessions:{context:{secrets:{get:(key:string)=>Promise<string|undefined>}};connect:(client:unknown,id:string)=>Promise<{sessionId:string}>;dispose:()=>void}}).editorSessions;
  const read=sessions.context.secrets.get;let release!:()=>void,entered=0,handshakes=0;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  sessions.context.secrets.get=async name=>{entered++;await gate;return read(name);};
  const client={endpoint,editorRequest:async(_id:string,action:string,input:Record<string,unknown>,signal:AbortSignal)=>{
    if(action==='poll'&&input.wait===false){handshakes++;return {};}
    if(action==='disconnect')return {};
    return new Promise((_resolve,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});if(signal.aborted)reject(signal.reason);});
  }};
  const first=sessions.connect(client,projectId);
  if(disposed){
    const rejected=assert.rejects(first,/cambiato durante il collegamento/u);await h.wait(()=>entered===1);sessions.dispose();release();await rejected;assert.equal(handshakes,0);
  }else{
    const second=sessions.connect(client,projectId);await h.wait(()=>entered===2);release();
    const results=await Promise.all([first,second]);assert.equal(results[0].sessionId,results[1].sessionId);assert.equal(handshakes,1);sessions.dispose();
  }
});
test('editor context refreshes after folder changes and disposes its listener',async t=>{
  const h=await host(t);h.vscode.workspace.isTrusted=false;
  h.vscode.workspace.workspaceFolders=[{name:'Project',uri:h.uri('/home/team/project')}];
  for(const callback of h.folderListeners)callback();
  await h.wait(()=>h.posts.some(p=>p.type==='host-context'));
  assert.deepEqual(h.posts.at(-1)?.folders,[{name:'Project',path:'/home/team/project',scheme:'file'}]);
  h.vscode.workspace.workspaceFolders=[];
  for(const callback of h.folderListeners)callback();
  await h.wait(()=>h.posts.length===2);
  assert.deepEqual(h.posts.at(-1)?.folders,[]);assert.equal(h.posts.at(-1)?.scope,'editor');
  h.instance.dispose();assert.equal(h.folderListeners.size,0);
});
test('slow workspace probes cannot replace the latest VS Code workspace selection', async t=>{
  const h=await host(t);
  const instance=h.instance as unknown as {postHost():Promise<void>;editorSessions:{desktop():Promise<void>}};
  let release!:()=>void;
  const first=new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  instance.editorSessions.desktop=async()=>{if(++calls===1)await first;};
  h.vscode.workspace.workspaceFolders=[{name:'Previous',uri:h.uri('/work/previous')}];
  const pending=instance.postHost();
  await h.wait(()=>calls===1);
  h.vscode.workspace.workspaceFolders=[{name:'Current',uri:h.uri('/work/current')}];
  await instance.postHost();
  release();await pending;
  assert.deepEqual(h.posts.filter(p=>p.type==='host-context').map(p=>p.activeFolder),['/work/current']);
});
test('editor folder proposal observes the real host and ignores forged webview paths',async t=>{
  const h=await host(t);
  const directory=await mkdtemp(path.join(os.tmpdir(),'yed1z-editor-binding-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  h.vscode.workspace.workspaceFolders=[{name:'Actual',uri:h.uri(directory)}];
  const response=await h.send({type:'editorFolder',id:'folder',path:'/etc',machineIdentity:'fake'});
  assert.equal(response.ok,true);
  const machine=(await readFile('/etc/machine-id','utf8')).trim().toLowerCase();
  assert.deepEqual(response.data,{path:await realpath(directory),machineIdentity:'machine-sha256:'+createHash('sha256').update('yed1z-machine-v1\0'+machine).digest('hex')});
  assert.doesNotMatch(JSON.stringify(h.posts),/"path":"\/etc"|"fake"/);
  h.vscode.workspace.isTrusted=false;
  assert.equal((await h.send({type:'editorFolder',id:'untrusted'})).ok,false);
  h.vscode.workspace.isTrusted=true;h.vscode.workspace.workspaceFolders=[{name:'Virtual',uri:{...h.uri('/virtual'),scheme:'github'}}];
  assert.equal((await h.send({type:'editorFolder',id:'virtual'})).ok,false);
});
test('Remote SSH chat creation and folder changes replace client claims with the current folder proof',async t=>{
  const h = await host(t);
  const folder = await mkdtemp(path.join(os.tmpdir(),'yed1z-remote-chat-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const root = await realpath(folder);
  const received: unknown[] = [];
  h.connect(await server(t,async(req,res)=>{
    let raw = '';
    for await (const chunk of req) raw += chunk;
    received.push(JSON.parse(raw).editor);
    res.end('{}');
  }));
  h.vscode.env.remoteName = 'ssh-remote';
  h.vscode.workspace.workspaceFolders = [{name:'Work',uri:{...h.uri(root),scheme:'vscode-remote',authority:'ssh-remote+runner'}}];
  const create = {type:'api',method:'POST',path:'/api/workbench/servers/configured%3Ahost/conversations',body:{serverPath:root,editor:{path:'/other'}}};
  const patch = {type:'api',method:'PATCH',path:'/api/conversations/thread/workspace-scope',body:{serverId:'registered',path:root,editor:null}};
  assert.equal((await h.send({...create,id:'new-chat'})).ok,true);
  assert.equal((await h.send({...patch,id:'change-folder'})).ok,true);
  h.vscode.workspace.workspaceFolders = [{name:'Changed',uri:h.uri(os.tmpdir())}];
  assert.equal((await h.send({...create,id:'stale-chat'})).ok,false);
  assert.equal((await h.send({...patch,id:'stale-change'})).ok,false);
  const proof = {path:root,machineIdentity:await machineFingerprint(),directoryIdentity:directoryIdentity(await stat(root))};
  assert.deepEqual(received,[proof,proof]);
});
test('new workspace uses the current host and only a verified Remote SSH binding', async t => {
  const h = await host(t);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yed1z-editor-choice-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = await realpath(directory);
  const endpoint = await server(t, async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (req.url === '/api/workbench/editor') {
      assert.equal(body.discover, true);
      assert.equal(body.editor.path, root);
      assert.match(body.editor.machineIdentity, /^machine-sha256:[a-f0-9]{64}$/);
      res.end(JSON.stringify({binding:{serverId:'registered',targetId:'runner',path:root,relativePath:'project'}}));
    } else {
      assert.equal(req.url, '/api/projects/project/workspace/preview');
      assert.equal(body.path, root);
      assert.equal(body.serverId, 'registered');
      res.end('{"id":"preview"}');
    }
  });
  h.connect(endpoint);
  const local = h.uri(root);
  const remote = { ...local, scheme: 'vscode-remote', authority: 'ssh-remote+runner' };
  h.vscode.workspace.workspaceFolders = [{name:'Actual',uri:local}];
  const choose = (id: string, expectedCurrent?: string) => h.send({type:'chooseEditorProjectFolder',id,expectedCurrent});
  const laptop = await choose('choose-local', root);
  assert.equal(laptop.ok, true);
  assert.deepEqual(Object.keys(laptop.data as object).sort(), ['id','path']);
  assert.equal((await choose('choose-stale', '/other/path')).ok, false);

  h.vscode.env.remoteName = 'ssh-remote';
  h.vscode.workspace.workspaceFolders = [{name:'Actual',uri:remote}];
  const registered = await choose('choose-remote', root);
  assert.equal(registered.ok, true);
  const selected = registered.data as { id: string; binding: { targetId: string } };
  assert.equal(selected.binding.targetId, 'runner');
  const preview = await h.send({type:'api',id:'bound-preview',method:'POST',path:'/api/projects/project/workspace/preview',body:{editorFolderChoice:selected.id,serverId:'wrong-server',path:'/wrong-path'}});
  assert.equal(preview.ok, true);
  Object.assign(h.vscode.window, {showOpenDialog:async()=>[local]});
  assert.equal((await choose('reject-local-uri-in-remote')).ok, false);
});
test('Extensions uses a fixed native command and cannot accept a webview command override',async t=>{
  const h=await host(t);h.receive({type:'openExtensions',command:'workbench.action.terminal.new'});
  await h.wait(()=>h.commands.length>0);assert.deepEqual(h.commands,['workbench.view.extensions']);
});
test('Claude subscription opens the official terminal or Remote Control on the editor folder after personal confirmation', async t => {
  const h = await host(t);
  const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-claude-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = await realpath(root);
  const command = path.join(directory, 'claude');
  await writeFile(command, `#!/bin/sh
[ "$*" = "auth status --json" ] || exit 1
[ -z "\${ANTHROPIC_API_KEY+x}" ] || exit 2
printf '{"loggedIn":true,"authMethod":"%s","apiProvider":"firstParty","email":"private@example.test"}' "$YED1Z_TEST_CLAUDE_AUTH"
`, { mode: 0o700 });
  const old = { PATH: process.env.PATH, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, YED1Z_TEST_CLAUDE_AUTH: process.env.YED1Z_TEST_CLAUDE_AUTH };
  t.after(() => {
    for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  });
  process.env.PATH = directory + path.delimiter + (old.PATH ?? '');
  process.env.ANTHROPIC_API_KEY = 'billing-override';
  process.env.YED1Z_TEST_CLAUDE_AUTH = 'claude.ai';
  const folder = { name: 'Actual', uri: { ...h.uri(directory), scheme: 'vscode-remote' } };
  h.vscode.workspace.workspaceFolders = [folder];
  const terminals: Array<{ shellPath: string; shellArgs: string[]; cwd: typeof folder.uri; strictEnv: boolean; env: NodeJS.ProcessEnv }> = [];
  let accept = true, shown = 0, confirmation = '';
  Object.assign(h.vscode.window, {
    showInformationMessage: (_text: string, detail: { detail: string }, label: string) => {
      assert.ok(detail.detail.includes(directory));
      confirmation = detail.detail;
      return accept ? label : undefined;
    },
    createTerminal: (options: typeof terminals[number]) => {
      terminals.push(options);
      return { show: () => { shown++; } };
    },
  });
  const open = (id: string, model = 'sonnet', remoteControl?: unknown) => h.send({
    type: 'openClaudeSubscription', id, model, remoteControl, command: '/bin/false', path: '/etc',
  });
  const status = (id: string) => h.send({ type: 'claudeHostStatus', id, command: '/bin/false', path: '/etc' });
  assert.equal((await status('claude-subscription-observed')).data, 'signed-in');
  assert.equal(shown, 0);
  assert.equal((await open('claude-personal')).data, true);
  assert.equal(shown, 1);
  assert.equal(terminals[0]?.shellPath, process.execPath);
  assert.equal(terminals[0]?.shellArgs[3], command);
  assert.equal(terminals[0]?.shellArgs[4], 'claude-sonnet-5-5');
  assert.equal(terminals[0]?.cwd, folder.uri);
  assert.equal(terminals[0]?.strictEnv, true);
  assert.equal(terminals[0]?.env.ANTHROPIC_API_KEY, undefined);
  assert.deepEqual(JSON.parse(terminals[0]!.shellArgs[5]!).args, []);
  assert.equal((await open('claude-remote-control', 'opus', true)).data, true);
  assert.equal(shown, 2);
  assert.match(confirmation, /claude\.ai/u);
  assert.equal(terminals[1]?.shellArgs[4], 'claude-opus-5-5');
  assert.deepEqual(JSON.parse(terminals[1]!.shellArgs[5]!).args, ['--remote-control']);
  assert.equal(terminals[1]?.cwd, folder.uri);
  assert.doesNotMatch(JSON.stringify(h.posts), /private@example|billing-override/);
  assert.equal((await open('claude-invalid-remote-control', 'sonnet', ['--mcp-config', '/etc'])).ok, false);
  assert.equal((await open('claude-invalid-model', 'sonnet; untrusted')).ok, false);
  process.env.YED1Z_TEST_CLAUDE_AUTH = 'api_key';
  assert.equal((await status('claude-console-observed')).data, 'sign-in-required');
  assert.equal((await open('claude-api')).ok, false);
  process.env.YED1Z_TEST_CLAUDE_AUTH = 'claude.ai';
  accept = false;
  assert.equal((await open('claude-cancel', 'sonnet', true)).data, false);
  accept = true;
  h.vscode.workspace.isTrusted = false;
  assert.equal((await status('claude-untrusted-observed')).data, 'workspace-untrusted');
  assert.equal((await open('claude-untrusted')).ok, false);
  assert.equal(terminals.length, 2);
  assert.equal(h.secrets.size, 0);
});
test('Codex opens a personal terminal using the editor host and rejects API login and injected arguments', async t => {
  const h = await host(t);
  const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-codex-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const executable = path.join(root, 'codex');
  await writeFile(executable, `#!/bin/sh
[ -z "\${OPENAI_API_KEY+x}" ] || exit 2
[ -z "\${CODEX_API_KEY+x}" ] || exit 2
[ "$5 $6" = "login status" ] || exit 3
printf 'Logged in using %s\\n' "$YED1Z_TEST_CODEX_AUTH" >&2
`, { mode: 0o700 });
  const old = { PATH: process.env.PATH, OPENAI_API_KEY: process.env.OPENAI_API_KEY, YED1Z_TEST_CODEX_AUTH: process.env.YED1Z_TEST_CODEX_AUTH };
  t.after(() => {
    for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  });
  process.env.PATH = root + path.delimiter + (old.PATH ?? '');
  process.env.OPENAI_API_KEY = 'not-a-real-api-key';
  process.env.YED1Z_TEST_CODEX_AUTH = 'ChatGPT';
  const terminals: Array<{ shellArgs: string[]; cwd: string; env: NodeJS.ProcessEnv }> = [];
  Object.assign(h.vscode.window, {
    showInformationMessage: (_text: string, _detail: unknown, label: string) => label,
    createTerminal: (options: typeof terminals[number]) => { terminals.push(options); return { show: () => {} }; },
  });
  const open = (id: string, model = 'gpt-6.2-astra') => h.send({ type: 'openCodexSubscription', id, model, command: '/bin/false', path: '/etc' });
  assert.equal((await open('codex-personal')).data, true);
  assert.equal(terminals[0]?.cwd, await realpath(os.homedir()));
  assert.equal(terminals[0]?.shellArgs[3], executable);
  assert.equal(terminals[0]?.shellArgs[4], 'gpt-6.2-astra');
  assert.equal(terminals[0]?.env.OPENAI_API_KEY, undefined);
  assert.equal((await open('codex-invalid-model', 'gpt-6.2-astra; bad')).ok, false);
  assert.equal((await h.send({ type: 'openCodexSubscription', id: 'codex-invalid-remote-control', remoteControl: true })).ok, false);
  process.env.YED1Z_TEST_CODEX_AUTH = 'an API key';
  assert.equal((await open('codex-api-key')).ok, false);
  assert.equal(terminals.length, 1);
  assert.doesNotMatch(JSON.stringify(h.posts), /not-a-real-api-key/);
});
test('opening a project folder keeps the remote authority and uses only the attested path', async t => {
  const h = await host(t);
  const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-editor-handoff-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const project = path.join(await realpath(root), 'project');
  await mkdir(project);
  const authority = 'ssh-remote+team';
  const remoteUri = (directory: string) => ({
    ...h.uri(directory), scheme:'vscode-remote', authority,
    with: ({path}: {path:string}) => ({...h.uri(path), scheme:'vscode-remote', authority}),
  });
  h.vscode.workspace.workspaceFolders = [{name:'Root',uri:remoteUri(root)}];
  h.vscode.env.remoteName = 'ssh-remote';
  const proposed: unknown[] = [];
  let allowed = true;
  const endpoint = await server(t, (req, res) => {
    assert.equal(req.url, '/api/projects/project/workspace/editor');
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      proposed.push(JSON.parse(raw));
      res.statusCode = allowed ? 200 : 409;
      res.end(JSON.stringify(allowed ? {path:project} : {error:'Server del progetto diverso.'}));
    });
  });
  h.connect(endpoint);
  const start = () => h.send({type:'openProjectFolder',id:'open-'+proposed.length,projectId:'project',path:'/etc',authority:'other',machineIdentity:'fake'});
  const opened = await start();
  assert.equal(opened.data, 'requested');
  assert.deepEqual(proposed, [{machineIdentity:'machine-sha256:'+createHash('sha256').update('yed1z-machine-v1\0'+(await readFile('/etc/machine-id','utf8')).trim().toLowerCase()).digest('hex')}]);
  assert.equal(h.commandCalls[0]?.command, 'vscode.openFolder');
  assert.equal((h.commandCalls[0]?.args[0] as {path:string}).path, project);
  assert.equal((h.commandCalls[0]?.args[0] as {authority:string}).authority, authority);
  assert.deepEqual(h.commandCalls[0]?.args[1], {forceReuseWindow:true});
  allowed = false;
  assert.equal((await start()).ok, false);
  assert.equal(h.commandCalls.length, 1);
});
test('the native folder picker reports cancellation and the already-open folder', async t => {
  const h = await host(t);
  const folder = h.uri('/current');
  h.vscode.workspace.workspaceFolders = [{name:'Current',uri:folder}];
  let picked: typeof folder | undefined;
  Object.assign(h.vscode.window,{showOpenDialog:async()=>picked ? [picked] : undefined});
  assert.equal((await h.send({type:'chooseEditorFolder',id:'cancel'})).data, 'cancelled');
  picked = h.uri('/current/');
  assert.equal((await h.send({type:'chooseEditorFolder',id:'same'})).data, 'unchanged');
  assert.equal(h.commandCalls.length, 0);
});
test('the editor forwards folder creation for an encoded configured server through its authenticated gateway',async t=>{
  const h=await host(t);
  const route='/api/workbench/servers/configured%3Afixture/folders';
  h.connect(await server(t,(req,res)=>{
    assert.equal(req.method,'POST');
    assert.equal(req.url,route);
    assert.equal(req.headers.authorization,'Bearer host-private-key');
    res.end('{"path":"/workspace/new-folder"}');
  }));
  const reply=await h.send({type:'api',id:'mkdir',method:'POST',path:route,body:{name:'new-folder',parent:'/workspace'}});
  assert.equal(reply.ok,true);
  assert.deepEqual(reply.data,{path:'/workspace/new-folder'});
});
test('local project folders use the native selection and stay scoped to the gateway user and project', async t => {
  const h = await host(t);
  const parent = await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-editor-local-')));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const endpoint = await server(t,(req,res)=>{
    assert.equal(req.method,'GET');
    assert.match(req.url ?? '',/^\/api\/projects\/(?:a|b)\/local-editor$/);
    res.end(JSON.stringify({userId:req.headers.authorization==='Bearer second-key'?'second':'first',canChoose:true}));
  });
  Object.assign(h.vscode.env,{uiKind:1});
  Object.assign(h.vscode.window,{showOpenDialog:async()=>[h.uri(parent)]});
  h.vscode.workspace.workspaceFolders = [{name:'Current',uri:h.uri(parent)}];
  const additions: unknown[]=[];
  Object.assign(h.vscode.workspace,{updateWorkspaceFolders:(...args:unknown[])=>{additions.push(args);return true;}});
  h.connect(endpoint);
  h.inputs.push('Mio progetto');
  const local=(action:string,id:string,projectId='a')=>h.send({type:'localProjectFolder',action,id,projectId,path:'/tmp/not-selected',name:'not-selected'});
  const created=await local('create','create');
  const folder=path.join(parent,'Mio progetto');
  assert.equal(created.data,folder);
  assert.ok((await stat(folder)).isDirectory());
  assert.equal((await local('get','read')).data,folder);
  assert.equal((await local('get','other-project','b')).data,undefined);
  await local('open','open');
  assert.equal(additions.length,1);
  assert.equal(h.commandCalls.at(-1)?.command,'workbench.view.explorer');
  h.connect(endpoint,'second-key');
  assert.equal((await local('get','other-user')).data,undefined);
  h.inputs.push('../escape');
  assert.equal((await local('create','bad-folder')).ok,false);
  h.vscode.env.remoteName='ssh-remote';
  assert.equal((await local('choose','remote')).ok,false);
});
test('native IDE handoffs open only installed fixed views in the current editor with no project paths or command arguments',async t=>{
  const h=await host(t);let gatewayCalls=0;
  h.connect(await server(t,(_req,res)=>{gatewayCalls++;res.end('{}');}));
  h.vscode.env.remoteName='ssh-remote';h.vscode.workspace.workspaceFolders=[{name:'Editor folder',uri:h.uri('/actual/editor')}];
  const capabilities=await h.send({type:'ideSurfaces',id:'surfaces'});
  assert.deepEqual(capabilities.data,[{surface:'explorer',available:true},{surface:'sourceControl',available:true},{surface:'remoteExplorer',available:true}]);
  for(const surface of ['explorer','sourceControl','remoteExplorer']){
    const result=await h.send({type:'openIdeSurface',id:surface,surface,command:'vscode.openFolder',args:['vscode-remote://ssh-remote+other-server/etc'],path:'/other/project',targetId:'other-server'});
    assert.equal(result.ok,true);
  }
  assert.deepEqual(h.commandCalls,[{command:'workbench.view.explorer',args:[]},{command:'workbench.view.scm',args:[]},{command:'workbench.view.remote',args:[]}]);
  assert.deepEqual(h.vscode.workspace.workspaceFolders.map(folder=>folder.uri.fsPath),['/actual/editor']);
  assert.equal(gatewayCalls,0);assert.equal(h.writes.length,0);assert.equal(h.external.length,0);
  for(const surface of ['workbench.action.terminal.new','vscode.openFolder','__proto__','constructor','toString']){
    const result=await h.send({type:'openIdeSurface',id:'rejected-'+surface,surface});
    assert.equal(result.ok,false);assert.equal((result.data as {code:string}).code,'invalid_editor_surface');
  }
  assert.equal(h.commands.length,3);
});
test('native Remote Explorer availability is observed again at invocation and missing or failed commands never fall back to another host',async t=>{
  const h=await host(t);
  h.availableCommands.delete('workbench.view.remote');
  const capabilities=await h.send({type:'ideSurfaces',id:'missing-surfaces'});
  assert.deepEqual(capabilities.data,[{surface:'explorer',available:true},{surface:'sourceControl',available:true},{surface:'remoteExplorer',available:false,reason:'command-unavailable'}]);
  const missing=await h.send({type:'openIdeSurface',id:'missing-remote',surface:'remoteExplorer'});
  assert.equal(missing.ok,false);assert.equal((missing.data as {code:string}).code,'editor_surface_unavailable');
  assert.deepEqual(h.commands,[]);assert.deepEqual(h.external,[]);
  h.availableCommands.add('workbench.view.remote');
  assert.equal((await h.send({type:'openIdeSurface',id:'installed-remote',surface:'remoteExplorer'})).ok,true);
  h.availableCommands.delete('workbench.view.remote');
  assert.equal((await h.send({type:'openIdeSurface',id:'removed-remote',surface:'remoteExplorer'})).ok,false);
  h.vscode.commands.executeCommand=async()=>{throw new Error('private-extension-stack-with-secret');};
  assert.equal((await h.send({type:'openIdeSurface',id:'failed-scm',surface:'sourceControl'})).ok,false);
  h.vscode.commands.getCommands=async()=>{throw new Error('private-extension-stack-with-secret');};
  const failed=await h.send({type:'ideSurfaces',id:'unavailable-registry'});
  assert.equal(failed.ok,false);assert.equal((failed.data as {code:string}).code,'editor_unavailable');
  assert.doesNotMatch(JSON.stringify(h.posts),/private-extension-stack/);assert.deepEqual(h.commands,['workbench.view.remote']);
});
test('native portal handoff preserves project context using only the configured origin without credentials, arbitrary views or URLs',async t=>{
  const h=await host(t);h.connect('https://gateway.example','private-gateway-key');
  for(const view of ['workspace','servers','control']){
    const result=await h.send({type:'openControlRoom',id:'portal-'+view,context:{view,projectId:'project-1'},url:'https://evil.example',token:'injected-token'});
    assert.equal(result.ok,true);
  }
  assert.deepEqual(h.external,['https://gateway.example/control#view=workspace&project=project-1','https://gateway.example/control#view=servers&project=project-1','https://gateway.example/control#view=control&project=project-1']);
  const invalid=[{view:'terminal'},{view:'workspace',projectId:'x&view=terminal'},{view:'workspace',projectId:'/etc'},{view:'workspace',projectId:'x'.repeat(201)},{view:'workspace',url:'https://evil.example'},{view:'workspace',token:'injected-token'},null,[],{view:{}}];
  for(const [index,context] of invalid.entries()){
    const result=await h.send({type:'openControlRoom',id:'bad-link-'+index,context});
    assert.equal(result.ok,false);assert.equal((result.data as {code:string}).code,'invalid_portal_link');
  }
  assert.equal(h.external.length,3);assert.equal(h.commands.length,0);
  h.connect('https://second-gateway.example');
  assert.equal((await h.send({type:'openControlRoom',id:'new-origin',context:{view:'servers'}})).ok,true);
  assert.equal(h.external.at(-1),'https://second-gateway.example/control#view=servers');
  h.vscode.env.openExternal=async()=>false;
  const rejected=await h.send({type:'openControlRoom',id:'no-browser',context:{view:'control'}});
  assert.equal(rejected.ok,false);assert.equal((rejected.data as {code:string}).code,'portal_unavailable');
  assert.doesNotMatch(JSON.stringify([h.posts,h.external]),/private-gateway-key|injected-token|evil\.example/);
});
test('SSH import reads only the chosen config and rejects private keys before returning to the webview',async t=>{
  const h=await host(t);
  let choices=0;
  Object.assign(h.vscode.window,{showOpenDialog:async()=>{choices++;return [h.uri('/chosen/config')];}});
  h.vscode.workspace.fs.readFile=async()=>Buffer.from('Host node-a\n HostName 192.0.2.20\n IdentityFile ~/.ssh/private-key\n');
  const value=await h.send({type:'importSshConfig',id:'ssh-config',path:'/etc/passwd'});
  assert.equal(value.ok,true);assert.match(String(value.data),/^Host node-a/);assert.equal(choices,1);
  assert.doesNotMatch(String(value.data),/~\/.ssh\/private-key/);
  h.vscode.workspace.fs.readFile=async()=>Buffer.from('Host node-b\n HostName example.invalid\n ProxyCommand sshpass -p fixture-secret ssh host\n SetEnv TOKEN=fixture-secret\n');
  const sanitized=await h.send({type:'importSshConfig',id:'ssh-command'});
  assert.equal(sanitized.ok,true);assert.match(String(sanitized.data),/OMITTED_BY_YED1Z/);assert.doesNotMatch(JSON.stringify(h.posts),/fixture-secret|sshpass/);
  h.vscode.workspace.fs.readFile=async()=>Buffer.from('-----BEGIN OPENSSH PRIVATE KEY-----\nsecret\n-----END OPENSSH PRIVATE KEY-----');
  assert.equal((await h.send({type:'importSshConfig',id:'private-key'})).ok,false);
  assert.doesNotMatch(JSON.stringify(h.posts),/BEGIN OPENSSH|secret/);
  h.vscode.workspace.isTrusted=false;
  assert.equal((await h.send({type:'importSshConfig',id:'untrusted-config'})).ok,false);assert.equal(choices,3);
});
test('a late response after logout cannot answer or drop a reused request ID in the next session',async t=>{
  const h=await host(t);
  const replies:((value:Response)=>void)[]=[];
  t.mock.method(globalThis,'fetch',()=>new Promise<Response>(resolve=>replies.push(resolve)));
  const request={type:'api',method:'GET',path:'/api/bootstrap',id:'ui-1'};
  h.connect('https://fixture.example','first');
  h.receive(request);await h.wait(()=>replies.length===1);
  await h.send({type:'api',method:'POST',path:'/api/logout',id:'logout'});
  h.connect('https://fixture.example','second');
  h.receive(request);await h.wait(()=>replies.length===2);
  replies[0](Response.json({projects:[],label:'old'}));
  await new Promise<void>(resolve=>setImmediate(resolve));
  replies[1](Response.json({projects:[],label:'current'}));
  await h.wait(()=>h.posts.some(post=>post.id===request.id));
  assert.deepEqual(h.posts.filter(post=>post.id===request.id).map(post=>post.data),[{projects:[],label:'current'}]);
});
test('host proxy never confirms or replays a mutation after truncated JSON or a missing body',async t=>{
  const h=await host(t);
  let calls=0;
  h.connect(await server(t,(_req,res)=>{
    if(++calls===2)res.statusCode=204;
    res.end('{"id":"run_');
  }));
  for(const id of ['truncated','empty']){
    const result=await h.send({type:'api',method:'POST',path:'/api/conversations/chat/messages',id,body:{text:'hello'}});
    assert.equal(result.ok,false);
    assert.equal((result.data as {code:string}).code,'invalid_response');
  }
  assert.equal(calls,2);
});
test('host stream ignores replayed events, keeps live deltas and drops an unterminated frame on disconnect',async t=>{
  const h=await host(t);
  h.connect(await server(t,(req,res)=>{
    assert.equal(req.url,'/api/events?after=7');
    res.setHeader('content-type','text/event-stream');
    for (const id of [7,8,8,0,0])res.write('data: '+JSON.stringify({id,type:'message.delta'})+'\n\n');
    res.end('data: {"id":9,"type":"run.updated"}\n');
  }));
  h.receive({type:'subscribe',after:7});
  await h.wait(()=>h.posts.some(post=>post.type==='connection' && post.connected===false));
  h.receive({type:'unsubscribe'});
  assert.deepEqual(h.posts.filter(p=>p.type==='event').map(p=>(p.event as {id:number}).id),[8,0,0]);
});
test('host stream reconnects after lost heartbeats with the last complete cursor',async t=>{
  const h=await host(t);h.connect('https://fixture.example');
  const urls:string[]=[];
  let stream!:ReadableStreamDefaultController<Uint8Array>;
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    urls.push(url);
    return new Response(new ReadableStream({start(controller){stream=controller;}}),
      {headers:{'Content-Type':'text/event-stream'}});
  });
  t.mock.timers.enable({apis:['setTimeout']});
  const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
  try{
    h.receive({type:'subscribe'});
    await flush();
    t.mock.timers.tick(15_000);
    stream.enqueue(new TextEncoder().encode('data: {"id":5,"type":"run.updated"}\n\ndata: {"id":6'));
    await flush();
    t.mock.timers.tick(20_000);
    await flush();
    assert.equal(h.posts.some(post=>post.type==='connection' && post.connected===false),false);
    t.mock.timers.tick(35_000);
    await flush();
    assert.equal(h.posts.some(post=>post.type==='connection' && post.connected===false),true);
    t.mock.timers.tick(3_000);
    await flush();
    assert.deepEqual(urls,['https://fixture.example/api/events?after=0','https://fixture.example/api/events?after=5']);
  }finally{h.receive({type:'unsubscribe'});t.mock.timers.reset();}
});
test('host proxy authenticates in SecretStorage and returns API shape without the token',async t=>{
  const h=await host(t);let auth='';const endpoint=await server(t,(req,res)=>{auth=req.headers.authorization??'';res.setHeader('Content-Type','application/json');res.end('{"projects":[]}');});h.connect(endpoint);
  const result=await h.send({type:'api',id:'boot',method:'GET',path:'/api/bootstrap'});assert.equal(auth,'Bearer host-private-key');assert.equal(result.type,'api.result');assert.equal(result.ok,true);assert.deepEqual(result.data,{projects:[]});assert.doesNotMatch(JSON.stringify(h.posts),/host-private-key/);
});
test('untrusted workspace blocks project mutations and permits history reads and personal appearance',async t=>{
  const h=await host(t);let calls=0;const endpoint=await server(t,(_req,res)=>{calls++;res.end('{}');});h.connect(endpoint);h.vscode.workspace.isTrusted=false;
  const denied=await h.send({type:'api',id:'mutate',method:'POST',path:'/api/conversations',body:{projectId:'p'}});assert.equal(denied.ok,false);assert.equal(calls,0);
  const read=await h.send({type:'api',id:'read',method:'GET',path:'/api/bootstrap'});assert.equal(read.ok,true);assert.equal(calls,1);
  const preference=await h.send({type:'api',id:'preference',method:'PATCH',path:'/api/me/appearance',body:{theme:'light'}});assert.equal(preference.ok,true);assert.equal(calls,2);
  const unsafe=await h.send({type:'api',id:'post-profile',method:'POST',path:'/api/me/appearance',body:{theme:'light'}});assert.equal(unsafe.ok,false);assert.equal(calls,2);
});
test('native account secret prompt sends key only to the configured server',async t=>{
  const h=await host(t);let body:Record<string,unknown>={};const endpoint=await server(t,(req,res)=>{let data='';req.on('data',chunk=>{data+=chunk;});req.on('end',()=>{body=JSON.parse(data);res.end('{"id":"account","hasSecret":true}');});});h.connect(endpoint);h.inputs.push('provider-private-key');
  const result=await h.send({type:'api',id:'account',method:'POST',path:'/api/accounts',body:{providerId:'provider',label:'main',requestSecret:true}});assert.equal(result.ok,true);assert.equal(body.secret,'provider-private-key');assert.equal('requestSecret'in body,false);assert.doesNotMatch(JSON.stringify(h.posts),/provider-private-key/);
});
test('one-step connection secret prompt stays in the extension host and reaches only the configured gateway body',async t=>{
  const h=await host(t);let body:Record<string,unknown>={},auth='';const endpoint=await server(t,(req,res)=>{assert.equal(req.url,'/api/connections');auth=req.headers.authorization??'';let data='';req.on('data',chunk=>{data+=chunk;});req.on('end',()=>{body=JSON.parse(data);res.setHeader('Content-Type','application/json');res.end('{"status":"ready","account":{"id":"account","hasSecret":true},"models":[]}');});});h.connect(endpoint);h.inputs.push('connection-private-key');
  const result=await h.send({type:'api',id:'connection',method:'POST',path:'/api/connections',body:{preset:'gemrouter',baseUrl:'https://router.example/v1',requestId:'native-connect',requestSecret:true}});assert.equal(result.ok,true);assert.equal(auth,'Bearer host-private-key');assert.equal(body.secret,'connection-private-key');assert.equal(body.requestId,'native-connect');assert.equal('requestSecret'in body,false);assert.doesNotMatch(JSON.stringify(h.posts),/connection-private-key|host-private-key/);assert.doesNotMatch(h.webview.html,/connection-private-key|host-private-key/);
});

test('Git credentials are prompted only in the trusted extension host, with explicit removal and no webview token',async t=>{
  const h=await host(t),calls:Array<{path:string;body:Record<string,unknown>}>=[];
  const endpoint=await server(t,(req,res)=>{let data='';req.on('data',chunk=>{data+=chunk;});req.on('end',()=>{calls.push({path:req.url!,body:JSON.parse(data)});res.end('{"id":"git-one","hasCredential":true}');});});
  h.connect(endpoint);h.inputs.push('host-git-private-token');
  const created=await h.send({type:'api',id:'git-create',method:'POST',path:'/api/git-profiles',body:{label:'Work',username:'renata',origin:'https://git.example',requestSecret:true}});
  assert.equal(created.ok,true);assert.equal(calls[0]!.body.token,'host-git-private-token');assert.equal('requestSecret' in calls[0]!.body,false);
  assert.doesNotMatch(JSON.stringify(h.posts),/host-git-private-token/);
  assert.equal((await h.send({type:'api',id:'git-exposed',method:'PATCH',path:'/api/git-profiles/git-one',body:{token:'webview-token'}})).ok,false);
  assert.equal(calls.length,1);
  h.inputs.push(undefined);
  assert.equal((await h.send({type:'api',id:'git-cancelled',method:'PATCH',path:'/api/git-profiles/git-one',body:{requestSecret:true}})).ok,false);assert.equal(calls.length,1);
  assert.equal((await h.send({type:'api',id:'git-remove',method:'PATCH',path:'/api/git-profiles/git-one',body:{token:''}})).ok,true);
  assert.deepEqual(calls.at(-1)!.body,{token:''});
  h.vscode.workspace.isTrusted=false;h.inputs.push('must-not-be-read');
  assert.equal((await h.send({type:'api',id:'git-untrusted',method:'POST',path:'/api/git-profiles',body:{requestSecret:true}})).ok,false);
  assert.equal(h.inputs[0],'must-not-be-read');assert.equal(calls.length,2);
});
test('Remote SSH starts on the shared portal using only its saved key, without an address prompt', async t => {
  const h = await host(t);
  h.vscode.env.remoteName = 'ssh-remote';
  h.connect('https://portal.example.invalid','known-portal-key');
  h.state.delete('yed1z.endpoint'); // A new remote host can have no saved gateway choice.
  const calls: string[] = [];
  t.mock.method(globalThis,'fetch',async (url:string, init: RequestInit) => {
    calls.push(url);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer known-portal-key');
    return Response.json({user:{id:'fixture'},projects:[]});
  });
  const result = await h.send({type:'api',id:'portal-bootstrap',method:'GET',path:'/api/bootstrap'});
  assert.equal(result.ok,true);
  assert.deepEqual(calls,['https://portal.example.invalid/api/bootstrap']);
  assert.doesNotMatch(JSON.stringify(h.posts),/known-portal-key/);
});

test('Remote SSH can recover a failed loopback gateway with one protected portal prompt',async t=>{
  const h=await host(t);
  h.vscode.env.remoteName='ssh-remote';
  const loopback='http://127.0.0.1:8081';
  h.connect(loopback,'unrelated-key');
  h.state.set('yed1z.endpoints',[loopback]);
  const sent: string[] = [];
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    if (url === loopback+'/api/bootstrap') throw new TypeError('fetch failed');
    assert.equal(url,'https://portal.example.invalid/api/auth/verify');
    assert.equal(init.redirect,'error');
    assert.equal(init.method,'POST');
    sent.push(new Headers(init.headers).get('authorization')!);
    return Response.json({ok:true,user:{id:'operator'}});
  });
  const result = await h.send({type:'api',id:'broken',method:'GET',path:'/api/bootstrap'});
  assert.equal(result.status,502);
  assert.match(JSON.stringify(result.data),/macchina remota/);
  assert.doesNotMatch(JSON.stringify(result.data),/fetch failed/);
  const prompt = t.mock.method(h.vscode.window,'showInputBox',async (options:{prompt:string;password:boolean})=>{
    assert.equal(options.password,true);
    assert.match(options.prompt,/https:\/\/portal\.example\.invalid/);
    return '  correct-portal-key  ';
  });
  h.receive({type:'configure',portal:true,endpoint:'https://ignored.invalid'});
  await h.wait(()=>h.posts.some(post=>post.type==='configured'));
  assert.equal(prompt.mock.callCount(),1);
  assert.deepEqual(sent,['Bearer correct-portal-key']);
  assert.deepEqual(h.state.get('yed1z.endpoints'),['https://portal.example.invalid',loopback]);
  assert.deepEqual([...h.secrets.values()],['unrelated-key','correct-portal-key']);
  assert.doesNotMatch(JSON.stringify(h.posts),/correct-portal-key|unrelated-key/);
});

test('Portal sign-in reuses a saved portal key and never replaces an existing connection on cancel or guest response',async t=>{
  const h=await host(t);
  const other='https://other.example.test';
  h.connect('https://portal.example.invalid','old-portal-key');
  h.connect(other,'other-key');
  let authorized=false;
  const sent:string[]=[];
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    assert.equal(url,'https://portal.example.invalid/api/auth/verify');
    sent.push(new Headers(init.headers).get('authorization')!);
    return Response.json({ok:true,user:{id:authorized?'member':'guest'}});
  });
  h.inputs.push(undefined,'rejected','unused');
  await h.instance.configure();
  assert.equal(h.state.get('yed1z.endpoint'),other);
  assert.equal(h.errors.length,0);
  await h.instance.configure();
  assert.equal(h.errors.length,1);
  assert.equal(h.state.get('yed1z.endpoint'),other);
  assert.deepEqual([...h.secrets.values()],['old-portal-key','other-key']);
  authorized=true;
  await h.instance.configure();
  assert.equal(h.state.get('yed1z.endpoint'),'https://portal.example.invalid');
  assert.deepEqual(sent,['Bearer old-portal-key','Bearer old-portal-key','Bearer rejected','Bearer old-portal-key']);
  assert.deepEqual(h.inputs,['unused']);
});

test('configure validates the server before changing saved endpoint and key',async t=>{
  const h=await host(t),endpoint=await server(t,(_req,res)=>{res.statusCode=401;res.end('{"error":"unauthorized"}');});h.connect('https://portal.example.invalid','old-key');h.inputs.push(endpoint,'bad-key');await h.instance.configure('custom');assert.equal(h.state.get('yed1z.endpoint'),'https://portal.example.invalid');assert.equal(h.errors.length,1);assert.equal([...h.secrets.values()].includes('bad-key'),false);
});
test('selected editor context is explicit and trust-gated',async t=>{
  const h=await host(t);h.vscode.window.activeTextEditor={selection:{isEmpty:false},document:{getText:()=> 'const answer = 42;',uri:{path:'src/example.ts'}}};h.vscode.workspace.isTrusted=false;await h.instance.addSelection();assert.equal(h.posts.length,0);
  h.vscode.workspace.isTrusted=true;await h.instance.addSelection();assert.deepEqual(h.posts.at(-1),{type:'selection',name:'src/example.ts',content:'const answer = 42;'});assert.ok(h.commands.includes('haloforge.chat.focus'));
  h.receive({type:'attachSelection',requestId:'selection-123'});
  await h.wait(()=>h.posts.length===2);
  assert.deepEqual(h.posts.at(-1),{type:'selection',requestId:'selection-123',name:'src/example.ts',content:'const answer = 42;'});
  h.vscode.window.activeTextEditor.selection.isEmpty=true;
  h.receive({type:'attachSelection',requestId:'selection-124'});
  await h.wait(()=>h.posts.length===3);
  assert.deepEqual(h.posts.at(-1),{type:'selection',requestId:'selection-124',name:'',content:''});
});
test('native export writes only the destination selected in the save dialog',async t=>{
  const h=await host(t);h.receive({type:'saveFile',name:'../../outside.md',content:'# User export'});await h.wait(()=>h.posts.some(p=>p.type==='savedFile'));
  assert.deepEqual(h.writes,[{path:'/chosen/export.md',content:'# User export'}]);assert.deepEqual(h.posts.at(-1),{type:'savedFile',ok:true});
});

test('guided Antigravity code remains in the host and reaches only the chosen login request',async t=>{
  const h=await host(t);let body:Record<string,unknown>={};
  const endpoint=await server(t,(req,res)=>{let raw=''; req.on('data',chunk=>{raw+=chunk;}); req.on('end',()=>{body=JSON.parse(raw);res.end('{"status":"pending"}');});});
  h.connect(endpoint);h.inputs.push('fixture-google-code');
  const response=await h.send({type:'api',id:'login-code',method:'POST',path:'/api/accounts/antigravity-personale/login/respond',body:{operationId:'login-id',requestCode:true}});
  assert.equal(response.ok,true);assert.deepEqual(body,{operationId:'login-id',code:'fixture-google-code'});assert.doesNotMatch(JSON.stringify(h.posts),/fixture-google-code/);
});

test('host scopes account delegate PUT and rejects arbitrary project replacement',async t=>{
  const h=await host(t);let method='',target='',body:Record<string,unknown>={};
  const endpoint=await server(t,(req,res)=>{method=req.method??'';target=req.url??'';let raw='';req.on('data',chunk=>{raw+=chunk;});req.on('end',()=>{body=JSON.parse(raw);res.end('{}');});});
  h.connect(endpoint);
  const permitted=await h.send({type:'api',id:'account-delegates',method:'PUT',path:'/api/accounts/acc-fixture/delegates',body:{userIds:['u2'],shared:false}});
  assert.equal(permitted.ok,true);assert.equal(method,'PUT');assert.equal(target,'/api/accounts/acc-fixture/delegates');assert.deepEqual(body,{userIds:['u2'],shared:false});
  const denied=await h.send({type:'api',id:'wrong-put',method:'PUT',path:'/api/projects/p1',body:{name:'Denied'}});
  assert.equal(denied.ok,false);assert.equal(target,'/api/accounts/acc-fixture/delegates');
});

test('host forwards RC2 draft and checkpoint CAS while untrusted workspaces permit navigation only',async t=>{
  const h=await host(t);const calls:Array<{method:string;path:string;body:unknown}>=[];
  const endpoint=await server(t,(req,res)=>{let raw='';req.on('data',chunk=>{raw+=chunk;});req.on('end',()=>{assert.equal(req.headers.authorization,'Bearer host-private-key');calls.push({method:req.method!,path:req.url!,body:JSON.parse(raw)});res.setHeader('Content-Type','application/json');res.end('{"revision":2}');});});
  h.connect(endpoint);
  const draft={text:'Preserva la RC precedente',attachmentIds:[],routeId:'qwen',expectedRevision:1};
  const saved=await h.send({type:'api',id:'draft',method:'PUT',path:'/api/projects/p1/drafts/new',body:draft});
  assert.equal(saved.ok,true);assert.deepEqual(calls.at(-1),{method:'PUT',path:'/api/projects/p1/drafts/new',body:draft});
  const checkpoint={objective:'Consegna RC2',constraints:['RC1 invariata'],expectedRevision:1};
  const kept=await h.send({type:'api',id:'checkpoint',method:'PUT',path:'/api/conversations/c1/checkpoint',body:checkpoint});
  assert.equal(kept.ok,true);assert.deepEqual(calls.at(-1),{method:'PUT',path:'/api/conversations/c1/checkpoint',body:checkpoint});
  const arbitrary=await h.send({type:'api',id:'wrong-draft-path',method:'PUT',path:'/api/projects/p1/drafts/new/execute',body:{}});assert.equal(arbitrary.ok,false);assert.equal(calls.length,2);
  h.vscode.workspace.isTrusted=false;
  const denied=await h.send({type:'api',id:'untrusted-draft',method:'PUT',path:'/api/projects/p1/drafts/new',body:draft});assert.equal(denied.ok,false);assert.equal(calls.length,2);
  const position=await h.send({type:'api',id:'position',method:'PATCH',path:'/api/me/position',body:{projectId:'p1',view:'journey'}});assert.equal(position.ok,true);assert.equal(calls.length,3);
  assert.doesNotMatch(JSON.stringify(h.posts),/host-private-key/);
});


test('editor opens Control Room, classic hardware and fleet at their distinct gateway addresses',async t=>{
  const h=await host(t);h.connect('https://portal.test');
  h.receive({type:'open-portal'});
  h.receive({type:'openCockpit',path:'/'});
  h.receive({type:'openCockpit'});
  await h.wait(()=>h.external.length===3);
  assert.deepEqual(h.external,['https://portal.test/control','https://portal.test/','https://portal.test/cockpit']);
});

test('VS Code requests extracted attachment text through the authenticated JSON bridge without saving a file', async t => {
  const h = await host(t);
  const path = '/api/artifacts/art_doc/text';
  const preview = { id: 'art_doc', name: 'review.pdf', mime: 'application/pdf', encoding: 'base64',
    textAvailability: 'extracted', representation: 'extracted', content: 'Contenuto leggibile\nCaffè' };
  const observed: string[] = [];
  h.connect(await server(t, (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer host-private-key');
    observed.push(req.method + ' ' + req.url);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(preview));
  }));
  const result = await h.send({ type: 'api', id: 'preview', method: 'GET', path });
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, preview);
  assert.equal((await h.send({ type: 'downloadFile', id: 'save-text', path, name: 'review.pdf' })).ok, false);
  assert.deepEqual(observed, ['GET ' + path]);
  assert.deepEqual(h.writtenBytes, []);
  assert.doesNotMatch(JSON.stringify(h.posts), /host-private-key/);
});

test('native downloads keep opaque file bytes and credentials in the extension host and reject stale bundles', async t => {
  const h = await host(t);
  const pdf = Buffer.from([0x25,0x50,0x44,0x46,0x00,0xc3,0x80,0xff]);
  const observed: string[] = [];
  const endpoint = await server(t, (req, res) => {
    observed.push(req.url!);
    assert.equal(req.headers.authorization, 'Bearer host-private-key');
    if (req.url === '/api/artifacts/art_a/download') {
      res.setHeader('Content-Type','application/pdf'); res.end(pdf);
    } else {
      res.writeHead(409,{'Content-Type':'application/json'}); res.end('{"error":"Consegne cambiate"}');
    }
  });
  h.connect(endpoint);
  const path = '/api/artifacts/art_a/download';
  assert.equal((await h.send({type:'downloadFile',id:'file',path,name:'../../review.pdf'})).ok,true);
  assert.deepEqual(h.writtenBytes,[pdf]);
  assert.equal(h.writes[0]!.path,'/chosen/export.md');
  const archive = '/api/conversations/c1/deliveries/download?revision='+'b'.repeat(64);
  const stale = await h.send({type:'downloadFile',id:'archive',path:archive,name:'archive.zip'});
  assert.equal(stale.status,409); assert.equal(h.writtenBytes.length,1);
  assert.equal((await h.send({type:'downloadFile',id:'forbidden',path:'/api/bootstrap',name:'oops'})).ok,false);
  assert.deepEqual(observed,[path,archive]);
  assert.doesNotMatch(JSON.stringify(h.posts), /host-private-key|%PDF|JVBERg/);
});

test('native image export validates the format and writes the original bytes', async t => {
  const h = await host(t);
  const content = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
  h.receive({type:'saveFile',name:'image.png',mime:'image/png',content});
  await h.wait(() => h.posts.some(p => p.type === 'savedFile' && p.ok));
  assert.deepEqual(h.writtenBytes, [Buffer.from(content, 'base64')]);
  h.receive({type:'saveFile',name:'image.gif',mime:'image/gif',content});
  await h.wait(() => h.posts.some(p => p.type === 'savedFile' && !p.ok));
  assert.equal(h.writtenBytes.length, 1);
});

test('GitHub login uses the granted VS Code identity and never forwards a session token or an untrusted login', async t => {
  const h = await host(t);
  const sent: unknown[] = [];
  h.connect(await server(t,async(req,res)=>{
    let body='';
    for await(const chunk of req) body+=chunk;
    sent.push(JSON.parse(body));
    res.setHeader('content-type','application/json'); res.end('{}');
  }));
  const accounts = [{id:'42',label:'chosen-login'}];
  const options: unknown[] = [];
  Object.assign(h.vscode,{authentication:{
    getAccounts:async()=>accounts,
    getSession:async(provider:string,scopes:string[],opts:{account:typeof accounts[number]})=>{
      options.push({provider,scopes,...opts});
      return {account:opts.account,accessToken:'never-serialize-session'};
    }
  }});
  const connect=(id:string,auto=true,expectedUserId='member01')=>h.send({
    id,type:'api',method:'POST',path:'/api/git-profiles/identity',
    body:{source:'vscode',auto,expectedUserId,login:'forged',token:'forged-token'}
  });
  assert.equal((await connect('auto')).ok,true);
  assert.deepEqual(options,[{provider:'github',scopes:['read:user'],account:accounts[0],silent:true}]);
  assert.deepEqual(sent,[{source:'vscode',auto:true,expectedUserId:'member01',login:'chosen-login'}]);
  assert.deepEqual((await connect('other',true,'member02')).data,{skipped:true});
  accounts.push({id:'55',label:'second-login'});
  assert.deepEqual((await connect('multiple')).data,{skipped:true});
  Object.assign(h.vscode.window,{showQuickPick:async()=>undefined});
  assert.deepEqual((await connect('cancel',false)).data,{skipped:true});
  assert.equal(options.length,1);
  Object.assign(h.vscode.window,{showQuickPick:async(items:unknown[])=>items[1]});
  assert.equal((await connect('choose',false)).ok,true);
  assert.deepEqual(sent[1],{source:'vscode',auto:false,expectedUserId:'member01',login:'second-login'});
  assert.deepEqual(options[1],{provider:'github',scopes:['read:user'],account:accounts[1],createIfNone:true});
  h.vscode.workspace.isTrusted=false;
  assert.equal((await connect('untrusted',false)).ok,false);
  assert.equal(sent.length,2);
  assert.doesNotMatch(JSON.stringify([sent,h.posts,[...h.state]]),/never-serialize-session|forged/);
});

test('media Save uses the chosen file name and verified bytes without overwriting existing files or following links', async t => {
  const h = await host(t);
  const bytes = Buffer.from('local fixture');
  const digest = createHash('sha256').update(bytes).digest('hex');
  const manifest = {job_id:'media_abcdef0123456789abcdef0123456789',status:'succeeded',outputs:[{name:'mesh.glb',bytes:bytes.length,sha256:digest}]};
  const calls:string[] = [];
  const endpoint = await server(t,(req,res) => {
    calls.push(req.url!);
    assert.equal(req.headers.authorization,'Bearer host-private-key');
    if (req.url === '/api/media/media_abcdef0123456789abcdef0123456789/files/mesh.glb') res.end(bytes);
    else if (req.url === '/api/media/media_abcdef0123456789abcdef0123456789') res.end(JSON.stringify(manifest));
    else if (req.url === '/api/media?conversationId=c1' || req.url === '/api/media/media_abcdef0123456789abcdef0123456789/preview/image.png') res.end('{}');
    else { res.writeHead(404); res.end('{}'); }
  });
  h.connect(endpoint);
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-save-')));
  t.after(() => rm(directory,{force:true,recursive:true}));
  h.vscode.workspace.workspaceFolders = [{name:'Game',uri:h.uri(directory)}];
  const output = path.join(directory,'Player.glb');
  let chosen:ReturnType<typeof h.uri> | undefined;
  Object.assign(h.vscode.window,{showSaveDialog:async(options:any)=>{
    assert.equal(options.saveLabel,'Salva');
    assert.equal(path.normalize(options.defaultUri.fsPath),path.join(directory,'mesh.glb'));
    assert.deepEqual(options.filters,{GLB:['glb']});
    return chosen;
  }});
  const save = (id:string) => h.send({type:'saveMedia',id,path:'/api/media/media_abcdef0123456789abcdef0123456789',directory:'/ignored',outputs:['ignored']});
  assert.equal((await h.send({type:'api',method:'GET',id:'catalogue',path:'/api/media?conversationId=c1'})).ok,true);
  assert.equal((await h.send({type:'api',method:'GET',id:'preview',path:'/api/media/media_abcdef0123456789abcdef0123456789/preview/image.png'})).ok,true);
  assert.equal((await h.send({type:'api',method:'GET',id:'bad-preview',path:'/api/media/media_abcdef0123456789abcdef0123456789/preview/../image.png'})).ok,false);
  h.vscode.workspace.isTrusted = false;
  assert.equal((await save('denied')).ok,false);
  h.vscode.workspace.isTrusted = true;
  h.vscode.env.remoteName = 'ssh-remote';
  assert.equal((await save('remote')).ok,false);
  h.vscode.env.remoteName = undefined;
  assert.equal(calls.length,2);
  const cancelled=await save('cancel');
  assert.equal(cancelled.ok,true);
  assert.equal(cancelled.data,undefined);
  chosen=h.uri(path.join(directory,'Player.png'));
  assert.equal((await save('extension')).ok,false);
  chosen={...h.uri(output),scheme:'vscode-remote'};
  assert.equal((await save('remote-uri')).ok,false);
  assert.ok(calls.every(path=>!path.includes('/files/')));
  chosen=h.uri(output);
  manifest.outputs[0]!.sha256 = 'f'.repeat(64);
  assert.equal((await save('corrupt')).ok,false);
  assert.deepEqual(await readdir(directory),[]);
  manifest.outputs[0]!.sha256 = digest;
  const result = await save('save');
  assert.equal(result.ok,true);
  assert.equal(result.data,'Player.glb');
  assert.deepEqual(await readdir(directory),['Player.glb']);
  assert.deepEqual(await readFile(output),bytes);
  assert.doesNotMatch(JSON.stringify(h.posts),/host-private-key|local fixture/);
  await writeFile(output,'original');
  assert.equal((await save('exists')).ok,false);
  assert.equal(await readFile(output,'utf8'),'original');
  if (process.platform !== 'win32') {
    chosen=h.uri(path.join(directory,'link.glb'));
    await symlink(output,chosen.fsPath);
    assert.equal((await save('link')).ok,false);
    assert.equal(await readFile(output,'utf8'),'original');
    await symlink(directory,path.join(directory,'linked'));
    chosen=h.uri(path.join(directory,'linked','new.glb'));
    assert.equal((await save('folder-link')).ok,false);
    await assert.rejects(stat(path.join(directory,'new.glb')),{code:'ENOENT'});
  }
});

test('batch media Save validates every output and leaves the chosen folder unchanged on conflicts or lost trust',async t=>{
  const h=await host(t);
  const bytes=Buffer.from('local fixture');
  const digest=createHash('sha256').update(bytes).digest('hex');
  const outputs=['mesh.glb','texture.png'].map(name=>({name,bytes:bytes.length,sha256:digest}));
  const manifest={job_id:'media_abcdef0123456789abcdef0123456789',status:'succeeded',outputs};
  const source='/api/media/'+manifest.job_id;
  let revoke=false;
  h.connect(await server(t,(req,res)=>{
    if(req.url===source)res.end(JSON.stringify(manifest));
    else if(outputs.some(file=>req.url===source+'/files/'+file.name)){
      if (revoke) h.vscode.workspace.isTrusted=false;
      res.end(bytes);
    }else{res.writeHead(404);res.end('{}');}
  }));
  const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-batch-')));
  t.after(()=>rm(root,{force:true,recursive:true}));
  let picks=0;
  Object.assign(h.vscode.window,{showOpenDialog:async(options:any)=>{
    picks++;
    assert.equal(options.canSelectFolders,true);
    assert.equal(options.canSelectFiles,false);
    return [h.uri(root)];
  }});
  const save=(id:string)=>h.send({type:'saveMedia',id,path:source});
  for(const name of ['../other.png','MESH.glb','aux.png']){
    outputs[1]!.name=name;
    assert.equal((await save('invalid-'+name)).ok,false);
  }
  assert.equal(picks,0);
  outputs[1]!.name='texture.png';
  revoke=true;
  assert.equal((await save('revoked')).ok,false);
  assert.deepEqual(await readdir(root),[]);
  revoke=false;
  h.vscode.workspace.isTrusted=true;
  const second=path.join(root,'texture.png');
  await writeFile(second,'original');
  assert.equal((await save('conflict')).ok,false);
  assert.deepEqual(await readdir(root),['texture.png']);
  assert.equal(await readFile(second,'utf8'),'original');
  await rm(second);
  const result=await save('ok');
  assert.equal(result.ok,true);
  assert.equal(result.data,path.basename(root));
  assert.deepEqual((await readdir(root)).sort(),['mesh.glb','texture.png']);
  for(const file of outputs)assert.deepEqual(await readFile(path.join(root,file.name)),bytes);
});

test('native SSH terminal reuses its verified session and rejects stale, canceled and foreign targets',async t=>{
  const h=await host(t);
  const cwd=await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-terminal-')));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  Object.assign(h.vscode.env,{remoteName:'ssh-remote'});
  const authority='ssh-remote+runner';
  const folder={...h.uri(path.dirname(cwd)),scheme:'vscode-remote',authority,
    with:({path}:{path:string})=>({...h.uri(path),scheme:'vscode-remote',authority})};
  h.vscode.workspace.workspaceFolders=[{name:'Work',uri:folder}];
  const shells:unknown[]=[], shown:number[]=[],terminals:unknown[]=[];
  Object.assign(h.vscode.window,{terminals,createTerminal:(options:unknown)=>{
    const index=shells.push(options);
    const shell={show(){shown.push(index);}};
    terminals.push(shell);
    return shell;
  }});
  const target={userId:'ada',serverId:'configured:local',targetId:'local',path:cwd,directoryIdentity:directoryIdentity(await stat(cwd))};
  const identity=await machineFingerprint();
  let override:Record<string,string>={},serial=0;
  let delay:Promise<void>|undefined;
  const calls:unknown[]=[];
  h.connect(await server(t,async(req,res)=>{
    let body=''; for await(const chunk of req) body+=chunk;
    calls.push([req.method,req.url,JSON.parse(body)]);
    await delay;
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({...target,machineIdentity:identity,...override}));
  }));
  const open=()=>h.send({id:String(++serial),type:'openServerTerminal',target,command:'ignored'});
  for(let i=0;i<2;++i) assert.equal((await open()).ok,true);
  assert.deepEqual(calls,Array(2).fill(['POST','/api/workbench/servers/configured%3Alocal/terminal-context',{path:cwd}]));
  assert.deepEqual(shown,[1,1]);
  assert.equal(shells.length,1);
  const shell=shells[0] as {name:string;cwd:{fsPath:string;authority:string;scheme:string}};
  assert.deepEqual(Object.keys(shell).sort(),['cwd','name']);
  assert.equal(shell.name,'YED1Z · '+path.basename(cwd));
  assert.equal(shell.cwd.fsPath,cwd);
  assert.equal(shell.cwd.scheme,'vscode-remote');
  assert.equal(shell.cwd.authority,authority);
  terminals.length=0;
  assert.equal((await open()).ok,true);
  assert.deepEqual(shown,[1,1,2]);
  for (const [field,other] of Object.entries({userId:'other',serverId:'changed',targetId:'other',path:'/',directoryIdentity:'stale',machineIdentity:'foreign'})){
    override={[field]:other};
    assert.equal((await open()).ok,false,field);
  }
  override={};
  const pending=Promise.withResolvers<void>();
  delay=pending.promise;
  const before=calls.length;
  const last=open();
  await h.wait(()=>calls.length>before);
  h.receive({type:'cancelTerminalHandoff'});
  pending.resolve();
  await last;
  assert.deepEqual(shown,[1,1,2]);
});

test('VS Code discards a late SSH project opening when another folder was selected first',async t=>{
  const h=await host(t);
  const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'yed1z-late-folder-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const project=path.join(root,'first'), other=path.join(root,'second');
  await mkdir(project); await mkdir(other);
  const authority='ssh-remote+fixture';
  const remote=(p:string)=>({...h.uri(p),scheme:'vscode-remote',authority});
  const mounted={...remote(root),with:({path}:{path:string})=>remote(path)};
  h.vscode.workspace.workspaceFolders=[{name:'Root',uri:mounted}];
  h.vscode.env.remoteName='ssh-remote';
  h.connect('https://fixture.example');
  let finish:((response:Response)=>void)|undefined;
  t.mock.method(globalThis,'fetch',()=>new Promise<Response>(resolve=>{finish=resolve;}));
  Object.assign(h.vscode.window,{showOpenDialog:async()=>[remote(other)]});
  const first=h.send({type:'openProjectFolder',id:'slow-ssh',projectId:'one'});
  await h.wait(()=>!!finish);
  assert.equal((await h.send({type:'chooseEditorFolder',id:'newer'})).data,'requested');
  finish!(Response.json({path:project}));
  const reply=await first;
  assert.deepEqual(h.commandCalls.map(call=>(call.args[0] as {path:string}).path),[other]);
  assert.equal(reply.data,'cancelled');
});

test('VS Code ignores native picks and attachments left pending across logout',async t=>{
  const h=await host(t);
  h.connect('https://fixture.example','first');
  Object.assign(h.vscode.workspace,{getWorkspaceFolder:()=>undefined});
  let pick:((files:unknown[])=>void)|undefined, save:((file:unknown)=>void)|undefined;
  let focus:(()=>void)|undefined;
  Object.assign(h.vscode.window,{
    showOpenDialog:()=>new Promise(resolve=>{pick=resolve;}),
    showSaveDialog:()=>new Promise(resolve=>{save=resolve;}),
    activeTextEditor:{selection:{isEmpty:false},document:{getText:()=> 'first-session-selection',uri:h.uri('/file')}},
  });
  Object.assign(h.vscode.commands,{executeCommand:(id:string)=>{
    h.commands.push(id);
    return id==='haloforge.chat.focus'?new Promise<void>(resolve=>{focus=resolve;}):Promise.resolve();
  }});
  h.receive({type:'chooseEditorFolder',id:'ui-1'});
  h.receive({type:'saveFile',name:'file.txt',content:'first-session-file'});
  const selection=h.instance.addSelection();
  await h.wait(()=>!!pick&&!!save&&!!focus);
  await h.send({type:'api',id:'logout',method:'POST',path:'/api/logout'});
  h.connect('https://fixture.example','second');
  pick!([h.uri('/old-folder')]); save!(h.uri('/old-save')); focus!();
  await selection;
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual(h.commands,['haloforge.chat.focus']);
  assert.deepEqual(h.writes,[]);
  assert.deepEqual(h.posts.map(p=>p.type),['savedFile','api.result']);
  assert.equal(h.posts[0].ok,false);
  assert.equal(h.posts[1].id,'logout');
  Object.assign(h.vscode.window,{showSaveDialog:async()=>h.uri('/fresh-save')});
  h.receive({type:'saveFile',name:'file.txt',content:'second-session-file'});
  await h.wait(()=>h.posts.some(p=>p.type==='savedFile' && p.ok===true));
  assert.deepEqual(h.writes,[{path:'/fresh-save',content:'second-session-file'}]);
  Object.assign(h.vscode.window,{showOpenDialog:async()=>[h.uri('/current')]});
  assert.equal((await h.send({type:'chooseEditorFolder',id:'ui-1'})).data,'requested');
  assert.deepEqual(h.commands,['haloforge.chat.focus','vscode.openFolder']);
});
