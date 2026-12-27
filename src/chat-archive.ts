import type { ChatFileContext, ChatMessage, Conversation, ConversationVisibility, HistoryPage, User } from './contracts.ts';
import type { Store } from './store.ts';
import { notifyProjectMembers } from './project-developers.ts';
import { administratorProjectAccess } from './project-access.ts';
import { presentChatActions } from './run-presentation.ts';
import { MESSAGE_PAGE_SIZE } from './shared/message-limits.ts';
import { AppError, assert, hash } from './util.ts';

// Keep grants separate from the transcript. A finishing run can hold an earlier
// chat object and persist it after its owner has withdrawn access.
const grantPrefix = 'chat_visibility_';
const grant = `FROM entities g WHERE g.id='${grantPrefix}'||c.id AND g.kind='conversation-visibility'
 AND g.owner=c.owner AND g.project=c.project`;
const shared = `EXISTS (SELECT 1 ${grant} AND json_extract(g.data,'$.visibility')='project')`;
const revision = `COALESCE((SELECT json_extract(g.data,'$.revision') ${grant}),0) AS visibilityRevision`;
const author = "(SELECT json_extract(u.data,'$.name') FROM entities u WHERE u.id=c.owner AND u.kind='user') AS ownerLabel";
const visible = `FROM entities c JOIN entities p ON c.project=p.id AND p.kind='project'
 WHERE c.kind='conversation' AND (c.owner=? OR ${shared}) AND
 (p.owner=? OR EXISTS (SELECT 1 FROM json_each(p.data,'$.memberIds') m WHERE m.value=?)
 OR (${administratorProjectAccess} AND c.owner=?)
 OR (json_extract(p.data,'$.serverConversationHome')=1 AND ${shared}
     AND json_extract(p.data,'$.serverId') IN (SELECT value FROM json_each(?))))`;
const args = (store: Store, user: User) => [user.id, user.id, user.id, user.role, user.id, JSON.stringify(store.conversationServerIds(user))];
const access = `${shared} AS shared, ${revision}, ${author},
 (SELECT json_extract(project.data,'$.serverId') FROM entities project WHERE project.id=c.project AND project.kind='project') AS serverId`;
const summary = `json_remove(c.data,'$.messages') AS metadata, json_array_length(c.data,'$.messages') AS total, ${access}`;

function ownerMessage(message: ChatMessage, ownerLabel?: string): ChatMessage {
    const {thinking: _legacyReasoning, ...visible} = message;
    if (visible.runId && visible.actions) visible.actions = presentChatActions(visible.actions);
    if (visible.role === 'user' && !visible.authorLabel) visible.authorLabel = ownerLabel;
    return visible;
}

function projectMessage({id, role, text, createdAt, status, authorLabel}: ChatMessage, ownerLabel?: string): ChatMessage {
    return {id, role, text, createdAt, ...(status && {status}),
        ...(role === 'user' && {authorLabel: authorLabel ?? ownerLabel})};
}

function projectConversation(c: Conversation, user: User, row: Record<string, unknown>): Conversation {
    const visibility = row.shared ? 'project' : 'private';
    const ownerLabel = typeof row.ownerLabel === 'string' ? row.ownerLabel : undefined;
    const server = typeof row.serverId === 'string' ? {serverId:row.serverId} : {};
    if (c.ownerId === user.id) return { ...c, ...server, ownerLabel, messages:c.messages.map(message => ownerMessage(message, ownerLabel)), visibility, visibilityRevision: Number(row.visibilityRevision) };
    const {id, ownerId, projectId, title, createdAt, updatedAt, historyRevision, messageWindow} = c;
    return {id, ownerId, projectId, ...server, title, createdAt, updatedAt, historyRevision, messageWindow,
        ownerLabel, visibility, messages:c.messages.map(message => projectMessage(message, ownerLabel))};
}

function metadata(row: Record<string, unknown>, user: User): Conversation {
    const total = Number(row.total);
    return projectConversation({...JSON.parse(String(row.metadata)), messages: [], messageWindow: {total, before: total}}, user, row);
}

// Project membership and server access are checked by the route. Project and
// owner come from the same indexed row as the folder, even during a rebind.
export function personalFileScope(store: Store, user: User, id: string): ChatFileContext['conversations'][number] | undefined {
    const row = store.db.prepare(`SELECT project,
        json_extract(data,'$.serverId','$.serverScope','$.editorChatFolder') AS scope
        FROM entities WHERE kind='conversation' AND id=? AND owner=?`).get(id,user.id);
    if (!row || typeof row.project !== 'string') return;
    const [serverId,serverScope,editorChatFolder] = JSON.parse(String(row.scope));
    return {id,ownerId:user.id,projectId:row.project,
        serverId:serverId ?? undefined,serverScope:serverScope ?? undefined,editorChatFolder:editorChatFolder ?? undefined};
}

