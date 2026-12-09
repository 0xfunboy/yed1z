import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Application} from '../src/server.ts';
import {defaultConfig} from '../src/config.ts';
import {Store} from '../src/store.ts';
import {archiveIndex, conversationPage, messagePage, setConversationVisibility} from '../src/chat-archive.ts';
import {accessibleRun, canRunAccess, replaceRunGrants} from '../src/run-access.ts';
import {Scheduler} from '../src/scheduler.ts';
import {Knowledge} from '../src/knowledge.ts';
import type {Conversation, Project, Run, User} from '../src/contracts.ts';
import {now} from '../src/util.ts';

const project = (owner: User, members: User[] = []): Project => ({id:'p1',ownerId:owner.id,memberIds:members.map(u=>u.id),name:'AIR3 fixture',description:'',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
const conversation = (p: Project, i: number, userId=p.ownerId): Conversation => ({id:'chat_'+String(i).padStart(5,'0'),ownerId:userId,projectId:p.id,title:'RC '+i,createdAt:new Date(1700000000000+i*1000).toISOString(),updatedAt:now(),messages:[{id:'message_'+i,role:'user',text:i===7?'Unique early memory boundary':'Message '+i,createdAt:now()}]});
const run = (p: Project, chat: Conversation): Run => ({id:'run-fixture',ownerId:p.ownerId,projectId:p.id,conversationId:chat.id,goal:'Shared mission goal',mode:'mission',status:'queued',phase:'Queued',routeId:'fixture',tasks:[],iteration:0,maxIterations:3,maxParallel:3,budget:{maxModelCalls:48,maxOutputTokens:64000,callsUsed:0,outputTokensUsed:0},permissions:{write:false,commands:false,deploy:false},createdAt:now(),updatedAt:now()});

test('RC6 metadata pages cover 1201 chats; edits, search, cursor scope and revocation preserve privacy', async t => {
    const directory=await mkdtemp(path.join(tmpdir(),'rc6-archive-')), store=new Store(directory);
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const owner=store.createUser('Owner','operator').user, teammate=store.createUser('Other','operator').user;
    const p=store.put('project',project(owner,[teammate]));
    store.transaction(()=>{for(let i=0;i<1201;i++)store.put('conversation',conversation(p,i)); store.put('conversation', {...conversation(p,9000,teammate.id),title:'Private unique early memory boundary'});});
    const first=conversationPage(store,owner,{projectId:p.id,limit:37}), ids=first.items.map(c=>c.id);
    assert.equal(first.total,1201); assert.ok(first.hasMore);
    assert.ok(first.items.every(c=>c.messages.length===0 && c.messageWindow?.total===1));
    // Activity moves during pagination: immutable keys still cover every original thread once.
    store.put('conversation',{...store.require<Conversation>('conversation','chat_00007'),updatedAt:'2099-01-01T00:00:00Z'});
    let cursor=first.nextCursor;
    while(cursor){const page=conversationPage(store,owner,{projectId:p.id,limit:37,cursor}); ids.push(...page.items.map(c=>c.id));cursor=page.nextCursor;}
    assert.equal(ids.length,1201);assert.equal(new Set(ids).size,1201);
    assert.deepEqual(conversationPage(store,owner,{projectId:p.id,q:'early memory boundary'}).items.map(c=>c.id),['chat_00007']);
    assert.throws(()=>conversationPage(store,owner,{q:'different',cursor:first.nextCursor!}),{code:'CURSOR'});
    assert.throws(()=>conversationPage(store,teammate,{projectId:p.id,cursor:first.nextCursor!}),{code:'CURSOR'});
    const teammatePage=conversationPage(store,teammate,{projectId:p.id});assert.equal(teammatePage.total,1);
    store.put('project',{...p,memberIds:[]});
    assert.throws(()=>conversationPage(store,teammate,{projectId:p.id}),{code:'NOT_FOUND'});
    assert.equal(conversationPage(store,teammate).total,0);
});

test('Personal and team pages stay inside the project and follow the author’s visibility grant', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-chat-scope-')), store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, {recursive:true, force:true}); });
    const funboy = store.createUser('funboy', 'admin').user;
    const cooper = store.createUser('cooper', 'operator').user;
    const math = store.createUser('math', 'operator').user;
    const p = store.put('project', project(funboy, [cooper]));
    const second = store.put('project', {...project(cooper, [math]), id:'p2'});
    const personal = store.put('conversation', conversation(p, 7, cooper.id));
    const draft = store.put('conversation', conversation(p, 8, cooper.id));
    const fromOwner = store.put('conversation', conversation(p, 9));
    const otherProject = store.put('conversation', conversation(second, 10));
    setConversationVisibility(store, funboy, fromOwner.id, 'project', 0);
    setConversationVisibility(store, cooper, otherProject.id, 'project', 0);
    const items = (user: User, scope: 'mine' | 'team', projectId = p.id) => conversationPage(store, user, {projectId, scope}).items.map(c => c.id);
    assert.deepEqual(items(cooper, 'mine'), [draft.id, personal.id]);
    assert.deepEqual(items(cooper, 'team'), [fromOwner.id]);
    assert.deepEqual(items(math, 'team', second.id), [otherProject.id]);
    assert.equal(conversationPage(store, funboy, {projectId:p.id, scope:'team', q:'early memory boundary'}).total, 0);
    assert.throws(() => messagePage(store, funboy, personal.id, null), {code:'NOT_FOUND'});
    const cursor = conversationPage(store, cooper, {projectId:p.id, scope:'mine', limit:1}).nextCursor!;
    assert.ok(cursor);
    assert.throws(() => conversationPage(store, cooper, {projectId:p.id, scope:'team', cursor}), {code:'CURSOR'});

    setConversationVisibility(store, cooper, personal.id, 'project', 0);
    assert.deepEqual(items(cooper, 'mine'), [draft.id, personal.id]);
    assert.deepEqual(items(funboy, 'team'), [fromOwner.id, personal.id]);
    assert.deepEqual(conversationPage(store, funboy, {projectId:p.id, scope:'team', q:'early memory boundary'}).items.map(c => c.id), [personal.id]);
    assert.ok(archiveIndex(store, funboy, 1).chatArchive.sharedIds.includes(personal.id));
    assert.throws(() => messagePage(store, math, personal.id, null), {code:'NOT_FOUND'});
    const shared = messagePage(store, funboy, personal.id, null);
    assert.equal(shared.ownerLabel, 'cooper');
    assert.equal(shared.messages[0]?.authorLabel, 'cooper');
    assert.throws(() => setConversationVisibility(store, funboy, personal.id, 'private', 1), {code:'NOT_FOUND'});

    setConversationVisibility(store, cooper, personal.id, 'private', 1);
    assert.deepEqual(items(funboy, 'team'), [fromOwner.id]);
    assert.ok(!archiveIndex(store, funboy, 1).chatArchive.sharedIds.includes(personal.id));
    assert.throws(() => messagePage(store, funboy, personal.id, null), {code:'NOT_FOUND'});
    assert.deepEqual(items(cooper, 'mine'), [draft.id, personal.id]);
});

test('RC6 explicit mission grants do not share private chats or accounts; CAS, role and membership revoke authority', async t => {
    const directory=await mkdtemp(path.join(tmpdir(),'rc6-grants-')), store=new Store(directory);
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const owner=store.createUser('Owner','operator').user, colleague=store.createUser('Colleague','operator').user,
        viewer=store.createUser('Viewer','viewer').user, outside=store.createUser('Outside admin','admin').user;
    const p=store.put('project',project(owner,[colleague,viewer])), chat=store.put('conversation',conversation(p,1)), r=store.put('run',run(p,chat));
    const knowledge = new Knowledge(store);
    const privateFile=knowledge.addArtifact(owner,p.id,'private.md','Private chat attachment'),
        deliverable=knowledge.addArtifact(owner,p.id,'review.md','Reviewable output','deliverable',r.id);
    assert.throws(()=>accessibleRun(store,colleague,r.id),{code:'NOT_FOUND'});
    const grants=replaceRunGrants(store,owner,r.id,{expectedRevision:0,grants:[{userId:colleague.id,capabilities:['steer']},{userId:viewer.id,capabilities:['view']}]});
    assert.equal(grants.revision,1);assert.ok(canRunAccess(store,colleague,r,'steer'));assert.equal(canRunAccess(store,colleague,r,'release'),false);
    assert.equal(canRunAccess(store,outside,r,'view'),false);assert.equal(canRunAccess(store,viewer,r,'steer'),false);
    assert.deepEqual(store.listRuns(colleague).items.map(r=>r.id),[r.id]);assert.equal(conversationPage(store,colleague).total,0);
    assert.equal(knowledge.artifact(colleague,deliverable.id).content,'Reviewable output');
    assert.throws(()=>knowledge.artifact(colleague,privateFile.id),{code:'NOT_FOUND'});
    assert.throws(()=>store.own(colleague,'conversation',chat.id),{code:'NOT_FOUND'});
    assert.throws(()=>replaceRunGrants(store,colleague,r.id,{expectedRevision:1,grants:[]}),{code:'RUN_OWNER'});
    assert.throws(()=>replaceRunGrants(store,owner,r.id,{expectedRevision:0,grants:[]}),{code:'GRANTS_CHANGED'});
    assert.throws(()=>replaceRunGrants(store,owner,r.id,{expectedRevision:1,grants:[{userId:viewer.id,capabilities:['approve']}]}),{code:'GRANTS_ROLE'});
    store.put('user',{...colleague,role:'viewer'});
    assert.equal(canRunAccess(store,colleague,r,'steer'),false,'previously captured user object cannot preserve revoked role');
    store.put('project',{...p,memberIds:[viewer.id]});
    assert.equal(canRunAccess(store,colleague,r,'view'),false);assert.equal(store.listRuns(colleague).total,0);
    replaceRunGrants(store,owner,r.id,{expectedRevision:1,grants:[]});
    assert.equal(canRunAccess(store,viewer,r,'view'),false);
    assert.throws(()=>knowledge.artifact(viewer,deliverable.id),{code:'NOT_FOUND'});
    assert.equal(store.replay(owner.id).filter(e=>e.type==='run.grants_changed').length,2);
});

test('RC6 checkpoints stream only the active task and recover it without replacing complete results or another attempt', async t => {
    const directory=await mkdtemp(path.join(tmpdir(),'rc6-progress-'));
    let store=new Store(directory);t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const owner=store.createUser('Owner','operator').user,p=store.put('project',project(owner)),chat=store.put('conversation',conversation(p,1));
    const r=run(p,chat);r.status='executing';
    r.tasks=Array.from({length:128},(_,i)=>({id:'task_'+i,runId:r.id,label:'Task '+i,role:'researcher',instruction:'Inspect',dependencies:[],routeId:'route',
        status:i===0?'running':'succeeded',attempt:1,output:i===0?'partial ':'x'.repeat(5000),evidenceIds:[]}));
    store.put('run',r);
    const original=store.db.prepare("SELECT data FROM entities WHERE kind='run'").get()!.data;
    r.tasks[0].output='partial text saved during streaming';store.checkpointTask(r,r.tasks[0]);
    assert.equal(store.db.prepare("SELECT data FROM entities WHERE kind='run'").get()!.data,original,'stream checkpoint must not rewrite 128 tasks');
    const bytes=String(store.db.prepare("SELECT data FROM entities WHERE kind='task-progress'").get()!.data).length;
    assert.ok(bytes<1000,`single-task progress ${bytes} bytes`);
    store.close();store=new Store(directory);
    assert.equal(store.require<Run>('run',r.id).tasks[0].output,'partial text saved during streaming');
    store.recover();const recovered=store.require<Run>('run',r.id);
    assert.equal(recovered.tasks[0].output,'partial text saved during streaming');
    assert.equal(recovered.status,'interrupted');
    assert.equal(store.all('task-progress').length,0);
    recovered.tasks[0].status='running';recovered.tasks[0].attempt=2;recovered.tasks[0].output='new attempt';store.put('run',recovered);
    store.checkpointTask(r,r.tasks[0]);assert.equal(store.require<Run>('run',r.id).tasks[0].output,'new attempt');
    recovered.tasks[0].status='succeeded';store.put('run',recovered);
    store.checkpointTask(r,r.tasks[0]);assert.equal(store.require<Run>('run',r.id).tasks[0].output,'new attempt');
});

test('RC6 shared mission HTTP controls and live stream stop at grant revocation', {timeout:10000}, async t => {
    const directory=await mkdtemp(path.join(tmpdir(),'rc6-team-http-'));
    const app=new Application({directory,config:{...defaultConfig(),port:0,nodes:[],links:[],providers:[],targets:[],resourceGroups:[]}});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const owner=app.store.createUser('Owner','operator'), colleague=app.store.createUser('Colleague','operator');
    const p=app.store.put('project',project(owner.user,[colleague.user])), chat=app.store.put('conversation',conversation(p,1)), r=app.store.put('run',run(p,chat));
    replaceRunGrants(app.store,owner.user,r.id,{expectedRevision:0,grants:[{userId:colleague.user.id,capabilities:['steer']}]});
    const base='http://127.0.0.1:'+await app.listen(), headers={authorization:'Bearer '+colleague.token,'content-type':'application/json'};
    const get=await fetch(base+'/api/runs/'+r.id,{headers});assert.equal(get.status,200);
    assert.equal((await fetch(base+'/api/conversations/'+chat.id,{headers})).status,404);
    const post=(action:string,data:unknown)=>fetch(base+'/api/runs/'+r.id+'/'+action,{method:'POST',headers,body:JSON.stringify(data)});
    assert.equal((await post('pause',{})).status,409);
    const paused=await post('pause',{expectedUpdatedAt:r.updatedAt});assert.equal(paused.status,200,await paused.text());
    assert.equal((await post('steer',{expectedUpdatedAt:r.updatedAt,text:'stale edit'})).status,409);
    const current=app.store.require<Run>('run',r.id);
    assert.equal((await post('release',{expectedUpdatedAt:current.updatedAt})).status,403);
    // From here stream only fresh events, avoiding unrelated replay/invalidation frames.
    const stop=new AbortController();t.after(()=>stop.abort());
    const last=Number(app.store.db.prepare('SELECT COALESCE(MAX(id),0) AS id FROM events').get()!.id);
    const stream=await fetch(base+'/api/events?after='+last,{headers,signal:stop.signal}), reader=stream.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value),/: connected/);
    app.store.emit({ownerId:owner.user.id,projectId:p.id,runId:r.id,type:'task.message',text:'authorized output'});
    assert.match(new TextDecoder().decode((await reader.read()).value),/authorized output/);
    replaceRunGrants(app.store,owner.user,r.id,{expectedRevision:1,grants:[]});
    app.store.emit({ownerId:owner.user.id,projectId:p.id,runId:r.id,type:'task.message',text:'secret after revoke'});
    app.store.emit({ownerId:colleague.user.id,type:'test.barrier'});
    let frames='';while(!frames.includes('test.barrier'))frames+=new TextDecoder().decode((await reader.read()).value);
    assert.doesNotMatch(frames,/secret after revoke/);
    assert.equal((await fetch(base+'/api/runs/'+r.id,{headers})).status,404);
    stop.abort();
});

