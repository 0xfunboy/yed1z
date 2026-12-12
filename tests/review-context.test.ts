import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.ts';
import type { AgentTask, Artifact, ChatMessage, Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import type { Retrieved } from '../src/knowledge.ts';
import { compileContext } from '../src/context.ts';
import { queryReviewEvidence, readReviewEvidence, reviewContext, reviewCoverage, reviewEvidenceTool } from '../src/orchestration/review-context.ts';
import { currentReceiptDetails, readTurnEvidence } from '../src/turn-evidence.ts';
import { confirmReviewReads, observedRead } from '../src/orchestration/review-evidence.ts';
import { executeTool, toolDefinitions, type ExecutionTarget } from '../src/execution/index.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { now } from '../src/util.ts';
import { validateActionArguments } from '../src/action-validation.ts';
import { packRollingContext, toolSchemaTokens } from '../src/tool-context.ts';
import { workspaceTextRequestTokens } from '../src/orchestration/text-workspace-tools.ts';
import type { Message } from '../src/adapters/types.ts';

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

test('ordinary review covers only delivered ranges of the last worker revision', async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-review-coverage-')),store=new Store(root);
    t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
    const current=run('review-coverage'),[writer,reviewer]=current.tasks;
    const recorded=(who:AgentTask,id:string,title:string,details:Record<string,unknown>)=>{
        who.evidenceIds.push(id);
        store.put<Evidence>('evidence',{id,runId:current.id,taskId:who.id,projectId:project.id,kind:'tool',title,ok:true,output:'',createdAt:now(),
            details:{attemptId:who.attempts![0].id,...details}});
    };
    const file='note.txt',hash=sha256('current'),stale=sha256('old');
    recorded(writer,'change','write_file',{fileChanges:[{path:file,sha256:hash,beforeSha256:stale}]});
    const read=(id:string,digest:string,first:number,last:number,excerpt=false)=>{
        recorded(reviewer,id,'read_file',{sourceRead:{path:file,sha256:digest,first,last,lines:2}});
        confirmReviewReads(store,current,reviewer.id,[{role:'tool',content:JSON.stringify({evidenceId:id,contextExcerpt:excerpt})}]);
    };
    const coverage=()=>reviewCoverage(store,current,reviewer,new Set(),[]);
    read('old',stale,1,2);
    read('shortened',hash,1,2,true);
    assert.equal(coverage().inspected,false);
    read('end',hash,2,2);
    assert.equal(coverage().inspected,true);
    assert.deepEqual(coverage().missing,[{path:file,evidenceId:'change'}]);
    read('beginning',hash,1,1);
    assert.deepEqual(coverage().missing,[]);
});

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

test('review discovery survives omitted observations and retrieves the immutable command without relying on teammate prose',async t=>{
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-review-discovery-')),store=new Store(directory);
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const current=run('discovery'),writer=current.tasks[0],reviewer=current.tasks[1];
    const thread={id:current.conversationId,ownerId:current.ownerId,projectId:project.id} as Conversation;
    for(let i=0;i<6;i++){
        const proof:Evidence={id:'proof-'+i,projectId:project.id,runId:current.id,taskId:writer.id,kind:'tool',title:i===3?'run_command':i===5?'open_web_source':'read_file',ok:true,
            output:i===3?'canonical command output\n':'observation '+i,createdAt:new Date(1000+i).toISOString(),details:{attemptId:writer.attempts!.at(-1)!.id}};
        writer.evidenceIds.push(proof.id);store.put('evidence',proof);
    }
    writer.output='Teammate claims cannot replace observations';store.put('run',current);
    const scope=reviewContext(store,current,reviewer,[],true)!;
    const context=compileContext({project,goal:'Review current candidate.',instructions:'Use actual receipts.',memories:[],history:[],retrieved:[],dependencies:[writer],reviewScope:scope,contextWindow:16384}, {omitOptionalSources:true});
    assert.equal(context.report.sources.filter(source=>source.title==='Ricevuta del run in revisione'&&source.included).length,0);
    const mandatory=context.messages.find(message=>message.content.startsWith('CURRENT REVIEW SCOPE'))!;
    assert.match(mandatory.content,/proof-3/);assert.match(mandatory.content,/run_command/);assert.match(mandatory.content,/proof-5/);
    assert.doesNotMatch(mandatory.content,/canonical command output/);assert.match(mandatory.content,/read_turn_evidence with \{\}/);
    const index=queryReviewEvidence(store,thread,current,reviewer,{});
    assert.ok('kind' in index&&index.kind==='index');assert.equal(index.snapshotCount,6);assert.equal(index.nextCursor,null);
    assert.deepEqual(index.receipts,scope.receiptIndex!.receipts);
    const observed=queryReviewEvidence(store,thread,current,reviewer,{evidenceId:index.receipts.find(item=>item.tool==='run_command')!.evidenceId});
    assert.ok('output' in observed);assert.equal(observed.output,'canonical command output\n');
    assert.equal(observed.outputSha256,sha256(observed.output));assert.equal(writer.evidenceIds.length,6);
});

