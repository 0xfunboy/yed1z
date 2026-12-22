import test from 'node:test';
import assert from 'node:assert/strict';
import { builtInLocalReasoning, configuredReasoningEfforts, reasoningDispatch } from '../src/model-reasoning.ts';
import { defaultReasoningEffort } from '../src/shared/reasoning.ts';

test('local reasoning is scoped to the deployed provider and model with no duplicated Maya levels', () => {
    const local = {kind:'openai-compatible', tag:'local', baseUrl:'http://127.0.0.1:8000/v1'} as const;
    for (const [id, model, levels, template] of [
        ['cuda-qwen4', 'qwen4-35b-a3b-uncensored-gpu', ['none','low','high','xhigh'], true],
        ['cuda-qwen', 'qwen3.8-flash-next-iq3_s', ['none','low','medium','xhigh'], false],
        ['cuda-glm', 'glm-5.3-flash', ['none','low','high','max'], false],
        ['cuda-glm', 'glm-5.3-flash-abliterated', ['none','low','high','max'], false],
        ['cuda-deepseek', 'deepseek-v4.1-flash', ['none','low','high','max'], false],
        ['strix-nixlab1214', 'deepseek-v4.1-flash-1214-strixfold', ['none','minimal','low','medium','high','xhigh','max'], false],
        ['strix-deepseek', 'deepseek-v4.1-flash', ['none','low','medium','high','xhigh'], true],
        ['strix-qwen', 'qwen38-uncensored-gufo', ['none','low','medium','xhigh'], false],
    ] as const) {
        const profile = builtInLocalReasoning({...local, id}, model)!;
        assert.deepEqual(profile.supportedReasoningEfforts,levels);
        assert.deepEqual(reasoningDispatch(profile, defaultReasoningEffort(profile)), template
            ? {enableThinking:true, templateReasoningEffort:'low'} : {reasoningEffort:'low'});
        assert.deepEqual(reasoningDispatch(profile,'none'),template ? {enableThinking:false} : {reasoningEffort:'none'});
        assert.equal(builtInLocalReasoning({...local, id:'other'}, model),undefined);
        assert.equal(builtInLocalReasoning({...local, id, baseUrl:'https://cloud.example/v1'}, model),undefined);
    }
    assert.equal(builtInLocalReasoning({...local,id:'local-encoder'},'paraphrase-multilingual-MiniLM-L12-v2'),undefined);
    assert.throws(()=>configuredReasoningEfforts(['none','low','high'],'toggle'),/attivo/);
});
