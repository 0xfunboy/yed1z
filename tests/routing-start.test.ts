import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Conversation, ModelRoute, Project, RoutingPreferences, Run } from '../src/contracts.ts';
import type { InferenceRequest } from '../src/adapters/types.ts';
import { id, now } from '../src/util.ts';

async function fixture(t: test.TestContext) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-routing-start-'));
    const calls: InferenceRequest[] = [];
    const config: Config = { ...defaultConfig(), port: 0, telemetryIntervalMs: 300000,
        nodes: [], links: [], resourceGroups: [], targets: [], providers: [{
            id: 'provider', label: 'Fixture provider', kind: 'openai-compatible', enabled: true,
            baseUrl: 'http://127.0.0.1:1/v1', nodeIds: [], resourceGroupIds: [], sharedAccount: false,
            models: [{ model: 'coding', label: 'Coding', capabilities: ['chat'], contextWindow: 16384 }]
        }] };
    const app = new Application({ directory: path.join(root, 'state'), config, complete: async request => {
        calls.push(request);
        return { text: 'Fixture answer', toolCalls: [], finishReason: 'stop', usage: { inputTokens: 20, outputTokens: 8 },
            metrics: { totalMs: 1, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } },
            quota: { state: 'unknown', source: 'unknown', observedAt: now() } };
    } });
    t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
    const owner = app.store.createUser('Owner', 'admin'), member = app.store.createUser('Colleague', 'operator');
    app.catalog.seed(owner.user);
    const original = app.catalog.models(owner.user)[0]!;
    const own = app.catalog.addAccount(member.user, original.providerId, 'Personal');
    const other = app.catalog.addAccount(member.user, original.providerId, 'Second personal account');
    for (const account of [own, other]) app.store.put('account', { ...account, status: 'ready' });
    const route = app.store.put<ModelRoute>('model', { ...original, id: id('mdl'), accountId: own.id });
    const sibling = app.store.put<ModelRoute>('model', { ...route, id: id('mdl'), accountId: other.id });
    const alternative = app.store.put<ModelRoute>('model', { ...sibling, id: id('mdl'), model: 'diagnostic', label: 'Diagnostic' });
    const project: Project = { id: id('prj'), ownerId: owner.user.id, memberIds: [member.user.id], name: 'Shared RC', description: '',
        routes: { primary: original.id, researcher: original.id, coder: original.id, reviewer: original.id }, verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
    const conversation: Conversation = { id: id('conv'), ownerId: member.user.id, projectId: project.id, title: 'Saved thread', messages: [], createdAt: now(), updatedAt: now() };
    app.store.put('project', project); app.store.put('conversation', conversation);
    const url = 'http://127.0.0.1:' + await app.listen();
    const send = async (extra: Record<string, unknown> = {}) => {
        const response = await fetch(url + '/api/conversations/' + conversation.id + '/messages', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + member.token },
            body: JSON.stringify({ text: 'Spiegami la cache associativa', mode: 'chat', routing: { maxWaitMs: null }, ...extra })
        });
        return { status: response.status, data: await response.json() };
    };
    const reopen = async () => {
        const response = await fetch(url + '/api/conversations/' + conversation.id, { headers: { Authorization: 'Bearer ' + member.token } });
        assert.equal(response.status, 200);
        return await response.json() as Conversation;
    };
    const done = async (run: Run) => { await app.orchestrator.idle(run.id); return app.store.require<Run>('run', run.id); };
    return { app, calls, project, conversation, original, route, sibling, alternative, own, other, send, reopen, done };
}

