import type { AgentTask, ContextReport, Conversation, Project, ProjectJourneyDetail, ProjectJourneyNote, ProjectJourneyPage, ProjectJourneyRun, ProjectJourneyThread, Run, RunEvent, User } from './contracts.ts';
import type { Store } from './store.ts';
import { AppError, assert, hash, id, integer, now, str } from './util.ts';
interface Publication {
    id: string;
    ownerId: string;
    projectId: string;
    conversationId: string;
    title: string;
    handoff: string;
}
interface Note {
    id: string;
    ownerId: string;
    projectId: string;
    conversationId: string;
    authorName: string;
    createdAt: string;
    text: string;
}
interface ThreadRow {
    id: string;
    owner: string;
    title: string;
    created: string;
    updated: string;
    source: string | null;
}
interface RunRow {
    id: string;
    owner: string;
    created: string;
    updated: string;
    mode: Run['mode'];
    status: Run['status'];
    verified: number;
    files: number;
    tasks: string;
}
interface JourneyInput {
    kind: 'project-note';
    id: string;
    name: string;
    content: string;
    sha256: string;
}

interface PageSpec {
    limit: number;
    cursor?: {
        date: string;
        id: string;
    };
    scope: string;
}
const threadFields = `id, owner, json_extract(data,'$.title') AS title, json_extract(data,'$.createdAt') AS created,
    json_extract(data,'$.updatedAt') AS updated, json_extract(data,'$.journeySourceThreadId') AS source`;
const runFields = `id, owner, json_extract(data,'$.createdAt') AS created, json_extract(data,'$.updatedAt') AS updated,
    json_extract(data,'$.mode') AS mode, json_extract(data,'$.status') AS status, json_extract(data,'$.verificationPassed') AS verified,
    json_array_length(data,'$.verification.outputFiles') AS files,
    (SELECT json_group_array(json_object('role',json_extract(t.value,'$.role'),'status',json_extract(t.value,'$.status'))) FROM json_each(entities.data,'$.tasks') t) AS tasks`;
const order = " ORDER BY json_extract(data,'$.createdAt') DESC,id DESC LIMIT ?";
const conversationFilter = " AND json_extract(data,'$.conversationId')=?";
const publicationKey = (threadId: string) => 'jpub_' + threadId;

function pageSpec(params: URLSearchParams, scope: string): PageSpec {
    const keys = [...params.keys()];
    assert(keys.every(key => key === 'limit' || key === 'cursor') && new Set(keys).size === keys.length,
        400, 'INVALID', 'Parametri di paginazione non validi.');
    const limit = integer(params.has('limit') ? Number(params.get('limit')) : undefined, 30, 1, 100);
    const token = params.get('cursor');
    if (token === null)
        return { limit, scope };
    try {
        if (token.length > 1600 || !/^[a-zA-Z0-9_-]+$/.test(token))
            throw new Error();
        const decoded: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
        if (!Array.isArray(decoded) || decoded.length !== 3) throw new Error();
        const [key, date, id] = decoded;
        if (key !== scope || typeof date !== 'string' || date.length > 40 || typeof id !== 'string' || id.length > 240)
            throw new Error();
        return { limit, scope, cursor: { date, id } };
    }
    catch {
        throw new AppError(400, 'CURSOR', 'Cursore non valido per questo percorso.');
    }
}

function sliceRows<T extends {
    id: string;
    created: string;
}>(store: Store, select: string, values: string[], spec: PageSpec): ProjectJourneyPage<T> {
    const where = spec.cursor ? " AND (json_extract(data,'$.createdAt'),id) < (?,?)" : '';
    const rows = store.db.prepare(select + where + order).all(...values, ...(spec.cursor ? [spec.cursor.date, spec.cursor.id] : []), spec.limit + 1) as unknown as T[];
    const items = rows.slice(0, spec.limit), last = items.at(-1);
    const nextCursor = rows.length > spec.limit && last ? Buffer.from(JSON.stringify([spec.scope, last.created, last.id])).toString('base64url') : null;
    return { items, nextCursor };
}

