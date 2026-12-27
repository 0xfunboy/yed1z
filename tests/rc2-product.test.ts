import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Account, ChatMessageAction, Conversation, Evidence, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';
import { GatewayClient, apiPath, boundedJson } from '../vscode/src/client.ts';
import { compileContext } from '../src/context.ts';
import type { Completion } from '../src/orchestrator.ts';
import type { InferenceRequest } from '../src/adapters/types.ts';
import type { ConversationDraft } from '../src/session-types.ts';
import { hash, now } from '../src/util.ts';
import { ApiError, createBrowserApi, createNativeApi, type ClientApi } from '../web/api.ts';
import { DraftSync } from '../web/drafts.ts';
import { mountApp } from '../web/app.ts';
import { lifecycleJournal } from '../src/lifecycle-journal.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
async function fixture(t: test.TestContext, complete?: Completion) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-rc2-product-'));
    const app = new Application({ directory, config: { ...defaultConfig(), port: 0, nodes: [], links: [], resourceGroups: [], providers: [], targets: [], defaultEmbeddingProviderId: undefined }, complete });
    const owner = app.store.createUser('Funboy', 'operator'), colleague = app.store.createUser('Cooper', 'operator'), viewer = app.store.createUser('Viewer', 'viewer');
    const project = app.store.put<Project>('project', { id: 'p', name: 'AIR3 RC2', description: '', ownerId: owner.user.id, memberIds: [colleague.user.id, viewer.user.id], routes: {}, verifyRecipeIds: [], createdAt: now(), updatedAt: now() });
    const conversation = app.store.put<Conversation>('conversation', { id: 'c', projectId: project.id, ownerId: owner.user.id, title: 'RC2 context', createdAt: now(), updatedAt: now(), messages: [{ id: 'm1', role: 'user', text: 'Keep RC1 unchanged.', createdAt: now() }] });
    const port = await app.listen(), baseUrl = `http://127.0.0.1:${port}`;
    t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
    const request = async (method: string, route: string, body?: unknown, token = owner.token) => {
        const response = await fetch(baseUrl + route, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        return { status: response.status, data: await response.json() as any };
    };
    return { app, project, conversation, owner, colleague, viewer, request, baseUrl };
}
function run(ownerId: string, projectId: string, number: number): Run {
    const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, number)).toISOString();
    return { id: 'r' + String(number).padStart(4, '0'), projectId, ownerId, conversationId: 'c', sourceMessageId: 'm1', goal: 'Verify RC2', routeId: 'fixture-route', mode: 'chat', status: 'succeeded', phase: 'complete', tasks: [], iteration: 0, maxIterations: 1, maxParallel: 1, budget: { maxModelCalls: 1, callsUsed: 1, maxOutputTokens: 500, outputTokensUsed: 10 }, permissions: { write: false, commands: false, deploy: false }, createdAt, updatedAt: createdAt };
}
const eventually = async (check: () => boolean, timeout = 3000) => { const end = Date.now() + timeout; while (!check()) { if (Date.now() > end) throw new Error('UI state not reached'); await new Promise(resolve => setTimeout(resolve, 5)); } };

function browser(t: test.TestContext, f: Awaited<ReturnType<typeof fixture>>, token: string, native = false, urlSuffix = '') {
    const dom = new JSDOM('<!doctype html><html lang="it"><body><div id="root"></div></body></html>', { url: f.baseUrl + '/control' + urlSuffix, pretendToBeVisual: true });
    const win = dom.window;
    win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    win.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new win.Event('close')); };
    win.fetch = (uri: string, init: RequestInit) => fetch(new URL(uri, f.baseUrl), { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + token } });
    win.EventSource = class { onopen: unknown; onmessage: unknown; onerror: unknown; close() {} };
    let api: ClientApi;
    const pending = new Set<Promise<void>>();
    if (!native) api = createBrowserApi(win);
    else api = createNativeApi(win, { postMessage(value: any) {
        if (value.type !== 'api') return;
        const request = f.request(value.method, value.path, value.body, token).then(result => {
            win.dispatchEvent(new win.MessageEvent('message', { data: { type: 'api.result', id: value.id, ok: result.status < 400, status: result.status, data: result.data } }));
        }).finally(() => pending.delete(request));
        pending.add(request);
    } });
    t.after(() => { api.dispose?.(); dom.window.close(); });
    return { dom, win, api, settle: async () => { while (pending.size) await Promise.all(pending); } };
}

test('HTTP history reports bootstrap truncation and loads old runs, evidence and dossier with owner ACL', async t => {
    const f = await fixture(t);
    f.app.store.transaction(() => {
        for (let i = 0; i < 205; i++) {
            const r = run(f.owner.user.id, 'p', i); f.app.store.put('run', r);
            for (let j = 0; j < 5; j++) f.app.store.put<Evidence & { ownerId: string }>('evidence', { id: `e-${i}-${j}`, ownerId: f.owner.user.id, projectId: 'p', runId: r.id, kind: 'test', title: 'Test', ok: true, output: 'Observed success', createdAt: r.createdAt });
        }
    });
    const bootstrap = (await f.request('GET', '/api/bootstrap')).data;
    assert.equal(bootstrap.runs.length, 200); assert.equal(bootstrap.history.runs.total, 205); assert.equal(bootstrap.history.runs.hasMore, true);
    assert.equal(bootstrap.evidence.length, 1000); assert.equal(bootstrap.history.evidence.total, 1025);
    assert(!bootstrap.runs.some((r: Run) => r.id === 'r0000'));
    const next = await f.request('GET', '/api/runs?cursor=' + encodeURIComponent(bootstrap.history.runs.nextCursor));
    assert.equal(next.status, 200); assert.equal(next.data.items.length, 5); assert.equal(next.data.items.at(-1).id, 'r0000');
    assert.equal((await f.request('GET', '/api/runs/r0000')).data.sourceMessageId, 'm1');
    assert.equal((await f.request('GET', '/api/evidence/e-0-0')).data.output, 'Observed success');
    const dossier = (await f.request('GET', '/api/runs/r0000/dossier')).data;
    assert.equal(dossier.run.id, 'r0000'); assert.equal(dossier.evidence.total, 5);
    assert.equal((await f.request('GET', '/api/runs/r0000', undefined, f.colleague.token)).status, 404);
    assert.equal((await f.request('GET', '/api/evidence/e-0-0', undefined, f.viewer.token)).status, 404);
    assert.equal((await f.request('GET', '/api/runs?limit=0')).status, 400);
    assert.equal((await f.request('GET', '/api/runs?projectId=p&cursor=' + encodeURIComponent(bootstrap.history.runs.nextCursor))).status, 400);
});

