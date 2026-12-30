import type { DatabaseSync } from 'node:sqlite';
import { hash } from './util.ts';

type Source = 'api' | 'harness';
type Rate = 'decode_tps' | 'prefill_tps' | 'ttft_ms';
type Sample = { route: string; id: string; source: Source; created: string; total_ms: number | null } & Record<Rate, number | null>;
const rates: Rate[] = ['decode_tps', 'prefill_tps', 'ttft_ms'];

/** Count an upstream completion once, even when a chat is branched or a mission uses tools.
 * Keep private event payloads, message content and account IDs out of public samples. */
export class DashboardUsage {
    private db: DatabaseSync;
    private cached?: { revision: number; day: string; value: ReturnType<DashboardUsage['summarize']> };
    constructor(db: DatabaseSync) {
        this.db = db;
        db.exec(`CREATE TEMP VIEW IF NOT EXISTS dashboard_calls AS
            SELECT 'api' AS source,id AS receipt,created,owner,route,input_tokens,output_tokens,
                   total_ms,ttft_ms,decode_tps,prefill_tps FROM inference_usage
            UNION ALL
            SELECT 'harness',id,created,owner,json_extract(data,'$.data.routeId'),
                   json_extract(data,'$.data.inputTokens'),json_extract(data,'$.data.outputTokens'),
                   json_extract(data,'$.data.durationMs'),json_extract(data,'$.data.ttftMs'),
                   json_extract(data,'$.data.decodeTokensPerSecond'),json_extract(data,'$.data.prefillTokensPerSecond')
            FROM events WHERE json_extract(data,'$.type')='inference.completed'`);
    }

    /** Same indexed receipts as the dashboard, grouped before leaving SQLite.
     * The caller projects these totals onto the actor's current routes only. */
    recentByRoute(owner:string, since:string, through:string) {
        const rows = this.db.prepare(`SELECT route, count(*) AS calls, count(*) FILTER (WHERE owner=?) AS mine,
            max(created) AS lastAt, max(created) FILTER (WHERE owner=?) AS mineLastAt
            FROM dashboard_calls WHERE created>=? AND created<=? GROUP BY route`).all(owner,owner,since,through);
        return new Map(rows.map(row=>[String(row.route),{
            mine:Number(row.mine), others:Number(row.calls)-Number(row.mine), lastAt:String(row.lastAt),
            ...(row.mineLastAt ? {mineLastAt:String(row.mineLastAt)} : {})
        }]));
    }

    /** Match recent owned receipts with the indexed chat key, once per run.
     * The covering index avoids parsing the full run or its tool outputs. */
    recentByChat(owner:string, since:string, through:string) {
        return this.db.prepare(`WITH calls AS MATERIALIZED (
            SELECT run, project, json_extract(data,'$.data.routeId') AS route, count(*) AS n
            FROM events INDEXED BY events_completed_created WHERE json_extract(data,'$.type')='inference.completed'
              AND created>=? AND created<=? AND owner=? AND run IS NOT NULL GROUP BY run,project,route
        ), links AS MATERIALIZED (
            SELECT id, project, json_extract(data,'$.conversationId') AS chat
            FROM entities INDEXED BY entities_project_thread_time
            WHERE kind='run' AND project IN (SELECT project FROM calls) AND id IN (SELECT run FROM calls)
        )
        SELECT calls.route, links.chat, sum(calls.n) AS total FROM calls JOIN links
          ON links.id=calls.run AND links.project=calls.project
        WHERE links.chat IS NOT NULL GROUP BY calls.route,links.chat`).all(since,through,owner)
            .map(row=>({routeId:String(row.route),conversationId:String(row.chat),calls:Number(row.total)}));
    }

    private observations(filter: string, limit: number): Sample[] {
        return this.db.prepare(`SELECT source,receipt,route,created,total_ms,ttft_ms,decode_tps,prefill_tps
            FROM dashboard_calls WHERE ${filter} ORDER BY created DESC,source,receipt DESC LIMIT ?`).all(limit).map(row => ({
            route: String(row.route), id: hash(row.source + '/' + row.receipt).slice(0,24), source: row.source as Source, created: String(row.created),
            total_ms: row.total_ms as number | null, ttft_ms: row.ttft_ms as number | null,
            decode_tps: row.decode_tps as number | null, prefill_tps: row.prefill_tps as number | null
        }));
    }

