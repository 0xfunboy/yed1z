import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InferenceRequest } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { Bootstrap, Conversation, GitIdentityState, Project, Run } from '../src/contracts.ts';
import { Application } from '../src/server.ts';
import { id, now } from '../src/util.ts';

const endpoint = '/api/git-profiles/identity';
const editor = {source:'vscode',login:'Editor-Example',auto:true};
const github = {source:'github',token:'github_pat_only_for_test'};
async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-git-identity-'));
    const calls:InferenceRequest[] = [];
    const app = new Application({directory, config:{...defaultConfig(), port:0, telemetryIntervalMs:300000,
        providers:(['cloud','local'] as const).map(tag=>({
            id:tag, label:tag, kind:'openai-compatible', tag, enabled:true,
            nodeIds:[], resourceGroupIds:[], baseUrl:'http://127.0.0.1:1/v1',
            models:[{model:'chat-'+tag,label:tag,capabilities:['chat','tools'],contextWindow:32768,
                ...(tag==='local' && {harnessToolTransport:'json-proposals' as const})}],
        })), targets:[]},
        complete:async request=>{
            calls.push(request);
            return {text:request.outputSchema?'{"answer":"ok"}':'ok',toolCalls:[],
                usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
        }});
    t.after(async()=>{ await app.close(); await rm(directory,{recursive:true,force:true}); });
    const owner=app.store.createUser('Owner','admin'), other=app.store.createUser('Other','operator');
    app.catalog.seed(owner.user);
    const origin='http://127.0.0.1:'+await app.listen();
    const loopback = globalThis.fetch;
    const api = async <T=GitIdentityState>(method:string, body?:unknown, actor=owner, path=endpoint, session=false, contentType='application/json') => {
        const headers = new Headers({'Content-Type':contentType,Origin:origin});
        if (session) headers.set('Cookie','yed1z_session='+app.store.session(actor.user));
        else headers.set('Authorization','Bearer '+actor.token);
        const response=await loopback(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
        return {status:response.status,data:await response.json() as T & {code?:string}};
    };
    return {app,owner,other,api,calls};
}

test('GitHub editor preference follows the operator and honors explicit sign-out across windows',async t=>{
    const {app,owner,other,api}=await fixture(t);
    const expectedUserId=owner.user.id;
    assert.deepEqual((await api('GET')).data,{});
    assert.equal((await api('POST',{...editor,expectedUserId},other)).status,409);
    assert.equal((await api('POST',editor,owner,endpoint,true)).status,403);
    for(const input of [{...editor,token:github.token},{...editor,login:'name\nPrompt'},{...editor,login:'@name'},{...editor,login:'x'.repeat(40)},
        {...editor,auto:1},{...github,token:owner.token},{...github,login:'my-name'}])
        assert.equal((await api('POST',input)).status,400);
    for(const role of ['member','viewer'] as const){
        const account=app.store.createUser(role,role);
        assert.equal((await api('GET',undefined,account)).status,403);
        assert.equal((await api('POST',editor,account)).status,403);
        assert.equal((await api<Bootstrap>('GET',undefined,account,'/api/bootstrap')).data.gitIdentity,undefined);
    }
    const result=await api('POST',{...editor,expectedUserId});
    assert.equal(result.status,200);
    assert.equal(result.data.identity?.login,editor.login);
    assert.equal(result.data.identity?.source,'vscode');
    assert.deepEqual((await api<Bootstrap>('GET',undefined,owner,'/api/bootstrap')).data.gitIdentity,result.data);
    assert.deepEqual((await api<Bootstrap>('GET',undefined,other,'/api/bootstrap')).data.gitIdentity,{});
    assert.deepEqual((await api('POST',{...editor,login:'Second'})).data,result.data);
    assert.equal((await api('PATCH',editor)).status,404);
    assert.equal((await api('DELETE',{expectedUserId:other.user.id})).status,409);
    assert.equal((await api('DELETE',{expectedUserId:other.user.id},owner,endpoint,false,'text/plain')).status,415);
    assert.deepEqual((await api('GET')).data,result.data);
    assert.deepEqual((await api('DELETE',{expectedUserId})).data,{autoLinkDisabled:true});
    assert.deepEqual((await api('POST',editor)).data,{autoLinkDisabled:true});
    assert.equal((await api('POST',{...editor,auto:false},other)).data.identity?.login,editor.login);
    assert.deepEqual((await api('GET')).data,{autoLinkDisabled:true});
    assert.equal((await api('POST',{...editor,auto:false})).data.identity?.login,editor.login);
    assert.deepEqual(app.store.all('git-profile'),[]);
});

test('GitHub web verification is bounded, single-purpose and never stores or returns a token or account payload',async t=>{
    const {app,api,owner}=await fixture(t);
    const secrets=()=>app.store.db.prepare('SELECT count(*) AS total FROM secrets').get()!.total;
    const count=secrets();
    let status=200;
    const requests:Array<[string,RequestInit]> = [];
    t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
        requests.push([url,options]);
        if(status===0)throw new Error(github.token);
        if(status===302)return Response.redirect('https://example.invalid');
        const login=status===201?'unsafe\nlogin':status===202?'x'.repeat(100000):'Web-Example';
        return Response.json({login,email:'private@example.invalid',details:github.token},{status:status<300?200:status});
    });
    const result=await api('POST',github,owner,endpoint,true);
    assert.equal(result.status,200);
    assert.equal(requests.length,1);
    const [url,options]=requests[0];
    assert.equal(url,'https://api.github.com/user');
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    assert.ok(options.signal);
    assert.equal(new Headers(options.headers).get('Authorization'),'Bearer '+github.token);
    assert.equal(result.data.identity?.login,'Web-Example');
    assert.equal(result.data.identity.source,'github');
    assert.deepEqual((await api('POST',editor)).data,result.data);
    for(status of [0,302,401,403,429,500,201,202]){
        const failure=await api('POST',github);
        assert.equal(failure.status,[401,403].includes(status)?422:502);
        assert.doesNotMatch(JSON.stringify(failure),/private@example|github_pat/);
        assert.deepEqual((await api('GET')).data,result.data);
    }
    assert.equal(secrets(),count);
    assert.doesNotMatch(JSON.stringify([result.data,app.store.all('git-identity'),app.store.replay(owner.user.id)]),/private@example|github_pat/);
});