test('multi-day history fits the editor, pages through every receipt and opens old actions in both clients', async t => {
    const f = await fixture(t), ownerId = f.owner.user.id, r = run(ownerId, 'p', 0);
    const actions: ChatMessageAction[] = [];
    const output = 'è'.repeat(63_999) + '!';
    f.app.store.transaction(() => {
        for (let i = 0; i < 134; i++) {
            const id = 'receipt-' + String(i).padStart(3, '0');
            const terminal = {command:'npm test',cwd:'.',exitCode:0,output:'Test passed',outputTruncated:false};
            const title = i === 1 ? 'run_command' : 'read_file';
            const proof = { id, ownerId, projectId:'p', runId:r.id, taskId:'task', kind:'tool', title, ok:true, createdAt:r.createdAt,
                ...(i === 1 ? {output:terminal.output, details:{execution:[{terminal}]}} : {output}) };
            f.app.store.put('evidence',proof);
            actions.push({id:'step-' + i, title, status:'succeeded', evidenceId:id, ...(i === 1
                ? {invocation:'run_command(executable="npm", …)',terminal}
                : {invocation:'read_file(path="sample.ts")',output:output.slice(0,2048),outputTruncated:true})});
        }
        actions.splice(2, 0, {title:'read_file',status:'succeeded',invocation:'read_file(path="legacy.ts")',output:'Historical output'});
        r.tasks = [{ id:'task',runId:r.id,label:'Task',role:'primary',routeId:r.routeId,instruction:'',dependencies:[],status:'succeeded',
            attempt:1, evidenceIds:actions.flatMap(action => action.evidenceId ?? []),actions }];
        f.app.store.put('run',r);
        f.app.store.put('conversation',{...f.conversation,messages:[...f.conversation.messages,
            {id:'m2',role:'assistant',runId:r.id,status:'complete',text:'Done',actions,createdAt:now()}]});
    });
    const client = new GatewayClient(f.baseUrl,f.owner.token);
    const get = async (path:string) => {
        const response = await client.request('GET',path,undefined,AbortSignal.timeout(10_000));
        assert.equal(response.status,200);
        return await boundedJson(response) as any;
    };
    const bootstrap = await get('/api/bootstrap?threads=index&limit=1');
    let page = {...bootstrap.history.evidence,items:bootstrap.evidence};
    assert.ok(page.hasMore && page.nextCursor);
    const seen: string[] = [];
    for (;;) {
        assert.equal(page.total,134);
        assert.ok(page.items.length > 0 && seen.length < page.total);
        seen.push(...page.items.map((proof:Evidence) => proof.id));
        assert.equal(page.hasMore,!!page.nextCursor);
        if (!page.nextCursor) break;
        page = await get('/api/evidence?limit=1000&cursor=' + page.nextCursor);
    }
    assert.deepEqual(seen, r.tasks[0]!.evidenceIds.slice().reverse());
    const chat = await get('/api/conversations/c/window');
    for (const projected of [bootstrap.runs[0].tasks[0].actions,chat.messages.at(-1).actions]) {
        assert.equal(projected.length,actions.length);
        assert.equal(projected[0].output,undefined);
        assert.equal(projected[1].terminal.output,undefined);
        assert.equal(projected[1].terminal.command,'npm test');
        assert.equal(projected[2].output,'Historical output');
        assert.equal(projected.at(-1).output,actions.at(-1)!.output);
    }
    for (const native of [false,true]) {
        const web = browser(t,f,f.owner.token,native,'#project=p&view=control&conversation=c');
        const root = web.win.document.getElementById('root'), app = mountApp(root,web.api);
        try {
            await app.ready;
            await eventually(() => !!root.querySelector('[data-message-id="m2"] details.trace-tool'));
            const cards = root.querySelectorAll('[data-message-id="m2"] details.trace-tool');
            assert.equal(cards.length,actions.length);
            for (const i of [0,1]) {
                cards[i].open = true;
                await eventually(() => !!cards[i].querySelector('.trace-output'));
                assert.equal(cards[i].querySelector('.trace-output').textContent,i === 1 ? 'Test passed' : output);
            }
        } finally { app.dispose(); }
    }
    assert.deepEqual(f.app.store.require<Run>('run',r.id).tasks[0]!.actions,actions);
    assert.deepEqual(f.app.store.require<Conversation>('conversation','c').messages.at(-1)!.actions,actions);
});

test('multi-day history stays reachable when an existing turn grows past the page boundary', async t => {
    const f = await fixture(t);
    const latest = run(f.owner.user.id,'p',1);
    f.app.store.put<Run>('run',{...run(f.owner.user.id,'p',0),mode:'mission'});
    f.app.store.put('run',latest);
    const {win,api} = browser(t,f,f.owner.token,false,'#project=p&view=journey&conversation=c');
    // Exercise the paged activity view, not the separate team timeline.
    const request = api.request.bind(api);
    api.request = async <T>(method:string,url:string,body?:unknown) => {
        const response = await request<T>(method,url,body);
        if (url.startsWith('/api/bootstrap')) Object.assign(response as object,{workbenchFeatures:{}});
        return response;
    };
    const root = win.document.getElementById('root'), app = mountApp(root,api);
    try {
        await app.ready;
        await eventually(() => !!root.querySelector('#journey-run-r0000'));
        latest.tasks = [{ id:'task',runId:latest.id,label:'Task',role:'primary',routeId:latest.routeId,instruction:'',dependencies:[],
            status:'succeeded',attempt:1,evidenceIds:[],output:'x'.repeat(6 * 1024 * 1024) }];
        f.app.store.put('run',latest);
        await app.refresh();
        const more = [...root.querySelectorAll('button')].find(button => button.textContent === 'Carica attività precedenti');
        assert.ok(more);
        more.click();
        await eventually(() => !!root.querySelector('#journey-run-r0000'));
        assert.equal(root.querySelectorAll('#journey-run-r0000').length,1);
    } finally { app.dispose(); }
});

