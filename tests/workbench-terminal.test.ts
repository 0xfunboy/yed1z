import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { WorkbenchTerminalSession, WorkbenchTerminalSnapshot } from '../src/workbench-types.ts';
import { TerminalEmulator } from '../web/workbench/terminal-emulator.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

async function eventually(predicate: () => boolean | Promise<boolean>, description: string, timeoutMs = 7000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > until) throw new Error(description);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

async function setupTerminalServer(t: test.TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yed1z-term-test-'));
  const workspaceRoot = await mkdtemp(path.join(directory, 'work-'));
  await mkdir(path.join(workspaceRoot, 'sub'), { recursive: true });
  await mkdir(path.join(workspaceRoot, '.ssh'), { recursive: true });
  const config = defaultConfig();
  config.port = 0;
  config.telemetryIntervalMs = 300000;
  config.targets.push({ id: 'local', kind: 'local', nodeId: '01-test', workspaceRoot, commands: [] });
  const app = new Application({ directory, config });
  const admin = app.store.createUser('Admin', 'admin');
  const opA = app.store.createUser('Operator A', 'operator');
  const opB = app.store.createUser('Operator B', 'operator');
  const opReadOnly = app.store.createUser('Operator ReadOnly', 'operator');
  const member = app.store.createUser('Member', 'member');
  const viewer = app.store.createUser('Viewer', 'viewer');

  // Grant developer access to opA & opB, read-only browse to opReadOnly, member, viewer.
  const srv = app.workbench.list(admin.user).servers.find(s => s.id === 'configured:local')!;
  app.store.put('workbench-server', {
    ...srv,
    memberIds: [opReadOnly.user.id, member.user.id, viewer.user.id],
    developerIds: [opA.user.id, opB.user.id],
    updatedAt: new Date().toISOString(),
  });

  const port = await app.listen();
  const origin = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function api<T = Record<string, unknown>>(token: string, route: string, method = 'GET', body?: unknown) {
    const res = await fetch(origin + route, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: T;
    try { data = (text ? JSON.parse(text) : {}) as T; } catch { data = { raw: text } as unknown as T; }
    return { status: res.status, data };
  }

  return { app, origin, workspaceRoot, admin, opA, opB, opReadOnly, member, viewer, api };
}

test('TerminalEmulator parses ANSI SGR colors, cursor moves, line erasures, scrollback, and alternate screen', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="c"></div></body></html>');
  const term = new TerminalEmulator(40, 6);

  // Basic CR/LF & backspace
  term.write('abcd\bX\r\nsecond');
  assert.equal(term.renderTextLines()[0], 'abcX');
  assert.equal(term.renderTextLines()[1], 'second');

  // CSI cursor move + erase to end of line
  term.write('\x1b[1;3H\x1b[K');
  assert.equal(term.renderTextLines()[0], 'ab');

  // SGR red color rendering into DOM
  term.write('\x1b[2;1H\x1b[31mERR\x1b[0m');
  const host = dom.window.document.querySelector('#c')!;
  term.renderInto(host, dom.window.document, true);
  const redSpan = [...host.querySelectorAll('span')].find(s => s.textContent === 'ERR');
  assert.ok(redSpan);
  assert.ok(redSpan.style.color);

  // Scrollback retention
  for (let i = 0; i < 12; i++) term.write(`\r\nline-${i}`);
  const withScrollback = term.renderTextLines(true).join('\n');
  assert.match(withScrollback, /line-0/);
  assert.match(withScrollback, /line-11/);

  // Alternate screen preserves main buffer and restores it on exit
  term.write('\x1b[?1049hALT_VIEW');
  assert.match(term.renderTextLines().join('\n'), /ALT_VIEW/);
  term.write('\x1b[?1049l');
  assert.doesNotMatch(term.renderTextLines().join('\n'), /ALT_VIEW/);
  assert.match(term.renderTextLines().join('\n'), /line-11/);
  dom.window.close();
});

