import type { IncomingMessage, ServerResponse } from 'node:http';
import { assert } from '../util.ts';

export const MAX_HTTP_BODY_BYTES = 7 * 1024 * 1024;
// This is an upper bound on input bytes, not a heap-size estimate. Parsing,
// validating, tokenizing and serializing one prompt can all need extra copies.
// Keep distinct capacity for the Control Room (including cancel and approvals)
// and authentication while all inference workers are busy.
const limits = {
    inference: { requests: 32, perUser: 8, bytes: 4 * MAX_HTTP_BODY_BYTES, perUserBytes: 2 * MAX_HTTP_BODY_BYTES },
    control: { requests: 128, perUser: 48, bytes: 4 * MAX_HTTP_BODY_BYTES, perUserBytes: 2 * MAX_HTTP_BODY_BYTES },
    login: { requests: 16, perUser: 8, bytes: 2 * MAX_HTTP_BODY_BYTES, perUserBytes: MAX_HTTP_BODY_BYTES }
};
type Lane = keyof typeof limits;
type Entry = {lane: Lane; owner: string; bytes: number};

/** One synchronous ledger per coordinator, shared by both HTTP listeners.
 * The owner comes from authentication, never from a model, alias or header.
 * Hold a slot through preflight, queueing, retries and final lease release. */
export class HttpIngress {
    private readonly active = new Map<IncomingMessage, Entry>();

    reserve(req: IncomingMessage, lane: Lane, owner: string): (bytes: number) => void {
        const limit = limits[lane];
        const entry = {lane, owner, bytes: 0};
        const grow = (bytes: number) => {
            let requests = 1, userRequests = 1, total = bytes, userBytes = bytes;
            for (const other of this.active.values()) {
                if (other === entry || other.lane !== lane) continue;
                requests++;
                total += other.bytes;
                if (other.owner === owner) {
                    userRequests++;
                    userBytes += other.bytes;
                }
            }
            assert(requests <= limit.requests && userRequests <= limit.perUser &&
                total <= limit.bytes && userBytes <= limit.perUserBytes,
            429, 'INGRESS_BUSY', 'Capacità delle richieste simultanee raggiunta. Riprova tra qualche secondo.');
            entry.bytes = bytes;
        };
        grow(0);
        this.active.set(req, entry);
        return grow;
    }

    release(req: IncomingMessage, res: ServerResponse): void {
        if (!this.active.has(req)) return;
        if (res.destroyed || res.writableFinished) {
            this.active.delete(req);
            return;
        }
        // The handler settled but a slow client can still retain a full reply.
        const timer = setTimeout(() => res.destroy(), 30_000).unref();
        const release = () => {
            clearTimeout(timer);
            res.removeListener('finish', release);
            res.removeListener('close', release);
            this.active.delete(req);
        };
        res.once('finish', release);
        res.once('close', release);
    }

    cancelUploads(): void {
        for (const req of this.active.keys()) if (!req.complete) req.destroy();
    }
}
