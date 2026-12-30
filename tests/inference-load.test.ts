import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { currentLoad, InferenceLoadMonitor, sampleProviderLoad, validateLoadProbe } from '../src/inference-load.ts';
import type { LoadProbe, LoadProbeTarget, ProviderLoadObservation } from '../src/load-types.ts';
import { Catalog } from '../src/catalog.ts';
import { Scheduler } from '../src/scheduler.ts';
import { Store } from '../src/store.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { RouteRouter } from '../src/routing.ts';
import type { ModelRoute } from '../src/contracts.ts';

const signal = () => AbortSignal.timeout(3000);
const code = (expected: string) => (error: unknown) => (error as {code?:string}).code === expected;
function gate() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
async function http(t: test.TestContext, listener: RequestListener) {
    const server = createServer(listener);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    return 'http://127.0.0.1:' + address.port;
}
const target = (url: string, overrides: Partial<LoadProbe> = {}): LoadProbeTarget => ({ id: 'engine', loadProbe: { kind: 'json', url, ...overrides } });

function bridgeLoad(profile: 'rtx-3090-v1' | 'dual-strix-v1', reason = 'OK') {
    const rtx = profile === 'rtx-3090-v1';
    const nodes = rtx ? ['accelerator-llm'] : ['01-COMPUTE', '02-COMPUTE'];
    const groups = rtx ? ['cuda3090-memory'] : ['strix01-memory', 'strix02-memory'];
    return {
        protocol: 'yed1z-node/1', scope: 'registered-ingress', ok: true, durable: true, generation: 1,
        activeRequests: 0, queuedRequests: 0, uncertainRequests: 0, capacity: reason === 'OK' ? 1 : 0,
        resources: groups.map(id => ({ id, capacity: 1, active: 0, quarantined: false })),
        pressure: { profile, ok: reason === 'OK', reason, nodes: nodes.map(node => ({ node, detail: 'private-sample' })) }
    };
}

test('a protected probe rejects a legacy tunnel, mismatched domain and contradictory proof of capacity', async t => {
    const rtx = bridgeLoad('rtx-3090-v1'), strix = bridgeLoad('dual-strix-v1');
    let payload: unknown = rtx;
    const url = await http(t, (_req, res) => res.end(JSON.stringify(payload)));
    const provider = target(url, { pressureProfile: 'rtx-3090-v1' });
    const dual = target(url, { pressureProfile: 'dual-strix-v1' });
    const ok = await sampleProviderLoad(provider, signal());
    assert.equal(ok.status, 'available');
    assert.ok(!JSON.stringify(ok).includes('private-sample'));
    assert.equal(currentLoad(ok, dual.loadProbe!)?.status, 'unknown');
    const legacy = await sampleProviderLoad(target(url), signal());
    assert.equal(currentLoad(legacy, provider.loadProbe!)?.status, 'unknown');
    assert.throws(() => validateLoadProbe({ ...provider.loadProbe!, kind: 'llama-slots' }));
    assert.throws(() => validateLoadProbe({ ...provider.loadProbe!, pressureProfile: 'other' as never }));
    assert.throws(() => validateLoadProbe(provider.loadProbe!, ['strix01-memory']));
    for (const bad of [strix, { activeRequests: 0, capacity: 1 }, { ...rtx, pressure: undefined },
        { ...rtx, protocol: undefined }, { ...rtx, capacity: undefined }, { ...rtx, durable: false },
        { ...rtx, resources: [] }, { ...rtx, resources: strix.resources.slice(0, 1) },
        { ...rtx, resources: [{ ...rtx.resources[0], active: 1 }] },
        { ...rtx, pressure: { ...rtx.pressure, nodes: [{ node: 'other' }] } },
        { ...rtx, pressure: { ...rtx.pressure, nodes: [] } },
        { ...rtx, pressure: { ...rtx.pressure, reason: 'PRESSURE_CUDA_FOREIGN' } },
        { ...rtx, pressure: { ...rtx.pressure, ok: false, reason: 'PRESSURE_CUDA_VRAM' } }]) {
        payload = bad;
        const load = await sampleProviderLoad(provider, signal());
        assert.equal(load.status, 'unknown');
        assert.equal(load.capacity, undefined);
        assert.equal(load.activeRequests, undefined);
    }
    payload = strix;
    assert.equal((await sampleProviderLoad(dual, signal())).status, 'available');
    payload = { ...strix, pressure: { ...strix.pressure, nodes: strix.pressure.nodes.toReversed() } };
    assert.equal((await sampleProviderLoad(dual, signal())).status, 'unknown');
    payload = { ...rtx, capacity: 0, pressure: { ...rtx.pressure, ok: false, reason: 'PRESSURE_CUDA_SAMPLE', nodes: [] } };
    const veto = await sampleProviderLoad(provider, signal());
    assert.equal(veto.status, 'busy');
    assert.match(veto.reason, /accelerator-llm/);
});

