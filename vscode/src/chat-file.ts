import { randomUUID } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { ChatFileContext, DirectoryListing, WorkspaceFile } from '../../src/contracts.ts';
import type { WorkbenchScan } from '../../src/workbench-types.ts';
import { directoryIdentity, workbenchProtectedPath } from '../../src/execution/workbench-fs.ts';
import { MAX_FILE_BYTES, Workspace, sha256 } from '../../src/execution/workspace.ts';
import { binaryFile, buildDirectory } from '../../src/shared/chat-destination.ts';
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

// build and dist are excluded from workspace reads. An explicitly verified
// local destination can still be selected in VS Code without reading it.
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

type Preview = Pick<WorkspaceFile,'path'|'content'|'imageMime'>;
type NativeTarget = {
    root:string;
    relativePath:string;
    identity?:string;
    directory?:boolean;
    server?:{mounted:vscode.Uri; kind:'directory'|'file'; digest?:string};
};
type Destination = NativeTarget | {remote:Preview};

// Only the coordinator can list a server folder, even when a local path of
// the same name exists. Never descend into protected build or dist folders.
async function serverLocation(root:string, relativePath:string, directory:boolean, serverId:string|undefined,
    readPage:(relative:string,cursor?:string)=>Promise<DirectoryListing|undefined>) {
    const location = relativePath;
    const listChildren = directory;
    const parent = listChildren ? location : path.posix.dirname(location);
    const absolute = path.posix.join(root,location);
    let cursor: string | undefined;
    // The coordinator bounds a directory at 20,000 entries, 200 per page.
    for (let page=0;page<100;page++) {
        const listing = await readPage(parent,cursor);
        if (listing?.path !== path.posix.join(root,parent) || (serverId && listing.serverId !== serverId) || !Array.isArray(listing.entries))
            throw new FileProblem('chat_file_access');
        if (listChildren) {
            const names = listing.entries.filter(e=>!e.restriction && portablePath(e.name) && !e.name.includes('/') &&
                e.path === path.posix.join(absolute,e.name)).map(e=>e.name+(e.kind === 'directory' ? '/' : ''));
            if (listing.nextCursor) names.push('… Altre voci disponibili sul server.');
            return {location,kind:'directory' as const,content:[absolute+'/', '', ...names].join('\n')};
        }
        const entry = listing.entries.find(e=>e.path === absolute && e.name === path.posix.basename(location));
        if (entry) {
            if (entry.kind !== 'file' || entry.restriction)
                throw new FileProblem('chat_file_access');
            return {location,kind:entry.kind,content:absolute+'\n\nAnteprima non disponibile per questo file sul server.'};
        }
        if (!listing.nextCursor) throw new FileProblem('chat_file_missing');
        cursor = listing.nextCursor;
    }
    throw new FileProblem('chat_file_preview');
}

