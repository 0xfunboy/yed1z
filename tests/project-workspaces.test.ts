import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { request } from 'node:http';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { hash } from '../src/util.ts';
import { defaultConfig } from '../src/config.ts';
import { assertWorkspaceCompatibility } from '../src/project-workspaces.ts';
import { archivedProjectServer } from '../src/shared/conversation-archive.ts';
import type { Bootstrap, Conversation, Project } from '../src/contracts.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import type { ServerAttestation, WorkbenchServer, WorkspaceBindingPreview } from '../src/workbench-types.ts';

async function fixture(t: test.TestContext) {
    const root = await mkdtemp(path.join(tmpdir(),'yed1z-team-workspaces-'));
    const workspaceRoot = path.join(root,'projects');
    await mkdir(workspaceRoot);
    await symlink(workspaceRoot,path.join(root,'alias'));
    const local: ExecutionTarget = {id:'local',nodeId:'one',kind:'local',workspaceRoot,commands:[]};
    const alias: ExecutionTarget = {...local,id:'local-alias',nodeId:'two',workspaceRoot:path.join(root,'alias')};
    const newApp = () => new Application({directory:path.join(root,'state'),staticDir:root,config:{
        ...defaultConfig(),port:0,publicDashboard:false,targets:[local,alias],providers:[],nodes:[],resourceGroups:[],
    }});
    let app = newApp();
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Funboy','operator'), collaborator=app.store.createUser('Cooper','operator'),
        admin=app.store.createUser('Admin','admin'), stranger=app.store.createUser('Sara','operator');
    let base='http://127.0.0.1:'+await app.listen();
    const restart = async () => { await app.close(); app = newApp(); base='http://127.0.0.1:'+await app.listen(); };
    async function api<T>(token:string,url:string,method='GET',input?:unknown) {
        const res=await fetch(base+url,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:input?JSON.stringify(input):undefined});
        return {status:res.status,data:await res.json() as T};
    }
    const create=(token:string,input:object)=>api<Project>(token,'/api/projects','POST',{name:'Shared name',targetId:local.id,...input});
    return {workspaceRoot,get app() { return app; },owner,collaborator,stranger,admin,api,create,restart};
}

test('operator workspaces group only visible projects; creating, sharing and revoking preserve directory ownership',async t=>{
    const f=await fixture(t);
    const first=await f.create(f.owner.token,{}), second=await f.create(f.owner.token,{workspace:'  '}), third=await f.create(f.collaborator.token,{});
    for(const entry of [first,second,third]) {
        assert.equal(entry.status,201,JSON.stringify(entry.data));
        assert.equal(entry.data.visibility,'private');
        assert.ok((await stat(path.join(f.workspaceRoot,entry.data.workspace!))).isDirectory());
        assert.ok(entry.data.workspace?.includes('/'+entry.data.ownerId+'/'));
    }
    assert.equal(first.data.workspaceId,second.data.workspaceId);
    assert.notEqual(first.data.workspace,second.data.workspace);
    assert.notEqual(first.data.workspaceId,third.data.workspaceId);
    const url='/api/projects/'+first.data.id;
    assert.equal((await f.api(f.admin.token,url+'/execution-context')).status,404);
    assert.equal((await f.api(f.owner.token,url+'/developers','PATCH',{add:[f.collaborator.user.id]})).status,200);
    const state=(await f.api<Bootstrap>(f.collaborator.token,'/api/bootstrap')).data;
    const shared=state.workspaces!.find(a=>a.id===first.data.workspaceId)!;
    assert.deepEqual(shared.projectIds,[first.data.id]);assert.equal(shared.ownerName,'Funboy');
    assert.ok(!state.projects.some(p=>p.id===second.data.id));
    assert.ok(!(await f.api<Bootstrap>(f.stranger.token,'/api/bootstrap')).data.workspaces!.some(a=>a.id===shared.id));
    const renamed=await f.api<Project>(f.owner.token,url,'PATCH',{name:'New name',workspace:''});
    assert.equal(renamed.status,200);assert.equal(renamed.data.workspace,first.data.workspace);
    assert.equal((await f.create(f.collaborator.token,{workspace:first.data.workspace})).status,403);
    assert.equal((await f.create(f.collaborator.token,{workspace:'someone-elses-checkout'})).status,403);
    f.app.store.put('approval',{id:'old-check',projectId:first.data.id,ownerId:f.collaborator.user.id,title:'Private build'});
    assert.ok((await f.api<Bootstrap>(f.collaborator.token,'/api/bootstrap')).data.approvals.some(a=>a.id==='old-check'));
    assert.equal((await f.api(f.owner.token,url+'/developers','PATCH',{remove:[f.collaborator.user.id]})).status,200);
    const revoked=(await f.api<Bootstrap>(f.collaborator.token,'/api/bootstrap')).data;
    assert.ok(!revoked.workspaces!.some(a=>a.id===shared.id));
    assert.ok(!revoked.approvals.some(a=>a.id==='old-check'));
});

test('new personal areas stay separate from saved legacy bindings and reserve both roots',async t=>{
    const f=await fixture(t), {owner,collaborator,admin}=f;
    const legacyRoot='yed1z-lab/workspaces', currentRoot='YED1Z/workspaces';
    const oldArea=legacyRoot+'/'+owner.user.id;
    const saved=(await f.create(owner.token,{targetId:''})).data;
    const workspace=oldArea+'/saved', workspaceId='ws_'+hash(JSON.stringify([owner.user.id,'local',oldArea])).slice(0,32);
    await mkdir(path.join(f.workspaceRoot,workspace),{recursive:true});
    f.app.store.put('project',{...saved,targetId:'local',workspace,workspaceId});
    await f.restart();
    const renamed=await f.api<Project>(owner.token,'/api/projects/'+saved.id,'PATCH',{name:'Saved',workspace:''});
    assert.equal(renamed.status,200);
    assert.equal(renamed.data.workspace,workspace);
    assert.equal(renamed.data.workspaceId,workspaceId);
    const fresh=await f.create(owner.token,{});
    assert.equal(fresh.status,201);
    assert.ok(fresh.data.workspace?.startsWith(currentRoot+'/'+owner.user.id+'/'));
    assert.notEqual(fresh.data.workspaceId,workspaceId);
    const state=(await f.api<Bootstrap>(owner.token,'/api/bootstrap')).data;
    const legacy=state.workspaces!.find(item=>item.id===workspaceId)!;
    assert.equal(legacy.kind,'personal');
    assert.equal(legacy.path,oldArea);
    assert.deepEqual(legacy.projectIds,[saved.id]);
    assert.equal((await f.create(owner.token,{workspace:oldArea+'/new'})).status,403);
    for (const root of [legacyRoot,currentRoot]) {
        assert.equal((await f.create(admin.token,{workspace:root})).status,403);
        const foreign=root+'/'+owner.user.id+'/other';
        for (const actor of [collaborator,admin]) assert.equal((await f.create(actor.token,{workspace:foreign})).status,403);
        await assert.rejects(assertWorkspaceCompatibility(f.app.store,f.app.config,
            {...fresh.data,ownerId:admin.user.id,workspace:foreign}),{code:'WORKSPACE_OWNER'});
    }
});

