import * as vscode from 'vscode';
import { lstat, realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import { directoryIdentity } from '../../src/execution/workbench-fs.ts';
import { boundedJson, secureEditorEndpoint, type GatewayClient } from './client.ts';
import type { EditorSessions } from './editor-session.ts';
import { editorMachineIdentity, runsOnEditorHost, supportsLocalProjectFolders } from './workbench-host.ts';

const changed = 'La destinazione del terminale è cambiata. Riapri la cartella in YED1Z.';

/** Only the extension host can choose a shell. Never send text, commands,
 * arguments, profiles or environment settings supplied by the panel. */
export class NativeTerminals {
    private readonly sessions = new Map<string,vscode.Terminal>();

    async open(client: GatewayClient, editor: EditorSessions, registered: boolean, value: unknown, current: () => boolean) {
        const {userId,serverId,targetId,path,conversationId,choiceId,directoryIdentity:expected} = (value ?? {}) as Record<string,unknown>;
        if (!vscode.workspace.isTrusted || !runsOnEditorHost() || typeof userId !== 'string' || typeof path !== 'string') throw new Error(changed);
        let scope: unknown[];
        if (registered) {
            secureEditorEndpoint(client.endpoint);
            if (!(supportsLocalProjectFolders() || vscode.env.remoteName === 'ssh-remote') ||
                typeof serverId !== 'string' || !/^(?:configured:)?[a-zA-Z0-9_-]{1,200}$/u.test(serverId) ||
                typeof targetId !== 'string' || !path.startsWith('/') || path.length>4096) throw new Error(changed);
            const response = await client.request('POST','/api/workbench/servers/'+encodeURIComponent(serverId)+'/terminal-context',
                {path},AbortSignal.timeout(30_000));
            const proof = await boundedJson(response) as Record<string,unknown> | undefined;
            if (!response.ok || !proof || proof.userId !== userId || proof.serverId !== serverId ||
                proof.targetId !== targetId || proof.path !== path || proof.machineIdentity !== await editorMachineIdentity() ||
                expected !== undefined && expected !== proof.directoryIdentity) throw new Error(changed);
            const stat = await lstat(path);
            if (!stat.isDirectory() || await realpath(path) !== path || proof.directoryIdentity !== directoryIdentity(stat)) throw new Error(changed);
            scope = [serverId,targetId,proof.machineIdentity,proof.directoryIdentity];
        } else {
            await editor.authorizeDesktopTarget(client,value);
            scope = ['desktop',choiceId,conversationId,directoryIdentity(await lstat(path))];
            if (!editor.desktopTargetCurrent(client.endpoint,userId,typeof choiceId === 'string' ? choiceId : undefined)) throw new Error(changed);
        }
        if (!current() || !vscode.workspace.isTrusted) return;
        // A terminal belongs to the user. Reopen it only after a fresh check
        // and leave all other sessions running, including user-owned shells.
        for (const [key,terminal] of this.sessions)
            if (!vscode.window.terminals?.includes(terminal) || terminal.exitStatus) this.sessions.delete(key);
        const key = JSON.stringify([client.endpoint,userId,path,...scope]);
        let terminal = this.sessions.get(key);
        if (!terminal) {
            const remote = vscode.env.remoteName && vscode.workspace.workspaceFolders?.find(folder=>folder.uri.scheme === 'vscode-remote')?.uri;
            const cwd = remote ? remote.with({path,query:'',fragment:''}) : vscode.Uri.file(path);
            terminal = vscode.window.createTerminal({name:'YED1Z · ' + (basename(path) || path),cwd});
            this.sessions.set(key,terminal);
        }
        terminal.show();
    }

    clear() { this.sessions.clear(); }
}
