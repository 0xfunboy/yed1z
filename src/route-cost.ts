import { AppError } from './util.ts';
import type { RouteCostEstimate, RoutingEstimate } from './routing-types.ts';

/** Validate explicit metadata once at the API/config boundary. */
export function validateRouteCostEstimate(value: unknown): RouteCostEstimate {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'ROUTING_ESTIMATE', 'Stima del modello non valida.');
    const raw = value as Record<string, unknown>;
    const number = (key: string, max: number, optional = false): number | undefined => {
        const n = raw[key];
        if (n === undefined && optional) return undefined;
        if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > max) throw new AppError(400, 'ROUTING_ESTIMATE', 'Valore della stima non valido: ' + key);
        return n;
    };
    if (typeof raw.currency !== 'string' || !/^[A-Z]{3}$/.test(raw.currency) || !['operator', 'measured'].includes(String(raw.source)) || typeof raw.observedAt !== 'string' || !Number.isFinite(Date.parse(raw.observedAt)))
        throw new AppError(400, 'ROUTING_ESTIMATE', 'Dichiara valuta, origine e data della stima.');
    const loadMs = number('loadMs', 3_600_000, true), tokensPerSecond = number('tokensPerSecond', 1_000_000, true), qualityTier = number('qualityTier', 10, true), maxAgeMs = number('maxAgeMs', 366 * 86400000, true);
    if (tokensPerSecond === 0 || (qualityTier !== undefined && !Number.isInteger(qualityTier)) || (maxAgeMs !== undefined && maxAgeMs < 1000)) throw new AppError(400, 'ROUTING_ESTIMATE', 'Velocità, livello o durata della stima non validi.');
    return { currency: raw.currency, inputPerMillion: number('inputPerMillion', 1_000_000)!, outputPerMillion: number('outputPerMillion', 1_000_000)!, observedAt: raw.observedAt, source: raw.source as RouteCostEstimate['source'],
        ...(loadMs === undefined ? {} : { loadMs }), ...(tokensPerSecond === undefined ? {} : { tokensPerSecond }), ...(qualityTier === undefined ? {} : { qualityTier }), ...(maxAgeMs === undefined ? {} : { maxAgeMs }) };
}
export function freshRouteEstimate(value: RouteCostEstimate | undefined, at = Date.now()): RouteCostEstimate | undefined {
    if (!value) return;
    try {
        const checked = validateRouteCostEstimate(value), age = at - Date.parse(checked.observedAt);
        if (age < -1000 || age > (checked.maxAgeMs ?? (checked.source === 'measured' ? 86400000 : 30 * 86400000))) return;
        return checked;
    } catch { return; }
}
export function estimateRoute(profile: RouteCostEstimate | undefined, policy: 'least-cost' | 'fastest', inputTokens: number, outputTokens: number, resident = false): RoutingEstimate | undefined {
    const p = freshRouteEstimate(profile);
    if (!p) return;
    // Queue wait, prefill and tools are not estimated from decode speed.
    const serviceMs = p.tokensPerSecond && (resident || p.loadMs !== undefined) ? (resident ? 0 : p.loadMs!) + outputTokens / p.tokensPerSecond * 1000 : undefined;
    if (policy === 'fastest' && serviceMs === undefined) return;
    return { policy, source: 'estimate', currency: p.currency, cost: (inputTokens * p.inputPerMillion + outputTokens * p.outputPerMillion) / 1_000_000,
        ...(serviceMs === undefined ? {} : { serviceMs }), inputTokens, outputTokens, observedAt: p.observedAt, candidatesCompared: 1 };
}
