import test from 'node:test';
import assert from 'node:assert/strict';
import { modelIdentity, modelPresentation } from '../src/model-identity.ts';
import type { ModelRoute } from '../src/contracts.ts';

test('exact upstream IDs match across cloud accounts, CLI defaults and separate local deployments stay distinct', () => {
    const route: ModelRoute = {id:'first',accountId:'primary',providerId:'cloud',enabled:true,label:'Cloud model',model:'gemini-4-hydrogen',nodeIds:[],resourceGroupIds:[],capabilities:['chat']};
    const cloud = {id:'cloud',kind:'openai-compatible' as const}, cli = {id:'cli',kind:'antigravity' as const};
    const second = {...route,id:'second',accountId:'other',providerId:cli.id};
    assert.equal(modelIdentity(route,cloud),modelIdentity(second,cli));
    assert.notEqual(modelIdentity({...route,model:'gemini-4-hydrogen-fast'},cloud),modelIdentity(second,cli));
    for (const model of ['current','default']) assert.notEqual(modelIdentity({...route,model},cli),modelIdentity({...second,model},cli));
    assert.notEqual(modelIdentity(route,{id:'strix',kind:'cluster'}),modelIdentity(route,{id:'cuda',kind:'cluster'}));
    assert.notEqual(modelIdentity(route,cloud),modelIdentity({...route,mayaAbliteration:{baseModel:route.model}},cloud));
    assert.deepEqual(modelPresentation({...route,model:'qwen38-uncensored-gufo'},{id:'legacy-cluster',kind:'cluster'}).tags,['FAST','LOCAL','NSFW']);
});