test('an RTX pressure veto covers every GPU route while healthy Strix remains available, and vice versa', async t => {
    let gpu = bridgeLoad('rtx-3090-v1', 'PRESSURE_CUDA_FOREIGN'), dual = bridgeLoad('dual-strix-v1');
    const url = await http(t, (req, res) => res.end(JSON.stringify(req.url === '/gpu' ? gpu : dual)));
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-protected-routing-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const owner = store.createUser('Operator', 'admin').user;
    const config = defaultConfig();
    config.providers = ['gpu-a', 'gpu-b', 'dual'].map(id => ({
        id, label: id, kind: 'openai-compatible', enabled: true, baseUrl: url,
        nodeIds: id === 'dual' ? ['strix01', 'strix02'] : ['accelerator'],
        resourceGroupIds: id === 'dual' ? ['strix01-memory', 'strix02-memory'] : ['cuda3090-memory'],
        loadProbe: id === 'gpu-b' ? undefined : { kind: 'json', url: url + (id === 'dual' ? '/dual' : '/gpu'),
            pressureProfile: id === 'dual' ? 'dual-strix-v1' : 'rtx-3090-v1' },
        models: [{ model: id, label: id, capabilities: ['chat'] }]
    }));
    const scheduler = new Scheduler(config.resourceGroups), catalog = new Catalog(store, config, scheduler);
    catalog.seed(owner);
    for (const account of catalog.accounts(owner)) store.put('account', { ...account, status: 'ready' });
    const router = new RouteRouter(catalog);
    const routes = Object.fromEntries(catalog.models(owner).map(route => [route.providerId, route.id]));
    const options = { user: owner, purpose: 'chat' as const, preferredRouteId: routes['gpu-b'] };
    await catalog.loadMonitor.refresh(config.providers, signal());
    for (const id of ['gpu-a', 'gpu-b']) {
        const row = router.availability(owner).find(row => row.routeId === routes[id]);
        assert.equal(row?.status, 'busy');
        assert.match(row!.reason, /esterno.*RTX 3090/);
    }
    await assert.rejects(router.reserve({ ...options, signal: signal(), maxWaitMs: 0 }), code('EXTERNAL_BUSY'));
    const first = await router.reserve({ ...options, alternativeRouteIds: [routes.dual], strategy: 'auto', signal: signal() });
    assert.equal(first.route.id, routes.dual);
    first.release();
    gpu = bridgeLoad('rtx-3090-v1');
    dual = bridgeLoad('dual-strix-v1', 'PRESSURE_PSI');
    await catalog.loadMonitor.refresh(config.providers, signal());
    const second = await router.reserve({ ...options, preferredRouteId: routes.dual, alternativeRouteIds: [routes['gpu-a']], strategy: 'auto', signal: signal() });
    assert.equal(second.route.id, routes['gpu-a']);
    second.release();
    // Only the large model now lacks headroom. It must not strand the
    // resident on the same GPU behind a physical veto of its own.
    config.providers[0].activation={expectedModel:'gpu-a',modelsUrl:url+'/models'};
    Object.assign(gpu.pressure,{blockedSwitches:[{model:'gpu-a',reason:'PRESSURE_RAM'}]});
    await catalog.loadMonitor.refresh(config.providers, signal());
    assert.equal(router.availability(owner).find(row=>row.routeId===routes['gpu-a'])?.status,'busy');
    const warm=await router.reserve({...options,signal:signal(),maxWaitMs:200});
    assert.equal(warm.route.id,routes['gpu-b']);
    warm.release();
});

test('JSON load probes preserve measured zeros, unknown optional counters and explicit saturation', async t => {
    let payload: unknown = { activeRequests: 0, queuedRequests: 0, capacity: 4 };
    const url = await http(t, (req, res) => { assert.equal(req.method, 'GET'); assert.equal(req.url, '/load'); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(payload)); });
    const provider = target(url + '/load');
    const free = await sampleProviderLoad(provider, signal());
    assert.equal(free.status, 'available'); assert.equal(free.activeRequests, 0); assert.equal(free.queuedRequests, 0); assert.equal(free.capacity, 4);
    assert.ok(free.observedAt && free.expiresAt); assert.ok(!JSON.stringify(free).includes(url));
    payload = { activeRequests: 1, capacity: 4 };
    const partial = await sampleProviderLoad(provider, signal());
    assert.equal(partial.status, 'available'); assert.equal(partial.queuedRequests, undefined);
    payload = { activeRequests: 1, queuedRequests: 2, capacity: 4 };
    assert.equal((await sampleProviderLoad(provider, signal())).status, 'busy');
    payload = { activeRequests: 4, capacity: 4 };
    assert.equal((await sampleProviderLoad(provider, signal())).status, 'busy');
    payload = { activeRequests: 1 };
    const unknownCapacity = await sampleProviderLoad(provider, signal());
    assert.equal(unknownCapacity.status, 'unknown'); assert.equal(unknownCapacity.activeRequests, 1); assert.equal(unknownCapacity.capacity, undefined);
    payload = { activeRequests: 0, capacity: 0 };
    assert.equal((await sampleProviderLoad(provider, signal())).status, 'busy');
});

