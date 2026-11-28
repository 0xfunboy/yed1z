import test from 'node:test';
import assert from 'node:assert/strict';
import { routeQuotaSignal } from '../src/account-routing-policy.ts';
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
