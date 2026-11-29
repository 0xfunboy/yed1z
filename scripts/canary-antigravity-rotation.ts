/** C3 live canary. The two CLI generations consume provider quota. All controlled balances,
 * synthetic identities, route reservations and their SQLite journal belong to a temporary Store.
 * Run with Node 24 and --origin, --key-file, --project (owned ID), --account-a, --account-b
 * (distinct authenticated account labels), and --output (redacted JSON report path). */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { Catalog } from '../src/catalog.ts';
import { defaultConfig } from '../src/config.ts';
import type { Account, Bootstrap, Conversation, ModelRoute, Provider, Run, RunEvent } from '../src/contracts.ts';
import { RouteRouter } from '../src/routing.ts';
import { Scheduler } from '../src/scheduler.ts';
import { Store } from '../src/store.ts';

const options = parseArgs({ options: {
    origin: {type:'string'}, 'key-file': {type:'string'}, project: {type:'string'},
    'account-a': {type:'string'}, 'account-b': {type:'string'}, output: {type:'string'}
}}).values;
for (const key of ['origin','key-file','project','account-a','account-b','output'] as const) {
    assert.ok(options[key], 'Required: --origin --key-file --project ID --account-a LABEL --account-b LABEL --output FILE');
}
const origin = new URL(options.origin!);
assert.ok(origin.pathname==='/' && !origin.username && !origin.password && !origin.search && !origin.hash &&
    (origin.protocol==='https:' || origin.protocol==='http:' && ['127.0.0.1','[::1]'].includes(origin.hostname)),
    'Use an HTTPS coordinator origin or a loopback HTTP origin.');
