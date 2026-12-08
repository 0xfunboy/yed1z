import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { claudeSubscriptionIdentity, completeClaudeSubscription, inspectClaudeSubscription } from '../src/adapters/claude-cli.ts';
import type { AdapterConnection, InferenceRequest } from '../src/adapters/types.ts';

const signedIn = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro', email: 'owner@example.invalid', orgId: 'native-org' };

async function fixture(t: TestContext) {
    const root = await mkdtemp(join(tmpdir(), 'yed1z-test-claude-'));
    t.after(() => rm(root, { force: true, recursive: true }));
    const isolatedProfilePath = join(root, 'profile');
    await mkdir(isolatedProfilePath, { mode: 0o700 });
    const command = join(root, 'claude-fixture.mjs');
    await writeFile(command, `#!/usr/bin/env node
import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
const args = process.argv.slice(2);
const profile = process.env.CLAUDE_CONFIG_DIR;
const status = JSON.parse(readFileSync(join(profile, 'status.json'), 'utf8'));
if (args[0] === 'auth') {
    console.log(JSON.stringify(status));
} else {
    appendFileSync(join(profile, 'calls.jsonl'), JSON.stringify({ args, cwd: process.cwd(), home: process.env.HOME,
        paidAuth: Object.keys(process.env).some(key => key.startsWith('ANTHROPIC_') || key.startsWith('CLAUDE_CODE_USE_')),
        prompt: JSON.parse(readFileSync(0, 'utf8')) }) + '\\n');
    console.log(JSON.stringify({ type: 'result', is_error: false, result: 'native reply', usage: { input_tokens: 9, output_tokens: 2 } }));
}`,
    { mode: 0o700 });
    const statusPath = join(isolatedProfilePath, 'status.json');
    const logPath = join(isolatedProfilePath, 'calls.jsonl');
    await writeFile(statusPath, JSON.stringify(signedIn));
    const connection: AdapterConnection = { id: 'claude', label: 'Claude', kind: 'claude-cli', command, isolatedProfilePath,
        claudeSubscription: { identityHash: claudeSubscriptionIdentity(signedIn)! },
        env: { ANTHROPIC_API_KEY: 'must-not-be-passed', CLAUDE_CODE_USE_BEDROCK: '1' } };
    const output: string[] = [];
    const request: InferenceRequest = { connection, model: { id: 'sonnet', reasoningEffort: 'high' }, signal: new AbortController().signal,
        messages: [{ role: 'assistant', content: 'Qwen marker' }, { role: 'user', content: 'Use the previous marker.' }], onText: text => output.push(text) };
    return { connection, request, statusPath, logPath, output };
}

test('a pinned Claude subscription uses only the native profile and receives the ordered conversation', async t => {
    const f = await fixture(t);
    const catalog = await inspectClaudeSubscription(f.connection, f.request.signal);
    assert.deepEqual(catalog.models.map(model => model.id), ['haiku', 'sonnet', 'opus']);
    assert.equal(catalog.declaredOnly, true);
    assert.equal(catalog.authenticated, true);
    assert.equal(catalog.quota.state, 'unknown');
    assert.equal((await completeClaudeSubscription(f.request)).usage?.outputTokens, 2);
    assert.deepEqual(f.output, ['native reply']);
    const call = JSON.parse(await readFile(f.logPath, 'utf8'));
    assert.deepEqual(call.prompt, f.request.messages);
    assert.equal(call.cwd, call.home);
    assert.notEqual(call.cwd, f.connection.isolatedProfilePath);
    assert.equal(call.paidAuth, false);
    assert.equal(call.args.includes('--bare'), false);
    assert.equal(call.args[call.args.indexOf('--tools') + 1], '');
    assert.equal(call.args[call.args.indexOf('--setting-sources') + 1], '');
    assert.equal(call.args[call.args.indexOf('--effort') + 1], 'high');
});

test('a changed, API or unpinned Claude identity is rejected before receiving conversation history', async t => {
    const f = await fixture(t);
    await assert.rejects(completeClaudeSubscription({ ...f.request, secret: 'must-not-be-passed' }), { status: 409 });
    await assert.rejects(completeClaudeSubscription({ ...f.request, connection: { ...f.connection, claudeSubscription: undefined } }), { status: 409 });
    for (const status of [{ ...signedIn, email: 'different@example.invalid' }, { ...signedIn, authMethod: 'api_key' }, { ...signedIn, loggedIn: false }]) {
        await writeFile(f.statusPath, JSON.stringify(status));
        await assert.rejects(completeClaudeSubscription(f.request), { providerCode: 'CLAUDE_SUBSCRIPTION_IDENTITY', status: 401 });
    }
    await assert.rejects(readFile(f.logPath, 'utf8'), { code: 'ENOENT' });
    assert.deepEqual(f.output, []);
});
