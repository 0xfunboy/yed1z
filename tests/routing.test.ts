import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.ts';
import { Catalog } from '../src/catalog.ts';
import { Scheduler, type QueueWait } from '../src/scheduler.ts';
import { RouteRouter } from '../src/routing.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Account, ModelRoute, Provider } from '../src/contracts.ts';
import { id, now } from '../src/util.ts';

const signal = () => AbortSignal.timeout(3000);
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const code = (expected: string) => (error: unknown) => (error as {code?:string}).code === expected;
function scheduler() { return new Scheduler(['a', 'b', 'c'].map(id => ({ id, label: id.toUpperCase(), nodeIds: [id], capacity: 1 }))); }

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-routing-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const owner = store.createUser('Operator', 'admin').user;
    const member = store.createUser('Member', 'member').user;
    const other = store.createUser('Other operator', 'operator').user;
    const config: Config = {
        ...defaultConfig(),
        nodes: ['a', 'b', 'c'].map(id => ({ id, label: id, kind: 'server', capabilities: ['inference'] })),
        resourceGroups: ['a', 'b', 'c'].map(id => ({ id, label: id.toUpperCase(), nodeIds: [id], capacity: 1 })),
        providers: [
            { id: 'dual', label: 'Dual Strix', kind: 'openai-compatible', enabled: true, baseUrl: 'http://127.0.0.1:1/v1', nodeIds: ['a', 'b'], resourceGroupIds: ['a', 'b'], models: [{ model: 'dual-model', label: 'Dual', capabilities: ['chat', 'tools'], contextWindow: 32768 }] },
            { id: 'cuda', label: 'CUDA', kind: 'openai-compatible', enabled: true, baseUrl: 'http://127.0.0.1:2/v1', nodeIds: ['c'], resourceGroupIds: ['c'], models: [{ model: 'cuda-model', label: 'CUDA', capabilities: ['chat', 'tools'], contextWindow: 32768 }] },
            { id: 'cloud', label: 'Approved cloud', kind: 'openai-compatible', enabled: true, baseUrl: 'http://127.0.0.1:3/v1', nodeIds: [], resourceGroupIds: [], maxConcurrent: 1, models: [{ model: 'cloud-model', label: 'Cloud', capabilities: ['chat'], contextWindow: 8192 }] },
            { id: 'native', label: 'Codex profile', kind: 'codex', command: 'codex', enabled: true, nodeIds: [], resourceGroupIds: [], maxConcurrent: 16, models: [{ model: 'native-model', label: 'Codex', capabilities: ['chat', 'tools'], contextWindow: 32768 }] }
        ]
    };
    const scheduling = new Scheduler(config.resourceGroups), catalog = new Catalog(store, config, scheduling);
    catalog.seed(owner);
    for (const account of catalog.accounts(owner)) store.put('account', { ...account, status: 'ready' });
    const routes = Object.fromEntries(catalog.models(owner).map(route => [route.providerId, route])) as Record<'dual'|'cuda'|'cloud'|'native', ModelRoute>;
    const router = new RouteRouter(catalog);
    return { directory, store, config, catalog, scheduler: scheduling, router, owner, member, other, routes };
}

test('scheduler reserves exactly one available alternative atomically across multiple nodes', async () => {
    const s = scheduler(), heldB = await s.acquire(['b'], signal());
    const result = await s.acquireAny([{ id: 'dual', groups: ['a', 'b'] }, { id: 'cuda', groups: ['c'] }], signal(), { maxWaitMs: 0 });
    assert.equal(result.choiceId, 'cuda');
    assert.equal(s.snapshot().a ?? 0, 0);
    assert.equal(s.snapshot().b, 1);
    assert.equal(s.snapshot().c, 1);
    result.release(); result.release(); heldB();
    assert.equal(s.queue.length, 0);
    const dual = await s.acquireAny([{ id: 'dual', groups: ['b', 'a', 'a'] }], signal());
    assert.equal(s.snapshot().a, 1); assert.equal(s.snapshot().b, 1);
    dual.release();
});

test('queue timeout and cancellation release waiting state without claiming half a route', async () => {
    const s = scheduler(), held = await s.acquire(['b'], signal());
    const observed: QueueWait[] = [];
    await assert.rejects(s.acquire(['a', 'b'], signal(), { maxWaitMs: 15, onQueued: event => observed.push(event) }), code('QUEUE_TIMEOUT'));
    assert.equal(s.queue.length, 0); assert.equal(s.snapshot().a ?? 0, 0);
    assert.equal(observed[0].position, 1); assert.deepEqual(observed[0].busyResourceIds, ['b']);
    assert.ok(!('estimatedWaitMs' in observed[0]));
    const abort = new AbortController(), pending = s.acquire(['a', 'b'], abort.signal, { maxWaitMs: 1000 });
    abort.abort(); await assert.rejects(pending, { name: 'AbortError' });
    held(); assert.equal(s.queue.length, 0); assert.equal(s.snapshot().b, 0);
});

