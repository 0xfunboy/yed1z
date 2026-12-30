import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile, rename } from 'node:fs/promises';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Project, Run, User } from '../src/contracts.ts';
import type { DirectoryListing, WorkspaceBindingPreview, WorkbenchServersView, ServerAttestation, WorkbenchScan, WorkbenchEntryIdentity, WorkbenchTrashResult } from '../src/workbench-types.ts';
import { executeTool, quoteRemote, toolDefinitions } from '../src/execution/index.ts';
import type { WorkspaceFileObservation } from '../src/workbench-types.ts';
import { WorkbenchServers } from '../src/workbench-servers.ts';
import { workbenchRoutes } from '../src/server/routes/workbench.ts';
import { sendHttpError } from '../src/server/http.ts';
import { previewSshImport } from '../src/workbench-server-import.ts';
import { directoryIdentity, machineFingerprint } from '../src/execution/workbench-fs.ts';
import { hash, id, now } from '../src/util.ts';

test('public node names follow shared configured registrations and exclude private labels', async t => {
    const f = await fixture(t);
    const node = {id:'one',label:'Internal hostname'};
    assert.deepEqual(f.workbench.publicNodeNames([node]),{one:'local'});
    const update = await f.api(f.admin.token, '/api/workbench/servers/configured%3Alocal', 'PATCH', {expectedVersion:1,label:'Accelerator-GPU'});
    assert.equal(update.status,200);
    f.store.put('workbench-server', {
        id:'private', ownerId:f.owner.user.id, memberIds:[], source:'manual', kind:'local', targetId:'local',
        rootPath:f.root, state:'configured', label:'Private team label', version:1, diagnostics:[]
    });
    assert.deepEqual(f.workbench.publicNodeNames([node]),{one:'Accelerator-GPU'});
    assert.deepEqual(node,{id:'one',label:'Internal hostname'});
});

async function fixture(t:test.TestContext) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-workbench-')),root=path.join(directory,'home');await mkdir(root);
    await mkdir(path.join(root,'repo'));await mkdir(path.join(root,'empty'));await mkdir(path.join(root,'.ssh'));await mkdir(path.join(root,'.local'));
    await writeFile(path.join(root,'repo','main.ts'),'export const answer = 42;\n');await writeFile(path.join(root,'.ssh','config'),'secret');
    await writeFile(path.join(root,'.bash_history'),'export TOKEN=secret');await symlink(path.join(root,'.ssh'),path.join(root,'innocent'));
    const store=new Store(path.join(directory,'state'));
    const config:Config={...defaultConfig(),targets:[{id:'local',kind:'local',nodeId:'one',workspaceRoot:root,commands:[]}],nodes:[]};
    const workbench=new WorkbenchServers(store,config),admin=store.createUser('Admin','admin'),owner=store.createUser('Renata','operator'),viewer=store.createUser('Bianca','viewer'),other=store.createUser('Other','operator');
    const tokens=new Map([admin,owner,viewer,other].map(x=>[x.token,x.user]));let serial=Promise.resolve();
    const context={workbench,changed:()=>{},serializeWorkspaceEdit:<T>(action:()=>Promise<T>)=>{const next=serial.then(action,action);serial=next.then(()=>{},()=>{});return next;}};
    const server=createServer((req,res)=>{void(async()=>{try{const user=tokens.get(req.headers.authorization?.replace('Bearer ','')||'');if(!user){res.writeHead(401).end();return;}
        if(!await workbenchRoutes(context,req,res,user,new URL(req.url!,'http://localhost')))res.writeHead(404).end();}catch(error){sendHttpError(res,error);}})();});
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+(server.address() as {port:number}).port;
    t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));store.close();await rm(directory,{recursive:true,force:true});});
    async function api<T=Record<string,unknown>>(token:string,route:string,method='GET',body?:unknown){const response=await fetch(base+route,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return{status:response.status,data:await response.json() as T};}
    function project(user=owner.user):Project { const p:Project={id:id('prj'),ownerId:user.id,memberIds:[viewer.user.id],name:'Project',description:'',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()};store.put('project',p);return p; }
    async function grant(extra:Record<string,unknown>={}) {return api(admin.token,'/api/workbench/servers/configured%3Alocal','PATCH',{expectedVersion:1,ownerId:owner.user.id,...extra});}
    return {directory,root,store,config,workbench,admin,owner,viewer,other,api,project,grant};
}

test('coordinator imports distinct aliases on one IP once and reports existing aliases to admins',async t=>{
    const f=await fixture(t);
    const config='Host gpu\n HostName 192.0.2.1\n Port 6666\nHost rpc\n HostName 192.0.2.1\n Port 4444';
    f.workbench.provisioner.source=async()=>config;
    f.config.targets.push({id:'gpu',kind:'ssh',nodeId:'gpu',resourceMachineId:'gpu',sshHost:'GPU',workspaceRoot:f.root,commands:[]});
    const aliases='/api/workbench/ssh/aliases', apply='/api/workbench/servers/import-coordinator';
    assert.equal((await f.api(f.owner.token,aliases)).status,403);
    const preview=await f.api<ReturnType<typeof previewSshImport>>(f.admin.token,aliases);
    assert.deepEqual(preview.data.aliases.map(alias=>[alias.alias,alias.port,alias.registered]),[['gpu',6666,true],['rpc',4444,false]]);
    const imported=await f.api<WorkbenchServersView>(f.admin.token,apply,'POST',{aliases:['gpu','rpc']});
    assert.equal(imported.status,200);
    const pending=imported.data.servers.filter(server=>server.source==='ssh-import');
    assert.deepEqual(pending.map(server=>[server.sshAlias,server.state]),[['rpc','pending']]);
    const repeated=await f.api<WorkbenchServersView>(f.admin.token,apply,'POST',{aliases:['rpc','gpu']});
    assert.deepEqual(repeated.data.servers.map(server=>server.id),imported.data.servers.map(server=>server.id));
    const after=await f.api<ReturnType<typeof previewSshImport>>(f.admin.token,aliases);
    assert.ok(after.data.aliases.every(alias=>alias.registered));
    assert.equal((await f.api(f.admin.token,apply,'POST',{aliases:['unconfigured']})).status,400);
});

test('SSH import is metadata only, preserves first-match rules and never executes Include or ProxyCommand',()=>{
    const result=previewSshImport('Host *\n User renata\nHost production\n HostName 192.0.2.1\n User ignored\n IdentityFile ~/.ssh/private\n ProxyCommand touch /tmp/must-not-execute\n Include ~/.ssh/secret\nHost dev\n HostName dev.example\n Port 2222\nHost bad\n HostName $(touch /tmp/injected)');
    assert.equal(result.aliases[0].username,'renata');assert.equal(result.aliases[0].identityConfigured,true);assert.equal(result.aliases[0].supported,false);
    assert.ok(result.aliases[0].diagnostics.some(x=>x.includes('proxycommand')));assert.ok(result.diagnostics.some(x=>x.includes('Include')));
    assert.equal(result.aliases[1].port,2222);assert.equal(result.aliases[2].hostname,undefined);
    assert.ok(!JSON.stringify(result).includes('private'));assert.ok(!JSON.stringify(result).includes('touch'));
    assert.throws(()=>previewSshImport('-----BEGIN OPENSSH PRIVATE KEY-----'));
});

test('catalogue groups registered roots by physical machine without merging permissions or destinations',async t=>{
    const f=await fixture(t);
    for (const [id, resource, root] of [['a','machine-a','/home/user'],['b','machine-a','/srv/projects'],['c','machine-b','/home/user']] as const)
        f.config.targets.push({id,nodeId:'same-label',kind:'ssh',sshHost:id,resourceMachineId:resource,workspaceRoot:root,commands:[]});
    const ids=(user:User)=>new Map(f.workbench.list(user).servers.map(s=>[s.targetId ?? s.id,s.machineKey]));
    const admin=ids(f.admin.user);
    assert.ok(admin.get('a'));
    assert.equal(admin.get('a'),admin.get('b'));
    assert.notEqual(admin.get('a'),admin.get('c'));
    const limited=f.workbench.list(f.viewer.user).servers.find(s=>s.id==='configured:b')!;
    assert.equal(limited.machineKey,admin.get('b'));
    assert.equal(limited.canBrowse,false);
    assert.equal(limited.rootPath,undefined);
    const observe=(id:string,machineIdentity:string)=>f.store.put('workbench-server',{
        id:'configured:'+id,targetId:id,kind:'ssh',source:'configured',label:'Server',memberIds:[],state:'verified',version:1,diagnostics:[],
        observation:{targetId:id,machineIdentity},
    });
    observe('a','machine-sha256:first');
    let attested=ids(f.admin.user);
    assert.equal(attested.get('b'),attested.get('a'),'an unverified root on the same configured resource inherits the observed group');
    observe('b','machine-sha256:second');
    observe('c','machine-sha256:first');
    attested=ids(f.admin.user);
    assert.notEqual(attested.get('b'),attested.get('a'),'conflicting runner observations must stay separate');
    assert.equal(attested.get('c'),attested.get('a'),'attested aliases on one machine share their display group');
});

test('configured target grants preserve existing project access and fence new bindings',async t=>{
    const f=await fixture(t);
    const workbench=new WorkbenchServers(f.store,{...f.config,requireConfiguredTargetGrants:true});
    const p=f.project();p.targetId='local';p.workspace='repo';f.store.put('project',p);
    assert.equal(workbench.canBrowseTarget(f.other.user,'local'),false);
    assert.equal(workbench.canBrowseTarget(f.owner.user,'local'),true);
    assert.equal(workbench.canUseTarget(f.owner.user,'local'),false);
    assert.equal(workbench.canUseTarget(f.viewer.user,'local'),false);
    assert.equal((await workbench.projectFiles(f.owner.user,p.id,'main.ts',undefined,true) as WorkspaceFile).content,'export const answer = 42;\n');
    assert.equal((await f.grant({developerIds:[f.other.user.id]})).status,200);
    assert.equal(workbench.canUseTarget(f.owner.user,'local'),true);
    assert.equal(workbench.canUseTarget(f.other.user,'local'),true);
    assert.equal(workbench.canUseTarget(f.viewer.user,'local'),false);
});

