import test from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {mkdtemp, mkdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Application} from '../src/server.ts';
import {defaultConfig, type Config} from '../src/config.ts';
import type {Completion} from '../src/orchestrator.ts';
import type {Project, Run} from '../src/contracts.ts';
import {hash, id, now} from '../src/util.ts';
import {machineFingerprint} from '../src/execution/workbench-fs.ts';

async function fixture(t: test.TestContext, complete?: Completion) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-http-rc5-'));
    const workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    const config: Config = {...defaultConfig(), port:0, telemetryIntervalMs:300_000, nodes:[], links:[],
        resourceGroups:[{id:'gpu', label:'Fixture GPU', nodeIds:[], capacity:1}],
        providers:[{id:'fixture', label:'Fixture', kind:'openai-compatible', baseUrl:'http://127.0.0.1:1/v1',
            enabled:true, nodeIds:[], resourceGroupIds:['gpu'], models:[{model:'vision', label:'Vision', capabilities:['chat','tools','vision'], contextWindow:8192}]}],
        targets:[{id:'local',nodeId:'fixture',kind:'local',workspaceRoot:workspace,commands:[],deployments:[]}]};
    const app = new Application({directory:path.join(root,'state'), config, complete});
    const owner = app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const route = app.catalog.models(owner.user)[0];
    const project: Project = {id:id('prj'),ownerId:owner.user.id,memberIds:[],name:'Canary',description:'Test',workspace:'.',
        targetId:'local',routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()};
    app.store.put('project',project);
    const port = await app.listen();
    t.after(async () => {await app.close(); await rm(root,{recursive:true,force:true});});
    const url = 'http://127.0.0.1:'+port;
    const headers = {Authorization:'Bearer '+owner.token,'Content-Type':'application/json'};
    return {app,owner,route,project,url,headers};
}

for (const kind of ['key','session'] as const) {
    test(`revoking an active SSE ${kind} stops private frames without waiting for reconnect`, {timeout:6000}, async t => {
        const f = await fixture(t);
        const token = kind === 'session' ? f.app.store.session(f.owner.user) : f.owner.token;
        const headers = kind === 'session' ? {Cookie:'yed1z_session='+token} : {Authorization:'Bearer '+token};
        const stop = new AbortController();
        const stream = await fetch(f.url+'/api/events',{headers,signal:stop.signal});
        const reader = stream.body!.getReader();
        t.after(() => {stop.abort();});
        assert.match(new TextDecoder().decode((await reader.read()).value),/: connected/);
        f.app.store.db.prepare('DELETE FROM auth WHERE hash=?').run(hash(token));
        f.app.store.emit({ownerId:f.owner.user.id,type:'account.private',text:'must-never-arrive-after-revocation'});
        const next = await reader.read();
        assert.equal(next.done,true,'revoked stream must close before forwarding more private events');
        assert.equal(next.value,undefined);
    });
}

test('a slow JSON upload uses the current role before creating a conversation', {timeout:6000}, async t => {
    const f = await fixture(t);
    const authenticated = Promise.withResolvers<void>();
    const original = f.app.guestOrUser.bind(f.app);
    t.mock.method(f.app,'guestOrUser',(req) => {const result=original(req); authenticated.resolve(); return result;});
    const completed = Promise.withResolvers<{status:number;body:string}>();
    const req = httpRequest(f.url+'/api/conversations',{method:'POST',headers:{...f.headers,'Transfer-Encoding':'chunked'}}, res => {
        let body='';res.setEncoding('utf8');res.on('data',part=>body+=part);res.on('end',()=>completed.resolve({status:res.statusCode!,body}));
    });
    req.on('error',completed.reject);
    t.after(()=>req.destroy());
    req.write('{"projectId":');
    await authenticated.promise;
    f.app.store.put('user',{...f.owner.user,role:'viewer'});
    req.end(JSON.stringify(f.project.id)+',"title":"not permitted"}');
    const response = await completed.promise;
    assert.equal(response.status,403,response.body);
    assert.equal(f.app.store.all('conversation').length,0);
});

