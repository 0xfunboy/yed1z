import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Project, ProjectDeveloper, ProjectDevelopers } from '../src/contracts.ts';

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-developers-'));
    const app = new Application({directory, staticDir:directory, config:{...defaultConfig(),port:0,providers:[],targets:[],nodes:[],resourceGroups:[],publicDashboard:false}});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const base = 'http://127.0.0.1:'+await app.listen();
    const owner=app.store.createUser('funboy','member'), cooper=app.store.createUser('Cooper','operator'), other=app.store.createUser('Mira','member'),
        admin=app.store.createUser('Admin','admin'), viewer=app.store.createUser('Viewer','viewer');
    async function api<T>(url:string, token:string,method='GET',input?:object) {
        const r=await fetch(base+url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:input && JSON.stringify(input)});
        return {status:r.status, data:await r.json() as T};
    }
    const p=await api<Project>('/api/projects',owner.token,'POST',{name:'Editor project',memberIds:[cooper.user.id]});
    assert.equal(p.status,201);
    const key=p.data.id;
    const developers=(token:string,body?:object)=>api<ProjectDevelopers>('/api/projects/'+key+'/developers',token,body?'PATCH':'GET',body);
    return {app,owner,cooper,other,admin,viewer,api,key,developers};
}

test('project creator can find developers by name; members and viewers see only their own project roster', async t => {
    const f=await fixture(t);
    const list=await f.api<{candidates:ProjectDeveloper[]}>('/api/projects/developer-candidates',f.owner.token);
    assert.equal(list.status,200);assert.ok(list.data.candidates.some(p=>p.name==='Cooper'));
    assert.ok(list.data.candidates.every(u=>Object.keys(u).sort().join(',')==='id,name,role' && u.role!=='viewer' && u.id!==f.owner.user.id));
    assert.equal((await f.api('/api/projects/developer-candidates',f.viewer.token)).status,403);
    assert.equal((await f.api('/api/users',f.owner.token)).status,403);
    const roster=await f.developers(f.cooper.token);
    assert.equal(roster.status,200);assert.deepEqual(roster.data.members,[{id:f.cooper.user.id,name:'Cooper',role:'operator'}]);
    assert.equal(roster.data.owner.name,'funboy');assert.equal(roster.data.canManage,false);assert.deepEqual(roster.data.candidates,[]);
    assert.equal((await f.developers(f.other.token)).status,404);
    assert.equal((await f.developers(f.cooper.token,{add:[f.other.user.id]})).status,403);
    assert.equal((await f.developers(f.cooper.token,{remove:[f.owner.user.id]})).status,403);
    assert.equal((await f.developers(f.owner.token,{remove:[f.owner.user.id]})).status,400);
    assert.equal((await f.developers(f.owner.token,{add:[f.viewer.user.id]})).status,400);
    const legacy='/api/projects/'+f.key;
    assert.equal((await f.api(legacy,f.owner.token,'PATCH',{memberIds:[f.cooper.user.id,f.viewer.user.id]})).status,200);
    const readOnly=await f.developers(f.viewer.token);assert.equal(readOnly.status,200);assert.equal(readOnly.data.canManage,false);
    assert.equal((await f.developers(f.viewer.token,{addAll:true})).status,403);
    assert.equal((await f.api('/api/conversations',f.viewer.token,'POST',{projectId:f.key})).status,403);
});

