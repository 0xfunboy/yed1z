import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Catalog } from '../src/catalog.ts';
import { defaultConfig, type Config, type SeedProvider } from '../src/config.ts';
import { InferenceLoadMonitor } from '../src/inference-load.ts';
import { residencyFence } from '../src/residency.ts';
import { RouteRouter } from '../src/routing.ts';
import { Scheduler } from '../src/scheduler.ts';
import { Store } from '../src/store.ts';
import type { Account, Provider, Telemetry } from '../src/contracts.ts';

async function http(t: test.TestContext, handler: RequestListener) {
    const server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return 'http://127.0.0.1:' + address.port;
}

async function fixture(t: test.TestContext) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-routing-rc5-'));
    const store = new Store(root);
    t.after(async () => { store.close(); await rm(root, { recursive: true, force: true }); });
    const config: Config = {
        ...defaultConfig(),
        nodes: [{ id: 'gpu-node', label: 'CUDA', kind: 'cuda', capabilities: ['inference'] }],
        resourceGroups: [{ id: 'gpu', label: 'CUDA memory', nodeIds: ['gpu-node'], capacity: 1 }],
        providers: [{ id: 'local', label: 'Local', kind: 'openai-compatible', enabled: true,
            baseUrl: 'http://127.0.0.1:1/v1', nodeIds: ['gpu-node'], resourceGroupIds: ['gpu'],
            models: [{ model: 'local', label: 'Local', capabilities: ['chat'] }] },
        { id: 'cloud', label: 'Cloud', kind: 'openai-compatible', enabled: true,
            baseUrl: 'http://127.0.0.1:2/v1', nodeIds: [], resourceGroupIds: [],
            models: [{ model: 'cloud', label: 'Cloud', capabilities: ['chat'] }] }],
        links: [], targets: []
    };
    const user = store.createUser('Operator', 'operator').user;
    const scheduler = new Scheduler(config.resourceGroups), catalog = new Catalog(store, config, scheduler);
    catalog.seed(user);
    const local = catalog.models(user).find(model => model.providerId === 'local')!;
    const cloud = catalog.models(user).find(model => model.providerId === 'cloud')!;
    return { store, config, user, scheduler, catalog, router: new RouteRouter(catalog), local, cloud };
}

test('cancelling the first load-probe subscriber leaves a colleague on the same read alive', async t => {
    const reached = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    let calls = 0;
    const url = await http(t, (_req, res) => {
        calls++; reached.resolve();
        void finish.promise.then(() => res.end('{"activeRequests":0,"capacity":1}'));
    });
    const monitor = new InferenceLoadMonitor();
    const target = { id: 'gpu', loadProbe: { kind: 'json' as const, url } };
    const firstOwner = new AbortController();
    const first = monitor.sampleNow([target], firstOwner.signal);
    const cancelled = assert.rejects(first, { name: 'AbortError' });
    await reached.promise;
    const colleague = monitor.sampleNow([target], AbortSignal.timeout(1500));
    firstOwner.abort(); finish.resolve();
    await cancelled;
    await colleague;
    assert.equal(calls, 1, 'The second subscriber should share the still-valid GET.');
    assert.equal(monitor.observations.get('gpu')?.status, 'available');
});

test('an abandoned load read is cancelled and does not poison the next subscriber', async t => {
    const reached = Promise.withResolvers<void>();
    let calls = 0;
    const url = await http(t, (_req, res) => {
        calls++;
        if (calls === 1) { reached.resolve(); return; }
        res.end('{"activeRequests":0,"capacity":1}');
    });
    const monitor = new InferenceLoadMonitor(), owner = new AbortController();
    const targets = [{ id: 'gpu', loadProbe: { kind: 'json' as const, url } }];
    const cancelled = assert.rejects(monitor.sampleNow(targets, owner.signal), { name: 'AbortError' });
    await reached.promise; owner.abort(); await cancelled;
    await monitor.sampleNow(targets, AbortSignal.timeout(1500));
    assert.equal(calls, 2);
    assert.equal(monitor.observations.get('gpu')?.status, 'available');
});

