import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { RouteRouter } from '../src/routing.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { Store } from '../src/store.ts';
import { QuotaCredits } from '../src/quota-credit.ts';
import type { Account } from '../src/contracts.ts';
import type { QuotaObservation } from '../src/adapters/types.ts';

const stamp = () => new Date().toISOString();
const observed = (v: Partial<QuotaObservation>): QuotaObservation => ({state:'known',source:'provider-headers',observedAt:stamp(),...v});
const account: Account = {id:'a',providerId:'p',ownerId:'owner',label:'First',shared:false,hasSecret:false,status:'ready',quotaDomain:'Team'};
const blocked = (e: unknown) => (e as {code?:string}).code === 'QUOTA';

async function database(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-credit-'));
    let store = new Store(directory);
    t.after(async () => {store.close(); await rm(directory,{recursive:true,force:true});});
    return {
        get store() {return store;},
        restart() {store.close();store=new Store(directory); const credit=new QuotaCredits(store);credit.recover();return credit;},
    };
}

test('one observed request admits only one concurrent facade dispatch across authorized accounts sharing a quota domain', async t => {
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-credit-http-'));
    const reached = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    const config: Config = {...defaultConfig(), port:0,telemetryIntervalMs:300000,nodes:[],resourceGroups:[],targets:[],links:[],providers:
        ['shared-a','shared-b','independent'].map(id => ({id,label:id,kind:'openai-compatible',enabled:true,nodeIds:[],resourceGroupIds:[],baseUrl:'http://127.0.0.1:1/v1',maxConcurrent:4,models:[{model:id,label:id,capabilities:['chat'],contextWindow:8192}]}))};
    let calls = 0;
    const app = new Application({directory,config,complete:async req=>{
        calls++;
        if (req.model.id === 'shared-a') {reached.resolve();await finish.promise;}
        return {text:'ok',toolCalls:[],quota:observed({state:'unknown',source:'unknown'}),usage:{inputTokens:2,outputTokens:1},metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',decode:'unknown',prefill:'unknown',context:'unknown'}}};
    }});
    t.after(async()=>{finish.resolve();await app.close();await rm(directory,{recursive:true,force:true});});
    const owner=app.store.createUser('Owner','admin'), colleague=app.store.createUser('Colleague','operator');
    app.catalog.seed(owner.user);
    const models=app.catalog.models(owner.user);
    const get=(id:string)=>models.find(m=>m.providerId===id)!;
    const first=get('shared-a'),alias=get('shared-b'),independent=get('independent');
    for (const model of [first,alias]) app.store.put('account',{...app.store.require<Account>('account',model.accountId),shared:false,grantedUserIds:[colleague.user.id],status:'ready',quotaDomain:'one-billing-account'});
    app.catalog.quota(app.store.require<Account>('account',first.accountId),observed({remainingRequests:1}));
    const url='http://127.0.0.1:'+await app.listen();
    const post=(model:string,token:string,responses=false)=>fetch(url+(responses?'/v1/responses':'/v1/chat/completions'),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(responses?{model,input:'Hello',max_output_tokens:16}:{model,messages:[{role:'user',content:'Hello'}],max_tokens:16})});
    const pending=post(first.id,owner.token);
    await Promise.race([reached.promise,pending.then(async res=>{throw Error('First dispatch returned early '+res.status+' '+await res.text());})]);
    try {
        const rivals=await Promise.all([post(alias.id,colleague.token),post(first.id,owner.token,true),post(alias.id,owner.token),post(independent.id,owner.token)]);
        assert.deepEqual(rivals.map(r=>r.status),[429,429,429,200]);
        assert.equal(calls,2);
    } finally {finish.resolve();}
    const response=await pending;
    assert.equal(response.status,200);
    assert.match(response.headers.get('x-yed1z-credit-attempt')??'',/^credit_/);
    const receiptURL=url+'/api/me/quota-attempts/'+response.headers.get('x-yed1z-credit-attempt');
    const receipt=await fetch(receiptURL,{headers:{Authorization:'Bearer '+owner.token}});
    assert.equal(receipt.status,200);
    const record=await receipt.json() as {phase:string;actualTokens:number;estimatedTokens:number};
    assert.equal(record.phase,'finished');assert.equal(record.actualTokens,3);assert.ok(record.estimatedTokens>=16);
    assert.equal((await fetch(receiptURL,{headers:{Authorization:'Bearer '+colleague.token}})).status,404);
    assert.equal((await post(alias.id,colleague.token)).status,429,'releasing the GPU cannot recreate spent credit');
    assert.equal(calls,2);
});

