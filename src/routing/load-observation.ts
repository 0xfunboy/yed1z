import { needsStrixReclaim } from '../strix-cold.ts';
import { pinnedFetch, readJSON } from '../adapters/http-utils.ts';
import type { LoadProbe, LoadProbeTarget, PressureProfile, ProviderLoadObservation } from '../load-types.ts';
export type { LoadProbe, LoadProbeTarget, ProviderLoadObservation } from '../load-types.ts';

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 1_000_000;
const domains: Record<PressureProfile, { nodes: string[]; groups: string[] }> = {
    'rtx-3090-v1': { nodes: ['accelerator-llm'], groups: ['cuda3090-memory'] },
    'dual-strix-v1': { nodes: ['01-COMPUTE', '02-COMPUTE'], groups: ['strix01-memory', 'strix02-memory'] }
};
function invalid(): never { throw new Error('LOAD_SCHEMA'); }
function config(probe: LoadProbe): { url: URL; timeoutMs: number; maxAgeMs: number } {
    const url = new URL(probe.url);
    if (!['llama-slots', 'json'].includes(probe.kind) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('LOAD_CONFIG');
    if (probe.capacity !== undefined && (!isCount(probe.capacity) || probe.capacity < 1 || probe.capacity > 1024)) throw new Error('LOAD_CONFIG');
    if (probe.pressureProfile !== undefined && (probe.kind !== 'json' || typeof probe.pressureProfile !== 'string' ||
        !Object.hasOwn(domains, probe.pressureProfile) || (probe.capacity !== undefined && probe.capacity !== 1))) throw new Error('LOAD_CONFIG');
    if (probe.secretEnv !== undefined && !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(probe.secretEnv)) throw new Error('LOAD_CONFIG');
    const timeoutMs = probe.timeoutMs ?? 1500, maxAgeMs = probe.maxAgeMs ?? 6000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 10000 || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 100 || maxAgeMs > 60000) throw new Error('LOAD_CONFIG');
    return { url, timeoutMs, maxAgeMs };
}

/** Public validation for config loading. Does not make a network request. */
export function validateLoadProbe(probe: LoadProbe, groups?: string[]): void {
    config(probe);
    if (probe.pressureProfile && groups && !domains[probe.pressureProfile].groups.every(id => groups.includes(id)))
        throw new Error('LOAD_CONFIG');
}

/** A loopback tunnel can terminate on the wrong bridge. An idle counter alone
 * cannot attest a protected destination, even when the response is genuine. */
function verifyDomain(raw: Record<string, unknown>, profile: PressureProfile): void {
    const { groups, nodes } = domains[profile];
    const pressure = raw.pressure as Record<string, unknown>;
    if (raw.protocol !== 'yed1z-node/1' || raw.scope !== 'registered-ingress' || raw.durable !== true || raw.ok !== true ||
        !Number.isSafeInteger(raw.generation) || Number(raw.generation) < 1 || (raw.capacity !== 0 && raw.capacity !== 1) ||
        !isCount(raw.queuedRequests) || !isCount(raw.activeRequests) || !isCount(raw.uncertainRequests) ||
        raw.activeRequests + raw.uncertainRequests > 1 || (raw.uncertainRequests > 0 && raw.capacity !== 0) ||
        !Array.isArray(raw.resources) || raw.resources.length !== groups.length ||
        pressure?.profile !== profile || !Array.isArray(pressure.nodes)) invalid();
    const resources = raw.resources;
    for (const id of groups) {
        const resource = resources.find(r => r?.id === id);
        if (resource?.capacity !== 1 || resource.active !== raw.activeRequests + raw.uncertainRequests ||
            resource.quarantined !== (raw.uncertainRequests > 0)) invalid();
    }
    // A veto may omit unreachable nodes. A green light requires the entire
    // ordered set. The bridge validates the readings; no raw metrics leave here.
    const samples = pressure.nodes;
    if (samples.length > nodes.length || (pressure.ok && (pressure.reason !== 'OK' || samples.length !== nodes.length))) invalid();
    let previous = -1;
    for (const sample of samples) {
        const index = nodes.indexOf(sample?.node);
        if (index <= previous) invalid();
        previous = index;
    }
}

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
    if (probe.pressureProfile) verifyDomain(raw, probe.pressureProfile);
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
    if (observation.kind !== probe.kind || observation.pressureProfile !== probe.pressureProfile)
        return { ...observation, status: 'unknown', reason: 'Il controllo del carico è cambiato. Attendo una nuova misura.' };
    if (observation.status === 'unknown' && !observation.observedAt) return observation;
    const observedAt = observation.observedAt ? Date.parse(observation.observedAt) : NaN;
    const age = now - observedAt;
    const maximum = probe.maxAgeMs ?? 6000;
    if (!Number.isFinite(observedAt) || age < -1000 || age > maximum || (observation.expiresAt && Date.parse(observation.expiresAt) < now))
        return { ...observation, status: 'stale', reason: 'Il dato di carico è scaduto; attendo un nuovo campione dal motore.' };
    return observation;
}

