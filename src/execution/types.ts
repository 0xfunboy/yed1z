import type { RemoteGitOperation } from './remote-git-types.ts';
import type { InfrastructureOperation, InfrastructurePolicy } from './infrastructure-policy.ts';
import type { WorktreeOperation } from './worktree-operation.ts';
import type { TerminalInspection } from '../shared/terminal-request.ts';
export interface CommandRecipe {
  id: string;
  label: string;
  /** Operator-owned argv, never interpolated with model output. No shell is used. */
  argv: string[];
  cwd?: string;
  timeoutMs?: number;
  /** Only explicitly marked verification recipes can satisfy a delivery check. */
  verification?: boolean;
  /** Infrastructure/release controllers may run this recipe; model tools cannot. */
  controllerOnly?: boolean;
}
export interface DeploymentRecipe {
  id: string;
  label: string;
  /** Verification recipes run before the approval boundary. */
  verify: string[];
  steps: string[];
  /** Deployment commands run from a frozen copy of the approved artifact, not
   * the editable checkout. Existing recipes must explicitly opt into this cwd. */
  artifact?: { mode: 'snapshot' };
  health: { url: string; expectedStatus?: number; expectedText?: string; timeoutMs?: number; attempts?: number;
    /** The running application reports the deployed SHA-256, via exactly one selector. */
    version?: { header?: string; jsonField?: string } };
  rollback?: string[];
}
export interface ExecutionTarget {
  id: string;
  nodeId: string;
  kind: 'local' | 'ssh' | 'editor';
  /** In-memory transport for an authenticated, project-scoped editor session. */
  editorExecute?: (request: ExecutionRequest) => Promise<ExecutionResult>;
  editorPath?: string;
  editorPlatform?: 'win32' | 'darwin' | 'linux';
  editorHost?: string;
  /** Absolute shell of the authenticated editor host. This is not a sandbox. */
  editorShell?: string;
  /** Negotiated OS confinement, never inferred from an editor folder or role. */
  commandSandbox?: 'linux-bwrap-v1';
  commandSandboxUnavailableReason?: string;
  editorFindFiles?: boolean;
  editorAssetExport?: boolean;
  editorExport?: (request: import('./asset-export.ts').AssetExportRequest) => Promise<ExecutionResult>;
  /** Absolute path on the execution machine; configured by its operator. */
  workspaceRoot: string;
  /** Operator-approved browsing namespace. Mutations require a proper child
   * workspace and must stay disjoint from the node's persistent journal. */
  workspaceSubdirectoriesOnly?: boolean;
  sshHost?: string;
  sshPort?: number;
  remoteNode?: string;
  remoteRunner?: string;
  remoteConfig?: string;
  /** Equal for target/SSH aliases which address the same physical execution host. */
  resourceMachineId?: string;
  /** Node-owned durable receipts, outside all editable project workspaces. */
  runnerStateDirectory?: string;
  /** Bump on an operator-controlled coordinator cutover; stale runners are refused. */
  runnerGeneration?: number;
  /** Operator-owned resource aliases. SSH requires an identical policy on the node. */
  infrastructure?: InfrastructurePolicy;
  /** Restrict a managed policy to the original server even if another record uses the same target. */
  infrastructureServerId?: string;
  /** Explicit, matching coordinator/runner opt-in to public workspace downloads. */
  workspaceDownloadHosts?: string[];
  /** Requires an explicitly enabled Linux runner and a pinned digest. */
  workspaceDurableDownloads?: boolean;
  /** Coordinator only. Allow verified child downloads from a registered SSH root chat. */
  workspaceRootDownloads?: boolean;
  commands: CommandRecipe[];
  deployments?: DeploymentRecipe[];
}
export interface WorkspaceRevision {
  digest: string;
  gitCommit?: string;
  artifactDigest?: string;
}
export type Operation =
  | import('./download.ts').DownloadOperation
  | import('./asset-export.ts').AssetTransfer
  | import('./explorer-upload.ts').UploadTransfer
  | InfrastructureOperation
  | WorktreeOperation
  | RemoteGitOperation
  | { kind: 'browse-directory'; adminBrowse?: true; path?: string; cursor?: string; view?: 'explorer' }
  | { kind: 'attest-workspace'; path?: string }
  | { kind: 'inspect-file'; path: string; adminBrowse?: true }
  | { kind: 'inspect-workbench-entry'; path: string }
  | { kind: 'scan-workbench'; repositories: true; path?: string; cursor?: string } | { kind: 'scan-workbench'; adminBrowse?: true; query: string; path?: string; view?: 'explorer'; destination?: 'exact'|'suffix' }
  | { kind: 'trash-workbench-entry'; path: string; identity: string; boundedPath?: true; directoryIdentity?: string; machineIdentity?: string }
  | { kind: 'prepare'; parentIdentity?: string }
  | { kind: 'snapshot' }
  | { kind: 'read-output'; path: string; raw?: boolean }
  | { kind: 'list'; directory?: string }
  | { kind: 'hash-file'; path: string; sha256?: string }
  | { kind: 'read'; path: string; startLine?: number; endLine?: number }
  | { kind: 'search'; query: string; directory?: string }
  | { kind: 'search-workbench-text'; query: string; path?: string }
  | { kind: 'inspect-terminal'; inspection: TerminalInspection }
  | { kind: 'create-directory'; path: string; boundedPath?: true }
  | { kind: 'write'; boundedPath?: true; path: string; content: string; expectedSha256?: string }
  | { kind: 'command'; recipeId: string; captureOutputs?: boolean; observeChanges?: boolean }
  | { kind: 'process'; serverExecution?: {mode:'native-v1'; path:string; machineIdentity:string; directoryIdentity:string}; executable: string; args: string[]; cwd?: string; timeoutMs?: number; observeChanges?: boolean }
  | { kind: 'verify'; recipeId: string; expectedRecipeDigest?: string }
  | { kind: 'deploy'; recipeId: string; expectedWorkspaceDigest?: string; expectedRecipeDigest?: string; expectedArtifactDigest?: string }
  | { kind: 'inspect_download'; operationId: string; actorId: string; download: import('./download.ts').DownloadOperation }
  | { kind: 'receipt'; operationId: string }
  | { kind: 'inspect_process'; includeStopped?: boolean; operationId: string; resource: import('../resource-quarantine.ts').WorkspaceResource }
  | { kind: 'reconcile_receipt'; operationId: string; outcome: 'applied' | 'not_applied' | 'rolled_back'; note: string; executorStopped: boolean; actorId: string }
  | { kind: 'telemetry' }
  | { kind: 'command-capability'; direct?:true };
