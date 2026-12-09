import type { Project, ProjectDeveloper, ProjectDevelopers, User } from './contracts.ts';
import type { Store } from './store.ts';
import { assert, now, textList } from './util.ts';

const person = ({id,name,role}: User): ProjectDeveloper => ({id,name,role});
const comparePeople = (a: ProjectDeveloper,b: ProjectDeveloper) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
const developerRole = (role: User['role']) => role === 'operator' || role === 'member' || role === 'admin';
const canManage = (user: User, project: Project) => user.role !== 'viewer' && (project.ownerId === user.id || user.role === 'admin');
function sameMembers(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const ids = new Set(b);
    return a.every(id => ids.has(id));
}

function collaboratorIds(project: Project): string[] {
    return [...new Set(project.memberIds ?? [])].filter(id => id !== project.ownerId);
}

export function developerCandidates(store: Store, user: User, exclude: string[] = [user.id]): ProjectDeveloper[] {
    assert(user.role !== 'viewer',403,'FORBIDDEN','La scelta dei developer richiede un profilo che può creare progetti.');
    const excluded = new Set(exclude);
    return store.all<User>('user').filter(u => developerRole(u.role) && !excluded.has(u.id)).map(person).sort(comparePeople);
}

export function projectDevelopers(store: Store, user: User, projectId: string): ProjectDevelopers {
    const project = store.projectFor(user,projectId);
    const members = collaboratorIds(project)
        .map(id => store.get<User>('user',id)).filter((u): u is User => !!u).map(person).sort(comparePeople);
    const editable = canManage(user,project);
    return { projectId:project.id,owner:person(store.require<User>('user',project.ownerId)),members,canManage:editable,
        ...(project.inheritedMemberIds?.length && {inheritedMemberIds:project.inheritedMemberIds}),
        candidates:editable ? developerCandidates(store,user,[project.ownerId,...members.map(u=>u.id)]) : [] };
}

function requireIdleDeveloper(store: Store, projectId: string, userId: string): void {
    const active = store.db.prepare(`SELECT 1 FROM entities WHERE owner=? AND project=? AND (
        (kind='git-operation' AND json_extract(data,'$.status') IN ('running','uncertain'))
        OR (kind='run' AND (json_extract(data,'$.status') IN ('queued','planning','executing','reviewing','verifying','deploying')
            OR EXISTS(SELECT 1 FROM json_each(data,'$.operations') op
                WHERE json_extract(op.value,'$.state') IN ('dispatched','running','awaiting_approval','uncertain'))))
        ) LIMIT 1`).get(userId,projectId);
    assert(!active,409,'DEVELOPER_BUSY','Concludi il lavoro attivo del developer e riconcilia le operazioni incerte prima di rimuoverlo dal progetto.');
}

function memberList(value: unknown): string[] {
    const ids = textList(value,Number.MAX_SAFE_INTEGER);
    assert(ids.every(id => id.trim().length > 0),400,'USER','Identificativo utente non valido.');
    return ids;
}

/** Capability to edit membership is independent of the global privilege to execute code. */
export function replaceProjectMembers(store: Store,user: User,project: Project,raw: unknown,expected?: unknown): void {
    assert(canManage(user,project),403,'FORBIDDEN','La squadra è gestita dal titolare del progetto o da un amministratore.');
    const next = [...new Set([...memberList(raw), ...(project.inheritedMemberIds ?? [])])].filter(id => id !== project.ownerId);
    const previous = collaboratorIds(project);
    if (sameMembers(next,previous)) return;
    if (expected !== undefined || project.membershipRevision) {
        assert(expected !== undefined && sameMembers(memberList(expected).filter(id => id !== project.ownerId),previous),
            409,'MEMBERSHIP_CHANGED','La squadra è cambiata. Ricarica i developer prima di sostituire i membri.');
    }
    for (const id of next) assert(!!store.get<User>('user',id),400,'USER','Utente sconosciuto.');
    const retained = new Set(next);
    for (const id of previous) if (!retained.has(id)) requireIdleDeveloper(store,project.id,id);
    project.memberIds = next;
    if (project.membershipRevision) project.membershipRevision++;
}

