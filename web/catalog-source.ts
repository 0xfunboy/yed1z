import type { NodeConfig, Provider } from '../src/contracts.ts';

export function catalogSource(provider: Provider | undefined, nodes: NodeConfig[]): string {
  if (!provider) return '';
  if (provider.kind === 'antigravity') return 'Antigravity';
  if (provider.kind === 'codex') return 'Codex';
  if (provider.tag === 'gemrouter') return 'GemRouter';
  const hardware = nodes.filter(node => provider.nodeIds.includes(node.id));
  if (hardware.length > 1 && hardware.every(node => node.kind === 'strix')) return 'Dual Strix';
  const cuda = hardware.find(node => node.kind === 'cuda');
  if (cuda) return cuda.label;
  return provider.label;
}
