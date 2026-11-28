import { canonicalWorkspaceResource, workspaceResourcesOverlap, type WorkspaceResource } from '../resource-quarantine.ts';
import { AppError } from '../util.ts';
import type { ExecutionTarget } from './types.ts';

type Caller = 'git' | 'lifecycle';
interface Reservation { caller: Caller; resource: WorkspaceResource }
const reservations = new Set<Reservation>();

/** A mission may legitimately launch its own model while holding its writer
 * lease. Only Git-versus-launch conflicts belong to this additional fence.
 * Acquisition never waits on the other category while holding a workspace. */
export async function acquireGitLifecycleFence(target: ExecutionTarget, workspace: string, caller: Caller): Promise<() => void> {
    const resource = await canonicalWorkspaceResource(target, workspace);
    for (const active of reservations) {
        if (active.caller !== caller && workspaceResourcesOverlap(active.resource, resource)) {
            throw new AppError(409, 'GIT_LIFECYCLE_BUSY', 'Workspace occupato da una sincronizzazione Git o da una ricetta di avvio modello. Attendi il completamento.');
        }
    }
    const reservation = { caller, resource };
    reservations.add(reservation);
    return () => { reservations.delete(reservation); };
}
