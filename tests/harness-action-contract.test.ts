import { replaceRunGrants } from '../src/run-access.ts';
import { createServer } from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Approval, Conversation, Evidence, ModelRoute, Project, Run } from '../src/contracts.ts';
import type { InferenceRequest, InferenceResult, ToolCall } from '../src/adapters/types.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { historicalWorkspaceInvocation, workspaceToolExcerpt } from '../src/shared/turn-trace.ts';
import { proposedCommand } from '../src/orchestration/workspace-tool-trace.ts';
import { chatPreview, nativePreamble, nativeUpdates } from '../src/orchestration/public-updates.ts';

test('live previews hide split progress notes and tool syntax, and discard pending text on withdrawal', async () => {
    const frames: unknown[]=[];
    for (const raw of [' Progress: reading a file','Aggiornamento: controllo','{"tool":"read_file"}',
        '<tool_call>{"name":"search_web"}</tool_call>', ' ```json\n{}\n```']) {
        const preview=chatPreview(delta=>frames.push(delta));
        for (const character of raw) preview.write(character);
        preview.stop();
    }
    assert.deepEqual(frames,[]);
    const preview=chatPreview((delta,offset,discard)=>frames.push([delta,offset,!!discard]));
    preview.write('Primo testo');
    preview.write(' in attesa');
    preview.stop(true);
    preview.stop(true);
    preview.write('tardivo');
    await new Promise(resolve=>setTimeout(resolve,60));
    assert.deepEqual(frames,[['Primo testo',0,false],['',0,true]]);
});
import { sha256 } from '../src/execution/workspace.ts';
import { now } from '../src/util.ts';

const response = (text: string, toolCalls: ToolCall[] = []): InferenceResult => ({
    text, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    usage: { inputTokens: 10, outputTokens: 10 },
    metrics: { totalMs: 1, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } },
    quota: { state: 'unknown', source: 'unknown', observedAt: now() },
});

async function eventually(predicate: () => boolean, timeout = 5000) {
    const deadline = Date.now() + timeout;
    while (!predicate()) {
        assert.ok(Date.now() < deadline, 'Expected durable run state did not appear.');
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

async function fixture(t: test.TestContext, complete: (request: InferenceRequest) => Promise<InferenceResult>, fallback=false) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-harness-contract-'));
    const workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    const config: Config = {
        ...defaultConfig(), port: 0, telemetryIntervalMs: 300000,
        providers: [{ id: 'contract-provider', label: 'Contract model', kind: 'openai-compatible',
            baseUrl: 'http://127.0.0.1:1/v1', enabled: true, nodeIds: [], resourceGroupIds: [],
            models: [{ model: 'contract-model', label: 'Contract model', contextWindow: 32768, capabilities: ['chat', 'tools'] }] }],
        targets: [{ id: 'contract-server', kind: 'local', nodeId: 'strix01', workspaceRoot: workspace,
            commands: [{ id: 'verify', label: 'Synthetic command', verification: true,
                argv: [process.execPath, '-e', 'require("node:fs").appendFileSync("command-proof.txt", "once\\n")'] },
            { id: 'reserved', label: 'Reserved controller', controllerOnly: true, argv: [process.execPath, '-e', 'process.exit(99)'] }] }],
    };
    if (fallback) config.providers.push({...config.providers[0],id:'secondary-provider',label:'Secondary'});
    const calls: InferenceRequest[] = [];
    const createApp = () => new Application({ directory: path.join(root, 'state'), config, complete: async request => {
        calls.push(request);
        return complete(request);
    } });
    let app=createApp();
    t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
    const owner = app.store.createUser('Harness operator', 'admin');
    const other = app.store.createUser('Other operator', 'admin');
    app.catalog.seed(owner.user);
    const route = app.catalog.models(owner.user).find(model=>model.providerId==='contract-provider') as ModelRoute;
    assert.ok(route);
    let port = await app.listen();
    const restart = async () => {
        await app.close();
        app=createApp();
        port=await app.listen();
    };
    const api = async (endpoint: string, body?: unknown, token = owner.token, method?: string) => {
        const reply = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
            method: method ?? (body === undefined ? 'GET' : 'POST'),
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: reply.status, data: await reply.json() };
    };
    const opened = await api('/api/workbench/servers/configured%3Acontract-server/conversations', { routeId: route.id, visibility: 'private' });
    assert.equal(opened.status, 201, JSON.stringify(opened.data));
    const conversation = opened.data.conversation as Conversation;
    const destination = conversationDestination(opened.data.project, conversation);
    const send = async (text: string, permissions = { write: false, commands: false, deploy: false }) => {
        const accepted = await api(`/api/conversations/${conversation.id}/messages`, {
            text, routeId: route.id, mode: 'chat', expectedWorkspace: destination,
            permissions,
            routing: fallback ? {strategy:'auto',fallbackRouteIds:app.catalog.models(owner.user).filter(m=>m.id!==route.id).map(m=>m.id)} :
                { strategy: 'pinned', fallbackRouteIds: [], automaticFallback: false },
        });
        assert.equal(accepted.status, 202, JSON.stringify(accepted.data));
        return accepted.data as Run;
    };
    const done = async (run: Run) => {
        await app.orchestrator.idle(run.id);
        return app.store.require<Run>('run', run.id);
    };
    const tools = (runId: string) => app.store.all<Evidence>('evidence').filter(item => item.runId === runId && item.kind === 'tool');
    return { workspace, get app() {return app;}, restart, calls, route, owner, other, conversation, destination, api, send, done, tools };
}

for(const approved of [false,true]) test(`HTTP ad-hoc terminal remains explicitly approved despite automatic grants: ${approved?'approve':'deny'}`,async t=>{
    const f=await fixture(t,async request=>request.messages.some(message=>message.role==='tool')
        ? response('Esito del comando registrato.')
        : response('',[{id:'controlled-process',name:'run_command',arguments:JSON.stringify({executable:process.execPath,args:['scripted-check.mjs']})}]));
    await writeFile(path.join(f.workspace,'scripted-check.mjs'),'import {appendFileSync} from "node:fs"; appendFileSync("process-proof.txt","once\\n"); console.log("verified");\n');
    const accepted=await f.send('Esegui node scripted-check.mjs',{write:true,commands:true,deploy:false});
    assert.equal(accepted.spec?.terminal,undefined,'An unregistered command goes through the authorized proposal loop, never a prose executor.');
    const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.id&&item.status==='pending');
    await eventually(()=>!!pending()||f.app.store.require<Run>('run',accepted.id).status==='failed');
    assert.ok(pending(),f.app.store.require<Run>('run',accepted.id).error);
    assert.match(pending()!.detail,/scripted-check\.mjs/);
    const proposal=f.app.store.require<Run>('run',accepted.id).tasks[0]!.actions![0]!;
    assert.equal(proposal.id,pending()!.operationId);
    assert.equal(proposal.status,'awaiting_approval');
    assert.equal(proposal.proposedCommand?.command,process.execPath + ' scripted-check.mjs');
    assert.equal(proposal.terminal,undefined);
    await assert.rejects(readFile(path.join(f.workspace,'process-proof.txt')),{code:'ENOENT'});
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved},f.other.token)).status,404);
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved})).status,200);
    const run=await f.done(accepted);
    const proof=f.tools(run.id).find(item=>item.title==='run_command');
    assert.ok(proof,run.error);
    assert.equal(run.tasks[0]!.actions![0]!.id,proposal.id);
    if(approved) {
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(await readFile(path.join(f.workspace,'process-proof.txt'),'utf8'),'once\n');
        assert.equal(proof.ok,true);
        assert.match(proof.output,/verified/);
    }else{
        assert.equal(proof.details?.denied,true);
        await assert.rejects(readFile(path.join(f.workspace,'process-proof.txt')),{code:'ENOENT'});
    }
    assert.equal(f.tools(run.id).filter(item=>item.title==='run_command').length,1);
    assert.equal(f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id&&event.type==='approval.granted'&&event.data?.source==='run-grant').length,0);
});

test('HTTP chat exposes the same authorized action registry for unrelated natural-language intents', async t => {
    const f = await fixture(t, async () => response('Ready.'));
    for (const text of ['Raccontami una storia breve.', 'Aiutami a capire il materiale disponibile.', 'Prepare the next step.']) {
        const run = await f.done(await f.send(text));
        assert.equal(run.status, 'succeeded', run.error);
    }
    const inventories = f.calls.map(call => call.tools?.map(tool => tool.name).sort());
    assert.equal(inventories.length, 3);
    assert.deepEqual(inventories[0], inventories[1]);
    assert.deepEqual(inventories[1], inventories[2]);
    for (const name of ['list_files', 'find_files', 'read_file', 'search_files', 'write_file', 'apply_patch', 'create_directory', 'run_command'])
        assert.ok(inventories[0]?.includes(name), `${name} must be available as a policy-controlled action.`);
    const recipeSchema = f.calls[0].tools!.find(tool => tool.name === 'run_command')!.parameters as { properties: { recipeId: { enum: string[] } } };
    assert.deepEqual(recipeSchema.properties.recipeId.enum, ['verify']);
});

test('manual chat executes a structured read with the bound path and byte hash, without approval', async t => {
    const f = await fixture(t, async request => request.messages.some(message => message.role === 'tool')
        ? response('Observed the synthetic text.')
        : response('', [{ id: 'read-observed', name: 'read_file', arguments: JSON.stringify({ path: 'observed.txt' }) }]));
    const content = 'Synthetic Unicode 東京\r\n';
    await writeFile(path.join(f.workspace, 'observed.txt'), content);
    const run = await f.done(await f.send('Verifica il materiale e dimmi cosa hai osservato.'));
    assert.equal(run.status, 'succeeded', run.error);
    const evidence = f.tools(run.id).find(item => item.title === 'read_file');
    assert.equal(evidence?.ok, true);
    assert.equal((evidence?.details as { sourceRead?: { sha256: string } })?.sourceRead?.sha256, sha256(Buffer.from(content)));
    assert.match(evidence?.output ?? '', /Synthetic Unicode 東京/);
    assert.equal(f.app.store.all<Approval>('approval').length, 0);
    assert.equal(run.spec?.serverScope?.serverId, f.destination.serverId);
});

