import { MAX_PROCESS_MS, processTimeout } from './execution/process-limit.ts';
import path from 'node:path';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Project, Run, User } from './contracts.ts';
import type { EditorAutomaticTurn } from './editor-workspace-protocol.ts';
import type { Store } from './store.ts';
import type { EditorExecutionScope } from './workbench-types.ts';
import type { ExecutionRequest, ExecutionTarget } from './execution/types.ts';
import { assetApproval, type AssetExportRequest } from './execution/asset-export.ts';
import { sha256 } from './execution/workspace.ts';
import { RemoteExecutionUncertainError } from './execution/remote.ts';
import { AppError, assert, object, str } from './util.ts';
import { EDITOR_READ_LIMIT, concurrentEditorRead, EDITOR_NATIVE_CONSENT_MS, editorOperation, type EditorChatFolder, type EditorJob, type EditorJobResult, type EditorMount } from './editor-workspace-protocol.ts';
import { workspaceResourcesOverlap } from './resource-quarantine.ts';
import { workbenchProtectedPath } from './execution/workbench-fs.ts';
import { editorNativeAvailable, validEditorShell } from './execution/command-capability.ts';
import { unavailableExecutable } from './execution/controlled-command.ts';

const freshness = 18_000;
interface Pending {
    job: EditorJob;
    consentUntil?: number;
    claimed: boolean;
    resolve: (value: EditorJobResult) => void;
    reject: (error: unknown) => void;
    finished: Promise<void>;
    authorizeWrite?: () => Promise<void>;
    confirmed?: boolean;
    verifyCommand?: () => void;
    beginExecution?: () => void;
}
interface Channel {
    id: string;
    seen: number;
    commandSandbox?: 'linux-bwrap-v1';
    nativeShell?: string;
    automaticCommands?: boolean;
    usedTurns?: Set<string>;
    turns?: Map<string, EditorAutomaticTurn & { mode:string; directoryIdentity:string; path:string }>;
    filenameSearch?: boolean;
    assetExport?: boolean;
    parallelReads?: boolean;
    pending: Map<string,Pending>;
    wake?: () => void;
}
type BoundMount = EditorMount & { id: string; projectId: string; ownerId: string };
const mountId = (projectId: string) => 'editor-mount:'+projectId;

function resourcePath(mount: EditorMount): string {
    const portable = mount.path.replace(/\\/g, '/');
    return mount.platform === 'linux' ? portable :
        (mount.platform === 'win32' ? '/' + portable : portable).toLowerCase();
}

export function editorTargetId(projectId: string): string {
    return 'editor:' + projectId;
}

export class EditorWorkspaces {
    private readonly channels = new Map<string, Channel>();
    private readonly store: Store;
    constructor(store: Store) { this.store=store; }

    readMount(input: unknown): EditorMount {
        const fields = object(input);
        const platform = fields.platform;
        assert(platform === 'win32' || platform === 'darwin' || platform === 'linux',400,'EDITOR_MOUNT','Piattaforma editor non supportata.');
        const directory = str(fields.path,'Cartella editor',4096);
        const paths = platform === 'win32' ? path.win32 : path.posix;
        assert(paths.isAbsolute(directory) && paths.normalize(directory) === directory && directory !== paths.parse(directory).root &&
            (platform !== 'win32' || /^[a-z]:\\[^\\]/i.test(directory)) && !/[\x00-\x1f\x7f]/u.test(directory) && !workbenchProtectedPath(directory),
            400,'EDITOR_MOUNT','Seleziona una cartella di progetto sul filesystem dell’editor.');
        const digest = (field: string) => {
            assert(typeof fields[field] === 'string' && /^[a-f0-9]{64}$/u.test(fields[field]),400,'EDITOR_MOUNT','Identità della cartella o della sessione non valida.');
            return fields[field];
        };
        return {platform,path:directory,...(fields.deviceRoot === true ? {deviceRoot:true} : {}),
            ...(platform==='linux' && fields.commandSandbox==='linux-bwrap-v1' ? {commandSandbox:'linux-bwrap-v1' as const} : {}),host:str(fields.host,'Nome del computer',120),device:digest('device'),
            directoryIdentity:digest('directoryIdentity'),keyDigest:digest('keyDigest')};
    }

