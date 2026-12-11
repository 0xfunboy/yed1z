import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.ts';
import type { AgentTask, Artifact, ChatMessage, Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import type { Retrieved } from '../src/knowledge.ts';
import { compileContext } from '../src/context.ts';
import { readReviewEvidence, reviewContext } from '../src/orchestration/review-context.ts';
import { currentReceiptDetails, readTurnEvidence } from '../src/turn-evidence.ts';
import { observedRead } from '../src/orchestration/review-evidence.ts';
import { executeTool, type ExecutionTarget } from '../src/execution/index.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { now } from '../src/util.ts';

const project: Project = { id: 'project', ownerId: 'owner', memberIds: [], name: 'Synthetic review', description: '', routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
function task(runId: string, role: AgentTask['role'], attempt = 1): AgentTask {
    return { id: `${runId}-${role}`, runId, role, label: role, instruction: 'Inspect the current file.', dependencies: [], routeId: 'route', status: 'succeeded', attempt,
        attempts: [{ id: `${runId}-${role}-${attempt}`, number: attempt, status: 'succeeded', requestedRouteId: 'route', startedAt: now() }], evidenceIds: [] };
}
function run(id: string): Run {
    const writer = task(id, 'coder'), reviewer = task(id, 'reviewer');
    reviewer.dependencies = [writer.id];
    return { id, ownerId: 'owner', projectId: project.id, conversationId: 'conversation', goal: 'Correct the trailing newline.', mode: 'mission', status: 'reviewing', phase: 'Review', routeId: 'route',
        tasks: [writer, reviewer], iteration: 0, maxIterations: 1, maxParallel: 1, budget: { maxModelCalls: 10, maxOutputTokens: 1000, callsUsed: 0, outputTokensUsed: 0 },
        permissions: { write: true, commands: false, deploy: false }, createdAt: now(), updatedAt: now() };
}

test('a later file correction has its own byte hashes and review scope while earlier reports remain explicitly historical', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-review-provenance-'));
    const store = new Store(path.join(directory, 'state'));
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const target: ExecutionTarget = { id: 'workspace', nodeId: 'local', kind: 'local', workspaceRoot: directory, commands: [] };
    const request = { target, signal: new AbortController().signal, approve: async () => true };
    const original = 'synthetic marker', corrected = original + '\n';
    const prior = run('prior-run'), current = run('current-run');
    const currentWriter = current.tasks[0], reviewer = current.tasks[1];
    await executeTool({ name: 'write_file', arguments: { path: 'created.txt', content: original } }, request);
    const first = await executeTool({ name: 'read_file', arguments: { path: 'created.txt' } }, request, true);
    const priorRead = store.put<Evidence>('evidence', { id: 'prior-read', runId: prior.id, projectId: project.id, taskId: prior.tasks[0].id,
        kind: 'tool', title: 'read_file', ok: true, output: first.output, createdAt: now(), details: { attemptId: prior.tasks[0].attempts![0].id, ...observedRead('read_file', { path: 'created.txt' }, first) } });
    prior.tasks[0].evidenceIds.push(priorRead.id);
    await executeTool({ name: 'write_file', arguments: { path: 'created.txt', content: corrected, expectedSha256: sha256(original) } }, request);
    const second = await executeTool({ name: 'read_file', arguments: { path: 'created.txt' } }, request, true);
    const correctedRead = store.put<Evidence>('evidence', { id: 'corrected-read', runId: current.id, projectId: project.id, taskId: currentWriter.id,
        kind: 'tool', title: 'read_file', ok: true, output: second.output, createdAt: now(), details: { attemptId: currentWriter.attempts![0].id, ...observedRead('read_file', { path: 'created.txt' }, second) } });
    currentWriter.evidenceIds.push(correctedRead.id, priorRead.id);
    currentWriter.output = `Current read ${correctedRead.id} confirms SHA256 ${sha256(corrected)}.`;
    current.checkpoint = { iteration: 0, reviewWorkspaceDigest: sha256(corrected) };
    store.put<Artifact>('artifact', { id: 'prior-report', projectId: project.id, ownerId: 'owner', name: 'Previous verification report', mime: 'text/plain', bytes: 1, sha256: sha256(original), createdAt: now(), kind: 'evidence', runId: prior.id });
    const retrieved: Retrieved[] = [{ id: 'prior-report', kind: 'attachment', title: 'Previous verification report', text: `Verification said ${sha256(original)}.`, score: 1, method: 'lexical' }];
    const history: ChatMessage[] = [
        { id: 'prior-question', role: 'user', runId: prior.id, text: 'Write the marker.', createdAt: now() },
        { id: 'prior-answer', role: 'assistant', runId: prior.id, text: `Done with hash ${sha256(original)}.`, createdAt: now() },
    ];
    const scope = reviewContext(store, current, reviewer, retrieved)!;
    assert.equal(scope.candidateDigest, sha256(corrected));
    assert.deepEqual(scope.observations.map(item => item.evidenceId), [correctedRead.id]);
    assert.equal((scope.observations[0].read as { sha256: string }).sha256, sha256(corrected));
    assert.equal(scope.sourceRuns['prior-report'], prior.id);
    const context = compileContext({ project, goal: current.goal, instructions: 'Review the current candidate.', memories: [], history, retrieved,
        dependencies: [currentWriter], reviewScope: scope, contextWindow: 16384, maxOutputTokens: 1000 });
    const authoritative = context.messages.find(message => message.content.startsWith('CURRENT REVIEW SCOPE'))!;
    assert.ok(authoritative.content.includes(sha256(corrected)));
    assert.ok(!authoritative.content.includes(sha256(original)));
    const oldArtifact = context.messages.find(message => message.content.includes('RETRIEVED SOURCE'))!;
    assert.ok(oldArtifact.content.startsWith('HISTORICAL ARTIFACT sourceRun=prior-run'));
    assert.ok(oldArtifact.content.includes(sha256(original)));
    const oldAnswer = context.messages.find(message => message.role === 'assistant')!;
    assert.ok(oldAnswer.content.startsWith('HISTORICAL ASSISTANT REPORT [prior-answer] run=prior-run'));
    assert.ok(oldAnswer.content.includes(sha256(original)));
    assert.equal(await readFile(path.join(directory, 'created.txt'), 'utf8'), corrected);
    assert.equal(context.report.coverage?.omittedMessages, 0);
    assert.equal(context.report.sources.find(source => source.id === 'prior-answer')?.sha256, sha256(history[1].text));
});

test('review current observations exclude older task attempts and foreign project evidence', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-review-attempt-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const current = run('current-run'), writer = task(current.id, 'coder', 2), reviewer = current.tasks[1];
    current.tasks[0] = writer;
    const proof = (id: string, projectId: string, attemptId: string) => store.put<Evidence>('evidence', { id, projectId, runId: current.id, taskId: writer.id,
        kind: 'tool', title: 'read_file', ok: true, output: 'Observed synthetic bytes', createdAt: now(), details: { attemptId } });
    writer.evidenceIds.push(proof('old-attempt', project.id, `${current.id}-coder-1`).id,
        proof('foreign-project', 'other-project', writer.attempts![0].id).id,
        proof('current-attempt', project.id, writer.attempts![0].id).id);
    assert.deepEqual(reviewContext(store, current, reviewer, [])!.observations.map(item => item.evidenceId), ['current-attempt']);
    assert.equal(reviewContext(store, current, writer, []), undefined);
});