test('older file receipts expose observed paths, excluding cursors and incomplete envelopes', () => {
    const raw = JSON.stringify({targetId:'private-id',entries:[{path:'src',kind:'directory'}],nextCursor:'opaque'});
    assert.deepEqual(workspaceToolExcerpt('list_files',raw), {output:'src/',outputTruncated:true});
    assert.deepEqual(workspaceToolExcerpt('list_files','notes.txt\nNext page cursor: opaque'), {output:'notes.txt',outputTruncated:true});
    assert.deepEqual(workspaceToolExcerpt('find_files','{"entries":[]}'), {output:'',outputTruncated:false});
    assert.equal(workspaceToolExcerpt('find_files',raw.slice(0,20)), undefined);
});

test('historical tool calls disclose recorded selectors only and keep gaps explicit', () => {
    assert.equal(historicalWorkspaceInvocation('find_files · defi'), 'find_files(query="defi", …)');
    assert.equal(historicalWorkspaceInvocation('list_files'), 'list_files(…)');
    assert.equal(historicalWorkspaceInvocation('list_files', {title:'list_files',output:'',
        details:{workspaceObservation:{kind:'list_files', directory:'src',nextCursor:'opaque'}}}), 'list_files(directory="src", …)');
    assert.equal(historicalWorkspaceInvocation('find_files · defi', {title:'find_files',
        output:'{"kind":"find_files","directory":".","query":"defi","workspacePath":"/private"}'}),
        'find_files(query="defi", directory=".", …)');
    assert.equal(historicalWorkspaceInvocation('read_file', {title:'read_file',output:'sensitive',
        details:{sourceRead:{path:'note.txt',first:1,last:3}}}), 'read_file(path="note.txt", …)');
    assert.equal(historicalWorkspaceInvocation('read_file', {title:'read_file',output:'',details:{actionRejected:true}}), undefined);
    assert.equal(historicalWorkspaceInvocation('run_command · verify'),undefined);
    assert.equal(historicalWorkspaceInvocation('search_files · Bearer private-token'), 'search_files(query="Bearer [redacted]", …)');
});

test('proposed commands retain argument boundaries, redact complete values and are never terminal receipts', () => {
    const proposal = proposedCommand({executable:'node',cwd:'foo',args:['my file.js','--token','a b','--password=three words here']},[]);
    assert.equal(proposal?.cwd,'foo');
    assert.match(proposal!.command,/^node "my file\.js" --token \[redacted\]/);
    assert.doesNotMatch(proposal!.command,/a b|three|words|here/);
    assert.deepEqual(Object.keys(proposal!).sort(), ['command','cwd']);
    assert.equal(proposedCommand({recipeId:'missing'},[]),undefined);
});

test('native tool progress stays with the first observed call, distinct from private fields, history and the answer', async t => {
    const note = 'Leggo le specifiche per verificare le dipendenze.';
    const f = await fixture(t,async request => {
        const results = request.messages.filter(message=>message.role === 'tool');
        if (!results.length) {
            assert.ok(request.messages.some(m=>m.content.includes('Progress: ')));
            request.onReasoning?.('PRIVATE');
            request.onText('Progress: ' + note);
            return response('<think>PRIVATE</think>Progress: ' + note,[
                {id:'one',name:'read_file',arguments:'{"path":"spec.md"}'},
                {id:'two',name:'list_files',arguments:'{}'},
            ]);
        }
        assert.ok(!JSON.stringify(request.messages).includes(note));
        if (results.length === 2) {
            request.onReasoningSummary?.({source:'provider-public',text:'Ora controllo il progetto.',truncated:false});
            return response('UNLABELLED',[{id:'three',name:'find_files',arguments:'{"query":"spec"}'}]);
        }
        return {...response('Verifica conclusa.'),reasoningSummary:{source:'provider-public',text:'Confronto i risultati.',truncated:false}};
    });
    await writeFile(path.join(f.workspace,'spec.md'),'Documento');
    const run = await f.done(await f.send('Verifica le dipendenze della cartella e i documenti disponibili.'));
    assert.equal(run.status,'succeeded',run.error);
    const persisted = await f.api('/api/conversations/' + f.conversation.id + '/window');
    const message = persisted.data.messages.at(-1);
    assert.deepEqual(message.actions.map((a:{publicUpdate?:string})=>a.publicUpdate),[note,undefined,undefined]);
    assert.equal(message.actions[2].progressOffset,'Ora controllo il progetto.'.length);
    assert.equal(message.reasoningSummary.text,'Ora controllo il progetto.\n\nConfronto i risultati.');
    assert.equal(message.text,'Verifica conclusa.');
    assert.doesNotMatch(JSON.stringify(message),/PRIVATE|UNLABELLED/);
});

