import type { DatabaseSync } from 'node:sqlite';
import type { SeedProvider } from './config.ts';
import { pinnedFetch, readBoundedText, readJSON, record } from './adapters/http-utils.ts';
import { speculativeCounts } from './adapters/speculative-counts.ts';
import { hash } from './util.ts';
import { engineModelStatus } from './adapters/engine-model-status.ts';
import { engineObservationHeaders } from './adapters/lifecycle.ts';

export { speculativeCounts } from './adapters/speculative-counts.ts';

async function onlyResident(modelsUrl: string, expected: string, headers: Record<string, string>, signal: AbortSignal): Promise<boolean> {
    const reply = await pinnedFetch(new URL(modelsUrl), { signal, headers });
    if (!reply.ok) { await reply.body?.cancel(); return false; }
    const payload = record(await readJSON(reply, signal, 128 * 1024));
    if (!Array.isArray(payload.data)) return false;
    const possible = payload.data.map(record).filter(row => engineModelStatus(row) !== 'standby');
    return possible.length === 1 && possible[0].id === expected && engineModelStatus(possible[0]) === 'ready';
}

export interface SpeculativeObservation {
    providerId: string;
    model: string;
    source: 'engine-prometheus';
    window: 'engine-lifetime';
    status: 'online' | 'stale';
    observedAt: string;
    accepted: number;
    drafted: number;
    percent: number;
}

export class SpeculativeTelemetry {
    private db: DatabaseSync;
    private sources = new Map<string, string>();
    private readings = new Map<string, SpeculativeObservation>();
    private maxAgeMs: number;

    constructor(db: DatabaseSync, providers: SeedProvider[], intervalMs: number) {
        this.db = db;
        this.maxAgeMs = intervalMs * 2 + 5000;
        for (const p of providers) {
            if (!p.enabled || p.sharedAccount === false || !['local','cluster'].includes(p.tag ?? '') || !p.activation) continue;
            const source = hash(JSON.stringify([p.activation.modelsUrl,p.activation.expectedModel,'verified-resident-v2']));
            this.sources.set(p.id,source);
            const row=db.prepare("SELECT sample FROM hardware_observations WHERE kind='speculative' AND id=? AND source=?").get(p.id,source);
            if (typeof row?.sample === 'string') this.readings.set(p.id,{ ...JSON.parse(row.sample), status:'stale' });
        }
    }

    async observe(p: SeedProvider, ready: boolean, signal: AbortSignal) {
        const source = this.sources.get(p.id), spec = p.activation;
        if (!source || !spec) return;
        const stale = () => {
            const old = this.readings.get(p.id);
            if (old) this.readings.set(p.id, { ...old, status: 'stale' });
        };
        if (!ready) { stale(); return; }
        const attempt = AbortSignal.any([signal, AbortSignal.timeout(1800)]);
        try {
            const metricsUrl = new URL(spec.modelsUrl);
            if (metricsUrl.search || metricsUrl.hash || metricsUrl.username || metricsUrl.password || !/\/v1\/models\/?$/.test(metricsUrl.pathname)) { stale(); return; }
            metricsUrl.pathname = metricsUrl.pathname.replace(/\/v1\/models\/?$/, '/metrics');
            const headers = engineObservationHeaders(spec);
            if (!await onlyResident(spec.modelsUrl, spec.expectedModel, headers, attempt)) { stale(); return; }
            const reply = await pinnedFetch(metricsUrl, { signal:attempt, headers:{...headers, accept:'text/plain'} });
            if (!reply.ok) { await reply.body?.cancel(); stale(); return; }
            const counts = speculativeCounts(await readBoundedText(reply,attempt,128 * 1024));
            if (!counts) { stale(); return; }

            // A shared endpoint can switch during the scrape.
            if (!await onlyResident(spec.modelsUrl, spec.expectedModel, headers, attempt)) { stale(); return; }
            signal.throwIfAborted();
            const sample: SpeculativeObservation = { providerId:p.id, model:spec.expectedModel, source:'engine-prometheus', window:'engine-lifetime',
                status:'online', observedAt:new Date().toISOString(), ...counts };
            this.db.prepare("INSERT INTO hardware_observations(kind,id,source,sample) VALUES('speculative',?,?,?) ON CONFLICT(kind,id) DO UPDATE SET source=excluded.source,sample=excluded.sample")
                .run(p.id, source, JSON.stringify(sample));
            this.readings.set(p.id,sample);
        } catch { stale(); }
    }

    snapshot(providerId?: string) {
        const samples = [...this.readings.values()]
            .filter(s => !providerId || s.providerId === providerId)
            .map(s => Date.now() - Date.parse(s.observedAt) > this.maxAgeMs ? { ...s, status:'stale' as const } : s);
        // Prefer the first configured live engine; when all probes are stale
        // choose the newest dated observation across them.
        return [...this.sources.keys()].map(id => samples.find(s=>s.providerId===id && s.status==='online')).find(Boolean)
            ?? samples.sort((a,b)=>b.observedAt.localeCompare(a.observedAt))[0];
    }
}
