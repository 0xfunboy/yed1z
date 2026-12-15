import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AntigravityBackend } from '../src/adapters/vendor/backends/antigravity.ts';
import { runNativeAgent } from '../src/adapters/native.ts';
import type { RuntimeEvent } from '../src/adapters/types.ts';

test('Antigravity read-only rejects a writer fixture before process creation, including direct backend callers', async t => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'yed1z-agy-readonly-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const marker = path.join(cwd, 'unauthorized-write');
    const args = ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'written without request_permission')`];
    let approvals = 0;
    const common = { cwd, prompt: 'Inspect only', readOnly: true, signal: AbortSignal.timeout(3000), approve: async () => { approvals++; return false; }, onEvent: () => {} };
    await assert.rejects(new AntigravityBackend().run({ ...common, profile: { id: 'agy', label: 'fixture', backend: 'antigravity', model: 'current', command: process.execPath, args } } as any), { code: 'READ_ONLY_UNSUPPORTED' });
    await assert.rejects(runNativeAgent({ ...common, connection: { id: 'agy', label: 'fixture', kind: 'antigravity', command: process.execPath, args }, model: { id: 'current' } }), { code: 'READ_ONLY_UNSUPPORTED' });
    await assert.rejects(access(marker));
    assert.equal(approvals, 0);
});

test('Antigravity merges incremental tool reports by ACP call ID and exposes only reasoning activity', async t => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'yed1z-agy-tools-'));
    t.after(() => rm(cwd, { force: true, recursive: true }));
    t.mock.timers.enable({apis:['setTimeout']});
    const updates = [
        {sessionUpdate:'agent_thought_chunk',content:{type:'text',text:''}},
        {sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'PRIVATE-THOUGHT'}},
        {sessionUpdate:'tool_call',toolCallId:'one',title:'Read main.ts',kind:'read',locations:[{path:'main.ts'}]},
        {sessionUpdate:'tool_call_update',toolCallId:'one',status:'in_progress'},
        {sessionUpdate:'tool_call_update',toolCallId:'one',status:'completed',rawOutput:'PRIVATE-OUTPUT'},
        {sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Done'}},
    ];
    const script = `
const input = require('node:readline').createInterface({input:process.stdin});
const send = data => console.log(JSON.stringify({jsonrpc:'2.0',...data}));
input.on('line', line => {
    const {id,method} = JSON.parse(line);
    if (method === 'initialize') send({id,result:{protocolVersion:1}});
    if (method === 'session/new') send({id,result:{sessionId:'session'}});
    if (method === 'session/prompt') {
        for (const update of JSON.parse(process.argv[1])) send({method:'session/update',params:{sessionId:'session',update}});
        send({id,result:{stopReason:'end_turn'}});
    }
});`;
    const events: RuntimeEvent[] = [];
    let activity = 0;
    const result = await new AntigravityBackend({turnTimeoutMs:100}).run({
        onProgress: (...args) => {
            assert.equal(args.length,0);
            activity++;
            t.mock.timers.tick(80);
        },
        cwd, prompt:'Read main.ts.', readOnly:false, signal:AbortSignal.timeout(3000), approve:async () => false,
        profile:{id:'agy',name:'fixture',kind:'antigravity',model:'current',command:process.execPath,args:['-e',script,JSON.stringify(updates)]},
        onEvent:event => events.push(event),
    });
    assert.deepEqual(events.filter(event => event.type === 'tool').map(event => [event.actionId, event.action?.status]),
        [['one','pending'],['one','running'],['one','completed']]);
    assert.equal(activity,5);
    assert.equal(result.actions?.length, 1);
    assert.equal(result.actions[0].title, 'Read main.ts');
    assert.match(result.actions[0].detail ?? '', /main\.ts/);
    assert.equal(result.actions[0].status, 'completed');
    assert.equal(events.filter(event => event.type === 'reasoning').length, 1);
    assert(!JSON.stringify({result,events}).includes('PRIVATE-'));
});

test('Antigravity handles a fragmented verification banner as an account gate while preserving ordinary text', async t => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'yed1z-agy-verification-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const script = `
const input = require('node:readline').createInterface({ input: process.stdin });
const send = value => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\\n');
input.on('line', line => {
    const message = JSON.parse(line);
    const reply = result => send({ id: message.id, result });
    if (message.method === 'initialize') reply({ protocolVersion: 1 });
    if (message.method === 'session/new') reply({ sessionId: 'native' });
    if (message.method !== 'session/prompt') return;
    for (const text of ['\\n⚠\\uFE0F Verifi', 'cation Required', process.argv[1]]) {
        send({method:'session/update',params:{sessionId:'native',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
    }
    reply({ stopReason: 'end_turn' });
});`;
    const events: string[] = [];
    const run = (tail: string) => new AntigravityBackend().run({
        cwd, prompt: 'Explain account verification.', readOnly: false, signal: AbortSignal.timeout(3000), approve: async () => false,
        profile: { id: 'agy', name: 'fixture', kind: 'antigravity', model: 'current', command: process.execPath, args:['-e',script,tail] },
        onEvent: event => { if (event.type === 'text' && event.text) events.push(event.text); }
    });
    await assert.rejects(run('\n'), { code:'ANTIGRAVITY_VERIFICATION_REQUIRED' });
    assert.deepEqual(events, []);
    const result = await run(' can be an example label.');
    assert.match(result.text, /Verification Required can be an example label\./u);
    assert.equal(events.join(''), result.text);
});

test('Antigravity fences buffered updates and permissions at prompt completion or inactivity',async t=>{
    const cwd=await mkdtemp(path.join(tmpdir(),'yed1z-agy-boundary-'));
    t.after(()=>rm(cwd,{recursive:true,force:true}));
    t.mock.timers.enable({apis:['setTimeout']});
    const script=`
const input=require('node:readline').createInterface({input:process.stdin});
const frame=value=>JSON.stringify({jsonrpc:'2.0',...value})+'\\n';
const update=text=>frame({method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
input.on('line',line=>{
    const {id,method}=JSON.parse(line);
    if(method==='initialize')process.stdout.write(frame({id,result:{protocolVersion:1}}));
    if(method==='session/new')process.stdout.write(frame({id,result:{sessionId:'s'}}));
    if(method==='session/prompt')process.stdout.write(
        update('first')+frame({id,result:{stopReason:'end_turn'}})+update('LATE')+
        frame({id:'stale',method:'session/request_permission',params:{sessionId:'s',options:[{kind:'allow_once',optionId:'one'}]}}));
});`;
    const chunks:string[]=[];
    let approvals=0;
    const run=(advance:number)=>new AntigravityBackend({turnTimeoutMs:100}).run({
        cwd,prompt:'Explain',readOnly:false,signal:AbortSignal.timeout(3000),
        profile:{id:'agy',name:'fixture',kind:'antigravity',model:'current',command:process.execPath,args:['-e',script]},
        onProgress:()=>t.mock.timers.tick(advance),approve:async()=>{approvals++;return false;},
        onEvent:event=>{if(event.type==='text' && event.text)chunks.push(event.text);}
    });
    await assert.rejects(run(100),{name:'TimeoutError'});
    assert.deepEqual(chunks,[]);
    assert.equal((await run(10)).text,'first');
    assert.deepEqual(chunks,['first']);
    assert.equal(approvals,0);
});