test('llama slots count boolean processing flags and discard private per-slot parameters', async t => {
    let payload: unknown = [{ id: 0, is_processing: false, params: { prompt: 'do-not-retain-user-prompt' } }, { id: 1, is_processing: true }];
    const url = await http(t, (_req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(payload)); });
    const provider = target(url + '/slots', { kind: 'llama-slots' });
    const sample = await sampleProviderLoad(provider, signal());
    assert.equal(sample.status, 'available'); assert.equal(sample.activeRequests, 1); assert.equal(sample.capacity, 2); assert.equal(sample.queuedRequests, undefined);
    assert.ok(!JSON.stringify(sample).includes('do-not-retain'));
    assert.equal((await sampleProviderLoad(target(url + '/slots', { kind: 'llama-slots', capacity: 1 }), signal())).status, 'busy');
    payload = [{ id: 0, is_processing: 'false' }];
    const malformed = await sampleProviderLoad(provider, signal());
    assert.equal(malformed.status, 'unknown'); assert.equal(malformed.activeRequests, undefined);
    payload = [{ id: 0, is_processing: false }, { id: 0, is_processing: false }];
    assert.equal((await sampleProviderLoad(provider, signal())).status, 'unknown');
});

test('HTTP failure, malformed counters and bounded body failures never become idle samples', async t => {
    let mode = 'http';
    const url = await http(t, (_req, res) => {
        if (mode === 'http') { res.writeHead(401); res.end('private provider detail'); return; }
        if (mode === 'huge') { res.end(JSON.stringify({ activeRequests: 0, padding: 'x'.repeat(600000) })); return; }
        res.setHeader('Content-Type', 'application/json'); res.end(mode === 'negative' ? '{"activeRequests":-1}' : '{"activeRequests":"0"}');
    });
    for (const next of ['http', 'negative', 'string', 'huge']) {
        mode = next;
        const sample = await sampleProviderLoad(target(url), signal());
        assert.equal(sample.status, 'unknown'); assert.equal(sample.activeRequests, undefined);
        assert.equal(sample.observedAt, undefined); assert.ok(!JSON.stringify(sample).includes('private provider detail'));
    }
});

test('probe timeout is bounded, stale samples stay distinct and configured credentials in URLs are rejected', async t => {
    const url = await http(t, (_req, res) => { setTimeout(() => res.end('{"activeRequests":0,"capacity":1}'), 150); });
    const timedOut = await sampleProviderLoad(target(url, { timeoutMs: 50 }), signal());
    assert.equal(timedOut.status, 'unknown'); assert.match(timedOut.reason, /timeout/);
    const observation: ProviderLoadObservation = { providerId: 'engine', kind: 'json', status: 'available', source: 'engine', lastAttemptAt: '2026-11-17T00:00:00.000Z', observedAt: '2026-11-17T00:00:00.000Z', expiresAt: '2026-11-17T00:00:01.000Z', activeRequests: 0, capacity: 1, reason: 'measured' };
    assert.equal(currentLoad(observation, { kind: 'json', url, maxAgeMs: 1000 }, Date.parse('2026-11-17T00:00:00.500Z'))?.status, 'available');
    assert.equal(currentLoad(observation, { kind: 'json', url, maxAgeMs: 1000 }, Date.parse('2026-11-17T00:00:02.000Z'))?.status, 'stale');
    assert.equal(observation.status, 'available', 'Freshness view must not mutate the observed sample.');
    assert.throws(() => validateLoadProbe({ kind: 'json', url: 'http://user:password@localhost/load' }));
    assert.throws(() => validateLoadProbe({ kind: 'json', url: url + '/load?token=secret' }));
});

test('monitor polls only configured endpoints with at most four concurrent GETs and coalesces refreshes', async t => {
    let inFlight = 0, maximum = 0, requests = 0;
    const url = await http(t, (req, res) => {
        assert.equal(req.method, 'GET'); requests++; inFlight++; maximum = Math.max(maximum, inFlight);
        setTimeout(() => { inFlight--; res.end('{"activeRequests":0,"capacity":1}'); }, 20);
    });
    const providers: LoadProbeTarget[] = Array.from({ length: 9 }, (_, index) => ({ ...target(url + '/load/' + index), id: 'engine-' + index }));
    providers.push({ id: 'unconfigured' }, { id: 'disabled', enabled: false, loadProbe: { kind: 'json', url } });
    const monitor = new InferenceLoadMonitor(), first = monitor.refresh(providers, signal()), second = monitor.refresh(providers, signal());
    assert.equal(first, second); const observed = await first;
    assert.equal(requests, 9); assert.equal(observed.length, 9); assert.ok(maximum <= 4);
    await monitor.refresh([], signal()); assert.equal(monitor.observations.size, 0);
});

