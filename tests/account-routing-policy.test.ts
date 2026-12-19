import test from 'node:test';
import assert from 'node:assert/strict';
import { quotaReserveDenial, routeQuotaSignal } from '../src/account-routing-policy.ts';
import { updateAccountRoutingPolicy } from '../src/account-routing-settings.ts';
import type { AccountRoutingPolicy, Quota } from '../src/contracts.ts';

const at = Date.parse('2026-11-28T07:00:00Z');
const iso = (offset:number) => new Date(at+offset).toISOString();
const policy: AccountRoutingPolicy = {priority:80,reservePercent:10,updatedAt:iso(-100),revision:1,estimate:{remainingPercent:75,validUntil:iso(30_000)}};
const quota = (details: Partial<Quota>): Quota => ({source:'provider',observedAt:iso(-2_000),...details});
function signal(q?: Quota, edit = policy) { return routeQuotaSignal({quota:q,status:'ready'},{accountRouting:edit},at); }

test('account routing distinguishes measured balances, expiring estimates, reserves and unknown quota',()=>{
    assert.deepEqual(signal(),{blocked:false,unit:'percent',remaining:75,source:'manual'});
    assert.deepEqual(signal(quota({observedAt:iso(-301_000),remainingTokens:25})),signal());
    assert.deepEqual(signal(quota({remainingRequests:25})),{blocked:false,unit:'requests',remaining:25,source:'observed'});
    assert.deepEqual(signal(quota({windows:[{label:'5h',usedPercent:91},{label:'weekly',usedPercent:4}]})),{blocked:true,unit:'percent',remaining:9,source:'observed'});
    assert.deepEqual(signal(quota({remainingTokens:0,windows:[{label:'5h',usedPercent:2}]})),{blocked:true,unit:'tokens',remaining:0,source:'observed'});
    assert.equal(signal(quota({observedAt:iso(-400_000),cooldownUntil:iso(1200)})).blocked,true);
    assert.equal(signal(quota({observedAt:iso(-400_000),remainingRequests:0, resetAt:iso(1200)})).blocked,true);
    assert.equal(signal(quota({observedAt:iso(-400_000),windows:[{label:'day',usedPercent:100,resetAt:iso(1200)}]})).blocked,true);
    assert.deepEqual(signal(undefined,{...policy,estimate:{remainingPercent:88,validUntil:iso(0)}}),{source:'unknown',blocked:false});
    assert.equal(signal(quota({windows:[{label:'expired',usedPercent:100,resetAt:iso(-1)}]})).source,'manual');
});
test('a manual edit cannot inject observations, retain expired invented capacity or overwrite a newer rule',()=>{
    const body={priority:30,reservePercent:10,estimate:{remainingPercent:80,validUntil:iso(5_000)},expectedRevision:0};
    const saved=updateAccountRoutingPolicy(undefined,body,at);
    assert.equal(saved.revision,1);
    assert.deepEqual(updateAccountRoutingPolicy(saved,body,at+1),saved);
    assert.throws(()=>updateAccountRoutingPolicy(saved,{...body,priority:99},at),{code:'POLICY_CONFLICT'});
    for(const invalid of [{remainingPercent:-5},{remainingPercent:101},{remainingPercent:'10'},{validUntil:iso(-1)},{source:'provider'}])
        assert.throws(()=>updateAccountRoutingPolicy(undefined,{...body,estimate:{...body.estimate,...invalid}},at),{code:'QUOTA_ESTIMATE'});
    assert.throws(()=>updateAccountRoutingPolicy(undefined,{...body,quota:{}},at),{code:'MODEL_POLICY'});
    const cleared=updateAccountRoutingPolicy(saved,{...body,estimate:null,expectedRevision:1},at+1);
    assert.equal(cleared.estimate,undefined);assert.equal(cleared.revision,2);
});

test('quota counters expire independently and project token exhaustion cannot be hidden by a request balance', () => {
    const q = quota({ remainingRequests: 0, requestResetAt: iso(-1), remainingTokens: 10, tokenResetAt: iso(20_000), remainingProjectTokens: 0, projectTokenResetAt: iso(10_000) });
    assert.deepEqual(signal(q), { source: 'observed', unit: 'tokens', remaining: 0, blocked: true });
    assert.deepEqual(signal({ ...q, projectTokenResetAt: iso(-1) }), { source: 'observed', unit: 'tokens', remaining: 10, blocked: false });
    assert.deepEqual(signal({ ...q, projectTokenResetAt: iso(-1), tokenResetAt: iso(-1) }), signal());
});

