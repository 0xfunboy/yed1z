import { defaultIntelligence } from '../src/shared/intelligent.ts';
import { once } from 'node:events';
import { Store } from '../src/store.ts';
import { projectTeamProfile } from '../src/team-profile.ts';
import { availableTaskModels, configureTaskModelPool } from '../src/task-model-pool.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest, createServer, type RequestListener } from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { AdapterError, complete as completeHttp } from '../src/adapters/index.ts';
import type { Completion } from '../src/orchestrator.ts';
import type { InferenceRequest, InferenceResult, ToolCall } from '../src/adapters/types.ts';
import type { Account, Bootstrap, Conversation, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';
import { id, now } from '../src/util.ts';
import { branchTitle, requestTitle, shortConversationTitle, titleWordCount, validConversationTitle } from '../src/shared/conversation-title.ts';

function answer(text: string, toolCalls: ToolCall[] = []): InferenceResult {
    return { text, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop', usage: { inputTokens: 40, outputTokens: 12 }, metrics: { totalMs: 4, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } }, quota: { state: 'unknown', source: 'unknown', observedAt: now() } };
}
async function http(t: test.TestContext, listener: RequestListener) {
    const server = createServer(listener); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
    const address = server.address(); assert.ok(address && typeof address !== 'string'); return 'http://127.0.0.1:' + address.port;
}
async function fixture(t: test.TestContext, options: { complete?: Completion; models?: boolean; workspace?: boolean; embeddingUrl?: string; publicDashboard?: boolean; intentClassifier?: Config['intentClassifier']; defaultConversationModel?: Config['defaultConversationModel']; defaultMissionPlanner?: Config['defaultMissionPlanner']; providers?: Config['providers'] } = {}) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-interaction-')), workspace = path.join(root, 'workspace'); await mkdir(workspace);
    const calls: InferenceRequest[] = [];
    const config: Config = {
        ...defaultConfig(), port: 0, telemetryIntervalMs: 300000, publicDashboard: options.publicDashboard ?? true,
        intentClassifier: options.intentClassifier, defaultConversationModel: options.defaultConversationModel, defaultMissionPlanner: options.defaultMissionPlanner,
        nodes: ['primary', 'alternate', 'embedding'].map(node => ({ id: node, label: node, kind: 'server', host: 'private-host-' + node, capabilities: ['inference', 'execution'] })),
        resourceGroups: ['primary', 'alternate', 'embedding'].map(node => ({ id: node, label: node + ' resource', nodeIds: [node], capacity: 1 })),
        providers: options.providers ?? (options.models === false ? [] : [
            { id: 'primary-provider', label: 'Primary local engine', kind: 'openai-compatible', enabled: true, baseUrl: 'http://127.0.0.1:1/v1', tag: 'cluster', nodeIds: ['primary'], resourceGroupIds: ['primary'], models: [{ model: 'primary-model', label: 'Primary', capabilities: ['chat', 'tools'], contextWindow: 32768 }] },
            { id: 'alternate-provider', label: 'Private cloud provider label', kind: 'openai-compatible', enabled: true, baseUrl: 'http://127.0.0.1:2/v1', tag: 'cloud', nodeIds: [], resourceGroupIds: ['alternate'], models: [{ model: 'alternate-model', label: 'Alternate', capabilities: ['chat', 'tools'], contextWindow: 32768 }] },
            ...(options.embeddingUrl ? [{ id: 'embedding-provider', label: 'Embedding engine', kind: 'openai-compatible' as const, enabled: true, baseUrl: options.embeddingUrl, nodeIds: ['embedding'], resourceGroupIds: ['embedding'], models: [{ model: 'embedding-model', label: 'Embedding', capabilities: ['embedding'], contextWindow: 8192 }] }] : [])
        ]),
        targets: [{ id: 'target', kind: 'local', nodeId: 'primary', workspaceRoot: workspace, commands: [
            { id: 'verify', label: 'Verification marker', verification: true, argv: [process.execPath, '-e', 'const fs=require("node:fs");fs.mkdirSync("dist",{recursive:true});fs.appendFileSync("dist/verification-ran.txt", "verified\\n")'] },
            { id: 'append', label: 'Append once', argv: [process.execPath, '-e', 'require("node:fs").appendFileSync("side-effect.txt", "executed\\n")'] }
        ] }]
    };
    const complete: Completion = async request => { calls.push(request); if (options.complete) return options.complete(request); const text = 'Answer from ' + request.model.id; request.onText(text); return answer(text); };
    const app = new Application({ directory: path.join(root, 'state'), config, complete });
    t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
    const owner = app.store.createUser('Renata test operator', 'admin'); app.catalog.seed(owner.user);
    for (const account of app.catalog.accounts(owner.user)) app.store.put('account', { ...account, status: 'ready' });
    const routes = Object.fromEntries(app.catalog.models(owner.user).map(route => [route.providerId, route])) as Record<string, ModelRoute>;
    const project: Project = { id: id('prj'), ownerId: owner.user.id, memberIds: [], name: 'Interaction test project', description: 'Private project brief must not be public.', routes: routes['primary-provider'] ? { primary: routes['primary-provider'].id, coder: routes['primary-provider'].id, reviewer: routes['primary-provider'].id, ...(routes['embedding-provider'] ? { embedding: routes['embedding-provider'].id } : {}) } : {}, verifyRecipeIds: options.workspace === false ? [] : ['verify'], ...(options.workspace === false ? {} : { targetId: 'target', workspace: '.' }), createdAt: now(), updatedAt: now() };
    app.store.put('project', project);
    const port = await app.listen(), url = 'http://127.0.0.1:' + port;
    const api = async (endpoint: string, body?: unknown, token: string | null = owner.token, method?: string) => {
        const response = await fetch(url + endpoint, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        return { status: response.status, data: await response.json() };
    };
    const conversation = async () => { const response = await api('/api/conversations', { projectId: project.id }); assert.equal(response.status, 201); return response.data as Conversation; };
    const send = (conversation: Conversation, body: unknown) => api('/api/conversations/' + conversation.id + '/messages', body);
    const done = async (run: Run) => { await app.orchestrator.idle(run.id); return app.store.require<Run>('run', run.id); };
    return { root, workspace, config, app, owner, routes, project, calls, url, api, conversation, send, done };
}

test('team Auto selects a model for each request and preserves the explicit choice plus the original API route', async t => {
    let classifications = 0;
    const classifier = await http(t, async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const sent = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        assert.equal(sent.tools, undefined);
        assert.equal(sent.max_tokens, 16);
        const user = JSON.parse(sent.messages[1].content);
        assert.deepEqual(Object.keys(user), ['mission', 'request']);
        classifications++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: classifications === 1 ? 'frontend' : 'route=privileged-account' }, finish_reason: 'stop' }] }));
    });
    const f = await fixture(t, { intentClassifier: { baseUrl: classifier + '/v1', model: 'classifier', timeoutMs: 1000 } });
    const hydrogen = f.app.store.put<ModelRoute>('model', { ...f.routes['alternate-provider'], model: 'gemini-4-hydrogen' });
    const local = f.routes['primary-provider'];
    const created = await f.api('/api/conversations', { projectId: f.project.id, intentRouting:true });
    assert.equal(created.status, 201);
    const thread = created.data as Conversation;
    const first = await f.send(thread, { mode: 'chat', text: 'Una domanda in italiano' });
    assert.equal(first.status, 202);
    assert.equal((await f.done(first.data)).routeId, hydrogen.id);
    const second = await f.send(thread, { mode:'chat', text:'Riassumi questo testo in una frase' });
    assert.equal(second.status, 202);
    assert.equal((await f.done(second.data)).routeId, local.id);
    assert.equal(classifications, 2);
    const saved = await f.api('/api/conversations/' + thread.id);
    assert.equal(saved.data.intentRouting, true);
    assert.equal(saved.data.messages.filter((m: {role:string}) => m.role === 'user').length, 2);
    const manual = await f.send(thread, { routeId: hydrogen.id, text:'Una scelta esplicita', mode:'chat' });
    assert.equal(manual.status, 202);
    assert.equal((await f.done(manual.data)).routeId, hydrogen.id);
    assert.equal(classifications, 2);
    assert.equal((await f.api('/api/conversations/' + thread.id)).data.intentRouting, false);
    f.app.store.put('project', { ...f.project, routing: {strategy:'auto', intentRouting:true, fallbackRouteIds:[]} });
    const fixed = await f.api('/api/conversations', { projectId:f.project.id, routeId:hydrogen.id });
    assert.equal(fixed.status,201);
    const resumed = await f.send(fixed.data, {mode:'chat', text:'Riassumi il materiale in una frase.'});
    assert.equal(resumed.status,202);
    assert.equal((await f.done(resumed.data)).routeId, hydrogen.id);
    assert.equal(classifications,2);
    const direct = await f.api('/v1/chat/completions', { model:local.id, messages:[{role:'user', content:'Scrivi il copy per una landing'}] });
    assert.equal(direct.status, 200);
    assert.equal(f.calls.at(-1)?.model.id, local.model);
    assert.equal(classifications, 2);
});

test('Auto uses the configured local planner for missions and respects explicit selections and availability', async t => {
    const f = await fixture(t, {
        defaultMissionPlanner: { providerId: 'primary-provider', model: 'primary-model' },
        complete: async request => {
            const text = request.messages.some(message => typeof message.content === 'string' && message.content.includes('Return JSON only:'))
                ? JSON.stringify({ tasks: [{ id: 'check', title: 'Inspect fixture', role: 'researcher', instruction: 'Report the observable state.', dependsOn: [] }] })
                : 'Fixture response';
            request.onText(text);
            return answer(text);
        }
    });
    const planner = f.routes['primary-provider'];
    const hydrogen = f.app.store.put<ModelRoute>('model', { ...f.routes['alternate-provider'], model: 'gemini-4-hydrogen' });
    assert.equal((await f.api('/api/bootstrap')).data.defaultMissionPlannerRouteId, planner.id);
    const submit = async (mode: 'chat' | 'mission', routeId?: string) => {
        const created = await f.api('/api/conversations', { projectId: f.project.id, intentRouting: true });
        assert.equal(created.status, 201);
        const sent = await f.send(created.data, { mode, text: 'Analizza il layout frontend della fixture.', routeId });
        assert.equal(sent.status, 202, JSON.stringify(sent.data));
        return f.done(sent.data);
    };
    const automatic = await submit('mission');
    assert.equal(automatic.routeId, planner.id);
    assert.equal(f.calls[0]?.model.id, planner.model);
    assert.equal((await submit('chat')).routeId, hydrogen.id);
    assert.equal((await submit('mission', hydrogen.id)).routeId, hydrogen.id);
    f.app.store.put('model', { ...planner, enabled: false });
    assert.equal((await f.api('/api/bootstrap')).data.defaultMissionPlannerRouteId, undefined);
    assert.equal((await submit('mission')).routeId, hydrogen.id);
});

test('the team conversation default starts locally and uses only approved specialists that fit the request', async t => {
    const f = await fixture(t, { defaultConversationModel: {providerId:'primary-provider', model:'qwen4-35b-a3b-uncensored'} });
    const primary = f.app.store.put<ModelRoute>('model', { ...f.routes['primary-provider'], model:'qwen4-35b-a3b-uncensored' });
    const specialist = f.app.store.put<ModelRoute>('model', { ...f.routes['alternate-provider'], model:'gemini-4-hydrogen', contextWindow:131072 });
    const account = f.app.store.require<Account>('account',primary.accountId);
    f.app.store.put('account', {...account, status:'unknown'});
    const bianca = f.app.store.createUser('Bianca', 'operator');
    const tess = f.app.store.createUser('Tess', 'operator');
    const project = {...f.project, memberIds:[bianca.user.id,tess.user.id], routes:{...f.project.routes,primary:specialist.id}};
    f.app.store.put('project',project);
    const thread = async (token: string, routeId?: string) => {
        const created = await f.api('/api/conversations',{projectId:project.id, routeId},token);
        assert.equal(created.status,201);
        return created.data as Conversation;
    };
    const ask = async (conversation: Conversation, token: string, text: string) => {
        const sent = await f.api('/api/conversations/'+conversation.id+'/messages',{mode:'chat',text},token);
        assert.equal(sent.status,202,JSON.stringify(sent.data));
        const run = await f.done(sent.data);
        assert.equal(run.status,'succeeded',run.error);
        return run;
    };
    for (const actor of [f.owner,bianca,tess]) {
        const boot = await f.api('/api/bootstrap',undefined,actor.token);
        assert.equal(boot.data.conversationDefaults.preferredRouteId,primary.id);
        const chat = await thread(actor.token);
        // A visible specialist and a legacy project primary are insufficient to
        // send a new Auto conversation to a cloud route.
        const run = await ask(chat,actor.token,'Proponi il layout frontend della pagina iniziale.');
        assert.equal(run.tasks[0]?.routeId,primary.id);
        assert.deepEqual(run.routing?.fallbackRouteIds,[]);
    }
    const waiting = await thread(tess.token);
    const release = await f.app.scheduler.acquire(['primary'], AbortSignal.timeout(5000));
    try {
        const before = f.calls.length;
        const sent = await f.api('/api/conversations/'+waiting.id+'/messages',{mode:'chat',text:'Spiega il contratto della coda.'},tess.token);
        assert.equal(sent.status,202);
        const until = Date.now()+2000;
        let run = f.app.store.require<Run>('run',sent.data.id);
        while (Date.now()<until && !run.phase.startsWith('Attesa modello')) {
            await new Promise(resolve=>setTimeout(resolve,10));
            run = f.app.store.require<Run>('run',sent.data.id);
        }
        assert.match(run.phase,/^Attesa modello/);
        assert.equal(f.calls.length,before);
        release();
        assert.equal((await f.done(run)).tasks[0]?.routeId,primary.id);
    } finally { release(); }
    const auto = await thread(f.owner.token);
    await ask(auto,f.owner.token,'Perché il cielo è blu?');
    f.app.store.put('project',{...project,routing:{strategy:'auto',fallbackRouteIds:[specialist.id]}});
    const normal = await ask(auto,f.owner.token,'Spiega la differenza tra un byte e un bit.');
    assert.equal(normal.tasks[0]?.routeId,primary.id);
    assert.deepEqual(normal.routing?.fallbackRouteIds,[specialist.id]);
    assert.equal(f.calls.at(-1)?.timeoutMs,600_000);
    const frontend = await ask(auto,f.owner.token,'Proponi il layout frontend della pagina iniziale.');
    assert.equal(frontend.tasks[0]?.routeId,specialist.id);
    assert.deepEqual(frontend.routing?.fallbackRouteIds,[primary.id]);
    assert.equal(f.calls.at(-1)?.timeoutMs,90_000);
    const long = await ask(auto,f.owner.token,'Riassumi il materiale seguente. ' + 'a'.repeat(85000));
    assert.equal(long.tasks[0]?.routeId,specialist.id);
    assert.deepEqual(long.routing?.fallbackRouteIds,[]);
    const fixed = await thread(f.owner.token,specialist.id);
    assert.equal((await ask(fixed,f.owner.token,'Spiega la differenza tra un byte e un bit.')).tasks[0]?.routeId,specialist.id);
    const before = f.calls.length;
    await ask(auto,f.owner.token,'ciao');
    assert.equal(f.calls.length,before);
});

test('team Auto keeps approved alternatives and never replays partial output', async t => {
    const f = await fixture(t, { complete: async request => {
        if (request.model.id === 'gemini-4-hydrogen') {
            throw new AdapterError('This model is currently experiencing high demand', 502);
        }
        request.onText('Answer from the approved alternative');
        return answer('Answer from the approved alternative');
    } });
    const original = f.app.store.put<ModelRoute>('model', { ...f.routes['alternate-provider'], model: 'gemini-4-hydrogen' });
    const alternative = f.app.store.put<ModelRoute>('model', { ...original, id: id('mdl'), model: 'gemini-3.8-flash' });
    const thread = await f.api('/api/conversations', { projectId: f.project.id, intentRouting: true });
    assert.equal(thread.status, 201);
    const send = () => f.send(thread.data, { mode: 'chat', text: 'Proponi il layout frontend della pagina iniziale',
        routing: { strategy: 'auto', intentRouting: true, fallbackRouteIds: [alternative.id] } });
    const submitted = await send();
    assert.equal(submitted.status, 202);
    const completed = await f.done(submitted.data);
    assert.equal(completed.status, 'succeeded');
    assert.deepEqual(completed.routing?.fallbackRouteIds, [alternative.id]);
    assert.deepEqual(f.calls.map(request => request.model.id), [original.model, alternative.model]);
    assert.equal(completed.tasks[0].routing?.chosenRouteId, alternative.id);
    // Use a clean catalogue for the second probe so cooldown does not hide
    // whether the already streamed answer can lead to another dispatch.
    const next = await fixture(t, { complete: async request => {
        request.onText('A partial answer');
        throw new AdapterError('This model is currently experiencing high demand', 502);
    } });
    next.app.store.put<ModelRoute>('model', { ...next.routes['alternate-provider'], model: original.model });
    const secondThread = await next.api('/api/conversations', { projectId: next.project.id, intentRouting: true });
    const second = await next.send(secondThread.data, { mode: 'chat', text: 'Proponi il layout frontend della pagina iniziale',
        routing: { strategy: 'auto', intentRouting: true, fallbackRouteIds: [next.routes['primary-provider'].id] } });
    assert.equal(second.status, 202);
    assert.equal((await next.done(second.data)).status, 'interrupted');
    assert.deepEqual(next.calls.map(request => request.model.id), [original.model]);
});

test('team Auto prefers the exact resident local model on a shared engine', async t => {
    let resident = 'z-qwen';
    let switches = 0;
    const engine = await http(t, async (req, res) => {
        if (req.method === 'POST') {
            switches++;
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(Buffer.from(chunk));
            resident = JSON.parse(Buffer.concat(chunks).toString('utf8')).model;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: resident, status: 'loaded' }] }));
    });
    const f = await fixture(t, { providers: ['a-deepseek', 'z-qwen'].map(model => ({
        id: model, label: model, kind: 'openai-compatible', enabled: true, baseUrl: engine + '/v1',
        tag: 'cluster', nodeIds: ['primary'], resourceGroupIds: ['primary'],
        models: [{ model, label: model, capabilities: ['chat'], contextWindow: 32768 }],
        activation: { switchUrl: engine + '/switch', modelsUrl: engine + '/v1/models', expectedModel: model, body: { model } }
    })) });
    const awaitObserved = async (model: string) => {
        await f.app.refreshEngines();
        const deadline = Date.now() + 2000;
        while (f.app.engineStatus(model) !== 'ready' && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal(f.app.engineStatus(model), 'ready');
    };
    const created = await f.api('/api/conversations', { projectId: f.project.id, intentRouting: true });
    assert.equal(created.status, 201);
    await awaitObserved('z-qwen');
    assert.equal(f.app.engineStatus('a-deepseek'), 'standby');
    for (const model of ['z-qwen', 'a-deepseek']) {
        resident = model;
        await awaitObserved(model);
        const submitted = await f.send(created.data, { mode: 'chat', text: 'Riassumi questo testo in una frase' });
        assert.equal(submitted.status, 202);
        assert.equal((await f.done(submitted.data)).status, 'succeeded');
        assert.equal(f.calls.at(-1)?.model.id, model);
    }
    assert.equal(switches, 0);
});

test('queued team chat waits for the selected local model while another user owns its hardware', async t => {
    const f = await fixture(t);
    const release = await f.app.scheduler.acquire(['primary'], AbortSignal.timeout(5000));
    t.after(release);
    const thread = await f.conversation();
    const chat = await f.send(thread, { routeId:f.routes['primary-provider'].id, text:'Spiega il contratto della coda', mode:'chat' });
    assert.equal(chat.status, 202);
    const until = Date.now() + 2000;
    while (Date.now() < until && !f.app.store.require<Run>('run',chat.data.id).phase.startsWith('Attesa modello')) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.match(f.app.store.require<Run>('run',chat.data.id).phase,/Attesa modello/);
    assert.equal(f.calls.length, 0);
    release();
    assert.equal((await f.done(chat.data)).status, 'succeeded');
    assert.equal(f.calls[0]?.model.id, f.routes['primary-provider'].model);
});

test('auto greeting is an immediate terminal service reply with no connected model or execution target', async t => {
    const f = await fixture(t, { models: false, workspace: false }), conversation = await f.conversation(), started = Date.now();
    const response = await f.send(conversation, { text: 'come stai?', mode: 'auto' });
    assert.equal(response.status, 202); assert.equal(response.data.status, 'succeeded'); assert.equal(response.data.intent, 'service');
    assert.ok(Date.now() - started < 1500); assert.equal(f.calls.length, 0); assert.equal(response.data.budget.callsUsed, 0); assert.equal(response.data.tasks.length, 0);
    const persisted = await f.api('/api/conversations/' + conversation.id);
    assert.equal(persisted.data.messages.at(-1).source, 'service'); assert.equal(persisted.data.messages.at(-1).status, 'complete');
    assert.equal(persisted.data.messages.at(-1).metrics, undefined); assert.match(persisted.data.messages.at(-1).text, /ci sono/);
});

test('a short greeting in direct chat uses the selected model while service status stays local', async t => {
    const f = await fixture(t, { workspace: false }), conversation = await f.conversation();
    const route = f.routes['alternate-provider'];
    const sent = await f.send(conversation, { text: 'CIAO', mode: 'chat', routeId: route.id, editorScope: null });
    assert.equal(sent.status, 202);
    assert.equal(sent.data.intent, 'conversation');
    assert.equal((await f.done(sent.data)).status, 'succeeded');
    const reply = (await f.api('/api/conversations/' + conversation.id)).data.messages;
    assert.equal(reply[0].authorLabel, f.owner.user.name);
    assert.equal(reply[1].source, 'model');
    assert.equal(reply[1].routeId, route.id);
    assert.deepEqual(f.calls.map(call => call.model.id), [route.model]);

    const status = await f.send(conversation, { text: 'A che punto siamo?', mode: 'chat', routeId: route.id });
    assert.equal(status.status, 202);
    assert.equal(status.data.intent, 'service');
    assert.equal(f.calls.length, 1);
});

test('managed long chat uses the selected engine prefill limit and retains the project deadline', async t => {
    const deadlines:number[]=[];
    const f:Awaited<ReturnType<typeof fixture>> = await fixture(t,{workspace:false,complete:async () => {
        deadlines.push([...f.app.orchestrator.active.values()][0].deadlineAt! - Date.now());
        return answer('OK');
    }});
    t.mock.method(f.app.catalog,'activate',async()=>{});
    const provider=f.config.providers[0];
    const engineProfile=provider.models![0];
    engineProfile.contextWindow=1_048_558;
    provider.activation={nodeProtocol:true,expectedModel:engineProfile.model,modelsUrl:provider.baseUrl+'/models',longPromptTimeoutMs:3_000_000};
    f.app.catalog.seed(f.owner.user);
    const route=f.app.store.require<ModelRoute>('model',f.routes[provider.id].id);
    assert.equal(route.contextWindow,engineProfile.contextWindow);
    const send=async (text:string)=>{
        const sent=await f.send(await f.conversation(),{mode:'chat',routeId:route.id,text});
        assert.equal(sent.status,202);
        const run=await f.done(sent.data);
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(f.calls.at(-1)?.model.contextWindow,route.contextWindow);
        return f.calls.at(-1)?.timeoutMs;
    };
    const long=' a'.repeat(260_000);
    assert.equal(await send(long),3_000_000);
    assert.ok(deadlines[0]>3_000_000);
    assert.equal(await send('Riassumi il titolo.'),90_000);
    provider.activation.expectedModel='other-engine';
    assert.equal(await send(long),600_000);
    provider.activation.expectedModel=route.model;
    const project=f.app.store.require<Project>('project',f.project.id);
    const profile=projectTeamProfile(project);
    f.app.store.put<Project>('project',{...project,teamProfile:{...profile,source:'configured',
        limits:{...profile.limits,maxDurationMs:1_200_000}}});
    assert.equal(await send(long),3_000_000);
    assert.ok(deadlines.at(-1)!<=1_200_000);
});

