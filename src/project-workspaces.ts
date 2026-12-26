import path from 'node:path';
import { realpathSync } from 'node:fs';
import { localHostIdentity, normalizeHost, isKnownLocalHost } from './host-identity.ts';
import type { Project, ProjectWorkspace, User } from './contracts.ts';
import type { Config } from './config.ts';
import type { ExecutionTarget } from './execution/types.ts';
import { canonicalWorkspaceResource, workspaceResourcesOverlap } from './resource-quarantine.ts';
import { relativePath } from './execution/workspace.ts';
import type { Store } from './store.ts';
import type { WorkbenchServer } from './workbench-types.ts';
import { assert, hash } from './util.ts';
import { canSeeProject } from './project-access.ts';

const personalRoot = 'YED1Z/workspaces';
// Preserve existing bindings on every target, including independent SSH roots.
const personalRoots = [personalRoot, 'yed1z-lab/workspaces'];

function personalArea(ownerId: string, root = personalRoot): string { return root + '/' + ownerId; }

function assertPersonalArea(relative: string, ownerId: string): void {
    const reserved = personalRoots.some(root => relative === root || relative.startsWith(root + '/'));
    assert(!reserved || relative.startsWith(personalArea(ownerId) + '/'),403,'WORKSPACE_OWNER',
        'Area personale riservata. Per un nuovo progetto lascia vuoto il percorso.');
}

export function describeWorkspace(project: Project): Pick<ProjectWorkspace,'id'|'ownerId'|'kind'|'targetId'|'path'> {
    const targetId = project.targetId, relative = path.posix.normalize(project.workspace || '.');
    const area = personalRoots.map(root => personalArea(project.ownerId,root)).find(dir => relative.startsWith(dir + '/'));
    const personal = !targetId || !!area;
    const folder = targetId ? (area ?? relative) : undefined;
    return {id: 'ws_' + hash(JSON.stringify([project.ownerId,targetId ?? null,folder ?? null])).slice(0,32),
        ownerId: project.ownerId, kind: personal ? 'personal' : 'existing', targetId, path:folder};
}

/** Only projects already authorized for this principal enter this projection. */
export function visibleWorkspaces(projects: Project[], store: Store): ProjectWorkspace[] {
    const result = new Map<string,ProjectWorkspace>();
    for (const project of projects) {
        const area = describeWorkspace(project);
        const group = result.get(area.id);
        if (group) group.projectIds.push(project.id);
        else result.set(area.id,{...area,ownerName:store.get<User>('user',area.ownerId)?.name ?? area.ownerId,projectIds:[project.id]});
    }
    return [...result.values()];
}

function safeProjectDirectory(project: Project): string {
    const slug = project.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/gu,'-').replace(/^-|-$/gu,'').slice(0,50) || 'project';
    return personalArea(project.ownerId) + '/' + slug + '-' + project.id;
}

/** Preserve an explicitly bound legacy path. A blank path on a new target allocates a private project directory. */
export function bindProjectWorkspace(user: User, project: Project, input: Record<string,unknown>, previous?: Project): boolean {
    if (!project.targetId) {
        delete project.workspace;
        project.workspaceId = describeWorkspace(project).id;
        return Boolean(previous?.targetId);
    }
    const sameTarget = previous?.targetId === project.targetId;
    const specified = typeof input.workspace === 'string' ? input.workspace.trim() : undefined;
    if (sameTarget && (specified === undefined || (!specified && previous && describeWorkspace(previous).kind === 'personal'))) {
        project.workspace = previous?.workspace;
    } else if (!specified) {
        project.workspace = safeProjectDirectory(project);
    }
    const normalized = (value?: string) => path.posix.normalize(value || '.').replace(/\/$/u,'') || '.';
    const relative = normalized(project.workspace);
    const unchanged = sameTarget && relative === normalized(previous?.workspace);
    if (!unchanged) {
        try { relativePath(relative,'workspace'); } catch { assert(false,400,'WORKSPACE','Percorso del workspace non valido.'); }
        assertPersonalArea(relative,project.ownerId);
        const within = relative.startsWith(personalArea(project.ownerId) + '/');
        assert(within || user.role === 'admin',403,'WORKSPACE_IMPORT','Per un workspace personale lascia vuoto il percorso. Un amministratore può associare un checkout esistente.');
        project.workspace = relative;
    }
    project.workspaceId = describeWorkspace(project).id;
    return !unchanged;
}

