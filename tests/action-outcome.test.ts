import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ChatMessageAction } from '../src/contracts.ts';
import { executeLocal } from '../src/execution/local.ts';
import type { ExecutionTarget, Operation } from '../src/execution/types.ts';
import { workspaceActionResult, workspaceObservation } from '../src/orchestration/workspace-tool-trace.ts';
import { terminalReceipt } from '../src/shared/turn-trace.ts';
import { actionOutcome } from '../web/chat/action-outcome.ts';

function summary(observation: ChatMessageAction['observation'], en = false) {
    // Future adapters use the same public fields without naming a provider.
    return actionOutcome({title:'new_tool', status:'succeeded', observation}, false, en);
}

test('workspace outcomes use the observed file, not the requested range or the shortened display copy', async t => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-outcome-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const target: ExecutionTarget = {id:'test', nodeId:'local', kind:'local', workspaceRoot:root, commands:[]};
    const run = (operation: Operation) => executeLocal({target, operation, signal:AbortSignal.timeout(5000), approve:async()=>true});
    const content = ['first','private'.repeat(400),'last'].join('\n');
    const created = await run({kind:'write', path:'note.txt', content});
    assert.deepEqual(workspaceObservation('write_file', created), {fileChange:'created'});
    const read = await run({kind:'read',path:'note.txt',startLine:2,endLine:300});
    const projection = workspaceActionResult('read_file',read);
    const observation = workspaceObservation('read_file',read);
    assert.deepEqual(observation, {firstLine:2,lastLine:3,totalLines:3});
    assert.equal(projection.outputTruncated,true);
    assert.equal(actionOutcome({...projection, title:'read_file', status:'succeeded', observation}, false, false), 'Righe 2–3 di 3');
    assert.deepEqual(workspaceObservation('list_files',await run({kind:'list'})), {entries:1,partial:false});
    assert.deepEqual(workspaceObservation('search_files',await run({kind:'search',query:'last'})), {matches:1,partial:false});
    const expectedSha256 = createHash('sha256').update(content).digest('hex');
    const changed = await run({kind:'write',path:'note.txt',content:'next',expectedSha256});
    assert.deepEqual(workspaceObservation('apply_patch', changed), {fileChange:'modified'});
    const folder = {kind:'create-directory', path:'test'} as const;
    assert.deepEqual(workspaceObservation('create_directory',await run(folder)), {directoryCreated:true});
    assert.deepEqual(workspaceObservation('create_directory',await run(folder)), {directoryCreated:false});
});

test('workspace outcomes retain partial coverage without retaining result bodies, cursors or invalid claims', () => {
    const receipt = {ok:true, output:'Saved private.txt', evidence:[]};
    const data = {entries:[{path:'private.txt'}], nextCursor:'hidden'};
    assert.deepEqual(workspaceObservation('find_files',{...receipt,data}), {entries:1,partial:true});
    assert.deepEqual(workspaceObservation('query_typescript',{...receipt,data:{matches:[{message:'hidden'}],truncated:true}}),
        {matches:1,partial:true});
    assert.equal(workspaceObservation('find_files',{...receipt,data,ok:false}), undefined);
    assert.equal(workspaceObservation('write_file',receipt), undefined);
    assert.equal(workspaceObservation('read_file',{...receipt,data:{firstLine:1,lastLine:20,totalLines:30,completeLines:false}}), undefined);
    assert.equal(workspaceObservation('search_files',{...receipt,data:{matches:-1}}), undefined);
});