export interface ExecutionApproval {
  serverCommandDigest?:string;
  /** A broad run grant does not authorize a newly proposed process. */
  requiresExplicitApproval?: true;
  /** Native editor has bound each Git -C operand to the scoped directory proof. */
  verifiedGitDirectory?: true;
  kind: 'write' | 'command' | 'deployment';
  title: string;
  detail: string;
  targetId: string;
  workspace: string;
  digest: string;
}
export interface ExecutionEvidence {
  infrastructure?: InfrastructureOperation;
  /** A service restart may have taken effect even when systemctl returned an error. */
  uncertain?: boolean;
  patch?: {text: string; truncated: boolean; path: string};
  terminal?: import('../shared/turn-trace.ts').TerminalReceipt;
  kind: string;
  targetId: string;
  workspace: string;
  startedAt: string;
  finishedAt: string;
  recipeId?: string;
  exitCode?: number | null;
  signal?: string | null;
  timedOut?: boolean;
  cancelled?: boolean;
  /** Editor observed process termination after an interruption. This is not a rollback. */
  nativeStopConfirmed?: boolean;
  sandboxStopConfirmed?: boolean;
  serverStopConfirmed?:boolean;
  truncated?: boolean;
  outputSha256?: string;
  healthStatus?: number;
  /** Health is observed from the execution machine, not globally. */
  healthUrl?: string;
  rollback?: 'not-configured' | 'not-needed' | 'succeeded' | 'failed' | 'unverified';
  artifactDigest?: string;
  sourceDigest?: string;
  healthArtifactDigest?: string;
  previousArtifactDigest?: string;
  rollbackArtifactDigest?: string;
  operationId?: string;
  stepId?: string;
}
export interface ExecutionStepReceipt {
  id: string;
  phase: 'deploy' | 'rollback';
  recipeId: string;
  state: 'running' | 'succeeded' | 'failed' | 'uncertain';
  startedAt: string;
  finishedAt?: string;
  evidence?: ExecutionEvidence[];
}
export interface ExecutionResult {
  ok: boolean;
  output: string;
  exitCode?: number | null;
  changedFiles?: string[];
  evidence: ExecutionEvidence[];
  data?: unknown;
  denied?: boolean;
}
export interface ExecutionRequest {
  /** Derived by the coordinator from owner, project and conversation, never from tool arguments. */
  downloadScope?: string;
  /** Supervisor controlled by the server, never by client or model arguments. */
  stageDownload?: (identity:string,folder:string)=>Promise<{file:string;bytes:number;confirm:()=>Promise<void>;publish:(destination:string)=>void;release?:()=>void}>;
  /** Coordinator callback after approval. No turn consent for manually approved commands. */
  automaticTurn?: () => import('../editor-workspace-protocol.ts').EditorAutomaticTurn | undefined;
  /** Set by the coordinator for a coder command whose output should be collected. */
  captureOutputs?: boolean;
  /** Optional bounded terminal observation, independent of delivery verification. */
  observeChanges?: boolean;
  target: ExecutionTarget;
  workspace?: string;
  operation: Operation;
  signal: AbortSignal;
  approve: (request: ExecutionApproval, wait?: import('./approval-window.ts').ApprovalWindow) => Promise<boolean>;
  /** Durable coordinator journal ID; stable across receipt queries, never replayed blindly. */
  operationId?: string;
  /** Recheck the journal-backed resource quarantine at every write boundary. */
  assertReadable?: () => void | Promise<void>;
  assertWritable?: () => Promise<void>;
  /** Persisted before each release step is dispatched, and again after completion. */
  recordStep?: (step: ExecutionStepReceipt) => Promise<void>;
  /** Node-owned directory identity, persisted before a download can stage. */
  recordDownloadParent?: (identity:string) => void;
  /** Node journal writes synchronously before the gated child can execute. */
  recordProcess?: (process: { pid: number; state: 'started' | 'closed' }) => void;
  onEvent?: (event: { type: 'execution'; targetId: string; kind: string; message: string }) => void;
}
export interface ToolCall { name: string; arguments: string | Record<string, unknown>; }
export interface ToolDefinition { name: string; description: string; parameters: Record<string, unknown>; }

export function isWorkspaceMutation(kind: Operation['kind']): boolean {
  return ['prepare','download','create-directory','write','receive-asset','receive-upload','command','process','verify','deploy','git-sync','trash-workbench-entry','restart-service',
    'worktree-prepare','worktree-promote','worktree-remove','worktree-candidate','worktree-prepare-writer','worktree-capture-writer','worktree-integrate-writer'].includes(kind);
}
export function isInfrastructureOperation(operation: Operation): operation is InfrastructureOperation {
  return operation.kind === 'inspect-infrastructure' || operation.kind === 'restart-service';
}
export function validOperationId(value: unknown): value is string { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,120}$/u.test(value); }