function projectRun(user: User, row: RunRow): ProjectJourneyRun {
    return { id: row.id, personal: row.owner === user.id, createdAt: row.created, updatedAt: row.updated, mode: row.mode, status: row.status,
        verificationPassed: !!row.verified, deliveredFiles: row.verified ? row.files || 0 : 0, tasks: JSON.parse(row.tasks) as Array<Pick<AgentTask, 'role' | 'status'>> };
}

function projectThread(store: Store, project: Project, user: User, thread: ThreadRow): ProjectJourneyThread {
    const publication = store.get<Publication>('journey-publication', publicationKey(thread.id));
    const owner = store.get<User>('user', thread.owner);
    const runFilter = " FROM entities WHERE kind='run' AND project=? AND owner=?" + conversationFilter;
    const bind = [project.id, thread.owner, thread.id];
    const count = store.db.prepare('SELECT count(*) AS n' + runFilter).get(...bind)!;
    const last = store.db.prepare('SELECT ' + runFields + runFilter + order).get(...bind, 1) as unknown as RunRow | undefined;
    const personal = thread.owner === user.id;
    return { id: thread.id, ownerId: thread.owner, ownerName: owner?.name ?? 'Utente', personal,
        title: personal ? thread.title : publication?.title || 'Conversazione del progetto',
        createdAt: thread.created, updatedAt: thread.updated, runCount: Number(count.n),
        ...(publication?.title ? { sharedTitle: publication.title } : {}), ...(publication?.handoff ? { handoff: publication.handoff } : {}),
        ...(thread.source ? { sourceThreadId: thread.source } : {}), ...(last ? { lastRun: projectRun(user, last) } : {}) };
}

function visibleThread(store: Store, projectId: string, threadId: string): ThreadRow {
    const row = store.db.prepare("SELECT " + threadFields + " FROM entities WHERE kind='conversation' AND project=? AND id=?").get(projectId, threadId);
    assert(row, 404, 'NOT_FOUND', 'Conversazione del progetto non trovata.');
    return row as unknown as ThreadRow;
}

function noteView(row: Note): ProjectJourneyNote {
    return { id: row.id, authorId: row.ownerId, authorName: row.authorName, createdAt: row.createdAt, text: row.text };
}
/** A project membership authorizes this bounded projection. Full run details, chat text, credentials and operations stay owner-scoped. */
export function listJourney(store: Store, user: User, projectId: string, params: URLSearchParams): ProjectJourneyPage<ProjectJourneyThread> {
    const project = store.projectFor(user, projectId);
    const page = sliceRows<ThreadRow>(store, 'SELECT ' + threadFields + " FROM entities WHERE kind='conversation' AND project=?", [projectId], pageSpec(params, JSON.stringify([user.id, projectId, 'threads'])));
    return { ...page, items: page.items.map(row => projectThread(store, project, user, row)) };
}

export function journeyDetail(store: Store, user: User, projectId: string, threadId: string, params: URLSearchParams): ProjectJourneyDetail {
    const project = store.projectFor(user, projectId), thread = visibleThread(store, projectId, threadId);
    const page = sliceRows<RunRow>(store, 'SELECT ' + runFields + " FROM entities WHERE kind='run' AND project=? AND owner=?" + conversationFilter, [projectId, thread.owner, threadId], pageSpec(params, JSON.stringify([user.id, projectId, threadId, 'runs'])));
    return { ...page, thread: projectThread(store, project, user, thread), items: page.items.map(row => projectRun(user, row)) };
}

export function journeyNotes(store: Store, user: User, projectId: string, threadId: string, params: URLSearchParams): ProjectJourneyPage<ProjectJourneyNote> {
    store.projectFor(user, projectId);
    visibleThread(store, projectId, threadId);
    const page = sliceRows<{
        id: string;
        created: string;
        data: string;
    }>(store, "SELECT id,json_extract(data,'$.createdAt') AS created,data FROM entities WHERE kind='journey-note' AND project=?" + conversationFilter, [projectId, threadId], pageSpec(params, JSON.stringify([user.id, projectId, threadId, 'notes'])));
    return { ...page, items: page.items.map(row => noteView(JSON.parse(row.data) as Note)) };
}

