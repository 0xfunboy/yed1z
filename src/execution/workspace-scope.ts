import path from 'node:path';
import { realpath } from 'node:fs/promises';
import type { ExecutionTarget } from './types.ts';
import { canonicalWorkspaceResource, workspaceResourcesOverlap } from '../resource-quarantine.ts';
import { assert } from '../util.ts';

/** Broad roots are navigation namespaces. This coordinator/local check is also
 * repeated independently by the remote runner before its durable admission. */
export async function assertNarrowWorkspace(target:ExecutionTarget,workspace:string|undefined):Promise<void> {
    if(target.workspaceSubdirectoriesOnly!==true)return;
    const resource=await canonicalWorkspaceResource(target,workspace);
    const root=target.kind==='local'?await realpath(target.workspaceRoot):path.posix.normalize(target.workspaceRoot);
    assert(resource.path!==root && resource.path.startsWith(root+'/'),409,'WORKSPACE_SCOPE','Seleziona una sottocartella del server: la root di navigazione non è un workspace modificabile.');
    if(target.runnerStateDirectory) {
        const protectedPath=target.kind==='local'?await realpath(target.runnerStateDirectory).catch(()=>path.resolve(target.runnerStateDirectory!)):path.posix.normalize(target.runnerStateDirectory);
        assert(!workspaceResourcesOverlap(resource,{machineId:resource.machineId,path:protectedPath}),409,'RUNNER_STATE_PROTECTED','La cartella si sovrappone al journal del nodo. Seleziona un progetto disgiunto.');
    }
}