test('concurrent additive edits persist; a bulk grant takes current developers and leaves later registrations private', async t => {
    const f=await fixture(t), fifth=f.app.store.createUser('Jun','operator');
    assert.equal((await f.developers(f.owner.token,{add:[f.admin.user.id]})).status,200);
    const edits=await Promise.all([f.developers(f.owner.token,{add:[f.other.user.id]}),f.developers(f.admin.token,{add:[fifth.user.id]})]);
    assert.ok(edits.every(e=>e.status===200));
    const project=()=>f.app.store.require<Project>('project',f.key);
    assert.deepEqual(new Set(project().memberIds),new Set([f.other.user.id,f.cooper.user.id,fifth.user.id,f.admin.user.id]));
    const revision=project().membershipRevision;
    assert.equal((await f.developers(f.owner.token,{add:[f.other.user.id,f.other.user.id]})).status,200);
    assert.equal(project().membershipRevision,revision);
    const legacy='/api/projects/'+f.key;
    assert.equal((await f.api(legacy,f.owner.token,'PATCH',{memberIds:[f.cooper.user.id]})).status,409);
    assert.equal((await f.api(legacy,f.owner.token,'PATCH',{memberIds:[f.cooper.user.id],expectedMemberIds:[]})).status,409);
    assert.equal((await f.api(legacy,f.owner.token,'PATCH',{memberIds:[f.cooper.user.id],expectedMemberIds:project().memberIds})).status,200);
    const removalEvent=f.app.store.replay(f.other.user.id).at(-1);
    assert.equal(removalEvent?.type,'state.changed');assert.equal(removalEvent?.projectId,undefined);
    assert.equal((await f.developers(f.other.token)).status,404);
    assert.equal((await f.developers(f.owner.token,{addAll:true})).status,200);
    const bulkRevision=project().membershipRevision;
    await f.developers(f.owner.token,{addAll:true});assert.equal(project().membershipRevision,bulkRevision);
    const newMember=f.app.store.createUser('Later','member');assert.equal((await f.developers(newMember.token)).status,404);
    assert.ok(!project().memberIds.includes(f.viewer.user.id));
});

test('legacy projects which listed their owner as a member can be updated using the original roster',async t=>{
    const f=await fixture(t), project=f.app.store.require<Project>('project',f.key);
    project.memberIds=[f.owner.user.id,f.cooper.user.id,f.cooper.user.id];
    project.membershipRevision=3;
    f.app.store.put('project',project);
    const result=await f.api<Project>('/api/projects/'+f.key,f.owner.token,'PATCH',{
        memberIds:[f.other.user.id],expectedMemberIds:project.memberIds
    });
    assert.equal(result.status,200);
    assert.deepEqual(result.data.memberIds,[f.other.user.id]);
    assert.equal(result.data.ownerId,f.owner.user.id);
});

test('adding a developer to an ongoing project is safe; revocation checks only that developer’s own work and uncertain effects', async t=>{
    const f=await fixture(t);
    const otherProject=(await f.api<Project>('/api/projects',f.cooper.token,'POST',{name:'Second project'})).data;
    f.app.store.put('run',{id:'run_foo',ownerId:f.cooper.user.id,projectId:otherProject.id,status:'executing',operations:[]});
    f.app.store.put('run',{id:'run_owner',ownerId:f.owner.user.id,projectId:f.key,status:'planning',operations:[]});
    assert.equal((await f.developers(f.owner.token,{add:[f.other.user.id]})).status,200);
    assert.equal((await f.developers(f.owner.token,{remove:[f.cooper.user.id]})).status,200);
    await f.developers(f.owner.token,{add:[f.cooper.user.id]});
    f.app.store.put('run',{id:'run_old',ownerId:f.cooper.user.id,projectId:f.key,status:'failed',operations:[{state:'uncertain'}]});
    assert.equal((await f.developers(f.owner.token,{remove:[f.other.user.id,f.cooper.user.id]})).status,409);
    assert.equal((await f.developers(f.other.token)).status,200);
    f.app.store.remove('run','run_old');
    f.app.store.put('git-operation',{id:'git_old',ownerId:f.cooper.user.id,projectId:f.key,status:'running'});
    assert.equal((await f.developers(f.owner.token,{remove:[f.cooper.user.id]})).status,409);
    f.app.store.remove('git-operation','git_old');
    assert.equal((await f.developers(f.owner.token,{remove:[f.cooper.user.id]})).status,200);
    assert.equal((await f.developers(f.cooper.token)).status,404);
    const projectIds=(await f.api<{projects:Project[]}>('/api/bootstrap',f.cooper.token)).data.projects.map(p=>p.id);
    assert.ok(projectIds.includes(otherProject.id));assert.ok(!projectIds.includes(f.key));
});