export function shareJourney(store: Store, user: User, projectId: string, threadId: string, input: Record<string, unknown>): void {
    store.projectFor(user, projectId);
    const thread = visibleThread(store, projectId, threadId);
    assert(user.role !== 'viewer' && thread.owner === user.id, 403, 'FORBIDDEN', 'Solo l’autore può pubblicare il passaggio della conversazione.');
    const title = str(input.title, 'Titolo condiviso', 200, true).trim(), handoff = str(input.handoff, 'Passaggio condiviso', 12000, true).trim();
    const key = publicationKey(threadId), prev = store.get<Publication>('journey-publication', key);
    if (prev?.title === title && prev.handoff === handoff)
        return;
    store.transaction(() => {
        if (prev)
            invalidateJourneySource(store, key);
        if (!title && !handoff)
            store.remove('journey-publication', key);
        else
            store.put<Publication>('journey-publication', { id: key, ownerId: user.id, projectId, conversationId: threadId, title, handoff });
    });
}

export function addJourneyNote(store: Store, user: User, projectId: string, threadId: string, input: Record<string, unknown>): ProjectJourneyNote {
    store.projectFor(user, projectId);
    visibleThread(store, projectId, threadId);
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Il lettore può consultare le note.');
    const text = str(input.text, 'Nota', 8000).trim();
    const clientId = input.clientId === undefined ? undefined : str(input.clientId, 'Identificativo invio', 100);
    const key = clientId ? 'jnote_' + hash(JSON.stringify([user.id, projectId, threadId, clientId])) : id('jnote');
    assert(!store.get('journey-note-retired', key), 410, 'NOTE_WITHDRAWN', 'Questa nota è già stata ritirata.');
    const prev = store.get<Note>('journey-note', key);
    if (prev) {
        assert(prev.text === text, 409, 'NOTE_CHANGED', 'Questo invio identifica già una nota differente.');
        return noteView(prev);
    }
    const note: Note = { id: key, ownerId: user.id, authorName: user.name, projectId, conversationId: threadId, text, createdAt: now() };
    store.put('journey-note', note);
    return noteView(note);
}

export function removeJourneyNote(store: Store, user: User, projectId: string, threadId: string, noteId: string): void {
    const project = store.projectFor(user, projectId);
    visibleThread(store, projectId, threadId);
    const note = store.get<Note>('journey-note', noteId);
    assert(note?.projectId === projectId && note.conversationId === threadId, 404, 'NOT_FOUND', 'Nota non trovata.');
    assert(user.role !== 'viewer' && (user.id === note.ownerId || user.id === project.ownerId || user.role === 'admin'), 403, 'FORBIDDEN', 'Può ritirare questa nota l’autore o il responsabile del progetto.');
    store.transaction(() => {
        invalidateJourneySource(store, noteId);
        store.remove('journey-note', noteId);
        store.put('journey-note-retired', { id: noteId, ownerId: note.ownerId, projectId, conversationId: threadId });
    });
}

export function continueJourney(store: Store, user: User, projectId: string, threadId: string): Conversation {
    store.projectFor(user, projectId);
    visibleThread(store, projectId, threadId);
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Per continuare serve un profilo abilitato alla chat.');
    const existing = store.db.prepare("SELECT id FROM entities WHERE kind='conversation' AND project=? AND owner=? AND json_extract(data,'$.journeySourceThreadId')=? AND json_extract(data,'$.branch') IS NULL ORDER BY id LIMIT 1").get(projectId, user.id, threadId);
    if (existing)
        return store.own<Conversation>(user, 'conversation', String(existing.id));
    const count = store.db.prepare("SELECT count(*) AS n FROM entities WHERE kind='conversation' AND owner=?").get(user.id)!;
    assert(Number(count.n) < 250, 413, 'LIMIT', 'Limite conversazioni raggiunto.');
    const createdAt = now();
    return store.put<Conversation>('conversation', { id: id('conv'), projectId, ownerId: user.id, title: 'Continua il lavoro del team', automaticTitle: true, journeySourceThreadId: threadId, createdAt, updatedAt: createdAt, messages: [] });
}