// Node ID, explicit physical ID and local process identity can identify aliases of one machine.
function physicalTargets(target: ExecutionTarget, config: Config, observations: WorkbenchServer[] = []): Set<ExecutionTarget> {
    const identity = localHostIdentity();
    for (const local of config.targets.filter(item => item.kind === 'local')) {
        const host = config.nodes.find(node => node.id === local.nodeId)?.host;
        if (host) identity.names.add(normalizeHost(host));
    }
    // Without interface observations an arbitrary SSH address may be an alias
    // of the coordinator. Explicit physical IDs remove that ambiguity; do not
    // silently treat an unobserved address as a distinct machine.
    const unresolved = config.targets.some(item => item.kind === 'ssh' && !item.resourceMachineId &&
        ![item.sshHost, config.nodes.find(node => node.id === item.nodeId)?.host].some(host => host && isKnownLocalHost(identity, host)));
    assert(identity.interfacesObserved || !config.targets.some(item => item.kind === 'local') || !unresolved,
        503, 'TOPOLOGY_UNVERIFIED', 'Interfacce di rete non osservabili: configura resourceMachineId sugli alias SSH prima di assegnare un workspace.');
    function identities(item: ExecutionTarget): string[] {
        const keys = ['node:'+item.nodeId];
        for (const record of observations)
            if (record.targetId === item.id && record.observation?.targetId === item.id && record.observation.machineIdentity)
                keys.push('attestation:'+record.observation.machineIdentity);
        if (item.resourceMachineId) keys.push('machine:'+item.resourceMachineId);
        const hosts = [item.sshHost?.split('@').at(-1),config.nodes.find(node=>node.id===item.nodeId)?.host]
            .filter((host): host is string => !!host).map(normalizeHost);
        keys.push(...hosts.map(host=>'host:'+host));
        if (item.kind==='local' || hosts.some(host=>isKnownLocalHost(identity,host))) keys.push('local');
        return keys;
    }
    const family = new Set([target]), known = new Set(identities(target));
    for (let previous = 0; previous !== family.size;) {
        previous = family.size;
        for (const other of config.targets) {
            if (family.has(other)) continue;
            const keys = identities(other);
            if (keys.some(key=>known.has(key))) {
                family.add(other);
                for (const key of keys) known.add(key);
            }
        }
    }
    return family;
}

export function canonicalProjectPath(directory: string): string {
    try { return realpathSync(directory); } catch { return directory; }
}

/** An administrator published the files of these existing root bindings to a fixed audience. */
export interface ServerRootFileGrant {
    targetId: string; workspaceRoot: string; path: string; workspace: string;
    machineIdentity: string; directoryIdentity: string;
    projectIds: string[]; userIds: string[]; approvedBy: string;
}

type StoredRegistration = WorkbenchServer & { rootFileGrant?: ServerRootFileGrant };

function rootFileAccess(config: Config, records: StoredRegistration[], store: Store) {
    const byProject = new Map<string, { serverId: string; grant: ServerRootFileGrant; users: Set<string> }[]>();
    for (const record of records) {
        const grant = record.rootFileGrant, observed = record.observation;
        if (!grant || record.state !== 'verified' || record.targetId !== grant.targetId ||
            record.rootPath !== grant.path || observed?.path !== grant.path || observed.targetId !== grant.targetId ||
            observed.machineIdentity !== grant.machineIdentity || observed.directoryIdentity !== grant.directoryIdentity ||
            !config.targets.some(target => target.id === grant.targetId && target.workspaceRoot === grant.workspaceRoot)) continue;
        const current = new Set([record.ownerId, ...record.memberIds, ...(record.developerIds ?? [])]);
        if (store.get<User>('user',grant.approvedBy)?.role === 'admin') current.add(grant.approvedBy);
        const users = new Set(grant.userIds.filter(id => current.has(id)));
        for (const id of grant.projectIds) {
            const entries = byProject.get(id) ?? [];
            entries.push({serverId:record.id,grant,users}); byProject.set(id,entries);
        }
    }
    return (project: Project, userId: string, serverId?: string): boolean =>
        !project.serverId && !!byProject.get(project.id)?.some(entry =>
            (!serverId || serverId === entry.serverId) && project.targetId === entry.grant.targetId &&
            path.posix.resolve('/',project.workspace || '.') === path.posix.resolve('/',entry.grant.workspace) && entry.users.has(userId));
}

/** One ACL snapshot per operation or catalogue page. Physical aliases share the same folder set. */
export function privateFolderIndex(store: Store, config: Config, user: User): (target: ExecutionTarget) => ReadonlySet<string> {
    const observations = store.all<StoredRegistration>('workbench-server');
    const shared = rootFileAccess(config,observations,store);
    const projects = store.all<Project>('project').filter(project => project.targetId && !project.serverId && !canSeeProject(user,project) && !shared(project,user.id));
    if (!projects.length) {
        const empty = new Set<string>();
        return () => empty;
    }
    const roots = new Map<string,string>();
    for (const record of observations)
        if (record.targetId && record.observation?.targetId === record.targetId && !roots.has(record.targetId))
            roots.set(record.targetId,record.observation.rootPath);
    const targets = new Map(config.targets.map(target => [target.id,target]));
    const paths = new Map<string,Set<string>>();
    for (const project of projects) {
        const bound = targets.get(project.targetId!);
        if (!bound) continue;
        const directory = path.posix.resolve(roots.get(bound.id) ?? bound.workspaceRoot,project.workspace ?? '.');
        let folders = paths.get(bound.id);
        if (!folders) {
            folders = new Set<string>();
            paths.set(bound.id,folders);
        }
        folders.add(directory);
    }
    const cache = new Map<ExecutionTarget,Set<string>>();
    return target => {
        const cached = cache.get(target);
        if (cached) return cached;
        const family = physicalTargets(target,config,observations);
        const folders = new Set<string>();
        for (const alias of family) for (const directory of paths.get(alias.id) ?? [])
            folders.add(alias.kind === 'local' ? canonicalProjectPath(directory) : directory);
        for (const alias of family) cache.set(alias,folders);
        return folders;
    };
}