test('conversation messages reach the HTTP engine intact on explicit and inherited long-context routes', async t => {
    const prompt = ' a'.repeat(130980);
    const received: Array<{ model: string; messages: Array<{ role: string; content: string }> }> = [];
    const endpoint = await http(t, async (req, res) => {
        assert.equal(req.url, '/v1/chat/completions');
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }));
    });
    const f = await fixture(t, { complete: request => completeHttp({ ...request, connection: { ...request.connection, baseUrl: endpoint + '/v1' } }) });
    const large = f.app.store.put<ModelRoute>('model', { ...f.routes['alternate-provider'], model: 'glm-5.3-flash', contextWindow: 131072 });
    const small = f.routes['primary-provider'];
    const thread = await f.conversation();
    const sendLong = async (conversation: Conversation, routeId?: string) => {
        const invitation = await f.send(conversation, { mode: 'chat', routeId, text: prompt });
        assert.equal(invitation.status, 202);
        const run = await f.done(invitation.data);
        assert.equal(run.status, 'succeeded', run.error);
        assert.equal(run.routeId, large.id);
        assert.equal(f.calls.at(-1)?.timeoutMs, 600000);
        assert.ok(run.tasks[0].context?.sources.some(source => source.id === 'goal' && source.included));
        const stored = f.app.store.require<Conversation>('conversation', conversation.id).messages.find(m => m.id === run.sourceMessageId);
        assert.ok(stored?.text === prompt);
        const upstream = received.at(-1)!;
        assert.equal(upstream.model, large.model);
        assert.equal(upstream.messages.at(-1)?.role, 'user');
        assert.ok(upstream.messages.at(-1)?.content === prompt);
    };
    await sendLong(thread, large.id);
    await sendLong(thread);
    const followup = await f.send(thread, { mode: 'chat', text: 'Continua con il contesto del turno precedente.' });
    assert.equal((await f.done(followup.data)).status, 'succeeded');
    assert.equal(f.calls.at(-1)?.timeoutMs, 600000, 'The retained long turn must count towards the prefill deadline');
    assert.ok(received.at(-1)!.messages.some(message => message.content === prompt));
    f.app.store.put<Project>('project', { ...f.project, routes: { primary: large.id } });
    await sendLong(await f.conversation());
    for (const routeId of [large.id, small.id]) {
        const short = await f.send(await f.conversation(), { routeId, mode: 'chat', text: 'Quale colore?' });
        assert.equal((await f.done(short.data)).status, 'succeeded');
        assert.equal(f.calls.at(-1)?.timeoutMs, 90000);
    }
    const rejectLong = async (conversation: Conversation, text: string, routeId?: string) => {
        const rejected = await f.send(conversation, { mode: 'chat', text, routeId });
        assert.equal(rejected.status, 400);
        assert.equal(rejected.data.code, 'INVALID');
    };
    await rejectLong(thread, 'x'.repeat(3 * large.contextWindow! + 1), large.id);
    await rejectLong(thread, prompt, small.id);
    f.app.store.put<ModelRoute>('model', { ...small, contextWindow: undefined });
    await rejectLong(thread, prompt, small.id);
    f.app.store.put<Project>('project', { ...f.project, routes: {} });
    await rejectLong(await f.conversation(), prompt);
    assert.equal(received.length, 6);
});

test('service greeting and status in a live mission do not pause, cancel or replace the working agent', async t => {
    let started!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const f = await fixture(t, { complete: async request => { started(); return new Promise<InferenceResult>((_resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })); } });
    const conversation = await f.conversation();
    const mission = await f.send(conversation, { text: 'Implementa il progetto richiesto', mode: 'mission', permissions: { write: true, commands: true } });
    assert.equal(mission.status, 202); await entered;
    const original = f.app.store.require<Run>('run', mission.data.id), phase = original.phase;
    for (const text of ['come stai?', 'a che punto siamo?']) {
        const response = await f.send(conversation, { text, mode: 'auto' });
        assert.equal(response.status, 202); assert.equal(response.data.status, 'succeeded'); assert.equal(response.data.intent, 'service');
    }
    const current = f.app.store.require<Run>('run', mission.data.id);
    assert.equal(current.status, 'planning'); assert.equal(current.phase, phase); assert.equal(current.tasks[0].status, 'running'); assert.equal(f.calls.length, 1);
    assert.ok(f.app.orchestrator.active.has(mission.data.id));
    const messages = f.app.store.require<Conversation>('conversation', conversation.id).messages;
    assert.equal(messages.filter(message => message.source === 'service').length, 2);
    assert.match(messages.at(-1)!.text, /attività aperte/);
    await f.api('/api/runs/' + mission.data.id + '/cancel', {}); await f.done(mission.data);
});

test('direct chat can use a second route while the mission and its source message stay independent', async t => {
    let started!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const f = await fixture(t, { complete: async request => {
        if (request.model.id === 'alternate-model') return answer('Independent response');
        started();
        return new Promise<InferenceResult>((_resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true }));
    } });
    const conversation = await f.conversation();
    const mission = await f.send(conversation, { text: 'Implementa il progetto richiesto', mode: 'mission' });
    assert.equal(mission.status, 202);
    await entered;
    const chat = await f.send(conversation, { text: 'Spiegami i passaggi', mode: 'chat', routeId: f.routes['alternate-provider'].id, parentRunId: mission.data.id });
    assert.equal(chat.status, 202);
    const answerRun = await f.done(chat.data);
    assert.equal(answerRun.status, 'succeeded');
    assert.equal(answerRun.parentRunId, mission.data.id);
    assert.equal(f.app.store.require<Run>('run', mission.data.id).status, 'planning');
    const messages = f.app.store.require<Conversation>('conversation', conversation.id).messages;
    assert.equal(messages.find(message => message.id === answerRun.sourceMessageId)?.runId, chat.data.id);
    assert.equal(messages.at(-1)?.text, 'Independent response');
    assert.equal(f.calls[0].signal.aborted, false);
    await f.api(`/api/runs/${mission.data.id}/cancel`, {});
    await f.done(mission.data);
});

test('text-only planner and reviewer stay usable while the capable coder gets workspace tools', async t => {
    const seen: Array<{ model: string; role: string; tools: string[] }> = [];
    const endpoint = await http(t, (req, res) => {
        let raw = '';
        req.on('data', chunk => { raw += String(chunk); });
        req.on('end', () => {
            const request = JSON.parse(raw);
            const rules = request.messages.find((message: { role: string }) => message.role === 'system').content;
            const role = /Your role: ([a-z]+)/u.exec(rules)?.[1] ?? 'unknown';
            const tools = (request.tools ?? []).map((tool: { function: { name: string } }) => tool.function.name);
            seen.push({ model: request.model, role, tools });
            res.setHeader('Content-Type', 'application/json');
            if (request.model === 'alternate-model' && tools.length) {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Tool calling is not supported on this router surface' }));
                return;
            }
            const message: Record<string, unknown> = { role: 'assistant' };
            if (role === 'primary') message.content = JSON.stringify({ tasks: [{ id: 'patch', title: 'Patch', role: 'coder', instruction: 'Create product.txt with the supplied content.', dependsOn: [] }] });
            if (role === 'coder') {
                if (!request.messages.some((entry: { role: string }) => entry.role === 'tool')) {
                    message.tool_calls = [{ id: 'write', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'product.txt', content: 'verified product' }) } }];
                } else message.content = 'Created product.txt.';
            }
            if (role === 'reviewer') message.content = JSON.stringify({ approved: true, issues: [], summary: 'Candidate ready for executable checks.' });
            res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }));
        });
    });
    const f = await fixture(t, { complete: request => completeHttp({ ...request, connection: { ...request.connection, baseUrl: `${endpoint}/v1` } }) });
    const textRoute = f.routes['alternate-provider'];
    f.app.store.put('model', { ...textRoute, capabilities: [], capabilitySource: 'unknown' });
    f.app.store.put('project', { ...f.project, routes: { ...f.project.routes, reviewer: textRoute.id } });
    const created = await f.api('/api/conversations', { projectId: f.project.id, title: 'Titolo esplicito conservato' });
    const invitation = await f.send(created.data, { text: 'Implementa la piccola consegna', mode: 'mission', routeId: textRoute.id, permissions: { write: true }, maxIterations: 1 });
    const run = await f.done(invitation.data);
    assert.equal(run.status, 'succeeded', run.error);
    assert.deepEqual(seen.map(({ role, model }) => [role, model]), [['primary', 'alternate-model'], ['coder', 'primary-model'], ['coder', 'primary-model'], ['reviewer', 'alternate-model']]);
    assert.ok(seen.filter(call => call.model === 'alternate-model').every(call => call.tools.length === 0));
    assert.ok(seen.filter(call => call.role === 'coder').every(call => call.tools.includes('write_file')));
    assert.equal(await readFile(path.join(f.workspace, 'product.txt'), 'utf8'), 'verified product');
    assert.equal(f.app.store.require<Conversation>('conversation', created.data.id).title, 'Titolo esplicito conservato');
});

test('a chat-only HTTP route cannot execute a coder assignment', async t => {
    const f = await fixture(t, { complete: async () => answer(JSON.stringify({ tasks: [{ id: 'patch', title: 'Patch', role: 'coder', instruction: 'Modify the fixture.', dependsOn: [] }] })) });
    const route = f.routes['primary-provider'];
    f.app.store.put('model', { ...route, capabilities: ['chat'], capabilitySource: 'operator' });
    const conversation = await f.conversation();
    const request = await f.send(conversation, { text: 'Implementa una modifica di prova', mode: 'mission', permissions: { write: true }, maxIterations: 1 });
    const run = await f.done(request.data);
    assert.equal(run.status, 'failed');
    assert.match(run.tasks.find(task => task.role === 'coder')?.error ?? '', /Capacità necessarie/u);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.calls[0].tools, []);
    assert.deepEqual(await readdir(f.workspace), []);
});

test('auto explanatory questions use one completion and no team, workspace commands or verification', async t => {
    const f = await fixture(t), conversation = await f.conversation();
    const response = await f.send(conversation, { text: 'Spiegami la differenza fra un modello e un harness', mode: 'auto', permissions: { write: true, commands: true } });
    assert.equal(response.status, 202); const run = await f.done(response.data);
    assert.equal(run.status, 'succeeded'); assert.equal(run.mode, 'chat'); assert.equal(run.intent, 'conversation');
    assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].tools?.map(tool=>tool.name), ['search_web','open_web_source']); assert.equal(run.tasks.length, 1); assert.equal(run.tasks[0].role, 'primary');
    assert.equal(run.budget.callsUsed, 1); assert.deepEqual(await readdir(f.workspace), []);
    assert.equal(f.app.store.all('evidence').length, 0); assert.equal(run.verificationPassed, undefined);
});

test('tool turns retain every reported token in either call order without charging a branch or the account owner twice', async t => {
    const known = { inputTokens: 100, outputTokens: 10 };
    const plan: InferenceResult['usage'][] = [];
    const f = await fixture(t, { complete: async () => {
        assert.ok(plan.length, 'Unexpected model invocation');
        const usage = plan.shift();
        const result = plan.length
            ? answer('', [{ id: 'read', name: 'read_file', arguments: '{"path":"marker.txt"}' }])
            : answer('The marker contains stone 17.');
        result.metrics.decodeTokensPerSecond = plan.length ? 11 : 17;
        result.metrics.sources.usage = usage ? 'provider' : 'unknown';
        return { ...result, usage };
    } });
    await writeFile(path.join(f.workspace, 'marker.txt'), 'stone 17');
    const route = f.routes['primary-provider'];
    const other = f.app.store.createUser('Other operator', 'admin');
    const account = f.app.store.require<Account>('account', route.accountId);
    f.app.store.put('account', { ...account, ownerId: other.user.id, shared: true });
    const thread = await f.conversation();
    const endpoint = '/api/conversations/' + thread.id;
    for (const [first, last, measured] of [
        [known, undefined, 1], [undefined, { ...known, cachedInputTokens: 7 }, 1], [undefined, undefined, 0],
        [{ ...known, cachedInputTokens: 0 }, known, 2]
    ] as const) {
        plan.push(first, last);
        const pending = await f.send(thread, { mode: 'chat', routeId: route.id, text: 'Read marker.txt and report the value.' });
        assert.equal(pending.status, 202);
        const run = await f.done(pending.data);
        assert.equal(run.status, 'succeeded', run.error);
        assert.equal(plan.length, 0);
        const reply = (await f.api(endpoint)).data.messages.at(-1);
        assert.deepEqual(reply.metrics, run.tasks[0].metrics);
        const { inputTokens, outputTokens, totalTokens, cachedInputTokens, measuredCalls, totalCalls, decodeTokensPerSecond } = reply.metrics;
        assert.deepEqual([inputTokens, outputTokens, totalTokens], measured ? [100 * measured, 10 * measured, 110 * measured] : [undefined, undefined, undefined]);
        assert.equal(cachedInputTokens, undefined);
        assert.deepEqual([measuredCalls, totalCalls, decodeTokensPerSecond], [measured, 2, 17]);
    }
    const report = (await f.api('/api/usage')).data;
    assert.equal(report.actorId, f.owner.user.id);
    assert.ok(Number.isFinite(Date.parse(report.generatedAt)));
    assert.deepEqual(report.conversationTurns, [{ account: route.accountId, route: route.id, requests: 4, measuredRequests: 3,
        inputTokens: 400, outputTokens: 40, measuredCalls: 4, totalCalls: 8, coveredTurns: 4 }]);
    const messageId = (await f.api(endpoint)).data.messages.at(-1).id;
    assert.equal((await f.api(endpoint + '/branch', { messageId })).status, 201);
    assert.deepEqual((await f.api('/api/usage')).data.conversationTurns, report.conversationTurns);
    assert.deepEqual((await f.api('/api/usage', undefined, other.token)).data.conversationTurns, []);
    const { totals } = (await f.api('/api/telemetry')).data.stats;
    assert.deepEqual([totals.total_requests, totals.total_tokens], [8, 440]);
    assert.equal(f.calls.length, 8);
});

test('native chat emits successful inference completion and reports observed token usage without a decode estimate', async t => {
    const f = await fixture(t, { models: false });
    const cli = fileURLToPath(new URL('./adapters-cli-fixture.ts', import.meta.url));
    for (const [mode, expected] of [
        ['run', [12, 4, 0, 16]],
        ['usage-zero', [0, 0, 0, 0]],
        ['usage-unknown', [undefined, undefined, undefined, undefined]],
    ] as const) {
        const provider = f.app.store.put<Provider>('provider', { id: mode, kind: 'codex', label: 'Codex fixture', command: process.execPath, args: [cli, mode], enabled: true, nodeIds: [], resourceGroupIds: [], ownerId: f.owner.user.id, createdAt: now() });
        const account = f.app.catalog.addAccount(f.owner.user, provider.id, 'Fixture');
        const { models: [route] } = await f.app.catalog.discover(f.owner.user, account.id, AbortSignal.timeout(5000));
        assert.ok(route?.enabled);
        const conversation = await f.conversation();
        const response = await f.send(conversation, { text: 'Summarize the fixture workspace.', mode: 'chat', routeId: route.id });
        assert.equal(response.status, 202);
        const run = await f.done(response.data);
        assert.equal(run.status, 'succeeded', run.error);
        assert.equal(run.budget.callsUsed, 1);
        if (mode === 'usage-unknown') assert.ok(run.budget.outputTokensUsed > 0);
        const saved = await f.api('/api/conversations/' + conversation.id);
        const metrics = saved.data.messages.at(-1).metrics;
        assert.deepEqual([metrics.inputTokens, metrics.outputTokens, metrics.cachedInputTokens, metrics.totalTokens], expected);
        assert.deepEqual([metrics.measuredCalls, metrics.totalCalls], [mode === 'usage-unknown' ? 0 : 1, 1]);
        assert.equal(metrics.source, mode === 'usage-unknown' ? 'unknown' : 'official-runtime');
        assert.ok(metrics.durationMs > 0);
        assert.equal(metrics.decodeTokensPerSecond, undefined);
        const history = await f.api(`/api/runs/${run.id}/events`);
        const events = history.data.events.filter((event: { type: string }) => event.type.startsWith('inference.'));
        assert.deepEqual(events.map((event: { type: string }) => event.type), ['inference.started', 'inference.completed']);
        assert.deepEqual(events[1].data, {
            routeId: route.id, accountId: route.accountId, durationMs: metrics.durationMs,
            ...(expected[0] === undefined ? {} : { inputTokens: expected[0], outputTokens: expected[1] })
        });
    }
});

test('auto work requests require execution setup while explicit chat overrides workflow classification', async t => {
    const f = await fixture(t, { workspace: false }), conversation = await f.conversation();
    const missingWorkspace = await f.send(conversation, { text: 'Crea una funzione TypeScript per ordinare un array', mode: 'auto' });
    assert.equal(missingWorkspace.status, 409); assert.equal(missingWorkspace.data.code, 'WORKSPACE'); assert.equal(f.calls.length, 0);
    const configured = await f.api('/api/projects/' + f.project.id, { targetId: 'target', workspace: '.', verifyRecipeIds: [] }, f.owner.token, 'PATCH'); assert.equal(configured.status, 200);
    const missingVerification = await f.send(conversation, { text: 'Crea una funzione TypeScript per ordinare un array', mode: 'auto', workspaceIsolation: 'git-worktree' });
    assert.equal(missingVerification.status, 409); assert.equal(missingVerification.data.code, 'VERIFICATION');
    const explicitChat = await f.send(conversation, { text: 'Crea una funzione TypeScript per ordinare un array', mode: 'chat' });
    assert.equal(explicitChat.status, 202); const run = await f.done(explicitChat.data);
    assert.equal(run.mode, 'chat'); assert.equal(run.status, 'succeeded'); assert.equal(f.calls.length, 0);
    assert.match(run.summary ?? '', /in sola risposta/u); assert.deepEqual(await readdir(f.workspace), []);
    const snippet = await f.send(conversation, { text: 'Scrivi un esempio di funzione TypeScript, solo in chat', mode: 'chat' });
    assert.equal(snippet.status, 202); assert.equal((await f.done(snippet.data)).status, 'succeeded');
    assert.equal(f.calls.length, 1); assert.deepEqual(await readdir(f.workspace), []);
});

test('busy preferred model uses an allowed alternative while preserving conversation and actual response route', async t => {
    const f = await fixture(t), conversation = await f.conversation(), preferred = f.routes['primary-provider'], alternate = f.routes['alternate-provider'];
    const first = await f.send(conversation, { text: 'Spiegami il progetto', mode: 'chat', routeId: preferred.id }); await f.done(first.data);
    const held = await f.app.scheduler.acquire(['primary'], AbortSignal.timeout(3000));
    try {
        const second = await f.send(conversation, { text: 'Approfondisci la risposta precedente', mode: 'auto', routeId: preferred.id, routing: { strategy: 'auto', fallbackRouteIds: [alternate.id], maxWaitMs: 0 } });
        assert.equal(second.status, 202); const run = await f.done(second.data);
        assert.equal(run.status, 'succeeded'); assert.equal(run.tasks[0].routeId, alternate.id); assert.equal(run.tasks[0].routing?.switched, true);
        assert.equal(f.calls[1].model.id, 'alternate-model'); assert.ok(f.calls[1].messages.some(message => message.content.includes('Answer from primary-model')));
        const stored = f.app.store.require<Conversation>('conversation', conversation.id);
        assert.equal(stored.messages.length, 4); assert.equal(stored.messages.at(-1)?.routeId, alternate.id); assert.equal(stored.messages.at(-1)?.source, 'model');
        assert.deepEqual(stored.messages[1]?.inference, { providerLabel: 'Primary local engine', modelLabel: 'Primary', origin: 'local' });
        const effective = { providerLabel: 'Private cloud provider label', modelLabel: 'Alternate', origin: 'cloud' };
        assert.deepEqual(stored.messages.at(-1)?.inference, effective);
        f.app.store.put('model', { ...alternate, label: 'Renamed after answering', enabled: false, archived: true });
        const response = await f.api(`/api/conversations/${conversation.id}`);
        assert.deepEqual(response.data.messages.at(-1)?.inference, effective);
        assert.equal(f.app.scheduler.snapshot().primary, 1); assert.equal(f.app.scheduler.snapshot().alternate, 0);
    } finally { held(); }
});

test('pinned busy model ends within its queue budget with no inference call or leaked reservation', async t => {
    const f = await fixture(t), conversation = await f.conversation(), held = await f.app.scheduler.acquire(['primary'], AbortSignal.timeout(3000));
    try {
        const started = Date.now();
        const response = await f.send(conversation, { text: 'Spiegami il contesto', mode: 'auto', routing: { strategy: 'pinned', fallbackRouteIds: [f.routes['alternate-provider'].id], maxWaitMs: 25 } });
        const run = await f.done(response.data);
        assert.equal(run.status, 'failed'); assert.match(run.error ?? '', /attesa massima/); assert.ok(Date.now() - started < 1500);
        assert.equal(f.calls.length, 0); assert.equal(run.budget.callsUsed, 0); assert.equal(f.app.scheduler.queue.length, 0);
        assert.equal(f.app.scheduler.snapshot().primary, 1); assert.equal(f.app.scheduler.snapshot().alternate ?? 0, 0);
        for (const [key, used] of f.app.scheduler.used) if (key.startsWith('account:')) assert.equal(used, 0);
    } finally { held(); }
});

test('chat embedding queue expires promptly and keeps lexical project context in the answer', async t => {
    let embeddingCalls = 0;
    const embeddingUrl = await http(t, (_req, res) => { embeddingCalls++; res.end('{"data":[{"index":0,"embedding":[1,0]}]}'); });
    const f = await fixture(t, { embeddingUrl: embeddingUrl + '/v1' }), conversation = await f.conversation();
    const artifact = await f.api('/api/artifacts', { projectId: f.project.id, name: 'quartz.md', content: '# Quartz\nQuartz uses the QZR-731 retry discipline for this project.' }); assert.equal(artifact.status, 201);
    await f.app.knowledge.reindex(f.owner.user, f.project, f.project.routes.embedding!, async texts => texts.map(() => [1, 0]), AbortSignal.timeout(1000));
    const held = await f.app.scheduler.acquire(['embedding'], AbortSignal.timeout(4000));
    try {
        const started = Date.now(), response = await f.send(conversation, { text: 'Spiegami quartz e la sua disciplina di retry', mode: 'chat' }), run = await f.done(response.data);
        assert.equal(run.status, 'succeeded'); assert.equal(f.calls.length, 1); assert.equal(embeddingCalls, 0);
        assert.ok(Date.now() - started < 2500); assert.ok(f.calls[0].messages.some(message => message.content.includes('QZR-731')));
        assert.ok(run.tasks[0].context?.sources.some(source => source.id === artifact.data.id && source.included));
        assert.ok(f.app.store.replay(f.owner.user.id).some(event => event.type === 'context.warning' && event.runId === run.id));
        assert.equal(f.app.scheduler.queue.length, 0);
    } finally { held(); }
});

test('an explicit pre-output HTTP 429 can switch within the approved account pool on the same task', async t => {
    const requested: string[] = [];
    const endpoint = await http(t, (req, res) => {
        let body = '';
        req.on('data', chunk => { body += String(chunk); });
        req.on('end', () => {
            const model = String(JSON.parse(body).model);
            requested.push(model);
            res.setHeader('Content-Type', 'application/json');
            if (model === 'primary-model') {
                res.statusCode = 429;
                res.setHeader('Retry-After', '90');
                res.end(JSON.stringify({ error: 'quota' }));
            } else {
                res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Alternative reply' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 2 } }));
            }
        });
    });
    const f = await fixture(t, { complete: request => completeHttp({ ...request, connection: { ...request.connection, baseUrl: `${endpoint}/v1` } }) });
    const conversation = await f.conversation();
    const preferred = f.routes['primary-provider'];
    const alternative = f.routes['alternate-provider'];
    const response = await f.send(conversation, { text: 'Spiegami la quota', mode: 'chat', routeId: preferred.id, routing: { strategy: 'auto', fallbackRouteIds: [alternative.id] } });
    const run = await f.done(response.data);
    assert.equal(run.status, 'succeeded', run.error);
    assert.deepEqual(requested, ['primary-model', 'alternate-model']);
    assert.equal(run.tasks.length, 1);
    assert.equal(run.tasks[0].attempts?.length, 1);
    assert.equal(run.tasks[0].attempts?.[0].requestedRouteId, preferred.id);
    assert.equal(run.tasks[0].attempts?.[0].routeId, alternative.id);
    assert.equal(run.budget.callsUsed, 2);
    assert.equal(f.app.store.require<Account>('account', preferred.accountId).status, 'cooldown');
    assert.ok(f.app.store.replay(f.owner.user.id).some(event => event.type === 'route.reselected' && event.data?.chosenRouteId === alternative.id));
    const messages = f.app.store.require<Conversation>('conversation', conversation.id).messages;
    assert.equal(messages.at(-1)?.routeId, alternative.id);
    assert.equal(messages.at(-1)?.text, 'Alternative reply');
});