    bind(project: Project, mount: EditorMount): void {
        const location = {machineId:mount.device,path:resourcePath(mount)};
        assert(!this.store.all<BoundMount>('editor-mount').some(existing =>
            existing.projectId !== project.id && this.store.get<Project>('project',existing.projectId) &&
            !(existing.ownerId === project.ownerId && (mount.deviceRoot || existing.deviceRoot)) &&
            workspaceResourcesOverlap(location,{machineId:existing.device,path:resourcePath(existing)})),
            409,'EDITOR_FOLDER_IN_USE','Questa cartella si sovrappone alla cartella di un progetto YED1Z. Seleziona un’altra cartella.');
        this.store.put<BoundMount>('editor-mount',{...mount,id:mountId(project.id),projectId:project.id,ownerId:project.ownerId});
        project.editorFolder = {path:mount.path,host:mount.host,...(mount.deviceRoot ? {deviceRoot:true,device:mount.device} : {})};
    }

    existing(user: User, mount: EditorMount): Project | undefined {
        const roots = this.store.all<BoundMount>('editor-mount').filter(item => item.ownerId === user.id &&
            item.device === mount.device && item.platform === mount.platform && item.path === mount.path &&
            item.directoryIdentity === mount.directoryIdentity && !!item.deviceRoot === !!mount.deviceRoot &&
            this.store.get<Project>('project',item.projectId));
        const binding = roots.find(item => item.keyDigest === mount.keyDigest) ?? (mount.deviceRoot ? roots[0] : undefined);
        if (binding) return this.store.get<Project>('project',binding.projectId);
    }

    registeredKeyDigest(projectId: string): string {
        return this.store.require<BoundMount>('editor-mount',mountId(projectId)).keyDigest;
    }

    private authorize(user: User, projectId: string, input: Record<string, unknown>): string {
        const project = this.store.get<Project>('project',projectId);
        const mount = this.store.get<BoundMount>('editor-mount',mountId(projectId));
        assert(project?.ownerId === user.id && project.editorFolder && !project.targetId && mount &&
            ['admin','operator'].includes(this.store.require<User>('user',user.id).role),403,'EDITOR_ACCESS','Accesso alla cartella dell’editor non autorizzato.');
        const key = input.key, session = input.session;
        assert(typeof key === 'string' && /^[a-f0-9]{64}$/u.test(key) &&
            timingSafeEqual(Buffer.from(sha256(key)),Buffer.from(mount.keyDigest)) &&
            typeof session === 'string' && /^[a-f0-9]{32}$/u.test(session),
            403,'EDITOR_ACCESS','La sessione non appartiene all’estensione che ha collegato questa cartella.');
        return session;
    }