export function applyProjectVisibility(store: Store, project: Project, value: unknown, team: string[] | undefined, enforceIdle = true): void {
    assert(value === 'private' || value === 'team', 400, 'PROJECT_VISIBILITY', 'Scegli Privato o Del team.');
    assert(value !== 'team' || team?.includes(project.ownerId), 403, 'PROJECT_VISIBILITY', 'Il proprietario deve appartenere al team del workspace.');
    const previous = collaboratorIds(project);
    const inherited = new Set(project.inheritedMemberIds);
    const invited = previous.filter(id => !inherited.has(id));
    const nextInherited = value === 'team' ? (team ?? []).filter(id => id !== project.ownerId && !invited.includes(id) &&
        store.get<User>('user',id) !== undefined) : [];
    const next = [...invited, ...nextInherited];
    const nextSet = new Set(next);
    if (enforceIdle) for (const id of previous) if (!nextSet.has(id)) requireIdleDeveloper(store,project.id,id);
    if (!sameMembers(previous,next)) project.membershipRevision = (project.membershipRevision ?? 0) + 1;
    project.memberIds = next;
    project.inheritedMemberIds = nextInherited;
    project.visibility = value;
}

export function initializeProjectVisibility(store: Store, team: string[] | undefined): void {
    store.transaction(() => {
        for (const project of store.all<Project>('project')) {
            if (!project.visibility && team) store.put('project', { ...project, visibility: 'private' });
            else if (project.visibility === 'team') {
                const before = JSON.stringify(project);
                applyProjectVisibility(store, project, team?.includes(project.ownerId) ? 'team' : 'private', team, false);
                if (before !== JSON.stringify(project)) store.put('project', project);
            }
        }
    });
}

/** Notify former members without putting the revoked project ID or any project content in their stream. */
export function notifyProjectMembers(store: Store, actor: User, project: Project, previous: string[]): void {
    const current = new Set([project.ownerId,...project.memberIds]);
    for (const ownerId of new Set([actor.id,...current,...previous])) {
        store.emit({ownerId,...(ownerId === actor.id ? {projectId:project.id} : {}),type:'state.changed'});
    }
}

export async function editProjectDevelopers(store: Store,user: User,projectId: string,input: Record<string,unknown>,
    checkWorkspace: (project: Project) => Promise<void>): Promise<ProjectDevelopers> {
    const project = store.projectFor(user,projectId);
    const original = JSON.stringify(project);
    assert(canManage(user,project),403,'FORBIDDEN','La squadra è gestita dal titolare del progetto o da un amministratore.');
    assert(Object.keys(input).length === 1 && (input.add !== undefined || input.remove !== undefined || input.addAll === true),
        400,'DEVELOPERS','Scegli i developer da aggiungere o rimuovere.');
    const previous = collaboratorIds(project);
    const members = new Set(previous);
    if (input.remove !== undefined) {
        for (const id of memberList(input.remove)) {
            assert(id !== project.ownerId,400,'PROJECT_OWNER','Il titolare resta associato al progetto.');
            assert(!project.inheritedMemberIds?.includes(id), 409, 'PROJECT_VISIBILITY', 'Questo developer ha accesso tramite il team. Cambia la visibilità del progetto per revocarlo.');
            members.delete(id);
        }
    } else {
        const ids = input.addAll === true ? developerCandidates(store,user,[project.ownerId]).map(u=>u.id) : memberList(input.add);
        for (const id of ids) {
            assert(id !== project.ownerId,400,'PROJECT_OWNER','Il titolare è già associato al progetto.');
            const target = store.get<User>('user',id);
            assert(target && developerRole(target.role),400,'DEVELOPER','Uno degli utenti selezionati non è un developer.');
            members.add(id);
        }
    }
    const next = [...members];
    if (!sameMembers(previous,next)) {
        project.memberIds = next;
        await checkWorkspace(project);
        const actor = store.require<User>('user',user.id);
        const current = store.projectFor(actor,projectId);
        assert(canManage(actor,current),403,'FORBIDDEN','La squadra è gestita dal titolare del progetto o da un amministratore.');
        assert(JSON.stringify(current) === original,409,'PROJECT_CHANGED','Il progetto è cambiato. Riapri i developer prima di salvare.');
        for (const id of previous) if (!members.has(id)) requireIdleDeveloper(store,projectId,id);
        project.membershipRevision = (project.membershipRevision ?? 0) + 1;
        project.updatedAt = now();
        store.put('project',project);
        notifyProjectMembers(store,user,project,previous);
    }
    return projectDevelopers(store,user,projectId);
}
