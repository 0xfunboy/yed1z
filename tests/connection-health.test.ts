import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.ts';
import { Catalog } from '../src/catalog.ts';
import { defaultConfig } from '../src/config.ts';
import { Scheduler } from '../src/scheduler.ts';
import { ConnectionHealth } from '../src/connection-health.ts';
import type { ModelRoute, Provider } from '../src/contracts.ts';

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