test('automatic residency checks honor the routing deadline and leave an approved cloud route usable', async t => {
    let calls = 0;
    const url = await http(t, () => { calls++; });
    const f = await fixture(t);
    Object.assign(f.config.providers[0], {
        activation: { modelsUrl: url + '/models', expectedModel: 'local' },
        residency: { mode: 'observe', service: 'chat', priority: 50 }
    });
    const at = performance.now();
    const lease = await f.router.reserve({ user: f.user, preferredRouteId: f.local.id,
        alternativeRouteIds: [f.cloud.id], strategy: 'auto', signal: AbortSignal.timeout(1500), maxWaitMs: 35 });
    try {
        assert.equal(lease.route.id, f.cloud.id);
        assert.ok(performance.now() - at < 600, 'Readiness must fit the request budget, not its independent five-second timeout.');
        assert.equal(calls, 1);
        assert.equal(f.scheduler.snapshot().gpu ?? 0, 0);
    } finally { lease.release(); }
});

test('zero wait uses an approved alternative without starting a residency network probe', async t => {
    let calls = 0;
    const url = await http(t, (_req, res) => { calls++; res.end('{"data":[{"id":"local"}]}'); });
    const f = await fixture(t);
    Object.assign(f.config.providers[0], {
        activation: { modelsUrl: url + '/models', expectedModel: 'local' },
        residency: { mode: 'observe', service: 'chat', priority: 50 }
    });
    const lease = await f.router.reserve({ user: f.user, preferredRouteId: f.local.id,
        alternativeRouteIds: [f.cloud.id], strategy: 'auto', signal: AbortSignal.timeout(1500), maxWaitMs: 0 });
    try { assert.equal(lease.route.id, f.cloud.id); assert.equal(calls, 0); }
    finally { lease.release(); }
});

test('a policy-preferred free cloud route does not wait for a worse residency alternative', async t => {
    let calls = 0;
    const url = await http(t, () => { calls++; });
    const f = await fixture(t);
    Object.assign(f.config.providers[0], {
        activation: { modelsUrl: url + '/models', expectedModel: 'local' },
        residency: { mode: 'observe', service: 'chat', priority: 50 }
    });
    const lease = await f.router.reserve({ user: f.user, preferredRouteId: f.cloud.id,
        alternativeRouteIds: [f.local.id], strategy: 'auto', signal: AbortSignal.timeout(1500), maxWaitMs: 1000 });
    try { assert.equal(lease.route.id, f.cloud.id); assert.equal(calls, 0, 'Inferior alternatives need no network probe.'); }
    finally { lease.release(); }
});

test('a better measured managed candidate still gets its residency preflight before selection', async t => {
    let calls = 0;
    const url = await http(t, (_req, res) => { calls++; res.end('{"data":[{"id":"local"}]}'); });
    const f = await fixture(t);
    Object.assign(f.config.providers[0], {
        activation: { modelsUrl: url + '/models', expectedModel: 'local' },
        residency: { mode: 'observe', service: 'chat', priority: 50 }
    });
    const estimate = { currency: 'USD', source: 'operator' as const, observedAt: new Date().toISOString(), outputPerMillion: 1 };
    f.store.put('model', { ...f.local, routingEstimate: { ...estimate, inputPerMillion: 1 } });
    f.store.put('model', { ...f.cloud, routingEstimate: { ...estimate, inputPerMillion: 10 } });
    const lease = await f.router.reserve({ user: f.user, preferredRouteId: f.cloud.id,
        alternativeRouteIds: [f.local.id], strategy: 'auto', optimization: 'least-cost',
        signal: AbortSignal.timeout(1500), maxWaitMs: 1000 });
    try { assert.equal(lease.route.id, f.local.id); assert.equal(calls, 1, 'Free cloud is not permission to ignore the chosen cost policy.'); }
    finally { lease.release(); }
});

test('a fast candidate losing quota after its grant returns to the managed preflight', async t => {
    let calls = 0;
    const url = await http(t, (_req, res) => { calls++; res.end('{"data":[{"id":"local"}]}'); });
    const f = await fixture(t);
    Object.assign(f.config.providers[0], {
        activation: { modelsUrl: url + '/models', expectedModel: 'local' },
        residency: { mode: 'observe', service: 'chat', priority: 50 }
    });
    const pending = f.router.reserve({ user: f.user, preferredRouteId: f.cloud.id,
        alternativeRouteIds: [f.local.id], strategy: 'auto', signal: AbortSignal.timeout(1500), maxWaitMs: 1000 });
    f.catalog.quota(f.store.require<Account>('account', f.cloud.accountId), {
        state: 'known', source: 'provider-headers', observedAt: new Date().toISOString(), remainingRequests: 0
    });
    const lease = await pending;
    try {
        assert.equal(lease.route.id, f.local.id);
        assert.equal(calls, 1, 'An alternative cannot inherit the bypass of the invalidated winner.');
        assert.equal(f.scheduler.used.get('account:' + f.cloud.accountId) ?? 0, 0);
    } finally { lease.release(); }
});

