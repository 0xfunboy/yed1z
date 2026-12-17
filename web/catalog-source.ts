import { catalogOrder, catalogProvider } from './catalog-groups.ts';
import type { Bootstrap, ModelRoute, NodeConfig, Provider } from '../src/contracts.ts';
import { inferenceOrigin, localModel } from '../src/model-identity.ts';
import { inferenceServers } from '../src/shared/inference-display.ts';
export { inferenceServers } from '../src/shared/inference-display.ts';
export { inferenceOrigin, type InferenceOrigin } from '../src/model-identity.ts';

export function catalogSource(provider: Provider | undefined, nodes: NodeConfig[]): string {
  if (!provider) return '';
  const name = catalogProvider(provider.kind);
  if (name) return name;
  if (provider.tag === 'gemrouter') return 'GemRouter';
  const hardware = localModel(provider) ? nodes.filter(node => provider.nodeIds.includes(node.id)) : [];
  if (hardware.length > 1 && hardware.every(node => node.kind === 'strix')) return 'Dual Strix';
  const cuda = hardware.find(node => node.kind === 'cuda');
  if (cuda) return cuda.label;
  return provider.label;
}

export interface ModelSection {
  id: string;
  title: string;
  detail?: string;
  aliases?: readonly string[];
  order: number;
}

/** Remove a placement suffix only when the exact same label is already visible
 * alongside the model. Keep variants such as "Project Maya" or "Strata CUDA". */
export function sectionModelLabel(label: string, section: ModelSection): string {
  const suffixes = [section.title, ...(section.aliases ?? [])].map(name => ' · ' + name.trim().toLowerCase());
  const trimmed = label.trimEnd();
  const suffix = suffixes.sort((a,b) => b.length - a.length).find(name => trimmed.toLowerCase().endsWith(name));
  return suffix && trimmed.length > suffix.length ? trimmed.slice(0, -suffix.length) : label;
}

/** Presentation order is independent of route selection and admission. A host
 * declared solely for display never becomes a GPU reservation. */