export function journeyContext(store: Store, user: User, conversation: Conversation): JourneyInput[] {
    const projectId = conversation.projectId, threadId = conversation.journeySourceThreadId;
    if (!threadId)
        return [];
    store.projectFor(user, projectId);
    const source = store.db.prepare("SELECT 1 FROM entities WHERE kind='conversation' AND project=? AND id=?").get(projectId, threadId);
    if (!source)
        return [];
    const publication = store.get<Publication>('journey-publication', publicationKey(threadId));
    const rows = store.db.prepare("SELECT data FROM entities WHERE kind='journey-note' AND project=?" + conversationFilter + order).all(projectId, threadId, 20);
    const sources: JourneyInput[] = [];
    if (publication) {
        const content = [publication.title, publication.handoff].filter(Boolean).join('\n');
        sources.push({ kind: 'project-note', id: publication.id, name: 'Passaggio pubblicato nel progetto', content, sha256: hash(content) });
    }
    // Newest first so a smaller context keeps the latest published correction.
    for (const row of rows) {
        const note = JSON.parse(String(row.data)) as Note;
        sources.push({ kind: 'project-note', id: note.id, name: 'Nota del progetto · ' + note.authorName, content: note.text, sha256: hash(note.text) });
    }
    return sources;
}

export function assertCurrentJourneyInputs(store: Store, user: User, conversation: Conversation, report: ContextReport): void {
    if (!conversation.journeySourceThreadId)
        return;
    const actor = store.require<User>('user', user.id);
    assert(actor.role !== 'viewer', 403, 'FORBIDDEN', 'Questo profilo può leggere il progetto.');
    const current = new Map(journeyContext(store, actor, conversation).map(source => [source.id, source.sha256]));
    for (const source of report.sources) {
        if (source.kind === 'project-note' && source.included) {
            assert(current.get(source.id) === source.sha256, 409, 'JOURNEY_CHANGED', 'Il passaggio del team è cambiato. Riapri il Journey e riprova con le fonti correnti.');
        }
    }
}

export function purgeJourneyThread(store: Store, projectId: string, threadId: string): void {
    const rows = store.db.prepare("SELECT id,kind FROM entities WHERE kind IN ('journey-note','journey-publication','journey-note-retired') AND project=?" + conversationFilter).all(projectId, threadId);
    for (const row of rows) {
        invalidateJourneySource(store, String(row.id));
        store.remove(String(row.kind), String(row.id));
    }
}

function invalidateJourneySource(store: Store, key: string): void {
    const checkpoints = store as Store & { invalidateSourceCheckpoints?(sourceId: string): void };
    checkpoints.invalidateSourceCheckpoints?.(key);
}
/** Cross-user live updates convey only the authorized project's key, never the source event or its sequence number. */
export function journeyStreamEvent(store: Store, user: User, event: RunEvent): RunEvent | undefined {
    if (!event.projectId)
        return event.ownerId === user.id ? event : undefined;
    if (event.ownerId !== user.id && !['run.updated', 'state.changed', 'project.journey.updated'].includes(event.type))
        return;
    const project = store.get<Project>('project', event.projectId);
    if (!project || user.id === 'guest')
        return;
    if (project.ownerId !== user.id && !project.memberIds.includes(user.id)) {
        if (store.get<User>('user', user.id)?.role !== 'admin')
            return;
    }
    if (event.ownerId === user.id)
        return event;
    return { id: 0, ownerId: user.id, projectId: project.id, type: 'project.journey.updated', createdAt: event.createdAt };
}