test('team visibility shares the project and files while private chats and private project folders remain scoped',async t=>{
    const f=await fixture(t), {owner,collaborator,admin,stranger}=f;
    f.app.config.workspaceTeamUserIds=[owner.user.id,collaborator.user.id,admin.user.id];
    const privateFolder=await f.create(owner.token,{memberIds:[stranger.user.id]});
    assert.equal(privateFolder.status,201);
    assert.equal(privateFolder.data.visibility,'private');
    assert.deepEqual(privateFolder.data.memberIds,[stranger.user.id]);
    const privateContext=`/api/projects/${privateFolder.data.id}/execution-context`;
    assert.equal((await f.api(collaborator.token,privateContext)).status,404);
    assert.equal((await f.api(stranger.token,privateContext)).status,200);
    const created=await f.create(owner.token,{visibility:'team',memberIds:[stranger.user.id]}); assert.equal(created.status,201);
    const project=created.data, url='/api/projects/'+project.id;
    assert.deepEqual(new Set(project.inheritedMemberIds),new Set([collaborator.user.id,admin.user.id]));
    const directory=path.join(f.workspaceRoot,project.workspace!);
    await writeFile(path.join(directory,'private.txt'),'fixture');
    const conversation=await f.api<{id:string}>(owner.token,'/api/conversations','POST',{projectId:project.id});
    assert.equal(conversation.status,201);
    const transcript=`/api/conversations/${conversation.data.id}/window`;
    assert.equal((await f.api(collaborator.token,url+'/file?path=private.txt')).status,200);
    assert.equal((await f.api(collaborator.token,transcript)).status,404);
    assert.equal((await f.api(admin.token,transcript)).status,404);
    assert.equal((await f.api(owner.token,url+'/developers','PATCH',{remove:[collaborator.user.id]})).status,409);
    const visibility={visibility:'private',expectedVisibility:'team',expectedMembershipRevision:project.membershipRevision};
    assert.equal((await f.api(admin.token,url+'/visibility','PATCH',visibility)).status,403);
    assert.equal((await f.api(owner.token,url+'/visibility','PATCH',visibility)).status,200);
    assert.equal((await f.api(owner.token,url+'/visibility','PATCH',visibility)).status,409);
    for (const actor of [collaborator,admin]) {
        const state=(await f.api<Bootstrap>(actor.token,'/api/bootstrap')).data;
        assert.ok(!state.projects.some(item => item.id===project.id));
        assert.equal((await f.api(actor.token,url+'/file?path=private.txt')).status,404);
        const scope=f.app.config.targets[1];
        const file=encodeURIComponent(path.join(scope.workspaceRoot,project.workspace!,'private.txt'));
        assert.equal((await f.api(actor.token,'/api/workbench/servers/configured%3Alocal-alias/file?path='+file)).status,404);
    }
    assert.equal((await f.api(stranger.token,url+'/file?path=private.txt')).status,200);
    await f.restart();
    assert.equal((await f.api(admin.token,url+'/execution-context')).status,404);
});

test('team members bind identical and nested folders across aliases without exposing private projects or chats', async t => {
    const f = await fixture(t), {owner, collaborator, admin, stranger} = f;
    f.app.config.workspaceTeamUserIds = [owner.user.id, collaborator.user.id, admin.user.id];
    const create = async (token: string, visibility: 'team' | 'private', memberIds: string[] = []) => {
        const result = await f.create(token, {targetId: '', visibility, memberIds});
        assert.equal(result.status, 201);
        return result.data;
    };
    const bind = async (token: string, project: Project, targetId: string, directory: string) => {
        const prefix = `/api/projects/${project.id}/workspace`;
        const preview = await f.api<WorkspaceBindingPreview>(token, `${prefix}/preview`, 'POST', {serverId: `configured:${targetId}`, path: directory});
        assert.equal(preview.status, 200);
        return f.api<Project & {code?: string}>(token, `${prefix}/bind`, 'POST', {previewId: preview.data.id});
    };
    const broad = await create(owner.token, 'team');
    const same = await create(collaborator.token, 'team');
    const nested = await create(admin.token, 'team');
    const localAlias = f.app.config.targets[1];
    localAlias.workspaceRoot = f.workspaceRoot;
    assert.equal((await bind(owner.token, broad, 'local', f.workspaceRoot)).status, 200);
    assert.equal((await bind(collaborator.token, same, localAlias.id, f.workspaceRoot)).data.workspace, '.');
    const folders = '/api/workbench/servers/configured%3Alocal/folders';
    const folder = await f.api<ServerAttestation>(collaborator.token, folders, 'POST', {parent: f.workspaceRoot, name: 'shared'});
    assert.equal(folder.status, 201);
    assert.equal((await bind(admin.token, nested, 'local', folder.data.path)).data.workspace, 'shared');
    const subfolder = await f.api<ServerAttestation>(collaborator.token, folders, 'POST', {parent: folder.data.path, name: 'sub', projectId: same.id});
    assert.equal(subfolder.status, 201);
    await writeFile(path.join(folder.data.path,'team.txt'), 'shared file');
    assert.equal((await f.api(collaborator.token, `/api/projects/${same.id}/file?path=shared/team.txt`)).status, 200);
    assert.equal((await f.api(stranger.token, `/api/projects/${nested.id}/file?path=team.txt`)).status, 404);
    const chat = await f.api<{id: string}>(owner.token, '/api/conversations', 'POST', {projectId: broad.id});
    assert.equal(chat.status, 201);
    assert.equal((await f.api(collaborator.token, `/api/conversations/${chat.data.id}/window`)).status, 404);

    const privateProject = await create(collaborator.token, 'private');
    const otherAudience = await create(collaborator.token, 'team', [stranger.user.id]);
    for (const project of [privateProject, otherAudience]) {
        assert.equal((await bind(collaborator.token, project, 'local', folder.data.path)).data.code, 'WORKSPACE_OVERLAP');
    }
    const prefix = `/api/projects/${same.id}`;
    assert.equal((await f.api(collaborator.token, prefix + '/visibility', 'PATCH', {visibility: 'private', expectedVisibility: 'team', expectedMembershipRevision: same.membershipRevision})).status, 409);
    assert.equal((await f.api(collaborator.token, prefix + '/developers', 'PATCH', {add: [stranger.user.id]})).status, 409);
    assert.equal((await f.api(collaborator.token, prefix, 'PATCH', {memberIds: [...same.memberIds, stranger.user.id], expectedMemberIds: same.memberIds})).status, 409);
    const stored = f.app.store.require<Project>('project', same.id);
    assert.equal(stored.visibility, 'team');
    assert.deepEqual(stored.memberIds, same.memberIds);
});