async function routingFixture(t: test.TestContext, url: string) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-external-load-'));
    const store = new Store(directory); t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const owner = store.createUser('Operator', 'admin').user;
    const config: Config = {
        ...defaultConfig(),
        nodes: [{ id: 'node', label: 'GPU', kind: 'server', capabilities: ['inference'] }],
        resourceGroups: [{ id: 'gpu', label: 'Exclusive GPU', nodeIds: ['node'], capacity: 1 }],
        providers: [
            { id: 'local', label: 'Local', kind: 'openai-compatible', enabled: true, baseUrl: url, nodeIds: ['node'], resourceGroupIds: ['gpu'], loadProbe: { kind: 'json', url: url + '/load', maxAgeMs: 1000 }, models: [{ model: 'local', label: 'Local', capabilities: ['chat'] }] },
            { id: 'another-engine', label: 'Alternative engine on same GPU', kind: 'openai-compatible', enabled: true, baseUrl: url, nodeIds: ['node'], resourceGroupIds: ['gpu'], models: [{ model: 'other', label: 'Other', capabilities: ['chat'] }] },
            { id: 'approved-cloud', label: 'Cloud', kind: 'openai-compatible', enabled: true, baseUrl: url, nodeIds: [], resourceGroupIds: [], models: [{ model: 'cloud', label: 'Cloud', capabilities: ['chat'] }] }
        ]
    };
    const scheduling = new Scheduler(config.resourceGroups), catalog = new Catalog(store, config, scheduling);
    catalog.seed(owner);
    for (const account of catalog.accounts(owner)) store.put('account', { ...account, status: 'ready' });
    const monitor = catalog.loadMonitor, router = new RouteRouter(catalog);
    const routes = Object.fromEntries(catalog.models(owner).map(route => [route.providerId, route])) as Record<'local'|'another-engine'|'approved-cloud', ModelRoute>;
    return { store, config, scheduler: scheduling, catalog, monitor, router, routes, owner };
}

test('fresh external activity blocks exclusive hardware and selects an explicitly approved other provider', async t => {
    let activeRequests = 1;
    const url = await http(t, (_req, res) => res.end(JSON.stringify({ activeRequests, queuedRequests: 0, capacity: 4 })));
    const f = await routingFixture(t, url);
    await f.monitor.refresh(f.config.providers, signal());
    assert.equal(f.monitor.observations.get('local')?.status, 'available', 'Engine has free slots but hardware is exclusive.');
    const availability = f.router.availability(f.owner);
    assert.equal(availability.find(row => row.routeId === f.routes.local.id)?.status, 'busy');
    assert.equal(availability.find(row => row.routeId === f.routes['another-engine'].id)?.status, 'busy', 'A different engine cannot switch shared busy hardware.');
    assert.equal(availability.find(row => row.routeId === f.routes.local.id)?.externalActiveRequests, 1);
    const alternate = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, alternativeRouteIds: [f.routes['approved-cloud'].id], strategy: 'auto', purpose: 'chat', signal: signal() });
    assert.equal(alternate.route.id, f.routes['approved-cloud'].id); alternate.release();
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal(), maxWaitMs: 30000 }), code('EXTERNAL_BUSY'));
    assert.equal(f.scheduler.queue.length, 0); assert.equal(f.scheduler.snapshot().gpu ?? 0, 0);
    activeRequests = 0; await f.monitor.refresh(f.config.providers, signal());
    const local = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal(), maxWaitMs: 0 }); local.release();
});

test('missing, failed and stale configured load probes block admission rather than assuming zero activity', async t => {
    let fail = false;
    const url = await http(t, (_req, res) => { if (fail) { res.writeHead(503); res.end(); } else res.end('{"activeRequests":0,"capacity":1}'); });
    const f = await routingFixture(t, url);
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() }), code('LOAD_UNAVAILABLE'));
    await f.monitor.refresh(f.config.providers, signal());
    const sample = f.monitor.observations.get('local')!;
    f.monitor.observations.set('local', { ...sample, observedAt: new Date(Date.now() - 5000).toISOString(), expiresAt: new Date(Date.now() - 4000).toISOString() });
    assert.equal(f.monitor.snapshot(f.config.providers)[0].status, 'stale');
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes['another-engine'].id, purpose: 'chat', signal: signal() }), code('LOAD_UNAVAILABLE'));
    fail = true; await f.monitor.refresh(f.config.providers, signal());
    assert.equal(f.monitor.observations.get('local')?.activeRequests, undefined);
    assert.equal(f.router.availability(f.owner).find(row => row.routeId === f.routes.local.id)?.status, 'unavailable');
});

