/** Local fixture benchmark. No provider, GPU, credentials or deployment is contacted. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, Project } from '../src/contracts.ts';
import { Scheduler } from '../src/scheduler.ts';
import { now } from '../src/util.ts';

const args = process.argv.slice(2);
const outputFlag = args.indexOf('--output');
if (args.some((arg, i) => !(arg === '--output' || i === outputFlag + 1 && outputFlag >= 0))) throw new Error('Usage: node scripts/benchmark-control-room.ts [--output report.json]');
if (outputFlag >= 0 && !args[outputFlag + 1]) throw new Error('Missing output file.');
function distribution(values: number[]) {
    const sorted = [...values].sort((a, b) => a - b), quantile = (p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
    return { n: sorted.length, minMs: sorted[0], p50Ms: quantile(0.5), p95Ms: quantile(0.95), maxMs: sorted.at(-1) };
}
const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-fixture-benchmark-'));
let app: Application | undefined;
try {
    let modelCalls = 0;
    app = new Application({ directory, config: { ...defaultConfig(), port: 0, nodes: [], links: [], resourceGroups: [], providers: [], targets: [], defaultEmbeddingProviderId: undefined }, complete: async () => { modelCalls++; throw new Error('Fixture greeting must not call inference.'); } });
    const { user, token } = app.store.createUser('Fixture operator', 'operator');
    const project = app.store.put<Project>('project', { id: 'benchmark-project', ownerId: user.id, memberIds: [], name: 'Fixture', description: '', routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() });
    const conversation = app.store.put<Conversation>('conversation', { id: 'benchmark-conversation', projectId: project.id, ownerId: user.id, title: 'Fixture greeting', messages: [], createdAt: now(), updatedAt: now() });
    const port = await app.listen(), latencies: number[] = [];
    for (let i = 0; i < 65; i++) {
        const begin = performance.now();
        const response = await fetch(`http://127.0.0.1:${port}/api/conversations/${conversation.id}/messages`, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'come stai?', mode: 'auto' }) });
        const run = await response.json() as { intent?: string; status?: string; budget?: { callsUsed: number } };
        if (response.status !== 202 || run.intent !== 'service' || run.status !== 'succeeded' || run.budget?.callsUsed !== 0) throw new Error('Service fixture failed.');
        if (i >= 5) latencies.push(performance.now() - begin);
    }
    const scheduler = new Scheduler([
        { id: 'strix-a', label: 'Fixture Strix A', nodeIds: ['fixture-a'], capacity: 1 },
        { id: 'strix-b', label: 'Fixture Strix B', nodeIds: ['fixture-b'], capacity: 1 },
        { id: 'cuda', label: 'Fixture CUDA', nodeIds: ['fixture-c'], capacity: 1 },
    ]);
    const waits = { dualStrix: [] as number[], cuda: [] as number[] };
    const active = { dualStrix: 0, cuda: 0 }, peaks = { dualStrix: 0, cuda: 0 };
    const fixtureHoldMs = 2;
    await Promise.all(Array.from({ length: 60 }, async (_, index) => {
        const kind = index % 2 ? 'cuda' : 'dualStrix';
        const start = performance.now();
        const release = await scheduler.acquire(kind === 'cuda' ? ['cuda'] : ['strix-a', 'strix-b'], AbortSignal.timeout(10000));
        waits[kind].push(performance.now() - start);
        active[kind]++; peaks[kind] = Math.max(peaks[kind], active[kind]);
        try { await new Promise(resolve => setTimeout(resolve, fixtureHoldMs)); }
        finally { active[kind]--; release(); }
    }));
    if (modelCalls !== 0 || peaks.dualStrix !== 1 || peaks.cuda !== 1 || Object.values(scheduler.snapshot()).some(value => value !== 0)) throw new Error('Fixture invariant failed.');
    const report = { schema: 1, measuredAt: now(), runtime: process.version, environment: 'Local controlled fixture; no external models or production nodes',
        service: { kind: 'HTTP loopback end-to-end, deterministic greeting, SQLite persistence, sequential requests', warmupRequests: 5, modelCalls, latency: distribution(latencies) },
        queue: { kind: 'In-memory scheduler fixture, 60 simultaneous submissions to two independent resource groups', requestedHoldMs: fixtureHoldMs, peakActive: peaks, dualStrixWait: distribution(waits.dualStrix), cudaWait: distribution(waits.cuda) },
        limitations: ['No GPU throughput or provider latency measured.', 'No public-network latency or production SLO claimed.', 'Timers and shared host load affect fixture wait durations.', 'No fabricated prefill, TTFT, token usage or model loading measurements.'] };
    const output = JSON.stringify(report, null, 2) + '\n';
    if (outputFlag >= 0) await writeFile(path.resolve(args[outputFlag + 1]), output, { mode: 0o600 });
    process.stdout.write(output);
} finally {
    if (app) await app.close();
    await rm(directory, { recursive: true, force: true });
}
