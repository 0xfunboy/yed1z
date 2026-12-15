import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { checkpointDraft, compileContext } from '../src/context.ts';
import type { ChatMessage, ContextCheckpoint, Conversation, ModelRoute, Project, Run } from '../src/contracts.ts';
import type { Completion } from '../src/orchestrator.ts';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { now } from '../src/util.ts';
import { reviewEvidence } from '../src/release-candidates.ts';
import { CHAT_ANSWER_STYLE } from '../src/orchestration/policy.ts';
import { prepareWorkspaceText } from '../src/orchestration/text-workspace-tools.ts';
import { prepareClaudePrompt } from '../src/adapters/claude-prompt.ts';

const answer = (text: string): InferenceResult => ({ text, toolCalls: [], finishReason: 'stop', usage: { inputTokens: 20, outputTokens: 10 }, metrics: { totalMs: 1, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } }, quota: { state: 'unknown', source: 'unknown', observedAt: now() } });
async function fixture(t: test.TestContext, options: { complete?: Completion; verificationScript?: string } = {}) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-orchestration-audit-')), workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    const config: Config = { ...defaultConfig(), port: 0, telemetryIntervalMs: 300_000,
        nodes: [{ id: 'node', label: 'Fixture', kind: 'server', capabilities: ['inference', 'execution'] }],
        resourceGroups: [{ id: 'test-gpu', label: 'Fixture GPU', nodeIds: ['node'], capacity: 1 }],
        providers: [{ id: 'provider', label: 'Fixture', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', enabled: true, nodeIds: ['node'], resourceGroupIds: ['test-gpu'], models: [{ model: 'coding', label: 'Coding', capabilities: ['chat', 'tools'], contextWindow: 16384 }] }],
        targets: [{ id: 'target', kind: 'local', nodeId: 'node', workspaceRoot: workspace, commands: [{ id: 'verify', label: 'Verify', verification: true, argv: [process.execPath, '-e', options.verificationScript ?? 'console.log("verified")'] }] }]
    };
    const calls: InferenceRequest[] = [];
    const app = new Application({ directory: path.join(root, 'state'), config, complete: async request => {
        calls.push(request);
        if (options.complete) return options.complete(request);
        const text = request.messages.map(message => message.content).join('\n');
        return answer(text.includes('Return JSON only: {"tasks"') ? '{"tasks":[{"id":"inspect","title":"Inspect","role":"researcher","instruction":"Inspect the configured workspace","dependsOn":[]}]}' : text.includes('Return JSON only {"approved"') ? '{"approved":true,"issues":[],"summary":"Verified fixture","methodCandidate":null}' : 'Inspection complete.');
    } });
    t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
    const owner = app.store.createUser('Operator', 'operator').user, colleague = app.store.createUser('Colleague', 'operator').user;
    app.catalog.seed(owner);
    for (const account of app.catalog.accounts(owner)) app.store.put('account', { ...account, status: 'ready' });
    const route = app.catalog.models(owner)[0] as ModelRoute;
    const project: Project = { id: 'project', ownerId: owner.id, memberIds: [colleague.id], name: 'RC fixture', description: '', routes: { primary: route.id, coder: route.id, reviewer: route.id }, targetId: 'target', workspace: '.', verifyRecipeIds: ['verify'], createdAt: now(), updatedAt: now() };
    app.store.put('project', project);
    const conversation: Conversation = { id: 'conversation', ownerId: owner.id, projectId: project.id, title: 'RC', messages: [], createdAt: now(), updatedAt: now() };
    app.store.put('conversation', conversation);
    return { app, owner, colleague, project, conversation, route, calls, workspace };
}

