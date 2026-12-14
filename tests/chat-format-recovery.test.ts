import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { validateActionArguments } from '../src/action-validation.ts';
import type { Conversation, Evidence, Run } from '../src/contracts.ts';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { now } from '../src/util.ts';

type Route = 'cloud' | 'local';
type Step = number | 'malformed' | 'invalid' | 'parent';
const file = (number: number) => `report-${number}.txt`;
const marker = (number: number) => `observation[${number}]`;
const answer = 'Ho confrontato i dati registrati nei rapporti.';

function response(step:Step | 'answer', native:boolean, round:number): InferenceResult {
    const result: InferenceResult = {
        text:'', toolCalls:[], usage:{inputTokens:10, outputTokens:10},
        quota:{state:'unknown', source:'unknown', observedAt:now()},
        metrics:{totalMs:1, sources:{usage:'provider', ttft:'gateway', prefill:'unknown', decode:'unknown', context:'unknown'}},
    };
    if (step === 'answer') result.text = native ? answer : JSON.stringify({answer});
    else if (step === 'malformed') {
        // A printed tool call is invalid on the native transport. On the JSON
        // bridge an incomplete proposal must never be treated as an action.
        result.text = native ? JSON.stringify({name:'read_file', arguments:{path:file(1)}}) : '{"tool":"read_file","arguments":';
    } else if (step === 'parent') {
        const args = {query:'reports',directory:'..'};
        if (native) result.toolCalls.push({id:'outside-'+round, name:'find_files', arguments:JSON.stringify(args)});
        else result.text = JSON.stringify({tool:'find_files', arguments:args});
    } else if (step === 'invalid') {
        result.toolCalls.push({id:'invalid-'+round, name:'read_file', arguments:JSON.stringify({path:file(1), startLine:'1'})});
    } else if (native) {
        result.toolCalls.push({id:'read-'+step, name:'read_file', arguments:JSON.stringify({path:file(step)})});
    } else result.text = JSON.stringify({tool:'read_file', arguments:{path:file(step)}});
    return result;
}

// Only inference is scripted. Chat admission, tool dispatch, reads and durable
// receipts all go through the coordinator with the selected workspace.
async function exercise(t: test.TestContext, tag: Route, schedule:Step[], repeatRead = false, nativeCloud = false) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-chat-recovery-'));
    const workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    const reads = schedule.filter(step => typeof step === 'number');
    const invalid = schedule.filter(step => step === 'invalid').length;
    const parents = schedule.filter(step => step === 'parent').length;
    if (parents) await writeFile(path.join(root,'reports-outside.txt'),'outside');
    for (const n of reads) await writeFile(path.join(workspace, file(n)), marker(n));
    const config: Config = {
        ...defaultConfig(), port: 0, telemetryIntervalMs: 300000,
        providers: [{id:'test-route', label:'Test', kind:'openai-compatible', tag, enabled:true,
            baseUrl:'http://127.0.0.1:1/v1', nodeIds:[], resourceGroupIds:[],
            models:[{model:'test', label:'Test', contextWindow:65536, capabilities:['chat','tools'],
                ...(tag === 'cloud' && !nativeCloud && !invalid && {harnessToolTransport:'json-proposals'})}]}],
        targets: [{id:'test-server', kind:'local', nodeId:'strix01', workspaceRoot:workspace, commands:[]}],
    };
    const calls: InferenceRequest[] = [];
    const app = new Application({directory:path.join(root, 'state'), config, complete:async request => {
        const step = schedule[calls.length] ?? (repeatRead ? 1 : 'answer');
        calls.push(request);
        const unsolicitedNativeCall = repeatRead && tag === 'local' && calls.length > schedule.length;
        return response(step, unsolicitedNativeCall || !!request.tools?.length, calls.length);
    }});
    t.after(async () => { await app.close(); await rm(root, {recursive:true, force:true}); });
    const owner = app.store.createUser('Test operator', 'admin');
    app.catalog.seed(owner.user);
    const route = app.catalog.models(owner.user)[0];
    const port = await app.listen();
    const post = async (endpoint:string, body:unknown, status:number) => {
        const reply = await fetch('http://127.0.0.1:'+port+endpoint, {method:'POST',
            headers:{Authorization:'Bearer '+owner.token, 'Content-Type':'application/json'}, body:JSON.stringify(body)});
        const result = await reply.json();
        assert.equal(reply.status, status, JSON.stringify(result));
        return result;
    };
    const {conversation} = await post('/api/workbench/servers/configured%3Atest-server/conversations',
        {routeId:route.id, visibility:'private'}, 201);
    const {id} = await post('/api/conversations/'+conversation.id+'/messages', {
        text:'Leggi i rapporti nel workspace e confronta i risultati.', mode:'chat', routeId:route.id,
        routing:{strategy:'pinned', fallbackRouteIds:[], automaticFallback:false},
    }, 202);
    await app.orchestrator.idle(id);
    const run = app.store.require<Run>('run', id);
    assert.equal(run.status, repeatRead ? 'failed' : 'succeeded', run.error);
    assert.equal(calls.length, schedule.length + 1);
    assert.equal(run.budget.callsUsed, calls.length);
    const saved = app.store.require<Conversation>('conversation', conversation.id).messages.at(-1)!;
    if (repeatRead) assert.equal(run.errorCode, 'TOOL_FORMAT');
    else assert.equal(saved.text, answer);
    assert.deepEqual(saved.actions?.filter(action => action.status === 'succeeded').map(action => action.title),
        reads.map(n => 'read_file · '+file(n)));
    const receipts = app.store.all<Evidence>('evidence').filter(item => item.runId === id && item.kind === 'tool');
    assert.equal(receipts.length, reads.length + invalid + parents);
    if (parents) {
        const attempts = receipts.filter(item => item.title === 'find_files');
        assert.equal(attempts.length, parents);
        assert.ok(attempts.every(item => !item.ok && item.output.includes('Percorso non valido')));
        assert.equal(saved.actions?.filter(a=>a.status==='failed' && attempts.some(r=>r.id===a.evidenceId)).length, parents);
        assert.doesNotMatch(JSON.stringify({saved,receipts,calls}),/reports-outside/);
    }
    const rejected = receipts.filter(item => !item.ok && item.details?.actionRejected);
    assert.equal(rejected.length, invalid);
    for (const receipt of rejected) {
        const result = JSON.parse(receipt.output);
        assert.equal(result.executed, false);
        assert.equal(result.code, 'ACTION_ARGUMENTS_INVALID');
    }
    const last = calls.at(-1)!;
    for (const n of reads) {
        assert.equal(receipts.filter(item => item.ok && item.output.includes(marker(n))).length, 1);
        assert.ok(last.messages.some(message => message.content.includes(marker(n))), 'Missing observation '+n);
    }
    const events = app.store.replay(owner.user.id).filter(event => event.runId === id).map(event => event.type);
    assert.equal(events.filter(type => type === 'tool.started').length, reads.length + parents);
    return {calls, recovery:events.filter(type => type.startsWith('tool.format_') || type === 'tool.arguments_retry')};
}

