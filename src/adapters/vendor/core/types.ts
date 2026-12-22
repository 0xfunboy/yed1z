export type ProviderKind = 'openai-compatible' | 'openai-responses' | 'gemini' | 'codex' | 'antigravity' | 'anthropic';

export interface GenerationOptions {
  temperature?: number;
  topP?: number;
  stop?: string[];
  enableThinking?: boolean;
  reasoningEffort?: string;
  templateReasoningEffort?: string;
  reasoningBudgetTokens?: number;
  toolChoice?: 'none' | 'auto' | 'required' | { type: 'function'; function: { name: string } };
  parallelToolCalls?: boolean;
}

/** Server-selected operating mode of a Project Maya model. */
export interface MayaModel { baseModel: string; ablate: boolean; }

export interface Profile extends GenerationOptions {
  id: string;
  name: string;
  kind: ProviderKind;
  model: string;
  maya?: MayaModel;
  accountId: string;
  baseUrl?: string;
  command?: string;
  args?: string[];
  contextWindow?: number;
  maxOutputTokens?: number;
  headers?: Record<string, string>;
  /** Non-secret environment overrides for CLI processes. */
  env?: Record<string, string>;
}

export interface ToolCall { id: string; name: string; arguments: string; }
export interface ChatToolDelta {
  index: number;
  id?: string;
  type?: 'function';
  function?: { name?: string; arguments?: string };
}
export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } };
export interface ProviderMetadata {
  kind: ProviderKind;
  model: string;
  profileId: string;
  accountId: string;
  endpoint: string;
  items: Record<string, unknown>[];
}
export interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  contentParts?: ChatContentPart[];
  reasoningContent?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  providerMetadata?: ProviderMetadata;
}
export interface ToolDefinition { name: string; description: string; parameters: Record<string, unknown>; strict?: boolean; }
export interface Usage { inputTokens: number; outputTokens: number; cachedInputTokens?: number; reasoningTokens?: number; }
export interface CompletionRequest {
  outputSchema?: Record<string, unknown>;
  profile: Profile;
  apiKey?: string;
  messages: Message[];
  tools: ToolDefinition[];
  generationWatch?: import('../../generation-watch.ts').GenerationWatch;
  /** Opt into a sliding inactivity timer for chat. Only report new model output. */
  onProgress?: () => void;
  signal: AbortSignal;
  onText: (text: string) => void;
  onReasoning?: (delta: string) => void;
  onReasoningActivity?: () => void;
  onReasoningSummary?: (summary: import('../../../shared/turn-trace.ts').ProviderSummary) => void;
  onToolDelta?: (delta: ChatToolDelta) => void;
}
export interface CompletionResult {
  text: string;
  reasoningSummary?: import('../../../shared/turn-trace.ts').ProviderSummary;
  reasoningContent?: string;
  toolCalls: ToolCall[];
  usage?: Usage;
  finishReason?: string;
  providerMetadata?: ProviderMetadata;
  remainingRequests?: number;
  /** Complete observed header state, with independent counter expiries. */
  limits?: import('../providers/limits.ts').ObservedLimits;
  engineTiming?: { prefillMs?: number; prefillTokensPerSecond?: number; decodeTokensPerSecond?: number };
}
export interface HttpCompleter { complete(request: CompletionRequest): Promise<CompletionResult>; }

export interface RuntimeAction {
  title: string;
  kind?: 'command' | 'tool' | 'file' | 'status';
  detail?: string;
  status?: string;
  terminal?: import('../../../shared/turn-trace.ts').TerminalReceipt;
}
export interface RuntimeEvent {
  type: 'text' | 'tool' | 'status' | 'usage' | 'quota' | 'summary' | 'reasoning';
  summary?: import('../../../shared/turn-trace.ts').ProviderSummary;
  actionId?: string;
  action?: RuntimeAction;
  text?: string;
  name?: string;
  detail?: string;
  usage?: Usage;
  quota?: Record<string, unknown>;
}
export interface ApprovalRequest {
  title: string;
  detail: string;
  kind: 'command' | 'write' | 'network' | 'other';
}
export interface ExternalWorkspaceTools {
  definitions: ToolDefinition[];
  execute: (tool: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ ok: boolean; output: string }>;
}
export interface ExternalRequest {
  webSearch?: true;
  webQuery?: string;
  profile: Profile;
  cwd: string;
  /** Complete instruction plus any context not yet seen by the saved runtime session. */
  prompt: string;
  /** Trusted host instructions; never derive this field from user/history text. */
  systemInstructions?: string;
  outputSchema?: Record<string, unknown>;
  resumeId?: string;
  readOnly: boolean;
  includedUsageOnly?: boolean;
  codexNoReloadIdentity?: string;
  codexExtraCreditsIdentity?: string;
  codexSharedIncludedOnly?: boolean;
  observedQuotaReservePercent?: number;
  workspaceTools?: ExternalWorkspaceTools;
  /** Opt into a sliding inactivity timer for chat. Only report new model output. */
  onProgress?: () => void;
  signal: AbortSignal;
  onEvent: (event: RuntimeEvent) => void;
  approve: (request: ApprovalRequest) => Promise<boolean>;
}
export interface ExternalResult {
  text: string;
  webResearch?: import('../../../shared/web-research.ts').WebResearch;
  webDiagnostics?: Record<string, unknown>;
  sessionId: string;
  usage?: Usage;
  reasoningSummary?: import('../../../shared/turn-trace.ts').ProviderSummary;
  thinkingMs?: number;
  actions?: RuntimeAction[];
}
export interface ExternalBackend { run(request: ExternalRequest): Promise<ExternalResult>; }

export interface ChatEntry {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  text: string;
  createdAt: string;
  profileId?: string;
  model?: string;
  status?: 'streaming' | 'complete' | 'cancelled' | 'error';
  label?: string;
}
export interface RemoteSession { id: string; historyCursor: number; fingerprint: string; }
export interface Session {
  id: string;
  title: string;
  workspaceKey: string;
  createdAt: string;
  updatedAt: string;
  entries: ChatEntry[];
  messages: Message[];
  remoteSessions: Record<string, RemoteSession>;
}
export interface AccountUsage {
  accountId: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Provider-reported quota only. Absence means unknown, never unlimited. */
  remainingRequests?: number;
  cooldownUntil?: number;
  lastError?: string;
  updatedAt: string;
}
export interface TeamTask {
  id: string;
  role: string;
  profileId: string;
  status: 'queued' | 'running' | 'complete' | 'error' | 'cancelled';
  output?: string;
}
export interface UiState {
  workspaceName: string;
  trusted: boolean;
  profiles: Array<Pick<Profile, 'id' | 'name' | 'kind' | 'model' | 'accountId'>>;
  activeProfileId?: string;
  sessions: Array<Pick<Session, 'id' | 'title' | 'updatedAt'>>;
  activeSession?: Session;
  running: boolean;
  usage: AccountUsage[];
  teamTasks: TeamTask[];
  error?: string;
}

export type UiCommand =
  | { type: 'ready' }
  | { type: 'send'; text: string; mode?: 'agent' | 'plan' }
  | { type: 'cancel' }
  | { type: 'selectProfile'; profileId: string }
  | { type: 'selectSession'; sessionId: string }
  | { type: 'newSession' }
  | { type: 'addProfile' }
  | { type: 'manageProfiles' }
  | { type: 'setCredential' }
  | { type: 'login' }
  | { type: 'openMemory' }
  | { type: 'exportSession' }
  | { type: 'addSelection' }
  | { type: 'runTeam'; text: string };
