import { record } from './http-utils.ts';

export type EngineModelStatus = 'ready' | 'standby' | 'unknown';

/** Interpret a row from the direct engine's /v1/models endpoint.
 * OpenAI-style engines may report just the resident ID. Maya reports
 * status.value even for models that are catalogued but unloaded. */
export function engineModelStatus(row: unknown): EngineModelStatus {
    const model = record(row);
    if (typeof model.id !== 'string' || !model.id.trim()) return 'unknown';
    if (!Object.hasOwn(model, 'status')) return 'ready';
    const state = typeof model.status === 'string' ? model.status : record(model.status).value;
    if (typeof state !== 'string') return 'unknown';
    switch (state.trim().toLowerCase()) {
        case 'loaded':
        case 'ready':
        case 'running':
            return 'ready';
        case 'available':
        case 'unloaded':
        case 'loading':
        case 'unloading':
        case 'testing':
        case 'stopped':
        case 'standby':
            return 'standby';
        default:
            return 'unknown';
    }
}