test('inline upstream capacity error settles chat, cools that route, and honors authorized pre-output fallback', async t => {
    const message = 'This model is currently experiencing high demand. Spikes in demand are usually temporary.';
    const endpoint = await http(t, (req,res) => {
        let body = '';
        req.on('data', chunk => { body += String(chunk); });
        req.on('end', () => {
            const payload = JSON.parse(body);
            res.setHeader('content-type','text/event-stream');
            if (payload.model === 'primary-model') res.end('data: '+JSON.stringify({error:{message}})+'\n\n');
            else res.end('data: '+JSON.stringify({choices:[{delta:{content:'Alternative reply'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
        });
    });
    const f=await fixture(t,{complete:request=>completeHttp({...request,connection:{...request.connection,baseUrl:endpoint+'/v1'}})});
    const route=f.routes['primary-provider'], alternative=f.routes['alternate-provider'], chat=await f.conversation();
    const request={text:'Domanda di collaudo',mode:'chat',routeId:route.id};
    const failed=await f.done((await f.send(chat,{...request,routing:{strategy:'pinned'}})).data);
    assert.equal(failed.errorCode,'MODEL_CAPACITY');
    const conversation=f.app.store.require<Conversation>('conversation',chat.id);
    assert.equal(conversation.messages.at(-1)?.status,'error');
    assert.ok(conversation.updatedAt > conversation.messages.at(-1)!.createdAt);
    assert.equal(f.app.catalog.isSaturated(route.id),true);
    assert.notEqual(f.app.store.require<Account>('account',route.accountId).status,'cooldown');
    const fastFailure=await f.done((await f.send(chat,{...request,routing:{strategy:'pinned'}})).data);
    assert.equal(fastFailure.errorCode,'MODEL_CAPACITY');
    assert.equal(fastFailure.budget.callsUsed,0);
    // Expire only the observed availability so the next run sees overload mid-stream again.
    const realNow=Date.now;
    try{Date.now=()=>realNow()+91_000;assert.equal(f.app.catalog.isSaturated(route.id),false);}
    finally{Date.now=realNow;}
    const recovered=await f.done((await f.send(chat,{...request,routing:{strategy:'auto',fallbackRouteIds:[alternative.id]}})).data);
    assert.equal(recovered.status,'succeeded',recovered.error);
    assert.equal(recovered.budget.callsUsed,2);
    assert.equal(f.app.store.require<Conversation>('conversation',chat.id).messages.at(-1)?.text,'Alternative reply');
});

test('pinned HTTP 429 never uses an alternative', async t => {
    const f = await fixture(t, { complete: async () => { throw Object.assign(new Error('Quota reached'), { status: 429 }); } });
    const conversation = await f.conversation();
    const response = await f.send(conversation, { text: 'Spiegami la quota', mode: 'chat', routing: { strategy: 'pinned', fallbackRouteIds: [f.routes['alternate-provider'].id] } });
    const run = await f.done(response.data);
    assert.equal(run.status, 'failed');
    assert.deepEqual(f.calls.map(call => call.model.id), ['primary-model']);
});

test('provider failure after a partial chat response never replays the prompt on an alternative', async t => {
    const f = await fixture(t, { complete: async request => { request.onText('Risposta parziale conservata'); throw Object.assign(new Error('Upstream connection interrupted'), { status: 429 }); } }), conversation = await f.conversation();
    const response = await f.send(conversation, { text: 'Spiegami una strategia di cache', mode: 'chat', routing: { strategy: 'auto', fallbackRouteIds: [f.routes['alternate-provider'].id], maxWaitMs: 50 } }), run = await f.done(response.data);
    assert.ok(['failed', 'interrupted'].includes(run.status)); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].model.id, 'primary-model');
    const stored = f.app.store.require<Conversation>('conversation', conversation.id);
    assert.equal(stored.messages.at(-1)?.text, 'Risposta parziale conservata'); assert.equal(stored.messages.at(-1)?.status, 'error');
    assert.equal(f.app.scheduler.queue.length, 0); assert.ok([...f.app.scheduler.used.values()].every(value => value === 0));
});

for (const phase of ['reasoning', 'tool']) {
    test('a quota failure after streamed ' + phase + ' cannot start an alternate account', async t => {
        const f = await fixture(t, { complete: async request => {
            if (phase === 'reasoning') request.onReasoning?.('fixture reasoning');
            else request.onToolDelta?.({ index: 0, id: 'test', function: { arguments: '{' } });
            throw Object.assign(new Error('quota after first delta'), { status: 429 });
        } });
        const response = await f.send(await f.conversation(), { text: 'Spiegami una cache', mode: 'chat',
            routing: { strategy: 'auto', fallbackRouteIds: [f.routes['alternate-provider'].id] } });
        const run = await f.done(response.data);
        assert.ok(['failed','interrupted'].includes(run.status));
        assert.deepEqual(f.calls.map(call => call.model.id), ['primary-model']);
    });
}

test('provider failure after a real tool side effect cannot replay that operation through a repair or fallback', async t => {
    let coderCalls = 0;
    const f = await fixture(t, { complete: async request => {
        if (request.tools?.some(tool => tool.name === 'write_file')) {
            coderCalls++;
            if (request.messages.some(message => message.role === 'tool')) throw Object.assign(new Error('Provider failed after completed command'), { status: 429 });
            return answer('', [{ id: 'append-once', name: 'run_command', arguments: JSON.stringify({ recipeId: 'append' }) }]);
        }
        return answer(JSON.stringify({ tasks: [{ id: 'implement', title: 'Record one completed operation', role: 'coder', instruction: 'Execute the append recipe exactly once, then describe its result.', dependsOn: [] }] }));
    } }), conversation = await f.conversation();
    const response = await f.send(conversation, { text: 'Implementa il requisito nel workspace', mode: 'mission', permissions: { write: true, commands: true }, maxIterations: 3, routing: { strategy: 'auto', fallbackRouteIds: [f.routes['alternate-provider'].id], maxWaitMs: 100 } });
    const run = await f.done(response.data);
    assert.ok(['failed', 'interrupted'].includes(run.status));
    assert.equal(await readFile(path.join(f.workspace, 'side-effect.txt'), 'utf8'), 'executed\n');
    assert.equal(coderCalls, 2); assert.equal(f.calls.length, 3); assert.ok(f.calls.every(request => request.model.id === 'primary-model'));
    assert.equal(f.app.scheduler.queue.length, 0); assert.ok([...f.app.scheduler.used.values()].every(value => value === 0));
    assert.equal(run.operations?.filter(op => op.kind === 'command').length, 1);
    assert.equal((await f.api(`/api/runs/${run.id}/resume`, {})).status, 200);
    const retried = await f.done(run);
    assert.equal(retried.checkpoint?.plannerTaskId, run.checkpoint?.plannerTaskId);
    assert.equal(retried.tasks.find(task => task.role === 'coder')?.attempts?.length, 2);
    assert.equal(retried.operations?.filter(op => op.kind === 'command').length, 1);
    assert.equal(await readFile(path.join(f.workspace, 'side-effect.txt'), 'utf8'), 'executed\n');
});

test('public HUD excludes private connections and project state while invalid credentials never become a guest', async t => {
    const f = await fixture(t), conversation = await f.conversation();
    await f.send(conversation, { text: 'come stai?', mode: 'auto' });
    const cloud = f.routes['alternate-provider']; f.app.store.setSecret(cloud.accountId, 'private-provider-key-for-test');
    f.app.catalog.telemetry.set('primary', { nodeId: 'primary', status: 'offline', quality: 'unknown', error: 'private SSH path /home/operator/key', details: { network: [{ name: 'eth0', addresses: ['203.0.113.77'] }] } });
    const response = await f.api('/api/bootstrap', undefined, null); assert.equal(response.status, 200);
    const data = response.data as Bootstrap; assert.equal(data.user.id, 'guest');
    for (const key of ['projects', 'conversations', 'accounts', 'runs', 'approvals', 'memories', 'artifacts', 'evidence', 'targets'] as const) assert.deepEqual(data[key], []);
    const serialized = JSON.stringify(data);
    for (const hidden of ['Private cloud provider label', 'private-provider-key-for-test', 'private-host-primary', 'private SSH path', '203.0.113.77', f.project.id, f.owner.user.id, cloud.accountId]) assert.ok(!serialized.includes(hidden), hidden);
    assert.ok(data.models.every(model => model.accountId === 'public'));
    assert.equal((await f.api('/api/bootstrap', undefined, 'invalid_key')).status, 401);
    f.config.publicDashboard = false;
    assert.equal((await f.api('/api/bootstrap', undefined, null)).status, 401);
    assert.equal((await f.api('/api/bootstrap')).status, 200);
});

test('public SSE has a separate capacity and routing snapshots contain no private account data', { timeout: 10000 }, async t => {
    const f = await fixture(t), controller = new AbortController();
    try {
        const guests: Response[] = [];
        for (let i = 0; i < 9; i++) guests.push(await fetch(f.url + '/api/events', { signal: controller.signal }));
        assert.ok(guests.every(response => response.status === 200), 'Anonymous windows must not share one authenticated account limit');
        const authenticated = await fetch(f.url + '/api/events', { headers: { Authorization: 'Bearer ' + f.owner.token }, signal: controller.signal });
        assert.equal(authenticated.status, 200);
        const guestReader = guests[8].body!.getReader(), privateReader = authenticated.body!.getReader();
        await guestReader.read(); await privateReader.read();
        f.app.broadcastRouting();
        const guestFrame = new TextDecoder().decode((await guestReader.read()).value);
        const privateFrame = new TextDecoder().decode((await privateReader.read()).value);
        assert.match(guestFrame, /routing.updated/); assert.match(guestFrame, /resourceUsage/);
        assert.ok(!guestFrame.includes('routeAvailability')); assert.ok(!guestFrame.includes('providerLoads')); assert.ok(!guestFrame.includes(f.owner.user.id));
        assert.match(privateFrame, /routeAvailability/); assert.ok(privateFrame.includes(f.routes['primary-provider'].id));
        assert.ok(!privateFrame.includes('account:'), 'Internal quota semaphore IDs cannot reach an SSE client');
    } finally { controller.abort(); }
});

test('branch preserves a completed prefix and paged evidence is owner-scoped', async t => {
    const f = await fixture(t), c = await f.conversation();
    const result = await f.send(c, { text:'come stai?', mode:'auto' });
    const parent = (await f.api('/api/conversations/' + c.id)).data;
    const branchPath = '/api/conversations/' + c.id + '/branch';
    const stale = await f.api(branchPath, {messageId:parent.messages[0].id,expectedHistoryRevision:1});
    assert.equal(stale.status,409); assert.equal(stale.data.code,'CONVERSATION_CHANGED');
    const branch = await f.api(branchPath, { messageId:parent.messages[0].id,expectedHistoryRevision:0 });
    assert.equal(branch.status,201); assert.deepEqual(branch.data.messages,[parent.messages[0]]); assert.equal(branch.data.branch.conversationId,c.id);
    assert.equal(branch.data.branch.messageNumber,1);
    await f.send(branch.data,{ text:'ciao', mode:'auto' });
    assert.deepEqual((await f.api('/api/conversations/' + c.id)).data.messages,parent.messages);
    for (let i=0;i<205;i++) f.app.store.emit({ ownerId:f.owner.user.id, projectId:c.projectId, runId:result.data.id, type:'test.step' });
    const path='/api/runs/' + result.data.id + '/events';
    const first = (await f.api(path)).data, next = (await f.api(path+'?after='+first.nextCursor)).data;
    assert.equal(first.events.length,200); assert.ok(next.events.length>=5); assert.equal(next.nextCursor,null);
    assert.ok(next.events[0].id>first.events.at(-1).id);
    const outsider=f.app.store.createUser('Un altro utente','operator');
    assert.equal((await f.api(path,undefined,outsider.token)).status,404);
    assert.equal((await f.api(path+'?after=-1')).status,400);
});

test('manual models validate account, expose unknown capability and archive with restore',async t=>{
    const f=await fixture(t), primary=f.routes['primary-provider'], alternate=f.routes['alternate-provider'];
    const value={providerId:primary.providerId,accountId:primary.accountId,model:'manual'};
    assert.equal((await f.api('/api/models',{...value,accountId:alternate.accountId})).status,400);
    const created=await f.api('/api/models',value); assert.equal(created.status,201); assert.equal(created.data.contextWindow,undefined); assert.deepEqual(created.data.capabilities,[]);
    const url='/api/models/'+created.data.id;
    assert.equal((await f.api(url,undefined,f.owner.token,'DELETE')).status,200);
    assert.equal(f.app.store.require<ModelRoute>('model',created.data.id).enabled,false);
    assert.equal((await f.api(url,{enabled:true},f.owner.token,'PATCH')).data.enabled,true);
});

test('StrixFold rates reach the API and harness receipts for the selected route', async t => {
    const model = 'deepseek-v4.1-flash-1214-strixfold';
    let calls = 0;
    const endpoint = await http(t, async (req, res) => {
        assert.equal(req.url, '/v1/chat/completions');
        req.resume();
        calls++;
        const usage = { prompt_tokens: 240, completion_tokens: 8, prompt_tokens_details: { cached_tokens: calls === 1 ? 0 : 200 } };
        const tensorfold = { prefill_seconds: 0.5, tokens_per_second: 45 + calls };
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const emit = (data: object) => res.write('data: ' + JSON.stringify(data) + '\n\n');
        emit({ choices: [{ index: 0, delta: { content: '23' } }] });
        emit({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], tensorfold });
        emit({ choices: [], usage });
        res.end('data: [DONE]\n\n');
    });
    const f = await fixture(t, { complete: completeHttp, providers: [{
        id: 'strix-nixlab1214', kind: 'openai-compatible', label: 'StrixFold', enabled: true, baseUrl: endpoint + '/v1',
        tag: 'cluster', nodeIds: ['primary'], resourceGroupIds: ['primary'],
        models: [{ model, label: 'DeepSeek', capabilities: ['chat', 'tools'], contextWindow: 1_048_558 }],
    }] });
    const route = f.routes['strix-nixlab1214'];
    const api = await f.api('/v1/chat/completions', { model, messages: [{ role: 'user', content: 'Reply 23.' }] });
    assert.equal(api.status, 200);
    assert.equal(api.data.usage.prompt_tokens_details.cached_tokens, 0);
    const thread = await f.conversation();
    const turn = await f.send(thread, { routeId: route.id, mode: 'chat', text: 'What is fourteen plus nine?' });
    assert.equal(turn.status, 202);
    assert.equal((await f.done(turn.data)).status, 'succeeded');
    const metrics = (await f.api('/api/conversations/' + thread.id)).data.messages.at(-1).metrics;
    assert.deepEqual([metrics.cachedInputTokens, metrics.prefillMs, metrics.prefillTokensPerSecond, metrics.decodeTokensPerSecond], [200, 500, 80, 47]);
    const stats = (await f.api('/api/telemetry')).data.stats;
    assert.deepEqual(stats.samples.map((s: {source: string; prefill_tps: number; decode_tps: number}) =>
        [s.source, s.prefill_tps, s.decode_tps]), [['api', 480, 46], ['harness', 80, 47]]);
    assert.equal(calls, 2);
});

test('facade records actual usage and public monitoring redacts client identity',async t=>{
    const f=await fixture(t), route=f.routes['primary-provider'];
    const login=await f.api('/api/auth/verify',{admin_key:f.owner.token});assert.equal(login.status,200);assert.equal(login.data.ok,true);
    const result=await f.api('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'private prompt marker'}],max_tokens:8});
    assert.equal(result.status,200);
    const monitor=(await f.api('/api/telemetry',undefined,null)).data;
    assert.equal(monitor.stats.totals.total_requests,1); assert.equal(monitor.stats.totals.total_tokens,52);
    assert.ok(!JSON.stringify(monitor).includes('private prompt marker'));assert.ok(!JSON.stringify(monitor).includes(f.owner.user.id));
});

test('HUD aggregates API and harness calls once, keeps individual measurements and scopes the session ledger',async t=>{
    const f=await fixture(t,{complete:async request=>{
        const result=answer('23'); request.onText(result.text);
        result.metrics.decodeTokensPerSecond=23;
        if (request.messages.some(m=>typeof m.content==='string' && m.content.includes('harness-marker'))) {
            result.metrics.ttftMs=0;
        } else result.metrics.prefillTokensPerSecond=72;
        return result;
    }});
    const route=f.routes['primary-provider'];
    assert.equal((await f.api('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'api-marker'}]})).status,200);
    const thread=await f.conversation();
    const reply=await f.send(thread,{mode:'chat',text:'Please calculate 14 + 9. harness-marker'});
    assert.equal((await f.done(reply.data)).status,'succeeded');
    f.app.store.put('legacy-gateway-usage',{id:'archive',ownerId:f.owner.user.id,importedAt:now(),totals:{total_requests:710,total_tokens:1600}});
    const guest=(await f.api('/api/telemetry',undefined,null)).data;
    assert.equal(guest.stats.legacy,undefined);
    assert.deepEqual(guest.stats.activity,{api:{completed:1,inFlight:0},harness:{completed:1,activeRuns:0}});
    assert.equal(guest.stats.totals.total_tokens,104);
    assert.deepEqual(guest.stats.samples.map((s:{source:string})=>s.source),['api','harness']);
    assert.equal(guest.stats.samples[1].prefill_tps,null);
    assert.equal(guest.stats.lastMeasured.prefill_tps.source,'api');
    assert.equal(guest.stats.sessionScope,'public');
    const dashboard = f.app.dashboardUsage;
    const visible = dashboard.snapshot(0,0,[{id:route.id,label:'Public route',enabled:true}]);
    assert.equal(visible.lastMeasured.prefill_tps?.modelLabel,'Public route');
    assert.equal(visible.lastMeasured.ttft_ms?.modelLabel,'Public route');
    for (const models of [[],[{id:route.id,label:'Public route',enabled:true,archived:true}]]) {
        const hidden = dashboard.snapshot(0,0,models);
        assert.equal(hidden.lastMeasured.prefill_tps?.modelLabel,undefined);
        assert.ok(!JSON.stringify(hidden).includes(route.id));
        assert.ok(!JSON.stringify(hidden).includes('Public route'));
    }
    assert.equal(guest.speeds.prefill_tps,72);
    assert.equal(guest.stats.lastMeasured.ttft_ms.value,0);
    assert.equal(guest.stats.lastMeasured.ttft_ms.source,'harness');
    assert.equal(guest.stats.daily_tokens[now().slice(0,10)].other,104);
    assert.deepEqual(guest.stats.recent_sessions,[]);
    const guestJson=JSON.stringify(guest);
    for(const privateValue of [f.owner.user.name,f.owner.user.id,f.project.id,thread.id,reply.data.id,'api-marker','harness-marker']) assert.ok(!guestJson.includes(privateValue));
    const viewer=f.app.store.createUser('Independent viewer','viewer');
    assert.deepEqual((await f.api('/api/telemetry',undefined,viewer.token)).data.stats.recent_sessions,[]);
    assert.equal((await f.api('/api/telemetry',undefined,viewer.token)).data.stats.legacy,undefined);
    const ownerStats=(await f.api('/api/telemetry')).data.stats;
    assert.equal(ownerStats.sessionScope,'personal');
    assert.ok(ownerStats.recent_sessions.every((s:{created:string;time:string})=>s.created.slice(11,19)===s.time));
    assert.equal(ownerStats.legacy.totals.total_requests,710);
    assert.equal(ownerStats.totals.total_requests,2);
    const own=ownerStats.recent_sessions;
    assert.deepEqual(own.map((s:{app:string})=>s.app),['Harness','API']);
});

test('Responses protocol retains tool namespaces, tool output and response event order',async t=>{
    const f=await fixture(t,{ complete:async r=>{
        if(r.messages.at(-1)?.role==='tool'){r.onText('OK');return answer('OK');}
        return answer('',[{id:'read-attempt-1',name:'repo__read',arguments:'{"file":"README"}'}]);
    }});
    const route=f.routes['primary-provider'], model=route.id;
    const tools=[{type:'namespace',name:'repo',tools:[{type:'function',name:'read',parameters:{type:'object'}}]}];
    const call=await f.api('/v1/responses',{model,input:'read',tools});
    assert.equal(call.status,200);const item=call.data.output[0];assert.equal(item.name,'read');assert.equal(item.namespace,'repo');
    const response=await fetch(f.url+'/v1/responses',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+f.owner.token},
      body:JSON.stringify({model,tools,stream:true,input:[item,{type:'function_call_output',call_id:item.call_id,output:'file content'}]})});
    assert.equal(response.status,200);const events=(await response.text()).split('\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));
    assert.equal(events[0].type,'response.created');assert.equal(events.at(-1).type,'response.completed');
    assert.equal(events.at(-1).response.output[0].content[0].text,'OK');
    assert.deepEqual(events.map(x=>x.sequence_number),events.map((_,i)=>i));
    assert.equal(f.calls.at(-1)?.messages.at(-2)?.toolCalls?.[0].name,'repo__read');
});

test('facade rotates to approved account before inference while pinned honors provider cooldown',async t=>{
    const f=await fixture(t),first=f.routes['primary-provider'],fallback=f.routes['alternate-provider'];
    f.app.catalog.quota(f.app.store.require<Account>('account',first.accountId),{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000});
    const request={model:first.id,messages:[{role:'user',content:'test'}]};
    assert.equal((await f.api('/v1/chat/completions',request)).status,429);
    const alternate=await f.api('/v1/chat/completions',{...request,routing:{strategy:'auto',fallbackRouteIds:[fallback.id]}});
    assert.equal(alternate.status,200);assert.equal(alternate.data.model,fallback.id);assert.equal(f.calls.length,1);
});

test('configured model aliases preserve the selected provider and respect private routes',async t=>{
    const f=await fixture(t);
    f.config.providers[0].models![0].aliases=['local-fast'];
    const result=await f.api('/v1/chat/completions',{model:'local-fast',messages:[{role:'user',content:'test'}]});
    assert.equal(result.status,200);assert.equal(result.data.model,f.routes['primary-provider'].id);
    const models=await f.api('/v1/models');assert.ok(models.data.data.find(m=>m.id===result.data.model).aliases.includes('local-fast'));
});

test('explicit upstream 429 rotates once through approved routes before output, and never retries partial text',async t=>{
    for(const partial of [false,true]) {
        const f=await fixture(t,{complete:async request=>{
            if(request.connection.id==='primary-provider' || request.model.id==='primary-model') {
                if(partial) request.onText('emitted');
                throw Object.assign(Error('limited'),{status:429});
            }
            return answer('OK');
        }});
        const first=f.routes['primary-provider'],next=f.routes['alternate-provider'];
        const r=await f.api('/v1/chat/completions',{model:first.id,messages:[{role:'user',content:'test'}],routing:{strategy:'auto',fallbackRouteIds:[next.id]}});
        assert.equal(r.status,partial?429:200);assert.equal(f.calls.length,partial?1:2);
        assert.equal(f.app.store.require<Account>('account',first.accountId).status,'cooldown');
        if(!partial)assert.equal(r.data.model,next.id);
    }
});

test('account owner grants and revokes individual routes without exposing the grant list or account key',async t=>{
 const f=await fixture(t),peer=f.app.store.createUser('Collaboratore','operator'),other=f.app.store.createUser('Esterno','member');
 const route=f.routes['primary-provider'], url='/api/accounts/'+route.accountId+'/delegates';
 assert.equal((await f.api(url,{userIds:[peer.user.id],shared:false},f.owner.token,'PUT')).status,200);
 const state=(await f.api('/api/bootstrap',undefined,peer.token)).data;
 assert.ok(state.models.some(m=>m.id===route.id));
 assert.equal(state.accounts.find(a=>a.id===route.accountId).grantedUserIds,undefined);
 assert.equal((await f.api(url,undefined,peer.token)).status,404);
 assert.ok(!(await f.api('/api/bootstrap',undefined,other.token)).data.models.some(m=>m.id===route.id));
 assert.equal((await f.api(url,{userIds:[],shared:false},f.owner.token,'PUT')).status,200);
 assert.equal((await f.api('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'test'}]},peer.token)).status,404);
});

test('one Claude connection serves three named yed1z users with separate conversations and a shared quota', async t => {
    const secret = 'fixture-claude-team-secret';
    const model = 'claude-sonnet-5-5';
    const requests: string[] = [];
    const outputConfigs: unknown[] = [];
    const endpoint = await http(t, async (req, res) => {
        assert.equal(req.headers.authorization, 'Bearer ' + secret);
        assert.equal(req.headers['anthropic-version'], '2026-10-21');
        res.setHeader('content-type', 'application/json');
        if (req.url === '/v1/models') {
            res.end(JSON.stringify({ data: [{ id: model, max_input_tokens: 200000, max_tokens: 24576,
                capabilities: { effort: { supported:true, low:{supported:true}, medium:{supported:false},
                    high:{supported:true}, xhigh:{supported:true}, max:{supported:true} } } }], has_more: false }));
            return;
        }
        assert.equal(req.url, '/v1/messages');
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const sent = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        assert.equal(sent.model, model);
        outputConfigs.push(sent.output_config);
        assert.equal(sent.max_tokens,requests.length ? 24576 : 4096);
        const request = sent.messages.at(-1).content.map((part: { text: string }) => part.text).join('');
        requests.push(request);
        res.setHeader('anthropic-ratelimit-requests-remaining', String(20 - requests.length));
        res.end(JSON.stringify({ content: [{ type: 'text', text: 'Risposta del team' }], stop_reason: 'end_turn', usage: { input_tokens: 20, output_tokens: 4 } }));
    });
    const f = await fixture(t, { models: false, complete: completeHttp });
    const bianca = f.app.store.createUser('Bianca', 'operator');
    const tess = f.app.store.createUser('Tess', 'operator');
    const outsider = f.app.store.createUser('Esterno', 'member');
    f.app.store.put('project', { ...f.project, memberIds: [bianca.user.id, tess.user.id, outsider.user.id] });
    const connected = await f.api('/api/connections', { preset: 'anthropic', label: 'Claude team', baseUrl: endpoint + '/v1', secret });
    assert.equal(connected.status, 200);
    assert.equal(connected.data.status, 'ready');
    const route = connected.data.models.find((m: ModelRoute) => m.model === model) as ModelRoute;
    assert.deepEqual(route.supportedReasoningEfforts, ['low', 'high', 'xhigh', 'max']);
    const access = '/api/accounts/' + route.accountId + '/delegates';
    assert.equal((await f.api(access, { userIds: [bianca.user.id, tess.user.id], shared: false }, f.owner.token, 'PUT')).status, 200);
    for (const [actor, effort] of [[f.owner, undefined], [bianca, 'xhigh'], [tess, 'max']] as const) {
        const bootstrap = await f.api('/api/bootstrap', undefined, actor.token);
        assert.ok(bootstrap.data.models.some((m: ModelRoute) => m.id === route.id));
        assert.ok(!JSON.stringify(bootstrap.data).includes(secret));
        const opened = await f.api('/api/conversations', { projectId: f.project.id, intentRouting: true }, actor.token);
        assert.equal(opened.status, 201);
        const message = 'Spiega il contratto per ' + actor.user.name;
        const started = await f.api('/api/conversations/' + opened.data.id + '/messages', { text: message, mode: 'chat',
            ...(effort && { routeId: route.id, reasoningEffort: effort }) }, actor.token);
        assert.equal(started.status, 202);
        const run = await f.done(started.data);
        assert.equal(run.status, 'succeeded', run.error);
        assert.equal(run.ownerId, actor.user.id);
        assert.equal(run.routeId, route.id);
        assert.ok(requests.at(-1)?.includes(message));
        assert.deepEqual(outputConfigs.at(-1), { effort: effort ?? 'low' });
    }
    assert.equal(requests.length, 3);
    assert.equal(f.app.store.require<Account>('account', route.accountId).quota?.remainingRequests, 17);
    const direct = { model: route.id, messages: [{ role: 'user', content: 'Controllo accesso' }] };
    assert.equal((await f.api('/v1/chat/completions', direct, outsider.token)).status, 404);
    assert.equal((await f.api(access, { userIds: [bianca.user.id], shared: false }, f.owner.token, 'PUT')).status, 200);
    assert.equal((await f.api('/v1/chat/completions', direct, tess.token)).status, 404);
    assert.equal(requests.length, 3);
});

test('browser loopback login and cookie mutations work alongside a configured public origin; untrusted origins remain blocked',async t=>{
 const f=await fixture(t);f.config.publicOrigin='https://control.example.test';
 const login=await fetch(f.url+'/api/login',{method:'POST',headers:{Origin:f.url,'content-type':'application/json'},body:JSON.stringify({token:f.owner.token})});
 assert.equal(login.status,200);const cookie=login.headers.get('set-cookie')!.split(';')[0];
 for(const [origin,status] of [[f.url,201],['https://untrusted.example',403]] as const){
  const r=await fetch(f.url+'/api/projects',{method:'POST',headers:{Cookie:cookie,Origin:origin,'content-type':'application/json'},body:JSON.stringify({name:'Origin test'})});assert.equal(r.status,status);
 }
});

test('configured capability restoration handles legacy empty placeholders and retains later manual overrides',async t=>{
 const f=await fixture(t),route=f.routes['primary-provider'];
 f.app.store.put('model',{...route,capabilities:[],capabilitySource:'operator',discoveryStatus:undefined});
 f.app.catalog.seed(f.owner.user);assert.deepEqual(f.app.store.require<ModelRoute>('model',route.id).capabilities,['chat','tools']);
 assert.equal((await f.api('/api/models/'+route.id,{capabilities:[]},f.owner.token,'PATCH')).status,200);
 f.app.catalog.seed(f.owner.user);assert.deepEqual(f.app.store.require<ModelRoute>('model',route.id).capabilities,[]);
});

test('new projects inherit the configured visible encoder and local uploads acquire real vectors in the background',async t=>{
 const engine=await http(t,async(req,res)=>{let raw='';for await(const part of req) raw+=part;const values=JSON.parse(raw).input;
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:values.map((_,index)=>({index,embedding:[0.4,0.6]}))}));});
 const f=await fixture(t,{embeddingUrl:engine+'/v1'});const seed=f.config.providers.find(p=>p.id==='embedding-provider')!;seed.tag='local';f.config.defaultEmbeddingProviderId=seed.id;
 const created=await f.api('/api/projects',{name:'Encoder ready'});assert.equal(created.status,201);
 assert.equal(created.data.routes.embedding,f.routes['embedding-provider'].id);
 const doc=await f.api('/api/artifacts',{projectId:created.data.id,name:'decision.md',content:'Conservare tutte le righe vuote.'});assert.equal(doc.status,201);
 let count=0;for(let n=0;n<100&&!count;n++){await new Promise(r=>setTimeout(r,10));count=Number(f.app.store.db.prepare('SELECT count(*) AS n FROM knowledge_vectors WHERE encoder=?').get(created.data.routes.embedding)?.n);}
 assert.ok(count>0);
});

test('legacy chat text parts and generation options reach Qwen and each streamed chunk identifies the requested model', async t => {
    const sent: Array<Record<string, any>> = [];
    const endpoint = await http(t, async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        sent.push(JSON.parse(Buffer.concat(chunks).toString()));
        res.writeHead(200, {'content-type': 'text/event-stream'});
        res.end('data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    });
    const f = await fixture(t, {complete: request => completeHttp({...request, connection: {...request.connection, baseUrl: endpoint + '/v1'}})});
    const engine = 'qwen38-uncensored-gufo';
    f.config.providers.push({...f.config.providers[0], id: 'strix-qwen', models: [{model: engine, label: 'Qwen Strix', contextWindow: 131072, capabilities: ['chat']}]});
    f.app.catalog.seed(f.owner.user);
    const route = f.app.catalog.models(f.owner.user).find(model => model.providerId === 'strix-qwen')!;
    const messages = [{role:'developer',content:[{type:'text',text:'Return '},{type:'text',text:'one word.'}]},
        {role:'user',content:[{type:'text',text:'Say OK'}]}];
    const parameters = {model:'qwen',messages,temperature:0,top_p:0.95,stop:['\n\n'],max_tokens:20,max_completion_tokens:32768,
        chat_template_kwargs:{enable_thinking:false,reasoning_effort:'low'}};
    const nonStream = await f.api('/v1/chat/completions', parameters);
    assert.equal(nonStream.status,200);
    assert.equal(nonStream.data.model,'qwen');
    assert(Number.isInteger(nonStream.data.created));
    const payload = sent[0];
    assert.equal(payload.messages[0].role,'system');
    assert.deepEqual(payload.messages.slice(1),[{role:'system',content:'Return one word.'},{role:'user',content:'Say OK'}]);
    assert.equal(payload.model,engine);assert.equal(payload.max_tokens,32768);
    assert.equal(payload.temperature,0);assert.equal(payload.top_p,0.95);assert.deepEqual(payload.stop,['\n\n']);
    assert.deepEqual(payload.chat_template_kwargs,{enable_thinking:false,reasoning_effort:'low'});
    const stream = await fetch(f.url+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+f.owner.token,'content-type':'application/json'},
        body:JSON.stringify({...parameters,stream:true,model:engine})});
    assert.equal(stream.status,200);assert.equal(stream.headers.get('x-yed1z-route'),route.id);
    const content=await stream.text();
    assert.match(content,/data: \[DONE\]/);
    const frames=content.split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)));
    assert(frames.length>=2);
    for(const frame of frames){
        assert.equal(frame.model,engine);assert.equal(frame.created,frames[0].created);assert(Number.isInteger(frame.created));
        assert.equal(frame.id,frames[0].id);assert.equal(frame.object,'chat.completion.chunk');
    }
    assert.equal(frames[0].choices[0].delta.role,'assistant');
    assert.equal(frames.at(-1).choices[0].finish_reason,'stop');
    assert.equal((await f.api('/v1/chat/completions',{...parameters,model:route.id})).data.model,route.id);
    const before=sent.length;
    for(const invalid of [{messages:[{role:'user',content:[{type:'image_url',image_url:{url:'fixture'}}]}]},
        {chat_template_kwargs:{unexpected:true}},{top_p:2},{temperature:-2},{stop:[]},{n:2},{max_completion_tokens:131073}]) {
        assert.equal((await f.api('/v1/chat/completions',{...parameters,...invalid})).status,400);
    }
    assert.equal(sent.length,before);
});

test('Maya variants retain one CUDA account and physical model across public chat, Responses, and project conversations', async t => {
    const upstream: Array<{model: string; ablate: boolean; max_tokens: number}> = [];
    const endpoint = await http(t, async (req, res) => {
        assert.equal(req.url, '/v1/chat/completions');
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        upstream.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(200, {'content-type':'application/json'});
        res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'42'},finish_reason:'stop'}]}));
    });
    const f = await fixture(t, {complete: request => completeHttp(request)});
    const standard = 'glm-5.3-flash', variant = 'glm-5.3-flash-abliterated';
    const base = {model:standard,label:'GLM',contextWindow:131072,capabilities:['chat','tools']};
    f.config.providers.push({id:'cuda-glm',label:'Maya',kind:'openai-compatible',enabled:true,tag:'local',
        baseUrl:endpoint+'/v1',nodeIds:[],resourceGroupIds:['alternate'],models:[base,
            {...base,model:variant,label:'GLM Abliterated',mayaAbliteration:{baseModel:standard}}]});
    f.app.catalog.seed(f.owner.user);
    const catalog = (await f.api('/v1/models')).data.data as Array<{id:string; route_id?:string; underlying_model:string; max_output_tokens?:number; max_input_tokens?:number}>;
    const a = catalog.find(m => m.id === standard)!, b = catalog.find(m => m.id === variant)!;
    assert(a.route_id && b.route_id && a.route_id !== b.route_id);
    assert.deepEqual([b.underlying_model, b.max_input_tokens, b.max_output_tokens], [standard,122880,8192]);
    const chat = (model: string, extra: Record<string,unknown> = {}) => f.api('/v1/chat/completions', {model,messages:[{role:'user',content:'6 times 7?'}],...extra});
    for (const [name,enabled] of [['GLM',false],[variant,true],['glm-abliterated',true],[a.route_id,false],[b.route_id,true]] as const) {
        const reply = await chat(name);
        assert.equal(reply.status,200);
        assert.equal(reply.data.model,name);
        assert.deepEqual([upstream.at(-1)?.model,upstream.at(-1)?.ablate,upstream.at(-1)?.max_tokens],[standard,enabled,8192]);
    }
    const before = upstream.length;
    for (const [name,flag] of [[variant,false],[standard,true]] as const) {
        const reply = await chat(name,{ablate:flag});
        assert.equal(reply.status,400);
        assert.equal(reply.data.error.code,'MODEL_VARIANT');
    }
    assert.equal(upstream.length,before);
    const responses = await f.api('/v1/responses',{model:variant,input:'Six times seven?'});
    assert.equal(responses.status,200);
    assert.deepEqual([upstream.at(-1)?.model,upstream.at(-1)?.ablate],[standard,true]);
    const turn = await f.send(await f.conversation(), {mode:'chat',routeId:b.route_id,text:'Calcola il prodotto di sei e sette.'});
    assert.equal(turn.status,202);
    const run = await f.done(turn.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.routeId,b.route_id);
    assert.deepEqual([upstream.at(-1)?.model,upstream.at(-1)?.ablate],[standard,true]);

    const account = f.app.catalog.resolve(f.owner.user,b.route_id).account;
    f.app.catalog.quota(account,{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000});
    const attempts = upstream.length;
    const blocked = await chat(variant,{routing:{strategy:'auto',fallbackRouteIds:[f.routes['primary-provider'].id],maxWaitMs:0}});
    assert.equal(blocked.status,429);
    assert.equal(upstream.length,attempts);
});

