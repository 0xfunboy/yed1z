import { routeTopology, sameNodeIds } from './model-identity.ts';
import { access, constants } from 'node:fs/promises';
import path from 'node:path';
import type { Account, ModelRoute, Project, Provider, Run, User } from './contracts.ts';
import type { AntigravityVerification, ConnectionDetection, ConnectionInput, ConnectionOptions, ConnectionPreset, ConnectionPresetId, ConnectionResult, NativeLoginSnapshot, PublicConnectionProvider } from './connection-types.ts';
import { Catalog } from './catalog.ts';
import { ConnectionHealth } from './connection-health.ts';
import { discoverModels } from './adapters/index.ts';
import { nativeAccountBusy } from './adapters/native.ts';
import { localInferenceSource } from './inference-sources.ts';
import type { LifecycleOperation } from './lifecycle-journal.ts';
import { isClaudeConsoleKey } from './adapters/claude-cli.ts';
import { antigravityLoginCommand } from './adapters/antigravity-profile.ts';
import { effectiveAccessPolicy, isAccessQuarantined } from './provider-access.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL } from './shared/provider-status.ts';
import { matchesConfiguredModel } from './shared/team-models.ts';
import { AppError, assert, endpoint, hash, id, now, object, safeError, str, textList } from './util.ts';

