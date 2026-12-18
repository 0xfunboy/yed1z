import { downloadBytes, isMediaFile } from '../../web/download.ts';
import { randomBytes } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { EDITOR_READ_LIMIT, concurrentEditorRead, EDITOR_NATIVE_CONSENT_MS, type EditorChatFolder, type EditorMount, type EditorJob } from '../../src/editor-workspace-protocol.ts';
import { desktopWorkingRoot, editorChatDirectory, executeEditorJob, selectedDirectory } from '../../src/execution/editor-files.ts';
import { directoryIdentity, workbenchProtectedPath } from '../../src/execution/workbench-fs.ts';
import { sha256 } from '../../src/execution/workspace.ts';
import { COMMAND_SANDBOX, commandSandboxAvailable } from '../../src/execution/controlled-command.ts';
import { editorNativeShell } from '../../src/execution/editor-native-command.ts';
import type { EditorGuardSettings } from '../../src/execution/editor-guard.ts';
import { AppError } from '../../src/util.ts';
import type { ChatFileContext, Project } from '../../src/contracts.ts';
import type { EditorProjectFolderChoice, EditorWorkspaceContext } from '../../src/workbench-types.ts';
import { boundedJson, EditorConnectionDenied, GatewayClient, secureEditorEndpoint } from './client.ts';
import { editorMachineIdentity, pickEditorWorkspaceFolder, supportsLocalProjectFolders, chooseLocalProjectFolder } from './workbench-host.ts';

type Selection = { id: string; endpoint: string; generation: number } & (
    { key: string; mount: EditorMount; recommendation?: undefined } |
    { directoryIdentity: string; recommendation: Extract<EditorProjectFolderChoice, { editor: object }> }
);
type AutomaticTurn = {conversationId:string; path:string; directoryIdentity:string; runId?:string};
type Connection = {
    id: string; key: string; stop: AbortController; ready: Promise<void>;
    endpoint: string; mount: EditorMount; turns: Map<string,AutomaticTurn>;
};
type DesktopScope = {
    generation: number;
    device: string;
    mount: Pick<EditorMount,'path'|'directoryIdentity'|'deviceRoot'>;
    home: string;
};
type DesktopChoice = {id:string; endpoint:string; scope:DesktopScope; folder:EditorChatFolder};

function guardSettings(): EditorGuardSettings {
    // Machine scope only. Files in an opened repository must not set or relax these rules.
    const config = vscode.workspace.getConfiguration('yed1z');
    const enabled = config.inspect<unknown>('enableFolderGuard')?.globalValue;
    const folders = config.inspect<unknown>('protectedFolders')?.globalValue;
    const isolated = config.inspect<unknown>('requireIsolatedCommands')?.globalValue;
    if ((enabled !== undefined && typeof enabled!=='boolean') ||
        (folders !== undefined && !Array.isArray(folders)) || (isolated !== undefined && typeof isolated!=='boolean'))
        throw new AppError(403,'EDITOR_PROTECTED','Correggi le impostazioni di protezione di YED1Z in VS Code.');
    return {enableFolderGuard:enabled ?? false,protectedFolders:folders ?? [],requireIsolatedCommands:isolated ?? false};
}

async function nativeConsent(detail: string, signal: AbortSignal, waitMs: number) {
    signal.throwIfAborted();
    const once='Solo questo comando';
    const prompt=vscode.window.showWarningMessage('Eseguire il comando su questo PC?',{modal:true,detail},once);
    // VS Code cannot dismiss a native dialog via its API. Release the poller
    // on expiry or cancellation, and never apply a late choice to another job.
    const done=new AbortController();
    try {
        const timeout=delay(waitMs,undefined,{signal:AbortSignal.any([signal,done.signal])}).then(()=>{
            throw new Error('La conferma in VS Code è scaduta. Il comando non è stato eseguito.');
        });
        return await Promise.race([prompt,timeout])===once;
    } catch (error) {
        signal.throwIfAborted();
        throw error;
    } finally { done.abort(); }
}

function bindRun(turn:AutomaticTurn, runId:unknown): boolean {
    if(typeof runId!=='string' || !/^run_[a-f0-9]{32}$/u.test(runId))return false;
    turn.runId ??= runId;
    return turn.runId===runId;
}

