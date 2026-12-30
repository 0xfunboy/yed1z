import { turnOrchestration } from './status-orchestration.ts';
import { renderUsage, type UsageReport } from './usage-dialog.ts';
import { defaultIntelligence } from '../src/shared/intelligent.ts';
import type { IntelligentPolicy } from '../src/contracts.ts';
import { asksForWorkStatus, expiredDownloadPaths, hasWorkStatus, workStatus } from './chat/work-status.ts';
import { consultationLimits, defaultConsultationPolicy } from '../src/shared/consultation-policy.ts';
import { ApprovalAlerts } from './chat/approval-alerts.ts';
import { ServerPreparation } from './workbench/loading.ts';
import { DEFAULT_REVIEW_CYCLES, MAX_REVIEW_CYCLES } from '../src/shared/turn-limits.ts';
import { CHAT_OUTPUT_LIMIT, DEFAULT_CONTEXT_WINDOW, promptTokenBudget, reservedResponseTokens } from '../src/shared/context-budget.ts';
import { type approvalLevel, fullAccessCurrent, fullAccessMinutes, isFullAccessDuration, type FullAccessDuration } from '../src/shared/full-access.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { chatCanResume } from '../src/shared/chat-resume.ts';
import { archivedProjectServer } from '../src/shared/conversation-archive.ts';
import { followupRequest, renderFollowups } from './chat/followup-queue.ts';
import { actionPreview } from './chat/action-preview.ts';
import { diffView } from './chat/diff-view.ts';
import type { Account, AgentTask, Appearance, Approval, Artifact, Bootstrap, ChatMessage, ContextReport, Conversation, ConversationDeliveries, Evidence, FullAccessGrant, HardwareMeasurements, KnowledgeCitation, KnowledgeSearchResult, KnowledgeSource, Memory, ModelRoute, Project, Provider, RouteAvailability, Run, RunEvent, RunOperation } from '../src/contracts.ts';
import type { ChatLinks, FileReference } from './chat/file-links.ts';
import { authenticate as passkeyLogin } from './passkeys.ts';
import { ApiError, createApi, type ChatFileTarget, type ClientApi, type HostContext } from './api.ts';
import { quotaWindowLabel } from '../src/account-routing-policy.ts';
import { renderMarkdown, replaceMessagePreservingTables } from './markdown.ts';
import { downloadFilename } from './download.ts';
import { activityView, type ActivityDestination } from './activity.ts';
import { canEditInferenceAccount, connectionInventory, connectionLabel, mountConnectionWizard } from './connections.ts';
import { bindShellLanguage, LANGUAGE_KEY, readLanguage, translator, type Language } from './language.ts';
import { activeRegistrationChoices, groupServerChoices, serverNames, serversByName, type ServerRootChoice } from '../src/shared/server-groups.ts';
import { createAppearance } from './appearance.ts';
import { conversationMessageChars, MESSAGE_PAGE_SIZE, STANDARD_MESSAGE_CHARS } from '../src/message-limits.ts';
import { canVerifyWorkspacePaths, classifyRequest, type RequestIntent } from '../src/intent.ts';
import { localInferenceSource } from '../src/shared/inference-sources.ts';
import { webSearchQuery } from '../src/shared/web-research.ts';
import { binaryAttachmentMime, chatAttachmentVisible, MAX_BINARY_ATTACHMENT_BYTES, MAX_TEXT_ATTACHMENT_BYTES } from '../src/shared/attachment-formats.ts';
import { clipboardImages, clipboardImageName } from './chat/clipboard.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL, ANTIGRAVITY_VERIFICATION_REQUIRED } from '../src/shared/provider-status.ts';
import { claudeModelVersion, claudeSubscriptionModels, conversationIntentRouting, projectConversationIntentRouting, type TeamModelProfile } from '../src/shared/team-models.ts';
import { defaultReasoningEffort, orderedReasoningEfforts } from '../src/shared/reasoning.ts';
import { DraftSync } from './drafts.ts';
import { readinessElement } from './readiness.ts';
import type { ContextCheckpoint, ContextManifest, ConversationScope, HistoryPage } from '../src/contracts.ts';
import type { PersonalView, WorkspacePosition } from '../src/session-types.ts';
import type { EditorProjectFolderChoice, EditorWorkspaceContext, LocalProjectFolderAction, WorkspaceBindingPreview } from '../src/workbench-types.ts';
import type { RouteReadiness } from '../src/connection-types.ts';
import type { LifecycleOperation } from '../src/lifecycle-journal.ts';
import type { RequestedMode, RoutingPreferences, RoutingPreferencesInput } from '../src/contracts.ts';

/** UI editors always hold a complete selection; nullable overrides survive the wire. */
type RoutingDraft = RoutingPreferencesInput & Pick<RoutingPreferences, 'strategy' | 'fallbackRouteIds'>;

import { renderManual } from './manual.ts';
import { rememberClusterReading } from './cluster-reading.ts';
import { renderAccountRoutingSettings } from './account-routing-settings.ts';
import { DesktopRepositoryCache, desktopGitView, type DesktopGitView } from './local-git.ts';
import { workspaceGitPanel } from './workspace-git.ts';
import { GitIdentityControl } from './git-identity.ts';
import { releaseCandidatesPanel, releaseProfileEditor } from './release-candidates.ts';
import { MAX_TITLE_LENGTH, MAX_TITLE_WORDS, branchTitle, shortConversationTitle, titleWordCount, validConversationTitle } from '../src/shared/conversation-title.ts';
import { ConversationHistory } from './conversation-history.ts';
import { modelChoices, pickerModelChoices, type ModelChoice } from './model-choices.ts';
import { taskModelPoolEditor } from './task-model-pool.ts';
import { inferenceProvenance, providerModelIdentity, modelPresentation } from '../src/model-identity.ts';
import { ProjectJourney } from './project-journey.ts';
import { creationDevelopers, editProjectDevelopers, peopleControls, teamRequestId } from './project-developers.ts';
import type { ProjectJourneyThread, ProjectJourneyDetail } from '../src/contracts.ts';
import { providerAccessNotice } from './provider-access.ts';
import { appendModelOptions } from './model-option-groups.ts';
import { catalogSource, inferenceOrigin, inferenceServers, modelDirectory, sectionModelLabel, type InferenceOrigin, type ModelSection } from './catalog-source.ts';
import { createIcon, type IconName } from './ui/icons.ts';
import { controlRoomShell, folderToolsHeading, sharedFolderTools } from './ui/shell.ts';
import { editorOwnsServer } from './workbench/explorer-target.ts';
import { mountWorkbench, restrictedServerPath, restrictedRootMessage, type Workbench, type WorkspaceSelection } from './workbench.ts';
import { nativeWorkspacePanel } from './native-workspace.ts';
import { openDialog } from './ui/dialog.ts';
import { prepareSelectLabel } from './ui/select.ts';
import { attachmentButton, previewAttachment } from './chat/attachment-preview.ts';
import { messageImages, preserveMessageImages, sameAttachment } from './chat/image-preview.ts';
import { missionActivity, reachedChatLimit, recoverInComposer, renderMessage, resumeButton, resumeHint, resumeWithModelButton, updateStreamingAnswer } from './chat/message-view.ts';
import { OutgoingTurn } from './chat/outgoing-turn.ts';
import { LiveAnswers } from './chat/live-answer.ts';
import { LiveInference } from './chat/inference-progress.ts';
import { MessageHistory, TranscriptView } from './chat/history-window.ts';
import { ComposerShortcuts, type ComposerCommand } from './chat/composer-shortcuts.ts';
import { renderSettingsTools } from './settings-tools.ts';
import { catalogHeading } from './catalog-heading.ts';
import { catalogOrder, catalogTitles, creativeGroups } from './catalog-groups.ts';
import { catalogInventory, capabilityLabel, mediaRows, routeTerms } from './catalog-inventory.ts';
import { showStudio } from './chat/studio.ts';
import { ModelQuotaIndicator } from './chat/model-quota.ts';
import { downloadCapacityNote, downloadGroups, downloadReviewButton, pendingDownload } from './chat/download-approvals.ts';
import { showChatStatus } from './chat/status-dialog.ts';
import { changedFilePreview } from './chat/file-preview.ts';
import { MediaThread, activeMedia, mediaCard, mediaChoices, mediaDetails, mediaRevision, updateMediaProgress, type StepMedia } from './chat/media.ts';
import type { MediaJob } from '../src/contracts.ts';
import { renderTeamPanel, renderAgentDetail, renderTaskGraph, type AgentViewControls, type TaskDetailTab } from './agents/team-view.ts';
import { createTaskMailbox } from './agents/task-mailbox.ts';
import { teamProfilePanel } from './agents/team-profile.ts';
import { renderRunAccess } from './agents/run-access.ts';
import { taskBrowser } from './agents/task-browser.ts';
import type { RunAccessView, RunCapability } from '../src/run-access.ts';
import { activeRunStatuses, closedRunStatuses, statusTone, taskPaused } from './agents/status.ts';
import type { ViewControls } from './ui/controls.ts';

type View = WorkspacePosition['view'];
type FolderTool = typeof sharedFolderTools[number]['view'];
const isFolderTool = (view: string | null): view is FolderTool => sharedFolderTools.some(tool => tool.view === view);
type HomePhase = 'project' | 'conversation' | 'done';
type ConversationMenuPosition = { context: string; selector: string; scrollTop: number };
const projectViews = new Set<View>(['control','agents','journey','knowledge','releases','workspace']);
const views: View[] = ['control', 'agents', 'journey', 'knowledge', 'releases', 'models', 'connections', 'workspace', 'explorer', 'terminal', 'infrastructure', 'servers', 'manual', 'settings', 'tools', 'mcp'];
type TeamRole = 'primary' | 'researcher' | 'coder' | 'reviewer';
type ElementTag = keyof HTMLElementTagNameMap;
interface ServerChoice extends ServerRootChoice { status: string; }
interface ServerEntry { id: string; key: string; label: string; path?: string; ids: string[]; canOpen: boolean; canCreate: boolean; status?: string; rootRestricted?: boolean; }
interface ChatWorkspace {
  kind: 'local' | 'ssh' | 'editor' | 'missing';
  machine?: string;
  path?: string;
  notice?: string;
  blocked?: boolean;
  machineKey?: string;
}

interface ComposerNotice {
  text: string;
  label: string;
  action?: () => void;
  key?: string;
  turn?: boolean;
  resume?: () => Promise<void>;
  resumeWithModel?: () => void;
}

/** An edit is a separate, short-lived selection. Never route it through draft persistence. */
interface MessageAttachmentEdit {
  dialog: HTMLDialogElement;
  fileInput: HTMLInputElement;
  files: Artifact[];
  busy: boolean;
  current(): boolean;
  render(): void;
  problem(message: string): void;
}
interface DeliveryState { key: string; conversationId: string; manifest?: ConversationDeliveries; error?: string; }
interface Delegates { eligible: Array<{ id: string; name: string; role: string }>; userIds: string[]; shared: boolean; }
const labels: Record<string, string> = { queued: 'In coda', planning: 'Pianificazione', executing: 'In esecuzione', reviewing: 'Revisione', verifying: 'Verifica', awaiting_release: 'Pronto al rilascio', deploying: 'Rilascio in corso', succeeded: 'Completato', failed: 'Errore', paused: 'In pausa', cancelled: 'Annullato', interrupted: 'Interrotto', blocked: 'Bloccato', running: 'Al lavoro', online: 'Online', offline: 'Offline', stale: 'Dato non recente', unknown: 'Non rilevato', ready: 'Disponibile', cooldown: 'In attesa quota', approved: 'Approvata', candidate: 'Da confermare', retired: 'Archiviata', pending: 'Da approvare', denied: 'Negata', expired: 'Scaduta' };
const roleLabels: Record<string, string> = { primary: 'Orchestratore', coder: 'Sviluppatore', researcher: 'Ricercatore', reviewer: 'Revisore', tester: 'Verificatore', release: 'Release', admin: 'Amministratore', operator: 'Operatore', member: 'Membro', viewer: 'Osservatore' };


export function mountApp(root: HTMLElement, api: ClientApi): ControlRoom { return new ControlRoom(root, api); }

const displayWorkspacePart = (value: string) => value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, c => '\\u{' + c.codePointAt(0)!.toString(16).toUpperCase() + '}');

export class ControlRoom {
  private readonly t: ReturnType<typeof translator>;
  private labels: Record<string, string> = {};
  private roleLabels: Record<string, string> = {};
  private updateShellLanguage!: () => void;
  private readonly root: HTMLElement;
  private readonly boot: HTMLElement;
  private readonly preparation: ServerPreparation;
  private readonly approvalAlerts:ApprovalAlerts;
  private approvalExpiry?: ReturnType<typeof setTimeout>;
  private approvalList?: ()=>void;
  private readonly interface: HTMLElement;
  private readonly api: ClientApi;
  private readonly document: Document;
  private readonly win: Window;
  private data?: Bootstrap;
  private serverNameCache?: { data: Bootstrap; language: string; names: ReturnType<typeof serverNames> };
  private projectId = '';
  private readonly savedWorkspaceSelections = new Set<string>();
  private conversationId = '';
  private routeId = '';
  private bannerKind: 'none' | 'transient-refresh' | 'persistent' = 'none';
  private shortcutProvider = '';
  private shortcutModel = '';
  private runId = '';
  private taskId = '';
  private view: View = 'control';
  private readonly chatOptionContexts = new WeakMap<HTMLDialogElement, string>();
  private viewTrail: Array<{view: View; projectId: string; homePhase: HomePhase; menu?: ConversationMenuPosition; settings?: { open:string[]; scroll:number; target:View }}> = [];
  private knowledgeTab: 'memories' | 'files' | 'search' = 'memories';
  private taskTab: TaskDetailTab = 'output';
  private selectedAttachments: Artifact[] = [];
  private unavailableAttachments: string[] = [];
  private attachmentRenderKey = '';
  // Only successful writes concurrent with the current bootstrap may fill gaps
  // in its older snapshot. Never carry cached metadata across later reads.
  private readonly concurrentUploads = new Map<string,Artifact>();
  private requestedSelection?: { id: string; key: string; epoch: number; edit?: MessageAttachmentEdit; timer: number };
  private attachmentEdit?: MessageAttachmentEdit;
  private readonly attachmentUploads = new Map<string | MessageAttachmentEdit, Promise<void>>();
  private events: RunEvent[] = [];
  private taskProgress = new Map<string, { text: string; cursor: number; incomplete: boolean }>();
  private telemetryHistory = new Map<string, Array<{ observedAt: string; gpuPercent: number }>>();
  private deliveryState?: DeliveryState;
  private deliveriesExpanded = false;
  private drafts = new Map<string, import('./drafts.ts').DraftContent>();
  // Only the active route is synced. Keep other choices while comparing models in one unsent draft.
  private readonly draftEfforts = new Map<string, Map<string, string | null>>();
  private draftSync?: DraftSync;
  // Memory only. Restore after an expired session on the same host and for the
  // same owner. DraftSync will surface concurrent edits as normal conflicts.
  private interruptedDrafts?: {user:string; endpoint?:string; drafts:Map<string,import('./drafts.ts').DraftContent>};
  private draftTimer?: ReturnType<typeof setTimeout>;
  private draftTimerKey?: string;
  private remotePosition?: WorkspacePosition;
  private disposers: Array<() => void> = [];
  private subscription?: () => void;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private urgentRefresh = false;
  private refreshFailures = 0;
  private recoveryTimer?: ReturnType<typeof setTimeout>;
  private loading?: Promise<void>;
  private loginDialog?: HTMLDialogElement;
  private disposed = false;
  private sending = false;
  private outgoing?: OutgoingTurn;
  private connected?: boolean;
  private searchQuery = '';
  private searchResults?: { projectId: string; value: KnowledgeSearchResult };
  private sourceDialog?: HTMLDialogElement;
  private knowledgeEpoch = 0;
  private historicRuns = new Map<string, Run>();
  private historicEvidence = new Map<string, Evidence>();
  private historyCursor?: string | null;
  private historyLoading = false;
  private evidencePages = new Map<string, { nextCursor: string | null; total: number }>();
  private autonomy = { maxIterations: DEFAULT_REVIEW_CYCLES, maxParallel: 3 };
  private nextApproval?: { key: string; destination: string; automatic: boolean; permissions: Run['permissions'] };
  private readonly changingAccess = new Set<string>();
  private accessWatch?: { key: string; id: string; expiresAt: FullAccessGrant['expiresAt']; timer?: ReturnType<typeof setTimeout> };
  private readonly temporaryApprovals = new Map<string, string>();
  private inlineApprovalKey = '';
  private readonly decidingApprovals = new Set<string>();
  private composerBlockerKey = '';
  private readonly changingTurns = new Map<string, 'resume' | 'cancel'>();
  private nextWorkspaceIsolation?: 'shared' | 'git-worktree';
  private nextBackground?: { key: string; durationMinutes: number; acceptanceCriteria: string };
  private customParallel = false;
  private accountLoginDialog?: HTMLDialogElement;
  private loginAccountId?: string;
  private loginTimer?: ReturnType<typeof setTimeout>;
  private loginFingerprint?: string;
  private currentLoginOperation?: string;
  private finishedLoginOperation?: string;
  private loginAttempt = 0;
  private loginOptions?: { command?: string; docsUrl?: string; stayInChat?: boolean; verification?: boolean };
  private accountSearch = '';
  private readonly expandedAccountDetails = new Set<string>();
  private roleEdits = new Map<string, string>();
  private missionLimit = 6;
  private agentRunFilter = 'recent';
  private taskMailboxes = new Map<string, ReturnType<typeof createTaskMailbox>>();
  private runAccess = new Map<string, RunAccessView>();
  private runAccessLoading = new Set<string>();
  private teamProfileView?: { key: string; element: HTMLElement };
  private catalogQuery = '';
  private catalogFamily = '';
  private catalogKind = '';
  private catalogUnfilteredOpen = new Set<string | undefined>();
  private serversPage?: { key: string; element: HTMLElement };
  private readonly desktopRepositories = new DesktopRepositoryCache();
  private workspacePanel?: { key: string; home?: {scope:string; directory?:string}; element: HTMLElement; desktopGit?: DesktopGitView; ready?:Promise<unknown> };
  private editorPanel?: { key: string; element: HTMLDetailsElement };
  private settingsPanel?: { key: string; element: HTMLElement };
  private manualKey = '';
  private manualTopic = '';
  private discovering = new Set<string>();
  // Temporary preferences are intentionally absent from shared drafts.
  private nextRouting = new Map<string, RoutingDraft>();
  private routingOverrides = new Map<string, RoutingDraft>();
  private streamFrame?: number;
  private packetTimer?: ReturnType<typeof setTimeout>;
  private motionEnabled = true;
  private readonly appearance: ReturnType<typeof createAppearance>;
  private appearanceRevision = 0;
  private activityOpenRuns = new Set<string>();
  private readonly dismissedDeliveryNotices = new Set<string>();
  private appearanceWrites = 0;
  private appearanceQueue = Promise.resolve();
  private transcript?: TranscriptView;
  private modelPickerRender?: () => void;
  private readonly media: MediaThread;
  private mediaChoice?: { key:string; id:string };
  private workingFolderPickerRender?: () => void;
  private teamJourney?: {key:string; panel:ProjectJourney};
  private teamRefresh?: ReturnType<typeof setTimeout>;
  private teamThread = '';
  private teamRun = '';
  private journeyQuery = '';
  private journeyEventId?: number;
  private journal = new Map<string, { events: RunEvent[]; nextCursor: number | null }>();
  private journalLoading = new Set<string>();
  private journalErrors = new Map<string, string>();
  private host?: HostContext;
  private desktopChoice?: { id: string; path: string };
  private remoteRootChoice?: string;
  private remoteBinding?: EditorWorkspaceContext['binding'];
  private homePhase: HomePhase = 'project';
  private homeServerId = '';
  private personalView?: PersonalView;
  private homeKey = '';
  private homeHistory?: ConversationHistory;
  private editorLookup?: { key: string; projectId?: string; pending: boolean };
  private identityEpoch = 0;
  private readonly modelQuota: ModelQuotaIndicator;
  private readonly composerShortcuts: ComposerShortcuts;
  private readonly conversationHistory: ConversationHistory;
  private readonly liveAnswers = new LiveAnswers();
  private readonly liveInference = new LiveInference();
  private readonly messageHistory: MessageHistory;
  private readonly workbench: Workbench;
  private readonly gitIdentity: GitIdentityControl;
  private conversationPages = new Map<string, { items: Conversation[]; nextCursor: string | null; total: number; loading: boolean; ready?: Promise<void>; error?: string }>();
  private conversationPagingAvailable = true;
  private conversationScope: ConversationScope = 'mine';
  private historyArchived = false;
  private threadSearchTimer?: ReturnType<typeof setTimeout>;
  private projectSelections = new Map<string, { conversationId: string; runId: string; taskId: string }>();
  private creatingConversation = false;
  private renderedConversationId = '';
  private renderedHistoryRevision = 0;
  private threadOpening = false;
  private followsLatest = true;
  private renderedMessages = new Map<string, { key: string; text?: string; element: HTMLElement; workspace?: string }>();
  private panelTriggers: Partial<Record<'sidebar' | 'team', HTMLElement>> = {};
  private readonly resizeComposer?: () => void;

  constructor(root: HTMLElement, api: ClientApi) {
    this.root = root; this.api = api;
    this.document = root.ownerDocument; this.win = this.document.defaultView!;
    this.t = translator(this.document);
    this.media = new MediaThread(this.win,api,() => { if (!this.disposed) this.renderMessages(); });
    this.disposers.push(() => this.media.dispose());
    this.disposers.push(() => this.liveInference.bind());
    this.gitIdentity = new GitIdentityControl(root,api);
    this.disposers.push(() => this.gitIdentity.update(undefined));
    this.disposers.push(() => this.root.querySelector<HTMLDialogElement>('.chat-status-dialog[open]')?.close());
    if (api.onGitHubSessionChange) this.disposers.push(api.onGitHubSessionChange(() => this.gitIdentity.checkSession()));
    this.messageHistory = new MessageHistory(api, {
      current: id => this.data?.conversations.find(chat => chat.id === id),
      error: (id, error) => { if (!this.disposed && this.conversationId === id) this.showBanner(this.errorMessage(error), true); },
      invalid: () => this.english ? 'Invalid history cursor' : 'Cursore storico non valido',
    });
    this.boot = root.querySelector<HTMLElement>('[data-boot]') ?? this.el('div', 'boot');
    this.boot.setAttribute('data-boot', '');
    this.interface = this.el('div', 'control-room-interface');
    this.interface.innerHTML = controlRoomShell(STANDARD_MESSAGE_CHARS);
    for (const select of this.interface.querySelectorAll('select')) prepareSelectLabel(select);
    this.beginStartup();
    this.preparation = new ServerPreparation(this.interface,this.boot);
    this.disposers.push(()=>{this.preparation.reset();this.clearDesktopGit();clearTimeout(this.approvalExpiry);clearTimeout(this.accessWatch?.timer);});
    root.replaceChildren(this.boot, this.interface, this.preparation.indicator);
    this.approvalAlerts=new ApprovalAlerts(this.win,this.api,text=>this.toast(text));
    this.disposers.push(()=>this.approvalAlerts.dispose());
    this.q('#approval-inbox').onclick=()=>this.showApprovalList();
    const findConversation = (id: string) => this.data?.conversations.find(c => c.id === id);
    this.conversationHistory = new ConversationHistory(this.q('#history'), id => {
      const c = findConversation(id); if (c) this.selectConversation(c);
    }, id => {
      const c = findConversation(id); if (c) this.conversationDetails(c);
    });
    this.modelQuota = new ModelQuotaIndicator(root,api,()=>this.chatCommands().find(command=>command.name==='status')?.open());
    this.disposers.push(()=>this.modelQuota.dispose());
    this.composerShortcuts = new ComposerShortcuts(this.q('#message-input'), this.q('#composer-commands'), () => this.chatCommands(), () => {
      const current = this.conversation;
      const owned = this.canWrite && !!current && current.ownerId === this.data?.user.id && current.projectId === this.project?.id;
      return {
        scope: owned ? [current.ownerId, current.projectId, current.id, current.historyRevision ?? 0].join('/') : '',
        requests: owned ? current.messages.filter(message => message.role === 'user' && message.text.trim()) : [],
      };
    });
    this.installIcons(); this.bind();
    this.workbench = mountWorkbench(root, api, {
      host:()=>this.host,
      gitAccount: () => this.gitIdentity.button('sidebar'),
      homeRepository: (id,path) => {
        if (!this.choosingHome || this.homeServerId !== id) return;
        if (path && this.view === 'workspace') {
          this.prepareWorkspace(this.q('#page-view'),path);
          if (this.win.innerWidth <= 720) this.setPanelOpen('sidebar',false);
        }
        return this.workspacePanel?.home?.directory;
      },
      navigate: view => {
        if (views.includes(view as View)) this.goToView(view as View);
        return this.view === view;
      },
      refresh: () => this.refresh(),
      onExplorerError: error => this.toast(this.errorMessage(error),true),
      onUploadMessage: (message,failed) => this.toast(message,failed),
      onFilePreviewChange: previewing => {
        this.previewingFile = previewing;
        this.updateNewConversationButtons();
      },
      setPanelOpen: (panel, open, trigger) => this.setPanelOpen(panel, open, trigger),
      hasMission: () => !this.choosingHome && !!this.drawerMission,
      openEditorProject: () => this.openEditorProject(),
      importEditorSsh: api.importSshConfig,
      profile: {
        openPersonalViews: () => this.personalViewsDialog(),
        signOut: () => { void this.logout(); },
        roleLabel: role => this.roleLabels[role] ?? role,
      },
    });
    this.disposers.push(() => this.workbench.dispose());
    const messages = this.q('#messages');
    const Resize = this.document.defaultView?.ResizeObserver;
    if (!this.document.defaultView?.CSS?.supports('field-sizing', 'content')) {
      const input = this.q<HTMLTextAreaElement>('#message-input');
      let width = 0, text: string | undefined;
      this.resizeComposer = () => {
        const nextWidth = input.offsetWidth;
        if (!nextWidth || (width === nextWidth && text === input.value)) return;
        width = nextWidth;
        text = input.value;
        const scroll = input.scrollTop;
        input.style.blockSize = '0px';
        input.style.blockSize = `${input.scrollHeight}px`;
        input.scrollTop = scroll;
      };
      if (Resize) {
        const observer = new Resize(this.resizeComposer);
        observer.observe(input);
        this.disposers.push(() => observer.disconnect());
      }
    }
    if (Resize) {
      let width = messages.clientWidth, height = messages.clientHeight;
      const onScroll = () => {
        if (!height || !width || width !== messages.clientWidth || height !== messages.clientHeight) return;
        this.followsLatest = messages.scrollHeight - messages.clientHeight - messages.scrollTop <= 4;
        if (!this.followsLatest && this.transcript?.loading) this.threadOpening = false;
      };
      messages.addEventListener('scroll', onScroll, {passive:true});
      // The scrolling region reserves gutters on both sides. Count them as
      // part of the reading inset so the chat stays aligned with the composer.
      const observer = new Resize(() => {
        const resized = width !== messages.clientWidth || height !== messages.clientHeight;
        width = messages.clientWidth;
        height = messages.clientHeight;
        const gutter = `${(messages.offsetWidth - messages.clientWidth) / 2}px`;
        if (messages.style.getPropertyValue('--thread-scroll-inset') !== gutter) messages.style.setProperty('--thread-scroll-inset', gutter);
        if (resized && height && this.threadOpening) this.scrollOpenedThread(messages);
        else if (resized && height && this.followsLatest) messages.scrollTop = messages.scrollHeight;
      });
      observer.observe(messages);
      this.disposers.push(() => { observer.disconnect(); messages.removeEventListener('scroll', onScroll); });
    }
    this.updateShellLanguage = bindShellLanguage(root, this.t);
    this.setLanguage(this.api.getLanguage?.() ?? readLanguage(this.win));
    this.boot.setAttribute('aria-label', this.t('Collegamento alla control room…'));
    this.syncNavigation();
    this.appearance = createAppearance(this.win, enabled => this.applyMotion(enabled), api.native);
    this.disposers.push(() => this.appearance.dispose());
    this.disposers.push(()=>this.clearSelectionRequest());
    if (api.onSelection) this.disposers.push(api.onSelection(selection => {
      // The VS Code command can also be started in the editor itself. Only
      // replies to the paperclip have a request and an originating draft.
      let edit = this.attachmentEdit;
      if (selection.requestId !== undefined) {
        const request = this.requestedSelection;
        if (!request || request.id !== selection.requestId) return;
        this.clearSelectionRequest();
        if (request.epoch !== this.identityEpoch || request.key !== this.routingKey) return;
        edit = request.edit;
        if (edit) { edit.busy = false; edit.render(); }
        else if (!selection.name || !selection.content || this.readingSharedChat || this.choosingHome) this.updateComposer();
      }
      if (this.choosingHome) { this.toast(this.t('Scegli un server e una conversazione.'), true); return; }
      if (this.readingSharedChat) return;
      if (edit && (!edit.current() || edit.busy)) return;
      if (!selection.name || !selection.content) {
        const warning = this.english ? 'Select some text in a trusted VS Code editor first.' : 'Seleziona prima del testo in un editor attendibile di VS Code.';
        if (edit) edit.problem(warning); else this.toast(warning,true);
        return;
      }
      const scope = this.uploadScope('chat',edit);
      void this.withAttachmentUpload(scope, () => this.uploadAttachment(selection.name,selection.content,scope));
    }));
    if (api.onHost) this.disposers.push(api.onHost(host => {
      const changed = !host.trusted || this.host?.remoteName !== host.remoteName || this.host?.endpoint !== host.endpoint ||
          this.host?.workspaceHost !== host.workspaceHost || this.host?.editorMachineIdentity !== host.editorMachineIdentity ||
          this.host?.localDevice !== host.localDevice || this.host?.localUserHome !== host.localUserHome ||
          this.host?.localServerRoot !== host.localServerRoot;
      if (changed || this.host?.activeFolder !== host.activeFolder) this.remoteBinding = undefined;
      if (changed) {
        this.clearDesktopGit();
        this.desktopChoice = undefined;
        this.remoteRootChoice = undefined;
        this.historyArchived = false;
        for (const key of this.conversationPages.keys()) if (key.startsWith('server:desktop\0')) this.conversationPages.delete(key);
        this.root.querySelector<HTMLDialogElement>('.desktop-workspace-dialog[open]')?.close();
      }
      this.host = host;
      this.gitIdentity.hostChanged(host.trusted === true);
      this.renderWorkspaceContext();
      if (this.data) {
        if (changed) void this.restoreDesktopWorkspace();
        this.renderHome(); this.renderWorkingFolderTrigger(); this.workingFolderPickerRender?.(); this.updateWorkbench();
        this.updateComposer();
      }
      this.syncEditorWorkspace();
      if (this.view === 'workspace') { this.renderPage(); this.updateWorkbench(); }
    }));
    if (api.onConfigured) this.disposers.push(api.onConfigured(() => { this.beginStartup(); this.clearPrivateView(); void this.refresh(true); }));
    void this.refresh(true);
  }

  private beginStartup(): void {
    this.interface.hidden = this.interface.inert = true;
    this.boot.replaceChildren();
    this.boot.setAttribute('role', 'status');
    this.boot.setAttribute('aria-label', this.t('Collegamento alla control room…'));
    this.boot.hidden = false;
  }

  private finishStartup(showInterface = true): void {
    this.boot.hidden = true;
    this.interface.hidden = !showInterface;
    // A background refresh can complete while the selected server still loads.
    this.interface.inert = !showInterface || !this.preparation.indicator.hidden;
    if (showInterface) this.scrollOpenedThread(this.q('#messages'));
  }

  private editorSignIn(retry?: HTMLButtonElement): HTMLElement {
    const actions = this.el('div', 'editor-sign-in');
    actions.append(this.button(this.t('Accedi a portal.example.invalid'), () => this.api.configure?.('portal'), { className:'button primary full', icon:'login' }));
    if (retry) actions.append(retry);
    actions.append(this.button(this.t('Configura connessione'), () => this.api.configure?.('custom'), { className:'button subtle full', icon:'plug' }));
    return actions;
  }

  private startupError(error: unknown): void {
    this.boot.removeAttribute('role');
    this.boot.removeAttribute('aria-label');
    const message = this.el('p', '', this.errorMessage(error));
    message.setAttribute('role', 'alert');
    const retry = this.button(this.t('Riprova'), () => { this.beginStartup(); return this.refresh(true); }, { icon: 'refresh' });
    if (this.api.native && this.api.configure) {
      const card = this.el('section', 'editor-reconnect');
      const logo = this.el('div', 'login-symbol product-logo');
      logo.setAttribute('aria-hidden', 'true');
      card.append(logo, this.el('h1', '', this.t('Accedi alla Control Room')), message, this.editorSignIn(retry));
      this.boot.replaceChildren(card);
    } else this.boot.replaceChildren(message, retry);
    this.boot.hidden = false;
  }

  private errorMessage(error: unknown): string { return error instanceof Error ? this.t(error.message) : this.t('Operazione non riuscita.'); }
  private value(input: unknown, suffix = '', digits = 1): string { return typeof input === 'number' && Number.isFinite(input) ? `${this.formatNumber(input, digits)}${suffix}` : '—'; }
  private localeFormats?: ReturnType<typeof createLocaleFormats>;
  private get formats() {
    const language = this.document.documentElement.lang;
    if (this.localeFormats?.language !== language) this.localeFormats = createLocaleFormats(language);
    return this.localeFormats;
  }
  private formatNumber(input: number, digits = 0): string {
    const formats = this.formats;
    let formatter = formats.numbers.get(digits);
    if (!formatter) {
      formatter = new Intl.NumberFormat(formats.language, { maximumFractionDigits: digits });
      formats.numbers.set(digits, formatter);
    }
    return formatter.format(input);
  }
  private bytes(input?: number): string { if (input === undefined || !Number.isFinite(input)) return '—'; if (input < 1024) return `${input} B`; if (input < 1024 ** 2) return `${this.formatNumber(input / 1024, 1)} KB`; if (input < 1024 ** 3) return `${this.formatNumber(input / 1024 ** 2, 1)} MB`; return `${this.formatNumber(input / 1024 ** 3, 1)} GB`; }
  private time(date?: string): string { if (!date) return '—'; const value = new Date(date); return Number.isFinite(value.getTime()) ? this.formats.time.format(value) : '—'; }
  private dateTime(date: string): string {
    const value = new Date(date);
    return Number.isFinite(value.getTime()) ? this.formats.dateTime.format(value) : '—';
  }
  private eventTitle(type: string): string {
    const titles: Record<string, string> = { 'approval.decided': this.t('Approvazione aggiornata'), 'task.attempt_started': this.t('Tentativo avviato'), 'task.attempt_finished': this.t('Tentativo concluso'), 'operation.started': this.t('Operazione avviata'), 'operation.updated': this.t('Operazione aggiornata'), 'operation.reconciled': this.t('Effetto riconciliato'), 'run.recovered': this.t('Attività recuperata'), 'plan.created': this.t('Piano registrato') };
    return titles[type] ?? type;
  }
  private reconciliationLabel(outcome: 'applied' | 'not_applied' | 'rolled_back'): string {
    return { applied: this.t('Effetto applicato'), not_applied: this.t('Effetto non applicato'), rolled_back: this.t('Effetto annullato sul target') }[outcome];
  }
  private relativeTime(date?: string): string { if (!date) return this.t('mai'); const timestamp = new Date(date).getTime(); if (!Number.isFinite(timestamp)) return '—'; const seconds = Math.round((timestamp - Date.now()) / 1000); const relative = this.formats.relative; if (Math.abs(seconds) < 60) return seconds > 0 ? this.t('tra poco') : this.t('ora'); if (Math.abs(seconds) < 3600) return relative.format(Math.round(seconds / 60), 'minute'); if (Math.abs(seconds) < 86400) return relative.format(Math.round(seconds / 3600), 'hour'); return relative.format(Math.round(seconds / 86400), 'day'); }

  private q<T extends HTMLElement = HTMLElement>(selector: string): T { const node = this.root.querySelector<T>(selector); if (!node) throw new Error(`UI node missing: ${selector}`); return node; }
  private el<K extends ElementTag>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
    const node = this.document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    if (tag === 'select') prepareSelectLabel(node as HTMLSelectElement);
    return node;
  }
  private icon(name: IconName): SVGSVGElement { return createIcon(this.document, name); }
  private inferenceBadge(origin: InferenceOrigin, compact = false): HTMLElement {
    const badge = this.el('span', 'inference-origin' + (compact ? ' inference-origin-compact' : ''));
    badge.dataset.inferenceOrigin = origin;
    const label = origin === 'local' ? this.t('Locale') : origin === 'cloud' ? 'Cloud' : 'Endpoint';
    badge.title = origin === 'local' ? this.t('Inferenza su risorse locali')
      : origin === 'cloud' ? this.t('Inferenza su un provider cloud') : this.t('Origine dell’inferenza non dichiarata');
    badge.append(this.icon(origin === 'local' ? 'chip' : origin === 'cloud' ? 'cloud' : 'plug'),
      this.el('span', compact ? 'sr-only' : '', label));
    return badge;
  }
  private button(label: string, action: () => void | Promise<void>, options: { className?: string; icon?: IconName; disabled?: boolean; title?: string } = {}): HTMLButtonElement { const button = this.el('button', options.className ?? 'button', label); button.type = 'button'; if (options.icon) button.prepend(this.icon(options.icon)); if (options.disabled) button.disabled = true; if (options.title) { button.title = options.title; if (!label) button.setAttribute('aria-label', options.title); } button.addEventListener('click', () => { void this.perform(button, action); }); return button; }
  private pill(status: string, text?: string): HTMLElement { return this.el('span', `pill ${statusTone(status)}`, text ?? this.labels[status] ?? status); }
  private field(label: string, input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, note?: string): HTMLElement {
    const field = this.el('div', 'form-field');
    input.id ||= `field-${Math.random().toString(36).slice(2)}`;
    const labelNode = this.el('label', '', label);
    labelNode.htmlFor = input.id;
    field.append(labelNode, input);
    if (note) {
      const help = this.el('p', 'fine-print', note);
      help.id = input.id + '-help';
      input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), help.id].filter(Boolean).join(' '));
      field.append(help);
    }
    return field;
  }
  private input(type: string, value = '', placeholder = ''): HTMLInputElement { const input = this.el('input'); input.type = type; input.value = value; input.placeholder = placeholder; return input; }
  private select(options: Array<{ value: string; label: string; section?: ModelSection }>, value = ''): HTMLSelectElement {
    const select = this.el('select');
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const item of options) {
      let parent: HTMLSelectElement | HTMLOptGroupElement = select;
      if (item.section) {
        let group = groups.get(item.section.id);
        if (!group) {
          group = this.el('optgroup'); group.label = [item.section.title, item.section.detail].filter(Boolean).join(' · ');
          groups.set(item.section.id, group); select.append(group);
        }
        parent = group;
      }
      const option = this.el('option', '', item.label); option.value = item.value; parent.append(option);
    }
    select.value = value;
    return select;
  }

  private viewControls(): ViewControls & { openAttachment(file: Artifact): void } {
    return {
      openAttachment: this.openAttachment.bind(this),
      document: this.document, t: this.t, el: this.el.bind(this), button: this.button.bind(this), icon: this.icon.bind(this),
      pill: this.pill.bind(this), progress: this.progress.bind(this), time: this.time.bind(this), dateTime: this.dateTime.bind(this),
      value: this.value.bind(this), formatNumber: this.formatNumber.bind(this),
    };
  }
  private agentViewControls(): AgentViewControls { return { ...this.viewControls(), labels: this.labels, roleLabels: this.roleLabels }; }

  private installIcons(): void {
    const ids: Record<string, IconName> = { 'open-home': 'home', 'chat-options': 'more', 'close-navigation': 'close', 'new-project': 'plus', 'new-conversation': 'plus', 'folder-options-trigger': 'folder', 'project-settings': 'sliders', 'manage-workspace': 'folder', 'add-developer': 'people', 'folder-visibility': 'eye', 'folder-rename': 'edit', 'folder-delete': 'trash', 'close-banner': 'close', 'attach-file': 'paperclip', send: 'up', stop: 'stop', 'close-team': 'close', 'guest-login-btn': 'login' };
    for (const [id, icon] of Object.entries(ids)) this.q(`#${id}`).prepend(this.icon(icon));
    this.q('#team-title').prepend(this.icon('people'));
    for (const {view, icon} of sharedFolderTools) this.q(`#folder-options [data-view="${view}"]`).prepend(this.icon(icon));
    const previous = this.q('#view-back');
    previous.append(this.icon('back'));
    previous.title = this.english ? 'Back' : 'Indietro';
    previous.setAttribute('aria-label', previous.title);
    this.q('#model-picker').append(this.icon('down'));
    this.q('#chat-shared-discussion').append(this.icon('people'));
    this.q('#chat-folder-scope').addEventListener('click',()=>this.chatFolderDialog());
    this.q('.workspace-context-folder').prepend(this.icon('folder'));
    for (const control of this.root.querySelectorAll<HTMLButtonElement>('button[aria-label]:not([title])')) {
      control.title = control.getAttribute('aria-label')!;
    }
  }

  private bind(): void {
    this.q('#view-back').addEventListener('click', () => this.navigateBack());
    this.q('#chat-shared-discussion').addEventListener('click', () => {
      const source = this.conversation?.journeySourceThreadId;
      if (!source || !this.project || !this.data?.workbenchFeatures?.projectJourney || this.view !== 'control' || this.choosingHome) return;
      this.openProjectJourney(source);
      this.q('#page-title').focus({preventScroll: true});
    });
    this.q('#chat-options').addEventListener('click', () => this.conversationOptions(this.conversation));
    const followHash = () => { if (this.data) this.applyShortcut(); };
    this.win.addEventListener('hashchange', followHash);
    this.disposers.push(() => this.win.removeEventListener('hashchange', followHash));
    const homeClick = (event: MouseEvent) => {
      if (!(event.target as Element | null)?.closest('[data-open-home]')) return;
      event.preventDefault(); this.openHome();
    };
    this.root.addEventListener('click', homeClick);
    this.disposers.push(() => this.root.removeEventListener('click', homeClick));
    this.q('.skip-link').addEventListener('click', event => { event.preventDefault(); this.setView('control'); this.q(this.choosingHome ? '#native-start-title' : '#message-input').focus(); });
    const folderMenu = this.q<HTMLDetailsElement>('#folder-options');
    const folderTrigger = this.q('#folder-options-trigger');
    folderMenu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !folderMenu.open) return;
      event.preventDefault(); event.stopPropagation();
      folderMenu.open = false; folderTrigger.focus();
    });
    this.q('#folder-options-panel').addEventListener('click', event => {
      if (!(event.target as Element).closest('button:not(:disabled)') || !folderMenu.open) return;
      folderMenu.open = false;
      folderTrigger.focus();
    }, { capture: true });
    for (const item of folderMenu.querySelectorAll<HTMLButtonElement>('[data-view]'))
      item.addEventListener('click', () => this.goToView(item.dataset.view as View));
    this.bindWorkingFolderPicker();
    this.bindHistorySearch(this.q('#history-search'));
    this.q('#history-scopes').replaceWith(this.historyScopes('history-scopes'));
    this.q('#older-threads').addEventListener('click', () => this.loadEarlierConversations());
    this.q('#new-project').addEventListener('click', () => this.projectDialog());
    this.q('#project-settings').addEventListener('click', () => this.projectDialog(this.project));
    this.q('#folder-visibility').addEventListener('click', () => { if (this.project) this.projectVisibilityDialog(this.project); });
    this.q('#folder-rename').addEventListener('click', () => this.renameProject(this.projectId));
    this.q('#folder-delete').addEventListener('click', () => this.confirmProjectDeletion(this.projectId));
    this.q('#manage-workspace').addEventListener('click', () => {
      const project = this.project;
      if (project) this.setDefaultFolder(project.id);
    });
    this.q('#new-conversation').addEventListener('click', () => { void this.newConversation(); });
    this.q('#model-picker').addEventListener('click', () => this.chooseModel());
    const clearMedia = this.button('', () => {
      this.mediaChoice = undefined;
      this.updateComposer();
      this.q('#message-input').focus();
    }, {className:'icon-button',icon:'close'});
    const media = this.el('div','media-choice');
    media.id = 'media-choice';
    media.hidden = true;
    media.append(this.icon('image'),this.el('span'),clearMedia);
    this.q('#attachments-preview').after(media);
    const storage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== LANGUAGE_KEY) return;
      const language = readLanguage(this.win);
      // Keep a partially completed wizard in its original language until the user closes it.
      const modal = this.root.querySelector('dialog[open]');
      if (modal && modal !== this.loginDialog) modal.addEventListener('close', () => this.setLanguage(readLanguage(this.win)), { once: true });
      else this.setLanguage(language);
    };
    this.win.addEventListener('storage', storage);
    this.disposers.push(() => this.win.removeEventListener('storage', storage));
    this.q('#composer').addEventListener('submit', event => { event.preventDefault(); if (!this.composerShortcuts.choose()) void this.send(); });
    this.q<HTMLTextAreaElement>('#message-input').addEventListener('keydown', event => {
      if (this.composerShortcuts.keydown(event)) { event.preventDefault(); return; }
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.q<HTMLFormElement>('#composer').requestSubmit(); }
    });
    this.q('#message-input').addEventListener('input', () => this.composerInput());
    this.q<HTMLTextAreaElement>('#message-input').addEventListener('paste', event => this.pasteImages(event));
    this.q('#message-input').addEventListener('click', () => { if (this.data?.user.id === 'guest') this.showLogin(); });
    this.q('#mode-select').addEventListener('change', () => this.updateComposer());
    this.q<HTMLSelectElement>('#reasoning-effort').addEventListener('change', event => {
      const { value } = event.currentTarget as HTMLSelectElement;
      const route = this.route(this.routeId);
      if (this.automaticModel || !route || !this.projectId || !this.canWrite || this.readingSharedChat) return;
      if (value && !this.reasoningLevels(route).includes(value)) return;
      const current = this.drafts.get(this.routingKey);
      this.drafts.set(this.routingKey, { text: '', attachmentIds: [], ...current, routeId: route.id, reasoningEffort: value || null });
      this.saveDraft();
    });
    this.q('#stop').addEventListener('click', () => { const run = this.stopTarget; if (run) void this.runAction(run, 'cancel'); });
    this.q('#add-developer').addEventListener('click', () => this.projectPeopleDialog());
    this.q('#attach-file').addEventListener('click', () => this.attachmentDialog('chat'));
    const approvalMode = this.q<HTMLSelectElement>('#approval-mode');
    approvalMode.addEventListener('change', () => {
      const selected = approvalMode.value;
      // Restore the actual selection before showing the dialog. Closing it is always a cancellation.
      this.updateComposer();
      if (!this.operator || !this.project || this.readingSharedChat || approvalMode.disabled) return;
      if (selected === 'automatic' && this.canChooseAutomatic) this.confirmAutomaticApproval();
      else if (selected === 'full') this.confirmFullAccess();
      else if (selected === 'manual') {
        if (this.fullAccessGrant) void this.changeFullAccess().catch(error=>this.showBanner(this.errorMessage(error),true));
        else this.setChatApproval(false);
      }
    });
    this.q('#revoke-full-access').onclick=()=>void this.changeFullAccess().catch(error=>this.showBanner(this.errorMessage(error),true));
    const review = this.button('', () => this.confirmFullAccess(true), {className:'button small subtle'});
    review.id='review-server-execution';
    review.hidden=true;
    this.q('#full-access-status').append(review);
    const approvalChanged = (event: StorageEvent) => {
      if (this.data && (!event.key || event.key === this.approvalStorageKey())) this.updateComposer();
    };
    this.win.addEventListener('storage', approvalChanged);
    this.disposers.push(() => this.win.removeEventListener('storage', approvalChanged));
    this.q('#composer-context').addEventListener('click', () => this.composerContextDialog());
    this.q('#guest-login-btn').addEventListener('click', () => this.showLogin());
    const closeNavigation = () => this.setPanelOpen('sidebar', false);
    this.q('#close-navigation').addEventListener('click',closeNavigation);
    this.q('#sidebar-backdrop').addEventListener('click',closeNavigation);
    const resize = () => this.syncNavigation(); this.win.addEventListener('resize', resize); this.disposers.push(() => this.win.removeEventListener('resize', resize));
    // A native link click briefly refocuses the webview on its way to the
    // editor. Don't enqueue a full refresh ahead of the scoped file request.
    let focusTimer: number | undefined;
    const cancelFocusRefresh = () => this.win.clearTimeout(focusTimer);
    const focused = () => {
      if (!this.data || this.disposed) return;
      if (!this.api.native) { void this.refresh(); return; }
      cancelFocusRefresh();
      focusTimer = this.win.setTimeout(() => {
        if (this.data && !this.disposed && !this.root.querySelector('.chat-file-link[aria-busy]')) void this.refresh();
      },200);
    };
    this.win.addEventListener('focus', focused);
    this.win.addEventListener('blur', cancelFocusRefresh);
    this.disposers.push(() => {
      cancelFocusRefresh();
      this.win.removeEventListener('focus', focused);
      this.win.removeEventListener('blur', cancelFocusRefresh);
    });
    const drawerKey = (event: KeyboardEvent) => {
      if (this.root.querySelector('dialog[open]')) return;
      const open = this.root.querySelector<HTMLElement>('.sidebar[aria-modal="true"], .team-panel[aria-modal="true"]');
      if (!open) return;
      if (event.key === 'Escape') {
        if (this.document.defaultView?.CSS?.supports('selector(select:open)') && open.querySelector('select:open')) return;
        event.preventDefault();
        if (open.matches('.sidebar')) closeNavigation(); else this.setTeamDrawer(false);
      } else if (event.key === 'Tab') {
        const controls = [...open.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')]
          .filter(node => node.getClientRects().length > 0 && !node.closest('[inert],[hidden]'));
        const first = controls[0], last = controls.at(-1);
        if (first && last && (event.shiftKey ? this.document.activeElement === first : this.document.activeElement === last)) {
          event.preventDefault(); (event.shiftKey ? last : first).focus();
        }
      }
    };
    this.document.addEventListener('keydown', drawerKey); this.disposers.push(() => this.document.removeEventListener('keydown', drawerKey));
    this.q('#close-team').addEventListener('click', () => this.setTeamDrawer(false));
    this.q('#team-backdrop').addEventListener('click', () => this.setTeamDrawer(false));
    this.q('#close-banner').addEventListener('click', () => { this.clearBanner(false); });
  }

  private syncNavigation(): void {
    const shell = this.q('#shell'), sidebar = this.q('.sidebar'), team = this.q('.team-panel');
    const showTeam = this.view === 'control' && !this.q('#control-view').hidden && !!this.drawerMission;
    if (!showTeam) shell.classList.remove('team-open');
    const teamOpen = shell.classList.contains('team-open');
    if (teamOpen && this.win.innerWidth <= 720) shell.classList.remove('sidebar-open');
    const navOpen = shell.classList.contains('sidebar-open');
    const teamModal = teamOpen && this.win.innerWidth <= 1020;
    const navModal = navOpen && this.win.innerWidth <= 720 && !teamModal;
    if (navModal || teamModal) this.q<HTMLDetailsElement>('#folder-options').open = false;
    this.q('.workspace').inert = navModal;
    this.q('.skip-link').inert = navModal || teamModal;
    for (const background of this.root.querySelectorAll<HTMLElement>('.topbar, #preview-location, #banner, .conversation')) background.inert = teamModal;
    for (const chrome of this.root.querySelectorAll<HTMLElement>('#wb-menubar, #wb-activitybar, #wb-statusbar')) chrome.inert = navModal || teamModal;
    const navHidden = !navOpen || teamModal;
    sidebar.inert = navHidden;
    sidebar.setAttribute('aria-hidden', String(navHidden));
    team.inert = !teamOpen;
    team.setAttribute('aria-hidden', String(!teamOpen));
    for (const [panel, open] of [[sidebar, navModal], [team, teamModal]] as const) {
      if (open) { panel.setAttribute('role','dialog'); panel.setAttribute('aria-modal','true'); }
      else { panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); }
    }
    this.workbench.syncSidebarToggle(navOpen);
    for (const toggle of this.root.querySelectorAll<HTMLButtonElement>('#wb-toggle-team')) {
      toggle.setAttribute('aria-expanded', String(teamOpen));
      toggle.hidden = !showTeam;
      toggle.disabled = this.choosingHome;
    }
  }

  private setTeamDrawer(open: boolean): void {
    this.setPanelOpen('team', open);
  }

  private setPanelOpen(panel: 'sidebar' | 'team', open: boolean, trigger?: HTMLElement): void {
    if (panel === 'team' && open) {
      if (this.choosingHome || !this.drawerMission) return;
      if (this.view !== 'control') this.setView('control');
      if (this.q('#control-view').hidden) return;
    }
    const shell = this.q('#shell'), state = `${panel}-open`;
    if (open === shell.classList.contains(state)) return;
    if (panel === 'sidebar' && !open) this.closeWorkingFolderPicker();
    if (open) {
      const active = this.document.activeElement;
      this.panelTriggers[panel] = trigger ?? (this.root.contains(active) ? active as HTMLElement : undefined);
      if (this.win.innerWidth <= 720) shell.classList.remove(panel === 'team' ? 'sidebar-open' : 'team-open');
    }
    shell.classList.toggle(state, open);
    this.syncNavigation();
    if (open) {
      const current = panel === 'sidebar' ? this.root.querySelector<HTMLElement>('.sidebar [aria-current="page"]') : undefined;
      const close = this.q(panel === 'sidebar' ? '#close-navigation' : '#close-team');
      (current && !current.closest('[hidden]') ? current : close).focus();
    } else {
      const source = this.panelTriggers[panel];
      const fallback = () => this.root.querySelector<HTMLElement>(panel === 'sidebar' ? '#wb-toggle-sidebar' : '#wb-toggle-team');
      if (source?.isConnected && !source.closest('[hidden],[inert]')) source.focus();
      if (this.document.activeElement !== source) fallback()?.focus();
      delete this.panelTriggers[panel];
    }
  }

  get ready(): Promise<void> { return this.loading ?? Promise.resolve(); }
  private get project(): Project | undefined { return this.data?.projects.find(item => item.id === this.projectId); }
  private get editorWorkspaceEnabled(): boolean { return this.api.native && this.data?.workbenchFeatures?.editorWorkspace === true; }
  private get usesEditorWorkspace(): boolean {
    if (this.serverConversationMode()) return this.editorWorkspaceEnabled && !this.archiveServer(this.project) && this.serverIdForProject(this.project) === 'desktop';
    return this.editorWorkspaceEnabled && !this.project?.serverId && !this.conversation?.serverScope &&
      !this.linkedServer(this.project)?.canBind && !this.savedWorkspaceSelections.has(this.projectId);
  }

  private linkedServer(project?: Project) {
    if (!project) return;
    const servers=this.data?.registeredServers;
    if (project.serverId) return servers?.find(server=>server.id===project.serverId);
    if (!project.targetId) return;
    return servers?.find(server=>server.id==='configured:'+project.targetId)
      ?? servers?.find(server=>server.targetId===project.targetId);
  }
  private get choosingHome(): boolean { return !!this.data && this.data.user.id !== 'guest' && this.homePhase !== 'done'; }
  private get editorProjectMatch(): boolean { return !!this.projectId && this.editorLookup?.projectId === this.projectId; }
  private get conversation(): Conversation | undefined { return this.data?.conversations.find(item => item.id === this.conversationId); }
  private runConversationTitle(run: Run): string {
    return shortConversationTitle(this.data?.conversations.find(chat => chat.id === run.conversationId && chat.projectId === run.projectId)?.title ?? '') ||
      run.goal || (run.mode === 'mission' ? this.t('Missione') : this.t('Conversazione'));
  }
  private get readingSharedChat(): boolean {
    const chat = this.conversation;
    return !!chat && chat.ownerId !== this.data?.user.id;
  }
  private get conversationRuns(): Run[] { return this.data?.runs.filter(item => item.conversationId === this.conversationId).sort((a,b) => b.createdAt.localeCompare(a.createdAt)) ?? []; }
  // Composer validation and incoming deltas only need one run. Avoid copying
  // and sorting the conversation's entire history on each input event.
  private latestRun(openMode?: Run['mode']): Run | undefined {
    let result: Run | undefined;
    for (const run of this.data?.runs ?? []) {
      if (run.conversationId !== this.conversationId || (openMode && (run.mode !== openMode || closedRunStatuses.has(run.status)))) continue;
      if (!result || run.createdAt.localeCompare(result.createdAt) > 0) result = run;
    }
    return result;
  }
  private get activeMission(): Run | undefined { return this.latestRun('mission'); }
  private get openChat(): Run | undefined { return this.latestRun('chat'); }
  // Only a live turn can drain a queue. An unresolved effect belongs to its
  // original turn even after the owner closes it or sends another request.
  private get stoppedChat(): Run | undefined {
    const run = this.openChat;
    return run && !activeRunStatuses.has(run.status) ? run : undefined;
  }
  private get stopTarget(): Run | undefined {
    const accepted=this.currentOutgoing()?.run;
    const run = this.openChat ?? this.activeMission ?? (accepted && activeRunStatuses.has(accepted.status) &&
      !this.data?.runs.some(item=>item.id===accepted.id) ? accepted : undefined);
    return run?.mode === 'chat' && !activeRunStatuses.has(run.status) ? undefined : run;
  }
  private get currentRun(): Run | undefined { return this.data?.runs.find(item => item.id === this.runId && item.projectId === this.projectId) ?? this.activeMission ?? this.latestRun(); }
  private get drawerMission(): Run | undefined {
    const run = this.currentRun;
    return this.conversationId && run?.conversationId === this.conversationId && run.mode === 'mission'
      ? run : this.conversationRuns.find(item => item.mode === 'mission');
  }
  private canControlRun(run: Run | undefined, capability: RunCapability = 'steer'): boolean {
    if (!run || !this.canWrite) return false;
    if ((capability === 'approve' || capability === 'release' || capability === 'steer' && run.mode === 'mission') && !this.operator) return false;
    return run.ownerId === this.data?.user.id || this.runAccess.get(run.id)?.capabilities.includes(capability) === true;
  }
  private controlRevision(run?: Run): { expectedUpdatedAt?: string } {
    return run && this.data?.workbenchFeatures?.runGrants ? {expectedUpdatedAt: run.updatedAt} : {};
  }
  private get canWrite(): boolean { return !!this.data && this.data.user.role !== 'viewer'; }
  private get operator(): boolean { return !!this.data && ['admin', 'operator'].includes(this.data.user.role); }
  private get approvalDestination(): string {
    if (!this.project) return '';
    const workspace = conversationDestination(this.project, this.conversation);
    return this.usesEditorWorkspace ? JSON.stringify([workspace, this.host?.localDevice, this.host?.editorMachineIdentity,
      this.host?.remoteName, this.host?.trusted, this.project.editorFolder ? undefined : this.editorHostFolder()?.path]) : workspace;
  }
  // Persist the UI choice only. The extension still issues a new, scoped proof for every turn.
  private approvalStorageKey(project = this.projectId, chat = this.conversationId): string {
    return 'yed1z.approval.' + JSON.stringify([this.host?.endpoint, this.data?.user.id, project, chat]);
  }
  private saveChatApproval(key: string, destination?: string): void {
    try {
      if (destination) this.win.localStorage.setItem(key, destination);
      else this.win.localStorage.removeItem(key);
      this.temporaryApprovals.delete(key);
    } catch {
      this.temporaryApprovals.set(key, destination ?? '');
      this.toast(this.english ? 'Storage unavailable. This change only applies in this window.'
        : 'Salvataggio non disponibile. La modifica vale solo in questa finestra.', true);
    }
  }
  private get chatAutomatic(): boolean {
    if (!this.conversation || !this.canChooseAutomatic) return false;
    const key = this.approvalStorageKey();
    try {
      const saved = this.temporaryApprovals.get(key) ?? this.win.localStorage.getItem(key);
      return !!saved && saved === this.approvalDestination;
    } catch { return false; }
  }
  private setChatApproval(automatic: boolean): void {
    this.nextApproval = undefined;
    if (this.conversationId) this.saveChatApproval(this.approvalStorageKey(), automatic ? this.approvalDestination : undefined);
    else if (automatic) {
      // A blank composer has no durable ID. Never reuse its choice for another new chat.
      this.nextApproval = { key:this.routingKey, destination:this.approvalDestination, automatic, permissions:{write:true,commands:true,deploy:false} };
    }
    this.updateComposer();
  }
  private approvalDetails(dialog: HTMLDialogElement, body: HTMLElement, warning: string): void {
    const identity = this.el('div', 'conversation-identity');
    const title = this.el('p', '', shortConversationTitle(this.conversation?.title ?? '') || this.t('Nuova conversazione'));
    title.prepend(this.icon('conversations'));
    identity.append(title);
    const location = this.chatWorkspace() ?? this.workspaceDestination(this.project!, this.usesEditorWorkspace);
    const path = this.conversation?.serverScope?.path ?? this.conversation?.editorChatFolder?.path ?? this.project?.serverDirectory?.path ?? location.path;
    if (path && location.kind !== 'missing') identity.append(this.conversationLocation(location, path));
    const detail = this.el('p', '', warning);
    const description = dialog.getAttribute('aria-describedby')!;
    identity.id = description + '-chat';
    detail.id = description + '-warning';
    dialog.setAttribute('aria-describedby', [description, identity.id, detail.id].join(' '));
    body.append(identity, detail);
  }
  private confirmAutomaticApproval(): void {
    const epoch = this.identityEpoch, key = this.approvalStorageKey(), destination = this.approvalDestination;
    const grantId = this.fullAccessGrant?.id;
    const { dialog, body } = this.modal(this.english ? 'Enable automatic approvals?' : 'Attivare le approvazioni automatiche?',
      this.english ? 'Only for this chat and folder on this device.'
        : 'Solo per questa chat e cartella su questo dispositivo.',
      'automatic-approval-dialog');
    const warning = this.usesEditorWorkspace
      ? this.english ? 'Local commands run without further confirmation. They can use the network and access files outside the folder with your permissions. Recognized system installers still require approval.'
        : 'I comandi locali partono senza altre conferme. Possono usare la rete e accedere ai file fuori dalla cartella con i tuoi permessi. I comandi riconosciuti come installazioni di sistema richiedono conferma.'
      : this.english ? 'File changes and approved command recipes run without further confirmation. Releases require separate approval.'
        : 'Le modifiche ai file e le ricette di comando autorizzate partono senza altre conferme. I rilasci richiedono un’approvazione separata.';
    this.approvalDetails(dialog,body,warning);
    if (grantId) body.append(this.el('p','fine-print',this.english
      ? 'This revokes Full Access for the chat.' : 'La scelta revoca Full Access per questa chat.'));
    const actions = this.el('div', 'dialog-actions');
    actions.append(this.button(this.t('Annulla'), () => dialog.close(), {className:'button subtle'}),
      this.button(this.english ? 'Enable' : 'Attiva', () => {
        if (!dialog.open) return;
        dialog.close();
        if (this.disposed || epoch !== this.identityEpoch || !this.canChooseAutomatic ||
            key !== this.approvalStorageKey() || destination !== this.approvalDestination || this.sending ||
            this.changingTurns.has(this.conversationId) || this.changingAccess.has(this.conversationId)) return;
        if (grantId !== this.fullAccessGrant?.id) {
          this.toast(this.english ? 'Approvals changed. Review the current level.' : 'Permessi cambiati. Verifica il livello attuale.',true);
          return;
        }
        if (grantId) return this.changeFullAccess(undefined,true);
        this.setChatApproval(true);
      }, {className:'button primary'}));
    body.append(actions);
  }
  // Keep the grant revocable even when the editor can no longer prove the
  // folder. Eligibility to use it is stricter than eligibility to revoke it.
  private get fullAccessScope(): string | undefined {
    const project = this.project, chat = this.conversation;
    if (!project || !chat || chat.projectId !== project.id || this.readingSharedChat || this.choosingHome ||
        this.data?.user.role !== 'admin' || !this.data.workbenchFeatures?.fullAccess) return;
    return conversationDestination(project,chat);
  }
  private get fullAccessWorkspace(): string | undefined {
    const project = this.project, scope = this.fullAccessScope;
    if (!project || !scope || (this.usesEditorWorkspace ? !this.editorApprovalFolder : !project.targetId)) return;
    const location = this.chatWorkspace() ?? this.workspaceDestination(project,this.usesEditorWorkspace);
    if (location.kind === 'missing' || !location.path || !location.machine) return;
    return scope;
  }
  private get fullAccessGrant() {
    const workspace = this.fullAccessScope;
    return workspace ? this.data?.fullAccessGrants?.find(grant => !!grant.id && grant.conversationId === this.conversationId &&
      grant.expectedWorkspace === workspace && fullAccessCurrent(grant.expiresAt)) : undefined;
  }
  private get privateAccessWorkspace(): boolean {
    const chat=this.conversation;
    return !!this.fullAccessWorkspace && !!chat && chat.ownerId===this.data?.user.id && (chat.visibility ?? 'private')==='private';
  }
  private get canChooseServerExecution(): boolean {
    const project=this.project;
    return this.data?.workbenchFeatures?.adminServerExecution===true && this.privateAccessWorkspace &&
      !!project?.serverId && !project.editorFolder && !this.usesEditorWorkspace && !this.conversation?.editorChatFolder;
  }
  private get unattendedCommands(): boolean {
    return this.data?.workbenchFeatures?.unattendedCommands===true && this.privateAccessWorkspace;
  }
  private canReviewAccess(grant?: FullAccessGrant): boolean {
    if (!grant || grant.commandPolicy!==undefined) return false;
    // Reviewing a grant must never silently discard the selected execution mode.
    if (grant.serverExecution!==undefined) return this.canChooseServerExecution && this.unattendedCommands;
    return this.canChooseServerExecution || this.unattendedCommands;
  }
  private confirmFullAccess(review = false): void {
    const workspace = this.fullAccessWorkspace, previous = this.fullAccessGrant;
    const server = this.canChooseServerExecution, unattended = this.unattendedCommands;
    if (!workspace || review && !this.canReviewAccess(previous)) return;
    if (previous && !review) {
      // Selecting the existing grant cancels a custom override without extending its lifetime.
      this.nextApproval=undefined;
      this.updateComposer();
      return;
    }
    const key = this.approvalStorageKey(), destination = this.approvalDestination, epoch = this.identityEpoch;
    const {dialog,body} = this.modal(review ? this.english ? 'Update Full Access?' : 'Aggiornare Full Access?'
      : this.english ? 'Enable Full Access?' : 'Attivare Full Access?',
      review ? this.english ? 'This replaces the current permission for new turns. Existing turns keep their original limits.'
        : 'La nuova autorizzazione vale per i prossimi turni. Quelli già avviati mantengono i limiti iniziali.'
      : server ? this.english ? 'Maximum permissions for this private chat. You can revoke access at any time.'
        : 'Permessi massimi per questa chat privata. Puoi revocarli in qualsiasi momento.'
      : this.english ? 'Maximum permissions for this chat and folder. You can revoke access at any time.'
        : 'Permessi massimi per questa chat e cartella. Puoi revocarli in qualsiasi momento.',
      'automatic-approval-dialog full-access-dialog');
    this.approvalDetails(dialog,body,unattended
      ? this.english
        ? 'In this private chat, the main agent can edit files and download assets. YED1Z runs any command or script it requests without asking again. Commands can permanently delete data, install software or publish changes with git push.'
        : 'In questa chat privata l’agente principale può modificare file e scaricare contenuti. YED1Z esegue qualsiasi comando o script richiesto dall’agente senza altre conferme. I comandi possono eliminare dati in modo irreversibile, installare software o pubblicare modifiche con git push.'
      : this.english
        ? 'YED1Z can edit files, download assets and run supported project commands and scripts, including PowerShell. Some commands still require approval.'
        : 'YED1Z può modificare file, scaricare contenuti ed eseguire comandi e script di progetto supportati, incluso PowerShell. Alcuni comandi richiedono ancora conferma.');
    const direct = server ? this.input('checkbox') : undefined;
    if (direct) {
      direct.name='serverExecution';
      direct.checked=previous?.serverExecution!=='isolated-v1';
      const field=this.field(this.english ? 'Run commands directly on the server' : 'Esegui i comandi direttamente sul server',direct,
        this.english ? 'With this option, commands run with the server user’s permissions. They can access the network, services and sensitive files, even outside the folder. Output may be shared with the selected model.'
          : 'Con questa opzione i comandi usano i permessi dell’utente del server. Possono accedere alla rete, ai servizi e a file riservati, anche fuori dalla cartella. L’output può essere condiviso con il modello selezionato.');
      field.classList.add('server-execution-choice');
      body.append(field,this.el('p','fine-print',this.english
        ? 'Uncheck to keep commands isolated, without network access or host credentials.'
        : 'Deseleziona per mantenere i comandi isolati, senza accesso alla rete o alle credenziali del server.'));
    } else if (this.usesEditorWorkspace) body.append(this.el('p','fine-print',this.english
      ? 'VS Code verifies the trusted folder on each turn. Native commands run with the editor user’s permissions and can access the network and files outside the folder. Existing isolation stays in effect.'
      : 'VS Code verifica la cartella attendibile a ogni turno. I comandi nativi usano i permessi dell’utente dell’editor e possono accedere alla rete e ai file fuori dalla cartella. L’eventuale isolamento resta attivo.'));
    else if (unattended) body.append(this.el('p','fine-print',this.english
      ? 'Commands stay isolated, without network access or host credentials.'
      : 'I comandi restano isolati, senza accesso alla rete o alle credenziali del server.'));
    body.append(this.el('p','fine-print',unattended
      ? this.english ? 'Operating system limits still apply. Managed releases in YED1Z require separate approval.'
        : 'Restano validi i limiti del sistema operativo. I rilasci gestiti da YED1Z richiedono un’approvazione separata.'
      : this.english ? 'System installations, elevated privileges and releases still require separate approval.'
        : 'Installazioni di sistema, privilegi elevati e rilasci richiedono ancora una conferma separata.'));
    const durations=fullAccessMinutes.map(minutes=>({
      value:String(minutes),
      label:minutes===15 ? this.english ? '15 minutes' : '15 minuti'
        : minutes===60 ? this.english ? '1 hour' : '1 ora'
        : String(minutes/60)+(this.english ? ' hours' : ' ore'),
    }));
    if (this.data?.workbenchFeatures?.fullAccessAlways)
      durations.push({value:'always',label:this.english ? 'Always' : 'Sempre'});
    const duration=this.select(durations,previous?.expiresAt===null && this.data?.workbenchFeatures?.fullAccessAlways ? 'always' : '60');
    duration.name='durationMinutes';
    const note=this.el('p','fine-print',this.english
      ? 'No expiry. Access stays active after you restart. Choose Manual or Automatic to turn it off.'
      : 'Senza scadenza, anche dopo un riavvio. Per disattivare Full Access scegli Manuale o Automatica.');
    note.id='full-access-duration-note';
    note.hidden=duration.value!=='always';
    duration.setAttribute('aria-describedby',note.id);
    duration.addEventListener('change',()=>{note.hidden=duration.value!=='always';});
    const actions = this.el('div','dialog-actions');
    actions.append(this.button(this.t('Annulla'),()=>dialog.close(),{className:'button subtle'}),
      this.button(review ? this.english ? 'Update Full Access' : 'Aggiorna Full Access'
        : this.english ? 'Enable Full Access' : 'Attiva Full Access',async()=>{
        if (!dialog.open || this.disposed || epoch !== this.identityEpoch) return;
        const current=this.fullAccessGrant;
        if (key !== this.approvalStorageKey() || workspace !== this.fullAccessWorkspace || destination !== this.approvalDestination ||
            server !== this.canChooseServerExecution || unattended !== this.unattendedCommands ||
            previous?.id !== current?.id || previous?.expiresAt !== current?.expiresAt ||
            previous?.serverExecution !== current?.serverExecution || review && !this.canReviewAccess(current) ||
            duration.value==='always' && !this.data?.workbenchFeatures?.fullAccessAlways ||
            this.sending || this.changingAccess.has(this.conversationId) || this.changingTurns.has(this.conversationId)) throw new Error(this.english
          ? 'The chat or its permissions changed. Review the current workspace.'
          : 'La chat o i permessi sono cambiati. Verifica la cartella attuale.');
        const selected=duration.value==='always' ? 'always' : Number(duration.value);
        if (!isFullAccessDuration(selected)) return;
        duration.disabled=true;
        if (direct) direct.disabled=true;
        try {
          await this.changeFullAccess(selected,false,direct ? direct.checked ? 'native-v1' : 'isolated-v1' : undefined,previous?.id);
          dialog.close();
        } finally { duration.disabled=false; if (direct) direct.disabled=false; }
      },{className:'button primary'}));
    body.append(this.field(this.english ? 'Duration' : 'Durata',duration),note,actions);
  }
  private async changeFullAccess(durationMinutes?: FullAccessDuration, automatic = false,
    serverExecution?: FullAccessGrant['serverExecution'], previousGrantId?: string): Promise<void> {
    const id = this.conversationId, grant = this.fullAccessGrant;
    const scope = grant ? this.fullAccessScope : this.fullAccessWorkspace;
    const key = this.approvalStorageKey(), epoch = this.identityEpoch, destination = this.approvalDestination;
    if (!scope || this.changingAccess.has(id) || (durationMinutes===undefined ? !grant : grant?.id!==previousGrantId)) return;
    const url = '/api/conversations/' + encodeURIComponent(id) + '/full-access';
    const valid = () => !this.disposed && epoch === this.identityEpoch;
    this.changingAccess.add(id);
    this.updateComposer();
    try {
      let confirmed:FullAccessGrant | undefined;
      if (durationMinutes===undefined && grant) {
        const result=await this.api.request<{ok:boolean}>('DELETE',url,{grantId:grant.id});
        if (!result.ok) throw new Error(this.english ? 'Revocation was not confirmed.' : 'Revoca non confermata.');
      } else {
        const commandPolicy=this.unattendedCommands ? 'unattended-v1' : undefined;
        const {grant:issued}=await this.api.request<{grant:FullAccessGrant & {createdAt?:string}}>('POST',url,
          {expectedWorkspace:scope,durationMinutes,confirm:true,...(serverExecution && {serverExecution}),
            ...(commandPolicy && {commandPolicy}),...(previousGrantId && {previousGrantId})});
        // Compare coordinator timestamps, independent of the client clock.
        const durationMatches=durationMinutes==='always' ? issued?.expiresAt===null :
          typeof issued?.expiresAt==='string' && (issued.createdAt===undefined ||
            Math.round((Date.parse(issued.expiresAt)-Date.parse(issued.createdAt))/60_000)===durationMinutes);
        if (!issued?.id || issued.conversationId!==id || issued.expectedWorkspace!==scope ||
            issued.id===previousGrantId || issued.serverExecution!==serverExecution || issued.commandPolicy!==commandPolicy ||
            !durationMatches || !fullAccessCurrent(issued.expiresAt))
          throw new Error(this.english ? 'Activation was not confirmed.' : 'Attivazione non confermata.');
        confirmed=issued;
      }
      if (!valid() || !this.data) return;
      // The coordinator owns grants. Never store their IDs or restore Full Access from browser storage.
      this.saveChatApproval(key,automatic ? destination : undefined);
      this.data.fullAccessGrants=(this.data.fullAccessGrants ?? []).filter(item=>item.conversationId!==id);
      if (confirmed) this.data.fullAccessGrants.push(confirmed);
      if (key === this.approvalStorageKey()) this.nextApproval=undefined;
      this.updateComposer();
    } finally {
      if (valid()) {
        // A dropped reply does not rule out a successful activation or revocation.
        try { await this.refreshThreads(); }
        finally { if (valid()) { this.changingAccess.delete(id); this.updateComposer(); } }
      }
    }
  }
  private renderFullAccess(paused: boolean): string {
    const previous=this.accessWatch, grant=this.fullAccessGrant, key=this.approvalStorageKey();
    const status=this.q('#full-access-status');
    const review=this.q<HTMLButtonElement>('#review-server-execution');
    const offerReview=!paused && this.canReviewAccess(grant);
    review.hidden=!offerReview;
    review.disabled=this.sending || this.changingAccess.has(this.conversationId) || this.changingTurns.has(this.conversationId);
    review.textContent=offerReview ? this.english ? 'Review access' : 'Rivedi accesso' : '';
    status.hidden=!grant || !paused && !offerReview;
    if (previous && (previous.key!==key || previous.id!==grant?.id || previous.expiresAt!==grant?.expiresAt)) {
      clearTimeout(previous.timer);
      this.accessWatch=undefined;
      if (previous.key===key && !grant) this.toast(previous.expiresAt!==null && Date.parse(previous.expiresAt)<=Date.now()
        ? this.english ? 'Full Access expired.' : 'Full Access scaduto.'
        : this.english ? 'Full Access is no longer active.' : 'Full Access non è più attivo.',false,'access-notice');
    }
    if (!grant) { status.querySelector('span')!.textContent=''; return ''; }
    // A replacement may arrive before the previous revocation notice expires.
    this.q('#toasts').querySelector('.access-notice')?.remove();
    if (!this.accessWatch) {
      if (this.chatAutomatic) this.saveChatApproval(key);
      const timer=grant.expiresAt===null ? undefined
        : setTimeout(()=>this.updateComposer(),Math.max(1,Date.parse(grant.expiresAt)-Date.now()+1));
      this.accessWatch={key,id:grant.id,expiresAt:grant.expiresAt,timer};
    }
    const duration=grant.expiresAt===null
      ? this.english ? 'Full Access until revoked' : 'Full Access fino a revoca'
      : (this.english ? 'Full Access until ' : 'Full Access fino al ') + this.dateTime(grant.expiresAt);
    const text=offerReview && this.unattendedCommands
      ? this.english ? 'Earlier Full Access limits still apply. Some commands require approval.'
        : 'Restano i limiti del precedente Full Access. Alcuni comandi richiedono conferma.'
      : offerReview ? this.english ? 'Server commands are isolated.' : 'I comandi sul server sono isolati.'
      : !paused ? '' : !this.fullAccessWorkspace
      ? this.english ? 'Full Access paused. Reconnect the original folder.' : 'Full Access sospeso. Ricollega la cartella originale.'
      : this.english ? 'Full Access · Paused for the next turn' : 'Full Access · Sospeso per il prossimo turno';
    const label=status.querySelector('span')!;
    if (label.textContent!==text) label.textContent=text;
    const revoke=this.q<HTMLButtonElement>('#revoke-full-access');
    revoke.hidden=!paused;
    revoke.disabled=this.changingAccess.has(this.conversationId);
    revoke.textContent=paused ? (this.english ? 'Revoke' : 'Revoca') : '';
    const execution=grant.serverExecution==='native-v1'
      ? this.english ? 'Commands run directly on the server. ' : 'I comandi vengono eseguiti direttamente sul server. '
      : grant.serverExecution==='isolated-v1' || offerReview && this.canChooseServerExecution
        ? this.english ? 'Server commands are isolated. ' : 'I comandi sul server sono isolati. ' : '';
    const commands=grant.commandPolicy==='unattended-v1' && !paused
      ? this.english ? 'YED1Z runs commands without further prompts. ' : 'YED1Z esegue i comandi senza altre conferme. ' : '';
    return execution + commands + duration + (this.english ? '. Choose Manual or Automatic to revoke.' : '. Scegli Manuale o Automatica per revocare.');
  }
  private get currentApproval(): {key:string; destination:string; automatic:boolean; permissions:Run['permissions']; fullAccessGrantId?:string} | undefined {
    if (!this.canChooseAutomatic) return;
    const choice = this.nextApproval;
    if (choice?.key === this.routingKey && choice.destination === this.approvalDestination) return choice;
    const full=this.fullAccessGrant;
    if (full && (!this.fullAccessWorkspace || full.commandPolicy!==undefined &&
        (full.commandPolicy!=='unattended-v1' || !this.unattendedCommands))) return;
    if (full || this.chatAutomatic) return { key:this.routingKey, destination:this.approvalDestination, automatic:true,
      fullAccessGrantId:full?.id,permissions:{write:true,commands:true,deploy:false} };
  }
  private get approvalPermissions(): Run['permissions'] {
    return this.currentApproval?.permissions ?? { write:false, commands:false, deploy:false };
  }
  private renderApprovalMode(terminal:RequestIntent['terminal'], guide:boolean) {
    if (this.nextApproval?.key === this.routingKey && (!this.operator || this.nextApproval.destination !== this.approvalDestination)) this.nextApproval = undefined;
    const select=this.q<HTMLSelectElement>('#approval-mode'), approval=this.currentApproval;
    const trash=terminal?.kind === 'trash', en=this.english;
    this.q('#approval-control').hidden = !this.operator || !this.project || this.readingSharedChat || guide;
    this.q('#approval-label').textContent = this.t('Approvazioni');
    select.disabled = this.sending || trash || this.changingAccess.has(this.conversationId) || this.changingTurns.has(this.conversationId);
    const modeOption = (value:keyof typeof approvalLevel, label:string) => {
      const option=select.querySelector<HTMLOptionElement>('option[value='+value+']')!;
      if (option.textContent !== label) option.textContent=label;
      return option;
    };
    modeOption('manual',this.t('Manuale'));
    modeOption('automatic',this.t('Automatica')).disabled = !this.canChooseAutomatic;
    const full = modeOption('full','Full Access');
    full.hidden = full.disabled = !this.fullAccessWorkspace;
    const custom = select.querySelector<HTMLOptionElement>('option[value=custom]')!;
    custom.textContent = this.t('Personalizzata');
    const mode = trash || !approval ? 'manual' : approval.fullAccessGrantId ? 'full' : approval.automatic ? 'automatic' : 'custom';
    // A one-turn exception is not a fourth permission level.
    custom.hidden = mode !== 'custom';
    select.value = mode;
    const accessHint = this.renderFullAccess(mode !== 'full');
    const hint = mode === 'full' ? (en ? 'Maximum permissions. ' : 'Permessi massimi. ') + accessHint
      : trash ? (en ? 'Confirm the exact path before moving it to trash.' : 'Conferma il percorso prima di spostarlo nel cestino.')
      : mode === 'custom' ? (en ? 'Custom permissions for this request only.' : 'Permessi personalizzati solo per questo invio.')
      : terminal?.kind === 'recipe' ? (approval?.permissions.commands
        ? en ? 'The authorized command runs automatically.' : 'Il comando autorizzato parte automaticamente.'
        : en ? 'You can approve the exact command before it runs.' : 'Puoi approvare il comando prima che parta.')
      : mode === 'manual' ? this.t('Ti chiede conferma per modifiche, comandi e rilasci.')
      : this.usesEditorWorkspace
        ? en ? 'File edits and ordinary local commands run automatically.' : 'Modifiche ai file e comandi locali ordinari partono automaticamente.'
        : en ? 'File edits and authorized recipes run automatically.' : 'Modifiche ai file e ricette autorizzate partono automaticamente.';
    const name = select.selectedOptions[0]?.label;
    select.title = name && mode !== 'custom' ? name + '. ' + hint : hint;
    this.q('#approval-mode-hint').textContent = select.title;
  }
  private get canChooseAutomatic(): boolean {
    if (!this.operator || !this.project || this.readingSharedChat) return false;
    if (this.usesEditorWorkspace) return !!this.editorApprovalFolder;
    return !this.project.editorFolder || !!this.project.targetId;
  }
  // Use one eligibility check in the selector, on submit and on resume.
  // The host still verifies the actual mount and issues a fresh turn proof.
  private get editorApprovalFolder() {
    const project = this.project, editor = project?.editorFolder;
    if (!this.usesEditorWorkspace || !editor || project.targetId || project.ownerId !== this.data?.user.id ||
        !this.host?.trusted || this.host.workspaceHost === false || !this.data?.workbenchFeatures?.editorSessions) return;
    const folder = this.conversation?.editorChatFolder;
    if (editor.deviceRoot) {
      if (!editor.device || editor.device !== this.host.localDevice || editor.path !== this.host.localServerRoot ||
          !folder?.path || folder.path === editor.path ||
          !folder.directoryIdentity || !folder.rootIdentity) return;
      return {path:folder.path,directoryIdentity:folder.directoryIdentity};
    }
    if (!folder && editor.path) return {path:editor.path};
  }
  private route(id?: string): ModelRoute | undefined { return this.data?.models.find(item => item.id === id); }
  private account(id?: string): Account | undefined { return this.data?.accounts.find(item => item.id === id); }
  private provider(id?: string): Provider | undefined { return this.data?.providers.find(item => item.id === id); }
  private includedCodex(provider?: Pick<Provider, 'kind'>): boolean {
    return this.data?.includedUsageOnly === true && provider?.kind === 'codex';
  }
  private fixedPersonalChat(route?: ModelRoute): boolean {
    if (!route) return false;
    const provider = this.provider(route.providerId), account = this.account(route.accountId);
    return this.includedCodex(provider) || provider?.claudeSubscription === true ||
      provider?.kind === 'antigravity' && account?.nativeProfile === 'isolated' && account.accessPolicy?.permissions.rotate === false;
  }
  private isolatedMission(route?: ModelRoute): boolean { return !!route && this.operator && this.account(route.accountId)?.isolatedMissionAllowed === true; }
  private workspaceTextTools(route: ModelRoute): boolean {
    const provider = this.provider(route.providerId), modes = route.effectiveCapabilities ?? route.capabilities;
    return this.q<HTMLSelectElement>('#mode-select').value !== 'mission' && (this.fixedPersonalChat(route) ||
      !!provider && localInferenceSource(provider) && modes.includes('chat') && !modes.includes('tools') &&
      this.account(route.accountId)?.accessPolicy?.permissions.orchestrate !== false);
  }
  private get connectedClaudeSubscription(): boolean {
    return !!this.data?.accounts.some(account => this.canUseSubscription(account) &&
      !account.removedAt && this.provider(account.providerId)?.claudeSubscription === true);
  }
  private canUseSubscription(account: Account | undefined): boolean {
    return this.operator && !!account && (account.ownerId === this.data?.user.id || account.teamSubscription === true);
  }
  private quotaLimitedChat(route: ModelRoute): boolean {
    const provider = this.provider(route.providerId), account = this.account(route.accountId);
    return !!provider?.enabled && ['codex', 'antigravity', 'claude-cli'].includes(provider.kind) &&
      route.enabled && !route.archived && route.discoveryStatus !== 'missing' &&
      this.canUseSubscription(account) && !account?.accessIssue && this.routeCompatible(route) &&
      this.availability(route.id, true)?.quotaLimited === true;
  }
  private quotaFallbackLabel(policy:RoutingDraft,model:ModelRoute,accountFixed=false): string {
    if (policy.waitOnly) return this.english ? 'Quota reached · waiting for this model' : 'Quota esaurita · attesa del modello selezionato';
    const fixed = accountFixed || this.fixedPersonalChat(model) || this.account(model.accountId)?.accessPolicy?.permissions.rotate===false;
    if (policy.fallbackRouteIds.length || !fixed && policy.intelligent?.switchModel)
      return this.english ? 'Quota reached · an authorized alternative may be used' : 'Quota esaurita · possibile alternativa autorizzata';
    const fallback = fixed && this.route(this.data?.conversationDefaults?.preferredRouteId);
    if (fallback && inferenceOrigin(this.provider(fallback.providerId))==='local') return this.english
      ? 'Quota reached · may continue on '+fallback.label : 'Quota esaurita · possibile passaggio a '+fallback.label;
    return this.english ? 'Quota limit reached' : 'Limite di quota raggiunto';
  }
  private personalSubscriptionReason(route: ModelRoute): string | undefined {
    const account = this.account(route.accountId);
    const claude = this.provider(route.providerId)?.claudeSubscription === true;
    if (claude && !this.canUseSubscription(account))
      return this.english ? 'Only the Claude account owner can use this model.' : 'Può usare questo modello soltanto il titolare dell’account Claude.';
    if (account?.accessIssue) return account.accessIssue.message;
    if (account?.accessPolicy?.permissions.interactive === false) return account.accessPolicy.reason;
    if (!claude && !account?.codexExtraCreditsEnabled && account?.codexIncludedUsage?.eligible === false &&
        !(account.codexIncludedUsage.quotaExhausted && this.data?.conversationDefaults?.preferredRouteId)) return account.codexIncludedUsage.reason || (this.english
      ? 'Included Codex usage is currently unavailable.' : 'L’uso incluso di Codex al momento non è disponibile.');
    if (account?.status === 'unknown' || claude && account?.status === 'error') {
      if (claude) return this.english ? 'Sign in with Claude Code on the server.' : 'Accedi con Claude Code sul server.';
      return this.english ? 'Sign in to this Codex account.' : 'Accedi a questo account Codex.';
    }
    const availability = this.availability(route.id, true);
    if (availability?.status === 'disabled' || availability?.status === 'unavailable') return availability.reason;
  }
  private usableRoute(route: ModelRoute, writeRole = false, textOnly = true): boolean {
    const provider = this.provider(route.providerId), kind = provider?.kind;
    const mission=this.isolatedMission(route);
    return (mission || !(this.includedCodex(provider) || provider?.claudeSubscription) ||
      textOnly && !writeRole && this.canUseSubscription(this.account(route.accountId))) &&
      !this.account(route.accountId)?.accessIssue && this.account(route.accountId)?.accessPolicy?.permissions.interactive !== false && route.enabled && !route.archived && route.discoveryStatus !== 'missing' &&
      !((route.effectiveCapabilities ?? route.capabilities).includes('embedding') && !(route.effectiveCapabilities ?? route.capabilities).includes('chat')) &&
      (this.operator || !['codex','antigravity'].includes(kind ?? '')) &&
      (!writeRole || mission || ['codex','antigravity'].includes(kind ?? '') || (route.effectiveCapabilities ?? route.capabilities).includes('tools')) &&
      (kind !== 'antigravity' || mission || writeRole || (textOnly && this.data?.workbenchFeatures?.isolatedAntigravityText === true));
  }
  private routeCompatible(route: ModelRoute, useEditor = this.usesEditorWorkspace): boolean {
    const provider = this.provider(route.providerId), kind = provider?.kind;
    if(this.isolatedMission(route)) return true;
    if (this.includedCodex(provider) || kind === 'antigravity' && this.data?.workbenchFeatures?.isolatedAntigravityText === true &&
        this.account(route.accountId)?.nativeProfile === 'isolated') return true;
    return !['codex','antigravity'].includes(kind ?? '') ||
      (!useEditor || this.editorProjectMatch) && this.data?.targets.some(target => target.id === this.project?.targetId && target.kind === 'local') === true;
  }
  private nativeWorkspaceReason(useEditor = this.usesEditorWorkspace): string {
    const target = this.data?.targets.find(item => item.id === this.project?.targetId);
    if (useEditor && !this.editorProjectMatch) return this.english
      ? 'For the open editor folder, select an authorized isolated CLI profile or an API model.'
      : 'Per la cartella aperta in VS Code scegli un profilo CLI isolato autorizzato o un modello via API.';
    if (target?.kind === 'ssh') return this.english
      ? 'For SSH, select an authorized isolated CLI profile or an API model. Workspace tools run on the selected server.'
      : 'Per SSH scegli un profilo CLI isolato autorizzato o un modello via API. Gli strumenti operano sul server selezionato.';
    return this.english ? 'Choose a project with an authorized local workspace to use the CLI.' : 'Per usare la CLI scegli un progetto con una cartella locale autorizzata.';
  }
  private get routingKey(): string { return this.projectId + '/' + (this.conversationId || 'new'); }
  private get routing(): RoutingDraft {
    return this.nextRouting.get(this.routingKey) ?? this.chatRouting();
  }
  private chatRouting(): RoutingDraft {
    const explicit = this.routingOverrides.get(this.routingKey);
    if (!this.automaticModel && this.fixedPersonalChat(this.route(this.routeId))) {
      const {accountSelection: _, intelligent: __, ...preferences} = explicit ?? this.projectModelRouting();
      return {...preferences,...(!explicit && this.conversation?.waitOnly && {waitOnly:true}),strategy:'pinned',intentRouting:false};
    }
    if (explicit) return explicit;
    const chat = this.conversation;
    if (chat?.intelligence) return {strategy:'auto', intelligent:chat.intelligence, fallbackRouteIds:[], intentRouting:this.automaticModel};
    if (chat?.accountSelection === 'pinned') return {strategy:'pinned',fallbackRouteIds:[],...(chat.waitOnly && {waitOnly:true})};
    if (chat?.accountSelection === 'same-model' && (!this.data?.conversationDefaults || chat.intentRouting !== true))
      return {strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[]};
    return this.projectModelRouting();
  }
  private projectModelRouting(): RoutingDraft {
    const configured = this.project?.routing;
    if (configured && (configured.intelligent || configured.strategy === 'pinned' || configured.fallbackRouteIds.length ||
        configured.accountSelection === 'same-model' && !configured.intentRouting)) return configured;
    const {accountSelection: _, ...limits} = configured ?? {};
    return {...limits,strategy:'auto',intelligent:this.data?.user.intelligence ?? defaultIntelligence(),fallbackRouteIds:[]};
  }
  private get automaticModel(): boolean {
    if (!this.data?.teamModels || this.shortcutProvider) return false;
    const explicit = this.routingOverrides.get(this.routingKey);
    if (explicit) return explicit.intentRouting === true;
    return conversationIntentRouting(this.conversation, projectConversationIntentRouting(
      this.project?.routing, Boolean(this.data.conversationDefaults))) ?? !this.project?.routes.primary;
  }
  private teamModelDetail(profile: TeamModelProfile): string {
    const tier = this.english ? {light:'Light',balanced:'Balanced',strong:'Strong'} : {light:'Leggero',balanced:'Bilanciato',strong:'Forte'};
    return tier[profile.tier];
  }
  private groupedOptions(routes: ModelRoute[], preferred?: string): Array<{value:string;label:string;section?:ModelSection}> {
    if (!this.data) return [];
    const directory = modelDirectory(this.data, this.english);
    const choices = modelChoices(this.data, routes, () => true, preferred);
    return directory.group(choices, choice => choice.model).flatMap(({section,items}) => items.map(choice => ({
      value: choice.model.id, section,
      label: [directory.modelLabel(choice.model, sectionModelLabel(choice.label, section)), directory.connectionDetail(choice.model)].filter(Boolean).join(' · ')
    })));
  }
  private availability(routeId: string, personalInteractive = false) {
    const route = this.route(routeId);
    const account = this.account(route?.accountId);
    if (personalInteractive && route && (account?.teamSubscription || account?.accessPolicy?.permissions.rotate === false) && this.routeCompatible(route)) {
      const report = this.data?.interactiveRouteAvailability?.find(item => item.routeId === routeId);
      if (report) return report;
    }
    return this.data?.routeAvailability?.find(item => item.routeId === routeId);
  }
  private applyMotion(enabled: boolean): void {
    this.motionEnabled = enabled;
    this.root.dataset.motion = enabled ? 'on' : 'off';
  }

  private toggleLanguage(): void {
    const next: Language = this.document.documentElement.lang === 'en' ? 'it' : 'en';
    try { this.win.localStorage.setItem(LANGUAGE_KEY, next); } catch { /* The current view still changes. */ }
    this.api.saveLanguage?.(next);
    this.setLanguage(next);
  }

  private setLanguage(language: Language): void {
    this.document.documentElement.lang = language;
    const translateLabels = (entries: Record<string, string>) => Object.fromEntries(Object.entries(entries).map(([key, label]) => [key, this.t(label)]));
    this.labels = translateLabels(labels);
    this.roleLabels = translateLabels(roleLabels);
    this.updateShellLanguage();
    this.render();
    if (this.loginDialog?.open) {
      const token = this.loginDialog.querySelector<HTMLInputElement>('input[type="password"]')?.value;
      this.loginDialog.close();
      this.loginDialog = undefined;
      this.showLogin();
      const field = this.root.querySelector<HTMLInputElement>('dialog[open] input[type="password"]');
      if (field && token) field.value = token;
      this.root.querySelector<HTMLButtonElement>('dialog[open] .login-language')?.focus();
    }
  }

  private async saveAppearance(change: Appearance): Promise<void> {
    if (!Object.keys(change).length) return;
    const revision = ++this.appearanceRevision;
    this.appearance.update(change);
    if (!this.data?.user.id || this.data.user.id === 'guest') return;
    const epoch = this.identityEpoch;
    this.appearanceWrites++;
    this.appearanceQueue = this.appearanceQueue.then(async () => {
      try {
        if (this.disposed || epoch !== this.identityEpoch) return;
        const saved = await this.api.request<Appearance>('PATCH', '/api/me/appearance', change);
        if (!this.disposed && epoch === this.identityEpoch && revision === this.appearanceRevision && saved) this.appearance.update(saved);
      } catch {
        if (!this.disposed && epoch === this.identityEpoch) this.showBanner(this.t('Preferenze attive qui. Il salvataggio sul tuo account non è riuscito.'), true);
      } finally {
        this.appearanceWrites--;
      }
    });
    await this.appearanceQueue;
  }

  private appearanceDialog(): void {
    const { dialog, body } = this.modal(this.t('Aspetto'), '', 'appearance-dialog');
    const previous = this.appearance.value;
    const theme = this.select([{ value: 'system', label: this.t('Come il sistema') }, { value: 'light', label: this.t('Chiaro') }, { value: 'dark', label: this.t('Scuro') }], previous.theme);
    const motion = this.select([{ value: 'on', label: this.t('Attivi') }, { value: 'off', label: this.t('Disattivati') }], previous.motion);
    theme.id = 'appearance-theme'; motion.id = 'appearance-motion';
    const form = this.el('form');
    const save = this.el('button', 'button primary', this.t('Salva')); save.type = 'submit';
    save.prepend(this.icon('check'));
    const feedback = this.el('p', 'fine-print appearance-feedback');
    feedback.setAttribute('role', 'status');
    const reset = this.button(this.english ? 'Reset layout' : 'Ripristina disposizione', () => {
      this.workbench.resetLayout();
      feedback.textContent = this.english ? 'Layout restored.' : 'Disposizione ripristinata.';
    }, { className: 'button subtle', icon: 'refresh' });
    const actions = this.el('div', 'dialog-actions'); actions.append(save, reset);
    form.append(this.field(this.t('Tema'), theme), this.field(this.t('Effetti visivi'), motion, this.appearance.reduced ? this.t('Il sistema richiede movimento ridotto e limita gli effetti.') : undefined), actions, feedback);
    body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const change: Appearance = {};
      if (theme.value !== previous.theme) change.theme = theme.value as Appearance['theme'];
      if (motion.value !== previous.motion) change.motion = motion.value as Appearance['motion'];
      dialog.close();
      void this.saveAppearance(change);
    });
    theme.focus();
  }
  private pendingReply?: ChatMessage | 'full' | 'outgoing';

  private paintStream(reply?: ChatMessage | 'full' | 'outgoing'): void {
    // Metadata changes or multiple turns in one frame need the complete transcript diff.
    if (reply) this.pendingReply = this.pendingReply && this.pendingReply !== reply ? 'full' : reply;
    if (this.streamFrame !== undefined || this.disposed) return;
    this.streamFrame = this.win.requestAnimationFrame(() => {
      this.streamFrame = undefined;
      if (this.disposed) return;
      const pending = this.pendingReply;
      this.pendingReply = undefined;
      if (this.view === 'control') {
        if (pending === 'outgoing') this.paintOutgoing();
        else if (pending) this.renderMessages(pending === 'full' ? undefined : pending);
        if (this.taskId) this.renderTaskDetail();
      } else if (this.view === 'journey' && this.journeyEventId === undefined) {
        const detail = this.root.querySelector<HTMLElement>('#journey-active-task');
        if (detail && this.taskTab === 'output') this.renderTaskDetail(detail);
      }
    });
  }
  private pulseActivity(destination: ActivityDestination): void {
    if (!this.motionEnabled || this.disposed) return;
    const host = this.q('#activity-strip');
    if (host.hidden) return;
    for (const node of host.querySelectorAll<HTMLElement>('[data-activity-node]')) node.classList.toggle('packet', node.dataset.activityNode === destination);
    if (this.packetTimer) clearTimeout(this.packetTimer);
    this.packetTimer = setTimeout(() => { this.packetTimer = undefined; for (const node of host.querySelectorAll('.activity-node.packet')) node.classList.remove('packet'); }, 650);
  }
  private createActivity(run: Run | undefined): HTMLElement {
    const activityKey = run?.id ?? 'idle:' + this.projectId;
    return activityView(this.document, this.data!, { project: this.project, run, routeLabel: this.route(run?.routeId ?? this.routeId)?.label,
      detailsOpen: this.activityOpenRuns.has(activityKey), onDetailsToggle: open => { if (open) this.activityOpenRuns.add(activityKey); else this.activityOpenRuns.delete(activityKey); },
      serviceReply: !!run && this.conversation?.messages.some(message => message.runId === run.id && message.source === 'service'), onSelect: destination => {
      if (destination === 'knowledge') {
        const report = run?.tasks.findLast(task => task.context)?.context;
        if (report) this.contextDialog(report); else this.setView('knowledge');
      } else if (destination === 'models') {
        if (this.data?.user.id === 'guest') this.showLogin();
        else if (run?.tasks.some(task => task.routeId && this.route(task.routeId))) this.runRoutesDialog(run);
        else this.modelDialog();
      } else if (destination === 'evidence') { if (run) this.openRun(run, 'journey'); else this.setView('releases'); }
      else {
        this.setView('control');
        this.setTeamDrawer(destination === 'team');
        if (destination !== 'team') this.q('#message-input').focus();
      }
    } });
  }
  private renderActivity(): void {
    if (!this.data) return;
    const host = this.q('#activity-strip'), focused = host.contains(this.document.activeElement) ? this.document.activeElement as HTMLElement : undefined;
    const mission = this.drawerMission;
    const run = mission && (!closedRunStatuses.has(mission.status) || mission.status === 'failed') ? mission : undefined;
    if (!run && host.hidden && !host.hasChildNodes()) return;
    host.hidden = !run;
    if (!run) {
      host.replaceChildren();
      if (focused) this.q('#close-team').focus({preventScroll:true});
      return;
    }
    const destination = focused?.dataset.activityNode, toggle = focused?.hasAttribute('data-activity-toggle');
    const oldDetails = host.querySelector<HTMLDetailsElement>('.activity-disclosure');
    const key = run.id;
    if (oldDetails?.closest<HTMLElement>('[data-activity-key]')?.dataset.activityKey === key) {
      if (oldDetails.open) this.activityOpenRuns.add(key); else this.activityOpenRuns.delete(key);
    }
    host.replaceChildren(this.createActivity(run));
    if (toggle) host.querySelector<HTMLElement>('[data-activity-toggle]')?.focus({preventScroll:true});
    else if (destination) [...host.querySelectorAll<HTMLElement>('[data-activity-node]')].find(node=>node.dataset.activityNode===destination)?.focus({preventScroll:true});
  }

  private runRoutesDialog(run: Run): void {
    const { body } = this.modal(this.t('Inferenza di questa attività'), this.t('Modelli, account e destinazioni osservati.'));
    for (const task of run.tasks) {
      const route = this.route(task.routeId);
      if (!route) continue;
      const detail = this.el('article', 'run-operation');
      const target = route.nodeIds.map(id => this.data?.nodes.find(item => item.id === id)?.label ?? id).join(' · ') || this.provider(route.providerId)?.label || this.t('Provider remoto');
      detail.append(this.el('strong', '', task.label), this.el('span', 'fine-print', `${route.label} · ${this.account(route.accountId)?.label ?? 'Account'} · ${target}`));
      if (task.routing) detail.append(this.el('p', 'fine-print', this.t`${task.routing.reason} · Attesa ${this.value(task.routing.waitMs / 1000, ' s')}`));
      if (this.availability(route.id)?.status === 'busy') detail.append(this.pill('queued', this.t('Risorsa occupata')));
      body.append(detail);
    }
    body.append(this.button(this.t('Scegli modello per la conversazione'), () => { this.modelDialog(); }, { className: 'button small' }));
  }
  private intelligenceLabel(policy: IntelligentPolicy): string {
    return policy.preference === 'local-only' ? this.english ? 'Local only' : 'Solo locale'
      : policy.preference === 'prefer-local' ? this.english ? 'Prefer local' : 'Preferisci locale'
      : this.english ? 'Balanced' : 'Bilanciato';
  }

  private intelligenceFields(initial: IntelligentPolicy) {
    const t = (it:string,en:string) => this.english ? en : it;
    const fields = this.el('fieldset','routing-choice-group intelligent-fields');
    fields.append(this.el('legend','',t('Priorità','Priority')));
    const preferences = this.el('div','routing-choice-grid');
    const name = 'preference-'+Math.random().toString(36).slice(2);
    const priorities = [
      ['balanced',t('Valuta capacità, disponibilità e quota.','Weigh capabilities, availability and quota.')],
      ['prefer-local',t('Usa il cloud se serve.','Use cloud when needed.')],
      ['local-only',t('Escludi i modelli cloud.','Exclude cloud models.')]
    ] as const;
    for (const [value,help] of priorities) {
      const radio = this.input('radio',value);
      radio.name = name;
      radio.checked = value === initial.preference;
      const label = this.el('label','routing-choice');
      const title = this.intelligenceLabel({...initial, preference:value});
      radio.setAttribute('aria-label',title);
      const copy = this.el('span','routing-choice-copy');
      copy.append(this.el('strong','',title),this.el('small','',help));
      label.append(radio,copy);
      preferences.append(label);
    }
    const flags = this.el('div','intelligent-flags');
    const options = [
      ['saveQuota',t('Preserva le quote cloud','Preserve cloud quotas')],
      ['switchModel',t('Cambia modello se necessario','Switch models when needed')],
      ['parallel',t('Esegui in parallelo i compiti indipendenti','Run independent work in parallel')],
      ['resume',t('Riprendi automaticamente quando è sicuro','Resume automatically when safe')],
      ['compact',t('Compatta il contesto nelle attività lunghe','Compact context for long tasks')],
    ] as const;
    for (const [key,title] of options) {
      const label = this.el('label','routing-choice');
      const input = this.input('checkbox');
      input.name = key; input.checked = initial[key];
      label.append(input,this.el('span','',title));
      flags.append(label);
    }
    const limits = this.el('div','routing-limits');
    const numeric = (key:'reevaluateSeconds'|'reservePercent',min:number,max:number,title:string,help:string) => {
      const input = this.input('number',String(initial[key]));
      input.name = key; input.required = true;
      input.min = String(min); input.max = String(max); input.step = '1';
      limits.append(this.field(title,input,help));
      return input;
    };
    const seconds = numeric('reevaluateSeconds',1,120,t('Rivaluta dopo (secondi)','Reassess after (seconds)'),
      t('Da 1 a 120, se il modello è occupato.','From 1 to 120 when the model is busy.'));
    const reserve = numeric('reservePercent',0,100,t('Riserva cloud (%)','Cloud reserve (%)'),
      t('Si applica alle quote note.','Applies to known quotas.'));
    fields.append(preferences,flags,limits);
    const protect = flags.querySelector<HTMLInputElement>('input[name="saveQuota"]')!;
    const sync = () => {
      protect.disabled = !!preferences.querySelector('input[value="local-only"]:checked');
      if ((protect.disabled || !protect.checked) && !reserve.validity.valid) reserve.value = String(initial.reservePercent);
      reserve.disabled = protect.disabled || !protect.checked;
    };
    fields.addEventListener('change',sync); sync();
    const value = (): IntelligentPolicy => {
      const result = {...initial};
      result.preference = preferences.querySelector<HTMLInputElement>('input:checked')!.value as IntelligentPolicy['preference'];
      for (const [key] of options) result[key] = flags.querySelector<HTMLInputElement>('input[name="'+key+'"]')!.checked;
      result.reevaluateSeconds = seconds.valueAsNumber;
      result.reservePercent = reserve.valueAsNumber;
      return result;
    };
    return { fields, value };
  }

  private intelligenceSettings(): HTMLElement {
    const t = (it:string,en:string) => this.english ? en : it;
    const group = this.el('div','routing-editor intelligence-settings');
    const intro = this.el('p','fine-print',t(
      'Valido per il tuo profilo su web e VS Code. Le regole esplicite del progetto e della chat hanno la precedenza.',
      'Applies to your profile on web and VS Code. Explicit project and chat settings take precedence.'));
    const controls = this.intelligenceFields(this.data?.user.intelligence ?? defaultIntelligence());
    const actions = this.el('div','dialog-actions');
    const error = this.el('p','form-error'); error.hidden = true;
    const epoch = this.identityEpoch;
    const save = async (value:IntelligentPolicy|null) => {
      if (!this.data || this.disposed || epoch !== this.identityEpoch || !group.isConnected) return;
      if (value && controls.fields.querySelector<HTMLInputElement>('input:invalid')?.reportValidity() === false) return;
      reset.disabled = submit.disabled = true;
      try {
        const response = await this.api.request<{intelligence:IntelligentPolicy|null}>('PATCH','/api/me/intelligence',{intelligence:value});
        if (!this.data || this.disposed || epoch !== this.identityEpoch) return;
        this.data.user.intelligence = response.intelligence ?? undefined;
        this.settingsPanel = undefined;
        if (this.view === 'settings') {
          this.renderPage();
          const panel = this.root.querySelector<HTMLDetailsElement>('#settings-orchestration');
          if (panel) panel.open = true;
        }
        this.updateComposer();
        this.toast(t('Preferenze di orchestrazione salvate.','Orchestration settings saved.'));
      } finally { reset.disabled = submit.disabled = false; }
    };
    const reset = this.button(t('Ripristina predefiniti','Restore defaults'),() => this.formAction(reset,error,()=>save(null)),{className:'button subtle'});
    const submit = this.button(t('Salva preferenze','Save preferences'),() => this.formAction(submit,error,()=>save(controls.value())),{className:'button primary',icon:'check'});
    actions.append(reset,submit);
    group.append(intro,controls.fields,error,actions);
    return group;
  }

  private routingEditor(initial: RoutingDraft, onChange: (value: RoutingDraft) => void, behaviorLabel = this.t('Se il modello è occupato')): HTMLElement {
    const wrapper = this.el('section', 'routing-editor');
    const radioGroup = <T extends string>(title: string, className: string,
      entries: {value:T; label:string; help?:string}[], selected: T) => {
      const fieldset = this.el('fieldset', `routing-choice-group ${className}`);
      const choices = this.el('div', 'routing-choice-grid');
      const name = `routing-${Math.random().toString(36).slice(2)}`;
      for (const entry of entries) {
        const radio = this.input('radio', entry.value);
        radio.name = name; radio.checked = entry.value === selected;
        const label = this.el('label', 'routing-choice');
        const copy = this.el('span', 'routing-choice-copy');
        copy.append(this.el('strong', '', entry.label));
        if (entry.help) {
          const help = this.el('small', '', entry.help);
          help.id = `${name}-${entry.value}-help`;
          radio.setAttribute('aria-describedby', help.id);
          copy.append(help);
        }
        radio.setAttribute('aria-label', entry.label);
        label.append(radio, copy); choices.append(label);
      }
      fieldset.append(this.el('legend', '', title), choices);
      return {fieldset, value: () => (fieldset.querySelector<HTMLInputElement>('input:checked')?.value ?? selected) as T};
    };
    const intelligent = this.intelligenceFields(initial.intelligent ?? this.data?.user.intelligence ?? defaultIntelligence());
    const strategy = radioGroup(behaviorLabel, 'routing-strategy', [
      {value:'intelligent', label:this.english ? 'Smart management' : 'Gestione intelligente', help:this.english
        ? 'Selects compatible alternatives among authorized resources.' : 'Valuta le alternative compatibili tra le risorse autorizzate.'},
      {value:'pinned', label:this.t('Attendi il modello'), help:this.t('Attendi che il modello si liberi sullo stesso account.')},
      {value:'same-model', label:this.t('Account diverso'), help:this.t('Usa lo stesso modello con un altro account autorizzato del provider.')},
      {value:'auto', label:this.t('Alternativa autorizzata'), help:this.t('Usa un modello dall’elenco che autorizzi.')},
    ], initial.intelligent ? 'intelligent' : initial.accountSelection === 'same-model' ? 'same-model' : initial.strategy);
    const optimization = radioGroup(this.t('Fra le rotte libere'), 'routing-optimization', [
      {value:'ordered', label:this.t('Ordine delle alternative')},
      {value:'least-cost', label:this.t('Costo stimato minore')},
      {value:'fastest', label:this.t('Risposta più rapida')},
    ], initial.optimization ?? 'ordered');
    const quality = this.input('number', initial.minimumQualityTier?.toString() ?? '', this.t('Nessun minimo')); quality.min = '0'; quality.max = '10'; quality.step = '1';
    const alternatives = this.el('div', 'routing-alternatives');
    const qualityField = this.field(this.t('Livello minimo del modello, 0–10'), quality, this.t('Livello assegnato dall’operatore. Non viene dedotto dal nome del modello.'));
    const wait = this.input('number', initial.maxWaitMs == null ? '' : String(initial.maxWaitMs / 1000), this.t('Automatico'));
    wait.min = '0'; wait.max = '120'; wait.step = '0.001';
    const limits = this.el('div', 'routing-limits');
    limits.append(this.field(this.t('Attesa massima (secondi)'), wait, this.t('Vuoto usa il limite della modalità. Zero prova la disponibilità immediata.')), qualityField);
    const choices = this.el('div', 'fallback-choices');
    const routes = this.data?.models.filter(route => this.usableRoute(route) && !this.provider(route.providerId)?.claudeSubscription &&
      this.account(route.accountId)?.accessPolicy?.permissions.rotate !== false) ?? [];
    if (this.data) {
      appendModelOptions(choices, modelDirectory(this.data, this.english), routes, route => route, (route, labelFor) => {
        const checkbox = this.input('checkbox'); checkbox.value = route.id; checkbox.checked = initial.fallbackRouteIds.includes(route.id);
        const label = this.el('label', 'fallback-choice');
        label.append(checkbox, this.el('span', '', [labelFor(route.label), this.account(route.accountId)?.label].filter(Boolean).join(' · ')));
        return label;
      });
    }
    const selectedIds = new Set(initial.fallbackRouteIds.filter(id => routes.some(route => route.id === id)));
    choices.addEventListener('change', event => {
      const input = event.target as HTMLInputElement;
      if (input.checked) selectedIds.add(input.value); else selectedIds.delete(input.value);
    });
    const help = this.el('p', 'fine-print', this.t('Solo i modelli che autorizzi qui. Il servizio non sposta il contesto su altri provider senza questa scelta.'));
    alternatives.append(this.el('h4', '', this.t('Alternative autorizzate')), choices, help, optimization.fieldset,
      this.el('p', 'fine-print', this.t('Usa stime esplicite e recenti. Se mancano dati comparabili mantiene l’ordine.')));
    wrapper.append(strategy.fieldset, alternatives, limits, intelligent.fields);
    const syncAlternatives = () => {
      intelligent.fields.disabled = intelligent.fields.hidden = strategy.value() !== 'intelligent';
      alternatives.hidden = strategy.value() !== 'auto';
      limits.hidden = wait.disabled = quality.disabled = !intelligent.fields.hidden;
      optimization.fieldset.disabled = alternatives.hidden;
    };
    const update = () => {
      syncAlternatives();
      if (wrapper.querySelector('input:invalid')) return;
      const behavior = strategy.value();
      onChange({
        ...initial, intelligent:behavior === 'intelligent' ? intelligent.value() : undefined,
        waitOnly:behavior === 'pinned' ? true : undefined,
        optimization: optimization.value(), minimumQualityTier: quality.value ? quality.valueAsNumber : null,
        strategy: behavior === 'pinned' ? 'pinned' : 'auto',
        ...(behavior === 'pinned' && initial.intentRouting ? {intentRouting:false} : {}),
        accountSelection: behavior === 'same-model' ? 'same-model' : undefined,
        fallbackRouteIds: behavior === 'auto' ? [...selectedIds] : [],
        maxWaitMs: wait.value === '' ? null : Math.round(wait.valueAsNumber * 1000)
      });
    };
    wrapper.addEventListener('change', update);
    wrapper.addEventListener('input', event => { if ((event.target as HTMLInputElement).type === 'number') update(); });
    syncAlternatives();
    return wrapper;
  }


  private threadLimit=24;
  private async refreshThreads(acceptedThread?: string): Promise<void> {
    const epoch = this.identityEpoch;
    // Admission changes the last page. Start reading it as soon as the send
    // returns, even if an older index is still in flight. MessageHistory will
    // only adopt it after a fresh index confirms its owner and revision.
    const accepted = this.api.windowedHistory && acceptedThread && acceptedThread === this.conversationId
      ? {id:acceptedThread, latest:this.api.request<Conversation>('GET', '/api/conversations/' + encodeURIComponent(acceptedThread) + '/window').catch(() => undefined)}
      : undefined;
    if (this.loading) await this.loading;
    if (this.disposed || epoch !== this.identityEpoch) return;
    // The fresh snapshot also covers events that arrived before admission.
    if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = undefined; }
    await this.refresh(false, undefined, accepted);
  }
  private get bootstrapPath(): string {
    if (!this.api.windowedHistory) return '/api/bootstrap';
    const params=new URLSearchParams({threads:'index',limit:String(this.threadLimit)});
    const selected=this.conversationId || new URLSearchParams(this.win.location.hash.slice(1)).get('conversation');
    if (selected && /^[a-zA-Z0-9_-]{1,200}$/.test(selected)) params.set('selected',selected);
    return '/api/bootstrap?'+params;
  }
  async refresh(initial = false, loginUserId?: string, accepted?: { id: string; latest: Promise<Conversation | undefined> }): Promise<void> {
    if (this.disposed) return;
    if (this.loading) return this.loading;
    this.cancelRecovery();
    const epoch = this.identityEpoch;
    const appearanceRevision = this.appearanceRevision;
    const gitSnapshot = this.gitIdentity.revision;
    this.loading = (async () => {
      let readingIndex = true;
      try {
        const data = await this.api.request<Bootstrap>('GET', this.bootstrapPath);
        readingIndex = false;
        if (this.disposed || epoch !== this.identityEpoch) return;
        if (loginUserId && data.user.id !== loginUserId) throw new Error('La sessione non corrisponde alla chiave inserita. Accedi di nuovo.');
        if (data.user.id === 'guest') { this.requireLogin(); return; }
        // Long, simultaneous turns may no longer fit in the initial history
        // page. Re-check access to each missing run before exposing controls.
        const openIds = data.history?.runs.openIds?.slice(0,12) ?? [];
        for (let i=0; i<openIds.length; i+=3) {
          const batch = await Promise.all(openIds.slice(i,i+3).map(async id => {
            const run = await this.api.request<Run>('GET','/api/runs/' + encodeURIComponent(id)).catch(() => undefined);
            return run?.id === id ? run : undefined;
          }));
          if (this.disposed || epoch !== this.identityEpoch) return;
          for (const run of batch) if (run) data.runs.push(run);
        }
        const previousUser = this.data?.user.id;
        const previousThreads = previousUser === data.user.id ? this.data?.conversations ?? [] : [];
        const incomingIds = new Set(data.chatArchive?.ids ?? data.conversations.map(c => c.id));
        const removed = previousThreads.filter(c => !incomingIds.has(c.id));
        const removedSelection = removed.find(c => c.id === this.conversationId);
        for (const c of removed) this.forgetConversation(c);
        if (previousUser && previousUser !== data.user.id) {
          // Cookie credentials can change in another tab. Invalidate pending
          // callbacks and all private state before fetching the new identity.
          this.beginStartup();
          this.clearPrivateView();
          await this.refresh(true);
          return;
        }
        if (this.data?.user.role !== data.user.role) this.clearDesktopGit();
        const allowedProjects = new Set(data.projects.map(project => project.id)), allowedConversations = incomingIds;
        const departed = this.data?.projects.filter(project => !allowedProjects.has(project.id)) ?? [];
        const lostSelection = departed.some(project => project.id === this.projectId);
        for (const project of departed) {
          this.projectSelections.delete(project.id);
          this.savedWorkspaceSelections.delete(project.id);
          this.forgetDraft(project.id + '/new');
        }
        for (const [id, run] of this.historicRuns) if (!allowedProjects.has(run.projectId) || !allowedConversations.has(run.conversationId)) this.historicRuns.delete(id);
        for (const [id, evidence] of this.historicEvidence) if (!allowedProjects.has(evidence.projectId)) this.historicEvidence.delete(id);
        data.runs = [...new Map([...this.historicRuns.values(), ...data.runs].map(run => [run.id, run])).values()];
        data.evidence = [...new Map([...this.historicEvidence.values(), ...data.evidence].map(evidence => [evidence.id, evidence])).values()];
        // A growing run can move the byte boundary even when the number of
        // runs stays the same. Never skip newly displaced history entries.
        if (this.historyCursor === undefined || this.data?.history?.runs.nextCursor !== data.history?.runs.nextCursor)
          this.historyCursor = data.history?.runs.nextCursor;
        const previousRuns = previousUser === data.user.id ? this.data?.runs : undefined;
        for (const summary of data.conversations) {
          const previous = previousThreads.find(chat => chat.id === summary.id);
          this.messageHistory.adopt(summary, previous, previous && this.liveAnswers.needsPage(previous));
        }
        // Keep loaded pages through live bootstrap updates, but never retain a
        // thread whose ownership/project permission disappeared from the index.
        if (data.chatArchive && previousUser === data.user.id) {
          const previousIds = new Set(this.data?.chatArchive?.ids ?? previousThreads.map(chat => chat.id));
          // A project may move between registrations or its server grant may change
          // while every conversation ID stays the same.
          const membership = (state: Bootstrap) => JSON.stringify([
            state.projects.map(project => [project.id,project.serverId,project.targetId,project.serverDirectory?.machineIdentity,
              project.editorFolder?.device,project.editorFolder?.deviceRoot,state.editorArchiveDevices?.[project.id]]),
            state.registeredServers?.map(server => [server.id,server.machineKey,server.targetId,server.state,server.canBrowse,
              server.observation?.machineIdentity,server.observation?.targetId])
          ]);
          if (data.workbenchFeatures?.serverConversations && this.data && this.conversationPages.size &&
            (previousIds.size !== incomingIds.size || [...incomingIds].some(id => !previousIds.has(id)) || membership(data) !== membership(this.data))) {
            for (const key of this.conversationPages.keys()) if (key.startsWith('server:')) this.conversationPages.delete(key);
          }
          const previousShared = new Set(this.data?.chatArchive?.sharedIds);
          const incomingShared = data.chatArchive.sharedIds && new Set(data.chatArchive.sharedIds);
          if (incomingShared && (incomingShared.size !== previousShared.size || [...incomingShared].some(id => !previousShared.has(id)))) {
            for (const key of this.conversationPages.keys()) if (key.split('\0')[1] === 'team') this.conversationPages.delete(key);
            for (const chat of previousThreads) chat.visibility = incomingShared.has(chat.id) ? 'project' : 'private';
          }
          for (const chat of data.conversations) if (!previousIds.has(chat.id)) this.updateThreadPagesForCreation(chat, data.user.id);
          data.conversations = [...new Map([...previousThreads.filter(chat => incomingIds.has(chat.id)), ...data.conversations].map(chat => [chat.id, chat])).values()];
          for (const page of this.conversationPages.values()) page.items = page.items.filter(chat => incomingIds.has(chat.id));
        }
        for (const file of this.concurrentUploads.values()) {
          if (file.ownerId === data.user.id && allowedProjects.has(file.projectId) &&
              (!file.conversationId || file.conversationId === 'new' || incomingIds.has(file.conversationId)) &&
              !data.artifacts.some(item => item.id === file.id)) data.artifacts.push(file);
        }
        this.data = data;
        this.gitIdentity.update(data.user.id,this.operator ? data.gitIdentity : undefined,gitSnapshot);
        const lostToolChat = removedSelection && this.serverConversationMode() && isFolderTool(this.view) && !this.teamRun;
        if (lostSelection || lostToolChat) {
          for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
          this.searchQuery = ''; this.searchResults = undefined;
          this.homePhase = 'project'; this.openHome();
        }
        if (previousRuns || data.pendingDeliveries) this.updateDeliveryNotices(previousRuns ?? [], data.runs);
        this.updateBackgroundApprovalNotice();
        if (!this.appearanceWrites && appearanceRevision === this.appearanceRevision && data.user.appearance) this.appearance.update(data.user.appearance);
        if (previousUser !== data.user.id) {
          this.q<HTMLSelectElement>('#mode-select').value = ['admin', 'operator'].includes(data.user.role) ? 'auto' : 'chat';
          const [position] = await Promise.all([
            this.api.request<WorkspacePosition | undefined>('GET', '/api/me/position').catch(()=>undefined),
            this.restoreDesktopWorkspace(),
          ]);
          if (this.disposed || epoch !== this.identityEpoch) return;
          this.remotePosition=position;
          this.initDraftSync(); this.restorePosition();
          const hash = new URLSearchParams(this.win.location.hash.slice(1));
          const direct = ['view', 'project', 'conversation', 'provider', 'run', 'thread'].some(key => hash.has(key));
          const settingsBeforeProject = hash.get('view') === 'settings' && !data.projects.some(project => project.id === hash.get('project'));
          this.homePhase = !direct || hash.get('view') === 'home' || settingsBeforeProject ? 'project' : 'done';
          if (this.choosingHome) {
            this.view = settingsBeforeProject ? 'settings' : 'control';
            this.projectId = ''; this.chooseConversation();
          }
        }
        if (this.runId && !data.runs.some(run => run.id === this.runId)) {
          const id = this.runId;
          const run = await this.api.request<Run>('GET', `/api/runs/${encodeURIComponent(id)}`).catch(() => undefined);
          if (this.disposed || epoch !== this.identityEpoch) return;
          if (run?.id === id && (this.teamRun !== id || (run.projectId === this.projectId && run.conversationId === this.conversationId))) {
            data.runs.push(run); this.historicRuns.set(id, run);
          } else if (this.teamRun === id) {
            this.teamRun = '';
          }
        }
        for(const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-team-project][open]')) {
          if(!data.projects.some(item=>item.id===dialog.dataset.teamProject))dialog.close();
        }
        for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-managed-project][open]')) {
          if (!allowedProjects.has(dialog.dataset.managedProject!)) dialog.close();
        }
        for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-renaming-project][open], dialog[data-deleting-project][open]')) {
          if (!this.canManageProject(data.projects.find(project => project.id === (dialog.dataset.renamingProject ?? dialog.dataset.deletingProject)))) dialog.close();
        }
        const visibleTranscript = this.serverConversationMode() && this.conversation?.projectId === this.projectId && this.readingSharedChat;
        if (!visibleTranscript && !data.projects.some(item => item.id === this.projectId)) {
          const selectedServer = this.serverConversationMode() && this.homeServerId &&
            this.serverEntry(this.homeServerId)?.canOpen;
          if (this.choosingHome && !selectedServer) { this.homePhase = 'project'; this.homeServerId = ''; }
          this.clearTeamJourney();
          this.projectId = this.choosingHome || this.serverConversationMode() ? '' : data.projects[0]?.id ?? '';
        }
        if (this.conversationId && incomingIds.has(this.conversationId) && !data.conversations.some(c=>c.id===this.conversationId)) {
          const chat=await this.api.request<Conversation>('GET','/api/conversations/'+encodeURIComponent(this.conversationId)+'/window');
          if(this.disposed || epoch!==this.identityEpoch)return;
          data.conversations.push(chat);
        }
        const previousDraft = this.routingKey;
        if (removedSelection && !lostToolChat && !lostSelection) this.restoreAfterRemoval(removedSelection);
        else this.chooseConversation();
        const selectedChat=this.conversation;
        if (selectedChat?.messageWindow?.before && !selectedChat.messages.length) {
          await this.readPage(selectedChat, selectedChat.id === accepted?.id ? accepted.latest : undefined).catch(() => {});
        }
        if(this.disposed || epoch!==this.identityEpoch)return;
        this.liveAnswers.reconcile(data);
        if (!this.choosingHome && (previousUser !== data.user.id || (previousDraft !== this.routingKey && !removedSelection))) this.restoreDraft();
        if (this.composerAttachmentCount && !this.sending) {
          this.restoreAttachments(this.composerAttachmentIds(), true);
        }
        if (this.shortcutProvider && !this.shortcutRoutes(this.shortcutProvider).some(route => route.id === this.routeId)) this.routeId = '';
        // The draft and picker settings belong to this conversation, including after a
        // round trip through another chat or a remote draft restore.
        const draft = this.drafts.get(this.routingKey);
        const hasDraftChoice = draft?.routeId && (this.routingOverrides.has(this.routingKey) ||
          draft.reasoningEffort !== undefined || draft.text || draft.attachmentIds.length);
        if (!this.shortcutProvider && !hasDraftChoice && !this.automaticModel &&
          this.conversation?.routeId && this.data.models.some(item => item.id === this.conversation!.routeId && this.usableRoute(item))) {
          this.routeId = this.conversation.routeId;
        } else if (!this.shortcutProvider && !this.data.models.some(item => item.id === this.routeId && this.usableRoute(item))) {
          const suggested = this.routeId || this.conversation?.routeId || this.project?.routes.primary;
          this.routeId = suggested || data.models.find(item => this.usableRoute(item))?.id || '';
        }
        this.loginDialog?.close(); this.loginDialog = undefined;
        this.refreshFailures = 0;
        this.clearBanner(true);
        this.render();
        for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-managed-conversation][open]')) {
          if (!incomingIds.has(dialog.dataset.managedConversation!)) dialog.close();
        }
        this.loadJournalIfVisible();
        if (!this.subscription) this.subscription = this.api.subscribe(event => { if (epoch === this.identityEpoch && !this.disposed) this.onEvent(event); }, connected => { if (epoch !== this.identityEpoch || this.disposed) return; const reconnected=connected&&!this.connected;this.connected = connected; this.renderConnection();
          if (!connected) this.liveInference.clear();
          // SSE may recover before the last snapshot. Only a fresh read clears its error.
          if(!connected || reconnected) this.scheduleRefresh(); if(reconnected && this.view==='journey') this.teamJourney?.panel.refresh(); });
        if (previousUser !== data.user.id) this.applyShortcut();
        if (initial && data.demo) this.showBanner(this.t('MODALITÀ DEMO · Dati di esempio dichiarati. Nessuna connessione ai nodi reali.'));
        if (!this.boot.hidden && this.preparation.ready) {
          await this.preparation.ready;
          if (this.disposed || epoch !== this.identityEpoch) return;
        }
        this.finishStartup();
      } catch (error) {
        if (this.disposed || epoch !== this.identityEpoch) return;
        if (loginUserId) { this.finishStartup(false); throw error; }
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          this.requireLogin();
        } else if (this.interface.hidden) this.startupError(error);
        else {
          // A missed index read has no uncertain write to repeat. Keep the
          // current transcript live and recover only the read, never its caller.
          const interrupted = readingIndex && (error instanceof TypeError || (error instanceof ApiError &&
            ([408, 502, 503, 504].includes(error.status) || (error.status === 499 && error.code === 'host_error'))));
          if (interrupted) {
            const delay = [1_000, 3_000, 10_000, 30_000][this.refreshFailures++];
            if (delay !== undefined) {
              this.recoveryTimer = setTimeout(() => {
                this.recoveryTimer = undefined;
                if (!this.disposed && epoch === this.identityEpoch) void this.refresh();
              }, delay);
            }
            this.renderConnection();
            if (this.refreshFailures < 3) return;
          } else {
            this.refreshFailures = 0;
            this.renderConnection();
          }
          if (this.bannerKind === 'persistent') return;
          this.showBanner(interrupted ? this.t('Aggiornamento della chat non riuscito. I messaggi già caricati restano disponibili.') : this.errorMessage(error), true, 'transient-refresh');
          const retry=this.button(this.t('Riprova'),()=>this.refresh(),{className:'button small subtle',icon:'refresh'});
          retry.classList.add('retry-refresh'); this.q('#banner').append(retry);
        }
      } finally { if (epoch === this.identityEpoch) { this.loading = undefined; this.concurrentUploads.clear(); } }
    })();
    return this.loading;
  }

  private chooseConversation(): void {
    if (!this.data) return;
    if (this.choosingHome) { this.conversationId = ''; this.runId = ''; this.taskId = ''; return; }
    const shared = this.data.runs.find(run => run.id === this.runId && run.projectId === this.projectId && run.ownerId !== this.data!.user.id);
    if (shared && !this.data.conversations.some(chat => chat.id === shared.conversationId)) { this.conversationId = ''; return; }
    const conversations = this.data.conversations.filter(item => item.projectId === this.projectId);
    if (!conversations.some(item => item.id === this.conversationId)) this.conversationId = conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ?? '';
    if (this.runId && !this.data.runs.some(item => item.id === this.runId && item.conversationId === this.conversationId)) this.runId = '';
  }

  private async savePosition(): Promise<void> {
    const userId = this.data?.user.id;
    if (!userId || userId === 'guest' || this.choosingHome) return;
    try {
      this.win.localStorage.setItem(`yed1z.position.${this.host?.endpoint ?? 'web'}.${userId}`, JSON.stringify({ project: this.projectId, conversation: this.conversationId, run: this.runId, view: this.view }));
    } catch { /* Private browsers may deny storage. */ }
    if (this.project) await this.api.request('PATCH', '/api/me/position', {
      projectId: this.projectId, conversationId: this.conversationId || undefined, runId: this.runId || undefined,
      taskId: this.runId ? this.taskId || undefined : undefined, view: this.view
    }).catch(() => { /* Navigation remains available locally while offline. */ });
  }

  private restorePosition(): void {
    const hash = new URLSearchParams(this.win.location.hash.slice(1));
    // Resolve a chat link before rendering any tool. A saved position can refer to
    // a different conversation on the same machine, even with the same project ID.
    if (this.serverConversationMode() && (hash.has('server') || hash.has('conversation')) && (isFolderTool(hash.get('view')) || hash.get('view') === 'explorer' || hash.get('view') === 'terminal') && !hash.has('run')) {
      this.view = 'control';
      return;
    }
    let previous: Record<string, unknown> = {};
    try { previous = JSON.parse(this.win.localStorage.getItem(`yed1z.position.${this.host?.endpoint ?? 'web'}.${this.data!.user.id}`) ?? '{}') ?? {}; } catch { /* Ignore stale or inaccessible preferences. */ }
    const remote = this.remotePosition;
    const position = hash.has('project') ? Object.fromEntries(hash) : remote?.projectId ? {
      project: remote.projectId, conversation: remote.conversationId, run: remote.runId, task: remote.taskId, view: remote.view
    } : previous;
    if (typeof position.project === 'string' && this.data!.projects.some(project => project.id === position.project)) {
      this.projectId = position.project;
      this.conversationId = typeof position.conversation === 'string' ? position.conversation : '';
      this.runId = typeof position.run === 'string' ? position.run : '';
      this.taskId = typeof position.task === 'string' ? position.task : '';
      if (views.some(view => view === position.view)) this.view = position.view as View;
    }
    const requestedView = hash.get('view');
    if (views.some(view => view === requestedView)) this.view = requestedView as View;
  }

  private shortcutRoutes(provider: string): ModelRoute[] {
    if (!this.canWrite) return [];
    return this.data!.models.filter(model => {
      const owner = this.provider(model.providerId);
      const account = this.account(model.accountId);
      return owner?.enabled && (owner.id === provider || (['codex', 'antigravity'].includes(provider) && owner.kind === provider) ||
        (provider === 'gemrouter-inference' && owner.tag === 'gemrouter')) &&
        (!this.shortcutModel || model.model === this.shortcutModel || model.searchAliases?.includes(this.shortcutModel)) &&
        account?.providerId === owner.id && account.status !== 'error' && !model.archived &&
        model.discoveryStatus !== 'missing' && (this.usableRoute(model) || this.quotaLimitedChat(model)) && this.routeCompatible(model);
    });
  }

  private applyShortcut(): void {
    const hash = new URLSearchParams(this.win.location.hash.slice(1));
    const view = hash.get('view'), provider = hash.get('provider') ?? '';
    if (view === 'home' || this.win.location.hash === '#home') {
      const projectId = hash.get('project');
      if (this.serverConversationMode()) {
        const requested = hash.get('server') || this.serverIdForProject(this.data?.projects.find(p=>p.id === projectId));
        if (requested) this.selectHomeServer(requested,false); else this.openHome(false);
        return;
      }
      if (projectId && this.data?.projects.some(project => project.id === projectId)) {
        this.viewTrail = [];
        this.selectProject(projectId, true);
      } else this.openHome(false);
      return;
    }
    if (!provider && view === 'control' && this.data?.user.id === 'guest') return;
    const area = view === 'explorer' || view === 'terminal';
    if (this.serverConversationMode() && (area || isFolderTool(view)) && !provider && !hash.has('server') && hash.has('conversation') && !hash.has('run')) {
      const thread = this.data?.conversations.find(chat => chat.id === hash.get('conversation'));
      const project = this.data?.projects.find(item => item.id === hash.get('project'));
      const serverId = this.serverIdForConversation(thread) || this.serverIdForProject(project);
      if (!serverId) { this.openHome(false); return; }
      hash.set('server', serverId);
    }
    if (this.serverConversationMode() && (view === 'control' || area || isFolderTool(view)) && hash.has('server') && !provider) {
      const serverId = hash.get('server')!;
      const dest = this.serverEntries().find(entry=>entry.ids.includes(serverId));
      if (!dest?.canOpen) { this.openHome(false); return; }
      const conversationId = hash.get('conversation');
      if (!conversationId) {
        this.selectHomeServer(serverId,false);
        if (area || view === 'workspace') this.goToView(view);
        return;
      }
      const open = (thread: Conversation) => {
        const actual = this.serverIdForConversation(thread);
        if (thread.id !== conversationId || !dest.ids.includes(actual) ||
            (hash.has('project') && hash.get('project') !== thread.projectId) ||
            (view !== 'control' && actual !== serverId)) {
          this.selectHomeServer(serverId);
          this.showBanner(this.t('Conversazione non disponibile.'), true);
          return;
        }
        this.selectConversation(thread);
        if ((area || isFolderTool(view)) && this.conversationId === conversationId) this.goToView(view);
      };
      const thread = this.data?.conversations.find(chat=>chat.id === conversationId);
      if (thread) {
        open(thread);
      } else if (!thread && this.data?.chatArchive?.ids.includes(conversationId)) {
        const epoch = this.identityEpoch, link = this.win.location.hash;
        const current = () => !this.disposed && epoch === this.identityEpoch && this.win.location.hash === link;
        this.selectHomeServer(serverId,false);
        void this.api.request<Conversation>('GET','/api/conversations/'+encodeURIComponent(conversationId)+'/window').then(saved=>{
          if (!current()) return;
          if (saved.id !== conversationId || !dest.ids.includes(this.serverIdForConversation(saved))) throw new Error();
          if (!this.data?.chatArchive?.ids.includes(saved.id)) throw new Error();
          if (!this.data.conversations.some(item => item.id === saved.id)) this.data.conversations.push(saved);
          open(saved);
        }).catch(()=>{ if (current()) this.showBanner(this.t('Conversazione non disponibile.'), true); });
      } else {
        this.selectHomeServer(serverId,false);
        this.showBanner(this.t('Conversazione non disponibile.'), true);
      }
      return;
    }
    if (this.choosingHome && provider && !this.enterChatFromHome()) return;
    if(!provider && view==='journey' && !hash.has('project') && this.data?.workbenchFeatures?.projectJourney){
      this.openProjectJourney();return;
    }
    if (!provider && (view==='journey' || view==='control') && hash.has('project') && this.data?.workbenchFeatures?.projectJourney) {
      const project=this.data.projects.find(item=>item.id===hash.get('project'));
      if(!project){this.clearTeamJourney();this.setView('workspace');this.showBanner(this.t('Il progetto del collegamento non è disponibile per questo account.'),true);return;}
      if(this.projectId!==project.id){
        this.saveDraft();this.clearTeamJourney();this.projectId=project.id;this.conversationId='';this.runId='';this.taskId='';
        this.chooseConversation();this.restoreDraft();this.render();
      }
      const run=this.data.runs.find(r=>r.id===hash.get('run') && r.projectId===project.id);
      if(run && (!hash.get('conversation') || run.conversationId===hash.get('conversation'))){this.openRun(run,view);return;}
      if(view==='journey' && hash.get('run')){
        const requested=hash.get('run')!,conversation=hash.get('conversation'),epoch=this.identityEpoch;
        const isCurrent=()=>!this.disposed && epoch===this.identityEpoch && this.project?.id===project.id && new URLSearchParams(this.win.location.hash.slice(1)).get('run')===requested;
        void this.api.request<Run>('GET','/api/runs/'+encodeURIComponent(requested)).then(candidate=>{
          if(!isCurrent())return;
          if(candidate?.id!==requested || candidate.projectId!==project.id || conversation && candidate.conversationId!==conversation)throw new Error();
          if(!this.data!.runs.some(r=>r.id===requested))this.data!.runs.push(candidate);
          this.openRun(candidate,'journey');
        }).catch(()=>{
          if(isCurrent()){this.openProjectJourney();this.showBanner(this.english?'The activity is unavailable for this account.':'Attività non disponibile per questo account.',true);}
        });
        return;
      }
      if (view === 'journey') this.openProjectJourney(hash.get('thread') || '');
      else if (hash.has('conversation')) void this.openChatShortcut(project, hash.get('conversation')!);
      else if (this.enterChatFromHome()) this.setView('control');
      return;
    }
    if (!provider && view==='infrastructure'){this.setView('infrastructure');return;}
    if (!provider && view === 'control') { if (this.enterChatFromHome()) this.setView('control', false); return; }
    if (!provider && view && ['models', 'agents', 'knowledge', 'releases', 'workspace', 'explorer', 'terminal', 'servers', 'manual', 'settings', 'tools', 'mcp'].includes(view)) {
      const requestedProject = hash.get('project');
      if (requestedProject && projectViews.has(view as View)) {
        if (!this.data?.projects.some(project => project.id === requestedProject)) {
          this.showBanner(this.t('Il progetto del collegamento non è disponibile per questo account.'), true); return;
        }
        if (this.projectId !== requestedProject || this.choosingHome) {
          this.saveDraft(); this.homePhase = 'done'; this.projectId = requestedProject;
          this.conversationId = hash.get('conversation') ?? ''; this.runId = ''; this.taskId = '';
          this.chooseConversation(); this.restoreDraft(); this.render();
        }
      }
      if (view === 'models') { this.catalogQuery = hash.get('q') ?? ''; this.catalogFamily = hash.get('source') ?? ''; this.catalogKind = hash.get('kind') ?? ''; }
      if (view === 'manual') { this.manualTopic = hash.get('topic') ?? ''; this.manualKey = ''; }
      this.setView(view as View, false);
      return;
    }
    if (!provider && view !== 'connections' && view !== 'usage') return;
    // A shortcut cannot grant access to the project named in its URL.
    if (this.data?.user.id === 'guest') { this.showLogin(); return; }
    if (hash.has('project') && !this.data?.projects.some(project => project.id === hash.get('project'))) {
      this.setView('connections', false);
      this.showBanner(this.t('Il progetto del collegamento non è disponibile per questo account.'), true);
      return;
    }
    if (hash.has('project') && this.projectId !== hash.get('project')) {
      this.saveDraft(); this.restorePosition(); this.chooseConversation(); this.restoreDraft(); this.render();
    }
    for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
    if (view === 'connections' || view === 'usage') {
      this.setView('connections', false);
      if (view === 'usage') void this.usageDialog();
      return;
    }
    this.shortcutProvider = provider;
    this.shortcutModel = hash.get('model') ?? '';
    this.setView('control', false);
    const routes = this.shortcutRoutes(provider);
    const specified = hash.get('route');
    const models = this.groupedOptions(routes);
    const selected = specified ? routes.find(route => route.id === specified) : models.length === 1 ? routes.find(route => route.id === models[0]!.value) : undefined;
    this.routeId = selected?.id ?? '';
    this.setShortcutScope(Boolean(specified));
    this.q<HTMLSelectElement>('#mode-select').value = 'chat';
    this.updateComposer();
    if (!specified && !selected && routes.length) this.modelDialog(undefined, undefined, provider);
  }

  private async openChatShortcut(project: Project, conversationId: string): Promise<void> {
    const data = this.data!;
    const loaded = data.conversations.find(chat => chat.id === conversationId && chat.projectId === project.id);
    if (loaded) {
      if (this.conversationId === loaded.id && !this.choosingHome) {
        this.setView('control');
        this.startTranscriptVisit(loaded);
        this.renderMessages();
      } else this.selectConversation(loaded);
      return;
    }
    const epoch = this.identityEpoch, hash = this.win.location.hash;
    const current = () => !this.disposed && epoch === this.identityEpoch && hash === this.win.location.hash && this.projectId === project.id;
    try {
      if (!data.chatArchive?.ids.includes(conversationId)) throw new Error();
      const chat = await this.api.request<Conversation>('GET', '/api/conversations/' + encodeURIComponent(conversationId) + '/window');
      if (!current()) return;
      if (chat?.id !== conversationId || chat.projectId !== project.id || !this.data?.chatArchive?.ids.includes(conversationId)) throw new Error();
      if (!this.data.conversations.some(item => item.id === chat.id)) this.data.conversations.push(chat);
      this.selectConversation(chat);
    } catch {
      if (current()) this.showBanner(this.t('Conversazione non disponibile.'), true);
    }
  }

  private setShortcutScope(pinned: boolean): void {
    this.routingOverrides.set(this.routingKey,pinned ? {strategy:'pinned',fallbackRouteIds:[]} : {strategy:'auto',accountSelection:'same-model',fallbackRouteIds:[]});
  }

  private recordShortcutSelection(route: ModelRoute): void {
    if (!this.shortcutProvider) return;
    const hash = new URLSearchParams(this.win.location.hash.slice(1));
    if (this.shortcutRoutes(this.shortcutProvider).some(allowed => allowed.id === route.id)) {
      if (this.routing.strategy === 'pinned') hash.set('route', route.id);
      else hash.delete('route');
      hash.set('model', route.model);
      this.shortcutModel = route.model;
    }
    else {
      this.shortcutProvider = ''; this.shortcutModel = '';
      hash.delete('provider'); hash.delete('route'); hash.delete('model');
    }
    this.win.history.replaceState(this.win.history.state, '', '#' + hash);
  }

  private leaveModelShortcut(): void {
    if (!this.shortcutProvider) return;
    this.shortcutProvider = ''; this.shortcutModel = '';
    const hash = new URLSearchParams(this.win.location.hash.slice(1));
    for (const key of ['provider','route','model']) hash.delete(key);
    this.win.history.replaceState(this.win.history.state,'','#' + hash);
  }

  // An explicit selection starts a new visit even if the same chat is still
  // selected. Keep cached pages for later clicks, separate from the visible range.
  private startTranscriptVisit(conversation: Conversation, focusIndex?: number): void {
    this.transcript = focusIndex === undefined ? undefined : new TranscriptView(conversation, focusIndex);
    this.threadOpening = focusIndex === undefined;
  }

  private selectConversation(conversation: Conversation, focusIndex?: number): void {
    if (!this.data?.conversations.some(c => c.id === conversation.id)) return;
    const fromStart = this.choosingHome;
    const changed = this.serverConversationMode() && this.conversationId !== conversation.id;
    if (changed) {
      this.viewTrail = [];
      this.knowledgeTab = 'memories'; this.searchQuery = ''; this.searchResults = undefined;
      this.agentRunFilter = 'recent'; this.missionLimit = 6;
      this.workspacePanel?.desktopGit?.dispose();
      this.workspacePanel = undefined;
    }
    if (fromStart || this.conversationId !== conversation.id) this.dismissVisibleDeliveryNotices();
    this.saveDraft();
    this.homePhase = 'done';
    if (this.conversationId !== conversation.id) this.leaveModelShortcut();
    this.projectId = conversation.projectId;
    if (this.serverConversationMode()) {
      this.homeServerId = this.serverIdForConversation(conversation);
      this.historyArchived = !!this.archiveServer(this.project);
    }
    this.conversationId = conversation.id;
    this.runId = ''; this.taskId = ''; this.journeyEventId = undefined;
    this.restoreDraft();
    this.setView('control', true, !changed);
    if (fromStart || this.data?.workbenchFeatures?.projectJourney || this.serverConversationMode()) {
      const location: Record<string,string> = this.serverConversationMode() ? {server:this.homeServerId} : {project:conversation.projectId};
      this.win.history.replaceState(this.win.history.state,'','#'+new URLSearchParams({view:'control',...location,conversation:conversation.id}));
    }
    this.startTranscriptVisit(conversation, focusIndex);
    this.render();
    if (fromStart) this.q(this.readingSharedChat ? '#chat-options' : '#message-input').focus({ preventScroll: true });
  }

  private openRun(run: Run, view: 'control' | 'journey'): void {
    this.homePhase = 'done';
    const startedJourney = this.view !== 'journey' || this.runId !== run.id ||
      this.data?.workbenchFeatures?.projectJourney && this.teamRun !== run.id;
    const focusJourney = () => {
      if (!startedJourney) return;
      const page = this.q('#page-view');
      page.scrollTop = 0;
      page.querySelector<HTMLElement>('.journey-run-heading h2')?.focus({ preventScroll: true });
    };
    if (this.data?.workbenchFeatures?.runGrants && run.ownerId !== this.data.user.id) {
      this.saveDraft(); this.leaveModelShortcut(); this.projectId = run.projectId; this.conversationId = '';
      if (this.runId !== run.id) { this.taskId = ''; this.journeyEventId = undefined; }
      this.runId = run.id; this.teamRun = run.id; this.teamThread = '';
      this.win.history.replaceState(this.win.history.state, '', '#' + new URLSearchParams({view:'journey',project:run.projectId,run:run.id}));
      void this.loadRunAccess(run); void this.loadEvidence(run.id); this.setView('journey'); this.render(); focusJourney(); return;
    }
    if (!this.data?.conversations.some(c => c.id === run.conversationId)) {
      if(this.data?.chatArchive?.ids.includes(run.conversationId)) {
        const epoch=this.identityEpoch, currentProject=this.projectId, currentChat=this.conversationId;
        void this.api.request<Conversation>('GET','/api/conversations/'+encodeURIComponent(run.conversationId)+'/window').then(chat=>{
          if(this.disposed || epoch!==this.identityEpoch || currentProject!==this.projectId || currentChat!==this.conversationId || !this.data?.chatArchive?.ids.includes(chat.id))return;
          if(!this.data.conversations.some(c=>c.id===chat.id)) this.data.conversations.push(chat);
          this.openRun(run,view);
        }).catch(error=>{if(epoch===this.identityEpoch)this.showBanner(this.errorMessage(error),true);});
        return;
      }
      const { body } = this.modal(this.t('Missione archiviata'), this.runConversationTitle(run));
      body.append(this.info(this.t('Il thread originale è stato eliminato. I dati della missione e i suoi file restano consultabili.')), this.pill(run.status));
      for (const task of run.tasks) body.append(this.el('p', '', task.label + ' · ' + (this.labels[task.status] ?? task.status)));
      body.append(this.button(this.t('Esporta missione'), () => this.downloadJson(run.id + '.json', run), {icon:'download'}));
      for (const artifact of this.data?.artifacts.filter(a => a.runId === run.id) ?? [])
        body.append(this.button(artifact.name, () => this.downloadArtifact(artifact), {icon:'download'}));
      return;
    }
    if (this.conversationId !== run.conversationId) {
      this.saveDraft(); this.leaveModelShortcut();
      this.projectId = run.projectId;
      this.conversationId = run.conversationId;
      this.restoreDraft();
    }
    if (this.runId !== run.id) { this.taskId = ''; this.journeyEventId = undefined; }
    this.runId = run.id;
    void this.loadRunAccess(run);
    if(view==='journey' && this.data?.workbenchFeatures?.projectJourney){
      this.teamRun=run.id;this.teamThread=run.conversationId;
      this.win.history.replaceState(this.win.history.state,'','#'+new URLSearchParams({view,project:run.projectId,conversation:run.conversationId,run:run.id}));
    }
    void this.loadEvidence(run.id);
    this.setView(view);
    this.render();
    if (view === 'control') this.setTeamDrawer(run.mode === 'mission');
    else focusJourney();
  }

  private cancelRecovery(): void {
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = undefined;
  }

  private scheduleRefresh(immediate = false): void {
    if (this.disposed || this.recoveryTimer || (this.refreshTimer && (!immediate || this.urgentRefresh))) return;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.urgentRefresh = immediate;
    const epoch = this.identityEpoch;
    // Keep a single queued read even when events arrive throughout a slow
    // snapshot. A scheduled recovery already includes all intervening events.
    const timer = this.refreshTimer = setTimeout(() => {
      void Promise.resolve(this.loading).then(() => {
        if (this.refreshTimer !== timer) return;
        this.refreshTimer = undefined;
        if (!this.disposed && epoch === this.identityEpoch && !this.recoveryTimer) return this.refresh();
      });
    }, immediate ? 0 : 250);
  }
  private onEvent(event: RunEvent): void {
    this.liveInference.receive(event);
    if (event.type === 'inference.progress') return;
    if (event.type === 'run.grants_changed' && event.runId) {
      this.runAccess.delete(event.runId); this.taskMailboxes.clear();
      for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-run-access][open]')) if (dialog.dataset.runAccess === event.runId) dialog.close();
      this.scheduleRefresh();
    }
    if(this.view==='journey' && this.teamJourney && !this.teamRun &&
       (!event.projectId || event.projectId===this.projectId) && ['project.journey.updated','state.changed','run.updated'].includes(event.type)){
      // A running mission can emit bursts. Revalidate the visible project and thread together.
      if(!this.teamRefresh)this.teamRefresh=setTimeout(()=>{this.teamRefresh=undefined;this.teamJourney?.panel.refresh();},250);
    }
    if(event.type==='project.journey.updated'){
      if(this.data?.conversations.some(chat => chat.projectId===event.projectId && chat.ownerId!==this.data?.user.id))
        this.scheduleRefresh();
      return;
    }
    if (event.type === 'terminal.output' || event.type === 'terminal.closed' || event.type === 'terminal.idle') { this.workbench?.onTerminalEvent(event); return; }
    if (event.type === 'account.login') { this.loginEvent(event); return; }
    if (event.type === 'state.changed' && event.data?.knowledgeChanged === true && (!event.projectId || event.projectId === this.projectId)) {
      this.knowledgeEpoch++;
      this.searchResults = undefined;
      this.sourceDialog?.close();
      for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog.context-source[open]')) dialog.close();
      if (this.view === 'knowledge') this.renderPage();
    }
    if ((event.type === 'telemetry' || event.type === 'routing.updated') && this.data && event.data) {
      const observation = event.data;
      if (Array.isArray(observation.telemetry)) this.data.telemetry = observation.telemetry as Bootstrap['telemetry'];
      if (Array.isArray(observation.routeAvailability)) this.data.routeAvailability = observation.routeAvailability as Bootstrap['routeAvailability'];
      if (Array.isArray(observation.providerLoads)) this.data.providerLoads = observation.providerLoads as Bootstrap['providerLoads'];
      if (observation.resourceUsage && typeof observation.resourceUsage === 'object' && !Array.isArray(observation.resourceUsage)) this.data.resourceUsage = observation.resourceUsage as Bootstrap['resourceUsage'];
      if (event.type === 'telemetry') { this.recordTelemetry(); if (this.view === 'infrastructure') this.renderPage(); }
      else if (this.view === 'infrastructure') {
        const table = this.root.querySelector<HTMLElement>('#route-availability');
        if (table) {
          const restore = rememberClusterReading(this.q('#page-view'));
          this.renderRouteAvailability(table);
          restore();
        }
        for (const pool of this.root.querySelectorAll<HTMLElement>('[data-resource-group]')) {
          const group = this.data.resourceGroups.find(item => item.id === pool.dataset.resourceGroup), usage = pool.querySelector('.pool-usage');
          if (group && usage) usage.textContent = this.t`${this.data.resourceUsage[group.id] ?? 0}/${group.capacity} slot occupati`;
        }
      }
      this.modelPickerRender?.();
      if (event.type === 'routing.updated') this.updateComposer();
      else {
        const intent = this.requestIntent();
        const guide = this.q<HTMLSelectElement>('#mode-select').value === 'steer' && intent.kind !== 'service';
        this.updateSendControls(this.q<HTMLTextAreaElement>('#message-input'), intent, guide);
      }
      return;
    }
    if (!event.runId || event.runId === this.currentRun?.id || event.runId === this.activeMission?.id || event.runId === this.openChat?.id) {
      if (event.type.endsWith('.delta')) this.pulseActivity(event.type === 'message.delta' ? 'orchestrator' : 'models');
      else if (event.type.startsWith('context.') || event.type.startsWith('memory.')) this.pulseActivity('knowledge');
      else if (event.type.startsWith('route.')) this.pulseActivity('models');
      else if (event.type.startsWith('tool.')) this.pulseActivity('team');
      else if (event.type === 'evidence.created') this.pulseActivity('evidence');
    }
    if (!event.type.endsWith('.delta')) { this.events.push(event); if (this.events.length > 300) this.events.splice(0, this.events.length - 300); }
    if (event.type === 'message.delta' && event.data && this.data) {
      const result = this.liveAnswers.receive(this.data, event);
      if (event.runId && this.outgoing?.run?.id === event.runId && (!result || result === 'refresh'))
        this.paintStream('outgoing');
      if (result === 'refresh') {
        const id = event.data.messageId, epoch = this.identityEpoch;
        if (this.loading && typeof id === 'string') {
          void this.loading.then(() => {
            if (epoch === this.identityEpoch && this.liveAnswers.pending(id)) this.scheduleRefresh();
          }, () => {});
        } else this.scheduleRefresh();
      } else if (result?.chatId === this.conversationId) this.paintStream(result.textOnly ? result.message : 'full');
    } else if (event.type === 'task.reasoning_started' && event.runId && event.taskId &&
      this.conversation?.messages.some(message => message.runId === event.runId && message.status === 'streaming') &&
      this.data?.runs.find(run => run.id === event.runId)?.tasks.some(task => task.id === event.taskId)) {
      this.paintStream('full');
    } else if (event.runId && (event.runId === this.openChat?.id || event.runId === this.activeMission?.id) &&
      (event.type === 'task.summary_updated' || event.type === 'tool.started' || event.type === 'tool.completed' || event.type === 'operation.updated' ||
       event.type === 'evidence.created' || event.type === 'approval.created' || event.type === 'approval.decided' ||
       event.type === 'approval.expired' || (event.type === 'task.status' && typeof event.data?.name === 'string'))) {
      // Short calls may finish inside the usual 250 ms coalescing window.
      // Refresh the visible turn on the next tick, without guessing its
      // state from SSE text or issuing a request per parallel action.
      this.scheduleRefresh(true);
    } else if (event.type === 'run.updated' && event.runId && event.runId === this.openChat?.id &&
      typeof event.data?.status === 'string' && closedRunStatuses.has(event.data.status)) {
      this.scheduleRefresh(true);
    } else if (event.type === 'task.delta' && event.taskId && typeof event.data?.delta === 'string') {
      const progress = this.taskProgress.get(event.taskId) ?? { text: '', cursor: 0, incomplete: false };
      const offset = typeof event.data.offset === 'number' ? event.data.offset : progress.cursor;
      const delta = event.data.delta;
      if (offset > progress.cursor) { progress.incomplete = true; progress.cursor = offset; }
      if (offset + delta.length > progress.cursor) { progress.text += delta.slice(Math.max(0, progress.cursor - offset)); progress.cursor = offset + delta.length; }
      this.taskProgress.set(event.taskId, progress);
      if (this.taskId === event.taskId) this.paintStream();
    } else this.scheduleRefresh();
    if (this.taskId && this.taskTab === 'events') this.renderTaskDetail();
  }

  private render(): void {
    if (!this.data) return;
    const isGuest = this.data.user.id === 'guest';
    this.root.dataset.guest = String(isGuest);
    const preview = this.q('#preview-location');
    preview.hidden = !this.data.demo;
    if (this.data.demo) {
      preview.replaceChildren(this.el('strong','',this.t('Ambiente di collaudo')), this.el('span','',this.t('Questo catalogo usa dati di prova.')));
      if (this.data.teamControlUrl) {
        const url = new URL(this.data.teamControlUrl);
        if (['https:', 'http:'].includes(url.protocol)) {
          url.hash = 'view=models';
          const link = this.el('a','',this.t('Apri i modelli del team')); link.href=url.href; link.target='_blank'; link.rel='noopener noreferrer'; preview.append(link);
        }
      }
    }
    const guestBtn = this.q<HTMLButtonElement>('#guest-login-btn');
    if (guestBtn) guestBtn.hidden = !isGuest;
    this.renderWorkingFolderTrigger(isGuest);
    this.workingFolderPickerRender?.();
    const manageWorkspace = this.q<HTMLButtonElement>('#manage-workspace');
    const needsFolder = !!this.project && !this.project.targetId;
    const linkedFolder = !!(this.project?.targetId || this.project?.serverId || this.project?.editorFolder);
    const openInEditor = linkedFolder && this.api.native && !!this.api.openProjectFolder && this.canWrite;
    const registeredPicker = this.canBindDefaultFolder(this.project) && this.data.workbenchFeatures?.serverExplorer;
    manageWorkspace.hidden = !this.project || (linkedFolder ? !openInEditor && !(this.project.targetId && this.operator && this.managesProject)
      : !(this.localFolderPicker && this.canWrite) && !(needsFolder && this.canBindDefaultFolder(this.project)));
    manageWorkspace.querySelector('span')!.textContent = this.t(openInEditor ? 'Apri cartella in VS Code' : linkedFolder ? 'Configura workspace e verifiche'
      : needsFolder && (registeredPicker || !this.localFolderPicker) ? 'Collega una cartella' : 'Cartella in Explorer');
    this.q<HTMLButtonElement>('#new-project').disabled = !this.canWrite;
    if (this.serverConversationMode()) manageWorkspace.hidden = true;
    this.q('#project-settings').hidden = !this.managesProject || this.serverConversationMode();
    this.q('#folder-management').hidden = !this.managesProject || this.serverConversationMode();
    this.q('#folder-visibility').hidden = this.serverConversationMode() || !this.data.projectVisibility || this.project?.ownerId !== this.data.user.id;
    const people = this.q('#add-developer');
    people.hidden = this.serverConversationMode() || !this.project || !this.data.workbenchFeatures?.projectDevelopers;
    people.lastChild!.textContent = this.t(this.managesProject ? 'Gestisci sviluppatori' : 'Team della cartella');
    this.updateNewConversationButtons();
    for (const view of ['knowledge', 'releases'] as const) {
      const nav = this.q(`#folder-options [data-view="${view}"]`); nav.querySelector('.dot-badge')?.remove();
      if (this.serverConversationMode()) continue;
      const count = this.pendingToolItems(view);
      if (count) { const badge = this.el('span', 'dot-badge', String(count)); badge.setAttribute('aria-label', this.t`${count} elementi in attesa`); nav.append(badge); }
    }
    this.syncView();
    this.renderConnection(); this.recordTelemetry(); this.renderHistory(); this.renderTeam(); this.renderActivity(); this.updateComposer(); this.renderAttachments(); this.renderMessages();
    this.renderPage(); this.modelPickerRender?.(); this.updateWorkbench();
    this.scrollOpenedThread(this.q('#messages'));
    this.syncEditorWorkspace();
  }

  private syncEditorWorkspace(): void {
    if (!this.editorWorkspaceEnabled || !this.data || this.data.user.id === 'guest') return;
    const key = JSON.stringify([this.host?.machine, this.host?.folders, this.host?.activeFolder, this.host?.trusted,
      this.data.executionContexts?.map(context => [context.projectId, context.target?.id, context.directory])]);
    if (key === this.editorLookup?.key) return;
    const lookup: NonNullable<typeof this.editorLookup> = { key, pending: true };
    this.editorLookup = lookup;
    if (this.host?.trusted === false) { lookup.pending = false; this.updateComposer(); return; }
    void this.api.request<EditorWorkspaceContext>('POST', '/api/workbench/editor', { editor: null }).then(result => {
      if (this.disposed || this.editorLookup !== lookup) return;
      lookup.projectId = result.projectId;
    }).catch(() => {}).finally(() => {
      if (this.disposed || this.editorLookup !== lookup) return;
      lookup.pending = false;
      this.renderHome();
      this.workingFolderPickerRender?.();
      this.updateComposer(); this.modelPickerRender?.();
      if (this.view === 'workspace') this.renderPage();
    });
  }

  private selectProject(projectId: string, chooseConversation: boolean): void {
    if (!this.data?.projects.some(project => project.id === projectId)) return;
    if (projectId !== this.projectId) this.conversationScope = 'mine';
    if (!this.choosingHome) this.projectSelections.set(this.projectId, { conversationId: this.conversationId, runId: this.runId, taskId: this.taskId });
    this.clearTeamJourney(); this.saveDraft(); this.leaveModelShortcut(); this.projectId = projectId;
    const remembered = this.projectSelections.get(projectId);
    this.conversationId = remembered?.conversationId ?? ''; this.runId = remembered?.runId ?? ''; this.taskId = remembered?.taskId ?? ''; this.journeyEventId = undefined;
    this.searchQuery = ''; this.searchResults = undefined;
    for (const search of this.root.querySelectorAll<HTMLInputElement>('#history-search, #home-history-search')) search.value = '';
    if (chooseConversation) this.homePhase = 'conversation';
    this.chooseConversation();
    if (chooseConversation) {
      this.restoreDraft(false); this.setView('control', false, false);
      this.win.history.replaceState(this.win.history.state, '', '#' + new URLSearchParams({view:'home',project:projectId}));
    }
    else {
      this.restoreDraft();
      if (this.view === 'journey' && this.data.workbenchFeatures?.projectJourney) this.openProjectJourney();
      else this.win.history.replaceState(this.win.history.state, '', '#' + new URLSearchParams({ project: projectId, view: this.view }));
    }
    this.savePosition(); this.render(); this.loadJournalIfVisible();
    if (chooseConversation) this.q('#native-start-title').focus({ preventScroll: true });
  }

  private visibleProjectChoices(): Project[] {
    return (this.data?.projects ?? []).filter(project => !this.personalView ||
      this.personalView.projectIds.includes(project.id) || project.id === this.projectId);
  }

  private renderWorkingFolderTrigger(isGuest = false): void {
    const trigger = this.q<HTMLButtonElement>('#project-select');
    const info = this.q<HTMLButtonElement>('#working-folder-info');
    if (this.serverConversationMode() && !isGuest) {
      const entries = this.serverEntries(), active = this.activeServerEntry(entries);
      const label = active?.label ?? this.t('Scegli un server');
      trigger.dataset.serverId = active?.id ?? ''; delete trigger.dataset.projectId;
      trigger.disabled = !entries.some(entry => entry.canOpen);
      trigger.setAttribute('aria-label', active ? this.t('Cambia server') + ' · ' + label : label);
      trigger.replaceChildren(this.el('span','truncate',label),this.icon('down'));
      info.hidden = true;
      return;
    }
    const project = this.project;
    const hasChoices = !!(this.visibleProjectChoices().length || this.serverChoices().length);
    const label = this.t(isGuest ? 'Modalità ospite' : !hasChoices && this.canWrite
      ? 'Nuovo progetto' : 'Scegli un server');
    trigger.dataset.projectId = project?.id ?? '';
    trigger.disabled = !hasChoices && !this.canWrite;
    trigger.setAttribute('aria-label', project ? `${this.t('Progetto attivo')} · ${project.name}` : label);
    trigger.replaceChildren(this.el('span', 'truncate', project?.name ?? label), this.icon(hasChoices ? 'down' : 'plus'));
    info.hidden = !project;
    if (project) info.setAttribute('aria-label', this.workingFolderInfoLabel(project));
    else info.removeAttribute('aria-label');
  }

  private bindWorkingFolderPicker(): void {
    const trigger = this.q<HTMLButtonElement>('#project-select');
    const panel = this.q('#working-folder-picker');
    const picker = panel.parentElement!;
    const info = this.q<HTMLButtonElement>('#working-folder-info');
    info.append(this.icon('info'));
    info.addEventListener('click', () => { if (this.project) this.workingFolderDetails(this.project); });
    trigger.addEventListener('click', () => {
      if (panel.hidden) this.openWorkingFolderPicker();
      else this.closeWorkingFolderPicker(true);
    });
    trigger.addEventListener('contextmenu', event => {
      if (!this.workbench.openServerQuickActions(trigger, event.clientX, event.clientY)) return;
      event.preventDefault();
      event.stopPropagation();
      this.closeWorkingFolderPicker(false);
    });
    trigger.addEventListener('keydown', event => {
      if ((event.key !== 'F10' || !event.shiftKey) && event.key !== 'ContextMenu') return;
      if (!this.workbench.openServerQuickActions(trigger)) return;
      event.preventDefault();
      event.stopPropagation();
      this.closeWorkingFolderPicker(false);
    });
    picker.addEventListener('keydown', event => {
      const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button[data-start-server]:enabled,button[data-start-project],button[data-create-on-server]')];
      if (event.key === 'Escape' && !panel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        this.closeWorkingFolderPicker(true);
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        if (panel.hidden) {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          this.openWorkingFolderPicker();
          return;
        }
        event.preventDefault();
        const index = buttons.findIndex(button => button===this.document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : event.key === 'ArrowDown' ? Math.min(index + 1, buttons.length - 1) : index > 0 ? index - 1 : 0;
        buttons[next]?.focus();
      }
    });
    const closeOutside = (event: Event) => {
      const target = event.target as Element | null;
      if (!panel.hidden && !picker.contains(target) && !target?.closest?.('.record-details-dialog[open]')) this.closeWorkingFolderPicker();
    };
    for (const type of ['pointerdown', 'focusin'] as const) {
      this.document.addEventListener(type, closeOutside);
      this.disposers.push(() => this.document.removeEventListener(type, closeOutside));
    }
  }

  private closeWorkingFolderPicker(restoreFocus = false): void {
    const panel = this.q('#working-folder-picker');
    panel.hidden = true;
    panel.replaceChildren();
    this.workingFolderPickerRender = undefined;
    const trigger = this.q('#project-select');
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  private openWorkingFolderPicker(): void {
    if (this.serverConversationMode()) {
      const panel = this.q('#working-folder-picker');
      panel.hidden = false; this.q('#project-select').setAttribute('aria-expanded','true');
      let lastKey = '';
      this.workingFolderPickerRender = () => {
        const entries = this.serverEntries(), active = this.activeServerEntry(entries);
        const pc = this.thisPcEntry(entries);
        const key = JSON.stringify([entries,active?.id,this.english,pc?.id,this.desktopChoice?.path]);
        if (key === lastKey) return;
        const focused = this.document.activeElement as HTMLElement | null;
        const refocus = !lastKey || panel.contains(focused);
        lastKey = key;
        if (pc) {
          panel.replaceChildren(this.desktopSection(pc));
          if (entries.length > 1) panel.append(this.el('h3','server-picker-heading',this.english ? 'Servers' : 'Server'),
            this.serverDirectory(entries.filter(entry => entry !== pc)));
        } else panel.replaceChildren(this.serverDirectory(entries));
        if (refocus) {
          const buttons = [...panel.querySelectorAll<HTMLButtonElement>('[data-start-server]:enabled')];
          (buttons.find(button => button.dataset.startServer === focused?.dataset.startServer) ??
            buttons.find(button => button.hasAttribute('aria-current')) ?? buttons[0])?.focus();
        }
      };
      this.workingFolderPickerRender();
      return;
    }
    if (!this.visibleProjectChoices().length && !this.serverChoices().length) { if (this.canWrite) this.projectDialog(); return; }
    const panel = this.q('#working-folder-picker');
    panel.hidden = false;
    this.q('#project-select').setAttribute('aria-expanded', 'true');
    let lastKey = '';
    const render = () => {
      const projects = this.visibleProjectChoices();
      if (!projects.length && !this.serverChoices().length) { this.closeWorkingFolderPicker(true); return; }
      const key = JSON.stringify([this.projectId, this.document.documentElement.lang, this.serverChoices(), projects.map(project => this.workingFolderSnapshot(project))]);
      if (key === lastKey) return;
      const focused = this.document.activeElement as HTMLElement | null;
      const focusId = focused?.dataset.startProject;
      const detailsId = focused?.dataset.folderDetails;
      const restoreFocus = !lastKey || !!focusId || !!detailsId;
      lastKey = key;
      const choices = this.workingFolderChoices(projects, id => {
        this.closeWorkingFolderPicker(true);
        if (this.choosingHome || id !== this.projectId) this.selectProject(id, this.choosingHome);
      }, 'picker');
      panel.replaceChildren(choices);
      if (restoreFocus) {
        const buttons = [...choices.querySelectorAll<HTMLButtonElement>('button[data-start-project]')];
        const details = detailsId ? [...choices.querySelectorAll<HTMLButtonElement>('[data-folder-details]')]
          .find(button => button.dataset.folderDetails === detailsId) : undefined;
        (details ?? buttons.find(button => button.dataset.startProject === focusId)
          ?? buttons.find(button => button.hasAttribute('aria-current')) ?? buttons[0] ?? choices.querySelector<HTMLButtonElement>('[data-create-on-server]'))?.focus();
      }
    };
    this.workingFolderPickerRender = render;
    render();
  }

  private workingFolderSnapshot(project: Project): unknown[] {
    const location = this.workspaceLocation(project);
    return [project.id, project.name, project.serverId, location.machine, location.server, location.path];
  }

  private workingFolderChoices(projects: readonly Project[], select: (id: string) => void, surface: 'home' | 'picker'): HTMLElement {
    const choices = this.el('div', 'working-folder-choices');
    const groups = new Map<string, HTMLUListElement>();
    for (const machine of this.serverGroups()) {
      const group = this.el('section','working-folder-choice-group server-group');
      const preferred = machine.roots.find(root => root.canBind) ?? machine.roots[0]!;
      group.dataset.machineKey = machine.key;
      group.dataset.serverId = preferred.id;
      const header = this.el('div','server-group-header'), identity = this.el('div','server-group-identity');
      const heading = this.el('h3', '', machine.label);
      heading.id = surface+'-server-'+groups.size;
      identity.append(heading);
      if (preferred.path) {
        const path = this.el('code','server-root-path',preferred.path); path.title = preferred.path; identity.append(path);
      }
      if (!preferred.canBind) identity.append(this.el('span','fine-print',preferred.status));
      header.append(this.icon(preferred.id === 'desktop' ? 'remote' : 'server'),identity);
      if (preferred.canBind && this.canWrite) {
        const label = this.t('Nuovo progetto') + ' · ' + machine.label;
        const add = this.button(this.t('Nuovo progetto'), () => {
          if (surface === 'picker') this.closeWorkingFolderPicker();
          this.createServerProject(preferred.id);
        },{className:'button subtle server-group-create',icon:'plus',title:label});
        add.dataset.createOnServer = preferred.id;
        add.setAttribute('aria-label',label);
        header.append(add);
      }
      group.setAttribute('aria-labelledby',heading.id);
      const list = this.el('ul','working-folder-choice-list');
      group.append(header,list);
      for (const root of machine.roots) groups.set(root.id,list);
      choices.append(group);
    }
    for (const project of projects) {
      const location = this.workspaceLocation(project);
      const selectedServer = project.serverId ?? (project.editorFolder?.device && project.editorFolder.device === this.host?.localDevice ? 'desktop' :
        this.linkedServer(project)?.id);
      const legacyGroup = 'project-location:'+(selectedServer ?? location.machine);
      let list = selectedServer && groups.get(selectedServer) || groups.get(legacyGroup);
      if (!list) {
        const group = this.el('section', 'working-folder-choice-group');
        const heading = this.el('h3');
        const icon = location.kind === 'editor' ? 'remote' : location.kind ? 'server' : 'folder';
        heading.append(this.icon(icon), this.el('span', '', location.server));
        heading.id = `${surface}-folder-group-${groups.size}`;
        group.setAttribute('aria-labelledby', heading.id);
        list = this.el('ul', 'working-folder-choice-list');
        group.append(heading, list);
        groups.set(legacyGroup, list);
        choices.append(group);
      }
      const row = this.el('li', 'record-row');
      const open = this.button('', () => select(project.id), { className: 'button working-folder-choice' });
      open.dataset.startProject = project.id;
      if (project.id === this.projectId) open.setAttribute('aria-current', 'true');
      open.append(this.el('span', 'truncate', project.name));
      if (selectedServer && location.path) {
        row.dataset.serverId = selectedServer;
        open.append(this.el('code','project-location-path',location.path));
      }
      row.append(open, this.workingFolderInfo(project));
      list.append(row);
    }
    return choices;
  }

  private workingFolderInfoLabel(project: Project): string {
    return `${this.t('Dettagli del progetto')} · ${project.name}`;
  }

  private workingFolderInfo(project: Project): HTMLButtonElement {
    const button = this.el('button', 'record-info-button');
    button.type = 'button';
    button.append(this.icon('info'));
    button.addEventListener('click', () => {
      const current = this.data?.projects.find(item => item.id === project.id);
      if (current) this.workingFolderDetails(current);
    });
    button.dataset.folderDetails = project.id;
    button.setAttribute('aria-label', this.workingFolderInfoLabel(project));
    button.setAttribute('aria-haspopup', 'dialog');
    return button;
  }

  private workingFolderCreator(project: Project): string | undefined {
    const user = this.data?.user;
    if (user?.id === project.ownerId) return user.name;
    const workspace = this.data?.workspaces?.find(item => item.ownerId === project.ownerId && item.projectIds.includes(project.id));
    const name = workspace?.ownerName;
    return name && name !== project.ownerId ? name : undefined;
  }

  private workingFolderDetails(project: Project): void {
    const location = this.workspaceLocation(project);
    const dialog = this.recordDetails(project.name, this.t('Dettagli del progetto'), [
      [this.t('Macchina'), location.server, 'working-folder-server'],
      [this.english ? 'Path' : 'Percorso', location.path ? this.el('code', '', location.path) : '—', 'working-folder-path'],
      [this.t('Creatore'), this.workingFolderCreator(project) ?? '—', 'working-folder-creator'],
      [this.t('Visibilità'), project.visibility ? this.t(project.visibility === 'team' ? 'Team' : 'Privato') : '—', 'working-folder-visibility'],
    ], project.id === this.editorLookup?.projectId ? this.t('Cartella aperta nell’editor') : undefined);
    dialog.dataset.managedProject = project.id;
  }

  private async openEditorProject(): Promise<void> {
    if (this.serverConversationMode() && this.serverEntry('desktop')?.canOpen) { this.enterDesktop(); return; }
    const epoch = this.identityEpoch;
    const { dialog, body } = this.modal(this.t(this.serverConversationMode() ? 'Server di questa finestra' : 'Progetto per questa finestra'), '');
    const current = () => !this.disposed && epoch === this.identityEpoch && dialog.open;
    try {
      const waiting = this.el('p','fine-print',this.t(this.serverConversationMode() ? 'Cerco il server associato…' : 'Cerco il progetto associato…'));
      waiting.setAttribute('role', 'status'); body.append(waiting);
      const found = await this.api.request<EditorWorkspaceContext>('POST', '/api/workbench/editor', { editor: null, discover: true });
      if (!current()) return;
      if (this.serverConversationMode()) {
        const id = found.binding?.serverId ?? this.serverIdForProject(this.data?.projects.find(project => project.id === found.projectId));
        if (found.binding && found.editor?.machineIdentity === this.host?.editorMachineIdentity &&
            found.binding.path === this.editorHostFolder()?.path) {
          this.remoteBinding = found.binding;
          this.remoteRootChoice = undefined;
        }
        dialog.close();
        if (id && this.serverEntry(id)?.canOpen) this.selectHomeServer(id); else this.openHome();
        return;
      }
      if (found.projectId) { dialog.close(); this.selectProject(found.projectId, true); return; }
      if (this.data?.registeredServers) {
        const requested = this.serverChoices().some(root=>root.id==='desktop') ? 'desktop' : found.binding?.serverId;
        if (requested) { dialog.close(); this.createServerProject(requested); }
        else {
          body.replaceChildren(this.el('p','fine-print',this.t('Nessun server registrato corrisponde alla cartella aperta.')),
            this.button(this.t('Scegli un server'),()=>{ dialog.close(); this.openHome(); },{className:'button'}));
        }
        return;
      }
      body.replaceChildren();
      const location = found.editor?.path ?? this.host?.activeFolder ?? this.host?.folders?.[0]?.path;
      if (location) body.append(this.el('code', 'native-binding-path', location));
      const form = this.el('form');
      const name = this.input('text', location?.split('/').filter(Boolean).at(-1)?.slice(0,100) ?? '');
      name.required = true; name.maxLength = 100;
      const submit = this.el('button', 'button primary full', this.t('Crea progetto')); submit.type = 'submit';
      const error = this.el('p','form-error'); error.hidden = true;
      let saved: Project | undefined;
      form.append(this.field(this.t('Nome in YED1Z'), name), error, submit);
      body.append(form); name.focus();
      const observed = found.editor;
      const binding = this.operator && observed ? found.binding : undefined;
      form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => {
        if (!name.value.trim()) throw new Error(this.t('Inserisci il nome del progetto.'));
        if (!current()) return;
        const checkFolder = async () => {
          const folder = await this.api.editorFolder?.(false);
          if (!current() || !folder || folder.path !== observed?.path || folder.machineIdentity !== observed.machineIdentity)
            throw new Error(this.english ? 'The open folder changed. Reopen this action from the current folder.' : 'La cartella aperta è cambiata. Ripeti l’azione dalla cartella corrente.');
        };
        if (binding) await checkFolder();
        saved ??= await this.api.request<Project>('POST', '/api/projects', {name: name.value.trim()});
        name.disabled = true;
        if (binding) {
          const base = `/api/projects/${encodeURIComponent(saved.id)}/workspace`;
          await checkFolder();
          const preview = await this.api.request<WorkspaceBindingPreview>('POST', base + '/preview',
            { serverId: binding.serverId, path: binding.path, editor: observed });
          await checkFolder();
          saved = await this.api.request<Project>('POST', base + '/bind', { previewId: preview.id });
        }
        await this.loading;
        await this.refresh();
        if (current()) { dialog.close(); this.selectProject(saved.id, true); }
      }); });
    } catch (error) {
      if (current()) body.replaceChildren(this.el('p','form-error',this.errorMessage(error)));
    }
  }

  private renderConnection(): void {
    const target = this.q('#connection-state');
    const interrupted = this.data && !this.data.demo && (this.connected === false || this.refreshFailures > 0);
    target.hidden = !interrupted;
    const label = interrupted ? this.t('Riconnessione…') : '';
    if (target.textContent !== label) target.textContent = label;
  }

  private recordTelemetry(): void {
    for (const sample of this.data?.telemetry ?? []) {
      const observedAt = sample.metricObservedAt?.gpuPercent ?? sample.observedAt;
      const gpuPercent = sample.gpuPercent;
      if (sample.status !== 'online' || sample.quality !== 'measured' || !observedAt ||
          typeof gpuPercent !== 'number' || !Number.isFinite(gpuPercent)) continue;
      const history = this.telemetryHistory.get(sample.nodeId) ?? [];
      const previous = history.at(-1);
      if (previous && Date.parse(previous.observedAt) >= Date.parse(observedAt)) continue;
      history.push({ observedAt, gpuPercent });
      if (history.length > 60) history.shift();
      this.telemetryHistory.set(sample.nodeId, history);
    }
  }

  private get historySearch(): HTMLInputElement {
    return this.root.querySelector<HTMLInputElement>('#home-history-search') ?? this.q('#history-search');
  }

  private get threadServerId(): string {
    if (!this.serverConversationMode()) return '';
    return this.choosingHome ? this.homeServerId : this.serverIdForConversation(this.conversation) || this.serverIdForProject(this.project);
  }

  private get threadPageKey(): string { return this.historyPageKey(this.conversationScope); }

  private historyPageKey(scope:ConversationScope): string {
    const serverId = this.threadServerId;
    return [serverId ? 'server:' + serverId : this.projectId,scope,this.historySearch.value.trim(),
      this.historyArchived ? 'archive' : 'active',serverId === 'desktop' ? this.historyDevice : ''].join('\0');
  }

  private historyScopes(id: string): HTMLElement {
    const scopes = this.el('div', 'history-scopes');
    scopes.id = id;
    scopes.setAttribute('role', 'group');
    for (const scope of ['mine', 'team'] as const) {
      const option = this.button('', () => {
        if (scope === this.conversationScope) return;
        this.conversationScope = scope;
        clearTimeout(this.threadSearchTimer);
        this.renderHistory();
      }, { className: 'button subtle', icon: scope === 'mine' ? 'person' : 'people' });
      option.dataset.historyScope = scope;
      option.append(this.el('span'));
      scopes.append(option);
    }
    const archive = this.button('', () => {
      this.historyArchived = !this.historyArchived;
      clearTimeout(this.threadSearchTimer);
      for (const input of this.root.querySelectorAll<HTMLInputElement>('#home-history-search,#history-search')) input.value = '';
      this.renderHistory();
    }, {className:'button subtle history-archive',icon:'archive'});
    archive.id = id.replace('-scopes','-archive');
    archive.hidden = true;
    archive.setAttribute('aria-controls',id.replace('-scopes',''));
    archive.append(this.el('span'));
    scopes.append(archive);
    return scopes;
  }

  private async personalViewsDialog(): Promise<void> {
    if (this.serverConversationMode()) { this.openHome(); return; }
    const { dialog, body } = this.modal(this.t('Viste personali'));
    const status = this.el('p', 'fine-print', this.t('Caricamento…'));
    status.setAttribute('role', 'status');
    const list = this.el('div', 'personal-views-list');
    let views: PersonalView[] = [];
    const changed = (saved: PersonalView | undefined, previousId?: string) => {
      const others = views.filter(item => item.id !== previousId);
      renderViews(saved ? [saved, ...others] : others);
      if (previousId && this.personalView?.id === previousId) {
        this.personalView = saved;
        this.render();
      }
    };
    const renderViews = (items: PersonalView[]) => {
      if (!dialog.open) return;
      views = items;
      status.textContent = views.length ? '' : this.t('Raggruppa i progetti che usi insieme.');
      status.hidden = Boolean(views.length);
      list.replaceChildren();
      for (const view of views) {
        const row = this.el('div', 'personal-view-row');
        const open = this.button(view.name, () => {
          this.personalView = view;
          this.conversationScope = 'mine';
          dialog.close();
          this.openHome();
        }, { icon: 'layers' });
        const count = view.projectIds.length;
        const folders = count === 1 ? this.t('1 cartella') : this.t`${count} cartelle`;
        open.append(this.el('small', 'fine-print', folders));
        const edit = this.button('', () => this.editPersonalView(changed, view), {
          className: 'icon-button', icon: 'edit', title: this.t`Modifica vista «${view.name}»`,
        });
        row.append(open, edit);
        list.append(row);
      }
    };
    const create = this.button(this.t('Nuova vista'), () => this.editPersonalView(changed), {
      className: 'button primary full', icon: 'plus', disabled: true,
    });
    body.append(status, list, create);
    try {
      renderViews(await this.api.request<PersonalView[]>('GET', '/api/me/views'));
      create.disabled = !this.data?.projects.length;
    }
    catch (error) {
      if (!dialog.open) return;
      status.setAttribute('role', 'alert');
      status.textContent = this.errorMessage(error);
    }
  }

  private editPersonalView(changed: (saved: PersonalView | undefined, previousId?: string) => void, view?: PersonalView): void {
    const { dialog, body } = this.modal(this.t(view ? 'Modifica vista' : 'Nuova vista'));
    const form = this.el('form');
    const name = this.input('text', view?.name ?? '');
    name.maxLength = 64;
    name.required = true;
    const folders = this.el('fieldset', 'choice-panel personal-view-folders');
    folders.append(this.el('legend', '', this.t('Cartelle incluse')));
    const initial = new Set(view?.projectIds ?? (this.project ? [this.project.id] : []));
    for (const project of this.data?.projects ?? []) {
      const option = this.input('checkbox', project.id);
      option.checked = initial.has(project.id);
      option.setAttribute('aria-label', project.name);
      const label = this.el('label');
      label.append(option, this.el('span', 'truncate', project.name));
      const row = this.el('div', 'record-row');
      row.append(label, this.workingFolderInfo(project));
      folders.append(row);
    }
    const error = this.el('p', 'form-error');
    error.hidden = true;
    const actions = this.el('div', 'personal-view-actions');
    const save = this.el('button', 'button primary full', this.t('Salva vista'));
    const selected = () => [...folders.querySelectorAll<HTMLInputElement>('input:checked')].map(input => input.value);
    const sync = () => { save.disabled = !name.value.trim() || !selected().length; };
    const finish = (saved?: PersonalView) => {
      if (!dialog.open) return;
      changed(saved, view?.id);
      dialog.close();
    };
    save.type = 'submit';
    actions.append(save);
    if (view) {
      const remove = this.button(this.t('Elimina vista'), () => this.formAction(remove, error, async () => {
        await this.api.request('DELETE', '/api/me/views/' + encodeURIComponent(view.id));
        finish();
      }), { className: 'button', icon: 'trash' });
      actions.prepend(remove);
    }
    form.append(this.field(this.t('Nome della vista'), name), folders, error, actions);
    form.addEventListener('input', sync);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (save.disabled) return;
      void this.formAction(save, error, async () => {
        const saved = await this.api.request<PersonalView>('POST', '/api/me/views', { id: view?.id, name: name.value, projectIds: selected() });
        finish(saved);
      });
    });
    sync();
    body.append(form);
    name.focus();
  }

  private conversationAuthor(chat: Conversation): string {
    return chat.ownerLabel || (chat.ownerId === this.data?.user.id ? this.data.user.name :
      this.serverConversationMode() ? this.t('Membro del team') : this.english ? 'Project member' : 'Membro del progetto');
  }

  private conversationVisibilityLabel(chat: Conversation): string {
    if (chat.visibility === 'project') return this.serverConversationMode() ? this.t('Condivisa con il team') : this.english ? 'Shared with the project' : 'Condivisa col progetto';
    return this.english ? 'Private' : 'Privata';
  }

  /** Resolve the recorded machine only. Opening an archive never binds a workspace. */
  private historyMachine(chat: Conversation): string {
    const project = this.data?.projects.find(item => item.id === chat.projectId);
    const id = chat.serverId ?? chat.serverScope?.serverId ?? project?.serverId;
    if (project?.serverConversationHome && project.serverId === id && this.archiveServer(project)) return project.name;
    const registration = id ? this.data?.registeredServers?.find(server => server.id === id) : this.linkedServer(project);
    if (registration) return this.serverLabels.registration(registration.id) ?? registration.label;
    if (project?.serverConversationHome && project.serverId && project.serverId === id) return project.name;
    if (!id && project?.editorFolder && !project.targetId) return this.serverLabels.editorLabel(project.editorFolder);
    const target = chat.serverScope?.targetId ?? project?.targetId;
    if (target) {
      const name = this.serverLabels.target(target) ?? this.data?.targets.find(item => item.id === target)?.label;
      if (name) return name;
    }
    if (id || target) return this.english ? 'Server unavailable' : 'Server non disponibile';
    return this.english ? 'No linked server' : 'Nessun server associato';
  }

  private conversationDetails(chat: Conversation): void {
    const dialog = this.recordDetails(shortConversationTitle(chat.title), this.t('Dettagli della conversazione'), [
      [this.t('Server'), this.historyMachine(chat), undefined, 'server'],
      [this.t('Autore'), this.conversationAuthor(chat), undefined, 'person'],
      [this.t('Visibilità'), this.conversationVisibilityLabel(chat), undefined, 'eye'],
      [this.t('Ultimo aggiornamento'), this.dateTime(chat.updatedAt), undefined, 'clock'],
    ]);
    dialog.classList.add('conversation-details-dialog');
    dialog.querySelector('h2')!.prepend(this.icon('conversations'));
    dialog.dataset.managedConversation = chat.id;
  }

  private bindHistorySearch(input: HTMLInputElement): void {
    input.addEventListener('input', () => {
      for (const search of this.root.querySelectorAll<HTMLInputElement>('#history-search, #home-history-search')) {
        if (search !== input) search.value = input.value;
      }
      clearTimeout(this.threadSearchTimer); this.renderHistory(false);
      this.threadSearchTimer = setTimeout(() => { if (input.isConnected) void this.loadConversationPage(false, true); }, 240);
    });
  }

  private loadEarlierConversations(): void {
    if (this.threadServerId || this.api.windowedHistory && this.data?.workbenchFeatures?.conversationPaging && this.conversationPagingAvailable) void this.loadConversationPage(true);
    else { this.threadLimit = Math.min(250, this.threadLimit + 24); void this.refreshThreads(); }
  }

  private updateThreadPagesForCreation(chat: Conversation, userId = this.data?.user.id): void {
    const projectKey = chat.projectId + '\0';
    const serverId = this.serverIdForConversation(chat);
    const serverIds = this.serverConversationMode() && this.serverEntries().find(entry => entry.ids.includes(serverId))?.ids;
    for (const [key, page] of this.conversationPages) {
      if (!key.startsWith(projectKey) && !(serverIds && serverIds.some(id => key.startsWith('server:' + id + '\0')))) continue;
      const [, scope, search, section] = key.split('\0');
      if (section === 'archive') continue;
      if (scope === 'mine' ? chat.ownerId !== userId : chat.visibility !== 'project') continue;
      if (search || page.loading) {
        // Search includes message text on the server. Re-query when this filter is shown.
        this.conversationPages.delete(key);
      } else if (!page.items.some(item => item.id === chat.id)) {
        page.items.unshift(chat);
        page.total++;
      }
    }
  }

  private async loadConversationPage(append = false, refresh = false, scope=this.conversationScope): Promise<void> {
    const serverId = this.threadServerId;
    if (!serverId && this.serverConversationMode()) return;
    if (!this.data || this.data.user.id === 'guest' || !serverId && (!this.projectId || !this.api.windowedHistory || !this.data.workbenchFeatures?.conversationPaging || !this.conversationPagingAvailable)) return;
    const key = this.historyPageKey(scope), projectId = this.projectId, query = this.historySearch.value.trim();
    let page = this.conversationPages.get(key);
    if (page?.loading) return page.ready;
    if ((!append && page && !refresh) || (append && page && !page.nextCursor && !page.error)) return;
    page ??= { items: [], nextCursor: null, total: 0, loading: false };
    this.conversationPages.set(key, page); page.loading = true; page.error = undefined;
    let done!: () => void;
    page.ready=new Promise<void>(resolve=>{ done=resolve; });
    const epoch = this.identityEpoch, params = new URLSearchParams({limit:'24',scope});
    if (!serverId) params.set('projectId',projectId);
    if (serverId === 'desktop' && this.historyDevice) params.set('device',this.historyDevice);
    const archived = !!serverId && this.historyArchived;
    if (archived) params.set('archived','1');
    if (query) params.set('q', query);
    if (append && page.nextCursor) params.set('cursor', page.nextCursor);
    if (scope===this.conversationScope) this.renderHistory(false);
    try {
      const path = serverId ? '/api/workbench/servers/' + encodeURIComponent(serverId) + '/conversations' : '/api/conversations';
      const result = await this.api.request<HistoryPage<Conversation>>('GET',path + '?' + params);
      if (this.disposed || epoch !== this.identityEpoch || this.conversationPages.get(key) !== page || !this.data ||
        (!serverId && !this.data.projects.some(item => item.id === projectId))) return;
      if (!Array.isArray(result.items)) throw new Error(this.english ? 'Invalid conversation page.' : 'Pagina conversazioni non valida.');
      const visibleIds = this.data.chatArchive && new Set(this.data.chatArchive.ids);
      const origins = archived ? this.serverEntry(serverId)?.ids : undefined;
      const items = result.items.filter(chat => {
        if (chat.ownerId !== this.data!.user.id && visibleIds && !visibleIds.has(chat.id)) return false;
        if (!archived) return true;
        const origin = this.archiveServer(this.data!.projects.find(project => project.id === chat.projectId));
        return origin && origins?.includes(origin);
      });
      page.items = [...new Map([...(append ? page.items : []), ...items].map(chat => [chat.id, chat])).values()];
      page.nextCursor = result.nextCursor ?? null; page.total = result.total;
      for (const summary of items) {
        const existing = this.data.conversations.find(chat => chat.id === summary.id);
        if (!existing) { this.data.conversations.push(summary); continue; }
        // Pages can be newer than the bounded bootstrap. Keep loaded messages and
        // never roll a concurrent rename back when a delayed page arrives.
        if (summary.updatedAt > existing.updatedAt) {
          existing.title = summary.title;
          existing.updatedAt = summary.updatedAt;
        }
        if (summary.ownerId === this.data.user.id && (summary.visibilityRevision ?? 0) > (existing.visibilityRevision ?? 0)) {
          existing.visibility = summary.visibility;
          existing.visibilityRevision = summary.visibilityRevision;
        }
      }
    } catch (error) {
      if (epoch !== this.identityEpoch || this.conversationPages.get(key) !== page) return;
      if (!serverId && error instanceof ApiError && error.status === 404) this.conversationPagingAvailable = false;
      else page.error = this.errorMessage(error);
    } finally {
      page.loading = false;
      done();
      if (!this.disposed && epoch === this.identityEpoch && key === this.threadPageKey) this.renderHistory(false);
    }
  }

  private renderHistory(load = true): void {
    const query = this.historySearch.value.trim().toLocaleLowerCase();
    const mine = this.conversationScope === 'mine';
    const serverId = this.threadServerId;
    const available = this.hasMachineArchive(serverId);
    if (!available) this.historyArchived = false;
    for (const input of this.root.querySelectorAll<HTMLInputElement>('#home-history-search,#history-search'))
      input.placeholder = this.historyArchived ? (this.english ? 'Search archived chats…' : 'Cerca nelle archiviate…')
        : this.english ? 'Search conversations…' : 'Cerca conversazioni…';
    for (const group of this.root.querySelectorAll<HTMLElement>('.history-scopes')) {
      const archive = group.querySelector<HTMLButtonElement>('.history-archive')!;
      archive.hidden = !available;
      archive.setAttribute('aria-pressed',String(this.historyArchived));
      archive.title = this.t('Conversazioni archiviate');
      archive.setAttribute('aria-label',archive.title);
      archive.lastElementChild!.textContent = this.english ? 'Archived' : 'Archiviate';
      group.setAttribute('aria-label', this.serverConversationMode() ? this.t('Conversazioni') : this.english ? 'Project conversations' : 'Conversazioni del progetto');
      for (const choice of group.querySelectorAll<HTMLButtonElement>('[data-history-scope]')) {
        const personal = choice.dataset.historyScope === 'mine';
        choice.setAttribute('aria-pressed', String(mine === personal));
        choice.lastElementChild!.textContent = personal ? (this.english ? 'My chats' : 'Le mie chat') : (this.english ? 'Team chats' : 'Chat del team');
      }
    }
    const matchesScope = (chat: Conversation) => mine ? chat.ownerId === this.data?.user.id : chat.visibility === 'project';
    const serverMode = this.serverConversationMode();
    const paged = serverMode ? !!serverId : this.api.windowedHistory && this.data?.workbenchFeatures?.conversationPaging && this.conversationPagingAvailable && this.data?.user.id !== 'guest';
    const page = paged ? this.conversationPages.get(this.threadPageKey) : undefined;
    const local = serverMode ? [] : this.data?.conversations.filter(item => item.projectId === this.projectId && matchesScope(item)
      && item.title.toLocaleLowerCase().includes(query)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) ?? [];
    const conversations = page && (!page.loading || page.items.length)
      ? page.items.map(item => this.data?.conversations.find(chat => chat.id === item.id) ?? item).filter(matchesScope) : local;
    const total = serverMode ? 0 : this.data?.chatArchive?.totals[this.projectId] ?? 0;
    for (const more of this.root.querySelectorAll<HTMLButtonElement>('#older-threads, #home-older-threads')) {
      more.hidden = page ? !page.nextCursor && !page.error && !page.loading : total <= this.threadLimit;
      more.disabled = !!page?.loading;
      more.textContent = page?.loading ? (this.english ? 'Loading…' : 'Caricamento…') : page?.error ? (this.english ? 'Retry loading' : 'Riprova caricamento') : (this.english ? 'Load earlier conversations' : 'Carica conversazioni precedenti');
      more.title = page?.error ?? '';
    }
    for (const history of [this.conversationHistory, this.homeHistory]) history?.update(conversations, this.conversationId,
      page?.loading ? (this.english ? 'Loading conversations…' : 'Caricamento delle conversazioni…') : query ? this.t('Nessuna conversazione trovata.')
        : this.serverConversationMode() ? this.t(mine ? 'Nessuna conversazione personale.' : 'Nessuna conversazione condivisa.')
        : mine ? (this.english ? 'Your conversations in this project will appear here.' : 'Qui troverai le tue chat di questo progetto.')
          : (this.english ? 'No conversations shared with this project yet.' : 'Nessuna chat condivisa in questo progetto.'),
      this.t('Dettagli della conversazione'), this.historyArchived ? chat => this.historyMachine(chat) : undefined);
    if (load && paged && !page && (serverId || this.projectId) && (!this.choosingHome || this.homePhase === 'conversation')) void this.loadConversationPage();
  }

  private forgetConversation(conversation: Conversation): void {
    this.saveChatApproval(this.approvalStorageKey(conversation.projectId, conversation.id));
    if (this.conversationId === conversation.id) {
      this.restoreAttachments([]);
      this.clearSelectionRequest();
      this.q<HTMLTextAreaElement>('#message-input').value = '';
      this.renderAttachments();
    }
    this.messageHistory.forget(conversation.id);
    this.liveAnswers.forget(conversation, this.data);
    for (const page of this.conversationPages.values()) page.items = page.items.filter(item => item.id !== conversation.id);
    this.forgetDraft(conversation.projectId + '/' + conversation.id);
    if (this.deliveryState?.conversationId === conversation.id) this.deliveryState = undefined;
  }

  private forgetDraft(key: string): void {
    this.routingOverrides.delete(key); this.nextRouting.delete(key);
    this.draftEfforts.delete(key);
    this.drafts.delete(key);
    if (this.draftTimerKey === key) { clearTimeout(this.draftTimer); this.draftTimer = undefined; this.draftTimerKey = undefined; }
    this.draftSync?.forget(key);
  }

  private restoreAfterRemoval(deleted: Conversation): void {
    this.runId = ''; this.taskId = ''; this.journeyEventId = undefined;
    if (this.serverConversationMode()) {
      // Enter the machine's history without saving the removed thread or
      // opening a neighbouring chat that may be bound to a different folder.
      this.projectSelections.delete(deleted.projectId);
      this.homePhase = 'project';
      const serverId = this.serverIdForConversation(deleted);
      if (serverId) this.selectHomeServer(serverId,true,this.historyArchived);
      else this.openHome();
      return;
    }
    this.chooseConversation();
    this.restoreDraft();
    const hash = new URLSearchParams(this.win.location.hash.slice(1));
    if (hash.get('conversation') === deleted.id) {
      hash.delete('run'); hash.delete('task');
      if (this.conversationId) hash.set('conversation', this.conversationId); else hash.delete('conversation');
      this.win.history.replaceState(this.win.history.state, '', '#' + hash);
    }
    this.savePosition();
  }

  private visibilityDialog(chat: Conversation, origin: ConversationMenuPosition): void {
    const current = chat.visibility ?? 'private', shared = current === 'project';
    const owner = chat.ownerId === this.data?.user.id && this.canWrite;
    const { dialog, body } = this.modal(this.english ? 'Conversation visibility' : 'Visibilità conversazione', shortConversationTitle(chat.title));
    this.enableConversationBack(dialog, origin);
    dialog.dataset.managedConversation = chat.id;
    body.append(this.el('p', 'fine-print', this.english ? `Created by ${this.conversationAuthor(chat)}` : `Creata da ${this.conversationAuthor(chat)}`));
    body.append(this.el('p','',shared
      ? (this.english ? 'Authorized people can read the entire conversation. Only the author can send messages or change visibility.' : 'Le persone autorizzate possono leggere tutta la conversazione. Solo l’autore può scrivere e cambiare la visibilità.')
      : (this.english ? 'Only you can read this conversation.' : 'Solo tu puoi leggere questa conversazione.')));
    if (!owner) return;
    if (!shared) body.append(this.el('p','fine-print',this.english
      ? 'Sharing includes the title and the text of earlier and future messages. Attachments, tools and mission access have separate permissions.'
      : 'Le persone autorizzate potranno leggere il titolo e il testo dei messaggi precedenti e futuri. Allegati, strumenti e accesso alle missioni hanno permessi separati.'));
    const target = shared ? 'private' : 'project';
    const epoch = this.identityEpoch, error = this.el('p', 'form-error');
    error.setAttribute('role', 'alert'); error.hidden = true;
    const change = this.button(shared ? (this.english ? 'Make private' : 'Rendi privata') : (this.serverConversationMode() ? (this.english ? 'Share with team' : 'Condividi con il team') : (this.english ? 'Share with project' : 'Condividi con il progetto')), () => this.formAction(change, error, async () => {
      const expectedRevision = chat.visibilityRevision ?? 0;
      await this.api.request('PATCH','/api/conversations/'+encodeURIComponent(chat.id)+'/visibility',{visibility:target, expectedRevision});
      if (this.disposed || epoch !== this.identityEpoch) return;
      dialog.close(); await this.loading; await this.refresh();
    }),{className:'button primary full',icon:shared?'eyeOff':'eye'});
    body.append(error, change);
  }

  private toolContext(): string {
    return JSON.stringify([this.identityEpoch, this.routingKey, this.data?.user.role, this.readingSharedChat,
      this.turnWorkspace(), this.chatWorkspace()]);
  }

  private pendingToolItems(view: FolderTool): number {
    if (view === 'knowledge') return this.data?.memories.filter(item =>
      item.projectId === this.projectId && item.status === 'candidate').length ?? 0;
    if (view === 'releases') return this.data?.runs.filter(item => this.belongsToWork(item) &&
      item.status === 'awaiting_release').length ?? 0;
    return 0;
  }

  private belongsToWork(item: {projectId: string; conversationId?: string}): boolean {
    return item.projectId === this.projectId && (!this.serverConversationMode() ||
      !!this.conversationId && item.conversationId === this.conversationId);
  }

  private conversationTitleField(input: HTMLInputElement, label: string, refresh: () => void): HTMLElement {
    input.maxLength = MAX_TITLE_LENGTH;
    const field = this.field(label, input, ' ');
    field.classList.add('conversation-title-field');
    const help = field.querySelector<HTMLElement>('.fine-print')!;
    help.setAttribute('aria-live', 'polite');
    const update = () => {
      const value = input.value.trim(), count = titleWordCount(value);
      input.setAttribute('aria-invalid', String(!!value && !validConversationTitle(value)));
      help.textContent = this.english
        ? count + '/' + MAX_TITLE_WORDS + ' words · up to ' + MAX_TITLE_LENGTH + ' characters'
        : count + '/' + MAX_TITLE_WORDS + ' parole · massimo ' + MAX_TITLE_LENGTH + ' caratteri';
      refresh();
    };
    input.addEventListener('input', update);
    update();
    return field;
  }

  private enableConversationBack(dialog: HTMLDialogElement, origin: ConversationMenuPosition): () => void {
    const back = () => {
      if (!dialog.open) return;
      dialog.close();
      this.restoreConversationOptions(origin);
    };
    dialog.querySelector<HTMLButtonElement>('.dialog-back')!.hidden = false;
    dialog.addEventListener('omnirein-back', event => { event.preventDefault(); back(); }, {once:true});
    return back;
  }

  private canRestoreConversationOptions(position: ConversationMenuPosition): boolean {
    return !this.disposed && this.view === 'control' && !this.choosingHome && position.context === this.toolContext() &&
      !this.q('#chat-options').hidden && !this.root.querySelector('dialog[open]');
  }

  private restoreConversationOptions(position: ConversationMenuPosition): void {
    if (!this.canRestoreConversationOptions(position)) return;
    // Rebuild from current permissions and data, keeping only the invocation point in navigation history.
    this.q('#chat-options').focus({preventScroll:true});
    this.conversationOptions(this.conversation, position);
  }

  private conversationLocation(location: ChatWorkspace, path: string): HTMLElement {
    const scope = this.el('div', 'conversation-tool-location');
    this.setWorkspaceHue(scope, location.machineKey);
    const machine = this.el('strong', '', displayWorkspacePart(location.machine ?? ''));
    machine.prepend(this.icon(location.kind === 'editor' ? 'remote' : 'server'));
    const folder = this.el('span');
    folder.append(this.icon('folder'), this.el('code', '', displayWorkspacePart(path)));
    scope.append(machine, folder);
    return scope;
  }

  private conversationOptions(conversation: Conversation | undefined, position?: ConversationMenuPosition): void {
    if (this.view !== 'control' || this.choosingHome) return;
    const { dialog, body } = this.modal(this.t('Impostazioni della conversazione'),
      shortConversationTitle(conversation?.title ?? '') || this.t('Nuova conversazione'), 'conversation-options-dialog');
    const title = dialog.querySelector<HTMLElement>('.dialog-header > p')!;
    const identity = this.el('div', 'conversation-identity');
    title.replaceWith(identity);
    title.prepend(this.icon('conversations'));
    identity.append(title);
    const context = this.toolContext();
    this.chatOptionContexts.set(dialog, context);
    const remember = (selector: string) => ({context, selector, scrollTop: body.scrollTop});
    const restoreFocus = () => {
      if (!position) return;
      body.scrollTop = position.scrollTop;
      const target = body.querySelector<HTMLButtonElement>(position.selector);
      if (target && !target.disabled) {
        target.focus({preventScroll:true});
        target.scrollIntoView?.({block:'nearest'});
      }
    };
    const workspace = this.conversationWorkspace();
    if (workspace) body.append(workspace);
    const openAction = (selector: string, action: (position: ConversationMenuPosition) => void) => {
      if (!dialog.open || this.view !== 'control' || this.choosingHome || context !== this.toolContext()) {
        dialog.close();
        return;
      }
      const origin = remember(selector);
      dialog.close();
      this.q('#chat-options').focus();
      action(origin);
    };
    const childButton = (id: string, label: string, icon: IconName, open: (position: ConversationMenuPosition) => void) => {
      const child = this.button(label, () => openAction('#' + id, open), {icon});
      child.id = id;
      return child;
    };
    const mission = this.el('div', 'history-command-list');
    if (this.canConfigureNextMission) {
      const background = this.nextBackground?.key === this.routingKey ? this.nextBackground : undefined;
      const label = background ? this.t`Missione in background · ${background.durationMinutes} min` : this.t('Autonomia e limiti');
      mission.append(childButton('mission-settings', label, 'sliders', origin => this.autonomyDialog(origin)));
    }
    const consultation = this.project && !this.readingSharedChat && this.canWrite && (!conversation || conversation.projectId === this.project.id)
      ? childButton('chat-consultation', this.english ? 'Model consultations' : 'Consultazione di altri modelli',
          'chip', origin => this.consultationDialog(origin)) : undefined;
    if (!conversation) {
      if (consultation) mission.append(consultation);
      mission.prepend(childButton('chat-choose-model', this.t('Scegli un modello'), 'chip', origin => this.chooseModel(origin)));
      body.append(mission);
      restoreFocus();
      return;
    }

    const epoch = this.identityEpoch;
    dialog.dataset.managedConversation = conversation.id;
    const canManage = this.canWrite && this.data?.user.id === conversation.ownerId;
    const path = '/api/conversations/' + encodeURIComponent(conversation.id);
    const latest = () => this.data?.conversations.find(item => item.id === conversation.id);
    const error = this.el('p', 'form-error'); error.setAttribute('role', 'alert'); error.hidden = true;
    const cancel = (selector: string) => {
      const back = this.enableConversationBack(dialog, remember(selector));
      return this.button(this.t('Annulla'), back, {className: 'button subtle'});
    };
    const rename = () => {
      const original = latest(); if (!original) { dialog.close(); return; }
      const form = this.el('form'), input = this.input('text', shortConversationTitle(original.title));
      const initial = input.value; input.required = true;
      const save = this.el('button', 'button primary', this.t('Salva titolo')); save.type = 'submit'; save.disabled = true;
      const titleField = this.conversationTitleField(input, this.t('Titolo della conversazione'), () => {
        save.disabled = !validConversationTitle(input.value.trim()) || input.value.trim() === initial;
      });
      const actions = this.el('div', 'dialog-actions'); actions.append(cancel('#chat-rename'), save);
      form.append(titleField, error, actions);
      form.addEventListener('submit', event => { event.preventDefault(); if (save.disabled) return;
        void this.formAction(save, error, async () => {
          const changed = await this.api.request<Conversation>('PATCH', path, {title:input.value.trim(), expectedTitle:original.title});
          if (this.disposed || this.identityEpoch !== epoch) return;
          const current = latest(); if (current) {
            current.title = changed.title;
            current.updatedAt = changed.updatedAt;
          }
          this.render(); dialog.close(); this.toast(this.t('Titolo aggiornato.'));
          await this.loading; await this.refresh();
        });
      });
      body.replaceChildren(form); input.focus(); input.select();
    };
    const deletion = () => {
      const actions = this.el('div', 'dialog-actions'), back = cancel('#chat-delete');
      const confirm = this.button(this.t('Conferma eliminazione'), () => this.formAction(confirm, error, async () => {
        await this.api.request('DELETE', path);
        await this.loading;
        if (this.disposed || this.identityEpoch !== epoch || !this.data) return;
        const selected = this.conversationId === conversation.id;
        this.forgetConversation(conversation);
        this.data.conversations = this.data.conversations.filter(c => c.id !== conversation.id);
        if (selected) this.restoreAfterRemoval(conversation);
        this.render(); dialog.close(); this.toast(this.t('Conversazione eliminata.'));
        if (this.choosingHome) (this.root.querySelector<HTMLElement>('#home-new-conversation') ?? this.q('#native-start-title')).focus({preventScroll:true});
        else if (selected) this.q(this.readingSharedChat ? '#chat-options' : '#message-input').focus({ preventScroll: true });
        await this.refresh();
      }), {className:'button danger'});
      actions.append(back, confirm);
      body.replaceChildren(this.el('h3','',this.t('Eliminare questa conversazione?')),
        this.el('p', 'fine-print', this.t('Eliminerai definitivamente i messaggi e la bozza di questo thread. Potrai ancora consultare missioni, file, prove e rami già creati.')), error, actions);
      if(this.data?.workbenchFeatures?.projectJourney)body.insertBefore(this.el('p','fine-print',this.english?'The shared handoff and discussion notes on this thread will also be withdrawn.':'Verranno ritirati anche il passaggio condiviso e le note della discussione su questo thread.'),actions);
      back.focus();
    };
    const actions = this.el('div', 'history-command-list');
    const shortcuts = this.el('div', 'history-command-list');
    const tools = this.el('div', 'history-command-list');
    if (this.data?.workbenchFeatures?.conversationVisibility) {
      const label = this.conversationVisibilityLabel(conversation);
      const visibility = childButton('conversation-visibility', '', conversation.visibility === 'project' ? 'people' : 'eyeOff', origin => {
        const chat = latest();
        if (chat) this.visibilityDialog(chat, origin);
      });
      const fields = this.el('span', 'record-fields');
      fields.append(this.el('span', '', this.t('Visibilità')), this.el('span', '', label));
      visibility.append(fields);
      actions.append(visibility);
    }
    if (!this.readingSharedChat && this.canWrite) {
      const model = this.route(this.routeId);
      const account = this.account(model?.accountId);
      const location = this.chatWorkspace();
      if (this.project?.id === conversation.projectId && location?.path && !location.blocked) {
        const scope = this.conversationLocation(location, location.path);
        scope.id = title.id + '-location';
        identity.append(scope);
        dialog.setAttribute('aria-describedby', title.id + ' ' + scope.id);
        for (const {view, label, icon} of sharedFolderTools) {
          if (view === 'agents' && !this.operator) continue;
          const button = this.button(this.t(label), () => openAction(`[data-chat-tool="${view}"]`, origin => this.goToView(view, origin)), { icon });
          button.dataset.chatTool = view;
          const count = this.pendingToolItems(view);
          if (count) {
            const badge = this.el('span', 'dot-badge', String(count));
            badge.setAttribute('aria-label', this.t`${count} elementi in attesa`);
            button.append(badge);
          }
          shortcuts.append(button);
        }
      }
      const usesColleagueSubscription = account?.teamSubscription && account.ownerId !== this.data?.user.id;
      if (!usesColleagueSubscription && this.provider(model?.providerId)?.claudeSubscription) {
        tools.append(childButton('chat-claude', this.english ? 'Open Claude Code' : 'Apri Claude Code',
          'terminal', origin => this.claudeSubscriptionDialog(origin)));
      }
      if (model && !usesColleagueSubscription && !this.automaticModel && this.includedCodex(this.provider(model.providerId))) {
        tools.append(childButton('chat-codex', this.english ? 'Open Codex terminal' : 'Apri terminale Codex',
          'terminal', origin => this.codexSubscriptionDialog(model, origin)));
      }
    }
    if (canManage && conversation.messages.length) {
      tools.append(childButton('branch-thread', this.t('Crea ramo'), 'git', origin => this.branchDialog(undefined, origin)));
    }
    if(canManage && this.project && this.data?.workbenchFeatures?.projectJourney){
      const project=this.project;
      tools.append(childButton('chat-handoff', this.english ? 'Share a handoff' : 'Condividi un passaggio',
        'people', origin => void this.editHandoff(project, conversation, origin)));
    }
    if (canManage && this.data?.workbenchFeatures?.conversationRename) {
      const edit = this.button(this.t('Rinomina'), rename, {icon:'edit'});
      edit.id = 'chat-rename';
      actions.append(edit);
    }
    const exportChat = this.button(this.t('Esporta conversazione'), async () => {
      const c = latest();
      if (c) {
        try { const full = await this.fullChat(c); await this.downloadJson(safeFilename(full.title) + '.json', full); }
        catch (error) { this.showBanner(this.errorMessage(error), true); }
      }
    }, {icon:'download'});
    exportChat.id = 'export-conversation';
    tools.append(exportChat);
    const groups = this.el('div', 'conversation-settings-groups');
    const addGroup = (title: string, controls: HTMLElement) => {
      if (!controls.childElementCount) return;
      const section = this.el('section');
      section.append(this.el('h3', '', this.t(title)), controls);
      groups.append(section);
    };
    if (consultation) actions.append(consultation);
    addGroup('Dettagli e accesso', actions);
    addGroup('Prossima attività', mission);
    addGroup(folderToolsHeading, shortcuts);
    addGroup('Azioni della conversazione', tools);
    if (canManage) {
      const busy = this.data?.runs.some(r => r.conversationId === conversation.id && !closedRunStatuses.has(r.status));
      const remove = this.button(this.t('Elimina conversazione'), deletion, {icon:'trash', className:'button danger', disabled:busy});
      remove.id = 'chat-delete';
      const danger = this.el('div', 'history-command-list conversation-settings-danger');
      danger.append(remove);
      if (busy) danger.append(this.el('p','fine-print',this.t('Concludi le attività aperte prima di eliminare il thread.')));
      groups.append(danger);
    }
    body.append(groups);
    restoreFocus();
  }

  private async readPage(chat: Conversation, latest?: Promise<Conversation | undefined>): Promise<void> {
    const current = await this.messageHistory.read(chat, latest);
    // On reconnect, bridge missed turns before replacing a transcript already
    // being read. Initial loading paints the first response immediately.
    const view = this.transcript;
    if (current && view?.matches(current) && this.conversation === current && current.messages.length)
      await view.fill(this.messageHistory, current, () => this.transcript === view && this.conversationId === current.id);
  }

  private async fillTranscript(chat: Conversation, view: TranscriptView): Promise<void> {
    const active = () => !this.disposed && this.transcript === view && this.conversationId === chat.id;
    if (view.loading || !active()) return;
    if ((chat.messageWindow?.before ?? 0) > view.first) await view.fill(this.messageHistory, chat, active);
    if (active() && this.conversation && view.matches(this.conversation)) {
      if (this.data) this.liveAnswers.reconcile(this.data);
      this.renderMessages(undefined, true);
    }
  }
  private async expandChat(chat: Conversation): Promise<void> {
    try {
      const current = await this.messageHistory.read(chat);
      if (current && this.conversation === current) {
        if (this.data) this.liveAnswers.reconcile(this.data);
        this.renderMessages();
      }
    } catch { /* The banner and retry button remain available. */ }
  }
  private async fullChat(chat: Conversation): Promise<Conversation> {
    // Export one transcript revision while preserving the user's scroll and selection.
    const epoch=this.identityEpoch, owner=this.data?.user.id;
    const full = structuredClone(chat);
    while (full.messageWindow?.before) {
      const before=full.messageWindow.before;
      const page=await this.api.request<Conversation>('GET','/api/conversations/'+encodeURIComponent(chat.id)+'/window?before='+before);
      if (this.disposed || epoch!==this.identityEpoch || this.data?.user.id!==owner || !this.data?.conversations.some(c=>c.id===chat.id)
        || (page.historyRevision ?? 0) !== (full.historyRevision ?? 0) || !page.messageWindow || page.messageWindow.before>=before) throw new Error(this.t('Conversazione non disponibile.'));
      full.messages=[...page.messages,...full.messages];full.messageWindow.before=page.messageWindow.before;
    }
    delete full.messageWindow;
    return full;
  }
  private scrollOpenedThread(messages: HTMLElement): void {
    // A hidden shell or a metadata-only placeholder cannot settle the opening
    // position. Keep following the tail while a byte-limited first page fills.
    if (!this.threadOpening || this.renderedConversationId !== this.conversationId || !messages.clientHeight) return;
    const chat = this.conversation;
    if (!chat || (chat.messageWindow?.before && !chat.messages.length)) return;
    // A resize can arrive before the first scroll event of the new visit.
    this.followsLatest = true;
    messages.scrollTop = messages.scrollHeight;
    this.threadOpening = !!this.transcript?.loading;
  }

  private followingLatest(messages: HTMLElement): boolean {
    const gap = messages.scrollHeight - messages.clientHeight - messages.scrollTop;
    // On a tall viewport the history button can be less than 100 px from
    // the end. Leave it within reach while the reader is at the top.
    return gap <= 4 || (gap < 100 && (messages.scrollTop > 4 || !messages.querySelector('.history-more')));
  }

  private outgoingScope() {
    return {ownerId:this.data?.user.id ?? '',projectId:this.projectId,thread:this.conversationId,
      workspace:this.turnWorkspace(),revision:this.conversation?.historyRevision ?? 0};
  }

  private currentOutgoing() {
    if (!this.outgoing || this.readingSharedChat || this.choosingHome || !this.canWrite ||
        !this.outgoing.matches(this.outgoingScope())) return;
    return this.outgoing;
  }

  // Bypass the history diff in the input handler and during the first streamed
  // frames. The canonical page replaces both elements in one transcript diff.
  private paintOutgoing(forceScroll=false) {
    const turn=this.currentOutgoing();
    if (!turn || this.view!=='control') return;
    const log=this.q('#messages');
    const follow=forceScroll || this.followingLatest(log);
    const nodes=turn.elements(this.conversation,turn.run && this.liveAnswers.preview(turn.run));
    if (nodes.length) log.querySelector(':scope > .welcome')?.remove();
    // A snapshot can arrive before its DOM diff. Keep the current echo until
    // syncTranscript replaces it. Only a new submission retires an older one.
    if (forceScroll) for (const node of log.querySelectorAll(':scope > [data-outgoing]')) node.remove();
    for (const node of nodes) if (node.parentElement!==log) log.append(node);
    if (follow) {
      this.followsLatest = true;
      log.scrollTop = log.scrollHeight;
    }
  }

  private updateWorkStatus?: ()=>void;
  private renderMessages(reply?: ChatMessage, prepending = false): void {
    this.updateWorkStatus?.();
    this.pendingReply = undefined;
    const messages = this.q('#messages');
    const conversation = this.conversation, historyRevision = conversation?.historyRevision ?? 0;
    const changed = this.renderedConversationId !== this.conversationId || this.renderedHistoryRevision !== historyRevision;
    if (changed) {
      if (!conversation || !this.transcript?.matches(conversation)) {
        this.transcript = undefined;
        this.threadOpening = !!conversation;
      }
    }
    const inspecting = messages.querySelector('details.model-progress[open] :is(details.trace-tool[open],details.trace-event[open]):focus-within');
    const scrollAtBottom = changed || this.threadOpening || (!prepending && !inspecting && this.followingLatest(messages));
    this.renderedConversationId = this.conversationId;
    this.renderedHistoryRevision = historyRevision;
    const previousScrollTop = messages.scrollTop;
    const viewportTop = scrollAtBottom ? undefined : messages.getBoundingClientRect().top;
    const anchor = viewportTop === undefined ? undefined :
      Array.from(messages.querySelectorAll<HTMLElement>('[data-message-id]')).find(node => node.getBoundingClientRect().bottom > viewportTop);
    const anchorTop = anchor?.getBoundingClientRect().top;
    if (changed) this.renderedMessages.clear();
    const rendered = !changed && reply && this.renderedMessages.get(reply.id);
    if (rendered && conversation?.messages.includes(reply) && rendered.element.parentElement === messages &&
        updateStreamingAnswer(rendered.element, reply)) {
      rendered.text = reply.text;
    } else {
      this.syncTranscript(messages, conversation, changed);
    }
    if (this.threadOpening) this.scrollOpenedThread(messages);
    else if (scrollAtBottom) {
      this.followsLatest = true;
      messages.scrollTop = messages.scrollHeight;
    }
    else if (anchor && anchorTop !== undefined) {
      const current = anchor.isConnected ? anchor : this.renderedMessages.get(anchor.dataset.messageId!)?.element;
      if (current) messages.scrollTop += current.getBoundingClientRect().top - anchorTop;
      else messages.scrollTop = previousScrollTop;
    }
    else messages.scrollTop = previousScrollTop;
  }

  private earlierMessagesButton(messages: HTMLElement, view: TranscriptView): HTMLButtonElement {
    // Keep keyboard focus across refreshes. Read the current chat at click
    // time because bootstrap can replace it while this control stays mounted.
    const update = (button: HTMLButtonElement, current: TranscriptView) => {
      const count = Math.min(MESSAGE_PAGE_SIZE, current.first);
      const label = current.loading ? this.t('Caricamento…') : count === 1 ? this.t('Carica il messaggio precedente')
        : this.t`Carica i ${count} messaggi precedenti`;
      const caption = button.querySelector('span')!;
      if (caption.textContent !== label) caption.textContent = label;
      button.disabled = current.loading;
      button.setAttribute('aria-busy', String(current.loading));
    };
    let button = messages.querySelector<HTMLButtonElement>(':scope > button.history-more');
    if (!button) {
      button = this.button('', () => {
        const chat = this.conversation, current = this.transcript;
        if (!button?.isConnected || !chat || !current?.matches(chat) || current.loading || !current.first) return;
        this.threadOpening = false;
        this.followsLatest = false;
        current.earlier();
        const filling = this.fillTranscript(chat, current);
        if (current.loading) update(button, current);
        return filling;
      }, { className: 'history-more', icon: 'up' });
      button.append(this.el('span'));
      button.setAttribute('aria-controls', messages.id);
    }
    update(button, view);
    return button;
  }

  private syncTranscript(messages: HTMLElement, conversation: Conversation | undefined, changed: boolean): void {
    const next: HTMLElement[] = [];
    this.q('.conversation').setAttribute('aria-label', conversation ? this.t`Conversazione · ${shortConversationTitle(conversation.title)}` : this.t('Conversazione'));
    const reader = this.readingSharedChat;
    const mediaChat = this.data?.mediaModels && !reader && !this.choosingHome && this.canWrite ? conversation : undefined;
    const mediaWatchKey = mediaChat && [mediaChat.messages.at(-1)?.id,...this.data!.mediaModels!.map(model => model.id)].join('/');
    this.media.watch(mediaChat?.id,mediaChat?.historyRevision,mediaWatchKey,!!mediaChat && !!this.openChat);
    const results = new Map<string, StepMedia[]>();
    const independent: StepMedia[] = [];
    for (const job of this.media.jobs) {
      if (!mediaChat || job.conversationId !== mediaChat.id) continue;
      const result = this.mediaResult(job);
      if (!job.runId) { independent.push(result); continue; }
      const group = results.get(job.runId) ?? [];
      group.push(result);
      results.set(job.runId,group);
    }
    const note = this.q('#shared-chat-note');
    note.hidden = !reader;
    note.replaceChildren();
    if (reader && conversation) {
      const fields = this.el('span', 'record-fields');
      fields.append(this.el('span', '', this.conversationAuthor(conversation)),
        this.el('span', '', this.english ? 'Read only' : 'Sola lettura'));
      note.append(fields);
    }
    this.q('.composer-wrap').hidden = reader;
    this.renderBranchOrigin(conversation);
    if (conversation?.messageWindow?.before && !conversation.messages.length) {
      if (this.messageHistory.failed(conversation.id)) next.push(this.button(this.english?'Retry loading messages':'Riprova a caricare i messaggi',()=>this.expandChat(conversation)));
      else { next.push(this.info(this.english?'Loading messages…':'Caricamento messaggi…')); void this.expandChat(conversation); }
    } else if (reader && !conversation?.messages.length) {
      next.push(this.info(this.english ? 'No messages yet.' : 'Ancora nessun messaggio.'));
    } else if (!conversation?.messages.length) {
      const welcome = this.el('div', 'welcome');
      if (!this.project && !this.serverConversationMode()) welcome.append(this.el('h2', '', this.t('Il tuo primo progetto')));
      welcome.append(this.el('p', '', this.project ? this.t('Scrivi una domanda o descrivi il lavoro da fare.') : this.t('Scegli un server e una conversazione.')));
      const starters = this.el('div', 'welcome-grid');
      for (const entry of [{ title: this.t('Costruiamo una funzionalità'), text: this.t('Definisci il risultato e i criteri di verifica.'), icon: 'code', prompt: this.t('Voglio realizzare una nuova funzionalità. Aiutami a definire il risultato, poi organizza sviluppo e verifica.') }, { title: this.t('Analizziamo il codice'), text: this.t('Comprendi il codice, trova ciò che manca.'), icon: 'layers', prompt: this.t('Analizza il codice nella cartella della chat. Individua architettura, problemi e interventi prioritari. Presentami un piano verificabile.') }, { title: this.t('Risolviamo un problema'), text: this.t('Diagnosi, correzione e test di regressione.'), icon: 'activity', prompt: this.t('Aiutami a diagnosticare e risolvere questo problema. Prima cerca la causa, poi prepara una correzione con una verifica riproducibile.') }, { title: this.t('Prepariamo una consegna'), text: this.t('Revisione, evidenze e rilascio controllato.'), icon: 'rocket', prompt: this.t('Controlla cosa manca per la consegna. Verifica il lavoro ed evidenzia ciò che blocca il rilascio.') }] as const) {
        if (!this.project || !this.routeId || !this.operator || !this.project.targetId || !this.project.verifyRecipeIds.length) break;
        const button = this.el('button', 'starter'); button.type = 'button'; const copy = this.el('span'); copy.append(this.el('strong', '', entry.title), this.el('small', '', entry.text)); button.append(this.icon(entry.icon), copy); button.addEventListener('click', () => { this.q<HTMLTextAreaElement>('#message-input').value = entry.prompt; this.q('#message-input').focus(); this.updateComposer(); }); starters.append(button);
      }
      welcome.append(starters); if (!this.project) welcome.append(this.button(this.serverConversationMode() ? this.t('Scegli un server') : this.t('Crea il primo progetto'), () => this.projectDialog(), { className: 'button primary', icon: 'plus', disabled: !this.canWrite })); next.push(welcome);
    } else {
      const view = this.transcript ??= new TranscriptView(conversation);
      const offset = conversation.messageWindow?.before ?? 0;
      if (offset > view.first && !view.loading) void this.fillTranscript(conversation, view);
      if (offset || view.first) next.push(this.earlierMessagesButton(messages, view));
      const measuresByRun = new Map<string, NonNullable<ChatMessage['metrics']>>();
      for (const message of conversation.messages)
        if (message.role === 'assistant' && message.runId && message.metrics) measuresByRun.set(message.runId, message.metrics);
      const visibleMessages = conversation.messages.slice(Math.max(0, view.first - offset));
      const target = this.chatFileTarget();
      const lastTurnByRun = new Map(visibleMessages.flatMap(message => message.runId ? [[message.runId, message.id] as const] : []));
      const reasoningStarts = new Map<string,string>();
      for (const event of this.events) {
        if (event.type === 'task.reasoning_started' && event.runId && event.taskId && lastTurnByRun.has(event.runId))
          reasoningStarts.set(event.taskId,event.createdAt);
      }
      const evidenceByRun = new Map<string,Evidence[]>();
      for (const evidence of this.data?.evidence ?? []) {
        if (!lastTurnByRun.has(evidence.runId)) continue;
        const records = evidenceByRun.get(evidence.runId);
        if (records) records.push(evidence); else evidenceByRun.set(evidence.runId,[evidence]);
      }
      const runsById = new Map(this.data?.runs.map(run => [run.id, run]));
      for (const message of visibleMessages) {
        const route = this.route(message.routeId), run = message.runId ? runsById.get(message.runId) : undefined;
        const provider = this.provider(route?.providerId);
        const reauthAccountId = this.antigravityRecoveryAccount(message, run);
        const turnMetrics = message.role === 'user' && message.runId
          ? measuresByRun.get(message.runId) ?? (run?.mode === 'chat' ? run.tasks[0]?.metrics : undefined)
          : undefined;
        const turnReceipts = run && evidenceByRun.get(run.id);
        // The request only displays its own metrics and controls. Changes to
        // a tool receipt should never replace or disturb the request above it.
        const media = message.role === 'assistant' && message.runId && lastTurnByRun.get(message.runId) === message.id
          ? results.get(message.runId) : undefined;
        const activityKey = run && (message.role === 'assistant' || run.mode === 'mission') ? [
          run.operations?.map(op => [op.id, op.taskId, op.kind, op.digest, op.state, op.evidenceId, op.fullAccessApproved, op.fileChanges, op.fileChangesTruncated, op.fileChangesUnavailable]),
          run.worktree?.reviewArtifactId, run.worktree?.changedFiles,
          run.tasks.map(task => [task.id, task.label, task.status, task.control, task.startedAt, task.reasoningSummary,
            task.reasoningStartedAt ?? reasoningStarts.get(task.id), task.thinkingMs, task.metrics,
            !!task.output, task.worktree?.reviewArtifactId, task.worktree?.changedFiles, task.actions, task.timeline]),
          run.webQuery, run.webResearch, run.phase, run.fullAccess?.expiresAt, turnReceipts?.map(proof => proof.id)
        ] : undefined;
        const currentTask = run?.mode === 'chat' ? run.tasks.at(-1) : undefined;
        const previousAttempt = message.role === 'assistant' && run?.mode === 'chat' && lastTurnByRun.get(run.id) !== message.id;
        const resume = run?.status === 'failed' && message.role === 'assistant' && message === conversation.messages.at(-1)
          ? this.chatResumeAvailability(run) : undefined;
        const restoreTurn = !run && message.runId !== undefined && lastTurnByRun.get(message.runId) === message.id
          && conversation.ownerId === this.data?.user.id;
        const workspaceLabel = this.observedRunWorkspace(run);
        const binding = run?.spec;
        const recorded = binding?.serverScope?.path ?? binding?.serverDirectory?.path ?? binding?.editorWorkspace?.path;
        const recordedServer = binding?.serverScope?.serverId ?? binding?.serverId;
        const messageLinks: ChatLinks | undefined = target && (!recorded || recorded === target?.path) && (!recordedServer || recordedServer === target?.serverId)
          && (!run || run.conversationId === conversation.id) ? {
            root:target.path, open:(ref,origin)=>void this.openChatFile(target,ref,origin,message.id),
          } : undefined;
        // Keep the device binding stable when only “This PC” is translated.
        const workspace = run?.spec?.editorWorkspace
          ? JSON.stringify([run.spec.editorWorkspace, this.data?.projects.find(p=>p.id === conversation.projectId)?.editorFolder])
          : workspaceLabel;
        const verifyLater = !reader && run?.mode === 'chat' && run.conversationId === conversation.id && !activeRunStatuses.has(run.status) &&
          lastTurnByRun.get(run.id) === message.id && this.operator && run.ownerId === this.data?.user.id
          ? run.operations?.find(item => item.state === 'uncertain') : undefined;
        const key = JSON.stringify([{ ...message, text: undefined }, restoreTurn, previousAttempt, verifyLater?.id, this.document.documentElement.lang, this.canWrite,
          this.data?.workbenchFeatures?.projectJourney, this.data?.workbenchFeatures?.messageEditing, route?.label, provider?.label, inferenceOrigin(provider),
          workspace, workspaceLabel, messageLinks && target, resume, resume && run?.updatedAt, reader,
          message.role === 'assistant' ? activityKey : undefined, media?.map(item=>item.key),
          this.data?.workbenchFeatures?.runGrants,
          run?.sourceMessageId, run?.mode, run?.status, turnMetrics, run?.error, run?.errorCode, reauthAccountId, run?.error && !!this.openChat, message.attachmentIds?.map(id => this.data?.artifacts.find(item => item.id === id))]);
        let rendered = this.renderedMessages.get(message.id);
        if (rendered && rendered.key === key && rendered.text !== message.text && rendered.text?.trim()
            && message.status === 'streaming' && message.text.startsWith(rendered.text)
            && updateStreamingAnswer(rendered.element, message, messageLinks)) {
          rendered.text = message.text;
        } else if (!rendered || rendered.key !== key || rendered.text !== message.text) {
          const element = this.messageElement(message, turnMetrics, reauthAccountId, turnReceipts, currentTask && !previousAttempt ? reasoningStarts.get(currentTask.id) : undefined, restoreTurn, previousAttempt, resume, media, messageLinks);
          if (verifyLater && run) {
            const details = this.el('details', 'chat-operation-details');
            details.append(this.el('summary','fine-print',this.english ? 'Operation details' : 'Dettagli operazione'),
              this.el('p','fine-print',verifyLater.label),
              this.button(this.english ? 'Verify outcome' : 'Verifica esito', () => this.reconcileDialog(run, verifyLater),
                {className:'button small subtle chat-turn-verify', icon:'check'}));
            (element.querySelector('.chat-failure') ?? element.querySelector('.message-footer') ?? element).append(details);
          }
          if (rendered) replaceMessagePreservingTables(rendered.element, element, rendered.workspace === workspace);
          rendered = { key, text: message.text, element, workspace }; this.renderedMessages.set(message.id, rendered);
        }
        if (message.role !== 'assistant') next.push(rendered.element);
        if (run?.mode === 'mission' && lastTurnByRun.get(run.id) === message.id) {
          const id = 'activity-' + run.id;
          const activityRevision = JSON.stringify([this.document.documentElement.lang, workspace, run.status, run.errorCode, activityKey]);
          let previous = this.renderedMessages.get(id);
          if (!previous || previous.key !== activityRevision) {
            const element = missionActivity(run,turnReceipts ?? [], {
              ...this.viewControls(), openArtifact:this.openArtifact.bind(this), copyText:this.copyChatText.bind(this),
              askAboutDiff:this.canWrite && !this.readingSharedChat ? this.attachDiffSelection.bind(this) : undefined,
              targetName:id => this.serverLabels.runTarget(run,id),
              previewFile: run && !this.readingSharedChat && run.ownerId === this.data?.user.id && run.conversationId === this.conversationId
                ? (operation,proof,path) => changedFilePreview(this.api,this.viewControls(),run,operation,proof,path) : undefined,
              readEvidence:key => this.api.request<Evidence>('GET','/api/evidence/' + encodeURIComponent(key))
            },reasoningStarts);
            if (previous) replaceMessagePreservingTables(previous.element,element,previous.workspace === workspace);
            previous = {key:activityRevision,element,workspace};
            this.renderedMessages.set(id,previous);
          }
          next.push(previous.element);
        }
        if (message.role === 'assistant') next.push(rendered.element);
      }
      const deliveries = !changed && messages.querySelector<HTMLElement>('.thread-deliveries');
      if (deliveries) next.push(deliveries);

    }
    // Only jobs created independently of any chat turn lack an action.
    for (const item of independent) {
      const id = 'media:' + item.id;
      let rendered = this.renderedMessages.get(id);
      if (rendered?.key !== item.key) {
        rendered = {key:item.key,element:item.render()};
        this.renderedMessages.set(id,rendered);
      }
      next.push(rendered.element);
    }
    if (this.media.failed) {
      const notice = this.el('div','media-error',this.t('Stato delle generazioni non disponibile.'));
      notice.append(this.button(this.t('Riprova'),() => this.media.refresh(),{className:'text-button'}));
      next.push(notice);
    }
    const outgoing=this.currentOutgoing();
    if (outgoing) {
      const nodes=outgoing.elements(conversation,outgoing.run && this.liveAnswers.preview(outgoing.run));
      if (nodes.length) {
        const welcome=next.findIndex(element=>element.classList.contains('welcome'));
        if (welcome>=0) next.splice(welcome,1);
        next.push(...nodes);
      } else if (outgoing.delivered) this.outgoing=undefined;
    }
    // Keep unchanged turns mounted. Streaming and telemetry must not collapse
    // a reader's expanded evidence, steal focus, or erase a text selection.
    const retained = new Set(next);
    for (const child of Array.from(messages.children)) if (!retained.has(child as HTMLElement)) child.remove();
    let cursor = messages.firstElementChild;
    for (const child of next) {
      if (child !== cursor) messages.insertBefore(child, cursor);
      cursor = child.nextElementSibling;
    }
    for (const [id, item] of this.renderedMessages) if (!retained.has(item.element)) this.renderedMessages.delete(id);
    const active = !reader && this.openChat;
    const latest = active && conversation?.messages.findLast(message => message.runId===active.id && message.role==='assistant');
    if (active && latest && latest.status==='streaming' && activeRunStatuses.has(active.status))
      this.liveInference.bind(active, this.renderedMessages.get(latest.id)?.element);
    else this.liveInference.bind();
    if (this.media.jobs.some(activeMedia)) {
      const current = new Map(this.media.jobs.map(job => [job.job_id,job]));
      for (const card of messages.querySelectorAll<HTMLElement>('.media-job[data-job-id]')) {
        const job = current.get(card.dataset.jobId!);
        if (job && activeMedia(job)) updateMediaProgress(card,job,this.english);
      }
    }
    if (!reader && conversation?.messages.length) this.appendThreadDeliveries(messages, conversation, changed);
  }

  private mediaResult(job: MediaJob): StepMedia {
    const reuse = !!this.data?.mediaModels?.some(model => model.id === job.model.id);
    const save = !!(this.api.saveMedia && this.host?.trusted && !this.host.remoteName);
    return {
      id:job.job_id, actionId:job.actionId, name:job.model.name, prompt:job.params.prompt,
      key:mediaRevision(job,this.english,reuse,save),
      render:embedded => {
        // The user may expand a step several progress ticks after it was added.
        const current = this.media.jobs.find(item => item.job_id === job.job_id &&
          item.conversationId === this.conversationId && item.runId === job.runId && item.actionId === job.actionId);
        if (!current) return this.el('span','fine-print',this.t('File non più disponibile'));
        const element = mediaCard(current,this.viewControls(),this.api,{
          embedded,refresh:() => this.media.refresh(),
          reuse:reuse ? item => this.reuseMediaSeed(item) : undefined,
          save:save ? async path => {
            const destination = await this.api.saveMedia!(path);
            if (destination && element.isConnected) this.toast(this.t`Salvataggio completato · ${destination}`);
          } : undefined,
        });
        return element;
      },
    };
  }

  private reuseMediaSeed(job: MediaJob): void {
    if (this.sending || job.conversationId !== this.conversationId || !this.canWrite || this.readingSharedChat) return;
    const input = this.q<HTMLTextAreaElement>('#message-input');
    const prompt = input.value.trim() ? input.value : '';
    const seed = 'Seed ' + job.seed;
    input.value = prompt.endsWith(seed) ? prompt : (prompt ? prompt + '\n' : '') + seed;
    this.mediaChoice = {key:this.routingKey,id:job.model.id};
    this.updateComposer(); this.saveDraft(); input.focus();
  }

  private appendThreadDeliveries(messages: HTMLElement, conversation: Conversation, changed: boolean): void {
    if (!this.data || this.data.user.id === 'guest') return;
    if (changed) this.deliveriesExpanded = false;
    const artifacts = this.data.artifacts.filter(file => file.projectId === conversation.projectId);
    const key = JSON.stringify([this.data.user.id, conversation.id, conversation.historyRevision, conversation.updatedAt, artifacts.map(file => file.id)]);
    const previous = messages.querySelector<HTMLElement>('.thread-deliveries');
    if (!changed && previous && previous.dataset.language === this.document.documentElement.lang && this.deliveryState?.key === key) return;
    previous?.remove();
    const panel = this.el('section', 'thread-deliveries');
    panel.dataset.language = this.document.documentElement.lang;
    panel.hidden = true; panel.setAttribute('aria-label', this.t('File consegnati'));
    messages.append(panel);
    if (this.deliveryState?.key === key) { this.showThreadDeliveries(panel, this.deliveryState); return; }
    const state: DeliveryState = { key, conversationId: conversation.id };
    this.deliveryState = state;
    const epoch = this.identityEpoch;
    void this.api.request<ConversationDeliveries>('GET', `/api/conversations/${encodeURIComponent(conversation.id)}/deliveries`).then(manifest => {
      if (manifest.conversationId !== conversation.id || !Array.isArray(manifest.files)) throw new Error(this.t('Elenco delle consegne non disponibile.'));
      state.manifest = manifest;
    }).catch(error => { state.error = this.errorMessage(error); }).finally(() => {
      if (this.disposed || epoch !== this.identityEpoch || this.deliveryState !== state || this.conversationId !== conversation.id) return;
      const current = messages.querySelector<HTMLElement>('.thread-deliveries');
      if (!current) return;
      const atBottom = this.followingLatest(messages);
      this.showThreadDeliveries(current, state);
      if (atBottom) messages.scrollTop = messages.scrollHeight;
    });
  }

  private showThreadDeliveries(panel: HTMLElement, state: DeliveryState): void {
    panel.replaceChildren();
    const manifest = state.manifest;
    if (state.error) {
      panel.hidden = false;
      panel.append(this.el('span', 'fine-print', this.t('Elenco delle consegne non disponibile.')), this.button(this.t('Riprova'), () => {
        this.deliveryState = undefined; this.renderMessages();
      }, { className: 'text-button', title: state.error }));
      return;
    }
    if (!manifest || (!manifest.files.length && !manifest.unavailableCount)) { panel.hidden = true; return; }
    panel.hidden = false;
    const head = this.el('div', 'delivery-head');
    const heading = this.el('h3', '', this.t('File consegnati'));
    heading.append(this.el('span', 'delivery-count', String(manifest.files.length))); head.append(heading);
    if (manifest.files.length) {
      head.append(this.button(this.t('Scarica tutto (.zip)'), async () => {
        const url = `/api/conversations/${encodeURIComponent(state.conversationId)}/deliveries/download?revision=${manifest.revision}`;
        try {
          await this.saveDownload(url, safeFilename(this.conversation?.title ?? 'YED1Z') + '.zip');
        } catch (error) {
          if (error instanceof ApiError && error.status === 409 && this.deliveryState === state) { this.deliveryState = undefined; this.renderMessages(); }
          throw error;
        }
      }, { className: 'button small subtle', icon: 'download' }));
    }
    panel.append(head);
    const list = this.el('ul', 'delivery-files');
    for (const file of manifest.files) {
      const item = this.el('li');
      const copy = this.el('div', 'delivery-file');
      copy.append(this.el('code', '', file.path));
      const meta = [this.bytes(file.bytes), file.source === 'operator' ? this.t('Consegna operatore') : this.t('Missione'), this.time(file.createdAt)].join(' · ');
      copy.append(this.el('small', '', meta));
      if (file.archivePath !== file.path) copy.append(this.el('small', 'delivery-archive-path', this.t`Nello ZIP: ${file.archivePath}`));
      const download = this.button('', () => this.saveDownload(`/api/artifacts/${encodeURIComponent(file.artifactId)}/download`, file.path.split('/').pop()!), {
        className: 'icon-button', icon: 'download', title: this.t`Scarica ${file.archivePath}`,
      });
      item.title = 'SHA-256 ' + file.sha256;
      item.append(copy, download); list.append(item);
    }
    if (manifest.files.length > 8) {
      const details = this.el('details');
      details.open = this.deliveriesExpanded;
      const summary = this.el('summary', '', this.t`Mostra elenco (${manifest.files.length})`); details.append(summary, list);
      details.addEventListener('toggle', () => { if (details.isConnected) this.deliveriesExpanded = details.open; });
      panel.append(details);
    } else if (manifest.files.length) panel.append(list);
    if (manifest.unavailableCount) panel.append(this.el('p', 'fine-print', this.t`File non più disponibili: ${manifest.unavailableCount}`));
  }

  private async saveDownload(url: string, name: string): Promise<void> {
    if (!this.api.downloadFile) throw new Error(this.t('Download non disponibile in questo client.'));
    await this.api.downloadFile(url, downloadFilename(name));
  }

  private antigravityRecoveryAccount(message: ChatMessage, run?: Run): string | undefined {
    if (message.role !== 'assistant' || run?.errorCode !== ANTIGRAVITY_VERIFICATION_REQUIRED ||
      !this.operator || run.ownerId !== this.data?.user.id || this.readingSharedChat) return;
    const route = this.route(run.tasks[0]?.attempts?.at(-1)?.routeId ?? message.routeId);
    const provider = this.provider(route?.providerId), account = this.account(route?.accountId);
    if (provider?.kind === 'antigravity' && provider.enabled && !route?.archived &&
      account?.providerId === provider.id && account.ownerId === this.data?.user.id &&
      account.nativeProfile === 'isolated' && !account.removedAt && account.accessPolicy?.permissions.interactive !== false &&
      (!account.accessIssue || account.accessIssue.kind === 'authentication')) return account.id;
  }

  private chatFileTarget(): ChatFileTarget | undefined {
    const chat = this.conversation, project = this.project, userId = this.data?.user.id;
    if (!userId || !project || !chat || chat.ownerId !== userId || chat.projectId !== project.id ||
        this.readingSharedChat || this.choosingHome || this.api.native && !this.api.openChatFile) return;
    const location = this.chatWorkspace('control');
    if (location?.blocked || location?.kind === 'missing') return;
    if (project.editorFolder && !this.api.native) return;
    const path = location?.path ?? chat.editorChatFolder?.path ?? project.editorFolder?.path ??
      this.data?.executionContexts?.find(context=>context.projectId===project.id)?.directory ?? project.workspace;
    if (!path || !project.editorFolder && !project.targetId) return;
    const serverId = this.threadServerId;
    return {userId,conversationId:chat.id,projectId:project.id,path,
      ...(serverId && serverId !== 'desktop' ? {serverId} : {})};
  }

  private async openChatFile(target: ChatFileTarget, ref: FileReference, origin: HTMLButtonElement, messageId: string) {
    const current = () => !this.disposed && this.view === 'control' && JSON.stringify(this.chatFileTarget()) === JSON.stringify(target);
    if (!current() || origin.hasAttribute('aria-busy')) return;
    origin.setAttribute('aria-busy','true');
    try {
      await this.workbench.openChatFile(target,ref,origin,messageId);
    } catch (error) {
      if (!current()) return;
      const messages: Record<string,string> = {
        chat_file:'Could not open the file. Try again.',
        chat_file_access:'This file or folder is inaccessible in this chat.',
        chat_file_missing:'No file or folder was found at this path.',
        chat_file_preview:'Preview unavailable for this file.',
      };
      const translated = error instanceof ApiError && this.english ? messages[error.code] : undefined;
      this.toast(translated ?? this.errorMessage(error),true);
    } finally { origin.removeAttribute('aria-busy'); }
  }

  private messageElement(message: ChatMessage, turnMetrics?: ChatMessage['metrics'], reauthAccountId?: string, evidence?: readonly Evidence[], reasoningStartedAt?: string, restoreTurn = false, previousAttempt = false, resume?: 'ready' | 'editor', media?: StepMedia[], links?: ChatLinks): HTMLElement {
    const route = this.route(message.routeId), project = this.project, chat = this.conversation;
    const provider = this.provider(route?.providerId);
    const inference = message.inference ?? (route && provider ? inferenceProvenance(route, provider) : undefined);
    const servers = inference?.origin === 'local' && provider && this.data ? inferenceServers(this.data, this.document.documentElement.lang) : undefined;
    const run = this.data?.runs.find(item => item.id === message.runId);
    const verifyAccount = reauthAccountId ? () => this.checkAntigravityVerification(reauthAccountId, true) : undefined;
    const original = chat?.messages.find(m => m.role === 'user' && m.runId === message.runId);
    const recover = original && !this.readingSharedChat && this.canWrite && !this.openChat ? () => this.recoverChatRequest(original, run) : undefined;
    const share = project && chat && chat.ownerId === this.data?.user.id && this.canWrite &&
      this.data?.workbenchFeatures?.projectJourney && message.text && message.status !== 'streaming' && message.role !== 'system'
      ? () => this.shareMessage(project, chat, message) : undefined;
    const edit = this.canWrite && this.data?.workbenchFeatures?.messageEditing && chat && chat.ownerId === this.data.user.id &&
      message.role === 'user' && (!run?.sourceMessageId || run.sourceMessageId === message.id)
      ? () => this.editMessage(message.id) : undefined;
    const turnContext = message.role === 'assistant' && run?.mode === 'chat' && !this.readingSharedChat && run.tasks[0]?.context;
    const manageRun = message.role === 'user' && run?.mode === 'chat' && run.ownerId === this.data?.user.id &&
      this.data?.workbenchFeatures?.runGrants && !closedRunStatuses.has(run.status);
    return renderMessage(message, {
      ...this.viewControls(), links,
      modelLabel: servers && provider && inference ? servers.displayLabel(inference.modelLabel, provider, route) : inference?.modelLabel ?? route?.label,
      providerLabel: inference && provider
        ? servers?.displayLabel(inference.providerLabel, provider, route) ?? connectionLabel({kind: provider.kind, label: inference.providerLabel})
        : inference?.providerLabel,
      inferenceBadge: inference && message.role === 'assistant' && message.source !== 'service'
        ? this.inferenceBadge(inference.origin) : undefined,
      workStatus: !this.readingSharedChat ? run=>this.showWorkStatus(run) : undefined,
      observedWorkspace: !this.readingSharedChat ? this.observedRunWorkspace(run) : undefined,
      workspaceConversation: !!project?.targetId || !!project?.editorFolder || !!run?.spec?.serverId || !!run?.spec?.editorWorkspace,
      localInference: inference?.origin === 'local', turnMetrics,
      artifacts: this.data?.artifacts ?? [], run, evidence, reasoningStartedAt, previousAttempt, media, labels: this.labels,
      approvals: this.data?.approvals,
      copyText: this.copyChatText.bind(this),
      saveInlineImage: this.api.native ? this.api.saveFile?.bind(this.api) : undefined,
      readArtifact: id => this.api.request<Artifact & {content:string}>('GET','/api/artifacts/' + encodeURIComponent(id)),
      previewFile: run && !this.readingSharedChat && run.ownerId === this.data?.user.id && run.conversationId === this.conversationId
        ? (operation,proof,path) => changedFilePreview(this.api,this.viewControls(),run,operation,proof,path) : undefined,
      readEvidence: id => this.api.request<Evidence>('GET', '/api/evidence/' + encodeURIComponent(id)),
      targetName: id => this.serverLabels.runTarget(run,id),
      askAboutDiff: this.canWrite && !this.readingSharedChat ? this.attachDiffSelection.bind(this) : undefined,
      downloadArtifact: this.downloadArtifact.bind(this), openArtifact: this.openArtifact.bind(this),
      openRun: run => this.openRun(this.data?.runs.find(item => item.id === run.id) ?? run, 'control'), share, recover, edit, verifyAccount,
      privateTurn: chat?.ownerId === this.data?.user.id,
      resumeTurn: resume === 'ready' && run ? () => this.changeStoppedTurn(run,'resume') : resume === 'editor' ? 'editor' : undefined,
      resumeWithModel: resume === 'ready' && run ? () => this.resumeModelDialog(run) : undefined,
      loadActivity: restoreTurn && chat && message.runId ? () => this.restoreTurnActivity(chat,message) : undefined,
      turnContext: turnContext ? () => {
        const report = this.data?.runs.find(item => item.id === message.runId)?.tasks[0]?.context;
        if (report) this.contextDialog(report);
      } : undefined,
      manageRun: manageRun ? () => this.runAccessDialog(run) : undefined,
    });
  }

  private async copyChatText(text: string): Promise<void> {
    try {
      if (this.api.copyText) await this.api.copyText(text);
      else await this.document.defaultView!.navigator.clipboard.writeText(text);
    } catch {
      throw new Error(this.english ? 'Clipboard unavailable. Select the text and copy it manually.' : 'Appunti non disponibili. Seleziona il testo e copialo manualmente.');
    }
    this.toast(this.english ? 'Copied to clipboard' : 'Copiato negli appunti');
  }

  private async restoreTurnActivity(chat: Conversation, message: ChatMessage): Promise<void> {
    const epoch = this.identityEpoch;
    const stillSelected = () => !this.disposed && this.identityEpoch === epoch && this.data?.user.id === chat.ownerId
      && this.projectId === chat.projectId && this.conversation?.id === chat.id && this.conversation.ownerId === chat.ownerId
      && this.conversation.messages.some(item => item.id === message.id && item.runId === message.runId);
    if (!message.runId || !stillSelected()) return;
    const run = await this.api.request<Run>('GET','/api/runs/' + encodeURIComponent(message.runId));
    if (!stillSelected() || !this.data) return;
    if (run.id !== message.runId || run.ownerId !== chat.ownerId || run.conversationId !== chat.id || run.projectId !== chat.projectId)
      throw new Error(this.english ? 'Turn activity unavailable.' : 'Attività del turno non disponibile.');
    this.historicRuns.set(run.id,run);
    if (!this.data.runs.some(item => item.id === run.id)) this.data.runs.push(run);
    this.renderMessages();
    if ((run.webQuery && run.errorCode !== 'WORKSPACE_READ_REVOKED') ||
        run.operations?.some(op => ['write','native','command'].includes(op.kind) && op.state === 'succeeded' && !op.fileChanges))
      await this.loadEvidence(run.id);
    if (stillSelected()) this.renderMessages();
  }

  private editMessage(messageId: string): void {
    const chat = this.conversation;
    const message = chat?.messages.find(item => item.id === messageId && item.role === 'user');
    const last = chat?.messages.at(-1);
    if (!chat || !message || !last || chat.ownerId !== this.data?.user.id || !this.canWrite) return;
    const epoch = this.identityEpoch;
    const expectedWorkspace = this.turnWorkspace();
    // Keep an unresolved operation reachable from its original turn. The server
    // checks the full history, including turns outside the loaded activity page.
    const affected = new Set(chat.messages.slice(chat.messages.indexOf(message)).map(item => item.runId));
    let asCopy = this.conversationRuns.some(run => run.operations?.some(op => op.state === 'uncertain')
      && (affected.has(run.id) || !closedRunStatuses.has(run.status)));
    const copyHint = this.english
      ? 'An operation still needs verification. Your edit will be sent as a new message. The original turn and its receipts will stay in the chat.'
      : 'Un’operazione è ancora da verificare. La modifica verrà inviata come nuovo messaggio. Il turno originale e le ricevute resteranno in chat.';
    const { dialog, body } = this.modal(this.english ? 'Edit message' : 'Modifica messaggio', asCopy ? copyHint : this.english
      ? 'The conversation continues from this message. Later messages leave the chat. Files and completed tasks remain available.'
      : 'La conversazione riparte da qui. I messaggi successivi escono dalla chat. I file e le attività già eseguite rimangono disponibili.', 'message-rewrite-dialog');
    const form = this.el('form');
    const text = this.el('textarea');
    text.rows = 7; text.required = true; text.value = message.text;
    text.maxLength = conversationMessageChars(this.automaticModel ? undefined : this.route(this.routeId));
    const error = this.el('p', 'form-error'); error.hidden = true;
    const copyLabel = this.english ? 'Send as new message' : 'Invia come nuovo messaggio';
    const save = this.el('button', 'button primary', asCopy ? copyLabel : this.english ? 'Save and resend' : 'Salva e reinvia'); save.type = 'submit';
    const actions = this.el('div', 'dialog-actions');
    actions.append(this.button(this.t('Annulla'), () => dialog.close(), { className: 'button subtle' }), save);
    const stillViewing = () => !this.disposed && epoch === this.identityEpoch && this.conversationId === chat.id &&
      this.projectId === chat.projectId && this.conversation?.ownerId === this.data?.user.id && this.canWrite;
    const originalIds = message.attachmentIds ?? [];
    const files = this.draftAttachments(originalIds);
    const fileInput = this.q<HTMLInputElement>('#file-input').cloneNode() as HTMLInputElement;
    fileInput.removeAttribute('id');
    dialog.dataset.managedConversation = chat.id;
    const attachments = this.el('div','rewrite-attachments');
    const attach = this.button(this.t('Allega file'),()=>this.attachmentDialog('chat',edit),
      {className:'button subtle full rewrite-attach',icon:'paperclip'});
    attach.setAttribute('aria-haspopup','dialog');
    const progress = this.el('p','fine-print');
    progress.setAttribute('role','status');
    const changed = () => text.value !== message.text || files.length !== originalIds.length ||
      files.some((file,index)=>file.id !== originalIds[index]);
    const edit: MessageAttachmentEdit = {
      dialog,files,fileInput,busy:false,
      current: () => dialog.open && stillViewing() && this.attachmentEdit === edit && !this.sending,
      problem: message => { error.hidden = !message; error.textContent = message; error.setAttribute('role','alert'); },
      render: () => {
        if (!dialog.open) return;
        this.editAttachmentList(attachments,message,edit);
        progress.hidden = !edit.busy;
        progress.textContent = edit.busy ? (this.english ? 'Adding files…' : 'Aggiunta file in corso…') : '';
        syncSubmit();
      }
    };
    this.attachmentEdit = edit;
    dialog.addEventListener('close',()=>{
      if (this.attachmentEdit === edit) this.attachmentEdit = undefined;
      if (this.requestedSelection?.edit === edit) this.clearSelectionRequest();
      fileInput.onchange = null;
    },{once:true});
    const syncSubmit = () => {
      save.disabled = !text.value.trim() || !changed() || edit.busy || this.sending;
      attach.disabled = edit.busy || this.sending;
    };
    text.addEventListener('input', syncSubmit);
    text.addEventListener('paste', event => this.pasteImages(event,edit));
    form.append(this.field(this.english ? 'Your message' : 'Il tuo messaggio', text),attachments,attach,fileInput,progress,error,actions);
    body.append(form); edit.render(); text.focus();
    if (files.length < originalIds.length) edit.problem(this.t('File non più disponibile'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!text.value.trim() || !changed() || edit.busy || !edit.current()) return;
      void this.formAction(save, error, async () => {
        const attachmentIds = files.map(file=>file.id);
        if (attachmentIds.length > 12) throw new Error(this.t('Puoi allegare fino a 12 file a un messaggio.'));
        if (this.draftAttachments(attachmentIds).length !== files.length) throw new Error(this.t('File non più disponibile'));
        if (files.filter(file=>file.mime.startsWith('image/')).reduce((sum,file)=>sum+file.bytes,0)>MAX_BINARY_ATTACHMENT_BYTES)
          throw new Error(this.english ? 'The combined image size exceeds 5 MiB.' : 'Le immagini del turno superano complessivamente 5 MiB.');
        const history = asCopy ? chat.messages : chat.messages.slice(0, chat.messages.indexOf(message));
        const { intent, mode } = this.classifyComposerText(text.value, files.length, history);
        const open = this.openChat;
        const canContinue = asCopy && open && ['interrupted','paused'].includes(open.status)
          && open.operations?.some(op => op.state === 'uncertain');
        if (open && !canContinue || this.activeMission) throw new Error(this.english
          ? 'Finish the open activity before replacing this part of the chat.' : 'Concludi le attività aperte prima di sostituire questa parte della chat.');
        const blocker = this.composerBlocker(intent, false, text.value, true);
        if (blocker) throw new Error(blocker.text);
        const approval = this.currentApproval;
        text.readOnly = true; this.sending = true; syncSubmit(); this.updateComposer();
        try {
          const workspaceIsolation = intent.mode === 'mission' ? this.nextWorkspaceIsolation : undefined;
          const scope = this.routingKey, temporary = this.nextRouting.get(scope);
          const run = await this.api.request<Run>('POST', `/api/conversations/${encodeURIComponent(chat.id)}/${asCopy ? 'messages' : 'rewrite'}`, {
            ...this.turnSettings(intent), expectedWorkspace, text: text.value, mode, ...(workspaceIsolation ? { workspaceIsolation } : {}),
            messageId, attachmentIds, expectedHistoryRevision: chat.historyRevision ?? 0, expectedLastMessageId: last.id, ...(asCopy && {asCopy:true})
          });
          if (this.nextRouting.get(scope) === temporary) this.nextRouting.delete(scope);
          if (this.nextApproval === approval) this.nextApproval = undefined;
          if (!stillViewing()) return;
          if (intent.mode === 'mission') this.nextWorkspaceIsolation = undefined;
          this.customParallel = false;
          this.runId = run.id; this.taskId = '';
          dialog.close();
          void this.savePosition();
          await this.loading;
          await this.refresh();
          if (stillViewing()) this.q('#message-input').focus();
        } catch (reason) {
          if (!asCopy && reason instanceof ApiError && reason.code === 'EDIT_PRESERVE_HISTORY') {
            // Ask for explicit confirmation of the changed effect. Never retry a submission here.
            asCopy = true;
            dialog.querySelector('.dialog-header p')!.textContent = copyHint;
            save.textContent = copyLabel;
            throw new Error(this.english ? 'Review the edit and confirm sending it as a new message.'
              : 'Controlla la modifica e conferma l’invio come nuovo messaggio.');
          }
          throw reason;
        } finally {
          text.readOnly = false;
          if (!this.disposed && epoch === this.identityEpoch) { this.sending = false; this.updateComposer(); }
        }
      }).finally(syncSubmit);
    });
  }

  private editAttachmentList(container: HTMLElement, message: ChatMessage, edit: MessageAttachmentEdit): void {
    const {files} = edit;
    const removeAttachment = (file:Artifact) => this.button('',()=>{
      const index = files.findIndex(item=>item.id===file.id);
      if (!edit.current() || index < 0) return;
      files.splice(index,1);
      edit.problem(''); edit.render();
      edit.dialog.querySelector<HTMLButtonElement>('.rewrite-attach')?.focus();
    },{className:'icon-button rewrite-remove',icon:'close',title:this.english ? 'Remove '+file.name : 'Rimuovi '+file.name});
    const images = messageImages({...message,attachmentIds:files.map(file=>file.id)},{
      ...this.viewControls(), artifacts:files, removeAttachment,
      readArtifact:id=>this.api.request<Artifact & {content:string}>('GET','/api/artifacts/'+encodeURIComponent(id)),
      downloadArtifact:this.downloadArtifact.bind(this)
    });
    const chips = this.el('div','attachments-preview');
    for (const file of files) {
      if (images.has(file.id)) continue;
      const chip = this.el('span','attachment-chip');
      const ui = this.viewControls();
      chip.append(attachmentButton(file,ui,ui.openAttachment),removeAttachment(file));
      chips.append(chip);
    }
    const gallery = images.gallery();
    if (gallery) preserveMessageImages(container,gallery);
    container.replaceChildren(...(gallery ? [gallery] : []),...(chips.childElementCount ? [chips] : []));
    container.hidden = !files.length;
  }

  private recoverChatRequest(original: ChatMessage, run?: Run): void {
    const input = this.q<HTMLTextAreaElement>('#message-input');
    const continuation = reachedChatLimit(run);
    const key = this.routingKey, epoch = this.identityEpoch;
    const restore = () => {
      if (this.disposed || epoch !== this.identityEpoch || key !== this.routingKey || this.readingSharedChat) return;
      input.value = continuation ? (this.english
        ? 'Continue the previous task. Check the recorded results and existing changes first. Complete only the remaining work, without repeating completed actions.'
        : 'Riprendi il lavoro precedente. Controlla prima i risultati registrati e le modifiche già presenti. Completa solo ciò che manca, senza ripetere le azioni già eseguite.') : original.text;
      if (continuation && this.conversation?.messages.findLast(m => m.role === 'user')?.id !== original.id) {
        const excerpt = original.text.trim().replace(/\s+/gu,' ');
        input.value += '\n\n' + (this.english ? 'Original request starting with “' : 'Richiesta che iniziava con «') +
          excerpt.slice(0,200) + (excerpt.length > 200 ? '…' : '') + (this.english ? '”' : '»');
      }
      // Older turns could request a search with a button. Keep its recorded query
      // visible and editable when the recovered wording alone would lose it.
      const query = continuation ? undefined : run?.webQuery;
      if (query && webSearchQuery(original.text, undefined, this.conversation?.messages) !== query) {
        const directive = this.english ? `Search the web for ${query}` : `Cerca sul web: ${query}`;
        const recovered = original.text.trim().replace(/[?!.]+$/u, '') === query ? directive : directive + '\n\n' + original.text;
        if (webSearchQuery(recovered) === query) input.value = recovered;
      }
      this.restoreAttachments(continuation ? [] : original.attachmentIds);
      input.dispatchEvent(new this.document.defaultView!.Event('input', { bubbles: true }));
      this.renderAttachments();
      if (continuation || recoverInComposer(run?.errorCode)) input.focus();
      else this.modelDialog();
    };
    if (input.value.trim() || this.composerAttachmentCount) {
      const {dialog,body}=continuation
        ? this.modal(this.english ? 'Draft a continuation' : 'Prepara continuazione',this.english ? 'Replace the current draft with a continuation?' : 'Vuoi sostituire la bozza aperta con una richiesta di continuazione?')
        : this.modal(this.t('Recupera domanda'),this.t('Hai una bozza aperta. Puoi mantenerla o sostituirla con la domanda precedente.'));
      body.append(this.button(this.t('Mantieni bozza'),()=>dialog.close()),
        this.button(this.t('Sostituisci bozza'),()=>{dialog.close();restore();},{className:'button primary'}));
    } else {
      restore();
    }
  }

  private chatResumeAvailability(run: Run): 'ready' | 'editor' | undefined {
    const chat = this.conversation, last = chat?.messages.at(-1), task = run.tasks.at(-1);
    if (!this.canWrite || !chat || chat.ownerId !== this.data?.user.id || run.ownerId !== chat.ownerId ||
        chat.id !== run.conversationId || run.projectId !== this.projectId || !run.sourceMessageId || !run.spec ||
        !chatCanResume(run) || last?.runId !== run.id || (task && task.role !== 'primary') ||
        (run.status === 'failed' && (this.openChat || this.activeMission))) return;
    if (last.id !== run.sourceMessageId && !(last.role === 'assistant' && last.status === 'error' && task)) return;
    return run.spec.editorWorkspace?.sessionId && !this.api.native ? 'editor' : 'ready';
  }

  private resumeModelDialog(run: Run): void {
    if (this.chatResumeAvailability(run) !== 'ready' || this.changingTurns.has(run.conversationId)) return;
    this.modelDialog({resumeFor:run});
  }

  private async changeStoppedTurn(run: Run, action: 'resume' | 'cancel', routeId?: string): Promise<void> {
    const chat = this.conversation, current = this.data?.runs.find(item => item.id === run.id);
    if (!chat || chat.id !== run.conversationId || !current || current.updatedAt !== run.updatedAt ||
        current.status !== run.status || this.sending || this.changingTurns.has(chat.id) || !this.canControlRun(current) ||
        (action === 'resume' ? this.changingAccess.has(chat.id) || this.chatResumeAvailability(current) !== 'ready' : this.stoppedChat?.id !== run.id)) return;
    const epoch = this.identityEpoch;
    const signedIn = () => !this.disposed && epoch === this.identityEpoch;
    const editor = this.api.native && !!current.spec?.editorWorkspace?.sessionId;
    const choice = this.currentApproval;
    // A resumed turn may keep its own grant, never borrow a later one.
    const changed = current.fullAccess?.grantId !== choice?.fullAccessGrantId ||
      !!current.fullAccess && (current.fullAccess.serverExecution !== this.fullAccessGrant?.serverExecution ||
        current.fullAccess.commandPolicy !== this.fullAccessGrant?.commandPolicy ||
        current.fullAccess.expiresAt !== this.fullAccessGrant?.expiresAt);
    const fullAccessGrantId = changed ? undefined : choice?.fullAccessGrantId;
    const permissions = {write: !changed && current.permissions.write && !!choice?.permissions.write,
      commands: !changed && current.permissions.commands && !!choice?.permissions.commands};
    const editorAutomatic = editor && permissions.commands && choice?.automatic && current.spec?.terminal?.kind !== 'trash'
      ? this.editorApprovalFolder : undefined;
    const body = action === 'cancel' ? this.controlRevision(current) : {
      expectedUpdatedAt: current.updatedAt, permissions, ...(routeId ? {routeId} : {}),
      ...(fullAccessGrantId && current.spec?.terminal?.kind !== 'trash' ? {fullAccessGrantId} : {}),
      ...(editor ? { editorScope: null, editorProjectId: current.projectId, editorConversationId: chat.id,
        ...(editorAutomatic ? {editorAutomatic} : {}) } : {})
    };
    this.changingTurns.set(chat.id, action);
    this.updateComposer();
    try {
      if (action === 'resume') {
        this.liveAnswers.forget(chat, this.data);
        for (const task of current.tasks) this.taskProgress.delete(task.id);
      }
      await this.api.request('POST', '/api/runs/' + encodeURIComponent(current.id) + '/' + action, body);
      if (signedIn() && changed && action === 'resume' && this.conversationId === chat.id) this.toast(this.english
        ? 'Full Access changed. This turn resumed with manual approvals.'
        : 'Full Access è cambiato. Turno ripreso con approvazioni manuali.');
      if (signedIn()) await this.refreshThreads(chat.id);
    } catch (error) {
      // The response can be lost after admission. Read the authoritative turn without replaying it.
      if (signedIn()) await this.refreshThreads(chat.id);
      if (signedIn() && this.conversationId === chat.id) this.showBanner(this.errorMessage(error), true);
    } finally {
      if (signedIn()) {
        this.changingTurns.delete(chat.id);
        if (this.conversationId === chat.id) this.updateComposer();
      }
    }
  }

  private async changeQueuedChatModel(run: Run): Promise<void> {
    const scope = this.routingKey, epoch = this.identityEpoch;
    const request = this.conversation?.messages.find(message => message.id === run.sourceMessageId && message.role === 'user');
    if (!request || !this.openChat?.tasks.some(task => task.status === 'queued')) return;
    try {
      await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/cancel`, this.controlRevision(run));
      await this.refresh();
      if (!this.disposed && scope === this.routingKey && epoch === this.identityEpoch) this.recoverChatRequest(request, run);
    } catch (error) { this.showBanner(this.errorMessage(error), true); }
  }

  private chatCommands(directory = false): ComposerCommand[] {
    if (!this.canWrite || !directory && (!this.project || this.choosingHome || this.readingSharedChat)) return [];
    const commands: ComposerCommand[] = [
      { name: 'model', label: this.t('Scegli un modello'), open: () => this.q('#model-picker').click() },
      { name: 'context', label: this.english ? 'View conversation context' : 'Vedi il contesto della conversazione', open: () => this.composerContextDialog() },
      { name: 'status', label: this.english ? 'Model activity, quotas and queues' : 'Attività, quote e code dei modelli', open: () => {
        const epoch = this.identityEpoch, scope = this.routingKey;
        const {dialog,body} = this.modal(this.english ? 'Model status' : 'Stato dei modelli','','chat-status-dialog');
        showChatStatus(dialog,body,this.api,{
          catalog:() => this.data,
          turn:()=>this.stopTarget ?? this.latestRun(),
          usage:()=>void this.usageDialog(),
          language:this.english ? 'en' : 'it', conversationId:this.conversationId,
          media:this.data?.mediaModels ? () => this.media.refresh() : undefined,
          limits:this.project?.chatLimits,
          modelId:this.openChat?.routeId || this.routeId,
          openChat:id => void this.returnToChat(id),
          chatTitle:id => this.data?.conversations.find(c=>c.id===id && c.ownerId===this.data?.user.id)?.title,
          current:() => !this.disposed && epoch === this.identityEpoch && this.canWrite && scope === this.routingKey && !this.readingSharedChat
        });
      } },
      { name: 'journey', label: this.t('Percorso di lavoro'), open: () => this.goToView('journey') },
      { name: 'studio', label: 'Game Studio', open: () => {
        const epoch=this.identityEpoch, scope=this.routingKey;
        const conversation=this.conversationId;
        const {dialog,body}=this.modal('Game Studio','','studio-dialog');
        showStudio(dialog,body,this.api,this.english,()=>!this.disposed && epoch===this.identityEpoch &&
          scope===this.routingKey && this.canWrite && !this.readingSharedChat && conversation===this.conversationId,
          this.chatWorkspace() ?? (this.project && this.workspaceDestination(this.project,this.usesEditorWorkspace)),conversation,this.viewControls());
      } },
    ];
    if (directory ? this.operator : this.canConfigureNextMission) commands.splice(3, 0,
      { name: 'permissions', label: this.t('Autonomia e limiti'), open: () => this.autonomyDialog() });
    return commands;
  }

  private get canConfigureNextMission(): boolean {
    return this.operator && !!this.project && !this.sending && !this.readingSharedChat;
  }

  private reasoningLevels(route?: ModelRoute): string[] {
    return orderedReasoningEfforts(route?.supportedReasoningEfforts ?? [], route?.reasoningEffortFormat === 'toggle');
  }

  private reasoningLabel(level: string, route?: ModelRoute): string {
    if (route?.reasoningEffortFormat === 'toggle') {
      if (level === 'none') return this.english ? 'Off' : 'Disattivato';
      if (level === 'low') return this.english ? 'On' : 'Attivo';
    }
    const labels: Record<string, [string, string]> = {
      none: ['Nessuno', 'None'], minimal: ['Minimo', 'Minimal'], low: ['Basso', 'Low'],
      medium: ['Medio', 'Medium'], high: ['Alto', 'High'], xhigh: ['Extra alto', 'Extra high'], max: ['Massimo', 'Maximum']
    };
    return labels[level]?.[Number(this.english)] ?? level;
  }

  private reasoningPreference(route: ModelRoute): string | null | undefined {
    const draft = this.drafts.get(this.routingKey);
    const saved = this.draftEfforts.get(this.routingKey);
    const preferred = draft?.routeId === route.id && draft.reasoningEffort !== undefined
      ? draft.reasoningEffort
      : saved?.has(route.id) ? saved.get(route.id)
      : this.conversation?.messages.findLast(message => message.role === 'user' && message.routeId === route.id)?.reasoningEffort;
    return preferred === null || preferred && this.reasoningLevels(route).includes(preferred) ? preferred : undefined;
  }

  private updateReasoningSelect(route: ModelRoute | undefined, guide: boolean): void {
    const levels = this.automaticModel ? [] : this.reasoningLevels(route);
    const wrapper = this.q('#effort-control');
    const select = this.q<HTMLSelectElement>('#reasoning-effort');
    wrapper.hidden = !this.project || !levels.length;
    select.disabled = wrapper.hidden || !this.canWrite || this.readingSharedChat || this.sending || guide;
    if (wrapper.hidden || !route) return;
    const defaultEffort = defaultReasoningEffort(route);
    const signature = JSON.stringify([levels, defaultEffort, route.reasoningEffortFormat, this.english]);
    if (select.dataset.options !== signature) {
      wrapper.querySelector('label')!.textContent = this.english ? 'Reasoning' : 'Ragionamento';
      const highest = route.reasoningEffortFormat !== 'toggle' && levels.at(-1) !== 'none' ? levels.at(-1) : undefined;
      select.title = highest ? (this.english ? 'Highest level for this model is ' : 'Livello massimo per questo modello · ') +
        this.reasoningLabel(highest, route) : '';
      const option = (level: string, label: string) => {
        const element = this.el('option', '', label);
        element.value = level;
        if (highest && level === highest && level !== 'max') {
          element.dataset.peak = this.english ? 'Maximum' : 'Massimo';
          element.setAttribute('aria-label', label + ' · ' + element.dataset.peak);
        }
        return element;
      };
      select.replaceChildren(...(defaultEffort ? [] : [option('', this.english ? 'Default' : 'Predefinito')]),
        ...levels.map(level => option(level, this.reasoningLabel(level, route))));
      prepareSelectLabel(select);
      select.dataset.options = signature;
    }
    select.value = this.reasoningPreference(route) ?? defaultEffort ?? '';
  }

  private get queueAvailable(): boolean {
    const chat = this.conversation;
    return !!this.data?.followupQueues && !!chat && chat.ownerId === this.data.user.id && chat.visibility !== 'project';
  }

  private renderFollowupQueue(): void {
    const chatId = this.conversationId, epoch = this.identityEpoch;
    const queue = this.data?.followupQueues?.[chatId];
    const path = '/api/conversations/' + encodeURIComponent(chatId) + '/queue';
    const current = () => !this.disposed && this.identityEpoch === epoch && this.conversationId === chatId;
    const stopped = this.stoppedChat;
    renderFollowups(this.q('#followup-queue'), queue, this.queueAvailable && !!this.openChat && !stopped, this.english, chatId, {
      button:(label, action) => this.button(label, action, {className:'button small subtle', disabled:!this.canWrite}),
      guide: !this.openChat || this.usesEditorWorkspace ? undefined : async (id,revision,undo)=>{
        const run=this.openChat;
        if(!run || !current()) return;
        const apply=async()=>{
          if(!current() || this.openChat?.id!==run.id)return;
          await this.api.request('PATCH',path+'/'+encodeURIComponent(id),{revision,guideRun:undo?'':run.id});
          await this.refreshThreads();
        };
        if (undo) return apply();
        const {dialog,body}=this.modal(this.english?'Add to current work':'Aggiungi al lavoro',
          this.english?'At the next available step the current model will receive this instruction. Further workspace changes will require confirmation. If the turn ends first, the message stays queued.':
            'Al prossimo passaggio utile il modello attuale riceverà questa indicazione. Le nuove modifiche richiederanno conferma. Se il turno finisce prima, il messaggio resterà in coda.');
        body.append(this.button(this.english?'Add instruction':'Aggiungi indicazione', async()=>{await apply();dialog.close();},{className:'button primary'}));
      },
      edit: async id => {
        const url = path + '/' + encodeURIComponent(id);
        const item = await this.api.request<{revision:number;text:string}>('GET', url);
        if (!current()) return;
        const {dialog, body} = this.modal(this.english ? 'Edit queued message' : 'Modifica messaggio in coda');
        const text = this.el('textarea');
        text.value = item.text; text.rows = 7; text.setAttribute('aria-label', this.english ? 'Message' : 'Messaggio');
        body.append(text, this.button(this.english ? 'Save' : 'Salva', async () => {
          if (!current()) return;
          await this.api.request('PATCH', url, {text:text.value, revision:item.revision});
          dialog.close(); await this.refreshThreads();
        }, {className:'button primary'}));
        text.focus();
      },
      remove: async (id, revision) => {
        if (!current()) return;
        await this.api.request('DELETE', path + '/' + encodeURIComponent(id), {revision}); await this.refreshThreads();
      },
      resume: stopped ? undefined : async () => {
        if (!current()) return;
        await this.api.request('POST', path + '/resume', {}); await this.refreshThreads();
      }
    });
  }

  private terminalIntent?: string;

  private composerInput(): void {
    const turn=this.currentOutgoing();
    if (turn && !turn.delivered) turn.nextDraftStarted=true;
    // Typing can change dispatch and validation without changing the model, folder or approvals.
    const intent = this.requestIntent();
    if (intent.terminal?.kind !== this.terminalIntent || this.q<HTMLSelectElement>('#mode-select').value === 'steer') {
      this.updateComposer();
    } else {
      this.updateSendControls(this.q<HTMLTextAreaElement>('#message-input'), intent, false);
      this.resizeComposer?.();
    }
    this.saveDraft();
  }

  private updateSendControls(input: HTMLTextAreaElement, intent: RequestIntent, guide: boolean): void {
    const status=this.statusRequest(input.value);
    const blocker = status && !this.uploadingDraft ? undefined : this.composerBlocker(intent, guide);
    const service = intent.kind === 'service';
    const sendButton = this.q<HTMLButtonElement>('#send');
    const enqueue = this.queueAvailable && !this.stoppedChat && (!!this.openChat || !!this.data?.followupQueues?.[this.conversationId]?.items.length) && !guide;
    const title = this.sending ? (this.english ? 'Sending…' : 'Invio in corso…')
      : status ? (this.english?'Show work status':'Mostra stato del lavoro') : enqueue ? (this.english ? 'Queue message' : 'Accoda messaggio') : guide ? this.t('Invia una nuova istruzione alla squadra') : service ? this.t('Invia al servizio YED1Z') : this.t('Invia all’orchestratore');
    if (sendButton.hasAttribute('aria-busy') !== this.sending) {
      if (this.sending) sendButton.setAttribute('aria-busy', 'true');
      else sendButton.removeAttribute('aria-busy');
      sendButton.replaceChildren(this.icon(this.sending ? 'refresh' : 'up'));
    }
    if (sendButton.title !== title) {
      sendButton.title = title;
      sendButton.setAttribute('aria-label', title);
    }
    const disabled = this.sending || !this.canWrite || !!blocker || !input.value.trim();
    if (sendButton.disabled !== disabled) sendButton.disabled = disabled;
    const next = this.q('#composer-next');
    const notice = blocker ?? (!guide && !this.readingSharedChat ? this.uncertainTurnNotice() ?? this.unansweredTurnNotice() : undefined);
    const hidden = !notice || this.data?.user.id === 'guest';
    if (next.hidden !== hidden) next.hidden = hidden;
    const blockerKey = notice ? JSON.stringify([this.routingKey, this.turnWorkspace(), notice.text, notice.label, notice.key]) : '';
    if (this.composerBlockerKey !== blockerKey) {
      next.replaceChildren();
      if (notice) next.append(this.el('span', '', notice.text));
      next.classList.toggle('has-turn-actions',!!(notice?.turn && (notice.action || notice.resume)));
      if (notice?.turn && (notice.action || notice.resume)) {
        const actions = this.el('div','chat-turn-actions');
        if (notice.resume) actions.append(resumeButton(this.viewControls(),this.english,notice.resume));
        if (notice.resumeWithModel) actions.append(resumeWithModelButton(this.viewControls(),this.english,notice.resumeWithModel));
        if (notice.action) actions.append(this.button(notice.label,notice.action,{className:'button small subtle chat-turn-close',icon:'close'}));
        next.append(actions);
      } else if (notice?.action) next.append(this.button(notice.label, notice.action, { className: 'button small subtle' }));
    }
    this.composerBlockerKey = blockerKey;
  }

  private updateModelQuota(activeRoute?:ModelRoute): void {
    const route=this.automaticModel ? activeRoute : this.route(this.routeId);
    const provider=this.provider(route?.providerId), account=this.account(route?.accountId);
    const user=this.data?.user;
    this.modelQuota.select(user && this.view==='control' && !this.choosingHome && this.project && this.canWrite &&
      !this.readingSharedChat && route?.enabled && !route.archived && provider?.enabled &&
      route.discoveryStatus!=='missing' && account && account.providerId===provider.id && !account.removedAt && !account.accessIssue &&
      (account.status==='ready' || account.status==='cooldown') && inferenceOrigin(provider)==='cloud'
        ? {owner:user.id,id:route.id,providerId:route.providerId,accountId:route.accountId,model:route.model,
          label:this.q('#model-label').textContent || route.label,language:this.english ? 'en':'it'}
        : undefined);
  }

  private updateComposer(): void {
    if (this.mediaChoice?.key !== this.routingKey || !this.canWrite || this.readingSharedChat || this.choosingHome)
      this.mediaChoice = undefined;
    this.renderFollowupQueue();
    this.renderDraftConflict();
    const input = this.q<HTMLTextAreaElement>('#message-input');
    const mode = this.q<HTMLSelectElement>('#mode-select');
    const route = this.route(this.routeId), provider = this.provider(route?.providerId), account = this.account(route?.accountId);
    const personalChat = !this.automaticModel && this.fixedPersonalChat(route);
    const mission = mode.querySelector<HTMLOptionElement>('[value="mission"]')!;
    mission.disabled = !this.operator || personalChat; mission.textContent = this.operator ? this.t('Squadra') : this.t('Squadra · solo operatori');
    mode.querySelector<HTMLOptionElement>('[value="auto"]')!.disabled = personalChat;
    let steer = mode.querySelector<HTMLOptionElement>('[value="steer"]');
    if (this.activeMission && this.operator && this.activeMission.status !== 'deploying' && !this.activeMission.operations?.some(operation => operation.state === 'uncertain')) {
      if (!steer) { steer = this.el('option', '', this.t('Istruzione alla squadra')); steer.value = 'steer'; mode.append(steer); }
    } else if (steer) { if (mode.value === 'steer') mode.value = 'auto'; steer.remove(); }
    if (!this.operator || (personalChat && mode.value !== 'steer')) mode.value = 'chat';
    const intent = this.requestIntent();
    const service = intent.kind === 'service';
    const active = this.stopTarget;
    const guide = mode.value === 'steer' && !service;
    this.renderWorkspaceContext();
    this.updateReasoningSelect(route, guide);
    input.maxLength = guide ? 12000 : conversationMessageChars(this.automaticModel ? undefined : route);
    this.terminalIntent = intent.terminal?.kind;
    this.renderApprovalMode(intent.terminal,guide);
    mode.title = personalChat
      ? account?.teamSubscription ? (this.english ? 'Team subscription' : 'Abbonamento del team')
        : (this.english ? 'Personal profile · direct chat' : 'Profilo personale · chat diretta')
      : this.t('Auto distingue domande e lavoro operativo. Chat risponde direttamente; Squadra pianifica ed esegue.');
    const automatic = this.automaticModel, modelLabel = this.q('#model-label'), modelPicker = this.q('#model-picker');
    const routing = this.routing;
    const showAccount = routing.strategy === 'pinned' && !account?.teamSubscription && provider?.kind !== 'antigravity' && !provider?.claudeSubscription;
    const modelName = this.inferenceModelLabel(route, route && (showAccount || !provider ? route.label : modelPresentation(route, provider).label));
    const selectedModel = showAccount && modelName ? [modelName, account?.label].filter(Boolean).join(' · ') : modelName;
    const agents = active?.tasks.filter(task=>task.status==='running');
    const activeRoute = agents?.length === 1 ? this.route(agents[0]!.routeId) : undefined;
    const preference = routing.intelligent && this.intelligenceLabel(routing.intelligent);
    const temporary = this.nextRouting.has(this.routingKey) ? this.english ? 'Next turn' : 'Prossimo turno' : '';
    const display = automatic ? [this.t('Modello automatico'), agents && agents.length > 1
      ? agents.length + (this.english?' agents':' agenti') : this.inferenceModelLabel(activeRoute) ?? preference].filter(Boolean).join(' · ')
      : selectedModel ?? (this.shortcutProvider ? this.t('Seleziona modello') : this.t('Collega un modello'));
    modelLabel.textContent = [temporary,display].filter(Boolean).join(' · ');
    modelPicker.title = [modelLabel.textContent,!automatic && preference].filter(Boolean).join(' · ');
    this.updateModelQuota(activeRoute);
    const media = this.q('#media-choice');
    media.hidden = !this.mediaChoice;
    const choice = this.mediaChoice, mediaName = this.data?.mediaModels?.find(model => model.id === choice?.id)?.name ?? choice?.id;
    media.querySelector('span')!.textContent = choice ? this.t`Prossimo messaggio · ${mediaName}` : '';
    const clear = media.querySelector('button')!;
    clear.disabled = this.sending;
    clear.title = this.t('Rimuovi il generatore');
    clear.setAttribute('aria-label',clear.title);
    this.updateContextMeter(automatic ? undefined : route, automatic);
    const currentOrigin = automatic ? activeRoute ? inferenceOrigin(this.provider(activeRoute.providerId)) : undefined
      : route ? inferenceOrigin(provider) : undefined;
    const badge = modelPicker.querySelector<HTMLElement>('.inference-origin');
    if (badge?.dataset.inferenceOrigin !== currentOrigin || badge?.lang !== this.document.documentElement.lang) {
      badge?.remove();
      if (currentOrigin) {
        const indicator = this.inferenceBadge(currentOrigin, true);
        indicator.lang = this.document.documentElement.lang;
        modelLabel.before(indicator);
      }
    }
    const activeMissionBadge = this.q<HTMLElement>('#active-mission-model');
    const activeMissionRoute = this.activeMission && this.activeMission.routeId && this.activeMission.routeId !== 'service'
      ? this.route(this.activeMission.routeId)
      : undefined;
    if (activeMissionRoute && (automatic || activeMissionRoute.id !== this.routeId)) {
      const missionProvider = this.provider(activeMissionRoute.providerId);
      const missionLabel = this.inferenceModelLabel(activeMissionRoute, missionProvider ? modelPresentation(activeMissionRoute, missionProvider).label : activeMissionRoute.label);
      activeMissionBadge.textContent = (this.english ? 'Active mission: ' : 'Missione attiva: ') + missionLabel;
      activeMissionBadge.title = activeMissionBadge.textContent;
      activeMissionBadge.hidden = false;
    } else {
      activeMissionBadge.textContent = '';
      activeMissionBadge.removeAttribute('title');
      activeMissionBadge.hidden = true;
    }
    this.q<HTMLButtonElement>('#send').hidden = false; this.q<HTMLButtonElement>('#stop').hidden = !active;
    this.q<HTMLButtonElement>('#stop').disabled = this.sending && !this.outgoing?.delivered;
    this.q<HTMLButtonElement>('#attach-file').disabled = !this.project || !this.canWrite;
    this.updateSendControls(input, intent, guide);
    this.composerShortcuts.sync();
    this.renderInlineApprovals();
    this.resizeComposer?.();
  }

  private classifyComposerText(text: string, attachmentCount: number, rewriteHistory?: ChatMessage[]) {
    const selected = this.q<HTMLSelectElement>('#mode-select').value;
    if (selected !== 'steer' && this.nextBackground?.key === this.routingKey && this.operator)
      return { mode:'mission' as const, intent:classifyRequest(text,{mode:'mission',attachmentCount}) };
    let mode: RequestedMode = selected === 'steer' ? 'auto' : selected as RequestedMode;
    const workspaceTools = this.operator && (!!this.project?.targetId && (!!this.project.serverId || !!this.conversation?.serverScope) ||
      this.usesEditorWorkspace && this.host?.trusted === true &&
      (!!this.project?.editorFolder && !this.project.targetId || !!this.editorHostFolder()?.path));
    const models = this.data?.mediaModels;
    const choice = !rewriteHistory && this.mediaChoice?.key === this.routingKey
      ? models?.find(model => model.id === this.mediaChoice?.id) : undefined;
    const options = { attachmentCount, explicitModel: !this.automaticModel && !!this.routeId,
      webHistory:rewriteHistory ?? this.conversation?.messages, workspaceTools, media:choice?.types ?? !!models?.length };
    if (mode === 'chat' && this.operator && !workspaceTools && classifyRequest(text, {...options, mode: 'auto'}).mode === 'mission') mode = 'auto';
    return { mode, intent: classifyRequest(text, {...options, mode}) };
  }

  private requestIntent() {
    return this.classifyComposerText(this.q<HTMLTextAreaElement>('#message-input').value, this.selectedAttachments.length).intent;
  }

  private needsControlledReviewer(primary: ModelRoute): boolean {
    if (!this.data?.workbenchFeatures?.isolatedAntigravityText) return false;
    const reviewer = this.route(this.project?.routes.reviewer || primary.id);
    const source = this.provider(reviewer?.providerId);
    if (!reviewer || source?.kind !== 'antigravity' || this.isolatedMission(reviewer)) return false;
    const policy = this.routing;
    if (policy.strategy === 'pinned') return true;
    return !this.data.models.some(route => {
      const provider = this.provider(route.providerId);
      const account = this.account(route.accountId);
      if (!provider?.enabled || !account || account.providerId !== provider.id || account.status === 'error') return false;
      if (!this.usableRoute(route,false,false) || !this.routeCompatible(route)) return false;
      if ((route.effectiveCapabilities ?? route.capabilities).length && !(route.effectiveCapabilities ?? route.capabilities).includes('chat')) return false;
      return policy.accountSelection === 'same-model' ? providerModelIdentity(route,provider,this.data?.resourceGroups) === providerModelIdentity(reviewer,source,this.data?.resourceGroups) : policy.fallbackRouteIds.includes(route.id);
    });
  }

  // A failure before the first assistant message has no inline recovery card.
  // Leave the composer usable, just like other settled failures.
  private unansweredTurnNotice(): ComposerNotice | undefined {
    const last = this.conversation?.messages.at(-1);
    if (last?.role !== 'user' || !last.runId) return;
    const run = this.data?.runs.find(item => item.id === last.runId);
    if (run?.status !== 'failed') return;
    const resume = this.chatResumeAvailability(run);
    if (!resume) return;
    return {
      turn:true, text:resumeHint(run,this.english,resume === 'editor'), label:'',
      key:JSON.stringify([run.id,run.updatedAt,resume]),
      resume: resume === 'ready' ? () => this.changeStoppedTurn(run,'resume') : undefined,
      resumeWithModel: resume === 'ready' ? () => this.resumeModelDialog(run) : undefined
    };
  }

  private uncertainTurnNotice(): ComposerNotice | undefined {
    const run = this.stoppedChat;
    const operation = run?.operations?.find(item => item.state === 'uncertain');
    if (!run || !operation) return;
    const canClose = this.canControlRun(run);
    return {
      turn:true,
      text: this.english ? 'Outcome unconfirmed. You can send a new request. YED1Z won’t retry this operation automatically.'
        : 'Esito non confermato. Puoi inviare una nuova richiesta. YED1Z non ripeterà l’operazione in automatico.',
      label:this.english ? 'Close turn' : 'Chiudi turno',
      key:JSON.stringify([run.id, operation.id, run.updatedAt, canClose]),
      action:canClose ? () => this.changeStoppedTurn(run,'cancel') : undefined
    };
  }

  private composerBlocker(intent: ReturnType<typeof classifyRequest>, guide: boolean, text = this.q<HTMLTextAreaElement>('#message-input').value, editing = false): ComposerNotice | undefined {
    if (this.choosingHome) return { text:this.t('Scegli un server e una conversazione.'), label:'' };
    if (this.changingAccess.has(this.conversationId)) return {text:this.english ? 'Updating approvals…' : 'Aggiornamento delle approvazioni…',label:''};
    if (!editing && this.unavailableAttachments.length) return {
      text:this.english ? 'Check the unavailable attachment or remove it before sending.' : 'Verifica l’allegato non disponibile o rimuovilo prima di inviare.',
      label:this.t('Riprova'), action:()=>this.refreshThreads()
    };
    if (!editing && this.uploadingDraft) return { text:this.english ? 'Adding files…' : 'Aggiunta file in corso…', label:'' };
    if (!this.project && this.serverConversationMode()) return { text:this.t('Scegli un server e una conversazione.'), label:this.t('Scegli un server'), action:()=>this.openHome() };
    if (!this.project) return { text: this.t('Scegli un server e crea un progetto per iniziare.'), label: this.t('Crea progetto'), action: this.canWrite ? () => this.projectDialog() : undefined };
    const changing = this.changingTurns.get(this.conversationId);
    if (changing) return { text: changing === 'resume'
      ? (this.english ? 'Resuming turn…' : 'Ripresa del turno in corso…')
      : (this.english ? 'Closing turn…' : 'Chiusura del turno in corso…'), label:'' };
    const stopped = this.stoppedChat;
    if (stopped && !guide && !this.readingSharedChat && !stopped.operations?.some(item => item.state === 'uncertain')) {
      const resume = this.chatResumeAvailability(stopped);
      const canClose = this.canControlRun(stopped);
      return {
        turn:true,
        text: resume ? resumeHint(stopped,this.english,resume === 'editor')
          : this.english ? 'Close the previous turn to continue. No action will be repeated.' : 'Chiudi il turno precedente per continuare. Nessuna azione verrà ripetuta.',
        label: this.english ? 'Close turn' : 'Chiudi turno',
        key: JSON.stringify([stopped.id, stopped.updatedAt, resume, canClose]),
        resume: resume === 'ready' ? () => this.changeStoppedTurn(stopped,'resume') : undefined,
        resumeWithModel: resume === 'ready' ? () => this.resumeModelDialog(stopped) : undefined,
        action: canClose ? () => this.changeStoppedTurn(stopped,'cancel') : undefined
      };
    }
    const runningChat = stopped ? undefined : this.openChat;
    const workspace = this.chatWorkspace();
    if (workspace?.blocked) return {text:workspace.notice!,label:''};
    const key = this.routingKey, draft = this.drafts.get(key), current = this.turnWorkspace();
    if (!editing && text.trim() && current && draft?.expectedWorkspace && draft.expectedWorkspace !== current) {
      return {
        text:draft.expectedWorkspace === 'unverified'
          ? (this.english ? 'This draft has no recorded workspace. Check the server and folder above.' : 'Questa bozza non ha un workspace registrato. Controlla server e cartella nella testata.')
          : (this.english ? 'The workspace changed after you started this draft. Check the server and folder above.' : 'Il workspace è cambiato dopo la creazione della bozza. Controlla server e cartella nella testata.'),
        label:this.english ? 'Use the displayed workspace' : 'Usa il workspace mostrato',
        action:() => {
          if (this.routingKey !== key || this.turnWorkspace() !== current) { this.updateComposer(); return; }
          this.drafts.set(key,{...draft,expectedWorkspace:current});
          this.saveDraft(); this.updateComposer();
        }
      };
    }
    const route = this.route(this.routeId);
    if (this.currentRun && this.currentRun.ownerId !== this.data?.user.id && !this.conversation) return {text: this.english ? 'This shared mission has a private conversation. Use task discussions or open your own conversation.' : 'La conversazione di questa missione condivisa è privata. Usa le discussioni delle attività o apri una tua conversazione.', label: this.t('Nuova conversazione'), action: () => { void this.newConversation(); }};
    const maxChars = guide ? 12000 : conversationMessageChars(this.automaticModel ? undefined : route);
    if (text.length > maxChars)
      return { text: this.t`Il testo supera il limite di ${maxChars.toLocaleString(this.document.documentElement.lang)} caratteri per ${guide ? this.t('questa istruzione') : this.t('il modello selezionato')}.`, label: '' };
    if (this.shortcutProvider && intent.terminal?.kind !== 'trash') {
      const choices = this.shortcutRoutes(this.shortcutProvider);
      if (!choices.some(choice => choice.id === this.routeId)) {
        if (choices.length) return {text: this.t('Seleziona un modello per questo collegamento.'), label: this.t('Seleziona modello'), action: () => this.modelDialog(undefined, undefined, this.shortcutProvider)};
        return {text: this.t`Nessun modello utilizzabile per ${this.shortcutModel || this.shortcutProvider} in questo progetto. Controlla connessione, accesso e workspace.`, label: this.t('Apri Account e connessioni'), action: () => this.setView('connections', false)};
      }
    }
    if (!editing && this.mediaChoice?.key === this.routingKey) {
      if (!this.data?.mediaModels?.some(model => model.id === this.mediaChoice?.id))
        return {text:this.t('Generatore non disponibile. Rimuovilo o scegline un altro.'),label:this.t('Scegli modello'),action:()=>this.modelDialog()};
      if (guide || intent.mode === 'mission')
        return {text:this.t('Per inviare alla squadra, rimuovi il generatore.'),label:''};
    }
    if (intent.kind === 'service' || guide) return;
    if (this.editorWorkspaceEnabled && this.host?.trusted === false) return {
      text: this.english ? 'VS Code is in Restricted Mode. Open Manage Workspace Trust to send messages.' : 'VS Code è in modalità con restrizioni. Apri Gestisci attendibilità area di lavoro per inviare messaggi.',
      label: ''
    };
    const useEditor = this.usesEditorWorkspace && !(intent.mode === 'mission' && this.nextBackground?.key === this.routingKey);
    if (intent.terminal || intent.workspaceInspection) {
      if (!this.project.targetId && this.project.editorFolder && !useEditor)
        return {text:this.t('Apri il progetto in YED1Z su VS Code per lavorare sui file di questo computer.'), label:''};
      if (!this.project.targetId && !this.project.editorFolder && !useEditor)
        return {text:intent.workspaceInspection ? this.t('Collega la cartella di lavoro per consultare i suoi file.')
          : this.english ? 'Connect a working folder to use its terminal.' : 'Collega una cartella di lavoro per usare il terminale.',
          label:this.t('Collega una cartella'), action:() => this.setDefaultFolder(this.projectId)};
    }
    if (useEditor && (intent.mode === 'mission' || intent.workspaceInspection || intent.terminal) &&
        !(this.project.editorFolder && !this.project.targetId) && this.host?.folders?.length === 0)
      return {text:this.english ? 'Open a workspace in this VS Code window to use filesystem tools.' : 'Apri un workspace in questa finestra di VS Code per usare gli strumenti sui file.',label:''};
    if (intent.terminal?.kind === 'trash') {
      if (!this.operator || this.data?.user.role !== 'admin' && this.project.ownerId !== this.data?.user.id)
        return {text:this.english ? 'The workspace owner or an administrator can move files to trash.' : 'Il titolare della cartella o un amministratore può spostare file nel cestino.',label:''};
      if (!this.queueAvailable && runningChat) return {text:this.t('Una risposta è già in corso in questa conversazione.'),label:''};
      return;
    }
    if (intent.mode === 'mission' && !useEditor && this.project.editorFolder && !this.project.targetId)
      return {text:this.t('Apri il progetto in YED1Z su VS Code per lavorare sui file di questo computer.'),label:''};
    if (intent.mode === 'mission' && !useEditor &&
        (!this.project.targetId || !this.project.verifyRecipeIds.length &&
          (this.approvalPermissions.deploy || !canVerifyWorkspacePaths(text, this.project, this.nextWorkspaceIsolation)))) {
      return { text: !this.project.targetId ? this.t('Scegli dove eseguire la missione.') : this.t('Scegli almeno una verifica per avviare la missione.'),
        label: this.t('Configura workspace e verifiche'), action: () => this.projectDialog(this.project, 'execution') };
    }
    if ((!this.queueAvailable || !text.trim()) && intent.mode === 'chat' && runningChat?.phase.startsWith('Attesa modello') && runningChat.tasks.some(task => task.status === 'queued')) {
      const active = runningChat;
      return {text: active.phase, label: this.t('Annulla attesa e scegli modello'), action: () => { void this.changeQueuedChatModel(active); }};
    }
    if (this.routing.intelligent?.preference === 'local-only' && (this.automaticModel
      ? !this.data?.models.some(model=>this.usableRoute(model) && inferenceOrigin(this.provider(model.providerId))==='local')
      : route && inferenceOrigin(this.provider(route.providerId)) !== 'local'))
      return {text:this.english ? 'Local only is active. Select a local model or change priority.' : 'È attivo Solo locale. Scegli un modello locale o cambia priorità.',
        label:this.t('Scegli modello'),action:()=>this.modelDialog()};
    if (this.automaticModel && this.data?.models.some(model => !this.provider(model.providerId)?.claudeSubscription && this.usableRoute(model))) {
      if (!this.queueAvailable && intent.mode === 'chat' && runningChat) return { text: this.t('Una risposta è già in corso in questa conversazione.'), label: this.t('Mostra attività'), action: () => this.openRun(runningChat, 'control') };
      if (intent.mode === 'mission' && this.activeMission) return { text: this.t('In questa conversazione c’è già una missione aperta.'), label: this.t('Apri missione'), action: () => this.openRun(this.activeMission!, 'control') };
      return;
    }
    const selectedProvider = this.provider(route?.providerId);
    const quotaSelection = route && intent.mode === 'chat' && this.quotaLimitedChat(route);
    if (route && !quotaSelection && (this.includedCodex(selectedProvider) || selectedProvider?.claudeSubscription)) {
      const reason = this.personalSubscriptionReason(route);
      if (reason) return { text:reason, label:this.t('Apri Account e connessioni'), action:()=>this.setView('connections') };
    }
    if (this.routeId && (!route || !quotaSelection && !this.usableRoute(route))) return {text:this.t('Il modello selezionato non è disponibile in questa conversazione.'),label:this.t('Scegli modello'),action:()=>this.modelDialog()};
    if (!route || !quotaSelection && !this.usableRoute(route)) return { text: this.t('Collega un modello per la prima chat. Saluti, aiuto e stato sono già disponibili.'), label: this.t('Collega modello'), action: this.canWrite ? () => this.connectionDialog() : undefined };
    const workspaceTextTools = intent.mode === 'mission' && this.workspaceTextTools(route);
    if (intent.mode === 'mission' && !workspaceTextTools && this.account(route.accountId)?.accessPolicy?.permissions.orchestrate === false) return {text: this.account(route.accountId)!.accessPolicy!.reason, label: this.english ? 'Choose an orchestration provider' : 'Scegli un provider per la squadra', action: () => this.modelDialog()};
    if (this.account(route.accountId)?.accessPolicy?.permissions.rotate === false && this.routing.strategy !== 'pinned') return {text: this.english ? 'This personal provider requires a fixed account. Your existing automatic routing preference has been kept.' : 'Questo provider personale richiede un account fisso. La tua preferenza di routing automatico è stata conservata.', label: this.english ? 'Use fixed account' : 'Usa account fisso', action: () => { this.routingOverrides.set(this.routingKey,{strategy:'pinned',fallbackRouteIds:[]}); this.saveDraft(); this.updateComposer(); }};
    if (intent.mode === 'mission' && this.activeMission) return { text: this.t('In questa conversazione c’è già una missione aperta.'), label: this.t('Apri missione'), action: () => this.openRun(this.activeMission!, 'control') };
    if (intent.mode === 'mission' && this.needsControlledReviewer(route) &&
      !(workspaceTextTools && (this.project.routes.reviewer || route.id) === route.id)) {
      return {text:this.t('La missione richiede un revisore che possa leggere il workspace. Antigravity è configurato per la chat o lo sviluppo.'),label:this.t('Imposta il revisore in Agenti'),action:() => {
        this.setView('agents');
        this.root.querySelector<HTMLSelectElement>('#agent-pick-reviewer')?.focus();
      }};
    }
    if (!this.queueAvailable && intent.mode === 'chat' && runningChat) return { text: this.t('Una risposta è già in corso in questa conversazione.'), label: '' };
    const currentProvider = this.provider(route.providerId);
    const familyIsCompatible = this.routing.accountSelection === 'same-model' && currentProvider && this.data?.models.some(other => {
      const provider = this.provider(other.providerId);
      return provider?.enabled && this.account(other.accountId)?.providerId === provider.id && this.usableRoute(other) && this.routeCompatible(other,useEditor) && providerModelIdentity(route,currentProvider,this.data?.resourceGroups) === providerModelIdentity(other,provider,this.data?.resourceGroups);
    });
    if (!this.routeCompatible(route,useEditor) && !familyIsCompatible && (this.routing.strategy === 'pinned' || !this.routing.fallbackRouteIds.some(id => { const alternative = this.route(id); return !!alternative && this.routeCompatible(alternative,useEditor); }))) return { text: this.nativeWorkspaceReason(useEditor), label: this.t('Scegli modello'), action: () => this.modelDialog() };
  }

  private renderTeam(): void {
    const run = this.drawerMission;
    if (run && run.ownerId !== this.data?.user.id && this.data?.workbenchFeatures?.runGrants) void this.loadRunAccess(run);
    const approvals = this.data?.approvals.filter(item => item.status === 'pending' && item.projectId === this.projectId && item.runId === run?.id) ?? [];
    renderTeamPanel(this.q('#team-body'), this.agentViewControls(), {
      run, selectedTaskId: this.taskId, width: this.win.innerWidth, canWrite: this.canControlRun(run),
      approvals: approvals.map(item => this.approvalElement(item)),
      routeLabel: id => this.route(id)?.label, runAction: this.runAction.bind(this), steerDialog: this.steerDialog.bind(this),
      accessDialog: this.data?.workbenchFeatures?.runGrants ? this.runAccessDialog.bind(this) : undefined,
      openReleases: () => this.setView('releases'), renderRunOperations: this.renderRunOperations.bind(this),
      selectTask: id => {
        this.taskId = id; this.taskTab = 'output'; this.renderTeam();
        this.q('#task-detail').querySelector<HTMLElement>('.task-detail-back')?.focus({ preventScroll: true });
      },
    });
    const detail = this.q('#task-detail');
    if (run) this.renderTaskDetail(detail, run);
    else { detail.replaceChildren(); detail.hidden = true; }
  }

  private renderTaskDetail(target = this.q('#task-detail'), run = target.id === 'task-detail' ? this.drawerMission : this.currentRun, historical = false): void {
    const redraw = () => { if (this.view === 'journey') this.renderPage(); else this.renderTeam(); };
    const drawer = target.id === 'task-detail';
    renderAgentDetail(target, this.agentViewControls(), {
      selectedTaskId: this.taskId, tab: this.taskTab, drawer, historical, run, project: this.project, data: this.data, operator: this.canControlRun(run),
      route: this.route.bind(this), account: this.account.bind(this), progress: this.taskProgress.get(this.taskId),
      events: [...(run ? this.runEvents(run.id) : []), ...this.events.filter(item => item.id === 0)], journeyEventId: this.journeyEventId,
      close: () => {
        const previous = this.taskId;
        this.taskId = ''; redraw();
        if (drawer) {
          const task = Array.from(this.q('#team-body').querySelectorAll<HTMLButtonElement>('[data-task-id]')).find(item => item.dataset.taskId === previous);
          (task ?? this.q('#close-team')).focus();
        }
      },
      selectTab: tab => { this.taskTab = tab; this.renderTaskDetail(target, run, historical); },
      copyText:this.copyChatText.bind(this),
      contextElement: this.contextElement.bind(this), modelDialog: this.modelDialog.bind(this), taskAction: this.taskAction.bind(this),
      readEvidence: id => this.api.request<Evidence>('GET', '/api/evidence/' + encodeURIComponent(id)),
      taskSteerDialog: this.taskSteerDialog.bind(this), textDialog: this.textDialog.bind(this), openArtifact: this.openArtifact.bind(this),
      discussion: this.data?.workbenchFeatures?.taskMailbox ? (parent, run, task) => this.renderTaskDiscussion(parent, run, task) : undefined,
    });
  }

  private renderTaskDiscussion(parent: HTMLElement, run: Run, task: AgentTask): void {
    if (!this.data?.workbenchFeatures?.taskMailbox) {
      parent.append(this.el('p','fine-print',this.english ? 'This coordinator does not expose a task mailbox.' : 'Questo coordinator non espone una mailbox delle attività.')); return;
    }
    const key = [this.identityEpoch, run.id, task.id, this.document.documentElement.lang].join(':');
    let mailbox = this.taskMailboxes.get(key);
    if (!mailbox) {
      const epoch = this.identityEpoch;
      mailbox = createTaskMailbox({ ui: this.viewControls(), api: this.api, run, task, userId: this.data.user.id,
        current: () => !this.disposed && this.identityEpoch === epoch && !!this.data?.projects.some(project => project.id === run.projectId),
        canSend: () => this.canControlRun(this.data?.runs.find(item => item.id === run.id)) && !closedRunStatuses.has(this.data?.runs.find(item => item.id === run.id)?.status ?? run.status),
        revision: () => this.controlRevision(this.data?.runs.find(item => item.id === run.id)),
      }); this.taskMailboxes.set(key, mailbox);
    }
    parent.append(mailbox.element); void mailbox.refresh();
  }

  private async loadRunAccess(run: Run): Promise<void> {
    if (!this.data?.workbenchFeatures?.runGrants || this.runAccess.has(run.id) || this.runAccessLoading.has(run.id)) return;
    const epoch = this.identityEpoch; this.runAccessLoading.add(run.id);
    try {
      const access = await this.api.request<RunAccessView>('GET', `/api/runs/${encodeURIComponent(run.id)}/grants`);
      if (this.disposed || epoch !== this.identityEpoch || !this.data?.runs.some(item => item.id === run.id)) return;
      this.runAccess.set(run.id, access); this.renderTeam(); this.renderInlineApprovals(); if (this.view === 'journey') this.renderPage();
    } catch { /* Controls remain disabled until the server grants access. */ }
    finally { if (epoch === this.identityEpoch) this.runAccessLoading.delete(run.id); }
  }

  private runAccessDialog(run: Run): void {
    const { dialog, body } = this.modal(this.t(run.mode === 'mission' ? 'Accesso alla missione' : 'Accesso all’attività'), this.runConversationTitle(run));
    dialog.dataset.runAccess = run.id; const epoch = this.identityEpoch;
    renderRunAccess({ body, ui: this.agentViewControls(), api: this.api, run,
      current: () => !this.disposed && dialog.open && epoch === this.identityEpoch && !!this.data?.runs.some(item => item.id === run.id),
      changed: access => { this.runAccess.set(run.id, access); this.renderTeam(); this.renderInlineApprovals(); },
    });
  }

  private async returnToChat(id:string, approval?:Approval):Promise<void> {
    const data=this.data;
    if(!data || !this.canWrite) return;
    const owner=data.user.id, epoch=this.identityEpoch, key=this.routingKey, view=this.view;
    const current=()=>!this.disposed && epoch===this.identityEpoch && key===this.routingKey && this.view===view && this.data?.user.id===owner;
    try {
      const loaded=data.conversations.find(chat=>chat.id===id);
      if(!loaded && !data.chatArchive?.ids.includes(id)) throw new Error();
      const [chat,run]=await Promise.all([
        loaded ?? this.api.request<Conversation>('GET','/api/conversations/'+encodeURIComponent(id)+'/window'),
        approval && (data.runs.find(run=>run.id===approval.runId) ?? this.api.request<Run>('GET','/api/runs/'+encodeURIComponent(approval.runId)))
      ]);
      if(!current()) return;
      const latest=this.data!;
      if(chat?.id!==id || chat.ownerId!==owner || !latest.projects.some(project=>project.id===chat.projectId) ||
          latest.chatArchive && !latest.chatArchive.ids.includes(id)) throw new Error();
      if(approval && (!run || run.id!==approval.runId || run.conversationId!==id || run.projectId!==chat.projectId ||
          run.ownerId!==owner || !this.canControlRun(run,'approve'))) throw new Error();
      if(!latest.conversations.some(item=>item.id===id)) latest.conversations.push(chat);
      if(run && !latest.runs.some(item=>item.id===run.id)) latest.runs.push(run);
      this.selectConversation(latest.conversations.find(item=>item.id===id)!);
      if(!approval) return;
      await this.preparation.ready;
      if(this.disposed || this.identityEpoch!==epoch || this.conversationId!==id) return;
      const card=Array.from(this.q('#inline-approvals').querySelectorAll<HTMLElement>('[data-approval-id]'))
        .find(node=>node.dataset.approvalId===approval.id);
      if(!card) { this.toast(this.english?'Request no longer pending.':'La richiesta non è più in attesa.'); return; }
      card.scrollIntoView?.({block:'nearest'});
      card.querySelector('summary')?.focus({preventScroll:true});
    } catch { if(current()) this.showBanner(this.t('Conversazione non disponibile.'),true); }
  }

  private personalApprovals() {
    const data=this.data;
    if(!data || !this.operator) return [];
    const runs=new Map(data.runs.map(run=>[run.id,run]));
    const other=new Map(data.approvalThreads?.map(item=>[item.runId,item.conversationId]));
    return data.approvals.flatMap(a=>{
      if(a.ownerId!==data.user.id || a.status!=='pending' || !(Date.parse(a.expiresAt)>Date.now())) return [];
      const run=runs.get(a.runId);
      if(run && (run.projectId!==a.projectId || run.ownerId!==data.user.id)) return [];
      const chat=run?.conversationId ?? other.get(a.runId);
      return chat ? [{a,chat,run}] : [];
    }).sort((a,b)=>Date.parse(a.a.expiresAt)-Date.parse(b.a.expiresAt));
  }

  private showApprovalList() {
    const epoch=this.identityEpoch;
    const {dialog,body}=this.modal(this.english?'Awaiting approval':'Da approvare','','approval-inbox-list');
    const alerts=this.approvalAlerts.control(this.english);
    if(alerts) body.append(alerts);
    const render=()=>{
      if(epoch!==this.identityEpoch || !dialog.open || !this.operator) {dialog.close();return;}
      const pending=this.personalApprovals();
      const entries=new Set(pending.map(item=>item.a.id));
      for(const row of body.querySelectorAll<HTMLButtonElement>('[data-request]')) {
        if(entries.has(row.dataset.request!) || row.disabled) continue;
        const item=this.data?.approvals.find(a=>a.id===row.dataset.request);
        row.disabled=true;
        row.textContent=item?.status==='approved' ? (this.english?'Approved':'Approvata') :
          item?.status==='denied' ? (this.english?'Denied':'Negata') :
          item && (item.status==='expired' || Date.parse(item.expiresAt)<=Date.now()) ? (this.english?'Expired':'Scaduta') :
          (this.english?'Request unavailable':'Richiesta non disponibile');
        row.setAttribute('role','status');
      }
      for(const {a,chat,run} of pending) {
        if(Array.from(body.querySelectorAll<HTMLElement>('[data-request]')).some(row=>row.dataset.request===a.id)) continue;
        const title=this.data?.conversations.find(c=>c.id===chat)?.title || (this.english?'Open chat':'Apri chat');
        const project=this.data?.projects.find(p=>p.id===a.projectId);
        const label=run && this.serverLabels.runTarget(run) || project?.name;
        const button=this.el('button','approval-inbox-item');
        button.type='button'; button.dataset.request=a.id;
        button.append(this.el('strong','',[title,label].filter(Boolean).join(' · ')), this.el('bdi','',a.title),
          this.el('small','',(this.english?'Expires ':'Scade ')+this.dateTime(a.expiresAt)));
        button.onclick=()=>{dialog.close(); void this.returnToChat(chat,a);};
        body.append(button);
      }
    };
    this.approvalList=render;
    dialog.addEventListener('close',()=>{if(this.approvalList===render) this.approvalList=undefined;},{once:true});
    render();
  }

  private renderApprovalInbox() {
    clearTimeout(this.approvalExpiry);
    const button=this.q('#approval-inbox');
    const items=this.personalApprovals(), first=items[0]?.a;
    this.approvalAlerts.update(this.operator?this.data?.user.id:undefined,items.map(item=>item.a.id),this.english);
    button.hidden=!first;
    if(first) {
      const label=this.english?'Awaiting approval':'Da approvare';
      const expiry=(this.english?'Expires ':'Scade ')+this.dateTime(first.expiresAt);
      const title=label+' · '+items.length+' · '+expiry;
      if(button.title!==title || !button.childElementCount) {
        button.title=title; button.setAttribute('aria-label',title);
        button.replaceChildren(this.icon('shield'),this.el('span','',label),this.el('strong','',String(items.length)),this.el('small','',expiry));
      }
      this.approvalExpiry=setTimeout(()=>this.renderInlineApprovals(),Math.min(2_147_483_647,Math.max(1,Date.parse(first.expiresAt)-Date.now())));
    }
    this.approvalList?.();
  }

  private renderInlineApprovals(): void {
    this.renderApprovalInbox();
    const panel = this.q('#inline-approvals');
    const approvals = this.data?.approvals.filter(item => this.canApproveInComposer(item)) ?? [];
    panel.hidden = !approvals.length;
    const epoch = this.identityEpoch, chat = this.conversationId;
    const runFor = (item:Approval) => this.data?.runs.find(run => run.id === item.runId);
    const groups = downloadGroups(approvals.flatMap(a => a.download ? pendingDownload(a,runFor(a)) ?? [] : []));
    const key = JSON.stringify([epoch, chat, this.english, approvals.map(item => item.id), groups]);
    if (key === this.inlineApprovalKey) return;
    this.inlineApprovalKey = key;
    const active = () => !this.disposed && epoch === this.identityEpoch && chat === this.conversationId;
    const reviews = groups.map(files => downloadReviewButton({
      root:this.root, ui:this.viewControls(), files, server:this.serverLabels.target(files[0].targetId) ?? files[0].targetId,
      current:id => {
        const a = this.data?.approvals.find(item => item.id === id);
        return active() && a && this.canApproveInComposer(a) ? pendingDownload(a,runFor(a)) : undefined;
      },
      approve:id => this.decideApproval(id,true),
      refresh:async message => {
        if (!active()) return;
        if (message) this.toast(message);
        await this.refresh();
      },
    }));
    panel.replaceChildren(...reviews,...approvals.map(approval => this.approvalElement(approval, true)));
  }

  private async decideApproval(id:string, approved:boolean):Promise<Approval | undefined> {
    if (this.decidingApprovals.has(id)) return;
    this.decidingApprovals.add(id);
    try {
      return await this.api.request<Approval>('POST', '/api/approvals/'+encodeURIComponent(id), { approved });
    } finally { this.decidingApprovals.delete(id); }
  }

  private canApproveInComposer(approval: Approval): boolean {
    if (approval.status !== 'pending' || Date.parse(approval.expiresAt)<=Date.now() || this.view !== 'control' || this.choosingHome || this.readingSharedChat) return false;
    const run = this.data?.runs.find(run => run.id === approval.runId && run.projectId === this.projectId &&
      (run.conversationId === this.conversationId || run.id === this.runId));
    const capability = ['release', 'promotion', 'cleanup'].includes(approval.kind) ? 'release' : 'approve';
    return this.canControlRun(run, capability);
  }

  private observedRunWorkspace(run?: Run): string | undefined {
    const spec = run?.spec;
    const directory = spec?.serverScope?.path ?? spec?.serverDirectory?.path ?? spec?.editorWorkspace?.path ?? spec?.resource?.path;
    if (!spec || !directory) return;
    const serverId = spec.serverScope?.serverId ?? spec.serverId;
    const label = serverId ? this.serverLabels.registration(serverId) ?? this.data?.registeredServers?.find(server => server.id === serverId)?.label ?? serverId
      : this.serverLabels.runTarget(run) ?? this.data?.targets.find(target => target.id === spec.targetId)?.label ?? spec.targetId;
    return label ? displayWorkspacePart(label) + ' · ' + displayWorkspacePart(directory) : displayWorkspacePart(directory);
  }

  private approvalElement(approval: Approval, inline = false): HTMLElement {
    const card = this.el('div', inline ? 'approval-card inline-approval' : 'approval-card'); card.dataset.approvalId = approval.id;
    if (!inline && this.canApproveInComposer(approval)) card.dataset.inComposer = 'true';
    const run = this.data?.runs.find(run => run.id === approval.runId);
    const file = approval.download && pendingDownload(approval,run);
    const workspace = file ? (this.serverLabels.target(file.targetId) ?? file.targetId)+' · '+file.destination
      : this.observedRunWorkspace(run);
    const detail = this.el('pre', 'tool-code', approval.detail);
    if (inline) {
      const heading = this.el('div', 'inline-approval-heading');
      heading.append(this.el('strong', 'inline-approval-status', this.t('Serve approvazione')));
      heading.append(this.el('span', 'fine-print', (this.document.documentElement.lang === 'en' ? 'Expires ' : 'Scade ') + this.dateTime(approval.expiresAt)));
      if (workspace) {
        const scope = this.el('span', 'approval-workspace');
        scope.append(this.icon('folder'), this.el('bdi', '', workspace));
        heading.append(scope);
      }
      const disclosure = this.el('details', 'inline-approval-preview');
      detail.tabIndex = 0;
      detail.setAttribute('aria-label', approval.title);
      disclosure.append(this.el('summary', '', approval.title), detail);
      card.append(heading, disclosure);
    } else {
      if (workspace) card.append(this.el('strong','approval-workspace','Workspace · '+workspace));
      card.append(this.el('h3', '', approval.title), this.el('p', '', this.t`${approval.kind === 'release' ? this.t('Rilascio') : this.t('Azione')} in attesa · scade ${this.relativeTime(approval.expiresAt)}`), detail);
    }
    if (file) card.append(this.el('p','fine-print',downloadCapacityNote(this.document.documentElement.lang === 'en')));
    const buttons = this.el('div', inline ? 'inline-approval-actions' : 'row');
    for (const approved of [false, true]) {
      buttons.append(this.button(approved ? this.t('Approva') : this.t('Nega'), async () => {
        const live=this.data?.approvals.find(item=>item.id===approval.id);
        if (!live || live.status!=='pending' || Date.parse(live.expiresAt)<=Date.now() || live.runId!==approval.runId ||
            inline && !this.canApproveInComposer(live)) {this.renderInlineApprovals();return;}
        await this.decideApproval(approval.id,approved);
        await this.refresh();
      }, { className: `button small ${approved ? 'primary' : 'subtle'}`, disabled: !this.canWrite || (approval.kind === 'release' && !this.operator) }));
    }
    card.append(buttons);
    return card;
  }

  private taskGraph(run: Run, journey = false): HTMLElement {
    return renderTaskGraph(run, this.agentViewControls(), {
      selectedTaskId: this.taskId, width: this.win.innerWidth, journey,
      selectTask: id => { this.taskId = id; this.taskTab = 'output'; if (journey) this.renderPage(); else this.renderTeam(); },
    });
  }

  private progress(percent?: number): HTMLElement { const meter = this.el('div', 'meter'); if (percent !== undefined && Number.isFinite(percent)) { const fill = this.el('div', `meter-fill ${percent >= 90 ? 'hot' : ''}`); fill.style.width = `${Math.max(0, Math.min(100, percent))}%`; meter.append(fill); } return meter; }
  private goToView(view: View, menu?: ConversationMenuPosition): void {
    // An activity is a destination in its own right, even before a first chat.
    if (view === 'control' && this.viewTrail.at(-1)?.view === 'control' && !this.viewTrail.at(-1)?.menu &&
        ['explorer','workspace','terminal'].includes(this.view)) { this.navigateBack(); return; }
    if (this.serverConversationMode() && this.choosingHome && this.homeServerId &&
        (view === 'control' || view === 'workspace' || view === 'explorer' || view === 'terminal')) {
      this.win.history.replaceState(this.win.history.state,'','#'+new URLSearchParams({view:view === 'control' ? 'home' : view,server:this.homeServerId}));
      this.setView(view);
      return;
    }
    if (projectViews.has(view) && !this.project && !(view === 'control' && this.readingSharedChat)) return;
    if (view === 'control' && !this.enterChatFromHome()) return;
    if (view === 'manual') {
      this.manualTopic = '';
      this.manualKey = '';
      this.q('#page-view').scrollTop = 0;
    }
    if (this.serverConversationMode() && isFolderTool(view)) {
      const chat = this.conversation;
      if (!chat || !this.canWrite || this.readingSharedChat || chat.projectId !== this.projectId ||
          !this.chatWorkspace(view)?.path || view === 'agents' && !this.operator) {
        this.toast(this.t('Apri prima una conversazione'));
        return;
      }
      if (view === 'journey') { this.teamRun = ''; this.teamThread = chat.id; }
      this.win.history.replaceState(this.win.history.state, '', '#' + this.chatLink(view));
      this.setView(view, true, menu);
    } else if (view === 'journey' && this.data?.workbenchFeatures?.projectJourney) {
      this.openProjectJourney('', menu);
    } else {
      const hash = new URLSearchParams({ view });
      const activity = view === 'control' || view === 'explorer' || view === 'terminal';
      if (activity && this.threadServerId) hash.set('server',this.threadServerId);
      else if (this.project) hash.set('project',this.project.id);
      if (activity && this.conversationId) hash.set('conversation', this.conversationId);
      this.win.history.replaceState(this.win.history.state, '', '#' + hash);
      this.setView(view, true, menu);
    }
    this.q('#page-title').focus({ preventScroll: true });
  }

  private chatLink(view: View): URLSearchParams {
    return new URLSearchParams({view, server:this.threadServerId, conversation:this.conversationId});
  }

  private navigateBack(): void {
    if ((this.view === 'control' || this.view === 'explorer') && this.workbench.closeFilePreview()) return;
    const ownThread = this.chatJourneyThread();
    if (this.view === 'journey' && (this.teamRun || this.teamThread) && !ownThread) {
      this.openProjectJourney(this.teamRun ? this.teamThread : '');
      const page = this.q('#page-view');
      page.scrollTop = 0;
      (page.querySelector<HTMLElement>('[data-project-thread][aria-current=true]') ?? this.q('#page-title')).focus({preventScroll:true});
      return;
    }
    const previous = this.viewTrail.pop();
    if (previous && previous.projectId === this.projectId) {
      this.homePhase = previous.homePhase;
      this.setView(previous.view, true, false);
      const home = this.choosingHome && previous.view === 'control';
      const scoped = this.serverConversationMode() && !home && this.conversationId &&
        (projectViews.has(previous.view) || previous.view === 'explorer' || previous.view === 'terminal');
      const hash = scoped ? this.chatLink(previous.view) : new URLSearchParams({view:home ? 'home' : previous.view});
      if (!scoped) {
        if (this.choosingHome && this.serverConversationMode() && this.homeServerId) hash.set('server',this.homeServerId);
        else if (this.projectId) hash.set('project', this.projectId);
        if (previous.view === 'control' && this.conversationId && !home) hash.set('conversation', this.conversationId);
      }
      this.win.history.replaceState(this.win.history.state, '', '#' + hash);
      this.q(home ? '#native-start-title' : '#page-title').focus({preventScroll:true});
      if (previous.settings) {
        const page = this.q('#page-view');
        for (const group of page.querySelectorAll<HTMLDetailsElement>('.settings-group'))
          group.open = previous.settings.open.includes(group.id);
        page.scrollTop = previous.settings.scroll;
        page.querySelector<HTMLElement>('.settings-group[open] [data-view="' + previous.settings.target + '"]')?.focus({preventScroll:true});
      }
      if (previous.menu) this.restoreConversationOptions(previous.menu);
      return;
    }
    if (this.serverConversationMode() && isFolderTool(this.view) && this.conversation) {
      this.setView('control', true, false);
      this.win.history.replaceState(this.win.history.state, '', '#' + this.chatLink('control'));
      return;
    }
    if (this.serverConversationMode() && this.homePhase === 'done') {
      const serverId = this.serverIdForConversation(this.conversation) || this.serverIdForProject(this.project) || this.homeServerId;
      if (serverId) this.selectHomeServer(serverId,true,this.historyArchived); else this.openHome();
      return;
    }
    if (this.project && !(this.view === 'control' && this.choosingHome)) this.selectProject(this.projectId, true);
    else this.openHome();
  }

  private setView(view: View, savePosition = true, remember: boolean | ConversationMenuPosition = true): void {
    if (view !== 'control' && projectViews.has(view) && !this.project &&
        !(view === 'workspace' && this.choosingHome && this.homeServerId)) return;
    if (view !== this.view && remember && this.data) {
      this.viewTrail.push({ view: this.view, projectId: this.projectId, homePhase: this.homePhase,
        menu: typeof remember === 'object' ? remember : undefined,
        settings: this.view === 'settings' ? {
          open: [...this.q('#page-view').querySelectorAll('.settings-group[open]')].map(group => group.id),
          scroll: this.q('#page-view').scrollTop, target:view,
        } : undefined });
      if (this.viewTrail.length > 30) this.viewTrail.shift();
    }
    if (view !== this.view) { this.q('#page-view').scrollTop = 0; this.manualKey = ''; }
    if(view !== 'journey' && this.view==='journey'){
      this.clearTeamJourney();
      const hash=new URLSearchParams(this.win.location.hash.slice(1));
      if(hash.get('view')==='journey'){hash.delete('thread');hash.delete('task');hash.delete('run');hash.delete('conversation');hash.set('view',view);this.win.history.replaceState(this.win.history.state,'','#'+hash);}
    }
    if (view !== 'infrastructure' && this.view === 'infrastructure') this.root.querySelector<HTMLDialogElement>('dialog.cluster-node-dialog[open]')?.close();
    if (view !== 'servers') this.serversPage = undefined;
    if (view !== 'workspace') this.editorPanel = undefined;
    if (view !== 'settings') this.settingsPanel = undefined;
    if (view !== 'models') delete this.q('#page-view').dataset.catalogFilter;
    if (this.serverConversationMode() && view === 'journey' && !this.teamThread && !this.teamRun && this.conversation && !this.readingSharedChat)
      this.teamThread = this.conversation.id;
    this.view = view;
    this.updateModelQuota();
    this.q<HTMLDetailsElement>('#folder-options').open = false;
    const closeSidebar = this.win.innerWidth <= 720 && this.q('#shell').classList.contains('sidebar-open');
    this.syncView();
    if (closeSidebar) this.setPanelOpen('sidebar', false);
    this.syncNavigation(); this.renderInlineApprovals(); if (savePosition) this.savePosition(); this.renderPage(); this.loadJournalIfVisible();
    this.updateWorkbench();
    if (view === 'control') this.scrollOpenedThread(this.q('#messages'));
  }
  private clearDesktopGit(): void {
    this.desktopRepositories.clear();
    if (this.workspacePanel?.desktopGit) {
      this.workspacePanel.desktopGit.dispose();
      this.workspacePanel = undefined;
    }
  }
  private updateWorkbench(): void {
    if (!this.data) return;
    const id = this.archiveServer(this.project) ? '' : this.threadServerId;
    const server = id ? this.data.registeredServers?.find(server => server.id === id && server.canBrowse && server.state !== 'archived') : undefined;
    const desktopPath = id === 'desktop'
      ? this.conversation?.editorChatFolder?.path ?? this.project?.editorFolder?.path ?? this.desktopChoice?.path : undefined;
    if (!desktopPath || !this.operator || !this.historyDevice || this.readingSharedChat) this.clearDesktopGit();
    this.workbench?.update(this.data,this.project,this.view,this.conversationId,server,desktopPath,
      desktopPath && this.desktopChoice?.path === desktopPath ? this.desktopChoice.id : undefined,
      desktopPath ? this.workspacePanel?.desktopGit : undefined);
    if (!id || !this.serverConversationMode() || (!server && !desktopPath)) {
      this.preparation.reset();
      return;
    }
    const scope=this.workbench.preparationKey;
    const key=JSON.stringify([this.identityEpoch,id,scope,this.conversationId,this.historyDevice]);
    const label=server?.label ?? this.t('Questo PC');
    this.preparation.start(id,key,this.english ? 'Opening '+label+'…' : 'Apertura di '+label+'…',!this.boot.hidden,()=>{
      const work:Promise<unknown>[]=[this.loadConversationPage(false,false,'mine'),this.loadConversationPage(false,false,'team')];
      if (scope) {
        if (!this.readingSharedChat) this.prepareWorkspace();
        if (this.workspacePanel?.ready) work.push(this.workspacePanel.ready);
        work.push(this.workbench.prepareServer());
      }
      return {work,git:scope ? (desktopPath ? this.workspacePanel?.desktopGit?.scan : this.workbench.repositoryScan) : undefined};
    });
  }
  private syncView(): void {
    const titles: Record<View, string> = { control: this.t('Conversazione'), journey: this.t('Percorso di lavoro'), infrastructure: this.t('Dashboard cluster'), knowledge: this.t('Conoscenza condivisa'), connections: this.t('Account e connessioni'), releases: this.t('Consegne e rilasci'), models: this.t('Catalogo modelli'), tools: this.t('Strumenti'), mcp: this.t('Integrazioni MCP'), agents: this.t('Agenti'), workspace: this.choosingHome ? 'Git' : this.t('Cartella e Git'), explorer: this.english ? 'Explorer' : 'Esplora file', terminal: this.t('Terminale'), servers: this.t('Gestisci server'), manual: this.t('Manuale interattivo'), settings: this.t('Impostazioni app') };
    const home = this.choosingHome && this.view === 'control';
    const folder = projectViews.has(this.view) ? this.project : undefined;
    const chat = this.view === 'control' && !home && (!!folder || this.serverConversationMode() && this.readingSharedChat);
    const folderMenu = this.q<HTMLDetailsElement>('#folder-options');
    // Older coordinators still need project administration before the first chat.
    folderMenu.hidden = this.serverConversationMode() || !folder || chat;
    if (folderMenu.hidden) folderMenu.open = false;
    for (const dialog of this.root.querySelectorAll<HTMLDialogElement>('.conversation-options-dialog[open]')) {
      if (!chat || (dialog.dataset.managedConversation ?? '') !== this.conversationId ||
          this.chatOptionContexts.get(dialog) !== this.toolContext()) dialog.close();
    }
    this.q('#chat-options').hidden = !chat || (!this.conversation && !this.canWrite);
    const discussion = this.q('#chat-shared-discussion');
    discussion.hidden = !chat || !folder || !this.conversation?.journeySourceThreadId || !this.data?.workbenchFeatures?.projectJourney;
    discussion.title = this.english ? 'Open shared discussion' : 'Apri discussione condivisa';
    discussion.setAttribute('aria-label', discussion.title);
    this.renderWorkspaceContext();
    this.q('#shell').toggleAttribute('data-awaiting-chat', this.choosingHome);
    const heading = this.q('#page-title');
    const headingText = home ? this.t('Home') : chat ? shortConversationTitle(this.conversation?.title ?? '') || this.t('Nuova conversazione') : titles[this.view];
    if (heading.textContent !== headingText) heading.textContent = headingText;
    heading.title = headingText;
    this.q('#page-view').toggleAttribute('data-project-page', this.view !== 'control' && projectViews.has(this.view));
    for (const item of this.root.querySelectorAll('[data-open-home]')) {
      if (home) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
    }
    this.viewTrail = this.viewTrail.filter(entry => entry.projectId === this.projectId);
    const back = this.q<HTMLButtonElement>('#view-back');
    back.disabled = !this.data || this.data.user.id === 'guest' || (home && (this.serverConversationMode() ? !this.homeServerId : !this.project));
    back.title = this.english ? 'Back' : 'Indietro'; back.setAttribute('aria-label', back.title);
    for (const item of this.q('#folder-options').querySelectorAll<HTMLButtonElement>('[data-view]')) {
      item.disabled = this.serverConversationMode() || projectViews.has(item.dataset.view as View) && !this.project;
      if (item.disabled) item.title = this.t(this.serverConversationMode() ? 'Apri prima una conversazione' : 'Apri prima un progetto');
      else item.removeAttribute('title');
      const selected = !home && item.dataset.view === this.view; item.classList.toggle('active', selected); if (selected) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current'); }
    this.renderHome();
    this.q('#control-view').hidden = this.view !== 'control' || home;
    this.q('#page-view').hidden = this.view === 'control';
    this.syncNavigation();
  }

  private openHome(updateUrl = true): void {
    if (!this.data || this.data.user.id === 'guest') { this.showLogin(); return; }
    this.workspacePanel?.desktopGit?.dispose();
    this.workspacePanel = undefined;
    if (!this.choosingHome) {
      this.projectSelections.set(this.projectId, { conversationId: this.conversationId, runId: this.runId, taskId: this.taskId });
      this.saveDraft();
    }
    this.viewTrail = [];
    this.homeServerId = '';
    this.historyArchived = false;
    this.homePhase = 'project';
    this.projectId = '';
    this.clearTeamJourney(); this.leaveModelShortcut(); this.chooseConversation();
    this.q<HTMLInputElement>('#history-search').value = '';
    this.restoreDraft(false);
    this.setView('control', false, false);
    this.render();
    if (updateUrl) this.win.history.replaceState(this.win.history.state, '', '#view=home');
    this.q('#native-start-title').focus({ preventScroll: true });
  }

  private enterChatFromHome(): boolean {
    if (!this.choosingHome) return true;
    if (this.serverConversationMode() && this.homeServerId && !this.project) return false;
    if (!this.project) { this.openHome(); return false; }
    this.dismissVisibleDeliveryNotices();
    this.homePhase = 'done';
    const remembered = this.projectSelections.get(this.projectId);
    this.conversationId = remembered?.conversationId ?? '';
    this.runId = remembered?.runId ?? ''; this.taskId = remembered?.taskId ?? '';
    this.chooseConversation(); this.restoreDraft(); this.render();
    return true;
  }

  private navigateToChat(): boolean {
    if (!this.enterChatFromHome()) return false;
    this.setView('control');
    const hash = new URLSearchParams(this.shortcutProvider ? this.win.location.hash.slice(1) : '');
    hash.set('view', 'control');
    if (this.threadServerId) { hash.delete('project'); hash.set('server',this.threadServerId); }
    else if (this.projectId) hash.set('project',this.projectId);
    if (this.conversationId) hash.set('conversation', this.conversationId);
    this.win.history.replaceState(this.win.history.state, '', '#' + hash);
    return true;
  }

  private renderHome(): void {
    const pane = this.q('#native-start');
    const active = this.choosingHome && this.view === 'control';
    const project = this.homePhase === 'conversation' ? this.project : undefined;
    pane.hidden = !active;
    this.q('#shell').toggleAttribute('data-home', active);
    if (!active) {
      this.homeHistory?.clear(); this.homeHistory = undefined;
      pane.replaceChildren(); this.homeKey = ''; return;
    }
    if (this.serverConversationMode()) { this.renderServerHome(pane); return; }
    const { user } = this.data!;
    const projects = this.visibleProjectChoices();
    const key = JSON.stringify([this.document.documentElement.lang, user.id, this.canWrite, this.projectId, project
      ? project.name : [this.serverChoices(),projects.map(entry => this.workingFolderSnapshot(entry)), this.personalView?.name]]);
    if (key === this.homeKey) return;
    const focus = pane.contains(this.document.activeElement) ? this.document.activeElement as HTMLElement : undefined;
    const query = this.root.querySelector<HTMLInputElement>('#home-history-search')?.value ?? '';
    this.homeHistory?.clear(); this.homeHistory = undefined;
    this.homeKey = key;
    const title = this.el('h2', '', this.t(project ? 'Scegli una conversazione' : 'Server e progetti'));
    title.id = 'native-start-title'; title.tabIndex = -1;
    const inner = this.el('div', 'control-home-inner');
    if (project) inner.append(title);
    else {
      const toolbar = this.el('div','server-directory-heading');
      toolbar.append(title);
      if (this.operator && this.data?.registeredServers) toolbar.append(this.button(this.t('Gestisci server'),()=>{
        this.setView('servers');
      },{className:'button subtle',icon:'settings'}));
      inner.append(toolbar);
    }
    if (project) {
      const summary = this.el('div', 'record-row control-home-location');
      summary.append(this.el('h3', 'control-home-project-name truncate', project.name), this.workingFolderInfo(project));
      inner.append(summary);
    } else if (this.personalView) {
      const header = this.el('div', 'control-home-project-heading');
      header.append(this.el('strong', '', this.personalView.name), this.button(this.t('Tutti i progetti'), () => {
        this.personalView = undefined;
        this.render();
        this.q('#native-start-title').focus({ preventScroll: true });
      }, { className: 'button subtle', icon: 'back' }));
      inner.append(header);
    }
    if (this.canWrite && (project || !this.serverChoices().some(server => server.canBind))) {
      const create = project ? this.button(this.t('Nuova conversazione'), async () => { await this.newConversation(); }, { className: 'button primary', icon: 'plus' })
        : this.button(this.t('Nuovo progetto'), () => { this.q('#new-project').click(); }, { className: 'button primary', icon: 'plus' });
      create.id = project ? 'home-new-conversation' : 'home-new-project';
      if (project) create.disabled = this.previewingFile;
      inner.append(create);
    }
    if (project) {
      this.mountHomeHistory(pane,inner,query);
    } else {
      if (projects.length || this.serverChoices().length) inner.append(this.workingFolderChoices(projects, id => this.selectProject(id, true), 'home'));
      else if (this.personalView) {
        inner.append(this.el('p', 'fine-print', this.t('Nessun progetto disponibile in questa vista.')));
      } else if (!this.canWrite) {
        inner.append(this.el('p', 'fine-print', this.t('Chiedi al titolare di condividere un progetto con te.')));
      }
      pane.replaceChildren(inner);
    }
    if (focus) {
      const replacement = focus.id ? this.document.getElementById(focus.id) : [...inner.querySelectorAll<HTMLElement>('[data-start-project], [data-folder-details]')]
        .find(button => focus.dataset.folderDetails ? button.dataset.folderDetails === focus.dataset.folderDetails
          : !!focus.dataset.startProject && button.dataset.startProject === focus.dataset.startProject);
      (replacement ?? title).focus({preventScroll:true});
    }
  }

  private renderServerHome(pane: HTMLElement): void {
    const entries = this.serverEntries(), active = this.homePhase === 'conversation' ? this.activeServerEntry(entries) : undefined;
    const pc = this.thisPcEntry(entries);
    const remote = active && this.remoteEditorFolder(active);
    const key = JSON.stringify(['servers',this.english,entries,active,this.operator,this.desktopChoice?.path,pc?.id,remote]);
    if (key === this.homeKey) return;
    const focus = pane.contains(this.document.activeElement) ? this.document.activeElement as HTMLElement : undefined;
    const query = this.historySearch.value;
    this.homeHistory?.clear(); this.homeHistory = undefined; this.homeKey = key;
    const inner = this.el('div','control-home-inner'), head = this.el('div','server-directory-heading');
    const heading = pc && entries.length === 1 ? this.t('Questo PC') : this.english ? 'Servers' : 'Server';
    const title = this.el('h2','',active?.label ?? heading);
    title.id = 'native-start-title'; title.tabIndex = -1;
    head.append(title);
    if (active?.canCreate) {
      const create = this.button(this.t('Nuova conversazione'),async () => { await this.newConversation(); },{className:'button primary',icon:'plus'});
      create.id = 'home-new-conversation'; create.disabled = this.previewingFile; head.append(create);
    } else if (!active && this.operator) {
      head.append(this.button(this.t('Gestisci server'),() => {
        this.setView('servers');
      },{className:'button subtle',icon:'settings'}));
    }
    if (active) {
      inner.append(head);
      if (active.id === 'desktop') {
        const bar = this.el('div','desktop-current-folder');
        const path = this.el('code','chat-folder-path',this.desktopChoice?.path ??
          (this.english ? 'Choose a folder for new conversations' : 'Scegli una cartella per le nuove conversazioni'));
        path.title = path.textContent ?? '';
        bar.append(this.icon('folder'),path,this.button(this.desktopChoice ? this.t('Cambia cartella') :
          (this.english ? 'Choose folder' : 'Scegli cartella'),() => this.desktopWorkspaceDialog(),{className:'button subtle'}));
        inner.append(bar);
      }
      if (remote) {
        const bar = this.el('div','desktop-current-folder');
        const path = this.el('code','chat-folder-path',remote.useRoot ? active.path : remote.path);
        path.title = path.textContent ?? '';
        const label = remote.useRoot ? (this.english ? 'Use VS Code folder' : 'Usa cartella di VS Code') :
          (this.english ? 'Use server root' : 'Usa la radice del server');
        bar.append(this.icon('folder'),path,this.button(label,() => {
          this.remoteRootChoice = remote.useRoot ? undefined : remote.key;
          this.renderHome();
        },{className:'button subtle'}));
        inner.append(bar);
      }
      if (active.rootRestricted) {
        const note = this.el('p','fine-print',this.t(restrictedRootMessage)); note.dataset.serverRootAccess = 'restricted'; inner.append(note);
      }
      this.mountHomeHistory(pane,inner,query);
    } else {
      const servers = entries.filter(entry => entry !== pc);
      if (pc) inner.append(this.desktopSection(pc, servers.length ? undefined : head));
      if (servers.length) inner.append(head,this.serverDirectory(servers));
      else if (!pc) inner.append(head,this.el('p','empty',this.t('Nessun server registrato.')));
      pane.replaceChildren(inner);
    }
    if (focus) {
      const id = focus.dataset.startServer;
      const replacement = focus.id ? this.document.getElementById(focus.id) :
        id && [...inner.querySelectorAll<HTMLElement>('[data-start-server]')].find(item => item.dataset.startServer === id);
      (replacement || title).focus({preventScroll:true});
    }
  }

  private mountHomeHistory(pane: HTMLElement, inner: HTMLElement, query: string): void {
    const search = this.input('search',query,this.english ? 'Search conversations…' : 'Cerca conversazioni…');
    search.id = 'home-history-search'; search.className = 'history-search'; search.autocomplete = 'off';
    search.setAttribute('aria-label',this.t('Cerca una conversazione')); this.bindHistorySearch(search);
    const history = this.el('div','history control-home-history'); history.id = 'home-history';
    const more = this.button('',() => this.loadEarlierConversations(),{className:'text-button'});
    more.id = 'home-older-threads'; more.hidden = true;
    inner.append(this.historyScopes('home-history-scopes'),search,history,more); pane.replaceChildren(inner);
    const find = (id: string) => this.data?.conversations.find(item => item.id === id);
    this.homeHistory = new ConversationHistory(history,id => { const chat = find(id); if (chat) this.selectConversation(chat); },
      id => { const chat = find(id); if (chat) this.conversationDetails(chat); });
    this.renderHistory(false);
  }

  private get english(): boolean { return this.document.documentElement.lang === 'en'; }

  private get serverLabels(): ReturnType<typeof serverNames> {
    const data = this.data, language = this.document.documentElement.lang;
    if (!data) return serverNames({}, language);
    if (this.serverNameCache?.data !== data || this.serverNameCache.language !== language)
      this.serverNameCache = { data, language, names: serverNames(data, language) };
    return this.serverNameCache.names;
  }

  private editorHostFolder() {
    if (this.host?.workspaceHost === false) return;
    const folders = this.host?.folders?.filter(folder => folder.scheme === 'file' || (this.host?.remoteName && folder.scheme === 'vscode-remote'));
    return folders?.find(folder => folder.path === this.host?.activeFolder) ?? folders?.find(folder => folder.scheme === 'vscode-remote') ?? folders?.[0];
  }

  private workspaceLocation(project: Project): { machine: string; server: string; path?: string; kind?: 'local' | 'ssh' | 'editor'; configured?: boolean } {
    const workspace = this.data?.workspaces?.find(item => item.id === project.workspaceId);
    const execution = this.data?.executionContexts?.find(item => item.projectId === project.id);
    const target = execution ? execution.target : this.data?.targets.find(item => item.id === project.targetId);
    if (project.serverId) {
      const server=this.data?.registeredServers?.find(server=>server.id===project.serverId);
      if (server) return {machine:server.id,server:this.serverLabels.registration(server.id) ?? server.label,kind:server.kind,path:project.serverDirectory?.path ?? execution?.directory,
        configured:!!target && execution?.configured!==false && server.state!=='archived' && server.state!=='unavailable'};
    }
    if (!target) {
      if (!project.targetId && project.editorFolder)
        return { machine: 'editor:' + project.editorFolder.host, server: project.editorFolder.host, path: project.editorFolder.path, kind: 'editor' };
      return { machine: project.targetId ? 'unavailable:'+project.targetId : 'unbound',
        server: this.t(project.targetId ? 'Server predefinito non disponibile' : 'Nessuna cartella collegata'),
        path: project.targetId ? project.workspace : undefined };
    }
    const path = execution ? execution.directory ?? execution.relativeDirectory : project.workspace || workspace?.path;
    const machine = target.kind === 'editor' ? 'editor:' + target.label : 'node:' + target.nodeId;
    return { machine, server: this.serverLabels.target(target.id) ?? target.label, path, kind: target.kind, configured: execution?.configured };
  }

  private workspaceDestination(project: Project, editor: boolean): { kind: 'local' | 'ssh' | 'editor' | 'missing'; text: string; path?: string; machine?: string } {
    const location = this.workspaceLocation(project);
    if (editor) {
      if (this.host?.trusted === false) return { kind: 'missing', text: this.t('Editor in modalità con restrizioni') };
      if (this.host?.workspaceHost === false) return { kind: 'missing', text: this.t('Apri YED1Z nell’host remoto di VS Code') };
      if (project.editorFolder && !project.targetId)
        return { kind: 'editor', text: this.t`Cartella VS Code collegata · ${project.editorFolder.host}`, path: project.editorFolder.path, machine: project.editorFolder.host };
      const folder = this.editorHostFolder();
      const path = folder?.path ?? (!this.host?.folders ? this.host?.activeFolder : undefined);
      if (!path) return { kind: 'missing', text: this.t('Nessuna cartella aperta in VS Code') };
      const label = this.t(this.host?.remoteName || folder?.scheme === 'vscode-remote' ? 'Editor remoto' : 'Editor locale');
      const host = this.host?.machine ?? this.host?.host;
      return { kind: 'editor', text: host ? `${label} · ${host}` : label, path, machine: host };
    }
    if (location.kind === 'editor') return { kind: 'missing', text: this.t`Apri in VS Code · ${location.server}`, path: location.path, machine: location.server };
    if (!location.kind) return { kind: 'missing', text: location.server };
    if (location.configured === false) return { kind: 'missing', text: this.t`Cartella non disponibile · ${location.server}`, machine: location.server };
    const label = location.kind === 'ssh' ? (this.english ? 'SSH server' : 'Server SSH') : this.t('Locale sul coordinator');
    return { kind: location.kind, text: `${label} · ${location.server}`, path: location.path, machine: location.server };
  }

  private chatWorkspace(view = this.view): ChatWorkspace | undefined {
    if (!this.serverConversationMode() || this.choosingHome || !projectViews.has(view)) return;
    const chat = this.conversation, project = this.project;
    const unavailable = (notice: string, machine?: string): ChatWorkspace => ({kind:'missing', notice, machine, blocked:true});
    if (this.conversationId && (!chat || project && chat.projectId !== project.id))
      return unavailable(this.t('Caricamento…'));

    const scope = chat?.serverScope;
    const serverId = scope?.serverId ?? project?.serverId ?? chat?.serverId;
    const registration = serverId ? this.data?.registeredServers?.find(server => server.id === serverId) : this.linkedServer(project);
    const registeredName = registration && (this.serverLabels.registration(registration.id) ?? registration.label);
    if (this.readingSharedChat) return unavailable(this.t('Trascrizione condivisa in sola lettura'), registeredName ?? (chat && this.historyMachine(chat)));
    if (!project) return;

    if (this.archiveServer(project)) return unavailable(this.t('Conversazioni archiviate'),chat && this.historyMachine(chat));
    if (serverId || registration) {
      if (!registration || registration.state === 'archived') return unavailable(this.t('Server archiviato o non disponibile'), registeredName ?? (chat && this.historyMachine(chat)));
      const machineKey = registration.machineKey ?? registration.id;
      const machine = registeredName ?? registration.label;
      if (registration.state === 'pending' || registration.state === 'unavailable')
        return unavailable(this.t('Server non disponibile'), machine);
      if (!registration.canBrowse) return unavailable(this.t('Accesso ai file riservato'), machine);
      const proof = scope ?? project.serverDirectory, observed = registration.observation;
      if (proof && observed && (proof.machineIdentity !== observed.machineIdentity ||
          proof.path === observed.path && proof.directoryIdentity !== observed.directoryIdentity))
        return unavailable(this.t('Destinazione della chat da verificare'), machine);
      if (!project.targetId || project.targetId !== registration.targetId ||
          project.serverId && project.serverId !== registration.id || chat?.serverId && chat.serverId !== registration.id ||
          scope && (scope.targetId !== project.targetId || scope.projectWorkspace !== (project.workspace ?? '.') ||
            project.serverDirectory && scope.machineIdentity !== project.serverDirectory.machineIdentity))
        return unavailable(this.t('Destinazione della chat da verificare'), machine);
      const execution = this.data?.executionContexts?.find(context => context.projectId === project.id && context.target?.id === project.targetId);
      const path = scope?.path ?? project.serverDirectory?.path ?? execution?.directory;
      if (restrictedServerPath(registration,path)) return unavailable(this.t('Cartella iniziale riservata'), machine);
      if (!path) return unavailable(this.t('Cartella della chat non disponibile'), machine);
      return {kind:registration.kind, machine, path, machineKey};
    }
    const desktop = project.editorFolder;
    if (desktop && !project.targetId) {
      const machine = this.serverLabels.editorLabel(desktop);
      if (desktop.deviceRoot && (!this.usesEditorWorkspace || this.host?.localDevice !== desktop.device))
        return unavailable(this.t('Apri questa chat sul PC collegato'), machine);
      const destination = this.workspaceDestination(project,this.usesEditorWorkspace);
      if (destination.kind === 'missing') return unavailable(destination.text, machine);
      return {kind:'editor',machine,path:chat?.editorChatFolder?.path ?? desktop.path,machineKey:desktop.device ?? desktop.host};
    }
    if (!project.targetId) return {kind:'missing',notice:this.t('Nessuna cartella collegata')};
    return unavailable(this.t('Server archiviato o non disponibile'), chat && this.historyMachine(chat));
  }

  private setWorkspaceHue(element: HTMLElement, machineKey?: string): void {
    if (!machineKey) { element.style.removeProperty('--workspace-hue'); return; }
    let hue = 0;
    for (const char of machineKey) hue = (31*hue + char.codePointAt(0)!) % 360;
    element.style.setProperty('--workspace-hue', String(hue));
  }

  private renderWorkspaceContext(): void {
    const context = this.q('#workspace-context');
    const project = this.data && this.data.user.id !== 'guest' ? this.project : undefined;
    const background = this.operator && this.nextBackground?.key === this.routingKey;
    const editor = this.usesEditorWorkspace && !background;
    const destination = project && this.workspaceDestination(project, editor);
    const chat = this.chatWorkspace();
    context.hidden = !project && !chat;
    context.toggleAttribute('data-chat-workspace',!!chat);
    context.dataset.kind = chat?.kind ?? destination?.kind ?? 'unbound';
    const name = this.q('#workspace-context-name');
    const path = this.q('#workspace-context-path');
    const machine = this.q('#workspace-context-machine');
    const details = this.q('#workspace-context-destination');
    const restricted = restrictedServerPath(this.linkedServer(project),this.conversation?.serverScope?.path ?? destination?.path);
    const workspacePath = chat ? chat.path : restricted ? undefined :
      this.conversation?.serverScope?.path ?? this.conversation?.editorChatFolder?.path ?? destination?.path;
    const nameText = chat ? chat.notice ?? chat.path ?? '' : (this.serverConversationMode() ? restricted ? this.t('Cartella iniziale riservata') : workspacePath ?? '' : project?.name ?? '');
    const machineText = chat ? chat.machine : destination?.machine;
    const text = chat ? '' : destination ? (background ? this.t`Background · ${destination.text}` : destination.text) : '';
    // Keep literal controls in remote names and paths distinguishable from layout and reading direction.
    const display = displayWorkspacePart;
    const assign = (node: HTMLElement,value?: string) => {
      const shown = display(value ?? '');
      if (node.textContent !== shown) node.textContent = shown;
    };
    assign(name,nameText); assign(machine,machineText); assign(details,text); assign(path,workspacePath);
    machine.hidden = !machineText; details.hidden = !text; path.hidden = !!chat || !workspacePath;
    this.setWorkspaceHue(context, chat?.machineKey);
    const folderButton = this.q<HTMLButtonElement>('#chat-folder-scope');
    folderButton.hidden = !!chat?.blocked || restricted || !this.conversation || this.choosingHome || !(project?.serverId || this.linkedServer(project)?.canBind || project?.editorFolder?.deviceRoot) || this.view !== 'control';
    const folderLabel=this.t('Cartella della chat');
    folderButton.setAttribute('aria-label',folderLabel+(workspacePath ? ' · '+display(workspacePath) : ''));
    if (!folderButton.firstChild) folderButton.append(this.icon('folder'));
    folderButton.title = display(workspacePath ?? '');
    context.title = (chat ? [machineText,nameText] : [nameText,text,workspacePath]).filter(Boolean).map(s=>display(s!)).join('\n');
  }

  private folderLocation(machine: string, path: string, kind?: string): HTMLElement {
    const location = this.el('div','chat-folder-location');
    const symbol = this.el('span','chat-folder-icon');
    symbol.append(this.icon('folder'));
    const details = this.el('div','chat-folder-details');
    const heading = this.el('div','chat-folder-heading');
    heading.append(this.el('strong','chat-folder-server',machine));
    if (kind) heading.append(this.el('span','chat-folder-kind',kind));
    const directory = this.el('code','chat-folder-path',path);
    directory.title = path;
    details.append(heading,directory);
    location.append(symbol,details);
    return location;
  }

  private chatFolderDialog(): void {
    const chat = this.conversation, project = this.project;
    const linked=this.linkedServer(project);
    if (!chat || !project || !(project.serverId || linked?.canBind || project.editorFolder?.deviceRoot)) return;
    const base = this.workspaceLocation(project).path;
    const expectedWorkspace = this.turnWorkspace();
    const scoped = chat.serverScope?.path ?? chat.editorChatFolder?.path;
    if (restrictedServerPath(linked,scoped ?? base)) { this.toast(this.t(restrictedRootMessage)); return; }
    const destination = this.chatWorkspace();
    if (destination?.blocked) return;
    const machine = destination?.machine ?? this.workspaceLocation(project).server;
    const {dialog,body} = this.modal(this.t('Cartella della chat'),'', 'chat-folder-dialog');
    const local=!!project.editorFolder?.deviceRoot;
    const profile = local && project.editorFolder?.device === this.host?.localDevice ? this.host?.localUserHome : undefined;
    const atHome = !!profile && (scoped ?? base) === profile;
    body.append(this.folderLocation(machine,scoped ?? base ?? '—',atHome ? (this.english ? 'Home folder' : 'Cartella utente') :
      scoped ? this.t('Sottocartella') : this.t('Radice')));
    if (!this.canWrite || chat.ownerId!==this.data?.user.id) return;
    if (local && project.editorFolder?.device!==this.host?.localDevice) {
      body.append(this.el('p','fine-print',this.t('Apri il progetto in VS Code su questo computer per scegliere una cartella.'))); return;
    }
    const serverId=project.serverId ?? linked?.id, epoch=this.identityEpoch;
    if (!local && !linked?.canBind) {
      body.append(this.el('p','fine-print',this.t('Accesso ai file riservato'))); return;
    }
    const save = async (choice: 'choose' | 'create' | 'reset' | 'remote-editor', path?: string) => {
      if (this.identityEpoch!==epoch || this.conversationId!==chat.id) throw new Error(this.t('La conversazione è cambiata.'));
      const url='/api/conversations/'+encodeURIComponent(chat.id);
      const result = await this.api.request<Conversation | {cancelled:true}>('PATCH',url+(local ? '/editor-folder' : '/workspace-scope'),
        {...(local ? {action:choice,projectId:project.id} : choice==='reset' ? {path:null} : {serverId,path}),
          ...(choice==='remote-editor' && {editor:null}), ...(expectedWorkspace && {expectedWorkspace})});
      if ('cancelled' in result || this.identityEpoch!==epoch) return;
      await this.loading; await this.refresh(); dialog.close();
    };
    const error=this.el('p','form-error'); error.hidden=true;
    const actions = this.el('div','chat-folder-actions');
    const choose=this.button(this.t('Cambia cartella'),()=>{
      if (local) return this.formAction(choose,error,()=>save('choose'));
      if (serverId && base) return this.workbench.openFolderPicker({serverId,initialPath:scoped ?? base,chatRoot:base,createForProjectId:project.id,
        onSelect:async selected=>{
          if (selected.serverId !== serverId) throw new Error(this.t('Il server selezionato non è disponibile.'));
          await save('choose',selected.path);
        }});
    },{className:'button primary chat-folder-change',icon:'folder'});
    actions.append(choose);
    const server = !local && serverId && this.serverEntry(serverId);
    const remote = server && this.remoteEditorFolder(server);
    if (remote && remote.path !== scoped && base && remote.path.startsWith(base === '/' ? '/' : base + '/')) {
      const useEditor = this.button(this.english ? 'Use VS Code folder' : 'Usa cartella di VS Code',
        () => this.formAction(useEditor,error,()=>save('remote-editor',remote.path)),{className:'button subtle',icon:'folder'});
      useEditor.title = remote.path;
      actions.append(useEditor);
    }
    if (local) {
      const create=this.button(this.t('Nuova cartella'),()=>this.formAction(create,error,()=>save('create')),{className:'button subtle',icon:'folderPlus'});
      actions.append(create);
    }
    if (!atHome && (scoped || profile)) {
      const reset=this.button(local ? (this.english ? 'Use home folder' : 'Usa cartella utente') :
        this.serverConversationMode() ? (this.english ? 'Use the server root' : 'Usa la radice del server') : this.t('Usa la radice del progetto'),()=>this.formAction(reset,error,()=>save('reset')),{className:'button subtle',icon:'home'});
      actions.append(reset);
    }
    body.append(actions,error);
  }

  private conversationWorkspace(): HTMLElement | undefined {
    const project = this.project;
    if (this.serverConversationMode()) return;
    if (!project?.targetId || project.serverId || this.linkedServer(project)?.canBind || this.conversation?.serverScope || !this.editorWorkspaceEnabled || !this.canWrite || this.readingSharedChat) return;
    const key = this.routingKey, epoch = this.identityEpoch;
    const section = this.el('section', 'conversation-workspace');
    const heading = this.el('h3', '', this.t('Destinazione di lavoro'));
    const detail = this.el('p', 'fine-print');
    const choices = this.el('div', 'conversation-workspace-choices');
    detail.setAttribute('aria-live', 'polite');
    choices.id = 'workspace-scope';
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', heading.textContent!);
    const background = () => this.nextBackground?.key === key;
    const pick = (editor: boolean) => {
      if (epoch !== this.identityEpoch || key !== this.routingKey || !this.canWrite || this.sending || background() || !this.project?.targetId) return;
      if (editor) this.savedWorkspaceSelections.delete(project.id);
      else this.savedWorkspaceSelections.add(project.id);
      this.updateComposer();
      this.modelPickerRender?.();
      render();
    };
    const editor = this.button(this.t('Editor VS Code'), () => pick(true));
    const saved = this.button(this.t('Cartella salvata'), () => pick(false));
    const render = () => {
      const current = this.usesEditorWorkspace && !background();
      const destination = this.workspaceDestination(this.project ?? project, current);
      const text = background() ? this.t`Background · ${destination.text}` : destination.text;
      detail.textContent = [text, destination.path].filter(Boolean).join(' · ');
      editor.setAttribute('aria-pressed', String(current));
      saved.setAttribute('aria-pressed', String(!current));
      editor.disabled = saved.disabled = !!background() || this.sending;
    };
    choices.append(editor, saved);
    section.append(heading, detail, choices);
    render();
    return section;
  }

  private canManageProject(project?: Project): boolean {
    const user = this.data?.user;
    return !!project && !!user && user.role !== 'viewer' && (user.id === project.ownerId || user.role === 'admin');
  }

  private get managesProject(): boolean { return this.canManageProject(this.project); }

  private canBindDefaultFolder(project?: Project): boolean {
    return this.operator && this.canManageProject(project) && !project?.targetId && !project?.editorFolder;
  }

  private get localFolderPicker(): boolean {
    return this.api.native && this.host?.localFolderPicker === true && !!this.api.localProjectFolder;
  }

  private setDefaultFolder(projectId: string): void {
    const project = this.data?.projects.find(entry => entry.id === projectId);
    if (!project || !this.canWrite) return;
    if (this.serverConversationMode()) {
      if (this.conversation && this.projectId === projectId && (project.serverId || this.linkedServer(project)?.canBind || project.editorFolder?.deviceRoot)) this.chatFolderDialog();
      else this.openHome();
      return;
    }
    if (project.editorFolder || project.serverId || project.targetId) {
      if (this.api.native && this.api.openProjectFolder)
        void this.api.openProjectFolder(projectId).catch(error=>this.toast(this.errorMessage(error),true));
      else if (project.targetId && this.operator && this.canManageProject(project))
        this.projectDialog(project,'execution');
      return;
    }
    if (this.data?.workbenchFeatures?.serverExplorer && this.canBindDefaultFolder(project))
      void this.workbench.openFolderPicker({ projectId });
    else if (this.localFolderPicker) this.localFolderDialog(project);
    else if (this.operator && this.canManageProject(project)) void this.workbench.openFolderPicker({ projectId });
  }

  private localFolderDialog(project: Project): void {
    const transfer = this.api.localProjectFolder;
    if (!transfer || !this.localFolderPicker) return;
    const epoch = this.identityEpoch;
    const {dialog,body} = this.modal(this.t('Cartella da collegare'),project.name,'local-project-folder-dialog');
    const status = this.el('code','native-binding-path',this.english ? 'Reading folder…' : 'Lettura cartella…');
    const error = this.el('p','form-error'); error.hidden = true; error.setAttribute('role','alert');
    const current = () => !this.disposed && dialog.open && this.identityEpoch === epoch;
    let folder: string | undefined, busy = false;
    const operation = async (action: LocalProjectFolderAction) => {
      if (!current() || busy) return;
      busy = true;
      choose.disabled = create.disabled = open.disabled = true;
      try {
        error.hidden = true;
        const selected = await transfer(project.id,action);
        if (!current()) return;
        folder = selected;
        status.textContent = folder ?? (this.english ? 'Select a folder on this PC.' : 'Scegli una cartella su questo PC.');
        if (folder && action === 'open') dialog.close();
      } catch (reason) { if (current()) { error.textContent = this.errorMessage(reason); error.hidden = false; } }
      finally {
        busy = false;
        if (current()) { choose.disabled = create.disabled = false; open.disabled = !folder; }
      }
    };
    const action = (label: string, operationName: LocalProjectFolderAction, icon: IconName) =>
      this.button(label, () => operation(operationName), {icon, className:'button'});
    const actions = this.el('div','row actions');
    const choose = action(this.english ? 'Browse this PC' : 'Sfoglia questo PC','choose','folder');
    const create = action(this.english ? 'New folder on this PC' : 'Nuova cartella sul PC','create','folderPlus');
    const open = action(this.english ? 'Open in VS Code Explorer' : 'Apri in Explorer di VS Code','open','explorer');
    open.disabled = true;
    actions.append(choose,create,open);
    body.append(this.el('strong','',this.english ? 'This PC' : 'Questo PC'),status,actions,error,
      this.info(this.english ? 'The folder is saved in this installation of VS Code. File tools require an authorized runner on this machine.'
        : 'La cartella è salvata in questa installazione di VS Code. Gli strumenti sui file richiedono un runner autorizzato su questa macchina.'));
    if (this.operator && this.canManageProject(project)) body.append(this.button(this.english ? 'Choose a server folder' : 'Scegli una cartella sul server', () => {
      dialog.close(); void this.workbench.openFolderPicker({projectId:project.id});
    }, {icon:'remote',className:'button subtle'}));
    void operation('get');
  }

  private projectVisibilityField(value: Project['visibility'] = 'private'): HTMLSelectElement {
    return this.select([{value:'private',label:this.t('Privato')},{value:'team',label:this.t('Team')}],value);
  }

  private projectVisibilityDialog(project: Project): void {
    const {dialog,body} = this.modal(this.t('Visibilità'), project.name);
    const form = this.el('form'), selection = this.projectVisibilityField(project.visibility);
    const error = this.el('p','form-error'); error.hidden = true;
    const save = this.el('button','button primary full',this.t('Salva visibilità')); save.type = 'submit';
    form.append(this.field(this.t('Visibilità'),selection),
      this.el('p','fine-print',this.t('Il team può aprire il progetto e usare i file collegati. Le chat private restano visibili all’autore.')),
      error, save);
    body.append(form);
    form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(save,error,async () => {
      await this.api.request('PATCH', `/api/projects/${encodeURIComponent(project.id)}/visibility`, {
        visibility:selection.value, expectedVisibility:project.visibility ?? 'private', expectedMembershipRevision:project.membershipRevision ?? 0,
      });
      if (!dialog.isConnected) return;
      dialog.close(); await this.refresh();
    }); });
  }

  private confirmProjectDeletion(projectId: string): void {
    const project = this.data?.projects.find(entry => entry.id === projectId);
    if (!project || !this.canManageProject(project)) return;
    const epoch = this.identityEpoch;
    const { dialog, body } = this.modal(this.t`Rimuovere “${project.name}” da YED1Z?`,
      this.t('Il team perderà chat, missioni, allegati e conoscenze di questo progetto. I file e il repository Git restano nella loro posizione.'),
      'project-delete-dialog');
    dialog.dataset.deletingProject = projectId;
    const error = this.el('p', 'form-error'); error.hidden = true;
    const actions = this.el('div', 'dialog-actions');
    const cancel = this.button(this.t('Annulla'), () => dialog.close(), { className: 'button subtle' });
    const confirm = this.button(this.t('Rimuovi da YED1Z'), () => this.formAction(confirm, error, async () => {
      await this.api.request('DELETE', '/api/projects/' + encodeURIComponent(projectId));
      if (this.disposed || epoch !== this.identityEpoch) return;
      if (dialog.open) dialog.close();
      this.projectSelections.delete(projectId);
      this.openHome();
      await this.refreshThreads();
      if (epoch === this.identityEpoch) this.toast(this.t('Cartella rimossa da YED1Z.'));
    }), { className: 'button danger', icon: 'trash' });
    confirm.dataset.confirmProjectDeletion = projectId;
    actions.append(cancel, confirm); body.append(error, actions); cancel.focus();
  }

  private renameProject(projectId: string): void {
    const project = this.data?.projects.find(entry => entry.id === projectId);
    if (!project || !this.canManageProject(project)) return;
    const epoch = this.identityEpoch;
    const { dialog, body } = this.modal(this.t('Rinomina in YED1Z'),
      this.t('Cambia il nome mostrato in YED1Z. Il percorso dei file resta lo stesso.'), 'project-rename-dialog');
    dialog.dataset.renamingProject = projectId;
    const form = this.el('form');
    const name = this.input('text', project.name);
    name.name = 'name'; name.required = true; name.maxLength = 120;
    const error = this.el('p', 'form-error'); error.hidden = true;
    const save = this.el('button', 'button primary', this.t('Salva')); save.type = 'submit';
    const update = () => { save.disabled = !name.value.trim() || name.value.trim() === project.name; };
    update(); name.addEventListener('input', update);
    const actions = this.el('div', 'dialog-actions');
    actions.append(this.button(this.t('Annulla'), () => dialog.close(), { className: 'button subtle' }), save);
    form.append(this.field(this.t('Nome in YED1Z'), name), error, actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!dialog.open || save.disabled || name.readOnly) return;
      name.readOnly = true;
      void this.formAction(save, error, async () => {
        const saved = await this.api.request<Project>('PATCH', '/api/projects/' + encodeURIComponent(projectId), { name: name.value.trim() });
        if (this.disposed || this.identityEpoch !== epoch) return;
        const current = this.data?.projects.find(entry => entry.id === projectId);
        if (current) current.name = saved.name;
        if (dialog.open) dialog.close();
        this.render(); this.toast(this.t('Nome in YED1Z aggiornato.'));
        await this.loading;
        if (this.identityEpoch === epoch) await this.refresh();
      }).finally(() => { name.readOnly = false; update(); });
    });
    body.append(form); name.focus(); name.select();
  }

  private clearTeamJourney(): void {
    if(this.teamRefresh)clearTimeout(this.teamRefresh);this.teamRefresh=undefined;
    this.teamJourney?.panel.dispose(); this.teamJourney = undefined;
    this.teamThread = ''; this.teamRun = '';
  }

  private openProjectJourney(thread = '', menu?: ConversationMenuPosition): void {
    if (!this.project || !this.data?.workbenchFeatures?.projectJourney) { this.setView('journey', true, menu); return; }
    this.teamRun = ''; this.teamThread = thread;
    const hash = new URLSearchParams({project:this.project.id,view:'journey'});
    if (thread) hash.set('thread',thread);
    this.win.history.replaceState(this.win.history.state, '', '#' + hash);
    this.setView('journey', true, menu);
  }

  private chatJourneyThread(): boolean {
    return this.serverConversationMode() && !!this.teamThread &&
      (this.teamThread === this.conversationId || this.teamThread === this.conversation?.journeySourceThreadId);
  }

  private renderProjectJourney(page: HTMLElement, project: Project): void {
    const data = this.data!;
    const singleThread = this.chatJourneyThread();
    const key = JSON.stringify([this.identityEpoch, data.user.id, project.id, project.name, this.managesProject, this.english, data.user.role, singleThread && this.teamThread, singleThread && this.conversationId]);
    if (this.teamJourney?.key !== key) {
      const epoch = this.identityEpoch;
      const thread = singleThread ? this.teamThread : undefined, origin = this.conversationId;
      const current = () => !this.disposed && epoch === this.identityEpoch && this.project?.id === project.id &&
        (!thread || this.view === 'journey' && this.conversationId === origin && this.teamThread === thread);
      this.teamJourney?.panel.dispose();
      const panel = new ProjectJourney(this.document,this.api,project,this.english,{
        ownerId:data.user.id,viewer:!this.canWrite,canManage:this.managesProject,singleThread,
        labels:{...this.labels,...this.roleLabels},date:date=>this.dateTime(date),
        thread:id=>this.openProjectJourney(id),people:this.serverConversationMode() ? undefined : ()=>this.projectPeopleDialog(),
        serverLabel:this.serverConversationMode() ? this.activeServerEntry()?.label : undefined,
        copyLink:id=>this.shareJourneyLink(new URLSearchParams({project:project.id,view:'journey',thread:id}),
          this.english?'Discussion link':'Collegamento alla discussione',this.english?'People with access can open this discussion.':'Chi ha accesso può aprire questa discussione.'),
        publish:thread=>this.shareHandoffDialog(project,thread),
        myChat:id=>{if(current())void this.openChatShortcut(project,id);},
        myRun:async id=>{
          try {
            const run=this.data?.runs.find(run=>run.id===id) ?? await this.api.request<Run>('GET','/api/runs/'+encodeURIComponent(id));
            if(current() && run.id===id && run.projectId===project.id && run.conversationId===this.teamThread) {
              if(!this.data!.runs.some(item=>item.id===id))this.data!.runs.push(run);
              this.openRun(run,'journey');
            }
          } catch(e) { if(current())this.showBanner(this.errorMessage(e),true); }
        },
        continued:async conversation=>{
          await this.refresh();
          if(!current())return;
          const chat=this.data?.conversations.find(c=>c.id===conversation.id && c.projectId===project.id);
          if(chat){this.selectConversation(chat);this.q('#message-input').focus();}
        }
      });
      this.teamJourney={key,panel};
      page.replaceChildren(panel.root);
      panel.refresh();
    }
    const panel=this.teamJourney.panel;
    if(page.firstElementChild!==panel.root)page.replaceChildren(panel.root);
    panel.select(this.teamThread);
  }

  private projectPeopleDialog(): void {
    const project=this.project;
    if(!project || !this.data?.workbenchFeatures?.projectDevelopers)return;
    const title = this.managesProject ? (this.english?'Add developer':'Aggiungi developer') : (this.english?'Project team':'Team del progetto');
    const {dialog,body}=this.modal(title,project.name);
    dialog.dataset.teamProject=project.id;
    editProjectDevelopers(body,this.api,project.id,this.english,()=>this.refresh());
  }

  private async editHandoff(project:Project, chat:Conversation, origin:ConversationMenuPosition): Promise<void> {
    try {
      const {thread}=await this.api.request<ProjectJourneyDetail>('GET','/api/projects/'+encodeURIComponent(project.id)+'/journey/'+encodeURIComponent(chat.id)+'?limit=1');
      if(this.canRestoreConversationOptions(origin) && thread.id===chat.id)this.shareHandoffDialog(project,thread,origin);
    } catch(e) { if(this.canRestoreConversationOptions(origin))this.showBanner(this.errorMessage(e),true); }
  }

  private shareHandoffDialog(project:Project,thread:ProjectJourneyThread,origin?:ConversationMenuPosition): void {
    const {say,el,button}=peopleControls(this.document,this.english);
    const {dialog,body}=this.modal(say('Condividi un passaggio','Share a handoff'),project.name);
    if (origin) this.enableConversationBack(dialog, origin);
    dialog.dataset.teamProject=project.id;
    const title=this.input('text',thread.sharedTitle??'');title.maxLength=200;
    const handoff=el('textarea');handoff.value=thread.handoff??'';handoff.rows=5;handoff.maxLength=12000;
    const form=el('form'), error=el('p','form-error'),actions=el('div','dialog-actions');error.hidden=true;
    const submit=el('button','button primary',say('Pubblica passaggio','Publish handoff'));submit.type='submit';
    const update=async(withdraw:boolean)=>{
      await this.api.request('PUT','/api/projects/'+encodeURIComponent(project.id)+'/journey/'+encodeURIComponent(thread.id)+'/share',{title:withdraw?'':title.value.trim(),handoff:withdraw?'':handoff.value.trim()});
      if(!dialog.isConnected || this.project?.id!==project.id)return;
      dialog.close();this.openProjectJourney(thread.id);this.teamJourney?.panel.refresh();
    };
    if(thread.handoff||thread.sharedTitle){
      const remove=button(say('Ritira passaggio','Withdraw handoff'),()=>{
        const confirm=button(say('Conferma ritiro','Confirm withdrawal'),()=>this.formAction(confirm,error,()=>update(true)),'button small danger');
        remove.replaceWith(confirm);confirm.focus();
      });actions.append(remove);
    }
    const check=()=>{submit.disabled=!title.value.trim()&&!handoff.value.trim();};
    title.addEventListener('input',check);handoff.addEventListener('input',check);check();
    actions.append(submit);
    form.append(el('p','fine-print',say('Chi ha accesso alla discussione potrà leggere questo titolo e questo testo. Puoi aggiornare o ritirare il passaggio. Per condividere la cronologia, usa Visibilità nella chat.','Everyone with access to the discussion can read this title and text. You can edit or withdraw the handoff. To share the conversation history, use Visibility in the chat.')),this.field(say('Titolo condiviso','Shared title'),title),this.field(say('Passaggio per il team','Handoff for the team'),handoff),error,actions);
    form.addEventListener('submit',e=>{e.preventDefault();if(!submit.disabled)void this.formAction(submit,error,()=>update(false));});
    body.append(form);title.focus();
  }

  private shareMessage(project:Project,conversation:Conversation,message:ChatMessage): void {
    const {say,el}=peopleControls(this.document,this.english);
    const {dialog,body}=this.modal(say('Condividi nella discussione','Share in discussion'),shortConversationTitle(conversation.title));
    dialog.dataset.teamProject=project.id;
    const form=el('form'),text=el('textarea');text.rows=6;text.value=message.text;
    const error=el('p','form-error'),count=el('small','fine-print');error.hidden=true;
    let requestId=teamRequestId(this.win);
    const submit=el('button','button primary',say('Pubblica nota','Post note'));submit.type='submit';
    const actions=el('div','dialog-actions share-note-actions');actions.append(count,submit);
    const check=()=>{const size=text.value.trim().length;count.textContent=size+' / 8000';submit.disabled=!size||size>8000;};
    text.addEventListener('input',()=>{requestId=teamRequestId(this.win);check();});check();
    form.append(this.field(say('Testo da condividere','Text to share'),text,say('Rileggi e modifica il testo. Sarà visibile al team nella discussione di questo thread.','Review and edit this text. It will be visible to the team in this thread’s discussion.')),error,actions);
    form.addEventListener('submit',e=>{e.preventDefault();if(submit.disabled)return;void this.formAction(submit,error,async()=>{
      await this.api.request('POST','/api/projects/'+encodeURIComponent(project.id)+'/journey/'+encodeURIComponent(conversation.id)+'/notes',{text:text.value.trim(),clientId:requestId});
      if(dialog.isConnected && this.project?.id===project.id){dialog.close();this.openProjectJourney(conversation.id);this.teamJourney?.panel.refresh();}
    });});
    body.append(form);text.focus();
  }

  private prepareWorkspace(page?:HTMLElement, repository?:string): void {
    if (!this.data) return;
    const language = this.document.documentElement.lang === 'en' ? 'en' : 'it';
    if (this.choosingHome && this.homeServerId) {
      const id = this.homeServerId, userId = this.data.user.id;
      const choice = id === 'desktop' ? this.desktopChoice : undefined;
      const server = this.data.registeredServers?.find(item => item.id === id && item.canBrowse && item.state !== 'archived');
      const serverLabel = this.serverEntry(id)?.label;
      const restricted = restrictedServerPath(server);
      const root = restricted ? undefined : choice?.path ?? server?.defaultPath ?? server?.rootPath;
      const scope = JSON.stringify([this.identityEpoch,userId,id,choice,this.workbench.preparationKey,root,this.data.user.role]);
      const directory = repository ?? (this.workspacePanel?.home?.scope === scope ? this.workspacePanel.home.directory : undefined) ?? root;
      // A repository picked in Git is a preview, never a request to create or rebind a chat.
      const matches = !root || !this.operator ? [] : this.data.projects.filter(p => p.ownerId === userId && (choice
        ? !p.targetId && !p.serverId && this.historyDevice && p.editorFolder?.deviceRoot && p.editorFolder.device === this.historyDevice && p.editorFolder.path === root
        : server?.canBind && p.serverId === id && p.targetId === server.targetId && p.serverDirectory && p.serverDirectory.path === directory &&
            (!server.observation || p.serverDirectory.machineIdentity === server.observation.machineIdentity)));
      const project = matches.length === 1 ? matches[0] : undefined;
      const execution = project && this.data.executionContexts?.find(item => item.projectId === project.id);
      const candidatesEnabled = this.data.workbenchFeatures?.releaseCandidates;
      const key = JSON.stringify(['home',scope,directory,language,serverLabel,project?.id,project?.workspace,project?.releaseProfile,execution,candidatesEnabled]);
      if (this.workspacePanel?.key !== key) {
        this.workspacePanel?.desktopGit?.dispose();
        const desktopGit = choice && this.operator && this.api.native && this.api.desktopRepositories
          ? desktopGitView(this.document,this.api,{userId,path:choice.path,choiceId:choice.id},language,()=>{
              if (this.win.innerWidth <= 720) this.setPanelOpen('sidebar',false);
            },this.desktopRepositories) : undefined;
        const notice = restricted ? this.t(restrictedRootMessage)
          : !this.operator ? (this.english ? 'Git status requires an operator account.' : 'Per consultare lo stato Git serve il ruolo operatore.')
          : !root && !choice ? (this.english ? 'Choose an accessible folder.' : 'Scegli una cartella accessibile.') : undefined;
        const inspection = !notice && !project && server && directory
          ? '/api/workbench/servers/'+encodeURIComponent(id)+'/git?'+new URLSearchParams({path:directory,version:String(server.version)})
          : undefined;
        const element = workspaceGitPanel(this.document,this.api,{
          home:{kind:id==='desktop' ? 'desktop' : server?.kind ?? 'local',root,directory,inspection,notice,
            onRoot:server && root && directory !== root ? () => {
              if (this.view === 'workspace' && this.choosingHome && this.homeServerId === id && this.workspacePanel?.home?.scope === scope)
                this.prepareWorkspace(this.q('#page-view'),root);
            } : undefined},
          project,execution,language,serverLabel,desktopGit,
          gitAccount:this.gitIdentity.button('panel'),
          onOpenServers:server ? () => this.setView('servers') : undefined,
          onBrowseRepositories:() => this.workbench.openRepositories()
        });
        const candidates = project && candidatesEnabled
          ? releaseCandidatesPanel(this.document,this.api,project,this.english,false) : undefined;
        if (candidates) element.append(candidates);
        const ready = Promise.allSettled([element.ready,desktopGit?.ready,candidates?.ready]);
        this.workspacePanel = {key,home:{scope,directory},element,desktopGit,ready};
        if (server && directory) this.workbench.syncRepositorySelection(directory);
      }
      if (page && page.firstElementChild !== this.workspacePanel.element) page.replaceChildren(this.workspacePanel.element);
      return;
    }
    if (this.project) {
      const project = this.project;
      const location = this.chatWorkspace('workspace');
      const chat = this.conversation;
      if (this.serverConversationMode() && (!chat || !location?.path || location.blocked)) {
        this.workspacePanel?.desktopGit?.dispose();
        this.workspacePanel = undefined;
        page?.replaceChildren(this.info(location?.notice ?? this.t('Apri prima una conversazione')));
        return;
      }
      const chatOptions = this.serverConversationMode() && chat ? {
        conversationId:chat.id, chatPath:location?.path, expectedWorkspace:this.turnWorkspace(),
        scoped:!!(chat.serverScope || chat.editorChatFolder)
      } : undefined;
      if (!this.data.workbenchFeatures?.workspaceGit) {
        page?.replaceChildren(this.pageIntro(this.t('Cartella e Git'), [project.name, chatOptions?.chatPath ?? (project.workspace || project.targetId)].filter(Boolean).join(' · '), this.t('Cartella di lavoro')),
          this.info(this.t('Aggiorna il coordinator per gestire profili personali e sincronizzazione Git dal pannello.')));
        if (page && !chatOptions?.scoped) this.renderEditorWorkspace(page);
        return;
      }
      const execution = this.data.executionContexts?.find(item => item.projectId === project.id);
      const serverLabel = (project.serverId && this.serverLabels.registration(project.serverId)) ||
        (project.targetId ? this.serverLabels.target(project.targetId) : project.editorFolder ? this.serverLabels.editorLabel(project.editorFolder) : undefined);
      const key = JSON.stringify([this.identityEpoch, this.data.user.id, project.id, project.targetId, project.workspace, project.workspaceIsolation, project.releaseProfile, this.data.workbenchFeatures.releaseCandidates, language, this.data.user.role, project.ownerId, execution, serverLabel, chatOptions]);
      if (this.workspacePanel?.key !== key) {
        this.workspacePanel?.desktopGit?.dispose();
        const userId = this.data.user.id;
        const desktopGit = chatOptions?.chatPath && chatOptions.expectedWorkspace && this.operator && this.api.desktopRepositories &&
          this.usesEditorWorkspace && project.editorFolder?.deviceRoot && project.ownerId===userId && chat?.ownerId===userId
          ? desktopGitView(this.document,this.api,{userId,path:chatOptions.chatPath,conversationId:chat.id},language,()=>{
              if (this.view !== 'workspace') this.goToView('workspace');
              else if (this.win.innerWidth <= 720) this.setPanelOpen('sidebar',false);
            },this.desktopRepositories,{projectId:project.id,deviceRoot:project.editorFolder.path,
              directoryIdentity:chat.editorChatFolder?.directoryIdentity}) : undefined;
        const element = workspaceGitPanel(this.document, this.api, {
          gitAccount:this.gitIdentity.button('panel'),
          project, language, execution, serverLabel, desktopGit, ...chatOptions,
          onOpenServers: () => this.setView('servers'), onBrowseRepositories: () => this.workbench.openRepositories()
        });
        const candidates = !chatOptions?.scoped && this.data.workbenchFeatures.releaseCandidates
          ? releaseCandidatesPanel(this.document,this.api,project,this.english,this.operator && this.canConfigureTeam()) : undefined;
        if (candidates) element.append(candidates);
        const ready=Promise.allSettled([element.ready,desktopGit?.ready,candidates?.ready]);
        this.workspacePanel = { key, element, desktopGit, ready };
      }
      if (page && page.firstChild !== this.workspacePanel.element) page.replaceChildren(this.workspacePanel.element);
      if (page && !chatOptions?.scoped) this.renderEditorWorkspace(page);
      return;
    }
  }

  private renderPage(): void {
    const page = this.q('#page-view'); if (this.view === 'control' || !this.data) return;
    const language = this.document.documentElement.lang === 'en' ? 'en' : 'it';
    if(this.view==='journey' && !this.project && this.data.workbenchFeatures?.projectJourney){
      page.replaceChildren();this.projectRequired(page);return;
    }
    if (this.view === 'manual') {
      const key = JSON.stringify([language, this.manualTopic, this.identityEpoch]);
      if (this.manualKey !== key) {
        this.manualKey = key;
        page.replaceChildren();
        renderManual(page, { language, version: this.data.version, initialTopic: this.manualTopic || undefined, onNavigate: destination => {
          if (destination === 'usage') { this.setView('connections'); if (this.data?.user.id === 'guest') this.showLogin(); else void this.usageDialog(); }
          else this.setView(destination);
        } });
      }
      return;
    }
    this.manualKey = '';
    if(this.view==='journey' && this.project && this.data.workbenchFeatures?.projectJourney && !this.teamRun){
      this.renderProjectJourney(page,this.project);return;
    }
    if (this.view === 'settings') { this.renderSettings(page); return; }
    if (this.view === 'tools' || this.view === 'mcp') {
      if (!this.canWrite || this.data.user.id === 'guest') {
        page.replaceChildren(this.info(this.english ? 'Sign in with chat access to browse tools.' : 'Per consultare gli strumenti accedi con un profilo abilitato alla chat.'));
        return;
      }
      const commands = this.chatCommands(true);
      const key = JSON.stringify([this.identityEpoch, this.data.user.id, this.data.user.role, language, this.routingKey, this.readingSharedChat, this.view]);
      renderSettingsTools(page, this.api, this.english, key,
        this.readingSharedChat ? undefined : commands.find(item => item.name === 'studio')?.open,
        this.copyChatText.bind(this), commands.map(({name,label})=>({name,label})), this.view, view => this.goToView(view));
      return;
    }
    if (this.view === 'terminal' || this.view === 'explorer') {
      const area = this.view === 'terminal' ? this.workbench.terminalView : this.workbench.explorerView;
      if (page.firstElementChild !== area) page.replaceChildren(area);
      return;
    }
    if (this.view === 'servers') {
      const guest = this.data.user.id === 'guest';
      const key = JSON.stringify([this.identityEpoch, this.data.user.id, language]);
      if (this.serversPage?.key !== key) {
        const element = this.el('section', 'servers-page');
        const header = this.el('header', 'server-directory-heading');
        header.append(this.el('h2', '', this.t('Gestisci server')),
          this.button(this.english ? 'Server guide' : 'Guida ai server', () => this.openGuide('ssh'), {className:'button subtle', icon:'book'}));
        element.append(header);
        if (guest) element.append(this.button(this.english ? 'Sign in to view servers' : 'Accedi per vedere i server', () => this.showLogin(), {className:'button primary'}));
        else element.append(this.workbench.serverRegistry);
        this.serversPage = {key, element};
      }
      if (page.firstElementChild !== this.serversPage.element) page.replaceChildren(this.serversPage.element);
      if (!guest) this.workbench.showServerRegistry();
      return;
    }
    if (this.view === 'workspace' && (this.project || this.choosingHome && this.homeServerId)) {
      this.prepareWorkspace(page); return;
    }
    const active = this.document.activeElement as HTMLInputElement | null;
    const activeId = active && page.contains(active) ? active.id : '';
    const selection = activeId && active?.tagName === 'INPUT' && active.type === 'search' ? [active.selectionStart, active.selectionEnd] : undefined;
    const scrollTop = page.scrollTop;
    const restoreCluster = this.view === 'infrastructure' ? rememberClusterReading(page) : undefined;
    const catalogGroups = this.view === 'models' ? [...page.querySelectorAll<HTMLDetailsElement>('details.catalog-group')] : [];
    const openCatalogGroups = new Set(catalogGroups.filter(group => group.open).map(group => group.dataset.modelSection));
    const focusedCatalogGroup = catalogGroups.find(group => group.querySelector('summary') === active)?.dataset.modelSection;
    const openProjectDetails = new Set([...page.querySelectorAll<HTMLDetailsElement>('details[data-project-disclosure][open]')].map(item => item.dataset.projectDisclosure));
    const expandedJourneyActions = this.view === 'journey' ? page.querySelector<HTMLDetailsElement>('.journey-more[open]')?.dataset.runId : undefined;
    page.replaceChildren();
    if (this.view === 'models') this.renderCatalog(page, openCatalogGroups);
    else if (this.view === 'agents') this.renderAgents(page);
    else if (this.view === 'workspace') { this.projectRequired(page); this.renderEditorWorkspace(page); }
    else if (this.view === 'journey') this.renderJourney(page, expandedJourneyActions);
    else if (this.view === 'infrastructure') this.renderInfrastructure(page);
    else if (this.view === 'knowledge') this.renderKnowledge(page);
    else if (this.view === 'connections') this.renderConnections(page);
    else this.renderReleases(page);
    restoreCluster?.();
    if (focusedCatalogGroup) [...page.querySelectorAll<HTMLElement>('.catalog-group')]
      .find(group => group.dataset.modelSection === focusedCatalogGroup)?.querySelector('summary')?.focus({ preventScroll: true });
    for (const item of page.querySelectorAll<HTMLDetailsElement>('details[data-project-disclosure]')) {
      if (openProjectDetails.has(item.dataset.projectDisclosure)) item.open = true;
    }
    if (activeId) {
      const replacement = this.document.getElementById(activeId);
      if (replacement && page.contains(replacement)) {
        replacement.focus({preventScroll:true});
        if (selection && replacement.matches('input[type="search"]')) {
          (replacement as HTMLInputElement).setSelectionRange(selection[0] ?? 0, selection[1] ?? 0);
        }
      }
    }
    page.scrollTop = scrollTop;
  }

  private renderEditorWorkspace(page: HTMLElement): void {
    if (!this.api.native) return;
    const project = this.project;
    const execution = this.data?.executionContexts?.find(item => item.projectId === project?.id);
    const epoch = this.identityEpoch;
    const key = JSON.stringify([epoch, project?.id, project?.name, execution, this.host, this.english, this.editorWorkspaceEnabled, this.editorProjectMatch]);
    if (this.editorPanel?.key !== key) {
      const previous = this.editorPanel?.element;
      const element = this.el('details', 'editor-workspace-section');
      element.open = previous?.open ?? false;
      element.append(this.el('summary', '', this.t('Integrazione con VS Code')), nativeWorkspacePanel(this.document, this.api, {
        project, execution, host: this.host, english: this.english,
        editorScoped: this.editorWorkspaceEnabled, editorMatch: this.editorProjectMatch,
        canConfigure: this.canConfigureTeam(),
        bindEditor: () => this.workbench.bindEditor(),
        current: () => !this.disposed && epoch === this.identityEpoch && this.view === 'workspace' && this.editorPanel?.key === key,
      }));
      if (previous?.isConnected) previous.replaceWith(element);
      this.editorPanel = { key, element };
    }
    if (!page.contains(this.editorPanel.element)) page.append(this.editorPanel.element);
  }

  private renderSettings(page: HTMLElement): void {
    const key = JSON.stringify([this.identityEpoch, this.english, this.data?.user.id, this.data?.user.role, this.data?.user.intelligence]);
    if (this.settingsPanel?.key === key && page.firstChild === this.settingsPanel.element) return;
    const previous = this.settingsPanel?.element;
    const groups = this.el('div', 'settings-groups');
    const add = (id: string, label: string, icon: IconName, detail:string, ...controls: HTMLElement[]) => {
      const group = this.el('details', 'settings-group');
      group.id = 'settings-' + id;
      group.open = previous?.querySelector<HTMLDetailsElement>('#' + group.id)?.open ?? false;
      const summary = this.el('summary');
      const description = this.el('span','settings-description');
      description.append(this.el('strong','',this.t(label)), this.el('small','',detail));
      summary.append(this.icon(icon), description);
      const body = this.el('div', 'settings-actions');
      body.append(...controls);
      group.append(summary, body);
      groups.append(group);
    };
    const jump = (view: View, label: string, icon: IconName) => {
      const action = this.button(this.t(label), () => this.goToView(view), { icon });
      action.dataset.view = view;
      return action;
    };
    const language = this.select([{ value: 'it', label: 'Italiano' }, { value: 'en', label: 'English' }], this.document.documentElement.lang);
    language.id = 'settings-language';
    language.addEventListener('change', () => {
      if (language.value !== this.document.documentElement.lang) this.toggleLanguage();
      this.q('#settings-language').focus();
    });
    const appearance = this.button(this.t('Aspetto'), () => this.appearanceDialog(), { icon: 'appearance' });
    appearance.id = 'appearance-settings';
    const alerts=this.operator && this.approvalAlerts.control(this.english);
    add('general', 'Generali', 'appearance', this.english ? 'Language and appearance' : 'Lingua e aspetto', this.field(this.t('Lingua'), language), appearance,...(alerts?[alerts]:[]));
    const tools = this.canWrite && this.data?.user.id !== 'guest';
    const topics = [this.t('Account e connessioni'), this.t('Catalogo modelli')];
    if (tools) topics.push(this.t('Strumenti'), this.t('Integrazioni MCP'));
    add('models', 'Modelli e strumenti', 'chip', topics.join(' · '),
      jump('connections', 'Account e connessioni', 'plug'), jump('models', 'Catalogo modelli', 'chip'),
      ...(tools ? [jump('tools', 'Strumenti', 'layers'), jump('mcp', 'Integrazioni MCP', 'plug')] : []));
    if (tools) add('orchestration', this.english ? 'Orchestration' : 'Orchestrazione', 'sliders',
      this.english ? 'Model selection, cloud quotas and parallel work' : 'Scelta del modello, quote cloud e attività parallele', this.intelligenceSettings());
    add('infrastructure', 'Infrastruttura', 'server', this.english ? 'Servers and cluster monitoring' : 'Server e monitoraggio del cluster', jump('servers', 'Gestisci server', 'remote'), jump('infrastructure', 'Dashboard cluster', 'activity'));
    if (this.api.native && this.api.configure)
      add('editor', 'VS Code', 'code', this.t('Connessione al gateway di VS Code'), this.button(this.t('Connessione al gateway di VS Code'), () => this.api.configure?.(), { icon: 'plug' }));
    add('help', 'Aiuto', 'info', this.t('Manuale interattivo'), jump('manual', 'Manuale interattivo', 'book'));
    page.replaceChildren(groups);
    this.settingsPanel = { key, element: groups };
  }

  private loadJournalIfVisible(): void {
    const run = this.currentRun;
    if (this.view === 'journey' && (!this.data?.workbenchFeatures?.projectJourney || this.teamRun===run?.id) && run && !this.journal.has(run.id) && !this.journalErrors.has(run.id)) void this.loadJournal(run);
  }

  private async loadJournal(run: Run, after = 0): Promise<void> {
    if (this.journalLoading.has(run.id)) return;
    this.journalLoading.add(run.id); this.journalErrors.delete(run.id);
    const epoch = this.identityEpoch;
    this.renderPage();
    try {
      const response = await this.api.request<{ events: RunEvent[]; nextCursor: number | null }>('GET', `/api/runs/${encodeURIComponent(run.id)}/events?after=${after}`);
      if (epoch !== this.identityEpoch) return;
      this.journal.set(run.id, { events: [...(after ? this.journal.get(run.id)?.events ?? [] : []), ...response.events], nextCursor: response.nextCursor });
      if (this.journal.size > 50) this.journal.delete(this.journal.keys().next().value!);
    } catch (error) { if (epoch === this.identityEpoch) this.journalErrors.set(run.id, this.errorMessage(error)); }
    finally {
      if (epoch === this.identityEpoch) {
        this.journalLoading.delete(run.id);
        if (!this.disposed && this.view === 'journey' && this.currentRun?.id === run.id) this.renderPage();
      }
    }
  }

  private runEvents(runId: string): RunEvent[] {
    const events = this.journal.get(runId)?.events ?? [];
    const liveEvents = this.events.filter(event => event.runId === runId && event.id > 0);
    return Array.from(new Map([...events, ...liveEvents].map(event => [event.id, event])).values()).sort((a, b) => a.id - b.id);
  }

  private renderJourney(page: HTMLElement, expandedActions?: string): void {
    const project = this.project;
    if(this.data?.workbenchFeatures?.projectJourney && project && this.teamRun){
      const run=this.data.runs.find(r=>r.id===this.teamRun && r.projectId===project.id);
      const content = this.el('div', 'journey-run-page');
      if (run) {
        const inspect = this.el('section', 'journey-inspector');
        content.append(inspect); this.renderJourneyRun(inspect, run, expandedActions === run.id);
      }
      page.append(content); return;
    }
    page.append(this.pageIntro(project?.name ?? this.t('Percorso di lavoro'), this.t('Missioni, rami e risultati dello stesso progetto.'), this.t('PERCORSO')));
    if (!project || !this.data) return;
    const columns = this.el('div', 'journey-layout');
    const index = this.el('aside', 'journey-index'); index.setAttribute('aria-label', this.t('Cronologia del progetto'));
    const filter = this.input('search', this.journeyQuery, this.t('Cerca missione, file o agente'));
    filter.id = 'journey-search'; filter.setAttribute('aria-label', this.t('Cerca nella cronologia del progetto'));
    filter.addEventListener('input', () => { this.journeyQuery = filter.value; this.renderPage(); });
    index.append(filter);
    const query = this.journeyQuery.trim().toLocaleLowerCase();
    const conversations = this.data.conversations.filter(item => item.projectId === project.id && (!this.serverConversationMode() || item.id === this.conversationId)).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
    const runs = this.data.runs.filter(item => this.belongsToWork(item)).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    const activeRun = this.currentRun;
    for (const conversation of conversations) {
      const allRuns = runs.filter(run => run.conversationId === conversation.id);
      const matchingRuns = conversation.title.toLocaleLowerCase().includes(query) ? allRuns : allRuns.filter(run => [run.goal, ...run.tasks.map(task => task.label), ...this.data!.artifacts.filter(item => item.runId === run.id).map(item => item.name)].join(' ').toLocaleLowerCase().includes(query));
      if (query && !matchingRuns.length && !conversation.title.toLocaleLowerCase().includes(query)) continue;
      const section = this.el('section', `journey-thread${conversation.branch ? ' branch' : ''}`);
      const label = shortConversationTitle(conversation.title);
      const title = this.button('', () => this.selectConversation(conversation), { className: 'text-button thread-title', icon: conversation.branch ? 'git' : 'conversations', title: label });
      title.append(this.el('span', 'journey-thread-title', label));
      section.append(title);
      if (conversation.branch) { const parent = conversations.find(item => item.id === conversation.branch?.conversationId); if (parent) section.append(this.el('small', '', this.t`Ramo da ${shortConversationTitle(parent.title)}`)); }
      for (const run of matchingRuns) {
        const label = run.mode === 'mission' ? this.t('Missione') : this.t('Conversazione');
        const control = this.button('', () => this.openRun(run, 'journey'), { className: 'journey-run' });
        control.id = `journey-run-${run.id}`;
        control.setAttribute('aria-label', `${label} · ${shortConversationTitle(conversation.title)} · ${this.dateTime(run.createdAt)} · ${this.labels[run.status] ?? run.status}`);
        if (activeRun?.id === run.id) control.setAttribute('aria-current', 'true');
        control.append(this.el('span', 'journey-run-title', label), this.el('time', '', this.dateTime(run.createdAt)), this.pill(run.status)); section.append(control);
      }
      index.append(section);
    }
    if (this.data.history) index.append(this.el('p', 'fine-print', this.t`${this.data.runs.length} attività caricate · ${this.data.history.runs.total} nello storico personale`));
    if (this.historyCursor) index.append(this.button(this.historyLoading ? this.t('Caricamento…') : this.t('Carica attività precedenti'), () => this.loadHistory(), { className: 'button small full', disabled: this.historyLoading }));
    if (index.childElementCount === 1) index.append(this.el('p', 'empty', query ? this.t('Nessun risultato.') : this.t('Le conversazioni e le missioni del progetto appariranno qui.')));
    const inspect = this.el('section', 'journey-main'); inspect.setAttribute('aria-label', this.t('Dettaglio del percorso'));
    if (activeRun) this.renderJourneyRun(inspect, activeRun, expandedActions === activeRun.id);
    else inspect.append(this.el('h3', '', this.t('Seleziona una missione o un’attività')));
    columns.append(index, inspect); page.append(columns);
  }

  private async loadHistory(): Promise<void> {
    if (!this.historyCursor || this.historyLoading) return;
    this.historyLoading = true; const epoch = this.identityEpoch, cursor = this.historyCursor;
    try {
      const page = await this.api.request<HistoryPage<Run>>('GET', `/api/runs?limit=200&cursor=${encodeURIComponent(cursor)}`);
      if (!this.data || epoch !== this.identityEpoch) return;
      for (const run of page.items) this.historicRuns.set(run.id, run);
      this.data.runs = [...new Map([...this.data.runs, ...page.items].map(run => [run.id, run])).values()];
      if (this.historyCursor === cursor) this.historyCursor = page.nextCursor;
    } catch (error) { if (!this.disposed && epoch === this.identityEpoch) this.showBanner(this.errorMessage(error), true); }
    finally { if (!this.disposed && epoch === this.identityEpoch) { this.historyLoading = false; this.renderPage(); } }
  }
  private async loadEvidence(runId: string, cursor?: string): Promise<void> {
    const epoch = this.identityEpoch;
    try {
      const page = await this.api.request<HistoryPage<Evidence>>('GET', `/api/evidence?runId=${encodeURIComponent(runId)}&limit=100${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
      if (!this.data || epoch !== this.identityEpoch || !page?.items) return;
      for (const evidence of page.items) this.historicEvidence.set(evidence.id, evidence);
      this.data.evidence = [...new Map([...this.data.evidence, ...page.items].map(evidence => [evidence.id, evidence])).values()];
      this.evidencePages.set(runId, { nextCursor: page.nextCursor, total: page.total });
      if (this.view === 'journey' && this.currentRun?.id === runId) this.renderPage();
    } catch (error) { if (!this.disposed && epoch === this.identityEpoch) this.showBanner(this.errorMessage(error), true); }
  }
  private contextStillVisible(conversationId: string): () => boolean {
    const identity = this.identityEpoch, knowledge = this.knowledgeEpoch;
    return () => !this.disposed && this.identityEpoch === identity && this.knowledgeEpoch === knowledge && this.conversationId === conversationId;
  }
  private latestChatContext(): AgentTask | undefined {
    // The selected Journey run can belong to a different conversation or a writer subtask.
    const currentTurns = new Set(this.conversation?.messages.map(message => message.runId));
    for (const run of this.conversationRuns) {
      if (!currentTurns.has(run.id)) continue;
      const task = run.tasks.findLast(task => task.role === 'primary' && task.context);
      if (task) return task;
    }
    return undefined;
  }
  private windowDescription(route: ModelRoute): string {
    if (!route.contextWindow) return this.english ? 'YED1Z fallback limit' : 'Limite prudenziale di YED1Z';
    if (route.contextWindowSource === 'antigravity-session') return this.english ? 'Antigravity session window' : 'Finestra della sessione Antigravity';
    if (route.contextWindowSource === 'antigravity-ceiling') return this.english ? 'Antigravity model limit' : 'Limite del modello su Antigravity';
    if (route.contextWindowSource === 'claude-default') return this.english ? 'Claude default window' : 'Finestra predefinita di Claude';
    return this.english ? 'Context window' : 'Finestra di contesto';
  }
  private updateContextMeter(route: ModelRoute | undefined, automatic: boolean): void {
    const meter = this.q<HTMLButtonElement>('#composer-context');
    meter.hidden = !this.conversationId;
    if (meter.hidden) return;
    const task = this.latestChatContext(), report = task?.context;
    const window = route?.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
    const value = route ? (route.contextWindow ? '' : '≈') + (window >= 1_000_000 ? this.formatNumber(window / 1_000_000, 2) + 'M' : window >= 10000 ? this.formatNumber(window / 1000, 1) + 'k' : this.formatNumber(window)) : automatic ? 'Auto' : '—';
    const title = route ? [this.inferenceModelLabel(route), this.windowDescription(route) + ' · ' + this.formatNumber(window) + (this.english ? ' tokens' : ' token')]
      : [automatic ? this.t('Modello automatico') : this.t('Seleziona modello')];
    let percent: string | undefined;
    // A previous prefix budget can be much smaller than the full request.
    // Never transfer its percentage to a new route or a resized model.
    if (report?.requestBudgetTokens && report.requestTokens !== undefined &&
        (automatic || (route && task?.routeId === route.id && route.contextWindow === report.contextWindow))) {
      const ratio = report.requestTokens * 100 / report.requestBudgetTokens;
      // The input budget excludes the reply reservation. Even a full
      // allocation leaves space for the reply. Never round up to "full".
      percent = ratio > 0 && ratio < 1 ? '<1%' : ratio > 99 && ratio < 100 ? '>99%' : '≈' + this.formatNumber(ratio) + '%';
      title.push((this.english ? 'Last prompt' : 'Ultimo prompt') + ' · ' + (this.inferenceModelLabel(this.route(task?.routeId)) ?? task?.routeId),
        percent + (this.english ? ' of input budget' : ' del budget di input'),
        this.formatNumber(report.requestTokens) + ' / ' + this.formatNumber(report.requestBudgetTokens) + (this.english ? ' tokens' : ' token'));
    }
    const context = this.english ? 'Context' : 'Contesto';
    const label = this.q('#context-meter-label');
    const amount = this.q('#context-meter-value');
    // Keep the compact layout's single hideable label. Place it next to
    // the percentage when both the model window and last input are shown.
    const caption = percent ? 'Input' : context;
    if (label.textContent !== caption) label.textContent = caption;
    if (percent) {
      if (amount.textContent !== value + ' · Input ' + percent) amount.replaceChildren(value + ' · ', label, ' ' + percent);
    } else {
      if (label.parentElement !== meter) amount.before(label);
      if (amount.textContent !== value) amount.textContent = value;
    }
    meter.setAttribute('aria-label', context + ' ' + value + (percent ? ' · Input ' + percent : ''));
    meter.title = title.join(' · ');
  }
  private composerContextDialog(): void {
    const chat = this.conversation;
    if (!chat) return;
    const current = this.contextStillVisible(chat.id), task = this.latestChatContext();
    const { dialog, body } = this.modal(this.english ? 'Conversation context' : 'Contesto della chat', undefined, 'context-source chat-context-dialog');
    const automatic = this.automaticModel;
    const route = automatic ? undefined : this.route(this.routeId);
    const summary = this.el('section', 'chat-context-summary');
    summary.append(this.el('span', 'fine-print', this.english ? 'Next request' : 'Prossima richiesta'),
      this.el('strong', '', automatic ? this.t('Modello automatico') : this.inferenceModelLabel(route) ?? this.t('Seleziona modello')));
    if (route) {
      const window = route.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
      const mission = this.q<HTMLSelectElement>('#mode-select').value === 'mission';
      const reserved = reservedResponseTokens(window, mission ? route.maxOutputTokens : Math.min(route.maxOutputTokens ?? CHAT_OUTPUT_LIMIT, CHAT_OUTPUT_LIMIT));
      const budget = promptTokenBudget(window, reserved);
      const capacity = this.el('div', 'chat-context-capacity');
      capacity.append(this.el('span', '', this.windowDescription(route)),
        this.el('strong', '', this.formatNumber(window) + (this.english ? ' tokens' : ' token')));
      summary.append(capacity, this.el('span', 'fine-print', (this.english ? 'Estimated maximum input before tools' : 'Input massimo stimato prima degli strumenti') + ' · ' + this.formatNumber(budget)));
      if (route.contextWindowSource === 'antigravity-ceiling' && route.acpContextWindow) {
        const reported = this.formatNumber(route.acpContextWindow);
        summary.append(this.el('span', 'fine-print', this.english
          ? `The CLI reports ${reported} tokens. YED1Z uses the lower limit published by Google for this model.`
          : `La CLI indica ${reported} token. YED1Z applica il limite più basso pubblicato da Google per questo modello.`));
      }
      if (!route.contextWindow) summary.append(this.el('span','fine-print',this.english ? 'The provider did not report a window.' : 'Il provider non ha dichiarato la finestra.'));
    } else if (automatic) summary.append(this.el('span', 'fine-print', this.english
      ? 'YED1Z selects the model and its context window when you send the message.'
      : 'YED1Z sceglie il modello e la relativa finestra di contesto all’invio.'));
    body.append(summary);
    if (task?.context) {
      const model = this.inferenceModelLabel(this.route(task.routeId)) ?? task.routeId;
      const { requestTokens, requestBudgetTokens, estimatedTokens, budgetTokens, reservedOutputTokens, automaticCompaction, contextWindow } = task.context;
      const full = requestTokens !== undefined && requestBudgetTokens !== undefined;
      const history = this.el('section', 'chat-context-history');
      const tokens = '≈' + this.formatNumber(full ? requestTokens : estimatedTokens) + ' / ' + this.formatNumber(full ? requestBudgetTokens : budgetTokens);
      history.append(this.el('span', 'fine-print', (this.english ? 'Last prompt' : 'Ultimo prompt') + ' · ' + model +
        (contextWindow ? ' · ' + this.formatNumber(contextWindow) + (this.english ? ' tokens' : ' token') : '')),
        this.el('strong', '', tokens + (full ? (this.english ? ' input tokens' : ' token di input') : (this.english ? ' prefix tokens' : ' token del prefisso'))));
      if (full) history.append(this.el('span', 'fine-print', this.english
        ? 'The percentage shows how much of the input budget the last prompt used. YED1Z reserved another ' + this.formatNumber(reservedOutputTokens) + ' tokens for the reply.'
        : 'La percentuale indica la quota del budget di input usata dall’ultimo prompt. Per la risposta YED1Z ha riservato altri ' + this.formatNumber(reservedOutputTokens) + ' token.'));
      if (automaticCompaction) history.append(this.el('span', 'fine-print', (this.english ? 'Automatically compacted replies' : 'Risposte compattate in automatico') +
        ' · ' + this.formatNumber(automaticCompaction.replyCount) + ' (≈−' + this.formatNumber(automaticCompaction.estimatedTokensSaved) + (this.english ? ' tokens)' : ' token)')));
      const sources = this.el('details', 'context-manifest');
      sources.append(this.el('summary', '', this.english ? 'View budget and sources' : 'Vedi budget e fonti'), this.contextElement(task.context));
      history.append(sources);
      body.append(history);
    }
    const actions = this.el('footer', 'dialog-footer chat-context-actions');
    actions.append(this.button(this.t('Stato del lavoro'), () => this.checkpointDialog(), { className: 'button subtle', icon: 'file' }));
    dialog.append(actions);
    if (!this.data?.workbenchFeatures?.contextCompaction || !this.canWrite || chat.ownerId !== this.data.user.id) return;
    const controls = this.el('div', 'context-compaction');
    const threshold = this.data.workbenchFeatures.automaticCompactionPercent;
    const autoNotice = threshold ? (this.english ? 'Automatic compaction at ' + threshold + '% of the context budget. ' :
      'Compattazione automatica all’' + threshold + '% del budget per il contesto. ') : '';
    controls.append(this.el('p', 'fine-print', autoNotice + (this.english
      ? 'Long replies can be shortened for the model. The originals stay in the chat.'
      : 'Il modello può ricevere estratti delle risposte lunghe. Gli originali restano in chat.')));
    const feedback = this.el('p', 'fine-print context-compaction-feedback'); feedback.setAttribute('role','status');
    const lastId = chat.messages.at(-1)?.id;
    const compact = this.button(this.english ? 'Compact context' : 'Compatta contesto', async () => {
      if (!current() || !lastId) return;
      const endpoint = '/api/conversations/' + encodeURIComponent(chat.id);
      const checkpoint = await this.api.request<ContextCheckpoint | null>('GET', endpoint + '/checkpoint');
      if (!current() || !dialog.open) return;
      const result = await this.api.request<{ revision: number; replyCount: number; estimatedTokensSaved: number }>('POST', endpoint + '/compact', { lastMessageId: lastId, expectedRevision: checkpoint?.revision ?? 0 });
      if (!current() || !dialog.open) return;
      feedback.textContent = result.replyCount ? (this.english
        ? `${result.replyCount} replies compacted. Estimated history reduction: ${this.formatNumber(result.estimatedTokensSaved)} tokens. The meter updates with the next assembled prompt.`
        : `Risposte compattate: ${result.replyCount}. Riduzione stimata della cronologia: ${this.formatNumber(result.estimatedTokensSaved)} token. La percentuale si aggiorna al prossimo prompt assemblato.`)
        : (this.english ? 'The history is already compact. There are no additional long replies.' : 'La cronologia è già compatta. Non ci sono altre risposte lunghe.');
    }, { className:'button primary', icon:'layers', disabled:!lastId || !!this.openChat || !!this.activeMission });
    if (this.openChat || this.activeMission) feedback.textContent = this.english ? 'Available when the current activity finishes.' : 'Disponibile al termine dell’attività in corso.';
    controls.append(compact, feedback);
    actions.prepend(controls);
  }
  private async manifestsDialog(run: Run): Promise<void> {
    const current = this.runStillVisible(run);
    const manifests = await this.api.request<ContextManifest[]>('GET', `/api/runs/${encodeURIComponent(run.id)}/context`);
    if (!current()) return;
    const { body } = this.modal(this.t('Contesto passato a ogni modello'), this.t('Ogni tentativo conserva la sua versione, la scelta di routing e il digest del prompt.'), 'context-source');
    if (!manifests?.length) { body.append(this.el('p', 'empty', this.t('Nessun manifest registrato per questa missione precedente.'))); return; }
    for (const manifest of manifests) {
      const details = this.el('details', 'context-manifest');
      details.append(this.el('summary', '', `${this.route(manifest.routeId)?.label ?? manifest.routeId} · ${this.dateTime(manifest.createdAt)}`), this.el('code', 'release-digest', manifest.promptDigest), this.contextElement(manifest.report));
      if (manifest.routing) details.append(this.el('p', 'fine-print', manifest.routing.reason));
      body.append(details);
    }
    body.append(this.button(this.t('Scarica manifest'), () => this.downloadJson(`contesti-${run.id}.json`, manifests), { className: 'button subtle', icon: 'download' }));
  }

  private runStillVisible(run: Run): () => boolean {
    const epoch = this.identityEpoch, knowledge = this.knowledgeEpoch;
    return () => !this.disposed && epoch === this.identityEpoch && knowledge === this.knowledgeEpoch && this.currentRun?.id === run.id && !!this.data?.runs.some(item => item.id === run.id);
  }

  private async checkpointDialog(): Promise<void> {
    if (!this.conversationId) return;
    const conversationId = this.conversationId;
    const current = this.contextStillVisible(conversationId);
    const checkpoint = await this.api.request<ContextCheckpoint | null>('GET', `/api/conversations/${encodeURIComponent(conversationId)}/checkpoint`);
    if (!current()) return;
    const { dialog, body } = this.modal(this.t('Stato del lavoro'), this.t('Resta associato a questa conversazione e alle sue fonti quando cambi modello, account o interfaccia.'), 'context-source');
    if (checkpoint) body.append(this.el('p', 'fine-print', this.t`Revisione ${checkpoint.revision} · ${checkpoint.messageRefs.length} messaggi con provenienza · ${checkpoint.method === 'extractive' ? this.t('Intenti originali, senza sintesi inventate') : this.t('Obiettivo e decisioni confermati')}`));
    const form = this.el('form'), objective = this.el('textarea'); objective.rows = 3; objective.value = checkpoint?.objective ?? '';
    const fields = Object.fromEntries((['constraints', 'decisions', 'superseded', 'openWork'] as const).map(key => { const area = this.el('textarea'); area.rows = 3; area.value = checkpoint?.[key].join('\n') ?? ''; return [key, area]; })) as Record<'constraints' | 'decisions' | 'superseded' | 'openWork', HTMLTextAreaElement>;
    form.append(this.field(this.t('Obiettivo attuale'), objective), this.field(this.t('Vincoli correnti, uno per riga'), fields.constraints), this.field(this.t('Decisioni'), fields.decisions), this.field(this.t('Decisioni superate'), fields.superseded), this.field(this.t('Lavoro aperto'), fields.openWork));
    if (this.canWrite) {
      const error = this.el('p', 'form-error'); error.hidden = true;
      const save = this.el('button', 'button primary', this.t('Salva stato del lavoro')); save.type = 'submit'; form.append(error, save);
      form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(save, error, async () => {
        await this.api.request('PUT', `/api/conversations/${encodeURIComponent(conversationId)}/checkpoint`, { objective: objective.value, ...Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value.split('\n').map(value => value.trim()).filter(Boolean)])), expectedRevision: checkpoint?.revision ?? 0, sourceRefs: checkpoint?.sourceRefs ?? [] });
        dialog.close(); this.toast(this.t('Stato del lavoro salvato con provenienza.'));
      }); });
    } else { objective.readOnly = true; for (const field of Object.values(fields)) field.readOnly = true; }
    body.append(form);
  }

  private renderJourneyRun(inspect: HTMLElement, run: Run, expandedActions: boolean): void {
    const header = this.el('header', 'journey-summary');
    inspect.append(header);
    const meta = this.el('div', 'journey-run-meta');
    const timestamp = this.el('time', '', this.dateTime(run.createdAt));
    timestamp.dateTime = run.createdAt;
    meta.append(this.el('span', '', run.mode === 'mission' ? this.t('Missione') : this.t('Conversazione')), timestamp);
    const head = this.el('div', 'journey-run-heading');
    const title = this.el('h2', '', this.runConversationTitle(run));
    title.tabIndex = -1;
    head.append(title, this.pill(run.status));
    header.append(meta, head);
    const workspace = run.worktree?.workspace ?? (run.spec?.editorWorkspace?.windowRoot ? run.spec.editorWorkspace.path : run.spec?.workspace);
    const targetId = run.spec?.targetId;
    const target = this.serverLabels.runTarget(run) ?? this.data?.targets.find(entry => entry.id === targetId)?.label ?? targetId;
    if (target || workspace && workspace !== '.') {
      header.append(this.el('p', 'journey-workspace', [target, workspace === '.' ? undefined : workspace].filter(Boolean).join(' · ')));
    }

    const buttons = this.el('div', 'journey-main-actions');
    const thread = this.data?.conversations.find(chat => chat.id === run.conversationId && chat.projectId === run.projectId);
    if (thread) {
      buttons.append(this.button(this.t('Apri conversazione'), () => {
        if (run.ownerId === this.data?.user.id) this.openRun(run, 'control');
        else this.selectConversation(thread);
      }, { icon: 'arrow', className: 'button small primary' }));
    } else {
      header.append(this.el('p', 'fine-print', this.english ? 'Shared mission. The conversation is unavailable here.' : 'Missione condivisa. La conversazione non è disponibile qui.'));
    }
    const source = thread?.messages.find(message => message.id === run.sourceMessageId) ??
      thread?.messages.find(message => message.role === 'user' && message.runId === run.id);
    buttons.append(this.button(source?.attachmentIds?.length ? this.t('Leggi la richiesta e gli allegati') : this.t('Leggi la richiesta'), () => {
      const { body } = this.modal(this.t('Richiesta alla base del percorso'));
      body.append(renderMarkdown(this.document, source?.text ?? run.goal));
      for (const id of source?.attachmentIds ?? []) {
        const name = this.data?.artifacts.find(item => item.id === id)?.name;
        if (name) body.append(this.button(name, () => this.openArtifact(id), { className: 'text-button', icon: 'file' }));
      }
    }, { className: 'button small subtle', icon: 'file' }));
    buttons.append(this.button(this.t('Dossier consegna'), async () => {
      const current = this.runStillVisible(run);
      const dossier = await this.api.request('GET', `/api/runs/${encodeURIComponent(run.id)}/dossier`);
      if (current()) await this.downloadJson(`consegna-${run.id}.json`, dossier);
    }, { className: 'button small subtle', icon: 'download' }));
    if (this.canControlRun(run) && !closedRunStatuses.has(run.status) && !(run.mode === 'chat' && ['paused','interrupted'].includes(run.status))) {
      const paused = ['paused','interrupted'].includes(run.status);
      buttons.append(this.button(paused ? this.t('Riprendi') : this.t('Pausa'), () => this.runAction(run, paused ? 'resume' : 'pause'), {className:'button small subtle',icon:paused?'play':'pause'}), this.button(this.t('Guida'), () => this.steerDialog(run), {className:'button small subtle',icon:'edit'}));
    }
    const more = this.el('details', 'journey-more');
    more.dataset.runId = run.id; more.open = expandedActions;
    const disclosure = this.el('summary', 'button small subtle');
    disclosure.id = 'journey-more-summary';
    disclosure.append(this.icon('more'), this.el('span', '', this.t('Altre azioni')));
    const secondary = this.el('div', 'journey-secondary-actions');
    secondary.append(
      this.button(this.t('Copia collegamento'), () => this.runLink(run), { icon: 'share', className: 'button small subtle' }),
      this.button(this.t('Contesti dei tentativi'), () => this.manifestsDialog(run), { icon: 'layers', className: 'button small subtle' }),
    );
    if (this.data?.workbenchFeatures?.runGrants) {
      secondary.append(this.button(this.t('Accesso alla missione'), () => this.runAccessDialog(run), { className: 'button small subtle', icon: 'people' }));
    }
    if (source && this.conversation?.id === run.conversationId && this.canWrite) {
      secondary.append(this.button(this.t('Crea ramo dalla richiesta'), () => this.branchDialog(source.id), { icon: 'layers', className: 'button small subtle' }));
    }
    const previous = this.data?.runs.find(item => item.id === run.parentRunId);
    if (previous) {
      secondary.append(this.button(this.t`Precedente · ${this.dateTime(previous.createdAt)}`, () => this.openRun(previous, 'journey'), { className: 'button small subtle', icon: 'layers' }));
    }
    more.append(disclosure, secondary);
    const actions = this.el('div', 'journey-actions'); actions.append(buttons, more); header.append(actions);

    const events = this.runEvents(run.id);
    const selected = events.find(event => event.id === this.journeyEventId);
    const slice = selected ? events.filter(event => event.id <= selected.id) : events;
    const visible = selected ? this.historicalRun(run, slice) : run;
    const overview = this.el('div', 'journey-overview'), map = this.el('section', 'journey-map'), log = this.el('section', 'journey-log');
    overview.append(map, log); inspect.append(overview);
    const mapLabel = this.el('div', 'journey-section'); mapLabel.append(this.el('h3', '', this.t('Dipendenze e rami')));
    if (selected) mapLabel.append(this.el('span', 'pill', this.dateTime(selected.createdAt)));
    if (selected) { const live = this.button(this.t('Torna adesso'), () => { this.journeyEventId = undefined; this.renderPage(); }, { className: 'button small subtle' }); live.id = 'journey-live'; mapLabel.append(live); }
    map.append(mapLabel);
    if (visible.tasks.length) { map.append(this.taskGraph(visible, true)); if (visible.tasks.length > 24) map.append(taskBrowser(this.q('#page-view'), visible, this.taskId, this.agentViewControls(), id => { this.taskId = id; this.taskTab = 'output'; this.renderPage(); }, id => this.route(id)?.label)); }
    else map.append(this.el('p', 'empty', selected ? this.t('Nessuna attività documentata a questo punto.') : this.t('Non ci sono attività registrate.')));
    if (this.taskId && visible.tasks.some(task => task.id === this.taskId)) {
      const taskPanel = this.el('div', 'journey-task'); taskPanel.id = 'journey-active-task'; map.append(taskPanel);
      this.renderTaskDetail(taskPanel, visible, !!selected);
    }
    this.renderJourneyEvents(log, run, events, selected);
    const evidenceIds = new Set(slice.flatMap(event => typeof event.data?.evidenceId === 'string' ? [event.data.evidenceId] : []));
    const artifactIds = new Set(slice.flatMap(event => typeof event.data?.artifactId === 'string' ? [event.data.artifactId] : []));
    const evidence = this.data?.evidence.filter(item => item.runId === run.id && (!selected || evidenceIds.has(item.id))) ?? [];
    const deliveries = this.el('section', 'journey-results');
    if (evidence.length) {
      deliveries.append(this.el('h3', '', this.t('Verifiche ed evidenze')));
      for (const item of evidence) {
        const row = this.el('div', 'journey-evidence'); row.append(this.pill(item.ok ? 'succeeded' : 'failed'), this.button(item.title, () => this.textDialog(item.title, item.output), { className: 'text-button' }));
        const task = visible.tasks.find(task => task.id === item.taskId);
        if (task) row.append(this.button(this.t('Segui percorso'), () => { this.taskId = task.id; this.taskTab = 'output'; this.renderPage(); this.document.getElementById(`journey-graph-${task.id}`)?.focus(); }, { className: 'text-button trace-evidence' }));
        deliveries.append(row);
      }
    }
    for (const file of this.data?.artifacts.filter(item => item.runId === run.id && (!selected || artifactIds.has(item.id))) ?? []) deliveries.append(this.button(file.name, () => this.openArtifact(file.id), { icon: 'file', className: 'text-button journey-artifact' }));
    if (!selected) {
      const page = this.evidencePages.get(run.id);
      if (!page || page.nextCursor) deliveries.append(this.button(page ? this.t('Carica altre prove') : this.t('Carica tutte le prove della missione'), () => this.loadEvidence(run.id, page?.nextCursor ?? undefined), { className: 'button small subtle' }));
      if (run.verification?.artifactDigest) deliveries.append(this.el('p', 'fine-print release-digest', this.t`Artefatto verificato · ${run.verification.artifactDigest}`));
      this.renderWorktree(deliveries, run); this.renderRunOperations(deliveries, run);
    }
    if (deliveries.childElementCount) inspect.append(deliveries);
  }

  private renderWorktree(parent: HTMLElement, run: Run): void {
    const worktree = run.worktree;
    if (!worktree) return;
    const box = this.el('section', 'journey-operations');
    box.append(this.el('h4', '', this.t('Candidato Git isolato')), this.el('p', 'fine-print', `Base ${worktree.baseCommit.slice(0, 12)}${worktree.candidateCommit ? this.t` · Candidato ${worktree.candidateCommit.slice(0, 12)}` : ''}${worktree.promotedRef ? this.t` · Pubblicato come ${worktree.promotedRef}` : ''}`));
    const artifact = this.data?.artifacts.find(item => item.id === worktree.reviewArtifactId);
    if (artifact) box.append(this.button(this.t('Apri differenze verificate'), () => this.openArtifact(artifact.id, true), { className: 'text-button', icon: 'code' }));
    if (worktree.changedFiles?.length) {
      const details = this.el('details', 'advanced'); details.append(this.el('summary', '', this.t`File modificati (${worktree.changedFiles.length})`));
      const files = this.el('ul');
      for (const file of worktree.changedFiles) { const item = this.el('li'); item.append(this.el('code', '', file)); files.append(item); }
      details.append(files); box.append(details);
    }
    const uncertain = run.operations?.some(operation => operation.state === 'uncertain');
    if (!uncertain && worktree.state === 'verified' && run.verification && this.operator) {
      const verificationDigest = run.verification.digest;
      box.append(this.button(this.t('Promuovi candidato'), () => this.confirm(this.t('Pubblica il candidato Git?'), this.t('Crea un ramo gestito a partire dal candidato verificato.'), async () => {
        await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/promote`, { verificationDigest }); await this.refresh();
      }), { className: 'button small primary', icon: 'check' }));
    }
    if (!uncertain && worktree.state === 'promoted' && closedRunStatuses.has(run.status) && this.operator) {
      box.append(this.button(this.t('Rimuovi checkout temporaneo'), () => this.confirm(this.t('Rimuovi il checkout temporaneo?'), this.t('Il coordinator verifica che il checkout sia pulito prima di rimuoverlo.'), async () => {
        await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/cleanup`, {}); await this.refresh();
      }), { className: 'text-button', icon: 'trash' }));
    }
    parent.append(box);
  }

  private renderJourneyEvents(inspect: HTMLElement, run: Run, events: RunEvent[], selected?: RunEvent): void {
    const heading = this.el('div', 'journey-section'); heading.append(this.el('h3', '', this.t('Registro attività'))); inspect.append(heading);
    if (this.journalLoading.has(run.id)) inspect.append(this.el('p', 'fine-print', this.t('Caricamento del registro…')));
    const error = this.journalErrors.get(run.id);
    if (error) inspect.append(this.el('p', 'form-error', error), this.button(this.t('Ricarica registro'), () => this.loadJournal(run), { className: 'button small' }));
    if (selected) {
      const eventDetail = this.el('div', 'journey-event-detail'); eventDetail.append(this.el('time', '', this.dateTime(selected.createdAt)), this.el('p', '', selected.text ?? this.eventTitle(selected.type))); inspect.append(eventDetail);
    }
    const recorded = events.filter(event => event.type !== 'state.changed');
    const list = this.el('div', 'journey-events'); list.setAttribute('aria-label', this.t('Transizioni registrate'));
    for (const event of recorded) {
      const card = this.button(event.text ?? this.eventTitle(event.type), () => { this.journeyEventId = event.id; this.taskId = event.taskId ?? ''; this.taskTab = 'events'; this.renderPage(); }, { className: 'journey-event' });
      card.id = `journal-event-${event.id}`;
      card.prepend(this.el('time', '', this.time(event.createdAt)));
      if (event.id === selected?.id) card.setAttribute('aria-current', 'true');
      list.append(card);
    }
    if (recorded.length) inspect.append(list);
    else if (!this.journalLoading.has(run.id) && !error) inspect.append(this.el('p', 'empty', this.t('Nessuna transizione registrata.')));
    const cursor = this.journal.get(run.id)?.nextCursor;
    if (cursor != null) inspect.append(this.button(this.t('Carica altri eventi'), () => this.loadJournal(run, cursor), { className: 'button small' }));
  }

  private historicalRun(run: Run, events: RunEvent[]): Run {
    const planned = new Set(events.flatMap(event => event.type === 'plan.created' && Array.isArray(event.data?.taskIds) ? event.data.taskIds.filter(id => typeof id === 'string') : []));
    const tasks = run.tasks.flatMap(task => {
      const history = events.filter(event => event.taskId === task.id);
      const transition = history.findLast(event => ['route.queued', 'task.updated', 'task.attempt_started', 'task.attempt_finished'].includes(event.type));
      if (!transition && !planned.has(task.id)) return [];
      const state = transition?.type === 'task.attempt_started' ? 'running' : transition?.type === 'route.queued' || !transition ? 'queued' : transition?.data?.status;
      const route = history.findLast(event => event.type === 'route.selected')?.data?.chosenRouteId;
      const status = (['queued', 'running', 'succeeded', 'failed', 'cancelled', 'blocked'] as const).find(value => value === state);
      const recordedEvidence = history.flatMap(event => event.type === 'evidence.created' && typeof event.data?.evidenceId === 'string' ? [event.data.evidenceId] : []);
      return [{ ...task, status: status ?? 'queued' as const, control: transition?.data?.control === 'paused' ? 'paused' as const : undefined, routeId: typeof route === 'string' ? route : '', evidenceIds: recordedEvidence, attempts: undefined, output: undefined, error: undefined, context: undefined, routing: undefined }];
    });
    return { ...run, tasks };
  }

  private runLink(run: Run): void {
    const fragment = new URLSearchParams({project:run.projectId,conversation:run.conversationId,run:run.id,view:'journey'});
    this.shareJourneyLink(fragment,this.t('Collegamento alla missione'),this.t('Per aprire il percorso serve un account autorizzato a leggere la missione.'));
  }

  private shareJourneyLink(fragment:URLSearchParams,title:string,description:string): void {
    const origin=this.host?.endpoint ?? this.win.location.origin;
    const {dialog,body}=this.modal(title,description);
    dialog.dataset.teamProject=fragment.get('project')??'';
    const field=this.input('text',origin+'/control#'+fragment.toString());field.readOnly=true;
    body.append(this.field(this.t('Indirizzo'),field));field.focus();field.select();
    body.append(this.button(this.t('Copia'),async()=>{
      try{
        if(this.api.copyText)await this.api.copyText(field.value);
        else await this.win.navigator.clipboard.writeText(field.value);
        this.toast(this.t('Collegamento copiato.'));
      }catch{
        field.focus();field.select();
        this.toast(this.english?'Use the copy command for the selected link.':'Usa il comando Copia sul collegamento selezionato.');
      }
    },{className:'button primary'}));
  }

  private renderRunOperations(parent: HTMLElement, run: Run, uncertainOnly = false): void {
    const operations = run.operations?.filter(operation => !uncertainOnly || operation.state === 'uncertain') ?? [];
    if (!operations.length) return;
    const section = this.el('section', 'journey-operations');
    section.append(this.el('h4', '', uncertainOnly ? this.t('Effetti da verificare') : this.t('Effetti registrati')));
    const states: Record<RunOperation['state'], string> = { dispatched: this.t('Avviamento'), awaiting_approval: this.t('Attende approvazione'), running: this.t('In corso'), succeeded: this.t('Riuscito'), failed: this.t('Fallito'), denied: this.t('Negato'), uncertain: this.t('Esito da verificare'), reconciled: this.t('Esito riconciliato') };
    for (const operation of operations) {
      const row = this.el('article', 'run-operation');
      const state = operation.state === 'denied' && operation.approvalExpired ?
        (this.document.documentElement.lang === 'en' ? 'Approval expired' : 'Approvazione scaduta') : states[operation.state];
      row.append(this.el('strong', '', operation.label), this.el('span', 'fine-print', `${state} · ${this.dateTime(operation.finishedAt ?? operation.startedAt)}`));
      if (operation.reconciliation) row.append(this.el('p', 'fine-print', `${this.reconciliationLabel(operation.reconciliation.outcome)} · ${operation.reconciliation.note}`));
      if (operation.evidenceId) {
        const evidence = this.data?.evidence.find(item => item.id === operation.evidenceId);
        if (evidence) row.append(this.button(this.t('Apri evidenza'), () => this.textDialog(evidence.title, evidence.output), { className: 'text-button' }));
      }
      if (operation.state === 'uncertain' && this.operator && run.ownerId === this.data?.user.id) {
        row.append(this.button(this.t('Registra esito verificato'), () => this.reconcileDialog(run, operation), { className: 'button small subtle', icon: 'check' }));
      }
      section.append(row);
    }
    parent.append(section);
  }

  private reconcileDialog(run: Run, operation: RunOperation): void {
    const { dialog, body } = this.modal(run.mode === 'chat' ? (this.english ? 'Verify outcome' : 'Verifica esito') : this.t('Riconcilia l’effetto'),
      run.mode === 'chat' ? (this.english
        ? `YED1Z could not confirm what “${operation.label}” changed. Check the files and processes on the machine before recording an outcome.`
        : `YED1Z non ha potuto confermare gli effetti di «${operation.label}». Controlla i file e i processi sulla macchina prima di registrare l’esito.`)
        : this.t`Verifica l’operazione «${operation.label}» sul target e registra ciò che hai osservato.`);
    if (run.mode === 'chat') {
      body.append(this.el('p','fine-print',this.english
        ? 'Recording an outcome does not run the operation again. If you are unsure, choose “Verify later”. You can continue chatting while conflicting changes remain blocked.'
        : 'Registrare l’esito non riesegue l’operazione. Se hai dubbi, scegli «Verifica più tardi». Puoi continuare in chat. Le modifiche in conflitto restano sospese.'));
      const others = run.operations?.filter(item => item.state === 'uncertain' && item.id !== operation.id);
      if (others?.length) {
        const list = this.el('details');
        list.append(this.el('summary','',this.english ? 'Other operations to verify' : 'Altre operazioni da verificare'));
        for (const other of others) list.append(this.button(other.label, () => {
          dialog.close(); this.reconcileDialog(run, other);
        }, {className:'button small subtle'}));
        body.append(list);
      }
      const workspace = this.observedRunWorkspace(run);
      body.append(this.el('p', 'fine-print', [workspace, this.dateTime(operation.startedAt)].filter(Boolean).join(' · ')));
      const action = run.tasks.find(task => task.id === operation.taskId)?.actions?.find(item => item.id === operation.id);
      if (action && run.errorCode !== 'WORKSPACE_READ_REVOKED') {
        body.append(actionPreview({
          ...this.viewControls(), copyText:this.copyChatText.bind(this),
          targetName:id => this.serverLabels.runTarget(run,id),
          readEvidence:id => this.api.request<Evidence>('GET', '/api/evidence/' + encodeURIComponent(id))
        }, action, {runId:run.id,taskId:operation.taskId}, 0));
      }
    }
    const form = this.el('form');
    form.noValidate = true; // Validate trimmed text and show errors in the app language.
    const outcome = this.select([{ value: '', label: this.t('Scegli un esito') }, ...(['applied', 'not_applied', 'rolled_back'] as const).map(value => ({ value, label: this.reconciliationLabel(value) }))], '');
    outcome.required = true;
    const note = this.el('textarea'); note.required = true; note.minLength = 8; note.maxLength = 4000; note.rows = 4;
    const stopped = this.input('checkbox'); stopped.required = true;
    const error = this.el('p', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert');
    const save = this.el('button', 'button primary', this.t('Registra esito')); save.type = 'submit';
    const controls = this.el('div','row');
    controls.append(save, this.button(this.english ? 'Verify later' : 'Verifica più tardi', () => dialog.close(), {className:'button subtle'}));
    const noteHint = this.english ? 'Describe what you checked on the target (at least 8 characters).' : 'Descrivi cosa hai verificato sulla macchina (almeno 8 caratteri).';
    form.append(this.field(this.t('Esito verificato'), outcome), this.field(this.t('Evidenza osservata'), note, noteHint), this.field(this.t('Ho verificato che il vecchio esecutore sia terminato o non possa più modificare la risorsa'), stopped), error, controls); body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (save.disabled) return;
      const invalid = (field: HTMLElement, message: string) => {
        error.textContent = message;
        error.hidden = false;
        field.focus();
      };
      if (!outcome.value) return invalid(outcome, this.t('Scegli un esito'));
      if (note.value.trim().length < note.minLength) return invalid(note, noteHint);
      if (!stopped.checked) return invalid(stopped, this.english ? 'Check that the previous executor can no longer modify the resource.' : 'Verifica che il vecchio esecutore non possa più modificare la risorsa.');
      void this.formAction(save, error, async () => {
        try {
          await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/reconcile`, { operationId: operation.id, outcome: outcome.value, note: note.value.trim(), executorStopped: stopped.checked });
        } catch (reason) {
          if (reason instanceof ApiError && reason.code === 'RUNNER_STILL_RUNNING')
            throw new Error(this.english ? 'The operation is still running. Check again when it stops.' : 'L’operazione è ancora in corso. Verifica di nuovo quando termina.');
          if (reason instanceof ApiError && reason.status >= 500)
            throw new Error(this.english ? 'Outcome not confirmed. Refresh the turn before retrying the verification.' : 'Esito non confermato. Aggiorna il turno prima di riprovare la verifica.');
          throw reason;
        }
        dialog.close(); await this.refresh();
      });
    });
    outcome.focus();
  }

  private renderBranchOrigin(chat?: Conversation): void {
    const slot = this.q('#chat-branch-origin');
    const branch = chat?.branch;
    slot.hidden = !branch;
    if (!chat || !branch) { slot.replaceChildren(); return; }
    const parent = this.data?.conversations.find(item => item.id === branch.conversationId);
    const available = !!parent || !!this.data?.chatArchive?.ids.includes(branch.conversationId);
    const index = chat.messages.findIndex(message => message.id === branch.messageId);
    const number = branch.messageNumber ?? (index >= 0 ? (chat.messageWindow?.before ?? 0) + index + 1 : undefined);
    const label = parent ? this.t`Origine del ramo · ${shortConversationTitle(parent.title)}` : this.t('Conversazione di origine');
    const point = number ? this.t` · messaggio ${number}` : '';
    const text = available ? label + point : this.t('Conversazione di origine non disponibile');
    const previous = slot.firstElementChild as HTMLElement | null;
    if (previous?.dataset.childId === chat.id && previous.textContent === text && (previous.tagName === 'BUTTON') === available) return;
    const origin = available
      ? this.button('', () => this.openBranchOrigin(chat.id, branch), {className:'text-button branch-origin',icon:'git',title:text})
      : this.el('span','branch-origin fine-print',text);
    if (available) {
      origin.append(this.el('span', 'branch-parent-label', label));
      if (point) origin.append(this.el('span', 'branch-anchor-label', point));
    }
    origin.dataset.childId = chat.id;
    slot.replaceChildren(origin);
  }

  private async openBranchOrigin(childId: string, branch: NonNullable<Conversation['branch']>): Promise<void> {
    const epoch = this.identityEpoch, projectId = this.projectId;
    const current = () => !this.disposed && this.identityEpoch === epoch && this.conversationId === childId && this.projectId === projectId;
    let parent = this.data?.conversations.find(item => item.id === branch.conversationId);
    if (!parent) {
      if (!this.data?.chatArchive?.ids.includes(branch.conversationId)) return;
      const page = await this.api.request<Conversation>('GET', '/api/conversations/' + encodeURIComponent(branch.conversationId) + '/window');
      if (!current() || !this.data?.chatArchive?.ids.includes(branch.conversationId)) return;
      if (page.id !== branch.conversationId || page.projectId !== projectId || page.ownerId !== this.data.user.id) throw new Error(this.t('Conversazione non disponibile.'));
      parent = this.data.conversations.find(item => item.id === page.id);
      if (!parent) { this.data.conversations.push(page); parent = page; }
    }
    while (!parent.messages.some(message => message.id === branch.messageId) && parent.messageWindow?.before) {
      const before = parent.messageWindow.before;
      const page = await this.messageHistory.read(parent);
      if (!current() || !page) return;
      parent = page;
      if (page.messageWindow && page.messageWindow.before >= before) break;
    }
    const index = parent.messages.findIndex(message => message.id === branch.messageId);
    if (index < 0) throw new Error(this.t('Il messaggio di origine non è più presente nella conversazione.'));
    this.selectConversation(parent, index);
    const message = this.renderedMessages.get(branch.messageId)?.element;
    if (message) { message.tabIndex = -1; message.focus(); message.scrollIntoView?.({ block: 'center' }); }
  }

  private branchDialog(preferredMessageId?: string, origin?: ConversationMenuPosition): void {
    const conversation = this.conversation;
    if (!conversation || !this.canWrite || !conversation.messages.length) return;
    const { dialog, body } = this.modal(this.t('Crea ramo della conversazione'), this.t('La nuova conversazione riprende la cronologia fino al messaggio scelto, incluso.'), 'branch-dialog');
    const cancel = origin ? this.enableConversationBack(dialog, origin) : () => dialog.close();
    const epoch = this.identityEpoch, revision = conversation.historyRevision ?? 0;
    const inScope = () => !this.disposed && this.identityEpoch === epoch && this.conversationId === conversation.id;
    const form = this.el('form');
    const source = this.el('div','branch-source');
    source.append(this.el('span','fine-print',this.t('Conversazione di origine')), this.el('strong','branch-source-title',shortConversationTitle(conversation.title)));
    const defaultTitle = branchTitle(conversation.title, this.english ? 'Branch' : 'Ramo');
    const title = this.input('text', '', defaultTitle);
    title.name = 'title';
    const anchor = this.el('select'); anchor.name = 'messageId'; anchor.required = true;
    const preview = this.el('div','branch-preview'); preview.setAttribute('aria-live','polite'); preview.setAttribute('aria-atomic','true');
    const submit = this.el('button', 'button primary', this.t('Crea e apri ramo')); submit.type = 'submit';
    const error = this.el('p', 'form-error'); error.hidden = true; error.setAttribute('role','alert');
    let snapshot = conversation, limit = 60, hasUnlisted = false;
    const role = (message: ChatMessage) => message.role === 'user' ? this.t('Tu')
      : message.source === 'service' || message.role === 'system' ? this.t('Servizio') : this.t('Orchestratore');
    const excerpt = (message: ChatMessage, length: number) => {
      const text = message.text.trim().replace(/\s+/gu,' ') || this.t('Messaggio senza testo');
      return text.length > length ? text.slice(0,length) + '…' : text;
    };
    const numberAt = (index: number) => (snapshot.messageWindow?.before ?? 0) + index + 1;
    const updatePreview = () => {
      const index = snapshot.messages.findIndex(message => message.id === anchor.value);
      const message = snapshot.messages[index];
      submit.disabled = !message || (!!title.value.trim() && !validConversationTitle(title.value.trim()));
      if (!message) { preview.textContent = this.t('Scegli un messaggio concluso per creare il ramo.'); return; }
      const n = numberAt(index);
      const range = n === 1 ? this.t('Il ramo include il primo messaggio.') : this.t`Il ramo include i messaggi da 1 a ${n}.`;
      preview.replaceChildren(this.el('strong','',range), this.el('blockquote','',excerpt(message,320)));
    };
    const earlier = this.button(this.t('Carica messaggi precedenti'), async () => {
      const selected = anchor.value;
      if (!hasUnlisted && snapshot.messageWindow?.before) {
        const page = await this.messageHistory.read(snapshot);
        if (!dialog.open || !inScope() || !page) return;
        if ((page.historyRevision ?? 0) !== revision) throw new Error(this.t('La cronologia è cambiata. Riapri la scelta del messaggio di partenza.'));
        snapshot = page;
      }
      limit += 60;
      fill(selected);
    }, {className:'text-button branch-earlier'});
    const fill = (selected?: string) => {
      const streaming = snapshot.messages.findIndex(message => message.status === 'streaming');
      const end = streaming >= 0 ? streaming : snapshot.messages.length;
      const start = Math.max(0, end - limit);
      hasUnlisted = start > 0;
      const options: HTMLOptionElement[] = [];
      const append = (message: ChatMessage, i: number) => {
        const option = this.el('option','',`#${numberAt(i)} · ${role(message)} · ${excerpt(message,75)}`);
        option.value = message.id; options.push(option);
      };
      for (let i=end-1; i>=start; i--) append(snapshot.messages[i]!,i);
      if (selected) {
        const i = snapshot.messages.findIndex(message => message.id === selected);
        if (i >= 0 && i < start) append(snapshot.messages[i]!,i);
      }
      anchor.replaceChildren(...options);
      prepareSelectLabel(anchor);
      if (selected) anchor.value = selected;
      earlier.hidden = start === 0 && !snapshot.messageWindow?.before;
      updatePreview();
    };
    fill(preferredMessageId);
    anchor.addEventListener('change', updatePreview);
    const actions = this.el('div','dialog-actions');
    actions.append(this.button(this.t('Annulla'), cancel, {className:'button subtle'}), submit);
    form.append(source, this.field(this.t('Punto di partenza'), anchor), earlier, preview, this.conversationTitleField(title, this.t('Nome del ramo (facoltativo)'), updatePreview), error, actions);
    body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!dialog.open || !inScope() || !anchor.value || submit.disabled) return;
      void this.formAction(submit, error, async () => {
        const branch = await this.api.request<Conversation>('POST', `/api/conversations/${encodeURIComponent(conversation.id)}/branch`, { messageId: anchor.value, expectedHistoryRevision: revision, title: title.value.trim() || defaultTitle });
        // Finish any bootstrap started before creation before installing the confirmed branch.
        await this.loading;
        if (!dialog.open || !inScope() || !this.data || !this.conversation) return;
        const saved = this.data.conversations.find(item => item.id === branch.id);
        if (!saved) this.data.conversations.push(branch);
        this.updateThreadPagesForCreation(branch);
        dialog.close(); this.selectConversation(saved ?? branch);
        await this.refresh();
      });
    });
    anchor.focus();
  }

  private pageIntro(title: string, subtitle: string, eyebrow: string, ...actions: HTMLButtonElement[]): HTMLElement {
    const intro = this.el('header', 'page-intro'), copy = this.el('div');
    if (title !== this.q('#page-title').textContent) copy.append(this.el('div', 'eyebrow', eyebrow), this.el('h2', '', title));
    if (subtitle) copy.append(this.el('p', '', subtitle));
    if (copy.childElementCount) intro.append(copy);
    if (actions.length) {
      const row = this.el('div', 'page-intro-actions');
      row.append(...actions);
      intro.append(row);
    }
    return intro;
  }

  private projectPage(page: HTMLElement, title: string, subtitle: string, ...actions: HTMLButtonElement[]): HTMLElement {
    const body = this.el('div', 'project-page');
    const heading = this.el('header', 'project-page-heading');
    const copy = this.el('div', 'project-heading-copy');
    if (title !== this.q('#page-title').textContent) copy.append(this.el('h2', '', title));
    copy.append(this.el('p', '', subtitle));
    heading.append(copy);
    if (actions.length) {
      const toolbar = this.el('div', 'project-heading-actions');
      toolbar.append(...actions);
      heading.append(toolbar);
    }
    body.append(heading);
    page.append(body);
    return body;
  }

  private projectDisclosure(id: string, label: string): HTMLDetailsElement {
    const details = this.el('details', 'project-disclosure');
    details.dataset.projectDisclosure = id;
    const summary = this.el('summary', '', label);
    summary.id = 'project-disclosure-' + id;
    details.append(summary);
    return details;
  }

  private renderInfrastructure(page: HTMLElement): void {
    const data = this.data!;
    const names = this.serverLabels;
    const nodes = serversByName(data.nodes.filter(node => node.kind !== 'cloud')
      .map(node => ({...node, label:names.node(node.id) ?? node.label})), this.document.documentElement.lang);
    const intro = this.pageIntro(this.t('Dashboard cluster'), this.english ? 'Node status, shared slots and inference availability.' : 'Stato dei nodi, slot condivisi e disponibilità di inferenza.', '');
    intro.classList.add('page-intro-inline');
    const actions = this.el('div', 'row cluster-actions');
    if (this.operator) actions.append(this.button(this.t('Aggiorna telemetria'), async () => { await this.api.request('POST', '/api/telemetry/refresh', {}); await this.refresh(); }, { icon: 'refresh' }), this.button(this.t('Operazioni sui modelli'), () => this.lifecycleDialog(), { icon: 'layers' }));
    const monitor = this.english ? 'Fleet monitor' : 'Monitor flotta';
    if (this.api.native && this.api.openCockpit) actions.append(this.button(monitor, () => this.api.openCockpit?.('/cockpit'), { icon: 'activity' }));
    else if (!this.api.native) {
      const link = this.el('a', 'button', monitor); link.href = '/cockpit'; link.prepend(this.icon('activity')); actions.append(link);
    }
    if (actions.childElementCount) intro.append(actions);
    page.append(intro);
    const grid = this.el('div', 'cards-grid cluster-nodes');
    const panel = this.root.querySelector<HTMLDialogElement>('dialog.cluster-node-dialog[open]');
    if (panel && !nodes.some(node => node.id === panel.dataset.nodeId)) panel.close();
    for (const node of nodes) {
      const telemetry = data.telemetry.find(item => item.nodeId === node.id);
      const card = this.el('article', 'card node-card');
      card.dataset.nodeId = node.id; card.id = 'cluster-node-' + node.id; card.tabIndex = -1;
      const head = this.el('div', 'node-heading');
      const title = this.el('h3', 'node-title');
      title.append(this.icon('chip'), this.document.createTextNode(node.label));
      head.append(title, this.pill(telemetry?.status ?? 'unknown'));
      card.append(head);
      const metrics = this.clusterMetrics(telemetry, false);
      if (metrics.childElementCount) card.append(metrics);
      else card.append(this.el('p', 'node-empty', this.english ? 'No measurements available' : 'Nessuna misura disponibile'));
      const label = this.english ? 'Node details' : 'Dettagli nodo';
      const open = this.el('button', 'button subtle node-open', label);
      open.type = 'button'; open.id = 'cluster-open-' + node.id;
      open.prepend(this.icon('activity'));
      open.setAttribute('aria-haspopup','dialog');
      open.setAttribute('aria-label', label + ' · ' + node.label);
      open.addEventListener('click', () => {
        open.focus({preventScroll:true});
        const {dialog} = this.modal(label + ' · ' + node.label, '', 'cluster-node-dialog');
        dialog.dataset.nodeId = node.id;
        this.renderNodeDialog(dialog, node, telemetry);
      });
      card.append(this.nodeTimestamp(telemetry), open);
      grid.append(card);
      if (panel?.dataset.nodeId === node.id) this.renderNodeDialog(panel, node, telemetry);
    }
    if (!nodes.length) grid.append(this.el('p', 'empty', this.english ? 'No hardware nodes configured.' : 'Nessun nodo hardware configurato.'));
    page.append(grid);
    const section = this.el('section', 'page-section'); const heading = this.el('div', 'section-heading'); heading.append(this.el('h3', '', this.t('Risorse condivise e parallelismo')), this.el('span', 'fine-print', this.t('Un modello distribuito riserva tutti i nodi dichiarati'))); section.append(heading);
    const pools = this.el('div', 'topology');
    for (const group of data.resourceGroups) { const card = this.el('article', 'pool-card'); card.dataset.resourceGroup = group.id; const title = this.el('h3'); title.append(this.icon('layers'), this.document.createTextNode(group.label)); const used = data.resourceUsage[group.id] ?? 0; card.append(title, this.el('p', 'pool-usage', this.t`${used}/${group.capacity} slot occupati`)); const members = this.el('div', 'pool-nodes'); for (const nodeId of group.nodeIds) members.append(this.pill('unknown', names.node(nodeId) ?? nodeId)); card.append(members); pools.append(card); }
    if (!this.data!.resourceGroups.length) pools.append(this.el('p', 'empty', this.t('Nessun gruppo di risorse configurato.'))); section.append(pools); page.append(section);
    const availability = this.el('section', 'page-section'); availability.id = 'route-availability'; this.renderRouteAvailability(availability); page.append(availability);
    if (data.residency?.length) {
      const residency = this.el('details', 'card cluster-diagnostic'); residency.id = 'cluster-residency';
      residency.append(this.el('summary', '', this.english ? 'Model residency' : 'Modelli residenti'));
      for (const service of data.residency) {
        const provider = this.provider(service.providerId);
        const status = service.ready === 'ready' ? (this.english ? 'Resident' : 'Residente') : service.ready === 'standby' ? 'Standby' : (this.english ? 'Unknown' : 'Sconosciuto');
        const mode = service.control === 'guarded' ? (this.english ? 'Automatic switch requires a fresh admission check' : 'Cambio automatico con verifica di ammissione') : service.control === 'observe' ? (this.english ? 'Observe only · automatic eviction disabled' : 'Osservazione · rimozione automatica disabilitata') : (this.english ? 'Configured lifecycle · physical exclusivity unverified' : 'Lifecycle configurato · esclusività fisica non verificata');
        const row = this.el('div', 'cluster-residency-row');
        row.append(this.el('strong', '', provider ? this.inferenceConnectionName(provider) : service.providerId), this.el('span', 'mono', status), this.el('span', 'fine-print', mode));
        residency.append(row);
      }
      page.append(residency);
    }
    if (data.links.length) {
      const network = this.el('details', 'card cluster-diagnostic'); network.id = 'cluster-links';
      network.append(this.el('summary', '', this.t('Collegamenti di rete')));
      network.append(this.table([this.t('Da'), this.t('A'), this.t('Collegamento'), this.t('Indirizzo'), this.t('Fonte')], data.links.map(link => [names.node(link.from) ?? link.from, names.node(link.to) ?? link.to, link.label, link.address ?? '—', link.status === 'observed' ? this.t('Osservato') : link.status === 'configured' ? this.t('Configurato, da verificare') : this.t('Da verificare')])));
      page.append(network);
    }
  }

  private nodeTimestamp(sample: Bootstrap['telemetry'][number] | undefined): HTMLElement {
    const date = sample?.observedAt ? new Date(sample.observedAt).toLocaleString(this.document.documentElement.lang) : this.t('mai');
    return this.el('p', 'node-time', this.t`Osservato: ${date} · ${sample?.quality === 'measured' ? this.t('misurato') : this.t('non verificato')}`);
  }

  private clusterMetrics(telemetry: Bootstrap['telemetry'][number] | undefined, detailed: boolean): HTMLElement {
    const metrics = this.el('div', 'metrics-grid');
    const specs: Array<[string, keyof HardwareMeasurements, string]> = [
      [this.t('Utilizzo GPU'), 'gpuPercent', '%'], [this.t('Temperatura GPU'), 'gpuTempC', '°C'],
      [this.t('Potenza GPU'), 'gpuPowerW', 'W'], [this.t('Utilizzo CPU'), 'cpuPercent', '%']
    ];
    if (detailed) specs.push(
      [this.english ? 'CPU temperature' : 'Temperatura CPU', 'cpuTempC', '°C'],
      [this.english ? 'GPU clock' : 'Frequenza GPU', 'gpuClockMHz', 'MHz'],
      [this.english ? 'GPU fan' : 'Ventola GPU', 'gpuFanPercent', '%'],
      [this.english ? 'Fan speed' : 'Ventola', 'fanRpm', 'RPM'],
      [this.english ? 'NVMe temperature' : 'Temperatura NVMe', 'nvmeTempC', '°C']
    );
    for (const [name, field, suffix] of specs) {
      const amount = telemetry?.[field];
      if (amount === undefined) continue;
      const item = this.el('div'), number = this.el('div', 'metric-value', this.value(amount));
      number.append(this.el('small', '', suffix));
      item.append(this.el('div', 'metric-label', name), number);
      const at = telemetry?.metricObservedAt?.[field] ?? telemetry?.observedAt;
      if (at && (telemetry?.status !== 'online' || at !== telemetry.observedAt)) {
        const stamp = this.el('time', 'fine-print', this.t`Ultima misura: ${this.time(at)}`);
        stamp.dateTime = at; stamp.title = this.dateTime(at); item.append(stamp);
      }
      metrics.append(item);
    }
    return metrics;
  }

  private renderNodeDialog(dialog: HTMLDialogElement, node: Bootstrap['nodes'][number], telemetry?: Bootstrap['telemetry'][number]): void {
    const body = dialog.querySelector<HTMLElement>('.dialog-body')!;
    const title = (this.english ? 'Node details' : 'Dettagli nodo') + ' · ' + node.label;
    if (dialog.getAttribute('aria-label') !== title) {
      dialog.setAttribute('aria-label',title);
      dialog.querySelector('h2')!.textContent = title;
    }
    const restore = rememberClusterReading(dialog);
    const scrollTop = body.scrollTop;
    const overview = this.el('section', 'node-overview');
    const head = this.el('div', 'node-heading');
    head.append(this.el('h3', '', node.host ?? this.t('Indirizzo gestito dal server')), this.pill(telemetry?.status ?? 'unknown'));
    const hardware = node.kind === 'strix' ? this.t('AMD Strix Halo · inferenza distribuita') :
      node.kind === 'cuda' ? this.t('NVIDIA CUDA · nodo di accelerazione') : this.t('Nodo di coordinamento / esecuzione');
    overview.append(head, this.el('p', '', hardware), this.el('p', 'fine-print', node.capabilities.length ? node.capabilities.join(' · ') : this.t('Capacità non dichiarate')), this.nodeTimestamp(telemetry));
    if (telemetry?.observedAt && telemetry.status !== 'online') overview.append(this.el('p', 'fine-print', this.t('Sono mostrate le ultime misure disponibili, non uno stato live.')));
    if (telemetry?.quality === 'legacy-unverified') overview.append(this.el('p', 'fine-print', this.t('Fonte legacy: alcune misure non sono verificate.')));
    if (telemetry?.error) overview.append(this.el('p', 'node-error', telemetry.error));
    const metrics = this.clusterMetrics(telemetry, true);
    const readings = this.el('section', 'node-readings');
    readings.append(this.el('h3', '', this.english ? 'Sensor readings' : 'Misure dei sensori'));
    if (metrics.childElementCount) readings.append(metrics);
    else readings.append(this.el('p', 'fine-print', this.english ? 'No measurements available' : 'Nessuna misura disponibile'));
    const history = this.telemetryHistory.get(node.id) ?? [];
    if (history.length >= 2) {
      const chart = this.el('div', 'telemetry-history');
      const svg = this.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 250 45'); svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', this.t`Utilizzo GPU: ultime ${history.length} misure della sessione`);
      const start = Date.parse(history[0]!.observedAt), end = Date.parse(history.at(-1)!.observedAt);
      const line = this.document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      line.setAttribute('points', history.map(point => `${2 + (Date.parse(point.observedAt) - start) / Math.max(1, end - start) * 246},${42 - Math.max(0, Math.min(100, point.gpuPercent)) * .39}`).join(' '));
      line.setAttribute('fill', 'none'); line.setAttribute('stroke', 'currentColor'); line.setAttribute('stroke-width', '1.5');
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(line); chart.append(svg, this.el('p', 'fine-print', this.t`GPU · ${history.length} misure di questa sessione · scala 0–100%`));
      readings.append(chart);
    } else if (history.length) readings.append(this.el('p', 'fine-print', this.t('Il grafico GPU compare dopo due misure reali.')));
    const memory = this.el('section', 'node-memory');
    memory.append(this.el('h3', '', this.english ? 'Memory and storage' : 'Memoria e dischi'));
    for (const [name, used, total] of [['RAM', telemetry?.ramUsedBytes, telemetry?.ramTotalBytes],
      [this.t('Memoria GPU'), telemetry?.gpuMemoryUsedBytes, telemetry?.gpuMemoryTotalBytes],
      [this.english ? 'Disk' : 'Disco', telemetry?.diskUsedBytes, telemetry?.diskTotalBytes]] as const) {
      if (used === undefined && total === undefined) continue;
      const row = this.el('div', 'quota-meter'), label = this.el('div', 'meter-label');
      label.append(this.el('span', '', name), this.el('span', 'mono', `${this.bytes(used)} / ${this.bytes(total)}`));
      row.append(label, this.progress(used === undefined || !total ? undefined : used / total * 100)); memory.append(row);
    }
    const interfaces = telemetry?.details?.network;
    const network = this.el('section', 'network-details');
    network.append(this.el('h3', '', this.t('Interfacce e traffico di rete')));
    if (Array.isArray(interfaces) && interfaces.length) {
      const rows = interfaces.filter(item => item && typeof item === 'object').map(item => {
        const n = item as Record<string, unknown>;
        return [typeof n.name === 'string' ? n.name : '—', typeof n.up === 'boolean' ? n.up ? 'UP' : 'DOWN' : '—',
          Array.isArray(n.addresses) ? n.addresses.filter(value => typeof value === 'string').join(', ') : '—', this.value(n.speedMbps, ' Mbps'),
          typeof n.rxBytesPerSecond === 'number' ? `${this.bytes(n.rxBytesPerSecond)}/s` : '—',
          typeof n.txBytesPerSecond === 'number' ? `${this.bytes(n.txBytesPerSecond)}/s` : '—', `${this.value(n.rxErrors)} / ${this.value(n.txErrors)}`];
      });
      network.append(this.table([this.t('Interfaccia'), this.t('Stato'), this.t('Indirizzi'), 'Link', 'RX', 'TX', this.t('Errori RX/TX')], rows),
        this.el('p', 'fine-print', this.t('RX/TX derivano da contatori osservati. Il valore Link è la velocità dichiarata dall’interfaccia, non un test di banda.')));
    } else network.append(this.el('p', 'fine-print', this.t('Nessun campione di rete disponibile per questo nodo.')));
    if (typeof telemetry?.details?.probeMs === 'number') network.append(this.el('p', 'fine-print', this.t`Tempo della richiesta di telemetria: ${this.value(telemetry.details.probeMs, ' ms')}. Include servizio e trasporto.`));
    body.replaceChildren(overview, readings);
    if (memory.childElementCount > 1) body.append(memory);
    body.append(network);
    body.scrollTop = scrollTop;
    restore();
  }

  private renderRouteAvailability(section: HTMLElement): void {
    section.replaceChildren(); section.hidden = !this.data?.routeAvailability?.length;
    if (section.hidden) return;
    const heading = this.el('div', 'section-heading');
    heading.append(this.el('h3', '', this.t('Disponibilità di inferenza')));
    section.append(heading, this.table(
      [this.t('Modello / account'), this.t('Stato'), this.t('Coordinator · attive / in coda'), this.t('Motore · attive / in coda'), this.t('Motivo'), this.t('Fonte')],
      this.data!.routeAvailability!.map(item => [
        this.inferenceModelLabel(this.route(item.routeId)) ?? item.routeId,
        ({ available: this.t('Slot libero'), busy: this.t('Occupato'), cooldown: this.t('Quota in attesa'), disabled: this.t('Disabilitato'), unavailable: this.t('Non disponibile'), unknown: this.t('Da verificare') })[item.status],
        `${item.activeCount} / ${item.queueCount}`,
        `${item.externalActiveRequests ?? '—'} / ${item.externalQueuedRequests ?? '—'}`,
        item.reason, item.source === 'provider' ? 'Provider' : item.source === 'coordinator' ? 'Coordinator' : this.t('Configurazione'),
      ])
    ));
  }

  private renderKnowledge(view: HTMLElement): void {
    if (!this.project) { this.projectRequired(view); return; }
    const actions: HTMLButtonElement[] = [];
    if (this.knowledgeTab !== 'search') {
      const files = this.knowledgeTab === 'files';
      const action = this.button(files ? this.t('Carica file') : this.t('Aggiungi conoscenza'),
        () => files ? this.attachmentDialog('knowledge') : this.memoryDialog(),
        { className: 'button primary', icon: files ? 'upload' : 'plus', disabled: !this.canWrite });
      action.setAttribute('aria-haspopup', 'dialog');
      actions.push(action);
    }
    const page = this.projectPage(view, this.t('Conoscenza condivisa'), this.serverConversationMode()
      ? this.t('I tuoi file privati e le conoscenze approvate per quest’area di lavoro.')
      : this.t('Documenti, conversazioni, metodi e decisioni con le relative fonti.'), ...actions);
    const tabs = this.el('div', 'knowledge-tabs');
    tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', this.t('Conoscenza condivisa'));
    for (const [id, text, icon] of [['memories', this.t('Metodi e decisioni'), 'book'], ['files', this.t('Allegati e documenti'), 'file'], ['search', this.t('Cerca nel contesto'), 'search']] as const) {
      const selected = this.knowledgeTab === id;
      const tab = this.button(text, () => { if (!selected) { this.knowledgeTab = id; this.renderPage(); } }, { className: selected ? 'active' : '', icon });
      tab.id = 'knowledge-tab-' + id; tab.setAttribute('aria-pressed', String(selected)); tab.setAttribute('aria-controls', 'project-knowledge-content'); tabs.append(tab);
    }
    const panel = this.el('section', 'project-knowledge-content');
    panel.id = 'project-knowledge-content';
    panel.setAttribute('aria-labelledby', 'knowledge-tab-' + this.knowledgeTab);
    page.append(tabs, panel);
    if (this.knowledgeTab === 'memories') {
      const memories = this.data!.memories.filter(item => item.projectId === this.projectId);
      if (!memories.length) panel.append(this.info(this.t('Aggiungi una procedura, una decisione o il brief del progetto. Le nuove voci vengono proposte come candidate: le rendi disponibili agli agenti quando le approvi.')));
      for (const memory of memories.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) panel.append(this.memoryCard(memory));
    } else if (this.knowledgeTab === 'files') {
      const artifacts = this.data!.artifacts.filter(item => item.projectId === this.projectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const artifact of artifacts) {
        const type = artifact.kind === 'evidence' ? this.t('Evidenza') : artifact.kind === 'deliverable' ? this.t('Consegna')
          : artifact.attachmentScope === 'project' ? this.t('Documento')
            : artifact.attachmentScope === 'chat' || artifact.diffSelection ? this.t('Allegato della chat') : this.t('File precedente');
        const card = this.el('article', 'file-card'), info = this.el('div', 'grow'), actions = this.el('div', 'file-actions');
        info.append(this.el('h3', '', artifact.name), this.el('p', '', `${this.bytes(artifact.bytes)} · ${this.relativeTime(artifact.createdAt)} · ${type}`));
        if (artifact.textAvailability === 'unavailable') info.append(this.el('p', 'fine-print', this.t('Testo non disponibile. Puoi scaricare l’originale.')));
        if (artifact.encoding !== 'base64') actions.append(this.button('', () => this.openArtifact(artifact.id), { className: 'icon-button', icon: 'file', title: this.t('Apri documento') }));
        actions.append(this.button('', () => this.downloadArtifact(artifact), { className: 'icon-button', icon: 'download', title: this.t('Scarica documento') }));
        if (artifact.kind === 'attachment') actions.append(this.button('', () => this.confirm(this.t('Dimentica questo allegato?'), this.t`Il file “${artifact.name}” verrà eliminato con il suo indice. Un utilizzo attivo ne impedisce la rimozione.`, async () => { await this.api.request('DELETE', `/api/artifacts/${encodeURIComponent(artifact.id)}`); this.concurrentUploads.delete(artifact.id);
          if (this.composerAttachmentIds().includes(artifact.id)) {
            this.selectedAttachments = this.selectedAttachments.filter(item=>item.id !== artifact.id);
            this.unavailableAttachments = this.unavailableAttachments.filter(id=>id !== artifact.id);
            this.saveDraft(); this.renderAttachments(); this.updateComposer();
          }
          await this.refreshThreads(); }), { className: 'icon-button', icon: 'trash', title: this.t('Elimina documento'), disabled: !this.canWrite }));
        card.append(this.el('div', 'file-icon', artifact.name.split('.').pop()?.slice(0, 4).toUpperCase() ?? 'TXT'), info, actions); panel.append(card);
      }
      if (!artifacts.length) panel.append(this.el('p', 'empty', this.t('Nessun file caricato.')));
    } else {
      this.renderKnowledgeSearch(panel, this.project);
    }
  }

  private renderKnowledgeSearch(page: HTMLElement, project: Project): void {
    const path = `/api/projects/${encodeURIComponent(project.id)}`;
    const form = this.el('form', 'page-toolbar');
    const input = this.input('search', this.searchQuery, this.t('Parole chiave…'));
    input.id = 'memory-search'; input.required = true; input.setAttribute('aria-label', this.t('Cerca nella conoscenza del progetto'));
    input.addEventListener('input', () => { this.searchQuery = input.value; });
    const submit = this.el('button', 'button primary'); submit.type = 'submit';
    submit.setAttribute('aria-label', this.t('Cerca'));
    submit.append(this.icon('search'), this.el('span', '', this.t('Cerca')));
    form.append(input, submit); page.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const query = input.value.trim();
      if (!query) return;
      const epoch = this.identityEpoch;
      const knowledgeEpoch = this.knowledgeEpoch;
      void this.perform(submit, async () => {
        const value = await this.api.request<KnowledgeSearchResult>('POST', `${path}/knowledge/search`, { query });
        if (this.projectId === project.id && this.identityEpoch === epoch && this.knowledgeEpoch === knowledgeEpoch) { this.searchResults = { projectId: project.id, value }; this.renderPage(); }
      });
    });
    const embedding = this.route(project.routes.embedding);
    if (embedding) form.append(this.button('', async () => {
      const result = await this.api.request<{ indexed: number; skipped: number }>('POST', `${path}/reindex`, {});
      this.toast(this.t`${result.indexed} voci indicizzate · ${result.skipped} saltate.`); await this.refresh();
    }, { className: 'button subtle', title: this.t('Aggiorna indice vettoriale'), icon: 'refresh', disabled: !this.canWrite }));
    else page.append(this.info(this.t('Ricerca lessicale. Puoi scegliere un modello di embedding nelle impostazioni del progetto.')));
    if (this.searchResults?.projectId !== project.id) return;
    const { results, report } = this.searchResults.value;
    page.append(this.el('p', 'search-count', this.t`${results.length} risultati · ${report.scannedSources} fonti esaminate · ${report.usedChars}/${report.maxChars} caratteri`));
    if (report.truncated) page.append(this.el('p', 'fine-print', this.t('Il limite della ricerca ha escluso altre fonti o passaggi.')));
    for (const item of results) {
      const card = this.el('article', 'knowledge-card'); const citation = item.citation;
      const kind = item.kind === 'memory' ? this.t('Memoria') : this.t('Allegato');
      card.append(this.el('h3', '', item.title), this.el('div', 'body', item.text), this.el('p', 'provenance', this.t`${kind} · ${item.method} · ${citation.revision === undefined ? '' : this.t`revisione ${citation.revision} · `}${citation.scope === 'project' ? 'progetto' : 'privata'} · caratteri ${citation.start}–${citation.end}`));
      if (item.signals?.matchingTerms.length) card.append(this.el('p', 'fine-print', this.t`Termini corrispondenti · ${item.signals.matchingTerms.join(', ')}`));
      card.append(this.button(this.t('Apri fonte citata'), () => this.openKnowledgeSource(project.id, citation), { className: 'text-button', icon: 'file' }));
      page.append(card);
    }
    if (!results.length) page.append(this.el('p', 'empty', this.t('Nessuna fonte pertinente trovata.')));
    const embeddingState: Record<string, string> = { 'not-configured': this.t('embedding da configurare'), 'not-indexed': this.t('indice vettoriale assente'), unavailable: this.t('modello di embedding non disponibile'), incompatible: this.t('indice vettoriale incompatibile'), used: this.t('indice vettoriale usato') };
    page.append(this.el('p', 'fine-print', this.t`Ricerca ${report.mode === 'hybrid' ? this.t('lessicale e vettoriale') : this.t('lessicale')} · ${report.scannedPassages} passaggi${embeddingState[report.embeddingStatus] ? ` · ${embeddingState[report.embeddingStatus]}` : ''}`));
  }

  private async openKnowledgeSource(projectId: string, citation: KnowledgeCitation): Promise<void> {
    const epoch = this.identityEpoch, knowledgeEpoch = this.knowledgeEpoch;
    const query = new URLSearchParams({ hash: citation.sourceHash, historical: 'true' });
    if (citation.revision !== undefined) query.set('revision', String(citation.revision));
    const result = await this.api.request<{ source: KnowledgeSource; content: string }>('GET', `/api/projects/${encodeURIComponent(projectId)}/knowledge/sources/${encodeURIComponent(citation.sourceId)}?${query.toString()}`);
    if (this.identityEpoch !== epoch || this.knowledgeEpoch !== knowledgeEpoch || this.projectId !== projectId) return;
    const { dialog, body } = this.modal(result.source.title, result.source.revision === undefined ? this.t('Fonte citata') : this.t`Fonte citata · revisione ${result.source.revision}`);
    this.sourceDialog = dialog;
    dialog.addEventListener('close', () => { if (this.sourceDialog === dialog) this.sourceDialog = undefined; });
    const quote = this.el('blockquote', 'knowledge-quote', result.content.slice(citation.start, citation.end));
    body.append(quote, this.el('p', 'fine-print', `SHA-256 · ${citation.sourceHash}`));
    const complete = this.el('details', 'advanced'); complete.append(this.el('summary', '', this.t('Fonte completa')));
    complete.addEventListener('toggle', () => {
      if (complete.open && complete.childElementCount === 1) complete.append(renderMarkdown(this.document, result.content));
    });
    body.append(complete);
  }

  private memoryCard(memory: Memory): HTMLElement {
    const card = this.el('article', 'knowledge-card'); card.dataset.memoryId = memory.id; const head = this.el('div', 'row spread'); head.append(this.el('h3', '', memory.title), this.pill(memory.status));
    card.append(head, this.el('div', 'body', memory.content));
    const sources = memory.sourceIds.map(id => this.data!.artifacts.find(item => item.id === id)?.name ?? this.data!.runs.find(item => item.id === id)?.goal ?? (shortConversationTitle(this.data!.conversations.find(item => item.id === id)?.title ?? '') || id));
    card.append(this.el('p', 'provenance', this.t`Revisione ${memory.revision} · ${memory.kind === 'method' ? this.t('Metodo di lavoro') : memory.kind === 'decision' ? this.t('Decisione') : memory.kind === 'brief' ? 'Brief' : this.t('Documento')} · ${memory.indexed ? this.t('Indicizzata') : this.t('Indice lessicale')}${sources.length ? this.t` · Fonti: ${sources.join(', ')}` : this.t(' · Fonte: inserimento esplicito')}`));
    const actions = this.el('div', 'card-actions');
    const mayManage = this.canWrite && (memory.ownerId === this.data!.user.id || this.data!.user.role === 'admin');
    if (memory.status === 'candidate') actions.append(this.button(this.t('Approva per il contesto'), async () => { await this.api.request('PATCH', `/api/memories/${encodeURIComponent(memory.id)}`, { status: 'approved' }); await this.refresh(); }, { className: 'button small primary', icon: 'check', disabled: !mayManage }));
    if (memory.status === 'approved' && mayManage) actions.append(this.button(this.t('Ritira dal contesto'), async () => { await this.api.request('PATCH', `/api/memories/${encodeURIComponent(memory.id)}`, { status: 'retired' }); this.searchResults = undefined; await this.refresh(); }, { className: 'button small subtle' }));
    actions.append(this.button(this.t('Modifica'), () => this.memoryDialog(memory), { className: 'button small subtle', icon: 'edit', disabled: !mayManage }), this.button(this.t('Dimentica'), () => this.confirm(this.t('Dimentica questa memoria?'), this.t('Testo, revisioni e vettori di questa voce verranno rimossi. La cronologia della conversazione resta separata.'), async () => { await this.api.request('DELETE', `/api/memories/${encodeURIComponent(memory.id)}`); this.searchResults = undefined; await this.refresh(); }), { className: 'button small subtle', icon: 'trash', disabled: !mayManage }), this.el('span', 'memory-scope', memory.scope === 'project' ? this.t('Condivisa nel progetto') : this.t('Privata'))); card.append(actions); return card;
  }

  private projectRequired(page: HTMLElement): void {
    const guest = this.data?.user.id === 'guest';
    const canChoose = !guest && (this.serverConversationMode() || !!this.data?.projects.length);
    const action = guest ? this.button(this.t('Accedi'), () => this.showLogin(), { icon: 'login' })
      : canChoose ? this.button(this.t('Scegli un server'), () => this.openHome(), { icon: 'folder' })
        : this.button(this.t('Nuovo progetto'), () => this.projectDialog(), { icon: 'plus', disabled: !this.canWrite });
    page.append(this.pageIntro(this.t('Scegli un server'), guest ? this.t('Accedi per ritrovare i tuoi progetti e le conversazioni.')
      : canChoose ? '' : this.t('Collega una cartella per lavorare sui file con gli agenti. Puoi collegarla anche dopo.'), '', action));
  }

  private openGuide(topic: string): void {
    this.manualTopic = topic;
    this.manualKey = '';
    this.setView('manual');
  }

  private useCatalogChat(model: ModelRoute): void {
    if (!this.navigateToChat()) return;
    this.routeId = model.id;
    this.setShortcutScope(true);
    this.recordShortcutSelection(model);
    this.q<HTMLSelectElement>('#mode-select').value = 'chat';
    this.saveDraft(); this.updateComposer(); this.renderActivity();
    this.q('#message-input').focus();
  }

  private canConfigureTeam(): boolean {
    return !!this.project && this.operator && (this.project.ownerId === this.data!.user.id || this.data!.user.role === 'admin');
  }

  private async assignRole(role: TeamRole, routeId: string): Promise<void> {
    const project = this.project;
    if (!project || !this.canConfigureTeam()) return;
    const epoch = this.identityEpoch;
    // A role assignment must not turn on account rotation for every chat.
    await this.api.request('PATCH', '/api/projects/' + encodeURIComponent(project.id), {routes:{[role]:routeId}});
    if (epoch !== this.identityEpoch || project.id !== this.projectId) return;
    this.roleEdits.delete(project.id + ':' + role);
    await this.refresh();
    this.toast(this.t('Assegnazione del progetto salvata.'));
  }

  private async refreshCatalog(account: Account): Promise<void> {
    if (this.discovering.has(account.id)) return;
    const epoch = this.identityEpoch;
    this.discovering.add(account.id);
    try {
      const result = await this.api.request<{ account: Account; warnings: string[] }>('POST', '/api/accounts/' + encodeURIComponent(account.id) + '/discover', {});
      if (this.identityEpoch !== epoch) return;
      await this.refresh();
      if (this.identityEpoch !== epoch) return;
      this.toast(result?.warnings?.join(' ') || this.t('Catalogo aggiornato per questo account.'));
    } finally { this.discovering.delete(account.id); if (this.identityEpoch === epoch) this.renderPage(); }
  }

  private chatSections() {
    const rows: {element:HTMLDetailsElement; order:number; title:string}[] = [];
    return {
      add:(element:HTMLDetailsElement, title:string, count:number, order = catalogOrder(title,'cloud')) => {
        element.querySelector('summary')!.append(this.sectionCount(count));
        rows.push({element,order,title});
      },
      appendTo:(parent:HTMLElement) => {
        if (!rows.length) return;
        rows.sort((a,b)=>a.order-b.order || a.title.localeCompare(b.title,this.english?'en':'it'));
        parent.append(catalogHeading(this.document,'chat',this.english), ...rows.map(row=>row.element));
      }
    };
  }

  private sectionCount(count:number) {
    const label = this.el('span','model-group-count',this.formatNumber(count));
    label.title = count === 1 ? this.t('1 modello') : this.t`${count} modelli`;
    return label;
  }

  private creativeSections(models: NonNullable<Bootstrap['mediaModels']>) {
    return creativeGroups(models,this.english).map(({id,title,items},order)=>({
      section:{id,title,order,detail:[...new Set(items.map(item=>item.node))].join(' · ')}, items
    }));
  }

  private routeState(model:ModelRoute, report: RouteAvailability | undefined) {
    if (report?.status === 'disabled' || report?.status === 'unavailable') return this.t('Non disponibile');
    if (report?.status === 'busy') return this.t('Occupato');
    if (report?.status === 'cooldown') return this.t('In attesa');
    if (this.data?.residency?.some(item=>item.providerId===model.providerId && item.ready==='standby'))
      return this.english ? 'To load' : 'Da caricare';
    if (report?.status === 'available') return this.english ? 'Available' : 'Disponibile';
  }

  private modelSectionHeading(section: ModelSection, catalog = false): HTMLElement {
    const header = this.el('summary', catalog ? 'catalog-heading' : 'model-choice-group-heading');
    const label = this.el('div','model-section-label record-fields');
    label.append(this.el(catalog ? 'h2' : 'h3','',section.title));
    if (section.detail) label.append(this.el('span','model-group-nodes',section.detail));
    header.append(label);
    return header;
  }

  private codexSubscriptionDialog(model: ModelRoute, origin: ConversationMenuPosition): void {
    if (!/^[a-z0-9][a-z0-9._-]{0,119}$/u.test(model.model)) return;
    this.personalCliDialog(
      'Codex', model.label, `codex --model ${model.model}`,
      this.english ? 'The terminal uses the quota and credit settings of its active ChatGPT profile.'
        : 'Il terminale usa le impostazioni di quota e crediti del profilo ChatGPT attivo.',
      'https://chatgpt.com/settings/usage',
      this.api.openCodexSubscription && (() => this.api.openCodexSubscription!(model.model)),
      origin,
    );
  }

  private cloudCatalogueWithoutAccess(words: string[] = []) {
    const names = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };
    const kinds = { codex: 'codex', claude: 'claude-cli', antigravity: 'antigravity' };
    return (this.data?.teamCloudCatalogue ?? []).flatMap(entry => {
      const personal = new Set(this.data!.providers.filter(provider => provider.kind === kinds[entry.provider] &&
        this.data!.accounts.some(account => account.providerId === provider.id)).map(provider=>provider.id));
      const known = new Set(this.data!.models.filter(model => personal.has(model.providerId) && !model.archived).map(model=>model.label));
      const label = names[entry.provider];
      const terms = (label+' cloud '+catalogTitles(this.english).chat).toLocaleLowerCase();
      const models = entry.models.filter(model => !known.has(model) && words.every(word => (terms + ' ' + model.toLocaleLowerCase()).includes(word)));
      if (!models.length && (personal.size || words.length && !words.every(word => terms.includes(word)))) return [];
      return [{ id: 'team-cloud:' + entry.provider, label, models, provider: entry.provider }];
    });
  }

  private cloudCatalogueStatus(): string {
    return this.english ? 'Visible in the team catalogue. Connect your account to use it.' : 'Visibile nel catalogo del team. Collega il tuo account per usarlo.';
  }

  private renderCatalog(page: HTMLElement, openGroups: Set<string | undefined>): void {
    const data = this.data!, guest = data.user.id === 'guest';
    const providers = new Map(data.providers.map(p => [p.id, p]));
    const directory = modelDirectory(data, this.english);
    const sourceOf = (m: ModelRoute) => catalogSource(providers.get(m.providerId), data.nodes);
    const routes = data.models.filter(m => !m.archived && m.discoveryStatus !== 'missing' && providers.has(m.providerId) && (guest || this.account(m.accountId)));
    const heading = this.pageIntro(this.t('Catalogo modelli'), guest ? this.t('Stai consultando i modelli pubblici del cluster. Accedi per vedere le tue connessioni cloud e CLI.') : this.english ? 'Filter by machine, provider or capability.' : 'Filtra per macchina, provider o capacità.', this.t('INFERENZA'),
      this.button(guest ? this.t('Accedi') : this.t('Gestisci account'), () => guest ? this.showLogin() : this.goToView('connections'), { icon: guest ? 'shield' : 'plug' }));
    heading.classList.add('page-intro-inline');
    page.append(heading);
    const toolbar = this.el('div','catalog-toolbar');
    const search = this.input('search', this.catalogQuery, this.t('Modello, macchina o capacità'));
    search.id = 'catalog-search'; search.setAttribute('aria-label', this.t('Cerca per modello, macchina o capacità'));
    search.addEventListener('input', () => { this.catalogQuery = search.value; this.renderPage(); });
    const {families,kinds,selectMedia} = catalogInventory(data, routes, directory.group(routes, route => route).map(group => group.section), this.english);
    if (!kinds.some(option=>option.value===this.catalogKind)) this.catalogKind='';
    const kind = this.select(kinds,this.catalogKind);
    kind.id = 'catalog-kind';
    kind.setAttribute('aria-label',this.english ? 'Filter by type' : 'Filtra per tipo');
    kind.addEventListener('change', () => { this.catalogKind = kind.value; this.renderPage(); });
    const sourceFilter = this.catalogFamily === 'Claude Code CLI' ? 'Claude Code' : this.catalogFamily;
    const matchesSource = (section: ModelSection) => [section.title, ...(section.aliases ?? []),
      section.detail ? `${section.title} · ${section.detail}` : undefined].includes(sourceFilter);
    const matchingTitles = families.filter(matchesSource);
    const familyId = matchingTitles.length === 1 ? matchingTitles[0]!.id : sourceFilter;
    const options = families.map(section => ({
      value: section.id,
      label: families.some(other => other !== section && other.title === section.title)
        ? section.title + ' · ' + (section.detail || section.id.slice(section.id.indexOf(':') + 1)) : section.title,
    }));
    options.push(...this.cloudCatalogueWithoutAccess().map(group => ({value:group.id,label:group.label})));
    // Older links use a display label. Preserve their filter, including links
    // to an engine that now belongs to a larger machine section.
    const legacySource = !!familyId && !options.some(option => option.value === familyId);
    if (legacySource) options.push({value: familyId, label: sourceFilter});
    const filter = this.select([{value:'',label:this.t('Tutte le fonti')}, ...options],familyId);
    filter.id = 'catalog-source'; filter.setAttribute('aria-label',this.t('Filtra per fonte'));
    filter.addEventListener('change', () => { this.catalogFamily = filter.value; this.renderPage(); });
    const refresh = this.button(this.t('Aggiorna'), () => this.refresh(), {className:'button subtle',icon:'refresh'});
    refresh.id='catalog-refresh';
    refresh.title=this.english ? 'Reload the coordinator catalog and queue status' : 'Ricarica il catalogo e le code dal coordinatore';
    toolbar.append(search,filter,kind,refresh,this.button(this.t('Guida ai modelli'), () => this.openGuide('models'), {icon:'book',className:'button subtle'}));
    page.append(toolbar);
    const words = this.catalogQuery.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const media = selectMedia(words,this.catalogKind,familyId);
    const generators = [...media.values()].flat();
    const anyInference = !this.catalogKind || this.catalogKind==='inference';
    const catalogFilter = JSON.stringify([words, this.catalogFamily, this.catalogKind]);
    const filtering = Boolean(words.length || this.catalogFamily || this.catalogKind);
    const previousFilter = page.dataset.catalogFilter;
    if (previousFilter === undefined) this.catalogUnfilteredOpen.clear();
    else if (!previousFilter) this.catalogUnfilteredOpen = openGroups;
    else if (!filtering) openGroups = this.catalogUnfilteredOpen;
    const expandMatches = filtering && catalogFilter !== previousFilter;
    page.dataset.catalogFilter = filtering ? catalogFilter : '';
    const filtered = routes.filter(model => {
      const provider = providers.get(model.providerId), source = sourceOf(model);
      const section = directory.sectionFor(model), origin = inferenceOrigin(provider);
      const caps = model.effectiveCapabilities ?? model.capabilities;
      if (!anyInference && !caps.some(key=>'cap:'+key===this.catalogKind)) return false;
      const text = [routeTerms(section,model,this.english),model.label,model.providerId,provider?.label,provider?.inferenceDevice,this.account(model.accountId)?.label,
        origin, origin === 'local' ? this.t('Locale') : ''].join(' ').toLocaleLowerCase();
      return (!familyId || (legacySource ? source === familyId || matchesSource(section) : section.id === familyId)) && words.every(word => text.includes(word));
    });
    const routesBySection = new Map(directory.group(filtered.sort((a,b) => a.label.localeCompare(b.label)), route => route)
      .map(({section,items})=>[section.id,items]));
    const groups = families.filter(section=>routesBySection.has(section.id));
    const identities = new Set(filtered.map(model => providerModelIdentity(model,providers.get(model.providerId)!,data.resourceGroups)));
    const teamCloud = anyInference ? this.cloudCatalogueWithoutAccess(words).filter(group => !familyId || familyId === group.id) : [];
    const claudeHandoff = anyInference && !guest && this.canWrite && data.includedUsageOnly && !this.connectedClaudeSubscription &&
      !teamCloud.some(group=>group.provider==='claude') && (!familyId || familyId === 'claude:subscription') && this.matchesClaudeHandoff(words);
    const visibleCount = generators.length + identities.size + teamCloud.reduce((count,group)=>count+group.models.length,0);
    const summary = this.el('div','catalog-summary', visibleCount === 1 ? this.t('1 modello') : this.t`${visibleCount} modelli`);
    summary.setAttribute('role','status');
    page.append(summary);
    const reset = () => { this.catalogQuery=''; this.catalogFamily=''; this.catalogKind=''; this.renderPage(); this.q('#catalog-search').focus(); };
    if (words.length || familyId || this.catalogKind) toolbar.append(this.button(this.t('Azzera filtri'),reset,{className:'text-button'}));
    const chat = this.chatSections();
    for (const group of teamCloud) {
      const section = this.el('details','catalog-group'); section.dataset.modelSection = group.id;
      section.open = expandMatches || openGroups.has(group.id);
      const head = this.modelSectionHeading({id:group.id,title:group.label,order:0},true);
      head.append(this.inferenceBadge('cloud')); section.append(head);
      const note = this.el('p','catalog-coverage',this.cloudCatalogueStatus());
      if (this.canWrite && !guest) note.append(this.button(this.t('Gestisci account'), () => {
        this.accountSearch = group.label;
        this.goToView('connections');
      }, {className:'button small subtle',icon:'plug'}));
      section.append(note);
      for (const model of group.models) section.append(this.el('div','catalog-coverage',model));
      chat.add(section,group.label,group.models.length);
    }
    if (claudeHandoff) {
      const claudeSubscriptionSection: ModelSection = { id: 'claude:subscription', title: 'Claude Code', order: 0 };
      const section = this.el('details', 'catalog-group');
      section.dataset.modelSection = claudeSubscriptionSection.id;
      section.open = expandMatches || openGroups.has(claudeSubscriptionSection.id);
      const heading = this.modelSectionHeading(claudeSubscriptionSection, true);
      heading.append(this.inferenceBadge('cloud')); section.append(heading);
      section.append(this.claudeHandoffAction());
      chat.add(section,claudeSubscriptionSection.title,0);
    }
    if (anyInference && !claudeHandoff && !teamCloud.some(group=>group.provider==='claude') && !guest && !data.includedUsageOnly && !words.length && !this.catalogFamily && !routes.some(route => this.provider(route.providerId)?.kind === 'anthropic' || /(?:^|\/)claude(?:[-. :]|$)/i.test(route.model))) {
      const empty = this.el('details','catalog-group catalog-empty-source'); empty.dataset.modelSection = 'claude';
      empty.open = openGroups.has('claude');
      const heading = this.modelSectionHeading({id:'claude',title:'Claude',order:0},true);
      heading.append(this.inferenceBadge('cloud')); empty.append(heading);
      const line = this.el('div','catalog-coverage', this.english ? 'No Claude models in your team catalogue.' : 'Nessun modello Claude nel tuo catalogo del team.');
      const preset = data.cliAndLocalOnly ? 'claude-cli' : 'anthropic';
      const connection = data.providers.find(provider => provider.kind === preset && provider.enabled);
      if (this.canWrite && (this.operator || connection))
        line.append(this.button(this.english ? 'Connect Claude' : 'Collega Claude', () => this.connectionDialog(connection, preset), {className:'button small',icon:'plug'}));
      empty.append(line); chat.add(empty,'Claude',0);
    }
    if (!visibleCount && !claudeHandoff && !teamCloud.length) {
      page.append(this.info(words.length || familyId || this.catalogKind ? this.t('Nessuna corrispondenza. Cambia ricerca o fonte.') : this.t('Collega un account e aggiorna il suo catalogo per vedere i modelli.')));
    }
    for (const group of groups) {
      const models = routesBySection.get(group.id) ?? [];
      const section = this.el('details','catalog-group'); section.dataset.modelSection = group.id;
      section.open = expandMatches || openGroups.has(group.id);
      const head = this.modelSectionHeading(group,true);
      const origins = new Set(models.map(model => inferenceOrigin(providers.get(model.providerId))));
      if (origins.size === 1) head.append(this.inferenceBadge(origins.values().next().value!));
      section.append(head);
      for (const id of new Set(models.map(model => model.providerId))) {
        const provider = providers.get(id)!;
        const action = this.removeProviderAction(provider);
        if (!action) continue;
        const row = this.el('div', 'catalog-coverage');
        row.append(this.el('span', '', this.inferenceConnectionName(provider)), action);
        section.append(row);
      }
      const modelsById = new Map<string, ModelRoute[]>();
      for (const model of models) {
        const key = providerModelIdentity(model,providers.get(model.providerId)!,data.resourceGroups);
        const members = modelsById.get(key);
        if (members) members.push(model); else modelsById.set(key,[model]);
      }
      for (const members of modelsById.values()) {
        const multiple = members.length > 1;
        if (multiple) {
          const label = modelPresentation(members[0]!,providers.get(members[0]!.providerId)!).label;
          const name = this.el('h3','catalog-shared-model',directory.modelLabel(members[0]!, sectionModelLabel(label,group)));
          name.title = members[0]!.model; section.append(name);
        }
        for (const model of members) {
          const provider = providers.get(model.providerId)!, account = this.account(model.accountId);
          const row = this.el('article','catalog-route'); row.dataset.catalogRoute = model.id;
          const what = this.el('div','catalog-name');
          const provenance = directory.connectionDetail(model);
          const byline = [provenance, multiple ? account?.label : undefined].filter(Boolean).join(' · ');
          const title = this.el('strong','',multiple ? byline || this.inferenceConnectionName(provider) : directory.modelLabel(model, sectionModelLabel(modelPresentation(model,provider).label,group)));
          title.title = model.model;
          what.append(title);
          if (!multiple && byline) what.append(this.el('span','catalog-provenance',byline));
          const facts = this.el('div','catalog-facts');
          if (origins.size > 1) facts.append(this.inferenceBadge(inferenceOrigin(provider)));
          const profile = data.teamModels?.[model.id];
          if (profile) facts.append(this.el('span','role-tag',this.teamModelDetail(profile)));
          if (model.contextWindow) facts.append(this.el('span','',this.t`${model.contextWindow.toLocaleString(this.document.documentElement.lang)} token di contesto`));
          for (const cap of model.effectiveCapabilities ?? model.capabilities) facts.append(this.el('span','',capabilityLabel(cap,this.english)));
          const acp = provider?.kind === 'antigravity';
          const subscriptionReason = (this.includedCodex(provider) || provider?.claudeSubscription) && this.personalSubscriptionReason(model);
          const selectable = model.enabled && provider?.enabled && model.discoveryStatus !== 'missing' && account?.status !== 'error';
          const available = this.availability(model.id,true);
          const state = this.routeState(model,available);
          if (!model.enabled || model.discoveryStatus === 'missing' || provider?.enabled === false || account?.status === 'error') facts.append(this.pill('unknown',this.t('Non disponibile')));
          else if (state) facts.append(this.pill(available?.status === 'busy' || available?.status === 'cooldown' ? 'pending' : available?.status === 'available' ? 'ready' : 'unknown',state));
          if (available?.queueCount) facts.append(this.el('span','',this.t`${available.queueCount} in coda`));
          const actions = this.el('div','catalog-actions');
          if (!guest) {
            actions.append(this.button(this.t('Dettagli'), () => this.modelSettingsDialog(model), {className:'button small subtle'}));
            if (this.canWrite && this.project && selectable && this.routeCompatible(model)) {
              if (acp && account?.accessPolicy?.permissions.orchestrate !== false && this.canConfigureTeam()) actions.append(this.button(this.project.routes.coder === model.id ? this.t('Sviluppatore assegnato') : this.t('Usa come sviluppatore'), () => this.assignRole('coder', model.id), {className:'button small',disabled:this.project.routes.coder===model.id}));
              if (!subscriptionReason && this.usableRoute(model)) actions.append(this.button(this.t('Usa in chat'), () => this.useCatalogChat(model), {className:'button small',icon:'arrow'}));
            } else if (this.canWrite && !this.project) actions.append(this.serverConversationMode() || this.data!.projects.length
              ? this.button(this.t('Scegli un server'), () => this.openHome(), { className: 'text-button' })
              : this.button(this.t('Crea un progetto'), () => this.projectDialog(), { className: 'text-button' }));
            else if (this.canConfigureTeam() && selectable && !this.routeCompatible(model)) actions.append(this.button(this.t('Configura workspace locale'), () => this.setView('workspace'), {className:'text-button'}));
          }
          what.append(facts);
          if (subscriptionReason) what.append(this.el('p','fine-print',subscriptionReason));
          row.append(what,actions); section.append(row);
        }
      }
      chat.add(section,group.title,modelsById.size,group.order);
    }
    chat.appendTo(page);
    if (generators.length) page.append(catalogHeading(this.document,'creative',this.english));
    for (const {section:group,items} of this.creativeSections(generators)) {
      const section = this.el('details','catalog-group');
      section.dataset.modelSection = group.id;
      section.open = expandMatches || openGroups.has(group.id);
      const head = this.modelSectionHeading(group,true);
      head.append(this.inferenceBadge('local'),this.sectionCount(items.length));
      section.append(head,...mediaRows(this.viewControls(),items,this.english,
        this.readingSharedChat ? undefined : model => this.project
          ? this.button(this.t('Usa in chat'), () => {
            if (this.sending || this.readingSharedChat || !this.canWrite ||
                !this.data?.mediaModels?.some(item=>item.id===model.id) || !this.navigateToChat()) return;
            this.mediaChoice = {key:this.routingKey,id:model.id};
            this.updateComposer();
            this.q('#message-input').focus();
          }, {className:'button small',icon:'arrow',disabled:this.sending})
          : this.button(this.t('Scegli un server'), () => this.openHome(), {className:'text-button'})));
      page.append(section);
    }
    const accounts = data.accounts.filter(account => providers.get(account.providerId)?.kind === 'antigravity' &&
      providers.get(account.providerId)?.enabled && account.status === 'ready' && !account.accessIssue);
    if (anyInference && data.teamModels && accounts.length && !words.length && (!familyId || filtered.some(route => providers.get(route.providerId)?.kind === 'antigravity'))) {
      const accountIds = new Set(accounts.map(account => account.id));
      const tiers = new Set(routes.filter(route => accountIds.has(route.accountId) && route.enabled && route.discoveryStatus !== 'missing').map(route => data.teamModels![route.id]?.tier).filter(Boolean));
      const missing = (['strong','balanced','light'] as const).filter(tier => !tiers.has(tier));
      if (missing.length) {
        const labels = this.english ? {light:'light',balanced:'balanced',strong:'strong'} : {light:'leggero',balanced:'bilanciato',strong:'forte'};
        const names = missing.map(tier => labels[tier]).join(', ');
        const reported = new Set(data.models.filter(route => accountIds.has(route.accountId) && route.discoveryStatus === 'present').map(route => route.model));
        const count = accounts.every(account => account.catalogObservedAt)
          ? (this.english ? ` Latest catalogue: ${reported.size} distinct ${reported.size === 1 ? 'model' : 'models'}.` : ` Ultimo catalogo: ${reported.size} ${reported.size === 1 ? 'modello distinto' : 'modelli distinti'}.`) : '';
        const line = this.el('aside','catalog-coverage',this.english
          ? `Antigravity · ${tiers.size}/3 team tiers.${count} Missing: ${names}.`
          : `Antigravity · ${tiers.size}/3 fasce del team.${count} Fasce mancanti: ${names}.`);
        line.dataset.antigravityCoverage = String(tiers.size);
        line.append(this.button(this.english ? 'View accounts' : 'Vedi account', () => { this.accountSearch = 'Antigravity'; this.setView('connections'); }, {className:'text-button'}));
        const related = filtered.find(route => accountIds.has(route.accountId));
        const section = related && [...page.querySelectorAll<HTMLElement>('.catalog-group')].find(item => item.dataset.modelSection === directory.sectionFor(related).id);
        (section || page).append(line);
      }
    }
  }

  private taskPoolChoices(role: 'coder'|'researcher', targetId?: string) {
    if (!this.data) return [];
    const local = this.data.targets.some(target => target.id === targetId && target.kind === 'local');
    const routes = this.data.models.filter(route => {
      const account = this.account(route.accountId);
      if (!this.usableRoute(route,role === 'coder',false) || account?.status === 'error' || account?.accessPolicy?.permissions.orchestrate === false) return false;
      if (this.isolatedMission(route)) return !['','current','default'].includes(route.model.toLowerCase());
      const kind = this.provider(route.providerId)?.kind;
      const native = kind === 'codex' || kind === 'antigravity';
      if (native) return local && !['','current','default'].includes(route.model.toLowerCase());
      return (route.effectiveCapabilities ?? route.capabilities).includes('chat') || role === 'researcher' && !(route.effectiveCapabilities ?? route.capabilities).length;
    });
    return modelChoices(this.data,routes,()=>true);
  }

  private editTaskModelPool(project: Project): void {
    if (!this.canConfigureTeam() || !this.data?.workbenchFeatures?.taskModelPool) return;
    const {dialog,body} = this.modal(this.t('Modelli per task'),project.name,'task-model-dialog');
    const pool = taskModelPoolEditor(this.document,{...project.teamDefaults?.taskModelPool,...project.taskModelPool},this.document.documentElement.lang === 'en',role => this.taskPoolChoices(role,project.targetId), modelDirectory(this.data, this.english));
    pool.root.open = true;
    pool.root.querySelector('summary')!.hidden = true;
    const form = this.el('form','task-model-form');
    const save = this.el('button','button primary full',this.t('Salva impostazioni'));
    save.type = 'submit';
    const error = this.el('p','form-error'); error.hidden = true; error.setAttribute('role','alert');
    form.append(pool.root);
    const guidance = this.el('input');
    const guided = project.teamModelGuidance ?? !!project.teamDefaults;
    guidance.type = 'checkbox'; guidance.checked = guided;
    if (this.data.workbenchFeatures.teamModelGuidance) {
      const label = this.el('label','check-row task-model-guidance');
      const copy = this.el('span','routing-choice-copy');
      const title = this.el('strong','',this.english ? 'Use team workload preferences' : 'Usa le preferenze di lavoro del team');
      const hint = this.el('small','',this.english
        ? 'The plan favors local models for research, balanced models for coding and the most capable ones for complex decisions. Permissions and available quotas still apply.'
        : 'Il piano privilegia i modelli locali per la ricerca, quelli bilanciati per il codice e i più capaci per le decisioni complesse. Restano valide le autorizzazioni e le quote disponibili.');
      hint.id = 'task-model-guidance-hint';
      guidance.setAttribute('aria-label',title.textContent!);
      guidance.setAttribute('aria-describedby',hint.id);
      copy.append(title,hint);
      label.append(guidance,copy);
      form.append(label);
    }
    const controls = this.el('div', 'project-heading-actions task-pool-actions');
    controls.append(save);
    if (project.teamDefaults && (project.taskModelPool || !guided)) {
      const reset = this.button(this.english ? 'Restore balanced profile' : 'Ripristina bilanciato', () => {
        void this.formAction(reset,error,async () => {
          await this.api.request('PATCH', '/api/projects/' + encodeURIComponent(project.id), {taskModelPool:{},teamModelGuidance:true});
          await this.refresh();
          dialog.close();
        });
      }, {className:'button subtle',icon:'refresh'});
      reset.type = 'button';
      controls.prepend(reset);
    }
    form.append(error,controls); body.append(form);
    form.addEventListener('submit',event => {
      event.preventDefault();
      void this.formAction(save,error,async () => {
        const taskModelPool = pool.changes();
        const guidanceChanged = guidance.checked !== guided;
        if (taskModelPool || guidanceChanged) {
          await this.api.request('PATCH',`/api/projects/${encodeURIComponent(project.id)}`,{
            ...(taskModelPool ? {taskModelPool} : {}), ...(guidanceChanged ? {teamModelGuidance:guidance.checked} : {})
          });
          await this.refresh();
        }
        dialog.close();
      });
    });
    (pool.root.querySelector<HTMLInputElement>('input:enabled') ?? save).focus();
  }

  private renderAgents(view: HTMLElement): void {
    const project = this.project;
    if (!project) { this.projectRequired(view); return; }
    const dynamicTeam = this.data?.workbenchFeatures?.teamProfiles === true;
    const canConfigurePool = this.canConfigureTeam() && this.data?.workbenchFeatures?.taskModelPool === true;
    const actions: HTMLButtonElement[] = [];
    if (!dynamicTeam && canConfigurePool) {
      actions.push(this.button(this.t('Modelli per task'), () => this.editTaskModelPool(project), {icon:'chip'}));
    }
    actions.push(this.button(this.t('Guida alla squadra'), () => this.openGuide('agents'), {icon:'book', className:'button subtle'}));
    const page = this.serverConversationMode()
      ? this.projectPage(view, this.t('Agenti'), this.t('La configurazione della squadra è condivisa. Le missioni elencate appartengono a questa chat.'), ...actions)
      : this.projectPage(view, this.t('Agenti del progetto'), this.t('Scegli il modello per ciascun ruolo. Il coordinator assegna gli account durante la missione.'), ...actions);
    if (dynamicTeam) {
      const key = [this.identityEpoch, project.id, project.updatedAt, JSON.stringify(project.teamDefaults), this.canConfigureTeam(), canConfigurePool, this.document.documentElement.lang, this.serverConversationMode() && this.routingKey].join(':');
      if (this.teamProfileView?.key !== key) {
        const epoch = this.identityEpoch;
        this.teamProfileView = { key, element: teamProfilePanel({ api: this.api, ui: this.viewControls(), project,
          models: this.data!.models, directory: modelDirectory(this.data!, this.english), accountLabel: id => this.account(id)?.label, canManage: this.canConfigureTeam(), current: () => !this.disposed && this.identityEpoch === epoch && !!this.data?.projects.some(p => p.id === project.id),
          saved: () => this.refresh(), modal: this.modal.bind(this),
          editModels: canConfigurePool ? () => this.editTaskModelPool(project) : undefined,
          canUse: (model, authority) => this.usableRoute(model, authority === 'write') && this.routeCompatible(model) && this.account(model.accountId)?.accessPolicy?.permissions.orchestrate !== false,
          unavailableReason: model => {
            const account = this.account(model.accountId);
            if (account?.accessPolicy?.permissions.orchestrate === false) return account.accessPolicy.reason;
            if (account?.accessIssue) return account.accessIssue.message;
            if (model.archived) return this.english ? 'This model has been archived.' : 'Questo modello è stato archiviato.';
            if (model.discoveryStatus === 'missing') return this.english ? 'This model was not found in the latest catalog.' : 'Questo modello non è presente nell’ultimo catalogo.';
            return this.routeCompatible(model) ? (this.english ? 'Not compatible with this execution class or connection.' : 'Non compatibile con questa classe o connessione.') : this.t('La CLI richiede un workspace locale autorizzato.');
          },
        }) };
      }
    }
    const orchestration = this.el('section', 'project-section');
    orchestration.append(this.el('h2', '', dynamicTeam
      ? (this.english ? 'Orchestration and review' : 'Orchestrazione e revisione')
      : (this.english ? 'Project roles' : 'Ruoli del progetto')));
    const grid = this.el('div','agent-roster');
    for (const [role, icon, description] of [
      ['primary','layers','Pianifica il lavoro e coordina la squadra.'],['coder','code','Modifica i file nel workspace autorizzato.'],
      ['researcher','search','Raccoglie le fonti e ispeziona il progetto.'],['reviewer','shield','Rilegge le modifiche e registra la revisione.']
    ] as const) {
      if (dynamicTeam && (role === 'researcher' || role === 'coder')) continue;
      const card = this.el('article','agent-role'); card.dataset.agentRole = role;
      const title = this.el('h3'); title.append(this.icon(icon),this.document.createTextNode(this.roleLabels[role]));
      card.append(title, this.el('p','',this.t(description)));
      const model = this.route(project.routes[role]);
      const auto = this.route(project.teamDefaults?.routes[role]);
      if (model || auto) card.append(this.el('strong','agent-model',model?.label ?? auto!.label));
      else card.append(this.el('span','agent-unassigned',this.t('Nessun modello assegnato')));
      if (role === 'coder' || role === 'researcher') {
        const authorized = new Set(project.taskModelPool?.[role] ?? project.teamDefaults?.taskModelPool[role]);
        const listed = this.taskPoolChoices(role,project.targetId).filter(choice => choice.ids.some(id => authorized.has(id))).map(choice => choice.label);
        if (listed.length) card.append(this.el('p','fine-print',this.t`Modelli per task · ${listed.join(', ')}`));
      }
      if (this.canConfigureTeam()) {
        const choices = this.data!.models.filter(m => this.account(m.accountId)?.accessPolicy?.permissions.orchestrate !== false && this.provider(m.providerId)?.enabled && this.account(m.accountId)?.status !== 'error' && !m.archived && m.discoveryStatus !== 'missing' && this.usableRoute(m, role === 'coder', role === 'primary') && this.routeCompatible(m) && (role !== 'coder' || this.isolatedMission(m) || ['codex','antigravity'].includes(this.provider(m.providerId)?.kind ?? '') || m.capabilities.includes('tools')));
        const editKey = project.id + ':' + role;
        const pending = this.roleEdits.get(editKey);
        const selected = pending === '' || choices.some(m => m.id === pending) ? pending : model?.id;
        const automatic = auto ? (this.english ? 'Automatic · Balanced' : 'Automatico · Bilanciato') : this.t('Seleziona modello');
        const pick = this.select([{value:'',label:automatic},...this.groupedOptions(choices,selected)],selected);
        pick.id = 'agent-pick-'+role; pick.setAttribute('aria-label',this.roleLabels[role]);
        const unchanged = () => (!pick.value && !auto) || pick.value === (project.routes[role] ?? '');
        const save = this.button(this.t('Assegna'), () => this.assignRole(role,pick.value), {className:'button small',disabled:unchanged()});
        pick.addEventListener('change', () => {this.roleEdits.set(editKey,pick.value); save.disabled = unchanged();});
        const form = this.el('div','agent-assignment'); form.append(pick,save); card.append(form);
      }
      grid.append(card);
    }
    orchestration.append(grid);
    page.append(orchestration);
    if (dynamicTeam && this.teamProfileView) page.append(this.teamProfileView.element);

    const missions = this.el('section', 'project-section project-missions');
    const header = this.el('header', 'project-section-heading');
    header.append(this.el('h2','',this.t('Missioni e attività')));
    const missionActions = this.el('div', 'project-heading-actions');
    const runs = this.data!.runs.filter(r => this.belongsToWork(r) && r.mode === 'mission').sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
    if (runs.length) {
      const filter = this.select([{value:'recent',label:this.t('Missioni recenti')},{value:'open',label:this.t('Solo missioni aperte')}],this.agentRunFilter);
      filter.id='agent-run-filter'; filter.setAttribute('aria-label',this.t('Filtra missioni'));
      filter.addEventListener('change', () => {this.agentRunFilter=filter.value; this.missionLimit=6; this.renderPage();}); missionActions.append(filter);
    }
    if (this.operator) missionActions.append(this.button(this.t('Prepara missione'), () => {
      if (!this.navigateToChat()) return;
      this.q<HTMLSelectElement>('#mode-select').value = 'mission'; this.updateComposer(); this.q('#message-input').focus();
    }, { className: 'button primary', icon: 'plus' }));
    if (missionActions.childElementCount) header.append(missionActions);
    missions.append(header);
    if (!runs.length) missions.append(this.info(this.t('Le attività appariranno qui quando avvierai la prima missione.')));
    const visible = this.agentRunFilter === 'open' ? runs.filter(r => !closedRunStatuses.has(r.status)) : runs;
    if (runs.length && !visible.length) missions.append(this.info(this.t('Nessuna missione aperta.')));
    for (const run of visible.slice(0,this.missionLimit)) {
      const item = this.el('article', 'agent-run');
      const header = this.el('div', 'project-record-heading');
      const copy = this.el('div', 'project-heading-copy');
      copy.append(this.el('h3', '', this.runConversationTitle(run)), this.el('p', 'fine-print', this.relativeTime(run.updatedAt)));
      if (run.spec?.releaseProfile?.label) copy.append(this.el('p', 'fine-print', `${this.english ? 'Release candidate' : 'Versione candidata'} · ${run.spec.releaseProfile.label}`));
      header.append(copy, this.pill(run.status));
      item.append(header);
      if (run.tasks.length) {
        const disclosure = this.projectDisclosure('mission-' + run.id, this.english ? `Tasks · ${run.tasks.length}` : `Attività · ${run.tasks.length}`);
        const tasks = this.el('div','agent-task-list');
        for (const task of run.tasks.slice(0,12)) {
          const label = [task.roleDefinition?.name ?? this.roleLabels[task.role], task.label, this.labels[taskPaused(task)?'paused':task.status] ?? task.status].join(' · ');
          const action = this.button(label, () => { this.openRun(run,'control'); if (this.conversationId !== run.conversationId) return; this.taskId=task.id; this.taskTab='output'; this.renderTeam(); this.savePosition(); this.q('#task-detail').scrollIntoView?.({block:'nearest'}); }, {className:'agent-task',icon:'arrow'});
          tasks.append(action);
        }
        if (run.tasks.length > 12) tasks.append(this.el('span','fine-print',this.english ? `+${run.tasks.length-12} tasks in the mission inspector` : `+${run.tasks.length-12} attività nel dettaglio della missione`));
        disclosure.append(tasks);
        item.append(disclosure);
      }
      item.append(this.button(this.t('Apri missione'), () => this.openRun(run,'journey'), {className:'button subtle full',icon:'arrow'})); missions.append(item);
    }
    if (visible.length > this.missionLimit) missions.append(this.button(this.t('Mostra altre missioni'), () => { this.missionLimit+=12; this.renderPage(); }));
    else if (this.historyCursor) missions.append(this.button(this.t('Carica attività precedenti'), () => this.loadHistory(), {disabled:this.historyLoading}));
    page.append(missions);
  }

  private renderConnections(page: HTMLElement): void {
    if (this.operator) {
      const {user} = this.data!;
      const section = this.el('section','room-users');
      const heading = this.el('h3','',this.t('Utenti della control room'));
      heading.id = 'room-users-heading';
      section.setAttribute('aria-labelledby',heading.id);
      const identity = this.el('div','record-fields');
      identity.append(this.el('strong','',user.name),this.el('span','',this.roleLabels[user.role]));
      if (user.createdAt) identity.append(this.el('span','',(this.english ? 'Joined ' : 'Dal ') + this.dateTime(user.createdAt)));
      const summary = this.el('div','room-users-info');
      summary.append(heading, identity);
      const open = this.button(this.t(user.role === 'admin' ? 'Gestisci utenti' : 'Vedi utenti'), () => this.usersDialog(),
        { className:'button subtle', icon:'people' });
      open.id = 'room-users-open';
      open.setAttribute('aria-haspopup','dialog');
      section.append(summary,open);
      page.append(section);
    }
    const add = this.button(this.t('Collega un account'), () => this.connectionDialog(), { className: 'button primary', icon: 'plus', disabled: !this.canWrite });
    add.id = 'quick-connect';
    const toolbar = this.el('header', 'accounts-toolbar');
    const searchField = this.el('div', 'accounts-search-field');
    const search = this.input('search', this.accountSearch, this.t('Cerca provider, account o modello…'));
    search.id = 'accounts-search';
    search.setAttribute('aria-label', this.t('Cerca nelle connessioni'));
    search.addEventListener('input', () => { this.accountSearch = search.value; this.renderPage(); });
    searchField.append(this.icon('search'), search);
    const actions = this.el('div', 'accounts-toolbar-actions');
    const secondaryActions = this.el('div', 'accounts-secondary-actions');
    if (this.data?.workbenchFeatures?.accountRouting && this.data.user.id !== 'guest') {
      secondaryActions.append(this.button(this.t('Quote e priorità'), () => this.accountRoutingDialog(), { className: 'button subtle', icon: 'settings' }));
    }
    if (this.data?.user.id !== 'guest') secondaryActions.append(this.button(this.t('Consumi'), () => this.usageDialog(), { className: 'button subtle', icon: 'activity' }));
    if (secondaryActions.childElementCount) actions.append(secondaryActions);
    actions.append(add);
    toolbar.append(searchField, actions);
    page.append(toolbar);
    const query = this.accountSearch.trim().toLocaleLowerCase();
    const grid = this.el('div', 'cards-grid connections-grid');
    for (const group of this.cloudCatalogueWithoutAccess(query.split(/\s+/).filter(Boolean))) {
      const card = this.el('article','card connection-card');
      const heading = this.el('div','row'); heading.append(this.el('h3','grow',group.label),this.inferenceBadge('cloud'));
      card.append(heading,this.el('p','fine-print',this.cloudCatalogueStatus()));
      if (group.models.length) card.append(this.el('p','fine-print',group.models.join(' · ')));
      if (this.canWrite) {
        const footer = this.el('footer', 'card-actions provider-actions');
        footer.append(this.button(this.t('Collega un account'),()=>this.connectionDialog(),{className:'button small subtle',icon:'plug'}));
        card.append(footer);
      }
      grid.append(card);
    }
    const servers = inferenceServers(this.data!, this.document.documentElement.lang);
    for (const { provider, accounts: providerAccounts } of connectionInventory(this.data!)) {
      const label = servers.displayLabel(connectionLabel(provider), provider);
      const location = servers.connectionDetail(label, provider);
      const origin = inferenceOrigin(provider);
      const providerSearch = [label, location, provider.label, provider.kind, provider.tag, provider.baseUrl, origin, origin === 'local' ? this.t('Locale') : ''].join(' ').toLocaleLowerCase();
      const accounts = providerSearch.includes(query) ? providerAccounts : providerAccounts.filter(account => [account.label, this.labels[account.status], this.data!.user.id === account.ownerId ? this.t('personale') : '', account.shared ? this.t('condiviso') : '', ...this.data!.models.filter(model => model.accountId === account.id).flatMap(route => [route.label, route.model, ...route.capabilities])].join(' ').toLocaleLowerCase().includes(query));
      if (query && !accounts.length && !providerSearch.includes(query)) continue;
      const card = this.el('article', 'card connection-card'), heading = this.el('div', 'row');
      const logo = this.el('div', 'provider-logo', initials(label));
      logo.setAttribute('aria-hidden', 'true');
      const source = this.el('p', 'provider-kind');
      source.append(this.inferenceBadge(origin));
      if (location) source.append(this.el('span', '', location));
      if (provider.kind !== 'claude-cli') source.append(this.el('span', '', provider.kind));
      heading.append(logo, this.el('h3', 'grow', label), this.pill(provider.enabled ? 'ready' : 'unknown', provider.enabled ? this.t('Configurato') : this.t('Disabilitato')));
      card.append(heading, source);
      for (const account of accounts) {
        const owned = account.ownerId === this.data!.user.id;
        const native = provider.kind === 'codex' || provider.kind === 'antigravity';
        const managedTeam = account.teamSubscription || this.data!.managedInferenceTeam && inferenceOrigin(provider) === 'local';
        const scope = managedTeam ? (this.english ? 'Shared with the team' : 'Condiviso con il team')
          : account.shared ? this.t('condiviso') : !owned || account.grantedUserIds?.length ? this.t('delegato') : this.t('personale');
        const row = this.el('section','connection-account');
        const readiness = this.data?.connectionHealth?.filter(value => value.accountId === account.id) ?? [];
        const latestChat = readiness.flatMap(value => value.checks.chat.observedAt ? [value.checks.chat] : [])
          .sort((a,b) => Date.parse(b.observedAt!) - Date.parse(a.observedAt!))[0];
        const googleVerification = provider.kind === 'antigravity' && latestChat?.state === 'failed' && latestChat.detail === ANTIGRAVITY_VERIFICATION_DETAIL;
        const accessDenied = this.data!.includedUsageOnly && account.accessPolicy?.permissions.interactive === false;
        const status = googleVerification ? (this.english ? 'Google verification required' : 'Verifica Google richiesta')
          : account.accessIssue?.kind === 'authentication' || native && account.status === 'unknown'
          ? (this.english ? 'Sign-in needed' : 'Accesso richiesto')
          : accessDenied ? this.t('Accesso non disponibile')
          : account.catalogProblem ? (this.english ? 'Catalogue unavailable' : 'Catalogo non raggiungibile') : undefined;
        const accountRow = this.el('div', 'account-row');
        accountRow.append(this.el('strong', '', account.label), this.pill(googleVerification || accessDenied ? 'error' : account.catalogProblem ? 'unknown' : account.status,status));
        row.append(accountRow);
        const models = this.data!.models.filter(item => item.accountId === account.id);
        const found = models.filter(model => model.discoveryStatus === 'present').length;
        row.append(this.el('p','fine-print', [scope, this.english ? `${found} in catalogue` : `${found} a catalogo`,
          account.catalogObservedAt && (this.english ? `Updated ${this.relativeTime(account.catalogObservedAt)}` : `Aggiornato ${this.relativeTime(account.catalogObservedAt)}`)].filter(Boolean).join(' · ')));
        if (account.accessIssue) row.append(this.el('p','fine-print',account.accessIssue.message));
        if (accessDenied) row.append(this.el('p','fine-print',account.accessPolicy?.reason));
        if (provider.claudeSubscription && owned) {
          if (!account.teamSubscription) row.append(this.el('p','fine-print',this.english
            ? 'Personal subscription · direct chat' : 'Abbonamento personale · chat diretta'));
          const expiresAt = Date.parse(account.sessionExpiresAt ?? '');
          if (Number.isFinite(expiresAt) && !account.accessIssue) {
            const day = 86_400_000;
            const renewAt = expiresAt - 3 * day;
            const date = this.dateTime(new Date(renewAt).toISOString());
            const message = renewAt <= Date.now() ? (this.english ? 'Renew your Claude sign-in now.' : 'Rinnova ora l’accesso a Claude.')
              : (this.english ? `Renew your Claude sign-in before ${date}.` : `Rinnova l’accesso a Claude prima del ${date}.`);
            row.append(this.el('p','fine-print', message));
          }
        }
        if (this.includedCodex(provider) && owned) {
          const observed = account.codexIncludedUsage;
          if (account.codexExtraCreditsEnabled) row.append(this.el('p','fine-print', this.english ? 'Extra credits allowed · direct chat' : 'Crediti extra consentiti · chat diretta'));
          else if (observed) row.append(this.el('p','fine-print', [observed.eligible
            ? (this.english ? 'Included usage checked · direct chat' : 'Uso incluso verificato · chat diretta')
            : observed.reason && observed.reason !== account.accessPolicy?.reason ? observed.reason : undefined,
          this.dateTime(observed.observedAt)].filter(Boolean).join(' · ')));
          const credits = this.el('a','text-button',this.english ? 'Codex usage and credits' : 'Utilizzo e crediti Codex');
          credits.href = 'https://chatgpt.com/settings/usage'; credits.target = '_blank'; credits.rel = 'noopener noreferrer';
          row.append(credits);
        }
        const details = this.el('details', 'account-connection-details');
        details.open = this.expandedAccountDetails.has(account.id);
        details.addEventListener('toggle', () => {
          if (!details.isConnected) return;
          if (details.open) this.expandedAccountDetails.add(account.id);
          else this.expandedAccountDetails.delete(account.id);
        });
        details.append(this.el('summary','',this.english ? 'Models and quota' : 'Modelli e quote'), this.quotaElement(account));
        if (provider.baseUrl) details.append(this.el('p','provider-url',provider.baseUrl));
        if (account.quotaDomain && owned) details.append(this.el('p', 'fine-print', this.t`Dominio quota · ${account.quotaDomain}`));
        const tags = this.el('div', 'model-tags');
        const editable = canEditInferenceAccount(this.data, account, provider);
        for (const model of models.filter(item => item.discoveryStatus !== 'missing')) tags.append(this.button(servers.displayLabel(model.label, provider, model), () => this.modelSettingsDialog(model), { className: 'model-tag', title: editable && this.operator ? this.t('Configura capacità del modello') : this.t('Stato e capacità del modello') }));
        details.append(tags);
        if (readiness.length) details.append(this.el('p', 'fine-print', this.t`${readiness.filter(value => value.stage === 'chat' || value.stage === 'tools').length}/${readiness.length} modelli con risposta verificata`));
        const accessNote = providerAccessNotice(this.document, provider, account, this.data!.includedUsageOnly); if (accessNote) details.append(accessNote);
        const actions = this.el('div', 'card-actions');
        if(this.data!.user.role==='admin' && account.canConfigureIsolatedMissions) actions.append(this.button(this.english?'Isolated missions':'Missioni isolate',()=>this.isolatedMissionsDialog(account),{className:'button small subtle',icon:'people'}));
        if (googleVerification && owned && this.operator && this.canWrite && account.nativeProfile === 'isolated') {
          actions.append(this.button(this.english ? 'Complete Google verification' : 'Completa verifica Google',
            () => this.checkAntigravityVerification(account.id), {className:'button small primary',icon:'login'}));
        } else {
          actions.append(this.button(this.t('Scegli modello'), () => this.modelDialog(undefined, account.id), { className: 'button small', icon: 'chip', disabled: !owned && !models.length || account.accessPolicy?.permissions.interactive === false }));
        }
        if (editable) {
          actions.append(this.button(this.t('Modifica'), () => this.editAccountDialog(provider, account), { className: 'button small subtle', icon: 'edit' }));
        }
        if (editable && owned) {
          if (native && (account.status === 'unknown' || account.accessIssue?.kind === 'authentication')) actions.append(this.button(this.t`Accedi a ${provider.kind === 'codex' ? 'Codex' : 'Antigravity'}`, () => this.startAccountLogin(account.id), { className: 'button small subtle' }));
          if (account.accessIssue && !native && !provider.claudeSubscription && this.operator && !provider.resourceGroupIds.length && !provider.nodeIds.length && models.some(model => !model.resourceGroupIds.length && !model.nodeIds.length)) actions.append(this.button(this.english ? 'Restore access' : 'Ripristina accesso', () => this.accessReviewDialog(account, models), {className:'button small subtle'}));
          if (this.operator && !managedTeam && !provider.claudeSubscription && account.accessPolicy?.permissions.delegate !== false) details.append(this.button(this.t('Accesso'), () => this.delegatesDialog(account, native), { className: 'button small subtle full', icon: 'people' }));
        }
        row.append(actions,details);
        card.append(row);
      }
      if (!accounts.length) card.append(this.el('p', 'fine-print', this.t('Nessun account collegato.')));
      const actions = this.el('footer', 'card-actions provider-actions');
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', label);
      if (!provider.claudeSubscription) actions.append(this.button(this.t('Aggiungi account'), () => this.connectionDialog(provider), {
        className: 'button small subtle', icon: 'plus', title: this.t('Aggiungi account') + ' · ' + label,
        disabled: !this.canWrite || (['codex', 'antigravity'].includes(provider.kind) && !this.operator),
      }));
      const remove = this.removeProviderAction(provider);
      if (remove) actions.append(remove);
      if (actions.childElementCount) card.append(actions);
      grid.append(card);
    }
    if (!grid.childElementCount) grid.append(this.el('p', 'empty', query ? this.t('Nessuna connessione corrisponde alla ricerca.') : this.t('Collega il primo provider.')));
    page.append(grid, this.info(this.t('Le quote sono quelle osservate dal provider, con la data dell’ultimo aggiornamento. Una quota sconosciuta non significa illimitata. Il cambio account conserva la conversazione e non ripete automaticamente azioni già eseguite.')));
  }

  private inferenceConnectionName(provider: Provider): string {
    const label = connectionLabel(provider);
    return this.data && inferenceOrigin(provider) === 'local'
      ? inferenceServers(this.data, this.document.documentElement.lang).displayLabel(label, provider) : label;
  }

  private inferenceModelLabel(route: ModelRoute | undefined, label = route?.label): string | undefined {
    const provider = this.provider(route?.providerId);
    return this.data && label && provider && inferenceOrigin(provider) === 'local'
      ? inferenceServers(this.data, this.document.documentElement.lang).displayLabel(label, provider, route) : label;
  }

  private removeProviderAction(provider: Provider): HTMLButtonElement | undefined {
    if (!this.data?.removableProviderIds?.includes(provider.id) || !this.operator) return;
    const label = this.english ? 'Remove provider' : 'Rimuovi provider';
    const name = this.inferenceConnectionName(provider);
    const title = `${label} · ${name}`;
    return this.button(label, () => {
      const epoch = this.identityEpoch;
      this.confirm(this.english ? `Remove ${name}?` : `Rimuovere ${name}?`, this.english
        ? 'This connection and its accounts will leave the catalogue for everyone who uses them. Conversations, missions and evidence stay available.'
        : 'La connessione e i suoi account usciranno dal catalogo di chi li usa. Conversazioni, missioni e prove resteranno disponibili.', async () => {
        if (epoch !== this.identityEpoch) return;
        await this.api.request('DELETE', '/api/providers/' + encodeURIComponent(provider.id));
        if (epoch !== this.identityEpoch || this.disposed) return;
        if (this.route(this.routeId)?.providerId === provider.id) {
          this.routeId = '';
          this.routingOverrides.delete(this.routingKey);
        }
        await this.refresh();
        if (epoch === this.identityEpoch && !this.disposed) this.toast(this.english ? 'Provider removed.' : 'Provider rimosso.');
      });
    }, { className: 'button small danger', icon: 'trash', title });
  }

  private editAccountDialog(provider: Provider, account: Account): void {
    if (!canEditInferenceAccount(this.data, account, provider)) return;
    const owned = account.ownerId === this.data?.user.id;
    const native = ['codex','antigravity'].includes(provider.kind);
    const managedClaude = provider.claudeSubscription === true;
    const canReplaceKey = owned && !native && !managedClaude && !this.data?.includedUsageOnly;
    const canEditQuotaDomain = owned && this.operator && provider.kind !== 'antigravity' && !managedClaude;
    const {dialog,body} = this.modal(this.english ? `Edit ${account.label}` : `Modifica ${account.label}`, this.inferenceConnectionName(provider), 'account-edit-dialog');
    const epoch = this.identityEpoch;
    const form = this.el('form'), name = this.input('text',account.label), error = this.el('p','form-error');
    name.required = true; name.maxLength = 120; error.hidden = true; error.setAttribute('role','alert');
    form.append(this.field(this.english?'Account name':'Nome account',name));
    if (account.suggestedLabel && account.suggestedLabel !== account.label) form.append(this.button(
      this.english ? `Use ${account.suggestedLabel}` : `Usa ${account.suggestedLabel}`,
      () => { name.value = account.suggestedLabel!; name.focus(); }, {className:'text-button'}));
    const secret = this.input(this.api.native ? 'checkbox' : 'password');
    secret.autocomplete = 'off';
    if (canReplaceKey) {
      const keyOptions = this.el('details','advanced');
      keyOptions.append(this.el('summary','',this.english?'Replace API key':'Cambia chiave API'),
        this.field(this.api.native ? (this.english?'Enter a new key in VS Code':'Inserisci una nuova chiave in VS Code') : 'API key',secret));
      form.append(keyOptions);
    }
    const quotaDomain = this.input('text',account.quotaDomain ?? '');
    quotaDomain.maxLength = 120;
    if (canEditQuotaDomain) {
      const options = this.el('details','advanced');
      options.append(this.el('summary','',this.english?'Quota settings':'Impostazioni quota'), this.field(this.t('Dominio quota condiviso'),quotaDomain));
      form.append(options);
    }
    const save = this.el('button','button primary',this.english?'Save changes':'Salva modifiche'); save.type = 'submit';
    const endpoint = '/api/accounts/' + encodeURIComponent(account.id);
    const actions = this.el('div','row actions');
    actions.append(save);
    if (this.data?.modelManagement?.removableAccountIds.includes(account.id) ?? owned) actions.append(this.button(this.english ? 'Remove from YED1Z' : 'Rimuovi da YED1Z', () => {
      dialog.close();
      this.confirm(this.english?`Remove ${account.label}?`:`Rimuovere ${account.label}?`,
        this.english ? 'The account will be removed for everyone who uses it. Conversation history stays available.' : 'L’account verrà rimosso per tutti gli utenti che lo usano. Lo storico delle conversazioni resta disponibile.', async () => {
          if (epoch !== this.identityEpoch) return;
          await this.api.request('DELETE',endpoint);
          if (epoch === this.identityEpoch) await this.refresh();
        });
    }, {className:'button subtle'}));
    if (owned && native && (!account.accessIssue || account.accessIssue.kind === 'authentication')) actions.append(this.button(
      this.english?'Sign in again':'Accedi di nuovo', () => {dialog.close(); return this.startAccountLogin(account.id);}, {className:'button subtle'}));
    if (managedClaude && owned) {
      const command = 'claude auth login --claudeai';
      form.append(this.info(this.english ? 'Sign in with Claude Code on the server that hosts this connection. The catalogue refreshes automatically after sign-in.' : 'Accedi con Claude Code sul server che ospita la connessione. Dopo l’accesso il catalogo si aggiorna automaticamente.'));
      const login = this.el('div', 'row actions');
      if (this.api.openClaudeSignIn) {
        const open = this.button(this.english ? 'Sign in from VS Code' : 'Accedi da VS Code', () =>
          this.formAction(open, error, async () => { await this.api.openClaudeSignIn!(); }), {className:'button', icon:'terminal'});
        login.append(open);
      } else {
        const copy = this.button(this.english ? 'Copy command' : 'Copia comando', () => this.formAction(copy, error, async () => {
          await this.win.navigator.clipboard.writeText(command);
          this.toast(this.english ? 'Command copied.' : 'Comando copiato.');
        }), {className:'button small subtle', icon:'copy'});
        login.append(this.el('code', 'provider-url', command), copy);
      }
      form.append(login);
    }
    if (managedClaude) {
      const refresh = this.button(this.english ? 'Refresh connection' : 'Aggiorna connessione', () =>
        this.formAction(refresh, error, async () => { await this.refreshCatalog(account); dialog.close(); }), {className:'button subtle'});
      actions.append(refresh);
    }
    form.append(error,actions); body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void this.formAction(save,error,async () => {
        await this.api.request('PATCH',endpoint,{label:name.value,...(canEditQuotaDomain && quotaDomain.value !== (account.quotaDomain ?? '') ? {quotaDomain:quotaDomain.value} : {}),...(canReplaceKey && (this.api.native
          ? (secret.checked ? {requestSecret:true} : {}) : (secret.value ? {secret:secret.value} : {})))});
        secret.value = '';
        if (epoch !== this.identityEpoch) return;
        dialog.close(); await this.refresh();
      });
    });
    name.focus(); name.select();
  }

  private accessReviewDialog(account: Account, models: ModelRoute[]): void {
    if (!account.accessIssue) return;
    const issue = account.accessIssue, epoch = this.identityEpoch;
    const {dialog,body} = this.modal(this.english ? 'Verify restored provider access' : 'Verifica accesso al provider ripristinato', this.english ? 'After resolving the restriction with the provider, run one recorded chat test using this account. It can consume quota. An unsuccessful test keeps the restriction active.' : 'Dopo aver risolto la restrizione con il provider, esegui una sola prova chat registrata su questo account. Può consumare quota. Un esito negativo mantiene la restrizione attiva.');
    const candidates = models.filter(model => model.enabled && !model.archived && model.discoveryStatus !== 'missing' && !model.resourceGroupIds.length && !model.nodeIds.length);
    const form = this.el('form'), route = this.select(candidates.map(model => ({value:model.id,label:model.label})),candidates[0]?.id); route.required = true;
    const note = this.el('textarea'); note.rows = 4; note.required = true; note.minLength = 20; note.maxLength = 2000;
    const error = this.el('p','form-error'), submit = this.el('button','button primary',this.english ? 'Run one access test' : 'Esegui una prova di accesso'); submit.type = 'submit'; submit.disabled = !route.options.length;
    form.append(this.field(this.t('Modello'),route),this.field(this.english ? 'How the restriction was resolved' : 'Come è stata risolta la restrizione',note),error,submit);body.append(form);
    form.addEventListener('submit',event=>{event.preventDefault();if(!form.reportValidity())return;void this.formAction(submit,error,async()=>{
      await this.api.request('POST',`/api/accounts/${encodeURIComponent(account.id)}/access-review`,{expectedIssueObservedAt:issue.observedAt,routeId:route.value,note:note.value});
      if (epoch !== this.identityEpoch || this.disposed) return;
      dialog.close();await this.refresh();this.toast(this.english ? 'Chat access verified. Tool verification is separate.' : 'Accesso chat verificato. La verifica degli strumenti resta separata.');
    });});
  }

  private async isolatedMissionsDialog(account: Account): Promise<void> {
    const epoch=this.identityEpoch, path=`/api/accounts/${encodeURIComponent(account.id)}/isolated-missions`;
    const {dialog,body}=this.modal(this.english?`Isolated missions · ${account.label}`:`Missioni isolate · ${account.label}`,this.english
      ? 'Authorize individual team operators to use this profile for missions. Only included quota is allowed. Credentials remain private; workspace tools and approvals stay under coordinator control. A new sign-in revokes these grants.'
      : 'Autorizza i singoli operatori del team a usare questo profilo nelle missioni. È consentita solo la quota inclusa. Le credenziali rimangono private; strumenti e approvazioni del workspace restano sotto il controllo del coordinator. Un nuovo accesso revoca queste autorizzazioni.');
    const loading=this.el('p','fine-print',this.t('Caricamento degli accessi…'));body.append(loading);
    let access:{eligible:Array<{id:string;name:string;role:string}>;userIds:string[];revision:number;eligibleNow:boolean;bindingCurrent:boolean};
    try {access=await this.api.request('GET',path);} catch(error) {if(dialog.isConnected){loading.className='form-error';loading.textContent=this.errorMessage(error);}return;}
    if(epoch!==this.identityEpoch || !dialog.isConnected)return;
    loading.remove();
    const form=this.el('form'),list=this.el('fieldset','choice-panel delegate-list');list.append(this.el('legend','',this.english?'Authorized operators':'Operatori autorizzati'));
    const selected=new Set(access.userIds.filter(id=>access.eligible.some(user=>user.id===id)));
    for(const user of access.eligible){const check=this.input('checkbox');check.checked=selected.has(user.id);check.disabled=!access.eligibleNow && !check.checked;
      check.addEventListener('change',()=>{if(check.checked)selected.add(user.id);else selected.delete(user.id);});
      const row = this.el('label', 'check-row');
      row.append(check, this.el('span', '', `${user.name} · ${this.roleLabels[user.role] ?? user.role}`));
      list.append(row);
    }
    if (!access.eligible.length) list.append(this.el('p', 'fine-print', this.t('Non ci sono altri utenti autorizzabili.')));
    if(!access.eligibleNow || !access.bindingCurrent) form.append(this.el('p','fine-print',this.english
      ? 'This profile needs verification before new grants. Existing selections can be cleared now.'
      : 'Il profilo deve essere verificato prima di concedere nuovi accessi. Puoi revocare subito gli accessi esistenti.'));
    const error=this.el('p','form-error');error.hidden=true;error.setAttribute('role','alert');
    const save=this.el('button','button primary',this.t('Salva accesso'));save.type='submit';
    const revoke=this.button(this.english?'Revoke all':'Revoca tutti',()=>{selected.clear();for(const check of list.querySelectorAll<HTMLInputElement>('input'))check.checked=false;},{className:'button subtle'});
    const actions = this.el('div','dialog-actions');
    actions.append(revoke,save);
    form.append(list,error,actions);body.append(form);
    form.addEventListener('submit',event=>{event.preventDefault();void this.formAction(save,error,async()=>{
      if(epoch!==this.identityEpoch)return;
      await this.api.request('POST',path,{userIds:[...selected],expectedRevision:access.revision});
      if(epoch!==this.identityEpoch || this.disposed)return;
      dialog.close();await this.refresh();
    });});
  }

  private async delegatesDialog(account: Account, native: boolean): Promise<void> {
    const { dialog, body } = this.modal(this.t`Accesso a ${account.label}`, this.t('Scegli quali identità possono usare la connessione. La gestione delle credenziali rimane al proprietario.'));
    const path = `/api/accounts/${encodeURIComponent(account.id)}/delegates`;
    const status = this.el('p', 'fine-print', this.t('Caricamento degli accessi…')); status.setAttribute('role', 'status'); body.append(status);
    let access: Delegates;
    try { access = await this.api.request<Delegates>('GET', path); }
    catch (error) { if (dialog.isConnected) { status.className = 'form-error'; status.textContent = this.errorMessage(error); } return; }
    if (!dialog.isConnected) return;
    status.remove();
    const form = this.el('form');
    const shared = this.input('checkbox'); shared.checked = !native && access.shared;
    if (!native) form.append(this.field(this.t('Accesso per tutti gli utenti abilitati del coordinator'), shared));
    const search = this.input('search', '', this.t('Cerca nome o ruolo')); search.setAttribute('aria-label', this.t('Cerca un utente da autorizzare'));
    search.className = 'delegate-search';
    const list = this.el('fieldset', 'choice-panel delegate-list'); list.append(this.el('legend', '', this.t('Persone autorizzate esplicitamente')));
    const selected = new Set(access.userIds.filter(id => access.eligible.some(user => user.id === id)));
    const options = access.eligible.map(user => {
      const check = this.input('checkbox'); check.checked = selected.has(user.id);
      const label = `${user.name} · ${this.roleLabels[user.role] ?? user.role}`;
      const row = this.el('label', 'check-row');
      row.append(check, this.el('span', '', label));
      list.append(row);
      check.addEventListener('change', () => { if (check.checked) selected.add(user.id); else selected.delete(user.id); });
      return { row, label };
    });
    search.addEventListener('input', () => { const query = search.value.trim().toLocaleLowerCase(); for (const option of options) option.row.hidden = !option.label.toLocaleLowerCase().includes(query); });
    if (!options.length) list.append(this.el('p', 'fine-print', this.t('Non ci sono altri utenti autorizzabili.')));
    const error = this.el('p', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert');
    const save = this.el('button', 'button primary full', this.t('Salva accesso')); save.type = 'submit';
    form.append(search, list, error, save); body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void this.formAction(save, error, async () => {
        await this.api.request('PUT', path, { userIds: [...selected], shared: shared.checked });
        dialog.close(); await this.refresh();
      });
    });
    search.focus();
  }

  private async usageDialog(): Promise<void> {
    if (!this.data || this.data.user.id === 'guest') return;
    const { user } = this.data, epoch = this.identityEpoch;
    const { dialog, body } = this.modal(this.t('Consumi'), this.t`Consumi di ${user.name}. Account indica la connessione usata.`, 'usage-dialog');
    const current = () => !this.disposed && dialog.isConnected && dialog.open && epoch === this.identityEpoch && user.id === this.data?.user.id;
    const toolbar = this.el('div', 'usage-toolbar'), updated = this.el('time', 'usage-updated');
    const status = this.el('p', 'fine-print'), content = this.el('div', 'usage-content');
    status.setAttribute('role', 'status');
    updated.setAttribute('aria-live', 'polite');
    const load = async () => {
      if (!current()) return;
      status.className = 'fine-print';
      status.textContent = this.t('Caricamento consumi…');
      try {
        const report = await this.api.request<UsageReport>('GET', '/api/usage');
        if (!current()) return;
        // A cookie can change in another tab before the regular account refresh.
        if (report.actorId !== undefined && report.actorId !== user.id) {
          this.beginStartup();
          this.clearPrivateView();
          await this.refresh(true);
          return;
        }
        const stamp = report.generatedAt ?? new Date().toISOString();
        const local = new Date(stamp).toLocaleString(this.document.documentElement.lang, { dateStyle: 'short', timeStyle: 'medium' });
        renderUsage(content, report, { ...this.viewControls(), table: this.table.bind(this),
          accountLabel: id => this.account(id)?.label, routeLabel: id => this.route(id)?.label });
        updated.dateTime = stamp;
        updated.textContent = report.generatedAt ? this.t`Dati aggiornati al ${local}` : this.t`Dati ricevuti il ${local}`;
        status.textContent = '';
      } catch (error) {
        if (!current()) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) { this.requireLogin(); return; }
        status.className = 'form-error';
        status.textContent = this.errorMessage(error);
      }
    };
    const refresh = this.button(this.t('Aggiorna consumi'), load, { className: 'button subtle usage-refresh', icon: 'refresh' });
    toolbar.append(updated, refresh);
    body.append(toolbar, status, content);
    await this.perform(refresh, load);
  }

  private accountRoutingDialog(): void {
    const { body } = this.modal(this.t('Quote e priorità'), this.english
      ? 'Compare reported quotas and routing rules by model.' : 'Confronta quote e regole di routing per modello.', 'account-routing-dialog');
    renderAccountRoutingSettings(body, this.api, () => this.data!, () => this.refresh(), this.english ? 'en' : 'it');
  }

  private quotaElement(account: Account): HTMLElement {
    const element = this.el('div', 'quota-meter'); const quota = account.quota;
    if (!quota) { element.append(this.el('p', 'fine-print', this.t('Quota: non comunicata dal provider'))); return element; }
    for (const window of quota.windows ?? []) {
      const observedAt = window.observedAt ?? quota.observedAt;
      const expired = window.resetAt && Date.parse(window.resetAt) <= Date.now();
      const remaining = expired || window.usedPercent === undefined ? undefined : Math.max(0, 100 - window.usedPercent);
      const label = this.el('div', 'meter-label');
      label.append(this.el('span', '', quotaWindowLabel(window, this.english ? 'en' : 'it')),
        this.el('span', 'mono', remaining === undefined ? this.t('Quota ignota') : this.t`${this.value(remaining, '%')} disponibile`));
      element.append(label, this.progress(remaining));
      if (window.resetAt) {
        const reset = this.el('p', 'fine-print', `Reset ${this.dateTime(window.resetAt)}`);
        reset.title = this.t`Osservata ${this.relativeTime(observedAt)}`;
        element.append(reset);
      }
    }
    if (quota.remainingRequests !== undefined) element.append(this.el('p', 'fine-print', this.t`${this.formatNumber(quota.remainingRequests)} richieste residue`));
    if (quota.remainingTokens !== undefined) element.append(this.el('p', 'fine-print', this.t`${this.formatNumber(quota.remainingTokens)} token residui`));
    if (quota.cooldownUntil) element.append(this.el('p', 'fine-print', this.t`Nuovo tentativo ${this.relativeTime(quota.cooldownUntil)}`));
    const stale = Date.now() - new Date(quota.observedAt).getTime() > 300_000;
    element.append(this.el('p', 'fine-print', this.t`Osservata ${this.relativeTime(quota.observedAt)}${stale ? this.t(' · dato non recente') : ''}`)); return element;
  }

  private renderReleases(view: HTMLElement): void {
    const project = this.project;
    if (!project) { this.projectRequired(view); return; }
    const page = this.projectPage(view, this.t('Consegne e rilasci'), this.serverConversationMode()
      ? this.t('Risultati, verifiche e rilasci delle missioni di questa chat.')
      : this.english
      ? 'Review mission results, verification evidence and releases.'
      : 'Consulta i risultati delle missioni, le evidenze di verifica e i rilasci.');
    const list = this.el('section', 'project-section project-release-list');
    list.setAttribute('aria-label', this.t('Consegne e rilasci'));
    const runs = this.data!.runs.filter(item => this.belongsToWork(item) && item.mode === 'mission').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const run of runs) {
      const card = this.el('article', 'release-card');
      const heading = this.el('div', 'project-record-heading');
      const copy = this.el('div', 'project-heading-copy');
      const verification = run.releasedAt ? this.t`Rilascio registrato ${this.relativeTime(run.releasedAt)}` : run.verificationPassed
        ? this.t('Verifica superata') : (this.english ? 'Verification pending' : 'Verifica da completare');
      copy.append(this.el('h2', '', this.runConversationTitle(run)), this.el('p', 'fine-print', verification));
      heading.append(copy, this.pill(run.status)); card.append(heading);
      if (run.summary || run.error) card.append(this.el('p', 'release-goal', run.summary ?? run.error));
      const evidence = this.data!.evidence.filter(item => item.runId === run.id);
      if (evidence.length) {
        const disclosure = this.projectDisclosure('release-' + run.id, this.english ? `Evidence · ${evidence.length}` : `Evidenze · ${evidence.length}`);
        const evidenceList = this.el('div', 'release-evidence');
        for (const item of evidence) {
          const element = this.el('article', 'evidence-item');
          const title = this.el('div', 'row');
          title.append(this.el('i', `status-dot ${item.ok ? 'good' : 'error'}`), this.el('strong', '', item.title));
          element.append(title, this.el('p', '', `${item.kind} · ${this.relativeTime(item.createdAt)}`),
            this.button(this.t('Leggi risultato'), () => this.textDialog(item.title, item.output), { className: 'text-button' }));
          evidenceList.append(element);
        }
        disclosure.append(evidenceList);
        card.append(disclosure);
      } else {
        card.append(this.el('p', 'fine-print', this.english ? 'No evidence recorded.' : 'Nessuna evidenza registrata.'));
      }
      this.renderWorktree(card, run);
      const actions = this.el('div', 'project-heading-actions project-release-actions'); actions.append(this.button(this.t('Apri missione'), () => this.openRun(run, 'journey'), { icon: 'arrow', className: 'button small' }));
      if (run.status === 'awaiting_release') actions.append(this.button(this.t('Esamina e rilascia'), () => this.releaseDialog(run), { icon: 'rocket', className: 'button small primary', disabled: !this.operator || !run.verificationPassed || !!run.worktree && run.worktree.state !== 'promoted' }));
      card.append(actions); list.append(card);
    }
    if (!runs.length) list.append(this.el('p', 'empty', this.serverConversationMode() ? this.t('Nessuna missione in questa chat.') : this.t('Le missioni del progetto compariranno qui con i risultati e le verifiche.')));
    page.append(list, this.info(project.deploymentRecipeId ? this.t`Ricetta di rilascio configurata: ${project.deploymentRecipeId}. Il rilascio richiede verifiche riuscite e un’autorizzazione esplicita.` : this.t('Nessuna ricetta di rilascio configurata per questo progetto. Puoi preparare e verificare il lavoro; l’operatore deve definire un percorso di deploy e controllo dell’esito.')));
  }

  private table(headers: string[], rows: string[][]): HTMLElement { const wrapper = this.el('div', 'table-wrap'); wrapper.tabIndex = 0; wrapper.setAttribute('role','region'); wrapper.setAttribute('aria-label',headers.join(' · ')); const table = this.el('table', 'data-table'); const thead = this.el('thead'); const header = this.el('tr'); for (const text of headers) header.append(this.el('th', '', text)); thead.append(header); const tbody = this.el('tbody'); for (const values of rows) { const row = this.el('tr'); for (const text of values) row.append(this.el('td', '', text)); tbody.append(row); } if (!rows.length) { const row = this.el('tr'); const cell = this.el('td', 'empty', this.t('Nessun dato disponibile.')); cell.colSpan = headers.length; row.append(cell); tbody.append(row); } table.append(thead, tbody); wrapper.append(table); return wrapper; }
  private info(text: string): HTMLElement { const info = this.el('div', 'info-card'); info.append(this.icon('info'), this.el('p', '', text)); return info; }

  private modal(title: string, description = '', className = ''): { dialog: HTMLDialogElement; body: HTMLElement } {
    return openDialog(this.root, { title, description, className, closeLabel: this.t('Chiudi') });
  }

  private recordDetails(title: string, description: string, fields: readonly (readonly [string, string | HTMLElement, string?, IconName?])[], note?: string): HTMLDialogElement {
    const { dialog, body } = this.modal(title, description, 'record-details-dialog');
    const list = this.el('dl', 'record-details-list');
    for (const [label, value, className, icon] of fields) {
      const term = this.el('dt', '', label);
      if (icon) term.prepend(this.icon(icon));
      const detail = this.el('dd', className);
      detail.append(value);
      list.append(term, detail);
    }
    body.append(list);
    if (note) body.append(this.el('p', 'record-details-note', note));
    return dialog;
  }

  private requireLogin(expired=true): void {
    if(expired && this.data && this.canWrite && !this.sending) {
      this.saveDraft();
      this.interruptedDrafts={user:this.data.user.id,endpoint:this.host?.endpoint,drafts:new Map(
        [...this.drafts].filter(([key,draft])=>(draft.text || draft.attachmentIds.length) && this.draftSync?.unsaved(key)))};
    } else this.interruptedDrafts=undefined;
    if (this.data) this.clearPrivateView();
    this.finishStartup(false);
    this.showLogin();
  }

  private showLogin(): void {
    if (this.loginDialog?.isConnected) return;
    this.subscription?.(); this.subscription = undefined;
    const title = this.t('Accedi alla Control Room');
    const { dialog, body } = this.modal(title, '', 'login-dialog'); this.loginDialog = dialog;
    const logo = this.el('div', 'login-symbol product-logo');
    logo.setAttribute('aria-hidden', 'true');
    dialog.querySelector('.dialog-header')?.remove();
    const language = this.button(this.english ? 'IT' : 'EN', () => this.toggleLanguage(), { className: 'button subtle login-language', title: this.english ? 'Passa all’italiano' : 'Switch to English' });
    body.append(language, logo, this.el('div', 'eyebrow', 'YED1Z'), this.el('h1', '', title));
    dialog.setAttribute('closedby', 'none');
    dialog.addEventListener('cancel', event => event.preventDefault());
    if (this.api.native) {
      body.append(this.el('p', 'fine-print', this.t('Usa la tua chiave personale. VS Code la ricorderà per i prossimi accessi.')), this.editorSignIn());
      return;
    }
    const form = this.el('form'); const token = this.input('password', '', this.t('Chiave personale del gateway')); token.autocomplete = 'off'; token.required = true;
    const submit = this.el('button', 'button primary full', this.t('Accedi')); submit.type = 'submit';
    const error = this.el('p', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert'); form.append(this.field(this.t('Chiave di accesso'), token), error, submit); body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (submit.disabled) return;
      const secret = token.value; token.value = ''; error.hidden = true; submit.disabled = language.disabled = true;
      void this.api.request<{ user: Bootstrap['user'] }>('POST', '/api/login', { token: secret }).then(async ({ user }) => {
        this.beginStartup(); await this.refresh(true, user.id);
      }).catch(reason => {
        error.textContent = this.errorMessage(reason); error.hidden = false;
        if (dialog.open) token.focus();
      }).finally(() => { submit.disabled = language.disabled = false; });
    });
    if (this.win.isSecureContext && this.win.navigator.credentials && 'PublicKeyCredential' in this.win) {
      void this.api.request<{passkeys?:boolean}>('GET','/api/health').then(status=>{
        if (!status.passkeys || !dialog.open) return;
        const code = this.input('password','',this.english?'Invitation code':'Codice invito');
        code.autocomplete = 'off';
        const start = async (register:boolean) => {
          if (submit.disabled) return;
          if (register && (!token.value || !code.value)) {
            error.textContent = this.english?'Enter your personal key and invitation code.':'Inserisci la chiave personale e il codice invito.';
            error.hidden = false;
            return;
          }
          const secret = token.value, invite = code.value;
          token.value = code.value = '';
          submit.disabled = language.disabled = access.disabled = enroll.disabled = true;
          error.hidden = true;
          try {
            const {user} = await passkeyLogin(this.api,this.win.navigator.credentials,register?secret:undefined,register?invite:undefined);
            this.beginStartup(); await this.refresh(true,user.id);
          } catch {
            error.textContent = this.english?'Passkey unavailable or cancelled. Try again.':'Passkey non disponibile o operazione annullata. Riprova.';
            error.hidden = false;
          } finally {
            submit.disabled = language.disabled = access.disabled = enroll.disabled = false;
          }
        };
        const access = this.button(this.english?'Sign in with passkey':'Accedi con passkey',()=>void start(false),{className:'button full'});
        const enroll = this.button(this.english?'Register passkey':'Registra passkey',()=>void start(true),{className:'button full'});
        const details = this.el('details');
        details.append(this.el('summary','',this.english?'Add a passkey':'Aggiungi una passkey'),
          this.field(this.english?'Invitation code':'Codice invito',code),enroll);
        body.append(access,details);
      }).catch(()=>{ /* Legacy gateways keep the existing sign-in flow. */ });
    }
    token.focus();
  }

  private clearPrivateView(): void {
    this.liveInference.bind();
    this.media.watch();
    this.mediaChoice = undefined;
    if (this.choosingHome && this.projectId) this.win.history.replaceState(this.win.history.state, '', '#view=home');
    this.preparation.reset();
    this.clearDesktopGit();
    this.workbench.clear();
    this.q('#shell').classList.remove('sidebar-open', 'team-open');
    this.panelTriggers = {};
    for (const details of this.root.querySelectorAll<HTMLDetailsElement>('.wb-menu[open]')) details.open = false;
    this.renderBranchOrigin();
    this.clearTeamJourney();
    this.conversationHistory.clear();
    this.savedWorkspaceSelections.clear();
    this.teamProfileView = undefined; this.taskMailboxes.clear(); this.runAccess.clear(); this.runAccessLoading.clear(); this.activityOpenRuns.clear();
    this.conversationPages.clear(); this.projectSelections.clear(); clearTimeout(this.threadSearchTimer); this.conversationPagingAvailable = true;
    this.conversationScope = 'mine';
    this.historyArchived = false;
    this.gitIdentity.update(undefined);
    this.modelQuota.select();
    clearTimeout(this.approvalExpiry); this.approvalList=undefined;
    this.approvalAlerts.update(undefined,[],false);
    this.q('#approval-inbox').hidden=true; this.q('#approval-inbox').replaceChildren();
    this.homeServerId = ''; this.desktopChoice = undefined; this.identityEpoch++; this.messageHistory.clear(); this.transcript = undefined; this.liveAnswers.clear(); this.deliveryState = undefined; this.renderedMessages.clear(); this.pendingReply = undefined; this.threadOpening = false;
    this.editorLookup = undefined;
    this.remoteRootChoice = undefined;
    this.remoteBinding = undefined;
    this.settingsPanel = undefined; this.editorPanel = undefined; this.viewTrail = [];
    this.homePhase = 'project';
    this.personalView = undefined;
    this.draftSync?.dispose(); this.draftSync = undefined; this.remotePosition = undefined;
    if (this.draftTimer) { clearTimeout(this.draftTimer); this.draftTimer = undefined; }
    this.subscription?.(); this.subscription = undefined;
    if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = undefined; }
    this.clearSelectionRequest();
    this.outgoing = undefined;
    this.cancelRecovery();
    this.refreshFailures = 0;
    this.loading = undefined; this.data = undefined; this.serverNameCache = undefined; this.connected = undefined; this.sending = false; this.creatingConversation = false;
    this.projectId = ''; this.conversationId = ''; this.runId = ''; this.taskId = ''; this.routeId = ''; this.shortcutProvider = ''; this.shortcutModel = ''; this.renderedConversationId = '';
    this.view = 'control'; this.events = []; this.restoreAttachments([]); this.attachmentRenderKey = ''; this.concurrentUploads.clear(); this.journeyEventId = undefined;
    this.journal.clear(); this.journalLoading.clear(); this.journalErrors.clear();
    this.historyLoading = false; this.historicRuns.clear(); this.historicEvidence.clear(); this.evidencePages.clear(); this.historyCursor = undefined;
    this.threadLimit=24; this.taskProgress.clear(); this.telemetryHistory.clear(); this.drafts.clear(); this.draftEfforts.clear(); this.routingOverrides.clear(); this.nextRouting.clear();
    this.searchResults = undefined; this.searchQuery = ''; this.journeyQuery = ''; this.accountSearch = ''; this.expandedAccountDetails.clear(); this.catalogQuery = ''; this.catalogFamily = ''; this.catalogKind = ''; this.workspacePanel = undefined; this.serversPage = undefined; this.manualKey = ''; this.manualTopic = ''; this.discovering.clear(); this.roleEdits.clear(); this.agentRunFilter='recent'; this.missionLimit=6;
    this.autonomy = { maxIterations: DEFAULT_REVIEW_CYCLES, maxParallel: 3 }; this.nextApproval = undefined;
    this.temporaryApprovals.clear();
    clearTimeout(this.accessWatch?.timer); this.accessWatch=undefined; this.changingAccess.clear();
    this.q('#full-access-status').hidden=true;
    this.nextWorkspaceIsolation = undefined; this.nextBackground = undefined; this.customParallel = false;
    this.root.querySelectorAll('dialog').forEach(dialog => dialog.close()); this.loginDialog = undefined;
    this.closeWorkingFolderPicker();
    this.homeHistory?.clear(); this.homeHistory = undefined; this.homeKey = '';
    for (const id of ['history', 'messages', 'team-body', 'page-view', 'task-detail', 'attachments-preview', 'activity-strip', 'composer-next', 'native-start']) this.q(`#${id}`).replaceChildren();
    this.renderWorkingFolderTrigger();
    this.q('#manage-workspace').hidden = true;
    this.composerBlockerKey = '';
    this.changingTurns.clear();
    this.q<HTMLTextAreaElement>('#message-input').value = '';
    this.q<HTMLInputElement>('#history-search').value = '';
    this.q('.conversation').setAttribute('aria-label', this.t('Conversazione'));
    this.clearBanner(false); this.q('#task-detail').hidden = true;
    this.dismissedDeliveryNotices.clear();
    this.q('#toasts').replaceChildren(); this.renderConnection(); this.updateComposer(); this.syncView();
  }

  private async logout(): Promise<void> {
    try { await this.api.request('POST', '/api/logout', {}); this.requireLogin(false); }
    catch (error) { this.showBanner(this.errorMessage(error), true); }
  }

  private serverChoices(): ServerChoice[] {
    const servers: ServerChoice[] = activeRegistrationChoices(this.data?.registeredServers ?? []).map(({registration, ...root}) => ({
      ...root, status:this.t(root.rootRestricted ? 'Cartella iniziale riservata' : root.canBrowse ? 'Sola lettura' : registration.state === 'pending' ? 'In attesa di configurazione' : 'Accesso ai file riservato')
    }));
    if (this.api.native && this.host?.localServerRoot && !this.host.remoteName && this.host.trusted)
      servers.unshift({id:'desktop',machineKey:'device:desktop',label:[this.t('Questo PC'),this.host.machine].filter(Boolean).join(' · '),
        path:this.host.localUserHome ?? this.host.localServerRoot,home:true,canBrowse:true,canBind:this.operator,status:this.t('Sola lettura')});
    return servers;
  }

  private serverConversationMode(): boolean { return this.data?.workbenchFeatures?.serverConversations === true; }

  private get historyDevice(): string | undefined {
    const host = this.host;
    return this.api.native && host?.trusted && !host.remoteName && host.localServerRoot ? host.localDevice : undefined;
  }

  private archiveServer(project?: Project): string | undefined {
    if (!project || !this.data || !this.serverConversationMode()) return;
    return archivedProjectServer(project,this.data.registeredServers ?? [],this.historyDevice,this.data.editorArchiveDevices?.[project.id]);
  }

  private hasMachineArchive(serverId: string): boolean {
    if (!serverId || !this.data) return false;
    const entry = this.serverEntry(serverId), data = this.data;
    return !!entry?.canOpen && data.projects.some(project => entry.ids.includes(this.archiveServer(project) ?? '') &&
      ((data.chatArchive?.totals[project.id] ?? 0) > 0 || data.conversations.some(chat => chat.projectId === project.id)));
  }

  private serverIdForProject(project?: Project): string {
    if (!project) return '';
    const registration = this.linkedServer(project);
    if (registration?.canBrowse && registration.state !== 'archived') return registration.id;
    if (!project.serverId && !project.targetId && this.historyDevice && project.editorFolder?.device === this.historyDevice) return 'desktop';
    return this.archiveServer(project) ?? '';
  }

  private serverIdForConversation(conversation?: Conversation): string {
    if (!conversation) return '';
    const id = conversation.serverId ?? conversation.serverScope?.serverId;
    const project = this.data?.projects.find(project => project.id === conversation.projectId);
    if (!id) return this.serverIdForProject(project);
    if (this.data?.registeredServers?.some(server => server.id === id && server.canBrowse && server.state !== 'archived')) return id;
    return project?.serverId === id ? this.archiveServer(project) ?? '' : '';
  }

  private serverEntries(): ServerEntry[] {
    return this.serverGroups().map(group => {
      const first = group.preferred;
      return {id:first.id,key:group.key,label:group.label,path:first.path,ids:group.roots.map(root => root.id),
        canOpen:first.canBrowse,canCreate:this.canWrite && first.canBind && !first.rootRestricted,rootRestricted:first.rootRestricted,
        status:first.canBind && !first.rootRestricted ? undefined : first.status};
    });
  }

  private activeServerEntry(entries = this.serverEntries()): ServerEntry | undefined {
    const id = this.threadServerId || this.homeServerId;
    return this.serverEntry(id,entries);
  }

  private serverEntry(id: string, entries = this.serverEntries()): ServerEntry | undefined {
    const entry = entries.find(entry => entry.ids.includes(id));
    if (!entry || entry.id === id) return entry;
    const registration = this.data?.registeredServers?.find(server => server.id === id);
    if (!registration || registration.state === 'archived') return;
    const restricted = registration.rootAccess === 'restricted';
    return {...entry,id,path:restricted ? undefined : registration.defaultPath ?? registration.rootPath,rootRestricted:restricted,
      status:restricted ? this.t('Cartella iniziale riservata') : undefined,canOpen:registration.canBrowse,canCreate:this.canWrite && registration.canBind && !restricted};
  }

  private selectHomeServer(serverId: string, writeHash = true, archived = false): void {
    const entry = this.serverEntry(serverId);
    if (!entry?.canOpen) { this.openHome(writeHash); return; }
    if (serverId !== this.threadServerId) {
      for (const key of this.conversationPages.keys()) {
        if (key.startsWith('server:' + serverId + '\0')) this.conversationPages.delete(key);
      }
      this.workspacePanel?.desktopGit?.dispose();
      this.workspacePanel = undefined;
    }
    if (!this.choosingHome) {
      this.projectSelections.set(this.projectId,{conversationId:this.conversationId,runId:this.runId,taskId:this.taskId});
      this.saveDraft();
    }
    this.closeWorkingFolderPicker(); this.clearTeamJourney(); this.leaveModelShortcut();
    this.viewTrail = [];
    this.homeServerId = serverId; this.homePhase = 'conversation';
    this.historyArchived = archived && this.hasMachineArchive(serverId);
    this.projectId = ''; this.chooseConversation(); this.conversationScope = 'mine';
    this.searchQuery = ''; this.searchResults = undefined;
    clearTimeout(this.threadSearchTimer);
    for (const search of this.root.querySelectorAll<HTMLInputElement>('#home-history-search,#history-search')) search.value = '';
    this.restoreDraft(false); this.setView('control',false,false); this.render();
    if (writeHash) this.win.history.replaceState(this.win.history.state,'','#' + new URLSearchParams({view:'home',server:serverId}));
    this.q('#native-start-title').focus({preventScroll:true});
  }

  /** Group a verified Remote SSH host in the directory only. Keep its original
   * registration for conversations, folder grants, files and terminal sessions. */
  private thisPcEntry(entries: ServerEntry[]): ServerEntry | undefined {
    const desktop = entries.find(entry => entry.id === 'desktop');
    if (desktop) return desktop;
    if (!this.api.native || !this.data || this.host?.remoteName !== 'ssh-remote') return;
    const matches = new Set<string>();
    for (const server of this.data.registeredServers ?? []) {
      if (editorOwnsServer(this.host,this.data,server)) matches.add(server.id);
    }
    const groups = entries.filter(entry => entry.canOpen && entry.ids.some(id => matches.has(id)));
    if (groups.length === 1) return groups[0];
  }

  /** Offer the editor folder only within the selected registration. The host
   * and the runner compare live proofs before saving the chat. */
  private remoteEditorFolder(server: ServerEntry) {
    const path = this.editorHostFolder()?.path;
    if (!this.api.native || this.host?.remoteName !== 'ssh-remote' || !this.host.trusted || !this.host.workspaceHost ||
        !this.host.editorMachineIdentity || !server.canCreate || !server.path || !path || path === server.path ||
        !path.startsWith(server.path === '/' ? '/' : server.path + '/')) return;
    const registration = this.data?.registeredServers?.find(item=>item.id === server.id);
    if (!registration?.targetId || registration.state === 'unavailable' || registration.state === 'pending') return;
    const explicit = this.remoteBinding?.serverId === server.id && this.remoteBinding.targetId === registration.targetId &&
      this.remoteBinding.path === path;
    if (!explicit && !this.thisPcEntry(this.serverEntries())?.ids.includes(server.id)) return;
    const key = JSON.stringify([this.identityEpoch,server.id,path]);
    return {path,key,useRoot:this.remoteRootChoice === key};
  }

  private desktopSection(pc: ServerEntry, heading?: HTMLElement): HTMLElement {
    const section = this.el('section','desktop-directory');
    const title = heading ?? this.el('div','server-directory-heading');
    if (!heading) title.append(this.el('h2','',this.t('Questo PC')));
    section.append(title,this.serverDirectory([pc],true));
    return section;
  }

  private async restoreDesktopWorkspace(): Promise<void> {
    const host = this.host, epoch = this.identityEpoch;
    if (!host?.localDevice || !host.trusted || host.remoteName || !this.serverConversationMode() ||
        !this.api.chooseDesktopWorkspace || this.desktopChoice) return;
    const choice = await this.api.chooseDesktopWorkspace('restore').catch(()=>undefined);
    if (!choice || this.disposed || epoch !== this.identityEpoch || this.desktopChoice ||
        !this.host?.trusted || this.host.remoteName || host.endpoint !== this.host.endpoint ||
        host.localDevice !== this.host.localDevice || host.localUserHome !== this.host.localUserHome ||
        host.localServerRoot !== this.host.localServerRoot) return;
    this.desktopChoice = choice;
    this.renderHome(); this.workingFolderPickerRender?.();
    if (this.view === 'workspace' && this.choosingHome) this.renderPage();
    this.updateWorkbench();
  }

  private enterDesktop(): void {
    if (this.desktopChoice) this.selectHomeServer('desktop');
    else this.desktopWorkspaceDialog();
  }

  private desktopWorkspaceDialog(create = false): void {
    const host = this.host, epoch = this.identityEpoch;
    if (!host?.localUserHome || !this.api.chooseDesktopWorkspace || !this.serverEntry('desktop')?.canOpen) {
      this.toast(this.english ? 'Update YED1Z and open a trusted local VS Code window.' :
        'Aggiorna YED1Z e apri una finestra locale attendibile di VS Code.',true);
      return;
    }
    this.closeWorkingFolderPicker();
    const { dialog, body } = this.modal(this.english ? 'Choose a working folder' : 'Scegli la cartella di lavoro',
      '', 'chat-folder-dialog desktop-workspace-dialog');
    const error = this.el('p','form-error'); error.hidden = true;
    const actions = this.el('div','desktop-folder-actions');
    const addAction = (action: 'home' | 'choose', label: string) => {
      const button = this.button(label,() => this.formAction(button,error,async () => {
        actions.inert = true;
        try {
          const choice = await this.api.chooseDesktopWorkspace!(action);
          if (!choice || !dialog.open || this.disposed || epoch !== this.identityEpoch || host.localDevice !== this.host?.localDevice) return;
          this.desktopChoice = choice;
          dialog.close();
          this.selectHomeServer('desktop');
          if (create) await this.newConversation();
        } finally { actions.inert = false; }
      }),{className:action === 'choose' ? 'button primary' : 'button subtle',icon:action === 'choose' ? 'folder' : 'home'});
      button.dataset.desktopAction = action;
      actions.append(button);
    };
    addAction('home',this.english ? 'Use this folder' : 'Usa questa cartella');
    addAction('choose',this.english ? 'Choose folder…' : 'Scegli cartella…');
    body.append(this.folderLocation(host.machine || this.t('Questo PC'),host.localUserHome,this.english ? 'Home folder' : 'Cartella utente'),
      this.el('p','fine-print',this.english ? 'VS Code remembers this folder on this computer for new conversations. Existing chats keep their folders.' :
        'VS Code ricorda la cartella su questo PC per le nuove conversazioni. Le chat esistenti mantengono la loro cartella.'),
      actions,error);
  }

  private serverDirectory(entries: ServerEntry[], thisPc = false): HTMLElement {
    const list = this.el('ul','server-directory-list'), active = this.activeServerEntry(entries);
    for (const entry of entries) {
      const local = entry.id === 'desktop';
      const row = this.el('li'), open = this.button('',() => local ? this.enterDesktop() : this.selectHomeServer(entry.id),{className:'button server-directory-entry'});
      if (local && !this.desktopChoice) open.setAttribute('aria-haspopup','dialog');
      open.dataset.startServer = entry.id; open.dataset.machineKey = entry.key;
      open.disabled = !entry.canOpen;
      if (entry.key === active?.key) open.setAttribute('aria-current','true');
      const identity = this.el('span','server-group-identity');
      identity.append(this.el('strong','server-entry-name',local && this.host?.machine ? this.host.machine : entry.label));
      const directory = local ? this.desktopChoice?.path ?? entry.path : entry.path;
      if (directory) {
        const path = this.el('code','server-root-path',directory); path.title = directory; identity.append(path);
      }
      if (entry.status) identity.append(this.el('span','fine-print',entry.status));
      open.append(this.icon(thisPc ? 'remote' : 'server'),identity);
      if (entry.canOpen) open.append(this.icon('chevron'));
      row.append(open); list.append(row);
    }
    return list;
  }

  private serverGroups() {
    return groupServerChoices(this.serverChoices(), this.document.documentElement.lang);
  }

  private createServerProject(serverId?: string): void {
    if (!this.data || !this.canWrite) return;
    const machines = this.serverGroups().map(machine => ({...machine,roots:machine.roots.filter(root => root.canBind)})).filter(machine => machine.roots.length);
    const fixed = serverId ? machines.find(machine => machine.roots.some(root => root.id === serverId)) : undefined;
    const {dialog,body} = this.modal(this.t('Nuovo progetto'),undefined,'project-create-dialog');
    if (serverId && !fixed) { body.append(this.el('p','form-error',this.t('Il server selezionato non è disponibile.'))); return; }
    if (!machines.length) {
      body.append(this.el('p','fine-print',this.t('Nessun server con accesso allo sviluppo. Puoi creare un progetto solo chat.')));
      if (this.operator) body.append(this.button(this.t('Gestisci server'),()=>{ dialog.close(); this.setView('servers'); },{className:'button'}));
    }
    const server = this.select([{value:'',label:this.t('Scegli un server')},...machines.map(machine=>({value:machine.key,label:machine.label}))],
      fixed?.key ?? (machines.length === 1 ? machines[0]!.key : ''));
    server.required = true; server.disabled = !!fixed;
    const roots = this.select([]), rootField = this.field(this.t('Radice di partenza'),roots);
    const form = this.el('form','project-create-form'), name = this.input('text','');
    name.required=true; name.maxLength=120; name.name='name';
    const visibility = this.projectVisibilityField(), location = this.el('code','server-root-path');
    const error=this.el('p','form-error'); error.hidden=true;
    let alternatePath: string | undefined;
    const destination = () => machines.find(machine => machine.key === server.value)?.roots.find(root => root.id === roots.value);
    const submit=this.el('button','button primary full',this.t(machines.length ? 'Crea progetto' : 'Crea progetto solo chat')); submit.type='submit';
    const alternate=this.button(this.t('Scegli una sottocartella'),()=>{
      const item=destination();
      if (!item?.path) return;
      return this.workbench.openFolderPicker({serverId:item.id,chatRoot:item.path,initialPath:alternatePath ?? item.path,
        onSelect:selected=>{ if (destination()?.id===item.id && selected.serverId===item.id) { alternatePath=selected.path; location.textContent=selected.path; location.hidden=false; } }});
    },{className:'button subtle',icon:'folder'});
    const syncRoot = () => {
      const item=destination();
      alternatePath=undefined; alternate.hidden=true; location.textContent=item?.path ?? '';
      location.hidden=!item?.path || !rootField.hidden; error.hidden=true;
      if (item?.id==='desktop') visibility.value='private';
      visibility.disabled=item?.id==='desktop'; submit.disabled=!!machines.length && !item;
    };
    const syncMachine = (initial?:string) => {
      const options = machines.find(machine=>machine.key===server.value)?.roots ?? [];
      roots.replaceChildren(...options.map(item => {
        const text = item.path ?? item.label;
        const duplicate = options.some(other => other.id !== item.id && (other.path ?? other.label) === text);
        const option=this.el('option','',duplicate ? text+' · '+item.id : text); option.value=item.id; return option;
      }));
      roots.value = options.find(item => item.id === initial)?.id ?? options[0]?.id ?? '';
      rootField.hidden=options.length<2; syncRoot();
    };
    server.addEventListener('change',()=>syncMachine()); roots.addEventListener('change',syncRoot); syncMachine(serverId);
    const fields=this.el('div','project-create-fields'), basics=this.el('div','project-create-basics'), actions=this.el('div','project-create-actions');
    if (machines.length) fields.append(this.field(this.t('Server'),server),rootField,location);
    basics.append(this.field(this.t('Nome del progetto'),name),this.field(this.t('Visibilità'),visibility));
    fields.append(basics,error,alternate); actions.append(submit); form.append(fields,actions); body.append(form);
    const epoch=this.identityEpoch;
    form.addEventListener('submit',event=>{event.preventDefault(); if (!name.value.trim()) { name.focus(); return; }
      void this.formAction(submit,error,async()=>{
        const item=destination();
        if (machines.length && (!item || !this.serverChoices().some(root=>root.canBind && root.id===item.id && root.machineKey===server.value)))
          throw new Error(this.t('Il server selezionato non è disponibile.'));
        const saved=await this.api.request<Project>('POST','/api/projects',{name:name.value.trim(),visibility:visibility.value,
          ...(item?.id==='desktop' ? {editorDeviceRoot:true} : item ? {serverId:item.id,...(alternatePath ? {serverPath:alternatePath} : {})} : {})}).catch(reason=>{
            if (reason instanceof ApiError && reason.code==='WORKSPACE_OVERLAP' && destination()?.id===item?.id && item?.id!=='desktop') alternate.hidden=false;
            throw reason;
          });
        await this.loading; await this.refresh();
        if (epoch===this.identityEpoch && dialog.open) { dialog.close(); this.selectProject(saved.id,true); }
      });
    });
    if (machines.length && !server.value) server.focus(); else name.focus();
  }

  private projectDialog(project?: Project, focus?: 'execution', suggestedTarget?: string): void {
    if (this.serverConversationMode()) { if (project && focus === 'execution') this.goToView('workspace'); else this.openHome(); return; }
    if (!project && this.data?.registeredServers) {
      const requested = suggestedTarget && (this.data.registeredServers.find(server=>server.id==='configured:'+suggestedTarget) ??
        this.data.registeredServers.find(server=>server.targetId===suggestedTarget))?.id;
      if (suggestedTarget && !requested) { this.toast(this.t('Il server selezionato non è disponibile.'),true); return; }
      this.createServerProject(requested); return;
    }
    if (!this.data || !this.canWrite) return;
    const { dialog, body } = this.modal(project ? this.t('Impostazioni del progetto') : this.t('Nuovo progetto'),
      project?.name ?? '', project ? '' : 'project-create-dialog');
    const dialogEpoch=this.identityEpoch, dialogProjectId=this.projectId;
    const form = this.el('form', project ? '' : 'project-create-form');
    const fields = project ? form : this.el('div', 'project-create-fields');
    const basics = project ? form : this.el('div', 'project-create-basics');
    const settings = project ? form : this.el('div', 'project-create-section');
    const name = this.input('text', project?.name ?? '', this.t('Per esempio: AIR3, Portale clienti, Nuova API')); name.required = true; name.maxLength = 100;
    const description = this.el('textarea'); description.value = project?.description ?? ''; description.rows = 3; description.placeholder = this.t('Scopo, convenzioni e criteri di riuscita del progetto');
    const primaryModels = this.data.models.filter(item => this.usableRoute(item) && !this.provider(item.providerId)?.claudeSubscription);
    const options = [{ value: '', label: this.t('Scegli al primo messaggio') }, ...this.groupedOptions(primaryModels,project?.routes.primary)];
    const primary = this.select(options, project?.routes.primary ?? this.routeId);
    basics.append(this.field(this.t('Nome in YED1Z'), name));
    const visibility = !project && this.data.projectVisibility ? this.projectVisibilityField() : undefined;
    if (visibility) basics.append(this.field(this.t('Visibilità'), visibility));
    if (!project) fields.append(basics);
    settings.append(this.field(this.t('Orchestratore primario (chat & pianificazione)'), primary));
    let editorChoice: EditorProjectFolderChoice | undefined;
    const editorPath = this.el('p','fine-print');
    let choosingFolder = false;
    let showEditorChoice = () => {};
    if (!project && this.operator && this.data.workbenchFeatures?.editorSessions && this.api.chooseEditorProjectFolder && this.host?.trusted !== false && this.host?.workspaceHost !== false) {
      const recommended = this.editorHostFolder();
      const remote = !!this.host?.remoteName;
      const host = this.host?.machine;
      const folderError = this.el('p','form-error'); folderError.hidden = true; folderError.setAttribute('role','alert');
      const selectEditor = async (control: HTMLButtonElement, expected?: string) => {
        if (choosingFolder) return;
        choosingFolder = true;
        try {
          await this.formAction(control,folderError,async()=>{
            const picked = await this.api.chooseEditorProjectFolder?.(expected);
            if (!picked || !dialog.open || this.identityEpoch !== dialogEpoch || this.projectId !== dialogProjectId) return;
            target.value = '';workspace.value = '';pickedWorkspace = undefined;pickedPath.textContent = '';
            if (picked.binding) {
              target.value = picked.binding.targetId;
              workspace.value = picked.binding.relativePath;
              pickedWorkspace = picked.binding;
            }
            const changed = this.document.createEvent('Event'); changed.initEvent('change',true,false); target.dispatchEvent(changed);
            editorChoice = picked;
            showEditorChoice();
          });
        } finally { choosingFolder = false; }
      };
      const browse = this.button(this.t(remote ? 'Sfoglia questo server…' : 'Sfoglia questo computer…'), () => selectEditor(browse), {icon:'folder',className:'button'});
      const field = this.el('section','editor-project-folder');
      const choices = this.el('div','editor-project-folder-actions');
      const useCurrent = this.button(this.t('Usa cartella aperta'), () => selectEditor(useCurrent, recommended?.path), {icon:'check',className:'button'});
      if (recommended) choices.append(useCurrent);
      choices.append(browse);
      const clear = this.button(this.t('Rimuovi selezione'), () => {
        if (choosingFolder) return;
        editorChoice = undefined;
        if (pickedWorkspace) {
          pickedWorkspace = undefined; target.value = ''; workspace.value = ''; pickedPath.textContent = '';
          const changed = this.document.createEvent('Event'); changed.initEvent('change',true,false); target.dispatchEvent(changed);
        }
        showEditorChoice();
      }, {icon:'close',className:'button'});
      choices.append(clear);
      const folderLabel = this.el('p','field-label');
      showEditorChoice = () => {
        folderLabel.textContent = this.t(editorChoice ? 'Cartella da collegare' : recommended ? 'Cartella consigliata' : 'Cartella da collegare');
        editorPath.textContent = [host || this.t(remote ? 'Editor remoto' : 'Questo computer'), editorChoice?.path ?? recommended?.path].filter(Boolean).join(' · ');
        useCurrent.hidden = editorChoice?.path === recommended?.path && !!editorChoice;
        clear.hidden = !editorChoice;
      };
      showEditorChoice();
      field.append(folderLabel,editorPath,choices,folderError);
      fields.append(field);
    } else if (project?.editorFolder && !project.targetId) {
      form.append(this.info(project.editorFolder.host + ' · ' + project.editorFolder.path));
    }
    const roleInputs = {} as Record<'coder' | 'reviewer' | 'researcher' | 'embedding', HTMLSelectElement>;
    const roles = this.el('div', 'form-grid');
    for (const [role, label] of [['coder', this.t('Sviluppatore (scrittura codice)')], ['reviewer', this.t('Revisore (ispezione verifiche)')], ['researcher', this.t('Ricercatore (analisi & doc)')], ['embedding', this.t('Embedding memoria')]] as const) {
      const candidates = this.data.models.filter(item => role === 'embedding' ? item.enabled && item.capabilities.includes('embedding') : this.usableRoute(item,role === 'coder',false));
      const choices = this.groupedOptions(candidates,project?.routes[role]);
      const input = this.select([{value:'',label:role === 'embedding' ? this.t('Solo ricerca lessicale') : this.t('Come l’orchestratore')},...choices],project?.routes[role] ?? '');
      roleInputs[role] = input; roles.append(this.field(label,input));
    }
    const teamModels = this.el('div', 'project-create-team-models');
    teamModels.append(this.el('div', 'field-label', this.t('Squadra e modelli specializzati')), roles);
    if (project) settings.append(...teamModels.childNodes);
    else settings.append(teamModels);
    // Leave inherited team defaults dynamic until the user edits this policy.
    let routing: RoutingDraft | undefined;
    settings.append(this.routingEditor(project?.routing ?? {strategy:'auto',intelligent:defaultIntelligence(),fallbackRouteIds:[]}, value => { routing = value; }));
    const server = this.el('details', 'advanced');
    server.append(this.el('summary', '', this.t('Server e cartella')));
    server.open = focus === 'execution';
    const advanced = project ? server : this.el('div', 'project-create-section');
    (project ? advanced : settings).append(this.field(this.t('Obiettivo e convenzioni'), description));
    const executionOptions = project ? advanced : this.el('details', 'advanced project-create-execution');
    if (!project) executionOptions.append(this.el('summary', '', this.t('Verifiche e rilascio')));
    const newPersonal=!project && !!this.data.workspaces && this.operator;
    const target = this.select([{ value: '', label:newPersonal ? (this.english?'Personal chat workspace':'Workspace personale per la chat') : this.t('Nessuna esecuzione su filesystem') }, ...this.data.targets.map(item => ({ value: item.id, label: (this.serverLabels.target(item.id) ?? this.serverLabels.node(item.nodeId) ?? item.label) + (item.kind === 'ssh' ? ' · SSH' : ' · coordinator') }))], suggestedTarget ?? project?.targetId ?? '');
    if(newPersonal){
      const choice=this.field(this.english?'Workspace for this project':'Workspace di questo progetto',target,this.english?'Select a server to create an isolated project directory in your personal workspace.':'Scegli un server per creare una cartella isolata per il progetto nel tuo workspace personale.');
      advanced.append(choice);
    }
    const workspace = this.input('text', suggestedTarget && suggestedTarget !== project?.targetId ? '' : project?.workspace ?? '', this.t('Percorso relativo alla radice autorizzata'));
    let pickedWorkspace: WorkspaceSelection | undefined;
    let savedProject: Project | undefined;
    const pickedPath = this.el('p', 'fine-print');
    if (this.operator && this.data.workbenchFeatures?.serverExplorer) {
      const picker = () => ({
        serverId: target.value ? 'configured:' + target.value : undefined,
        createForProjectId: project?.id,
        initialPath: pickedWorkspace?.targetId === target.value ? pickedWorkspace?.path :
          project?.targetId === target.value ? this.data?.executionContexts?.find(context=>context.projectId===project?.id)?.directory : undefined,
        onSelect: (selection: WorkspaceSelection) => {
          editorChoice = undefined; showEditorChoice();
          pickedWorkspace = selection;
          if (selection.targetId) target.value = selection.targetId;
          workspace.value = selection.relativePath ?? '';
          pickedPath.textContent = selection.path;
          const changed = this.document.createEvent('Event'); changed.initEvent('change', true, false); target.dispatchEvent(changed);
        },
      });
      advanced.append(this.button(this.t('Sfoglia cartelle del server…'), () => this.workbench.openFolderPicker(picker()), { icon: 'folder' }));
      if (this.api.editorFolder) advanced.append(this.button(this.t('Usa una cartella aperta in VS Code…'), () => this.workbench.openEditorFolderPicker(picker()), { icon: 'folder' }));
      advanced.append(pickedPath);
      workspace.addEventListener('input', () => { pickedWorkspace = undefined; pickedPath.textContent = ''; editorChoice = undefined; showEditorChoice(); });
    }
    const isolation = this.select([{ value: 'shared', label: this.t('Workspace del progetto') }, { value: 'git-worktree', label: this.t('Checkout Git separato per missione') }], project?.workspaceIsolation ?? 'shared');
    if (this.operator && !newPersonal) advanced.append(this.field(this.t('Macchina di esecuzione'), target, this.t('La macchina che esegue i tool può essere diversa da quella che fornisce inferenza.')));
    if (this.operator) {
      advanced.append(this.field(this.t('Cartella relativa sul server'), workspace, this.data.workspaces ? (this.english?'Leave empty for a new personal directory on the selected server. An administrator can bind an existing checkout.':'Lascia vuoto per creare una cartella personale sul server selezionato. Un amministratore può collegare un checkout esistente.') : this.t('Percorso relativo alla radice configurata dall’operatore. Vuoto = radice del target.')));
      executionOptions.append(this.field(this.t('Isolamento Git'), isolation, this.english?'The separate checkout requires a Git repository on the execution server.':'Il checkout separato richiede un repository Git sul server di esecuzione.'));
    }
    else if (project?.targetId) advanced.append(this.info(this.t('La destinazione di esecuzione e le verifiche di questo progetto sono gestite da un operatore.')));
    const currentExecution = this.data.executionContexts?.find(item => item.projectId === project?.id);
    if (currentExecution?.directory) advanced.append(this.info((this.english ? 'Currently configured directory: ' : 'Cartella attualmente configurata: ') + currentExecution.directory));
    const recipes = this.el('div'); const deployments = this.select([{ value: '', label: this.t('Nessun rilascio configurato') }], project?.deploymentRecipeId ?? '');
    const renderRecipes = () => { recipes.replaceChildren(); const targetConfig = this.data!.targets.find(item => item.id === target.value); if (targetConfig && !targetConfig.commands.length) recipes.append(this.info(this.t('Nessuna ricetta di verifica configurata su questo server.'))); for (const recipe of targetConfig?.commands ?? []) { const label = this.el('label', 'row fine-print'); const checkbox = this.input('checkbox'); checkbox.value = recipe.id; checkbox.checked = target.value === project?.targetId && project.verifyRecipeIds.includes(recipe.id); checkbox.disabled = !this.operator; label.append(checkbox, this.document.createTextNode(recipe.label)); recipes.append(label); } deployments.replaceChildren(); const none = this.el('option', '', this.t('Nessun rilascio configurato')); none.value = ''; deployments.append(none); for (const recipe of targetConfig?.deployments ?? []) { const option = this.el('option', '', recipe.label); option.value = recipe.id; deployments.append(option); } deployments.value = target.value === project?.targetId ? project.deploymentRecipeId ?? '' : ''; deployments.disabled = !this.operator; };
    const refreshTarget = () => {
      renderRecipes();
      const configured = this.data!.targets.some(item => item.id === target.value);
      isolation.querySelector<HTMLOptionElement>('[value="git-worktree"]')!.disabled = !configured;
      if (!configured && isolation.value === 'git-worktree') isolation.value = 'shared';
    };
    target.addEventListener('change', () => {
      if (target.value) { editorChoice = undefined; showEditorChoice(); }
      if (pickedWorkspace && pickedWorkspace.targetId !== target.value) {
        pickedWorkspace = undefined; workspace.value = ''; pickedPath.textContent = '';
      }
      refreshTarget();
    }); refreshTarget();
    if (this.operator || project?.verifyRecipeIds.length || project?.deploymentRecipeId) { executionOptions.append(this.el('p', 'field-label', this.t('Verifiche obbligatorie')), recipes, this.field(this.t('Ricetta di rilascio'), deployments)); }
    const releaseEditor=this.operator && (!project || this.canConfigureTeam()) && this.data.workbenchFeatures?.releaseCandidates ? releaseProfileEditor(this.document,this.english,project,this.data.projects) : undefined;
    if(releaseEditor)executionOptions.append(releaseEditor.root);
    const people=!project && this.data.workbenchFeatures?.projectDevelopers ? creationDevelopers(this.document,this.api,this.english) : undefined;
    if(people)settings.append(people.root);
    const pool = this.operator && (!project || this.canConfigureTeam()) && this.data.workbenchFeatures?.taskModelPool ?
      taskModelPoolEditor(this.document,{...project?.teamDefaults?.taskModelPool,...project?.taskModelPool},this.document.documentElement.lang === 'en',role => this.taskPoolChoices(role,target.value), modelDirectory(this.data!, this.english)) : undefined;
    if (pool) {
      settings.append(pool.root);
      target.addEventListener('change',pool.refresh);
    }
    if (!project) {
      if (executionOptions.childElementCount > 1) advanced.append(executionOptions);
      if (advanced.childElementCount) {
        server.append(advanced);
        fields.append(server);
      }
      const settingsSection = this.el('details', 'advanced project-create-settings');
      settingsSection.append(this.el('summary', '', this.t('Impostazioni avanzate')), settings);
      fields.append(settingsSection);
    } else if (focus === 'execution') form.prepend(server);
    else form.append(server);
    const submit = this.el('button', 'button primary full', project ? this.t('Salva impostazioni') : this.t('Crea progetto'));
    submit.type = 'submit';
    const error = this.el('p', 'form-error'); error.hidden = true;
    const actions = project ? form : this.el('div', 'project-create-actions');
    actions.append(error, submit);
    if (!project) form.append(fields, actions);
    body.append(form);
    form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => {
      if (choosingFolder) return;
      const selection=pickedWorkspace, selectedEditor=editorChoice, selectedTarget=target.value, selectedWorkspace=workspace.value;
      const guard=()=>{
        if(this.disposed||this.identityEpoch!==dialogEpoch||this.projectId!==dialogProjectId||!dialog.isConnected||!dialog.open||selection!==pickedWorkspace||selectedEditor!==editorChoice||target.value!==selectedTarget||workspace.value!==selectedWorkspace)
          throw new Error(this.english?'The project, editor or session changed. Reopen the project settings.':'Il progetto, l’editor o la sessione sono cambiati. Riapri le impostazioni del progetto.');
      };
      const verifyEditorSelection=async()=>{
        guard();if(!selection?.editor)return;
        const current=await this.api.editorFolder?.();guard();
        if(!current||current.path!==selection.editor.path||current.machineIdentity!==selection.editor.machineIdentity)
          throw new Error(this.english?'The editor folder changed. Select and verify it again before saving.':'La cartella dell’editor è cambiata. Selezionala e verificala di nuovo prima di salvare.');
      };
      guard();
      const routes: Project['routes'] = { primary: primary.value }; for (const [role, input] of Object.entries(roleInputs)) routes[role as keyof Project['routes']] = input.value;
      const value: Record<string, unknown> = { name: name.value.trim(), description: description.value.trim(), routes, ...(routing ? {routing} : {}) };
      const releaseProfile=releaseEditor?.value(); if(releaseProfile!==undefined)value.releaseProfile=releaseProfile;
      const poolChange = pool?.changes(); if (poolChange) value.taskModelPool = poolChange;
      if (this.operator) { value.targetId = target.value; value.workspace = workspace.value.trim(); value.verifyRecipeIds = Array.from(recipes.querySelectorAll<HTMLInputElement>('input:checked')).map(item => item.value); value.deploymentRecipeId = deployments.value; if (project?.workspaceIsolation !== undefined || isolation.value !== 'shared') value.workspaceIsolation = isolation.value; }
      if(people?.ids().length)value.memberIds=people.ids();
      // Keep metadata edits separate from the observed binding. A selected path
      // is re-attested immediately before binding; a failed bind preserves the
      // newly created project for repair rather than creating duplicates.
      const existing = savedProject ?? project;
      if (!existing && visibility) value.visibility = visibility.value;
      if (!existing && selectedEditor && !selectedEditor.binding) {
        value.editorFolderChoice = selectedEditor.id;
        delete value.taskModelPool;
        delete value.releaseProfile;
        value.workspaceIsolation = 'shared';
        value.verifyRecipeIds = [];
        value.deploymentRecipeId = '';
      }
      const bindingSettings = pickedWorkspace ? {verifyRecipeIds:value.verifyRecipeIds, deploymentRecipeId:value.deploymentRecipeId, workspaceIsolation:isolation.value} : undefined;
      if (pickedWorkspace) {
        value.targetId = existing?.targetId ?? '';
        value.workspace = existing?.workspace ?? '';
        value.verifyRecipeIds = existing?.verifyRecipeIds ?? [];
        value.deploymentRecipeId = existing?.deploymentRecipeId ?? '';
        value.workspaceIsolation = existing?.workspaceIsolation ?? 'shared';
      }
      await verifyEditorSelection();
      let saved = await this.api.request<Project>(existing ? 'PATCH' : 'POST', existing ? `/api/projects/${encodeURIComponent(existing.id)}` : '/api/projects', value);
      guard(); savedProject = saved;
      if (selection) {
        const preview = await this.api.request<WorkspaceBindingPreview>('POST', `/api/projects/${encodeURIComponent(saved.id)}/workspace/preview`, {
          serverId:selection.serverId, path:selection.path, ...(selection.editor ? {editor:selection.editor} : {}),
          ...(selectedEditor?.binding ? {editorFolderChoice:selectedEditor.id} : {}),
        });
        await verifyEditorSelection();
        saved = await this.api.request<Project>('POST', `/api/projects/${encodeURIComponent(saved.id)}/workspace/bind`, {previewId:preview.id, ...bindingSettings});
        guard(); savedProject = saved;
      }
      const changed = saved.id !== this.projectId;
      if (!changed) this.routingOverrides.delete(this.routingKey);
      this.saveDraft();
      this.projectId = saved.id; this.routeId = saved.routes.primary ?? this.routeId;
      if (!project && saved.targetId && this.editorWorkspaceEnabled && (selection?.path ?? '') !== this.editorHostFolder()?.path)
        this.savedWorkspaceSelections.add(saved.id);
      if (changed) { this.conversationId = ''; this.runId = ''; this.taskId = ''; }
      const chooseConversation = !project && this.choosingHome;
      if (chooseConversation) this.homePhase = 'conversation';
      await this.refresh();
      if (this.disposed || this.identityEpoch !== dialogEpoch || !dialog.isConnected || !dialog.open) return;
      dialog.close();
      if (chooseConversation) {
        this.setView('control', false);
        this.q('#native-start-title').focus({ preventScroll: true });
      } else {
        if (changed) this.restoreDraft();
        if (!project) this.setView('control');
      }
      this.updateComposer();
    }); }); (focus === 'execution' && this.operator ? target : name).focus();
  }

  private chooseModel(origin?: ConversationMenuPosition): void {
    if (this.data?.user.id === 'guest') this.showLogin();
    else if (this.routeId || (!this.shortcutProvider && this.data?.models.some(model => this.usableRoute(model))))
      this.modelDialog(undefined, undefined, undefined, origin);
    else if (this.shortcutProvider) this.modelDialog(undefined, undefined, this.shortcutProvider, origin);
    else this.connectionDialog(undefined, undefined, origin);
  }

  private localReasoningDetail(model: ModelRoute): string | undefined {
    if (inferenceOrigin(this.provider(model.providerId)) !== 'local') return;
    const levels = this.reasoningLevels(model);
    const active = levels.filter(level => level !== 'none');
    if (!active.length) return;
    if (model.reasoningEffortFormat === 'toggle') return this.english ? 'Reasoning on/off' : 'Ragionamento attivabile';
    const first = this.reasoningLabel(active[0], model);
    if (active.length === 1) return this.t('Ragionamento') + ' · ' + first;
    const last = this.reasoningLabel(active[active.length - 1], model);
    return (this.english ? 'Adjustable reasoning' : 'Ragionamento regolabile') + ' · ' + first + ' – ' + last;
  }

  private appendSwitchNotice(group: HTMLDetailsElement): void {
    if (!group.querySelector('.model-option.switch-blocked')) return;
    const notice = this.el('div','model-switch-notice');
    notice.append(this.el('p','fine-print',this.english
      ? 'An operator must verify the last model switch and confirm the previous process has stopped.'
      : 'Un operatore deve verificare l’esito del cambio di modello e confermare che il processo precedente sia terminato.'));
    if (this.operator) {
      const review = this.button(this.t('Operazioni sui modelli'), () => this.lifecycleDialog(), {className:'button small subtle',icon:'layers'});
      review.dataset.modelKey = 'switch:' + group.dataset.modelSection;
      review.setAttribute('aria-haspopup','dialog');
      notice.append(review);
    }
    group.append(notice);
  }

  private modelDialog(subject?: AgentTask | {resumeFor:Run}, accountId?: string, providerFilter?: string, origin?: ConversationMenuPosition): void {
    const task = subject && !('resumeFor' in subject) ? subject : undefined;
    const resumeFor = subject && 'resumeFor' in subject ? subject.resumeFor : undefined;
    const previousId = resumeFor?.tasks.at(-1)?.routeId ?? resumeFor?.routeId;
    let resumeSelection:ModelRoute | undefined;
    const dialogEpoch = this.identityEpoch, dialogScope = this.routingKey;
    const { dialog, body } = this.modal(resumeFor
      ? this.english ? 'Resume with another model' : 'Riprendi con altro modello'
      : task ? this.t`Modello per ${task.label}` : this.t('Seleziona modello'),
      resumeFor ? this.english ? 'This turn only. The new model will receive the request and the saved progress.'
        : 'Solo per questo turno. Il modello scelto riceverà la richiesta e i progressi salvati.'
        : accountId ? this.t('Modelli di questa connessione. La scelta mantiene questo account.') : '',
      resumeFor ? 'model-choice-dialog resume-model-dialog' : 'model-choice-dialog');
    if (origin) this.enableConversationBack(dialog, origin);
    const catalogue = this.el('div', 'model-picker-pane model-picker-catalogue');
    const policyPane = this.el('div', 'model-picker-pane model-picker-policy');
    const policyContent = this.el('div', 'model-picker-policy-content');
    const list = this.el('div', 'model-options');
    const hasRouting = !subject && !accountId;
    const tabs: HTMLButtonElement[] = [];
    let catalogueScroll = 0;
    let cataloguePanelScroll = 0;
    const showPane = (index: number, focus = false) => {
      if (!catalogue.hidden && index === 1) {
        catalogueScroll = list.scrollTop;
        cataloguePanelScroll = catalogue.scrollTop;
      }
      catalogue.hidden = index !== 0;
      policyPane.hidden = index !== 1;
      if (index === 0) {
        list.scrollTop = catalogueScroll;
        catalogue.scrollTop = cataloguePanelScroll;
      }
      for (const [tabIndex, tab] of tabs.entries()) {
        tab.setAttribute('aria-selected', String(tabIndex === index));
        tab.tabIndex = tabIndex === index ? 0 : -1;
      }
      if (focus) tabs[index]?.focus();
    };
    if (hasRouting) {
      const navigation = this.el('div', 'model-picker-tabs');
      navigation.setAttribute('role', 'tablist');
      navigation.setAttribute('aria-label', this.t('Opzioni modello'));
      const id = dialog.querySelector('h2')!.id;
      for (const [index, [label, icon, pane]] of ([
        [this.t('Modelli'), 'chip', catalogue],
        [this.t('Se il modello è occupato'), 'sliders', policyPane],
      ] as const).entries()) {
        const tab = this.button(label, () => showPane(index), { icon });
        tab.id = `${id}-tab-${index}`;
        pane.id = `${id}-pane-${index}`;
        pane.setAttribute('role', 'tabpanel');
        pane.setAttribute('aria-labelledby', tab.id);
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-controls', pane.id);
        tabs.push(tab);
        navigation.append(tab);
      }
      navigation.addEventListener('keydown', event => {
        const index = tabs.findIndex(tab => tab === event.target);
        if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        showPane(event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index, true);
      });
      body.append(navigation);
    }
    const searchWrap = this.el('div', 'model-search');
    const searchField = this.el('div', 'model-search-field');
    const search = this.input('search', '', this.t('Modello, macchina o capacità'));
    search.setAttribute('aria-label', this.t('Cerca per modello, macchina o capacità'));
    searchField.append(this.icon('search'), search);
    searchWrap.append(searchField);
    let originFilter: '' | 'cloud' | 'local' = '';
    if (!accountId && !providerFilter) {
      const filters = this.el('div', 'model-origin-filter');
      filters.setAttribute('role', 'group');
      filters.setAttribute('aria-label', this.t('Origine del modello'));
      const locationHint = this.el('p','fine-print local-inference-hint',this.english
        ? 'Local models can run on Linux. Changing the model keeps your chat folder.'
        : 'I modelli locali possono girare su Linux. Se cambi modello, la cartella della chat rimane la stessa.');
      locationHint.hidden = true;
      for (const [value, label, icon] of [['', this.t('Tutti'), undefined], ['cloud', 'Cloud', 'cloud'], ['local', this.t('Locale'), 'chip']] as const) {
        const filter = this.button(label, () => {
          originFilter = value;
          locationHint.hidden = value !== 'local';
          for (const button of filters.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button === filter));
          list.scrollTop = 0;
          render();
        }, { icon });
        filter.dataset.originFilter = value || 'all';
        filter.setAttribute('aria-pressed', String(value === originFilter));
        filters.append(filter);
      }
      searchWrap.append(filters,locationHint);
    }
    const footer = this.el('div','model-choice-footer');
    const changingPersonalModel = !this.automaticModel && this.fixedPersonalChat(this.route(this.routeId));
    const currentPolicy = this.routing;
    const inheritedPolicy: RoutingDraft = !changingPersonalModel || currentPolicy.waitOnly ? currentPolicy : currentPolicy.fallbackRouteIds.length
      ? {...currentPolicy,strategy:'auto'} : this.projectModelRouting();
    let editedPolicy = false;
    let pendingPolicy: RoutingDraft = accountId ? {strategy:'pinned',fallbackRouteIds:[]} : { ...inheritedPolicy, fallbackRouteIds: [...inheritedPolicy.fallbackRouteIds] };
    if (!subject) {
      if (accountId) footer.append(this.el('p', 'fine-print model-policy-summary', this.t('Modello e account fissi. Nessuna rotazione automatica.')));
      else policyContent.append(this.routingEditor(pendingPolicy, policy => { editedPolicy = true; pendingPolicy = policy; this.modelPickerRender?.(); }, this.t('Comportamento')));
    }
    const defaultCheck = this.input('checkbox'); defaultCheck.id = 'make-default-orchestrator';
    const scopedClaude = this.provider(this.account(accountId)?.providerId)?.claudeSubscription === true;
    const serverDefaults = this.project?.serverConversationHome || this.project?.editorFolder?.deviceRoot;
    if (!subject && !scopedClaude && this.project && this.canWrite && (!this.serverConversationMode() || serverDefaults) &&
      (this.project.ownerId === this.data?.user.id || this.data?.user.role === 'admin')) {
      const label = this.el('label', 'default-checkbox-label');
      const copy = this.el('span', 'routing-choice-copy');
      copy.append(this.el('strong','',this.t(this.serverConversationMode() ? 'Usa come predefinito per le mie chat su questo server' : 'Usa come predefinito per il progetto')),
        this.el('small','',this.serverConversationMode() ? this.activeServerEntry()?.label : this.project.name));
      label.append(copy, defaultCheck);
      footer.append(label);
    }
    const error = this.el('p','form-error'); error.hidden = true; error.setAttribute('role','alert');
    const summary = this.el('p','fine-print model-choice-count'); summary.setAttribute('role','status');
    searchWrap.append(summary);
    catalogue.append(searchWrap,list,footer);
    body.append(catalogue);
    if (hasRouting) {
      policyPane.append(policyContent);
      body.append(policyPane);
    }
    body.append(error);
    showPane(0);
    const validateRouting = () => {
      const invalid = policyContent.querySelector<HTMLInputElement>('input:invalid');
      if (!invalid) return true;
      showPane(1);
      return invalid.reportValidity();
    };
    const current = () => !this.disposed && dialogEpoch === this.identityEpoch && dialogScope === this.routingKey && dialog.isConnected && dialog.open;
    let selectionPending = false;
    const saveChatIntelligence = async (value?:IntelligentPolicy) => {
      const chat = this.conversation;
      if (!current() || !chat || this.readingSharedChat) return;
      const response = await this.api.request<{intelligence:IntelligentPolicy|null}>('PATCH',
        '/api/conversations/'+encodeURIComponent(chat.id),{intelligence:value ?? null});
      if (current() && this.conversation?.id === chat.id) this.conversation.intelligence = response.intelligence ?? undefined;
    };
    const selectModel = (model: ModelRoute, button: HTMLButtonElement, feedback = error, accessDialog?: HTMLDialogElement, automatic = false, activate = false) => {
      if (!task && this.choosingHome && !this.project) { accessDialog?.close(); dialog.close(); this.openHome(); return; }
      if (!current() || selectionPending) return;
      if (resumeFor) {
        resumeSelection = model;
        accessDialog?.close();
        render();
        return;
      }
      if (!validateRouting()) { accessDialog?.close(); return; }
      if (hasRouting && pendingPolicy.intelligent?.preference === 'local-only' && inferenceOrigin(this.provider(model.providerId)) !== 'local') {
        accessDialog?.close(); showPane(1,true);
        this.toast(this.english ? 'Local only excludes this model.' : 'Solo locale esclude questo modello.');
        return;
      }
      const scope = this.routingKey, epoch = this.identityEpoch, project = this.project;
      selectionPending = true;
      void this.formAction(button,feedback,async () => {
        if ((accountId || this.fixedPersonalChat(model) || this.account(model.accountId)?.accessPolicy?.permissions.rotate === false) && !activate) {
          const route = this.route(model.id);
          if (!route || route.accountId !== (accountId ?? model.accountId) || !route.enabled || route.archived || accountModelReason(route)) throw new Error(this.english ? 'This model is no longer available for this chat.' : 'Questo modello non è più disponibile per questa chat.');
        }
        if (activate) {
          const route = this.route(model.id);
          if (!route || route.accountId !== accountId || accountModelReason(route, true)) throw new Error(this.english ? 'This model can no longer be activated. Refresh this account’s catalogue.' : 'Questo modello non può più essere attivato. Aggiorna il catalogo di questo account.');
          await this.api.request('PATCH', `/api/models/${encodeURIComponent(route.id)}`, {enabled:true});
          if (!current()) return;
          await this.refresh();
          if (!current()) return;
          const updated = this.route(route.id);
          if (!updated || accountModelReason(updated) || !this.usableRoute(updated, false, true)) throw new Error(this.english ? 'Model updated. Its availability changed before selection; review the account.' : 'Modello aggiornato. La disponibilità è cambiata prima della selezione: verifica l’account.');
          model = updated;
        }
        if (!current()) return;
        const pinned = Boolean(accountId) || this.fixedPersonalChat(model) || this.account(model.accountId)?.accessPolicy?.permissions.rotate === false;
        const {accountSelection: _, intelligent: __, ...pinnedPolicy} = pendingPolicy;
        const policy: RoutingDraft = pinned || pendingPolicy.waitOnly ? {...pinnedPolicy,strategy:'pinned'} : automatic
          ? {...pendingPolicy,strategy:'auto',accountSelection:pendingPolicy.intelligent || pendingPolicy.fallbackRouteIds.length ? undefined : 'same-model',fallbackRouteIds:[...pendingPolicy.fallbackRouteIds]}
          : { ...pendingPolicy, fallbackRouteIds: [...pendingPolicy.fallbackRouteIds] };
        if (this.data?.teamModels || policy.intentRouting !== undefined) policy.intentRouting = false;
        if (task) await this.api.request('POST',`/api/tasks/${encodeURIComponent(task.id)}/route`,{routeId:model.id,...(!pinned ? {accountSelection:'same-model'} : {}),...this.controlRevision(this.data?.runs.find(run => run.tasks.some(item => item.id === task.id)))});
        else {
          if (defaultCheck.checked && !this.provider(model.providerId)?.claudeSubscription && this.project && this.canWrite) {
            const saved=await this.api.request<Project>( 'PATCH',`/api/projects/${encodeURIComponent(this.project.id)}`,{routes:{primary:model.id},routing:policy});
            if (epoch !== this.identityEpoch || scope !== this.routingKey || this.disposed || project?.id !== saved.id) return;
            this.project!.routes.primary=saved.routes.primary; this.project!.routing=saved.routing;
          }
          if (this.conversation && ((editedPolicy && policy.intelligent) || (!policy.intelligent && this.conversation.intelligence))) {
            await saveChatIntelligence(policy.intelligent);
            if (!current()) return;
          }
          if (accountId && (this.view === 'connections' || this.view === 'models')) {
            if (!this.navigateToChat()) { accessDialog?.close(); dialog.close(); return; }
          }
          this.routeId=model.id; this.nextRouting.delete(this.routingKey); this.routingOverrides.set(this.routingKey,policy);
          this.recordShortcutSelection(model); this.saveDraft();
        }
        accessDialog?.close(); dialog.close();
        if (task) await this.refresh();
        this.updateComposer(); this.renderActivity();
      }).finally(() => { selectionPending = false; if (current()) render(); });
    };
    const compatibilityReason = (model: ModelRoute): string | undefined => {
      const provider = this.provider(model.providerId);
      if (!task && this.quotaLimitedChat(model)) return;
      if ((!task || !this.isolatedMission(model)) && (this.includedCodex(provider) || provider?.claudeSubscription)) return this.personalSubscriptionReason(model);
      if (!this.routeCompatible(model)) return this.nativeWorkspaceReason();
      if (!subject && this.requestIntent().mode === 'mission' && !this.fixedPersonalChat(model)) {
        if (this.account(model.accountId)?.accessPolicy?.permissions.orchestrate === false)
          return this.english ? 'Personal chat only; not available for missions' : 'Solo chat personale; non disponibile per missioni';
        const tools = this.data?.connectionHealth?.find(value => value.routeId === model.id)?.checks.tools;
        if (!this.isolatedMission(model) && !['codex','antigravity'].includes(this.provider(model.providerId)?.kind ?? '') &&
          (!(model.effectiveCapabilities ?? model.capabilities).includes('tools') || tools?.state === 'failed' || tools?.state === 'unavailable'))
          return this.english ? 'Tools unavailable for this mission. Check the connection or select another model.' : 'Strumenti non disponibili per questa missione. Verifica la connessione o scegli un altro modello.';
      }
    };
    // A provider catalogue and the models usable in this chat are different facts.
    // In particular, signing in again must not silently unarchive an old profile.
    const accountModelReason = (model: ModelRoute, activating = false): string | undefined => {
      const account = this.account(model.accountId), provider = this.provider(model.providerId);
      if (!account || !provider?.enabled) return this.english ? 'Connection unavailable.' : 'Connessione non disponibile.';
      if (!activating && !task && this.quotaLimitedChat(model)) return;
      if (account.accessIssue) return account.accessIssue.message;
      if (account.accessPolicy?.permissions.interactive === false) return account.accessPolicy.reason;
      if ((provider.claudeSubscription || account.accessPolicy?.permissions.delegate === false) && !this.canUseSubscription(account))
        return this.english ? 'Personal profile: only its owner can use it.' : 'Profilo personale: utilizzabile soltanto dal titolare.';
      if (model.discoveryStatus === 'missing') return this.english ? 'Absent from the latest catalogue; retained in history.' : 'Non presente nell’ultimo catalogo; conservato nello storico.';
      if (account.status === 'error' || account.status === 'unknown' && ['codex','antigravity'].includes(provider.kind)) return this.english ? 'Account access has not been verified. Check this account.' : 'Accesso dell’account non verificato. Verifica questo account.';
      if (activating) {
        if (!this.operator || account.ownerId !== this.data?.user.id) return this.english ? 'Only the account owner with an operator role can activate it.' : 'Può attivarlo soltanto il titolare dell’account con ruolo operatore.';
        if (account.status !== 'ready' || !account.catalogObservedAt || !Number.isFinite(Date.parse(account.catalogObservedAt)) || model.discoveryStatus !== 'present') return this.english ? 'Refresh this account’s catalogue before activating this model.' : 'Aggiorna il catalogo di questo account prima di attivare il modello.';
      }
      if (task && account.accessPolicy?.permissions.orchestrate === false) return this.english ? 'Personal chat only; not available for missions.' : 'Solo chat personale; non disponibile per missioni.';
      if (['codex','antigravity'].includes(provider.kind) && !this.operator) return this.english ? 'This runtime requires an operator role.' : 'Questo runtime richiede il ruolo operatore.';
      const writes = task?.roleDefinition ? task.roleDefinition.authority === 'write' : task?.role === 'coder';
      if (provider.kind === 'antigravity' && !this.isolatedMission(model) && !writes && (task || this.data?.workbenchFeatures?.isolatedAntigravityText !== true)) return this.english ? 'Read-only isolation is unavailable for this runtime.' : 'Isolamento in sola lettura non disponibile per questo runtime.';
      const capabilities = model.effectiveCapabilities ?? model.capabilities;
      if (capabilities.includes('embedding') && !capabilities.includes('chat')) return this.english ? 'Embedding model: unavailable for chat.' : 'Modello embedding: non disponibile per la chat.';
      if (!activating && model.enabled && !model.archived) {
        const availability = this.availability(model.id,!task);
        if (availability?.status === 'disabled' || availability?.status === 'unavailable') return availability.reason;
      }
      return compatibilityReason(model);
    };
    // Recheck the selected identity and the turn revision after any catalogue
    // refresh. A change must never silently select another account or model.
    const canResumeWith = (route: ModelRoute) => {
      const report = this.availability(route.id,true);
      const features = route.effectiveCapabilities ?? route.capabilities;
      const chat = features.includes('chat') || !features.length && (!route.capabilitySource || route.capabilitySource === 'unknown');
      const minimum = resumeFor?.routing?.minimumQualityTier;
      return route.id !== previousId && chat && (minimum === undefined || (route.routingEstimate?.qualityTier ?? -1) >= minimum) &&
        this.usableRoute(route) && !report?.quotaLimited && !report?.lifecycleUncertain &&
        (!report || ['available','busy','unknown'].includes(report.status)) && !accountModelReason(route);
    };
    let updateResumeFooter: ((directory: ReturnType<typeof modelDirectory>) => void) | undefined;
    if (resumeFor) {
      const status = this.el('span','model-resume-selection');
      status.setAttribute('role','status');
      const selection = () => {
        const active = this.data?.runs.find(r => r.id === resumeFor.id);
        const ready = active && active.updatedAt === resumeFor.updatedAt && active.status === resumeFor.status &&
          this.chatResumeAvailability(active) === 'ready' && !this.changingTurns.has(resumeFor.conversationId);
        const choice = this.route(resumeSelection?.id);
        const model = choice && resumeSelection && choice.model === resumeSelection.model && choice.accountId === resumeSelection.accountId &&
          choice.providerId === resumeSelection.providerId && canResumeWith(choice) ? choice : undefined;
        return {ready,model};
      };
      const confirm = this.button(this.english ? 'Resume turn' : 'Riprendi turno',async () => {
        const {ready,model} = selection();
        if (!current() || !ready || !model || selectionPending) return;
        selectionPending = true;
        dialog.close();
        await this.changeStoppedTurn(resumeFor,'resume',model.id);
      },{className:'button primary confirm-turn-switch', icon:'play',disabled:true});
      footer.append(status,confirm);
      updateResumeFooter = directory => {
        const {ready,model} = selection();
        const section = model && directory.sectionFor(model);
        const text = !ready
          ? this.english ? 'The turn changed. Close this window and review it.' : 'Il turno è cambiato. Chiudi la finestra e controlla lo stato.'
          : model && section ? section.title + ' · ' + directory.modelLabel(model,sectionModelLabel(model.label,section))
          : resumeSelection ? this.english ? 'Selection no longer available. Choose again.' : 'Scelta non più disponibile. Scegli un altro modello.'
          : this.english ? 'Choose a model to continue.' : 'Scegli un modello per continuare.';
        if (status.textContent !== text) status.textContent = text;
        confirm.disabled = !model || !ready;
      };
    }
    const chooseAccess = (label: string, choices: ModelChoice[], ownerButton: HTMLButtonElement) => {
      const opened = this.modal(this.english ? `Access to ${label}` : `Accesso a ${label}`,
        resumeFor ? this.english ? 'Choose an authorized connection for this turn.' : 'Scegli una connessione autorizzata per questo turno.'
        : this.english ? 'Automatic routing uses authorized API accounts. Personal profiles require an explicit choice and remain fixed for this conversation.' : 'Il routing automatico usa gli account API autorizzati. I profili personali richiedono una scelta esplicita e restano fissi per questa conversazione.', 'model-access-dialog');
      const options = this.el('div','model-options'), feedback = this.el('p','form-error'); feedback.hidden = true; feedback.setAttribute('role','alert');
      for (const choice of choices) {
        const model=choice.model, personal=this.account(model.accountId)?.accessPolicy?.permissions.rotate === false;
        const blocked = personal ? accountModelReason(model, choice.archivedCatalogueEntry) : compatibilityReason(model);
        const recover = choice.archivedCatalogueEntry && !blocked;
        const quotaSelection = !choice.archivedCatalogueEntry && this.quotaLimitedChat(model);
        const permitted=choice.compatible && (choice.eligibleAccounts>0 || recover || quotaSelection) && !blocked;
        const button=this.el('button','model-option'); button.type='button';button.dataset.accessRouteId=model.id;button.disabled=!permitted;
        const text=this.el('span','model-choice-text');
        const title=personal ? this.account(model.accountId)?.label ?? choice.label : this.english?'Automatic accounts':'Account automatici';
        text.append(this.el('strong','model-choice-name',title));
        const facts=personal
          ? [this.provider(model.providerId)?.label, this.english?'Personal chat only · fixed account':'Solo chat personale · account fisso', ...(this.routeId===model.id?[this.english?'Current profile':'Profilo attuale']:[])]
          : [...new Set(choice.ids.map(id=>this.provider(this.route(id)?.providerId)?.label)), this.english?`${choice.eligibleAccounts} authorized accounts for this model`:`${choice.eligibleAccounts} account autorizzati per questo modello`];
        if (model.contextWindow) facts.push(this.windowDescription(model) + ' · ' + this.formatNumber(model.contextWindow));
        if (choice.unreported) facts.push(this.english ? 'Quota not reported for all accounts' : 'Quota non comunicata per tutti gli account');
        if (recover) facts.push(this.english ? 'In catalogue · activate for chat' : 'Nel catalogo · attiva per la chat');
        else if(blocked)facts.push(blocked);
        else if(choice.archivedCatalogueEntry)facts.push(accountModelReason(model, true) ?? (this.english?'Archived':'Archiviato'));
        else if(!permitted)facts.push(this.availability(model.id,personal)?.reason ?? (this.english?'Currently unavailable':'Al momento non disponibile'));
        else if(quotaSelection)facts.push(this.quotaFallbackLabel(pendingPolicy,model,!!accountId));
        else if(choice.busy)facts.push(this.t('Occupato'));
        const toolState=this.data?.connectionHealth?.find(value=>value.routeId===model.id)?.checks.tools.state;
        if(toolState)facts.push((this.english?'Tools: ':'Strumenti: ')+((this.english?{verified:'verified',failed:'unavailable',unavailable:'unavailable',unknown:'unverified',declared:'declared'}:{verified:'verificati',failed:'non disponibili',unavailable:'non disponibili',unknown:'non verificati',declared:'dichiarati'}) as Record<string,string>)[toolState]);
        text.append(this.el('small','model-choice-detail',facts.filter(Boolean).join(' · ')));button.append(text);
        button.addEventListener('click',()=>{
          if (button.disabled) return;
          if (recover && current()) {
            opened.dialog.close(); dialog.close(); this.modelDialog(undefined, model.accountId);
          } else selectModel(model,button,feedback,opened.dialog,!personal);
        });options.append(button);
      }
      opened.body.append(options,feedback,this.button(this.english?'Back to models':'Torna ai modelli',()=>opened.dialog.close(),{className:'button subtle'}));
      opened.dialog.addEventListener('close',()=>{if(dialog.open && ownerButton.isConnected && [this.document.body,this.document.documentElement].includes(this.document.activeElement as HTMLElement))ownerButton.focus();},{once:true});
    };
    const openGroups = new Set<string>();
    const activity = this.el('details','picker-activity');
    let lastQuery = '';
    const render = () => {
      if (!this.data || !current()) return;
      const focusedKey = list.contains(this.document.activeElement) ? (this.document.activeElement?.closest('[data-model-key]') as HTMLElement)?.dataset.modelKey : undefined;
      const scroll = catalogue.hidden ? catalogueScroll : list.scrollTop;
      const query = search.value.toLocaleLowerCase().trim();
      const words = query.split(/\s+/).filter(Boolean);
      const groupState = new Map(Array.from(list.querySelectorAll<HTMLDetailsElement>('details[data-model-section]'),
        group => [group.dataset.modelSection!, group.open]));
      if (!lastQuery) for (const [id, open] of groupState) {
        if (open) openGroups.add(id);
        else openGroups.delete(id);
      }
      const sameQuery = query === lastQuery;
      lastQuery = query;
      const pickerGroup = (section: ModelSection) => {
        const group = this.el('details', 'model-choice-group');
        group.dataset.modelSection = section.id;
        group.open = query ? (sameQuery ? groupState.get(section.id) ?? true : true) : openGroups.has(section.id);
        const heading = this.modelSectionHeading(section);
        heading.dataset.modelKey = 'group:' + section.id;
        group.append(heading);
        return { group, heading };
      };
      const directory = modelDirectory(this.data, this.english);
      const source = providerFilter ? this.shortcutRoutes(providerFilter) : this.data.models;
      const taskWrites = task?.roleDefinition ? task.roleDefinition.authority === 'write' : task?.role === 'coder';
      if (accountId) {
        const account = this.account(accountId), provider = this.provider(account?.providerId);
        const historyOpen = list.querySelector<HTMLDetailsElement>('.account-catalog-history')?.open ?? false;
        const catalogue = source.filter(route => route.accountId === accountId).map(model => ({ model, ...modelPresentation(model, provider ?? {id:model.providerId,kind:'openai-compatible'}) }))
          .filter(item => words.every(word => [item.label,routeTerms(directory.sectionFor(item.model),item.model,this.english),...item.tags,inferenceOrigin(provider),directory.connectionDetail(item.model),
            inferenceOrigin(provider) === 'local' ? this.t('Locale') : ''].join(' ').toLocaleLowerCase().includes(word)))
          .sort((a,b) => b.tier-a.tier || a.label.localeCompare(b.label));
        const selectable = (model: ModelRoute) => !accountModelReason(model) &&
          (this.usableRoute(model,taskWrites,!task) || !task && this.quotaLimitedChat(model));
        const present = catalogue.filter(item => item.model.discoveryStatus === 'present');
        const historical = catalogue.filter(item => item.model.discoveryStatus === 'missing');
        const registered = catalogue.filter(item => item.model.discoveryStatus !== 'missing');
        const usable = registered.filter(item => selectable(item.model)).length;
        summary.textContent = account?.catalogObservedAt
          ? (this.english ? `${present.length} models in the catalogue · ${usable} selectable` : `${present.length} modelli nel catalogo · ${usable} selezionabili`)
          : (this.english ? `${registered.length} registered models · ${usable} selectable · catalogue unverified` : `${registered.length} modelli registrati · ${usable} selezionabili · catalogo non verificato`);
        list.replaceChildren();
        if (registered.some(item => item.model.archived || !item.model.enabled)) list.append(this.el('p','fine-print',this.english
          ? 'Signing in preserves disabled models. Activate only the model you want to use; other accounts remain unchanged.'
          : 'L’accesso conserva i modelli disattivati. Attiva solo il modello che vuoi usare; gli altri account restano invariati.'));
        const row = (item: typeof catalogue[number]) => {
          const model = item.model, inactive = !!model.archived || !model.enabled;
          const reason = accountModelReason(model, inactive);
          const canActivate = inactive && !task && !reason;
          const selected = model.id === (task?.routeId ?? this.routeId);
          const option = this.el('button','model-option' + (selected ? ' selected' : ''));
          option.type='button'; option.dataset.modelKey=model.id; option.dataset.routeId=model.id;
          option.disabled=selectionPending || !(canActivate || selectable(model)); option.setAttribute('aria-pressed',String(selected));
          if (canActivate) option.dataset.activateRouteId=model.id;
          const text=this.el('span','model-choice-text'), head=this.el('span','model-choice-head'), tags=this.el('span','model-choice-tags');
          for (const tag of item.tags.filter(tag => tag !== 'LOCAL')) tags.append(this.el('span','model-choice-tag tag-'+tag.toLowerCase(),tag));
          const section = directory.sectionFor(model);
          const name = inactive ? item.label : sectionModelLabel(item.label, section);
          head.append(this.el('strong','model-choice-name',directory.modelLabel(model, name)),tags); text.append(head);
          const profile = this.data?.teamModels?.[model.id];
          const availability = this.availability(model.id,!task);
          const blockedSwitch = availability?.lifecycleUncertain && reason === availability.reason;
          if (blockedSwitch) option.classList.add('switch-blocked');
          const facts = [blockedSwitch ? (this.english ? 'Quarantined' : 'In quarantena') : reason || (inactive ? (this.english ? 'Disabled in YED1Z · reported by the provider' : 'Disattivato in YED1Z · rilevato dal provider') : (this.english?'Selectable for this chat':'Selezionabile per questa chat'))];
          if (model.contextWindow) facts.unshift(this.windowDescription(model) + ' · ' + this.formatNumber(model.contextWindow));
          if (profile) facts.unshift(this.teamModelDetail(profile));
          const installation = directory.connectionDetail(model);
          if (installation) facts.unshift(installation);
          if (account?.teamSubscription) facts.push(this.english ? 'Team subscription' : 'Abbonamento del team');
          else if (account?.accessPolicy?.permissions.rotate === false) facts.push(this.english?'Personal chat · fixed account':'Chat personale · account fisso');
          const effort = this.localReasoningDetail(model);
          if (effort && !option.disabled) facts.push(effort);
          if (!task && this.quotaLimitedChat(model)) facts.push(this.quotaFallbackLabel(pendingPolicy,model,!!accountId));
          else if (!inactive && !reason && (availability?.status === 'busy' || availability?.status === 'cooldown')) facts.push(availability.reason);
          text.append(this.el('small','model-choice-detail',facts.join(' · ')));
          if (canActivate) text.append(this.el('span','text-button',this.english?'Activate and use in chat':'Attiva e usa in chat'));
          option.append(text); option.addEventListener('click',()=>{if(!option.disabled)selectModel(model,option,error,undefined,false,canActivate);});
          return option;
        };
        for (const {section,items} of directory.group(registered,item => item.model)) {
          const {group, heading} = pickerGroup(section);
          heading.append(this.inferenceBadge(inferenceOrigin(provider)),this.sectionCount(items.length));
          for (const item of items) group.append(row(item));
          this.appendSwitchNotice(group);
          list.append(group);
        }
        if (historical.length) {
          const history=this.el('details','account-catalog-history'); history.open=historyOpen || !!words.length;
          history.append(this.el('summary','fine-print',this.english?`${historical.length} models absent from the latest catalogue`:`${historical.length} modelli non presenti nell’ultimo catalogo`));
          for (const item of historical) history.append(row(item)); list.append(history);
        }
        if (!registered.length) list.prepend(this.el('p','empty',words.length ? this.t('Nessun modello corrisponde alla ricerca.') : this.english
          ? 'No current models reported for this account. Refresh its catalogue or check its access; historical entries are retained.'
          : 'Nessun modello corrente rilevato per questo account. Aggiorna il suo catalogo o verifica l’accesso; lo storico resta conservato.'));
        if (focusedKey) Array.from(list.querySelectorAll<HTMLElement>('[data-model-key]')).find(element=>element.dataset.modelKey===focusedKey)?.focus({preventScroll:true});
        list.scrollTop=scroll;
        return;
      }
      updateResumeFooter?.(directory);
      const routes = source.filter(route => {
        if (resumeFor) return canResumeWith(route);
        const provider = this.provider(route.providerId), account = this.account(route.accountId);
        if (task && account?.accessPolicy?.permissions.orchestrate === false) return false;
        return this.usableRoute(route,taskWrites,!task) || !task && this.quotaLimitedChat(route) || !task && this.canUseSubscription(account) &&
          (this.includedCodex(provider) || provider?.claudeSubscription === true);
      });
      const selectedId = resumeFor ? resumeSelection?.id : task?.routeId ?? this.routeId;
      const pinnedRoute = resumeFor ? this.route(previousId) : this.routingOverrides.get(this.routingKey)?.strategy === 'pinned' ? this.route(this.routeId)
        : this.conversation?.accountSelection === 'pinned' ? this.route(this.conversation.routeId) : undefined;
      const archivedPersonal = !subject && this.operator ? source.filter(route => {
        const account = this.account(route.accountId);
        return route.archived && route.discoveryStatus === 'present' && canEditInferenceAccount(this.data, account, this.provider(route.providerId))
          && account?.status === 'ready' && !account.accessIssue && account.accessPolicy?.permissions.rotate === false
          && this.provider(route.providerId)?.enabled;
      }) : [];
      const originsByRoute = new Map([...routes, ...archivedPersonal].map(route => [route.id, inferenceOrigin(this.provider(route.providerId))]));
      const choices = (!task ? pickerModelChoices(this.data,routes,route => !compatibilityReason(route),selectedId,archivedPersonal)
        : modelChoices(this.data,routes,route => !compatibilityReason(route),selectedId,!task).map(choice=>({...choice,accessChoices:[choice]})))
        .map(choice => ({ ...choice, origins: new Set(choice.ids.map(id => originsByRoute.get(id) ?? 'endpoint')) }))
        .filter(choice => {
          const section = directory.sectionFor(choice.model);
          const keywords = [choice.label, choice.keywords, routeTerms(section,choice.model,this.english), this.provider(choice.model.providerId)?.inferenceDevice, ...choice.origins, choice.origins.has('local') ? this.t('Locale') : ''].join(' ').toLocaleLowerCase();
          return (!originFilter || choice.origins.has(originFilter)) && words.every(word => keywords.includes(word));
        });
      const teamCloud = !subject && !providerFilter && originFilter !== 'local' ? this.cloudCatalogueWithoutAccess(words) : [];
      const generators = !subject && !providerFilter && originFilter !== 'cloud' && this.canWrite && !this.readingSharedChat
        ? mediaChoices(this.data.mediaModels ?? [],words,this.english) : [];
      const modelCount = choices.length + generators.length + teamCloud.reduce((count, group) => count + group.models.length, 0);
      if (defaultCheck.parentElement) defaultCheck.parentElement.hidden = !!generators.length && generators.length === modelCount;
      summary.textContent = modelCount === 1 ? this.t('1 modello') : this.t`${modelCount} modelli`;
      list.replaceChildren();
      if (hasRouting && !words.length && !originFilter) {
        const run = this.stopTarget;
        if (run?.tasks.length) {
          const running = run.tasks.filter(task=>task.status==='running').length;
          activity.replaceChildren(this.el('summary','', (this.english?'Current turn':'Turno attuale') + (running
            ? ' · ' + running + (this.english?' active':' in corso') : ' · '+run.phase)),
            turnOrchestration(this.document,this.english,run,this.data));
          list.append(activity);
        }
        if (changingPersonalModel) {
          list.append(this.el('p','fine-print model-policy-summary', this.english
            ? 'The current account is fixed. Select a compatible model to use smart management.'
            : 'Il profilo attuale usa un account fisso. Scegli un modello compatibile per usare la gestione intelligente.'));
        }
      }
      if (!subject && !accountId && !providerFilter && !originFilter && this.data.teamModels && words.every(word => 'modello automatico automatic model auto'.includes(word))) {
        const option = this.el('button', 'model-option team-auto-option' + (this.automaticModel ? ' selected' : ''));
        option.type = 'button'; option.dataset.modelKey = 'team-auto'; option.setAttribute('aria-pressed', String(this.automaticModel));
        const description = this.el('span', 'model-choice-text');
        description.append(this.el('strong', 'model-choice-name', this.t('Modello automatico')),
          this.el('small', 'model-choice-detail', this.t('Sceglie un modello autorizzato in base alla richiesta.')));
        if (pendingPolicy.intelligent) {
          const policy = pendingPolicy.intelligent;
          description.append(this.el('small','model-choice-detail',[
            this.intelligenceLabel(policy),
            policy.saveQuota && policy.preference !== 'local-only' && (this.english ? 'Cloud quota protection' : 'Risparmio quote cloud'),
            policy.parallel && (this.english ? 'Parallel work' : 'Attività parallele')
          ].filter(Boolean).join(' · ')));
        }
        const base = this.route(this.data.conversationDefaults?.preferredRouteId);
        const planner = this.route(this.data.defaultMissionPlannerRouteId);
        const sameDefault = base && planner && base.providerId === planner.providerId && base.model === planner.model &&
          base.mayaAbliteration?.baseModel === planner.mayaAbliteration?.baseModel;
        if (sameDefault) {
          const name = directory.modelLabel(base, base.label);
          description.append(this.el('small','model-choice-detail',this.english ? `Chat and planning · ${name}` : `Chat e pianificazione · ${name}`));
        } else {
          if (base) description.append(this.el('small', 'model-choice-detail', this.t`Conversazioni · base ${directory.modelLabel(base, base.label)}`));
          if (planner) description.append(this.el('small', 'model-choice-detail', this.t`Pianificazione missioni · preferito ${directory.modelLabel(planner, planner.label)}`));
        }
        option.append(description);
        option.addEventListener('click', () => { void this.formAction(option, error, async () => {
          if (!current() || !validateRouting()) return;
          const intelligent = pendingPolicy.strategy === 'pinned' ? this.data?.user.intelligence ?? defaultIntelligence() : pendingPolicy.intelligent;
          const policy: RoutingDraft = { ...pendingPolicy, intelligent, waitOnly:undefined, strategy:'auto', accountSelection:intelligent || pendingPolicy.fallbackRouteIds.length ? undefined : 'same-model', intentRouting:true, fallbackRouteIds:[...pendingPolicy.fallbackRouteIds] };
          if (defaultCheck.checked && this.project && this.canWrite) {
            const saved = await this.api.request<Project>('PATCH', `/api/projects/${encodeURIComponent(this.project.id)}`, { routing: policy });
            if (!current() || this.project?.id !== saved.id) return;
            this.project.routing = saved.routing;
          }
          if (this.conversation && ((editedPolicy && policy.intelligent) || (!policy.intelligent && this.conversation.intelligence))) {
            await saveChatIntelligence(policy.intelligent);
            if (!current()) return;
          }
          this.nextRouting.delete(this.routingKey); this.routingOverrides.set(this.routingKey, policy); this.saveDraft(); dialog.close(); this.updateComposer();
        }); });
        list.append(option);
      }
      const chat = this.chatSections();
      for (const {section,items} of directory.group(choices,choice => choice.model)) {
        const {group, heading} = pickerGroup(section);
        const sectionOrigins = new Set(items.flatMap(item => [...item.origins]));
        if (sectionOrigins.size === 1) heading.append(this.inferenceBadge(sectionOrigins.values().next().value!));
        chat.add(group,section.title,items.length,section.order);
        for (const choice of items) {
          const personalChoices=choice.accessChoices.filter(item=>this.account(item.model.accountId)?.accessPolicy?.permissions.rotate===false);
          let directAntigravity: ModelChoice | undefined;
          if (!task && !accountId && this.provider(choice.model.providerId)?.kind === 'antigravity') {
            const active = personalChoices.filter(item=>!item.archivedCatalogueEntry && item.compatible && item.eligibleAccounts > 0 && !accountModelReason(item.model));
            const preferred = pinnedRoute && personalChoices.find(item=>item.model.providerId === pinnedRoute.providerId && item.model.accountId === pinnedRoute.accountId);
            directAntigravity = preferred ? active.find(item=>item === preferred) : active.length === 1 ? active[0] : undefined;
          }
          const teamProfiles = task || accountId ? [] : choice.accessChoices.filter(item =>
            this.account(item.model.accountId)?.teamSubscription && !item.archivedCatalogueEntry && item.compatible && !accountModelReason(item.model));
          const directTeam = teamProfiles.find(item => item.eligibleAccounts > 0 && !this.quotaLimitedChat(item.model)) ??
            teamProfiles.find(item => this.quotaLimitedChat(item.model));
          const direct = directTeam ?? directAntigravity;
          const model = direct?.model ?? choice.model;
          const provider = this.provider(model.providerId), codex = this.includedCodex(provider), claude = provider?.claudeSubscription === true;
          const local = inferenceOrigin(provider) === 'local';
          const needsAccessChoice=!task && !accountId && !claude && !direct && personalChoices.length>0 && (!codex || choice.accessChoices.length > 1 || !!choice.archivedCatalogueEntry);
          const automaticChoices=choice.accessChoices.filter(item=>!personalChoices.includes(item));
          const selected = Boolean(selectedId && choice.ids.includes(selectedId));
          const option = this.el('button','model-option' + (selected ? ' selected' : ''));
          option.type = 'button'; option.dataset.modelKey = choice.key; option.dataset.routeId = model.id;
          const chatAccess = needsAccessChoice && (resumeFor || this.fixedPersonalChat(model) || this.requestIntent().mode !== 'mission');
          const quotaSelection = !task && this.quotaLimitedChat(model);
          option.setAttribute('aria-pressed',String(selected)); option.disabled = !chatAccess && !quotaSelection && (!choice.compatible || !choice.eligibleAccounts);
          const text = this.el('span','model-choice-text');
          const title = this.el('strong','model-choice-name',directory.modelLabel(model, sectionModelLabel(choice.label,section)));
          const tags = this.el('span','model-choice-tags');
          if (sectionOrigins.size > 1) for (const origin of choice.origins) tags.append(this.inferenceBadge(origin));
          for (const tag of choice.tags.filter(tag => tag !== 'LOCAL')) {
            const chip=this.el('span','model-choice-tag tag-'+tag.toLowerCase(),tag);
            if (tag === 'SOTA' || tag === 'FAST') chip.title=this.t('Categoria del catalogo, non una misura di qualità o velocità. Il router usa soltanto le stime esplicite disponibili.');
            tags.append(chip);
          }
          const head = this.el('span','model-choice-head');head.append(title,tags);
          const detail = this.el('small','model-choice-detail');
          const facts: string[] = [];
          const provenance = new Set(choice.ids.map(id => {
            const route = this.route(id);
            return route && directory.connectionDetail(route);
          }));
          for (const label of provenance) if (label) facts.push(label);
          const windows = new Set(choice.ids.map(id => this.route(id)?.contextWindow));
          if (windows.size === 1 && model.contextWindow) facts.push(this.windowDescription(model) + ' · ' + this.formatNumber(model.contextWindow));
          const profile = this.data.teamModels?.[model.id];
          if (profile) facts.push(this.teamModelDetail(profile));
          const report = needsAccessChoice ? undefined : this.availability(model.id, !task);
          const access = this.account(model.accountId)?.accessPolicy;
          const blocked = access?.permissions.interactive === false ? access.reason : report?.reason;
          if (!choice.compatible && !chatAccess) facts.push(compatibilityReason(automaticChoices[0]?.model ?? model) ?? this.nativeWorkspaceReason());
          else if (option.disabled && report?.lifecycleUncertain && blocked === report.reason) {
            option.classList.add('switch-blocked');
            facts.push(this.english ? 'Quarantined' : 'In quarantena');
          }
          else if (option.disabled && !needsAccessChoice && blocked) facts.push(blocked);
          else if(needsAccessChoice) {
            const automaticAccounts=automaticChoices.reduce((sum,item)=>sum+item.eligibleAccounts,0);
            if(automaticAccounts)facts.push(this.english?`${automaticAccounts} automatic accounts`:`${automaticAccounts} account automatici`);
            const profiles = personalChoices.length === 1 ? (this.english ? '1 personal profile' : '1 profilo personale') : (this.english ? `${personalChoices.length} personal profiles` : `${personalChoices.length} profili personali`);
            facts.push(profiles);
            if (personalChoices.some(item=>item.archivedCatalogueEntry)) facts.push(this.english?'activation required':'da attivare');
            const current=personalChoices.find(item=>item.ids.includes(this.routeId));
            if(current)facts.push((this.english?'Current profile: ':'Profilo attuale: ')+this.account(current.model.accountId)?.label);
            if(choice.busy)facts.push(this.t('Occupato'));
          } else if (claude || direct) {
            if (directTeam) facts.push(this.english ? 'Team subscription' : 'Abbonamento del team');
            else facts.push(claude ? (this.english ? 'Personal subscription · direct chat' : 'Abbonamento personale · chat diretta') : this.english ? 'Direct chat' : 'Chat diretta');
            const availability = direct ?? choice;
            if (availability.busy) facts.push(this.t('Occupato'));
            if (availability.queue) facts.push(this.t`${availability.queue} in coda`);
          } else if (local) {
            const effort = this.localReasoningDetail(model);
            if (effort && !option.disabled) facts.push(effort);
            if (choice.busy) facts.push(this.t('Occupato'));
            else if (report?.status === 'cooldown') facts.push(report.reason);
            else if (option.disabled) facts.push(this.t('Al momento non disponibile'));
            if (choice.queue) facts.push(this.t`${choice.queue} in coda`);
          } else {
            if (codex) facts.push(this.account(model.accountId)?.codexExtraCreditsEnabled
              ? (this.english ? 'Direct chat · extra credits allowed' : 'Chat diretta · crediti extra consentiti')
              : (this.english ? 'Included subscription · direct chat' : 'Abbonamento incluso · chat diretta'));
            else if (this.account(model.accountId)?.accessPolicy?.permissions.rotate === false) facts.push(this.english ? 'Personal access · fixed account' : 'Accesso personale · account fisso');
            facts.push(choice.eligibleAccounts === 1 ? this.t('1 account abilitato') : this.t`${choice.eligibleAccounts} account abilitati`);
            if (choice.observedAvailable) facts.push(this.t`${choice.observedAvailable} con quota verificata`);
            if (choice.manualAvailable) facts.push(this.t`${choice.manualAvailable} con quota dichiarata`);
            if (choice.unreported) facts.push(this.t`${choice.unreported} con quota ignota`);
            if (choice.eligibleAccounts && !choice.unreported && !choice.observedAvailable && !choice.manualAvailable) facts.push(this.t('Quota in attesa'));
            if (choice.busy) facts.push(this.t('Occupato'));
            if (choice.queue) facts.push(this.t`${choice.queue} in coda`);
          }
          if (!option.disabled && !needsAccessChoice && !quotaSelection && !choice.busy && !choice.queue && report?.status !== 'cooldown') {
            const state = this.routeState(model,report);
            if (state && !facts.includes(state)) facts.push(state);
          }
          if (hasRouting && pendingPolicy.intelligent?.preference === 'local-only' && !local) {
            option.disabled = true;
            facts.push(this.english ? 'Excluded by Local only' : 'Escluso da Solo locale');
          } else if (quotaSelection && !needsAccessChoice) facts.push(this.quotaFallbackLabel(pendingPolicy,model,!!accountId));
          if (claude && defaultCheck.checked) facts.push(this.t('La scelta vale per la chat corrente.'));
          if (report && (report.externalActiveRequests !== undefined || report.externalQueuedRequests !== undefined)) facts.push(this.t`Motore: ${report.externalActiveRequests ?? '—'} attive · ${report.externalQueuedRequests ?? '—'} in coda`);
          detail.textContent = facts.join(' · ');
          text.append(head);
          if (facts.length) text.append(detail);
          option.append(text);
          if (selected) { const check = this.el('span','check');check.append(this.icon('check'));option.append(check); }
          option.addEventListener('click', () => {
            if (option.disabled) return;
            if(needsAccessChoice) {
              if (validateRouting()) chooseAccess(choice.label,choice.accessChoices,option);
            }
            else selectModel(model,option);
          });
          group.append(option);
        }
        this.appendSwitchNotice(group);
      }
      for (const group of teamCloud) {
        const {group: section, heading} = pickerGroup({id:group.id,title:group.label,order:0});
        heading.append(this.inferenceBadge('cloud'));
        for (const model of group.models) {
          const item = this.el('button','model-option'); item.type = 'button'; item.disabled = true;
          const text = this.el('span','model-choice-text');
          text.append(this.el('strong','model-choice-name',model),this.el('small','model-choice-detail',this.cloudCatalogueStatus()));
          item.append(text); section.append(item);
        }
        if (!group.models.length) section.append(this.el('p','fine-print',this.cloudCatalogueStatus()));
        chat.add(section,group.label,group.models.length);
      }
      const claudeHandoff = !teamCloud.some(group=>group.provider==='claude') && this.data.includedUsageOnly && !this.connectedClaudeSubscription && !subject && !accountId && !providerFilter && this.canWrite &&
        (!originFilter || originFilter === 'cloud') && this.matchesClaudeHandoff(words);
      if (claudeHandoff) {
        const {group: section, heading} = pickerGroup({ id:'claude:subscription', title:'Claude Code', order:0 });
        heading.append(this.inferenceBadge('cloud'));
        section.append(this.claudeHandoffAction(() => dialog.close()));
        chat.add(section,'Claude Code',0);
      }
      chat.appendTo(list);
      if (generators.length) list.append(catalogHeading(this.document,'creative',this.english));
      for (const {section,items} of this.creativeSections(generators)) {
        const {group,heading} = pickerGroup(section);
        heading.append(this.inferenceBadge('local'),this.sectionCount(items.length));
        const hint = this.t('La scelta vale per il prossimo messaggio. Il modello della chat resta attivo.');
        group.append(this.el('p','media-hint fine-print',hint));
        for (const model of items) {
          const selected = this.mediaChoice?.key === this.routingKey && this.mediaChoice.id === model.id;
          const option = this.el('button','model-option' + (selected ? ' selected' : ''));
          option.type = 'button';
          option.disabled = selectionPending || this.sending;
          option.dataset.modelKey = 'media:' + model.id;
          option.dataset.mediaModelId = model.id;
          option.setAttribute('aria-pressed',String(selected));
          const text = this.el('span','model-choice-text');
          text.append(this.el('strong','model-choice-name', model.name),
            this.el('small','model-choice-detail',mediaDetails(model,this.english)));
          option.append(text);
          if (selected) {
            const check = this.el('span','check');
            check.append(this.icon('check'));
            option.append(check);
          }
          option.addEventListener('click', () => {
            if (!current() || option.disabled || selectionPending || this.sending) return;
            this.mediaChoice = selected ? undefined : {key:this.routingKey,id:model.id};
            dialog.close();
            this.updateComposer();
            this.q('#message-input').focus();
          });
          group.append(option);
        }
        list.append(group);
      }
      if (!choices.length && !generators.length && !claudeHandoff && !teamCloud.length) list.append(this.el('p','empty',words.length || originFilter ? this.t('Nessun modello corrisponde alla ricerca o al filtro.')
        : resumeFor ? this.english ? 'No other chat model is currently available.' : 'Al momento non ci sono altri modelli disponibili per questa chat.'
        : this.t('Nessun modello collegato per questo ruolo. Aggiungine uno: accesso e discovery sono guidati.')));
      if (choices.some(choice => choice.accessChoices.some(access => !access.compatible && !this.routeCompatible(access.model)))) {
        const hint = this.el('p','fine-print',this.nativeWorkspaceReason());
        if (this.canConfigureTeam() && !this.usesEditorWorkspace) hint.append(' ', this.button(this.t('Configura workspace'), () => { dialog.close(); this.projectDialog(this.project, 'execution'); }, {className:'text-button'}));
        list.append(hint);
      }
      if (focusedKey) Array.from(list.querySelectorAll<HTMLElement>('[data-model-key]')).find(element => element.dataset.modelKey===focusedKey)?.focus({preventScroll:true});
      list.scrollTop=scroll;
    };
    search.addEventListener('input',() => { list.scrollTop = 0; render(); });
    this.modelPickerRender=render;
    dialog.addEventListener('close',()=>{if(this.modelPickerRender===render)this.modelPickerRender=undefined;},{once:true});
    if (hasRouting) {
      const actions = this.el('div', 'model-choice-footer model-policy-footer');
      actions.append(this.button(this.t('Scegli un modello'), () => showPane(0, true), {className:'button subtle',icon:'back'}));
      if (!changingPersonalModel && (this.route(this.routeId) || this.automaticModel)) {
        const commit = (temporary:boolean) => {
          if (!current() || !validateRouting()) return;
          const policy = structuredClone(pendingPolicy);
          // The picker changes availability rules, independently of the
          // automatically selected first model. A pin requires a real model.
          policy.intentRouting = this.automaticModel && policy.strategy !== 'pinned';
          if (policy.strategy === 'pinned') policy.waitOnly = true;
          if (policy.strategy === 'pinned' && this.automaticModel) {
            showPane(0,true);
            this.toast(this.english ? 'Choose the model to wait for.' : 'Scegli il modello da attendere.');
            return;
          }
          const finish = () => {
            if (!current()) return;
            if (temporary) this.nextRouting.set(dialogScope,policy);
            else {
              this.nextRouting.delete(dialogScope);
              this.routingOverrides.set(dialogScope,policy);
              this.saveDraft();
            }
            dialog.close(); this.updateComposer();
            this.toast(temporary ? this.english ? 'Applies to the next turn only.' : 'Regole attive solo per il prossimo turno.'
              : this.t('Regole attive per i prossimi messaggi di questa conversazione.'));
          };
          if (temporary || !this.conversation || !policy.intelligent && !this.conversation.intelligence) return finish();
          return this.formAction(apply,error,async () => {
            await saveChatIntelligence(policy.intelligent);
            finish();
          });
        };
        const apply = this.button(this.t('Applica alla chat'), () => commit(false), {className:'button primary',icon:'check'});
        const once = this.button(this.english ? 'Next turn only' : 'Solo prossimo turno',() => commit(true),{className:'button subtle'});
        actions.append(once,apply);
        if (this.nextRouting.has(dialogScope) || this.conversation?.intelligence || this.routingOverrides.has(dialogScope)) {
          const reset = this.button(this.english ? 'Use inherited rules' : 'Usa le regole predefinite', () => this.formAction(reset,error,async () => {
            if (!current()) return;
            if (this.conversation?.intelligence) await saveChatIntelligence(undefined);
            if (!current()) return;
            this.nextRouting.delete(dialogScope);
            this.routingOverrides.delete(dialogScope);
            this.saveDraft(); dialog.close(); this.updateComposer();
          }), {className:'text-button'});
          policyContent.append(reset);
        }
      } else {
        actions.prepend(this.el('p', 'fine-print', this.t('Per applicare le regole, scegli un modello compatibile.')));
      }
      policyPane.append(actions);
    }
    const footerActions = this.el('div','model-footer-actions');
    const scopedAccount = this.account(accountId), scopedProvider = this.provider(scopedAccount?.providerId);
    if (scopedAccount && scopedProvider && canEditInferenceAccount(this.data, scopedAccount, scopedProvider)) {
      const refresh = this.button(this.t('Aggiorna catalogo'), () => this.formAction(refresh,error,async () => {
        if (!current() || !canEditInferenceAccount(this.data, this.account(scopedAccount.id), scopedProvider)) return;
        await this.refreshCatalog(scopedAccount);
        if (current()) render();
      }),{className:'button small subtle',icon:'refresh'});
      const details = this.el('details','advanced');
      details.append(this.el('summary','',this.english?'Account options':'Opzioni account'),refresh,this.button(this.t('Modifica'),()=>{if(current())this.editAccountDialog(scopedProvider,scopedAccount);},{className:'button small subtle'}));
      footer.append(details);
    } else if (!resumeFor && !accountId && this.canWrite) footerActions.append(this.button(this.t('Collega un account'),()=>{this.connectionDialog();},{className:'button small subtle',icon:'plug'}));
    if (providerFilter) footer.append(this.button(this.t('Tutti i modelli'),()=>{dialog.close();this.modelDialog();},{className:'text-button'}));
    if (footerActions.childNodes.length) footer.append(footerActions);
    defaultCheck.addEventListener('change', render);
    render();search.focus();
    if (hasRouting && !providerFilter && this.canWrite && !this.readingSharedChat) {
      const currentChat = this.conversationId ? '?conversationId=' + encodeURIComponent(this.conversationId) : '';
      void this.api.request<{models:Bootstrap['mediaModels']}>('GET','/api/media' + currentChat).then(({models}) => {
        if (!current() || !this.data || !Array.isArray(models) ||
            JSON.stringify(this.data.mediaModels ?? []) === JSON.stringify(models)) return;
        this.data.mediaModels = models;
        this.updateComposer();
        render();
      },() => { /* Keep the last coordinator catalogue when a refresh is unavailable. */ });
    }
  }

  private matchesClaudeHandoff(words: string[]): boolean {
    const text = ['Claude Code', ...claudeSubscriptionModels.map(model => model.label)].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  }

  private claudeHandoffAction(beforeOpen?: () => void): HTMLElement {
    const action = this.el('div', 'catalog-coverage');
    action.append(this.el('span', 'fine-print', this.english ? 'Official Claude session · separate history' : 'Sessione ufficiale Claude · cronologia separata'),
      this.button(this.english ? 'Open Claude Code' : 'Apri Claude Code', () => { beforeOpen?.(); this.claudeSubscriptionDialog(); }, {className:'button small',icon:'terminal'}));
    return action;
  }

  private claudeSubscriptionDialog(origin?: ConversationMenuPosition): void {
    const english = this.english;
    const epoch = this.identityEpoch;
    const draft = this.view === 'control' && this.project ? this.q<HTMLTextAreaElement>('#message-input').value : '';
    const {dialog, body} = this.modal(english ? 'Open Claude Code' : 'Apri Claude Code', english ? 'Official Claude session' : 'Sessione ufficiale Claude');
    if (origin) this.enableConversationBack(dialog, origin);
    const model = this.select([{value:'',label:english ? 'Claude default' : 'Predefinito da Claude'},
      ...claudeSubscriptionModels.map(item => ({value:item.id,label:item.label}))], '');
    const chosen = () => claudeModelVersion(model.value);
    const error = this.el('p','form-error'); error.hidden = true;
    const actions = this.el('div','dialog-actions');
    const official = this.el('a','button subtle',english ? 'Open Claude Code on the web' : 'Apri Claude Code sul web');
    official.href = 'https://claude.ai/code'; official.target = '_blank'; official.rel = 'noopener noreferrer';
    const usage = this.el('a','text-button',english ? 'Usage settings on Claude' : 'Impostazioni utilizzo su Claude');
    usage.href = 'https://claude.ai/settings/usage'; usage.target = '_blank'; usage.rel = 'noopener noreferrer';
    body.append(this.el('p','',english ? 'Open the official Claude Code session with your subscription. The conversation continues in Claude.'
      : 'Apri la sessione ufficiale di Claude Code con il tuo abbonamento. La conversazione continua in Claude.'),
    this.field(english ? 'Model for the terminal session' : 'Modello per la sessione terminale',model));
    if (this.api.openClaudeSubscription) {
      if (this.api.claudeHostStatus) {
        const indicator = this.el('p','fine-print claude-host-status',english ? 'Checking Claude Code on the VS Code host…' : 'Controllo Claude Code sulla macchina di VS Code…');
        indicator.setAttribute('role','status');
        body.append(indicator);
        const messages = english ? {
          'signed-in': 'Personal Claude subscription signed in on this machine.',
          'sign-in-required': 'Sign in with your Claude subscription on this machine using claude auth login.',
          'not-installed': 'Install Claude Code on the machine connected to VS Code.',
          'workspace-untrusted': 'Trust the workspace in VS Code to use Claude Code here.',
          unknown: 'This VS Code host could not read the Claude Code sign-in status.',
        } : {
          'signed-in': 'Abbonamento personale Claude collegato su questa macchina.',
          'sign-in-required': 'Accedi con il tuo abbonamento Claude su questa macchina usando claude auth login.',
          'not-installed': 'Installa Claude Code sulla macchina collegata a VS Code.',
          'workspace-untrusted': 'Rendi attendibile la cartella in VS Code per usare Claude Code qui.',
          unknown: 'VS Code non ha potuto leggere lo stato di accesso a Claude Code su questa macchina.',
        };
        void this.api.claudeHostStatus().catch(() => 'unknown' as const).then(result => {
          if (dialog.isConnected && dialog.open) indicator.textContent = messages[result] ?? messages.unknown;
        });
      }
      const start = (remoteControl: boolean, label: string) => {
        const button = this.button(label, () => this.formAction(button,error,async () => {
          if (await this.api.openClaudeSubscription!(chosen()?.id, remoteControl)) dialog.close();
        }), {className:remoteControl ? 'button subtle' : 'button primary',icon:'terminal'});
        return button;
      };
      body.append(this.el('p','fine-print',english ? 'Remote Control continues the integrated terminal session from Claude on the web.'
        : 'Controllo remoto continua la sessione del terminale integrato dal sito di Claude.'));
      actions.append(start(false, english ? 'Open in terminal' : 'Apri nel terminale'),
        start(true, english ? 'Start Remote Control' : 'Avvia Controllo remoto'));
    } else {
      const remote = this.input('checkbox');
      const command = () => {
        const version = chosen();
        return ['claude', ...(remote.checked ? ['--remote-control'] : []), ...(version ? ['--model',version.upstreamId] : [])].join(' ');
      };
      const code = this.el('code','provider-url',command());
      const syncCommand = () => { code.textContent = command(); };
      remote.addEventListener('change',syncCommand); model.addEventListener('change',syncCommand);
      body.append(this.el('p','fine-print',english ? 'Run the command in your personal SSH session. With Remote Control, open the link shown in the terminal.'
        : 'Esegui il comando nella tua sessione SSH personale. Con Controllo remoto, apri il collegamento mostrato dal terminale.'),
      this.field(english ? 'Turn on Remote Control' : 'Attiva Controllo remoto',remote),code);
      const copy = this.button(english ? 'Copy command' : 'Copia comando',() => this.formAction(copy,error,async () => {
        await this.document.defaultView!.navigator.clipboard.writeText(command());
        this.toast(english ? 'Command copied.' : 'Comando copiato.');
      }),{className:'button primary',icon:'copy'});
      actions.append(copy);
    }
    actions.append(official);
    if (draft.trim()) {
      const copyDraft = this.button(english ? 'Copy draft text' : 'Copia testo della bozza', () => this.formAction(copyDraft,error,async () => {
        if (epoch !== this.identityEpoch) return;
        if (this.api.copyText) await this.api.copyText(draft);
        else await this.document.defaultView!.navigator.clipboard.writeText(draft);
        this.toast(english ? 'Draft copied. Paste it in Claude Code.' : 'Bozza copiata. Incollala in Claude Code.');
      }), {className:'button subtle',icon:'copy'});
      actions.append(copyDraft);
    }
    body.append(usage,error,actions);
  }

  private personalCliDialog(name: string, model: string | undefined, command: string, billing: string,
    usageUrl: string, open: (() => Promise<boolean>) | undefined, origin: ConversationMenuPosition): void {
    const english = this.english;
    const { dialog, body } = this.modal(english ? `Open ${name}` : `Apri ${name}`, model);
    this.enableConversationBack(dialog, origin);
    const actions = this.el('div', 'dialog-actions');
    const error = this.el('p', 'form-error'); error.hidden = true;
    const settings = this.el('a', 'text-button', english ? 'Usage settings' : 'Impostazioni utilizzo');
    settings.href = usageUrl; settings.target = '_blank'; settings.rel = 'noopener noreferrer';
    if (open) {
      body.append(this.el('p', '', english ? 'Use your personal login in the integrated terminal on the current VS Code host.'
        : 'Usa il tuo login personale nel terminale integrato, sulla macchina collegata a VS Code.'));
      const start = this.button(english ? 'Open in terminal' : 'Apri nel terminale', () => this.formAction(start, error, async () => {
        if (await open()) dialog.close();
      }), { className: 'button primary', icon: 'terminal' });
      actions.append(start);
    } else {
      const workspace = this.data?.executionContexts?.find(item => item.projectId === this.projectId);
      body.append(this.el('p', '', english
        ? 'Run this command in your personal SSH session to open a separate Codex session.'
        : 'Esegui il comando nella tua sessione SSH personale per aprire una sessione Codex separata.'));
      if (workspace?.directory) {
        const target = workspace.target;
        const label = target && (this.serverLabels.target(target.id) ?? target.label);
        body.append(this.el('p', 'fine-print', [label, workspace.directory].filter(Boolean).join(' · ')));
      }
      body.append(this.el('code', 'provider-url', command));
      const copy = this.button(english ? 'Copy command' : 'Copia comando', () => this.formAction(copy, error, async () => {
        await this.document.defaultView!.navigator.clipboard.writeText(command);
        this.toast(english ? 'Command copied.' : 'Comando copiato.');
      }), { className: 'button primary', icon: 'copy' });
      actions.append(copy);
    }
    body.append(this.el('p', 'fine-print', billing), settings, error, actions);
  }

  private connectionDialog(existing?: Provider, initialPreset?: 'anthropic' | 'claude-cli', origin?: ConversationMenuPosition): void {
    if (!this.data || !this.canWrite) return;
    const title = existing
      ? (this.english ? 'Add an account · ' : 'Aggiungi account · ') + this.inferenceConnectionName(existing) : this.t('Collega un account');
    const { dialog, body } = this.modal(title, undefined, 'connection-dialog');
    if (origin) this.enableConversationBack(dialog, origin);
    mountConnectionWizard({ body, dialog, api: this.api, data: this.data, existing, initialPreset,
      openClaudeSubscription: () => {
        if (this.connectedClaudeSubscription) {
          this.catalogFamily = 'service:claude-cli'; this.catalogKind = '';
          this.catalogQuery = '';
          this.setView('models');
        } else this.claudeSubscriptionDialog();
      },
      canUse: (model, provider) => !((model.effectiveCapabilities ?? model.capabilities).includes('embedding') && !(model.effectiveCapabilities ?? model.capabilities).includes('chat')) && ((provider.kind !== 'antigravity' && provider.kind !== 'codex') || (this.operator && (provider.kind !== 'antigravity' || this.data?.workbenchFeatures?.isolatedAntigravityText === true) && this.routeCompatible(model))),
      connected: async (result, routeId) => {
        await this.refresh();
        const route = this.route(routeId);
        if (route && this.usableRoute(route) && this.routeCompatible(route)) {
          this.routeId = route.id;
          if (this.fixedPersonalChat(route)) this.setShortcutScope(true);
          this.recordShortcutSelection(route); this.saveDraft();
        }
        this.updateComposer(); this.renderActivity(); this.toast(this.t`${result.provider.label}: ${result.models.length} modelli nel catalogo.`);
      },
      login: (accountId, fallback) => this.startAccountLogin(accountId, fallback),
    });
  }

  private modelSettingsDialog(model: ModelRoute): void {
    const { dialog, body } = this.modal(this.inferenceModelLabel(model) ?? model.label, this.t('Stato del collegamento, prove osservate e impostazioni del modello.'), 'model-settings-dialog');
    const identity = this.el('dl','model-settings-identity');
    const identifier = this.el('dd'); identifier.append(this.el('code','',model.model));
    identity.append(this.el('dt','',this.t('Modello')), identifier);
    if (model.searchAliases?.length) identity.append(this.el('dt','','Alias'),this.el('dd','',model.searchAliases.join(' · ')));
    if (model.contextWindow) identity.append(this.el('dt','',this.windowDescription(model)),
      this.el('dd','',this.formatNumber(model.contextWindow) + (this.english ? ' tokens' : ' token')));
    const efforts = this.reasoningLevels(model);
    if (efforts.length) {
      identity.append(this.el('dt','',this.t('Ragionamento')),this.el('dd','',efforts.map(level => this.reasoningLabel(level,model)).join(', ')));
    }
    body.append(identity);
    const health = this.el('div');
    const currentHealth = this.data?.connectionHealth?.find(item => item.routeId === model.id);
    let clearVerification: HTMLButtonElement | undefined;
    const drawHealth = (value?: RouteReadiness) => {
      if (clearVerification) clearVerification.hidden = !value?.checkedAt;
      if (!value) {
        health.replaceChildren(this.info(this.t('Nessuna prova disponibile per questo collegamento.')));
        return;
      }
      const report = readinessElement(this.document, value);
      report.classList.add('advanced');
      report.toggleAttribute('open', !!health.querySelector('details[open]'));
      health.replaceChildren(report);
    };
    body.append(health);
    const provider = this.provider(model.providerId), native = provider && ['codex', 'antigravity'].includes(provider.kind);
    const editable = canEditInferenceAccount(this.data, this.account(model.accountId), provider);
    if (native) {
      const access = providerAccessNotice(this.document, provider!, this.account(model.accountId), this.data?.includedUsageOnly); if (access) body.append(access);
      body.append(this.info(provider?.kind === 'antigravity'
        ? (this.english ? 'Personal interactive use requires the official runtime and the isolated environment verified by the coordinator. A valid login does not grant orchestration, delegation or automatic rotation.' : 'L’uso personale interattivo richiede il runtime ufficiale e l’ambiente isolato verificato dal coordinator. Il login valido non autorizza orchestrazione, deleghe o rotazione automatica.')
        : this.t('Le capacità del runtime vengono osservate durante una conversazione nel workspace autorizzato.')));
    }
    else if (provider?.kind === 'claude-cli') {
      if (!currentHealth || currentHealth.stage === 'unknown' || currentHealth.stage === 'catalog') {
        body.append(this.info(this.english ? 'Start a direct chat with this model to verify access.' : 'Avvia una chat diretta con questo modello per verificare l’accesso.'));
      }
    }
    else if (this.canWrite && ((model.effectiveCapabilities ?? model.capabilities).includes('chat') || (!model.capabilities.length && (!model.capabilitySource || model.capabilitySource==='unknown')))) {
      const probes = this.el('div', 'model-probe-actions');
      for (const [tools, label] of [[false, this.t('Prova risposta')], [true, this.t('Prova chiamata tool')]] as const) {
        const button = this.button(label, async () => {
          const value = await this.api.request<RouteReadiness>('POST', `/api/models/${encodeURIComponent(model.id)}/verify`, { tools });
          drawHealth(value); await this.refresh();
        }, { icon: 'check' }); probes.append(button);
      }
      if (editable) {
        clearVerification = this.button(this.english ? 'Clear verification' : 'Azzera verifica', async () => {
          const value = await this.api.request<RouteReadiness>('DELETE', `/api/models/${encodeURIComponent(model.id)}/verify`);
          drawHealth(value); await this.refresh();
        });
        probes.append(clearVerification);
      }
      body.append(this.el('p', 'fine-print', this.t('La prova usa il modello e può consumare quota o caricarlo sul nodo. Il tool di prova non esegue comandi né modifica file.')), probes);
    }
    drawHealth(currentHealth);
    if (!this.operator || !editable) return;
    const form = this.el('form');
    const details = this.el('details', 'advanced model-routing');
    details.append(this.el('summary', '', this.t('Impostazioni e stime di routing')));
    const label = this.input('text', model.label);
    const context = this.input('number', model.contextWindowSource ? '' : model.contextWindow?.toString() ?? '', model.contextWindow?.toString() ?? this.t('Non dichiarato'));
    const limit = model.configuredContextWindow;
    context.min = String(Math.min(4096, limit ?? 4096));
    context.max = String(limit ?? 2000000);
    context.readOnly = context.min === context.max;
    context.required = !!limit && !context.readOnly;
    const hint = !limit ? undefined : context.readOnly
      ? (this.english ? 'Fixed by the engine.' : 'Valore fissato dal motore.')
      : (this.english ? `You can set a lower limit. The engine allows up to ${this.formatNumber(limit)} tokens.`
        : `Puoi impostare un limite inferiore. Il motore supporta fino a ${this.formatNumber(limit)} token.`);
    const fields = this.el('div','form-grid');
    fields.append(this.field(this.t('Nome visibile'), label), this.field(this.t('Finestra di contesto, token'), context, hint));
    const capabilities = this.el('fieldset','model-capabilities');
    capabilities.append(this.el('legend','',this.t('Capacità del modello')));
    const choices = this.el('div','resource-checkboxes');
    for (const [capability, title] of [['chat', this.t('Conversazione')], ['tools', this.t('Supporto tool dichiarato')], ['embedding', 'Embedding'], ['vision', this.t('Visione')]] as const) {
      const row = this.el('label', 'check-row');
      const check = this.input('checkbox'); check.value = capability; check.checked = model.capabilities.includes(capability);
      row.append(check, this.document.createTextNode(title)); choices.append(row);
    }
    capabilities.append(choices, this.el('p', 'fine-print', this.t('Dichiarare una capacità non la rende verificata. Le prove restano visibili separatamente.')));
    details.append(fields, capabilities);
    const estimate = model.routingEstimate, enabled = this.input('checkbox'); enabled.checked = !!estimate;
    const switchRow = this.el('label', 'check-row'); switchRow.append(enabled, this.document.createTextNode(this.t('Usa stime esplicite di costo e velocità')));
    const estimates = this.el('fieldset', 'form-grid model-estimates');
    estimates.setAttribute('aria-label', this.t('Usa stime esplicite di costo e velocità'));
    const currency = this.select([{ value: 'EUR', label: 'EUR' }, { value: 'USD', label: 'USD' }, ...(estimate && !['EUR', 'USD'].includes(estimate.currency) ? [{ value: estimate.currency, label: estimate.currency }] : [])], estimate?.currency ?? 'EUR');
    const numeric = (value?: number, max = 1000000) => { const field = this.input('number', value === undefined ? '' : String(value), this.t('Non dichiarato')); field.min = '0'; field.max = String(max); field.step = 'any'; return field; };
    const inputPrice = numeric(estimate?.inputPerMillion), outputPrice = numeric(estimate?.outputPerMillion), speed = numeric(estimate?.tokensPerSecond), load = numeric(estimate?.loadMs === undefined ? undefined : estimate.loadMs / 1000, 3600), quality = numeric(estimate?.qualityTier, 10); quality.step = '1';
    estimates.append(this.field(this.t('Valuta'), currency), this.field(this.t('Costo per milione di token input'), inputPrice),
      this.field(this.t('Costo per milione di token output'), outputPrice), this.field(this.t('Velocità osservata, token/s'), speed),
      this.field(this.t('Caricamento a freddo, secondi'), load), this.field(this.t('Livello interno, 0–10'), quality));
    const qualityHelp = this.el('p', 'fine-print', this.t('Scala del team, usata come soglia minima nelle preferenze.'));
    qualityHelp.id = quality.id + '-help'; quality.setAttribute('aria-describedby', qualityHelp.id);
    estimates.append(qualityHelp);
    const showEstimates = () => { estimates.hidden = estimates.disabled = !enabled.checked; };
    showEstimates(); enabled.addEventListener('change', showEstimates);
    details.append(switchRow, estimates, this.el('p', 'fine-print', estimate ? this.t`Stima ${estimate.source === 'measured' ? this.t('misurata') : this.t('dichiarata')} del ${this.dateTime(estimate.observedAt)}. Le modifiche diventano nuove stime dichiarate dall’operatore.` : this.t('Senza dati confrontabili il router conserva l’ordine autorizzato. Zero è un costo dichiarato, non una quota gratuita verificata.')));
    const submit = this.el('button', 'button primary full', this.t('Salva impostazioni')); submit.type = 'submit';
    const error = this.el('p', 'form-error'); error.hidden = true;
    const actions = this.el('div','dialog-actions'); actions.append(submit);
    form.append(details, error, actions); body.append(form);
    const modelEndpoint = `/api/models/${encodeURIComponent(model.id)}`;
    const canArchive = this.data?.modelManagement?.removableModelIds.includes(model.id);
    if (canArchive) {
      const epoch = this.identityEpoch;
      const remove = this.button(this.english ? 'Archive model' : 'Archivia modello', () => this.confirm(
        this.english ? `Archive ${model.label}?` : `Archiviare ${model.label}?`,
        this.english ? 'The model will leave the picker for everyone who uses it. Past replies remain available.' : 'Il modello uscirà dal selettore di chi lo usa. Le risposte già ricevute restano disponibili.', async () => {
          if (epoch !== this.identityEpoch) return;
          await this.api.request('DELETE', modelEndpoint);
          if (epoch !== this.identityEpoch) return;
          dialog.close(); await this.refresh();
        }), {className:'button danger full',icon:'trash'});
      actions.append(remove);
    }
    const showActions = () => {
      submit.hidden = !details.open;
      actions.hidden = !details.open && !canArchive;
    };
    showActions(); details.addEventListener('toggle', showActions);
    form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => {
      const declared = Array.from(capabilities.querySelectorAll<HTMLInputElement>('input:checked')).map(item => item.value);
      if (enabled.checked && (!inputPrice.value || !outputPrice.value)) throw new Error(this.t('Indica entrambi i costi, anche zero se appropriato.'));
      const candidate = enabled.checked ? { currency: currency.value, inputPerMillion: Number(inputPrice.value), outputPerMillion: Number(outputPrice.value), ...(speed.value ? { tokensPerSecond: Number(speed.value) } : {}), ...(load.value ? { loadMs: Number(load.value) * 1000 } : {}), ...(quality.value ? { qualityTier: Number(quality.value) } : {}) } : null;
      const unchanged = candidate && estimate && ['currency', 'inputPerMillion', 'outputPerMillion', 'tokensPerSecond', 'loadMs', 'qualityTier'].every(key => (candidate as Record<string, unknown>)[key] === (estimate as unknown as Record<string, unknown>)[key]);
      const routingEstimate = candidate ? unchanged ? estimate : { ...candidate, source: 'operator', observedAt: new Date().toISOString() } : null;
      // Saving a label must not pin the engine's current defaults as operator overrides.
      const updateContext = context.value && !context.readOnly && (!limit || Number(context.value) !== model.contextWindow);
      const updateCaps = !limit || Array.from(capabilities.querySelectorAll<HTMLInputElement>('input'))
        .some(check => check.checked !== model.capabilities.includes(check.value));
      await this.api.request('PATCH', modelEndpoint, { label: label.value.trim(), ...(updateContext && { contextWindow: Number(context.value) }),
        ...(updateCaps && {capabilities: declared}), routingEstimate });
      dialog.close(); await this.refresh();
    }); });
  }

  private async lifecycleDialog(): Promise<void> {
    if (!this.operator) return;
    const { body } = this.modal(this.t('Operazioni sui modelli'), this.t('Commutazioni registrate dal coordinator. Un esito incerto mantiene le risorse in quarantena.'));
    const list = await this.api.request<LifecycleOperation[]>('GET', '/api/lifecycle');
    if (!list.length) { body.append(this.info(this.t('Nessuna commutazione registrata.'))); return; }
    for (const operation of list.sort((a, b) => Number(b.state === 'uncertain') - Number(a.state === 'uncertain') || b.createdAt.localeCompare(a.createdAt))) {
      const card = this.el('article', 'card lifecycle-card');
      const status = { running: this.t('In corso'), completed: this.t('Completata'), uncertain: this.t('Da riconciliare'), not_applied: this.t('Non applicata'), rolled_back: this.t('Ripristinata') }[operation.state];
      card.append(this.el('h3', '', `${this.provider(operation.providerId)?.label ?? operation.providerId} · ${status}`), this.el('p', 'fine-print', `${this.dateTime(operation.createdAt)} · ${operation.resources.join(' · ')}`));
      if (operation.error) card.append(this.el('p', 'fine-print', operation.error));
      if (operation.state === 'uncertain') card.append(this.button(this.t('Riconcilia esito'), () => this.reconcileLifecycleDialog(operation), { icon: 'shield' }));
      if (operation.reconciliation) card.append(this.el('p', 'fine-print', operation.reconciliation.note));
      body.append(card);
    }
  }

  private reconcileLifecycleDialog(operation: LifecycleOperation): void {
    const { dialog, body } = this.modal(this.t('Riconcilia commutazione'), this.t('Verifica il nodo originale e termina il vecchio esecutore prima di riaprire l’ammissione.'));
    const form = this.el('form'); const outcome = this.select([{ value: 'completed', label: this.t('Operazione completata e verificata') }, { value: 'not_applied', label: this.t('Nessun effetto applicato') }, { value: 'rolled_back', label: this.t('Stato precedente ripristinato') }], '');
    const note = this.el('textarea'); note.required = true; note.minLength = 8; note.maxLength = 4000; note.rows = 4; note.placeholder = this.t('Ricevuta del nodo, processi terminati e stato effettivo osservato…');
    const stopped = this.input('checkbox'); stopped.required = true; const confirm = this.el('label', 'row fine-print'); confirm.append(stopped, this.document.createTextNode(this.t('Ho verificato che il vecchio esecutore non può continuare ad agire.')));
    const submit = this.el('button', 'button primary full', this.t('Verifica ricevuta e riconcilia')); submit.type = 'submit'; const error = this.el('p', 'form-error'); error.hidden = true;
    form.append(this.field(this.t('Esito osservato'), outcome), this.field(this.t('Evidenza'), note), confirm, error, submit); body.append(form);
    form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => {
      await this.api.request('POST', `/api/lifecycle/${encodeURIComponent(operation.id)}/reconcile`, { outcome: outcome.value, note: note.value, executorStopped: stopped.checked });
      dialog.close(); await this.refresh(); this.toast(this.t('Ricevuta riconciliata. La disponibilità è stata rivalutata.'));
    }); });
  }

  private memoryDialog(memory?: Memory): void {
    if (!this.project) return;
    const { dialog, body } = this.modal(memory ? this.t('Aggiorna conoscenza') : this.t('Aggiungi conoscenza'), this.t('Le nuove voci sono candidate. L’approvazione le rende disponibili al contesto degli agenti.'));
    const form = this.el('form'); const title = this.input('text', memory?.title ?? '', this.t('Per esempio: Come prepariamo una release')); title.required = true; title.maxLength = 200;
    const content = this.el('textarea'); content.value = memory?.content ?? ''; content.required = true; content.rows = 8; content.maxLength = 300_000; content.placeholder = this.t('Procedura, decisione o regola di lavoro con informazioni verificabili…');
    const kind = this.select([{ value: 'method', label: this.t('Metodo di lavoro') }, { value: 'decision', label: this.t('Decisione') }, { value: 'brief', label: this.t('Brief del progetto') }, { value: 'document', label: this.t('Documento') }], memory?.kind ?? 'method'); kind.disabled = !!memory;
    const scope = this.select([{ value: 'private', label: this.t('Solo per me') }, { value: 'project', label: this.t('Condivisa nel progetto') }], memory?.scope ?? 'private');
    form.append(this.field(this.t('Titolo'), title), this.field(this.t('Contenuto'), content), this.field(this.t('Tipo'), kind), this.field(this.t('Visibilità'), scope, this.t('La condivisione richiede i permessi del progetto. Nessun dato viene promosso a memoria personale in modo nascosto.')));
    const source = this.select([
      { value: '', label: this.t('Inserimento esplicito') },
      ...this.data!.artifacts.filter(item => item.projectId === this.projectId).map(item => ({ value: item.id, label: item.name })),
      ...this.data!.conversations.filter(item => item.projectId === this.projectId).map(item => ({ value: item.id, label: this.t`Conversazione · ${shortConversationTitle(item.title)}` })),
    ], memory?.sourceIds[0] ?? '');
    if (!memory) form.append(this.field(this.t('Fonte della proposta'), source));
    const error = this.el('p', 'form-error'); error.hidden = true; const submit = this.el('button', 'button primary full', memory ? this.t('Salva revisione') : this.t('Crea proposta')); submit.type = 'submit'; form.append(error, submit); body.append(form);
    form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => { await this.api.request(memory ? 'PATCH' : 'POST', memory ? `/api/memories/${encodeURIComponent(memory.id)}` : '/api/memories', memory ? { title: title.value.trim(), content: content.value, scope: scope.value } : { projectId: this.projectId, title: title.value.trim(), content: content.value, kind: kind.value, scope: scope.value, sourceIds: source.value ? [source.value] : [] }); await this.refresh(); dialog.close(); }); });
  }

  private consultationDialog(origin: ConversationMenuPosition): void {
    const project = this.project;
    if (!project || this.readingSharedChat) return;
    const canEdit = this.canWrite && project.ownerId === this.data?.user.id;
    const expected = project.consultation ?? defaultConsultationPolicy;
    const localize = (it: string, en: string) => this.english ? en : it;
    const { dialog, body } = this.modal(localize('Consultazione di altri modelli', 'Model consultations'),
      localize(`Queste regole valgono per tutte le chat di «${project.name}». Il modello principale resta quello scelto per la chat.`,
        `These settings apply to all chats in “${project.name}”. Your selected chat model stays in charge.`));
    this.enableConversationBack(dialog, origin);
    const form = this.el('form', 'autonomy-form');
    const policy = this.select([
      {value:'ask', label:localize('Chiedi prima di inviare dati al cloud', 'Ask before sending data to the cloud')},
      {value:'local-only', label:localize('Solo modelli locali', 'Local models only')},
      {value:'cloud-allowed', label:localize('Consenti anche il cloud senza conferma', 'Allow cloud models without confirmation')},
    ], expected.dataPolicy);
    const calls = this.input('number', String(expected.maxCalls)), tokens = this.input('number', String(expected.maxTokens));
    calls.min = '0'; calls.max = String(consultationLimits.maxCalls); tokens.min = '1'; tokens.max = String(consultationLimits.maxTokens);
    calls.required = tokens.required = true;
    policy.disabled = calls.disabled = tokens.disabled = !canEdit;
    const limits = this.el('div', 'form-grid');
    limits.append(this.field(localize('Chiamate per turno', 'Calls per turn'), calls,
      localize('Imposta 0 per disattivare le consultazioni.', 'Set to 0 to disable consultations.')),
      this.field(localize('Token per turno', 'Tokens per turn'), tokens,
        localize('Include i dati inviati e il massimo di token riservato alle risposte.',
          'Includes the data sent and the maximum tokens reserved for replies.')));
    form.append(this.field(localize('Destinazione dei dati', 'Data destination'), policy,
      localize('Le richieste possono includere istruzioni, file e immagini. I modelli consultati non possono eseguire comandi.',
        'Requests can include instructions, files and images. Consulted models cannot execute commands.')), limits);
    body.append(form);
    if (!canEdit) {
      form.append(this.el('p','fine-print',localize('Solo il titolare del progetto può modificare queste regole.', 'Only the project owner can edit these settings.')));
      return;
    }
    const error = this.el('p', 'form-error'); error.hidden = true; error.setAttribute('role','alert');
    const submit = this.el('button', 'button primary full',localize('Salva per il progetto', 'Save for project'));
    submit.type = 'submit'; form.append(error, submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity() || this.projectId !== project.id || this.data?.user.id !== project.ownerId) return;
      void this.formAction(submit, error, async () => {
        await this.api.request('PATCH', '/api/projects/' + encodeURIComponent(project.id) + '/consultation', {
          expected, policy: {dataPolicy:policy.value, maxCalls:calls.valueAsNumber, maxTokens:tokens.valueAsNumber},
        });
        await this.refresh(); dialog.close(); this.toast(localize('Regole di consultazione salvate.', 'Consultation settings saved.'));
      });
    });
  }

  private autonomyDialog(origin?: ConversationMenuPosition): void {
    if (!this.operator || !this.project) return;
    const key = this.routingKey, destination = this.approvalDestination, permissions = this.approvalPermissions;
    const { dialog, body } = this.modal(this.t('Autonomia della prossima missione'), this.t('La squadra lavora entro questi limiti. Puoi intervenire in ogni momento.'));
    if (origin) this.enableConversationBack(dialog, origin);
    const form = this.el('form', 'autonomy-form'); const checks: Record<string, HTMLInputElement> = {};
    const mode = this.q<HTMLSelectElement>('#mode-select');
    const workflow = this.select([{value:'auto',label:this.t('In base alla richiesta')}, {value:'mission',label:this.t('Avvia la squadra per il prossimo messaggio')}], mode.value === 'mission' ? 'mission' : 'auto');
    if (mode.value !== 'chat') form.append(this.field(this.t('Prossimo messaggio'), workflow));
    if (this.activeMission && this.canControlRun(this.activeMission) && this.activeMission.status !== 'deploying') {
      const run = this.activeMission;
      form.append(this.button(this.t('Guida la squadra'), () => { dialog.close(); this.steerDialog(run); }, {className:'button subtle',icon:'edit'}));
    }
    const actions = this.el('fieldset', 'autonomy-actions');
    actions.append(this.el('legend', '', this.t('Azioni con approvazione automatica')));
    for (const [id, label] of [['write', this.t('Modifiche ai file del workspace')], ['commands', this.t('Ricette di comando configurate')], ['deploy', this.t('Rilascio dopo le verifiche')]] as const) { const row = this.el('label', 'check-row'); const input = this.input('checkbox'); input.checked = permissions[id]; checks[id] = input; row.append(input, this.document.createTextNode(label)); actions.append(row); }
    form.append(actions);
    const teamLimits = this.data?.workbenchFeatures?.teamProfiles === true;
    const parallelLimit = this.project?.teamProfile?.limits.maxParallel ?? 6;
    const inheritedParallel = Math.min(3, parallelLimit);
    const inherit = this.input('checkbox'); inherit.checked = !this.customParallel;
    const parallel = this.input('number', String(teamLimits && inherit.checked ? inheritedParallel : this.autonomy.maxParallel)); parallel.min = '1'; parallel.max = String(teamLimits ? parallelLimit : 6); parallel.required = true; parallel.dataset.missionParallel='';
    if (teamLimits) {
      const label=this.el('label','check-row');label.append(inherit,this.document.createTextNode(this.english?`Use default parallelism (${inheritedParallel})`:`Usa il parallelismo predefinito (${inheritedParallel})`));form.append(label);
      const update=()=>{parallel.disabled=inherit.checked;if(inherit.checked)parallel.value=String(inheritedParallel);};inherit.addEventListener('change',update);update();
    }
    const iterations = this.input('number', String(this.autonomy.maxIterations)); iterations.min = '1'; iterations.max = String(MAX_REVIEW_CYCLES); iterations.required = true;
    const grid = this.el('div', 'form-grid'); grid.append(this.field(this.t('Agenti in parallelo'), parallel, this.t('La capacità dei nodi può ridurre il parallelismo effettivo.')), this.field(this.t('Iterazioni massime'), iterations, this.t('Quando raggiunge il limite, la squadra si ferma con un resoconto.'))); form.append(grid);
    const executionTarget = this.data?.targets.some(target => target.id === this.project?.targetId);
    const isolation = this.select([{ value: '', label: this.t('Usa configurazione del progetto') }, { value: 'shared', label: this.t('Workspace del progetto') }, { value: 'git-worktree', label: this.t('Checkout Git separato') }], this.nextWorkspaceIsolation ?? '');
    if (executionTarget) form.append(this.field(this.t('Workspace della prossima missione'), isolation));
    const activeBackground = this.nextBackground?.key === key ? this.nextBackground : undefined;
    const background = this.input('checkbox'); background.checked = !!activeBackground;
    const backgroundLabel = this.el('label','check-row'); backgroundLabel.append(background,this.document.createTextNode(this.english?'Run a background mission':'Avvia una missione in background'));
    const backgroundFields = this.el('div','form-grid');
    const durationLimit = Math.floor((this.project.teamProfile?.limits.maxDurationMs ?? 3600000)/60000);
    background.disabled = durationLimit < 15 || !this.project.targetId;
    const duration = this.input('number',String(activeBackground?.durationMinutes ?? Math.min(durationLimit,60)));
    duration.min='15'; duration.max=String(durationLimit);
    const criteria = this.el('textarea'); criteria.rows = 3; criteria.maxLength=12000; criteria.value=activeBackground?.acceptanceCriteria ?? '';
    backgroundFields.append(this.field(this.english?'Duration (minutes)':'Durata (minuti)',duration),this.field(this.english?'Completion criteria':'Criteri di completamento',criteria));
    const updateBackground = () => { const enabled=background.checked && !background.disabled; backgroundFields.hidden=!enabled; duration.required=criteria.required=enabled; duration.disabled=criteria.disabled=!enabled; };
    background.addEventListener('change',updateBackground); updateBackground();
    form.append(backgroundLabel,backgroundFields,this.el('p','fine-print',this.english?'Background missions use the server and folder configured for the project. Pending approvals stay in the conversation.':'Le missioni in background usano server e cartella configurati nel progetto. Le richieste di approvazione restano nella conversazione.'));
    const submit = this.el('button', 'button primary full', this.t('Usa questi limiti')); submit.type = 'submit'; form.append(submit); body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity() || !this.operator || key !== this.routingKey) return;
      if (destination !== this.approvalDestination) {
        dialog.close();
        this.showBanner(this.english ? 'The workspace changed. Review permissions for the new folder.' : 'La cartella è cambiata. Verifica le autorizzazioni per la nuova destinazione.', true);
        return;
      }
      const { write, commands, deploy } = checks;
      if (write!.checked !== permissions.write || commands!.checked !== permissions.commands || deploy!.checked !== permissions.deploy) {
        this.nextApproval = { key, destination, automatic:false, permissions:{write:write!.checked,commands:commands!.checked,deploy:deploy!.checked} };
      }
      this.autonomy = { maxParallel:Number(parallel.value), maxIterations:Number(iterations.value) };
      this.customParallel = !teamLimits || !inherit.checked;
      this.nextWorkspaceIsolation = executionTarget && (isolation.value === 'shared' || isolation.value === 'git-worktree') ? isolation.value : undefined;
      this.nextBackground = !backgroundFields.hidden ? {key,durationMinutes:Number(duration.value),acceptanceCriteria:criteria.value.trim()} : undefined;
      if (workflow.isConnected) mode.value = workflow.value;
      dialog.close(); this.updateComposer(); this.toast(this.t('Limiti aggiornati per la prossima missione.'));
    });
  }

  private previewingFile = false;

  private updateNewConversationButtons(): void {
    const disabled = this.previewingFile || (this.serverConversationMode() ? !this.activeServerEntry()?.canCreate : !this.project || !this.canWrite);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('#new-conversation, #home-new-conversation')) button.disabled = disabled;
  }

  private async newConversation(): Promise<Conversation | undefined> {
    const server = this.serverConversationMode() ? this.activeServerEntry() : undefined;
    if (this.serverConversationMode() ? !server?.canCreate : !this.projectId) return;
    if (!this.canWrite || this.creatingConversation || this.previewingFile) return;
    const choice = server?.id === 'desktop' ? this.desktopChoice : undefined;
    if (server?.id === 'desktop' && !choice) {
      this.desktopWorkspaceDialog(true);
      return;
    }
    const epoch = this.identityEpoch, projectId = this.projectId, previousChat = this.conversationId;
    const selectedServer = this.homeServerId;
    const previousView = this.view, homePhase = this.homePhase;
    const inheritsTeamDefault = !!this.data?.conversationDefaults && !this.shortcutProvider;
    const auto = inheritsTeamDefault ? projectConversationIntentRouting(this.project?.routing, true) === true : this.automaticModel ||
      (!!this.data?.teamModels && !this.shortcutProvider && !this.project?.routes.primary && this.project?.routing?.intentRouting !== false);
    const routeId = auto ? '' : inheritsTeamDefault ? this.project?.routes.primary : this.routeId;
    const routing = inheritsTeamDefault ? this.project?.routing : this.routing;
    const viewing = () => !this.disposed && epoch === this.identityEpoch && projectId === this.projectId && previousChat === this.conversationId && previousView === this.view && homePhase === this.homePhase && selectedServer === this.homeServerId;
    this.saveDraft(); this.creatingConversation = true;
    try {
      const options = server && this.choosingHome ? {} : {routeId: routeId || undefined,
        ...(auto ? { intentRouting: true } : {}),
        ...(routeId ? { accountSelection: routing?.strategy === 'pinned' ? 'pinned' : routing?.accountSelection } : {}),
      };
      let context: Project | undefined, conversation: Conversation;
      if (server && server.id !== 'desktop') {
        const remote = this.remoteEditorFolder(server);
        const folder = remote && !remote.useRoot ? remote.path : undefined;
        const result = await this.api.request<{project:Project; conversation:Conversation}>('POST',
          '/api/workbench/servers/' + encodeURIComponent(server.id) + '/conversations',
          folder ? {...options,serverPath:folder,editor:null} : options);
        context = result.project; conversation = result.conversation;
        const destination = conversation.serverScope ?? context.serverDirectory;
        if (folder && (destination?.path !== folder || (conversation.serverScope?.serverId ?? context.serverId) !== server.id ||
            destination.machineIdentity !== this.host?.editorMachineIdentity))
          throw new Error(this.english ? 'Working folder not confirmed.' : 'Cartella di lavoro non confermata.');
      } else {
        if (server?.id === 'desktop') {
          const device = this.host?.localDevice, root = this.host?.localServerRoot;
          context = this.data?.projects.find(candidate => device && root && candidate.ownerId === this.data?.user.id &&
            candidate.editorFolder?.deviceRoot && candidate.editorFolder.device === device && candidate.editorFolder.path === root)
            ?? await this.api.request<Project>('POST','/api/projects',{name:server.label,editorDeviceRoot:true});
          if (!viewing() || !choice || choice !== this.desktopChoice) return;
          conversation = await this.api.request<Conversation>('POST','/api/conversations/editor',
            {projectId:context.id,desktopChoice:choice.id,...options});
          if (conversation.projectId !== context.id || (conversation.editorChatFolder?.path ?? context.editorFolder?.path) !== choice.path)
            throw new Error(this.english ? 'Working folder not confirmed.' : 'Cartella di lavoro non confermata.');
        } else {
          conversation = await this.api.request<Conversation>('POST','/api/conversations',{projectId,...options});
        }
      }
      await this.loading;
      if (this.disposed || epoch !== this.identityEpoch) return;
      if (!viewing() || (choice && choice !== this.desktopChoice)) { await this.refresh(); return conversation; }
      this.saveDraft();
      const needsBinding = !!context && !this.data!.projects.some(project => project.id === context.id);
      if (context && needsBinding) this.data!.projects.push(context);
      this.projectId = conversation.projectId; this.conversationId = conversation.id; this.runId = ''; this.taskId = '';
      if (server) this.homeServerId = server.id;
      this.historyArchived = false;
      this.conversationScope = 'mine';
      this.homePhase = 'done';
      this.dismissVisibleDeliveryNotices();
      // The authorized POST is sufficient to paint an existing workspace.
      // A new binding needs its execution context before exposing controls.
      if (!this.data!.conversations.some(chat => chat.id === conversation.id)) this.data!.conversations.unshift(conversation);
      this.updateThreadPagesForCreation(conversation);
      const open = () => {
        this.restoreDraft();
        this.setView('control');
        this.render();
        this.q('#message-input').focus({preventScroll:true});
      };
      if (needsBinding) this.restoreDraft(false);
      else open();
      await this.refresh();
      if (this.disposed || epoch !== this.identityEpoch || this.projectId !== conversation.projectId || this.conversationId !== conversation.id ||
          this.view !== (needsBinding ? previousView : 'control')) return conversation;
      if (needsBinding) open();
      if (homePhase !== 'done' || server) {
        const location: Record<string,string> = server ? {server:server.id} : {project:conversation.projectId};
        this.win.history.replaceState(this.win.history.state,'','#'+new URLSearchParams({view:'control',...location,conversation:conversation.id}));
      }
      return conversation;
    } catch (error) {
      if (epoch === this.identityEpoch && !this.disposed) {
        if (error instanceof ApiError && error.code === 'SERVER_ROOT_ACCESS') {
          this.showBanner(this.t(restrictedRootMessage),true); await this.refresh();
        } else this.showBanner(this.errorMessage(error),true);
      }
      return;
    }
    finally { if (epoch === this.identityEpoch) this.creatingConversation = false; }
  }

  private turnWorkspace(): string | undefined {
    return this.project && this.data?.workbenchFeatures?.turnWorkspaceBinding
      ? conversationDestination(this.project, this.conversation) : undefined;
  }

  private turnSettings(intent: RequestIntent) {
    const mission = intent.mode === 'mission';
    const background = mission && this.nextBackground?.key === this.routingKey ? this.nextBackground : undefined;
    const auto = this.automaticModel, autonomy = this.autonomy;
    const routing = this.nextRouting.has(this.routingKey) ? {...this.routing,turnOnly:true} : this.routing;
    const route = auto ? undefined : this.route(this.routeId);
    const reasoningEffort = route && this.reasoningPreference(route);
    const execution = mission || !!intent.terminal || !!intent.workspaceInspection;
    const linkedEditor = this.project?.editorFolder && !this.project.targetId ? this.project.id : undefined;
    const choice = this.currentApproval, fullAccessGrantId = choice?.fullAccessGrantId;
    const approval = choice?.permissions ?? {write:false, commands:false, deploy:false};
    // Custom recipe permissions never opt into native shell access.
    const editorAutomatic = choice?.automatic && !background && intent.terminal?.kind !== 'trash'
      ? this.editorApprovalFolder : undefined;
    const editorRootHint = execution && !linkedEditor ? this.editorHostFolder()?.path : undefined;
    return {
      expectedWorkspace: this.turnWorkspace(),
      ...(fullAccessGrantId && intent.terminal?.kind !== 'trash' ? {fullAccessGrantId} : {}),
      routeId: auto ? '' : this.routeId,
      ...(mission && route && (this.q<HTMLSelectElement>('#mode-select').value !== 'mission' || background && this.workspaceTextTools(route)) ? {useSelectedWorkspaceModel:true} : {}),
      ...(reasoningEffort ? {reasoningEffort} : {}),
      routing: auto ? { ...routing, strategy:'auto' as const, intentRouting:true, accountSelection:routing.intelligent || routing.fallbackRouteIds.length ? undefined : 'same-model' as const } : routing,
      permissions: mission ? approval : { write:!intent.terminal && approval.write,
        commands:!!editorAutomatic || (!intent.terminal || intent.terminal.kind === 'recipe') && approval.commands, deploy:false },
      maxIterations: autonomy.maxIterations,
      ...(!this.data?.workbenchFeatures?.teamProfiles || this.customParallel ? { maxParallel: autonomy.maxParallel } : {}),
      ...(background ? {background:{durationMinutes:background.durationMinutes,acceptanceCriteria:background.acceptanceCriteria}} : {}),
      ...(this.usesEditorWorkspace && !background ? {
        editorScope: null,
        ...(linkedEditor ? {editorProjectId:linkedEditor} : {}),
        ...(editorAutomatic ? {editorAutomatic} : {}),
        ...(editorRootHint ? {editorRootHint} : {}),
      } : {})
    };
  }

  private statusRequest(text:string) {
    if (this.composerAttachmentCount || this.readingSharedChat || !asksForWorkStatus(text) ||
        !['auto','chat'].includes(this.q<HTMLSelectElement>('#mode-select').value)) return;
    const run=this.openChat ?? this.activeMission ?? this.latestRun();
    if (run && run.ownerId===this.data?.user.id && hasWorkStatus(text,run)) return run;
  }

  private showWorkStatus(run:Run) {
    const epoch=this.identityEpoch;
    const {dialog,body}=this.modal(this.english?'Work status':'Stato del lavoro',this.observedRunWorkspace(run),'work-status-dialog');
    const ui=this.viewControls();
    const snapshot=this.el('div');
    const destination=this.turnWorkspace();
    const eligible=(item:Run)=>this.operator && !this.readingSharedChat && item.ownerId===this.data?.user.id &&
      item.conversationId===this.conversationId && item.projectId===this.projectId && destination===this.turnWorkspace();
    const missing=(item:Run)=>eligible(item) ? expiredDownloadPaths(item,this.data!.approvals,this.conversationRuns) : [];
    const render=(item:Run)=>{
      const offered=missing(item);
      return workStatus(ui,item,this.english,offered.length ? ()=>{
        if(!dialog.open || epoch!==this.identityEpoch || !eligible(item)) return;
        const latest=this.data?.runs.find(r=>r.id===item.id);
        const live=missing(latest && latest.updatedAt>=item.updatedAt ? latest : item);
        const paths=offered.filter(path=>live.includes(path));
        if(!paths.length) {
          snapshot.replaceChildren(this.el('p','',this.english?'No expired files still need review.':'Nessun file scaduto ancora da rivedere.'));
          return;
        }
        const text=(this.english
          ? 'Review only the following paths with expired download approvals. Check the original manifest, destination, disk space and SHA-256. For files still missing, propose new approvals. Skip refused, active and verified files. Do not start any download without a new approval.'
          : 'Rivedi solo questi percorsi con autorizzazione di download scaduta. Verifica manifest originale, destinazione, spazio e SHA-256. Per i file ancora mancanti proponi nuove autorizzazioni. Escludi i file rifiutati, in corso o già verificati. Non avviare download senza una nuova conferma.')
          +'\n'+JSON.stringify(paths);
        const input=this.q<HTMLTextAreaElement>('#message-input');
        if(input.value.trim() || this.composerAttachmentCount || this.uploadingDraft || this.sending || text.length>STANDARD_MESSAGE_CHARS) {
          const preview=this.el('textarea','full');
          preview.value=text; preview.rows=6;
          const note=this.english?'Your draft is unchanged. Edit and copy this request when ready.':'La bozza è invariata. Modifica e copia la richiesta quando vuoi.';
          preview.setAttribute('aria-label',note);
          snapshot.replaceChildren(this.el('p','',note),preview);
          preview.focus();preview.select();
          return;
        }
        dialog.close();
        input.value=text;
        this.saveDraft(); this.updateComposer();
        input.focus();
      } : undefined);
    };
    let displayed=run;
    snapshot.append(render(displayed));
    const show=(next:Run,explicit=false)=>{
      if (!dialog.open || epoch!==this.identityEpoch || next.id!==run.id || next.conversationId!==run.conversationId ||
          next.projectId!==run.projectId || next.ownerId!==run.ownerId || next.updatedAt<displayed.updatedAt ||
          !explicit && next.updatedAt===displayed.updatedAt || snapshot.querySelector('textarea')) return;
      const active=snapshot.contains(snapshot.ownerDocument.activeElement);
      displayed=next;
      snapshot.replaceChildren(render(displayed));
      if(active) (snapshot.querySelector<HTMLElement>('button')??body.querySelector<HTMLElement>('button'))?.focus({preventScroll:true});
    };
    const update=()=>{
      const next=this.data?.runs.find(r=>r.id===run.id);
      if(next)show(next);
    };
    this.updateWorkStatus=update;
    dialog.addEventListener('close',()=>{ if (this.updateWorkStatus===update) this.updateWorkStatus=undefined; },{once:true});
    const refresh=async()=>{
      const next=await this.api.request<Run>('GET','/api/runs/'+encodeURIComponent(run.id));
      show(next,true);
    };
    body.append(snapshot,this.button(this.english?'Refresh':'Aggiorna',refresh,{icon:'refresh',className:'button small subtle'}));
  }

  private async send(): Promise<void> {
    if (this.data?.user.id === 'guest') { this.showLogin(); return; }
    if (this.sending || !this.canWrite || !this.project || this.readingSharedChat || this.uploadingDraft) return;
    if (this.serverConversationMode() && !this.conversationId && this.project.editorFolder?.deviceRoot) {
      if (this.desktopChoice) await this.newConversation();
      else this.desktopWorkspaceDialog(true);
      return;
    }
    const input = this.q<HTMLTextAreaElement>('#message-input');
    const text = input.value;
    if (!text.trim()) return;
    const mode = this.q<HTMLSelectElement>('#mode-select').value;
    const statusRun=this.statusRequest(text);
    if (statusRun) {
      this.showWorkStatus(statusRun);
      input.value='';
      this.saveDraft(); this.updateComposer();
      return;
    }
    const { intent, mode: requestMode } = this.classifyComposerText(text, this.selectedAttachments.length);
    const mission = this.activeMission;
    const steer = mode === 'steer' && intent.kind !== 'service' ? mission : undefined;
    const blocker = this.composerBlocker(intent, !!steer);
    if (blocker) { this.updateComposer(); return; }
    const epoch = this.identityEpoch, projectId = this.projectId, originalThread = this.conversationId;
    const auto = this.automaticModel;
    const temporaryPolicy = this.nextRouting.get(this.routingKey);
    const savedPolicy = this.chatRouting();
    const settings = this.turnSettings(intent);
    const media = this.mediaChoice?.key === this.routingKey ? this.mediaChoice : undefined;
    const approval = this.currentApproval, background = this.nextBackground;
    const { routeId } = settings;
    const attachmentIds = this.selectedAttachments.map(item => item.id);
    const sentDraft = { text: input.value, attachmentIds, routeId:this.routeId, expectedWorkspace:settings.expectedWorkspace, ...this.personalPickerDraft() };
    this.saveDraft();
    const branch = this.conversation?.branch;
    let parentId = branch && this.data?.conversations.find(item => item.id === branch.conversationId)?.messages.find(message => message.id === branch.messageId)?.runId;
    const workspaceIsolation = intent.mode === 'mission' ? this.nextWorkspaceIsolation : undefined;
    const viewing = () => !this.disposed && epoch === this.identityEpoch && this.projectId === projectId && this.conversationId === thread;
    let thread = originalThread;
    const echo=new OutgoingTurn(this.outgoingScope(),this.conversation,text,this.selectedAttachments,
      this.data!.user.name,this.viewControls());
    this.outgoing=echo;
    this.sending=true;
    input.value='';
    this.selectedAttachments=[];
    this.paintOutgoing(true);
    this.renderAttachments();
    this.updateComposer();
    try {
      let run: Run | undefined;
      let submission: ReturnType<typeof followupRequest>;
      if (branch && !parentId && this.data?.chatArchive?.ids.includes(branch.conversationId)) {
        const origin=await this.api.request<Conversation>('GET','/api/conversations/'+encodeURIComponent(branch.conversationId));
        if(epoch!==this.identityEpoch || !viewing())return;
        parentId=origin.messages.find(m=>m.id===branch.messageId)?.runId;
      }
      const parentRunId=parentId;
      if (steer) await this.api.request('POST', `/api/runs/${encodeURIComponent(steer.id)}/steer`, { text, attachmentIds });
      else {
        if (!thread) {
          const chatPolicy = this.routingOverrides.get(this.routingKey);
          const conversation = await this.api.request<Conversation>('POST', '/api/conversations', { projectId, routeId,
            ...(chatPolicy?.intelligent ? {intelligence:chatPolicy.intelligent} : {}),
            ...(auto ? {intentRouting:true} : routeId ? {accountSelection:savedPolicy.strategy === 'pinned' ? 'pinned' : savedPolicy.accountSelection} : {}) });
          if (!viewing()) return;
          this.conversationId = conversation.id;
          thread = conversation.id;
          echo.scope.thread=thread;
          if (temporaryPolicy && this.nextRouting.get(projectId+'/new')===temporaryPolicy) {
            this.nextRouting.delete(projectId+'/new');
            this.nextRouting.set(this.routingKey,temporaryPolicy);
          }
          if (media && this.mediaChoice === media) media.key = this.routingKey;
          if (approval?.key === `${projectId}/new` && this.nextApproval === approval) {
            if (approval.automatic) {
              this.saveChatApproval(this.approvalStorageKey(), approval.destination);
              this.nextApproval = undefined;
            } else approval.key = this.routingKey;
          }
        }
        const request = { ...settings, text, mode: requestMode, attachmentIds,
          ...(media && intent.kind !== 'service' && intent.mode === 'chat' ? {mediaModelId:media.id} : {}),
          ...(workspaceIsolation ? { workspaceIsolation } : {}), ...(parentRunId ? { parentRunId } : {}) };
        const path = `/api/conversations/${encodeURIComponent(thread)}/messages`;
        const waiting = !this.stoppedChat && (!!this.openChat || !!this.data?.followupQueues?.[thread]?.items.length);
        if (this.queueAvailable && thread === originalThread)
          submission = followupRequest(this.win, this.data!.user.id + '/' + thread, request, waiting, this.openChat?.id);
        if (submission) await this.api.request('POST', path, {...request, queue:{...submission.queue,offerGuidance:!this.usesEditorWorkspace}});
        else run = await this.api.request<Run>('POST', path, request);
      }
      if (epoch !== this.identityEpoch) return;
      echo.accept(run,!!submission);
      if (viewing()) this.paintOutgoing();
      if ((run || submission) && this.nextApproval === approval) this.nextApproval = undefined;
      if (this.mediaChoice === media) this.mediaChoice = undefined;
      if ((run?.background || submission && settings.background) && this.nextBackground === background) this.nextBackground = undefined;
      if (mode === 'mission' && viewing() && this.q<HTMLSelectElement>('#mode-select').value === 'mission') this.q<HTMLSelectElement>('#mode-select').value = 'auto';
      if (intent.mode === 'mission') this.nextWorkspaceIsolation = undefined; this.customParallel = false;
      const draftKey = `${projectId}/${originalThread || 'new'}`;
      const turnKey = projectId+'/'+(thread || 'new');
      if ((run || submission) && this.nextRouting.get(turnKey) === temporaryPolicy && !steer) this.nextRouting.delete(turnKey);
      const draft = this.drafts.get(draftKey);
      // A second draft can even have the same content as the sent message.
      const keepDraft=echo.nextDraftStarted && originalThread===thread;
      if (!keepDraft && draft?.text === text && draft.attachmentIds.join('/') === attachmentIds.join('/')) {
        this.drafts.delete(draftKey);
        this.draftEfforts.delete(draftKey);
      }
      if (viewing() && run && (!mission || intent.mode === 'mission')) { this.runId = run.id; this.taskId = ''; }
      if (!originalThread && thread && sentDraft.routing) this.routingOverrides.set(projectId+'/'+thread,structuredClone(sentDraft.routing));
      if (!originalThread && thread && sentDraft.reasoningEffort !== undefined) {
        this.drafts.set(projectId+'/'+thread, { ...sentDraft, text: '', attachmentIds: [] });
      }
      // Delivery is confirmed. A slow draft write must not delay the first
      // visible reply or leave Stop disabled. DraftSync serializes per key.
      if (!keepDraft) void this.draftSync?.consume(draftKey, sentDraft);
      submission?.clear();
      if (this.disposed || epoch !== this.identityEpoch) return;
      if (viewing()) {
        this.saveDraft(); this.renderAttachments(); this.updateComposer();
        if (steer) this.toast(this.t('Indicazione salvata. La missione si mette in pausa: usa Riprendi per ripianificare.'));
        this.savePosition();
      }
      await this.refreshThreads(run && viewing() ? thread : undefined);
    } catch (error) {
      if (epoch === this.identityEpoch && !this.disposed) {
        if (!echo.delivered && viewing() && this.currentOutgoing()===echo && !echo.saved(this.conversation)) {
          const recover=()=>{
            if (this.currentOutgoing()!==echo || !viewing()) return;
            if (input.value || this.composerAttachmentCount) {
              this.showBanner(this.english?'Save your current draft before recovering this message.':'Conserva la bozza corrente prima di recuperare il messaggio.',true);
              return;
            }
            this.outgoing=undefined;
            input.value=text;
            this.restoreAttachments(attachmentIds);
            this.saveDraft(); this.renderAttachments(); this.renderMessages(); this.updateComposer();
          };
          if (!input.value && !this.composerAttachmentCount) recover();
          else echo.recover(recover);
        }
        if (error instanceof ApiError && error.code === 'WORKSPACE_CHANGED') await this.refresh();
        if (viewing()) this.showBanner(this.errorMessage(error), true);
      }
    } finally {
      if (!this.disposed && epoch === this.identityEpoch) {
        this.sending=false;
        if (this.outgoing===echo && !echo.failed && (!viewing() || !echo.run || echo.saved(this.conversation))) {
          this.outgoing=undefined;
          if (viewing() && this.q('#messages').querySelector('[data-outgoing]')) this.renderMessages();
        }
        this.updateComposer();
      }
    }
  }

  private async runAction(run: Run, action: 'pause' | 'resume' | 'cancel'): Promise<void> { try { await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/${action}`, this.controlRevision(run)); await this.refresh(); } catch (error) { this.showBanner(this.errorMessage(error), true); } }
  private async taskAction(task: AgentTask, action: 'pause' | 'resume' | 'cancel'): Promise<void> { await this.api.request('POST', `/api/tasks/${encodeURIComponent(task.id)}/${action}`, this.controlRevision(this.data?.runs.find(run => run.tasks.some(item => item.id === task.id)))); if (action === 'resume') this.taskProgress.delete(task.id); await this.refresh(); }
  private taskSteerDialog(task: AgentTask): void { const { dialog, body } = this.modal(this.t`Guida ${this.roleLabels[task.role] ?? this.t('l’agente')}`, this.t('L’istruzione riguarda questa attività. Se l’agente è al lavoro viene messo in pausa; gli altri rami indipendenti possono continuare.')); const form = this.el('form'); const text = this.el('textarea'); text.rows = 5; text.required = true; text.maxLength = 12000; text.placeholder = this.t('Indica cosa deve cambiare in questa attività…'); const error = this.el('p', 'form-error'); error.hidden = true; const submit = this.el('button', 'button primary full', this.t('Invia all’agente')); submit.type = 'submit'; form.append(this.field(task.label, text), error, submit); body.append(form); form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => { await this.api.request('POST', `/api/tasks/${encodeURIComponent(task.id)}/steer`, { text: text.value, ...this.controlRevision(this.data?.runs.find(run => run.tasks.some(item => item.id === task.id))) }); await this.refresh(); dialog.close(); }); }); text.focus(); }
  private initDraftSync(): void {
    this.draftSync?.dispose();
    const epoch = this.identityEpoch;
    this.draftSync = new DraftSync(this.api, (key, draft) => {
      if (epoch !== this.identityEpoch || this.disposed) return;
      const legacy = this.data?.workbenchFeatures?.turnWorkspaceBinding && !draft.expectedWorkspace && (draft.text || draft.attachmentIds.length);
      this.draftEfforts.delete(key);
      this.drafts.set(key, legacy ? {...draft,expectedWorkspace:'unverified'} : draft);
      if (this.data?.workbenchFeatures?.personalPicker) {
        if (draft.routing) this.routingOverrides.set(key,structuredClone(draft.routing));
        else this.routingOverrides.delete(key);
      }
      if (key === this.routingKey) {
        this.restoreDraft(false); this.updateComposer();
        // Another window may have attached a file after our initial index.
        if (this.unavailableAttachments.length) void this.refreshThreads();
      }
    }, key => {
      if (epoch === this.identityEpoch && !this.disposed && key === this.routingKey) this.renderDraftConflict();
    }, this.data?.workbenchFeatures?.personalPicker === true);
    const recovery=this.interruptedDrafts;
    this.interruptedDrafts=undefined;
    if (this.data && recovery?.user===this.data.user.id && recovery.endpoint===this.host?.endpoint && this.canWrite) {
      const allowed=new Set(this.data.chatArchive?.ids ?? this.data.conversations.map(c=>c.id));
      for(const [key,draft] of recovery.drafts) {
        const [project,chat]=key.split('/');
        if(!this.data.projects.some(p=>p.id===project) || (chat!=='new' && (!allowed.has(chat!) || this.data.chatArchive?.sharedIds?.includes(chat!)))) continue;
        this.drafts.set(key,draft);
        this.draftSync.change(key,draft);
      }
    }
    if (!this.root.querySelector('#draft-conflict')) {
      const button = this.button('', () => this.draftConflictDialog(), { className: 'icon-button', icon: 'layers' });
      button.id = 'draft-conflict'; button.hidden = true; button.setAttribute('aria-haspopup','dialog');
      this.q('#attach-file').after(button);
    }
    this.renderDraftConflict();
  }
  private renderDraftConflict(): void {
    const button = this.root.querySelector<HTMLButtonElement>('#draft-conflict');
    if (!button) return;
    const remote = this.draftSync?.conflictFor(this.routingKey);
    const hidden = !remote || this.choosingHome || this.readingSharedChat;
    if (button.hidden !== hidden) button.hidden = hidden;
    if (button.hidden || !remote) return;
    const local = this.drafts.get(this.routingKey);
    button.disabled = this.sending;
    button.title = (local?.text || local?.attachmentIds.length || remote.text || remote.attachmentIds.length)
      ? this.t('Confronta bozze') : this.t('Confronta le scelte del modello');
    button.setAttribute('aria-label', button.title);
  }
  private draftConflictDialog(): void {
    const key = this.routingKey, sync = this.draftSync, remote = sync?.conflictFor(key), local = this.drafts.get(key);
    if (!sync || !remote || !local || this.sending || this.choosingHome || this.readingSharedChat) return;
    const { dialog, body } = this.modal(this.q<HTMLButtonElement>('#draft-conflict').title,
      this.t('Un’altra finestra ha salvato una versione diversa. Scegli quale tenere senza inviarla.'), 'draft-comparison');
    const versions = this.el('div','draft-versions'), actions = this.el('div','dialog-actions');
    for (const draft of [local,remote]) {
      const useLocal = draft === local;
      const title = useLocal ? this.t('Questa finestra') : this.t('Altra finestra');
      const card = this.el('section','draft-version');
      const model = this.route(draft.routeId);
      const info = [!draft.routeId || draft.routing?.intentRouting ? this.t('Modello automatico') : this.inferenceModelLabel(model) || draft.routeId];
      if (draft.reasoningEffort) info.push(this.t('Ragionamento') + ' · ' + this.reasoningLabel(draft.reasoningEffort,model));
      if (draft.routing) info.push(draft.routing.strategy === 'pinned' ? this.t('Attendi il modello') :
        draft.routing.accountSelection === 'same-model' ? this.t('Account diverso') : this.t('Alternativa autorizzata'));
      card.append(this.el('strong','',title),this.el('p','fine-print',info.join(' · ')));
      if (local.text || remote.text) {
        const preview = this.el('textarea');
        preview.readOnly = true; preview.rows = 5; preview.value = draft.text;
        preview.placeholder = this.t('Nessun testo'); preview.setAttribute('aria-label',title);
        card.append(preview);
      }
      if (draft.attachmentIds.length) {
        const available = this.draftAttachments(draft.attachmentIds);
        const files = draft.attachmentIds.map(id=>available.find(item=>item.id===id)?.name ?? this.t('Allegato non disponibile'));
        card.append(this.el('p','fine-print',files.join(' · ')));
      }
      if ((draft.text || draft.attachmentIds.length) && this.turnWorkspace() && draft.expectedWorkspace !== this.turnWorkspace())
        card.append(this.el('p','fine-print',this.t('Verifica la cartella prima di inviare.')));
      versions.append(card);
      actions.append(this.button(useLocal ? this.t('Mantieni questa versione') : this.t('Usa l’altra versione'), async () => {
        if (key !== this.routingKey || sync !== this.draftSync || local !== this.drafts.get(key) || sync.conflictFor(key) !== remote) {
          dialog.close(); return;
        }
        await sync.resolve(key, remote, useLocal);
        if (sync !== this.draftSync || this.disposed) return;
        this.renderDraftConflict();
        if (sync.conflictFor(key) === remote) throw new Error(this.t('Salvataggio non riuscito. Riprova.'));
        dialog.close();
        if (key === this.routingKey) this.q('#message-input').focus();
      }, { className: useLocal ? 'button primary' : 'button' }));
    }
    body.append(versions,actions);
  }
  private personalPickerDraft() {
    const routing = this.data?.workbenchFeatures?.personalPicker && this.routingOverrides.get(this.routingKey);
    const route = this.automaticModel ? undefined : this.route(this.routeId);
    const reasoningEffort = route && this.reasoningPreference(route);
    return { ...(routing ? {routing: structuredClone(routing)} : {}), ...(reasoningEffort !== undefined && {reasoningEffort}) };
  }
  private saveDraft(): void {
    if (!this.projectId || !this.canWrite || this.choosingHome || this.readingSharedChat) return;
    const key = `${this.projectId}/${this.conversationId || 'new'}`;
    const text = this.q<HTMLTextAreaElement>('#message-input').value;
    const previous = this.drafts.get(key);
    // Clearing the visible composer is not an acknowledgement. Navigation and
    // refresh must retain the saved text and attachments until delivery succeeds.
    if (!text && !this.composerAttachmentCount && this.outgoing && !this.outgoing.delivered &&
        !this.outgoing.failed && !this.outgoing.nextDraftStarted && this.currentOutgoing() && previous?.text===this.outgoing.text) return;
    // Visiting a chat displays an inherited model. Navigation alone must not
    // turn it into a personal preference competing with another window.
    if (!text && !this.composerAttachmentCount && !previous?.text && !previous?.attachmentIds.length &&
        !previous?.routeId && !this.routingOverrides.has(key) && previous?.reasoningEffort === undefined &&
        !this.shortcutProvider && !this.draftSync?.conflictFor(key)) return;
    const expectedWorkspace = text || this.composerAttachmentCount ? previous?.expectedWorkspace ?? this.turnWorkspace() : undefined;
    if (previous?.routeId && previous.reasoningEffort !== undefined && (previous.routeId !== this.routeId || this.automaticModel)) {
      const efforts = this.draftEfforts.get(key) ?? new Map<string, string | null>();
      efforts.set(previous.routeId, previous.reasoningEffort);
      this.draftEfforts.set(key, efforts);
    }
    const draft = { text, attachmentIds: this.composerAttachmentIds(), expectedWorkspace, routeId: this.routeId, ...this.personalPickerDraft() };
    this.drafts.set(key, draft); this.draftSync?.change(key, draft);
    this.renderDraftConflict();
    if (this.drafts.size > 100) {
      const oldest = [...this.drafts.keys()].find(id => id !== key && !this.draftSync?.conflictFor(id));
      if (oldest) { this.drafts.delete(oldest); this.draftEfforts.delete(oldest); }
    }
    if (this.draftTimer) { clearTimeout(this.draftTimer); if (this.draftTimerKey && this.draftTimerKey !== key) void this.draftSync?.save(this.draftTimerKey); }
    // Attachment selection is a discrete action. Start the CAS write now,
    // even if the user reloads the webview without typing another character.
    if (draft.attachmentIds.length !== (previous?.attachmentIds.length ?? 0) ||
        draft.attachmentIds.some((id,i)=>id !== previous?.attachmentIds[i])) {
      this.draftTimer = undefined;
      void this.draftSync?.save(key);
      return;
    }
    this.draftTimerKey = key;
    // Save each captured conversation even when navigation moves to another RC.
    this.draftTimer = setTimeout(() => { this.draftTimer = undefined; void this.draftSync?.save(key); }, 500);
  }
  private chatFiles(): Artifact[] {
    if (!this.data || this.readingSharedChat) return [];
    // Older uploads have no origin. A message in this thread (including the
    // copied prefix of a branch) is the only evidence they belong here.
    const referenced = new Set(this.conversation?.messages.flatMap(message => message.attachmentIds ?? []));
    const owner = this.data.user.id;
    return this.data.artifacts.filter(file => file.projectId === this.projectId && file.ownerId === owner &&
      chatAttachmentVisible(file, this.conversationId || 'new', referenced));
  }
  private draftAttachments(ids?: string[]): Artifact[] {
    if (!ids?.length) return [];
    const available = new Map(this.chatFiles().map(file => [file.id,file]));
    return [...new Set(ids)].flatMap(id => available.get(id) ?? []);
  }
  private get composerAttachmentCount(): number {
    return this.selectedAttachments.length + this.unavailableAttachments.length;
  }
  private composerAttachmentIds(): string[] {
    return [...this.selectedAttachments.map(file=>file.id), ...this.unavailableAttachments];
  }
  private restoreAttachments(ids: string[] = [], recheck = false): void {
    this.selectedAttachments = this.draftAttachments(ids);
    this.unavailableAttachments = [];
    if (!ids.length || this.readingSharedChat) return;
    // Ignore out-of-scope references from imported drafts. An actual selection
    // that disappears on refresh must never turn into a partial submission.
    const available = new Set(this.selectedAttachments.map(file=>file.id));
    this.unavailableAttachments = [...new Set(ids)].filter(id=>!available.has(id) &&
      (recheck || !this.data?.artifacts.some(file=>file.id === id)));
  }
  private registerUpload(file: Artifact): void {
    if (!this.data || this.data.artifacts.some(item=>item.id === file.id)) return;
    this.data.artifacts.push(file);
    if (this.loading) this.concurrentUploads.set(file.id,file);
  }
  private restoreDraft(loadRemote = true): void {
    const key = `${this.projectId}/${this.conversationId || 'new'}`, draft = this.drafts.get(key);
    const picker = this.root.querySelector<HTMLDialogElement>('.attachment-dialog[open][data-draft-key]');
    if (picker && picker.dataset.draftKey !== key) picker.close();
    if (this.attachmentEdit && this.attachmentEdit.dialog.dataset.managedConversation !== this.conversationId) this.attachmentEdit.dialog.close();
    if (this.requestedSelection?.key !== key) this.clearSelectionRequest();
    const pending=this.currentOutgoing();
    const inFlight=pending && !pending.delivered && !pending.failed && !pending.nextDraftStarted && draft?.text===pending.text &&
      draft.attachmentIds.join('/')===pending.files.map(file=>file.id).join('/');
    this.q<HTMLTextAreaElement>('#message-input').value = inFlight ? '' : draft?.text ?? '';
    this.restoreAttachments(inFlight ? [] : draft?.attachmentIds);
    this.renderAttachments();
    if (this.shortcutProvider) {
      this.setShortcutScope(new URLSearchParams(this.win.location.hash.slice(1)).has('route'));
      if (!this.shortcutRoutes(this.shortcutProvider).some(route => route.id === this.routeId)) this.routeId = '';
    } else {
      this.routeId = draft?.routeId || this.conversation?.routeId || this.project?.routes.primary ||
        this.data?.models.find(item => !this.provider(item.providerId)?.claudeSubscription && this.usableRoute(item))?.id || '';
    }
    this.renderDraftConflict();
    if (loadRemote && this.projectId && this.canWrite && !this.readingSharedChat) void this.draftSync?.load(key);
  }
  private steerDialog(run: Run): void { const { dialog, body } = this.modal(this.t('Guida la squadra'), this.t('L’istruzione viene conservata. La missione si mette in pausa; premi Riprendi per ripianificare il lavoro.')); const form = this.el('form'); const text = this.el('textarea'); text.rows = 5; text.required = true; text.maxLength = 12000; const submit = this.el('button', 'button primary full', this.t('Invia istruzione')); submit.type = 'submit'; const error = this.el('p', 'form-error'); error.hidden = true; form.append(this.field(this.t('Nuova indicazione'), text), error, submit); body.append(form); form.addEventListener('submit', event => { event.preventDefault(); void this.formAction(submit, error, async () => { await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/steer`, { text: text.value, ...this.controlRevision(run) }); dialog.close(); await this.refresh(); }); }); text.focus(); }

  private releaseDialog(run: Run): void {
    const project = this.data!.projects.find(item => item.id === run.projectId);
    const target = this.data!.targets.find(item => item.id === (run.spec?.targetId ?? project?.targetId));
    const recipe = run.spec?.deploymentRecipeId ?? project?.deploymentRecipeId;
    const { dialog, body } = this.modal(this.t('Rilascio in produzione'), this.t('Approvi questa consegna e la ricetta configurata, con le evidenze registrate.'));
    body.append(this.el('h3', '', run.goal), this.el('p', 'fine-print', this.t`Target ${target?.label ?? this.t('non configurato')} · Ricetta ${recipe ?? this.t('non configurata')}`));
    if (run.verification?.digest) body.append(this.el('p', 'fine-print', 'Revisione verificata'), this.el('code', 'release-digest', run.verification.digest));
    for (const evidence of this.data!.evidence.filter(item => item.runId === run.id)) { const row = this.el('p', 'fine-print'); row.textContent = `${evidence.ok ? '✓' : '!'} ${evidence.title}`; body.append(row); }
    body.append(this.info(this.t('Il servizio eseguirà la ricetta autorizzata sul target indicato e ne registrerà l’esito. La produzione sarà dichiarata riuscita soltanto dopo i controlli previsti.')));
    const error = this.el('p', 'form-error'); error.hidden = true; body.append(error);
    const button = this.button(this.t('Autorizza questo rilascio'), () => this.formAction(button, error, async () => { await this.api.request('POST', `/api/runs/${encodeURIComponent(run.id)}/release`, run.verification ? { verificationDigest: run.verification.digest } : {}); dialog.close(); await this.refresh(); }), { className: 'button primary full', icon: 'rocket', disabled: !this.operator || !run.verificationPassed || !recipe }); body.append(button);
  }

  private attachmentDialog(destination: 'chat' | 'knowledge', edit?: MessageAttachmentEdit): void {
    if (!this.project || !this.canWrite || (destination === 'chat' && this.readingSharedChat)) return;
    if (edit && (!edit.current() || edit.busy)) return;
    const scope = this.uploadScope(destination,edit);
    const selectedFiles = () => edit?.files ?? this.selectedAttachments;
    const key = this.routingKey;
    const valid = () => !this.disposed && scope.epoch === this.identityEpoch && this.projectId === scope.projectId &&
      this.canWrite && (!edit || edit.current() && !edit.busy) && (!scope.attach || (this.routingKey === key && !this.readingSharedChat));
    const { dialog, body } = this.modal(scope.attach ? this.t('Allega file') : this.t('Carica file'),
      scope.attach ? '' : this.t('I file restano privati. Puoi usarli nelle tue chat di quest’area di lavoro.'), 'attachment-dialog');
    if (scope.attach) dialog.dataset.draftKey = key;
    const actions = this.el('div', 'attachment-actions');
    const full = scope.attach && this.attachmentCount(scope) >= 12;
    actions.append(this.button(this.t('Scegli file…'), () => {
      dialog.close();
      if (!valid()) return;
      const input = edit?.fileInput ?? this.q<HTMLInputElement>('#file-input');
      // The chooser may return after navigation. Keep the original destination and draft.
      input.onchange = () => {
        const files = Array.from(input.files ?? []);
        input.value = '';
        input.onchange = null;
        void this.withAttachmentUpload(scope,()=>this.uploadFiles(files,scope));
      };
      input.click();
    }, { className: 'button primary full', icon: 'upload', disabled: full }));
    if (scope.attach && this.api.native && this.api.attachSelection) actions.append(this.button(this.t('Allega la selezione di VS Code'), () => {
      dialog.close();
      if (!valid()) return;
      const id = this.win.crypto.randomUUID();
      if (this.requestedSelection) return;
      const missing = () => {
        if (this.requestedSelection?.id !== id) return;
        this.clearSelectionRequest();
        if (edit) { edit.busy = false; edit.render(); }
        else this.updateComposer();
        this.uploadProblem(scope,new Error(this.english ? 'VS Code did not return a selection.' : 'VS Code non ha restituito una selezione.'));
      };
      this.requestedSelection = { id, key, epoch: scope.epoch, edit, timer:this.win.setTimeout(missing,15000) };
      if (edit) { edit.problem(''); edit.busy = true; edit.render(); }
      else this.updateComposer();
      try { this.api.attachSelection?.(id); } catch { missing(); }
    }, { className: 'button full', icon: 'code', disabled: full || !!this.requestedSelection }));
    const formats = this.el('dl','attachment-formats');
    for (const [label,limit] of [
      [this.t('Testo e Markdown'),'1 MiB'],
      [this.t('PDF, DOCX e immagini (PNG, JPEG, WebP, GIF)'),'5 MiB'],
    ]) {
      formats.append(this.el('dt','',label),this.el('dd','',limit));
    }
    body.append(actions, formats);
    if (!scope.attach) return;
    if (full) body.append(this.el('p', 'fine-print', this.t('Puoi allegare fino a 12 file a un messaggio.')));
    const ui = this.viewControls();
    const files = this.chatFiles().sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    for (const project of [false,true]) {
      const group = files.filter(file => (file.attachmentScope === 'project') === project && file.conversationId !== 'new');
      if (!group.length) continue;
      const existing = this.el('details', 'attachment-library');
      existing.append(this.el('summary', '', this.t(project ? 'File del progetto' : 'File di questa chat')));
      const list = this.el('div', 'attachment-library-list');
      const seen = new Set<string>();
      for (const file of group) {
        const identity = file.diffSelection || !file.sha256 ? file.id : JSON.stringify([file.name, file.sha256]);
        if (seen.has(identity)) continue;
        seen.add(identity);
        const selected = () => selectedFiles().some(item => item.id === file.id ||
          (!file.diffSelection && file.sha256 && item.name === file.name && item.sha256 === file.sha256));
        const row = this.el('div','attachment-library-row');
        row.append(this.button(file.name, () => {
          if (!valid() || !dialog.open || this.attachmentCount(scope) >= 12 || selected()) return;
          const current = this.draftAttachments([file.id])[0];
          if (!current) { dialog.close(); return; }
          selectedFiles().push(current);
          if (edit) { edit.problem(''); edit.render(); }
          else { this.saveDraft(); this.renderAttachments(); this.updateComposer(); }
          dialog.close();
        }, { className: 'button full', icon: 'file', title: file.name + ' · ' + this.time(file.createdAt), disabled: full || selected() }));
        row.append(attachmentButton(file,ui,ui.openAttachment,true));
        list.append(row);
      }
      existing.append(list);
      body.append(existing);
    }
  }

  private uploadScope(destination: 'chat' | 'knowledge', edit?: MessageAttachmentEdit) {
    return { epoch: this.identityEpoch, key: this.routingKey, projectId: this.projectId, conversationId: this.conversationId, attach: destination === 'chat', edit };
  }
  private pasteImages(event: ClipboardEvent, edit?: MessageAttachmentEdit): void {
    if (event.defaultPrevented || this.disposed || this.choosingHome || this.sending || !this.project ||
        !this.canWrite || this.readingSharedChat || edit && !edit.current()) return;
    const images = clipboardImages(event.clipboardData);
    if (!images.length) return;
    event.preventDefault();
    const scope = this.uploadScope('chat',edit);
    void this.withAttachmentUpload(scope,()=>this.uploadFiles(images,scope,true));
  }

  private clearSelectionRequest(): void {
    if (this.requestedSelection) this.win.clearTimeout(this.requestedSelection.timer);
    this.requestedSelection = undefined;
  }
  private get uploadingDraft(): boolean {
    const request=this.requestedSelection;
    return !!request && !request.edit && request.epoch===this.identityEpoch && request.key===this.routingKey ||
      this.attachmentUploads.has(`${this.identityEpoch}:${this.routingKey}`);
  }

  // Serialize quick consecutive pastes and file picks per draft. Keep typing
  // enabled, but never submit the message before its attachments arrive.
  private async withAttachmentUpload(scope: ReturnType<ControlRoom['uploadScope']>, upload:()=>Promise<void>): Promise<void> {
    if (!scope.attach) return upload();
    const edit = scope.edit;
    const key = edit ?? `${scope.epoch}:${scope.key}`;
    const previous = this.attachmentUploads.get(key);
    if (edit && (!edit.current() || edit.busy && !previous)) return;
    const pending = (previous ?? Promise.resolve()).then(upload).catch(error=>this.uploadProblem(scope,error));
    this.attachmentUploads.set(key,pending);
    if (!previous) {
      if (edit) { edit.problem(''); edit.busy = true; edit.render(); }
      else if (this.uploadingDraft) this.updateComposer();
    }
    await pending;
    if (this.attachmentUploads.get(key) !== pending) return;
    this.attachmentUploads.delete(key);
    if (this.disposed || scope.epoch !== this.identityEpoch) return;
    if (edit) { edit.busy = false; edit.render(); }
    else if (this.routingKey === scope.key) this.updateComposer();
  }

  private uploadProblem(scope: ReturnType<ControlRoom['uploadScope']>, error:unknown): void {
    if (scope.epoch !== this.identityEpoch || this.disposed || scope.attach && this.routingKey !== scope.key) return;
    if (scope.edit) { if (scope.edit.current()) scope.edit.problem(this.errorMessage(error)); }
    else this.showBanner(this.errorMessage(error), true);
  }

  private attachmentCount(scope: ReturnType<ControlRoom['uploadScope']>): number {
    if (scope.edit) return scope.edit.files.length;
    return this.routingKey === scope.key ? this.composerAttachmentCount : this.drafts.get(scope.key)?.attachmentIds.length ?? 0;
  }

  private async uploadFiles(files: File[], scope: ReturnType<ControlRoom['uploadScope']>, pasted = false): Promise<void> {
    if (!files.length || !this.canWrite || scope.epoch !== this.identityEpoch || this.disposed) return;
    if (scope.attach && this.attachmentCount(scope) + files.length > 12) {
      this.uploadProblem(scope,new Error(this.t('Puoi allegare fino a 12 file a un messaggio.')));
      return;
    }
    if (!scope.edit && scope.attach && scope.key === this.routingKey) this.saveDraft();
    const uploaded:Artifact[]=[];
    for (const file of files) {
      try {
        if (scope.epoch !== this.identityEpoch || this.disposed || scope.edit && !scope.edit.current()) return;
        const name = pasted ? clipboardImageName(file) : file.name;
        if (pasted && !name) throw new Error(this.english ? 'Paste a PNG, JPEG, WebP or GIF image.' : 'Incolla un’immagine PNG, JPEG, WebP o GIF.');
        if (name && binaryAttachmentMime(name)) {
          if (file.size > MAX_BINARY_ATTACHMENT_BYTES) throw new Error(this.t`${name}: supera il limite di 5 MiB.`);
          const bytes = new Uint8Array(await file.arrayBuffer());
          let raw = '';
          for (let offset = 0; offset < bytes.length; offset += 32768) {
            raw += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
          }
          await this.uploadAttachment(name, this.win.btoa(raw), scope, 'base64',uploaded);
        } else {
          if (file.size > MAX_TEXT_ATTACHMENT_BYTES) throw new Error(this.t`${file.name}: supera il limite di 1 MiB.`);
          const bytes = await file.arrayBuffer();
          let content: string;
          try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
          catch { throw new Error(this.t`${file.name}: formato non supportato. Usa testo UTF-8, PDF, DOCX, PNG, JPEG, WebP o GIF.`); }
          if (content.includes('\0')) throw new Error(this.t`${file.name}: formato non supportato. Usa testo UTF-8, PDF, DOCX, PNG, JPEG, WebP o GIF.`);
          await this.uploadAttachment(file.name, content, scope,undefined,uploaded);
        }
      } catch (error) { this.uploadProblem(scope,error); }
    }
    if(!uploaded.length || scope.epoch!==this.identityEpoch || this.disposed) return;
    if (!scope.attach) await this.refreshThreads();
    if(scope.epoch!==this.identityEpoch || this.disposed || scope.attach && scope.key!==this.routingKey) return;
    const added=uploaded.length===1 ? this.t`File aggiunto: ${uploaded[0].name}` :
      (this.english?'Files added':'File aggiunti')+' · '+uploaded.length+'/'+files.length;
    this.toast(uploaded.some(a=>a.textAvailability==='unavailable') ? added+'. '+this.t('Testo non disponibile. Puoi scaricare l’originale.') : added);
  }

  private async uploadAttachment(name: string, content: string, scope: ReturnType<ControlRoom['uploadScope']>, encoding?: 'base64', uploaded?:Artifact[]): Promise<void> {
    const destination = scope.attach ? {conversationId: scope.conversationId || 'new'} : {attachmentScope: 'project'};
    await this.addAttachment(scope,()=>this.api.request<Artifact>('POST', '/api/artifacts', {
      projectId: scope.projectId, name, content, kind: 'attachment', ...destination, ...(encoding && { encoding }),
    }),{uploaded});
  }

  // Keep the draft and its checks identical whether the client supplies bytes
  // or the coordinator builds a snapshot of the selected lines.
  private async addAttachment(scope: ReturnType<ControlRoom['uploadScope']>, create:()=>Promise<Artifact>,
    result:{uploaded?:Artifact[]} | {diffAttached:()=>void}): Promise<void> {
    if (!scope.projectId) { this.toast(this.t('Scegli prima un progetto.'), true); return; }
    if (this.disposed || !this.canWrite || scope.epoch !== this.identityEpoch || !this.data?.projects.some(project => project.id === scope.projectId)) return;
    if (scope.edit && !scope.edit.current()) return;
    const key = scope.key;
    const selected = () => this.routingKey === key;
    const count = () => this.attachmentCount(scope);
    if (scope.attach && !scope.edit && selected()) this.saveDraft();
    try {
      if (scope.attach && count() >= 12) throw new Error(this.t('Puoi allegare fino a 12 file a un messaggio.'));
      const artifact = await create();
      if (this.disposed || !this.canWrite || scope.epoch !== this.identityEpoch || !this.data?.projects.some(project => project.id === scope.projectId)) return;
      if (scope.edit && !scope.edit.current()) return;
      if (artifact.projectId !== scope.projectId || artifact.ownerId !== this.data.user.id || artifact.kind !== 'attachment' ||
          (scope.edit || 'diffAttached' in result) && (!artifact.attachmentScope || !scope.conversationId) ||
          artifact.diffSelection && artifact.diffSelection.conversationId !== scope.conversationId ||
          (artifact.attachmentScope && (scope.attach ? artifact.attachmentScope !== 'chat' || artifact.conversationId !== (scope.conversationId || 'new')
            : artifact.attachmentScope !== 'project'))) throw new Error(this.t('Conversazione non disponibile.'));
      // A just-created chat is already authorized by POST, while its paged
      // index can still be one refresh behind. Also accept off-page chats.
      const exists = !scope.conversationId || this.data.conversations.some(chat => chat.id === scope.conversationId &&
        chat.projectId === scope.projectId && chat.ownerId === artifact.ownerId) || this.data.chatArchive?.ids.includes(scope.conversationId);
      if (scope.attach && !exists) return;
      this.registerUpload(artifact);
      if (scope.edit) {
        if (!selected()) return;
        if (count() >= 12) throw new Error(this.t('Puoi allegare fino a 12 file a un messaggio.'));
        if (!scope.edit.files.some(item=>item.id===artifact.id)) scope.edit.files.push(artifact);
        if (artifact.textAvailability === 'unavailable') scope.edit.problem(this.t('Testo non disponibile. Puoi scaricare l’originale.'));
        return;
      }
      if (scope.attach) {
        if (count() >= 12) throw new Error(this.t('Puoi allegare fino a 12 file a un messaggio.'));
        if (selected()) {
          if (!this.selectedAttachments.some(item => item.id === artifact.id)) this.selectedAttachments.push(artifact);
          this.saveDraft(); this.renderAttachments();
          if ('diffAttached' in result) result.diffAttached();
        } else {
          const previous = this.drafts.get(key) ?? {text:'',attachmentIds:[],routeId:''};
          if (!previous.attachmentIds.includes(artifact.id)) {
            const draft = { ...previous, attachmentIds: [...previous.attachmentIds, artifact.id] };
            this.drafts.set(key, draft); this.draftSync?.change(key, draft); await this.draftSync?.save(key);
          }
        }
      }
      if ('diffAttached' in result) return;
      if (result.uploaded) {result.uploaded.push(artifact); return;}
      if (!scope.attach) await this.refreshThreads();
      if (scope.epoch === this.identityEpoch && !this.disposed && (!scope.attach || (exists && selected()))) {
        const added = this.t`File aggiunto: ${artifact.name}`;
        this.toast(artifact.textAvailability === 'unavailable' ? `${added}. ${this.t('Testo non disponibile. Puoi scaricare l’originale.')}` : added);
      }
    } catch (error) { this.uploadProblem(scope,error); }
  }

  private renderAttachments(): void {
    const container = this.q('#attachments-preview');
    const key = JSON.stringify([this.identityEpoch,this.routingKey,this.english,this.selectedAttachments,this.unavailableAttachments]);
    if (this.attachmentRenderKey === key) return;
    this.attachmentRenderKey = key;
    container.replaceChildren();
    container.hidden = !this.composerAttachmentCount;
    const ui = this.viewControls();
    for (const artifact of this.selectedAttachments) {
      const chip = this.el('span','attachment-chip');
      const remove = this.button('',()=>{
        this.selectedAttachments = this.selectedAttachments.filter(item => item.id !== artifact.id);
        this.saveDraft(); this.renderAttachments(); this.updateComposer();
        this.q('#attach-file').focus();
      },{className:'icon-button attachment-remove',icon:'close',title:this.t`Rimuovi ${artifact.name} dal prossimo messaggio`});
      chip.append(attachmentButton(artifact,ui,ui.openAttachment),remove);
      container.append(chip);
    }
    for (const id of this.unavailableAttachments) {
      const chip = this.el('span','attachment-chip attachment-unavailable');
      const name = this.t('Allegato non disponibile');
      chip.append(this.el('span','truncate',name), this.button('',()=>{
        this.unavailableAttachments = this.unavailableAttachments.filter(item=>item !== id);
        this.saveDraft(); this.renderAttachments(); this.updateComposer();
        this.q('#attach-file').focus();
      },{className:'icon-button attachment-remove',icon:'close',title:this.t`Rimuovi ${name} dal prossimo messaggio`}));
      container.append(chip);
    }
  }

  private openAttachment(file: Artifact): void {
    const key = this.routingKey, epoch = this.identityEpoch;
    const current = () => !this.disposed && key === this.routingKey && epoch === this.identityEpoch &&
      !!this.data?.artifacts.some(item=>sameAttachment(file,item));
    if (!current()) { this.toast(this.t('File non più disponibile')); return; }
    previewAttachment(this.root,this.viewControls(),file,{
      current, download:()=>this.downloadArtifact(file),
      read:extracted=>this.api.request<Artifact & {content:string}>('GET',
        '/api/artifacts/'+encodeURIComponent(file.id)+(extracted ? '/text' : '')),
    });
  }
  private async attachDiffSelection(selection: import('../src/shared/diff-lines.ts').DiffSelection, attached?:()=>void): Promise<void> {
    const chat = this.conversation;
    if (!chat || this.readingSharedChat || !this.canWrite) return;
    const scope = this.uploadScope('chat');
    await this.withAttachmentUpload(scope,()=>this.addAttachment(scope,
      ()=>this.api.request<Artifact>('POST',`/api/conversations/${encodeURIComponent(chat.id)}/diff-selection`,selection),
      {diffAttached:()=>{ attached?.(); this.q('#message-input').focus(); }}));
  }

  private async openArtifact(id: string, diff = false): Promise<void> {
    const epoch = this.identityEpoch;
    const current = () => !this.disposed && epoch === this.identityEpoch;
    const metadata = this.data?.artifacts.find(file => file.id === id);
    if (metadata?.encoding === 'base64') { await this.downloadArtifact(metadata); return; }
    let artifact: Artifact & { content: string };
    try { artifact = await this.api.request<Artifact & { content: string }>('GET', `/api/artifacts/${encodeURIComponent(id)}`); }
    catch (error) { if (current()) throw error; return; }
    if (!current()) return;
    if (artifact.encoding === 'base64') { await this.downloadArtifact(artifact); return; }
    if (!diff) { this.textDialog(artifact.name, artifact.content); return; }
    const { body, dialog } = this.modal(artifact.name);
    const chat = this.conversation;
    const canQuote = this.canWrite && !this.readingSharedChat && chat?.messages.some(message=>message.runId===artifact.runId && message.role==='assistant');
    body.append(diffView(this.document,artifact.content,canQuote ? async (first,last)=>{
      if (chat?.id !== this.conversationId) return;
      await this.attachDiffSelection({artifactId:artifact.id,first,last},()=>dialog.close());
    } : undefined));
    if (this.api.openDiff) body.append(this.button(this.english ? 'Open patch in editor' : 'Apri patch nell’editor',
      () => this.api.openDiff!(artifact.content), {className:'button small subtle',icon:'code'}));
  }
  private async downloadArtifact(artifact: Artifact): Promise<void> {
    await this.saveDownload(`/api/artifacts/${encodeURIComponent(artifact.id)}/download`, artifact.path?.split('/').pop() || artifact.name);
  }


  private contextElement(report: ContextReport): HTMLElement {
    const summary = this.el('div');
    const budget = this.t`${this.formatNumber(report.estimatedTokens)} token stimati / ${this.formatNumber(report.budgetTokens)} disponibili · ${this.formatNumber(report.reservedOutputTokens)} riservati alla risposta.`;
    summary.append(this.el('p', 'context-summary', report.truncated ? this.t`${budget} Alcune fonti sono state escluse o ridotte.` : budget));
    const list = this.el('ul', 'context-list');
    const projectId = this.projectId;
    for (const source of report.sources) {
      const item = this.el('li');
      const copy = this.el('span', '', `${source.included ? '✓' : '−'} ${source.title}`);
      copy.append(this.el('p', 'fine-print', `${source.reason}${source.revision === undefined ? '' : this.t` · revisione ${source.revision}`}`));
      const citation = source.citation;
      if (citation) copy.append(this.button(this.t('Apri fonte citata'), () => this.openKnowledgeSource(projectId, citation), { className: 'text-button' }));
      item.append(copy, this.el('small', '', `${this.formatNumber(source.estimatedTokens)} tok`)); list.append(item);
    }
    summary.append(list, this.el('p', 'fine-print', this.t`Metodo di stima · ${report.estimator}`));
    return summary;
  }
  private contextDialog(report: ContextReport): void {
    const { dialog, body } = this.modal(this.t('Il contesto dell’agente'), this.t('Fonti incluse, esclusioni e budget della richiesta.'), 'context-source');
    body.append(this.contextElement(report));
    if (this.conversationId) {
      const actions = this.el('footer', 'dialog-footer chat-context-actions');
      actions.append(this.button(this.t('Stato del lavoro'), () => this.checkpointDialog(), { className: 'button subtle', icon: 'layers' }));
      dialog.append(actions);
    }
  }
  private textDialog(title: string, text: string): void { const { body } = this.modal(title); const content = this.el('div', 'message-body'); content.style.paddingLeft = '0'; content.append(renderMarkdown(this.document, text)); body.append(content); }

  private async usersDialog(): Promise<void> {
    if (!this.data || !this.operator) return;
    const {id,role:currentRole} = this.data.user;
    const admin = currentRole === 'admin', epoch = this.identityEpoch;
    const current = () => !this.disposed && epoch === this.identityEpoch && this.data?.user.id === id && this.data.user.role === currentRole;
    type Person = Pick<Bootstrap['user'],'id'|'name'|'role'> & {createdAt?:string};
    const result = await this.api.request<{users:Person[]} | Person[]>('GET',admin ? '/api/users' : '/api/workbench/server-members');
    if (!current() || this.view !== 'connections') return;
    const users = [...(Array.isArray(result) ? result : result.users)];
    users.sort((a,b) => Number(b.id === id) - Number(a.id === id) || a.name.localeCompare(b.name,this.english ? 'en' : 'it'));
    const {dialog,body} = this.modal(this.t('Utenti della control room'),
      this.t('Identità, accessi e ruoli sono verificati sul server. Le conversazioni personali restano separate.'),'users-dialog');
    const permissions = {
      admin: this.english ? 'Manages users, infrastructure and releases' : 'Gestisce utenti, infrastruttura e rilasci',
      operator: this.english ? 'Operates servers and manages releases' : 'Opera sui server e gestisce i rilasci',
      member: this.english ? 'Works with agents in assigned projects' : 'Lavora con gli agenti nei progetti assegnati',
      viewer: this.english ? 'Can view authorized resources' : 'Consulta le risorse autorizzate in sola lettura',
    };
    const people = this.el('ul','room-user-list');
    for (const person of users) {
      const row = this.el('li','room-user');
      const name = this.el('strong','',person.name);
      if (id === person.id) name.append(this.el('span','fine-print',this.english ? ' (you)' : ' (tu)'));
      const role = this.el('span','room-role',this.roleLabels[person.role] ?? person.role);
      const detail = this.el('div','record-fields fine-print');
      detail.append(this.el('span','',permissions[person.role]));
      if (admin && person.createdAt) detail.append(this.el('span','',(this.english ? 'Joined ' : 'Dal ') + this.dateTime(person.createdAt)));
      row.append(name,role,detail);
      people.append(row);
    }
    body.append(people);
    if (!admin) return;
    const create = this.el('details','advanced room-add-user');
    create.append(this.el('summary','',this.t('Crea utente')));
    const form = this.el('form');
    const name = this.input('text','',this.t('Nome della persona'));
    name.required = true;
    name.maxLength = 120;
    const role = this.select(['member','viewer','operator','admin'].map(value => ({value,label:this.roleLabels[value]!})), 'member');
    const grant = this.field(this.t('Ruolo'),role,permissions.member);
    role.addEventListener('change', () => {
      grant.querySelector('.fine-print')!.textContent = permissions[role.value as keyof typeof permissions];
    });
    const error = this.el('p','form-error');
    error.hidden = true;
    const submit = this.el('button','button primary full',this.t('Crea utente'));
    submit.type = 'submit';
    form.append(this.field(this.t('Nome'),name),grant,error,submit);
    create.append(form);
    body.append(create);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!current() || !dialog.open) return;
      void this.formAction(submit,error,async () => {
        const created = await this.api.request<{user:{name:string};token:string}>('POST','/api/users',{name:name.value,role:role.value});
        if (!current()) return;
        dialog.close();
        const secret = this.modal(this.t('Chiave del nuovo utente'),this.t`Chiave di ${created.user.name}. Copiala ora e consegnala alla persona tramite un canale appropriato.`);
        const input = this.input('text',created.token);
        input.readOnly = true;
        input.setAttribute('aria-label',this.t('Chiave personale mostrata una sola volta'));
        secret.body.append(input,this.el('p','fine-print',this.t('Questa chiave viene mostrata una sola volta e non sarà inclusa nello storico della chat.')));
        input.select();
      });
    });
  }

  private async startAccountLogin(accountId: string, options?: { command?: string; docsUrl?: string; stayInChat?: boolean }): Promise<void> {
    const attempt = this.beginAccountLogin(accountId, options);
    const current = () => this.loginAttempt === attempt && this.loginAccountId === accountId;
    this.renderLoginSnapshot({ accountId, status: 'starting' });
    const loginPath = `/api/accounts/${encodeURIComponent(accountId)}/login`;
    try {
      const pending = await this.api.request<Record<string, unknown>>('GET', loginPath);
      if (!current()) return;
      if (pending.status === 'starting' || pending.status === 'pending') { this.renderLoginSnapshot(pending); return; }
      const login = await this.api.request<Record<string, unknown>>('POST', loginPath, {});
      if (current() && typeof login.status === 'string') this.renderLoginSnapshot(login);
    } catch (error) {
      if (current()) this.renderLoginSnapshot({ accountId, status: 'error', message: this.errorMessage(error) });
    }
  }

  private beginAccountLogin(accountId: string, options?: typeof this.loginOptions): number {
    this.scheduleLoginCheck();
    const previous = this.accountLoginDialog; this.accountLoginDialog = undefined; previous?.close();
    this.loginAccountId = accountId; this.loginOptions = options; this.loginFingerprint = undefined;
    this.currentLoginOperation = undefined; this.finishedLoginOperation = undefined;
    return ++this.loginAttempt;
  }

  private async checkAntigravityVerification(accountId: string, stayInChat = false): Promise<void> {
    const attempt = this.beginAccountLogin(accountId, {verification:true, stayInChat});
    const current = () => this.loginAttempt === attempt && this.loginAccountId === accountId;
    this.renderLoginSnapshot({accountId, status:'checking-verification'});
    try {
      const result = await this.api.request<{chatAccess: string; accountVerificationUri?: string}>('POST',
        `/api/accounts/${encodeURIComponent(accountId)}/verification`, {});
      if (current()) this.renderLoginSnapshot({...result, accountId, status:'complete'});
    } catch (error) {
      if (current()) this.renderLoginSnapshot({accountId, status:'error', message:this.errorMessage(error)});
    }
  }

  private loginEvent(event: RunEvent): void {
    const data = event.data;
    if (!data || this.loginOptions?.verification || data.accountId !== this.loginAccountId || !this.loginAccountId) return;
    this.renderLoginSnapshot(data);
    if (data.status !== 'complete' || data.chatAccess !== 'verification-required' || data.accountVerificationUri) return;
    const accountId = this.loginAccountId, attempt = this.loginAttempt;
    const operationId = data.operationId;
    void this.api.request<Record<string, unknown>>('GET', `/api/accounts/${encodeURIComponent(accountId)}/login`).then(snapshot => {
      if (attempt === this.loginAttempt && accountId === this.loginAccountId && snapshot.status === 'complete' && snapshot.operationId === operationId)
        this.renderLoginSnapshot(snapshot);
    }).catch(() => {});
  }

  private renderLoginSnapshot(data: Record<string, unknown>): void {
    const accountId = typeof data.accountId === 'string' ? data.accountId : this.loginAccountId;
    const account = this.account(accountId);
    const antigravity = this.provider(account?.providerId)?.kind === 'antigravity';
    const verification = this.loginOptions?.verification === true;
    const complete = data.status === 'complete';
    const operationId = typeof data.operationId === 'string' ? data.operationId : undefined;
    const keepResult = complete && (antigravity || verification);
    if (operationId && this.finishedLoginOperation === operationId && !complete) return;
    if (operationId) this.currentLoginOperation = operationId;
    if (keepResult && operationId) this.finishedLoginOperation = operationId;
    if (complete && !keepResult || data.status === 'cancelled') {
      const stayInChat = this.loginOptions?.stayInChat;
      this.accountLoginDialog?.close(); this.accountLoginDialog = undefined; this.loginAccountId = undefined; this.loginOptions = undefined; this.loginFingerprint = undefined;
      if (this.loginTimer) clearTimeout(this.loginTimer);
      if (complete) {
        this.toast(stayInChat ? (this.english ? 'Sign-in complete.' : 'Accesso completato.') : this.t('Accesso completato. Scegli il modello dell’account.'));
        const epoch = this.identityEpoch, scope = this.routingKey;
        void this.refresh().then(() => {
          if (!stayInChat && !this.disposed && epoch === this.identityEpoch && scope === this.routingKey && accountId && this.account(accountId)) this.modelDialog(undefined, accountId);
        });
      }
      return;
    }
    const pending = data.status === 'pending' || data.status === 'starting';
    const checking = data.status === 'checking-verification';
    if (!pending && !keepResult && !checking && data.status !== 'error') return;
    if (!this.accountLoginDialog?.isConnected) {
      const title = verification ? (this.english ? 'Google account verification' : 'Verifica account Google') : this.t('Accedi con il servizio ufficiale');
      const detail = antigravity ? [this.t('Antigravity'), account?.label].filter(Boolean).join(' · ')
        : this.t('Completa l’autorizzazione nel sito del provider. Puoi riprendere la procedura da Account e connessioni.');
      const { dialog } = this.modal(title, detail, 'login-dialog');
      this.accountLoginDialog = dialog;
      dialog.addEventListener('close', () => {
        if (this.accountLoginDialog === dialog) { this.accountLoginDialog = undefined; this.loginAccountId = undefined; this.loginOptions = undefined; this.loginFingerprint = undefined; this.currentLoginOperation = undefined; this.finishedLoginOperation = undefined; this.scheduleLoginCheck(); }
      });
    }
    const fingerprint = JSON.stringify([accountId, data.status, data.operationId, data.phase, data.userCode, data.verificationUri, data.responseRequired, data.message, data.chatAccess, data.accountVerificationUri]);
    this.scheduleLoginCheck(pending ? accountId : undefined);
    if (this.loginFingerprint === fingerprint) return;
    this.loginFingerprint = fingerprint;
    const body = this.accountLoginDialog.querySelector<HTMLElement>('.dialog-body')!;
    body.replaceChildren();
    if (keepResult && accountId) {
      this.renderAntigravityLoginResult(body, accountId, data);
      void this.refresh().catch(() => {});
      return;
    }
    if (checking) {
      const status = this.el('p','fine-print',this.english ? 'Checking Google account access…' : 'Controllo l’accesso dell’account Google…');
      status.setAttribute('role','status'); body.append(status);
      return;
    }
    if (typeof data.userCode === 'string') {
      const code = this.input('text', data.userCode); code.readOnly = true; code.setAttribute('aria-label', this.t('Codice temporaneo di accesso'));
      body.append(this.field(this.t('Codice temporaneo'), code));
    }
    const providerLink = this.loginActionLink(this.t('Apri autorizzazione ufficiale'), data.verificationUri,
      ['auth.openai.com', 'auth0.openai.com', 'chatgpt.com', 'accounts.google.com']);
    if (providerLink) body.append(providerLink);
    if (data.responseRequired === true && pending && accountId && operationId) this.loginResponseForm(body, accountId, operationId, antigravity);
    if (data.status === 'error') {
      const error = this.el('p', 'form-error', typeof data.message === 'string' ? data.message : this.t('Accesso non riuscito.')); error.setAttribute('role', 'alert'); body.append(error);
      if (accountId) body.append(this.button(this.t('Riprova'), () => verification
        ? this.checkAntigravityVerification(accountId, this.loginOptions?.stayInChat)
        : this.startAccountLogin(accountId, this.loginOptions), { className: 'button primary' }));
    } else {
      const progress = data.phase === 'submitting-code' ? (this.english ? 'Waiting for Google to accept the code…' : 'Attendo la conferma del codice da Google…')
        : data.phase === 'checking-account' ? (this.english ? 'Code accepted. Checking the account…' : 'Codice accettato. Controllo l’account…')
        : data.status === 'starting' ? this.t('Attendo le istruzioni di autorizzazione…')
        : data.responseRequired && !antigravity ? this.t('Completa l’accesso nel browser, poi invia il codice restituito dal provider.')
        : data.responseRequired ? '' : this.t('Attendo la conferma del servizio.');
      if (progress) {
        const status = this.el('p','fine-print',progress); status.setAttribute('role','status'); body.append(status);
      }
      if (accountId) body.append(this.button(this.t('Annulla richiesta di accesso'), async () => {
        const snapshot = await this.api.request<Record<string, unknown>>('DELETE', `/api/accounts/${encodeURIComponent(accountId)}/login`);
        this.renderLoginSnapshot({ accountId, ...snapshot, status: snapshot.status ?? 'cancelled' });
      }, { className: 'button subtle' }));
    }
    if (this.loginOptions?.command) {
      const fallback = this.el('details', 'advanced');
      fallback.append(this.el('summary', '', this.t('Usa il terminale del coordinator')), this.el('p', 'fine-print', this.t('Conserva il comando, annulla la richiesta guidata ed eseguilo con l’utente del servizio. Poi riapri Verifica account.')), this.el('pre', 'connect-command', this.loginOptions.command));
      body.append(fallback);
    }
  }

  private loginActionLink(label: string, value: unknown, hosts: string[], useNative = true): HTMLElement | undefined {
    if (typeof value !== 'string') return;
    const url = URL.parse(value);
    if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || !hosts.includes(url.hostname)) return;
    if (useNative && this.api.native && this.api.openAuth) return this.button(label, () => this.api.openAuth?.(url.href), {className:'button primary full'});
    const link = this.el('a','button primary full',label);
    link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
    return link;
  }

  private renderAntigravityLoginResult(body: HTMLElement, accountId: string, data: Record<string, unknown>): void {
    const { verification, stayInChat } = this.loginOptions ?? {};
    const required = data.chatAccess === 'verification-required';
    const available = data.chatAccess === 'available';
    const title = required ? (this.english ? 'Google verification required' : 'Verifica Google richiesta')
      : available ? (this.english ? 'Chat access confirmed' : 'Accesso alla chat verificato')
      : verification ? (this.english ? 'Chat access still unconfirmed' : 'Accesso alla chat da verificare')
      : (this.english ? 'Google authorization completed' : 'Autorizzazione Google completata');
    const result = this.el('div','notice');
    result.setAttribute('role','status');
    result.append(this.el('strong','',title));
    if (!verification) result.append(this.el('p','',this.english
      ? 'Google accepted the authorization code and Antigravity returned the model catalog.'
      : 'Google ha accettato il codice di autorizzazione e Antigravity ha restituito il catalogo dei modelli.'));
    if (required) result.append(this.el('p','',this.english
      ? 'Chat requires a separate account verification. Complete it with the same Google account, then check again here.'
      : 'La chat richiede una verifica separata. Completala con lo stesso account Google e poi ricontrolla qui.'));
    else if (!available) result.append(this.el('p','',this.english
      ? 'Send a message when you are ready to check whether the selected model can respond.'
      : 'Quando sei pronto, invia un messaggio per controllare se il modello selezionato risponde.'));
    body.append(result);
    if (required) {
      const label = this.english ? 'Open Google verification' : 'Apri verifica Google';
      const url = typeof data.accountVerificationUri === 'string' && URL.parse(data.accountVerificationUri);
      const target = url && URL.parse(url.searchParams.get('continue') ?? '');
      const official = url && url.origin === 'https://accounts.google.com' && url.pathname === '/v3/signin/continue' && !url.hash &&
        target && target.origin === 'https://developers.google.com' && !target.username && !target.password &&
        !['client_id','code','redirect_uri','response_type','state'].some(key => url.searchParams.has(key));
      const link = official ? this.loginActionLink(label, url.href, ['accounts.google.com']) : undefined;
      if (link) body.append(link);
      else {
        const fallback = this.loginActionLink(this.english ? 'Open Antigravity' : 'Apri Antigravity',
          'https://antigravity.google.com/', ['antigravity.google.com'], false);
        if (fallback) body.append(fallback);
      }
    }
    const actions = this.el('div','dialog-actions');
    if (required || !available) actions.append(this.button(this.english ? 'Check chat access' : 'Ricontrolla accesso alla chat',
      () => this.checkAntigravityVerification(accountId, stayInChat), {className:'button subtle'}));
    if (!required && !stayInChat) actions.append(this.button(this.t('Scegli modello'), () => {
      this.accountLoginDialog?.close();
      if (this.account(accountId)) this.modelDialog(undefined, accountId);
    }, {className:'button primary'}));
    actions.append(this.button(stayInChat ? (this.english ? 'Back to chat' : 'Torna alla chat') : this.t('Chiudi'),
      () => this.accountLoginDialog?.close(), {className:'button subtle'}));
    body.append(actions);
  }

  private scheduleLoginCheck(accountId?: string): void {
    if (this.loginTimer) clearTimeout(this.loginTimer);
    const attempt = this.loginAttempt;
    if (accountId) this.loginTimer = setTimeout(() => {
      const current = () => this.loginAttempt === attempt && this.loginAccountId === accountId && !this.disposed;
      if (!current()) return;
      void this.api.request<Record<string, unknown>>('GET', `/api/accounts/${encodeURIComponent(accountId)}/login`).then(snapshot => {
        if (!current()) return;
        if (snapshot.status === 'idle' && this.currentLoginOperation) this.renderLoginSnapshot({accountId,status:'error',message:this.english
          ? 'This authorization has expired. Start a new sign-in to get a new code.'
          : 'L’autorizzazione è scaduta. Avvia un nuovo accesso per ottenere un altro codice.'});
        else if (['starting', 'pending', 'error', 'cancelled', 'complete'].includes(String(snapshot.status))) this.renderLoginSnapshot(snapshot);
        else this.scheduleLoginCheck(accountId);
      }).catch(() => { if (current()) this.scheduleLoginCheck(accountId); });
    }, 3000);
  }

  private loginResponseForm(body: HTMLElement, accountId: string, operationId: string, antigravity: boolean): void {
    const form = this.el('form', 'login-response-form');
    const code = this.input('password', '', this.t('Codice o URL di reindirizzamento')); code.maxLength = 4096; code.required = true; code.autocomplete = 'off';
    const label = antigravity ? (this.english ? 'Google authorization code' : 'Codice di autorizzazione Google') : this.t('Risposta di autorizzazione');
    if (antigravity) {
      const helpText = this.api.native
        ? (this.english ? 'Copy the code shown by Google, then paste it in the VS Code prompt.' : 'Copia il codice mostrato da Google, poi incollalo nella richiesta di VS Code.')
        : (this.english ? 'Copy the code shown by Google and paste it into this field.' : 'Copia il codice mostrato da Google e incollalo in questo campo.');
      const help = this.el('p','fine-print',helpText); help.id = 'google-authorization-help';
      form.append(help); code.setAttribute('aria-describedby', help.id);
    }
    if (!this.api.native) form.append(this.field(label, code));
    const error = this.el('p', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert');
    const submitLabel = this.api.native ? this.t('Invia codice da VS Code') : this.t('Invia codice');
    const submit = this.el('button', 'button primary full', submitLabel);
    submit.type = 'submit'; form.append(error, submit); body.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (submit.disabled || this.loginAccountId !== accountId || !form.isConnected) return;
      const value = code.value.trim(); code.value = '';
      if (!this.api.native && !value) return;
      const attempt = this.loginAttempt;
      void this.formAction(submit, error, async () => {
        const result = await this.api.request<Record<string, unknown>>('POST', `/api/accounts/${encodeURIComponent(accountId)}/login/respond`, { operationId, ...(this.api.native ? { requestCode: true } : { code: value }) });
        if (typeof result.status === 'string' && attempt === this.loginAttempt && accountId === this.loginAccountId) this.renderLoginSnapshot(result);
      });
    });
  }

  private confirm(title: string, detail: string, action: () => Promise<void>): void { const { dialog, body } = this.modal(title, detail); const error = this.el('p', 'form-error'); error.hidden = true; const actions = this.el('div', 'dialog-actions'); const confirm = this.button(this.t('Conferma'), () => this.formAction(confirm, error, async () => { await action(); dialog.close(); }), { className: 'button danger' }); actions.append(this.button(this.t('Annulla'), () => dialog.close(), { className: 'button subtle' }), confirm); body.append(error, actions); }
  private async formAction(button: HTMLButtonElement, error: HTMLElement, action: () => Promise<void>): Promise<void> { button.disabled = true; error.setAttribute('role','alert'); error.hidden = true; try { await action(); } catch (reason) { error.textContent = this.errorMessage(reason); error.hidden = false; } finally { button.disabled = false; } }
  private async perform(button: HTMLButtonElement, action: () => void | Promise<void>): Promise<void> {
    if (button.disabled) return;
    const dialog = button.closest('dialog[open]');
    dialog?.querySelector('.dialog-action-error')?.remove();
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      const message = this.errorMessage(error);
      if (dialog?.isConnected && dialog.hasAttribute('open')) {
        const feedback = this.el('p', 'form-error dialog-action-error');
        feedback.setAttribute('role', 'alert');
        (dialog.querySelector('.dialog-body') ?? dialog).prepend(feedback);
        feedback.textContent = message;
        feedback.scrollIntoView?.({block: 'nearest'});
      } else {
        this.showBanner(message, true);
      }
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }
  private deliveryNoticeKey(runId: string, digest: string): string {
    return `${runId}:${digest}`;
  }

  private dismissVisibleDeliveryNotices(): void {
    const notices = this.q('#toasts');
    for (const notice of notices.querySelectorAll<HTMLElement>('[data-delivery-notice]')) {
      const runId = notice.dataset.deliveryNotice;
      if (runId) this.dismissedDeliveryNotices.add(this.deliveryNoticeKey(runId, notice.dataset.digest ?? ''));
      notice.remove();
    }
  }

  private updateDeliveryNotices(previous: Run[], current: Run[]): void {
    const verified = (run: Run) => run.mode === 'mission' && run.verificationPassed === true &&
      (run.status === 'succeeded' || run.status === 'awaiting_release') && !!run.verification?.outputFiles?.length;
    const notices = this.q('#toasts');
    const before = new Map(previous.map(run => [run.id, run]));
    const durable = this.data?.pendingDeliveries;
    const rows = durable ?? current.filter(run => {
      if (!verified(run)) return false;
      const last = before.get(run.id);
      return last ? !verified(last) : this.events.some(event => event.runId === run.id && event.type === 'verification.recorded');
    }).map(run => ({runId:run.id,projectId:run.projectId,goal:run.goal,digest:run.verification!.digest}));
    for (const notice of notices.querySelectorAll<HTMLElement>('[data-delivery-notice]')) {
      const key = notice.dataset.deliveryNotice ? this.deliveryNoticeKey(notice.dataset.deliveryNotice, notice.dataset.digest ?? '') : '';
      const keep = (!key || !this.dismissedDeliveryNotices.has(key)) && (durable
        ? durable.some(row => row.runId === notice.dataset.deliveryNotice && row.digest === notice.dataset.digest)
        : current.some(run => run.id === notice.dataset.deliveryNotice && verified(run)));
      if (!keep) notice.remove();
    }
    const epoch = this.identityEpoch;
    for (const row of rows) {
      const key = this.deliveryNoticeKey(row.runId, row.digest);
      if (this.dismissedDeliveryNotices.has(key)) continue;
      if (Array.from(notices.children).some(el => (el as HTMLElement).dataset.deliveryNotice === row.runId)) continue;
      const notice = this.el('div','toast delivery-notice');
      notice.dataset.deliveryNotice = row.runId; notice.dataset.digest = row.digest;
      const project = this.data?.projects.find(project => project.id === row.projectId);
      notice.append(this.el('strong','',this.t('Consegna verificata')), this.el('span','',[project?.name,row.goal].filter(Boolean).join(' · ')));
      const actions = this.el('div','row');
      let failedReadMessage = '';
      const markDismissed = () => {
        if (failedReadMessage && this.q('#banner > span').textContent === failedReadMessage) this.clearBanner();
        this.dismissedDeliveryNotices.add(key);
        if (this.data?.pendingDeliveries) {
          this.data.pendingDeliveries = this.data.pendingDeliveries.filter(
            item => !(item.runId === row.runId && item.digest === row.digest),
          );
        }
        notice.remove();
      };
      const finish = async (open: boolean) => {
        for (const button of actions.querySelectorAll('button')) button.disabled = true;
        let opened = false;
        try {
          const run = open
            ? (this.data?.runs.find(item => item.id === row.runId) ??
              await this.api.request<Run>('GET','/api/runs/' + encodeURIComponent(row.runId)))
            : undefined;
          if (epoch !== this.identityEpoch || this.disposed) return;
          if (run) {
            if (!notice.isConnected) return;
            this.openRun(run,'control');
            this.setTeamDrawer(false);
            this.root.querySelector('.thread-deliveries')?.scrollIntoView?.({ block:'nearest' });
            opened = true;
          }
          if (durable) await this.api.request('POST','/api/me/deliveries/' + encodeURIComponent(row.runId) + '/read',{digest:row.digest});
          if (epoch !== this.identityEpoch || this.disposed) return;
          markDismissed();
          if (durable) this.scheduleRefresh();
        } catch (error) {
          if (epoch !== this.identityEpoch || this.disposed) return;
          if (open) {
            for (const button of actions.querySelectorAll('button')) button.disabled = false;
            failedReadMessage = opened
              ? this.t('Conferma di lettura non riuscita. Usa Chiudi per riprovare.') + ' ' + this.errorMessage(error)
              : this.errorMessage(error);
            this.showBanner(failedReadMessage, true);
          } else markDismissed();
          if (durable) this.scheduleRefresh();
        }
      };
      actions.append(this.button(this.t('Apri consegna'), () => finish(true), {className:'button small'}),
        this.button(this.t('Chiudi'), () => finish(false), {className:'text-button small'}));
      notice.append(actions); notices.append(notice);
    }
  }

  private updateBackgroundApprovalNotice(): void {
    const container=this.q('#toasts');
    const pending=this.data?.approvals.find(approval=>approval.parkedOperationDigest && approval.status==='pending' && Date.parse(approval.expiresAt)>Date.now() &&
      this.data?.runs.some(run=>run.id===approval.runId && run.status==='paused' && run.conversationId!==this.conversationId && this.canControlRun(run,'approve')));
    const existing=container.querySelector<HTMLElement>('[data-background-approval]');
    if(existing?.dataset.backgroundApproval===pending?.id && existing) return;
    existing?.remove();
    if(!pending) return;
    const run=this.data!.runs.find(run=>run.id===pending.runId)!;
    const notice=this.el('div','toast delivery-notice'); notice.dataset.backgroundApproval=pending.id;
    notice.append(this.el('strong','',this.t('Serve approvazione')),this.el('span','',this.runConversationTitle(run)));
    notice.append(this.button(this.t('Apri missione'),()=>{notice.remove();this.openRun(run,'control');},{className:'button small'}));
    container.append(notice);
  }

  private toast(text: string, error = false, notice?:'access-notice'): void {
    const stack = this.q('#toasts'), previous = stack.lastElementChild;
    if (!error && previous?.matches('.toast:not(.error, .delivery-notice)') && previous.textContent === text) previous.remove();
    const toast = this.el('div', error ? 'toast error' : 'toast', text);
    if(notice) {
      stack.querySelector('.'+notice)?.remove();
      toast.classList.add(notice);
    }
    stack.append(toast);
    setTimeout(() => toast.remove(), 5500);
  }
  private showBanner(message: string, error = false, kind: 'transient-refresh' | 'persistent' = 'persistent'): void {
    this.q('#banner').querySelector('.retry-refresh')?.remove();
    this.bannerKind = kind;
    const banner = this.q('#banner'); banner.hidden = false; banner.classList.toggle('error', error); this.q('#banner > span').textContent = message;
  }
  private clearBanner(onlyTransient = false): void {
    if (onlyTransient && this.bannerKind !== 'transient-refresh') return;
    this.bannerKind = 'none';
    const banner = this.q('#banner'); banner.hidden = true; banner.classList.remove('error');
  }
  private async downloadJson(name: string, value: unknown): Promise<void> { await this.downloadText(name, JSON.stringify(value, null, 2), 'application/json'); }
  private async downloadText(name: string, text: string, mime: string): Promise<void> { if (this.api.native && this.api.saveFile) { await this.api.saveFile(name, text, mime); this.toast(this.t('Esportazione salvata.')); return; } const url = URL.createObjectURL(new Blob([text], { type: mime })); const link = this.el('a'); link.href = url; link.download = safeFilename(name); this.root.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.cancelRecovery(); this.messageHistory.clear(); this.liveAnswers.clear(); this.renderedMessages.clear(); this.clearTeamJourney(); this.conversationHistory.clear(); this.homeHistory?.clear(); clearTimeout(this.threadSearchTimer); this.draftSync?.dispose(); if (this.draftTimer) clearTimeout(this.draftTimer); this.subscription?.(); if (this.refreshTimer) clearTimeout(this.refreshTimer); if (this.packetTimer) clearTimeout(this.packetTimer); if (this.loginTimer) clearTimeout(this.loginTimer); if (this.streamFrame !== undefined) this.win.cancelAnimationFrame(this.streamFrame); for (const dispose of this.disposers) dispose(); this.api.dispose?.(); this.root.replaceChildren(); }
}

function initials(name: string): string { return name.split('·')[0].match(/[\p{L}\p{N}]+/gu)?.slice(0, 2).map(item => item.charAt(0).toUpperCase()).join('') || 'Y'; }
function safeFilename(input: string): string { return input.replace(/[^\p{L}\p{N}._-]/gu, '-').slice(0, 80) || 'conversazione'; }

if (typeof document !== 'undefined') { const root = document.getElementById('app'); if (root && !root.dataset.mounted) { root.dataset.mounted = 'true'; mountApp(root, createApi()); } }

function createLocaleFormats(language: string) {
  return {
    language,
    time: new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }),
    dateTime: new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'short' }),
    relative: new Intl.RelativeTimeFormat(language, { numeric: 'auto' }),
    numbers: new Map<number, Intl.NumberFormat>(),
  };
}