test('RC6 queue shares the next grant with a teammate and an independent project without splitting a dual-node lease', async () => {
    const scheduler=new Scheduler([{id:'a',label:'Strix A',nodeIds:[],capacity:1},{id:'b',label:'Strix B',nodeIds:[],capacity:1}]);
    const signal=AbortSignal.timeout(3000), order:string[]=[];
    const hold=await scheduler.acquire(['a','b'],signal,{scope:{userId:'busy',projectId:'air3'}});
    const jobs=Array.from({length:8},(_,i)=>scheduler.acquire(['a','b'],signal,{scope:{userId:'busy',projectId:i===7?'polar':'air3'}}).then(release=>{order.push(i===7?'polar':'air3');release();}));
    jobs.push(scheduler.acquire(['a','b'],signal,{scope:{userId:'colleague',projectId:'eliza'}}).then(release=>{order.push('colleague');release();}));
    hold();await Promise.all(jobs);
    assert.equal(order[0],'colleague');assert.ok(order.indexOf('polar')<=4,order.join(','));
    assert.deepEqual(scheduler.snapshot(),{a:0,b:0});assert.equal(scheduler.queue.length,0);
});

test('a late GPU release skips an expired waiter even before its timer runs', async t => {
    let elapsedMs = 0;
    t.mock.method(performance, 'now', () => elapsedMs);
    const scheduler = new Scheduler([{id:'gpu', label:'GPU', nodeIds:[], capacity:1}]);
    const signal = AbortSignal.timeout(3000);
    const release = await scheduler.acquire(['gpu'], signal, {maxWaitMs:0});
    await assert.rejects(scheduler.acquire(['gpu'], signal, {maxWaitMs:0}), {code:'QUEUE_TIMEOUT'});

    const expired = assert.rejects(scheduler.acquire(['gpu'], signal, {maxWaitMs:20}), {code:'QUEUE_TIMEOUT'});
    const next = scheduler.acquire(['gpu'], signal);
    assert.equal(scheduler.queue.length, 2);
    // Let the deadline pass while the timer callback is still pending.
    elapsedMs = 30;
    release();
    await expired;

    const releaseNext = await next;
    releaseNext();
    assert.equal(scheduler.queue.length, 0);
    assert.deepEqual(scheduler.snapshot(), {gpu:0});
});
