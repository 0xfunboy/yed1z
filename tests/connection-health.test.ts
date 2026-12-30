import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.ts';
import { Catalog } from '../src/catalog.ts';
import { defaultConfig } from '../src/config.ts';
import { Scheduler } from '../src/scheduler.ts';
import { ConnectionHealth } from '../src/connection-health.ts';
import { Application } from '../src/server.ts';
import { hash, now } from '../src/util.ts';
import type { Account, Conversation, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';

test('verified connection capabilities expire when model contract, variant, credential or runtime configuration changes', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-readiness-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const user = store.createUser('Owner', 'operator').user;
    const config = defaultConfig();
    config.providers = [{ id: 'provider', label: 'Provider', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', enabled: true, nodeIds: [], resourceGroupIds: [], models: [{ model: 'test', label: 'Test', capabilities: ['chat', 'tools'] }] }];
    const catalog = new Catalog(store, config, new Scheduler(config.resourceGroups));
    catalog.seed(user);
    const original = catalog.models(user)[0], provider = store.require<Provider>('provider', original.providerId), health = new ConnectionHealth(catalog);
    const mark = () => { health.record(original, { chat: { state: 'verified', source: 'generation', detail: 'Observed test' }, tools: { state: 'verified', source: 'generation', detail: 'Echo observed' } }, user.id); assert.equal(health.route(original).stage, 'tools'); };
    for (const change of [{ contextWindow: 4096 }, { capabilities: ['chat'] }, { mayaAbliteration: { baseModel: 'test' } }]) {
        mark(); const changed = store.put<ModelRoute>('model', { ...original, ...change });
        assert.equal(health.route(changed).checks.chat.state, 'unknown');
        store.put('model', original);
    }
    mark(); store.put('provider', { ...provider, env: { ROUTING_TEST_ENV: 'different-runtime' } });
    assert.equal(health.route(original).checks.chat.state, 'unknown');
    store.put('provider', provider);
    mark(); store.setSecret(original.accountId, 'NEW_FIXTURE_SECRET');
    assert.equal(health.route(original).checks.chat.state, 'unknown');
    assert(!JSON.stringify(health.route(original)).includes('NEW_FIXTURE_SECRET'));
});

test('the first shared chat uses the account owner and alternating calls preserve their individual receipts', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-shared-health-'));
    const workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    const app = new Application({
        directory: path.join(root, 'state'),
        config: { ...defaultConfig(), port: 0, links: [], resourceGroups: [],
            nodes: [{ id: 'node', label: 'Fixture', kind: 'server', capabilities: ['inference', 'execution'] }],
            providers: [{ id: 'provider', label: 'Shared', kind: 'openai-compatible', tag: 'local',
                baseUrl: 'http://127.0.0.1:1/v1', enabled: true, nodeIds: ['node'], resourceGroupIds: [],
                models: [{ model: 'test', label: 'Test', capabilities: ['chat'], contextWindow: 16384 }] }],
            targets: [{ id: 'target', kind: 'local', nodeId: 'node', workspaceRoot: workspace, commands: [] }]
        },
        complete: async () => ({ text: 'Fixture reply.', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 20, outputTokens: 10},
            metrics: {totalMs: 1, sources: {usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown'}},
            quota: {state: 'unknown', source: 'unknown', observedAt: now()} })
    });
    t.after(async () => { await app.close(); await rm(root, {recursive: true, force: true}); });
    const owner = app.store.createUser('Owner', 'operator').user;
    const member = app.store.createUser('Member', 'operator').user;
    app.config.inferenceTeamUserIds = [owner.id, member.id];
    app.catalog.seed(owner);
    const route = app.catalog.models(member)[0];
    const account = app.store.require<Account>('account', route.accountId);
    app.store.put('account', {...account, status: 'ready'});
    const project = app.store.put<Project>('project', {id: 'team', ownerId: owner.id, memberIds: [member.id],
        name: 'Team', description: '', routes: {primary: route.id, coder: route.id, reviewer: route.id},
        targetId: 'target', workspace: '.', verifyRecipeIds: [], createdAt: now(), updatedAt: now()});
    const key = 'route-health_' + route.id;
    assert.equal(app.store.get('route-health', key), undefined);
    let fingerprint: string | undefined;
    for (const actor of [member, owner, member, owner]) {
        const conversation = app.store.put<Conversation>('conversation', {id: 'conversation_' + app.store.all('conversation').length,
            ownerId: actor.id, projectId: project.id, title: 'Test', messages: [], createdAt: now(), updatedAt: now()});
        const run = app.orchestrator.start(actor, conversation.id, {text: 'Reply with a short greeting.', routeId: route.id, mode: 'chat'});
        await app.orchestrator.idle(run.id);
        const completed = app.store.require<Run>('run', run.id);
        assert.equal(completed.status, 'succeeded', completed.error);
        assert.equal(completed.ownerId, actor.id);
        const receipts = app.store.db.prepare("SELECT owner FROM events WHERE run=? AND json_extract(data,'$.type')='inference.completed'").all(run.id);
        assert.deepEqual(receipts.map(row => row.owner), [actor.id]);
        const health = app.store.require<{ownerId: string; fingerprint: string}>('route-health', key);
        assert.equal(health.ownerId, owner.id);
        fingerprint ??= health.fingerprint;
        assert.equal(health.fingerprint, fingerprint);
    }
});

test('historical observations retain their sealed identity and probes remain bound to the caller and credential', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-sealed-health-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, {recursive: true, force: true}); });
    const owner = store.createUser('Owner', 'operator').user;
    const member = store.createUser('Member', 'operator').user;
    const config = defaultConfig();
    const health = new ConnectionHealth(new Catalog(store, config, new Scheduler(config.resourceGroups)));
    const provider = store.put<Provider>('provider', {id: 'provider', label: 'Fixture', ownerId: owner.id, createdAt: now(),
        kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', env: {LABEL: 'équipe'}, enabled: true,
        nodeIds: ['node'], resourceGroupIds: []});
    const account = store.put<Account>('account', {id: 'account', label: 'Shared', providerId: provider.id, ownerId: owner.id,
        hasSecret: false, shared: true, status: 'ready'});
    const route = store.put<ModelRoute>('model', {id: 'route', providerId: provider.id, accountId: account.id, model: 'fixture/model',
        label: 'Test', nodeIds: ['node'], resourceGroupIds: [], capabilities: ['chat'], capabilitySource: 'operator',
        contextWindow: 16384, maxOutputTokens: 4096, observedMaxOutputTokens: 1024, enabled: true});
    const key = 'route-health_' + route.id;
    const check = {state: 'verified', source: 'generation', detail: 'Verified in fixture'} as const;
    const saved = () => store.require<{ownerId: string; fingerprint: string}>('route-health', key);
    health.record(route, {chat: check}, member.id);
    // Shared vector with the passive controller policy.
    assert.equal(saved().fingerprint, '3549ca8bfc14993169605cb88f774a1f937fc0eaaed10568ec1c5a71f9d89841');
    assert.equal(saved().ownerId, owner.id);
    const direct = {...route, observedMaxOutputTokens: undefined};
    health.record(direct, {chat: check}, member.id);
    assert.equal(health.route(route).checks.chat.state, 'unknown');
    store.put('account', {...account, hasSecret: true});
    store.setSecret(account.id, 'historical fixture');
    const legacy = hash(JSON.stringify([provider.id, account.id, route.model, provider.kind, provider.baseUrl,
        provider.command, provider.args, provider.env, route.mayaAbliteration, route.capabilities, route.capabilitySource,
        route.contextWindow, route.observedMaxOutputTokens, provider.nodeIds, provider.resourceGroupIds, route.nodeIds,
        route.resourceGroupIds, account.nativeProfile, hash('historical fixture')]));
    store.put('route-health', {id: key, ownerId: member.id, routeId: route.id, fingerprint: legacy,
        checks: {chat: {...check, observedAt: now()}}});
    assert.equal(health.route(route).stage, 'chat');
    health.record(route, {tools: check}, owner.id);
    assert.equal(health.route(route).stage, 'tools');
    assert.equal(saved().ownerId, member.id);
    assert.notEqual(saved().fingerprint, legacy);
    const nonce = health.begin(route, owner.id);
    assert.throws(() => health.finish(route, nonce, {chat: check}, member.id), {code: 'STALE_PROBE'});
    store.setSecret(account.id, 'rotated fixture');
    assert.throws(() => health.finish(route, nonce, {chat: check}, owner.id), {code: 'STALE_PROBE'});
    health.release(route.id, nonce);
    assert.equal(health.route(route).checks.chat.state, 'unknown');
    health.record(route, {chat: check}, owner.id);
    assert.equal(saved().ownerId, member.id);
    assert.equal(health.route(route).checks.tools.state, 'unknown');
    const native = store.put<ModelRoute>('model', {...route, contextWindow: undefined});
    health.record({...native, contextWindow: 65536, contextWindowSource: 'codex-catalog'}, {chat: check}, member.id);
    assert.equal(health.route(native).stage, 'chat');
    assert.equal(health.route({...native, contextWindow: 32768}).checks.chat.state, 'unknown');
});
