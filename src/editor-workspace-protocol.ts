import type { ExecutionApproval, ExecutionResult, Operation } from './execution/types.ts';
import type { AssetExportOperation } from './execution/asset-export.ts';

export type EditorOperation = AssetExportOperation | Extract<Operation, { kind: 'browse-directory' | 'search-workbench-text' | 'read' | 'read-output' |
    'inspect-workbench-entry' | 'inspect-terminal' | 'scan-workbench' | 'process' | 'create-directory' | 'write' | 'trash-workbench-entry' }>;

const operations = new Set(['export-asset', 'browse-directory', 'search-workbench-text', 'read', 'read-output', 'inspect-workbench-entry', 'inspect-terminal', 'scan-workbench', 'process', 'create-directory', 'write', 'trash-workbench-entry']);
export function editorOperation(operation: Operation | AssetExportOperation): operation is EditorOperation {
    return operations.has(operation.kind);
}

// Negotiated only for work that cannot request an editor confirmation.
// Older clients and all commands retain the single-job contract.
export const EDITOR_READ_LIMIT=4;
const readOperations=new Set(['browse-directory','search-workbench-text','read','read-output','inspect-workbench-entry','inspect-terminal','scan-workbench']);
export function concurrentEditorRead(operation:EditorOperation) {
    return readOperations.has(operation.kind);
}

export interface EditorChatFolder {
    path: string; workspace: string; directoryIdentity: string; rootIdentity: string;
}

export interface EditorMount {
    commandSandbox?: 'linux-bwrap-v1';
    /** Probed for this connection only. Never accepted as a persistent mount grant. */
    nativeShell?: string;
    deviceRoot?: true;
    path: string;
    host: string;
    device: string;
    directoryIdentity: string;
    platform: 'win32' | 'darwin' | 'linux';
    keyDigest: string;
}

export const EDITOR_NATIVE_CONSENT_MS = 120_000;

/** Correlates a local operator's choice with exactly one admitted request. */
export interface EditorAutomaticTurn {
    id: string;
    runId: string;
    conversationId: string;
}

export interface EditorJob {
    id: string;
    operation: EditorOperation;
    folder?: EditorChatFolder;
    operationId?: string;
    approvalDigest?: string;
    automaticTurn?: EditorAutomaticTurn;
    /** Separate from the program's runtime. Only sent with approved native commands. */
    consentMs?: number;
    expiresAt: number;
}

export type EditorJobResult = { result: ExecutionResult; approval?: ExecutionApproval } | { error: string };
