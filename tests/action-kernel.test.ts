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

test('all read transports bind one lookup selector and preserve literal paths and the source proposal',()=>{
    for (const transport of ['native-tools','native-callback','json-proposals'] as const) {
        const batch=[
            {id:'find',name:'find_files',arguments:JSON.stringify({path:'my docs/東京',query:'..'})},
            {id:'list',name:'list_files',arguments:JSON.stringify({directory:''})},
            {id:'search',name:'search_files',arguments:JSON.stringify({path:'src/..actual.ts',query:'../literal'})},
            {id:'space',name:'list_files',arguments:JSON.stringify({directory:' '})}
        ];
        const originals=structuredClone(batch);
        const actions=prepareActionBatch(batch,tools,{...scope,transport});
        assert.deepEqual(batch,originals);
        assert.deepEqual(actions.map(action=>action.arguments),[
            {directory:'my docs/東京',query:'..'}, {directory:'.'},
            {directory:'src/..actual.ts',query:'../literal'}, {directory:' '},
        ]);
        assert.ok(actions.every(action=>!action.readPathError && !action.effect));
        assert.deepEqual(actions.map(action=>JSON.parse(action.call.arguments)), actions.map(action=>action.arguments));
    }
});

test('lookup repairs cannot swallow ambiguous selectors, change permissions or enable a write batch',()=>{
    for (const args of [{path:'docs',directory:'.'},{path:'docs',unknown:true},{path:1},{path:''},{directory:null}])
        assert.throws(()=>prepareActionBatch([{id:'list',name:'list_files',arguments:JSON.stringify(args)}],tools,scope),
            {code:'ACTION_ARGUMENTS_INVALID'});
    const write={id:'write',name:'write_file',arguments:'{"path":"item.txt","content":"must not apply"}'};
    for (const args of [{path:'docs'},{directory:'src/../file'}])
        assert.throws(()=>prepareActionBatch([write,{id:'list',name:'list_files',arguments:JSON.stringify(args)}],tools,scope),
            {code:'ACTION_ARGUMENTS_INVALID'});
    assert.throws(()=>prepareActionBatch([{id:'list',name:'list_files',arguments:'{"path":"docs"}'}],[],scope),
        {code:'ACTION_TOOL_UNAVAILABLE'});
    assert.throws(()=>prepareActionBatch([{id:'write',name:'create_directory',arguments:'{"directory":"docs"}'}],tools,scope),
        {code:'ACTION_ARGUMENTS_INVALID'});
});

test('a traversal is never executed or implicitly redirected to the root, including native callbacks and related files',()=>{
    for (const [name,args] of [
        ['list_files',{directory:'..'}],
        ['find_files',{path:'..\\src',query:'reports'}],
        ['read_file',{path:'../private.txt'}],
        ['search_files',{directory:'src/../docs',query:'report'}],
        ['query_typescript',{mode:'symbols',path:'module.ts',files:['../other.ts']}]
    ] as const) {
        const call={id:'refused',name,arguments:JSON.stringify(args)};
        const [action]=prepareActionBatch([call],tools,scope);
        assert.match(action.readPathError ?? '',/Percorso non valido.*"\.".*"\.\."/);
        assert.match(action.call.arguments,/\.\./);
        assert.throws(()=>prepareActionBatch([call],tools,{...scope,transport:'native-callback'}),
            {code:'ACTION_ARGUMENTS_INVALID'});
    }
});

test('invalid file targets or reversed line windows stay local without reordering or widening the request',()=>{
    for (const args of [{path:''},{path:'.'},{path:'invalid\0name'},{path:'report.txt',startLine:42,endLine:9}]) {
        const [action]=prepareActionBatch([{id:'refused',name:'read_file',arguments:JSON.stringify(args)}],tools,scope);
        assert.ok(action.readPathError);
        assert.deepEqual(action.arguments,args);
    }
});
