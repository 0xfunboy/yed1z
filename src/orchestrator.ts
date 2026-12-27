import { approvalLevel, approvalWorkspace, bindFullAccess, nativeServerTurn, projectCommand, turnLevel, unattendedCommandTurn } from './full-access.ts';
import { turnAttachments } from './attachment-scope.ts';
import { resumeChat, recordedTerminal, type ResumeOptions } from './orchestration/chat-resume.ts';
import { chatLimits } from './orchestration/chat-budget.ts';
import { chatAttachmentVisible, MAX_BINARY_ATTACHMENT_BYTES } from './shared/attachment-formats.ts';
import {validateDiffAttachment} from './turn-evidence.ts';
import { isFileObservation } from './execution/file-changes.ts';
import { executeWorkerBatch, integrateCompletedWriters, readyWorkerBatch } from './orchestration/task-dispatch.ts';
import { validateAndRepairPlan } from './orchestration/plan-repair.ts';
import { admitTaskCalls, remainingTaskSlots, taskPage, taskMessages, delegateTask, sendTaskMessage, cancelTaskBranch } from './orchestration/team-runtime.ts';
import { effectiveTaskRole, projectTeamProfile, runTeamProfile } from './team-profile.ts';
import { DEFAULT_REVIEW_CYCLES, MAX_REVIEW_CYCLES } from './shared/turn-limits.ts';
import { provisionalTitle, requestTitle } from './shared/conversation-title.ts';
import { assertRunAccess } from './run-access.ts';
import { presentRun } from './run-presentation.ts';
import { executeAgent } from './orchestration/agent-execution.ts';
import { chatModelAnswer } from './orchestration/chat-models.ts';
import { citesOpenedDocumentation, type NativeWebLookup } from './orchestration/route-web-research.ts';
import { parseReview } from './orchestration/structured-output.ts';
export { parsePlan, parseReview } from './orchestration/structured-output.ts';
import { uncertainCodes, LOCAL_QUEUE_MS, LONG_CHAT_HTTP_MS } from './orchestration/policy.ts';
import { assertRunAuthority, currentActor } from './orchestration/authority.ts';
import { availableTaskModels, offeredTaskModels, taskAccountSelection } from './task-model-pool.ts';
import { accountsForModel, personalModelId, personalProjectModels, validateModelSelection } from './model-accounts.ts';
import { validateReasoningSelection } from './model-reasoning.ts';
import { saveRunWithNotice } from './delivery-notices.ts';
import { assertCurrentJourneyInputs } from './project-journey.ts';
import { assertCurrentGitIdentity } from './git-identity.ts';
import type { Account, AgentTask, Approval, Artifact, ChatMessage, Conversation, ConversationRewrite, Evidence, Metrics, ModelRoute, Project, Provider, Run, RunCheckpoint, RunOperation, RunSpec, TaskAttempt, User, RequestedMode, RoutingPreferencesInput } from './contracts.ts';
import type { Config } from './config.ts';
import { Catalog } from './catalog.ts';
import { Store } from './store.ts';
import { Knowledge } from './knowledge.ts';
import { workspaceEffects, assertWorkspaceNotQuarantined, canonicalWorkspaceResource, WorkspaceQuarantinedError } from './resource-quarantine.ts';
import { editorTargetId, type EditorWorkspaces } from './editor-workspaces.ts';
import { Scheduler } from './scheduler.ts';
import { compatibleModelProfile, RouteRouter } from './routing.ts';
import { conversationMessageChars } from './message-limits.ts';
import { conversationLookup } from './orchestration/workspace-observation.ts';
import { asksForToolInventory } from './shared/workspace-lookup.ts';
import { canVerifyWorkspacePaths, classifyRequest, requestsSoftwareDelivery, requestsWorkspaceChange, simpleDirectoryRequest, type ServiceIntent } from './intent.ts';
import { terminalFollowup } from './shared/terminal-request.ts';
import { isNativeWebProvider, publicResearchQuery, webSearchRequest, type WebResearch } from './shared/web-research.ts';
import { searchWeb } from './web-search.ts';
import { conversationIntentRouting, matchesConfiguredModel, projectConversationIntentRouting, teamWorkload, type TeamWorkload } from './shared/team-models.ts';
import { localInferenceSource } from './inference-sources.ts';
import { usesSubscriptionQuota } from './account-routing-policy.ts';
import { ATTACHMENT_IMAGE_TOKENS,estimateTokens } from './context.ts';
import { balancedTeam, projectDefaults } from './balanced-team.ts';
import { handover } from './orchestration/chat-handover.ts';
import { taskStep, settleStep } from './orchestration/task-timeline.ts';
import { defaultIntelligence } from './shared/intelligent.ts';
import { chooseTeamRoute } from './team-routing.ts';
import { routingPreferences } from './request-policy.ts';
import { complete } from './adapters/index.ts';
import { serialDeliveryPlan } from './adapters/planner-policy.ts';
import type { InferenceRequest, InferenceResult, ToolCall } from './adapters/types.ts';
import { acquireWorkspace, editorNativeAvailable, execute, recipeDigest } from './execution/index.ts';
import type { ExecutionApproval, ExecutionResult, ExecutionTarget, WorkspaceRevision } from './execution/types.ts';
import { CHAT_APPROVAL_MS, type ApprovalWindow } from './execution/approval-window.ts';
import { candidateBill, reviewEvidence } from './release-candidates.ts';
import { sha256 } from './execution/workspace.ts';
import { candidateOutput, deliveryAnswer, type DeliveredFiles, type OutputFile } from './delivery.ts';
import { createCandidate, ensureWorktree, identifyWorktree, inspectReleaseTree, inspectWorktreeEffect, promoteCandidate, promotedSource, removeWorktree } from './orchestration/worktree-runtime.ts';
import { AppError, assert, id, now, safeError, str } from './util.ts';
import type { WorkbenchServers } from './workbench-servers.ts';
import { executeWorkspaceTerminal, resolveTerminalRequest } from './orchestration/workspace-terminal.ts';
import type { EditorExecutionScope, WorkbenchEntryIdentity } from './workbench-types.ts';
import { coordinatorDownloads } from './execution/download.ts';
import { inspectStoppedCommand, inspectStoppedDownload, needsOperationCheck } from './orchestration/operation-recovery.ts';
const terminal = new Set<Run['status']>(['succeeded', 'failed', 'cancelled']);
function reconciliationError(error:unknown):never {
    const code=(error as NodeJS.ErrnoException)?.code;
    const message=code==='RUNNER_STILL_RUNNING' ? 'L’esecutore è ancora attivo. Attendi che termini prima di verificare.' :
        code==='RUNNER_RECEIPT_STATE' ? 'L’esito indicato è in conflitto con la ricevuta del server.' :
        code==='RUNNER_NOT_FOUND' ? 'Ricevuta assente sul server originale. Controlla la destinazione.' :
        'Il server non ha confermato la verifica. L’operazione resta protetta. Puoi proseguire con attività indipendenti.';
    throw new AppError(409,'REMOTE_RECONCILIATION',message);
}
const legacyRequestTitle = (text: string) => text.replace(/\s+/gu, ' ').trim().slice(0, 200).replace(/[\uD800-\uDBFF]$/u, '');
// Request the search, optionally repair its format, then answer with the result.
interface Active {
    run: Run;
    controller: AbortController;
    requested?: 'pause' | 'cancel';
    extendChatDeadline?: (working?: boolean, requestTimeoutMs?: number) => void;
    deadlineAt?: number;
    promise: Promise<void>;
}
interface TaskControl {
    initialAdmission?: AbortController;
    controller: AbortController;
    requested?: 'pause' | 'cancel';
}
export type Completion = (request: InferenceRequest) => Promise<InferenceResult>;
export class Orchestrator {
    takeGuidance?: (run: Run) => NonNullable<Run['guidance']>[number] | undefined;
    onTurnSettled?: (run: Run) => void;
    store: Store;
    knowledge: Knowledge;
    catalog: Catalog;
    config: Config;
    scheduler: Scheduler;
    completion: Completion;
    private readonly webSearch: typeof searchWeb;
    private readonly pendingResearch = new Map<string,Promise<WebResearch>>();
    private readonly engineReady: (providerId: string) => boolean;
    private readonly editorWorkspaces?: EditorWorkspaces;
    readonly workbench: WorkbenchServers;
    active = new Map<string, Active>();
    approvalWaiters = new Map<string, (approved: boolean) => void>();
    outputReservations = new Map<string, number>();
    taskControls = new Map<string, TaskControl>();
    taskWakeups = new Map<string, Set<() => void>>();
    private teamProfileChanged = (event: {type: string; projectId?: string}) => {
        if (event.type !== 'team.profile_updated') return;
        for (const active of this.active.values()) if (active.run.projectId === event.projectId) {
            for (const task of active.run.tasks) {
                const control = this.taskControls.get(task.id);
                if (!control || !task.roleDefinition) continue;
                try {
                    const current = effectiveTaskRole(this.store, active.run, task)!;
                    assert(task.roleDefinition.tools.every(tool => current.tools.includes(tool)) &&
                        (!task.roleDefinition.modelRouteIds.length || current.modelRouteIds.length > 0),
                        409, 'TEAM_ROLE_REVOKED', 'Il profilo ha revocato una capacità del task in corso.');
                    const assigned = task.operatorModel ?? task.plannerModel;
                    if (assigned) assert(availableTaskModels(this.catalog, this.store.require<User>('user', active.run.ownerId), active.run)
                        .some(choice => choice.key === assigned.key && choice.roleId === task.roleId),
                        409, 'TEAM_ROLE_REVOKED', 'Il modello del task in corso è stato rimosso dal profilo.');
                } catch (error) {
                    // Native execution is cancelled as a whole; if completion
                    // cannot be confirmed its existing journal quarantines it.
                    control.controller.abort(error);
                }
            }
        }
    };
    constructor(options: {
        store: Store;
        knowledge: Knowledge;
        catalog: Catalog;
        config: Config;
        scheduler: Scheduler;
        engineReady: (providerId: string) => boolean;
        editorWorkspaces?: EditorWorkspaces;
        workbench: WorkbenchServers;
        complete?: Completion;
        webSearch?: typeof searchWeb;
    }) { this.workbench = options.workbench; this.store = options.store; this.knowledge = options.knowledge; this.catalog = options.catalog; this.config = options.config; this.scheduler = options.scheduler; this.editorWorkspaces = options.editorWorkspaces; this.engineReady = options.engineReady; this.completion = options.complete ?? complete; this.webSearch = options.webSearch ?? searchWeb; this.store.events.on('event',this.teamProfileChanged); }
    emit(run: Run, type: string, text?: string, data?: Record<string, unknown>, taskId?: string): void { this.store.emit({ ownerId: run.ownerId, projectId: run.projectId, runId: run.id, taskId, type, text, data }); }
    ephemeral(run: Run, type: string, data: Record<string, unknown>, taskId?: string): void { this.store.events.emit('event', { id: 0, ownerId: run.ownerId, projectId: run.projectId, runId: run.id, taskId, type, data, createdAt: now() }); }
    save(run: Run): void { run.updatedAt = new Date(Math.max(Date.now(), Date.parse(run.updatedAt) + 1)).toISOString(); saveRunWithNotice(this.store, run); this.emit(run, 'run.updated', run.phase, { status: run.status }); if (!this.active.has(run.id)) this.onTurnSettled?.(run); }
    resumeBackgroundMissions(): void {
        const time=Date.now();
        for (const run of this.store.backgroundMissionsReady(new Date(time).toISOString())) {
            if (this.active.has(run.id) || !run.background) continue;
            if (this.active.size >= 32) break;
            if ([...this.active.values()].filter(activity => activity.run.ownerId === run.ownerId).length >= 4) continue;
            try {
                assert(Date.parse(run.background.deadlineAt)>time,409,'MISSION_DEADLINE','Durata della missione terminata.');
                if (run.operations?.some(operation => operation.state === 'uncertain')) throw new AppError(409, 'RECONCILIATION_REQUIRED', 'Riconcilia gli effetti incerti prima di riprendere.');
                this.assertExecutionAuthority(run);
                this.control(this.store.require<User>('user',run.ownerId),run.id,'resume');
            } catch (error) {
                delete run.background.restartPending;
                delete run.background.retryAt;
                if (error instanceof AppError && error.code==='MISSION_DEADLINE') {
                    run.errorCode=error.code;
                    if (!run.operations?.some(operation=>operation.state==='uncertain')) run.status='failed';
                    for (const a of this.store.all<Approval>('approval')) if (a.runId===run.id && a.parkedOperationDigest && !a.consumedByOperationId) this.expireParkedApproval(a);
                }
                run.phase = safeError(error);
                this.save(run);
            }
        }
    }
    start(user: User, conversationId: string, input: {
        onPersist?: (run: Run) => void;
        text: unknown;
        routeId?: string;
        mode?: RequestedMode;
        routing?: RoutingPreferencesInput;
        attachmentIds?: string[];
        permissions?: Partial<Run['permissions']>;
        fullAccessGrantId?: unknown;
        maxIterations?: number;
        maxParallel?: number;
        parentRunId?: string;
        workspaceIsolation?: Project['workspaceIsolation'];
        useSelectedWorkspaceModel?: boolean;
        editorScope?: EditorExecutionScope;
        classifierWorkload?: TeamWorkload;
        rewrite?: ConversationRewrite;
        webSearch?: boolean;
        mediaModelId?: string;
        reasoningEffort?: unknown;
        background?: { durationMinutes: number; acceptanceCriteria: string };
    }): Run {
        assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Il profilo lettore non può avviare task.');
        const conversation = this.store.own<Conversation>(user, 'conversation', conversationId);
        const attachments = turnAttachments(this.store, user, conversation, input.attachmentIds ?? [], true);
        const rewrite = input.rewrite;
        let replaced: ChatMessage[] | undefined;
        let omittedAttachmentIds: string[] | undefined;
        if (rewrite) {
            assert((conversation.historyRevision ?? 0) === rewrite.expectedHistoryRevision && conversation.messages.at(-1)?.id === rewrite.expectedLastMessageId,
                409, 'CONVERSATION_CHANGED', 'La conversazione è cambiata. Aggiornala prima di sostituire i messaggi.');
            const index = conversation.messages.findIndex(message => message.id === rewrite.messageId && message.role === 'user');
            assert(index >= 0, 404, 'MESSAGE', 'Richiesta da modificare non trovata.');
            const original = conversation.messages[index]!;
            const originalRun = original.runId && this.store.get<Run>('run', original.runId);
            assert(!originalRun || originalRun.ownerId === user.id && (!originalRun.sourceMessageId || originalRun.sourceMessageId === original.id),
                409, 'MESSAGE_EDIT', 'Puoi modificare una richiesta iniziale. Le indicazioni date a una missione fanno parte del suo storico.');
            // A closed turn can still own an uncertain receipt. Keep it visible,
            // without preventing edits to later requests or an explicit new copy.
            const unsettled = this.store.unsettledConversationRunIds(conversation).map(key => this.store.require<Run>('run',key));
            assert(![...this.active.values()].some(activity => activity.run.conversationId === conversationId)
                && !conversation.messages.some(message => message.status === 'streaming')
                && unsettled.every(prior => prior.operations?.some(op => op.state === 'uncertain')
                    && !prior.operations.some(op => ['dispatched','awaiting_approval','running'].includes(op.state))
                    && (terminal.has(prior.status) || prior.mode === 'chat' && ['interrupted','paused'].includes(prior.status))),
                409, 'ACTIVE_RUN', 'Concludi le attività aperte prima di modificare la conversazione.');
            const affected = new Set(conversation.messages.slice(index).map(item => item.runId));
            assert(rewrite.asCopy || unsettled.every(prior => terminal.has(prior.status) && !affected.has(prior.id)),
                409, 'EDIT_PRESERVE_HISTORY', 'Una verifica è ancora aperta. Invia la modifica come nuovo messaggio per conservare lo storico.');
            // Validate before replacing the transcript. A direct API call must respect
            // the same library as the picker, including files inherited by a branch.
            const referenced = new Set(conversation.messages.flatMap(message => message.attachmentIds ?? []));
            assert(attachments.every(file => chatAttachmentVisible(file,conversationId,referenced)),
                409, 'ATTACHMENT_SCOPE', 'Scegli un allegato di questa chat o un documento del progetto.');
            const images = attachments.filter(file => file.encoding === 'base64' && file.mime.startsWith('image/'));
            assert(images.reduce((sum,file) => sum + file.bytes,0) <= MAX_BINARY_ATTACHMENT_BYTES,
                413, 'ATTACHMENT_IMAGE_SIZE', 'Le immagini del turno superano complessivamente 5 MiB. Riduci il numero o la dimensione delle immagini.');
            // Carry removals across successive edits of this request, not unrelated turns.
            const previousOmissions = originalRun ? originalRun.spec?.omittedAttachmentIds : undefined;
            omittedAttachmentIds = [...new Set([...(previousOmissions ?? []),...(original.attachmentIds ?? [])])]
                .filter(key => !input.attachmentIds?.includes(key) && this.store.get<Artifact>('artifact',key));
            if (!rewrite.asCopy) {
                replaced = conversation.messages.splice(index);
                conversation.historyRevision = rewrite.expectedHistoryRevision + 1;
                if (index === 0 && conversation.automaticTitle === undefined && conversation.title === legacyRequestTitle(original.text)) {
                    conversation.automaticTitle = true;
                }
            }
        }
        const baseProject = this.store.projectFor(user,conversation.projectId);
        const fullAccess=bindFullAccess(this.store,user,conversation,baseProject,input.fullAccessGrantId);
        assert(!fullAccess || !input.permissions?.deploy,403,'FULL_ACCESS_RELEASE','Il rilascio richiede una conferma separata.');
        const storedProject = this.workbench.conversationProject(user,baseProject,conversation.serverScope);
        if (this.catalog.retiredRoute(conversation.routeId)) {
            delete conversation.routeId;
            delete conversation.accountSelection;
            conversation.intentRouting = true;
        }
        const editor = storedProject.serverId || conversation.serverScope ? undefined : input.editorScope;
        const editorRoot = editor?.proof?.windowRoot === true;
        if (editorRoot && storedProject.targetId) assert(editor.targetId===storedProject.targetId,
            409,'WORKSPACE_CHANGED','La finestra di VS Code è collegata a un altro server.');
        const restrictedCommands = editorRoot || !!editor?.proof?.sessionId;
        const automaticTurn = editor?.proof?.automaticTurn;
        if (automaticTurn !== undefined) {
            assert(editorRoot && editor?.proof?.sessionId && input.permissions?.commands === true &&
                storedProject.ownerId===user.id && ['admin','operator'].includes(user.role) && !input.background,
                409,'EDITOR_AUTOMATIC','La modalità automatica richiede il titolare e una sessione locale attiva.');
        }
        const boundedWorkspace = restrictedCommands || !!conversation.serverScope || !!storedProject.serverId;
        const models = this.catalog.models(user).filter(model => {
            if (!boundedWorkspace) return true;
            const provider = this.store.get<Provider>('provider', model.providerId);
            if (!provider || !['antigravity', 'codex'].includes(provider.kind)) return true;
            const account = this.store.get<Account>('account', model.accountId);
            return !!account && this.catalog.isolatedConversationRoute(provider, account);
        });
        let defaultRouting = personalProjectModels(this.catalog, user, storedProject, models).routing;
        const personalSavedRoute = conversation.routeId ? personalModelId(this.catalog, conversation.routeId, models) : undefined;
        const inheritsTeamPolicy = !!this.config.defaultConversationModel && conversation.intentRouting === true;
        if (conversation.accountSelection && !inheritsTeamPolicy && (!input.routeId || input.routeId === conversation.routeId || input.routeId === personalSavedRoute)) {
            defaultRouting = conversation.accountSelection === 'pinned'
                ? {strategy:'pinned', fallbackRouteIds:[], waitOnly:conversation.waitOnly}
                : {...storedProject.routing, intelligent:undefined, strategy:'auto', accountSelection:'same-model', fallbackRouteIds:[]};
        }
        // Resolve partial overrides once. Role projection, saved model selection
        // and execution must use the same policy; explicit route IDs stay intact.
        const resolvedRouting = routingPreferences(user, this.catalog, input.routing, defaultRouting);
        const selectedProject = personalProjectModels(this.catalog, user, storedProject, models, resolvedRouting);
        if (editor?.proof && !editorRoot) assert(storedProject.targetId === editor.targetId && storedProject.workspace === editor.workspace,
            409, 'WORKSPACE_CHANGED', 'La destinazione del progetto è cambiata.');
        let project: Project = editor && (editorRoot || !editor.proof) ? {
            ...selectedProject, targetId: editorRoot ? editor.targetId : undefined, workspace: editorRoot ? editor.workspace : undefined,
            workspaceIsolation: editorRoot ? 'shared' : undefined,
            verifyRecipeIds: [], deploymentRecipeId: undefined, releaseProfile: undefined,
            routes: editorRoot ? Object.fromEntries(Object.entries(selectedProject.routes).filter(([, id]) => models.some(model => model.id === id))) : selectedProject.routes
        } : selectedProject;
        if (fullAccess && storedProject.targetId) assert(project.targetId===storedProject.targetId &&
            project.workspace===storedProject.workspace,409,'WORKSPACE_CHANGED',
            'La cartella di VS Code è diversa da quella autorizzata per Full Access. Verifica la destinazione della chat.');
        const familyRequested = resolvedRouting.accountSelection === 'same-model';
        const savedRoute = boundedWorkspace && !models.some(model => model.id === conversation.routeId) ? undefined : conversation.routeId;
        const savedRouteId = savedRoute && familyRequested ? personalModelId(this.catalog, savedRoute, models) : savedRoute;
        const manualRouteId = input.routeId || savedRouteId || project.routes.primary || '';
        const manualRoute = models.find(model => model.id === manualRouteId);
        const intentRouting = !input.routeId && input.routing?.strategy !== 'pinned' &&
            (input.routing?.intentRouting ?? conversationIntentRouting(conversation,
                projectConversationIntentRouting(resolvedRouting, Boolean(this.config.defaultConversationModel))) ?? false);
        const inherited = conversation.intelligence ?? user.intelligence;
        // A saved explicit model/account always wins over a rollout default.
        if (intentRouting && !resolvedRouting.intelligent && resolvedRouting.strategy==='auto' &&
            !resolvedRouting.accountSelection && !input.routing?.fallbackRouteIds?.length &&
            (inherited || !!this.config.defaultConversationModel && !input.routing && !defaultRouting?.fallbackRouteIds?.length))
            resolvedRouting.intelligent=inherited ?? defaultIntelligence();
        const smart=resolvedRouting.intelligent;
        const localOnly=(smart ?? inherited)?.preference==='local-only';
        const allowedModels = localOnly ? models.filter(model=>localInferenceSource(this.store.require<Provider>('provider',model.providerId))) : models;
        const text = str(input.text, 'Messaggio', conversationMessageChars(intentRouting ? undefined : manualRoute));
        const workspaceAvailable = !!project.targetId && (!!project.serverId || !!editor?.proof);
        let workspaceActionRestriction: RunSpec['workspaceActionRestriction'];
        if (workspaceAvailable) {
            if (!['admin','operator'].includes(user.role)) workspaceActionRestriction = 'untrusted-role';
            else if (project.serverId) {
                try { this.workbench.assertDestination(user,project.serverId,project.targetId,
                    conversation.serverScope?.path ?? project.serverDirectory?.path,true); }
                catch (error) {
                    if (!(error instanceof AppError) || error.code !== 'WORKSPACE_OVERLAP') throw error;
                    workspaceActionRestriction = 'private-descendants';
                }
            }
        }
        const generators = this.catalog.media?.models(user) ?? [];
        const selectedGenerator = generators.find(model => model.id === input.mediaModelId);
        if (input.mediaModelId !== undefined) assert(selectedGenerator,
            409, 'MEDIA_MODEL', 'Il generatore scelto non è più disponibile. Controlla la selezione del turno.');
        const intent = classifyRequest(text, { mode: input.mode, media: selectedGenerator?.types ?? generators.length > 0, attachmentCount: input.attachmentIds?.length, explicitModel: !!input.routeId,
            webSearch: input.webSearch, webHistory: conversation.messages, serverConversation:storedProject.serverConversationHome,
            workspaceTools:workspaceAvailable && !workspaceActionRestriction });
        assert(!input.mediaModelId || intent.mode === 'chat', 400, 'MEDIA_MODE', 'La scelta del generatore è disponibile nella chat diretta.');
        if (storedProject.serverId && (storedProject.serverConversationHome || intent.mode === 'mission' || intent.terminal || intent.workspaceInspection))
            this.workbench.assertDestination(user,storedProject.serverId,project.targetId,conversation.serverScope?.path ?? project.serverDirectory?.path,
                !storedProject.serverConversationHome || intent.mode === 'mission' || !!intent.terminal && intent.terminal.kind !== 'inspect');
        if (intent.terminal && intent.terminal.kind !== 'inspect') {
            const actor = currentActor(this.store, user.id, {projectId:project.id,trustedExecution:true});
            if (intent.terminal.kind === 'trash') assert(actor.role === 'admin' || storedProject.ownerId === actor.id,
                403,'PROJECT_OWNER','Il cestino è disponibile al proprietario del progetto e agli amministratori.');
        }
        if (intent.terminal) assert(project.targetId, 409, 'TERMINAL_WORKSPACE', 'Collega la cartella di lavoro prima di usare il terminale.');
        let terminalRequest: RunSpec['terminal'];
        if(intent.terminal) {
            const target=this.target({...project,editorSessionId:editor?.proof?.sessionId,editorChatFolder:conversation.editorChatFolder});
            try { terminalRequest=resolveTerminalRequest(intent.terminal,target,project,restrictedCommands); }
            catch(error) {
                // A missing recipe is not a missing tool. Route the original
                // request through structured proposals; never parse prose into
                // executable argv or bypass the new command's approval.
                const mayPropose=workspaceAvailable && !workspaceActionRestriction && ['admin','operator'].includes(user.role) &&
                    (target.kind!=='editor' || target.commandSandbox==='linux-bwrap-v1' || editorNativeAvailable(target));
                if(!(error instanceof AppError) || error.code!=='TERMINAL_COMMAND_UNAVAILABLE' || intent.terminal.kind!=='recipe' || !mayPropose)throw error;
            }
        }
        const trash = terminalRequest?.kind === 'trash';
        const lookup = input.webSearch !== true && !intent.service && !intent.mediaRequest && intent.mode==='chat' ?
            conversationLookup(this.store,project,conversation,text) : undefined;
        if (lookup) intent.kind = 'work';
        const workspaceInspection = lookup ? true : intent.workspaceInspection;
        const serverReadTools = intent.mode === 'chat' && !!project.serverConversationHome && !!project.serverId && !terminalRequest;
        const workspaceActions = intent.mode === 'chat' && !intent.service && !terminalRequest && workspaceAvailable && !workspaceActionRestriction;
        if (workspaceInspection) {
            assert(project.targetId, 409, 'WORKSPACE_INSPECTION', 'Collega la cartella di lavoro per consultare i suoi file.');
            this.target({ ...project, editorSessionId:editor?.proof?.sessionId });
        }
        const parentRun = input.parentRunId ? this.store.own<Run>(user, 'run', input.parentRunId) : undefined;
        assert(!parentRun || parentRun.projectId === project.id, 400, 'PROJECT', 'La missione di origine appartiene a un altro progetto.');
        const missionTeam = intent.mode === 'mission' && !project.teamProfile ? balancedTeam(this.catalog, user, allowedModels) : undefined;
        const workload = (intentRouting || smart && intent.mode==='chat' && !!manualRoute) && !intent.service && !trash ? input.classifierWorkload ?? teamWorkload(text, intent.mode === 'mission') : undefined;
        const selection = workload && chooseTeamRoute(this.catalog,user,project,allowedModels,text,workload,intent.mode==='mission',
            resolvedRouting,this.engineReady,smart ? {
                preferredId:intentRouting ? undefined : manualRouteId,
                previousRouteId:savedRouteId,
                includeTools:workspaceActions && requestsWorkspaceChange(text),
                imageAttachments:attachments.some(file=>!!file.encoding && file.mime.startsWith('image/')) && !generators.length,
                minimumContextTokens:estimateTokens(text)+1500+attachments.reduce((n,file)=>
                    n+(file.encoding && file.mime.startsWith('image/') ? ATTACHMENT_IMAGE_TOKENS :
                        file.diffSelection ? Math.ceil(file.bytes/3) : 0),0)
            } : undefined);
        // The general Auto router only admits rotating accounts. An isolated
        // subscription may still plan a mission, strictly on its fixed profile.
        const fixedPlanner = !smart && !selection && missionTeam && (workload || !manualRouteId) &&
            new RouteRouter(this.catalog).availability(user, {
                purpose:'primary', accessUse:'orchestration', isolatedMission:true, nativeAllowed:false, ownCodexOnly:true,
                minimumQualityTier:resolvedRouting.minimumQualityTier, minimumContextTokens:estimateTokens(text) + 1500
            }).some(entry => entry.routeId === missionTeam.routes.primary && ['available','busy','unknown'].includes(entry.status))
            ? models.find(model => model.id === missionTeam.routes.primary) : undefined;
        const chosen = selection && intentRouting ? selection.route : fixedPlanner;
        if(workload && intentRouting && smart && !chosen && attachments.some(file=>file.mime.startsWith('image/')))
            throw new AppError(409,'ATTACHMENT_VISION','Nessun modello autorizzato disponibile per queste immagini. Scegli un modello con supporto visivo e contesto sufficiente.');
        assert(!workload || !intentRouting || chosen, 409, 'MODEL_REQUIRED', 'Nessun modello autorizzato è disponibile per questa richiesta. Scegli un modello o collega un account.');
        const route = chosen || manualRoute;
        if(!intent.service && !trash && route && localOnly)
            assert(allowedModels.includes(route),409,'LOCAL_ONLY','Questa conversazione utilizza esclusivamente modelli locali. Scegli un modello locale o Automatico.');
        const routeId = trash ? '' : route?.id ?? manualRouteId;
        let workspaceWriter: RunSpec['workspaceWriter'];
        if (intent.mode === 'mission' && (input.mode !== 'mission' || input.background && input.useSelectedWorkspaceModel) && !chosen && route) {
            const provider = this.store.require<Provider>('provider', route.providerId);
            const account = this.store.require<Account>('account', route.accountId);
            const capabilities = route.effectiveCapabilities ?? route.capabilities;
            const permitted = this.catalog.accountAccess(account, user).accessPolicy?.permissions.orchestrate === true;
            if (this.catalog.isolatedConversationRoute(provider, account) ||
                localInferenceSource(provider) && capabilities.includes('chat') && !capabilities.includes('tools') &&
                permitted) workspaceWriter = 'text';
            else if (input.useSelectedWorkspaceModel && capabilities.includes('tools') && permitted) workspaceWriter = 'tools';
        }
        // Resolve once per mission, including pre-existing conversations. A direct
        // chat or a request for a specific workspace writer keeps its own model.
        const defaults = intent.mode === 'mission' && !workspaceWriter
            ? projectDefaults(project, missionTeam) : undefined;
        if (defaults) project = {...project, routes:{...defaults.routes, ...project.routes},
            taskModelPool:{...defaults.taskModelPool, ...project.taskModelPool},
            teamModelGuidance:project.teamModelGuidance ?? true};
        // A direct API chat can omit the picker policy. A concrete choice of
        // a fixed account must not inherit automatic rotation from the project.
        const explicitAccess = input.mode==='chat' && intent.mode==='chat' && !intent.service && !trash &&
            input.routing===undefined && route && input.routeId===route.id
            ? this.catalog.accountAccess(this.store.require<Account>('account',route.accountId),user).accessPolicy?.permissions
            : undefined;
        const fixedChat = explicitAccess?.interactive && explicitAccess.rotate===false;
        let routing = intent.service || trash ? undefined : fixedPlanner || workspaceWriter || fixedChat
            ? { ...resolvedRouting, strategy:'pinned' as const, accountSelection:undefined, intentRouting:false, fallbackRouteIds:[],
                ...(fixedChat && smart && {intelligent:{...smart,switchModel:false}}) } : smart
            ? { ...resolvedRouting, intentRouting, fallbackRouteIds: !smart.switchModel ? [] :
                selection ? [...new Set([selection.route.id,...selection.fallbackRouteIds])].filter(key=>key!==routeId).slice(0,32) :
                intentRouting ? [] : resolvedRouting.fallbackRouteIds }
            : selection
            ? { ...resolvedRouting, intentRouting: true, strategy: 'auto' as const, accountSelection: selection.fallbackRouteIds.length ? undefined : 'same-model' as const, fallbackRouteIds: selection.fallbackRouteIds }
            : resolvedRouting;
        if (routing && localOnly && !smart && inherited) routing={...routing,intelligent:{...inherited,switchModel:false}};
        let reasoningEffort: string | undefined;
        if (input.reasoningEffort !== undefined && !trash) {
            assert(input.routeId, 400, 'REASONING', 'Scegli un modello per impostarne il livello di ragionamento.');
            assert(route, 404, 'NOT_FOUND', 'Modello non disponibile.');
            const effort = validateReasoningSelection(route, input.reasoningEffort);
            if (!intent.service) {
                assert(intent.mode !== 'mission' || this.config.isolatedAntigravityText === true || !this.antigravityRoute(route.id),
                    409, 'REASONING', 'In questa missione prepara il piano il coordinator. Scegli Chat diretta o un modello che prepara il piano.');
                reasoningEffort = effort;
                // An explicit effort belongs to the selected concrete model.
                // Automatic account selection can still choose an authorized account for it.
                routing = { ...(routing ?? resolvedRouting), fallbackRouteIds: intent.mode === 'chat' ? (routing ?? resolvedRouting).fallbackRouteIds : [] };
            }
        }
        // A new explicit message may retire an interrupted chat. Never replay
        // pending tools, promote a queued follow-up or discard an unresolved receipt.
        const retired:Run[]=[];
        if (!intent.service) {
            assert(this.active.size < 32 && [...this.active.values()].filter(a => a.run.ownerId === user.id).length < 4, 429, 'CONCURRENCY', 'Sono già attive quattro richieste per questo utente o il coordinator ha raggiunto il limite.');
            for (const prior of this.store.all<Run>('run')) {
                if (prior.conversationId!==conversationId || prior.mode!==intent.mode || terminal.has(prior.status)) continue;
                assert(prior.mode==='chat' && prior.ownerId===user.id && !this.active.has(prior.id) &&
                    ['interrupted','paused'].includes(prior.status) && prior.operations?.some(op=>op.state==='uncertain'),
                    409,'ACTIVE_RUN','La conversazione ha già una richiesta aperta di questo tipo.');
                retired.push(prior);
            }
            if (!trash) {
                assert(routeId, 409, 'MODEL_REQUIRED', 'Collega un modello per questa domanda. Saluti e stato del servizio sono già disponibili.');
                assert(route, 404, 'NOT_FOUND', editorRoot ? 'Scegli un modello HTTP per lavorare nella root aperta in VS Code.' : 'Modello non disponibile.');
                if (!routing?.accountSelection && (routing?.strategy === 'pinned' || !routing?.fallbackRouteIds.length))
                    validateModelSelection(this.catalog, user, routeId, undefined, intent.mode === 'chat');
            }
        }
        if (intent.mode === 'mission') {
            const provider = route && this.store.require<Provider>('provider', route.providerId);
            const isolatedMission = !!provider && !!route && this.catalog.isolatedMissionAllowed(user,provider,this.store.require<Account>('account',route.accountId));
            if (provider?.claudeSubscription && workspaceWriter !== 'text' && !isolatedMission)
                throw new AppError(409, 'PROVIDER_ACCESS_POLICY', 'Claude Code personale è disponibile per Chat diretta. Per la missione scegli un modello disponibile per la squadra.');
            if (this.config.includedUsageOnly && provider?.kind === 'codex' && workspaceWriter !== 'text' && !isolatedMission)
                throw new AppError(409, 'PROVIDER_ACCESS_POLICY', 'Questo profilo Codex è disponibile per Chat diretta. Per eseguire una missione scegli un modello abilitato alla squadra.');
            assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'Le missioni eseguono codice del progetto: è richiesto un operatore fidato.');
            assert(project.targetId, 409, 'WORKSPACE', 'Configura il target di esecuzione del progetto.');
            assert(boundedWorkspace || project.verifyRecipeIds.length > 0 || !input.permissions?.deploy && canVerifyWorkspacePaths(text, project, input.workspaceIsolation),
                409, 'VERIFICATION', 'Configura almeno una ricetta di verifica eseguibile per questo lavoro.');
            if (this.config.isolatedAntigravityText && this.antigravityRoute(project.routes.reviewer ?? routeId) &&
                !(workspaceWriter === 'text' && (project.routes.reviewer ?? routeId) === routeId)) {
                const reviewer = models.find(model => model.id === (project.routes.reviewer ?? routeId));
                const reviewerProvider = reviewer && this.store.get<Provider>('provider',reviewer.providerId);
                const reviewerAccount = reviewer && this.store.get<Account>('account',reviewer.accountId);
                const isolatedReview = !!reviewerProvider && !!reviewerAccount && this.catalog.isolatedMissionAllowed(user,reviewerProvider,reviewerAccount);
                const candidates = !reviewer ? [] : routing?.accountSelection === 'same-model'
                    ? accountsForModel(this.catalog,reviewer,models)
                    : routing?.strategy === 'auto' ? models.filter(model => routing.fallbackRouteIds.includes(model.id)) : [];
                const localTarget = this.config.targets.some(target => target.id === project.targetId && target.kind === 'local');
                const compatible = candidates.some(model => {
                    const provider = this.store.get<Provider>('provider',model.providerId);
                    return reviewer && compatibleModelProfile(reviewer,model) && model.enabled && !model.archived && model.discoveryStatus !== 'missing' &&
                        provider?.enabled && provider.kind !== 'antigravity' && (provider.kind !== 'codex' || localTarget && !this.config.includedUsageOnly) &&
                        ((model.effectiveCapabilities ?? model.capabilities).includes('chat') || (!(model.effectiveCapabilities ?? model.capabilities).length && (!model.capabilitySource || model.capabilitySource === 'unknown')));
                });
                assert(isolatedReview || compatible,409,'ACP_REVIEW','Apri Agenti → Revisore e seleziona un account autorizzato alle missioni isolate oppure un modello HTTP autorizzato a leggere il contesto del progetto.');
            }
        }
        if (input.permissions?.deploy) assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Il rilascio richiede il ruolo operatore.');
        const team = projectTeamProfile(project);
        if (workspaceWriter) assert(team.roles.some(role => role.authority === 'write' &&
            (team.source === 'legacy' || !role.modelRouteIds.length || role.modelRouteIds.includes(routeId))),
            409, 'TEAM_ROLE', 'Il modello selezionato deve essere autorizzato per un ruolo di scrittura del progetto.');
        const parallel = smart?.parallel===false ? 1 : input.maxParallel ?? Math.min(3, team.limits.maxParallel);
        const background = input.background;
        if (background) {
            assert(intent.mode === 'mission' && !editorRoot, 409, 'MISSION_BACKGROUND', 'Scegli una missione con un workspace autorizzato nel progetto.');
            assert(Number.isSafeInteger(background.durationMinutes) && background.durationMinutes >= 15 && background.durationMinutes * 60000 <= team.limits.maxDurationMs,
                400, 'TEAM_LIMIT', 'La durata della missione deve rispettare il limite del progetto.');
        }
        assert(Number.isSafeInteger(parallel) && parallel >= 1 && parallel <= team.limits.maxParallel, 400, 'TEAM_LIMIT', 'Il parallelismo supera il limite del profilo squadra.');
        const maxIterations = input.maxIterations ?? DEFAULT_REVIEW_CYCLES;
        assert(Number.isSafeInteger(maxIterations) && maxIterations >= 1 && maxIterations <= MAX_REVIEW_CYCLES, 400, 'TEAM_LIMIT', `I cicli di revisione devono essere compresi fra 1 e ${MAX_REVIEW_CYCLES}.`);
        const sourceMessageId = id('msg');
        const research = !lookup && !intent.service && !trash ? webSearchRequest(intent.terminal ? terminalFollowup(text)?.prefix ?? text : text, input.webSearch, conversation.messages) : undefined;
        const run: Run = {
            id: id('run'), projectId: project.id, conversationId, ownerId: user.id, goal: text,
            sourceMessageId, parentRunId: parentRun?.id, spec: { ...this.runSpec(project),
                ...(intent.mode==='chat' && !intentRouting && routeId &&
                    (input.routeId===routeId || savedRouteId===routeId && conversation.intentRouting!==true) &&
                    {explicitChatRouteId:routeId}),
                ...(omittedAttachmentIds?.length && {omittedAttachmentIds}),
                ...(defaults ? {balancedTeam:{
                    pools:(['coder','researcher'] as const).filter(role => !!defaults.taskModelPool[role]),
                    reviewer:!selectedProject.routes.reviewer
                }} : {}),
                ...(editor?.proof?.sessionId && conversation.editorChatFolder ? {editorChatFolder:structuredClone(conversation.editorChatFolder)} : {}),
                ...(conversation.serverScope ? {serverScope:structuredClone(conversation.serverScope)} : {}),
                workspaceIsolation: restrictedCommands || conversation.serverScope ? 'shared' : input.workspaceIsolation ?? project.workspaceIsolation,
                ...(editor?.proof ? { editorWorkspace: {...editor.proof} } : {}), ...(workspaceWriter ? {workspaceWriter} : {}),
                ...(terminalRequest ? {terminal:terminalRequest} : {}), ...(workspaceInspection ? {workspaceInspection} : {}), ...(lookup ? {workspaceLookup:lookup} : {}),
                ...(workspaceActions ? {workspaceActions:true} : {}), ...(workspaceActionRestriction ? {workspaceActionRestriction} : {}),
                ...(input.webSearch === false ? {webSearchDisabled:true} : {}),
                ...(input.mediaModelId && {mediaModelId:input.mediaModelId}),
                ...(intent.mediaRequest && {mediaRequest:intent.mediaRequest}),
                ...(background ? {acceptanceCriteria:background.acceptanceCriteria} : {}) },
            ...(background ? {background:{deadlineAt:new Date(Date.now()+background.durationMinutes*60000).toISOString()}} : {}),
            mode: intent.mode, requestedMode: input.mode ?? 'auto', intent: intent.kind, routing,
            ...(smart && routing && {selectionReason:intentRouting && selection?.reason || 'Modello scelto per la conversazione.'}),
            status: 'queued', phase: intent.reason, routeId: routeId || 'service', ...(reasoningEffort ? { reasoningEffort } : {}), tasks: [], iteration: 0,
            maxIterations, maxParallel: parallel, planRevision: 0,
            // One call ledger for the entire turn, including research, route
            // changes and retries. A follow-up never resets a running budget.
            budget: {
                ...(intent.mode === 'chat' ? chatLimits(team) : {
                    maxModelCalls: team.limits.maxModelCalls, maxOutputTokens: team.limits.maxOutputTokens
                }),
                callsUsed: 0, outputTokensUsed: 0
            },
            ...(fullAccess && {fullAccess}),
            permissions: { write: (workspaceActions || !serverReadTools && !workspaceInspection && !terminalRequest) && input.permissions?.write === true,
                commands: (workspaceActions || !serverReadTools && !workspaceInspection) && (!restrictedCommands || !!automaticTurn) && input.permissions?.commands === true,
                deploy: !workspaceActions && !serverReadTools && !workspaceInspection && !terminalRequest && !restrictedCommands && input.permissions?.deploy === true },
            webQuery: research?.query,
            ...(research?.expandDocumentation && { webExpandDocumentation: true }),
            createdAt: now(), updatedAt: now()
        };
        if (run.spec?.editorWorkspace) delete run.spec.editorWorkspace.automaticTurn;
        for (const { diffSelection: source } of attachments) {
            if (source) validateDiffAttachment(this.store,source,conversation,run);
        }
        if (routeId && intent.kind !== 'service' && !input.routing?.turnOnly) {
            conversation.routeId = routeId;
            conversation.waitOnly=routing?.waitOnly;
            conversation.accountSelection = routing?.strategy === 'pinned' ? 'pinned' : routing?.accountSelection;
            if (intentRouting || input.routeId || input.routing?.intentRouting === false) conversation.intentRouting = intentRouting;
        }
        conversation.updatedAt = now();
        const automaticTitle = conversation.automaticTitle ?? (conversation.title === 'Nuova conversazione' && !conversation.messages.length);
        if (automaticTitle && (!conversation.messages.length || provisionalTitle(conversation.title)
            || replaced && conversation.messages.every(m => m.role !== 'user' || provisionalTitle(m.text)))) {
            conversation.title = requestTitle(text);
            conversation.automaticTitle = true;
        }
        conversation.messages.push({ id: sourceMessageId, role: 'user', authorLabel: user.name, text, createdAt: now(), ...(routeId ? { routeId } : {}),
            ...(reasoningEffort ? { reasoningEffort } : {}), runId: run.id, attachmentIds: input.attachmentIds, status: 'complete' });
        const persist = () => this.store.transaction(() => {
            for (const prior of retired) {
                prior.status='cancelled';
                prior.phase='Turno chiuso. L’operazione incerta resta da verificare.';
                prior.updatedAt=now();
                this.store.put('run',prior);
            }
            for (const file of attachments) {
                if (file.conversationId === 'new') this.store.put('artifact', { ...file, conversationId });
            }
            if (replaced) this.store.put('conversation-rewrite', {
                id: id('rewrite'), ownerId: user.id, projectId: conversation.projectId, conversationId,
                historyRevision: conversation.historyRevision, replacementMessageId: sourceMessageId,
                createdAt: conversation.updatedAt, messages: replaced
            });
            this.store.put('conversation', conversation); this.store.put('run', run);
            input.onPersist?.(run);
        });
        if (intent.service) {
            const reply = intent.service === 'delivery' ? deliveryAnswer(this.store, this.knowledge, user, conversation, text)
                : { text: this.serviceAnswer(user, project, intent.service), attachmentIds: undefined };
            const answer = reply.text;
            conversation.messages.push({ id: id('msg'), role: 'assistant', text: answer, createdAt: now(), runId: run.id, source: 'service', status: 'complete', attachmentIds: reply.attachmentIds });
            run.status = 'succeeded'; run.phase = 'Risposta diretta del servizio'; run.summary = answer;
            persist();
            this.emit(run, 'service.reply', 'Risposta immediata senza inferenza.', { intent: intent.service });
            this.save(run);
            return structuredClone(run);
        }
        if (automaticTurn && run.permissions.commands) {
            assert(this.editorWorkspaces,409,'EDITOR_AUTOMATIC','Sessione locale non disponibile.');
            this.editorWorkspaces.bindAutomaticTurn(run,automaticTurn);
        }
        try { persist(); }
        catch (error) { this.editorWorkspaces?.releaseAutomaticTurn(run); throw error; }
        for (const prior of retired) {
            this.editorWorkspaces?.releaseAutomaticTurn(prior);
            this.emit(prior,'run.updated',prior.phase,{status:prior.status,supersededBy:run.id});
        }
        this.emit(run, 'request.classified', intent.reason, { mode: run.mode, requestedMode: run.requestedMode, intent: run.intent, sourceMessageId, parentRunId: parentRun?.id });
        if (workspaceWriter) this.emit(run, 'request.workspace_model', 'Il modello selezionato esegue il lavoro nel workspace.', {routeId});
        if (workload && selection) this.emit(run, 'request.model_preselected', 'Modello scelto per il tipo di richiesta.', { workload, routeId, source: input.classifierWorkload ? 'local-classifier' : 'rules', policy: selection.policy });
        this.launch(user, run);
        return structuredClone(run);
    }
    serviceAnswer(user: User, project: Project, intent: ServiceIntent): string {
        if (intent === 'delivery-guidance') return ['operator', 'admin'].includes(user.role)
            ? 'Questa richiesta è stata inviata in sola risposta. Puoi chiedere di creare o modificare i file dal composer della conversazione e scegliere come approvare le azioni.'
            : 'Per modificare il workspace serve un operatore del progetto. In Chat puoi chiedere il codice da leggere qui.';
        if (intent === 'greeting') return `Ciao ${user.name}, ci sono. Dimmi cosa vuoi sapere o quale risultato vuoi ottenere.`;
        if (intent === 'thanks') return 'Prego. La conversazione e il contesto restano nel progetto, pronti per il prossimo passo.';
        if (intent === 'presence') return 'Sì, il coordinator è online e pronto. Puoi farmi una domanda o assegnare un lavoro alla squadra.';
        if (intent === 'help') return 'Puoi fare domande, consultare allegati e chiedere modifiche dalla stessa conversazione. Una richiesta come “implementa questa funzione” avvia la squadra con i permessi e le verifiche del progetto.';
        if (intent === 'models') return chatModelAnswer(this.catalog,user,!project.serverId && !project.editorFolder &&
            this.config.targets.some(target=>target.id === project.targetId && target.kind === 'local'));
        const runs = this.store.all<Run>('run').filter(r => r.ownerId === user.id && r.projectId === project.id && !terminal.has(r.status));
        if (!runs.length) return `Nessuna missione aperta per te in **${project.name}**. Il progetto è pronto per una domanda o un nuovo obiettivo.`;
        return `In **${project.name}** hai ${runs.length} attività aperte:\n\n` + runs.slice(0, 8).map(r => `- **${r.goal.slice(0, 100)}**: ${r.phase}. ${r.tasks.filter(t => t.status === 'succeeded').length}/${r.tasks.length} attività completate.`).join('\n');
    }
    launch(user: User, run: Run): void {
        assert(!this.active.has(run.id), 409, 'ACTIVE_RUN', 'Task già attivo.');
        const controller = new AbortController();
        const active: Active = { run, controller, promise: Promise.resolve() };
        this.active.set(run.id, active);
        active.promise = this.drive(user, run, controller.signal).catch(error => {
            const requested = active.requested;
            const code = String((error as {
                code?: string;
            }).code);
            const uncertain = uncertainCodes.has(code);
            const pendingResume = run.mode === 'chat' && run.tasks.at(-1)?.chatResume && run.tasks.at(-1)?.status === 'queued';
            run.status = uncertain ? 'interrupted' : requested === 'cancel' ? 'cancelled' : requested === 'pause' || ['TASK_PAUSED', 'TASK_CANCELLED', 'APPROVAL_PARKED','MISSION_MODEL_WAIT'].includes(code) ? 'paused' : controller.signal.aborted ? 'interrupted' : 'failed';
            // A lease or host check can fail before the resumed attempt even starts.
            if (pendingResume && run.status === 'failed') run.status = 'interrupted';
            if (code === 'APPROVAL_PARKED' && run.background) delete run.background.retryAt;
            run.phase = uncertain ? (code === 'INFERENCE_INTERRUPTED' ? safeError(error) : 'Esito di esecuzione incerto: verificare il workspace. '+safeError(error)) : requested === 'pause' ? 'In pausa: controlla le evidenze prima di riprendere' : requested === 'cancel' ? 'Annullato' : safeError(error);
            run.error = run.phase;
            if (code !== 'undefined') run.errorCode = code;
            this.interruptAttempts(run, requested === 'cancel' && !uncertain ? 'cancelled' : 'interrupted', run.phase);
            for (const task of run.tasks)
                if (task.status === 'running') {
                    task.status = requested === 'cancel' && !uncertain ? 'cancelled' : 'blocked';
                    task.error = run.phase;
                    task.endedAt = now();
                }
            if (code.startsWith('DELIVERY_')) {
                this.emit(run, 'delivery.failed', run.phase);
                this.finalMessage(run, run.phase);
            }
            if (run.mode === 'mission' && code.startsWith('WEB_SEARCH_')) this.finalMessage(run, run.phase);
            const c = this.store.get<Conversation>('conversation', run.conversationId);
            if (c) {
                const pending = c.messages.filter(m => m.runId === run.id && m.status === 'streaming');
                for (const message of pending) {
                    if (run.mode === 'chat') {
                        // Keep public steps with this reply across attempts and reloads.
                        const task = run.tasks.at(-1);
                        if (['WORKSPACE_NOT_INSPECTED','WORKSPACE_TOOL_UNAVAILABLE','WORKSPACE_READ_REVOKED','WORKSPACE_ACTION_PARTIAL'].includes(code)) {
                            message.text = run.phase;
                        } else if (message.source !== 'service') message.text = task?.output || message.text;
                        if (task && message.source !== 'service') {
                            message.routeId = task.routeId ?? message.routeId;
                            if (code !== 'WORKSPACE_READ_REVOKED') {
                                message.reasoningSummary = task.reasoningSummary;
                                message.actions = task.actions;
                            }
                        }
                        message.webResearch = this.observedWebResearch(run);
                    }
                    message.status = requested === 'cancel' && !uncertain ? 'cancelled' : 'error';
                }
                if (pending.length) {
                    c.updatedAt = new Date(Math.max(Date.now(), Date.parse(c.updatedAt) + 1)).toISOString();
                    this.store.put('conversation', c);
                }
            }
            this.save(run);
        }).finally(() => {
            if (terminal.has(run.status)) this.editorWorkspaces?.releaseAutomaticTurn(run);
            this.active.delete(run.id);
            this.onTurnSettled?.(run);
            if (run.mode==='chat' && run.operations?.some(needsOperationCheck)) void this.checkInterruptedOperations([run]);
        });
    }
    private readonly checkingOperations=new Set<string>();
    readonly inspectionShutdown=new AbortController();
    async checkInterruptedOperations(runs:Run[],onlyOperationId?:string):Promise<void> {
        for (const run of runs) {
            if (run.mode!=='chat' || this.active.has(run.id)) continue;
            for (const op of run.operations?.filter(needsOperationCheck) ?? []) {
                if (this.inspectionShutdown.signal.aborted) return;
                if ((onlyOperationId && onlyOperationId!==op.id) || this.checkingOperations.has(op.id)) continue;
                this.checkingOperations.add(op.id);
                try {
                    const command=op.kind==='command';
                    const inspect=command ? inspectStoppedCommand : inspectStoppedDownload;
                    await inspect(this,run,op,AbortSignal.any([this.inspectionShutdown.signal,AbortSignal.timeout(command?15_000:600_000)]));
                } catch (error) {
                    if (!this.inspectionShutdown.signal.aborted)
                        this.emit(run,op.kind==='command'?'command.verification_pending':'download.verification_pending','Verifica automatica non conclusa. Puoi continuare le attività indipendenti.',
                            {operationId:op.id,code:(error as NodeJS.ErrnoException).code},op.taskId);
                } finally { this.checkingOperations.delete(op.id); }
            }
        }
    }
    target(project: Project & { editorSessionId?: string; editorChatFolder?: Conversation['editorChatFolder'] }): ExecutionTarget {
        const target = project.targetId === editorTargetId(project.id) ? this.editorWorkspaces?.target(project,project.editorSessionId,project.editorChatFolder)
            : this.config.targets.find(item => item.id === project.targetId);
        assert(target,409,'WORKSPACE','Target di esecuzione non configurato.');
        return target;
    }
    operationReceipts(run: Run): RunOperation[] {
        return (run.operations ?? []).filter(operation => operation.state !== 'denied' || !operation.approvalIds?.some(key => {
            const approval = this.store.get<Approval>('approval',key);
            return approval?.operationId === operation.id && !!approval.parkedOperationDigest;
        }));
    }
    async assertWorkspaceWritable(project: Project): Promise<void> {
        const verify=(runs:Run[])=>assertWorkspaceNotQuarantined(this.target(project),project.workspace,runs,
            id=>this.config.targets.find(target=>target.id===id),workspaceEffects(this.store));
        const runs=this.store.all<Run>('run');
        try { await verify(runs); }
        catch (error) {
            if (!(error instanceof WorkspaceQuarantinedError)) throw error;
            // A final SSH receipt may arrive after turn settlement. Inspect just
            // this command once, then rerun the entire admission check on fresh data.
            const [blocker]=error.blockers;
            const prior=error.blockers.length===1 && blocker.targetId===project.targetId && blocker.operationIds.length===1
                ? runs.find(r=>r.id===blocker.runId && r.mode==='chat' && r.projectId===project.id && r.ownerId===project.ownerId)
                : undefined;
            const op=prior?.operations?.find(o=>o.id===blocker.operationIds[0] && o.kind==='command' && needsOperationCheck(o));
            if (prior && op && !this.active.has(prior.id)) {
                await this.checkInterruptedOperations([prior],op.id);
                try { return await verify(this.store.all<Run>('run')); }
                catch (remaining) {
                    if (!(remaining instanceof WorkspaceQuarantinedError)) throw remaining;
                }
            }
            throw new AppError(409,'RESOURCE_QUARANTINED',error.message);
        }
    }
    async captureResource(project: Project, run: Run): Promise<void> {
        if (!run.spec) return;
        const current = await canonicalWorkspaceResource(this.target(project), project.workspace);
        const previous = run.spec.resource;
        if (run.mode === 'chat' && run.tasks.at(-1)?.chatResume && previous)
            assert(current.machineId === previous.machineId && current.path === previous.path, 409, 'WORKSPACE_CHANGED',
                'La destinazione della cartella è cambiata dopo l’interruzione.');
        run.spec.resource = current;
        this.store.put('run', run);
    }
    definitionDigest(project: Project): string | undefined {
        const target = project.targetId === editorTargetId(project.id) ? this.editorWorkspaces?.target(project)
            : this.config.targets.find(t => t.id === project.targetId);
        if (!target) return;
        return this.targetDefinitionDigest(project,target);
    }
    targetDefinitionDigest(project: Project, target: ExecutionTarget): string {
        return sha256(JSON.stringify({ target, workspace: project.workspace ?? '.', verifyRecipeIds: project.verifyRecipeIds, deploymentRecipeId: project.deploymentRecipeId, releaseProfile:project.releaseProfile }));
    }
    runSpec(project: Project): RunSpec {
        return {
            teamProfile: projectTeamProfile(project), capturedAt: now(), targetId: project.targetId, workspace: project.workspace,
            workspaceIsolation: project.workspaceIsolation, releaseProfile:structuredClone(project.releaseProfile),
            ...(project.serverId ? {serverId:project.serverId,serverDirectory:project.serverDirectory} : {}),
            routes: structuredClone(project.routes), teamModelGuidance: project.teamModelGuidance, taskModelPool: structuredClone(project.taskModelPool), verifyRecipeIds: [...project.verifyRecipeIds],
            deploymentRecipeId: project.deploymentRecipeId, definitionDigest: this.definitionDigest(project)
        };
    }
    effectiveProject(user: User, run: Run): Project {
        const project = this.store.projectFor(user, run.projectId);
        const spec = run.spec ??= this.runSpec(project);
        const effective = { ...project, releaseProfile:spec.releaseProfile, taskModelPool:spec.taskModelPool, targetId: spec.targetId, workspace: spec.workspace, workspaceIsolation: spec.workspaceIsolation, routes: spec.routes, verifyRecipeIds: spec.verifyRecipeIds, deploymentRecipeId: spec.deploymentRecipeId, editorSessionId:spec.editorWorkspace?.sessionId, editorChatFolder:spec.editorChatFolder };
        if (run.mode === 'mission' || spec.workspaceActions) assert(spec.definitionDigest === this.definitionDigest(effective), 409, 'CONFIG_CHANGED', 'La configurazione del target è cambiata. Avvia un nuovo run con la configurazione attuale.');
        return effective;
    }
    executionProject(project: Project, run: Run): Project {
        return run.worktree ? { ...project, workspace: run.worktree.workspace } : project;
    }
    async assertEditorWorkspace(user: User, project: Project, run: Run, signal: AbortSignal, readingServerFiles = false): Promise<void> {
        const spec = run.spec;
        if ((spec?.serverScope || spec?.serverId) && (run.mode === 'mission' || spec.terminal || spec.workspaceInspection || spec.workspaceActions || readingServerFiles)) {
            const base = this.store.projectFor(user,run.projectId);
            this.assertRunScope(user,base,run);
            const servers = this.workbench;
            if (spec.serverScope) await servers.attestConversationScope(user,base,spec.serverScope,signal);
            else if (spec.serverId && spec.serverDirectory) {
                const expected = spec.serverDirectory;
                const proof = await servers.verify(user,spec.serverId,expected.path,signal);
                assert(proof.machineIdentity === expected.machineIdentity && proof.directoryIdentity === expected.directoryIdentity &&
                    proof.relativePath === spec.workspace,409,'WORKSPACE_CHANGED','La cartella del progetto è cambiata.');
            }
            return;
        }
        const editor = spec?.editorWorkspace;
        if (!editor) return;
        if (editor.sessionId && this.editorWorkspaces) {
            const current = this.store.projectFor(user,run.projectId);
            assert(!current.targetId,409,'WORKSPACE_CHANGED','La destinazione del progetto è cambiata.');
            const scope = this.editorWorkspaces.scope(user,current,editor.sessionId,this.store.require<Conversation>('conversation',run.conversationId).editorChatFolder);
            assert(scope.proof?.directoryIdentity === editor.directoryIdentity && scope.proof.path === editor.path,
                409,'WORKSPACE_CHANGED','La cartella di VS Code è cambiata dopo l’invio.');
            return;
        }
        const servers = this.workbench;
        const proof = editor.windowRoot
            ? await servers.attestEditorRoot(user, project.id, this.target(project).id, project.workspace ?? '.', editor, signal)
            : await servers.attestEditorProject(user, project, editor, signal);
        assert(proof.directoryIdentity === editor.directoryIdentity, 409, 'WORKSPACE_CHANGED',
            'La cartella di VS Code è stata sostituita dopo l’invio.');
    }
    async prepareWorktree(run: Run, project: Project, signal: AbortSignal): Promise<void> {
        const target = this.target(project);
        const release = await acquireWorkspace(target, project.workspace ?? '.', signal);
        try {
            await this.assertExecutionWritable(project, run);
            await this.captureResource(project, run);
            if (!run.worktree) {
                run.worktree = await identifyWorktree(target, project.workspace, run.id, signal);
                this.save(run);
            }
            await this.worktreeMutation(run, project, 'Prepara checkout Git', key => ensureWorktree(target, project.workspace, run.worktree!, run.id, signal, key));
            if (run.worktree.state === 'preparing') {
                run.worktree.state = 'active';
                this.save(run);
                this.emit(run, 'worktree.prepared', 'Checkout Git isolato', { workspace: run.worktree.workspace, baseCommit: run.worktree.baseCommit, sourceRef: run.worktree.sourceRef });
            }
        } finally {
            release();
        }
    }
    // Workbench chats with an atomic download service reserve each effect
    // separately. An idle model or a transfer must not exclude unrelated reads.
    perActionLease(run:Run,target:ExecutionTarget):boolean {
        return run.mode==='chat' && !!run.spec?.workspaceActions && !run.spec.terminal &&
            (!!run.spec.serverScope && target.kind==='ssh' && !!target.workspaceDownloadHosts?.length ||
             !!run.spec.serverId && coordinatorDownloads(target));
    }
    async drive(user: User, run: Run, signal: AbortSignal): Promise<void> {
        this.assertExecutionAuthority(run);
        const project = this.effectiveProject(user, run);
        let releaseWorkspace: (() => void) | undefined;
        const started = Date.now();
        const active = this.active.get(run.id);
        const abort = () => active?.controller.abort(new Error(run.mode === 'chat' ? 'Tempo massimo della chat superato. Le parti ricevute sono conservate.' : 'Missione oltre la durata massima configurata.'));
        const teamDefault = this.config.defaultConversationModel;
        const usesTeamChatBudget = run.mode === 'chat' && teamDefault && (run.routing?.intentRouting === true ||
            matchesConfiguredModel(this.store.get<ModelRoute>('model',run.routeId),teamDefault));
        const terminal = run.spec?.terminal;
        const terminalBudget = terminal?.kind === 'recipe' ? 600_000 + Math.min(1_800_000, terminal.timeoutMs) : terminal?.kind === 'trash' ? 600_000 : 0;
        const remaining = run.background ? Date.parse(run.background.deadlineAt)-started
            : run.mode === 'chat' ? run.budget.maxDurationMs ?? chatLimits(run.spec?.teamProfile).maxDurationMs
            : runTeamProfile(this.store, run).limits.maxDurationMs;
        assert(!run.background || remaining > 0, 409, 'MISSION_DEADLINE', 'Durata della missione terminata.');
        const longChatBudget = terminalBudget + LONG_CHAT_HTTP_MS + Math.max(30_000, run.routing?.maxWaitMs ?? LOCAL_QUEUE_MS);
        let chatBudget = run.spec?.workspaceActions || run.spec?.workspaceInspection ? remaining
            : Math.min(remaining, usesTeamChatBudget ? longChatBudget : terminalBudget + 120_000 + (run.webQuery ? 15_000 : 0));
        const initialBudget=run.mode === 'chat' ? chatBudget : remaining;
        if (active) active.deadlineAt=started+initialBudget;
        let deadline = setTimeout(abort, initialBudget).unref();
        if (active && run.mode === 'chat' && chatBudget < remaining) {
            active.extendChatDeadline = (working = false, requestTimeoutMs = LONG_CHAT_HTTP_MS) => {
                // Progress lifts the startup guard. It never resets the chat clock.
                const extraPrefill = Math.max(0, requestTimeoutMs - LONG_CHAT_HTTP_MS);
                const budget = working ? remaining : Math.min(remaining, longChatBudget + extraPrefill);
                if (budget <= chatBudget) return;
                chatBudget = budget;
                active.deadlineAt = started + budget;
                clearTimeout(deadline);
                deadline = setTimeout(abort, Math.max(1, started + budget - Date.now())).unref();
                if (budget === remaining) active.extendChatDeadline = undefined;
            };
        }
        try {
            const confirmEditorWorkspace = () => this.assertEditorWorkspace(user, project, run, signal);
            // Acquiring a chat lease only reserves the canonical path in memory.
            // Attest the host once, after any wait, before using that path. Never
            // carry a check from before the lease across a competing writer.
            if (run.mode !== 'chat' || !run.spec?.workspaceActions) await confirmEditorWorkspace();
            if (run.mode === 'mission') {
                run.phase = 'Attesa workspace esclusivo';
                this.save(run);
                await this.assertExecutionWritable(project, run);
                if (project.workspaceIsolation === 'git-worktree') await this.prepareWorktree(run, project, signal);
                const execution = this.executionProject(project, run);
                releaseWorkspace = await acquireWorkspace(this.target(execution), execution.workspace ?? '.', signal);
                if (!run.worktree) await confirmEditorWorkspace();
                await this.assertExecutionWritable(execution, run);
                await this.captureResource(execution, run);
                await this.mission(user, execution, run, signal);
            }
            else {
                if (run.spec?.workspaceActions) {
                    run.phase = 'Attesa del workspace per il turno';
                    this.save(run);
                    const target=this.target(project);
                    if (!this.perActionLease(run,target)) releaseWorkspace = await acquireWorkspace(target,project.workspace ?? '.',signal);
                    await confirmEditorWorkspace();
                    // Admission for the conversation is independent of permission
                    // to mutate. Commands and writes still recheck at dispatch.
                    this.assertExecutionAuthority(run);
                    await this.captureResource(project,run);
                }
                await this.chat(user, project, run, signal);
            }
        }
        finally {
            clearTimeout(deadline);
            releaseWorkspace?.();
        }
    }
    private observedWebResearch(run: Run): WebResearch | undefined {
        return run.webQuery && run.webResearch?.query === run.webQuery ? run.webResearch : undefined;
    }
    async researchWeb(run: Run, signal: AbortSignal, lookup?: () => Promise<NativeWebLookup | undefined>): Promise<WebResearch> {
        const pending = this.pendingResearch.get(run.id);
        if (pending) return pending;
        const request = this.retrieveWebResearch(run, signal, lookup);
        this.pendingResearch.set(run.id, request);
        try { return await request; }
        finally { this.pendingResearch.delete(run.id); }
    }
    private async retrieveWebResearch(run: Run, signal: AbortSignal, lookup?: () => Promise<NativeWebLookup | undefined>): Promise<WebResearch> {
        const query = run.webQuery;
        assert(query, 403, 'WEB_SEARCH_UNAUTHORIZED', 'La domanda corrente non autorizza una ricerca sul web.');
        signal.throwIfAborted();
        assertRunAuthority(this.store, run);
        const observed = this.observedWebResearch(run);
        if (observed) return observed;
        run.webResearch = undefined;
        const previousPhase = run.phase;
        run.phase = 'Ricerca sul web'; this.save(run);
        this.emit(run, 'web.search_started', run.phase);
        const nativeLookup = await lookup?.();
        const native = nativeLookup?.research;
        signal.throwIfAborted();
        assertRunAuthority(this.store, run);
        assert(!native?.query || native.query === query, 409, 'WEB_SEARCH_CHANGED', 'La ricerca restituita non corrisponde alla domanda corrente.');
        let response = native?.sources.length || native?.summary?.trim() ? native : undefined;
        if (lookup && (!response || run.webExpandDocumentation && !response.sources.length))
            this.emit(run, 'web.native_unavailable', 'Il provider non ha restituito fonti citabili. Ricerca dal coordinatore.',
                nativeLookup?.diagnostics ? { diagnostics: nativeLookup.diagnostics } : undefined);
        if (run.webExpandDocumentation && !citesOpenedDocumentation(response)) {
            this.emit(run, 'web.reading_pages', 'Lettura della documentazione pubblica');
            const conversation = this.store.require<Conversation>('conversation', run.conversationId);
            const currentTurn = conversation.messages.findIndex(message => message.id === run.sourceMessageId);
            const prior = conversation.messages.slice(Math.max(0, currentTurn - 12), Math.max(0, currentTurn)).reverse().find(message =>
                message.role === 'assistant' && (!message.status || message.status === 'complete') && message.webResearch?.query)?.webResearch;
            const priorQuery = prior && publicResearchQuery(prior);
            const previousSources = prior && priorQuery && (query === priorQuery || query === 'documentation for ' + priorQuery) ? prior.sources : [];
            const references = [...(response?.sources ?? []), ...previousSources];
            response = await this.webSearch(query, signal, true, references);
        } else {
            response ??= await this.webSearch(query, signal);
        }
        signal.throwIfAborted();
        assertRunAuthority(this.store, run);
        assert(run.webQuery === query && (response.query === undefined || response.query === query), 409, 'WEB_SEARCH_CHANGED', 'La ricerca restituita non corrisponde alla domanda corrente.');
        assert(response.sources.length || !run.webExpandDocumentation && response === native && isNativeWebProvider(response.provider) && response.summary?.trim(),
            404, 'WEB_SEARCH_EMPTY', 'La ricerca web non ha restituito fonti pertinenti.');
        const research: WebResearch = { ...response, query };
        run.webResearch = research;
        run.phase = previousPhase;
        const proof = this.evidence(run, undefined, 'tool', 'Ricerca sul web', true,
            [...research.sources.map(item => `${item.title}\n${item.url}\n${item.excerpt}`), ...(research.summary ? ['Sintesi del provider\n' + research.summary] : [])].join('\n\n'), {
                query, provider:research.provider, observedAt:research.observedAt, webResearch:structuredClone(research),
                ...(nativeLookup?.observation && native === response && {nativeWebObservation:structuredClone(nativeLookup.observation)}),
                ...(native && native !== response && {nativeProvider:native.provider,nativeSourceUrls:native.sources.map(item => item.url)})
            });
        research.evidenceId = proof.id;
        this.save(run);
        this.emit(run, 'web.search_completed', 'Fonti web ricevute', { count:research.sources.length, provider:research.provider, evidenceId:proof.id });
        return research;
    }
    async chat(user: User, project: Project, run: Run, signal: AbortSignal): Promise<void> {
        run.status = 'executing';
        run.phase = 'Risposta dell’orchestratore';
        const resumed=run.tasks.at(-1)?.chatResume ? run.tasks.at(-1) : undefined;
        const task=resumed ?? this.task(run,'Orchestratore','primary',run.goal,run.routeId,[]);
        if(!resumed) run.tasks.push(task);
        this.save(run);
        const conversation = this.store.require<Conversation>('conversation', run.conversationId);
        const current=resumed && conversation.messages.findLast(m=>m.runId===run.id && m.role==='assistant' && m.status==='streaming');
        const message: ChatMessage = current ?? { id: id('msg'), role: 'assistant', text: '', createdAt: now(), routeId: task.routeId,
            ...(run.reasoningEffort ? { reasoningEffort: run.reasoningEffort } : {}), runId: run.id, source: 'model', status: 'streaming' };
        if(!current) conversation.messages.push(message);
        conversation.updatedAt = new Date(Math.max(Date.now(), Date.parse(conversation.updatedAt) + 1)).toISOString();
        this.store.put('conversation', conversation);
        let terminal = recordedTerminal(this,run);
        if(!terminal && run.spec?.terminal && !run.webQuery) terminal=await executeWorkspaceTerminal.call(this,user,project,run,task,signal);
        const trash = run.spec?.terminal?.kind === 'trash' ? terminal : undefined;
        if (trash) {
            message.source = 'service';
            message.routeId = undefined;
            task.status = trash.ok ? 'succeeded' : 'failed';
            task.output = trash.output;
            task.endedAt = now();
        } else if (terminal) {
            run.phase = 'Risposta del modello sul risultato del terminale';
            message.actions = task.actions;
            const thread = this.store.require<Conversation>('conversation', run.conversationId);
            Object.assign(thread.messages.find(item => item.id === message.id)!, message);
            this.store.put('conversation', thread);
            this.save(run);
        }
        const deferredTerminal = run.webQuery && run.spec?.terminal ? async () => {
            terminal ??= await executeWorkspaceTerminal.call(this, user, project, run, task, signal);
            message.actions = task.actions;
        } : undefined;
        let lastSave = 0;
        const respond = () => this.agent(user, project, run, task, true, signal, delta => {
            const first = !message.text;
            message.routeId = task.routeId;
            message.inference ??= task.inference;
            const offset = message.text.length;
            message.text += delta;
            this.ephemeral(run, 'message.delta', { messageId: message.id, delta, offset,
                ...(first ? { routeId: message.routeId, inference: message.inference, routingNotice: message.routingNotice } : {}) }, task.id);
            if (Date.now() - lastSave > 500) {
                lastSave = Date.now();
                const current = this.store.require<Conversation>('conversation', run.conversationId);
                const existing = current.messages.find(m => m.id === message.id)!;
                Object.assign(existing, message);
                this.store.put('conversation', current);
            }
        }, deferredTerminal);
        const attemptReply=async()=>{
            for(;;) {
                signal.throwIfAborted();
                try { return await respond(); }
                catch(error) {
                    if(signal.aborted || !handover(this,run,task,message,error)) throw error;
                }
            }
        };
        const result = trash ? {text:trash.output,metrics:undefined} : await attemptReply().catch(async (error: unknown) => {
            if (run.routing?.intelligent || run.routing?.waitOnly || signal.aborted || task.chatResume?.modelChanged || message.text || !terminal && (task.actions?.length || run.operations?.length)) throw error;
            const attempted = this.store.get<ModelRoute>('model', task.routeId);
            const provider = attempted && this.store.get<Provider>('provider', attempted.providerId);
            if (!attempted || !provider || !usesSubscriptionQuota(provider)) throw error;
            const failure = error as {code?: string; status?: number} | undefined;
            const account = this.store.require<Account>('account', attempted.accountId);
            const limited = failure?.code === 'QUOTA_RESERVE' || failure?.code === 'QUOTA' ||
                (!(error instanceof AppError) && failure?.status === 429) ||
                (failure?.code === 'INCLUDED_USAGE_ONLY' && this.catalog.chatQuotaLimited(attempted, provider, account));
            if (!limited || run.budget.callsUsed >= run.budget.maxModelCalls) throw error;
            const current = currentActor(this.store, user.id, { projectId: run.projectId });
            const visible = new Map(this.catalog.models(current).map(route => [route.id, route]));
            if (!visible.has(attempted.id)) throw error;
            const alternatives = run.routing?.fallbackRouteIds ?? [];
            const candidates = alternatives.length ? alternatives : [...visible.values()].filter(route => {
                const source = this.store.get<Provider>('provider', route.providerId);
                return matchesConfiguredModel(route, this.config.defaultConversationModel) && !!source && localInferenceSource(source);
            }).map(route => route.id);
            const eligible = new Map(new RouteRouter(this.catalog).availability(current, {
                purpose: 'chat', accessUse: 'interactive', isolatedChat: true,
                nativeAllowed: !run.spec?.editorWorkspace?.windowRoot && this.config.targets.some(target => target.id === project.targetId && target.kind === 'local'),
                minimumQualityTier: run.routing?.minimumQualityTier, minimumContextTokens: estimateTokens(task.instruction) + 1500
            }).filter(report => ['available', 'busy', 'unknown'].includes(report.status)).map(report => [report.routeId, report.status]));
            const usable = candidates.map(id => visible.get(id)).filter((route): route is ModelRoute =>
                !!route && route.accountId !== account.id && eligible.has(route.id) && compatibleModelProfile(attempted, route));
            const next = usable.find(route => eligible.get(route.id) !== 'busy') ?? usable[0];
            if (!next) throw error;
            if (matchesConfiguredModel(next, this.config.defaultConversationModel))
                this.active.get(run.id)?.extendChatDeadline?.();
            taskStep(task,'switch',{previous:attempted.label,model:next.label,reason:'Limite della quota cloud. Uso il modello autorizzato per la prosecuzione.'});
            task.quotaFallbackFrom = task.routeId;
            task.routeId = message.routeId = next.id;
            task.inference = undefined;
            task.accountSelection = 'pinned';
            task.error = task.endedAt = undefined;
            message.reasoningEffort = undefined;
            message.routingNotice = localInferenceSource(this.store.require<Provider>('provider', next.providerId)) ? 'cloud-quota-local' : 'cloud-quota-alternative';
            const thread = this.store.require<Conversation>('conversation', run.conversationId);
            Object.assign(thread.messages.find(item => item.id === message.id)!, message);
            this.store.put('conversation', thread);
            this.emit(run, 'route.quota_fallback', 'Limite quota cloud raggiunto. La richiesta prosegue su un’alternativa autorizzata.', {
                requestedRouteId: task.quotaFallbackFrom, chosenRouteId: next.id, code: failure?.code ?? 'QUOTA'
            }, task.id);
            return respond();
        }).catch((error: unknown) => {
            if (!terminal || signal.aborted) throw error;
            message.source = 'service';
            message.routeId = undefined;
            message.inference = undefined;
            message.reasoningEffort = undefined;
            message.text = terminal.output;
            message.actions = task.actions;
            // Preserve the observed effect without promoting a failed model
            // continuation into a successful turn or replaying the terminal.
            const thread = this.store.require<Conversation>('conversation', run.conversationId);
            Object.assign(thread.messages.find(item => item.id === message.id)!, message);
            this.store.put('conversation', thread);
            this.emit(run, 'terminal.summary_unavailable', 'Risultato del terminale conservato. Il modello non ha completato la risposta.', {error:safeError(error)}, task.id);
            throw error;
        });
        const buffered = message.text.length === 0;
        message.text = result.text;
        if (asksForToolInventory(run.goal) && !task.inference && !run.webQuery) {
            message.source = 'service';
            delete message.routeId;
        }
        if (message.source === 'model') {
            message.routeId = task.routeId;
            message.inference ??= task.inference;
        }
        message.metrics = result.metrics;
        message.reasoningStartedAt = task.reasoningStartedAt;
        message.reasoningSummary = task.reasoningSummary;
        message.thinkingMs = task.thinkingMs;
        message.actions = task.actions;
        message.webResearch = this.observedWebResearch(run);
        message.status = 'complete';
        const final = this.store.require<Conversation>('conversation', run.conversationId);
        Object.assign(final.messages.find(m => m.id === message.id)!, message);
        final.updatedAt = new Date(Math.max(Date.now(), Date.parse(final.updatedAt) + 1)).toISOString();
        this.store.put('conversation', final);
        // Structured replies and answers that rely on a workspace observation
        // can only be published after validation. Deliver the committed text
        // without waiting for another index + history request. Large messages
        // still use the normal paged refresh instead of overflowing SSE.
        if (buffered && message.source === 'model' && message.text &&
            Buffer.byteLength(JSON.stringify(message.text)) <= 256 * 1024) {
            this.ephemeral(run, 'message.delta', {
                messageId: message.id, offset: 0, delta: message.text, committed: true,
                routeId: message.routeId, inference: message.inference, routingNotice: message.routingNotice,
            }, task.id);
        }
        run.status = terminal && !terminal.ok ? 'failed' : 'succeeded';
        run.phase = terminal?.proof.details?.approvalExpired ? terminal.output : trash ? (trash.ok ? 'Spostato nel cestino' : trash.denied ? 'Spostamento non approvato' : 'Spostamento non riuscito')
            : !terminal || terminal.ok ? 'Risposta completata' : terminal.denied ? 'Comando non approvato' : 'Comando non riuscito';
        if (terminal && !terminal.ok) run.errorCode = terminal.proof.details?.approvalExpired ? 'APPROVAL_EXPIRED' : terminal.denied ? 'TERMINAL_COMMAND_DENIED' : 'TERMINAL_COMMAND_FAILED';
        run.summary = result.text;
        this.save(run);
    }
    task(run: Run, label: string, role: AgentTask['role'], instruction: string, routeId: string, dependencies: string[]): AgentTask { return { id: id('task'), runId: run.id, label, role, instruction, dependencies, routeId, status: 'queued', attempt: run.iteration + 1, evidenceIds: [] }; }
    taskPage(user: User, runId: string, input: {cursor?: string; limit?: number} = {}) { return taskPage.call(this, user, runId, input); }
    taskMessages(user: User, runId: string, taskId: string, input: {cursor?: string; limit?: number} = {}) { return taskMessages.call(this, user, runId, taskId, input); }
    delegateTask(user: User, runId: string, parentTaskId: string, input: unknown) { return delegateTask.call(this, user, runId, parentTaskId, input); }
    sendTaskMessage(user: User, runId: string, senderTaskId: string | undefined, input: unknown) { return sendTaskMessage.call(this, user, runId, senderTaskId, input); }
    cancelTaskBranch(user: User, runId: string, taskId: string) { return cancelTaskBranch.call(this, user, runId, taskId); }
    private antigravityRoute(routeId: string): boolean {
        const route = this.store.get<ModelRoute>('model', routeId);
        return !!route && this.store.get<Provider>('provider', route.providerId)?.kind === 'antigravity';
    }
    async mission(user: User, project: Project, run: Run, signal: AbortSignal): Promise<void> {
        let feedback = '';
        const teamProfile = runTeamProfile(this.store, run);
        const configuredRoles = teamProfile.source === 'configured' ? '\nUse only these project role IDs, whose authority and tools are enforced by the coordinator: ' + JSON.stringify(teamProfile.roles.map(({id,name,authority,instructions}) => ({id,name,authority,instructions}))) : '';
        const needsFiles = requestsSoftwareDelivery(run.goal);
        const editorRoot = run.spec?.editorWorkspace?.windowRoot === true || !!run.spec?.serverScope || !!run.spec?.serverId && !project.verifyRecipeIds.length;
        const verifyPaths = editorRoot || project.verifyRecipeIds.length === 0;
        const snapshot = () => verifyPaths ? this.changedPathsSnapshot(project, run, signal, !editorRoot) : this.snapshot(project, signal);
        run.verificationPassed = false;
        if (run.tasks.length)
            feedback = 'This is a resumed mission. Prior execution may have modified files. Inspect the current workspace and persisted evidence before editing. Never blindly replay commands or deployment.\n' + run.tasks.map(t => `${t.label}: ${t.status}\n${t.output ?? t.error ?? ''}`).join('\n').slice(-20000);
        for (; run.iteration < run.maxIterations; run.iteration++) {
            signal.throwIfAborted();
            const checkpoint: RunCheckpoint = run.checkpoint?.iteration === run.iteration ? run.checkpoint : { iteration: run.iteration };
            run.checkpoint = checkpoint;
            let tasks = checkpoint.taskIds?.map(key => run.tasks.find(t => t.id === key)!);
            if (!tasks && run.spec?.workspaceWriter) {
                const role = teamProfile.roles.find(item => item.authority === 'write' &&
                    (teamProfile.source === 'legacy' || !item.modelRouteIds.length || item.modelRouteIds.includes(run.routeId)));
                assert(role, 409, 'TEAM_ROLE', 'Il modello selezionato deve essere autorizzato per un ruolo di scrittura del progetto.');
                const writer = {...this.task(run, role.name, 'coder', [run.goal, feedback].filter(Boolean).join('\n\n'), run.routeId, []),
                    accountSelection:'pinned' as const, roleId:role.id, roleVersion:teamProfile.version, roleDefinition:{...role, mayDelegate:false}};
                tasks = [writer];
                admitTaskCalls(run, tasks, teamProfile.limits.maxTasks);
                run.planRevision = (run.planRevision ?? 0) + 1;
                checkpoint.taskIds = [writer.id];
                run.tasks.push(writer);
                this.emit(run, 'plan.created', 'Il modello selezionato esegue il lavoro nel workspace.', {planningSource:'coordinator', taskIds:checkpoint.taskIds});
            }
            if (!tasks) {
                const availableTasks = remainingTaskSlots(run, teamProfile.limits.maxTasks);
                assert(availableTasks > 0, 409, 'TEAM_TASK_LIMIT', 'Tutti i task della missione sono già stati assegnati.');
                run.status = 'planning';
                run.phase = `Piano e assegnazioni · ciclo ${run.iteration + 1}/${run.maxIterations}`;
                let planner = run.tasks.find(t => t.id === checkpoint.plannerTaskId);
                const coordinatorPlans = !this.config.isolatedAntigravityText && this.antigravityRoute(run.routeId);
                if (coordinatorPlans && !planner) {
                    const output = serialDeliveryPlan(run.goal, needsFiles, feedback);
                    const coderRoute = project.routes.coder ?? run.routeId;
                    if (this.antigravityRoute(coderRoute)) {
                        assert(run.worktree && run.permissions.write && run.permissions.commands, 409, 'ACP_PERMISSIONS', 'Il writer Antigravity richiede un worktree isolato e autorizzazioni esplicite a scritture e comandi. Puoi scegliere un altro coder nelle impostazioni del progetto.');
                    }
                    assert(!this.antigravityRoute(project.routes.reviewer ?? run.routeId), 409, 'ACP_REVIEW', 'Configura un revisore con lettura controllata, ad esempio Codex, prima di avviare questa consegna.');
                    const stamp = now();
                    planner = { ...this.task(run, 'Coordinator · piano di consegna', 'primary', 'Assegna la consegna a un writer seriale, poi al revisore e al verificatore.', 'service', []),
                        output, status: 'succeeded', startedAt: stamp, endedAt: stamp };
                    run.tasks.push(planner);
                    checkpoint.plannerTaskId = planner.id;
                    this.emit(run, 'plan.coordinator', 'Il coordinator ha predisposto il piano di consegna a un writer. Nessuna chiamata al modello per la pianificazione.', { selectedRouteId: run.routeId, planningSource: 'coordinator' }, planner.id);
                }
                if (!planner) {
                    const offered = availableTaskModels(this.catalog,user,run);
                    planner = this.task(run, 'Orchestratore · piano', 'primary', `${run.goal}\n${feedback}\nReturn JSON only: {"tasks":[{"id":"short_id","title":"brief title","role":"researcher or coder","instruction":"specific bounded assignment","dependsOn":["id"]}]}. At most ${availableTasks} logical tasks remain across all cycles and delegations. Use only as many as needed. Use researcher for read-only inspection, coder for changes unless project roles below are configured. Capture dependencies; avoid overlapping edits. No release task.${configuredRoles}${offeredTaskModels(offered)}`, run.routeId, []);
                    if (offered.length) planner.offeredModels = offered;
                    run.tasks.push(planner);
                    checkpoint.plannerTaskId = planner.id;
                }
                this.save(run);
                const validated = await validateAndRepairPlan.call(this, user, project, run, planner, signal);
                planner = validated.planner;
                const planned = validated.planned;
                const mapping = new Map(planned.map(t => [t.id, id('task')]));
                tasks = planned.map(p => {
                    const routeId = p.assignedModel?.requestedRouteId ?? project.routes[p.role] ?? run.routeId;
                    const task = this.task(run,p.title,p.role,p.instruction,routeId,p.dependsOn.map(d=>mapping.get(d)!));
                    task.id = mapping.get(p.id)!;
                    if (p.roleDefinition) { task.roleId = p.roleId; task.roleVersion = teamProfile.version; task.roleDefinition = p.roleDefinition; }
                    if (p.assignedModel) {task.plannerModel = p.assignedModel; task.accountSelection = taskAccountSelection(this.catalog,user,task.routeId);}
                    return task;
                });
                admitTaskCalls(run, tasks, teamProfile.limits.maxTasks);
                run.planRevision = (run.planRevision ?? 0) + 1;
                run.tasks.push(...tasks);
                checkpoint.taskIds = tasks.map(t => t.id);
                this.emit(run, 'plan.created', 'Piano e dipendenze registrati', { planningSource: planner.routeId === 'service' ? 'coordinator' : 'model', iteration: run.iteration, plannerTaskId: planner.id, taskIds: checkpoint.taskIds, assignments:tasks.filter(t=>t.plannerModel).map(t=>({taskId:t.id,...t.plannerModel})) });
            }
            run.status = 'executing';
            run.phase = 'Squadra al lavoro';
            this.save(run);
            await integrateCompletedWriters.call(this, user, project, run, signal);
            while (tasks.some(t => t.status === 'queued' || t.control === 'paused')) {
                signal.throwIfAborted();
                const ready = tasks.filter(t => t.status === 'queued' && t.dependencies.every(d => {
                    const predecessor = run.tasks.find(x => x.id === d);
                    return predecessor?.status === 'succeeded' && (!predecessor.worktree || !!predecessor.worktree.integratedCommit);
                }));
                if (tasks.some(t => t.status === 'cancelled'))
                    throw new AppError(409, 'TASK_CANCELLED', 'Un agente è stato annullato. Missione in pausa; puoi indirizzare di nuovo l’orchestratore.');
                if (!ready.length) {
                    if (tasks.some(t => t.control === 'paused')) {
                        run.phase = 'Attesa di un agente in pausa';
                        this.save(run);
                        await this.waitForTask(run.id, signal);
                        continue;
                    }
                    throw new AppError(409, 'DEPENDENCY', 'Task bloccati dalle dipendenze.');
                }
                const batch = readyWorkerBatch(ready, run.maxParallel, teamProfile.limits.maxWriterParallel, !!run.worktree);
                const results = await executeWorkerBatch.call(this, user, project, run, batch, signal);
                tasks = checkpoint.taskIds!.map(key => run.tasks.find(task => task.id === key)!);
                const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected' && r.reason?.code !== 'TASK_PAUSED');
                const uncertain = failures.find(f => uncertainCodes.has(String(f.reason?.code)));
                if (uncertain) throw uncertain.reason;
                const parked = failures.find(f => f.reason?.code === 'APPROVAL_PARKED' || f.reason?.code === 'MISSION_MODEL_WAIT');
                if (parked) throw parked.reason;
                const cancelled = failures.find(f => f.reason?.code === 'TASK_CANCELLED');
                if (cancelled)
                    throw cancelled.reason;
                const assignedFailure = results.find((result,index): result is PromiseRejectedResult => result.status === 'rejected' && !!batch[index].plannerModel && result.reason?.code !== 'TASK_PAUSED');
                if (assignedFailure) throw assignedFailure.reason;
                if (failures.length) {
                    feedback = 'A task failed. Inspect and repair without blindly repeating side effects.\n' + failures.map(f => safeError(f.reason)).join('\n');
                    break;
                }
                if (run.background) this.emit(run,'mission.checkpoint','Tappa registrata',{
                    taskIds:batch.filter(task=>task.status==='succeeded').map(task=>task.id),
                    pendingTaskIds:tasks.filter(task=>task.status!=='succeeded').map(task=>task.id),
                    candidateCommit:run.worktree?.candidateCommit
                });
            }
            signal.throwIfAborted();
            if (tasks.some(t => t.status === 'cancelled'))
                throw new AppError(409, 'TASK_CANCELLED', 'Un agente è stato annullato. Missione in pausa; puoi indirizzare di nuovo l’orchestratore.');
            const unfinished = tasks.some(t => t.status !== 'succeeded');
            if (unfinished) {
                for (const t of tasks)
                    if (t.status === 'queued')
                        t.status = 'blocked';
                // This plan is finished as a failed attempt. Its undispatched
                // dependents must not retain call reservations in the next plan.
                for (const task of tasks) if (run.taskCallReservations) delete run.taskCallReservations[task.id];
                if (run.taskCallReservations) delete run.taskCallReservations.$review;
                if (run.iteration + 1 < run.maxIterations)
                    continue;
                throw new AppError(409, 'TASK_FAILED', feedback);
            }
            await integrateCompletedWriters.call(this, user, project, run, signal);
            assert(tasks.every(task => !task.worktree || !!task.worktree.integratedCommit), 409, 'TASK_INTEGRATION_PENDING', 'Un writer concluso non è ancora integrato nel candidato comune. Riprendi o riconcilia la missione prima della revisione.');
            run.status = 'reviewing';
            run.phase = 'Revisione indipendente';
            if (run.worktree) await this.captureCandidate(user, project, run, signal);
            let review = run.tasks.find(t => t.id === checkpoint.reviewTaskId);
            if (!review) {
                review = this.task(run, 'Revisore', 'reviewer', `${run.goal}\nInspect actual source and task reports. Return JSON only {"approved":boolean,"issues":[],"notes":[],"summary":"user-facing result","methodCandidate":{"title":"reusable working method","content":"specific grounded method"}}. methodCandidate may be null; notes is optional. issues is reserved for concrete blocking defects or required evidence that remains missing. approved:true requires issues:[]. Put nonblocking observations in notes, never in issues. Approve only if the implementation meets the requested goal; execution tests are a separate gate.`, project.routes.reviewer ?? run.routeId, tasks.map(t => t.id));
                if (run.spec?.balancedTeam?.reviewer) review.accountSelection = taskAccountSelection(this.catalog, user, review.routeId);
                if(run.background) review.instruction += '\nReturn concise, valid JSON with methodCandidate set to null. Reserve issues for concrete defects in the candidate. The coordinator will execute the configured verification recipes separately.';
                if(project.releaseProfile?.reviewPaths.length) review.instruction += '\nCritical review. Use read_file (yed1z_read_file for Codex) to inspect every line of these files in the assigned candidate, using multiple ranges if necessary: '+JSON.stringify(project.releaseProfile.reviewPaths);
                run.tasks.push(review);
                checkpoint.reviewTaskId = review.id;
            }
            const beforeReview = await snapshot();
            if (review.status === 'succeeded' && beforeReview.digest !== checkpoint.reviewWorkspaceDigest) {
                // The user can explicitly resume a changed delivery or an old checkpoint.
                // Preserve the completed writer plan and repeat only the read-only review.
                review.status = 'queued';
                review.output = undefined;
                review.error = undefined;
                review.instruction += '\nThe source revision changed or its prior review identity is unavailable. Inspect the current candidate again; earlier read evidence belongs to a different attempt.';
                this.emit(run, 'review.invalidated', 'Revisione da ripetere sul candidato attuale', { previousDigest: checkpoint.reviewWorkspaceDigest, currentDigest: beforeReview.digest }, review.id);
            }
            if (review.status !== 'succeeded') {
                checkpoint.reviewWorkspaceDigest = beforeReview.digest;
                const directory = verifyPaths && simpleDirectoryRequest(run.goal);
                const [operation, ...others] = this.operationReceipts(run);
                const receipt = operation?.evidenceId ? this.store.get<Evidence>('evidence', operation.evidenceId) : undefined;
                const observed = receipt?.details?.directory as {path?: string; created?: boolean} | undefined;
                // The snapshot already re-read this directory from the runner. A
                // single name and a matching effect are sufficient for this review.
                if (directory && !others.length && operation?.kind === 'write' && operation.state === 'succeeded' &&
                    receipt?.runId === run.id && receipt.ok && receipt.title === 'create_directory' && observed?.created === true && observed.path === directory) {
                    review.label = 'Controllo cartella';
                    review.routeId = 'service';
                    const attempt = this.beginAttempt(run, review);
                    review.status = 'succeeded';
                    review.startedAt = review.endedAt = now();
                    review.output = JSON.stringify({approved:true, issues:[], summary:`Cartella ${directory} creata e verificata nel workspace.`});
                    if (run.taskCallReservations) delete run.taskCallReservations.$review;
                    this.evidence(run, review, 'review', 'Cartella osservata sul runner', true, review.output,
                        {directory, sourceEvidenceId: receipt.id, workspaceDigest: beforeReview.digest});
                    this.finishAttempt(run, review, attempt, 'succeeded');
                }
            }
            this.save(run);
            let reviewResult = review.status === 'succeeded' ? review.output ?? '' : (await this.agent(user, project, run, review, true, signal)).text;
            const afterReview = await snapshot();
            assert(afterReview.digest === checkpoint.reviewWorkspaceDigest, 409, 'REVIEW_SOURCE_CHANGED', 'I sorgenti sono cambiati durante la revisione. Il candidato deve essere revisionato di nuovo prima delle verifiche.');
            let assessment: ReturnType<typeof parseReview>;
            try {
                assessment = parseReview(reviewResult);
            }
            catch (error) {
                if (run.background && !checkpoint.reviewFormatRetried) {
                    checkpoint.reviewFormatRetried = true;
                    const conflict = error instanceof AppError && error.code === 'REVIEW_DECISION_CONFLICT';
                    review.instruction += conflict
                        ? '\nThe previous review decision was contradictory (approved:true with blocking issues). Reassess the existing observations and return one consistent JSON object: set approved:true only with issues:[] (move nonblocking remarks to notes), or use approved:false when blocking issues exist. Set methodCandidate to null and keep summary under 250 characters.'
                        : '\nThe previous review format failed. Recheck the relevant source. End with a single valid JSON object containing approved, issues, summary and methodCandidate. Set methodCandidate to null and keep summary under 250 characters.';
                    this.emit(run,'review.format_retry','Riprovo la revisione sullo stesso candidato',{reviewTaskId:review.id,...(conflict ? {code:error.code} : {})},review.id);
                    this.save(run);
                    reviewResult=(await this.agent(user,project,run,review,true,signal)).text;
                    assert((await snapshot()).digest===checkpoint.reviewWorkspaceDigest,409,'REVIEW_SOURCE_CHANGED','I sorgenti sono cambiati durante la revisione.');
                    try { assessment=parseReview(reviewResult); }
                    catch (retryError) {
                        review.status='failed';
                        review.error=safeError(retryError);
                        throw retryError;
                    }
                } else {
                    review.status = 'failed';
                    review.error = safeError(error);
                    feedback = 'Review format was invalid. Reinspect result and produce valid structured JSON. ' + safeError(error);
                    if (!run.background && run.iteration + 1 < run.maxIterations)
                        continue;
                    throw error;
                }
            }
            if(assessment.approved && project.releaseProfile?.reviewPaths.length) {
                const tree=await inspectReleaseTree(this.target(project),run.worktree!,project.releaseProfile,signal);
                try { reviewEvidence(this.store,run,tree.critical); }
                catch (error) {
                    review.status='failed';review.error=safeError(error);
                    this.evidence(run,review,'review','Lettura del candidato',false,review.error);
                    feedback=review.error;
                    if(run.iteration+1<run.maxIterations)continue;
                    throw error;
                }
            }
            if (!review.evidenceIds.some(id => this.store.get<Evidence>('evidence', id)?.kind === 'review')) this.evidence(run, review, 'review', 'Revisione del codice', assessment.approved, reviewResult);
            if (!assessment.approved) {
                feedback = 'Reviewer found these issues:\n' + assessment.issues.join('\n');
                if (run.iteration + 1 < run.maxIterations)
                    continue;
                throw new AppError(409, 'REVIEW_FAILED', feedback);
            }
            run.status = 'verifying';
            run.phase = 'Verifiche eseguibili';
            let tester = run.tasks.find(t => t.id === checkpoint.verifyTaskId);
            if (!tester) {
                tester = this.task(run, 'Verificatore', 'tester', 'Eseguire ricette di verifica configurate', project.routes.reviewer ?? run.routeId, [review.id]);
                run.tasks.push(tester);
                checkpoint.verifyTaskId = tester.id;
            }
            const verifyAttempt = this.beginAttempt(run, tester);
            let outputs: OutputFile[];
            try {
                outputs = await candidateOutput(this.target(project), project.workspace, run, this.store, signal, needsFiles);
            } catch (error) {
                if (!(error instanceof AppError) || error.code !== 'DELIVERY_MISSING' || run.iteration + 1 >= run.maxIterations) throw error;
                feedback = error.message + ' Use the workspace write tool or the assigned worktree to produce every requested file.';
                this.finishAttempt(run, tester, verifyAttempt, 'failed', feedback);
                tester.status = 'failed';
                tester.error = feedback;
                continue;
            }
            const initialRevision = await snapshot();
            assert(initialRevision.digest === checkpoint.reviewWorkspaceDigest, 409, 'REVIEW_SOURCE_CHANGED', 'I sorgenti sono cambiati dopo la revisione. Il candidato deve essere revisionato di nuovo prima delle verifiche.');
            const canReuse = checkpoint.verificationWorkspaceDigest === initialRevision.digest && checkpoint.verificationArtifactDigest === initialRevision.artifactDigest;
            checkpoint.verificationWorkspaceDigest = initialRevision.digest;
            checkpoint.verificationArtifactDigest = initialRevision.artifactDigest;
            this.save(run);
            const failures: string[] = [];
            const evidenceIds: string[] = [];
            for (const recipeId of project.verifyRecipeIds) {
                signal.throwIfAborted();
                const previous = canReuse ? run.operations?.find(op => op.taskId === tester.id && op.kind === 'verify' && op.label === recipeId && op.state === 'succeeded' && op.workspaceDigest === initialRevision.digest) : undefined;
                if (previous?.evidenceId) {
                    evidenceIds.push(previous.evidenceId);
                    this.emit(run, 'verification.reused', recipeId, { operationId: previous.id, evidenceId: previous.evidenceId, workspaceDigest: initialRevision.digest }, tester.id);
                    continue;
                }
                const before = tester.evidenceIds.length;
                const result = await this.verificationRecipe(run, tester, project, recipeId, recipeId, signal, initialRevision.digest);
                evidenceIds.push(...tester.evidenceIds.slice(before));
                if (!result.ok)
                    failures.push(`${recipeId}: ${result.output}`);
            }
            tester.endedAt = now();
            tester.status = failures.length ? 'failed' : 'succeeded';
            const verificationSummary = editorRoot ? 'Controllo dei percorsi osservati nella cartella di lavoro completato.'
                : verifyPaths ? 'Controllo dei file e delle cartelle modificati nel workspace completato.' : 'Verifiche configurate superate.';
            tester.output = failures.length ? failures.join('\n') : verificationSummary;
            this.finishAttempt(run, tester, verifyAttempt, tester.status);
            if (failures.length) {
                feedback = 'Executable verification failed; repair these failures:\n' + failures.join('\n').slice(-20000);
                run.verificationPassed = false;
                if (run.iteration + 1 < run.maxIterations)
                    continue;
                throw new AppError(409, 'TEST_FAILED', feedback);
            }
            const verified = await snapshot();
            assert(verified.digest === initialRevision.digest, 409, 'VERIFICATION_SOURCE_CHANGED', 'Le verifiche hanno modificato i sorgenti dopo la revisione. Controlla il diff e avvia una nuova verifica del candidato; nessun rilascio è autorizzato.');
            if (run.worktree) {
                assert(verified.gitCommit === run.worktree.candidateCommit, 409, 'WORKTREE_VERIFY_CHANGED', 'La verifica ha modificato la revisione candidata. Rivedi la ricetta e riprendi prima di promuovere.');
                run.worktree.state = 'verified';
            }
            let delivered: DeliveredFiles | undefined;
            if (outputs.length) {
                const after = await candidateOutput(this.target(project), project.workspace, run, this.store, signal, needsFiles);
                assert(after.length === outputs.length && after.every((file, i) => file.path === outputs[i].path && file.sha256 === outputs[i].sha256), 409, 'DELIVERY_CHANGED', 'I file prodotti sono cambiati durante le verifiche. Rivedi il candidato.');
                try {
                    delivered = this.knowledge.addOutputFiles(user, project.id, run.id, outputs);
                } catch (error) {
                    throw new AppError(409, 'DELIVERY_STORAGE', 'Impossibile salvare i file verificati: ' + safeError(error));
                }
            }
            checkpoint.verificationWorkspaceDigest = verified.digest;
            checkpoint.verificationArtifactDigest = verified.artifactDigest;
            run.summary = assessment.summary + (assessment.notes?.length ? '\n\nOsservazioni della revisione:\n\n' + assessment.notes.map(note => '- ' + note).join('\n') : '');
            const conclusion = run.summary + '\n\n' + verificationSummary + (editorRoot ? ' Risultato disponibile nella cartella della chat.' : project.deploymentRecipeId ? ' Il rilascio ha un gate separato.' : ' Nessuna ricetta di rilascio configurata: risultato disponibile nel workspace, non distribuito.');
            await this.recordVerification(user, project, run, verified, evidenceIds, signal, delivered, conclusion);
            const candidate = assessment.methodCandidate;
            if (candidate && !this.knowledge.visibleMemory(user, project.id).some(memory => memory.ownerId === user.id && memory.sourceIds.includes(run.id) && memory.title === candidate.title && memory.content === candidate.content)) {
                const sources = [run.id, ...(run.verification?.artifactId ? [run.verification.artifactId] : [])];
                try {
                    const memory = this.knowledge.addMemory(user, project.id, { kind: 'method', ...candidate, sourceIds: sources });
                    this.emit(run, 'memory.candidate', 'Metodo di lavoro proposto: richiede approvazione.', { memoryId: memory.id, reviewTaskId: review.id, reviewEvidenceIds: review.evidenceIds });
                } catch (error) {
                    this.emit(run, 'memory.warning', 'Il metodo proposto non è stato salvato.', { error: safeError(error), reviewTaskId: review.id });
                }
            }
            if (project.deploymentRecipeId) {
                run.status = 'awaiting_release';
                run.phase = 'Verificato · pronto per rilascio';
                this.save(run);
                if (run.permissions.deploy && !run.worktree)
                    await this.deploy(user, project, run, signal);
            }
            else {
                run.status = 'succeeded';
                run.phase = 'Consegnato nel workspace · non distribuito';
                this.save(run);
            }
            return;
        }
        throw new AppError(409, 'ITERATIONS', 'Budget di iterazioni esaurito. Controlla evidenze e correzioni richieste.');
    }
    async agent(user: User, project: Project, run: Run, task: AgentTask, readOnly: boolean, signal: AbortSignal, onText?: (delta: string) => void, afterResearch?: () => Promise<void>): Promise<{
        text: string;
        metrics?: Metrics;
    }> {
        const attempt = this.beginAttempt(run, task);
        const control: TaskControl = { controller: new AbortController() };
        this.taskControls.set(task.id, control);
        task.control = undefined;
        task.error = undefined;
        const scoped = AbortSignal.any([signal, control.controller.signal]);
        let partial = '';
        try {
            const result = await this.agentInternal(user, project, run, task, readOnly, scoped, delta => { partial += delta; task.output = partial; onText?.(delta); }, afterResearch);
            this.finishAttempt(run, task, attempt, 'succeeded');
            return result;
        }
        catch (error) {
            const uncertain = uncertainCodes.has(String((error as {code?:string}).code));
            this.finishAttempt(run, task, attempt, uncertain ? 'interrupted' : control.requested === 'cancel' ? 'cancelled' : scoped.aborted ? 'interrupted' : 'failed', safeError(error));
            if (uncertain) {
                task.control = undefined;
                throw error;
            }
            if (!signal.aborted && control.requested) {
                task.status = control.requested === 'pause' ? 'blocked' : 'cancelled';
                task.control = control.requested === 'pause' ? 'paused' : undefined;
                task.error = control.requested === 'pause' ? 'Agente in pausa su richiesta utente.' : 'Agente annullato dall’utente.';
                task.output = partial;
                this.store.put('run', run);
                this.emit(run, 'task.updated', task.error, { status: task.status, control: task.control }, task.id);
                throw new AppError(409, control.requested === 'pause' ? 'TASK_PAUSED' : 'TASK_CANCELLED', task.error);
            }
            throw error;
        }
        finally {
            this.taskControls.delete(task.id);
            if (run.taskCallReservations && Object.hasOwn(run.taskCallReservations,task.id) && ['succeeded','cancelled'].includes(task.status)) {
                delete run.taskCallReservations[task.id];
                this.store.put('run',run);
            }
        }
    }
    /** Provider/tool execution lives in its own module; all authority remains on this coordinator. */
    async agentInternal(user: User, project: Project, run: Run, task: AgentTask, readOnly: boolean, signal: AbortSignal, onText?: (delta: string) => void, afterResearch?: () => Promise<void>): Promise<{ text: string; metrics?: Metrics }> {
        return executeAgent.call(this, user, project, run, task, readOnly, signal, onText, afterResearch);
    }
    assertRunScope(user: User, base: Project, run: Run): Project {
        const spec = run.spec;
        if (!spec?.serverScope && !spec?.serverId) return base;
        const conversation = this.store.own<Conversation>(user,'conversation',run.conversationId);
        assert(base.serverId === spec.serverId && JSON.stringify(conversation.serverScope) === JSON.stringify(spec.serverScope) &&
            JSON.stringify(base.serverDirectory) === JSON.stringify(spec.serverDirectory),409,'WORKSPACE_CHANGED','La destinazione della chat è cambiata.');
        const servers = this.workbench;
        const effective = servers.conversationProject(user,base,spec.serverScope);
        if (spec.serverId) servers.assertDestination(user,spec.serverId,effective.targetId,spec.serverScope?.path ?? base.serverDirectory?.path,
            !base.serverConversationHome || run.mode === 'mission' || spec.workspaceActions === true || !!spec.terminal && spec.terminal.kind !== 'inspect');
        assert(effective.targetId === spec.targetId && effective.workspace === spec.workspace,409,'WORKSPACE_CHANGED','La cartella di lavoro è cambiata.');
        return effective;
    }

    assertCurrentInputs(user: User, conversation: Conversation, report: import('./contracts.ts').ContextReport, run?: Run): User {
        const current = currentActor(this.store, user.id, { projectId: conversation.projectId, trustedExecution: run?.mode === 'mission' || run?.spec?.workspaceActions === true });
        if (run?.spec?.serverId && run.mode === 'chat' && !run.spec.workspaceInspection && !run.spec.terminal) {
            const base = this.store.projectFor(current,run.projectId);
            if (base.serverConversationHome) this.assertRunScope(current,base,run);
        }
        if ((run?.spec?.workspaceInspection || run?.spec?.workspaceActions) && !run.spec.editorWorkspace) {
            const project = this.assertRunScope(current,this.store.projectFor(current,run.projectId),run);
            assert(project.targetId === run.spec.targetId && project.workspace === run.spec.workspace &&
                this.definitionDigest(project) === run.spec.definitionDigest, 409, 'WORKSPACE_CHANGED',
                'La cartella di lavoro è cambiata. Reinvia la richiesta dalla destinazione attuale.');
        }
        // Shrinking a visible prompt cannot revoke the dependency of a later
        // action on sources already presented. Keep all admitted revisions,
        // including across approval waits, retries and process restoration.
        const dependencies = run?.tasks.flatMap(task => task.contextDependencies ?? []) ?? [];
        const guarded = dependencies.length ? {...report,sources:[...report.sources,...dependencies]} : report;
        this.knowledge.assertCurrentContext(current, conversation.projectId, guarded);
        assertCurrentJourneyInputs(this.store, current, conversation, guarded);
        if (run) assertCurrentGitIdentity(this.store, run, guarded);
        return current;
    }
    /** Revalidate the current iteration at controller boundaries, outside the model/tool loop too. */
    assertExecutionAuthority(run: Run): void {
        const current = assertRunAuthority(this.store, run);
        const conversation = this.store.own<Conversation>(current, 'conversation', run.conversationId);
        if (run.spec?.serverScope || run.spec?.serverId) {
            const base = this.store.projectFor(current,run.projectId);
            if (base.serverConversationHome || run.mode === 'mission' || run.spec.terminal || run.spec.workspaceInspection)
                this.assertRunScope(current,base,run);
        }
        const checkpoint = run.checkpoint;
        const ids = new Set([checkpoint?.plannerTaskId, ...(checkpoint?.taskIds ?? []), checkpoint?.reviewTaskId]);
        for (const task of run.tasks) if (ids.has(task.id)) {
            effectiveTaskRole(this.store, run, task);
            if (task.context) this.assertCurrentInputs(current, conversation, task.context, run);
        }
    }
    async assertExecutionWritable(project: Project, run: Run): Promise<void> {
        await this.assertWorkspaceWritable(project);
        this.assertExecutionAuthority(run);
    }
    reserveCall(run: Run, task?: AgentTask): void {
        const reservationKey = task && task.id === run.checkpoint?.reviewTaskId ? '$review' : task?.id;
        const own = reservationKey && run.taskCallReservations?.[reservationKey] || 0;
        const reserved = Object.values(run.taskCallReservations ?? {}).reduce((sum, value) => sum + value, 0);
        assert(run.budget.callsUsed + reserved - own < run.budget.maxModelCalls && run.budget.outputTokensUsed < run.budget.maxOutputTokens, 409, 'BUDGET', 'Budget condiviso esaurito o riservato ad altri task.');
        if (reservationKey && run.taskCallReservations) delete run.taskCallReservations[reservationKey];
        run.budget.callsUsed++; this.store.put('run', run);
    }
    waitForTask(runId: string, signal: AbortSignal): Promise<void> { signal.throwIfAborted(); return new Promise((resolve, reject) => { const list = this.taskWakeups.get(runId) ?? new Set<() => void>(); const done = () => { signal.removeEventListener('abort', abort); list.delete(done); if (!list.size)
        this.taskWakeups.delete(runId); resolve(); }; const abort = () => { list.delete(done); if (!list.size)
        this.taskWakeups.delete(runId); reject(signal.reason); }; list.add(done); this.taskWakeups.set(runId, list); signal.addEventListener('abort', abort, { once: true }); }); }
    wakeTask(runId: string): void { for (const wake of [...(this.taskWakeups.get(runId) ?? [])])
        wake(); }
    controlTask(user: User, key: string, action: 'pause' | 'resume' | 'cancel' | 'steer', text?: string): Run {
        assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'Controllo agenti riservato a operatori.');
        const stored = this.store.all<Run>('run').find(r => r.tasks.some(t => t.id === key));
        assert(stored, 404, 'NOT_FOUND', 'Agente non trovato.');
        assertRunAccess(this.store, user, stored, 'steer');
        const active = this.active.get(stored.id);
        assert(active && active.run.mode === 'mission', 409, 'STATE', 'L’agente non appartiene a una missione attiva.');
        const run = active.run, task = run.tasks.find(t => t.id === key)!;
        this.store.projectFor(user, run.projectId);
        assert(!!task.roleId || ['researcher', 'coder'].includes(task.role), 409, 'STATE', 'Per orchestratore, revisione e rilascio usa i controlli della missione.');
        assert(['queued', 'running'].includes(task.status) || task.control === 'paused', 409, 'STATE', 'Agente già concluso.');
        const control = this.taskControls.get(key);
        if (action === 'steer') {
            assert(text && text.length <= 12000, 400, 'INVALID', 'Istruzione agente non valida.');
            assert(task.instruction.length + text.length < 24000, 413, 'CONTEXT', 'Istruzioni agente troppo lunghe.');
            task.instruction += `\n\nUSER STEERING:\n${text}`;
            this.emit(run, 'user.task_steer', text, { actorId: user.id }, key);
            if (task.status === 'queued') {
                this.save(run);
                return presentRun(this.store, user, run);
            }
            action = 'pause';
        }
        if (action === 'resume') {
            assert(task.control === 'paused' && !control, 409, 'STATE', 'L’agente non è ancora fermo o non è in pausa.');
            task.control = undefined;
            task.status = 'queued';
            task.attempt++;
            task.error = undefined;
            task.instruction += '\nResume after an interruption: inspect actual files and prior tool evidence before any write. Never replay side effects blindly.';
            this.store.put('run', run);
            this.emit(run, 'task.updated', 'Agente rimesso in coda', { status: task.status }, key);
            this.wakeTask(run.id);
        }
        else if (control) {
            control.requested = action;
            control.controller.abort(new Error('User task ' + action));
        }
        else {
            assert(task.status === 'queued' || task.control === 'paused', 409, 'STATE', 'Agente già concluso.');
            task.status = action === 'pause' ? 'blocked' : 'cancelled';
            task.control = action === 'pause' ? 'paused' : undefined;
            task.error = action === 'pause' ? 'Agente in pausa su richiesta utente.' : 'Agente annullato dall’utente.';
            this.store.put('run', run);
            this.emit(run, 'task.updated', task.error, { status: task.status, control: task.control }, key);
            this.wakeTask(run.id);
        }
        this.save(run);
        this.emit(run, 'user.task_control', action, { actorId: user.id }, key);
        return presentRun(this.store, user, run);
    }
    reserveOutput(run: Run, requested: number, task?: AgentTask): number { const reservedTasks = Object.values(run.taskCallReservations ?? {}).reduce((sum, value) => sum + value, 0) - (task && run.taskCallReservations?.[task.id === run.checkpoint?.reviewTaskId ? '$review' : task.id] || 0); const available = run.budget.maxOutputTokens - run.budget.outputTokensUsed - reservedTasks * 128 - (this.outputReservations.get(run.id) ?? 0); assert(available >= 128, 409, 'BUDGET', 'Budget output impegnato o esaurito.'); const reserved = Math.min(requested, available); this.outputReservations.set(run.id, (this.outputReservations.get(run.id) ?? 0) + reserved); return reserved; }
    async activate(providerId: string, signal: AbortSignal, run: Run, task: AgentTask, automaticSwitch?:boolean): Promise<void> {
        let step;
        try {
            await this.catalog.activate(providerId,signal,text=>{
                step ??= taskStep(task,'activate',{state:'running',model:this.store.get<ModelRoute>('model',task.routeId)?.label,
                    reason:'Preparazione del motore di inferenza.'});
                this.store.put('run',run);
                this.emit(run,'engine.status',text,undefined,task.id);
            },{userId:run.ownerId,runId:run.id,taskId:task.id,automaticSwitch});
            settleStep(step);
        } catch(error) {
            settleStep(step,false);
            throw error;
        }
    }
    beginAttempt(run: Run, task: AgentTask): TaskAttempt {
        const previous = task.attempts?.at(-1);
        const number = Math.max(task.attempt, previous ? previous.number + 1 : 1);
        const attempt: TaskAttempt = { id: id('attempt'), number, status: 'running', requestedRouteId: task.routeId, startedAt: now() };
        (task.attempts ??= []).push(attempt);
        task.attempt = number;
        task.status = 'running';
        task.startedAt = attempt.startedAt;
        task.endedAt = undefined;
        this.store.put('run', run);
        this.emit(run, 'task.attempt_started', task.label, { attemptId: attempt.id, number, requestedRouteId: attempt.requestedRouteId }, task.id);
        return attempt;
    }
    finishAttempt(run: Run, task: AgentTask, attempt: TaskAttempt, status: TaskAttempt['status'], error?: string): void {
        attempt.status = status;
        attempt.error = error;
        attempt.finishedAt = now();
        this.store.put('run', run);
        this.emit(run, 'task.attempt_finished', task.label, { attemptId: attempt.id, status, routeId: attempt.routeId }, task.id);
    }
    interruptAttempts(run: Run, status: 'interrupted' | 'cancelled', reason: string): void {
        for (const task of run.tasks) {
            const attempt = task.attempts?.at(-1);
            if (attempt?.status === 'running') this.finishAttempt(run, task, attempt, status, reason);
        }
    }
    beginOperation(run: Run, task: AgentTask, kind: RunOperation['kind'], label: string, digest: string, workspaceDigest?: string, prefix: 'op' | 'trash' = 'op', resource?:RunOperation['resource'], download?:RunOperation['download']): RunOperation {
        const operation: RunOperation = { id: id(prefix), taskId: task.id, attemptId: task.attempts?.at(-1)?.id, kind, label, digest, workspaceDigest, resource: structuredClone(resource ?? task.worktree?.resource ?? run.spec?.resource), download, state: 'dispatched', startedAt: now() };
        const targetId = run.spec?.targetId ?? this.store.get<Project>('project', run.projectId)?.targetId;
        if (['write', 'command', 'verify', 'deploy','promotion','cleanup'].includes(kind) && this.config.targets.some(target => target.id === targetId && target.kind === 'ssh')) operation.remoteOperationId = operation.id;
        (run.operations ??= []).push(operation);
        this.store.put('run', run);
        this.emit(run, 'operation.started', label, { operationId: operation.id, attemptId: operation.attemptId, kind, digest }, task.id);
        return operation;
    }
    updateOperation(run: Run, operation: RunOperation, state: RunOperation['state']): void {
        operation.state = state;
        if (run.mode === 'chat' && (state === 'awaiting_approval' || state === 'running' || state === 'dispatched')) {
            const action = run.tasks.find(task => task.id === operation.taskId)?.actions?.find(item => item.id === operation.id);
            if (action) action.status = state === 'dispatched' && operation.download?.queued ? 'pending' : state;
        }
        this.store.put('run', run);
        this.emit(run, 'operation.updated', operation.label, { operationId: operation.id, attemptId: operation.attemptId, state, evidenceId: operation.evidenceId }, operation.taskId);
    }
    finishOperation(run: Run, operation: RunOperation, state: RunOperation['state'], evidenceId?: string): void {
        if (operation.download?.queued) delete operation.download.queued;
        operation.finishedAt = now();
        operation.evidenceId = evidenceId;
        this.updateOperation(run, operation, state);
    }
    async controllerOperation(run: Run, task: AgentTask, kind: 'verify' | 'deploy', label: string, executeOperation: (operation: RunOperation) => Promise<ExecutionResult>, evidenceKind: 'test' | 'deployment', workspaceDigest?: string): Promise<ExecutionResult> {
        const operation = this.beginOperation(run, task, kind, label, sha256(JSON.stringify([run.spec?.definitionDigest, run.verification?.digest, kind, label])), workspaceDigest);
        try {
            const result = await executeOperation(operation);
            const evidence = this.evidence(run, task, evidenceKind, label, result.ok, result.output, { execution: result.evidence, operationId: operation.id, denied: result.denied, result: result.data });
            const deployment = result.evidence.find(e => e.kind === 'deployment');
            const uncertain = result.evidence.some(e => e.cancelled || e.timedOut) && (kind === 'verify' || deployment?.rollback !== 'succeeded');
            this.finishOperation(run, operation, uncertain ? 'uncertain' : result.denied ? 'denied' : result.ok ? 'succeeded' : 'failed', evidence.id);
            if (uncertain) throw new AppError(409, 'EXECUTION_UNCERTAIN', 'Operazione interrotta: riconcilia l’esito prima di continuare.');
            return result;
        } catch (error) {
            if (!operation.finishedAt) this.finishOperation(run, operation, uncertainCodes.has(String((error as { code?: string })?.code)) ? 'uncertain' : 'failed');
            throw error;
        }
    }
    async snapshot(project: Project, signal: AbortSignal): Promise<WorkspaceRevision> {
        const result = await execute({ target: this.target(project), workspace: project.workspace, operation: { kind: 'snapshot' }, signal, approve: async () => false });
        const revision = result.data as WorkspaceRevision | undefined;
        assert(result.ok && revision && /^[0-9a-f]{64}$/u.test(revision.digest), 409, 'WORKSPACE_REVISION', 'Il runner non ha restituito una revisione verificabile del workspace.');
        return revision;
    }
    async worktreeMutation<T>(run: Run, project: Project, label: string, action: (operationId?:string)=>Promise<T>, task?: AgentTask):Promise<T> {
        if (this.target(project).kind !== 'ssh') return action();
        await this.assertExecutionWritable(project,run);
        const owner = task ?? this.task(run,label,'tester',label,'service',[]);
        if (!task) { owner.status='running'; run.tasks.push(owner); }
        const operation=this.beginOperation(run,owner,'command',label,sha256(JSON.stringify([run.id,project.workspace,label,run.worktree?.candidateCommit])));
        operation.resource=await canonicalWorkspaceResource(this.target(project),project.workspace);
        this.store.put('run',run);
        try {
            const value=await action(operation.id);
            if (!task) { owner.status='succeeded'; owner.endedAt=now(); }
            const evidence=this.evidence(run,owner,'tool',label,true,label,{operationId:operation.id});
            this.finishOperation(run,operation,'succeeded',evidence.id);
            return value;
        } catch (error) {
            if (!task) { owner.status='failed'; owner.error=safeError(error); owner.endedAt=now(); }
            this.finishOperation(run,operation,uncertainCodes.has(String((error as {code?:string}).code)) ? 'uncertain' : 'failed');
            throw error;
        }
    }
    private async changedPathsSnapshot(project: Project, run: Run, signal: AbortSignal, requireChanges: boolean): Promise<WorkspaceRevision> {
        // A home directory can contain unrelated repositories, credentials and model weights.
        // The audit follows the paths changed by authorized tools and never scans the full tree.
        const target = this.target(project), workspace = project.workspace;
        const files = await candidateOutput(target, workspace, run, this.store, signal, false);
        const directories = new Set<string>();
        for (const operation of run.operations ?? []) {
            if (operation.state !== 'succeeded' || !operation.evidenceId) continue;
            const evidence = this.store.get<Evidence>('evidence', operation.evidenceId);
            const directory = evidence?.details?.directory as { path?: string } | undefined;
            if (evidence?.ok && evidence.runId === run.id && evidence.title === 'create_directory' && typeof directory?.path === 'string') directories.add(directory.path);
        }
        assert(files.length || directories.size || !requireChanges && !requestsWorkspaceChange(run.goal), 409, 'DELIVERY_MISSING', 'La squadra deve produrre la modifica richiesta nel workspace.');
        const entries: Array<[string, string]> = [];
        for (const path of [...directories].sort()) {
            const result = await execute({target, workspace, operation:{kind:'inspect-workbench-entry',path}, signal, approve:async()=>false});
            const entry = result.data as WorkbenchEntryIdentity | undefined;
            assert(result.ok && entry?.kind === 'directory', 409, 'DELIVERY_CHANGED', 'La directory osservata non è più disponibile: ' + path);
            entries.push([path, entry.identity]);
        }
        return { digest: sha256(JSON.stringify([run.spec?.resource, files.map(file => [file.path,file.sha256]), entries])) };
    }
    async verificationRecipe(run: Run, task: AgentTask, project: Project, recipeId: string, label: string, signal: AbortSignal, workspaceDigest?: string): Promise<ExecutionResult> {
        const target = this.target(project);
        const expectedRecipeDigest = recipeDigest(target, 'verify', recipeId);
        await this.assertExecutionWritable(project, run);
        await this.captureResource(project, run);
        return this.controllerOperation(run, task, 'verify', label, operation => execute({
            target, workspace: project.workspace, operation: { kind: 'verify', recipeId, expectedRecipeDigest }, signal, operationId: operation.id, assertWritable: () => this.assertExecutionWritable(project, run),
            approve: async () => false, onEvent: e => this.emit(run, 'tool.status', e.message, { kind: e.kind }, task.id)
        }), 'test', workspaceDigest);
    }
    async captureCandidate(user: User, project: Project, run: Run, signal: AbortSignal): Promise<void> {
        const worktree = run.worktree!;
        await this.assertExecutionWritable(project, run);
        const candidate = await this.worktreeMutation(run, project, 'Registra candidato Git', key => createCandidate(this.target(project), worktree, run.id, signal, key));
        worktree.state = 'active';
        if (worktree.candidateCommit !== candidate.commit || !worktree.reviewArtifactId) {
            worktree.promotedRef = undefined;
            worktree.promotedDigest = undefined;
            worktree.promotedAt = undefined;
            worktree.promotedBy = undefined;
            const note = candidate.truncated ? 'Il diff supera il limite di anteprima. Il riferimento Git conserva il diff completo.\n\n' : '';
            const text = `Git base: ${worktree.baseCommit}\nCommit candidato: ${candidate.commit}\nRiferimento: ${candidate.ref}\n\n${note}${candidate.diff}`;
            const artifact = this.knowledge.addArtifact(user, project.id, `diff-${run.id}-${candidate.commit.slice(0, 12)}.patch`, text, 'deliverable', run.id);
            worktree.reviewArtifactId = artifact.id;
        }
        worktree.candidateCommit = candidate.commit;
        worktree.candidateRef = candidate.ref;
        worktree.changedFiles = candidate.files;
        this.store.put('run', run);
        this.emit(run, 'worktree.candidate', 'Diff e commit candidato', { commit: candidate.commit, baseCommit: worktree.baseCommit, ref: candidate.ref, artifactId: worktree.reviewArtifactId, files: candidate.files.slice(0, 200), truncated: candidate.truncated });
    }
    async recordVerification(user: User, project: Project, run: Run, revision: WorkspaceRevision, evidenceIds: string[], signal:AbortSignal, outputFiles?: DeliveredFiles, conclusion?: string): Promise<void> {
        const definitionDigest = run.spec?.definitionDigest ?? this.definitionDigest(project)!;
        const candidateCommit = run.worktree?.candidateCommit;
        const receipt: NonNullable<Run['verification']> = { digest: sha256(JSON.stringify([revision.digest, revision.artifactDigest, definitionDigest, candidateCommit])), artifactDigest: revision.artifactDigest, workspaceDigest: revision.digest, definitionDigest, gitCommit: revision.gitCommit, candidateCommit, verifiedAt: now(), evidenceIds, ...(outputFiles ? { outputFiles } : {}) };
        if(run.spec?.releaseProfile){
            assert(run.worktree,409,'RC_WORKTREE','La distinta richiede un worktree verificato.');
            const {modules,critical}=await inspectReleaseTree(this.target(project),run.worktree,run.spec.releaseProfile,signal);
            receipt.deliveryBill=candidateBill(this.store,run,receipt,modules,reviewEvidence(this.store,run,critical));
        }
        run.verification=receipt;
        if (run.worktree?.promotedDigest === run.verification.digest) run.worktree.state = 'promoted';
        run.verificationPassed = true;
        run.verification.artifactId = this.deliveryReport(user, project, run, 'verifica');
        this.store.transaction(() => {
            this.store.put('run', run);
            if (conclusion) this.finalMessage(run, conclusion, outputFiles?.map(file => file.artifactId));
        });
        this.emit(run, 'verification.recorded', 'Revisione del workspace verificata', { ...run.verification });
    }
    evidence(run: Run, task: AgentTask | undefined, kind: Evidence['kind'], title: string, ok: boolean, output: string, details?: Record<string, unknown>): Evidence {
        const attempt = task?.attempts?.at(-1);
        const e: Evidence = { id: id('ev'), projectId: run.projectId, runId: run.id, taskId: task?.id, kind, title, ok, output: output.slice(0, 64000), createdAt: now(), details: { ...details, attemptId: attempt?.id } };
        if (task && details?.operationId && (Array.isArray(details.fileChanges) || details.fileChangesUnavailable)) {
            const operation = run.operations?.find(item => item.taskId === task.id && item.id === details.operationId);
            if (operation && details.fileChangesUnavailable === true) operation.fileChangesUnavailable = true;
            if (operation && Array.isArray(details.fileChanges)) {
                const changes = details.fileChanges.filter(isFileObservation);
                operation.fileChanges = changes.slice(0, 256).map(change => ({path:change.path,
                    kind:change.sha256 === null ? 'deleted' : change.beforeSha256 === null ? 'created' : 'modified'}));
                if (changes.length > 256 || details.fileChangesTruncated === true) operation.fileChangesTruncated = true;
            }
        }
        task?.evidenceIds.push(e.id);
        if (attempt) (attempt.evidenceIds ??= []).push(e.id);
        this.store.transaction(() => { this.store.put('evidence', { ...e, ownerId: run.ownerId }); this.store.put('run', run); });
        this.emit(run, 'evidence.created', title, { evidenceId: e.id, ok, attemptId: attempt?.id, operationId: details?.operationId }, task?.id);
        return e;
    }
    deliveryReport(user:User,project:Project,run:Run,stage:'verifica'|'rilascio'):string | undefined {
        const evidence=this.store.evidenceForRun(run,'report');
        const cell=(value:string)=>value.replaceAll('|','\\|').replace(/[\r\n]+/g,' ');
        const text=[`# ${project.name} · ${stage}`,`\nMissione: ${run.id}\nMessaggio di origine: ${run.sourceMessageId??'non registrato'}\nData: ${now()}`,`\n## Obiettivo\n\n${run.goal}`,`\n## Risultato\n\n${run.summary??''}`,`\nDistribuzione verificata: ${run.releasedAt??'non eseguita'}\nTarget: ${project.targetId??'non configurato'}\nVerifica SHA256: ${run.verification?.digest??'non registrata'}\nWorkspace SHA256: ${run.verification?.workspaceDigest??'non registrato'}\nCommit verificato: ${run.verification?.gitCommit??'non rilevato'}`,...(run.verification?.deliveryBill ? ['\n## Distinta del candidato\n\n'+'```json\n'+JSON.stringify(run.verification.deliveryBill,null,2)+'\n```'] : []),`\n## Squadra\n\n| Agente | Ruolo | Modello richiesto dal planner | Rotta richiesta | Rotta effettiva | Stato |\n|---|---|---|---|---|---|`,...run.tasks.map(t=>`| ${cell(t.label)} | ${t.role} | ${cell(t.plannerModel?.label ?? 'Default')} | ${cell(t.routing?.requestedRouteId ?? t.plannerModel?.requestedRouteId ?? t.routeId)} | ${cell(t.routing?.chosenRouteId ?? '—')} | ${t.status} |`),`\n## Evidenze osservate\n`,...evidence.filter(e=>['test','review','deployment'].includes(e.kind)).map(e=>`### ${e.title}\n\nID: ${e.id}\nEsito: ${e.ok?'positivo':'negativo'}\nData: ${e.createdAt}\n\n\`\`\`text\n${e.output.slice(0,6000).replaceAll('```','~~~')}\n\`\`\``),`\n## Limite della verifica\n\nIl risultato attesta le ricette e il controllo health configurati, dalla macchina di esecuzione. Non certifica ogni possibile comportamento o la raggiungibilità da qualsiasi rete.`].join('\n');
        try { const artifact=this.knowledge.addArtifact(user,project.id,`${stage}-${run.id}.md`,text.slice(0,250000),'deliverable',run.id);this.emit(run,'artifact.created',artifact.name,{artifactId:artifact.id, verificationDigest: run.verification?.digest}); return artifact.id; }
        catch(error){this.emit(run,'artifact.warning','Report non salvato; evidenze conservate nel registro.',{error:safeError(error)});}
    }
    editorCommandTurn(run: Run) {
        if (!run.spec?.editorWorkspace?.sessionId || !run.permissions.commands) return;
        assert(this.editorWorkspaces,409,'EDITOR_AUTOMATIC','Sessione locale non disponibile.');
        return this.editorWorkspaces.automaticTurn(run);
    }
    async approveExecution(run: Run, task: AgentTask, a: ExecutionApproval, signal: AbortSignal, operation?: RunOperation, call?: ToolCall, installation = false, wait?: ApprovalWindow, sandbox?: ExecutionTarget['commandSandbox'], verifiedChild?: string, directServer=false): Promise<boolean> { if (a.kind === 'deployment')
        return false;
        const level = turnLevel(this.store,run,a.kind);
        const scope = approvalWorkspace(run,task);
        const scopedChild = scope==='.' && !!verifiedChild && !!run.spec?.serverId && !!run.spec.serverDirectory &&
            sandbox==='linux-bwrap-v1' && a.kind==='command' && operation?.kind==='command' && call?.name==='run_command' &&
            a.workspace===verifiedChild && operation.executionWorkspace===verifiedChild;
        const inScope = (a.workspace===scope || scopedChild) && a.targetId===run.spec?.targetId;
        if(Boolean(a.serverCommandDigest)!==directServer)return false;
        if(directServer && (!inScope || level!==approvalLevel.full || !nativeServerTurn(this.store,run,task,a.targetId) ||
            !a.serverCommandDigest || call?.name!=='run_command' || a.kind!=='command' ||
            operation?.kind!=='command' || a.requiresExplicitApproval!==true))return false;
        const unattended = inScope && level===approvalLevel.full && a.kind==='command' &&
            a.requiresExplicitApproval===true && operation?.kind==='command' && call?.name==='run_command' &&
            unattendedCommandTurn(this.store,run,task);
        const eligible = level>=approvalLevel.automatic && inScope && (!installation || unattended);
        let explicitCommand = false, scopedCommand = false;
        if (call?.name === 'run_command') {
            try {
                const args=JSON.parse(call.arguments);
                explicitCommand=typeof args.executable==='string';
                // Only legacy grants and Automatic classify individual commands.
                // The executor has already validated the process and bound its digest.
                scopedCommand=explicitCommand && (unattended ||
                    projectCommand(args,sandbox==='linux-bwrap-v1' || a.verifiedGitDirectory===true,
                        directServer,level===approvalLevel.full));
            } catch { return false; }
        }
        // Full Access inherits every automatic path. Verified server isolation
        // adds direct processes at level 3. Never substitute it for editor consent.
        const process = eligible && scopedCommand && a.kind==='command' && a.requiresExplicitApproval===true &&
            operation?.kind==='command';
        const editorGrant = process && a.targetId===editorTargetId(run.projectId) && this.editorCommandTurn(run);
        const sandboxGrant = process && level===approvalLevel.full && !run.spec?.editorWorkspace && sandbox==='linux-bwrap-v1';
        const granted = editorGrant || sandboxGrant || (process && directServer) || (eligible && !a.requiresExplicitApproval && !explicitCommand);
        if (granted) {
            if (operation && run.fullAccess) operation.fullAccessApproved=true;
            this.emit(run, 'approval.granted', a.title, {
                kind: a.kind, digest: a.digest, source: run.fullAccess ? 'full-access' : editorGrant ? 'editor-turn' : 'run-grant'
            }, task.id);
            if (operation) this.updateOperation(run, operation, 'running');
            return true;
        }
        if (run.background && operation && call) return this.parkedApproval(run, task, a, signal, operation, call);
        const accepted=await this.approval(run, task, a.kind, installation ? 'Conferma installazione · '+a.title : a.title, a.detail, signal, operation, a.digest, wait);
        // The native grant can expire while the prompt is open. Send an explicit
        // denial so the SSH runner can close its receipt before the write fence.
        return accepted && (!directServer || nativeServerTurn(this.store,run,task,a.targetId));
    }
    approvedToolCall(run:Run,task:AgentTask): {approval:Approval;call:ToolCall}|undefined {
        if (!run.background) return;
        const approval=this.store.all<Approval>('approval').find(a=>a.runId===run.id && a.taskId===task.id && a.parkedOperationDigest && !a.consumedByOperationId &&
            ['approved','denied'].includes(a.status) && Date.parse(a.expiresAt)>Date.now());
        const value=approval && this.store.secret('parked-tool:'+approval.id);
        if (approval && value) return {approval,call:JSON.parse(value) as ToolCall};
    }
    expireParkedApproval(approval:Approval):void {
        this.store.transaction(()=>{
            this.store.put('approval',{...approval,status:'expired',decidedAt:now()});
            this.store.removeSecret('parked-tool:'+approval.id);
        });
    }
    private parkedApproval(run: Run, task: AgentTask, request: ExecutionApproval, signal: AbortSignal, operation: RunOperation, call:ToolCall): boolean {
        signal.throwIfAborted();
        const time = Date.now();
        const previous = this.store.all<Approval>('approval').find(a => a.runId === run.id && a.taskId === task.id && a.kind === request.kind &&
            a.parkedOperationDigest === operation.digest && a.digest === request.digest && !a.consumedByOperationId && Date.parse(a.expiresAt) > time);
        if (previous?.decidedBy && ['approved','denied'].includes(previous.status)) {
            const decider = this.store.get<User>('user',previous.decidedBy);
            if (decider) {
                try { assertRunAccess(this.store, decider, run, 'approve'); }
                catch { previous.status = 'expired'; }
            } else previous.status = 'expired';
            previous.consumedByOperationId = operation.id;
            this.store.transaction(() => {
                this.store.put('approval',previous);
                this.store.removeSecret('parked-tool:'+previous.id);
                (operation.approvalIds ??= []).push(previous.id);
                if (previous.status === 'approved') this.updateOperation(run, operation, 'running');
                else this.store.put('run', run);
            });
            if (previous.status !== 'expired') return previous.status === 'approved';
        }
        const approval: Approval = previous?.status === 'pending' ? previous : {
            id:id('apr'), ownerId:run.ownerId, projectId:run.projectId, runId:run.id, taskId:task.id,
            title:request.title, detail:request.detail, kind:request.kind as 'write'|'command', status:'pending',
            createdAt:now(), expiresAt:run.background!.deadlineAt, operationId:operation.id, digest:request.digest,
            parkedOperationDigest:operation.digest
        };
        this.store.transaction(() => {
            this.store.put('approval',approval);
            this.store.setSecret('parked-tool:'+approval.id,JSON.stringify(call));
            (operation.approvalIds ??= []).push(approval.id);
            this.updateOperation(run,operation,'awaiting_approval');
        });
        if (!previous || previous.id !== approval.id) this.emit(run,'approval.created',approval.title,{approvalId:approval.id,operationId:operation.id,digest:approval.digest},task.id);
        return false;
    }
    async approval(run: Run, task: AgentTask, kind: Approval['kind'], title: string, detail: string, signal: AbortSignal, operation?: RunOperation, digest = sha256(detail), wait?: ApprovalWindow): Promise<boolean> {
        signal.throwIfAborted();
        assert(detail.length <= 1200000, 413, 'APPROVAL', 'Proposta troppo grande per essere approvata integralmente.');
        const active = this.active.get(run.id);
        const interactive = run.mode === 'chat' && (kind === 'write' || kind === 'command');
        if (interactive) active?.extendChatDeadline?.(true);
        const start = Date.now();
        const window = Math.min(interactive ? CHAT_APPROVAL_MS : 600_000, wait?.maxWaitMs ?? Infinity);
        // Leave time for the runner to return a no-effect receipt before the turn stops.
        const expires = Math.max(start, Math.min(start + window, (active?.deadlineAt ?? Infinity) - 1000));
        const a: Approval = { id: id('apr'), ownerId: run.ownerId, projectId: run.projectId, runId: run.id, taskId: task.id, kind, title, detail, status: 'pending', createdAt: new Date(start).toISOString(), expiresAt: new Date(expires).toISOString(), operationId: operation?.id, digest };
        if (kind==='write' && operation?.download?.request.sha256 && run.spec?.targetId) {
            const {workspace,request:{url,path,sha256}}=operation.download;
            a.download={targetId:run.spec.targetId,workspace,url,path,sha256};
        }
        this.store.put('approval', a);
        if (operation) {
            (operation.approvalIds ??= []).push(a.id);
            this.updateOperation(run, operation, 'awaiting_approval');
        }
        const decision = wait ? AbortSignal.any([signal, wait.signal]) : signal;
        return new Promise(resolve => {
            const done = (approved: boolean) => {
                if (!this.approvalWaiters.delete(a.id)) return;
                clearTimeout(timer);
                decision.removeEventListener('abort', abort);
                const current = this.store.require<Approval>('approval', a.id);
                if (current.status === 'pending') {
                    current.status = 'expired';
                    current.decidedAt = now();
                    this.store.put('approval', current);
                    if (operation && !signal.aborted) operation.approvalExpired = true;
                    this.emit(run, 'approval.expired', signal.aborted ? 'Richiesta chiusa' : 'Approvazione scaduta',
                        {approvalId:a.id,operationId:operation?.id},task.id);
                }
                const allowed = approved && current.status === 'approved' && !decision.aborted;
                if (allowed && operation) this.updateOperation(run, operation, operation.download?.queued ? 'dispatched' : 'running');
                resolve(allowed);
            };
            const abort = () => done(false);
            const timer = setTimeout(abort, Math.max(0,expires-Date.now()));
            this.approvalWaiters.set(a.id, done);
            decision.addEventListener('abort', abort, { once: true });
            this.emit(run, 'approval.created', title, { approvalId: a.id, operationId: operation?.id, digest, expiresAt:a.expiresAt }, task.id);
            if (decision.aborted || Date.now() >= expires) abort();
        });
    }
    decide(user: User, key: string, approved: boolean): Approval {
        const a = this.store.require<Approval>('approval', key);
        const run = this.store.require<Run>('run', a.runId);
        assertRunAccess(this.store, user, run, ['release','promotion','cleanup'].includes(a.kind) ? 'release' : 'approve');
        const parked = !!a.parkedOperationDigest && !!run.background && run.status === 'paused' && !this.active.has(run.id);
        assert(a.status === 'pending' && Date.parse(a.expiresAt) > Date.now() && (parked || this.approvalWaiters.has(key)), 409, 'EXPIRED', 'Approvazione non più attiva.');
        a.status = approved ? 'approved' : 'denied';
        a.decidedAt = now();
        a.decidedBy = user.id;
        this.store.transaction(() => {
            this.store.put('approval', a);
            if (parked && !this.store.all<Approval>('approval').some(other => other.runId === a.runId && other.parkedOperationDigest && other.status === 'pending' && Date.parse(other.expiresAt) > Date.now())) {
                run.background!.restartPending = true;
                this.store.put('run',run);
            }
        });
        this.store.emit({ ownerId: a.ownerId, projectId: a.projectId, runId: a.runId, taskId: a.taskId, type: 'approval.decided', data: { approvalId: a.id, operationId: a.operationId, digest: a.digest, approved, actorId: user.id } });
        if (parked) this.resumeBackgroundMissions();
        else this.approvalWaiters.get(key)!(approved);
        return a;
    }
    control(user: User, key: string, action: 'pause' | 'resume' | 'cancel', steer?: string, attachmentIds?: string[], resumeOptions?:ResumeOptions): Run {
        const stored = this.store.require<Run>('run', key);
        assertRunAccess(this.store, user, stored, 'steer');
        assert(user.id === stored.ownerId || !attachmentIds?.length, 403, 'ATTACHMENT_OWNER', 'Condividi esplicitamente gli allegati con il titolare prima di usarli nello steering.');
        if (attachmentIds?.length) {
            const chat = this.store.own<Conversation>(user, 'conversation', stored.conversationId);
            turnAttachments(this.store, user, chat, attachmentIds);
        }
        const active = this.active.get(key);
        const run = active?.run ?? stored;
        if (run.background) {
            if (action === 'resume') {
                assert(Date.parse(run.background.deadlineAt) > Date.now(), 409, 'MISSION_DEADLINE', 'Durata della missione terminata.');
                assert(!this.store.all<Approval>('approval').some(a => a.runId === run.id && a.parkedOperationDigest && a.status === 'pending' && Date.parse(a.expiresAt) > Date.now()), 409, 'APPROVAL_PARKED', 'Decidi le approvazioni in attesa prima di riprendere.');
            }
            if (steer || action === 'cancel') for (const a of this.store.all<Approval>('approval')) {
                if (a.runId !== run.id || !a.parkedOperationDigest || a.consumedByOperationId || a.status === 'expired') continue;
                this.expireParkedApproval(a);
            }
            delete run.background.restartPending;
            delete run.background.retryAt;
        }
        if (steer) {
            assert(!terminal.has(run.status), 409, 'STATE', 'Task già concluso.');
            assert(!run.operations?.some(op => op.state === 'uncertain'), 409, 'RECONCILIATION_REQUIRED', 'Riconcilia le operazioni incerte prima di modificare il piano.');
            assert(run.goal.length + steer.length < 128000, 413, 'CONTEXT', 'Obiettivo troppo lungo.');
            run.goal += `\n\nUSER STEERING (${now()}):\n${steer}`;
            const conversation = this.store.require<Conversation>('conversation', run.conversationId);
            const messageId = id('msg');
            conversation.messages.push({ id: messageId, role: 'user', authorLabel: user.name, text: steer, createdAt: now(), runId: run.id, status: 'complete', attachmentIds });
            conversation.updatedAt = now();
            this.store.put('conversation', conversation);
            const previous = run.checkpoint;
            // A replacement plan must not retain credit reserved for workers
            // which will never be dispatched. Used calls and output remain spent.
            for (const taskId of previous?.taskIds ?? []) {
                if (run.taskCallReservations) delete run.taskCallReservations[taskId];
                const task = run.tasks.find(item => item.id === taskId);
                if (task?.status === 'queued') {
                    task.status = 'cancelled';
                    task.error = 'Piano sostituito dallo steering dell’operatore.';
                    task.endedAt = now();
                }
            }
            if (run.taskCallReservations) delete run.taskCallReservations.$review;
            run.checkpoint = undefined;
            this.store.put('run', run);
            this.emit(run, 'user.steer', steer, { messageId, actorId: user.id, supersededPlan: previous });
        }
        if (action === 'resume') {
            assert(!run.operations?.some(op => op.state === 'uncertain'), 409, 'RECONCILIATION_REQUIRED', 'Riconcilia le operazioni incerte prima di riprendere.');
            if(run.mode==='chat') {
                resumeChat(this,this.editorWorkspaces,user,run,resumeOptions);
                this.emit(run,'user.run_control',action,{actorId:user.id});
                return presentRun(this.store,user,run);
            }
            assert(!active && ['paused', 'interrupted'].includes(run.status), 409, 'STATE', 'Il task non è riprendibile.');
            assert(!run.spec?.terminal || run.spec.terminal.kind === 'inspect' || !run.operations?.length, 409, 'TERMINAL_ALREADY_DISPATCHED',
                'L’operazione precedente è già registrata. Consulta il suo esito prima di richiederla di nuovo.');
            if (run.mode === 'mission') assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'La ripresa richiede un operatore.');
            assert(run.iteration < run.maxIterations, 409, 'BUDGET', 'Budget di iterazioni esaurito.');
            run.status = 'queued';
            run.phase = 'Ripresa con controllo delle evidenze';
            run.error = undefined;
            run.errorCode = undefined;
            const checkpoint = run.checkpoint;
            const currentTaskIds = new Set([checkpoint?.plannerTaskId, ...(checkpoint?.taskIds ?? []), checkpoint?.reviewTaskId, checkpoint?.verifyTaskId]);
            for (const task of run.tasks) if (currentTaskIds.has(task.id) && ['blocked', 'running', 'queued'].includes(task.status)) {
                task.control = undefined;
                task.status = 'queued';
                task.error = undefined;
                if (task.attempts?.length)
                    task.instruction += '\nResume from the persisted checkpoint. Inspect the current workspace and prior evidence before making changes. Never replay earlier side effects.';
            }
            this.save(run);
            this.launch(this.store.require<User>('user', run.ownerId), run);
        }
        else if (active) {
            active.requested = action;
            active.controller.abort(new Error(action));
            this.save(run);
        }
        else {
            assert(!terminal.has(run.status), 409, 'STATE', 'Task già concluso.');
            assert(run.mode==='chat' && action==='cancel' || !run.operations?.some(op => op.state === 'uncertain'), 409, 'RECONCILIATION_REQUIRED', 'Riconcilia le operazioni incerte prima di chiudere la missione.');
            run.status = action === 'cancel' ? 'cancelled' : 'paused';
            if (action === 'cancel') this.editorWorkspaces?.releaseAutomaticTurn(run);
            run.phase = action === 'cancel' ? 'Annullato' : 'In pausa';
            this.save(run);
        }
        this.emit(run, 'user.run_control', action, { actorId: user.id });
        return presentRun(this.store, user, run);
    }
    async reconcile(user: User, key: string, operationId: string, outcome: NonNullable<RunOperation['reconciliation']>['outcome'], note: string, executorStopped = false): Promise<Run> {
        assert(executorStopped === true, 409, 'EXECUTOR_STOP_REQUIRED', 'Conferma con evidenza che il vecchio esecutore sia terminato o non possa più modificare la risorsa.');
        assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'La riconciliazione richiede un operatore.');
        assert(!this.active.has(key), 409, 'STATE', 'Attendi che la missione sia ferma prima di riconciliare.');
        let run = this.store.own<Run>(user, 'run', key);
        let operation = run.operations?.find(op => op.id === operationId);
        note=note.trim();
        assert(note.length>=8 && note.length<=12000,400,'RECONCILIATION_NOTE','Descrivi cosa hai verificato sul server con almeno 8 caratteri.');
        assert(operation?.state === 'uncertain', 409, 'STATE', 'L’operazione selezionata non ha un esito incerto.');
        if (operation.kind === 'promotion' || operation.kind === 'cleanup') {
            const project = this.effectiveProject(user, run), target = this.target(project);
            const signal = AbortSignal.timeout(30_000);
            const unlock = await acquireWorkspace(target, project.workspace ?? '.', signal);
            try {
                const current = this.store.own<Run>(user, 'run', key);
                const gitOperation = current.operations?.find(item => item.id === operationId);
                const worktree = current.worktree, receipt = current.verification;
                assert(gitOperation?.state === 'uncertain' && (gitOperation.kind === 'promotion' || gitOperation.kind === 'cleanup'), 409, 'STATE', 'Operazione Git già riconciliata.');
                assert(worktree && receipt && gitOperation.digest === receipt.digest && worktree.candidateCommit === receipt.candidateCommit, 409, 'WORKTREE', 'Il candidato associato all’operazione è cambiato.');
                const observed = await inspectWorktreeEffect(target, project.workspace, worktree, current.id, gitOperation.kind, signal);
                assert(observed.applied === (outcome === 'applied'), 409, 'WORKTREE_OUTCOME', 'L’esito indicato non coincide con il riferimento Git e lo stato del worktree.');
                if (target.kind==='ssh' && gitOperation.remoteOperationId) {
                    const remote=await execute({target,workspace:project.workspace,operation:{kind:'reconcile_receipt',operationId:gitOperation.remoteOperationId,outcome,note,executorStopped:true,actorId:user.id},signal,approve:async()=>false}).catch(reconciliationError);
                    assert(remote.ok,409,'REMOTE_RECONCILIATION','Il runner non ha confermato la riconciliazione.');
                }
                const at = now();
                // A lost reply leaves the time of the original Git effect unknown.
                // The reconciliation records the observation time and its operator.
                if (gitOperation.kind === 'promotion') {
                    worktree.state = observed.applied ? 'promoted' : 'verified';
                    worktree.promotedRef = observed.applied ? observed.branch : undefined;
                    worktree.promotedDigest = observed.applied ? receipt.digest : undefined;
                    if (!observed.applied) { delete worktree.promotedAt; delete worktree.promotedBy; }
                } else {
                    worktree.state = observed.applied ? 'removed' : 'promoted';
                    if (!observed.applied) delete worktree.removedAt;
                }
                gitOperation.reconciliation = { outcome, note, actorId: user.id, decidedAt: at, executorStopped: true, evidence: observed.evidence };
                const task = current.tasks.find(item => item.id === gitOperation.taskId);
                if (task) { task.status = observed.applied ? 'succeeded' : 'failed'; task.endedAt = at; }
                current.phase = 'Esito Git riconciliato · ' + observed.evidence;
                const proof = this.evidence(current, task, 'tool', gitOperation.label, observed.applied, observed.evidence, { operationId, outcome, actorId: user.id });
                this.finishOperation(current, gitOperation, 'reconciled', proof.id);
                this.emit(current, 'operation.reconciled', note, { operationId, outcome, actorId: user.id }, gitOperation.taskId);
                return current;
            } finally { unlock(); }
        }
        const project = this.executionProject(this.effectiveProject(user, run), run), target = this.target(project);
        if (target.kind === 'ssh' && operation.remoteOperationId) {
            const receipt = await execute({ target, workspace: operation.executionWorkspace ?? operation.download?.workspace ?? project.workspace, operation: { kind: 'reconcile_receipt', operationId: operation.remoteOperationId, outcome, note, executorStopped: true, actorId: user.id }, signal: AbortSignal.timeout(30000), approve: async () => false }).catch(reconciliationError);
            run=this.store.own<Run>(user,'run',key);
            operation=run.operations?.find(op=>op.id===operationId);
            assert(!this.active.has(key) && operation?.state==='uncertain',409,'STATE','Esito già aggiornato. Ricarica il turno.');
            assert(receipt.ok, 409, 'REMOTE_RECONCILIATION', 'Il runner non ha confermato la riconciliazione. La risorsa resta in quarantena.');
        }
        operation.reconciliation = { outcome, note, actorId: user.id, decidedAt: now(), executorStopped: true,
            evidence: target.kind === 'ssh' && operation.remoteOperationId ? 'Ricevuta persistente verificata sul runner originale.' : target.kind === 'ssh' ? 'Operazione legacy senza ricevuta remota: verifica manuale dell’operatore; nessuna attestazione automatica del nodo.' : 'Verifica locale dell’operatore e conferma della fine dell’esecutore.' };
        this.updateOperation(run, operation, 'reconciled');
        this.emit(run, 'operation.reconciled', note, { operationId, outcome, actorId: user.id }, operation.taskId);
        if (!run.operations?.some(op => op.state === 'uncertain')) {
            if (run.mode==='chat' && terminal.has(run.status)) {
                run.phase='Turno chiuso · esito verificato';
                delete run.error;
                delete run.errorCode;
            } else if (operation.kind === 'deploy' && outcome === 'applied') {
                run.status = 'failed';
                run.phase = 'Rilascio confermato sul target · health check non attestato';
                run.error = run.phase;
            } else if (run.tasks.find(task => task.id === operation.taskId)?.role === 'release' && run.verificationPassed) {
                run.status = 'awaiting_release';
                run.phase = 'Esito riconciliato · serve una nuova autorizzazione al rilascio';
                run.error = undefined;
            } else {
                run.status = 'interrupted';
                run.phase = 'Esito riconciliato · ripresa disponibile';
                run.error = undefined;
            }
        }
        this.save(run);
        return presentRun(this.store,user,run);
    }
    setTaskRoute(user: User, key: string, routeId: string, accountSelection?: 'same-model'): Run {
        const saved = this.store.all<Run>('run').find(run => run.tasks.some(task => task.id === key));
        assert(saved, 404, 'NOT_FOUND', 'Task non trovato.');
        assertRunAccess(this.store, user, saved, 'steer');
        const actor = user;
        const actorId = user.id;
        user = this.store.require<User>('user', saved.ownerId);
        this.store.projectFor(user, saved.projectId);
        const run = this.active.get(saved.id)?.run ?? saved;
        const task = run.tasks.find(task => task.id === key)!;
        const control = this.taskControls.get(key);
        const waiting = !!run.background && run.status==='paused' && run.errorCode==='MISSION_MODEL_WAIT' && task.status==='blocked' &&
            !run.operations?.some(operation=>operation.state==='uncertain');
        assert((task.status === 'queued' || task.control === 'paused' || waiting) && (!control || control.initialAdmission), 409, 'STATE', 'Metti in pausa l’agente prima di cambiare modello.');
        assert(!run.spec?.workspaceWriter || task.routeId !== run.routeId || routeId === run.routeId && !accountSelection,
            409, 'WORKSPACE_MODEL', 'Il lavoro usa il modello scelto per l’invio. Scegli un altro modello in chat per un nuovo lavoro.');
        validateModelSelection(this.catalog, user, routeId, accountSelection);
        if (task.plannerModel) {
            const wanted = this.catalog.models(user).find(route=>route.id===routeId)!;
            const allowed = availableTaskModels(this.catalog,user,run);
            const model = allowed.find(option=>option.role===task.plannerModel!.role && (!task.roleId || option.roleId===task.roleId) && accountsForModel(this.catalog,wanted,[this.store.require<ModelRoute>('model',option.requestedRouteId)]).length);
            assert(model,409,'PLAN_MODEL_DENIED','Il modello selezionato non è ammesso dal progetto per questo ruolo.');
            task.operatorModel = {...model,requestedRouteId:routeId};
        }
        task.routeId = routeId;
        task.accountSelection = accountSelection ?? 'pinned';
        control?.initialAdmission?.abort();
        this.emit(run, 'task.model_changed', 'L’operatore ha selezionato il modello del task.', {routeId, accountSelection:task.accountSelection, actorId}, task.id);
        if (waiting) { delete run.background!.retryAt; run.background!.restartPending=true; }
        this.save(run);
        return presentRun(this.store, actor, run);
    }
    async manageWorktree(user: User, key: string, action: 'promote' | 'cleanup', verificationDigest?: string): Promise<Run> {
        const run = this.store.own<Run>(user, 'run', key);
        assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Operazione Git riservata agli operatori.');
        assert(!this.active.has(key), 409, 'STATE', 'La missione ha ancora un’operazione attiva.');
        assert(!run.operations?.some(op => op.state === 'uncertain'), 409, 'RESOURCE_QUARANTINED', 'Riconcilia l’effetto incerto prima di modificare il candidato Git.');
        const worktree = run.worktree;
        const receipt = run.verification;
        assert(worktree && receipt && worktree.candidateCommit === receipt.candidateCommit, 409, 'WORKTREE', 'Questo run non ha una consegna Git verificata.');
        if (action === 'promote') {
            assert(['succeeded', 'awaiting_release'].includes(run.status) && run.verificationPassed && ['verified', 'promoted'].includes(worktree.state), 409, 'STATE', 'La promozione richiede una consegna verificata.');
            assert(verificationDigest === receipt.digest, 409, 'VERIFICATION_CHANGED', 'Seleziona il digest della consegna verificata.');
        } else {
            assert(terminal.has(run.status) && ['promoted', 'removed'].includes(worktree.state), 409, 'STATE', 'Puoi pulire un worktree promosso quando il lavoro è concluso.');
            if (worktree.state === 'removed') return run;
        }
        const project = this.effectiveProject(user, run);
        const target = this.target(project);
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]);
        const promise = (async () => {
            const unlock = await acquireWorkspace(target, project.workspace ?? '.', signal);
            try {
                await this.assertExecutionWritable(project, run);
                await this.assertExecutionWritable(this.executionProject(project, run), run);
                await this.captureResource(project, run);
                if (action === 'promote') {
                    const revision = await this.snapshot(this.executionProject(project, run), signal);
                    assert(revision.digest === receipt.workspaceDigest && revision.gitCommit === receipt.candidateCommit, 409, 'WORKTREE_DRIFT', 'Il worktree è cambiato dopo la verifica. Il branch di origine è intatto.');
                    if (worktree.state === 'promoted') {
                        await promotedSource(target, project.workspace, worktree, signal);
                        return run;
                    }
                }
                const title = action === 'promote' ? 'Promozione Git' : 'Pulizia worktree';
                const kind = action === 'promote' ? 'promotion' : 'cleanup';
                const task = this.task(run, title, 'release', `${title} · ${receipt.candidateCommit}`, run.routeId, run.checkpoint?.verifyTaskId ? [run.checkpoint.verifyTaskId] : []);
                run.tasks.push(task);
                const attempt = this.beginAttempt(run, task);
                const operation = this.beginOperation(run, task, kind, title, receipt.digest, receipt.workspaceDigest);
                operation.attemptId = attempt.id;
                operation.finishedAt = undefined;
                const approval: Approval = { id: id('apr'), ownerId: user.id, projectId: run.projectId, runId: run.id, taskId: task.id, kind: operation.kind === 'promotion' ? 'promotion' : 'cleanup', title, detail: `${worktree.workspace} · ${receipt.candidateCommit}`, status: 'approved', createdAt: now(), expiresAt: now(), operationId: operation.id, digest: receipt.digest, decidedAt: now(), decidedBy: user.id };
                (operation.approvalIds ??= []).push(approval.id);
                this.store.put('approval', approval);
                this.updateOperation(run, operation, 'running');
                this.emit(run, 'approval.decided', title, { approvalId: approval.id, operationId: operation.id, digest: receipt.digest, actorId: user.id, approved: true }, task.id);
                try {
                    this.assertExecutionAuthority(run);
                    if (action === 'promote') {
                        worktree.promotedRef = await promoteCandidate(target, project.workspace, worktree, run.id, signal, operation.remoteOperationId);
                        worktree.promotedAt = now();
                        worktree.promotedBy = user.id;
                        worktree.promotedDigest = receipt.digest;
                        worktree.state = 'promoted';
                    } else {
                        await removeWorktree(target, project.workspace, worktree, run.id, signal, operation.remoteOperationId);
                        worktree.removedAt = now();
                        worktree.state = 'removed';
                    }
                    const proof = this.evidence(run, task, 'tool', title, true, worktree.promotedRef ?? title, { operationId: operation.id, commit: worktree.candidateCommit, branch: worktree.promotedRef, artifactId: worktree.reviewArtifactId });
                    this.finishOperation(run, operation, 'succeeded', proof.id);
                    task.status = 'succeeded';
                    task.endedAt = now();
                    this.finishAttempt(run, task, attempt, 'succeeded');
                    this.emit(run, action === 'promote' ? 'worktree.promoted' : 'worktree.removed', title, { operationId: operation.id, digest: receipt.digest, ref: worktree.promotedRef, commit: worktree.candidateCommit, actorId: user.id }, task.id);
                    this.save(run);
                    return run;
                } catch (error) {
                    const proof = this.evidence(run, task, 'tool', title, false, safeError(error), { operationId: operation.id });
                    this.finishOperation(run, operation, uncertainCodes.has(String((error as {code?:string}).code))?'uncertain':'failed', proof.id);
                    task.status = 'failed';
                    task.error = safeError(error);
                    task.endedAt = now();
                    this.finishAttempt(run, task, attempt, 'failed', task.error);
                    this.save(run);
                    throw error;
                }
            } finally {
                unlock();
            }
        })();
        this.active.set(key, { run, controller, promise: promise.then(() => undefined, () => undefined) });
        try { return await promise; }
        finally { this.active.delete(key); this.onTurnSettled?.(run); }
    }
    async release(user: User, key: string, verificationDigest?: string): Promise<Run> {
        const run = this.store.require<Run>('run', key);
        assertRunAccess(this.store, user, run, 'release');
        const actor = user;
        user = this.store.require<User>('user', run.ownerId);
        assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Ruolo operatore richiesto.');
        assert(!this.active.has(key) && run.status === 'awaiting_release' && run.verificationPassed, 409, 'STATE', 'Rilascio richiede verifiche superate e nessun task attivo.');
        assert(!run.verification || verificationDigest === run.verification.digest, 409, 'VERIFICATION_CHANGED', 'La verifica approvata è cambiata. Controlla la consegna aggiornata.');
        if (run.worktree) assert(run.worktree.state === 'promoted' && run.worktree.promotedDigest === run.verification?.digest, 409, 'WORKTREE_PROMOTION', 'Promuovi il commit candidato prima di rilasciare il worktree.');
        const project = this.executionProject(this.effectiveProject(user, run), run);
        const controller = new AbortController();
        const active: Active = { run, controller, promise: Promise.resolve() };
        this.active.set(key, active);
        active.promise = (async () => {
            let unlock: (() => void) | undefined;
            try {
                unlock = await acquireWorkspace(this.target(project), project.workspace ?? '.', controller.signal);
                await this.assertExecutionWritable(project, run); await this.captureResource(project, run);
                assertRunAccess(this.store, actor, run, 'release');
                if (run.verification) await this.deploy(user, project, run, controller.signal, { actorId: actor.id, digest: verificationDigest });
                else await this.verifyLegacyRelease(user, project, run, controller.signal);
            } catch (error) {
                const code = String((error as { code?: string })?.code);
                const uncertain = uncertainCodes.has(code);
                if (code === 'VERIFY_CHANGED') run.verificationPassed = false;
                run.status = uncertain || code === 'VERIFY_CHANGED' ? 'interrupted' : active.requested === 'cancel' ? 'cancelled' : active.requested === 'pause' ? 'paused' : controller.signal.aborted ? 'interrupted' : 'failed';
                run.error = safeError(error);
                run.phase = code === 'VERIFY_CHANGED' ? 'Workspace cambiato: riprendi per verificare la revisione attuale' : 'Rilascio non riuscito: controllare evidenze e rollback';
                for (const task of run.tasks) if (task.status === 'running') {
                    task.status = run.status === 'cancelled' ? 'cancelled' : uncertain ? 'blocked' : 'failed';
                    task.error = run.error;
                    task.endedAt = now();
                }
                this.interruptAttempts(run, run.status === 'cancelled' ? 'cancelled' : 'interrupted', run.error);
                this.save(run);
            } finally {
                unlock?.();
                this.active.delete(key);
                this.onTurnSettled?.(run);
            }
        })();
        return presentRun(this.store, actor, run);
    }
    async verifyLegacyRelease(user: User, project: Project, run: Run, signal: AbortSignal): Promise<void> {
        assert(project.verifyRecipeIds.length > 0, 409, 'VERIFICATION_REQUIRED', 'Configura ricette di verifica eseguibili per questa consegna.');
        run.status = 'verifying';
        run.phase = 'Verifica della revisione per una consegna importata';
        const task = this.task(run, 'Verifica consegna importata', 'tester', run.phase, run.routeId, []);
        run.tasks.push(task);
        const attempt = this.beginAttempt(run, task);
        this.save(run);
        for (const recipeId of project.verifyRecipeIds) {
            const result = await this.verificationRecipe(run, task, project, recipeId, recipeId, signal);
            assert(result.ok, 409, 'VERIFY_CHANGED', 'La consegna importata non supera più le verifiche.');
        }
        const revision = await this.snapshot(project, signal);
        task.status = 'succeeded';
        task.endedAt = now();
        this.finishAttempt(run, task, attempt, 'succeeded');
        await this.recordVerification(user, project, run, revision, task.evidenceIds, signal);
        run.status = 'awaiting_release';
        run.phase = 'Revisione verificata · autorizza il rilascio di questa consegna';
        this.save(run);
    }
    async deploy(user: User, project: Project, run: Run, signal: AbortSignal, explicit?: { actorId: string; digest?: string }): Promise<void> {
        assert(['admin', 'operator'].includes(user.role) && (explicit || run.permissions.deploy) && run.verificationPassed && project.deploymentRecipeId, 403, 'RELEASE', 'Gate rilascio non soddisfatto.');
        const releaseAuthority = () => { if (explicit) assertRunAccess(this.store, this.store.require<User>('user', explicit.actorId), run, 'release'); };
        releaseAuthority();
        const recipeId = project.deploymentRecipeId;
        const receipt = run.verification;
        const source = run.spec ? { ...project, workspace: run.spec.workspace } : project;
        assert(receipt && receipt.definitionDigest === this.definitionDigest(source), 409, 'VERIFICATION_REQUIRED', 'Serve una verifica della revisione e della ricetta prima del rilascio.');
        if (run.worktree) await promotedSource(this.target(project), source.workspace, run.worktree, signal);
        assert(!explicit?.digest || explicit.digest === receipt.digest, 409, 'VERIFICATION_CHANGED', 'La verifica approvata è cambiata. Controlla la consegna aggiornata.');
        await this.assertExecutionWritable(project, run);
        assert(receipt.artifactDigest, 409, 'VERIFY_CHANGED', 'Consegna precedente alla verifica degli artefatti: ripeti test e build prima del rilascio.');
        const releaseRevision = await this.snapshot(project, signal);
        assert(releaseRevision.artifactDigest === receipt.artifactDigest && releaseRevision.digest === receipt.workspaceDigest, 409, 'VERIFY_CHANGED', 'Il workspace è cambiato dopo la verifica. Rilascio bloccato.');
        run.status = 'deploying';
        run.phase = 'Rilascio e verifica health';
        const t = this.task(run, 'Release controller', 'release', 'Eseguire ricetta approvata e health check', run.routeId, run.checkpoint?.verifyTaskId ? [run.checkpoint.verifyTaskId] : []);
        run.tasks.push(t);
        const attempt = this.beginAttempt(run, t);
        this.save(run);
        // Workspace may have changed while awaiting release: repeat the project's real checks under the lease.
        for (const recipeId of project.verifyRecipeIds) {
            const verified = await this.verificationRecipe(run, t, project, recipeId, 'Pre-rilascio · ' + recipeId, signal);
            assert(verified.ok, 409, 'VERIFY_CHANGED', 'Il workspace non supera più le verifiche. Rilascio bloccato.');
        }
        const target = this.target(project);
        const expectedRecipeDigest = recipeDigest(target, 'deploy', recipeId);
        const result = await this.controllerOperation(run, t, 'deploy', 'Rilascio e health check', operation => execute({ target, workspace: project.workspace, operation: { kind: 'deploy', recipeId, expectedWorkspaceDigest: receipt.workspaceDigest, expectedArtifactDigest: receipt.artifactDigest, expectedRecipeDigest }, signal, operationId: operation.id, assertWritable: async () => { releaseAuthority(); await this.assertExecutionWritable(project, run); }, recordStep: async step => {
            const existing = (operation.steps ??= []).findIndex(item => item.id === step.id);
            if (existing < 0) operation.steps.push(structuredClone(step)); else operation.steps[existing] = structuredClone(step);
            this.store.put('run', run);
            this.emit(run, 'deployment.step', `${step.phase === 'rollback' ? 'Ripristino' : 'Rilascio'} · ${step.recipeId}`, { operationId: operation.id, stepId: step.id, state: step.state, phase: step.phase }, t.id);
        }, approve: async approval => {
            if (approval.kind !== 'deployment' || signal.aborted) return false;
            releaseAuthority();
            this.assertExecutionAuthority(run);
            const authorization: Approval = { id: id('apr'), ownerId: run.ownerId, projectId: run.projectId, runId: run.id, taskId: t.id, kind: 'release', title: approval.title, detail: approval.detail, createdAt: now(), expiresAt: now(), status: 'approved', operationId: operation.id, digest: receipt.digest, decidedAt: now(), decidedBy: explicit?.actorId ?? run.ownerId };
            (operation.approvalIds ??= []).push(authorization.id);
            this.store.put('approval', authorization);
            this.updateOperation(run, operation, 'running');
            this.emit(run, 'approval.decided', approval.title, { approvalId: authorization.id, operationId: operation.id, digest: receipt.digest, approvalDigest: approval.digest, workspaceDigest: receipt.workspaceDigest, actorId: authorization.decidedBy, approved: true }, t.id);
            return true;
        }, onEvent: e => this.emit(run, 'deployment.status', e.message, { operationId: operation.id }, t.id) }), 'deployment');
        t.status = result.ok ? 'succeeded' : 'failed';
        t.endedAt = now();
        t.output = result.output;
        this.finishAttempt(run, t, attempt, t.status);
        if (!result.ok && !result.evidence.some(e => e.kind === 'deployment') && (await this.snapshot(project, signal)).digest !== receipt.workspaceDigest) {
            throw new AppError(409, 'VERIFY_CHANGED', 'Il workspace è cambiato durante la preparazione del rilascio.');
        }
        assert(result.ok, 502, 'DEPLOYMENT', 'Verifica del rilascio fallita; controllare evidenza rollback.');
        run.status = 'succeeded';
        run.phase = 'Distribuito · health check superato';
        run.releasedAt = now();
        this.deliveryReport(user,project,run,'rilascio');
        this.finalMessage(run, 'Rilascio eseguito. Il controllo health configurato ha risposto correttamente dal nodo di esecuzione. Le evidenze e l’eventuale rollback sono disponibili nel pannello Rilasci.');
        this.save(run);
    }
    finalMessage(run: Run, text: string, attachmentIds?: string[]): void {
        const c = this.store.require<Conversation>('conversation', run.conversationId);
        const webResearch = c.messages.some(message => message.runId === run.id && message.webResearch) ? undefined : this.observedWebResearch(run);
        c.messages.push({ id:id('msg'), role:'assistant', text, createdAt:now(), routeId:run.routeId, runId:run.id, status:'complete', attachmentIds, webResearch });
        c.updatedAt = now(); this.store.put('conversation', c);
    }
    async idle(key: string): Promise<void> { await this.active.get(key)?.promise; }
    async close(): Promise<void> {
        this.store.events.off('event',this.teamProfileChanged);
        for (const a of this.active.values()) {
            if (a.run.background && !a.requested && a.run.status !== 'deploying') a.run.background.restartPending = true;
            a.controller.abort(new Error('Coordinator shutting down'));
        }
        await Promise.allSettled([...this.active.values()].map(a => a.promise));
    }
}