test('an outstanding GitHub verification cannot restore a revoked link or operator role',async t=>{
    const {app,api,owner}=await fixture(t);
    let callback=async()=>{ await api('DELETE'); };
    t.mock.method(globalThis,'fetch',async()=>{await callback();return Response.json({login:'Example'});});
    assert.equal((await api('POST',github)).status,409);
    callback=async()=>{app.store.put('user',{...owner.user,role:'member'});};
    assert.equal((await api('POST',github)).status,403);
    app.store.put('user',owner.user);
    assert.deepEqual((await api('GET')).data,{autoLinkDisabled:true});
});

test('private chat adapters receive only the current GitHub handle and discard it after unlinking or sharing',async t=>{
    const {app,owner,other,api,calls}=await fixture(t);
    const routes=app.catalog.models(owner.user);
    const project=app.store.put<Project>('project',{id:id('prj'),ownerId:owner.user.id,memberIds:[other.user.id],name:'Test',description:'',
        routes:{primary:routes[0].id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=(await api<Conversation>('POST',{projectId:project.id},owner,'/api/conversations')).data;
    const send=async (group:string)=>{
        const route=routes.find(item=>item.providerId===group)!;
        const start=calls.length;
        const run=await api<Run>('POST',{mode:'chat',routeId:route.id,text:'Conferma con un saluto.',routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}},
            owner,'/api/conversations/'+chat.id+'/messages');
        assert.equal(run.status,202,JSON.stringify(run.data));
        await app.orchestrator.idle(run.data.id);
        const done=app.store.require<Run>('run',run.data.id);
        assert.equal(done.status,'succeeded',done.error);
        assert.equal(calls.length,start+1);
        return {run:done,wire:JSON.stringify(calls[start].messages)};
    };
    t.mock.method(globalThis,'fetch',async()=>Response.json({login:'Web-Example',email:'private@example.invalid'}));
    assert.equal((await api('POST',{...editor,login:'OtherUser'},other)).status,200);
    assert.equal((await api('POST',github)).status,200);
    for(const group of ['cloud','local']){
        const {wire}=await send(group);
        assert.match(wire,/@Web-Example/);
        assert.match(wire,/grants no repository access/);
        assert.doesNotMatch(wire,/github_pat|private@example|OtherUser/);
    }
    const {run}=await send('cloud');
    const exact=()=>app.store.contextManifests(owner.user,run.id,{includeMessages:true});
    assert.ok(exact().some(manifest=>manifest.assembledMessages?.some(message=>message.content.includes('@Web-Example'))));
    await api('DELETE');
    assert.ok(exact().every(manifest=>!manifest.assembledMessages));
    assert.throws(()=>app.orchestrator.assertCurrentInputs(owner.user,chat,run.tasks[0].context!,run),/GitHub/);
    assert.doesNotMatch((await send('local')).wire,/Web-Example|OtherUser/);
    await api('POST',{...editor,auto:false});
    assert.match((await send('cloud')).wire,/@Editor-Example/);
    assert.equal((await api('PATCH',{visibility:'project',expectedRevision:0},owner,'/api/conversations/'+chat.id+'/visibility')).status,200);
    assert.doesNotMatch((await send('local')).wire,/Editor-Example|Web-Example|OtherUser/);
    assert.doesNotMatch(JSON.stringify((await api<Bootstrap>('GET',undefined,other,'/api/bootstrap')).data),/Editor-Example|Web-Example|github_pat/);
});