test('workspace team inherits coordinator servers and can bind a project without server ownership',async t=>{
    const f=await fixture(t), server='/api/workbench/servers/configured%3Alocal';
    f.config.workspaceTeamUserIds=[f.admin.user.id,f.owner.user.id,f.viewer.user.id];
    assert.equal(f.workbench.canUseTarget(f.owner.user,'local'),true);
    assert.equal(f.workbench.canUseTarget(f.viewer.user,'local'),false);
    assert.equal(f.workbench.canUseTarget(f.other.user,'local'),false);
    assert.equal((await f.api(f.other.token,server+'/tree')).status,404);
    const list=await f.api<WorkbenchServersView>(f.owner.token,'/api/workbench/servers');
    assert.equal(list.status,200);
    assert.deepEqual(list.data.servers.map(({canBind,canBrowse,canManage,ownerId})=>({canBind,canBrowse,canManage,ownerId})),
        [{canBind:true,canBrowse:true,canManage:false,ownerId:undefined}]);
    assert.equal((await f.api(f.owner.token,server,'PATCH',{expectedVersion:1,label:'Rename'})).status,403);
    assert.equal((await f.api(f.owner.token,server+'/tree')).status,200);
    const project=f.project(),route=`/api/projects/${project.id}/workspace`;
    const preview=await f.api<WorkspaceBindingPreview>(f.owner.token,route+'/preview','POST',{serverId:'configured:local',path:path.join(f.root,'repo')});
    assert.equal(preview.status,200);
    assert.equal((await f.api<Project>(f.owner.token,route+'/bind','POST',{previewId:preview.data.id})).data.workspace,'repo');
    const added={...f.config.targets[0],id:'new-target'};
    f.config.targets.push(added);
    assert.equal(f.workbench.canUseTarget(f.owner.user,'new-target'),true);
    const privateTarget='/api/workbench/servers/configured%3Anew-target';
    f.store.put('workbench-target',{id:'target:new-target',schema:1,target:added,node:{id:'one'},nodeCreated:true});
    assert.equal((await f.api(f.owner.token,privateTarget+'/tree')).status,404);
    assert.equal(f.workbench.canUseTarget(f.owner.user,'new-target'),false);
    f.store.remove('workbench-target','target:new-target');
    assert.equal((await f.api(f.admin.token,privateTarget,'PATCH',{expectedVersion:1,ownerId:f.other.user.id})).status,200);
    assert.equal((await f.api(f.owner.token,privateTarget+'/tree')).status,404);
    assert.equal(f.workbench.canUseTarget(f.owner.user,'new-target'),false);
    assert.equal((await f.api(f.admin.token,server,'DELETE',{expectedVersion:1})).status,200);
    assert.equal(f.workbench.canUseTarget(f.owner.user,'local'),false);
});

test('operators create and bind a sibling folder on the same host without disturbing an active mission',async t=>{
    const f=await fixture(t);
    f.config.targets[0].workspaceSubdirectoriesOnly=true;
    await f.grant({memberIds:[f.viewer.user.id]});
    const existing=f.project(); existing.targetId='local'; existing.workspace='repo'; f.store.put('project',existing);
    const run={id:id('run'),projectId:existing.id,ownerId:f.owner.user.id,mode:'mission',status:'executing',spec:{targetId:'local',workspace:'repo'}};
    f.store.put('run',run);
    const base='/api/workbench/servers/configured%3Alocal/folders';
    const request={parent:f.root,name:'Nuova cartella'};
    assert.equal((await f.api(f.viewer.token,base,'POST',request)).status,403);
    assert.equal((await f.api(f.owner.token,base,'POST',{...request,name:'../escape'})).status,400);
    assert.equal((await f.api(f.owner.token,base,'POST',{...request,parent:path.dirname(f.root)})).status,403);
    assert.equal((await f.api(f.owner.token,base,'POST',{...request,parent:path.join(f.root,'repo')})).status,409);
    assert.equal((await f.api(f.owner.token,base,'POST',{...request,parent:path.join(f.root,'innocent')})).status,403);
    const created=await f.api<ServerAttestation>(f.owner.token,base,'POST',request);
    assert.equal(created.status,201);
    assert.equal(created.data.path,path.join(f.root,request.name));
    assert.ok((await stat(created.data.path)).isDirectory());
    const preview=(project:Project)=>f.api<WorkspaceBindingPreview>(f.owner.token,`/api/projects/${project.id}/workspace/preview`,'POST',{serverId:'configured:local',path:created.data.path});
    const bind=(project:Project,previewId:string)=>f.api<Project>(f.owner.token,`/api/projects/${project.id}/workspace/bind`,'POST',{previewId});
    const busy=await preview(existing);
    assert.equal((await bind(existing,busy.data.id)).status,409);
    const second=f.project(), independent=await preview(second);
    assert.equal((await bind(second,independent.data.id)).data.workspace,request.name);
    assert.deepEqual(f.store.require('run',run.id),run);
    assert.equal(f.store.require<Project>('project',existing.id).workspace,'repo');

    f.store.put('run',{...run,mode:'chat',spec:undefined});
    const next=await f.api<ServerAttestation>(f.owner.token,base,'POST',{...request,name:'Terza cartella'});
    const after=await f.api<WorkspaceBindingPreview>(f.owner.token,`/api/projects/${existing.id}/workspace/preview`,'POST',{serverId:'configured:local',path:next.data.path});
    assert.equal((await bind(existing,after.data.id)).data.workspace,'Terza cartella');
    assert.equal(f.store.require<Run>('run',run.id).status,'executing');
    const localEditor=`/api/projects/${existing.id}/local-editor`;
    assert.deepEqual((await f.api(f.owner.token,localEditor)).data,{userId:f.owner.user.id,canChoose:false});
    assert.deepEqual((await f.api(f.owner.token,`/api/projects/${f.project().id}/local-editor`)).data,{userId:f.owner.user.id,canChoose:true});
    assert.deepEqual((await f.api(f.viewer.token,localEditor)).data,{userId:f.viewer.user.id,canChoose:false});
    assert.equal((await f.api(f.other.token,localEditor)).status,404);
});

test('a project folder stays on its selected target, including legacy projects and identical root paths',async t=>{
    const f=await fixture(t);
    const project=f.project(f.admin.user);
    project.targetId='local';project.workspace='repo';f.store.put('project',project);
    const local='/api/workbench/servers/configured%3Alocal';
    const other='/api/workbench/servers/configured%3Aother';
    const otherTarget={...f.config.targets[0]!,id:'other',nodeId:'other'};
    f.config.targets.push(otherTarget);
    const request={projectId:project.id,parent:path.join(f.root,'repo'),name:'child'};
    const cross=await f.api(f.admin.token,other+'/folders','POST',request);
    assert.equal(cross.status,409);
    assert.equal(cross.data.code,'WORKSPACE_CHANGED');
    await assert.rejects(stat(path.join(request.parent,request.name)),{code:'ENOENT'});

    const separate=path.join(f.directory,'other-home');
    await mkdir(path.join(separate,'repo'),{recursive:true});otherTarget.workspaceRoot=separate;
    const created=await f.api<ServerAttestation>(f.admin.token,local+'/folders','POST',request);
    assert.equal(created.status,201,JSON.stringify(created.data));
    assert.equal(created.data.targetId,project.targetId);
    assert.ok((await stat(path.join(f.root,'repo','child'))).isDirectory());
    await assert.rejects(stat(path.join(separate,'repo','child')),{code:'ENOENT'});
    const newDestination=await f.api<ServerAttestation>(f.admin.token,other+'/folders','POST',
        {...request,rebind:true,parent:path.join(separate,'repo'),name:'prepared'});
    assert.equal(newDestination.status,201,JSON.stringify(newDestination.data));
    assert.equal(newDestination.data.targetId,'other');
    assert.equal(f.store.require<Project>('project',project.id).targetId,'local');
});

test('a changed runner identity cannot replace the registered machine or create a directory',async t=>{
    const f=await fixture(t), server='/api/workbench/servers/configured%3Alocal';
    const verified=await f.api<ServerAttestation>(f.admin.token,server+'/verify','POST',{});
    assert.equal(verified.status,200);
    const record=f.store.require<{id:string;observation:ServerAttestation}>('workbench-server','configured:local');
    const pinned='machine-sha256:'+'1'.repeat(64);
    record.observation.machineIdentity=pinned;f.store.put('workbench-server',record);
    assert.equal((await f.api(f.admin.token,server+'/verify','POST',{})).data.code,'SERVER_CHANGED');
    assert.equal((await f.api(f.admin.token,server+'/folders','POST',{parent:f.root,name:'wrong-machine'})).data.code,'SERVER_CHANGED');
    assert.equal((await f.api(f.admin.token,server+'/upload','POST',{parent:f.root,name:'wrong-machine',content:''})).data.code,'SERVER_CHANGED');
    await assert.rejects(stat(path.join(f.root,'wrong-machine')),{code:'ENOENT'});
    assert.equal(f.store.require<typeof record>('workbench-server',record.id).observation.machineIdentity,pinned);
});