test('parallel warm starts reuse one authorized PTY without merging manual opens, folders or owners', async t => {
  const f = await setupTerminalServer(t);
  const route = '/api/workbench/servers/configured%3Alocal/terminals';
  const open = async (token: string, body: object = { reuse:true }) => {
    const result = await f.api<WorkbenchTerminalSession>(token,route,'POST',body);
    assert.equal(result.status,201);
    return result.data.id;
  };
  assert.equal((await f.api(f.opReadOnly.token,route,'POST',{reuse:true})).status,403);
  const [first, second] = await Promise.all([open(f.opA.token),open(f.opA.token)]);
  assert.ok(first);
  assert.equal(first,second);
  const child = await open(f.opA.token,{reuse:true,path:path.join(f.workspaceRoot,'sub')});
  const manual = await open(f.opA.token,{});
  const other = await open(f.opB.token);
  assert.equal(new Set([first, child, manual, other]).size,4);
  const command = await f.api(f.opA.token,'/api/workbench/terminals/'+first+'/input','POST',{data:'pwd\n'});
  assert.ok(command.status<300);
  const extra = await open(f.opA.token,{});
  const fifth = await open(f.opA.token,{});
  const list = await f.api<{sessions:WorkbenchTerminalSession[]}>(f.opA.token,'/api/workbench/terminals');
  assert.deepEqual(new Set(list.data.sessions.map(item=>item.id)),new Set([first,manual,extra,fifth]));
  assert.equal((await f.api(f.opA.token,route,'POST',{})).status,429);
  for (const id of [first,manual,extra,fifth,other]) {
    assert.equal((await f.api(id===other ? f.opB.token : f.opA.token, '/api/workbench/terminals/'+id, 'DELETE')).status,200);
  }
});

