import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, ModelRoute, Project, Run } from '../src/contracts.ts';
import { Application } from '../src/server.ts';
import { apiPath, GatewayClient } from '../vscode/src/client.ts';
import { assertCurrentJourneyInputs } from '../src/project-journey.ts';
import { id, now } from '../src/util.ts';
import type { InferenceRequest } from '../src/adapters/types.ts';

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'yed1z-project-journey-'));
    const calls: InferenceRequest[] = [];
    const app = new Application({ directory, config: { ...defaultConfig(), port: 0, targets: [], providers: [{
        id: 'desk', label: 'Desk', enabled: true, kind: 'openai-compatible', tag: 'local', nodeIds: [], resourceGroupIds: [], sharedAccount: false,
        baseUrl: 'http://127.0.0.1:1/v1', models: [{ model: 'writer', label: 'Writer', contextWindow: 32768, capabilities: ['chat'] }]
    }] }, complete: async request => {
        calls.push(request);
        request.onText('Fixture receipt.');
        return { text: 'Fixture receipt.', toolCalls: [], finishReason:'stop', usage:{inputTokens:10,outputTokens:4},
            metrics:{totalMs:3,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}},
            quota:{state:'unknown',source:'unknown',observedAt:now()} };
    } });
    t.after(async () => { await app.close(); await rm(directory, { recursive:true, force:true }); });
    const alice = app.store.createUser('Alice', 'operator'), bob = app.store.createUser('Bob', 'operator');
    const eve = app.store.createUser('Eve', 'member'), viewer = app.store.createUser('Viewer', 'viewer');
    app.catalog.seed(alice.user);
    const aliceRoute = app.catalog.models(alice.user)[0];
    const bobAccount = app.catalog.addAccount(bob.user, 'desk', 'Bob personal', 'fixture-bob-secret');
    const bobRoute = app.store.put<ModelRoute>('model', { ...aliceRoute, id:id('model'), ownerId:bob.user.id, accountId:bobAccount.id });
    const project = app.store.put<Project>('project', {
        id:id('prj'), ownerId:alice.user.id, memberIds:[bob.user.id, viewer.user.id], name:'Shared work', description:'Project context',
        routes:{primary:aliceRoute.id}, verifyRecipeIds:[], createdAt:now(), updatedAt:now()
    });
    const privateProject = app.store.put<Project>('project', { ...project, id:id('prj'), memberIds:[] });
    const historical = (projectId:string, suffix:string) => app.store.put<Conversation>('conversation', {
        id:'conv_history_'+suffix, ownerId:alice.user.id, projectId, title:'SECRET historical title', routeId:aliceRoute.id,
        createdAt:'2025-10-03T12:00:00.000Z', updatedAt:now(),
        messages:[{id:id('msg'),role:'user',text:'SECRET first message',createdAt:now()}]
    });
    const thread = historical(project.id, 'z');
    historical(project.id, 'a');
    const other = historical(privateProject.id, 'private');
    const url = 'http://127.0.0.1:' + await app.listen();
    async function api(token:string, endpoint:string, method='GET', input?:unknown) {
        const response = await fetch(url+endpoint, { method, headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body: input === undefined ? undefined : JSON.stringify(input) });
        return { status:response.status, data:await response.json(), headers:response.headers };
    }
    const base='/api/projects/'+project.id+'/journey';
    return { app,calls,alice,bob,eve,viewer,project,privateProject,thread,other,aliceRoute,bobAccount,bobRoute,url,api,base,detail:base+'/'+thread.id };
}