test('HTTP explorer exposes real directories, protects secrets and symlinks, separates server and project grants',async t=>{
    const f=await fixture(t),server='/api/workbench/servers/configured%3Alocal';
    assert.equal((await f.api(f.owner.token,server+'/tree')).status,404);
    assert.equal((await f.grant({memberIds:[f.viewer.user.id]})).status,200);
    const listing=await f.api<DirectoryListing>(f.viewer.token,server+'/tree');assert.equal(listing.status,200);
    assert.deepEqual(listing.data.entries.map(x=>x.name),['empty','repo']);assert.equal(listing.data.omitted,4);
    for(const blocked of ['.ssh','.local','innocent','../state']) assert.notEqual((await f.api(f.owner.token,server+'/tree?path='+encodeURIComponent(path.join(f.root,blocked)))).status,200);
    const file=await f.api<{content:string}>(f.owner.token,server+'/file?path='+encodeURIComponent(path.join(f.root,'repo','main.ts')));assert.equal(file.status,200);assert.equal(file.data.content,'export const answer = 42;\n');
    assert.equal((await f.api(f.viewer.token,server+'/file?path='+encodeURIComponent(path.join(f.root,'.bash_history')))).status,403);
    const project=f.project();project.targetId='local';project.workspace='repo';f.store.put('project',project);
    const ownFiles=await f.api<DirectoryListing>(f.viewer.token,`/api/projects/${project.id}/files`);assert.equal(ownFiles.status,200);assert.equal(ownFiles.data.parent,undefined);
    assert.equal((await f.api(f.other.token,`/api/projects/${project.id}/files`)).status,404);
    assert.equal((await f.api(f.viewer.token,`/api/projects/${project.id}/file?path=../../state/master.key`)).status,403);
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers','POST',{label:'Escape',targetId:'local',rootPath:f.root})).status,403);
});

test('Changed files serve only the recorded media revision inside the authorized project or server', async t => {
    const f = await fixture(t);
    const project = {...f.project(),targetId:'local',workspace:'repo'};
    f.store.put('project',project);
    const content = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
    const bytes = Buffer.from(content,'base64');
    const sha256 = hash(bytes);
    const image = path.join(f.root,'repo','image.PNG');
    await writeFile(image,bytes);
    const server = '/api/workbench/servers/configured%3Alocal/file?path='+encodeURIComponent(image);
    const read = '/api/projects/'+project.id+'/file?path=image.PNG';
    const digest = '&previewSha256='+sha256;
    assert.equal((await f.api(f.viewer.token,server+digest)).status,404);
    await f.grant({memberIds:[f.viewer.user.id]});
    const result = await f.api(f.viewer.token,server+digest);
    assert.deepEqual(result,{status:200,data:{path:image,content,sha256,bytes:bytes.length,mediaMime:'image/png'}});
    assert.deepEqual(await f.api(f.viewer.token,read+digest),result);
    assert.equal((await f.api(f.viewer.token,read)).data.mediaMime,undefined);
    assert.equal((await f.api(f.other.token,read+digest)).status,404);
    for (const invalid of [read+digest+digest,read+'&previewSha256=',read+digest+'&path=other.png',
        read+digest+'&cursor=abc',read+digest.slice(0,-1),read.replace('image.PNG','../image.PNG')+digest]) {
        assert.equal((await f.api(f.viewer.token,invalid)).status,400);
    }
    await symlink(image,path.join(f.root,'repo','link.png'));
    assert.notEqual((await f.api(f.viewer.token,read.replace('image.PNG','link.png')+digest)).status,200);
    f.config.targets[0]!.runnerStateDirectory = path.dirname(image);
    assert.equal((await f.api(f.viewer.token,read+digest)).status,403);
    delete f.config.targets[0]!.runnerStateDirectory;
    await writeFile(image,'Different file');
    for (const route of [server,read]) {
        const stale = await f.api(f.viewer.token,route+digest);
        assert.equal(stale.status,409);
        assert.equal(stale.data.code,'FILE_CHANGED');
        assert.ok(!('content' in stale.data));
        assert.equal((await f.api(f.viewer.token,route+'&previewSha256='+hash('Different file'))).status,415);
    }
});

test('Explorer serves validated images with identical project and server access checks', async t => {
    const f = await fixture(t);
    const content = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
    const bytes = Buffer.from(content,'base64');
    const image = path.join(f.root,'repo','image.PNG');
    const server = '/api/workbench/servers/configured%3Alocal/file?path=';
    await writeFile(image,bytes);
    assert.equal((await f.api(f.viewer.token,server+encodeURIComponent(image))).status,404);
    await f.grant({memberIds:[f.viewer.user.id]});
    const result = await f.api(f.viewer.token,server+encodeURIComponent(image));
    assert.equal(result.status,200);
    assert.equal(result.data.imageMime,'image/png');
    assert.equal(result.data.content,content);
    assert.equal(result.data.bytes,bytes.length);
    const project = f.project();
    project.targetId = 'local';
    project.workspace = 'repo';
    f.store.put('project',project);
    const read = '/api/projects/'+project.id+'/file?path=image.PNG';
    assert.deepEqual(await f.api(f.viewer.token,read),result);
    assert.equal((await f.api(f.other.token,read)).status,404);
    await symlink(image,path.join(f.root,'link.png'));
    assert.notEqual((await f.api(f.viewer.token,server+encodeURIComponent(path.join(f.root,'link.png')))).status,200);
    f.config.targets[0]!.runnerStateDirectory = path.dirname(image);
    assert.equal((await f.api(f.viewer.token,read)).status,403);
    delete f.config.targets[0]!.runnerStateDirectory;
    await writeFile(image,'<svg onload="bad()"/>');
    assert.equal((await f.api(f.viewer.token,read)).status,415);
    await writeFile(image,Buffer.alloc(8*1024*1024+1));
    assert.equal((await f.api(f.viewer.token,read)).status,413);
});

test('Explorer lists restricted names and searches without opening children, resolving links or exposing the journal', async t=>{
    const f=await fixture(t), server='/api/workbench/servers/configured%3Alocal';
    const view=server+'/tree?view=explorer';
    assert.equal((await f.api(f.owner.token,view)).status,404);
    await f.grant({memberIds:[f.viewer.user.id]});
    const journal=path.join(f.root,'journal');
    await mkdir(journal);
    f.config.targets[0].runnerStateDirectory=journal;
    await symlink(path.join(f.directory,'unlisted-target'),path.join(f.root,'broken'));
    const socket=createSocket();
    await new Promise<void>((resolve,reject)=>socket.once('error',reject).listen(path.join(f.root,'example.sock'),resolve));
    try {
        const {status,data}=await f.api<DirectoryListing>(f.viewer.token,view);
        assert.equal(status,200);
        assert.equal(data.omitted,0);
        assert.deepEqual(Object.fromEntries(data.entries.map(row=>[row.name,row.restriction ?? row.kind])),{
            repo:'directory',empty:'directory','.ssh':'protected','.local':'protected','.bash_history':'protected',
            innocent:'symlink',broken:'symlink','example.sock':'special'
        });
        assert.equal(data.entries.find(row=>row.name==='.ssh')?.kind,'directory');
        for (const entry of data.entries.filter(row=>row.restriction))
            assert.deepEqual(Object.keys(entry).sort(),['kind','name','path','restriction']);
        assert.doesNotMatch(JSON.stringify(data),/unlisted-target|TOKEN|journal/);
        for (const row of data.entries.filter(row=>row.restriction)) {
            const query=server+'/files/find?view=explorer&q='+encodeURIComponent(row.name);
            assert.deepEqual((await f.api<WorkbenchScan>(f.viewer.token,query)).data.entries,[row]);
        }
        assert.deepEqual((await f.api<WorkbenchScan>(f.viewer.token,server+'/files/find?view=explorer&q=config')).data.entries,[]);
        for (const name of ['.ssh','innocent','broken','journal'])
            assert.notEqual((await f.api(f.viewer.token,view+'&path='+encodeURIComponent(path.join(f.root,name)))).status,200);
        assert.equal((await f.api(f.viewer.token,server+'/file?view=explorer&path='+encodeURIComponent(path.join(f.root,'.bash_history')))).status,403);
        const project={...f.project(),targetId:'local',workspace:'repo'};
        f.store.put('project',project);
        await writeFile(path.join(f.root,'repo','.env'),'private');
        const files='/api/projects/'+project.id+'/files';
        const result=(await f.api<DirectoryListing>(f.owner.token,files+'?view=explorer')).data;
        const found=(await f.api<WorkbenchScan>(f.owner.token,files+'/find?view=explorer&q=.env')).data;
        assert.equal(found.entries[0].restriction,'protected');
        assert.deepEqual(found.entries,result.entries.filter(row=>row.name==='.env'));
        assert.deepEqual((await f.api<WorkbenchScan>(f.owner.token,files+'/find?q=.env')).data.entries,[]);
    } finally { await new Promise<void>(resolve=>socket.close(()=>resolve())); }
});

