import type { Account, ModelRoute, Provider, ProviderKind } from './contracts.ts';

export type ConnectionPresetId = 'codex' | 'antigravity' | 'claude-cli' | 'openai' | 'gemini' | 'anthropic' | 'ollama' | 'lmstudio' | 'gemrouter' | 'custom';
export interface ConnectionPreset {
  id: ConnectionPresetId;
  label: string;
  kind: ProviderKind;
  authentication: 'device-login' | 'runtime-login' | 'api-key' | 'optional-key';
  defaultUrl?: string;
  docsUrl?: string;
  description: string;
}
export type PublicConnectionProvider = Omit<Provider, 'command' | 'args' | 'env'>;
export interface ConnectionOptions {
  presets: ConnectionPreset[];
  configured: Array<{
    provider: PublicConnectionProvider;
    accounts: Account[];
    modelCount: number;
  }>;
  detectionScope: string;
}
export interface ConnectionInput {
  preset?: ConnectionPresetId | 'openai-compatible' | 'openai-responses';
  providerId?: string;
  accountId?: string;
  /** Create a distinct profile. A repeated requestId resumes that enrollment. */
  createAccount?: boolean;
  label?: string;
  accountLabel?: string;
  baseUrl?: string;
  secret?: string;
  shared?: boolean;
  /** Same owner's explicitly verified shared quota domain. Empty clears the binding. */
  quotaDomain?: string;
  requestId?: string;
  nodeIds?: string[];
  resourceGroupIds?: string[];
  /** Explicit operator declarations for endpoints without model discovery. */
  modelIds?: string[];
}
export type ConnectionStatus = 'ready' | 'standby' | 'login-required' | 'setup-required' | 'unverified' | 'unavailable' | 'quarantined';
export interface ConnectionResult {
  provider: PublicConnectionProvider;
  account: Account;
  models: ModelRoute[];
  status: ConnectionStatus;
  message: string;
  warnings: string[];
  reused: { provider: boolean; account: boolean };
  readiness?: RouteReadiness[];
  nextAction?: {
    kind: 'login' | 'retry' | 'configure-runtime';
    label: string;
    accountId?: string;
    command?: string;
    docsUrl?: string;
  };
}
export type ReadinessCapability = 'reachability' | 'identity' | 'catalog' | 'chat' | 'tools' | 'cancellation' | 'metrics' | 'readOnly';
export interface CapabilityCheck {
  state: 'verified' | 'declared' | 'unknown' | 'unavailable' | 'failed';
  detail: string;
  observedAt?: string;
  source?: 'discovery' | 'runtime' | 'generation' | 'configuration';
}
export interface RouteReadiness {
  routeId: string;
  accountId: string;
  providerId: string;
  checks: Record<ReadinessCapability, CapabilityCheck>;
  stage: 'catalog' | 'chat' | 'tools' | 'unavailable' | 'unknown';
  checkedAt?: string;
}
export interface ConnectionDetection {
  candidates: Array<{
    preset: ConnectionPresetId;
    label: string;
    baseUrl: string;
    providerId?: string;
    modelCount: number;
    status: 'available' | 'standby' | 'unavailable';
    message: string;
  }>;
  scope: string;
}

export interface AntigravityVerification {
  chatAccess: 'available' | 'verification-required' | 'unknown';
  accountVerificationUri?: string;
}

export type NativeLoginSnapshot =
  | { accountId: string; status: 'idle' }
  | ({ accountId: string; operationId: string } & (
    | { status: 'starting'; phase?: 'submitting-code' | 'checking-account' }
    | { status: 'pending'; verificationUri: string; userCode?: string; responseRequired?: boolean }
    | ({ status: 'complete'; discovered: true; models: ModelRoute[]; warnings: string[] } & Partial<AntigravityVerification>)
    | { status: 'error' | 'cancelled'; message: string }
  ));
