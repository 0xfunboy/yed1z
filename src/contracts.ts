/** Shared product contract. Runtime, browser and VS Code are authored in TypeScript. */
import type { WebResearch } from './shared/web-research.ts';
/** Fixed handoffs to the current editor window; these do not identify an execution target. */
export type IdeSurface = 'explorer' | 'sourceControl' | 'remoteExplorer';
export interface IdeSurfaceAvailability {
    surface: IdeSurface;
    available: boolean;
    reason?: 'command-unavailable';
}
export interface ControlRoomLink {
    view: 'workspace' | 'servers' | 'control';
    projectId?: string;
}
/** Discoverable argument names only. A chat must still obtain its own scoped tools. */
export interface SettingsTool {
    kind: 'mcp' | 'studio' | 'workspace' | 'web' | 'media' | 'models' | 'infrastructure' | 'team';
    name: string;
    required: string[];
    optional: string[];
}
export type { RouteAvailability, RouteDecision } from './routing-types.ts';
export type * from './media-contracts.ts';
export type { ConnectionInput, ConnectionResult, ConnectionOptions, ConnectionDetection, ConnectionPreset } from './connection-types.ts';
export type { ProviderLoadObservation } from './load-types.ts';
export type { TeamProfile, RoleDefinition, TeamLimits, TaskWorktree, TaskIntegrationReceipt, TaskMessage, TaskDelegation, TaskPage, TaskMessagePage } from './team-contracts.ts';
export type { ProviderAccessPolicy, ProviderAccessIssue } from './provider-access.ts';
export type { RunCapability, RunGrant, RunAccess, RunAccessView } from './run-access.ts';
export type RequestedMode = 'auto' | 'chat' | 'mission';
export interface IntelligentPolicy {
    preference: 'balanced' | 'prefer-local' | 'local-only';
    saveQuota: boolean;
    switchModel: boolean;
    parallel: boolean;
    resume: boolean;
    compact: boolean;
    reevaluateSeconds: number;
    reservePercent: number;
}
export interface RoutingPreferences {
    waitOnly?: boolean;
    intelligent?: IntelligentPolicy;
    intentRouting?: boolean;
    accountSelection?: 'same-model';
    strategy: 'auto' | 'pinned';
    fallbackRouteIds: string[];
    maxWaitMs?: number;
    optimization?: 'ordered' | 'least-cost' | 'fastest';
    inputTokensEstimate?: number;
    outputTokensEstimate?: number;
    minimumQualityTier?: number;
}
/** Wire-only overrides. Null clears a previously saved optional preference;
 * runtime state stores only the normalized RoutingPreferences. */
