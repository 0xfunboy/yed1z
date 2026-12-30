import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { teamModelProfiles } from '../src/shared/team-models.ts';
import { Connections } from '../src/connections.ts';
import { Catalog } from '../src/catalog.ts';
import { Store } from '../src/store.ts';
import { Scheduler } from '../src/scheduler.ts';
import { RouteRouter } from '../src/routing.ts';
import { defaultConfig, loadConfig, routeResources, type Config, type SeedProvider } from '../src/config.ts';
import { loginNative, runNativeAgent } from '../src/adapters/native.ts';
import { complete, discoverModels } from '../src/adapters/inference.ts';
import { personalConversationModel, personalProjectModels } from '../src/model-accounts.ts';
import { SessionState } from '../src/session-state.ts';
import type { Account, Conversation, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';
import type { ConnectionInput } from '../src/connection-types.ts';
import { AppError, now } from '../src/util.ts';

const cliFixture = fileURLToPath(new URL('./connections-cli-fixture.ts', import.meta.url));
const codexFixture = fileURLToPath(new URL('./adapters-cli-fixture.ts', import.meta.url));
const signal = () => AbortSignal.timeout(5000);
async function endpoint(t: test.TestContext, handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  return `http://127.0.0.1:${(server.address() as {port:number}).port}/v1`;
}
async function fixture(t: test.TestContext, providers: Config['providers'] = []) {
  const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-connect-'));
  const store = new Store(directory), config = { ...defaultConfig(), providers };
  const owner = store.createUser('Connection owner', 'admin').user;
  const member = store.createUser('Member', 'member').user;
  const other = store.createUser('Other operator', 'operator').user;
  const viewer = store.createUser('Viewer', 'viewer').user;
  const catalog = new Catalog(store, config, new Scheduler(config.resourceGroups));
  catalog.seed(owner);
  const connections = new Connections(catalog);
  t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
  return { directory, store, config, owner, member, other, viewer, catalog, connections };
}
const isError = (code: string) => (error: unknown) => error instanceof AppError && error.code === code;
const models = { data: [{ id: 'fixture-chat', capabilities: ['chat', 'tools'], context_window: 32768 }, { id: 'fixture-embedding', capabilities: ['embedding'] }] };

test('a configured personal CLI provider can be removed, keeps conversation provenance and stays archived when seeded again', async t => {
  const f = await fixture(t, [{
    id: 'codex-personal', kind: 'codex', label: 'Codex', nodeIds: [], resourceGroupIds: [], enabled: true, sharedAccount: false,
    models: [{ model: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', capabilities: ['chat'] }],
  }]);
  const provider = f.store.require<Provider>('provider', 'codex-personal');
  const account = f.store.all<Account>('account').find(item => item.providerId === provider.id)!;
  const route = f.store.all<ModelRoute>('model').find(item => item.accountId === account.id)!;
  const project = f.store.put<Project>('project', { id: 'project', ownerId: f.owner.id, memberIds: [],
    name: 'Project', routes: { primary: route.id }, verifyRecipeIds: [], createdAt: now(), updatedAt: now() });
  const conversation = f.store.put<Conversation>('conversation', { id: 'chat', projectId: project.id, ownerId: f.owner.id,
    title: 'CLI history', routeId: route.id, accountSelection: 'pinned',
    messages: [{ id: 'original', role: 'assistant', routeId: route.id, text: 'Previous reply', createdAt: now() }],
    createdAt: now(), updatedAt: now() });
  assert.deepEqual(f.connections.removableProviderIds(f.owner, [provider]), [provider.id]);
  assert.throws(() => f.connections.removeProvider(f.other, provider.id), isError('NOT_FOUND'));
  f.connections.removeProvider(f.owner, provider.id);
  f.catalog.seed(f.owner);
  const archived = f.store.require<Provider>('provider', provider.id);
  assert.ok(archived.archivedAt);
  assert.equal(archived.enabled, false);
  assert.equal(f.store.require<Account>('account', account.id).removedAt, archived.archivedAt);
  assert.equal(f.store.require<ModelRoute>('model', route.id).archived, true);
  assert.deepEqual(f.connections.removableProviderIds(f.owner, [archived]), []);
  assert.deepEqual(f.catalog.models(f.owner), []);
  assert.throws(() => f.catalog.resolve(f.owner, route.id), isError('NOT_FOUND'));
  assert.deepEqual(personalProjectModels(f.catalog, f.owner, project).routes, {});
  assert.equal(personalConversationModel(f.catalog, conversation, []).routeId, undefined);
  assert.deepEqual(f.store.require<Conversation>('conversation', conversation.id), conversation);
  assert.deepEqual(f.connections.removeProvider(f.owner, provider.id).map(user => user.id), [f.owner.id]);
});

test('provider removal refuses foreign accounts, active admission and the configured public Strix alias', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models)));
  const f = await fixture(t, [{ id: 'strix-qwen', kind: 'openai-compatible', tag: 'cluster', label: 'Strix', baseUrl: url,
    enabled: true, nodeIds: ['strix01', 'strix02'], resourceGroupIds: ['strix01-memory', 'strix02-memory'],
    models: [{ model: 'gufo', label: 'Gufo', capabilities: ['chat'], aliases: ['qwen38-uncensored-gufo'] }] }]);
  const personal = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url + '/personal', secret: 'test-secret', shared: true }, signal());
  const otherAccount = f.store.put<Account>('account', { ...personal.account, id: 'foreign-account', ownerId: f.other.id });
  assert.throws(() => f.connections.removeProvider(f.owner, personal.provider.id), isError('PROVIDER_SHARED_ACCOUNTS'));
  f.connections.removeAccount(f.other, otherAccount.id);
  const route = personal.models.find(item => item.capabilities.includes('chat'))!;
  const lease = await new RouteRouter(f.catalog).reserve({ user: f.owner, preferredRouteId: route.id, strategy: 'pinned',
    purpose: 'chat', signal: signal(), maxWaitMs: 0 });
  try {
    assert.throws(() => f.connections.removeProvider(f.owner, personal.provider.id), isError('PROVIDER_BUSY'));
    assert.equal(f.store.secret(personal.account.id), 'test-secret');
  } finally { lease.release(); }
  const lifecycle = { id: 'lifecycle-fixture', ownerId: f.owner.id, providerId: personal.provider.id,
    resources: [], state: 'uncertain', instanceId: 'old-instance', createdAt: now(), updatedAt: now() };
  f.store.put('lifecycle-operation', lifecycle);
  assert.throws(() => f.connections.removeProvider(f.owner, personal.provider.id), isError('PROVIDER_BUSY'));
  f.store.put('lifecycle-operation', { ...lifecycle, state: 'not_applied' });
  assert.throws(() => f.connections.removeProvider(f.owner, 'strix-qwen'), isError('CONFIGURED_PROVIDER'));
  const notified = f.connections.removeProvider(f.owner, personal.provider.id);
  assert.ok(notified.some(user => user.id === f.other.id));
  assert.equal(f.store.secret(personal.account.id), undefined);
  assert.equal(f.store.require<Provider>('provider', 'strix-qwen').enabled, true);
  assert.equal(f.store.require('lifecycle-operation', lifecycle.id).id, lifecycle.id);
});

test('CLI and local policy retires legacy sources without rewriting conversations or changing local aliases', async t => {
  const provider = (id: string, tag: SeedProvider['tag']): SeedProvider => ({ id, label: id, tag, baseUrl: 'http://127.0.0.1:1/v1',
    kind: 'openai-compatible', nodeIds: [], resourceGroupIds: [], enabled: true, models: [{ model: id, label: id, capabilities: ['chat'] }] });
  const f = await fixture(t, [provider('legacy-router', 'gemrouter'), provider('local-qwen', 'cluster')]);
  const retired = f.catalog.models(f.owner).find(route => route.providerId === 'legacy-router')!;
  const local = f.catalog.models(f.owner).find(route => route.providerId === 'local-qwen')!;
  const project = { id: 'project', ownerId: f.owner.id, memberIds: [], name: 'Project', routes: { primary: retired.id, coder: local.id },
    verifyRecipeIds: [], createdAt: now(), updatedAt: now() } satisfies Project;
  const chat = { id: 'conversation', projectId: project.id, ownerId: f.owner.id, routeId: retired.id, accountSelection: 'pinned', title: 'Legacy',
    messages: [{ id: 'message', role: 'assistant', routeId: retired.id, text: 'Previous reply', createdAt: now() }], createdAt: now(), updatedAt: now() } satisfies Conversation;
  f.store.put('project',project);
  f.store.put('conversation',chat);
  const session = new SessionState(f.store, f.catalog);
  session.saveDraft(f.owner, project.id, chat.id, {text:'Draft text',routeId:retired.id,routing:{strategy:'pinned',fallbackRouteIds:[]},expectedRevision:0});
  f.config.cliAndLocalOnly = true;
  const visible = f.catalog.models(f.owner);
  assert.deepEqual(visible.map(route => route.id), [local.id]);
  assert.throws(() => f.catalog.resolve(f.owner, retired.id), isError('NOT_FOUND'));
  await assert.rejects(f.catalog.discover(f.owner, retired.accountId, signal()), isError('INFERENCE_SOURCE'));
  await assert.rejects(f.connections.connect(f.owner, { preset: 'gemrouter' }, signal()), isError('INFERENCE_SOURCE'));
  await assert.rejects(f.connections.connect(f.owner, { preset: 'custom', baseUrl: 'https://external.example.com/v1' }, signal()), isError('INFERENCE_SOURCE'));
  assert.deepEqual(f.connections.options(f.owner).presets.map(preset => preset.id).sort(), ['antigravity','claude-cli','codex','custom','lmstudio','ollama']);
  assert.deepEqual(personalProjectModels(f.catalog, f.owner, project).routes, { coder: local.id });
  const continued = personalConversationModel(f.catalog, chat, visible);
  assert.equal(continued.routeId, undefined);
  assert.equal(continued.intentRouting, true);
  assert.equal(continued.messages[0].routeId, retired.id);
  assert.equal(chat.routeId, retired.id);
  const draft = session.draft(f.owner, project.id, chat.id);
  assert.equal(draft.text, 'Draft text');
  assert.equal(draft.routeId, '');
  assert.equal(draft.routing?.intentRouting, true);
});