test('review receipt discovery paginates a bound snapshot and rejects stale or transplanted cursors',async t=>{
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-review-pages-')),store=new Store(directory);
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const current=run('pages'),writer=current.tasks[0],reviewer=current.tasks[1];
    const thread={id:current.conversationId,ownerId:current.ownerId,projectId:project.id} as Conversation;
    for(let i=0;i<35;i++){
        const proof:Evidence={id:'proof-'+i,projectId:project.id,runId:current.id,taskId:writer.id,kind:'tool',title:'read_file',ok:i%2===0,
            output:'not in discovery '+i,createdAt:new Date(1000+i).toISOString(),details:{attemptId:writer.attempts!.at(-1)!.id}};
        writer.evidenceIds.push(proof.id);store.put('evidence',proof);
    }
    store.put('run',current);
    const before=JSON.stringify(store.all<Evidence>('evidence'));
    const first=queryReviewEvidence(store,thread,current,reviewer,{});
    assert.ok('kind' in first);assert.equal(first.receipts.length,16);assert.equal(first.snapshotCount,35);assert.ok(first.nextCursor);
    assert.doesNotMatch(JSON.stringify(first),/not in discovery/);
    const ownProof:Evidence={id:'index-read',projectId:project.id,runId:current.id,taskId:reviewer.id,kind:'tool',title:'Indice ricevute',ok:true,
        output:'new receipt after first page',createdAt:new Date(2000).toISOString(),details:{attemptId:reviewer.attempts!.at(-1)!.id}};
    reviewer.evidenceIds.push(ownProof.id);store.put('evidence',ownProof);store.put('run',current);
    const second=queryReviewEvidence(store,thread,current,reviewer,{cursor:first.nextCursor});
    assert.ok('kind' in second);assert.equal(second.offset,16);assert.equal(second.snapshotCount,35);assert.equal(second.snapshotSha256,first.snapshotSha256);assert.ok(second.nextCursor);
    const third=queryReviewEvidence(store,thread,current,reviewer,{cursor:second.nextCursor});
    assert.ok('kind' in third);assert.equal(third.receipts.length,3);assert.equal(third.nextCursor,null);
    assert.deepEqual([...first.receipts,...second.receipts,...third.receipts].map(item=>item.evidenceId),writer.evidenceIds);
    assert.equal(JSON.stringify(store.all<Evidence>('evidence').filter(item=>item.id!==ownProof.id)),before);
    const scope=reviewContext(store,current,reviewer,[],true)!;
    assert.equal(scope.receiptIndex!.receipts.length,8);assert.equal(scope.receiptIndex!.total,36);assert.equal(scope.receiptIndex!.omitted,28);
    const cursor=JSON.parse(Buffer.from(first.nextCursor!,'base64url').toString('utf8'));
    for(const invalid of ['malformed',Buffer.from('{}').toString('base64url'),Buffer.from(JSON.stringify({...cursor,offset:-1})).toString('base64url'),Buffer.from(JSON.stringify({...cursor,offset:36})).toString('base64url')])
        assert.throws(()=>queryReviewEvidence(store,thread,current,reviewer,{cursor:invalid}),{code:'TURN_EVIDENCE'});
    const saved=structuredClone(current);
    current.tasks[1].dependencies=[];store.put('run',current);
    assert.throws(()=>queryReviewEvidence(store,thread,saved,saved.tasks[1],{cursor:first.nextCursor}),{code:'TURN_EVIDENCE'});
    assert.throws(()=>queryReviewEvidence(store,thread,saved,saved.tasks[1],{evidenceId:'proof-0'}),{code:'TURN_EVIDENCE'});
    store.put('run',saved);
    const changed=store.get<Evidence>('evidence','proof-0')!;store.put('evidence',{...changed,details:{...changed.details,attemptId:'old'}});
    assert.throws(()=>queryReviewEvidence(store,thread,saved,saved.tasks[1],{cursor:first.nextCursor}),{code:'TURN_EVIDENCE'});
    store.put('evidence',changed);
    const foreign=run('other');store.put('run',foreign);
    assert.throws(()=>queryReviewEvidence(store,thread,foreign,foreign.tasks[1],{cursor:first.nextCursor}),{code:'TURN_EVIDENCE'});
    for(const mutation of [{ownerId:'another'},{projectId:'another'},{id:'another'}])assert.throws(()=>queryReviewEvidence(store,{...thread,...mutation},saved,saved.tasks[1],{}),{code:'TURN_EVIDENCE'});
    const advanced=structuredClone(saved);advanced.tasks[1].attempts!.push({...advanced.tasks[1].attempts![0],id:'next-review-attempt'});store.put('run',advanced);
    assert.throws(()=>queryReviewEvidence(store,thread,saved,saved.tasks[1],{}),{code:'TURN_EVIDENCE'});
    advanced.tasks[1].attempts=[];store.put('run',advanced);
    assert.throws(()=>queryReviewEvidence(store,thread,advanced,advanced.tasks[1],{}),{code:'TURN_EVIDENCE'},'Missing attempts deny discovery instead of returning or dereferencing an unscoped index');
});

