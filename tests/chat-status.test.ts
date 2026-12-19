import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Application} from '../src/server.ts';
import {defaultConfig, type Config} from '../src/config.ts';
import type {Account,Conversation,ModelRoute,Project,Provider,Run} from '../src/contracts.ts';
import type {ChatQuotaStatus,ChatStatus} from '../src/chat-status-types.ts';
import {quotaBucketIds} from '../src/subscription-usage.ts';
import {RouteRouter} from '../src/routing.ts';
import {id,now} from '../src/util.ts';

const endpoint='/api/chat-status';
const empty={mine:[],mineQueued:[],positions:[],others:0,queued:0,gateway:0,gatewayQueued:0};
const shifted=(ms:number)=>new Date(Date.now()+ms).toISOString();

async function eventually(check:()=>boolean) {
    const until=Date.now()+4000;
    while (!check()) {
        assert.ok(Date.now()<until,'Expected a coordinator admission or release.');
        await delay(10);
    }
}
async function fixture(t:test.TestContext) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-chat-status-'));
    const config:Config={...defaultConfig(),port:0,telemetryIntervalMs:300000,publicDashboard:true,
        nodes:[{id:'one',label:'One',kind:'server',host:'127.0.0.1',capabilities:['inference']}], links:[],targets:[],
        resourceGroups:[{id:'memory',label:'GPU',nodeIds:['one'],capacity:1}],
        providers:['first','second','cloud'].map(name=>({
            id:name,label:name,enabled:true,kind:'openai-compatible',tag:name==='cloud'?'cloud':'local',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:name==='first'?['one']:[],
            resourceGroupIds:name==='second'?['memory']:[],sharedAccount:name!=='cloud',
            models:[{model:name+'-model',label:name,aliases:[name+'-alias'],capabilities:['chat','tools'],contextWindow:32768}]
        }))};
    let calls=0;
    const chat=Promise.withResolvers<void>(), gateway=Promise.withResolvers<void>();
    const app=new Application({directory,config,complete:async request=>{
        calls++;
        if (request.messages.some(m=>m.content==='private-api-payload')) await gateway.promise;
        else await chat.promise;
        request.onText('ok');
        return {text:'ok',toolCalls:[],usage:{inputTokens:10,outputTokens:2},
            quota:{state:'unknown',source:'unknown',observedAt:now()},
            metrics:{totalMs:2,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
    }});
    t.after(async()=>{chat.resolve();gateway.resolve();await app.close();await rm(directory,{force:true,recursive:true});});
    const owner=app.store.createUser('Owner','admin'), other=app.store.createUser('Another person','operator');
    app.catalog.seed(owner.user);
    const routes=Object.fromEntries(app.catalog.models(owner.user).map(r=>[r.providerId,r])) as Record<string,ModelRoute>;
    const origin='http://127.0.0.1:'+await app.listen();
    const request=(url:string,actor=owner,body?:unknown)=>fetch(origin+url,{method:body?'POST':'GET',
        headers:{Authorization:'Bearer '+actor.token,'Content-Type':'application/json'},
        ...(body && {body:JSON.stringify(body)})});
    const status=async(actor=owner)=>{
        const result=await request(endpoint,actor);
        assert.equal(result.status,200);
        assert.equal(result.headers.get('cache-control'),'no-store');
        return await result.json() as ChatStatus;
    };
    const send=async(actor=owner,route=routes.first)=>{
        const project:Project={id:id('prj'),name:'Private project',description:'Private description',ownerId:actor.user.id,
            memberIds:[],routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()};
        app.store.put('project',project);
        const opened=await request('/api/conversations',actor,{projectId:project.id});
        assert.equal(opened.status,201);
        const conversation=await opened.json() as Conversation;
        const accepted=await request('/api/conversations/'+conversation.id+'/messages',actor,{
            text:'private-chat-payload',mode:'chat',routeId:route.id,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}});
        assert.equal(accepted.status,202);
        return await accepted.json() as Run;
    };
    return {app,origin,owner,other,status,routes,request,send,chat,gateway,calls:()=>calls};
}