test('HTTP Explorer derives protected directory access from the current server role on every request',async t=>{
    const f=await fixture(t), server='/api/workbench/servers/configured%3Alocal';
    await f.grant({memberIds:[f.admin.user.id,f.viewer.user.id]});
    for (const name of ['.config','node_modules','dist']) await mkdir(path.join(f.root,name));
    const build=path.join(f.root,'repo','Artifacts','Build');
    await mkdir(build,{recursive:true});
    await writeFile(path.join(build,'result.txt'),'output');
    const tree=server+'/tree?view=explorer';
    const dir=tree+'&path='+encodeURIComponent(build);
    const file=server+'/file?view=explorer&path='+encodeURIComponent(path.join(build,'result.txt'));
    const search=server+'/files/find?view=explorer&q=Build&path='+encodeURIComponent(path.dirname(build));
    const searchInside=server+'/files/find?view=explorer&q=result&path='+encodeURIComponent(build);
    const restricted=['.ssh','.config','.local','node_modules','dist'];
    const listing=await f.api<DirectoryListing>(f.admin.token,tree);
    assert.equal(listing.status,200);
    for (const name of restricted) {
        const row=listing.data.entries.find(e=>e.name===name);
        assert.ok(row?.browseOnly && !row.restriction && row.kind==='directory',name);
        assert.equal((await f.api(f.admin.token,tree+'&path='+encodeURIComponent(path.join(f.root,name)))).status,200,name);
    }
    const found=await f.api<WorkbenchScan>(f.admin.token,search);
    assert.ok(found.data.entries.some(e=>e.path===build && e.browseOnly && !e.restriction));
    const opened=await f.api<DirectoryListing>(f.admin.token,dir);
    assert.ok(opened.data.entries.some(e=>e.name==='result.txt' && e.browseOnly && !e.restriction));
    assert.deepEqual((await f.api<WorkbenchScan>(f.admin.token,searchInside)).data.entries,opened.data.entries);
    assert.equal((await f.api(f.admin.token,file)).data.content,'output');

    // The HTTP fixture keeps the same original user in its bearer token map.
    // A demotion must take effect even if the request context has the old role.
    f.store.put<User>('user',{...f.admin.user,role:'operator'});
    for (const token of [f.owner.token,f.viewer.token,f.admin.token]) {
        const rows=(await f.api<DirectoryListing>(token,tree)).data.entries;
        for (const name of restricted) assert.equal(rows.find(e=>e.name===name)?.restriction,'protected');
        const hit=(await f.api<WorkbenchScan>(token,search)).data.entries.find(e=>e.path===build);
        assert.equal(hit?.restriction,'protected');
        for (const route of [dir,file,searchInside]) {
            assert.equal((await f.api(token,route)).status,403);
            assert.notEqual((await f.api(token,route+'&adminBrowse=true&role=admin')).status,200);
        }
    }
});

test('admin Explorer opens build output in project and server views without expanding chat or mutation permissions',async t=>{
    const f=await fixture(t), server='/api/workbench/servers/configured%3Alocal';
    const project={...f.project(f.admin.user),targetId:'local',workspace:'repo',memberIds:[f.owner.user.id]};
    f.store.put('project',project);
    const base='/api/projects/'+project.id;
    const dir=path.join(f.root,'repo','dist');
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
    await mkdir(dir);
    await writeFile(path.join(dir,'result.txt'),'ready');
    await writeFile(path.join(dir,'shot.PNG'),Buffer.from(png,'base64'));
    await writeFile(path.join(dir,'.env'),'sensitive');
    const listing=await f.api<DirectoryListing>(f.admin.token,base+'/files?view=explorer&path=dist');
    assert.equal(listing.status,200);
    assert.equal(listing.data.browseOnly,true);
    assert.deepEqual(listing.data.entries.filter(e=>!e.restriction).map(e=>e.name),['result.txt','shot.PNG']);
    assert.equal(listing.data.entries.find(e=>e.name==='.env')?.restriction,'protected');
    assert.equal((await f.api(f.admin.token,base+'/file?view=explorer&path=dist/.env')).status,403);
    const search=await f.api<WorkbenchScan>(f.admin.token,base+'/files/find?view=explorer&q=dist');
    assert.ok(search.data.entries.some(e=>e.path===dir && e.browseOnly && !e.restriction));
    for (const [name,content] of [['result.txt','ready'],['shot.PNG',png]]) {
        const read=base+'/file?path=dist/'+name;
        const file=await f.api(f.admin.token,read+'&view=explorer');
        assert.equal(file.status,200);
        assert.equal(file.data.browseOnly,true);
        assert.equal(file.data.content,content);
        if (name==='shot.PNG') assert.equal(file.data.imageMime,'image/png');
        assert.deepEqual(await f.api(f.admin.token,server+'/file?view=explorer&path='+encodeURIComponent(path.join(dir,name))),file);
        assert.equal((await f.api(f.owner.token,read+'&view=explorer')).status,403);
        assert.equal((await f.api(f.admin.token,read)).status,403);
    }
    const picker=await f.api<DirectoryListing>(f.admin.token,base+'/files');
    assert.ok(!picker.data.entries.some(e=>e.name==='dist'));
    assert.equal((await f.api(f.admin.token,base+'/files?path=dist')).status,403);
    assert.equal((await f.api(f.admin.token,server+'/tree?path='+encodeURIComponent(dir))).status,403);
    assert.equal((await f.api(f.admin.token,server+'/verify?view=explorer','POST',{path:dir})).status,403);
    assert.equal((await f.api(f.admin.token,server+'/file?view=explorer','POST',{parent:dir,name:'added.txt'})).status,403);
    await assert.rejects(stat(path.join(dir,'added.txt')),{code:'ENOENT'});
    const serverId='configured:local';
    const serverDirectory=await f.workbench.verify(f.admin.user,serverId,path.join(f.root,'repo'));
    const scope={...project,serverId,serverDirectory,serverConversationHome:true as const};
    f.store.put('project',scope);
    const attached=await f.api(f.admin.token,base+'/file?view=explorer&path=dist/result.txt');
    assert.equal(attached.data.content,'ready');
    assert.equal(attached.data.browseOnly,true);
    assert.throws(()=>f.workbench.inspectConversationTool(f.admin.user,scope,'list_files',{directory:'dist'}),{code:'PROTECTED_PATH'});
});

test('admin Explorer keeps sensitive files metadata-only and respects the runner journal, links and root',async t=>{
    const f=await fixture(t), server='/api/workbench/servers/configured%3Alocal';
    const tree=server+'/tree?view=explorer&path=',file=server+'/file?view=explorer&path=';
    const journal=path.join(f.root,'.local','runner');
    await mkdir(journal);
    f.config.targets[0].runnerStateDirectory=journal;
    await writeFile(path.join(journal,'receipt.txt'),'internal');
    await writeFile(path.join(f.root,'.ssh','id_rsa'),'sensitive');
    await writeFile(path.join(f.root,'.local','.env'),'sensitive');
    for (const [dir,name] of [['.ssh','id_rsa'],['.ssh','config'],['.local','.env']]) {
        const page=await f.api<DirectoryListing>(f.admin.token,tree+encodeURIComponent(path.join(f.root,dir)));
        assert.equal(page.status,200);
        assert.equal(page.data.entries.find(e=>e.name===name)?.restriction,'protected');
        assert.doesNotMatch(JSON.stringify(page.data),/sensitive|runner/);
        assert.equal((await f.api(f.admin.token,file+encodeURIComponent(path.join(f.root,dir,name)))).status,403);
    }
    for (const dir of [journal,path.join(f.root,'innocent'),f.directory])
        assert.equal((await f.api(f.admin.token,tree+encodeURIComponent(dir))).status,403);
    assert.equal((await f.api(f.admin.token,file+encodeURIComponent(path.join(journal,'receipt.txt')))).status,403);
    f.store.put('project',{...f.project(f.other.user),targetId:'local',workspace:'repo',visibility:'private'});
    const nested=path.join(f.root,'repo','dist');
    await mkdir(nested);
    assert.equal((await f.api(f.admin.token,tree+encodeURIComponent(nested))).status,404);
});

test('Git home checks registration, role, root and private subtrees before inspecting a folder',async t=>{
    const f=await fixture(t);
    await f.grant({memberIds:[f.viewer.user.id]});
    const git=(path:string,version=2,token=f.owner.token)=>f.api(token,'/api/workbench/servers/configured%3Alocal/git?'+new URLSearchParams({path,version:String(version)}));
    const empty=path.join(f.root,'empty');
    assert.deepEqual((await git(empty)).data,{checkout:{state:'empty'},canSync:false,profiles:[],origins:[],operations:[]});
    assert.equal((await git(empty,1)).status,409);
    assert.equal((await git(empty,2,f.viewer.token)).status,403);
    assert.equal((await git(empty,2,f.other.token)).status,404);
    assert.equal((await git(f.directory)).status,403);
    assert.equal((await git(path.join(f.root,'.ssh'))).status,403);
    f.store.put('project',{...f.project(f.other.user),targetId:'local',workspace:'repo',visibility:'private'});
    assert.equal((await git(path.join(f.root,'repo'))).status,404);
    assert.equal((await git(f.root)).status,409);
    assert.equal((await git(empty)).status,200);
});

test('repository discovery and name search use real paths; trash needs authorization and the current file identity', async t=>{
    const f=await fixture(t); await f.grant({memberIds:[f.viewer.user.id]});
    const repo=path.join(f.root,'repo');
    await mkdir(path.join(repo,'.git'));
    await mkdir(path.join(repo,'src'));
    await writeFile(path.join(repo,'src','reader.ts'),'old');
    await writeFile(path.join(repo,'src','.env'),'private');
    await mkdir(path.join(f.root,'.ssh','.git'));
    const project={...f.project(),targetId:'local',workspace:'repo'};
    f.store.put('project',project);
    const base=`/api/projects/${project.id}/files`;
    const repos=await f.api<WorkbenchScan>(f.owner.token,'/api/workbench/servers/configured%3Alocal/repositories');
    assert.deepEqual(repos.data.entries.map(entry=>entry.path),[repo]);
    const search=await f.api<WorkbenchScan>(f.viewer.token,base+'/find?q=reader');
    assert.equal(search.data.entries[0]?.path,path.join(repo,'src','reader.ts'));
    assert.deepEqual((await f.api<WorkbenchScan>(f.owner.token,base+'/find?q=.env')).data.entries,[]);
    const selected='src/reader.ts';
    const preview=()=>f.api<WorkbenchEntryIdentity>(f.owner.token,base+'/trash?path='+encodeURIComponent(selected));
    const stale=await preview();
    assert.equal((await f.api(f.viewer.token,base+'/trash','POST',{path:selected,identity:stale.data.identity})).status,403);
    await writeFile(path.join(repo,selected),'fresh contents');
    assert.equal((await f.api(f.owner.token,base+'/trash','POST',{path:selected,identity:stale.data.identity})).status,409);
    const current=await preview();
    const moved=await f.api<WorkbenchTrashResult>(f.owner.token,base+'/trash','POST',{path:selected,identity:current.data.identity});
    assert.equal(moved.status,200,JSON.stringify(moved.data));
    assert.equal(await readFile(moved.data.trashPath,'utf8'),'fresh contents');
    await assert.rejects(readFile(path.join(repo,selected)));
    assert.equal((await f.api(f.owner.token,base+'/trash?path=.')).status,403);
    const files=await f.api<DirectoryListing>(f.owner.token,base);
    assert.ok(!files.data.entries.some(entry=>entry.name==='.yed1z-trash'));
});