test('a cloud workspace with native tools never treats a printed call as the final answer',async t=>{
    const {calls,recovery} = await exercise(t,'cloud',[1,'malformed',2],false,true);
    assert.ok(calls[0].tools?.length);
    assert.deepEqual(calls[2].tools,[]);
    assert.deepEqual(recovery,['tool.format_retry']);
});

for (const tag of ['cloud', 'local'] as const) {
    test(`${tag} long chat keeps the answer and rejected parent search after eight later verified reads`,async t=>{
        const {calls,recovery} = await exercise(t,tag,[
            ...Array.from({length:19},(_,i)=>i+1),'parent',21,22,23,24,25,26,27,28
        ]);
        assert.deepEqual(recovery,[]);
        assert.match(JSON.stringify(calls[20].messages),/Percorso non valido/);
    });

    test(`${tag} can synthesize verified results despite an optional failed search`,async t=>{
        const {recovery}=await exercise(t,tag,[1,'parent',2,'malformed','malformed']);
        assert.deepEqual(recovery,['tool.format_retry','tool.format_synthesis']);
    });

    test(`${tag} chat can repair four malformed responses separated by fresh reads without replay`, async t => {
        const {calls, recovery} = await exercise(t, tag,
            [1, 2, 3, 'malformed', 4, 5, 6, 'malformed', 7, 'malformed', 8, 9, 10, 11, 12, 13, 'malformed']);
        assert.deepEqual(recovery, Array(4).fill('tool.format_retry'));
        if (tag === 'local') {
            assert.ok(calls[0].tools?.some(tool => tool.name === 'read_file'));
            assert.deepEqual(calls[4].tools, [], 'The first malformed native reply negotiates JSON proposals.');
        } else {
            assert.ok(JSON.stringify(calls[0].outputSchema).includes('read_file'));
        }
    });

    test(`${tag} chat after two consecutive format errors uses the five verified results for an answer only`, async t => {
        const {calls, recovery} = await exercise(t, tag, [1, 2, 3, 4, 5, 'malformed', 'malformed']);
        assert.deepEqual(recovery, ['tool.format_retry', 'tool.format_synthesis']);
        const last = calls.at(-1)!;
        assert.deepEqual(last.tools, []);
        if (tag === 'cloud') {
            assert.ok(last.outputSchema);
            const schema = {name:'recovery', parameters:last.outputSchema};
            validateActionArguments(schema, {answer});
            assert.throws(() => validateActionArguments(schema, {tool:'read_file', arguments:{path:file(1)}}));
        }
    });

    test(`${tag} chat rejects a further proposal during answer-only recovery without dispatching it`, async t => {
        const {recovery} = await exercise(t, tag, [1, 'malformed', 'malformed'], true);
        assert.deepEqual(recovery, ['tool.format_retry', 'tool.format_synthesis']);
    });

    test(`${tag} native argument corrections reset only with new successful observations`, async t => {
        const {calls, recovery} = await exercise(t, tag, [1, 'invalid', 2, 'invalid', 3, 'invalid', 4]);
        assert.deepEqual(recovery, Array(3).fill('tool.arguments_retry'));
        for (const call of calls) assert.ok(call.tools?.some(tool => tool.name === 'read_file'));
    });

    test(`${tag} native rejected arguments cannot replenish the retry budget`, async t => {
        const {calls, recovery} = await exercise(t, tag, [1, 'invalid', 'invalid', 'invalid']);
        assert.deepEqual(recovery, ['tool.arguments_retry', 'tool.arguments_retry', 'tool.format_synthesis']);
        assert.deepEqual(calls.at(-1)!.tools, []);
    });
}
