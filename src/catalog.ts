import { profileAliases } from './model-aliases.ts';
import { routeTopology } from './model-identity.ts';
import { routeQuotaSignal, usesSubscriptionQuota } from './account-routing-policy.ts';
import { workspaceEffects } from './resource-quarantine.ts';
import path from 'node:path';
import { antigravitySuggestedLabel, bindAntigravityProfile, privateRuntimeDirectory } from './adapters/antigravity-profile.ts';
import { antigravityGroupedQuota, type AntigravityUsageCheck } from './adapters/antigravity-usage.ts';
import { inspectClaudeSubscriptionUsage, isClaudeConsoleKey } from './adapters/claude-cli.ts';
import { observedWindows, statusUsage, windowKey, type UsageAttempt } from './subscription-usage.ts';
import { claudeDefaultWindow, CodexModelWindows } from './adapters/model-windows.ts';
import { discoverModels,embed,inspectNative,loginNative,sampleTelemetry } from './adapters/index.ts';
import { LifecycleNotAdmitted,ensureHttpEngine,isEngineReady,waitEngineReady } from './adapters/lifecycle.ts';
import { observedLink,sampleLink,type LinkMeasurement } from './adapters/link-telemetry.ts';
import { inspectAntigravityUsage, nativeAccountBusy } from './adapters/native.ts';
import { normalizeTelemetry } from './adapters/telemetry.ts';
import type { AdapterConnection,InferenceResult,QuotaObservation } from './adapters/types.ts';
import { managedWindow, type Config, type SeedProvider } from './config.ts';
import { ConnectionHealth } from './connection-health.ts';
import type { Account,Bootstrap,Metrics,ModelRoute,NetworkLink,Project,Provider,Quota,Telemetry,User } from './contracts.ts';
import { claudeModelVersion,teamModelProfiles,teamProvider,type TeamProvider } from './shared/team-models.ts';
import { acquireGitLifecycleFence } from './execution/git-lifecycle.ts';
import { assertWorkspaceNotQuarantined,execute } from './execution/index.ts';
import { combineObservation } from './hardware-observations.ts';
import { InferenceLoadMonitor } from './inference-load.ts';
import { inferenceSourceAllowed, localInferenceSource } from './inference-sources.ts';
import { builtInLocalReasoning } from './model-reasoning.ts';
import { orderedReasoningEfforts } from './shared/reasoning.ts';
import { lifecycleJournal,lifecycleResources,recoverStoppedStartup } from './lifecycle-journal.ts';
import type { ProviderLoadObservation } from './load-types.ts';
import { QuotaCredits } from './quota-credit.ts';
import { effectiveAccessPolicy, isAccessQuarantined, providerAccessFailure } from './provider-access.ts';
import { residencyFence } from './residency.ts';
import { LocalQueryCache } from './local-query-cache.ts';
import { RouteRouter } from './routing.ts';
import { ChatActivity } from './chat-activity.ts';
import { Scheduler } from './scheduler.ts';
import { Store } from './store.ts';
import { AppError,assert,hash,id,now,safeError } from './util.ts';
function profileWindow(provider: SeedProvider | undefined, profile: {model:string;contextWindow?:number}, old?: ModelRoute, observed?: number) {
    const ceiling = managedWindow(provider,profile.model);
    if (!ceiling) return observed ?? old?.contextWindow ?? profile.contextWindow;
    return Math.min(ceiling, old?.operatorContextWindow ?? ceiling, observed ?? ceiling);
}

