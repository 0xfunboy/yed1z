import type { Store } from './store.ts';
import type { TeamWorkload } from './shared/team-models.ts';

/** Per actor, project, workload and actual route. No transcript or prompt is read. */
export interface RouteHistory {
    succeeded: number;
    failed: number;
    repaired: number;
    speedSamples: number;
    speedSum: number;
}

export function recentRouteHistory(store: Store, owner: string, project: string, workload: TeamWorkload, mission: boolean,
    at = Date.now()): Map<string, RouteHistory> {
    const history = new Map<string, RouteHistory>();
    // Both lookups use existing owner-scoped indexes. LIMIT applies before any
    // JSON extraction, even if a single turn produced thousands of tool events.
    const runs = store.db.prepare(`
        SELECT id FROM entities INDEXED BY entities_history
        WHERE kind='run' AND owner=? AND project=? AND json_extract(data,'$.createdAt')>=?
        ORDER BY json_extract(data,'$.createdAt') DESC,id DESC LIMIT 24
    `).all(owner, project, new Date(at - 30 * 86400_000).toISOString());
    if (!runs.length) return history;
    const opening = store.db.prepare(`
        SELECT json_extract(data,'$.type') AS type, json_extract(data,'$.data.mode') AS mode,
               json_extract(data,'$.data.workload') AS workload, json_extract(data,'$.data.routeId') AS route
        FROM (SELECT data FROM events INDEXED BY events_run WHERE owner=? AND run=? ORDER BY id LIMIT 6)
        WHERE octet_length(data)<=8192
    `);
    const tail = store.db.prepare(`
        SELECT json_extract(data,'$.type') AS type, json_extract(data,'$.data.routeId') AS route,
               json_extract(data,'$.data.status') AS status, json_extract(data,'$.data.ttftMs') AS ttft,
               json_extract(data,'$.data.decodeTokensPerSecond') AS tps
        FROM (SELECT id,data FROM events INDEXED BY events_run WHERE owner=? AND run=? ORDER BY id DESC LIMIT 24)
        WHERE octet_length(data)<=8192 ORDER BY id DESC
    `);
    for (const run of runs) {
        const first = opening.all(owner, run.id);
        const preselection = first.find(e => e.type === 'request.model_preselected' && e.workload === workload);
        if (!preselection || !first.some(e => e.type === 'request.classified' && e.mode === (mission ? 'mission' : 'chat'))) continue;
        const last = tail.all(owner, run.id);
        const status = last.find(e => e.type === 'run.updated')?.status;
        if (status !== 'succeeded' && status !== 'failed') continue;
        // Credit the model that actually responded. A canceled turn, a denied
        // admission or a provider quota event is not a failed answer.
        const outcome = last.find(e => mission ? e.type === 'task.attempt_finished' && e.route === preselection.route :
            e.type === 'inference.completed' || e.type === 'inference.idle_timeout' || e.type === 'inference.started');
        if (typeof outcome?.route !== 'string' || outcome.type === 'inference.started') continue;
        const result = mission ? outcome.status : outcome.type === 'inference.idle_timeout' ? 'failed' : status;
        if (result !== 'succeeded' && result !== 'failed') continue;
        const row = history.get(outcome.route) ?? { succeeded: 0, failed: 0, repaired: 0, speedSamples: 0, speedSum: 0 };
        row[result]++;
        if (result === 'succeeded' && last.some(e => e.route === outcome.route &&
            (e.type === 'inference.output_limit_repair' || e.type === 'inference.structured_limit_repair'))) row.repaired++;
        const response = last.find(e => e.route === outcome.route && e.type === 'inference.completed');
        const ttft = response?.ttft, tps = response?.tps;
        if (typeof ttft === 'number' && ttft >= 0 && typeof tps === 'number' && tps > 0) {
            // Compare equivalent answers instead of rewarding short responses.
            row.speedSum += 1 / (1 + (ttft / 1000 + 128 / tps) / 5);
            row.speedSamples++;
        }
        history.set(outcome.route, row);
    }
    return history;
}
