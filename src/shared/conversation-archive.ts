import type { Project } from '../contracts.ts';
import type { WorkbenchServer } from '../workbench-types.ts';

/** History grouping only. Never bind an old workspace to a replacement registration. */
export function archivedProjectServer(project: Project, servers: readonly WorkbenchServer[],
    device?: string, mountDevice?: string): string | undefined {
    const folder = project.editorFolder;
    if (folder) {
        if (project.serverId || project.targetId || folder.deviceRoot || !device) return;
        return (folder.device ?? mountDevice) === device ? 'desktop' : undefined;
    }

    const available = servers.filter(server => server.canBrowse && server.state !== 'archived');
    // A project still attached to its registration (or a legacy target) belongs in normal history.
    if (available.some(server => project.serverId ? project.serverId === server.id :
        !!project.targetId && project.targetId === server.targetId)) return;

    const identity = project.serverDirectory?.machineIdentity;
    if (identity) {
        const verified = available.find(server => server.observation?.machineIdentity === identity &&
            server.observation.targetId === server.targetId);
        if (verified) return verified.id;
    }
    if (!project.serverId || !project.targetId) return;
    const sameTarget = available.filter(server => server.targetId === project.targetId);
    if (!sameTarget.length || identity && sameTarget.some(server => server.observation &&
        server.observation.machineIdentity !== identity)) return;
    // An ambiguous target is not a match. Names, hostnames and paths are never evidence.
    return new Set(sameTarget.map(server => server.machineKey ?? server.id)).size === 1 ? sameTarget[0].id : undefined;
}