export class Catalog {
    media?: Pick<import('./media.ts').MediaService, 'models' | 'generate' | 'list' | 'latest' | 'get' | 'file'>;
    readonly chatActivity = new ChatActivity();
    private readonly queryCache = new LocalQueryCache();
    private readonly codexWindows = new CodexModelWindows();
    private readonly saturatedRoutes = new Map<string, number>();
    markSaturated(routeId: string): void { this.saturatedRoutes.set(routeId, Date.now() + 90_000); }
    isSaturated(routeId: string): boolean {
        const until = this.saturatedRoutes.get(routeId);
        if (until === undefined || until > Date.now()) return until !== undefined;
        this.saturatedRoutes.delete(routeId);
        return false;
    }
    readonly credits: QuotaCredits;
    store: Store;
    config: Config;
    scheduler: Scheduler;
    telemetry = new Map<string, Telemetry>();
    linkTelemetry = new Map<string, LinkMeasurement>();
    private nodeSources = new Map<string, string>();
    private linkSources = new Map<string, string>();
    loadObservations = new Map<string, ProviderLoadObservation>();
    loadMonitor = new InferenceLoadMonitor(this.loadObservations);
    refreshing?: Promise<Telemetry[]>;
    private readonly inspectingAccounts = new Set<string>();
    private readonly checkedAcpWindows = new Set<string>();
    private readonly usageAttempts = new Map<string, UsageAttempt>();
    readonly shutdown?: AbortSignal;
    constructor(store: Store, config: Config, scheduler: Scheduler, shutdown?: AbortSignal) {
        this.shutdown = shutdown;
        shutdown?.addEventListener('abort', () => this.queryCache.clear(), { once: true });
        this.store = store; this.credits = new QuotaCredits(store); this.config = config; this.scheduler = scheduler;
        // Scope last-known readings to the configured source, including changes
        // to the SSH destination when a logical node ID is reused.
        for (const node of config.nodes.filter(n => n.telemetry)) {
            const target = config.targets.find(t => t.id === node.telemetry?.targetId);
            const source = hash(JSON.stringify([node.host, node.telemetry, target?.kind, target?.sshHost, target?.sshPort]));
            this.nodeSources.set(node.id, source);
            const old = this.restore<Telemetry>('node', node.id, source);
            if (old) this.telemetry.set(node.id, { ...old, status: 'stale' });
        }
        for (const link of config.links) {
            const local = config.targets.some(t => t.nodeId === link.from && t.kind === 'local');
            if (!local || !link.address) continue;
            const source = hash(JSON.stringify([link.from, link.to, link.address]));
            this.linkSources.set(link.id, source);
            const old = this.restore<LinkMeasurement>('link', link.id, source);
            if (old) this.linkTelemetry.set(link.id, { ...old, rttStatus: 'stale' });
        }
    }
    private restore<T>(kind: string, id: string, source: string): T | undefined {
        const row = this.store.db.prepare('SELECT sample FROM hardware_observations WHERE kind=? AND id=? AND source=?').get(kind, id, source);
        if (typeof row?.sample === 'string') return JSON.parse(row.sample) as T;
    }
    private persist(kind: string, id: string, source: string, sample: Telemetry | LinkMeasurement) {
        this.store.db.prepare('INSERT INTO hardware_observations(kind,id,source,sample) VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET source=excluded.source,sample=excluded.sample')
            .run(kind, id, source, JSON.stringify(sample));
    }
    measuredLinks(includeSubnet = false): NetworkLink[] {
        return this.config.links.map(({ id, from, to, address, label, status }) => {
            const node = this.telemetry.get(from), interfaces = node?.details?.network;
            const { subnet, rxBytesPerSecond, txBytesPerSecond } = address && node?.quality === 'measured' && Array.isArray(interfaces)
                ? observedLink(address, interfaces) : {};
            const trafficObservedAt = node?.status === 'online' && node.observedAt &&
                Date.now() - Date.parse(node.observedAt) <= this.config.telemetryIntervalMs * 2 + 5000 &&
                (rxBytesPerSecond !== undefined || txBytesPerSecond !== undefined) ? node.observedAt : undefined;
            return { id, from, to, address, label, status, ...this.linkTelemetry.get(id),
                ...(trafficObservedAt && { rxBytesPerSecond, txBytesPerSecond, trafficObservedAt }),
                ...(includeSubnet && subnet && { subnet, subnetObservedAt: node?.observedAt }) };
        });
    }
    private async refreshLinks(signal: AbortSignal) {
        await Promise.allSettled(this.config.links.map(async link => {
            const source = this.linkSources.get(link.id);
            if (!source || !link.address) return;
            const reading = await sampleLink(link.address, signal);
            const combined = { ...this.linkTelemetry.get(link.id), ...reading };
            this.linkTelemetry.set(link.id, combined);
            if (reading.rttObservedAt || reading.speedObservedAt) this.persist('link', link.id, source, combined);
        }));
    }
    private matchesMayaConfig(route: ModelRoute): boolean {
        const configured = this.config.providers.find(p => p.id === route.providerId)?.models?.find(m => m.model === route.model);
        return route.mayaAbliteration?.baseModel === configured?.mayaAbliteration?.baseModel;
    }
    sourceAllowed(provider: Pick<Provider, 'id' | 'kind' | 'tag' | 'baseUrl' | 'archivedAt' | 'claudeSubscription'>): boolean {
        const { cliAndLocalOnly, includedUsageOnly } = this.config;
        if (provider.archivedAt) return false;
        if (provider.kind === 'claude-cli') {
            const seed = this.config.providers.find(item => item.id === provider.id && item.enabled && item.kind === provider.kind);
            if (seed?.claudePersonalProfile?.extraUsageDisabled === true)
                return provider.claudeSubscription === true || provider === seed;
            if (provider.claudeSubscription) return false;
        }
        if (!inferenceSourceAllowed(provider, cliAndLocalOnly, includedUsageOnly)) return false;
        return !includedUsageOnly || !localInferenceSource(provider) || this.config.providers.some(item =>
            item.id === provider.id && item.enabled && item.baseUrl === provider.baseUrl && item.kind === provider.kind);
    }
    managedTeamSource(provider: Pick<Provider, 'id' | 'kind' | 'tag' | 'baseUrl'>): boolean {
        return !!this.config.inferenceTeamUserIds && localInferenceSource(provider);
    }
    teamCloudCatalogue(user: User): Bootstrap['teamCloudCatalogue'] {
        const members = this.config.inferenceTeamUserIds;
        if (!members?.includes(user.id)) return;
        const providers = this.store.all<Provider>('provider').filter(provider => members.includes(provider.ownerId) &&
            ['codex', 'claude-cli', 'antigravity'].includes(provider.kind) && this.sourceAllowed(provider));
        const byId = new Map(providers.map(provider => [provider.id, provider]));
        const connections = new Set(this.store.all<Account>('account').filter(account =>
            !account.removedAt && byId.has(account.providerId) && members.includes(account.ownerId)).map(account => account.id));
        const models = this.store.all<ModelRoute>('model').filter(model => connections.has(model.accountId));
        const profiles = teamModelProfiles(models, providers);
        return (['codex', 'claude', 'antigravity'] as TeamProvider[]).map(provider => ({ provider, models: [...new Set(models
            .filter(model => !model.archived && model.discoveryStatus !== 'missing' && teamProvider(byId.get(model.providerId), model.model) === provider)
            .sort((a,b) => Number(!!profiles[b.id]) - Number(!!profiles[a.id]) || a.label.localeCompare(b.label))
            .map(model => model.label))] }));
    }
    private sharesCloudWith(user: User, ownerId: string): boolean {
        const members = this.config.inferenceTeamUserIds;
        if (this.config.teamCloudSubscriptions !== true || this.config.includedUsageOnly !== true ||
            !members?.includes(user.id) || !members.includes(ownerId) || !['admin', 'operator'].includes(user.role)) return false;
        const owner = ownerId === user.id ? user : this.store.get<User>('user', ownerId);
        return !!owner && ['admin', 'operator'].includes(owner.role);
    }
    teamCanAccess(user: User, provider: Pick<Provider, 'id' | 'kind' | 'tag' | 'baseUrl' | 'claudeSubscription'>): boolean {
        if (provider.claudeSubscription) {
            const profile = this.claudePersonalProfile(provider);
            return !!profile && (profile.ownerId === user.id && ['admin', 'operator'].includes(user.role) ||
                this.sharesCloudWith(user, profile.ownerId));
        }
        return !this.managedTeamSource(provider) || this.config.inferenceTeamUserIds!.includes(user.id);
    }
    teamSubscription(user: User, provider: Provider, account: Account): boolean {
        return account.providerId === provider.id && provider.enabled && !account.removedAt &&
            this.sharesCloudWith(user, account.ownerId) && this.isolatedConversationRoute(provider, account) &&
            (provider.claudeSubscription === true || provider.kind === 'codex' || provider.kind === 'antigravity') &&
            !this.subscriptionDispatchDenial(provider, account);
    }
    canManageTeamAccount(user: User, provider: Provider, account: Account): boolean {
        const members = this.config.inferenceTeamUserIds;
        if (!members?.includes(user.id) || !members.includes(provider.ownerId) || !members.includes(account.ownerId) ||
            !['admin', 'operator'].includes(user.role) || account.providerId !== provider.id || account.removedAt ||
            !this.sourceAllowed(provider)) return false;
        return this.managedTeamSource(provider) || this.teamSubscription(user, provider, account);
    }
    private claudePersonalProfile(provider: Pick<Provider, 'id' | 'kind' | 'claudeSubscription'>) {
        if (provider.kind === 'claude-cli' && provider.claudeSubscription)
            return this.config.providers.find(item => item.id === provider.id && item.kind === provider.kind && item.enabled)?.claudePersonalProfile;
    }
    subscriptionDispatchDenial(provider: Provider, account: Account): string | undefined {
        if (provider.claudeSubscription) {
            const profile = this.claudePersonalProfile(provider);
            if (profile?.extraUsageDisabled !== true || provider.ownerId !== profile.ownerId || account.ownerId !== profile.ownerId ||
                !account.configuredDefault || account.shared || account.hasSecret || this.store.secret(account.id))
                return 'Claude Code richiede il profilo ufficiale configurato per il titolare, con utilizzo extra disattivato.';
        }
        if (!this.config.includedUsageOnly) return;
        if (provider.kind === 'codex' && (account.nativeProfile !== 'isolated' || account.hasSecret))
            return 'Codex richiede un profilo personale isolato con accesso ChatGPT.';
        if (provider.kind === 'antigravity' && account.nativeProfile !== 'isolated')
            return 'Questo profilo Antigravity richiede un account isolato con extra disabilitati.';
    }
    codexBillingDenial(provider: Pick<Provider, 'kind'>, account: Pick<Account, 'id' | 'nativeProfile' | 'hasSecret' | 'ownerId'>, user?: User): string | undefined {
        if (this.config.includedUsageOnly && provider.kind === 'codex'
            && !this.config.codexNoReloadProfiles?.[account.id] && !(this.codexExtraCreditsIdentity(provider, account) &&
                (!user || user.id === account.ownerId || this.sharesCloudWith(user, account.ownerId))))
            return !user || user.id === account.ownerId
                ? 'Per usare Codex con la sola quota del piano, disattiva la ricarica automatica in ChatGPT e confermalo all’amministratore YED1Z.'
                : 'Il titolare deve confermare la ricarica automatica disattivata per rendere disponibile la quota inclusa di Codex al team.';
    }
    codexExtraCreditsIdentity(provider: Pick<Provider, 'kind'>, account: Pick<Account, 'id' | 'nativeProfile' | 'hasSecret'>): string | undefined {
        if (this.config.includedUsageOnly && provider.kind === 'codex' && account.nativeProfile === 'isolated' && !account.hasSecret)
            return this.config.codexExtraCreditsProfiles?.[account.id];
    }
    isolatedConversationRoute(provider: Provider, account: Account): boolean {
        if (provider.claudeSubscription) return !this.subscriptionDispatchDenial(provider, account);
        return account.nativeProfile === 'isolated' &&
            (provider.kind === 'codex' && this.config.includedUsageOnly === true ||
                provider.kind === 'antigravity' && this.config.isolatedAntigravityText === true);
    }
    /** Binds a mission grant to this configured identity and isolated transport. */
    isolatedMissionBinding(provider: Provider, account: Account): string {
        const claude = this.claudePersonalProfile(provider);
        return hash(JSON.stringify([provider.id,provider.kind,provider.ownerId,provider.command,provider.args,
            account.id,account.ownerId,account.nativeProfile,claude?.directory,claude?.identityHash,
            this.config.codexNoReloadProfiles?.[account.id],this.config.codexExtraCreditsProfiles?.[account.id]]));
    }
    isolatedMissionEligible(provider: Provider, account: Account): boolean {
        const owner=this.store.get<User>('user',account.ownerId);
        return this.config.includedUsageOnly===true && this.config.teamCloudSubscriptions===true &&
            !!owner && this.config.inferenceTeamUserIds?.includes(owner.id)===true && ['admin','operator'].includes(owner.role) &&
            provider.enabled && !provider.archivedAt && this.sourceAllowed(provider) && !account.removedAt && !account.accessIssue &&
            ['ready','cooldown'].includes(account.status) && !account.hasSecret && !this.store.secret(account.id) &&
            (provider.kind==='codex' || provider.kind==='antigravity' || provider.kind==='claude-cli' && provider.claudeSubscription===true) &&
            this.isolatedConversationRoute(provider,account) && !this.subscriptionDispatchDenial(provider,account) &&
            !this.codexBillingDenial(provider,account,owner);
    }
    /** Every call reads current grants and roles; a projected boolean never grants execution. */
    isolatedMissionAllowed(user: User, provider: Provider, account: Account): boolean {
        const actor=this.store.get<User>('user',user.id), current=this.store.get<Account>('account',account.id);
        const source=this.store.get<Provider>('provider',provider.id);
        if(!actor || !current || !source || current.providerId!==source.id || !['admin','operator'].includes(actor.role) ||
            !this.config.inferenceTeamUserIds?.includes(actor.id) || !this.isolatedMissionEligible(source,current)) return false;
        const grant=current.isolatedMissionGrant;
        return !!grant && grant.userIds.includes(actor.id) && Number.isSafeInteger(grant.revision) && grant.revision>0 &&
            this.store.get<User>('user',grant.grantedBy)?.role==='admin' &&
            grant.binding===this.isolatedMissionBinding(source,current) && this.teamSubscription(actor,source,current);
    }
    retiredRoute(id: string | undefined): boolean {
        if (!id) return false;
        const route = this.store.get<ModelRoute>('model', id);
        const provider = route && this.store.get<Provider>('provider', route.providerId);
        if (provider?.archivedAt || provider?.claudeSubscription && !this.sourceAllowed(provider)) return true;
        if (!(this.config.cliAndLocalOnly || this.config.includedUsageOnly)) return false;
        const account = route && this.store.get<Account>('account', route.accountId);
        return !!provider && (!this.sourceAllowed(provider) || !!account && !!this.subscriptionDispatchDenial(provider, account));
    }
    seed(user: User): void {
        // A removed provider may still have account routes in the persistent store.
        for (const route of this.store.all<ModelRoute>('model')) {
            if (route.mayaAbliteration && route.enabled && !this.matchesMayaConfig(route))
                this.store.put('model', { ...route, enabled: false });
        }
        for (const seed of this.config.providers) {
            if (!this.sourceAllowed(seed)) continue;
            const previous = this.store.get<Provider>('provider', seed.id);
            if (previous?.archivedAt) continue;
            const { models, secretEnv, sharedAccount, activation, loadProbe, residency, maxEmbeddingChars, claudePersonalProfile, ...rest } = seed;
            const owner = claudePersonalProfile ? this.store.get<User>('user', claudePersonalProfile.ownerId) : user;
            if (!owner || claudePersonalProfile && (!['admin', 'operator'].includes(owner.role) || previous && previous.ownerId !== owner.id)) continue;
            const p: Provider = { ...rest, claudeSubscription: claudePersonalProfile ? true : undefined, ownerId: previous?.ownerId ?? owner.id, createdAt: previous?.createdAt ?? now() };
            this.store.put('provider', p);
            if (claudePersonalProfile) {
                const configured = this.store.all<Account>('account').find(a => a.providerId === p.id && a.ownerId === p.ownerId && a.configuredDefault);
                if (!configured) {
                    const account: Account = { id: id('acc'), providerId: p.id, ownerId: owner.id, label: 'Personale', configuredDefault: true, shared: false, status: 'unknown', hasSecret: false };
                    this.store.put('account', account);
                }
                continue;
            }
            const native = p.kind === 'codex' || p.kind === 'antigravity';
            const secret = !native && secretEnv ? process.env[secretEnv] : undefined;
            const accounts = this.store.all<Account>('account').filter(a => a.providerId === p.id && a.ownerId === p.ownerId);
            const a = accounts.find(a => a.configuredDefault) ?? accounts.find(a => a.label === 'Principale') ?? this.addAccount(user, p.id, 'Principale', secret, !native && sharedAccount !== false);
            if (secret && !a.removedAt) {
                this.store.setSecret(a.id, secret);
                a.hasSecret = true;
                this.store.put('account', a);
            }
            for (const route of this.store.all<ModelRoute>('model').filter(m => m.providerId === p.id))
                this.store.put('model', { ...route, ...routeTopology(route, p, previous), enabled: p.enabled && this.matchesMayaConfig(route) && !route.archived && route.discoveryStatus !== 'missing' && (!native || route.discoveryStatus === 'present' || (route.discoveryStatus === undefined && route.enabled)) });
            if (a.removedAt) continue;
            const accountRoutes = this.store.all<ModelRoute>('model').filter(r => r.accountId === a.id);
            for (const m of models ?? []) {
                const old = accountRoutes.find(r => r.model === m.model && this.matchesMayaConfig(r));
                const baseModel = m.mayaAbliteration?.baseModel;
                const physical = baseModel ? accountRoutes.find(r => r.model === baseModel && !r.mayaAbliteration) : undefined;
                const discoveryStatus = physical?.discoveryStatus === 'missing' ? 'missing' : old?.discoveryStatus ?? physical?.discoveryStatus;
                // A seed can evolve until discovery or an operator takes ownership of the capabilities.
                const useSeed = !old || (!old.capabilitiesOverridden && old.capabilitySource === 'operator' && old.discoveryStatus === undefined);
                this.store.put<ModelRoute>('model', { ...old, id: old?.id ?? id('mdl'), providerId: p.id, accountId: a.id, label: old?.label ?? m.label, model: m.model, mayaAbliteration: m.mayaAbliteration, ...routeTopology(old, p), contextWindow: profileWindow(seed,m,old), routingEstimate: old?.routingEstimate ?? m.routingEstimate, capabilities: (useSeed ? m.capabilities : undefined) ?? old?.capabilities ?? m.capabilities ?? ['chat'], capabilitySource: old?.capabilitySource ?? 'operator', discoveryStatus, enabled: p.enabled && !old?.archived && discoveryStatus !== 'missing' && (!native || discoveryStatus === 'present' || (discoveryStatus === undefined && old?.enabled === true)) });
            }
        }
    }
    accountAccess(account: Account, user?: User, migrate = true): Account {
        const provider = this.store.require<Provider>('provider', account.providerId);
        const isolatedMissionAllowed=!!user && this.isolatedMissionAllowed(user,provider,account);
        const accessPolicy = effectiveAccessPolicy(provider, account, this.config.includedUsageOnly,isolatedMissionAllowed);
        const denial = this.subscriptionDispatchDenial(provider, account) ?? this.codexBillingDenial(provider, account, user);
        const codexExtraCreditsEnabled = (!user || user.id === account.ownerId) && !!this.codexExtraCreditsIdentity(provider, account);
        if (denial) {
            accessPolicy.permissions = { interactive: false, orchestrate: false, delegate: false, rotate: false };
            accessPolicy.reason = denial;
        } else if (codexExtraCreditsEnabled) {
            accessPolicy.permissions.rotate = false;
            accessPolicy.reason = 'Crediti Codex autorizzati nella chat personale con questo profilo ChatGPT.';
        } else if (this.config.includedUsageOnly && provider.kind === 'codex' && !account.codexIncludedUsage?.eligible && account.codexIncludedUsage?.reason) {
            accessPolicy.reason = account.codexIncludedUsage.reason;
        }
        if (migrate && provider.kind === 'antigravity' && !account.accessPolicy) {
            // Additive lazy migration: keep identity, profile, historical grants and
            // quotas intact. Old grants no longer authorize this personal runtime.
            const current = this.store.require<Account>('account', account.id);
            this.store.put('account', { ...current, accessPolicy: effectiveAccessPolicy(provider, account) });
        }
        const teamSubscription = user && this.teamSubscription(user, provider, account);
        const sharedCodexBalance = teamSubscription && user.id !== account.ownerId && !!this.codexExtraCreditsIdentity(provider, account);
        if (teamSubscription && !denial && !codexExtraCreditsEnabled)
            accessPolicy.reason = 'Abbonamento collegato al team per la chat diretta. Si applicano i limiti del provider.';
        if(isolatedMissionAllowed && !denial) accessPolicy.reason='Missioni isolate autorizzate per questo operatore: sola quota inclusa, strumenti e approvazioni del coordinator. Le credenziali non sono delegate.';
        const { codexIncludedUsage, isolatedMissionGrant: _grant, isolatedMissionAllowed: _allowed, canConfigureIsolatedMissions: _manage, ...rest } = account;
        return { ...rest, codexIncludedUsage: sharedCodexBalance ? undefined : codexIncludedUsage, accessPolicy, teamSubscription: teamSubscription ? true : undefined,
            isolatedMissionAllowed:isolatedMissionAllowed?true:undefined,
            canConfigureIsolatedMissions:user?.role==='admin' && this.teamSubscription(user,provider,account)?true:undefined,
            codexExtraCreditsEnabled: codexExtraCreditsEnabled || undefined };
    }
    accessFailure(accountId: string, error: unknown): AppError | undefined {
        const failure = providerAccessFailure(error);
        if (!failure) return;
        const current = this.store.require<Account>('account', accountId);
        // A late authentication failure must not downgrade a service quarantine.
        const accessIssue = isAccessQuarantined(current) ? current.accessIssue! : { ...failure, observedAt: now() };
        this.store.put<Account>('account', { ...current, status: 'error', accessIssue });
        return new AppError(accessIssue.kind === 'authentication' ? 502 : 403, accessIssue.kind === 'authentication' ? 'PROVIDER_AUTH_REQUIRED' : 'PROVIDER_SUSPENDED', accessIssue.message);
    }
    assertAccessAvailable(account: Account): void {
        if (account.accessIssue) throw new AppError(isAccessQuarantined(account) ? 403 : 502, isAccessQuarantined(account) ? 'PROVIDER_SUSPENDED' : 'PROVIDER_AUTH_REQUIRED', account.accessIssue.message);
    }
    canUseAccount(user: User, account: Account, migrate = true): boolean {
        if (account.removedAt) return false;
        const provider = this.store.get<Provider>('provider', account.providerId);
        if (!provider || !this.sourceAllowed(provider)) return false;
        if (this.teamSubscription(user, provider, account)) return true;
        if (provider.claudeSubscription)
            return account.ownerId === user.id && this.teamCanAccess(user, provider) && !this.subscriptionDispatchDenial(provider, account);
        if (this.managedTeamSource(provider)) return this.teamCanAccess(user, provider);
        const policy = this.accountAccess(account, undefined, migrate).accessPolicy!;
        return account.ownerId === user.id || policy.permissions.delegate && (account.shared || account.grantedUserIds?.includes(user.id) === true);
    }
    accounts(user: User, migrate = true, onlyAccountId?:string): Account[] {
        const accounts = this.store.all<Account>('account');
        return accounts.filter(account => (onlyAccountId===undefined || account.id===onlyAccountId) && this.canUseAccount(user,account,migrate)).map(account => {
            const quota = this.effectiveQuota(account, accounts);
            const cooldownUntil = Date.parse(quota?.cooldownUntil ?? '');
            const status = account.status === 'ready' && cooldownUntil > Date.now() ? 'cooldown'
                : account.status === 'cooldown' && Number.isFinite(cooldownUntil) && cooldownUntil <= Date.now() ? 'ready' : account.status;
            const { quotaDomain, grantedUserIds, suggestedLabel, sessionExpiresAt, ...published } = this.accountAccess(account, user, migrate);
            const provider = this.store.require<Provider>('provider', account.providerId);
            return { ...published, ...((published.teamSubscription || this.managedTeamSource(provider)) && { shared: true }), quota, status,
                ...(account.ownerId === user.id ? { quotaDomain,grantedUserIds,suggestedLabel,sessionExpiresAt } : {}) };
        });
    }
    effectiveQuota(account: Account, accounts?: Account[]): Quota | undefined {
        if (!account.quotaDomain) return account.quota;
        const key = account.quotaDomain.toLowerCase().normalize('NFC');
        const time = Date.now();
        const futureReset = (quota: Quota): number => {
            const reset = Date.parse(quota.cooldownUntil ?? '');
            return reset > time ? reset : 0;
        };
        return (accounts ?? this.store.all<Account>('account'))
            .filter(peer => peer.ownerId === account.ownerId && peer.quotaDomain?.toLowerCase().normalize('NFC') === key)
            .flatMap(peer => peer.quota ? [peer.quota] : [])
            .sort((left, right) => futureReset(right) - futureReset(left) || Date.parse(right.observedAt) - Date.parse(left.observedAt))[0] ?? account.quota;
    }
    initialProjectRoutes(user:User): Project['routes'] {
        const providerId=this.config.defaultEmbeddingProviderId;
        if (!providerId) return {};
        const route=this.models(user).find(m=>m.providerId===providerId && m.enabled && m.capabilities.includes('embedding'));
        return route ? {embedding:route.id} : {};
    }
    withObservedCapabilities(route: ModelRoute): ModelRoute {
        const stored = {...route};
        delete stored.effectiveCapabilities;
        delete stored.harnessToolTransport;
        delete stored.searchAliases;
        delete stored.configuredContextWindow;
        if (stored.observedMaxOutputTokens) stored.maxOutputTokens = Math.min(stored.maxOutputTokens ?? Infinity, stored.observedMaxOutputTokens);
        const provider = this.store.get<Provider>('provider', route.providerId);
        const claude = provider?.claudeSubscription && claudeModelVersion(stored.model);
        if (claude && (stored.label === claude.familyLabel || stored.label === claude.id ||
            stored.label.startsWith(claude.familyLabel + ' ') && /^\d+(?:\.\d+)+$/u.test(stored.label.slice(claude.familyLabel.length + 1))))
            stored.label = claude.label;
        const seed = this.config.providers.find(candidate => candidate.id === route.providerId);
        const profile = seed?.models?.find(model => model.model === route.model);
        const configured = !stored.reasoningEffortsOverridden && provider && profile;
        const ceiling = managedWindow(seed,route.model);
        if (ceiling) {
            stored.configuredContextWindow = ceiling;
            stored.contextWindow = Math.min(ceiling,stored.contextWindow ?? ceiling,stored.operatorContextWindow ?? ceiling);
        }
        if (seed && localInferenceSource(seed) && profile) {
            const names = new Set(profileAliases(seed,profile).filter(name => name !== route.model && !/^mdl_/i.test(name)));
            if (names.size) stored.searchAliases = [...names];
        }
        const localReasoning = !stored.reasoningEffortsOverridden && provider && builtInLocalReasoning(provider, route.model);
        const reasoning = configured && configured.supportedReasoningEfforts !== undefined
            ? {supportedReasoningEfforts: configured.supportedReasoningEfforts, reasoningEffortFormat: configured.reasoningEffortFormat}
            : localReasoning;
        const transport = profile?.harnessToolTransport;
        const declared = {...stored,...reasoning,...(transport ? {harnessToolTransport:transport} : {})};
        if (declared.supportedReasoningEfforts && provider && localInferenceSource(provider)) {
            declared.supportedReasoningEfforts = orderedReasoningEfforts(declared.supportedReasoningEfforts, declared.reasoningEffortFormat === 'toggle');
        }
        const observed = new ConnectionHealth(this).effectiveCapabilities(declared);
        const claudeVision = !!claude || provider?.claudeSubscription && /^claude-/u.test(stored.model);
        const effective = this.config.includedUsageOnly && provider?.kind === 'codex' ? observed.filter(capability => capability === 'chat')
            : claudeVision && !observed.includes('vision') ? [...observed, 'vision'] : observed;
        // Derive the window after checking the stored capability fingerprint.
        // The composer and the scheduler both use this same decorated route.
        if (!declared.contextWindow && declared.enabled && !declared.archived && provider?.enabled) {
            if (provider.kind === 'codex') {
                const window = this.codexWindows.forModel(this.store.directory, declared.accountId, declared.model);
                if (window) { declared.contextWindow = window; declared.contextWindowSource = 'codex-catalog'; }
            } else if (provider.kind === 'claude-cli') {
                const window = claudeDefaultWindow(claude ? claude.upstreamId : declared.model);
                if (window) { declared.contextWindow = window; declared.contextWindowSource = 'claude-default'; }
            } else if (provider.kind === 'antigravity' && declared.acpContextWindow && declared.discoveryStatus === 'present') {
                // agy can report a larger session than the product allows.
                // https://antigravity.google/docs/models/ limits Gemini 4 Neon to 512K.
                const neon = /^gemini-4-neon(?:-(?:low|medium|high|xhigh))?$/u.test(declared.model);
                declared.contextWindow = neon ? Math.min(512_000, declared.acpContextWindow) : declared.acpContextWindow;
                declared.contextWindowSource = declared.contextWindow < declared.acpContextWindow ? 'antigravity-ceiling' : 'antigravity-session';
            }
        }
        return effective.length===declared.capabilities.length && effective.every(cap=>declared.capabilities.includes(cap)) ? declared : {...declared,effectiveCapabilities:effective};
    }
    models(user: User): ModelRoute[] {
        return this.modelsFor(this.accounts(user));
    }
    /** Same authorization as the picker, without lazy migration on a status read. */
    statusSelection(user: User) {
        const accounts = this.accounts(user,false);
        return {accounts,models:this.modelsFor(accounts)};
    }
    private modelsFor(visible:Account[]): ModelRoute[] {
        const accounts = new Set(visible.map(a => a.id));
        return this.store.all<ModelRoute>('model').filter(m => accounts.has(m.accountId))
            .map(m => this.withObservedCapabilities(m.enabled && !this.matchesMayaConfig(m) ? { ...m, enabled: false } : m));
    }
    chatQuotaLimited(route: ModelRoute, provider: Provider, account: Account): boolean {
        return usesSubscriptionQuota(provider) && route.enabled && provider.enabled && !route.archived &&
            route.discoveryStatus !== 'missing' && !account.accessIssue && !account.removedAt &&
            account.status !== 'error' && account.status !== 'unknown' && !this.subscriptionDispatchDenial(provider, account) &&
            routeQuotaSignal({...account, quota: this.effectiveQuota(account)}, route, Date.now(), {provider}).blocked;
    }

