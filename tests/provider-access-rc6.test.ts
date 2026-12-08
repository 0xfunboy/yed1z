import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type SeedProvider } from '../src/config.ts';
import { RouteRouter } from '../src/routing.ts';
import { ConnectionHealth } from '../src/connection-health.ts';
import { effectiveAccessPolicy } from '../src/provider-access.ts';
import type { Account, ModelRoute, Provider } from '../src/contracts.ts';
import { VERSION } from '../src/version.ts';

async function upstream(t:test.TestContext, handler:RequestListener) {
    const server=createServer(handler);
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve());}));
    return 'http://127.0.0.1:'+(server.address() as {port:number}).port+'/v1';
}
async function fixture(t:test.TestContext, providers:SeedProvider[]) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-access-rc6-'));
    const config={...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],targets:[],providers,isolatedAntigravityText:true};
    const app=new Application({directory,config});
    const owner=app.store.createUser('Owner','admin'),peer=app.store.createUser('Peer','operator');
    app.catalog.seed(owner.user);
    const url='http://127.0.0.1:'+await app.listen();
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const request=async (suffix:string,body?:unknown,method=body===undefined?'GET':'POST')=>{
        const response=await fetch(url+suffix,{method,headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
        return {status:response.status,data:await response.json()};
    };
    return {app,owner,peer,directory,request,url};
}
const seed=(baseUrl:string):SeedProvider=>({id:'http',label:'Fixture HTTP',kind:'openai-compatible',baseUrl,enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'m',label:'M'}]});
const denied=(code:string)=>(error:unknown)=>(error as {code?:string})?.code===code;

test('RC6 personal ACP is pinned to its owner, cannot become an orchestrator or delegated pool, and migration retains identity',async t=>{
    const f=await fixture(t,[{id:'agy',label:'ACP',kind:'antigravity',enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'current',label:'Current'}]}]);
    const stored=f.app.store.all<ModelRoute>('model')[0];
    const route=f.app.store.put<ModelRoute>('model',{...stored,enabled:true,discoveryStatus:'present'});
    const account=f.app.store.require<Account>('account',route.accountId);
    const {accessPolicy:_,...legacy}=account;
    f.app.store.put('account',{...legacy,nativeProfile:'service',grantedUserIds:[f.peer.user.id],shared:true});
    const migrated=f.app.catalog.accounts(f.owner.user)[0];
    assert.equal(migrated.accessPolicy?.source,'migration');
    assert.equal(migrated.nativeProfile,'service');assert.equal(migrated.ownerId,account.ownerId);
    assert.deepEqual(migrated.grantedUserIds,[f.peer.user.id],'Historical grant data is preserved for review');
    assert.equal(f.app.catalog.models(f.peer.user).length,0,'Old native grants no longer authorize a personal profile');
    const router=new RouteRouter(f.app.catalog);
    const reserve=(more:Record<string,unknown>={})=>router.reserve({user:f.owner.user,preferredRouteId:route.id,purpose:'chat',nativeAllowed:true,accessUse:'interactive',strategy:'pinned',signal:AbortSignal.timeout(2000),...more});
    const lease=await reserve();lease.release();
    await assert.rejects(reserve({nativeAllowed:false,isolatedChat:true}),denied('NATIVE_TARGET'));
    f.app.store.put('account',{...migrated,nativeProfile:'isolated'});
    const textLease=await reserve({nativeAllowed:false,isolatedChat:true});
    assert.ok(textLease.connection.isolatedProfilePath);
    textLease.release();
    await assert.rejects(reserve({nativeAllowed:false,isolatedChat:true,accessUse:'orchestration',purpose:'coder'}),denied('NATIVE_TARGET'));
    await assert.rejects(reserve({nativeAllowed:false,isolatedChat:true,user:f.peer.user}),denied('NOT_FOUND'));
    await assert.rejects(reserve({strategy:'auto',accountSelection:'same-model'}),denied('PROVIDER_ACCESS_POLICY'));
    await assert.rejects(reserve({accessUse:'orchestration',purpose:'coder'}),denied('PROVIDER_ACCESS_POLICY'));
    await assert.rejects(router.reserve({user:f.owner.user,preferredRouteId:route.id,purpose:'chat',nativeAllowed:true,signal:AbortSignal.timeout(2000)}),denied('PROVIDER_ACCESS_POLICY'));
    const grant=await f.request('/api/accounts/'+account.id+'/delegates',{userIds:[f.peer.user.id],shared:false},'PUT');
    assert.equal(grant.status,403);assert.equal(grant.data.code,'PROVIDER_ACCESS_POLICY');
    assert.equal((await f.request('/api/accounts/'+account.id+'/delegates',{userIds:[],shared:false},'PUT')).status,200);
    assert.equal((await f.request('/api/connections',{providerId:'agy',accountId:account.id,accessPolicy:{authKind:'enterprise',permissions:{rotate:true}}})).status,400);
    assert.equal((await f.request('/api/accounts',{providerId:'agy',label:'Escalated',authKind:'enterprise'})).status,400);
    const provider=f.app.store.require<Provider>('provider','agy');
    const claimed={...migrated,accessPolicy:{...migrated.accessPolicy!,authKind:'enterprise' as const,source:'configuration' as const}};
    assert.equal(effectiveAccessPolicy(provider,claimed).permissions.interactive,false,'An unsupported auth label cannot enable native Enterprise');
    f.app.store.put('account',claimed);
    await assert.rejects(reserve(),denied('PROVIDER_ACCESS_POLICY'));
});