    async poll(user: User, projectId: string, input: Record<string, unknown>, signal: AbortSignal): Promise<EditorJob | null> {
        const id = this.authorize(user,projectId,input);
        const previous = this.channels.get(projectId);
        assert(!previous || previous.id === id || (Date.now() - previous.seen > freshness && !previous.pending.size),
            409,'EDITOR_BUSY','Il progetto è già collegato da un’altra finestra di VS Code.');
        const channel:Channel = previous?.id === id ? previous : {id,seen:Date.now(),pending:new Map(),parallelReads:input.parallelReads===true};
        assert(!channel.wake,409,'EDITOR_BUSY','La sessione sta già attendendo un’operazione.');
        this.channels.set(projectId,channel);
        const mount=this.store.require<BoundMount>('editor-mount',mountId(projectId));
        if ('commandSandbox' in input) channel.commandSandbox=mount.platform==='linux' && input.commandSandbox==='linux-bwrap-v1' ? 'linux-bwrap-v1' : undefined;
        channel.nativeShell=!channel.commandSandbox && validEditorShell(mount.platform,input.nativeShell) ? input.nativeShell : undefined;
        channel.automaticCommands = input.automaticCommands === true;
        channel.assetExport=input.assetExport===true;
        if ('filenameSearch' in input) channel.filenameSearch=input.filenameSearch===true;
        channel.seen = Date.now();
        const next=()=>Array.from(channel.pending.values()).find(item=>!item.claimed);
        if (input.wait !== false && !next()) {
            await new Promise<void>(resolve => {
                const done = () => {
                    clearTimeout(timer);
                    signal.removeEventListener('abort',done);
                    channel.wake = undefined;
                    resolve();
                };
                const timer = setTimeout(done,7000).unref();
                channel.wake = done;
                signal.addEventListener('abort',done,{once:true});
                if (signal.aborted) done();
            });
        }
        signal.throwIfAborted();
        this.authorize(user,projectId,input);
        assert(this.channels.get(projectId)===channel,409,'EDITOR_OFFLINE','La sessione di VS Code è cambiata.');
        channel.seen = Date.now();
        const item=next();
        if (!item) return null;
        try { item.verifyCommand?.(); }
        catch (error) { item.reject(error); throw error; }
        item.claimed=true;
        return item.job;
    }

    complete(user: User, projectId: string, input: Record<string, unknown>): void {
        const id = this.authorize(user,projectId,input);
        const channel = this.channels.get(projectId), pending = channel?.pending.get(input.jobId as string);
        assert(channel?.id === id && pending?.claimed && pending.job.id === input.jobId,409,'EDITOR_JOB','L’operazione è scaduta.');
        const value = object(input.value);
        assert(typeof value.error === 'string' || value.result && typeof value.result === 'object' &&
            typeof (value.result as Record<string,unknown>).ok === 'boolean' &&
            typeof (value.result as Record<string,unknown>).output === 'string' &&
            Array.isArray((value.result as Record<string,unknown>).evidence),400,'EDITOR_JOB','Risultato dell’editor non valido.');
        channel.seen = Date.now();
        pending.resolve(value as unknown as EditorJobResult);
    }

    async confirm(user: User, projectId: string, input: Record<string, unknown>): Promise<void> {
        const id = this.authorize(user,projectId,input);
        const channel = this.channels.get(projectId), pending = channel?.pending.get(input.jobId as string);
        const heartbeat=input.heartbeat===true;
        const waiting=input.awaitingConsent===true;
        if (waiting) {
            // A local dialog is still open. Keep the connection alive without
            // marking the operation confirmed or extending its deadline.
            assert(heartbeat && channel?.id===id && pending?.claimed && pending.job.id===input.jobId &&
                !pending.confirmed && pending.consentUntil && pending.job.approvalDigest && pending.job.operation.kind==='process' &&
                Date.now()<pending.consentUntil,409,'EDITOR_JOB','La richiesta di consenso è scaduta.');
            pending.verifyCommand?.();
            channel.seen=Date.now();
            return;
        }
        assert(channel?.id === id && pending?.claimed && pending.job.id === input.jobId &&
            pending.job.approvalDigest && (heartbeat ? pending.confirmed===true && ['process','export-asset'].includes(pending.job.operation.kind) : !pending.confirmed) &&
            Date.now() < (pending.consentUntil ?? pending.job.expiresAt),
            409,'EDITOR_JOB','L’approvazione non è più valida.');
        pending.verifyCommand?.();
        // The authenticated editor cannot poll while its native confirmation
        // dialog is open. The matching, unexpired job proves it is still here.
        channel.seen=Date.now();
        await pending.authorizeWrite?.();
        this.authorize(user,projectId,input);
        pending.verifyCommand?.();
        assert(channel.pending.get(pending.job.id) === pending && (heartbeat ? pending.confirmed===true : !pending.confirmed) &&
            Date.now() < (pending.consentUntil ?? pending.job.expiresAt),409,'EDITOR_JOB','L’approvazione è scaduta.');
        if (!heartbeat) pending.beginExecution?.();
        pending.consentUntil = undefined;
        pending.confirmed = true;
        channel.seen=Date.now();
    }

