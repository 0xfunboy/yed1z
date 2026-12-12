import type { Bootstrap, ModelRoute, NodeConfig, Provider } from '../contracts.ts';
import { inferenceNodeIds, inferenceOrigin } from './model-identity.ts';
import { serverNames } from './server-groups.ts';

type PlacementData = Pick<Bootstrap, 'nodes' | 'targets' | 'registeredServers' | 'resourceGroups' | 'nodeDisplayNames'>;
type PlacementProvider = Pick<Provider, 'id' | 'kind' | 'tag' | 'nodeIds' | 'resourceGroupIds' | 'inferenceHostNodeIds'>;

/** Report deployment placement separately from account identity and quota. */
export function inferenceServers(data: PlacementData, language: string) {
  const names = serverNames(data, language);
  const placements = new Map<string, {node: NodeConfig; label: string; canonical: boolean; hardware?: string; aliases: string[]}>();
  for (const node of data.nodes) {
    const {id} = node;
    const [hostname, ...hardware] = node.kind === 'cuda' ? node.label.split(' · ') : [node.label];
    const registered = names.registeredNode(id);
    const aliases = [...new Set([hostname, node.label, node.host, hostname.startsWith(id + '-') ? id : undefined]
      .filter((value): value is string => !!value))];
    placements.set(id, {node, label: registered ?? hostname, canonical: registered !== undefined, hardware: hardware.join(' · ') || undefined, aliases});
  }
  const hosts = (provider: PlacementProvider, route?: ModelRoute) => {
    if (inferenceOrigin(provider) !== 'local') return [];
    const instances = inferenceNodeIds(route ?? provider, provider, data.resourceGroups).map(id => placements.get(id));
    return instances.every(host => !!host) ? instances : [];
  };
  function displayLabel(label: string, provider: PlacementProvider, route?: ModelRoute): string {
    const instances = hosts(provider, route);
    if (!instances.length) return label;
    return label.split(' · ').map(field => {
      const current = field.toLowerCase();
      const matches = instances.flatMap(host => host.aliases.flatMap(alias => {
        const key = alias.toLowerCase();
        if (current !== key && current !== key + ' cpu' && current !== key + ' gpu') return [];
        return [host.canonical ? host.label + field.slice(alias.length) : field];
      }));
      const unique = [...new Set(matches)];
      return unique.length === 1 ? unique[0]! : field;
    }).join(' · ');
  }
  function connectionDetail(display: string, provider: PlacementProvider, route?: ModelRoute): string | undefined {
    const instances = hosts(provider, route);
    if (!instances.some(host => host.canonical)) return;
    const label = instances.map(host => host.label).join(' + ');
    return ['', ' CPU', ' GPU'].some(device => ` · ${display} · `.includes(` · ${label}${device} · `))
      ? undefined : label;
  }
  return {hosts, displayLabel, connectionDetail};
}
