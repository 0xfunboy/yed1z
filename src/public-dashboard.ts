import type { Account, Bootstrap, ModelRoute, Provider, Telemetry, User } from './contracts.ts';
import type { Config } from './config.ts';
import type { Catalog } from './catalog.ts';
import type { Store } from './store.ts';

export const guestUser: User = { id: 'guest', name: 'Ospite', role: 'viewer', createdAt: '2026-01-01T00:00:00.000Z' };

/** Public HUD observations intentionally exclude private connection endpoints,
 * account identities, node addresses, command recipes and sensor error strings. */
export function publicTelemetry(values: Telemetry[]): Telemetry[] {
  return values.map(value => {
    const { error: _error, details: _details, ...result } = value;
    return result;
  });
}

export function publicBootstrap(version: string, config: Config, catalog: Catalog, store: Store): Bootstrap {
  const eligible = config.providers.filter(p => catalog.sourceAllowed(p) && !['codex', 'antigravity'].includes(p.kind) && (p.tag === 'cluster' || p.tag === 'local' || p.nodeIds.length > 0));
  const configured = new Set(eligible.map(p => p.id));
  const managed = new Set(eligible.filter(p => catalog.managedTeamSource(p)).map(p => p.id));
  const sharedAccounts = new Set(store.all<Account>('account').filter(a => !a.removedAt && (managed.has(a.providerId) || a.shared && configured.has(a.providerId))).map(a => a.id));
  const providers = store.all<Provider>('provider').filter(p => configured.has(p.id)).map(p => ({
    id: p.id, label: p.label, kind: p.kind, tag: p.tag, nodeIds: p.nodeIds,
    inferenceHostNodeIds: p.inferenceHostNodeIds, inferenceDevice: p.inferenceDevice,
    resourceGroupIds: p.resourceGroupIds, enabled: p.enabled, ownerId: 'public', createdAt: p.createdAt
  }));
  const models = store.all<ModelRoute>('model').filter(m => m.enabled && configured.has(m.providerId) && sharedAccounts.has(m.accountId)).map(({accountRouting, ...model}) => ({...model, accountId:'public'}));
  return {
    version, workbenchFeatures: { workspaceGit: false, catalogRefresh: false }, user: { ...guestUser }, projects: [], conversations: [], providers, accounts: [], models,
    nodes: config.nodes.map(n => ({ id: n.id, label: n.label, kind: n.kind, capabilities: n.capabilities })),
    links: catalog.measuredLinks().map(l => ({
      id: l.id, from: l.from, to: l.to, label: l.label, status: l.status,
      rttMs: l.rttMs, rttObservedAt: l.rttObservedAt, rttStatus: l.rttStatus,
      speedMbps: l.speedMbps, speedObservedAt: l.speedObservedAt,
      rxBytesPerSecond: l.rxBytesPerSecond, txBytesPerSecond: l.txBytesPerSecond, trafficObservedAt: l.trafficObservedAt
    })),
    resourceGroups: config.resourceGroups,
    telemetry: publicTelemetry([...catalog.telemetry.values()]), runs: [], approvals: [], memories: [], artifacts: [], evidence: [], targets: [],
    resourceUsage: catalog.scheduler.snapshot(), routeAvailability: [], demo: config.demo, ...(config.demo && config.teamControlUrl ? { teamControlUrl: config.teamControlUrl } : {})
  };
}