test('a run larger than the page budget is delivered once between its neighbors', async t => {
    const f = await fixture(t);
    for (let i = 0; i < 3; i++) {
        const r = run(f.owner.user.id,'p',i);
        if (i === 1) r.tasks = [{ id:'task',runId:r.id,label:'Task',role:'primary',routeId:r.routeId,instruction:'',dependencies:[],
            status:'succeeded',attempt:1,evidenceIds:[],output:'x'.repeat(6 * 1024 * 1024) }];
        f.app.store.put('run',r);
    }
    const first = f.app.store.listRuns(f.owner.user);
    assert.equal(first.total,3);
    assert.deepEqual(first.items.map(item => item.id),['r0002']);
    assert.ok(first.hasMore && first.nextCursor);
    const second = f.app.store.listRuns(f.owner.user,{cursor:first.nextCursor});
    assert.deepEqual(second.items.map(item => item.id),['r0001']);
    assert.equal(second.items[0]!.tasks[0]!.output!.length,6 * 1024 * 1024);
    assert.ok(second.hasMore && second.nextCursor);
    const third = f.app.store.listRuns(f.owner.user,{cursor:second.nextCursor});
    assert.deepEqual(third.items.map(item => item.id),['r0000']);
    assert.equal(third.total,3);
    assert.equal(third.hasMore,false);
    assert.equal(third.nextCursor,null);
});

test('active and resumable chats outside the history page keep their controls, order and ACL', async t => {
    const f = await fixture(t);
    f.app.store.transaction(() => {
        for (let i=0; i<215; i++) {
            const r = run(i === 14 ? f.colleague.user.id : f.owner.user.id,'p',i);
            if (i < 15) {
                r.status = i === 0 ? 'executing' : 'interrupted';
                r.phase = 'chat';
            }
            if (i > 0) r.conversationId = 'c' + i;
            f.app.store.put('run',r);
        }
    });
    f.app.store.put('approval',{id:'offpage',runId:'r0000',projectId:'p',ownerId:f.owner.user.id,
        status:'pending',kind:'write',title:'Off page',detail:'file',createdAt:now(),expiresAt:new Date(Date.now()+60_000).toISOString()});
    const snapshot = (await f.request('GET','/api/bootstrap?threads=index&selected=c')).data;
    assert.deepEqual(snapshot.approvalThreads,[{runId:'r0000',conversationId:'c'}]);
    assert.equal(snapshot.runs.length,200);
    assert.equal(snapshot.history.runs.total,214);
    const {openIds,nextCursor} = snapshot.history.runs;
    assert.equal(openIds.length,12);
    assert.equal(openIds[0],'r0000');
    assert.ok(!openIds.includes('r0014'));
    const next = (await f.request('GET','/api/runs?cursor=' + nextCursor)).data;
    assert.equal(next.items.length,14);
    assert.equal(next.items.at(-1).id,'r0000');
    assert.ok(openIds.every((id:string) => next.items.some((r:Run)=>r.id === id)));
    for (const native of [false,true]) {
        const {win,api,settle} = browser(t,f,f.owner.token,native,'#project=p&view=control&conversation=c');
        const root = win.document.getElementById('root'), app = mountApp(root,api);
        try {
            await app.ready;
            await eventually(() => !!root.querySelector('[data-message-id="m1"]') && root.querySelector('#stop')?.hidden === false);
        } finally { app.dispose(); await settle(); }
    }
});

test('HTTP checkpoints require CAS and context manifests expose exact prompts only explicitly to their owner', async t => {
    const f = await fixture(t);
    assert.equal((await f.request('PUT', '/api/conversations/c/checkpoint', { objective: 'Current objective' })).status, 400);
    const saved = await f.request('PUT', '/api/conversations/c/checkpoint', { objective: 'Finish RC2 only', constraints: ['Keep RC1 unchanged'], expectedRevision: 0 });
    assert.equal(saved.status, 200); assert.equal(saved.data.revision, 1);
    assert.equal((await f.request('PUT', '/api/conversations/c/checkpoint', { objective: 'Stale overwrite', expectedRevision: 0 })).status, 409);
    assert.equal((await f.request('GET', '/api/conversations/c/checkpoint?revision=1')).data.objective, 'Finish RC2 only');
    assert.equal((await f.request('GET', '/api/conversations/c/checkpoint', undefined, f.colleague.token)).status, 404);
    const r = run(f.owner.user.id, 'p', 0);
    r.tasks = [{ id: 'task', runId: r.id, label: 'Task', role: 'primary', routeId: 'fixture-route', instruction: '', dependencies: [], status: 'succeeded', attempt: 1, evidenceIds: [] }];
    f.app.store.put('run', r);
    const compiled = compileContext({ project: f.project, goal: 'Current PRIVATE_REQUEST', instructions: 'System', history: f.conversation.messages, memories: [], retrieved: [], checkpoint: saved.data });
    f.app.store.recordContextManifest(f.owner.user, { runId: r.id, taskId: 'task', routeId: 'fixture-route', report: compiled.report, messages: compiled.messages });
    const normal = (await f.request('GET', '/api/runs/r0000/context')).data;
    assert.equal(normal[0].assembledMessages, undefined);
    assert.equal(normal[0].promptDigest, hash(JSON.stringify(compiled.messages)));
    const detail = (await f.request('GET', '/api/runs/r0000/context?includeMessages=true')).data;
    assert(detail[0].assembledMessages.some((message: any) => message.content.includes('PRIVATE_REQUEST')));
    assert.equal((await f.request('GET', '/api/runs/r0000/context?includeMessages=true', undefined, f.colleague.token)).status, 404);
});