test('included usage shares configured engines with the team and confines Codex to personal chat', async t => {
  const provider = (id: string, kind: SeedProvider['kind']): SeedProvider => ({
    id, kind, label: id, tag: kind === 'openai-compatible' ? 'local' : undefined,
    baseUrl: kind === 'openai-compatible' ? 'http://127.0.0.1:1/v1' : undefined,
    nodeIds: [], resourceGroupIds: [], enabled: true, sharedAccount: false,
    models: [{ model: id, label: id, capabilities: ['chat'] }],
  });
  const f = await fixture(t, [provider('local-qwen', 'openai-compatible'), provider('codex', 'codex'), provider('antigravity', 'antigravity')]);
  const [localAccount] = f.catalog.accounts(f.owner).filter(account => account.providerId === 'local-qwen');
  const personal = f.catalog.accounts(f.owner).find(account => account.providerId === 'codex')!;
  f.store.put<Account>('account', { ...personal, status: 'ready', grantedUserIds: [f.other.id] });
  const installed = f.store.all<ModelRoute>('model');
  const local = installed.find(model => model.providerId === 'local-qwen')!;
  const codex = installed.find(model => model.providerId === 'codex')!;
  f.store.put('model', { ...codex, enabled: true, discoveryStatus: 'present' });
  const paid = f.store.put<Provider>('provider', { ...provider('old-console', 'claude-cli'), ownerId: f.owner.id, createdAt: now() });
  const consoleAccount = f.catalog.addAccount(f.owner, paid.id, 'Console', 'sk-ant-api-fixture-key');
  f.config.includedUsageOnly = true;
  f.config.inferenceTeamUserIds = [f.owner.id, f.member.id, f.other.id];

  const router = new RouteRouter(f.catalog);
  for (const user of [f.owner, f.member, f.other]) {
    assert.equal(f.catalog.accounts(user).find(account => account.id === localAccount.id)?.shared, true);
    const lease = await router.reserve({ user, preferredRouteId: local.id, strategy: 'pinned', purpose: 'chat', maxWaitMs: 0, signal: signal() });
    assert.equal(lease.route.id, local.id);
    lease.release();
  }
  assert.equal(f.catalog.models(f.viewer).length, 0);
  assert.equal(f.catalog.canUseAccount(f.other, personal), false);
  assert.equal(f.catalog.canUseAccount(f.owner, consoleAccount), false);
  const nativeChat = { user: f.owner, preferredRouteId: codex.id, strategy: 'pinned', purpose: 'chat', accessUse: 'interactive',
    isolatedChat: true, nativeAllowed: false, signal: signal() } as const;
  assert.equal(f.catalog.retiredRoute(codex.id), false);
  await assert.rejects(router.reserve(nativeChat), isError('INCLUDED_USAGE_ONLY'));
  f.config.codexNoReloadProfiles = { [personal.id]: 'a'.repeat(64) };
  assert.equal(f.catalog.accounts(f.owner).find(account => account.id === personal.id)?.accessPolicy?.permissions.interactive, true);
  const codexLease = await router.reserve(nativeChat);
  assert.equal(codexLease.connection.codexNoReloadIdentity, 'a'.repeat(64));
  codexLease.release();
  delete f.config.codexNoReloadProfiles;
  f.config.codexExtraCreditsProfiles = { [personal.id]: 'b'.repeat(64) };
  const extraCreditsAccount = f.catalog.accounts(f.owner).find(account => account.id === personal.id)!;
  assert.equal(extraCreditsAccount.codexExtraCreditsEnabled, true);
  assert.equal(extraCreditsAccount.accessPolicy?.permissions.rotate, false);
  assert(!JSON.stringify(extraCreditsAccount).includes('b'.repeat(64)));
  const extraCreditsLease = await router.reserve(nativeChat);
  assert.equal(extraCreditsLease.connection.codexExtraCreditsIdentity, 'b'.repeat(64));
  assert.equal(extraCreditsLease.connection.codexNoReloadIdentity, undefined);
  extraCreditsLease.release();
  const planWindow = { name: 'weekly', usedPercent: 100, remainingPercent: 0, windowMinutes: 10080, resetsAt: Math.floor(Date.now() / 1000) + 3600 };
  const planObservation = { source: 'official-runtime', observedAt: now(), state: 'limited', codexIncludedPlanWindows: true,
    buckets: [{ id: 'codex', label: 'Codex', windows: [planWindow] }] } as const;
  f.catalog.quota(personal, { ...planObservation, buckets: [{ ...planObservation.buckets[0], windows: [planWindow] }] });
  await assert.rejects(router.reserve(nativeChat), {status:429, code:'QUOTA_RESERVE'});
  const liveCodex = f.store.require<ModelRoute>('model', codex.id);
  f.store.put<ModelRoute>('model', {...liveCodex, accountRouting: {priority:50,reservePercent:0,revision:1,updatedAt:now()}});
  const exhausted = await router.reserve(nativeChat);
  assert.equal(exhausted.account.quota?.windows?.[0].usedPercent, 100);
  assert.equal(exhausted.account.quota?.cooldownUntil, undefined);
  await assert.rejects(exhausted.invoke(1, async () => { throw Object.assign(new Error('Official turn hit a hard provider limit.'), { status: 429 }); }), { status: 429 });
  exhausted.release();
  f.catalog.quota(personal, { ...planObservation, buckets: [{ ...planObservation.buckets[0], windows: [planWindow] }] });
  const providerCooldown = Date.parse(f.catalog.effectiveQuota(f.store.require<Account>('account', personal.id))?.cooldownUntil ?? '');
  assert(providerCooldown > Date.now());
  assert(providerCooldown < planWindow.resetsAt * 1000);
  await assert.rejects(router.reserve(nativeChat), isError('QUOTA'));
  await assert.rejects(router.reserve({ ...nativeChat, strategy: 'auto', accountSelection: 'same-model' }), isError('PROVIDER_ACCESS_POLICY'));
  await assert.rejects(router.reserve({ ...nativeChat, user: f.other }), isError('NOT_FOUND'));
  await assert.rejects(router.reserve({ ...nativeChat, purpose:'coder', accessUse:'orchestration', nativeAllowed:true }), isError('PROVIDER_ACCESS_POLICY'));
  await assert.rejects(f.catalog.discover(f.owner, consoleAccount.id, signal()), isError('INFERENCE_SOURCE'));
  for (const preset of ['claude-cli', 'anthropic', 'openai', 'gemini', 'gemrouter', 'custom'] as const) {
    await assert.rejects(f.connections.connect(f.owner, { preset, baseUrl: 'http://127.0.0.1:8080/v1' }, signal()), isError('INCLUDED_USAGE_ONLY'));
  }
  assert.deepEqual(f.connections.options(f.owner).presets.map(preset => preset.id).sort(), ['antigravity', 'codex']);
  assert.equal(f.catalog.subscriptionDispatchDenial({kind:'antigravity'}, {nativeProfile:'isolated',hasSecret:false}), undefined);
  assert.ok(f.catalog.subscriptionDispatchDenial({kind:'antigravity'}, {nativeProfile:'service',hasSecret:false}));
  assert.equal(f.store.get<Account>('account', consoleAccount.id)?.hasSecret, true);
});

test('Claude Code declares three aliases, rejects subscription tokens and keeps the official CLI turn text-only', async t => {
  const f = await fixture(t);
  f.config.cliAndLocalOnly = true;
  const binary = path.join(f.directory, 'claude-fixture');
  const key = 'sk-ant-api-fixture-console-key';
  await writeFile(binary, `#!${process.execPath}
const args = process.argv.slice(2);
if (process.env.ANTHROPIC_API_KEY !== ${JSON.stringify(key)} || process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.HOME !== process.cwd()) process.exit(2);
if (args[0] === 'auth') console.log(JSON.stringify({ loggedIn: true, authMethod: 'api_key' }));
else {
  if (!args.includes('--bare') || !args.includes('--no-session-persistence') || !args.includes('--strict-mcp-config') || args[args.indexOf('--tools') + 1] !== '' || args[args.indexOf('--model') + 1] !== 'sonnet') process.exit(3);
  let prompt = '';
  process.stdin.on('data', chunk => { prompt += chunk });
  process.stdin.on('end', () => {
    if (!prompt.includes('[USER]\\nFixture request')) process.exit(4);
    console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Fixture reply', usage: { input_tokens: 11, output_tokens: 2 } }));
  });
}
`, {mode:0o700});
  const provider = f.store.put<Provider>('provider', { id: 'claude', ownerId: f.owner.id, kind: 'claude-cli', command: binary,
    label: 'Claude Code CLI', createdAt: now(), nodeIds: [], resourceGroupIds: [], enabled: true });
  await assert.rejects(f.connections.connect(f.owner, { providerId: provider.id, preset: 'claude-cli', secret: 'sk-ant-oat-fixture' }, signal()), isError('CLAUDE_AUTH'));
  assert.equal(f.store.all('account').length, 0);
  const result = await f.connections.connect(f.owner, { providerId: provider.id, preset: 'claude-cli', secret: key, shared: true }, signal());
  assert.equal(result.status, 'unverified');
  assert.equal(result.account.shared, false);
  assert.deepEqual(result.models.map(model => model.model).sort(), ['haiku', 'opus', 'sonnet']);
  assert.ok(result.models.every(model => model.discoveryStatus === 'unverified' && model.enabled));
  assert(!JSON.stringify(result).includes(key));
  assert.deepEqual(f.catalog.models(f.other), []);
  const route = result.models.find(model => model.model === 'sonnet')!;
  const { connection, secret } = f.catalog.resolve(f.owner, route.id);
  const router = new RouteRouter(f.catalog);
  assert.equal(router.availability(f.owner, { purpose:'coder', accessUse:'orchestration' }).find(item => item.routeId === route.id)?.status, 'unavailable');
  const request = { connection, secret, model: { id: 'sonnet' }, messages: [{ role: 'user' as const, content: 'Fixture request' }], signal: signal(), onText: () => {} };
  assert.equal((await complete(request)).text, 'Fixture reply');
  await assert.rejects(complete({ ...request, model: {id:'arbitrary'} }), /La connessione Claude Code/);
});

test('one connect discovers all HTTP models; concurrent and repeated enrollment reuses provider/account without exposing secrets', async t => {
  let calls = 0;
  const url = await endpoint(t, (req, res) => { calls++; assert.equal(req.url, '/v1/models'); assert.equal(req.headers.authorization, 'Bearer PRIVATE_HTTP_KEY'); setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(models)); }, 30); });
  const f = await fixture(t);
  const input: ConnectionInput = { preset: 'custom', label: '', accountLabel: '', baseUrl: url + '/chat/completions', secret: 'PRIVATE_HTTP_KEY', requestId: 'double-click', modelIds: [] };
  const [first, simultaneous] = await Promise.all([f.connections.connect(f.owner, input, signal()), f.connections.connect(f.owner, input, signal())]);
  assert.equal(first.status, 'ready'); assert.equal(first.models.length, 2); assert.equal(calls, 1);
  assert.equal(simultaneous.account.id, first.account.id); assert.equal(first.provider.baseUrl, url);
  const repeated = await f.connections.connect(f.owner, { ...input, providerId: first.provider.id, accountId: first.account.id }, signal());
  assert.equal(repeated.account.id, first.account.id); assert.deepEqual(repeated.reused, { provider: true, account: true });
  assert.equal(f.store.all('provider').length, 1); assert.equal(f.store.all('account').length, 1); assert.equal(f.store.all('model').length, 2);
  assert.equal(f.store.secret(first.account.id), 'PRIVATE_HTTP_KEY');
  assert(!JSON.stringify({ first, repeated, receipts: f.store.all('connection-enrollment') }).includes('PRIVATE_HTTP_KEY'));
  assert(!(await readFile(path.join(f.directory, 'control.sqlite'))).includes(Buffer.from('PRIVATE_HTTP_KEY')));
});

