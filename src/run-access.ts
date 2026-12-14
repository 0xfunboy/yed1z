import type { Run, User } from './contracts.ts';
import type { Store } from './store.ts';
import { assert, now, object, str } from './util.ts';

export type RunCapability = 'view' | 'steer' | 'approve' | 'release';
export interface RunGrant {
    userId: string;
    capabilities: RunCapability[];
    grantedBy: string;
    grantedAt: string;
}
export interface RunAccess {
    id: string; ownerId: string; projectId: string; runId: string;
    revision: number; grants: RunGrant[]; updatedAt: string;
}
export interface RunAccessView extends RunAccess {
    canManage: boolean;
    capabilities: RunCapability[];
    candidates: Array<Pick<User, 'id' | 'name' | 'role'>>;
}
const all: RunCapability[] = ['view', 'steer', 'approve', 'release'];
const key = (runId: string) => 'run-access_' + runId;

function access(store: Store, run: Run): RunAccess {
    return store.get<RunAccess>('run-access', key(run.id)) ?? {
        id: key(run.id), ownerId: run.ownerId, projectId: run.projectId, runId: run.id,
        revision: 0, grants: [], updatedAt: run.createdAt
    };
}
export function hasRunDelegates(store:Store,run:Run):boolean {
    return access(store,run).grants.length>0;
}

/** A mission grant never grants a provider account, a project membership, a
 * private conversation or an execution permission. Read current authority on
 * every operation, including already-open streams and queued controls. */
export function canRunAccess(store: Store, actor: User, run: Run, capability: RunCapability): boolean {
    return checkAccess(store, actor, run, capability, run.mode, () => !run.infrastructurePrivate);
}

export function canViewRunStream(store: Store, actor: User, runId: string): boolean {
    const run = store.runIdentity(runId);
    return !!run && checkAccess(store, actor, run, 'view', undefined, () => store.runAllowsDelegation(run.id));
}

function checkAccess(store: Store, actor: User, run: Pick<Run, 'id' | 'ownerId' | 'projectId'>,
    capability: RunCapability, mode: Run['mode'] | undefined, allowsDelegation: () => boolean): boolean {
    const user = store.get<User>('user', actor.id);
    if (!user || user.id === 'guest') return false;
    let project;
    try { project = store.projectFor(user, run.projectId); } catch { return false; }
    if (capability !== 'view' && user.role === 'viewer') return false;
    if ((capability === 'approve' || capability === 'release' || (capability === 'steer' && mode === 'mission'))
        && !['operator', 'admin'].includes(user.role)) return false;
    if (run.ownerId === user.id) return true;
    if (project.ownerId !== user.id && !project.memberIds.includes(user.id)) return false;
    const grants = store.get<RunAccess>('run-access', key(run.id))?.grants;
    return !!grants?.some(grant => grant.userId === user.id && grant.capabilities.includes(capability)) && allowsDelegation();
}

export function assertRunAccess(store: Store, user: User, run: Run, capability: RunCapability): void {
    assert(canRunAccess(store, user, run, 'view'), 404, 'NOT_FOUND', 'Missione non disponibile.');
    assert(canRunAccess(store, user, run, capability), 403, 'RUN_PERMISSION', 'Questo intervento richiede una delega esplicita del titolare della missione.');
}

export function accessibleRun(store: Store, user: User, runId: string, capability: RunCapability = 'view'): Run {
    const run = store.require<Run>('run', runId);
    assertRunAccess(store, user, run, capability);
    return run;
}

export function runAccessView(store: Store, user: User, runId: string): RunAccessView {
    const run = accessibleRun(store, user, runId), project = store.projectFor(user, run.projectId);
    const canManage = !run.infrastructurePrivate && run.ownerId === user.id && store.require<User>('user', user.id).role !== 'viewer';
    const members = new Set([project.ownerId, ...project.memberIds]);
    return {...access(store, run), canManage, capabilities: all.filter(cap => canRunAccess(store, user, run, cap)),
        candidates: canManage ? store.all<User>('user').filter(candidate => members.has(candidate.id) && candidate.id !== user.id)
            .map(({id, name, role}) => ({id, name, role})) : []};
}

