import { fullAccessGrants } from './full-access.ts';
import { installedFinishing, type Finishing } from './studio/finishing.ts';
import { MediaService } from './media.ts';
import { installedMedia, type Registry } from './media/catalog.ts';
import { mediaConfigured, type Worker } from './media/worker.ts';
import { mediaRoutes } from './server/routes/media.ts';
import { canAttach, uploadOrigin } from './attachment-scope.ts';
import { AUTO_COMPACTION_PERCENT } from './shared/context-budget.ts';
import { branchTitle, validConversationTitle, MAX_TITLE_LENGTH, MAX_TITLE_WORDS } from './shared/conversation-title.ts';
import { checkTurnDestination } from './destination-precondition.ts';
import {createDiffAttachment} from './turn-evidence.ts';
import { existsSync,readFileSync,realpathSync } from 'node:fs';
import { createServer,type IncomingMessage,type Server,type ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { observedEngineStatus } from './adapters/lifecycle.ts';
import { Catalog } from './catalog.ts';
import { chatQuotaStatus, chatStatus } from './chat-status.ts';
import { changeConsultationPolicy } from './orchestration/delegation-policy.ts';
import { recoverDelegations, stopDelegations } from './orchestration/delegation.ts';
import { chatLimits } from './orchestration/chat-budget.ts';
import { archiveIndex,conversationPage,legacyChats,messagePage,personalFileScope,readableConversation,setConversationVisibility } from './chat-archive.ts';
import { loadConfig,type Config } from './config.ts';
import { ConnectionHealth } from './connection-health.ts';
import { Connections } from './connections.ts';
import type { Account,Artifact,Bootstrap,ChatFileContext,ChatMessage,Conversation,Evidence,Memory,ModelRoute,Project,Provider,Role,Run,User } from './contracts.ts';
import { DashboardUsage } from './dashboard-usage.ts';
import { acknowledgeDelivery,pendingDeliveries } from './delivery-notices.ts';
import { acquireWorkspace,execute } from './execution/index.ts';
import { machineFingerprint } from './execution/workbench-fs.ts';
import { Knowledge } from './knowledge.ts';
import { binaryAttachment } from './attachment-upload.ts';
import { ATTACHMENT_BINARY_MIME, binaryAttachmentMime, MAX_TEXT_ATTACHMENT_BYTES } from './shared/attachment-formats.ts';
import { lifecycleJournal,lifecycleResources,reconcileLifecycleOperation,stopLifecycleOperation,recoverStoppedStartup } from './lifecycle-journal.ts';
import { personalConversationModel,personalProjectModels,validateModelSelection } from './model-accounts.ts';
import { Orchestrator,type Completion } from './orchestrator.ts';
import { applyProjectVisibility,developerCandidates,editProjectDevelopers,initializeProjectVisibility,notifyProjectMembers,projectDevelopers,replaceProjectMembers } from './project-developers.ts';
import { canSeeProject } from './project-access.ts';
import { deleteProject } from './project-deletion.ts';
import { projectExecutionContext } from './project-execution-context.ts';
import { EditorWorkspaces } from './editor-workspaces.ts';
import { addJourneyNote,continueJourney,journeyDetail,journeyNotes,listJourney,removeJourneyNote,shareJourney } from './project-journey.ts';
import { assertWorkspaceCompatibility,assertWorkspaceRebindable,bindProjectWorkspace,describeWorkspace,visibleWorkspaces } from './project-workspaces.ts';
import { guestUser,publicBootstrap,publicTelemetry } from './public-dashboard.ts';
import { candidates,publishModule,releaseProfile } from './release-candidates.ts';
import { intelligence, routingPreferences } from './request-policy.ts';
import { balancedTeam, projectDefaults } from './balanced-team.ts';
import { RouteRouter } from './routing.ts';
import { accessibleRun, assertRunRevision, canRunAccess } from './run-access.ts';
import { presentRun } from './run-presentation.ts';
import { verifyRuntime } from './runtime-identity.ts';
import { Scheduler } from './scheduler.ts';
import { cookie,inferenceKey,operator,rejectCredentialQuery } from './server/auth.ts';
import { openEventStream } from './server/event-stream.ts';
import { body,chatIndex,hasJsonBody,json,sendHttpError } from './server/http.ts';
import { HttpIngress } from './server/ingress.ts';
import { apiFacade } from './server/inference-facade.ts';
import { connectionRoutes } from './server/routes/connections.ts';
import { teamRoutes } from './server/routes/team.ts';
import { workbenchRoutes } from './server/routes/workbench.ts';
import { WorkbenchServers, checkChatEditorFolder, editorProposal } from './workbench-servers.ts';
import { inferenceServers } from './shared/inference-display.ts';
import { WorkbenchTerminals } from './workbench-terminal.ts';
import { FollowupQueues } from './followup-queue.ts';
import { admitMessage } from './server/admit-message.ts';
import { IntentClassifier } from './intent-classifier.ts';
import { matchesConfiguredModel, teamModelProfiles } from './shared/team-models.ts';
import { SessionState } from './session-state.ts';
import { SpeculativeTelemetry } from './speculative-telemetry.ts';
import { SshInspector } from './ssh-inspection.ts';
import { interactive, inference as inferenceIdentity, requireFresh } from './server/credentials.ts';
import { Passkeys, passkeyOrigin } from './server/passkeys.ts';
import { Store } from './store.ts';
import { configureTaskModelPool } from './task-model-pool.ts';
import { chatModelDirectory } from './orchestration/chat-models.ts';
import { recipes, blueprint } from './studio/recipes.ts';
import { inventoryContract } from './orchestration/model-inventory.ts';
import { settingsTools } from './studio/settings-tools.ts';
import { studioMcpTools } from './studio/gateway.ts';
import { zipEntries,deliveryZip,threadDeliveries } from './thread-deliveries.ts';
import { accountUsage } from './usage.ts';
import { AppError,assert,hash,id,integer,now,object,safeError,str,textList } from './util.ts';
import { VERSION } from './version.ts';
import { WorkspaceGit } from './workspace-git.ts';
import { personalGitIdentity, updateGitIdentity } from './git-identity.ts';
import { verifyGitHubLogin } from './server/git-identity.ts';
import { configuredWebSearchProvider, searchWeb } from './web-search.ts';

const webCsp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; media-src data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const historicCsp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const closed = new Set(['succeeded', 'failed', 'cancelled']);

function explicitConversationTitle(value: unknown): string {
    const title = str(value, 'Titolo', 200).trim().replace(/\s+/gu, ' ');
    assert(validConversationTitle(title), 400, 'INVALID',
        `Usa al massimo ${MAX_TITLE_WORDS} parole e ${MAX_TITLE_LENGTH} caratteri per il titolo.`);
    return title;
}

/** Preserve the three original dashboard names. For other CUDA deployments
 * report only an unambiguous model from the public catalogue of the ready engine. */
function activeAcceleratorModel(cuda: string | undefined, models: ModelRoute[]) {
    if (!cuda) return null;
    if (cuda === 'qwen') return 'qwen38-strata';
    if (cuda === 'deepseek') return 'ds41-strata';
    if (cuda === 'glm') return 'glm-5.3-flash';
    const names = new Set(models.filter(m => m.providerId === 'cuda-' + cuda && m.enabled && !m.archived).map(m => m.model));
    return names.size === 1 ? [...names][0] : null;
}

export {installedFinishing};
export class Application {
    readonly editorWorkspaces: EditorWorkspaces;
    config: Config;
    store: Store;
    private passkeys = new Passkeys();
    private passkeyOrigin?: string;
    catalog: Catalog;
    readonly media?: MediaService;
    knowledge: Knowledge;
    connections: Connections;
    workbench: WorkbenchServers;
    terminals: WorkbenchTerminals;
    scheduler: Scheduler;
    orchestrator: Orchestrator;
    server: Server;
    inferenceServer?: Server;
    private readonly ingress = new HttpIngress();
    private acceptingRequests = false;
    staticDir: string;
    runtimeDigest?: string;
    shutdown = new AbortController();
    timer?: NodeJS.Timeout;
    loadTimer?: NodeJS.Timeout;
    private readonly engineSwitches = new Set<Promise<void>>();
    private readonly sshInspector = new SshInspector();
    readonly intentClassifier: IntentClassifier;
    readonly followups: FollowupQueues;
    private catalogTimer?: NodeJS.Timeout;
    private catalogRefresh?: Promise<void>;
    streams = new Map<string, Set<ServerResponse>>();
    failures = new Map<string, { count: number; until: number }>();
    inFlightCount = 0;
    dashboardUsage: DashboardUsage;
    speculativeTelemetry: SpeculativeTelemetry;
    readiness = new Map<string, { ready: boolean; observedAt: number; unavailable?: boolean }>();
    samplingEngines = false;

    async refreshEngines() {
        if (this.samplingEngines) return;
        this.samplingEngines = true;
        try {
            await Promise.allSettled(this.config.providers.filter(p => p.enabled && p.activation).map(async p => {
                const status=await observedEngineStatus(p.activation!,this.shutdown.signal).catch(()=>'unknown');
                if (status==='unknown') {
                    const previous=this.readiness.get(p.id);
                    if(previous)previous.unavailable=true;
                } else {
                    this.readiness.set(p.id,{ready:status==='ready',observedAt:Date.now()});
                }
                await this.speculativeTelemetry.observe(p,status==='ready',this.shutdown.signal);
            }));
        } finally { this.samplingEngines = false; }
    }

    private workspaceEdit: Promise<void> = Promise.resolve();

    private serializeWorkspaceEdit<T>(action: () => Promise<T>): Promise<T> {
        const next = this.workspaceEdit.then(action);
        this.workspaceEdit = next.then(() => undefined, () => undefined);
        return next;
    }

    engineStatus(providerId: string) {
        const sampled = this.readiness.get(providerId);
        if (sampled && !sampled.unavailable && Date.now() - sampled.observedAt <= this.config.telemetryIntervalMs * 2 + 5000)
            return sampled.ready ? 'ready' : 'standby';
        return 'unknown';
    }

    constructor(options: {
        directory: string;
        config: Config;
        staticDir?: string;
        complete?: Completion;
        webSearch?: typeof searchWeb;
        media?: {registry:Registry;worker?:Worker;finishing?:Finishing};
    }) {
        this.config = options.config;
        this.passkeyOrigin = passkeyOrigin(options.config);
        this.intentClassifier = new IntentClassifier(this.config.intentClassifier);
        this.store = new Store(options.directory);
        this.editorWorkspaces = new EditorWorkspaces(this.store);
        this.store.recover();
        initializeProjectVisibility(this.store, this.config.workspaceTeamUserIds);
        this.dashboardUsage = new DashboardUsage(this.store.db);
        this.speculativeTelemetry = new SpeculativeTelemetry(this.store.db, this.config.providers, this.config.telemetryIntervalMs);
        this.scheduler = new Scheduler(this.config.resourceGroups);
        this.catalog = new Catalog(this.store, this.config, this.scheduler, this.shutdown.signal);
        this.catalog.credits.recover();
        lifecycleJournal(this.store);
        this.knowledge = new Knowledge(this.store);
        if(options.media){
            this.media=new MediaService(this.catalog,this.knowledge,options.media.registry,options.media.worker,options.media.finishing);
            this.catalog.media=this.media;
        }
        this.connections = new Connections(this.catalog);
        this.workbench = new WorkbenchServers(this.store, this.config);
        this.terminals = new WorkbenchTerminals(this.store, this.workbench);
        this.store.conversationServerIds = actor => this.workbench.list(actor,false).servers.filter(server => server.canBrowse).map(server => server.id);
        this.orchestrator = new Orchestrator({
            workbench: this.workbench,
            store: this.store,
            config: this.config,
            catalog: this.catalog,
            knowledge: this.knowledge,
            scheduler: this.scheduler,
            editorWorkspaces: this.editorWorkspaces,
            engineReady: providerId => this.engineStatus(providerId) === 'ready',
            complete: options.complete,
            webSearch: options.webSearch ?? searchWeb
        });
        this.followups = new FollowupQueues(this.store, (user, key, input, onPersist) =>
            admitMessage(this, user, key, input, {editorAuthorized:true, signal:this.shutdown.signal, onPersist}),
            project => this.orchestrator.definitionDigest(project));
        this.orchestrator.takeGuidance = run => this.followups.takeGuidance(run);
        this.orchestrator.onTurnSettled = run => this.followups.wake(run.conversationId);
        this.staticDir = options.staticDir ?? path.resolve('dist/web');
        this.server = this.createHttpServer(false);
        if (this.config.inferenceListener) this.inferenceServer = this.createHttpServer(true);
        const administrator = this.store.initialAdministrator();
        if (administrator)
            this.catalog.seed(administrator);
    }

    private createHttpServer(inferenceOnly: boolean): Server {
        const server = createServer((req, res) => {
            this.handle(req, res, inferenceOnly)
                .catch(error => sendHttpError(res, error))
                .finally(() => this.ingress.release(req, res));
        });
        server.headersTimeout = 15000;
        server.requestTimeout = 30000;
        server.keepAliveTimeout = 5000;
        return server;
    }

    user(req: IncomingMessage): { user: User; session?: string } {
        const authHeaders = req.rawHeaders.filter((_, i) => i % 2 === 0 && req.rawHeaders[i].toLowerCase() === 'authorization');
        assert(authHeaders.length <= 1, 400, 'AUTH', 'Authorization duplicata.');
        const bearer = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
        const session = bearer ? undefined : cookie(req);
        const user = bearer ? interactive(this.store,bearer) : session ? this.store.authenticate(session, 'session') : undefined;
        assert(user, 401, 'UNAUTHORIZED', 'Accedi con una chiave del servizio.');
        return { user, session };
    }

    guestOrUser(req: IncomingMessage): { user: User; session?: string; isGuest: boolean } {
        const authHeaders = req.rawHeaders.filter((_, i) => i % 2 === 0 && req.rawHeaders[i].toLowerCase() === 'authorization');
        if (authHeaders.length > 1) throw new AppError(400, 'AUTH', 'Authorization duplicata.');
        const bearer = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
        const session = bearer ? undefined : cookie(req);
        const user = bearer ? interactive(this.store,bearer) : session ? this.store.authenticate(session, 'session') : undefined;
        if (!user) {
            assert(!req.headers.authorization && !session, 401, 'UNAUTHORIZED', 'Chiave o sessione non valida. Accedi di nuovo.');
            assert(this.config.publicDashboard !== false, 401, 'UNAUTHORIZED', 'Accedi con una chiave personale.');
            return { user: { ...guestUser }, isGuest: true };
        }
        return { user, session, isGuest: false };
    }

    acceptsOrigin(req: IncomingMessage): boolean {
        const origin=req.headers.origin;
        if (origin===(this.config.publicOrigin ?? 'http://'+req.headers.host)) return true;
        if (!origin || !req.headers.host || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) return false;
        try {
            const local=new URL(origin);
            return local.origin===origin && ['http:','https:'].includes(local.protocol) && ['localhost','127.0.0.1','[::1]'].includes(local.hostname) && local.host===req.headers.host;
        } catch { return false; }
    }

    csrf(req: IncomingMessage, session?: string): void {
        if (!session || ['GET', 'HEAD'].includes(req.method ?? '')) return;
        assert(this.acceptsOrigin(req), 403, 'ORIGIN', 'Origine della richiesta non autorizzata.');
    }

    private createConversation(user: User, project: Project, b: Record<string,unknown>, scope?: Conversation['serverScope'], editorChatFolder?: Conversation['editorChatFolder']): Conversation {
        assert(b.visibility === undefined || b.visibility === 'private' || b.visibility === 'project',400,'VISIBILITY','Scegli una visibilità valida.');
        assert(b.accountSelection === undefined || b.accountSelection === 'same-model' || b.accountSelection === 'pinned', 400, 'ROUTING', 'Selezione account non valida.');
        assert(b.intentRouting === undefined || typeof b.intentRouting === 'boolean' && (!b.intentRouting || !b.routeId), 400, 'ROUTING', 'Scegli Auto o un modello per la conversazione.');
        if (b.routeId) validateModelSelection(this.catalog, user, str(b.routeId, 'Modello'), b.accountSelection, true);
        assert(Number(this.store.db.prepare("SELECT count(*) AS n FROM entities WHERE kind='conversation' AND owner=?").get(user.id)?.n) < 100000, 413, 'LIMIT', 'Archivio personale pieno: esporta le conversazioni prima di crearne altre.');
        const automaticTitle = b.title === undefined || b.title === '';
        const c: Conversation = { id: id('conv'), ...(scope && {serverScope:scope}), projectId: project.id, ownerId: user.id,
            automaticTitle, title: automaticTitle ? 'Nuova conversazione' : explicitConversationTitle(b.title),
            routeId: b.routeId as string | undefined, accountSelection: b.accountSelection, ...(b.intentRouting ? {intentRouting:true} : {}), messages: [], createdAt: now(), updatedAt: now() };
        if (b.intelligence != null) c.intelligence=intelligence(b.intelligence);
        if (editorChatFolder) c.editorChatFolder = editorChatFolder;
        this.store.put('conversation', c);
        if (b.visibility === 'project') setConversationVisibility(this.store,user,c.id,'project',0);
        return { ...c, ...(project.serverId && {serverId:project.serverId}), ownerLabel:user.name, visibility:b.visibility ?? 'private', visibilityRevision:b.visibility === 'project' ? 1 : 0 };
    }

    private async createServerConversation(user: User, serverId: string, input: Record<string,unknown>) {
        assert(Object.keys(input).every(key => ['title','routeId','intentRouting','accountSelection','visibility','serverPath','editor','intelligence'].includes(key)),
            400,'SERVER_INPUT','Seleziona il server e, se serve, una cartella della conversazione.');
        const signal = AbortSignal.timeout(30000);
        const root = await this.workbench.projectDestination(user,serverId,undefined,signal,false);
        const path = input.serverPath === undefined ? root.path : str(input.serverPath,'Cartella',4096);
        const proof = path === root.path ? root : await this.workbench.projectDestination(user,serverId,path,signal);
        checkChatEditorFolder(input.editor,proof);
        // A replacement root gets a fresh context. Existing transcripts retain their original filesystem proof.
        const key = 'server_chat_' + hash(JSON.stringify([user.id,serverId,root.targetId,root.path,root.machineIdentity,root.directoryIdentity]));
        return this.serializeWorkspaceEdit(async () => {
            const actor = this.store.require<User>('user',user.id);
            const server = this.workbench.list(actor).servers.find(server => server.id === serverId && server.canBind);
            assert(server,403,'SERVER_USE','Accesso al server ritirato.');
            for (const observed of proof === root ? [root] : [root,proof]) {
                const current = await this.workbench.verify(actor,serverId,observed.path,signal);
                assert(current.machineIdentity === root.machineIdentity && current.targetId === root.targetId &&
                    current.directoryIdentity === observed.directoryIdentity && current.relativePath === observed.relativePath &&
                    current.path === observed.path,409,'WORKSPACE_CHANGED','La destinazione della conversazione è cambiata.');
            }
            const current = this.store.require<User>('user',actor.id);
            assert(current.role !== 'viewer',403,'FORBIDDEN','Il ruolo di scrittura è stato ritirato.');
            this.workbench.assertDestination(current,serverId,root.targetId,root.path,false);
            if (proof !== root) this.workbench.assertDestination(current,serverId,proof.targetId,proof.path);
            const directory = {path:root.path,machineIdentity:root.machineIdentity,directoryIdentity:root.directoryIdentity};
            const existing = this.store.get<Project>('project',key);
            assert(!existing || existing.serverConversationHome && existing.ownerId === actor.id && existing.serverId === serverId &&
                existing.targetId === root.targetId && existing.workspace === root.relativePath &&
                existing.serverDirectory?.path === root.path && existing.serverDirectory.machineIdentity === root.machineIdentity &&
                existing.serverDirectory.directoryIdentity === root.directoryIdentity,409,'WORKSPACE_CHANGED','La radice della registrazione è cambiata. Verifica la destinazione del server.');
            const project: Project = existing ?? {id:key,ownerId:actor.id,name:server.label,memberIds:[],description:'',visibility:'private',
                targetId:root.targetId,workspace:root.relativePath,serverId,serverConversationHome:true,serverDirectory:directory,
                routes:this.catalog.initialProjectRoutes(current),verifyRecipeIds:[],createdAt:now(),updatedAt:now()};
            const scope = proof !== root ? {serverId,targetId:proof.targetId,projectWorkspace:root.relativePath,workspace:proof.relativePath,
                path:proof.path,machineIdentity:proof.machineIdentity,directoryIdentity:proof.directoryIdentity} : undefined;
            project.workspaceId = describeWorkspace(project).id;
            return this.store.transaction(() => {
                if (!existing) this.store.put('project',project);
                const conversation = this.createConversation(current,project,input,scope);
                return {project,conversation};
            });
        });
    }

    private async attestGitRoot(actor:User, project:Project, signal:AbortSignal) {
        const {serverId,targetId,serverDirectory,workspace = '.'} = project;
        if (!serverId) return;
        assert(targetId && serverDirectory,409,'WORKSPACE_CHANGED','Verifica la cartella iniziale del server.');
        await this.workbench.attestConversationScope(actor,project,{
            ...serverDirectory,serverId,targetId,workspace,projectWorkspace:workspace
        },signal);
    }

    private async conversationGit(user: User, chatId: string, action: string, input: Record<string, unknown>, signal: AbortSignal) {
        assert(['state','profile','sync'].includes(action),404,'NOT_FOUND','Operazione Git non disponibile.');
        const { expectedWorkspace, ...request } = input;
        const current = () => {
            const actor = this.store.require<User>('user',user.id);
            checkTurnDestination(this.store,actor,chatId,expectedWorkspace,true);
            assert(typeof expectedWorkspace === 'string',428,'WORKSPACE_REQUIRED','Riapri la conversazione prima di usare Git.');
            const chat = this.store.own<Conversation>(actor,'conversation',chatId);
            const project = this.store.projectFor(actor,chat.projectId);
            assert(project.targetId && !chat.editorChatFolder,409,'WORKSPACE_REQUIRED','Gestisci questa cartella direttamente in VS Code.');
            assert(!chat.serverScope || action === 'state',409,'GIT_SCOPE_READ_ONLY','Git è in sola lettura nella sottocartella della conversazione.');
            return {actor,project,scope:chat.serverScope};
        };
        const {actor,project,scope} = current();
        if (action === 'state' && !['operator','admin'].includes(actor.role))
            return {checkout:{state:'unavailable',reason:'operator-required'},canSync:false,profiles:[],origins:[],operations:[]};
        operator(actor);
        if (scope) await this.workbench.attestConversationScope(actor,project,scope,signal);
        else await this.attestGitRoot(actor,project,signal);
        const check = () => operator(current().actor);
        check();
        const git = new WorkspaceGit(this.store,this.config,async selected => {
            await this.orchestrator.assertWorkspaceWritable(selected);
            check();
        },this.workbench);
        if (action === 'profile') {
            git.select(actor,project,str(request.profileId,'Profilo Git',200,true));
            return {ok:true};
        }
        if (action === 'sync') return git.sync(actor,project,request,signal);
        // A server's conversations share a project. Only inspect the chat's own checkout.
        // Keep sync, profile selection and receipts tied to the persisted project root.
        const effective = scope ? {
            ...this.workbench.conversationProject(actor,project,scope),serverId:scope.serverId,
            serverDirectory:{path:scope.path,machineIdentity:scope.machineIdentity,directoryIdentity:scope.directoryIdentity}
        } : project;
        const state = await git.state(actor,effective,signal);
        check();
        this.workbench.assertProjectFiles(actor,effective);
        return scope ? {checkout:state.checkout,canSync:false,profiles:[],origins:[],operations:[]} : state;
    }

    private fileContext(user: User, key: string): ChatFileContext {
        const chat = personalFileScope(this.store,user,key);
        const project = chat && this.store.get<Project>('project',chat.projectId);
        assert(chat && project && canSeeProject(user,project),404,'CHAT_NOT_FOUND','Conversazione non disponibile.');
        const {id,ownerId,editorFolder,targetId,serverId,workspace,serverDirectory} = project;
        if (editorFolder) assert(ownerId === user.id && ['admin','operator'].includes(user.role),
            403,'EDITOR_ACCESS','Cartella locale non disponibile.');
        if (serverId) chat.serverId = serverId;
        const recorded = chat.serverScope?.serverId ?? chat.serverId;
        const servers = targetId ? this.workbench.list(user,false).servers : [];
        const server = recorded ? servers.find(s=>s.id===recorded) :
            servers.find(s=>s.id==='configured:'+targetId) ?? servers.find(s=>s.targetId===targetId);
        const {directory,target} = projectExecutionContext(this.config,project);
        return {
            user:{id:user.id,role:user.role},conversations:[chat],
            projects:[{id,ownerId,editorFolder,targetId,serverId,workspace,serverDirectory}],
            registeredServers:server?.canBrowse && server.targetId===targetId ? [{
                id:server.id,targetId,kind:server.kind,state:server.state,canBrowse:true,observation:server.observation,
            }] : [],
            executionContexts:[{projectId:id,directory,target:target && {id:target.id}}],
        };
    }

    bootstrap(user: User, compact = false, limit=24, selected=''): Bootstrap {
        if (user.id === 'guest') {
            const state=publicBootstrap(VERSION,this.config,this.catalog,this.store);
            const visible=new Set(state.nodes.filter(node=>this.workbench.canBrowseNode(user,node.id)).map(node=>node.id));
            const nodes=state.nodes.filter(node=>visible.has(node.id));
            const nodeDisplayNames=this.workbench.publicNodeNames(nodes);
            return {...state,nodes,nodeDisplayNames,telemetry:state.telemetry.filter(value=>visible.has(value.nodeId)),links:state.links.filter(link=>visible.has(link.from)&&visible.has(link.to))};
        }
        const projects = this.store.all<Project>('project').filter(project => canSeeProject(user, project));
        const ids = new Set(projects.map(p => p.id));
        const accounts = this.catalog.accounts(user), providerIds = new Set(accounts.map(a => a.providerId));
        const providers = this.store.all<Provider>('provider').filter(p => this.catalog.sourceAllowed(p) && this.catalog.teamCanAccess(user, p) && (p.ownerId === user.id || providerIds.has(p.id))).map(p => { const { env, command, args, inferenceHostNodeIds, ...publicProvider } = p;
            return inferenceHostNodeIds ? { ...publicProvider, inferenceHostNodeIds: inferenceHostNodeIds.filter(id => this.workbench.canBrowseNode(user, id)) } : publicProvider; });
        const models = this.catalog.models(user);
        const router = new RouteRouter(this.catalog);
        const chatDefault = this.config.defaultConversationModel;
        const chatRoute = chatDefault && models.find(route => matchesConfiguredModel(route, chatDefault) && route.enabled && !route.archived &&
            accounts.some(account => account.id === route.accountId && account.accessPolicy?.permissions.interactive !== false &&
                account.accessPolicy?.permissions.rotate !== false));
        const defaults = balancedTeam(this.catalog, user, models);
        const preferred = this.config.defaultMissionPlanner;
        const planner = preferred && models.find(route => route.providerId === preferred.providerId && route.model === preferred.model &&
            route.enabled && !route.archived && route.capabilities.includes('tools') &&
            accounts.some(account => account.id === route.accountId && account.accessPolicy?.permissions.orchestrate !== false));
        const selection = selected || this.store.get<{id:string;conversationId?:string}>('ui-position','position_'+user.id)?.conversationId || '';
        const archive=compact ? archiveIndex(this.store,user,limit,selection) : undefined;
        const runPage = this.store.listRuns(user, { limit: 200, bootstrapSelection:selection }), evidencePage = this.store.listEvidence(user, { limit: 1000 });
        const approvals=this.store.all<Bootstrap['approvals'][number]>('approval').filter(a => {
            if (!ids.has(a.projectId)) return false;
            if (a.ownerId === user.id) return true;
            const run = a.runId ? this.store.get<Run>('run', a.runId) : undefined;
            return !!run && canRunAccess(this.store, user, run, 'view');
        });
        // Do not hydrate old transcripts or expand the run history page. A click
        // still checks access to the selected run and its chat independently.
        const threads=new Map<string,string>();
        if (archive && runPage.hasMore && ['operator','admin'].includes(user.role)) {
            const onPage=new Set(runPage.items.map(r=>r.id));
            const visible=new Set(archive.chatArchive.ids);
            for (const a of approvals) {
                if (a.ownerId!==user.id || a.status!=='pending' || onPage.has(a.runId) || threads.has(a.runId)) continue;
                const run=this.store.get<Run>('run',a.runId);
                if (run?.ownerId===user.id && run.projectId===a.projectId && run.conversationId &&
                    visible.has(run.conversationId) && canRunAccess(this.store,user,run,'approve')) threads.set(run.id,run.conversationId);
            }
        }
        return {
            version: VERSION,
            cliAndLocalOnly: this.config.cliAndLocalOnly,
            includedUsageOnly: this.config.includedUsageOnly,
            webSearchProvider: configuredWebSearchProvider(),
            managedInferenceTeam: !!this.config.inferenceTeamUserIds,
            teamCloudSubscriptions: this.config.teamCloudSubscriptions === true &&
                this.config.inferenceTeamUserIds?.includes(user.id) && ['admin', 'operator'].includes(user.role),
            teamCloudCatalogue: this.catalog.teamCloudCatalogue(user),
            projectVisibility: this.config.workspaceTeamUserIds?.includes(user.id) === true,
            pendingDeliveries: pendingDeliveries(this.store,user,ids),
            followupQueues: this.followups.summaries(user, ids),
            ...(this.media && {mediaModels:this.media.models(user)}),
            gitIdentity: personalGitIdentity(this.store,user),
            fullAccessGrants:fullAccessGrants(this.store,user),
            workbenchFeatures: { unattendedCommands:user.role==='admin', adminServerExecution:user.role==='admin', fullAccess:true, fullAccessAlways:true, turnWorkspaceBinding:true, contextCompaction:true, automaticCompactionPercent:AUTO_COMPACTION_PERCENT, serverExplorer:true, serverConversations:true, editorWorkspace:true, editorSessions:true, conversationPaging:true, conversationVisibility:true, teamProfiles:true, taskMailbox:true, runGrants:true, teamModelGuidance:true, releaseCandidates:true, personalPicker: true, projectJourney: true, projectDevelopers: true, taskModelPool: ['admin','operator'].includes(user.role), isolatedAntigravityText: this.config.isolatedAntigravityText === true, workspaceGit: true, accountRouting: true, sshInspection: ['admin', 'operator'].includes(user.role), catalogRefresh: user.role !== 'viewer', conversationRename: user.role !== 'viewer', messageEditing: user.role !== 'viewer' },
            user,
            registeredServers: this.workbench.list(user).servers,
            editorArchiveDevices: this.workbench.editorArchiveDevices(user,projects),
            workspaces: visibleWorkspaces(projects,this.store),
            executionContexts: projects.map(project => projectExecutionContext(this.config, project, this.sshInspector.last(project.targetId ?? ''))),
            projects: projects.map(project => personalProjectModels(this.catalog, user, {...project,chatLimits:chatLimits(project.teamProfile),
                teamDefaults:projectDefaults(project,defaults),workspaceId:describeWorkspace(project).id}, models)),
            ...(archive && {chatArchive:archive.chatArchive}),
            conversations: (archive?.conversations ?? legacyChats(this.store,user))
                .map(c => personalConversationModel(this.catalog, c, models)),
            providers,
            removableProviderIds: this.connections.removableProviderIds(user, providers),
            modelManagement: this.connections.modelManagement(user, accounts, models),
            accounts,
            models,
            teamModels: teamModelProfiles(models, providers),
            ...(chatDefault && { conversationDefaults: { preferredRouteId: chatRoute?.id } }),
            defaultMissionPlannerRouteId: planner?.id,
            connectionHealth: new ConnectionHealth(this.catalog).list(user, models),
            nodes: this.config.nodes.filter(n=>this.workbench.canBrowseNode(user,n.id)).map(n => { const { telemetry, ...visible } = n; return visible; }),
            links: this.catalog.measuredLinks().filter(link=>this.workbench.canBrowseNode(user,link.from)&&this.workbench.canBrowseNode(user,link.to)),
            resourceGroups: this.config.resourceGroups,
            telemetry: [...this.catalog.telemetry.values()].filter(value=>this.workbench.canBrowseNode(user,value.nodeId)),
            runs: runPage.items,
            history: { runs: { total: runPage.total, nextCursor: runPage.nextCursor, hasMore: runPage.hasMore, openIds:runPage.openIds }, evidence: { total: evidencePage.total, nextCursor: evidencePage.nextCursor, hasMore: evidencePage.hasMore } },
            approvals,
            ...(threads.size && {approvalThreads:Array.from(threads,([runId,conversationId])=>({runId,conversationId}))}),
            memories: this.knowledge.visibleMemories(user, ids),
            artifacts: this.store.all<Artifact>('artifact').filter(a => {
                if (!ids.has(a.projectId)) return false;
                if (a.ownerId === user.id) return true;
                const run = a.kind !== 'attachment' && a.runId ? this.store.get<Run>('run', a.runId) : undefined;
                return !!run && run.ownerId === a.ownerId && run.projectId === a.projectId && canRunAccess(this.store, user, run, 'view');
            }),
            evidence: evidencePage.items,
            targets: this.config.targets.filter(t=>t.kind !== 'editor' && this.workbench.canBrowseTarget(user,t.id)).map(t => ({
                id: t.id,
                label: t.id,
                nodeId: t.nodeId,
                kind: t.kind === 'ssh' ? 'ssh' : 'local',
                ...(['admin', 'operator'].includes(user.role) && t.kind === 'ssh' ? {sshInspection: this.sshInspector.last(t.id)} : {}),
                commands: t.commands.filter(c => c.verification === true).map(c => ({ id: c.id, label: c.label })),
                deployments: (t.deployments ?? []).map(d => ({ id: d.id, label: d.label }))
            })),
            resourceUsage: this.scheduler.snapshot(),
            routeAvailability: router.availability(user,{accessUse:'orchestration',isolatedMission:true}, models),
            interactiveRouteAvailability: router.availability(user, {
                purpose:'chat',accessUse:'interactive',accessAccountRotation:false,isolatedChat:true,
                nativeAllowed:['admin','operator'].includes(user.role) && this.config.targets.some(target=>target.kind==='local')
            }, models),
            residency: this.config.providers.filter(p=>providerIds.has(p.id) && (p.activation || p.residency)).map(p=>({
                providerId:p.id, service:p.residency?.service ?? 'chat', priority:p.residency?.priority ?? 0,
                control:p.residency?.mode ?? 'manual', ready:this.engineStatus(p.id), resourceGroupIds:p.resourceGroupIds,
                ...(p.residency?.measured ? {measuredReloadMs:p.residency.measured.reloadMs} : {})
            })),
            providerLoads: this.catalog.loadMonitor.snapshot(this.config.providers).filter(load => providerIds.has(load.providerId)),
            ...(this.config.demo && this.config.teamControlUrl ? { teamControlUrl: this.config.teamControlUrl } : {}),
            demo: this.config.demo
        };
    }

    activeEngines() {
        const loaded = this.catalog.loadMonitor.snapshot(this.config.providers);
        return this.config.providers.filter(p => {
            if (p.enabled === false || !['local','cluster'].includes(p.tag ?? '')) return false;
            if (p.activation) return this.engineStatus(p.id) === 'ready';
            return loaded.some(load => load.providerId === p.id && (load.status === 'available' || load.status === 'busy') &&
                Boolean(load.expiresAt && Date.parse(load.expiresAt) > Date.now() && load.residentModel &&
                    p.models?.some(model => model.model === load.residentModel)));
        }).map(p => ({ providerId: p.id, label: p.label }));
    }

    publicDashboard() {
        const state = this.bootstrap(guestUser);
        const servers = inferenceServers(state,'it');
        return {
            version: VERSION,
            clusterId: 'yed1z',
            nodes: state.nodes.map(node=>({...node,label:state.nodeDisplayNames?.[node.id] ?? node.label})),
            links: state.links,
            resourceGroups: state.resourceGroups,
            telemetry: state.telemetry,
            models: state.models,
            resourceUsage: state.resourceUsage,
            engines: this.config.providers.filter(p => ['local','cluster'].includes(p.tag ?? '') && p.enabled).map(p => {
                const status=this.engineStatus(p.id), sample=this.readiness.get(p.id);
                const load=this.catalog.loadMonitor.snapshot(this.config.providers).find(l=>l.providerId===p.id);
                const observedAt=sample && new Date(sample.observedAt).toISOString();
                const label = servers.displayLabel(p.label,p);
                const placement = servers.connectionDetail(label,p);
                return {
                    id:p.id,label:placement ? `${label} · ${placement}` : label,nodeIds:p.nodeIds,switchable:Boolean(p.activation),canStop:Boolean(p.activation?.stop),status,
                    ...(observedAt && sample && (status==='unknown' ? {lastReadiness:{status:sample.ready?'ready':'standby',observedAt}} : {readinessObservedAt:observedAt})),
                    load:load?.status ?? 'unknown',
                    ...(load?.status==='busy' && (load.protection || load.switchProtection) ? {loadReason:load.reason} : {})
                };
            }),
            speculative: this.speculativeTelemetry.snapshot(),
            stats: this.dashboardUsage.snapshot(this.inFlightCount, this.orchestrator.active.size, state.models)
        };
    }

    changed(user: User, projectId?: string): void {
        this.store.emit({ ownerId: user.id, projectId, type: 'state.changed' });
    }
    private catalogChanged(account: Account): void {
        for (const user of this.store.all<User>('user')) {
            if (this.catalog.canUseAccount(user, account)) this.changed(user);
        }
    }
    private changedSharedMemory(user: User, projectId: string): void {
        const project = this.store.projectFor(user, projectId);
        const recipients = new Set([project.ownerId, ...project.memberIds]);
        recipients.delete(user.id);
        for (const ownerId of recipients) {
            this.store.emit({ ownerId, projectId, type: 'state.changed', data: { knowledgeChanged: true } });
        }
    }

    private indexing = new Map<string,{pending:boolean; done:Promise<void>}>();

    private indexLocalSources(user:User, projectId:string):void {
        const providerId=this.config.defaultEmbeddingProviderId;
        if(!providerId || this.shutdown.signal.aborted) return;
        const seed=this.config.providers.find(p=>p.id===providerId && p.tag==='local');
        if(!seed?.baseUrl || !['127.0.0.1','localhost','[::1]'].includes(new URL(seed.baseUrl).hostname)) return;
        const key=user.id+'/'+projectId, existing=this.indexing.get(key);
        if(existing){existing.pending=true;return;}
        const job={pending:true,done:Promise.resolve()};
        this.indexing.set(key,job);
        job.done=(async()=>{
            while(job.pending && !this.shutdown.signal.aborted) {
                job.pending=false;
                const project=this.store.projectFor(user,projectId), routeId=project.routes.embedding;
                if(!routeId || this.store.get<ModelRoute>('model',routeId)?.providerId!==providerId) break;
                const signal=AbortSignal.any([this.shutdown.signal,AbortSignal.timeout(120000)]);
                await this.knowledge.reindex(user,project,routeId,this.catalog.embedder(user,routeId),signal);
            }
        })().catch(()=>{
            if(!this.shutdown.signal.aborted && this.store.get('project',projectId)) this.store.emit({ownerId:user.id,projectId,type:'knowledge.index_deferred',text:'Indicizzazione semantica da riprovare. Ricerca testuale disponibile.'});
        }).finally(()=>this.indexing.delete(key));
    }

    async handle(req: IncomingMessage, res: ServerResponse, inferenceOnly = false): Promise<void> {
        assert(this.acceptingRequests, 503, 'NOT_READY', 'Coordinator non disponibile.');
        const url = new URL(req.url ?? '/', 'http://yed1z.local'), pathname = url.pathname, method = req.method ?? 'GET';
        if (inferenceOnly && !['/health', '/api/health', '/v1/models', '/v1/chat/completions', '/v1/responses'].includes(pathname)) {
            throw new AppError(404, 'NOT_FOUND', 'Endpoint non esposto sulla porta di inferenza.');
        }
        if (pathname.startsWith('/v1/')) {
            // Cross-origin access is key-only. Cookies are never used for these routes.
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Yed1z-Queue-Ms, X-Yed1z-Route');
            try {
                rejectCredentialQuery(url);
                if (method === 'OPTIONS') {
                    res.writeHead(204, {
                        'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
                        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key'
                    });
                    res.end();
                    return;
                }
                const user = inferenceIdentity(this.store,inferenceKey(req));
                assert(user, 401, 'UNAUTHORIZED', 'Chiave del gateway non valida.');
                await this.apiFacade(req, res, user, pathname, inferenceOnly ? this.config.inferenceListener?.defaultChatModel : this.config.defaultChatModel);
            } catch (error) {
                sendHttpError(res, error, true);
            }
            return;
        }

        rejectCredentialQuery(url);
        if ((pathname === '/health' || pathname === '/api/health') && method === 'GET') {
            const active_model = this.activeEngines()[0]?.label ?? null;
            if (this.runtimeDigest) res.setHeader('X-Yed1z-Artifact',this.runtimeDigest);
            json(res, 200, { ok: true, status: 'healthy', version: VERSION, ...(this.passkeyOrigin && { passkeys:true }), active_model, ...(this.runtimeDigest && {artifactDigest:this.runtimeDigest}) });
            return;
        }

        if (pathname === '/api/dashboard' && method === 'GET') {
            if (this.config.publicDashboard === false) this.user(req);
            json(res, 200, this.publicDashboard());
            return;
        }

        if (pathname === '/api/telemetry' && method === 'GET') {
            if (this.config.publicDashboard === false) this.user(req);
            const state = this.publicDashboard();
            const active = this.activeEngines();
            const strix = active.find(e => e.providerId.startsWith('strix-'))?.providerId.slice(6);
            const cuda = active.find(e => e.providerId.startsWith('cuda-'))?.providerId.slice(5);
            const { lastMeasured } = state.stats;
            const actor = this.guestOrUser(req);
            const recent_sessions = actor.isGuest ? [] : this.dashboardUsage.sessions(actor.user.id, actor.user.name);
            const legacy = actor.isGuest ? undefined : this.dashboardUsage.latestImport(actor.user.id);
            json(res, 200, { ...state, links: actor.isGuest ? state.links : this.catalog.measuredLinks(true),
                stats: { ...state.stats, sessionScope: actor.isGuest ? 'public' : 'personal', recent_sessions, legacy }, active_model: strix ?? cuda ?? active[0]?.label ?? null, activeEngines: active,
                active_strix: strix ?? null, active_accelerator: activeAcceleratorModel(cuda, state.models),
                speeds: { decode_tps: lastMeasured.decode_tps?.value ?? null, prefill_tps: lastMeasured.prefill_tps?.value ?? null, ttft_ms: lastMeasured.ttft_ms?.value ?? null, dspark_acc: state.speculative?.percent ?? null },
                in_flight: this.inFlightCount, server_time: now(), upstreamTelemetry: state.telemetry });
            return;
        }

        if (!pathname.startsWith('/api/')) {
            this.static(pathname, method, res);
            return;
        }

        const ceremony = ['/api/auth/passkeys/options','/api/auth/passkeys/finish'].includes(pathname);
        if ((ceremony || ['/api/login', '/api/auth/verify'].includes(pathname)) && method === 'POST') {
            const ip = req.socket.remoteAddress ?? 'unknown';
            const reserve = this.ingress.reserve(req, 'login', ip);
            const input = await body(req, size => {
                if (ceremony) assert(size<=32768,413,'LIMIT','Richiesta troppo grande.');
                reserve(size);
            }), prior = this.failures.get(ip);
            assert(!prior || prior.until < Date.now() || prior.count < 12, 429, 'RATE_LIMIT', 'Troppi tentativi. Attendi un minuto.');
            const failed = () => {
                if (this.failures.size > 5000) this.failures.clear();
                this.failures.set(ip, { count: prior && prior.until > Date.now() ? prior.count + 1 : 1, until: Date.now() + 60000 });
            };
            const signIn = (user: User) => {
                const session = this.store.session(user);
                res.setHeader('Set-Cookie', `yed1z_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${this.config.secureCookies ? '; Secure' : ''}`);
            };
            if (ceremony) {
                assert(this.passkeyOrigin && req.headers.origin===this.passkeyOrigin,403,'ORIGIN','Origine non autorizzata.');
                const action = pathname.split('/').at(-1)!;
                let result;
                try { result = this.passkeys.handle(this.store,this.passkeyOrigin,action,input); }
                catch (error) { failed(); throw error; }
                res.setHeader('Cache-Control','no-store');
                if (action==='options') json(res,200,result);
                else {
                    this.failures.delete(ip);
                    signIn(result as User);
                    json(res,200,{ok:true,user:result});
                }
                return;
            }
            // The Engine Room validates its saved bearer on startup, including in older open tabs.
            const verifyBearer = pathname === '/api/auth/verify' && req.headers.authorization !== undefined;
            const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
            const token = str(verifyBearer ? bearer : input.token ?? input.admin_key ?? input.key ?? bearer, 'Chiave', 1024), user = interactive(this.store,token);
            if (!user) {
                failed();
                throw new AppError(401, 'UNAUTHORIZED', 'Chiave non valida.');
            }
            if (req.headers.origin)
                assert(this.acceptsOrigin(req), 403, 'ORIGIN', 'Origine non autorizzata.');
            this.failures.delete(ip);
            if (!verifyBearer) signIn(user);
            json(res, 200, { ok: true, user });
            return;
        }

        let identity = this.guestOrUser(req);
        this.csrf(req, identity.session);
        // A slow upload must not retain the authority captured at its first byte.
        // Route handlers reuse the same parsed body without buffering it twice.
        if (hasJsonBody(req)) {
            await body(req, this.ingress.reserve(req, 'control', identity.user.id));
            identity = this.guestOrUser(req);
            this.csrf(req, identity.session);
        }
        const { user, session, isGuest } = identity;
        if (!isGuest) requireFresh(this.store,user,session,pathname,method);
        const segments = pathname.split('/').filter(Boolean), key = segments[2];

        if (segments[1] === 'editor-workspaces' && segments.length === 4 && method === 'POST') {
            assert(!isGuest && !session && /^Bearer /u.test(req.headers.authorization ?? ''),401,'UNAUTHORIZED','Accedi dall’estensione con la tua chiave personale.');
            const input = await body(req);
            if (segments[3] === 'poll') {
                const abort = new AbortController();
                const closed = () => abort.abort();
                res.once('close',closed);
                const signal = AbortSignal.any([abort.signal,this.shutdown.signal]);
                try {
                    const job = await this.editorWorkspaces.poll(user,key,input,signal);
                    if (!res.destroyed) {
                        assert(this.user(req).user.id===user.id,401,'UNAUTHORIZED','L’accesso è cambiato.');
                        json(res,200,{job});
                    }
                } catch (error) {
                    if (!signal.aborted) throw error;
                    if (!res.destroyed) res.end();
                } finally { res.removeListener('close',closed); }
                return;
            }
            if (segments[3] === 'complete') this.editorWorkspaces.complete(user,key,input);
            else if (segments[3] === 'confirm') {
                await this.editorWorkspaces.confirm(user,key,input);
                assert(this.user(req).user.id===user.id,401,'UNAUTHORIZED','L’accesso è cambiato.');
            }
            else if (segments[3] === 'disconnect') this.editorWorkspaces.disconnect(user,key,input);
            else throw new AppError(404,'NOT_FOUND','Operazione editor non disponibile.');
            json(res,200,{ok:true});
            return;
        }

        if (pathname === '/api/logout' && method === 'POST') {
            if (session)
                this.store.logout(session);
            res.setHeader('Set-Cookie', 'yed1z_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
            json(res, 200, { ok: true });
            return;
        }

        if (pathname === '/api/bootstrap' && method === 'GET') {
            const state = this.bootstrap(user, url.searchParams.get('threads') === 'index', Number(url.searchParams.get('limit') ?? 24),url.searchParams.get('selected') ?? '');
            // A coordinator registration can be browsable before its first workspace attestation.
            if (!isGuest && !session && req.headers['x-client-app'] === 'yed1z-vscode' &&
                state.registeredServers?.some(server => server.kind === 'local' && server.canBrowse)) {
                state.coordinatorMachineIdentity = await machineFingerprint().catch(() => undefined);
            }
            if (!isGuest && url.searchParams.get('threads') === 'index') return chatIndex(req, res, state);
            json(res, 200, state);
            return;
        }

        if (pathname === '/api/events' && method === 'GET') {
            this.events(req, res, user, Number(url.searchParams.get('after') ?? req.headers['last-event-id'] ?? 0));
            return;
        }

        assert(!isGuest, 401, 'UNAUTHORIZED', 'Accedi con una chiave personale per modificare o accedere a queste risorse.');
        if(segments[1]==='media'){
            await mediaRoutes(this.media,user,req,res,url);
            return;
        }

        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'file-context' && method === 'GET') {
            assert(!session && req.headers['x-client-app'] === 'yed1z-vscode',403,'EDITOR_ACCESS','Usa la finestra locale di VS Code.');
            let context = this.fileContext(user,key);
            if (context.registeredServers.some(server=>server.kind==='local')) {
                const fingerprint = await machineFingerprint().catch(()=>undefined);
                const actor = this.user(req).user;
                assert(actor.id===user.id && actor.role===user.role,401,'UNAUTHORIZED','L’accesso è cambiato.');
                context = this.fileContext(actor,key);
                context.coordinatorMachineIdentity = fingerprint;
            }
            res.setHeader('Cache-Control','private, no-store');
            json(res,200,context);
            return;
        }

        if(segments[1]==='studio' && segments[2]==='plans'){
            assert(user.id !== 'guest' && user.role !== 'viewer',403,'FORBIDDEN','Accesso riservato.');
            assert(this.media&&this.media.hasStudio(user),409,'STUDIO_DISABLED','Studio non abilitato.');
            res.setHeader('Cache-Control','private, no-store');
            const plans=this.media.plans;
            if(segments.length===3&&method==='POST')json(res,202,plans.create(user,await body(req)));
            else if(segments.length===3&&method==='GET')json(res,200,plans.list(user,url.searchParams.get('conversationId')??''));
            else if(segments.length===4&&method==='GET')json(res,200,plans.get(user,segments[3]));
            else if(segments.length===5&&method==='POST'&&['approve','retry','cancel','remove'].includes(segments[4]))
                json(res,200,await plans.change(user,segments[3],segments[4],await body(req)));
            else throw new AppError(404,'STUDIO_ROUTE','Operazione non disponibile.');
            return;
        }

        if (segments[1] === 'studio' && method === 'GET') {
            assert(user.id !== 'guest' && user.role !== 'viewer',403,'FORBIDDEN','Accesso riservato.');
            res.setHeader('Cache-Control','private, no-store');
            if (pathname === '/api/studio') {
                const {inference,media,nodes}=chatModelDirectory(this.catalog,user,false);
                const targets=this.config.targets.filter(t=>t.kind!=='editor' && this.workbench.canBrowseTarget(user,t.id));
                const tools=settingsTools(user, media, targets, inventoryContract(this.workbench,user));
                json(res,200,{inference,media,nodes,recipes,mcp:studioMcpTools.map(t=>t.name),tools});
                return;
            }
            assert(segments.length===4 && segments[3]==='download',404,'NOT_FOUND','Download non disponibile.');
            const {files,manifest}=blueprint(key);
            const zip=zipEntries(Object.entries(files).map(([name,value])=>({
                archivePath:'yed1z-'+manifest.id+'/'+name, bytes:Buffer.from(value)
            })));
            res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="yed1z-'+manifest.id+'.zip"',
                'Content-Length':zip.length,'X-Content-Type-Options':'nosniff'});
            res.end(Buffer.concat(zip.chunks,zip.length));
            return;
        }
        if (pathname === '/api/chat-status' && method === 'GET') {
            json(res,200,chatStatus(this.catalog,this.dashboardUsage,user,id=>this.engineStatus(id)));
            return;
        }
        const quotaStatus = /^\/api\/chat-status\/quota\/([a-zA-Z0-9_-]{1,200})$/.exec(pathname);
        if (quotaStatus && method === 'GET') {
            json(res,200,chatQuotaStatus(this.catalog,user,quotaStatus[1]));
            return;
        }
        const deliveryRead = /^\/api\/me\/deliveries\/([A-Za-z0-9_-]+)\/read$/.exec(pathname);
        if (deliveryRead && method === 'POST') {
            acknowledgeDelivery(this.store,user,deliveryRead[1],(await body(req)).digest);
            json(res,200,{ok:true}); return;
        }
        const creditReceipt = /^\/api\/me\/quota-attempts\/([a-zA-Z0-9_-]+)$/.exec(pathname);
        if (creditReceipt && method === 'GET') {
            const receipt = this.catalog.credits.receipt(creditReceipt[1],user.id);
            assert(receipt,404,'NOT_FOUND','Tentativo non disponibile.');
            res.setHeader('Cache-Control','private, no-store');
            json(res,200,receipt);
            return;
        }
        if (pathname === '/api/me/intelligence' && method === 'PATCH') {
            const input = await body(req);
            const current = this.store.require<User>('user', user.id);
            if (input.intelligence === null) delete current.intelligence;
            else current.intelligence = intelligence(input.intelligence);
            this.store.put('user', current);
            this.changed(current);
            json(res,200,{intelligence:current.intelligence ?? null});
            return;
        }
        if (pathname === '/api/me/appearance' && method === 'GET') {
            json(res, 200, user.appearance ?? {});
            return;
        }
        if (pathname === '/api/me/appearance' && method === 'PATCH') {
            const input = await body(req);
            assert(Object.keys(input).length > 0 && Object.keys(input).every(field => field === 'theme' || field === 'motion'), 400, 'PREFERENCES', 'Preferenza di visualizzazione sconosciuta.');
            const { theme, motion } = input;
            assert(theme === undefined || theme === 'light' || theme === 'dark' || theme === 'system', 400, 'PREFERENCES', 'Tema non valido.');
            assert(motion === undefined || motion === 'on' || motion === 'off', 400, 'PREFERENCES', 'Preferenza movimento non valida.');
            // Re-read after receiving the body so overlapping partial updates merge.
            const current = this.store.get<User>('user', user.id);
            assert(current, 401, 'UNAUTHORIZED', 'Account non disponibile.');
            current.appearance = { ...current.appearance, ...(theme ? { theme } : {}), ...(motion ? { motion } : {}) };
            this.store.put('user', current);
            this.changed(current);
            json(res, 200, current.appearance);
            return;
        }
        if (pathname === '/api/me/position' && (method === 'GET' || method === 'PATCH')) {
            const state = new SessionState(this.store);
            json(res, 200, method === 'GET' ? state.position(user) ?? null : state.savePosition(user, await body(req)));
            return;
        }
        if (pathname === '/api/me/views' && (method === 'GET' || method === 'POST')) {
            const state = new SessionState(this.store);
            json(res, 200, method === 'GET' ? state.personalViews(user) : state.savePersonalView(user, await body(req)));
            return;
        }
        const personalView = /^\/api\/me\/views\/(view_[a-f0-9]{32})$/.exec(pathname);
        if (personalView && method === 'DELETE') {
            new SessionState(this.store).removePersonalView(user, personalView[1]);
            json(res, 200, { ok: true });
            return;
        }
        if (segments[1] === 'projects' && segments[3] === 'journey') {
            res.setHeader('Cache-Control','private, no-store');
            const threadId = segments[4], action = segments[5];
            if (method === 'GET' && segments.length === 4) { json(res,200,listJourney(this.store,user,key,url.searchParams)); return; }
            if (method === 'GET' && segments.length === 5) { json(res,200,journeyDetail(this.store,user,key,threadId,url.searchParams)); return; }
            if (method === 'GET' && segments.length === 6 && action === 'notes') { json(res,200,journeyNotes(this.store,user,key,threadId,url.searchParams)); return; }
            const payload = method === 'POST' || method === 'PUT' ? await body(req) : {};
            const actor = this.store.require<User>('user',user.id);
            let result: unknown = {ok:true};
            if (method === 'PUT' && segments.length === 6 && action === 'share') shareJourney(this.store,actor,key,threadId,payload);
            else if (method === 'POST' && segments.length === 6 && action === 'continue') {
                const chat = continueJourney(this.store,actor,key,threadId);
                result = {conversation:readableConversation(this.store,actor,chat.id)};
            }
            else if (method === 'POST' && segments.length === 6 && action === 'notes') result = addJourneyNote(this.store,actor,key,threadId,payload);
            else if (method === 'DELETE' && segments.length === 7 && action === 'notes') removeJourneyNote(this.store,actor,key,threadId,segments[6]);
            else throw new AppError(404,'NOT_FOUND','Operazione del percorso non trovata.');
            this.store.emit({ownerId:actor.id,projectId:key,type:'project.journey.updated'});
            json(res,method === 'POST' ? 201 : 200,result); return;
        }
        const knowledgeSearch = method === 'POST' && segments[1] === 'projects' && segments.length === 5 && segments[3] === 'knowledge' && segments[4] === 'search';
        assert(method === 'GET' || knowledgeSearch || user.role !== 'viewer', 403, 'FORBIDDEN', 'Il profilo lettore non può modificare dati.');

        if (segments[1] === 'projects' && key && method !== 'GET' &&
            (segments.length === 3 && ['PATCH','DELETE'].includes(method) || ['visibility','developers','workspace'].includes(segments[3]))) {
            const project = this.store.get<Project>('project',key);
            assert(!project || !canSeeProject(user,project) || !project.serverConversationHome,409,'SERVER_CONTEXT','Il contesto personale segue il server. Scegli la cartella nella conversazione.');
        }

        if (await teamRoutes({store:this.store, catalog:this.catalog, orchestrator:this.orchestrator,
            changed:(actor, projectId) => this.changed(actor, projectId)}, req, res, user, url)) return;

        if (await workbenchRoutes({workbench:this.workbench,terminals:this.terminals,changed:(actor,projectId)=>this.changed(actor,projectId),
            serializeWorkspaceEdit:action=>this.serializeWorkspaceEdit(action)},req,res,user,url)) return;

        if (method === 'POST' && segments.length === 4 && segments[1] === 'targets' && segments[3] === 'inspect-ssh') {
            assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'La verifica SSH richiede un operatore.');
            const target = this.config.targets.find(item => item.id === key && item.kind === 'ssh');
            assert(target, 404, 'TARGET', 'Target SSH non configurato.');
            assert(Object.keys(await body(req)).length === 0, 400, 'INVALID', 'La verifica accetta solo la destinazione registrata.');
            const readable=()=>{const actor=this.store.require<User>('user',user.id);assert(['admin','operator'].includes(actor.role)&&this.workbench.canBrowseTarget(actor,target.id),403,'SERVER_READ','Accesso al server non autorizzato.');};
            readable();const observation=await this.sshInspector.inspect(target, this.shutdown.signal);readable();
            json(res, 200, observation);
            return;
        }
        if (method === 'PATCH' && segments.length === 4 && segments[1] === 'projects' && segments[3] === 'consultation') {
            json(res, 200, changeConsultationPolicy(this.store, user.id, key, await body(req)));
            return;
        }
        if (method === 'GET' && segments.length === 4 && segments[1] === 'projects' && segments[3] === 'execution-context') {
            const project = this.store.projectFor(user,key);
            res.setHeader('Cache-Control','private, no-store');
            json(res,200,projectExecutionContext(this.config,project,this.sshInspector.last(project.targetId ?? '')));
            return;
        }
        if (method === 'POST' && segments[1] === 'conversations' && segments.length === 5 && segments[3] === 'git') {
            res.setHeader('Cache-Control','private, no-store');
            const signal = AbortSignal.any([this.shutdown.signal,AbortSignal.timeout(90000)]);
            json(res,200,await this.conversationGit(user,key,segments[4],await body(req),signal));
            return;
        }
        if (segments[1] === 'git-profiles' && segments.length === 3 && key === 'identity') {
            const hasBody = Number(req.headers['content-length']) > 0 || !!req.headers['transfer-encoding'];
            const input = method === 'POST' || (method === 'DELETE' && hasBody) ? await body(req) : {};
            const result = await updateGitIdentity(this.store, () => this.user(req).user, method, input,
                !isGuest && !session && /^Bearer /u.test(req.headers.authorization ?? ''), token => verifyGitHubLogin(token,this.shutdown.signal));
            json(res,200,result);
            return;
        }
        if (segments[1] === 'git-profiles' || (segments[1] === 'projects' && segments[3] === 'git')) {
            const git = new WorkspaceGit(this.store, this.config, project => this.orchestrator.assertWorkspaceWritable(project), this.workbench);
            const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(90000)]);
            if (segments[1] === 'git-profiles') {
                if (method === 'POST' && segments.length === 2 || method === 'PATCH' && segments.length === 3) {
                    json(res, method === 'POST' ? 201 : 200, git.saveProfile(user, await body(req), segments[2])); return;
                }
                if (method === 'DELETE' && segments.length === 3) { git.removeProfile(user, key); json(res, 200, {ok:true}); return; }
            } else {
                const project = this.store.projectFor(user,key);
                // Git home must verify a persisted server root just as a chat does.
                if (project.serverConversationHome) {
                    operator(user);
                    await this.attestGitRoot(user,project,signal);
                    operator(this.store.require<User>('user',user.id));
                }
                if (method === 'GET' && segments.length === 4) { json(res, 200, await git.state(user,project,signal)); return; }
                if (method === 'POST' && segments.length === 5 && segments[4] === 'profile') {
                    git.select(user,project,str((await body(req)).profileId,'Profilo Git',200,true)); json(res, 200, {ok:true}); return;
                }
                if (method === 'POST' && segments.length === 5 && segments[4] === 'sync') {
                    json(res, 200, await git.sync(user,project,await body(req),signal)); return;
                }
            }
            throw new AppError(404,'NOT_FOUND','Operazione Git non disponibile.');
        }
        if (segments[1] === 'projects' && segments.length === 5 && segments[3] === 'drafts' && (method === 'GET' || method === 'PUT')) {
            const state = new SessionState(this.store,this.catalog);
            json(res, 200, method === 'GET' ? state.draft(user, key, segments[4]) : state.saveDraft(user, key, segments[4], await body(req)));
            return;
        }

        if (pathname === '/api/usage' && method === 'GET') {
            json(res,200,accountUsage(this.store,user)); return;
        }

        if (pathname === '/api/lifecycle' && method === 'GET') {
            operator(user);
            json(res, 200, lifecycleJournal(this.store).list());
            return;
        }
        if (segments[1] === 'lifecycle' && segments.length === 4 && segments[3] === 'reconcile' && method === 'POST') {
            operator(user);
            const input = await body(req);
            assert(Object.keys(input).every(k => ['outcome', 'note', 'executorStopped'].includes(k)), 400, 'INVALID', 'Riconciliazione non valida.');
            assert(['completed', 'not_applied', 'rolled_back'].includes(String(input.outcome)), 400, 'INVALID', 'Esito osservato richiesto.');
            const result = await reconcileLifecycleOperation(this.catalog, key, {
                outcome: input.outcome as 'completed' | 'not_applied' | 'rolled_back', actorId: user.id,
                note: str(input.note, 'Evidenza osservata', 4000), executorStopped: input.executorStopped === true
            }, AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(30000)]));
            const related = this.config.providers.filter(provider => provider.enabled && provider.loadProbe &&
                lifecycleResources(provider, this.config).some(resource => result.resources.includes(resource)));
            // Replace load observations made before the node receipt cleared.
            this.catalog.loadMonitor.afterRelease(related.map(provider => provider.id));
            await this.catalog.loadMonitor.reconcile(related, AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(5000)])).catch(() => {});
            this.changed(user);
            json(res, 200, result);
            return;
        }

        if (pathname === '/api/switch' && method === 'POST') {
            // A signed-in Control Room tab cannot unlock a public monitor.
            assert(!session && /^Bearer /u.test(req.headers.authorization ?? ''), 401, 'UNAUTHORIZED', 'Sblocca i controlli con una chiave operatore.');
            operator(user);
            const input = await body(req);
            const target = input.target === 'accelerator' ? 'cuda' : input.target;
            const stopping=input.action==='stop' || input.model==='stop';
            const providerId = input.providerId === undefined ? (stopping && target==='cuda' ? this.config.providers.find(p=>p.id.startsWith('cuda-') && p.activation?.stop)?.id : [target, input.model].join('-')) : str(input.providerId, 'Provider');
            const provider = this.config.providers.find(p => p.id === providerId);
            const activation = provider?.activation;
            // Keep manual GPU selection behind work already admitted on the same node.
            const maxWaitMs = !stopping && provider?.tag === 'local' && activation?.nodeProtocol ? 90_000 : 10_000;
            const stop=activation?.stop;
            if (stopping) assert(stop,400,'ACTIVATION','Arresto non configurato per questo motore.');
            assert(this.config.providers.some(p => p.id === providerId && p.activation), 400, 'ACTIVATION', 'Nessuna attivazione configurata per il motore selezionato.');
            const route = this.catalog.models(user).find(m => m.providerId === providerId && m.enabled);
            assert(route, 404, 'MODEL', 'Nessuna rotta disponibile per questo motore.');
            const controller = new AbortController();
            res.once('close', () => controller.abort());
            const signal = AbortSignal.any([controller.signal, this.shutdown.signal, AbortSignal.timeout(600000)]);
            const lease = await new RouteRouter(this.catalog).reserve({ user, preferredRouteId: route.id, signal, strategy: 'pinned', maxWaitMs, waitForExternal: true });
            const switching = (async () => {
                try {
                    if (stopping && stop) await stopLifecycleOperation(this.catalog, route.providerId, signal, { userId: user.id });
                    else await this.catalog.activate(route.providerId, signal, undefined, { userId: user.id }, this.shutdown.signal);
                    await this.refreshEngines();
                } finally { lease.release(); }
            })();
            this.engineSwitches.add(switching);
            try { await switching; }
            finally { this.engineSwitches.delete(switching); }
            if (!res.destroyed) json(res, 200, { ok: true, providerId, model: stopping ? null : route.model, stopped:stopping });
            return;
        }

        if (segments[1]==='projects' && segments[3]==='candidates' && segments.length===4) {
            if(method==='GET') { json(res,200,candidates(this.store,user,key,Number(url.searchParams.get('before')??0)));return; }
            if(method==='POST') { json(res,200,publishModule(this.store,user,key,await body(req)));return; }
        }
        if (pathname === '/api/projects/developer-candidates' && method === 'GET') {
            json(res,200,{candidates:developerCandidates(this.store,user)}); return;
        }
        if (segments[1] === 'projects' && segments.length === 4 && segments[3] === 'developers') {
            if (method === 'GET') { json(res,200,projectDevelopers(this.store,user,key)); return; }
            if (method === 'PATCH') {
                const input = await body(req);
                const developers = await this.serializeWorkspaceEdit(() => {
                    const actor = this.store.require<User>('user',user.id);
                    return editProjectDevelopers(this.store,actor,key,input,project => assertWorkspaceCompatibility(this.store,this.config,project,actor));
                });
                json(res,200,developers); return;
            }
        }

        if (segments[1] === 'projects' && segments.length === 4 && segments[3] === 'visibility' && method === 'PATCH') {
            const input = await body(req);
            await this.serializeWorkspaceEdit(async () => {
                const actor = this.store.require<User>('user', user.id);
                const project = this.store.projectFor(actor, key);
                assert(actor.role !== 'viewer' && project.ownerId === actor.id, 403, 'PROJECT_OWNER', 'Il proprietario decide la visibilità del progetto.');
                assert(input.expectedVisibility === (project.visibility ?? 'private') && input.expectedMembershipRevision === (project.membershipRevision ?? 0),
                    409, 'MEMBERSHIP_CHANGED', 'La squadra o la visibilità sono cambiate. Riapri le impostazioni del progetto.');
                const previous = [...project.memberIds];
                if (input.visibility !== project.visibility) {
                    const original = JSON.stringify(project);
                    const candidate = structuredClone(project);
                    applyProjectVisibility(this.store, candidate, input.visibility, this.config.workspaceTeamUserIds, false);
                    await assertWorkspaceCompatibility(this.store, this.config, candidate, actor);
                    const currentActor = this.store.require<User>('user', user.id);
                    const current = this.store.projectFor(currentActor, key);
                    assert(currentActor.role !== 'viewer' && current.ownerId === currentActor.id, 403, 'PROJECT_OWNER', 'Il proprietario decide la visibilità del progetto.');
                    assert(JSON.stringify(current) === original,409,'PROJECT_CHANGED','Il progetto è cambiato. Riapri le impostazioni del progetto.');
                    applyProjectVisibility(this.store, project, input.visibility, this.config.workspaceTeamUserIds);
                    project.updatedAt = now();
                    this.store.put('project', project);
                }
                notifyProjectMembers(this.store, actor, project, previous);
                json(res, 200, { visibility: project.visibility });
            });
            return;
        }

        if (pathname === '/api/projects' && method === 'POST') {
            const b = await body(req);
            assert(b.serverPath === undefined || b.serverId !== undefined,400,'SERVER_INPUT','Seleziona il server della cartella.');
            const serverId = b.serverId === undefined ? undefined : str(b.serverId,'Server');
            if (serverId) assert(b.editorMount === undefined && b.targetId === undefined && b.workspace === undefined,
                400,'SERVER_INPUT','Per un progetto su server indica serverId e, se necessario, serverPath.');
            const mount = b.editorMount === undefined ? undefined : this.editorWorkspaces.readMount(b.editorMount);
            const returnExistingMount = (existing: Project) => {
                const digest = this.editorWorkspaces.registeredKeyDigest(existing.id);
                assert(!mount?.deviceRoot || digest === mount.keyDigest || b.editorMountReuse === true,409,'EDITOR_ROOT_EXISTS',
                    'Questo PC è già collegato. Apri la conversazione esistente o aggiorna l’estensione.');
                res.setHeader('X-Yed1z-Editor-Key-Digest',digest);
                json(res,200,existing);
            };
            if (mount) {
                assert(!session && !isGuest && ['admin','operator'].includes(user.role),403,'EDITOR_ACCESS','Collega la cartella da VS Code con una chiave operatore.');
                const existing = this.editorWorkspaces.existing(user,mount);
                if (existing) { returnExistingMount(existing); return; }
                assert(!b.targetId && !b.workspace && !b.releaseProfile && !b.deploymentRecipeId && !b.taskModelPool &&
                    (b.verifyRecipeIds === undefined || Array.isArray(b.verifyRecipeIds) && !b.verifyRecipeIds.length) &&
                    (b.workspaceIsolation === undefined || b.workspaceIsolation === 'shared'),
                    400,'EDITOR_MOUNT','La cartella di VS Code è la destinazione di esecuzione del progetto.');
            }
            assert(this.store.all<Project>('project').filter(p => p.ownerId === user.id && !p.serverConversationHome).length < 100, 413, 'LIMIT', 'Limite progetti raggiunto.');
            const project: Project = { id: id('prj'), ownerId: user.id, memberIds: [], name: str(b.name, 'Nome', 120), description: b.description === undefined ? '' : str(b.description, 'Descrizione', 12000, true), routes: this.catalog.initialProjectRoutes(user), verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
            const proof = serverId ? await this.workbench.projectDestination(user,serverId,
                b.serverPath === undefined ? undefined : str(b.serverPath,'Cartella',4096),AbortSignal.timeout(30000)) : undefined;
            if (serverId && proof) {
                project.serverId = serverId;
                project.serverDirectory = {path:proof.path,machineIdentity:proof.machineIdentity,directoryIdentity:proof.directoryIdentity};
                project.targetId = proof.targetId;
                project.workspace = proof.relativePath;
                project.workspaceId = describeWorkspace(project).id;
            }
            const seed=structuredClone(project);
            const visibility = b.visibility ?? 'private';
            this.configureProject(user, project, b);
            applyProjectVisibility(this.store, project, visibility, this.config.workspaceTeamUserIds);
            if (!serverId) bindProjectWorkspace(user,project,b);
            const targetDefinition=JSON.stringify(this.config.targets.find(t=>t.id===project.targetId));
            const authorize=()=>{
                const actor=this.store.require<User>('user',user.id);
                assert(mount ? ['admin','operator'].includes(actor.role) : actor.role!=='viewer',403,'FORBIDDEN','Il ruolo di scrittura è stato ritirato.');
                const candidate=structuredClone(seed);this.configureProject(actor,candidate,b);
                applyProjectVisibility(this.store, candidate, visibility, this.config.workspaceTeamUserIds);
                assert(candidate.memberIds.length === project.memberIds.length && candidate.memberIds.every(id => project.memberIds.includes(id)),
                    409, 'MEMBERSHIP_CHANGED', 'La squadra è cambiata durante la creazione del progetto.');
                if (serverId && proof) this.workbench.assertDestination(actor,serverId,project.targetId,proof.path);
                else {
                    bindProjectWorkspace(actor,candidate,b);
                    if (project.targetId) this.workbench.assertCanUseTarget(actor,project.targetId);
                }
                assert(targetDefinition===JSON.stringify(this.config.targets.find(t=>t.id===project.targetId)),409,'TARGET_CHANGED','Il server è cambiato durante l’attesa.');
                assert(this.store.all<Project>('project').filter(p=>p.ownerId===user.id && !p.serverConversationHome).length<100,413,'LIMIT','Limite progetti raggiunto.');
            };
            const duplicate = await this.serializeWorkspaceEdit(async () => {
                if (mount) {
                    const actor = this.store.require<User>('user',user.id);
                    assert(['admin','operator'].includes(actor.role),403,'EDITOR_ACCESS','Il permesso di collegare la cartella è stato ritirato.');
                    const existing = this.editorWorkspaces.existing(actor,mount);
                    if (existing) return existing;
                }
                authorize();
                assert(this.store.all<Project>('project').filter(p=>p.ownerId===user.id && !p.serverConversationHome).length < 100,413,'LIMIT','Limite progetti raggiunto.');
                if (project.targetId) {
                    await assertWorkspaceCompatibility(this.store,this.config,project,this.store.require<User>('user',user.id));
                    if (serverId && proof) {
                        const current = await this.workbench.verify(user,serverId,proof.path,AbortSignal.timeout(30000));
                        assert(current.path === proof.path && current.machineIdentity === proof.machineIdentity && current.directoryIdentity === proof.directoryIdentity,
                            409,'WORKSPACE_CHANGED','La cartella del progetto è cambiata durante la creazione.');
                    } else await this.prepareProject(project,authorize);
                }
                authorize();
                return this.store.transaction(() => {
                    if (mount) {
                        const existing = this.editorWorkspaces.existing(this.store.require<User>('user',user.id),mount);
                        if (existing) return existing;
                        this.editorWorkspaces.bind(project,mount);
                    }
                    this.store.put('project', project);
                });
            });
            if (duplicate) { returnExistingMount(duplicate); return; }
            notifyProjectMembers(this.store,user,project,[]);
            json(res, 201, project.taskModelPool ? personalProjectModels(this.catalog,user,project) : project);
            return;
        }

        if (segments[1] === 'projects' && segments.length === 3 && method === 'DELETE') {
            await this.serializeWorkspaceEdit(async () => {
                const executing = Array.from(this.orchestrator.active.values()).some(activity => activity.run.projectId === key);
                deleteProject(this.store, user.id, key, executing);
                this.editorWorkspaces.revoke(key);
                this.knowledge.collectDeletedProjectBlobs();
            });
            json(res, 200, { ok: true });
            return;
        }
        if (segments[1] === 'projects' && segments.length === 3 && method === 'PATCH') {
            const b = await body(req);
            const actor = this.store.require<User>('user', user.id);
            const p = this.store.projectFor(actor, key);
            assert(actor.role !== 'viewer' && (p.ownerId === actor.id || actor.role === 'admin'), 403, 'FORBIDDEN', 'Modifica riservata al responsabile del progetto.');
            if (Object.keys(b).length === 1 && Object.hasOwn(b, 'name')) {
                const name = str(b.name, 'Nome', 120);
                if (name !== p.name) {
                    p.name = name;
                    p.updatedAt = now();
                    this.store.put('project', p);
                    notifyProjectMembers(this.store, actor, p, []);
                }
                json(res, 200, p.taskModelPool ? personalProjectModels(this.catalog,actor,p) : p);
                return;
            }
            assert(!this.store.all<Run>('run').some(r => r.projectId === key && !closed.has(r.status)), 409, 'ACTIVE_RUN', 'Concludi i task aperti prima di cambiare configurazione.');
            const previousMembers = [...(p.memberIds ?? [])];
            const original = structuredClone(p);
            if (original.serverId) assert((b.targetId === undefined || b.targetId === p.targetId) && (b.workspace === undefined || b.workspace === p.workspace),
                400,'SERVER_BINDING','Usa il selettore del server per cambiare destinazione.');
            this.configureProject(user, p, b);
            const changedBinding = bindProjectWorkspace(user,p,b,original);
            const changedAccess = JSON.stringify(p.memberIds) !== JSON.stringify(previousMembers);
            const targetDefinition=JSON.stringify(this.config.targets.find(t=>t.id===p.targetId));
            const authorize=()=>{
                const actor=this.store.require<User>('user',user.id),current=this.store.projectFor(actor,key);
                assert(actor.role!=='viewer' && (current.ownerId===actor.id || actor.role==='admin'),403,'FORBIDDEN','La modifica del progetto non è più autorizzata.');
                assert(JSON.stringify(current)===JSON.stringify(original),409,'PROJECT_CHANGED','Il progetto è cambiato durante l’attesa.');
                assert(!this.store.all<Run>('run').some(r=>r.projectId===key&&!closed.has(r.status)),409,'ACTIVE_RUN','Concludi i task aperti prima di cambiare configurazione.');
                const candidate=structuredClone(original);this.configureProject(actor,candidate,b);bindProjectWorkspace(actor,candidate,b,original);
                if(changedBinding && p.targetId)this.workbench.assertCanUseTarget(actor,p.targetId);
                assert(targetDefinition===JSON.stringify(this.config.targets.find(t=>t.id===p.targetId)),409,'TARGET_CHANGED','Il server è cambiato durante l’attesa.');
                if(changedBinding)assertWorkspaceRebindable(this.store,key);
            };
            const persist = () => {
                authorize();
                assert(JSON.stringify(this.store.projectFor(user,key)) === JSON.stringify(original),409,'PROJECT_CHANGED','Il progetto è cambiato. Riaprilo per applicare le modifiche alla versione corrente.');
                assert(!this.store.all<Run>('run').some(r=>r.projectId===key && !closed.has(r.status)),409,'ACTIVE_RUN','Concludi i task aperti prima di cambiare configurazione.');
                if (changedBinding) assertWorkspaceRebindable(this.store,key);
                p.updatedAt = now(); this.store.put('project',p);
            };
            if (changedBinding || changedAccess) await this.serializeWorkspaceEdit(async () => {
                authorize();
                await assertWorkspaceCompatibility(this.store,this.config,p,this.store.require<User>('user',user.id));
                if (changedBinding && p.targetId) await this.prepareProject(p,authorize);
                persist();
            });
            else persist();
            notifyProjectMembers(this.store,user,p,previousMembers);
            json(res, 200, p.taskModelPool ? personalProjectModels(this.catalog,user,p) : p);
            return;
        }

        if (knowledgeSearch) {
            const project = this.store.projectFor(user, key), input = await body(req);
            const query = str(input.query, 'Ricerca', 12000);
            const modelKey = user.role === 'viewer' ? undefined : project.routes.embedding;
            const controller = new AbortController();
            res.once('close', () => controller.abort());
            const signal = AbortSignal.any([controller.signal, this.shutdown.signal]);
            const result = await this.knowledge.search(user, project.id, query, {
                signal, limit: integer(input.limit, 8, 1, 24), maxChars: integer(input.maxChars, 6400, 128, 12000),
                ...(modelKey ? { modelKey, embed: this.catalog.embedder(user, modelKey) } : {}),
            });
            res.setHeader('Cache-Control', 'no-store');
            json(res, 200, result);
            return;
        }

        if (segments[1] === 'projects' && segments.length === 6 && segments[3] === 'knowledge' && segments[4] === 'sources' && method === 'GET') {
            const revision = url.searchParams.get('revision');
            const sourceHash = url.searchParams.get('hash') ?? undefined;
            assert(revision === null || /^\d{1,12}$/.test(revision), 400, 'SOURCE', 'Revisione non valida.');
            assert(sourceHash === undefined || /^[a-f0-9]{64}$/.test(sourceHash), 400, 'SOURCE', 'Hash sorgente non valido.');
            const result = this.knowledge.source(user, key, segments[5], { revision: revision === null ? undefined : Number(revision), sourceHash, historical: ['1', 'true'].includes(url.searchParams.get('historical') ?? '') });
            res.setHeader('Cache-Control', 'no-store');
            json(res, 200, result);
            return;
        }

        if (segments[1] === 'projects' && segments[3] === 'reindex' && method === 'POST') {
            const p = this.store.projectFor(user, key);
            assert(p.routes.embedding, 409, 'EMBEDDING', 'Scegli un modello embedding nelle impostazioni del progetto.');
            const force = url.searchParams.get('force') === '1';
            const result = await this.knowledge.reindex(user, p, p.routes.embedding, this.catalog.embedder(user, p.routes.embedding), AbortSignal.timeout(120000), force);
            this.changed(user, p.id);
            json(res, 200, result);
            return;
        }

        const serverConversations = segments.length === 5 && segments[1] === 'workbench' && segments[2] === 'servers' && segments[4] === 'conversations'
            ? decodeURIComponent(segments[3]) : undefined;
        if (serverConversations && method === 'POST') {
            const created = await this.createServerConversation(user,serverConversations,await body(req));
            this.changed(user,created.project.id);
            json(res,201,created);
            return;
        }
        if ((serverConversations || pathname === '/api/conversations') && method === 'GET') {
            const device = url.searchParams.get('device') || undefined;
            const archived = url.searchParams.has('archived');
            if (archived) assert(serverConversations && url.searchParams.get('archived') === '1' && url.searchParams.getAll('archived').length === 1,
                400,'CHAT_ARCHIVE','Seleziona un PC o un server per consultare le conversazioni archiviate.');
            const page = conversationPage(this.store, user, {
                ...(serverConversations ? {
                    projectIds:this.workbench.conversationProjects(user,serverConversations,device,archived),
                    archiveKey:hash(JSON.stringify(archived ? [serverConversations,device,'archived'] : [serverConversations,device])),
                } : {projectId:url.searchParams.get('projectId') ?? undefined}),
                q: url.searchParams.get('q') ?? undefined, scope: url.searchParams.get('scope') ?? undefined, cursor: url.searchParams.get('cursor') ?? undefined,
                limit: integer(url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined, 24, 1, 100)
            });
            const models = page.items.some(c => c.accountSelection === 'same-model' && c.routeId) ? this.catalog.models(user) : [];
            json(res, 200, {...page, items: page.items.map(c => personalConversationModel(this.catalog, c, models))});
            return;
        }
        const editorConversation = pathname === '/api/conversations/editor';
        if ((pathname === '/api/conversations' || editorConversation) && method === 'POST') {
            if (editorConversation) assert(!session && !isGuest,403,'EDITOR_ACCESS','Usa la finestra locale di VS Code.');
            const b = await body(req), project = this.store.projectFor(user, str(b.projectId, 'Progetto'));
            if (project.serverConversationHome && project.serverId) this.workbench.assertDestination(user,project.serverId,project.targetId,project.serverDirectory?.path,false);
            const conversation = this.store.transaction(() => {
                const folder = editorConversation ? this.editorWorkspaces.selectFolder(user,project,b) : undefined;
                return this.createConversation(user,project,b,undefined,folder);
            });
            if (b.visibility !== 'project') this.changed(user,project.id);
            json(res,201,conversation);
            return;
        }


        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'editor-folder' && method === 'PATCH') {
            assert(!session && !isGuest,403,'EDITOR_ACCESS','Usa la finestra locale di VS Code.');
            const input = await body(req);
            checkTurnDestination(this.store,user,key,input.expectedWorkspace);
            const conversation = this.store.own<Conversation>(user,'conversation',key);
            assert(!Array.from(this.orchestrator.active.values()).some(activity => activity.run.conversationId === key),
                409,'RUN_ACTIVE','Attendi la conclusione del turno prima di cambiare cartella.');
            const folder = this.editorWorkspaces.selectFolder(user,this.store.projectFor(user,conversation.projectId),input);
            if (JSON.stringify(folder)!==JSON.stringify(conversation.editorChatFolder)) this.store.revokeChatAccess(key);
            if (folder) conversation.editorChatFolder = folder;
            else delete conversation.editorChatFolder;
            conversation.updatedAt = now();
            this.store.put('conversation',conversation);
            this.changed(user,conversation.projectId);
            json(res,200,conversation);
            return;
        }

        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'visibility' && method === 'PATCH') {
            const input = await body(req);
            assert(Object.keys(input).every(k => k === 'visibility' || k === 'expectedRevision'),400,'VISIBILITY','Campo sconosciuto.');
            const visibility = setConversationVisibility(this.store,user,key,input.visibility,input.expectedRevision);
            json(res,200,{visibility}); return;
        }
        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'window' && method === 'GET') {
            const [limit, duplicate] = url.searchParams.getAll('limit');
            assert(duplicate === undefined && (limit === undefined || /^[1-9]\d?$/.test(limit)),400,'CHAT_LIMIT','Dimensione della pagina non valida.');
            assert(url.searchParams.getAll('before').length <= 1,400,'CURSOR','Cursore dei messaggi non valido.');
            const page = messagePage(this.store,user,key,url.searchParams.get('before'),limit === undefined ? undefined : Number(limit));
            json(res,200,personalConversationModel(this.catalog,page,this.catalog.models(user))); return;
        }
        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'diff-selection' && method === 'POST') {
            json(res,201,createDiffAttachment(this.store,this.knowledge,user,key,await body(req))); return;
        }
        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'branch' && method === 'POST') {
            const input = await body(req);
            const parent = this.store.own<Conversation>(user, 'conversation', key);
            if (input.expectedHistoryRevision !== undefined) {
                assert(Number.isSafeInteger(input.expectedHistoryRevision) && Number(input.expectedHistoryRevision) >= 0, 400, 'INVALID', 'Revisione della conversazione non valida.');
                assert((parent.historyRevision ?? 0) === input.expectedHistoryRevision, 409, 'CONVERSATION_CHANGED', 'La cronologia è cambiata. Riapri la scelta del messaggio di partenza.');
            }
            const messageId = str(input.messageId, 'Messaggio');
            const index = parent.messages.findIndex(message => message.id === messageId);
            assert(index >= 0, 404, 'MESSAGE', 'Messaggio non trovato in questa conversazione.');
            const messages = parent.messages.slice(0, index + 1);
            assert(messages.every(message => message.status !== 'streaming'), 409, 'STREAMING', 'Attendi il completamento del turno prima di creare un ramo.');
            assert(Number(this.store.db.prepare("SELECT count(*) AS n FROM entities WHERE kind='conversation' AND owner=? AND project=?").get(user.id,parent.projectId)?.n) < 250, 413, 'LIMIT', 'Limite conversazioni raggiunto.');
            const createdAt = now();
            const branch: Conversation = { ...parent, id: id('conv'), createdAt, updatedAt: createdAt, messages, historyRevision: undefined,
                automaticTitle: false, title: input.title === undefined ? branchTitle(parent.title) : explicitConversationTitle(input.title),
                branch: { conversationId: parent.id, messageId, messageNumber: index + 1, createdAt } };
            this.store.put('conversation', branch);
            this.changed(user, parent.projectId);
            json(res, 201, readableConversation(this.store,user,branch.id));
            return;
        }

        if ((pathname === '/api/runs' || pathname === '/api/evidence') && method === 'GET') {
            const common = { projectId: url.searchParams.get('projectId') ?? undefined, cursor: url.searchParams.get('cursor') ?? undefined,
                limit: integer(url.searchParams.get('limit') === null ? undefined : Number(url.searchParams.get('limit')), pathname === '/api/runs' ? 50 : 100, 1, pathname === '/api/runs' ? 200 : 1000) };
            json(res, 200, pathname === '/api/runs' ? this.store.listRuns(user, { ...common, conversationId: url.searchParams.get('conversationId') ?? undefined }) : this.store.listEvidence(user, { ...common, runId: url.searchParams.get('runId') ?? undefined }));
            return;
        }
        if (segments[1] === 'evidence' && segments.length === 3 && method === 'GET') {
            const evidence = this.store.require<Evidence & { ownerId: string }>('evidence', key);
            const run = accessibleRun(this.store, user, evidence.runId);
            assert(evidence.projectId === run.projectId, 404, 'NOT_FOUND', 'Evidenza non disponibile.');
            json(res, 200, evidence); return;
        }
        if (segments[1] === 'runs' && segments.length === 3 && method === 'GET') {
            json(res, 200, presentRun(this.store, user, accessibleRun(this.store, user, key))); return;
        }
        if (segments[1] === 'runs' && segments.length === 4 && segments[3] === 'context' && method === 'GET') {
            json(res, 200, this.store.contextManifests(user, key, { includeMessages: url.searchParams.get('includeMessages') === 'true' })); return;
        }
        if (segments[1] === 'runs' && segments.length === 4 && segments[3] === 'dossier' && method === 'GET') {
            const run = accessibleRun(this.store, user, key);
            json(res, 200, { run: presentRun(this.store, user, run), contextManifests: this.store.contextManifests(user, key), evidence: this.store.listEvidence(user, { runId: key, limit: 100 }),
                artifacts: this.store.all<Artifact>('artifact').filter(artifact => artifact.ownerId === run.ownerId && artifact.kind !== 'attachment' && artifact.projectId === run.projectId && artifact.runId === key),
                verification: run.verification ?? null, sourceMessageId: run.sourceMessageId, parentRunId: run.parentRunId }); return;
        }
        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'compact' && method === 'POST') {
            const b = await body(req);
            assert(Number.isSafeInteger(b.expectedRevision) && Number(b.expectedRevision) >= 0, 400, 'CHECKPOINT_REVISION', 'Revisione del contesto non valida.');
            json(res, 200, this.store.compactConversation(user, key, str(b.lastMessageId, 'Ultimo messaggio', 200), Number(b.expectedRevision))); return;
        }
        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'checkpoint') {
            if (method === 'GET') {
                const revision = url.searchParams.get('revision');
                json(res, 200, this.store.conversationCheckpoint(user, key, revision === null ? undefined : Number(revision)) ?? null); return;
            }
            if (method === 'PUT') {
                const b = await body(req);
                assert(Object.keys(b).every(k => ['objective', 'constraints', 'decisions', 'superseded', 'openWork', 'messageIds', 'sourceRefs', 'expectedRevision'].includes(k)), 400, 'CHECKPOINT', 'Campo checkpoint non valido.');
                assert(Number.isSafeInteger(b.expectedRevision) && Number(b.expectedRevision) >= 0, 400, 'CHECKPOINT_REVISION', 'Indica la revisione letta prima di salvare.');
                json(res, 200, this.store.saveConversationCheckpoint(user, key, b as unknown as Parameters<Store['saveConversationCheckpoint']>[2])); return;
            }
        }
        if (segments[1] === 'runs' && segments.length === 4 && segments[3] === 'events' && method === 'GET') {
            const run = accessibleRun(this.store, user, key);
            this.store.projectFor(user, run.projectId);
            const after = Number(url.searchParams.get('after') ?? 0);
            assert(Number.isSafeInteger(after) && after >= 0, 400, 'CURSOR', 'Cursore non valido.');
            const chatFilter = run.ownerId === user.id ? '' : " AND json_extract(data,'$.type') != 'message.delta'";
            const rows = this.store.db.prepare('SELECT id,data FROM events WHERE owner=? AND run=? AND id>?' + chatFilter + ' ORDER BY id LIMIT 201').all(run.ownerId, key, after);
            const events = rows.slice(0, 200).map(row => ({ ...JSON.parse(String(row.data)), id: Number(row.id) }));
            json(res, 200, { events, nextCursor: rows.length > 200 ? events.at(-1)!.id : null });
            return;
        }

        if (segments[1] === 'conversations' && segments.length === 3) {
            if (method === 'GET') {
                const c = readableConversation(this.store,user,key);
                json(res,200,personalConversationModel(this.catalog,c,this.catalog.models(user))); return;
            }
            const input = method === 'PATCH' ? await body(req) : undefined;
            const c = this.store.own<Conversation>(user, 'conversation', key);
            if (input && Object.keys(input).length===1 && 'intelligence' in input) {
                this.store.projectFor(user,c.projectId);
                if (input.intelligence===null) delete c.intelligence;
                else c.intelligence=intelligence(input.intelligence);
                this.store.put('conversation',c);
                this.changed(user,c.projectId);
                json(res,200,{intelligence:c.intelligence ?? null});
                return;
            }
            if (input) {
                assert(Object.keys(input).every(k => k === 'title' || k === 'expectedTitle'), 400, 'INVALID', 'Puoi modificare solo il titolo.');
                const title = explicitConversationTitle(input.title);
                if (input.expectedTitle !== undefined) {
                    const expected = str(input.expectedTitle, 'Titolo precedente', 200, true);
                    assert(c.title === expected || c.title === title, 409, 'TITLE_CONFLICT', 'Il titolo è cambiato in un’altra finestra. Aggiorna la conversazione.');
                }
                if (title !== c.title || c.automaticTitle !== false) {
                    c.title = title;
                    c.automaticTitle = false;
                    c.updatedAt = new Date(Math.max(Date.now(), Date.parse(c.updatedAt) + 1)).toISOString();
                    this.store.put('conversation', c);
                    this.changed(user, c.projectId);
                }
                json(res, 200, readableConversation(this.store,user,c.id));
                return;
            }
            if (method === 'DELETE') {
                assert(!Array.from(this.orchestrator.active.values()).some(activity => activity.run.conversationId === key),
                    409, 'ACTIVE_RUN', 'Una missione sta ancora usando la conversazione.');
                this.store.deleteConversation(user, key);
                this.changed(user, c.projectId);
                json(res, 200, { ok: true });
                return;
            }
        }

        if (segments[1] === 'conversations' && segments[3] === 'deliveries' && method === 'GET') {
            const manifest = threadDeliveries(this.store, user, key);
            if (segments.length === 4) { json(res, 200, manifest); return; }
            assert(segments.length === 5 && segments[4] === 'download', 404, 'NOT_FOUND', 'Download non disponibile.');
            const revision = url.searchParams.get('revision');
            assert(revision === null || revision === manifest.revision, 409, 'DELIVERY_CHANGED', 'La consegna è cambiata. Aggiorna l’elenco prima di scaricare.');
            const zip = deliveryZip(this.knowledge, user, manifest);
            res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="yed1z-${key.slice(-12).replace(/[^a-zA-Z0-9_-]/g, '_')}.zip"`,
                'Content-Length': zip.length, 'ETag': '"' + manifest.revision + '"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
            const stream = Readable.from(zip.chunks, { objectMode: false });
            res.on('close', () => stream.destroy());
            stream.pipe(res);
            return;
        }

        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'deliveries' && method === 'POST') {
            operator(user);
            const input = await body(req);
            const conversation = this.store.own<Conversation>(user, 'conversation', key);
            this.store.projectFor(user, conversation.projectId);
            const requestId = str(input.messageId, 'Messaggio', 120);
            assert(conversation.messages.some(message => message.id === requestId && message.role === 'user'), 404, 'MESSAGE', 'Richiesta non trovata nella conversazione.');
            const ids = textList(input.attachmentIds, 12);
            assert(ids.length > 0, 400, 'DELIVERY', 'Allega almeno un file alla consegna.');
            for (const artifactId of ids) {
                const { artifact } = this.knowledge.artifactBytes(user, artifactId);
                assert(artifact.projectId === conversation.projectId, 400, 'PROJECT', 'Allegato di un altro progetto.');
                assert(canAttach(artifact, conversation.id, conversation.messages), 409, 'ATTACHMENT_SCOPE', 'Allegato di un’altra conversazione.');
                assert(artifact.kind === 'attachment', 400, 'DELIVERY', 'Scegli un file caricato per questa consegna.');
            }
            const previous = conversation.messages.find(message => message.deliveryForMessageId === requestId && message.attachmentIds?.length === ids.length && ids.every(id => message.attachmentIds!.includes(id)));
            if (previous) { json(res, 200, previous); return; }
            const createdAt = now();
            const message: ChatMessage = { id: id('msg'), role: 'assistant', source: 'service', status: 'complete', createdAt,
                text: 'Consegna aggiunta da ' + user.name + '. I file sono disponibili qui sotto.',
                deliveryForMessageId: requestId, attachmentIds: ids };
            conversation.messages.push(message);
            conversation.updatedAt = createdAt;
            this.store.put('conversation', conversation);
            this.changed(user, conversation.projectId);
            json(res, 201, message);
            return;
        }

        if (segments[1] === 'conversations' && segments[3] === 'queue') {
            if (segments.length === 4 && method === 'GET') { json(res, 200, this.followups.read(user, key)); return; }
            if (segments.length === 5 && method === 'GET') { json(res, 200, this.followups.item(user, key, segments[4])); return; }
            if (segments.length === 5 && segments[4] === 'resume' && method === 'POST') {
                this.followups.resume(user, key); json(res, 200, {ok:true}); return;
            }
            if (segments.length === 5 && ['PATCH','DELETE'].includes(method)) {
                this.followups.change(user, key, segments[4], await body(req), method === 'DELETE'); json(res, 200, {ok:true}); return;
            }
        }
        if (segments[1] === 'conversations' && segments.length === 4 && ['messages', 'rewrite'].includes(segments[3]) && method === 'POST') {
            const b = await body(req), editorAuthorized = !session && !isGuest;
            if (segments[3] === 'messages' && b.queue !== undefined) {
                if (b.editorScope != null) {
                    const conversation = this.store.own<Conversation>(user,'conversation',key);
                    const project = this.store.projectFor(user,conversation.projectId);
                    const proof = object(b.editorScope);
                    if (proof.key !== undefined || proof.sessionId !== undefined) {
                        assert(editorAuthorized,403,'EDITOR_ACCESS','Invia il lavoro dalla finestra di VS Code collegata.');
                        b.editorScope = this.editorWorkspaces.launch(user, project, proof,conversation.editorChatFolder).proof;
                    } else b.editorScope = editorProposal(proof);
                }
                json(res, 202, this.followups.enqueue(user, key, b, !!session)); return;
            }
            const disconnected = new AbortController();
            const onClose = () => disconnected.abort();
            res.once('close', onClose);
            try {
                const signal = AbortSignal.any([disconnected.signal, this.shutdown.signal]);
                if (!res.destroyed) json(res, 202, await admitMessage(this, user, key, b, {editorAuthorized, fromBrowser:!!session, rewrite:segments[3] === 'rewrite', signal}));
            } finally { res.removeListener('close', onClose); }
            return;
        }

        if (segments[1] === 'runs' && segments.length === 4 && method === 'POST') {
            const action = segments[3];
            if (['pause', 'resume', 'cancel'].includes(action)) {
                const b = hasJsonBody(req) ? await body(req) : {};
                const run=accessibleRun(this.store, user, key, 'steer');
                assertRunRevision(run, user, b.expectedUpdatedAt);
                if (b.routeId!==undefined) assert(action==='resume' && run.mode==='chat',400,'ROUTING','Il cambio di modello è disponibile alla ripresa della chat.');
                if(action==='resume' && run.mode==='chat') {
                    assert(typeof b.expectedUpdatedAt==='string',409,'RUN_CHANGED','Aggiorna la chat prima di riprendere il turno.');
                    const permissions=b.permissions===undefined ? {} : object(b.permissions);
                    for(const name of ['write','commands']) assert(permissions[name]===undefined || typeof permissions[name]==='boolean',400,'INVALID','Permesso non valido.');
                    const editorProof=b.editorScope==null ? undefined : object(b.editorScope);
                    if(editorProof || run.spec?.editorWorkspace?.sessionId)
                        assert(!session && !isGuest,403,'EDITOR_ACCESS','Riprendi dalla finestra di VS Code collegata.');
                    if(editorProof) assert(b.editorConversationId===run.conversationId,409,'CONVERSATION_CHANGED','Riapri la conversazione da riprendere.');
                    const routeId=b.routeId===undefined ? undefined : str(b.routeId,'Modello');
                    json(res,200,this.orchestrator.control(user,key,'resume',undefined,undefined,{permissions,editorProof,routeId,fullAccessGrantId:b.fullAccessGrantId}));
                    return;
                }
                json(res, 200, this.orchestrator.control(user, key, action as 'pause' | 'resume' | 'cancel'));
                return;
            }
            if (action === 'steer') {
                const b = await body(req);
                const run = accessibleRun(this.store, user, key, 'steer');
                assertRunRevision(run, user, b.expectedUpdatedAt);
                const attachments = b.attachmentIds === undefined ? [] : textList(b.attachmentIds, 12);
                assert(!attachments.length || run.ownerId === user.id, 400, 'SHARED_ATTACHMENT', 'Pubblica il documento nella conoscenza condivisa prima di richiamarlo nello steering di una missione altrui.');
                json(res, 200, this.orchestrator.control(user, key, 'pause', str(b.text, 'Istruzione', 12000), attachments));
                return;
            }
            if (action === 'release') {
                const b = (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) ? await body(req) : {};
                assertRunRevision(accessibleRun(this.store, user, key, 'release'), user, b.expectedUpdatedAt);
                const digest = b.verificationDigest === undefined ? undefined : str(b.verificationDigest, 'Digest di verifica', 64);
                assert(!digest || /^[0-9a-f]{64}$/u.test(digest), 400, 'INVALID', 'Digest di verifica non valido.');
                json(res, 202, await this.orchestrator.release(user, key, digest));
                return;
            }
            if (action === 'reconcile') {
                const b = await body(req);
                const outcome = b.outcome;
                assert(outcome === 'applied' || outcome === 'not_applied' || outcome === 'rolled_back', 400, 'INVALID', 'Esito di riconciliazione non valido.');
                json(res, 200, await this.orchestrator.reconcile(user, key, str(b.operationId, 'Operazione', 120), outcome, str(b.note, 'Evidenza osservata', 12000), b.executorStopped === true));
                return;
            }
            if (action === 'promote') {
                const b = await body(req);
                const digest = str(b.verificationDigest, 'Digest di verifica', 64);
                assert(/^[0-9a-f]{64}$/u.test(digest), 400, 'INVALID', 'Digest di verifica non valido.');
                json(res, 200, await this.orchestrator.manageWorktree(user, key, 'promote', digest));
                return;
            }
            if (action === 'cleanup') {
                json(res, 200, await this.orchestrator.manageWorktree(user, key, 'cleanup'));
                return;
            }
        }

        if (segments[1] === 'tasks' && segments[3] === 'route' && method === 'POST') {
            const b = await body(req);
            const run = this.store.all<Run>('run').find(item => item.tasks.some(task => task.id === key));
            assert(run, 404, 'NOT_FOUND', 'Agente non trovato.');
            assertRunRevision(accessibleRun(this.store, user, run.id, 'steer'), user, b.expectedUpdatedAt);
            json(res, 200, this.orchestrator.setTaskRoute(user, key, str(b.routeId, 'Modello'), b.accountSelection as 'same-model' | undefined));
            return;
        }

        if (segments[1] === 'tasks' && segments.length === 4 && method === 'POST' && ['pause', 'resume', 'cancel', 'steer'].includes(segments[3])) {
            const b = await body(req);
            const run = this.store.all<Run>('run').find(item => item.tasks.some(task => task.id === key));
            assert(run, 404, 'NOT_FOUND', 'Agente non trovato.');
            assertRunRevision(accessibleRun(this.store, user, run.id, 'steer'), user, b.expectedUpdatedAt);
            json(res, 200, this.orchestrator.controlTask(user, key, segments[3] as 'pause' | 'resume' | 'cancel' | 'steer', segments[3] === 'steer' ? str(b.text, 'Istruzione agente', 12000) : undefined));
            return;
        }

        if (segments[1] === 'approvals' && segments.length === 3 && method === 'POST') {
            const b = await body(req);
            assert(typeof b.approved === 'boolean', 400, 'INVALID', 'Decisione richiesta.');
            json(res, 200, this.orchestrator.decide(user, key, b.approved));
            this.changed(user);
            return;
        }

        if (await connectionRoutes({
            config: this.config, store: this.store, catalog: this.catalog, connections: this.connections,
            shutdown: this.shutdown.signal, complete: request => this.orchestrator.completion(request),
            changed: (actor, projectId) => this.changed(actor, projectId),
            catalogChanged: account => this.catalogChanged(account),
            authenticate: () => this.user(req).user
        }, req, res, user, url)) return;

        if (pathname === '/api/artifacts' && method === 'POST') {
            const b = await body(req);
            const projectId = str(b.projectId, 'Progetto'), name = str(b.name, 'Nome', 200);
            assert(b.encoding === undefined || b.encoding === 'base64', 400, 'ATTACHMENT_ENCODING', 'Codifica dell’allegato non supportata.');
            const origin = uploadOrigin(b);
            let a: Artifact;
            if (b.encoding === 'base64') {
                this.store.projectFor(user, projectId);
                const upload = await binaryAttachment(name, b.content);
                const current = this.guestOrUser(req);
                assert(current.user.id === user.id && current.user.role === user.role && current.isGuest === isGuest, 401, 'UNAUTHORIZED', 'Sessione cambiata durante il caricamento.');
                a = this.knowledge.addBinaryArtifact(current.user, projectId, name, upload, origin);
            } else {
                assert(!binaryAttachmentMime(name), 415, 'ATTACHMENT_ENCODING', 'Carica il file originale per questo formato.');
                a = this.knowledge.addArtifact(user, projectId, name, str(b.content, 'Contenuto', MAX_TEXT_ATTACHMENT_BYTES, true), 'attachment', undefined, origin);
            }
            this.changed(user, a.projectId);
            if (a.attachmentScope === 'project' && (!a.encoding || a.textAvailability === 'extracted')) this.indexLocalSources(user, a.projectId);
            json(res, 201, a);
            return;
        }

        if (segments[1] === 'artifacts' && segments.length === 4 && segments[3] === 'text' && method === 'GET') {
            const { artifact, content } = this.knowledge.artifact(user, key);
            assert(artifact.kind === 'attachment' && artifact.textAvailability === 'extracted' &&
                (artifact.mime === ATTACHMENT_BINARY_MIME.pdf || artifact.mime === ATTACHMENT_BINARY_MIME.docx),
                415, 'ATTACHMENT_TEXT', 'Testo estratto non disponibile per questo allegato.');
            // Older gateways returned the original base64 payload for unknown suffixes.
            json(res, 200, { ...artifact, representation: 'extracted', content });
            return;
        }

        if (segments[1] === 'artifacts' && method === 'GET' &&
            (segments.length === 3 || (segments.length === 4 && segments[3] === 'download'))) {
            const { artifact, bytes } = this.knowledge.artifactBytes(user, key);
            if (segments[3] === 'download') {
                res.writeHead(200, { 'Content-Type': artifact.mime, 'Content-Length': bytes.length, 'Content-Disposition': `attachment; filename="${artifact.name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
                res.end(bytes);
            } else {
                json(res, 200, { ...artifact, content: bytes.toString(artifact.encoding ?? 'utf8') });
            }
            return;
        }

        if (segments[1] === 'artifacts' && segments.length === 3 && method === 'DELETE') {
            const active = this.store.all<Run>('run').some(r => r.ownerId === user.id && !closed.has(r.status));
            assert(!active, 409, 'ACTIVE_RUN', 'Concludi i task aperti prima di eliminare allegati.');
            this.knowledge.removeArtifact(user, key);
            this.changed(user);
            json(res, 200, { ok: true });
            return;
        }

        if (pathname === '/api/memories' && method === 'POST') {
            const b = await body(req);
            const sources = b.sourceIds === undefined ? [] : textList(b.sourceIds, 32);
            const m = this.knowledge.addMemory(user, str(b.projectId, 'Progetto'), { title: str(b.title, 'Titolo', 200), content: str(b.content, 'Contenuto', 100000), kind: b.kind as Memory['kind'], scope: b.scope as Memory['scope'] | undefined, sourceIds: sources });
            this.changed(user, m.projectId);
            json(res, 201, m);
            return;
        }

        if (pathname === '/api/memories/search' && method === 'POST') {
            const b = await body(req), project = this.store.projectFor(user, str(b.projectId, 'Progetto')), query = str(b.query, 'Ricerca', 12000);
            const options = project.routes.embedding ? { embed: this.catalog.embedder(user, project.routes.embedding), modelKey: project.routes.embedding, signal: this.shutdown.signal } : {};
            const found = await this.knowledge.retrieve(user, project.id, query, options);
            const visible = new Map(this.knowledge.visibleMemory(user, project.id).map(m => [m.id, m]));
            const seen = new Set<string>();
            json(res, 200, { results: found.flatMap(r => {
                if (seen.has(r.id) || !visible.has(r.id)) return [];
                seen.add(r.id);
                return [{ memory: visible.get(r.id), score: r.score, method: r.method, citation: r.citation }];
            }) });
            return;
        }

        if (segments[1] === 'memories' && segments.length === 3 && method === 'PATCH') {
            const b = await body(req);
            const previous = this.store.get<Memory>('memory', key);
            const m = this.knowledge.updateMemory(user, key, b);
            if(m.status==='approved') this.indexLocalSources(user,m.projectId);
            this.changed(user, m.projectId);
            if ((previous?.scope === 'project' && previous.status === 'approved') || (m.scope === 'project' && m.status === 'approved')) this.changedSharedMemory(user, m.projectId);
            json(res, 200, m);
            return;
        }

        if (segments[1] === 'memories' && segments.length === 3 && method === 'DELETE') {
            const previous = this.store.get<Memory>('memory', key);
            this.knowledge.forget(user, key);
            this.changed(user);
            if (previous?.scope === 'project' && previous.status === 'approved') this.changedSharedMemory(user, previous.projectId);
            json(res, 200, { ok: true });
            return;
        }

        if (pathname === '/api/telemetry/refresh' && method === 'POST') {
            json(res, 200, { telemetry: (await this.catalog.refresh(this.shutdown.signal)).filter(value=>this.workbench.canBrowseNode(user,value.nodeId)) });
            return;
        }

        if (pathname === '/api/users') {
            assert(user.role === 'admin', 403, 'FORBIDDEN', 'Ruolo amministratore richiesto.');
            if (method === 'GET') {
                json(res, 200, { users: this.store.all<User>('user') });
                return;
            }
            if (method === 'POST') {
                const b = await body(req);
                assert(['admin', 'operator', 'member', 'viewer'].includes(String(b.role)), 400, 'ROLE', 'Ruolo non valido.');
                json(res, 201, this.store.createUser(str(b.name, 'Nome', 120), b.role as Role));
                return;
            }
        }

        throw new AppError(404, 'NOT_FOUND', 'Endpoint non trovato.');
    }

    configureProject(user: User, p: Project, b: Record<string, unknown>): void {
        if (b.name !== undefined)
            p.name = str(b.name, 'Nome', 120);
        if (b.description !== undefined)
            p.description = str(b.description, 'Descrizione', 12000, true);
        if (b.memberIds !== undefined) replaceProjectMembers(this.store,user,p,b.memberIds,b.expectedMemberIds);
        if (b.routing !== undefined) p.routing = routingPreferences(user, this.catalog, b.routing);
        if (b.routes !== undefined) {
            const routes = object(b.routes);
            for (const key of ['primary', 'coder', 'reviewer', 'researcher', 'embedding'] as const)
                if (routes[key] !== undefined) {
                    if (routes[key] === '') {
                        delete p.routes[key];
                        continue;
                    }
                    const routeId = str(routes[key], 'Modello');
                    validateModelSelection(this.catalog, user, routeId, key === 'embedding' ? undefined : p.routing?.accountSelection, key === 'primary');
                    p.routes[key] = routeId;
                }
        }
        if (b.targetId !== undefined || b.workspace !== undefined || b.workspaceIsolation !== undefined || b.verifyRecipeIds !== undefined || b.deploymentRecipeId !== undefined) {
            operator(user);
            if (b.targetId !== undefined)
                p.targetId = b.targetId ? str(b.targetId, 'Target') : undefined;
            const target = this.config.targets.find(t => t.id === p.targetId);
            assert(target || !p.targetId, 400, 'TARGET', 'Target sconosciuto.');
            if (b.workspace !== undefined) {
                const workspace = str(b.workspace, 'Workspace', 2000, true) || '.';
                assert(!path.isAbsolute(workspace) && !workspace.split(/[\\/]/).includes('..') && !workspace.includes('\0'), 400, 'WORKSPACE', 'Workspace relativo al target richiesto.');
                p.workspace = workspace;
            }
            if (b.workspaceIsolation !== undefined) {
                assert(b.workspaceIsolation === 'git-worktree' || b.workspaceIsolation === 'shared', 400, 'INVALID', 'Modalità workspace non valida.');
                p.workspaceIsolation = b.workspaceIsolation;
            }
            assert(p.workspaceIsolation !== 'git-worktree' || target, 400, 'WORKTREE_TARGET', 'Scegli un target Git per i worktree gestiti.');
            if (b.verifyRecipeIds !== undefined) {
                p.verifyRecipeIds = textList(b.verifyRecipeIds);
                assert(p.verifyRecipeIds.every(key => target?.commands.some(c => c.id === key && c.verification === true)), 400, 'VERIFY', 'Ricetta di verifica non valida o non marcata verification:true.');
            }
            if (b.deploymentRecipeId !== undefined) {
                p.deploymentRecipeId = b.deploymentRecipeId ? str(b.deploymentRecipeId, 'Rilascio') : undefined;
                assert(!p.deploymentRecipeId || target?.deployments?.some(d => d.id === p.deploymentRecipeId), 400, 'DEPLOY', 'Ricetta rilascio sconosciuta.');
            }
        }
        if (b.releaseProfile !== undefined) {
            operator(user);
            p.releaseProfile=releaseProfile(this.store,user,p,b.releaseProfile);
        }
        if (p.releaseProfile) assert(p.workspaceIsolation==='git-worktree' && p.verifyRecipeIds.length>0,400,'RC_PROFILE',
            'Per una RC scegli il worktree Git e almeno una ricetta di integrazione.');
        if (b.teamModelGuidance !== undefined) {
            operator(user);
            assert(typeof b.teamModelGuidance === 'boolean', 400, 'MODEL_GUIDANCE', 'Preferenza del team non valida.');
            p.teamModelGuidance = b.teamModelGuidance;
        }
        if (b.taskModelPool !== undefined) {
            operator(user);
            p.taskModelPool = configureTaskModelPool(this.catalog,user,p,b.taskModelPool);
        }
    }

    async prepareProject(project: Project, authorize?:()=>void): Promise<void> {
        if (!project.targetId) return;
        const target = this.config.targets.find(t => t.id === project.targetId);
        assert(target, 400, 'TARGET', 'Target sconosciuto.');
        const signal = AbortSignal.timeout(30_000);
        const release = await acquireWorkspace(target, project.workspace, signal);
        try {
            authorize?.();
            const result = await execute({ target, workspace: project.workspace, operation: { kind: 'prepare' }, assertWritable: async () => {authorize?.();await this.orchestrator.assertWorkspaceWritable(project);authorize?.();}, signal, approve: async () => {authorize?.();return true;} });
            assert(result.ok, 409, 'WORKSPACE', 'Impossibile preparare il workspace: ' + result.output);
        } finally {
            release();
        }
    }

    events(req: IncomingMessage, res: ServerResponse, user: User, after: number): void {
        openEventStream({store: this.store, streams: this.streams, authenticate: () => this.guestOrUser(req).user}, req, res, user, after);
    }

    static(pathname: string, method: string, res: ServerResponse): void {
        assert(method === 'GET' || method === 'HEAD', 405, 'METHOD', 'Metodo non consentito.');
        const pages: Record<string, string> = {
            '/': '../classic/index.html',
            '/index.html': '../classic/index.html',
            '/cockpit/classic': '../classic/index.html',
            '/cockpit': 'cockpit.html',
            '/control': 'index.html',
            '/control/': 'index.html',
            '/control/index.html': 'index.html'
        };
        const page = pages[pathname];
        if (page) {
            const target = path.resolve(this.staticDir, page);
            assert(existsSync(target), 503, 'BUILD', 'Interfaccia non compilata: esegui npm run build.');
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': page === '../classic/index.html' ? historicCsp : webCsp
            });
            res.end(method === 'HEAD' ? undefined : readFileSync(target));
            return;
        }

        // Control Room Web Assets
        const files: Record<string, [string, string]> = {
            '/static/style.css': ['../classic/style.css', 'text/css; charset=utf-8'],
            '/static/hud.js': ['../classic/hud.js', 'text/javascript; charset=utf-8'],
            '/static/app.js': ['../classic/app.js', 'text/javascript; charset=utf-8'],
            '/static/assets/strix_halo_dual_cluster.jpg': ['../classic/assets/strix_halo_dual_cluster.jpg', 'image/jpeg'],
            '/static/assets/strix_halo_die_schematic.jpg': ['../classic/assets/strix_halo_die_schematic.jpg', 'image/jpeg'],
            '/examples/vscode-local-models.json': ['../vscode-local-models.json', 'application/json; charset=utf-8'],
            '/assets/cockpit.js': ['cockpit.js', 'text/javascript; charset=utf-8'],
            '/assets/cockpit.css': ['cockpit.css', 'text/css; charset=utf-8'],
            '/assets/app.js': ['app.js', 'text/javascript; charset=utf-8'],
            '/assets/style.css': ['style.css', 'text/css; charset=utf-8'],
            '/assets/logo.png': ['logo.png', 'image/png'],
            '/assets/guide-project-developers.webp': ['guide-project-developers.webp', 'image/webp'],
            '/assets/guide-team-journey.webp': ['guide-team-journey.webp', 'image/webp'],
            '/assets/guide-team-profile-rc6.png': ['guide-team-profile-rc6.png', 'image/png'],
            '/assets/guide-mission-access-rc6.png': ['guide-mission-access-rc6.png', 'image/png'],
            '/assets/guide-task-discussion-rc6.png': ['guide-task-discussion-rc6.png', 'image/png'],
            '/assets/guide-server-folders-rc6.png': ['guide-server-folders-rc6.png', 'image/png'],
            '/assets/guide-connections.webp': ['guide-connections.webp', 'image/webp'],
            '/assets/guide-workspace.webp': ['guide-workspace.webp', 'image/webp'],
            '/assets/guide-agents.webp': ['guide-agents.webp', 'image/webp'],
            '/assets/guide-journey.webp': ['guide-journey.webp', 'image/webp'],
            '/assets/favicon.svg': ['favicon.svg', 'image/svg+xml']
        };
        const file = files[pathname];
        if (file) {
            const target = path.join(this.staticDir, file[0]);
            assert(existsSync(target), 503, 'BUILD', 'Interfaccia non compilata: esegui npm run build.');
            res.writeHead(200, {
                'Content-Type': file[1],
                'Cache-Control': 'no-cache',
                'X-Content-Type-Options': 'nosniff',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': webCsp
            });
            res.end(method === 'HEAD' ? undefined : readFileSync(target));
            return;
        }

        throw new AppError(404, 'NOT_FOUND', 'Risorsa non trovata.');
    }

    async apiFacade(req: IncomingMessage, res: ServerResponse, user: User, pathname: string, defaultChatModel?: string): Promise<void> {
        return apiFacade({
            config: this.config, store: this.store, catalog: this.catalog, shutdown: this.shutdown.signal, ingress:this.ingress,
            complete: request => this.orchestrator.completion(request),
            trackInFlight: delta => { this.inFlightCount = Math.max(0, this.inFlightCount + delta); },
            authenticate: () => {
                const current = inferenceIdentity(this.store,inferenceKey(req));
                assert(current && current.id === user.id, 401, 'UNAUTHORIZED', 'La credenziale è stata revocata. Accedi di nuovo.');
                return current;
            }
        }, req, res, user, pathname, defaultChatModel);
    }

    broadcastTelemetry(): void {
        if (!this.streams.size) return;
        const router = new RouteRouter(this.catalog), telemetry = [...this.catalog.telemetry.values()];
        const loads = this.catalog.loadMonitor.snapshot(this.config.providers);
        for (const user of this.store.all<User>('user')) {
            if (!this.streams.has(user.id)) continue;
            const allowed = new Set(this.catalog.accounts(user).map(a => a.providerId));
            this.store.events.emit('event', { id: 0, ownerId: user.id, type: 'telemetry', data: {
                telemetry:telemetry.filter(value=>this.workbench.canBrowseNode(user,value.nodeId)), resourceUsage: this.scheduler.snapshot(), routeAvailability: router.availability(user,{accessUse:'orchestration',isolatedMission:true}),
                providerLoads: loads.filter(p => allowed.has(p.providerId))
            }, createdAt: now() });
        }
        if (this.config.publicDashboard !== false && this.streams.has('guest')) this.store.events.emit('event', { id: 0, ownerId: 'guest', type: 'telemetry', data: { telemetry: publicTelemetry(telemetry.filter(value=>this.workbench.canBrowseNode(guestUser,value.nodeId))), resourceUsage: this.scheduler.snapshot() }, createdAt: now() });
    }

    broadcastRouting(): void {
        if (!this.streams.size) return;
        const router = new RouteRouter(this.catalog), resourceUsage = this.scheduler.snapshot();
        const loads = this.catalog.loadMonitor.snapshot(this.config.providers);
        for (const user of this.store.all<User>('user')) {
            if (!this.streams.has(user.id)) continue;
            const allowed = new Set(this.catalog.accounts(user).map(a => a.providerId));
            this.store.events.emit('event', { id: 0, ownerId: user.id, type: 'routing.updated', data: {
                resourceUsage, routeAvailability: router.availability(user,{accessUse:'orchestration',isolatedMission:true}), providerLoads: loads.filter(p => allowed.has(p.providerId))
            }, createdAt: now() });
        }
        if (this.config.publicDashboard !== false && this.streams.has('guest')) this.store.events.emit('event', { id: 0, ownerId: 'guest', type: 'routing.updated', data: { resourceUsage }, createdAt: now() });
    }

    async listen(): Promise<number> {
        const bind = (server: Server, port: number) => new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(port, this.config.bind, () => {
                server.off('error', reject);
                resolve();
            });
        });
        try {
            await bind(this.server, this.config.port);
            if (this.inferenceServer) await bind(this.inferenceServer, this.config.inferenceListener!.port);
        } catch (error) {
            await this.closeHttpServers();
            throw error;
        }
        recoverDelegations(this.store);
        this.media?.recover();
        this.acceptingRequests = true;
        void this.orchestrator.checkInterruptedOperations(this.store.all<Run>('run'));
        this.orchestrator.resumeBackgroundMissions();
        void this.refreshEngines();
        this.timer = setInterval(() => {
            void this.refreshEngines();
            void this.catalog.refresh(this.shutdown.signal).then(() => this.broadcastTelemetry()).catch(() => {});
        }, this.config.telemetryIntervalMs);
        this.timer.unref();
        void this.catalog.refresh(this.shutdown.signal).then(() => this.broadcastTelemetry()).catch(() => {});
        const hasLoadProbes = this.config.providers.some(p => p.loadProbe);
        if (hasLoadProbes) {
            await this.catalog.loadMonitor.refresh(this.config.providers, this.shutdown.signal);
        }
        // A restart or a broken socket may lose the POST response before
        // the bridge commits its stop receipt. Never send another activation.
        let nextReceiptRead = 0;
        this.loadTimer = setInterval(() => {
            if (hasLoadProbes && performance.now() >= nextReceiptRead) {
                nextReceiptRead = performance.now() + 30_000;
                const pending = lifecycleJournal(this.store).list().find(op=>op.state==='uncertain' &&
                    op.providerId==='strix-nixlab1214' && op.action!=='stop' && op.nodeGeneration);
                if (pending) void recoverStoppedStartup(this.catalog,pending.id,this.shutdown.signal).catch(()=>{});
            }
            this.broadcastRouting();
            this.orchestrator.resumeBackgroundMissions();
            if (hasLoadProbes) void this.catalog.loadMonitor.refresh(this.config.providers, this.shutdown.signal).catch(() => {});
        }, 2000);
        this.loadTimer.unref();
        this.catalogTimer = setInterval(() => {
            if (this.catalogRefresh) return;
            this.catalogRefresh = this.catalog.refreshDueAccount(AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(45_000)]))
                .then(account => { if (account && !this.shutdown.signal.aborted) this.catalogChanged(account); })
                .catch(() => {}).finally(() => { this.catalogRefresh = undefined; });
        }, 15_000);
        this.catalogTimer.unref();


        return (this.server.address() as { port: number }).port;
    }

    private async closeHttpServers(): Promise<void> {
        const servers = this.inferenceServer ? [this.server, this.inferenceServer] : [this.server];
        await Promise.all(servers.filter(server => server.listening).map(server =>
            new Promise<void>(resolve => server.close(() => resolve()))));
    }

    async close(): Promise<void> {
        this.acceptingRequests = false;
        this.ingress.cancelUploads();
        clearInterval(this.timer);
        if (this.loadTimer) clearInterval(this.loadTimer);
        if (this.catalogTimer) clearInterval(this.catalogTimer);
        this.shutdown.abort();
        this.orchestrator.inspectionShutdown.abort();
        await stopDelegations(this.store);
        await this.catalogRefresh;
        await Promise.allSettled(this.engineSwitches);
        await Promise.allSettled([...this.indexing.values()].map(job=>job.done));
        for (const set of this.streams.values())
            for (const stream of set)
                stream.end();
        await this.terminals.close();
        await this.followups.close();
        await this.media?.close();
        await this.orchestrator.close();
        await this.closeHttpServers();
        this.store.close();
    }
}

