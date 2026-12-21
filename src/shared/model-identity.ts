import type { InferenceProvenance, ModelRoute, Provider, ResourceGroup } from '../contracts.ts';
import { localInferenceSource } from './inference-sources.ts';

type ModelProvider = Pick<Provider, 'id' | 'tag'> & {kind:Provider['kind'] | 'cluster'};

export function localModel(provider: ModelProvider): boolean {
    return provider.tag === 'local' || provider.tag === 'cluster' || provider.kind === 'ollama' || provider.kind === 'cluster';
}

export type InferenceOrigin = InferenceProvenance['origin'];

export function inferenceOrigin(provider: Pick<Provider, 'id' | 'kind' | 'tag' | 'baseUrl'> | undefined): InferenceOrigin {
    if (!provider) return 'endpoint';
    if (['gemrouter', 'codex', 'antigravity', 'claude-cli'].includes(provider.kind) || provider.tag === 'gemrouter') return 'cloud';
    if (localModel(provider)) return 'local';
    // Historical compatible endpoints can lack a tag. Use their private host
    // for display only. Pooling, admission and access still require explicit configuration.
    if (!provider.tag && provider.kind === 'openai-compatible' && localInferenceSource({...provider, tag:'local'})) return 'local';
    if (provider.tag === 'cloud' || ['openai-responses', 'gemini', 'anthropic'].includes(provider.kind)) return 'cloud';
    return 'endpoint';
}

export function inferenceProvenance(route: ModelRoute, provider: Provider): InferenceProvenance {
    return {
        providerLabel: provider.label,
        modelLabel: route.label === route.model ? modelPresentation(route, provider).label : route.label,
        origin: inferenceOrigin(provider)
    };
}

/** Exact upstream identity. A configured local engine can give two different
 * quantizations the same upstream ID. Its provider ID names that deployment. */
export function modelIdentity(route: ModelRoute, provider: ModelProvider): string {
    const nativeDefault = (provider.kind === 'codex' || provider.kind === 'antigravity') && ['', 'current', 'default'].includes(route.model.toLowerCase());
    if (nativeDefault) return JSON.stringify([provider.id,route.model,route.accountId,route.id]);
    return JSON.stringify([localModel(provider) ? provider.id : null, route.model, route.mayaAbliteration?.baseModel ?? null]);
}

type Topology = Pick<ModelRoute, 'nodeIds' | 'resourceGroupIds'>;

export function sameNodeIds(left: string[], right: string[]): boolean {
    return left.length === right.length && left.every(id => right.includes(id));
}

/** Seed/discovery can refresh inherited bindings without erasing a route's own placement. */
export function routeTopology(route: Partial<Topology> | undefined, current: Topology, previous: Topology = current): Topology {
    if (!route) return {nodeIds: current.nodeIds, resourceGroupIds: current.resourceGroupIds};
    return {
        nodeIds: !route.nodeIds || sameNodeIds(route.nodeIds, previous.nodeIds ?? []) ? current.nodeIds : route.nodeIds,
        resourceGroupIds: !route.resourceGroupIds || sameNodeIds(route.resourceGroupIds, previous.resourceGroupIds ?? []) ? current.resourceGroupIds : route.resourceGroupIds,
    };
}

/** Placement identifies the installation selected by a user. Capacity locks are
 * resolved separately and can cover more nodes than an individual route. */
export function inferenceNodeIds(route: Pick<ModelRoute, 'nodeIds' | 'resourceGroupIds'>, provider: Pick<Provider, 'nodeIds' | 'resourceGroupIds' | 'inferenceHostNodeIds'>, groups: readonly ResourceGroup[] = []): string[] {
    const groupNodes = (ids: string[]) => groups.filter(group => ids.includes(group.id)).flatMap(group => group.nodeIds);
    const nodes = route.nodeIds ?? [], routeGroups = route.resourceGroupIds ?? [];
    const providerNodes = provider.nodeIds ?? [], providerGroups = provider.resourceGroupIds ?? [];
    const explicitGroups = !sameNodeIds(routeGroups, providerGroups) ? groupNodes(routeGroups) : [];
    const locations = [
        !sameNodeIds(nodes, providerNodes) ? nodes : [],
        provider.inferenceHostNodeIds ?? [],
        explicitGroups,
        providerNodes,
        groupNodes(providerGroups)
    ];
    return [...new Set(locations.find(location => location.length))].sort();
}

/** Accounts rotate only within the selected provider and local installation. */
export function providerModelIdentity(route: ModelRoute, provider: Provider, groups: readonly ResourceGroup[] = []): string {
    return JSON.stringify([provider.id, modelIdentity(route, provider), localModel(provider) ? inferenceNodeIds(route, provider, groups) : []]);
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
    'deepseek-v4.1-flash': {tier:7}, 'deepseek-v4.1-flash-1214-strixfold': {tier:7},
    'deepseek-v4.1-flash-q2-kirei': {tier:7}, 'deepseek-v4.1-flash-1214-maya-xs': {tier:7},
    'glm-5.3-flash': {tier:7}, 'glm-5.3-flash-abliterated': {tier:7},
    'qwen4-35b-a3b-uncensored': {tier:8, label:'Qwen4 35B A3B Uncensored'},
    'qwen4-35b-a3b-uncensored-gpu': {tier:8}, 'qwen4-35b-a3b-evo': {tier:8},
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