for (const home of [false,true]) test('native tool rounds stay in the steps during streaming and after reload · '+(home?'server home':'workspace actions'),async t=>{
    const frames:Record<string,unknown>[]=[];
    const note='Controllo il progetto in `ArtLocal/`.';
    const introduction='Ora preparo la scena.';
    const labels=['Verifico `game.txt`.','Controllo le cartelle.'];
    const final='Verifica completata.\n\nProgress: esempio letterale nella risposta.';
    const f=await fixture(t,async request=>{
        const count=request.messages.filter(m=>m.role==='tool').length;
        if(!count){
            request.onText(note);
            request.onToolDelta?.({index:0,id:'one',function:{name:'list_files'}});
            return response('<think>PRIVATE</think>'+note+'\n\n',[{id:'one',name:'list_files',arguments:'{}'}]);
        }
        if(count===1){
            request.onReasoning?.('PRIVATE');
            request.onText(introduction+'\nPro');
            request.onText('gress: '+labels[0]+'\nProgress: '+labels[1]);
            return response(introduction+'\nProgress: '+labels[0]+'\nProgress: '+labels[1],[
                {id:'two',name:'read_file',arguments:'{"path":"game.txt"}'},
                {id:'three',name:'list_files',arguments:'{}'},
            ]);
        }
        request.onText(final);
        return response(final);
    });
    if(!home){
        // A linked folder, like an editor chat, offers workspace actions
        // without enabling server-wide inspection for every question.
        const project=f.app.store.require<Project>('project',f.conversation.projectId);
        f.app.store.put('project',{...project,serverConversationHome:undefined});
    }
    await writeFile(path.join(f.workspace,'game.txt'),'Game');
    f.app.store.events.on('event',event=>{if(event.type==='message.delta')frames.push(event.data);});
    const run=await f.done(await f.send('Come procede il lavoro?'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.spec?.workspaceActions,true);
    assert.equal(run.spec?.workspaceInspection,undefined);
    assert.equal(run.tasks[0].output,final);
    const saved=(await f.api('/api/conversations/'+f.conversation.id+'/window')).data.messages.at(-1);
    assert.equal(saved.text,final);
    assert.deepEqual(saved.actions.map((a:{publicUpdate?:string})=>a.publicUpdate),
        ['Controllo il progetto in ArtLocal/.',introduction+'\nVerifico game.txt.',labels[1]]);
    assert.deepEqual(frames.filter(frame=>!frame.preview && !frame.discardPreview).map(frame=>frame.delta),[final]);
    assert.equal(frames.at(-1)?.committed,true);
    assert.doesNotMatch(JSON.stringify(frames),/PRIVATE|Ora preparo la scena/u);
    assert.doesNotMatch(JSON.stringify(saved),/PRIVATE/u);
});

test('a stream interruption after a native read keeps its note and never checkpoints an unfinished tool preamble',async t=>{
    const note='Controllo la funzione `_begin_turn()`.';
    const f=await fixture(t,async request=>{
        if(!request.messages.some(m=>m.role==='tool')){
            request.onText(note);
            return response(note,[{id:'one',name:'list_files',arguments:'{}'}]);
        }
        assert.ok(request.messages.some(m=>m.role==='assistant' && m.content===note));
        request.onText('Apro il file.');
        request.onToolDelta?.({index:0,id:'two',function:{name:'read_file'}});
        throw new Error('Stream closed');
    });
    const project=f.app.store.require<Project>('project',f.conversation.projectId);
    f.app.store.put('project',{...project,serverConversationHome:undefined});
    const run=await f.done(await f.send('Come procede il lavoro?'));
    assert.notEqual(run.status,'succeeded');
    assert.match(run.error ?? '',/Stream closed/u);
    assert.equal(run.tasks[0].output ?? '','');
    const saved=(await f.api('/api/conversations/'+f.conversation.id+'/window')).data.messages.at(-1);
    assert.deepEqual(saved.actions.map((a:{publicUpdate?:string})=>a.publicUpdate),['Controllo la funzione _begin_turn().']);
    assert.doesNotMatch(saved.text,/Controllo la funzione|Apro il file/u);
});

test('a native batch saves a separate public update per action and keeps all updates out of the next prompt',async t=>{
    const notes=[
        'Cerco le regole del progetto nella guida. Verifico se indica come avviare i test.',
        'Controllo quali moduli sono presenti nella cartella. Posso così confrontare i nomi reali con gli esempi della guida.',
    ];
    const f=await fixture(t,async request=>{
        if(request.messages.some(m=>m.role==='tool')){
            for(const note of notes) assert.ok(!JSON.stringify(request.messages).includes(note));
            return response('Ho verificato la cartella.');
        }
        return response('Progress: '+notes[0]+'\r\nAggiornamento: '+notes[1],[
            {id:'read',name:'read_file',arguments:'{"path":"spec.md"}'},
            {id:'list',name:'list_files',arguments:'{}'},
        ]);
    });
    await writeFile(path.join(f.workspace,'spec.md'),'Documento');
    const run=await f.done(await f.send('Verifica le dipendenze della cartella e i documenti disponibili.'));
    assert.equal(run.status,'succeeded',run.error);
    const window=await f.api('/api/conversations/'+f.conversation.id+'/window');
    const message=window.data.messages.at(-1);
    assert.deepEqual(message.actions.map((a:{publicUpdate?:string})=>a.publicUpdate),notes);
    assert.equal(message.text,'Ho verificato la cartella.');
});

test('public notes never drift across ambiguous, duplicated, sensitive or substituted native calls',()=>{
    const calls=['one','two','three'].map(id=>({id,name:'list_files',arguments:'{}'}));
    const lines='Progress: First.\nProgress: Bearer SECRET\nProgress: Last.';
    assert.deepEqual([...nativeUpdates(lines,calls)!],[['one','First.'],['three','Last.']]);
    assert.equal(nativeUpdates(lines,calls.slice(1))?.size,0);
    assert.equal(nativeUpdates(lines,[calls[0],calls[0],calls[1]])?.size,0);
    assert.equal(nativeUpdates('Progress: Read.\nUNLABELLED',calls.slice(1))?.size,0);
    assert.equal(nativeUpdates('Progress: Read.',calls)?.get('replacement'),undefined);
    assert.equal(nativeUpdates('Progress: First.\nProgress: Second.',calls.slice(0,1))?.get('one'),'First.\nSecond.');
    assert.equal(nativeUpdates('Unlabelled',calls),undefined);
});

test('split public progress prefixes stay out of speculative previews and interrupted answers',()=>{
    for (const prefix of ['Progress: ','Aggiornamento: ']) {
        const frames:string[]=[];
        const preview=chatPreview((chunk,_offset,discard)=>discard ? frames.splice(0) : frames.push(chunk));
        for(const char of 'Guardo il progetto.\n'+prefix+'Read the tests.')preview.write(char);
        assert.equal(preview.interrupted(),'');
        assert.deepEqual(frames,[]);
    }
    const chunks:string[]=[];
    const preview=chatPreview(chunk=>chunks.push(chunk));
    preview.write('Pro');preview.write('getto pronto.');
    assert.equal(preview.interrupted(),'Progetto pronto.');
    preview.stop(true);
    assert.equal(preview.interrupted(),'');
    for (const suffix of ['<tool_call>', '<tool_call>{}</tool_call>']) {
        const proposal=chatPreview(()=>{});
        proposal.write('Leggo il file.\n'+suffix);
        assert.equal(proposal.interrupted(),'');
        proposal.stop(true);
    }
});

test('native assistant introductions never shift ambiguous notes or expose restricted fields',()=>{
    const calls=['one','two'].map(id=>({id,name:'list_files',arguments:'{}'}));
    for (const line of ['Bearer PRIVATE','<think>PRIVATE</think>','{"tool":"PRIVATE"}','secret=PRIVATE','x'.repeat(2049),
        'API `token`=`PRIVATE`', 'Bearer `PRIVATE`', '~~~js\nPRIVATE\n~~~', '```PRIVATE```', '`run something`'])
        assert.equal(nativePreamble(line,calls),undefined);
    assert.equal(nativePreamble('Controllo.',[calls[0],calls[0]]),undefined);
    assert.equal(nativePreamble('Controllo.\nProgress: A.\nProgress: B.\nProgress: C.',calls)?.size,0);
    assert.deepEqual([...nativePreamble('Controllo.',calls)!],[['one','Controllo.']]);
});

test('chat records ordered, bounded display receipts without copying envelopes, hidden paths or credentials', async t => {
    const first = 'Cerco la cartella.';
    const second = 'Leggo il file.';
    const f = await fixture(t, async request => {
        const replies = request.messages.filter(message => message.role === 'tool').length;
        if (replies === 0) return {...response('', [
            {id:'list', name:'list_files', arguments:'{"directory":"src"}'},
            {id:'find', name:'find_files', arguments:'{"query":"note","directory":"src"}'},
        ]), reasoningSummary:{source:'codex', text:first, truncated:false}};
        if (replies === 2) return {...response('', [
            {id:'read', name:'read_file', arguments:'{"path":"src/note.txt","startLine":2,"endLine":3}'},
            {id:'match', name:'search_files', arguments:'{"query":"Bearer sensitive-value","directory":"src"}'},
        ]), reasoningSummary:{source:'codex', text:second, truncated:false}};
        return response('Ricerca completata.');
    });
    await mkdir(path.join(f.workspace, 'src'));
    await writeFile(path.join(f.workspace,'src','.env'), 'NEVER_DISPLAY');
    await writeFile(path.join(f.workspace,'src','note.txt'),
        'omitted line\n{"token":"private-value"} Bearer sensitive-value\n' + 'x'.repeat(2200));
    const run = await f.done(await f.send('Verifica il materiale e dimmi cosa hai osservato.'));
    assert.equal(run.status, 'succeeded', run.error);
    const actions = run.tasks[0]!.actions!;
    const persisted = await f.api('/api/conversations/' + f.conversation.id + '/window');
    assert.deepEqual(persisted.data.messages.at(-1).actions, actions);
    assert.ok(actions.every(action => action.id?.startsWith('act_')));
    assert.equal(new Set(actions.map(action => action.id)).size,4);
    assert.deepEqual(actions.map(action => action.progressOffset), [first.length, first.length,
        first.length + second.length + 2, first.length + second.length + 2]);
    assert.deepEqual(actions.map(action => action.invocation), [
        'list_files(directory="src")', 'find_files(query="note", directory="src")',
        'read_file(path="src/note.txt", startLine=2, endLine=3)',
        'search_files(query="Bearer [redacted]", directory="src")',
    ]);
    assert.equal(actions[0]!.output,'src/note.txt');
    assert.equal(actions[1]!.output,'src/note.txt');
    assert.deepEqual(actions.map(action=>action.observation), [
        // The authorized listing omitted the protected file, the targeted find was complete.
        {entries:1,partial:true},{entries:1,partial:false},{firstLine:2,lastLine:3,totalLines:3},{matches:1,partial:false}
    ]);
    assert.equal(actions[2]!.output?.length, 2048);
    assert.equal(actions[2]!.outputTruncated, true);
    assert.match(actions[3]!.output!, /src\/note\.txt:2:/);
    assert.doesNotMatch(JSON.stringify(actions), /private-value|sensitive-value|omitted line|\.env|workspacePath|targetId|nextCursor/);
    assert.match(f.tools(run.id).find(item => item.title === 'read_file')!.output, /private-value/);
});

for (const approved of [false,true]) test('chat distinguishes command denial from a recorded nonzero exit, approved=' + approved, async t => {
    const f = await fixture(t, async request => request.messages.some(message => message.role === 'tool')
        ? response('Esito osservato.')
        : response('', [{id:'check', name:'run_command', arguments:'{"recipeId":"check-exit"}'}]));
    f.app.config.targets[0].commands.push({id:'check-exit',label:'Fixture check',
        argv:[process.execPath,'-e','console.log("observed");process.exitCode=7']});
    const accepted = await f.send('Verifica il materiale e dimmi cosa hai osservato.');
    const pending = () => f.app.store.all<Approval>('approval').find(item => item.runId === accepted.id && item.status === 'pending');
    await eventually(() => !!pending());
    const action = f.app.store.require<Run>('run', accepted.id).tasks[0]!.actions![0]!;
    assert.equal(action.invocation,'run_command(recipeId="check-exit")');
    assert.equal(action.id,pending()!.operationId);
    assert.equal(action.status,'awaiting_approval');
    assert.match(action.proposedCommand!.command,/process\.exitCode=7/);
    assert.equal(action.terminal,undefined);
    assert.equal((await f.api('/api/approvals/' + pending()!.id, {approved})).status,200);
    const run = await f.done(accepted);
    const recorded = run.tasks[0]!.actions![0]!;
    assert.equal(recorded.id,action.id);
    assert.equal(recorded.status, approved ? 'failed' : 'denied');
    if (approved) {
        assert.equal(recorded.proposedCommand,undefined);
        assert.equal(recorded.terminal!.command,action.proposedCommand!.command);
        assert.match(recorded.terminal!.command,/process\.exitCode=7/);
        assert.equal(recorded.terminal!.exitCode,7);
        assert.equal(recorded.terminal!.output,'observed\n');
    } else {
        assert.deepEqual(recorded.proposedCommand,action.proposedCommand);
        assert.equal(recorded.terminal,undefined);
        assert.match(recorded.output!, /denied/i);
    }
});

test('manual write remains a proposal and another operator cannot approve a private conversation', async t => {
    const f = await fixture(t, async request => request.messages.some(message => message.role === 'tool')
        ? response('The decision was observed.')
        : response('', [{ id: 'propose-file', name: 'write_file', arguments: JSON.stringify({ path: 'proposed.txt', content: 'exact approved bytes\n' }) }]));
    const accepted = await f.send('Procedi con il prossimo cambiamento.');
    const pending = () => f.app.store.all<Approval>('approval').find(item => item.runId === accepted.id && item.status === 'pending');
    await eventually(() => Boolean(pending()) || f.app.store.require<Run>('run', accepted.id).status === 'failed');
    assert.ok(pending(), f.app.store.require<Run>('run', accepted.id).error);
    const proposal = pending()!;
    assert.equal(proposal.kind, 'write');
    assert.match(proposal.detail, /proposed\.txt/);
    assert.ok(proposal.detail.endsWith('exact approved bytes\n'));
    await assert.rejects(readFile(path.join(f.workspace, 'proposed.txt')), { code: 'ENOENT' });
    const unauthorized = await f.api(`/api/approvals/${proposal.id}`, { approved: true }, f.other.token);
    assert.ok([403, 404].includes(unauthorized.status), JSON.stringify(unauthorized.data));
    assert.equal(pending()?.id, proposal.id);
    assert.equal((await f.api(`/api/approvals/${proposal.id}`, { approved: false })).status, 200);
    const run = await f.done(accepted);
    assert.equal(run.tasks[0]?.actions?.[0]?.invocation, 'write_file(path="proposed.txt", …)');
    assert.doesNotMatch(JSON.stringify(run.tasks[0]?.actions), /exact approved bytes/);
    await assert.rejects(readFile(path.join(f.workspace, 'proposed.txt')), { code: 'ENOENT' });
    assert.ok(f.tools(accepted.id).some(item => item.title === 'write_file' && !item.ok));
});

test('an explicit workspace change cannot finish from invented success or a fabricated pending receipt',async t=>{
    const f=await fixture(t,async()=>response('Proposta inviata. Ricevuta ev_'+'a'.repeat(32)+'. In attesa della tua approvazione.'));
    const run=await f.done(await f.send('Crea un file nel workspace con il contenuto concordato.'));
    assert.equal(run.status,'failed');
    assert.match(run.error ?? '',/non ha una ricevuta di esecuzione riuscita/);
    assert.equal(f.calls.length,2,'Only one bounded completion repair is allowed.');
    assert.equal(f.tools(run.id).length,0,'A completion check must not invent a tool receipt.');
    assert.equal(f.app.store.all<Approval>('approval').length,0);
    assert.ok(f.calls[1].messages.some(message=>message.content.includes('COMPLETION NOT OBSERVED')));
    const protocol=f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id&&event.type==='inference.protocol_observed');
    assert.equal(protocol.length,2);
    for(const event of protocol) assert.deepEqual(event.data,{transport:'native-tools',format:'valid',proposalCount:0,finalAnswerOnly:true});
});