test('durable server import repairs the same alias, uses optimistic edits and keeps read and developer sharing distinct',async t=>{
    const f=await fixture(t),input={text:'Host dev\n HostName dev.example',aliases:['dev']};
    const first=await f.api<WorkbenchServersView>(f.owner.token,'/api/workbench/servers/import','POST',input),second=await f.api<WorkbenchServersView>(f.owner.token,'/api/workbench/servers/import','POST',input);
    const imported = first.data.servers.filter(server => server.source === 'ssh-import');
    assert.equal(imported.length,1);
    assert.equal(imported[0].state,'pending');
    assert.deepEqual(second.data.servers.map(server => server.id),first.data.servers.map(server => server.id));
    assert.deepEqual(new WorkbenchServers(f.store,f.config).list(f.owner.user).servers.map(server => server.id),first.data.servers.map(server => server.id));
    await f.grant({memberIds:[f.other.user.id],developerIds:[f.owner.user.id]});
    const project=f.project(f.other.user);
    const preview=()=>f.api(f.other.token,`/api/projects/${project.id}/workspace/preview`,'POST',{serverId:'configured:local',path:path.join(f.root,'repo')});
    assert.equal((await preview()).status,403);
    assert.equal((await f.api(f.admin.token,'/api/workbench/servers/configured%3Alocal','PATCH',{expectedVersion:1,label:'stale'})).status,409);
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers/configured%3Alocal','PATCH',{expectedVersion:2,developerIds:[f.other.user.id]})).status,200);
    assert.equal((await preview()).status,200);
});

test('binding attests physical machine and folder, rejects stale directory or editor, enforces overlap and revocation',async t=>{
    const f=await fixture(t);await f.grant();const project=f.project(),route=`/api/projects/${project.id}/workspace`;
    const proposed={serverId:'configured:local',path:path.join(f.root,'repo')};
    const observed=await f.api<ServerAttestation>(f.owner.token,'/api/workbench/servers/configured%3Alocal/verify','POST',{path:proposed.path});assert.equal(observed.data.machineIdentity,await machineFingerprint());
    assert.equal((await f.api(f.owner.token,route+'/preview','POST',{...proposed,editor:{machineIdentity:'wrong-machine',path:proposed.path}})).status,409);
    const preview=await f.api<WorkspaceBindingPreview>(f.owner.token,route+'/preview','POST',{...proposed,editor:{machineIdentity:observed.data.machineIdentity,path:proposed.path}});assert.equal(preview.status,200);
    await rename(proposed.path,proposed.path+'-old');await mkdir(proposed.path);
    assert.equal((await f.api(f.owner.token,route+'/bind','POST',{previewId:preview.data.id})).status,409);
    const fresh=await f.api<WorkspaceBindingPreview>(f.owner.token,route+'/preview','POST',proposed);
    const bound=await f.api<Project>(f.owner.token,route+'/bind','POST',{previewId:fresh.data.id});assert.equal(bound.status,200);assert.equal(bound.data.workspace,'repo');assert.equal(bound.data.workspaceIsolation,'shared');
    assert.equal((await f.api(f.owner.token,route+'/bind','POST',{previewId:fresh.data.id})).status,404);
    const second=f.project(),overlap=await f.api<WorkspaceBindingPreview>(f.owner.token,`/api/projects/${second.id}/workspace/preview`,'POST',proposed);
    assert.equal((await f.api(f.owner.token,`/api/projects/${second.id}/workspace/bind`,'POST',{previewId:overlap.data.id})).status,409);
    const revoked=await f.api<WorkspaceBindingPreview>(f.owner.token,`/api/projects/${second.id}/workspace/preview`,'POST',{...proposed,path:path.join(f.root,'empty')});
    f.store.put<User>('user',{...f.owner.user,role:'viewer'});
    assert.equal((await f.api(f.owner.token,`/api/projects/${second.id}/workspace/bind`,'POST',{previewId:revoked.data.id})).status,403);
});

test('uncertain effects block a new binding but never prevent authorized inspection, including after reconstruction',async t=>{
    const f=await fixture(t);await f.grant();const project=f.project();
    f.store.put<Run>('run',{id:'run-uncertain',ownerId:f.owner.user.id,projectId:'old-project',status:'interrupted',operations:[{id:'operation',state:'uncertain',resource:{machineId:'local:'+ (await import('node:os')).hostname(),path:path.join(f.root,'repo')}}]} as Run);
    const input={serverId:'configured:local',path:path.join(f.root,'repo')},route=`/api/projects/${project.id}/workspace`;
    const preview=await f.api<WorkspaceBindingPreview>(f.owner.token,route+'/preview','POST',input);assert.equal(preview.status,200);
    await assert.rejects(new WorkbenchServers(f.store,f.config).bind(f.owner.user,project.id,preview.data.id),{code:'RESOURCE_QUARANTINED'});
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers/configured%3Alocal/tree?path='+encodeURIComponent(input.path))).status,200);
    const disjoint=await f.api<WorkspaceBindingPreview>(f.owner.token,route+'/preview','POST',{...input,path:path.join(f.root,'empty')});
    assert.equal((await f.api(f.owner.token,route+'/bind','POST',{previewId:disjoint.data.id})).status,200);
    assert.equal(await readFile(path.join(f.root,'repo','main.ts'),'utf8'),'export const answer = 42;\n');
});

test('the explorer creates empty files at the root and in folders without overwriting existing files',async t=>{
    const f=await fixture(t);
    Object.assign(f.config.targets[0],{workspaceSubdirectoriesOnly:true});
    await f.grant({memberIds:[f.viewer.user.id]});
    const route='/api/workbench/servers/configured%3Alocal/file';
    const input={parent:f.root,name:'notes.txt'};
    assert.equal((await f.api(f.viewer.token,route,'POST',input)).status,403);
    assert.equal((await f.api(f.owner.token,route,'POST',{...input,name:'.env'})).status,400);
    assert.equal((await f.api(f.owner.token,route,'POST',{...input,name:'../notes.txt'})).status,400);
    const created=await f.api(f.owner.token,route,'POST',input);
    assert.equal(created.status,201,JSON.stringify(created.data));
    assert.equal(created.data.path,path.join(f.root,'notes.txt'));
    assert.equal(created.data.content,'');
    assert.equal((await f.api(f.owner.token,route,'POST',input)).status,409);
    const parent=path.join(f.root,'repo');
    assert.equal((await f.api(f.owner.token,route,'POST',{parent,name:'main.ts'})).status,409);
    assert.equal(await readFile(path.join(parent,'main.ts'),'utf8'),'export const answer = 42;\n');
    assert.equal((await f.api(f.owner.token,route,'POST',{parent,name:'new.ts'})).status,201);
});

test('home namespaces cannot be bound as a whole; journal stays hidden and paginated folders detect change',async t=>{
    const f=await fixture(t);const journal=path.join(f.root,'node-journal');await mkdir(journal);
    Object.assign(f.config.targets[0],{workspaceSubdirectoriesOnly:true,runnerStateDirectory:journal});await f.grant();const project=f.project();
    const binding=`/api/projects/${project.id}/workspace/preview`;
    assert.equal((await f.api(f.owner.token,binding,'POST',{serverId:'configured:local',path:f.root})).status,409);
    assert.equal((await f.api(f.owner.token,binding,'POST',{serverId:'configured:local',path:journal})).status,403);
    assert.equal((await f.api(f.owner.token,binding,'POST',{serverId:'configured:local',path:path.join(f.root,'repo')})).status,200);
    const server='/api/workbench/servers/configured%3Alocal/tree';
    assert.ok(!(await f.api<DirectoryListing>(f.owner.token,server)).data.entries.some(e=>e.name==='node-journal'));
    await Promise.all(Array.from({length:205},(_,i)=>writeFile(path.join(f.root,'empty',`file-${i}.txt`),'x')));
    const route=server+'?path='+encodeURIComponent(path.join(f.root,'empty'));
    const page=await f.api<DirectoryListing>(f.owner.token,route);assert.equal(page.data.entries.length,200);assert.ok(page.data.nextCursor);
    assert.equal((await f.api<DirectoryListing>(f.owner.token,route+'&cursor='+page.data.nextCursor)).data.entries.length,5);
    await writeFile(path.join(f.root,'empty','zzz.key'),'test');
    const explorer=route+'&view=explorer';
    const first=(await f.api<DirectoryListing>(f.owner.token,explorer)).data;
    const last=(await f.api<DirectoryListing>(f.owner.token,explorer+'&cursor='+first.nextCursor)).data;
    assert.equal(first.entries.length,200);
    assert.equal(last.entries.length,6);
    assert.equal(last.entries.at(-1)?.restriction,'protected');
    assert.equal(new Set([...first.entries,...last.entries].map(entry=>entry.name)).size,206);
    assert.equal((await f.api(f.owner.token,route+'&cursor='+first.nextCursor)).status,409);
    await writeFile(path.join(f.root,'empty','another.txt'),'x');assert.equal((await f.api(f.owner.token,route+'&cursor='+page.data.nextCursor)).status,409);
});

