import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defaultConfig } from '../src/config.ts';
import type { Bootstrap, Conversation, HistoryPage, Project, RunEvent } from '../src/contracts.ts';
import { Application } from '../src/server.ts';
import { now } from '../src/util.ts';

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-refresh-'));
    const app = new Application({directory, config: {
        ...defaultConfig(), port: 0, publicDashboard: true, telemetryIntervalMs: 300_000,
        nodes: [], targets: [], links: [], resourceGroups: [],
        defaultMissionPlanner: {providerId: 'local', model: 'planner'},
        providers: [{
            id: 'local', label: 'Local', kind: 'openai-compatible', tag: 'local', baseUrl: 'http://127.0.0.1:1/v1',
            nodeIds: [], resourceGroupIds: [], enabled: true,
            models: [{model: 'planner', label: 'Planner', capabilities: ['chat', 'tools']}]
        }]
    }});
    t.after(async () => {
        app.server.closeAllConnections();
        await app.close();
        await rm(directory, {recursive: true, force: true});
    });
    const owner = app.store.createUser('Owner', 'operator'), other = app.store.createUser('Other', 'operator');
    app.config.inferenceTeamUserIds = [owner.user.id];
    app.catalog.seed(owner.user);
    const [route] = app.catalog.models(owner.user);
    assert.ok(route);
    const base = 'http://127.0.0.1:' + await app.listen();
    const get = async (endpoint: string, token: string) => {
        const response = await fetch(base + endpoint, {headers: {Authorization: 'Bearer ' + token}});
        assert.equal(response.status, 200);
        return response;
    };
    return {app, owner, other, route, get, base};
}

test('bootstrap projects one fresh catalog for health, team and both availability views of the current user', async t => {
    const {app, owner, other, route, get} = await fixture(t);
    const models = t.mock.method(app.catalog, 'models');
    const bootstrap = async (token: string) => await (await get('/api/bootstrap?threads=index', token)).json() as Bootstrap;
    const first = await bootstrap(owner.token);
    assert.equal(first.defaultMissionPlannerRouteId, route.id);
    assert.deepEqual(first.connectionHealth?.map(entry => entry.routeId), [route.id]);
    assert.deepEqual(first.routeAvailability?.map(entry => entry.routeId), [route.id]);
    assert.deepEqual(first.interactiveRouteAvailability?.map(entry => entry.routeId), [route.id]);
    const second = await bootstrap(other.token);
    assert.deepEqual(second.models, []);
    assert.deepEqual(second.connectionHealth, []);
    assert.deepEqual(second.routeAvailability, []);
    assert.deepEqual(second.interactiveRouteAvailability, []);
    app.store.put('model', {...route, enabled: false});
    const updated = await bootstrap(owner.token);
    assert.equal(updated.models[0].enabled, false);
    assert.equal(updated.defaultMissionPlannerRouteId, undefined);
    assert.deepEqual(models.mock.calls.map(call => call.arguments[0].id), [owner.user.id, other.user.id, owner.user.id]);
});

test('history resolves a full page of personal model preferences once, skipping empty and pinned pages', async t => {
    const {app, owner, route, get} = await fixture(t);
    const ownerId = owner.user.id, createdAt = now(), updatedAt = createdAt;
    const project = app.store.put<Project>('project', {id: 'history', ownerId, createdAt, updatedAt,
        name: 'History', description: '', memberIds: [], verifyRecipeIds: [], routes: {}});
    for (let i = 0; i < 25; i++) {
        app.store.put<Conversation>('conversation', {
            id: 'history-' + i, ownerId, createdAt, updatedAt, projectId: project.id, messages: [],
            routeId: route.id, title: i ? 'Automatic ' + i : 'Pinned', accountSelection: i ? 'same-model' : 'pinned'
        });
    }
    const models = t.mock.method(app.catalog, 'models');
    const page = async (q: string) => await (await get('/api/conversations?projectId=history&q=' + q, owner.token)).json() as HistoryPage<Conversation>;
    const automatic = await page('Automatic');
    assert.equal(automatic.items.length, 24);
    assert.ok(automatic.items.every(chat => chat.routeId === route.id));
    assert.equal((await page('Pinned')).items[0].routeId, route.id);
    assert.deepEqual((await page('Absent')).items, []);
    assert.equal(models.mock.callCount(), 1);
});