function protectionReason(code: string): string {
    if (code === 'PRESSURE_CUDA_FOREIGN') return 'Un processo esterno sta usando la RTX 3090. Attendo che liberi la GPU.';
    if (code === 'PRESSURE_CUDA_ENGINE') return 'Lo stato del motore sulla RTX 3090 non è confermato. Attendo una nuova verifica.';
    if (code === 'PRESSURE_CUDA_QUEUE') return 'Il motore sulla RTX 3090 ha richieste attive o in coda. Attendo che si liberi.';
    if (code === 'PRESSURE_CUDA_VRAM') return 'Memoria video insufficiente sulla RTX 3090. Attendo che si liberi spazio in VRAM.';
    if (code === 'PRESSURE_CUDA_SAMPLE') return 'Misure di accelerator-llm incomplete. Attendo dati aggiornati sulla RTX 3090.';
    if (code === 'PRESSURE_CUDA_THERMAL') return 'Temperatura elevata sulla RTX 3090. Attendo che la GPU si raffreddi.';
    if (code === 'PRESSURE_RAM') return 'Memoria RAM disponibile insufficiente. Attendo che si liberi spazio.';
    if (code === 'PRESSURE_SWAP') return 'Memoria di swap insufficiente. Attendo che il nodo recuperi spazio.';
    if (code === 'PRESSURE_PSI') return 'Memoria sotto pressione. Il nodo è rallentato e attende che il carico scenda.';
    if (code === 'PRESSURE_ARCHIVE') return 'Archiviazione in corso. Il nodo attende che la copia termini.';
    if (['PRESSURE_RECOVERY','PRESSURE_COOLDOWN'].includes(code)) return 'Pausa di sicurezza del nodo. Il carico verrà ricontrollato automaticamente.';
    if (code.startsWith('PRESSURE_SAMPLE_') || code === 'PRESSURE_GUARD') return 'Verifica della memoria incompleta. Attendo misure valide da entrambi i nodi.';
    if (code === 'PRESSURE_RESIDENT_CONFLICT') return 'Lo stato dei motori sui due nodi non coincide. Attendo una nuova verifica.';
    if (code === 'PRESSURE_THERMAL') return 'Temperatura elevata. Attendo il raffreddamento dei nodi.';
    return 'Memoria sotto pressione. Il nodo sospende le nuove richieste finché il margine torna sufficiente.';
}

