import type { ModelRoute } from '../contracts.ts';

// The order is shared by the composer, settings, API and the local engine profiles.
// A route can implement a sparse subset, including an explicit off switch.
export const reasoningScale = ['none','minimal','low','medium','high','xhigh','max'] as const;

export function orderedReasoningEfforts(levels: readonly string[], toggle = false): string[] {
    return reasoningScale.filter(level => levels.includes(level) && (!toggle || level === 'none' || level === 'low'));
}

export function defaultReasoningEffort(route: Pick<ModelRoute, 'supportedReasoningEfforts'>): 'low' | undefined {
    return route.supportedReasoningEfforts?.includes('low') ? 'low' : undefined;
}
