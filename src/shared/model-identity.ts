import type { ModelRoute, Provider } from '../contracts.ts';

type ModelProvider = Pick<Provider, 'id' | 'tag'> & {kind:Provider['kind'] | 'cluster'};

export function localModel(provider: ModelProvider): boolean {
    return provider.tag === 'local' || provider.tag === 'cluster' || provider.kind === 'ollama' || provider.kind === 'cluster';
}

/** Exact upstream identity. A configured local engine can give two different
 * quantizations the same upstream ID. Its provider ID names that deployment. */
export function modelIdentity(route: ModelRoute, provider: ModelProvider): string {
    const nativeDefault = (provider.kind === 'codex' || provider.kind === 'antigravity') && ['', 'current', 'default'].includes(route.model.toLowerCase());
    if (nativeDefault) return JSON.stringify([provider.id,route.model,route.accountId,route.id]);
    return JSON.stringify([localModel(provider) ? provider.id : null, route.model, route.mayaAbliteration?.baseModel ?? null]);
}

interface Classification { tier: number; label?: string; flagship?: boolean; fast?: boolean }
const classifications: Record<string, Classification> = {
    'gpt-6.2-astra': {tier:10,label:'GPT-6.2 Astra',flagship:true},
    'gpt-6.2-sol': {tier:9,label:'GPT-6.2 Sol'},
    'gpt-6.1-terra': {tier:8,label:'GPT-6.1 Terra'},
    'gpt-6.1-sol': {tier:8,label:'GPT-6.1 Sol'},
    'gpt-6-sol': {tier:8,label:'GPT-6 Sol'},
    'gpt-6-luna': {tier:7,label:'GPT-6 Luna'},
    'gpt-5.6-sol': {tier:6,label:'GPT-5.6 Sol'},
    'gpt-5.6-terra': {tier:6,label:'GPT-5.6 Terra'},
    'gpt-5.6-luna': {tier:5,label:'GPT-5.6 Luna'},
    'gemini-4-hydrogen': {tier:10,label:'Gemini 4 Hydrogen',flagship:true},
    'claude-opus-4-6-thinking': {tier:10,label:'Claude Opus 4.6 (Thinking)',flagship:true},
    'claude-sonnet-4-6': {tier:9,label:'Claude Sonnet 4.6 (Thinking)'},
    'gpt-6-astra': {tier:9,label:'GPT-6 Astra'},
    'gemini-2.5-pro': {tier:7,label:'Gemini 2.5 Pro'},
    'gpt-oss-120b-medium': {tier:7,label:'GPT-OSS 120B (Medium)'},
    'gemini-3.8-flash': {tier:7,label:'Gemini 3.8 Flash'},
    'deepseek-v4.1-flash': {tier:7}, 'glm-5.3-flash': {tier:7}, 'glm-5.3-flash-abliterated': {tier:7},
    'qwen4-35b-a3b-uncensored': {tier:8, label:'Qwen4 35B A3B Uncensored'},
    'qwen38-uncensored-gufo': {tier:6,fast:true}, 'qwen3.8-flash-next-iq3_s': {tier:6},
    'gemma-4-31b-it': {tier:5,label:'Gemma 4 31B IT'}, 'gemini-2.5-flash': {tier:4,label:'Gemini 2.5 Flash'}
};
/** Product curation, independent of measured performance and account selection.
 * An operator's current quality estimate overrides the default display order. */
export function modelPresentation(route: ModelRoute, provider: ModelProvider, at = Date.now()) {
    const config = classifications[route.model.toLowerCase()];
    const estimate = route.routingEstimate;
    const age = estimate ? at - Date.parse(estimate.observedAt) : Infinity;
    const tier = estimate && age >= 0 && age <= (estimate.maxAgeMs ?? (estimate.source === 'measured' ? 1 : 30) * 86_400_000) && estimate.qualityTier !== undefined ? estimate.qualityTier : config?.tier ?? 0;
    const tags: string[] = [];
    if (config?.flagship) tags.push('SOTA');
    if (config?.fast || /(?:^|[^a-z])(?:flash|haiku|fast)(?:$|[^a-z])/i.test(route.model)) tags.push('FAST');
    if (localModel(provider)) tags.push('LOCAL');
    if (route.mayaAbliteration || /(?:abliterat|uncensored)/i.test(route.model + ' ' + route.label)) tags.push('NSFW');
    return {tier, tags, label:config?.label ?? route.label};
}
