import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runProcess, type ProcessResult } from './execution/process.ts';
import { NodeAdmissionError, type NodeAdmission, type NodeJob } from './node-admission.ts';
import { hasResident, shouldDrain, NodePressureGuard, type NodePressureAssessment } from './node-pressure.ts';
import type { NodeBridgeOptions } from './node-bridge.ts';

export interface PressureConfig {
    profile: 'dual-strix-v1';
    release: {argv: string[]; cwd: string};
}
const targets = ['strix-qwen', 'strix-nixlab1214'] as const;
type Target = typeof targets[number];
export type StrixGuard = Pick<NodePressureGuard, 'check' | 'confirmStopped'>;

/** No native endpoint or alternate mount can opt out of the physical pair. */
export function validateDomain(options: NodeBridgeOptions) {
    const config = options.pressureGuard;
    if (config === undefined || config.profile==='rtx-3090-v1') return;
    const admission = options.admission;
    const ids = ['strix01-memory','strix02-memory'];
    const pair = (groups?: string[]) => !!groups && groups.length === 2 && ids.every(id => groups.includes(id));
    if (config?.profile !== 'dual-strix-v1' || !admission?.statePath || admission.statePath === ':memory:' ||
        !pair(admission.resources?.map(r => r.id)) || admission.resources!.some(r => r.capacity !== 1) ||
        !pair(options.inferenceResources) || options.nativeAdmission || options.modelUpstreams ||
        options.kind !== 'openai' || !options.adminToken || Object.keys(options.engineMounts ?? {}).length !== targets.length ||
        Object.keys(options.lifecycleActions ?? {}).length !== targets.length ||
        targets.some(id => !pair(options.engineMounts?.[id]?.resources) || !pair(options.lifecycleActions?.[id]?.resources) ||
            options.lifecycleActions?.[id]?.kind !== 'recipe') ||
        !Array.isArray(config.release?.argv) || !config.release.argv.every(v => typeof v === 'string' && v && !v.includes('\0')) ||
        !path.isAbsolute(config.release.argv[0] ?? '') || !path.isAbsolute(config.release.cwd))
        throw new Error('Dominio Dual Strix incompleto. Servono due risorse esclusive, journal persistente e ricette registrate.');
}

export function reservedCommand(job: NodeJob, argv: string[]) {
    if (!job.lifecycleAction || job.kind !== 'lifecycle') throw new Error('Prenotazione ricetta mancante.');
    return ['/usr/bin/env', 'YED1Z_ADMITTED_JOB=' + job.id, 'YED1Z_ADMITTED_GENERATION=' + job.generation,
        'YED1Z_ADMITTED_ACTION=' + job.lifecycleAction, ...argv];
}

/** No probe failure authorizes a start OR an eviction. Only an observed,
 * persistent pressure state and an exclusive idle lease can trigger a drain. */
export class NodeSupervisor {
    private timer?: NodeJS.Timeout;
    private readonly abort = new AbortController();
    private pressureSince?: number;
    private lastPressure?: { at:number; resident:string; revision:number };
    private previousSignal = '';
    readonly admission: NodeAdmission;
    private readonly guard: StrixGuard;
    private readonly config: PressureConfig;