export type RoutingPreferencesInput = Partial<Omit<RoutingPreferences,
    'maxWaitMs' | 'inputTokensEstimate' | 'outputTokensEstimate' | 'minimumQualityTier' | 'optimization'>> & {
    turnOnly?: boolean;
    maxWaitMs?: number | null;
    inputTokensEstimate?: number | null;
    outputTokensEstimate?: number | null;
    minimumQualityTier?: number | null;
    optimization?: RoutingPreferences['optimization'] | null;
};
export type Role = 'admin' | 'operator' | 'member' | 'viewer';
export interface Appearance {
    theme?: 'dark' | 'light' | 'system';
    motion?: 'on' | 'off';
}
export interface User {
    intelligence?: IntelligentPolicy;
    appearance?: Appearance;
    id: string;
    name: string;
    role: Role;
    createdAt: string;
}
export interface NodeConfig {
    id: string;
    label: string;
    kind: 'strix' | 'cuda' | 'server' | 'cloud';
    host?: string;
    capabilities: string[];
    telemetry?: {
        url?: string;
        kind: 'node-agent' | 'gateway' | 'native';
        secretEnv?: string;
        targetId?: string;
        key?: string;
    };
}
export interface NetworkLink {
    id: string;
    from: string;
    to: string;
    label: string;
    address?: string;
    /** Derived from an observed source-interface CIDR; authenticated clients only. */
    subnet?: string;
    subnetObservedAt?: string;
    status: 'configured' | 'observed' | 'unknown';
    rttMs?: number;
    rttObservedAt?: string;
    rttStatus?: Telemetry['status'];
    speedMbps?: number;
    speedObservedAt?: string;
    /** Source-interface traffic in bytes per second across all peers. */
    rxBytesPerSecond?: number;
    txBytesPerSecond?: number;
    trafficObservedAt?: string;
}
export interface ResourceGroup {
    id: string;
    label: string;
    nodeIds: string[];
    capacity: number;
}
export interface HardwareMeasurements {
    cpuPercent?: number;
    cpuTempC?: number;
    ramUsedBytes?: number;
    ramTotalBytes?: number;
    gpuPercent?: number;
    gpuTempC?: number;
    gpuPowerW?: number;
    gpuMemoryUsedBytes?: number;
    gpuMemoryTotalBytes?: number;
    gpuClockMHz?: number;
    gpuFanPercent?: number;
    fanRpm?: number;
    diskUsedBytes?: number;
    diskTotalBytes?: number;
    nvmeTempC?: number;
}
export interface Telemetry extends HardwareMeasurements {
    nodeId: string;
    status: 'online' | 'offline' | 'stale' | 'unknown';
    observedAt?: string;
    quality: 'measured' | 'legacy-unverified' | 'unknown';
    lastAttemptAt?: string;
    metricObservedAt?: Partial<Record<keyof HardwareMeasurements, string>>;
    fanEstimate?: {
        source: 'strix-probe-thermal-curve';
        rpm: number;
        observedAt: string;
        cpuTempC: number;
        apuPowerW: number;
    };
    details?: Record<string, unknown>;
    error?: string;
}
export type ProviderKind = 'openai-compatible' | 'openai-responses' | 'ollama' | 'gemini' | 'codex' | 'antigravity' | 'anthropic' | 'claude-cli';
export interface Provider {
    id: string;
    label: string;
    kind: ProviderKind;
    baseUrl?: string;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    /** Physical placement for display. CPU services may share a host with an independently scheduled GPU. */
    inferenceHostNodeIds?: string[];
    inferenceDevice?: 'cpu' | 'gpu';
    nodeIds: string[];
    resourceGroupIds: string[];
    enabled: boolean;
    archivedAt?: string;
    maxConcurrent?: number;
    tag?: 'gemrouter' | 'cluster' | 'cloud' | 'local';
    ownerId: string;
    createdAt: string;
    /** A coordinator-bound Claude Code sign-in for the operator's own text chat. */
    claudeSubscription?: true;
}
export interface Quota {
    observedAt: string;
    remainingRequests?: number;
    remainingTokens?: number;
    remainingProjectTokens?: number;
    /** Independent provider counter resets. resetAt remains the legacy fallback. */
    requestResetAt?: string;
    tokenResetAt?: string;
    projectTokenResetAt?: string;
    resetAt?: string;
    cooldownUntil?: string;
    windows?: Array<{
        label: string;
        bucketId?: string;
        windowName?: string;
        windowMinutes?: number;
        usedPercent?: number;
        resetAt?: string;
        observedAt?: string;
        scope?: 'codex-included';
    }>;
    source: 'provider' | 'rate-limit';
    observationSource?: 'provider-headers' | 'official-runtime';
}
export interface Account {
    /** Administrator-owned grant; never accepted by account creation/editing APIs. */
    isolatedMissionGrant?: {userIds: string[]; grantedBy: string; grantedAt: string; revision: number; binding: string};
    /** Actor-specific coordinator projection, never read as stored authority. */
    isolatedMissionAllowed?: true;
    canConfigureIsolatedMissions?: true;
    accessPolicy?: import('./provider-access.ts').ProviderAccessPolicy;
    accessIssue?: import('./provider-access.ts').ProviderAccessIssue;
    grantedUserIds?: string[];
    id: string;
    providerId: string;
    ownerId: string;
    label: string;
    automaticLabel?: boolean;
    suggestedLabel?: string;
    configuredDefault?: boolean;
    removedAt?: string;
    shared: boolean;
    /** Coordinator projection: direct chat through a team-managed subscription. */
    teamSubscription?: true;
    status: 'unknown' | 'ready' | 'cooldown' | 'error';
    /** Most recent catalog inspection and last complete, authoritative listing for this account. */
    catalogAttemptedAt?: string;
    catalogObservedAt?: string;
    catalogProblem?: 'unreachable' | 'incomplete';
    /** Latest expected end date reported by the official CLI for the owner's sign-in. */
    sessionExpiresAt?: string;
    /** Coarse observation from the official Codex runtime. No balance or identity is persisted here. */
    codexIncludedUsage?: { eligible: boolean; reason?: string; quotaExhausted?: true; observedAt: string };
    /** Coordinator projection for personal ChatGPT chat. The identity binding stays private. */
    codexExtraCreditsEnabled?: boolean;
    quota?: Quota;
    /** Explicit operator mapping. A label only groups accounts under the same owner. */
    quotaDomain?: string;
    hasSecret: boolean;
    nativeProfile?: 'isolated' | 'service';
}
export interface AccountRoutingPolicy {
    priority: number;
    reservePercent: number;
    estimate?: { remainingPercent: number; validUntil: string };
    revision: number;
    updatedAt: string;
}
export interface ModelRoute {
    /** Coordinator-configured harness transport; does not change public inference wire capabilities. */
    harnessToolTransport?: 'native' | 'json-proposals';
    /** Computed at read time from fresh capability probes and the configured declaration. */
    effectiveCapabilities?: string[];
    supportedReasoningEfforts?: string[];
    defaultReasoningEffort?: string;
    reasoningEffortFormat?: import('./model-reasoning.ts').ReasoningEffortFormat;
    reasoningEffortsOverridden?: boolean;
    accountRouting?: AccountRoutingPolicy;
    /** Persisted identity of an operator-configured Project Maya request profile. */
    mayaAbliteration?: { baseModel: string };
    routingEstimate?: import('./routing-types.ts').RouteCostEstimate;
    capabilitiesOverridden?: boolean;
    archived?: boolean;
    id: string;
    providerId: string;
    accountId: string;
    label: string;
    model: string;
    nodeIds: string[];
    resourceGroupIds: string[];
    contextWindow?: number;
    /** Optional lower cap explicitly requested by the operator on a managed engine. */
    operatorContextWindow?: number;
    /** From the current engine profile, added to the public model at read time. */
    configuredContextWindow?: number;
    /** Human-facing search terms only. Never used as request or routing IDs. */
    searchAliases?: string[];
    /** Observed for this account and selector in an empty ACP session. */
    acpContextWindow?: number;
    /** Derived on lookup only when no explicit window was configured or advertised. */
    contextWindowSource?: 'codex-catalog' | 'claude-default' | 'antigravity-session' | 'antigravity-ceiling';
    maxOutputTokens?: number;
    /** Last provider-advertised generation ceiling, independent of the operator limit. */
    observedMaxOutputTokens?: number;
    capabilities: string[];
    capabilitySource?: 'provider' | 'operator' | 'unknown';
    discoveryStatus?: 'present' | 'missing' | 'unverified';
    enabled: boolean;
}
export interface PlannedModel {
    roleId?: string;
    role: 'coder' | 'researcher';
    key: string;
    label: string;
    requestedRouteId: string;
    workloadPreference?: string;
    /** Snapshot for the planner; identities and credentials stay in the coordinator. */
    facts?: {
        observedAt: string;
        profiles: Array<{
            availability: 'available' | 'busy' | 'unknown';
            capabilities: string[];
            capabilitySource: 'provider' | 'operator' | 'unknown';
            contextWindow?: number;
            quota: import('./account-routing-policy.ts').RouteQuotaSignal;
            routingEstimate?: import('./routing-types.ts').RouteCostEstimate;
        }>;
        omittedProfiles: number;
    };
}
export type ProjectDeveloper = Pick<User,'id'|'name'|'role'>;
export interface ProjectDevelopers {
    projectId: string;
    owner: ProjectDeveloper;
    members: ProjectDeveloper[];
    inheritedMemberIds?: string[];
    candidates: ProjectDeveloper[];
    canManage: boolean;
}
export interface ProjectWorkspace {
    id: string;
    ownerId: string;
    ownerName: string;
    kind: 'personal' | 'existing';
    targetId?: string;
    path?: string;
    projectIds: string[];
}
export interface ConsultationPolicy {
    dataPolicy: 'ask' | 'local-only' | 'cloud-allowed';
    maxCalls: number;
    maxTokens: number;
}
export interface Project {
    /** Limits for optional model consultations only, shared by all chats of this project. */
    consultation?: ConsultationPolicy;
    /** Private execution context reused by conversations on a registered server. */
    serverConversationHome?: true;
    /** Explicitly shared server filesystem, independent of transcript visibility. */
    serverId?: string;
    serverDirectory?: Pick<import('./workbench-types.ts').ServerAttestation, 'path' | 'machineIdentity' | 'directoryIdentity'>;
    editorFolder?: { path: string; host: string; deviceRoot?: true; device?: string };
    visibility?: 'private' | 'team';
    inheritedMemberIds?: string[];
    teamProfile?: import('./team-contracts.ts').TeamProfile;
    /** Effective next-turn ceilings, projected by the coordinator. */
    chatLimits?: import('./team-contracts.ts').ChatLimits;
    releaseProfile?: import('./release-candidates.ts').ReleaseProfile;
    workspaceId?: string;
    membershipRevision?: number;
    teamModelGuidance?: boolean;
    taskModelPool?: {coder?: string[]; researcher?: string[]};
    /** Actor-specific bootstrap projection. Never persisted on the project. */
    teamDefaults?: { routes: Pick<Project['routes'],'primary'|'reviewer'|'coder'|'researcher'>; taskModelPool: NonNullable<Project['taskModelPool']> };
    id: string;
    ownerId: string;
    memberIds: string[];
    name: string;
    description: string;
    targetId?: string;
    workspace?: string;
    workspaceIsolation?: 'shared' | 'git-worktree';
    routes: {
        primary?: string;
        coder?: string;
        reviewer?: string;
        researcher?: string;
        embedding?: string;
    };
    verifyRecipeIds: string[];
    deploymentRecipeId?: string;
    routing?: RoutingPreferences;
    createdAt: string;
    updatedAt: string;
}
export interface Metrics {
    /** Inference calls with reported usage and all calls in this turn. Absent on older transcripts. */
    measuredCalls?: number;
    totalCalls?: number;
    inputTokens?: number;
    outputTokens?: number;
    cachedInputTokens?: number;
    totalTokens?: number;
    ttftMs?: number;
    durationMs?: number;
    queueMs?: number;
    contextMs?: number;
    loadMs?: number;
    decodeTokensPerSecond?: number;
    prefillMs?: number;
    prefillTokensPerSecond?: number;
    contextWindow?: number;
    contextUsed?: number;
    contextSource?: 'provider' | 'estimated';
    thinkingMs?: number;
    source: string;
}
export interface ChatMessageAction {
    /** Assigned by the coordinator before the first live update, never a provider's call ID. */
    id?: string;
    evidenceId?: string;
    title: string;
    kind?: 'command' | 'tool' | 'file' | 'status';
    /** Coordinator clock for the last measured transfer or hash, independent of other steps. */
    measuredAt?: string;
    /** UTF-16 length of the public summary at the first observation of this action. */
    progressOffset?: number;
    /** User-facing purpose attached to this one structured proposal. Display only. */
    publicUpdate?: string;
    /** Bounded facts recorded by the coordinator. Never extracted from model prose. */
    observation?: {
        webSourceCount?: number;
        firstLine?: number;
        lastLine?: number;
        totalLines?: number;
        entries?: number;
        matches?: number;
        partial?: boolean;
        alreadyApplied?: boolean;
        fileChange?: 'created'|'modified'|'unchanged';
        directoryCreated?: boolean;
        fileBytes?: number;
        checksumVerified?: true;
    };
    /** Display-only, bounded workspace tool call and result. A terminal receipt takes precedence. */
    invocation?: string;
    /** Requested argv for inspection only. Execution is attested separately by terminal. */
    proposedCommand?: { command: string; cwd?: string };
    output?: string;
    outputTruncated?: boolean;
    terminal?: import('./shared/turn-trace.ts').TerminalReceipt;
    detail?: string;
    status?: string;
}
export interface InferenceProvenance {
    providerLabel: string;
    modelLabel: string;
    origin: 'local' | 'cloud' | 'endpoint';
}
export interface ChatMessage {
    /** User-visible answer fragments from earlier attempts, outside the final answer. */
    interruptions?: Array<{at:string;afterActions:number;text:string}>;
    id: string;
    role: 'user' | 'assistant' | 'system';
    text: string;
    createdAt: string;
    /** Display name of the authenticated author when the request was saved. */
    authorLabel?: string;
    routeId?: string;
    /** Labels captured from the effective route when it produced this answer. */
    inference?: InferenceProvenance;
    /** Explicit effort requested for the concrete model used for this turn. */
    reasoningEffort?: string;
    routingNotice?: 'cloud-quota-local' | 'cloud-quota-alternative';
    runId?: string;
    status?: 'streaming' | 'complete' | 'error' | 'cancelled';
    metrics?: Metrics;
    attachmentIds?: string[];
    source?: 'model' | 'service';
    /** User request to which an operator subsequently attached a delivery. */
    deliveryForMessageId?: string;
    /** Historical, unclassified private text. Do not present. */
    thinking?: string;
    /** First observed provider signal for this turn, even without public summary text. */
    reasoningStartedAt?: string;
    reasoningSummary?: import('./shared/turn-trace.ts').ProviderSummary;
    thinkingMs?: number;
    actions?: ChatMessageAction[];
    webResearch?: WebResearch;
}
export interface ProjectJourneyRun {
    id: string;
    createdAt: string;
    updatedAt: string;
    personal: boolean;
    mode: Run['mode'];
    status: Run['status'];
    verificationPassed: boolean;
    deliveredFiles: number;
    tasks: Array<Pick<AgentTask,'role'|'status'>>;
}
export interface ProjectJourneyThread {
    id: string;
    ownerId: string;
    ownerName: string;
    title: string;
    personal: boolean;
    createdAt: string;
    updatedAt: string;
    runCount: number;
    lastRun?: ProjectJourneyRun;
    sharedTitle?: string;
    handoff?: string;
    sourceThreadId?: string;
}
export interface ProjectJourneyNote { id: string; authorId: string; authorName: string; text: string; createdAt: string; }
export interface ProjectJourneyPage<T> { items: T[]; nextCursor: string | null; }
export interface ProjectJourneyDetail extends ProjectJourneyPage<ProjectJourneyRun> { thread: ProjectJourneyThread; }
export type ConversationVisibility = 'private' | 'project';
export type ConversationScope = 'mine' | 'team';
export interface Conversation {
    waitOnly?: boolean;
    intelligence?: IntelligentPolicy;
    /** Coordinator archive projection for server navigation, including shared read-only transcripts. */
    serverId?: string;
    editorChatFolder?: import('./editor-workspace-protocol.ts').EditorChatFolder;
    serverScope?: import('./workbench-types.ts').ConversationServerScope;
    /** Coordinator projection. Missing on legacy/private transcripts. */
    visibility?: ConversationVisibility;
    visibilityRevision?: number;
    ownerLabel?: string;
    intentRouting?: boolean;
    /** Changes when a previous part of the transcript is replaced. */
    historyRevision?: number;
    messageWindow?: {total:number; before:number};
    journeySourceThreadId?: string;
    /** Absent on legacy chats. A deliberate name is stable even when the first request is rewritten. */
    automaticTitle?: boolean;
    accountSelection?: 'same-model' | 'pinned';
    branch?: { conversationId: string; messageId: string; messageNumber?: number; createdAt: string };
    id: string;
    projectId: string;
    ownerId: string;
    title: string;
    routeId?: string;
    createdAt: string;
    updatedAt: string;
    messages: ChatMessage[];
}
export interface ConversationRewrite {
    messageId: string;
    expectedLastMessageId: string;
    expectedHistoryRevision: number;
    /** A separate request, with the original transcript and its receipts kept in place. */
    asCopy?: boolean;
}
export type RunStatus = 'queued' | 'planning' | 'executing' | 'reviewing' | 'verifying' | 'awaiting_release' | 'deploying' | 'succeeded' | 'failed' | 'paused' | 'cancelled' | 'interrupted' | 'blocked';
export type TaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'blocked';
export interface TaskAttempt {
    id: string;
    number: number;
    status: 'running' | 'succeeded' | 'failed' | 'interrupted' | 'cancelled';
    requestedRouteId: string;
    routeId?: string;
    startedAt: string;
    finishedAt?: string;
    error?: string;
    evidenceIds?: string[];
    contextManifestIds?: string[];
}
export interface RunOperation {
    fullAccessApproved?: true;
    id: string;
    taskId: string;
    attemptId?: string;
    kind: 'write' | 'command' | 'verify' | 'deploy' | 'native' | 'promotion' | 'cleanup';
    label: string;
    digest: string;
    state: 'dispatched' | 'awaiting_approval' | 'running' | 'succeeded' | 'failed' | 'denied' | 'uncertain' | 'reconciled';
    workspaceDigest?: string;
    startedAt: string;
    finishedAt?: string;
    approvalIds?: string[];
    /** The operation did not receive authorization before the decision window closed. */
    approvalExpired?: true;
    evidenceId?: string;
    fileChanges?: Array<{ path: string; kind: 'created' | 'modified' | 'deleted' }>;
    fileChangesTruncated?: boolean;
    fileChangesUnavailable?: boolean;
    resource?: { machineId: string; path: string };
    remoteOperationId?: string;
    executionWorkspace?: string;
    /** Identity without a deadline. An interrupted dispatch cannot be reset by changing timeoutMs. */
    commandFingerprint?: string;
    /** Approved public, query-free source. Internal only, for receipt verification. */
    download?: { workspace: string; request: import('./execution/download.ts').DownloadOperation;
        /** Set after local approval, before staging. Only the coordinator writes this file. */
        localParentIdentity?: string;
        /** Physical SSH parent for a download submitted from a verified root chat. */
        remoteParentIdentity?: string;
        /** No consent has been sent to an executor yet, even if the user has accepted. */
        queued?: true };
    steps?: import('./execution/types.ts').ExecutionStepReceipt[];
    reconciliation?: { outcome: 'applied' | 'not_applied' | 'rolled_back'; note: string; actorId: string; decidedAt: string; executorStopped?: boolean; evidence?: string };
}
export interface RunSpec {
    /** Chat selection captured before fallback. A handover never changes this identity. */
    explicitChatRouteId?: string;
    /** Documents removed from the edited request must not be reattached by automatic retrieval. */
    omittedAttachmentIds?: string[];
    editorChatFolder?: import('./editor-workspace-protocol.ts').EditorChatFolder;
    serverId?: string;
    serverDirectory?: Project['serverDirectory'];
    serverScope?: import('./workbench-types.ts').ConversationServerScope;
    acceptanceCriteria?: string;
    terminal?: Exclude<import('./shared/terminal-request.ts').WorkspaceTerminalRequest,{kind:'recipe'}>
        | {kind:'recipe';recipeId:string;timeoutMs:number};
    /** Explicit foreground request that uses the selected model through the coordinator's tools. */
    workspaceWriter?: 'text' | 'tools';
    /** A direct chat can inspect the authorized workspace through read-only tools. */
    workspaceInspection?: true;
    /** Interactive proposals on an attested workspace. Effects still require approval and current grants. */
    workspaceActions?: true;
    /** Explains why an otherwise readable workspace does not expose mutating actions. */
    workspaceActionRestriction?: 'private-descendants' | 'untrusted-role';
    /** A caller's explicit no-web choice also removes model-initiated research. */
    webSearchDisabled?: true;
    /** A generator selected for this turn only. It never replaces the conversation route. */
    mediaModelId?: string;
    /** An explicit request for a private chat asset, separate from workspace delivery. */
    mediaRequest?: import('./media-contracts.ts').MediaType;
    /** A single directory or filename lookup rendered from the runner's observed entries. */
    workspaceLookup?: import('./shared/workspace-lookup.ts').WorkspaceLookup;
    teamProfile?: import('./team-contracts.ts').TeamProfile;
    releaseProfile?: Project['releaseProfile'];
    teamModelGuidance?: boolean;
    taskModelPool?: Project['taskModelPool'];
    /** Which defaults may be recomputed at admission. Older runs stay explicit. */
    balancedTeam?: { pools: ('coder'|'researcher')[]; reviewer: boolean };
    capturedAt: string;
    resource?: { machineId: string; path: string };
    targetId?: string;
    workspace?: string;
    workspaceIsolation?: Project['workspaceIsolation'];
    editorWorkspace?: import('./workbench-types.ts').EditorWorkspaceProof;
    routes: Project['routes'];
    verifyRecipeIds: string[];
    deploymentRecipeId?: string;
    definitionDigest?: string;
}
export interface VerificationReceipt {
    deliveryBill?: import('./release-candidates.ts').CandidateBill;
    digest: string;
    artifactDigest?: string;
    workspaceDigest: string;
    definitionDigest: string;
    gitCommit?: string;
    candidateCommit?: string;
    verifiedAt: string;
    evidenceIds: string[];
    artifactId?: string;
    /** Exact files observed in the implementation and preserved after verification. */
    outputFiles?: Array<{ path: string; sha256: string; artifactId: string }>;
}
export interface RunCheckpoint {
    reviewFormatRetried?: boolean;
    /** Source snapshot inspected by the current review attempt, retained on resume. */
    reviewWorkspaceDigest?: string;
    iteration: number;
    plannerTaskId?: string;
    taskIds?: string[];
    reviewTaskId?: string;
    verifyTaskId?: string;
    verificationWorkspaceDigest?: string;
    verificationArtifactDigest?: string;
}
export interface RunWorktree {
    workspace: string;
    baseCommit: string;
    sourceRef?: string;
    sourceRepository: string;
    state: 'preparing' | 'active' | 'verified' | 'promoted' | 'removed';
    createdAt: string;
    candidateCommit?: string;
    candidateRef?: string;
    changedFiles?: string[];
    reviewArtifactId?: string;
    promotedRef?: string;
    promotedDigest?: string;
    promotedAt?: string;
    promotedBy?: string;
    removedAt?: string;
}
export interface TaskStep {
    id: string;
    kind: string;
    afterActions: number;
    at: string;
    state?: string;
    title?: string;
    reason?: string;
    previous?: string;
    model?: string;
    durationMs?: number;
    actionId?: string;
    recoveredBy?: string;
}
export interface AgentTask {
    /** Random admission id for a potentially draining local inference. No provider payload. */
    engineJob?: {id:string;providerId:string};
    timeline?: TaskStep[];
    /** Internal boundary between attempts of one chat turn. Never an executable proposal. */
    chatResume?: {at:string;actionCount:number;evidenceCount:number;partialText?:string;reason?:string;modelChanged?:true};
    roleId?: string;
    roleVersion?: number;
    roleDefinition?: import('./team-contracts.ts').RoleDefinition;
    parentTaskId?: string;
    delegationKey?: string;
    worktree?: import('./team-contracts.ts').TaskWorktree;
    offeredModels?: PlannedModel[];
    plannerModel?: PlannedModel;
    operatorModel?: PlannedModel;
    accountSelection?: 'same-model' | 'pinned';
    id: string;
    runId: string;
    label: string;
    role: 'primary' | 'researcher' | 'coder' | 'reviewer' | 'tester' | 'release';
    instruction: string;
    dependencies: string[];
    routeId: string;
    inference?: InferenceProvenance;
    quotaFallbackFrom?: string;
    status: TaskStatus;
    control?: 'paused';
    attempt: number;
    attempts?: TaskAttempt[];
    output?: string;
    error?: string;
    startedAt?: string;
    endedAt?: string;
    metrics?: Metrics;
    /** Historical, unclassified private text. Do not present. */
    thinking?: string;
    reasoningStartedAt?: string;
    reasoningSummary?: import('./shared/turn-trace.ts').ProviderSummary;
    thinkingMs?: number;
    actions?: ChatMessageAction[];
    context?: ContextReport;
    /** Private cumulative source dependencies already dispatched; independent of current prompt visibility. */
    contextDependencies?: ContextSource[];
    evidenceIds: string[];
    routing?: import('./routing-types.ts').RouteDecision;
}
export interface FullAccessGrant {
    /** Absent on older grants, which retain per-command review. */
    commandPolicy?:'unattended-v1';
    serverExecution?:'native-v1'|'isolated-v1';
    id: string;
    conversationId: string;
    expectedWorkspace: string;
    /** null is an explicit grant until revoked, never an omitted expiry. */
    expiresAt: string | null;
}
export interface Run {
    fullAccess?: {grantId:string; commandPolicy?:FullAccessGrant['commandPolicy']; serverExecution?:FullAccessGrant['serverExecution']; expiresAt:FullAccessGrant['expiresAt']};
    selectionReason?: string;
    delivery?: import('./orchestration/delivery.ts').Delivery;
    guidance?: Array<{id:string;text:string;createdAt:string}>;
    /** A run which used private host capabilities cannot be delegated. */
    infrastructurePrivate?: true;
    background?: { deadlineAt: string; restartPending?: boolean; retryAt?: string };
    planRevision?: number;
    taskCallReservations?: Record<string, number>;
    integration?: import('./team-contracts.ts').TaskIntegrationReceipt[];
    id: string;
    projectId: string;
    conversationId: string;
    ownerId: string;
    goal: string;
    sourceMessageId?: string;
    webQuery?: string;
    webExpandDocumentation?: true;
    webResearch?: WebResearch;
    parentRunId?: string;
    spec?: RunSpec;
    checkpoint?: RunCheckpoint;
    operations?: RunOperation[];
    verification?: VerificationReceipt;
    worktree?: RunWorktree;
    mode: 'chat' | 'mission';
    requestedMode?: RequestedMode;
    intent?: 'conversation' | 'work' | 'service';
    routing?: RoutingPreferences;
    status: RunStatus;
    phase: string;
    routeId: string;
    reasoningEffort?: string;
    tasks: AgentTask[];
    iteration: number;
    maxIterations: number;
    maxParallel: number;
    budget: {
        historyReads?: boolean;
        /** Wall time per direct chat attempt. Absent on missions and older chat records. */
        maxDurationMs?: number;
        maxModelCalls: number;
        maxOutputTokens: number;
        callsUsed: number;
        outputTokensUsed: number;
    };
    permissions: {
        write: boolean;
        commands: boolean;
        deploy: boolean;
    };
    createdAt: string;
    updatedAt: string;
    error?: string;
    errorCode?: string;
    summary?: string;
    releasedAt?: string;
    verificationPassed?: boolean;
}
export interface RunEvent {
    id: number;
    ownerId: string;
    projectId?: string;
    runId?: string;
    taskId?: string;
    type: string;
    text?: string;
    data?: Record<string, unknown>;
    createdAt: string;
}
export interface Approval {
    /** Public, query-free source and exact target for reviewing pinned downloads. */
    download?: {targetId:string;workspace:string;path:string;url:string;sha256:string};
    /** Bound to the exact operation and consumed only when the runner proposes it again. */
    parkedOperationDigest?: string;
    consumedByOperationId?: string;
    id: string;
    ownerId: string;
    projectId: string;
    runId: string;
    taskId?: string;
    kind: 'write' | 'command' | 'release' | 'native' | 'consultation' | 'memory' | 'promotion' | 'cleanup';
    title: string;
    detail: string;
    status: 'pending' | 'approved' | 'denied' | 'expired';
    createdAt: string;
    expiresAt: string;
    operationId?: string;
    digest?: string;
    decidedAt?: string;
    decidedBy?: string;
}
export interface Artifact {
    /** Older uploads do not distinguish private chat files from project documents. */
    attachmentScope?: 'chat' | 'project';
    /** "new" is private to the unsent draft until its first message is admitted. */
    conversationId?: string;
    diffSelection?: import('./shared/diff-lines.ts').DiffSelection & {conversationId:string;runId:string};
    /** Original workspace path, recorded for files collected from verified runs. */
    path?: string;
    /** Original binary files are returned as base64 in JSON. */
    encoding?: 'base64';
    /** Whether a binary document also has an indexed text representation. */
    textAvailability?: 'extracted' | 'unavailable';
    extractedBytes?: number;
    id: string;
    projectId: string;
    ownerId: string;
    name: string;
    mime: string;
    bytes: number;
    sha256: string;
    createdAt: string;
    runId?: string;
    kind: 'attachment' | 'evidence' | 'deliverable';
}
export interface Memory {
    id: string;
    projectId: string;
    ownerId: string;
    scope: 'private' | 'project';
    kind: 'method' | 'decision' | 'brief' | 'document';
    title: string;
    content: string;
    status: 'candidate' | 'approved' | 'retired';
    revision: number;
    sourceIds: string[];
    createdAt: string;
    updatedAt: string;
    indexed?: boolean;
}
export interface KnowledgeSource {
    id: string;
    title: string;
    kind: 'memory' | 'attachment';
    scope: 'private' | 'project';
    revision?: number;
    sourceHash: string;
}
export interface KnowledgeCitation {
    sourceId: string;
    passageId: string;
    revision?: number;
    sourceHash: string;
    excerptHash: string;
    scope: KnowledgeSource['scope'];
    start: number;
    end: number;
}
export interface KnowledgePassage {
    id: string;
    title: string;
    text: string;
    kind: KnowledgeSource['kind'];
    score: number;
    method: 'lexical' | 'hybrid' | 'vector' | 'related';
    citation: KnowledgeCitation;
    signals: {
        matchingTerms: string[];
        semanticSimilarity?: number;
        semanticAlignment?: number;
        slots?: Array<{ slot: number; weight: number }>;
        relatedTo?: string;
    };
}
export interface KnowledgeSearchResult {
    results: KnowledgePassage[];
    report: {
        mode: 'lexical' | 'hybrid';
        scannedPassages: number;
        scannedSources: number;
        consideredPassages: number;
        usedChars: number;
        maxChars: number;
        truncated: boolean;
        embeddingStatus: 'not-configured' | 'not-indexed' | 'unavailable' | 'incompatible' | 'used';
    };
}
export interface ContextSource {
    id: string;
    kind: 'instruction' | 'history' | 'project-note' | 'memory' | 'attachment' | 'task' | 'checkpoint' | 'web';
    title: string;
    estimatedTokens: number;
    included: boolean;
    reason: string;
    revision?: number;
    sha256?: string;
    citation?: KnowledgeCitation;
    representation?: 'full' | 'checkpoint' | 'omitted';
}
export interface ContextReport {
    /** Declared model window. The two request counters also include protocol, tools and images. */
    contextWindow?: number;
    requestTokens?: number;
    requestBudgetTokens?: number;
    automaticCompaction?: { replyCount: number; estimatedTokensSaved: number };
    budgetTokens: number;
    estimatedTokens: number;
    reservedOutputTokens: number;
    reservedToolTokens?: number;
    estimator: string;
    sources: ContextSource[];
    truncated: boolean;
    coverage?: { totalMessages: number; includedMessages: number; checkpointMessages: number; omittedMessages: number; omittedMessageIds: string[]; };
    checkpoint?: { id: string; revision: number; method: ContextCheckpoint['method']; valid: boolean; reason?: string; };
}