test('a new external busy sample is rechecked after a queued local lease is granted', async t => {
    let activeRequests = 0;
    const url = await http(t, (_req, res) => res.end(JSON.stringify({ activeRequests, capacity: 1 })));
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    const waiting = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal(), maxWaitMs: 1000 });
    activeRequests = 1; await f.monitor.refresh(f.config.providers, signal());
    first.release(); await assert.rejects(waiting, code('EXTERNAL_BUSY'));
    assert.equal(f.scheduler.queue.length, 0); assert.equal(f.scheduler.snapshot().gpu, 0);
});

for (const remaining of ['idle', 'external', 'quarantined'] as const) test(`a busy shared probe joins the local queue and rechecks ${remaining} after the owner releases`, async t => {
    let activeRequests = 0, uncertainRequests = 0;
    const url = await http(t, (_req, res) => res.end(JSON.stringify({ activeRequests, uncertainRequests, capacity: 1 })));
    const f = await routingFixture(t, url);
    f.config.providers[1].loadProbe = { ...f.config.providers[0].loadProbe! };
    await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    activeRequests = 1; await f.monitor.refresh(f.config.providers, signal());
    const selected = remaining === 'idle' ? f.routes.local : f.routes['another-engine'];
    const waiting = f.router.reserve({ user: f.owner, preferredRouteId: selected.id, purpose: 'chat', signal: signal(), maxWaitMs: 1000 });
    // A sibling observes the same node-wide counter; it is not evidence of a
    // different resident model and must not exclude local FIFO scheduling.
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(f.scheduler.queue.length, 1);
    const outcome = waiting.then(lease => ({ lease }), error => ({ error }));
    activeRequests = remaining === 'external' ? 1 : 0;
    uncertainRequests = remaining === 'quarantined' ? 1 : 0;
    first.release();
    const result = await outcome;
    if (remaining === 'idle') {
        assert.ok('lease' in result); result.lease.release();
    } else {
        assert.ok('error' in result);
        assert.equal(result.error.code, remaining === 'external' ? 'EXTERNAL_BUSY' : 'NODE_QUARANTINED');
    }
    assert.equal(f.scheduler.snapshot().gpu, 0); assert.equal(f.scheduler.queue.length, 0);
});

test('a completed HTTP inference reconciles its own busy sample before the next pinned round', async t => {
    let activeRequests = 0, probes = 0, inferenceCalls = 0;
    const started = gate(); let finish!: () => void;
    const url = await http(t, (req, res) => {
        if (req.method === 'POST' && req.url === '/infer') {
            inferenceCalls++; activeRequests++; started.resolve();
            finish = () => { activeRequests--; res.end('finished'); };
            return;
        }
        assert.equal(req.url, '/load'); probes++;
        res.end(JSON.stringify({ activeRequests, capacity: 1 }));
    });
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    const inference = fetch(url + '/infer', { method: 'POST', signal: signal() });
    await started.promise; await f.monitor.refresh(f.config.providers, signal());
    assert.equal(f.monitor.observations.get('local')?.activeRequests, 1);
    finish(); assert.equal(await (await inference).text(), 'finished'); first.release();
    // A fresh router instance models the next task/tool round, with no timer poll.
    const second = await new RouteRouter(f.catalog).reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', strategy: 'pinned', maxWaitMs: 1000, signal: signal() });
    assert.equal(second.route.id, f.routes.local.id); assert.equal(second.switched, false);
    assert.equal(probes, 3, 'Admission must perform one authoritative read after the local release.');
    assert.equal(f.monitor.observations.get('local')?.activeRequests, 0);
    assert.equal(inferenceCalls, 1, 'Reconciliation cannot replay inference.');
    second.release(); assert.equal(f.scheduler.snapshot().gpu, 0);
});

test('reconciliation preserves real external work rather than subtracting the completed local request', async t => {
    let activeRequests = 0, probes = 0;
    const url = await http(t, (_req, res) => { probes++; res.end(JSON.stringify({ activeRequests, capacity: 1 })); });
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    activeRequests = 2; await f.monitor.refresh(f.config.providers, signal());
    activeRequests = 1; first.release();
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes['another-engine'].id, purpose: 'chat', maxWaitMs: 1000, signal: signal() }), code('EXTERNAL_BUSY'));
    assert.equal(probes, 3); assert.equal(f.monitor.observations.get('local')?.activeRequests, 1);
    assert.equal(f.scheduler.snapshot().gpu, 0); assert.equal(f.scheduler.queue.length, 0);
    const fallback = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, alternativeRouteIds: [f.routes['approved-cloud'].id], strategy: 'auto', purpose: 'chat', signal: signal() });
    assert.equal(fallback.route.id, f.routes['approved-cloud'].id); fallback.release();
    assert.equal(probes, 3, 'A fresh busy observation does not trigger repeated probes.');
});

