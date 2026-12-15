import type { Artifact, ChatMessage, Evidence, Run } from '../contracts.ts';
import type { ContextProvenance, ContextWorkspaceIdentity } from '../context.ts';
import type { Retrieved } from '../knowledge.ts';
import type { Store } from '../store.ts';
import { privateGitIdentity } from '../git-identity.ts';

/** Use the immutable run destination, never the mutable project binding or an inference host. */
export function recordedContextWorkspace(run: Run): ContextWorkspaceIdentity | undefined {
    const spec = run.spec;
    if (!spec?.targetId) return;
    const scope = spec.serverScope;
    const editor = spec.editorWorkspace;
    const directory = scope ?? editor ?? spec.serverDirectory;
    const chatFolder = !scope && editor ? spec.editorChatFolder : undefined;
    if (!directory?.path || !directory.machineIdentity || !directory.directoryIdentity) return;
    if (scope && (scope.targetId !== spec.targetId || scope.serverId !== spec.serverId)) return;
    if (!scope && !editor && (!spec.serverId || spec.resource?.path !== directory.path)) return;
    if (chatFolder && chatFolder.rootIdentity !== editor?.directoryIdentity) return;
    // A legacy relative workspace alone cannot identify a physical directory.
    const location = chatFolder?.path ?? directory.path;
    if (spec.resource?.path && spec.resource.path !== location) return;
    return { kind: scope || spec.serverId ? 'server' : 'editor', targetId: spec.targetId,
        ...(spec.serverId ? { serverId: spec.serverId } : {}), path: location,
        machineIdentity: directory.machineIdentity, directoryIdentity: chatFolder?.directoryIdentity ?? directory.directoryIdentity };
}

function sameDestination(left: Run, right: Run): boolean {
    const a = recordedContextWorkspace(left), b = recordedContextWorkspace(right);
    return !!a && !!b && a.kind === b.kind && a.targetId === b.targetId && a.serverId === b.serverId && a.path === b.path &&
        a.machineIdentity === b.machineIdentity && a.directoryIdentity === b.directoryIdentity;
}

/** Automatic retrieval must not import files or reports from a sibling chat workspace.
 * Explicit attachments use their separate context path and remain available as documents. */
export function automaticContextSourceAllowed(store: Store, run: Run, sourceId: string, historyUploads?: ReadonlySet<string>): boolean {
    if (run.spec?.omittedAttachmentIds?.includes(sourceId)) return false;
    const artifact = store.get<Artifact>('artifact', sourceId);
    if (!artifact) return true;
    if (artifact.projectId !== run.projectId || artifact.ownerId !== run.ownerId) return false;
    if (artifact.kind === 'attachment') return artifact.attachmentScope === 'project' || !!historyUploads?.has(sourceId);
    if (!artifact.runId) return false;
    const sourceRun = artifact.runId === run.id ? run : store.get<Run>('run', artifact.runId);
    return !!sourceRun && sourceRun.projectId === run.projectId && sourceRun.ownerId === artifact.ownerId && sameDestination(sourceRun, run);
}

/** Labels complement receipt enforcement: no previous prose or retained document is a current tool result. */
export function runContextProvenance(store: Store, run: Run, retrieved: readonly Retrieved[], history: readonly ChatMessage[]): ContextProvenance {
    const sources: ContextProvenance['sources'] = {};
    for (const source of retrieved) {
        const artifact = store.get<Artifact>('artifact', source.id);
        const sourceRun = artifact?.runId ? store.get<Run>('run', artifact.runId) : undefined;
        sources[source.id] = { kind: source.kind === 'memory' ? 'approved-memory' : artifact?.kind === 'attachment' ? 'document' : 'artifact',
            ...(artifact?.runId ? { runId: artifact.runId } : {}),
            ...(artifact?.createdAt ? { recordedAt: artifact.createdAt } : {}),
            ...(sourceRun && recordedContextWorkspace(sourceRun) ? { workspace: recordedContextWorkspace(sourceRun) } : {}) };
    }
    const historyRuns: ContextProvenance['historyRuns'] = {};
    const ids = [...new Set(history.filter(message => message.role === 'assistant' && message.runId).map(message => message.runId!))].slice(-64);
    for (const id of ids) {
        const source = store.get<Run>('run', id);
        if (!source || source.projectId !== run.projectId || source.ownerId !== run.ownerId) continue;
        const evidence = [...new Set(source.tasks.flatMap(task => task.evidenceIds))]
            .map(key => store.get<Evidence>('evidence', key))
            .filter((proof): proof is Evidence => !!proof && proof.runId === source.id && proof.projectId === source.projectId && proof.kind === 'tool');
        historyRuns[id] = { status: source.status, workspace: recordedContextWorkspace(source),
            observedToolCount: evidence.length, receipts: evidence.slice(-8).map(proof => ({ id: proof.id, tool: proof.title, ok: proof.ok,
                ...(proof.details?.denied === true ? { denied: true } : {}) })), omittedReceipts: Math.max(0, evidence.length - 8) };
    }
    return { runId: run.id, workspace: recordedContextWorkspace(run), gitIdentity: privateGitIdentity(store,run), sources, historyRuns };
}
