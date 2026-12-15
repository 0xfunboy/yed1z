import type { AgentTask, RunWorktree } from './contracts.ts';

/** Product roles are names; authority is a separate, closed capability class. */
export type RoleAuthority = 'read' | 'write' | 'review';
export interface RoleDefinition {
    id: string;
    name: string;
    instructions: string;
    authority: RoleAuthority;
    modelRouteIds: string[];
    tools: string[];
    maxToolRounds: number;
    mayDelegate: boolean;
}
export interface TeamLimits {
    maxTasks: number;
    maxParallel: number;
    maxWriterParallel: number;
    maxDelegationDepth: number;
    maxModelCalls: number;
    maxOutputTokens: number;
    maxDurationMs: number;
    planRepairAttempts: number;
}
export type ChatLimits = Pick<TeamLimits, 'maxDurationMs' | 'maxModelCalls' | 'maxOutputTokens'>;
export interface TeamProfile {
    id: string;
    projectId: string;
    version: number;
    source: 'legacy' | 'configured';
    roles: RoleDefinition[];
    limits: TeamLimits;
    updatedAt: string;
    updatedBy?: string;
}
export interface TaskWorktree extends RunWorktree {
    /** A coordinator-generated ID, never a path supplied by a model. */
    managedId: string;
    resource: { machineId: string; path: string };
    integratedCommit?: string;
}
export interface TaskIntegrationReceipt {
    taskId: string;
    baseCommit: string;
    candidateCommit: string;
    previousCommit: string;
    integratedCommit?: string;
    state: 'integrated' | 'conflict';
    detail: string;
    createdAt: string;
}
export interface TaskMessage {
    id: string;
    ownerId: string;
    projectId: string;
    runId: string;
    senderTaskId?: string;
    senderUserId: string;
    recipientTaskId: string;
    text: string;
    evidenceIds: string[];
    idempotencyKey: string;
    sequence: number;
    createdAt: string;
    acknowledgedAt?: string;
}
export interface TaskDelegation {
    idempotencyKey: string;
    roleId: string;
    title: string;
    instruction: string;
    modelKey?: string;
}
export interface TaskPage { items: AgentTask[]; nextCursor?: string; total: number; }
export interface TaskMessagePage { items: TaskMessage[]; nextCursor?: string; }