test('an in-flight probe started before release cannot qualify just because its response arrived later', async t => {
    let activeRequests = 0, probes = 0, holdNext = false;
    const captured = gate(); let deliverOld!: () => void;
    const url = await http(t, (_req, res) => {
        probes++;
        const body = JSON.stringify({ activeRequests, capacity: 1 });
        if (holdNext) { holdNext = false; deliverOld = () => res.end(body); captured.resolve(); }
        else res.end(body);
    });
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    activeRequests = 1; holdNext = true;
    const oldPoll = f.monitor.refresh(f.config.providers, signal()); await captured.promise;
    activeRequests = 0; first.release();
    const pending = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', maxWaitMs: 1000, signal: signal() });
    deliverOld(); await oldPoll;
    const second = await pending;
    assert.equal(probes, 3); assert.equal(f.monitor.observations.get('local')?.activeRequests, 0);
    assert.equal(second.route.id, f.routes.local.id); second.release();
});

test('a queued pinned reservation rechecks after the preceding local lease releases', async t => {
    let activeRequests = 0, probes = 0;
    const url = await http(t, (_req, res) => { probes++; res.end(JSON.stringify({ activeRequests, capacity: 1 })); });
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    const waiting = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal(), maxWaitMs: 1000 });
    assert.equal(f.scheduler.queue.length, 1);
    activeRequests = 1; await f.monitor.refresh(f.config.providers, signal());
    activeRequests = 0; first.release();
    const second = await waiting;
    assert.equal(probes, 3); assert.equal(f.scheduler.snapshot().gpu, 1);
    second.release(); assert.equal(f.scheduler.snapshot().gpu, 0); assert.equal(f.scheduler.queue.length, 0);
});

test('failed, bounded and cancelled reconciliation remains closed and releases queued model resources', async t => {
    let mode = 'free', probes = 0;
    let observed = gate();
    const url = await http(t, (_req, res) => {
        probes++; observed.resolve();
        if (mode === 'hang') return;
        if (mode === 'fail') { res.writeHead(503); res.end(); return; }
        res.end('{"activeRequests":0,"capacity":1}');
    });
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() });
    const waiting = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal(), maxWaitMs: 40 });
    mode = 'hang'; first.release(); const start = Date.now();
    await assert.rejects(waiting, code('LOAD_UNAVAILABLE'));
    assert.ok(Date.now() - start < 500, 'Request budget bounds reconciliation even if the configured probe timeout is longer.');
    assert.equal(f.scheduler.snapshot().gpu, 0); assert.equal(f.scheduler.queue.length, 0);

    mode = 'free'; await f.monitor.refresh(f.config.providers, signal());
    const next = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() }); next.release();
    mode = 'hang'; observed = gate();
    const abort = new AbortController();
    const cancelled = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: abort.signal, maxWaitMs: 1000 });
    await observed.promise; abort.abort(); await assert.rejects(cancelled, { name: 'AbortError' });
    assert.equal(f.scheduler.snapshot().gpu, 0); assert.equal(f.scheduler.queue.length, 0);

    mode = 'fail'; await f.monitor.refresh(f.config.providers, signal());
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() }), code('LOAD_UNAVAILABLE'));
    assert.equal(f.monitor.observations.get('local')?.activeRequests, undefined);
    assert.ok(probes >= 4);
});

test('polling and admission reconciliation share a four-request limit and one in-flight read per provider', async t => {
    let inFlight = 0, maximum = 0, requests = 0;
    const perProvider = new Map<string, number>(), oldStarted = gate(), releaseOld = gate();
    const url = await http(t, (req, res) => {
        const key = req.url!; requests++; inFlight++; maximum = Math.max(maximum, inFlight);
        perProvider.set(key, (perProvider.get(key) ?? 0) + 1);
        assert.equal(perProvider.get(key), 1, 'A newer read must not race an older response from the same provider.');
        const initial = requests <= 4;
        if (requests === 4) oldStarted.resolve();
        void (initial ? releaseOld.promise : Promise.resolve()).then(() => {
            perProvider.set(key, perProvider.get(key)! - 1); inFlight--;
            res.end(JSON.stringify({ activeRequests: initial ? 1 : 0, capacity: 1 }));
        });
    });
    const providers = Array.from({ length: 9 }, (_, index) => ({ ...target(url + '/load/' + index), id: 'engine-' + index }));
    const monitor = new InferenceLoadMonitor();
    const polling = monitor.refresh(providers, signal()); await oldStarted.promise;
    monitor.afterRelease(providers.map(provider => provider.id));
    const first = monitor.reconcile(providers, signal()), second = monitor.reconcile(providers, signal());
    releaseOld.resolve(); await Promise.all([polling, first, second]);
    assert.ok(maximum <= 4); assert.equal(requests, 13);
    assert.ok(providers.every(provider => !monitor.needsReconciliation(provider.id)));
    assert.ok(monitor.snapshot(providers).every(sample => sample.activeRequests === 0));
});

