import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { claudeSubscriptionIdentity, completeClaudeSubscription, inspectClaudeSubscription } from '../src/adapters/claude-cli.ts';
import type { AdapterConnection, InferenceRequest } from '../src/adapters/types.ts';

const signedIn = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro', email: 'owner@example.invalid', orgId: 'native-org' };
const reply = { type: 'result', is_error: false, result: 'native reply', usage: { input_tokens: 9, output_tokens: 2 } };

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
    const prompt = JSON.parse(readFileSync(0, 'utf8'));
    if (prompt.type === 'control_request') {
        if (!args.includes('--input-format') || prompt.request.subtype !== 'initialize') process.exit(2);
        console.log(JSON.stringify({ type: 'control_response', response: {
            request_id: prompt.request_id, subtype: 'success',
            response: { models: JSON.parse(readFileSync(join(profile, 'catalog.json'), 'utf8')) }
        } }));
    } else {
        appendFileSync(join(profile, 'calls.jsonl'), JSON.stringify({ args, cwd: process.cwd(), home: process.env.HOME,
            paidAuth: Object.keys(process.env).some(key => key.startsWith('ANTHROPIC_') || key.startsWith('CLAUDE_CODE_USE_')),
            prompt }) + '\\n');
        for (const event of JSON.parse(readFileSync(join(profile, 'turn.json'), 'utf8'))) console.log(JSON.stringify(event));
    }
}`,
    { mode: 0o700 });
    const statusPath = join(isolatedProfilePath, 'status.json');
    const turnPath = join(isolatedProfilePath, 'turn.json');
    const catalogPath = join(isolatedProfilePath, 'catalog.json');
    const logPath = join(isolatedProfilePath, 'calls.jsonl');
    await writeFile(statusPath, JSON.stringify(signedIn));
    await writeFile(turnPath, JSON.stringify([reply]));
    await writeFile(catalogPath, JSON.stringify([
        { value: 'default', description: 'Opus 5.5 · Recommended' },
        { value: 'haiku', displayName: 'Haiku', description: 'Haiku 5.5 · Fast', supportedEffortLevels: ['low','medium','high','xhigh','max'] },
        { value: 'sonnet', displayName: 'Sonnet', description: 'Sonnet 5.5 · Routine', supportedEffortLevels: ['low','medium','high','xhigh','max'] },
        { value: 'opus', displayName: 'Opus', description: 'Opus 5.5 · Complex', supportedEffortLevels: ['low','medium','high','xhigh','max'] },
        { value: 'claude-fable-5-2[1m]', displayName: 'Fable', description: 'Fable 5.2 · Extended', supportedEffortLevels: ['low','medium','max','unsupported'] },
    ]));
    const connection: AdapterConnection = { id: 'claude', label: 'Claude', kind: 'claude-cli', command, isolatedProfilePath,
        claudeSubscription: { identityHash: claudeSubscriptionIdentity(signedIn)! },
        env: { ANTHROPIC_API_KEY: 'must-not-be-passed', CLAUDE_CODE_USE_BEDROCK: '1' } };
    const output: string[] = [];
    const request: InferenceRequest = { connection, model: { id: 'sonnet', reasoningEffort: 'high' }, signal: new AbortController().signal,
        messages: [{ role: 'assistant', content: 'Qwen marker' }, { role: 'user', content: 'Use the previous marker.' }], onText: text => output.push(text) };
    return { connection, request, statusPath, turnPath, catalogPath, logPath, output };
}

test('a pinned Claude subscription uses only the native profile and receives the ordered conversation', async t => {
    const f = await fixture(t);
    const catalog = await inspectClaudeSubscription(f.connection, f.request.signal);
    assert.deepEqual(catalog.models.map(model => model.id), ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2[1m]']);
    assert.deepEqual(catalog.models.map(model => model.label), ['Claude Haiku 5.5', 'Claude Sonnet 5.5', 'Claude Opus 5.5', 'Claude Fable 5.2 · 1M']);
    assert.deepEqual(catalog.models.at(-1)?.supportedReasoningEfforts, ['low','medium','max']);
    assert.equal(catalog.catalogComplete, true);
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
    assert.equal(call.args[call.args.indexOf('--output-format') + 1], 'stream-json');
    assert.equal(call.args[call.args.indexOf('--model') + 1], 'claude-sonnet-5-5');
    assert.equal(call.args.includes('--verbose'), true);
    assert.equal(call.args[call.args.indexOf('--tools') + 1], '');
    assert.equal(call.args[call.args.indexOf('--setting-sources') + 1], '');
    assert.equal(call.args[call.args.indexOf('--effort') + 1], 'high');
});

test('a pinned Claude subscription receives image bytes through the isolated stream-json user turn', async t => {
    const f = await fixture(t);
    const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
    const marker = 'Questa è l’immagine allegata.';
    f.request.messages.push({ role: 'user', content: marker, contentParts: [
        { type: 'text', text: marker }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + data } },
    ] });
    const result = await completeClaudeSubscription(f.request);
    assert.equal(result.text, 'native reply');
    const { args, prompt, paidAuth } = JSON.parse(await readFile(f.logPath, 'utf8'));
    assert.equal(args[args.indexOf('--input-format') + 1], 'stream-json');
    assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json');
    assert.equal(args[args.indexOf('--tools') + 1], '');
    assert.equal(paidAuth, false);
    assert.deepEqual(prompt, { type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
        { type: 'text', text: JSON.stringify(f.request.messages.map(({ role, content }) => ({ role, content }))) },
    ] } });
});

test('Claude refresh can introduce a versioned route and dispatch it with a supported low effort', async t => {
    const f = await fixture(t);
    await writeFile(f.catalogPath, JSON.stringify([
        { value: 'haiku', displayName: 'Haiku', description: 'Haiku 5.6 · Fast', supportedEffortLevels: ['low', 'high'] }
    ]));
    const [model] = (await inspectClaudeSubscription(f.connection, f.request.signal)).models;
    assert.equal(model.id, 'claude-haiku-5-6');
    assert.equal(model.label, 'Claude Haiku 5.6');
    await completeClaudeSubscription({ ...f.request, model: { id: model.id, reasoningEffort: 'low' } });
    const { args } = JSON.parse(await readFile(f.logPath, 'utf8'));
    assert.equal(args[args.indexOf('--model') + 1], model.id);
    assert.equal(args[args.indexOf('--effort') + 1], 'low');
    await writeFile(f.catalogPath, JSON.stringify([{ value: 'haiku', description: 'No version provided' }]));
    const incomplete = await inspectClaudeSubscription(f.connection, f.request.signal);
    assert.equal(incomplete.catalogComplete, false);
    assert.equal(incomplete.declaredOnly, true);
});

test('Claude expiry is read passively from the native login without generating a response', async t => {
    const f = await fixture(t);
    const expiry = new Date(Date.now() + 10 * 86_400_000).toISOString();
    await writeFile(f.statusPath, JSON.stringify({ ...signedIn, loginExpiresAt: expiry }));
    assert.equal((await inspectClaudeSubscription(f.connection, f.request.signal)).sessionExpiresAt, expiry);
    await writeFile(f.statusPath, JSON.stringify({ ...signedIn, loginExpiresAt: 'unavailable' }));
    assert.equal((await inspectClaudeSubscription(f.connection, f.request.signal)).sessionExpiresAt, undefined);
    await assert.rejects(readFile(f.logPath, 'utf8'), { code: 'ENOENT' });
});

test('Claude returns only observed 5-hour and weekly windows and only the final message', async t => {
    const f = await fixture(t);
    const resetsAt = Math.floor(Date.now() / 1000) + 3600;
    await writeFile(f.turnPath, JSON.stringify([
        { type: 'system', subtype: 'init' },
        { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'native internal information' }] } },
        { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.125, resetsAt } },
        { type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.875 } },
        { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'overage', utilization: 0 } },
        reply,
    ]));
    const result = await completeClaudeSubscription(f.request);
    assert.equal(result.quota.state, 'known');
    assert.equal(result.quota.source, 'official-runtime');
    assert.deepEqual(result.quota.buckets?.[0].windows, [
        { name: '5 h', windowMinutes: 300, usedPercent: 12.5, remainingPercent: 87.5, resetsAt },
        { name: '7 d', windowMinutes: 10_080, usedPercent: 87.5, remainingPercent: 12.5, resetsAt: undefined },
    ]);
    assert.deepEqual(f.output, ['native reply']);
});

test('Claude reports quota rejections without guessing usage and requests sign-in after an official authentication error', async t => {
    const f = await fixture(t);
    const writeTurn = (...events: unknown[]) => writeFile(f.turnPath, JSON.stringify(events));
    await writeTurn(
        { type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'five_hour' } },
        { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day', utilization: 125 } },
        reply,
    );
    assert.equal((await completeClaudeSubscription(f.request)).quota.state, 'unknown');
    const resetsAt = Math.floor(Date.now() / 1000) + 3600;
    await writeTurn({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt } });
    await assert.rejects(completeClaudeSubscription(f.request), (error: unknown) => {
        const { status, quota } = error as { status: number; quota: import('../src/adapters/types.ts').QuotaObservation };
        assert.equal(status, 429);
        assert.equal(quota.state, 'limited');
        assert.equal(quota.source, 'official-runtime');
        assert.equal(quota.buckets, undefined);
        assert.equal(quota.retryAfterMs, resetsAt * 1000 - Date.parse(quota.observedAt));
        return true;
    });
    await writeTurn({ type: 'assistant', error: 'authentication_failed' }, { type: 'result', is_error: true });
    await assert.rejects(completeClaudeSubscription(f.request), { status: 401 });
    assert.deepEqual(f.output, ['native reply']);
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
