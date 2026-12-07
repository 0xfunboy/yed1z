import type { Bootstrap, ModelRoute, NodeConfig, Provider } from '../src/contracts.ts';
import { localModel } from '../src/model-identity.ts';

export type InferenceOrigin = 'local' | 'cloud' | 'endpoint';

export function inferenceOrigin(provider: Provider | undefined): InferenceOrigin {
  if (!provider) return 'endpoint';
  if (['gemrouter', 'codex', 'antigravity'].includes(provider.kind) || provider.tag === 'gemrouter') return 'cloud';
  if (localModel(provider)) return 'local';
  if (provider.tag === 'cloud' || ['openai-responses', 'gemini', 'anthropic'].includes(provider.kind)) return 'cloud';
  return 'endpoint';
}

export function catalogSource(provider: Provider | undefined, nodes: NodeConfig[]): string {
  if (!provider) return '';
  if (provider.kind === 'antigravity') return 'Antigravity';
  if (provider.kind === 'codex') return 'Codex';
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
  nodes?: string;
  order: number;
}

/** Remove a placement suffix only when the exact same label is already visible
 * alongside the model. Keep variants such as "Project Maya" or "Strata CUDA". */
export function sectionModelLabel(label: string, section: ModelSection, source: string): string {
  const split = label.lastIndexOf(' · ');
  if (split < 1) return label;
  const suffix = label.slice(split + 3).trim().toLowerCase();
  return [section.title, source].some(name => name.trim().toLowerCase() === suffix) ? label.slice(0,split) : label;
}

/** Presentation order is independent of route selection and admission. A host
 * declared solely for display never becomes a GPU reservation. */
export function modelDirectory(data: Bootstrap, english: boolean) {
  const providers = new Map(data.providers.map(provider => [provider.id, provider]));
  const nodes = new Map(data.nodes.map(node => [node.id, node]));
  const resources = new Map(data.resourceGroups.map(group => [group.id, group.nodeIds]));
  const entries = new Map<string, ModelSection>();
  for (const route of data.models) {
    const provider = providers.get(route.providerId);
    if (!provider) continue;
    const id = route.model.toLowerCase();
    let section: ModelSection;
    if (inferenceOrigin(provider) === 'local') {
      const explicitHosts = provider.inferenceHostNodeIds;
      const ids = explicitHosts?.length ? [...new Set(explicitHosts)].sort() : [...new Set([
        ...route.nodeIds, ...provider.nodeIds,
        ...[...route.resourceGroupIds, ...provider.resourceGroupIds].flatMap(group => resources.get(group) ?? []),
      ])].sort();
      const names = ids.map(id => nodes.get(id)?.label ?? id).join(' + ');
      const dualStrix = ids.length === 2 && ids.every(id => nodes.get(id)?.kind === 'strix');
      section = {id: 'local:' + JSON.stringify(ids), order: 1, title: dualStrix ? 'Dual Strix' : names || (english ? 'Unassigned machine' : 'Macchina non indicata'), nodes: dualStrix ? names : undefined};
    } else if (/(?:^|\/)claude(?:[-. :]|$)/.test(id) || provider.kind === 'anthropic') {
      section = {id:'claude', title:'Claude', order:0};
    } else if (/(?:^|\/)gpt(?:[-. :]|$)/.test(id) || provider.kind === 'codex') {
      section = {id:'gpt', title:'GPT', order:2};
    } else if (/(?:^|\/)gemini(?:[-. :]|$)/.test(id)) {
      section = {id:'gemini', title:'Gemini', order:2};
    } else if (/(?:^|\/)gemma(?:[-. :]|$)/.test(id)) {
      section = {id:'gemma', title:'Gemma', order:2};
    } else section = {id:'provider:' + provider.id, title:provider.label, order:3};
    entries.set(route.id, section);
  }
  function sectionFor(route: ModelRoute): ModelSection {
    return entries.get(route.id) ?? {id:'other',title:english ? 'Other models' : 'Altri modelli',order:4};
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
  return {sectionFor,group};
}
