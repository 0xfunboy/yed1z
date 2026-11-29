import type { Conversation, User } from './contracts.ts';
import type { Store } from './store.ts';
import { assert } from './util.ts';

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
