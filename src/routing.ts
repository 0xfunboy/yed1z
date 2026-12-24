import { localInferenceSource } from './inference-sources.ts';
import { DEFAULT_CONTEXT_WINDOW } from './shared/context-budget.ts';
import { accountsForModel } from './model-accounts.ts';
import { quotaReserveDenial, routeQuotaSignal } from './account-routing-policy.ts';
import type { Account, ModelRoute, Provider, User } from './contracts.ts';
import type { Catalog } from './catalog.ts';
import type { ChatAdmission } from './chat-activity.ts';
import { routeResources, type SeedProvider } from './config.ts';
import type { QueueWait, Reservation, SchedulePriority } from './scheduler.ts';
import { AppError } from './util.ts';
import type { RouteAvailability, RouteDecision, RoutePurpose } from './routing-types.ts';
import { currentLoad } from './inference-load.ts';
import type { LoadProbe, ProviderLoadObservation } from './load-types.ts';
import { freshRouteEstimate } from './route-cost.ts';
import { orderCandidates } from './routing/candidate-order.ts';
import { checkAutonomousResidency } from './routing/residency-preflight.ts';
import { lifecycleJournal, lifecycleResources } from './lifecycle-journal.ts';
import { setTimeout as delay } from 'node:timers/promises';
export type { RouteAvailability, RouteDecision, RoutePurpose } from './routing-types.ts';

import type { Candidate } from './routing/candidate.ts';
import { reserveQuotaAttempt, type InvokeWithCredit } from './quota-lease.ts';
import { accessPolicyDenial, isAccessQuarantined, type ProviderAccessUse } from './provider-access.ts';

export interface RouteRequirements {
    localOnly?: boolean;
    /** A coordinator-only constraint for automatic rotation after private host diagnostics. */
    privateSourceRouteId?: string;
    reservePercent?: number;
    /** Set by the trusted caller; missing intent cannot admit a personal runtime. */
    accessUse?: ProviderAccessUse;
    /** Reserve derives this from its strategy; callers cannot downgrade auto routing. */
    accessAccountRotation?: boolean;
    ownCodexOnly?: boolean;
    creditTokens?: number;
    plannedWorker?: {antigravityWriter: boolean};
    accountSelection?: 'same-model';
    /** The public API can explicitly pool an upstream model name across authorized HTTP providers. */
    familyScope?: 'provider' | 'api-model';
    purpose?: RoutePurpose;
    requiredCapabilities?: string[];
    imageAttachments?: boolean;
    minimumContextTokens?: number;
    /** Granted only after the caller has checked trusted role and local target. */
    nativeAllowed?: boolean;
    /** Direct text chat can run outside the project filesystem. */
    isolatedChat?: boolean;
    /** Trusted mission scope; every CLI dispatch also requires a current administrative grant. */
    isolatedMission?: boolean;
    minimumQualityTier?: number;
    reasoningSelection?: { providerId: string; model: string; effort: string };
}
export interface RoutingRequest extends RouteRequirements {
    user: User;
    /** Set only by the coordinator. Never used for scheduling or access decisions. */
    activity?: ChatAdmission;
    /** Trusted project context for fair scheduling; not a client-supplied grant. */
    projectId?: string;
    preferredRouteId: string;
    preferPrimaryWhenFree?: boolean;
    /** Keep the original model profile when reselecting after an upstream quota error. */
    originalRouteId?: string;
    /** Explicit user/project-approved pool. Never expanded to all visible models. */
    alternativeRouteIds?: string[];
    excludedAccountIds?: ReadonlySet<string>;
    strategy?: 'auto' | 'pinned';
    priority?: SchedulePriority;
    maxWaitMs?: number;
    signal: AbortSignal;
    onQueued?: (wait: QueueWait) => void;
    optimization?: 'ordered' | 'least-cost' | 'fastest';
    inputTokensEstimate?: number;
    outputTokensEstimate?: number;
    waitForExternal?: boolean;
    /** Only the coordinator's automatic chat wait may refresh missing telemetry. */
    refreshUnavailableLoad?: boolean;
    pauseForWorker?: boolean;
    automaticSwitch?: boolean;
    /** Coordinator-only, bound to the user's selection, never an inferred fallback. */
    explicitChatRouteId?: string;
}
export interface RouteReservation extends RouteDecision {
    route: ModelRoute;
    provider: Provider;
    account: Account;
    connection: ReturnType<Catalog['resolve']>['connection'];
    secret?: string;
    release: () => void;
    creditAttemptId: string;
    automaticSwitch?: boolean;
    invoke: InvokeWithCredit;
}

/** A Maya request can rotate accounts without changing its requested ablation setting. */
export function compatibleModelProfile(original: ModelRoute, candidate: ModelRoute): boolean {
    if (original.mayaAbliteration) return candidate.mayaAbliteration?.baseModel === original.mayaAbliteration.baseModel;
    return candidate.mayaAbliteration?.baseModel !== original.model;
}

/** Preserve the measured pause even if it appeared only after a local lease
 * was granted. A cooldown is a retry hint, never permission to start work. */
function unavailableError(candidate: Candidate, status: number): AppError {
    const issue = candidate.unavailable!;
    const error = new AppError(status, issue.code, issue.reason);
    const until = candidate.load?.protectionUntil;
    if (issue.code === 'EXTERNAL_BUSY' && until !== undefined) {
        const seconds = Math.ceil((until - Date.now()) / 1000);
        if (seconds >= 1 && seconds <= 600) {
            error.retryAfterSeconds = seconds;
            error.message += ' Riprova tra ' + seconds + (seconds === 1 ? ' secondo.' : ' secondi.');
        }
    }
    return error;
}