test('status reads only authorized accounts and observed windows without launching or repairing a profile',async t=>{
    const f=await fixture(t);
    const {app,owner,other,routes}=f;
    const db=app.store.db;
    const reset=shifted(3600000), weekly=shifted(86400000), old=shifted(-600000);
    const provider=app.store.require<Provider>('provider','cloud');
    const cloud=app.store.require<Account>('account',routes.cloud.accountId);
    app.store.put<Provider>('provider',{...provider,kind:'codex',env:{PRIVATE:'never-publish'}});
    app.store.put<Account>('account',{...cloud,quota:{observedAt:now(),source:'provider',observationSource:'official-runtime',
        windows:[{label:'Plan',windowMinutes:300,usedPercent:0,resetAt:reset},
            {label:'Plan',windowMinutes:10080,usedPercent:71.5,resetAt:weekly,observedAt:old}]}});
    app.store.put<Provider>('provider',{...provider,id:'offline',kind:'antigravity',enabled:false,command:'no-command'});
    app.store.put<Account>('account',{...cloud,id:'offline-account',providerId:'offline',accessPolicy:undefined,status:'error'});
    app.store.put<Account>('account',{...cloud,id:'last-week',quota:{observedAt:old,source:'provider',remainingRequests:6,requestResetAt:weekly}});
    app.store.put<Account>('account',{...cloud,id:'removed-account',removedAt:now()});
    app.store.put<ModelRoute>('model',{...routes.cloud,id:'archived',archived:true});
    const before=db.prepare('SELECT total_changes() AS n').get()!.n;
    const reply=await f.status();
    assert.equal(db.prepare('SELECT total_changes() AS n').get()!.n,before);
    assert.equal(f.calls(),0);
    const account=reply.accounts.find(a=>a.id===cloud.id)!;
    assert.equal(account.kind,'codex');
    assert.equal(account.quotaFresh,true);
    assert.deepEqual(account.quota?.windows?.map(w=>[w.windowMinutes,w.usedPercent,w.resetAt,w.observedAt]),[
        [300,0,reset,undefined],[10080,71.5,weekly,old]]);
    const offline=reply.accounts.find(a=>a.id==='offline-account')!;
    assert.equal(offline.quota,undefined);assert.equal(offline.status,'error');assert.equal(offline.enabled,false);
    assert.equal(reply.accounts.find(a=>a.id==='last-week')?.quotaFresh,false);
    assert.equal(reply.accounts.find(a=>a.id==='last-week')?.quota?.remainingRequests,6);
    assert.doesNotMatch(JSON.stringify(reply),/never-publish|no-command|127\.0\.0\.1|removed-account|archived|ownerId|hasSecret/);
    const team=await f.status(other);
    assert.ok(team.models.some(m=>m.id===routes.first.id));
    assert.ok(!team.accounts.some(a=>a.id===cloud.id));
    assert.doesNotMatch(JSON.stringify(team),/last-week|offline-account|cloud-model/);
    assert.equal((await fetch(f.origin+endpoint)).status,401);
    const session=app.store.session(owner.user);
    const fromWeb=await fetch(f.origin+endpoint,{headers:{Cookie:'yed1z_session='+session}});
    assert.deepEqual((await fromWeb.json() as ChatStatus).accounts,reply.accounts);
});

