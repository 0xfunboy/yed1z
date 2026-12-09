import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import type { EditorMount, EditorJob } from '../../src/editor-workspace-protocol.ts';
import { executeEditorJob, selectedDirectory } from '../../src/execution/editor-files.ts';
import { sha256 } from '../../src/execution/workspace.ts';
import type { Project } from '../../src/contracts.ts';
import { EditorConnectionDenied, GatewayClient, secureEditorEndpoint } from './client.ts';

interface Selection { id: string; key: string; mount: EditorMount; endpoint: string }
type Connection = { id: string; key: string; stop: AbortController; ready: Promise<void> };

export class EditorSessions {
    private selection?: Selection;
    private generation = 0;
    private readonly connections = new Map<string, Connection>();
    private readonly context: vscode.ExtensionContext;
    constructor(context: vscode.ExtensionContext) { this.context=context; }

    async choose(endpoint: string): Promise<{ id: string; path: string } | undefined> {
        secureEditorEndpoint(endpoint);
        const generation = this.generation;
        if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile la finestra di VS Code per collegare una cartella.');
        if (process.platform !== 'win32' && process.platform !== 'darwin' && process.platform !== 'linux')
            throw new Error('Questo host di VS Code non può eseguire gli strumenti sui file.');
        const [picked] = await vscode.window.showOpenDialog({
            title:'YED1Z · Cartella di lavoro su questo computer',openLabel:'Collega cartella',
            canSelectFiles:false,canSelectFolders:true,canSelectMany:false,defaultUri:vscode.workspace.workspaceFolders?.[0]?.uri,
        }) ?? [];
        if (!picked) return;
        if (picked.scheme !== 'file' && (picked.scheme !== 'vscode-remote' || !vscode.env.remoteName))
            throw new Error('Scegli una cartella del computer che ospita questa finestra di VS Code.');
        const folder = await selectedDirectory(picked.fsPath);
        const key = randomBytes(32).toString('hex'), id = randomBytes(16).toString('hex');
        const machineId = process.platform === 'linux' ? await readFile('/etc/machine-id','utf8').then(value=>value.trim()).catch(()=>undefined) : undefined;
        const device = sha256('yed1z-editor\0'+(machineId || vscode.env.machineId)+'\0'+process.platform);
        if (generation !== this.generation) throw new Error('L’accesso a YED1Z è cambiato. Scegli di nuovo la cartella.');
        this.selection = {id,endpoint,key,mount:{...folder,host:hostname(),device,platform:process.platform,keyDigest:sha256(key)}};
        return {id,path:folder.path};
    }

    async prepare(client: GatewayClient, selectionId: unknown) {
        const selected = this.selection;
        if (!selected || selected.id !== selectionId || selected.endpoint !== client.endpoint || !vscode.workspace.isTrusted)
            throw new Error('La scelta della cartella è scaduta. Sceglila di nuovo.');
        const current = await selectedDirectory(selected.mount.path);
        if (current.path !== selected.mount.path || current.directoryIdentity !== selected.mount.directoryIdentity)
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

    async remember(client: GatewayClient, project: Project, selected: Selection): Promise<void> {
        if (!project.editorFolder || project.editorFolder.path !== selected.mount.path) throw new Error('Il gateway non ha confermato la cartella di VS Code.');
        const preference = this.preference(client,project.id);
        await this.context.secrets.store(preference,selected.key);
        await this.context.globalState.update(preference,selected.mount);
        if (this.selection === selected) {
            this.selection = undefined;
            void this.connect(client,project.id).catch(()=>{});
        }
    }

    async connect(client: GatewayClient, projectId: string): Promise<{sessionId:string;key:string}> {
        if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile la finestra di VS Code per lavorare sui file.');
        const existing = this.connections.get(projectId);
        if (existing) { await existing.ready;return {sessionId:existing.id,key:existing.key}; }
        const preference = this.preference(client,projectId);
        const mount = this.context.globalState.get<EditorMount>(preference), key = await this.context.secrets.get(preference);
        if (!mount || !key) throw new Error('Apri il progetto in VS Code sul computer che ha collegato la cartella, con la chiave del titolare.');
        const current = await selectedDirectory(mount.path);
        if (current.path !== mount.path || current.directoryIdentity !== mount.directoryIdentity) throw new Error('La cartella del progetto è cambiata.');
        const started = this.connections.get(projectId);
        if (started) { await started.ready;return {sessionId:started.id,key:started.key}; }
        const id = randomBytes(16).toString('hex'), stop = new AbortController();
        const auth = {key,session:id};
        const ready = client.editorRequest(projectId,'poll',{...auth,wait:false},stop.signal).then(()=>{});
        const connection = {id,key,stop,ready};
        this.connections.set(projectId,connection);
        void ready.then(async()=>{
            while (!stop.signal.aborted && vscode.workspace.isTrusted) {
                try {
                    const {job} = await client.editorRequest<{job:EditorJob|null}>(projectId,'poll',auth,stop.signal);
                    if (!job) continue;
                    const signal = AbortSignal.any([stop.signal,AbortSignal.timeout(20_000)]);
                    const value = await executeEditorJob(mount,projectId,job,signal,async()=>{
                        await client.editorRequest(projectId,'confirm',{...auth,jobId:job.id},signal);
                    });
                    await client.editorRequest(projectId,'complete',{...auth,jobId:job.id,value},stop.signal);
                } catch (error) {
                    if (stop.signal.aborted || error instanceof EditorConnectionDenied) break;
                    await delay(1000,undefined,{signal:stop.signal}).catch(()=>{});
                }
            }
        }).catch(()=>{}).finally(()=>{
            if (this.connections.get(projectId) === connection) this.connections.delete(projectId);
            void client.editorRequest(projectId,'disconnect',auth,AbortSignal.timeout(4000)).catch(()=>{});
        });
        await ready;
        return {sessionId:id,key};
    }

    dispose() {
        this.generation++;
        this.selection = undefined;
        for (const connection of this.connections.values()) connection.stop.abort();
        this.connections.clear();
    }
}