/** Selects and reserves an allowed route. It never sends a prompt or retries inference. */
export class RouteRouter {
    readonly catalog: Catalog;
    constructor(catalog: Catalog) { this.catalog = catalog; }

    // Both endpoints must be explicitly installed on this coordinator. A
    // catalogue label or an operator-created loopback URL is not sufficient.
    private managedLocal(route?:ModelRoute):boolean {
        const provider=route && this.catalog.store.get<Provider>('provider',route.providerId);
        return !!provider && provider.enabled && !provider.archivedAt && localInferenceSource(provider) &&
            this.catalog.config.providers.some(item=>item.id===provider.id && item.enabled && item.kind===provider.kind &&
                item.baseUrl===provider.baseUrl && localInferenceSource(item));
    }

    private currentActor(id: string): User {
        const user = this.catalog.store.require<User>('user', id);
        if (user.role === 'viewer') throw new AppError(403, 'FORBIDDEN', 'Il profilo lettore non può prenotare o avviare inferenza.');
        return user;
    }

    private permitsIsolatedChat(provider: Provider, account: Account, options: RouteRequirements): boolean {
        return options.isolatedChat === true && options.purpose === 'chat' && options.accessUse === 'interactive' &&
            this.catalog.isolatedConversationRoute(provider, account);
    }

    private permitsIsolatedMission(user: User, provider: Provider, account: Account, options: RouteRequirements): boolean {
        return options.isolatedMission === true && options.accessUse === 'orchestration' &&
            this.catalog.isolatedMissionAllowed(user,provider,account);
    }

