/** Navigation is shared on explicit reopen; an active client is never redirected by another client. */
export interface WorkspacePosition {
  projectId: string;
  conversationId?: string;
  runId?: string;
  taskId?: string;
  view: 'control' | 'journey' | 'infrastructure' | 'knowledge' | 'connections' | 'releases' | 'models' | 'agents' | 'workspace' | 'servers' | 'manual';
  updatedAt?: string;
}
export interface ConversationDraft {
  projectId: string;
  conversationId: string;
  text: string;
  attachmentIds: string[];
  routeId: string;
  revision: number;
  updatedAt?: string;
}
