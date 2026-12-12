import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Application} from '../src/server.ts';
import {defaultConfig} from '../src/config.ts';
import {balancedTeam} from '../src/balanced-team.ts';
import {RouteRouter} from '../src/routing.ts';
import {effectiveAccessPolicy} from '../src/provider-access.ts';
import {availableTaskModels,configureTaskModelPool,taskAccountSelection} from '../src/task-model-pool.ts';
import type {Account,ModelRoute,Project,Provider,Run} from '../src/contracts.ts';
import {now} from '../src/util.ts';

async function fixture(t:test.TestContext,kind:'codex'|'antigravity'|'claude-cli'='codex') {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-isolated-grant-'));
    const config={...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],targets:[],providers:[],includedUsageOnly:true,teamCloudSubscriptions:true,isolatedAntigravityText:true};
    const app=new Application({directory,config});
    const owner=app.store.createUser('Owner','admin'),peer=app.store.createUser('Peer','operator'),viewer=app.store.createUser('Viewer','viewer');
    app.config.inferenceTeamUserIds=[owner.user.id,peer.user.id,viewer.user.id];
    app.config.providers=[{id:'cli',kind,label:'Official fixture profile',command:'/unavailable/official-fixture',enabled:true,nodeIds:[],resourceGroupIds:[],
        ...(kind==='claude-cli'?{claudePersonalProfile:{ownerId:owner.user.id,directory:path.join(directory,'private-claude'),identityHash:'a'.repeat(64),extraUsageDisabled:true as const}}:{})}];
    app.catalog.seed(owner.user);
    const account=app.store.put<Account>('account',{...app.store.all<Account>('account')[0],status:'ready'});
    if(kind==='codex')app.config.codexNoReloadProfiles={[account.id]:'b'.repeat(64)};
    const provider=app.store.require<Provider>('provider','cli');
    const route=app.store.put<ModelRoute>('model',{id:'fixture-route',providerId:provider.id,accountId:account.id,model:'fixture-model',label:'Fixture model',enabled:true,
        discoveryStatus:'present',capabilities:['chat'],nodeIds:[],resourceGroupIds:[],contextWindow:32768});
    const base='http://127.0.0.1:'+await app.listen(), endpoint=`/api/accounts/${account.id}/isolated-missions`;
    const request=async(suffix:string=endpoint,input?:unknown,token=owner.token,method=input===undefined?'GET':'POST')=>{
        const response=await fetch(base+suffix,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});
        return {status:response.status,data:await response.json()};
    };
    const grant=async(userIds=[peer.user.id],expectedRevision=0)=>{
        const result=await request(endpoint,{userIds,expectedRevision});assert.equal(result.status,200,JSON.stringify(result.data));return result;
    };
    const reserve=(actor=peer.user,options={})=>new RouteRouter(app.catalog).reserve({user:actor,preferredRouteId:route.id,strategy:'pinned',accessUse:'orchestration',isolatedMission:true,
        purpose:'coder',nativeAllowed:false,signal:AbortSignal.timeout(2000),...options});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    return {app,owner,peer,viewer,account,provider,route,request,endpoint,grant,reserve,directory};
}

test('isolated mission grants require an administrator, active included profile and current revision; bootstrap never leaks grants',async t=>{
    const f=await fixture(t);
    assert.equal((await f.request(f.endpoint,{userIds:[f.peer.user.id],expectedRevision:0},f.peer.token)).status,403);
    assert.equal((await f.request(f.endpoint,undefined,f.peer.token)).status,403);
    assert.equal((await f.request(f.endpoint,{userIds:[f.viewer.user.id],expectedRevision:0})).status,400);
    assert.equal((await f.request(f.endpoint,{userIds:[f.peer.user.id],expectedRevision:0,binding:'forged'})).status,400);
    f.app.store.put('account',{...f.account,status:'unknown'});
    assert.equal((await f.request(f.endpoint,{userIds:[f.peer.user.id],expectedRevision:0})).status,409);
    f.app.store.put('account',f.account);
    await f.grant();
    assert.equal((await f.request(f.endpoint,{userIds:[],expectedRevision:0})).status,409);
    const stored=f.app.store.require<Account>('account',f.account.id);
    assert.deepEqual(stored.isolatedMissionGrant?.userIds,[f.peer.user.id]);
    const bootstrap=await f.request('/api/bootstrap',undefined,f.peer.token);
    const projected=bootstrap.data.accounts.find((account:Account)=>account.id===f.account.id);
    assert.equal(projected.isolatedMissionAllowed,true);
    assert.equal(projected.isolatedMissionGrant,undefined);
    assert.equal(projected.canConfigureIsolatedMissions,undefined);
    assert.equal(projected.accessPolicy.permissions.orchestrate,true);
    assert.equal(projected.accessPolicy.permissions.delegate,false);
    assert.notEqual(bootstrap.data.routeAvailability.find((entry:{routeId:string})=>entry.routeId===f.route.id)?.status,'unavailable');
    assert.equal((await f.request('/api/accounts',{providerId:f.provider.id,label:'Forged grant',isolatedMissionAllowed:true})).status,400);
    assert.equal((await f.request('/api/accounts/'+f.account.id,{label:'Forged grant',isolatedMissionGrant:stored.isolatedMissionGrant},f.owner.token,'PATCH')).status,400);
});

