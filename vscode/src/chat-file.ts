import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { Bootstrap, Conversation, Project, WorkspaceFile } from '../../src/contracts.ts';
import { directoryIdentity, workbenchProtectedPath } from '../../src/execution/workbench-fs.ts';
import { MAX_FILE_BYTES, Workspace, sha256 } from '../../src/execution/workspace.ts';
import { explorerImageBytes, explorerImageMime } from '../../src/shared/explorer-image.ts';
import { workspaceImage } from '../../src/workbench-image.ts';
import type { ChatFileTarget } from '../../web/api.ts';
import { boundedJson, secureEditorEndpoint, type GatewayClient } from './client.ts';
import { portablePath } from './desktop-files.ts';
import type { EditorSessions } from './editor-session.ts';
import { currentEditorFolder, editorFolderForFile, editorMachineIdentity, runsOnEditorHost } from './workbench-host.ts';

const validId = (id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,200}$/u.test(id);
function position(value: unknown) {
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 0x7fffffff)
        throw new Error('Posizione non valida.');
    return value - 1;
}

// A server path alone is never permission to access a file on the extension host.
async function serverFile(client: GatewayClient, data: Bootstrap, project: Project, chat: Conversation,
    target: ChatFileTarget, relativePath: string) {
    const scope = chat.serverScope;
    const recorded = scope?.serverId ?? chat.serverId ?? project.serverId;
    const registrations = data.registeredServers ?? [];
    const server = recorded ? registrations.find(item => item.id === recorded)
        : registrations.find(item => item.id === 'configured:'+project.targetId) ??
          registrations.find(item => item.targetId === project.targetId);
    const execution = data.executionContexts?.find(item => item.projectId === project.id && item.target?.id === project.targetId);
    const proof = scope ?? project.serverDirectory;
    const root = proof?.path ?? execution?.directory;
    if (!project.targetId || chat.editorChatFolder || root !== target.path || !path.posix.isAbsolute(root) ||
        (scope && (scope.targetId !== project.targetId || scope.projectWorkspace !== (project.workspace ?? '.') ||
            project.serverDirectory && scope.machineIdentity !== project.serverDirectory.machineIdentity)) ||
        [scope?.serverId, chat.serverId, project.serverId].some(id => id !== undefined && id !== target.serverId) ||
        server?.id !== target.serverId || server && (!server.canBrowse || server.targetId !== project.targetId ||
            !['configured','verified'].includes(server.state) || (proof && server.observation &&
                (proof.machineIdentity !== server.observation.machineIdentity ||
                 proof.path === server.observation.path && proof.directoryIdentity !== server.observation.directoryIdentity))))
        throw new Error('La destinazione della conversazione è cambiata.');
    const absolute = path.posix.join(root,relativePath);
    const url = server
        ? '/api/workbench/servers/'+encodeURIComponent(server.id)+'/file?path='+encodeURIComponent(absolute)
        : '/api/projects/'+project.id+'/file?path='+encodeURIComponent(relativePath);
    const response = await client.request('GET',url,undefined,AbortSignal.timeout(35_000));
    const file = await boundedJson(response) as WorkspaceFile;
    const image = explorerImageMime(relativePath);
    if (!response.ok || file?.path !== absolute || typeof file.content !== 'string' || file.mediaMime !== undefined ||
        (image ? file.imageMime !== image || !file.bytes || explorerImageBytes(file.content,image) !== file.bytes
            : file.imageMime !== undefined || file.content.includes('\0') || file.bytes > MAX_FILE_BYTES || Buffer.byteLength(file.content) !== file.bytes) ||
        sha256(image ? Buffer.from(file.content,'base64') : file.content) !== file.sha256)
        throw new Error('File non disponibile.');
    const identity = proof?.machineIdentity ?? server?.observation?.machineIdentity ??
        (server?.kind === 'local' ? data.coordinatorMachineIdentity : undefined);
    const folder = editorFolderForFile(absolute);
    const mounted = folder && identity && identity === await editorMachineIdentity().catch(()=>undefined) ? folder : undefined;
    return {file,mounted,directoryIdentity:proof?.directoryIdentity};
}

async function nativeUri(root: string, relativePath: string, identity?: string, server?: {mounted: vscode.Uri; digest: string}) {
    if (!runsOnEditorHost() || root !== await realpath(root) || root === path.parse(root).root ||
        identity && directoryIdentity(await lstat(root)) !== identity) throw new Error('Cartella non disponibile.');
    const workspace = new Workspace(root,AbortSignal.timeout(15_000));
    let digest: string;
    if (explorerImageMime(relativePath)) {
        const image = workspaceImage(relativePath,await workspace.readOutput(relativePath));
        if (!image.imageMime) throw new Error('Immagine non disponibile.');
        digest = image.sha256;
    } else digest = sha256(await workspace.read(relativePath));
    const file = await workspace.resolve(relativePath);
    if (file !== path.resolve(root,relativePath) || file !== await realpath(file) ||
        (identity && identity !== directoryIdentity(await lstat(root))) ||
        server && (digest !== server.digest || editorFolderForFile(file)?.toString() !== server.mounted.toString()))
        throw new Error('Il file è cambiato.');
    const remote = server?.mounted ?? currentEditorFolder()?.uri;
    return remote?.scheme === 'vscode-remote' ? remote.with({path:file,query:'',fragment:''}) : vscode.Uri.file(file);
}

