import test from 'node:test';
import assert from 'node:assert/strict';
import { inferenceNodeIds, routeTopology, modelIdentity, modelPresentation } from '../src/model-identity.ts';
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

test('Qwen4 CUDA keeps the 35B catalogue rank and its operator label without merging deployments', () => {
    const provider = {id:'cuda-qwen4',tag:'local' as const,kind:'openai-compatible' as const};
    const route:ModelRoute = {id:'gpu',providerId:provider.id,accountId:'primary',model:'qwen4-35b-a3b-uncensored-gpu',
        label:'Qwen4 35B A3B · RTX 3090',nodeIds:['accelerator'],resourceGroupIds:['cuda3090-memory'],enabled:true,capabilities:['chat','tools']};
    const cpu = {...route,model:'qwen4-35b-a3b-uncensored'};
    assert.deepEqual(modelPresentation(route,provider),{tier:8,label:route.label,tags:['LOCAL','NSFW']});
    assert.equal(modelPresentation(cpu,provider).tier,modelPresentation(route,provider).tier);
    assert.notEqual(modelIdentity(cpu,provider),modelIdentity(route,provider));
});

test('specific route placement wins over shared locks, copied bindings defer to declared physical hosts', () => {
    const route = {nodeIds:['b','a'], resourceGroupIds:[]};
    const provider = {nodeIds:['a','b'], resourceGroupIds:[], inferenceHostNodeIds:['c']};
    assert.deepEqual(routeTopology({}, provider), {nodeIds:['a','b'], resourceGroupIds:[]});
    assert.deepEqual(inferenceNodeIds(route,provider),['c']);
    assert.deepEqual(inferenceNodeIds({...route,nodeIds:['b']},provider),['b']);
    const groups = [{id:'mesh',label:'Mesh',capacity:1,nodeIds:['b','a','a']}];
    assert.deepEqual(inferenceNodeIds({nodeIds:['a'],resourceGroupIds:['mesh']},{nodeIds:['a'],resourceGroupIds:['mesh']},groups),['a']);
    assert.deepEqual(inferenceNodeIds({...route,nodeIds:[],resourceGroupIds:['mesh']},{nodeIds:['c'],resourceGroupIds:[]},groups),['a','b']);
});