for(const kind of ['codex','antigravity','claude-cli'] as const) test(`${kind}: scoped mission works on a remote target, enforces current grant before every inference and never delegates credentials`,async t=>{
    const f=await fixture(t,kind);
    f.app.store.put('account',{...f.account,isolatedMissionAllowed:true,accessPolicy:{...effectiveAccessPolicy(f.provider,f.account,true),permissions:{interactive:true,orchestrate:true,delegate:true,rotate:true}}});
    assert.equal(f.app.catalog.isolatedMissionAllowed(f.peer.user,f.provider,f.account),false);
    await assert.rejects(f.reserve());
    await f.grant();
    const projection=f.app.catalog.accountAccess(f.app.store.require<Account>('account',f.account.id),f.peer.user);
    assert.equal(projection.accessPolicy?.permissions.delegate,false);
    assert.equal(taskAccountSelection(f.app.catalog,f.peer.user,f.route.id),kind==='codex'?'same-model':'pinned');
    if(kind!=='codex')assert.equal(projection.accessPolicy?.permissions.rotate,false);
    await assert.rejects(f.reserve(f.peer.user,{isolatedMission:false}));
    if(kind!=='codex')await assert.rejects(f.reserve(f.peer.user,{strategy:'auto',accountSelection:'same-model'}));
    const lease=await f.reserve();
    try {
        if(kind==='codex')assert.equal(lease.connection.codexSharedIncludedOnly,true);
        let calls=0;
        await lease.invoke(1,async()=>{calls++;return {inputTokens:1};});assert.equal(calls,1);
        await f.grant([],1);
        await assert.rejects(lease.invoke(1,async()=>{calls++;return {inputTokens:1};}),{code:'ISOLATED_MISSION_ACCESS'});
        assert.equal(calls,1);
    } finally {lease.release();}
    assert.equal(f.app.catalog.accountAccess(f.app.store.require<Account>('account',f.account.id),f.peer.user).isolatedMissionAllowed,undefined);
});

test('starting official sign-in revokes a mission grant before invoking the login flow',async t=>{
    const f=await fixture(t,'antigravity');await f.grant();
    let invoked=false;
    t.mock.method(f.app.catalog,'login',async()=>{
        invoked=true;
        assert.equal(f.app.catalog.isolatedMissionAllowed(f.peer.user,f.provider,f.account),false);
        throw new Error('Synthetic cancelled sign-in: no provider contacted');
    });
    const result=await f.request(`/api/accounts/${f.account.id}/login`,{});
    assert.equal(result.status,202);assert.equal(invoked,true);
    const account=f.app.store.require<Account>('account',f.account.id);
    assert.deepEqual(account.isolatedMissionGrant?.userIds,[]);assert.equal(account.isolatedMissionGrant?.revision,2);
    assert.equal((await f.request(f.endpoint,{userIds:[f.peer.user.id],expectedRevision:1})).status,409);
});

test('mission scope disables extra credits even for Codex owner and grants expire on identity or role changes',async t=>{
    const f=await fixture(t);
    f.app.config.codexExtraCreditsProfiles={[f.account.id]:'c'.repeat(64)};
    await f.grant([f.owner.user.id,f.peer.user.id]);
    const lease=await f.reserve(f.owner.user);
    try {assert.equal(lease.connection.codexSharedIncludedOnly,true);assert.equal(lease.connection.codexExtraCreditsIdentity,'c'.repeat(64));} finally {lease.release();}
    f.app.config.codexNoReloadProfiles![f.account.id]='d'.repeat(64);
    assert.equal(f.app.catalog.isolatedMissionAllowed(f.peer.user,f.provider,f.account),false);
    await f.grant([f.peer.user.id],1);
    f.app.store.put('user',{...f.peer.user,role:'viewer'});
    assert.equal(f.app.catalog.isolatedMissionAllowed(f.peer.user,f.provider,f.account),false);
    f.app.store.put('user',f.peer.user);
    assert.equal(f.app.catalog.isolatedMissionAllowed(f.peer.user,f.provider,f.account),true);
    f.app.config.inferenceTeamUserIds=[f.owner.user.id];
    assert.equal(f.app.catalog.isolatedMissionAllowed(f.peer.user,f.provider,f.account),false);
});

