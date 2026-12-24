import { pinnedFetch, readJSON } from '../adapters/http-utils.ts';
import type { LoadProbe, LoadProbeTarget, ProviderLoadObservation } from '../load-types.ts';
export type { LoadProbe, LoadProbeTarget, ProviderLoadObservation } from '../load-types.ts';

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 1_000_000;
function invalid(): never { throw new Error('LOAD_SCHEMA'); }
function config(probe: LoadProbe): { url: URL; timeoutMs: number; maxAgeMs: number } {
    const url = new URL(probe.url);
    if (!['llama-slots', 'json'].includes(probe.kind) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('LOAD_CONFIG');
    if (probe.capacity !== undefined && (!isCount(probe.capacity) || probe.capacity < 1 || probe.capacity > 1024)) throw new Error('LOAD_CONFIG');
    if (probe.secretEnv !== undefined && !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(probe.secretEnv)) throw new Error('LOAD_CONFIG');
    const timeoutMs = probe.timeoutMs ?? 1500, maxAgeMs = probe.maxAgeMs ?? 6000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 10000 || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 100 || maxAgeMs > 60000) throw new Error('LOAD_CONFIG');
    return { url, timeoutMs, maxAgeMs };
}

/** Public validation for config loading. Does not make a network request. */
export function validateLoadProbe(probe: LoadProbe): void { config(probe); }

function counters(payload: unknown, probe: LoadProbe): Pick<ProviderLoadObservation, 'activeRequests' | 'queuedRequests' | 'capacity' | 'residentModel' | 'uncertainRequests' | 'protection'> {
    if (probe.kind === 'llama-slots') {
        if (!Array.isArray(payload) || payload.length > 1024) invalid();
        let activeRequests = 0;
        const ids = new Set<number>();
        for (const slot of payload) {
            if (!slot || typeof slot !== 'object' || Array.isArray(slot) || typeof slot.is_processing !== 'boolean') invalid();
            if (slot.id !== undefined) {
                if (!isCount(slot.id) || ids.has(slot.id)) invalid();
                ids.add(slot.id);
            }
            if (slot.is_processing) activeRequests++;
        }
        // Slot count is observed capacity. An operator cap can only lower it.
        return { activeRequests, capacity: probe.capacity === undefined ? payload.length : Math.min(payload.length, probe.capacity) };
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) invalid();
    const raw = payload as Record<string, unknown>;
    if (!isCount(raw.activeRequests)) invalid();
    if (raw.queuedRequests !== undefined && !isCount(raw.queuedRequests)) invalid();
    if (raw.uncertainRequests !== undefined && !isCount(raw.uncertainRequests)) invalid();
    if (raw.capacity !== undefined && (!isCount(raw.capacity) || raw.capacity > 1024)) invalid();
    let protection: string | undefined;
    if (raw.protocol === 'yed1z-node/1' && raw.pressure !== undefined) {
        const pressure = raw.pressure as Record<string, unknown>;
        if (typeof pressure?.ok !== 'boolean') invalid();
        if (!pressure.ok) {
            if (raw.capacity !== 0 || typeof pressure.reason !== 'string' || !/^PRESSURE_[A-Z0-9_]{1,48}$/.test(pressure.reason)) invalid();
            protection = pressure.reason;
        }
    }
    const reported = raw.capacity as number | undefined;
    const capacity = probe.capacity === undefined ? reported : reported === undefined ? probe.capacity : Math.min(probe.capacity, reported);
    const residentModel = typeof raw.residentModel === 'string' && raw.residentModel.length <= 200 && !/[\x00-\x1f]/.test(raw.residentModel) ? raw.residentModel : undefined;
    return { activeRequests: raw.activeRequests, ...(protection ? { protection } : {}), ...(raw.queuedRequests !== undefined ? { queuedRequests: raw.queuedRequests as number } : {}), ...(capacity !== undefined ? { capacity } : {}), ...(residentModel ? { residentModel } : {}), ...(raw.uncertainRequests !== undefined ? { uncertainRequests: raw.uncertainRequests as number } : {}) };
}

