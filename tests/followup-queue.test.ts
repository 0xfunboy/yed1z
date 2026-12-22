import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Conversation, Project, Run, User } from '../src/contracts.ts';
import { FollowupQueues } from '../src/followup-queue.ts';
import { bindFullAccess } from '../src/full-access.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { Store } from '../src/store.ts';

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-followups-'));
    const store = new Store(directory);
    const owner = store.createUser('Owner','admin').user, member = store.createUser('Member','member').user;
    const project = store.put<Project>('project',{id:'prj_fixture', ownerId:owner.id, memberIds:[member.id], name:'Fixture',
        description:'', routes:{}, workspace:'.', verifyRecipeIds:[], createdAt:'', updatedAt:''});
    const chat = store.put<Conversation>('conversation',{id:'conv_fixture', ownerId:owner.id, projectId:project.id, title:'Fixture',
        createdAt:'', updatedAt:'', messages:[]});
    const started: string[] = [];
    const received: Record<string,unknown>[]=[];
    function run(id: string, status: Run['status']) {
        return store.put('run',{id, ownerId:owner.id, projectId:project.id, conversationId:chat.id, status, mode:'chat',
            tasks:[], createdAt:'', updatedAt:''}) as Run;
    }
    const previous = run('run_before','executing');
    chat.messages.push({role:'user', id:'msg', runId:previous.id, text:'Before', createdAt:''});
    store.put('conversation', chat);
    let hold: Promise<void> | undefined;
    let entered: (()=>void) | undefined;
    let targetDefinition = 'first';
    const make = () => new FollowupQueues(store, async (_actor: User, _chatId: string, input, commit) => {
        entered?.();
        await hold;
        bindFullAccess(store,_actor,chat,project,input.fullAccessGrantId);
        const outcome = store.transaction(() => {
            const admitted = run('run_' + String(input.text),'succeeded');
            commit(admitted);
            return admitted;
        });
        received.push(input);
        started.push(String(input.text));
        return outcome;
    }, () => targetDefinition);
    let queues = make();
    t.after(async () => { await queues.close(); store.close(); await rm(directory,{force:true,recursive:true}); });
    const tick = () => new Promise(resolve => setImmediate(resolve));
    const input = (id: string, text = id) => ({text, queue:{id, afterRunId:previous.id}});
    return {store, owner, member, chat, project, previous, input, started, received, get queues() { return queues; },
        add: (id: string) => queues.enqueue(owner,chat.id,input(id)), tick,
        finish: (status: Run['status']) => { run(previous.id,status); queues.wake(chat.id); },
        restart: async () => { await queues.close(); queues = make(); },
        hold: (promise: Promise<void>, entering:()=>void) => { hold=promise; entered=entering; },
        changeTarget: () => { targetDefinition='replacement'; }};
}

test('FIFO uses atomic commits, private receipts, optimistic editing and idempotent retry after dispatch', async t => {
    const f = await fixture(t);
    f.add('one'); f.add('two'); f.add('three'); f.add('two');
    assert.ok(f.store.get('conversation',f.chat.id));
    assert.deepEqual(f.queues.summaries(f.member,new Set([f.project.id])), {});
    assert.throws(() => f.queues.item(f.member,f.chat.id,'one'));
    f.queues.change(f.owner,f.chat.id,'two',{revision:1,text:'updated'},false);
    assert.throws(() => f.queues.change(f.owner,f.chat.id,'two',{revision:1,text:'stale'},false));
    f.queues.change(f.owner,f.chat.id,'three',{revision:1},true);
    await f.tick();
    assert.deepEqual(f.started,[]);
    f.finish('succeeded'); await f.tick();
    assert.deepEqual(f.started,['one','updated']);
    assert.equal(f.queues.read(f.owner,f.chat.id).items.length,0);
    f.add('one'); await f.tick();
    assert.deepEqual(f.started,['one','updated']);
    assert.throws(() => f.queues.enqueue(f.owner,f.chat.id,f.input('one','different')));
    f.store.deleteConversation(f.owner,f.chat.id);
    assert.equal(f.store.all('followup-receipt').length,0);
});