test('composer quotas reuse a single authorized account sample without a model call or activity scan',async t=>{
    const f=await fixture(t);
    const {app,routes,owner,other}=f;
    const cloud=app.store.require<Account>('account',routes.cloud.accountId);
    const provider=app.store.require<Provider>('provider','cloud');
    app.store.put<Provider>('provider',{...provider,kind:'antigravity',env:{PRIVATE:'never-publish'}});
    app.store.put<Account>('account',{...cloud,status:'ready',quota:{observedAt:now(),source:'provider',observationSource:'official-runtime',
        windows:[{label:'Gemini 5h',bucketId:'antigravity-gemini',windowMinutes:300,usedPercent:0},
            {label:'Gemini weekly',bucketId:'antigravity-gemini',windowMinutes:10080,usedPercent:71.5},
            {label:'3p 5h',bucketId:'antigravity-third-party',windowMinutes:300,usedPercent:100}]}});
    const route={...routes.cloud,model:'gemini-4-neon',enabled:true};
    app.store.put<ModelRoute>('model',route);
    for (const model of ['gemini-4-carbon','gpt-oss-120b-medium','claude-opus-5-5','unknown'])
        app.store.put<ModelRoute>('model',{...route,id:model,model});
    app.store.put<ModelRoute>('model',{...route,id:'archived',archived:true});
    app.store.put<ModelRoute>('model',{...route,id:'absent',discoveryStatus:'missing'});
    app.store.put<Account>('account',{...cloud,id:'second-profile',status:'ready'});
    app.store.put<ModelRoute>('model',{...route,id:'second-model',accountId:'second-profile'});
    const pathFor=(routeId:string)=>endpoint+'/quota/'+routeId;
    const status=async(routeId:string, actor=owner)=>{
        const reply=await f.request(pathFor(routeId),actor);
        assert.equal(reply.status,200);
        assert.equal(reply.headers.get('cache-control'),'no-store');
        return await reply.json() as ChatQuotaStatus;
    };
    const statusAccount=(await f.status()).accounts.find(a=>a.id===cloud.id)!;
    const db=app.store.db;
    const before=db.prepare('SELECT total_changes() AS n').get()!.n;
    const report=await status(route.id);
    assert.deepEqual(report.accounts,[statusAccount]);
    assert.deepEqual(Object.fromEntries(report.models.map(m=>[m.model,m.quotaBucketIds])),{
        'gemini-4-neon':['antigravity-gemini'],'gemini-4-carbon':['antigravity-gemini'],
        'gpt-oss-120b-medium':['antigravity-third-party'],'claude-opus-5-5':['antigravity-third-party'],unknown:[]});
    assert.doesNotMatch(JSON.stringify(report),/activity|recent|never-publish|ownerId|second-profile|archived|absent/);
    for (const hidden of [await status(route.id,other),await status('archived'),await status('absent'),await status(routes.first.id),await status('unknown-id')]) {
        assert.deepEqual(hidden.accounts,[]);
        assert.deepEqual(hidden.models,[]);
    }
    assert.equal(db.prepare('SELECT total_changes() AS n').get()!.n,before);
    assert.equal((await fetch(f.origin+pathFor(route.id))).status,401);
    const session=app.store.session(owner.user);
    const fromWeb=await fetch(f.origin+pathFor(route.id),{headers:{Cookie:'yed1z_session='+session}});
    assert.deepEqual((await fromWeb.json() as ChatQuotaStatus).models,report.models);
    app.store.put<Account>('account',{...cloud,removedAt:now()});
    assert.deepEqual((await status(route.id)).accounts,[]);
    assert.equal(f.calls(),0);
});

test('composer quota groups separate plan, family and version meters without assigning unknown limits',()=>{
    const quota:NonNullable<Account['quota']>={observedAt:now(),source:'provider',
        windows:['codex','gpt-6-astra','claude-subscription','claude-opus','claude-opus-5-5','claude-oauth-apps']
            .map(bucketId=>({bucketId,label:bucketId,usedPercent:10}))};
    const codex={kind:'codex',quota} as const, claude={kind:'claude-cli',quota} as const;
    assert.deepEqual(quotaBucketIds(codex,'gpt-6-astra'),['codex','gpt-6-astra']);
    assert.deepEqual(quotaBucketIds(codex,'gpt-6-luna'),['codex']);
    for(const id of ['opus','claude-opus-5-5[1m]','claude-opus-5-5-20261101'])
        assert.deepEqual(quotaBucketIds(claude,id),['claude-subscription','claude-opus','claude-opus-5-5']);
    assert.deepEqual(quotaBucketIds(claude,'claude-opus-5-6'),['claude-subscription','claude-opus']);
    assert.deepEqual(quotaBucketIds(claude,'claude-sonnet-5-5'),['claude-subscription']);
    assert.deepEqual(quotaBucketIds({kind:'gemini'},'gemini-pro'),[]);
});