test('a saturated user queue rejects excess work but leaves unrelated resources and other users available', async () => {
    const s = scheduler(), held = await s.acquire(['b'],signal());
    const scope = {userId:'one'};
    const queued = Array.from({length:64}, () => s.acquire(['a','b'],signal(),{scope}).then(release=>release()));
    await assert.rejects(s.acquire(['a','b'],signal(),{scope}),code('QUEUE_LIMIT'));
    const independent = await s.acquire(['c'],signal(),{scope,maxWaitMs:0});
    independent();
    queued.push(s.acquire(['b'],signal(),{scope:{userId:'two'}}).then(release=>release()));
    assert.equal(s.queue.length,65);
    held();
    await Promise.all(queued);
    assert.equal(s.queue.length,0);
    assert.deepEqual(s.snapshot(),{a:0,b:0,c:0});
});

test('interactive priority improves latency but the fourth bypass yields to older background work', async () => {
    const s = scheduler(), held = await s.acquire(['a'], signal()), order: string[] = [];
    const background = s.acquire(['a'], signal(), { priority: 'background', maxWaitMs: 1000 }).then(release => { order.push('background'); release(); });
    const foreground = Array.from({ length: 5 }, (_, index) => s.acquire(['a'], signal(), { priority: 'interactive', maxWaitMs: 1000 }).then(release => { order.push('interactive-' + index); release(); }));
    const independent = await s.acquire(['c'], signal(), { priority: 'background', maxWaitMs: 0 });
    independent(); held();
    await Promise.all([background, ...foreground]);
    assert.deepEqual(order, ['interactive-0', 'interactive-1', 'interactive-2', 'background', 'interactive-3', 'interactive-4']);
});

test('a starvation-protected dual-node request retains its priority when only one node is released', async () => {
    const s = scheduler(), heldB = await s.acquire(['b'], signal());
    let dualStarted = false;
    const dual = s.acquire(['a', 'b'], signal(), { priority: 'background', maxWaitMs: 1000 }).then(release => { dualStarted = true; return release; });
    for (let index = 0; index < 3; index++) {
        const release = await s.acquire(['a'], signal(), { priority: 'interactive', maxWaitMs: 0 });
        release();
    }
    await assert.rejects(s.acquire(['a'], signal(), { priority: 'interactive', maxWaitMs: 0 }), code('QUEUE_TIMEOUT'));
    assert.equal(dualStarted, false); assert.equal(s.snapshot().a, 0);
    heldB(); const releaseDual = await dual; assert.equal(dualStarted, true); releaseDual();
});

test('an older waiter on unrelated hardware cannot prevent fairness on another resource', async () => {
    const s = scheduler(), heldA = await s.acquire(['a'], signal()), heldB = await s.acquire(['b'], signal()), order: string[] = [];
    const waitingB = s.acquire(['b'], signal(), { priority: 'background', maxWaitMs: 1000 });
    const waitingA = s.acquire(['a'], signal(), { priority: 'background', maxWaitMs: 1000 }).then(release => { order.push('old-a'); release(); });
    const foreground = Array.from({ length: 6 }, (_, index) => s.acquire(['a'], signal(), { priority: 'interactive', maxWaitMs: 1000 }).then(release => { order.push('chat-' + index); release(); }));
    heldA(); await Promise.all([waitingA, ...foreground]);
    assert.equal(order.indexOf('old-a'), 3);
    heldB(); (await waitingB)();
});

test('automatic routing picks only an explicit compatible free alternative and preserves provider hardware constraints', async t => {
    const f = await fixture(t);
    // A route-level override cannot erase the provider's Dual Strix dependency.
    f.store.put('model', { ...f.routes.dual, nodeIds: [], resourceGroupIds: [] });
    const heldB = await f.scheduler.acquire(['b'], signal());
    const reservation = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, alternativeRouteIds: [f.routes.cuda.id], strategy: 'auto', purpose: 'chat', signal: signal(), maxWaitMs: 0 });
    assert.equal(reservation.route.id, f.routes.cuda.id); assert.equal(reservation.switched, true);
    assert.equal(f.scheduler.snapshot().a ?? 0, 0); assert.equal(f.scheduler.snapshot().c, 1);
    assert.equal(f.router.availability(f.owner).find(item => item.routeId === f.routes.dual.id)?.status, 'busy');
    const heldC = reservation;
    // The free cloud account is not in the approved pool: it must not be used.
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, alternativeRouteIds: [f.routes.cuda.id], strategy: 'auto', purpose: 'chat', signal: signal(), maxWaitMs: 10 }), code('QUEUE_TIMEOUT'));
    heldC.release(); heldB();
    assert.equal(f.scheduler.queue.length, 0);
});