    private candidate(user: User, route: ModelRoute, options: RouteRequirements = {}, queueLocalWork = false): Candidate {
        const provider = this.catalog.store.require<Provider>('provider', route.providerId);
        const stored = this.catalog.store.require<Account>('account', route.accountId);
        const account = { ...stored, quota: this.catalog.effectiveQuota(stored) };
        // Every route must retain the provider's own resource constraints. A route
        // override cannot remove either node of a configured distributed engine.
        route = this.catalog.withObservedCapabilities(route);
        const hardware = routeResources(route,this.catalog.config,provider);
        const native = provider.kind === 'codex' || provider.kind === 'antigravity';
        const accountGroup = 'account:' + account.id;
        const configured = provider.maxConcurrent ?? 4;
        const capacity = native || provider.claudeSubscription ? 1 : (Number.isSafeInteger(configured) && configured >= 1 && configured <= 16 ? configured : 1);
        this.catalog.scheduler.ensureGroup({ id: accountGroup, label: 'Account · ' + account.label, nodeIds: [], capacity }, true);
        const candidate: Candidate = { route, provider, account, groups: this.catalog.scheduler.routeGroups([...hardware,accountGroup],provider.id) };
        const deny = (code: string, reason: string, status: RouteAvailability['status'] = 'unavailable') => { candidate.unavailable = { code, reason, status }; return candidate; };
        if (!this.catalog.canUseAccount(user,account)) return deny('NOT_FOUND', 'Modello non disponibile.');
        if (options.privateSourceRouteId && route.id!==options.privateSourceRouteId &&
            (!this.managedLocal(this.catalog.store.get<ModelRoute>('model',options.privateSourceRouteId)) || !this.managedLocal(route)))
            return deny('INFRA_PRIVATE','Per le verifiche private il cambio automatico richiede due motori locali gestiti.');
        if (options.localOnly && !localInferenceSource(provider))
            return deny('LOCAL_ONLY','Questa conversazione utilizza esclusivamente modelli locali.');
        if (options.reasoningSelection && (provider.id !== options.reasoningSelection.providerId || route.model !== options.reasoningSelection.model
            || !route.supportedReasoningEfforts?.includes(options.reasoningSelection.effort)))
            return deny('REASONING', 'La rotta non offre il livello selezionato per questo modello.');
        const billingDenial = this.catalog.subscriptionDispatchDenial(provider, account) ?? this.catalog.codexBillingDenial(provider, account, user);
        if (billingDenial) {
            if (options.isolatedChat && this.catalog.chatQuotaLimited(route, provider, account)) candidate.quotaLimited = true;
            return deny('INCLUDED_USAGE_ONLY', billingDenial, 'disabled');
        }
        const isolatedMission = this.permitsIsolatedMission(user,provider,account,options);
        if (provider.kind === 'claude-cli' && !isolatedMission && (options.accessUse !== 'interactive' || options.purpose !== 'chat'))
            return deny('CLI_CONVERSATION_ONLY', 'Claude Code è disponibile nella chat personale della Control Room.');
        if (options.ownCodexOnly && provider.kind === 'codex' && (account.ownerId !== user.id || account.status !== 'ready'))
            return deny('PROVIDER_ACCESS_POLICY', 'La scelta automatica usa i profili Codex personali attivi del richiedente.');
        if (options.ownCodexOnly && this.catalog.config.includedUsageOnly && provider.kind === 'codex' && !account.codexIncludedUsage?.eligible)
            return deny('INCLUDED_USAGE_ONLY', 'La scelta automatica usa la quota inclusa attestata dal runtime Codex.');
        if (account.accessIssue) return deny(isAccessQuarantined(account) ? 'PROVIDER_SUSPENDED' : 'PROVIDER_AUTH_REQUIRED', account.accessIssue.message);
        const isolatedChat = this.permitsIsolatedChat(provider, account, options);
        const teamChat = isolatedChat && this.catalog.teamSubscription(user, provider, account);
        const accessDenied = accessPolicyDenial(provider, this.catalog.accountAccess(account, user), user.id, options.accessUse,
            options.accessAccountRotation || options.accountSelection === 'same-model', teamChat,
            {includedUsageOnly:this.catalog.config.includedUsageOnly,isolatedMissionAllowed:isolatedMission});
        if (accessDenied) return deny('PROVIDER_ACCESS_POLICY', accessDenied);
        if (!route.enabled || !provider.enabled) return deny('DISABLED', 'Connessione disabilitata.', 'disabled');
        if (this.catalog.isSaturated(route.id)) return deny('MODEL_CAPACITY', capacityMessage, 'cooldown');
        if (hardware.some(group => !this.catalog.scheduler.groups.has(group))) return deny('RESOURCE', 'Gruppo di risorse non configurato.');
        candidate.credit=this.catalog.credits.inspect(account,account.quota);
        if (route.archived || route.discoveryStatus === 'missing') return deny('DISABLED', 'Modello assente dal catalogo corrente.', 'disabled');
        const allowCodexPlanOverage = options.accessUse === 'interactive' && !options.accessAccountRotation
            && options.accountSelection !== 'same-model' && user.id === account.ownerId && !!this.catalog.codexExtraCreditsIdentity(provider, account);
        const quota = routeQuotaSignal(account, route, Date.now(), {allowCodexPlanOverage, provider,reservePercent:localInferenceSource(provider)?undefined:options.reservePercent});
        if (options.reservePercent && !localInferenceSource(provider) && quota.unit==='percent' &&
            quota.remaining!==undefined && quota.remaining<=options.reservePercent)
            return deny('QUOTA_RESERVE','Raggiunta la riserva personale del '+options.reservePercent+'%.','cooldown');
        const reserve = quotaReserveDenial(quota, route, provider);
        if (reserve) return deny('QUOTA_RESERVE', reserve + ' Attendi il ripristino o scegli un modello disponibile.', 'cooldown');
        if (account.quota?.cooldownUntil && Date.parse(account.quota.cooldownUntil) > Date.now()) return deny('QUOTA', 'Account in attesa di ripristino quota.', 'cooldown');
        if (quota.blocked)
            return deny('QUOTA', 'Quota utilizzabile esaurita o riserva configurata raggiunta per questo account e modello.', 'cooldown');
        const blocked=this.catalog.credits.denied(candidate.credit,options.creditTokens ?? 1);
        if (blocked) return deny('QUOTA',blocked,'cooldown');
        if (account.status === 'error') return deny('CONNECTION', 'Accesso alla connessione da verificare.');
        if (native && !['admin', 'operator'].includes(user.role)) return deny('TRUSTED_EXECUTION', 'La CLI richiede un operatore fidato.');
        if (provider.kind === 'antigravity' && !isolatedMission && options.plannedWorker && (options.purpose !== 'coder' || !options.plannedWorker.antigravityWriter))
            return deny('READ_ONLY_UNSUPPORTED','Il writer Antigravity richiede un worktree e permessi espliciti per file e comandi.');
        if (native && options.nativeAllowed === false && !isolatedChat && !isolatedMission) return deny('NATIVE_TARGET', 'Questa richiesta richiede un modello HTTP; la CLI necessita di un workspace locale autorizzato.');
        const isolatedText = isolatedChat || isolatedMission || this.catalog.config.isolatedAntigravityText === true && options.nativeAllowed === true && (options.purpose === 'chat' || options.purpose === 'primary');
        if (provider.kind === 'antigravity' && options.purpose && options.purpose !== 'coder' && !isolatedText) return deny('READ_ONLY_UNSUPPORTED', 'Antigravity è disponibile per task di sviluppo autorizzati; la sola lettura non è garantita dal runtime.');
        if (options.minimumQualityTier !== undefined && (freshRouteEstimate(route.routingEstimate)?.qualityTier ?? -1) < options.minimumQualityTier)
            return deny('QUALITY_TIER', 'Livello richiesto non attestato dalla configurazione corrente del modello.');
        const required = new Set(options.requiredCapabilities ?? []);
        if (options.imageAttachments && (native || provider.kind === 'claude-cli' && !provider.claudeSubscription ||
            !(route.effectiveCapabilities ?? route.capabilities).includes('vision')))
            return deny('ATTACHMENT_VISION', 'Scegli un modello che supporta le immagini allegate in YED1Z.');
        if (options.purpose === 'embedding') required.add('embedding');
        else if (options.purpose && !((route.effectiveCapabilities ?? route.capabilities).length === 0 && (!route.capabilitySource || route.capabilitySource === 'unknown'))) required.add('chat');
        if (options.purpose === 'coder' && !native && !isolatedMission) required.add('tools');
        if ([...required].some(capability => !(route.effectiveCapabilities ?? route.capabilities).includes(capability))) return deny('CAPABILITY', 'Capacità necessarie non dichiarate per questo modello.');
        if (options.minimumContextTokens !== undefined && (route.contextWindow ?? DEFAULT_CONTEXT_WINDOW) < options.minimumContextTokens)
            return deny('CONTEXT', 'Finestra di contesto insufficiente per questa richiesta.');
        try {
            lifecycleJournal(this.catalog.store).assertAvailable(lifecycleResources({
                nodeIds: [...route.nodeIds, ...provider.nodeIds], resourceGroupIds: [...route.resourceGroupIds, ...provider.resourceGroupIds]
            }, this.catalog.config));
        } catch (error) {
            if (!(error instanceof AppError)) throw error;
            // Join the coordinator queue behind its active cold launch. After the
            // grant, verify the journal again before returning this reservation.
            const queuedBehindLaunch = queueLocalWork && error.code === 'LIFECYCLE_BUSY' &&
                this.catalog.scheduler.inspect(hardware).busyResourceIds.length > 0;
            if (!queuedBehindLaunch) return deny(error.code, error.message, error.code === 'LIFECYCLE_BUSY' ? 'busy' : 'unavailable');
        }
        const constraint = this.externalLoad(provider.id, hardware);
        if (constraint) {
            candidate.load = constraint.load;
            // A node probe also counts work already owned by our scheduler.
            // Join its fair queue instead of polling outside it and losing each
            // brief gap between harness calls. This grants no engine access:
            // after the lease is granted, candidate() checks the fresh post-
            // release observation with queueLocalWork=false before dispatch.
            const queuedBehindWork = queueLocalWork && constraint.code === 'EXTERNAL_BUSY' &&
                this.catalog.scheduler.inspect(hardware).busyResourceIds.length > 0;
            if (!queuedBehindWork) return deny(constraint.code, constraint.reason, constraint.status);
        }
        return candidate;
    }