test('review discovery arguments preserve explicit reading and reject ambiguous or authority-bearing input',()=>{
    for(const args of [{},{evidenceId:'proof'},{cursor:'encoded'}])assert.doesNotThrow(()=>validateActionArguments(reviewEvidenceTool,args));
    for(const args of [{evidenceId:'proof',cursor:'encoded'},{runId:'other'},{evidenceId:''},{cursor:''},{cursor:42},{cursor:'x'.repeat(1025)}])
        assert.throws(()=>validateActionArguments(reviewEvidenceTool,args));
});

test('review packs five observations by omitting recoverable web excerpts while retaining exact provenance and source ordinals',async t=>{
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-review-web-budget-')),store=new Store(directory);
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    const current=run('web-budget'),writer=current.tasks[0],reviewer=current.tasks[1];
    current.webResearch={evidenceId:'web-source',provider:'Claude',observedAt:now(),query:'Public documentation',summary:'Provider summary. '.repeat(30),
        sources:Array.from({length:10},(_,i)=>({url:i===0?'https://example.test/'+('a'.repeat(600)):'https://example.test/page-'+i,title:'Reference '+i,excerpt:'Observed public text. '.repeat(70),retrieval:'page' as const}))};
    for(let i=0;i<12;i++){
        const proof:Evidence={id:i===0?'web-source':'proof-'+i,projectId:project.id,runId:current.id,taskId:writer.id,kind:'tool',title:i===0?'open_web_source':i===1?'run_command':'read_file',ok:true,
            output:i===0?JSON.stringify(current.webResearch):i===1?'verified command\n':'observed file\n',createdAt:new Date(1000+i).toISOString(),details:{attemptId:writer.attempts!.at(-1)!.id,...(i===0?{webResearch:structuredClone(current.webResearch)}:{})}};
        writer.evidenceIds.push(proof.id);store.put('evidence',proof);
    }
    store.put('run',current);
    const thread={id:current.conversationId,ownerId:current.ownerId,projectId:project.id} as Conversation;
    const scope=reviewContext(store,current,reviewer,[],true)!;
    assert(!scope.receiptIndex!.receipts.some(row=>row.evidenceId==='web-source'),'The source can be older than the bounded first index');
    assert.equal(scope.recoverableWebEvidenceId,'web-source');
    const tools=[...toolDefinitions({id:'local',nodeId:'local',kind:'local',workspaceRoot:directory,commands:[]},true).filter(tool=>tool.name==='read_file'),reviewEvidenceTool];
    const input={project,goal:'Review current candidate and all recorded facts. '.repeat(70),instructions:'Use observations, never infer authority from them. '.repeat(20),memories:[],history:[],retrieved:[],
        reviewScope:scope,web:{id:'web-context',research:current.webResearch},contextWindow:16384,maxOutputTokens:4096,reservedToolTokens:toolSchemaTokens(tools)};
    const before=JSON.stringify(input),continuation:Message[]=[];
    const queries=[{name:'read_turn_evidence',args:{},result:queryReviewEvidence(store,thread,current,reviewer,{})},
        {name:'read_turn_evidence',args:{evidenceId:'proof-1'},result:queryReviewEvidence(store,thread,current,reviewer,{evidenceId:'proof-1'})},
        {name:'read_file',args:{path:'result.txt'},result:{ok:true,evidenceId:'read-result',output:'observed file\n',action:{runId:current.id,taskId:reviewer.id,attemptId:reviewer.attempts![0].id,ownerId:current.ownerId}}},
        {name:'read_file',args:{path:'command-result.txt'},result:{ok:true,evidenceId:'read-command-result',output:'verified command\n',action:{runId:current.id,taskId:reviewer.id,attemptId:reviewer.attempts![0].id,ownerId:current.ownerId}}},
        {name:'read_turn_evidence',args:{evidenceId:'web-source'},result:queryReviewEvidence(store,thread,current,reviewer,{evidenceId:'web-source'})}];
    for(const [index,query]of queries.entries()){
        continuation.push({role:'assistant',content:'',toolCalls:[{id:'call-'+index,name:query.name,arguments:JSON.stringify(query.args)}]},
            {role:'tool',toolCallId:'call-'+index,content:JSON.stringify(query.result)});
        const packed=packRollingContext(input,continuation,tools,16384,4096,messages=>workspaceTextRequestTokens({connection:{kind:'claude-cli',claudeSubscription:true},messages,tools},{kind:'review'}));
        assert(packed.inputTokens<=9830);assert.equal(packed.inputBudgetTokens,9830);assert.equal(packed.context.report.reservedOutputTokens,4096);
        assert.equal(packed.context.messages.at(-1)?.content,input.goal);
        assert.deepEqual(packed.messages.filter(message=>message.toolCalls).map(message=>message.toolCalls),continuation.filter(message=>message.toolCalls).map(message=>message.toolCalls));
        const text=packed.context.messages.find(message=>message.content.startsWith('CURRENT WEB RECEIPT MANIFEST\n'))!.content;
        const manifest=JSON.parse(text.split('\n')[1]);
        assert.equal(manifest.evidenceId,'web-source');assert.equal(manifest.researchSha256,sha256(JSON.stringify(current.webResearch)));
        assert.equal(manifest.querySha256,sha256(current.webResearch.query!));assert.equal(manifest.sourceCount,10);assert.equal(manifest.omittedSourceCount,6);
        assert.deepEqual(manifest.sources,current.webResearch.sources.slice(1,5).map((source,index)=>({source:index+2,url:source.url})));
        assert.equal(manifest.sourceIndexSha256,sha256(JSON.stringify(current.webResearch.sources.map((source,index)=>({source:index+1,url:source.url})))));
        assert.match(text,/partial flag/);assert.match(text,/fresh page read/);
        assert.equal(packed.context.report.sources.find(source=>source.id==='web-context')!.included,false);
    }
    assert.equal(JSON.stringify(input),before,'Packing never mutates the canonical research or review input');
    const available=queryReviewEvidence(store,thread,current,reviewer,{evidenceId:'web-source'});assert('partial' in available&&available.partial===true,'A bounded canonical read does not promise full snapshot recovery');

    const webProof=store.get<Evidence>('evidence','web-source')!;
    for(const override of [{ok:false},{title:'read_file'},{details:{...webProof.details,attemptId:'old'}},{details:{...webProof.details,webResearch:{...current.webResearch,query:'different snapshot'}}}]){
        store.put('evidence',{...webProof,...override});
        assert.equal(reviewContext(store,current,reviewer,[],true)!.recoverableWebEvidenceId,undefined);
    }
    store.put('evidence',webProof);

    for(const discoveryAvailable of [false,true]){
        const altered=structuredClone(current);
        // A taskless native search receipt is not admitted by the review reader.
        const native:Evidence={id:'native-search',projectId:project.id,runId:current.id,kind:'tool',title:'search_web',ok:true,output:'native synthesis',createdAt:now()};
        store.put('evidence',native);altered.webResearch!.evidenceId=native.id;
        const denied=reviewContext(store,altered,reviewer,[],discoveryAvailable)!;
        assert.equal(denied.recoverableWebEvidenceId,undefined);
        const smallResearch={...altered.webResearch!,sources:altered.webResearch!.sources.slice(1,2),summary:''};
        const compiled=compileContext({...input,reviewScope:denied,web:{id:'web-context',research:smallResearch}},{omitOptionalSources:true});
        assert(compiled.messages.some(message=>message.content.startsWith('WEB SEARCH EXCERPTS')));
        assert(!compiled.messages.some(message=>message.content.startsWith('CURRENT WEB RECEIPT MANIFEST')));
        if(!discoveryAvailable)assert.match(compiled.messages.find(message=>message.content.startsWith('CURRENT REVIEW SCOPE'))!.content,/discovery with read_turn_evidence is not offered/);
    }
    const smallResearch={...current.webResearch,sources:current.webResearch.sources.slice(1,2),summary:''};
    for(const reviewScope of [undefined,reviewContext(store,current,reviewer,[]),{...scope,recoverableWebEvidenceId:'wrong-receipt'}]){
        const compiled=compileContext({...input,reviewScope,web:{id:'web-context',research:smallResearch}},{omitOptionalSources:true});
        assert(compiled.messages.some(message=>message.content.startsWith('WEB SEARCH EXCERPTS')),'Chat, worker and reviews without admitted discovery retain mandatory web content');
        assert(!compiled.messages.some(message=>message.content.startsWith('CURRENT WEB RECEIPT MANIFEST')));
    }
});

