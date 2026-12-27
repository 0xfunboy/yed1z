import type { ExecutionTarget } from './types.ts';

export const adminExplorerCapability='admin-explorer-read-v1';
export const fileReservationCapability='file-reservations-v1';
export const fileTrashCapability='bounded-file-trash-v1';
export const fileInspectionCapability='inspect-file-sha256-v1';
const observed=new WeakMap<ExecutionTarget,{binding:string;reservations:boolean;inspection:boolean}>();
function binding(t:ExecutionTarget) {
    return JSON.stringify([t.kind,t.id,t.nodeId,t.sshHost,t.sshPort,t.workspaceRoot,t.remoteRunner,t.remoteNode,t.remoteConfig,t.runnerGeneration]);
}
export function observeRunnerFileCapabilities(target:ExecutionTarget,capabilities:unknown[]) {
    observed.set(target,{binding:binding(target),reservations:capabilities.includes(fileReservationCapability),
        inspection:capabilities.includes(fileInspectionCapability)});
}
function negotiated(target:ExecutionTarget) {
    const current=observed.get(target);
    return target.kind==='ssh' && current?.binding===binding(target) ? current : undefined;
}
export function supportsFileReservations(target:ExecutionTarget) {
    return target.workspaceSubdirectoriesOnly===true && negotiated(target)?.reservations===true;
}
export function supportsFileInspection(target:ExecutionTarget) {
    return target.kind==='local' || negotiated(target)?.inspection===true;
}

/** The command probe returns a turn-local view of the same execution target. */
export function inheritFileReservations(from:ExecutionTarget,to:ExecutionTarget) {
    const current=negotiated(from);
    if (current && current.binding===binding(to)) observed.set(to,current);
}