    disconnect(user: User, projectId: string, input: Record<string, unknown>): void {
        const id = this.authorize(user,projectId,input);
        if (this.channels.get(projectId)?.id === id) this.revoke(projectId);
    }

    revoke(projectId: string): void {
        const channel = this.channels.get(projectId);
        if (!channel) return;
        this.channels.delete(projectId);
        for (const item of channel.pending.values()) item.reject(new AppError(409,'EDITOR_OFFLINE','La finestra di VS Code è stata scollegata.'));
        channel.wake?.();
    }

    private checkedFolder(mount: BoundMount, input: unknown): EditorChatFolder {
        const value = object(input), paths = mount.platform === 'win32' ? path.win32 : path.posix;
        const absolute = str(value.path,'Cartella della chat',4096);
        const workspace = paths.relative(mount.path,absolute).split(paths.sep).join('/');
        assert(mount.deviceRoot && paths.isAbsolute(absolute) && paths.normalize(absolute) === absolute && workspace && workspace !== '..' &&
            !workspace.startsWith('../') && !paths.isAbsolute(workspace) && !workbenchProtectedPath(absolute) && workspace === value.workspace &&
            !/[\x00-\x1f\x7f]/u.test(absolute) && value.rootIdentity === mount.directoryIdentity && typeof value.directoryIdentity === 'string' &&
            /^[a-f0-9]{64}$/.test(value.directoryIdentity),409,'WORKSPACE_CHANGED','La cartella scelta deve essere interna alla radice collegata.');
        return {path:absolute,workspace,directoryIdentity:value.directoryIdentity,rootIdentity:mount.directoryIdentity};
    }

    selectFolder(user: User, project: Project, input: Record<string,unknown>): EditorChatFolder | undefined {
        this.launch(user,project,object(input.proof));
        const mount = this.store.require<BoundMount>('editor-mount',mountId(project.id));
        assert(mount.deviceRoot,409,'EDITOR_MOUNT','Seleziona un progetto del computer locale.');
        return input.folder === null ? undefined : this.checkedFolder(mount,input.folder);
    }

    scope(user: User, project: Project, session?: string, selection?: EditorChatFolder, automaticTurn?: unknown): EditorExecutionScope {
        const mount = this.store.get<BoundMount>('editor-mount',mountId(project.id));
        assert(project.ownerId === user.id && mount,403,'EDITOR_ACCESS','Il progetto è collegato alla finestra del titolare.');
        const channel = this.channels.get(project.id);
        assert(channel && session === channel.id && Date.now() - channel.seen <= freshness,
            409,'EDITOR_OFFLINE','Apri il progetto in YED1Z su VS Code e lascia attiva la finestra collegata.');
        const folder = selection && this.checkedFolder(mount,selection);
        if (automaticTurn !== undefined) {
            assert(typeof automaticTurn==='string' && /^[a-f0-9]{32}$/u.test(automaticTurn) &&
                channel.automaticCommands && (channel.commandSandbox || channel.nativeShell) && (!mount.deviceRoot || folder),
                409,'EDITOR_AUTOMATIC','Per i comandi automatici seleziona la cartella e collega la versione aggiornata di YED1Z in VS Code.');
        }
        return {targetId:editorTargetId(project.id),workspace:folder?.workspace ?? '.',proof:{path:folder?.path ?? mount.path,machineIdentity:'machine-sha256:'+mount.device,
            directoryIdentity:folder?.directoryIdentity ?? mount.directoryIdentity,windowRoot:true,sessionId:channel.id,
            ...(automaticTurn !== undefined ? {automaticTurn} : {})}};
    }