test('project removal respects owners and journals, erases scoped data, and preserves shared files across restart', async t => {
    const f = await fixture(t);
    const project = (await f.create(f.owner.token, { memberIds:[f.collaborator.user.id,f.admin.user.id] })).data;
    const other = (await f.create(f.collaborator.token, { memberIds:[f.admin.user.id] })).data;
    const url = '/api/projects/' + project.id;
    const remove = (token: string) => f.api<{ code?:string }>(token, url, 'DELETE');
    const st = f.app.store;
    const scope = { projectId:project.id, ownerId:f.collaborator.user.id };
    const file = path.join(f.workspaceRoot, project.workspace!, 'keep.txt');
    await writeFile(file, 'original checkout');
    const shared = f.app.knowledge.addArtifact(f.collaborator.user, project.id, 'copy.txt', 'shared bytes');
    const retained = f.app.knowledge.addArtifact(f.collaborator.user, other.id, 'keep.txt', 'shared bytes');
    const unique = f.app.knowledge.addArtifact(f.owner.user, project.id, 'private.txt', 'private bytes');
    const memory = f.app.knowledge.addMemory(f.owner.user, project.id, {kind:'decision',title:'Private',content:'Project decision'});
    const viewer = st.createUser('Viewer', 'viewer');
    assert.equal((await remove(viewer.token)).status,403);
    assert.equal((await remove(f.stranger.token)).status,404);
    assert.equal((await remove(f.collaborator.token)).status,403);
    const run = { id:'completed-run', ...scope, status:'running', tasks:[] };
    st.put('run',run);
    assert.equal((await remove(f.owner.token)).data.code,'ACTIVE_RUN');
    st.put('run',{ ...run, status:'failed', operations:[{ id:'uncertain-command',state:'uncertain' }] });
    assert.equal((await remove(f.admin.token)).data.code,'WORKSPACE_BUSY');
    assert.equal(st.require<{operations:{state:string}[]}>('run',run.id).operations[0]!.state,'uncertain');
    st.put('run',{ ...run, status:'failed', operations:[] });
    st.put('file-operation',{ id:'file-journal', ...scope, status:'running' });
    assert.equal((await remove(f.owner.token)).data.code,'WORKSPACE_BUSY');
    st.put('file-operation',{ id:'file-journal', ...scope, status:'succeeded' });
    st.put('lifecycle-operation',{id:'node-journal',ownerId:scope.ownerId,runId:run.id,state:'uncertain'});
    assert.equal((await remove(f.admin.token)).data.code,'LIFECYCLE_UNCERTAIN');
    st.put('lifecycle-operation',{id:'node-journal',ownerId:scope.ownerId,runId:run.id,state:'completed'});
    for (const kind of ['conversation','context-manifest','ui-draft','approval','evidence','journey-note','git-selection']) {
        st.put(kind,{id:'example-'+kind,...scope,conversationId:'example-conversation'});
    }
    st.emit({...scope,type:'state.changed',text:'private event'});
    // Start sending an attachment while the project exists. Its final byte
    // arrives after the deletion has committed.
    const address = f.app.server.address();
    assert.ok(address && typeof address !== 'string');
    const received = new Promise<void>(resolve => f.app.server.once('request', () => resolve()));
    const upload = request({hostname:'127.0.0.1',port:address.port,path:'/api/artifacts',method:'POST',
        headers:{authorization:'Bearer '+f.owner.token,'content-type':'application/json'}});
    const uploadStatus = new Promise<number|undefined>((resolve,reject) => {
        upload.on('response',response=>{response.resume();resolve(response.statusCode);});
        upload.on('error',reject);
    });
    const content = JSON.stringify({projectId:project.id,name:'late.txt',content:'Delayed document'});
    upload.write(content.slice(0,-1));
    await received;
    assert.equal((await remove(f.owner.token)).status,200);
    upload.end('}');
    assert.equal(await uploadStatus,404);
    assert.equal((await remove(f.owner.token)).status,200);
    assert.equal(st.db.prepare('SELECT id FROM entities WHERE project=?').get(project.id),undefined);
    assert.equal(st.db.prepare('SELECT id FROM memory_versions WHERE id=?').get(memory.id),undefined);
    assert.equal(st.db.prepare('SELECT 1 FROM chunks_fts WHERE document=?').get(unique.id),undefined);
    assert(!st.replay(scope.ownerId).some(e=>e.projectId===project.id));
    assert.equal(st.require<{state:string}>('lifecycle-operation','node-journal').state,'completed');
    await assert.rejects(stat(path.join(f.app.knowledge.blobDir, unique.sha256)),{code:'ENOENT'});
    assert.equal(shared.sha256,retained.sha256);
    assert.equal(await readFile(file,'utf8'),'original checkout');
    assert.equal((await f.api(f.owner.token, '/api/artifacts/'+unique.id)).status,404);
    assert.equal((await f.api(f.collaborator.token, '/api/artifacts/'+retained.id)).status,200);
    assert.throws(()=>st.put('project',project),{code:'PROJECT_DELETED'});
    assert.throws(()=>st.put('conversation',{id:'late',...scope}),{code:'PROJECT_DELETED'});
    assert.throws(()=>st.emit({...scope,type:'state.changed'}),{code:'PROJECT_DELETED'});
    assert.equal((await remove(f.stranger.token)).status,404);
    assert.equal((await f.api(f.admin.token, '/api/projects/'+other.id, 'DELETE')).status,200);
    await f.restart();
    assert.deepEqual((await f.api<Bootstrap>(f.owner.token, '/api/bootstrap')).data.projects,[]);
    assert.equal((await f.api(f.owner.token, url+'/journey')).status,404);
    assert.throws(()=>f.app.store.put('project',project),{code:'PROJECT_DELETED'});
    assert.equal((await remove(f.admin.token)).status,200);
});

test('a project can be renamed during a run while its execution configuration stays locked', async t => {
    const f = await fixture(t);
    const created = await f.create(f.owner.token, { memberIds: [f.collaborator.user.id] });
    assert.equal(created.status, 201);
    const project = created.data, url = '/api/projects/' + project.id;
    const run = { id: 'ongoing', ownerId: f.owner.user.id, projectId: project.id, status: 'executing' };
    f.app.store.put('run', run);
    const lastEvent = (userId: string) => f.app.store.replay(userId).at(-1)?.id ?? 0;
    const before = lastEvent(f.collaborator.user.id), privateCursor = lastEvent(f.stranger.user.id);
    const changed = await f.api<Project>(f.owner.token, url, 'PATCH', { name: 'Updated name' });
    assert.equal(changed.status, 200); assert.equal(changed.data.name, 'Updated name');
    assert.deepEqual({ ...changed.data, name: project.name, updatedAt: project.updatedAt }, project);
    const notice = f.app.store.replay(f.collaborator.user.id, before).at(-1)!;
    assert.equal(notice.type, 'state.changed'); assert.equal(notice.projectId, undefined); assert.equal(notice.data, undefined);
    assert.equal(lastEvent(f.stranger.user.id), privateCursor);
    assert.equal((await f.api(f.collaborator.token, url, 'PATCH', { name: 'Denied' })).status, 403);
    assert.equal((await f.api(f.stranger.token, url, 'PATCH', { name: 'Denied' })).status, 404);
    const blocked = await f.api<{ code: string }>(f.owner.token, url, 'PATCH', { name: 'Denied', workspace: 'moved' });
    assert.equal(blocked.status, 409); assert.equal(blocked.data.code, 'ACTIVE_RUN');
    assert.equal(f.app.store.require<Project>('project', project.id).name, 'Updated name');
    assert.deepEqual(f.app.store.require('run', run.id), run);
});

test('same, parent and child paths collide across local aliases and simultaneous claims; disjoint projects keep working',async t=>{
    const f=await fixture(t);
    const claimed=await Promise.all(['local','local-alias'].map(targetId=>f.create(f.admin.token,{targetId,workspace:'existing/repo'})));
    assert.deepEqual(claimed.map(r=>r.status).sort(),[201,409]);
    const project=claimed.find(r=>r.status===201)!.data;
    for (const workspace of ['existing','existing/repo/module','existing/repo/.']) {
        assert.equal((await f.create(f.admin.token,{targetId:'local-alias',workspace})).status,409);
    }
    assert.equal((await f.create(f.admin.token,{workspace:'existing/repository'})).status,201);
    const loopback:ExecutionTarget={kind:'ssh',id:'loop',nodeId:'different',sshHost:'fixture@127.0.0.1',workspaceRoot:f.workspaceRoot,commands:[]};
    f.app.config.targets.push(loopback);
    await assert.rejects(()=>assertWorkspaceCompatibility(f.app.store,f.app.config,{...project,id:'other',targetId:loopback.id}),{code:'WORKSPACE_OVERLAP'});
    const p='/api/projects/'+project.id;
    f.app.store.put('git-operation',{id:'pending',projectId:project.id,ownerId:f.admin.user.id,status:'uncertain'});
    assert.equal((await f.api(f.admin.token,p,'PATCH',{workspace:'moved'})).status,409);
    assert.equal((await f.api(f.admin.token,p,'PATCH',{targetId:''})).status,409);
    f.app.store.remove('git-operation','pending');
    const blank=await f.api<Project>(f.admin.token,p,'PATCH',{workspace:''});
    assert.equal(blank.status,200);assert.ok(blank.data.workspace?.startsWith('YED1Z/workspaces/'));
    assert.ok((await stat(path.join(f.workspaceRoot,'existing/repo'))).isDirectory());
    const chat=await f.api<Project>(f.admin.token,p,'PATCH',{targetId:''});
    assert.equal(chat.status,200);assert.equal(chat.data.workspace,undefined);
});

