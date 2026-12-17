import type { RoutingPreferences, RoutingPreferencesInput } from './contracts.ts';
export type PickerPreference = RoutingPreferencesInput & Pick<RoutingPreferences, 'strategy' | 'fallbackRouteIds'>;

/** Navigation is shared on explicit reopen; an active client is never redirected by another client. */
export interface WorkspacePosition {
  projectId: string;
  conversationId?: string;
  runId?: string;
  taskId?: string;
  view: 'control' | 'journey' | 'infrastructure' | 'knowledge' | 'connections' | 'releases' | 'models' | 'agents' | 'workspace' | 'servers' | 'explorer' | 'terminal' | 'manual' | 'settings' | 'tools' | 'mcp';
  updatedAt?: string;
}

export interface PersonalView {
  id: string;
  name: string;
  projectIds: string[];
}

export interface ConversationDraft {
  projectId: string;
  conversationId: string;
  text: string;
  attachmentIds: string[];
  routeId: string;
  routing?: PickerPreference;
  reasoningEffort?: string | null;
  expectedWorkspace?: string;
  revision: number;
  updatedAt?: string;
}