    launch(user: User, project: Project, proof?: Record<string, unknown>, selection?: EditorChatFolder): EditorExecutionScope {
        assert(proof,409,'EDITOR_OFFLINE','Apri il progetto in YED1Z su VS Code e lascia attiva la finestra collegata.');
        const scope = this.scope(user,project,this.authorize(user,project.id,{key:proof.key,session:proof.sessionId}));
        if (proof.path !== undefined || proof.directoryIdentity !== undefined)
            assert(scope.proof?.path === proof.path && scope.proof?.directoryIdentity === proof.directoryIdentity,
                409,'WORKSPACE_CHANGED','La cartella scelta in VS Code è diversa dalla cartella collegata.');
        return selection || proof.automaticTurn !== undefined
            ? this.scope(user,project,scope.proof?.sessionId,selection,proof.automaticTurn) : scope;
    }

    /** A run grant only exists in the authenticated connection that admitted it.
     * Disconnecting or switching the executor cannot revive it from history. */
    bindAutomaticTurn(run: Run, id: string): void {
        const channel=this.channels.get(run.projectId), proof=run.spec?.editorWorkspace;
        const mode=channel?.commandSandbox ?? channel?.nativeShell;
        assert(channel?.automaticCommands && mode && proof?.sessionId===channel.id &&
            run.spec?.targetId===editorTargetId(run.projectId) && /^[a-f0-9]{32}$/u.test(id) &&
            !channel.usedTurns?.has(id),409,'EDITOR_AUTOMATIC','L’autorizzazione automatica è scaduta o già utilizzata. Invia una nuova richiesta da VS Code.');
        (channel.usedTurns ??= new Set()).add(id);
        (channel.turns ??= new Map()).set(run.id,{id,runId:run.id,conversationId:run.conversationId,
            mode,directoryIdentity:proof.directoryIdentity,path:proof.path});
    }

    releaseAutomaticTurn(run: Run): void {
        this.channels.get(run.projectId)?.turns?.delete(run.id);
    }

    automaticTurn(run: Run): EditorAutomaticTurn {
        const channel=this.channels.get(run.projectId), grant=channel?.turns?.get(run.id), proof=run.spec?.editorWorkspace;
        assert(channel?.automaticCommands && proof?.sessionId===channel.id && grant && grant.runId===run.id &&
            grant.conversationId===run.conversationId && grant.directoryIdentity===proof.directoryIdentity &&
            grant.path===proof.path && grant.mode===(channel.commandSandbox ?? channel.nativeShell),
            409,'EDITOR_AUTOMATIC','L’autorizzazione del turno non è più valida per questa sessione di VS Code.');
        return {id:grant.id,runId:run.id,conversationId:run.conversationId};
    }

    target(project: Project, session?: string, selection?: EditorChatFolder): ExecutionTarget | undefined {
        const mount = this.store.get<BoundMount>('editor-mount',mountId(project.id));
        if (!project.editorFolder || !mount) return;
        const channel=this.channels.get(project.id);
        const connected=channel && channel.id===session && Date.now()-channel.seen<=freshness ? channel : undefined;
        const dispatch=(request:ExecutionRequest|AssetExportRequest)=>this.execute(project.id,session,request,selection && this.checkedFolder(mount,selection));
        return { id:editorTargetId(project.id), nodeId:'editor', kind:'editor', workspaceRoot:resourcePath(mount),editorPath:selection?.path ?? mount.path,
            editorPlatform:mount.platform,editorHost:mount.host,
            editorShell:!mount.deviceRoot || selection ? connected?.nativeShell : undefined,
            resourceMachineId:'editor:'+mount.device,commandSandbox:connected?.commandSandbox,
            editorFindFiles:connected?.filenameSearch, commands:[], editorExecute:dispatch,
            ...(connected?.assetExport && (!mount.deviceRoot || selection) && {editorAssetExport:true,editorExport:dispatch}) };
    }