test('remote paths are scoped by configured physical machine, including differently named SSH targets',async t=>{
    const f=await fixture(t);
    const first:ExecutionTarget={kind:'ssh',id:'strix',nodeId:'strix',sshHost:'strix-lan',resourceMachineId:'phys-strix',workspaceRoot:'/srv',commands:[]};
    const alias:ExecutionTarget={...first,id:'tunnel',nodeId:'other-label',sshHost:'strix-tunnel'};
    const cuda:ExecutionTarget={...first,id:'cuda',nodeId:'cuda',sshHost:'cuda-lan',resourceMachineId:'phys-cuda'};
    f.app.config.targets.push(first,alias,cuda);
    const base=(await f.create(f.owner.token,{targetId:''})).data;
    f.app.store.put('project',{...base,targetId:first.id,workspace:'repo'});
    const candidate={...base,id:'another-project',workspace:'repo/sub'};
    await assert.rejects(()=>assertWorkspaceCompatibility(f.app.store,f.app.config,{...candidate,targetId:alias.id}),{code:'WORKSPACE_OVERLAP'});
    await assertWorkspaceCompatibility(f.app.store,f.app.config,{...candidate,targetId:cuda.id});
    f.app.store.put('project',{...base,serverId:'configured:'+first.id,targetId:first.id,workspace:'repo'});
    const aliasProject={...candidate,serverId:'configured:'+alias.id,targetId:alias.id};
    await assertWorkspaceCompatibility(f.app.store,f.app.config,aliasProject);
    await assert.rejects(()=>assertWorkspaceCompatibility(f.app.store,f.app.config,{...aliasProject,ownerId:f.stranger.user.id}),
        {code:'WORKSPACE_OVERLAP'});
    alias.resourceMachineId='separate-writer';
    alias.nodeId=first.nodeId;
    await assert.rejects(()=>assertWorkspaceCompatibility(f.app.store,f.app.config,aliasProject),{code:'WORKSPACE_OVERLAP'});
});

test('project creation and rebinding recheck current actor after the serialized workspace queue',async t=>{
    const f=await fixture(t);
    const serial=f.app as unknown as {serializeWorkspaceEdit<T>(action:()=>Promise<T>):Promise<T>};
    const original=serial.serializeWorkspaceEdit.bind(f.app);
    async function delayed<T>(request:()=>Promise<T>,revoke:()=>void):Promise<T> {
        const gate=Promise.withResolvers<void>(),entered=Promise.withResolvers<void>();
        const held=original(()=>gate.promise);
        serial.serializeWorkspaceEdit=action=>{entered.resolve();return original(action);};
        try {const pending=request();await entered.promise;revoke();gate.resolve();return await pending;}
        finally {gate.resolve();await held;serial.serializeWorkspaceEdit=original;}
    }
    const created=await delayed(()=>f.create(f.owner.token,{}),()=>f.app.store.put('user',{...f.owner.user,role:'viewer'}));
    assert.equal(created.status,403);assert.equal(f.app.store.all<Project>('project').length,0);
    assert.deepEqual(await (await import('node:fs/promises')).readdir(f.workspaceRoot),[],'revoked queued creation must not create a directory');
    const existing=(await f.create(f.admin.token,{workspace:'original'})).data;
    const moved=await delayed(()=>f.api(f.admin.token,'/api/projects/'+existing.id,'PATCH',{workspace:'moved'}),()=>f.app.store.put('user',{...f.admin.user,role:'viewer'}));
    assert.equal(moved.status,403);assert.equal(f.app.store.require<Project>('project',existing.id).workspace,'original');
    await assert.rejects(stat(path.join(f.workspaceRoot,'moved')),{code:'ENOENT'});
});

test('project preparation rechecks permission after waiting for a workspace writer lease',async t=>{
    const f=await fixture(t),target=f.app.config.targets.find(target=>target.id==='local')!;
    const {acquireWorkspace}=await import('../src/execution/leases.ts');
    const release=await acquireWorkspace(target,'.',new AbortController().signal);
    const original=f.app.prepareProject.bind(f.app),entered=Promise.withResolvers<void>();
    f.app.prepareProject=async(project,authorize)=>{entered.resolve();return original(project,authorize);};
    try {
        const pending=f.create(f.owner.token,{});await entered.promise;f.app.store.put('user',{...f.owner.user,role:'viewer'});release();
        assert.equal((await pending).status,403);assert.equal(f.app.store.all<Project>('project').length,0);
        assert.deepEqual(await (await import('node:fs/promises')).readdir(f.workspaceRoot),[]);
    }finally {release();f.app.prepareProject=original;}
});

test('private dynamic targets require a server grant for allocation while project grants still authorize existing files',async t=>{
    const f=await fixture(t),target=f.app.config.targets.find(t=>t.id==='local')!;
    // The local fixture transport makes allocation effects observable; the
    // durable marker and server delegation are the same as provisioned SSH targets.
    f.app.store.put('workbench-target',{id:target.id,schema:1,target,node:{id:target.nodeId,label:'Private',kind:'server'},runnerDigest:'f'.repeat(64),createdAt:new Date().toISOString()});
    f.app.store.put('workbench-server',{id:'private-server',label:'Private server',targetId:target.id,ownerId:f.owner.user.id,memberIds:[],developerIds:[],kind:'local',source:'manual',rootPath:f.workspaceRoot,state:'verified',version:1,diagnostics:[]});
    assert.equal((await f.create(f.stranger.token,{})).status,403,'an operator without the server grant cannot allocate a directory');
    const own=await f.create(f.owner.token,{memberIds:[f.collaborator.user.id]});assert.equal(own.status,201);
    await (await import('node:fs/promises')).writeFile(path.join(f.workspaceRoot,own.data.workspace!,'shared.txt'),'authorized project file');
    const read=await f.api<{content:string}>(f.collaborator.token,`/api/projects/${own.data.id}/file?path=shared.txt`);assert.equal(read.status,200);assert.equal(read.data.content,'authorized project file');
    assert.equal((await f.create(f.collaborator.token,{})).status,403,'project membership does not delegate the whole server');
    const personalChat=(await f.create(f.collaborator.token,{targetId:''})).data;
    assert.equal((await f.api(f.collaborator.token,'/api/projects/'+personalChat.id,'PATCH',{targetId:target.id,workspace:''})).status,403);
    // Revoking the server grant does not make the already-owned project metadata
    // inaccessible, but it must prohibit a new allocation or changed binding.
    const {acquireWorkspace}=await import('../src/execution/leases.ts');
    const release=await acquireWorkspace(target,'.',new AbortController().signal),entered=Promise.withResolvers<void>(),prepare=f.app.prepareProject.bind(f.app);
    f.app.prepareProject=async(project,authorize)=>{entered.resolve();return prepare(project,authorize);};
    try {
        const queued=f.create(f.owner.token,{});await entered.promise;
        const server=f.app.store.require<any>('workbench-server','private-server');server.ownerId=f.admin.user.id;f.app.store.put('workbench-server',server);release();
        assert.equal((await queued).status,403,'server grant revoked during the workspace wait must be checked before effects');
    }finally {release();f.app.prepareProject=prepare;}
    assert.equal((await f.api(f.owner.token,'/api/projects/'+own.data.id,'PATCH',{name:'Still my project'})).status,200);
    assert.equal((await f.create(f.owner.token,{})).status,403);
    target.kind='ssh';target.sshHost='fixture-private-host';let probes=0;
    t.mock.method(f.app.sshInspector,'inspect',async()=>{probes++;return{targetId:target.id,checkedAt:new Date().toISOString(),durationMs:1};});
    assert.equal((await f.api(f.stranger.token,'/api/targets/'+target.id+'/inspect-ssh','POST',{})).status,403);
    assert.equal(probes,0,'unauthorized inspection must not start SSH');
    assert.equal((await f.api(f.collaborator.token,'/api/targets/'+target.id+'/inspect-ssh','POST',{})).status,200);
    assert.equal(probes,1,'project members can inspect their existing execution connection');
});