test('provisioned targets keep private use grants separate from shared project folder access',async t=>{
    const f=await fixture(t);await f.grant();
    f.store.put('workbench-target',{id:'target:local',schema:1,target:f.config.targets[0],node:{id:'one'},nodeCreated:true});
    assert.equal(f.workbench.canUseTarget(f.owner.user,'local'),true);assert.equal(f.workbench.canUseTarget(f.other.user,'local'),false);
    assert.equal(f.workbench.canBrowseTarget(f.other.user,'local'),false);assert.equal(f.workbench.canBrowseNode(f.other.user,'one'),false);
    assert.throws(()=>f.workbench.assertCanUseTarget(f.other.user,'local'),{code:'SERVER_USE'});
    assert.equal(f.workbench.canUseTarget(f.other.user,'legacy-target'),true);
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers/configured%3Alocal','PATCH',{expectedVersion:2,memberIds:[f.other.user.id]})).status,200);
    assert.equal(f.workbench.canBrowseTarget(f.other.user,'local'),true);assert.equal(f.workbench.canUseTarget(f.other.user,'local'),false);
    const project=f.project();project.targetId='local';project.workspace='repo';project.memberIds.push(f.other.user.id);f.store.put('project',project);
    assert.equal((await f.api(f.other.token,`/api/projects/${project.id}/files`)).status,200);
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers/configured%3Alocal','PATCH',{expectedVersion:3,memberIds:[],developerIds:[f.other.user.id]})).status,200);
    assert.equal(f.workbench.canUseTarget(f.other.user,'local'),true);
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers/configured%3Alocal','DELETE',{expectedVersion:4})).status,200);
    assert.equal(f.workbench.canUseTarget(f.other.user,'local'),false);assert.equal(f.workbench.canBrowseTarget(f.other.user,'local'),true);
    assert.equal((await f.api(f.other.token,`/api/projects/${project.id}/files`)).status,200);
});

test('binding applies recipes for the observed target atomically and rejects old-target recipes without moving the project',async t=>{
    const f=await fixture(t);await f.grant();
    f.config.targets[0]!.commands=[{id:'new-check',label:'New target checks',argv:['true'],verification:true}] as any;
    Object.assign(f.config.targets[0],{deployments:[{id:'new-release',label:'New release',verify:['new-check'],steps:[],health:{url:'http://localhost/health'}}]});
    const project=f.project(),route=`/api/projects/${project.id}/workspace`;
    project.targetId='previous-target';project.workspace='previous-folder';project.verifyRecipeIds=['old-check'];project.deploymentRecipeId='old-release';f.store.put('project',project);
    const preview=await f.api<WorkspaceBindingPreview>(f.owner.token,route+'/preview','POST',{serverId:'configured:local',path:path.join(f.root,'repo')});assert.equal(preview.status,200);
    const invalid=await f.api(f.owner.token,route+'/bind','POST',{previewId:preview.data.id,verifyRecipeIds:['old-check'],deploymentRecipeId:'new-release'});
    assert.equal(invalid.status,400);assert.equal(invalid.data.code,'VERIFY');assert.equal(f.store.require<Project>('project',project.id).targetId,'previous-target');
    const invalidRelease=await f.api(f.owner.token,route+'/bind','POST',{previewId:preview.data.id,verifyRecipeIds:['new-check'],deploymentRecipeId:'old-release'});
    assert.equal(invalidRelease.status,400);assert.equal(invalidRelease.data.code,'DEPLOY');assert.equal(f.store.require<Project>('project',project.id).workspace,'previous-folder');
    const bound=await f.api<Project>(f.owner.token,route+'/bind','POST',{previewId:preview.data.id,verifyRecipeIds:['new-check'],deploymentRecipeId:'new-release',workspaceIsolation:'shared'});
    assert.equal(bound.status,200);assert.equal(bound.data.targetId,'local');assert.equal(bound.data.workspace,'repo');assert.deepEqual(bound.data.verifyRecipeIds,['new-check']);assert.equal(bound.data.deploymentRecipeId,'new-release');
    assert.equal(bound.data.workspaceIsolation,'shared');
});

test('the runner proposes its observed account home only when the registered root admits it',async t=>{
    const f=await fixture(t), serverId='configured:local';
    t.mock.method(os,'homedir',()=>path.join(f.root,'repo'));
    const home=await f.workbench.projectDestination(f.admin.user,serverId);
    assert.equal(home.path,path.join(f.root,'repo'));assert.equal(home.relativePath,'repo');
    assert.equal(f.workbench.list(f.admin.user).servers[0].defaultPath,home.path);
    await f.workbench.update(f.admin.user,serverId,{expectedVersion:1,rootPath:path.join(f.root,'empty')});
    const restricted=await f.workbench.projectDestination(f.admin.user,serverId);
    assert.equal(restricted.path,path.join(f.root,'empty'));assert.equal(restricted.relativePath,'empty');
    await assert.rejects(f.workbench.projectDestination(f.admin.user,serverId,home.path),{code:'WORKSPACE_ROOT'});
});

test('server chat filename observations and pages match Explorer on the selected registration', async t => {
    const f = await fixture(t);
    const local = f.config.targets[0]!;
    const secondRoot = path.join(f.directory, 'second', 'home');
    await mkdir(secondRoot, {recursive:true});
    const second = {...local, id:'second', workspaceRoot:secondRoot};
    f.config.targets.push(second);
    const actor = f.admin.user;
    const project = {...f.project(actor), serverConversationHome:true as const, workspace:'.'};
    const signal = AbortSignal.timeout(15000);
    async function read(target:typeof local, name:string, args:Record<string,string>) {
        const scope = {...project, serverId:'configured:' + target.id, targetId:target.id};
        const inspect = () => f.workbench.inspectConversationTool(actor,scope,name,args);
        inspect();
        const result = await executeTool({name,arguments:JSON.stringify(args)}, {
            target, workspace:'.', signal, assertReadable:inspect, approve:async()=>false
        }, true, true, false, true);
        assert.equal(result.ok,true,result.output);
        f.workbench.inspectConversationTool(actor,scope,name,args,result);
        assert.deepEqual(JSON.parse(result.output),result.data);
        return result.data as WorkspaceFileObservation;
    }
    const names = (registered:boolean) => toolDefinitions(local,true,true,false,registered).map(tool=>tool.name);
    assert.ok(names(true).includes('find_files'));
    assert.ok(names(false).includes('find_files'),'Filename search also applies to ordinary authorized workspaces.');

    const needle = 'rpc_clients.py';
    await mkdir(path.join(f.root, 'repo', 'rpc'));
    await writeFile(path.join(f.root, 'repo', 'rpc', needle), 'visible');
    await writeFile(path.join(f.root, '.ssh', needle), 'protected');
    await writeFile(path.join(secondRoot, 'unique.txt'), 'second server');
    const found = await read(local,'find_files',{query:needle,directory:'repo'});
    assert.deepEqual(found.entries,[{path:'repo/rpc/'+needle,name:needle,kind:'file'}]);
    assert.equal(found.serverId,'configured:local');
    assert.equal(found.directory,'repo'); assert.equal(found.query,needle); assert.equal(found.complete,true);
    const explorer = await f.workbench.findServerFiles(actor,found.serverId,undefined,needle,signal);
    assert.deepEqual((await read(local,'find_files',{query:needle})).entries.map(e=>e.path),
        explorer.entries.map(e=>path.relative(f.root,e.path)));
    const elsewhere = await read(second,'find_files',{query:needle});
    assert.equal(elsewhere.serverId,'configured:second'); assert.deepEqual(elsewhere.entries,[]);
    await assert.rejects(read(local,'find_files',{query:needle,directory:secondRoot}));
    await assert.rejects(read(local,'find_files',{query:needle,directory:'.ssh'}));
    await assert.rejects(read(local,'find_files',{query:needle,directory:'innocent'}));

    const pageDir = path.join(f.root,'empty');
    await Promise.all(Array.from({length:205},(_,i)=>writeFile(path.join(pageDir,'sample-'+i),'')));
    const first = await read(local,'list_files',{directory:'empty'});
    const webFirst = await f.workbench.tree(actor,found.serverId,pageDir,undefined,signal);
    assert.deepEqual(first.entries.map(e=>e.path),webFirst.entries.map(e=>path.relative(f.root,e.path)));
    assert.equal(first.nextCursor,webFirst.nextCursor); assert.equal(first.complete,false);
    const more = await read(local,'list_files',{directory:'empty',cursor:first.nextCursor!});
    assert.equal(more.entries.length,5); assert.equal(more.nextCursor,undefined);
    assert.equal(new Set([...first.entries,...more.entries].map(e=>e.path)).size,205);
    await assert.rejects(read(second,'list_files',{cursor:first.nextCursor!}));
    await writeFile(path.join(pageDir,'added'),'');
    await assert.rejects(read(local,'list_files',{directory:'empty',cursor:first.nextCursor!}));

    await mkdir(path.join(secondRoot,'vendor'));
    await writeFile(path.join(secondRoot,'vendor',needle),'outside default name-scan coverage');
    assert.equal((await read(second,'find_files',{query:needle})).complete,false);
    const earlierRunner = {ok:true, data:{rootPath:secondRoot,truncated:false,entries:[]},output:'',evidence:[]};
    f.workbench.inspectConversationTool(actor,{...project,targetId:second.id,serverId:'configured:second'},'find_files',{query:needle},earlierRunner);
    assert.equal(JSON.parse(earlierRunner.output).complete,false);

    const wrong = {ok:true, data:{rootPath:secondRoot,truncated:false,entries:[]},output:'',evidence:[]};
    assert.throws(()=>f.workbench.inspectConversationTool(actor,{...project,targetId:local.id,serverId:found.serverId},
        'find_files',{query:needle},wrong),{code:'WORKSPACE_CHANGED'});
});