function matchesAutomaticTurn(connection:Connection,job:EditorJob): boolean {
    const claim=job.automaticTurn, folder=job.folder ?? connection.mount;
    if(!claim)return false;
    const turn=connection.turns.get(claim.id);
    return !!turn && job.operation.kind==='process' && !!job.approvalDigest &&
        turn.conversationId===claim.conversationId && turn.path===folder.path &&
        turn.directoryIdentity===folder.directoryIdentity && bindRun(turn,claim.runId);
}

export async function observeRegisteredDirectory(selectedPath: string) {
    const path = await realpath(selectedPath);
    const entry = await lstat(path);
    if (!entry.isDirectory()) throw new Error('La cartella del server non è disponibile.');
    return {path,directoryIdentity:directoryIdentity(entry)};
}

export class EditorSessions {
    private selection?: Selection;
    private desktopAccount?: { endpoint: string; userId: string };
    private desktopChoice?: DesktopChoice;
    private generation = 0;
    private lifetime = new AbortController();
    private readonly connections = new Map<string, Connection>();
    private readonly context: vscode.ExtensionContext;
    constructor(context: vscode.ExtensionContext) { this.context=context; }

    async desktop() {
        if (!vscode.workspace.isTrusted || !supportsLocalProjectFolders()) return;
        const {mount,device,home} = await this.desktopScope();
        return {localServerRoot:mount.path,localDevice:device,localUserHome:home};
    }

    private assertDesktop(generation: number) {
        if (generation !== this.generation || !vscode.workspace.isTrusted || !supportsLocalProjectFolders() ||
            !['linux','darwin','win32'].includes(process.platform))
            throw new Error('Apri una finestra desktop locale e attendibile di VS Code.');
    }

    private async desktopScope(): Promise<DesktopScope> {
        const generation = this.generation;
        this.assertDesktop(generation);
        const home = await realpath(homedir());
        const root = await selectedDirectory(desktopWorkingRoot(process.platform,home),true);
        const device = await this.device();
        this.assertDesktop(generation);
        return {mount:{...root,deviceRoot:true},home,generation,device};
    }

    async desktopPath(path: unknown) {
        if (typeof path !== 'string' || !path || path.length > 4096 || path.includes('\0'))
            throw new Error('Percorso del computer non valido.');
        const {mount,generation} = await this.desktopScope();
        const folder = await editorChatDirectory(mount,path,{allowLegacyRoot:true});
        this.assertDesktop(generation);
        return folder.path;
    }

    private async pickDesktopFolder(scope: DesktopScope, action: 'home'|'choose'|'create') {
        const picked = action === 'home' ? scope.home : await chooseLocalProjectFolder(action==='create',{
            root:scope.home,
            validate:async(directory,name)=>{
                this.assertDesktop(scope.generation);
                if (name && workbenchProtectedPath(name)) throw new Error('Nome cartella riservato.');
                await editorChatDirectory(scope.mount,directory);
                this.assertDesktop(scope.generation);
            },
        });
        if (!picked) return;
        const folder = await editorChatDirectory(scope.mount,picked);
        this.assertDesktop(scope.generation);
        return folder;
    }

    async chooseDesktopWorkspace(client: GatewayClient, action: unknown) {
        secureEditorEndpoint(client.endpoint);
        if (action !== 'home' && action !== 'choose' && action !== 'restore') throw new Error('Scelta cartella non valida.');
        const account = this.desktopAccount;
        if (!account?.userId || account.endpoint !== client.endpoint) throw new Error('Ricollega il gateway prima di scegliere la cartella.');
        const previous = this.desktopChoice;
        const scope = await this.desktopScope();
        // Only the directory is remembered. The webview gets a fresh handle after native validation.
        const key = 'yed1z.desktop-folder.' + sha256(JSON.stringify([client.endpoint,account.userId,scope.device,scope.home]));
        let folder: EditorChatFolder | undefined;
        if (action === 'restore') {
            const saved = this.context.globalState.get<EditorChatFolder>(key);
            if (!saved || saved.rootIdentity !== scope.mount.directoryIdentity || typeof saved.path !== 'string') return;
            folder = await editorChatDirectory(scope.mount,saved.path).catch(()=>undefined);
            if (previous !== this.desktopChoice || !folder || folder.path !== saved.path || folder.directoryIdentity !== saved.directoryIdentity ||
                folder.workspace !== saved.workspace) return;
        } else {
            folder = await this.pickDesktopFolder(scope,action);
            if (!folder) return;
            await this.context.globalState.update(key,folder);
        }
        this.assertDesktop(scope.generation);
        const id = randomBytes(16).toString('hex');
        this.desktopChoice = {id,endpoint:client.endpoint,scope,folder};
        return {id,path:folder.path};
    }