async function main(): Promise<void> {
    const directory = path.resolve(process.env.YED1Z_STATE_DIR ?? 'state'), file = process.env.YED1Z_CONFIG ?? path.join(directory, 'config.json');
    assert(existsSync(file), 500, 'SETUP', 'Esegui prima node dist/cli.mjs init.');
    const bundled = process.argv[1]?.endsWith('.mjs'), runtime = path.dirname(realpathSync(process.argv[1]!));
    const staticDir=path.resolve(process.env.YED1Z_WEB_DIR ?? (bundled ? path.join(runtime,'web') : 'dist/web'));
    const digest=bundled ? verifyRuntime(runtime,VERSION,process.env.YED1Z_EXPECTED_RUNTIME) : undefined;
    if (process.env.YED1Z_EXPECTED_RUNTIME) assert(digest && realpathSync(staticDir)===realpathSync(path.join(runtime,'web')),500,'SETUP','Il client web deve appartenere al runtime approvato.');
    const mediaFile=process.env.YED1Z_MEDIA_REGISTRY;
    if(mediaFile&&!mediaConfigured)process.stderr.write('[yed1z] Remote media disabled. Check YED1Z_MEDIA_HOST and YED1Z_MEDIA_DIR.\n');
    let finishing:Finishing|undefined;
    if(mediaFile&&process.env.YED1Z_STUDIO_CPU==='1'){
        try{finishing=installedFinishing(runtime,process.env.YED1Z_SHOT_BIN,process.env.YED1Z_SHOT_DEPTH_DIR,process.env.YED1Z_STUDIO_CPU_USERS);}
        catch{process.stderr.write('[yed1z] Studio disabled. Check YED1Z_STUDIO_CPU_USERS, worker assets, hashes and permissions.\n');}
    }
    const app = new Application({ directory, config: loadConfig(file), staticDir,
        ...(mediaFile && {media:{registry:installedMedia(mediaFile),finishing}}) });
    if (digest && realpathSync(staticDir)===realpathSync(path.join(runtime,'web'))) app.runtimeDigest=digest;
    assert(app.store.all<User>('user').length, 500, 'SETUP', 'Nessun utente: esegui setup.');
    const port = await app.listen().catch(async error => {
        await app.close();
        throw error;
    });
    process.stdout.write(`yed1z ${VERSION} · http://${app.config.bind}:${port}\n`);
    let closing = false;
    const close = () => { if (closing) return; closing = true; void app.close().then(() => process.exit(0)); };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
    main().catch(error => { process.stderr.write(safeError(error) + '\n'); process.exitCode = 1; });