test('members get a paged, bounded project Journey for existing conversations and runs; private APIs and other projects stay isolated',async t => {
    const {app,alice,bob,eve,viewer,project,privateProject,thread,other,api,base,detail} = await fixture(t);
    const run = app.store.put('run', { id:id('run'), projectId:project.id, conversationId:thread.id, ownerId:alice.user.id,
        createdAt:now(),updatedAt:now(),mode:'mission',status:'succeeded',goal:'SECRET objective',routeId:'SECRET account',
        verificationPassed:true, verification:{outputFiles:['SECRET filename']},
        tasks:[{id:'SECRET task',role:'reviewer',status:'succeeded',output:'SECRET files',instruction:'SECRET instruction',thinking:'SECRET internal'}] });
    const first = await api(bob.token,base+'?limit=1');
    assert.equal(first.status,200);
    assert.match(first.headers.get('Cache-Control') ?? '',/no-store/);
    assert.equal(first.data.items[0].id,thread.id);
    assert.equal(first.data.items[0].personal,false);
    assert.equal(first.data.items[0].ownerName,'Alice');
    assert.equal(first.data.items[0].runCount,1);
    const cursor = first.data.nextCursor;
    assert.ok(cursor);
    const second = await api(bob.token,base+'?limit=1&cursor='+cursor);
    assert.equal(second.status,200);
    assert.notEqual(second.data.items[0].id,thread.id);
    assert.equal(second.data.nextCursor,null);
    assert.equal((await api(alice.token,base+'?cursor='+cursor)).status,400);
    assert.equal((await api(bob.token,detail+'?cursor='+cursor)).status,400);
    assert.equal((await api(bob.token,detail+'/notes?cursor=invalid')).status,400);
    const view = await api(viewer.token,detail);
    assert.equal(view.status,200);
    assert.deepEqual(view.data.items[0].tasks,[{role:'reviewer',status:'succeeded'}]);
    assert.equal(view.data.items[0].deliveredFiles,1);
    assert.doesNotMatch(JSON.stringify([first.data,view.data]), /SECRET/);
    assert.match((await api(alice.token,detail)).data.thread.title,/SECRET historical/);
    assert.ok(!app.bootstrap(bob.user).conversations.some(c => c.id===thread.id));
    assert.equal((await api(alice.token,'/api/runs/'+run.id)).data.goal,'SECRET objective');
    assert.equal((await api(bob.token,'/api/runs/'+run.id)).status,404);
    assert.equal((await api(bob.token,'/api/runs/'+run.id+'/events')).status,404);
    assert.equal((await api(bob.token,base+'/'+other.id)).status,404);
    assert.equal((await api(bob.token,'/api/projects/'+privateProject.id+'/journey')).status,404);
    for (const endpoint of [base,detail,detail+'/notes']) assert.equal((await api(eve.token,endpoint)).status,404);
    assert.equal((await api(eve.token,detail+'/continue','POST',{})).status,404);
    assert.equal((await api(viewer.token,detail+'/continue','POST',{})).status,403);
    assert.equal((await api(viewer.token,detail+'/notes','POST',{text:'change'})).status,403);
    assert.equal((await api(bob.token,detail+'/share','PUT',{title:'takeover',handoff:''})).status,403);
});

