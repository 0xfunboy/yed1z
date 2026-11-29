/** Upgrade/restore gate against an actual prior release, using disposable state.
 * No server, remote provider, runtime login or production state is contacted.
 *
 * node scripts/verify-upgrade.ts --baseline /path/to/extracted/RC5 \
 *   --output release/evidence/upgrade.json
 */
import { randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Account, Artifact, Conversation, Evidence, Memory, ModelRoute, Project, Provider, Run, User } from '../src/contracts.ts';
import { compileContext } from '../src/context.ts';
import { Knowledge } from '../src/knowledge.ts';
import { SessionState } from '../src/session-state.ts';
import { Store } from '../src/store.ts';
import { WorkspaceGit } from '../src/workspace-git.ts';
import { defaultConfig } from '../src/config.ts';
import { hash, now } from '../src/util.ts';
import { baselineModules, currentModules, rc4Kinds, recoverRC4Credits, seedRC4, sessionWithCatalog,
    verifyPickerCAS, verifyRC4Preserved, type RC4Fixture } from './upgrade-fixtures/rc4.ts';

type CompatibleStore = Pick<Store, 'directory' | 'db' | 'put' | 'all' | 'require' | 'createUser' | 'authenticate' | 'session' | 'setSecret' | 'secret' | 'recover' | 'close'>;
type CompatibleKnowledge = Pick<Knowledge, 'addArtifact' | 'addMemory' | 'updateMemory' | 'artifact' | 'source' | 'search' | 'reindex'>;
type LegacyModule = { Store: new (directory: string) => CompatibleStore };
type LegacyKnowledgeModule = { Knowledge: new (store: CompatibleStore) => CompatibleKnowledge };
type RC2Store = CompatibleStore & Pick<Store, 'refreshConversationCheckpoint' | 'saveConversationCheckpoint' | 'conversationCheckpoint' | 'recordContextManifest'>;
type CompatibleGitConstructor = new (store: CompatibleStore, config: ReturnType<typeof defaultConfig>, guard: (project: Project) => Promise<void>) => Pick<WorkspaceGit, 'saveProfile' | 'select' | 'state'>;
interface ExpectedState {
    user: User; colleague: User; token: string; session: string; secret: string;
    project: Project; conversation: Conversation; memory: Memory; artifact: Artifact;
    attachmentText: string; oldMemoryContent: string;
    entities: Array<{ kind: string; values: unknown[] }>;
    versions: unknown[]; chunks: unknown[]; vectors: unknown[];
    profilePath: string; profileBytes: Buffer; configBytes: Buffer; masterKeyBytes: Buffer;
}
interface Check { stage: string; name: string; status: 'passed' | 'not-applicable'; reason?: string; }
class CheckFailure extends Error {
    readonly check: string;
    constructor(check: string) { super('Upgrade fixture invariant failed.'); this.check = check; }
}
const repository = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2), options = new Map<string, string>();
for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    if (!['--baseline', '--output'].includes(flag) || !value || value.startsWith('--') || options.has(flag)) {
        process.stderr.write('Usage: node scripts/verify-upgrade.ts --baseline /path/to/RC1-through-RC5 [--output report.json]\n');
        process.exit(2);
    }
    options.set(flag, value);
}
if (!options.has('--baseline')) {
    process.stderr.write('An explicit --baseline checkout is required; never infer a previous release.\n');
    process.exit(2);
}
const baseline = path.resolve(options.get('--baseline')!);
const checks: Check[] = [], opened = new Set<CompatibleStore>();
let stage = 'baseline', directory: string | undefined;
let baselineInfo: Record<string, unknown> = {}, candidateVersion: string | undefined;
let backupFiles = 0, recoveredRuns = 0;
let failure: { stage: string; check: string; code?: string } | undefined;
function check(condition: unknown, name: string): asserts condition {
    if (!condition) throw new CheckFailure(name);
    checks.push({ stage, name, status: 'passed' });
}
function same(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }
function close(store: CompatibleStore): void { store.close(); opened.delete(store); }
async function inventory(root: string): Promise<Array<{ name: string; digest: string; bytes: number }>> {
    const files: Array<{ name: string; digest: string; bytes: number }> = [];
    async function walk(relative: string): Promise<void> {
        for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
            const name = path.join(relative, entry.name);
            if (entry.isDirectory()) await walk(name);
            else {
                if (!entry.isFile()) throw new CheckFailure('fixture_contains_only_regular_files');
                const data = await readFile(path.join(root, name));
                files.push({ name, digest: hash(data), bytes: data.length });
            }
        }
    }
    await walk('');
    return files.sort((a, b) => a.name.localeCompare(b.name));
}
function seedRun(ownerId: string, conversationId: string, pending = false): Run {
    const stamp = now(), id = pending ? 'fixture-pending-run' : 'fixture-completed-run';
    return { id, ownerId, projectId: 'fixture-project', conversationId, sourceMessageId: pending ? 'pending-user' : 'fixture-user',
        goal: 'Synthetic upgrade fixture', routeId: 'fixture-model', mode: 'chat', status: pending ? 'executing' : 'succeeded', phase: 'Fixture',
        tasks: [{ id: id + '-task', runId: id, label: 'Fixture task', role: 'primary', routeId: 'fixture-model', instruction: '', dependencies: [],
            status: pending ? 'running' : 'succeeded', attempt: 1, evidenceIds: pending ? [] : ['fixture-evidence'] }],
        iteration: 0, maxIterations: 1, maxParallel: 1, budget: { maxModelCalls: 1, callsUsed: 0, maxOutputTokens: 1024, outputTokensUsed: 0 },
        permissions: { write: false, commands: false, deploy: false }, createdAt: stamp, updatedAt: stamp,
        ...(pending ? { operations: [{ id: 'fixture-operation', taskId: id + '-task', kind: 'command' as const, label: 'Synthetic operation, never dispatched',
            digest: hash('synthetic operation'), state: 'running' as const, startedAt: stamp }] } : {}) };
}
async function verifyPreserved(store: CompatibleStore, knowledge: CompatibleKnowledge, expected: ExpectedState, exactEntities: boolean): Promise<void> {
    check(store.authenticate(expected.token, 'key')?.id === expected.user.id, 'personal_key_preserves_identity');
    check(store.authenticate(expected.session, 'session')?.id === expected.user.id, 'session_preserves_identity');
    check(store.authenticate('invalid-fixture-key') === undefined, 'invalid_key_rejected');
    // Compare secrets in memory. Neither expected/actual values nor their hashes
    // are included in assertion errors or in the report.
    check(store.secret('fixture-account') === expected.secret, 'encrypted_account_secret_decrypts');
    check((await readFile(path.join(store.directory, 'master.key'))).equals(expected.masterKeyBytes), 'original_master_key_preserved');
    check((await readFile(path.join(store.directory, expected.profilePath))).equals(expected.profileBytes), 'native_profile_files_preserved');
    check((await readFile(path.join(store.directory, 'config.json'))).equals(expected.configBytes), 'configuration_bytes_preserved');
    check(same(store.require('project', expected.project.id), expected.project), 'project_ids_members_and_routes_preserved');
    check(same(store.require('conversation', expected.conversation.id), expected.conversation), 'completed_conversation_ids_and_messages_preserved');
    check(same(store.require('memory', expected.memory.id), expected.memory), 'published_memory_identity_revision_and_content_preserved');
    check(same(store.db.prepare('SELECT id,revision,data FROM memory_versions ORDER BY id,revision').all(), expected.versions), 'memory_revision_history_preserved');
    check(knowledge.artifact(expected.user, expected.artifact.id).content === expected.attachmentText, 'attachment_blob_and_digest_readable');
    check(knowledge.source(expected.colleague, expected.project.id, expected.memory.id, { revision: expected.memory.revision, sourceHash: hash(expected.memory.content) }).content === expected.memory.content, 'published_source_readable_by_project_viewer');
    let privateAttachmentDenied = false;
    try { knowledge.artifact(expected.colleague, expected.artifact.id); } catch (error) { privateAttachmentDenied = (error as { code?: string }).code === 'NOT_FOUND'; }
    check(privateAttachmentDenied, 'private_attachment_still_hidden_from_colleague');
    const search = await knowledge.search(expected.colleague, expected.project.id, 'cobalt');
    check(search.results.some(result => result.citation.sourceId === expected.memory.id), 'lexical_search_recovers_approved_source');
    check(same(store.db.prepare('SELECT id,document,content,model,vector FROM chunks ORDER BY id').all(), expected.chunks), 'text_chunks_preserved');
    check(same(store.db.prepare('SELECT chunk,encoder,vector FROM knowledge_vectors ORDER BY chunk,encoder').all(), expected.vectors), 'embedding_vectors_preserved');
    check(store.db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'sqlite_integrity_check');
    check(store.db.prepare('PRAGMA user_version').get()?.user_version === 1, 'sqlite_version_remains_compatible');
    if (exactEntities) for (const entity of expected.entities)
        check(same(store.all<{ id: string }>(entity.kind).sort((a, b) => a.id.localeCompare(b.id)), entity.values), 'all_' + entity.kind + '_records_exact');
}