/** Freshness must be evaluated when routing, not only when the polling timer runs. */
export function currentLoad(observation: ProviderLoadObservation | undefined, probe: LoadProbe, now = Date.now()): ProviderLoadObservation | undefined {
    if (!observation) return undefined;
    if (observation.kind !== probe.kind) return { ...observation, status: 'unknown', reason: 'Il probe configurato è cambiato; serve una nuova osservazione.' };
    if (observation.status === 'unknown' && !observation.observedAt) return observation;
    const observedAt = observation.observedAt ? Date.parse(observation.observedAt) : NaN;
    const age = now - observedAt;
    const maximum = probe.maxAgeMs ?? 6000;
    if (!Number.isFinite(observedAt) || age < -1000 || age > maximum || (observation.expiresAt && Date.parse(observation.expiresAt) < now))
        return { ...observation, status: 'stale', reason: 'Il dato di carico è scaduto; attendo un nuovo campione dal motore.' };
    return observation;
}

function protectionReason(code: string): string {
    if (code === 'PRESSURE_ARCHIVE') return 'Archiviazione in corso. Il nodo attende che la copia termini.';
    if (['PRESSURE_RECOVERY','PRESSURE_COOLDOWN'].includes(code)) return 'Pausa di sicurezza dopo un allarme di memoria. Il carico verrà ricontrollato automaticamente.';
    if (code.startsWith('PRESSURE_SAMPLE_') || code === 'PRESSURE_GUARD') return 'Verifica della memoria incompleta. Attendo misure valide da entrambi i nodi.';
    if (code === 'PRESSURE_RESIDENT_CONFLICT') return 'Lo stato dei motori sui due nodi non coincide. Attendo una nuova verifica.';
    if (code === 'PRESSURE_THERMAL') return 'Temperatura elevata. Attendo il raffreddamento dei nodi.';
    return 'Memoria sotto pressione. Il nodo sospende le nuove richieste finché il margine torna sufficiente.';
}

/** One bounded GET to the exact operator-configured endpoint. No autodiscovery. */
export async function sampleProviderLoad(target: LoadProbeTarget, signal: AbortSignal): Promise<ProviderLoadObservation> {
    if (!target.loadProbe) throw new Error('LOAD_CONFIG');
    const probe = target.loadProbe, lastAttemptAt = new Date().toISOString();
    const base = { providerId: target.id, kind: probe.kind, lastAttemptAt, source: 'engine' as const };
    let attempt: AbortSignal | undefined;
    try {
        const validated = config(probe);
        attempt = AbortSignal.any([signal, AbortSignal.timeout(validated.timeoutMs)]);
        const secret = probe.secretEnv ? process.env[probe.secretEnv] : undefined;
        if (probe.secretEnv && !secret) throw new Error('LOAD_CONFIG');
        const response = await pinnedFetch(validated.url, { method: 'GET', signal: attempt, headers: { accept: 'application/json', 'cache-control': 'no-cache', ...(secret ? { authorization: 'Bearer ' + secret } : {}) } });
        if (!response.ok) { await response.body?.cancel(); throw new Error('LOAD_HTTP_' + response.status); }
        const values = counters(await readJSON(response, attempt, 512 * 1024), probe);
        const observedAt = new Date().toISOString();
        const saturated = (values.queuedRequests ?? 0) > 0 || (values.capacity !== undefined && values.activeRequests! >= values.capacity);
        const uncertain = values.capacity === undefined && values.activeRequests! > 0 && !saturated;
        return {
            ...base, ...values, status: values.uncertainRequests ? 'unknown' : saturated ? 'busy' : uncertain ? 'unknown' : 'available', observedAt,
            expiresAt: new Date(Date.parse(observedAt) + validated.maxAgeMs).toISOString(),
            reason: values.uncertainRequests ? 'Il nodo conserva richieste incerte: risorse in quarantena fino alla riconciliazione.' : values.protection ? protectionReason(values.protection) : saturated ? 'Il motore segnala slot occupati o richieste in coda.' : uncertain ? 'Richieste attive osservate; capacità del motore non dichiarata.' : 'Contatori del motore osservati: capacità disponibile.'
        };
    } catch (error) {
        signal.throwIfAborted();
        const code = error instanceof Error ? error.message : '';
        const reason = attempt?.aborted ? 'Il probe del motore ha superato il timeout.'
            : /^LOAD_HTTP_\d{3}$/.test(code) ? 'Il probe del motore ha risposto HTTP ' + code.slice(-3) + '.'
            : code === 'LOAD_CONFIG' ? 'Configurazione del probe non valida.'
            : 'Carico del motore non verificabile: probe non raggiungibile o risposta non valida.';
        // A failed probe does not retain zeros (or old nonzero counts) as if current.
        return { ...base, status: 'unknown', reason };
    }
}
