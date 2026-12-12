import { balancedTeam } from './balanced-team.ts';
import type { Catalog } from './catalog.ts';
import { DEFAULT_LOGICAL_TASKS, DEFAULT_TOOL_ROUNDS, MAX_LOGICAL_TASKS, MAX_TOOL_ROUNDS } from './shared/turn-limits.ts';
import type { Account, AgentTask, ModelRoute, Project, Provider, Run, User } from './contracts.ts';
import type { Store } from './store.ts';
import type { RoleAuthority, RoleDefinition, TeamLimits, TeamProfile } from './team-contracts.ts';
import { assert, hash, now, object, str } from './util.ts';

/** Tools the legacy native runtime can enforce as one read-only sandbox. */
export const NATIVE_READ_TOOLS = ['list_files', 'read_file', 'search_files', 'query_typescript'];
export const READ_TOOLS = [...NATIVE_READ_TOOLS, 'find_files', 'search_web', 'open_web_source'];
export const NATIVE_WRITE_TOOLS = [...NATIVE_READ_TOOLS, 'write_file', 'apply_patch', 'run_command'];
export const WRITE_TOOLS = [...READ_TOOLS, 'write_file', 'apply_patch', 'run_command', 'create_directory'];
export const TEAM_TOOLS = ['delegate_task', 'inspect_task', 'send_task_message', 'cancel_task', 'read_task_messages'];
export const LEGACY_TEAM_LIMITS: TeamLimits = { maxTasks: DEFAULT_LOGICAL_TASKS, maxParallel: 6, maxWriterParallel: 1,
    maxDelegationDepth: 3, maxModelCalls: 512, maxOutputTokens: 1_048_576, maxDurationMs: 8 * 60 * 60 * 1000, planRepairAttempts: 2 };

export function authorityRole(authority: RoleAuthority): AgentTask['role'] {
    return authority === 'write' ? 'coder' : authority === 'review' ? 'reviewer' : 'researcher';
}
export function modelRole(authority: RoleAuthority): 'coder' | 'researcher' { return authority === 'write' ? 'coder' : 'researcher'; }

/** Legacy records and past runs are not rewritten merely by opening the team. */
export function projectTeamProfile(project: Project): TeamProfile {
    if (project.teamProfile) return structuredClone(project.teamProfile);
    return { id: 'team_' + hash(project.id).slice(0, 24), projectId: project.id, version: 0, source: 'legacy',
        limits: { ...LEGACY_TEAM_LIMITS }, updatedAt: project.updatedAt,
        roles: (['researcher', 'coder'] as const).map(role => ({ id: role,
            name: role === 'coder' ? 'Sviluppatore' : 'Ricercatore', instructions: '', authority: role === 'coder' ? 'write' : 'read',
            modelRouteIds: [...new Set([...(project.taskModelPool?.[role] ?? []), ...(project.routes[role] ? [project.routes[role]!] : [])])],
            tools: role === 'coder' ? [...WRITE_TOOLS] : [...READ_TOOLS], maxToolRounds: DEFAULT_TOOL_ROUNDS, mayDelegate: false })) };
}

export function getTeamProfile(store: Store, user: User, projectId: string): TeamProfile {
    const current = store.require<User>('user', user.id);
    return projectTeamProfile(store.projectFor(current, projectId));
}