test('RC6 chat and tool probes retain independent evidence, and rejected authentication invalidates both',async t=>{
    let authFailure=false,toolsSupported=true;
    const endpoint=await upstream(t,(req,res)=>{
        let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
            const input=JSON.parse(body||'{}');res.setHeader('content-type','application/json');
            if(authFailure){res.writeHead(401);res.end(JSON.stringify({error:{message:'invalid credentials'}}));return;}
            if(input.tools){
                if(toolsSupported)res.end(JSON.stringify({choices:[{message:{role:'assistant',content:null,tool_calls:[{id:'echo',type:'function',function:{name:'yed1z_probe_echo',arguments:'{"value":"ready"}'}}]},finish_reason:'tool_calls'}]}));
                else {res.writeHead(400);res.end(JSON.stringify({error:{message:'tools are unsupported'}}));}
                return;
            }
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:1}}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]);
    const original=f.app.catalog.models(f.owner.user)[0];
    const route=f.app.store.put<ModelRoute>('model',{...original,capabilities:[],capabilitySource:'unknown',discoveryStatus:'present'});
    const verify='/api/models/'+route.id+'/verify';
    const toolOnly=await f.request(verify,{tools:true});assert.equal(toolOnly.status,200);
    assert.equal(toolOnly.data.checks.chat.state,'unknown','A tool call does not attest a separate plain-chat request');
    assert.deepEqual(f.app.catalog.models(f.owner.user)[0].effectiveCapabilities,['tools']);
    assert.equal((await f.request(verify,{})).status,200);
    const health=new ConnectionHealth(f.app.catalog),before=health.route(route).checks.chat;
    toolsSupported=false;
    assert.equal((await f.request(verify,{tools:true})).status,502);
    const after=health.route(route);
    assert.deepEqual(after.checks.chat,before);assert.equal(after.checks.tools.state,'failed');assert.equal(after.stage,'chat');
    assert.deepEqual(f.app.catalog.models(f.owner.user)[0].effectiveCapabilities,['chat']);
    authFailure=true;
    const failed=await f.request(verify,{tools:true});assert.equal(failed.status,502);
    assert.equal(failed.data.code,'PROVIDER_AUTH_REQUIRED');
    const rejected=health.route(route);assert.equal(rejected.checks.chat.state,'failed');assert.equal(rejected.checks.tools.state,'failed');assert.equal(rejected.stage,'unavailable');
    assert.equal(f.app.store.require<Account>('account',route.accountId).accessIssue?.kind,'authentication');
});