test('a read receipt cannot fulfill a requested workspace mutation',async t=>{
    const f=await fixture(t,async request=>request.messages.some(message=>message.role==='tool')
        ? response('Modifica completata.')
        : response('',[{id:'read-only-proof',name:'read_file',arguments:'{"path":"observed.txt"}'}]));
    await writeFile(path.join(f.workspace,'observed.txt'),'unchanged');
    const run=await f.done(await f.send('Modifica il file observed.txt nel workspace.'));
    assert.equal(run.status,'failed');
    assert.equal(f.calls.length,3);
    assert.equal(await readFile(path.join(f.workspace,'observed.txt'),'utf8'),'unchanged');
    assert.deepEqual(f.tools(run.id).map(item=>[item.title,item.ok]),[['read_file',true]]);
});

for(const bridge of [false,true]) test(`completion repair accepts a real ${bridge ? 'JSON bridge' : 'native'} proposal and waits for approval`,async t=>{
    const proposal={name:'write_file',arguments:JSON.stringify({path:'corrected.txt',content:'Corrected exact bytes.\n'})};
    const f=await fixture(t,async request=>{
        if(request.messages.some(message=>message.role==='tool'||message.content.includes('"workspaceResult"')))
            return response(bridge ? JSON.stringify({answer:'Modifica verificata.'}) : 'Modifica verificata.');
        if(request.messages.some(message=>message.content.includes('COMPLETION NOT OBSERVED')))
            return bridge ? response(JSON.stringify({tool:proposal.name,arguments:JSON.parse(proposal.arguments)}))
                : response('',[{...proposal,id:'corrected-proposal'}]);
        return response('Modifica completata senza una chiamata.');
    });
    if(bridge) f.app.store.put('model',{...f.route,capabilities:['chat']});
    const accepted=await f.send('Crea il file corrected.txt nel workspace.');
    const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.id&&item.status==='pending');
    await eventually(()=>!!pending()||f.app.store.require<Run>('run',accepted.id).status==='failed');
    assert.ok(pending(),f.app.store.require<Run>('run',accepted.id).error);
    await assert.rejects(readFile(path.join(f.workspace,'corrected.txt')),{code:'ENOENT'});
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
    const run=await f.done(accepted);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(await readFile(path.join(f.workspace,'corrected.txt'),'utf8'),'Corrected exact bytes.\n');
    assert.equal(f.tools(run.id).filter(item=>item.title==='write_file'&&item.ok).length,1);
    assert.equal(f.calls.length,3);
    const protocol=f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id&&event.type==='inference.protocol_observed');
    assert.deepEqual(protocol.map(event=>event.data?.proposalCount),[0,1,0]);
    assert.deepEqual(protocol[1].data,{transport:bridge?'json-proposals':'native-tools',format:'valid',proposalCount:1,finalAnswerOnly:false});
    assert.equal(protocol.length,f.calls.length,'Approval replay must not be recorded as another model response.');
});

test('a denied write cannot become completion and is never retried by the final-answer repair',async t=>{
    const f=await fixture(t,async request=>request.messages.some(message=>message.role==='tool')
        ? response('Scrittura completata.')
        : response('',[{id:'denied-proposal',name:'write_file',arguments:'{"path":"denied.txt","content":"must not appear"}'}]));
    const accepted=await f.send('Crea il file denied.txt nel workspace.');
    const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.id&&item.status==='pending');
    await eventually(()=>!!pending());
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved:false})).status,200);
    const run=await f.done(accepted);
    assert.equal(run.status,'failed');
    assert.equal(f.calls.length,2);
    assert.equal(f.tools(run.id).length,1);
    assert.equal(f.tools(run.id)[0].details?.denied,true);
    await assert.rejects(readFile(path.join(f.workspace,'denied.txt')),{code:'ENOENT'});
});

test('a successful effect is preserved when a final response invents a receipt, without replay',async t=>{
    const f=await fixture(t,async request=>request.messages.some(message=>message.role==='tool')
        ? response('Ricevuta operativa ev_'+'f'.repeat(32))
        : response('',[{id:'real-proposal',name:'write_file',arguments:'{"path":"real.txt","content":"one real effect"}'}]));
    const accepted=await f.send('Crea il file real.txt nel workspace.');
    const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.id&&item.status==='pending');
    await eventually(()=>!!pending());
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
    const run=await f.done(accepted);
    assert.equal(run.status,'failed');
    assert.match(run.error ?? '',/ricevuta non osservata/);
    assert.equal(f.calls.length,2);
    assert.equal(await readFile(path.join(f.workspace,'real.txt'),'utf8'),'one real effect');
    assert.equal(f.tools(run.id).filter(item=>item.ok).length,1);
});

test('a new user request after a denied turn can repair its missing proposal and obtain a fresh approval',async t=>{
    let revision=0,previousReceipt='';
    const f=await fixture(t,async request=>{
        const observed=request.messages.some(message=>message.role==='tool');
        if(observed) return response(revision ? 'Nuova modifica verificata; precedente diniego: `'+previousReceipt+'`.' : 'La proposta non è stata approvata.');
        if(revision && !request.messages.some(message=>message.content.includes('COMPLETION NOT OBSERVED')))
            return response('La nuova proposta è pronta.');
        return response('',[{id:'revision-'+revision,name:'write_file',arguments:JSON.stringify({path:'revision.txt',content:revision ? 'new approved bytes\n' : 'old denied bytes'})}]);
    });
    const pending=(id:string)=>f.app.store.all<Approval>('approval').find(item=>item.runId===id&&item.status==='pending');
    const first=await f.send('Crea il file revision.txt nel workspace.');
    await eventually(()=>!!pending(first.id));
    const denied=pending(first.id)!;
    assert.equal((await f.api('/api/approvals/'+denied.id,{approved:false})).status,200);
    const deniedRun=await f.done(first);
    assert.equal(deniedRun.status,'failed');
    previousReceipt=f.tools(first.id)[0].id;
    await assert.rejects(readFile(path.join(f.workspace,'revision.txt')),{code:'ENOENT'});
    revision=1;
    const correction=await f.send('La proposta precedente è stata rifiutata. Crea ora il file revision.txt con i nuovi byte concordati e attendi la mia approvazione.');
    await eventually(()=>!!pending(correction.id)||f.app.store.require<Run>('run',correction.id).status==='failed');
    const corrected=pending(correction.id);
    assert.ok(corrected,f.app.store.require<Run>('run',correction.id).error);
    assert.notEqual(corrected.id,denied.id);
    assert.notEqual(corrected.digest,denied.digest);
    assert.equal((await f.api('/api/approvals/'+corrected.id,{approved:true})).status,200);
    const run=await f.done(correction);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(await readFile(path.join(f.workspace,'revision.txt'),'utf8'),'new approved bytes\n');
    assert.equal(f.calls.length,5,'Denied turn has two calls; the new turn has one bounded repair then the actual result.');
    assert.equal(f.tools(first.id).filter(item=>item.ok).length,0);
    assert.equal(f.tools(correction.id).filter(item=>item.ok&&item.title==='write_file').length,1);
});

test('a confirmed sandbox timeout preserves partial output and continues the HTTP turn without approval or replay', {skip: process.platform !== 'linux', timeout: 30000}, async t=>{
    const command=(id:string,timeoutMs:number)=>response('',[{id,name:'run_command',arguments:JSON.stringify({
        executable:'node',args:['check.cjs'],cwd:'project',timeoutMs,
    })}]);
    let step=0;
    const f=await fixture(t,async()=>{
        switch (++step) {
            case 1:return command('slow-check',1500);
            case 2:return response('',[{id:'verify',name:'read_file',arguments:'{"path":"project/proof.txt"}'}]);
            case 3:return command('same-check',2500);
            case 4:return response('Verifica interrotta per timeout. Ho controllato il file scritto prima dello stop.');
            default:return response('Pronto.');
        }
    });
    await mkdir(path.join(f.workspace,'project'));
    await writeFile(path.join(f.workspace,'project/check.cjs'),
        'require("node:fs").appendFileSync("proof.txt","once\\n");console.log("partial-marker");setInterval(()=>{},1000);');
    const base='/api/conversations/'+f.conversation.id;
    const issued=await f.api(base+'/full-access',{expectedWorkspace:f.destination,confirm:true,durationMinutes:60});
    assert.equal(issued.status,200,JSON.stringify(issued.data));
    const start=await f.api(base+'/messages',{text:'Controlla il progetto e riferisci il risultato.',mode:'chat',
        routeId:f.route.id,permissions:{write:true,commands:true},expectedWorkspace:f.destination,fullAccessGrantId:issued.data.grant.id});
    assert.equal(start.status,202,JSON.stringify(start.data));
    const run=await f.done(start.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.operations?.length,1);
    assert.equal(run.operations[0]?.state,'failed');
    assert.equal(run.operations[0]?.fullAccessApproved,true);
    assert.equal(run.operations[0]?.reconciliation,undefined);
    const action=run.tasks[0]!.actions!.find(a=>a.id===run.operations![0]!.id);
    assert.equal(action?.status,'failed');
    assert.equal(action.terminal?.interruption,'timeout');
    assert.equal(action.terminal.sandboxStopConfirmed,true);
    assert.equal(action.terminal.outputTruncated,true);
    assert.match(action.terminal.output??'',/partial-marker/);
    assert.equal(f.app.store.all<Approval>('approval').filter(a=>a.runId===run.id).length,0);
    const proof=f.tools(run.id);
    assert.equal(proof.filter(e=>e.title==='run_command').length,1);
    assert.match(proof.find(e=>e.title==='read_file' && e.ok)?.output??'',/once/);
    assert.equal(await readFile(path.join(f.workspace,'project/proof.txt'),'utf8'),'once\n');
    assert.equal(f.calls.length,4);
    const receipt=JSON.parse(f.calls[1].messages.find(m=>m.role==='tool' && m.toolCallId==='slow-check')!.content);
    assert.equal(receipt.ok,false);
    assert.equal(receipt.timedOut,true);
    assert.equal(receipt.sandboxStopConfirmed,true);
    assert.equal(receipt.outputPartial,true);
    assert.match(receipt.output,/partial-marker/);
    assert.equal(receipt.evidenceId,action.evidenceId);
    const retry=JSON.parse(f.calls[3].messages.find(m=>m.role==='tool' && m.toolCallId==='same-check')!.content);
    assert.equal(retry.notRepeated,true);
    assert.equal(retry.evidenceId,action.evidenceId);
    const next=await f.done(await f.send('Sei pronto?'));
    assert.equal(next.status,'succeeded',next.error);
});