try {
    check(baseline !== path.resolve(repository), 'baseline_is_a_separate_checkout');
    const [baselinePackage, candidatePackage, storeCode, knowledgeCode] = await Promise.all([
        readFile(path.join(baseline, 'package.json'), 'utf8'), readFile(path.join(repository, 'package.json'), 'utf8'),
        readFile(path.join(baseline, 'src/store.ts')), readFile(path.join(baseline, 'src/knowledge.ts'))
    ]);
    const original = JSON.parse(baselinePackage) as { version: string }, candidate = JSON.parse(candidatePackage) as { version: string };
    check(['1.0.0-rc.1', '1.0.0-rc.2', '1.0.0-rc.3', '1.0.0-rc.4', '1.0.0-rc.5'].includes(original.version), 'supported_prior_release_selected');
    check(original.version !== candidate.version, 'candidate_version_differs_from_baseline');
    candidateVersion = candidate.version;
    baselineInfo = { version: original.version, storeSha256: hash(storeCode), knowledgeSha256: hash(knowledgeCode) };
    const [{ Store: LegacyStore }, { Knowledge: LegacyKnowledge }] = await Promise.all([
        import(pathToFileURL(path.join(baseline, 'src/store.ts')).href) as Promise<LegacyModule>,
        import(pathToFileURL(path.join(baseline, 'src/knowledge.ts')).href) as Promise<LegacyKnowledgeModule>
    ]);
    directory = await mkdtemp(path.join(tmpdir(), 'yed1z-upgrade-fixture-'));
    const originalState = path.join(directory, 'baseline'), backupState = path.join(directory, 'offline-backup'), upgradedState = path.join(directory, 'candidate'), restoredState = path.join(directory, 'restored-baseline');
    stage = 'seed_baseline';
    const legacy = new LegacyStore(originalState); opened.add(legacy);
    const knowledge = new LegacyKnowledge(legacy), owner = legacy.createUser('Synthetic operator', 'operator'), colleague = legacy.createUser('Synthetic viewer', 'viewer');
    const stamp = now(), session = legacy.session(owner.user), secret = 'fixture-only-' + randomBytes(32).toString('hex');
    let project = legacy.put<Project>('project', { id: 'fixture-project', ownerId: owner.user.id, memberIds: [colleague.user.id], name: 'Synthetic migration project', description: '', routes: { primary: 'fixture-model' }, verifyRecipeIds: [], createdAt: stamp, updatedAt: stamp });
    legacy.put<Provider>('provider', { id: 'fixture-provider', ownerId: owner.user.id, label: 'Uncontacted fixture', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1', enabled: true, nodeIds: [], resourceGroupIds: [], createdAt: stamp });
    legacy.put<Account>('account', { id: 'fixture-account', ownerId: owner.user.id, providerId: 'fixture-provider', label: 'Synthetic account', shared: false, hasSecret: true, status: 'ready' });
    legacy.put<ModelRoute>('model', { id: 'fixture-model', accountId: 'fixture-account', providerId: 'fixture-provider', model: 'synthetic', label: 'Synthetic model', enabled: true, capabilities: ['chat'], contextWindow: 8192, nodeIds: [], resourceGroupIds: [] });
    legacy.setSecret('fixture-account', secret);
    const conversation = legacy.put<Conversation>('conversation', { id: 'fixture-conversation', ownerId: owner.user.id, projectId: project.id, title: 'Synthetic completed conversation', createdAt: stamp, updatedAt: stamp,
        messages: [{ id: 'fixture-user', role: 'user', text: 'Keep the previous RC unchanged.', status: 'complete', createdAt: stamp }, { id: 'fixture-assistant', role: 'assistant', text: 'Synthetic observed result.', status: 'complete', createdAt: stamp }] });
    legacy.put<Conversation>('conversation', { ...conversation, id: 'fixture-pending-conversation', title: 'Synthetic interrupted conversation', messages: [
        { id: 'pending-user', role: 'user', text: 'Pending synthetic request.', status: 'complete', runId: 'fixture-pending-run', createdAt: stamp },
        { id: 'pending-assistant', role: 'assistant', text: 'Partial synthetic response.', status: 'streaming', runId: 'fixture-pending-run', createdAt: stamp }
    ] });
    legacy.put('run', seedRun(owner.user.id, conversation.id));
    legacy.put('run', seedRun(owner.user.id, 'fixture-pending-conversation', true));
    legacy.put<Evidence & { ownerId: string }>('evidence', { id: 'fixture-evidence', ownerId: owner.user.id, projectId: project.id, runId: 'fixture-completed-run', taskId: 'fixture-completed-run-task', title: 'Synthetic observed evidence', kind: 'test', ok: true, output: 'Fixture only', createdAt: stamp });
    const attachmentText = '# Synthetic handoff\n\nThe cobalt module belongs to this RC.\n';
    const artifact = knowledge.addArtifact(owner.user, project.id, 'synthetic-handoff.md', attachmentText);
    const oldMemoryContent = 'Cobalt originally used the synthetic alpha checklist.';
    const memory = knowledge.addMemory(owner.user, project.id, { title: 'Synthetic workflow', content: oldMemoryContent, kind: 'method', scope: 'project', sourceIds: [artifact.id] });
    knowledge.updateMemory(owner.user, memory.id, { status: 'approved' });
    knowledge.updateMemory(owner.user, memory.id, { content: 'Cobalt now uses the synthetic beta checklist.', status: 'approved' });
    await knowledge.reindex(owner.user, project, 'fixture-encoder', async texts => texts.map(() => [1, 0, 0]), AbortSignal.timeout(1000));
    const profilePath = path.join('accounts', 'fixture-account', 'profile', 'fixture.json'), profileBytes = Buffer.from('{"fixture":true,"authentication":"not-a-real-login"}\n');
    const configBytes = Buffer.from('{"fixture":true,"providers":[],"targets":[],"port":0}\n');
    await mkdir(path.dirname(path.join(originalState, profilePath)), { recursive: true, mode: 0o700 });
    await writeFile(path.join(originalState, profilePath), profileBytes, { mode: 0o600 });
    await writeFile(path.join(originalState, 'config.json'), configBytes, { mode: 0o600 });
    let rc4: RC4Fixture | undefined, previousRC4Modules: Awaited<ReturnType<typeof baselineModules>> | undefined;
    if (['1.0.0-rc.4', '1.0.0-rc.5'].includes(original.version)) {
        previousRC4Modules = await baselineModules(baseline);
        // An RC4 archive missing its advertised modules is a failed gate, never a
        // successful skip. Earlier releases keep their original fixture path.
        rc4 = seedRC4(legacy as Store, previousRC4Modules, project, owner.user, colleague.user, check);
        project = rc4.project;
        baselineInfo.rc4ModuleSha256 = Object.fromEntries(await Promise.all([
            'quota-credit', 'catalog', 'scheduler', 'session-state', 'release-candidates'
        ].map(async name => [name, hash(await readFile(path.join(baseline, 'src', name + '.ts')))])));
    } else {
        for (const name of ['rc4_quota_ledger', 'rc4_release_modules_and_dossiers', 'rc4_picker_routing_cas'])
            checks.push({ stage, name, status: 'not-applicable', reason: 'The selected baseline predates RC4; its RC4-specific persistence API is not assumed or simulated.' });
    }
    // RC2 already has durable context and private UI state. Exercise preservation
    // of existing records, in addition to creating new ones after the upgrade.
    const additiveKinds = ['context-checkpoint', 'context-manifest', 'ui-draft', 'ui-position', 'journey-publication', 'journey-note', 'git-profile', 'git-selection', ...rc4Kinds];
    let previousCheckpointRevision = 0, previousDraftRevision = 0;
    let previousManifest: { id: string; promptDigest: string; assemblerVersion: string } | undefined, gitProfileId: string | undefined;
    let PreviousWorkspaceGit: CompatibleGitConstructor | undefined;
    const gitConfig = { ...defaultConfig(), gitOrigins: ['https://example.invalid'] };
    const noWorkspaceMutation = async () => { throw new Error('Upgrade fixture must never mutate a project workspace.'); };
    if (original.version !== '1.0.0-rc.1') {
        const rc2 = legacy as RC2Store;
        const existing = rc2.refreshConversationCheckpoint(owner.user, conversation.id)!;
        const checkpoint = rc2.saveConversationCheckpoint(owner.user, conversation.id, {
            objective: 'Keep this RC and its previous decisions.', constraints: ['Keep the previous RC unchanged.'], expectedRevision: existing.revision
        });
        previousCheckpointRevision = checkpoint.revision;
        const { compileContext: previousCompileContext } = await import(pathToFileURL(path.join(baseline, 'src/context.ts')).href) as { compileContext: typeof compileContext };
        const previousContext = previousCompileContext({ project, history: conversation.messages, goal: 'Preserve this RC.', instructions: 'Fixture permissions.', memories: [], retrieved: [], checkpoint });
        previousManifest = rc2.recordContextManifest(owner.user, { runId: 'fixture-completed-run', taskId: 'fixture-completed-run-task', routeId: 'fixture-model', report: previousContext.report, messages: previousContext.messages });
        const { SessionState: PreviousSessionState } = await import(pathToFileURL(path.join(baseline, 'src/session-state.ts')).href) as { SessionState: new (store: CompatibleStore) => SessionState };
        const previousSession = previousRC4Modules ? sessionWithCatalog(legacy as Store, previousRC4Modules) : new PreviousSessionState(legacy);
        previousDraftRevision = previousSession.saveDraft(owner.user, project.id, conversation.id, { text: 'Draft before upgrade', attachmentIds: [artifact.id], routeId: 'fixture-model', expectedRevision: 0,
            ...(rc4 ? { routing: rc4.routing } : {}) }).revision;
        if (rc4) verifyPickerCAS(previousSession, rc4, conversation.id, previousDraftRevision, check);
        previousSession.savePosition(owner.user, { projectId: project.id, conversationId: conversation.id, view: 'control' });
        legacy.put('journey-publication', { id: 'jpub_' + conversation.id, ownerId: owner.user.id, projectId: project.id, conversationId: conversation.id, title: 'Existing RC handoff', handoff: 'Keep the beta checklist.' });
        legacy.put('journey-note', { id: 'fixture-note', ownerId: owner.user.id, projectId: project.id, conversationId: conversation.id, authorName: 'Synthetic operator', createdAt: stamp, text: 'Shared module belongs to this RC.' });
        ({ WorkspaceGit: PreviousWorkspaceGit } = await import(pathToFileURL(path.join(baseline, 'src/workspace-git.ts')).href) as { WorkspaceGit: CompatibleGitConstructor });
        const priorGit = new PreviousWorkspaceGit(legacy, gitConfig, noWorkspaceMutation);
        gitProfileId = priorGit.saveProfile(owner.user, { label: 'Inert private Git profile', origin: 'https://example.invalid', username: 'fixture', token: secret }).id;
        priorGit.select(owner.user, project, gitProfileId);
        check(previousCheckpointRevision === 2 && previousDraftRevision === 1, 'baseline_rc2_context_and_draft_created_by_previous_modules');
    }
    const expected: ExpectedState = { user: owner.user, colleague: colleague.user, token: owner.token, session, secret, project, conversation,
        memory: legacy.require<Memory>('memory', memory.id), artifact, attachmentText, oldMemoryContent, profilePath, profileBytes, configBytes,
        masterKeyBytes: await readFile(path.join(originalState, 'master.key')),
        entities: ['user', 'project', 'provider', 'account', 'model', 'conversation', 'run', 'evidence', 'memory', 'artifact', ...additiveKinds].map(kind => ({ kind, values: legacy.all<{ id: string }>(kind).sort((a, b) => a.id.localeCompare(b.id)) })),
        versions: legacy.db.prepare('SELECT id,revision,data FROM memory_versions ORDER BY id,revision').all(),
        chunks: legacy.db.prepare('SELECT id,document,content,model,vector FROM chunks ORDER BY id').all(),
        vectors: legacy.db.prepare('SELECT chunk,encoder,vector FROM knowledge_vectors ORDER BY chunk,encoder').all() };
    await verifyPreserved(legacy, knowledge, expected, true);
    close(legacy);

    stage = 'offline_backup';
    const originalFiles = await inventory(originalState);
    check(!originalFiles.some(file => file.name === 'coordinator.lock'), 'coordinator_closed_before_backup');
    await cp(originalState, backupState, { recursive: true, errorOnExist: true, force: false });
    check(same(await inventory(backupState), originalFiles), 'complete_offline_backup_is_byte_identical');
    backupFiles = originalFiles.length;
    check(originalFiles.some(file => file.name === 'master.key') && originalFiles.some(file => file.name === 'control.sqlite') && originalFiles.some(file => file.name.startsWith('artifacts' + path.sep)) && originalFiles.some(file => file.name === profilePath), 'backup_contains_database_key_blobs_and_profiles');

    stage = 'upgrade_candidate';
    await cp(backupState, upgradedState, { recursive: true, errorOnExist: true, force: false });
    const upgraded = new Store(upgradedState); opened.add(upgraded);
    const upgradedKnowledge = new Knowledge(upgraded);
    await verifyPreserved(upgraded, upgradedKnowledge, expected, true);
    if (rc4) verifyRC4Preserved(upgraded, currentModules, rc4, check, true);
    if (previousManifest) {
        const manifest = upgraded.contextManifests(owner.user, 'fixture-completed-run', { includeMessages: true }).find(item => item.id === previousManifest!.id);
        check(manifest?.assemblerVersion === previousManifest.assemblerVersion && manifest.promptDigest === previousManifest.promptDigest && !!manifest.assembledMessages?.length,
            'existing_versioned_context_manifest_and_prompt_remain_readable');
    }
    if (gitProfileId) {
        const gitState = await new WorkspaceGit(upgraded, gitConfig, noWorkspaceMutation).state(owner.user, project, AbortSignal.timeout(1000));
        check(gitState.selectedProfileId === gitProfileId && gitState.profiles.some(profile => profile.id === gitProfileId && profile.origin === 'https://example.invalid' && profile.hasCredential), 'existing_git_profile_and_selection_usable_after_upgrade');
    }
    recoveredRuns = upgraded.recover();
    if (rc4) recoverRC4Credits(upgraded, currentModules, rc4, check);
    check(recoveredRuns === 1, 'pending_prior_release_run_recovered_once');
    const pending = upgraded.require<Run>('run', 'fixture-pending-run');
    check(pending.status === 'interrupted' && pending.operations?.[0].state === 'uncertain', 'pending_operation_is_quarantined_without_replay');
    check(upgraded.require<Conversation>('conversation', 'fixture-pending-conversation').messages[1].status === 'error', 'partial_response_retained_as_interrupted');
    check(upgraded.listRuns(owner.user).total === expected.entities.find(entity => entity.kind === 'run')!.values.length &&
        upgraded.listEvidence(owner.user).total === expected.entities.find(entity => entity.kind === 'evidence')!.values.length, 'prior_release_history_available_through_pagination');
    check(upgradedKnowledge.source(colleague.user, project.id, memory.id, { revision: 2, sourceHash: hash(oldMemoryContent), historical: true }).content === oldMemoryContent, 'approved_prior_revision_readable_through_history');
    const extractive = upgraded.refreshConversationCheckpoint(owner.user, conversation.id);
    check(extractive?.revision === (previousCheckpointRevision || 1), 'existing_checkpoint_preserved_or_created_from_prior_messages');
    const explicit = upgraded.saveConversationCheckpoint(owner.user, conversation.id, { objective: 'Continue the selected RC.', constraints: ['Keep the previous RC unchanged.'], expectedRevision: extractive.revision });
    check(explicit.revision === extractive.revision + 1, 'checkpoint_revision_is_additive');
    const compiled = compileContext({ project, history: conversation.messages, goal: 'Continue.', instructions: 'Fixture controller permissions.', memories: [], retrieved: [], checkpoint: explicit });
    const manifest = upgraded.recordContextManifest(owner.user, { runId: 'fixture-completed-run', taskId: 'fixture-completed-run-task', routeId: 'fixture-model', report: compiled.report, messages: compiled.messages });
    const state = rc4 ? sessionWithCatalog(upgraded) : new SessionState(upgraded);
    if (rc4) verifyPickerCAS(state, rc4, conversation.id, previousDraftRevision, check);
    const candidatePicker = rc4 ? { ...rc4.routing, optimization: 'fastest' as const, maxWaitMs: 0 } : undefined;
    state.saveDraft(owner.user, project.id, conversation.id, { text: 'Synthetic candidate draft', attachmentIds: [artifact.id], routeId: 'fixture-model', expectedRevision: previousDraftRevision,
        ...(candidatePicker ? { routing: candidatePicker } : {}) });
    if (rc4) verifyPickerCAS(state, rc4, conversation.id, previousDraftRevision + 1, check, candidatePicker);
    state.savePosition(owner.user, { projectId: project.id, conversationId: conversation.id, view: 'control' });
    check(upgraded.contextManifests(owner.user, 'fixture-completed-run')[0].assembledMessages === undefined, 'new_manifest_default_read_does_not_expose_prompt');
    close(upgraded);

    stage = 'restart_candidate';
    const reopened = new Store(upgradedState); opened.add(reopened);
    check(reopened.recover() === 0, 'candidate_restart_does_not_repeat_recovery');
    await verifyPreserved(reopened, new Knowledge(reopened), expected, false);
    if (rc4) {
        verifyRC4Preserved(reopened, currentModules, rc4, check, false);
        recoverRC4Credits(reopened, currentModules, rc4, check);
        verifyPickerCAS(sessionWithCatalog(reopened), rc4, conversation.id, previousDraftRevision + 1, check, candidatePicker);
    }
    check(reopened.conversationCheckpoint(owner.user, conversation.id)?.revision === explicit.revision, 'additive_checkpoint_survives_restart');
    check(reopened.contextManifests(owner.user, 'fixture-completed-run', { includeMessages: true }).some(item => item.id === manifest.id && item.promptDigest === manifest.promptDigest && item.assemblerVersion === 'context-v3'), 'exact_prompt_receipt_survives_restart');
    check(new SessionState(reopened).draft(owner.user, project.id, conversation.id).text === 'Synthetic candidate draft' && new SessionState(reopened).draft(owner.user, project.id, conversation.id).revision === previousDraftRevision + 1, 'draft_and_revision_survive_restart');
    if (gitProfileId) check(reopened.secret(gitProfileId) === secret, 'existing_git_profile_secret_preserved');
    close(reopened);

    stage = 'restore_baseline';
    // Restore into a separate directory. Do not open candidate-mutated state with the baseline
    // and do not copy a live WAL database without its coordinated backup.
    await cp(backupState, restoredState, { recursive: true, errorOnExist: true, force: false });
    check(same(await inventory(restoredState), originalFiles), 'restored_full_state_matches_pre_upgrade_backup');
    const restored = new LegacyStore(restoredState); opened.add(restored);
    await verifyPreserved(restored, new LegacyKnowledge(restored), expected, true);
    if (rc4 && previousRC4Modules) {
        verifyRC4Preserved(restored as Store, previousRC4Modules, rc4, check, true);
        verifyPickerCAS(sessionWithCatalog(restored as Store, previousRC4Modules), rc4, conversation.id, previousDraftRevision, check);
        recoverRC4Credits(restored as Store, previousRC4Modules, rc4, check);
    }
    if (gitProfileId && PreviousWorkspaceGit) {
        const restoredGit = await new PreviousWorkspaceGit(restored, gitConfig, noWorkspaceMutation).state(owner.user, project, AbortSignal.timeout(1000));
        check(restoredGit.selectedProfileId === gitProfileId && restoredGit.profiles.some(profile => profile.id === gitProfileId && profile.hasCredential), 'restored_git_profile_and_selection_usable_by_previous_release');
    }
    check(additiveKinds.every(kind => same(restored.all<{ id: string }>(kind).sort((a, b) => a.id.localeCompare(b.id)), expected.entities.find(entity => entity.kind === kind)!.values)), 'rollback_returns_to_pre_upgrade_context_and_team_state');
    check(restored.require<Run>('run', 'fixture-pending-run').status === 'executing', 'rollback_preserves_original_pre_recovery_snapshot');
    check(restored.recover() === 1 && restored.require<Run>('run', 'fixture-pending-run').operations?.[0].state === 'uncertain', 'restored_prior_release_can_recover_original_pending_work');
    close(restored);
    stage = 'complete';
} catch (error) {
    const code = (error as { code?: unknown })?.code;
    failure = { stage, check: error instanceof CheckFailure ? error.check : 'unexpected_fixture_error',
        ...(typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/u.test(code) ? { code } : {}) };
    process.exitCode = 1;
} finally {
    for (const store of opened) { try { store.close(); } catch { /* Continue disposal of other isolated handles. */ } }
    if (directory) await rm(directory, { recursive: true, force: true });
}
const report = { schema: 2, checkedAt: now(), runtime: process.version, status: failure ? 'failed' : 'passed',
    scope: 'Disposable synthetic state; actual baseline persistence, release, credit and session APIs where applicable; no production server, Git command or external inference',
    reproduction: { command: 'node scripts/verify-upgrade.ts --baseline /path/to/extracted/RC5 --output release/evidence/upgrade.json',
        baselineRequirement: 'Extract an original 1.0.0-rc.1 through 1.0.0-rc.5 source archive into a separate directory. The script reads its modules and writes only disposable fixture state.' },
    baseline: baselineInfo, candidateVersion, backup: { method: 'Complete state-directory copy after Store.close()', files: backupFiles },
    recovery: { legacyPendingRunsRecovered: recoveredRuns, commandsExecuted: 0 }, checks, ...(failure ? { failure } : {}),
    fixtureRemoved: true, limitations: [
        'Validates the seeded prior-release records, not the contents or size of a production database.',
        'Rollback restores the complete pre-upgrade snapshot; changes made after that snapshot are not retained.',
        'Does not certify an in-place downgrade of candidate-mutated state.',
        'RC module receipts, Git object IDs and artifact digests are synthetic metadata; this gate checks their history and access controls, not a real build or Git promotion.',
        'Quota snapshots are synthetic; the gate checks durable reservations and domain accounting, not live provider quota accuracy.',
        'Native profile bytes are inert fixture files; OAuth sessions and real provider authentication were not exercised.',
        'Encrypted credentials, tokens, master-key contents and fixture paths are excluded from this report.'
    ] };
const text = JSON.stringify(report, null, 2) + '\n';
if (options.has('--output')) {
    const output = path.resolve(options.get('--output')!);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, text, { mode: 0o600 });
}
process.stdout.write(text);
