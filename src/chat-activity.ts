import type { ChatStatusActivity } from './chat-status-types.ts';
import type { QueueWait } from './scheduler.ts';

export type ChatAdmission = {kind:'chat'; conversationId:string} | {kind:'gateway'};
type Entry = {source:ChatAdmission; ownerId:string; routeId:string; waiting:boolean; position?:number};

/** A request has one place in the coordinator even when its model has several
 * eligible accounts. Track the first eligible route until a lease is granted.
 * Entries never contain credentials, prompts, tool calls or queue callbacks. */
export class ChatActivity {
    private current = new Set<Entry>();

    async track<T extends {route:{id:string}; release:()=>void}>(
        source:ChatAdmission, ownerId:string, acquire:(queued:(wait:QueueWait)=>void)=>Promise<T>
    ):Promise<T> {
        const entry:Entry = {source, ownerId, waiting:true, routeId:''};
        try {
            const lease = await acquire(wait => {
                entry.routeId = wait.candidateIds[0];
                entry.position = wait.positionKnown !== false && wait.position > 0 ? wait.position : undefined;
                this.current.add(entry);
            });
            entry.routeId = lease.route.id;
            entry.waiting = false;
            this.current.add(entry);
            const release = lease.release;
            lease.release = () => {
                this.current.delete(entry);
                release();
            };
            return lease;
        } catch (error) {
            this.current.delete(entry);
            throw error;
        }
    }

    personalChats(ownerId:string):Set<string> {
        const ids = new Set<string>();
        for (const {source, ownerId:actor} of this.current)
            if (actor===ownerId && source.kind==='chat') ids.add(source.conversationId);
        return ids;
    }

    /** Counts follow conversations, including missions with parallel workers.
     * Identities and queue positions of other users stay inside the coordinator. */
    summary(ownerId:string, routes:ReadonlySet<string>, readable:ReadonlySet<string>):ChatStatusActivity {
        const mine = new Set<string>(), mineQueued = new Set<string>(), others = new Set<string>(), waiting = new Set<string>();
        const positions = new Map<string,number>();
        let gateway = 0, gatewayQueued = 0;
        for (const request of this.current) {
            if (!routes.has(request.routeId)) continue;
            if (request.source.kind === 'gateway') {
                if (request.waiting) gatewayQueued++;
                else gateway++;
                continue;
            }
            const id = request.source.conversationId;
            if (request.ownerId===ownerId && !readable.has(id)) continue;
            if (request.waiting) {
                waiting.add(id);
                if (request.ownerId !== ownerId) continue;
                mineQueued.add(id);
                if (request.position) positions.set(id,Math.min(positions.get(id) ?? Infinity,request.position));
            } else if (request.ownerId === ownerId) mine.add(id);
            else others.add(id);
        }
        return {mine:[...mine], mineQueued:[...mineQueued], others:others.size, queued:waiting.size,
            positions:[...positions].map(([conversationId,position])=>({conversationId,position})),gateway,gatewayQueued};
    }
}