test('editor turns cannot start work on another host, and text chat retains the same project', async t => {
    const f = await fixture(t, async () => ({text:'Text only',toolCalls:[],
        metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}}}));
    const root = f.app.config.targets[0].workspaceRoot;
    await mkdir(path.join(root, 'checkout'));
    f.project.workspace = 'checkout';
    f.project.verifyRecipeIds = ['test-fixture'];
    f.app.store.put('project', f.project);
    const post = (route:string, body:unknown) => fetch(f.url + route, {method:'POST',headers:f.headers,body:JSON.stringify(body)});
    const conversation = await (await post('/api/conversations',{projectId:f.project.id})).json();
    const messages = `/api/conversations/${conversation.id}/messages`;
    const editor = { path: path.join(root,'checkout'), machineIdentity: await machineFingerprint() };
    const observed = await (await post('/api/workbench/editor',{editor})).json();
    assert.equal(observed.projectId,f.project.id);
    const wrong = {...editor,machineIdentity:'machine-sha256:'+'1'.repeat(64)};
    assert.deepEqual(await (await post('/api/workbench/editor',{editor:wrong,discover:true})).json(),{editor:wrong});
    const folderUrl = `/api/projects/${f.project.id}/workspace/editor`;
    const folder = await post(folderUrl, {machineIdentity:editor.machineIdentity,path:root});
    assert.equal(folder.status, 200);
    assert.deepEqual(await folder.json(), {path:editor.path}, 'The coordinator supplies the registered path.');
    const differentHost = await post(folderUrl, {machineIdentity:wrong.machineIdentity});
    assert.equal(differentHost.status, 409);
    assert.equal((await differentHost.json()).code, 'EDITOR_WORKSPACE_MISMATCH');
    const reject = await post(messages,{text:'Puoi cambiare il file di configurazione?',editorScope:wrong});
    assert.equal(reject.status,409);
    assert.equal((await reject.json()).code,'EDITOR_WORKSPACE_REQUIRED');
    const siblingRoot=path.join(path.dirname(root),'other-machine');
    await mkdir(siblingRoot);
    f.app.config.targets.push({...f.app.config.targets[0]!,id:'another-target',nodeId:'other',workspaceRoot:siblingRoot});
    const crossTarget=await post(messages,{text:'Crea una cartella qui.',mode:'mission',editorScope:{...editor,path:siblingRoot}});
    assert.equal(crossTarget.status,409);
    assert.equal((await crossTarget.json()).code,'EDITOR_WORKSPACE_REQUIRED');
    assert.equal(f.app.store.all('run').length,0);
    const chat = await post(messages,{text:'Che cosa ne pensi dello stile del codice?',mode:'chat',editorScope:wrong});
    assert.equal(chat.status,202);
    const textRun = await chat.json();
    assert.equal(textRun.projectId,f.project.id);
    assert.equal(textRun.spec.targetId,undefined);
    assert.equal(textRun.spec.editorWorkspace,undefined);
    const mission = await post(messages,{text:'Puoi cambiare il file di configurazione?',editorScope:editor});
    assert.equal(mission.status,202);
    const run = await mission.json();
    assert.equal(run.mode,'mission');
    assert.equal(run.spec.targetId,'local');
    assert.equal(run.spec.workspace,'checkout');
    assert.equal(run.spec.editorWorkspace.path,editor.path);
    assert.match(run.spec.editorWorkspace.directoryIdentity,/^[a-f0-9]{64}$/);
    assert.equal(f.app.store.require<Project>('project',f.project.id).workspace,'checkout');
});

test('a matching editor folder retains its configured terminal recipe even without mission verification', async t => {
    const f = await fixture(t, async () => ({text:'Done',toolCalls:[],
        metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}}}));
    const target = f.app.config.targets[0];
    const checkout = path.join(target.workspaceRoot, 'checkout');
    await mkdir(checkout);
    target.commands.push({id:'location-fixture',label:'Read fixture workdir',argv:[process.execPath,'-e','console.log(process.cwd())']});
    f.project.workspace = 'checkout';
    f.app.store.put('project', f.project);
    const post = (route:string, body:unknown) => fetch(f.url + route, {method:'POST',headers:f.headers,body:JSON.stringify(body)});
    const conversation = await (await post('/api/conversations',{projectId:f.project.id})).json();
    const response = await post(`/api/conversations/${conversation.id}/messages`, {
        text:'Esegui il comando location-fixture', editorScope:{path:checkout,machineIdentity:await machineFingerprint()}, permissions:{commands:true},
    });
    const run = await response.json() as Run;
    assert.equal(response.status,202,JSON.stringify(run));
    assert.deepEqual(run.spec?.terminal,{kind:'recipe',recipeId:'location-fixture',timeoutMs:90_000});
    assert.equal(run.spec?.editorWorkspace?.path,checkout);
    assert.equal(run.spec?.editorWorkspace?.windowRoot,undefined);
    assert.equal(run.spec?.workspace,'checkout');
    let completed = f.app.store.require<Run>('run',run.id);
    for (let attempt=0; attempt<100 && !['succeeded','failed'].includes(completed.status); attempt++) {
        await delay(10);
        completed = f.app.store.require<Run>('run',run.id);
    }
    assert.equal(completed.status,'succeeded',completed.phase);
    assert.equal(completed.tasks[0]?.actions?.[0]?.terminal?.output.trim(),checkout);
});