export function privateProjectFolders(store: Store, config: Config, user: User, target: ExecutionTarget): ReadonlySet<string> {
    return privateFolderIndex(store,config,user)(target);
}

/** Rebinding cannot strand an unresolved writer or Git operation on the old directory. */
export function assertWorkspaceRebindable(store: Store, projectId: string): void {
    const pending = store.db.prepare(`SELECT 1 FROM entities WHERE project=? AND (
        (kind IN ('git-operation','file-operation') AND json_extract(data,'$.status') IN ('running','uncertain'))
        OR (kind='run' AND EXISTS(SELECT 1 FROM json_each(data,'$.operations') op
            WHERE json_extract(op.value,'$.state') IN ('running','dispatched','awaiting_approval','uncertain')))
    ) LIMIT 1`).get(projectId);
    assert(!pending,409,'WORKSPACE_BUSY','Concludi o riconcilia le operazioni aperte sul workspace del progetto.');
}

type WorkspaceBinding = Pick<Project, 'id' | 'targetId' | 'workspace' | 'ownerId' | 'memberIds' | 'visibility' | 'serverId'>;

export async function assertWorkspaceCompatibility(store: Store, config: Config, project: WorkspaceBinding, actor?: User, fileServerId?: string): Promise<void> {
    if (!project.targetId) return;
    const target = config.targets.find(target=>target.id === project.targetId);
    assert(target,400,'TARGET','Target di esecuzione sconosciuto.');
    // A verified server selection can also bind a project without bindProjectWorkspace.
    if (!fileServerId) {
        const previous = store.get<Project>('project',project.id);
        if (!previous || previous.targetId !== project.targetId || previous.workspace !== project.workspace)
            assertPersonalArea(path.posix.normalize(project.workspace || '.').replace(/\/$/u,''),project.ownerId);
    }
    const records = store.all<StoredRegistration>('workbench-server');
    const family = physicalTargets(target,config,records);
    const shared = rootFileAccess(config,records,store);
    const local = [...family].some(alias=>alias.kind === 'local');
    const resource = (bound: ExecutionTarget, relative?: string) =>
        canonicalWorkspaceResource(local ? {...bound,kind:'local'} : bound,relative);
    const requested = await resource(target,project.workspace);
    const audience = new Set([project.ownerId, ...project.memberIds]);
    // A past run can still be reconciled on a previous workspace. Uncertain effects
    // remain the responsibility of the separate durable quarantine checks.
    for (const other of store.all<Project>('project')) {
        if (other.id === project.id || !other.targetId || other.serverConversationHome) continue;
        const bound = config.targets.find(item=>item.id === other.targetId);
        if (!bound || !family.has(bound)) continue;
        const existing = await resource(bound,other.workspace);
        if (!workspaceResourcesOverlap(requested,{...existing,machineId:requested.machineId})) continue;
        const otherAudience = new Set([other.ownerId, ...other.memberIds]);
        const sameAudience = audience.size === otherAudience.size && [...audience].every(id => otherAudience.has(id));
        const sameTeam = project.visibility === 'team' && other.visibility === 'team' && sameAudience;
        const sharedServerAccess = project.serverId && other.serverId && (project.serverId === other.serverId || sameAudience);
        const selected = project.serverId || fileServerId;
        const coveredLegacyFolder = selected && !other.serverId && [...audience].every(id =>
            (project.serverId && otherAudience.has(id)) || shared(other,id,selected));
        if (sharedServerAccess || coveredLegacyFolder || sameTeam) {
            // The same physical folder also has to resolve to one writer lease.
            const [writer, otherWriter] = await Promise.all([
                canonicalWorkspaceResource(target, project.workspace), canonicalWorkspaceResource(bound, other.workspace),
            ]);
            assert(workspaceResourcesOverlap(writer, otherWriter),409,'WORKSPACE_OVERLAP',
                'Seleziona lo stesso server per le cartelle condivise oppure chiedi di allineare l’identità dei suoi alias.');
            continue;
        }
        assert(false,409,'WORKSPACE_OVERLAP',
            actor && canSeeProject(actor,other)
                ? project.serverId ? `La cartella comprende il progetto «${other.name}» con accessi diversi. Scegli una sottocartella disgiunta del server.`
                    : `La cartella si sovrappone al progetto «${other.name}». Per condividerla, entrambi i progetti devono essere Del team e avere gli stessi partecipanti. Per un progetto privato scegli una cartella distinta.`
                : 'La cartella è già associata a un progetto con accessi diversi. Scegli una cartella distinta sullo stesso server.');
    }
}