test('HTTP historical citations return approved old revision and viewer search cannot start indexers or agents', async t => {
    const f = await fixture(t);
    const note = f.app.knowledge.addMemory(f.owner.user, 'p', { title: 'Prior release', content: 'The module requires cobalt integration tests.', kind: 'method', scope: 'project' });
    f.app.knowledge.updateMemory(f.owner.user, note.id, { status: 'approved' });
    const found = await f.request('POST', '/api/projects/p/knowledge/search', { query: 'cobalt' }, f.viewer.token);
    assert.equal(found.status, 200);
    const citation = found.data.results[0].citation;
    f.app.knowledge.updateMemory(f.owner.user, note.id, { title: 'Current release title' });
    const uri = `/api/projects/p/knowledge/sources/${note.id}?revision=${citation.revision}&hash=${citation.sourceHash}`;
    assert.equal((await f.request('GET', uri, undefined, f.viewer.token)).status, 409);
    const historical = await f.request('GET', uri + '&historical=true', undefined, f.viewer.token);
    assert.equal(historical.status, 200); assert.equal(historical.data.source.title, 'Prior release'); assert.equal(historical.data.historical, true);
    assert.equal((await f.request('POST', '/api/projects/p/reindex', {}, f.viewer.token)).status, 403);
    assert.equal((await f.request('POST', '/api/conversations/c/messages', { text: 'Implement this', mode: 'mission' }, f.viewer.token)).status, 403);
    f.app.knowledge.updateMemory(f.owner.user, note.id, { scope: 'private' });
    assert.equal((await f.request('GET', uri + '&historical=true', undefined, f.viewer.token)).status, 404);
});

test('web and VSCode clients share navigation and drafts; CAS preserves both concurrent unsent texts', async t => {
    const f = await fixture(t), web = browser(t, f, f.owner.token), editor = browser(t, f, f.owner.token, true);
    await web.api.request('PATCH', '/api/me/position', { projectId: 'p', conversationId: 'c', view: 'knowledge' });
    assert.equal((await editor.api.request<any>('GET', '/api/me/position')).view, 'knowledge');
    const key = 'p/c', changesWeb: string[] = [], changesEditor: string[] = [], conflicts: ConversationDraft[] = [];
    const webDraft = new DraftSync(web.api, (_key, value) => changesWeb.push(value.text), (_key, remote) => conflicts.push(remote));
    const editorDraft = new DraftSync(editor.api, (_key, value) => changesEditor.push(value.text), (_key, remote) => conflicts.push(remote));
    t.after(() => { webDraft.dispose(); editorDraft.dispose(); });
    await Promise.all([webDraft.load(key), editorDraft.load(key)]);
    webDraft.change(key, { text: 'Web: update AIR3 RC2', attachmentIds: [], routeId: '' }); await webDraft.save(key);
    editorDraft.change(key, { text: 'VSCode: keep the Polar module on RC1', attachmentIds: [], routeId: '' }); await editorDraft.save(key);
    assert.equal(conflicts.length, 1); assert.equal(conflicts[0].text, 'Web: update AIR3 RC2');
    assert(!changesEditor.includes('Web: update AIR3 RC2'), 'A conflicting remote draft must not replace local input.');
    assert.equal((await web.api.request<ConversationDraft>('GET', '/api/projects/p/drafts/c')).text, 'Web: update AIR3 RC2');
    await editorDraft.resolve(key, conflicts[0], true);
    const final = await web.api.request<ConversationDraft>('GET', '/api/projects/p/drafts/c');
    assert.equal(final.revision, 2); assert.equal(final.text, 'VSCode: keep the Polar module on RC1');
    assert.equal((await f.request('GET', '/api/projects/p/drafts/c', undefined, f.colleague.token)).status, 404);
    assert.equal((await f.request('GET', '/api/me/position', undefined, f.colleague.token)).data, null);
});

test('a long-window draft survives web to editor handoff before a route is selected', async t => {
    const f = await fixture(t);
    const text = '\u0001'.repeat(1_000_000); // Six bytes per UTF-16 unit on the JSON wire.
    const url = '/api/projects/p/drafts/new';
    const save = (value: string, expectedRevision: number) => f.request('PUT', url, { text: value, routeId: '', attachmentIds: [], expectedRevision });
    assert.equal((await save(text, 0)).status, 200);
    assert.equal((await f.request('GET', url)).data.text, text);
    assert.equal((await save(text + '!', 1)).status, 400);
    assert.equal((await f.request('GET', url)).data.revision, 1);
});

test('a delayed initial draft read cannot overwrite a newer successful local save', async t => {
    const f = await fixture(t), web = browser(t, f, f.owner.token);
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; }), start = new Promise<void>(resolve => { entered = resolve; });
    let reads = 0;
    const delayed: ClientApi = { ...web.api, async request<T>(method: string, uri: string, body?: unknown): Promise<T> {
        const value = await web.api.request<T>(method, uri, body);
        if (method === 'GET' && ++reads === 1) { entered(); await gate; }
        return value;
    } };
    let visible = '';
    const sync = new DraftSync(delayed, (_key, draft) => { visible = draft.text; }, () => {});
    t.after(() => { release(); sync.dispose(); });
    const pending = sync.load('p/c'); await start;
    visible = 'New local draft'; sync.change('p/c', { text: visible, attachmentIds: [], routeId: '' });
    await sync.save('p/c'); release(); await pending;
    assert.equal(visible, 'New local draft');
    assert.equal((await web.api.request<ConversationDraft>('GET', '/api/projects/p/drafts/c')).text, 'New local draft');
});