test('only connected accounts receive fresh telemetry and routing projections, including public streams', async t => {
    const {app, owner, get, base} = await fixture(t);
    const models = t.mock.method(app.catalog, 'models');
    const events: string[] = [];
    app.store.events.on('event', (event: RunEvent) => {
        if (event.type === 'telemetry' || event.type === 'routing.updated') events.push(event.type + '/' + event.ownerId);
    });
    const broadcast = (ids: string[]) => {
        models.mock.resetCalls();
        events.length = 0;
        app.broadcastTelemetry();
        app.broadcastRouting();
        assert.deepEqual(events, ['telemetry', 'routing.updated'].flatMap(type => ids.map(id => type + '/' + id)));
        assert.deepEqual(models.mock.calls.map(call => call.arguments[0].id), ids.includes(owner.user.id) ? [owner.user.id, owner.user.id] : []);
    };
    broadcast([]);
    const stream = await get('/api/events', owner.token);
    broadcast([owner.user.id]);
    const guest = await fetch(base + '/api/events');
    assert.equal(guest.status, 200);
    broadcast([owner.user.id, 'guest']);
    const closed = once([...app.streams.get(owner.user.id)!][0], 'close', {signal: AbortSignal.timeout(3000)});
    await stream.body!.cancel();
    await closed;
    broadcast(['guest']);
    await guest.body!.cancel();
});

test('editor file context verifies only the current personal scope without rebuilding bootstrap or returning messages', async t => {
    const {app,owner,other,base} = await fixture(t);
    const createdAt = now(), ownerId = owner.user.id;
    const project = app.store.put<Project>('project',{id:'demo',ownerId,memberIds:[other.user.id],name:'Demo',description:'Private',
        createdAt,updatedAt:createdAt,verifyRecipeIds:[],routes:{},editorFolder:{path:'/demo',host:'test',deviceRoot:true}});
    app.store.put<Conversation>('conversation',{id:'thread',projectId:project.id,ownerId,createdAt,updatedAt:createdAt,
        title:'Do not return this',messages:[{id:'m',role:'assistant',createdAt,text:'x'.repeat(100000)}]});
    const bootstrap = t.mock.method(app,'bootstrap');
    const read = (token:string,key='thread',editor=true)=>fetch(base+'/api/conversations/'+key+'/file-context',{
        headers:{Authorization:'Bearer '+token,...(editor ? {'X-Client-App':'yed1z-vscode'} : {})},
    });
    const first = await read(owner.token);
    assert.equal(first.status,200);
    assert.match(first.headers.get('cache-control')!,/no-store/);
    const data = await first.json();
    assert.deepEqual(data.conversations,[{id:'thread',projectId:'demo',ownerId}]);
    assert.deepEqual(data.projects,[{id:'demo',ownerId,editorFolder:project.editorFolder}]);
    assert.ok(JSON.stringify(data).length<700);
    assert.equal((await read(owner.token,'thread',false)).status,403);
    for(const response of [await read(other.token),await read(owner.token,'removed')]) {
        assert.equal(response.status,404);
        assert.equal((await response.json()).code,'CHAT_NOT_FOUND');
    }
    app.store.put('project',{...project,editorFolder:{...project.editorFolder,path:'/new'}});
    assert.equal((await (await read(owner.token)).json()).projects[0].editorFolder.path,'/new');
    app.store.put('project',{...project,ownerId:other.user.id,memberIds:[]});
    assert.equal((await read(owner.token)).status,404);
    assert.equal(bootstrap.mock.callCount(),0);
});

test('large chat refreshes negotiate gzip without changing access, data or cache policy', async t => {
    const {app, owner, other, base} = await fixture(t);
    const createdAt = now();
    const description = 'Example text with accents èàö. '.repeat(1300);
    app.store.put<Project>('project', {id:'private', ownerId: owner.user.id, createdAt, updatedAt:createdAt,
        name:'Example', description, memberIds:[], verifyRecipeIds:[], routes:{}});
    for (const [encoding, expected] of [['gzip, deflate', 'gzip'], ['gzip;q=0.5', 'gzip'], ['gzip;q=0.000, br', null], ['identity', null]] as const) {
        const response = await fetch(base+'/api/bootstrap?threads=index', {
            headers:{Authorization:'Bearer '+owner.token, 'Accept-Encoding':encoding}
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-encoding'), expected);
        assert.match(response.headers.get('vary')!, /Accept-Encoding/iu);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal((await response.json() as Bootstrap).projects.find(p=>p.id==='private')?.description, description);
    }
    const limited = await fetch(base+'/api/bootstrap?threads=index',{headers:{Authorization:'Bearer '+other.token}});
    assert.equal((await limited.json() as Bootstrap).projects.some(p=>p.id==='private'), false);
});