test('pinned routing never switches and has a bounded wait even when an alternative is free', async t => {
    const f = await fixture(t), held = await f.scheduler.acquire(['a'], signal());
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, alternativeRouteIds: [f.routes.cuda.id], strategy: 'pinned', purpose: 'chat', maxWaitMs: 10, signal: signal() }), code('QUEUE_TIMEOUT'));
    assert.equal(f.scheduler.snapshot().c ?? 0, 0); held();
});

test('routing filters context, capabilities, quota and private fallback accounts before reservation', async t => {
    const f = await fixture(t);
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'coder', requiredCapabilities: ['tools'], signal: signal() }), code('CAPABILITY'));
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', minimumContextTokens: 12000, signal: signal() }), code('CONTEXT'));
    f.catalog.quota(f.store.require<Account>('account', f.routes.dual.accountId), { state: 'limited', source: 'provider-headers', observedAt: now(), retryAfterMs: 60000 });
    const alternate = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, alternativeRouteIds: [f.routes.cuda.id], strategy: 'auto', purpose: 'chat', signal: signal(), maxWaitMs: 0 });
    assert.equal(alternate.route.id, f.routes.cuda.id); alternate.release();
    const privateAccount = f.catalog.addAccount(f.other, 'cloud', 'Private other account', undefined, false);
    const privateRoute = f.store.put<ModelRoute>('model', { ...f.routes.cloud, id: id('mdl'), accountId: privateAccount.id });
    assert.ok(!f.router.availability(f.owner).some(row => row.routeId === privateRoute.id));
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: privateRoute.id, purpose: 'chat', signal: signal() }), code('NOT_FOUND'));
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, alternativeRouteIds: [privateRoute.id], strategy: 'auto', purpose: 'chat', signal: signal(), maxWaitMs: 0 }), code('QUOTA'));
});

test('OpenAI model IDs without declared capabilities can attempt chat without claiming tool support', async t => {
    const f = await fixture(t);
    const discovered = f.store.put<ModelRoute>('model', { ...f.routes.cloud, capabilities: [], capabilitySource: 'unknown' });
    assert.equal(f.router.availability(f.owner).find(row => row.routeId === discovered.id)?.status, 'unknown');
    const chat = await f.router.reserve({ user: f.owner, preferredRouteId: discovered.id, purpose: 'chat', signal: signal(), maxWaitMs: 0 });
    assert.deepEqual(chat.route.capabilities, []); chat.release();
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: discovered.id, purpose: 'coder', requiredCapabilities: ['tools'], signal: signal() }), code('CAPABILITY'));
    f.store.put('model', { ...discovered, capabilities: ['embedding'], capabilitySource: 'provider' });
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: discovered.id, purpose: 'chat', signal: signal() }), code('CAPABILITY'));
});

test('the selected account catalogue drives both model cards and actual context admission', async t => {
    const { directory, catalog, owner, routes, store, router } = await fixture(t);
    const route = store.put<ModelRoute>('model', { ...routes.native, enabled: true, discoveryStatus: 'present', contextWindow: undefined });
    const dir = path.join(directory, 'accounts', route.accountId);
    await mkdir(dir, {recursive:true, mode:0o700});
    await writeFile(path.join(dir, 'models_cache.json'), JSON.stringify({ fetched_at:now(),
        models:[{ slug:route.model, context_window:272000, max_context_window:872000 }] }));
    const listed = catalog.models(owner).find(m => m.id === route.id)!;
    assert.equal(listed.contextWindow, 272000);
    assert.equal(listed.contextWindowSource, 'codex-catalog');
    assert.equal(catalog.resolve(owner, route.id).route.contextWindow, listed.contextWindow);
    const reservation = await router.reserve({ user: owner, preferredRouteId: route.id, purpose:'coder',
        minimumContextTokens:200000, nativeAllowed:true, signal:signal() });
    assert.equal(reservation.route.contextWindow, listed.contextWindow);
    reservation.release();
    assert.equal(store.require<ModelRoute>('model',route.id).contextWindow, undefined);
    assert.equal(catalog.withObservedCapabilities({...route, model:'unknown'}).contextWindow, undefined);
    const other = store.put<Account>('account', {...store.require<Account>('account',route.accountId), id:id('acct')});
    assert.equal(catalog.withObservedCapabilities({...route, accountId:other.id}).contextWindow, undefined);
    store.put<ModelRoute>('model',{...route,contextWindow:32768});
    assert.equal(catalog.resolve(owner, route.id).route.contextWindow, 32768);
});

