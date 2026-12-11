import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Application } from '../../src/server.ts';
import type { Config } from '../../src/config.ts';
import type { Conversation, Evidence, Run } from '../../src/contracts.ts';

type Scenario = 'claim' | 'missing' | 'list';
const cases: [string, Scenario][] = [
    ["mi fai l'elenco dei file di questo server ?", 'claim'],
    ["si fammi l'elenco", 'claim'],
    ['mi serve l’elenco dei tools a tua disposizione', 'claim'],
    ['Leggi absent.py e dimmi la versione.', 'missing'],
    ['Elenca i file del workspace', 'list']
];

test('diagnostica manuale del turno su un server registrato', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-server-chat-'));
    const workspace = path.join(root, 'workspace');
    let app: Application | undefined;
    let scenario: Scenario = 'claim';
    const requests: { tools: string[]; observations: boolean[]; suggestsCreate: boolean }[] = [];

    const provider = createServer(async (req, res) => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/v1/models') {
            res.end(JSON.stringify({ data: [{ id: 'fixture' }] }));
            return;
        }
        if (req.url !== '/v1/chat/completions' || req.method !== 'POST') {
            res.writeHead(404).end('{}');
            return;
        }
        try {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const messages: {role: string; content: string}[] = request.messages;
            const tools = (request.tools ?? []).map((tool: {function: {name: string}}) => tool.function.name);
            const results = messages.filter(message => message.role === 'tool').map(message => JSON.parse(message.content));
            requests.push({ tools, observations: results.map(result => result.ok),
                suggestsCreate: messages.some(message => message.role === 'system' && message.content.includes('use create_directory')) });

            const name = scenario === 'list' ? 'list_files' : 'read_file';
            const propose = scenario !== 'claim' && tools.includes(name) && !results.length;
            const call = { id: 'observation', type: 'function', function: {
                name, arguments: JSON.stringify(scenario === 'list' ? {} : {path: 'absent.py'})
            } };
            const content = scenario === 'list' && results.length ? results.at(-1).output : 'Il file osservato è rpc_clients.py nella root.';
            const message = propose ? {role: 'assistant', content: '', tool_calls: [call]} : {role: 'assistant', content};
            res.end(JSON.stringify({id: 'demo', object: 'chat.completion', model: 'fixture', choices: [
                { index: 0, message, finish_reason: propose ? 'tool_calls' : 'stop' }
            ], usage: {prompt_tokens: 120, completion_tokens: 10, total_tokens: 130} }));
        } catch {
            res.writeHead(500).end('{"error":"Formato non riconosciuto dalla fixture"}');
        }
    });
    t.after(async () => {
        try {
            await app?.close();
        } finally {
            if (provider.listening) await new Promise<void>(resolve => provider.close(() => resolve()));
            await rm(root, {recursive: true, force: true});
        }
    });
    await mkdir(path.join(workspace, 'RPC_GATEWAY'), {recursive: true});
    await writeFile(path.join(workspace, 'RPC_GATEWAY', 'rpc_clients.py'), '# fixture\n');
    await new Promise<void>((resolve, reject) => provider.once('error', reject).listen(0, '127.0.0.1', resolve));
    const address = provider.address();
    assert.ok(address && typeof address !== 'string');
    const config: Config = {
        bind: '127.0.0.1', port: 0, demo: false, secureCookies: false, telemetryIntervalMs: 300_000,
        nodes: [{id: 'fixture-node', label: 'Fixture', kind: 'server', capabilities: ['coordinator', 'execution', 'inference']}],
        links: [], resourceGroups: [],
        targets: [{id: 'fixture-target', nodeId: 'fixture-node', kind: 'local', workspaceRoot: workspace, commands: []}],
        providers: [{id: 'fixture-provider', label: 'Fixture', kind: 'openai-compatible', tag: 'cluster', enabled: true,
            baseUrl: `http://127.0.0.1:${address.port}/v1`, nodeIds: ['fixture-node'], resourceGroupIds: [],
            models: [{model: 'fixture', label: 'Fixture', contextWindow: 32768, capabilities: ['chat', 'tools']}]}]
    };
    app = new Application({directory: path.join(root, 'state'), config, staticDir: root,
        webSearch: async () => { throw new Error('La fixture ammette solo servizi locali.'); }});
    const actor = app.store.createUser('Operatore fixture', 'admin');
    app.catalog.seed(actor.user);
    const route = app.catalog.models(actor.user).find(model => model.model === 'fixture');
    assert.ok(route);
    const url = `http://127.0.0.1:${await app.listen()}`;
    const post = (endpoint: string, body: object) => fetch(url + endpoint, {method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + actor.token}, body: JSON.stringify(body)});
    const server = await post('/api/workbench/servers/configured%3Afixture-target/conversations', {routeId: route.id});
    assert.equal(server.status, 201);
    const conversationId = (await server.json()).conversation.id;
    for (const [prompt, behavior] of cases) {
        scenario = behavior;
        requests.length = 0;
        const reply = await post('/api/conversations/' + conversationId + '/messages', {text: prompt, routeId: route.id});
        const accepted = await reply.json();
        if (reply.status !== 202) {
            console.log(JSON.stringify({prompt, httpStatus: reply.status, errorCode: accepted.code, requests}));
            continue;
        }
        await app.orchestrator.idle(accepted.id);
        const run = app.store.require<Run>('run', accepted.id);
        const evidence = app.store.all<Evidence>('evidence').filter(item => item.runId === run.id && item.kind === 'tool')
            .map(item => ({tool: item.title, ok: item.ok}));
        const answer = app.store.require<Conversation>('conversation', conversationId).messages
            .findLast(message => message.runId === run.id && message.role === 'assistant')?.text;
        console.log(JSON.stringify({prompt, requests, evidence, status: run.status, errorCode: run.errorCode, answer}));
    }
});