test('terminal API enforces operator ACLs, path boundaries, SSE owner isolation, and full local PTY lifecycle', async t => {
  const f = await setupTerminalServer(t);
  const openRoute = '/api/workbench/servers/configured%3Alocal/terminals';

  // Non-operators and read-only operators (without developerIds) cannot open terminals
  assert.equal((await f.api(f.member.token, '/api/workbench/terminals')).status, 403);
  assert.equal((await f.api(f.viewer.token, '/api/workbench/terminals')).status, 403);
  assert.equal((await f.api(f.member.token, openRoute, 'POST', {})).status, 403);
  assert.equal((await f.api(f.viewer.token, openRoute, 'POST', {})).status, 403);
  assert.equal((await f.api(f.opReadOnly.token, openRoute, 'POST', {})).status, 403);

  // Path traversal & protected .ssh directory are blocked
  const traversal = await f.api(f.opA.token, openRoute, 'POST', { path: path.join(f.workspaceRoot, '..', 'outside') });
  assert.ok([403, 404].includes(traversal.status));
  const protectedRes = await f.api(f.opA.token, openRoute, 'POST', { path: path.join(f.workspaceRoot, '.ssh') });
  assert.equal(protectedRes.status, 403);

  // Subscribe SSE as opA, opB, and guest to verify strict terminal.* owner scoping
  const sseStream = async (token?: string) => {
    const ctrl = new AbortController();
    const collected: Array<{ type: string; payload: string }> = [];
    const res = await fetch(`${f.origin}/api/events`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: ctrl.signal,
    });
    assert.equal(res.status, 200);
    void (async () => {
      if (!res.body) return;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buffer = '';
      let currentData = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += dec.decode(value, { stream: true });
        let nl = buffer.indexOf('\n');
        while (nl !== -1) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (line === '') {
            if (currentData) {
              try {
                const parsed = JSON.parse(currentData) as { type?: string };
                if (parsed.type) collected.push({ type: parsed.type, payload: currentData });
              } catch { /* ignore heartbeat/comment */ }
            }
            currentData = '';
          } else if (line.startsWith('data: ')) {
            currentData += line.slice(6);
          }
          nl = buffer.indexOf('\n');
        }
      }
    })().catch(() => {});
    t.after(() => ctrl.abort());
    return collected;
  };

  const opAEvents = await sseStream(f.opA.token);
  const opBEvents = await sseStream(f.opB.token);
  const guestEvents = await sseStream();

  // Open real local PTY in subdirectory `sub`
  const opened = await f.api<WorkbenchTerminalSession>(f.opA.token, openRoute, 'POST', {
    path: path.join(f.workspaceRoot, 'sub'),
    cols: 90,
    rows: 24,
  });
  assert.equal(opened.status, 201);
  const termId = opened.data.id;
  assert.equal(opened.data.cwd, path.join(f.workspaceRoot, 'sub'));
  assert.equal(opened.data.cols, 90);
  assert.equal(opened.data.rows, 24);
  assert.equal(opened.data.status, 'running');

  // List sessions shows only owner's session
  const listA = await f.api<{ sessions: WorkbenchTerminalSession[] }>(f.opA.token, '/api/workbench/terminals');
  assert.equal(listA.status, 200);
  assert.equal(listA.data.sessions.length, 1);
  const listB = await f.api<{ sessions: WorkbenchTerminalSession[] }>(f.opB.token, '/api/workbench/terminals');
  assert.equal(listB.status, 200);
  assert.equal(listB.data.sessions.length, 0);

  // Cross-user isolation: opB gets 404 on every endpoint for opA's session
  assert.equal((await f.api(f.opB.token, `/api/workbench/terminals/${termId}`)).status, 404);
  assert.equal((await f.api(f.opB.token, `/api/workbench/terminals/${termId}/input`, 'POST', { data: 'id\r' })).status, 404);
  assert.equal((await f.api(f.opB.token, `/api/workbench/terminals/${termId}/resize`, 'POST', { cols: 80, rows: 20 })).status, 404);
  assert.equal((await f.api(f.opB.token, `/api/workbench/terminals/${termId}`, 'DELETE')).status, 404);

  // Write command and verify PTY output & pwd
  const inputRes = await f.api(f.opA.token, `/api/workbench/terminals/${termId}/input`, 'POST', { data: 'pwd && echo READY_PTY_OK\r' });
  assert.equal(inputRes.status, 200);

  let lastSnap: WorkbenchTerminalSnapshot | undefined;
  await eventually(async () => {
    const res = await f.api<WorkbenchTerminalSnapshot>(f.opA.token, `/api/workbench/terminals/${termId}`);
    assert.equal(res.status, 200);
    lastSnap = res.data;
    return res.data.buffer.includes('READY_PTY_OK') && res.data.buffer.includes(path.join(f.workspaceRoot, 'sub'));
  }, 'PTY did not echo cwd and marker');
  assert.ok(lastSnap);

  // Resize updates session dimensions
  const resized = await f.api<WorkbenchTerminalSession>(f.opA.token, `/api/workbench/terminals/${termId}/resize`, 'POST', { cols: 120, rows: 40 });
  assert.equal(resized.status, 200);
  assert.equal(resized.data.cols, 120);
  assert.equal(resized.data.rows, 40);

  // Owner received terminal.output on SSE; opB and guest received zero terminal.* events
  await eventually(() => opAEvents.some(e => e.type === 'terminal.output' && e.payload.includes('READY_PTY_OK')), 'Owner SSE missing terminal.output');
  assert.equal(opBEvents.some(e => e.type.startsWith('terminal.')), false);
  assert.equal(guestEvents.some(e => e.type.startsWith('terminal.')), false);

  // Downgrading opA to member immediately blocks access even on their existing session
  f.app.store.put('user', { ...f.opA.user, role: 'member' });
  assert.equal((await f.api(f.opA.token, `/api/workbench/terminals/${termId}`)).status, 403);
  assert.equal((await f.api(f.opA.token, `/api/workbench/terminals/${termId}/input`, 'POST', { data: 'echo nope\r' })).status, 403);
  assert.equal((await f.api(f.opA.token, `/api/workbench/terminals/${termId}/resize`, 'POST', { cols: 80, rows: 24 })).status, 403);
  assert.equal((await f.api(f.opA.token, `/api/workbench/terminals/${termId}`, 'DELETE')).status, 403);

  // Restore opA and close terminal cleanly
  f.app.store.put('user', { ...f.opA.user, role: 'operator' });
  const closed = await f.api(f.opA.token, `/api/workbench/terminals/${termId}`, 'DELETE');
  assert.equal(closed.status, 200);
  assert.equal((await f.api(f.opA.token, `/api/workbench/terminals/${termId}`)).status, 404);
});

test('server root terminal still opens when another user owns a legacy private project in a child folder, while direct access to that folder is denied', async t => {
  const f = await setupTerminalServer(t);
  await mkdir(path.join(f.workspaceRoot, 'sub', 'private-prj'), { recursive: true });
  const nowIso = new Date().toISOString();
  f.app.store.put('project', {
    id: 'prj_private_child',
    ownerId: f.opB.user.id,
    memberIds: [],
    name: 'Private child',
    description: '',
    targetId: 'local',
    workspace: 'sub/private-prj',
    routes: {},
    verifyRecipeIds: [],
    visibility: 'private',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const openRoute = '/api/workbench/servers/configured%3Alocal/terminals';
  const direct = await f.api(f.opA.token, openRoute, 'POST', { path: path.join(f.workspaceRoot, 'sub', 'private-prj') });
  assert.ok([403, 404].includes(direct.status));

  const rootOpen = await f.api<WorkbenchTerminalSession>(f.opA.token, openRoute, 'POST', {});
  assert.equal(rootOpen.status, 201);
  assert.equal(rootOpen.data.cwd, f.workspaceRoot);
  assert.equal((await f.api(f.opA.token, `/api/workbench/terminals/${rootOpen.data.id}`, 'DELETE')).status, 200);
});