    private summarize() {
        const counts = { api: 0, harness: 0 };
        let tokens: number | null = null;
        for (const row of this.db.prepare(`SELECT source,count(*) AS calls,
                CASE WHEN count(input_tokens)+count(output_tokens)>0 THEN coalesce(sum(input_tokens),0)+coalesce(sum(output_tokens),0) END AS tokens
                FROM dashboard_calls GROUP BY source`).all()) {
            counts[row.source as Source] = Number(row.calls);
            if (row.tokens !== null) tokens = (tokens ?? 0) + Number(row.tokens);
        }
        const samples = this.observations('decode_tps IS NOT NULL OR prefill_tps IS NOT NULL', 120);
        const lastMeasured: Partial<Record<Rate, {value:number; created:string; source:Source; route:string}>> = {};
        for (const rate of rates) {
            const [sample] = this.observations(rate + ' IS NOT NULL', 1);
            if (sample && sample[rate] !== null) lastMeasured[rate] = { value: sample[rate], created: sample.created, source: sample.source, route: sample.route };
        }
        const days = this.db.prepare(`WITH daily AS (
                SELECT substr(c.created,1,10) AS day,coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0) AS tokens,
                       CASE WHEN lower(json_extract(m.data,'$.model')) LIKE '%qwen%' THEN 'qwen'
                            WHEN lower(json_extract(m.data,'$.model')) LIKE '%deepseek%' THEN 'deepseek'
                            WHEN lower(json_extract(m.data,'$.model')) LIKE '%glm%' THEN 'glm' ELSE 'other' END AS family
                FROM dashboard_calls c LEFT JOIN entities m ON m.kind='model' AND m.id=c.route
                WHERE c.created>=date('now','-30 days') AND (c.input_tokens IS NOT NULL OR c.output_tokens IS NOT NULL)
            ) SELECT day,sum(tokens) AS total,
              sum(tokens) FILTER (WHERE family='qwen') AS qwen,sum(tokens) FILTER (WHERE family='deepseek') AS deepseek,
              sum(tokens) FILTER (WHERE family='glm') AS glm,sum(tokens) FILTER (WHERE family='other') AS other FROM daily GROUP BY day ORDER BY day`).all();
        return { counts, totals: {total_requests: counts.api + counts.harness, total_tokens: tokens},
            samples: samples.reverse(), latest: this.observations('1',1)[0] ?? null, lastMeasured,
            daily_tokens: Object.fromEntries(days.map(row => [String(row.day),row])) };
    }

    snapshot(inFlight: number, activeRuns: number, publicModels: readonly {id:string; label:string; enabled:boolean; archived?:boolean}[] = []) {
        const revision = Number(this.db.prepare('SELECT total_changes() AS n').get()?.n);
        const day = new Date().toISOString().slice(0,10);
        if (this.cached?.revision !== revision || this.cached.day !== day)
            this.cached = { revision, day, value: this.summarize() };
        // Re-evaluate visibility on every poll. Never serialize a cached route identifier.
        const labels = new Map(publicModels.filter(m => m.enabled && !m.archived).map(m => [m.id, m.label]));
        function project<T extends {route:string}>({route, ...reading}: T) {
            const modelLabel = labels.get(route);
            return modelLabel ? {...reading, modelLabel} : reading;
        }
        const { counts, samples, latest, lastMeasured: raw, ...stats } = this.cached.value;
        const lastMeasured: Partial<Record<Rate, {value:number; created:string; source:Source; modelLabel?:string}>> = {};
        for (const rate of rates) {
            const reading = raw[rate];
            if (reading) lastMeasured[rate] = project(reading);
        }
        return { ...stats, samples: samples.map(project), latest: latest ? project(latest) : null,
            lastMeasured, source:'gateway', scope:'gateway_api_and_harness',
            activity: { api: { completed:counts.api, inFlight }, harness: { completed:counts.harness, activeRuns } } };
    }

    latestImport(owner: string) {
        // Imported totals are cumulative snapshots assigned to an individual custodian.
        const row = this.db.prepare(`SELECT json_extract(data,'$.importedAt') AS importedAt,
                json_extract(data,'$.totals.total_requests') AS total_requests,json_extract(data,'$.totals.total_tokens') AS total_tokens
            FROM entities WHERE kind='legacy-gateway-usage' AND owner=?
            ORDER BY json_extract(data,'$.importedAt') DESC,id DESC LIMIT 1`).get(owner);
        if (row) return { importedAt:row.importedAt, source:'legacy-reported', totals:{total_requests:row.total_requests, total_tokens:row.total_tokens} };
    }

    sessions(owner: string, name: string) {
        return this.db.prepare(`SELECT c.created,substr(c.created,12,8) AS time,json_extract(e.data,'$.label') AS model,
                c.input_tokens AS prompt,c.output_tokens AS gen,c.total_ms/1000.0 AS duration,c.decode_tps AS velocity,
                CASE WHEN c.source='api' THEN 'API' ELSE 'Harness' END AS app
            FROM dashboard_calls c LEFT JOIN entities e ON e.id=c.route AND e.kind='model'
            WHERE c.owner=? ORDER BY c.created DESC,c.source,c.receipt DESC LIMIT 15`).all(owner)
            .map(row => ({ ...row, user:name, status:'COMPLETED' }));
    }
}
