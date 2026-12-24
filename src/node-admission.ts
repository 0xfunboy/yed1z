import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

export interface NodeResource { id: string; capacity: number; }
export type NodeJobStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'uncertain';
export interface NodeJob {
    id: string;
    generation: number;
    source?: 'native';
    holder: string;
    kind: 'inference' | 'embedding' | 'lifecycle';
    lifecycleAction?: string;
    resources: string[];
    requestDigest: string;
    status: NodeJobStatus;
    createdAt: string;
    updatedAt: string;
    reason?: string;
    resultDigest?: string;
    httpStatus?: number;
    reconciliation?: { actor: string; evidence: string; executorStopped: true; at: string; };
}
export class NodeAdmissionError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
const validId = (value: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const active = (job: NodeJob) => job.status === 'running' || job.status === 'uncertain';

/** Durable admission for one explicitly configured physical resource domain.
 * A restart fences the previous owner and quarantines its outstanding jobs.
 * Expiry and transport cancellation NEVER mean that the engine stopped. */
export class NodeAdmission {
    readonly generation: number;
    readonly holder = randomUUID();
    readonly resources: NodeResource[];
    readonly durable: boolean;
    private db: DatabaseSync;
    private closed = false;
    constructor(statePath: string = ':memory:', resources: NodeResource[] = [{ id: 'engine', capacity: 1 }]) {
        if (!resources.length || resources.length > 32 || new Set(resources.map(r => r.id)).size !== resources.length || resources.some(r => !validId(r.id) || !Number.isSafeInteger(r.capacity) || r.capacity < 1 || r.capacity > 64))
            throw new NodeAdmissionError(400, 'NODE_CONFIG', 'Risorse del nodo non valide.');
        this.resources = resources.map(r => ({ ...r }));
        this.durable = statePath !== ':memory:';
        if (this.durable) {
            if (!path.isAbsolute(statePath)) throw new NodeAdmissionError(400, 'NODE_CONFIG', 'Il journal del nodo richiede un percorso assoluto.');
            const parent = path.dirname(statePath);
            mkdirSync(parent, { recursive: true, mode: 0o700 });
            if (realpathSync(parent) !== path.resolve(parent) || (existsSync(statePath) && (!lstatSync(statePath).isFile() || lstatSync(statePath).isSymbolicLink()))) throw new NodeAdmissionError(400, 'NODE_CONFIG', 'Il journal deve essere un file regolare, senza alias simbolici.');
            const parentInfo = lstatSync(parent);
            if (process.platform !== 'win32' && ((parentInfo.mode & 0o022) !== 0 || process.getuid && parentInfo.uid !== process.getuid())) throw new NodeAdmissionError(400, 'NODE_CONFIG', 'La directory del journal deve appartenere al servizio e non essere scrivibile da altri utenti.');
        }
        this.db = new DatabaseSync(statePath);
        if (this.durable) chmodSync(statePath, 0o600);
        this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS node_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS node_jobs (id TEXT PRIMARY KEY, status TEXT NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS node_jobs_status ON node_jobs(status);');
        try { this.generation = this.transaction(() => {
            const schema = this.db.prepare("SELECT value FROM node_meta WHERE key='schema_version'").get() as {value:string} | undefined;
            if (schema && schema.value !== '1') throw new NodeAdmissionError(409,'NODE_SCHEMA','Versione del journal del nodo non supportata; non usare un runtime precedente sullo stato nuovo.');
            this.db.prepare("INSERT OR IGNORE INTO node_meta(key,value) VALUES('schema_version','1')").run();
            const resources = JSON.stringify(this.resources.slice().sort((a,b)=>a.id.localeCompare(b.id)));
            const previousResources = this.db.prepare("SELECT value FROM node_meta WHERE key='resources'").get() as {value:string} | undefined;
            const outstanding = this.db.prepare("SELECT COUNT(*) AS count FROM node_jobs WHERE status IN ('running','uncertain')").get() as {count:number};
            if (previousResources && previousResources.value !== resources && Number(outstanding.count)>0) throw new NodeAdmissionError(409,'NODE_RESOURCE_CONFIG_BUSY','Riconcilia i lavori pendenti prima di rinominare risorse o modificarne la capacità.');
            this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('resources',?)").run(resources);
            const previous = this.db.prepare("SELECT value FROM node_meta WHERE key='generation'").get() as { value: string } | undefined;
            const generation = Number(previous?.value ?? '0') + 1;
            this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('generation',?)").run(String(generation));
            for (const job of this.jobs('running')) this.put({ ...job, status: 'uncertain', updatedAt: new Date().toISOString(), reason: 'Il controller del nodo è ripartito; l’esito del lavoro precedente deve essere riconciliato.' });
            return generation;
        }); } catch(error) { this.db.close(); throw error; }
    }
    private transaction<T>(fn: () => T): T {
        this.db.exec('BEGIN IMMEDIATE');
        try { const value = fn(); this.db.exec('COMMIT'); return value; }
        catch (error) { this.db.exec('ROLLBACK'); throw error; }
    }
    private put(job: NodeJob): void { this.db.prepare('INSERT OR REPLACE INTO node_jobs(id,status,data) VALUES(?,?,?)').run(job.id, job.status, JSON.stringify(job)); }
    private current(): void {
        if (this.closed) throw new NodeAdmissionError(503, 'NODE_CLOSED', 'Il controller del nodo è fermo.');
        const row = this.db.prepare("SELECT value FROM node_meta WHERE key='generation'").get() as { value: string };
        if (Number(row.value) !== this.generation) throw new NodeAdmissionError(409, 'NODE_FENCED', 'Un nuovo controller ha preso in carico il nodo.');
    }
    jobs(status?: NodeJobStatus): NodeJob[] {
        const rows = status ? this.db.prepare('SELECT data FROM node_jobs WHERE status=? ORDER BY rowid DESC LIMIT 10000').all(status) : this.db.prepare('SELECT data FROM node_jobs ORDER BY rowid DESC LIMIT 10000').all();
        return rows.map(row => JSON.parse(String(row.data)) as NodeJob);
    }
    get(id: string): NodeJob | undefined {
        const row = this.db.prepare('SELECT data FROM node_jobs WHERE id=?').get(id);
        return row ? JSON.parse(String(row.data)) as NodeJob : undefined;
    }
    begin(input: { source?: 'native'; id?: string; requestDigest: string; kind: NodeJob['kind']; lifecycleAction?: string; resources?: string[]; expectedGeneration?: number; residency?: {revision:number; groups:string[]} }): { job: NodeJob; duplicate: boolean } {
        return this.transaction(() => {
            this.current();
            if (input.expectedGeneration !== undefined && input.expectedGeneration !== this.generation) throw new NodeAdmissionError(409, 'NODE_FENCED', 'La generazione del nodo è cambiata: rileggere stato e ricevuta.');
            const id = input.id ?? randomUUID();
            if (input.lifecycleAction !== undefined && (input.kind !== 'lifecycle' || !validId(input.lifecycleAction))) throw new NodeAdmissionError(400, 'NODE_JOB', 'Ricetta non valida.');
            if (!validId(id) || !/^[a-f0-9]{64}$/.test(input.requestDigest) || !['inference', 'embedding', 'lifecycle'].includes(input.kind)) throw new NodeAdmissionError(400, 'NODE_JOB', 'Identità o digest del lavoro non valido.');
            const resources = [...new Set(input.resources ?? this.resources.map(r => r.id))].sort();
            if (!resources.length || resources.some(id => !this.resources.some(r => r.id === id))) throw new NodeAdmissionError(400, 'NODE_RESOURCE', 'La richiesta usa risorse non registrate.');
            const previous = this.get(id);
            if (previous) {
                if (previous.requestDigest !== input.requestDigest || previous.kind !== input.kind || JSON.stringify(previous.resources) !== JSON.stringify(resources)) throw new NodeAdmissionError(409, 'NODE_ID_CONFLICT', 'Identità del lavoro già utilizzata per una richiesta differente.');
                return { job: previous, duplicate: true };
            }
            // Query active states directly, never a capped historical list.
            const outstanding = this.db.prepare("SELECT data FROM node_jobs WHERE status IN ('running','uncertain')").all().map(row => JSON.parse(String(row.data)) as NodeJob);
            for (const resource of resources) {
                const overlapping = outstanding.filter(job => job.resources.includes(resource));
                if (overlapping.some(job => job.status === 'uncertain')) throw new NodeAdmissionError(423, 'NODE_QUARANTINED', 'Risorsa in quarantena: l’esito di una richiesta precedente non è confermato.');
                const capacity = this.resources.find(r => r.id === resource)!.capacity;
                if (overlapping.length && (input.kind === 'lifecycle' || overlapping.some(job => job.kind === 'lifecycle')) || overlapping.length >= capacity)
                    throw new NodeAdmissionError(503, 'NODE_BUSY', 'Risorse del nodo occupate. La richiesta può attendere nella coda del coordinator.');
            }
            const revision=this.admissionRevision();
            if (input.residency && (input.kind!=='lifecycle' || input.residency.revision!==revision || JSON.stringify(input.residency.groups)!==JSON.stringify(resources)))
                throw new NodeAdmissionError(409,'RESIDENCY_CHANGED','Risorse o ammissioni cambiate dopo la verifica di residenza.');
            this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('admission_revision',?)").run(String(revision+1));
            const timestamp = new Date().toISOString();
            const job: NodeJob = { id, ...(input.source?{source:input.source}:{}), generation: this.generation, holder: this.holder, kind: input.kind, ...(input.lifecycleAction ? {lifecycleAction:input.lifecycleAction} : {}), resources, requestDigest: input.requestDigest, status: 'running', createdAt: timestamp, updatedAt: timestamp };
            this.put(job); // persisted before dispatch to the engine
            return { job, duplicate: false };
        });
    }
    assertRunning(expected: NodeJob): NodeJob {
        this.current();
        const job = this.get(expected.id);
        if (!job || job.status !== 'running' || job.holder !== this.holder || job.generation !== this.generation || job.requestDigest !== expected.requestDigest)
            throw new NodeAdmissionError(409, 'NODE_FENCED', 'Prenotazione del nodo non più valida.');
        return job;
    }
    pressureCooldownUntil(): number {
        this.current();
        return Number(this.db.prepare("SELECT value FROM node_meta WHERE key='pressure_cooldown_until'").get()?.value ?? 0);
    }
    coldStartDeferred(): boolean {
        this.current();
        const until = Number(this.db.prepare("SELECT value FROM node_meta WHERE key='strix_cold_until'").get()?.value ?? 0);
        return !Number.isSafeInteger(until) || until > Date.now();
    }
    private startPressureCooldown(): void {
        this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('pressure_cooldown_until',?)").run(String(Date.now() + 600_000));
    }
    /** Commit only the live, exclusive startup lease. No previously uncertain
     * receipt can be rewritten or released through this path. */
    failStoppedStartup(expected: NodeJob, revision: number): NodeJob {
        return this.failColdStart(expected,revision,'NODE_START_FAILED_STOPPED');
    }
    deferColdStart(expected: NodeJob, revision: number): NodeJob {
        return this.failColdStart(expected,revision,'NODE_COLD_RESERVE');
    }
    private failColdStart(expected: NodeJob, revision: number, reason: 'NODE_START_FAILED_STOPPED' | 'NODE_COLD_RESERVE'): NodeJob {
        return this.transaction(() => {
            const job = this.assertRunning(expected);
            const state = this.snapshot();
            if (!state.durable || !Number.isSafeInteger(revision) || revision !== state.admissionRevision ||
                state.activeRequests !== 1 || state.uncertainRequests || state.queuedRequests ||
                job.kind !== 'lifecycle' || job.lifecycleAction !== 'strix-nixlab1214' ||
                job.resources.length !== 2 || job.resources[0] !== 'strix01-memory' || job.resources[1] !== 'strix02-memory')
                throw new NodeAdmissionError(409, 'NODE_FENCED', 'Prenotazione esclusiva Dual Strix non confermata.');
            const receipt: NodeJob = { ...job, status: 'failed', reason,
                httpStatus: 503, updatedAt: new Date().toISOString() };
            if (reason === 'NODE_START_FAILED_STOPPED') this.startPressureCooldown();
            else this.db.prepare("INSERT OR REPLACE INTO node_meta(key,value) VALUES('strix_cold_until',?)").run(String(Date.now() + 120_000));
            this.put(receipt);
            return receipt;
        });
    }
    settle(id: string, status: Exclude<NodeJobStatus, 'running'>, details: Pick<NodeJob, 'reason' | 'resultDigest' | 'httpStatus'> = {}): void {
        if (this.closed) return;
        this.transaction(() => {
            this.current();
            const job = this.get(id);
            if (!job || job.generation !== this.generation || job.holder !== this.holder || job.status !== 'running') return;
            if (job.lifecycleAction === 'pressure-release' && status === 'completed') this.startPressureCooldown();
            this.put({ ...job, ...details, status, updatedAt: new Date().toISOString() });
        });
    }
    reconcile(id: string, input: { outcome: 'completed' | 'failed' | 'cancelled'; executorStopped: boolean; evidence: string; actor: string; expectedGeneration: number }): NodeJob {
        return this.transaction(() => {
            this.current();
            if (input.expectedGeneration !== this.generation) throw new NodeAdmissionError(409, 'NODE_FENCED', 'La generazione del nodo è cambiata.');
            const job = this.get(id);
            if (!job) throw new NodeAdmissionError(404, 'NODE_JOB', 'Lavoro non trovato.');
            if (job.status !== 'uncertain') throw new NodeAdmissionError(409, 'NODE_STATE', 'Soltanto un lavoro incerto può essere riconciliato.');
            if (input.executorStopped !== true || !['completed','failed','cancelled'].includes(input.outcome) || typeof input.evidence !== 'string' || input.evidence.trim().length < 8 || input.evidence.length > 4000 || typeof input.actor !== 'string' || !input.actor.trim() || input.actor.length > 120)
                throw new NodeAdmissionError(400, 'NODE_RECONCILIATION', 'Servono esito, prova della terminazione e operatore responsabile.');
            const at = new Date().toISOString();
            const result: NodeJob = { ...job, status: input.outcome, updatedAt: at, reconciliation: { actor: input.actor, evidence: input.evidence.trim(), executorStopped: true, at } };
            this.put(result); return result;
        });
    }
    private admissionRevision(): number {
        return Number(this.db.prepare("SELECT value FROM node_meta WHERE key='admission_revision'").get()?.value ?? 0);
    }
    snapshot() {
        this.current();
        const rows = this.db.prepare("SELECT data FROM node_jobs WHERE status IN ('running','uncertain')").all().map(row => JSON.parse(String(row.data)) as NodeJob);
        return { protocol: 'yed1z-node/1', admissionRevision:this.admissionRevision(), generation: this.generation, durable: this.durable, activeRequests: rows.filter(r => r.status === 'running').length,
            uncertainRequests: rows.filter(r => r.status === 'uncertain').length, queuedRequests: 0,
            capacity: rows.some(r => r.status === 'uncertain' || r.kind === 'lifecycle') ? 0 : Math.min(...this.resources.map(r => r.capacity)),
            resources: this.resources.map(r => ({ ...r, active: rows.filter(job => job.resources.includes(r.id) && active(job)).length, quarantined: rows.some(job => job.resources.includes(r.id) && job.status === 'uncertain') })) };
    }
    close(): void {
        if (this.closed) return;
        try { for (const job of this.jobs('running')) if (job.generation === this.generation && job.holder === this.holder) this.settle(job.id, 'uncertain', { reason: 'Controller fermato prima della conferma di completamento.' }); }
        catch { /* A newer owner already fenced and quarantined our jobs. */ }
        this.closed = true; this.db.close();
    }
}
