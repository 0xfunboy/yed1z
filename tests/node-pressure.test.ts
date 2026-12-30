import test from 'node:test';
import assert from 'node:assert/strict';
import { NodePressureGuard, strixPeerArguments, hasResident, shouldDrain, type NodePressureSample } from '../src/node-pressure.ts';

const GiB = 1024 * 1024;
const ds = 'strix-nixlab1214';
const gufo = 'strix-qwen';
type Override = Partial<NodePressureSample>;
const idle: Override = {
    resident: 'none', guardActive: true, archiving: false, cooldownSeconds: 0,
    availableKiB: 118 * GiB, freeKiB: 111 * GiB, cmaFreeKiB: 0, swapFreeKiB: 8 * GiB,
    gpuActiveKiB: 18224, normalReserveKiB: 109 * GiB, psiFull10: 0, cpuMilliC: 39000
};
const warm: Override = { resident: ds, gpuActiveKiB: 106 * GiB, availableKiB: 10 * GiB, freeKiB: 4 * GiB, normalReserveKiB: 3 * GiB };
function guard(first: Override = {}, second: Override = {}) {
    return new NodePressureGuard(async node => JSON.stringify({ node, ...idle, ...(node === '01-COMPUTE' ? first : second) }));
}

test('simultaneous load and fresh requests share one pair of probes and make independent decisions', async () => {
    let calls = 0;
    const g = new NodePressureGuard(async node => {
        calls++;
        return JSON.stringify({ node, ...idle, availableKiB: 108 * GiB });
    });
    const [load, cold, other, inference] = await Promise.all([
        g.check(), g.check(true, ds, 'recipe'), g.check(true, gufo, 'recipe'), g.check(true, ds, 'inference')
    ]);
    assert.equal(calls, 2);
    assert.equal(load.ok, true);
    assert.equal(cold.reason, 'PRESSURE_COLD_RAM');
    assert.equal(other.ok, true);
    assert.equal(inference.reason, 'PRESSURE_RESIDENT_MISMATCH');
    assert.equal(hasResident(load), false);
    assert.equal(shouldDrain(cold), false);
    load.nodes.length = 0;
    assert.equal((await g.check(false, ds, 'recipe')).reason, 'PRESSURE_COLD_RAM');
    assert.equal(calls, 2);
    await g.check(true);
    assert.equal(calls, 4);
});

test('a load snapshot expires two seconds after the start of collection, including failures', async t => {
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    let reachable = true;
    const g = new NodePressureGuard(async node => {
        if (!reachable) throw new Error();
        return JSON.stringify({ node, ...idle });
    });
    assert.equal((await g.check()).ok, true);
    reachable = false;
    now += 1999;
    assert.equal((await g.check()).ok, true);
    now += 1;
    assert.equal((await g.check()).ok, false);
    reachable = true;
    assert.equal((await g.check()).ok, false);
    assert.equal((await g.check(true)).ok, true);
});

test('a late callback after an event loop stall revokes the previous load snapshot', async t => {
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    const g = guard(warm, warm);
    assert.equal((await g.check()).ok, true);
    const pending = g.check(true, ds, 'inference');
    now += 1000;
    const state = await pending;
    assert.equal(state.reason, 'PRESSURE_SAMPLE_STALE');
    assert.equal(shouldDrain(state), false);
    const next = g.check();
    now += 1000;
    assert.equal((await next).ok, false);
});

test('missing, malformed or conflicting telemetry cannot authorize a dispatch or leak stderr', async () => {
    for (const bad of [undefined, 'private-error', JSON.stringify({ node: '01-COMPUTE', ...idle }), '{}',
        ...[{ availableKiB: null }, { psiFull10: -1 }, { cooldownSeconds: 900 }, { resident: 'other' },
            { guardActive: 1 }, { normalReserveKiB: 1.5 }, { reclaimReady: 1 }, { freeKiB: -1 }, { cpuMilliC: 0 }]
            .map(overrides => JSON.stringify({ node: '02-COMPUTE', ...idle, ...overrides }))]) {
        const g = new NodePressureGuard(async node => {
            if (node === '01-COMPUTE') return JSON.stringify({ node, ...idle, ...warm, privateKey: 'secret' });
            if (bad === undefined) throw new Error('private-error');
            return bad;
        });
        const r = await g.check(true, ds, 'inference');
        assert.equal(r.reason, 'PRESSURE_SAMPLE_02');
        assert.equal(r.ok, false);
        assert.equal(shouldDrain(r), false);
        assert.equal(hasResident(r), false);
        assert.doesNotMatch(JSON.stringify(r), /private|secret/);
    }
    const first = await guard({ node: '02-COMPUTE' }).check();
    assert.equal(first.reason, 'PRESSURE_SAMPLE_01');
});