test('chat style belongs to the accounted system prompt across transports, never the literal answer', async t => {
    const literal = '---\n**`deploy/`** — 🧪';
    const f = await fixture(t, { complete: async () => answer(literal) });
    const goal = 'Repeat these characters exactly:\n' + literal;
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, {text:goal, mode:'chat'});
    await f.app.orchestrator.idle(run.id);
    const completed = f.app.store.require<Run>('run', run.id);
    assert.equal(completed.status, 'succeeded', completed.error);
    assert.equal(f.app.store.require<Conversation>('conversation', f.conversation.id).messages.at(-1)?.text, literal);
    assert.equal(f.calls.length, 1);
    const {messages, tools} = f.calls[0];
    assert.equal(messages.at(-1)?.content, goal);
    const manifest = f.app.store.contextManifests(f.owner, run.id, {includeMessages:true})[0];
    assert.equal(manifest.assembledMessages![0].content, messages[0].content);
    assert.equal(messages[0].role, 'system');
    assert.ok(messages[0].content.includes(CHAT_ANSWER_STYLE));
    for (const kind of ['codex', 'claude-cli', 'antigravity'] as const) {
        const prepared = prepareWorkspaceText({connection:{id:kind, label:kind, kind}, messages, tools}, {kind:'answer'}, true);
        const system = kind === 'claude-cli'
            ? prepareClaudePrompt(prepared.messages, prepared.outputSchema, true).system
            : prepared.native!.systemInstructions!;
        assert.equal(system.split(CHAT_ANSWER_STYLE).length, 2, kind);
    }
});

test('live reasoning checkpoints survive refresh, replace partial summaries and never publish private fields', async t => {
    const preview = {source:'codex' as const, text:'Reviewing the example.', truncated:false};
    const final = {...preview,text:'Reviewed the example.'};
    const f = await fixture(t, {complete:async request => {
        request.onReasoning?.('PRIVATE_REASONING');
        request.onReasoningActivity?.();
        request.onReasoningSummary?.(preview);
        request.onReasoningSummary?.(preview);
        request.onText('<thi');
        request.onText('nk>PRIVATE_THOUGHT</think>Answer');
        return {...answer('<think>PRIVATE_THOUGHT</think>Answer'), reasoningSummary:final};
    }});
    const snapshots: string[] = [];
    f.app.store.events.on('event', event => {
        if (event.type !== 'task.summary_updated') return;
        const live = f.app.store.require<Run>('run', event.runId).tasks.find(task => task.id === event.taskId)!;
        assert(live.reasoningStartedAt);
        assert.deepEqual(event.data,{});
        snapshots.push(live.reasoningSummary!.text);
    });
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, {text:'Explain the example', mode:'chat'});
    await f.app.orchestrator.idle(run.id);
    const completed = f.app.store.require<Run>('run',run.id);
    assert.equal(completed.status,'succeeded',completed.error);
    assert.deepEqual(snapshots,[preview.text,final.text]);
    const message = f.app.store.require<Conversation>('conversation',f.conversation.id).messages.at(-1)!;
    const events = f.app.store.replay(f.owner.id);
    assert.equal(events.filter(event => event.type === 'task.reasoning_started').length,1);
    assert.equal(message.text,'Answer');
    assert.deepEqual(message.reasoningSummary,final);
    assert(message.reasoningStartedAt && message.reasoningStartedAt === completed.tasks[0].reasoningStartedAt);
    assert.doesNotMatch(JSON.stringify({message,completed,events}),/PRIVATE_REASONING|PRIVATE_THOUGHT/);
});

