import type { DatabaseSync } from 'node:sqlite';
import type { Account, Quota } from './contracts.ts';
import type { QuotaObservation } from './adapters/types.ts';
import type { Store } from './store.ts';
import { AppError, id } from './util.ts';

const dimensions = [
    ['remainingRequests','requestResetAt','richieste'],
    ['remainingTokens','tokenResetAt','token'],
    ['remainingProjectTokens','projectTokenResetAt','token del progetto'],
] as const;
type Dimension = typeof dimensions[number][0];
interface Window {
    dimension: Dimension;
    balance: number;
    observed: number;
    resets: number | null;
    after_ms: number;
    cutoff: number;
    covered: string | null;
}
export interface CreditCounter {
    dimension: Dimension;
    observed: number;
    reserved: number;
    committed: number;
    available: number;
    observedAt: string;
    resetAt?: string;
}
export interface CreditResult {
    quota?: QuotaObservation;
    inputTokens?: number;
    usage?: {inputTokens: number;outputTokens: number};
}

function domain(account: Account): string {
    return JSON.stringify(account.quotaDomain ? ['domain',account.ownerId,account.quotaDomain.toLowerCase().normalize('NFC')] : ['account',account.id]);
}
function validAmount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function demandTokens(value: number): number {
    if (!validAmount(value)) throw new AppError(400,'CREDIT_ESTIMATE','Stima di token non valida.');
    return Math.max(1,value);
}

/** A counter from attempt A covers A itself and definite outcomes already known before A
 * was dispatched. Other overlapping attempts remain charged conservatively. Logical
 * order is durable and does not depend on round-trip latency or millisecond ties. */
