import type { AgentTask, Artifact, ChatMessageAction, ContextReport, ContextSource, Memory, Run, User } from './contracts.ts';
import type { Store } from './store.ts';

/** Older workspace observations already have an individually readable receipt.
 * The action disclosure loads it on demand in both clients. Keep the recent
 * tail inline, along with errors, interruptions and unbacked observations. */
export function presentChatActions(actions: ChatMessageAction[]): ChatMessageAction[] {
    const inlineFrom = actions.length - 128;
    if (inlineFrom <= 0) return actions;
    return actions.map((action, index) => {
        if (index >= inlineFrom || !action.evidenceId || action.status !== 'succeeded' || !action.invocation) return action;
        if (action.terminal) {
            if (!action.terminal.output || action.terminal.interruption || !action.invocation.startsWith('run_command(')) return action;
            const terminal = {...action.terminal};
            delete terminal.output;
            return {...action, terminal};
        }
        if (!action.output || !/^(?:read_file|search_files|list_files|find_files)\(/.test(action.invocation)) return action;
        const projected = {...action};
        delete projected.output;
        delete projected.outputTruncated;
        return projected;
    });
}

/** Sharing a mission shares its goal, work and evidence, never the owner's
 * private chat or a private source merely referenced in its context report.
 * Apply this only to presentation copies; execution keeps its full provenance. */
export function contextPresentation(store: Store, user: User, run: Run, report: ContextReport): { report: ContextReport; exactAvailable: boolean } {
    const personal = run.ownerId === user.id;
    let exactAvailable = personal;
    const projected = structuredClone(report);
    projected.sources = projected.sources.map(source => {
        let allowed = true, title = 'Fonte non più disponibile';
        if (source.kind === 'history' && !personal) {
            allowed = false; title = 'Cronologia privata del titolare';
        } else if (source.kind === 'project-note') {
            const note = store.get<{projectId:string}>(source.id.startsWith('jnote_') ? 'journey-note' : 'journey-publication', source.id);
            allowed = note?.projectId === run.projectId;
            title = 'Fonte del progetto non più disponibile';
        } else if (source.kind === 'memory') {
            const memory = store.get<Memory>('memory', source.id);
            allowed = memory?.projectId === run.projectId && memory.status === 'approved' && (memory.ownerId === user.id || memory.scope === 'project');
        } else if (source.kind === 'attachment') {
            const artifact = store.get<Artifact>('artifact', source.id);
            allowed = artifact?.projectId === run.projectId && (artifact.ownerId === user.id || artifact.ownerId === run.ownerId && artifact.runId === run.id && artifact.kind !== 'attachment');
        }
        if (allowed) return source;
        if (source.included) exactAvailable = false;
        const redacted: ContextSource = {...source, title};
        delete redacted.citation;
        delete redacted.sha256;
        return redacted;
    });
    return {report: projected, exactAvailable};
}

export function presentTask(store: Store, user: User, run: Run, task: AgentTask): AgentTask {
    const projected = structuredClone(task);
    delete projected.thinking;
    delete projected.chatResume;
    delete projected.contextDependencies;
    if (projected.context) projected.context = contextPresentation(store, user, run, projected.context).report;
    return projected;
}

export function presentRun(store: Store, user: User, run: Run): Run {
    const projected = structuredClone(run);
    if (projected.spec) delete projected.spec.omittedAttachmentIds;
    if (user.id !== run.ownerId || run.errorCode === 'WORKSPACE_READ_REVOKED') {delete projected.delivery; delete projected.guidance;}
    for (const operation of projected.operations ?? []) delete operation.download;
    for (const task of projected.tasks ?? []) {
        delete task.thinking;
        delete task.chatResume;
        delete task.contextDependencies;
        if (run.mode === 'chat' && task.actions) task.actions = presentChatActions(task.actions);
        if (task.context) task.context = contextPresentation(store, user, run, task.context).report;
    }
    return projected;
}