test('only authenticated telemetry includes configured peer and measured IPv4 subnet, with routed peers left unclassified', async t => {
    const f = await fixture(t);
    const base = { from: 'primary', to: 'alternate', label: 'Mesh', status: 'configured' as const };
    f.app.config.links = [
        { ...base, id:'mesh', address:'198.51.100.254' },
        { ...base, id:'routed', address:'192.0.2.19' }
    ];
    const observedAt = new Date().toISOString();
    f.app.catalog.telemetry.set('primary', { nodeId:'primary', status:'online', quality:'measured', observedAt,
        details:{network:[{name:'tb0',addresses:['198.51.100.253/30','2001:db8::1/64'],up:true}]} });
    for (const [url, credential] of [['/api/telemetry',null],['/api/dashboard',null],['/api/dashboard',f.owner.token]]) {
        const response = await f.api(url!,undefined,credential);
        assert.equal(response.status,200);assert.ok(response.data.links.length===2);
        for (const l of response.data.links) { assert.equal(l.address,undefined); assert.equal(l.subnet,undefined); }
        assert.doesNotMatch(JSON.stringify(response.data),/198\.51\.100|192\.0\.2\.19|2001:db8/);
    }
    const authorized = (await f.api('/api/telemetry',undefined,f.owner.token)).data;
    assert.equal(authorized.links[0].address,'198.51.100.254');assert.equal(authorized.links[0].subnet,'198.51.100.252/30');
    assert.equal(authorized.links[0].subnetObservedAt,observedAt);assert.equal(authorized.links[1].address,'192.0.2.19');
    assert.equal(authorized.links[1].subnet,undefined);assert.ok(!JSON.stringify(authorized).includes('198.51.100.253'));
    assert.equal((await f.api('/api/telemetry',undefined,'invalid')).status,401);
});

test('conversation management checks ownership, conflicts, in-flight operations and durable deletion', async t => {
    const f = await fixture(t), c = await f.conversation(), uri = '/api/conversations/' + c.id;
    const outsider = f.app.store.createUser('Another project administrator', 'admin');
    const viewer = f.app.store.createUser('Read-only account', 'viewer');
    const rename = (title: string, expectedTitle?: string, token = f.owner.token) => f.api(uri, {title, expectedTitle}, token, 'PATCH');
    const remove = (token = f.owner.token) => f.api(uri, undefined, token, 'DELETE');
    assert.equal((await rename('Forbidden', c.title, outsider.token)).status, 404);
    assert.equal((await remove(outsider.token)).status, 404);
    assert.equal((await remove(viewer.token)).status, 403);
    assert.equal((await rename('Forbidden', undefined, viewer.token)).status, 403);
    assert.equal((await rename(' ')).status, 400);
    assert.equal((await rename('x'.repeat(201))).status, 400);
    assert.equal((await f.api(uri, {title: 'Valid', messages: []}, f.owner.token, 'PATCH')).status, 400);
    const tooMany = 'Indagine sui tempi di risposta aggiuntivi';
    assert.equal((await rename(tooMany)).status,400);
    assert.equal((await rename('x'.repeat(65))).status,400);
    assert.equal((await f.api('/api/conversations',{projectId:c.projectId,title:tooMany})).status,400);
    const title = 'Indagine sui tempi di risposta';
    assert.equal((await rename('  ' + title + '  ', c.title)).data.title, title);
    assert.equal((await rename(title, c.title)).status, 200);
    assert.equal((await rename('Stale', c.title)).status, 409);
    const started = await f.send(c, {text:'Quali sono i vantaggi di TypeScript?', mode:'chat'});
    assert.equal(started.status, 202);
    const completed = await f.done(started.data);
    assert.equal(completed.status, 'succeeded');
    const parent = (await f.api(uri)).data as Conversation;
    assert.equal(parent.title,title);
    assert.equal((await f.api(uri + '/branch',{messageId:parent.messages[0].id,title:tooMany})).status,400);
    const branch = (await f.api(uri + '/branch', {messageId:parent.messages[0].id})).data as Conversation;
    assert.equal(branch.title,'Ramo · Indagine sui tempi');
    assert.equal(branch.automaticTitle,false);
    const evidence = f.app.store.put('evidence', {id:id('ev'), ownerId:f.owner.user.id, projectId:c.projectId,
        runId:completed.id, kind:'test', title:'Example check', ok:true, output:'PASS', createdAt:now()});
    f.app.store.put('run', {...completed,status:'paused'});
    assert.equal((await remove()).data.code, 'ACTIVE_RUN');
    f.app.store.put('run', {...completed,operations:[{state:'uncertain'}]});
    assert.equal((await remove()).status, 409);
    f.app.store.put('run', completed);

    // Hold the body of a branch request open across deletion, as on a slow mobile connection.
    const received = once(f.app.server, 'request');
    const request = httpRequest(f.url + uri + '/branch', {method:'POST', headers:{
        'Content-Type':'application/json', Authorization:'Bearer ' + f.owner.token
    }});
    const branchReply = once(request,'response');
    request.write('{"messageId":');
    await received;
    const deleted = await remove();
    request.end(JSON.stringify(parent.messages[0].id) + '}');
    const [stale] = await branchReply;
    stale.resume();
    assert.equal(stale.statusCode, 404);
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.data, {ok:true});
    assert.equal((await f.api(uri)).status, 404);
    assert.equal((await f.api(uri + '/deliveries')).status, 404);
    assert.equal((await rename('Resurrected')).status, 404);
    assert.equal((await f.send(c,{text:'ciao'})).status, 404);
    assert.deepEqual((await f.api('/api/conversations/' + branch.id)).data.messages, branch.messages);
    assert.ok(!(await f.api('/api/bootstrap')).data.conversations.some((item:Conversation) => item.id === c.id));
    assert.deepEqual(f.app.store.get('run', completed.id), completed);
    assert.deepEqual(f.app.store.get('evidence', evidence.id), evidence);

    const recoveredDir = await mkdtemp(path.join(tmpdir(), 'yed1z-deleted-thread-'));
    t.after(() => rm(recoveredDir,{recursive:true,force:true}));
    await f.app.store.backup(path.join(recoveredDir,'control.sqlite'));
    await copyFile(path.join(f.app.store.directory,'master.key'),path.join(recoveredDir,'master.key'));
    const recovered = new Store(recoveredDir);
    try {
        recovered.recover();
        assert.equal(recovered.get('conversation',c.id), undefined);
        assert.ok(recovered.get('conversation',branch.id));
        assert.ok(recovered.get('run',completed.id));
    } finally { recovered.close(); }
});

test('deleting a conversation clears only its draft, checkpoint and prompt copy, preserving the dossier', async t => {
    const f = await fixture(t), c = await f.conversation(), other = await f.conversation(), uri = '/api/conversations/' + c.id;
    const run = await f.done((await f.send(c,{mode:'chat',text:'Spiega il collaudo del solo coordinatore.'})).data);
    const draft = (id:string) => '/api/projects/' + c.projectId + '/drafts/' + id;
    for (const thread of [c, other]) assert.equal((await f.api(draft(thread.id),{text:'Draft of '+thread.id,expectedRevision:0},f.owner.token,'PUT')).status,200);
    const pos = {projectId:c.projectId,conversationId:c.id,runId:run.id,view:'control'};
    assert.equal((await f.api('/api/me/position', pos, f.owner.token,'PATCH')).status,200);
    assert.equal((await f.api(uri + '/checkpoint',{expectedRevision:0,objective:'Private note'},f.owner.token,'PUT')).status,200);
    const ctx = '/api/runs/'+run.id+'/context?includeMessages=true';
    const before = (await f.api(ctx)).data;
    assert.ok(before.length && before[0].assembledMessages?.length);
    assert.equal((await f.api(uri,undefined,f.owner.token,'DELETE')).status,200);
    const after = (await f.api(ctx)).data;
    assert.deepEqual(after.map((m:any) => m.promptDigest),before.map((m:any) => m.promptDigest));
    assert.ok(after.every((m:any) => !m.assembledMessages && m.unavailableReason));
    assert.equal((await f.api('/api/runs/'+run.id+'/dossier')).data.run.id,run.id);
    assert.equal((await f.api(uri+'/checkpoint')).status,404);
    assert.equal((await f.api(draft(c.id))).status,404);
    assert.equal((await f.api(draft(other.id))).data.text,'Draft of '+other.id);
    const saved = (await f.api('/api/me/position')).data;
    assert.equal(saved.projectId,c.projectId); assert.equal(saved.view,'control');
    assert.equal(saved.conversationId,undefined); assert.equal(saved.runId,undefined);
    assert.ok(f.app.store.all<{conversationId:string}>('ui-draft').every(d => d.conversationId !== c.id));
    assert.ok(f.app.store.all<{conversationId:string}>('context-checkpoint').every(d => d.conversationId !== c.id));
});

test('new chat titles use the first substantive request and preserve the original Unicode message', async t => {
    const f = await fixture(t), c = await f.conversation();
    const uri = '/api/conversations/' + c.id;
    await f.done((await f.send(c,{mode:'auto',text:'Ciao!'})).data);
    assert.equal((await f.api(uri)).data.title,'Ciao');
    const goal = 'Buongiorno!\nPuoi spiegarmi il terminale in VS Code su Windows?\n🧪 prova del limite';
    const result = await f.send(c, {text:goal, mode:'chat'});
    await f.done(result.data);
    const thread = (await f.api(uri)).data;
    assert.equal(thread.title,'Terminale in VS Code');
    assert.equal(thread.messages[2].text,goal);
    assert.equal(f.calls.length,1,'Naming needs no additional inference');
    await f.done((await f.send(c,{mode:'chat',text:'Ora affrontiamo un altro argomento.'})).data);
    const later=(await f.api(uri)).data;
    assert.equal(later.title,thread.title);
    const rewrite=await f.api(uri+'/rewrite',{text:'Analizza la pipeline CI/CD.',mode:'chat',messageId:thread.messages[2].id,
        expectedLastMessageId:later.messages.at(-1).id,expectedHistoryRevision:0});
    assert.equal(rewrite.status,202);
    await f.done(rewrite.data);
    assert.equal((await f.api(uri)).data.title,'Analizza la pipeline CI/CD');
});

test('automatic titles compact prose and legacy labels without exposing URL details, file parents or code', () => {
    assert.equal(requestTitle('Hello! Please inspect the new checkout form for mobile devices.'),'Inspect new checkout form');
    assert.equal(requestTitle('Quando seleziono un progetto, il menu non si apre.'),'Il menu non si apre');
    assert.equal(requestTitle('Dopo il riavvio il server non si avvia.'),'Il server non si avvia');
    assert.equal(requestTitle('Se avvio dal mio PC locale non vede il terminale come nei server.'),'Non vede il terminale');
    assert.equal(requestTitle('## Migrazione delle API\nDettagli della richiesta'),'Migrazione delle API');
    assert.equal(requestTitle('Apri C:\\Users\\Test\\Progetto\\README.md'),'Apri README.md');
    assert.equal(requestTitle('Verifica https://example.test/workspace?id=private'),'Verifica example.test');
    assert.equal(requestTitle('```ts\nconst example = "private";\n```'),'Snippet example');
    assert.doesNotMatch(requestTitle('Rivedi password=private e configurazione'),/private/);
    const overlong = '🧪'.repeat(33);
    assert.equal(requestTitle(overlong),'🧪'.repeat(31)+'…');
    assert.equal(shortConversationTitle('YGO RPG Project'),'YGO RPG Project');
    const title = 'Il terminale locale non funziona se apro un progetto dal PC';
    assert.equal(shortConversationTitle(title),'Terminale locale non funziona');
    for (const sample of [overlong, title, 'é'.repeat(64), 'Ciao!', 'a '.repeat(10000), '分析服务器性能', '👨‍👨‍👧‍👦'.repeat(20)]) {
        for (const label of [requestTitle(sample),shortConversationTitle(sample),branchTitle(sample),branchTitle(branchTitle(sample))]) {
            assert.ok(validConversationTitle(label),label);
            assert.ok(titleWordCount(label) <= 5 && label.length <= 64 && label.isWellFormed(),label);
        }
    }
});

