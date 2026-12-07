import type { NodeConfig, Provider } from '../src/contracts.ts';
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