for (const source of ['project', 'conversation', 'conversation-visible-route'] as const) {
    test('HTTP partial wait reset preserves inherited model pooling from ' + source, async t => {
        const f = await fixture(t);
        const projectPolicy: RoutingPreferences = source === 'project'
            ? { strategy: 'auto', accountSelection: 'same-model', fallbackRouteIds: [], maxWaitMs: 12000 }
            : { strategy: 'pinned', fallbackRouteIds: [], maxWaitMs: 12000 };
        f.app.store.put('project', { ...f.project, routing: projectPolicy });
        const history = [{ id: 'previous', role: 'assistant' as const, text: 'Original answer', routeId: f.original.id, createdAt: now() }];
        f.app.store.put('conversation', { ...f.conversation, routeId: f.original.id, messages: history,
            ...(source === 'project' ? {} : { accountSelection: 'same-model' }) });
        const response = await f.send(source === 'conversation-visible-route' ? { routeId: (await f.reopen()).routeId } : {});
        assert.equal(response.status, 202, JSON.stringify(response.data));
        const run = await f.done(response.data);
        assert.equal(run.status, 'succeeded', run.error);
        assert.deepEqual(run.routing, { strategy: 'auto', accountSelection: 'same-model', fallbackRouteIds: [] });
        const roles = Object.values(run.spec!.routes);
        assert.equal(roles.length, 4);
        assert.ok(roles.every(routeId => [f.route.id, f.sibling.id].includes(routeId!)));
        assert.equal(new Set(roles).size, 1);
        assert.equal(f.calls.length, 1);
        assert.ok([f.own.id, f.other.id].includes(f.calls[0]!.connection.accountId));
        assert.deepEqual(f.app.store.require<Conversation>('conversation', f.conversation.id).messages[0], history[0]);
        assert.equal(f.app.store.require<Project>('project', f.project.id).routes.primary, f.original.id);
    });
}

test('HTTP partial wait reset keeps an inherited pin despite a better available sibling', async t => {
    const f = await fixture(t);
    f.app.store.put('project', { ...f.project, routes: { primary: f.route.id }, routing: { strategy: 'pinned', fallbackRouteIds: [], maxWaitMs: 12000 } });
    f.app.catalog.quota(f.other, { state: 'known', source: 'provider-headers', observedAt: now(), remainingRequests: 1000 });
    const response = await f.send();
    assert.equal(response.status, 202, JSON.stringify(response.data));
    const run = await f.done(response.data);
    assert.equal(run.status, 'succeeded', run.error);
    assert.deepEqual(run.routing, { strategy: 'pinned', fallbackRouteIds: [] });
    assert.deepEqual(f.calls.map(call => call.connection.accountId), [f.own.id]);
});

test('HTTP partial wait reset preserves the explicit fallback pool and excludes unlisted siblings', async t => {
    const f = await fixture(t);
    f.app.store.put('project', { ...f.project, routes: { primary: f.route.id }, routing: { strategy: 'auto', fallbackRouteIds: [f.alternative.id], maxWaitMs: 12000 } });
    f.app.catalog.quota(f.own, { state: 'limited', source: 'provider-headers', observedAt: now(), retryAfterMs: 60000 });
    const response = await f.send();
    assert.equal(response.status, 202, JSON.stringify(response.data));
    const run = await f.done(response.data);
    assert.equal(run.status, 'succeeded', run.error);
    assert.deepEqual(run.routing, { strategy: 'auto', fallbackRouteIds: [f.alternative.id] });
    assert.deepEqual(f.calls.map(call => call.model.id), [f.alternative.model]);
    assert.equal(run.spec!.routes.primary, f.route.id);
});

for (const policy of ['pinned', 'explicit-pool'] as const) {
    test('HTTP partial reset cannot remap a private project anchor under ' + policy, async t => {
        const f = await fixture(t);
        f.app.store.put('project', { ...f.project, routing: { strategy: policy === 'pinned' ? 'pinned' : 'auto',
            fallbackRouteIds: policy === 'pinned' ? [] : [f.alternative.id], maxWaitMs: 12000 } });
        const response = await f.send();
        assert.equal(response.status, 404);
        assert.equal(response.data.code, 'NOT_FOUND');
        assert.equal(f.calls.length, 0);
        assert.equal(f.app.store.require<Conversation>('conversation', f.conversation.id).messages.length, 0);
    });
}

test('HTTP partial reset never translates an explicitly supplied foreign route ID', async t => {
    const f = await fixture(t);
    f.app.store.put('project', { ...f.project, routing: { strategy: 'auto', accountSelection: 'same-model', fallbackRouteIds: [], maxWaitMs: 12000 } });
    f.app.store.put('conversation', { ...f.conversation, routeId: f.original.id, accountSelection: 'same-model' });
    const response = await f.send({ routeId: f.original.id });
    assert.equal(response.status, 404);
    assert.equal(response.data.code, 'NOT_FOUND');
    assert.equal(f.calls.length, 0);
});