test('all native models of one account serialize and private semaphores stay out of the fleet snapshot', async t => {
    const f = await fixture(t);
    assert.equal(f.routes.native.enabled, false, 'a configured native model is inactive before authenticated discovery');
    const verified = f.store.put<ModelRoute>('model', { ...f.routes.native, enabled: true, discoveryStatus: 'present' });
    const secondRoute = f.store.put<ModelRoute>('model', { ...verified, id: id('mdl'), model: 'second-native-model' });
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: verified.id, purpose: 'coder', nativeAllowed: true, signal: signal() });
    assert.ok(first.connection.env?.CODEX_HOME?.includes(first.account.id));
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: secondRoute.id, purpose: 'coder', nativeAllowed: true, signal: signal(), maxWaitMs: 10 }), code('QUEUE_TIMEOUT'));
    const availability = f.router.availability(f.owner).find(row => row.routeId === secondRoute.id)!;
    assert.equal(availability.status, 'busy');
    assert.deepEqual(availability.resourceGroupIds, []);
    assert.deepEqual(availability.busyResourceIds, []);
    assert.equal(availability.activeCount, 1);
    assert.match(availability.busyResourceLabels.join(' '), /Account/);
    assert.ok(!JSON.stringify(availability).includes('account:'), 'UI receives human account contention, not internal semaphore IDs.');
    assert.ok(!Object.keys(f.scheduler.snapshot()).some(key => key.startsWith('account:')));
    first.release();
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: secondRoute.id, purpose: 'chat', signal: signal() }), code('NATIVE_TARGET'));
});

test('HTTP account concurrency is bounded across model routes even without physical resource groups', async t => {
    const f = await fixture(t), provider = f.store.require<Provider>('provider', 'cloud');
    f.store.put('provider', { ...provider, maxConcurrent: 2 });
    const another = f.store.put<ModelRoute>('model', { ...f.routes.cloud, id: id('mdl'), model: 'another-cloud-model' });
    const first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal() });
    const second = await f.router.reserve({ user: f.owner, preferredRouteId: another.id, purpose: 'chat', signal: signal() });
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal(), maxWaitMs: 10 }), code('QUEUE_TIMEOUT'));
    assert.equal(f.router.availability(f.owner).find(row => row.routeId === another.id)?.activeCount, 2);
    first.release(); second.release();
});

test('unknown access and expired cooldown remain distinguishable from verified readiness', async t => {
    const f = await fixture(t), account = f.store.require<Account>('account', f.routes.cloud.accountId);
    f.store.put('account', { ...account, status: 'unknown' });
    assert.equal(f.router.availability(f.owner).find(row => row.routeId === f.routes.cloud.id)?.status, 'unknown');
    const unknown = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal(), maxWaitMs: 0 }); unknown.release();
    f.store.put('account', { ...account, status: 'cooldown', quota: { observedAt: now(), source: 'rate-limit', cooldownUntil: new Date(Date.now() - 1000).toISOString() } });
    assert.equal(f.router.availability(f.owner).find(row => row.routeId === f.routes.cloud.id)?.status, 'unknown');
    const expired = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal(), maxWaitMs: 0 }); expired.release();
    f.store.put('account', { ...account, status: 'error' });
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal() }), code('CONNECTION'));
});

test('quota is checked again after queue grant before any inference starts', async t => {
    const f = await fixture(t);
    const dual = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, purpose: 'chat', signal: signal() });
    const cloud = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal() });
    const waiting = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.dual.id, alternativeRouteIds: [f.routes.cloud.id], strategy: 'auto', purpose: 'chat', signal: signal(), maxWaitMs: 1000 });
    assert.equal(f.scheduler.queue.length, 1);
    f.catalog.quota(dual.account, { state: 'limited', source: 'provider-headers', observedAt: now(), retryAfterMs: 60000 });
    dual.release(); await tick();
    assert.equal(f.scheduler.snapshot().a, 0); assert.equal(f.scheduler.snapshot().b, 0);
    cloud.release(); const selected = await waiting;
    assert.equal(selected.route.id, f.routes.cloud.id); selected.release();
});