test('a long review retains candidate identity and newest receipts while reporting older omissions within budget', () => {
    const observations = Array.from({ length: 64 }, (_, index) => ({ evidenceId: `receipt-${index}`, runId: 'current-run',
        observedAt: `observation-${index}`, fileChanges: [{ path: `${'long-path/'.repeat(100)}source-${index}.ts`, sha256: sha256(String(index)) }] }));
    const context = compileContext({ project, goal: 'Review the current candidate.', instructions: 'Use only actual evidence.', memories: [], history: [], retrieved: [],
        contextWindow: 2048, maxOutputTokens: 256, reviewScope: { runId: 'current-run', taskId: 'reviewer', iteration: 2, candidateDigest: sha256('current'),
            observations, omittedObservations: 4, sourceRuns: {} } });
    assert.ok(context.messages.some(message => message.content.startsWith('CURRENT REVIEW SCOPE') && message.content.includes(sha256('current'))));
    assert.equal(context.report.sources.find(source => source.id === 'receipt-63')?.included, true);
    assert.equal(context.report.sources.find(source => source.id === 'receipt-0')?.included, false);
    assert.equal(context.report.sources.filter(source => source.title === 'Ricevuta del run in revisione').length, 64);
    assert.equal(context.report.truncated, true);
    assert.ok(context.report.estimatedTokens <= context.report.budgetTokens);
    assert.equal(context.messages.at(-1)?.content, 'Review the current candidate.');
});