test('consuming a sent draft preserves a newer remote revision and edits made during an in-flight save', async t => {
    const f = await fixture(t), web = browser(t, f, f.owner.token), editor = browser(t, f, f.owner.token, true);
    const conflicts: ConversationDraft[] = [];
    const a = new DraftSync(web.api, () => {}, (_key, remote) => conflicts.push(remote)), b = new DraftSync(editor.api, () => {}, () => {});
    t.after(() => { a.dispose(); b.dispose(); });
    const sent = { text: 'Sent request', attachmentIds: [], routeId: '' };
    await a.load('p/c'); a.change('p/c', sent); await a.save('p/c');
    await b.load('p/c'); b.change('p/c', { ...sent, text: 'New request in the other window' }); await b.save('p/c');
    await a.consume('p/c', sent);
    assert.equal((await f.request('GET', '/api/projects/p/drafts/c')).data.text, 'New request in the other window');
    assert.equal(conflicts.at(-1)?.text, 'New request in the other window');

    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; }), start = new Promise<void>(resolve => { entered = resolve; });
    let delayed = true;
    const slowApi: ClientApi = { ...web.api, async request<T>(method: string, uri: string, body?: unknown): Promise<T> {
        const result = await web.api.request<T>(method, uri, body);
        if (method === 'PUT' && delayed) { delayed = false; entered(); await gate; }
        return result;
    } };
    const local = new DraftSync(slowApi, () => {}, () => {});
    t.after(() => { release(); local.dispose(); });
    await local.load('p/new'); local.change('p/new', sent);
    const writing = local.save('p/new'); await start;
    const consuming = local.consume('p/new', sent);
    local.change('p/new', { ...sent, text: 'Edited after send while the first save was pending' });
    release(); await Promise.all([writing, consuming]); await local.save('p/new');
    assert.equal((await f.request('GET', '/api/projects/p/drafts/new')).data.text, 'Edited after send while the first save was pending');
});

test('sending the first message consumes the persisted new-conversation draft', async t => {
    const f = await fixture(t);
    f.app.store.remove('conversation', 'c');
    const web = browser(t, f, f.owner.token, false, '#view=control&project=p'), root = web.win.document.getElementById('root'), ui = mountApp(root, web.api);
    t.after(() => ui.dispose()); await ui.ready;
    const input = root.querySelector('#message-input') as HTMLTextAreaElement;
    input.value = 'ciao'; input.dispatchEvent(new web.win.Event('input', { bubbles: true }));
    await eventually(() => f.app.store.all<ConversationDraft>('ui-draft').some(draft => draft.conversationId === 'new' && draft.text === 'ciao'));
    root.querySelector('#composer').dispatchEvent(new web.win.Event('submit', { bubbles: true, cancelable: true }));
    await eventually(() => f.app.store.all<Conversation>('conversation').some(conversation => conversation.messages.length === 2));
    await eventually(() => input.value === '');
    await new Promise(resolve => setTimeout(resolve, 600)); // Let the composer's 500 ms persistence debounce settle.
    assert.equal((await f.request('GET', '/api/projects/p/drafts/new')).data.text, '', 'The consumed draft must not reappear as an unsent request in another client.');
});

test('an identity change discovered during refresh clears the previous user draft before remote state arrives', async t => {
    const f = await fixture(t);
    f.app.store.remove('conversation', 'c');
    const web = browser(t, f, f.owner.token, false, '#view=control&project=p');
    let token = f.owner.token, release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    web.win.fetch = async (uri: string, init: RequestInit) => {
        if (token === f.colleague.token && String(uri).includes('/drafts/')) await gate;
        return fetch(new URL(uri, f.baseUrl), { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + token } });
    };
    const root = web.win.document.getElementById('root'), ui = mountApp(root, web.api);
    t.after(() => { release(); ui.dispose(); }); await ui.ready;
    const input = root.querySelector('#message-input') as HTMLTextAreaElement;
    input.value = 'PRIVATE_OWNER_DRAFT'; input.dispatchEvent(new web.win.Event('input', { bubbles: true }));
    await eventually(() => f.app.store.all<ConversationDraft>('ui-draft').some(draft => draft.text === 'PRIVATE_OWNER_DRAFT'));
    token = f.colleague.token; await ui.refresh();
    assert.equal(root.querySelector('#wb-profile-menu .wb-profile-name').textContent, 'Cooper');
    assert.equal(input.value, '', 'The new principal must not inherit drafts cached under project/conversation keys by the old principal.');
});

test('viewer DOM enables lexical search and historical source reading while keeping authoring disabled', async t => {
    const f = await fixture(t);
    const note = f.app.knowledge.addMemory(f.owner.user, 'p', { title: 'Shared method', content: 'Cobalt release instructions.', kind: 'method', scope: 'project' });
    f.app.knowledge.updateMemory(f.owner.user, note.id, { status: 'approved' });
    const view = browser(t, f, f.viewer.token, false, '#project=p&view=knowledge');
    const root = view.win.document.getElementById('root'), app = mountApp(root, view.api);
    t.after(() => app.dispose()); await app.ready;
    const button = (text: string) => Array.from(root.querySelectorAll('button')).find((item: any) => item.textContent?.trim() === text) as HTMLButtonElement | undefined;
    assert.equal(button('Aggiungi conoscenza')?.disabled, true);
    button('Cerca nel contesto')!.click();
    const input = root.querySelector('#memory-search') as HTMLInputElement; assert(input); input.value = 'cobalt';
    input.dispatchEvent(new view.win.Event('input', { bubbles: true }));
    assert.equal(button('Cerca')?.disabled, false);
    input.closest('form')!.dispatchEvent(new view.win.Event('submit', { bubbles: true, cancelable: true }));
    await eventually(() => !!button('Apri fonte citata'));
    f.app.knowledge.updateMemory(f.owner.user, note.id, { title: 'Revised title' });
    button('Apri fonte citata')!.click();
    await eventually(() => !!root.querySelector('dialog[open]'));
    assert(root.querySelector('dialog[open]')!.textContent.includes('Cobalt release instructions.'));
    assert(root.querySelector('dialog[open]')!.textContent.includes('revisione 2'));
});