    private async desktopProof(client: GatewayClient, projectId: string, scope: DesktopScope) {
        const saved = this.context.globalState.get<EditorMount>(this.preference(client,projectId));
        if (!saved?.deviceRoot || saved.device !== scope.device || saved.platform !== process.platform ||
            saved.path !== scope.mount.path || saved.directoryIdentity !== scope.mount.directoryIdentity)
            throw new Error('La cartella non appartiene a questo computer.');
        const proof = await this.connect(client,projectId);
        this.assertDesktop(scope.generation);
        return proof;
    }

    private async currentDesktopChoice(client: GatewayClient, id: unknown) {
        const choice = this.desktopChoice;
        if (!choice || choice.id !== id || choice.endpoint !== client.endpoint || choice.scope.generation !== this.generation)
            throw new Error('La scelta della cartella è scaduta. Sceglila di nuovo.');
        const scope = await this.desktopScope();
        if (scope.device !== choice.scope.device || scope.home !== choice.scope.home ||
            scope.mount.path !== choice.scope.mount.path || scope.mount.directoryIdentity !== choice.scope.mount.directoryIdentity)
            throw new Error('Il computer o la cartella utente sono cambiati. Scegli di nuovo la cartella.');
        return {choice,scope};
    }

    private async checkedDesktopFolder(scope: DesktopScope, choice: DesktopChoice) {
        const folder = await editorChatDirectory(scope.mount,choice.folder.path);
        this.assertDesktop(scope.generation);
        if (this.desktopChoice !== choice || folder.path !== choice.folder.path || folder.directoryIdentity !== choice.folder.directoryIdentity)
            throw new Error('La cartella è cambiata. Sceglila di nuovo.');
        return folder;
    }

    async prepareDesktopConversation(client: GatewayClient, projectId: string, id: unknown) {
        const {choice,scope} = await this.currentDesktopChoice(client,id);
        const proof = await this.desktopProof(client,projectId,scope);
        const folder = await this.checkedDesktopFolder(scope,choice);
        return {proof,folder:folder.workspace === '.' ? null : folder};
    }