export function readableConversationProject(store: Store, user: User, id: string): string {
    const row = store.db.prepare(`SELECT c.project ${visible} AND c.id=?`).get(...args(store,user), id);
    assert(row,404,'NOT_FOUND','Conversazione non disponibile.');
    return String(row.project);
}

/** Recheck current visibility without reading conversation text or titles. */
export function readablePersonalChatIds(store: Store, user: User, ids: Set<string>): Set<string> {
    if (!ids.size) return new Set();
    const rows = store.db.prepare(`SELECT c.id ${visible} AND c.owner=?
        AND c.id IN (SELECT value FROM json_each(?))`).all(...args(store,user),user.id,JSON.stringify([...ids]));
    return new Set(rows.map(row=>String(row.id)));
}

export function readableConversation(store: Store, user: User, id: string): Conversation {
    const row = store.db.prepare(`SELECT c.data,${access} ${visible} AND c.id=?`).get(...args(store,user), id);
    assert(row,404,'NOT_FOUND','Conversazione non disponibile.');
    return projectConversation(JSON.parse(String(row.data)),user,row);
}

// Re-sharing and then making a chat private again cannot resurrect a host grant.
export function privateRevision(store:Store,conversationId:string):number|undefined {
    const entry=store.get<{visibility:ConversationVisibility;revision:number}>('conversation-visibility',grantPrefix+conversationId);
    return !entry ? 0 : entry.visibility==='private' ? entry.revision : undefined;
}

export function isPrivateConversation(store: Store, conversationId: string): boolean {
    return store.get<{ visibility: ConversationVisibility }>('conversation-visibility', grantPrefix + conversationId)?.visibility !== 'project';
}

export function setConversationVisibility(store: Store, user: User, id: string, value: unknown, expected: unknown): ConversationVisibility {
    assert(value === 'private' || value === 'project',400,'VISIBILITY','Scegli una visibilità valida.');
    assert(Number.isSafeInteger(expected) && Number(expected) >= 0,400,'VISIBILITY','Revisione della visibilità richiesta.');
    const chat = store.own<Conversation>(user,'conversation',id);
    assert(user.role !== 'viewer',403,'FORBIDDEN','Il lettore può consultare la conversazione.');
    const project = store.projectFor(user,chat.projectId), key = grantPrefix + id;
    if (project.serverConversationHome && value === 'project') assert(project.serverId && store.conversationServerIds(user).includes(project.serverId),
        403,'SERVER_READ','La condivisione richiede accesso al server.');
    const previous = store.get<{revision:number;visibility:ConversationVisibility}>('conversation-visibility',key);
    const previousRevision = previous?.revision ?? 0;
    assert(expected === previousRevision,409,'VISIBILITY_CHANGED','La visibilità è cambiata in un’altra finestra. Riapri la conversazione.');
    if (value === (previous?.visibility ?? 'private')) return value;
    store.put('conversation-visibility',{id:key,ownerId:user.id,projectId:project.id,conversationId:id,visibility:value,revision:previousRevision+1});
    const readers = project.serverConversationHome && project.serverId
        ? store.all<User>('user').filter(reader => store.conversationServerIds(reader).includes(project.serverId!)).map(reader => reader.id) : [];
    notifyProjectMembers(store,user,project,readers);
    return value;
}

/** Authorized index. SQL removes the transcript before passing rows to the application. */
export function archiveIndex(store: Store, user: User, limit=24, selected='') {
    assert(Number.isSafeInteger(limit) && limit>0 && limit<=250,400,'CHAT_LIMIT','Dimensione della pagina non valida.');
    // Only authorized IDs leave SQLite for off-page rows.
    const ids = store.db.prepare(`SELECT c.id,c.project,${shared} AS shared ${visible} ORDER BY c.updated DESC,c.id`).all(...args(store,user));
    const totals: Record<string,number> = Object.create(null);
    for(const row of ids) totals[String(row.project)]=(totals[String(row.project)] ?? 0)+1;
    const conversations = store.db.prepare(`WITH ranked AS (SELECT c.id,
        row_number() OVER (PARTITION BY c.project ORDER BY c.updated DESC,c.id) AS n ${visible})
        SELECT ${summary} FROM ranked JOIN entities c ON c.id=ranked.id
        WHERE ranked.n<=? OR c.id=? ORDER BY c.updated DESC,c.id`).all(...args(store,user),limit,selected).map(row => metadata(row,user));
    return {conversations,chatArchive:{ids:ids.map(row=>String(row.id)),totals,
        sharedIds:ids.filter(row=>row.shared).map(row=>String(row.id))}};
}

