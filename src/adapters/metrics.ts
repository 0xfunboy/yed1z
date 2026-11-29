import { performance } from 'node:perf_hooks';
import type { InferenceMetrics, InferenceResult, ModelSelection } from './types.ts';

export function baseMetrics(started: number, first: number | undefined, model: ModelSelection): InferenceMetrics {
  return { totalMs: performance.now() - started, ...(first !== undefined ? { ttftMs: first - started } : {}),
    ...(model.contextWindow ? { contextLimit: model.contextWindow } : {}),
    sources: { usage: 'unknown', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: model.contextWindow ? 'configured' : 'unknown' } };
}
export function addUsageMetrics(metrics: InferenceMetrics, usage: InferenceResult['usage']): void {
  if (!usage) return;
  metrics.contextUsed = usage.inputTokens + usage.outputTokens;
  if (metrics.contextLimit !== undefined) metrics.contextRemaining = Math.max(0, metrics.contextLimit - metrics.contextUsed);
}