test('registered servers are discoverable while projects, startup roots and chat scopes retain independent authority',async t=>{
    const f=await fixture(t), serverId='configured:local', registry='/api/workbench/servers/'+encodeURIComponent(serverId);
    await mkdir(path.join(f.workspaceRoot,'alpha'));
    await mkdir(path.join(f.workspaceRoot,'beta'));
    const priorEvent=f.app.store.replay(f.stranger.user.id).at(-1)?.id ?? 0;
    const grant=await f.api(f.admin.token,registry,'PATCH',{expectedVersion:1,ownerId:f.owner.user.id,developerIds:[f.collaborator.user.id]});
    const notifications=f.app.store.replay(f.stranger.user.id,priorEvent);
    assert.deepEqual(notifications.map(event=>[event.type,event.projectId,event.data]),[['state.changed',undefined,undefined]]);
    assert.equal(grant.status,200,JSON.stringify(grant.data));
    const visible=(await f.api<Bootstrap>(f.stranger.token,'/api/bootstrap')).data.registeredServers!.find(server=>server.id===serverId)!;
    assert.equal(visible.canBind,false);assert.equal(visible.canBrowse,false);assert.equal(visible.canManage,false);
    for(const key of ['targetId','rootPath','defaultPath','ownerId','developerIds','observation','sshAlias']) assert.equal(Object.hasOwn(visible,key),false,key);
    assert.equal((await f.api(f.stranger.token,registry+'/tree')).status,404);
    const create=(token:string,input:object={})=>f.api<Project>(token,'/api/projects','POST',{name:'Project on server',serverId,...input});
    assert.equal((await create(f.stranger.token)).status,404);
    const root=await create(f.owner.token),other=await create(f.collaborator.token);
    assert.equal(root.status,201,JSON.stringify(root.data));assert.equal(other.status,201,JSON.stringify(other.data));
    assert.equal(root.data.workspace,'.');assert.equal(root.data.serverId,serverId);assert.equal(root.data.serverDirectory?.path,f.workspaceRoot);
    assert.equal(root.data.visibility,'private');
    assert(!(await f.api<Bootstrap>(f.collaborator.token,'/api/bootstrap')).data.projects.some(p=>p.id===root.data.id));
    const narrow=await create(f.owner.token,{serverPath:path.join(f.workspaceRoot,'alpha')});
    assert.equal(narrow.data.workspace,'alpha');
    const createChat=()=>f.api<Conversation>(f.owner.token,'/api/conversations','POST',{projectId:root.data.id});
    const first=await createChat(),second=await createChat();
    assert.equal(first.status,201,JSON.stringify(first.data));assert.equal(second.status,201);
    const endpoint='/api/conversations/'+first.data.id+'/workspace-scope';
    const changed=await f.api<Conversation>(f.owner.token,endpoint,'PATCH',{serverId,path:path.join(f.workspaceRoot,'beta')});
    assert.equal(changed.status,200,JSON.stringify(changed.data));assert.equal(changed.data.serverScope?.workspace,'beta');
    assert.equal((await f.api(f.collaborator.token,endpoint,'PATCH',{path:null})).status,404);
    assert.equal((await f.api(f.owner.token,endpoint,'PATCH',{serverId,path:path.dirname(f.workspaceRoot)})).status,403);
    await f.restart();
    const base=f.app.store.projectFor(f.owner.user,root.data.id), scoped=f.app.store.own<Conversation>(f.owner.user,'conversation',first.data.id);
    assert.equal(f.app.workbench.conversationProject(f.owner.user,base,scoped.serverScope).workspace,'beta');
    assert.equal(base.workspace,'.');
    assert.equal(f.app.store.own<Conversation>(f.owner.user,'conversation',second.data.id).serverScope,undefined);
    const reset=await f.api<Conversation>(f.owner.token,endpoint,'PATCH',{path:null});
    assert.equal(reset.status,200);assert.equal(reset.data.serverScope,undefined);
});

