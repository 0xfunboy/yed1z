import type { Bootstrap, ModelRoute, NodeConfig, Provider } from '../src/contracts.ts';
import { inferenceNodeIds, localModel } from '../src/model-identity.ts';

export type InferenceOrigin = 'local' | 'cloud' | 'endpoint';

export function inferenceOrigin(provider: Provider | undefined): InferenceOrigin {
  if (!provider) return 'endpoint';
  if (['gemrouter', 'codex', 'antigravity', 'claude-cli'].includes(provider.kind) || provider.tag === 'gemrouter') return 'cloud';
  if (localModel(provider)) return 'local';
  if (provider.tag === 'cloud' || ['openai-responses', 'gemini', 'anthropic'].includes(provider.kind)) return 'cloud';
  return 'endpoint';
}

export function catalogSource(provider: Provider | undefined, nodes: NodeConfig[]): string {
  if (!provider) return '';
  if (provider.kind === 'antigravity') return 'Antigravity';
  if (provider.kind === 'codex') return 'Codex';
  if (provider.kind === 'claude-cli') return 'Claude Code CLI';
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
  order: number;
}

/** Remove a placement suffix only when the exact same label is already visible
 * alongside the model. Keep variants such as "Project Maya" or "Strata CUDA". */
export function sectionModelLabel(label: string, section: ModelSection): string {
  const split = label.lastIndexOf(' · ');
  if (split < 1) return label;
  const suffix = label.slice(split + 3).trim().toLowerCase();
  return section.title.trim().toLowerCase() === suffix ? label.slice(0,split) : label;
}

/** Presentation order is independent of route selection and admission. A host
 * declared solely for display never becomes a GPU reservation. */
export function modelDirectory(data: Bootstrap, english: boolean) {
  const providers = new Map(data.providers.map(provider => [provider.id, provider]));
  const nodes = new Map(data.nodes.map(node => [node.id, node]));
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
    let section: ModelSection = {id: cloudSections.get(provider.id) ?? 'provider:' + provider.id, title: catalogSource(provider, data.nodes), order: ['anthropic', 'claude-cli'].includes(provider.kind) ? 0 : 2};
    if (origin === 'local') {
      const ids = inferenceNodeIds(route, provider, data.resourceGroups);
      const hosts = ids.map(id => nodes.get(id));
      if (hosts.length && hosts.every(host => !!host)) {
        const names = hosts.map(host => host.label).join(' + ');
        const dualStrix = hosts.length === 2 && hosts.every(host => host.kind === 'strix');
        section = {id: 'machine:' + ids.map(encodeURIComponent).join('+'), order: 1, title: dualStrix ? 'Dual Strix' : names, detail: dualStrix ? names : undefined};
      } else {
        section = {id: 'provider:' + provider.id, order: 1, title: provider.label, detail: english ? 'Unassigned machine' : 'Macchina non indicata'};
      }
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
      const ambiguous = [...ids].some(id => id !== provider.id && providers.get(id)?.label === provider.label);
      details.push(ambiguous ? provider.label + ' (' + provider.id + ')' : provider.label);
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
  return {sectionFor, group, connectionDetail};
}