test('a free approved alternative and routes without configured probes perform no reconciliation GETs', async t => {
    let probes = 0;
    const url = await http(t, (_req, res) => { probes++; res.end('{"activeRequests":0,"capacity":1}'); });
    const f = await routingFixture(t, url); await f.monitor.refresh(f.config.providers, signal());
    const local = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal() }); local.release();
    const cloud = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, alternativeRouteIds: [f.routes['approved-cloud'].id], strategy: 'auto', purpose: 'chat', signal: signal(), maxWaitMs: 0 });
    assert.equal(cloud.route.id, f.routes['approved-cloud'].id); cloud.release(); assert.equal(probes, 1);
    delete f.config.providers[0].loadProbe;
    for (let i = 0; i < 2; i++) {
        const route = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.local.id, purpose: 'chat', signal: signal(), maxWaitMs: 0 }); route.release();
    }
    assert.equal(probes, 1, 'Ordinary inference without configured probes does not make load requests.');
});

test('opt-in external queue waits for the observed engine without reserving half a route, then admits when free',async t=>{
  let active=1,reads=0;
  const url=await http(t,(_req,res)=>{reads++;res.setHeader('content-type','application/json');res.end(JSON.stringify({activeRequests:active,capacity:1}));});
  const f=await routingFixture(t,url);await f.monitor.refresh(f.config.providers,signal());
  let queued!:()=>void;const wait=new Promise<void>(r=>queued=r);const notices:any[]=[];
  const pending=f.router.reserve({user:f.owner,preferredRouteId:f.routes.local.id,purpose:'chat',signal:signal(),maxWaitMs:1000,waitForExternal:true,onQueued:event=>{notices.push(event);queued();}});
  await wait;assert.equal(f.scheduler.snapshot().gpu??0,0);assert.equal(notices[0].positionKnown,false);assert.equal(notices[0].source,'engine');
  active=0;const lease=await pending;assert.equal(lease.route.id,f.routes.local.id);assert.ok(reads>=2);lease.release();
});

test('node quarantine and authenticated probes remain distinct from an ordinary external queue',async t=>{
  const variable='YED1Z_PROBE_TEST_SECRET';process.env[variable]='private-node-probe-token';t.after(()=>{delete process.env[variable];});
  const url=await http(t,(req,res)=>{assert.equal(req.headers.authorization,'Bearer private-node-probe-token');res.end('{"activeRequests":0,"uncertainRequests":1,"capacity":0}');});
  const observation=await sampleProviderLoad(target(url,{secretEnv:variable}),signal());
  assert.equal(observation.uncertainRequests,1);assert.equal(observation.status,'unknown');assert.ok(!JSON.stringify(observation).includes('private-node-probe-token'));
});

test('external queue honors cancellation and deadline without holding hardware reservations',async t=>{
  const url=await http(t,(_req,res)=>res.end('{"activeRequests":1,"capacity":1}'));
  const f=await routingFixture(t,url);await f.monitor.refresh(f.config.providers,signal());
  const controller=new AbortController();let observed!:()=>void;const queued=new Promise<void>(r=>observed=r);
  const waiting=f.router.reserve({user:f.owner,preferredRouteId:f.routes.local.id,purpose:'chat',signal:controller.signal,maxWaitMs:1000,waitForExternal:true,onQueued:()=>observed()});
  await queued;controller.abort();await assert.rejects(waiting,{name:'AbortError'});assert.equal(f.scheduler.snapshot().gpu??0,0);
  await assert.rejects(f.router.reserve({user:f.owner,preferredRouteId:f.routes.local.id,purpose:'chat',signal:signal(),maxWaitMs:30,waitForExternal:true}),{code:'EXTERNAL_BUSY'});assert.equal(f.scheduler.snapshot().gpu??0,0);assert.equal(f.scheduler.queue.length,0);
});

test('node uncertainty never enters automatic external retry or silently releases quarantine',async t=>{
  let requests=0;
  const url=await http(t,(_req,res)=>{requests++;res.end('{"activeRequests":0,"uncertainRequests":1,"capacity":0}');});
  const f=await routingFixture(t,url);await f.monitor.refresh(f.config.providers,signal());const before=requests;
  await assert.rejects(f.router.reserve({user:f.owner,preferredRouteId:f.routes.local.id,purpose:'chat',signal:signal(),maxWaitMs:1000,waitForExternal:true,onQueued:()=>assert.fail('Uncertainty is not an ordinary queue.')}),{code:'NODE_QUARANTINED'});
  assert.equal(requests,before);assert.equal(f.scheduler.snapshot().gpu??0,0);
});