    // Both the embedded PTY and the native Explorer use the same validated target.
    async authorizeDesktopTarget(client: GatewayClient, value: unknown): Promise<string> {
        const generation = this.generation;
        this.assertDesktop(generation);
        secureEditorEndpoint(client.endpoint);
        const {userId,path,choiceId,conversationId} = (value ?? {}) as Record<string,unknown>;
        const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,200}$/u.test(id);
        if (!userId || !path || (conversationId !== undefined && !validId(conversationId)) ||
            (conversationId === undefined ? !validId(choiceId) : choiceId !== undefined))
            throw new Error('Scegli una cartella su Questo PC.');
        const data = await client.fileContext(conversationId);
        if (data?.user?.id !== userId || !['admin','operator'].includes(data.user.role))
            throw new Error('Gli strumenti locali richiedono un operatore. Verifica l’accesso a YED1Z.');
        this.assertDesktop(generation);
        let folder: EditorChatFolder;
        if (conversationId) {
            // Restored chats may have a different folder from the last native folder picker.
            const chat = data.conversations.find(item=>item.id === conversationId);
            const project = data.projects.find(item=>item.id === chat?.projectId);
            if (!chat || chat.ownerId !== userId || chat.serverId || chat.serverScope || !project || project.ownerId !== userId ||
                project.serverId || project.targetId || !project.editorFolder?.deviceRoot)
                throw new Error('Questa conversazione non appartiene a questo computer.');
            if ((chat.editorChatFolder?.path ?? project.editorFolder.path) !== path) throw new Error('La cartella della conversazione è cambiata.');
            folder = await this.desktopChatFolder(client,project,chat);
        } else {
            const {choice,scope} = await this.currentDesktopChoice(client,choiceId);
            folder = await this.checkedDesktopFolder(scope,choice);
        }
        this.assertDesktop(generation);
        if (folder.path !== path) throw new Error('La cartella è cambiata. Sceglila di nuovo.');
        return folder.path;
    }

    async desktopChatFolder(client: GatewayClient, project: ChatFileContext['projects'][number],
        chat: ChatFileContext['conversations'][number]) {
        const scope = await this.desktopScope();
        if (!project.editorFolder?.deviceRoot || project.editorFolder.device !== scope.device || project.editorFolder.path !== scope.mount.path)
            throw new Error('Questa conversazione non appartiene a questo computer.');
        const saved = chat.editorChatFolder;
        await this.desktopProof(client,project.id,scope);
        const folder = await editorChatDirectory(scope.mount,saved?.path ?? project.editorFolder.path);
        this.assertDesktop(scope.generation);
        if (saved && (folder.directoryIdentity !== saved.directoryIdentity || folder.rootIdentity !== saved.rootIdentity))
            throw new Error('La cartella è cambiata. Sceglila di nuovo.');
        return folder;
    }

    chatAccess(endpoint: string, userId: string) {
        const generation = this.generation;
        return () => generation === this.generation && vscode.workspace.isTrusted &&
            this.desktopAccount?.endpoint === endpoint && this.desktopAccount.userId === userId;
    }

    desktopTargetCurrent(endpoint: string, userId: string, choiceId?: string): boolean {
        return vscode.workspace.isTrusted && supportsLocalProjectFolders() &&
            this.desktopAccount?.endpoint === endpoint && this.desktopAccount.userId === userId &&
            (!choiceId || this.desktopChoice?.id === choiceId);
    }

    // Native editor fallback for older panels. Only the user controls the terminal.
    async openDesktopTerminal(client: GatewayClient, value: unknown) {
        const path = await this.authorizeDesktopTarget(client,value);
        vscode.window.createTerminal({name:'YED1Z · ' + basename(path),cwd:vscode.Uri.file(path)}).show();
    }

    private async device() {
        const machineId = process.platform === 'linux' ? await readFile('/etc/machine-id','utf8').then(value=>value.trim()).catch(()=>undefined) : undefined;
        return sha256('yed1z-editor\0'+(machineId || vscode.env.machineId)+'\0'+process.platform);
    }

    async choose(client: GatewayClient, expectedCurrent?: string): Promise<EditorProjectFolderChoice | undefined> {
        const endpoint = client.endpoint;
        secureEditorEndpoint(endpoint);
        const generation = this.generation;
        if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile la finestra di VS Code per collegare una cartella.');
        if (process.platform !== 'win32' && process.platform !== 'darwin' && process.platform !== 'linux')
            throw new Error('Questo host di VS Code non può eseguire gli strumenti sui file.');
        const picked = await pickEditorWorkspaceFolder(expectedCurrent);
        if (!picked) return;
        const id = randomBytes(16).toString('hex');
        let selection: Selection;
        if (vscode.env.remoteName === 'ssh-remote') {
            const folder = await observeRegisteredDirectory(picked.fsPath);
            const editor = { path: folder.path, machineIdentity: await editorMachineIdentity() };
            const response = await client.request('POST', '/api/workbench/editor', { editor, discover: true }, AbortSignal.timeout(16000));
            const context = await boundedJson(response) as EditorWorkspaceContext & { error?: string };
            if (!response.ok || context?.binding?.path !== folder.path)
                throw new Error(context?.error ?? 'Questa cartella non è raggiungibile da un runner autorizzato sul server di VS Code. Scegli una cartella sotto una radice registrata.');
            selection = { id, endpoint, generation, directoryIdentity:folder.directoryIdentity, recommendation:{ id, path:folder.path, editor, binding:context.binding } };
        } else {
            const folder = await selectedDirectory(picked.fsPath);
            const key = randomBytes(32).toString('hex');
            selection = { id, endpoint, generation, key, mount:{...folder,host:hostname(),device:await this.device(),platform:process.platform,
                keyDigest:sha256(key)} };
        }
        if (generation !== this.generation) throw new Error('L’accesso a YED1Z è cambiato. Scegli di nuovo la cartella.');
        this.selection = selection;
        return selection.recommendation ?? {id,path:selection.mount.path};
    }

    async prepareDesktop(client: GatewayClient): Promise<Extract<Selection,{mount:EditorMount}>> {
        secureEditorEndpoint(client.endpoint);
        const {generation,mount:folder,device} = await this.desktopScope();
        const key = randomBytes(32).toString('hex'), keyDigest = sha256(key);
        const mount: EditorMount = {...folder,host:hostname(),device,
            platform:process.platform as EditorMount['platform'],keyDigest};
        // Save before sending. A retry or another window can recover the credential picked by the coordinator.
        const pending = this.preference(client,'pending-'+keyDigest);
        await this.context.secrets.store(pending,key);
        if (generation !== this.generation) {
            await this.context.secrets.delete(pending);
            throw new Error('L’accesso a YED1Z è cambiato. Apri di nuovo la conversazione.');
        }
        return {id:randomBytes(16).toString('hex'),generation,endpoint:client.endpoint,mount,key};
    }

    async prepare(client: GatewayClient, selectionId: unknown) {
        const selected = this.selection;
        if (!selected || selected.id !== selectionId || selected.endpoint !== client.endpoint || !vscode.workspace.isTrusted)
            throw new Error('La scelta della cartella è scaduta. Sceglila di nuovo.');
        const pinned = selected.recommendation ? {path:selected.recommendation.path,directoryIdentity:selected.directoryIdentity} : selected.mount;
        const current = selected.recommendation ? await observeRegisteredDirectory(pinned.path) : await selectedDirectory(pinned.path,selected.mount.deviceRoot);
        if (current.path !== pinned.path || current.directoryIdentity !== pinned.directoryIdentity)
            throw new Error('La cartella è cambiata. Sceglila di nuovo.');
        return selected;
    }

    private preference(client: GatewayClient, projectId: string) {
        return 'yed1z.editor-workspace.'+sha256(client.endpoint)+'/'+projectId;
    }

    async folder(client: GatewayClient, projectId: string): Promise<string | undefined> {
        const mount = this.context.globalState.get<EditorMount>(this.preference(client,projectId));
        if (!mount) return;
        await this.connect(client,projectId);
        return mount.path;
    }

    reconnectDesktop(client: GatewayClient, projects: Project[], userId: string): void {
        if (this.desktopAccount && (this.desktopAccount.endpoint !== client.endpoint || this.desktopAccount.userId !== userId))
            this.dispose();
        this.desktopAccount = {endpoint:client.endpoint,userId};
        if (!vscode.workspace.isTrusted || !supportsLocalProjectFolders()) return;
        for (const project of projects) {
            if (project.ownerId === userId && project.editorFolder?.deviceRoot && !this.connections.has(project.id) &&
                this.context.globalState.get<EditorMount>(this.preference(client,project.id))?.deviceRoot)
                void this.connect(client,project.id).catch(()=>{});
        }
    }

    async selectChatFolder(client: GatewayClient, projectId: string, action: string) {
        const scope = await this.desktopScope();
        const proof = await this.desktopProof(client,projectId,scope);
        const folder = await this.pickDesktopFolder(scope,action === 'reset' ? 'home' : action === 'create' ? 'create' : 'choose');
        if (!folder) return;
        return {proof,folder:folder.workspace === '.' ? null : folder};
    }

    async discardDesktop(client: GatewayClient, mount: EditorMount): Promise<void> {
        if (mount.deviceRoot) await this.context.secrets.delete(this.preference(client,'pending-'+mount.keyDigest));
    }

    async remember(client: GatewayClient, project: Project, selected: Extract<Selection, { mount: EditorMount }>, created: boolean, registeredDigest: string | null): Promise<void> {
        if (!project.editorFolder || project.editorFolder.path !== selected.mount.path) throw new Error('Il gateway non ha confermato la cartella di VS Code.');
        const preference = this.preference(client,project.id);
        const digest = created ? selected.mount.keyDigest : registeredDigest ?? this.context.globalState.get<EditorMount>(preference)?.keyDigest;
        let paired = false;
        if (digest && /^[a-f0-9]{64}$/u.test(digest)) {
            let key = await this.context.secrets.get(preference);
            if (!key || sha256(key) !== digest) {
                key = digest === selected.mount.keyDigest ? selected.key : await this.context.secrets.get(this.preference(client,'pending-'+digest));
                // The creating window may have promoted the shared pending credential during our first lookup.
                if (!key) key = await this.context.secrets.get(preference);
            }
            if (key && sha256(key) === digest) {
                await this.context.secrets.store(preference,key);
                await this.context.globalState.update(preference,{...selected.mount,keyDigest:digest});
                paired = true;
                if (this.generation === selected.generation && (selected.mount.deviceRoot || this.selection === selected))
                    void this.connect(client,project.id).catch(()=>{});
            }
        }
        await this.discardDesktop(client,selected.mount);
        if (this.selection === selected) this.selection = undefined;
        if (!paired) throw new Error('Questa radice è già collegata. Riapri la conversazione nel profilo VS Code che conserva la chiave del dispositivo.');
    }

    // Keep an explicit automatic choice in this extension host. Never persist
    // it in settings or infer it from a project's default permissions.
    async prepareAutomatic(client:GatewayClient, projectId:string, conversationId:string, selected:unknown) {
        secureEditorEndpoint(client.endpoint);
        const {path,directoryIdentity}=(selected ?? {}) as Record<string,unknown>;
        if(typeof path!=='string' || !path || path.length>4096 || path.includes('\0'))
            throw new Error('Scegli una cartella prima di autorizzare i comandi automatici.');
        const proof=await this.connect(client,projectId);
        const connection=this.connections.get(projectId);
        if(!connection || connection.id!==proof.sessionId || (!connection.mount.nativeShell && !connection.mount.commandSandbox) ||
            connection.mount.device!==await this.device())
            throw new Error('Ricollega la cartella su questo computer.');
        const {mount,turns}=connection;
        const folder=mount.deviceRoot ? await editorChatDirectory(mount,path) : mount;
        if(!vscode.workspace.isTrusted || connection.stop.signal.aborted || this.connections.get(projectId)!==connection ||
            folder.path!==path || (mount.deviceRoot && path===mount.path) ||
            ((mount.deviceRoot || directoryIdentity!==undefined) && folder.directoryIdentity!==directoryIdentity))
            throw new Error('La cartella della conversazione è cambiata. Verifica la destinazione prima di inviare.');
        const id=randomBytes(16).toString('hex');
        const turn:AutomaticTurn={conversationId,path,directoryIdentity:folder.directoryIdentity};
        // Bound orphaned entries if the event stream missed a completed run.
        if(turns.size>=256)turns.delete(turns.keys().next().value!);
        turns.set(id,turn);
        return {
            proof:{...proof,automaticTurn:id},
            finish:(response?:unknown)=>{
                // A queued message has no run yet. Its first matching job pins the run.
                const run=response as {queued?:unknown;id?:unknown} | null;
                if(run?.queued!==true && !bindRun(turn,run?.id))turns.delete(id);
            }
        };
    }

    observeRun(projectId:unknown,runId:unknown,status:unknown) {
        if(typeof projectId!=='string' || typeof runId!=='string' || typeof status!=='string' ||
            !['succeeded','failed','cancelled','interrupted'].includes(status))return;
        const turns=this.connections.get(projectId)?.turns;
        if(turns)for(const [id,turn] of turns)if(turn.runId===runId)turns.delete(id);
    }

    async connect(client: GatewayClient, projectId: string): Promise<{sessionId:string;key:string;path:string;directoryIdentity:string}> {
        if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile la finestra di VS Code per lavorare sui file.');
        const generation=this.generation,lifetime=this.lifetime.signal;
        const assertCurrent=()=>{
            if(generation!==this.generation || lifetime.aborted || !vscode.workspace.isTrusted)
                throw new Error('L’accesso a YED1Z è cambiato durante il collegamento. Riapri la conversazione.');
        };
        const preference = this.preference(client,projectId);
        const savedMount = this.context.globalState.get<EditorMount>(preference), key = await this.context.secrets.get(preference);
        assertCurrent();
        if (!savedMount || !key) throw new Error('Apri il progetto in VS Code sul computer che ha collegato la cartella, con la chiave del titolare.');
        const mount:EditorMount={...savedMount};
        if (mount.deviceRoot && !supportsLocalProjectFolders()) throw new Error('Apri il progetto in una finestra desktop locale.');
        const current = await selectedDirectory(mount.path,mount.deviceRoot);
        assertCurrent();
        if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity) throw new Error('La cartella del progetto è cambiata.');
        const proof = { path: mount.path, directoryIdentity: mount.directoryIdentity };
        const reuse=async(connection:Connection)=>{
            await connection.ready;
            assertCurrent();
            if(connection.endpoint!==client.endpoint || connection.key!==key || connection.mount.path!==proof.path ||
                connection.mount.directoryIdentity!==proof.directoryIdentity || connection.stop.signal.aborted)
                throw new Error('Il collegamento della cartella è cambiato. Riapri la conversazione.');
            return {sessionId:connection.id,key,...proof};
        };
        const started = this.connections.get(projectId);
        if (started) return reuse(started);
        if(mount.platform!==process.platform) throw new Error('Il sistema operativo è cambiato. Collega di nuovo la cartella da Questo PC.');
        mount.commandSandbox=await commandSandboxAvailable(AbortSignal.any([lifetime,AbortSignal.timeout(6000)])).catch(()=>false)?COMMAND_SANDBOX:undefined;
        // A registered mount alone cannot authorize an unsandboxed command.
        // Negotiate the actual host on every connection and keep consent in this window only.
        mount.nativeShell=!mount.commandSandbox && mount.device===await this.device() ? await editorNativeShell() : undefined;
        assertCurrent();
        if(mount.deviceRoot && !supportsLocalProjectFolders())throw new Error('Apri il progetto in una finestra desktop locale.');
        const concurrent=this.connections.get(projectId);
        if(concurrent)return reuse(concurrent);
        const id = randomBytes(16).toString('hex'), stop = new AbortController();
        const auth = {key,session:id,commandSandbox:mount.commandSandbox??null,nativeShell:mount.nativeShell??null,filenameSearch:true,assetExport:true};
        const poll={...auth,automaticCommands:true,parallelReads:true};
        const ready = client.editorRequest(projectId,'poll',{...poll,wait:false},stop.signal).then(()=>{});
        const connection:Connection = {id,key,stop,ready,endpoint:client.endpoint,mount,turns:new Map()};
        this.connections.set(projectId,connection);
        const reads=new Set<Promise<void>>();
        const execute=async (job:EditorJob)=>{
            const processJob=job.operation.kind==='process',jobStop=new AbortController();
            const consentMs=processJob && job.automaticTurn===undefined && job.approvalDigest && mount.nativeShell && job.consentMs &&
                Number.isSafeInteger(job.consentMs) && job.consentMs>0 ? Math.min(job.consentMs,EDITOR_NATIVE_CONSENT_MS) : 0;
            const lifetime=job.operation.kind==='export-asset' ? 175000 : job.operation.kind==='process' ? Math.min(300000,Math.max(50,job.operation.timeoutMs??90000))+15000+consentMs : 20000;
            const remaining=Number.isSafeInteger(job.expiresAt) ? Math.max(0,job.expiresAt-Date.now()) : 0;
            const signal = AbortSignal.any([stop.signal,jobStop.signal,AbortSignal.timeout(Math.min(lifetime,remaining))]);
            let confirmed=false,checking=false,awaitingConsent=false;
            const pulse=processJob || job.operation.kind==='export-asset' ? setInterval(()=>{
                if(checking || (!confirmed && !awaitingConsent) || signal.aborted)return;
                const duringPrompt=awaitingConsent;
                checking=true;
                void (async()=>{
                    if(!vscode.workspace.isTrusted)throw new Error('La finestra di VS Code non è più attendibile.');
                    await client.editorRequest(projectId,'confirm',{...auth,jobId:job.id,heartbeat:true,
                        ...(duringPrompt ? {awaitingConsent:true} : {})},AbortSignal.any([signal,AbortSignal.timeout(4000)]));
                })().catch(error=>{
                    // A pending check can come back after the authoritative confirmation.
                    if(!duringPrompt || awaitingConsent)jobStop.abort(error);
                }).finally(()=>{checking=false;});
            },4000):undefined;
            let value;
            try {
                value = await executeEditorJob(mount,projectId,job,signal,async (proposal,recheck)=>{
                    assertCurrent();
                    if(job.automaticTurn!==undefined) {
                        if(!matchesAutomaticTurn(connection,job))return false as const;
                    } else if(processJob && mount.nativeShell) {
                        awaitingConsent=consentMs>0;
                        try {
                            if(!await nativeConsent(proposal.detail,signal,consentMs||lifetime))return false as const;
                        } finally { awaitingConsent=false; }
                    }
                    signal.throwIfAborted();
                    assertCurrent();
                    await recheck();
                    await client.editorRequest(projectId,'confirm',{...auth,jobId:job.id},signal);
                    signal.throwIfAborted();
                    assertCurrent();
                    if(job.automaticTurn!==undefined && !matchesAutomaticTurn(connection,job))return false as const;
                    confirmed=true;
                },guardSettings,async operation=>{
                    const endpoint='/api/media/'+operation.jobId+'/files/'+operation.file.name;
                    if(!isMediaFile(endpoint) || !confirmed)throw new Error('Esportazione non autorizzata.');
                    assertCurrent();
                    const response=await client.request('GET',endpoint,undefined,signal);
                    if(!response.ok){await response.body?.cancel();throw new Error('File generato non disponibile.');}
                    const bytes=await downloadBytes(response);
                    assertCurrent();
                    // Revalidate after a possibly long transfer, before staging bytes.
                    await client.editorRequest(projectId,'confirm',{...auth,jobId:job.id,heartbeat:true},signal);
                    assertCurrent();
                    return Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
                });
            } finally { if(pulse)clearInterval(pulse); }
            await client.editorRequest(projectId,'complete',{...auth,jobId:job.id,value},stop.signal);
        };
        void ready.then(async()=>{
            while (!stop.signal.aborted && vscode.workspace.isTrusted) {
                try {
                    const {job} = await client.editorRequest<{job:EditorJob|null}>(projectId,'poll',poll,stop.signal);
                    if (!job) continue;
                    if (concurrentEditorRead(job.operation) && !job.approvalDigest) {
                        const work=execute(job).catch(error=>{
                            if (error instanceof EditorConnectionDenied) stop.abort(error);
                        }).finally(()=>{reads.delete(work);});
                        reads.add(work);
                        if (reads.size>=EDITOR_READ_LIMIT) await Promise.race(reads);
                    } else {
                        await Promise.all(reads);
                        await execute(job);
                    }
                } catch (error) {
                    if (stop.signal.aborted || error instanceof EditorConnectionDenied) break;
                    await delay(1000,undefined,{signal:stop.signal}).catch(()=>{});
                }
            }
        }).catch(()=>{}).finally(()=>{
            stop.abort();
            connection.turns.clear();
            if (this.connections.get(projectId) === connection) this.connections.delete(projectId);
            void client.editorRequest(projectId,'disconnect',auth,AbortSignal.timeout(4000)).catch(()=>{});
        });
        await ready;
        assertCurrent();
        return {sessionId:id,key,...proof};
    }

    dispose() {
        this.generation++;
        this.lifetime.abort(new Error('La sessione di YED1Z è stata chiusa.'));
        this.lifetime=new AbortController();
        this.selection = undefined;
        this.desktopAccount = undefined;
        this.desktopChoice = undefined;
        for (const connection of this.connections.values()) {
            connection.turns.clear();
            connection.stop.abort();
        }
        this.connections.clear();
    }
}

