import type { GenerationOptions } from './adapters/vendor/core/types.ts';
import type { ModelRoute, Provider } from './contracts.ts';
import { localInferenceSource } from './inference-sources.ts';
import { assert } from './util.ts';
import { orderedReasoningEfforts, reasoningScale } from './shared/reasoning.ts';

export type ReasoningEffortFormat = 'chat-completions' | 'template' | 'toggle';
const compatibleEfforts = new Set<string>(reasoningScale);

export function validReasoningEffort(value: unknown): value is string {
    return typeof value === 'string' && compatibleEfforts.has(value);
}

export function supportsOperatorReasoning(provider: Pick<Provider, 'kind' | 'id' | 'tag' | 'baseUrl'>): boolean {
    return provider.kind === 'openai-compatible' && localInferenceSource(provider);
}

export function configuredReasoningEfforts(value: unknown, format?: ReasoningEffortFormat): string[] {
    assert(Array.isArray(value) && value.length <= compatibleEfforts.size && value.every(level => compatibleEfforts.has(level)),
        400, 'REASONING', 'Livelli non validi per il protocollo Chat Completions.');
    if (format === 'toggle') assert(value.every(level => level === 'none' || level === 'low'),
        400, 'REASONING', 'Il controllo attivo o disattivo accetta soltanto none e low.');
    return orderedReasoningEfforts(value);
}

export function reasoningEffortFormat(value: unknown): ReasoningEffortFormat {
    assert(value === 'chat-completions' || value === 'template' || value === 'toggle', 400, 'REASONING', 'Formato del ragionamento non valido.');
    return value;
}

/** Exact deployed engine contracts, also reflected in the legacy Copilot profiles. */
export function builtInLocalReasoning(provider: Pick<Provider, 'kind' | 'id' | 'tag' | 'baseUrl'>, model: string):
    Pick<ModelRoute, 'supportedReasoningEfforts' | 'reasoningEffortFormat'> | undefined {
    if (!supportsOperatorReasoning(provider)) return;
    if (provider.id === 'strix-nixlab1214' && model === 'deepseek-v4.1-flash-1214-strixfold')
        return { supportedReasoningEfforts: [...reasoningScale], reasoningEffortFormat: 'chat-completions' };
    if (provider.id === 'cuda-qwen4' && model === 'qwen4-35b-a3b-uncensored-gpu')
        return { supportedReasoningEfforts: ['none', 'low', 'high', 'xhigh'], reasoningEffortFormat: 'template' };
    // The RTX 3090 Maya runtimes normalize medium to high and xhigh to max
    // for GLM and DeepSeek. Qwen uses its own names for the same three settings.
    if ((provider.id === 'cuda-glm' && ['glm-5.3-flash', 'glm-5.3-flash-abliterated'].includes(model)) ||
        (provider.id === 'cuda-deepseek' && model === 'deepseek-v4.1-flash'))
        return { supportedReasoningEfforts: ['none', 'low', 'high', 'max'], reasoningEffortFormat: 'chat-completions' };
    if ((provider.id === 'strix-qwen' && model === 'qwen38-uncensored-gufo') ||
        (provider.id === 'cuda-qwen' && model === 'qwen3.8-flash-next-iq3_s'))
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
    if (route.reasoningEffortFormat === 'toggle') return { enableThinking: effort !== 'none' };
    if (route.reasoningEffortFormat === 'template')
        return effort === 'none' ? { enableThinking: false } : { templateReasoningEffort: effort, enableThinking: true };
    return { reasoningEffort: effort };
}

/** Normalize explicit API requests before activation. In particular llama.cpp
 * launched with thinking off rejects a bare reasoning_effort on Qwen4. */
export function templateGenerationOptions(route: Pick<ModelRoute, 'reasoningEffortFormat' | 'supportedReasoningEfforts'>,
    options: GenerationOptions): GenerationOptions {
    if (route.reasoningEffortFormat !== 'template' && route.reasoningEffortFormat !== 'toggle') return options;
    const { reasoningEffort, templateReasoningEffort, enableThinking, ...rest } = options;
    const effort = templateReasoningEffort ?? reasoningEffort;
    if (effort === undefined) return options;
    assert(enableThinking === undefined || enableThinking === (effort !== 'none'),
        400, 'REASONING', 'Il livello selezionato e lo stato del ragionamento sono incompatibili.');
    return { ...rest, ...reasoningDispatch(route, validateReasoningSelection(route, effort)) };
}

/** Generation includes thinking, any tool arguments and the visible answer.
 * A target is not a reservation. The caller still has to fit the actual input
 * and enforce the project's remaining budget on every invocation. */
export function reasoningOutputTarget(route: Pick<ModelRoute, 'supportedReasoningEfforts' | 'contextWindow' | 'maxOutputTokens'>,
    effort: string | undefined): number {
    const levels = route.supportedReasoningEfforts;
    if (!effort || !levels?.includes(effort) || !route.contextWindow) return 0;
    const target = effort === 'max' || (effort === 'xhigh' && !levels.includes('max')) ? 65_536
        : effort === 'xhigh' ? 32_768 : effort === 'high' ? 16_384 : effort === 'medium' ? 8_192 : 0;
    return Math.min(target, route.maxOutputTokens ?? target, route.contextWindow);
}
