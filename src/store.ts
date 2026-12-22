import { DatabaseSync, backup, type StatementSync } from 'node:sqlite';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { purgeJourneyThread } from './project-journey.ts';
import { administratorProjectAccess, canSeeProject } from './project-access.ts';
import type { AgentTask, Approval, Artifact, ContextCheckpoint, ContextManifest, ContextReport, Conversation, Evidence, HistoryPage, KnowledgeCitation, Memory, Project, Run, RunEvent, User } from './contracts.ts';
import { checkpointDraft, compactReply, estimateTokens, type ContextMessage } from './context.ts';
import { AppError, assert, hash, id, now, str } from './util.ts';
import { accessibleRun } from './run-access.ts';
import { confirmedProcessStop } from './execution/process-outcome.ts';
import { confirmedEditorStop } from './execution/editor-outcome.ts';
import { contextPresentation, presentRun } from './run-presentation.ts';
const openRunStatus = "json_extract(data,'$.status') NOT IN ('succeeded','failed','cancelled')";
type Entity = {
    id: string;
    ownerId?: string;
    projectId?: string;
};
interface TaskProgress extends Entity {
    runId: string; taskId: string; attempt: number; attemptId?: string; output?: string;
    reasoningStartedAt?: string;
    reasoningSummary?: AgentTask['reasoningSummary'];
}
export class Store {
    conversationServerIds: (user: User) => string[] = () => [];
    db: DatabaseSync;
    private readonly deletedProject: StatementSync;
    private readonly streamRunIdentity: StatementSync;
    directory: string;
    events = new EventEmitter();
    key: Buffer;
    lock?: string;
    constructor(directory: string, options: {
        lock?: boolean;
    } = {}) {
        this.directory = path.resolve(directory);
        mkdirSync(this.directory, { recursive: true, mode: 0o700 });
        chmodSync(this.directory, 0o700);
        if (options.lock !== false) {
            this.lock = path.join(this.directory, 'coordinator.lock');
            if (existsSync(this.lock)) {
                const pid = Number(readFileSync(this.lock, 'utf8'));
                let active = true;
                try {
                    process.kill(pid, 0);
                }
                catch (e) {
                    active = (e as NodeJS.ErrnoException).code !== 'ESRCH';
                }
                if (active)
                    throw new AppError(409, 'LOCKED', 'Un coordinator usa già questa directory di stato.');
                rmSync(this.lock);
            }
            const fd = openSync(this.lock, 'wx', 0o600);
            writeFileSync(fd, String(process.pid));
            closeSync(fd);
        }
        const keyPath = path.join(this.directory, 'master.key');
        if (!existsSync(keyPath))
            writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
        chmodSync(keyPath, 0o600);
        this.key = readFileSync(keyPath);
        if (this.key.length !== 32)
            throw new Error('Invalid master.key');
        const dbPath = path.join(this.directory, 'control.sqlite');
        this.db = new DatabaseSync(dbPath);
        chmodSync(dbPath, 0o600);
        this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS entities(id TEXT PRIMARY KEY,kind TEXT NOT NULL,owner TEXT,project TEXT,data TEXT NOT NULL,updated TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS entities_project_thread_time ON entities(kind,project,json_extract(data,'$.conversationId'),json_extract(data,'$.createdAt'),id);
      CREATE INDEX IF NOT EXISTS entities_project_time ON entities(kind,project,json_extract(data,'$.createdAt'),id);
      CREATE INDEX IF NOT EXISTS entities_kind ON entities(kind,owner,project);
      CREATE INDEX IF NOT EXISTS entities_background_missions ON entities(updated,id)
      WHERE kind='run' AND json_extract(data,'$.status') IN ('paused','interrupted') AND json_extract(data,'$.background.deadlineAt') IS NOT NULL;
      CREATE INDEX IF NOT EXISTS entities_history ON entities(kind,owner,project,json_extract(data,'$.createdAt'),id);
      CREATE INDEX IF NOT EXISTS entities_conversation ON entities(kind,owner,json_extract(data,'$.conversationId'));
      CREATE INDEX IF NOT EXISTS entities_run_projection ON entities(kind,json_extract(data,'$.runId'));
      CREATE INDEX IF NOT EXISTS entities_history_owned ON entities(kind,owner,COALESCE(json_extract(data,'$.createdAt'),updated),id);
      CREATE TABLE IF NOT EXISTS project_deletions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,actor TEXT NOT NULL,deleted_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS deleted_project_blobs(digest TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS auth(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,kind TEXT NOT NULL,expires INTEGER);
      CREATE TABLE IF NOT EXISTS secrets(id TEXT PRIMARY KEY,encrypted TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,project TEXT,run TEXT,data TEXT NOT NULL,created TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_owner ON events(owner,id);
      CREATE INDEX IF NOT EXISTS events_run ON events(owner,run,id);
      CREATE INDEX IF NOT EXISTS events_completed_inference ON events(owner,run) WHERE json_extract(data, '$.type')='inference.completed';
      CREATE INDEX IF NOT EXISTS events_completed_created ON events(created) WHERE json_extract(data, '$.type')='inference.completed';
      CREATE TABLE IF NOT EXISTS inference_usage(id TEXT PRIMARY KEY,owner TEXT NOT NULL,route TEXT NOT NULL,account TEXT NOT NULL,input_tokens INTEGER,output_tokens INTEGER,total_ms INTEGER,ttft_ms REAL,decode_tps REAL,prefill_tps REAL,created TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS inference_usage_created ON inference_usage(created);
      CREATE TABLE IF NOT EXISTS hardware_observations(kind TEXT NOT NULL,id TEXT NOT NULL,source TEXT NOT NULL,sample TEXT NOT NULL,PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS memory_versions(id TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(id,revision));
      CREATE TABLE IF NOT EXISTS chunks(id TEXT PRIMARY KEY,document TEXT NOT NULL,content TEXT NOT NULL,model TEXT,vector TEXT);
      CREATE INDEX IF NOT EXISTS chunks_document ON chunks(document);
      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(id UNINDEXED,document UNINDEXED,content,tokenize='unicode61');
      PRAGMA user_version=1;`);
        this.deletedProject = this.db.prepare('SELECT 1 FROM project_deletions WHERE id=?');
        this.streamRunIdentity = this.db.prepare("SELECT owner,project FROM entities WHERE kind='run' AND id=?");
        this.events.setMaxListeners(300);
    }
    private checkProjectScope(scope?: string): void {
        if (scope) assert(!this.deletedProject.get(scope), 410, 'PROJECT_DELETED', 'Questo progetto è stato eliminato.');
    }
    put<T extends Entity>(kind: string, value: T): T {
        this.checkProjectScope(kind === 'project' ? value.id : value.projectId);
        this.db.prepare('INSERT INTO entities VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,owner=excluded.owner,project=excluded.project,data=excluded.data,updated=excluded.updated').run(value.id, kind, value.ownerId ?? null, value.projectId ?? null, JSON.stringify(value), now());
        if (kind === 'user' && (value as Entity & {role?:string}).role !== 'admin')
            this.db.prepare("DELETE FROM entities WHERE kind='full-access-grant' AND owner=?").run(value.id);
        if (kind === 'run') this.db.prepare("DELETE FROM entities WHERE kind='task-progress' AND json_extract(data,'$.runId')=?").run(value.id);
        return structuredClone(value);
    }
    /** Streaming checkpoints write one task rather than the complete team DAG.
     * Journal/approval/tool boundaries still commit the complete canonical run. */
    checkpointTask(run: Run, task: AgentTask): void {
        if (task.status !== 'running' || (task.output === undefined && !task.reasoningStartedAt)) return;
        this.put<TaskProgress>('task-progress', {id:'progress_'+task.id,ownerId:run.ownerId,projectId:run.projectId,
            runId:run.id,taskId:task.id,attempt:task.attempt,attemptId:task.attempts?.at(-1)?.id,output:task.output,
            reasoningStartedAt:task.reasoningStartedAt,reasoningSummary:task.reasoningSummary});
    }
    private hydrateRun(run: Run): Run {
        if (!run.tasks?.some(task => task.status === 'running')) return run;
        const rows = this.db.prepare("SELECT data FROM entities WHERE kind='task-progress' AND owner=? AND project=? AND json_extract(data,'$.runId')=?").all(run.ownerId,run.projectId,run.id);
        for (const row of rows) {
            const progress = JSON.parse(String(row.data)) as TaskProgress;
            const task = run.tasks.find(task => task.id === progress.taskId && task.status === 'running'
                && task.attempt === progress.attempt && task.attempts?.at(-1)?.id === progress.attemptId);
            // A checkpoint left behind after a full commit cannot replace newer
            // text, another attempt, a completed task or an unrelated run.
            if (!task) continue;
            if (progress.output?.startsWith(task.output ?? '')) task.output = progress.output;
            if (progress.reasoningStartedAt) task.reasoningStartedAt = progress.reasoningStartedAt;
            if (progress.reasoningSummary) task.reasoningSummary = progress.reasoningSummary;
        }
        return run;
    }
    /** owner/project are committed with data by put(). Never load the task DAG
     * or its progress checkpoints just to authorize an event frame. */
    runIdentity(id: string): Pick<Run, 'id' | 'ownerId' | 'projectId'> | undefined {
        const row = this.streamRunIdentity.get(id);
        if (typeof row?.owner !== 'string' || typeof row.project !== 'string') return;
        return {id, ownerId: row.owner, projectId: row.project};
    }
    /** Only an otherwise authorized delegate needs this JSON field. */
    runAllowsDelegation(id: string): boolean {
        return !!this.db.prepare(`SELECT 1 FROM entities WHERE kind='run' AND id=?
            AND COALESCE(json_extract(data,'$.infrastructurePrivate'),0)=0`).get(id);
    }
    get<T>(kind: string, key: string): T | undefined {
        const row = this.db.prepare('SELECT data FROM entities WHERE kind=? AND id=?').get(kind, key);
        if (!row) return;
        const value = JSON.parse(String(row.data));
        return (kind === 'run' ? this.hydrateRun(value) : value) as T;
    }
    require<T>(kind: string, key: string): T { const value = this.get<T>(kind, key); if (!value)
        throw new AppError(404, 'NOT_FOUND', 'Elemento non trovato.'); return value; }
    all<T>(kind: string): T[] { return this.db.prepare('SELECT data FROM entities WHERE kind=? ORDER BY updated DESC').all(kind).map(r => {
        const value = JSON.parse(String(r.data)); return (kind === 'run' ? this.hydrateRun(value) : value) as T;
    }); }
    revokeChatAccess(conversationId:string):void {
        this.db.prepare("DELETE FROM entities WHERE kind='full-access-grant' AND json_extract(data,'$.conversationId')=?").run(conversationId);
    }
    remove(kind: string, key: string): void { this.db.prepare('DELETE FROM entities WHERE kind=? AND id=?').run(kind, key); }
    unsettledConversationRunIds(conversation: Conversation): string[] {
        return this.db.prepare(`SELECT id FROM entities
            WHERE kind='run' AND owner=? AND project=? AND json_extract(data,'$.conversationId')=?
              AND (${openRunStatus}
                   OR EXISTS (SELECT 1 FROM json_each(entities.data,'$.operations') op
                              WHERE json_extract(op.value,'$.state') IN ('dispatched','awaiting_approval','running','uncertain')))
            `).all(conversation.ownerId, conversation.projectId, conversation.id).map(row => String(row.id));
    }
    conversationHasOpenRuns(conversation: Conversation): boolean {
        return this.unsettledConversationRunIds(conversation).length > 0;
    }
    deleteConversation(user: User, conversationId: string): void {
        this.transaction(() => {
            const conversation = this.own<Conversation>(user, 'conversation', conversationId);
            const scope = [user.id, conversation.projectId, conversationId] as const;
            assert(!this.conversationHasOpenRuns(conversation), 409, 'ACTIVE_RUN', 'Concludi le missioni aperte e riconcilia gli effetti incerti prima di eliminare la conversazione.');
            this.db.prepare(`DELETE FROM secrets WHERE id IN (SELECT 'parked-tool:'||a.id FROM entities a
                JOIN entities r ON r.id=json_extract(a.data,'$.runId') AND r.kind='run'
                WHERE a.kind='approval' AND r.owner=? AND r.project=? AND json_extract(r.data,'$.conversationId')=?)`).run(...scope);
            // The dossier retains its original digest, provenance, test results and delivered artifacts.
            this.db.prepare(`UPDATE entities SET data=json_set(json_remove(data,'$.assembledMessages'),'$.unavailableReason',?)
                WHERE kind='context-manifest' AND owner=? AND project=? AND json_extract(data,'$.conversationId')=?`)
                .run('Conversazione eliminata. Sono disponibili digest e provenienza del prompt.', ...scope);
            this.db.prepare(`DELETE FROM entities WHERE kind IN ('context-checkpoint','ui-draft','conversation-rewrite','conversation-visibility','followup-queue','followup-receipt','delegated-task','consult-budget')
                AND owner=? AND project=? AND json_extract(data,'$.conversationId')=?`).run(...scope);
            this.db.prepare(`UPDATE entities SET data=json_remove(data,'$.conversationId','$.runId','$.taskId')
                WHERE kind='ui-position' AND owner=? AND project=? AND json_extract(data,'$.conversationId')=?`).run(...scope);
            purgeJourneyThread(this,conversation.projectId,conversationId);
            this.revokeChatAccess(conversationId);
            this.remove('conversation', conversationId);
        });
    }
    transaction<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try {
        const out = fn();
        this.db.exec('COMMIT');
        return out;
    }
    catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
    } }
    /** Default owner for new catalogue entries. Editing an account must not
     * make it the default simply because all() sorts by modification time. */
    initialAdministrator(): User | undefined {
        const row = this.db.prepare(`SELECT data FROM entities
            WHERE kind = 'user' AND json_extract(data, '$.role') = 'admin'
            ORDER BY json_extract(data, '$.createdAt'), rowid LIMIT 1`).get();
        return row ? JSON.parse(String(row.data)) as User : undefined;
    }
    createUser(name: string, role: User['role']): {
        user: User;
        token: string;
    } { const user: User = { id: id('usr'), name, role, createdAt: now() }; const token = randomBytes(32).toString('base64url'); this.transaction(() => { this.put('user', user); this.db.prepare('INSERT INTO auth VALUES (?,?,?,NULL)').run(hash(token), user.id, 'key'); }); return { user, token }; }
    authenticate(token: string, kind?: 'key' | 'session'): User | undefined { if (token.length > 1024)
        return; const row = this.db.prepare('SELECT user_id,kind,expires FROM auth WHERE hash=?').get(hash(token)); if (!row || (kind && row.kind !== kind) || (row.expires !== null && Number(row.expires) < Date.now()))
        return; return this.get<User>('user', String(row.user_id)); }
    session(user: User): string { const token = randomBytes(32).toString('base64url'); this.db.prepare('INSERT INTO auth VALUES (?,?,?,?)').run(hash(token), user.id, 'session', Date.now() + 12 * 60 * 60 * 1000); this.db.prepare('DELETE FROM auth WHERE expires IS NOT NULL AND expires<?').run(Date.now()); return token; }
    logout(token: string): void { this.db.prepare('DELETE FROM auth WHERE hash=? AND kind=?').run(hash(token), 'session'); }
    setSecret(key: string, value: string): void { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv); const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); this.db.prepare('INSERT OR REPLACE INTO secrets VALUES (?,?)').run(key, Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')); }
    removeSecret(key: string): void { this.db.prepare('DELETE FROM secrets WHERE id=?').run(key); }
    secret(key: string): string | undefined { const row = this.db.prepare('SELECT encrypted FROM secrets WHERE id=?').get(key); if (!row)
        return; const data = Buffer.from(String(row.encrypted), 'base64'); const decipher = createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12)); decipher.setAuthTag(data.subarray(12, 28)); return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'); }
    emit(event: Omit<RunEvent, 'id' | 'createdAt'>): RunEvent {
        this.checkProjectScope(event.projectId);
        const createdAt = now();
        const value = { ...event, createdAt };
        const result = this.db.prepare('INSERT INTO events(owner,project,run,data,created) VALUES (?,?,?,?,?)').run(event.ownerId, event.projectId ?? null, event.runId ?? null, JSON.stringify(value), createdAt);
        const out = { ...value, id: Number(result.lastInsertRowid) };
        this.events.emit('event', out); return out;
    }
    replay(owner: string, after = 0, limit = 500, includeGranted = false): RunEvent[] {
        const granted = includeGranted ? ` OR EXISTS (SELECT 1 FROM entities ra, json_each(ra.data,'$.grants') g
            WHERE ra.kind='run-access' AND json_extract(ra.data,'$.runId')=events.run
            AND json_extract(g.value,'$.userId')=? AND EXISTS (SELECT 1 FROM json_each(g.value,'$.capabilities') cap WHERE cap.value='view'))` : '';
        return this.db.prepare(`SELECT id,data FROM events WHERE (owner=?${granted}) AND id>? ORDER BY id LIMIT ?`)
            .all(...(includeGranted ? [owner, owner, after, limit] : [owner, after, limit]))
            .map(r => ({ ...JSON.parse(String(r.data)), id: Number(r.id) }));
    }
    /** A UI replay is a page, not the durable retry state for a task. */
    hasRunEvent(run: Run, type: string, taskId?: string): boolean {
        return !!this.db.prepare(`SELECT 1 FROM events WHERE owner=? AND run=? AND project=?
            AND json_extract(data,'$.type')=? AND (? IS NULL OR json_extract(data,'$.taskId')=?)
            LIMIT 1`).get(run.ownerId, run.id, run.projectId, type, taskId ?? null, taskId ?? null);
    }
    /** Internal observations scoped to one owner and run. The existing run
     * projection index avoids parsing unrelated tool outputs on every round. */
    evidenceForRun(run: Run, purpose: 'web' | 'report'): Array<Evidence & {ownerId:string}> {
        const filter = purpose === 'web'
            ? "json_extract(data,'$.title') IN ('search_web','Ricerca sul web','open_web_source')"
            : "json_extract(data,'$.kind') IN ('test','review','deployment')";
        return this.db.prepare(`SELECT data FROM entities INDEXED BY entities_run_projection
            WHERE kind='evidence' AND json_extract(data,'$.runId')=? AND owner=? AND project=?
              AND ${filter} ORDER BY updated DESC,id DESC`)
            .all(run.id, run.ownerId, run.projectId).map(row => JSON.parse(String(row.data)));
    }
    projectFor(user: User, key: string): Project { const p = this.require<Project>('project', key); if (!canSeeProject(user, p))
        throw new AppError(404, 'NOT_FOUND', 'Progetto non trovato.'); return p; }
    own<T extends Entity>(user: User, kind: string, key: string): T { const x = this.require<T>(kind, key); if (x.ownerId !== user.id)
        throw new AppError(404, 'NOT_FOUND', 'Elemento non trovato.'); if (x.projectId)
        this.projectFor(user, x.projectId); return x; }
    /** Keyset pages use immutable creation time + ID, not mutable updated time. ACL is rechecked on every page. */
    listRuns(user: User, options: { projectId?: string; conversationId?: string; cursor?: string; limit?: number; bootstrapSelection?: string } = {}): HistoryPage<Run> & {openIds?: string[]} {
        if (options.conversationId) {
            const conversation = this.own<Conversation>(user, 'conversation', options.conversationId);
            assert(!options.projectId || conversation.projectId === options.projectId, 404, 'NOT_FOUND', 'Conversazione non trovata.');
        }
        const page = this.historyPage<Run>(user, 'run', options);
        return {...page, items: page.items.map(run => presentRun(this, user, run))};
    }
    listEvidence(user: User, options: { projectId?: string; runId?: string; cursor?: string; limit?: number } = {}): HistoryPage<Evidence> {
        if (options.runId) {
            const run = accessibleRun(this, user, options.runId);
            assert(!options.projectId || run.projectId === options.projectId, 404, 'NOT_FOUND', 'Missione non trovata.');
        }
        return this.historyPage<Evidence>(user, 'evidence', options);
    }
    private historyPage<T>(user: User, kind: 'run' | 'evidence', options: { projectId?: string; conversationId?: string; runId?: string; cursor?: string; limit?: number; bootstrapSelection?: string }): HistoryPage<T> & {openIds?: string[]} {
        if (options.projectId) this.projectFor(user, options.projectId);
        const limit = options.limit ?? (kind === 'run' ? 50 : 100);
        assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= (kind === 'run' ? 200 : 1000), 400, 'LIMIT', 'Dimensione pagina non valida.');
        const runId = kind === 'run' ? 'e.id' : "json_extract(e.data,'$.runId')";
        const grant = `EXISTS (SELECT 1 FROM entities ra, json_each(ra.data,'$.grants') g
            JOIN entities rp ON rp.kind='project' AND rp.id=ra.project
            WHERE ra.kind='run-access' AND json_extract(ra.data,'$.runId')=${runId} AND ra.project=e.project
              AND json_extract(g.value,'$.userId')=? AND EXISTS(SELECT 1 FROM json_each(g.value,'$.capabilities') cap WHERE cap.value='view')
              AND (rp.owner=? OR EXISTS (SELECT 1 FROM json_each(rp.data,'$.memberIds') member WHERE member.value=?)))`;
        const filters = ["e.kind=?", `(e.owner=? OR ${grant})`, `EXISTS (SELECT 1 FROM entities p WHERE p.kind='project' AND p.id=e.project AND (p.owner=? OR ${administratorProjectAccess} OR EXISTS (SELECT 1 FROM json_each(p.data,'$.memberIds') member WHERE member.value=?)))`];
        const values: Array<string | number> = [kind, user.id, user.id, user.id, user.id, user.id, user.role, user.id];
        if (options.projectId) { filters.push('e.project=?'); values.push(options.projectId); }
        if (options.conversationId) { filters.push("json_extract(e.data,'$.conversationId')=?"); values.push(options.conversationId); }
        if (options.runId) { filters.push("json_extract(e.data,'$.runId')=?"); values.push(options.runId); }
        const total = Number(this.db.prepare('SELECT count(*) AS n FROM entities e WHERE ' + filters.join(' AND ')).get(...values)!.n);
        const scope = [1, kind, user.id, options.projectId ?? '', options.conversationId ?? '', options.runId ?? ''];
        const created = "COALESCE(json_extract(e.data,'$.createdAt'),e.updated)";
        if (options.cursor) {
            let cursor: unknown;
            try { assert(options.cursor.length <= 4096 && /^[A-Za-z0-9_-]+$/.test(options.cursor), 400, 'CURSOR', 'Cursore non valido.'); cursor = JSON.parse(Buffer.from(options.cursor, 'base64url').toString()); }
            catch { throw new AppError(400, 'CURSOR', 'Cursore non valido.'); }
            assert(Array.isArray(cursor) && cursor.length === 8 && JSON.stringify(cursor.slice(0, 6)) === JSON.stringify(scope) && typeof cursor[6] === 'string' && typeof cursor[7] === 'string', 400, 'CURSOR', 'Cursore non valido per questa ricerca.');
            filters.push(`(${created} < ? OR (${created} = ? AND e.id < ?))`);
            values.push(cursor[6], cursor[6], cursor[7]);
        }
        // Both pages share one bootstrap response with the selected chat and
        // the catalogue. A thousand 64k receipts alone exceed the editor's
        // response limit. Advance only past whole items actually delivered.
        const pageBytes = (kind === 'run' ? 6 : 2) * 1024 * 1024;
        const rows = this.db.prepare(`SELECT e.id,e.data,${created} AS created FROM entities e WHERE ${filters.join(' AND ')} ORDER BY ${created} DESC,e.id DESC LIMIT ?`);
        const items: T[] = [];
        let bytes = 0, last: [string, string] | undefined, nextCursor: string | null = null;
        for (const row of rows.iterate(...values, limit + 1)) {
            const data = String(row.data);
            bytes += Buffer.byteLength(data);
            // A single large item must still make progress on its own page.
            if (last && (items.length >= limit || bytes > pageBytes)) {
                nextCursor = Buffer.from(JSON.stringify([...scope, ...last])).toString('base64url');
                break;
            }
            const value = JSON.parse(data);
            items.push((kind === 'run' ? this.hydrateRun(value) : value) as T);
            last = [String(row.created), String(row.id)];
        }
        // Retain discoverability of open and resumable turns outside the
        // bootstrap page, with the same ACL and without changing page order.
        const page = { items, nextCursor, total, hasMore: nextCursor !== null };
        if (kind !== 'run' || !nextCursor || !last || options.bootstrapSelection === undefined) return page;
        const openIds = this.db.prepare(`SELECT e.id FROM entities e WHERE ${filters.join(' AND ')}
            AND ${openRunStatus} AND (${created},e.id) < (?,?)
            ORDER BY json_extract(e.data,'$.conversationId')=? DESC,e.updated DESC,e.id DESC LIMIT 12`)
            .all(...values, ...last, options.bootstrapSelection).map(row => String(row.id));
        return openIds.length ? {...page, openIds} : page;
    }
    private latestCheckpoint(conversationId: string): ContextCheckpoint | undefined {
        const row = this.db.prepare("SELECT data FROM entities WHERE kind='context-checkpoint' AND json_extract(data,'$.conversationId')=? ORDER BY CAST(json_extract(data,'$.revision') AS INTEGER) DESC LIMIT 1").get(conversationId);
        return row ? JSON.parse(String(row.data)) as ContextCheckpoint : undefined;
    }
    /** No LLM call. Persist the exact user-intent ledger when the complete history changes. */
    refreshConversationCheckpoint(user: User, conversationId: string, options: { excludeRunId?: string } = {}): ContextCheckpoint | undefined {
        const conversation = this.own<Conversation>(user, 'conversation', conversationId);
        const history = conversation.messages.filter(message => message.runId !== options.excludeRunId || !options.excludeRunId);
        if (!history.some(message => message.status !== 'streaming')) return undefined;
        const draft = checkpointDraft(history), previous = this.latestCheckpoint(conversationId);
        let compactedReplyIds: string[] | undefined;
        if (previous && !previous.invalidatedAt) {
            try {
                this.validateCheckpoint(user, conversation, previous);
                if (previous.method === 'explicit' || previous.historyDigest === draft.historyDigest) return previous;
                compactedReplyIds = previous.compactedReplyIds;
            } catch { /* A changed/removed source is never copied into a replacement checkpoint. */ }
        }
        const checkpoint: ContextCheckpoint = { ...draft, id: id('ctx'), conversationId, projectId: conversation.projectId, ownerId: user.id,
            revision: (previous?.revision ?? 0) + 1, createdAt: now(), ...(compactedReplyIds?.length ? { compactedReplyIds } : {}) };
        this.put('context-checkpoint', checkpoint);
        return checkpoint;
    }
    compactConversation(user: User, conversationId: string, lastMessageId: string, expectedRevision: number): { revision: number; replyCount: number; estimatedTokensSaved: number } {
        const chat = this.own<Conversation>(user, 'conversation', conversationId);
        assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Serve il permesso di modificare la conversazione.');
        assert(!this.conversationHasOpenRuns(chat), 409, 'ACTIVE_RUN', 'Il contesto può essere compattato al termine delle attività aperte.');
        assert(chat.messages.at(-1)?.id === lastMessageId && !chat.messages.some(message => message.status === 'streaming'),
            409, 'CONVERSATION_CHANGED', 'Attendi la fine della risposta e riapri il contesto della chat.');
        const previous = this.conversationCheckpoint(user, conversationId);
        assert((previous?.revision ?? 0) === expectedRevision, 409, 'CHECKPOINT_CONFLICT', 'Il contesto è cambiato. Riaprilo per aggiornarlo.');
        const compacted = new Set(previous?.compactedReplyIds), added: string[] = [];
        let estimatedTokensSaved = 0;
        for (const message of chat.messages) {
            if (message.role !== 'assistant' || compacted.has(message.id)) continue;
            const excerpt = compactReply(message.text);
            if (excerpt === message.text) continue;
            added.push(message.id);
            estimatedTokensSaved += estimateTokens(message.text) - estimateTokens(excerpt);
        }
        if (!added.length) return { revision: expectedRevision, replyCount: 0, estimatedTokensSaved: 0 };
        const draft = checkpointDraft(chat.messages);
        const checkpoint: ContextCheckpoint = { ...draft, ...previous, id: id('ctx'), ownerId: user.id, conversationId, projectId: chat.projectId,
            revision: expectedRevision + 1, createdAt: now(), historyDigest: draft.historyDigest, coversThroughMessageId: draft.coversThroughMessageId,
            messageRefs: draft.messageRefs, intentMessageIds: draft.intentMessageIds, compactedReplyIds: [...compacted, ...added] };
        this.validateCheckpoint(user, chat, checkpoint);
        this.put('context-checkpoint', checkpoint);
        this.emit({ ownerId: user.id, projectId: chat.projectId, type: 'context.checkpoint.saved', data: { conversationId, checkpointId: checkpoint.id, revision: checkpoint.revision } });
        return { revision: checkpoint.revision, replyCount: added.length, estimatedTokensSaved };
    }
    saveConversationCheckpoint(user: User, conversationId: string, input: {
        objective: string; constraints?: string[]; decisions?: string[]; superseded?: string[]; openWork?: string[];
        messageIds?: string[]; sourceRefs?: KnowledgeCitation[]; expectedRevision?: number;
    }): ContextCheckpoint {
        const conversation = this.own<Conversation>(user, 'conversation', conversationId), previous = this.latestCheckpoint(conversationId);
        assert(input.expectedRevision === undefined || input.expectedRevision === (previous?.revision ?? 0), 409, 'CHECKPOINT_CONFLICT', 'Il checkpoint è cambiato: rileggi prima di aggiornarlo.');
        const list = (value: string[] | undefined): string[] => {
            assert(value === undefined || (Array.isArray(value) && value.length <= 100), 400, 'CHECKPOINT', 'Elenco checkpoint non valido.');
            return (value ?? []).map(value => str(value, 'Voce checkpoint', 4000));
        };
        assert(input.messageIds === undefined || (Array.isArray(input.messageIds) && input.messageIds.every(value => typeof value === 'string')), 400, 'CHECKPOINT', 'Riferimenti messaggi non validi.');
        const selected = new Set(input.messageIds ?? conversation.messages.filter(message => message.status !== 'streaming').map(message => message.id));
        const messages = conversation.messages.filter(message => selected.has(message.id) && message.status !== 'streaming');
        assert(messages.length === selected.size, 400, 'CHECKPOINT', 'Il checkpoint cita messaggi assenti o incompleti.');
        const draft = checkpointDraft(messages);
        const compacted = new Set(previous?.invalidatedAt ? [] : previous?.compactedReplyIds);
        const oldHashes = new Map(previous?.messageRefs.map(ref => [ref.id, ref.sha256]));
        const compactedReplyIds = draft.messageRefs.filter(ref => compacted.has(ref.id) && ref.sha256 === oldHashes.get(ref.id)).map(ref => ref.id);
        const checkpoint: ContextCheckpoint = { ...draft, id: id('ctx'), conversationId, projectId: conversation.projectId, ownerId: user.id,
            revision: (previous?.revision ?? 0) + 1, createdAt: now(), method: 'explicit', semanticCoverage: 'operator-specified',
            objective: str(input.objective, 'Obiettivo', 12000, true), constraints: list(input.constraints), decisions: list(input.decisions),
            superseded: list(input.superseded), openWork: list(input.openWork), sourceRefs: input.sourceRefs ?? [],
            ...(compactedReplyIds.length ? { compactedReplyIds } : {}) };
        assert(JSON.stringify(checkpoint).length <= 256000, 413, 'CHECKPOINT', 'Checkpoint oltre il limite.');
        assert(Array.isArray(checkpoint.sourceRefs) && checkpoint.sourceRefs.length <= 128, 400, 'CHECKPOINT', 'Fonti checkpoint non valide.');
        this.validateCheckpoint(user, conversation, checkpoint);
        this.put('context-checkpoint', checkpoint);
        this.emit({ ownerId: user.id, projectId: conversation.projectId, type: 'context.checkpoint.saved', data: { conversationId, checkpointId: checkpoint.id, revision: checkpoint.revision } });
        return checkpoint;
    }
    conversationCheckpoint(user: User, conversationId: string, revision?: number): ContextCheckpoint | undefined {
        const conversation = this.own<Conversation>(user, 'conversation', conversationId);
        let checkpoint = this.latestCheckpoint(conversationId);
        if (revision !== undefined) {
            assert(Number.isSafeInteger(revision) && revision >= 1, 400, 'REVISION', 'Revisione non valida.');
            const row = this.db.prepare("SELECT data FROM entities WHERE kind='context-checkpoint' AND json_extract(data,'$.conversationId')=? AND json_extract(data,'$.revision')=?").get(conversationId, revision);
            checkpoint = row ? JSON.parse(String(row.data)) as ContextCheckpoint : undefined;
        }
        if (checkpoint) this.validateCheckpoint(user, conversation, checkpoint);
        return checkpoint;
    }
    private validateCheckpoint(user: User, conversation: Conversation, checkpoint: ContextCheckpoint): void {
        assert(!checkpoint.invalidatedAt, 410, 'CHECKPOINT_WITHDRAWN', 'Checkpoint non più disponibile: una fonte è stata modificata o ritirata.');
        assert(checkpoint.ownerId === user.id && checkpoint.conversationId === conversation.id && checkpoint.projectId === conversation.projectId, 404, 'NOT_FOUND', 'Checkpoint non disponibile.');
        const messages = new Map(conversation.messages.map(message => [message.id, message]));
        for (const ref of checkpoint.messageRefs) {
            const message = messages.get(ref.id);
            assert(message && message.status !== 'streaming' && message.role === ref.role && hash(message.text) === ref.sha256, 409, 'CHECKPOINT_CHANGED', 'I messaggi rappresentati dal checkpoint sono cambiati.');
        }
        for (const ref of checkpoint.sourceRefs) {
            assert(ref && typeof ref.sourceId === 'string' && ref.sourceId.length <= 200 && typeof ref.sourceHash === 'string' && /^[a-f0-9]{64}$/.test(ref.sourceHash)
                && typeof ref.passageId === 'string' && ref.passageId.length <= 300 && typeof ref.excerptHash === 'string' && /^[a-f0-9]{64}$/.test(ref.excerptHash)
                && Number.isSafeInteger(ref.start) && Number.isSafeInteger(ref.end) && ref.start >= 0 && ref.end >= ref.start
                && (ref.scope === 'private' || ref.scope === 'project'), 400, 'CHECKPOINT', 'Citazione checkpoint non valida.');
            const memory = this.get<Memory>('memory', ref.sourceId), artifact = this.get<Artifact>('artifact', ref.sourceId);
            if (memory) {
                assert(memory.projectId === conversation.projectId && memory.status === 'approved' && (memory.ownerId === user.id || memory.scope === 'project') && memory.revision === ref.revision && hash(memory.content) === ref.sourceHash, 409, 'CHECKPOINT_SOURCE_CHANGED', 'Fonte checkpoint non più accessibile alla revisione richiesta.');
                assert(ref.end <= memory.content.length && hash(memory.content.slice(ref.start, ref.end)) === ref.excerptHash, 409, 'CHECKPOINT_SOURCE_CHANGED', 'Estratto checkpoint non corrispondente alla fonte.');
            } else assert(artifact && artifact.projectId === conversation.projectId && artifact.ownerId === user.id && artifact.sha256 === ref.sourceHash && ref.revision === undefined, 409, 'CHECKPOINT_SOURCE_CHANGED', 'Fonte checkpoint non più accessibile.');
        }
    }
    /** Remove derived text immediately on withdrawal, scope change, edit or forget. Originals keep their own retention policy. */
    invalidateSourceCheckpoints(sourceId: string): void {
        const rows = this.db.prepare("SELECT data FROM entities WHERE kind='context-checkpoint' AND EXISTS(SELECT 1 FROM json_each(entities.data,'$.sourceRefs') ref WHERE json_extract(ref.value,'$.sourceId')=?)").all(sourceId);
        for (const row of rows) {
            const checkpoint = JSON.parse(String(row.data)) as ContextCheckpoint;
            this.put('context-checkpoint', { ...checkpoint, objective: '', constraints: [], decisions: [], superseded: [], openWork: [], invalidatedAt: now(), invalidationReason: 'Source changed or withdrawn' });
        }
        const manifests = this.db.prepare("SELECT data FROM entities WHERE kind='context-manifest' AND EXISTS(SELECT 1 FROM json_each(entities.data,'$.report.sources') source WHERE json_extract(source.value,'$.id')=?)").all(sourceId);
        for (const row of manifests) {
            const manifest = JSON.parse(String(row.data)) as ContextManifest;
            delete manifest.assembledMessages;
            manifest.unavailableReason = 'Una fonte è stata modificata o ritirata; conservati soltanto digest e provenienza.';
            this.put('context-manifest', manifest);
        }
    }
    recordContextManifest(user: User, input: { runId: string; taskId: string; attemptId?: string; routeId: string; contextWindow?: number; report: ContextReport; messages: ContextMessage[]; routing?: ContextManifest['routing'] }): ContextManifest {
        const run = this.own<Run>(user, 'run', input.runId), task = run.tasks.find(task => task.id === input.taskId);
        assert(task, 404, 'NOT_FOUND', 'Task non trovato.');
        assert(!input.attemptId || task.attempts?.some(attempt => attempt.id === input.attemptId), 404, 'NOT_FOUND', 'Tentativo non trovato.');
        const manifest: ContextManifest = { id: id('ctxm'), ownerId: user.id, projectId: run.projectId, conversationId: run.conversationId,
            runId: run.id, taskId: task.id, attemptId: input.attemptId, routeId: input.routeId, contextWindow: input.contextWindow,
            createdAt: now(), assemblerVersion: 'context-v3', assembledMessages: structuredClone(input.messages), promptDigest: hash(JSON.stringify(input.messages)), report: structuredClone(input.report), routing: input.routing ? structuredClone(input.routing) : undefined,
            messages: input.messages.map(message => ({ role: message.role, sha256: hash(message.content), estimatedTokens: estimateTokens(message.content) })) };
        this.put('context-manifest', manifest);
        return manifest;
    }
    contextManifests(user: User, runId: string, options: { includeMessages?: boolean } = {}): ContextManifest[] {
        const run = accessibleRun(this, user, runId);
        const personal = run.ownerId === user.id;
        const payload = options.includeMessages && personal ? 'data' : "json_remove(data,'$.assembledMessages') AS data";
        const rows = this.db.prepare(`SELECT ${payload} FROM entities WHERE kind='context-manifest' AND owner=? AND project=? AND json_extract(data,'$.runId')=? ORDER BY updated,id`).all(run.ownerId, run.projectId, runId);
        return rows.map(row => {
            const manifest = JSON.parse(String(row.data)) as ContextManifest;
            const presentation = contextPresentation(this, user, run, manifest.report);
            manifest.report = presentation.report;
            const accessible = presentation.exactAvailable;
            if (!options.includeMessages || !accessible) delete manifest.assembledMessages;
            if (!accessible) manifest.unavailableReason = 'Una fonte non è più accessibile; il contesto originale non viene riesposto.';
            return manifest;
        });
    }
    recover(): number {
        let count = 0;
        const recovered: Run[] = [];
        const parkedApprovals = new Set(this.all<Approval>('approval').filter(a=>a.parkedOperationDigest && a.status==='pending' && Date.parse(a.expiresAt)>Date.now()).map(a=>a.runId));
        this.transaction(() => {
            for (const op of this.all<import('./git-contracts.ts').GitSyncReceipt>('git-operation')) {
                if (op.status === 'running') this.put('git-operation', { ...op, status: 'uncertain' });
            }
            for (const run of this.all<Run>('run')) {
                let stepsRecovered = false;
                for (const operation of run.operations ?? []) for (const step of operation.steps ?? []) {
                    if (step.state !== 'running') continue;
                    // A process may outlive the coordinator. Preserve the start
                    // receipt without inventing a completion time or replaying it.
                    step.state = 'uncertain';
                    stepsRecovered = true;
                }
                const pendingGit = run.operations?.filter(operation => ['promotion', 'cleanup'].includes(operation.kind) && ['dispatched', 'running'].includes(operation.state)) ?? [];
                if (pendingGit.length && ['awaiting_release', 'succeeded', 'failed', 'cancelled'].includes(run.status)) {
                    for (const operation of pendingGit) {
                        const task = run.tasks.find(item => item.id === operation.taskId);
                        const evidence = task?.evidenceIds.map(key => this.get<Evidence>('evidence', key)).find(item => item?.details?.operationId === operation.id);
                        operation.state = evidence ? evidence.ok ? 'succeeded' : 'failed' : 'uncertain';
                        operation.evidenceId = evidence?.id;
                        operation.finishedAt = evidence?.createdAt ?? now();
                        const attempt = task?.attempts?.at(-1);
                        if (task?.status === 'running') task.status = evidence ? evidence.ok ? 'succeeded' : 'failed' : 'blocked';
                        if (attempt?.status === 'running') {
                            attempt.status = evidence ? evidence.ok ? 'succeeded' : 'failed' : 'interrupted';
                            attempt.finishedAt = operation.finishedAt;
                        }
                    }
                    if (pendingGit.some(operation => operation.state === 'uncertain')) run.phase = 'Operazione Git interrotta · verifica l’esito e conferma l’arresto dell’esecutore per riconciliare il candidato';
                    run.updatedAt = now();
                    this.put('run', run);
                    recovered.push(run);
                    count++;
                    continue;
                }
                if (['queued', 'planning', 'executing', 'reviewing', 'verifying', 'deploying'].includes(run.status)) {
                    const wasDeploying = run.status === 'deploying';
                    run.status = 'interrupted';
                    run.phase = 'Coordinator riavviato: controllare evidenze prima di riprendere';
                    run.updatedAt = now();
                    for (const task of run.tasks) {
                        if (task.status === 'running') {
                            task.status = 'blocked';
                            task.error = 'Esito interrotto: nessun replay automatico.';
                        }
                        const attempt = task.attempts?.at(-1);
                        if (attempt?.status === 'running') {
                            attempt.status = task.status === 'succeeded' ? 'succeeded' : 'interrupted';
                            attempt.finishedAt = now();
                            attempt.error = task.error;
                        }
                    }
                    for (const operation of run.operations ?? []) {
                        if (!['dispatched', 'running', 'awaiting_approval'].includes(operation.state)) continue;
                        const task = run.tasks.find(item => item.id === operation.taskId);
                        const evidence = task?.evidenceIds.map(key => this.get<Evidence>('evidence', key)).find(item => item?.details?.operationId === operation.id);
                        const execution = evidence?.details?.execution as import('./execution/types.ts').ExecutionEvidence[] | undefined;
                        const stopped = operation.kind === 'command' && run.mode === 'chat' && evidence?.ok === false &&
                            (confirmedEditorStop(execution,run.spec?.targetId,run.spec?.workspace,operation.id) ||
                             confirmedProcessStop(execution,run.spec?.targetId,operation.executionWorkspace ?? run.spec?.workspace,operation.id,!!execution?.[0]?.serverStopConfirmed && run.fullAccess?.serverExecution==='native-v1'));
                        const interrupted = !stopped && execution?.some(item => item.timedOut || item.cancelled || item.uncertain) && !execution.some(item => item.rollback === 'succeeded');
                        if (evidence && !interrupted) {
                            operation.state = evidence.ok ? 'succeeded' : evidence.details?.denied ? 'denied' : 'failed';
                            operation.evidenceId = evidence.id;
                        } else if (operation.kind === 'write' && operation.download?.queued && operation.state !== 'running') {
                            // Consent was never handed to a runner. Never quarantine a queued file or replay an old approval.
                            operation.state = operation.state === 'awaiting_approval' ? 'denied' : 'failed';
                            const action=task?.actions?.find(item=>item.id===operation.id);
                            if (action) action.status='cancelled';
                            delete operation.download.queued;
                        } else if (operation.kind !== 'native' && operation.state === 'awaiting_approval' && !operation.approvalIds?.some(key => this.get<Approval>('approval', key)?.status === 'approved')) {
                            operation.state = 'denied';
                        } else {
                            operation.state = 'uncertain';
                        }
                        operation.finishedAt = now();
                    }
                    if (run.operations?.some(operation => operation.state === 'uncertain')) {
                        run.phase = 'Coordinator riavviato: riconciliare le operazioni incerte';
                    } else if (wasDeploying) {
                        const release = run.operations?.filter(operation => operation.kind === 'deploy').at(-1);
                        const evidence = release?.evidenceId ? this.get<Evidence>('evidence', release.evidenceId) : undefined;
                        const releaseTask = run.tasks.find(task => task.id === release?.taskId);
                        if (release?.state === 'succeeded' && evidence?.ok) {
                            run.status = 'succeeded';
                            run.phase = 'Distribuzione e health check ricostruiti dalle evidenze registrate';
                            run.releasedAt = evidence.createdAt;
                            if (releaseTask) {
                                releaseTask.status = 'succeeded';
                                releaseTask.error = undefined;
                                releaseTask.endedAt = evidence.createdAt;
                                const attempt = releaseTask.attempts?.at(-1);
                                if (attempt) { attempt.status = 'succeeded'; attempt.error = undefined; attempt.finishedAt = evidence.createdAt; }
                            }
                        } else if (release?.state === 'failed') {
                            run.status = 'failed';
                            run.phase = 'Rilascio fallito: controllare evidenze e rollback';
                        } else if (run.verificationPassed && run.verification) {
                            run.status = 'awaiting_release';
                            run.phase = 'Rilascio da autorizzare dopo il riavvio';
                        }
                    }
                    if (run.background && !wasDeploying && !run.operations?.some(operation => operation.state === 'uncertain')) {
                        const pending = parkedApprovals.has(run.id);
                        run.background.restartPending = !pending;
                        if (pending) {
                            run.status = 'paused';
                            run.phase = 'In attesa di approvazione';
                        }
                    }
                    this.put('run', run);
                    recovered.push(run);
                    count++;
                    const c = this.get<Conversation>('conversation', run.conversationId);
                    if (c) {
                        for (const m of c.messages)
                            if (m.runId === run.id && m.status === 'streaming')
                                m.status = 'error';
                        this.put('conversation', c);
                    }
                } else if (stepsRecovered) {
                    // Also repair a previously interrupted operation: its outer
                    // journal may already be uncertain before this restart.
                    run.updatedAt = now();
                    this.put('run', run);
                    recovered.push(run);
                    count++;
                }
            }
            for (const a of this.all<Approval>('approval'))
                if (a.status === 'pending') {
                    const run = a.parkedOperationDigest && this.get<Run>('run', a.runId);
                    if (run && run.background && ['paused','interrupted'].includes(run.status) && Date.parse(a.expiresAt) > Date.now()) continue;
                    a.status = 'expired';
                    a.decidedAt = now();
                    this.put('approval', a);
                    if(a.parkedOperationDigest) this.removeSecret('parked-tool:'+a.id);
                }
        });
        for (const run of recovered) this.emit({ ownerId: run.ownerId, projectId: run.projectId, runId: run.id, type: 'run.recovered', text: run.phase, data: { status: run.status, uncertainOperationIds: run.operations?.filter(operation => operation.state === 'uncertain').map(operation => operation.id) ?? [] } });
        return count;
    }
    backgroundMissionsReady(at:string):Run[] {
        const rows=this.db.prepare(`SELECT data FROM entities WHERE kind='run'
            AND json_extract(data,'$.status') IN ('paused','interrupted')
            AND json_extract(data,'$.background.deadlineAt') IS NOT NULL
            AND (json_extract(data,'$.background.restartPending')=1 OR json_extract(data,'$.background.retryAt')<=?
            OR (json_extract(data,'$.background.deadlineAt')<=? AND COALESCE(json_extract(data,'$.errorCode'),'')<>'MISSION_DEADLINE'))
            ORDER BY updated,id LIMIT 100`).all(at,at) as {data:string}[];
        return rows.map(row=>JSON.parse(row.data) as Run);
    }
    async backup(destination: string): Promise<void> { await backup(this.db, destination); chmodSync(destination, 0o600); }
    close(): void { this.db.close(); if (this.lock)
        rmSync(this.lock, { force: true }); this.events.removeAllListeners(); }
}
