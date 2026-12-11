import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RunEvent, User } from '../contracts.ts';
import type { Store } from '../store.ts';
import { journeyStreamEvent } from '../project-journey.ts';
import { assert, now } from '../util.ts';
import { canRunAccess } from '../run-access.ts';
import type { Run } from '../contracts.ts';

export interface EventStreamContext {
    store: Store;
    streams: Map<string, Set<ServerResponse>>;
    /** Rechecks the original session/key, not merely the existence of its user. */
    authenticate: () => User;
}

/** Every frame is projected using current identity and project membership. */
export function openEventStream(context: EventStreamContext, req: IncomingMessage, res: ServerResponse, user: User, after: number): void {
    assert(Number.isSafeInteger(after) && after >= 0, 400, 'CURSOR', 'Cursore non valido.');
    let set = context.streams.get(user.id);
    if (!set) {
        set = new Set();
        context.streams.set(user.id, set);
    }
    const limit = user.id === 'guest' ? 128 : 8;
    assert(set.size < limit, 429, 'STREAMS', user.id === 'guest'
        ? 'La dashboard pubblica ha raggiunto il limite complessivo di connessioni live.'
        : 'Troppe connessioni eventi per questo account.');
    set.add(res);
    res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive', 'X-Accel-Buffering': 'no'});
    res.write(': connected\n\n');

    function actor(): User | undefined {
        if (res.destroyed || res.writableEnded) return;
        try {
            const current = context.authenticate();
            assert(current.id === user.id, 401, 'UNAUTHORIZED', 'Sessione non più valida.');
            return current;
        } catch {
            res.end();
        }
    }
    const write = (event: RunEvent) => {
        const current = actor();
        if (!current) return;
        // A mission grant authorizes its task stream. A canonical chat update
        // belongs to the author; project readers reload the authorized projection.
        if (event.type === 'message.delta' && current.id !== event.ownerId) return;
        if (event.type.startsWith('terminal.') && (current.id === 'guest' || current.id !== event.ownerId)) return;
        const run = event.runId ? context.store.get<Run>('run', event.runId) : undefined;
        const delivery = run && canRunAccess(context.store, current, run, 'view')
            ? event : journeyStreamEvent(context.store, current, event);
        if (!delivery) return;
        const {ownerId, ...visible} = delivery;
        const frame = `${delivery.id > 0 ? `id: ${delivery.id}\n` : ''}data: ${JSON.stringify(visible)}\n\n`;
        if (!res.write(frame) && res.writableLength > 1024 * 1024) res.end();
    };
    const rows = context.store.replay(user.id, after, 500, true);
    for (const event of rows) write(event);
    if (rows.length === 500 && actor())
        res.write('data: ' + JSON.stringify({id: 0, type: 'state.changed', createdAt: now(), data: {replayTruncated: true}}) + '\n\n');
    context.store.events.on('event', write);
    const ping = setInterval(() => {
        if (actor() && !res.write(': heartbeat\n\n') && res.writableLength > 1024 * 1024) res.end();
    }, 15000);
    ping.unref();
    const clean = () => {
        clearInterval(ping);
        context.store.events.off('event', write);
        set!.delete(res);
        if (!set!.size && context.streams.get(user.id) === set) context.streams.delete(user.id);
    };
    res.once('close', clean);
    req.once('aborted', () => res.end());
}
