import {lstatSync as mediaStat} from 'node:fs';
import { closeSync,mkdirSync,openSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AttachmentOrigin } from './attachment-scope.ts';
import type { Artifact,Conversation,ContextReport,KnowledgePassage,KnowledgeSearchResult,KnowledgeSource,Memory,Project,Run,User } from './contracts.ts';
import { relativePath } from './execution/workspace.ts';
import { querySlots,readSemanticSlots,selectMemoryPassages,type ReaderPassage,type SemanticSignal,type VectorPassage } from './knowledge-reader.ts';
import { decodeOutput,MAX_DELIVERY_BYTES,MAX_DELIVERY_FILES,outputMime,type OutputFile } from './output-file.ts';
import { Store } from './store.ts';
import { canRunAccess } from './run-access.ts';
import { assert,hash,id,now,str } from './util.ts';
import { MAX_TEXT_ATTACHMENT_BYTES } from './shared/attachment-formats.ts';
export type Retrieved = Omit<KnowledgePassage, 'citation' | 'signals'> & Partial<Pick<KnowledgePassage, 'citation' | 'signals'>>;
export interface EmbeddingFunction {
    (texts: string[], signal: AbortSignal, queryProjectId?: string): Promise<number[][]>;
}
const CHUNK_OVERLAP = 180;
const CHUNK_SIZE = 1800;
const CHUNK_STEP = CHUNK_SIZE - CHUNK_OVERLAP;
export function chunks(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] { const out: string[] = []; for (let start = 0; start < text.length; start += size - overlap)
    out.push(text.slice(start, start + size)); return out; }
const MAX_SCANNED_PASSAGES = 8192;
interface SearchOptions {
    embed?: EmbeddingFunction;
    modelKey?: string;
    signal?: AbortSignal;
    limit?: number;
    maxChars?: number;
    /** Uploads explicitly referenced by prior messages of this chat or branch. */
    historyUploads?: ReadonlySet<string>;
    /** Coordinator-only context selection, after access checks and before ranking. */
    includeSource?: (source: KnowledgeSource) => boolean;
}
interface IndexedDocument extends KnowledgeSource { ownerId: string; relatedSources: ReadonlySet<string>; }
interface ChunkRow { id: string; document: string; content: string; }
function* batches<T>(values: T[], count: number): Iterable<T[]> {
    for (let start = 0; start < values.length; start += count) yield values.slice(start, start + count);
}

