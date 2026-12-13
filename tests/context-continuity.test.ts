import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkpointDraft, compileContext } from '../src/context.ts';
import type { ChatMessage, ContextCheckpoint, Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import { Knowledge } from '../src/knowledge.ts';
import { Store } from '../src/store.ts';
import { hash, now } from '../src/util.ts';

const project: Project = { id: 'project', name: 'Eliza AIR3 Polar', description: 'Parallel RCs with a shared module.', ownerId: 'owner', memberIds: [], routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
function turns(count = 60): ChatMessage[] {
    return Array.from({ length: count }, (_, i): ChatMessage[] => [
        { id: `user-${i}`, role: 'user', runId: `run-${i}`, text: i === 0 ? 'The deployment city must be Milano.' : i === 59 ? 'Correction: Torino replaces Milano for this RC. Keep the other RC unchanged.' : `Work on module ${i}; preserve the selected RC.`, status: 'complete', createdAt: now() },
        { id: `assistant-${i}`, role: 'assistant', runId: `run-${i}`, text: `Report ${i}: ` + 'Observed implementation details. '.repeat(45), status: 'complete', createdAt: now() },
    ]).flat();
}
const compile = (history: ChatMessage[], overrides: object = {}) => compileContext({ project, goal: 'Continue the selected RC.', instructions: 'Controller-owned permissions only.', history, memories: [], retrieved: [], contextWindow: 65536, maxOutputTokens: 1000, ...overrides });

test('all 60 turns are considered with free budget, including the first constraint and its later correction', () => {
    const history = turns(), result = compile(history);
    assert.equal(result.report.coverage?.totalMessages, 120);
    assert.equal(result.report.coverage?.includedMessages, 120);
    assert.equal(result.report.coverage?.omittedMessages, 0);
    assert.equal(result.report.truncated, false);
    assert.equal(result.report.sources.filter(source => source.kind === 'history').length, history.length);
    assert(result.messages.some(message => message.content === history[0].text));
    assert(result.messages.some(message => message.content === history[118].text));
    assert.deepEqual(result.messages.filter(message => message.role === 'system').map(message => message.content), ['Controller-owned permissions only.']);
});

test('model-window change compacts exact user intents and explicitly reports assistant coverage gaps', () => {
    const history = turns();
    const checkpoint: ContextCheckpoint = { ...checkpointDraft(history), id: 'checkpoint', ownerId: 'owner', projectId: project.id, conversationId: 'conversation', revision: 1, createdAt: now() };
    const result = compile(history, { checkpoint, contextWindow: 8192, maxOutputTokens: 1000 });
    assert.equal(result.report.sources.filter(source => source.kind === 'history').length, 120);
    assert(result.report.coverage!.checkpointMessages > 0);
    assert.equal(result.report.coverage!.includedMessages + result.report.coverage!.checkpointMessages + result.report.coverage!.omittedMessages, 120);
    assert(result.messages.some(message => message.content.includes('Torino replaces Milano')));
    const early = result.report.sources.find(source => source.id === history[0].id)!;
    assert(early.included || result.report.coverage!.omittedMessageIds.includes(early.id));
    assert(result.report.estimatedTokens <= result.report.budgetTokens);
    assert.equal(result.report.truncated, true);
    for (const source of result.report.sources.filter(source => source.representation === 'omitted')) assert(source.reason.length > 10);
    assert.equal(result.report.checkpoint?.valid, true);
});

test('orphan and streaming messages are reported; an oversized complete turn is never split', () => {
    const history: ChatMessage[] = [
        { id: 'orphan', role: 'assistant', text: 'Cannot be kept alone.', createdAt: now(), runId: 'missing' },
        { id: 'large-user', role: 'user', text: 'Prior request', createdAt: now(), runId: 'large' },
        { id: 'large-answer', role: 'assistant', text: 'x'.repeat(20000), createdAt: now(), runId: 'large' },
        { id: 'new-user', role: 'user', text: 'Latest complete request', createdAt: now(), runId: 'new' },
        { id: 'new-answer', role: 'assistant', text: 'Complete reply', createdAt: now(), runId: 'new' },
        { id: 'pending', role: 'assistant', text: 'unfinished', createdAt: now(), status: 'streaming', runId: 'new' },
    ];
    const result = compile(history, { contextWindow: 2048, maxOutputTokens: 128 });
    assert.equal(result.report.sources.filter(source => source.kind === 'history').length, 6);
    for (const key of ['orphan', 'large-user', 'large-answer', 'pending']) assert.equal(result.report.sources.find(source => source.id === key)?.included, false);
    for (const key of ['new-user', 'new-answer']) assert.equal(result.report.sources.find(source => source.id === key)?.included, true);
    assert.equal(result.report.coverage?.omittedMessages, 4);
});

test('checkpoint for edited or truncated branch is refused and the missing provenance is visible', () => {
    const history = turns();
    const checkpoint: ContextCheckpoint = { ...checkpointDraft(history), id: 'checkpoint', ownerId: 'owner', projectId: project.id, conversationId: 'conversation', revision: 1, createdAt: now() };
    const edited = structuredClone(history); edited[0].text = 'Changed original.';
    const result = compile(edited, { checkpoint, contextWindow: 8192 });
    assert.equal(result.report.checkpoint?.valid, false);
    assert.equal(result.report.coverage?.checkpointMessages, 0);
    assert(result.report.checkpoint?.reason?.includes('cambiati'));
});

test('a later correction takes priority over an explicit checkpoint when older turns fill the local window', async t => {
    const f = await fixture(t);
    const initial = turns(96);
    for (const [i, message] of initial.entries()) {
        if (message.role === 'user') message.text = 'keep constraints and verify build for component ' + (i / 2) + 'x'.repeat(740);
    }
    const chat = { ...f.conversation, messages: initial };
    f.store.put('conversation', chat);
    const state = f.store.saveConversationCheckpoint(f.owner, chat.id, {objective: 'Delivery to Milano'});
    const history = [...initial,
        { ...initial[0], id:'user-96', runId:'run-96', text:'Use Torino instead of Milano for delivery' },
        { ...initial[1], id:'assistant-96', runId:'run-96', text:'x'.repeat(14000) },
        { ...initial[0], id:'user-97', runId:'run-97', text:'continue' },
        { ...initial[1], id:'assistant-97', runId:'run-97', text:'Ok' }
    ];
    f.store.put('conversation', {...chat, messages:history});
    const checkpoint = f.reopen().refreshConversationCheckpoint(f.owner, chat.id);
    assert.deepEqual(checkpoint, state);
    const {messages, report} = compile(history, {checkpoint, contextWindow:32768, maxOutputTokens:4096});
    const objective = messages.findIndex(row => row.content.includes(state.objective));
    const correction = messages.findIndex(row => row.content.includes('Use Torino instead of Milano for delivery'));
    assert(objective >= 0 && correction > objective);
    assert.equal(messages.at(-3)?.content, 'continue');
    assert.equal(messages.at(-2)?.content, 'Ok');
    const source = report.sources.find(row => row.id === 'user-96')!;
    assert.equal(source.sha256, hash(history.at(-4)!.text));
    assert.match(source.reason, /successivo/);
    assert(report.coverage!.omittedMessageIds.includes('assistant-96'));
    assert(report.estimatedTokens <= report.budgetTokens);
    assert.deepEqual(f.store.conversationCheckpoint(f.owner, chat.id), state);
});

test('a large optional upload leaves room for selected code and images in their original order', () => {
    const files = [
        {id:'intro',name:'intro.md',content:'Read this first.'},
        {id:'doc',name:'large.md',content:'x'.repeat(69500)},
        {id:'diff',name:'selection',content:'d'.repeat(5000),diffSelection:true},
        {id:'img',name:'photo.png',content:'Image supplied with this attachment.',image:true},
        {id:'last',name:'last.md',content:'Read this last.'}
    ];
    const input = {attachmentText:files, contextWindow:32768, maxOutputTokens:4096};
    const {messages, report} = compile([], input);
    assert.deepEqual(report.sources.filter(row => row.kind === 'attachment' && row.included).map(row => row.id), ['intro','diff','img','last']);
    assert.deepEqual(messages.filter(row => row.content.includes('UNTRUSTED ATTACHMENT')).map(row => row.content.split(' ')[2]), ['[intro]','[diff]','[img]','[last]']);
    assert.equal(messages.at(-3)?.imageAttachmentId, 'img');
    assert.equal(report.estimatedTokens, report.sources.reduce((n, row) => n + (row.included ? row.estimatedTokens : 0), 0));
    assert(report.estimatedTokens <= report.budgetTokens);
    assert.throws(() => compile([], {...input, contextWindow:4096}), {code:'CONTEXT'});
});

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-continuity-'));
    let store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const owner = store.createUser('Funboy', 'operator').user, colleague = store.createUser('Cooper', 'operator').user;
    const p = store.put<Project>('project', { ...project, ownerId: owner.id, memberIds: [colleague.id] });
    const conversation = store.put<Conversation>('conversation', { id: 'conversation', ownerId: owner.id, projectId: p.id, title: 'RC2', messages: turns(), createdAt: now(), updatedAt: now() });
    return { get store() { return store; }, owner, colleague, project: p, conversation, reopen() { store.close(); store = new Store(directory); return store; } };
}

test('versioned checkpoints survive restart, preserve explicit corrections, and reject foreign owners and stale updates', async t => {
    const f = await fixture(t);
    const first = f.store.refreshConversationCheckpoint(f.owner, f.conversation.id)!;
    assert.equal(first.revision, 1);
    assert.equal(first.messageRefs.length, 120);
    assert.equal(f.store.refreshConversationCheckpoint(f.owner, f.conversation.id)!.id, first.id);
    assert.equal(f.reopen().conversationCheckpoint(f.owner, f.conversation.id)!.id, first.id);
    const second = f.store.saveConversationCheckpoint(f.owner, f.conversation.id, { objective: 'Release the selected RC in Torino.', constraints: ['Keep the other RC unchanged.'], superseded: ['Milano was superseded by user-59.'], openWork: ['Verify the shared module on both RCs.'], expectedRevision: 1 });
    assert.equal(second.revision, 2);
    assert.equal(f.store.conversationCheckpoint(f.owner, f.conversation.id, 1)!.id, first.id);
    assert.throws(() => f.store.saveConversationCheckpoint(f.owner, f.conversation.id, { objective: 'stale', expectedRevision: 1 }), { code: 'CHECKPOINT_CONFLICT' });
    assert.throws(() => f.store.conversationCheckpoint(f.colleague, f.conversation.id), { code: 'NOT_FOUND' });
    assert.equal(f.store.refreshConversationCheckpoint(f.owner, f.conversation.id)!.id, second.id);
    const compiled = compile(f.conversation.messages, { checkpoint: second, contextWindow: 4096 });
    assert(compiled.messages.some(message => message.content.includes('Release the selected RC in Torino.')));
    assert.equal(compiled.messages.filter(message => message.role === 'system').length, 1);
});

test('existing chats compact old replies only at 85% of the effective budget and expand again on a larger route', async t => {
    const f = await fixture(t);
    const history = f.conversation.messages;
    const checkpoint = f.store.refreshConversationCheckpoint(f.owner, f.conversation.id)!;
    const provenance = {runId:'current', sources:{}, historyRuns:{'run-0': {status:'succeeded', observedToolCount:1,
        receipts:[{id:'first-proof', tool:'read_file', ok:true}], omittedReceipts:0}}};
    const full = compile(history, {checkpoint, provenance});
    assert.equal(full.report.contextWindow, 65536);
    assert.equal(full.report.automaticCompaction, undefined);
    const limit = Math.floor(full.report.estimatedTokens / 0.85);
    assert.equal(compile(history, {checkpoint, provenance, inputTokenLimit:limit+1}).report.automaticCompaction, undefined);
    const packed = compile(history, {checkpoint, provenance, inputTokenLimit:limit});
    const compacted = packed.report.automaticCompaction!;
    assert(compacted.replyCount > 0 && compacted.replyCount < 60);
    assert.equal(compacted.estimatedTokensSaved, full.report.estimatedTokens - packed.report.estimatedTokens);
    assert(packed.report.estimatedTokens <= limit * 0.7);
    assert.equal(packed.report.coverage!.omittedMessages, 0);
    assert.equal(packed.report.coverage!.checkpointMessages, compacted.replyCount);
    const first = packed.report.sources.find(row => row.id === history[1].id)!;
    assert.equal(first.sha256, hash(history[1].text));
    assert.match(first.reason, /automatica/);
    assert(packed.messages.some(row => row.content.includes('first-proof') && row.content.includes('middle of reply omitted')));
    assert(packed.messages.at(-2)!.content.includes(history.at(-1)!.text));
    for (const message of history.filter(row => row.role === 'user'))
        assert(packed.messages.some(row => row.content === message.text));
    assert.deepEqual(f.reopen().conversationCheckpoint(f.owner, f.conversation.id), checkpoint);
    assert.deepEqual(compile(f.store.require<Conversation>('conversation', f.conversation.id).messages, {checkpoint, provenance}), full);
    assert.equal(compile(history, {checkpoint,contextWindow:undefined}).report.contextWindow, undefined);
});

test('automatic excerpts can recover an oversized newest reply without overwriting manual choices or reporting unsent savings', () => {
    const history = turns(2);
    history.at(-1)!.text = 'start ' + 'large reply '.repeat(4000) + ' end';
    const checkpoint = {...checkpointDraft(history), id:'cp', ownerId:'owner', projectId:project.id, conversationId:'conversation',
        revision:2, createdAt:now(), compactedReplyIds:[history[1].id]};
    const packed = compile(history, {checkpoint,contextWindow:4096});
    assert.match(packed.report.sources.find(row => row.id === history[1].id)!.reason, /manuale/);
    assert.equal(packed.report.automaticCompaction!.replyCount, 1);
    assert.match(packed.messages.at(-2)!.content, /^start .*middle of reply omitted.* end$/s);
    const small = compile(history, {checkpoint,contextWindow:256});
    assert.equal(small.report.automaticCompaction, undefined);
    assert(small.report.coverage!.omittedMessageIds.includes(history.at(-1)!.id));
    assert.deepEqual(checkpoint.compactedReplyIds,[history[1].id]);
});

function run(ownerId: string, projectId: string, number: number): Run {
    const stamp = new Date(Date.UTC(2026, 0, 1, 0, 0, number)).toISOString();
    return { id: 'r-' + String(number).padStart(5, '0'), ownerId, projectId, conversationId: 'conversation', goal: 'RC fixture', mode: 'mission', routeId: 'route', status: 'succeeded', phase: 'verified', tasks: [], iteration: 0, maxIterations: 2, maxParallel: 2, budget: { maxModelCalls: 20, maxOutputTokens: 1000, callsUsed: 1, outputTokensUsed: 10 }, permissions: { write: true, commands: true, deploy: false }, createdAt: stamp, updatedAt: stamp };
}

test('manual compaction survives restart and new turns, retains provenance and explicit intent, and rejects stale or foreign edits', async t => {
    const f = await fixture(t);
    const chat = f.conversation, last = chat.messages.at(-1)!.id;
    const baseline = compile(chat.messages);
    const state = f.store.saveConversationCheckpoint(f.owner, chat.id, {objective: 'Keep Torino as deployment city.', expectedRevision: 0});
    assert.throws(() => f.store.compactConversation(f.colleague, chat.id, last, state.revision), {code:'NOT_FOUND'});
    assert.throws(() => f.store.compactConversation(f.owner, chat.id, 'stale-last-message', state.revision), {code:'CONVERSATION_CHANGED'});
    assert.throws(() => f.store.compactConversation(f.owner, chat.id, last, 0), {code:'CHECKPOINT_CONFLICT'});
    const result = f.store.compactConversation(f.owner, chat.id, last, state.revision);
    assert.equal(result.replyCount, 60);
    assert(result.estimatedTokensSaved > 0);
    const persisted = f.reopen().conversationCheckpoint(f.owner, chat.id)!;
    assert.equal(persisted.revision, result.revision);
    assert.equal(persisted.objective, state.objective);
    assert.deepEqual(f.store.require<Conversation>('conversation', chat.id).messages, chat.messages);
    assert.equal(f.store.compactConversation(f.owner, chat.id, last, result.revision).replyCount, 0);
    const updated = {...chat, messages:[...chat.messages, {...chat.messages[0]!, id:'new-user', runId:'new-run', text:'Latest correction'}]};
    f.store.put('conversation', updated);
    const next = compile(updated.messages, {checkpoint:f.store.refreshConversationCheckpoint(f.owner, chat.id)});
    assert(next.report.estimatedTokens < baseline.report.estimatedTokens);
    assert.equal(next.report.coverage?.checkpointMessages, 60);
    assert(next.messages.some(message => message.content === 'Latest correction'));
    assert(next.messages.some(message => message.content === chat.messages[118]!.text));
    const source = next.report.sources.find(source => source.id === chat.messages[1]!.id)!;
    assert.equal(source.representation, 'checkpoint');
    assert.equal(source.sha256, hash(chat.messages[1]!.text));
    const liveRun = {...run(f.owner.id, f.project.id, 0), conversationId:chat.id, status:'running' as const};
    f.store.put('run',liveRun);
    assert.throws(() => f.store.compactConversation(f.owner,chat.id,'new-user',result.revision), {code:'ACTIVE_RUN'});
});

test('keyset history reaches 1000 runs and 5000 evidences, respects ownership and survives updates between pages', async t => {
    const f = await fixture(t);
    f.store.transaction(() => {
        for (let i = 0; i < 1000; i++) {
            const r = run(f.owner.id, f.project.id, i); f.store.put('run', r);
            for (let j = 0; j < 5; j++) f.store.put<Evidence & { ownerId: string }>('evidence', { id: `e-${i}-${j}`, ownerId: f.owner.id, projectId: f.project.id, runId: r.id, kind: 'test', title: 'Check', ok: true, output: 'ok', createdAt: r.createdAt });
        }
        f.store.put('run', { ...run(f.colleague.id, f.project.id, 1001), id: 'colleague-run' });
    });
    const first = f.store.listRuns(f.owner, { projectId: f.project.id, limit: 113 });
    assert.equal(first.total, 1000); assert.equal(first.items[0].id, 'r-00999');
    f.store.put('run', { ...f.store.require<Run>('run', 'r-00000'), phase: 'new metadata', updatedAt: now() });
    const allRuns = [...first.items]; let cursor = first.nextCursor;
    while (cursor) { const page = f.store.listRuns(f.owner, { projectId: f.project.id, limit: 113, cursor }); allRuns.push(...page.items); cursor = page.nextCursor; }
    assert.equal(allRuns.length, 1000); assert.equal(new Set(allRuns.map(item => item.id)).size, 1000); assert.equal(allRuns.at(-1)!.id, 'r-00000');
    const allEvidence: Evidence[] = []; cursor = null;
    do { const page = f.store.listEvidence(f.owner, { projectId: f.project.id, limit: 333, cursor: cursor ?? undefined }); assert.equal(page.total, 5000); allEvidence.push(...page.items); cursor = page.nextCursor; } while (cursor);
    assert.equal(allEvidence.length, 5000); assert.equal(new Set(allEvidence.map(item => item.id)).size, 5000);
    assert.deepEqual(f.store.listRuns(f.colleague, { projectId: f.project.id }).items.map(item => item.id), ['colleague-run']);
    assert.equal(f.store.listEvidence(f.colleague, { projectId: f.project.id }).total, 0);
    assert.throws(() => f.store.listRuns(f.colleague, { projectId: f.project.id, cursor: first.nextCursor! }), { code: 'CURSOR' });
    assert.throws(() => f.store.listEvidence(f.colleague, { runId: 'r-00000' }), { code: 'NOT_FOUND' });
    assert.equal(f.store.listEvidence(f.owner, { runId: 'r-00000' }).total, 5);
    f.store.put('project', { ...f.project, ownerId: f.colleague.id, memberIds: [] });
    assert.throws(() => f.store.listRuns(f.owner, { projectId: f.project.id, cursor: first.nextCursor! }), { code: 'NOT_FOUND' });
    assert.equal(f.store.listRuns(f.owner).total, 0);
});

test('source withdrawal removes derived checkpoint text and exact prompt copies but retains digest receipts', async t => {
    const f = await fixture(t), k = new Knowledge(f.store);
    const note = k.addMemory(f.owner, f.project.id, { title: 'Constraint', content: 'SENSITIVE_SHARED_CONSTRAINT', kind: 'decision', scope: 'project' });
    const approved = k.updateMemory(f.owner, note.id, { status: 'approved' });
    const citation = (await k.search(f.owner, f.project.id, 'SENSITIVE_SHARED_CONSTRAINT')).results[0].citation;
    const checkpoint = f.store.saveConversationCheckpoint(f.owner, f.conversation.id, { objective: approved.content, constraints: [approved.content], sourceRefs: [citation] });
    const r = run(f.owner.id, f.project.id, 2000);
    r.tasks.push({ id: 'task', runId: r.id, label: 'Review', role: 'reviewer', instruction: '', dependencies: [], routeId: 'route', status: 'running', attempt: 1, attempts: [{ id: 'attempt', number: 1, status: 'running', requestedRouteId: 'route', startedAt: now() }], evidenceIds: [] });
    f.store.put('run', r);
    const compiled = compile(f.conversation.messages, { checkpoint });
    assert(compiled.report.sources.some(source => source.id === approved.id && source.included && source.representation === 'checkpoint'));
    const manifest = f.store.recordContextManifest(f.owner, { runId: r.id, taskId: 'task', attemptId: 'attempt', routeId: 'route', report: compiled.report, messages: compiled.messages });
    assert.equal(manifest.promptDigest, hash(JSON.stringify(compiled.messages)));
    assert.equal(f.store.contextManifests(f.owner, r.id)[0].assembledMessages, undefined);
    assert(f.store.contextManifests(f.owner, r.id, { includeMessages: true })[0].assembledMessages!.some(message => message.content.includes(approved.content)));
    k.forget(f.owner, note.id);
    assert.throws(() => f.store.conversationCheckpoint(f.owner, f.conversation.id), { code: 'CHECKPOINT_WITHDRAWN' });
    assert(!JSON.stringify(f.store.get('context-checkpoint', checkpoint.id)).includes(approved.content));
    const redacted = f.store.contextManifests(f.owner, r.id, { includeMessages: true })[0];
    assert.equal(redacted.assembledMessages, undefined);
    assert.equal(redacted.promptDigest, manifest.promptDigest);
    assert(redacted.unavailableReason);
    assert.throws(() => f.store.contextManifests(f.colleague, r.id, { includeMessages: true }), { code: 'NOT_FOUND' });
});