test('RC6 request-scoped HTTP 403 fails once without poisoning the account or rotating; explicit authentication still blocks',async t=>{
    let calls=0,denial:'request'|'auth'|undefined;
    const endpoint=await upstream(t,(req,res)=>{
        calls++;req.resume();req.on('end',()=>{
            res.setHeader('content-type','application/json');
            if(denial){res.writeHead(403);res.end(JSON.stringify({error:{code:denial==='request'?'content_policy_violation':'invalid_credentials',message:denial==='request'?'This particular request is disallowed.':'Invalid credentials'}}));return;}
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]),route=f.app.catalog.models(f.owner.user)[0];
    const spare=f.app.catalog.addAccount(f.owner.user,'http','Spare');
    const alternate=f.app.store.put<ModelRoute>('model',{...route,id:'spare-route',accountId:spare.id});
    const send=()=>f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Fixture'}],routing:{strategy:'auto',fallbackRouteIds:[alternate.id]}});
    assert.equal((await send()).status,200);
    denial='request';const refused=await send();
    assert.ok(refused.status>=400);assert.notEqual(refused.data.error?.code,'PROVIDER_AUTH_REQUIRED');
    assert.equal(calls,2,'A request refusal is not retried on the spare account');
    assert.equal(f.app.store.require<Account>('account',route.accountId).accessIssue,undefined);
    denial=undefined;assert.equal((await send()).status,200);assert.equal(calls,3,'The same valid identity can serve a new request');
    denial='auth';const unauthenticated=await send();assert.equal(unauthenticated.data.error.code,'PROVIDER_AUTH_REQUIRED');
    assert.equal(f.app.store.require<Account>('account',route.accountId).accessIssue?.kind,'authentication');
    denial=undefined;assert.equal((await send()).data.error.code,'PROVIDER_AUTH_REQUIRED');assert.equal(calls,4,'An explicit authentication failure requires repair before another dispatch');
});

test('RC6 a forbidden catalog preserves an already working account and its routes on discovery and connection retry',async t=>{
    let generations=0;
    const endpoint=await upstream(t,(req,res)=>{
        req.resume();req.on('end',()=>{
            res.setHeader('content-type','application/json');
            if(req.url?.endsWith('/models')){res.writeHead(403);res.end(JSON.stringify({error:{code:'catalog_scope_denied',message:'Catalog listing is not available for this endpoint.'}}));return;}
            generations++;res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]),route=f.app.catalog.models(f.owner.user)[0];
    const send=()=>f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Fixture'}]});
    assert.equal((await send()).status,200);
    const accountBefore=f.app.store.require<Account>('account',route.accountId);
    assert.equal(accountBefore.status,'ready');
    const discovery=await f.request('/api/accounts/'+route.accountId+'/discover',{});
    assert.equal(discovery.data.code,'CATALOG_FORBIDDEN');
    assert.equal(f.app.store.require<Account>('account',route.accountId).status,'ready');
    const reconnect=await f.request('/api/connections',{providerId:'http',accountId:route.accountId});
    assert.equal(reconnect.data.status,'unavailable');assert.equal(reconnect.data.account.status,'ready');
    assert.equal(reconnect.data.account.accessIssue,undefined);
    assert.equal(f.app.catalog.models(f.owner.user)[0].id,route.id);
    assert.equal((await send()).status,200);assert.equal(generations,2);
});

for (const code of ['service_disabled','tos_violation']) test(`RC6 ${code} persists quarantine, prevents automatic fallback and cannot be cleared by quota or a late success`,async t=>{
    let calls=0;
    const endpoint=await upstream(t,(_req,res)=>{calls++;res.writeHead(429,{'content-type':'application/json','retry-after':'1'});res.end(JSON.stringify({error:{code,message:'Request rejected'}}));});
    const f=await fixture(t,[seed(endpoint)]);
    const route=f.app.catalog.models(f.owner.user)[0];
    const spare=f.app.catalog.addAccount(f.owner.user,'http','Spare');
    const alternate=f.app.store.put<ModelRoute>('model',{...route,id:'alternate',accountId:spare.id});
    const first=await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Test'}],routing:{strategy:'auto',fallbackRouteIds:[alternate.id]}});
    assert.equal(first.status,403);assert.equal(first.data.error.code,'PROVIDER_SUSPENDED');assert.equal(calls,1,'No second-account retry after explicit enforcement');
    const account=f.app.store.require<Account>('account',route.accountId);
    assert.equal(account.accessIssue?.kind,code==='service_disabled'?'service-disabled':'terms-restricted');assert.equal(account.status,'error');
    f.app.catalog.succeeded(account);f.app.catalog.quota(account,{state:'known',source:'provider-headers',remainingRequests:100,observedAt:new Date().toISOString()});
    assert.equal(f.app.store.require<Account>('account',route.accountId).status,'error');
    const second=await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Test again'}],routing:{strategy:'auto',fallbackRouteIds:[alternate.id]}});
    assert.equal(second.status,403);assert.equal(calls,1);
    await assert.rejects(f.app.catalog.discover(f.owner.user,account.id,AbortSignal.timeout(2000)),denied('PROVIDER_SUSPENDED'));
    const reconnect=await f.request('/api/connections',{accountId:account.id,providerId:'http'});
    assert.equal(reconnect.data.status,'quarantined');assert.equal(reconnect.data.nextAction,undefined);assert.equal(calls,1);
});

test('RC6 the Gemini API path uses the configured API credential and remains eligible for authorized orchestration',async t=>{
    let calls=0;
    const endpoint=await upstream(t,(req,res)=>{
        calls++;assert.equal(req.headers['x-goog-api-key'],'fixture-api-credential');
        assert.match(req.url??'',/models\/m:(?:streamG|g)enerateContent/);
        req.resume();req.on('end',()=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({candidates:[{content:{role:'model',parts:[{text:'API OK'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:2,candidatesTokenCount:2}}));});
    });
    const f=await fixture(t,[{...seed(endpoint),kind:'gemini'}]);
    const route=f.app.catalog.models(f.owner.user)[0],account=f.app.store.require<Account>('account',route.accountId);
    f.app.store.setSecret(account.id,'fixture-api-credential');f.app.store.put('account',{...account,hasSecret:true});
    const exposed=f.app.catalog.accounts(f.owner.user)[0];
    assert.equal(exposed.accessPolicy?.authKind,'api');assert.equal(exposed.accessPolicy?.permissions.orchestrate,true);
    const response=await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Test API'}]});
    assert.equal(response.status,200,JSON.stringify(response.data));assert.equal(response.data.choices[0].message.content,'API OK');assert.equal(calls,1);
    assert.ok(!JSON.stringify(exposed).includes('fixture-api-credential'));
});

test('RC6 explicit access review uses CAS and one scoped generation; failure keeps quarantine and success revalidates chat only',async t=>{
    let restored=false,calls=0;
    const endpoint=await upstream(t,(req,res)=>{
        calls++;let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
            const payload=JSON.parse(body);assert.equal(payload.model,'m');assert.equal(payload.tools,undefined);
            res.setHeader('content-type','application/json');
            if(!restored){res.writeHead(403);res.end(JSON.stringify({error:{code:'service_disabled',message:'Request rejected'}}));return;}
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:1}}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]),route=f.app.catalog.models(f.owner.user)[0];
    const health=new ConnectionHealth(f.app.catalog);
    health.record(route,{chat:{state:'verified',detail:'Earlier chat',source:'generation'},tools:{state:'verified',detail:'Earlier tools',source:'generation'}},f.owner.user.id);
    assert.equal((await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'One request'}]})).status,403);
    const account=f.app.store.require<Account>('account',route.accountId),expected=account.accessIssue!.observedAt;
    const policy=effectiveAccessPolicy(f.app.store.require<Provider>('provider',account.providerId),account);
    const endpointReview='/api/accounts/'+account.id+'/access-review';
    const request={routeId:route.id,expectedIssueObservedAt:expected,note:'Provider support confirmed restoration; verify this same account once.'};
    const peer=await fetch(f.url+endpointReview,{method:'POST',headers:{Authorization:'Bearer '+f.peer.token,'Content-Type':'application/json'},body:JSON.stringify(request)});
    assert.equal(peer.status,404);assert.equal(calls,1,'A delegated or shared HTTP account does not delegate repair authority');
    assert.equal((await f.request(endpointReview,{...request,expectedIssueObservedAt:'old-version'})).status,409);assert.equal(calls,1);
    assert.equal((await f.request(endpointReview,{...request,note:'ok'})).status,400);assert.equal(calls,1);
    const denied=await f.request(endpointReview,request);assert.equal(denied.status,403);assert.equal(calls,2);
    assert.equal(f.app.store.require<Account>('account',account.id).accessIssue?.observedAt,expected);
    restored=true;
    const repaired=await f.request(endpointReview,request);assert.equal(repaired.status,200,JSON.stringify(repaired.data));assert.equal(calls,3);
    assert.equal(repaired.data.account.accessIssue,undefined);assert.deepEqual(repaired.data.account.accessPolicy,policy);
    assert.equal(repaired.data.readiness.checks.chat.state,'verified');assert.equal(repaired.data.readiness.checks.tools.state,'unknown');
    assert.ok(!health.effectiveCapabilities(route).includes('tools'));
    assert.deepEqual(f.app.store.all<{status:string}>('provider-access-review').map(record=>record.status).sort(),['failed','verified']);
    assert.equal((await f.request(endpointReview,request)).status,409);assert.equal(calls,3);
});