test('status separates personal and team conversations, peer models and gateway waits from engine samples',async t=>{
    const f=await fixture(t);
    const active=await f.send(f.other);
    await eventually(()=>f.calls()===1);
    const mine=await f.send();
    await eventually(()=>f.app.scheduler.queue.length===1);
    const sibling=await f.send(f.owner,f.routes.second);
    await eventually(()=>f.app.scheduler.queue.length===2);
    const api=f.request('/v1/chat/completions',f.other,{model:'first-alias',messages:[{role:'user',content:'private-api-payload'}]});
    await eventually(()=>f.app.scheduler.queue.length===3);
    const report=await f.status(), wire=JSON.stringify(report);
    const first=report.models.find(m=>m.id===f.routes.first.id)!;
    assert.deepEqual(first.resourceGroupIds,['memory']);
    assert.equal(first.activity.others,1);assert.equal(first.activity.queued,1);
    assert.equal(first.activity.gatewayQueued,1);assert.equal(first.activity.gateway,0);
    assert.deepEqual(first.activity.mineQueued,[mine.conversationId]);
    assert.deepEqual(first.activity.positions,[{conversationId:mine.conversationId,position:1}]);
    assert.deepEqual(first.sharedActivity?.mineQueued,[sibling.conversationId]);
    assert.ok(!wire.includes(active.conversationId) && !wire.includes(f.other.user.id));
    assert.doesNotMatch(wire,/Private project|Another person|private-.*-payload/);
    const peer=await f.status(f.other), theirs=peer.models.find(m=>m.id===f.routes.first.id)!;
    assert.deepEqual(theirs.activity.mine,[active.conversationId]);
    assert.equal(theirs.activity.queued,1);assert.deepEqual(theirs.activity.positions,[]);
    assert.ok(!JSON.stringify(peer).includes(mine.conversationId));
    assert.equal(f.calls(),1);
    f.chat.resolve();
    await eventually(()=>f.app.catalog.chatActivity.summary(f.owner.user.id,new Set([f.routes.first.id]),new Set()).gateway===1);
    const whileServing=(await f.status()).models.find(m=>m.id===f.routes.first.id)!;
    assert.equal(whileServing.activity.gateway,1);assert.equal(whileServing.activity.gatewayQueued,0);
    f.gateway.resolve();
    assert.equal((await api).status,200);
    for(const run of [active,mine,sibling]){
        await f.app.orchestrator.idle(run.id);
        assert.equal(f.app.store.require<Run>('run',run.id).status,'succeeded');
    }
    const final=await f.status();
    const route=final.models.find(m=>m.id===f.routes.first.id)!;
    assert.deepEqual(route.activity,empty);assert.deepEqual(route.sharedActivity,empty);
    assert.equal(f.app.scheduler.snapshot().memory,0);
    assert.equal(route.recent?.mine,1);assert.equal(route.recent?.others,2);
    assert.deepEqual(route.recent?.mineByChat,[{conversationId:mine.conversationId,calls:1}]);
    assert.ok(!JSON.stringify(final).includes(active.conversationId));
    assert.ok(route.recent?.mineLastAt && route.recent.lastAt>=route.recent.mineLastAt);
    assert.equal(Date.parse(final.observedAt)-Date.parse(final.recentSince),3600000);
    assert.equal(f.calls(),4);
});

test('status honours chat revocation and the reporting window without replaying runs',async t=>{
    const f=await fixture(t);
    const run=await f.send();
    await eventually(()=>f.calls()===1);
    const mine=async()=>(await f.status()).models.find(m=>m.id===run.routeId)!;
    assert.deepEqual((await mine()).activity.mine,[run.conversationId]);
    f.chat.resolve();
    await f.app.orchestrator.idle(run.id);
    assert.deepEqual((await mine()).recent?.mineByChat,[{conversationId:run.conversationId,calls:1}]);
    const project=f.app.store.require<Project>('project',run.projectId);
    f.app.store.put<Project>('project',{...project,ownerId:f.other.user.id,visibility:'private'});
    const revoked=await mine();
    assert.equal(revoked.recent?.mine,1);
    assert.equal(revoked.recent?.mineByChat,undefined);
    f.app.store.db.prepare('UPDATE events SET created=? WHERE run=?').run(shifted(-3700000),run.id);
    assert.equal((await mine()).recent,undefined);
    assert.equal(f.calls(),1);
});