test('a command timeout retains an uncertain effect and never triggers completion repair or replay',async t=>{
    const f=await fixture(t,async()=>response('',[{id:'uncertain-command',name:'run_command',arguments:'{"recipeId":"bounded-timeout"}'}]));
    f.app.config.targets[0].commands.push({id:'bounded-timeout',label:'Bounded timeout',timeoutMs:500,
        argv:[process.execPath,'-e','require("node:fs").appendFileSync("uncertain.txt","once\\n");setInterval(()=>{},1000)']});
    const accepted=await f.send('Crea un file nel workspace con la ricetta configurata.');
    const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.id&&item.status==='pending');
    await eventually(()=>!!pending());
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
    const run=await f.done(accepted);
    assert.notEqual(run.status,'succeeded');
    assert.equal(run.operations?.[0]?.state,'uncertain');
    assert.equal(run.tasks[0]?.actions?.[0]?.status,'uncertain');
    assert.equal(f.calls.length,1);
    assert.equal(await readFile(path.join(f.workspace,'uncertain.txt'),'utf8'),'once\n');
    assert.equal(f.app.store.all<Approval>('approval').filter(item=>item.runId===run.id).length,1);
});

for (const [label, args] of [
    ['unknown property', { path: 'observed.txt', authority: 'admin' }],
    ['wrong integer type', { path: 'observed.txt', startLine: '1' }],
    ['integer below minimum', { path: 'observed.txt', startLine: 0 }],
] as const) test(`HTTP tool arguments reject ${label} before filesystem dispatch`, async t => {
    const f = await fixture(t, async request => request.messages.some(message => message.role === 'tool')
        ? response('Invalid arguments were rejected.')
        : response('', [{ id: 'invalid-read', name: 'read_file', arguments: JSON.stringify(args) }]));
    await writeFile(path.join(f.workspace, 'observed.txt'), 'MUST_NOT_REACH_TOOL_OUTPUT');
    const accepted = await f.send('Procedi al controllo successivo.');
    await f.done(accepted);
    const evidence = f.tools(accepted.id).filter(item => item.title === 'read_file');
    assert.equal(evidence.length, 1);
    assert.equal(evidence[0].ok, false);
    assert.doesNotMatch(evidence[0].output ?? '', /MUST_NOT_REACH_TOOL_OUTPUT/);
    assert.equal(evidence[0].details?.sourceRead, undefined);
    assert.equal(f.app.store.all<Approval>('approval').length, 0);
});

test('one invalid call rejects the complete batch before the valid first write can request approval', async t => {
    const f = await fixture(t, async request => request.messages.some(message => message.role === 'tool')
        ? response('The entire invalid batch was rejected.')
        : response('', [
            { id: 'valid-write', name: 'write_file', arguments: JSON.stringify({ path: 'must-not-exist.txt', content: 'must not be applied' }) },
            { id: 'invalid-read', name: 'read_file', arguments: JSON.stringify({ path: 'observed.txt', startLine: '2' }) },
        ]));
    await writeFile(path.join(f.workspace, 'observed.txt'), 'MUST_NOT_REACH_TOOL_OUTPUT');
    const accepted = await f.send('Applica il prossimo passo concordato.');
    await f.done(accepted);
    await assert.rejects(readFile(path.join(f.workspace, 'must-not-exist.txt')), { code: 'ENOENT' });
    assert.equal(f.app.store.all<Approval>('approval').length, 0);
    const evidence = f.tools(accepted.id);
    assert.equal(evidence.length, 2);
    assert.ok(evidence.every(item => !item.ok));
    assert.ok(evidence.every(item => !item.output.includes('MUST_NOT_REACH_TOOL_OUTPUT')));
    assert.deepEqual(evidence.map(item => item.details?.callId).sort(), ['invalid-read', 'valid-write']);
    assert.ok(evidence.every(item => JSON.parse(item.output).code === 'ACTION_ARGUMENTS_INVALID' && JSON.parse(item.output).executed === false));
});

for (const bridge of [false,true]) test(`an incomplete pair never publishes a false completion, bridge=${bridge}`,async t=>{
    const f=await fixture(t,async request=>{
        const proposed={path:'alfa.txt',content:'one approved effect'};
        if(request.messages.some(m=>m.role==='tool'||m.content.includes('"workspaceResult"'))){
            const answer='Ho creato entrambi i file alfa.txt e beta.txt.';
            return response(bridge ? JSON.stringify({answer}) : answer);
        }
        return bridge ? response(JSON.stringify({tool:'write_file',arguments:proposed}))
            : response('',[{id:'one-file',name:'write_file',arguments:JSON.stringify(proposed)}]);
    });
    if(bridge) f.app.store.put('model',{...f.route,capabilities:['chat']});
    const accepted=await f.send('Crea i due file alfa.txt e beta.txt nel workspace.');
    const pending=()=>f.app.store.all<Approval>('approval').find(item=>item.runId===accepted.id && item.status==='pending');
    await eventually(()=>!!pending());
    assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
    const run=await f.done(accepted);
    const reply=f.app.store.require<Conversation>('conversation',f.conversation.id).messages.at(-1)!;
    assert.equal(run.status,'failed');
    assert.equal(run.errorCode,'WORKSPACE_ACTION_PARTIAL');
    assert.equal(reply.status,'error');
    assert.match(reply.text,/Consegna parziale.*beta\.txt/);
    assert.doesNotMatch(reply.text,/entrambi/);
    assert.equal(run.operations?.length,1);
    assert.equal(run.operations?.[0].state,'succeeded');
    assert.equal(f.calls.length,3);
    assert.match(JSON.stringify(f.calls.at(-1)),/PARTIAL DELIVERY/);
    assert.equal(await readFile(path.join(f.workspace,'alfa.txt'),'utf8'),'one approved effect');
    await assert.rejects(readFile(path.join(f.workspace,'beta.txt')),{code:'ENOENT'});
    assert.deepEqual(f.tools(run.id).find(item=>item.details?.workspaceDelivery)?.details?.workspaceDelivery,
        {complete:false,applied:['alfa.txt'],missing:['beta.txt'],missingCount:1,denied:[],failed:[]});
});

for(const approved of [false,true]) test(`independent output paths reflect both decisions, second approval=${approved}`,async t=>{
    const f=await fixture(t,async request=>request.messages.some(m=>m.role==='tool')?response('Done.'):
        response('',['one.txt','two.txt'].map(name=>({id:name,name:'write_file',arguments:JSON.stringify({path:name,content:name})}))));
    const accepted=await f.send('Create two files one.txt and two.txt.');
    const pending=()=>f.app.store.all<Approval>('approval').filter(item=>item.runId===accepted.id&&item.status==='pending');
    // Approval arrival order depends on the executor. Decide by resource,
    // resolving the second request first while the first is still pending.
    await eventually(()=>pending().length===2);
    for(const [file,allow] of [['two.txt',approved],['one.txt',true]] as const) {
        const request=pending().find(item=>item.detail.includes(file));
        assert.ok(request);
        assert.equal((await f.api('/api/approvals/'+request.id,{approved:allow})).status,200);
    }
    const run=await f.done(accepted);
    assert.equal(run.status,approved?'succeeded':'failed',run.error);
    assert.equal(run.operations?.length,2);
    assert.equal(await readFile(path.join(f.workspace,'one.txt'),'utf8'),'one.txt');
    if(approved)assert.equal(await readFile(path.join(f.workspace,'two.txt'),'utf8'),'two.txt');
    else{
        assert.equal(run.errorCode,'WORKSPACE_ACTION_PARTIAL');
        assert.match(run.error!,/rifiutate per two\.txt/);
        await assert.rejects(readFile(path.join(f.workspace,'two.txt')),{code:'ENOENT'});
    }
});