/** Bounded metadata pages, ordered by immutable creation time. Unlike activity
 * time, this key cannot move an unread thread ahead of an existing cursor when
 * a colleague or another client appends messages. ACL is checked on every page.
 * Search matches content in SQLite; transcripts never leave the DB for indexing. */
export function conversationPage(store: Store, user: User, options: {
    projectId?: string; projectIds?: string[]; archiveKey?: string; q?: string; scope?: string; cursor?: string; limit?: number;
} = {}): HistoryPage<Conversation> {
    const limit = options.limit ?? 24, query = (options.q ?? '').trim();
    assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 100, 400, 'CHAT_LIMIT', 'Dimensione della pagina non valida.');
    assert(query.length <= 500, 400, 'CHAT_SEARCH', 'Ricerca troppo lunga.');
    assert(options.scope === undefined || options.scope === 'mine' || options.scope === 'team', 400, 'CHAT_SCOPE', 'Vista conversazioni non valida.');
    if (options.projectId) store.projectFor(user, options.projectId);
    let filter = visible;
    const values: Array<string | number> = args(store,user);
    if (options.projectId) { filter += ' AND c.project=?'; values.push(options.projectId); }
    if (options.projectIds) {
        filter += ' AND c.project IN (SELECT value FROM json_each(?))';
        values.push(JSON.stringify(options.projectIds));
    }
    if (options.scope === 'mine') { filter += ' AND c.owner=?'; values.push(user.id); }
    if (options.scope === 'team') filter += ' AND ' + shared;
    if (query) {
        filter += ` AND (instr(lower(json_extract(c.data,'$.title')),lower(?))>0 OR EXISTS
            (SELECT 1 FROM json_each(c.data,'$.messages') msg WHERE instr(lower(json_extract(msg.value,'$.text')),lower(?))>0))`;
        values.push(query, query);
    }
    const total = Number(store.db.prepare('SELECT count(*) AS n ' + filter).get(...values)!.n);
    const created = "COALESCE(json_extract(c.data,'$.createdAt'),'')";
    const scope = [1, user.id, options.archiveKey ?? options.projectId ?? '', hash(options.scope ? options.scope + '\0' + query : query)];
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
    return { items: page.map(row => metadata(row,user)), total, hasMore,
        nextCursor: hasMore && last ? Buffer.from(JSON.stringify([...scope, String(last.created), String(last.id)])).toString('base64url') : null };
}

export function messagePage(store: Store, user: User, id: string, cursor: string | null, limit = MESSAGE_PAGE_SIZE): Conversation {
    if (cursor !== null) assert(/^\d{1,10}$/.test(cursor), 400,'CURSOR','Cursore dei messaggi non valido.');
    assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= MESSAGE_PAGE_SIZE, 400,'CHAT_LIMIT','Dimensione della pagina non valida.');
    const row = store.db.prepare('SELECT '+summary+' '+visible+' AND c.id=?').get(...args(store,user),id);
    assert(row,404,'NOT_FOUND','Conversazione non disponibile.');
    const chat = metadata(row, user), total = chat.messageWindow!.total;
    const end = cursor === null ? total : Math.min(Number(cursor), total);
    // A previous response may have stopped at the byte ceiling partway through a page.
    const start = Math.max(0,end-limit);
    const query = store.db.prepare(`SELECT m.value AS message FROM entities c, json_each(c.data,'$.messages') m
        WHERE c.id=? AND m.key>=? AND m.key<? ORDER BY m.key DESC`);
    let bytes = 0;
    for (const item of query.iterate(id,start,end)) {
        const json=String(item.message), size=Buffer.byteLength(json);
        if (bytes && bytes+size>1024*1024) break;
        bytes += size;
        const message = JSON.parse(json) as ChatMessage;
        chat.messages.unshift(chat.ownerId === user.id ? ownerMessage(message, chat.ownerLabel) : projectMessage(message, chat.ownerLabel));
    }
    chat.messageWindow = {total,before:end-chat.messages.length};
    return chat;
}

export function legacyChats(store: Store, user: User): Conversation[] {
    return store.db.prepare(`SELECT c.data,${access} ${visible} ORDER BY c.rowid`).all(...args(store,user))
        .map(row => projectConversation(JSON.parse(String(row.data)),user,row));
}
