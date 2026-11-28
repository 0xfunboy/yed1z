export interface GitProfile {
    id: string;
    ownerId: string;
    label: string;
    origin: string;
    username: string;
    hasCredential: boolean;
}
export interface GitCheckout {
    state: 'repository' | 'empty' | 'unavailable';
    reason?: string;
    branch?: string;
    head?: string;
    dirty?: boolean;
    splitPushUrl?: boolean;
    repository?: string;
}
export interface GitSyncReceipt {
    id: string;
    projectId: string;
    ownerId: string;
    profileId: string;
    action: 'clone' | 'pull' | 'push';
    repository: string;
    branch: string;
    before: string;
    expected: string;
    resource: {machineId: string; path: string};
    status: 'running' | 'succeeded' | 'uncertain' | 'reconciled';
    createdAt: string;
    finishedAt?: string;
    pid?: number;
    note?: string;
}
export interface WorkspaceGitState {
    origins: string[];
    profiles: GitProfile[];
    selectedProfileId?: string;
    checkout: GitCheckout;
    operations: Pick<GitSyncReceipt, 'id' | 'action' | 'branch' | 'status' | 'createdAt' | 'expected'>[];
    canSync: boolean;
}
