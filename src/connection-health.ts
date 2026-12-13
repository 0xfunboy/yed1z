import type { Account, ModelRoute, Provider, User } from './contracts.ts';
import type { CapabilityCheck, ReadinessCapability, RouteReadiness } from './connection-types.ts';
import type { Catalog } from './catalog.ts';
import { AppError, hash, id, now } from './util.ts';

interface Observation {
  id: string; ownerId: string; routeId: string; fingerprint: string;
  checks: Partial<Record<ReadinessCapability, CapabilityCheck>>;
}
const MAX_AGE = 24 * 60 * 60 * 1000;

/** Observations are tied to one route/account/configuration, never extrapolated from /models. */
export class ConnectionHealth {
  readonly catalog: Catalog;
  constructor(catalog: Catalog) { this.catalog = catalog; }

  private fingerprint(route: ModelRoute): string {
    const provider = this.catalog.store.require<Provider>('provider', route.providerId);
    const account = this.catalog.store.require<Account>('account', route.accountId);
    const secret = this.catalog.store.secret(route.accountId);
    return hash(JSON.stringify([route.providerId, route.accountId, route.model, provider.kind, provider.baseUrl, provider.command, provider.args, provider.env,
      route.mayaAbliteration, route.capabilities, route.capabilitySource, route.contextWindow, route.maxOutputTokens,
      provider.nodeIds, provider.resourceGroupIds, route.nodeIds, route.resourceGroupIds, account.nativeProfile, secret ? hash(secret) : null]));
  }

  /** A probe response belongs to the credential and model that actually sent it. */
  begin(route: ModelRoute, actorId: string): string {
    const key='probe_'+route.id;
    const nonce=id('probe');
    this.catalog.store.put('active-model-probe',{id:key,ownerId:actorId,nonce,fingerprint:this.fingerprint(route)});
    return nonce;
  }
  finish(route: ModelRoute, nonce: string, checks: Partial<Record<ReadinessCapability, Omit<CapabilityCheck, 'observedAt'>>>, actorId:string): void {
    this.catalog.store.transaction(()=>this.finishInTransaction(route,nonce,checks,actorId));
  }
  /** Caller owns the enclosing transaction when evidence and access repair commit together. */
  finishInTransaction(route: ModelRoute, nonce: string, checks: Partial<Record<ReadinessCapability, Omit<CapabilityCheck, 'observedAt'>>>, actorId:string): void {
    const store=this.catalog.store;
      const active=store.get<{nonce:string;fingerprint:string}>('active-model-probe','probe_'+route.id);
      const current=store.require<ModelRoute>('model',route.id);
      if(active?.nonce!==nonce || !current.enabled || current.archived || current.discoveryStatus==='missing' || active.fingerprint!==this.fingerprint(current))
        throw new AppError(409,'STALE_PROBE','La prova è stata annullata, sostituita o la connessione è cambiata.');
      this.record(current,checks,actorId);
      store.remove('active-model-probe','probe_'+route.id);
  }
  release(routeId:string,nonce:string):void {
    const store=this.catalog.store;
    if(store.get<{nonce:string}>('active-model-probe','probe_'+routeId)?.nonce===nonce)store.remove('active-model-probe','probe_'+routeId);
  }
  clear(routeId:string):void {
    this.catalog.store.remove('active-model-probe','probe_'+routeId);
    this.catalog.store.remove('route-health','route-health_'+routeId);
  }
  private observed(route:ModelRoute) {
    const saved=this.catalog.store.get<Observation>('route-health','route-health_'+route.id);
    if(!saved || saved.fingerprint!==this.fingerprint(route))return {};
    const time=Date.now();
    return Object.fromEntries(Object.entries(saved.checks).filter(([,check])=>{
      const age=time-Date.parse(check.observedAt??'');
      return age>=0 && age<=MAX_AGE;
    })) as Observation['checks'];
  }
  effectiveCapabilities(route:ModelRoute):string[] {
    const checks=this.observed(route);
    const capabilities=new Set(route.capabilities);
    const account=this.catalog.store.require<Account>('account',route.accountId);
    if (account.accessIssue || checks.identity?.state === 'failed') {
      capabilities.delete('chat'); capabilities.delete('tools');
      return [...capabilities];
    }
    for(const cap of ['chat','tools'] as const){
      const check=checks[cap];
      if(check?.source!=='generation')continue;
      if(check.state==='failed')capabilities.delete(cap);
      if(cap==='tools' && check.state==='unknown')capabilities.delete(cap);
      if(check.state==='verified'&&!route.capabilitiesOverridden)capabilities.add(cap);
    }
    return [...capabilities];
  }

