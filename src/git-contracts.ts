export interface GitIdentity {
    login: string;
    source: 'vscode' | 'github';
    linkedAt: string;
}
export interface GitIdentityState {
    identity?: GitIdentity;
    autoLinkDisabled?: boolean;
}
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
    /** Locally observed origin tracking ref; never presented as a fresh network observation. */
    trackingHead?: string;
    dirty?: boolean;
    changedFiles?: number;
    ahead?: number;
    behind?: number;
    recentCommits?: {id:string; subject:string; date:string}[];
    splitPushUrl?: boolean;
    repository?: string;
}
export interface GitSyncReceipt {
    id: string;
    projectId: string;
    ownerId: string;
    profileId: string;
    action: 'clone' | 'fetch' | 'pull' | 'push';
    repository: string;
    branch: string;
    before: string;
    expected: string;
    resource: {machineId: string; path: string};
    status: 'running' | 'succeeded' | 'uncertain' | 'reconciled';
    createdAt: string;
    finishedAt?: string;
    /** Node receipt required to reconcile an SSH mutation after connection loss. */
    remote?: { targetId: string; operationId: string; generation: number };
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
