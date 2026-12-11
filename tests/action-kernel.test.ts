import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareActionBatch, type ActionScope } from '../src/orchestration/action-kernel.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

const target: ExecutionTarget = {id:'server-runner',kind:'local',nodeId:'node',workspaceRoot:'/workspace',commands:[]};
const tools = toolDefinitions(target);
const scope: ActionScope = {runId:'run',taskId:'task',ownerId:'owner',routeId:'route',providerId:'provider',accountId:'account',serverId:'server',targetId:target.id,workspace:'team',transport:'native-tools'};

test('all transports prepare identical canonical calls and preserve the original proposal', () => {
    const args = {path:'item.txt', content:'exact bytes\n'};
    const original = JSON.stringify(args);
    const plans = (['native-tools','json-proposals','native-callback','approved-proposal'] as const)
        .map(transport=>prepareActionBatch([{id:'call',name:'write_file',arguments:original}],tools,{...scope,transport})[0]!);
    assert.ok(plans.every(plan=>plan.digest===plans[0]!.digest));
    assert.ok(plans.every(plan=>plan.provenance.argumentDigest===plans[0]!.provenance.argumentDigest));
    assert.ok(plans.every(plan=>plan.effect==='write'));
    plans[0]!.arguments.path='executor-normalization';
    assert.equal(JSON.stringify(args),original);
    assert.equal(JSON.parse(plans[0]!.call.arguments).path,'item.txt');
});

test('recovery identity ignores property order but binds the actual server and workspace', () => {
    const make = (args:string,identity=scope)=>prepareActionBatch([{id:'call',name:'write_file',arguments:args}],tools,identity)[0]!;
    const first=make('{"path":"item.txt","content":"exact"}');
    assert.equal(make('{"content":"exact","path":"item.txt"}').digest,first.digest);
    assert.notEqual(make('{"content":"exact","path":"item.txt"}',{...scope,serverId:'other-server'}).digest,first.digest);
    assert.notEqual(make('{"content":"exact","path":"item.txt"}',{...scope,workspace:'other-folder'}).digest,first.digest);
    assert.notEqual(make('{"content":"different","path":"item.txt"}').digest,first.digest);
});

test('duplicate or reused call IDs reject the complete proposed batch', () => {
    const call={id:'same',name:'read_file',arguments:'{"path":"item.txt"}'};
    assert.throws(()=>prepareActionBatch([call,call],tools,scope),{code:'TOOL_FORMAT'});
    assert.throws(()=>prepareActionBatch([call],tools,scope,new Set(['same'])),{code:'TOOL_FORMAT'});
});

test('a valid mutation prefix never produces a prepared plan with an invalid suffix', () => {
    assert.throws(()=>prepareActionBatch([
        {id:'write',name:'write_file',arguments:'{"path":"item.txt","content":"must not apply"}'},
        {id:'read',name:'read_file',arguments:'{"path":"item.txt","startLine":"1"}'}
    ],tools,scope),{code:'ACTION_ARGUMENTS_INVALID'});
    assert.throws(()=>prepareActionBatch([{id:'unknown',name:'launch_shell',arguments:'{}'}],tools,scope),{code:'ACTION_TOOL_UNAVAILABLE'});
});
