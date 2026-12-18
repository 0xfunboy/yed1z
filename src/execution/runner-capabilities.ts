import type { ExecutionTarget } from './types.ts';

export const fileReservationCapability='file-reservations-v1';
const observed=new WeakMap<ExecutionTarget,string>();
function binding(t:ExecutionTarget) {
    return JSON.stringify([t.id,t.nodeId,t.sshHost,t.sshPort,t.workspaceRoot,t.remoteRunner,t.remoteNode,t.remoteConfig,t.runnerGeneration]);
}
export function observeFileReservations(target:ExecutionTarget,capabilities:unknown[]) {
    if (capabilities.includes(fileReservationCapability)) observed.set(target,binding(target));
    else observed.delete(target);
}
export function supportsFileReservations(target:ExecutionTarget) {
    return target.kind==='ssh' && target.workspaceSubdirectoriesOnly===true && observed.get(target)===binding(target);
}

/** The command probe returns a turn-local view of the same execution target. */
export function inheritFileReservations(from:ExecutionTarget,to:ExecutionTarget) {
    if (supportsFileReservations(from) && binding(from)===binding(to)) observed.set(to,binding(to));
}
