import { verifyRuntime } from './runtime-identity.ts';
import { archiveIndex, legacyChats, messagePage } from './chat-archive.ts';
import { candidates, publishModule, releaseProfile } from './release-candidates.ts';
import { developerCandidates, editProjectDevelopers, notifyProjectMembers, projectDevelopers, replaceProjectMembers } from './project-developers.ts';
import { configureTaskModelPool } from './task-model-pool.ts';
import { accountsForModel, personalConversationModel, personalProjectModels, validateModelSelection } from './model-accounts.ts';
import { Readable } from 'node:stream';
import { deliveryZip, threadDeliveries } from './thread-deliveries.ts';
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pendingDeliveries, acknowledgeDelivery } from './delivery-notices.ts';
import { addJourneyNote, continueJourney, journeyDetail, journeyNotes, journeyStreamEvent, listJourney, removeJourneyNote, shareJourney } from './project-journey.ts';
import { assertDisjointWorkspace, assertWorkspaceRebindable, bindProjectWorkspace, describeWorkspace, visibleWorkspaces } from './project-workspaces.ts';
import type { Account, Artifact, Bootstrap, ChatMessage, Conversation, Evidence, Memory, ModelRoute, Project, Provider, Role, Run, RunEvent, User } from './contracts.ts';
import { defaultConfig, loadConfig, type Config, routeResources } from './config.ts';
import { Store } from './store.ts';
import { Scheduler } from './scheduler.ts';
import { Catalog } from './catalog.ts';
import { Knowledge } from './knowledge.ts';
import { Connections } from './connections.ts';
import { SessionState } from './session-state.ts';
import { ConnectionHealth } from './connection-health.ts';
import type { ConnectionInput } from './connection-types.ts';
import { routingInput, routingPreferences } from './request-policy.ts';
import { aliasRoutes, historicalOutputBudget, isLegacyModelName, legacyCatalogEntries, matchApiModel } from './model-aliases.ts';
import { chatMessages, chatTools, generationOptions } from './chat-wire.ts';
import { accountUsage } from './usage.ts';
import { DashboardUsage } from './dashboard-usage.ts';
import { SpeculativeTelemetry } from './speculative-telemetry.ts';
import { LARGE_WINDOW_TOKENS, STANDARD_MESSAGE_CHARS } from './message-limits.ts';
import { fromResponses, ResponsesOutput } from './responses-facade.ts';
import { compatibleModelProfile, RouteRouter } from './routing.ts';
import { validateRouteCostEstimate } from './route-cost.ts';
import { publicBootstrap, publicTelemetry, guestUser } from './public-dashboard.ts';
import type { RoutingPreferences, RequestedMode } from './contracts.ts';
import { updateAccountRoutingPolicy } from './account-routing-settings.ts';
import { SshInspector } from './ssh-inspection.ts';
import { WorkspaceGit } from './workspace-git.ts';
import { Orchestrator, type Completion } from './orchestrator.ts';
import { lifecycleJournal, reconcileLifecycleOperation, stopLifecycleOperation } from './lifecycle-journal.ts';
import { observedEngineStatus } from './adapters/lifecycle.ts';
import type { InferenceRequest, InferenceResult } from './adapters/types.ts';
import { acquireWorkspace, execute } from './execution/index.ts';
import { AppError, assert, endpoint, id, integer, now, object, safeError, str, textList } from './util.ts';

const VERSION = '1.0.0-rc.4';
const webCsp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const historicCsp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const closed = new Set(['succeeded', 'failed', 'cancelled']);

function json(res: ServerResponse, status: number, data: unknown): void {
    if (res.writableEnded) return;
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    res.end(JSON.stringify(data));
}

// Gufo's vision prompt builder asserts that the cached shared prefix ends on a
// token boundary. The failure is deterministic for a payload, so the facade
// detects it and degrades the retry to text instead of failing the turn.
function isPrefixBoundaryFailure(error: unknown): boolean {
    return safeError(error).includes("stable prefix is not a token boundary");
}

function sendHttpError(res: ServerResponse, error: unknown, inference = false): void {
    if (res.headersSent) {
        res.end();
        return;
    }
    const status = error instanceof AppError ? error.status : 500;
    const code = error instanceof AppError ? error.code : 'INTERNAL';
    const message = error instanceof AppError ? error.message : 'Errore interno. Controlla la configurazione e i log locali.';
    if (inference) {
        const types: Record<number, string> = {401: 'authentication_error', 403: 'permission_error', 429: 'rate_limit_error'};
        const type = types[status] ?? (status >= 500 ? 'server_error' : 'invalid_request_error');
        const apiCode = status === 401 ? 'unauthorized' : status === 429 ? 'rate_limit_exceeded' : code;
        json(res, status, {error: {message, type, code: apiCode}, code, message});
    } else json(res, status, {error: message, code});
    if (!(error instanceof AppError)) process.stderr.write('[yed1z] ' + safeError(error) + '\n');
}

const MAX_HTTP_BODY_BYTES = 7 * 1024 * 1024;
const STANDARD_CONTEXT_CHARS = 500_000;

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    assert((req.headers['content-type'] ?? '').split(';')[0] === 'application/json', 415, 'CONTENT_TYPE', 'Usa application/json.');
    let bytes = 0;
    const parts: Buffer[] = [];
    for await (const part of req) {
        bytes += part.length;
        assert(bytes <= MAX_HTTP_BODY_BYTES, 413, 'SIZE', 'Richiesta troppo grande.');
        parts.push(Buffer.from(part));
    }
    try {
        return object(JSON.parse(Buffer.concat(parts).toString('utf8')));
    } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError(400, 'JSON', 'JSON non valido.');
    }
}

/** Inference credentials are explicit and never fall back to the browser session. */
function inferenceKey(req: IncomingMessage): string {
    const fields = [...(req.headersDistinct.authorization ?? []), ...(req.headersDistinct['x-api-key'] ?? [])];
    assert(fields.length <= 1, 400, 'AUTH', 'Indica una sola credenziale di inferenza.');
    const token = req.headersDistinct.authorization
        ? fields[0]?.match(/^Bearer +([a-z0-9_-]{1,1024})$/i)?.[1]
        : fields[0]?.match(/^[a-zA-Z0-9_-]{1,1024}$/)?.[0];
    assert(token, 401, 'UNAUTHORIZED', 'Fornisci una chiave del gateway con Authorization: Bearer oppure X-API-Key.');
    return token;
}

function rejectCredentialQuery(url: URL): void {
    assert(![...url.searchParams.keys()].some(k => /key|token|password|secret/i.test(k)), 400, 'AUTH', 'Credenziali nella query non ammesse.');
}

function operator(user: User): void {
    assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Operazione riservata agli operatori.');
}

function cookie(req: IncomingMessage): string | undefined {
    const values = (req.headers.cookie ?? '').split(';').map(s => s.trim()).filter(s => s.startsWith('yed1z_session='));
    assert(values.length <= 1, 400, 'COOKIE', 'Cookie duplicato.');
    return values[0]?.slice('yed1z_session='.length);
}