test('rewriting the first request replaces automatic titles only and renamed history stays canonical',async t=>{
    const f=await fixture(t), c=await f.conversation(), uri='/api/conversations/'+c.id;
    await f.done((await f.send(c,{text:'Analizza i log.',mode:'chat'})).data);
    const rewrite = async (text:string) => {
        const chat=(await f.api(uri)).data as Conversation;
        const edit=await f.api(uri+'/rewrite',{text,mode:'chat',messageId:chat.messages[0].id,
            expectedLastMessageId:chat.messages.at(-1)!.id,expectedHistoryRevision:chat.historyRevision ?? 0});
        assert.equal(edit.status,202);
        await f.done(edit.data);
        return (await f.api(uri)).data as Conversation;
    };
    const auto=await rewrite('Puoi verificare la rete del laboratorio?');
    assert.equal(auto.title,'Verificare la rete del laboratorio');
    const older='Una lunga etichetta usata molto prima dei limiti sui titoli';
    f.app.store.put('conversation',{...auto,title:older,automaticTitle:undefined});
    assert.equal((await f.api(uri)).data.title,older);
    const rename=(expectedTitle:string)=>f.api(uri,{title:'Ciao',expectedTitle},f.owner.token,'PATCH');
    assert.equal((await rename(shortConversationTitle(older))).status,409);
    assert.equal((await rename(older)).status,200);
    const manual=await rewrite('Nuovo argomento di discussione.');
    assert.equal(manual.title,'Ciao');
    assert.equal(manual.automaticTitle,false);
});

for (const phase of ['before-output','text','tool','reasoning'] as const) {
    test('model-selected chat handles quota refusal at ' + phase + ' without changing model or replaying output', async t => {
        let refusedId = '';
        const f = await fixture(t, { complete: async request => {
            if (request.connection.accountId === refusedId) {
                if (phase === 'text') request.onText('Risposta parziale');
                if (phase === 'tool') request.onToolDelta?.({index:0,id:'call',function:{arguments:'{'}});
                if (phase === 'reasoning') request.onReasoning?.('Provider event');
                throw Object.assign(new Error('Quota reached'),{status:429});
            }
            request.onText('Risposta completa');
            return answer('Risposta completa');
        }});
        const first = f.routes['primary-provider'];
        const other = f.app.catalog.addAccount(f.owner.user,first.providerId,'Second');
        f.app.store.put('account',{...other,status:'ready'});
        const route = f.app.store.put<ModelRoute>('model',{...first,id:id('mdl'),accountId:other.id});
        refusedId = first.accountId;
        f.app.catalog.quota(f.app.store.require<Account>('account',first.accountId),{state:'known',source:'provider-headers',observedAt:now(),remainingRequests:100});
        const conversation = (await f.api('/api/conversations',{projectId:f.project.id,routeId:first.id,accountSelection:'same-model'})).data as Conversation;
        const offered = await f.send(conversation,{text:'Spiegami come funziona la cache',mode:'chat'});
        assert.equal(offered.status,202);
        const run = await f.done(offered.data);
        assert.deepEqual(f.calls.map(call=>call.model.id),phase==='before-output' ? [first.model,first.model] : [first.model]);
        if (phase !== 'before-output') {
            assert.ok(['interrupted','failed'].includes(run.status));
            return;
        }
        assert.equal(run.status,'succeeded',run.error);
        assert.deepEqual(f.calls.map(call=>call.connection.accountId),[first.accountId,other.id]);
        assert.equal(run.tasks[0].routing?.chosenRouteId,route.id);
        assert.equal(run.tasks[0].routing?.accountDecision?.accountId,other.id);
        const saved = f.app.store.require<Conversation>('conversation',conversation.id);
        assert.equal(saved.routeId,first.id);
        assert.equal(saved.accountSelection,'same-model');
        assert.equal(saved.messages.at(-1)?.routeId,route.id);
        const continued = await f.send(saved,{text:'Approfondisci la spiegazione della cache',mode:'chat'});
        assert.equal((await f.done(continued.data)).status,'succeeded');
        assert.equal(f.calls.at(-1)?.connection.accountId,other.id);
    });
}

test('a shared project resolves the selected model on each operator’s accounts and rejects a guessed foreign route', async t => {
    const f = await fixture(t);
    const member = f.app.store.createUser('Second operator','operator');
    const selected = f.routes['primary-provider'];
    const original = f.app.store.require<Account>('account',selected.accountId);
    f.app.store.put('account',{...original,shared:false});
    const own = f.app.catalog.addAccount(member.user,selected.providerId,'Personal');
    const ownRoute = f.app.store.put<ModelRoute>('model',{...selected,id:id('mdl'),accountId:own.id});
    f.app.store.put('project',{...f.project,memberIds:[member.user.id],routing:{strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[]}});
    const state = (await f.api('/api/bootstrap',undefined,member.token)).data as Bootstrap;
    assert.equal(state.projects[0].routes.primary,ownRoute.id);
    assert.ok(!state.models.some(route=>route.accountId===original.id));
    assert.equal((await f.api('/api/conversations',{projectId:f.project.id,routeId:selected.id,accountSelection:'same-model'},member.token)).status,404);
    const c = (await f.api('/api/conversations',{projectId:f.project.id},member.token)).data as Conversation;
    const started = await f.api('/api/conversations/'+c.id+'/messages',{text:'Spiegami la cache',mode:'chat'},member.token);
    assert.equal(started.status,202);
    assert.equal((await f.done(started.data)).status,'succeeded');
    assert.deepEqual(f.calls.map(call=>call.connection.accountId),[own.id]);
    assert.equal(f.app.store.require<Project>('project',f.project.id).routes.primary,selected.id);
});

test('OpenAI HTTP clients can opt into account pooling by model name, while route IDs and legacy ambiguity remain compatible', async t => {
    const f = await fixture(t);
    const first = f.routes['primary-provider'],other = f.app.catalog.addAccount(f.owner.user,first.providerId,'Second');
    f.app.store.put('account',{...other,status:'ready'});
    const route = f.app.store.put<ModelRoute>('model',{...first,id:id('mdl'),accountId:other.id});
    f.app.catalog.quota(other,{state:'known',source:'provider-headers',observedAt:now(),remainingRequests:77});
    const body = {model:first.model,messages:[{role:'user',content:'Spiegami la cache'}]};
    assert.equal((await f.api('/v1/chat/completions',body)).status,400);
    const pooled = await f.api('/v1/chat/completions',{...body,routing:{strategy:'auto',accountSelection:'same-model'}});
    assert.equal(pooled.status,200);
    assert.equal(pooled.data.model,route.id);
    assert.equal(f.calls[0].connection.accountId,other.id);
    const pinned = await f.api('/v1/chat/completions',{...body,model:first.id});
    assert.equal(pinned.status,200);
    assert.equal(f.calls[1].connection.accountId,first.accountId);
});

test('exact local deployment rotates accounts only on its selected machine while a public model name retains its pool', async t => {
    const f = await fixture(t);
    const anchor = f.routes['primary-provider'];
    for (const [node, quota] of [['primary', 20], ['alternate', 70]] as const) {
        const account = f.app.catalog.addAccount(f.owner.user, anchor.providerId, node);
        f.app.store.put('account', {...account, status:'ready'});
        f.app.store.put<ModelRoute>('model', {...anchor, id:'model-'+node, accountId:account.id, nodeIds:[node], resourceGroupIds:[node]});
        f.app.catalog.quota(account,{state:'known',source:'provider-headers',observedAt:now(),remainingRequests:quota});
    }
    const routing = {strategy:'auto',accountSelection:'same-model'};
    const body = {messages:[{role:'user',content:'Hello from Copilot'}],routing};
    const request = (model: string) => f.api('/v1/chat/completions',{...body,model});
    const exact = await request(anchor.id);
    assert.equal(exact.status,200); assert.equal(exact.data.model,'model-primary');
    const named = await request(anchor.model);
    assert.equal(named.status,200); assert.equal(named.data.model,'model-alternate');
    const pool = configureTaskModelPool(f.app.catalog, f.owner.user, f.project, {coder:[anchor.id, 'model-primary', 'model-alternate']});
    assert.deepEqual(pool?.coder,[anchor.id,'model-alternate']);
    const project = f.app.store.put('project', {...f.project, taskModelPool:pool});
    const run = {projectId:project.id, permissions:{write:true,commands:true},spec:{targetId:project.targetId, taskModelPool:pool}} as Run;
    const planned = availableTaskModels(f.app.catalog,f.owner.user,run);
    assert.equal(planned.length,2);
    assert.notEqual(planned[0].key,planned[1].key);
    assert.deepEqual(planned.map(choice => choice.facts?.profiles.length).sort(),[1,2]);
    f.app.store.put('project', {...project,taskModelPool:{coder:['model-alternate']}});
    const remaining = availableTaskModels(f.app.catalog,f.owner.user,run);
    assert.deepEqual(remaining.map(choice => [choice.key, choice.requestedRouteId]),[[planned[1].key,'model-alternate']]);
    assert.deepEqual(availableTaskModels(f.app.catalog,f.owner.user,run,anchor.id),[]);
    f.app.catalog.seed(f.owner.user);
    assert.deepEqual(f.app.store.require<ModelRoute>('model','model-alternate').nodeIds,['alternate']);
    assert.deepEqual(f.app.store.require<ModelRoute>('model','model-alternate').resourceGroupIds,['alternate']);
});

test('changing a task model while admission is queued withdraws its old lease before dispatch', async t => {
    const f = await fixture(t), thread = await f.conversation();
    const hold = await f.app.scheduler.acquire(['primary'],AbortSignal.timeout(5000));
    try {
        const offered = await f.send(thread,{text:'Spiegami una cache associativa',mode:'chat',routing:{strategy:'pinned',fallbackRouteIds:[],maxWaitMs:3000}});
        assert.equal(offered.status,202);
        const deadline = Date.now()+1000;
        while (!f.app.scheduler.queue.length && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,5));
        assert.equal(f.app.scheduler.queue.length,1);
        const task = f.app.store.require<Run>('run',offered.data.id).tasks[0];
        const alternate = f.routes['alternate-provider'];
        const change = await f.api('/api/tasks/'+task.id+'/route',{routeId:alternate.id,accountSelection:'same-model'});
        assert.equal(change.status,200);
        const run = await f.done(offered.data);
        assert.equal(run.status,'succeeded',run.error);
        assert.deepEqual(f.calls.map(call=>call.model.id),[alternate.model]);
        assert.equal(run.tasks[0].routing?.accountDecision?.accountId,alternate.accountId);
        assert.equal(f.app.scheduler.queue.length,0);
    } finally { hold(); }
});

test('switching a queued server lookup retains both search and read rounds, including after pause and resume', async t => {
    const f = await fixture(t);
    await mkdir(path.join(f.workspace,'nested'));
    await writeFile(path.join(f.workspace,'nested/base.txt'),'observed fixture bytes');
    const primary = f.routes['primary-provider'], alternate = f.routes['alternate-provider'];
    for (const scenario of ['direct','pinned','same-model','resume']) {
        const queued = scenario !== 'direct', base = queued ? primary : alternate;
        const created = await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId:base.id});
        assert.equal(created.status,201);
        const startCalls = f.calls.length;
        const hold = queued ? await f.app.scheduler.acquire(['primary'],AbortSignal.timeout(6000)) : undefined;
        try {
            const sent = await f.send(created.data.conversation,{text:"C'è un file base.txt in questo workspace ? cosa c'è scritto dentro ?",routeId:base.id,
                mode:'chat',routing:{strategy:'pinned',fallbackRouteIds:[],maxWaitMs:4000}});
            assert.equal(sent.status,202);
            if (queued) {
                const deadline = Date.now()+1500;
                while (!f.app.scheduler.queue.length && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,5));
                assert.equal(f.app.scheduler.queue.length,1);
                const initial = f.app.store.require<Run>('run',sent.data.id);
                assert.equal(initial.budget.callsUsed,0);
                if (scenario==='resume') f.app.store.events.on('event', event=>{
                    if (event.runId===initial.id && event.type==='inference.completed' && f.calls.length===startCalls+1)
                        f.app.orchestrator.control(f.owner.user,initial.id,'pause');
                });
                const changed = await f.api('/api/tasks/'+initial.tasks[0].id+'/route',{routeId:alternate.id,...(scenario==='same-model'?{accountSelection:'same-model'}:{})});
                assert.equal(changed.status,200);
                assert.equal(changed.data.budget.maxModelCalls,initial.budget.maxModelCalls);
            }
            let run = await f.done(sent.data);
            if (scenario==='resume') {
                assert.equal(run.status,'paused',run.error);
                assert.equal(run.budget.callsUsed,1);
                f.app.orchestrator.control(f.owner.user,run.id,'resume');
                run = await f.done(run);
            }
            assert.equal(run.status,'succeeded',run.error);
            assert.equal(run.spec?.serverId,'configured:target');
            assert.equal(run.budget.maxModelCalls,sent.data.budget.maxModelCalls);
            assert.equal(run.budget.callsUsed,scenario==='resume' ? 3 : 2);
            assert.deepEqual(f.calls.slice(startCalls).map(call=>call.model.id),Array(run.budget.callsUsed).fill(alternate.model));
            const tools=run.tasks.at(-1)!.evidenceIds.map(id=>f.app.store.require<{title:string}>('evidence',id).title);
            assert.deepEqual(tools,['find_files','read_file']);
            assert.match(run.summary ?? '',/observed fixture bytes/);
        } finally { hold?.(); }
    }
});

test('an explicit dashboard pin survives reconnect and refuses cooldown until the operator chooses the model pool', async t => {
    const f = await fixture(t);
    const model = f.routes['primary-provider'];
    const other = f.app.catalog.addAccount(f.owner.user,model.providerId,'Alternative');
    const sibling = f.app.store.put<ModelRoute>('model',{...model,id:id('mdl'),accountId:other.id});
    const created = await f.api('/api/conversations',{projectId:f.project.id,routeId:model.id,accountSelection:'pinned'});
    assert.equal(created.status,201);
    const first = await f.send(created.data,{mode:'chat',text:'Spiegami una cache'});
    assert.equal((await f.done(first.data)).status,'succeeded');
    f.app.catalog.quota(f.app.store.require<Account>('account',model.accountId),{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000});
    const reloaded = (await f.api('/api/conversations/'+created.data.id)).data as Conversation;
    assert.equal(reloaded.accountSelection,'pinned');
    assert.equal((await f.send(reloaded,{mode:'chat',text:'Approfondisci la spiegazione'})).status,429);
    const pooled = await f.send(reloaded,{mode:'chat',text:'Approfondisci la spiegazione',routing:{strategy:'auto',accountSelection:'same-model'}});
    const run = await f.done(pooled.data);
    assert.equal(run.status,'succeeded');
    assert.equal(run.tasks[0].routeId,sibling.id);
    assert.deepEqual(f.calls.map(call=>call.connection.accountId),[model.accountId,other.id]);
});

test('legacy project roles and an archived family representative reopen on the visible sibling without modifying history', async t => {
    const f = await fixture(t);
    const member = f.app.store.createUser('Second operator','operator');
    const original = f.routes['primary-provider'];
    const a = f.app.store.require<Account>('account',original.accountId);
    f.app.store.put('account',{...a,shared:false});
    const other = f.app.catalog.addAccount(member.user,original.providerId,'Other operator');
    const sibling = f.app.store.put<ModelRoute>('model',{...original,id:id('mdl'),accountId:other.id});
    f.app.store.put('project',{...f.project,memberIds:[member.user.id]});
    const shared = (await f.api('/api/bootstrap',undefined,member.token)).data as Bootstrap;
    assert.deepEqual(shared.projects[0].routes,{primary:sibling.id,coder:sibling.id,reviewer:sibling.id});
    const old = await f.conversation();
    const history = [{id:id('msg'),role:'assistant' as const,text:'Prima risposta',routeId:original.id,createdAt:now()}];
    f.app.store.put('conversation',{...old,routeId:original.id,ownerId:member.user.id,messages:history});
    const path = '/api/conversations/'+old.id;
    const reply = await f.api(path+'/messages',{mode:'chat',text:'Approfondisci la risposta',routing:{strategy:'auto',accountSelection:'same-model'}},member.token);
    assert.equal(reply.status,202);
    assert.equal((await f.done(reply.data)).status,'succeeded');
    assert.deepEqual((await f.api(path,undefined,member.token)).data.messages[0],history[0]);
    f.app.store.put('model',{...sibling,enabled:false,archived:true});
    const another = f.app.store.put<ModelRoute>('model',{...sibling,id:id('mdl')});
    const reopened = (await f.api(path,undefined,member.token)).data as Conversation;
    assert.equal(reopened.routeId,another.id);
    assert.equal(reopened.messages[0].routeId,original.id);
});

function taskMenu(request: InferenceRequest): Array<{role:'coder'|'researcher';modelKey:string;label:string}> {
    const prompt = request.messages.map(message=>message.content).join('\n');
    const menu = prompt.match(/Authorized task models \(data\):\n([^\n]+)/u);
    assert.ok(menu,'Planner receives currently admitted models');
    return JSON.parse(menu[1]);
}

test('a planner delegates two serial writers to authorized models and the receipts identify both actual writes',async t=>{
    const roles:string[]=[];
    const f=await fixture(t,{complete:async request=>{
        const role=request.messages.find(m=>m.role==='system')?.content.match(/Your role: ([a-z]+)/u)?.[1];
        assert.ok(role);
        roles.push(role);
        if(role==='primary'){
            const menu=taskMenu(request);
            assert.ok(menu.every(m=>Object.keys(m).sort().join(',')==='facts,label,modelKey,role'));
            assert.ok(!JSON.stringify(menu).includes('accountId'));
            assert.ok(!JSON.stringify(menu).includes('requestedRouteId'));
            assert.deepEqual(menu.map(m=>m.label),['primary-model','alternate-model']);
            return answer(JSON.stringify({tasks:menu.map((m,i)=>({id:'part'+i,title:m.label,role:'coder',instruction:'Create '+m.label+'.txt',modelKey:m.modelKey,dependsOn:[]}))}));
        }
        if(role==='reviewer')return answer(JSON.stringify({approved:true,issues:[],summary:'Both files match their assignments.'}));
        assert.equal(role,'coder');
        if(!request.messages.some(m=>m.role==='tool'))
            return answer('',[{id:'write-'+request.model.id,name:'write_file',arguments:JSON.stringify({path:request.model.id+'.txt',content:request.model.id})}]);
        return answer('File created.');
    }});
    const old=f.routes['primary-provider'], other=f.routes['alternate-provider'];
    const account=f.app.catalog.addAccount(f.owner.user,other.providerId,'Other quota');
    f.app.store.put('account',{...account,status:'ready'});
    const twin=f.app.store.put<ModelRoute>('model',{...other,id:id('mdl'),accountId:account.id});
    f.app.catalog.quota(account,{state:'known',source:'provider-headers',observedAt:now(),remainingRequests:90});
    const update=await f.api('/api/projects/'+f.project.id,{teamModelGuidance:true,taskModelPool:{coder:[old.id,other.id,twin.id]}},f.owner.token,'PATCH');
    assert.equal(update.status,200);
    assert.deepEqual(update.data.taskModelPool,{coder:[old.id,other.id]});
    const submitted=await f.send(await f.conversation(),{mode:'mission',text:'Implementa due file nel progetto',routeId:old.id,routing:{strategy:'pinned',fallbackRouteIds:[]},permissions:{write:true,commands:true},maxIterations:1});
    assert.equal(submitted.status,202);
    const run=await f.done(submitted.data);
    assert.equal(run.status,'succeeded',run.error);
    const writers=run.tasks.filter(task=>task.role==='coder');
    assert.equal(writers.length,2);
    assert.deepEqual(writers.map(task=>task.plannerModel?.label),[old.model,other.model]);
    assert.deepEqual(writers.map(task=>task.routing?.chosenRouteId),[old.id,twin.id]);
    assert.equal(writers[1].routing?.accountDecision?.accountId,account.id);
    assert.deepEqual(roles,['primary','coder','coder','coder','coder','reviewer']);
    for(const model of [old,other])assert.equal(await readFile(path.join(f.workspace,model.model+'.txt'),'utf8'),model.model);
    assert.deepEqual(run.spec?.taskModelPool,{coder:[old.id,other.id]});
    assert.equal(run.spec?.teamModelGuidance,true);
    assert.equal(f.app.store.replay(f.owner.user.id).filter(e=>e.type==='plan.created')[0].data?.assignments instanceof Array,true);
});

for(const scenario of ['forged','wrong-role','revoked-during-planning','revoked-between-workers','revoked-during-activation','partial-429'] as const){
    test('delegated model authorization rejects '+scenario+' without a cross-model retry',async t=>{
        let workerCalls=0;
        let revoke=()=>{};
        const f=await fixture(t,{complete:async request=>{
            const role=request.messages.find(m=>m.role==='system')?.content.match(/Your role: ([a-z]+)/u)?.[1];
            if(role==='primary'){
                const menu=taskMenu(request);
                const m=menu.find(m=>m.label==='alternate-model' && m.role===(scenario==='wrong-role'?'researcher':'coder'))!;
                if(scenario==='revoked-during-planning')revoke();
                const first={id:'first',title:'First',role:'coder',instruction:'Analyze the worker output.',dependsOn:[],modelKey:scenario==='forged'?'m_'+'1'.repeat(24):m.modelKey};
                const second={...first,id:'second',title:'Second',dependsOn:['first']};
                return answer(JSON.stringify({tasks:scenario==='revoked-between-workers'?[first,second]:[first]}));
            }
            workerCalls++;
            assert.equal(request.model.id,'alternate-model','Cross-model worker prohibited');
            if(scenario==='revoked-between-workers')revoke();
            if(scenario==='partial-429'){ request.onText('Retained partial output'); throw Object.assign(new Error('limited'),{status:429}); }
            return answer('No changes.');
        }});
        const other=f.routes['alternate-provider'];
        if(scenario==='revoked-during-activation') {
            const peer=f.app.store.createUser('Private account owner','operator');
            const account=f.app.store.put<Account>('account',{...f.app.store.require<Account>('account',other.accountId),ownerId:peer.user.id,shared:false,grantedUserIds:[f.owner.user.id]});
            const second=f.app.catalog.addAccount(f.owner.user,other.providerId,'Another authorized account');
            f.app.store.put('account',{...second,status:'ready'});
            f.app.store.put('model',{...other,id:id('mdl'),accountId:second.id});
            f.app.catalog.quota(account,{state:'known',source:'provider-headers',observedAt:now(),remainingRequests:99});
            const activate=f.app.orchestrator.activate.bind(f.app.orchestrator);
            f.app.orchestrator.activate=async(...args)=>{
                await activate(...args);
                if(args[3].role==='coder') {
                    assert.equal(args[3].routeId,other.id);
                    f.app.store.put('account',{...account,grantedUserIds:[]});
                }
            };
        }
        const pool={coder:[other.id],researcher:[other.id]};
        assert.equal((await f.api('/api/projects/'+f.project.id,{taskModelPool:pool},f.owner.token,'PATCH')).status,200);
        revoke=()=>f.app.store.put('project',{...f.project,taskModelPool:{}});
        const submitted=await f.send(await f.conversation(),{mode:'mission',text:'Analizza la struttura del codice',permissions:{write:true,commands:true},maxIterations:3,routing:{strategy:'auto',fallbackRouteIds:[f.routes['primary-provider'].id]}});
        const run=await f.done(submitted.data);
        assert.ok(['failed','interrupted'].includes(run.status),run.status);
        assert.equal(workerCalls,['revoked-between-workers','partial-429'].includes(scenario)?1:0);
        assert.equal(run.tasks.filter(task=>task.role==='primary').length,1,'No silent replan on explicit assignment rejection');
        assert.ok(!run.tasks.some(task=>task.role==='reviewer'));
    });
}

