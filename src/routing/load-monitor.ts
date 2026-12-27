import { setTimeout as delay } from 'node:timers/promises';
import { AppError } from '../util.ts';
import type { LoadProbeTarget, ProviderLoadObservation } from '../load-types.ts';
import { Scheduler, type SchedulePriority } from '../scheduler.ts';
import { currentLoad, sampleProviderLoad } from './load-observation.ts';

interface SharedRead {
    promise: Promise<ProviderLoadObservation>;
    controller: AbortController;
    subscribers: number;
    settled: boolean;
}

export class InferenceLoadMonitor {
    readonly observations: Map<string, ProviderLoadObservation>;
    private refreshing?: Promise<ProviderLoadObservation[]>;
    private sequence = 0;
    private releaseBarriers = new Map<string, number>();
    private observationSequence = new WeakMap<ProviderLoadObservation, number>();
    private pending = new Map<string, SharedRead>();
    private slots = new Scheduler([{ id: 'load-probes', label: 'Load probes', nodeIds: [], capacity: 4 }]);
    constructor(observations: Map<string, ProviderLoadObservation> = new Map()) { this.observations = observations; }

    /** A sample started before a local release cannot distinguish our finished
     * request from external work. Require a new read, never subtract a count. */
    afterRelease(providerIds: string[]): void {
        if (!providerIds.length) return;
        const barrier = ++this.sequence;
        for (const id of providerIds) this.releaseBarriers.set(id, barrier);
    }
    needsReconciliation(providerId: string): boolean {
        const barrier = this.releaseBarriers.get(providerId);
        if (barrier === undefined) return false;
        const observation = this.observations.get(providerId);
        return !observation || (this.observationSequence.get(observation) ?? -1) <= barrier;
    }

    /** A caller owns its subscription, never another caller's network request.
     * The last departing subscriber cancels the shared read and frees its slot. */
    private subscribe(providerId: string, reading: SharedRead, signal: AbortSignal): Promise<ProviderLoadObservation> {
        signal.throwIfAborted();
        reading.subscribers++;
        return new Promise((resolve, reject) => {
            let waiting = true;
            const leave = () => {
                if (!waiting) return false;
                waiting = false;
                signal.removeEventListener('abort', abort);
                reading.subscribers--;
                if (!reading.settled && reading.subscribers === 0) {
                    // Remove before cancellation settles: the next caller gets a
                    // fresh read instead of inheriting the abandoned rejection.
                    if (this.pending.get(providerId) === reading) this.pending.delete(providerId);
                    reading.controller.abort();
                }
                return true;
            };
            const abort = () => { if (leave()) reject(signal.reason); };
            signal.addEventListener('abort', abort, { once: true });
            reading.promise.then(value => { if (leave()) resolve(value); }, error => { if (leave()) reject(error); });
        });
    }
    private read(target: LoadProbeTarget, signal: AbortSignal, priority: SchedulePriority): Promise<ProviderLoadObservation> {
        signal.throwIfAborted();
        const pending = this.pending.get(target.id);
        if (pending) return this.subscribe(target.id, pending, signal);
        const controller = new AbortController();
        const promise = (async () => {
            const release = await this.slots.acquire(['load-probes'], controller.signal, { priority });
            try {
                controller.signal.throwIfAborted();
                // Monotonic ordering also handles two operations in one millisecond
                // and a response arriving after the lease that it sampled ended.
                const sequence = ++this.sequence;
                const observation = await sampleProviderLoad(target, controller.signal);
                controller.signal.throwIfAborted();
                this.observationSequence.set(observation, sequence);
                this.observations.set(target.id, observation);
                return observation;
            } finally { release(); }
        })();
        const reading: SharedRead = { promise, controller, subscribers: 0, settled: false };
        this.pending.set(target.id, reading);
        const settled = () => {
            reading.settled = true;
            if (this.pending.get(target.id) === reading) this.pending.delete(target.id);
        };
        void promise.then(settled, settled);
        return this.subscribe(target.id, reading, signal);
    }

    /** Only operator-configured related probes; no eviction of other observations.
     * Caller supplies a deadline covering queueing and any pre-release read. */
    async reconcile(providers: LoadProbeTarget[], signal: AbortSignal): Promise<void> {
        const targets = [...new Map(providers.filter(provider => provider.enabled !== false && provider.loadProbe).map(provider => [provider.id, provider])).values()];
        await Promise.all(targets.map(async target => {
            while (this.needsReconciliation(target.id)) {
                signal.throwIfAborted();
                await this.read(target, signal, 'interactive');
            }
        }));
    }

    /** Bounded admission retry for known external work. Preserve observations of
     * unrelated providers and coalesce reads with normal polling. */
    async sampleNow(providers: LoadProbeTarget[], signal: AbortSignal): Promise<void> {
        await Promise.all([...new Map(providers.filter(provider => provider.enabled !== false && provider.loadProbe).map(provider => [provider.id,provider])).values()]
            .map(provider => this.read(provider,signal,'interactive')));
    }

    /** A cold engine can publish its model list while paging is still in
     * progress. Wait for fresh admission telemetry before the first POST.
     * No inference or lifecycle operation is retried here. */
    async afterColdStart(target: LoadProbeTarget, signal: AbortSignal): Promise<void> {
        if (target.loadProbe?.pressureProfile !== 'dual-strix-v1') return;
        const deadline = performance.now() + 30_000;
        for (;;) {
            signal.throwIfAborted();
            const sample = await this.read(target, signal, 'interactive');
            if (sample.uncertainRequests) throw new AppError(503, 'NODE_QUARANTINED', sample.reason);
            if (sample.status === 'available' && !sample.protection && !sample.switchProtection) return;
            if (sample.status === 'unknown' || sample.status === 'stale')
                throw new AppError(503, 'LOAD_UNAVAILABLE', sample.reason);
            if (sample.protection !== 'PRESSURE_PSI' || performance.now() + 1000 >= deadline)
                throw new AppError(503, 'EXTERNAL_BUSY', sample.reason);
            await delay(1000, undefined, {signal});
        }
    }

    refresh(providers: LoadProbeTarget[], signal: AbortSignal): Promise<ProviderLoadObservation[]> {
        if (this.refreshing) return this.refreshing;
        const targets = providers.filter(provider => provider.enabled !== false && provider.loadProbe).slice(0, 200);
        const activeIds = new Set(targets.map(target => target.id));
        for (const id of this.observations.keys()) if (!activeIds.has(id)) { this.observations.delete(id); this.releaseBarriers.delete(id); }
        this.refreshing = (async () => {
            let cursor = 0;
            const worker = async () => {
                while (cursor < targets.length) {
                    signal.throwIfAborted();
                    const target = targets[cursor++];
                    await this.read(target, signal, 'background');
                }
            };
            await Promise.allSettled(Array.from({ length: Math.min(4, targets.length) }, worker));
            return this.snapshot(providers);
        })().finally(() => { this.refreshing = undefined; });
        return this.refreshing;
    }
    snapshot(providers: LoadProbeTarget[]): ProviderLoadObservation[] {
        return providers.filter(target => target.enabled !== false && target.loadProbe).flatMap(target => {
            const observation = currentLoad(this.observations.get(target.id), target.loadProbe!);
            return observation ? [observation] : [];
        });
    }
}
