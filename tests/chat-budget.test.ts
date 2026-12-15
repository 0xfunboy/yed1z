import test from 'node:test';
import assert from 'node:assert/strict';
import type { Run } from '../src/contracts.ts';
import type { TeamProfile } from '../src/team-contracts.ts';
import { chatLimits, resumedChatBudget } from '../src/orchestration/chat-budget.ts';
import { chatCanResume } from '../src/shared/chat-resume.ts';
import { LEGACY_TEAM_LIMITS } from '../src/team-profile.ts';

const defaults={maxModelCalls:32_768,maxDurationMs:604_800_000,maxOutputTokens:67_108_864};
const legacy:TeamProfile={id:'team',projectId:'test',version:0,source:'legacy',updatedAt:'2026-01-01',roles:[],limits:{...LEGACY_TEAM_LIMITS}};
const custom:TeamProfile={...legacy,source:'configured',limits:{...legacy.limits,maxModelCalls:35,maxDurationMs:180_000,maxOutputTokens:16_384}};
const prior={maxModelCalls:512,callsUsed:143,maxOutputTokens:1_048_576,outputTokensUsed:32768};
function stopped(budget:Run['budget'], teamProfile?:TeamProfile) {
    return {mode:'chat',status:'interrupted',budget,spec:{teamProfile}} as Run;
}

test('multi-day defaults lift partially spent legacy chat budgets only on resume',()=>{
    for(const profile of [legacy,undefined]){
        const run=stopped({...prior},profile);
        assert.deepEqual(resumedChatBudget(run),{...prior,...defaults});
        assert.deepEqual(run.budget,prior);
    }
    const customRun=stopped({...prior,...chatLimits(custom),callsUsed:3,outputTokensUsed:1000},custom);
    assert.deepEqual(resumedChatBudget(customRun,legacy),customRun.budget);
    const reduced=resumedChatBudget(stopped({...prior,...defaults},legacy),custom);
    assert.equal(reduced.maxModelCalls-prior.callsUsed,35);
    assert.equal(reduced.maxDurationMs,180_000);
    assert.equal(reduced.maxOutputTokens-prior.outputTokensUsed,16384);
    assert.deepEqual(resumedChatBudget(stopped(reduced,legacy)),reduced);
});

test('multi-day renewal extends only the spent allowance and retains cumulative metering',()=>{
    const remaining={...prior,...defaults,callsUsed:32768,historyReads:true};
    const renewed=resumedChatBudget(stopped(remaining,legacy));
    assert.deepEqual(renewed,{...remaining,maxModelCalls:65536});
    const lowOutput={...renewed,outputTokensUsed:defaults.maxOutputTokens-127};
    const again=resumedChatBudget(stopped(lowOutput,legacy));
    assert.deepEqual(again,{...lowOutput,maxOutputTokens:lowOutput.outputTokensUsed+defaults.maxOutputTokens});
    assert.deepEqual(resumedChatBudget(stopped(again,legacy)),again);
});

test('multi-day history overflow offers a compact resume only after recorded work',()=>{
    const run=stopped(prior);
    run.status='failed';
    run.errorCode='CONTEXT';
    run.tasks=[];
    assert.equal(chatCanResume(run),false);
    run.tasks=[{role:'primary',evidenceIds:['ev1']} as Run['tasks'][number]];
    assert.equal(chatCanResume(run),true);
    run.operations=[{state:'uncertain'} as NonNullable<Run['operations']>[number]];
    assert.equal(chatCanResume(run),false);
});