test('resource changes during a queue wait require a new atomic grant before execution', async t => {
    const f = await fixture(t), first = await f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal() });
    const waiting = f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal(), maxWaitMs: 1000 });
    const heldC = await f.scheduler.acquire(['c'], signal());
    f.store.put('provider', { ...f.store.require<Provider>('provider', 'cloud'), nodeIds: ['c'], resourceGroupIds: ['c'] });
    first.release(); await tick();
    assert.equal(f.scheduler.queue.length, 1);
    assert.equal(f.scheduler.used.get('account:' + f.routes.cloud.accountId), 0);
    assert.equal(f.scheduler.snapshot().c, 1);
    heldC(); const second = await waiting;
    assert.equal(f.scheduler.snapshot().c, 1); second.release();
});

test('auto prefers a fresher larger budget among equivalent authorized accounts and pinned retains identity', async t => {
    const f = await fixture(t), selected = f.routes.cloud, base = f.store.require<Account>('account', selected.accountId);
    const second = f.store.put('account', { ...base, id: 'additional-account', label: 'Second' });
    const alternate = f.store.put('model', { ...selected, id: 'additional-route', accountId: second.id });
    for (const [a,n] of [[base,3],[second,90]] as const)
        f.catalog.quota(a, { source: 'provider-headers', state: 'known', observedAt: now(), remainingRequests:n });
    for (const [strategy, expected] of [['auto',alternate.id], ['pinned',selected.id]] as const) {
        const lease = await f.router.reserve({ user:f.owner, preferredRouteId:selected.id, alternativeRouteIds:[alternate.id], purpose:'chat', strategy, signal:signal() });
        assert.equal(lease.chosenRouteId,expected); lease.release();
    }
});

test('every routing strategy respects exhausted balances and the configured account reserve', async t => {
    const f = await fixture(t), route = f.routes.dual;
    const account = f.store.require<Account>('account', route.accountId);
    f.store.put('account', { ...account, quota: { source: 'provider', observedAt: now(), remainingTokens: 0 } });
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: route.id, purpose: 'chat', strategy: 'pinned', signal: signal(), maxWaitMs: 0 }), code('QUOTA'));
    const fallback = await f.router.reserve({ user: f.owner, preferredRouteId: route.id, alternativeRouteIds: [f.routes.cuda.id], purpose: 'chat', strategy: 'auto', signal: signal(), maxWaitMs: 0 });
    assert.equal(fallback.chosenRouteId, f.routes.cuda.id); fallback.release();
    f.store.put('account', { ...account, quota: { source: 'provider', observedAt: now(), windows: [{ label: 'session', usedPercent: 94 }] } });
    f.store.put('model', { ...route, accountRouting: { priority: 50, reservePercent: 10, revision: 1, updatedAt: now() } });
    assert.equal(f.router.availability(f.owner).find(item => item.routeId === route.id)?.status, 'cooldown');
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: route.id, purpose: 'chat', strategy: 'pinned', signal: signal(), maxWaitMs: 0 }), code('QUOTA'));
});

test('cloud reserve stops admission and rechecks before every dispatch while preserving approved local fallback', async t => {
    const f = await fixture(t);
    const native = f.store.put<ModelRoute>('model', { ...f.routes.native, enabled:true, discoveryStatus:'present' });
    const account = f.store.require<Account>('account', native.accountId);
    const request = {user:f.owner,preferredRouteId:native.id,purpose:'chat',nativeAllowed:true,maxWaitMs:0,signal:signal()} as const;
    const reserved = await f.router.reserve({...request,strategy:'pinned'});
    const observation = {source:'official-runtime',observedAt:now(),state:'known',buckets:[{id:'codex',label:'Codex',windows:[
        {name:'primary',usedPercent:40,remainingPercent:60,windowMinutes:300},
        {name:'secondary',usedPercent:95,remainingPercent:5,windowMinutes:10080},
    ]}]} as const;
    f.catalog.quota(account,{...observation,buckets:observation.buckets.map(bucket => ({...bucket,windows:[...bucket.windows]}))});
    const reserve = {status:429,code:'QUOTA_RESERVE',message:/5%.*5%/u};
    await assert.rejects(reserved.invoke(1, () => assert.fail('quota must be checked before dispatch')),reserve);
    reserved.release();
    assert.equal(f.catalog.credits.receipt(reserved.creditAttemptId,f.owner.id)?.phase,'cancelled');
    assert.equal(f.router.availability(f.owner,{purpose:'chat',nativeAllowed:true}).find(row=>row.routeId===native.id)?.status,'cooldown');
    await assert.rejects(f.router.reserve({...request,strategy:'pinned', alternativeRouteIds:[f.routes.cuda.id]}),reserve);
    const authorized = await f.router.reserve({...request,strategy:'auto', alternativeRouteIds:[f.routes.cuda.id]});
    assert.equal(authorized.route.id,f.routes.cuda.id);
    authorized.release();
});

