import path from 'node:path';
import { realpath } from 'node:fs/promises';
import type { ExecutionTarget, Operation } from './types.ts';
import { canonicalWorkspaceResource, workspaceResourcesOverlap } from '../resource-quarantine.ts';
import { relativePath } from './workspace.ts';
import { workbenchProtectedPath } from './workbench-fs.ts';
import { assert } from '../util.ts';

/** Only these operations mutate a single validated path. A process, Git
 * operation or recursive trash move must still admit its whole workspace. */
export function boundedWritePath(operation?: Operation): string | undefined {
    if ((operation?.kind !== 'write' && operation?.kind !== 'create-directory' && operation?.kind !== 'receive-upload' &&
        operation?.kind !== 'trash-workbench-entry') || operation.boundedPath !== true) return;
    const value = relativePath(operation.path);
    if (operation.kind === 'trash-workbench-entry') {
        assert(!value.includes('/') && !!operation.directoryIdentity && !!operation.machineIdentity,
            403,'WORKSPACE_PATH','Seleziona un singolo file nella cartella verificata.');
    }
    assert(path.posix.normalize(value) === value && value !== '.' && !workbenchProtectedPath(value),
        403,'WORKSPACE_PATH','Scegli un file o una sottocartella nel workspace autorizzato.');
    return value;
}

/** Broad roots are navigation namespaces. This coordinator/local check is also
 * repeated independently by the remote runner before its durable admission. */
export async function assertNarrowWorkspace(target:ExecutionTarget,workspace:string|undefined,operation?:Operation):Promise<void> {
    if(target.workspaceSubdirectoriesOnly!==true)return;
    const leaf = boundedWritePath(operation);
    const resource=await canonicalWorkspaceResource(target,leaf ? path.posix.join(workspace ?? '.',leaf) : workspace);
    const root=target.kind==='local'?await realpath(target.workspaceRoot):path.posix.normalize(target.workspaceRoot);
    if(operation?.kind==='process' && operation.serverExecution?.mode==='native-v1' && operation.serverExecution.path===root &&
        resource.path===root && (workspace??'.')==='.' && target.kind==='local' && root!=='/')return;
    assert(resource.path!==root && resource.path.startsWith(root === '/' ? '/' : root+'/'),409,'WORKSPACE_SCOPE','Seleziona una sottocartella del server: la root di navigazione non è un workspace modificabile.');
    if(target.runnerStateDirectory) {
        const protectedPath=target.kind==='local'?await realpath(target.runnerStateDirectory).catch(()=>path.resolve(target.runnerStateDirectory!)):path.posix.normalize(target.runnerStateDirectory);
        assert(!workspaceResourcesOverlap(resource,{machineId:resource.machineId,path:protectedPath}),409,'RUNNER_STATE_PROTECTED','La cartella si sovrappone al journal del nodo. Seleziona un progetto disgiunto.');
    }
}