test('mixed, incomplete or transitioning profiles are blocked without automatic release', async () => {
    for (const g of [guard(warm), guard({}, warm), guard({ resident: gufo }, warm),
        guard({ resident: 'transition' }), guard({ resident: 'conflict' }), guard({}, { resident: gufo })]) {
        const result = await g.check(true);
        assert.equal(result.reason, 'PRESSURE_RESIDENT_CONFLICT');
        assert.equal(hasResident(result), false);
        assert.equal(shouldDrain(result), false);
    }
    const active = guard(warm, warm);
    assert.equal(hasResident(await active.check()), true);
    assert.equal((await active.check(true, ds, 'inference')).ok, true);
    assert.equal((await active.check(true, gufo, 'inference')).reason, 'PRESSURE_RESIDENT_MISMATCH');
    assert.equal((await active.check(true, gufo, 'recipe')).ok, true);
});

test('guard, cooldown or concurrent archive on either node veto even a pressured resident', async () => {
    for (const [condition, reason] of [[{ guardActive: false }, 'GUARD'], [{ cooldownSeconds: 200 }, 'COOLDOWN'], [{ archiving: true }, 'ARCHIVE']] as const) {
        for (const g of [guard({ ...warm, ...condition }, { ...warm, psiFull10: 4 }),
            guard({ ...warm, psiFull10: 4 }, { ...warm, ...condition })]) {
            const result = await g.check(true);
            assert.equal(result.reason, 'PRESSURE_' + reason);
            assert.equal(shouldDrain(result), false);
        }
    }
});

test('cold starts honor guard-preflight on each required rank including the idle peer of an outgoing Gufo', async () => {
    const boundary = { availableKiB: 115 * GiB, cmaFreeKiB: 13 * GiB, swapFreeKiB: 4 * GiB, gpuActiveKiB: 2 * GiB, psiFull10: 0.99 };
    const qwen: Override = { ...warm, resident: gufo };
    assert.equal((await guard(boundary, boundary).check(true, ds, 'recipe')).ok, true);
    assert.equal((await guard(qwen, boundary).check(true, ds, 'recipe')).ok, true);
    assert.equal((await guard(qwen, boundary).check(true, gufo, 'inference')).ok, true);
    for (const [change, why] of [[{ availableKiB: 115 * GiB - 1 }, 'RAM'], [{ cmaFreeKiB: 13 * GiB + 1 }, 'RAM'],
        [{ swapFreeKiB: 4 * GiB - 1 }, 'SWAP'], [{ gpuActiveKiB: 2 * GiB + 1 }, 'GPU'], [{ psiFull10: 1 }, 'PSI']] as const) {
        const side = { ...boundary, ...change };
        for (const g of [guard(side), guard({}, side), guard(qwen, side)]) {
            const assessment = await g.check(true, ds, 'recipe');
            assert.equal(assessment.reason, 'PRESSURE_COLD_' + why);
            assert.equal(shouldDrain(assessment), false);
        }
    }
    assert.equal((await guard({ availableKiB: 100 * GiB, cmaFreeKiB: 12 * GiB }, { availableKiB: 55 * GiB }).check(true, gufo, 'recipe')).ok, true);
    assert.equal((await guard({ availableKiB: 100 * GiB - 1 }).check(true, gufo, 'recipe')).ok, false);
    assert.equal((await guard({ availableKiB: 100 * GiB, cmaFreeKiB: 12 * GiB + 1 }).check(true, gufo, 'recipe')).ok, false);
});

test('a cold DeepSeek rank without the reclaim socket requires 112 GiB of Normal reserve', async () => {
    const low = { reclaimReady: false, normalReserveKiB: 112 * GiB - 1 };
    const available = { ...low, reclaimReady: true };
    const boundary = { ...low, normalReserveKiB: 112 * GiB };
    for (const g of [guard(low, available), guard(available, low), guard({ ...warm, resident: gufo }, low)]) {
        assert.equal((await g.check(true, ds, 'recipe')).reason, 'PRESSURE_COLD_NORMAL');
        assert.equal((await g.check(true, gufo, 'recipe')).ok, true);
    }
    assert.equal((await guard(boundary, available).check(true, ds, 'recipe')).ok, true);
    assert.equal((await guard({ ...warm, ...low }, { ...warm, ...low }).check(true, ds, 'inference')).ok, true);
});