test('task model pool bounds and project visibility reject guessed routes, private profiles and invalid roles',async t=>{
    const f=await fixture(t);
    const model=f.routes['primary-provider'];
    const peer=f.app.store.createUser('Peer','operator');
    const owner=f.app.store.require<Account>('account',model.accountId);
    f.app.store.put('account',{...owner,shared:false});
    const own=f.app.catalog.addAccount(peer.user,model.providerId,'Peer private');
    const visible=f.app.store.put<ModelRoute>('model',{...model,id:id('mdl'),accountId:own.id});
    f.app.store.put('project',{...f.project,memberIds:[peer.user.id]});
    const url='/api/projects/'+f.project.id;
    assert.equal((await f.api(url,{taskModelPool:{coder:[visible.id]}},f.owner.token,'PATCH')).status,404);
    assert.equal((await f.api(url,{taskModelPool:{reviewer:[model.id]}},f.owner.token,'PATCH')).status,400);
    assert.equal((await f.api(url,{taskModelPool:{coder:Array(17).fill(model.id)}},f.owner.token,'PATCH')).status,400);
    assert.equal((await f.api(url,{taskModelPool:{coder:[model.id]}},f.owner.token,'PATCH')).status,200);
    const projected=(await f.api('/api/bootstrap',undefined,peer.token)).data as Bootstrap;
    assert.deepEqual(projected.projects[0].taskModelPool,{coder:[visible.id]});
    assert.equal((await f.api(url,{taskModelPool:{researcher:[visible.id]}},peer.token,'PATCH')).status,403);
    const administrator=f.app.store.createUser('Other admin','admin');
    const changed=await f.api(url,{description:'Update shared project'},administrator.token,'PATCH');
    assert.equal(changed.status,200);
    assert.deepEqual(changed.data.taskModelPool,{coder:[]});
    assert.deepEqual(f.app.store.require<Project>('project',f.project.id).taskModelPool,{coder:[model.id]});
});

test('personal Antigravity does not substitute a workspace reviewer; an explicitly selected HTTP route can run the mission',async t=>{
    const f=await fixture(t,{complete:async req=>{
        const role=req.messages.find(m=>m.role==='system')?.content.match(/Your role: ([a-z]+)/u)?.[1];
        return role==='primary' ? answer(JSON.stringify({tasks:[{id:'read',title:'Read',role:'researcher',instruction:'Assess the supplied text',dependsOn:[]}]}))
            : role==='reviewer' ? answer(JSON.stringify({approved:true,summary:'Reviewed',issues:[]})) : answer('Read complete.');
    }});
    f.config.isolatedAntigravityText=true;
    const base=f.routes['alternate-provider'];
    const p=f.app.store.require<Provider>('provider',base.providerId);
    const acp=f.app.store.put<Provider>('provider',{...p,id:'acp',kind:'antigravity',command:'missing-test-binary',tag:'cloud'});
    const account=f.app.store.put<Account>('account',{...f.app.store.require<Account>('account',base.accountId),id:'acp-a',providerId:acp.id,status:'ready'});
    const route=f.app.store.put<ModelRoute>('model',{...base,id:'acp-m',accountId:account.id,providerId:acp.id,model:'sonnet'});
    f.app.store.put('project',{...f.project,routes:{primary:route.id,researcher:base.id}});
    const c=await f.conversation();
    for(const routing of [{strategy:'pinned'},{strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[]}]){
        const declined=await f.send(c,{mode:'mission',text:'Analizza i documenti',routing});
        assert.equal(declined.status,409);
        assert.match(JSON.stringify(declined.data),/Agenti → Revisore/);
    }
    assert.deepEqual(f.app.store.require<Conversation>('conversation',c.id).messages,[]);
    assert.equal(f.app.store.all<Run>('run').length,0);
    assert.equal(f.calls.length,0);
    const twin=f.app.store.put<ModelRoute>('model',{...base,id:'http-sonnet',model:route.model});
    f.app.catalog.quota(f.app.store.require<Account>('account',base.accountId),{state:'known',source:'provider-headers',observedAt:now(),remainingRequests:90});
    const accepted=await f.send(c,{mode:'mission',routeId:twin.id,text:'Analizza i documenti',routing:{strategy:'auto',accountSelection:'same-model'},maxIterations:1});
    assert.equal(accepted.status,202);
    const run=await f.done(accepted.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.tasks.find(t=>t.role==='reviewer')?.routeId,twin.id);
});

test('balanced team projects live roles into existing and new conversations without replacing saved choices or widening a revoked pool', async t => {
    const f = await fixture(t, {
        defaultMissionPlanner: {providerId:'primary-provider',model:'primary-model'},
        defaultConversationModel: {providerId:'primary-provider',model:'primary-model'},
        complete:async request => {
            const role = request.messages.find(m => m.role==='system')?.content.match(/Your role: ([a-z]+)/u)?.[1];
            if (role === 'primary') {
                const menu = taskMenu(request);
                assert.deepEqual(menu.map(m => [m.role,m.label]), [['coder','primary-model'],['researcher','primary-model']]);
                return answer(JSON.stringify({tasks:[{id:'inspect',role:'researcher',title:'Inspect',instruction:'Report the visible files',dependsOn:[]}]}));
            }
            if (role === 'reviewer') return answer(JSON.stringify({approved:true,issues:[],summary:'Checked'}));
            return answer('Reviewed.');
        }
    });
    const planner = f.routes['primary-provider'], external = f.routes['alternate-provider'];
    const existing = await f.conversation();
    const saved = f.app.store.put('conversation',{...existing,routeId:external.id,intentRouting:false});
    f.app.store.put('project',{...f.project,routes:{}});
    const bootstrap = async () => (await f.api('/api/bootstrap')).data as Bootstrap;
    const project = (await bootstrap()).projects[0];
    assert.deepEqual(project.routes,{});
    assert.deepEqual(project.teamDefaults?.routes,{primary:planner.id,coder:planner.id,researcher:planner.id,reviewer:planner.id});
    assert.equal(f.app.store.require<Project>('project',project.id).teamDefaults,undefined);
    assert.equal((await bootstrap()).conversations.find(c=>c.id===saved.id)?.routeId,external.id);
    for (const chat of [saved,await f.conversation()]) {
        const sent = await f.send(chat,{mode:'mission',text:'Analizza i file di progetto.',maxIterations:1});
        assert.equal(sent.status,202,JSON.stringify(sent.data));
        const run = await f.done(sent.data);
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(run.routeId,chat.id===saved.id ? external.id : planner.id);
        assert.equal(run.spec?.teamModelGuidance,true);
        assert.deepEqual(run.spec?.balancedTeam?.pools,['coder','researcher']);
        assert.equal(run.tasks.find(task=>task.role==='researcher')?.plannerModel?.requestedRouteId,planner.id);
        assert.equal(run.tasks.find(task=>task.role==='reviewer')?.routeId,planner.id);
        assert.equal(availableTaskModels(f.app.catalog,f.owner.user,run).length,2);
        // An older run with no marker cannot regain a grant from the defaults.
        assert.equal(availableTaskModels(f.app.catalog,f.owner.user,{...run,spec:{...run.spec!,balancedTeam:undefined}}).length,0);
        const patch = (body:unknown) => f.api('/api/projects/'+project.id,body,f.owner.token,'PATCH');
        assert.equal((await patch({taskModelPool:{coder:[]},teamModelGuidance:false})).status,200);
        const after = (await bootstrap()).projects[0];
        assert.deepEqual(after.taskModelPool,{coder:[]});
        assert.equal(after.teamModelGuidance,false);
        assert.deepEqual(availableTaskModels(f.app.catalog,f.owner.user,run).map(m=>m.role),['researcher']);
        assert.equal((await patch({taskModelPool:{},teamModelGuidance:true})).status,200);
    }
    f.app.store.put('model',{...planner,enabled:false});
    assert.equal((await bootstrap()).projects[0].teamDefaults,undefined);
});

for (const failure of ['idle','truncated','output limit'] as const) {
    test('chat accepts a new message after '+failure+' without replaying a partial proposal', async t => {
        let calls = 0;
        const f = await fixture(t, {complete:async request => {
            if (++calls > 1) return answer('Nuova risposta completa.');
            request.onToolDelta?.({index:0, id:'never-dispatch', function:{name:'write_file',arguments:'{"path":"incomplete.txt"'}});
            if (failure === 'output limit') return {...answer(''),finishReason:'length'};
            throw new AdapterError('Stream failed', 200, undefined, failure === 'idle' ? 'timeout' : 'incomplete_stream');
        }});
        const thread = await f.conversation();
        const sent = await f.send(thread,{text:'Descrivi il formato CSV.',mode:'chat',
            routing:{strategy:'auto',fallbackRouteIds:[f.routes['alternate-provider'].id]}});
        const failed = await f.done(sent.data);
        assert.equal(failed.status,'failed',failed.error);
        assert.equal(failed.errorCode, failure === 'idle' ? 'MODEL_IDLE_TIMEOUT' : failure === 'truncated' ? 'MODEL_STREAM_INCOMPLETE' : 'OUTPUT_LIMIT');
        assert.equal(failed.operations?.length ?? 0,0);
        assert.equal(calls,1);
        assert.doesNotMatch(JSON.stringify(f.app.store.require<Conversation>('conversation',thread.id)),/never-dispatch|incomplete\.txt/);
        const next = await f.send(thread,{text:'Descrivi il formato JSON.',mode:'chat'});
        assert.equal(next.status,202);
        assert.equal((await f.done(next.data)).status,'succeeded');
        assert.equal(calls,2);
    });
}

for (const transport of ['native', 'json']) test('direct '+transport+' chat keeps receipts and continues past 128 tool rounds', async t => {
    const json = transport === 'json';
    const last = 130;
    const writeRound = json ? 129 : 1;
    const approvals: number[] = [];
    let call = 0;
    const f = await fixture(t, {
        providers: [{id:'test',label:'Fixture',kind:'openai-compatible',enabled:true,baseUrl:'http://127.0.0.1:1/v1',
            tag:json?'local':'cloud',nodeIds:[],resourceGroupIds:[],models:[{model:'test',label:'Fixture',contextWindow:32768,
                capabilities:['chat','tools'],...(json && {harnessToolTransport:'json-proposals'})}]}],
        complete: async request => {
            call++;
            assert.equal(!!request.tools?.length,!json);
            if (call > last) {
                const wire = JSON.stringify(request.messages);
                assert.match(wire,/PARTIAL TOOL HISTORY/);
                assert.match(wire,/row-130-done/);
                return answer(json ? '{"answer":"row-130-done"}' : 'row-130-done');
            }
            const tool = call===writeRound ? 'write_file' : 'read_file';
            const args = call===writeRound ? {path:'note.txt',content:'saved'} : {path:'sample.txt',startLine:call,endLine:call};
            request.onToolDelta?.({index:0,id:'round-'+call,function:{name:tool}});
            return json ? answer(JSON.stringify({tool,arguments:args})) :
                answer('',[{id:'round-'+call,name:tool,arguments:JSON.stringify(args)}]);
        }
    });
    const routeId = f.routes.test.id;
    f.app.store.events.on('event', event => {
        if (event.type !== 'approval.created') return;
        approvals.push(call);
        setImmediate(()=>f.app.orchestrator.decide(f.owner.user,String(event.data?.approvalId),true));
    });
    await writeFile(path.join(f.workspace,'sample.txt'),Array.from({length:last},(_,i)=>'row-'+(i+1)+'-done').join('\n'));
    const opened = await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId});
    assert.equal(opened.status,201);
    const chat = opened.data.conversation as Conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId,text:'Prepara una nota, poi controlla il contenuto della cartella e riporta il risultato.',permissions:{write:!json,commands:false,deploy:false}});
    assert.equal(accepted.status,202);
    const run=await f.done(accepted.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(approvals,json?[129]:[]);
    assert.equal(run.budget.maxModelCalls,32_768);
    assert.equal(run.budget.maxDurationMs,604_800_000);
    assert.equal(run.budget.callsUsed,last+1);
    assert.equal(run.operations?.length,1);
    assert.equal(await readFile(path.join(f.workspace,'note.txt'),'utf8'),'saved');
    const saved=(await f.api('/api/conversations/'+chat.id)).data as Conversation;
    const reply=saved.messages.at(-1)!;
    assert.equal(reply.text,'row-130-done');
    assert.equal(reply.actions?.length,last);
    assert.equal(new Set(reply.actions?.map(a=>a.evidenceId)).size,last);
    assert.ok(reply.actions?.every(a=>a.status==='succeeded' && a.evidenceId));
});

for (const refused of [false,true]) test('a repeating chat closes from receipts and never executes a final proposal, refused='+refused,async t=>{
    let calls = 0, closed = false;
    const f = await fixture(t,{complete:async request=>{
        calls++;
        if (closed) return answer('Nuovo turno.');
        if (!request.tools?.length) {
            closed = true;
            assert.match(JSON.stringify(request.messages),/Recent tools produced no new observations/);
            return refused ? answer('',[{id:'effect',name:'write_file',arguments:'{"path":"note.txt","content":"unexpected"}'}]) : answer('Nota verificata.');
        }
        assert.ok(calls<20);
        if (calls===1) return answer('',[{id:'write',name:'write_file',arguments:'{"path":"note.txt","content":"saved"}'}]);
        return answer('',[{id:'read-'+calls,name:'read_file',arguments:'{"path":"note.txt"}'}]);
    }});
    const routeId=f.routes['primary-provider'].id;
    const opened=await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId});
    const chat=opened.data.conversation as Conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId,text:'Prepara una nota, poi controlla il contenuto della cartella e riporta il risultato.',permissions:{write:true,commands:false,deploy:false}});
    const run=await f.done(accepted.data);
    assert.equal(run.status,refused?'failed':'succeeded',run.error);
    assert.equal(run.errorCode,refused?'TOOL_LIMIT':undefined);
    assert.equal(calls,11);
    assert.equal(run.operations?.length,1);
    assert.equal(await readFile(path.join(f.workspace,'note.txt'),'utf8'),'saved');
    const followup=await f.send(chat,{mode:'chat',routeId,text:'Riassumi le osservazioni precedenti.'});
    assert.equal(followup.status,202);
    assert.equal((await f.done(followup.data)).status,'succeeded');
});

for (const json of [false,true]) test('chat resume restores a legacy 128-call checkpoint without replay on '+(json?'local JSON':'cloud native'), async t => {
    let calls=0;
    const f=await fixture(t,{
        providers:[{id:'test',label:'Fixture',kind:'openai-compatible',enabled:true,baseUrl:'http://127.0.0.1:1/v1',
            tag:json?'local':'cloud',nodeIds:[],resourceGroupIds:[],models:[{model:'test',label:'Fixture',contextWindow:32768,
                capabilities:['chat','tools'],...(json && {harnessToolTransport:'json-proposals'})}]}],
        complete:async request=>{
            const n=++calls;
            if(n===128) throw new AdapterError('Stream failed',200,undefined,'incomplete_stream');
            if(n>130) return answer(json?'{"answer":"Lavoro concluso."}':'Lavoro concluso.');
            const tool=n===1 || n===129 ? 'write_file' : 'read_file';
            const args=tool==='write_file' ? {path:'note.txt',content:'saved'} : {path:'sample.txt',startLine:n,endLine:n};
            request.onToolDelta?.({index:0,id:'round-'+n,function:{name:tool}});
            return json ? answer(JSON.stringify({tool,arguments:args})) : answer('',[{id:'round-'+n,name:tool,arguments:JSON.stringify(args)}]);
        }
    });
    const routeId=f.routes.test.id;
    await writeFile(path.join(f.workspace,'sample.txt'),Array.from({length:130},(_,i)=>'row-'+(i+1)+'-done').join('\n'));
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId,text:'Prepara una nota, poi controlla il contenuto della cartella e riporta il risultato.',permissions:{write:true,commands:false,deploy:false}});
    const run=await f.done(accepted.data), task=run.tasks[0]!;
    assert.equal(calls,128);
    assert.equal(task.actions?.length,127);
    assert.equal(run.operations?.length,1);
    const before=f.app.store.require<Conversation>('conversation',chat.id);
    // Simulate the persisted ceiling from before long direct chats were supported.
    run.budget.maxModelCalls=128;
    run.budget.maxOutputTokens=1_048_576;
    delete run.budget.maxDurationMs;
    run.status='interrupted';
    run.errorCode='INFERENCE_INTERRUPTED';
    run.phase=run.error='Limite di 128 iterazioni tool raggiunto. Task incompleto.';
    f.app.store.put('run',run);
    const url='/api/runs/'+run.id+'/resume', body={expectedUpdatedAt:run.updatedAt,permissions:{write:true,commands:true}};
    assert.equal((await f.api(url,{})).status,409);
    assert.equal((await f.api(url,{...body,expectedUpdatedAt:now()+'-stale'})).status,409);
    assert.equal((await f.api(url,body,null)).status,401);
    const resumed=await f.api(url,body);
    assert.equal(resumed.status,200,resumed.data.error);
    assert.equal((await f.api(url,body)).status,409);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.equal(done.budget.maxModelCalls,32_768);
    assert.equal(done.budget.maxOutputTokens,67_108_864);
    assert.equal(done.budget.maxDurationMs,604_800_000);
    assert.equal(done.budget.callsUsed,131);
    assert.equal(done.permissions.commands,false);
    assert.equal(done.tasks.length,1);
    assert.equal(done.tasks[0]?.id,task.id);
    assert.deepEqual(done.operations,run.operations);
    assert.deepEqual(done.tasks[0]?.evidenceIds.slice(0,127),task.evidenceIds);
    assert.match(JSON.stringify(f.calls[128]?.messages),/row-127-done/);
    assert.match(JSON.stringify(f.calls[129]?.messages),/notRepeated/);
    assert.equal(await readFile(path.join(f.workspace,'note.txt'),'utf8'),'saved');
    const after=(await f.api('/api/conversations/'+chat.id)).data as Conversation;
    assert.deepEqual(after.messages.map(m=>m.id),before.messages.map(m=>m.id));
    assert.equal(after.messages.at(-1)?.text,'Lavoro concluso.');
    assert.equal(after.messages.at(-1)?.actions?.length,128);
    assert.equal((await f.api('/api/runs/'+run.id)).data.tasks[0].chatResume,undefined);
});

test('resuming a stopped chat cannot borrow a new grant or retain a dropped level 3 grant',async t=>{
    const f=await fixture(t,{complete:async request=>{
        if(!request.messages.some(message=>message.content.includes('Testo già ricevuto.'))){
            request.onText('Testo già ricevuto.');
            throw new AdapterError('Stream failed',200,undefined,'incomplete_stream');
        }
        return answer('Risposta completa.');
    }});
    const {conversationDestination}=await import('../src/shared/conversation-destination.ts');
    const permissions={write:true,commands:true};
    for(const full of [false,true]){
        const chat=await f.conversation();
        const issue=async()=> (await f.api('/api/conversations/'+chat.id+'/full-access',{
            expectedWorkspace:conversationDestination(f.project,chat),durationMinutes:60,confirm:true
        })).data.grant.id;
        const fullAccessGrantId=full ? await issue() : undefined;
        const run=await f.done((await f.send(chat,{mode:'chat',text:'Descrivi il formato CSV.',permissions,fullAccessGrantId})).data);
        assert.equal(run.status,'failed');
        const url='/api/runs/'+run.id+'/resume';
        const updated=await f.api(url,{expectedUpdatedAt:run.updatedAt,permissions,fullAccessGrantId:await issue()});
        assert.equal(updated.status,409,JSON.stringify(updated.data));
        assert.equal(updated.data.code,'FULL_ACCESS_CHANGED');
        const response=await f.api(url,{expectedUpdatedAt:run.updatedAt,permissions});
        assert.equal(response.status,200,JSON.stringify(response.data));
        const resumed=await f.done(run);
        assert.equal(resumed.fullAccess,undefined);
        if(full)assert.deepEqual(resumed.permissions,{write:false,commands:false,deploy:false});
        assert.equal(resumed.status,'succeeded',resumed.error);
    }
});

test('chat resume preserves partial text in place and refuses to replace a newer turn',async t=>{
    let calls=0;
    const f=await fixture(t,{complete:async request=>{
        if(++calls===1 || calls===3){
            request.onText('Testo già ricevuto.');
            throw new AdapterError('Stream failed',200,undefined,'incomplete_stream');
        }
        return answer('Risposta completa.');
    }});
    const chat=await f.conversation();
    const send=async (text:string)=>f.done((await f.send(chat,{mode:'chat',text})).data);
    const first=await send('Descrivi il formato CSV.');
    const resume=(run:Run)=>f.api('/api/runs/'+run.id+'/resume',{expectedUpdatedAt:run.updatedAt});
    const message=f.app.store.require<Conversation>('conversation',chat.id).messages.at(-1)!;
    assert.equal(message.text,'Testo già ricevuto.');
    assert.equal((await resume(first)).status,200);
    assert.equal((await f.done(first)).status,'succeeded');
    const final=f.app.store.require<Conversation>('conversation',chat.id).messages.at(-1)!;
    assert.equal(final.id,message.id);
    assert.equal(final.interruptions?.[0]?.text,message.text);
    assert.equal(final.text,'Risposta completa.');
    assert.match(JSON.stringify(f.calls[1]?.messages),/Testo già ricevuto/);
    const second=await send('Descrivi il formato JSON.');
    assert.equal(second.status,'failed');
    assert.equal((await send('Descrivi il formato PDF.')).status,'succeeded');
    assert.equal((await resume(second)).status,409);
    assert.equal(calls,4);
});

test('chat resume waits for reconciliation and rechecks the workspace before dispatch',async t=>{
    let calls=0;
    const f=await fixture(t,{complete:async ()=>{
        if(++calls===1) return answer('',[{id:'write',name:'write_file',arguments:JSON.stringify({path:'note.txt',content:'prima'})}]);
        throw new AdapterError('Stream failed',200,undefined,'incomplete_stream');
    }});
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Scrivi il file note.txt e descrivi il risultato.',permissions:{write:true,commands:false,deploy:false}});
    const run=await f.done(sent.data);
    assert.equal(run.operations?.length,1);
    const op=run.operations![0]!;
    run.status='interrupted';
    op.state='uncertain';
    f.app.store.put('run',run);
    const control=(r:Run,action:string)=>f.api('/api/runs/'+r.id+'/'+action,{expectedUpdatedAt:r.updatedAt});
    assert.equal((await control(run,'resume')).status,409);
    op.state='succeeded';
    run.spec!.resource!.path+='/changed';
    f.app.store.put('run',run);
    assert.equal((await control(run,'resume')).status,200);
    const blocked=await f.done(run);
    assert.equal(blocked.status,'interrupted');
    assert.equal(blocked.errorCode,'WORKSPACE_CHANGED');
    assert.equal((await control(blocked,'cancel')).status,200);
    assert.equal((await f.done(run)).status,'cancelled');
    assert.equal((await control(await f.done(run),'resume')).status,409);
    assert.equal(calls,2);
    assert.equal(await readFile(path.join(f.workspace,'note.txt'),'utf8'),'prima');
});

test('multi-day chat budgets apply to existing and new conversations for every user without changing past turns',async t=>{
    const f=await fixture(t);
    const expected={maxDurationMs:604_800_000,maxModelCalls:32_768,maxOutputTokens:67_108_864};
    const teammate=f.app.store.createUser('Team member','operator');
    f.app.store.put('project',{...f.project,memberIds:[teammate.user.id]});
    for(const actor of [f.owner,teammate]){
        const before=(await f.api('/api/conversations',{projectId:f.project.id},actor.token)).data;
        const send=async (id:string)=>{
            const r=await f.api('/api/conversations/'+id+'/messages',{text:'Descrivi il formato CSV.',mode:'chat'},actor.token);
            assert.equal(r.status,202);
            return f.done(r.data);
        };
        const historical=await send(before.id);
        assert.equal(historical.status,'succeeded',historical.error);
        assert.deepEqual(historical.budget,{...expected,callsUsed:1,outputTokensUsed:12});
        delete historical.budget.maxDurationMs;
        historical.budget.maxModelCalls=512;
        historical.budget.maxOutputTokens=1_048_576;
        f.app.store.put('run',historical);
        const boot=(await f.api('/api/bootstrap?threads=index',undefined,actor.token)).data as Bootstrap;
        assert.deepEqual(boot.projects.find(p=>p.id===f.project.id)?.chatLimits,expected);
        const next=await send(before.id);
        assert.equal(next.status,'succeeded',next.error);
        assert.deepEqual(next.budget,{...expected,callsUsed:1,outputTokensUsed:12});
        assert.deepEqual(f.app.store.require<Run>('run',historical.id).budget,historical.budget);
    }
});

for (const provider of ['primary-provider','alternate-provider']) test('multi-day chat clock survives six days of progress and stops at seven on '+provider,async t=>{
    const day=86_400_000;
    const checks:boolean[]=[];
    const f=await fixture(t,{workspace:false,complete:async request=>{
        for(let i=0;i<7;i++){
            request.onProgress?.();
            t.mock.timers.tick(day);
            checks.push(request.signal.aborted);
        }
        request.signal.throwIfAborted();
        return answer('unexpected');
    }});
    const chat=await f.conversation();
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    try{
        const run=f.app.orchestrator.start(f.owner.user,chat.id,{routeId:f.routes[provider].id,mode:'chat',text:'Spiega il formato CSV.'});
        const stopped=await f.done(run);
        assert.deepEqual(checks,[false,false,false,false,false,false,true],stopped.error);
        assert.equal(stopped.status,'interrupted');
        assert.equal(stopped.budget.callsUsed,1);
    }finally{t.mock.timers.reset();}
});

