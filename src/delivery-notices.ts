import type { DeliveryNotice, Run, User } from './contracts.ts';
import type { Store } from './store.ts';
import { assert, now } from './util.ts';

interface NoticeRecord {
    id: string;
    runId: string;
    ownerId: string;
    projectId: string;
    digest: string;
    openedAt?: string;
}

function receipt(run: Run): string | undefined {
    return run.mode === 'mission' && run.verificationPassed && (run.status === 'awaiting_release' || run.status === 'succeeded')
        && run.verification?.outputFiles?.length ? run.verification.digest : undefined;
}

/** Called for observed state transitions only. Opening a historical run cannot generate a notification. */
export function saveRunWithNotice(store: Store, run: Run): void {
    const digest = receipt(run);
    if (!digest) { store.put('run', run); return; }
    const id = 'delivery-notice_' + run.id;
    const previous = store.get<NoticeRecord>('delivery-notice', id);
    if (previous?.digest === digest) { store.put('run',run); return; }
    store.transaction(() => {
        store.put('run', run);
        store.put('delivery-notice', { id, runId:run.id, ownerId:run.ownerId, projectId:run.projectId, digest });
    });
}

/** Project access and the live verification receipt are rechecked on every read. */
export function pendingDeliveries(store: Store, user: User, projects: Set<string>): DeliveryNotice[] {
    const query = store.db.prepare(`SELECT data FROM entities
        WHERE kind='delivery-notice' AND owner=? AND json_extract(data,'$.openedAt') IS NULL ORDER BY updated`);
    const results: DeliveryNotice[] = [];
    for (const row of query.iterate(user.id)) {
        const notice = JSON.parse(String(row.data)) as NoticeRecord;
        if (!projects.has(notice.projectId)) continue;
        const run = store.get<Run>('run', notice.runId);
        if (!run || run.ownerId !== user.id || receipt(run) !== notice.digest) continue;
        results.push({runId:run.id, projectId:run.projectId, goal:run.goal.slice(0,240), digest:notice.digest});
        if (results.length === 5) break;
    }
    return results;
}

export function acknowledgeDelivery(store: Store, user: User, runId: string, digest: unknown): void {
    const run = store.own<Run>(user,'run',runId);
    const notice = store.own<NoticeRecord>(user,'delivery-notice','delivery-notice_'+runId);
    assert(typeof digest === 'string' && notice.digest === digest && receipt(run) === digest,409,'DELIVERY_CHANGED','La consegna è cambiata. Aggiorna il dossier.');
    if (notice.openedAt) return;
    store.put('delivery-notice', {...notice,openedAt:now()});
    store.emit({ownerId:user.id,projectId:run.projectId,runId,type:'delivery.seen'});
}