test('mixed full turns and extracted intent keep corrections after the superseded instruction', () => {
    const project: Project = { id: 'p', name: 'P', description: '', ownerId: 'o', memberIds: [], routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
    const history: ChatMessage[] = [
        { id: 'old', role: 'user', text: 'Deploy Milano', createdAt: '2026-01-01' },
        { id: 'old-answer', role: 'assistant', text: 'ok', createdAt: '2026-01-01' },
        { id: 'correction', role: 'user', text: 'Correction: deploy Torino. Milano is superseded.', createdAt: '2026-01-02' },
        { id: 'large', role: 'assistant', text: 'x'.repeat(6000), createdAt: '2026-01-02' },
        { id: 'last', role: 'user', text: 'Next', createdAt: '2026-01-03' },
        { id: 'last-answer', role: 'assistant', text: 'OK', createdAt: '2026-01-03' }
    ];
    const checkpoint: ContextCheckpoint = { ...checkpointDraft(history), id: 'cp', ownerId: 'o', projectId: 'p', conversationId: 'c', revision: 1, createdAt: now() };
    const result = compileContext({ project, goal: 'Continue', history, checkpoint, instructions: 'System', memories: [], retrieved: [], contextWindow: 256, maxOutputTokens: 128 });
    assert.equal(result.report.sources.find(source => source.id === 'old')?.representation, 'full');
    assert.equal(result.report.sources.find(source => source.id === 'correction')?.representation, 'checkpoint');
    const prompt = result.messages.map(message => message.content).join('\n');
    assert(prompt.indexOf('Deploy Milano') < prompt.indexOf('Correction: deploy Torino.'));
    assert(prompt.indexOf('Correction: deploy Torino.') < prompt.indexOf('\nNext'));
    assert.equal(result.messages.at(-1)?.content, 'Continue');
});

test('withdrawing a shared memory during a GPU wait blocks dispatch of the stale prompt', async t => {
    const f = await fixture(t);
    const memory = f.app.knowledge.addMemory(f.colleague, f.project.id, { title: 'Scoped intent', content: 'SECRET_RC4_CONSTRAINT cobalt deployment', kind: 'decision', scope: 'project' });
    f.app.knowledge.updateMemory(f.colleague, memory.id, { status: 'approved' });
    const release = await f.app.scheduler.acquire(['test-gpu'], new AbortController().signal);
    const queued = new Promise<void>(resolve => {
        const listener = (event: { type: string }) => { if (event.type === 'route.queued') { f.app.store.events.off('event', listener); resolve(); } };
        f.app.store.events.on('event', listener);
    });
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Explain cobalt deployment constraints', mode: 'chat' });
    await queued;
    f.app.knowledge.updateMemory(f.colleague, memory.id, { status: 'retired' });
    release();
    await f.app.orchestrator.idle(run.id);
    const final = f.app.store.require<Run>('run', run.id);
    assert.equal(final.status, 'failed');
    assert.match(final.error ?? '', /fonte.*ritirata|fonte.*cambiata/i);
    assert.equal(f.calls.length, 0);
    assert.equal(f.app.store.contextManifests(f.owner, run.id, { includeMessages: true }).length, 0);
    assert.equal(f.app.scheduler.snapshot()['test-gpu'], 0);
});

test('verification cannot certify source files it changed after review in a shared workspace', async t => {
    const f = await fixture(t, { verificationScript: 'require("node:fs").writeFileSync("module.ts", "export const value = 2;\\n");console.log("test passed")' });
    await writeFile(path.join(f.workspace, 'module.ts'), 'export const value = 1;\n');
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Esegui una revisione del modulo', mode: 'mission', maxIterations: 1 });
    await f.app.orchestrator.idle(run.id);
    const final = f.app.store.require<Run>('run', run.id);
    assert.equal(final.status, 'failed');
    assert.equal(final.verificationPassed, false);
    assert.equal(final.verification, undefined);
    assert.match(final.error ?? '', /modificato i sorgenti/);
    assert.match(await readFile(path.join(f.workspace, 'module.ts'), 'utf8'), /value = 2/);
    assert.equal(f.calls.length, 3, 'No automatic replay after the verification-side mutation');
});

test('verification may produce generated build artifacts without invalidating reviewed sources', async t => {
    const f = await fixture(t, { verificationScript: 'const f=require("node:fs");f.mkdirSync("dist",{recursive:true});f.writeFileSync("dist/app.js","compiled");console.log("test passed")' });
    await writeFile(path.join(f.workspace, 'module.ts'), 'export const value = 1;\n');
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Esegui una revisione del modulo', mode: 'mission', maxIterations: 1 });
    await f.app.orchestrator.idle(run.id);
    const final = f.app.store.require<Run>('run', run.id);
    assert.equal(final.status, 'succeeded', final.error);
    assert.equal(final.verificationPassed, true);
    assert.equal(await readFile(path.join(f.workspace, 'dist/app.js'), 'utf8'), 'compiled');
    assert(final.verification?.artifactDigest);
    assert.ok(f.calls.every(call => !call.messages.some(message => message.content.includes(CHAT_ANSWER_STYLE))));
});

test('a verbose source read is excerpted with evidence provenance before the next coding call', async t => {
    let researcherCalls = 0;
    const f = await fixture(t, { complete: async request => {
        const system = request.messages.find(message => message.role === 'system')!.content;
        if (system.includes('Your role: primary.')) return answer('{"tasks":[{"id":"inspect","title":"Inspect logs","role":"researcher","instruction":"Inspect large.log; preserve RC4_ONLY intent","dependsOn":[]}]}');
        if (system.includes('Your role: reviewer.')) return answer('{"approved":true,"issues":[],"summary":"Inspection verified","methodCandidate":null}');
        researcherCalls++;
        if (researcherCalls === 1) return { ...answer(''), reasoningSummary: { source: 'openai-responses', text: 'Reading the log.', truncated: false }, finishReason: 'tool_calls', toolCalls: [{ id: 'read-large', name: 'read_file', arguments: JSON.stringify({ path: 'large.log' }) }] };
        const tool = request.messages.find(message => message.role === 'tool')!;
        assert.equal(tool.toolCallId, 'read-large');
        const observation = JSON.parse(tool.content);
        assert.equal(observation.ok, true);
        assert.match(observation.evidenceId, /^ev_/);
        assert(observation.contextExcerpt.originalCharacters > 80000);
        assert.match(observation.output, /CONTEXT EXCERPT/);
        assert.match(observation.output, /BEGIN_MARKER/);
        assert.match(observation.output, /END_MARKER/);
        assert(request.messages.some(message => message.content.includes('RC4_ONLY')));
        const { requestTokens } = await import('../src/tool-context.ts');
        assert(requestTokens(request.messages, request.tools) + request.model.maxOutputTokens! <= request.model.contextWindow! * 0.85);
        const call = request.messages.find(message => message.toolCalls?.some(call => call.id === 'read-large'));
        assert.equal(call?.toolCalls?.[0].arguments, JSON.stringify({ path: 'large.log' }));
        return answer('Inspected the explicitly bounded log excerpts; middle lines were not included.');
    } });
    await writeFile(path.join(f.workspace, 'large.log'), 'BEGIN_MARKER\n' + 'sample line content '.repeat(4500) + '\nEND_MARKER\n');
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Esegui una diagnosi del log per RC4_ONLY', mode: 'mission', maxIterations: 1 });
    await f.app.orchestrator.idle(run.id);
    const final = f.app.store.require<Run>('run', run.id);
    assert.equal(final.status, 'succeeded', final.error);
    assert.equal(researcherCalls, 2);
    assert.equal(final.tasks.find(task => task.role === 'researcher')?.reasoningSummary?.text, 'Reading the log.');
    const compacted = f.app.store.replay(f.owner.id).filter(event => event.runId === run.id && event.type === 'context.tools_compacted');
    assert.equal(compacted.length, 1);
    assert.equal((compacted[0].data?.reductions as Array<{toolCallId:string}>)[0].toolCallId, 'read-large');
    const evidence = f.app.store.listEvidence(f.owner, {runId:run.id}).items.find(item => item.title === 'read_file')!;
    assert.equal(evidence.details?.storedOutputTruncated, true);
    assert.match(String(evidence.details?.outputSha256), /^[a-f0-9]{64}$/);
    assert(final.tasks.filter(task=>task.role==='researcher')[0].context!.reservedToolTokens! > 0);
});

test('tool compaction preserves failures, metadata, all protocol pairs and refuses impossible authority budgets', async () => {
    const { packToolContext, requestTokens, toolSchemaTokens } = await import('../src/tool-context.ts');
    const tools = [{ name: 'inspect', description: 'Read only', parameters: { type: 'object', properties: {} } }];
    const metadata = { kind: 'openai-responses' as const, model: 'm', profileId: 'p', accountId: 'a', endpoint: 'url', items: [{ type: 'reasoning', id: 'reasoning-item' }] };
    const messages: import('../src/adapters/types.ts').Message[] = [
        { role: 'system', content: 'Permission authority stays intact.' },
        { role: 'user', content: 'Keep current RC intent intact.' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'tool-1', name: 'inspect', arguments: '{"path":"file"}' }], providerMetadata: metadata },
        { role: 'tool', toolCallId: 'tool-1', content: JSON.stringify({ ok: false, output: 'FAILED_BEGIN ' + 'x'.repeat(50000) + ' FAILED_END', evidenceId: 'ev-proof' }) }
    ];
    const original = structuredClone(messages);
    const packed = packToolContext(messages, tools, 8192, 2048);
    assert.deepEqual(messages, original, 'Packing cannot mutate the durable original observations');
    assert.equal(packed.messages.length, original.length);
    assert.deepEqual(packed.messages[0], original[0]);
    assert.deepEqual(packed.messages[1], original[1]);
    assert.deepEqual(packed.messages[2], original[2]);
    assert.equal(JSON.parse(packed.messages[3].content).ok, false);
    assert(requestTokens(packed.messages, tools) + 2048 <= Math.floor(8192 * 0.85));
    assert.equal(packed.reductions[0].evidenceId, 'ev-proof');
    assert(toolSchemaTokens(tools) > 0);
    assert.throws(() => packToolContext([{role:'system',content:'Authority '.repeat(5000)}, ...messages.slice(1)], tools, 1024, 300), {code:'CONTEXT'});
});