for(const tag of ['local','cloud'] as const) test('chat resume repairs repeated argument format errors after a write on '+tag,async t=>{
    let calls=0;
    const f=await fixture(t,{
        providers:[{id:'test',label:'Fixture',kind:'openai-compatible',enabled:true,baseUrl:'http://127.0.0.1:1/v1',
            tag,nodeIds:[],resourceGroupIds:[],models:[{model:'test',label:'Fixture',contextWindow:32768,
                capabilities:['chat','tools'],harnessToolTransport:'json-proposals'}]}],
        complete:async request=>{
            const n=++calls;
            if(n===2) throw new AdapterError('Stream failed',200,undefined,'incomplete_stream');
            if(n===1 || n===6) return answer(JSON.stringify({tool:'write_file',arguments:{path:'note.txt',content:'saved'}}));
            if(n===3) return answer(JSON.stringify({tool:'read_turn_evidence',arguments:{}}));
            if([4,5,8,9].includes(n)) return answer('{"tool":"read_turn_evidence","arguments":"bad"}');
            if(n===7) return answer(JSON.stringify({tool:'read_file',arguments:{path:'note.txt'}}));
            assert.match(JSON.stringify(request.messages),/Change approach/);
            return answer('{"answer":"Lavoro concluso."}');
        }
    });
    const routeId=f.routes.test.id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Scrivi il file note.txt e descrivi il risultato.',permissions:{write:true,commands:false,deploy:false}});
    const run=await f.done(sent.data);
    assert.equal(run.status,'interrupted');
    const before=f.app.store.require<Conversation>('conversation',chat.id);
    const result=await f.api('/api/runs/'+run.id+'/resume',{expectedUpdatedAt:run.updatedAt,permissions:{write:true}});
    assert.equal(result.status,200,result.data.error);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.deepEqual(done.operations,run.operations);
    assert.equal(done.operations?.length,1);
    assert.equal(done.budget.callsUsed,10);
    assert.equal(done.tasks[0].actions?.length,3);
    const after=f.app.store.require<Conversation>('conversation',chat.id);
    assert.deepEqual(after.messages.map(m=>m.id),before.messages.map(m=>m.id));
    assert.equal(after.messages.at(-1)?.text,'Lavoro concluso.');
    assert.equal(await readFile(path.join(f.workspace,'note.txt'),'utf8'),'saved');
});

for (const json of [false,true]) test('chat recovers a clipped game proposal after a confirmed write without replay · '+(json?'json':'native'), async t=>{
    let n=0;
    const limits:number[]=[];
    const f=await fixture(t,{
        providers:[{id:'test',label:'Fixture',kind:'openai-compatible',enabled:true,baseUrl:'http://127.0.0.1:1/v1',
            tag:'local',nodeIds:[],resourceGroupIds:[],models:[{model:'qwen-fixture',label:'Fixture',contextWindow:196608,
                capabilities:['chat','tools'],...(json && {harnessToolTransport:'json-proposals'})}]}],
        complete:async request=>{
            const call=++n;
            limits.push(request.model.maxOutputTokens!);
            const write=(file:string)=>json ? answer(JSON.stringify({tool:'write_file',arguments:{path:file,content:'saved'}})) :
                answer('',[{id:'effect-'+call,name:'write_file',arguments:JSON.stringify({path:file,content:'saved'})}]);
            if (call===1 || call===4) return write('main.gd');
            if (call===2) return {...write('never.gd'),finishReason:'length',usage:{inputTokens:40,outputTokens:16384}};
            if (call===3) return json ? answer('{"tool":"read_file","arguments":{"path":"main.gd"}}') :
                answer('',[{id:'verify',name:'read_file',arguments:'{"path":"main.gd"}'}]);
            const wire=JSON.stringify(request.messages);
            assert.doesNotMatch(wire,/never\.gd/u);
            assert.match(wire,/entire proposal was discarded/u);
            assert.match(wire,/notRepeated/u);
            if (call===5) return write('scene.tscn');
            return answer(json ? '{"answer":"Fatto."}' : 'Fatto.');
        }
    });
    const routeId=f.routes.test.id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Crea i file del mini gioco in questa cartella.',permissions:{write:true,commands:false,deploy:false}});
    const run=await f.done(sent.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(limits,[8192,16384,32768,16384,16384,16384]);
    assert.equal(run.budget.outputTokensUsed,16384+5*12);
    assert.equal(run.operations?.length,2);
    assert.equal(await readFile(path.join(f.workspace,'scene.tscn'),'utf8'),'saved');
    assert.ok(!(await readdir(f.workspace)).includes('never.gd'));
});

test('exhausted tool response length repairs keep the model cap and permit manual resume',async t=>{
    let calls=0;
    const f=await fixture(t,{complete:async request=>{
        calls++;
        assert.equal(request.model.maxOutputTokens,1024);
        throw new AdapterError('truncated',200,undefined,'tool_output_limit');
    }});
    const route=f.routes['primary-provider'];
    f.app.store.put('model',{...route,maxOutputTokens:1024});
    const routeId=route.id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Leggi il file game.gd.'});
    const run=await f.done(sent.data);
    assert.equal(run.errorCode,'OUTPUT_LIMIT',run.error);
    assert.equal(calls,3);
    assert.equal(run.budget.outputTokensUsed,3072);
    assert.equal(run.operations?.length ?? 0,0);
    const {chatCanResume}=await import('../src/shared/chat-resume.ts');
    assert.ok(chatCanResume(run));
});

test('chat asks a local advisor on the same resource once with a verified text file and no tools',async t=>{
    let calls=0,advisors=0;
    const f=await fixture(t,{complete:async request=>{
        if (!request.tools?.length) {
            advisors++;
            assert.match(JSON.stringify(request.messages),/func demo/);
            return answer('Tutto verificato.');
        }
        assert.ok(request.tools.some(t=>t.name==='ask_model'));
        if (++calls<=2) return answer('',[{id:'ask'+calls,name:'ask_model',
            arguments:JSON.stringify({modelId:'primary-model',prompt:'Verifica il codice.',files:['sample.gd']})}]);
        const wire=JSON.stringify(request.messages);
        assert.match(wire,/Tutto verificato/);
        assert.match(wire,/notRepeated/);
        return answer('Ho il parere richiesto.');
    }});
    await writeFile(path.join(f.workspace,'sample.gd'),'func demo():\r\n    pass\r\n');
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Chiedi un secondo parere tramite ask_model sul file sample.gd.'});
    const run=await f.done(sent.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(advisors,1);
    assert.equal(run.budget.callsUsed,4);
    assert.equal(run.tasks[0].actions?.filter(a=>a.title==='ask_model' && a.status==='succeeded').length,1);
});

test('existing interrupted chat resumes with more than 4096 tokens and preserves command evidence',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        if (++n===2) throw new AdapterError('closed',200,undefined,'incomplete_stream');
        if (n===1 || n===3) return answer('',[{id:'cmd'+n,name:'run_command',arguments:'{"recipeId":"append"}'}]);
        assert.match(JSON.stringify(request.messages),/notRepeated/);
        return answer('Operazione completata.');
    }});
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId,text:'Esegui il comando append nella cartella e controlla il risultato.',permissions:{write:true,commands:true,deploy:false}});
    const run=await f.done(accepted.data);
    assert.equal(run.status,'interrupted',run.error);
    assert.equal(run.operations?.[0]?.state,'succeeded');
    run.tasks[0].context!.reservedOutputTokens=4096;
    run.errorCode='INFERENCE_INTERRUPTED';
    run.phase=run.error='Il modello ha raggiunto il limite di generazione. La risposta è incompleta.';
    f.app.store.put('run',run);
    const response=await f.api('/api/runs/'+run.id+'/resume',{expectedUpdatedAt:run.updatedAt,permissions:{write:true,commands:true}});
    assert.equal(response.status,200);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.ok(f.calls[2].model.maxOutputTokens!>4096);
    assert.deepEqual(done.operations,run.operations);
    assert.equal(await readFile(path.join(f.workspace,'side-effect.txt'),'utf8'),'executed\n');
});

test('automatic workspace grant never approves a cloud consultation and denial leaves the primary chat usable',async t=>{
    let n=0,approvals=0;
    const f=await fixture(t,{complete:async request=>{
        assert.equal(request.model.id,'primary-model');
        if (++n===1) return answer('',[{id:'cloud',name:'ask_model',
            arguments:JSON.stringify({modelId:'alternate-model',prompt:'Verifica il disegno.'})}]);
        assert.match(JSON.stringify(request.messages),/denied/);
        return answer('Invio annullato.');
    }});
    f.app.store.events.on('event', event=>{
        if (event.type!=='approval.created') return;
        approvals++;
        setImmediate(()=>f.app.orchestrator.decide(f.owner.user,String(event.data?.approvalId),false));
    });
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Chiedi un parere ad alternate-model con ask_model.',permissions:{write:true,commands:true,deploy:false}});
    const run=await f.done(sent.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(approvals,1);
    assert.equal(n,2);
    assert.equal(run.tasks[0].actions?.[0]?.status,'failed');
});

test('independent output limits after confirmed changes never consume the next step recovery or repeat writes',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        const i=++n;
        const write=(file:string)=>answer('',[{id:'effect-'+i,name:'write_file',arguments:JSON.stringify({path:file,content:file})}]);
        assert.doesNotMatch(JSON.stringify(request.messages),/truncated\.txt/);
        if(i===2 || i===6) return {...write('truncated.txt'),finishReason:'length'};
        if(i===4) throw new AdapterError('truncated',200,undefined,'tool_output_limit');
        if(i===1 || i===7) return write('first.txt');
        if(i===3 || i===5 || i===8) return write('step-'+i+'.txt');
        return answer('Tutti i file salvati.');
    }});
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Crea quattro file nel progetto.',permissions:{write:true}});
    const run=await f.done(sent.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(n,9);
    assert.equal(run.operations?.length,4);
    assert.equal(run.budget.callsUsed,n);
    assert.ok(run.operations?.every(item=>item.state==='succeeded'));
    assert.ok(!(await readdir(f.workspace)).includes('truncated.txt'));
    for(const file of ['first.txt','step-3.txt','step-5.txt','step-8.txt'])
        assert.equal(await readFile(path.join(f.workspace,file),'utf8'),file);
});

test('repeating the same successful lookup cannot renew output recovery indefinitely',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async ()=>{
        const i=++n;
        if(i%2===0 || i>=8) return {...answer(''),finishReason:'length'};
        return answer('',[{id:'read-'+i,name:'list_files',arguments:'{"directory":"."}'}]);
    }});
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,text:'Controlla il progetto di gioco e suggerisci le modifiche.'});
    const run=await f.done(sent.data);
    assert.equal(run.errorCode,'OUTPUT_LIMIT',run.error);
    assert.equal(n,6);
    assert.equal(run.operations?.length??0,0);
});

test('HTTP 429 after a durable write carries the receipt into an authorized fallback without replay',async t=>{
    let n=0;
    const write={name:'write_file',arguments:JSON.stringify({path:'proof.txt',content:'confirmed'})};
    const f=await fixture(t,{complete:async request=>{
        n++;
        if(n===1) return answer('',[{id:'before',...write}]);
        if(n===2) throw Object.assign(new Error('quota'),{status:429,quota:{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000}});
        assert.equal(request.model.id,'alternate-model');
        assert.ok(request.messages.some(m=>m.role==='tool' && m.toolCallId==='before' && JSON.parse(m.content).ok));
        if(n===3) return answer('',[{id:'again',...write}]);
        assert.equal(JSON.parse(request.messages.findLast(m=>m.role==='tool')!.content).notRepeated,true);
        return answer('File verificato.');
    }});
    const routeId=f.routes['primary-provider'].id;
    const {data}=await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId});
    const response=await f.send(data.conversation,{text:'Crea proof.txt nel progetto.',mode:'chat',permissions:{write:true},routeId,
        routing:{strategy:'auto',fallbackRouteIds:[f.routes['alternate-provider'].id]}});
    const run=await f.done(response.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(n,4);
    assert.equal(run.operations?.length,1);
    assert.equal(await readFile(path.join(f.workspace,'proof.txt'),'utf8'),'confirmed');
    assert.ok(f.app.store.replay(f.owner.user.id).some(event=>event.type==='route.quota_checkpoint' && event.data?.resetAt));
});

test('ordinary chat can retrieve its own read receipt, not a forged one or receipt of receipt',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        n++;
        const result=()=>JSON.parse(request.messages.findLast(m=>m.role==='tool')!.content);
        const ask=(args:Record<string,string>)=>answer('',[{id:'read-'+n,name:'read_turn_evidence',arguments:JSON.stringify(args)}]);
        if(n===1) return answer('',[{id:'read',name:'read_file',arguments:'{"path":"sample.txt"}'}]);
        if(n===2) {
            assert.ok(request.tools?.some(t=>t.name==='read_turn_evidence'));
            return ask({evidenceId:result().evidenceId});
        }
        if(n===3) {assert.match(result().output,/visible marker/);return ask({evidenceId:'ev_'+'4'.repeat(32)});}
        if(n===4) {assert.equal(result().error,'TURN_EVIDENCE');return ask({});}
        assert.equal(result().receipts.length,1);
        return answer('Verifica conclusa.');
    }});
    await writeFile(path.join(f.workspace,'sample.txt'),'visible marker');
    const routeId=f.routes['primary-provider'].id;
    const {data}=await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId});
    const response=await f.send(data.conversation,{text:'Controlla il contenuto della cartella e riporta il risultato.',mode:'chat',routeId});
    const run=await f.done(response.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(n,5);
});

test('pinned chat reports known quota reset after a write without switching account or repeating the effect',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async ()=>{
        if(++n===1)return answer('',[{id:'before',name:'write_file',arguments:'{"path":"proof.txt","content":"confirmed"}'}]);
        throw Object.assign(new Error('quota'),{status:429,quota:{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000}});
    }});
    const routeId=f.routes['primary-provider'].id;
    const {data}=await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId});
    const response=await f.send(data.conversation,{text:'Crea proof.txt nel progetto.',mode:'chat',permissions:{write:true},routeId,
        routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}});
    const run=await f.done(response.data);
    assert.equal(n,2);
    assert.equal(run.operations?.length,1);
    assert.equal(run.operations?.[0].state,'succeeded');
    assert.match(run.tasks[0].error??'',/Quota esaurita.+Ripristino indicato/u);
    assert.equal(run.tasks[0].routeId,routeId);
});

test('chat resume switches from a depleted cloud route to local JSON without replaying a committed operation',async t=>{
    let n=0;
    const write={path:'proof.txt',content:'confirmed'};
    const f=await fixture(t,{complete:async ()=>{
        if(++n===1)return answer('',[{id:'before',name:'write_file',arguments:JSON.stringify(write)}]);
        if(n===2)throw new AdapterError('Provider returned HTTP 429.',429,{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000});
        if(n===3)return answer(JSON.stringify({tool:'write_file',arguments:write}));
        return answer(JSON.stringify({answer:'File già salvato.'}));
    }});
    const old=f.routes['alternate-provider'], next=f.routes['primary-provider'];
    f.app.store.put('model',{...old,supportedReasoningEfforts:['high']});
    f.config.providers.find(p=>p.id===next.providerId)!.models![0].harnessToolTransport='json-proposals';
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId:old.id})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId:old.id,reasoningEffort:'high',permissions:{write:true,commands:false},
        text:'Crea proof.txt nel progetto.',routing:{strategy:'pinned',fallbackRouteIds:[]}});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data), task=run.tasks[0];
    assert.equal(run.status,'interrupted',run.error);
    assert.equal(run.operations?.length,1);
    const before=f.app.store.require<Conversation>('conversation',chat.id);
    // Losing access to the first model cannot require logging back into it.
    f.app.store.put('provider',{...f.app.store.require<Provider>('provider',old.providerId),enabled:false});
    const url='/api/runs/'+run.id+'/resume';
    const body={expectedUpdatedAt:run.updatedAt,routeId:next.id,permissions:{write:true,commands:true}};
    const resumed=await f.api(url,body);
    assert.equal(resumed.status,200,resumed.data.error);
    assert.equal((await f.api(url,body)).status,409);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.equal(done.id,run.id);
    assert.equal(done.tasks.length,1);
    assert.equal(done.tasks[0].id,task.id);
    assert.equal(done.routeId,next.id);
    assert.equal(done.tasks[0].routeId,next.id);
    assert.equal(done.reasoningEffort,undefined);
    assert.equal(done.permissions.commands,false);
    assert.deepEqual(done.operations,run.operations);
    assert.equal(done.tasks[0].evidenceIds[0],task.evidenceIds[0]);
    assert.deepEqual(done.tasks[0].attempts?.map(a=>a.routeId),[old.id,next.id]);
    assert.deepEqual(f.calls.map(call=>call.model.id),[old.model,old.model,next.model,next.model]);
    assert.match(JSON.stringify(f.calls[2].messages),/proof\.txt/);
    assert.match(JSON.stringify(f.calls[3].messages),/notRepeated/);
    assert.equal(await readFile(path.join(f.workspace,'proof.txt'),'utf8'),'confirmed');
    const after=f.app.store.require<Conversation>('conversation',chat.id);
    assert.equal(after.routeId,before.routeId);
    assert.deepEqual(after.messages.map(m=>m.id),before.messages.map(m=>m.id));
    assert.deepEqual(after.messages[0],before.messages[0]);
    assert.equal(after.messages.at(-1)?.text,'File già salvato.');
    assert.equal(after.messages.at(-1)?.routeId,next.id);
    assert.equal(after.messages.at(-1)?.reasoningEffort,undefined);
});

for (const partial of [false,true]) test('chat resume checks the new model atomically after '+(partial?'a partial response':'an initial 429'),async t=>{
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        if(++n===1) {
            if(partial)request.onText('Osservazione provvisoria.');
            throw new AdapterError('Provider returned HTTP 429.',429);
        }
        return answer('Risposta finale.');
    }});
    const old=f.routes['primary-provider'],next=f.routes['alternate-provider'];
    const chat=await f.conversation();
    const accepted=await f.send(chat,{mode:'chat',routeId:old.id,text:'Spiega la compilazione incrementale.',routing:{strategy:'pinned',fallbackRouteIds:[]}});
    const run=await f.done(accepted.data);
    assert.equal(run.status,partial?'interrupted':'failed');
    assert.equal(run.errorCode,partial?'INFERENCE_INTERRUPTED':'QUOTA');
    const before=f.app.store.require<Conversation>('conversation',chat.id);
    const url='/api/runs/'+run.id+'/resume',body={expectedUpdatedAt:run.updatedAt,routeId:next.id};
    assert.equal((await f.api(url,{...body,routeId:null})).status,400);
    assert.equal((await f.api(url,{...body,routeId:'missing-model'})).status,404);
    assert.equal((await f.api(url,{...body,routeId:old.id})).status,409);
    assert.equal((await f.api(url,{...body,expectedUpdatedAt:'stale'})).status,409);
    for(const override of [{enabled:false},{capabilities:['embedding']},{contextWindow:128}]) {
        f.app.store.put('model',{...next,...override});
        assert.equal((await f.api(url,body)).status,409);
    }
    const rival=f.app.store.createUser('Altro operatore','operator');
    assert.notEqual((await f.api(url,body,rival.token)).status,200);
    assert.equal(n,1);
    assert.deepEqual(await f.done(run),run);
    assert.deepEqual(f.app.store.require<Conversation>('conversation',chat.id),before);
    f.app.store.put('model',next);
    const result=await f.api(url,body);
    assert.equal(result.status,200,result.data.error);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.deepEqual(f.calls.map(c=>c.model.id),[old.model,next.model]);
    const after=f.app.store.require<Conversation>('conversation',chat.id);
    assert.equal(before.messages.at(-1)?.id,after.messages.at(-1)?.id);
    assert.equal(after.messages.at(-1)?.text,'Risposta finale.');
    if(partial) {
        assert.match(JSON.stringify(f.calls[1].messages),/Osservazione provvisoria/);
        assert.equal(after.messages.at(-1)?.interruptions?.[0].text,'Osservazione provvisoria.');
    }
});

for(const supported of ['max','xhigh']) test('explicit local chat resume retains the closest available effort '+supported,async t=>{
    const f=await fixture(t,{complete:async request=>{
        if(request.model.id==='primary-model') throw new AdapterError('Timeout',504,undefined,'timeout');
        return answer('Risposta finale.');
    }});
    const old=f.routes['primary-provider'],next=f.routes['alternate-provider'];
    f.config.providers[1].tag='local';
    f.app.store.put('provider',{...f.app.store.require<Provider>('provider',next.providerId),tag:'local'});
    f.app.store.put('model',{...old,supportedReasoningEfforts:['low','max']});
    f.app.store.put('model',{...next,supportedReasoningEfforts:['low',supported],reasoningEffortFormat:'template'});
    const chat=await f.conversation();
    const accepted=await f.send(chat,{mode:'chat',routeId:old.id,reasoningEffort:'max',
        text:'Spiega la compilazione incrementale.',routing:{strategy:'pinned',fallbackRouteIds:[]}});
    const run=await f.done(accepted.data);
    assert.equal(run.errorCode,'MODEL_IDLE_TIMEOUT',run.error);
    const reply=await f.api('/api/runs/'+run.id+'/resume',{expectedUpdatedAt:run.updatedAt,routeId:next.id});
    assert.equal(reply.status,200,reply.data.error);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.equal(f.calls.at(-1)?.model.templateReasoningEffort,supported);
    assert.equal(done.reasoningEffort,supported);
    const after=f.app.store.require<Conversation>('conversation',chat.id);
    assert.equal(after.messages.at(-1)?.reasoningEffort,supported);
    if(supported==='xhigh') assert.match(done.tasks[0].timeline?.find(step=>step.kind==='resume')?.reason ?? '',/Massimo a Extra alto/);
});

test('chat resume with a replacement model reattests the same VS Code workspace after a timeout',async t=>{
    const {createHash}=await import('node:crypto');
    const {selectedDirectory}=await import('../src/execution/editor-files.ts');
    let n=0;
    const f=await fixture(t,{complete:async ()=>{
        if(++n===1)throw new AdapterError('Timeout',504,undefined,'timeout');
        return answer('Risposta dopo il timeout.');
    }});
    const pc=path.join(f.root,'editor');
    await mkdir(pc);
    const key='a'.repeat(64),session='b'.repeat(32);
    const editorMount={...await selectedDirectory(pc),host:'Editor fixture',platform:'linux',
        device:'c'.repeat(64),keyDigest:createHash('sha256').update(key).digest('hex')};
    const old=f.routes['primary-provider'],next=f.routes['alternate-provider'];
    const project=await f.api('/api/projects',{name:'PC',routes:{primary:old.id},editorMount});
    assert.equal(project.status,201,project.data.error);
    const chat=(await f.api('/api/conversations',{projectId:project.data.id})).data;
    const sessionApi='/api/editor-workspaces/'+project.data.id+'/poll';
    assert.equal((await f.api(sessionApi,{key,session,wait:false})).status,200);
    const proof={key,sessionId:session,path:pc,directoryIdentity:editorMount.directoryIdentity};
    const accepted=await f.send(chat,{mode:'chat',routeId:old.id,text:'Spiega il linguaggio Rust.',editorScope:proof});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data);
    assert.equal(run.errorCode,'MODEL_IDLE_TIMEOUT');
    const url='/api/runs/'+run.id+'/resume',body={expectedUpdatedAt:run.updatedAt,routeId:next.id,
        editorProjectId:project.data.id,editorConversationId:chat.id,editorScope:proof};
    assert.equal((await f.api(url,{...body,editorScope:undefined})).data.code,'EDITOR_OFFLINE');
    assert.equal((await f.api(url,{...body,editorScope:{...proof,path:f.workspace}})).data.code,'WORKSPACE_CHANGED');
    assert.equal((await f.api(url,{...body,editorConversationId:'other'})).data.code,'CONVERSATION_CHANGED');
    assert.deepEqual(await f.done(run),run);
    const result=await f.api(url,body);
    assert.equal(result.status,200,result.data.error);
    const done=await f.done(run);
    assert.equal(done.status,'succeeded',done.error);
    assert.deepEqual(f.calls.map(c=>c.model.id),[old.model,next.model]);
    assert.deepEqual(done.spec?.editorWorkspace,run.spec?.editorWorkspace);
    assert.deepEqual(done.spec?.resource,run.spec?.resource);
    assert.equal(done.permissions.commands,false);
});

