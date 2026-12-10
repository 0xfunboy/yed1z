import type { ModelRoute } from '../contracts.ts';

export function defaultReasoningEffort(route: Pick<ModelRoute, 'supportedReasoningEfforts'>): 'low' | undefined {
    return route.supportedReasoningEfforts?.includes('low') ? 'low' : undefined;
}