function integer(value: unknown, fallback: number, min: number, max: number, label: string): number {
    const n = value === undefined ? fallback : value;
    assert(typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max, 400, 'TEAM_LIMIT', `${label}: inserisci un intero fra ${min} e ${max}.`);
    return n;
}
function strings(value: unknown, maximum: number, label: string): string[] {
    assert(Array.isArray(value) && value.length <= maximum && value.every(x => typeof x === 'string' && x.length > 0 && x.length <= 200), 400, 'TEAM_PROFILE', `${label} non valido.`);
    return [...new Set(value)] as string[];
}
export function validateTeamLimits(raw: unknown, previous: TeamLimits = LEGACY_TEAM_LIMITS): TeamLimits {
    const input = raw === undefined ? {} : object(raw);
    assert(Object.keys(input).every(key => Object.hasOwn(LEGACY_TEAM_LIMITS, key)), 400, 'TEAM_LIMIT', 'Limite squadra sconosciuto.');
    const limits: TeamLimits = {
        maxTasks: integer(input.maxTasks, previous.maxTasks, 1, MAX_LOGICAL_TASKS, 'Task logici'),
        maxParallel: integer(input.maxParallel, previous.maxParallel, 1, 16, 'Agenti attivi'),
        maxWriterParallel: integer(input.maxWriterParallel, previous.maxWriterParallel, 1, 16, 'Writer isolati'),
        maxDelegationDepth: integer(input.maxDelegationDepth, previous.maxDelegationDepth, 0, 8, 'Profondità delegazione'),
        maxModelCalls: integer(input.maxModelCalls, previous.maxModelCalls, 4, 4096, 'Chiamate modello'),
        maxOutputTokens: integer(input.maxOutputTokens, previous.maxOutputTokens, 1024, 8000000, 'Token output'),
        maxDurationMs: integer(input.maxDurationMs, previous.maxDurationMs, 60000, 28800000, 'Durata massima in millisecondi'),
        planRepairAttempts: integer(input.planRepairAttempts, previous.planRepairAttempts, 0, 3, 'Riparazioni del piano')
    };
    assert(limits.maxWriterParallel <= limits.maxParallel, 400, 'TEAM_LIMIT', 'I writer attivi non possono superare il parallelismo totale.');
    assert(limits.maxModelCalls >= limits.maxTasks + 2 && limits.maxOutputTokens >= limits.maxTasks * 128, 400, 'TEAM_BUDGET', 'Il budget deve coprire almeno una chiamata e 128 token per task, più piano e revisione. Aumenta il budget oppure riduci i task.');
    return limits;
}