test('chat rechecks stale shared probes without holding a slot or admitting quarantined work',async t=>{
    let probes=0,uncertainRequests=0;
    const url=await http(t,(_,res)=>{
        probes++;
        res.end(JSON.stringify({activeRequests:0,capacity:1,uncertainRequests}));
    });
    const f=await routingFixture(t,url);
    await f.monitor.refresh(f.config.providers,signal());
    const stale=()=>{f.monitor.observations.get('local')!.expiresAt='2000-01-01T00:00:00.000Z';};
    stale();
    const request={user:f.owner,preferredRouteId:f.routes['another-engine'].id,purpose:'chat' as const,
        signal:signal(),waitForExternal:true,refreshUnavailableLoad:true};
    await assert.rejects(f.router.reserve({...request,maxWaitMs:0}),code('LOAD_UNAVAILABLE'));
    assert.equal(probes,1);
    let observed=-1;
    const lease=await f.router.reserve({...request,onQueued:wait=>{
        if(wait.refreshingLoad) observed=f.scheduler.snapshot().gpu ?? 0;
    }});
    assert.equal(probes,2);
    assert.equal(observed,0);
    lease.release();
    uncertainRequests=1;
    await assert.rejects(f.router.reserve(request),code('NODE_QUARANTINED'));
    assert.equal(probes,3);
    assert.equal(f.scheduler.snapshot().gpu ?? 0,0);
});

test('missing telemetry cannot bypass chat deadlines, cancellation or probe failures',async t=>{
    let probes=0;
    const url=await http(t,(_,res)=>{ probes++; res.writeHead(503); res.end(); });
    const f=await routingFixture(t,url);
    const request={user:f.owner,preferredRouteId:f.routes.local.id,purpose:'chat' as const,
        signal:signal(),waitForExternal:true,refreshUnavailableLoad:true};
    await assert.rejects(f.router.reserve({...request,maxWaitMs:180}),code('LOAD_UNAVAILABLE'));
    assert.equal(probes,1);
    const abort=new AbortController();
    await assert.rejects(f.router.reserve({...request,signal:abort.signal,onQueued:()=>abort.abort()}),{name:'AbortError'});
    assert.equal(probes,1);
    assert.equal(f.scheduler.snapshot().gpu ?? 0,0);
});

test('DeepSeek cold reserve is checked on both EVOs without blocking Gufo or an already hot model', async t => {
    const dual = bridgeLoad('dual-strix-v1');
    const url = await http(t, (_req, res) => res.end(JSON.stringify(dual)));
    const ds = { ...target(url, {pressureProfile:'dual-strix-v1'}), id:'strix-nixlab1214' };
    const gufo = {...ds,id:'strix-qwen'};
    const read = () => sampleProviderLoad(ds, signal());
    assert.equal((await read()).status,'unknown');
    const gib = 1024 ** 2;
    const [a,b] = dual.pressure.nodes.map(n => Object.assign(n, {resident:'none',normalReserveKiB:112*gib,gpuActiveKiB:0,reclaimReady:false}));
    assert.equal((await read()).status,'available');
    b.normalReserveKiB--;
    const hold = await read();
    assert.equal(hold.status,'busy');
    assert.equal(hold.switchProtection,'PRESSURE_COLD_NORMAL');
    assert.match(hold.reason,/DeepSeek/);
    assert.equal((await sampleProviderLoad(gufo,signal())).status,'available');
    b.reclaimReady = true;
    Object.assign(dual.pressure,{coldStartDeferred:true});
    assert.equal((await read()).switchProtection,'PRESSURE_COLD_DEFERRED');
    assert.equal((await sampleProviderLoad(gufo,signal())).status,'available');
    Object.assign(dual.pressure,{coldStartDeferred:false});
    assert.equal((await read()).status,'available');
    a.resident='strix-qwen'; a.normalReserveKiB=70*gib; a.gpuActiveKiB=30*gib;
    assert.equal((await read()).status,'busy');
    a.gpuActiveKiB=44*gib;
    assert.equal((await read()).status,'available');
    a.resident=b.resident='strix-nixlab1214';
    a.normalReserveKiB=b.normalReserveKiB=gib;
    assert.equal((await read()).status,'available');
    dual.uncertainRequests=1;
    assert.equal((await read()).status,'unknown');
});

test('cold launch waits out transient paging before dispatch and preserves hard vetoes', async t => {
    const monitor = new InferenceLoadMonitor();
    let reads = 0, reason = 'PRESSURE_PSI';
    const url = await http(t, (req, res) => {
        assert.equal(req.method, 'GET');
        reads++;
        res.end(JSON.stringify(bridgeLoad('dual-strix-v1', reads === 2 ? 'OK' : reason)));
    });
    const dual = target(url, {pressureProfile:'dual-strix-v1'});
    await monitor.afterColdStart(dual, signal());
    assert.equal(reads, 2);
    reason = 'PRESSURE_RAM';
    await assert.rejects(monitor.afterColdStart(dual, signal()), code('EXTERNAL_BUSY'));
    assert.equal(reads, 3);
    await monitor.afterColdStart(target(url), signal());
    assert.equal(reads, 3);
    reason = 'PRESSURE_PSI';
    await assert.rejects(monitor.afterColdStart(dual, AbortSignal.timeout(200)), /abort|timeout/i);
    assert.equal(reads, 4);
});