test('subscription reserve uses the lowest current provider percentage without treating estimates as provider limits', () => {
    const snapshot = quota({observationSource:'official-runtime',windows:[
        {label:'5h',usedPercent:30,windowMinutes:300,resetAt:iso(60_000)},
        {label:'weekly',usedPercent:95,windowMinutes:10080,resetAt:iso(600_000)},
    ]});
    for (const provider of [{kind:'codex'}, {kind:'antigravity'}, {kind:'claude-cli',claudeSubscription:true}] as const) {
        const evaluate = (quota: Quota, accountRouting?: AccountRoutingPolicy) => routeQuotaSignal({quota,status:'ready'},{accountRouting},at,{provider});
        const signal = evaluate(snapshot);
        assert.deepEqual(signal,{source:'observed',unit:'percent',remaining:5,blocked:true});
        assert.match(quotaReserveDenial(signal,{},provider) ?? '', /5%.*5%/u);
        assert.deepEqual(evaluate({...snapshot,windows: snapshot.windows!.map(window => window.label === 'weekly' ? {...window,usedPercent:94} : window)}),
            {source:'observed',unit:'percent',remaining:6,blocked:false});
        assert.equal(evaluate(snapshot,{...policy,reservePercent:0}).blocked,false);
        assert.equal(evaluate({...snapshot,windows: snapshot.windows!.map(window => window.label === 'weekly' ? {...window,resetAt:iso(-1)} : window)}).remaining,70);
        const future = {...snapshot,windows:[{label:'weekly',usedPercent:100,observedAt:iso(1),resetAt:iso(600_000)}]};
        assert.deepEqual(evaluate(future),{source:'unknown',blocked:false});
        const estimate = {...policy,estimate:{remainingPercent:7,validUntil:iso(30_000)}};
        const stale = {...snapshot,observedAt:iso(-301_000),windows:[{label:'weekly',usedPercent:40,resetAt:iso(600_000)}]};
        assert.deepEqual(evaluate(stale),{source:'unknown',blocked:false});
        assert.deepEqual(evaluate(stale,estimate),{source:'unknown',blocked:false});
        assert.equal(quotaReserveDenial(evaluate(stale,estimate),{accountRouting:estimate},provider),undefined);
    }
    for (const provider of [{kind:'openai-compatible'}, {kind:'claude-cli'}] as const) {
        assert.equal(routeQuotaSignal({quota:snapshot,status:'ready'},{},at,{provider}).blocked,false);
    }
});

test('Antigravity usage is scoped to the model family reported by the runtime', () => {
    const snapshot = quota({windows:[
        {label:'Gemini 5h',bucketId:'antigravity-gemini',usedPercent:96,windowMinutes:300},
        {label:'Third party weekly',bucketId:'antigravity-third-party',usedPercent:82,windowMinutes:10080},
    ]});
    const route = (model?: string) => routeQuotaSignal({quota:snapshot,status:'ready'},{model},at,{provider:{kind:'antigravity'}});
    assert.deepEqual(route('gemini-4-hydrogen'),{source:'observed',unit:'percent',remaining:4,blocked:true});
    for (const model of ['claude-sonnet', 'gpt-oss']) {
        assert.deepEqual(route(model),{source:'observed',unit:'percent',remaining:18,blocked:false});
    }
    assert.deepEqual(route('opaque-default'),{source:'unknown',blocked:false});
    assert.deepEqual(route(),{source:'unknown',blocked:false});
});

test('a known official subscription reserve persists to its reset across polls', () => {
    const window = {label:'Gemini 5h',bucketId:'antigravity-gemini',usedPercent:95,windowMinutes:300,observedAt:iso(-600_000),resetAt:iso(60_000)};
    const route = {model:'gemini-4-hydrogen'};
    const provider = {kind:'antigravity'} as const;
    const evaluate = (quota: Quota) => routeQuotaSignal({quota,status:'ready'},route,at,{provider});
    const official = quota({observationSource:'official-runtime',windows:[window]});
    assert.deepEqual(evaluate(official),{source:'observed',unit:'percent',remaining:5,blocked:true});
    for (const change of [{resetAt:undefined}, {resetAt:iso(0)}, {resetAt:'unknown'}, {observedAt:iso(1)}, {observedAt:'unknown'}, {usedPercent:80}]) {
        assert.deepEqual(evaluate({...official,windows:[{...window,...change}]}),{source:'unknown',blocked:false});
    }
    assert.deepEqual(evaluate({...official,observationSource:'provider-headers'}),{source:'unknown',blocked:false});
    assert.deepEqual(evaluate({...official,windows:[{...window,usedPercent:40,observedAt:iso(-1_000)}]}),
        {source:'observed',unit:'percent',remaining:60,blocked:false});
});

test('personal reserve preserves low official observations until reset and cannot lower the operator floor',()=>{
    const provider={kind:'codex'} as const;
    const observed=quota({observationSource:'official-runtime',observedAt:iso(-301_000),
        windows:[{label:'weekly',usedPercent:92,resetAt:iso(600_000)}]});
    const account = {quota:observed,status:'ready'} as const;
    assert.equal(routeQuotaSignal(account,{},at,{provider}).source,'unknown');
    assert.equal(routeQuotaSignal(account,{},at,{provider,reservePercent:10}).blocked,true);
    assert.equal(routeQuotaSignal(account,{accountRouting:policy},at,{provider,reservePercent:1}).blocked,true);
    assert.equal(routeQuotaSignal(account,{},at+600_001,{provider,reservePercent:10}).blocked,false);
});