/** No target, command, account identity or permission can be injected in a role. */
export function updateTeamProfile(catalog: Catalog, user: User, projectId: string, raw: unknown, expectedVersion: unknown): TeamProfile {
    const input = object(raw);
    assert(Object.keys(input).every(key => ['roles', 'limits'].includes(key)), 400, 'TEAM_PROFILE', 'Campo del profilo squadra sconosciuto.');
    return catalog.store.transaction(() => {
        const actor = catalog.store.require<User>('user', user.id);
        const project = catalog.store.projectFor(actor, projectId);
        assert(['operator', 'admin'].includes(actor.role) && (project.ownerId === actor.id || actor.role === 'admin'), 403, 'TEAM_PROFILE', 'Il profilo è gestito dal titolare operatore o da un amministratore.');
        const previous = projectTeamProfile(project);
        assert(expectedVersion === previous.version, 409, 'TEAM_VERSION', 'La squadra è cambiata. Ricarica il profilo prima di salvarlo.');
        assert(Array.isArray(input.roles) && input.roles.length > 0 && input.roles.length <= 32, 400, 'TEAM_PROFILE', 'Configura da uno a 32 ruoli.');
        const visible = catalog.models(actor);
        const defaults = balancedTeam(catalog, actor, visible);
        const local = catalog.config.targets.some(target => target.id === project.targetId && target.kind === 'local');
        const roles: RoleDefinition[] = input.roles.map(value => {
            const role = object(value);
            assert(Object.keys(role).every(key => ['id', 'name', 'instructions', 'authority', 'modelRouteIds', 'tools', 'maxToolRounds', 'mayDelegate'].includes(key)), 400, 'TEAM_PROFILE', 'Campo del ruolo sconosciuto.');
            const key = str(role.id, 'ID ruolo', 60);
            assert(/^[a-z][a-z0-9_-]*$/u.test(key) && !['primary', 'tester', 'release', 'service'].includes(key), 400, 'TEAM_ROLE', 'ID ruolo non valido o riservato al coordinator.');
            assert(['read', 'write', 'review'].includes(String(role.authority)), 400, 'TEAM_ROLE', 'Scegli autorità read, write o review.');
            const authority = role.authority as RoleAuthority;
            const modelRouteIds = strings(role.modelRouteIds ?? [], 16, 'Pool modelli');
            if (!modelRouteIds.length) {
                const key = authority === 'review' ? 'reviewer' : modelRole(authority);
                const inherited = project.routes[key] ?? project.routes.primary ?? defaults?.routes[key];
                assert(inherited, 400, 'TEAM_MODEL', 'Collega un modello al progetto prima di aggiungere un ruolo.');
                modelRouteIds.push(inherited);
            }
            for (const routeId of modelRouteIds) {
                const route: ModelRoute | undefined = visible.find(model => model.id === routeId);
                assert(route, 404, 'TEAM_MODEL', 'Uno dei modelli del ruolo non è accessibile.');
                const provider = catalog.store.require<Provider>('provider', route.providerId);
                const account=catalog.store.require<Account>('account',route.accountId),isolatedMission=catalog.isolatedMissionAllowed(actor,provider,account);
                const native = ['codex', 'antigravity'].includes(provider.kind);
                const capabilities = route.effectiveCapabilities ?? route.capabilities;
                assert(!native || local || isolatedMission, 400, 'TEAM_MODEL', 'Il modello nativo richiede un target locale o una missione isolata autorizzata.');
                assert(provider.kind !== 'antigravity' || authority === 'write' || isolatedMission, 400, 'TEAM_MODEL', 'Questo runtime non garantisce il ruolo in sola lettura.');
                assert(authority !== 'write' || native || isolatedMission || capabilities.includes('tools') && capabilities.includes('chat'), 400, 'TEAM_MODEL', 'Il writer richiede strumenti e conversazione.');
            }
            const permitted = authority === 'write' ? WRITE_TOOLS : READ_TOOLS;
            const tools = role.tools === undefined ? [...permitted] : strings(role.tools, WRITE_TOOLS.length, 'Strumenti');
            assert(tools.every(tool => permitted.includes(tool)), 400, 'TEAM_AUTHORITY', 'Il ruolo non può acquisire strumenti oltre la propria classe di autorità.');
            assert(role.mayDelegate === undefined || typeof role.mayDelegate === 'boolean', 400, 'TEAM_PROFILE', 'mayDelegate deve essere booleano.');
            return { id: key, name: str(role.name, 'Nome ruolo', 120), instructions: role.instructions === undefined || role.instructions === '' ? '' : str(role.instructions, 'Istruzioni ruolo', 8000), authority,
                modelRouteIds, tools, maxToolRounds: integer(role.maxToolRounds, previous.roles.find(r => r.id === key)?.maxToolRounds ?? DEFAULT_TOOL_ROUNDS, 1, MAX_TOOL_ROUNDS, 'Giri strumenti'), mayDelegate: role.mayDelegate === true };
        });
        assert(new Set(roles.map(role => role.id)).size === roles.length, 400, 'TEAM_ROLE', 'Gli ID dei ruoli devono essere unici.');
        const profile: TeamProfile = { id: previous.id, projectId, version: previous.version + 1, source: 'configured', roles,
            limits: validateTeamLimits(input.limits, previous.limits), updatedAt: now(), updatedBy: actor.id };
        catalog.store.put('team-profile-version', { ...profile, id: `${profile.id}_v${profile.version}`, ownerId: project.ownerId });
        project.teamProfile = profile;
        project.updatedAt = profile.updatedAt;
        catalog.store.put('project', project);
        catalog.store.emit({ ownerId: actor.id, projectId, type: 'team.profile_updated', data: { version: profile.version, roleIds: roles.map(role => role.id) } });
        return profile;
    });
}

export function runTeamProfile(store: Store, run: Run): TeamProfile {
    return run.spec?.teamProfile ?? projectTeamProfile(store.require<Project>('project', run.projectId));
}
/** Captured permissions can shrink during a run; a profile update never grants more. */
export function effectiveTaskRole(store: Store, run: Run, task: AgentTask): RoleDefinition | undefined {
    if (!task.roleDefinition || !task.roleId) return;
    const captured = task.roleDefinition;
    const current = projectTeamProfile(store.require<Project>('project', run.projectId)).roles.find(role => role.id === task.roleId);
    assert(current && current.authority === captured.authority, 409, 'TEAM_ROLE_REVOKED', 'Il ruolo è stato rimosso o la sua autorità è cambiata. Rivedi il task prima di proseguire.');
    return { ...captured, tools: captured.tools.filter(tool => current.tools.includes(tool)), maxToolRounds: Math.min(captured.maxToolRounds, current.maxToolRounds),
        mayDelegate: captured.mayDelegate && current.mayDelegate,
        modelRouteIds: captured.modelRouteIds.filter(routeId => current.modelRouteIds.includes(routeId)) };
}