test('restart and cancellation require explicit resume, with fresh scope and authority at dispatch', async t => {
    const f = await fixture(t);
    f.add('one');
    await f.restart(); f.finish('cancelled'); await f.tick();
    assert.deepEqual(f.started,[]);
    assert.match(f.queues.read(f.owner,f.chat.id).paused!, /riavviato/);
    f.queues.resume(f.owner,f.chat.id); await f.tick();
    assert.deepEqual(f.started,['one']);

    f.finish('executing'); f.add('two'); f.finish('cancelled'); await f.tick();
    assert.match(f.queues.read(f.owner,f.chat.id).paused!, /turno precedente/);
    f.changeTarget(); f.queues.resume(f.owner,f.chat.id); await f.tick();
    assert.match(f.queues.read(f.owner,f.chat.id).paused!, /destinazione/);
    assert.deepEqual(f.started,['one']);
    f.queues.change(f.owner,f.chat.id,'two',{revision:1},true);

    f.finish('executing'); f.add('three'); f.store.put('user',{...f.owner,role:'viewer'});
    f.finish('succeeded'); await f.tick();
    assert.match(f.queues.read(f.owner,f.chat.id).paused!, /permesso/);
    assert.deepEqual(f.started,['one']);
});

test('an edit while admission awaits a provider invalidates and rolls back the superseded run', async t => {
    const f = await fixture(t);
    let release!: () => void, entering!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entering = resolve; });
    f.hold(gate, entering);
    f.add('first'); f.finish('succeeded'); await started;
    f.queues.change(f.owner,f.chat.id,'first',{revision:1,text:'second'},false);
    release(); await f.tick();
    assert.deepEqual(f.started,['second']);
    assert.equal(f.store.get('run','run_first'),undefined);
});

test('explicit guidance is scoped to the current run, consumed once and never inherits an automatic grant',async t=>{
    const f=await fixture(t);
    const {owner,previous,chat,queues}=f;
    const draft=f.input('guide','Verifica anche il manifest');
    queues.enqueue(owner,chat.id,{...draft,mode:'auto',queue:{...draft.queue,offerGuidance:true}});
    assert.equal(queues.takeGuidance(previous),undefined);
    assert.throws(()=>queues.change(f.member,chat.id,'guide',{revision:1,guideRun:previous.id},false));
    queues.change(owner,chat.id,'guide',{revision:1,guideRun:previous.id},false);
    assert.equal(queues.summaries(owner,new Set([previous.projectId]))[chat.id].items[0].guideRun,previous.id);
    assert.equal(queues.takeGuidance({...previous,id:'other'}),undefined);
    queues.change(owner,chat.id,'guide',{revision:2,text:'Rileggi il file'},false);
    assert.equal(queues.takeGuidance(previous),undefined);
    queues.change(owner,chat.id,'guide',{revision:3,guideRun:previous.id},false);
    assert.equal(queues.takeGuidance(previous)?.text,'Rileggi il file');
    assert.equal(queues.takeGuidance(previous),undefined);
    assert.deepEqual(previous.permissions,{write:false,commands:false,deploy:false});
    assert.equal(f.store.require<Run>('run',previous.id).guidance?.length,1);
    f.finish('succeeded');await f.tick();
    assert.deepEqual(f.started,[]);
});

test('queued Full Access expires to Manual without blocking or passing a stale editor approval',async t=>{
    const f=await fixture(t);
    f.queues.enqueue(f.owner,f.chat.id,{...f.input('queued'),permissions:{write:true,commands:true},
        fullAccessGrantId:'old-grant',editorScope:{automaticTurn:'old-consent'}});
    f.finish('succeeded');
    await f.tick();
    assert.deepEqual(f.started,['queued']);
    const [input]=f.received;
    assert.equal(input.fullAccessGrantId,undefined);
    assert.deepEqual(input.editorScope,{});
    assert.deepEqual(input.permissions,{write:false,commands:false,deploy:false});
});

test('revoking Full Access during asynchronous admission sends the queued message once in Manual',async t=>{
    const f=await fixture(t);
    const {owner,chat,project}=f;
    const old={id:'full_before',ownerId:owner.id,conversationId:chat.id,projectId:project.id,
        expectedWorkspace:conversationDestination(project,chat),createdAt:new Date().toISOString(),expiresAt:null};
    f.store.put('full-access-grant',old);
    const gate=Promise.withResolvers<void>(),entered=Promise.withResolvers<void>();
    f.hold(gate.promise,entered.resolve);
    const request={...f.input('queued'),permissions:{write:true,commands:true},
        fullAccessGrantId:old.id,editorScope:{automaticTurn:'old-consent'}};
    f.queues.enqueue(owner,chat.id,request);
    f.finish('succeeded');
    await entered.promise;
    f.store.remove('full-access-grant',old.id);
    f.store.put('full-access-grant',{...old,id:'full_replacement'});
    gate.resolve();
    await f.tick();
    f.queues.enqueue(owner,chat.id,request);
    await f.tick();
    assert.deepEqual(f.started,['queued']);
    assert.equal(f.received[0].fullAccessGrantId,undefined);
    assert.deepEqual(f.received[0].permissions,{write:false,commands:false,deploy:false});
    assert.deepEqual(f.received[0].editorScope,{});
    assert.deepEqual(f.queues.read(owner,chat.id).items,[]);
});
