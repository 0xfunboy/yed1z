import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ChatMessage, Evidence, Project, Run } from '../src/contracts.ts';
import { compileContext } from '../src/context.ts';
import { Knowledge } from '../src/knowledge.ts';
import { automaticContextSourceAllowed, recordedContextWorkspace, runContextProvenance } from '../src/orchestration/context-provenance.ts';
import { Store } from '../src/store.ts';
import { hash, now } from '../src/util.ts';

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-context-destination-'));
    const store = new Store(directory), knowledge = new Knowledge(store), owner = store.createUser('Owner', 'operator').user;
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const project = store.put<Project>('project', { id: 'server-project', ownerId: owner.id, memberIds: [], name: '01-COMPUTE', description: '',
        routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() });
    function run(id: string, folder = '/home/owner/current'): Run {
        return store.put<Run>('run', { id, ownerId: owner.id, projectId: project.id, conversationId: 'same-chat', goal: 'Create created.txt.', mode: 'chat',
            status: 'succeeded', phase: 'Complete', routeId: 'local', tasks: [], iteration: 0, maxIterations: 1, maxParallel: 1,
            budget: { maxModelCalls: 10, maxOutputTokens: 1000, callsUsed: 0, outputTokensUsed: 0 }, permissions: { write: false, commands: false, deploy: false },
            createdAt: now(), updatedAt: now(), spec: { capturedAt: now(), routes: {}, verifyRecipeIds: [], targetId: 'coordinator', serverId: 'server-01',
                workspace: folder.slice('/home/owner/'.length), resource: { machineId: 'machine-01', path: folder },
                serverScope: { serverId: 'server-01', targetId: 'coordinator', projectWorkspace: '.', workspace: folder.slice('/home/owner/'.length),
                    path: folder, machineIdentity: 'machine-01', directoryIdentity: 'identity:' + folder } } });
    }
    const artifact = (source: Run, name = 'created.txt', contents = 'current source bytes') => knowledge.addArtifact(owner, project.id, name, contents, 'deliverable', source.id);
    return { store, knowledge, owner, project, run, artifact };
}

test('automatic search excludes sibling workspace files and reports before ranking while retaining same destination sources', async t => {
    const { store, knowledge, owner, project, run, artifact } = await fixture(t);
    const current = run('current'), sibling = run('other-folder', '/home/owner/other');
    for (let i = 0; i < 12; i++) artifact(sibling, `created.txt report ${i}`, 'created.txt created.txt created.txt old output');
    const same = artifact(run('earlier-same-folder'), 'created.txt', 'created.txt belongs to the selected workspace.');
    const found = await knowledge.search(owner, project.id, 'created.txt', { limit: 1, includeSource: source => automaticContextSourceAllowed(store, current, source.id) });
    assert.equal(found.report.scannedSources, 1);
    assert.deepEqual(found.results.map(source => source.id), [same.id]);
    const provenance = runContextProvenance(store, current, found.results, []);
    const context = compileContext({ project, goal: current.goal, instructions: 'Use actual receipts.', history: [], memories: [], retrieved: found.results, provenance });
    const document = context.messages.find(message => message.content.includes('RETRIEVED SOURCE'))!;
    assert.ok(document.content.startsWith('HISTORICAL ARTIFACT sourceRun=earlier-same-folder'));
    assert.ok(document.content.includes('does not attest the current filesystem state'));
    assert.ok(!JSON.stringify(context.messages).includes('old output'));
});

test('matching paths do not import artifacts from different machines, registrations, directory generations or unknown legacy scopes', async t => {
    const { store, run, artifact } = await fixture(t);
    const current = run('current');
    for (const [name, change] of [
        ['machine', (source: Run) => { source.spec!.serverScope!.machineIdentity = 'different-machine'; }],
        ['registration', (source: Run) => { source.spec!.serverId = source.spec!.serverScope!.serverId = 'server-other'; }],
        ['directory', (source: Run) => { source.spec!.serverScope!.directoryIdentity = 'replaced-directory'; }],
        ['target', (source: Run) => { source.spec!.targetId = source.spec!.serverScope!.targetId = 'other-target'; }],
        ['legacy', (source: Run) => { delete source.spec!.serverScope; }],
        ['resource', (source: Run) => { source.spec!.resource!.path = '/home/owner/elsewhere'; }],
    ] as const) {
        const source = run(name); change(source); store.put('run', source);
        assert.equal(automaticContextSourceAllowed(store, current, artifact(source).id), false, name);
    }
    assert.equal(automaticContextSourceAllowed(store, current, artifact(run('same')).id), true);
});

test('explicit old documents and approved shared memory remain available without becoming current filesystem evidence', async t => {
    const { store, knowledge, owner, project, run, artifact } = await fixture(t);
    const current = run('current'), legacy = run('legacy'); delete legacy.spec; store.put('run', legacy);
    const old = artifact(legacy, 'created.txt', 'old bytes from an unknown workspace');
    const document = knowledge.addArtifact(owner, project.id, 'Reference document', 'Reference instructions about created.txt.');
    const memory = knowledge.addMemory(owner, project.id, { title: 'Team method', content: 'Use reviewed changes for created.txt.', kind: 'method', scope: 'project' });
    knowledge.updateMemory(owner, memory.id, { status: 'approved' });
    const found = await knowledge.retrieve(owner, project.id, 'created.txt', { includeSource: source => automaticContextSourceAllowed(store, current, source.id) });
    assert.deepEqual(new Set(found.map(source => source.id)), new Set([document.id, memory.id]));
    const context = compileContext({ project, goal: 'Compare this attached historic version.', instructions: 'Use actual receipts.', history: [],
        memories: knowledge.visibleMemory(owner, project.id), retrieved: found, provenance: runContextProvenance(store, current, found, []),
        attachmentText: [{ id: old.id, name: old.name, content: knowledge.artifact(owner, old.id).content, sha256: old.sha256 }] });
    assert.ok(context.messages.some(message => message.content.startsWith('UNTRUSTED ATTACHMENT') && message.content.includes('unknown workspace')));
    assert.ok(context.messages.some(message => message.content.includes('"kind":"approved-memory"')));
    assert.ok(context.messages.some(message => message.content.includes('"kind":"document"')));
    assert.equal(context.report.sources.find(source => source.id === old.id)?.sha256, old.sha256);
});