    private externalLoad(providerId: string, hardware: string[]): { code: string; reason: string; status: 'busy' | 'unavailable'; load?: ProviderLoadObservation } | undefined {
        const observations = (this.catalog as Catalog & { loadObservations?: Map<string, ProviderLoadObservation> }).loadObservations;
        let unknown: { code: string; reason: string; status: 'unavailable'; load?: ProviderLoadObservation } | undefined;
        for (const configured of this.relatedLoadTargets(providerId, hardware)) {
            const probe = (configured as typeof configured & { loadProbe?: LoadProbe }).loadProbe;
            if (!probe || configured.enabled === false) continue;
            const relatedGroups = this.catalog.config.resourceGroups.filter(group => configured.resourceGroupIds.includes(group.id) || group.nodeIds.some(node => configured.nodeIds.includes(node))).map(group => group.id);
            const shared = hardware.filter(group => relatedGroups.includes(group));
            const load = currentLoad(observations?.get(configured.id), probe);
            if (load?.status !== 'stale' && (load?.uncertainRequests ?? 0) > 0) return { code: 'NODE_QUARANTINED', status: 'unavailable', load, reason: 'Il nodo conserva un’operazione incerta: riconcilia l’esito prima di ammettere nuove richieste o cambiare modello.' };
            if (this.catalog.loadMonitor.needsReconciliation(configured.id)) {
                unknown ??= { code: 'LOAD_UNAVAILABLE', status: 'unavailable', load, reason: 'La precedente prenotazione è terminata; serve una lettura aggiornata del carico prima della nuova ammissione.' };
                continue;
            }
            const exclusive = (configured.id === providerId ? hardware : shared).some(group => this.catalog.scheduler.groups.get(group)?.capacity === 1);
            // A veto on a different cold recipe is not a veto on the device.
            // Active leases and queue or physical pressure always take priority.
            const siblingSwitch = configured.id !== providerId && load?.switchProtection &&
                !load.protection && !load.queuedRequests && load.capacity === 1;
            if (load && load.status !== 'stale' && load.observedAt &&
                ((exclusive && (load.activeRequests ?? 0) > 0) || (load.status === 'busy' && !siblingSwitch)))
                return { code: 'EXTERNAL_BUSY', status: 'busy', load, reason: load.protection || load.switchProtection ? load.reason : 'Le risorse condivise segnalano richieste attive o in coda: attendo prima di una nuova ammissione.' };
            if (!load || load.status === 'unknown' || load.status === 'stale') unknown ??= {
                code: 'LOAD_UNAVAILABLE', status: 'unavailable', load,
                reason: load?.status === 'stale' ? 'Il dato di carico del motore è scaduto; attendo una nuova verifica.' : 'Il carico del motore configurato non è verificabile; attendo il probe prima di usare o commutare le risorse.'
            };
        }
        return unknown;
    }

    private relatedLoadTargets(providerId: string, hardware: string[]): SeedProvider[] {
        return this.catalog.config.providers.filter(provider => provider.enabled !== false && provider.loadProbe && (provider.id === providerId ||
            this.catalog.config.resourceGroups.some(group => hardware.includes(group.id) && (provider.resourceGroupIds.includes(group.id) || group.nodeIds.some(node => provider.nodeIds.includes(node))))));
    }

