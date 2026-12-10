import path from 'node:path';
import os from 'node:os';
import { realpath } from 'node:fs/promises';
import type { Run } from './contracts.ts';
import type { ExecutionTarget } from './execution/types.ts';

export interface WorkspaceResource { machineId: string; path: string; }
export interface QuarantineBlocker { runId: string; operationIds: string[]; resource?: WorkspaceResource; targetId?: string; }
export class WorkspaceQuarantinedError extends Error {
  readonly code = 'RESOURCE_QUARANTINED';
  readonly status = 409;
  readonly blockers: QuarantineBlocker[];
  constructor(blockers: QuarantineBlocker[]) {
    super('Workspace in quarantena: un’operazione precedente ha un esito incerto. Riconcilia l’esito e conferma l’arresto dell’esecutore prima di scrivere.');
    this.name = 'WorkspaceQuarantinedError';
    this.blockers = blockers;
  }
}

/** Resolve aliases even for a path not created yet. A deleted child must not make
 * an existing uncertainty disappear; its closest existing ancestor is enough. */
async function canonicalLocal(candidate: string): Promise<string> {
  const missing: string[] = [];
  let current = candidate;
  for (;;) {
    try { return path.join(await realpath(current), ...missing.reverse()); }
    catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(String((error as NodeJS.ErrnoException).code))) throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      missing.push(path.basename(current)); current = parent;
    }
  }
}

export async function canonicalWorkspaceResource(target: ExecutionTarget, workspace = '.'): Promise<WorkspaceResource> {
  if (!path.isAbsolute(target.workspaceRoot) || path.isAbsolute(workspace) || workspace.includes('\\') || workspace.includes('\0') || workspace.split('/').includes('..')) {
    throw new Error('Invalid configured workspace resource.');
  }
  const root = path.resolve(target.workspaceRoot), destination = path.resolve(root, workspace);
  if (destination !== root && !destination.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) throw new Error('Workspace is outside the configured execution root.');
  // SSH aliases which address the same machine must share nodeId or the explicit
  // operator-owned resourceMachineId. Host alias text is not a machine identity.
  const machineId = target.resourceMachineId ?? (target.kind === 'local' ? `local:${os.hostname()}` : `node:${target.nodeId}`);
  if (!machineId || machineId.length > 300 || /[\r\n\0]/u.test(machineId)) throw new Error('Invalid execution resource machine identity.');
  return { machineId, path: target.kind === 'local' ? await canonicalLocal(destination) : path.posix.normalize(destination) };
}

export function workspaceResourcesOverlap(a: WorkspaceResource, b: WorkspaceResource): boolean {
  if (a.machineId !== b.machineId) return false;
  const left = path.posix.normalize(a.path), right = path.posix.normalize(b.path);
  return left === right || left.startsWith(right === '/' ? '/' : right + '/') || right.startsWith(left === '/' ? '/' : left + '/');
}

/** The existing durable operation journal is the authority. There is no second
 * mutable list to drift out of sync on a crash, backup restore or reconciliation.
 * Call after acquiring the writer lease, again at every mutating dispatch, and
 * after an approval wait. A disjoint workspace remains usable. */
export async function assertWorkspaceNotQuarantined(
  target: ExecutionTarget,
  workspace: string | undefined,
  runs: readonly Run[],
  resolveTarget: (id: string) => ExecutionTarget | undefined,
  effects: readonly WorkspaceEffect[] = [],
): Promise<void> {
  const requested = await canonicalWorkspaceResource(target, workspace ?? '.');
  const blockers: QuarantineBlocker[] = effects.filter(op => ['running','uncertain'].includes(op.status) &&
    workspaceResourcesOverlap(requested, op.resource)).map(op => ({ runId: op.projectId, operationIds: [op.id], resource: op.resource }));
  for (const run of runs) {
    const uncertain = run.operations?.filter(operation => operation.state === 'uncertain') ?? [];
    if (!uncertain.length) continue;
    for (const operation of uncertain) {
      let resource = operation.resource;
      if (!resource && !run.worktree) resource = run.spec?.resource;
      const targetId = run.spec?.targetId;
      if (!resource && targetId) {
        const recordedTarget = resolveTarget(targetId);
        if (recordedTarget) {
          try { resource = await canonicalWorkspaceResource(recordedTarget, run.worktree?.workspace ?? run.spec?.workspace ?? '.'); }
          catch { /* An unresolved old resource cannot be assumed disjoint. */ }
        }
      }
      if (!resource || workspaceResourcesOverlap(requested, resource)) {
        const existing = blockers.find(item => item.runId === run.id && item.resource?.machineId === resource?.machineId && item.resource?.path === resource?.path);
        if (existing) existing.operationIds.push(operation.id);
        else blockers.push({ runId: run.id, operationIds: [operation.id], resource, targetId });
      }
    }
  }
  if (blockers.length) throw new WorkspaceQuarantinedError(blockers);
}
export interface WorkspaceEffect {
  id: string;
  projectId: string;
  resource: WorkspaceResource;
  status: string;
}

export function workspaceEffects(store: import('./store.ts').Store): WorkspaceEffect[] {
  return [...store.all<WorkspaceEffect>('git-operation'), ...store.all<WorkspaceEffect>('file-operation')];
}
