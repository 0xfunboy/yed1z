import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AntigravityBackend } from '../src/adapters/vendor/backends/antigravity.ts';
import { runNativeAgent } from '../src/adapters/native.ts';

test('Antigravity read-only rejects a writer fixture before process creation, including direct backend callers', async t => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'yed1z-agy-readonly-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const marker = path.join(cwd, 'unauthorized-write');
    const args = ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'written without request_permission')`];
    let approvals = 0;
    const common = { cwd, prompt: 'Inspect only', readOnly: true, signal: AbortSignal.timeout(3000), approve: async () => { approvals++; return false; }, onEvent: () => {} };
    await assert.rejects(new AntigravityBackend().run({ ...common, profile: { id: 'agy', label: 'fixture', backend: 'antigravity', model: 'current', command: process.execPath, args } } as any), { code: 'READ_ONLY_UNSUPPORTED' });
    await assert.rejects(runNativeAgent({ ...common, connection: { id: 'agy', label: 'fixture', kind: 'antigravity', command: process.execPath, args }, model: { id: 'current' } }), { code: 'READ_ONLY_UNSUPPORTED' });
    await assert.rejects(access(marker));
    assert.equal(approvals, 0);
});