test('a source withdrawal while write approval is pending cannot authorize the stale edit', async t => {
    const f = await fixture(t, { complete: async request => {
        const system = request.messages.find(message=>message.role==='system')!.content;
        if (system.includes('Your role: primary.')) return answer('{"tasks":[{"id":"edit","title":"Edit module","role":"coder","instruction":"Use the approved cobalt brief to create result.ts","dependsOn":[]}]}');
        return {...answer(''),finishReason:'tool_calls',toolCalls:[{id:'pending-write',name:'write_file',arguments:JSON.stringify({path:'result.ts',content:'export const value = 1;\n'})}]};
    } });
    const memory = f.app.knowledge.addMemory(f.colleague, f.project.id, {title:'Cobalt brief',content:'Use this exact approved scope.',kind:'brief',scope:'project'});
    f.app.knowledge.updateMemory(f.colleague,memory.id,{status:'approved'});
    const pending = new Promise<string>(resolve=>{
        const listener=(event:{type:string;data?:Record<string,unknown>})=>{if(event.type==='approval.created'){f.app.store.events.off('event',listener);resolve(String(event.data?.approvalId));}};
        f.app.store.events.on('event',listener);
    });
    const run=f.app.orchestrator.start(f.owner,f.conversation.id,{text:'Crea result.ts seguendo il brief cobalt',mode:'mission',maxIterations:1});
    const approvalId=await pending;
    f.app.knowledge.updateMemory(f.colleague,memory.id,{status:'retired'});
    f.app.orchestrator.decide(f.owner,approvalId,true);
    await f.app.orchestrator.idle(run.id);
    const final=f.app.store.require<Run>('run',run.id);
    assert.equal(final.status,'interrupted');
    assert.equal(final.verificationPassed,false);
    await assert.rejects(readFile(path.join(f.workspace,'result.ts')),{code:'ENOENT'});
    assert.equal(f.calls.length,2);
});

