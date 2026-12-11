import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Approval, Conversation, Evidence, ModelRoute, Run } from '../src/contracts.ts';
import type { InferenceRequest, InferenceResult, ToolCall } from '../src/adapters/types.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { now } from '../src/util.ts';

const response = (text: string, toolCalls: ToolCall[] = []): InferenceResult => ({
    text, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    usage: { inputTokens: 10, outputTokens: 10 },
    metrics: { totalMs: 1, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } },
    quota: { state: 'unknown', source: 'unknown', observedAt: now() },
});

async function eventually(predicate: () => boolean) {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
        assert.ok(Date.now() < deadline, 'Expected durable run state did not appear.');
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

async function fixture(t: test.TestContext, complete: (request: InferenceRequest) => Promise<InferenceResult>) {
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
    const calls: InferenceRequest[] = [];
    const app = new Application({ directory: path.join(root, 'state'), config, complete: async request => {
        calls.push(request);
        return complete(request);
    } });
    t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
    const owner = app.store.createUser('Harness operator', 'admin');
    const other = app.store.createUser('Other operator', 'admin');
    app.catalog.seed(owner.user);
    const route = app.catalog.models(owner.user)[0] as ModelRoute;
    assert.ok(route);
    const port = await app.listen();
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
    const send = async (text: string) => {
        const accepted = await api(`/api/conversations/${conversation.id}/messages`, {
            text, routeId: route.id, mode: 'chat', expectedWorkspace: destination,
            permissions: { write: false, commands: false, deploy: false },
            routing: { strategy: 'pinned', fallbackRouteIds: [], automaticFallback: false },
        });
        assert.equal(accepted.status, 202, JSON.stringify(accepted.data));
        return accepted.data as Run;
    };
    const done = async (run: Run) => {
        await app.orchestrator.idle(run.id);
        return app.store.require<Run>('run', run.id);
    };
    const tools = (runId: string) => app.store.all<Evidence>('evidence').filter(item => item.runId === runId && item.kind === 'tool');
    return { workspace, app, calls, route, owner, other, conversation, destination, api, send, done, tools };
}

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
    await f.done(accepted);
    await assert.rejects(readFile(path.join(f.workspace, 'proposed.txt')), { code: 'ENOENT' });
    assert.ok(f.tools(accepted.id).some(item => item.title === 'write_file' && !item.ok));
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