test('revoking an API key while queued prevents activation and inference', {timeout:6000}, async t => {
    let calls=0, activations=0;
    const f = await fixture(t,async () => {calls++; throw new Error('must not dispatch');});
    t.mock.method(f.app.catalog,'activate',async () => {activations++;});
    const release = await f.app.scheduler.acquire(['gpu'],new AbortController().signal);
    const response = fetch(f.url+'/v1/chat/completions',{method:'POST',headers:f.headers,
        body:JSON.stringify({model:f.route.id,messages:[{role:'user',content:'hello'}]})});
    for(let i=0;i<100 && !f.app.scheduler.queue.length;i++) await delay(5);
    assert.ok(f.app.scheduler.queue.length,'request entered the real scheduler queue');
    f.app.store.db.prepare('DELETE FROM auth WHERE hash=?').run(hash(f.owner.token));
    release();
    const actual = await response;
    assert.equal(actual.status,401,await actual.text());
    assert.equal(activations,0);
    assert.equal(calls,0);
    assert.equal(f.app.scheduler.inspect(['gpu']).activeCount,0);
});

test('a vision engine failure preserves visual intent by default instead of silently dropping images', {timeout:6000}, async t => {
    let calls=0;
    const f = await fixture(t,async request => {
        calls++;
        if(request.messages.some(message=>message.contentParts?.some(part=>part.type==='image_url')))
            throw Object.assign(new Error('stable prefix is not a token boundary'),{status:500});
        return {text:'I guessed without seeing the image',toolCalls:[],metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}}};
    });
    const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const response = await fetch(f.url+'/v1/chat/completions',{method:'POST',headers:f.headers,
        body:JSON.stringify({model:f.route.id,messages:[{role:'user',content:[{type:'text',text:'What is in this screenshot?'},{type:'image_url',image_url:{url:png}}]}]})});
    assert.equal(response.status,502);
    const body=await response.json();
    assert.equal(body.code,'VISION_CONTEXT_REJECTED');
    assert.equal(calls,1);
    assert.equal(f.app.store.replay(f.owner.user.id).filter(event=>event.type==='inference.vision_degraded').length,0);
});

test('a key revoked during buffered inference cannot receive the completed answer', {timeout:6000}, async t => {
    const entered=Promise.withResolvers<void>(), finish=Promise.withResolvers<void>();
    const f=await fixture(t,async () => {
        entered.resolve(); await finish.promise;
        return {text:'private buffered answer',toolCalls:[],metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}}};
    });
    const pending=fetch(f.url+'/v1/chat/completions',{method:'POST',headers:f.headers,
        body:JSON.stringify({model:f.route.id,messages:[{role:'user',content:'hello'}]})});
    await entered.promise;
    f.app.store.db.prepare('DELETE FROM auth WHERE hash=?').run(hash(f.owner.token));
    finish.resolve();
    const response=await pending, text=await response.text();
    assert.equal(response.status,401,text);
    assert.ok(!text.includes('private buffered answer'));
    assert.equal(f.app.scheduler.inspect(['gpu']).activeCount,0);
});

test('capability verification rechecks its key after queueing and releases the unused reservation', {timeout:6000}, async t => {
    let calls=0,activations=0;
    const f=await fixture(t,async () => {
        calls++;
        return {text:'OK',toolCalls:[],metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}}};
    });
    t.mock.method(f.app.catalog,'activate',async()=>{activations++;});
    const release=await f.app.scheduler.acquire(['gpu'],new AbortController().signal);
    const pending=fetch(f.url+'/api/models/'+f.route.id+'/verify',{method:'POST',headers:f.headers,body:'{}'});
    for(let i=0;i<100 && !f.app.scheduler.queue.length;i++)await delay(5);
    assert.ok(f.app.scheduler.queue.length);
    f.app.store.db.prepare('DELETE FROM auth WHERE hash=?').run(hash(f.owner.token));
    release();
    const response=await pending;
    assert.equal(response.status,401,await response.text());
    assert.equal(activations,0);assert.equal(calls,0);
    assert.equal(f.app.scheduler.inspect(['gpu']).activeCount,0);
});

test('a successful capability probe may consume the last credit without discarding its result', {timeout:6000}, async t => {
    const f=await fixture(t,async () => ({text:'OK',toolCalls:[],
        quota:{state:'limited',source:'provider-headers',observedAt:now(),remainingRequests:0,
            requestResetAt:new Date(Date.now()+60_000).toISOString(),retryAfterMs:60_000},
        metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}}}));
    const response=await fetch(f.url+'/api/models/'+f.route.id+'/verify',{method:'POST',headers:f.headers,body:'{}'});
    assert.equal(response.status,200,await response.clone().text());
    const account=f.app.store.require<{status:string;quota:{remainingRequests:number}}>('account',f.route.accountId);
    assert.equal(account.status,'cooldown');
    assert.equal(account.quota.remainingRequests,0);
    assert.equal(f.app.scheduler.inspect(['gpu']).activeCount,0);
});
