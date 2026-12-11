import type { Conversation, Project } from '../contracts.ts';

/** Comparison value for optimistic concurrency. Authority always comes from the coordinator. */
export function conversationDestination(project: Project, chat?: Conversation): string {
    const scope = chat?.serverScope;
    const directory = project.serverDirectory;
    const editor = project.editorFolder;
    const folder = chat?.editorChatFolder;
    return JSON.stringify([1, project.id, project.serverId, project.targetId, project.workspace,
        directory && [directory.path, directory.machineIdentity, directory.directoryIdentity],
        scope && [scope.serverId, scope.targetId, scope.path, scope.machineIdentity, scope.directoryIdentity],
        editor && [editor.host, editor.device, editor.path], folder && [folder.rootIdentity, folder.path, folder.directoryIdentity]]);
}