export class QuotaCredits {
    readonly store: Store;
    readonly db: DatabaseSync;
    constructor(store: Store) {
        this.store = store;
        this.db = store.db;
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS quota_credit_clock(singleton INTEGER PRIMARY KEY CHECK(singleton=1),seq INTEGER NOT NULL);
          INSERT OR IGNORE INTO quota_credit_clock VALUES(1,0);
          CREATE TABLE IF NOT EXISTS quota_credit_attempts(
            id TEXT PRIMARY KEY,domain TEXT NOT NULL,account TEXT NOT NULL,actor TEXT NOT NULL,route TEXT NOT NULL,
            phase TEXT NOT NULL,estimated_tokens INTEGER NOT NULL,actual_tokens INTEGER,
            reserved_ms INTEGER NOT NULL,sent_order INTEGER,ended_order INTEGER,ended_ms INTEGER);
          CREATE INDEX IF NOT EXISTS quota_credit_attempt_domain ON quota_credit_attempts(domain,phase,ended_order);
          CREATE TABLE IF NOT EXISTS quota_credit_windows(domain TEXT NOT NULL,dimension TEXT NOT NULL,
            balance INTEGER NOT NULL,observed INTEGER NOT NULL,resets INTEGER,after_ms INTEGER NOT NULL,
            cutoff INTEGER NOT NULL,covered TEXT,PRIMARY KEY(domain,dimension));`);
    }
    private tick(): number {
        return Number(this.db.prepare('UPDATE quota_credit_clock SET seq=seq+1 WHERE singleton=1 RETURNING seq').get()!.seq);
    }
    /** Capture the outbound request order before issuing a provider catalog/quota probe. */
    sampling(): number { return this.tick(); }
    recover(): void {
        this.store.transaction(()=>{
            const order=this.tick(),time=Date.now();
            this.db.prepare("UPDATE quota_credit_attempts SET phase='cancelled', ended_order=?,ended_ms=? WHERE phase='reserved'").run(order,time);
            this.db.prepare("UPDATE quota_credit_attempts SET phase='uncertain', ended_order=?,ended_ms=? WHERE phase='sent'").run(order,time);
        });
    }
    private windows(key: string, at: number): Window[] {
        return this.db.prepare('SELECT dimension,balance,observed,resets,after_ms,cutoff,covered FROM quota_credit_windows WHERE domain=? AND (resets IS NULL OR resets>?)').all(key,at) as unknown as Window[];
    }
    private counters(key: string, windows: Window[], exclude=''): CreditCounter[] {
        // Separate ranges let SQLite use (domain,phase,ended_order) even on a
        // busy domain with years of reconciled receipts.
        const sum = this.db.prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(COALESCE(actual_tokens,estimated_tokens)),0) AS tokens,
            COUNT(*) FILTER(WHERE phase='reserved') AS reserved_requests,
            COALESCE(SUM(estimated_tokens) FILTER(WHERE phase='reserved'),0) AS reserved_tokens
            FROM (
                SELECT id,phase,actual_tokens,estimated_tokens FROM quota_credit_attempts
                WHERE domain=:domain AND phase IN ('reserved','sent')
                UNION ALL
                SELECT id,phase,actual_tokens,estimated_tokens FROM quota_credit_attempts
                WHERE domain=:domain AND phase='uncertain' AND ended_ms>=:since
                UNION ALL
                SELECT id,phase,actual_tokens,estimated_tokens FROM quota_credit_attempts
                WHERE domain=:domain AND phase='finished' AND ended_order>:cutoff AND ended_ms>=:since
            ) WHERE id!=:excluded AND id!=:covered`);
        return windows.map(w=>{
            const consumption = sum.get({domain:key,since:w.after_ms,cutoff:w.cutoff,covered:w.covered ?? '',excluded:exclude})!;
            const committed = Number(w.dimension==='remainingRequests' ? consumption.requests : consumption.tokens);
            const reserved = Number(w.dimension==='remainingRequests' ? consumption.reserved_requests : consumption.reserved_tokens);
            return {dimension:w.dimension,observed:w.balance,reserved,committed,available:Math.max(0,w.balance-committed),
                observedAt:new Date(w.observed).toISOString(),...(w.resets===null ? {} : {resetAt:new Date(w.resets).toISOString()})};
        });
    }
    private rows(account: Account, quota: Quota|undefined, at: number): Window[] {
        const key=domain(account), rows=this.windows(key,at);
        // Existing RC3 databases have observed quotas but no ledger yet. Pending work
        // created since upgrade must still be charged against those imported snapshots.
        const time=Date.parse(quota?.observedAt ?? '');
        if (!quota || !Number.isFinite(time) || time>at+1000) return rows;
        for (const [dimension,reset] of dimensions) {
            const amount=quota[dimension],raw=quota[reset] ?? quota.resetAt;
            const expires=raw ? Date.parse(raw) : null;
            if (!validAmount(amount) || rows.some(w=>w.dimension===dimension) ||
                (expires!==null && (!Number.isFinite(expires)||expires<=at)) || (expires===null && at-time>300000)) continue;
            const existing=this.db.prepare('SELECT 1 FROM quota_credit_windows WHERE domain=? AND dimension=?').get(key,dimension);
            if (!existing) rows.push({dimension,balance:amount,observed:time,resets:expires,after_ms:0,cutoff:0,covered:null});
        }
        return rows;
    }
    inspect(account: Account,quota: Quota|undefined): CreditCounter[] {
        return this.counters(domain(account),this.rows(account,quota,Date.now()));
    }
    denied(counters: CreditCounter[], tokens: number): string | undefined {
        const insufficient=counters.find(counter=>counter.available<(counter.dimension==='remainingRequests'?1:demandTokens(tokens)));
        return insufficient && 'Credito insufficiente dopo le prenotazioni del coordinator ('+dimensions.find(([k])=>k===insufficient.dimension)![2]+'). Attendi il ripristino della quota o scegli un account autorizzato.';
    }
    private check(account: Account, quota: Quota|undefined,tokens: number,exclude=''): void {
        const key=domain(account), rows=this.rows(account,quota,Date.now());
        for (const w of rows) this.db.prepare('INSERT OR IGNORE INTO quota_credit_windows VALUES (?,?,?,?,?,?,?,?)')
            .run(key,w.dimension,w.balance,w.observed,w.resets,w.after_ms,w.cutoff,w.covered);
        const message=this.denied(this.counters(key,rows,exclude),tokens);
        if (message) throw new AppError(429,'QUOTA',message);
    }
    reserve(account: Account,quota: Quota|undefined,actor: string,route: string,tokens: number): string {
        return this.store.transaction(()=>{
            tokens=demandTokens(tokens);this.check(account,quota,tokens);
            const key=id('credit');
            this.db.prepare("INSERT INTO quota_credit_attempts(id,domain,account,actor,route,phase,estimated_tokens,reserved_ms) VALUES (?,?,?,?,?,'reserved',?,?)")
                .run(key,domain(account),account.id,actor,route,tokens,Date.now());
            return key;
        });
    }
    send(key: string,account: Account,quota: Quota|undefined,tokens: number): number {
        return this.store.transaction(()=>{
            tokens=demandTokens(tokens);this.check(account,quota,tokens,key);
            const order=this.tick();
            const row=this.db.prepare("UPDATE quota_credit_attempts SET phase='sent',estimated_tokens=?,sent_order=? WHERE id=? AND domain=? AND phase='reserved'").run(tokens,order,key,domain(account));
            if (row.changes!==1) throw new AppError(409,'CREDIT_STATE','La prenotazione è scaduta o il dominio quota è cambiato. Ripeti la selezione.');
            return order;
        });
    }
    cancel(key: string): void {
        this.db.prepare("UPDATE quota_credit_attempts SET phase='cancelled',ended_ms=? WHERE id=? AND phase='reserved'").run(Date.now(),key);
    }
    /** A CLI preflight or a verified admission refusal can prove no prompt was sent to the model. */
    cancelBeforeDispatch(key: string): void {
        this.db.prepare("UPDATE quota_credit_attempts SET phase='cancelled',ended_ms=?,ended_order=? WHERE id=? AND phase='sent'").run(Date.now(),this.tick(),key);
    }
    settle(key: string,uncertain: boolean,actual?: number): void {
        this.db.prepare("UPDATE quota_credit_attempts SET phase=?,actual_tokens=?,ended_order=?,ended_ms=? WHERE id=? AND phase='sent'")
            .run(uncertain?'uncertain':'finished',validAmount(actual)?actual:null,this.tick(),Date.now(),key);
    }
    receipt(attemptId: string, actorId: string) {
        return this.db.prepare(`SELECT id,account AS accountId,route AS routeId,phase,
            estimated_tokens AS estimatedTokens,actual_tokens AS actualTokens,reserved_ms AS reservedAtMs,
            ended_ms AS endedAtMs FROM quota_credit_attempts WHERE id=? AND actor=?`).get(attemptId,actorId);
    }
    /** Caller commits each counter independently. Missing dimensions never erase a balance. */
    observe(account: Account,observation: QuotaObservation,order: number, attempt?: string): Set<Dimension> {
        const accepted=new Set<Dimension>();
        const at=Date.now(),stamp=Date.parse(observation.observedAt);
        if (!Number.isFinite(stamp) || stamp>at+1000 || observation.state==='unknown') return accepted;
        const key=domain(account);
        for (const [dimension,reset] of dimensions) {
            const value=observation[dimension];if (!validAmount(value)) continue;
            const row=this.db.prepare('SELECT * FROM quota_credit_windows WHERE domain=? AND dimension=?').get(key,dimension) as unknown as Window|undefined;
            if (row && (row.cutoff>order || row.observed>stamp)) continue;
            const explicitReset=observation[reset] ? Date.parse(observation[reset]!) : null;
            const priorReset=row?.resets ?? null;
            const resets=explicitReset!==null && Number.isFinite(explicitReset) ? explicitReset : (priorReset!==null && priorReset>at ? priorReset : null);
            const after=priorReset!==null && stamp>=priorReset ? priorReset : row?.after_ms ?? 0;
            this.db.prepare('INSERT OR REPLACE INTO quota_credit_windows(domain,dimension,balance,observed,resets,after_ms,cutoff,covered) VALUES (?,?,?,?,?,?,?,?)')
                .run(key,dimension,value,stamp,resets,after,order,attempt ?? null);
            accepted.add(dimension);
        }
        return accepted;
    }
}
