import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Project, Run, User } from '../contracts.ts';
import { checkDownload, downloadApproval, type DownloadOperation } from '../execution/download.ts';
import type { ExecutionApproval, ExecutionTarget } from '../execution/types.ts';
import { assert } from '../util.ts';
import type { WorkbenchServers } from '../workbench-servers.ts';

/** A chat opened at a migrated server root retains its original authority.
 * The SSH runner only receives a verified child workspace and one filename.
 * Keep the full relative path in the conversation, approvals and run journal. */
export function rootDownloadContext(workbench:WorkbenchServers, user:User, target:ExecutionTarget|undefined,
    project:Project, run:Run) {
    const spec=run.spec, serverId=spec?.serverId, selected=spec?.serverScope ?? spec?.serverDirectory;
    if (!target || target.kind!=='ssh' || !target.workspaceRootDownloads || !target.workspaceDurableDownloads ||
        !target.workspaceDownloadHosts?.length || target.workspaceSubdirectoriesOnly || !target.resourceMachineId ||
        !target.runnerStateDirectory || target.workspaceRoot==='/' ||
        run.mode!=='chat' || !spec?.workspaceActions || spec.editorWorkspace || spec.workspaceActionRestriction ||
        spec.workspace!=='.' || project.workspace!=='.' || !serverId || serverId!=='configured:'+target.id ||
        project.serverId!==serverId || project.id!==run.projectId || spec.targetId!==target.id || project.targetId!==target.id ||
        !selected || selected.path!==target.workspaceRoot || !selected.directoryIdentity || !selected.machineIdentity ||
        project.serverDirectory?.machineIdentity!==selected.machineIdentity ||
        project.serverDirectory.directoryIdentity!==selected.directoryIdentity ||
        spec.serverScope && (spec.serverScope.serverId!==serverId || spec.serverScope.targetId!==target.id ||
            spec.serverScope.workspace!=='.')) return;
    const assertAccess=(actor:User,folder:string)=>{
        const current=workbench.config.targets.find(t=>t.id===target.id);
        assert(actor.id===run.ownerId && ['admin','operator'].includes(actor.role) && current?.kind==='ssh' &&
            current.workspaceRootDownloads===true && current.workspaceDurableDownloads===true &&
            !current.workspaceSubdirectoriesOnly && current.workspaceRoot===selected.path &&
            current.resourceMachineId===target.resourceMachineId && current.runnerStateDirectory===target.runnerStateDirectory &&
            current.sshHost===target.sshHost && current.runnerGeneration===target.runnerGeneration &&
            isDeepStrictEqual(current.workspaceDownloadHosts,target.workspaceDownloadHosts),
            403,'DOWNLOAD_ROOT','Accesso alla destinazione del download revocato.');
        workbench.assertDestination(actor,serverId,target.id,folder,folder!==selected.path);
    };
    try {assertAccess(user,selected.path);} catch {return;}
    return async (request:DownloadOperation, signal:AbortSignal, expectedParent?:string)=>{
        checkDownload(target,request);
        const workspace=path.posix.dirname(request.path), leaf=path.posix.basename(request.path);
        assert(workspace!=='.' && path.posix.join(workspace,leaf)===request.path,
            400,'DOWNLOAD_ROOT','Indica una sottocartella autorizzata, ad esempio models/variante/file.');
        const directory=path.posix.join(selected.path,workspace);
        const remote={...request,path:leaf};
        checkDownload(target,remote);
        let identity=expectedParent;
        const verify=async(actor:User,scope:AbortSignal)=>{
            assertAccess(actor,directory);
            // The runner rejects symlink components while resolving the workspace.
            const proof=await workbench.verify(actor,serverId,directory,scope);
            assert(proof.machineIdentity===selected.machineIdentity && proof.targetId===target.id &&
                proof.runnerGeneration===(target.runnerGeneration??1) && proof.runnerStateDirectory===target.runnerStateDirectory &&
                proof.resourceMachineId===target.resourceMachineId && proof.rootPath===selected.path &&
                proof.relativePath===workspace && proof.path===directory && /^[0-9a-f]{64}$/u.test(proof.directoryIdentity) &&
                (identity===undefined || proof.directoryIdentity===identity),
                409,'WORKSPACE_CHANGED','La cartella del download è cambiata.');
            assertAccess(actor,directory);
            return proof.directoryIdentity;
        };
        identity=await verify(user,signal);
        return {workspace,remote,identity,verify,approval(proposal:ExecutionApproval){
            assert(isDeepStrictEqual(proposal,downloadApproval(target,workspace,remote)),
                409,'DOWNLOAD_SCOPE','Richiesta di download diversa da quella verificata.');
            return downloadApproval(target,'.',request);
        }};
    };
}
export type RootDownload = NonNullable<ReturnType<typeof rootDownloadContext>>;
