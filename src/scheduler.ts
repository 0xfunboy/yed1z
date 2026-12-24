import type { ResourceGroup } from './contracts.ts';
import { AppError } from './util.ts';

// Limit retained prompts, callbacks and work per drain. A single user can
// still queue all four concurrent harness turns at their maximum fan-out.
const MAX_WAITING = 256;
const MAX_WAITING_PER_USER = 64;

export type SchedulePriority = 'interactive' | 'normal' | 'background';
export interface ScheduleChoice {
    id: string; groups: string[];
    /** Trusted route identity, never taken from an HTTP request. */
    provider?: string;
}
export interface QueueWait {
    queuedAt: string;
    waitedMs: number;
    /** Position among requests sharing at least one candidate resource. */
    position: number;
    /** External engine occupancy has no observable position in our local queue. */
    positionKnown?: boolean;
    source?: 'coordinator' | 'engine';
    /** A probe is being refreshed. Occupancy and queue position are unknown. */
    refreshingLoad?: true;
    /** A physical veto on the requested route, distinct from another user's work. */
    protectionReason?: string;
    candidateIds: string[];
    busyResourceIds: string[];
}
export interface ScheduleOptions {
    /** Trusted caller identity for fair service across teammates and projects. */
    scope?: { userId: string; projectId?: string };
    priority?: SchedulePriority;
    maxWaitMs?: number;
    /** Internal flags. Explicit user timeouts always include every wait. */
    auxiliaryWork?: boolean;
    pauseForWorker?: boolean;
    onQueued?: (wait: QueueWait) => void;
}
export interface Reservation { choiceId: string; release: () => void; waitMs: number; }
interface Waiter {
    scope?: ScheduleOptions['scope'];
    choices: ScheduleChoice[];
    groups: string[];
    signal: AbortSignal;
    priority: SchedulePriority;
    queuedAt: number;
    deadline?: number;
    pausedMs?: number;
    pauseForWorker?: boolean;
    auxiliaryWork?: boolean;
    sequence: number;
    bypasses: number;
    resolve: (reservation: Reservation) => void;
    reject: (error: Error) => void;
    abort: () => void;
    timer?: ReturnType<typeof setTimeout>;
    onQueued?: (wait: QueueWait) => void;
}
export interface ResourceInspection {
    activeCount: number;
    queueCount: number;
    busyResourceIds: string[];
    oldestWaitMs?: number;
}

/**
 * Atomic reservations across all groups of one inference route. An automatic
 * request is one queue entry with alternatives, never several competing leases.
 * Interactive requests can bypass older work at most three grants in a row.
 */
export class Scheduler {
    groups: Map<string, ResourceGroup>;
    used = new Map<string, number>();
    queue: Waiter[] = [];
    private peer?: {physical:string; exclusive:string; compatible:string};

    /** A resident single-node engine and its lifecycle use different hardware.
     * Reserve the original constraints in full. An auxiliary worker conflicts
     * with every user of the peer except the one certified single-node route. */
    pairWorker(physical:string, exclusive:string, compatible:string):void {
        if(this.peer || this.used.size || this.queue.length || this.groups.has(exclusive) ||
            this.groups.get(physical)?.capacity!==1 || !compatible)throw new AppError(409,'RESOURCE','Abbinamento del nodo non valido.');
        this.ensureGroup({id:exclusive,label:'Elaborazione multimediale',nodeIds:[],capacity:1},true);
        this.peer={physical,exclusive,compatible};
    }

    private workerActive = false;
    routeGroups(input: string[], provider?: string): string[] {
        const groups = new Set(input);
        if (this.peer && groups.has(this.peer.physical) && provider !== this.peer.compatible)
            groups.add(this.peer.exclusive);
        return [...groups];
    }

    private hidden = new Set<string>();
    private sequence = 0;
    private draining = false;
    private dirty = false;
    private lastUserGrant = new Map<string, number>();
    private lastProjectGrant = new Map<string, number>();
    private grantSequence = 0;

    constructor(groups: ResourceGroup[]) {
        this.groups = new Map();
        for (const group of groups) {
            if (this.groups.has(group.id)) throw new AppError(400, 'RESOURCE', 'Risorsa duplicata: ' + group.id);
            this.ensureGroup(group);
        }
    }

    /** Private account semaphores must not appear in the public fleet snapshot. */
    ensureGroup(group: ResourceGroup, hidden = false): void {
        if (!group.id || !Number.isSafeInteger(group.capacity) || group.capacity < 1 || group.capacity > 64)
            throw new AppError(400, 'RESOURCE', 'Capacità della risorsa non valida.');
        const changed = this.groups.get(group.id)?.capacity !== group.capacity;
        this.groups.set(group.id, { ...group, nodeIds: [...group.nodeIds] });
        if (hidden) this.hidden.add(group.id);
        if (changed && this.queue.length) this.drain();
    }

    snapshot(): Record<string, number> {
        return Object.fromEntries([...this.used].filter(([key]) => !this.hidden.has(key)));
    }

