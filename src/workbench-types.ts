/** Shared, secret-free workbench contracts. Registered targets remain coordinator authority. */
export interface WorkbenchServer {
    id: string; label: string; ownerId?: string; memberIds: string[]; developerIds?: string[];
    /** Display grouping only. Every operation still requires the selected registration's id. */
    machineKey?: string;
    targetId?: string; kind: 'local' | 'ssh'; source: 'configured' | 'manual' | 'ssh-import';
    sshAlias?: string; hostname?: string; username?: string; port?: number;
    /** The advertised starting directory is wholly inaccessible for the current reader. */
    rootAccess?: 'restricted';
    /** Administrator control for sharing files covered by historical root bindings. */
    rootFilesShared?: boolean;
    defaultPath?: string; rootPath?: string; state: 'pending' | 'configured' | 'verified' | 'unavailable' | 'archived';
    version: number; canManage: boolean; canBrowse: boolean; canBind: boolean;
    canUpdateRunner?: boolean;
    diagnostics: string[]; observation?: ServerAttestation;
}
export interface WorkbenchServersView { servers: WorkbenchServer[]; canManage: boolean; sshSource: 'coordinator'; }
export interface ServerAttestation {
    schema: 'yed1z.workspace.v1'; targetId: string; machineIdentity: string;
    hostname: string; rootPath: string; path: string; relativePath: string;
    homePath?: string; checkedAt: string; directoryIdentity: string;
    runnerStateDirectory?:string; runnerGeneration?:number; resourceMachineId?:string;
}
export interface WorkbenchDirectoryEntry {
    name: string; path: string; kind: 'directory' | 'file'; size?: number; modifiedAt?: string;
    /** Explicit browsing and preview only. Never a source of write or tool permission. */
    browseOnly?: true;
    /** Explorer can display and copy this path, but must not open it or resolve a link target. */
    restriction?: 'protected' | 'symlink' | 'special';
}
export interface DirectoryListing {
    browseOnly?: true;
    serverId?: string; rootPath: string; path: string; parent?: string;
    entries: WorkbenchDirectoryEntry[]; nextCursor?: string; omitted: number;
}
/** content is UTF-8 text, or canonical base64 for a verified image. */
export interface WorkspaceFile { browseOnly?: true; path: string; content: string; imageMime?: string; mediaMime?: string; sha256: string; bytes: number; }
export interface WorkbenchScan {
    nextCursor?: string;
    rootPath: string; entries: WorkbenchDirectoryEntry[]; truncated: boolean;
    /** Older runners do not report all skipped visible directories. */
    coverageVerified?: true;
}
/** Local VS Code status only. Keep remote URLs, file names and credentials in the editor. */
export interface DesktopRepository {
    id: string;
    name: string;
    relativePath: string;
    action: 'sourceControl' | 'openFolder';
    branch?: string;
    commit?: string;
    changedFiles?: number;
    ahead?: number;
    behind?: number;
}
export interface DesktopRepositories {
    /** Compare a verified desktop selection with the same folder in a chat. Never an authorization. */
    directoryIdentity?: string;
    nextCursor?: string;
    rootPath: string;
    entries: DesktopRepository[];
    gitAvailable: boolean;
    truncated: boolean;
}
/** Authorized, workspace-relative projection shared by tool results and durable turn evidence.
 * complete means that this call covers the full tool-readable result for the request. */
export interface WorkspaceFileObservation {
    kind: 'list_files' | 'find_files'; serverId: string; targetId: string; workspacePath: string;
    directory: string; entries: Pick<WorkbenchDirectoryEntry,'name'|'path'|'kind'|'size'|'modifiedAt'>[];
    complete: boolean; nextCursor?: string; omitted?: number; query?: string;
}
export interface WorkbenchEntryIdentity extends WorkbenchDirectoryEntry { identity: string; }
export interface WorkbenchTrashResult { path: string; trashPath: string; }
export interface SshAliasPreview {
    alias: string; hostname?: string; username?: string; port?: number;
    identityConfigured: boolean; proxyJump?: string; supported: boolean; diagnostics: string[];
    registered?: boolean;
}
export interface SshImportPreview { aliases: SshAliasPreview[]; diagnostics: string[]; }
export interface WorkspaceEditorProposal { machineIdentity: string; path: string; }
export interface EditorWorkspaceProof extends WorkspaceEditorProposal {
    /** In transit until admission, never issued by a web or model request. */
    automaticTurn?: string;
    directoryIdentity: string;
    sessionId?: string;
    /** The editor supplies this run's destination independently of the saved project. */
    windowRoot?: true;
}
export interface EditorExecutionScope { targetId?: string; workspace?: string; proof?: EditorWorkspaceProof; }
export type EditorFolderHandoff = 'cancelled' | 'unchanged' | 'requested';
export type LocalProjectFolderAction = 'get' | 'choose' | 'create' | 'open';
export interface EditorWorkspaceContext {
    editor?: WorkspaceEditorProposal;
    projectId?: string;
    binding?: { serverId: string; targetId: string; path: string; relativePath: string };
}
export type EditorProjectFolderChoice = { id: string; path: string } & (
    { editor?: undefined; binding?: undefined } |
    { editor: WorkspaceEditorProposal; binding: NonNullable<EditorWorkspaceContext['binding']> }
);
export interface WorkspaceBindingPreview {
    id: string; projectId: string; serverId: string; targetId: string;
    absolutePath: string; relativePath: string; machineIdentity: string;
    editorMatch?: boolean; expiresAt: string; currentProjectUpdatedAt: string;
}
export interface ServerProvisionPreview {
    id:string;serverId:string;sshAlias:string;rootPath:string;nodeVersion:string;machineIdentity:string;
    nodeId:string;journalDirectory:string;runnerDigest:string;reusesExistingJournal:boolean;expiresAt:string;diagnostics:string[];
}

/** A verified descendant of the project destination, owned by a single conversation. */
export interface ConversationServerScope {
    serverId: string; targetId: string; projectWorkspace: string; workspace: string; path: string;
    directoryIdentity: string; machineIdentity: string;
}

export interface WorkbenchTerminalSession {
    id: string; serverId: string; serverLabel: string; kind: 'local' | 'ssh';
    cwd: string; cols: number; rows: number; status: 'running' | 'closed';
    createdAt: string; updatedAt: string; exitCode?: number | null; signal?: string | null;
    closeReason?: 'idle';
}

export interface WorkbenchTerminalSnapshot extends WorkbenchTerminalSession {
    buffer: string; seq: number;
}