const token = (await readFile(options['key-file']!,'utf8')).trim();
const model = 'gemini-4-hydrogen', projectId=options.project!;
const stamp = () => new Date().toISOString();
const tag = (id:string) => createHash('sha256').update(id).digest('hex').slice(0,16);
const terminal = (s:string) => ['succeeded','failed','blocked','cancelled','interrupted','paused'].includes(s);
async function api<T>(method:string,resource:string,body?:object,expected=200):Promise<T> {
    const response = await fetch(new URL(resource,origin), {method,redirect:'error',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:body ? JSON.stringify(body) : undefined,signal:AbortSignal.timeout(30000)});
    if (response.status!==expected) {
        const data=await response.json().catch(()=>({})) as {code?:string};
        throw new Error(method+' '+resource.split('?')[0]+' HTTP '+response.status+' '+(data.code??''));
    }
    return await response.json() as T;
}
interface Trial {
    syntheticOperator:string; simulatedRemainingRequests:number[]; selectedAccount:string; preferredAccount:string;
    localCredit?:{beforeDispatch?:string;duringDispatch?:string;afterDispatch?:string};
    productionRunId?:string; completedEventId?:number; actualAccount?:string; routeMatched?:boolean;
    model?:string; nonceMatched?:boolean; promptTokens?:number; outputTokens?:number; temporaryChatDeleted?:boolean;
}
const report:{started:string;scope:string;version?:string;runtimeDigest?:string;cases:Trial[];passed:boolean;finished?:string;failure?:string}={
    started:stamp(),scope:'RouteRouter and QuotaCredits run against local synthetic balances under two synthetic operators. Real Antigravity generation is pinned through the personal coordinator identity. Account tags are hashed. The provider receives normal billed requests. No production quotas, account grants or OAuth profiles are edited.',cases:[],passed:false
};
async function generate(route:ModelRoute,trial:Trial,word:string):Promise<{usage?:{inputTokens:number;outputTokens:number}}> {
    const chat=await api<Conversation>('POST','/api/conversations',{projectId,routeId:route.id,accountSelection:'pinned',title:'C3 · verifica temporanea Hydrogen'},201);
    const uri='/api/conversations/'+encodeURIComponent(chat.id);
    let runId:string|undefined,ended=false;
    try {
        const run=await api<Run>('POST',uri+'/messages',{text:'Rispondi soltanto con questa parola di conferma: '+word,
            mode:'chat',routeId:route.id,routing:{strategy:'pinned',fallbackRouteIds:[]},
            permissions:{write:false,commands:false,deploy:false}},202);
        runId=run.id;trial.productionRunId=runId;
        const routePath='/api/runs/'+encodeURIComponent(runId);let current=run;
        for(let i=0;i<180 && !terminal(current.status);i++){await delay(1000);current=await api<Run>('GET',routePath);}
        ended=terminal(current.status);assert.equal(current.status,'succeeded','generation status');
        const events:RunEvent[]=[];let cursor:number|null=0;
        while(cursor!==null){
            const page:{events:RunEvent[];nextCursor:number|null}=await api('GET',routePath+'/events?after='+cursor);
            events.push(...page.events);cursor=page.nextCursor;
        }
        const completed=events.filter(e=>e.type==='inference.completed');
        assert.equal(completed.length,1,'one real, attributed completion required');
        const event=completed[0];
        assert.equal(event.data?.routeId,route.id);assert.equal(event.data?.accountId,route.accountId);
        trial.completedEventId=event.id;trial.actualAccount=tag(String(event.data?.accountId));trial.routeMatched=true;
        trial.model=route.model;
        const delivered=await api<Conversation>('GET',uri);
        trial.nonceMatched=delivered.messages.some(m=>m.role==='assistant' && m.status==='complete' && m.text.trim().toLowerCase().includes(word.toLowerCase()));
        assert.ok(trial.nonceMatched,'expected nonce missing from completed assistant output');
        if(typeof event.data?.inputTokens==='number' && typeof event.data.outputTokens==='number'){
            trial.promptTokens=event.data.inputTokens;trial.outputTokens=event.data.outputTokens;
            return {usage:{inputTokens:trial.promptTokens,outputTokens:trial.outputTokens}};
        }
        return {};
    } finally {
        if(runId && !ended) {
            const uriRun='/api/runs/'+encodeURIComponent(runId);
            const status=await api<Run>('GET',uriRun);
            if(!terminal(status.status)) {
                await api('POST',uriRun+'/cancel',{});
                for(let i=0;i<20;i++){if(terminal((await api<Run>('GET',uriRun)).status))break;await delay(500);}
            }
        }
        await api('DELETE',uri);
        trial.temporaryChatDeleted=true;
    }
}
const temporary=await mkdtemp(path.join(tmpdir(),'yed1z-ag-rotation-'));
const store=new Store(temporary);
try {
    const health=await api<{version:string;artifactDigest?:string}>('GET','/health');report.version=health.version;report.runtimeDigest=health.artifactDigest;
    const live=await api<Bootstrap>('GET','/api/bootstrap?threads=index');
    assert.ok(live.projects.some(p=>p.id===projectId && p.ownerId===live.user.id),'Use an owned canary or personal project.');
    const selected=[options['account-a'],options['account-b']].map(label=>{
        const accounts=live.accounts.filter(a=>a.providerId==='antigravity' && a.label===label && a.status==='ready');
        assert.equal(accounts.length,1,'Expected one ready Antigravity account for each specified label.');
        const route=live.models.find(m=>m.accountId===accounts[0].id && m.model===model && m.enabled && !m.archived && m.discoveryStatus!=='missing');
        assert.ok(route,'Hydrogen must be available on both accounts.');return route;
    });
    assert.notEqual(selected[0].accountId,selected[1].accountId);
    const config={...defaultConfig(),nodes:[],targets:[],links:[],providers:[],resourceGroups:[],isolatedAntigravityText:true};
    const catalog=new Catalog(store,config,new Scheduler([])),router=new RouteRouter(catalog);
    const operators=['Operator A','Operator B'].map(name=>store.createUser(name,'operator').user);
    const provider:Provider={id:'antigravity',kind:'antigravity',label:'Antigravity',enabled:true,
        nodeIds:[],resourceGroupIds:[],createdAt:stamp(),ownerId:operators[0].id};
    store.put('provider',provider);
    for(const route of selected) {
        store.put<Account>('account',{id:route.accountId,providerId:provider.id,label:'Synthetic account',ownerId:operators[0].id,
            grantedUserIds:[operators[1].id],shared:false,status:'ready',hasSecret:false});
        store.put<ModelRoute>('model',{id:route.id,accountId:route.accountId,providerId:provider.id,enabled:true,
            label:route.label,model:route.model,capabilities:route.capabilities,capabilitySource:route.capabilitySource,
            contextWindow:route.contextWindow,discoveryStatus:'present',resourceGroupIds:[],nodeIds:[]});
    }
    for(const [i,operator] of operators.entries()){
        // Prefer the depleted account each time. Only the same-model alternative can serve this request.
        const budgets=i===0?[0,1]:[1,0];
        for(const [j,r] of selected.entries())catalog.quota(store.require<Account>('account',r.accountId),{
            state:'known',source:'provider-headers',observedAt:stamp(),remainingRequests:budgets[j]});
        const trial:Trial={syntheticOperator:operator.name,simulatedRemainingRequests:budgets,preferredAccount:tag(selected[i].accountId),selectedAccount:''};
        report.cases.push(trial);
        const lease=await router.reserve({user:operator,preferredRouteId:selected[i].id,purpose:'chat',nativeAllowed:true,
            accountSelection:'same-model',strategy:'auto',creditTokens:64,signal:AbortSignal.timeout(240000)});
        try {
            assert.equal(lease.chosenRouteId,selected[1-i].id);assert.equal(lease.accountDecision?.accountId,selected[1-i].accountId);
            trial.selectedAccount=tag(lease.account.id);
            const readPhase=()=>String(catalog.credits.receipt(lease.creditAttemptId,operator.id)?.phase);
            trial.localCredit={beforeDispatch:readPhase()};assert.equal(trial.localCredit.beforeDispatch,'reserved');
            await lease.invoke(64,async()=>{
                trial.localCredit!.duringDispatch=readPhase();assert.equal(trial.localCredit!.duringDispatch,'sent');
                return generate(lease.route,trial,i===0?'Cobalto':'Malachite');
            });
            trial.localCredit.afterDispatch=readPhase();assert.equal(trial.localCredit.afterDispatch,'finished');
        } finally {lease.release();}
    }
    assert.notEqual(report.cases[0].actualAccount,report.cases[1].actualAccount);report.passed=true;
} catch(e) {report.failure=e instanceof Error ? e.message.slice(0,400):'canary failed';process.exitCode=1;}
finally {
    store.close();await rm(temporary,{recursive:true,force:true});report.finished=stamp();
    await writeFile(path.resolve(options.output!),JSON.stringify(report,null,2)+'\n',{mode:0o600});
    console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failure:report.failure}));
}