/** Private, versioned continuity. A checkpoint is context, never a grant of permissions. */
export interface ContextCheckpoint {
    id: string;
    conversationId: string;
    projectId: string;
    ownerId: string;
    revision: number;
    createdAt: string;
    method: 'extractive' | 'explicit';
    historyDigest: string;
    objective: string;
    constraints: string[];
    decisions: string[];
    superseded: string[];
    openWork: string[];
    /** Exact references to original messages; automatic checkpoints do not copy source text. */
    messageRefs: Array<{ id: string; sha256: string; role: ChatMessage['role'] }>;
    intentMessageIds: string[];
    /** Validated assistant replies to represent by head/tail excerpts in future prompts. */
    compactedReplyIds?: string[];
    sourceRefs: KnowledgeCitation[];
    coversThroughMessageId?: string;
    semanticCoverage: 'user-intents-only' | 'operator-specified';
    invalidatedAt?: string;
    invalidationReason?: string;
}
export interface ContextManifest {
    id: string;
    ownerId: string;
    projectId: string;
    conversationId: string;
    runId: string;
    taskId: string;
    attemptId?: string;
    routeId: string;
    createdAt: string;
    promptDigest: string;
    report: ContextReport;
    routing?: AgentTask['routing'];
    contextWindow?: number;
    assemblerVersion: 'context-v2' | 'context-v3';
    /** Private exact prompt snapshot; removed when a referenced source is withdrawn/changed. */
    assembledMessages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    unavailableReason?: string;
    /** Always retained hashes verify a snapshot without re-exposing unavailable source text. */
    messages: Array<{ role: string; sha256: string; estimatedTokens: number }>;
}
export interface HistoryPage<T> { items: T[]; nextCursor: string | null; total: number; hasMore: boolean; }

