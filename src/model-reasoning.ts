import type { ModelRoute, Provider } from './contracts.ts';
import { localInferenceSource } from './inference-sources.ts';
import { assert } from './util.ts';

export type ReasoningEffortFormat = 'chat-completions' | 'template';
const compatibleEfforts = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

export function validReasoningEffort(value: unknown): value is string {
    return typeof value === 'string' && compatibleEfforts.has(value);
}

export function supportsOperatorReasoning(provider: Pick<Provider, 'kind' | 'id' | 'tag' | 'baseUrl'>): boolean {
    return provider.kind === 'openai-compatible' && localInferenceSource(provider);
}

export function configuredReasoningEfforts(value: unknown): string[] {
    assert(Array.isArray(value) && value.length <= compatibleEfforts.size && value.every(level => compatibleEfforts.has(level)),
        400, 'REASONING', 'Livelli non validi per il protocollo Chat Completions.');
    return [...new Set(value)];
}

export function reasoningEffortFormat(value: unknown): ReasoningEffortFormat {
    assert(value === 'chat-completions' || value === 'template', 400, 'REASONING', 'Formato del ragionamento non valido.');
    return value;
}

/** Exact deployed engine contracts, also reflected in the legacy Copilot profiles. */
export function builtInLocalReasoning(provider: Pick<Provider, 'kind' | 'id' | 'tag' | 'baseUrl'>, model: string):
    Pick<ModelRoute, 'supportedReasoningEfforts' | 'reasoningEffortFormat'> | undefined {
    if (!supportsOperatorReasoning(provider)) return;
    if (provider.id === 'strix-qwen' && model === 'qwen38-uncensored-gufo')
        return { supportedReasoningEfforts: ['none', 'low', 'medium', 'xhigh'], reasoningEffortFormat: 'chat-completions' };
    if (provider.id === 'strix-deepseek' && model === 'deepseek-v4.1-flash')
        return { supportedReasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'], reasoningEffortFormat: 'template' };
}

export function validateReasoningSelection(route: Pick<ModelRoute, 'supportedReasoningEfforts'>, value: unknown): string {
    assert(validReasoningEffort(value) && route.supportedReasoningEfforts?.includes(value),
        400, 'REASONING', 'Questo modello non offre il livello di ragionamento richiesto.');
    return value;
}

export function reasoningDispatch(route: Pick<ModelRoute, 'reasoningEffortFormat'>, effort: string | undefined) {
    if (effort === undefined) return {};
    if (route.reasoningEffortFormat === 'template')
        return effort === 'none' ? { enableThinking: false } : { templateReasoningEffort: effort, enableThinking: true };
    return { reasoningEffort: effort };
}