test('explicit contributions continue under the developer’s personal account; withdrawn sources disappear before redispatch and stale retries cannot republish them',async t => {
    const {app,calls,alice,bob,eve,viewer,project,thread,other,bobAccount,bobRoute,api,base,detail} = await fixture(t);
    const publication={title:'Voxel test',handoff:'HANDOFF-NEON'};
    assert.equal((await api(alice.token,detail+'/share','PUT',publication)).status,200);
    const payload={text:'GREEN-OPEN-ISSUE',clientId:'first-note'};
    const note=await api(bob.token,detail+'/notes','POST',payload);
    assert.equal(note.status,201);
    assert.equal(note.data.authorId,bob.user.id);
    assert.equal((await api(bob.token,detail+'/notes','POST',payload)).data.id,note.data.id);
    assert.equal((await api(bob.token,detail+'/notes','POST',{...payload,text:'changed'})).status,409);
    assert.equal((await api(alice.token,detail+'/notes')).data.items.length,1);
    assert.equal((await api(bob.token,base+'/'+other.id+'/notes/'+note.data.id,'DELETE')).status,404);
    assert.equal((await api(viewer.token,detail+'/notes/'+note.data.id,'DELETE')).status,403);
    assert.equal((await api(eve.token,detail+'/notes/'+note.data.id,'DELETE')).status,404);
    assert.equal((await api(bob.token,detail)).data.thread.title,'Voxel test');
    const separate = await api(bob.token,detail+'/continue','POST',{});
    assert.equal(separate.status,201);
    const branch:Conversation=separate.data.conversation;
    assert.equal(branch.ownerId,bob.user.id);
    assert.equal(branch.journeySourceThreadId,thread.id);
    assert.equal(branch.routeId,undefined);
    assert.deepEqual(branch.messages,[]);
    assert.equal((await api(bob.token,detail+'/continue','POST',{})).data.conversation.id,branch.id);
    assert.equal(calls.length,0);
    const send=async () => {
        const accepted=await api(bob.token,'/api/conversations/'+branch.id+'/messages','POST',{text:'Salve, descrivi il contesto.',mode:'chat',routeId:bobRoute.id});
        assert.equal(accepted.status,202,JSON.stringify(accepted.data));
        for (let i=0;i<250;i++) {
            const result=app.store.require<Run>('run',accepted.data.id);
            if (result.status==='succeeded') return result;
            assert.notEqual(result.status,'failed',JSON.stringify(result.tasks.map(task=>task.error)));
            await new Promise(resolve=>setTimeout(resolve,10));
        }
        throw new Error('Run incompleta');
    };
    const first = await send();
    assert.equal(first.ownerId,bob.user.id);
    assert.equal(calls[0].connection.accountId,bobAccount.id);
    assert.equal(calls[0].secret,'fixture-bob-secret');
    const prompt = JSON.stringify(calls[0].messages);
    assert.match(prompt,/HANDOFF-NEON/);
    assert.match(prompt,/GREEN-OPEN-ISSUE/);
    assert.doesNotMatch(prompt,/SECRET/);
    const report = first.tasks[0].context!;
    assert.ok(report.sources.find(s=>s.id===note.data.id && s.kind==='project-note' && s.included && s.sha256));
    assertCurrentJourneyInputs(app.store,bob.user,branch,report);
    assert.equal((await api(alice.token,detail+'/notes/'+note.data.id,'DELETE')).status,200);
    assert.equal((await api(bob.token,detail+'/notes','POST',payload)).status,410);
    assert.equal((await api(alice.token,detail+'/share','PUT',{title:'',handoff:''})).status,200);
    assert.throws(()=>assertCurrentJourneyInputs(app.store,bob.user,branch,report),{code:'JOURNEY_CHANGED'});
    assert.doesNotMatch(JSON.stringify((await api(bob.token,detail)).data), /GREEN-OPEN-ISSUE|HANDOFF-NEON|Voxel test/);
    const manifests=app.store.db.prepare("SELECT data FROM entities WHERE kind='context-manifest' AND owner=?").all(bob.user.id);
    assert.ok(manifests.every(row=>!JSON.parse(String(row.data)).assembledMessages));
    await send();
    assert.doesNotMatch(JSON.stringify(calls[1].messages), /SECRET|HANDOFF-NEON|GREEN-OPEN-ISSUE/);
    app.store.put('project',{...project,memberIds:[]});
    assert.equal((await api(bob.token,base)).status,404);
    assert.equal((await api(bob.token,'/api/conversations/'+branch.id+'/messages','POST',{text:'Salve',mode:'chat',routeId:bobRoute.id})).status,404);
    assert.equal(calls.length,2);
});

test('VS Code pages notes and can publish and retract a handoff through the shared gateway transport', async t => {
    const {alice,bob,viewer,url,detail,thread,api} = await fixture(t);
    const native=new GatewayClient(url,alice.token);
    const signal=AbortSignal.timeout(5000);
    const share=await native.request('PUT',detail+'/share',{title:'Review team',handoff:'Regression case'},signal);
    assert.equal(share.status,200);
    await share.json();
    for (let i=0;i<3;i++) assert.equal((await api(alice.token,detail+'/notes','POST',{text:'note '+i})).status,201);
    const list=new GatewayClient(url,bob.token);
    const first=await (await list.request('GET',detail+'/notes?limit=1',undefined,signal)).json();
    const next=await (await list.request('GET',detail+'/notes?limit=1&cursor='+first.nextCursor,undefined,signal)).json();
    assert.notEqual(first.items[0].id,next.items[0].id);
    assert.ok(next.nextCursor);
    assert.equal((await api(bob.token,detail+'/notes/'+first.items[0].id,'DELETE')).status,403);
    for (const path of [detail+'?limit=101',detail+'/notes?limit=1&limit=2',detail+'/notes?owner=another']) assert.throws(()=>apiPath(path));
    assert.equal((await native.request('PUT',detail+'/share',{title:'',handoff:''},signal)).status,200);
    assert.equal((await api(alice.token,'/api/conversations/'+thread.id,'DELETE')).status,200);
    assert.equal((await api(viewer.token,detail+'/notes')).status,404);
});