export interface Evidence {
    id: string;
    projectId: string;
    runId: string;
    taskId?: string;
    kind: 'test' | 'review' | 'deployment' | 'tool';
    title: string;
    ok: boolean;
    output: string;
    createdAt: string;
    details?: Record<string, unknown>;
}
export interface SshInspection {
    targetId: string;
    checkedAt: string;
    durationMs: number;
    issue?: 'connection' | 'authentication' | 'host-key' | 'protocol' | 'timeout' | 'runner';
}
export interface TargetSummary {
    sshInspection?: SshInspection;
    id: string;
    label: string;
    nodeId: string;
    kind: 'local' | 'ssh';
    commands: Array<{
        id: string;
        label: string;
    }>;
    deployments: Array<{
        id: string;
        label: string;
    }>;
}
/** Configured execution location. This projection does not probe the filesystem
 * or grant execution rights; an editor's location is a separate observation. */
export interface ProjectExecutionContext {
    projectId: string;
    configured: boolean;
    target?: { id: string; nodeId: string; label: string; kind: 'local' | 'ssh' | 'editor'; host?: string };
    directory?: string;
    relativeDirectory?: string;
    commands: Array<{ id: string; label: string; verification: boolean }>;
    deployments: Array<{ id: string; label: string }>;
    inspection?: SshInspection;
}
export interface DeliveryNotice { runId: string; projectId: string; goal: string; digest: string; }
export interface FollowupQueueView {
    items: { id: string; revision: number; text: string; guideRun?:string; canGuide?:true }[];
    paused?: string;
}
// The extension verifies the current workspace at every open. This projection
// excludes messages, run history, provider data and unrelated workspaces.
export interface ChatFileContext {
    user: Pick<User, 'id' | 'role'>;
    conversations: Pick<Conversation,'id'|'ownerId'|'projectId'|'serverId'|'serverScope'|'editorChatFolder'>[];
    projects: Pick<Project,'id'|'ownerId'|'editorFolder'|'targetId'|'serverId'|'workspace'|'serverDirectory'>[];
    registeredServers: Pick<import('./workbench-types.ts').WorkbenchServer,'id'|'targetId'|'kind'|'state'|'canBrowse'|'observation'>[];
    executionContexts: {projectId:string; directory?:string; target?:{id:string}}[];
    coordinatorMachineIdentity?: string;
}