test('restart cancels only unsent reservations and preserves dispatched uncertain consumption in its owner domain',async t=>{
    const f=await database(t);
    let credits=new QuotaCredits(f.store);
    credits.observe(account,observed({remainingRequests:2,remainingTokens:200}),credits.sampling());
    const a=credits.reserve(account,undefined,'one','chat',60),b=credits.reserve(account,undefined,'two','worker',90);
    credits.send(b,account,undefined,90);
    credits= f.restart();
    const phases=f.store.db.prepare('SELECT id,phase FROM quota_credit_attempts ORDER BY id').all();
    assert.ok(phases.some(p=>p.id===a&&p.phase==='cancelled'));
    assert.ok(phases.some(p=>p.id===b&&p.phase==='uncertain'));
    const alias={...account,id:'alias',quotaDomain:'TEAM'};
    assert.deepEqual(credits.inspect(alias,undefined).map(c=>[c.dimension,c.available]),[['remainingRequests',1],['remainingTokens',110]]);
    assert.throws(()=>credits.reserve(alias,undefined,'other','chat',111),blocked);
    const c=credits.reserve(alias,undefined,'other','chat',110);
    assert.throws(()=>credits.reserve(account,undefined,'one','chat',1),blocked);
    credits.cancel(c);
    assert.equal(credits.inspect(alias,undefined)[0].available,1);
    assert.deepEqual(credits.inspect({...alias,ownerId:'foreign'},undefined),[]);
});

test('independent request and token windows reconcile their own sent attempt and resist late larger balances',async t=>{
    const f=await database(t),credits=new QuotaCredits(f.store);
    const reset=Date.now()+10000;
    credits.observe(account,observed({remainingRequests:5,remainingTokens:1000,remainingProjectTokens:900,requestResetAt:new Date(reset).toISOString(),tokenResetAt:new Date(reset+60000).toISOString()}),credits.sampling());
    const send=(tokens:number)=>{const id=credits.reserve(account,undefined,'actor','chat',tokens);return {id,seq:credits.send(id,account,undefined,tokens)};};
    const first=send(300),second=send(200);
    credits.settle(second.id,false,45);
    credits.observe(account,observed({remainingRequests:4,remainingTokens:700}),second.seq,second.id);
    credits.settle(first.id,false,60);
    credits.observe(account,observed({remainingRequests:5,remainingTokens:1000}),first.seq,first.id);
    assert.deepEqual(Object.fromEntries(credits.inspect(account,undefined).map(c=>[c.dimension,[c.observed,c.committed,c.available]])),{
        remainingRequests:[4,1,3],remainingTokens:[700,60,640],remainingProjectTokens:[900,105,795],
    });
    const held=credits.reserve(account,undefined,'actor','chat',600);
    assert.throws(()=>credits.send(held,account,undefined,800),blocked);
    credits.cancel(held);
    t.mock.timers.enable({apis:['Date'],now:Date.now()});
    t.mock.timers.setTime(reset+1);
    assert.deepEqual(credits.inspect(account,undefined).map(c=>c.dimension),['remainingProjectTokens','remainingTokens']);
});

test('unknown usage and post-dispatch cancellation keep the estimate until an authoritative window supersedes it',async t=>{
    const f=await database(t),credits=new QuotaCredits(f.store),amount=observed({remainingRequests:3,remainingTokens:120});
    credits.observe(account,amount,credits.sampling());
    const a=credits.reserve(account,undefined,'actor','chat',50);
    credits.send(a,account,undefined,50);credits.settle(a,false);
    const b=credits.reserve(account,undefined,'actor','chat',70);
    credits.send(b,account,undefined,70);credits.settle(b,true);
    credits.cancel(b);
    assert.throws(()=>credits.reserve(account,undefined,'actor','chat',1),blocked);
    credits.observe(account,observed({remainingRequests:2,remainingTokens:80}),credits.sampling());
    assert.deepEqual(credits.inspect(account,undefined).map(c=>c.available),[1,10]);
});

test('a late success from an earlier dispatch cannot resurrect the newer 429 balance',async t=>{
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-credit-order-'));
    const config: Config={...defaultConfig(),port:0,telemetryIntervalMs:300000,nodes:[],links:[],resourceGroups:[],targets:[],providers:[
        {id:'cloud',label:'API',kind:'openai-compatible',enabled:true,nodeIds:[],resourceGroupIds:[],baseUrl:'http://127.0.0.1:1/v1',maxConcurrent:4,models:[{model:'cloud',label:'API',capabilities:['chat']}]},
    ]};
    const app=new Application({directory,config});
    t.after(async()=>{await app.close();await rm(directory,{force:true,recursive:true});});
    const owner=app.store.createUser('Operator','operator').user;
    app.catalog.seed(owner);
    const router=new RouteRouter(app.catalog),route=app.catalog.models(owner)[0];
    const reserve=()=>router.reserve({user:owner,preferredRouteId:route.id,purpose:'chat',signal:AbortSignal.timeout(3000)});
    app.catalog.quota(app.store.require('account',route.accountId),observed({remainingRequests:3}));
    const first=await reserve(),second=await reserve(),finish=Promise.withResolvers<void>();
    const earlier=first.invoke(10,async()=>{await finish.promise;return {quota:observed({remainingRequests:3})};});
    try {
        await assert.rejects(second.invoke(12,async()=>{throw Object.assign(new Error('rate limit'),{status:429,quota:observed({state:'limited',remainingRequests:0,retryAfterMs:1000})});}),/rate limit/);
    } finally {finish.resolve();}
    await earlier;first.release();second.release();
    const saved=app.store.require<Account>('account',route.accountId);
    assert.equal(saved.quota?.remainingRequests,0);
    assert.equal(saved.status,'cooldown');
    assert.equal(app.catalog.credits.inspect(saved,saved.quota)[0].available,0);
    await assert.rejects(reserve(),blocked);
});