test('a rejected API key remains recoverable on the same account; another owner cannot reuse the enrollment', async t => {
  const url = await endpoint(t, (req, res) => { res.writeHead(req.headers.authorization === 'Bearer valid-new-key' ? 200 : 401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(models)); });
  const f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, secret: 'wrong-key', requestId: 'correct-me' }, signal());
  assert.equal(first.status, 'unavailable'); assert.equal(first.account.status, 'error'); assert.match(first.message, /rifiutato/);
  await assert.rejects(f.connections.connect(f.other, { providerId: first.provider.id, accountId: first.account.id }, signal()), isError('NOT_FOUND'));
  const fixed = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, secret: 'valid-new-key', accountId: first.account.id, requestId: 'correct-me' }, signal());
  assert.equal(fixed.status, 'ready'); assert.equal(fixed.account.id, first.account.id); assert.equal(f.store.all('account').length, 1);
});

test('manual model IDs work with an unsupported model catalog and remain explicitly unverified', async t => {
  const url = await endpoint(t, (_req, res) => { res.writeHead(404); res.end(); });
  const f = await fixture(t);
  const result = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, modelIds: ['operator-declared-model'] }, signal());
  assert.equal(result.status, 'unverified'); assert.equal(result.account.status, 'unknown');
  assert.equal(result.models[0].model, 'operator-declared-model'); assert.deepEqual(result.models[0].capabilities, ['chat']);
  assert.equal(result.models[0].capabilitySource, 'operator');
  assert.match(result.warnings[0], /HTTP 404/);
});

test('manual IDs do not disguise rejected credentials or provider rate limits', async t => {
  let rateLimited = false;
  const url = await endpoint(t, (_req, res) => { res.writeHead(rateLimited ? 429 : 403, { 'Retry-After': '45', 'Content-Type':'application/json' }); res.end(JSON.stringify({error:{code:rateLimited?'rate_limit_exceeded':'invalid_credentials'}})); });
  const f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, modelIds: ['guessed'] }, signal());
  assert.equal(first.status, 'unavailable'); assert.equal(first.models.length, 0);
  rateLimited = true;
  const second = await f.connections.connect(f.owner, { providerId: first.provider.id, accountId: first.account.id, modelIds: ['guessed'] }, signal());
  assert.equal(second.status, 'unavailable'); assert.equal(second.models.length, 0); assert.equal(second.account.status, 'error');
  assert.equal(second.account.accessIssue?.kind,'authentication','A later quota response cannot clear an unresolved authentication failure');
  assert.ok(second.account.quota?.cooldownUntil); assert.ok(Date.parse(second.account.quota.cooldownUntil) > Date.now());
});

test('explicit manual re-enrollment clears stale missing discovery without undoing archive decisions', async t => {
  const url = await endpoint(t, (_req, res) => { res.writeHead(404); res.end(); });
  const f = await fixture(t);
  const initial = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, modelIds: ['retry-model', 'archived-model'] }, signal());
  const retry = initial.models.find(model => model.model === 'retry-model')!;
  const archived = initial.models.find(model => model.model === 'archived-model')!;
  f.store.put<ModelRoute>('model', { ...retry, enabled: false, discoveryStatus: 'missing' });
  f.store.put<ModelRoute>('model', { ...archived, enabled: false, archived: true, discoveryStatus: 'missing' });
  const updated = await f.connections.connect(f.owner, { accountId: initial.account.id, modelIds: ['retry-model', 'archived-model'] }, signal());
  assert.equal(updated.status, 'unverified');
  assert.equal(updated.models.find(model => model.id === retry.id)?.discoveryStatus, 'unverified');
  assert.equal(updated.models.find(model => model.id === archived.id)?.archived, true);
  assert.equal(updated.models.find(model => model.id === archived.id)?.enabled, false);
  const reservation = await new RouteRouter(f.catalog).reserve({ user: f.owner, preferredRouteId: retry.id, strategy: 'pinned', purpose: 'chat', signal: signal() });
  assert.equal(reservation.route.id, retry.id);
  reservation.release();
});

test('configured endpoints are reused with their resource groups and member credentials stay private', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models)));
  const f = await fixture(t, [{ id: 'configured', kind: 'openai-compatible', label: 'Existing cluster', baseUrl: url, enabled: true, nodeIds: ['strix01', 'strix02'], resourceGroupIds: ['strix01-memory', 'strix02-memory'] }]);
  const owned = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url }, signal());
  assert.equal(owned.provider.id, 'configured'); assert.equal(f.store.all('provider').length, 1);
  assert.deepEqual(owned.models[0].nodeIds, ['strix01', 'strix02']);
  const member = await f.connections.connect(f.member, { providerId: 'configured', accountLabel: 'My own key', secret: 'member-private-key' }, signal());
  assert.equal(member.status, 'ready'); assert.equal(member.account.shared, false); assert.equal(member.account.ownerId, f.member.id);
  assert.deepEqual(f.connections.options(f.member).presets, []);
  assert(!JSON.stringify(f.connections.options(f.owner)).includes('member-private-key'));
  await assert.rejects(f.connections.connect(f.viewer, { providerId: 'configured' }, signal()), isError('FORBIDDEN'));
});

test('an idle owned UI connection updates inherited hardware on every account, preserves omitted fields and supports explicit clearing', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models))), f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, shared: true, requestId: 'hardware-retry' }, signal());
  const member = await f.connections.connect(f.member, { providerId: first.provider.id, accountLabel: 'Member' }, signal());
  const customized = member.models.find(model => model.capabilities.includes('embedding'))!;
  f.store.put('model', { ...customized, resourceGroupIds: ['strix02-memory'], maxOutputTokens: 1234 });
  const updated = await f.connections.connect(f.owner, { providerId: first.provider.id, accountId: first.account.id, requestId: 'hardware-retry', nodeIds: ['accelerator'], resourceGroupIds: ['cuda3090-memory'] }, signal());
  assert.deepEqual(updated.provider.nodeIds, ['accelerator']); assert.deepEqual(updated.provider.resourceGroupIds, ['cuda3090-memory']);
  assert.equal(updated.account.id, first.account.id); assert.equal(f.store.all('provider').length, 1); assert.equal(f.store.all('account').length, 2);
  for (const route of f.store.all<ModelRoute>('model').filter(model => model.providerId === first.provider.id)) {
    assert.deepEqual(route.nodeIds, ['accelerator']);
    assert.deepEqual(route.resourceGroupIds, route.id === customized.id ? ['strix02-memory'] : ['cuda3090-memory']);
  }
  assert.equal(f.store.require<ModelRoute>('model', customized.id).maxOutputTokens, 1234);
  const nodesOnly = await f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['strix01'] }, signal());
  assert.deepEqual(nodesOnly.provider.nodeIds, ['strix01']); assert.deepEqual(nodesOnly.provider.resourceGroupIds, ['cuda3090-memory']);
  const omitted = await f.connections.connect(f.owner, { accountId: first.account.id }, signal());
  assert.deepEqual(omitted.provider.nodeIds, ['strix01']); assert.deepEqual(omitted.provider.resourceGroupIds, ['cuda3090-memory']);
  const cleared = await f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: [], resourceGroupIds: [] }, signal());
  assert.deepEqual(cleared.provider.nodeIds, []); assert.deepEqual(cleared.provider.resourceGroupIds, []);
  assert.deepEqual(cleared.models.map(model => model.nodeIds), [[], []]);
});

test('file-configured hardware rejects explicit differences before changing accounts or credentials, while an unchanged topology is accepted', async t => {
  let calls = 0;
  const url = await endpoint(t, (_req, res) => { calls++; res.end(JSON.stringify(models)); });
  const f = await fixture(t, [{ id: 'configured', kind: 'openai-compatible', label: 'Configured engine', baseUrl: url, enabled: true, nodeIds: ['strix01', 'strix02'], resourceGroupIds: ['strix01-memory', 'strix02-memory'] }]);
  const existing = f.catalog.accounts(f.owner)[0];
  f.store.setSecret(existing.id, 'original-key');
  for (const changed of [{ nodeIds: [] }, { resourceGroupIds: ['cuda3090-memory'] }]) {
    await assert.rejects(f.connections.connect(f.owner, { providerId: 'configured', accountId: existing.id, secret: 'replacement-key', accountLabel: 'Should not change', ...changed }, signal()), error => isError('CONFIGURED_PROVIDER')(error) && /file di configurazione/.test((error as Error).message));
  }
  assert.equal(calls, 0); assert.equal(f.store.secret(existing.id), 'original-key');
  assert.equal(f.store.require<Account>('account', existing.id).label, 'Principale');
  const unchanged = await f.connections.connect(f.owner, { providerId: 'configured', nodeIds: ['strix02', 'strix01'], resourceGroupIds: ['strix02-memory', 'strix01-memory'] }, signal());
  assert.equal(unchanged.status, 'ready'); assert.deepEqual(unchanged.provider.nodeIds, ['strix01', 'strix02']);
});

test('hardware changes require the trusted provider owner and reject unknown resource references without creating partial accounts', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models))), f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, shared: true }, signal());
  for (const user of [f.member, f.other, { ...f.owner, role: 'member' as const }]) {
    await assert.rejects(f.connections.connect(user, { providerId: first.provider.id, nodeIds: ['accelerator'] }, signal()), isError('FORBIDDEN'));
  }
  for (const invalid of [{ nodeIds: ['unknown-node'] }, { resourceGroupIds: ['unknown-group'] }]) {
    await assert.rejects(f.connections.connect(f.owner, { accountId: first.account.id, ...invalid }, signal()), isError('RESOURCE'));
  }
  assert.equal(f.store.all('account').length, 1); assert.deepEqual(f.store.require<Provider>('provider', first.provider.id).nodeIds, []);
});