test('a user downgraded while queued cannot receive a lease that could activate an engine', async t => {
    const f = await fixture(t), signal = AbortSignal.timeout(1500);
    const releaseBusy = await f.scheduler.acquire(['gpu'], signal);
    const queued = Promise.withResolvers<void>();
    const pending = f.router.reserve({ user: f.user, preferredRouteId: f.local.id,
        signal, maxWaitMs: 1000, onQueued: () => queued.resolve() });
    await queued.promise;
    f.store.put('user', { ...f.user, role: 'viewer' });
    releaseBusy();
    await assert.rejects(pending, { code: 'FORBIDDEN' });
    assert.equal(f.scheduler.snapshot().gpu, 0);
    assert.equal(f.catalog.credits.inspect(f.store.require('account', f.local.accountId), undefined).length, 0);
});

test('a native account lease rechecks operator status at each inference round', async t => {
    const f = await fixture(t);
    const provider = f.store.require<Provider>('provider', 'cloud');
    f.store.put('provider', { ...provider, kind: 'codex' });
    const lease = await f.router.reserve({ user: f.user, preferredRouteId: f.cloud.id,
        signal: AbortSignal.timeout(1500), purpose: 'coder', nativeAllowed: true });
    let dispatches = 0;
    try {
        f.store.put('user', { ...f.user, role: 'member' });
        await assert.rejects(lease.invoke(10, async () => { dispatches++; return { inputTokens: 1 }; }), { code: 'TRUSTED_EXECUTION' });
        assert.equal(dispatches, 0);
    } finally { lease.release(); }
});

test('memory observations expiring during peer readiness cannot authorize an autonomous switch', async t => {
    const time = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: time });
    const f = await fixture(t), secretEnv = 'YED1Z_TEST_RC5_RESIDENCY';
    process.env[secretEnv] = 'fixture-control-only-no-production-credential';
    t.after(() => { delete process.env[secretEnv]; });
    const url = await http(t, (req, res) => {
        if (req.url === '/health') {
            res.end(JSON.stringify({ scope: 'registered-ingress', protocol: 'yed1z-node/1', durable: true,
                generation: 1, admissionRevision: 0, queuedRequests: 0,
                resources: [{ id: 'gpu', capacity: 1, active: 0, quarantined: false }] }));
            return;
        }
        t.mock.timers.setTime(time + 31_000);
        res.end('{"data":[{"id":"encoder"}]}');
    });
    const timestamp = new Date(time).toISOString();
    function source(id: string, service: 'chat' | 'embedding', priority: number): SeedProvider {
        return { id, label: id, kind: 'openai-compatible', enabled: true,
            nodeIds: ['gpu-node'], resourceGroupIds: ['gpu'],
            activation: { modelsUrl: url + '/models', expectedModel: id, nodeProtocol: true,
                switchUrl: url + '/node/v1/lifecycle/' + id, switchSecretEnv: secretEnv },
            residency: { mode: 'guarded', service, priority, evictable: service === 'embedding', maxReloadMs: 1000,
                admissionAudit: { at: timestamp, expiresAt: new Date(time + 100000).toISOString(), digest: 'a'.repeat(64) },
                measured: { at: timestamp, reloadMs: 10, byGroupMiB: { gpu: { peak: 100, reclaimFloor: 80 } } } } };
    }
    const chat = source('chat', 'chat', 50), encoder = source('encoder', 'embedding', 1);
    f.config.providers = [chat, encoder];
    const telemetry: Telemetry = { nodeId: 'gpu-node', status: 'online', quality: 'measured', observedAt: timestamp,
        gpuMemoryTotalBytes: 256 * 1048576, gpuMemoryUsedBytes: 200 * 1048576 };
    await assert.rejects(residencyFence(chat, f.config, new Map([['gpu-node', telemetry]]), AbortSignal.timeout(1500)), { code: 'RESIDENCY_WAIT' });
});