test('server conversations reuse a verified personal root and keep legacy directories and transcripts private',async t=>{
    const f=await fixture(t), {owner,collaborator,stranger}=f;
    f.app.config.workspaceTeamUserIds=[owner.user.id,collaborator.user.id];
    const server='configured:local', route='/api/workbench/servers/'+encodeURIComponent(server), chats=route+'/conversations';
    const legacy=await f.create(collaborator.token,{}); assert.equal(legacy.status,201);
    const secret=path.join(f.workspaceRoot,legacy.data.workspace!);
    await writeFile(path.join(secret,'private-report.txt'),'private');
    const oldChat=(await f.api<Conversation>(collaborator.token,'/api/conversations','POST',{projectId:legacy.data.id,title:'Historical chat'})).data;
    const visible=path.join(f.workspaceRoot,'visible'); await mkdir(visible);
    await writeFile(path.join(visible,'public-report.txt'),'public');
    type Created={conversation:Conversation;project:Project};
    const [a,b]=await Promise.all([f.api<Created>(owner.token,chats,'POST',{title:'Mine'}),f.api<Created>(owner.token,chats,'POST',{title:'Scoped',serverPath:visible})]);
    assert.equal(a.status,201,JSON.stringify(a.data)); assert.equal(b.status,201,JSON.stringify(b.data));
    assert.equal(a.data.project.id,b.data.project.id); assert.notEqual(a.data.conversation.id,b.data.conversation.id);
    assert.equal(a.data.project.serverDirectory?.path,f.workspaceRoot); assert.equal(b.data.conversation.serverScope?.path,visible);
    assert.equal(a.data.project.serverConversationHome,true);
    const mine=a.data.project, chat=a.data.conversation, project='/api/projects/'+mine.id;
    assert.equal((await f.api(owner.token,chats,'POST',{serverPath:secret})).status,404);
    assert.equal((await f.api(owner.token,project+'/file?path='+encodeURIComponent(legacy.data.workspace+'/private-report.txt'))).status,404);
    const parent=path.posix.dirname(secret);
    const tree=await f.api<{entries:{path:string}[]}>(owner.token,route+'/tree?path='+encodeURIComponent(parent));
    assert.equal(tree.status,200);assert.ok(!tree.data.entries.some(entry=>entry.path === secret));
    const find=await f.api<{entries:{name:string}[]}>(owner.token,route+'/files/find?q=report');
    assert.equal(find.status,200);assert.deepEqual(find.data.entries.map(entry=>entry.name),['public-report.txt']);
    await writeFile(path.join(secret,'.env.report'),'private');
    const explorerTree=await f.api<typeof tree.data>(owner.token,route+'/tree?view=explorer&path='+encodeURIComponent(parent));
    assert.equal(explorerTree.status,200);
    assert.ok(!explorerTree.data.entries.some(entry=>entry.path === secret));
    const explorerFind=await f.api<typeof find.data>(owner.token,route+'/files/find?view=explorer&q=report');
    assert.deepEqual(explorerFind.data.entries.map(entry=>entry.name),['public-report.txt']);
    assert.equal((await f.api(owner.token,route+'/files/find?q=report&path='+encodeURIComponent(secret))).status,404);
    assert.throws(()=>f.app.workbench.inspectConversationTool(owner.user,mine,'read_file',{path:path.join(secret,'private-report.txt')}));
    assert.throws(()=>f.app.workbench.inspectConversationTool(owner.user,mine,'search_files',{directory:'.'}));
    assert.doesNotThrow(()=>f.app.workbench.inspectConversationTool(owner.user,mine,'read_file',{path:'visible/public-report.txt'}));
    const list={ok:true,output:'',data:{rootPath:f.workspaceRoot,path:parent,omitted:0,entries:[{name:'hidden',path:secret,kind:'directory'}]},evidence:[]};
    f.app.workbench.inspectConversationTool(owner.user,mine,'list_files',{directory:parent},list);
    assert.deepEqual(JSON.parse(list.output).entries,[]);assert.deepEqual(list.data.entries,[]);
    const scan={ok:true,output:'',data:{rootPath:f.workspaceRoot,truncated:false,entries:[
        {name:'private-report.txt',path:path.join(secret,'private-report.txt'),kind:'file'},
        {name:'public-report.txt',path:path.join(visible,'public-report.txt'),kind:'file'}]},evidence:[]};
    f.app.workbench.inspectConversationTool(owner.user,mine,'find_files',{query:'report'},scan);
    assert.deepEqual(JSON.parse(scan.output).entries,[{name:'public-report.txt',path:'visible/public-report.txt',kind:'file'}]);
    assert.ok(!scan.output.includes(secret));
    const observation=JSON.parse(scan.output);
    assert.doesNotThrow(()=>f.app.workbench.assertObservationVisible(owner.user,mine,observation));
    assert.throws(()=>f.app.workbench.assertObservationVisible(owner.user,mine,{...observation,workspacePath:visible}),{code:'WORKSPACE_CHANGED'});
    assert.throws(()=>f.app.workbench.assertObservationVisible(owner.user,mine,{...observation,
        entries:[{path:path.relative(f.workspaceRoot,path.join(secret,'private-report.txt')),kind:'file',name:'private-report.txt'}]}),{code:'SERVER_READ'});
    const query=(token:string,qs='')=>f.api<{items:Conversation[];nextCursor?:string}>(token,chats+qs);
    assert.deepEqual((await query(collaborator.token)).data.items.map(c=>c.id),[oldChat.id]);
    assert.equal((await query(owner.token,'?q=Historical')).data.items.length,0);
    const page=(await query(owner.token,'?limit=1')).data; assert.equal(page.items.length,1); assert.ok(page.nextCursor);
    assert.notEqual((await query(owner.token,'?limit=1&cursor='+page.nextCursor)).data.items[0].id,page.items[0].id);
    assert.equal((await query(owner.token,'?archived=1&cursor='+page.nextCursor)).status,400);
    const chatUrl='/api/conversations/'+chat.id;
    assert.equal((await f.api(collaborator.token,chatUrl+'/window')).status,404);
    assert.equal((await f.api(owner.token,chatUrl+'/visibility','PATCH',{visibility:'project',expectedRevision:0})).status,200);
    const shared=(await query(collaborator.token,'?scope=team')).data.items;
    assert.deepEqual(shared.map(c=>c.id),[chat.id]);assert.equal(shared[0].serverId,server);
    assert.equal((await f.api(collaborator.token,chatUrl+'/window')).status,200);
    assert.equal((await f.api(collaborator.token,project+'/file?path=public-report.txt')).status,404);
    assert.equal((await f.api(collaborator.token,chatUrl,'PATCH',{title:'Edit other'})).status,404);
    assert.equal((await f.api(stranger.token,chatUrl+'/window')).status,404);
    assert.equal((await f.api(owner.token,project,'PATCH',{name:'rename'})).status,409);
    assert.equal((await f.api(owner.token,project,'DELETE')).status,409);
    f.app.config.workspaceTeamUserIds=[owner.user.id];
    assert.equal((await f.api(collaborator.token,chatUrl+'/window')).status,404);
    assert.equal((await query(collaborator.token)).status,404);
    assert.equal((await query(collaborator.token,'?archived=1')).status,404);
    assert.equal((await f.api(collaborator.token,'/api/conversations/'+oldChat.id+'/window')).status,200);
    f.app.config.workspaceTeamUserIds=[collaborator.user.id];
    assert.equal((await f.api(owner.token,chats,'POST',{})).status,404);
    assert.throws(()=>f.app.workbench.inspectConversationTool(owner.user,mine,'read_file',{path:'visible/public-report.txt'}));
});

test('archived history keeps its last accessible server label and final chat title without restoring access',async t=>{
    const f=await fixture(t);
    f.app.config.workspaceTeamUserIds=[f.owner.user.id];
    const server='configured:local', url='/api/workbench/servers/'+encodeURIComponent(server);
    const created=await f.api<{conversation:Conversation;project:Project}>(f.owner.token,url+'/conversations','POST',{title:'Prova'});
    assert.equal(created.status,201);
    const {conversation,project}=created.data, title='Collaudo del terminale';
    const rename=await f.api(f.owner.token,'/api/conversations/'+conversation.id,'PATCH',{title,expectedTitle:conversation.title});
    assert.equal(rename.status,200);
    const machine='Server di sviluppo';
    const update=await f.api<WorkbenchServer>(f.admin.token,url,'PATCH',{label:machine,expectedVersion:1});
    assert.equal(update.status,200);
    const archive=await f.api<WorkbenchServer>(f.admin.token,url,'DELETE',{expectedVersion:update.data.version});
    assert.equal(archive.status,200);
    assert.equal((await f.api(f.admin.token,url,'PATCH',{label:'Nuovo nome privato',expectedVersion:archive.data.version})).status,200);
    await f.restart();
    f.app.config.workspaceTeamUserIds=[f.owner.user.id,f.stranger.user.id];
    const boot=(await f.api<Bootstrap>(f.owner.token,'/api/bootstrap')).data;
    assert.ok(!boot.registeredServers?.some(item=>item.id===server));
    assert.equal(boot.projects.find(item=>item.id===project.id)?.name,machine);
    const alias='/api/workbench/servers/configured%3Alocal-alias';
    const page=(token:string)=>f.api<{items:Conversation[]}>(token,alias+'/conversations?archived=1');
    assert.equal((await f.api(f.owner.token,alias+'/verify','POST',{})).status,200);
    const replacement = f.app.workbench.list(f.owner.user).servers.find(item => item.id === 'configured:local-alias')!;
    const original = {...replacement,targetId:project.targetId,observation:undefined};
    assert.equal(archivedProjectServer(project,[original]),original.id);
    assert.equal(archivedProjectServer(project,[original,{...original,id:'other',machineKey:'other-machine'}]),undefined);
    assert.equal(archivedProjectServer(project,[{...original,observation:{...replacement.observation!,
        targetId:project.targetId!,machineIdentity:'different-machine'}}]),undefined);
    assert.equal(archivedProjectServer(project,[{...replacement,canBrowse:false}]),undefined);
    const items=(await page(f.owner.token)).data.items;
    assert.deepEqual(items.map(item=>[item.id,item.serverId,item.title]),[[conversation.id,server,title]]);
    assert.equal((await page(f.stranger.token)).data.items.length,0);
    assert.equal((await f.api<{items:Conversation[]}>(f.owner.token,alias+'/conversations')).data.items.length,0);
    // Another server with exactly the same path does not inherit the archive.
    f.app.config.targets.push({id:'other',nodeId:'other',kind:'ssh',sshHost:'other',workspaceRoot:f.workspaceRoot,commands:[]});
    const unrelated='/api/workbench/servers/configured%3Aother/conversations?archived=1';
    assert.equal((await f.api<{items:Conversation[]}>(f.owner.token,unrelated)).data.items.length,0);
    assert.equal((await f.api(f.owner.token,url+'/conversations?archived=1')).status,404);
    assert.equal((await f.api(f.owner.token,url+'/conversations','POST',{})).status,404);
});

