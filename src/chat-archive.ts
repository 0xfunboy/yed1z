import type { Conversation, HistoryPage, User } from './contracts.ts';
import type { Store } from './store.ts';
import { AppError, assert, hash } from './util.ts';

const visible = `FROM entities c JOIN entities p ON c.project=p.id AND p.kind='project'
 WHERE c.kind='conversation' AND c.owner=? AND (p.owner=? OR ?='admin' OR EXISTS
 (SELECT 1 FROM json_each(p.data,'$.memberIds') m WHERE m.value=?))`;
const args = (user: User) => [user.id, user.id, user.role, user.id];
const summary = "json_remove(c.data,'$.messages') AS metadata, json_array_length(c.data,'$.messages') AS total";

function metadata(row: Record<string, unknown>): Conversation {
    const total = Number(row.total);
    return {...JSON.parse(String(row.metadata)), messages: [], messageWindow: {total, before: total}};
}

/** Private index. SQL removes the transcript before passing rows to the application. */
export function archiveIndex(store: Store, user: User, limit=24, selected='') {
    assert(Number.isSafeInteger(limit) && limit>0 && limit<=250,400,'CHAT_LIMIT','Dimensione della pagina non valida.');
    // Only IDs of the user's own visible threads leave SQLite for off-page rows.
    const ids = store.db.prepare('SELECT c.id,c.project '+visible+' ORDER BY c.updated DESC,c.id').all(...args(user));
    const totals: Record<string,number> = Object.create(null);
    for(const row of ids) totals[String(row.project)]=(totals[String(row.project)] ?? 0)+1;
    const conversations = store.db.prepare(`WITH ranked AS (SELECT c.id,
        row_number() OVER (PARTITION BY c.project ORDER BY c.updated DESC,c.id) AS n ${visible})
        SELECT ${summary} FROM ranked JOIN entities c ON c.id=ranked.id
        WHERE ranked.n<=? OR c.id=? ORDER BY c.updated DESC,c.id`).all(...args(user),limit,selected).map(metadata);
    return {conversations,chatArchive:{ids:ids.map(row=>String(row.id)),totals}};
}

/** Bounded metadata pages, ordered by immutable creation time. Unlike activity
 * time, this key cannot move an unread thread ahead of an existing cursor when
 * a colleague or another client appends messages. ACL is checked on every page.
 * Search matches content in SQLite; transcripts never leave the DB for indexing. */
export function conversationPage(store: Store, user: User, options: {
    projectId?: string; q?: string; cursor?: string; limit?: number;
} = {}): HistoryPage<Conversation> {
    const limit = options.limit ?? 24, query = (options.q ?? '').trim();
    assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 100, 400, 'CHAT_LIMIT', 'Dimensione della pagina non valida.');
    assert(query.length <= 500, 400, 'CHAT_SEARCH', 'Ricerca troppo lunga.');
    if (options.projectId) store.projectFor(user, options.projectId);
    let filter = visible;
    const values: Array<string | number> = args(user);
    if (options.projectId) { filter += ' AND c.project=?'; values.push(options.projectId); }
    if (query) {
        filter += ` AND (instr(lower(json_extract(c.data,'$.title')),lower(?))>0 OR EXISTS
            (SELECT 1 FROM json_each(c.data,'$.messages') msg WHERE instr(lower(json_extract(msg.value,'$.text')),lower(?))>0))`;
        values.push(query, query);
    }
    const total = Number(store.db.prepare('SELECT count(*) AS n ' + filter).get(...values)!.n);
    const created = "COALESCE(json_extract(c.data,'$.createdAt'),'')";
    const scope = [1, user.id, options.projectId ?? '', hash(query)];
    if (options.cursor) {
        let cursor: unknown;
        try {
            assert(options.cursor.length <= 2048 && /^[A-Za-z0-9_-]+$/.test(options.cursor), 400, 'CURSOR', 'Cursore non valido.');
            cursor = JSON.parse(Buffer.from(options.cursor, 'base64url').toString());
        } catch { throw new AppError(400, 'CURSOR', 'Cursore non valido.'); }
        assert(Array.isArray(cursor) && cursor.length === 6 && JSON.stringify(cursor.slice(0, 4)) === JSON.stringify(scope)
            && typeof cursor[4] === 'string' && typeof cursor[5] === 'string', 400, 'CURSOR', 'Cursore non valido per questa ricerca.');
        filter += ` AND (${created} < ? OR (${created} = ? AND c.id < ?))`;
        values.push(cursor[4], cursor[4], cursor[5]);
    }
    const rows = store.db.prepare(`SELECT ${summary},c.id,${created} AS created ${filter}
        ORDER BY ${created} DESC,c.id DESC LIMIT ?`).all(...values, limit + 1);
    const hasMore = rows.length > limit, page = rows.slice(0, limit), last = page.at(-1);
    return { items: page.map(metadata), total, hasMore,
        nextCursor: hasMore && last ? Buffer.from(JSON.stringify([...scope, String(last.created), String(last.id)])).toString('base64url') : null };
}

export function messagePage(store: Store, user: User, id: string, cursor: string | null): Conversation {
    if (cursor !== null) assert(/^\d{1,10}$/.test(cursor), 400,'CURSOR','Cursore dei messaggi non valido.');
    const row = store.db.prepare('SELECT '+summary+' '+visible+' AND c.id=?').get(...args(user),id);
    assert(row,404,'NOT_FOUND','Conversazione non disponibile.');
    const chat = metadata(row), total = chat.messageWindow!.total;
    const end = cursor === null ? total : Math.min(Number(cursor), total);
    const start = Math.max(0,end-40);
    const query = store.db.prepare(`SELECT m.value AS message FROM entities c, json_each(c.data,'$.messages') m
        WHERE c.id=? AND m.key>=? AND m.key<? ORDER BY m.key DESC`);
    let bytes = 0;
    for (const item of query.iterate(id,start,end)) {
        const json=String(item.message), size=Buffer.byteLength(json);
        if (bytes && bytes+size>1024*1024) break;
        bytes += size; chat.messages.unshift(JSON.parse(json));
    }
    chat.messageWindow = {total,before:end-chat.messages.length};
    return chat;
}

export function legacyChats(store: Store, user: User): Conversation[] {
    return store.db.prepare('SELECT c.data '+visible+' ORDER BY c.rowid').all(...args(user)).map(row=>JSON.parse(String(row.data)));
}
