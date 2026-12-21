import { checkTurnDestination } from '../destination-precondition.ts';
import { DEFAULT_REVIEW_CYCLES, MAX_REVIEW_CYCLES } from '../shared/turn-limits.ts';
import type { Application } from '../server.ts';
import type { Artifact, Conversation, Project, RequestedMode, Run, RunSpec, User } from '../contracts.ts';
import { classifyRequest } from '../intent.ts';
import type { IntentClassifier } from '../intent-classifier.ts';
import { routingInput } from '../request-policy.ts';
import { conversationIntentRouting, projectConversationIntentRouting } from '../shared/team-models.ts';
import { assert, integer, object, str, textList } from '../util.ts';
import { editorProposal } from '../workbench-servers.ts';

export async function admitMessage(app: Application, user: User, key: string, b: Record<string, unknown>, options: {
    signal: AbortSignal;
    editorAuthorized: boolean;
    rewrite?: boolean;
    fromBrowser?: boolean;
    onPersist?: (run: Run) => void;
}): Promise<Run> {
    const checkDestination = () => checkTurnDestination(app.store, user, key, b.expectedWorkspace, options.fromBrowser);
    checkDestination();
    // Copies use the append endpoint so even an older coordinator cannot truncate history.
    const asCopy = b.asCopy === true;
    assert(!asCopy || !options.rewrite, 400, 'INVALID', 'Invia la copia come nuovo messaggio.');
    const rewrite = options.rewrite || asCopy ? {
        asCopy,
        messageId: str(b.messageId, 'Messaggio da modificare', 120),
        expectedLastMessageId: str(b.expectedLastMessageId, 'Ultimo messaggio osservato', 120),
        expectedHistoryRevision: integer(b.expectedHistoryRevision, -1, 0, Number.MAX_SAFE_INTEGER - 1)
    } : undefined;
    assert(!rewrite || rewrite.expectedHistoryRevision >= 0, 400, 'INVALID', 'Revisione della conversazione richiesta.');
    assert(b.mode === undefined || b.mode === 'auto' || b.mode === 'chat' || b.mode === 'mission', 400, 'MODE', 'Modalità non valida.');
    assert(b.useSelectedWorkspaceModel === undefined || typeof b.useSelectedWorkspaceModel === 'boolean' &&
        (!b.useSelectedWorkspaceModel || b.routeId), 400, 'MODEL_REQUIRED', 'Scegli un modello per lavorare nel workspace.');
    assert(b.webSearch === undefined || typeof b.webSearch === 'boolean', 400, 'INVALID', 'Scelta di ricerca web non valida.');
    const background = b.background === undefined ? undefined : object(b.background);
    assert(b.reasoningEffort === undefined || typeof b.reasoningEffort === 'string' && b.routeId,
        400, 'REASONING', 'Scegli un modello per impostarne il livello di ragionamento.');
    const p = b.permissions === undefined ? {} : object(b.permissions);
    const workspaceIsolation = b.workspaceIsolation;
    assert(workspaceIsolation === undefined || workspaceIsolation === 'shared' || workspaceIsolation === 'git-worktree', 400, 'INVALID', 'Modalità workspace non valida.');
    for (const field of ['write', 'commands', 'deploy'])
        assert(p[field] === undefined || typeof p[field] === 'boolean', 400, 'INVALID', 'Permesso non valido.');
    const mode = (b.mode ?? 'auto') as RequestedMode;
    const mediaModelId = b.mediaModelId === undefined ? undefined : str(b.mediaModelId, 'Generatore', 120);
    const generators = app.catalog.media?.models(user) ?? [];
    const media = generators.find(model=>model.id===mediaModelId)?.types ?? generators.length>0;
    const original = rewrite && app.store.own<Conversation>(user, 'conversation', key).messages.find(message => message.id === rewrite.messageId);
    const attachmentIds = b.attachmentIds === undefined
        ? (original ? original.attachmentIds?.filter(key => app.store.get<Artifact>('artifact', key)) ?? [] : [])
        : textList(b.attachmentIds, 12);
    let editorScope: { targetId?: string; workspace?: string; proof?: RunSpec['editorWorkspace'] } | undefined;
    if (b.editorScope !== undefined || app.store.get<Project>('project',app.store.own<Conversation>(user,'conversation',key).projectId)?.editorFolder) {
        assert(typeof b.text === 'string', 400, 'INVALID', 'Messaggio non valido.');
        const conversation = app.store.own<Conversation>(user, 'conversation', key);
        const project = app.store.projectFor(user, conversation.projectId);
        const webHistory = rewrite && !rewrite.asCopy
            ? conversation.messages.slice(0, Math.max(0, conversation.messages.findIndex(message => message.id === rewrite.messageId)))
            : conversation.messages;
        // A connected editor declares its destination for every turn. Validate that
        // declaration before allowing the common action registry, independently of
        // the words in the message; the declaration itself grants no authority.
        const editorSession = !!project.editorFolder && !project.targetId && b.editorScope != null;
        const intent = classifyRequest(b.text, { mode, media, attachmentCount: attachmentIds.length, explicitModel: !!b.routeId,
            webSearch: b.webSearch, webHistory, workspaceTools: editorSession && options.editorAuthorized });
        const needsExecution = intent.mode === 'mission' || !!intent.terminal || !!intent.workspaceInspection || editorSession && !intent.service;
        if (project.editorFolder && !project.targetId) {
            if (needsExecution) {
                const proof = b.editorScope ? object(b.editorScope) : undefined;
                assert(options.editorAuthorized,403,'EDITOR_ACCESS','Invia il lavoro dalla finestra di VS Code collegata.');
                if (options.onPersist && proof) {
                    const scope = app.editorWorkspaces.scope(user, project, str(proof.sessionId, 'Sessione editor'),conversation.editorChatFolder,proof.automaticTurn);
                    assert(scope.proof?.path === proof.path && scope.proof?.directoryIdentity === proof.directoryIdentity,
                        409, 'WORKSPACE_CHANGED', 'La cartella scelta in VS Code è cambiata.');
                    editorScope = scope;
                } else editorScope = app.editorWorkspaces.launch(user,project,proof,conversation.editorChatFolder);
            }
        } else if (!project.serverId && !conversation.serverScope && !intent.service && b.editorScope !== undefined) {
            const editor = b.editorScope === null ? undefined : editorProposal(b.editorScope);
            editorScope = {};
            if (editor) {
                const destination = await app.workbench.editorExecution(user, project, editor, AbortSignal.timeout(12000), intent.mode === 'mission')
                    .catch(error => { if (needsExecution) throw error; });
                if (destination) editorScope = destination;
            }
            assert(!needsExecution || editorScope.proof, 409, 'EDITOR_WORKSPACE_REQUIRED',
                'VS Code deve avere un workspace attendibile aperto su una macchina con runner autorizzato.');
        }
    }
    const routing = b.routing === undefined ? undefined : routingInput(user, app.catalog, b.routing);
    let classifierWorkload: Awaited<ReturnType<IntentClassifier['classify']>>;
    if (app.config.intentClassifier && !b.routeId && typeof b.text === 'string') {
        const conversation = app.store.own<Conversation>(user, 'conversation', key);
        const project = app.store.projectFor(user, conversation.projectId);
        const auto = routing?.strategy !== 'pinned' && (routing?.intentRouting ?? conversationIntentRouting(conversation,
            projectConversationIntentRouting(project.routing, Boolean(app.config.defaultConversationModel))));
        const intent = classifyRequest(b.text, { mode, media, attachmentCount: attachmentIds.length, workspaceTools: !!editorScope?.proof });
        const smart=routing?.intelligent ?? conversation.intelligence ?? user.intelligence ?? project.routing?.intelligent;
        if (smart?.preference!=='local-only' && auto && !intent.service && intent.terminal?.kind !== 'trash' && user.role !== 'viewer' && (intent.mode === 'chat' || ['admin', 'operator'].includes(user.role))) {
            classifierWorkload = await app.intentClassifier.classify(b.text, intent.mode === 'mission', options.signal);
        }
    }
    options.signal.throwIfAborted();
    checkDestination();
    if (!options.onPersist) app.followups.assertEmpty(user, key);
    return app.orchestrator.start(app.store.require<User>('user',user.id), key, {
        onPersist: options.onPersist,
        text: b.text,
        routeId: b.routeId ? str(b.routeId, 'Modello') : undefined,
        mode,
        routing, classifierWorkload,
        attachmentIds,
        permissions: p, fullAccessGrantId:b.fullAccessGrantId,
        maxIterations: integer(b.maxIterations, DEFAULT_REVIEW_CYCLES, 1, MAX_REVIEW_CYCLES),
        maxParallel: b.maxParallel === undefined ? undefined : integer(b.maxParallel, 3, 1, 16),
        parentRunId: b.parentRunId === undefined ? undefined : str(b.parentRunId, 'Missione di origine', 120),
        workspaceIsolation,
        editorScope,
        webSearch: b.webSearch,
        mediaModelId,
        reasoningEffort: b.reasoningEffort,
        useSelectedWorkspaceModel: b.useSelectedWorkspaceModel === true,
        background: background && {durationMinutes:integer(background.durationMinutes, 60, 15, 480),
            acceptanceCriteria:str(background.acceptanceCriteria, 'Criteri di completamento', 12000)},
        rewrite
    });
}
