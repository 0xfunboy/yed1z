import type { AgentTask } from '../../src/contracts.ts';

export const activeRunStatuses = new Set(['queued', 'planning', 'executing', 'reviewing', 'verifying', 'deploying']);
export const closedRunStatuses = new Set(['succeeded', 'failed', 'cancelled']);

export function taskPaused(task: AgentTask): boolean { return 'control' in task && task.control === 'paused'; }
export function statusTone(status: string): string { return ['online', 'succeeded', 'ready', 'approved'].includes(status) ? 'good' : ['running', 'executing', 'planning', 'reviewing', 'verifying', 'deploying', 'streaming'].includes(status) ? 'active' : ['paused', 'blocked', 'cooldown', 'stale', 'pending', 'awaiting_release', 'candidate', 'interrupted'].includes(status) ? 'warning' : ['failed', 'error', 'offline', 'denied', 'expired'].includes(status) ? 'error' : ''; }
