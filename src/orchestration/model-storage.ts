import path from 'node:path';
import type { RootDownload } from './root-download.ts';
import type { Config } from '../config.ts';
import type { Project, Run, User } from '../contracts.ts';
import type { ExecutionTarget, ToolDefinition } from '../execution/types.ts';
import type { ToolCall } from '../adapters/types.ts';
import type { WorkbenchServers } from '../workbench-servers.ts';
import { checkDownload, coordinatorDownloads, downloadPolicy, type DownloadOperation } from '../execution/download.ts';
import { assertNarrowWorkspace } from '../execution/workspace-scope.ts';
import { workbenchProtectedPath } from '../execution/workbench-fs.ts';
import { canonicalWorkspaceResource, type WorkspaceResource } from '../resource-quarantine.ts';
import { assert } from '../util.ts';

/** Coordinator configuration follows the execution node across target aliases.
 * Neither an inference route nor a client-supplied editor hostname identifies it. */
export function sharedModelRoot(config: Pick<Config, 'modelRoots'>, target: ExecutionTarget | undefined): string | undefined {
    if (!target || target.kind === 'editor' || !config.modelRoots || !Object.hasOwn(config.modelRoots, target.nodeId)) return;
    const layout = config.modelRoots[target.nodeId];
    return typeof layout === 'string' ? layout : layout?.path;
}

export function modelStoragePrompt(config: Pick<Config, 'modelRoots'>, target: ExecutionTarget | undefined,
    workspace: string | undefined, tools: readonly ToolDefinition[]): string | undefined {
    const root = sharedModelRoot(config, target);
    if (!root || !target) return;
    const layout = config.modelRoots?.[target.nodeId];
    const location = JSON.stringify({executionNode:target.nodeId, modelRoot:root,
        ...(typeof layout === 'object' && {layoutExamples:layout.examples})});
    const policy = 'Execution server configuration: ' + location +
        '. Keep model weights, shards, draft and vision files in this shared model store. Keep inference engine code separate. ' +
        'Use the existing model family directory with separate subdirectories for quantizations, engine packs and shared components. ' +
        'Check authorized listings and receipts before downloading. Match the exact variant, revision and hash. Never replace one quantization with another. ' +
        'Layout examples grant no access and do not prove a file exists. ';
    const download = tools.find(tool => tool.name === 'download_file');
    const properties = download?.parameters.properties as {destination?:{enum?:string[]}} | undefined;
    if (properties?.destination?.enum?.includes('models'))
        return policy + 'For requested model downloads use download_file with destination="models" and path relative to modelRoot. ' +
            'Use the same destination on create_directory for missing parents. Wait for explicit approval. ' +
            'Use list_files with destination="models" for the shared layout. ' +
            (tools.some(tool=>tool.name==='inspect_file') ? 'Check existing files with inspect_file, destination="models" and the expected SHA-256. ' : '') +
            'Verify earlier workspace downloads where they actually landed. ' +
            'Other workspace paths stay relative to the selected workspace. Never use ".." or absolute paths in tools.';
    const here = path.posix.resolve(target.workspaceRoot, workspace ?? '.');
    const prefix = path.posix.relative(here, root);
    if (download && (here === root || here.startsWith(root + '/')))
        return policy + 'This workspace is already in the model store. Use workspace-relative paths for download_file without repeating the model root.';
    if (download && prefix !== '..' && !prefix.startsWith('../'))
        return policy + 'For model downloads use download_file with workspace-relative paths under ' + JSON.stringify(prefix) + '.';
    return policy + 'Shared model downloads are unavailable here. If needed, ask the user to select an authorized model folder with downloads enabled. ' +
        'Continue independent work and never stage weights in engine directories.';
}

/** A user must already be able to select this exact folder on this server.
 * The ordinary workspace path covers overlapping roots and holds their lease. */
export function modelDestination(config: Config, workbench: WorkbenchServers, user: User, target: ExecutionTarget | undefined,
    project: Project, run: Run) {
    const root = sharedModelRoot(config,target);
    const scope = run.spec?.serverScope;
    if (!target || target.kind !== 'ssh' || !target.workspaceSubdirectoriesOnly || !target.workspaceDownloadHosts?.length || !root || !scope ||
        run.mode !== 'chat' || !run.spec?.workspaceActions || run.spec.workspaceActionRestriction || run.spec.editorWorkspace ||
        !project.serverConversationHome || scope.serverId !== 'configured:'+target.id ||
        scope.serverId !== project.serverId || scope.targetId !== target.id || scope.workspace !== project.workspace ||
        !project.serverDirectory || project.serverDirectory.machineIdentity !== scope.machineIdentity ||
        root === scope.path || root.startsWith(scope.path+'/') || scope.path.startsWith(root+'/')) return;
    const workspace = path.posix.relative(target.workspaceRoot,root);
    if (!workspace || workspace === '..' || workspace.startsWith('../')) return;
    const assertAccess = (actor: User) => {
        assert(actor.id === run.ownerId && ['admin','operator'].includes(actor.role) && root === sharedModelRoot(config,target),
            403,'MODEL_ROOT','Accesso all’archivio modelli non disponibile.');
        workbench.assertDestination(actor,scope.serverId,target.id,root,true);
    };
    try { assertAccess(user); } catch { return; }
    return {root,workspace, async verify(actor: User, signal: AbortSignal) {
        assertAccess(actor);
        const proof = await workbench.verify(actor,scope.serverId,root,signal);
        assert(proof.machineIdentity === scope.machineIdentity && proof.targetId === target.id &&
            proof.relativePath === workspace && proof.path === root,409,'MODEL_ROOT','La destinazione dei modelli è cambiata.');
        assertAccess(actor);
        return proof.directoryIdentity;
    }};
}