test('an operator downgraded while a coder is answering cannot perform the returned write', async t => {
    let f: Awaited<ReturnType<typeof fixture>>;
    let coderCalls = 0;
    f = await fixture(t, { complete: async request => {
        const system = request.messages.find(message => message.role === 'system')!.content;
        if (system.includes('Your role: primary.')) return answer('{"tasks":[{"id":"edit","title":"Edit","role":"coder","instruction":"Write candidate.txt","dependsOn":[]}]}');
        if (system.includes('Your role: reviewer.')) return answer('{"approved":true,"issues":[],"summary":"Reviewed"}');
        if (++coderCalls === 1) {
            f.app.store.put('user', { ...f.owner, role: 'member' });
            return { ...answer(''), toolCalls: [{ id: 'revoked-write', name: 'write_file', arguments: JSON.stringify({ path: 'candidate.txt', content: 'must not be written' }) }] };
        }
        return answer('Done');
    } });
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Modifica il workspace', mode: 'mission', permissions: { write: true }, maxIterations: 1 });
    await f.app.orchestrator.idle(run.id);
    await assert.rejects(readFile(path.join(f.workspace, 'candidate.txt')), { code: 'ENOENT' });
    assert.equal(f.app.store.require<Run>('run', run.id).verificationPassed, false);
});