    inspect(groupIds: string[]): ResourceInspection {
        const groups = new Set(groupIds), waiters = this.queue.filter(item => item.groups.some(g => groups.has(g)));
        const busyResourceIds = groupIds.filter(g => (this.used.get(g) ?? 0) >= (this.groups.get(g)?.capacity ?? 1));
        return {
            activeCount: Math.max(0, ...groupIds.map(g => this.used.get(g) ?? 0)),
            queueCount: waiters.length,
            busyResourceIds,
            ...(waiters.length ? { oldestWaitMs: Math.max(0, Date.now() - Math.min(...waiters.map(item => item.queuedAt))) } : {})
        };
    }

    async acquire(groupIds: string[], signal: AbortSignal, options: ScheduleOptions = {}): Promise<() => void> {
        return (await this.acquireAny([{ id: 'selected', groups: groupIds }], signal, options)).release;
    }

    acquireAny(input: ScheduleChoice[], signal: AbortSignal, options: ScheduleOptions = {}): Promise<Reservation> {
        signal.throwIfAborted();
        if (options.scope && (!options.scope.userId || options.scope.userId.length > 200 || (options.scope.projectId?.length ?? 0) > 200))
            throw new AppError(400, 'QUEUE_SCOPE', 'Identità della coda non valida.');
        if (!input.length || input.length > 64 || new Set(input.map(c => c.id)).size !== input.length)
            throw new AppError(400, 'RESOURCE', 'Elenco delle alternative non valido.');
        if (options.maxWaitMs !== undefined && (!Number.isSafeInteger(options.maxWaitMs) || options.maxWaitMs < 0 || options.maxWaitMs > 300000))
            throw new AppError(400, 'RESOURCE', 'Attesa massima non valida.');
        if (options.priority && !['interactive', 'normal', 'background'].includes(options.priority))
            throw new AppError(400, 'RESOURCE', 'Priorità non valida.');
        const choices = input.map(choice => ({id:choice.id,groups:this.routeGroups(choice.groups,choice.provider).sort()}));
        const groups = [...new Set(choices.flatMap(choice => choice.groups))];
        for (const key of groups)
            if (!this.groups.has(key)) throw new AppError(400, 'RESOURCE', 'Risorsa non configurata: ' + key);
        if (this.queue.length >= MAX_WAITING || options.scope &&
            this.queue.filter(waiter => waiter.scope?.userId === options.scope!.userId).length >= MAX_WAITING_PER_USER) {
            // A full queue on the Strix pair must not block an idle, independent
            // resource. Only allow a synchronous grant with no competing waiter.
            if (this.draining || !choices.some(choice => choice.groups.every(group =>
                (this.used.get(group) ?? 0) < this.groups.get(group)!.capacity &&
                !this.queue.some(waiter => waiter.groups.includes(group)))))
                throw new AppError(429, 'QUEUE_LIMIT', 'Limite richieste in coda raggiunto. Attendi il completamento dei task già accettati.');
        }
        return new Promise((resolve, reject) => {
            const item: Waiter = {
                choices, groups, signal, scope: options.scope, priority: options.priority ?? 'normal', queuedAt: Date.now(), sequence: ++this.sequence, bypasses: 0,
                auxiliaryWork: options.auxiliaryWork && this.peer && groups.includes(this.peer.exclusive),
                pauseForWorker: options.pauseForWorker && this.peer && groups.includes(this.peer.physical),
                deadline: options.maxWaitMs ? performance.now() + options.maxWaitMs : undefined,
                resolve, reject, onQueued: options.onQueued,
                abort: () => this.reject(item, signal.reason instanceof Error ? signal.reason : new DOMException('Cancelled', 'AbortError'))
            };
            signal.addEventListener('abort', item.abort, { once: true });
            this.queue.push(item);
            this.drain();
            if (!this.queue.includes(item)) return;
            if (options.maxWaitMs === 0) this.expire(item);
            else this.arm(item);
        });
    }

    private arm(item: Waiter) {
        if(item.deadline===undefined || item.timer)return;
        const remainingMs=Math.ceil(item.deadline-performance.now());
        if(remainingMs<=0)this.expire(item);
        else item.timer=setTimeout(()=>this.expire(item),remainingMs);
    }

    // Count only non-media waits against the default local model budget.
    // Keep the same waiter and fairness position. AbortSignal always applies.
    private updateWorkerWait(item:Waiter) {
        if(!item.pauseForWorker)return;
        if(this.workerActive && item.deadline!==undefined && item.deadline>performance.now()){
            item.pausedMs=item.deadline-performance.now();
            clearTimeout(item.timer);
            item.timer=undefined;
            item.deadline=undefined;
        }else if(!this.workerActive && item.pausedMs!==undefined){
            item.deadline=performance.now()+item.pausedMs;
            item.pausedMs=undefined;
            this.arm(item);
        }
    }