export interface Bootstrap {
    mediaModels?: import("./media-contracts.ts").MediaModel[];
    gitIdentity?: import('./git-contracts.ts').GitIdentityState;
    followupQueues?: Record<string, FollowupQueueView>;
    cliAndLocalOnly?: boolean;
    includedUsageOnly?: boolean;
    webSearchProvider?: 'DuckDuckGo' | 'Brave';
    managedInferenceTeam?: boolean;
    teamCloudSubscriptions?: boolean;
    teamCloudCatalogue?: Array<{ provider: import('./shared/team-models.ts').TeamProvider; models: string[] }>;
    projectVisibility?: boolean;
    teamModels?: Record<string, import('./shared/team-models.ts').TeamModelProfile>;
    conversationDefaults?: { preferredRouteId?: string };
    defaultMissionPlannerRouteId?: string;
    registeredServers?: import('./workbench-types.ts').WorkbenchServer[];
    /** Display hint for the VS Code workspace host. Never authorizes a folder or a runner. */
    coordinatorMachineIdentity?: string;
    /** Public names of nodes backed by centrally registered servers. */
    nodeDisplayNames?: Record<string, string>;
    workspaces?: ProjectWorkspace[];
    executionContexts?: ProjectExecutionContext[];
    pendingDeliveries?: DeliveryNotice[];
    fullAccessGrants?: FullAccessGrant[];
    workbenchFeatures?: { unattendedCommands?:boolean; adminServerExecution?:boolean; fullAccess?: boolean; fullAccessAlways?: boolean; turnWorkspaceBinding?: boolean; contextCompaction?: boolean; automaticCompactionPercent?: number; serverExplorer?: boolean; serverConversations?: boolean; editorWorkspace?: boolean; editorSessions?: boolean; conversationPaging?: boolean; teamProfiles?: boolean; taskMailbox?: boolean; runGrants?: boolean; teamModelGuidance?: boolean; releaseCandidates?: boolean; personalPicker?: boolean; projectJourney?: boolean; projectDevelopers?: boolean; taskModelPool?: boolean; isolatedAntigravityText?: boolean; workspaceGit: boolean; catalogRefresh: boolean; sshInspection?: boolean; conversationVisibility?: boolean; conversationRename?: boolean; messageEditing?: boolean; accountRouting?: boolean };
    version: string;
    user: User;
    projects: Project[];
    conversations: Conversation[];
    chatArchive?: { ids:string[]; totals:Record<string,number>; sharedIds?:string[] };
    /** Owner-only machine identities for legacy editor folders without a device on the project. */
    editorArchiveDevices?: Record<string,string>;
    providers: Provider[];
    removableProviderIds?: string[];
    modelManagement?: { editableAccountIds: string[]; removableAccountIds: string[]; removableModelIds: string[] };
    accounts: Account[];
    models: ModelRoute[];
    nodes: NodeConfig[];
    links: NetworkLink[];
    resourceGroups: ResourceGroup[];
    telemetry: Telemetry[];
    runs: Run[];
    approvals: Approval[];
    /** Own pending approvals outside the loaded run page. Identifiers only. */
    approvalThreads?: {runId:string;conversationId:string}[];
    memories: Memory[];
    artifacts: Artifact[];
    evidence: Evidence[];
    history?: { runs: { total: number; nextCursor: string | null; hasMore: boolean; openIds?: string[] }; evidence: { total: number; nextCursor: string | null; hasMore: boolean } };
    targets: TargetSummary[];
    resourceUsage: Record<string, number>;
    routeAvailability?: import('./routing-types.ts').RouteAvailability[];
    /** Personal pinned chat readiness; never authority for an autonomous pool. */
    interactiveRouteAvailability?: import('./routing-types.ts').RouteAvailability[];
    connectionHealth?: import('./connection-types.ts').RouteReadiness[];
    residency?: Array<{ providerId:string; service:'chat'|'embedding'|'vision'; priority:number; control:'observe'|'guarded'|'manual'; ready:'ready'|'standby'|'unknown'; resourceGroupIds:string[]; measuredReloadMs?:number }>;
    providerLoads?: import('./load-types.ts').ProviderLoadObservation[];
    demo: boolean;
    teamControlUrl?: string;
}
export interface ApiError {
    error: string;
    code: string;
}

export interface ConversationDeliveryFile {
    artifactId: string;
    path: string;
    archivePath: string;
    bytes: number;
    sha256: string;
    mime: string;
    source: 'mission' | 'operator';
    messageId: string;
    runId?: string;
    createdAt: string;
}
export interface ConversationDeliveries {
    conversationId: string;
    revision: string;
    files: ConversationDeliveryFile[];
    unavailableCount: number;
}

export type { GitCheckout, GitIdentity, GitIdentityState, GitProfile, GitSyncReceipt, WorkspaceGitState } from './git-contracts.ts';

export type { WorkbenchServer, WorkbenchServersView, ServerAttestation, DirectoryListing, WorkspaceFile, WorkspaceEditorProposal, WorkspaceBindingPreview, SshImportPreview } from './workbench-types.ts';