test('a facade-style lease on any account blocks provider rebinding even below concurrency capacity and without a persisted run', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models))), f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, shared: true }, signal());
  const member = await f.connections.connect(f.member, { providerId: first.provider.id, accountLabel: 'Member' }, signal());
  const router = new RouteRouter(f.catalog), route = member.models.find(model => model.capabilities.includes('chat'))!;
  const lease = await router.reserve({ user: f.member, preferredRouteId: route.id, purpose: 'chat', nativeAllowed: false, maxWaitMs: 0, signal: signal() });
  try {
    assert.equal(f.store.all('run').length, 0);
    assert.equal(f.catalog.scheduler.inspect(['account:' + member.account.id]).activeCount, 1);
    await assert.rejects(f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['accelerator'] }, signal()), isError('TOPOLOGY_BUSY'));
    assert.deepEqual(f.store.require<Provider>('provider', first.provider.id).nodeIds, []);
  } finally { lease.release(); }
  const updated = await f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['accelerator'] }, signal());
  assert.deepEqual(updated.provider.nodeIds, ['accelerator']);
});

test('a queued route reservation blocks rebinding before any account lease is granted', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models))), f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url, nodeIds: ['accelerator'], resourceGroupIds: ['cuda3090-memory'] }, signal());
  const releaseHardware = await f.catalog.scheduler.acquire(['cuda3090-memory'], signal());
  const controller = new AbortController(), router = new RouteRouter(f.catalog), route = first.models.find(model => model.capabilities.includes('chat'))!;
  const waiting = router.reserve({ user: f.owner, preferredRouteId: route.id, purpose: 'chat', maxWaitMs: 4000, signal: controller.signal }).then(lease => { lease.release(); return undefined; }, error => error);
  try {
    const inspection = f.catalog.scheduler.inspect(['account:' + first.account.id]);
    assert.equal(inspection.activeCount, 0); assert.equal(inspection.queueCount, 1);
    await assert.rejects(f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['strix01'], resourceGroupIds: ['strix01-memory'] }, signal()), isError('TOPOLOGY_BUSY'));
    assert.deepEqual(f.store.require<Provider>('provider', first.provider.id).nodeIds, ['accelerator']);
  } finally { controller.abort(); releaseHardware(); await waiting; }
  const updated = await f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['strix01'], resourceGroupIds: ['strix01-memory'] }, signal());
  assert.deepEqual(updated.provider.nodeIds, ['strix01']);
});

test('open runs protect primary, task, fallback and future project routes between inference leases', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify(models))), f = await fixture(t);
  const first = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url }, signal());
  const alternative = await f.connections.connect(f.owner, { preset: 'custom', baseUrl: url + '/alternative' }, signal());
  const route = first.models.find(model => model.capabilities.includes('chat'))!, other = alternative.models.find(model => model.capabilities.includes('chat'))!;
  const project: Project = { id: 'hardware-project', ownerId: f.owner.id, memberIds: [], name: 'Hardware audit', description: '', routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
  const run: Run = { id: 'hardware-run', projectId: project.id, conversationId: 'hardware-conversation', ownerId: f.owner.id, goal: 'Implement feature', mode: 'mission', status: 'executing', phase: 'Between model requests', routeId: other.id, tasks: [], iteration: 0, maxIterations: 1, maxParallel: 1, budget: { maxModelCalls: 4, maxOutputTokens: 4096, callsUsed: 0, outputTokensUsed: 0 }, permissions: { write: true, commands: false, deploy: false }, createdAt: now(), updatedAt: now() };
  for (const kind of ['primary', 'task', 'fallback', 'project-coder', 'project-embedding']) {
    f.store.put('project', { ...project, routes: kind === 'project-coder' ? { coder: route.id } : kind === 'project-embedding' ? { embedding: route.id } : {} });
    f.store.put('run', { ...run, routeId: kind === 'primary' ? route.id : other.id,
      routing: kind === 'fallback' ? { strategy: 'auto', fallbackRouteIds: [route.id] } : undefined,
      tasks: kind === 'task' ? [{ id: 'hardware-task', runId: run.id, label: 'Developer', role: 'coder', instruction: 'Implement feature', dependencies: [], routeId: route.id, status: 'queued', attempt: 1, evidenceIds: [] }] : [] });
    assert.equal(f.catalog.scheduler.inspect(['account:' + first.account.id]).activeCount, 0);
    await assert.rejects(f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['accelerator'] }, signal()), isError('TOPOLOGY_BUSY'), kind);
  }
  f.store.put('run', { ...run, routeId: route.id, status: 'succeeded' });
  const updated = await f.connections.connect(f.owner, { accountId: first.account.id, nodeIds: ['accelerator'] }, signal());
  assert.deepEqual(updated.provider.nodeIds, ['accelerator']);
});

test('configured lifecycle standby is distinct from authentication failure and never runs activation during enrollment', async t => {
  let rejected = false, switches = 0;
  const url = await endpoint(t, (req, res) => { if (req.method === 'POST') switches++; res.writeHead(rejected ? 401 : 503); res.end(); });
  const f = await fixture(t, [{ id: 'sleeping-engine', kind: 'openai-compatible', label: 'Switchable engine', baseUrl: url, enabled: true, nodeIds: ['strix01', 'strix02'], resourceGroupIds: ['strix01-memory', 'strix02-memory'], activation: { modelsUrl: url + '/models', expectedModel: 'configured-model', switchUrl: url + '/switch' }, models: [{ model: 'configured-model', label: 'Configured model', capabilities: ['chat', 'tools'] }] }]);
  const standby = await f.connections.connect(f.owner, { providerId: 'sleeping-engine' }, signal());
  assert.equal(standby.status, 'standby'); assert.equal(standby.account.status, 'unknown'); assert.equal(standby.models[0].model, 'configured-model');
  rejected = true;
  const forbidden = await f.connections.connect(f.owner, { providerId: 'sleeping-engine', accountId: standby.account.id }, signal());
  assert.equal(forbidden.status, 'unavailable'); assert.equal(forbidden.account.status, 'error'); assert.equal(switches, 0);
});

test('discovery keeps switchable Qwen and GLM routes and quotas on their own accounts at the same endpoint', async t => {
  let listed = ['qwen-next'];
  const url = await endpoint(t, (req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/v1/models');
    res.setHeader('x-ratelimit-remaining-requests', '17');
    res.end(JSON.stringify({ data: listed.map(id => ({ id })) }));
  });
  const engines = [['cuda-qwen', 'qwen-next'], ['cuda-glm', 'glm-5.3-flash']];
  const f = await fixture(t, engines.map(([id, model]) => ({
    id, label: id, kind: 'openai-compatible', baseUrl: url, enabled: true,
    nodeIds: ['accelerator'], resourceGroupIds: ['cuda3090-memory'],
    activation: { expectedModel: model, modelsUrl: url + '/models', switchUrl: url + '/switch' },
    models: [{ model, label: id === 'cuda-glm' ? 'GLM-5.3 Flash · Project Maya' : model, contextWindow: 131072, capabilities: ['chat', 'tools'] }]
  })));
  const [qwen, glm] = engines.map(([providerId]) => f.catalog.accounts(f.owner).find(a => a.providerId === providerId)!);
  const initial = f.catalog.models(f.owner);
  const qwenRoute = initial.find(m => m.accountId === qwen.id)!;
  const glmRoute = initial.find(m => m.accountId === glm.id)!;
  const discover = (a: Account) => f.catalog.discover(f.owner, a.id, signal());

  // Simulate persisted state left by discovery of the other engine before this fix.
  f.store.put<ModelRoute>('model', { ...glmRoute, label: glmRoute.model, discoveryStatus: 'missing', enabled: false });
  f.store.put<ModelRoute>('model', { ...qwenRoute, id: 'obsolete-sibling', providerId: glm.providerId, accountId: glm.id });
  const asleep = await discover(glm);
  assert.equal(asleep.standby, true);
  assert.equal(asleep.account.status, 'unknown');
  assert.deepEqual(asleep.account.quota, glm.quota);
  assert.deepEqual(asleep.models.map(m => m.id), [glmRoute.id]);
  assert.equal(asleep.models[0].contextWindow, 131072);
  assert.equal(asleep.models[0].label, 'GLM-5.3 Flash · Project Maya');
  assert.deepEqual(asleep.models[0].capabilities, ['chat', 'tools']);
  f.catalog.seed(f.owner);
  assert.equal(f.catalog.resolve(f.owner, glmRoute.id).route.model, 'glm-5.3-flash');
  assert.equal(f.store.require<ModelRoute>('model', 'obsolete-sibling').enabled, false);
  assert.deepEqual((await discover(qwen)).models.map(m => m.id), [qwenRoute.id]);

  listed = ['glm-5.3-flash'];
  assert.equal((await discover(qwen)).standby, true);
  const awake = await discover(glm);
  assert.equal(awake.account.status, 'ready');
  assert.equal(awake.models[0].label, 'GLM-5.3 Flash · Project Maya');
  assert.deepEqual(awake.models.map(m => m.id), [glmRoute.id]);
  listed = ['qwen-next', 'glm-5.3-flash'];
  assert.deepEqual((await discover(qwen)).models.map(m => m.id), [qwenRoute.id]);
  assert.deepEqual((await discover(glm)).models.map(m => m.id), [glmRoute.id]);
});