    constructor(admission: NodeAdmission, config: PressureConfig, guard: StrixGuard = new NodePressureGuard()) {
        this.admission = admission;
        this.config = config;
        this.guard = guard;
    }
    private async sample(fresh: boolean, target?: Target, operation?: 'inference'|'recipe') {
        const sample = await this.guard.check(fresh,target,operation);
        const until = this.admission.pressureCooldownUntil();
        const state = !Number.isSafeInteger(until) || until > Date.now()
            ? { ...sample, ok:false, reason:'PRESSURE_RECOVERY', cooldownUntil:until } : sample;
        if (state.reason !== this.previousSignal) {
            this.previousSignal = state.reason;
            process.stderr.write(JSON.stringify({event:'node.pressure',reason:state.reason})+'\n');
        }
        return state;
    }
    async observe() {
        return { ...await this.sample(false), profile:this.config.profile,
            ...(this.admission.coldStartDeferred() ? {coldStartDeferred:true} : {}) };
    }
    async authorize(job: NodeJob, target: string|undefined, signal: AbortSignal) {
        const denied = (code:string) => new NodeAdmissionError(503,'NODE_BUSY','Ammissione sospesa per proteggere la memoria dei nodi ('+code+').');
        if (!targets.includes(target as Target)) throw denied('PRESSURE_TARGET');
        const result = await this.sample(true,target as Target,job.kind === 'lifecycle' ? 'recipe' : 'inference')
            .catch(error => { if (error instanceof NodeAdmissionError) throw error; throw denied('PRESSURE_UNAVAILABLE'); });
        signal.throwIfAborted();
        this.admission.assertRunning(job);
        if (job.kind === 'lifecycle' && target === 'strix-nixlab1214' && this.admission.coldStartDeferred())
            throw new NodeAdmissionError(503,'NODE_COLD_RESERVE','Avvio DeepSeek in pausa dopo il rifiuto del controllo memoria. Riprova tra due minuti.');
        if (!result.ok) throw denied(result.reason);
    }
    /** Exit 76 means the guarded controller failed to start DeepSeek and
     * confirmed shutdown on both ranks. Verify independently under the lease. */
    async confirmFailedStartup(job: NodeJob, revision: number, result: ProcessResult, signal: AbortSignal) {
        if (job.kind !== 'lifecycle' || job.lifecycleAction !== 'strix-nixlab1214' ||
            result.exitCode !== 76 || result.signal || result.timedOut || result.cancelled) return;
        const start = performance.now();
        const scoped = AbortSignal.any([signal, this.abort.signal, AbortSignal.timeout(3500)]);
        for (let pass = 0; pass < 2; pass++) {
            if (pass) await delay(1000, undefined, { signal: scoped });
            scoped.throwIfAborted();
            this.admission.assertRunning(job);
            if (!await this.guard.confirmStopped(scoped)) return;
        }
        scoped.throwIfAborted();
        if (performance.now() - start >= 3500) return;
        return this.admission.failStoppedStartup(job, revision);
    }
    start() {
        const schedule = (ms: number) => {
            if (this.abort.signal.aborted) return;
            this.timer = setTimeout(() => {
                void this.tick().then(resident => schedule(resident ? 5000 : 30000), () => {
                    this.pressureSince = undefined;
                    schedule(10000);
                });
            },ms);
            this.timer.unref();
        };
        schedule(5000);
    }
    close() {
        clearTimeout(this.timer);
        this.abort.abort();
    }
    async tick() {
        const state = await this.sample(true);
        const resident = hasResident(state);
        if (!shouldDrain(state) || this.abort.signal.aborted) {
            this.pressureSince = undefined;
            return resident;
        }
        const now = performance.now();
        const snapshot = this.admission.snapshot();
        if (!this.lastPressure || now - this.lastPressure.at > 15000 || this.lastPressure.resident !== state.nodes[0].resident ||
            this.lastPressure.revision !== snapshot.admissionRevision) this.pressureSince = now;
        this.lastPressure = {at:now, resident:state.nodes[0].resident, revision:snapshot.admissionRevision};
        this.pressureSince ??= now;
        if (now - this.pressureSince < 4500) return true;
        if (snapshot.activeRequests || snapshot.uncertainRequests) return true;
        this.pressureSince = undefined;
        await this.drain(state);
        return true;
    }
    private async drain(state:NodePressureAssessment) {
        const {argv,cwd} = this.config.release;
        const requestDigest = createHash('sha256').update(JSON.stringify({action:'pressure-release',argv,cwd})).digest('hex');
        const {job} = this.admission.begin({kind:'lifecycle',lifecycleAction:'pressure-release',requestDigest});
        let dispatched = false;
        try {
            const confirm = await this.sample(true);
            this.abort.signal.throwIfAborted();
            this.admission.assertRunning(job);
            if (!shouldDrain(confirm) || confirm.nodes[0].resident !== state.nodes[0].resident) {
                this.admission.settle(job.id,'cancelled',{reason:'Pressione non confermata, nessun arresto.'});
                return;
            }
            dispatched = true;
            const result = await runProcess(reservedCommand(job,argv),{cwd,signal:this.abort.signal,timeoutMs:180000});
            // Only a dedicated preflight refusal proves the recipe took no action.
            const after = result.ok ? await this.guard.check(true) : undefined;
            const stopped = after?.nodes.length === 2 && after.nodes.every(n => n.resident === 'none');
            const status = result.ok && stopped ? 'completed' :
                result.exitCode === 75 && !result.timedOut && !result.cancelled ? 'failed' : 'uncertain';
            this.admission.settle(job.id,status,{reason:state.reason});
            process.stderr.write(JSON.stringify({event:'node.pressure_release',status,reason:state.reason})+'\n');
        } catch {
            this.admission.settle(job.id,dispatched ? 'uncertain' : 'cancelled',{reason:state.reason});
        }
    }
}
