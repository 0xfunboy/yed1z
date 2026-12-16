import { randomUUID } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { Bootstrap, Conversation, Project, WorkspaceFile } from '../../src/contracts.ts';
import { directoryIdentity, workbenchProtectedPath } from '../../src/execution/workbench-fs.ts';
import { MAX_FILE_BYTES, Workspace, sha256 } from '../../src/execution/workspace.ts';
import { binaryFile } from '../../src/shared/chat-destination.ts';
import { explorerImageBytes, explorerImageMime, MAX_PREVIEW_BYTES } from '../../src/shared/explorer-image.ts';
import type { ChatFileTarget } from '../../web/api.ts';
import { boundedJson, secureEditorEndpoint, type GatewayClient } from './client.ts';
import { portablePath } from './desktop-files.ts';
import type { EditorSessions } from './editor-session.ts';
import { currentEditorFolder, editorFolderForFile, editorMachineIdentity, runsOnEditorHost } from './workbench-host.ts';

const failures = {
    chat_file_access: 'La cartella o il file non sono accessibili in questa chat.',
    chat_file_missing: 'Il file o la cartella non si trovano nel percorso indicato.',
    chat_file_preview: 'Anteprima non disponibile per questo file.',
    chat_file: 'Non è stato possibile aprire il file. Riprova.',
};
class FileProblem extends Error {
    constructor(readonly code: keyof typeof failures) { super(failures[code]); }
}

/** Never forward platform errors, filesystem paths or coordinator responses. */
export function chatFileFailure(error: unknown) {
    const denied = !vscode.workspace.isTrusted || ['EACCES','EPERM'].includes((error as NodeJS.ErrnoException)?.code ?? '');
    const code = denied ? 'chat_file_access' : error instanceof FileProblem ? error.code : 'chat_file';
    return {code,error:failures[code]};
}