test('status reads cached engine samples and distinguishes historical local endpoints from explicit cloud',async t=>{
    const f=await fixture(t);
    const app=f.app;
    const provider=app.store.require<Provider>('provider','first');
    app.store.put<Provider>('provider',{...provider,tag:undefined});
    const config=app.config.providers[0];
    config.loadProbe={kind:'json',url:'http://127.0.0.1:1/private-probe',maxAgeMs:3000};
    config.activation={expectedModel:'first-model',modelsUrl:'http://127.0.0.1:1/sample',timeoutMs:1000};
    app.readiness.set(provider.id,{ready:false,observedAt:Date.now()});
    const current={kind:'json' as const,providerId:'first',status:'busy' as const,source:'engine' as const,
        reason:'busy',lastAttemptAt:now(),observedAt:now(),activeRequests:1,queuedRequests:2,
        capacity:1,residentModel:'first-model'};
    app.catalog.loadObservations.set(provider.id,current);
    const state=await f.status();
    const first=state.models.find(r=>r.id===f.routes.first.id)!;
    assert.equal(first.ready,'standby');
    assert.equal(first.load?.status,'busy');assert.equal(first.load?.activeRequests,1);
    assert.equal(first.load?.queuedRequests,2);assert.equal(first.load?.residentModel,'first-model');
    assert.deepEqual(first.activity,empty);
    assert.equal(state.accounts.find(a=>a.providerId==='first')?.local,true);
    assert.equal(state.accounts.find(a=>a.providerId==='cloud')?.local,false);
    app.catalog.loadObservations.set(provider.id,{...current,residentModel:'hidden-model',observedAt:shifted(-60000)});
    const stale=await f.status();
    assert.equal(stale.models.find(r=>r.providerId===provider.id)?.load?.status,'stale');
    assert.doesNotMatch(JSON.stringify(stale),/private-probe|hidden-model/);
    assert.equal(f.calls(),0);
});

test('cancelled gateway wait and repeated release leave no phantom calls or leaked reservations',async t=>{
    const f=await fixture(t), router=new RouteRouter(f.app.catalog);
    const reserve=(signal:AbortSignal)=>router.reserve({user:f.owner.user,preferredRouteId:f.routes.first.id,signal,
        activity:{kind:'gateway'},strategy:'pinned'});
    const admitted=await reserve(AbortSignal.timeout(6000));
    const controller=new AbortController();
    const activity=async()=>(await f.status()).models.find(m=>m.id===f.routes.first.id)!.activity;
    try {
        const pending=reserve(controller.signal);
        await eventually(()=>f.app.scheduler.queue.length===1);
        assert.deepEqual(await activity(),{...empty,gateway:1,gatewayQueued:1});
        controller.abort();
        await assert.rejects(pending,{name:'AbortError'});
        assert.deepEqual(await activity(),{...empty,gateway:1});
    } finally { controller.abort(); admitted.release(); admitted.release(); }
    assert.deepEqual(await activity(),empty);
    assert.equal(f.calls(),0);
    assert.equal(f.app.scheduler.snapshot().memory,0);
});

test('cloud quota status respects coordinator reservations without replacing the provider report',async t=>{
    const f=await fixture(t);
    const {app,routes,owner}=f;
    const cloud=app.store.require<Account>('account',routes.cloud.accountId);
    const quota={observedAt:now(),source:'provider' as const,remainingRequests:60,remainingTokens:45};
    app.store.put<Account>('account',{...cloud,status:'ready',quota});
    app.catalog.credits.reserve(cloud,quota,owner.user.id,'chat',45);
    const status=(await f.status()).accounts.find(a=>a.id===cloud.id)!;
    assert.equal(status.quota?.remainingRequests,60);
    assert.deepEqual(status.available,{remainingRequests:59,remainingTokens:0});
    assert.equal(f.calls(),0);
});