const PRESETS: ConnectionPreset[] = [
  { id: 'codex', label: 'Codex', kind: 'codex', authentication: 'device-login', docsUrl: 'https://developers.openai.com/codex/cli', description: 'Accesso ufficiale con un profilo privato per account.' },
  { id: 'antigravity', label: 'Antigravity', kind: 'antigravity', authentication: 'runtime-login', docsUrl: 'https://antigravity.google/docs/ide/extensions/acp', description: 'Login ufficiale Google in un profilo CLI dedicato, con modelli rilevati via ACP.' },
  { id: 'claude-cli', label: 'Claude Code', kind: 'claude-cli', authentication: 'api-key', docsUrl: 'https://code.claude.com/docs/en/authentication', description: 'CLI ufficiale con una chiave personale Claude Console.' },
  { id: 'openai', label: 'OpenAI API', kind: 'openai-responses', authentication: 'api-key', defaultUrl: 'https://api.openai.com/v1', description: 'Chiave API e discovery dei modelli.' },
  { id: 'gemini', label: 'Gemini API', kind: 'gemini', authentication: 'api-key', defaultUrl: 'https://generativelanguage.googleapis.com/v1beta', description: 'Chiave API Google e catalogo Gemini.' },
  { id: 'anthropic', label: 'Claude API', kind: 'anthropic', authentication: 'api-key', defaultUrl: 'https://api.anthropic.com/v1', description: 'Chiave Claude Console e catalogo Anthropic.' },
  { id: 'ollama', label: 'Ollama', kind: 'ollama', authentication: 'optional-key', defaultUrl: 'http://127.0.0.1:11434', description: 'Modelli locali sul coordinator o su un endpoint configurato.' },
  { id: 'lmstudio', label: 'LM Studio', kind: 'openai-compatible', authentication: 'optional-key', defaultUrl: 'http://127.0.0.1:1234/v1', description: 'Server locale compatibile OpenAI.' },
  { id: 'gemrouter', label: 'GemRouter', kind: 'openai-compatible', authentication: 'optional-key', description: 'Il tuo router come ulteriore fornitore di inferenza.' },
  { id: 'custom', label: 'API compatibile OpenAI', kind: 'openai-compatible', authentication: 'optional-key', description: 'Incolla l’URL del server; i modelli vengono rilevati insieme.' }
];
const SCOPE = 'Solo Ollama e LM Studio su loopback del coordinator, più gli endpoint già configurati e visibili. Nessuna scansione della rete.';
const NATIVE = new Set(['codex', 'antigravity']);
const LOCAL_PRESETS = new Set(['ollama', 'lmstudio', 'custom']);
const TEAM_PRESETS = new Set([...NATIVE, 'claude-cli', ...LOCAL_PRESETS]);
const allowedFields = new Set(['preset', 'providerId', 'accountId', 'createAccount', 'label', 'accountLabel', 'baseUrl', 'secret', 'shared', 'quotaDomain', 'requestId', 'nodeIds', 'resourceGroupIds', 'modelIds']);
interface Enrollment { id: string; ownerId: string; providerId: string; accountId: string; createdAt: string; }
interface EnrollmentScope { providerId?: string; }
interface NativeLogin {
  snapshot: Exclude<NativeLoginSnapshot, { status: 'idle' }>;
  controller: AbortController;
  onState: (state: NativeLoginSnapshot) => void;
  active: boolean;
  respond?: (code:string)=>void;
}
const optional = (value: unknown, name: string, max = 200): string | undefined => value === undefined || value === '' ? undefined : str(value, name, max).trim();
const operator = (user: User): boolean => user.role === 'admin' || user.role === 'operator';
const publicProvider = ({ command, args, env, ...provider }: Provider): PublicConnectionProvider => provider;
const closedRuns = new Set<Run['status']>(['succeeded', 'failed', 'cancelled']);
function presetId(value: unknown): ConnectionPresetId | undefined {
  if (value === undefined) return;
  const name = value === 'openai-compatible' ? 'custom' : value === 'openai-responses' ? 'openai' : value;
  assert(PRESETS.some(p => p.id === name), 400, 'PRESET', 'Scegli una connessione supportata.');
  return name as ConnectionPresetId;
}
function presetFor(provider: Provider): ConnectionPresetId {
  return provider.tag === 'gemrouter' ? 'gemrouter' : provider.kind === 'openai-compatible' ? 'custom' : provider.kind === 'openai-responses' ? 'openai' : provider.kind;
}
/** Accept a copied API method URL as well as its base URL; never retain URL credentials or queries. */
function baseUrl(value: string, preset: ConnectionPreset): string {
  let parsed = endpoint(value);
  parsed = preset.kind === 'ollama' ? parsed.replace(/\/api\/(?:tags|chat|generate|embed)$/, '') : parsed.replace(/\/(?:chat\/completions|responses|models|messages)$/, '');
  if (preset.kind === 'openai-compatible' && new URL(parsed).pathname === '/') parsed += '/v1';
  return parsed;
}
async function executableAvailable(provider: Provider): Promise<boolean> {
  const command = provider.command ?? (provider.kind === 'antigravity' ? 'agy' : provider.kind === 'claude-cli' ? 'claude' : 'codex');
  const candidates = path.isAbsolute(command) || command.includes(path.sep) ? [path.resolve(command)] : (provider.env?.PATH ?? process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map(folder => path.join(folder, command));
  for (const candidate of candidates) try { await access(candidate, constants.X_OK); return true; } catch { /* Try the next configured PATH entry. */ }
  return false;
}

/** One recoverable enrollment: credentials never leave the encrypted store or enter the receipt. */
export class Connections {
  readonly catalog: Catalog;
  private readonly pending = new Map<string, { signature: string; promise: Promise<ConnectionResult>; scope: EnrollmentScope }>();
  private readonly logins = new Map<string, NativeLogin>();
  constructor(catalog: Catalog) { this.catalog = catalog; }
  private visible(user: User): Provider[] {
    const accountProviders = new Set(this.catalog.accounts(user).map(account => account.providerId));
    return this.catalog.store.all<Provider>('provider').filter(provider => this.catalog.sourceAllowed(provider) && this.catalog.teamCanAccess(user, provider) &&
      (provider.ownerId === user.id || accountProviders.has(provider.id) || this.catalog.config.providers.some(p => p.id === provider.id)));
  }
  options(user: User): ConnectionOptions {
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Il profilo lettore non può collegare account.');
    const accounts = this.catalog.accounts(user), models = this.catalog.models(user);
    const config = this.catalog.config;
    const presets = PRESETS.filter(p => config.includedUsageOnly ? NATIVE.has(p.kind) : !config.cliAndLocalOnly || TEAM_PRESETS.has(p.id));
    return { presets: operator(user) ? structuredClone(presets) : [], configured: this.visible(user).filter(p => operator(user) || !NATIVE.has(p.kind)).map(provider => ({ provider: publicProvider(provider), accounts: accounts.filter(a => a.providerId === provider.id), modelCount: models.filter(m => m.providerId === provider.id).length })), detectionScope: SCOPE };
  }
  private canManageAccount(user: User, provider: Provider, account: Account): boolean {
    return user.role !== 'viewer' && !account.removedAt &&
      (!NATIVE.has(provider.kind) && !provider.claudeSubscription || operator(user)) &&
      (account.ownerId === user.id || this.catalog.canManageTeamAccount(user, provider, account));
  }
  managedAccount(user: User, id: string) {
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Serve il permesso di modifica.');
    const account = this.catalog.store.require<Account>('account', id);
    assert(!account.removedAt, 404, 'NOT_FOUND', 'Account rimosso.');
    const provider = this.catalog.store.require<Provider>('provider', account.providerId);
    assert(account.ownerId === user.id || this.catalog.canManageTeamAccount(user, provider, account), 404, 'NOT_FOUND', 'Account non disponibile.');
    if (provider.claudeSubscription) assert(this.catalog.canUseAccount(user, account), 404, 'NOT_FOUND', 'Account non disponibile.');
    assert(this.canManageAccount(user, provider, account), 403, 'TRUSTED_EXECUTION', 'Le CLI sono riservate agli operatori fidati.');
    if (account.label === 'Principale' && provider.ownerId === account.ownerId && this.catalog.config.providers.some(item => item.id === provider.id) &&
      !this.catalog.store.all<Account>('account').some(item=>item.providerId===provider.id && item.ownerId===account.ownerId && item.configuredDefault))
      account.configuredDefault = true;
    return {account, provider};
  }
  private requireIdleAccount(account: Account): void {
    const usage = this.catalog.scheduler.inspect(['account:' + account.id]);
    assert(!this.logins.get(account.id)?.active && !this.catalog.catalogBusy(account.id) && usage.activeCount === 0 && usage.queueCount === 0,
      409, 'ACCOUNT_BUSY', 'L’account è in uso. Riprova quando l’attività è terminata.');
  }
  editAccount(user: User, id: string, input: Record<string, unknown>): Account {
    const { account, provider } = this.managedAccount(user, id);
    assert(this.catalog.canUseAccount(user, account), 409, 'INFERENCE_SOURCE', 'Questa sorgente è fuori dalla configurazione attiva.');
    assert(Object.keys(input).every(key => ['label','secret','quotaDomain'].includes(key)), 400, 'INVALID', 'Impostazione account non disponibile.');
    const label = str(input.label, 'Nome account', 120).trim();
    assert(label.length > 0, 400, 'INVALID', 'Inserisci un nome per l’account.');
    const store = this.catalog.store;
    assert(!store.all<Account>('account').some(other => other.id !== id && !other.removedAt && other.ownerId === account.ownerId &&
      other.providerId === provider.id && other.label.toLowerCase() === label.toLowerCase()), 409, 'ACCOUNT_LABEL', 'Questo nome è già in uso.');
    // Saving a credential is distinct from renaming or reading a catalogue.
    const secret = optional(input.secret,'Chiave API',65536);
    if (secret) {
      assert(account.ownerId === user.id, 403, 'FORBIDDEN', 'La credenziale può essere sostituita dal titolare.');
      assert(!provider.claudeSubscription, 409, 'CONFIGURED_PROVIDER', 'Claude Code personale usa l’accesso ufficiale sul coordinator.');
      assert(!this.catalog.config.includedUsageOnly, 409, 'INCLUDED_USAGE_ONLY', 'La credenziale di un motore locale si configura sul coordinator.');
      assert(provider.kind !== 'claude-cli' || isClaudeConsoleKey(secret), 400, 'CLAUDE_AUTH', 'Inserisci una chiave Claude Console. I token di abbonamento non sono accettati.');
      assert(!NATIVE.has(provider.kind), 400, 'NATIVE_AUTH', 'Usa l’accesso ufficiale del provider.');
      assert(!this.catalog.config.providers.find(item=>item.id===provider.id)?.secretEnv || !account.configuredDefault,
        409, 'CONFIGURED_PROVIDER', 'La chiave di questo account è impostata sul coordinator.');
      this.requireIdleAccount(account);
    }
    if (label !== account.label) {
      account.label = label;
      account.automaticLabel = false;
    }
    if (input.quotaDomain !== undefined) {
      assert(account.ownerId === user.id && operator(user) && provider.kind !== 'antigravity',403,'FORBIDDEN','Il dominio quota si configura dal profilo del titolare.');
      const domain = optional(input.quotaDomain,'Dominio quota',120)?.normalize('NFC') || undefined;
      assert(!domain || !/[\x00-\x1f\x7f]/.test(domain),400,'INVALID','Dominio quota non valido.');
      account.quotaDomain = domain;
    }
    store.transaction(() => {
      if (secret) {
        store.setSecret(id,secret);
        account.hasSecret = true;
        if (account.accessIssue?.kind === 'authentication') delete account.accessIssue;
        account.status = account.accessIssue ? 'error' : 'unknown';
        delete account.quota; delete account.catalogObservedAt; delete account.catalogAttemptedAt; delete account.catalogProblem;
        for (const route of store.all<ModelRoute>('model').filter(item=>item.accountId===id)) new ConnectionHealth(this.catalog).clear(route.id);
      }
      store.put('account',account);
    });
    return this.catalog.accounts(user).find(item=>item.id===id)!;
  }
  removeAccount(user: User, id: string): Account {
    const {account, provider} = this.managedAccount(user, id);
    this.requireIdleAccount(account);
    const store = this.catalog.store;
    const routes = store.all<ModelRoute>('model').filter(route => route.accountId === id);
    assert(!this.protectedAccount(provider, account, routes), 409, 'CONFIGURED_PROVIDER', 'Questo account serve un motore o una rotta configurati sul coordinator.');
    store.transaction(() => this.retireAccounts([account], now(), routes));
    return account;
  }
  private retireAccounts(accounts: Account[], at: string, routes: ModelRoute[]): void {
    const store = this.catalog.store;
    for (const account of accounts) {
      store.put<Account>('account', {...account, removedAt:at, hasSecret:false, status:'unknown', quota:undefined, shared:false, grantedUserIds:[]});
      store.removeSecret(account.id);
    }
    for (const route of routes) store.put<ModelRoute>('model', {...route, enabled:false, archived:true});
  }
  private protectedProvider(provider: Provider, routes: ModelRoute[]): boolean {
    const { config } = this.catalog;
    const seed = config.providers.find(item => item.id === provider.id);
    if (provider.id === config.defaultEmbeddingProviderId || this.catalog.managedTeamSource(provider) || seed?.activation) return true;
    if (NATIVE.has(provider.kind) || provider.kind === 'claude-cli') return false;
    const defaults = [config.defaultChatModel, config.inferenceListener?.defaultChatModel].filter(Boolean);
    return !!seed?.models?.some(model => model.aliases?.length) || !!seed && !config.demo &&
      (seed.sharedAccount !== false || localInferenceSource(seed)) || routes.some(route => defaults.includes(route.id) || defaults.includes(route.model));
  }
  private protectedAccount(provider: Provider, account: Account, routes: ModelRoute[]): boolean {
    const configured = account.configuredDefault || (account.ownerId === provider.ownerId && account.label === 'Principale');
    const { config } = this.catalog;
    return routes.some(route => this.protectedModel(provider, route)) || !!configured &&
      (this.catalog.managedTeamSource(provider) || provider.id === config.defaultEmbeddingProviderId ||
        config.providers.some(item => item.id === provider.id && item.activation));
  }
  protectedModel(provider: Provider, route: ModelRoute): boolean {
    const { config } = this.catalog;
    const seed = config.providers.find(item => item.id === provider.id);
    const defaults = [config.defaultChatModel, config.inferenceListener?.defaultChatModel];
    return defaults.includes(route.id) || defaults.includes(route.model) ||
      matchesConfiguredModel(route, config.defaultConversationModel) ||
      matchesConfiguredModel(route, config.defaultMissionPlanner) ||
      !!seed?.models?.some(model => model.model === route.model && model.aliases?.length) ||
      provider.id === config.defaultEmbeddingProviderId && route.capabilities.includes('embedding');
  }
  requireArchivableModel(provider: Provider, account: Account, route: ModelRoute): void {
    assert(!this.protectedModel(provider, route), 409, 'CONFIGURED_MODEL', 'Questo modello è richiesto dalla configurazione del gateway o del progetto predefinito.');
    this.requireIdleAccount(account);
  }
  modelManagement(user: User, accounts: Account[], models: ModelRoute[]) {
    const editableAccountIds: string[] = [], removableAccountIds: string[] = [], removableModelIds: string[] = [];
    for (const { id } of accounts) {
      const account = this.catalog.store.require<Account>('account', id);
      const provider = this.catalog.store.require<Provider>('provider', account.providerId);
      if (!this.canManageAccount(user, provider, account)) continue;
      const routes = models.filter(route => route.accountId === account.id);
      editableAccountIds.push(account.id);
      if (!this.protectedAccount(provider, account, routes)) removableAccountIds.push(account.id);
      if (operator(user)) removableModelIds.push(...routes.filter(route => !route.archived && !this.protectedModel(provider, route)).map(route => route.id));
    }
    return { editableAccountIds, removableAccountIds, removableModelIds };
  }
  private canManageProvider(user: User, provider: Provider, accounts: Account[]): boolean {
    return provider.ownerId === user.id || accounts.some(account => this.catalog.canManageTeamAccount(user, provider, account));
  }
  removableProviderIds(user: User, providers: Provider[]): string[] {
    if (!operator(user)) return [];
    const { store } = this.catalog;
    const accounts = store.all<Account>('account').filter(account => !account.removedAt);
    const routes = store.all<ModelRoute>('model');
    return providers.filter(provider => {
      if (provider.archivedAt || this.protectedProvider(provider, routes.filter(route => route.providerId === provider.id))) return false;
      const linked = accounts.filter(account => account.providerId === provider.id);
      return this.canManageProvider(user, provider, linked) && linked.every(account => this.canManageAccount(user, provider, account));
    }).map(provider => provider.id);
  }
  removeProvider(user: User, id: string): User[] {
    assert(operator(user), 403, 'FORBIDDEN', 'Serve il ruolo di operatore per rimuovere una connessione.');
    const store = this.catalog.store;
    const provider = store.require<Provider>('provider', id);
    const accounts = store.all<Account>('account').filter(account => account.providerId === id && !account.removedAt);
    assert(this.canManageProvider(user, provider, accounts), 404, 'NOT_FOUND', 'Connessione non disponibile.');
    if (provider.archivedAt) return [user];
    const routes = store.all<ModelRoute>('model').filter(route => route.providerId === id);
    assert(!this.protectedProvider(provider, routes), 409, 'CONFIGURED_PROVIDER', 'Questa connessione è gestita dal coordinator.');
    assert(accounts.every(account => this.canManageAccount(user, provider, account)), 409, 'PROVIDER_SHARED_ACCOUNTS', 'Altri titolari hanno account personali su questa connessione.');
    assert(![...this.pending.values()].some(entry => entry.scope.providerId === id), 409, 'PROVIDER_BUSY', 'Attendi il completamento del collegamento in corso.');
    this.assertTopologyIdle(provider, 'PROVIDER_BUSY');
    assert(!store.all<LifecycleOperation>('lifecycle-operation').some(operation => operation.providerId === id &&
      (operation.state === 'running' || operation.state === 'uncertain')), 409, 'PROVIDER_BUSY', 'Attendi la conclusione o riconcilia la commutazione in corso.');
    for (const account of accounts) this.requireIdleAccount(account);
    const affected = store.all<User>('user').filter(candidate => candidate.id === user.id ||
      accounts.some(account => this.catalog.canUseAccount(candidate, account)));
    const at = now();
    store.transaction(() => {
      store.put<Provider>('provider', {...provider, archivedAt:at, enabled:false});
      this.retireAccounts(accounts, at, routes);
    });
    return affected;
  }
  nativeLogin(user: User, accountId: string): NativeLoginSnapshot {
    assert(operator(user), 403, 'TRUSTED_EXECUTION', 'Le CLI sono riservate agli operatori fidati.');
    assert(!this.catalog.store.own<Account>(user, 'account', accountId).removedAt, 404, 'NOT_FOUND', 'Account rimosso.');
    return this.logins.get(accountId)?.snapshot ?? { accountId, status: 'idle' };
  }
  async antigravityVerification(user: User, accountId: string, signal: AbortSignal): Promise<AntigravityVerification> {
    assert(operator(user), 403, 'TRUSTED_EXECUTION', 'Le CLI sono riservate agli operatori fidati.');
    const { account, provider } = this.managedAccount(user, accountId);
    assert(account.ownerId === user.id && provider.enabled && this.catalog.canUseAccount(user, account), 404, 'NOT_FOUND', 'Account non disponibile.');
    assert(provider.kind === 'antigravity' && account.nativeProfile === 'isolated', 409, 'ANTIGRAVITY_PROFILE', 'Serve un profilo Antigravity personale.');
    if (isAccessQuarantined(account)) this.catalog.assertAccessAvailable(account);
    const check = await this.catalog.observeAntigravityUsage(provider, account, signal);
    signal.throwIfAborted();
    const current = this.catalog.store.require<Account>('account', accountId);
    assert(!current.removedAt && current.ownerId === user.id, 404, 'NOT_FOUND', 'Account non disponibile.');
    const actor = this.catalog.store.require<User>('user', user.id);
    assert(operator(actor), 403, 'TRUSTED_EXECUTION', 'Le CLI sono riservate agli operatori fidati.');
    const health = new ConnectionHealth(this.catalog);
    const routes = this.catalog.store.all<ModelRoute>('model').filter(route => route.accountId === accountId && route.enabled && !route.archived);
    const observed = routes.map(route => ({route, chat: health.route(route).checks.chat}));
    const wasBlocked = observed.some(({chat}) => chat.state === 'failed' && chat.detail === ANTIGRAVITY_VERIFICATION_DETAIL);
    if (check.state === 'verification-required') {
      for (const route of routes) health.record(route, {chat: {state: 'failed', detail: ANTIGRAVITY_VERIFICATION_DETAIL, source: 'runtime'}}, user.id);
      return {chatAccess: 'verification-required', ...(check.accountVerificationUri && {accountVerificationUri: check.accountVerificationUri})};
    }
    if (check.state === 'quota-observed' && wasBlocked) {
      for (const {route, chat} of observed) if (chat.state === 'failed' && chat.detail === ANTIGRAVITY_VERIFICATION_DETAIL)
        health.record(route, {chat: {state: 'unknown', detail: 'Quota rilevata dalla CLI. La prima risposta confermerà l’accesso alla chat.', source: 'runtime'}}, user.id);
    } else if (wasBlocked) return {chatAccess: 'verification-required'};
    return {chatAccess: observed.some(({chat}) => chat.state === 'verified') ? 'available' : 'unknown'};
  }
  startNativeLogin(user: User, accountId: string, signal: AbortSignal, onState: NativeLogin['onState']): NativeLoginSnapshot {
    this.nativeLogin(user, accountId);
    const account = this.catalog.store.require<Account>('account', accountId);
    if (isAccessQuarantined(account)) this.catalog.assertAccessAvailable(account);
    const provider = this.catalog.store.require<Provider>('provider', account.providerId);
    assert(provider.enabled, 409, 'DISABLED', 'Questa connessione è disabilitata.');
    assert(NATIVE.has(provider.kind), 409, 'NATIVE_LOGIN_TERMINAL', 'Completa il login ufficiale tramite le istruzioni di collegamento dell’account.');
    const existing = this.logins.get(accountId);
    if (existing?.active) return existing.snapshot;
    assert(this.logins.size < 1000 || existing, 429, 'BUSY', 'Sono già in corso troppe operazioni di login.');
    // Reauthentication can replace the provider identity. It never inherits a previous mission grant.
    if(account.isolatedMissionGrant) {
      account.isolatedMissionGrant={...account.isolatedMissionGrant,userIds:[],revision:account.isolatedMissionGrant.revision+1};
      this.catalog.store.put('account',account);
      for(const actorId of this.catalog.config.inferenceTeamUserIds ?? []) this.catalog.store.emit({ownerId:actorId,type:'state.changed'});
    }
    const operationId = id('login');
    const login: NativeLogin = { snapshot: { accountId, operationId, status: 'starting' }, controller: new AbortController(), onState, active: true };
    this.logins.set(accountId, login);
    const scope = AbortSignal.any([signal, login.controller.signal]);
    const authScope = AbortSignal.any([scope, AbortSignal.timeout(300000)]);
    const update = (snapshot: NativeLogin['snapshot']): void => {
      login.snapshot = snapshot;
      try { login.onState(snapshot); } catch { /* A disconnected observer cannot change the login outcome. */ }
    };
    void this.catalog.login(user, accountId, event => {
      if (authScope.aborted) return;
      login.respond=event.respond;
      update({ accountId, operationId, status:'pending', verificationUri:event.verificationUri,
        ...(event.userCode ? { userCode:event.userCode } : {}), ...(event.respond ? { responseRequired:true } : {}) });
    }, authScope).then(async () => {
      const antigravity = provider.kind === 'antigravity' && account.nativeProfile === 'isolated';
      if (antigravity) update({accountId, operationId, status: 'starting', phase: 'checking-account'});
      const result = await this.catalog.discover(user, accountId, AbortSignal.any([scope, AbortSignal.timeout(30000)]));
      scope.throwIfAborted();
      assert(result.account.status === 'ready' || result.account.status === 'cooldown', 409, 'NATIVE_AUTH', 'Login completato, verifica di sessione e catalogo da ripetere.');
      const verification = antigravity ? await this.antigravityVerification(user, accountId, scope) : undefined;
      update({ accountId, operationId, status: 'complete', discovered: true, models: result.models, warnings: result.warnings, ...verification });
    }).catch(error => {
      const cancelled = login.controller.signal.aborted;
      update({ accountId, operationId, status: cancelled ? 'cancelled' : 'error', message: cancelled ? 'Login annullato.' : safeError(error) });
    }).finally(() => {
      login.active = false; delete login.respond;
      const cleanup = setTimeout(() => { if (this.logins.get(accountId) === login) this.logins.delete(accountId); }, 300000);
      cleanup.unref();
    });
    return login.snapshot;
  }
  respondNativeLogin(user:User,accountId:string,operationId:string,code:string):NativeLoginSnapshot {
    const state=this.nativeLogin(user,accountId), login=this.logins.get(accountId);
    assert(login?.active && state.status==='pending' && state.operationId===operationId && state.responseRequired && login.respond,409,'LOGIN_STATE','Richiesta di accesso scaduta o già conclusa.');
    login.respond(code);
    delete login.respond;
    login.snapshot={accountId,operationId,status:'starting',phase:'submitting-code'};
    login.onState(login.snapshot);
    return login.snapshot;
  }
  cancelNativeLogin(user: User, accountId: string): NativeLoginSnapshot {
    const snapshot = this.nativeLogin(user, accountId);
    const login = this.logins.get(accountId);
    if (!login?.active || snapshot.status === 'idle' || snapshot.status === 'complete') return snapshot;
    const cancelled = { accountId, operationId: snapshot.operationId, status: 'cancelled' as const, message: 'Login annullato.' };
    login.snapshot = cancelled;
    login.controller.abort();
    return cancelled;
  }
  private assertTopologyIdle(provider: Provider, code = 'TOPOLOGY_BUSY'): void {
    const store = this.catalog.store;
    const action = code === 'PROVIDER_BUSY' ? 'rimuovere la connessione' : 'modificare nodi e risorse';
    // These private semaphores also cover facade API and embedding requests,
    // which can own a lease without a persisted harness run.
    const accountGroups = store.all<Account>('account').filter(account => account.providerId === provider.id).map(account => 'account:' + account.id);
    const activity = this.catalog.scheduler.inspect(accountGroups);
    assert(activity.activeCount === 0 && activity.queueCount === 0, 409, code, `La connessione ha richieste attive o in coda. Attendi la conclusione prima di ${action}.`);
    const routeIds = new Set(store.all<ModelRoute>('model').filter(model => model.providerId === provider.id).map(model => model.id));
    const openRun = store.all<Run>('run').some(run => {
      if (closedRuns.has(run.status) && !run.operations?.some(operation => ['dispatched','awaiting_approval','running','uncertain'].includes(operation.state))) return false;
      const project = store.get<Project>('project', run.projectId);
      const referenced = [run.routeId, ...(run.routing?.strategy === 'auto' ? run.routing.fallbackRouteIds : []),
        ...run.tasks.flatMap(task => [task.routeId, task.routing?.requestedRouteId, task.routing?.chosenRouteId,
          ...task.attempts?.flatMap(attempt => [attempt.requestedRouteId,attempt.routeId]) ?? []]),
        ...(run.mode === 'mission' ? [...Object.values(project?.routes ?? {}), ...Object.values(run.spec?.routes ?? {}),
          ...Object.values(run.spec?.taskModelPool ?? {}).flat()] : [project?.routes.embedding, run.spec?.routes.embedding])];
      return referenced.some(route => route !== undefined && routeIds.has(route));
    });
    assert(!openRun, 409, code, `Una missione o conversazione usa ancora questa connessione. Concludi, annulla o riconcilia l’attività prima di ${action}.`);
  }
  async connect(user: User, raw: ConnectionInput, signal: AbortSignal): Promise<ConnectionResult> {
    assert(user.role !== 'viewer', 403, 'FORBIDDEN', 'Il profilo lettore non può collegare account.');
    const body = object(raw);
    assert(Object.keys(body).every(key => allowedFields.has(key)), 400, 'INVALID', 'La connessione contiene campi non consentiti.');
    const requestId = optional(body.requestId, 'Richiesta', 120);
    if (requestId) assert(/^[a-zA-Z0-9_-]+$/.test(requestId), 400, 'INVALID', 'Identificatore richiesta non valido.');
    const key = requestId ? `${user.id}:${requestId}` : id('connect');
    const signature = hash(JSON.stringify(body));
    const active = this.pending.get(key);
    if (active) { assert(active.signature === signature, 409, 'IN_PROGRESS', 'Questa connessione è già in verifica. Attendi l’esito prima di modificarla.'); return active.promise; }
    assert(this.pending.size < 64, 429, 'BUSY', 'Sono già in corso molte verifiche di connessione. Riprova tra poco.');
    const scope: EnrollmentScope = {};
    const promise = this.enroll(user, body, requestId, signal, scope);
    this.pending.set(key, { signature, promise, scope });
    try {
      const result = await promise;
      return { ...result, readiness: result.models.map(route => new ConnectionHealth(this.catalog).route(route)) };
    } finally { this.pending.delete(key); }
  }
  private async enroll(user: User, body: Record<string, unknown>, requestId: string | undefined, signal: AbortSignal, scope: EnrollmentScope): Promise<ConnectionResult> {
    signal.throwIfAborted();
    const store = this.catalog.store;
    const receiptId = requestId ? 'enroll_' + hash(`${user.id}:${requestId}`) : undefined;
    const receipt = receiptId ? store.get<Enrollment>('connection-enrollment', receiptId) : undefined;
    const requestedProvider = optional(body.providerId, 'Connessione');
    const requestedAccount = optional(body.accountId, 'Account');
    assert(body.createAccount === undefined || typeof body.createAccount === 'boolean', 400, 'INVALID', 'Operazione account non valida.');
    const creating = body.createAccount === true;
    assert(!creating || (!!requestId && !requestedAccount), 400, 'ENROLLMENT', 'Un nuovo account richiede un identificatore di richiesta e un profilo distinto.');
    if (receipt) assert((!requestedProvider || receipt.providerId === requestedProvider) && (!requestedAccount || receipt.accountId === requestedAccount), 409, 'ENROLLMENT', 'La richiesta appartiene a un altro collegamento.');
    let account = requestedAccount || receipt?.accountId ? store.own<Account>(user, 'account', requestedAccount ?? receipt!.accountId) : undefined;
    assert(!account?.removedAt, 404, 'NOT_FOUND', 'Account rimosso. Aggiungi un nuovo collegamento.');
    const existingId = requestedProvider ?? receipt?.providerId ?? account?.providerId;
    let provider = existingId ? this.visible(user).find(p => p.id === existingId) : undefined;
    if (existingId) assert(provider, 404, 'NOT_FOUND', 'Connessione non disponibile.');
    if (account) assert(provider?.id === account.providerId, 400, 'ACCOUNT', 'Account e connessione non corrispondono.');
    const selected = presetId(body.preset) ?? (provider ? presetFor(provider) : undefined);
    assert(selected, 400, 'PRESET', 'Scegli il tipo di connessione.');
    const preset = PRESETS.find(p => p.id === selected)!;
    const config = this.catalog.config;
    assert(!config.includedUsageOnly || NATIVE.has(preset.kind) || !!provider && this.catalog.sourceAllowed(provider),
        409, 'INCLUDED_USAGE_ONLY', 'Usa una CLI ufficiale o un server di inferenza locale già autorizzato dal coordinator.');
    assert(!config.cliAndLocalOnly || TEAM_PRESETS.has(selected) || !!provider && this.catalog.sourceAllowed(provider), 409, 'INFERENCE_SOURCE', 'Questa installazione usa le CLI ufficiali e i server di inferenza locali.');
    if (provider) assert(provider.kind === preset.kind, 400, 'PRESET', 'Tipo di connessione non corrispondente.');
    const native = NATIVE.has(preset.kind);
    const claude = preset.kind === 'claude-cli';
    if (native || claude) assert(operator(user), 403, 'TRUSTED_EXECUTION', 'Le CLI sono riservate agli operatori fidati.');
    const secret = optional(body.secret, 'Credenziale', 65536);
    assert(!config.includedUsageOnly || !secret, 409, 'INCLUDED_USAGE_ONLY', 'La credenziale di un motore locale si configura sul coordinator.');
    assert(!claude || isClaudeConsoleKey(secret ?? (account ? store.secret(account.id) : undefined)), 400, 'CLAUDE_AUTH', 'Inserisci una chiave Claude Console personale. I token di abbonamento non sono accettati.');
    assert(!native || !secret, 400, 'NATIVE_AUTH', 'Per questa CLI usa il login ufficiale, senza incollare API key o token.');
    const suppliedUrl = optional(body.baseUrl, 'URL', 4000);
    const url = native || claude ? undefined : provider && (!suppliedUrl || endpoint(suppliedUrl) === endpoint(provider.baseUrl)) ? endpoint(provider.baseUrl) : baseUrl(suppliedUrl ?? preset.defaultUrl ?? '', preset);
    if (provider && url) assert(endpoint(provider.baseUrl) === url, 409, 'ENDPOINT_CHANGED', 'L’endpoint è cambiato: avvia una nuova connessione per non modificare gli account già collegati.');
    if (!provider) {
      const candidates = this.visible(user).filter(p => p.kind === preset.kind && (native || p.baseUrl === url) && (native || p.ownerId === user.id || this.catalog.config.providers.some(seed => seed.id === p.id)));
      provider = creating && native
        ? candidates.find(p => p.enabled && this.catalog.config.providers.some(seed => seed.id === p.id)) ?? candidates.find(p => p.enabled) ?? candidates[0]
        : candidates[0];
    }
    if (provider) assert(provider.enabled, 409, 'DISABLED', 'Questa connessione è disabilitata nella configurazione del servizio.');
    const reusedProvider = !!provider;
    const label = optional(body.label, 'Nome connessione', 120) ?? preset.label;
    const ownedAccounts = store.all<Account>('account').filter(a => a.ownerId === user.id && a.providerId === provider?.id);
    const previousName = account?.label;
    let accountLabel = optional(body.accountLabel, 'Nome account', 120) ?? previousName;
    if (creating && !accountLabel) {
      let number = ownedAccounts.length + 1;
      while (ownedAccounts.some(a => a.label === `Account ${number}`)) number++;
      accountLabel = `Account ${number}`;
    }
    accountLabel ??= 'Principale';
    assert(!creating || account || !ownedAccounts.some(a => !a.removedAt && a.label.toLowerCase() === accountLabel.toLowerCase()), 409, 'ACCOUNT_LABEL', 'Esiste già un account con questo nome. Scegli un nome diverso.');
    let nodeIds = body.nodeIds === undefined ? provider?.nodeIds ?? [] : textList(body.nodeIds);
    let resourceGroupIds = body.resourceGroupIds === undefined ? provider?.resourceGroupIds ?? [] : textList(body.resourceGroupIds);
    if (!provider && !nodeIds.length && url && ['ollama', 'lmstudio'].includes(selected)) {
      const host = new URL(url).hostname.toLowerCase();
      const known = new Set(this.catalog.config.nodes.filter(node => node.host?.toLowerCase() === host).map(node => node.id));
      for (const link of this.catalog.config.links) if (link.address?.toLowerCase() === host) known.add(link.to);
      if (['localhost', '127.0.0.1', '[::1]'].includes(host)) {
        for (const target of this.catalog.config.targets.filter(target => target.kind === 'local')) known.add(target.nodeId);
        if (!known.size) for (const node of this.catalog.config.nodes.filter(node => node.capabilities.includes('coordinator'))) known.add(node.id);
      }
      if (known.size === 1) nodeIds = [...known];
      if (nodeIds.length && !resourceGroupIds.length) resourceGroupIds = this.catalog.config.resourceGroups.filter(group => group.nodeIds.some(node => nodeIds.includes(node))).map(group => group.id);
    }
    assert(nodeIds.every(key => this.catalog.config.nodes.some(node => node.id === key)) && resourceGroupIds.every(key => this.catalog.config.resourceGroups.some(group => group.id === key)), 400, 'RESOURCE', 'Risorsa sconosciuta.');
    let previousTopology: Pick<Provider, 'nodeIds' | 'resourceGroupIds'> | undefined;
    if (provider && (!sameNodeIds(nodeIds, provider.nodeIds) || !sameNodeIds(resourceGroupIds, provider.resourceGroupIds))) {
      assert(!this.catalog.config.providers.some(configured => configured.id === provider!.id), 409, 'CONFIGURED_PROVIDER', 'Questa connessione è definita nel file di configurazione del coordinator. Modifica nodi e risorse nel file e riavvia il servizio; il collegamento dell’account non li sovrascrive.');
      assert(operator(user) && provider.ownerId === user.id, 403, 'FORBIDDEN', 'Solo l’operatore proprietario può modificare i nodi e le risorse di questa connessione.');
      this.assertTopologyIdle(provider);
      previousTopology = { nodeIds: provider.nodeIds, resourceGroupIds: provider.resourceGroupIds };
      provider = { ...provider, nodeIds, resourceGroupIds };
    }
    if (!provider) {
      assert(operator(user), 403, 'FORBIDDEN', 'Un operatore deve prima configurare questo endpoint.');
      assert(store.all<Provider>('provider').filter(p => p.ownerId === user.id).length < 100, 413, 'LIMIT', 'Limite connessioni raggiunto.');
      provider = { id: id('prv'), ownerId: user.id, label, kind: preset.kind, baseUrl: url, ...(native || claude ? { command: claude ? 'claude' : preset.kind === 'codex' ? 'codex' : 'agy' } : {}), nodeIds, resourceGroupIds, enabled: true, createdAt: now(), tag: selected === 'gemrouter' ? 'gemrouter' : ['ollama', 'lmstudio'].includes(selected) || this.catalog.config.cliAndLocalOnly && selected === 'custom' ? 'local' : 'cloud' };
    }
    assert(this.catalog.sourceAllowed(provider), 409, 'INFERENCE_SOURCE', 'Indica un endpoint di inferenza locale raggiungibile dal coordinator.');
    scope.providerId = provider.id;
    if (!account && !creating) {
      account = ownedAccounts.find(a => a.label === accountLabel && !a.removedAt);
      assert(account || !ownedAccounts.some(a=>a.label===accountLabel && a.removedAt), 409, 'ACCOUNT_REMOVED', 'Aggiungi un nuovo account per collegarti ancora.');
    }
    assert(!account || !this.catalog.catalogBusy(account.id), 409, 'CATALOG_BUSY', 'Aggiornamento del catalogo in corso. Riprova al termine per modificare questo account.');
    const reusedAccount = !!account;
    const shared = native || claude ? false : body.shared === undefined ? account?.shared ?? false : body.shared === true;
    assert(body.shared === undefined || typeof body.shared === 'boolean', 400, 'INVALID', 'Condivisione account non valida.');
    assert(!shared || operator(user), 403, 'FORBIDDEN', 'La condivisione di account richiede un operatore.');
    if (!account) {
      assert(store.all<Account>('account').filter(a => a.ownerId === user.id).length < 100, 413, 'LIMIT', 'Limite account raggiunto.');
      account = { id: id('acc'), ownerId: user.id, providerId: provider.id, label: accountLabel, shared, hasSecret: !!secret, status: 'unknown', ...(native ? { nativeProfile: 'isolated' as const } : {}),
        ...(creating && preset.kind === 'antigravity' ? {automaticLabel: !optional(body.accountLabel,'Nome account',120)} : {}) };
    } else {
      account.label = accountLabel;
      account.shared = shared;
      if (native && account.nativeProfile === undefined) account.nativeProfile = preset.kind === 'codex' ? 'isolated' : 'service';
    }
    if (body.quotaDomain !== undefined) {
      assert(operator(user), 403, 'FORBIDDEN', 'Il dominio quota è configurato dall’operatore proprietario.');
      const domain = optional(body.quotaDomain, 'Dominio quota', 120)?.normalize('NFC') || undefined;
      assert(!domain || !/[\x00-\x1f\x7f]/.test(domain), 400, 'INVALID', 'Dominio quota non valido.');
      account.quotaDomain = domain;
    }
    const manualIds = body.modelIds === undefined ? [] : textList(body.modelIds, 32).map(value => str(value.trim(), 'Modello', 200));
    if (secret && secret !== store.secret(account.id)) { account.hasSecret = true; account.status = 'unknown'; delete account.quota; delete account.catalogObservedAt; if (account.accessIssue?.kind === 'authentication') delete account.accessIssue; }
    account.accessPolicy = {...effectiveAccessPolicy(provider, account),source:account.accessPolicy?.source ?? (reusedAccount?'migration':'configuration')};
    if (account.accessIssue) account.status = 'error';
    store.transaction(() => {
      if (!reusedProvider || previousTopology) store.put('provider', provider!);
      if (previousTopology) for (const route of store.all<ModelRoute>('model').filter(model => model.providerId === provider!.id)) {
        // Move inherited bindings together with the provider; retain explicit
        // per-model constraints, including constraints on other accounts.
        store.put('model', { ...route, ...routeTopology(route, provider!, previousTopology) });
      }
      store.put('account', account!);
      if (secret) store.setSecret(account!.id, secret);
      if (receiptId) {
        store.put<Enrollment>('connection-enrollment', { id: receiptId, ownerId: user.id, providerId: provider!.id, accountId: account!.id, createdAt: receipt?.createdAt ?? now() });
        for (const old of store.all<Enrollment>('connection-enrollment').filter(r => r.ownerId === user.id).slice(200)) store.remove('connection-enrollment', old.id);
      }
    });
    const bindingWarnings = ['ollama', 'lmstudio'].includes(selected) && !provider.nodeIds.length ? [this.catalog.config.providers.some(configured => configured.id === provider!.id)
      ? 'Questo endpoint locale non è associato a un nodo. Aggiorna nodi e risorse nel file di configurazione del coordinator e riavvia il servizio.'
      : 'Questo endpoint locale non è associato a un nodo noto. Assegna il nodo nelle opzioni avanzate per coordinare le risorse hardware condivise.'] : [];
    if (provider.kind === 'antigravity') bindingWarnings.push(account.accessPolicy.reason);
    const result = (status: ConnectionResult['status'], message: string, warnings: string[] = [], nextAction?: ConnectionResult['nextAction']): ConnectionResult => ({ provider: publicProvider(provider!), account: this.catalog.accounts(user).find(item => item.id === account!.id)!, models: store.all<ModelRoute>('model').filter(m => m.accountId === account!.id), status, message, warnings: [...warnings, ...bindingWarnings], reused: { provider: reusedProvider, account: reusedAccount }, ...(nextAction ? { nextAction } : {}) });
    const retry: ConnectionResult['nextAction'] = { kind: 'retry', label: 'Riprova', accountId: account.id };
    if (isAccessQuarantined(account)) return result('quarantined', account.accessIssue!.message);
    const disableNative = () => { const current = store.require<Account>('account', account!.id); current.status = 'unknown'; store.put('account', current); for (const route of store.all<ModelRoute>('model').filter(m => m.accountId === current.id)) store.put('model', { ...route, enabled: false }); };
    if (claude && !await executableAvailable(provider)) return result('setup-required', 'Installa Claude Code sul coordinator e riprova su questo account.', [], { kind: 'configure-runtime', label: 'Installa Claude Code', command: 'claude --version', docsUrl: 'https://code.claude.com/docs/en/overview', accountId: account.id });
    if (native && !await executableAvailable(provider)) {
      disableNative();
      return result('setup-required', `La CLI ${preset.label} non è disponibile al processo del coordinator. Installa la CLI ufficiale o configura il percorso dell’eseguibile nel servizio.`, [], { kind: 'configure-runtime', label: 'Guida alla CLI', command: preset.kind === 'codex' ? 'codex --version' : 'agy acp --help', docsUrl: preset.docsUrl, accountId: account.id });
    }
    try {
      const connection = native ? this.catalog.connection(provider, account) : undefined;
      if (connection && await nativeAccountBusy(connection)) return result('unavailable', 'Questo account CLI sta lavorando. Il collegamento è conservato: riprova la verifica quando il task termina.', [], retry);
      const discovered = await this.catalog.discover(user, account.id, AbortSignal.any([signal, AbortSignal.timeout(10000)])) as Awaited<ReturnType<Catalog['discover']>> & { standby?: boolean };
      if (native && discovered.account.status !== 'ready' && discovered.account.status !== 'cooldown') {
        disableNative();
        if (discovered.warnings.some(warning => /Unable to inspect|unsupported|not negotiate/i.test(warning))) return result('setup-required', 'La CLI è presente ma non ha confermato il protocollo richiesto. Controlla la versione e la configurazione del servizio.', discovered.warnings, { kind: 'configure-runtime', label: 'Guida al runtime', docsUrl: preset.docsUrl, accountId: account.id });
        const nextAction: ConnectionResult['nextAction'] = preset.kind === 'codex'
          ? { kind: 'login', label: 'Accedi a Codex', accountId: account.id }
          : { kind: 'login', label: 'Accedi con Google', command: antigravityLoginCommand(connection!, provider.command && /^agy(?:\.exe)?$/.test(path.basename(provider.command)) ? provider.command : undefined), docsUrl: preset.docsUrl, accountId: account.id };
        return result('login-required', preset.kind === 'codex' ? 'Completa l’accesso ufficiale a Codex; i modelli saranno rilevati al termine.' : 'Apri Google per questo account. Al termine il coordinator verifica la sessione e rileva i modelli.', discovered.warnings, nextAction);
      }
      if (discovered.standby) return result('standby', 'Modelli già configurati. Il motore è in standby e verrà attivato dalla sua ricetta alla prima richiesta.', discovered.warnings);
      if (claude) return result('unverified', 'Claude Code ha caricato la chiave. Haiku, Sonnet e Opus sono alias dichiarati. Una chat diretta verificherà l’accesso al modello scelto.', discovered.warnings);
      const cooldown = this.catalog.effectiveQuota(discovered.account)?.cooldownUntil;
      if (discovered.account.status === 'cooldown' || (cooldown && Date.parse(cooldown) > Date.now())) return result('unavailable', 'Account collegato; la quota osservata dell’account o del suo dominio richiede attesa.', discovered.warnings, retry);
      if (!discovered.models.length && manualIds.length) { this.manualModels(provider, account, manualIds); return result('unverified', 'Modelli salvati manualmente. La prima richiesta verificherà il percorso di inferenza.', discovered.warnings); }
      return result('ready', discovered.models.length ? `${discovered.models.length} modelli rilevati. Scegli quello da usare.` : 'Endpoint raggiunto, ma il catalogo non contiene modelli. Carica un modello oppure inserisci gli ID nelle opzioni avanzate.', discovered.warnings);
    } catch (error) {
      if (signal.aborted) throw error;
      const latest = store.require<Account>('account', account.id);
      if (isAccessQuarantined(latest)) return result('quarantined', latest.accessIssue!.message);
      const message = safeError(error);
      if (error instanceof AppError && error.code === 'CATALOG_FORBIDDEN') return result('unavailable', 'Il provider ha rifiutato il catalogo. I modelli e l’accesso già verificati sono conservati; controlla i permessi del catalogo e riprova.', [message], retry);
      const limited = error instanceof AppError && error.status === 429;
      const upstreamStatus = (error as { upstreamStatus?: number } | undefined)?.upstreamStatus;
      const rejectedKey = upstreamStatus === 401 || upstreamStatus === 403 || error instanceof AppError && error.code === 'PROVIDER_AUTH_REQUIRED' || /\bHTTP (401|403)\b/.test(message);
      if (native) disableNative();
      if (native && /version.*unsupported|not negotiate|Executable not found|isolated account|private \(0700\)|runtime exited/i.test(message)) return result('setup-required', 'Verifica il runtime ufficiale e la configurazione del suo profilo sul coordinator.', [message], { kind: 'configure-runtime', label: 'Guida al runtime', docsUrl: preset.docsUrl, accountId: account.id });
      if (!native && manualIds.length && !limited && !rejectedKey) { this.manualModels(provider, account, manualIds); return result('unverified', 'ID modello salvati. Il catalogo del provider non è stato verificato; nessuna inferenza è stata ancora eseguita.', [message], retry); }
      if (!limited) { const current = store.require<Account>('account', account.id); current.status = 'error'; store.put('account', current); }
      return result('unavailable', limited ? 'Quota esaurita o limite temporaneo del provider. Il collegamento è conservato.' : rejectedKey ? 'Il provider ha rifiutato la credenziale. Correggi la chiave e premi Riprova sullo stesso account.' : 'La connessione è salvata, ma la verifica non è riuscita. Controlla indirizzo, runtime o credenziali e riprova.', [message], retry);
    }
  }
  private manualModels(provider: Provider, account: Account, models: string[]): void {
    const store = this.catalog.store, known = store.all<ModelRoute>('model').filter(m => m.accountId === account.id);
    store.transaction(() => {
      for (const model of models) { const previous = known.find(m => m.model === model); store.put<ModelRoute>('model', { ...previous, id: previous?.id ?? id('mdl'), providerId: provider.id, accountId: account.id, model, label: previous?.label ?? model, ...routeTopology(previous, provider), contextWindow: previous?.contextWindow, capabilities: previous?.capabilities ?? ['chat'], capabilitySource: previous?.capabilitySource ?? 'operator', discoveryStatus: 'unverified', enabled: provider.enabled && !previous?.archived }); }
      const current = store.require<Account>('account', account.id); current.status = 'unknown'; store.put('account', current);
    });
  }
  async detect(user: User, signal: AbortSignal): Promise<ConnectionDetection> {
    assert(operator(user), 403, 'FORBIDDEN', 'La ricerca dei server locali richiede un operatore.');
    const candidates: Array<{ preset: ConnectionPresetId; label: string; baseUrl: string; provider?: Provider; account?: Account }> = this.catalog.config.includedUsageOnly ? [] : [
      { preset: 'ollama', label: 'Ollama sul coordinator', baseUrl: 'http://127.0.0.1:11434' },
      { preset: 'lmstudio', label: 'LM Studio sul coordinator', baseUrl: 'http://127.0.0.1:1234/v1' }
    ];
    for (const provider of this.visible(user).filter(p => p.enabled && p.baseUrl && !NATIVE.has(p.kind)).slice(0, 10)) {
      const item = { preset: presetFor(provider), label: provider.label, baseUrl: provider.baseUrl!, provider, account: this.catalog.accounts(user).find(a => a.providerId === provider.id) };
      const existing = candidates.findIndex(c => c.baseUrl === item.baseUrl && PRESETS.find(p => p.id === c.preset)?.kind === provider.kind);
      if (existing >= 0) candidates[existing] = item; else candidates.push(item);
    }
    const results: ConnectionDetection['candidates'] = [];
    for (let index = 0; index < candidates.length; index += 4) {
      signal.throwIfAborted();
      const batch = await Promise.all(candidates.slice(index, index + 4).map(async item => {
        const preset = PRESETS.find(p => p.id === item.preset)!;
        try {
          const response = await discoverModels({ id: item.provider?.id ?? 'probe', label: item.label, kind: item.provider?.kind ?? preset.kind, baseUrl: item.baseUrl }, item.account ? this.catalog.store.secret(item.account.id) : undefined, AbortSignal.any([signal, AbortSignal.timeout(1500)]), { metadata: false });
          return { preset: item.preset, label: item.label, baseUrl: item.baseUrl, providerId: item.provider?.id, modelCount: response.models.length, status: 'available' as const, message: response.models.length ? `${response.models.length} modelli rilevati` : 'Server raggiunto; catalogo vuoto' };
        } catch (error) {
          const standby = item.provider && this.catalog.config.providers.some(p => p.id === item.provider!.id && p.activation && p.models?.length);
          const auth = /\bHTTP (401|403|429)\b/.test(safeError(error));
          return { preset: item.preset, label: item.label, baseUrl: item.baseUrl, providerId: item.provider?.id, modelCount: 0, status: standby && !auth ? 'standby' as const : 'unavailable' as const, message: standby && !auth ? 'Motore configurato con attivazione su richiesta; readiness non osservata.' : 'Non disponibile alla verifica. Nessun modello è stato avviato.' };
        }
      }));
      results.push(...batch);
    }
    signal.throwIfAborted();
    return { candidates: results, scope: SCOPE };
  }
}