    private remove(item: Waiter): boolean {
        const index = this.queue.indexOf(item);
        if (index < 0) return false;
        this.queue.splice(index, 1);
        item.signal.removeEventListener('abort', item.abort);
        clearTimeout(item.timer);
        return true;
    }

    private reject(item: Waiter, error: Error): void {
        if (!this.remove(item)) return;
        item.reject(error);
        this.drain();
    }

    private expire(item: Waiter): void {
        this.reject(item, new AppError(503, 'QUEUE_TIMEOUT', 'Risorse occupate: attesa massima raggiunta. Scegli una connessione disponibile o riprova.'));
    }

    private ordered(): Waiter[] {
        const rank = { interactive: 0, normal: 1, background: 2 };
        // Protection belongs to each waiter, rather than a global oldest request:
        // a blocked request on B must not starve an independent old request on A.
        return [...this.queue].sort((a, b) => {
            const protectedA = a.bypasses >= 3, protectedB = b.bypasses >= 3;
            if (protectedA !== protectedB) return protectedA ? -1 : 1;
            const priority = protectedA ? 0 : rank[a.priority] - rank[b.priority];
            if (priority || protectedA) return priority || a.sequence - b.sequence;
            const userOrder = (a.scope ? this.lastUserGrant.get(a.scope.userId) ?? 0 : 0) - (b.scope ? this.lastUserGrant.get(b.scope.userId) ?? 0 : 0);
            const projectOrder = (this.lastProjectGrant.get(this.projectKey(a)) ?? 0) - (this.lastProjectGrant.get(this.projectKey(b)) ?? 0);
            return userOrder || projectOrder || a.sequence - b.sequence;
        });
    }

    private projectKey(item: Waiter): string { return JSON.stringify([item.scope?.userId, item.scope?.projectId ?? '']); }

    drain(): void {
        if (this.draining) { this.dirty = true; return; }
        this.draining = true;
        try {
            do {
                this.dirty = false;
                const blocked = new Set<string>();
                for (const item of this.ordered()) {
                    if (!this.queue.includes(item)) continue;
                    if (item.signal.aborted) { this.reject(item, item.signal.reason instanceof Error ? item.signal.reason : new DOMException('Cancelled', 'AbortError')); continue; }
                    this.updateWorkerWait(item);
                    // A release can be processed after the deadline and before the timer callback.
                    if (item.deadline !== undefined && performance.now() >= item.deadline) { this.expire(item); continue; }
                    const choice = item.choices.find(candidate => candidate.groups.every(g => !blocked.has(g) && (this.used.get(g) ?? 0) < this.groups.get(g)!.capacity));
                    if (!choice) {
                        for (const g of item.groups) blocked.add(g);
                        continue;
                    }
                    let newlyProtected = false;
                    for (const other of this.queue) {
                        if (other.sequence < item.sequence && other.groups.some(g => choice.groups.includes(g))) {
                            other.bypasses++;
                            newlyProtected ||= other.bypasses === 3;
                        }
                    }
                    this.remove(item);
                    if (item.scope) {
                        const sequence = ++this.grantSequence;
                        this.lastUserGrant.set(item.scope.userId, sequence);
                        this.lastProjectGrant.set(this.projectKey(item), sequence);
                        // Bound telemetry-free fairness state even on a long-lived coordinator.
                        if (this.lastUserGrant.size > 4096) this.lastUserGrant.delete(this.lastUserGrant.keys().next().value!);
                        if (this.lastProjectGrant.size > 8192) this.lastProjectGrant.delete(this.lastProjectGrant.keys().next().value!);
                    }
                    for (const group of choice.groups) this.used.set(group, (this.used.get(group) ?? 0) + 1);
                    if(item.auxiliaryWork){this.workerActive=true;this.dirty=true;}
                    let released = false;
                    item.resolve({ choiceId: choice.id, waitMs: Math.max(0, Date.now() - item.queuedAt), release: () => {
                        if (released) return;
                        released = true;
                        if(item.auxiliaryWork)this.workerActive=false;
                        for (const group of choice.groups) this.used.set(group, Math.max(0, (this.used.get(group) ?? 0) - 1));
                        this.drain();
                    } });
                    if (newlyProtected || item.scope) { this.dirty = true; break; }
                }
                const remaining = this.ordered();
                for (const item of remaining) {
                    if (!this.queue.includes(item) || !item.onQueued) continue;
                    const inspection = this.inspect(item.groups);
                    try { item.onQueued({ queuedAt: new Date(item.queuedAt).toISOString(), waitedMs: Math.max(0, Date.now() - item.queuedAt), position: remaining.slice(0, remaining.indexOf(item) + 1).filter(other => other.groups.some(g => item.groups.includes(g))).length, candidateIds: item.choices.map(c => c.id), busyResourceIds: inspection.busyResourceIds }); }
                    catch { /* Observability callbacks cannot change lease ownership. */ }
                }
            } while (this.dirty);
        } finally { this.draining = false; }
    }
}