/** Replace the whole grant set with optimistic concurrency. Repeating an old
 * form must not restore a permission another operator just revoked. */
export function replaceRunGrants(store: Store, user: User, runId: string, raw: Record<string, unknown>): RunAccessView {
    let previous: RunAccess | undefined, changed: RunAccess | undefined;
    store.transaction(() => {
        const run = accessibleRun(store, user, runId);
        assert(!run.infrastructurePrivate,403,'INFRA_PRIVATE','Le ricevute della diagnostica del server restano private.');
        const actor = store.require<User>('user', user.id);
        assert(run.ownerId === actor.id && actor.role !== 'viewer', 403, 'RUN_OWNER', 'Le deleghe sono gestite dal titolare della missione.');
        assert(Object.keys(raw).every(field => ['grants', 'expectedRevision'].includes(field)), 400, 'GRANTS', 'Campi delle deleghe non validi.');
        previous = access(store, run);
        assert(Number.isSafeInteger(raw.expectedRevision) && raw.expectedRevision === previous.revision,
            409, 'GRANTS_CHANGED', 'Le deleghe sono cambiate. Ricaricale prima di salvare.');
        assert(Array.isArray(raw.grants) && raw.grants.length <= 100, 400, 'GRANTS', 'Elenco delle deleghe non valido.');
        const project = store.projectFor(actor, run.projectId), seen = new Set<string>(), at = now();
        const grants = raw.grants.map(value => {
            const item = object(value), userId = str(item.userId, 'Collaboratore', 120);
            assert(Object.keys(item).every(field => ['userId', 'capabilities'].includes(field)), 400, 'GRANTS', 'Campi della delega non validi.');
            assert(userId !== run.ownerId && !seen.has(userId), 400, 'GRANTS', 'Collaboratore duplicato o titolare.');
            seen.add(userId);
            const member = store.require<User>('user', userId);
            assert(project.ownerId === userId || project.memberIds.includes(userId), 400, 'PROJECT_MEMBER', 'Il collaboratore deve appartenere al progetto.');
            assert(Array.isArray(item.capabilities) && item.capabilities.length > 0 && item.capabilities.every(c => all.includes(c)), 400, 'GRANTS', 'Permessi non validi.');
            const capabilities = all.filter(cap => cap === 'view' || (item.capabilities as unknown[]).includes(cap));
            assert(member.role !== 'viewer' || capabilities.length === 1, 400, 'GRANTS_ROLE', 'Un viewer può soltanto osservare.');
            assert(!capabilities.some(cap => cap === 'approve' || cap === 'release' || (cap === 'steer' && run.mode === 'mission'))
                || ['operator', 'admin'].includes(member.role), 400, 'GRANTS_ROLE', 'Il controllo di una missione e le approvazioni richiedono un operatore.');
            const old = previous!.grants.find(grant => grant.userId === userId && JSON.stringify(grant.capabilities) === JSON.stringify(capabilities));
            return old ?? {userId, capabilities, grantedBy: actor.id, grantedAt: at};
        });
        changed = {...previous, revision: previous.revision + 1, grants, updatedAt: at};
        store.put('run-access', changed);
    });
    if (changed && previous) {
        store.emit({ownerId: changed.ownerId, projectId: changed.projectId, runId, type: 'run.grants_changed',
            data: {actorId: user.id, revision: changed.revision,
                previous: previous.grants.map(({userId, capabilities}) => ({userId, capabilities})),
                grants: changed.grants.map(({userId, capabilities}) => ({userId, capabilities}))}});
        // Revoked users receive only an invalidation, without project/run IDs.
        for (const ownerId of new Set([...previous.grants, ...changed.grants].map(grant => grant.userId)))
            store.emit({ownerId, type: 'state.changed'});
    }
    return runAccessView(store, user, runId);
}

/** Collaborators must control the revision they actually saw. Existing owner
 * clients remain compatible; new clients can opt into the same CAS guard. */
export function assertRunRevision(run: Run, user: User, expected: unknown): void {
    if (run.ownerId === user.id && expected === undefined) return;
    assert(typeof expected === 'string' && expected === run.updatedAt, 409, 'RUN_CHANGED',
        'La missione è cambiata. Ricaricala prima di intervenire.');
}