export class ChatFiles {
    // Virtual documents only resolve during the explicit click that obtained this snapshot.
    private readonly pending = new Map<string,string>();
    private provider?: vscode.Disposable;

    dispose() {
        this.provider?.dispose();
        this.pending.clear();
    }

    private async snapshot(file: WorkspaceFile) {
        this.provider ??= vscode.workspace.registerTextDocumentContentProvider('yed1z-file',{
            provideTextDocumentContent: uri => this.pending.get(uri.toString()),
        });
        const uri = vscode.Uri.from({scheme:'yed1z-file',authority:randomUUID(),path:file.path});
        this.pending.set(uri.toString(),file.content);
        try { return await vscode.workspace.openTextDocument(uri); }
        finally { this.pending.delete(uri.toString()); }
    }

    async open(client: GatewayClient, sessions: EditorSessions, request: Record<string,unknown>, currentView: () => boolean) {
        const {relativePath} = request;
        const target = request.target as ChatFileTarget;
        const line = position(request.line), column = position(request.column);
        if (!target || !validId(target.userId) || !validId(target.projectId) || !validId(target.conversationId) ||
            target.serverId !== undefined && (typeof target.serverId !== 'string' || !/^(?:configured:)?[a-zA-Z0-9_-]{1,200}$/u.test(target.serverId)) ||
            typeof target.path !== 'string' || !target.path || workbenchProtectedPath(target.path) ||
            typeof relativePath !== 'string' || !portablePath(relativePath) || column !== undefined && line === undefined)
            throw new Error('Riferimento non valido.');
        secureEditorEndpoint(client.endpoint);
        const access = sessions.chatAccess(client.endpoint,target.userId);
        const check = () => { if (!access() || !currentView()) throw new Error('Sessione non disponibile.'); };
        check();
        const response = await client.request('GET','/api/bootstrap?threads=index&limit=1&selected='+target.conversationId,
            undefined,AbortSignal.timeout(15_000));
        const data = await boundedJson(response) as Bootstrap;
        check();
        const chat = data?.conversations?.find(item=>item.id === target.conversationId);
        const project = data?.projects?.find(item=>item.id === target.projectId);
        if (!response.ok || data?.user?.id !== target.userId || !project || !chat || chat.ownerId !== target.userId || chat.projectId !== project.id)
            throw new Error('Conversazione non disponibile.');
        let uri: vscode.Uri | undefined, remote: WorkspaceFile | undefined;
        if (project.editorFolder) {
            if (!['admin','operator'].includes(data.user.role) || project.ownerId !== target.userId || project.targetId ||
                project.serverId || target.serverId || chat.serverId || chat.serverScope ||
                !project.editorFolder.deviceRoot && chat.editorChatFolder ||
                (chat.editorChatFolder?.path ?? project.editorFolder.path) !== target.path)
                throw new Error('Cartella non disponibile.');
            const folder = project.editorFolder.deviceRoot ? await sessions.desktopChatFolder(client,project,chat)
                : await sessions.connect(client,project.id);
            if (folder.path !== target.path) throw new Error('Cartella non disponibile.');
            check();
            uri = await nativeUri(folder.path,relativePath,folder.directoryIdentity);
        } else {
            const result = await serverFile(client,data,project,chat,target,relativePath);
            check();
            if (result.mounted) uri = await nativeUri(target.path,relativePath,result.directoryIdentity,
                {mounted:result.mounted,digest:result.file.sha256});
            else remote = result.file;
        }
        check();
        if (remote?.imageMime) {
            const panel = vscode.window.createWebviewPanel('yed1z.image',path.posix.basename(remote.path),vscode.ViewColumn.Active,
                {enableScripts:false,localResourceRoots:[]});
            const nonce = randomUUID();
            panel.webview.html = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'nonce-'+nonce+'\'">' +
                '<style nonce="'+nonce+'">body{display:grid;place-items:center;margin:0;height:100vh}img{max-width:100%;max-height:100vh}</style>' +
                '<img alt="YED1Z" src="data:'+remote.imageMime+';base64,'+remote.content+'">';
            return;
        }
        if (uri && explorerImageMime(relativePath)) {
            await vscode.commands.executeCommand('vscode.open',uri,{preview:true});
            return;
        }
        const document = remote ? await this.snapshot(remote) : await vscode.workspace.openTextDocument(uri!);
        check();
        const start = line !== undefined ? document.validatePosition(new vscode.Position(line,column ?? 0)) : undefined;
        await vscode.window.showTextDocument(document,{preview:true,selection:start && new vscode.Range(start,start)});
    }
}