  record(route: ModelRoute, checks: Partial<Record<ReadinessCapability, Omit<CapabilityCheck, 'observedAt'>>>, actorId: string): void {
    const id = 'route-health_' + route.id, fingerprint = this.fingerprint(route);
    const previous = this.catalog.store.get<Observation>('route-health', id);
    const observedAt = now();
    const merged: Observation['checks'] = previous?.fingerprint === fingerprint ? { ...previous.checks } : {};
    for (const [key, value] of Object.entries(checks)) merged[key as ReadinessCapability] = { ...value, observedAt };
    this.catalog.store.put<Observation>('route-health', { id, ownerId: actorId, routeId: route.id, fingerprint, checks: merged });
  }

  list(user: User, models: readonly ModelRoute[] = this.catalog.models(user)): RouteReadiness[] {
    return models.map(route => this.route(route));
  }

  route(route: ModelRoute): RouteReadiness {
    const account = this.catalog.store.require<Account>('account', route.accountId);
    const provider = this.catalog.store.require<{ kind: string; enabled: boolean }>('provider', route.providerId);
    const unknown = (): CapabilityCheck => ({ state: 'unknown', detail: 'Non ancora verificato' });
    const checks: RouteReadiness['checks'] = {
      reachability: unknown(), identity: unknown(), catalog: unknown(), chat: unknown(), tools: unknown(), cancellation: unknown(), metrics: unknown(), readOnly: unknown()
    };
    if (route.discoveryStatus === 'present') {
      checks.catalog = { state: 'verified', detail: 'Modello restituito dall’ultima discovery', source: 'discovery', observedAt: account.catalogObservedAt };
      // A catalog may be public even when generation requires a valid credential.
      checks.reachability = { state: 'declared', detail: 'Raggiunto durante la discovery; disponibilità corrente nel router', source: 'discovery' };
    }
    if (route.capabilities.includes('tools')) checks.tools = { state: 'declared', detail: 'Supporto strumenti dichiarato; da esercitare', source: 'configuration' };
    if (provider.kind === 'antigravity') checks.readOnly = { state: 'unavailable', detail: 'Il runtime non garantisce sola lettura; planner, reviewer e chat nativa disabilitati', source: 'runtime' };
    if (provider.kind === 'codex') checks.readOnly = { state: 'declared', detail: 'Policy sandbox del runtime; verificare la CLI installata', source: 'runtime' };
    if (!['codex', 'antigravity'].includes(provider.kind)) checks.readOnly = { state: 'declared', detail: 'Strumenti applicati dal coordinator secondo il ruolo', source: 'configuration' };
    const evidence=this.observed(route);
    Object.assign(checks,evidence);
    if (provider.kind === 'codex' && this.catalog.config.includedUsageOnly) {
      checks.tools = { state: 'unavailable', detail: 'Chat testuale senza strumenti di progetto.', source: 'configuration' };
      checks.readOnly = { state: 'unavailable', detail: 'La chat isolata non accede al workspace di progetto.', source: 'configuration' };
    }
    if (provider.kind === 'claude-cli') {
      checks.catalog = { state: 'declared', detail: 'Alias ufficiale Claude Code, verificabile con una conversazione', source: 'configuration' };
      checks.tools = { state: 'unavailable', detail: 'Chat testuale senza strumenti', source: 'configuration' };
      checks.readOnly = { state: 'unavailable', detail: 'Questa CLI non accede al workspace di progetto', source: 'configuration' };
    }
    const checkedAt=Object.values(evidence).map(c=>c.observedAt).filter((at):at is string=>!!at).sort().at(-1);
    // Unsupported runtime contracts cannot be promoted by a successful text response.
    if (provider.kind === 'antigravity') checks.readOnly = { state: 'unavailable', detail: 'Sola lettura del workspace non garantita; il profilo testuale isolato richiede un preflight a ogni avvio', source: 'runtime' };
    if (account.status === 'error') checks.identity = { state: 'failed', detail: account.accessIssue?.message ?? 'Ripara l’accesso di questo account', source: 'runtime', ...(account.accessIssue ? { observedAt: account.accessIssue.observedAt } : {}) };
    if (account.accessIssue) {
      checks.chat = { state: 'failed', detail: account.accessIssue.message, source: 'runtime', observedAt: account.accessIssue.observedAt };
      checks.tools = { state: 'failed', detail: account.accessIssue.message, source: 'runtime', observedAt: account.accessIssue.observedAt };
    }
    const stage = !provider.enabled || !route.enabled || account.status === 'error' ? 'unavailable'
      : checks.chat.state === 'verified' ? checks.tools.state === 'verified' ? 'tools' : 'chat'
      : checks.catalog.state === 'verified' ? 'catalog' : 'unknown';
    return { routeId: route.id, accountId: route.accountId, providerId: route.providerId, checks, stage, checkedAt };
  }
}