export class Application {
    config: Config;
    store: Store;
    catalog: Catalog;
    knowledge: Knowledge;
    connections: Connections;
    scheduler: Scheduler;
    orchestrator: Orchestrator;
    server: Server;
    inferenceServer?: Server;
    private acceptingRequests = false;
    staticDir: string;
    runtimeDigest?: string;
    shutdown = new AbortController();
    timer?: NodeJS.Timeout;
    loadTimer?: NodeJS.Timeout;
    private readonly sshInspector = new SshInspector();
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
    }) {
        this.config = options.config;
        this.store = new Store(options.directory);
        this.store.recover();
        this.dashboardUsage = new DashboardUsage(this.store.db);
        this.speculativeTelemetry = new SpeculativeTelemetry(this.store.db, this.config.providers, this.config.telemetryIntervalMs);
        this.scheduler = new Scheduler(this.config.resourceGroups);
        this.catalog = new Catalog(this.store, this.config, this.scheduler);
        this.catalog.credits.recover();
        lifecycleJournal(this.store);
        this.knowledge = new Knowledge(this.store);
        this.connections = new Connections(this.catalog);
        this.orchestrator = new Orchestrator({
            store: this.store,
            config: this.config,
            catalog: this.catalog,
            knowledge: this.knowledge,
            scheduler: this.scheduler,
            complete: options.complete
        });
        this.staticDir = options.staticDir ?? path.resolve('dist/web');
        this.server = this.createHttpServer(false);
        if (this.config.inferenceListener) this.inferenceServer = this.createHttpServer(true);
        const administrator = this.store.all<User>('user').find(u => u.role === 'admin');
        if (administrator)
            this.catalog.seed(administrator);
    }

    private createHttpServer(inferenceOnly: boolean): Server {
        const server = createServer((req, res) => {
            this.handle(req, res, inferenceOnly).catch(error => sendHttpError(res, error));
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
        const user = bearer ? this.store.authenticate(bearer, 'key') : session ? this.store.authenticate(session, 'session') : undefined;
        assert(user, 401, 'UNAUTHORIZED', 'Accedi con una chiave del servizio.');
        return { user, session };
    }

    guestOrUser(req: IncomingMessage): { user: User; session?: string; isGuest: boolean } {
        const authHeaders = req.rawHeaders.filter((_, i) => i % 2 === 0 && req.rawHeaders[i].toLowerCase() === 'authorization');
        if (authHeaders.length > 1) throw new AppError(400, 'AUTH', 'Authorization duplicata.');
        const bearer = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
        const session = bearer ? undefined : cookie(req);
        const user = bearer ? this.store.authenticate(bearer, 'key') : session ? this.store.authenticate(session, 'session') : undefined;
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

    bootstrap(user: User, compact = false, limit=24, selected=''): Bootstrap {
        if (user.id === 'guest') return publicBootstrap(VERSION, this.config, this.catalog, this.store);
        const projects = this.store.all<Project>('project').filter(p => p.ownerId === user.id || p.memberIds.includes(user.id) || user.role === 'admin');
        const ids = new Set(projects.map(p => p.id));
        const accounts = this.catalog.accounts(user), providerIds = new Set(accounts.map(a => a.providerId));
        const providers = this.store.all<Provider>('provider').filter(p => p.ownerId === user.id || providerIds.has(p.id)).map(p => { const { env, command, args, ...publicProvider } = p; return publicProvider; });
        const models = this.catalog.models(user);
        const archive=compact ? archiveIndex(this.store,user,limit,selected || this.store.get<{id:string;conversationId?:string}>('ui-position','position_'+user.id)?.conversationId) : undefined;
        const runPage = this.store.listRuns(user, { limit: 200 }), evidencePage = this.store.listEvidence(user, { limit: 1000 });
        return {
            version: VERSION,
            pendingDeliveries: pendingDeliveries(this.store,user,ids),
            workbenchFeatures: { teamModelGuidance:true, releaseCandidates:true, personalPicker: true, projectJourney: true, projectDevelopers: true, taskModelPool: ['admin','operator'].includes(user.role), isolatedAntigravityText: this.config.isolatedAntigravityText === true, workspaceGit: true, accountRouting: true, sshInspection: ['admin', 'operator'].includes(user.role), catalogRefresh: user.role !== 'viewer', conversationRename: user.role !== 'viewer' },
            user,
            workspaces: visibleWorkspaces(projects,this.store),
            projects: projects.map(project => personalProjectModels(this.catalog, user, {...project,workspaceId:describeWorkspace(project).id}, models)),
            ...(archive && {chatArchive:archive.chatArchive}),
            conversations: (archive?.conversations ?? legacyChats(this.store,user))
                .map(c => personalConversationModel(this.catalog, c, models)),
            providers,
            accounts,
            models,
            connectionHealth: new ConnectionHealth(this.catalog).list(user),
            nodes: this.config.nodes.map(n => { const { telemetry, ...visible } = n; return visible; }),
            links: this.catalog.measuredLinks(),
            resourceGroups: this.config.resourceGroups,
            telemetry: [...this.catalog.telemetry.values()],
            runs: runPage.items,
            history: { runs: { total: runPage.total, nextCursor: runPage.nextCursor, hasMore: runPage.hasMore }, evidence: { total: evidencePage.total, nextCursor: evidencePage.nextCursor, hasMore: evidencePage.hasMore } },
            approvals: this.store.all<Bootstrap['approvals'][number]>('approval').filter(a => a.ownerId === user.id && ids.has(a.projectId)),
            memories: this.knowledge.visibleMemories(user, ids),
            artifacts: this.store.all<Artifact>('artifact').filter(a => a.ownerId === user.id && ids.has(a.projectId)),
            evidence: evidencePage.items,
            targets: this.config.targets.map(t => ({
                id: t.id,
                label: t.id,
                nodeId: t.nodeId,
                kind: t.kind,
                ...(['admin', 'operator'].includes(user.role) && t.kind === 'ssh' ? {sshInspection: this.sshInspector.last(t.id)} : {}),
                commands: t.commands.filter(c => c.verification === true).map(c => ({ id: c.id, label: c.label })),
                deployments: (t.deployments ?? []).map(d => ({ id: d.id, label: d.label }))
            })),
            resourceUsage: this.scheduler.snapshot(),
            routeAvailability: new RouteRouter(this.catalog).availability(user),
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
        const state = publicBootstrap(VERSION, this.config, this.catalog, this.store);
        return {
            version: VERSION,
            clusterId: 'yed1z',
            nodes: state.nodes,
            links: state.links,
            resourceGroups: state.resourceGroups,
            telemetry: state.telemetry,
            models: state.models,
            resourceUsage: state.resourceUsage,
            engines: this.config.providers.filter(p => ['local','cluster'].includes(p.tag ?? '') && p.enabled).map(p => {
                const status=this.engineStatus(p.id), sample=this.readiness.get(p.id);
                const observedAt=sample && new Date(sample.observedAt).toISOString();
                return {
                    id:p.id,label:p.label,nodeIds:p.nodeIds,switchable:Boolean(p.activation),canStop:Boolean(p.activation?.stop),status,
                    ...(observedAt && sample && (status==='unknown' ? {lastReadiness:{status:sample.ready?'ready':'standby',observedAt}} : {readinessObservedAt:observedAt})),
                    load:this.catalog.loadMonitor.snapshot(this.config.providers).find(l=>l.providerId===p.id)?.status ?? 'unknown'
                };
            }),
            speculative: this.speculativeTelemetry.snapshot(),
            stats: this.dashboardUsage.snapshot(this.inFlightCount, this.orchestrator.active.size)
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
            if(!this.shutdown.signal.aborted) this.store.emit({ownerId:user.id,projectId,type:'knowledge.index_deferred',text:'Indicizzazione semantica da riprovare. Ricerca testuale disponibile.'});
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
                const user = this.store.authenticate(inferenceKey(req), 'key');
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
            json(res, 200, { ok: true, status: 'healthy', version: VERSION, active_model, ...(this.runtimeDigest && {artifactDigest:this.runtimeDigest}) });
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
                stats: { ...state.stats, recent_sessions, legacy }, active_model: strix ?? cuda ?? active[0]?.label ?? null, activeEngines: active,
                active_strix: strix ?? null, active_aireward: cuda === 'qwen' ? 'qwen38-strata' : cuda === 'deepseek' ? 'ds41-strata' : cuda === 'glm' ? 'glm-5.3-flash' : null,
                speeds: { decode_tps: lastMeasured.decode_tps?.value ?? null, prefill_tps: lastMeasured.prefill_tps?.value ?? null, ttft_ms: lastMeasured.ttft_ms?.value ?? null, dspark_acc: state.speculative?.percent ?? null },
                in_flight: this.inFlightCount, server_time: now(), upstreamTelemetry: state.telemetry });
            return;
        }

        if (!pathname.startsWith('/api/')) {
            this.static(pathname, method, res);
            return;
        }

        if (['/api/login', '/api/auth/verify'].includes(pathname) && method === 'POST') {
            const input = await body(req), ip = req.socket.remoteAddress ?? 'unknown', prior = this.failures.get(ip);
            assert(!prior || prior.until < Date.now() || prior.count < 12, 429, 'RATE_LIMIT', 'Troppi tentativi. Attendi un minuto.');
            const token = str(input.token ?? input.admin_key ?? input.key ?? req.headers.authorization?.match(/^Bearer (.+)$/)?.[1], 'Chiave', 1024), user = this.store.authenticate(token, 'key');
            if (!user) {
                if (this.failures.size > 5000)
                    this.failures.clear();
                this.failures.set(ip, { count: prior && prior.until > Date.now() ? prior.count + 1 : 1, until: Date.now() + 60000 });
                throw new AppError(401, 'UNAUTHORIZED', 'Chiave non valida.');
            }
            if (req.headers.origin)
                assert(this.acceptsOrigin(req), 403, 'ORIGIN', 'Origine non autorizzata.');
            this.failures.delete(ip);
            const session = this.store.session(user);
            res.setHeader('Set-Cookie', `yed1z_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${this.config.secureCookies ? '; Secure' : ''}`);
            json(res, 200, { ok: true, user });
            return;
        }

        const { user, session, isGuest } = this.guestOrUser(req);
        this.csrf(req, session);

        if (pathname === '/api/logout' && method === 'POST') {
            if (session)
                this.store.logout(session);
            res.setHeader('Set-Cookie', 'yed1z_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
            json(res, 200, { ok: true });
            return;
        }

        if (pathname === '/api/bootstrap' && method === 'GET') {
            json(res, 200, this.bootstrap(user, url.searchParams.get('threads') === 'index', Number(url.searchParams.get('limit') ?? 24),url.searchParams.get('selected') ?? ''));
            return;
        }

        if (pathname === '/api/events' && method === 'GET') {
            this.events(req, res, user, Number(url.searchParams.get('after') ?? req.headers['last-event-id'] ?? 0));
            return;
        }

        assert(!isGuest, 401, 'UNAUTHORIZED', 'Accedi con una chiave personale per modificare o accedere a queste risorse.');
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
        const segments = pathname.split('/').filter(Boolean), key = segments[2];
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
            else if (method === 'POST' && segments.length === 6 && action === 'continue') result = {conversation:continueJourney(this.store,actor,key,threadId)};
            else if (method === 'POST' && segments.length === 6 && action === 'notes') result = addJourneyNote(this.store,actor,key,threadId,payload);
            else if (method === 'DELETE' && segments.length === 7 && action === 'notes') removeJourneyNote(this.store,actor,key,threadId,segments[6]);
            else throw new AppError(404,'NOT_FOUND','Operazione del percorso non trovata.');
            this.store.emit({ownerId:actor.id,projectId:key,type:'project.journey.updated'});
            json(res,method === 'POST' ? 201 : 200,result); return;
        }
        const knowledgeSearch = method === 'POST' && segments[1] === 'projects' && segments.length === 5 && segments[3] === 'knowledge' && segments[4] === 'search';
        assert(method === 'GET' || knowledgeSearch || user.role !== 'viewer', 403, 'FORBIDDEN', 'Il profilo lettore non può modificare dati.');

        if (method === 'POST' && segments.length === 4 && segments[1] === 'targets' && segments[3] === 'inspect-ssh') {
            assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'La verifica SSH richiede un operatore.');
            const target = this.config.targets.find(item => item.id === key && item.kind === 'ssh');
            assert(target, 404, 'TARGET', 'Target SSH non configurato.');
            assert(Object.keys(await body(req)).length === 0, 400, 'INVALID', 'La verifica accetta solo la destinazione registrata.');
            json(res, 200, await this.sshInspector.inspect(target, this.shutdown.signal));
            return;
        }
        if (segments[1] === 'git-profiles' || (segments[1] === 'projects' && segments[3] === 'git')) {
            const git = new WorkspaceGit(this.store, this.config, project => this.orchestrator.assertWorkspaceWritable(project));
            const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(90000)]);
            if (segments[1] === 'git-profiles') {
                if (method === 'POST' && segments.length === 2 || method === 'PATCH' && segments.length === 3) {
                    json(res, method === 'POST' ? 201 : 200, git.saveProfile(user, await body(req), segments[2])); return;
                }
                if (method === 'DELETE' && segments.length === 3) { git.removeProfile(user, key); json(res, 200, {ok:true}); return; }
            } else {
                const project = this.store.projectFor(user,key);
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
            this.changed(user);
            json(res, 200, result);
            return;
        }

        if (pathname === '/api/switch' && method === 'POST') {
            operator(user);
            const input = await body(req);
            const target = input.target === 'aireward' ? 'cuda' : input.target;
            const stopping=input.action==='stop' || input.model==='stop';
            const providerId = input.providerId === undefined ? (stopping && target==='cuda' ? this.config.providers.find(p=>p.id.startsWith('cuda-') && p.activation?.stop)?.id : [target, input.model].join('-')) : str(input.providerId, 'Provider');
            const activation=this.config.providers.find(p=>p.id===providerId)?.activation;
            const stop=activation?.stop;
            if (stopping) assert(stop,400,'ACTIVATION','Arresto non configurato per questo motore.');
            assert(this.config.providers.some(p => p.id === providerId && p.activation), 400, 'ACTIVATION', 'Nessuna attivazione configurata per il motore selezionato.');
            const route = this.catalog.models(user).find(m => m.providerId === providerId && m.enabled);
            assert(route, 404, 'MODEL', 'Nessuna rotta disponibile per questo motore.');
            const controller = new AbortController();
            res.once('close', () => controller.abort());
            const signal = AbortSignal.any([controller.signal, this.shutdown.signal, AbortSignal.timeout(600000)]);
            const lease = await new RouteRouter(this.catalog).reserve({ user, preferredRouteId: route.id, signal, strategy: 'pinned', maxWaitMs: 10000, waitForExternal: true });
            try {
                if (stopping && stop) await stopLifecycleOperation(this.catalog, route.providerId, signal, { userId: user.id }); else await this.catalog.activate(route.providerId, signal, undefined, { userId: user.id });
                await this.refreshEngines();
            }
            finally { lease.release(); }
            json(res, 200, { ok: true, providerId, model: stopping ? null : route.model, stopped:stopping });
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
                const input = await body(req), actor = this.store.require<User>('user',user.id);
                json(res,200,editProjectDevelopers(this.store,actor,key,input)); return;
            }
        }

        if (pathname === '/api/projects' && method === 'POST') {
            const b = await body(req);
            assert(this.store.all<Project>('project').filter(p => p.ownerId === user.id).length < 100, 413, 'LIMIT', 'Limite progetti raggiunto.');
            const project: Project = { id: id('prj'), ownerId: user.id, memberIds: [], name: str(b.name, 'Nome', 120), description: b.description === undefined ? '' : str(b.description, 'Descrizione', 12000, true), routes: this.catalog.initialProjectRoutes(user), verifyRecipeIds: [], createdAt: now(), updatedAt: now() };
            this.configureProject(user, project, b);
            bindProjectWorkspace(user,project,b);
            await this.serializeWorkspaceEdit(async () => {
                assert(this.store.all<Project>('project').filter(p=>p.ownerId===user.id).length < 100,413,'LIMIT','Limite progetti raggiunto.');
                if (project.targetId) {
                    await assertDisjointWorkspace(this.store,this.config,project);
                    await this.prepareProject(project);
                }
                this.store.put('project', project);
            });
            notifyProjectMembers(this.store,user,project,[]);
            json(res, 201, project.taskModelPool ? personalProjectModels(this.catalog,user,project) : project);
            return;
        }

        if (segments[1] === 'projects' && segments.length === 3 && method === 'PATCH') {
            const p = this.store.projectFor(user, key);
            assert(p.ownerId === user.id || user.role === 'admin', 403, 'FORBIDDEN', 'Modifica riservata al responsabile del progetto.');
            assert(!this.store.all<Run>('run').some(r => r.projectId === key && !closed.has(r.status)), 409, 'ACTIVE_RUN', 'Concludi i task aperti prima di cambiare configurazione.');
            const b = await body(req);
            const previousMembers = [...(p.memberIds ?? [])];
            const original = structuredClone(p);
            this.configureProject(user, p, b);
            const changedBinding = bindProjectWorkspace(user,p,b,original);
            const persist = () => {
                assert(JSON.stringify(this.store.projectFor(user,key)) === JSON.stringify(original),409,'PROJECT_CHANGED','Il progetto è cambiato. Riaprilo per applicare le modifiche alla versione corrente.');
                assert(!this.store.all<Run>('run').some(r=>r.projectId===key && !closed.has(r.status)),409,'ACTIVE_RUN','Concludi i task aperti prima di cambiare configurazione.');
                if (changedBinding) assertWorkspaceRebindable(this.store,key);
                p.updatedAt = now(); this.store.put('project',p);
            };
            if (changedBinding) await this.serializeWorkspaceEdit(async () => {
                assertWorkspaceRebindable(this.store,key);
                if (p.targetId) {
                    await assertDisjointWorkspace(this.store,this.config,p);
                    await this.prepareProject(p);
                }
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

        if (pathname === '/api/conversations' && method === 'POST') {
            const b = await body(req), project = this.store.projectFor(user, str(b.projectId, 'Progetto'));
            assert(b.accountSelection === undefined || b.accountSelection === 'same-model' || b.accountSelection === 'pinned', 400, 'ROUTING', 'Selezione account non valida.');
            if (b.routeId) validateModelSelection(this.catalog, user, str(b.routeId, 'Modello'), b.accountSelection);
            assert(Number(this.store.db.prepare("SELECT count(*) AS n FROM entities WHERE kind='conversation' AND owner=?").get(user.id)?.n) < 250, 413, 'LIMIT', 'Limite conversazioni raggiunto.');
            const c: Conversation = { id: id('conv'), projectId: project.id, ownerId: user.id, title: b.title ? str(b.title, 'Titolo', 200) : 'Nuova conversazione', routeId: b.routeId as string | undefined, accountSelection: b.accountSelection, messages: [], createdAt: now(), updatedAt: now() };
            this.store.put('conversation', c);
            this.changed(user, c.projectId);
            json(res, 201, c);
            return;
        }

        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'window' && method === 'GET') {
            json(res,200,personalConversationModel(this.catalog,messagePage(this.store,user,key,url.searchParams.get('before')),this.catalog.models(user))); return;
        }
        if (segments[1] === 'conversations' && segments.length === 4 && segments[3] === 'branch' && method === 'POST') {
            const input = await body(req);
            const parent = this.store.own<Conversation>(user, 'conversation', key);
            const messageId = str(input.messageId, 'Messaggio');
            const index = parent.messages.findIndex(message => message.id === messageId);
            assert(index >= 0, 404, 'MESSAGE', 'Messaggio non trovato in questa conversazione.');
            const messages = parent.messages.slice(0, index + 1);
            assert(messages.every(message => message.status !== 'streaming'), 409, 'STREAMING', 'Attendi il completamento del turno prima di creare un ramo.');
            assert(Number(this.store.db.prepare("SELECT count(*) AS n FROM entities WHERE kind='conversation' AND owner=? AND project=?").get(user.id,parent.projectId)?.n) < 250, 413, 'LIMIT', 'Limite conversazioni raggiunto.');
            const createdAt = now();
            const branch: Conversation = { ...parent, id: id('conv'), createdAt, updatedAt: createdAt, messages,
                title: input.title === undefined ? ('Ramo · ' + parent.title).slice(0, 200) : str(input.title, 'Titolo', 200),
                branch: { conversationId: parent.id, messageId, createdAt } };
            this.store.put('conversation', branch);
            this.changed(user, parent.projectId);
            json(res, 201, branch);
            return;
        }

        if ((pathname === '/api/runs' || pathname === '/api/evidence') && method === 'GET') {
            const common = { projectId: url.searchParams.get('projectId') ?? undefined, cursor: url.searchParams.get('cursor') ?? undefined,
                limit: integer(url.searchParams.get('limit') === null ? undefined : Number(url.searchParams.get('limit')), pathname === '/api/runs' ? 50 : 100, 1, pathname === '/api/runs' ? 200 : 1000) };
            json(res, 200, pathname === '/api/runs' ? this.store.listRuns(user, { ...common, conversationId: url.searchParams.get('conversationId') ?? undefined }) : this.store.listEvidence(user, { ...common, runId: url.searchParams.get('runId') ?? undefined }));
            return;
        }
        if (segments[1] === 'evidence' && segments.length === 3 && method === 'GET') {
            json(res, 200, this.store.own<Evidence & { ownerId: string }>(user, 'evidence', key)); return;
        }
        if (segments[1] === 'runs' && segments.length === 3 && method === 'GET') {
            json(res, 200, this.store.own<Run>(user, 'run', key)); return;
        }
        if (segments[1] === 'runs' && segments.length === 4 && segments[3] === 'context' && method === 'GET') {
            json(res, 200, this.store.contextManifests(user, key, { includeMessages: url.searchParams.get('includeMessages') === 'true' })); return;
        }
        if (segments[1] === 'runs' && segments.length === 4 && segments[3] === 'dossier' && method === 'GET') {
            const run = this.store.own<Run>(user, 'run', key);
            json(res, 200, { run, contextManifests: this.store.contextManifests(user, key), evidence: this.store.listEvidence(user, { runId: key, limit: 100 }),
                artifacts: this.store.all<Artifact>('artifact').filter(artifact => artifact.ownerId === user.id && artifact.projectId === run.projectId && artifact.runId === key),
                verification: run.verification ?? null, sourceMessageId: run.sourceMessageId, parentRunId: run.parentRunId }); return;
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
            const run = this.store.own<Run>(user, 'run', key);
            this.store.projectFor(user, run.projectId);
            const after = Number(url.searchParams.get('after') ?? 0);
            assert(Number.isSafeInteger(after) && after >= 0, 400, 'CURSOR', 'Cursore non valido.');
            const rows = this.store.db.prepare('SELECT id,data FROM events WHERE owner=? AND run=? AND id>? ORDER BY id LIMIT 201').all(user.id, key, after);
            const events = rows.slice(0, 200).map(row => ({ ...JSON.parse(String(row.data)), id: Number(row.id) }));
            json(res, 200, { events, nextCursor: rows.length > 200 ? events.at(-1)!.id : null });
            return;
        }

        if (segments[1] === 'conversations' && segments.length === 3) {
            const input = method === 'PATCH' ? await body(req) : undefined;
            const c = this.store.own<Conversation>(user, 'conversation', key);
            if (input) {
                assert(Object.keys(input).every(k => k === 'title' || k === 'expectedTitle'), 400, 'INVALID', 'Puoi modificare solo il titolo.');
                const title = str(input.title, 'Titolo', 200).trim();
                if (input.expectedTitle !== undefined) {
                    const expected = str(input.expectedTitle, 'Titolo precedente', 200, true);
                    assert(c.title === expected || c.title === title, 409, 'TITLE_CONFLICT', 'Il titolo è cambiato in un’altra finestra. Aggiorna la conversazione.');
                }
                if (title !== c.title) {
                    c.title = title;
                    c.updatedAt = now();
                    this.store.put('conversation', c);
                    this.changed(user, c.projectId);
                }
                json(res, 200, c);
                return;
            }
            if (method === 'GET') {
                json(res, 200, personalConversationModel(this.catalog, c, this.catalog.models(user)));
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
                const { artifact } = this.knowledge.artifact(user, artifactId);
                assert(artifact.projectId === conversation.projectId, 400, 'PROJECT', 'Allegato di un altro progetto.');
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

        if (segments[1] === 'conversations' && segments[3] === 'messages' && method === 'POST') {
            const b = await body(req);
            assert(b.mode === undefined || b.mode === 'auto' || b.mode === 'chat' || b.mode === 'mission', 400, 'MODE', 'Modalità non valida.');
            const p = b.permissions === undefined ? {} : object(b.permissions);
            const workspaceIsolation = b.workspaceIsolation;
            assert(workspaceIsolation === undefined || workspaceIsolation === 'shared' || workspaceIsolation === 'git-worktree', 400, 'INVALID', 'Modalità workspace non valida.');
            for (const field of ['write', 'commands', 'deploy'])
                assert(p[field] === undefined || typeof p[field] === 'boolean', 400, 'INVALID', 'Permesso non valido.');
            const run = this.orchestrator.start(user, key, {
                text: b.text,
                routeId: b.routeId ? str(b.routeId, 'Modello') : undefined,
                mode: (b.mode ?? 'auto') as RequestedMode,
                routing: b.routing === undefined ? undefined : routingInput(user, this.catalog, b.routing),
                attachmentIds: b.attachmentIds === undefined ? [] : textList(b.attachmentIds, 12),
                permissions: p,
                maxIterations: integer(b.maxIterations, 3, 1, 6),
                maxParallel: integer(b.maxParallel, 3, 1, 6),
                parentRunId: b.parentRunId === undefined ? undefined : str(b.parentRunId, 'Missione di origine', 120),
                workspaceIsolation
            });
            json(res, 202, run);
            return;
        }

        if (segments[1] === 'runs' && segments.length === 4 && method === 'POST') {
            const action = segments[3];
            if (['pause', 'resume', 'cancel'].includes(action)) {
                json(res, 200, this.orchestrator.control(user, key, action as 'pause' | 'resume' | 'cancel'));
                return;
            }
            if (action === 'steer') {
                const b = await body(req);
                const run = this.store.own<Run>(user, 'run', key);
                const attachments = b.attachmentIds === undefined ? [] : textList(b.attachmentIds, 12);
                for (const key of attachments) {
                    const a = this.store.own<Artifact>(user, 'artifact', key);
                    assert(a.projectId === run.projectId, 400, 'PROJECT', 'Allegato di un altro progetto.');
                }
                json(res, 200, this.orchestrator.control(user, key, 'pause', str(b.text, 'Istruzione', 12000), attachments));
                return;
            }
            if (action === 'release') {
                const b = (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) ? await body(req) : {};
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
            json(res, 200, this.orchestrator.setTaskRoute(user, key, str(b.routeId, 'Modello'), b.accountSelection as 'same-model' | undefined));
            return;
        }

        if (segments[1] === 'tasks' && segments.length === 4 && method === 'POST' && ['pause', 'resume', 'cancel', 'steer'].includes(segments[3])) {
            const b = await body(req);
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

        if (pathname === '/api/connections/options' && method === 'GET') {
            json(res, 200, this.connections.options(user));
            return;
        }

        if (segments[1] === 'models' && segments.length === 4 && segments[3] === 'verify' && method === 'DELETE') {
            const route=this.store.require<ModelRoute>('model',key);
            this.store.own<Account>(user,'account',route.accountId);
            const health=new ConnectionHealth(this.catalog);
            this.store.transaction(()=>health.clear(key));
            this.changed(user);
            json(res,200,health.route(route));return;
        }
        if (segments[1] === 'models' && segments.length === 4 && segments[3] === 'verify' && method === 'POST') {
            const input = await body(req);
            assert(Object.keys(input).every(k => k === 'tools'), 400, 'INVALID', 'Opzione di verifica non valida.');
            assert(input.tools === undefined || typeof input.tools === 'boolean', 400, 'INVALID', 'Verifica strumenti non valida.');
            const route = this.catalog.resolve(user, key);
            assert(!['codex', 'antigravity'].includes(route.provider.kind), 409, 'NATIVE_PROBE', 'Per la CLI usa una conversazione nel workspace autorizzato: il catalogo non certifica i permessi del runtime.');
            const disconnected=new AbortController();
            res.once('close',()=>disconnected.abort());
            const scope = AbortSignal.any([disconnected.signal,this.shutdown.signal, AbortSignal.timeout(60000)]);
            const lease = await new RouteRouter(this.catalog).reserve({ user, preferredRouteId: key, strategy: 'pinned', purpose: 'chat', creditTokens:220, priority: 'background', maxWaitMs: 8000, signal: scope, waitForExternal: true });
            const health = new ConnectionHealth(this.catalog);
            const probe=health.begin(lease.route,user.id);
            try {
                await this.catalog.activate(lease.provider.id, scope, undefined, { userId: user.id });
                const result = await lease.invoke(220,()=>this.orchestrator.completion({ connection: lease.connection, secret: lease.secret, model: { id: lease.route.model, maxOutputTokens: 128, temperature: 0 },
                    messages: [{ role: 'user', content: input.tools ? 'Call yed1z_probe_echo with value="ready". This is an isolated capability test; no files or commands are available.' : 'Reply with OK. This is a connection test. /no_think' }],
                    tools: input.tools ? [{ name: 'yed1z_probe_echo', description: 'Return the provided text. Does not access any external resource.', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false } }] : undefined,
                    signal: scope, timeoutMs: 45000, onText: () => {} }));
                scope.throwIfAborted();
                const validCall = result.toolCalls.length===1 && result.toolCalls.some(call => {
                    try { const args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments; return call.name === 'yed1z_probe_echo' && args?.value === 'ready' && Object.keys(args).length===1; } catch { return false; }
                });
                const usable = Boolean(result.text.trim() || validCall);
                health.finish(lease.route,probe, {
                    reachability: { state: 'verified', detail: 'Risposta ricevuta dal servizio', source: 'generation' },
                    identity: { state: 'verified', detail: 'Richiesta accettata per questo account', source: 'generation' },
                    chat: { state: usable ? 'verified' : 'failed', detail: usable ? 'Generazione verificata' : 'Risposta vuota', source: 'generation' },
                    ...(input.tools ? { tools: { state: validCall ? 'verified' as const : 'failed' as const, detail: validCall ? 'Tool call con nome e argomenti verificati; nessun effetto eseguito' : 'La richiesta non ha prodotto il tool call richiesto', source: 'generation' as const } } : {}),
                    metrics: { state: result.usage ? 'verified' : 'unknown', detail: result.usage ? 'Uso dichiarato dal provider' : 'Il provider non ha riportato token', source: 'generation' }
                }, user.id);
                this.store.emit({ ownerId: user.id, type: 'connection.verified', data: { routeId: key, accountId: lease.account.id, inputTokens: result.usage?.inputTokens, outputTokens: result.usage?.outputTokens, durationMs: result.metrics.totalMs } });
                json(res, 200, health.route(lease.route));
            } catch (error) {
                if (scope.aborted || (error instanceof AppError && ['QUOTA','STALE_PROBE','FORBIDDEN','NOT_FOUND'].includes(error.code))) throw error;
                const upstream=(error as {status?:number})?.status;
                health.finish(lease.route,probe, { chat: { state: 'failed', detail: safeError(error).slice(0, 500), source: 'generation' },
                    ...(input.tools && upstream===400 ? { tools: { state:'failed' as const,detail:'La richiesta di prova con tool è stata rifiutata dal provider',source:'generation' as const } } : {}) }, user.id);
                throw new AppError(502, 'CONNECTION_TEST', 'La prova non è riuscita. Il collegamento è conservato; controlla disponibilità e credenziali.');
            } finally { health.release(key,probe);lease.release(); }
            return;
        }

        if (pathname === '/api/connections/detect' && method === 'POST') {
            await body(req);
            json(res, 200, await this.connections.detect(user, AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(8000)])));
            return;
        }

        if (pathname === '/api/connections' && method === 'POST') {
            const input = await body(req);
            const result = await this.connections.connect(user, input as ConnectionInput, AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(15000)]));
            this.changed(user);
            json(res, 200, result);
            return;
        }

        if (pathname === '/api/providers' && method === 'POST') {
            operator(user);
            const b = await body(req);
            assert(['openai-compatible', 'openai-responses', 'ollama', 'gemini', 'codex', 'antigravity'].includes(String(b.kind)), 400, 'PROVIDER', 'Tipo provider non valido.');
            const p: Provider = { id: id('prv'), label: str(b.label, 'Nome', 120), kind: b.kind as Provider['kind'], nodeIds: b.nodeIds ? textList(b.nodeIds) : [], resourceGroupIds: b.resourceGroupIds ? textList(b.resourceGroupIds) : [], enabled: true, ownerId: user.id, createdAt: now() };
            if (!['codex', 'antigravity'].includes(p.kind))
                p.baseUrl = endpoint(b.baseUrl ?? (p.kind === 'openai-responses' ? 'https://api.openai.com/v1' : p.kind === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : undefined));
            else
                p.command = p.kind === 'codex' ? 'codex' : 'agy';
            if (b.tag !== undefined) {
                assert(['gemrouter', 'cluster', 'cloud', 'local'].includes(String(b.tag)), 400, 'INVALID', 'Tag non valido.');
                p.tag = b.tag as Provider['tag'];
            }
            assert(p.nodeIds.every(n => this.config.nodes.some(x => x.id === n)) && p.resourceGroupIds.every(g => this.config.resourceGroups.some(x => x.id === g)), 400, 'RESOURCE', 'Risorsa sconosciuta.');
            this.store.put('provider', p);
            this.changed(user);
            json(res, 201, p);
            return;
        }

        if (pathname === '/api/accounts' && method === 'POST') {
            const b = await body(req);
            const a = this.catalog.addAccount(user, str(b.providerId, 'Provider'), str(b.label, 'Nome account', 120), b.secret ? str(b.secret, 'Credenziale', 65536) : undefined, b.shared === true);
            this.changed(user);
            json(res, 201, a);
            return;
        }

        if (segments[1]==='accounts' && segments.length===4 && segments[3]==='delegates' && ['GET','PUT'].includes(method)) {
            operator(user);
            const account=this.store.own<Account>(user,'account',key);
            const provider=this.store.require<Provider>('provider',account.providerId);
            const native=['antigravity','codex'].includes(provider.kind);
            const team=new Set(this.store.all<Project>('project').filter(p=>p.ownerId===user.id || p.memberIds.includes(user.id)).flatMap(p=>[p.ownerId,...p.memberIds]));
            const eligible=this.store.all<User>('user').filter(u=>u.id!==user.id && u.role!=='viewer' && (user.role==='admin' || team.has(u.id)) &&
                (!native || ['operator','admin'].includes(u.role))).map(({id,name,role})=>({id,name,role}));
            if (method==='PUT') {
                const input=await body(req), allowed=new Set(eligible.map(u=>u.id));
                const userIds=[...new Set(textList(input.userIds,128))];
                assert(typeof input.shared==='boolean' && !(input.shared && native),400,'ACCOUNT','Per una CLI nativa scegli gli operatori autorizzati.');
                assert(userIds.every(id=>allowed.has(id)),400,'ACCOUNT','Membro del team non disponibile per questo account.');
                const before=new Set(account.grantedUserIds ?? []), oldShared=account.shared;
                account.grantedUserIds=userIds; account.shared=input.shared;
                this.store.put('account',account); this.changed(user);
                const updated=oldShared!==account.shared ? this.store.all<User>('user').map(u=>u.id) : [...before,...userIds];
                for(const ownerId of new Set(updated)) if(ownerId!==user.id) this.store.emit({ownerId,type:'state.changed'});
            }
            json(res,200,{eligible,userIds:account.grantedUserIds ?? [],shared:account.shared}); return;
        }

        if (segments[1] === 'accounts' && segments[3] === 'discover' && method === 'POST') {
            const result = await this.catalog.discover(user, key, AbortSignal.timeout(45000));
            this.catalogChanged(result.account);
            json(res, 200, result);
            return;
        }

        if (segments[1] === 'accounts' && segments[3] === 'login' && segments[4] === 'respond' && segments.length === 5 && method === 'POST') {
            const input=await body(req);
            json(res,202,this.connections.respondNativeLogin(user,key,str(input.operationId,'Richiesta'),str(input.code,'Codice di autorizzazione',16384)));
            return;
        }

        if (segments[1] === 'accounts' && segments[3] === 'login' && segments.length === 4 && ['GET', 'POST', 'DELETE'].includes(method)) {
            res.setHeader('Cache-Control', 'no-store');
            if (method === 'GET') json(res, 200, this.connections.nativeLogin(user, key));
            else if (method === 'DELETE') json(res, 200, this.connections.cancelNativeLogin(user, key));
            else json(res, 202, this.connections.startNativeLogin(user, key, this.shutdown.signal, state => {
                this.store.events.emit('event', { id: 0, ownerId: user.id, type: 'account.login', createdAt: now(), data: { ...state } });
                if (state.status === 'complete') this.changed(user);
            }));
            return;
        }

        if (pathname === '/api/models' && method === 'POST') {
            operator(user);
            const b = await body(req);
            const providerId = str(b.providerId, 'Provider');
            const accountId = str(b.accountId, 'Account');
            const provider = this.store.require<Provider>('provider', providerId);
            const account = this.store.require<Account>('account', accountId);
            this.store.own<Account>(user, 'account', account.id);
            const modelName = str(b.model, 'ID modello', 200);
            assert(account.providerId === providerId, 400, 'ACCOUNT', 'Account e provider devono corrispondere.');
            assert(!this.store.all<ModelRoute>('model').some(m => m.accountId === accountId && m.model === modelName), 409, 'MODEL_EXISTS', 'Modello già registrato. Modifica la rotta esistente.');
            const label = b.label === undefined ? modelName : str(b.label, 'Nome', 200);
            const contextWindow = b.contextWindow === undefined ? undefined : integer(b.contextWindow, 16384, 4096, 2000000);
            const capabilities = b.capabilities ? textList(b.capabilities) : [];
            assert(capabilities.every(c => ['chat', 'tools', 'embedding', 'vision'].includes(c)), 400, 'CAPABILITY', 'Capacità non valida.');
            const m = this.store.put<ModelRoute>('model', {
                id: id('mdl'),
                providerId,
                accountId,
                label,
                model: modelName,
                nodeIds: provider.nodeIds,
                resourceGroupIds: provider.resourceGroupIds,
                contextWindow,
                capabilities,
                capabilitySource: capabilities.length ? 'operator' : 'unknown',
                enabled: true
            });
            this.changed(user);
            json(res, 201, m);
            return;
        }

        if (segments[1] === 'models' && segments.length === 4 && segments[3] === 'account-routing' && method === 'PATCH') {
            const input = await body(req);
            const route = this.store.require<ModelRoute>('model', key);
            const account = this.store.own<Account>(user, 'account', route.accountId);
            const currentUser = this.store.require<User>('user', user.id);
            assert(currentUser.role !== 'viewer', 403, 'FORBIDDEN', 'La configurazione richiede un profilo abilitato.');
            const provider = this.store.require<Provider>('provider', route.providerId);
            if (provider.kind === 'antigravity' || provider.kind === 'codex') operator(currentUser);
            const policy = updateAccountRoutingPolicy(route.accountRouting,input);
            if (policy !== route.accountRouting) {
                this.store.put<ModelRoute>('model',{...route,accountRouting:policy});
                this.catalogChanged(account);
            }
            json(res, 200, policy);
            return;
        }
        if (segments[1] === 'models' && segments.length === 3 && method === 'PATCH') {
            operator(user);
            const b = await body(req);
            const m = this.store.require<ModelRoute>('model', key);
            this.store.own<Account>(user, 'account', m.accountId);
            if (b.label !== undefined)
                m.label = str(b.label, 'Nome', 200);
            if (b.enabled !== undefined) {
                assert(typeof b.enabled === 'boolean', 400, 'MODEL', 'Stato modello non valido.');
                m.enabled = b.enabled;
                m.archived = !b.enabled;
            }
            if (b.routingEstimate !== undefined) { if (b.routingEstimate === null) delete m.routingEstimate; else m.routingEstimate = validateRouteCostEstimate(b.routingEstimate); }
            if (b.contextWindow !== undefined)
                m.contextWindow = integer(b.contextWindow, 16384, 4096, 2000000);
            if (b.capabilities !== undefined) {
                m.capabilities = textList(b.capabilities);
                assert(m.capabilities.every(x => ['chat', 'tools', 'embedding', 'vision'].includes(x)), 400, 'CAPABILITY', 'Capacità non valida.');
                m.capabilitySource = 'operator';
                m.capabilitiesOverridden = true;
            }
            if (b.resourceGroupIds !== undefined) {
                m.resourceGroupIds = textList(b.resourceGroupIds);
                assert(m.resourceGroupIds.every(g => this.config.resourceGroups.some(x => x.id === g)), 400, 'RESOURCE', 'Risorsa sconosciuta.');
            }
            this.store.put('model', m);
            this.changed(user);
            json(res, 200, m);
            return;
        }

        if (segments[1] === 'models' && segments.length === 3 && method === 'DELETE') {
            operator(user);
            const m = this.store.require<ModelRoute>('model', key);
            this.store.own<Account>(user, 'account', m.accountId);
            this.store.put('model', { ...m, enabled: false, archived: true });
            this.changed(user);
            json(res, 200, { ok: true });
            return;
        }

        if (pathname === '/api/artifacts' && method === 'POST') {
            const b = await body(req);
            const a = this.knowledge.addArtifact(user, str(b.projectId, 'Progetto'), str(b.name, 'Nome', 200), str(b.content, 'Contenuto', 1048576, true));
            this.changed(user, a.projectId);
            this.indexLocalSources(user,a.projectId);
            json(res, 201, a);
            return;
        }

        if (segments[1] === 'artifacts' && method === 'GET') {
            const { artifact, bytes } = this.knowledge.artifactBytes(user, key);
            if (segments[3] === 'download') {
                res.writeHead(200, { 'Content-Type': artifact.mime, 'Content-Length': bytes.length, 'Content-Disposition': `attachment; filename="${artifact.name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
                res.end(bytes);
            } else {
                json(res, 200, { ...artifact, content: bytes.toString(artifact.encoding ?? 'utf8') });
            }
            return;
        }

        if (segments[1] === 'artifacts' && method === 'DELETE') {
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
            json(res, 200, { telemetry: await this.catalog.refresh(this.shutdown.signal) });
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
                    validateModelSelection(this.catalog, user, routeId, key === 'embedding' ? undefined : p.routing?.accountSelection);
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
            assert(p.workspaceIsolation !== 'git-worktree' || target?.kind === 'local', 400, 'WORKTREE_TARGET', 'I worktree gestiti richiedono un target Git locale.');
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
            if (b.teamModelGuidance) p.teamModelGuidance = true;
            else delete p.teamModelGuidance;
        }
        if (b.taskModelPool !== undefined) {
            operator(user);
            p.taskModelPool = configureTaskModelPool(this.catalog,user,p,b.taskModelPool);
        }
    }

    async prepareProject(project: Project): Promise<void> {
        if (!project.targetId) return;
        const target = this.config.targets.find(t => t.id === project.targetId);
        assert(target, 400, 'TARGET', 'Target sconosciuto.');
        const signal = AbortSignal.timeout(30_000);
        const release = await acquireWorkspace(target, project.workspace, signal);
        try {
            const result = await execute({ target, workspace: project.workspace, operation: { kind: 'prepare' }, assertWritable: () => this.orchestrator.assertWorkspaceWritable(project), signal, approve: async () => true });
            assert(result.ok, 409, 'WORKSPACE', 'Impossibile preparare il workspace: ' + result.output);
        } finally {
            release();
        }
    }

    events(req: IncomingMessage, res: ServerResponse, user: User, after: number): void {
        assert(Number.isSafeInteger(after) && after >= 0, 400, 'CURSOR', 'Cursore non valido.');
        let set = this.streams.get(user.id);
        if (!set) {
            set = new Set();
            this.streams.set(user.id, set);
        }
        const limit = user.id === 'guest' ? 128 : 8;
        assert(set.size < limit, 429, 'STREAMS', user.id === 'guest' ? 'La dashboard pubblica ha raggiunto il limite complessivo di connessioni live.' : 'Troppe connessioni eventi per questo account.');
        set.add(res);
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(': connected\n\n');
        const write = (event: RunEvent) => {
            if (res.writableEnded) return;
            const delivery = journeyStreamEvent(this.store,user,event);
            if (!delivery) return;
            const { ownerId, ...visible } = delivery;
            const frame = `${delivery.id > 0 ? `id: ${delivery.id}\n` : ''}data: ${JSON.stringify(visible)}\n\n`;
            if (!res.write(frame) && res.writableLength > 1024 * 1024) res.end();
        };
        const rows = this.store.replay(user.id, after);
        for (const e of rows) write(e);
        if (rows.length === 500)
            res.write('data: ' + JSON.stringify({ id: 0, type: 'state.changed', createdAt: now(), data: { replayTruncated: true } }) + '\n\n');
        this.store.events.on('event', write);
        const ping = setInterval(() => { if (!res.writableEnded) res.write(': heartbeat\n\n'); }, 15000);
        const clean = () => { clearInterval(ping); this.store.events.off('event', write); set!.delete(res); };
        res.once('close', clean);
        req.once('aborted', () => res.end());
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
            '/downloads/chatLanguageModels.json': ['../chatLanguageModels.json', 'application/json; charset=utf-8'],
            '/examples/vscode-local-models.json': ['../vscode-local-models.json', 'application/json; charset=utf-8'],
            '/assets/cockpit.js': ['cockpit.js', 'text/javascript; charset=utf-8'],
            '/assets/cockpit.css': ['cockpit.css', 'text/css; charset=utf-8'],
            '/assets/app.js': ['app.js', 'text/javascript; charset=utf-8'],
            '/assets/style.css': ['style.css', 'text/css; charset=utf-8'],
            '/assets/guide-project-developers.webp': ['guide-project-developers.webp', 'image/webp'],
            '/assets/guide-team-journey.webp': ['guide-team-journey.webp', 'image/webp'],
            '/assets/guide-quota.webp': ['guide-quota.webp', 'image/webp'],
            '/assets/guide-task-models.webp': ['guide-task-models.webp','image/webp'],
            '/assets/guide-picker.webp': ['guide-picker.webp', 'image/webp'],
            '/assets/guide-models.webp': ['guide-models.webp', 'image/webp'],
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
                ...(pathname === '/downloads/chatLanguageModels.json' ? { 'Content-Disposition': 'attachment; filename="chatLanguageModels.json"' } : {}),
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
        if (pathname === '/v1/models' && (req.method === 'GET' || req.method === 'HEAD')) {
            const models = this.catalog.models(user).filter(m=>m.enabled), aliases=aliasRoutes(this.config,models);
            const health = new ConnectionHealth(this.catalog);
            const data = models.map(m => {
                const provider = this.store.require<Provider>('provider', m.providerId);
                return { id: m.id, object: 'model', created: Math.floor(Date.parse(provider.createdAt) / 1000),
                    readiness: health.route(m),
                    owned_by: m.providerId, name: m.label, underlying_model: m.mayaAbliteration?.baseModel ?? m.model,
                    ...(m.mayaAbliteration ? {variant: 'abliterated'} : {}), context_length: m.contextWindow,
                    aliases: [...aliases].filter(([, routes]) => routes.some(route => route.id === m.id)).map(([name]) => name),
                    endpoints: ['codex', 'antigravity'].includes(provider.kind) ? ['conversation'] : ['conversation', 'chat/completions', 'responses'] };
            });
            const byId = new Map(data.map(record => [record.id, record]));
            const stableIds = legacyCatalogEntries(aliases).filter(entry => !byId.has(entry.id))
                .map(({ id, route, max_input_tokens, max_output_tokens }) => ({
                    ...byId.get(route.id), id, route_id: route.id, max_input_tokens, max_output_tokens
                }));
            json(res, 200, { object: 'list', data: [...data, ...stableIds] });
            return;
        }
        const responses = pathname === '/v1/responses';
        assert((responses || pathname === '/v1/chat/completions') && req.method === 'POST', 404, 'NOT_FOUND', 'Endpoint non supportato.');
        assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Profilo lettore.');
        const input = await body(req);
        const missingModel = input.model === undefined || (typeof input.model === 'string' && !input.model.trim());
        const selected = str(!responses && missingModel ? defaultChatModel : input.model, 'Modello'), available = this.catalog.models(user);
        const candidates = matchApiModel(this.config, available, selected);
        // ACP/CLI routes belong to conversations. Only HTTP routes can resolve a shared
        // underlying name here. Explicit route IDs still receive their usual policy errors.
        const httpMatches = candidates.filter(route => {
            const kind = this.store.require<Provider>('provider', route.providerId).kind;
            return kind !== 'antigravity' && kind !== 'codex';
        });
        const matches = httpMatches.length ? httpMatches : candidates;
        const preferences = routingPreferences(user, this.catalog, input.routing, { strategy: 'pinned', fallbackRouteIds: [] });
        const family = preferences.accountSelection === 'same-model';
        assert(matches.length <= 1 || (family && accountsForModel(this.catalog, matches[0], matches).length === matches.length), 400, 'AMBIGUOUS_MODEL', 'Più account offrono questo modello. Usa l’ID della rotta restituito da /v1/models.');
        const route = matches[0];
        assert(route, 404, 'MODEL', 'Modello non trovato.');
        const largeWindow = (route.contextWindow ?? 0) >= LARGE_WINDOW_TOKENS;
        // Incoming UTF-8 JSON already fits the byte limit. A decoded string cannot contain
        // more UTF-16 code units than that envelope. Tokenization belongs to the engine.
        const maxMessageChars = largeWindow ? MAX_HTTP_BODY_BYTES : STANDARD_MESSAGE_CHARS;
        const b: Record<string, unknown> = responses ? fromResponses(input, maxMessageChars) : input;
        const messages = chatMessages(b.messages, maxMessageChars);
        const tools = chatTools(b.tools);
        const hasImages = messages.some(message => message.contentParts?.some(part => part.type === 'image_url'));
        const requiredCapabilities = [...(tools.length ? ['tools'] : []), ...(hasImages ? ['vision'] : [])];
        // Text, tool arguments and schemas consume context. Image bytes have a separate HTTP size limit.
        const textSize = JSON.stringify({ messages: messages.map(({contentParts, ...textMessage}) => textMessage), tools }).length;
        const needsLargeWindow = messages.some(message => message.content.length > STANDARD_MESSAGE_CHARS) || textSize > STANDARD_CONTEXT_CHARS;
        assert(largeWindow || !needsLargeWindow, 413, 'SIZE', 'Contesto troppo grande.');
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        const signal = AbortSignal.any([controller.signal, this.shutdown.signal, AbortSignal.timeout(10 * 60000)]);
        const options = generationOptions(b, tools);
        const preferredId = route.id;
        const configured = this.config.providers.find(provider => provider.id === route.providerId);
        const local = configured?.tag === 'local' || configured?.tag === 'cluster';
        const limit = local ? Math.max(32000, route.maxOutputTokens ?? route.contextWindow ?? 32000) : 32000;
        const requestedLimit = b.max_completion_tokens ?? b.max_tokens;
        const maxOutputTokens = requestedLimit == null ? undefined : integer(requestedLimit, 4096, 1, limit);
        // Admission can exclude an underfunded account before switching hardware.
        // Each individual adapter call is priced again with its selected model.
        const creditInput = Math.ceil(Buffer.byteLength(JSON.stringify([messages,tools])) / 3);
        const largeOutput = maxOutputTokens !== undefined && maxOutputTokens > 32000 ? maxOutputTokens : 0;
        const minimumContextTokens = Math.max(needsLargeWindow ? LARGE_WINDOW_TOKENS : 0, largeOutput) || undefined;
        const coldJsonDeadline = !responses && b.stream !== true && preferences.strategy === 'pinned' && req.headers['cf-ray']
            ? Date.now() + 90_000 : undefined;
        const compatibleIds = new Set(available.filter(model => compatibleModelProfile(route, model)).map(model => model.id));
        const exhaustedAccounts = new Set<string>();
        let remaining = family ? accountsForModel(this.catalog, route, available).filter(candidate => {
            const kind = this.store.require<Provider>('provider', candidate.providerId).kind;
            return kind !== 'codex' && kind !== 'antigravity';
        }).map(r => r.id) : [...new Set([route.id, ...(preferences.strategy === 'auto' ? preferences.fallbackRouteIds.filter(id => compatibleIds.has(id)) : [])])];
        // A single local generation can hold the hardware through a long prefill.
        // Let a pinned chat stream queue through that work, within the edge's HTTP timeout.
        const pinnedChatStream = !responses && b.stream === true && preferences.strategy === 'pinned';
        const queueBudgetMs = pinnedChatStream && local ? 120_000 : 8_000;
        const requestId = id('chatcmpl'), waitUntil = Date.now() + (preferences.maxWaitMs ?? queueBudgetMs);
        const created = Math.floor(Date.now() / 1000);
        assert(remaining.length, 409, 'NATIVE_TARGET', 'Questo modello CLI richiede una conversazione con un workspace locale autorizzato.');
        while (remaining.length) {
            const lease = await new RouteRouter(this.catalog).reserve({ user, originalRouteId: preferredId, preferredRouteId: remaining[0], strategy: preferences.strategy, waitForExternal: true,
                optimization: preferences.optimization, inputTokensEstimate: preferences.inputTokensEstimate, outputTokensEstimate: preferences.outputTokensEstimate, minimumQualityTier: preferences.minimumQualityTier,
                creditTokens: creditInput + (maxOutputTokens ?? 1),
                accountSelection: preferences.accountSelection, excludedAccountIds: exhaustedAccounts,
                alternativeRouteIds: family ? [] : remaining.slice(1), purpose: 'chat', requiredCapabilities,
                minimumContextTokens, nativeAllowed: false, priority: 'interactive', maxWaitMs: Math.max(0,waitUntil-Date.now()), signal });
            const resolved = lease; const route = lease.route;
            const release = lease.release;
            res.setHeader('X-Yed1z-Route', route.id);
            res.setHeader('X-Yed1z-Credit-Attempt',lease.creditAttemptId);
            res.setHeader('X-Yed1z-Queue-Ms', String(lease.waitMs));
            let streamed = false, receivedOutput = false, sentChatChunk = false, sentToolDeltas = false, inferenceStarted = false;
            let heartbeat: NodeJS.Timeout | undefined;
            let loadingTimer: NodeJS.Timeout | undefined;
            let repliedLoading = false;
            const stopLoadingTimer = () => { if (loadingTimer) clearTimeout(loadingTimer); };
            const stopHeartbeat = () => { if (heartbeat) clearInterval(heartbeat); };
            const begin = () => { if (!streamed) {
                res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
                streamed = true;
            } };
            const comment = () => {
                if (!heartbeat || signal.aborted || res.destroyed || res.writableEnded) return;
                begin(); res.write(': keepalive\n\n');
            };
            const chunk = (value: unknown) => { begin(); res.write('data: ' + JSON.stringify(value) + '\n\n'); heartbeat?.refresh(); };
            const responseModel = preferredId === route.id && isLegacyModelName(route.providerId, selected) ? selected : route.id;
            const envelope = { id: requestId, created, model: responseModel };
            const chatChunk = (delta: object, finishReason: string | null, usage?: object) => {
                chunk({ ...envelope, object: 'chat.completion.chunk', choices: [{ index: 0, delta: sentChatChunk ? delta : { role: 'assistant', ...delta }, finish_reason: finishReason }], usage });
                sentChatChunk = true;
            };
            const responseOutput = responses ? new ResponsesOutput(route.id, event => {
                begin(); res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n');
            }) : undefined;
            if (responseOutput) responseOutput.names = b.names as ResponsesOutput['names'];
            const tStart = Date.now();
            this.inFlightCount++;
            try {
                const kind = resolved.connection.kind;
                const compatible = ['cluster', 'openai-compatible', 'gemrouter'].includes(kind);
                if (b.ablate !== undefined)
                    assert(typeof b.ablate === 'boolean' && b.ablate === resolved.connection.maya?.ablate, 400, 'MODEL_VARIANT', 'Il flag ablate deve corrispondere al profilo Maya selezionato. Scegli il modello dal catalogo.');
                const toolControls = options.toolChoice !== undefined || options.parallelToolCalls !== undefined || tools.some(tool => tool.strict !== undefined);
                assert(compatible || !(hasImages || messages.some(message => message.reasoningContent)), 400, 'CHAT_PROTOCOL', 'Questa rotta non accetta immagini o cronologia di ragionamento nel formato chat richiesto.');
                assert(compatible || kind === 'openai-responses' || !toolControls, 400, 'CHAT_PROTOCOL', 'Questa rotta non supporta le opzioni per gli strumenti richieste.');
                assert(compatible || (options.templateReasoningEffort === undefined && (options.enableThinking === undefined || kind === 'ollama')), 400, 'TEMPLATE', 'Il protocollo del modello non supporta queste opzioni di template.');
                assert(options.stop === undefined || kind !== 'openai-responses', 400, 'STOP', 'Il protocollo Responses non supporta stop.');
                assert(options.reasoningEffort === undefined || compatible || kind === 'openai-responses', 400, 'REASONING', 'Il protocollo del modello non supporta reasoning_effort.');
                if (pinnedChatStream) {
                    const intervalMs = 10_000;
                    heartbeat = setInterval(comment, intervalMs);
                    heartbeat.unref();
                    signal.addEventListener('abort', stopHeartbeat, { once: true });
                    // After a long queue wait, send the headers before the edge read deadline.
                    if (local && lease.waitMs >= queueBudgetMs - intervalMs) comment();
                }
                await this.catalog.activate(route.providerId, signal, status => {
                    if (!streamed && (status === 'switching' || status === 'loading' || status === 'Attivazione del modello configurato')) comment();
                    // Only the controller recipe holds this lease through a disconnected client's launch.
                    if (status === 'Attivazione del modello configurato' && coldJsonDeadline !== undefined && !loadingTimer) {
                        loadingTimer = setTimeout(() => {
                            if (signal.aborted || res.destroyed || res.headersSent) return;
                            repliedLoading = true;
                            res.setHeader('Retry-After', '45');
                            sendHttpError(res, new AppError(503, 'MODEL_LOADING', 'Caricamento del modello in corso. Riprova tra 45 secondi.'), true);
                        }, Math.max(0, coldJsonDeadline - Date.now()));
                        loadingTimer.unref();
                        signal.addEventListener('abort', stopLoadingTimer, { once: true });
                    }
                }, { userId: user.id, automaticSwitch:lease.automaticSwitch }, this.shutdown.signal);
                stopLoadingTimer();
                if (repliedLoading) return;
                signal.throwIfAborted();
                inferenceStarted = true;
                const legacyProvider = isLegacyModelName(route.providerId, selected) ? route.providerId : undefined;
                const defaultBudget = historicalOutputBudget(route) ?? route.maxOutputTokens ?? 4096;
                const engineOptions = legacyProvider === 'strix-deepseek' ? { ...options,
                    enableThinking: options.enableThinking ?? (options.reasoningEffort !== 'none' && options.templateReasoningEffort !== 'none'),
                    templateReasoningEffort: options.templateReasoningEffort ?? options.reasoningEffort ?? 'xhigh'
                } : options;
                const inferenceRequest: InferenceRequest = { connection: resolved.connection,
                    model: { ...engineOptions, id: route.model, contextWindow: route.contextWindow, maxOutputTokens: maxOutputTokens ?? defaultBudget },
                    secret: resolved.secret, messages, tools, signal, onText: text => {
                        receivedOutput ||= Boolean(text);
                        if (b.stream === true && responseOutput) responseOutput.text(text);
                        else if (b.stream === true) chatChunk({content:text}, null);
                    }, onReasoning: reasoning => {
                        receivedOutput ||= Boolean(reasoning);
                        if (reasoning && b.stream === true && !responses)
                            chatChunk({ reasoning_content: reasoning, cot_id: requestId + '-0' }, null);
                    }, onToolDelta: delta => {
                        receivedOutput = true;
                        if (b.stream === true && !responses) {
                            chatChunk({ tool_calls: [delta] }, null);
                            sentToolDeltas = true;
                        }
                    } };
                const invoke = (payload: InferenceRequest) => lease.invoke(
                    Math.ceil(Buffer.byteLength(JSON.stringify([payload.messages,payload.tools]))/3)+(payload.model.maxOutputTokens ?? defaultBudget),
                    ()=>this.orchestrator.completion(payload));
                let result: InferenceResult;
                try {
                    result = await invoke(inferenceRequest);
                }
                catch (error) {
                    // The engine vision shared-prefix cache can fail deterministically on
                    // some prompt boundaries; replaying the same payload never recovers, so
                    // answer once from the text context instead of killing the turn.
                    if (!hasImages || receivedOutput || streamed || !isPrefixBoundaryFailure(error)) throw error;
                    this.store.emit({ ownerId: user.id, type: 'inference.vision_degraded', data: { requestId, routeId: route.id } });
                    result = await invoke({ ...inferenceRequest, messages: messages.map(({ contentParts, ...textMessage }) => textMessage) });
                }
                const toolCalls = result.toolCalls.map(call => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }));
                const usage = result.usage ? { prompt_tokens: result.usage.inputTokens, completion_tokens: result.usage.outputTokens, total_tokens: result.usage.inputTokens + result.usage.outputTokens,
                    ...(result.usage.cachedInputTokens !== undefined ? {prompt_tokens_details:{cached_tokens:result.usage.cachedInputTokens}} : {}),
                    ...(result.usage.reasoningTokens !== undefined ? {completion_tokens_details:{reasoning_tokens:result.usage.reasoningTokens}} : {}) } : undefined;
                const finish = toolCalls.length ? 'tool_calls' : result.finishReason ?? 'stop';

                this.store.db.prepare('INSERT INTO inference_usage(id,owner,route,account,input_tokens,output_tokens,total_ms,ttft_ms,decode_tps,prefill_tps,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
                    requestId, user.id, route.id, route.accountId, usage?.prompt_tokens ?? null, usage?.completion_tokens ?? null,
                    Date.now() - tStart, result.metrics.ttftMs ?? null, result.metrics.decodeTokensPerSecond ?? null, result.metrics.prefillTokensPerSecond ?? null, now());

                if (responseOutput) {
                    const response = responseOutput.finish(result,b.stream === true);
                    if (b.stream === true) res.end(); else json(res,200,response);
                    return;
                }
                if (b.stream === true) {
                    if (toolCalls.length && !sentToolDeltas)
                        chatChunk({ tool_calls: toolCalls.map((t, index) => ({ ...t, index })) }, null);
                    chatChunk({}, finish, usage);
                    res.end('data: [DONE]\n\n');
                }
                else
                    json(res, 200, { ...envelope, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: result.text || null, ...(result.reasoningContent ? {reasoning_content:result.reasoningContent} : {}), ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: finish }], usage });
            }
            catch (error) {
                if (repliedLoading || res.destroyed) return;
                if (!streamed && error instanceof AppError && ['TEMPLATE','STOP','REASONING','CHAT_PROTOCOL','MODEL_VARIANT'].includes(error.code)) throw error;
                const details = error as {
                    status?: number;
                    quota?: import('./adapters/types.ts').QuotaObservation;
                };
                if (error instanceof AppError && ['CREDIT_STATE','FORBIDDEN'].includes(error.code)) throw error;
                if (details.status === 429 && inferenceStarted && !receivedOutput && !streamed && remaining.length > 1 && !signal.aborted) {
                    exhaustedAccounts.add(resolved.account.id);
                    remaining = remaining.filter(routeId => family ? !exhaustedAccounts.has(this.store.require<ModelRoute>('model', routeId).accountId) : routeId !== route.id);
                    if (remaining.length) {
                        this.store.emit({ownerId:user.id,type:'routing.quota_fallback',data:{requestId,routeId:route.id}});
                        continue;
                    }
                }
                const status = details.status && details.status >= 400 && details.status <= 599 ? details.status : 502;
                if (streamed && responseOutput) {
                    responseOutput.fail(safeError(error)); res.end();
                } else if (streamed) {
                    chunk({ error: { message: safeError(error), type: 'upstream_error', code: status } });
                    res.end('data: [DONE]\n\n');
                }
                else {
                    if (details.quota?.retryAfterMs !== undefined)
                        res.setHeader('Retry-After', String(Math.ceil(details.quota.retryAfterMs / 1000)));
                    throw new AppError(status, 'UPSTREAM', safeError(error));
                }
            }
            finally {
                stopLoadingTimer();
                signal.removeEventListener('abort', stopLoadingTimer);
                stopHeartbeat();
                signal.removeEventListener('abort', stopHeartbeat);
                this.inFlightCount = Math.max(0, this.inFlightCount - 1);
                release();
            }
            return;
        }
    }

    broadcastTelemetry(): void {
        const router = new RouteRouter(this.catalog), telemetry = [...this.catalog.telemetry.values()];
        for (const user of this.store.all<User>('user')) {
            const allowed = new Set(this.catalog.accounts(user).map(a => a.providerId));
            this.store.events.emit('event', { id: 0, ownerId: user.id, type: 'telemetry', data: {
                telemetry, resourceUsage: this.scheduler.snapshot(), routeAvailability: router.availability(user),
                providerLoads: this.catalog.loadMonitor.snapshot(this.config.providers).filter(p => allowed.has(p.providerId))
            }, createdAt: now() });
        }
        if (this.config.publicDashboard !== false) this.store.events.emit('event', { id: 0, ownerId: 'guest', type: 'telemetry', data: { telemetry: publicTelemetry(telemetry), resourceUsage: this.scheduler.snapshot() }, createdAt: now() });
    }

    broadcastRouting(): void {
        const router = new RouteRouter(this.catalog), resourceUsage = this.scheduler.snapshot();
        const loads = this.catalog.loadMonitor.snapshot(this.config.providers);
        for (const user of this.store.all<User>('user')) {
            if (!this.streams.has(user.id)) continue;
            const allowed = new Set(this.catalog.accounts(user).map(a => a.providerId));
            this.store.events.emit('event', { id: 0, ownerId: user.id, type: 'routing.updated', data: {
                resourceUsage, routeAvailability: router.availability(user), providerLoads: loads.filter(p => allowed.has(p.providerId))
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
        this.acceptingRequests = true;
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
        this.loadTimer = setInterval(() => {
            this.broadcastRouting();
            if (hasLoadProbes) void this.catalog.loadMonitor.refresh(this.config.providers, this.shutdown.signal).catch(() => {});
        }, 2000);
        this.loadTimer.unref();
        this.catalogTimer = setInterval(() => {
            if (this.catalogRefresh) return;
            this.catalogRefresh = this.catalog.refreshDueAccount(AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(45_000)]))
                .then(account => { if (account && !this.shutdown.signal.aborted) this.catalogChanged(account); })
                .catch(() => {}).finally(() => { this.catalogRefresh = undefined; });
        }, 60_000);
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
        clearInterval(this.timer);
        if (this.loadTimer) clearInterval(this.loadTimer);
        if (this.catalogTimer) clearInterval(this.catalogTimer);
        this.shutdown.abort();
        await this.catalogRefresh;
        await Promise.allSettled([...this.indexing.values()].map(job=>job.done));
        for (const set of this.streams.values())
            for (const stream of set)
                stream.end();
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
    const app = new Application({ directory, config: loadConfig(file), staticDir });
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