test('intelligent handover from cloud to local preserves a committed file and sends the receipt without replay',async t=>{
    let n=0;
    const write={path:'proof.txt',content:'confirmed'};
    const f=await fixture(t,{complete:async ()=>{
        if(++n===1)return answer('',[{id:'before',name:'write_file',arguments:JSON.stringify(write)}]);
        if(n===2)throw new AdapterError('Provider returned HTTP 429.',429,{state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60000});
        if(n===3)return answer(JSON.stringify({tool:'write_file',arguments:write}));
        return answer(JSON.stringify({answer:'File già salvato.'}));
    }});
    const old=f.routes['alternate-provider'], next=f.routes['primary-provider'];
    f.app.store.put('model',{...old,supportedReasoningEfforts:['high']});
    f.config.providers.find(p=>p.id===next.providerId)!.models![0].harnessToolTransport='json-proposals';
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId:old.id})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId:old.id,reasoningEffort:'high',permissions:{write:true,commands:false},
        text:'Crea proof.txt nel progetto.',routing:{strategy:'auto',intelligent:defaultIntelligence(),fallbackRouteIds:[]}});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data),task=run.tasks[0];
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(f.calls.map(call=>call.model.id),[old.model,old.model,next.model,next.model]);
    assert.deepEqual(task.attempts?.map(a=>a.routeId),[old.id,next.id]);
    assert.equal(task.routeId,next.id);
    assert.equal(run.operations?.length,1);
    assert.equal(await readFile(path.join(f.workspace,'proof.txt'),'utf8'),'confirmed');
    assert.match(JSON.stringify(f.calls[2].messages),/proof\.txt/);
    assert.match(JSON.stringify(f.calls[3].messages),/notRepeated/);
    assert.equal(run.budget.callsUsed,4);
    assert.equal(run.permissions.commands,false);
    assert.ok(task.timeline?.some(s=>s.kind==='switch' && s.afterActions===1 && s.model===next.label && s.previous===old.label));
    const thread=f.app.store.require<Conversation>('conversation',chat.id);
    assert.equal(thread.messages.filter(msg=>msg.role==='assistant').length,1);
    assert.equal(thread.routeId,old.id);
});

test('intelligent preferences survive reload, reject invalid overrides and enforce local-only on the wire',async t=>{
    const f=await fixture(t);
    const chat=await f.conversation();
    const policy={...defaultIntelligence(),preference:'local-only',parallel:false};
    const endpoint='/api/conversations/'+chat.id;
    assert.equal((await f.api('/api/me/intelligence',{intelligence:{...policy,reevaluateSeconds:0}},undefined,'PATCH')).status,400);
    assert.equal((await f.api('/api/me/intelligence',{intelligence:policy},undefined,'PATCH')).status,200);
    assert.deepEqual((await f.api('/api/bootstrap')).data.user.intelligence,policy);
    assert.equal((await f.api(endpoint,{intelligence:{...policy,reservePercent:101}},undefined,'PATCH')).status,400);
    assert.equal((await f.api(endpoint,{intelligence:policy},undefined,'PATCH')).status,200);
    assert.deepEqual((await f.api(endpoint)).data.intelligence,policy);
    const routeId=f.routes['alternate-provider'].id;
    const blocked=await f.send(chat,{text:'Spiegami il flusso.',mode:'chat',routeId,routing:{strategy:'pinned',fallbackRouteIds:[]}});
    assert.equal(blocked.status,409);
    assert.equal(f.calls.length,0);
    const result=await f.send(chat,{text:'Spiegami il flusso.',mode:'chat',routing:{strategy:'auto',intentRouting:true,fallbackRouteIds:[]}});
    assert.equal(result.status,202,result.data.error);
    const run=await f.done(result.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.maxParallel,1);
    assert.equal(run.tasks[0].timeline?.[0].kind,'selection');
    assert.equal(run.routeId,f.routes['primary-provider'].id);
    assert.equal((await f.api(endpoint,{intelligence:null},undefined,'PATCH')).status,200);
    assert.equal((await f.api(endpoint)).data.intelligence,undefined);
});

test('intelligent handover does not repeat a partial response or rotate a fixed turn',async t=>{
    const f=await fixture(t,{complete:async req=>{
        req.onText('Risposta parziale conservata');
        throw Object.assign(new Error('Quota'),{status:429});
    }});
    const chat=await f.conversation();
    const result=await f.send(chat,{mode:'chat',text:'Spiegami la compilazione.',routeId:f.routes['alternate-provider'].id,
        routing:{strategy:'auto',intelligent:defaultIntelligence(),fallbackRouteIds:[]}});
    assert.equal(result.status,202,result.data.error);
    const run=await f.done(result.data);
    assert.notEqual(run.status,'succeeded');
    assert.equal(f.calls.length,1);
    assert.equal(run.tasks[0].timeline?.some(s=>s.kind==='switch'),false);
});

for (const explicit of [false,true]) test('intelligent queue gives local work a grace period then admits an approved cloud route without another inference'+(explicit?' with explicit reasoning':''),async t=>{
    const f=await fixture(t);
    const chat=await f.conversation();
    const held=await f.app.scheduler.acquire(['primary'],AbortSignal.timeout(3000));
    const local=f.routes['primary-provider'],cloud=f.routes['alternate-provider'];
    if (explicit) f.app.store.put('model',{...local,supportedReasoningEfforts:['high']});
    try {
        const start=Date.now();
        const response=await f.send(chat,{mode:'chat',text:'Spiegami il progetto.',routeId:local.id,...(explicit && {reasoningEffort:'high'}),
            routing:{strategy:'auto',fallbackRouteIds:[cloud.id],intelligent:{...defaultIntelligence(),reevaluateSeconds:1}}});
        assert.equal(response.status,202,response.data.error);
        const run=await f.done(response.data);
        assert.equal(run.status,'succeeded',run.error);
        assert.ok(Date.now()-start>=950);
        assert.deepEqual(f.calls.map(c=>c.model.id),[cloud.model]);
        const steps=run.tasks[0].timeline!;
        assert.deepEqual(steps.map(s=>s.kind),['selection','queue','switch']);
        assert.equal(steps[1].state,'completed');
        assert.equal(run.budget.callsUsed,1);
        if (explicit) assert.equal(run.reasoningEffort,undefined);
    } finally { held(); }
});

test('one-turn routing leaves the saved selection and wait rule unchanged',async t=>{
    const f=await fixture(t), local=f.routes['primary-provider'],cloud=f.routes['alternate-provider'];
    const chat=await f.conversation();
    const first=await f.send(chat,{mode:'chat',routeId:local.id,text:'Spiegami il progetto.',routing:{strategy:'pinned',waitOnly:true}});
    assert.equal((await f.done(first.data)).status,'succeeded');
    const next=await f.send(chat,{mode:'chat',routeId:cloud.id,text:'Altri dettagli.',routing:{strategy:'auto',turnOnly:true,intelligent:defaultIntelligence()}});
    assert.equal(next.status,202,next.data.error);
    assert.equal((await f.done(next.data)).status,'succeeded');
    const saved=(await f.api('/api/conversations/'+chat.id)).data;
    assert.equal(saved.routeId,local.id);
    assert.equal(saved.accountSelection,'pinned');
    assert.equal(saved.waitOnly,true);
    assert.equal(saved.messages.at(-1).routeId,cloud.id);
});

test('smart timeline links a repeated read only after a real change and a new successful receipt',async t=>{
    const read={name:'read_file',arguments:JSON.stringify({path:'proof.txt'})};
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        n++;
        if(n===1 || n===2 || n===4) return answer('',[{id:'read'+n,...read}]);
        if(n===3) {
            assert.match(request.messages.findLast(m=>m.role==='tool')!.content,/notRepeated/);
            return answer('',[{id:'write',name:'write_file',arguments:JSON.stringify({path:'proof.txt',content:'confirmed'})}]);
        }
        return answer('File verificato.');
    }});
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId,permissions:{write:true},text:'Controlla e crea proof.txt nel progetto, poi verifica il contenuto.',
        routing:{strategy:'auto',intelligent:defaultIntelligence(),fallbackRouteIds:[]}});
    const run=await f.done(accepted.data),task=run.tasks[0];
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(task.actions?.map(a=>a.status),['failed','succeeded','succeeded']);
    const retry=task.timeline?.find(s=>s.kind==='recover' && s.actionId);
    assert.equal(retry?.state,'recovered');
    assert.equal(retry?.actionId,task.actions?.[0].id);
    assert.equal(retry?.recoveredBy,task.actions?.[2].id);
});

test('intelligent queue can resume after releasing a leased model for a committed tool',async t=>{
    let reserve!:()=>void;
    let unlock:Promise<()=>void>|undefined;
    const f=await fixture(t,{complete:async request=>{
        if (!unlock) {
            reserve();
            return answer('',[{id:'before',name:'write_file',arguments:JSON.stringify({path:'proof.txt',content:'once'})}]);
        }
        request.onText('File salvato.');
        return answer('File salvato.');
    }});
    reserve=()=>{ unlock=f.app.scheduler.acquire(['primary'],AbortSignal.timeout(6000)); };
    const local=f.routes['primary-provider'],cloud=f.routes['alternate-provider'];
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId:local.id})).data.conversation;
    try {
        const accepted=await f.send(chat,{mode:'chat',routeId:local.id,permissions:{write:true,commands:false},
            text:'Crea proof.txt nel progetto.',routing:{strategy:'auto',intelligent:{...defaultIntelligence(),reevaluateSeconds:1},fallbackRouteIds:[cloud.id]}});
        assert.equal(accepted.status,202,accepted.data.error);
        const run=await f.done(accepted.data),task=run.tasks[0];
        assert.equal(run.status,'succeeded',run.error);
        assert.deepEqual(f.calls.map(call=>call.model.id),[local.model,cloud.model]);
        assert.equal(run.operations?.length,1);
        assert.equal(await readFile(path.join(f.workspace,'proof.txt'),'utf8'),'once');
        assert.match(JSON.stringify(f.calls[1].messages),/proof\.txt/);
        assert.ok(task.timeline?.some(s=>s.kind==='switch' && s.afterActions===1));
    } finally { (await unlock)?.(); }
});

test('intelligent queue keeps waiting beyond an external busy reevaluation without replay or polling noise',async t=>{
    let activeRequests=1;
    const url=await http(t,(_,res)=>res.end(JSON.stringify({activeRequests,capacity:1})));
    const f=await fixture(t);
    const release=await f.app.scheduler.acquire(['alternate'],AbortSignal.timeout(3000));
    t.after(release);
    const local=f.routes['primary-provider'],cloud=f.routes['alternate-provider'];
    f.config.providers[0].loadProbe={kind:'json',url:url+'/load',maxAgeMs:10000};
    await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(3000));
    f.app.store.put('model',{...local,supportedReasoningEfforts:['max']});
    let queued=0;
    f.app.store.events.on('event',event=>{
        if (event.type==='route.queued' && ++queued===1) setTimeout(()=>{activeRequests=0;},1300);
    });
    const accepted=await f.send(await f.conversation(),{mode:'chat',routeId:local.id,reasoningEffort:'max',
        text:'Spiegami il progetto.',routing:{strategy:'auto',fallbackRouteIds:[cloud.id],
            intelligent:{...defaultIntelligence(),reevaluateSeconds:1}}});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data),task=run.tasks[0];
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(f.calls.map(c=>c.model.id),[local.model]);
    assert.ok(queued>0 && queued<=2);
    assert.deepEqual(task.timeline?.filter(s=>s.kind==='queue').map(s=>s.state),['completed']);
});

test('chat reports the safety pause in the queue and timeline, then dispatches once on a fresh clear probe',async t=>{
    let paused=true;
    const url=await http(t,(_,res)=>res.end(JSON.stringify({protocol:'yed1z-node/1',activeRequests:0,capacity:paused?0:1,
        pressure:{ok:!paused,reason:paused?'PRESSURE_RECOVERY':'OK',diagnostic:'private-data'}})));
    const f=await fixture(t);
    const local=f.routes['primary-provider'];
    f.config.providers[0].loadProbe={kind:'json',url:url+'/load',maxAgeMs:10000};
    await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(3000));
    const notices:string[]=[];
    f.app.store.events.on('event',event=>{
        if (event.type!=='route.queued') return;
        notices.push(event.text);
        paused=false;
    });
    const accepted=await f.send(await f.conversation(),{mode:'chat',routeId:local.id,text:'Spiegami il progetto.',
        routing:{strategy:'auto',fallbackRouteIds:[],maxWaitMs:3000,intelligent:{...defaultIntelligence(),switchModel:false}}});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.match(notices[0],/Pausa di sicurezza/);
    assert.doesNotMatch(notices.join(' '),/altre richieste|private-data|posizione|Riprova tra/i);
    const queue=run.tasks[0].timeline?.find(step=>step.kind==='queue');
    assert.equal(queue?.state,'completed');
    assert.match(queue?.reason ?? '',/Pausa di sicurezza/);
    assert.deepEqual(f.calls.map(c=>c.model.id),[local.model]);
    assert.equal(f.app.scheduler.snapshot().primary,0);
});

test('external busy respects an explicit wait limit and the saved chat can resume when free',async t=>{
    let activeRequests=1;
    const url=await http(t,(_,res)=>res.end(JSON.stringify({activeRequests,capacity:1})));
    const f=await fixture(t);
    const local=f.routes['primary-provider'];
    f.config.providers[0].loadProbe={kind:'json',url:url+'/load',maxAgeMs:10000};
    await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(3000));
    const accepted=await f.send(await f.conversation(),{mode:'chat',routeId:local.id,text:'Spiegami il progetto.',
        routing:{strategy:'auto',fallbackRouteIds:[],maxWaitMs:75,intelligent:{...defaultIntelligence(),switchModel:false}}});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data);
    assert.equal(run.errorCode,'EXTERNAL_BUSY',run.error);
    assert.equal(f.calls.length,0);
    activeRequests=0;
    await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(3000));
    const reply=await f.api('/api/runs/'+run.id+'/resume',{expectedUpdatedAt:run.updatedAt});
    assert.equal(reply.status,200,reply.data.error);
    const recovered=await f.done(run);
    assert.equal(recovered.status,'succeeded',recovered.error);
    assert.deepEqual(f.calls.map(c=>c.model.id),[local.model]);
});

for (const target of ['managed','cloud','relabeled','resume','output-limit'] as const) test('intelligent handover protects private diagnostics and effort on '+target,async t=>{
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        if (target==='output-limit') {
            if(request.model.id==='primary-model') throw new AdapterError('truncated',200,undefined,'tool_output_limit');
            return answer('Spazio verificato.');
        }
        if (++n===1) throw new AdapterError('Timeout',504,undefined,'timeout');
        return answer('Spazio verificato.');
    }});
    const local=f.routes['primary-provider'],next=f.routes['alternate-provider'];
    f.config.targets[0].infrastructure={};
    if(target!=='cloud' && target!=='resume') {
        f.app.store.put('provider',{...f.app.store.require<Provider>('provider',next.providerId),tag:'local'});
        if(target!=='relabeled') f.config.providers[1].tag='local';
    }
    f.app.store.put('model',{...local,maxOutputTokens:1024,supportedReasoningEfforts:['max']});
    f.app.store.put('model',target==='output-limit' ? {...next,supportedReasoningEfforts:['low','max']} :
        {...next,supportedReasoningEfforts:['low','xhigh'],reasoningEffortFormat:'template'});
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId:local.id})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId:local.id,reasoningEffort:'max',
        text:'Come è la situazione RPC e lo spazio libero?',routing:{strategy:'auto',fallbackRouteIds:[next.id],
            intelligent:{...defaultIntelligence(),reevaluateSeconds:1}}});
    assert.equal(accepted.status,202,accepted.data.error);
    let run=await f.done(accepted.data);
    assert.equal(run.infrastructurePrivate,true);
    if(target==='resume') {
        assert.equal(run.errorCode,'MODEL_IDLE_TIMEOUT',run.error);
        const url=await http(t,(_,res)=>res.end(JSON.stringify({activeRequests:1,capacity:1})));
        f.config.providers[0].loadProbe={kind:'json',url:url+'/load',maxAgeMs:10000};
        await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(3000));
        f.app.store.put('provider',{...f.app.store.require<Provider>('provider',next.providerId),tag:'local'});
        f.config.providers[1].tag='local';
        const reply=await f.api('/api/runs/'+run.id+'/resume',{expectedUpdatedAt:run.updatedAt});
        assert.equal(reply.status,200,reply.data.error);
        run=await f.done(run);
        assert.equal(run.tasks[0].chatResume?.reason,'EXTERNAL_BUSY');
        assert.deepEqual(run.tasks[0].timeline?.filter(s=>s.kind==='queue').map(s=>s.state),['completed']);
    }
    const task=run.tasks[0];
    assert.equal(task.actions?.filter(a=>a.title==='disk_usage').length,1);
    if(target==='cloud' || target==='relabeled'){
        assert.deepEqual(f.calls.map(c=>c.model.id),[local.model]);
        assert.equal(run.errorCode,'MODEL_IDLE_TIMEOUT',run.error);
        return;
    }
    assert.equal(run.status,'succeeded',run.error);
    assert.match(JSON.stringify(f.calls.at(-1)?.messages),/disk_usage/);
    if(target==='output-limit'){
        assert.deepEqual(f.calls.map(c=>c.model.id),[local.model,local.model,local.model,next.model]);
        assert.equal(f.calls[3].model.reasoningEffort,'max');
        assert.equal(task.chatResume?.reason,'OUTPUT_LIMIT');
        return;
    }
    assert.deepEqual(f.calls.map(c=>c.model.id),[local.model,next.model]);
    assert.equal(f.calls[1].model.templateReasoningEffort,'xhigh');
    assert.match(task.timeline?.find(step=>step.kind==='switch')?.reason ?? '',/Massimo a Extra alto/);
});

test('high local reasoning borrows only spare context and retains explicit project and route ceilings',async t=>{
    const f=await fixture(t,{workspace:false});
    const profile=f.config.providers[0].models![0];
    Object.assign(profile,{contextWindow:106_496,supportedReasoningEfforts:['none','low','high','xhigh'],reasoningEffortFormat:'template'});
    const primary=f.routes['primary-provider'];
    f.app.store.put('model',{...primary,contextWindow:f.config.providers[0].models![0].contextWindow});
    const routeId=f.routes['primary-provider'].id;
    const send=async (reasoningEffort:string,text='What is a compiler?')=>{
        const accepted=await f.send(await f.conversation(),{mode:'chat',routeId,reasoningEffort,text});
        assert.equal(accepted.status,202,JSON.stringify(accepted.data));
        const run=await f.done(accepted.data);
        assert.equal(run.status,'succeeded',run.error);
        const sent=f.calls.at(-1)!;
        assert.equal(sent.model.templateReasoningEffort,reasoningEffort);
        assert.equal(sent.model.enableThinking,true);
        const report=run.tasks[0].context!;
        assert.ok(report.requestTokens!+sent.model.maxOutputTokens!<=Math.floor(106_496*0.85));
        assert.equal(report.reservedOutputTokens,sent.model.maxOutputTokens);
        return sent.model.maxOutputTokens!;
    };
    assert.equal(await send('low'),4096);
    assert.equal(await send('high'),16_384);
    assert.equal(await send('xhigh'),65_536);
    const long='orig '.repeat(19_000)+'Keep this exact ending.';
    const available=await send('xhigh',long);
    assert.ok(available>=4096 && available<65_536, String(available));
    assert.ok(f.calls.at(-1)!.messages.some(m=>m.content.includes(long)));
    const model=f.app.store.require<ModelRoute>('model',routeId);
    f.app.store.put('model',{...model,maxOutputTokens:12_000});
    assert.equal(await send('xhigh'),12_000);
    const profileLimits=projectTeamProfile(f.project);
    f.app.store.put('project',{...f.project,teamProfile:{...profileLimits,source:'configured',limits:{...profileLimits.limits,maxOutputTokens:6_000}}});
    assert.equal(await send('xhigh'),6_000);
});

test('the first local tool proposal and the continuation have the same maximum effort and generation room',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async()=>++n===1
        ? answer('',[{id:'read',name:'read_file',arguments:'{"path":"sample.gd"}'}])
        : answer('Ho letto il file.')});
    Object.assign(f.config.providers[0].models![0],{contextWindow:262144,supportedReasoningEfforts:['none','low','xhigh','max'],reasoningEffortFormat:'chat-completions'});
    const primary=f.routes['primary-provider'];
    f.app.store.put('model',{...primary,contextWindow:f.config.providers[0].models![0].contextWindow});
    await writeFile(path.join(f.workspace,'sample.gd'),'func demo(): pass');
    const routeId=f.routes['primary-provider'].id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,reasoningEffort:'max',text:'Leggi il file sample.gd.'});
    assert.equal(sent.status,202,JSON.stringify(sent.data));
    const run=await f.done(sent.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(f.calls.map(c=>[c.model.reasoningEffort,c.model.maxOutputTokens]),[['max',65536],['max',65536]]);
});

test('peak local tool generation keeps the selected effort, shrinks a runaway repair and restores the original limit after progress',async t=>{
    let n=0;
    const f=await fixture(t,{complete:async request=>{
        n++;
        if(n===1) return answer('',[{id:'read',name:'read_file',arguments:'{"path":"sample.gd"}'}]);
        if(n===2) throw new AdapterError('Repeated generation discarded.',200,undefined,'repeated_generation');
        if(n===3) {
            assert.match(JSON.stringify(request.messages),/repeated the same fragment/);
            return answer('',[{id:'list',name:'list_files',arguments:'{}'}]);
        }
        return answer('Ho verificato i risultati.');
    }});
    Object.assign(f.config.providers[0].models![0],{contextWindow:262144,supportedReasoningEfforts:['none','low','xhigh','max'],reasoningEffortFormat:'chat-completions'});
    const primary=f.routes['primary-provider'];
    f.app.store.put('model',{...primary,contextWindow:262144});
    await writeFile(path.join(f.workspace,'sample.gd'),'func demo(): pass');
    const routeId=primary.id;
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId})).data.conversation;
    const sent=await f.send(chat,{mode:'chat',routeId,reasoningEffort:'max',text:'Leggi il file sample.gd e verifica le cartelle.'});
    const run=await f.done(sent.data);
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(f.calls.map(c=>[c.model.reasoningEffort,c.model.maxOutputTokens]),[['max',65536],['max',65536],['max',32768],['max',65536]]);
    assert.equal(run.tasks[0].actions?.length,2);
});

test('automatic chat renews a missing load sample after a committed action without resubmitting the tool',async t=>{
    let probes=0, dispatched=false;
    const url=await http(t,(_,res)=>{
        if (dispatched && ++probes===1) { res.writeHead(503); res.end(); return; }
        res.end(JSON.stringify({activeRequests:0,capacity:1}));
    });
    const f=await fixture(t,{complete:async request=>{
        if (!dispatched) {
            dispatched=true;
            return answer('',[{id:'before',name:'write_file',arguments:JSON.stringify({path:'proof.txt',content:'once'})}]);
        }
        request.onText('File salvato.');
        return answer('File salvato.');
    }});
    f.config.providers[0].loadProbe={kind:'json',url:url+'/load',maxAgeMs:10000};
    await f.app.catalog.loadMonitor.refresh(f.config.providers,AbortSignal.timeout(3000));
    const local=f.routes['primary-provider'];
    const chat=(await f.api('/api/workbench/servers/configured%3Atarget/conversations',{routeId:local.id})).data.conversation;
    const accepted=await f.send(chat,{mode:'chat',routeId:local.id,permissions:{write:true,commands:false},
        text:'Crea proof.txt nel progetto.',routing:{strategy:'auto',intelligent:{...defaultIntelligence(),switchModel:false},fallbackRouteIds:[]}});
    assert.equal(accepted.status,202,accepted.data.error);
    const run=await f.done(accepted.data),task=run.tasks[0];
    assert.equal(run.status,'succeeded',run.error);
    assert.ok(probes>=2);
    assert.deepEqual(f.calls.map(c=>c.model.id),[local.model,local.model]);
    assert.equal(run.operations?.length,1);
    assert.equal(await readFile(path.join(f.workspace,'proof.txt'),'utf8'),'once');
    assert.match(JSON.stringify(f.calls[1].messages),/proof\.txt/);
    const wait=task.timeline?.filter(s=>s.kind==='queue') ?? [];
    assert.equal(wait.length,1);
    assert.equal(wait[0].state,'completed');
    assert.match(wait[0].reason ?? '',/disponibilità/);
    assert.equal(task.attempts?.length,1);
});