test('a provider reserve detected by the official CLI preflight cancels the credit attempt without issuing a cooldown', async t => {
    const f = await fixture(t);
    const native = f.store.put<ModelRoute>('model', { ...f.routes.native, enabled:true, discoveryStatus:'present' });
    const reserved = await f.router.reserve({user:f.owner,preferredRouteId:native.id,purpose:'chat',nativeAllowed:true,maxWaitMs:0,signal:signal()});
    const error = Object.assign(new Error('Before native dispatch'),{status:429,code:'QUOTA_RESERVE'});
    await assert.rejects(reserved.invoke(1,async()=>{throw error;}),{code:'QUOTA_RESERVE'});
    reserved.release();
    assert.equal(f.catalog.credits.receipt(reserved.creditAttemptId,f.owner.id)?.phase,'cancelled');
    assert.equal(f.store.require<Account>('account',native.accountId).quota?.cooldownUntil,undefined);
});

test('a short subscription observation keeps the independent exhausted weekly window', async t => {
    const f = await fixture(t), route = f.routes.cloud;
    const account = f.store.require<Account>('account', route.accountId);
    const fiveHours = Math.floor(Date.now()/1000)+3600, week = fiveHours+3*86400;
    const window = (name: string, windowMinutes: number, usedPercent: number, resetsAt: number) => ({
        name, windowMinutes, usedPercent, remainingPercent: 100-usedPercent, resetsAt
    });
    f.catalog.quota(account,{state:'limited',source:'official-runtime',observedAt:now(),buckets:[{id:'codex',label:'Codex',
        windows:[window('primary',300,50,fiveHours),window('secondary',10080,100,week)]}]});
    f.catalog.quota(account,{state:'known',source:'official-runtime',observedAt:now(),buckets:[{id:'codex',label:'Codex',
        windows:[window('primary',300,20,fiveHours)]}]});
    const quota=f.store.require<Account>('account',account.id).quota!;
    assert.deepEqual(quota.windows?.map(w=>[w.windowMinutes,w.usedPercent]),[[300,20],[10080,100]]);
    assert.ok(quota.windows?.every(w=>w.observedAt));
    assert.equal(quota.cooldownUntil,new Date(week*1000).toISOString());
    await assert.rejects(f.router.reserve({user:f.owner,preferredRouteId:route.id,purpose:'chat',strategy:'auto',signal:signal(),maxWaitMs:0}),code('QUOTA'));
});

test('explicit Auto never promotes invalid or future quota timestamps over a fresh account', async t => {
    const f = await fixture(t), selected = f.routes.cloud, base = f.store.require<Account>('account', selected.accountId);
    const second = f.store.put<Account>('account', { ...base, id: 'future-account', label: 'Second' });
    const alternate = f.store.put<ModelRoute>('model', { ...selected, id: 'future-route', accountId: second.id });
    f.store.put('account', { ...base, quota: { source: 'provider', observedAt: now(), remainingRequests: 3 } });
    for (const observedAt of ['invalid-time', new Date(Date.now() + 60_000).toISOString()]) {
        f.store.put('account', { ...second, quota: { source: 'provider', observedAt, remainingRequests: 999 } });
        const lease = await f.router.reserve({ user: f.owner, preferredRouteId: selected.id, alternativeRouteIds: [alternate.id], purpose: 'chat', strategy: 'auto', signal: signal(), maxWaitMs: 0 });
        assert.equal(lease.chosenRouteId, selected.id); lease.release();
    }
});

test('a late successful response cannot clear a live provider cooldown', async t => {
    const f = await fixture(t), account = f.store.require<Account>('account', f.routes.cloud.accountId);
    f.catalog.quota(account, { source: 'provider-headers', state: 'limited', observedAt: now(), retryAfterMs: 60_000 });
    const until = f.store.require<Account>('account', account.id).quota!.cooldownUntil;
    f.catalog.quota(account, { source: 'provider-headers', state: 'known', observedAt: now(), remainingRequests: 99 });
    assert.equal(f.store.require<Account>('account', account.id).quota?.cooldownUntil, until);
    await assert.rejects(f.router.reserve({ user: f.owner, preferredRouteId: f.routes.cloud.id, purpose: 'chat', signal: signal(), maxWaitMs: 0 }), code('QUOTA'));
});