test('Git pages continue to nested checkouts within the chosen folder, including delegated scans without exposing cursors',async t=>{
    const f=await fixture(t); await f.grant({memberIds:[f.viewer.user.id]});
    const endpoint='/api/workbench/servers/configured%3Alocal/repositories';
    const base=path.join(f.root,'repo'), route=endpoint+'?root='+encodeURIComponent(base);
    const add=(...parts:string[])=>mkdir(path.join(...parts,'.git'),{recursive:true});
    await add(f.root,'empty');
    await add(base);
    await add(base,'.ssh','secret');
    await add(base,'vendor','a','b','c','d','e','f','nested');
    await symlink(path.join(f.root,'empty'),path.join(base,'alias'));
    for (let n=0;n<260;n++) await add(base,'team',String(n).padStart(3,'0'));
    const first=await f.api<WorkbenchScan>(f.owner.token,route);
    assert.equal(first.status,200);
    assert.equal(first.data.rootPath,base);
    assert.match(first.data.nextCursor!,/^git_[a-f0-9]{32}$/);
    const cursor=first.data.nextCursor!;
    const next=route+'&cursor='+cursor;
    assert.equal((await f.api(f.viewer.token,next)).status,409);
    assert.equal((await f.api(f.owner.token,endpoint+'?cursor='+cursor)).status,409);
    const repositories:string[]=[];
    let page=first.data;
    for(;;) {
        assert.equal(page.truncated,false);
        repositories.push(...page.entries.map(entry=>entry.path));
        if(!page.nextCursor) break;
        page=(await f.api<WorkbenchScan>(f.owner.token,route+'&cursor='+page.nextCursor)).data;
    }
    assert.equal((await f.api(f.owner.token,next)).status,409);
    assert.equal(repositories.length,262);
    assert.equal(new Set(repositories).size,262);
    assert.equal(repositories[0],base);
    assert.equal(repositories.at(-1),path.join(base,'vendor/a/b/c/d/e/f/nested'));
    assert.equal((await f.api(f.owner.token,endpoint+'?root='+encodeURIComponent(f.directory))).status,403);
    assert.equal((await f.api(f.owner.token,endpoint+'?root='+encodeURIComponent(path.join(base,'.ssh')))).status,403);
});

test('server and project chat lookup include Artifacts in one exact name query with the original access boundaries',async t=>{
    const f=await fixture(t);
    await f.grant({memberIds:[f.viewer.user.id]});
    const journal=path.join(f.root,'repo','journal');
    f.config.targets[0].runnerStateDirectory=journal;
    for (const dir of ['repo/Artifacts/shots','repo/build','repo/journal','empty','.ssh']) {
        await mkdir(path.join(f.root,dir),{recursive:true});
        await writeFile(path.join(f.root,dir,'hero.png'),'example');
    }
    const output='project/Artifacts/build/sample.exe';
    const binary=path.join(f.root,'repo',output);
    await mkdir(path.dirname(binary),{recursive:true});
    await mkdir(path.join(f.root,'repo','other/Artifacts/build'),{recursive:true});
    await writeFile(binary,'sample');
    await writeFile(path.join(f.root,'repo','hero.png.bak'),'extra');
    const p=f.project();
    f.store.put('project',{...p,targetId:'local',workspace:'repo'});
    const url='/api/workbench/servers/configured%3Alocal/files/find?view=explorer&locate=1&q=hero.png&path=';
    for (const address of [url+encodeURIComponent(path.join(f.root,'repo')),'/api/projects/'+p.id+'/files/find?view=explorer&locate=1&q=hero.png']) {
        const {status,data}=await f.api<WorkbenchScan>(f.owner.token,address);
        assert.equal(status,200);
        assert.deepEqual(data.entries.map(e=>e.path),[path.join(f.root,'repo','Artifacts','shots','hero.png')]);
        const exact=await f.api<WorkbenchScan>(f.owner.token,address.replace('q=hero.png','q=shots%2Fhero.png'));
        assert.deepEqual(exact.data.entries,data.entries);
        const other=await f.api<WorkbenchScan>(f.owner.token,address.replace('q=hero.png','q=portrait%2Fhero.png'));
        assert.deepEqual(other.data.entries,[]);
        const generated=address.replace('q=hero.png','q=Artifacts%2Fbuild%2Fsample.exe');
        const lookup=async (url:string)=>(await f.api<WorkbenchScan>(f.owner.token,url)).data.entries;
        assert.deepEqual((await lookup(generated)).map(e=>e.path),[binary]);
        assert.deepEqual(await lookup(generated.replace('locate=1','locate=exact')),[]);
        assert.deepEqual((await lookup(generated.replace('locate=1','locate=exact').replace('q=','q=project%2F'))).map(e=>e.path),[binary]);
        assert.equal((await f.api(f.owner.token,generated.replace('sample.exe','.env'))).status,400);
        assert.equal((await f.api(f.owner.token,address.replace('q=hero.png','q=..%2Fhero.png'))).status,400);
    }
    assert.equal((await f.api(f.other.token,url+encodeURIComponent(f.root))).status,404);
});