    private async execute(projectId: string, session: string | undefined, request: ExecutionRequest|AssetExportRequest, folder?: EditorChatFolder) {
        const operation = request.operation;
        let automatic: EditorAutomaticTurn | undefined;
        assert(editorOperation(operation) && (request.workspace || '.') === (folder?.workspace ?? '.'),403,'EDITOR_OPERATION','Strumento non disponibile per la cartella dell’editor.');
        const verifyCommand=operation.kind==='process' ? () => {
            const channel=this.channels.get(projectId);
            if (automatic) {
                const grant = channel?.turns?.get(automatic.runId);
                assert(channel?.automaticCommands && grant && grant.id===automatic.id && grant.conversationId===automatic.conversationId &&
                    grant.mode===(channel.commandSandbox ?? channel.nativeShell) && grant.path===request.target.editorPath &&
                    (!folder || grant.directoryIdentity===folder.directoryIdentity),
                    409,'EDITOR_AUTOMATIC','Autorizzazione del turno scaduta. Ricollega VS Code.');
            }
            assert(channel && channel.id===session && (
                request.target.commandSandbox==='linux-bwrap-v1' ? channel.commandSandbox===request.target.commandSandbox :
                editorNativeAvailable(request.target) && channel.nativeShell===request.target.editorShell && !channel.commandSandbox
            ),409,'COMMAND_SANDBOX_UNAVAILABLE','La sessione o la modalità di esecuzione è cambiata. Riapri la cartella in VS Code.');
        } : undefined;
        const lifetime=operation.kind==='export-asset' ? 180000 : operation.kind==='process' ? Math.min(MAX_PROCESS_MS,Math.max(50,processTimeout(operation)))+20000 : 25000;
        const dispatch = async (approvalDigest?: string) => {
            request.signal.throwIfAborted();
            const channel = this.channels.get(projectId);
            assert(channel && channel.id === session && Date.now() - channel.seen <= freshness,409,'EDITOR_OFFLINE','La sessione di VS Code è cambiata o si è interrotta.');
            if(operation.kind==='export-asset')assert(channel.assetExport,409,'EDITOR_OFFLINE','Aggiorna l’estensione per esportare questo file.');
            const shared=channel.parallelReads && concurrentEditorRead(operation) && !approvalDigest;
            while (channel.pending.size && (!shared || channel.pending.size>=EDITOR_READ_LIMIT ||
                [...channel.pending.values()].some(p=>!concurrentEditorRead(p.job.operation)))) {
                await Promise.race([...channel.pending.values()].map(item=>item.finished));
                request.signal.throwIfAborted();
                assert(this.channels.get(projectId) === channel && Date.now() - channel.seen <= freshness,409,'EDITOR_OFFLINE','La sessione di VS Code si è interrotta.');
            }
            verifyCommand?.();
            return new Promise<Exclude<EditorJobResult,{error:string}>>((resolve,reject) => {
                let settle = () => {};
                const finished = new Promise<void>(done=>{ settle=done; });
                const finish = () => {
                    clearTimeout(timer);request.signal.removeEventListener('abort',abort);
                    channel.pending.delete(job.id);
                    settle();
                };
                const fail = (error: unknown) => {
                    const uncertain = !!approvalDigest && item.confirmed;
                    finish();
                    if (uncertain) reject(new RemoteExecutionUncertainError('Operazione confermata, esito non verificabile. Controlla il PC prima di riprovare.',request.operationId));
                    else if (nativeCommand || approvalDigest && automatic) reject(new AppError(409,'EDITOR_COMMAND_NOT_STARTED',
                        'Comando non avviato. '+(error instanceof AppError ? error.message : 'Conferma di VS Code non ricevuta.')));
                    else reject(error);
                };
                const abort = () => fail(request.signal.reason);
                const nativeCommand=approvalDigest && verifyCommand && editorNativeAvailable(request.target);
                const consentMs=nativeCommand && !automatic ? EDITOR_NATIVE_CONSENT_MS : 0;
                const deadline=consentMs || lifetime;
                const job:EditorJob={id:randomUUID(),operation,...(folder ? {folder} : {}),operationId:request.operationId,
                    approvalDigest,...(consentMs ? {consentMs} : {}),...(approvalDigest && automatic ? {automaticTurn:automatic} : {}),
                    expiresAt:Date.now()+consentMs+lifetime};
                const expire=()=>fail(new AppError(409,'EDITOR_OFFLINE',consentMs && !item.confirmed
                    ? 'Conferma di VS Code scaduta.' : 'La sessione di VS Code non risponde.'));
                let timer = setTimeout(expire,deadline).unref();
                const item:Pending = {job,consentUntil:consentMs ? job.expiresAt-lifetime : undefined,beginExecution:consentMs ? ()=>{
                        clearTimeout(timer);
                        job.expiresAt=Date.now()+lifetime;
                        timer=setTimeout(expire,lifetime).unref();
                    } : undefined,
                    finished,authorizeWrite:request.assertWritable,claimed:false,verifyCommand,
                    resolve:value=>{
                        if ('error' in value) { fail(new AppError(409,'EDITOR_FILE',value.error.slice(0,500)));return; }
                        if (operation.kind==='export-asset' && value.result.ok && !item.confirmed) {
                            fail(new AppError(409,'EDITOR_APPROVAL','Ricevuta di esportazione senza conferma dell’editor.'));return;
                        }
                        // The only non-denial before confirmation is a failed
                        // executable lookup, without a proposal or side effects.
                        if (verifyCommand && (value.result.data as {reason?:string}|undefined)?.reason==='executable_unavailable') {
                            if (approvalDigest || !isDeepStrictEqual(value,{result:unavailableExecutable()})) {
                                fail(new AppError(409,'EDITOR_APPROVAL','Risultato non valido per la verifica dell’eseguibile.'));return;
                            }
                            finish();resolve(value);return;
                        }
                        if (verifyCommand && !item.confirmed &&
                            (value.result.ok || value.result.denied!==true || value.result.evidence.length)) {
                            fail(new AppError(409,'EDITOR_APPROVAL','Ricevuta di comando senza conferma dell’editor.'));return;
                        }
                        if (nativeCommand && item.confirmed && (value.result.denied || !value.result.evidence.some(entry =>
                            entry?.kind==='process' && entry.operationId===request.operationId && entry.targetId===request.target.id &&
                            entry.workspace===(folder?.workspace ?? '.') && entry.terminal?.command && entry.terminal.cwd))) {
                            fail(new AppError(409,'EDITOR_RECEIPT','Ricevuta del processo mancante.'));return;
                        }
                        finish();resolve(value);
                    },reject:fail};
                channel.pending.set(job.id,item);
                request.signal.addEventListener('abort',abort,{once:true});
                channel.wake?.();
            });
        };
        await request.assertReadable?.();
        const prepared = await dispatch();
        if (!prepared.approval) return prepared.result;
        if(operation.kind==='export-asset'){
            const expected=assetApproval(operation,request.target.id,folder?.workspace ?? '.',
                (prepared.result.data as {identity?:unknown}|undefined)?.identity);
            assert(isDeepStrictEqual(expected,prepared.approval),409,'EDITOR_APPROVAL','Proposta di esportazione non corrispondente al file richiesto.');
        }
        assert((operation.kind==='process' ? prepared.approval.kind==='command' && prepared.approval.requiresExplicitApproval===true : prepared.approval.kind==='write') && prepared.approval.targetId === request.target.id &&
            prepared.approval.workspace === (folder?.workspace ?? '.') && /^[a-f0-9]{64}$/u.test(prepared.approval.digest),
            409,'EDITOR_APPROVAL','L’editor ha restituito un’approvazione non valida.');
        if (!await request.approve(prepared.approval)) return prepared.result;
        if (operation.kind==='process') automatic=request.automaticTurn?.();
        await request.assertWritable?.();
        return (await dispatch(prepared.approval.digest)).result;
    }
}