test('Maya profiles retain account grants, physical identity, resource leases and independent archive state across discovery and reseeding', async t => {
  const base = 'glm-5.3-flash', variant = base + '-abliterated';
  let listed = [base], status = 200;
  const url = await endpoint(t, (req, res) => {
    assert.equal(req.method, 'GET');
    res.writeHead(status);
    res.end(JSON.stringify({ data: listed.map(id => ({ id })) }));
  });
  const maya: SeedProvider = { id: 'cuda-glm', label: 'Maya', kind: 'openai-compatible', tag: 'local', baseUrl: url,
    enabled: true, sharedAccount: false, nodeIds: ['accelerator'], resourceGroupIds: ['cuda3090-memory'],
    activation: { modelsUrl: url + '/models', expectedModel: base, switchUrl: url + '/switch' },
    models: [{model: base, label: 'GLM', capabilities: ['chat','tools'], contextWindow: 131072},
      {model: variant, label: 'GLM Abliterated', mayaAbliteration: {baseModel: base}, capabilities: ['chat','tools'], contextWindow: 131072}] };
  const f = await fixture(t, [maya]);
  const account = f.catalog.accounts(f.owner)[0];
  const physical = f.catalog.models(f.owner).find(m => m.model === base)!;
  const profile = f.catalog.models(f.owner).find(m => m.model === variant)!;
  assert.deepEqual(f.catalog.resolve(f.owner, physical.id).connection.maya, { baseModel: base, ablate: false });
  assert.deepEqual(f.catalog.resolve(f.owner, profile.id).connection.maya, { baseModel: base, ablate: true });
  assert.throws(() => f.catalog.resolve(f.other, profile.id), isError('NOT_FOUND'));
  const second = f.catalog.addAccount(f.other, maya.id, 'Second account');
  const privateRoutes = (await f.catalog.discover(f.other, second.id, signal())).models;
  assert.equal(privateRoutes.length, 2);
  assert.ok(privateRoutes.every(m => m.accountId === second.id && m.contextWindow === 131072 && m.capabilities.includes('tools')));
  assert.ok(privateRoutes.every(m => m.providerId === maya.id && m.resourceGroupIds.join() === 'cuda3090-memory'));
  assert.deepEqual(f.catalog.models(f.other).map(m=>m.id).sort(), privateRoutes.map(m=>m.id).sort());
  const router = new RouteRouter(f.catalog);
  const lease = await router.reserve({ user: f.owner, preferredRouteId: physical.id, purpose: 'chat', maxWaitMs: 0, signal: signal() });
  try {
    await assert.rejects(router.reserve({ user: f.other, preferredRouteId: privateRoutes.find(m => m.model === variant)!.id, purpose: 'chat', maxWaitMs: 0, signal: signal() }), isError('QUEUE_TIMEOUT'));
  } finally { lease.release(); }

  status = 503;
  const standby = await f.catalog.discover(f.owner, account.id, signal());
  assert.equal(standby.standby, true);
  assert.equal(standby.models.find(m => m.model === variant)?.id, profile.id);
  status = 200;
  listed = [variant]; // The adapter exposed a name, but never reported the backing physical model.
  const missing = await f.catalog.discover(f.owner, account.id, signal());
  assert.ok(missing.models.every(m => !m.enabled));
  assert.throws(() => f.catalog.resolve(f.owner, profile.id), isError('DISABLED'));
  listed = [base, variant];
  const restored = await f.catalog.discover(f.owner, account.id, signal());
  assert.deepEqual(restored.models.map(m=>m.id), [physical.id, profile.id]);
  f.store.put<ModelRoute>('model', { ...profile, archived: true, enabled: false });
  assert.equal((await f.catalog.discover(f.owner, account.id, signal())).models.find(m=>m.id === profile.id)?.enabled, false);
  f.catalog.seed(f.owner);
  assert.throws(() => f.catalog.resolve(f.owner, profile.id), isError('DISABLED'));
  assert.equal(f.catalog.resolve(f.other, privateRoutes.find(m=>m.model === variant)!.id).connection.maya?.ablate, true);

  maya.models = maya.models!.filter(m => !m.mayaAbliteration);
  const retired = privateRoutes.find(m => m.model === variant)!;
  assert.throws(() => f.catalog.resolve(f.other, retired.id), isError('DISABLED'));
  f.catalog.seed(f.owner);
  const refreshed = await f.catalog.discover(f.other, second.id, signal());
  assert.deepEqual(refreshed.models.map(m => m.model), [base]);
  assert.equal(f.store.require<ModelRoute>('model', retired.id).enabled, false);
  const third = f.catalog.addAccount(f.member, maya.id, 'After removal');
  assert.deepEqual((await f.catalog.discover(f.member, third.id, signal())).models.map(m => m.model), [base]);
  assert.equal(f.catalog.resolve(f.owner, physical.id).connection.maya, undefined);
});

test('Maya profiles in server configuration require distinct local physical models and cannot chain or target another provider', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'maya-config-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');
  const cfg = defaultConfig();
  const base = { model: 'base', label: 'Physical' };
  const variant = { model: 'virtual', label: 'Profile', mayaAbliteration: {baseModel: base.model} };
  const provider: SeedProvider = { id:'fixture-maya', label:'Maya', kind:'openai-compatible', tag:'local',
    enabled:true, nodeIds:[], resourceGroupIds:[], baseUrl:'http://127.0.0.1:1/v1', models:[base, variant] };
  const write = (p: SeedProvider) => writeFile(file, JSON.stringify({...cfg, providers:[p]}));
  await write(provider);
  assert.deepEqual(loadConfig(file).providers[0].models?.[1].mayaAbliteration, {baseModel: 'base'});
  for (const override of [
    {tag:'cloud' as const}, {kind:'gemini' as const}, {models:[variant]}, {models:[base, variant, base]},
    {models:[{...variant, mayaAbliteration:{baseModel:'virtual'}}]}, {models:[base,variant,{...variant,model:'again'}]},
    {models:[base,variant,{...variant,model:'chained',mayaAbliteration:{baseModel:'virtual'}}]}
  ]) {
    await write({...provider, ...override});
    assert.throws(() => loadConfig(file), isError('CONFIG'));
  }
});

test('new local endpoints inherit the known coordinator resource binding while GemRouter remains an inference provider', async t => {
  const url = await endpoint(t, (req, res) => { assert.ok(['/api/tags', '/api/show', '/v1/models'].includes(req.url!)); res.end(JSON.stringify(req.url === '/api/tags' ? { models: [{ name: 'local-fixture', capabilities: ['chat'] }] } : req.url === '/api/show' ? { capabilities: ['completion', 'tools'], parameters: 'num_ctx 4096' } : models)); });
  const f = await fixture(t);
  const result = await f.connections.connect(f.owner, { preset: 'ollama', baseUrl: url.replace('/v1', ''), nodeIds: [], resourceGroupIds: [] }, signal());
  assert.equal(result.status, 'ready'); assert.deepEqual(result.provider.nodeIds, ['strix01']); assert.deepEqual(result.provider.resourceGroupIds, ['strix01-memory']);
  assert.deepEqual(result.models[0].nodeIds, ['strix01']);
  const router = await f.connections.connect(f.owner, { preset: 'gemrouter', baseUrl: url }, signal());
  assert.equal(router.status, 'ready'); assert.deepEqual(router.provider.nodeIds, []); assert.deepEqual(router.provider.resourceGroupIds, []);
});

test('enrollment rejects arbitrary runtime fields, URL credentials, unknown resources and native token input before writing state', async t => {
  const f = await fixture(t);
  for (const input of [
    { preset: 'codex', command: 'anything' },
    { preset: 'custom', baseUrl: 'http://user:password@127.0.0.1/v1' },
    { preset: 'custom', baseUrl: 'http://127.0.0.1:1/v1', nodeIds: ['unknown'] },
    { preset: 'codex', secret: 'oauth-token-should-not-be-imported' }
  ]) await assert.rejects(f.connections.connect(f.owner, input as ConnectionInput, signal()));
  assert.equal(f.store.all('provider').length, 0); assert.equal(f.store.all('account').length, 0);
  await assert.rejects(f.connections.connect(f.member, { preset: 'custom', baseUrl: 'http://127.0.0.1:1/v1' }, signal()), isError('FORBIDDEN'));
});