test('action outcomes distinguish partial scans from shortened display excerpts and requested ranges', () => {
    const read: ChatMessageAction = {
        title:'read_file', status:'completed', invocation:'read_file(path="test", startLine=4, endLine=300)',
        observation:{firstLine:4, lastLine:13, totalLines:13}, outputTruncated:true,
    };
    assert.equal(actionOutcome(read, true, false), 'Righe 4–13 di 13');
    assert.equal(summary({firstLine:4, lastLine:4, totalLines:13}, true), 'Line 4 of 13');
    assert.equal(summary({entries:0, partial:true}), '0 voci · parziale');
    assert.equal(summary({entries:1}, true), '1 entry');
    assert.equal(summary({matches:1}), '1 corrispondenza');
    assert.equal(summary({matches:3, partial:true}, true), '3 matches · partial');
    assert.equal(summary({webSourceCount:1}), '1 fonte');
    assert.equal(summary({webSourceCount:5}, true), '5 sources');
});

test('action outcomes separate changed, unchanged and previously applied effects', () => {
    assert.equal(summary({fileChange:'created'}), 'File creato');
    assert.equal(summary({fileChange:'modified'}, true), 'File modified');
    assert.equal(summary({fileChange:'unchanged'}), 'File invariato');
    assert.equal(summary({directoryCreated:false}), 'Cartella già presente');
    assert.equal(summary({directoryCreated:true}, true), 'Folder created');
    assert.equal(summary({alreadyApplied:true, fileChange:'modified'}, true), 'Already applied');
    const pending: ChatMessageAction = {title:'run_command', kind:'command', status:'awaiting_approval',
        proposedCommand:{command:'npm test'}, observation:{fileChange:'modified'}};
    assert.equal(actionOutcome(pending, true, false), undefined);
    assert.equal(actionOutcome(pending, false, false), 'Esito non confermato dalla macchina');
    assert.equal(actionOutcome({...pending,status:'denied'}, true, true), 'Not executed');
    assert.equal(actionOutcome({...pending,status:'failed'}, false, false), undefined);
});

test('terminal outcomes use interruption and exit metadata, never claims inside the command or its output', () => {
    const terminal = terminalReceipt('npm test', '/private', '100 passed, exit 0', true, 1);
    const failed: ChatMessageAction = {title:'run_command', kind:'command', status:'failed', terminal};
    assert.equal(actionOutcome(failed, true, false), 'Codice di uscita 1');
    assert.equal(actionOutcome({...failed,status:'succeeded',terminal:{...terminal,exitCode:0,outputTruncated:false}}, false, true), 'Exit code 0');
    assert.equal(actionOutcome({...failed,terminal:{...terminal,exitCode:null,outputTruncated:false}}, false, true), undefined);
    assert.equal(actionOutcome({...failed,terminal:{...terminal,interruption:'timeout',nativeStopConfirmed:true}}, true, true),
        'Timed out · Process stopped');
    assert.equal(actionOutcome({...failed,terminal:{...terminal,interruption:'timeout',sandboxStopConfirmed:true}}, true, false),
        'Tempo scaduto · Processo terminato');
    assert.equal(actionOutcome({...failed,terminal:{...terminal,interruption:'timeout'}}, true, false), 'Tempo scaduto');
    assert.equal(actionOutcome({...failed,status:'uncertain',terminal:{...terminal,interruption:'cancelled'}}, false, false),
        'Annullato');
});

test('legacy, malformed and missing action data cannot fabricate an observation', () => {
    for (const invalid of [{firstLine:0,lastLine:1}, {firstLine:3,lastLine:2}, {firstLine:1,lastLine:8,totalLines:7},
        {matches:-1}, {entries:1.5}, {webSourceCount:Number.MAX_SAFE_INTEGER+1}, {entries:'7\nunsafe'}, {fileChange:'other'}])
        assert.equal(summary(invalid as ChatMessageAction['observation']), undefined);
    const legacy: ChatMessageAction = {title:'search_files',status:'succeeded',output:'a.ts:1: match\nb.ts:1: match',
        detail:'<think>private</think>',publicUpdate:'Found 80 matches'};
    assert.equal(actionOutcome(legacy, false, true), undefined);
    assert.equal(actionOutcome({...legacy,outputTruncated:true}, false, true), undefined);
});
