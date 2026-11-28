import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { assertDisjointWorkspace } from '../src/project-workspaces.ts';
import type { Bootstrap, Project } from '../src/contracts.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

async function fixture(t: test.TestContext) {
    const root = await mkdtemp(path.join(tmpdir(),'yed1z-team-workspaces-'));
    const workspaceRoot = path.join(root,'projects');
    await mkdir(workspaceRoot);
    await symlink(workspaceRoot,path.join(root,'alias'));
    const local: ExecutionTarget = {id:'local',nodeId:'one',kind:'local',workspaceRoot,commands:[]};
    const alias: ExecutionTarget = {...local,id:'local-alias',nodeId:'two',workspaceRoot:path.join(root,'alias')};
    const app = new Application({directory:path.join(root,'state'),staticDir:root,config:{
        ...defaultConfig(),port:0,publicDashboard:false,targets:[local,alias],providers:[],nodes:[],resourceGroups:[],
    }});
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Funboy','operator'), collaborator=app.store.createUser('Cooper','operator'),
        admin=app.store.createUser('Admin','admin'), stranger=app.store.createUser('Sara','operator');
    const base='http://127.0.0.1:'+await app.listen();
    async function api<T>(token:string,url:string,method='GET',input?:unknown) {
        const res=await fetch(base+url,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:input?JSON.stringify(input):undefined});
        return {status:res.status,data:await res.json() as T};
    }
    const create=(token:string,input:object)=>api<Project>(token,'/api/projects','POST',{name:'Shared name',targetId:local.id,...input});
    return {workspaceRoot,app,owner,collaborator,stranger,admin,api,create};
}

test('operator workspaces group only visible projects; creating, sharing and revoking preserve directory ownership',async t=>{
    const f=await fixture(t);
    const first=await f.create(f.owner.token,{}), second=await f.create(f.owner.token,{workspace:'  '}), third=await f.create(f.collaborator.token,{});
    for(const entry of [first,second,third]) {
        assert.equal(entry.status,201,JSON.stringify(entry.data));
        assert.ok((await stat(path.join(f.workspaceRoot,entry.data.workspace!))).isDirectory());
        assert.ok(entry.data.workspace?.includes('/'+entry.data.ownerId+'/'));
    }
    assert.equal(first.data.workspaceId,second.data.workspaceId);
    assert.notEqual(first.data.workspace,second.data.workspace);
    assert.notEqual(first.data.workspaceId,third.data.workspaceId);
    const url='/api/projects/'+first.data.id;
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
    await assert.rejects(()=>assertDisjointWorkspace(f.app.store,f.app.config,{...project,id:'other',targetId:loopback.id}),/directory/i);
    const p='/api/projects/'+project.id;
    f.app.store.put('git-operation',{id:'pending',projectId:project.id,ownerId:f.admin.user.id,status:'uncertain'});
    assert.equal((await f.api(f.admin.token,p,'PATCH',{workspace:'moved'})).status,409);
    assert.equal((await f.api(f.admin.token,p,'PATCH',{targetId:''})).status,409);
    f.app.store.remove('git-operation','pending');
    const blank=await f.api<Project>(f.admin.token,p,'PATCH',{workspace:''});
    assert.equal(blank.status,200);assert.ok(blank.data.workspace?.startsWith('yed1z-lab/workspaces/'));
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
    await assert.rejects(()=>assertDisjointWorkspace(f.app.store,f.app.config,{...candidate,targetId:alias.id}),/directory/i);
    await assertDisjointWorkspace(f.app.store,f.app.config,{...candidate,targetId:cuda.id});
});