test('server conversation creation rechecks authorization after runner attestation and rolls back invalid first requests',async t=>{
    const f=await fixture(t);f.app.config.workspaceTeamUserIds=[f.owner.user.id];
    const route='/api/workbench/servers/configured%3Alocal/conversations';
    const invalid=await f.api(f.owner.token,route,'POST',{accountSelection:'invalid'});
    assert.equal(invalid.status,400);assert.equal(f.app.store.all<Project>('project').length,0);
    const original=f.app.workbench.verify.bind(f.app.workbench);
    let probes=0;
    f.app.workbench.verify=async(...args)=>{
        const result=await original(...args);
        if (++probes===2) f.app.config.workspaceTeamUserIds=[];
        return result;
    };
    const revoked=await f.api(f.owner.token,route,'POST',{});
    assert.ok([403,404].includes(revoked.status));assert.equal(probes,2);
    assert.equal(f.app.store.all<Project>('project').length,0);assert.equal(f.app.store.all<Conversation>('conversation').length,0);
});

test('desktop history and its archive stay on the selected PC across search, sharing and pagination',async t=>{
    const f=await fixture(t), device='1'.repeat(64), other='2'.repeat(64);
    async function add(id:string,device?:string,legacy=false,shared=false) {
        const created=await f.create(f.owner.token,{targetId:'',name:id});assert.equal(created.status,201);
        if (device) f.app.store.put('project',{...created.data,editorFolder:{path:'/home/test',host:'test',device,...(!legacy && {deviceRoot:true})}});
        const chat=await f.api<Conversation>(f.owner.token,'/api/conversations','POST',{projectId:created.data.id,title:id,visibility:shared?'project':'private'});
        assert.equal(chat.status,201);
    }
    await add('local A',device);await add('local B',device);await add('remote PC',other);await add('without server');
    await add('old A',device,true,true);await add('old B',device,true);await add('old remote',other,true);
    const path='/api/workbench/servers/desktop/conversations';
    const page=(pc:string,filter='',token=f.owner.token)=>f.api<{items:Conversation[];nextCursor?:string;total:number}>(
        token,path+'?device='+encodeURIComponent(pc)+filter);
    const titles=async (pc:string,filter='')=>(await page(pc,filter)).data.items.map(c=>c.title).sort();
    assert.equal((await f.api(f.owner.token,path)).status,400);
    assert.equal((await f.api(f.owner.token,path+'?archived=1')).status,400);
    assert.equal((await page(device,'&archived=1&archived=0')).status,400);
    assert.equal((await page(device,'&archived=all')).status,400);
    assert.equal((await f.api(f.owner.token,'/api/workbench/servers/archive/conversations')).status,404);
    assert.equal((await f.api(f.owner.token,'/api/conversations?archived=1')).status,400);
    assert.deepEqual(await titles(device),['local A','local B']);
    assert.deepEqual(await titles(device,'&archived=1&scope=mine'),['old A','old B']);
    assert.deepEqual(await titles(device,'&archived=1&scope=team'),['old A']);
    assert.deepEqual(await titles(device,'&archived=1&q=remote'),[]);
    assert.deepEqual(await titles(other,'&archived=1'),['old remote']);
    assert.equal((await page(device,'',f.collaborator.token)).data.items.length,0);
    assert.equal((await page(device,'&archived=1',f.collaborator.token)).data.items.length,0);
    const first=(await page(device,'&archived=1&limit=1')).data;
    assert.equal(first.total,2);assert.ok(first.nextCursor);
    const cursor='&cursor='+first.nextCursor;
    assert.equal((await page(device,cursor)).status,400);
    assert.equal((await page(other,'&archived=1'+cursor)).status,400);
    const next=(await page(device,'&archived=1'+cursor)).data;
    assert.equal(next.items.length,1);assert.notEqual(first.items[0].id,next.items[0].id);
});

test('legacy PC archives resolve only an exact owner mount and never expose its private fields',async t=>{
    const f=await fixture(t);
    const mount={path:'/home/test/chat',host:'Test PC',platform:'linux',device:'a'.repeat(64),
        directoryIdentity:'b'.repeat(64),keyDigest:'c'.repeat(64)};
    const created=await f.create(f.owner.token,{targetId:'',editorMount:mount});
    assert.equal(created.status,201);
    const project=created.data;
    assert.deepEqual(project.editorFolder,{host:mount.host,path:mount.path});
    const chat=await f.api<Conversation>(f.owner.token,'/api/conversations','POST',{projectId:project.id,title:'PC history'});
    assert.equal(chat.status,201);
    await f.restart();
    const bootstrap=async (token=f.owner.token)=>(await f.api<Bootstrap>(token,'/api/bootstrap')).data;
    const archive=async (device=mount.device,token=f.owner.token)=>(await f.api<{items:Conversation[]}>(
        token,'/api/workbench/servers/desktop/conversations?archived=1&device='+device)).data.items.map(c=>c.id);
    const boot=await bootstrap();
    assert.deepEqual(boot.editorArchiveDevices,{[project.id]:mount.device});
    assert.ok(!JSON.stringify(boot).includes(mount.keyDigest));
    assert.ok(!JSON.stringify(boot).includes(mount.directoryIdentity));
    assert.deepEqual(await archive(),[chat.data.id]);
    assert.deepEqual(await archive('d'.repeat(64)),[]);
    f.app.store.put('project',{...project,memberIds:[f.collaborator.user.id]});
    const shared=await bootstrap(f.collaborator.token);
    assert.ok(shared.projects.some(item=>item.id===project.id));
    assert.ok(!shared.editorArchiveDevices?.[project.id]);
    assert.deepEqual(await archive(mount.device,f.collaborator.token),[]);
    const id='editor-mount:'+project.id;
    for (const mismatch of [{ownerId:f.stranger.user.id},{projectId:'other'},{host:'Other PC'},{path:'/home/elsewhere'},
        {deviceRoot:true},{device:'invalid'},null]) {
        if (mismatch) f.app.store.put('editor-mount',{...mount,id,ownerId:f.owner.user.id,projectId:project.id,...mismatch});
        else f.app.store.remove('editor-mount',id);
        assert.ok(!(await bootstrap()).editorArchiveDevices?.[project.id]);
        assert.deepEqual(await archive(),[]);
    }
});

test('replacing a registered root preserves old chat history and gives new chats a fresh attested context',async t=>{
    const f=await fixture(t);f.app.config.workspaceTeamUserIds=[f.owner.user.id];
    const route='/api/workbench/servers/configured%3Alocal/conversations';
    const create=()=>f.api<{project:Project;conversation:Conversation}>(f.owner.token,route,'POST',{});
    const old=await create();assert.equal(old.status,201);
    await rename(f.workspaceRoot,f.workspaceRoot+'-retired');await mkdir(f.workspaceRoot);
    const fresh=await create();assert.equal(fresh.status,201);
    assert.notEqual(fresh.data.project.id,old.data.project.id);
    assert.equal((await f.api(f.owner.token,'/api/projects/'+old.data.project.id+'/files')).status,409);
    assert.equal((await f.api(f.owner.token,'/api/projects/'+fresh.data.project.id+'/files')).status,200);
    const history=await f.api<{items:Conversation[]}>(f.owner.token,route);
    assert.deepEqual(new Set(history.data.items.map(c=>c.id)),new Set([old.data.conversation.id,fresh.data.conversation.id]));
});

