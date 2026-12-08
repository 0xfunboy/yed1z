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

test('Antigravity handles a fragmented verification banner as an account gate while preserving ordinary text', async t => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'yed1z-agy-verification-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const script = `
const input = require('node:readline').createInterface({ input: process.stdin });
const send = value => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\\n');
input.on('line', line => {
    const message = JSON.parse(line);
    const reply = result => send({ id: message.id, result });
    if (message.method === 'initialize') reply({ protocolVersion: 1 });
    if (message.method === 'session/new') reply({ sessionId: 'native' });
    if (message.method !== 'session/prompt') return;
    for (const text of ['\\n⚠\\uFE0F Verifi', 'cation Required', process.argv[1]]) {
        send({method:'session/update',params:{sessionId:'native',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
    }
    reply({ stopReason: 'end_turn' });
});`;
    const events: string[] = [];
    const run = (tail: string) => new AntigravityBackend().run({
        cwd, prompt: 'Explain account verification.', readOnly: false, signal: AbortSignal.timeout(3000), approve: async () => false,
        profile: { id: 'agy', name: 'fixture', kind: 'antigravity', model: 'current', command: process.execPath, args:['-e',script,tail] },
        onEvent: event => { if (event.type === 'text' && event.text) events.push(event.text); }
    });
    await assert.rejects(run('\n'), { code:'ANTIGRAVITY_VERIFICATION_REQUIRED' });
    assert.deepEqual(events, []);
    const result = await run(' can be an example label.');
    assert.match(result.text, /Verification Required can be an example label\./u);
    assert.equal(events.join(''), result.text);
});