/** One bounded GET to the exact operator-configured endpoint. No autodiscovery. */
export async function sampleProviderLoad(target: LoadProbeTarget, signal: AbortSignal): Promise<ProviderLoadObservation> {
    if (!target.loadProbe) throw new Error('LOAD_CONFIG');
    const probe = target.loadProbe, lastAttemptAt = new Date().toISOString();
    const base = { providerId: target.id, kind: probe.kind, lastAttemptAt, source: 'engine' as const,
        ...(probe.pressureProfile ? { pressureProfile: probe.pressureProfile } : {}) };
    let attempt: AbortSignal | undefined;
    try {
        const validated = config(probe);
        attempt = AbortSignal.any([signal, AbortSignal.timeout(validated.timeoutMs)]);
        const secret = probe.secretEnv ? process.env[probe.secretEnv] : undefined;
        if (probe.secretEnv && !secret) throw new Error('LOAD_CONFIG');
        const response = await pinnedFetch(validated.url, { method: 'GET', signal: attempt, headers: { accept: 'application/json', 'cache-control': 'no-cache', ...(secret ? { authorization: 'Bearer ' + secret } : {}) } });
        if (!response.ok) { await response.body?.cancel(); throw new Error('LOAD_HTTP_' + response.status); }
        const payload=await readJSON(response, attempt, 512 * 1024);
        const values = counters(payload, probe);
        let switchProtection: string | undefined;
        if (probe.pressureProfile==='dual-strix-v1' && target.id==='strix-nixlab1214' && !values.protection && !values.uncertainRequests) {
            const { nodes, coldStartDeferred } = (payload as {pressure:{nodes:Record<string,unknown>[],coldStartDeferred?:unknown}}).pressure;
            if (coldStartDeferred !== undefined && typeof coldStartDeferred !== 'boolean') invalid();
            for (const { resident, normalReserveKiB, gpuActiveKiB, reclaimReady } of nodes) {
                if (typeof resident !== 'string' || !['none','strix-qwen','strix-nixlab1214'].includes(resident) ||
                    typeof reclaimReady !== 'boolean' || typeof normalReserveKiB !== 'number' || typeof gpuActiveKiB !== 'number' ||
                    !Number.isSafeInteger(normalReserveKiB) || normalReserveKiB < 0 ||
                    !Number.isSafeInteger(gpuActiveKiB) || gpuActiveKiB < 0) invalid();
                if (!reclaimReady && needsStrixReclaim(resident,normalReserveKiB,gpuActiveKiB)) switchProtection='PRESSURE_COLD_NORMAL';
            }
            if (coldStartDeferred && nodes.some(n=>n.resident!=='strix-nixlab1214')) switchProtection='PRESSURE_COLD_DEFERRED';
        }
        if (probe.pressureProfile==='rtx-3090-v1' && !values.protection) {
            const blocked=(payload as {pressure:{blockedSwitches?:unknown}}).pressure.blockedSwitches;
            if (blocked!==undefined) {
                if (!Array.isArray(blocked) || blocked.length>3) invalid();
                for (const entry of blocked) {
                    if (typeof entry?.model!=='string' || entry.model.length>200 || entry.model===values.residentModel ||
                        !['PRESSURE_CUDA_VRAM','PRESSURE_PSI','PRESSURE_RAM','PRESSURE_SWAP'].includes(entry.reason)) invalid();
                    if (entry.model===target.activation?.expectedModel) switchProtection=entry.reason;
                }
            }
        }
        const observedMs = Date.now(), observedAt = new Date(observedMs).toISOString();
        // A cooldown advises the caller only. Missing or invalid timing never
        // clears the veto and must not manufacture a fresh ten-minute window.
        const until = probe.pressureProfile === 'dual-strix-v1' && values.protection === 'PRESSURE_RECOVERY'
            ? (payload as {pressure:{cooldownUntil?:unknown}}).pressure.cooldownUntil : undefined;
        const protectionUntil = typeof until === 'number' && Number.isSafeInteger(until) &&
            until > observedMs && until <= observedMs + 600_000 ? until : undefined;
        const saturated = !!switchProtection || (values.queuedRequests ?? 0) > 0 || (values.capacity !== undefined && values.activeRequests! >= values.capacity);
        const uncertain = values.capacity === undefined && values.activeRequests! > 0 && !saturated;
        return {
            ...base, ...values, ...(switchProtection ? {switchProtection} : {}), ...(protectionUntil ? {protectionUntil} : {}),
            status: values.uncertainRequests ? 'unknown' : saturated ? 'busy' : uncertain ? 'unknown' : 'available', observedAt,
            expiresAt: new Date(observedMs + validated.maxAgeMs).toISOString(),
            reason: values.uncertainRequests ? 'Il nodo conserva richieste incerte: risorse in quarantena fino alla riconciliazione.' : values.protection ? protectionReason(values.protection) :
                switchProtection === 'PRESSURE_COLD_DEFERRED' ? 'Avvio di DeepSeek in pausa dopo il controllo della memoria.' :
                switchProtection === 'PRESSURE_COLD_NORMAL' ? 'Avvio DeepSeek sospeso. Memoria libera insufficiente e recupero della cache non disponibile su almeno un nodo EVO.' :
                switchProtection ? 'Margine di memoria insufficiente per caricare questo modello sulla RTX 3090. Il modello residente rimane disponibile se libero.' : saturated ? 'Il motore segnala slot occupati o richieste in coda.' : uncertain ? 'Richieste attive osservate; capacità del motore non dichiarata.' : 'Contatori del motore osservati: capacità disponibile.'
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