// A server path alone is never permission to access a file on the extension host.
async function serverDestination(client: GatewayClient, data: ChatFileContext,
    project: ChatFileContext['projects'][number], chat: ChatFileContext['conversations'][number],
    target: ChatFileTarget, relativePath: string, directory:boolean, check:()=>void):Promise<Destination> {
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
    const base = server ? '/api/workbench/servers/'+encodeURIComponent(server.id) : '/api/projects/'+project.id;
    const signal = AbortSignal.timeout(35_000);
    async function read<T>(operation:'tree'|'files'|'file'|'files/find', relative:string, cursor?:string):Promise<T|undefined> {
        check();
        const params = operation === 'files/find'
            ? new URLSearchParams({q:relative,view:'explorer',locate:'exact',...(server && {path:target.path})})
            : new URLSearchParams({path:server ? path.posix.join(target.path,relative) : relative,
            ...(operation !== 'file' && {view:'explorer'}),...(cursor && {cursor})});
        const response = await client.request('GET',base+'/'+operation+'?'+params,undefined,signal);
        const value = await boundedJson(response) as T & {code?:string};
        check();
        if (response.ok && value) return value;
        if (response.status === 401 || response.status === 403) throw new FileProblem('chat_file_access');
        if (operation !== 'file' && response.status === 400 && value?.code === 'DIRECTORY')
            throw new FileProblem('chat_file_missing');
        if (response.status === 404 && ['PATH_NOT_FOUND','FILE_NOT_FOUND','ENOENT','ENOTDIR'].includes(value?.code ?? ''))
            throw new FileProblem('chat_file_missing');
        // A declared content limit permits only a new, authorized lookup of the
        // directory entry. Never retry a denial, a changed target or an outage.
        if (operation === 'file' && [413,415].includes(response.status) &&
            ['FILE_ENCODING','FILE_LIMIT','IMAGE_FORMAT','IMAGE_LIMIT'].includes(value?.code ?? '')) return;
        if ([413,415,500,502].includes(response.status)) throw new FileProblem('chat_file_preview');
        throw new FileProblem('chat_file');
    }
    const identity = proof?.machineIdentity ?? server?.observation?.machineIdentity ??
        (server?.kind === 'local' ? data.coordinatorMachineIdentity : undefined);
    const mountedAt = async (absolute:string)=>{
        const folder = editorFolderForFile(absolute);
        return folder && identity && identity === await editorMachineIdentity().catch(()=>undefined) ? folder : undefined;
    };
    if (buildDirectory.test(relativePath)) {
        const match = await read<WorkbenchScan>('files/find',relativePath);
        const absolute = path.posix.join(root,relativePath);
        if (match?.rootPath !== root || !Array.isArray(match.entries)) throw new FileProblem('chat_file_access');
        const kind = directory ? 'directory' : 'file';
        if (!match.entries.some(entry=>entry.path === absolute && entry.kind === kind && !entry.restriction))
            throw new FileProblem('chat_file_missing');
        const mounted = await mountedAt(absolute);
        if (mounted) return {root,relativePath,identity:proof?.directoryIdentity,server:{mounted,kind}};
        return {remote:{path:absolute+'.txt',content:absolute+'\n\nCartella protetta. Percorso verificato senza leggere il contenuto.'}};
    }
    const file = directory || !portablePath(relativePath) || binaryFile.test(relativePath)
        ? undefined : await read<WorkspaceFile>('file',relativePath);
    if (!file) {
        const {location,kind,content} = await serverLocation(root,relativePath,directory,server?.id,
            (relative,cursor)=>read<DirectoryListing>(server ? 'tree' : 'files',relative,cursor));
        const absolute = path.posix.join(root,location);
        const mounted = await mountedAt(absolute);
        if (mounted) return {root,relativePath:location,identity:proof?.directoryIdentity,server:{mounted,kind}};
        return {remote:{path:absolute+'.txt',content}};
    }
    const absolute = path.posix.join(root,relativePath);
    const image = explorerImageMime(relativePath);
    if (file?.path !== absolute || typeof file.content !== 'string' || file.mediaMime !== undefined ||
        (image ? file.imageMime !== image || !file.bytes || explorerImageBytes(file.content,image) !== file.bytes
            : file.imageMime !== undefined || file.content.includes('\0') || file.bytes > MAX_FILE_BYTES || Buffer.byteLength(file.content) !== file.bytes) ||
        sha256(image ? Buffer.from(file.content,'base64') : file.content) !== file.sha256)
        throw new Error('File non disponibile.');
    const mounted = await mountedAt(absolute);
    if (mounted) return {root,relativePath,identity:proof?.directoryIdentity,server:{mounted,kind:'file',digest:file.sha256}};
    return {remote:file};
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

async function nativeDestination({root,relativePath,identity,server,directory}: NativeTarget) {
    if (!runsOnEditorHost() || root !== await realpath(root) || root === path.parse(root).root ||
        identity && directoryIdentity(await lstat(root)) !== identity) throw new FileProblem('chat_file_access');
    const {file,info} = await nativeEntry(root,relativePath);
    if (directory && !info.isDirectory()) throw new FileProblem('chat_file_missing');
    if (server && info.isDirectory() !== (server.kind === 'directory')) throw new FileProblem('chat_file_access');
    const image = explorerImageMime(relativePath);
    let reveal = !!server && !server.digest || info.isDirectory() || !portablePath(relativePath) || binaryFile.test(file) ||
        info.size > (image ? MAX_PREVIEW_BYTES : MAX_FILE_BYTES);
    if (!reveal) {
        const workspace = new Workspace(root,AbortSignal.timeout(15_000));
        const bytes = await workspace.readOutput(relativePath);
        if (bytes.length !== info.size || server && sha256(bytes) !== server.digest)
            throw new FileProblem('chat_file_access');
        reveal = image ? explorerImageBytes(bytes.toString('base64'),image) !== bytes.length : bytes.includes(0) || !isUtf8(bytes);
    }
    if (server?.digest && reveal) throw new FileProblem('chat_file_preview');
    const after = await nativeEntry(root,relativePath);
    if (file !== after.file || info.dev !== after.info.dev || info.ino !== after.info.ino || info.ctimeMs !== after.info.ctimeMs ||
        (identity && identity !== directoryIdentity(await lstat(root))) ||
        server && editorFolderForFile(file)?.toString() !== server.mounted.toString())
        throw new FileProblem('chat_file_access');
    const mounted = server?.mounted ?? editorFolderForFile(file);
    const remote = mounted ?? currentEditorFolder()?.uri;
    const local = vscode.Uri.file(file);
    const uri = remote?.scheme === 'vscode-remote' ? remote.with({path:local.path,query:'',fragment:''}) : local;
    return {uri,reveal,mounted:!!mounted};
}

export class ChatFiles {
    // Virtual documents only resolve during the explicit click that obtained this snapshot.
    private readonly pending = new Map<string,string>();
    private provider?: vscode.Disposable;
    private presentation = Promise.resolve();

    dispose() {
        this.provider?.dispose();
        this.pending.clear();
    }

    private async snapshot(file: Preview) {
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
        const data = await client.fileContext(target.conversationId);
        check();
        const chat = data?.conversations?.find(item=>item.id === target.conversationId);
        const project = data?.projects?.find(item=>item.id === target.projectId);
        if (data?.user?.id !== target.userId || !project || !chat || chat.ownerId !== target.userId || chat.projectId !== project.id)
            throw new FileProblem('chat_file_access');
        let destination:Destination;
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
            destination = {root:folder.path,relativePath,identity:folder.directoryIdentity,directory:request.directory === true};
        } else {
            destination = await serverDestination(client,data,project,chat,target,relativePath,request.directory === true,check);
        }
        check();
        // VS Code cannot cancel a reveal or an editor activation already in
        // progress. Serialize only the handoff so the last click keeps focus.
        const opening = this.presentation.then(async () => {
            check();
            const result = await this.present(destination,line,column,check);
            check();
            return result;
        });
        this.presentation = opening.then(()=>{},()=>{});
        return opening;
    }

    private async present(target:Destination, line:number|undefined, column:number|undefined, check:()=>void) {
        // Verify the live filesystem and mount after waiting for any earlier command.
        const destination = 'remote' in target ? target : await nativeDestination(target);
        check();
        if ('uri' in destination) {
            const {uri,mounted,reveal} = destination;
            // Reveal first: VS Code focuses its tree. Opening the document last
            // leaves keyboard focus in the editor and preserves the selection.
            if (mounted) {
                try { await vscode.commands.executeCommand('revealInExplorer',uri); }
                catch (error) { if (reveal) throw error; }
                check();
            }
            if (reveal) {
                if (!mounted) {
                    await vscode.commands.executeCommand('workbench.view.explorer');
                    check();
                    void vscode.window.showInformationMessage('Per selezionare questa voce in VS Code, aggiungi la cartella della chat all’area di lavoro.');
                    return;
                }
                return {revealed:true};
            }
            if (explorerImageMime(uri.path)) {
                await vscode.commands.executeCommand('vscode.open',uri,{preview:true});
                return;
            }
        }
        const remote = 'remote' in destination ? destination.remote : undefined;
        if (remote?.imageMime) {
            const panel = vscode.window.createWebviewPanel('yed1z.image',path.posix.basename(remote.path),vscode.ViewColumn.Active,
                {enableScripts:false,localResourceRoots:[]});
            const nonce = randomUUID();
            panel.webview.html = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'nonce-'+nonce+'\'">' +
                '<style nonce="'+nonce+'">body{display:grid;place-items:center;margin:0;height:100vh}img{max-width:100%;max-height:100vh}</style>' +
                '<img alt="YED1Z" src="data:'+remote.imageMime+';base64,'+remote.content+'">';
            return;
        }
        const document = 'uri' in destination ? await vscode.workspace.openTextDocument(destination.uri) : await this.snapshot(destination.remote);
        check();
        const start = line !== undefined ? document.validatePosition(new vscode.Position(line,column ?? 0)) : undefined;
        await vscode.window.showTextDocument(document,{preview:true,selection:start && new vscode.Range(start,start)});
    }
}