test('resumed mission dependency exposes reconciled prior-attempt receipts while rejecting unreconciled old attempts', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-review-resume-')), store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const current = run('resume-run');
    const writer = current.tasks[0], reviewer = current.tasks[1];
    writer.attempts = [
        { id: 'coder-att-1', number: 1, status: 'interrupted', requestedRouteId: 'route', startedAt: now() },
        { id: 'coder-att-2', number: 2, status: 'succeeded', requestedRouteId: 'route', startedAt: now() },
    ];
    writer.attempt = 2;
    const thread = { id: current.conversationId, ownerId: current.ownerId, projectId: project.id } as Conversation;

    const priorApplied = store.put<Evidence>('evidence', {
        id: 'prior-applied', projectId: project.id, runId: current.id, taskId: writer.id,
        kind: 'tool', title: 'write_file', ok: true, output: 'Applied write_file on prior attempt',
        createdAt: new Date(1000).toISOString(), details: { attemptId: 'coder-att-1', operationId: 'op-1' },
    });
    const priorUnreconciled = store.put<Evidence>('evidence', {
        id: 'prior-stale', projectId: project.id, runId: current.id, taskId: writer.id,
        kind: 'tool', title: 'write_file', ok: true, output: 'Unreconciled stale attempt',
        createdAt: new Date(1001).toISOString(), details: { attemptId: 'coder-att-1', operationId: 'op-stale' },
    });
    const latestProof = store.put<Evidence>('evidence', {
        id: 'latest-read', projectId: project.id, runId: current.id, taskId: writer.id,
        kind: 'tool', title: 'read_file', ok: true, output: 'Resumed check ok',
        createdAt: new Date(2000).toISOString(), details: { attemptId: 'coder-att-2' },
    });
    writer.evidenceIds.push(priorApplied.id, priorUnreconciled.id, latestProof.id);
    current.operations = [
        {
            id: 'op-1', taskId: writer.id, attemptId: 'coder-att-1', kind: 'write', label: 'write_file · app.ts',
            digest: sha256('op-1'), state: 'reconciled', startedAt: now(), evidenceId: priorApplied.id,
            reconciliation: { outcome: 'applied', note: 'Verified present on resume', actorId: 'owner', decidedAt: now() },
        },
        {
            id: 'op-stale', taskId: writer.id, attemptId: 'coder-att-1', kind: 'write', label: 'write_file · dead.ts',
            digest: sha256('op-stale'), state: 'uncertain', startedAt: now(), evidenceId: priorUnreconciled.id,
        },
    ];
    store.put('run', current);

    const scope = reviewContext(store, current, reviewer, [], true)!;
    assert.deepEqual(scope.observations.map(item => [item.evidenceId, item.attemptId, item.resumedFromPriorAttempt ?? false]), [
        ['prior-applied', 'coder-att-1', true],
        ['latest-read', 'coder-att-2', false],
    ]);
    assert.deepEqual(scope.receiptIndex?.receipts.map(item => [item.evidenceId, item.resumedFromPriorAttempt ?? false]), [
        ['prior-applied', true],
        ['latest-read', false],
    ]);

    const index = queryReviewEvidence(store, thread, current, reviewer, {});
    assert.ok('kind' in index && index.kind === 'index');
    assert.deepEqual(index.receipts.map(r => r.evidenceId), ['prior-applied', 'latest-read']);
    const priorDetail = queryReviewEvidence(store, thread, current, reviewer, { evidenceId: 'prior-applied' });
    assert.ok('output' in priorDetail && priorDetail.output === 'Applied write_file on prior attempt');
    assert.ok('resumedFromPriorAttempt' in priorDetail && priorDetail.resumedFromPriorAttempt);
    assert.throws(() => queryReviewEvidence(store, thread, current, reviewer, { evidenceId: 'prior-stale' }), { code: 'TURN_EVIDENCE' });
});