test('catalog preserves independent quota reset times and never replaces a newer balance with an old response', async t => {
    const f = await fixture(t), account = f.store.require<Account>('account', f.routes.cloud.accountId);
    const at = Date.now(), stamp = new Date(at).toISOString();
    f.catalog.quota(account, { source: 'provider-headers', state: 'known', observedAt: stamp, remainingRequests: 2, remainingTokens: 900, remainingProjectTokens: 500,
        requestResetAt: new Date(at + 1000).toISOString(), tokenResetAt: new Date(at + 60_000).toISOString(), projectTokenResetAt: new Date(at + 5000).toISOString() });
    f.catalog.quota(account, { source: 'provider-headers', state: 'known', observedAt: new Date(at - 1000).toISOString(), remainingRequests: 99 });
    const quota = f.store.require<Account>('account', account.id).quota!;
    assert.equal(quota.remainingRequests, 2); assert.equal(quota.remainingTokens, 900); assert.equal(quota.remainingProjectTokens, 500);
    assert.equal(quota.tokenResetAt, new Date(at + 60_000).toISOString());
    f.catalog.quota(account, { source: 'provider-headers', state: 'limited', observedAt: stamp, remainingRequests: 0, requestResetAt: new Date(at + 1000).toISOString(), remainingTokens: 0, tokenResetAt: new Date(at + 60_000).toISOString() });
    assert.equal(f.store.require<Account>('account', account.id).quota?.cooldownUntil, new Date(at + 60_000).toISOString());
});

test('least-cost compares fresh declared prices without bypassing occupied resources or pinned selection', async t => {
    const f=await fixture(t);
    const estimate=(inputPerMillion:number,outputPerMillion:number)=>({currency:'EUR',inputPerMillion,outputPerMillion,observedAt:now(),source:'operator' as const});
    f.store.put('model',{...f.routes.dual,routingEstimate:estimate(10,20)});
    f.store.put('model',{...f.routes.cuda,routingEstimate:estimate(0,0)});
    f.store.put('model',{...f.routes.cloud,routingEstimate:estimate(1,2)});
    const request={user:f.owner,preferredRouteId:f.routes.dual.id,alternativeRouteIds:[f.routes.cuda.id,f.routes.cloud.id],strategy:'auto' as const,optimization:'least-cost' as const,inputTokensEstimate:1000,outputTokensEstimate:500,purpose:'chat' as const,signal:signal(),maxWaitMs:0};
    const cheap=await f.router.reserve(request);assert.equal(cheap.route.id,f.routes.cuda.id);assert.equal(cheap.estimate?.cost,0);assert.equal(cheap.estimate?.source,'estimate');cheap.release();
    const held=await f.scheduler.acquire(['c'],signal());
    const free=await f.router.reserve(request);assert.equal(free.route.id,f.routes.cloud.id);assert.equal(free.estimate?.cost,0.002);free.release();held();
    const pinned=await f.router.reserve({...request,strategy:'pinned'});assert.equal(pinned.route.id,f.routes.dual.id);assert.equal(pinned.estimate,undefined);pinned.release();
});

test('unknown, stale and differently denominated prices are never silently treated as free or converted', async t=>{
    const f=await fixture(t);
    f.store.put('model',{...f.routes.dual,routingEstimate:{currency:'EUR',inputPerMillion:10,outputPerMillion:20,observedAt:now(),source:'operator'}});
    f.store.put('model',{...f.routes.cuda,routingEstimate:{currency:'USD',inputPerMillion:0,outputPerMillion:0,observedAt:now(),source:'operator'}});
    f.store.put('model',{...f.routes.cloud,routingEstimate:{currency:'EUR',inputPerMillion:0,outputPerMillion:0,observedAt:'2020-01-01T00:00:00Z',source:'operator'}});
    const lease=await f.router.reserve({user:f.owner,preferredRouteId:f.routes.dual.id,alternativeRouteIds:[f.routes.cuda.id,f.routes.cloud.id],strategy:'auto',optimization:'least-cost',purpose:'chat',signal:signal()});
    assert.equal(lease.route.id,f.routes.dual.id);assert.equal(lease.estimate?.candidatesCompared,1);lease.release();
});

test('fastest policy includes declared cold-load cost and minimum quality preserves explicit task requirements', async t=>{
    const f=await fixture(t);
    const base={currency:'EUR',inputPerMillion:0,outputPerMillion:0,observedAt:now(),source:'operator'};
    f.store.put('model',{...f.routes.dual,routingEstimate:{...base,tokensPerSecond:150,loadMs:30000,qualityTier:3}});
    f.store.put('model',{...f.routes.cuda,routingEstimate:{...base,tokensPerSecond:50,loadMs:0,qualityTier:2}});
    const request={user:f.owner,preferredRouteId:f.routes.dual.id,alternativeRouteIds:[f.routes.cuda.id],strategy:'auto' as const,optimization:'fastest' as const,outputTokensEstimate:300,purpose:'chat' as const,signal:signal()};
    const fast=await f.router.reserve(request);assert.equal(fast.route.id,f.routes.cuda.id);assert.equal(fast.estimate?.serviceMs,6000);fast.release();
    const capable=await f.router.reserve({...request,minimumQualityTier:3});assert.equal(capable.route.id,f.routes.dual.id);capable.release();
    await assert.rejects(f.router.reserve({...request,minimumQualityTier:4}),{code:'QUALITY_TIER'});
});