test('private admin RPC chat inspects the actual host from its browsing root before answering with no process grant',async t=>{
    const f=await fixture(t,async request=>{
        const tools=request.tools?.map(item=>item.name) ?? [];
        assert.ok(tools.includes('disk_usage') && tools.includes('process_list'));
        assert.ok(!tools.includes('run_command') && !tools.includes('service_restart'));
        return response('Controllo completato.');
    });
    Object.assign(f.app.config.targets[0],{workspaceSubdirectoriesOnly:true,infrastructure:{}});
    const run=await f.done(await f.send('Come è la situazione RPC, in esecuzione su questo server ? sta funzionando ? c’è spazio libero ?'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.calls.length,1);
    assert.ok(f.calls[0].messages.some(m=>m.role==='tool' && m.content?.includes('disk_usage')));
    assert.equal(run.permissions.commands,false);
    const evidence=f.tools(run.id).find(item=>item.title==='disk_usage');
    assert.equal(evidence?.ok,true,evidence?.output);
    assert.equal(evidence?.details?.requestedBy,'coordinator');
    assert.equal(run.infrastructurePrivate,true);
    assert.throws(()=>replaceRunGrants(f.app.store,f.owner.user,run.id,{expectedRevision:0,grants:[]}),{code:'INFRA_PRIVATE'});
    assert.equal(run.tasks[0].actions?.[0].invocation,'disk_usage()');
    assert.equal(f.app.store.all<Approval>('approval').length,0);
});

test('native diagnostics expose no arbitrary paths and recheck admin rights before publishing results',async t=>{
    const f=await fixture(t,async request=>{
        if (!request.messages.some(m=>m.role==='tool'))
            return response('',[{id:'server1',name:'system_info',arguments:'{}'}]);
        f.app.store.put('user',{...f.owner.user,role:'operator'});
        return response('STALE-RESULT');
    });
    f.app.config.targets[0].infrastructure={};
    const run=await f.done(await f.send('Controlla la memoria disponibile sul server.'));
    assert.equal(run.status,'failed');
    assert.equal(run.errorCode,'WORKSPACE_READ_REVOKED',run.error);
    assert.equal(run.tasks[0].actions?.[0]?.output,undefined);
    assert.doesNotMatch(JSON.stringify(f.app.store.require<Conversation>('conversation',f.conversation.id)),/STALE-RESULT/);
});

for(const bridge of [false,true]) test('RPC and disk observations precede the first response at the server root via '+(bridge?'JSON':'native tools'),async t=>{
    const calls:string[]=[];
    const rpc=createServer(async (req,res)=>{
        let body='';
        for await(const chunk of req) body+=chunk;
        const {id,method}=JSON.parse(body);
        calls.push(method);
        const result=method==='eth_syncing'?false:method==='eth_chainId'?'0x1237':method==='net_peerCount'?'0x2':id===2?'0x70':'0x71';
        res.end(JSON.stringify({jsonrpc:'2.0',id,result}));
    });
    await new Promise<void>(resolve=>rpc.listen(0,'127.0.0.1',resolve));
    t.after(()=>{rpc.close();});
    const f=await fixture(t,async request=>{
        const history=JSON.stringify(request.messages);
        assert.match(history,/headSample/);
        assert.match(history,/disk_usage/);
        return response(bridge ? JSON.stringify({answer:'La catena avanza.'}) : 'La catena avanza.');
    });
    if(bridge) f.app.store.put('model',{...f.route,capabilities:['chat']});
    const {port}=rpc.address() as {port:number};
    Object.assign(f.app.config.targets[0],{workspaceSubdirectoriesOnly:true,infrastructure:{rpc:{nitro:{port,chainId:4663}}}});
    const run=await f.done(await f.send('Come è la situazione RPC su questo server? C’è spazio libero?'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.calls.length,1);
    assert.deepEqual(calls,['eth_chainId','eth_blockNumber','eth_syncing','net_peerCount','eth_blockNumber']);
    assert.deepEqual(f.tools(run.id).filter(r=>r.ok).map(r=>r.title).sort(),['disk_usage','rpc_health']);
    assert.equal(f.app.store.all<Approval>('approval').length,0);
});

test('private server permissions are rechecked before a follow-up action with no annotation',async t=>{
    const f=await fixture(t,async ()=>{
        f.app.store.put('user',{...f.owner.user,role:'operator'});
        return response('',[{id:'follow-up',name:'list_files',arguments:'{}'}]);
    });
    f.app.config.targets[0].infrastructure={};
    const run=await f.done(await f.send('Come è la situazione RPC e quanto spazio libero rimane?'));
    assert.equal(run.errorCode,'WORKSPACE_READ_REVOKED',run.error);
    assert.deepEqual(f.tools(run.id).map(r=>r.title),['disk_usage']);
});

test('a parent lookup is refused before dispatch and a corrected lookup stays inside the chosen folder',async t=>{
    const f=await fixture(t,async request=>{
        const results=request.messages.filter(m=>m.role==='tool');
        if (!results.length) return response('',[{id:'parent',name:'find_files',arguments:'{"query":"report","path":".."}'}]);
        if (results.length===1) {
            assert.match(JSON.parse(results[0].content).output,/directory="\."/);
            return response('',[{id:'child',name:'find_files',arguments:'{"query":"report","path":"docs"}'}]);
        }
        return response('Ho trovato docs/report.md.');
    });
    await mkdir(path.join(f.workspace,'docs'));
    await writeFile(path.join(f.workspace,'docs','report.md'),'inside');
    await writeFile(path.join(f.workspace,'report-elsewhere.md'),'elsewhere');
    const run=await f.done(await f.send('Controlla i file del workspace e ricostruisci i risultati.'));
    assert.equal(run.status,'succeeded',run.error);
    const failed=f.tools(run.id).find(entry=>!entry.ok)!;
    const succeeded=f.tools(run.id).find(entry=>entry.ok)!;
    assert.deepEqual(failed.details?.execution,[]);
    assert.match(failed.output,/directory="\."/);
    assert.match(succeeded.output,/docs\/report\.md/);
    assert.doesNotMatch(succeeded.output,/elsewhere/);
    assert.deepEqual(run.tasks[0].actions?.map(action=>action.status),['failed','succeeded']);
    assert.match(run.tasks[0].actions![1].invocation ?? '',/directory="docs"/);
    assert.equal(f.calls.length,3);
});

test('a failed optional parent search cannot hide a missing required file behind successful unrelated reads',async t=>{
    const f=await fixture(t,async request=>request.messages.some(m=>m.role==='tool')
        ?response('Unverified document contents.')
        :response('',[
            {id:'outside',name:'find_files',arguments:JSON.stringify({directory:'..',query:'reports'})},
            {id:'missing',name:'read_file',arguments:JSON.stringify({path:'missing.md'})},
            {id:'unrelated',name:'read_file',arguments:JSON.stringify({path:'other.md'})},
        ]));
    await writeFile(path.join(f.workspace,'other.md'),'other observations');
    const run=await f.done(await f.send('Leggi e analizza missing.md nel workspace.'));
    assert.deepEqual(run.tasks[0].actions?.map(a=>a.status),['failed','failed','succeeded']);
    assert.equal(run.errorCode,'WORKSPACE_NOT_INSPECTED',run.error);
    assert.match(run.error ?? '',/missing\.md/);
    assert.doesNotMatch(run.error ?? '',/Percorso non valido/);
    const saved=f.app.store.require<Conversation>('conversation',f.conversation.id).messages.at(-1)!;
    assert.doesNotMatch(saved.text,/Unverified document contents/);
});

test('a successful required read survives a later optional failure in the same model response',async t=>{
    const f=await fixture(t,async request=>request.messages.some(m=>m.role==='tool')
        ?response('Il documento indica 2026. Non ho potuto cercare nella cartella superiore.')
        :response('',[
            {id:'source',name:'read_file',arguments:JSON.stringify({path:'notes.md'})},
            {id:'parent',name:'find_files',arguments:JSON.stringify({directory:'..',query:'reports'})},
        ]));
    await writeFile(path.join(f.workspace,'notes.md'),'2026');
    const run=await f.done(await f.send('Leggi e analizza notes.md nel workspace.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(run.tasks[0].actions?.map(a=>a.status),['succeeded','failed']);
    assert.equal(f.calls.length,2);
    const saved=f.app.store.require<Conversation>('conversation',f.conversation.id).messages.at(-1)!;
    assert.match(saved.text,/2026/);
});

test('a failed optional file probe does not turn a verified server diagnosis into a file assignment',async t=>{
    const f=await fixture(t,async request=>request.messages.some(m=>m.role==='tool' && m.content?.includes('Percorso non valido'))
        ?response('Ho potuto verificare il disco. La cartella superiore è fuori ambito.')
        :response('',[{id:'parent',name:'find_files',arguments:JSON.stringify({directory:'..',query:'reports'})}]));
    f.app.config.targets[0].infrastructure={};
    const run=await f.done(await f.send('Come è la situazione RPC e quanto spazio libero rimane?'));
    assert.equal(run.spec?.workspaceInspection,undefined);
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(run.tasks[0].actions?.map(a=>a.status),['succeeded','failed']);
    assert.ok(f.tools(run.id).some(r=>r.title==='disk_usage' && r.ok));
    assert.equal(f.calls.length,2);
});

test('a workspace turn with only failed searches cannot certify a result',async t=>{
    const f=await fixture(t,async request=>request.messages.some(m=>m.role==='tool')
        ?response('No files found.')
        :response('',[{id:'outside',name:'find_files',arguments:JSON.stringify({directory:'..',query:'reports'})}]));
    const run=await f.done(await f.send('Controlla i file del workspace e ricostruisci i risultati.'));
    assert.equal(run.errorCode,'WORKSPACE_NOT_INSPECTED',run.error);
    assert.match(run.error ?? '',/Percorso non valido/);
    assert.equal(f.tools(run.id).length,1);
    assert.equal(f.calls.length,3,'Only one opportunity to request a permitted read.');
});

test('RPC health does not count as a successful workspace file inspection',async t=>{
    const f=await fixture(t,async ()=>response('Ho verificato tutto.'));
    f.app.config.targets[0].infrastructure={};
    const run=await f.done(await f.send('Controlla i file del workspace e verifica lo stato RPC e lo spazio disco.'));
    assert.ok(f.tools(run.id).some(r=>r.title==='disk_usage' && r.ok));
    assert.equal(run.errorCode,'WORKSPACE_NOT_INSPECTED',run.error);
});

test('authorized capacity reselection after automatic diagnostics carries the result without repeating it',async t=>{
    let n=0;
    const f=await fixture(t,async request=>{
        n++;
        assert.ok(request.messages.some(m=>m.role==='tool' && m.content?.includes('availableBytes')));
        if(n===1) throw Object.assign(new Error('quota'),{status:429});
        return response('Spazio verificato.');
    },true);
    f.app.config.targets[0].infrastructure={};
    const run=await f.done(await f.send('Come è la situazione RPC e lo spazio libero?'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(n,2);
    assert.equal(f.tools(run.id).filter(r=>r.title==='disk_usage').length,1);
});

test('chat accepts a verified single-file search for the named source without a redundant read',async t=>{
    const f=await fixture(t,async req=>req.messages.some(m=>m.role==='tool')
        ?response('Funzione osservata: cercaQui.')
        :response('',[{id:'lookup',name:'search_files',arguments:JSON.stringify({query:'function',directory:'motore.ts'})}]));
    await writeFile(path.join(f.workspace,'motore.ts'),'export function cercaQui() {}');
    await writeFile(path.join(f.workspace,'altro.ts'),'export function esclusa() {}');
    const run=await f.done(await f.send('Cerca function nel file motore.ts con search_files e dimmi il nome trovato.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.calls.length,2);
    const [search]=f.tools(run.id);
    assert.ok(search?.ok);
    assert.match(search.output,/motore\.ts:1: export function cercaQui/);
    assert.doesNotMatch(search.output,/esclusa/);
});

for (const scope of ['.', 'altro.ts', 'motore.ts']) test('search cannot replace a required document read in scope '+scope,async t=>{
    const f=await fixture(t,async req=>req.messages.some(m=>m.role==='tool')
        ?response('Risposta senza lettura.')
        :response('',[{id:'lookup',name:'search_files',arguments:JSON.stringify({query:'function',directory:scope})}]));
    for (const file of ['motore.ts','altro.ts']) await writeFile(path.join(f.workspace,file),'export function f() {}');
    const run=await f.done(await f.send(scope==='motore.ts'?
        'Leggi e analizza motore.ts e cerca function.':'Cerca function nel file motore.ts con search_files.'));
    assert.ok(f.tools(run.id).some(r=>r.title==='search_files' && r.ok));
    assert.equal(run.errorCode,'WORKSPACE_NOT_INSPECTED',run.error);
});

test('a later malformed proposal can be corrected after a new verified read without replaying it',async t=>{
    let turn=0;
    const f=await fixture(t,async ()=>{
        turn++;
        if(turn===2) return response(JSON.stringify({tool:'read_file',arguments:{path:'motore.ts'}}));
        if(turn===4) return response(JSON.stringify({answer:'Ho verificato il file.'}));
        return response('{"tool":"read_file","arguments":');
    });
    f.app.store.put('model',{...f.route,capabilities:['chat']});
    await writeFile(path.join(f.workspace,'motore.ts'),'export function f() {}');
    const run=await f.done(await f.send('Leggi motore.ts e spiega la funzione.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.calls.length,4);
    assert.equal(f.calls[2].timeoutMs,600_000);
    assert.deepEqual(f.tools(run.id).map(r=>[r.title,r.ok]),[['read_file',true]]);
});

test('a sequence of malformed proposals without a receipt gets only one correction',async t=>{
    const f=await fixture(t,async ()=>response('{"tool":"read_file","arguments":'));
    f.app.store.put('model',{...f.route,capabilities:['chat']});
    const run=await f.done(await f.send('Leggi motore.ts e spiega la funzione.'));
    assert.equal(run.errorCode,'TOOL_FORMAT');
    assert.equal(f.calls.length,2);
    assert.equal(f.tools(run.id).length,0);
});

for(const bridge of [false,true]) test('unavailable tool is replaced by a verified workspace read via '+(bridge?'JSON':'native tools'),async t=>{
    let step=0;
    const f=await fixture(t,async request=>{
        const wire=JSON.stringify(request.messages);
        assert.match(wire,/ask one specific question/);
        if (++step===1) return bridge ? response(JSON.stringify({tool:'unknown_reader',arguments:{query:'PRIVATE_ARGS'}})) :
            response('',[{id:'missing',name:'unknown_reader',arguments:'{"query":"PRIVATE_ARGS"}'}]);
        assert.doesNotMatch(wire,/PRIVATE_ARGS/);
        if(step===2) {
            assert.match(wire,/different authorized method/);
            return bridge ? response(JSON.stringify({tool:'read_file',arguments:{path:'report.txt'}})) :
                response('',[{id:'read',name:'read_file',arguments:'{"path":"report.txt"}'}]);
        }
        assert.match(wire,/verified-marker/);
        return response(bridge?'{"answer":"verified-marker"}':'verified-marker');
    });
    if (bridge) f.app.store.put('model',{...f.route,capabilities:['chat']});
    await writeFile(path.join(f.workspace,'report.txt'),'verified-marker');
    const run=await f.done(await f.send('Analizza i rapporti della cartella e controlla i risultati.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(step,3);
    assert.deepEqual(f.tools(run.id).filter(r=>r.ok).map(r=>r.title),['read_file']);
    assert.equal(run.operations?.length ?? 0,0);
});

test('repeated invalid lookups cannot exhaust a chat with verified results', async t=>{
    let step=0;
    const f=await fixture(t,async request=>{
        if (++step===1) return response('',[{id:'read',name:'read_file',arguments:'{"path":"report.txt"}'}]);
        if (step<=4) return response('',[{id:'outside-'+step,name:'find_files',arguments:'{"directory":"..","query":"report"}'}]);
        assert.equal(step,5);
        assert.equal(request.tools?.length,0);
        assert.ok(JSON.stringify(request.messages).includes('verified-marker'));
        return response('{"answer":"verified-marker"}');
    });
    await writeFile(path.join(f.workspace,'report.txt'),'verified-marker');
    const run=await f.done(await f.send('Analizza i rapporti della cartella e controlla i risultati.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(step,5);
    assert.equal(f.tools(run.id).filter(r=>r.ok).length,1);
});

test('recovery keeps tools after eight identical rounds and verifies a binary instead of closing on prose',async t=>{
    const data=Buffer.from([0,5,14,255,42]);
    const sha256=(await import('node:crypto')).createHash('sha256').update(data).digest('hex');
    let round=0;
    const f=await fixture(t,async request=>{
        round++;
        assert.ok(request.tools?.some(tool=>tool.name==='inspect_file'));
        if (round<=10) return response('',[{id:'read'+round,name:'read_file',arguments:'{"path":"vision.json","startLine":1,"endLine":5}'}]);
        if (round===11) {
            assert.match(JSON.stringify(request.messages),/NO NEW EVIDENCE/);
            return response('In questo turno non sono più disponibili strumenti. Per proseguire in un turno successivo servono altre verifiche.');
        }
        if (round===12) {
            assert.match(JSON.stringify(request.messages),/OBJECTIVE STILL OPEN/);
            return response('',[{id:'verify',name:'inspect_file',arguments:JSON.stringify({path:'vision.bin',sha256})}]);
        }
        assert.match(JSON.stringify(request.messages),/matches/);
        return response('Verificato il file vision.bin. SHA-256 corretto.');
    });
    await writeFile(path.join(f.workspace,'vision.json'),JSON.stringify({sha256,padding:'x'.repeat(2500)}));
    await writeFile(path.join(f.workspace,'vision.bin'),data);
    const run=await f.done(await f.send('continua, controlla lo stato dei dowload, recupera eventuali fallimenti'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(round,13);
    assert.equal(f.tools(run.id).filter(r=>r.title==='inspect_file' && r.ok).length,1);
    assert.equal(run.operations?.length??0,0);
    assert.doesNotMatch(f.app.store.require<Conversation>('conversation',f.conversation.id).messages.at(-1)!.text,/turno successivo/);
});

test('a repeating recovery cannot record success from an empty directory or keep consuming the entire budget',async t=>{
    let round=0;
    const f=await fixture(t,async()=>response('',[{id:'empty'+(++round),name:'list_files',arguments:'{"directory":"."}'}]));
    const run=await f.done(await f.send('Controlla i download e riprendi quelli mancanti.'));
    assert.equal(run.errorCode,'TOOL_LIMIT',run.error);
    assert.ok(round>9 && round<20);
    assert.equal(run.operations?.length??0,0);
});

test('a missing delivery is completed in the original turn without replaying the first write',async t=>{
    let round=0;
    const f=await fixture(t,async request=>{
        round++;
        const write=(id:string,name:string)=>({id,name:'write_file',arguments:JSON.stringify({path:name,content:name})});
        if (round===1) return response('',[write('one','alfa.txt')]);
        if (round===3) {
            assert.match(JSON.stringify(request.messages),/PARTIAL DELIVERY/);
            return response('',[write('duplicate','alfa.txt'),write('two','beta.txt')]);
        }
        return response('Ho creato entrambi i file.');
    });
    const run=await f.done(await f.send('Crea i due file alfa.txt e beta.txt nel workspace.',{write:true,commands:false,deploy:false}));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.operations?.length,2);
    for(const name of ['alfa.txt','beta.txt']) assert.equal(await readFile(path.join(f.workspace,name),'utf8'),name);
});

test('Full Access is owner-only and bound to the current folder, role, clock and confirmation', async t=>{
    const f=await fixture(t,async()=>response('Ok.'));
    const url='/api/conversations/'+f.conversation.id+'/full-access';
    const input={expectedWorkspace:f.destination,confirm:true,durationMinutes:15};
    assert.equal((await f.api(url,{...input,confirm:false})).status,400);
    assert.equal((await f.api(url,{...input,durationMinutes:0})).status,400);
    assert.equal((await f.api(url,{...input,expectedWorkspace:'different'})).status,409);
    assert.equal((await f.api(url,input,f.other.token)).status,404);
    const issued=await f.api(url,input);
    assert.equal(issued.status,200,JSON.stringify(issued.data));
    const {grant}=issued.data;
    const active=async()=> (await f.api('/api/bootstrap')).data.fullAccessGrants;
    assert.equal((await active())[0].id,grant.id);
    assert.deepEqual((await f.api('/api/bootstrap',undefined,f.other.token)).data.fullAccessGrants,[]);
    const revoked=await f.api(url,{grantId:grant.id},f.owner.token,'DELETE');
    assert.equal(revoked.status,200,JSON.stringify(revoked.data));
    assert.deepEqual(await active(),[]);
    const send=(fullAccessGrantId:string)=>f.api('/api/conversations/'+f.conversation.id+'/messages',{
        text:'Verifica il progetto',mode:'chat',permissions:{write:true,commands:true},routeId:f.route.id,fullAccessGrantId});
    assert.equal((await send(grant.id)).status,403);
    const newer=(await f.api(url,input)).data.grant;
    assert.equal((await f.api(url,{grantId:grant.id},f.owner.token,'DELETE')).status,409);
    f.app.store.put('full-access-grant',{...newer,expiresAt:new Date(0).toISOString()});
    assert.equal((await send(newer.id)).status,403);
    const current=(await f.api(url,input)).data.grant;
    f.app.store.put('user',{...f.owner.user,role:'operator'});
    assert.equal((await f.api(url,input)).status,403);
    assert.equal((await send(current.id)).status,403);
    assert.deepEqual(await active(),[]);
    f.app.store.put('user',f.owner.user);
    assert.deepEqual(await active(),[]);
    assert.equal((await send(current.id)).status,403);
});

test('Full Access records the authorized process in its turn and still prompts after revocation', async t=>{
    let step=0;
    const proceed=Promise.withResolvers<void>();
    const f=await fixture(t,async()=>{
        if(step++===0)return response('',[{id:'syntax',name:'run_command',arguments:JSON.stringify({executable:'node',args:['--check','sample.js']})}]);
        if(step===2)return response('',[{id:'list',name:'run_command',arguments:JSON.stringify({executable:'node',args:['-e','console.log(require("fs").readdirSync(".").join())']})}]);
        if(step===3) {
            await proceed.promise;
            return response('',[{id:'write',name:'write_file',arguments:JSON.stringify({path:'next.txt',content:'not approved'})}]);
        }
        return response('Controllo concluso.');
    });
    t.after(()=>proceed.resolve());
    await writeFile(path.join(f.workspace,'sample.js'),'const ok=true;');
    const base='/api/conversations/'+f.conversation.id;
    const issued=await f.api(base+'/full-access',{expectedWorkspace:f.destination,confirm:true,durationMinutes:60});
    assert.equal(issued.status,200,JSON.stringify(issued.data));
    const grantId=issued.data.grant.id;
    const start=await f.api(base+'/messages',{text:'Controlla la sintassi di sample.js e crea next.txt.',mode:'chat',
        routeId:f.route.id,permissions:{write:true,commands:true},expectedWorkspace:f.destination,fullAccessGrantId:grantId});
    assert.equal(start.status,202,JSON.stringify(start.data));
    const run=()=>f.app.store.require<Run>('run',start.data.id);
    const pending=()=>f.app.store.all<Approval>('approval').find(a=>a.runId===start.data.id && a.status==='pending');
    try {
        await eventually(()=>step===3 || !!pending() || run().status==='failed',15000);
        assert.equal(pending(),undefined);
        assert.equal(run().operations?.[0]?.fullAccessApproved,true,run().error);
        assert.equal(run().operations?.[0]?.state,'succeeded');
        assert.equal(run().operations?.[1]?.state,'succeeded',run().error);
        assert.equal(run().operations?.[1]?.fullAccessApproved,true);
        assert.equal((await f.api(base+'/full-access',{grantId},f.owner.token,'DELETE')).status,200);
        proceed.resolve();
        await eventually(()=>!!pending() || run().status==='failed',15000);
        assert.equal(pending()?.kind,'write',run().error);
        assert.equal((await f.api('/api/approvals/'+pending()!.id,{approved:false})).status,200);
        await f.done(start.data);
        assert.equal(run().operations?.at(-1)?.fullAccessApproved,undefined);
        await assert.rejects(readFile(path.join(f.workspace,'next.txt')),{code:'ENOENT'});
    } finally {proceed.resolve();}
});

test('Full Access covers workspace scripts but preserves separate decisions for high impact proposals',async()=>{
    const {projectCommand}=await import('../src/full-access.ts');
    for(const [executable,...args] of [['git','status','--short'],['npm','ci'],['npm','install','react'],['git','add','src/ok.ts'],
        ['npm','run','test'],['node','--check','src/index.js'],['node.exe','--version'],
        ['sh','-c','echo hi'],['node','-e','1'],['python','-c','print(1)'],['dotnet','test','project.sln'],
        ['powershell.exe','-NoProfile','-NonInteractive','-Command',"Get-ChildItem 'map/assets' -Filter *.glb | Select-Object -ExpandProperty Name"],
        ['C:\\Program Files\\PowerShell\\7\\pwsh.exe','-Command',"Get-ChildItem 'map/assets'\r\nGet-ChildItem 'map/roads'"]])
        assert.equal(projectCommand({executable,args}),true);
    for(const [executable,...args] of [['git','reset','--hard'],['rm','-rf','.'],['git','push','--force'],
        ['npm','install','--global','react'],['npm','run','deploy'],['git','add','../x'],['cat','/outside'],
        ['sudo','install'],['powershell.exe','-Command','invalid\0script'],['git','clean','-f']])
        assert.equal(projectCommand({executable,args}),false);
    assert.equal(projectCommand({executable:'pwd',args:[],cwd:'../'}),false);
});

test('Full Access recognizes Windows Git options only inside verified project folders',async()=>{
    const {projectCommand}=await import('../src/full-access.ts');
    const git=(args:string[],verified=true)=>projectCommand({executable:'git.exe',args,cwd:'.'},verified);
    assert.equal(projectCommand({executable:'git',args:['-C','repo','status']}),false);
    assert.equal(projectCommand({executable:'git',args:['status'],cwd:'My Projects\\gioco 2'}),true);
    assert.equal(projectCommand({executable:'git',args:['status'],cwd:'..\\outside'}),false);
    for(const args of [['-C','repo/','branch','--show-current'],['-C','repo','status','--short'],['-C','repo','log','-3','--oneline'],
        ['-C','repo','status','--porcelain=v1','--untracked-files=all'],['-C','repo','branch','--list'],['-C','repo','diff','--name-status'],
        ['--no-pager','-C','My Repo\\src','log','-n','3','--oneline'],
        ['-C','repo','-C','sub','status','-sb'],['-C','repo','add','src/ok.ts']]) {
        assert.equal(git(args),true,args.join(' '));
        assert.equal(git(args,false),false,args.join(' '));
    }
    for(const args of [['-C','repo','branch','-D','main'],['-C','repo','push'],['-C','repo','reset','--hard'],['-c','alias.x=status','x'],
        ['--git-dir','repo','status'],['-C','repo','-C','../outside','log'],['-C','C:\\tmp','status'],
        ['-C','\\\\server\\root','log'],['-C','/tmp','status'],['-C','.ssh','status'],['-C','.git','status']])
        assert.equal(git(args),false,args.join(' '));
});

test('approval levels are cumulative per effect and a revoked grant returns to manual',async t=>{
    const f=await fixture(t,async()=>response('Ok.'));
    const base='/api/conversations/'+f.conversation.id;
    const grant=(await f.api(base+'/full-access',{expectedWorkspace:f.destination,confirm:true,durationMinutes:60})).data.grant;
    const admitted=await f.api(base+'/messages',{text:'Verifica il progetto',mode:'chat',permissions:{write:true,commands:true},
        expectedWorkspace:f.destination,routeId:f.route.id,fullAccessGrantId:grant.id});
    assert.equal(admitted.status,202);
    const run=await f.done(admitted.data);
    const {turnLevel}=await import('../src/full-access.ts');
    const levels=(r:Run)=>(['write','command','network','other'] as const).map(kind=>turnLevel(f.app.store,r,kind));
    assert.deepEqual(levels({...run,fullAccess:undefined,permissions:{write:false,commands:false,deploy:false}}),[1,1,1,1]);
    assert.deepEqual(levels({...run,fullAccess:undefined}),[2,2,1,1]);
    assert.deepEqual(levels(run),[3,3,1,1]);
    assert.deepEqual(levels({...run,permissions:{...run.permissions,commands:false}}),[3,1,1,1]);
    assert.equal((await f.api(base+'/full-access',{grantId:grant.id},f.owner.token,'DELETE')).status,200);
    assert.deepEqual(levels(run),[1,1,1,1]);
});

test('Full Access Always persists across coordinator restarts and revocation survives a restart',async t=>{
    const f=await fixture(t,async()=>response('Ok.'));
    const base='/api/conversations/'+f.conversation.id;
    const url=base+'/full-access';
    const input={expectedWorkspace:f.destination,confirm:true,durationMinutes:'always'};
    for (const durationMinutes of [null,undefined,false,0,-1,'0','forever']) {
        assert.equal((await f.api(url,{...input,durationMinutes})).status,400);
    }
    assert.equal((await f.api(url,{...input,confirm:false})).status,400);
    const issued=await f.api(url,input);
    assert.equal(issued.status,200);
    const grant=issued.data.grant;
    assert.equal(grant.expiresAt,null);
    await f.restart();
    const state=(await f.api('/api/bootstrap')).data;
    assert.equal(state.workbenchFeatures.fullAccessAlways,true);
    assert.deepEqual(state.fullAccessGrants,[grant]);
    const body={text:'Verifica il progetto',mode:'chat',permissions:{write:true,commands:true},
        expectedWorkspace:f.destination,routeId:f.route.id,fullAccessGrantId:grant.id};
    const admitted=await f.api(base+'/messages',body);
    assert.equal(admitted.status,202,JSON.stringify(admitted.data));
    const run=await f.done(admitted.data);
    assert.deepEqual(run.fullAccess,{grantId:grant.id,expiresAt:null});
    const {fullAccessActive}=await import('../src/full-access.ts');
    assert.equal(fullAccessActive(f.app.store,run),true);
    assert.equal((await f.api(url,{grantId:grant.id},f.owner.token,'DELETE')).status,200);
    assert.equal(fullAccessActive(f.app.store,run),false);
    await f.restart();
    assert.deepEqual((await f.api('/api/bootstrap')).data.fullAccessGrants,[]);
    assert.equal((await f.api(base+'/messages',body)).status,403);
});