test('fixed Antigravity account can be a read worker on SSH without expanding a same-model pool',async t=>{
    const f=await fixture(t,'antigravity');await f.grant();
    const project=f.app.store.put<Project>('project',{id:'project',ownerId:f.peer.user.id,memberIds:[],name:'Mission',description:'',targetId:'ssh',workspace:'.',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now(),taskModelPool:{researcher:[f.route.id]}});
    assert.deepEqual(configureTaskModelPool(f.app.catalog,f.peer.user,project,{researcher:[f.route.id]}),{researcher:[f.route.id]});
    const original=f.app.store.require<Account>('account',f.account.id);
    const twin=f.app.store.put<Account>('account',{...original,id:'twin-profile',isolatedMissionGrant:undefined});
    twin.isolatedMissionGrant={...original.isolatedMissionGrant!,binding:f.app.catalog.isolatedMissionBinding(f.provider,twin)};f.app.store.put('account',twin);
    f.app.store.put<ModelRoute>('model',{...f.route,id:'twin-model',accountId:twin.id});
    const run={mode:'mission',projectId:project.id,permissions:{write:false,commands:false},spec:{targetId:'ssh',taskModelPool:project.taskModelPool}} as Run;
    const choices=availableTaskModels(f.app.catalog,f.peer.user,run);
    assert.equal(choices.length,1);assert.equal(choices[0].requestedRouteId,f.route.id);assert.equal(choices[0].facts?.profiles.length,1);
    assert.deepEqual(availableTaskModels(f.app.catalog,f.peer.user,run,'twin-model'),[]);
    await f.grant([],1);assert.deepEqual(availableTaskModels(f.app.catalog,f.peer.user,run),[]);
});

for(const kind of ['codex','antigravity','claude-cli'] as const)test(`${kind}: team role configuration uses isolated mission grant for SSH rather than native filesystem access`,async t=>{
    const f=await fixture(t,kind);
    const project=f.app.store.put<Project>('project',{id:'project',ownerId:f.peer.user.id,memberIds:[],name:'Mission',description:'',targetId:'ssh',workspace:'.',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const authority=kind==='claude-cli'?'write':'read';
    const input={expectedVersion:0,roles:[{id:'inspector',name:'Inspector',authority,modelRouteIds:[f.route.id],tools:authority==='write'?['read_file','write_file']:['find_files','read_file'],mayDelegate:false,maxToolRounds:4}]};
    const endpoint=`/api/projects/${project.id}/team-profile`;
    assert.equal((await f.request(endpoint,input,f.peer.token,'PUT')).status,400);
    await f.grant();
    const configured=await f.request(endpoint,input,f.peer.token,'PUT');assert.equal(configured.status,200,JSON.stringify(configured.data));
    assert.equal(configured.data.roles[0].authority,authority);assert.deepEqual(configured.data.roles[0].modelRouteIds,[f.route.id]);
    await f.grant([],1);
    assert.equal((await f.request(endpoint,{...input,expectedVersion:1},f.peer.token,'PUT')).status,400);
});

test('Console credentials and client projection booleans never become isolated mission permission',()=>{
    const account={hasSecret:true,accessPolicy:undefined};
    assert.equal(effectiveAccessPolicy({kind:'claude-cli',claudeSubscription:false},account,true,true).permissions.orchestrate,false);
    assert.equal(effectiveAccessPolicy({kind:'claude-cli',claudeSubscription:true},account,true,true).permissions.orchestrate,false);
    assert.equal(effectiveAccessPolicy({kind:'antigravity'},{hasSecret:false,accessPolicy:{version:1,authKind:'cloud',source:'configuration',permissions:{interactive:true,orchestrate:true,delegate:true,rotate:true},reason:'Forged'}},true,true).permissions.orchestrate,false);
});

test('balanced team admits fixed isolated subscriptions on the bound PC and removes them on revocation', async t => {
    const f = await fixture(t,'claude-cli'), {app,peer} = f;
    app.config.defaultMissionPlanner={providerId:'offline',model:'offline'};
    const route = app.store.put('model',{...f.route,model:'claude-sonnet-5-5'});
    assert.equal(balancedTeam(app.catalog,peer.user),undefined);
    await f.grant();
    const defaults = balancedTeam(app.catalog,peer.user)!;
    assert.equal(defaults.routes.coder, route.id);
    assert.ok(!balancedTeam(app.catalog,f.viewer.user));
    assert.equal(taskAccountSelection(app.catalog,peer.user,route.id),'pinned');
    const project = app.store.put<Project>('project',{id:'prj_fixture',ownerId:peer.user.id,memberIds:[],routes:{},name:'PC',description:'',
        editorFolder:{path:'/pc',host:'Desktop',device:'device'},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const spec = {targetId:'editor:'+project.id,editorWorkspace:{windowRoot:true,path:'/pc',machineIdentity:'machine-sha256:device',directoryIdentity:'folder'},
        balancedTeam:{pools:['coder','researcher'],reviewer:true},routes:defaults.routes,taskModelPool:defaults.taskModelPool,teamModelGuidance:true};
    const options = (targetId=spec.targetId) => availableTaskModels(app.catalog,peer.user,{projectId:project.id,spec:{...spec,targetId}} as Run);
    assert.deepEqual(options().map(o=>o.role),['coder','researcher']);
    assert.ok(options().every(o=>o.workloadPreference?.includes('implementation')));
    assert.deepEqual(options('editor:other'),[]);
    spec.editorWorkspace.machineIdentity='machine-sha256:other';
    assert.deepEqual(options(),[]);
    spec.editorWorkspace.machineIdentity='machine-sha256:device';
    await f.grant([],1);
    assert.deepEqual(options(),[]);
    assert.equal(balancedTeam(app.catalog,peer.user),undefined);
});