test('real controller account failover repacks 60 turns for a smaller model and preserves per-route manifests', async t => {
    const observed: InferenceRequest[] = [];
    const f = await fixture(t, async request => {
        observed.push(request);
        if (request.connection.accountId === 'account-a') throw Object.assign(new Error('Fixture quota exhausted before output'), { status: 429 });
        request.onText('Torino; keep RC1 unchanged.');
        return { text: 'Torino; keep RC1 unchanged.', toolCalls: [], finishReason: 'stop', usage: { inputTokens: 10, outputTokens: 7 },
            metrics: { totalMs: 1, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } },
            quota: { state: 'unknown', observedAt: now(), source: 'unknown' } };
    });
    const stamp = now();
    f.app.store.put<Provider>('provider', { id: 'fixture-http', ownerId: f.owner.user.id, label: 'Fixture HTTP', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', nodeIds: [], resourceGroupIds: [], enabled: true, createdAt: stamp });
    for (const suffix of ['a', 'b']) {
        f.app.store.put<Account>('account', { id: 'account-' + suffix, providerId: 'fixture-http', ownerId: f.owner.user.id, label: 'Account ' + suffix, shared: false, hasSecret: false, status: 'ready' });
        f.app.store.put<ModelRoute>('model', { id: 'route-' + suffix, accountId: 'account-' + suffix, providerId: 'fixture-http', model: 'model-' + suffix, label: 'Model ' + suffix, nodeIds: [], resourceGroupIds: [], contextWindow: suffix === 'a' ? 65536 : 8192, maxOutputTokens: 512, capabilities: ['chat'], enabled: true });
    }
    f.conversation.messages = Array.from({ length: 60 }, (_, i) => [
        { id: 'old-user-' + i, role: 'user' as const, runId: 'old-run-' + i, text: i === 0 ? 'Original destination Milano.' : i === 59 ? 'Correction: Torino replaces Milano. Keep RC1 unchanged.' : 'Verify shared module ' + i, createdAt: stamp },
        { id: 'old-assistant-' + i, role: 'assistant' as const, runId: 'old-run-' + i, text: 'Earlier implementation observation. '.repeat(45), createdAt: stamp },
    ]).flat();
    f.app.store.put('conversation', f.conversation);
    const result = await f.request('POST', '/api/conversations/c/messages', { text: 'Qual è il vincolo attuale?', mode: 'chat', routeId: 'route-a', routing: { strategy: 'auto', fallbackRouteIds: ['route-b'], maxWaitMs: 1000 } });
    assert.equal(result.status, 202);
    await eventually(() => ['succeeded', 'failed'].includes(f.app.store.require<Run>('run', result.data.id).status));
    const completed = f.app.store.require<Run>('run', result.data.id);
    assert.equal(completed.status, 'succeeded', completed.error);
    assert.deepEqual(observed.map(request => request.connection.accountId), ['account-a', 'account-b']);
    for (const request of observed) assert(request.messages.some(message => typeof message.content === 'string' && message.content.includes('Torino replaces Milano')));
    const manifests = (await f.request('GET', '/api/runs/' + completed.id + '/context?includeMessages=true')).data;
    assert.deepEqual(manifests.map((manifest: any) => manifest.routeId), ['route-a', 'route-b']);
    assert.equal(manifests[0].report.coverage.totalMessages, 120);
    assert.equal(manifests[1].report.coverage.totalMessages, 120);
    assert(manifests[1].report.coverage.checkpointMessages > 0);
    const report = completed.tasks[0].context!;
    assert.equal(report.contextWindow, 8192);
    assert.equal(report.requestBudgetTokens, Math.floor(8192 * 0.85) - 512);
    assert(report.requestTokens! >= report.estimatedTokens && report.requestTokens! <= report.requestBudgetTokens!);
    assert.equal(completed.tasks[0].attempts?.[0].contextManifestIds?.length, 2);
    const canonical = (await f.request('GET', '/api/conversations/c')).data;
    assert.equal(canonical.messages.length, 122);
    assert.equal(canonical.messages[0].text, 'Original destination Milano.');
});

test('HTTP connection probes distinguish discovered catalogs from generation and account for isolated tool checks', async t => {
    const observed: InferenceRequest[] = [];
    const f = await fixture(t, async request => {
        observed.push(request);
        return {
            text: request.tools ? '' : 'OK',
            toolCalls: request.tools ? [{ id: 'echo', name: 'yed1z_probe_echo', arguments: '{"value":"ready"}' }] : [],
            finishReason: 'stop', usage: { inputTokens: 12, outputTokens: 3 },
            metrics: { totalMs: 2, sources: { usage: 'provider', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } },
            quota: { state: 'unknown', observedAt: now(), source: 'unknown' }
        };
    });
    const stamp = now();
    f.app.store.put<Provider>('provider', { id: 'probe-http', ownerId: f.owner.user.id, label: 'Probe HTTP', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', nodeIds: [], resourceGroupIds: [], enabled: true, createdAt: stamp });
    f.app.store.put<Account>('account', { id: 'probe-account', providerId: 'probe-http', ownerId: f.owner.user.id, label: 'Probe account', shared: false, hasSecret: false, status: 'ready' });
    f.app.store.put<ModelRoute>('model', { id: 'probe-model', accountId: 'probe-account', providerId: 'probe-http', model: 'probe', label: 'Probe model', nodeIds: [], resourceGroupIds: [], capabilities: ['chat', 'tools'], discoveryStatus: 'present', enabled: true });
    const initial = (await f.request('GET', '/api/bootstrap')).data.connectionHealth.find((item: any) => item.routeId === 'probe-model');
    assert.equal(initial.stage, 'catalog');
    assert.equal(initial.checks.chat.state, 'unknown');
    assert.equal(initial.checks.identity.state, 'unknown');
    assert.equal(initial.checks.tools.state, 'declared');
    assert.equal((await f.request('POST', '/api/models/probe-model/verify', {}, f.colleague.token)).status, 404);
    assert.equal((await f.request('POST', '/api/models/probe-model/verify', {}, f.viewer.token)).status, 403);
    assert.equal(observed.length, 0, 'Unauthorized probes must not consume inference.');
    const chat = await f.request('POST', '/api/models/probe-model/verify', {});
    assert.equal(chat.status, 200); assert.equal(chat.data.stage, 'chat'); assert.equal(chat.data.checks.tools.state, 'declared');
    const tool = await f.request('POST', '/api/models/probe-model/verify', { tools: true });
    assert.equal(tool.status, 200); assert.equal(tool.data.stage, 'tools'); assert.equal(tool.data.checks.cancellation.state, 'unknown');
    assert.deepEqual(observed[1].tools?.map(item => item.name), ['yed1z_probe_echo']);
    assert.equal(observed[1].model.maxOutputTokens, 128);
    assert.equal(f.app.store.all('run').length, 0);
    assert.equal(f.app.store.all('evidence').length, 0);
    assert.equal(f.app.store.all('approval').length, 0);
    assert.equal(f.app.store.require<Conversation>('conversation', 'c').messages.length, 1, 'A probe is not a hidden conversation or mission.');
    const usage = (await f.request('GET', '/api/usage')).data;
    assert.equal(usage.connectionChecks.length, 1);
    assert.equal(usage.connectionChecks[0].account, 'probe-account');
    assert.equal(usage.connectionChecks[0].requests, 2);
    assert.equal(usage.connectionChecks[0].inputTokens, 24);
    assert.equal(usage.connectionChecks[0].outputTokens, 6);
    assert.equal(usage.conversationTurns.length, 0); assert.equal(usage.missionCalls.length, 0);
    assert.equal((await f.request('GET', '/api/usage', undefined, f.colleague.token)).data.connectionChecks.length, 0);
});

test('HTTP lifecycle reconciliation requires an operator and positive executor-stop evidence', async t => {
    const f = await fixture(t), member = f.app.store.createUser('Member', 'member');
    const journal = lifecycleJournal(f.app.store);
    const operation = journal.begin({ ownerId: f.owner.user.id, providerId: 'fixture-provider', resources: ['group:dual-strix'], action: 'activate' });
    journal.uncertain(operation.id);
    const route = `/api/lifecycle/${operation.id}/reconcile`, input = { outcome: 'not_applied', note: 'Observed fixture executor stopped.', executorStopped: true };
    for (const token of [f.viewer.token, member.token]) {
        assert.equal((await f.request('GET', '/api/lifecycle', undefined, token)).status, 403);
        assert.equal((await f.request('POST', route, input, token)).status, 403);
    }
    const list = await f.request('GET', '/api/lifecycle');
    assert.equal(list.status, 200); assert.equal(list.data[0].id, operation.id); assert.equal(list.data[0].state, 'uncertain');
    const refused = await f.request('POST', route, { ...input, executorStopped: false });
    assert.equal(refused.status, 409);
    assert.equal(journal.list()[0].state, 'uncertain');
    const resolved = await f.request('POST', route, input);
    assert.equal(resolved.status, 200); assert.equal(resolved.data.state, 'not_applied');
    assert.equal(resolved.data.reconciliation.actorId, f.owner.user.id);
    assert.equal(resolved.data.reconciliation.executorStopped, true);
    assert.equal((await f.request('POST', route, input)).status, 409, 'Resolved lifecycle effects cannot be blindly reconciled again.');
});

test('coordinator recovery preserves deployment step provenance and makes unfinished steps uncertain once', async t => {
    const f = await fixture(t), startedAt = '2026-01-01T00:00:00.000Z';
    for (const [i, interrupted] of [false, true].entries()) {
        const current = run(f.owner.user.id, 'p', i);
        current.status = interrupted ? 'interrupted' : 'deploying';
        current.operations = [{ id: 'deploy-' + i, taskId: 'release', kind: 'deploy', label: 'Release', digest: 'fixture-digest', state: interrupted ? 'uncertain' : 'running', startedAt,
            steps: [
                { id: 'deploy:0:prepare', phase: 'deploy', recipeId: 'prepare', state: 'succeeded', startedAt, finishedAt: startedAt },
                { id: 'deploy:1:publish', phase: 'deploy', recipeId: 'publish', state: 'running', startedAt }
            ] }];
        f.app.store.put('run', current);
    }
    assert.equal(f.app.store.recover(), 2);
    for (let i = 0; i < 2; i++) {
        const current = f.app.store.require<Run>('run', 'r000' + i), operation = current.operations![0];
        assert.equal(current.status, 'interrupted'); assert.equal(operation.state, 'uncertain');
        assert.equal(operation.steps![0].state, 'succeeded');
        assert.deepEqual(operation.steps![1], { id: 'deploy:1:publish', phase: 'deploy', recipeId: 'publish', state: 'uncertain', startedAt });
    }
    assert.equal(f.app.store.recover(), 0, 'Repeated recovery must not generate a new event for the same uncertain step.');
});

test('message windows keep whole turns at the byte ceiling and resume at the exact cursor', async t => {
    const f = await fixture(t);
    const messages = Array.from({length:3},(_,i) => ({
        ...f.conversation.messages[0]!, id:'heavy-'+i, text:'界'.repeat(180_000)
    }));
    f.app.store.put('conversation',{...f.conversation,messages});
    for (let before = messages.length; before > 0; before--) {
        const reply = await f.request('GET','/api/conversations/c/window?before='+before);
        assert.equal(reply.status,200);
        assert.equal(reply.data.messageWindow.before,before-1);
        assert.equal(reply.data.messages.length,1);
        assert.equal(reply.data.messages[0].id,messages[before-1]!.id);
        assert.equal(reply.data.messages[0].text,messages[before-1]!.text);
    }
});

test('a byte-limited chat page fills exactly ten messages through the editor gateway without reading an eleventh', async t => {
    const f = await fixture(t);
    const client = new GatewayClient(f.baseUrl,f.owner.token);
    const messages = Array.from({length:24},(_,i) => ({
        ...f.conversation.messages[0]!, id:'item-'+i, text:i >= 22 ? '界'.repeat(180_000) : 'item '+i
    }));
    f.app.store.put('conversation',{...f.conversation,messages});
    const path = '/api/conversations/c/window';
    const get = async (suffix: string) => {
        const reply = await client.request('GET',path+suffix,undefined,AbortSignal.timeout(10_000));
        assert.equal(reply.status,200);
        return await boundedJson(reply) as Conversation;
    };
    const latest = await get('');
    assert.deepEqual(latest.messageWindow,{total:24,before:23});
    const rest = await get('?before=23&limit=9');
    assert.deepEqual(rest.messageWindow,{total:24,before:14});
    const ids = (chat: Conversation) => chat.messages.map(m => m.id);
    assert.deepEqual([...ids(rest),...ids(latest)],messages.slice(-10).map(m => m.id));
    assert.deepEqual(ids(await get('?before=14&limit=10')),messages.slice(4,14).map(m => m.id));
    assert.deepEqual(ids(await get('?before=4&limit=1')),['item-3']);
    assert.equal((await f.request('GET',path+'?before=23&limit=9',undefined,f.colleague.token)).status,404);
    for (const limit of ['0','11','-1','1.5','1e1','','9&limit=8','9&before=8']) {
        const route = path+'?before=23&limit='+limit;
        assert.throws(() => apiPath(route), /Parametri API/);
        assert.equal((await f.request('GET',route)).status,400);
    }
});

test('private chat index and cursor traverse 121 messages exactly once and immediately enforce membership', async t => {
    const f=await fixture(t);
    const messages=Array.from({length:121},(_,i)=>({...f.conversation.messages[0]!,id:'message-'+i,text:'record '+i+' '+ 'x'.repeat(1600)}));
    f.app.store.put('conversation',{...f.conversation,messages});
    const index=await f.request('GET','/api/bootstrap?threads=index');
    assert.equal(index.status,200);
    assert.equal(index.data.conversations[0].messageWindow.total,121);
    assert.deepEqual(index.data.conversations[0].messages,[]);
    assert.equal((await f.request('GET','/api/bootstrap')).data.conversations[0].messages.length,121);
    let before=121,ids:string[]=[];
    while(before>0) {
        const reply=await f.request('GET','/api/conversations/c/window?before='+before);
        assert.equal(reply.status,200);
        assert.equal(reply.data.messages.length, Math.min(10,before));
        assert.equal(reply.data.messageWindow.before,before-reply.data.messages.length);
        before=reply.data.messageWindow.before; ids=[...reply.data.messages.map((m:{id:string})=>m.id),...ids];
    }
    assert.deepEqual(ids,messages.map(m=>m.id));
    for(const actor of [f.viewer,f.colleague]) {
        assert.deepEqual((await f.request('GET','/api/bootstrap?threads=index',undefined,actor.token)).data.conversations,[]);
        assert.equal((await f.request('GET','/api/conversations/c/window',undefined,actor.token)).status,404);
    }
    assert.equal((await f.request('GET','/api/conversations/c/window?before=-5')).status,400);
    f.app.store.put('project',{...f.project,ownerId:f.colleague.user.id,memberIds:[]});
    assert.equal((await f.request('GET','/api/conversations/c/window')).status,404);
});

test('personal picker follows a private draft across Web and editor, old clients preserve it, reset is explicit',async t=>{
    const f=await fixture(t), web=browser(t,f,f.owner.token), editor=browser(t,f,f.owner.token,true);
    const route='/api/projects/p/drafts/c';
    const value={text:'nota',routeId:'',attachmentIds:[],routing:{strategy:'auto',fallbackRouteIds:[],preference:'ordered'},expectedRevision:0};
    const saved=await web.api.request<any>('PUT',route,value);
    assert.equal(saved.routing.strategy,'auto');
    assert.deepEqual((await editor.api.request<any>('GET',route)).routing,saved.routing);
    const older=await f.request('PUT',route,{text:'nota 2',attachmentIds:[],expectedRevision:saved.revision});
    assert.deepEqual(older.data.routing,saved.routing);
    const stale=await f.request('PUT',route,{...value,expectedRevision:0});assert.equal(stale.status,409);
    assert.equal((await f.request('GET',route,undefined,f.colleague.token)).status,404);
    const cleared=await editor.api.request<any>('PUT',route,{text:'nota 2',attachmentIds:[],routing:null,expectedRevision:older.data.revision});
    assert.equal(cleared.routing,undefined);
});

test('SQL chat index admits older selected threads independently of page size', async t=>{
    const f=await fixture(t);
    for(let i=0;i<32;i++) f.app.store.put('conversation',{...f.conversation,id:'t'+i,title:'Thread '+i,messages:[]});
    const page=await f.request('GET','/api/bootstrap?threads=index&limit=8');
    const first=page.data.conversations.map((c:Conversation)=>c.id);
    assert.equal(first.length,8);assert.equal(page.data.chatArchive.totals.p,33);
    const off=page.data.chatArchive.ids.find((id:string)=>!first.includes(id));
    const deep=await f.request('GET','/api/bootstrap?threads=index&limit=8&selected='+off);
    assert.equal(deep.data.conversations.length,9);
    assert.ok(deep.data.conversations.some((c:Conversation)=>c.id===off));
    const end=await f.request('GET','/api/bootstrap?threads=index&limit=40');
    assert.deepEqual(new Set(end.data.conversations.map((c:Conversation)=>c.id)),new Set(page.data.chatArchive.ids));
    assert.equal((await f.request('GET','/api/bootstrap?threads=index&limit=0')).status,400);
});
