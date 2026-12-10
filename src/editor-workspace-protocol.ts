import type { ExecutionApproval, ExecutionResult, Operation } from './execution/types.ts';

export type EditorOperation = Extract<Operation, { kind: 'browse-directory' | 'read' | 'read-output' |
    'inspect-workbench-entry' | 'inspect-terminal' | 'create-directory' | 'write' | 'trash-workbench-entry' }>;

const operations = new Set(['browse-directory', 'read', 'read-output', 'inspect-workbench-entry', 'inspect-terminal', 'create-directory', 'write', 'trash-workbench-entry']);
export function editorOperation(operation: Operation): operation is EditorOperation {
    return operations.has(operation.kind);
}

export interface EditorMount {
    path: string;
    host: string;
    device: string;
    directoryIdentity: string;
    platform: 'win32' | 'darwin' | 'linux';
    keyDigest: string;
}

export interface EditorJob {
    id: string;
    operation: EditorOperation;
    operationId?: string;
    approvalDigest?: string;
    expiresAt: number;
}

export type EditorJobResult = { result: ExecutionResult; approval?: ExecutionApproval } | { error: string };
