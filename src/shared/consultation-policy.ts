import type { ConsultationPolicy } from '../contracts.ts';

export const defaultConsultationPolicy: Readonly<ConsultationPolicy> = Object.freeze({
    dataPolicy: 'ask', maxCalls: 10, maxTokens: 100_000,
});

export const consultationLimits = { maxCalls: 100, maxTokens: 2_000_000 } as const;

export function sameConsultationPolicy(a: ConsultationPolicy, b: ConsultationPolicy): boolean {
    return a.dataPolicy === b.dataPolicy && a.maxCalls === b.maxCalls && a.maxTokens === b.maxTokens;
}
