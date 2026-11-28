import type { Account, ModelRoute, Provider, User } from './contracts.ts';
import type { CapabilityCheck, ReadinessCapability, RouteReadiness } from './connection-types.ts';
import { Catalog } from './catalog.ts';
import { hash, now } from './util.ts';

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

  record(route: ModelRoute, checks: Partial<Record<ReadinessCapability, Omit<CapabilityCheck, 'observedAt'>>>, actorId: string): void {
    const id = 'route-health_' + route.id, fingerprint = this.fingerprint(route);
    const previous = this.catalog.store.get<Observation>('route-health', id);
    const observedAt = now();
    const merged: Observation['checks'] = previous?.fingerprint === fingerprint ? { ...previous.checks } : {};
    for (const [key, value] of Object.entries(checks)) merged[key as ReadinessCapability] = { ...value, observedAt };
    this.catalog.store.put<Observation>('route-health', { id, ownerId: actorId, routeId: route.id, fingerprint, checks: merged });
  }

  list(user: User): RouteReadiness[] { return this.catalog.models(user).map(route => this.route(route)); }

  route(route: ModelRoute): RouteReadiness {
    const account = this.catalog.store.require<{ status: string; catalogObservedAt?: string }>('account', route.accountId);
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
    const saved = this.catalog.store.get<Observation>('route-health', 'route-health_' + route.id);
    let checkedAt: string | undefined;
    if (saved?.fingerprint === this.fingerprint(route)) {
      for (const [key, value] of Object.entries(saved.checks)) if (value.observedAt && Date.now() >= Date.parse(value.observedAt) && Date.now() - Date.parse(value.observedAt) <= MAX_AGE) {
        checks[key as ReadinessCapability] = value;
        if (!checkedAt || value.observedAt > checkedAt) checkedAt = value.observedAt;
      }
    }
    // Unsupported runtime contracts cannot be promoted by a successful text response.
    if (provider.kind === 'antigravity') checks.readOnly = { state: 'unavailable', detail: 'Sola lettura del workspace non garantita; il profilo testuale isolato richiede un preflight a ogni avvio', source: 'runtime' };
    if (account.status === 'error') checks.identity = { state: 'failed', detail: 'Ripara l’accesso di questo account', source: 'runtime' };
    const stage = !provider.enabled || !route.enabled || account.status === 'error' ? 'unavailable'
      : checks.chat.state === 'verified' ? checks.tools.state === 'verified' ? 'tools' : 'chat'
      : checks.catalog.state === 'verified' ? 'catalog' : 'unknown';
    return { routeId: route.id, accountId: route.accountId, providerId: route.providerId, checks, stage, checkedAt };
  }
}