test('whole private legacy roots report file access only for published roots and retain authorized chat history',async t=>{
    const f=await fixture(t),{owner,collaborator,stranger}=f;
    f.app.config.workspaceTeamUserIds=[owner.user.id,collaborator.user.id];
    const serverId='configured:local', url='/api/workbench/servers/'+encodeURIComponent(serverId);
    const created=await f.api<{project:Project;conversation:Conversation}>(owner.token,url+'/conversations','POST',{title:'Cronologia precedente'});
    assert.equal(created.status,201);
    const old=created.data.conversation;
    const directory='area';await mkdir(path.join(f.workspaceRoot,directory));
    const legacy={...created.data.project,id:'legacy-attachment',ownerId:collaborator.user.id,
        serverConversationHome:undefined,serverDirectory:undefined,serverId:undefined,workspace:directory,name:'Confidential'};
    f.app.store.put('project',legacy);
    const access=(user:typeof owner)=>f.app.workbench.list(user.user).servers.find(s=>s.id===serverId)!;
    assert.equal(access(owner).rootAccess,undefined);
    assert.equal((await f.api(owner.token,url+'/tree')).status,200);

    f.app.store.put('project',{...legacy,workspace:'.'});
    assert.equal(access(owner).rootAccess,'restricted');
    assert.equal(access(owner).canBind,true);assert.equal(access(owner).canBrowse,true);
    assert.equal(access(stranger).rootAccess,undefined);assert.equal(access(stranger).canBrowse,false);
    assert.equal(access(collaborator).rootAccess,undefined);
    assert.equal(f.app.workbench.list(owner.user).servers.find(s=>s.id==='configured:local-alias')?.rootAccess,'restricted');
    const before=f.app.store.all<WorkbenchServer>('workbench-server');
    const nProjects=f.app.store.all<Project>('project').length,nChats=f.app.store.all<Conversation>('conversation').length;
    for (const [endpoint,method] of [[url+'/tree','GET'],[url+'/tree?path='+encodeURIComponent(f.workspaceRoot),'GET'],[url+'/conversations','POST']]) {
        const denied=await f.api<{code:string}>(owner.token,endpoint,method,method==='POST'?{}:undefined);
        assert.equal(denied.status,403);assert.equal(denied.data.code,'SERVER_ROOT_ACCESS');
        assert.ok(!JSON.stringify(denied.data).includes(legacy.name));
    }
    const below=await f.api<{code:string}>(owner.token,url+'/tree?path='+encodeURIComponent(path.join(f.workspaceRoot,directory)));
    assert.equal(below.status,404);assert.equal(below.data.code,'PATH_NOT_FOUND');
    assert.equal((await f.api(stranger.token,url+'/tree')).status,404);
    assert.deepEqual(f.app.store.all<WorkbenchServer>('workbench-server'),before);
    assert.equal(f.app.store.all<Project>('project').length,nProjects);assert.equal(f.app.store.all<Conversation>('conversation').length,nChats);
    const history=await f.api<{items:Conversation[]}>(owner.token,url+'/conversations');
    assert.equal(history.status,200);assert.deepEqual(history.data.items.map(chat=>chat.id),[old.id]);
    assert.equal((await f.api(owner.token,'/api/conversations/'+old.id+'/window')).status,200);
    assert.equal((await f.api(collaborator.token,url+'/tree')).status,200);
    // A grant on the legacy root changes the catalogue and tree on the next request.
    f.app.store.put('project',{...legacy,workspace:'.',memberIds:[owner.user.id]});
    assert.equal(access(owner).rootAccess,undefined);assert.equal((await f.api(owner.token,url+'/tree')).status,200);
});

test('only an admin can share a registered root’s files with developers while private projects, subfolders and conversations retain their owners', async t => {
    const f = await fixture(t), {admin,owner,collaborator,stranger} = f;
    f.app.config.workspaceTeamUserIds = [];
    const server = '/api/workbench/servers/configured%3Alocal';
    const identities = [admin,owner,collaborator];
    const grant = await f.api<WorkbenchServer>(admin.token,server,'PATCH',{
        expectedVersion:1,ownerId:owner.user.id,developerIds:identities.map(actor=>actor.user.id),
    });
    assert.equal(grant.status,200);
    assert.equal((await f.api(admin.token,server+'/verify','POST',{})).status,200);

    const draft = await f.create(collaborator.token,{targetId:'',visibility:'private'});
    assert.equal(draft.status,201);
    const legacy = f.app.store.put('project',{...draft.data,targetId:'local',workspace:'.'});
    const child = path.join(f.workspaceRoot,'personal-notes');
    await mkdir(child);
    await writeFile(path.join(f.workspaceRoot,'shared.txt'),'Common file');
    await writeFile(path.join(child,'private.txt'),'Private file');
    f.app.store.put('project',{...legacy,id:'private-subfolder',workspace:'personal-notes'});
    const legacyChat = await f.api<Conversation>(collaborator.token,'/api/conversations','POST',{projectId:legacy.id});
    assert.equal(legacyChat.status,201);
    const transcript = (id:string) => '/api/conversations/'+encodeURIComponent(id)+'/window';
    const file = (name:string) => server+'/file?path='+encodeURIComponent(path.join(f.workspaceRoot,name));
    const setRoot = (token:string,expectedVersion:number,shareRootFiles:boolean) =>
        f.api<WorkbenchServer>(token,server,'PATCH',{expectedVersion,shareRootFiles});
    assert.equal((await f.api(owner.token,server+'/tree')).status,403);
    assert.equal((await setRoot(owner.token,grant.data.version,true)).status,403);
    const shared = await setRoot(admin.token,grant.data.version,true);
    assert.equal(shared.status,200); assert.equal(shared.data.rootFilesShared,true);
    assert.equal((await f.api(stranger.token,server+'/tree')).status,404);
    const alias='/api/workbench/servers/configured%3Alocal-alias';
    const permittedAlias=await f.api(admin.token,alias,'PATCH',{
        expectedVersion:1,developerIds:[owner.user.id],memberIds:[stranger.user.id],
    });
    assert.equal(permittedAlias.status,200);
    assert.equal((await f.api(owner.token,alias+'/tree')).status,200);
    assert.equal((await f.api(stranger.token,alias+'/tree')).status,403);
    const newFolder=await f.api<ServerAttestation>(owner.token,server+'/folders','POST',{parent:f.workspaceRoot,name:'shared-work'});
    assert.equal(newFolder.status,201);assert.equal(newFolder.data.path,path.join(f.workspaceRoot,'shared-work'));
    assert.ok((await stat(newFolder.data.path)).isDirectory());
    assert.equal((await f.api(owner.token,server+'/folders','POST',{parent:child,name:'forbidden'})).status,404);
    await assert.rejects(stat(path.join(child,'forbidden')),{code:'ENOENT'});

    const chats = [];
    for (const actor of identities) {
        const tree = await f.api<{entries:{name:string}[]}>(actor.token,server+'/tree');
        assert.equal(tree.status,200);
        assert.ok(tree.data.entries.some(entry=>entry.name==='shared.txt'));
        const ownsPrivate = actor.user.id===collaborator.user.id;
        assert.equal(tree.data.entries.some(entry=>entry.name==='personal-notes'),ownsPrivate);
        assert.equal((await f.api(actor.token,file('personal-notes/private.txt'))).status,ownsPrivate?200:404);
        assert.equal((await f.api<{content:string}>(actor.token,file('shared.txt'))).data.content,'Common file');
        assert.equal((await f.api(actor.token,'/api/projects/'+legacy.id+'/execution-context')).status,ownsPrivate?200:404);
        assert.equal((await f.api(actor.token,transcript(legacyChat.data.id))).status,ownsPrivate?200:404);
        const created = await f.api<{conversation:Conversation}>(actor.token,server+'/conversations','POST',{});
        assert.equal(created.status,201); chats.push({actor,chat:created.data.conversation});
    }
    for (const {actor,chat} of chats) for (const reader of identities)
        assert.equal((await f.api(reader.token,transcript(chat.id))).status,reader.user.id===actor.user.id?200:404);

    assert.equal((await setRoot(admin.token,shared.data.version,false)).status,200);
    for(const {actor,chat} of chats) {
        const ownsPrivate = actor.user.id===collaborator.user.id;
        assert.equal((await f.api(actor.token,server+'/tree')).status,ownsPrivate?200:403);
        assert.equal((await f.api(actor.token,transcript(chat.id))).status,200);
    }
});