test('revoking project membership after review prevents the controller verification from executing', async t => {
    let f: Awaited<ReturnType<typeof fixture>>;
    f = await fixture(t, { verificationScript: 'require("node:fs").writeFileSync("verification-ran.txt","executed")', complete: async request => {
        const system = request.messages.find(message => message.role === 'system')!.content;
        if (system.includes('Your role: primary.')) return answer('{"tasks":[{"id":"inspect","title":"Inspect","role":"researcher","instruction":"Inspect","dependsOn":[]}]}');
        if (system.includes('Your role: reviewer.')) {
            f.app.store.put('project', { ...f.project, ownerId: f.colleague.id, memberIds: [] });
            return answer('{"approved":true,"issues":[],"summary":"Reviewed"}');
        }
        return answer('Inspected');
    } });
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Esegui la revisione', mode: 'mission', maxIterations: 1 });
    await f.app.orchestrator.idle(run.id);
    await assert.rejects(readFile(path.join(f.workspace, 'verification-ran.txt')), { code: 'ENOENT' });
    assert.equal(f.app.store.require<Run>('run', run.id).verificationPassed, false);
});


test('a resumed critical reviewer cannot reuse source reads from a different attempt', async t => {
    const f = await fixture(t);
    const run = { id: 'run-proof', ownerId: f.owner.id, projectId: f.project.id, conversationId: f.conversation.id,
        mode: 'mission', checkpoint: { iteration: 0, reviewTaskId: 'review' }, tasks: [] } as unknown as Run;
    const review = f.app.orchestrator.task(run, 'Review', 'reviewer', 'Review critical.ts', f.route.id, []);
    review.id = 'review'; review.status = 'succeeded';
    review.attempts = [
        { id: 'old-attempt', number: 1, requestedRouteId: f.route.id, status: 'interrupted', startedAt: now() },
        { id: 'new-attempt', number: 2, requestedRouteId: f.route.id, status: 'succeeded', startedAt: now() }
    ];
    run.tasks = [review];
    const evidence = { id: 'prior-read', runId: run.id, projectId: run.projectId, taskId: review.id,
        kind: 'tool', title: 'read_file', ok: true, output: '1: critical code', createdAt: now(),
        details: { attemptId: 'old-attempt', sourceRead: { path: 'critical.ts', sha256: 'a'.repeat(64), first: 1, last: 1, lines: 1, delivered: true } } };
    f.app.store.put('evidence', evidence); review.evidenceIds.push(evidence.id);
    assert.throws(() => reviewEvidence(f.app.store, run, new Map([['critical.ts', 'a'.repeat(64)]])), { code: 'REVIEW_SOURCE_REQUIRED' });
    f.app.store.put('evidence', { ...evidence, id: 'current-read', details: { ...evidence.details, attemptId: 'new-attempt' } });
    review.evidenceIds.push('current-read');
    assert.deepEqual(reviewEvidence(f.app.store, run, new Map([['critical.ts', 'a'.repeat(64)]])), ['current-read']);
});

