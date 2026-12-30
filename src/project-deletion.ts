import type { User } from './contracts.ts';
import type { Store } from './store.ts';
import { assertWorkspaceRebindable } from './project-workspaces.ts';
import { assert, now } from './util.ts';

/** Project scope ends at the coordinator's records. Checkout paths and shared
 * servers, accounts and node journals are never destinations of this operation. */
export function deleteProject(store: Store, userId: string, projectId: string, executing: boolean): void {
    const listeners = store.transaction(() => {
        const actor = store.require<User>('user', userId);
        const previous = store.db.prepare('SELECT owner FROM project_deletions WHERE id=?').get(projectId);
        if (previous) {
            assert(actor.role !== 'viewer' && (previous.owner === actor.id || actor.role === 'admin'), 404, 'NOT_FOUND', 'Progetto non trovato.');
            return [];
        }
        const project = store.projectFor(actor, projectId);
        assert(actor.role !== 'viewer' && (project.ownerId === actor.id || actor.role === 'admin'),
            403, 'FORBIDDEN', 'Solo il titolare del progetto o un amministratore può eliminarlo.');
        const active = store.db.prepare(`SELECT 1 FROM entities WHERE project=? AND kind='run'
            AND json_extract(data,'$.status') NOT IN ('succeeded','failed','cancelled') LIMIT 1`).get(projectId);
        assert(!executing && !active, 409, 'ACTIVE_RUN', 'Concludi le missioni aperte prima di eliminare questo progetto.');
        const media = store.db.prepare(`SELECT 1 FROM entities WHERE project=? AND (
            (kind='media-job' AND (coalesce(json_extract(data,'$.uncertain'),0) OR
                coalesce(json_extract(data,'$.job.status'),'') NOT IN ('succeeded','cancelled','failed'))) OR
            (kind='studio-plan' AND json_extract(data,'$.state')='running')) LIMIT 1`).get(projectId);
        assert(!media,409,'MEDIA_ACTIVE','Attendi o annulla le produzioni in corso prima di eliminare questo progetto.');
        assertWorkspaceRebindable(store, projectId);
        const lifecycle = store.db.prepare(`SELECT 1 FROM entities op JOIN entities r ON r.id=json_extract(op.data,'$.runId')
            WHERE op.kind='lifecycle-operation' AND r.kind='run' AND r.project=?
            AND json_extract(op.data,'$.state') IN ('running','uncertain') LIMIT 1`).get(projectId);
        assert(!lifecycle, 409, 'LIFECYCLE_UNCERTAIN', 'Riconcilia la commutazione del modello prima di eliminare il progetto.');

        const sources = store.db.prepare("SELECT id FROM entities WHERE project=? AND kind IN ('memory','artifact')").all(projectId);
        store.db.prepare(`INSERT OR IGNORE INTO deleted_project_blobs(digest) SELECT json_extract(data,'$.sha256')
            FROM entities WHERE kind='artifact' AND project=? AND json_type(data,'$.sha256')='text' AND length(json_extract(data,'$.sha256'))=64 AND json_extract(data,'$.sha256') NOT GLOB '*[^0-9a-f]*'`).run(projectId);
        // Separate the two namespaces. A media directory is never a content digest.
        store.db.prepare(`INSERT OR IGNORE INTO deleted_project_blobs(digest) SELECT 'job:'||id
            FROM entities WHERE kind='media-job' AND project=?`).run(projectId);
        const documents = 'SELECT id FROM entities WHERE project=?';
        store.db.prepare(`DELETE FROM chunks_fts WHERE document IN (${documents})`).run(projectId);
        store.db.prepare(`DELETE FROM chunks WHERE document IN (${documents})`).run(projectId);
        store.db.prepare(`DELETE FROM memory_versions WHERE id IN (${documents})`).run(projectId);
        store.db.prepare('DELETE FROM events WHERE project=?').run(projectId);
        store.db.prepare("DELETE FROM secrets WHERE id IN (SELECT 'parked-tool:'||id FROM entities WHERE project=? AND kind='approval')").run(projectId);
        store.db.prepare('DELETE FROM entities WHERE project=?').run(projectId);
        store.remove('project', projectId);
        for (const source of sources) store.invalidateSourceCheckpoints(String(source.id));
        store.db.prepare('INSERT INTO project_deletions VALUES (?,?,?,?)').run(projectId, project.ownerId, actor.id, now());
        return [...new Set([actor.id, project.ownerId, ...project.memberIds])];
    });
    for (const ownerId of listeners) store.emit({ ownerId, type:'state.changed' });
}