// build and dist are excluded from workspace reads. Only a verified local
// destination can be selected in the system file manager without reading it.
function validDestination(value: string) {
    return value.length <= 4096 && value.split('/').every(part => /^(?:build|dist)$/i.test(part) || portablePath(part));
}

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
        throw new FileProblem('chat_file_access');
    if (!portablePath(relativePath) || binaryFile.test(relativePath)) throw new FileProblem('chat_file_preview');
    const absolute = path.posix.join(root,relativePath);
    const url = server
        ? '/api/workbench/servers/'+encodeURIComponent(server.id)+'/file?path='+encodeURIComponent(absolute)
        : '/api/projects/'+project.id+'/file?path='+encodeURIComponent(relativePath);
    const response = await client.request('GET',url,undefined,AbortSignal.timeout(35_000));
    const file = await boundedJson(response) as WorkspaceFile & {code?:string};
    if (!response.ok) {
        if (response.status === 401 || response.status === 403) throw new FileProblem('chat_file_access');
        if (response.status === 404 && ['PATH_NOT_FOUND','FILE_NOT_FOUND','ENOENT','ENOTDIR'].includes(file?.code ?? ''))
            throw new FileProblem('chat_file_missing');
        // Older gateways do not distinguish binary, oversized and missing
        // files. Let Explorer verify the parent listing, never guess a match.
        if ([413,415,500,502].includes(response.status)) throw new FileProblem('chat_file_preview');
        throw new FileProblem('chat_file');
    }
    const image = explorerImageMime(relativePath);
    if (file?.path !== absolute || typeof file.content !== 'string' || file.mediaMime !== undefined ||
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

async function nativeEntry(root: string, relativePath: string) {
    let file = root;
    const parts = relativePath.split('/');
    for (const [index,part] of parts.entries()) {
        file = path.join(file,part);
        const info = await lstat(file).catch((error: NodeJS.ErrnoException)=>{
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw new FileProblem('chat_file_missing');
            throw new FileProblem('chat_file_access');
        });
        if (info.isSymbolicLink() || !info.isDirectory() && (!info.isFile() || info.nlink !== 1))
            throw new FileProblem('chat_file_access');
        if (index + 1 < parts.length && !info.isDirectory()) throw new FileProblem('chat_file_missing');
        if (index + 1 === parts.length) {
            const canonical = await realpath(file);
            // Windows can return the on-disk letter case for a valid path.
            if (path.relative(file,canonical) !== '') throw new FileProblem('chat_file_access');
            return {file:canonical,info};
        }
    }
    throw new FileProblem('chat_file_access');
}

async function nativeDestination(root: string, relativePath: string, identity?: string, server?: {mounted: vscode.Uri; digest: string}) {
    if (!runsOnEditorHost() || root !== await realpath(root) || root === path.parse(root).root ||
        identity && directoryIdentity(await lstat(root)) !== identity) throw new FileProblem('chat_file_access');
    const {file,info} = await nativeEntry(root,relativePath);
    const image = explorerImageMime(relativePath);
    let reveal = info.isDirectory() || !portablePath(relativePath) || binaryFile.test(file) ||
        info.size > (image ? MAX_PREVIEW_BYTES : MAX_FILE_BYTES);
    if (!reveal) {
        const workspace = new Workspace(root,AbortSignal.timeout(15_000));
        const bytes = await workspace.readOutput(relativePath);
        if (bytes.length !== info.size || server && sha256(bytes) !== server.digest)
            throw new FileProblem('chat_file_access');
        reveal = image ? explorerImageBytes(bytes.toString('base64'),image) !== bytes.length : bytes.includes(0) || !isUtf8(bytes);
    }
    if (server && reveal) throw new FileProblem('chat_file_preview');
    const after = await nativeEntry(root,relativePath);
    if (file !== after.file || info.dev !== after.info.dev || info.ino !== after.info.ino || info.ctimeMs !== after.info.ctimeMs ||
        (identity && identity !== directoryIdentity(await lstat(root))) ||
        server && editorFolderForFile(file)?.toString() !== server.mounted.toString())
        throw new FileProblem('chat_file_access');
    const remote = server?.mounted ?? currentEditorFolder()?.uri;
    const uri = remote?.scheme === 'vscode-remote' ? remote.with({path:file,query:'',fragment:''}) : vscode.Uri.file(file);
    return {uri,reveal};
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
            typeof relativePath !== 'string' || !validDestination(relativePath) || column !== undefined && line === undefined)
            throw new FileProblem('chat_file_access');
        secureEditorEndpoint(client.endpoint);
        const access = sessions.chatAccess(client.endpoint,target.userId);
        const check = () => { if (!access() || !currentView()) throw new FileProblem('chat_file_access'); };
        check();
        const response = await client.request('GET','/api/bootstrap?threads=index&limit=1&selected='+target.conversationId,
            undefined,AbortSignal.timeout(15_000));
        const data = await boundedJson(response) as Bootstrap;
        check();
        const chat = data?.conversations?.find(item=>item.id === target.conversationId);
        const project = data?.projects?.find(item=>item.id === target.projectId);
        if (!response.ok || data?.user?.id !== target.userId || !project || !chat || chat.ownerId !== target.userId || chat.projectId !== project.id)
            throw new FileProblem('chat_file_access');
        let uri: vscode.Uri | undefined, remote: WorkspaceFile | undefined, reveal = false;
        if (project.editorFolder) {
            if (!['admin','operator'].includes(data.user.role) || project.ownerId !== target.userId || project.targetId ||
                project.serverId || target.serverId || chat.serverId || chat.serverScope ||
                !project.editorFolder.deviceRoot && chat.editorChatFolder ||
                (chat.editorChatFolder?.path ?? project.editorFolder.path) !== target.path)
                throw new FileProblem('chat_file_access');
            const folder = project.editorFolder.deviceRoot ? await sessions.desktopChatFolder(client,project,chat)
                : await sessions.connect(client,project.id);
            if (folder.path !== target.path) throw new FileProblem('chat_file_access');
            check();
            ({uri,reveal} = await nativeDestination(folder.path,relativePath,folder.directoryIdentity));
        } else {
            const result = await serverFile(client,data,project,chat,target,relativePath);
            check();
            if (result.mounted) ({uri} = await nativeDestination(target.path,relativePath,result.directoryIdentity,
                {mounted:result.mounted,digest:result.file.sha256}));
            else remote = result.file;
        }
        check();
        if (uri && reveal) {
            await vscode.commands.executeCommand(uri.scheme === 'file' ? 'revealFileInOS' : 'revealInExplorer',uri);
            return {revealed:true};
        }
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