    private reconcile(candidates: Candidate[], signal: AbortSignal, remainingMs: number): Promise<void> | undefined {
        const targets = new Map<string, SeedProvider>();
        for (const candidate of candidates) {
            // Never contact an endpoint for a route already denied by ACL, quota,
            // capabilities or configuration, even if it was explicitly listed.
            if (candidate.unavailable && !['EXTERNAL_BUSY', 'LOAD_UNAVAILABLE'].includes(candidate.unavailable.code)) continue;
            for (const target of this.relatedLoadTargets(candidate.provider.id, candidate.groups))
                if (this.catalog.loadMonitor.needsReconciliation(target.id)) targets.set(target.id, target);
        }
        if (!targets.size) return;
        const unavailable = () => new AppError(503, 'LOAD_UNAVAILABLE', 'Impossibile verificare il carico dopo la precedente prenotazione entro il limite di attesa. Riprova o scegli un’alternativa.');
        if (remainingMs <= 0) return Promise.reject(unavailable());
        const bounded = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, remainingMs))]);
        return this.catalog.loadMonitor.reconcile([...targets.values()], bounded).catch(error => {
            if (signal.aborted) throw error;
            throw unavailable();
        });
    }

    private describe(candidate: Candidate): RouteAvailability {
        const { route, account, groups, unavailable } = candidate;
        const inspection = this.catalog.scheduler.inspect(groups);
        const base: RouteAvailability = {
            ...(candidate.credit?.length ? {credit:candidate.credit} : {}),
            routeId: route.id,
            status: 'unknown',
            activeCount: inspection.activeCount,
            queueCount: inspection.queueCount,
            resourceGroupIds: groups.filter(id => !id.startsWith('account:')),
            busyResourceIds: inspection.busyResourceIds.filter(id => !id.startsWith('account:')),
            busyResourceLabels: inspection.busyResourceIds.map(id => this.catalog.scheduler.groups.get(id)?.label ?? id),
            ...(inspection.oldestWaitMs !== undefined ? { oldestWaitMs: inspection.oldestWaitMs } : {}),
            reason: 'Capacità del coordinator disponibile; accesso al provider non ancora verificato.',
            observedAt: new Date().toISOString(),
            source: 'coordinator'
        };
        if (unavailable) return {
            ...base, status: unavailable.status, reason: unavailable.reason,
            ...(['LOAD_UNAVAILABLE','NODE_QUARANTINED','LIFECYCLE_UNCERTAIN'].includes(unavailable.code) ? {engineUnavailable:true as const} : {}),
            ...(unavailable.code === 'LIFECYCLE_UNCERTAIN' ? {lifecycleUncertain: true as const} : {}),
            ...(candidate.quotaLimited || ['QUOTA', 'QUOTA_RESERVE'].includes(unavailable.code) ? {quotaLimited: true as const} : {}),
            source: unavailable.status === 'cooldown' || ['EXTERNAL_BUSY', 'LOAD_UNAVAILABLE', 'NODE_QUARANTINED'].includes(unavailable.code) ? 'provider' : 'configuration',
            ...(candidate.load ? { observedAt: candidate.load.observedAt ?? candidate.load.lastAttemptAt } : {}),
            ...(candidate.load?.activeRequests !== undefined ? { externalActiveRequests: candidate.load.activeRequests } : {}),
            ...(candidate.load?.queuedRequests !== undefined ? { externalQueuedRequests: candidate.load.queuedRequests } : {}),
            ...(unavailable.code === 'EXTERNAL_BUSY' ? {
                busyResourceIds: groups.filter(group => !group.startsWith('account:')),
                busyResourceLabels: groups.filter(group => !group.startsWith('account:')).map(group => this.catalog.scheduler.groups.get(group)?.label ?? group)
            } : {}),
            ...(unavailable.status === 'cooldown' && account.quota?.cooldownUntil ? { cooldownUntil: account.quota.cooldownUntil, observedAt: account.quota.observedAt } : {})
        };
        if (inspection.busyResourceIds.length || inspection.queueCount) return {
            ...base, status: 'busy', reason: inspection.busyResourceIds.length ? 'Risorse o concorrenza account occupate da richieste in corso.' : 'Richieste precedenti in attesa sulle stesse risorse.'
        };
        if (!(route.effectiveCapabilities ?? route.capabilities).length && (!route.capabilitySource || route.capabilitySource === 'unknown')) return { ...base, reason: 'Capacità del modello non dichiarate dal provider; la chat può essere provata senza dichiararle verificate.' };
        if (account.status === 'ready') return { ...base, status: 'available', reason: 'Capacità del coordinator disponibile. La risposta del provider viene verificata all’invio.' };
        return base;
    }

    /** Synchronous coordinator observations. Reuse only this user's ACL-filtered
     * models from the same synchronous projection. GPU% is never capacity. */
    availability(user: User, options: RouteRequirements = {}, models: readonly ModelRoute[] = this.catalog.models(user)): RouteAvailability[] {
        return models.map(route => this.describe(this.candidate(user, route, options)));
    }

    reserve(request: RoutingRequest): Promise<RouteReservation> {
        if (!request.activity) return this.acquire(request);
        return this.catalog.chatActivity.track(request.activity, request.user.id, queued =>
            this.acquire({...request,onQueued:wait=>{queued(wait); request.onQueued?.(wait);}}));
    }

    private async acquire(request: RoutingRequest): Promise<RouteReservation> {
        const { signal } = request;
        signal.throwIfAborted();
        const strategy = request.strategy ?? 'pinned';
        if (!['auto', 'pinned'].includes(strategy)) throw new AppError(400, 'ROUTING', 'Strategia di routing non valida.');
        if (request.minimumContextTokens !== undefined && (!Number.isSafeInteger(request.minimumContextTokens) || request.minimumContextTokens < 0))
            throw new AppError(400, 'CONTEXT', 'Dimensione del contesto non valida.');
        if ((request.alternativeRouteIds?.length ?? 0) > 32) throw new AppError(400, 'ROUTING', 'Troppe alternative di routing.');
        if (request.optimization !== undefined && !['ordered', 'least-cost', 'fastest'].includes(request.optimization)) throw new AppError(400, 'ROUTING', 'Ottimizzazione non valida.');
        for (const [value, maximum] of [[request.inputTokensEstimate, 10_000_000], [request.outputTokensEstimate, 1_000_000], [request.minimumQualityTier, 10]] as const)
            if (value !== undefined && (!Number.isSafeInteger(value) || value < 0 || value > maximum)) throw new AppError(400, 'ROUTING', 'Stima o livello del routing non valido.');
        const maxWaitMs = request.maxWaitMs ?? (request.purpose === 'chat' ? 8000 : 30000);
        if (!Number.isSafeInteger(maxWaitMs) || maxWaitMs < 0 || maxWaitMs > 300000) throw new AppError(400, 'ROUTING', 'Attesa massima non valida.');
        const started = Date.now();
        const refreshLoad = request.purpose==='chat' && request.waitForExternal && request.refreshUnavailableLoad;
        const maxRefreshes = 8;
        let refreshes = 0;
        const family = request.accountSelection === 'same-model';
        if (family && (strategy !== 'auto' || request.alternativeRouteIds?.length)) throw new AppError(400, 'ROUTING', 'La selezione del modello consente solo i suoi account.');
        const automaticSwitch=request.automaticSwitch ?? (strategy==='auto' && !family);
        // Smart fallback is compatible with a manual first choice. Only that
        // route may use the same cold-start path as a pinned chat.
        const explicit = request.purpose==='chat' && request.explicitChatRouteId===request.preferredRouteId
            ? request.explicitChatRouteId : undefined;
        const autonomous = (routeId: string) => automaticSwitch && routeId!==explicit;
        const ids = [...new Set([request.preferredRouteId, ...(strategy === 'auto' ? request.alternativeRouteIds ?? [] : [])])];
        const options: RouteRequirements = { ...request, nativeAllowed: request.nativeAllowed ?? false,
            accessAccountRotation: strategy === 'auto' || family || !!request.alternativeRouteIds?.length };
        let lastFailure: AppError | undefined;
        let requireFullPreflight = false;
        const excluded = new Set<string>();
        const order = (entries: Candidate[]) => orderCandidates(entries, {
            ...request, strategy, family, preferAvailableRouteId: request.preferPrimaryWhenFree ? request.preferredRouteId : undefined
        }, candidate => this.describe(candidate).status, entry => {
            const configured = this.catalog.config.providers.find(provider => provider.id === entry.provider.id);
            const observation = configured?.loadProbe ? currentLoad(this.catalog.loadObservations.get(entry.provider.id), configured.loadProbe) : undefined;
            return observation?.status === 'available' && observation.residentModel === entry.route.model;
        });
        const needsResidency = (candidate: Candidate) => autonomous(candidate.route.id) && this.catalog.config.providers.some(provider =>
            provider.id === candidate.provider.id && provider.residency && provider.activation);
        while (true) {
            signal.throwIfAborted();
            let user = this.currentActor(request.user.id);
            const visible = new Map(this.catalog.models(user).map(route => [route.id, route]));
            const original = visible.get(request.originalRouteId ?? request.preferredRouteId);
            if (!original || !visible.has(request.preferredRouteId)) throw new AppError(404, 'NOT_FOUND', 'Modello non disponibile.');
            const originalAccount = this.catalog.store.require<Account>('account', original.accountId);
            // An enforcement/authentication failure is not a quota routing signal.
            // A suspended preferred identity cannot silently select its neighbour.
            this.catalog.assertAccessAvailable(originalAccount);
            const originalProvider = this.catalog.store.require<Provider>('provider', original.providerId);
            if (['codex','antigravity'].includes(originalProvider.kind) && !['admin','operator'].includes(user.role))
                throw new AppError(403,'TRUSTED_EXECUTION','La CLI richiede un operatore fidato.');
            const isolatedMission=this.permitsIsolatedMission(user,originalProvider,originalAccount,options);
            if (['codex','antigravity'].includes(originalProvider.kind) && options.nativeAllowed === false && !this.permitsIsolatedChat(originalProvider, originalAccount, options) && !isolatedMission)
                throw new AppError(409,'NATIVE_TARGET','Questa richiesta richiede un modello HTTP; la CLI necessita di un workspace locale autorizzato.');
            const subscriptionDenial = this.catalog.subscriptionDispatchDenial(originalProvider, originalAccount)
                ?? this.catalog.codexBillingDenial(originalProvider, originalAccount, user);
            if (subscriptionDenial) throw new AppError(409, 'INCLUDED_USAGE_ONLY', subscriptionDenial);
            const denied = accessPolicyDenial(originalProvider, this.catalog.accountAccess(originalAccount, user), user.id,
                options.accessUse, options.accessAccountRotation,
                this.permitsIsolatedChat(originalProvider, originalAccount, options) && this.catalog.teamSubscription(user, originalProvider, originalAccount),
                {includedUsageOnly:this.catalog.config.includedUsageOnly,isolatedMissionAllowed:isolatedMission});
            if (denied) throw new AppError(403, 'PROVIDER_ACCESS_POLICY', denied);
            // A fallback from a shared project may belong to another user. Filter
            // it privately; do not reveal that account or its reason for denial.
            const allowedIds = family ? accountsForModel(this.catalog, original, visible.values(), request.familyScope).map(route => route.id) : ids;
            let candidates = allowedIds.flatMap(id => {
                const route = visible.get(id);
                if (!route || request.excludedAccountIds?.has(route.accountId) || excluded.has(id) || !compatibleModelProfile(original, route)) return [];
                return [this.candidate(user, route, options, true)];
            });
            // An already admissible approved alternative should not wait for a
            // different engine's reconciliation. Pinned work has no such escape.
            const immediate = candidates.some(candidate => {
                if (candidate.unavailable) return false;
                const inspection = this.catalog.scheduler.inspect(candidate.groups);
                return !inspection.busyResourceIds.length && !inspection.queueCount;
            });
            const reconciliation = immediate ? undefined : this.reconcile(candidates, signal, maxWaitMs - (Date.now() - started));
            if (reconciliation) {
                await reconciliation;
                signal.throwIfAborted();
                user = this.currentActor(request.user.id);
                candidates = candidates.map(candidate => this.candidate(user, this.catalog.store.require<ModelRoute>('model', candidate.route.id), options, true));
            }
            // A strictly preferred, free unmanaged candidate already satisfies
            // the policy. Inferior cold alternatives need no speculative GET.
            // Acquire only that candidate; never admit an unverified alternative.
            let eligible = order(candidates.filter(candidate => !candidate.unavailable));
            const preferred = eligible[0];
            const inspection = preferred && this.catalog.scheduler.inspect(preferred.groups);
            const immediateOnly = Boolean(automaticSwitch && !requireFullPreflight && preferred && !needsResidency(preferred)
                && !inspection!.busyResourceIds.length && !inspection!.queueCount && eligible.some(needsResidency));
            if (automaticSwitch && !immediateOnly) {
                const preflight = checkAutonomousResidency(candidates.filter(c=>autonomous(c.route.id)), this.catalog, signal, started + maxWaitMs);
                if (preflight) await preflight;
            }
            eligible = immediateOnly ? [preferred] : order(candidates.filter(candidate => !candidate.unavailable));
            if (!eligible.length) {
                const blocked = candidates.find(c => c.route.id === request.preferredRouteId) ?? candidates[0];
                const issue = blocked?.unavailable;
                // A stale reading is neither a busy engine nor a free slot.
                // Probe only permitted candidates, outside any GPU reservation.
                // Re-enter candidate selection after each sample to recheck ACL,
                // quota, lifecycle, release barriers and the full hardware group.
                const missing = candidates.filter(c=>c.unavailable?.code==='LOAD_UNAVAILABLE');
                const left = maxWaitMs - (Date.now() - started);
                if (refreshLoad && missing.length && refreshes < maxRefreshes && left > 0) {
                    const backoff = refreshes ? Math.min(8000, 500 * 2 ** (refreshes-1)) : 0;
                    refreshes++;
                    try { request.onQueued?.({queuedAt:new Date(started).toISOString(),waitedMs:Date.now()-started,
                        position:0,positionKnown:false,source:'engine',refreshingLoad:true,
                        candidateIds:missing.map(c=>c.route.id),busyResourceIds:[]}); } catch {}
                    const bounded = AbortSignal.any([signal,AbortSignal.timeout(left)]);
                    try {
                        if (backoff) await delay(backoff,undefined,{signal:bounded});
                        const targets = missing.flatMap(c=>this.relatedLoadTargets(c.provider.id,c.groups));
                        await this.catalog.loadMonitor.sampleNow(targets,bounded);
                    } catch(error) { signal.throwIfAborted(); if (!bounded.aborted) throw error; }
                    if (Date.now() - started < maxWaitMs) continue;
                }
                if (request.waitForExternal && candidates.some(candidate => ['EXTERNAL_BUSY','LIFECYCLE_BUSY','RESIDENCY_WAIT'].includes(candidate.unavailable?.code ?? '')) && Date.now() - started < maxWaitMs) {
                    const waiting = candidates.filter(candidate => ['EXTERNAL_BUSY','LIFECYCLE_BUSY','RESIDENCY_WAIT'].includes(candidate.unavailable?.code ?? ''));
                    const remaining = maxWaitMs - (Date.now() - started);
                    // Describe only the requested route's verified veto. Never
                    // attribute a sibling model's cold-start pause to this one.
                    const load = issue?.code === 'EXTERNAL_BUSY' ? blocked.load : undefined;
                    try { request.onQueued?.({
                        queuedAt:new Date(started).toISOString(),waitedMs:Date.now()-started,position:0,positionKnown:false,
                        source:waiting.some(candidate=>candidate.unavailable?.code==='EXTERNAL_BUSY')?'engine':'coordinator',
                        ...(load?.protection || load?.switchProtection ? {protectionReason:load.reason} : {}),
                        candidateIds:waiting.map(candidate=>candidate.route.id),
                        busyResourceIds:[...new Set(waiting.flatMap(candidate=>candidate.groups.filter(id=>!id.startsWith('account:'))))]
                    }); } catch {}
                    const bounded = AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,remaining))]);
                    try {
                        await delay(Math.min(250,remaining),undefined,{signal:bounded});
                        await this.catalog.loadMonitor.sampleNow(waiting.filter(candidate=>candidate.unavailable?.code==='EXTERNAL_BUSY').flatMap(candidate=>this.relatedLoadTargets(candidate.provider.id,candidate.groups)),bounded);
                    } catch(error) { signal.throwIfAborted(); if (!bounded.aborted) throw error; }
                    if (Date.now()-started < maxWaitMs) continue;
                }
                if (refreshLoad && issue?.code==='LOAD_UNAVAILABLE' && refreshes)
                    throw new AppError(503,'LOAD_UNAVAILABLE','Il motore non ha fornito un dato di carico valido entro il tempo di attesa. I risultati già ricevuti sono salvati.');
                if (issue) throw unavailableError(blocked, ['QUOTA', 'QUOTA_RESERVE'].includes(issue.code) ? 429 : ['MODEL_CAPACITY', 'EXTERNAL_BUSY', 'LOAD_UNAVAILABLE', 'LIFECYCLE_BUSY','RESIDENCY_WAIT'].includes(issue.code) ? 503 : 409);
                throw lastFailure ?? new AppError(409, 'NO_ROUTE', 'Nessun modello autorizzato compatibile con questa richiesta.');
            }
            let lease: Reservation;
            try {
                lease = await this.catalog.scheduler.acquireAny(eligible.map(candidate => ({ id: candidate.route.id, groups: candidate.groups, provider:candidate.provider.id })), signal, {
                    scope: { userId: request.user.id, projectId: request.projectId },
                    priority: request.priority ?? (request.purpose === 'chat' ? 'interactive' : 'normal'),
                    maxWaitMs: immediateOnly ? 0 : Math.max(0, maxWaitMs - (Date.now() - started)),
                    pauseForWorker: request.pauseForWorker,
                    onQueued: request.onQueued
                });
            } catch (error) {
                if (!signal.aborted && immediateOnly && error instanceof AppError && error.code === 'QUEUE_TIMEOUT') {
                    requireFullPreflight = true;
                    continue;
                }
                throw error;
            }
            try {
                signal.throwIfAborted();
                user = this.currentActor(request.user.id);
                // Quota/ACL/config can change while the request waits. Recheck
                // after the atomic grant, before handing out credentials.
                const current = this.catalog.store.require<ModelRoute>('model', lease.choiceId);
                let candidate = this.candidate(user, current, options);
                const reconciliation = this.reconcile([candidate], signal, maxWaitMs - (Date.now() - started));
                if (reconciliation) {
                    await reconciliation;
                    signal.throwIfAborted();
                    user = this.currentActor(request.user.id);
                    candidate = this.candidate(user, this.catalog.store.require<ModelRoute>('model', lease.choiceId), options);
                }
                if (candidate.unavailable) throw unavailableError(candidate, ['QUOTA', 'QUOTA_RESERVE'].includes(candidate.unavailable.code) ? 429 : ['MODEL_CAPACITY', 'EXTERNAL_BUSY', 'LOAD_UNAVAILABLE'].includes(candidate.unavailable.code) ? 503 : 409);
                if (family && !accountsForModel(this.catalog, original, [candidate.route], request.familyScope).length) throw new AppError(409, 'DISABLED', 'Il modello è cambiato durante l’attesa.');
                const grantedGroups = eligible.find(item => item.route.id === lease.choiceId)!.groups;
                if (candidate.groups.length !== grantedGroups.length || candidate.groups.some(group => !grantedGroups.includes(group))) {
                    lease.release();
                    requireFullPreflight = true;
                    if (Date.now() - started >= maxWaitMs) throw new AppError(503, 'QUEUE_TIMEOUT', 'Le risorse del modello sono cambiate durante l’attesa. Riprova.');
                    continue;
                }
                const mission=this.permitsIsolatedMission(user,candidate.provider,candidate.account,options);
                const resolved = this.catalog.resolve(user, lease.choiceId,{isolatedMission:mission});
                const switched = lease.choiceId !== request.preferredRouteId;
                const estimate = eligible.find(item => item.route.id === lease.choiceId)?.estimate;
                const credit = reserveQuotaAttempt(this.catalog,user.id,candidate.account,current.id,request.creditTokens ?? 1,signal,
                    { use: options.accessUse, automaticSelection: options.accessAccountRotation, isolatedMission:mission,
                        isolatedChat: this.permitsIsolatedChat(candidate.provider, candidate.account, options) });
                let released = false;
                return {
                    automaticSwitch:autonomous(current.id), creditAttemptId:credit.id, invoke:credit.invoke,
                    ...resolved, release: () => {
                        if (released) return;
                        released = true;
                        // Mark before waking another queued reservation. A busy
                        // sample taken during this lease must be read again.
                        try { credit.release(); this.catalog.loadMonitor.afterRelease(this.relatedLoadTargets(candidate.provider.id, candidate.groups).map(provider => provider.id)); }
                        finally { lease.release(); }
                    },
                    ...(family ? {accountDecision: {accountId: candidate.account.id, quota: routeQuotaSignal(candidate.account, candidate.route, Date.now(), {provider: candidate.provider}), priority: candidate.route.accountRouting?.priority ?? 50}} : {}),
                    requestedRouteId: request.preferredRouteId, chosenRouteId: lease.choiceId, switched,
                    waitMs: Math.max(0, Date.now() - started),
                    ...(estimate ? { estimate } : {}),
                    reason: family ? 'Account autorizzato selezionato per questo modello in base a disponibilità, quota e priorità.' : estimate && estimate.candidatesCompared > 1 ? (estimate.policy === 'least-cost' ? 'Costo stimato minore fra le alternative ammesse con stime confrontabili; capacità e quote rispettate.' : 'Caricamento e generazione stimati più rapidi fra le alternative ammesse con misure confrontabili.') : switched ? 'Scelta un’alternativa autorizzata compatibile con le risorse e le quote disponibili.' : lease.waitMs > 0 ? 'Modello selezionato prenotato dopo l’attesa delle risorse.' : 'Modello selezionato prenotato.'
                };
            } catch (error) {
                lease.release();
                if (signal.aborted) throw error;
                if (refreshLoad && error instanceof AppError && error.code==='LOAD_UNAVAILABLE' &&
                    refreshes < maxRefreshes && Date.now()-started < maxWaitMs) continue;
                if (request.waitForExternal && error instanceof AppError && error.code === 'EXTERNAL_BUSY' && Date.now()-started < maxWaitMs) continue;
                if (strategy !== 'auto' || !(error instanceof AppError) || !['QUOTA', 'QUOTA_RESERVE', 'DISABLED', 'CONNECTION', 'CAPABILITY', 'CONTEXT', 'NOT_FOUND', 'NATIVE_TARGET', 'TRUSTED_EXECUTION', 'READ_ONLY_UNSUPPORTED', 'QUALITY_TIER', 'EXTERNAL_BUSY', 'LOAD_UNAVAILABLE'].includes(error.code)) throw error;
                lastFailure = error;
                excluded.add(lease.choiceId);
                if (Date.now() - started >= maxWaitMs) throw error;
            }
        }
    }
}
import { capacityMessage } from './provider-capacity.ts';