test('an open live stream only receives a project invalidation for a colleague and stops receiving project events on revocation', async t => {
    const {app,alice,bob,project,url} = await fixture(t);
    const stop=new AbortController();
    const stream=await fetch(url+'/api/events', {headers:{Authorization:'Bearer '+bob.token},signal:stop.signal});
    assert.equal(stream.status,200);
    const reader=stream.body!.getReader();
    const decoder=new TextDecoder();
    async function until(type:string) {
        let frames='';
        const timeout=setTimeout(()=>stop.abort(),4000);
        try {
            while(!frames.includes(type)) {
                const chunk=await reader.read();
                assert.equal(chunk.done,false);
                frames+=decoder.decode(chunk.value,{stream:true});
            }
            return frames;
        } finally {clearTimeout(timeout);}
    }
    try {
        await until(': connected');
        app.store.emit({ownerId:alice.user.id,projectId:project.id,runId:'SECRET-run',type:'run.updated',data:{private:'SECRET-text'}});
        const visible=await until('project.journey.updated');
        assert.match(visible,new RegExp(project.id));
        assert.doesNotMatch(visible,/SECRET|runId|\nid: /);
        app.store.put('project',{...project,memberIds:[]});
        for(const actor of [alice,bob]) app.store.emit({ownerId:actor.user.id,projectId:project.id,type:'run.updated',text:'SECRET revoked'});
        app.store.emit({ownerId:bob.user.id,type:'probe.done'});
        const after=await until('probe.done');
        assert.doesNotMatch(after,/SECRET|journey.updated|run.updated/);
    } finally { stop.abort(); await reader.cancel().catch(()=>{}); }
});

