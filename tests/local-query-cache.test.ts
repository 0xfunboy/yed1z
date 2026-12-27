import assert from 'node:assert/strict';
import test from 'node:test';
import type { EmbedRequest, EmbeddingResult } from '../src/adapters/types.ts';
import { LocalQueryCache } from '../src/local-query-cache.ts';

function fixture() {
    const cache = new LocalQueryCache();
    const controller = new AbortController();
    const req: EmbedRequest = {
        connection: { id: 'local-encoder', accountId: 'account-a', label: 'test', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:18462/v1' },
        texts: ['release procedure'], model: 'paraphrase-multilingual-MiniLM-L12-v2', signal: controller.signal, maxEmbeddingChars: 120,
    };
    let calls = 0, checks = 0;
    const invoke: NonNullable<EmbedRequest['invokeBatch']> = async (_, send) => { checks++; return send(); };
    const send = async (): Promise<EmbeddingResult> => {
        calls++;
        return { model: req.model, vectors: [Array.from({ length: 384 }, (_, i) => (i + 1) / 384)], dimensions: 384, inputTokens: 9 };
    };
    const run = (user = 'user-a', project = 'project-a', route = 'route-a') => cache.wrap(req, invoke, user, route, project)(9, send);
    return { cache, controller, req, invoke, send, run, calls: () => calls, checks: () => checks };
}

test('authorized hits preserve exact results without sharing mutable vectors, usage or project scope', async () => {
    const f = fixture();
    const first = await f.run();
    const expected = first.vectors[0].slice();
    first.vectors[0][0] = 999;
    const next = await f.run();
    assert.deepEqual(next.vectors[0], expected);
    assert.equal(next.inputTokens, 0);
    next.vectors[0][0] = -999;
    assert.deepEqual((await f.run()).vectors[0], expected);
    assert.equal(f.calls(), 1);
    assert.equal(f.checks(), 3);
    await f.run('user-b');
    await f.run(undefined, 'project-b');
    await f.run(undefined, undefined, 'route-b');
    f.req.connection.accountId = 'account-b';
    await f.run();
    f.req.texts = ['Release procedure'];
    await f.run();
    assert.equal(f.calls(), 6);
    f.cache.clear();
    await f.run();
    assert.equal(f.calls(), 7);
});

test('dispatch approval and cancellation are checked on hits, failed dispatches never populate the cache', async () => {
    const f = fixture();
    const policy = async () => { throw Error('access denied'); };
    const rejected = async (_: number, send: typeof f.send) => { await send(); throw Error('settlement rejected'); };
    await assert.rejects(f.cache.wrap(f.req, rejected, 'user-a', 'route-a', 'project-a')(9, f.send), /settlement rejected/);
    await f.run();
    assert.equal(f.calls(), 2);
    await assert.rejects(f.cache.wrap(f.req, policy, 'user-a', 'route-a', 'project-a')(9, f.send), /access denied/);
    f.controller.abort();
    await assert.rejects(f.run(), { name: 'AbortError' });
    assert.equal(f.calls(), 2);
});

test('reindexing, non-local routes, split inputs and multi-query batches bypass reuse', () => {
    const f = fixture();
    assert.equal(f.cache.wrap(f.req, f.invoke, 'user', 'route'), f.invoke);
    const changes: Partial<EmbedRequest>[] = [
        { texts: ['first', 'second'] }, { texts: ['x'.repeat(121)] }, { maxEmbeddingChars: 4 },
        { model: 'another-model' }, { connection: { ...f.req.connection, id: 'other' } },
        { connection: { ...f.req.connection, baseUrl: 'https://example.invalid/v1' } },
        { connection: { ...f.req.connection, admissionOrigin: 'https://example.invalid' } },
    ];
    for (const change of changes) assert.equal(f.cache.wrap({ ...f.req, ...change }, f.invoke, 'user', 'route', 'project'), f.invoke);
});

test('an absolute expiry applies even on repeated hits and the cache evicts old keys', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = fixture();
    await f.run();
    t.mock.timers.tick(29_000);
    await f.run();
    assert.equal(f.calls(), 1);
    t.mock.timers.tick(1001);
    await f.run();
    assert.equal(f.calls(), 2);
    for (let i = 0; i < 96; i++) await f.run(undefined, 'other-' + i);
    await f.run();
    assert.equal(f.calls(), 99);
    f.cache.clear();
});