test('Antigravity exposes each ACP model with its own supported effort options', async t => {
  const f = await fixture(t, [{ id: 'agy-profile', label: 'Antigravity', kind: 'antigravity', command: process.execPath, args: [cliFixture, 'team-catalog'], nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const first = await f.connections.connect(f.owner, { preset: 'antigravity', providerId: 'agy-profile' }, signal());
  const orderedModels = (routes: ModelRoute[]) => routes.toSorted((a, b) => a.model.localeCompare(b.model));
  const models = orderedModels(first.models);
  assert.deepEqual(models.map(model => model.model), ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon']);
  const efforts = ['low', 'medium', 'high', 'xhigh'];
  const effortByModel = [['low','high'], efforts, ['medium','max']];
  assert.deepEqual(models.map(model => model.supportedReasoningEfforts), effortByModel);
  const provider = f.store.require<Provider>('provider', first.provider.id);
  const profiles = teamModelProfiles(models, [provider]);
  assert.deepEqual(models.map(model => profiles[model.id]?.tier), ['balanced', 'light', 'strong']);
  const connection = f.catalog.connection(provider, first.account);
  await writeFile(path.join(connection.isolatedProfilePath!, 'gemini', 'fixture-carbon'), '');
  const refreshed = orderedModels((await f.connections.connect(f.owner, {accountId:first.account.id}, signal())).models);
  assert.deepEqual(refreshed.map(model => model.id), models.map(model => model.id));
  assert.deepEqual(refreshed.map(model => model.supportedReasoningEfforts), effortByModel);
});

test('Antigravity discovery uses an actual ACP handshake and only advertised model choices', async t => {
  const f = await fixture(t, [{ id: 'agy-profile', label: 'Antigravity fixture', kind: 'antigravity', command: process.execPath, args: [cliFixture], env: { FIXTURE_FLAG: 'operator-only' }, nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const result = await f.connections.connect(f.owner, { preset: 'antigravity', providerId: 'agy-profile' }, signal());
  assert.equal(result.status, 'ready'); assert.equal(result.account.status, 'ready');
  assert.deepEqual(result.models.map(m => m.model), ['observed-fixture-model']); assert.equal(result.models[0].contextWindow, undefined);
  assert(!('command' in result.provider)); assert(!('args' in result.provider)); assert(!('env' in result.provider));
  assert(!JSON.stringify(result).includes('PRIVATE_'));
  assert.equal(result.account.shared, false);
});

test('Antigravity rediscovery separates one present archived model from six missing historical models without restoring them', async t => {
  const f = await fixture(t, [{ id: 'agy-profile', label: 'Antigravity fixture', kind: 'antigravity', command: process.execPath, args: [cliFixture], nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const initial = await f.connections.connect(f.owner, { preset: 'antigravity', providerId: 'agy-profile' }, signal());
  const current = initial.models[0];
  const previous = [
    { ...current, enabled: false, archived: true },
    ...Array.from({ length: 6 }, (_, index) => ({ ...current, id: 'historical-' + index, model: 'historical-model-' + index, enabled: false, archived: index < 4 }))
  ];
  for (const route of previous) f.store.put<ModelRoute>('model', route);
  const other = f.catalog.addAccount(f.owner, initial.provider.id, 'Unrelated signed-out profile');
  const unrelated = { ...current, id: 'unrelated-model', accountId: other.id, enabled: false, archived: true, discoveryStatus: 'unverified' as const };
  f.store.put<ModelRoute>('model', unrelated);
  const otherBefore = f.store.require<Account>('account', other.id);

  // An explicit retry uses the same profile; catalog presence does not undo an archive decision.
  const result = await f.connections.connect(f.owner, { accountId: initial.account.id }, signal());
  assert.equal(result.status, 'ready');
  assert.equal(result.account.id, initial.account.id);
  assert.ok(result.account.catalogObservedAt);
  assert.equal(result.models.length, 7);
  assert.deepEqual(result.models.filter(route => route.discoveryStatus === 'present').map(route => route.id), [current.id]);
  assert.equal(result.models.filter(route => route.discoveryStatus === 'missing').length, 6);
  for (const route of result.models) {
    assert.equal(route.enabled, false);
    assert.equal(route.archived, previous.find(old => old.id === route.id)!.archived);
  }
  assert.deepEqual(f.store.require<Account>('account', other.id), otherBefore);
  assert.deepEqual(f.store.require<ModelRoute>('model', unrelated.id), unrelated);
});

test('Antigravity auth-required disables stale routes and offers verified terminal instructions without claiming login success', async t => {
  const f = await fixture(t, [{ id: 'agy-profile', label: 'Antigravity fixture', kind: 'antigravity', command: process.execPath, args: [cliFixture, 'unauthenticated'], nodeIds: [], resourceGroupIds: [], enabled: true, models: [{ model: 'old-unverified-model', label: 'Old model' }] }]);
  const result = await f.connections.connect(f.owner, { preset: 'antigravity', providerId: 'agy-profile' }, signal());
  assert.equal(result.status, 'login-required'); assert.equal(result.account.status, 'unknown'); assert.match(result.nextAction?.command ?? '', /--gemini-dir.*--login/);
  assert(result.models.every(model => !model.enabled));
  await assert.rejects(loginNative({ connection: f.catalog.connection(f.store.require<Provider>('provider', result.provider.id), result.account), cwd: f.directory, signal: signal(), onAuth: () => assert.fail('No fabricated OAuth event') }), /CLI Google non ha confermato/);
  const other = await f.connections.connect(f.other, { providerId: 'agy-profile' }, signal());
  assert.equal(other.status, 'login-required');
  assert.notEqual(other.account.id, result.account.id);
  assert.notEqual(other.nextAction?.command, result.nextAction?.command);
  await assert.rejects(f.connections.connect(f.other, { accountId: result.account.id }, signal()), isError('NOT_FOUND'));
});

test('Antigravity model discovery reads the selected private profile without changing the other account', async t => {
  const f = await fixture(t, [{ id: 'agy-profile', label: 'Antigravity fixture', kind: 'antigravity', command: process.execPath, args: [cliFixture, 'profile-file'], nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const first = await f.connections.connect(f.owner, { providerId: 'agy-profile', accountLabel: 'First' }, signal());
  const second = await f.connections.connect(f.owner, { providerId: 'agy-profile', accountLabel: 'Second' }, signal());
  assert.equal(first.account.nativeProfile, 'isolated');
  assert.equal(first.status, 'login-required');
  assert.equal(second.status, 'login-required');
  const provider = f.store.require<Provider>('provider', 'agy-profile');
  const dir = (account: Account) => f.catalog.connection(provider, account).isolatedProfilePath!;
  assert.notEqual(dir(first.account), dir(second.account));
  for (const account of [first.account, second.account]) {
    assert.equal((await stat(dir(account))).mode & 0o777, 0o700);
    assert(first.nextAction?.command?.includes(dir(account)) === (account.id === first.account.id));
  }
  await writeFile(path.join(dir(first.account), 'gemini', 'fixture-signed-in'), '', { mode: 0o600 });
  assert.equal((await f.connections.connect(f.owner, { accountId: first.account.id }, signal())).status, 'ready');
  assert.equal((await f.connections.connect(f.owner, { accountId: second.account.id }, signal())).status, 'login-required');
});

test('Antigravity supports advertised legacy selectors and labels an opaque current selection without inventing model IDs', async t => {
  for (const mode of ['legacy-models', 'no-models', 'empty-selector']) {
    const f = await fixture(t, [{ id: 'agy-profile', label: 'Antigravity fixture', kind: 'antigravity', command: process.execPath, args: [cliFixture, mode], nodeIds: [], resourceGroupIds: [], enabled: true }]);
    const result = await f.connections.connect(f.owner, { providerId: 'agy-profile' }, signal());
    assert.equal(result.status, 'ready');
    assert.deepEqual(result.models.map(m => m.model), [mode === 'legacy-models' ? 'observed-legacy-model' : 'current']);
    if (mode !== 'legacy-models') { assert.equal(result.models[0].capabilitySource, 'unknown'); assert.equal(result.models[0].contextWindow, undefined); assert.match(result.warnings[0], /non espone/); }
  }
});

test('native executable absence is a setup state, never a manufactured model catalog', async t => {
  const f = await fixture(t, [{ id: 'missing-codex', label: 'Codex unavailable', kind: 'codex', command: '/definitely-missing/yed1z-cli-fixture', nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const result = await f.connections.connect(f.owner, { providerId: 'missing-codex' }, signal());
  assert.equal(result.status, 'setup-required'); assert.equal(result.models.length, 0); assert.equal(result.nextAction?.kind, 'configure-runtime');
  assert(!('command' in result.provider));
});

test('Codex enrollment discovers from isolated runtime profiles and distinct account labels create distinct homes', async t => {
  const f = await fixture(t, [{ id: 'codex-profile', label: 'Codex fixture', kind: 'codex', command: process.execPath, args: [codexFixture], nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const a = await f.connections.connect(f.owner, { providerId: 'codex-profile', accountLabel: 'Account A' }, signal());
  const b = await f.connections.connect(f.owner, { providerId: 'codex-profile', accountLabel: 'Account B' }, signal());
  assert.equal(a.status, 'ready'); assert.equal(b.status, 'ready'); assert.notEqual(a.account.id, b.account.id);
  const p = f.store.require<Provider>('provider', a.provider.id);
  const homeA = f.catalog.connection(p, a.account).env!.CODEX_HOME, homeB = f.catalog.connection(p, b.account).env!.CODEX_HOME;
  assert.notEqual(homeA, homeB); assert.equal((await stat(homeA)).mode & 0o777, 0o700); assert.equal((await stat(homeB)).mode & 0o777, 0o700);
  assert(!JSON.stringify([a, b]).includes('CODEX_HOME')); assert.equal(a.account.shared, false);
});

test('an explicit quota domain shares observed cooldown with its owner’s other credentials only', async t => {
  const url = await endpoint(t, (_req, res) => res.end(JSON.stringify({ data: [{ id: 'fixture' }] })));
  const f = await fixture(t, [{ id: 'quota-fixture', kind: 'openai-compatible', label: 'Quota fixture', baseUrl: url, enabled: true, nodeIds: [], resourceGroupIds: [] }]);
  const first = await f.connections.connect(f.owner, { providerId: 'quota-fixture', accountLabel: 'First key', shared: true, quotaDomain: 'Work Pool' }, signal());
  const second = await f.connections.connect(f.owner, { providerId: 'quota-fixture', accountLabel: 'Second key', quotaDomain: 'work pool' }, signal());
  const other = await f.connections.connect(f.other, { providerId: 'quota-fixture', accountLabel: 'Other owner', quotaDomain: 'Work Pool' }, signal());
  f.catalog.quota(first.account, { state: 'limited', source: 'provider-headers', observedAt: now(), retryAfterMs: 60000 });
  assert.throws(() => f.catalog.resolve(f.owner, second.models[0].id), isError('QUOTA'));
  assert.equal(f.catalog.accounts(f.owner).find(item => item.id === second.account.id)?.status, 'cooldown');
  assert.equal(f.catalog.resolve(f.other, other.models[0].id).account.id, other.account.id);
  assert.equal(f.catalog.accounts(f.other).find(item => item.id === first.account.id)?.quotaDomain, undefined);
  const cleared = await f.connections.connect(f.owner, { accountId: second.account.id, quotaDomain: '' }, signal());
  assert.equal(cleared.status, 'ready');
  assert.equal(cleared.account.quotaDomain, undefined);
  assert.throws(() => f.catalog.resolve(f.owner, first.models[0].id), isError('QUOTA'));
});

test('Codex login reports an owner-only pending device challenge and clears it on cancellation', async t => {
  const f = await fixture(t, [{ id: 'codex-profile', label: 'Codex fixture', kind: 'codex', command: process.execPath, args: [codexFixture, 'login-hang'], nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const { account } = await f.connections.connect(f.owner, { providerId: 'codex-profile' }, signal());
  const events: string[] = [];
  let pending!: () => void, cancelled!: () => void;
  const pendingEvent = new Promise<void>(resolve => { pending = resolve; });
  const cancelledEvent = new Promise<void>(resolve => { cancelled = resolve; });
  const started = f.connections.startNativeLogin(f.owner, account.id, signal(), state => {
    events.push(state.status);
    if (state.status === 'pending') pending();
    if (state.status === 'cancelled') cancelled();
  });
  assert.equal(started.status, 'starting');
  await pendingEvent;
  const snapshot = f.connections.nativeLogin(f.owner, account.id);
  assert.equal(snapshot.status, 'pending');
  assert.equal(snapshot.userCode, 'ABCD-EFGH');
  assert.throws(() => f.connections.nativeLogin(f.other, account.id), isError('NOT_FOUND'));
  assert.deepEqual(f.connections.startNativeLogin(f.owner, account.id, signal(), () => assert.fail('duplicate login')), snapshot);
  const stopped = f.connections.cancelNativeLogin(f.owner, account.id);
  assert.equal(stopped.status, 'cancelled');
  assert(!('userCode' in stopped));
  await cancelledEvent;
  assert.deepEqual(events, ['pending', 'cancelled']);
});

test('a busy native account is reported promptly without corrupting its valid account state', async t => {
  const f = await fixture(t, [{ id: 'codex-profile', label: 'Codex fixture', kind: 'codex', command: process.execPath, args: [codexFixture, 'hang'], nodeIds: [], resourceGroupIds: [], enabled: true }]);
  const connected = await f.connections.connect(f.owner, { providerId: 'codex-profile' }, signal());
  const provider = f.store.require<Provider>('provider', connected.provider.id), controller = new AbortController();
  let entered!: () => void; const ready = new Promise<void>(resolve => { entered = resolve; });
  const running = runNativeAgent({ connection: f.catalog.connection(provider, connected.account), cwd: f.directory, model: { id: 'fixture-model' }, prompt: 'fixture', readOnly: true, signal: controller.signal, approve: async () => false, onEvent: event => { if (event.type === 'text') entered(); } });
  void running.catch(() => {});
  try {
    await ready;
    const result = await f.connections.connect(f.owner, { accountId: connected.account.id }, AbortSignal.timeout(500));
    assert.equal(result.status, 'unavailable'); assert.match(result.message, /sta lavorando/); assert.equal(result.account.status, 'ready');
  } finally { controller.abort(); await assert.rejects(running); }
});

test('detect is bounded to two local defaults and permitted configured endpoints without creating accounts', async t => {
  let configuredCalls = 0, hiddenCalls = 0;
  const url = await endpoint(t, (req, res) => { if (req.url?.startsWith('/hidden')) hiddenCalls++; else configuredCalls++; res.end(JSON.stringify(models)); });
  const f = await fixture(t, [{ id: 'known-endpoint', kind: 'openai-compatible', label: 'Known endpoint', baseUrl: url, enabled: true, nodeIds: [], resourceGroupIds: [] }]);
  f.store.put<Provider>('provider', { id: 'private-other', ownerId: f.other.id, kind: 'openai-compatible', label: 'Private other', baseUrl: url.replace('/v1', '/hidden'), enabled: true, nodeIds: [], resourceGroupIds: [], createdAt: now() });
  const before = f.store.all('account').length;
  const detected = await f.connections.detect(f.owner, signal());
  assert.equal(detected.candidates.length, 3); assert.equal(detected.candidates.find(c => c.providerId === 'known-endpoint')?.status, 'available');
  assert.equal(configuredCalls, 1); assert.equal(hiddenCalls, 0); assert.equal(f.store.all('account').length, before);
  assert(detected.candidates.every(c => ['http://127.0.0.1:11434', 'http://127.0.0.1:1234/v1', url].includes(c.baseUrl)));
  await assert.rejects(f.connections.detect(f.member, signal()), isError('FORBIDDEN'));
});

test('Ollama connection enriches advertised tool capabilities without generation and leaves missing metadata unknown', async t => {
  const shown: string[] = [];
  const url = await endpoint(t, (req, res) => {
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'qwen-fixture' }, { name: 'embed-fixture' }, { name: 'missing-fixture' }] })); return; }
    assert.equal(req.url, '/api/show'); assert.equal(req.method, 'POST');
    let raw = ''; req.on('data', value => { raw += value; }); req.on('end', () => {
      const body = JSON.parse(raw); shown.push(body.model); assert.equal(body.verbose, false);
      if (body.model === 'missing-fixture') { res.writeHead(404); res.end(); }
      else res.end(JSON.stringify(body.model === 'qwen-fixture' ? { capabilities: ['completion', 'tools'], parameters: 'num_ctx 8192\n', model_info: { 'general.architecture': 'qwen', 'qwen.context_length': 262144 }, template: 'PRIVATE_TEMPLATE' } : { capabilities: ['embedding'], model_info: { 'general.architecture': 'embedding', 'embedding.context_length': 32768 } }));
    });
  });
  const f = await fixture(t);
  const result = await f.connections.connect(f.owner, { preset: 'ollama', baseUrl: url.replace('/v1', '') }, signal());
  assert.equal(result.status, 'ready'); assert.equal(shown.length, 3);
  const qwen = result.models.find(m => m.model === 'qwen-fixture')!;
  assert.deepEqual(qwen.capabilities, ['chat', 'tools']); assert.equal(qwen.contextWindow, 8192); assert.equal(qwen.capabilitySource, 'provider');
  const embedding = result.models.find(m => m.model === 'embed-fixture')!;
  assert.deepEqual(embedding.capabilities, ['embedding']); assert.equal(embedding.contextWindow, undefined);
  assert.equal(result.models.find(m => m.model === 'missing-fixture')!.capabilitySource, 'unknown');
  assert.match(result.warnings[0], /Metadati Ollama/); assert(!JSON.stringify(result).includes('PRIVATE_TEMPLATE'));
  const before = shown.length;
  await discoverModels({ id: 'quick-probe', kind: 'ollama', label: 'Quick', baseUrl: url.replace('/v1', '') }, undefined, signal(), { metadata: false });
  assert.equal(shown.length, before);
});

test('Ollama metadata enrichment honors parent cancellation instead of converting it into a successful partial catalog', async t => {
  let entered!: () => void; const ready = new Promise<void>(resolve => { entered = resolve; });
  const url = await endpoint(t, (req, res) => { if (req.url === '/api/tags') res.end('{"models":[{"name":"pending-model"}]}'); else entered(); });
  const controller = new AbortController();
  const pending = discoverModels({ id: 'cancel-probe', kind: 'ollama', label: 'Cancel', baseUrl: url.replace('/v1', '') }, undefined, controller.signal);
  void pending.catch(() => {});
  await ready; controller.abort(); await assert.rejects(pending, /abort|cancel/i);
});

test('Ollama metadata probes are capped and timeout preserves the discovered catalog with unknown capabilities', async t => {
  let calls = 0, active = 0, maximum = 0;
  const url = await endpoint(t, (req, res) => {
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: Array.from({ length: 23 }, (_, i) => ({ name: `model-${i}` })) })); return; }
    calls++; active++; maximum = Math.max(maximum, active);
    let finished = false; const done = () => { if (!finished) { finished = true; active--; } }; res.once('close', done);
    let raw = ''; req.on('data', chunk => { raw += chunk; }); req.on('end', () => {
      if (JSON.parse(raw).model === 'model-0') return;
      setTimeout(() => { done(); res.end('{"capabilities":["completion","tools"]}'); }, 5);
    });
  });
  const result = await discoverModels({ id: 'bounded-probe', kind: 'ollama', label: 'Bounded', baseUrl: url.replace('/v1', '') }, undefined, signal());
  assert.equal(result.models.length, 23); assert.equal(calls, 20); assert.ok(maximum <= 4);
  assert.equal(result.models[0].capabilitySource, 'unknown'); assert.equal(result.models[1].capabilitySource, 'provider'); assert.equal(result.models[22].capabilitySource, 'unknown');
  assert(result.warnings.some(warning => warning.includes('1 modelli'))); assert(result.warnings.some(warning => warning.includes('primi 20')));
});

test('Google guided login uses one private process and rediscovers only that account after operator consent', async t=>{
  const f=await fixture(t,[{id:'agy-guided',label:'Google',kind:'antigravity',command:process.execPath,args:[cliFixture,'profile-file'],nodeIds:[],resourceGroupIds:[],enabled:true}]);
  const a=await f.connections.connect(f.owner,{providerId:'agy-guided',accountLabel:'One'},signal());
  const b=await f.connections.connect(f.owner,{providerId:'agy-guided',accountLabel:'Two'},signal());
  assert.equal(a.nextAction?.kind,'login');
  const controller=new AbortController();t.after(()=>controller.abort());
  const events:unknown[]=[];
  const wait=async (status:string) => {
    for(let n=0;n<200;n++){
      const current=f.connections.nativeLogin(f.owner,a.account.id); if(current.status===status) return current;
      await new Promise(r=>setTimeout(r,10));
    }
    throw Error('No login event '+status);
  };
  f.connections.startNativeLogin(f.owner,a.account.id,controller.signal,s=>events.push(s));
  const pending=await wait('pending');assert.equal(pending.status,'pending');
  assert.equal(pending.responseRequired,true);assert.equal(new URL(pending.verificationUri).hostname,'accounts.google.com');
  assert.throws(()=>f.connections.respondNativeLogin(f.other,a.account.id,pending.operationId,'valid-fixture-code'),isError('NOT_FOUND'));
  assert.throws(()=>f.connections.respondNativeLogin(f.owner,a.account.id,pending.operationId,'https://other.test/?code=wrong'),isError('LOGIN_CODE'));
  f.connections.respondNativeLogin(f.owner,a.account.id,pending.operationId,'valid-fixture-code');
  assert.throws(()=>f.connections.respondNativeLogin(f.owner,a.account.id,pending.operationId,'valid-fixture-code'),isError('LOGIN_STATE'));
  const done=await wait('complete');assert.equal(done.status,'complete');assert.ok(done.models.some(m=>m.model==='observed-fixture-model'));
  assert.equal((await f.connections.connect(f.owner,{accountId:b.account.id},signal())).status,'login-required');
  assert.ok(!JSON.stringify(events).includes('valid-fixture-code'));
});

test('metadata refresh preserves the last complete cloud catalogue and updates local models without switching engines', async t => {
  let payload: unknown = models;
  let reads = 0;
  const url = await endpoint(t, (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.url, '/v1/models');
    reads++; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload));
  });
  const f = await fixture(t);
  const linked = await f.connections.connect(f.owner, { preset: 'gemrouter', baseUrl: url, label: 'Hosted models', accountLabel: 'Team' }, signal());
  const first = linked.account.catalogObservedAt;
  assert(first);
  assert.equal(await f.catalog.refreshDueAccount(signal()), undefined);
  assert.equal(reads, 1);
  const age = new Date(Date.now() - 24 * 3600_000).toISOString();
  const stale = () => {
    const a = f.store.require<Account>('account', linked.account.id);
    f.store.put<Account>('account', { ...a, catalogObservedAt: age, catalogAttemptedAt: age });
  };
  stale();
  payload = { message: 'Temporary upstream status page' };
  await f.catalog.refreshDueAccount(signal());
  const preserved = f.store.require<Account>('account', linked.account.id);
  assert.equal(preserved.catalogObservedAt, age);
  assert.notEqual(preserved.catalogAttemptedAt, age);
  assert(linked.models.every(route => f.store.require<ModelRoute>('model', route.id).enabled));
  assert.equal(await f.catalog.refreshDueAccount(signal()), undefined);
  stale();
  payload = { data: [...models.data, { id: 'newly-reported-model' }] };
  const checked = await f.catalog.refreshDueAccount(signal());
  assert.equal(checked?.id, linked.account.id);
  assert.notEqual(checked?.catalogObservedAt, age);
  assert(f.catalog.models(f.owner).some(route => route.accountId === linked.account.id && route.model === 'newly-reported-model'));
  assert.equal(reads, 3);

  f.config.providers.push({ id:'sleeping', label:'Switchable local', kind:'openai-compatible', tag:'local', baseUrl:url,
    enabled:true, nodeIds:[], resourceGroupIds:[], activation:{ modelsUrl:url+'/models', expectedModel:'fixture-chat', switchUrl:url+'/switch' },
    models:[{model:'fixture-chat',label:'Fixture chat',capabilities:['chat']}] });
  f.catalog.seed(f.owner);
  const local = f.store.all<Account>('account').find(account => account.providerId === 'sleeping')!;
  const seed = f.store.all<ModelRoute>('model').find(route => route.accountId === local.id)!;
  assert.equal((await f.catalog.refreshDueAccount(signal()))?.id, local.id);
  assert(f.catalog.models(f.owner).some(route => route.accountId === local.id && route.model === 'newly-reported-model'));
  f.store.put('account', {...f.store.require<Account>('account',local.id),catalogAttemptedAt:age});
  payload = { data: [{ id:'another-engine' }] };
  assert.equal(await f.catalog.refreshDueAccount(signal()), undefined);
  assert.equal(f.store.require<ModelRoute>('model',seed.id).enabled, true);
  assert.equal(f.store.require<ModelRoute>('model',seed.id).discoveryStatus, 'present');
  f.store.put('account', {...f.store.require<Account>('account',local.id),catalogAttemptedAt:age});
  payload = { data: [{ id:'fixture-chat' }] };
  assert.equal((await f.catalog.refreshDueAccount(signal()))?.id, local.id);
  assert.equal(f.store.all<ModelRoute>('model').find(route => route.accountId === local.id && route.model === 'newly-reported-model')?.discoveryStatus, 'missing');
});

test('adding a native account creates an isolated enrollment; retry and duplicate labels cannot reuse the legacy profile', async t => {
  const f = await fixture(t, [{id:'agy',label:'Antigravity',kind:'antigravity',command:process.execPath,args:[cliFixture,'unauthenticated'],nodeIds:[],resourceGroupIds:[],enabled:true}]);
  const principal = f.store.all<Account>('account')[0]!;
  const input = {preset:'antigravity',providerId:'agy',createAccount:true,requestId:'new-profile'} as const;
  const first = await f.connections.connect(f.owner,input,signal());
  assert.equal(first.status,'login-required');
  assert.notEqual(first.account.id,principal.id);
  assert.equal(first.account.nativeProfile,'isolated');
  assert.equal(first.nextAction?.accountId,first.account.id);
  assert.equal((await f.connections.connect(f.owner,input,signal())).account.id,first.account.id);
  await assert.rejects(f.connections.connect(f.owner,{...input,requestId:'different',accountLabel:principal.label},signal()),isError('ACCOUNT_LABEL'));
  assert.deepEqual(f.store.require<Account>('account',principal.id),principal);
  assert.equal(f.store.all<Account>('account').length,2);
});

test('Codex refresh samples quota before the cloud catalogue TTL and preserves the last complete listing after a partial RPC read', async t => {
  const f = await fixture(t, [{id:'codex',label:'Codex',kind:'codex',command:process.execPath,args:[codexFixture],nodeIds:[],resourceGroupIds:[],enabled:true}]);
  const initial = await f.connections.connect(f.owner,{preset:'codex',providerId:'codex'},signal());
  const old = new Date(Date.now() - 5 * 60_000).toISOString();
  f.store.put('account',{...f.store.require<Account>('account',initial.account.id),catalogAttemptedAt:old});
  const extra = {...initial.models[0]!,id:'retained-model',model:'another-model'};
  f.store.put('model',extra);
  const provider = f.store.require<Provider>('provider','codex');
  f.store.put('provider',{...provider,args:[codexFixture,'catalog-partial']});
  const observed = await f.catalog.refreshDueAccount(signal());
  assert.equal(observed?.id,initial.account.id);
  assert.equal(observed?.catalogObservedAt,initial.account.catalogObservedAt);
  assert.ok(observed?.quota && observed.quota.observedAt > initial.account.quota!.observedAt);
  assert.deepEqual(f.store.require<ModelRoute>('model',extra.id),extra);
  assert.equal(await f.catalog.refreshDueAccount(signal()),undefined);
});

test('editing and removing a seeded connection preserves identity, history and the removal across reseeding', async t => {
  const url = await endpoint(t, (_req,res) => res.end(JSON.stringify(models)));
  const f = await fixture(t, [{id:'configured',label:'Configured API',kind:'openai-compatible',baseUrl:url,tag:'cloud',nodeIds:[],resourceGroupIds:[],enabled:true}]);
  const account = f.store.all<Account>('account')[0]!;
  const checked = await f.catalog.discover(f.owner,account.id,signal());
  const before = checked.account.catalogObservedAt;
  const route = checked.models.find(model=>model.model==='fixture-chat')!;
  const edited = f.connections.editAccount(f.owner,account.id,{label:'Team API'});
  assert.equal(edited.id,account.id);
  assert.equal(edited.catalogObservedAt,before);
  f.catalog.seed(f.owner);
  assert.equal(f.store.all<Account>('account').length,1);
  assert.throws(()=>f.connections.removeAccount(f.other,account.id),isError('NOT_FOUND'));
  const lease = await new RouteRouter(f.catalog).reserve({user:f.owner,preferredRouteId:route.id,purpose:'chat',signal:signal()});
  try { assert.throws(()=>f.connections.removeAccount(f.owner,account.id),isError('ACCOUNT_BUSY')); }
  finally { lease.release(); }
  f.connections.editAccount(f.owner,account.id,{label:'Team API',secret:'PRIVATE_KEY_FOR_REMOVAL_FIXTURE'});
  f.connections.removeAccount(f.owner,account.id);
  f.catalog.seed(f.owner);
  assert.equal(f.catalog.accounts(f.owner).length,0);
  assert.equal(f.store.secret(account.id),undefined);
  assert.equal(f.store.require<ModelRoute>('model',route.id).archived,true);
  await assert.rejects(f.catalog.discover(f.owner,account.id,signal()),isError('NOT_FOUND'));
});

test('official Antigravity profile suggests a handle after discovery and keeps an edited display name', async t => {
  const f=await fixture(t,[{id:'agy',label:'Antigravity',kind:'antigravity',command:process.execPath,args:[cliFixture,'profile-file'],nodeIds:[],resourceGroupIds:[],enabled:true}]);
  const created=await f.connections.connect(f.owner,{preset:'antigravity',providerId:'agy',createAccount:true,requestId:'automatic-name'},signal());
  const gemini=path.join(f.directory,'accounts',created.account.id,'antigravity','gemini');
  const {mkdir}=await import('node:fs/promises');
  await mkdir(path.join(gemini,'antigravity-cli'),{mode:0o700});
  await writeFile(path.join(gemini,'fixture-signed-in'),'ok',{mode:0o600});
  await writeFile(path.join(gemini,'antigravity-cli','antigravity-oauth-token'),JSON.stringify({
    id_token_email:'example-handle@example.test',token:'PRIVATE_OAUTH_FIXTURE'
  }),{mode:0o600});
  const result=await f.catalog.discover(f.owner,created.account.id,signal());
  assert.equal(result.account.label,'example-handle');
  assert.equal(result.account.suggestedLabel,'example-handle');
  assert.doesNotMatch(JSON.stringify(result),/example\.test|PRIVATE_OAUTH/);
  f.connections.editAccount(f.owner,created.account.id,{label:'Studio account'});
  const old=new Date(Date.now()-16*60_000).toISOString();
  f.store.put('account',{...f.store.require<Account>('account',created.account.id),catalogAttemptedAt:old});
  const refreshed=await f.catalog.refreshDueAccount(signal());
  assert.equal(refreshed?.id,created.account.id);
  assert.equal(refreshed?.label,'Studio account');
  assert.equal(refreshed?.suggestedLabel,'example-handle');
});

test('CPU host placement is validated and persisted without booking the GPU on the same host', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'placement-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'config.json');
  const cfg = defaultConfig();
  const provider: SeedProvider = {id:'cpu', label:'CPU', kind:'openai-compatible', tag:'local', baseUrl:'http://127.0.0.1:8123/v1',
    inferenceDevice:'cpu', inferenceHostNodeIds:['accelerator'], nodeIds:[], resourceGroupIds:['cpu-slot'], enabled:true,
    models:[{model:'worker',label:'Worker'}]};
  cfg.resourceGroups.push({id:'cpu-slot',label:'CPU',nodeIds:[],capacity:1});
  await writeFile(file, JSON.stringify({...cfg,providers:[provider]}));
  const checked = loadConfig(file);
  assert.deepEqual(checked.providers[0].inferenceHostNodeIds, ['accelerator']);
  assert.equal(checked.providers[0].inferenceDevice, 'cpu');
  const route: ModelRoute = { id:'model', accountId:'account', providerId:'cpu', label:'Worker', model:'worker',
    enabled:true, nodeIds:checked.providers[0].nodeIds, resourceGroupIds:checked.providers[0].resourceGroupIds, capabilities:['chat'] };
  assert.deepEqual(routeResources(route, checked), ['cpu-slot']);
  for (const change of [{inferenceHostNodeIds:['unknown']},{inferenceDevice:'unknown'}]) {
    await writeFile(file, JSON.stringify({...cfg,providers:[{...provider,...change}]}));
    assert.throws(() => loadConfig(file), (err: unknown) => err instanceof AppError && err.code === 'CONFIG');
  }
});

test('existing Gemini routes learn the session windows per selection on one passive ACP inspection', async t => {
  const f = await fixture(t, [{id:'agy',label:'Antigravity',kind:'antigravity',command:process.execPath,
    args:[cliFixture,'session-windows'],nodeIds:[],resourceGroupIds:[],enabled:true}]);
  const account = f.store.all<Account>('account')[0]!;
  const provider = f.store.require<Provider>('provider','agy');
  const starting = {...account, nativeProfile:'isolated' as const, catalogAttemptedAt:now()};
  f.store.put<Account>('account',starting);
  const route: ModelRoute = {id:'existing',accountId:account.id,providerId:provider.id,model:'gemini-4-neon',label:'Gemini 4 Neon',
    nodeIds:[],resourceGroupIds:[],capabilities:['chat'],enabled:true,discoveryStatus:'present'};
  f.store.put('model',route);
  f.store.put('model',{...route,id:'manual',model:'gemini-4-carbon',contextWindow:128000});
  assert.equal(await f.catalog.refreshDueAccount(signal()), undefined, 'do not inspect signed-out accounts');
  f.store.put<Account>('account',{...starting,status:'ready'});
  const checked = await f.catalog.refreshDueAccount(signal());
  assert.equal(checked?.id,account.id);
  const models = f.catalog.models(f.owner);
  const model = (name:string) => models.find(row=>row.model===name)!;
  assert.equal(model(route.model).id,route.id);
  assert.equal(model(route.model).acpContextWindow,1048576);
  assert.equal(model(route.model).contextWindow,512000);
  assert.equal(model(route.model).contextWindowSource,'antigravity-ceiling');
  assert.equal(f.catalog.resolve(f.owner,route.id).route.contextWindow,512000);
  assert.equal(model('gemini-4-carbon').contextWindow,128000,'operator settings take precedence');
  assert.equal(model('gemini-4-hydrogen').contextWindow,1048576,'same size as initial model, independently observed');
  assert.equal(model('gemini-4-hydrogen').contextWindowSource,'antigravity-session');
  assert.equal(model('claude-test').contextWindow,200000);
  assert.equal(model('no-window').contextWindow,undefined,'never reuse a nearby selection or a foreign session');
  const profile = f.catalog.connection(provider, checked!).isolatedProfilePath!;
  assert.equal(await readFile(path.join(profile,'gemini','fixture-selector'),'utf8'),route.model);
  f.store.put('model',route);
  assert.equal(await f.catalog.refreshDueAccount(signal()),undefined,'no hot loop when metadata is missing');
  assert.equal(f.store.require<ModelRoute>('model',route.id).acpContextWindow,undefined);
});
