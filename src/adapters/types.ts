import type { Message, ToolDefinition, ToolCall, ChatToolDelta, Usage, ProviderMetadata, RuntimeEvent, ApprovalRequest, GenerationOptions, MayaModel } from './vendor/core/types.ts';

export type { Message, ToolDefinition, ToolCall, Usage, ProviderMetadata, RuntimeEvent, ApprovalRequest };
export type { ChatContentPart, ChatToolDelta } from './vendor/core/types.ts';
export type AdapterKind = 'cluster' | 'openai-compatible' | 'gemrouter' | 'ollama' | 'openai-responses' | 'gemini' | 'codex' | 'antigravity' | 'anthropic' | 'claude-cli';

/** Trusted server configuration. Secrets are supplied separately, never returned in catalog data. */
export interface AdapterConnection {
  id: string;
  label: string;
  kind: AdapterKind;
  baseUrl?: string;
  /** Only supplied by the coordinator for its own configured admission node. */
  admissionOrigin?: string;
  accountId?: string;
  maya?: MayaModel;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** Service-managed native profile directory, never supplied by a client. */
  isolatedProfilePath?: string;
  claudeSubscription?: { identityHash: string };
  includedUsageOnly?: boolean;
  /** Digest of the Codex identity whose owner confirmed automatic reload is disabled. */
  codexNoReloadIdentity?: string;
  codexExtraCreditsIdentity?: string;
  codexSharedIncludedOnly?: boolean;
}
export interface ModelSelection extends GenerationOptions { id: string; contextWindow?: number; maxOutputTokens?: number; }
export interface DiscoveredModel {
  maxOutputTokens?: number;
  id: string;
  label: string;
  contextWindow?: number;
  acpContextWindow?: number;
  capabilities: Array<'chat' | 'tools' | 'embedding' | 'vision'>;
  supportedReasoningEfforts?: string[];
  defaultReasoningEffort?: string;
  capabilitySource: 'provider' | 'unknown';
}
export interface QuotaObservation {
  state: 'known' | 'unknown' | 'limited';
  observedAt: string;
  source: 'provider-headers' | 'official-runtime' | 'unknown';
  remainingRequests?: number;
  remainingTokens?: number;
  remainingProjectTokens?: number;
  requestResetAt?: string;
  tokenResetAt?: string;
  projectTokenResetAt?: string;
  retryAfterMs?: number;
  codexIncludedPlanWindows?: true;
  buckets?: Array<{ id: string; label: string; windows: Array<{ name: string; usedPercent: number; remainingPercent: number; windowMinutes?: number; resetsAt?: number }> }>;
}
export interface DiscoveryResult { models: DiscoveredModel[]; quota: QuotaObservation; warnings: string[]; declaredOnly?: boolean; catalogComplete?: boolean; sessionExpiresAt?: string; }
export interface InferenceMetrics {
  totalMs: number;
  ttftMs?: number;
  prefillMs?: number;
  prefillTokensPerSecond?: number;
  decodeTokensPerSecond?: number;
  contextLimit?: number;
  contextUsed?: number;
  contextRemaining?: number;
  sources: { usage: 'provider' | 'engine' | 'unknown'; ttft: 'gateway'; prefill: 'engine' | 'unknown'; decode: 'engine' | 'unknown'; context: 'configured' | 'unknown' };
}
export interface InferenceResult {
  text: string;
  webResearch?: import('../shared/web-research.ts').WebResearch;
  reasoningSummary?: import('../shared/turn-trace.ts').ProviderSummary;
  reasoningContent?: string;
  toolCalls: ToolCall[];
  usage?: Usage;
  metrics: InferenceMetrics;
  finishReason?: string;
  providerMetadata?: ProviderMetadata;
  quota: QuotaObservation;
}
export interface InferenceRequest {
  /** Safe terminal protocol metadata; never provider text, arguments or reasoning. */
  onProtocolObservation?: (observation: {
    provider: 'claude-cli';
    status: 'success' | 'error' | 'missing-result';
    subtype: 'success' | 'error_max_turns' | 'error_max_structured_output_retries' | 'error_during_execution' | 'error_max_budget_usd' | 'other';
    numTurns?: number;
    apiStatus?: number;
    structuredOutputPresent: boolean;
    outputSchema: boolean;
    maxTurns: number;
    outputTokensPerTurn?: number;
    outputTokensReserved?: number;
    usage?: Usage;
  }) => void;
  /** Coordinator-generated output schema for an explicitly selected harness transport. */
  outputSchema?: Record<string, unknown>;
  /** Dedicated provider research turn containing only the authorized public lookup. */
  webSearch?: true;
  onWebSearchActivity?: () => void;
  connection: AdapterConnection;
  model: ModelSelection;
  secret?: string;
  messages: Message[];
  tools?: ToolDefinition[];
  generationWatch?: import('./generation-watch.ts').GenerationWatch;
  /** Opt into a sliding inactivity timer for chat. Only report new model output. */
  onProgress?: () => void;
  signal: AbortSignal;
  onText: (text: string) => void;
  onReasoning?: (delta: string) => void;
  onReasoningActivity?: () => void;
  /** Full public snapshot for the current model invocation, never a private delta. */
  onReasoningSummary?: (summary: import('../shared/turn-trace.ts').ProviderSummary) => void;
  onToolDelta?: (delta: ChatToolDelta) => void;
  timeoutMs?: number;
}
export interface EmbedRequest {
  connection: AdapterConnection;
  model: string;
  secret?: string;
  texts: string[];
  signal: AbortSignal;
  maxEmbeddingChars?: number;
  invokeBatch?: (tokens:number, send:()=>Promise<EmbeddingResult>)=>Promise<EmbeddingResult>;
}
export interface EmbeddingResult { quota?: QuotaObservation; model: string; dimensions: number; vectors: number[][]; inputTokens?: number; }
export interface NativeRequest {
  webSearch?: true;
  webQuery?: string;
  isolatedText?: boolean;
  observedQuotaReservePercent?: number;
  connection: AdapterConnection;
  model: ModelSelection;
  cwd: string;
  prompt: string;
  /** Trusted coordinator instructions, separate from conversation and tool data. */
  systemInstructions?: string;
  /** Native structured output contract, supported by the Codex app-server. */
  outputSchema?: Record<string, unknown>;
  readOnly: boolean;
  workspaceTools?: import('./vendor/core/types.ts').ExternalWorkspaceTools;
  /** Opt into a sliding inactivity timer for chat. Only report new model output. */
  onProgress?: () => void;
  signal: AbortSignal;
  approve: (request: ApprovalRequest) => Promise<boolean>;
  onEvent: (event: RuntimeEvent) => void;
  resumeId?: string;
  requestTimeoutMs?: number;
  turnTimeoutMs?: number;
}
export interface NativeResult {
  text: string;
  webResearch?: import('../shared/web-research.ts').WebResearch;
  webDiagnostics?: Record<string, unknown>;
  sessionId: string;
  usage?: Usage;
  quota: QuotaObservation;
  reasoningSummary?: import('../shared/turn-trace.ts').ProviderSummary;
  thinkingMs?: number;
  actions?: import('./vendor/core/types.ts').RuntimeAction[];
}