test('review receives canonical command output with separate excerpt hashes and can read only current dependency receipts',async t=>{
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-review-receipt-')),store=new Store(directory);
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const current=run('current'),writer=current.tasks[0],reviewer=current.tasks[1];
    const proof:Evidence={id:'command',projectId:project.id,runId:current.id,taskId:writer.id,kind:'tool',title:'run_command',ok:true,
        output:'actual output\n',createdAt:now(),details:{attemptId:writer.attempts!.at(-1)!.id,execution:[{kind:'process',terminal:{command:'node check.cjs',cwd:'/workspace',output:'actual output\n',exitCode:0,outputTruncated:false}}]}};
    writer.output='The terminal said INVENTED OUTPUT';writer.evidenceIds.push(proof.id);store.put('evidence',proof);store.put('run',current);
    const thread={id:current.conversationId,ownerId:current.ownerId,projectId:project.id,messages:[]} as unknown as Conversation;
    const observed=readReviewEvidence(store,thread,current,reviewer,proof.id);
    assert.equal(observed.output,proof.output);assert.equal(observed.command,'node check.cjs');assert.equal(observed.cwd,'/workspace');assert.equal(observed.exitCode,0);
    assert.equal(observed.partial,false);assert.equal(observed.outputSha256,sha256(proof.output));assert.equal(observed.excerptSha256,sha256(observed.output));
    assert.equal(observed.outputHashScope,'recorded-output');
    assert.deepEqual(reviewContext(store,current,reviewer,[])!.observations[0].recordedResult,currentReceiptDetails(proof));
    const compiled=compileContext({project,goal:'Review current candidate.',instructions:'Use actual receipts.',memories:[],history:[],retrieved:[],dependencies:[writer],reviewScope:reviewContext(store,current,reviewer,[])});
    const actual=compiled.messages.find(m=>m.content.startsWith('CURRENT RUN RECEIPT METADATA'))!.content;
    assert.match(actual,/actual output/);assert.doesNotMatch(actual,/INVENTED/);assert.match(compiled.messages.find(m=>m.content.startsWith('CURRENT REVIEW SCOPE'))!.content,/read_turn_evidence/);
    const before=JSON.stringify(store.get('evidence',proof.id));
    for(const override of [{runId:'other-run'},{projectId:'other-project'},{taskId:'unrelated'},
        {details:{...proof.details,attemptId:'old-attempt'}},{details:{...proof.details,action:{ownerId:'another-owner'}}}]){
        store.put('evidence',{...proof,...override});assert.throws(()=>readReviewEvidence(store,thread,current,reviewer,proof.id),{code:'TURN_EVIDENCE'});
        assert.deepEqual(reviewContext(store,current,reviewer,[])!.observations,[]);
    }
    store.put('evidence',proof);
    assert.throws(()=>readReviewEvidence(store,{...thread,ownerId:'other'},current,reviewer,proof.id),{code:'TURN_EVIDENCE'});
    assert.throws(()=>readReviewEvidence(store,thread,{...current,ownerId:'other'},reviewer,proof.id),{code:'TURN_EVIDENCE'});
    assert.throws(()=>readReviewEvidence(store,thread,current,{...reviewer,attempts:[{...reviewer.attempts![0],id:'foreign-review-attempt'}]},proof.id),{code:'TURN_EVIDENCE'});
    const unrelated=task(current.id,'researcher');unrelated.evidenceIds=[proof.id];current.tasks.push(unrelated);
    writer.evidenceIds=[];store.put('run',current);assert.throws(()=>readReviewEvidence(store,thread,current,reviewer,proof.id),{code:'TURN_EVIDENCE'});
    writer.evidenceIds=[proof.id];store.put('run',current);
    assert.throws(()=>readTurnEvidence(store,thread,current,proof.id),{code:'TURN_EVIDENCE'},'The historical reader must not gain access to this run');
    assert.equal(JSON.stringify(store.get('evidence',proof.id)),before,'Reads do not mutate the canonical receipt');
});

test('bounded receipt output preserves stored hash, redaction and truncation without pretending to have the original full stream',()=>{
    const output='begin\n'+'x'.repeat(7000)+'\nBearer synthetic-sensitive-token\nend';
    const proof:Evidence={id:'command',projectId:project.id,runId:'run',kind:'tool',title:'run_command',ok:false,output,createdAt:now(),
        details:{storedOutputTruncated:true,execution:[{terminal:{command:'node check.cjs',cwd:'/workspace',output,exitCode:7,outputTruncated:true}}]}};
    const before=JSON.stringify(proof),result=currentReceiptDetails(proof,300);
    assert(result.output.length<=305);assert.doesNotMatch(result.output,/synthetic-sensitive-token/);assert.match(result.output,/\[redacted\]/);
    assert.equal(result.outputSha256,sha256(output));assert.equal(result.excerptSha256,sha256(result.output));assert.notEqual(result.outputSha256,result.excerptSha256);
    assert.equal(result.partial,true);assert.equal(result.exitCode,7);assert.equal(result.ok,false);assert.equal(result.recordedOutputCharacters,output.length);assert.equal(JSON.stringify(proof),before);
    const empty=currentReceiptDetails({...proof,output:'',details:{}});assert.equal(empty.output,'');assert.equal(empty.outputSha256,sha256(''));assert.equal(empty.partial,false);
});