/** Extend only the coordinator schema. Never let the runner interpret a model-provided destination. */
export function withModelDestination(tool: ToolDefinition): ToolDefinition {
    if (!['download_file','create_directory','list_files','inspect_file'].includes(tool.name)) return tool;
    const properties = tool.parameters.properties as Record<string,unknown>;
    const destination = {type:'string',enum:['workspace','models'],
        description:'workspace (default) or models for the configured shared model store. Paths are relative to that destination.'};
    return {...tool,description:tool.description+' Set destination="models" for shared model files and their directories.',
        parameters:{...tool.parameters,properties:{...properties,destination}}};
}

interface StorageAction {
    call: ToolCall;
    workspace: string;
    resource: WorkspaceResource;
    relative: string;
    download?: {workspace:string;request:DownloadOperation;remoteParentIdentity?:string};
    childDownload?: Awaited<ReturnType<RootDownload>>;
    verify?: (actor:User,signal:AbortSignal)=>Promise<void>;
}

/** Bind the file identity before dispatch. Invalid paths and non-public URLs never enter the recovery journal. */
export async function storageAction(target: ExecutionTarget, workspace: string | undefined, call: ToolCall, args: Record<string,unknown>,
    models: ReturnType<typeof modelDestination>, root?: {bind:RootDownload;signal:AbortSignal}): Promise<StorageAction | undefined> {
    const read = call.name === 'list_files' || call.name === 'inspect_file';
    if (call.name !== 'download_file' && !((call.name === 'create_directory' || read) && args.destination !== undefined)) return;
    const {destination,...input} = args;
    const shared = destination === 'models' ? models : undefined;
    const local=coordinatorDownloads(target);
    const bind=target.kind==='ssh' && workspace==='.' && call.name==='download_file' && destination===undefined ? root : undefined;
    assert(workspace && (local || bind || target.kind === 'ssh' && workspace !== '.') &&
        (destination === undefined || destination === 'workspace' && models || shared),
        403,'MODEL_ROOT','Destinazione non autorizzata.');
    const folder = shared?.workspace ?? workspace;
    const file = call.name === 'list_files' ? input.directory ?? '.' : input.path;
    assert(typeof file === 'string' && file.length <= 2048 && !/[\\\x00-\x1f\x7f]/u.test(file) &&
        (call.name==='list_files' && file==='.' || file.split('/').every(part=>part && !part.startsWith('.')) && !workbenchProtectedPath(file)),
        400,'MODEL_PATH','Indica un percorso relativo valido nella cartella di destinazione.');
    if(local && folder==='.' && call.name==='download_file')
        assert(file.includes('/'),400,'DOWNLOAD_ROOT','Usa una sottocartella autorizzata, ad esempio models/variante/file.');
    let download: StorageAction['download'];
    if (call.name === 'download_file') {
        const request: DownloadOperation = {kind:'download',url:input.url as string,path:file,
            sha256:(input.sha256 as string | undefined)?.toLowerCase(),policyDigest:downloadPolicy(target)};
        checkDownload(target,request);
        download = {workspace:folder,request};
    }
    const relative = path.posix.join(folder,file);
    await assertNarrowWorkspace(target,folder);
    const resource = await canonicalWorkspaceResource(target,relative);
    if (bind && download) {
        const childDownload=await bind.bind(download.request,bind.signal);
        return {call:{...call,arguments:JSON.stringify({...input,path:childDownload.remote.path})},
            workspace:childDownload.workspace,resource,relative,childDownload,
            download:{...download,remoteParentIdentity:childDownload.identity}};
    }
    let identity: string | undefined;
    return {call:{...call,arguments:JSON.stringify(input)},workspace:folder,resource,relative,download,
        verify:shared && (async (actor,signal)=>{
            const current = await shared.verify(actor,signal);
            identity ??= current;
            assert(identity === current,409,'MODEL_ROOT','La cartella modelli è stata sostituita durante l’operazione.');
        })};
}