    resolve(user: User, routeId: string, scope: {isolatedMission?: boolean} = {}): {
        route: ModelRoute;
        provider: Provider;
        account: Account;
        connection: AdapterConnection;
        secret?: string;
    } {
        const route = this.store.require<ModelRoute>('model', routeId), provider = this.store.require<Provider>('provider', route.providerId), account = this.store.require<Account>('account', route.accountId);
        assert(this.canUseAccount(user,account), 404, 'NOT_FOUND', 'Modello non disponibile.');
        const billingDenial = this.subscriptionDispatchDenial(provider, account) ?? this.codexBillingDenial(provider, account, user);
        if (billingDenial) throw new AppError(409, 'INCLUDED_USAGE_ONLY', billingDenial);
        this.assertAccessAvailable(account);
        assert(route.enabled && provider.enabled && this.matchesMayaConfig(route), 409, 'DISABLED', 'Connessione o profilo modello disabilitato.');
        const quota = this.effectiveQuota(account);
        if (quota?.cooldownUntil && Date.parse(quota.cooldownUntil) > Date.now())
            throw new AppError(429, 'QUOTA', 'Account o dominio quota in attesa di ripristino. Scegli un altro account o attendi.');
        const connection = this.connection(provider, account);
        if(scope.isolatedMission && ['codex','antigravity','claude-cli'].includes(provider.kind)) {
            assert(this.isolatedMissionAllowed(user,provider,account),403,'ISOLATED_MISSION_ACCESS','La missione isolata non è autorizzata per questo account e operatore.');
            if(provider.kind==='codex') connection.codexSharedIncludedOnly=true;
        }
        if (user.id !== account.ownerId && connection.codexExtraCreditsIdentity) {
            if (this.teamSubscription(user, provider, account)) connection.codexSharedIncludedOnly = true;
            else delete connection.codexExtraCreditsIdentity;
        }
        const configured = this.config.providers.find(p => p.id === route.providerId);
        if (configured?.activation?.nodeProtocol === true && configured.loadProbe?.kind === 'json' &&
            configured.kind === 'openai-compatible' && provider.kind === configured.kind &&
            configured.baseUrl && provider.baseUrl === configured.baseUrl && localInferenceSource(configured)) {
            const origin = URL.parse(configured.baseUrl)?.origin;
            if (origin && origin === URL.parse(configured.loadProbe.url)?.origin) connection.admissionOrigin = origin;
        }
        if (route.mayaAbliteration) {
            connection.maya = { baseModel: route.mayaAbliteration.baseModel, ablate: true };
        } else if (configured?.models?.some(m => m.mayaAbliteration?.baseModel === route.model)) {
            connection.maya = { baseModel: route.model, ablate: false };
        }
        return { route:this.withObservedCapabilities(route), provider, account: { ...this.accountAccess(account, user), quota }, connection, secret: this.store.secret(account.id) };
    }
    connection(p: Provider, a: Account): AdapterConnection {
        const connection: AdapterConnection = { id: p.id, label: p.label, kind: p.kind, baseUrl: p.baseUrl, accountId: a.id, command: p.command, args: p.args, env: p.env ? { ...p.env } : undefined,
            includedUsageOnly: this.config.includedUsageOnly };
        if (p.kind === 'codex') {
            const dir = privateRuntimeDirectory(path.join(this.store.directory, 'accounts', a.id));
            connection.env = { ...connection.env, CODEX_HOME: dir };
            if (connection.includedUsageOnly) connection.codexNoReloadIdentity = this.config.codexNoReloadProfiles?.[a.id];
            connection.codexExtraCreditsIdentity = this.codexExtraCreditsIdentity(p, a);
        }
        if (p.kind === 'antigravity' && a.nativeProfile === 'isolated') {
            return bindAntigravityProfile(connection, path.join(this.store.directory, 'accounts', a.id, 'antigravity'));
        }
        const claude = this.claudePersonalProfile(p);
        if (claude && !this.subscriptionDispatchDenial(p, a)) {
            connection.isolatedProfilePath = claude.directory;
            connection.claudeSubscription = { identityHash: claude.identityHash };
        }
        return connection;
    }
    addAccount(user: User, providerId: string, label: string, secret?: string, shared = false): Account {
        const p = this.store.require<Provider>('provider', providerId);
        assert(this.sourceAllowed(p), 409, 'INFERENCE_SOURCE', 'Sorgente di inferenza disabilitata su questa installazione.');
        assert(this.teamCanAccess(user, p), 404, 'NOT_FOUND', 'Connessione non disponibile.');
        assert(!p.claudeSubscription, 409, 'CONFIGURED_PROVIDER', 'Il profilo Claude Code personale è già associato al suo titolare.');
        if (p.kind === 'claude-cli') assert(!shared && isClaudeConsoleKey(secret), 400, 'CLAUDE_AUTH', 'Claude Code richiede una chiave Claude Console personale.');
        assert(p.ownerId === user.id || this.config.providers.some(s => s.id === p.id) || this.store.all<Account>('account').some(a => a.providerId === p.id && a.shared), 404, 'NOT_FOUND', 'Connessione non disponibile.');
        const native = p.kind === 'codex' || p.kind === 'antigravity';
        if (native) {
            assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'CLI riservate a operatori fidati.');
            assert(!secret, 400, 'NATIVE_AUTH', 'Per questa CLI usa il login ufficiale.');
        }
        assert(!shared || ['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Condivisione account riservata agli operatori.');
        const a: Account = { id: id('acc'), providerId, ownerId: user.id, label, shared: !native && shared, status: 'unknown', hasSecret: !!secret, ...(native ? { nativeProfile: 'isolated' as const } : {}) };
        a.accessPolicy = { ...effectiveAccessPolicy(p, a), source: 'configuration' };
        this.store.transaction(() => { this.store.put('account', a); if (secret)
            this.store.setSecret(a.id, secret); });
        return a;
    }
    quota(account: Account, observation: QuotaObservation, order=this.credits.sampling()): void {
        this.store.transaction(()=>this.recordQuota(account,observation,order));
    }
    recordQuota(account: Account, observation: QuotaObservation, order: number, attempt?: string): void {
        const accepted = this.credits.observe(account,observation,order,attempt);
        const numeric = ['remainingRequests','remainingTokens','remainingProjectTokens'] as const;
        if (observation.state === 'known' && !observation.buckets?.length && numeric.some(dimension => observation[dimension] !== undefined) && !accepted.size) return;
        if (observation.state === 'unknown')
            return;
        const at = Date.now(), observed = Date.parse(observation.observedAt);
        // A future/invalid timestamp must not manufacture fresh positive quota.
        // An actual rate-limit error still warrants a bounded cooldown.
        if ((!Number.isFinite(observed) || observed > at + 1000) && observation.state !== 'limited') return;
        const observedAt = Number.isFinite(observed) && observed <= at + 1000 ? observed : at;
        const current = this.store.require<Account>('account', account.id);
        const provider = this.config.codexExtraCreditsProfiles?.[account.id] ? this.store.get<Provider>('provider', current.providerId) : undefined;
        const extraCreditsAllowed = !!provider && !!this.codexExtraCreditsIdentity(provider, current);
        const planWindows = observation.source === 'official-runtime' && observation.codexIncludedPlanWindows === true;
        const planWindowOnly = extraCreditsAllowed && planWindows && observation.retryAfterMs === undefined;
        const previous = current.quota;
        let q: Quota = { observedAt: new Date(observedAt).toISOString(), source: observation.state === 'limited' && !planWindowOnly ? 'rate-limit' : 'provider', observationSource: observation.source === 'unknown' ? undefined : observation.source };
        // Each dimension has its own observation, order and reset. Preserve
        // surviving siblings when only one counter is returned.
        const resetFields = {remainingRequests:'requestResetAt',remainingTokens:'tokenResetAt',remainingProjectTokens:'projectTokenResetAt'} as const;
        for (const counter of this.credits.inspect(account,undefined)) {
            q[counter.dimension] = counter.observed;
            if (counter.resetAt) q[resetFields[counter.dimension]] = counter.resetAt;
        }
        const retry = observation.retryAfterMs;
        if (retry !== undefined && Number.isFinite(retry) && retry >= 0 && retry <= 366 * 86_400_000)
            q.cooldownUntil = new Date(observedAt + retry).toISOString();
        if (previous?.windows?.length || observation.buckets?.length) {
            const reported = observedWindows(observation,q.observedAt,planWindows);
            const windows = new Map((previous?.windows ?? []).filter(window => !window.resetAt || Date.parse(window.resetAt) > at)
                .map(window => [windowKey(window), { ...window, observedAt: window.observedAt ?? previous!.observedAt }]));
            for (const window of reported) {
                const old = windows.get(windowKey(window));
                if (!old || Date.parse(old.observedAt) <= observedAt) windows.set(windowKey(window), window);
            }
            if (windows.size) q.windows = [...windows.values()].slice(0, 256);
        }
        const exhausted = q.windows?.filter(w => !antigravityGroupedQuota(w.bucketId) && !(extraCreditsAllowed && w.scope === 'codex-included') && (w.usedPercent ?? 0) >= 100 && w.resetAt).map(w => Date.parse(w.resetAt!)) ?? [];
        for (const [amount, reset] of [[q.remainingRequests, q.requestResetAt], [q.remainingTokens, q.tokenResetAt], [q.remainingProjectTokens, q.projectTokenResetAt]] as const)
            if (amount === 0 && reset) exhausted.push(Date.parse(reset));
        if (q.cooldownUntil) exhausted.push(Date.parse(q.cooldownUntil));
        if (exhausted.length)
            q.cooldownUntil = new Date(Math.max(...exhausted)).toISOString();
        if (observation.state === 'limited' && !planWindowOnly && !q.cooldownUntil)
            q.cooldownUntil = new Date(observedAt + 60000).toISOString();
        // Responses can finish out of order. Never restore old positive balances
        // or let an in-flight successful response clear a live provider cooldown.
        const activeCooldown = Math.max(Date.parse(previous?.cooldownUntil ?? '') || 0, Date.parse(q.cooldownUntil ?? '') || 0);
        if (previous && Date.parse(previous.observedAt) > observedAt && Date.parse(previous.observedAt) <= at + 1000) q = { ...previous };
        if (activeCooldown > at) q.cooldownUntil = new Date(activeCooldown).toISOString();
        current.quota = q;
        current.status = current.accessIssue ? 'error' : activeCooldown > at ? 'cooldown' : 'ready';
        this.store.put('account', current);
    }
    async discover(user: User, accountId: string, signal: AbortSignal, passive = false): Promise<{
        models: ModelRoute[];
        account: Account;
        warnings: string[];
        standby?: boolean;
    }> {
        const account = this.store.require<Account>('account', accountId);
        assert(!account.removedAt, 404, 'NOT_FOUND', 'Account rimosso.');
        const provider = this.store.require<Provider>('provider', account.providerId);
        assert(account.ownerId === user.id || this.canManageTeamAccount(user, provider, account), 404, 'NOT_FOUND', 'Account non disponibile.');
        assert(provider.enabled && this.sourceAllowed(provider), 409, 'INFERENCE_SOURCE', 'Sorgente di inferenza disabilitata su questa installazione.');
        assert(this.teamCanAccess(user, provider), 404, 'NOT_FOUND', 'Connessione non disponibile.');
        const denial = provider.claudeSubscription && this.subscriptionDispatchDenial(provider, account);
        assert(!denial, 409, 'INCLUDED_USAGE_ONLY', denial || 'Profilo personale non disponibile.');
        const connection = this.connection(provider, account);
        if (isAccessQuarantined(account)) this.assertAccessAvailable(account);
        const accessPolicy=effectiveAccessPolicy(provider,account);
        assert(accessPolicy.permissions.interactive,403,'PROVIDER_ACCESS_POLICY',accessPolicy.reason);
        if (['codex', 'antigravity'].includes(provider.kind))
            assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'CLI riservate a operatori fidati.');
        assert(!this.inspectingAccounts.has(accountId), 409, 'CATALOG_BUSY', 'È già in corso la verifica del catalogo di questo account.');
        this.inspectingAccounts.add(accountId);
        try {
            this.store.put<Account>('account', { ...account, catalogAttemptedAt: now() });
            const result = await this.discoverAccount(account, provider, connection, signal, passive);
            const published = this.accounts(user).find(item => item.id === accountId);
            assert(published, 404, 'NOT_FOUND', 'Account non disponibile.');
            return { ...result, account: published };
        } catch (error) {
            const current = this.store.require<Account>('account', accountId);
            if (!current.accessIssue) this.store.put<Account>('account', { ...current, catalogProblem: 'unreachable' });
            throw error;
        } finally {
            this.inspectingAccounts.delete(accountId);
        }
    }

    catalogBusy(accountId: string): boolean { return this.inspectingAccounts.has(accountId); }

    usageForStatus(account: Account, provider: Provider, at: number) {
        const attempt = this.usageAttempts.get(account.id);
        if (!attempt && this.canSampleUsage(provider,account) && account.status==='ready' && !account.accessIssue && provider.enabled)
            return {quota:account.quota,usageCheck:'pending' as const};
        return statusUsage(account,provider,attempt,at);
    }

    private canSampleUsage(provider: Provider, account: Account) {
        return provider.kind==='antigravity' && this.config.isolatedAntigravityText === true && account.nativeProfile === 'isolated'
            && effectiveAccessPolicy(provider,account).permissions.interactive
            || provider.kind==='claude-cli' && provider.claudeSubscription===true && account.status!=='unknown';
    }

    private beginUsage(account: Account): UsageAttempt {
        const last = this.usageAttempts.get(account.id);
        const attempt: UsageAttempt = { at:Date.now(), providerId:account.providerId, ownerId:account.ownerId, state:'pending',
            sample:last?.ownerId===account.ownerId && last.providerId===account.providerId ? last.sample : undefined };
        this.usageAttempts.set(account.id,attempt);
        return attempt;
    }

    private async observeClaudeUsage(provider: Provider, account: Account, signal: AbortSignal) {
        const attempt = this.beginUsage(account);
        try {
            const sample = await inspectClaudeSubscriptionUsage(this.connection(provider,account),signal);
            signal.throwIfAborted();
            const current = this.store.get<Account>('account',account.id);
            const source = this.store.get<Provider>('provider',provider.id);
            const owner = current && this.store.get<User>('user',current.ownerId);
            if (this.usageAttempts.get(account.id)!==attempt) return;
            if (!source?.enabled || !source.claudeSubscription || !current || current.providerId!==provider.id ||
                current.ownerId!==account.ownerId || current.accessIssue || !owner || owner.role==='viewer' ||
                !this.canUseAccount(owner,current,false) || this.subscriptionDispatchDenial(source,current)) {
                this.usageAttempts.delete(account.id);
                return;
            }
            if (sample?.buckets?.length) {
                attempt.sample = { source:'provider', observationSource:'official-runtime', observedAt:sample.observedAt,
                    windows:observedWindows(sample,sample.observedAt) };
                attempt.state = 'observed';
            }
        } catch (error) {
            signal.throwIfAborted();
            if ((error as {status?:number})?.status===401) {
                delete attempt.sample;
                attempt.state='sign-in-required';
            }
        } finally {
            if (attempt.state==='pending') attempt.state='unavailable';
        }
    }

    async observeAntigravityUsage(provider: Provider, account: Account, signal: AbortSignal): Promise<AntigravityUsageCheck> {
        const attempt = this.beginUsage(account);
        const order = this.credits.sampling();
        const check: AntigravityUsageCheck = await inspectAntigravityUsage(this.connection(provider, account), AbortSignal.any([signal, AbortSignal.timeout(12_000)]))
            .catch(() => ({state: 'unknown' as const}));
        attempt.state = check.state==='quota-observed' ? 'observed' : check.state==='verification-required'
            ? 'verification-required' : check.reason ?? 'unavailable';
        signal.throwIfAborted();
        const current = this.store.get<Account>('account', account.id);
        const owner = current && this.store.get<User>('user', current.ownerId);
        if (this.usageAttempts.get(account.id) !== attempt || !current || current.removedAt || current.nativeProfile !== 'isolated' ||
            current.ownerId!==account.ownerId || current.providerId!==provider.id ||
            !this.store.get<Provider>('provider', provider.id)?.enabled || !owner || !['admin', 'operator'].includes(owner.role) ||
            !this.canUseAccount(owner, current)) return { state: 'unknown' };
        if (check.state === 'quota-observed') this.quota(current, check.quota, order);
        return check;
    }

    /** Inspect at most one account per tick without activating engines or signing in. */
    async refreshDueAccount(signal: AbortSignal): Promise<Account | undefined> {
        const at = Date.now();
        const dueSince = (value: string | undefined, interval: number) => !value || !Number.isFinite(Date.parse(value)) || at - Date.parse(value) >= interval;
        const eligible = this.store.all<Account>('account').flatMap(account => {
            const provider = this.store.get<Provider>('provider', account.providerId);
            const kind = provider?.kind;
            const native = kind === 'codex' || kind === 'antigravity';
            const connected = account.status === 'ready' || account.status === 'cooldown' || !native && account.status === 'unknown';
            if (!connected || account.removedAt || account.accessIssue || this.inspectingAccounts.has(account.id)) return [];
            // Existing installations can have a fresh catalog without session
            // windows. Advance the next passive inspection once, on an idle
            // linked profile, rather than holding up a chat or boot request.
            const backfill = kind === 'antigravity' && account.status === 'ready' && account.nativeProfile === 'isolated'
                && !this.checkedAcpWindows.has(account.id) && this.store.all<ModelRoute>('model').some(m =>
                    m.accountId === account.id && m.enabled && !m.archived && m.discoveryStatus === 'present' &&
                    m.model.startsWith('gemini-') && !m.contextWindow && !m.acpContextWindow);
            const quotaAt = this.usageAttempts.get(account.id)?.at ?? 0;
            const usageDue = provider && this.canSampleUsage(provider,account) && at - quotaAt >= 4 * 60_000;
            const catalogAt = backfill ? -1 : dueSince(account.catalogAttemptedAt, (kind === 'codex' || kind === 'claude-cli' ? 4 : 15) * 60_000)
                ? Date.parse(account.catalogAttemptedAt ?? '') || 0 : Infinity;
            const oldest = usageDue ? Math.min(quotaAt, catalogAt) : catalogAt;
            return Number.isFinite(oldest) ? [{ account, oldest, readUsage: usageDue && quotaAt <= catalogAt }] : [];
        })
            .sort((a, b) => a.oldest - b.oldest);
        for (const { account, readUsage } of eligible) {
            signal.throwIfAborted();
            const provider = this.store.get<Provider>('provider', account.providerId);
            if (!provider?.enabled || !this.sourceAllowed(provider)) continue;
            const native = provider.kind === 'codex' || provider.kind === 'antigravity';
            if (provider.kind === 'antigravity' && !effectiveAccessPolicy(provider,account).permissions.interactive) continue;
            const owner = this.store.get<User>('user', account.ownerId);
            if (!owner || owner.role === 'viewer' || (native && !['admin', 'operator'].includes(owner.role))) continue;
            const quota = this.effectiveQuota(account);
            if (provider.kind !== 'codex' && !provider.claudeSubscription && quota?.cooldownUntil && Date.parse(quota.cooldownUntil) > at) continue;
            try {
                if (native && await nativeAccountBusy(this.connection(provider, account))) continue;
                if (readUsage) {
                    if (!this.canUseAccount(owner,account,false) || this.subscriptionDispatchDenial(provider,account)) continue;
                    if (provider.claudeSubscription) {
                        await this.observeClaudeUsage(provider,account,signal);
                        return;
                    }
                    const check = await this.observeAntigravityUsage(provider, account, signal);
                    return check.state === 'quota-observed' ? this.store.get<Account>('account', account.id) : undefined;
                }
                if (provider.kind === 'antigravity') this.checkedAcpWindows.add(account.id);
                const result = await this.discover(owner, account.id, signal, true);
                return result.standby ? undefined : result.account;
            } catch (error) {
                signal.throwIfAborted();
                if (error instanceof AppError && error.code === 'CATALOG_BUSY') return;
                // The last successful models stay visible. The timestamp keeps failed probes bounded.
                const latest = this.store.get<Account>('account', account.id);
                if (latest) this.store.put<Account>('account', { ...latest, catalogAttemptedAt: now() });
                return latest;
            }
        }
    }

    private async discoverAccount(account: Account, provider: Provider, connection: AdapterConnection, signal: AbortSignal, passive: boolean) {
        const accountId = account.id;
        const sampleOrder=this.credits.sampling();
        const seed = this.config.providers.find(p => p.id === provider.id);
        let discovered: (Awaited<ReturnType<typeof discoverModels>> & { authenticated?: boolean; catalogComplete?: boolean; accountChecked?: boolean;
            includedUsageCheck?: { eligible: boolean; reason?: string } }) | undefined;
        try {
            discovered = ['codex', 'antigravity'].includes(provider.kind) ? await inspectNative({ connection, cwd: this.store.directory, signal })
                : await discoverModels(connection, this.store.secret(account.id), signal);
        }
        catch (error) {
            const accessError = this.accessFailure(accountId, error);
            if (accessError) throw accessError;
            if (error instanceof AppError)
                throw error;
            const details = error as { status?: number; quota?: QuotaObservation } | null | undefined;
            const limited = details?.status === 429 || details?.quota?.state === 'limited';
            if (limited) {
                this.quota(account, { ...(details?.quota ?? { source: 'provider-headers', observedAt: now() }), state: 'limited' },sampleOrder);
                throw new AppError(429, 'QUOTA', 'Limite quota raggiunto sul provider.');
            }
            if (details?.status === 403) {
                // Discovery may be forbidden even when generation remains valid.
                // Explicit credential/enforcement failures were handled above.
                throw Object.assign(new AppError(502, 'CATALOG_FORBIDDEN', `Il provider ${provider.label} ha rifiutato l’accesso al catalogo (HTTP 403). Modelli e prove esistenti sono conservati; la risposta non dimostra che la credenziale sia invalida.`), { upstreamStatus: 403 });
            }
            if (!seed?.activation || (!seed.models?.length && !this.store.all<ModelRoute>('model').some(m => m.accountId === accountId)))
                throw new AppError(502, 'UPSTREAM', `Impossibile raggiungere ${provider.label} (${provider.baseUrl || 'endpoint'}). Verifica che il servizio sia avviato o raggiungibile: ` + safeError(error));
        }
        const providerRoutes = this.store.all<ModelRoute>('model').filter(m => m.providerId === provider.id);
        const known = providerRoutes.filter(m => m.accountId === accountId);
        const catalogUrl = seed?.activation?.modelsUrl.replace(/\/+$/, '');
        const peers = catalogUrl ? this.config.providers.filter(p => p.id !== provider.id && p.activation?.modelsUrl.replace(/\/+$/, '') === catalogUrl) : [];
        // Different switchable engines can serve the exact same /v1/models address.
        // A successful response from a sibling says nothing about this model or its account quota.
        const siblingIds = new Set(peers.flatMap(p => [p.activation!.expectedModel, ...(p.models ?? []).map(m => m.model)].flat()));
        const expectedIds = [seed?.activation?.expectedModel].flat();
        for (const own of [...expectedIds, ...(seed?.models ?? []).map(m => m.model)])
            if (own) siblingIds.delete(own);
        const otherEngine = peers.length > 0 && !discovered?.models.some(m => expectedIds.includes(m.id));
        if (passive && seed?.activation && !discovered?.models.some(m => expectedIds.includes(m.id)))
            return { models: known, account: this.store.require<Account>('account', accountId), standby: true, warnings: [] };
        if (!discovered || otherEngine) {
            return this.store.transaction(() => {
                for (const old of known.filter(m => siblingIds.has(m.model) || !this.matchesMayaConfig(m)))
                    this.store.put<ModelRoute>('model', { ...old, discoveryStatus: 'missing', enabled: false });
                const recovered = (seed?.models ?? []).map(m => {
                    const old = known.find(k => k.model === m.model && this.matchesMayaConfig(k));
                    return this.store.put<ModelRoute>('model', {
                        ...old,
                        id: old?.id ?? id('mdl'),
                        providerId: provider.id,
                        accountId,
                        label: old && old.label !== m.model ? old.label : m.label,
                        model: m.model,
                        mayaAbliteration: m.mayaAbliteration,
                        ...routeTopology(old, provider),
                        contextWindow: profileWindow(seed,m,old),
                        maxOutputTokens: old?.maxOutputTokens, routingEstimate: old?.routingEstimate ?? m.routingEstimate,
                        capabilities: old?.capabilities ?? m.capabilities ?? ['chat'],
                        discoveryStatus: old?.discoveryStatus === 'missing' ? undefined : old?.discoveryStatus,
                        enabled: provider.enabled && !old?.archived
                    });
                });
                const current = this.store.require<Account>('account', accountId);
                current.status = 'unknown';
                this.store.put('account', current);
                return {
                    models: recovered.length ? recovered : known.filter(m => !siblingIds.has(m.model) && this.matchesMayaConfig(m)),
                    account: current,
                    standby: true,
                    warnings: [
                        `Modelli configurati per ${provider.label}; motore non verificato. L'attivazione configurata sarà tentata quando le risorse saranno libere.`
                    ]
                };
            });
        }
        const result = discovered;
        if (peers.length) result.models = result.models.filter(m => !siblingIds.has(m.id));
        this.quota(account, result.quota,sampleOrder);
        if (provider.kind === 'codex' && this.config.includedUsageOnly && result.includedUsageCheck) {
            const current = this.store.require<Account>('account', accountId);
            current.codexIncludedUsage = { ...result.includedUsageCheck, observedAt: now() };
            this.store.put('account', current);
        }
        const incomplete = result.accountChecked === false || result.authenticated && result.catalogComplete === false;
        if (incomplete && (provider.kind === 'codex' || known.some(model => model.discoveryStatus === 'present'))) {
            const current = this.store.require<Account>('account', accountId);
            current.catalogProblem = 'incomplete';
            if (provider.claudeSubscription && result.authenticated === true) current.sessionExpiresAt = result.sessionExpiresAt;
            this.store.put('account', current);
            return { models: known, account: current, warnings: result.warnings };
        }
        const profiles = seed?.models?.filter(m => m.mayaAbliteration) ?? [];
        // Upstream can advertise physical models only. A stored virtual name cannot
        // turn into a raw model merely because a later catalog lists that name.
        const reservedNames = new Set([...profiles.map(m => m.model), ...providerRoutes.filter(m => m.mayaAbliteration).map(m => m.model)]);
        result.models = result.models.filter(m => !reservedNames.has(m.id)).flatMap(base => [
            base,
            ...profiles.filter(p => p.mayaAbliteration?.baseModel === base.id).map(p => ({ ...base, id: p.model, label: p.label }))
        ]);
        const reported = new Set(result.models.map(m => m.id));
        const legacyClaude = new Map<string, ModelRoute>();
        if (provider.claudeSubscription && result.catalogComplete) for (const old of known) {
            const exact = claudeModelVersion(old.model)?.upstreamId;
            if (exact && reported.has(exact) && !known.some(model => model.model === exact)) legacyClaude.set(exact, old);
        }
        const migrated = new Set([...legacyClaude.values()].map(model => model.id));
        // Keep route identities for history, but an authoritative successful
        // catalog must not leave removed models available to the scheduler.
        const isAuthenticated = !('authenticated' in result) || result.authenticated === true;
        const models = this.store.transaction(() => {
            if (isAuthenticated) {
                if (!incomplete) for (const old of known) if ((!reported.has(old.model) && !migrated.has(old.id)) || !this.matchesMayaConfig(old)) this.store.put<ModelRoute>('model', { ...old, ...(!old.reasoningEffortsOverridden ? {supportedReasoningEfforts: undefined, defaultReasoningEffort: undefined} : {}), discoveryStatus: 'missing', enabled: false });
            } else {
                for (const old of known) this.store.put<ModelRoute>('model', { ...old, ...(!old.reasoningEffortsOverridden ? {supportedReasoningEfforts: undefined, defaultReasoningEffort: undefined} : {}), discoveryStatus: 'unverified', enabled: false });
            }
            if (result.models.length) {
                return result.models.map(m => {
                    const old = known.find(k => k.model === m.id && this.matchesMayaConfig(k)) ?? legacyClaude.get(m.id);
                    const keepDeclaration = old?.capabilitiesOverridden || (old?.capabilitySource === 'operator' && !m.capabilities.length);
                    const configured = seed?.models?.find(model => model.model === m.id);
                    const label = m.label === m.id && configured ? configured.label : m.label;
                    const declared = keepDeclaration ? old!.capabilities : m.capabilitySource === 'unknown' && !m.capabilities.length
                        ? configured?.capabilities ?? old?.capabilities : undefined;
                    return this.store.put<ModelRoute>('model', { ...old, id: old?.id ?? id('mdl'), providerId: provider.id, accountId, label, model: m.id, ...(!old?.reasoningEffortsOverridden ? {supportedReasoningEfforts: m.supportedReasoningEfforts, defaultReasoningEffort: m.defaultReasoningEffort} : {}), mayaAbliteration: configured?.mayaAbliteration, ...routeTopology(old, provider),
                        ...(m.acpContextWindow && !old?.archived && {acpContextWindow:m.acpContextWindow}),
                        contextWindow: profileWindow(seed, configured ?? {model:m.id}, old, m.contextWindow),
                        maxOutputTokens: old?.maxOutputTokens, observedMaxOutputTokens: m.maxOutputTokens ?? old?.observedMaxOutputTokens,
                        capabilities: result.declaredOnly ? ['chat'] : declared ?? m.capabilities, capabilitySource: result.declaredOnly || declared ? 'operator' : m.capabilitySource, discoveryStatus: isAuthenticated && !result.declaredOnly ? 'present' : 'unverified', enabled: provider.enabled && isAuthenticated && !old?.archived });
                });
            }
            return this.store.all<ModelRoute>('model').filter(m => m.accountId === accountId);
        });
        const suggestion = isAuthenticated && provider.kind === 'antigravity' ? await antigravitySuggestedLabel(connection) : undefined;
        const current = this.store.require<Account>('account', accountId);
        if (incomplete) current.catalogProblem = 'incomplete';
        else delete current.catalogProblem;
        if (isAuthenticated && !result.declaredOnly && !incomplete) current.catalogObservedAt = now();
        if (provider.claudeSubscription && result.authenticated === true) current.sessionExpiresAt = result.sessionExpiresAt;
        if (suggestion) {
            current.suggestedLabel = suggestion;
            if (current.automaticLabel) {
                const used = new Set(this.store.all<Account>('account').filter(a => !a.removedAt && a.id !== current.id &&
                    a.ownerId === current.ownerId && a.providerId === current.providerId).map(a => a.label.toLowerCase()));
                let label = suggestion;
                for (let n = 2; used.has(label.toLowerCase()); n++) label = `${suggestion} (${n})`;
                current.label = label;
            }
        }
        // A public HTTP catalog cannot repair rejected generation credentials.
        if (result.authenticated === true && current.accessIssue?.kind === 'authentication') delete current.accessIssue;
        current.status = current.accessIssue ? 'error' : Date.parse(current.quota?.cooldownUntil ?? '') > Date.now() ? 'cooldown' :
            result.declaredOnly && current.status !== 'ready' && result.authenticated !== true || ('authenticated' in result && result.authenticated !== true) ? 'unknown' : 'ready';
        this.store.put('account', current);
        return { models: models.map(model => this.withObservedCapabilities(model)), account: current, warnings: result.warnings };
    }
    async login(user: User, accountId: string, onAuth: (event: { verificationUri: string; userCode?: string; respond?: (value:string)=>void }) => void, signal: AbortSignal): Promise<void> {
        assert(['admin', 'operator'].includes(user.role), 403, 'TRUSTED_EXECUTION', 'CLI riservate a operatori fidati.');
        const account = this.store.own<Account>(user, 'account', accountId);
        assert(!account.removedAt, 404, 'NOT_FOUND', 'Account rimosso.');
        if (isAccessQuarantined(account)) this.assertAccessAvailable(account);
        const provider = this.store.require<Provider>('provider', account.providerId);
        const accessPolicy=effectiveAccessPolicy(provider,account);
        assert(accessPolicy.permissions.interactive,403,'PROVIDER_ACCESS_POLICY',accessPolicy.reason);
        const result = await loginNative({ connection: this.connection(provider, account), cwd: this.store.directory, signal,
            onAuth: event => onAuth({ verificationUri: event.verificationUrl, userCode: event.userCode, respond:event.respond }) });
        assert(result.authenticated, 409, 'NATIVE_AUTH', 'Il runtime ufficiale non ha confermato il login.');
        const current = this.store.require<Account>('account', accountId);
        if (current.accessIssue?.kind === 'authentication') delete current.accessIssue;
        current.status = current.accessIssue ? 'error' : 'unknown';
        delete current.quota;
        this.usageAttempts.delete(accountId);
        delete current.suggestedLabel;
        // A new official sign-in can change the identity behind this profile.
        // Old generation/tool checks cannot certify the newly signed-in account.
        for (const route of this.store.all<ModelRoute>('model').filter(route => route.accountId === accountId)) this.store.remove('route-health', 'route-health_' + route.id);
        this.store.put('account', current);
    }
    succeeded(account: Account, observation?: QuotaObservation): void {
        if (observation) this.quota(account, observation);
        const current = this.store.require<Account>('account', account.id);
        if (current.accessIssue) return;
        if (!current.quota?.cooldownUntil || Date.parse(current.quota.cooldownUntil) <= Date.now()) {
            current.status = 'ready';
            this.store.put('account', current);
        }
    }
    embedder(user: User, routeId: string, localOnly=false): (texts: string[], signal: AbortSignal, queryProjectId?: string) => Promise<number[][]> {
        return async (texts, signal, queryProjectId) => {
            const lease = await new RouteRouter(this).reserve({ user, preferredRouteId: routeId, purpose: 'embedding', localOnly, strategy: 'pinned', automaticSwitch:true, priority: 'background', maxWaitMs: 5000, signal });
            try {
                await this.activate(lease.provider.id, signal, undefined, { userId: user.id, automaticSwitch:lease.automaticSwitch });
                const maxEmbeddingChars = this.config.providers.find(provider => provider.id === lease.provider.id)?.maxEmbeddingChars;
                const request = { connection: lease.connection, model: lease.route.model, texts, signal, maxEmbeddingChars };
                const invokeBatch = this.queryCache.wrap(request, lease.invoke, user.id, lease.route.id, queryProjectId);
                const result = await embed({ ...request, secret: lease.secret, invokeBatch });
                return result.vectors;
            } finally { lease.release(); }
        };
    }
    async activate(providerId: string, signal: AbortSignal, onStatus: (text: string) => void = () => { }, actor?: { userId: string; runId?: string; taskId?: string; automaticSwitch?: boolean }, lifecycleSignal?: AbortSignal): Promise<void> {
        const configured = this.config.providers.find(p => p.id === providerId);
        const spec = configured?.activation;
        if (!spec)
            return;
        const provider = this.store.require<Provider>('provider', providerId);
        const journal = lifecycleJournal(this.store), resources = lifecycleResources(provider, this.config);
        journal.assertAvailable(resources);
        if (await isEngineReady(spec, signal))
            return;
        const residency = actor?.automaticSwitch && configured?.residency ? await residencyFence(configured,this.config,this.telemetry,signal) : undefined;
        assert(spec.switchUrl || spec.targetId && spec.recipeId, 409, 'ENGINE', 'Motore non pronto e attivazione non configurata.');
        const target = spec.targetId ? this.config.targets.find(t => t.id === spec.targetId) : undefined;
        if (!spec.switchUrl) assert(target, 409, 'CONFIG', 'Target attivazione non trovato.');
        signal.throwIfAborted();
        const releaseFence = target && spec.recipeId ? await acquireGitLifecycleFence(target, '.', 'lifecycle') : undefined;
        let operation: ReturnType<typeof journal.begin> | undefined;
        let httpDispatched = false;
        try {
            if (releaseFence) {
                await assertWorkspaceNotQuarantined(target!, '.', this.store.all<import('./contracts.ts').Run>('run'), id => this.config.targets.find(item => item.id === id), workspaceEffects(this.store));
            }
            operation = journal.begin({ ownerId: actor?.userId ?? provider.ownerId, providerId, resources, targetId: spec.targetId, recipeId: spec.recipeId, runId: actor?.runId, taskId: actor?.taskId, controlEndpoint: spec.switchUrl, nodeProtocol: spec.nodeProtocol });
            const operationId = operation.id;
            if (spec.switchUrl) {
                const delegated=Boolean(target && spec.recipeId && spec.nodeProtocol);
                await ensureHttpEngine({...spec,residency,operationId:operation.id},signal,status=>{
                    if (signal.aborted) return;
                    if (delegated && status==='switching') onStatus('Attivazione del modello configurato');
                    onStatus(status);
                }, { shutdown: lifecycleSignal ?? this.shutdown, onDispatch: generation => {
                    if (generation !== undefined && providerId === 'strix-nixlab1214' && configured.loadProbe?.pressureProfile === 'dual-strix-v1')
                        journal.recordGeneration(operationId,generation);
                    httpDispatched = true;
                } });
            }
            else {
                // The controller owns the cold launch until readiness, even after the HTTP client disconnects.
                const launch = lifecycleSignal ? AbortSignal.any([lifecycleSignal, AbortSignal.timeout(spec.timeoutMs ?? 300_000)]) : signal;
                onStatus('Attivazione del modello configurato');
                const result = await execute({ target: target!, operation: { kind: 'command', recipeId: spec.recipeId! }, operationId: operation.id, signal: launch,
                    assertWritable: async () => { journal.assertAvailable(resources, operationId); await assertWorkspaceNotQuarantined(target!, '.', this.store.all<import('./contracts.ts').Run>('run'), id => this.config.targets.find(item => item.id === id), workspaceEffects(this.store)); }, approve: async () => true });
                assert(result.ok, 502, 'ENGINE', 'Avvio motore fallito.');
                await waitEngineReady(spec, launch, onStatus);
            }
            journal.complete(operation.id);
        } catch (error) {
            if (operation && error instanceof LifecycleNotAdmitted) {
                journal.complete(operation.id, 'not_applied');
                throw new AppError(error.status ?? 503, error.code, error.message);
            }
            if (operation) {
                if (spec.switchUrl && !httpDispatched) journal.complete(operation.id, 'not_applied');
                else {
                    journal.uncertain(operation.id);
                    if (httpDispatched && providerId === 'strix-nixlab1214') {
                        const job = operation.id;
                        if (await recoverStoppedStartup(this,job,lifecycleSignal ?? this.shutdown ?? signal).catch(()=>false))
                            throw new AppError(503,'NODE_START_FAILED_STOPPED','Avvio DeepSeek interrotto prima dell’inferenza. I due nodi sono fermi e in pausa di sicurezza per 10 minuti.');
                        if (journal.list().some(item => item.id === job && item.state === 'uncertain'))
                            throw new AppError(503,'LIFECYCLE_UNCERTAIN','Avvio DeepSeek senza conferma. Richieste sospese sui due nodi in attesa di verifica. Il prompt non è stato inviato.');
                    }
                }
            }
            throw error;
        }
        finally { releaseFence?.(); }
        // A completed switch stays completed even if a subsequent load
        // sample is red or the waiting client disconnects.
        if (spec.nodeProtocol && configured && !signal.aborted)
            await this.loadMonitor.afterColdStart(configured, signal);
        // The dashboard refreshes even after a disconnect. The inference facade
        // checks its own request after the switch. Abort other callers here so
        // a cancelled chat cannot proceed to generation after a cold launch.
        if (!lifecycleSignal) signal.throwIfAborted();
    }
    async refresh(signal: AbortSignal): Promise<Telemetry[]> {
        if (this.refreshing)
            return this.refreshing;
        this.refreshing = (async () => {
            const linkSamples = this.refreshLinks(signal);
            await Promise.allSettled(this.config.nodes.map(async (node) => {
                const spec = node.telemetry;
                if (!spec) {
                    this.telemetry.set(node.id, { nodeId: node.id, status: 'unknown', quality: 'unknown' });
                    return;
                }
                try {
                    let data;
                    const started = Date.now();
                    if (spec.kind === 'native' && spec.targetId) {
                        const target = this.config.targets.find(t => t.id === spec.targetId);
                        assert(target, 400, 'CONFIG', 'Target telemetria mancante.');
                        const timeout = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
                        const result = await execute({ target, operation: { kind: 'telemetry' }, signal: timeout, approve: async () => false });
                        assert(result.ok, 502, 'TELEMETRY', 'Il target non ha completato la lettura.');
                        data = normalizeTelemetry(result.data, { id: node.id });
                    }
                    else {
                        assert(spec.url, 400, 'CONFIG', 'URL telemetria mancante.');
                        data = await sampleTelemetry({ id: node.id, url: spec.url, secret:spec.secretEnv ? process.env[spec.secretEnv] : undefined, gatewayNodeKey: spec.key as 'node01' | 'node02' | 'accelerator' | undefined }, signal);
                    }
                    if (signal.aborted) return;
                    const combined = combineObservation(this.telemetry.get(node.id), data, Date.now() - started, node.kind);
                    this.telemetry.set(node.id, combined);
                    const source = this.nodeSources.get(node.id);
                    if (source && data.quality === 'measured' && data.observedAt) this.persist('node', node.id, source, combined);
                }
                catch (error) {
                    if (signal.aborted) return;
                    const previous = this.telemetry.get(node.id);
                    this.telemetry.set(node.id, { ...previous, nodeId: node.id, status: 'offline', quality: previous?.quality ?? 'unknown', lastAttemptAt: now(), error: safeError(error) });
                }
            }));
            await linkSamples;
            return [...this.telemetry.values()];
        })();
        try {
            return await this.refreshing;
        }
        finally {
            this.refreshing = undefined;
        }
    }
}
export function resultMetrics(result: Pick<InferenceResult,'usage'|'metrics'>): Metrics {
    const u = result.usage, m = result.metrics;
    return { inputTokens: u?.inputTokens, outputTokens: u?.outputTokens, cachedInputTokens: u?.cachedInputTokens, totalTokens: u ? u.inputTokens + u.outputTokens : undefined, ttftMs: m.ttftMs, durationMs: m.totalMs, decodeTokensPerSecond: m.decodeTokensPerSecond, prefillMs: m.prefillMs, prefillTokensPerSecond: m.prefillTokensPerSecond, contextWindow: m.contextLimit, contextUsed: m.contextUsed, contextSource: m.contextUsed !== undefined ? 'provider' : undefined, source: m.sources.usage };
}