test('canonical chat visibility follows membership on every read and a running writer cannot restore a revoked grant', async t => {
    const {app, api, alice, bob, viewer, eve, project, thread} = await fixture(t);
    const outsider = app.store.createUser('Outside admin','admin');
    const before = structuredClone(thread);
    before.messages = Array.from({length:64},(_,i) => ({
        id:'msg_'+i,role:i%2 ? 'assistant' : 'user',text:'Turn '+i,createdAt:now(),routeId:'PRIVATE-route',
        thinking:'PRIVATE-legacy',reasoningSummary:{source:'codex',text:'PRIVATE-summary',truncated:false},actions:[{title:'PRIVATE-command'}],runId:'PRIVATE-run',attachmentIds:['PRIVATE-file']
    }));
    before.branch = {conversationId:'PRIVATE-parent',messageId:'PRIVATE-source',createdAt:now()};
    app.store.put('conversation',before);
    const url = '/api/conversations/'+thread.id, toggle = (token:string,visibility:string,expectedRevision:number) =>
        api(token,url+'/visibility','PATCH',{visibility,expectedRevision});
    assert.equal((await api(bob.token,url)).status,404);
    assert.equal((await api(alice.token,url)).data.visibility,'private');
    assert.doesNotMatch(JSON.stringify((await api(alice.token,url+'/window')).data),/PRIVATE-legacy/);
    assert.equal((await toggle(alice.token,'project',0)).status,200);
    for(const token of [bob.token,viewer.token]) {
        const full = await api(token,url);
        assert.equal(full.status,200); assert.equal(full.data.messages.length,64);
        assert.equal(full.data.visibility,'project'); assert.doesNotMatch(JSON.stringify(full.data),/PRIVATE-/);
        const index = (await api(token,'/api/bootstrap?threads=index')).data;
        assert.ok(index.chatArchive.ids.includes(thread.id)); assert.ok(index.conversations.some((c:Conversation)=>c.id===thread.id));
        const legacy=(await api(token,'/api/bootstrap')).data.conversations.find((c:Conversation)=>c.id===thread.id);
        assert.equal(legacy.messages.length,64); assert.doesNotMatch(JSON.stringify(legacy),/PRIVATE-/);
        const search=(await api(token,'/api/conversations?q=Turn%2022')).data;
        assert.equal(search.total,1); assert.doesNotMatch(JSON.stringify(search),/PRIVATE-/);
        let page=(await api(token,url+'/window')).data;
        const messages = [...page.messages];
        assert.equal(messages.length,10);
        while (page.messageWindow.before) {
            const before=page.messageWindow.before;
            page=(await api(token,url+'/window?before='+before)).data;
            assert.equal(page.messages.length,Math.min(10,before));
            assert.equal(page.messageWindow.before,before-page.messages.length);
            messages.unshift(...page.messages);
        }
        assert.deepEqual(messages,full.data.messages);
        assert.equal((await api(token,'/api/me/position','PATCH',{view:'control',projectId:project.id,conversationId:thread.id})).status,200);
        assert.equal((await api(token,'/api/projects/'+project.id+'/drafts/'+thread.id)).status,404);
        assert.equal((await api(token,url+'/checkpoint')).status,404);
        assert.equal((await api(token,url+'/deliveries')).status,404);
        for(const [path,method,body] of [[url,'PATCH',{title:'Other'}],[url+'/branch','POST',{messageId:'msg_0'}],
            [url+'/messages','POST',{text:'Other'}],[url+'/visibility','PATCH',{visibility:'private',expectedRevision:1}],[url,'DELETE',undefined]] as const) {
            assert.ok([403,404].includes((await api(token,path,method,body)).status),method+' '+path);
        }
    }
    for(const token of [eve.token,outsider.token]) {
        assert.equal((await api(token,url)).status,404);
        assert.equal((await api(token,'/api/conversations?q=Turn%2022')).data.total,0);
    }
    const branch=(await api(alice.token,url+'/branch','POST',{messageId:'msg_7'})).data;
    assert.equal((await api(viewer.token,'/api/conversations/'+branch.id)).status,404);
    app.store.put('project',{...project,memberIds:[bob.user.id]});
    assert.equal((await api(viewer.token,url+'/window?before=24')).status,404);
    assert.equal((await api(viewer.token,'/api/me/position')).data,null);
    assert.equal((await toggle(alice.token,'private',1)).status,200);
    assert.equal((await toggle(alice.token,'project',0)).status,409,'an old form cannot republish after a full grant/revoke cycle');
    app.store.put('conversation',{...before,updatedAt:now()}); // a writer captured the conversation while it was shared
    for(const path of [url,url+'/window?before=24']) assert.equal((await api(bob.token,path)).status,404);
    assert.equal((await api(bob.token,'/api/conversations?q=Turn%2022')).data.total,0);
    assert.ok(!(await api(bob.token,'/api/bootstrap?threads=index')).data.chatArchive.ids.includes(thread.id));
    const notifications=app.store.replay(bob.user.id).filter(e=>e.type==='state.changed');
    assert.ok(notifications.length>=2);
    assert.doesNotMatch(JSON.stringify(notifications),/PRIVATE-|SECRET|Turn 22/);
});