test('a shutdown proof needs a new, timely sample with a stopped service and no listener on both ranks', async t => {
    const clear = { ...idle, unitsStopped: true, listenersClear: true, cooldownSeconds: 600, psiFull10: 6 };
    const signal = new AbortController().signal;
    for (const incomplete of [{ unitsStopped: false }, { unitsStopped: undefined }, { listenersClear: false },
        { listenersClear: 'true' }, { guardActive: false }, { archiving: true }, { resident: 'transition' },
        { gpuActiveKiB: 2 * GiB + 1 }]) {
        for (const rank of ['01-COMPUTE', '02-COMPUTE']) {
            const g = new NodePressureGuard(async node => JSON.stringify({ node, ...clear, ...(node === rank && incomplete) }));
            assert.equal(await g.confirmStopped(signal), false);
        }
    }
    let now = 0, proofs = 0;
    t.mock.method(performance, 'now', () => now);
    const ongoing = Promise.withResolvers<void>();
    const g = new NodePressureGuard(async (node, proof) => {
        if (proof) proofs++;
        else await ongoing.promise;
        return JSON.stringify({ node, ...clear });
    });
    const load = g.check();
    assert.equal(await g.confirmStopped(signal), true);
    assert.equal(proofs, 2);
    ongoing.resolve();
    await load;
    const late = g.confirmStopped(signal);
    now += 1000;
    assert.equal(await late, false);
    assert.equal(proofs, 4);
});

test('the 13:40 signature is refused on either rank before further work is dispatched', async () => {
    const incident = { ...warm, availableKiB: Math.round(11.93 * GiB), gpuActiveKiB: 111702032,
        swapFreeKiB: Math.round(1.87 * GiB), psiFull10: 3.36 };
    for (const g of [guard(warm, incident), guard(incident, warm)]) {
        const r = await g.check(true, ds, 'inference');
        assert.equal(r.reason, 'PRESSURE_PSI');
        assert.equal(shouldDrain(r), true);
    }
    const legacy = await guard({ ...incident, cmaFreeKiB: 13799424, freeKiB: 14000000 }, warm).check();
    assert.equal(legacy.ok, false);
    assert.equal(shouldDrain(legacy), true);
});

test('only pressure on a coherently active model can trigger a drain', async () => {
    for (const [change, reason] of [[{ psiFull10: 1 }, 'PSI'], [{ swapFreeKiB: GiB }, 'SWAP'],
        [{ normalReserveKiB: 0 }, 'NORMAL'], [{ availableKiB: 8 * GiB - 1 }, 'RAM'],
        [{ psiFull10: 0.5, swapFreeKiB: 3.25 * GiB - 1 }, 'PSI'],
        [{ gpuActiveKiB: 110 * GiB }, 'GPU'], [{ cpuMilliC: 95000 }, 'THERMAL']] as const) {
        const result = await guard(warm, { ...warm, ...change }).check(true);
        assert.equal(result.reason, 'PRESSURE_' + reason);
        assert.equal(shouldDrain(result), true);
    }
    const qwen: Override = { ...warm, resident: gufo };
    assert.equal(shouldDrain(await guard(qwen, { psiFull10: 6 }).check()), false);
    assert.equal(shouldDrain(await guard({ ...qwen, psiFull10: 6 }).check()), true);
    assert.equal(shouldDrain(await guard({ psiFull10: 6 }).check()), false);
    const cache = await guard({ ...warm, freeKiB: 512, normalReserveKiB: 200 * 1024 }, warm).check();
    assert.equal(cache.ok, true);
    assert.equal(shouldDrain(cache), false);
});

test('the bridge requires a private peer alias and keeps the probe command and SSH restrictions fixed', () => {
    const args = strixPeerArguments('test-worker_1');
    assert.equal(args.at(-2), 'test-worker_1');
    assert.equal(args.at(-1), '/usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /usr/bin/node --input-type=module -');
    for (const option of ['BatchMode=yes', 'StrictHostKeyChecking=yes', 'ClearAllForwardings=yes', 'ForwardAgent=no'])
        assert.ok(args.includes(option));
    for (const value of [undefined, '', '-o', 'who@peer', 'a:22', 'a.b', 'a b', 'a\n', 'a'.repeat(64)])
        assert.throws(() => strixPeerArguments(value), /peer alias/);
});