test('source drift during a positive review cannot be certified by later passing verification', async t => {
    let f: Awaited<ReturnType<typeof fixture>>;
    f = await fixture(t, { complete: async request => {
        const system = request.messages.find(message => message.role === 'system')!.content;
        if (system.includes('Your role: primary.')) return answer('{"tasks":[{"id":"inspect","title":"Inspect","role":"researcher","instruction":"Inspect the module","dependsOn":[]}]}');
        if (system.includes('Your role: reviewer.')) {
            // A manual editor is outside the coordinator's workspace lease.
            await writeFile(path.join(f.workspace, 'module.ts'), 'export const value = 2;\n');
            return answer('{"approved":true,"issues":[],"summary":"Reviewed the previous file"}');
        }
        return answer('Inspected');
    } });
    await writeFile(path.join(f.workspace, 'module.ts'), 'export const value = 1;\n');
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, { text: 'Esegui una revisione del modulo', mode: 'mission', maxIterations: 1 });
    await f.app.orchestrator.idle(run.id);
    const final = f.app.store.require<Run>('run', run.id);
    assert.equal(final.verificationPassed, false);
    assert.equal(final.verification, undefined);
    assert.match(final.error ?? '', /cambiat.*revisione|revisione.*cambiat/i);
    assert.equal(f.app.store.listEvidence(f.owner, { runId: run.id }).items.some(evidence => evidence.kind === 'test'), false);
});

test('an interrupted provider keeps public progress with its reply and excludes internal text', async t => {
    const progress = {source:'codex' as const,text:'Checking files.',truncated:false};
    const f = await fixture(t, {complete:async request => {
        request.onReasoning?.('PRIVATE_REASONING');
        request.onReasoningSummary?.(progress);
        throw new Error('test interruption');
    }});
    const run = f.app.orchestrator.start(f.owner, f.conversation.id, {text:'Explain the example',mode:'chat'});
    await f.app.orchestrator.idle(run.id);
    const message = f.app.store.require<Conversation>('conversation',f.conversation.id).messages.at(-1)!;
    assert.equal(message.status,'error');
    assert.deepEqual(message.reasoningSummary,progress);
    assert.doesNotMatch(JSON.stringify(message),/PRIVATE_REASONING/);
});

test('chat follow-up tool rounds allow shared route contention and respect explicit queue limits',async t=>{
    const {RouteRouter}=await import('../src/routing.ts');
    let calls=0;
    const f=await fixture(t,{complete:async ()=>{
        const n=++calls%6;
        return n===0 ? answer('Verificato.') : {...answer(''),finishReason:'tool_calls',toolCalls:[
            {id:'row-'+n,name:'read_file',arguments:JSON.stringify({path:'sample.txt',startLine:n,endLine:n})}]};
    }});
    await writeFile(path.join(f.workspace,'sample.txt'),'A\nB\nC\nD\nE');
    const requests=t.mock.method(RouteRouter.prototype,'reserve');
    const lookups=t.mock.method(f.app.store,'evidenceForRun');
    for (const wait of [undefined,0,5000]) {
        const run=f.app.orchestrator.start(f.owner,f.conversation.id,{mode:'chat',text:'Leggi il contenuto del file sample.txt nella cartella di lavoro e riassumi i dati',
            routeId:f.route.id,routing:{strategy:'pinned',maxWaitMs:wait}});
        await f.app.orchestrator.idle(run.id);
        const done=f.app.store.require<Run>('run',run.id);
        assert.equal(done.status,'succeeded',done.error);
        assert.equal(done.tasks[0].actions?.length,5);
        assert.deepEqual(requests.mock.calls.map(c=>c.arguments[0].maxWaitMs),[wait??8000,...Array(5).fill(wait??120000)]);
        // No repeated scan of every old web receipt for each file.
        assert(lookups.mock.calls.filter(c=>c.arguments[1]==='web').length<=4);
        requests.mock.resetCalls();
        lookups.mock.resetCalls();
    }
});