test('sharing never grants viewer streaming of private traces; revocation blocks old URLs and replay', async t => {
    const {app, url, api, alice, viewer, project, thread, other, detail} = await fixture(t);
    const stop = new AbortController();
    const res = await fetch(url+'/api/events',{headers:{authorization:'Bearer '+viewer.token},signal:stop.signal});
    const reader=res.body!.getReader(), decoder=new TextDecoder();
    async function through(marker:string) {
        const timeout=setTimeout(()=>stop.abort(),3000);
        let text='';
        try {
            while(!text.includes(marker)){
                const part=await reader.read();
                assert.equal(part.done,false); text+=decoder.decode(part.value,{stream:true});
            }
            return text;
        } finally {clearTimeout(timeout);}
    }
    const route='/api/conversations/'+thread.id;
    try {
        await through(': connected');
        const announce=(marker:string)=>{
            app.store.emit({ownerId:alice.user.id,projectId:project.id,type:'message.delta',data:{messageId:thread.messages[0].id,delta:'PRIVATE live content'}});
            app.store.emit({ownerId:alice.user.id,projectId:project.id,type:'task.delta',data:{delta:'PRIVATE terminal log'}});
            app.store.emit({ownerId:viewer.user.id,type:marker});
        };
        assert.equal((await api(alice.token,route+'/visibility','PATCH',{visibility:'project',expectedRevision:0})).status,200);
        announce('probe.shared');
        const frames=await through('probe.shared');
        assert.match(frames,/state.changed/);assert.doesNotMatch(frames,/PRIVATE|SECRET|message\.delta|task\.delta/);
        assert.equal((await api(viewer.token,detail+'/continue','POST',{})).status,403);
        assert.equal((await api(viewer.token,'/api/conversations/'+other.id)).status,404);
        assert.equal((await api(viewer.token,'/api/projects/'+other.projectId+'/journey/'+thread.id)).status,404);
        assert.equal((await api(alice.token,route+'/visibility','PATCH',{visibility:'private',expectedRevision:1})).status,200);
        announce('probe.private');
        assert.doesNotMatch(await through('probe.private'),/PRIVATE|SECRET|message\.delta|task\.delta/);
        assert.equal((await api(viewer.token,route+'/window?before=1')).status,404);
        assert.equal((await api(viewer.token,route)).status,404);
        assert.ok(!(await api(viewer.token,'/api/bootstrap?threads=index&selected='+thread.id)).data.chatArchive.ids.includes(thread.id));
        assert.ok(!(await api(viewer.token,'/api/bootstrap')).data.conversations.some((c:Conversation)=>c.id===thread.id));
        assert.doesNotMatch(JSON.stringify(app.store.replay(viewer.user.id,0,500,true)),/PRIVATE|SECRET|message\.delta|task\.delta/);
        // An independent mission grant exposes task events, never transcript deltas.
        const mission=app.store.put('run',{id:id('run'),projectId:project.id,ownerId:alice.user.id,conversationId:thread.id,
            createdAt:now(),updatedAt:now(),goal:'Testing',mode:'chat',status:'succeeded',tasks:[]});
        const grant=await api(alice.token,'/api/runs/'+mission.id+'/grants','PUT',{expectedRevision:0,grants:[{userId:viewer.user.id,capabilities:['view']}]});
        assert.equal(grant.status,200);
        const reads = t.mock.method(app.store, 'get');
        app.store.emit({ownerId:alice.user.id,projectId:project.id,runId:mission.id,type:'message.delta',data:{delta:'PRIVATE transcript'}});
        app.store.emit({ownerId:alice.user.id,projectId:project.id,runId:mission.id,type:'task.updated',text:'Task finished'});
        app.store.emit({ownerId:viewer.user.id,type:'probe.granted'});
        const allowed=await through('probe.granted');
        reads.mock.restore();
        assert.ok(!reads.mock.calls.some(call => call.arguments[0] === 'run'), 'SSE must not hydrate full runs to project frames');
        assert.match(allowed,/Task finished/);assert.doesNotMatch(allowed,/PRIVATE|message\.delta/);
        const history=await api(viewer.token,'/api/runs/'+mission.id+'/events?after=0');
        assert.equal(history.status,200);
        assert.match(JSON.stringify(history.data),/Task finished/);
        assert.doesNotMatch(JSON.stringify(history.data),/PRIVATE|message\.delta/);
        assert.equal((await api(viewer.token,route)).status,404);
        // The same open stream must recheck both run privacy and the current
        // grant. A project reader still gets the redacted journey invalidation.
        const probeRun = async (marker: string) => {
            const scope = {ownerId: alice.user.id, projectId: project.id, runId: mission.id};
            app.store.emit({...scope, type: 'task.delta', data: {delta: 'PRIVATE progress'}});
            app.store.emit({...scope, type: 'run.updated', text: 'PRIVATE run'});
            app.store.emit({ownerId: viewer.user.id, type: marker});
            const data = await through(marker);
            assert.match(data, /project\.journey\.updated/);
            assert.doesNotMatch(data, /PRIVATE|task\.delta|run\.updated/);
        };
        app.store.put('run', {...mission, infrastructurePrivate: true});
        await probeRun('probe.infrastructure');
        app.store.put('run', mission);
        const revoked = await api(alice.token, '/api/runs/'+mission.id+'/grants', 'PUT', {expectedRevision: 1, grants: []});
        assert.equal(revoked.status, 200);
        await probeRun('probe.revoked');
        app.store.db.prepare('DELETE FROM auth WHERE user_id=?').run(viewer.user.id);
        app.store.emit({ownerId: viewer.user.id, type: 'probe.closed'});
        const timeout = setTimeout(() => stop.abort(), 3000);
        try { assert.equal((await reader.read()).done, true); } finally { clearTimeout(timeout); }


    } finally {stop.abort(); await reader.cancel().catch(()=>{});}
});