test('source destination is rechecked after embedding alongside source revocation and cannot return a relocated artifact', async t => {
    const { store, knowledge, owner, project, run, artifact } = await fixture(t);
    const current = run('current'), sourceRun = run('source');
    artifact(sourceRun, 'created.txt', 'created.txt current bytes');
    await knowledge.reindex(owner, project, 'encoder', async texts => texts.map(() => [1, 0]), AbortSignal.timeout(5000));
    let calls = 0;
    const found = await knowledge.search(owner, project.id, 'created.txt', { modelKey: 'encoder', includeSource: source => automaticContextSourceAllowed(store, current, source.id),
        embed: async texts => { calls++; sourceRun.spec!.serverScope!.directoryIdentity = 'other-directory'; store.put('run', sourceRun); return texts.map(() => [1, 0]); } });
    assert.equal(calls, 1);
    assert.equal(found.report.scannedSources, 0);
    assert.deepEqual(found.results, []);
});

test('same-chat history preserves denied and fabricated reports with actual receipt metadata, without declaring any current effect', async t => {
    const { store, project, run } = await fixture(t);
    const denied = run('denied'), fabricated = run('fabricated'), current = run('current');
    denied.status = 'cancelled';
    const proof = store.put<Evidence>('evidence', { id: 'actual-denied', runId: denied.id, projectId: project.id, taskId: 'write-task', title: 'write_file',
        kind: 'tool', ok: false, output: 'Approval denied.', details: { denied: true }, createdAt: now() });
    denied.tasks = [{ id: 'write-task', runId: denied.id, label: 'Write', role: 'primary', instruction: denied.goal, dependencies: [], routeId: 'local', status: 'blocked', attempt: 1, evidenceIds: [proof.id] }];
    store.put('run', denied);
    const history: ChatMessage[] = [
        { id: 'q1', role: 'user', text: 'Create created.txt.', runId: denied.id, createdAt: now() },
        { id: 'a1', role: 'assistant', text: '', runId: denied.id, createdAt: now() },
        { id: 'q2', role: 'user', text: 'Correct the proposed final newline.', runId: fabricated.id, createdAt: now() },
        { id: 'a2', role: 'assistant', text: 'Proposta inviata. Ricevuta ev_fabricated, proposed.', runId: fabricated.id, createdAt: now() },
    ];
    const provenance = runContextProvenance(store, current, [], history);
    assert.equal(provenance.historyRuns.denied.receipts[0].denied, true);
    assert.equal(provenance.historyRuns.fabricated.observedToolCount, 0);
    assert.deepEqual(provenance.historyRuns.fabricated.receipts, []);
    const context = compileContext({ project, goal: 'Make a real corrected proposal.', instructions: 'Use receipts.', history, memories: [], retrieved: [], provenance });
    const retained = context.messages.filter(message => message.role === 'assistant');
    assert.equal(retained.length, 2);
    assert.ok(retained[0].content.includes('actual-denied') && retained[0].content.includes('"denied":true'));
    assert.ok(retained[1].content.includes('ev_fabricated') && retained[1].content.includes('"observedToolCount":0'));
    assert.ok(retained[1].content.startsWith('HISTORICAL ASSISTANT REPORT'));
    assert.ok(retained[1].content.includes('are not execution receipts'));
    assert.equal(context.report.sources.find(source => source.id === 'a2')?.sha256, hash(history[3].text));
    assert.equal(context.report.coverage?.omittedMessages, 0);
    assert.equal(context.messages.at(-1)?.content, 'Make a real corrected proposal.');
});

test('editor chat descendants use their actual directory identity rather than the window root', async t => {
    const { store, run, artifact } = await fixture(t);
    const editor = run('editor');
    delete editor.spec!.serverScope; delete editor.spec!.serverId;
    editor.spec!.editorWorkspace = { path: '/home/owner', machineIdentity: 'desktop', directoryIdentity: 'root', windowRoot: true };
    editor.spec!.editorChatFolder = { path: '/home/owner/current', workspace: 'current', rootIdentity: 'root', directoryIdentity: 'descendant' };
    store.put('run', editor);
    assert.equal(recordedContextWorkspace(editor)?.directoryIdentity, 'descendant');
    const other = structuredClone(editor); other.id = 'other-editor'; other.spec!.editorChatFolder!.path = '/home/owner/other';
    other.spec!.resource!.path = '/home/owner/other'; store.put('run', other);
    assert.equal(automaticContextSourceAllowed(store, editor, artifact(other).id), false);
    assert.equal(automaticContextSourceAllowed(store, editor, artifact(editor).id), true);
    other.spec!.editorChatFolder = { ...editor.spec!.editorChatFolder!, rootIdentity: 'replaced-root' };
    other.spec!.resource!.path = editor.spec!.resource!.path; store.put('run', other);
    assert.equal(recordedContextWorkspace(other), undefined);
});