test('RC6 ACP rejects explicit service enforcement without exposing raw error data; client version is the release version',async t=>{
    const f=await fixture(t,[{id:'agy',label:'ACP',kind:'antigravity',command:process.execPath,enabled:true,nodeIds:[],resourceGroupIds:[]}]);
    const cli=path.join(f.directory,'fixture-cli.cjs'),log=path.join(f.directory,'initialization.json');
    await writeFile(cli,`const fs=require('node:fs'),rl=require('node:readline').createInterface({input:process.stdin});
rl.on('line',line=>{const m=JSON.parse(line);if(m.method==='initialize'){fs.writeFileSync(${JSON.stringify(log)},JSON.stringify(m.params.clientInfo));process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{protocolVersion:1,authMethods:[],agentCapabilities:{}}})+'\\n');}else if(m.method==='session/new'){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32000,message:'service_disabled sensitive-fixture-secret',data:{token:'sensitive-fixture-secret'}}})+'\\n');}});`);
    const provider=f.app.store.require<Provider>('provider','agy');f.app.store.put('provider',{...provider,args:[cli]});
    const account=f.app.catalog.accounts(f.owner.user)[0];
    await assert.rejects(f.app.catalog.discover(f.owner.user,account.id,AbortSignal.timeout(4000)),denied('PROVIDER_SUSPENDED'));
    const saved=f.app.store.require<Account>('account',account.id);
    assert.equal(saved.accessIssue?.kind,'service-disabled');assert.ok(!JSON.stringify(saved).includes('sensitive-fixture-secret'));
    assert.deepEqual(JSON.parse(await readFile(log,'utf8')),{name:'yed1z',title:'yed1z Control Room',version:VERSION});
    const review=await f.request('/api/accounts/'+account.id+'/access-review',{expectedIssueObservedAt:saved.accessIssue!.observedAt,routeId:'not-used',note:'Verified the same profile with provider support.'});
    assert.equal(review.status,409);assert.equal(review.data.code,'ACCESS_REVIEW_UNSUPPORTED');
    await assert.rejects(f.app.catalog.discover(f.owner.user,account.id,AbortSignal.timeout(2000)),denied('PROVIDER_SUSPENDED'));
});
