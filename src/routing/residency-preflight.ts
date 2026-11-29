import type { Catalog } from '../catalog.ts';
import { isEngineReady } from '../adapters/lifecycle.ts';
import { residencyFence } from '../residency.ts';
import { AppError } from '../util.ts';
import type { Candidate } from './candidate.ts';

/** Eligibility reads share the caller's routing deadline. A slow cold engine
 * must not monopolize the wait budget of an already-approved alternative.
 * This never authorizes an eviction: activation repeats the fence under lease. */
export function checkAutonomousResidency(candidates: Candidate[], catalog: Catalog,
    signal: AbortSignal, deadline: number): Promise<void> | undefined {
    const managed = new Map(catalog.config.providers.filter(provider => provider.residency && provider.activation)
        .map(provider => [provider.id, provider]));
    const selected = new Set(candidates.filter(candidate => !candidate.unavailable && managed.has(candidate.provider.id))
        .map(candidate => candidate.provider.id));
    if (!selected.size) return;

    const unavailable = (id: string, reason: string) => {
        for (const candidate of candidates)
            if (!candidate.unavailable && candidate.provider.id === id)
                candidate.unavailable = { code: 'RESIDENCY_WAIT', status: 'busy', reason };
    };
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
        for (const id of selected)
            unavailable(id, 'La verifica della residenza richiede attesa; il budget configurato è esaurito.');
        return;
    }
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, remaining))]);
    return Promise.all([...selected].map(async id => {
        const provider = managed.get(id)!;
        try {
            if (!await isEngineReady(provider.activation!, bounded))
                await residencyFence(provider, catalog.config, catalog.telemetry, bounded);
            bounded.throwIfAborted();
        } catch (error) {
            signal.throwIfAborted();
            unavailable(id, bounded.aborted ? 'La verifica della residenza ha raggiunto il limite di attesa.'
                : error instanceof AppError ? error.message : 'Ammissione del nodo o misura di residenza non disponibile.');
        }
    })).then(() => {});
}
