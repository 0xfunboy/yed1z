import type { AgentTask, Artifact, ContextReport, ContextSource, Memory, Run, User } from './contracts.ts';
import type { Store } from './store.ts';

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
    for (const task of projected.tasks ?? []) {
        delete task.thinking;
        delete task.chatResume;
        delete task.contextDependencies;
        if (task.context) task.context = contextPresentation(store, user, run, task.context).report;
    }
    return projected;
}