test('SSH chat links distinguish a missing path from denied access, unsupported previews and transport failures',async t=>{
    const f=await fixture(t);
    const target=f.config.targets[0]!;
    Object.assign(target,{kind:'ssh',sshHost:'fixture',runnerStateDirectory:path.join(f.directory,'journal')});
    const config=path.join(f.directory,'runner.json');
    await writeFile(config,JSON.stringify({targets:[target]}));
    const argv=[process.execPath,path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts'),'--config',config,'--target',target.id];
    const ssh=path.join(f.directory,'ssh');
    await writeFile(ssh,'#!/bin/sh\nexec '+argv.map(quoteRemote).join(' ')+'\n',{mode:0o700});
    const previous=process.env.PATH;
    process.env.PATH=f.directory+path.delimiter+previous;
    t.after(()=>{process.env.PATH=previous;});
    await f.grant();
    const project=f.project();
    f.store.put('project',{...project,targetId:target.id,workspace:'repo'});
    const directory=path.join(f.root,'repo','game','Artifacts','shots');
    await mkdir(directory,{recursive:true});
    const image=path.join(directory,'hero.gif');
    await writeFile(image,Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64'));
    await writeFile(path.join(f.root,'repo','blob.dat'),Buffer.from([0,1]));
    const base='/api/projects/'+project.id;
    const request=(suffix:string)=>f.api(f.owner.token,base+suffix);
    const failure=async(suffix:string,status:number,code:string)=>{
        const reply=await request(suffix);
        assert.deepEqual([reply.status,reply.data.code],[status,code]);
    };
    await failure('/file?path=city.gd',404,'PATH_NOT_FOUND');
    await failure('/file?path=shots/hero.gif',404,'PATH_NOT_FOUND');
    await failure('/files?path=shots',404,'PATH_NOT_FOUND');
    await failure('/files?path=main.ts',400,'DIRECTORY');
    const match=await f.api<WorkbenchScan>(f.owner.token,base+'/files/find?view=explorer&locate=1&q=shots%2Fhero.gif');
    assert.deepEqual(match.data.entries.map(entry=>entry.path),[image]);
    assert.equal((await request('/file?path=game/Artifacts/shots/hero.gif')).data.imageMime,'image/gif');
    const generated=path.join(f.root,'repo','game','Artifacts','dist','bundle.js');
    await mkdir(path.dirname(generated),{recursive:true});
    await mkdir(path.join(f.root,'repo','other','Artifacts','dist'),{recursive:true});
    await writeFile(generated,'sample');
    const query=base+'/files/find?view=explorer&locate=1&q=Artifacts%2Fdist%2Fbundle.js';
    assert.deepEqual((await f.api<WorkbenchScan>(f.owner.token,query)).data.entries.map(e=>e.path),[generated]);
    await failure('/file?path=game/Artifacts/dist/bundle.js',403,'PROTECTED_PATH');
    const scene='game/scenes/maps/city/blocks/park/actors/main/player.gd';
    const absolute=path.join(f.root,'repo','team',scene);
    await mkdir(path.dirname(absolute),{recursive:true});
    await writeFile(absolute,'');
    const alias=path.join(f.root,'repo','another','game');
    await mkdir(alias,{recursive:true});
    await symlink(path.join(f.root,'repo','team','game','scenes'),path.join(alias,'scenes'));
    const conflicting=path.join(f.root,'repo','conflict',path.dirname(scene));
    await mkdir(path.dirname(conflicting),{recursive:true});
    await writeFile(conflicting,'file with the same name as a folder in another project');
    const deep=await f.api<WorkbenchScan>(f.owner.token,base+'/files/find?view=explorer&locate=1&q='+encodeURIComponent(scene));
    assert.equal(deep.status,200);
    assert.deepEqual(deep.data.entries.map(entry=>entry.path),[absolute]);
    await symlink(directory,path.join(f.root,'repo','alias'));
    await failure('/file?path=alias/hero.gif',403,'PATH_BOUNDARY');
    await failure('/file?path=blob.dat',415,'FILE_ENCODING');
    await writeFile(ssh,'#!/bin/sh\nexit 1\n');
    await failure('/file?path=city.gd',502,'SERVER_UNREACHABLE');
});

test('native terminal context checks the same grants and protected paths as the server PTY without opening a shell',async t=>{
    const f=await fixture(t),route='/api/workbench/servers/configured%3Alocal/terminal-context';
    const cwd=path.join(f.root,'repo');
    await f.grant({memberIds:[f.other.user.id]});
    const result=await f.api(f.owner.token,route,'POST',{path:cwd});
    assert.equal(result.status,200);
    assert.deepEqual(result.data,{userId:f.owner.user.id,serverId:'configured:local',targetId:'local',path:cwd,
        machineIdentity:await machineFingerprint(),directoryIdentity:directoryIdentity(await stat(cwd))});
    for(const user of [f.viewer,f.other]) assert.equal((await f.api(user.token,route,'POST',{path:cwd})).status,403);
    for(const target of [f.directory,path.join(f.root,'.ssh')])
        assert.equal((await f.api(f.owner.token,route,'POST',{path:target})).status,403);
    assert.equal((await f.api(f.owner.token,route,'POST',{path:cwd,command:'test'})).status,400);
});

test('Explorer trashes a single server file even at a browsing root without a project, using a fresh identity and receipt',async t=>{
    const f=await fixture(t),route='/api/workbench/servers/configured%3Alocal/trash';
    const file=path.join(f.root,'Report à #1.bin'),data=Buffer.from([255,0,9,10]);
    f.config.targets[0].workspaceSubdirectoriesOnly=true;
    await f.grant({memberIds:[f.other.user.id]});
    await writeFile(file,'old');
    const inspect=(token=f.owner.token)=>f.api<WorkbenchEntryIdentity>(token,route+'?path='+encodeURIComponent(file));
    const post=(identity:string,token=f.owner.token)=>f.api<WorkbenchTrashResult>(token,route,'POST',{path:file,identity});
    const stale=await inspect();
    assert.equal(stale.status,200,JSON.stringify(stale.data));
    assert.equal((await inspect(f.viewer.token)).status,403);
    assert.equal((await post(stale.data.identity,f.other.token)).status,403);
    await writeFile(file,data);
    assert.equal((await post(stale.data.identity)).status,409);
    assert.deepEqual(await readFile(file),data);
    const item=await inspect();
    const moved=await post(item.data.identity);
    assert.equal(moved.status,200,JSON.stringify(moved.data));
    assert.equal(moved.data.path,file);
    assert.deepEqual(await readFile(moved.data.trashPath),data);
    await assert.rejects(stat(file),{code:'ENOENT'});
    const [receipt]=f.store.all<{id:string;resource:{path:string};status:string}>('file-operation');
    assert.equal(receipt.resource.path,file);
    assert.equal(receipt.status,'succeeded');
    assert.equal((await f.api(f.owner.token,route+'/'+receipt.id)).status,200);
    assert.equal((await f.api(f.other.token,route+'/'+receipt.id)).status,404);
    assert.equal((await f.api(f.owner.token,route+'?path='+encodeURIComponent(moved.data.trashPath))).status,403);
});

test('server trash refuses directories, protected files, links, private projects, traversal and quarantined paths',async t=>{
    const f=await fixture(t),route='/api/workbench/servers/configured%3Alocal/trash';
    await f.grant();
    const inspect=(name:string)=>f.api<WorkbenchEntryIdentity>(f.owner.token,route+'?path='+encodeURIComponent(name));
    const post=(name:string,identity='a'.repeat(64))=>f.api(f.owner.token,route,'POST',{path:name,identity});
    const file=path.join(f.root,'repo','main.ts'),link=path.join(f.root,'link');
    await symlink(file,link);
    for (const name of [f.root,path.join(f.root,'repo'),path.join(f.root,'.ssh/config'),link,path.join(f.directory,'other'),f.root+'/../bad']) {
        assert.ok([400,403].includes((await inspect(name)).status),name);
    }
    assert.equal((await post(path.join(f.root,'repo'))).status,403);
    assert.equal((await post(path.join(f.root,'.ssh/config'))).status,403);
    assert.equal((await post(f.root+'/../bad')).status,400);
    const fresh=await inspect(file);
    f.store.put('file-operation',{id:'op',projectId:'other',status:'uncertain',
        resource:{machineId:'local:'+os.hostname(),path:file}});
    assert.equal((await post(file,fresh.data.identity)).data.code,'RESOURCE_QUARANTINED');
    f.store.put('project',{...f.project(f.other.user),targetId:'local',workspace:'repo'});
    assert.equal((await inspect(file)).status,404);
    assert.equal((await post(file,fresh.data.identity)).status,404);
    assert.equal(await readFile(file,'utf8'),'export const answer = 42;\n');
});

test('Explorer server and project POST upload arbitrary bytes including empty and 5 MiB files, without replacing an entry',async t=>{
    const f=await fixture(t),route='/api/workbench/servers/configured%3Alocal/upload';
    f.config.targets[0].workspaceSubdirectoriesOnly=true;
    await f.grant({memberIds:[f.other.user.id]});
    const post=(body:unknown,token=f.owner.token)=>f.api(token,route,'POST',body);
    const parent=path.join(f.root,'repo'),name='test à.bin',bytes=Buffer.from([255,0,1,13,10,128,195,181]);
    const input={parent,name,content:bytes.toString('base64')};
    assert.equal((await post(input,f.viewer.token)).status,403);
    assert.equal((await post(input,f.other.token)).status,403);
    const success=await post(input);
    assert.equal(success.status,201,JSON.stringify(success.data));
    assert.deepEqual(success.data,{path:path.join(parent,name),bytes:bytes.length,sha256:hash(bytes)});
    const collision=await post({...input,content:''});
    assert.equal(collision.status,409);
    assert.equal(collision.data.code,'FILE_EXISTS');
    assert.deepEqual(await readFile(path.join(parent,name)),bytes);
    assert.equal((await post({parent:f.root,name:'zero',content:''})).status,201);
    assert.equal((await stat(path.join(f.root,'zero'))).size,0);
    const project={...f.project(),targetId:'local',workspace:'repo'};
    f.store.put('project',project);
    const url='/api/projects/'+project.id+'/files/upload';
    const upload=(body:unknown,token=f.owner.token)=>f.api(token,url,'POST',body);
    await mkdir(path.join(parent,'nested'));
    const large=Buffer.alloc(5*1024*1024,252),file=path.join(parent,'nested',name);
    const data={parent:path.dirname(file),name,content:large.toString('base64')};
    assert.equal((await upload({...data,content:'',parent:f.root})).status,403);
    assert.equal((await upload({...data,content:''},f.viewer.token)).status,403);
    const result=await upload(data);
    assert.equal(result.status,201,JSON.stringify(result.data));
    assert.deepEqual(result.data,{path:file,bytes:large.length,sha256:hash(large)});
    assert.deepEqual(await readFile(file),large);
    const tooBig=await upload({...data,name:'large',content:Buffer.alloc(5*1024*1024+1).toString('base64')});
    assert.equal(tooBig.status,413);
    assert.equal(tooBig.data.code,'UPLOAD_SIZE');
    assert.ok(!JSON.stringify(f.store.all('file-operation')).includes(input.content));
});

test('Explorer upload rejects unsafe names, symlinks, altered payloads, private folders and uncertain resources',async t=>{
    const f=await fixture(t),url='/api/workbench/servers/configured%3Alocal/upload';
    await f.grant();
    const parent=path.join(f.root,'empty'),name='file';
    const post=(body:unknown)=>f.api(f.owner.token,url,'POST',{parent,name,content:'YWJj',...body as object});
    for (const invalid of ['','.', '..', 'a/b','a\\b','../escape','C:ads','\ud800','CON.txt','a.','x\0y','ü'.repeat(90)+'Ω'.repeat(50)])
        assert.equal((await post({name:invalid})).data.code,'UPLOAD_NAME');
    for (const invalid of ['.ssh','.git','api_keys.json','.env','key.pem'])
        assert.equal((await post({name:invalid})).data.code,'PROTECTED_PATH');
    for (const content of ['a','/x==','YWI','YQ==\n','-_==',false,null])
        assert.equal((await post({content})).data.code,'UPLOAD_DATA');
    assert.equal((await post({overwrite:true})).data.code,'UPLOAD_DATA');
    assert.equal((await post({parent:f.root+'/empty/../repo'})).data.code,'UPLOAD_NAME');
    assert.equal((await post({parent:f.directory})).status,403);
    assert.equal((await post({parent:path.join(f.root,'innocent')})).status,403);
    await symlink(path.join(f.root,'repo','main.ts'),path.join(parent,'link'));
    assert.equal((await post({name:'link'})).data.code,'FILE_EXISTS');
    assert.equal(await readFile(path.join(f.root,'repo','main.ts'),'utf8'),'export const answer = 42;\n');
    f.store.put('project',{...f.project(f.other.user),targetId:'local',workspace:'repo'});
    assert.equal((await post({parent:path.join(f.root,'repo')})).status,404);
    f.store.put('file-operation',{id:'op',projectId:'other',status:'uncertain',
        resource:{machineId:'local:'+os.hostname(),path:path.join(parent,name)}});
    assert.equal((await post({})).data.code,'RESOURCE_QUARANTINED');
    assert.equal((await post({name:'sibling'})).status,201);
    await assert.rejects(stat(path.join(parent,name)),{code:'ENOENT'});
});

test('Explorer upload rechecks developer access after attestation and rejects a replaced project directory',async t=>{
    const f=await fixture(t),server='configured:local',parent=path.join(f.root,'repo');
    await f.grant({developerIds:[f.other.user.id]});
    const route='/api/workbench/servers/configured%3Alocal/upload',input={parent,name:'new',content:'AQ=='};
    const proof=await f.workbench.verify(f.owner.user,server,parent);
    const project={...f.project(),targetId:'local',serverId:server,workspace:'repo',serverDirectory:{
        path:parent,machineIdentity:proof.machineIdentity,directoryIdentity:proof.directoryIdentity
    }};
    const verify=f.workbench.verify.bind(f.workbench);
    const mock=t.mock.method(f.workbench,'verify',async (...args:Parameters<typeof verify>)=>{
        const current=await verify(...args);
        const entry=f.store.require<{id:string;developerIds:string[]}>('workbench-server',server);
        f.store.put('workbench-server',{...entry,developerIds:[]});
        return current;
    });
    const lost=await f.api(f.other.token,route,'POST',input);
    assert.ok([403,404,409].includes(lost.status));
    assert.equal(mock.mock.callCount(),1);
    mock.mock.restore();
    await assert.rejects(stat(path.join(parent,input.name)),{code:'ENOENT'});
    f.store.put('project',project);
    await rename(parent,parent+'-moved');
    await mkdir(parent);
    const replaced=await f.api(f.owner.token,'/api/projects/'+project.id+'/files/upload','POST',input);
    assert.equal(replaced.data.code,'WORKSPACE_CHANGED');
    await assert.rejects(stat(path.join(parent,input.name)),{code:'ENOENT'});
});