test('Antigravity readonly remains unavailable and a personal writer requires explicitly interactive admission',async t=>{
    const f=await fixture(t);
    const provider=f.store.require<Provider>('provider',f.routes.native.providerId);f.store.put('provider',{...provider,kind:'antigravity'});
    f.store.put('model',{...f.routes.native,enabled:true,discoveryStatus:'present'});
    await assert.rejects(f.router.reserve({user:f.owner,preferredRouteId:f.routes.native.id,nativeAllowed:true,accessUse:'interactive',purpose:'reviewer',signal:signal()}),{code:'READ_ONLY_UNSUPPORTED'});
    await assert.rejects(f.router.reserve({user:f.owner,preferredRouteId:f.routes.native.id,nativeAllowed:true,purpose:'coder',signal:signal()}),{code:'PROVIDER_ACCESS_POLICY'});
    const coder=await f.router.reserve({user:f.owner,preferredRouteId:f.routes.native.id,nativeAllowed:true,accessUse:'interactive',purpose:'coder',signal:signal()});assert.equal(coder.provider.kind,'antigravity');coder.release();
});

test('chat scopes accounts to its chosen provider while API model pools honor quota across authorized HTTP providers', async t => {
    const f = await fixture(t);
    const base = f.routes.cloud;
    const original = f.store.require<Account>('account', base.accountId);
    const provider = f.store.put<Provider>('provider', {...f.store.require<Provider>('provider', base.providerId), id:'second-cloud'});
    const makeAccount = (key:string, balance:number, priority:number, ownerId = f.owner.id) => {
        const account = f.store.put<Account>('account',{...original,id:key,providerId:provider.id,ownerId,shared:false});
        f.catalog.quota(account,{observedAt:now(),source:'provider-headers',state:'known',remainingRequests:balance});
        return f.store.put<ModelRoute>('model',{...base,id:'route-'+key,providerId:provider.id,accountId:account.id,
            accountRouting:{priority,reservePercent:0,revision:1,updatedAt:now()}});
    };
    f.catalog.quota(original,{observedAt:now(),source:'provider-headers',state:'known',remainingRequests:5});
    const second = makeAccount('second',60,40);
    const third = makeAccount('third',60,70);
    makeAccount('private',9000,100,f.other.id);
    const otherModel = makeAccount('different',999,100);
    f.store.put('model',{...otherModel,model:base.model+'-fast',label:base.label});
    const archived = makeAccount('archived',999,100);
    f.store.put('model',{...archived,archived:true});
    const manual = makeAccount('manual',0,100);
    const manualAccount = f.store.require<Account>('account',manual.accountId);
    f.store.put('account',{...manualAccount,quota:undefined});
    f.store.put('model',{...manual,accountRouting:{...manual.accountRouting!,estimate:{remainingPercent:100,validUntil:new Date(Date.now()+3600000).toISOString()}}});
    const request = {user:f.owner,preferredRouteId:base.id,accountSelection:'same-model' as const,strategy:'auto' as const,purpose:'chat' as const,signal:signal()};
    const anchored = await f.router.reserve(request);
    assert.equal(anchored.chosenRouteId,base.id);
    anchored.release();
    const apiRequest = {...request, familyScope:'api-model' as const};
    const lease = await f.router.reserve(apiRequest);
    assert.equal(lease.chosenRouteId,third.id);
    const simultaneous = await f.router.reserve(apiRequest);
    assert.equal(simultaneous.chosenRouteId,second.id);
    simultaneous.release();
    lease.release();
    const pinned = await f.router.reserve({...request,accountSelection:undefined,strategy:'pinned'});
    assert.equal(pinned.chosenRouteId,base.id);
    pinned.release();
    await assert.rejects(f.router.reserve({...request,alternativeRouteIds:[f.routes.cuda.id]}),code('ROUTING'));
    await assert.rejects(f.router.reserve({...request,preferredRouteId:'route-private'}),code('NOT_FOUND'));
    for (const row of [base,second,third,manual]) {
        f.catalog.quota(f.store.require<Account>('account',row.accountId), {state:'limited',source:'provider-headers',observedAt:now(),retryAfterMs:60_000});
    }
    await assert.rejects(f.router.reserve(request),code('QUOTA'));
});