export function modelDirectory(data: Bootstrap, english: boolean) {
  const providers = new Map(data.providers.map(provider => [provider.id, provider]));
  const servers = inferenceServers(data, english ? 'en' : 'it');
  const entries = new Map<string, ModelSection>();
  const sections = new Map<string, ModelSection>();
  const deployments = new Map<string, Set<string>>();
  const cloudSections = new Map<string, string>();
  const gemRouterInstances = new Map<string, string>();
  for (const provider of [...data.providers].sort((a,b) => a.id.localeCompare(b.id))) {
    if (['codex', 'antigravity', 'claude-cli'].includes(provider.kind)) {
      cloudSections.set(provider.id, 'service:' + provider.kind);
    } else if (provider.tag === 'gemrouter' && provider.baseUrl && URL.canParse(provider.baseUrl)) {
      const url = new URL(provider.baseUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) continue;
      const endpoint = url.href.replace(/\/+$/, '');
      const id = gemRouterInstances.get(endpoint) ?? 'provider:' + provider.id;
      gemRouterInstances.set(endpoint, id);
      cloudSections.set(provider.id, id);
    }
  }
  const deploymentKey = (section: ModelSection, route: ModelRoute) => JSON.stringify([section.id, route.model, route.mayaAbliteration?.baseModel]);
  for (const route of data.models) {
    const provider = providers.get(route.providerId);
    if (!provider) continue;
    const origin = inferenceOrigin(provider);
    let section: ModelSection;
    if (origin === 'local') {
      const hosts = servers.hosts(provider, route);
      if (hosts.length) {
        const names = hosts.map(host => host.label).join(' + ');
        const dualStrix = hosts.length === 2 && hosts.every(host => host.node.kind === 'strix');
        const title = dualStrix ? 'Dual Strix' : names;
        section = {id: 'machine:' + hosts.map(host => encodeURIComponent(host.node.id)).join('+'), order: catalogOrder(title,origin),
          title, detail: dualStrix ? names : hosts.length === 1 ? hosts[0]?.hardware : undefined,
          aliases: hosts.length === 1 ? hosts[0]?.aliases : [hosts.map(host => host.node.label).join(' + ')]};
      } else {
        section = {id: 'provider:' + provider.id, order: catalogOrder(provider.label,origin), title: provider.label, detail: english ? 'Unassigned machine' : 'Macchina non indicata'};
      }
    } else {
      const title = catalogSource(provider, data.nodes);
      section = {id: cloudSections.get(provider.id) ?? 'provider:' + provider.id, title, order: catalogOrder(title,provider.kind)};
    }
    const key = deploymentKey(section, route);
    const connections = deployments.get(key) ?? new Set<string>();
    connections.add(provider.id);
    deployments.set(key, connections);
    const existing = sections.get(section.id);
    if (!existing) sections.set(section.id, section);
    entries.set(route.id, existing ?? section);
  }
  const byTitle = new Map<string, ModelSection[]>();
  for (const section of sections.values()) {
    const title = section.title.trim().toLocaleLowerCase();
    const sameName = byTitle.get(title) ?? [];
    sameName.push(section);
    byTitle.set(title, sameName);
  }
  for (const sameName of byTitle.values()) {
    if (sameName.length < 2) continue;
    const descriptions = sameName.map(section => {
      const provider = section.id.startsWith('provider:') ? providers.get(section.id.slice('provider:'.length)) : undefined;
      return section.detail ?? (provider && provider.label !== section.title ? provider.label : undefined);
    });
    sameName.forEach((section, index) => {
      const detail = descriptions[index];
      section.detail = detail && descriptions.indexOf(detail) === descriptions.lastIndexOf(detail)
        ? detail : [detail, section.id.slice(section.id.indexOf(':') + 1)].filter(Boolean).join(' · ');
    });
  }
  function sectionFor(route: ModelRoute): ModelSection {
    return entries.get(route.id) ?? {id:'other',title:english ? 'Other models' : 'Altri modelli',order:4};
  }
  function connectionDetail(route: ModelRoute): string | undefined {
    const provider = providers.get(route.providerId);
    if (!provider) return;
    const ids = deployments.get(deploymentKey(sectionFor(route), route));
    const details: string[] = [];
    if (ids && ids.size > 1) {
      const label = servers.displayLabel(provider.label, provider, route);
      const ambiguous = [...ids].some(id => {
        const other = providers.get(id);
        return id !== provider.id && other && servers.displayLabel(other.label, other) === label;
      });
      details.push(ambiguous ? label + ' (' + provider.id + ')' : label);
    }
    if (provider.inferenceDevice && inferenceOrigin(provider) === 'local') details.push(provider.inferenceDevice.toUpperCase());
    return details.join(' · ') || undefined;
  }
  function group<T>(items: readonly T[], getRoute: (item:T) => ModelRoute) {
    const groups = new Map<string, {section: ModelSection; items: T[]}>();
    for (const item of items) {
      const section = sectionFor(getRoute(item));
      const group = groups.get(section.id);
      if (group) group.items.push(item);
      else groups.set(section.id, {section,items:[item]});
    }
    const tier = (route: ModelRoute) => {
      const profile = data.teamModels?.[route.id];
      return profile ? {strong:3, balanced:2, light:1}[profile.tier] : 0;
    };
    for (const group of groups.values()) group.items.sort((a,b) => tier(getRoute(b)) - tier(getRoute(a)));
    return [...groups.values()]
      .sort((a,b) => a.section.order - b.section.order || a.section.title.localeCompare(b.section.title, english ? 'en' : 'it') || a.section.id.localeCompare(b.section.id));
  }
  function modelLabel(route: ModelRoute, label: string): string {
    const provider = providers.get(route.providerId);
    return provider ? servers.displayLabel(label, provider, route) : label;
  }
  return {sectionFor, group, connectionDetail, modelLabel};
}