export class Knowledge {
    store: Store;
    blobDir: string;
    private readonly activeReindex = new Set<string>();
    constructor(store: Store) {
        this.store = store;
        this.blobDir = path.join(store.directory, 'artifacts');
        mkdirSync(this.blobDir, { recursive: true, mode: 0o700 });
        this.store.db.exec(`CREATE TABLE IF NOT EXISTS knowledge_vectors (
            chunk TEXT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
            encoder TEXT NOT NULL,
            vector TEXT NOT NULL,
            PRIMARY KEY (chunk,encoder)
        )`);
        this.collectDeletedProjectBlobs();
    }
    /** A crash between SQL commit and unlink is retried at coordinator startup. */
    collectDeletedProjectBlobs(): void {
        const queue = this.store.db.prepare('SELECT digest FROM deleted_project_blobs').all();
        const referenced = this.store.db.prepare("SELECT 1 FROM entities WHERE kind='artifact' AND json_extract(data,'$.sha256')=? LIMIT 1");
        const done = this.store.db.prepare('DELETE FROM deleted_project_blobs WHERE digest=?');
        for (const { digest } of queue) {
            if (typeof digest==='string' && /^job:media_(?:[a-f0-9]{32}|[a-f0-9]{64})$/.test(digest)) {
                const key=digest.slice(4);
                const root=path.join(this.store.directory,'media');
                if(!this.store.get('media-job',key))try {
                    const info=mediaStat(root,{throwIfNoEntry:false});
                    if(info&&!info.isDirectory())continue;
                    if(info)rmSync(path.join(root,key),{recursive:true,force:true});
                }catch{continue;}
            }
            if (typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest) && !referenced.get(digest)) {
                try { rmSync(path.join(this.blobDir, digest), { force: true }); }
                catch { continue; } // Retain the job for the next cleanup.
            }
            done.run(digest!);
        }
    }
    visibleMemories(user: User, projects: ReadonlySet<string>): Memory[] {
        for (const projectId of projects) this.store.projectFor(user, projectId);
        const entries = this.store.all<Memory>('memory').filter(m => projects.has(m.projectId) && (m.ownerId === user.id || (m.scope === 'project' && m.status === 'approved')));
        const publicSources = new Set(entries.filter(m => m.scope === 'project' && m.status === 'approved').map(m => m.id));
        return entries.map(memory => memory.ownerId === user.id ? memory : { ...memory, sourceIds: (memory.sourceIds ?? []).filter(source => publicSources.has(source)) });
    }
    visibleMemory(user: User, projectId: string): Memory[] {
        return this.visibleMemories(user, new Set([projectId]));
    }
    /** Retrieval precedes queueing. Recheck authorization and exact revisions at
     * dispatch so a withdrawal during the wait cannot leave a usable stale copy. */
    assertCurrentContext(user: User, projectId: string, report: ContextReport): void {
        this.store.projectFor(user, projectId);
        for (const source of report.sources) {
            if (!source.included || !['memory', 'attachment'].includes(source.kind)) continue;
            const current = source.kind === 'memory'
                ? this.store.get<Memory>('memory', source.id)
                : this.store.get<Artifact>('artifact', source.id);
            const allowed = !!current && current.projectId === projectId && (source.kind === 'memory'
                ? (current as Memory).status === 'approved' && (current.ownerId === user.id || (current as Memory).scope === 'project')
                : current.ownerId === user.id);
            assert(allowed, 409, 'CONTEXT_SOURCE_CHANGED', 'Una fonte del contesto è stata ritirata o non è più accessibile. Riprendi con le fonti correnti.');
            const digest = source.kind === 'memory' ? hash((current as Memory).content) : (current as Artifact).sha256;
            const expected = source.citation?.sourceHash ?? source.sha256;
            assert(expected === digest && (source.kind !== 'memory' || source.revision === (current as Memory).revision),
                409, 'CONTEXT_SOURCE_CHANGED', 'Una fonte del contesto è cambiata dopo la ricerca. Riprendi con la revisione corrente.');
            if (source.citation && source.kind === 'memory') {
                const content = (current as Memory).content, citation = source.citation;
                assert(citation.end <= content.length && hash(content.slice(citation.start, citation.end)) === citation.excerptHash,
                    409, 'CONTEXT_SOURCE_CHANGED', 'L’estratto non corrisponde più alla fonte del contesto.');
            }
        }
    }
    artifacts(user: User, projectId: string): Artifact[] { this.store.projectFor(user, projectId); return this.store.all<Artifact>('artifact').filter(a => a.projectId === projectId && a.ownerId === user.id); }
    artifactBytes(user: User, key: string): { artifact: Artifact; bytes: Buffer } {
        const artifact = this.store.require<Artifact>('artifact', key);
        if (artifact.ownerId !== user.id) {
            assert(artifact.runId && artifact.kind !== 'attachment', 404, 'NOT_FOUND', 'Fonte non disponibile.');
            const run = this.store.get<Run>('run', artifact.runId);
            assert(run && run.ownerId === artifact.ownerId && run.projectId === artifact.projectId && canRunAccess(this.store, user, run, 'view'), 404, 'NOT_FOUND', 'Fonte non disponibile.');
        }
        this.store.projectFor(user, artifact.projectId);
        assert(/^[a-f0-9]{64}$/.test(artifact.sha256), 500, 'INTEGRITY', 'Hash allegato non valido.');
        const bytes = readFileSync(path.join(this.blobDir, artifact.sha256));
        assert(bytes.length === artifact.bytes && hash(bytes) === artifact.sha256, 500, 'INTEGRITY', 'Integrità allegato non valida.');
        return { artifact, bytes };
    }
    artifact(user: User, key: string): { artifact: Artifact; content: string } {
        const { artifact, bytes } = this.artifactBytes(user, key);
        if (artifact.textAvailability === 'extracted') {
            const rows = this.store.db.prepare('SELECT content FROM chunks WHERE document=? ORDER BY length(id),id').all(key);
            assert(rows.length, 500, 'INTEGRITY', 'Testo dell’allegato non disponibile.');
            return { artifact, content: rows.map((row, index) => String(row.content).slice(index ? CHUNK_OVERLAP : 0)).join('') };
        }
        assert(!artifact.encoding, 415, 'BINARY', 'Documento binario disponibile come download.');
        return { artifact, content: bytes.toString('utf8') };
    }
    private ownSource<T extends Memory | Artifact>(user: User, kind: 'memory' | 'artifact', id: string): T {
        assert(this.store.db.prepare('SELECT 1 FROM entities WHERE id=? AND kind=? AND owner=?').get(id, kind, user.id), 404, 'NOT_FOUND', 'Fonte non disponibile.');
        return this.store.own<T>(user, kind, id);
    }
    addArtifact(user: User, projectId: string, name: string, content: string, kind: Artifact['kind'] = 'attachment', runId?: string, origin: AttachmentOrigin = { attachmentScope: 'project' }): Artifact {
        this.store.projectFor(user, projectId);
        str(name, 'Nome', 200);
        str(content, 'Contenuto', MAX_TEXT_ATTACHMENT_BYTES, true);
        assert(!/[\x00-\x08\x0e-\x1f]/.test(content), 400, 'BINARY', 'Sono supportati allegati testuali UTF-8.');
        const bytes = Buffer.from(content);
        assert(bytes.length <= MAX_TEXT_ATTACHMENT_BYTES, 413, 'SIZE', 'Allegato oltre 1 MiB.');
        return this.persistFiles(created => this.saveArtifact(user, projectId, name.replace(/[\\/\r\n]/g, '_'), bytes, kind, runId, created,
            kind === 'attachment' ? { mime: 'text/plain; charset=utf-8', ...origin } : undefined));
    }
    addBinaryArtifact(user: User, projectId: string, name: string, upload: { bytes: Buffer; mime: string; text?: string }, origin: AttachmentOrigin = { attachmentScope: 'project' }): Artifact {
        this.store.projectFor(user, projectId);
        const textAvailability = upload.text === undefined ? undefined : upload.text ? 'extracted' : 'unavailable';
        return this.persistFiles(created => this.saveArtifact(user, projectId, name.replace(/[\\/\r\n]/g, '_'),
            upload.bytes, 'attachment', undefined, created, { encoding: 'base64', mime: upload.mime, textAvailability, ...origin }, upload.text));
    }
    addOutputFiles(user: User, projectId: string, runId: string, files: OutputFile[]) {
        this.store.projectFor(user, projectId);
        assert(files.length <= MAX_DELIVERY_FILES && new Set(files.map(f => f.path)).size === files.length, 413, 'DELIVERY_LIMIT', 'Elenco file duplicato o oltre il limite di 256 file.');
        const previous = this.artifacts(user, projectId).filter(a => a.kind === 'deliverable' && a.runId === runId && a.path);
        let total = 0;
        return this.persistFiles(created => files.map(file => {
            relativePath(file.path);
            assert(file.path === path.posix.normalize(file.path) && !/[\x00-\x1f\x7f]/u.test(file.path) && file.path !== '.', 400, 'DELIVERY_PATH', 'Percorso documento non valido.');
            const bytes = decodeOutput(file.content, file.encoding);
            total += bytes.length;
            assert(total <= MAX_DELIVERY_BYTES, 413, 'DELIVERY_LIMIT', 'Consegna oltre il limite di 16 MiB.');
            assert(hash(bytes) === file.sha256, 409, 'DELIVERY_INTEGRITY', 'Contenuto della consegna cambiato.');
            const existing = previous.find(a => a.path === file.path && a.sha256 === file.sha256);
            if (existing) this.artifactBytes(user, existing.id);
            const name = path.basename(file.path);
            const artifact = existing ?? this.saveArtifact(user, projectId, name, bytes, 'deliverable', runId, created,
                { path: file.path, encoding: file.encoding, mime: outputMime(name, !!file.encoding) });
            return { path: file.path, artifactId: artifact.id, sha256: artifact.sha256 };
        }));
    }
    private persistFiles<T>(save: (created: Set<string>) => T): T {
        const created = new Set<string>();
        try { return this.store.transaction(() => save(created)); }
        catch (error) {
            const referenced = this.store.db.prepare("SELECT 1 FROM entities WHERE kind='artifact' AND json_extract(data,'$.sha256')=? LIMIT 1");
            for (const digest of created) if (!referenced.get(digest)) rmSync(path.join(this.blobDir, digest), {force:true});
            throw error;
        }
    }
    addDiffSelection(user: User, projectId: string, name: string, content: string, origin: NonNullable<Artifact['diffSelection']>): Artifact {
        this.store.projectFor(user, projectId);
        const digest=hash(content);
        const existing=this.artifacts(user,projectId).find(artifact=>artifact.sha256===digest && artifact.diffSelection?.conversationId===origin.conversationId);
        if (existing) return existing;
        const safeName=name.replace(/[\\/\r\n]/gu,'_');
        return this.persistFiles(created => this.saveArtifact(user, projectId, safeName, Buffer.from(content), 'attachment', undefined, created,
            {mime:'text/plain; charset=utf-8', diffSelection:origin, attachmentScope:'chat', conversationId:origin.conversationId}));
    }
    private saveArtifact(user: User, projectId: string, name: string, bytes: Buffer, kind: Artifact['kind'], runId: string | undefined, created: Set<string>,
        metadata?: AttachmentOrigin & Pick<Artifact, 'mime' | 'encoding' | 'path' | 'textAvailability' | 'diffSelection'>, extractedText?: string): Artifact {
        // Recheck the destination after binary conversion and before saving any bytes.
        if (metadata?.attachmentScope === 'chat' && metadata.conversationId !== 'new') {
            assert(metadata.conversationId, 400, 'ATTACHMENT_SCOPE', 'Seleziona una conversazione.');
            const chat = this.store.own<Conversation>(user, 'conversation', metadata.conversationId);
            assert(chat.projectId === projectId, 404, 'NOT_FOUND', 'Conversazione non disponibile.');
        }
        const owned = this.store.all<Artifact>('artifact').filter(a => a.ownerId === user.id);
        const extractedBytes = extractedText ? Buffer.byteLength(extractedText) : 0;
        const storedBytes = owned.reduce((n, a) => n + a.bytes + (a.extractedBytes ?? 0), 0);
        assert(owned.length < 1000 && storedBytes + bytes.length + extractedBytes <= 64 * 1024 * 1024, 413, 'STORAGE', 'Limite allegati utente raggiunto (64 MiB).');
        const artifact: Artifact = { id: id('art'), projectId, ownerId: user.id, name, bytes: bytes.length, sha256: hash(bytes),
            mime: 'text/plain; charset=utf-8', createdAt: now(), kind, ...metadata, ...(runId ? { runId } : {}), ...(extractedBytes && {extractedBytes}) };
        const destination = path.join(this.blobDir, artifact.sha256);
        let fd: number | undefined;
        try { fd = openSync(destination, 'wx', 0o600); }
        catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
            assert(hash(readFileSync(destination)) === artifact.sha256, 500, 'INTEGRITY', 'Integrità allegato archiviato non valida.');
        }
        if (fd !== undefined) {
            created.add(artifact.sha256);
            try { writeFileSync(fd, bytes); } finally { closeSync(fd); }
        }
        this.store.put('artifact', artifact);
        const text = artifact.encoding ? extractedText : bytes.toString('utf8');
        if (text !== undefined && !artifact.diffSelection) this.index(artifact.id, text);
        return artifact;
    }
    removeArtifact(user: User, key: string): void { const a = this.ownSource<Artifact>(user, 'artifact', key); this.store.transaction(() => { this.store.remove('artifact', key); this.unindex(key); this.store.invalidateSourceCheckpoints(key); }); if (!this.store.all<Artifact>('artifact').some(other => other.sha256 === a.sha256))
        rmSync(path.join(this.blobDir, a.sha256), { force: true }); }
    addMemory(user: User, projectId: string, input: Pick<Memory, 'title' | 'content' | 'kind'> & Partial<Pick<Memory, 'scope' | 'sourceIds'>>): Memory {
        this.store.projectFor(user, projectId);
        str(input.title, 'Titolo', 200);
        str(input.content, 'Memoria', 100000);
        assert(['method', 'decision', 'brief', 'document'].includes(input.kind), 400, 'INVALID', 'Tipo memoria non valido.');
        assert(input.scope === undefined || input.scope === 'private' || input.scope === 'project', 400, 'INVALID', 'Scope non valido.');
        const sourceIds = [...new Set(input.sourceIds ?? [])];
        assert(sourceIds.length <= 32, 400, 'SOURCE', 'La memoria può indicare fino a 32 fonti.');
        const ownedSource = this.store.db.prepare("SELECT 1 FROM entities WHERE id=? AND owner=? AND project=? AND kind IN ('artifact','memory','run','conversation')");
        for (const source of sourceIds) assert(ownedSource.get(source, user.id, projectId), 400, 'SOURCE', 'Fonte memoria non accessibile.');
        const count = this.store.all<Memory>('memory').filter(m => m.ownerId === user.id).length;
        assert(count < 2000, 413, 'STORAGE', 'Limite memorie raggiunto.');
        const m: Memory = { id: id('mem'), projectId, ownerId: user.id, title: input.title, content: input.content, kind: input.kind, scope: 'private', status: 'candidate', revision: 1, sourceIds, createdAt: now(), updatedAt: now() };
        if (input.scope === 'project') {
            const p = this.store.projectFor(user, projectId);
            assert(p.ownerId === user.id || ['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Pubblicazione di memoria condivisa riservata al responsabile.');
            m.scope = 'project';
        }
        this.store.transaction(() => { this.store.put('memory', m); this.store.db.prepare('INSERT INTO memory_versions VALUES (?,?,?)').run(m.id, m.revision, JSON.stringify(m)); });
        return m;
    }
    updateMemory(user: User, key: string, input: Partial<Pick<Memory, 'title' | 'content' | 'scope' | 'status'>>): Memory {
        const m = this.ownSource<Memory>(user, 'memory', key);
        const p = this.store.projectFor(user, m.projectId);
        const previousContent = m.content;
        if (input.title !== undefined)
            m.title = str(input.title, 'Titolo', 200);
        if (input.content !== undefined)
            m.content = str(input.content, 'Memoria', 100000);
        if (input.scope !== undefined) {
            assert(['private', 'project'].includes(input.scope), 400, 'INVALID', 'Scope non valido.');
            if (input.scope === 'project')
                assert(p.ownerId === user.id || ['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Pubblicazione condivisa riservata al responsabile.');
            m.scope = input.scope;
        }
        if (input.status !== undefined) {
            assert(['candidate', 'approved', 'retired'].includes(input.status), 400, 'INVALID', 'Stato non valido.');
            m.status = input.status;
        }
        if (m.scope === 'project' && m.status === 'approved' && previousContent !== m.content && input.status === undefined) m.status = 'candidate';
        if (m.scope === 'project' && m.status === 'approved') assert(p.ownerId === user.id || ['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Pubblicazione di memoria condivisa riservata al responsabile.');
        m.revision++;
        m.updatedAt = now();
        if (m.status !== 'approved' || previousContent !== m.content) m.indexed = false;
        this.store.transaction(() => {
            this.store.put('memory', m);
            this.store.invalidateSourceCheckpoints(m.id);
            this.store.db.prepare('INSERT INTO memory_versions VALUES (?,?,?)').run(m.id, m.revision, JSON.stringify(m));
            if (m.status === 'approved') this.index(m.id, m.content);
            else this.unindex(m.id);
        });
        return m;
    }
    forget(user: User, key: string): void { this.ownSource<Memory>(user, 'memory', key); this.store.transaction(() => { this.store.remove('memory', key); this.store.db.prepare('DELETE FROM memory_versions WHERE id=?').run(key); this.unindex(key); this.store.invalidateSourceCheckpoints(key); }); }
    index(document: string, text: string): void {
        const previous = new Map(this.store.db.prepare('SELECT id,content FROM chunks WHERE document=?').all(document).map(row => [String(row.id), String(row.content)]));
        const erase = (id: string) => {
            this.store.db.prepare('DELETE FROM chunks WHERE id=?').run(id);
            this.store.db.prepare('DELETE FROM chunks_fts WHERE id=?').run(id);
        };
        const insert = this.store.db.prepare('INSERT INTO chunks VALUES (?,?,?,NULL,NULL)');
        const insertFts = this.store.db.prepare('INSERT INTO chunks_fts VALUES (?,?,?)');
        for (const [position, content] of chunks(text).entries()) {
            const id = `${document}:${position}`;
            if (previous.get(id) !== content) {
                if (previous.has(id)) erase(id);
                insert.run(id, document, content);
                insertFts.run(id, document, content);
            }
            previous.delete(id);
        }
        for (const id of previous.keys()) erase(id);
    }
    unindex(document: string): void { this.store.db.prepare('DELETE FROM chunks WHERE document=?').run(document); this.store.db.prepare('DELETE FROM chunks_fts WHERE document=?').run(document); }
    private documents(user: User, projectId: string, historyUploads?: ReadonlySet<string>): Map<string, IndexedDocument> {
        const documents = new Map<string, IndexedDocument>();
        for (const memory of this.visibleMemory(user, projectId)) if (memory.status === 'approved') documents.set(memory.id, {
            id: memory.id, title: memory.title, kind: 'memory', scope: memory.scope, revision: memory.revision,
            sourceHash: hash(memory.content), ownerId: memory.ownerId, relatedSources: new Set(memory.sourceIds),
        });
        for (const artifact of this.artifacts(user, projectId)) {
            if (artifact.encoding && artifact.textAvailability !== 'extracted') continue;
            if (artifact.kind === 'attachment' && artifact.attachmentScope !== 'project' && !historyUploads?.has(artifact.id)) continue;
            documents.set(artifact.id, {
                id: artifact.id, title: artifact.name, kind: 'attachment', scope: 'private', sourceHash: artifact.sha256,
                ownerId: artifact.ownerId, relatedSources: new Set(),
            });
        }
        return documents;
    }
    source(user: User, projectId: string, id: string, expected: { revision?: number; sourceHash?: string; historical?: boolean } = {}): { source: KnowledgeSource; content: string; historical?: boolean; currentRevision?: number } {
        // Current ACL/publication is always the gate, even when old bytes are requested.
        const document = this.documents(user, projectId, new Set([id])).get(id);
        assert(document, 404, 'NOT_FOUND', 'Fonte non più disponibile nel progetto: ritirata, cancellata o non accessibile.');
        if (expected.revision !== undefined) assert(Number.isSafeInteger(expected.revision) && expected.revision >= 1, 400, 'REVISION', 'Revisione non valida.');
        if (expected.historical && document.kind === 'memory' && expected.revision !== undefined && expected.revision !== document.revision) {
            const row = this.store.db.prepare('SELECT data FROM memory_versions WHERE id=? AND revision=?').get(id, expected.revision);
            assert(row, 404, 'NOT_FOUND', 'Revisione della fonte non più disponibile.');
            const memory = JSON.parse(String(row.data)) as Memory;
            assert(memory.projectId === projectId && memory.ownerId === document.ownerId && memory.status === 'approved' && (memory.ownerId === user.id || memory.scope === 'project'), 404, 'NOT_FOUND', 'Revisione non pubblicata o non accessibile.');
            const sourceHash = hash(memory.content);
            assert(!expected.sourceHash || expected.sourceHash === sourceHash, 409, 'SOURCE_CHANGED', 'Il digest non corrisponde alla revisione richiesta.');
            return { source: { id, title: memory.title, kind: 'memory', scope: memory.scope, revision: memory.revision, sourceHash }, content: memory.content, historical: true, currentRevision: document.revision };
        }
        assert(expected.revision === undefined || expected.revision === document.revision, 409, 'SOURCE_CHANGED', 'La fonte è stata aggiornata dopo la ricerca. Apri esplicitamente la revisione storica.');
        assert(!expected.sourceHash || expected.sourceHash === document.sourceHash, 409, 'SOURCE_CHANGED', 'La fonte è stata aggiornata dopo la ricerca.');
        const { ownerId, relatedSources, ...source } = document;
        const content = document.kind === 'memory' ? this.store.require<Memory>('memory', id).content : this.artifact(user, id).content;
        return { source, content };
    }
    private chunkRows(documentIds: string[], maximum = Number.MAX_SAFE_INTEGER): ChunkRow[] {
        const rows: ChunkRow[] = [];
        for (const batch of batches(documentIds.sort(), 400)) {
            const scoped = this.store.db.prepare('SELECT id,document,content FROM chunks WHERE document IN (' + batch.map(() => '?').join(',') + ') ORDER BY document,id LIMIT ?');
            for (const row of scoped.iterate(...batch, maximum - rows.length)) {
                rows.push({ id: String(row.id), document: String(row.document), content: String(row.content) });
            }
            if (rows.length >= maximum) break;
        }
        return rows;
    }
    private *vectorRows(ids: string[], modelKey: string): Generator<VectorPassage> {
        for (const batch of batches(ids, 400)) {
            const rows = this.store.db.prepare('SELECT c.id,coalesce(v.vector,CASE WHEN c.model=? THEN c.vector END) AS vector FROM chunks c LEFT JOIN knowledge_vectors v ON c.id=v.chunk AND v.encoder=? WHERE c.id IN (' + batch.map(() => '?').join(',') + ') ORDER BY c.id');
            for (const row of rows.iterate(modelKey, modelKey, ...batch)) if (typeof row.vector === 'string') {
                const vector = storedVector(row.vector);
                if (vector) yield { id: String(row.id), vector };
            }
        }
    }
    async search(user: User, projectId: string, query: string, options: SearchOptions = {}): Promise<KnowledgeSearchResult> {
        options.signal?.throwIfAborted();
        const selectedDocuments = () => new Map([...this.documents(user, projectId, options.historyUploads)].filter(([, source]) => !options.includeSource || options.includeSource(source)));
        let documents = selectedDocuments();
        let rows = this.chunkRows([...documents.keys()], MAX_SCANNED_PASSAGES + 1);
        const limit = Math.max(1, Math.min(24, options.limit ?? 8));
        const maxChars = Math.max(128, Math.min(12000, options.maxChars ?? 6400));
        let embeddingStatus: KnowledgeSearchResult['report']['embeddingStatus'] = 'not-configured';
        let semantic = new Map<string, SemanticSignal>();
        if (options.embed && options.modelKey) {
            embeddingStatus = 'not-indexed';
            const modelKey = options.modelKey;
            const first = this.vectorRows(rows.slice(0, MAX_SCANNED_PASSAGES).map(row => row.id), modelKey);
            const hasVectors = !first.next().done;
            first.return(undefined);
            if (hasVectors) {
                try {
                    const queries = querySlots(query);
                    const deadline = AbortSignal.timeout(4000);
                    const embeddings = await options.embed(queries, options.signal ? AbortSignal.any([options.signal, deadline]) : deadline, projectId);
                    assert(embeddings.length === queries.length, 502, 'EMBEDDING', 'Numero embeddings non valido.');
                    for (const embedding of embeddings) validateVector(embedding);
                    options.signal?.throwIfAborted();
                    // A withdrawal or edit may have happened while the encoder was working.
                    documents = selectedDocuments();
                    rows = this.chunkRows([...documents.keys()], MAX_SCANNED_PASSAGES + 1);
                    semantic = readSemanticSlots(embeddings, () => this.vectorRows(rows.slice(0, MAX_SCANNED_PASSAGES).map(row => row.id), modelKey));
                    embeddingStatus = semantic.size ? 'used' : 'incompatible';
                } catch {
                    options.signal?.throwIfAborted();
                    documents = selectedDocuments();
                    rows = this.chunkRows([...documents.keys()], MAX_SCANNED_PASSAGES + 1);
                    embeddingStatus = 'unavailable';
                }
            }
        }
        const passages: ReaderPassage[] = rows.slice(0, MAX_SCANNED_PASSAGES).map(row => {
            const source = documents.get(row.document)!;
            return { id: row.id, sourceId: row.document, position: Number(row.id.slice(row.document.length + 1)), title: source.title, text: row.content, relatedSources: source.relatedSources };
        });
        const { selections, considered } = selectMemoryPassages(passages, query, semantic, limit, maxChars);
        const results = selections.map<KnowledgePassage>((selection) => {
            const { passage, text, score, method, semantic, matchingTerms, relatedTo } = selection;
            const source = documents.get(passage.sourceId)!;
            const start = passage.position * CHUNK_STEP + selection.start;
            return {
                id: source.id, title: source.title, kind: source.kind, text, method, score,
                citation: { sourceId: source.id, passageId: passage.id, scope: source.scope, revision: source.revision,
                    sourceHash: source.sourceHash, excerptHash: hash(text), start, end: start + text.length },
                signals: { matchingTerms, ...(semantic ? { semanticSimilarity: semantic.similarity, semanticAlignment: semantic.alignment, slots: semantic.slots } : {}), ...(relatedTo ? { relatedTo } : {}) },
            };
        });
        return { results, report: {
            mode: semantic.size ? 'hybrid' : 'lexical', scannedPassages: passages.length, scannedSources: new Set(passages.map(passage => passage.sourceId)).size,
            consideredPassages: considered, usedChars: results.reduce((bytes, passage) => bytes + passage.text.length, 0),
            maxChars, truncated: rows.length > MAX_SCANNED_PASSAGES || considered > selections.length, embeddingStatus,
        } };
    }
    async retrieve(user: User, projectId: string, query: string, options: SearchOptions = {}): Promise<Retrieved[]> {
        return (await this.search(user, projectId, query, options)).results;
    }
    async reindex(user: User, project: Project, modelKey: string, embed: EmbeddingFunction, signal: AbortSignal, force = false): Promise<{
        indexed: number;
        skipped: number;
        reused: number;
    }> {
        const key = JSON.stringify([user.id, project.id, modelKey]);
        assert(!this.activeReindex.has(key), 409, 'REINDEX_BUSY', 'Indice in aggiornamento per questo account e modello.');
        this.activeReindex.add(key);
        try { return await this.rebuildVectors(user, project, modelKey, embed, signal, force); }
        finally { this.activeReindex.delete(key); }
    }
    private async rebuildVectors(user: User, project: Project, modelKey: string, embed: EmbeddingFunction, signal: AbortSignal, force: boolean) {
        signal.throwIfAborted();
        const owned = () => [...this.documents(user, project.id).values()].filter(document => document.ownerId === user.id);
        const docs = owned();
        let indexed = 0, skipped = 0;
        const rows = this.chunkRows(docs.map(document => document.id));
        const cached = new Set(force ? [] : Array.from(this.vectorRows(rows.map(row => row.id), modelKey), row => row.id));
        const pending = rows.filter(row => !cached.has(row.id));
        const reused = cached.size;
        const saveVector = this.store.db.prepare('INSERT INTO knowledge_vectors(chunk,encoder,vector) VALUES (?,?,?) ON CONFLICT(chunk,encoder) DO UPDATE SET vector=excluded.vector');
        const currentChunk = this.store.db.prepare('SELECT content FROM chunks WHERE id=?');
        const sourceState = this.store.db.prepare('SELECT kind,data FROM entities WHERE id=? AND owner=? AND project=?');
        const canIndex = (row: ChunkRow) => {
            const source = sourceState.get(row.document, user.id, project.id);
            const approved = source?.kind === 'memory' && (JSON.parse(String(source.data)) as Memory).status === 'approved';
            return (source?.kind === 'artifact' || approved) && currentChunk.get(row.id)?.content === row.content;
        };
        for (const batch of batches(pending, 16)) {
            signal.throwIfAborted();
            this.store.projectFor(user, project.id);
            const valid = batch.filter(canIndex);
            skipped += batch.length - valid.length;
            if (!valid.length) continue;
            const vectors = await embed(valid.map(row => row.content), signal);
            signal.throwIfAborted();
            assert(vectors.length === valid.length, 502, 'EMBEDDING', 'Numero embeddings non valido.');
            for (const vector of vectors)
                validateVector(vector);
            assert(vectors.every(v => v.length === vectors[0].length), 502, 'EMBEDDING', 'Dimensioni embeddings inconsistenti.');
            this.store.projectFor(user, project.id);
            this.store.transaction(() => {
                for (const [index, row] of valid.entries()) {
                    if (!canIndex(row)) { skipped++; continue; }
                    saveVector.run(row.id, modelKey, JSON.stringify(vectors[index]));
                    indexed++;
                }
            });
        }
        const status = new Map<string, boolean>();
        const memoryRows = this.chunkRows(owned().filter(document => document.kind === 'memory').map(document => document.id));
        const persisted = new Set(Array.from(this.vectorRows(memoryRows.map(row => row.id), modelKey), row => row.id));
        for (const row of memoryRows) {
            status.set(row.document, status.get(row.document) !== false && persisted.has(row.id));
        }
        for (const [id, indexed] of status) {
            const memory = this.store.require<Memory>('memory', id);
            if (memory.indexed !== indexed) this.store.put('memory', { ...memory, indexed });
        }
        return { indexed, skipped, reused };
    }
}
export function validateVector(vector: unknown): asserts vector is number[] { assert(Array.isArray(vector) && vector.length > 0 && vector.length <= 32768 && vector.every(n => typeof n === 'number' && Number.isFinite(n)), 502, 'EMBEDDING', 'Vettore embedding non valido.'); }
function storedVector(raw: string): number[] | undefined {
    try { const vector: unknown = JSON.parse(raw); validateVector(vector); return vector; }
    catch { return undefined; }
}
