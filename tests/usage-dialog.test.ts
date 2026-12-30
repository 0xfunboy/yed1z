import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../web/api.ts';
import type { UsageReport } from '../web/usage-dialog.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

const first = '2026-12-28T07:09:10.000Z';
const second = '2026-12-28T07:09:22.000Z';
const report = (): UsageReport => ({
  actorId: 'u1', generatedAt: first,
  gateway: [{ account: 'local', route: 'qwen', requests: 1, measuredRequests: 1, inputTokens: 0, outputTokens: 10 }],
  conversationTurns: [
    { account: 'local', route: 'qwen', requests: 4, measuredRequests: 3, inputTokens: 400, outputTokens: 40,
      measuredCalls: 4, totalCalls: 8, coveredTurns: 4 },
    { account: 'work', route: 'remote', requests: 1, measuredRequests: 0, inputTokens: null, outputTokens: null,
      measuredCalls: 0, totalCalls: 1, coveredTurns: 1 },
    { account: 'import', route: 'older', requests: 2, measuredRequests: 1, inputTokens: 8, outputTokens: 1,
      measuredCalls: 1, totalCalls: 2, coveredTurns: 1 },
  ],
  legacy: [{ importedAt: first, source: 'archive', totals: { total_tokens: 123 }, days: {} }],
});

class UsageApi extends FixtureApi {
  usage = report();
  pending?: Promise<UsageReport>;
  override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (path !== '/api/usage') return super.request<T>(method, path, body);
    this.calls.push({ method, path });
    const fault = this.fault?.(method, path, body);
    if (fault) throw fault;
    return structuredClone(await (this.pending ?? this.usage)) as T;
  }
}

for (const native of [false, true]) {
  const host = native ? 'VS Code' : 'Web';
  test(host + ' distinguishes partial turn totals, absent usage and reported zero in Measurements', async t => {
    const api = new FixtureApi();
    api.native = native;
    const assistant = api.state.conversations[0]!.messages[1]!;
    assistant.metrics = { source: 'provider', inputTokens: 100, outputTokens: 10, totalTokens: 110, measuredCalls: 1, totalCalls: 2 };
    const { root, app } = await setup(t, api, win => win.localStorage.setItem('yed1z_lang', native ? 'en' : 'it'));
    const panel = () => root.querySelector('[data-message-id=m2] .measure-details')!;
    assert.match(panel().textContent!, native ? /Partial total 110 token/ : /Totale parziale 110 token/);
    assert.match(panel().querySelector('.usage-coverage')!.textContent!, /1\/2/);
    assert.doesNotMatch(panel().textContent!, /Cache/);
    assistant.metrics = { source: 'unknown', durationMs: 2000, measuredCalls: 0, totalCalls: 1 };
    await app.refresh();
    assert.match(panel().textContent!, native ? /Token counts unavailable/ : /Conteggio dei token non disponibile/);
    assert.match(panel().textContent!, /0\/1/);
    assert.doesNotMatch(panel().textContent!, /(?:Input|Output|Cache) 0/);
    assistant.metrics = { source: 'provider', inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, measuredCalls: 1, totalCalls: 1 };
    await app.refresh();
    assert.match(panel().textContent!, /Input 0 token.*Output 0 token.*Cache 0 token/);
    assert.doesNotMatch(panel().textContent!, /Partial|parziale|unavailable|non disponibile/);
  });

  test(host + ' refreshes personal usage once and retains the last timestamp on a failed read', async t => {
    const api = new UsageApi();
    api.native = native;
    const { root, click, flush } = await setup(t, api, win => win.localStorage.setItem('yed1z_lang', 'en'), '#view=usage');
    await flush();
    const modal = root.querySelector<HTMLDialogElement>('.usage-dialog')!;
    const time = modal.querySelector<HTMLTimeElement>('time.usage-updated')!;
    const refresh = modal.querySelector<HTMLButtonElement>('.usage-refresh')!;
    assert.equal(time.dateTime, first);
    assert.equal(refresh.textContent, 'Refresh usage');
    const tables = modal.querySelectorAll('table');
    assert.equal(tables.length, 5);
    const row = (index: number) => Array.from(tables[1]!.rows[index]!.cells, cell => cell.textContent).slice(2);
    assert.deepEqual(row(1), ['4', '3', '4/8', '400', '40']);
    assert.deepEqual(row(2), ['1', '0', '0/1', '—', '—']);
    assert.deepEqual(row(3), ['2', '1', '1/2 across 1/2 turns', '8', '1']);
    for (const table of tables) for (const cell of table.querySelectorAll('td:not(.empty)'))
      assert.equal(cell.dataset.label, table.rows[0]!.cells[cell.cellIndex]!.textContent);
    modal.querySelector<HTMLDetailsElement>('.usage-import')!.open = true;
    const pending = Promise.withResolvers<UsageReport>();
    api.pending = pending.promise;
    click('.usage-refresh');
    assert.ok(refresh.disabled);
    refresh.click();
    assert.equal(api.calls.filter(c => c.path === '/api/usage').length, 2);
    const next = report();
    next.generatedAt = second;
    next.gateway[0]!.requests = 18;
    pending.resolve(next);
    await flush();
    assert.equal(time.dateTime, second);
    assert.equal(modal.querySelector('table')!.rows[1]!.cells[2]!.textContent, '18');
    assert.equal(modal.querySelectorAll('table').length, 5);
    assert.ok(modal.querySelector('.usage-import[open]'));
    api.fault = (_, path) => path === '/api/usage' ? new ApiError('Offline', 503) : undefined;
    click('.usage-refresh');
    await flush();
    assert.equal(time.dateTime, second);
    assert.equal(modal.querySelector('table')!.rows[1]!.cells[2]!.textContent, '18');
    assert.ok(modal.querySelector('.form-error')!.textContent);
    assert.ok(!refresh.disabled);
    assert.ok(api.calls.every(c => c.method === 'GET'));
  });
}

test('a late usage response cannot restore a previous user’s report', async t => {
  const api = new UsageApi();
  const { root, app, click, flush } = await setup(t, api, undefined, '#view=usage');
  await flush();
  const oldDialog = root.querySelector<HTMLDialogElement>('.usage-dialog')!;
  const pending = Promise.withResolvers<UsageReport>();
  api.pending = pending.promise;
  click('.usage-refresh');
  api.state.user = { ...api.state.user, id: 'guest' };
  await app.refresh();
  assert.ok(!oldDialog.isConnected);
  pending.resolve({ ...report(), generatedAt: second });
  await flush();
  assert.equal(root.querySelector('.usage-dialog'), null);
  assert.equal(oldDialog.querySelector('time')!.dateTime, first);
});

test('usage rejects another cookie owner even before the next bootstrap', async t => {
  const api = new UsageApi();
  const { root, click, flush } = await setup(t, api, undefined, '#view=usage');
  await flush();
  const oldDialog = root.querySelector<HTMLDialogElement>('.usage-dialog')!;
  api.usage = { ...report(), actorId: 'u2', generatedAt: second };
  api.state.user = { ...api.state.user, id: 'u2', name: 'New operator' };
  click('.usage-refresh');
  await flush();
  assert.ok(!oldDialog.isConnected);
  assert.equal(oldDialog.querySelector('time')!.dateTime, first);
  assert.equal(root.querySelector('#wb-profile-menu .wb-profile-name')!.textContent, 'New operator');
});
