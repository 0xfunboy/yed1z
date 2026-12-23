import { serverCommandBinding } from './server-command.ts';
import { MAX_PROCESS_MS, processTimingHint } from './process-limit.ts';
import { downloadTool, downloadPolicy, checkDownload, coordinatorDownloads } from './download.ts';
import path from 'node:path';
import { supportsFileInspection } from './runner-capabilities.ts';
import { executeAssetExport, type ResolvedAsset } from './asset-export.ts';
import { isWorkspaceMutation } from './types.ts';
import { requireInfrastructureOperation, type InfrastructureOperation, type InfrastructureRead } from './infrastructure-policy.ts';
import { queryTypeScript } from './code-intelligence.ts';
import { MAX_FILE_BYTES, relativePath, sha256 } from './workspace.ts';
import { applyTextEdits } from './patch.ts';
import { executeLocal, searchText } from './local.ts';
import { executeRemote, executeRemoteAsset } from './remote.ts';
import { editorNativeAvailable } from './command-capability.ts';
import { workbenchProtectedPath } from './workbench-fs.ts';
import { validateActionArguments } from '../action-validation.ts';
import type { DirectoryListing } from '../workbench-types.ts';
import type { ExecutionRequest, ExecutionResult, ExecutionTarget, Operation, ToolCall, ToolDefinition } from './types.ts';
export * from './types.ts';
export { recipeDigest } from './local.ts';
export { acquireWorkspace } from './leases.ts';
export { sshArguments, quoteRemote, RemoteExecutionUncertainError } from './remote.ts';
export { runProcess } from './process.ts';
export { artifactManifest, stageArtifact } from './artifacts.ts';
export { getCommandCapability, editorNativeAvailable } from './command-capability.ts';
export { canonicalWorkspaceResource, workspaceResourcesOverlap, assertWorkspaceNotQuarantined, WorkspaceQuarantinedError } from '../resource-quarantine.ts';

export async function execute(request:ExecutionRequest):Promise<ExecutionResult>{
  if(!request.target||!['local','ssh','editor'].includes(request.target.kind))throw new Error('Unknown configured execution target.');
  if(request.operation.kind==='inspect-infrastructure' || request.operation.kind==='restart-service') {
    if(request.target.kind==='editor') throw new Error('Host diagnostics require a registered server.');
    if(request.operation.kind==='restart-service' && request.target.kind!=='ssh') throw new Error('Service maintenance requires a registered SSH runner.');
    requireInfrastructureOperation(request.operation,request.target.infrastructure);
  }
  if(isWorkspaceMutation(request.operation.kind))await request.assertWritable?.();
  // The caller can change session while a file is being decoded or returned
  // by a host. Do not publish even a successful read into a revoked scope.
  const checkRead=['read','read-output','list'].includes(request.operation.kind);
  if(checkRead) await request.assertReadable?.();
  let result:ExecutionResult;
  if(request.target.kind==='editor') {
    if(request.operation.kind==='hash-file') throw new Error('File hashing requires a registered workspace target.');
    if(!request.target.editorExecute) throw new Error('The editor session is not available.');
    result=await request.target.editorExecute(request);
  } else result=request.target.kind==='local'?await executeLocal(request):await executeRemote(request);
  if(checkRead) {
    await request.assertReadable?.();
    request.signal.throwIfAborted();
  }
  return result;
}
const schema=(properties:Record<string,unknown>,required:string[]=[])=>({type:'object',properties,required,additionalProperties:false});
const string=(description:string)=>({type:'string',description});
export function agentCommandRecipes(target:ExecutionTarget){
  const protectedIds=new Set((target.deployments??[]).flatMap(recipe=>[...recipe.steps,...recipe.rollback??[]]));
  return target.commands.filter(command=>!command.controllerOnly&&!protectedIds.has(command.id));
}
export function toolDefinitions(target:ExecutionTarget,readOnly=false,editorRoot=false,allowRegisteredRecipes=false,_serverFiles=false,allowCommandProposals=false):ToolDefinition[]{
  const tools:ToolDefinition[]=[
    {name:'list_files',description:editorRoot?'List one page of visible files and subdirectories in the selected workspace. Continue in the same directory with the returned cursor.':'List up to 500 safe text workspace paths. Dependencies, symlinks and credential files are excluded.',parameters:schema({directory:string('Relative directory; defaults to .'), ...(editorRoot && {cursor:string('Next page cursor returned by list_files for this directory')})})},
    {name:'read_file',description:'Read a numbered text window with the full file hash. For large logs request specific lines with startLine and endLine. The output is bounded.',parameters:schema({path:string('Relative file path'),startLine:{type:'integer',minimum:1},endLine:{type:'integer',minimum:1}},['path'])},
  ];
  if(supportsFileInspection(target)) tools.push({
    name:'inspect_file',description:'Stream a regular workspace file (text or binary, up to 256 GiB) on its host. Return only path, bytes, SHA-256 and optionally whether it matches the expected digest. No file contents.',
    parameters:schema({path:{...string('Relative file path'),minLength:1,maxLength:4096},
      sha256:{...string('Optional expected SHA-256 in hexadecimal'),pattern:'^[a-fA-F0-9]{64}$'}},['path'])
  });
  tools.push({name:'search_files',description:'Search for literal text in a workspace directory or one text file, up to 100 matching lines. For large logs search the exact file path. A truncated search cannot prove absence.',parameters:schema({query:string('Literal text'),directory:string('Relative directory or exact relative file path. Defaults to the workspace root.')},['query'])});
  if(target.kind==='editor' ? editorRoot && target.editorFindFiles===true : true) tools.push({
    name:'find_files',description:'Find visible files and directories by name using the server Explorer search. Results have workspace-relative paths. The search skips protected, dependency and generated directories and reports traversal limits.',
    parameters:schema({query:{type:'string',minLength:2,maxLength:120,description:'Case-insensitive fragment of the file or directory name'},directory:string('Relative search directory; defaults to .')},['query'])
  });
  if(!editorRoot) tools.push({name:'query_typescript',description:'Read-only TS/JS analysis of the explicitly supplied workspace files. List symbols or diagnostics, or look up definitions/references at a one-based line and UTF-16 column. Include related files to resolve local imports.',
    parameters:schema({path:string('TS/JS source path'),mode:{type:'string',enum:['symbols','diagnostics','definition','references']},line:{type:'integer',minimum:1},column:{type:'integer',minimum:1},files:{type:'array',maxItems:23,items:string('Related TS/JS source path')}},['path','mode'])});
  if(!readOnly){
    tools.push({name:'create_directory',description:'Create an empty directory in the assigned workspace. The parent must exist. Approval is required. Never substitute a workspace path for an explicitly requested location outside this workspace.',parameters:schema({path:string('Relative directory path within the workspace')},['path'])});
    tools.push({name:'write_file',description:'Propose a text file change. Approval and stale-hash checks occur before the write.',parameters:schema({path:string('Relative file path'),content:string('Full new text'),expectedSha256:string('Hash from read_file when modifying existing text')},['path','content'])});
    tools.push({name:'apply_patch',description:'Edit a verified UTF-8 file using unique exact source fragments. Each before fragment must occur once in the original. Approval and a second hash check precede the write.',
      parameters:schema({path:string('Relative file path'),expectedSha256:string('Current hash from read_file'),edits:{type:'array',minItems:1,maxItems:32,items:schema({before:string('Unique exact source fragment'),after:string('Replacement text')},['before','after'])}},['path','expectedSha256','edits'])});
    if (_serverFiles && editorRoot && allowRegisteredRecipes && allowCommandProposals &&
        (target.kind==='ssh' || coordinatorDownloads(target)) && target.workspaceDownloadHosts?.length) {
      tools.push({...downloadTool,description:downloadTool.description+' Allowed hosts: '+target.workspaceDownloadHosts.join(', ')+'.'});
    }
    const commands=editorRoot && !allowRegisteredRecipes ? [] : agentCommandRecipes(target);
    const direct=serverCommandBinding(target);
    const native=editorNativeAvailable(target);
    if(allowCommandProposals && (target.commandSandbox==='linux-bwrap-v1' || native || direct)) {
      const properties={...(commands.length ? {recipeId:{type:'string',enum:commands.map(item=>item.id)}} : {}),
        executable:{type:'string',minLength:1,maxLength:4096,description:'Executable name or path; a shell is used only when explicitly selected here.'},
        args:{type:'array',maxItems:99,items:{type:'string',maxLength:16384}},
        cwd:{type:'string',description:'Relative working directory inside the authorized workspace; defaults to .'},
        timeoutMs:{type:'integer',minimum:50,maximum:MAX_PROCESS_MS,description:processTimingHint}};
      const description=direct
        ? 'Run an approved process directly on the selected Linux server as its registered user. Use executable and separate args, optional cwd relative to the chat folder. Git metadata, host processes, network, user services and files are real and subject to OS permissions. Never print secrets. Only perform requested actions, never elevate or retry uncertain effects.'
        : native
        ? 'Propose one native process on the connected VS Code host. The coordinator and editor verify approval for each process under the current turn policy. The process runs with local user rights outside a sandbox. Pass separate arguments, and use a relative cwd. For shell syntax use '+JSON.stringify({
            executable:target.editorShell,
            args:target.editorPlatform==='win32' ? ['-NoProfile','-NonInteractive','-Command','Get-Location'] : ['-c','pwd'],
            cwd:'.'
          })+'. Never retry denied or uncertain effects.'
        : 'Run a configured recipe or propose executable/args/cwd under the turn approval policy. Proposed commands run in the verified Linux sandbox: workspace only, private files hidden, temporary home, no network, no host PIDs. '+
          'At a home root select a narrow cwd. Pass each needed folder as a separate path argument, e.g. python3 -c CODE models scripts (sys.argv[1:]); paths inside code alone are masked. Check missing files with file tools and transfers with download status when offered. Avoid whole-home scans. '+
          'Run builds and tests directly. If piping Bash output, use set -o pipefail to preserve failures. Check sandboxView for protected dependencies before diagnosing missing types. '+
          'Do not retry denied or uncertain effects. Git uses the dedicated Git workflow; metadata is protected.';
      tools.push({name:'run_command',description,
        parameters:{...schema(properties),...(commands.length ? {oneOf:[
          {required:['recipeId'],not:{anyOf:['executable','args','cwd','timeoutMs'].map(key=>({required:[key]}))}},
          {required:['executable','args'],not:{required:['recipeId']}}
        ]}:{required:['executable','args']})}});
    } else if(commands.length)tools.push({name:'run_command',description:'Run an operator-defined agent command recipe. Infrastructure, deployment and rollback recipes are reserved for their controllers. No arbitrary shell or arguments are accepted.',parameters:schema({recipeId:{type:'string',enum:commands.map(item=>item.id)}},['recipeId'])});
  }
  return tools;
}
async function executeTextSearch(request: Omit<ExecutionRequest,'operation'>,
    operation: Extract<Operation,{kind:'search'|'search-workbench-text'}>): Promise<ExecutionResult> {
  const search = {...request,operation};
  const startedAt = new Date().toISOString();
  try { return await execute(search); }
  catch (error) {
    // Older SSH runners and editor hosts only scan directories. Recover only a failed
    // scandir on an explicit path. Never try the parent or reinterpret a policy denial.
    const file = operation.kind === 'search' ? operation.directory : operation.path;
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (request.target.kind === 'local' || !file || file === '.' || !operation.query || operation.query.length > 2000 ||
        (code && code !== 'ENOTDIR' && code !== 'EDITOR_FILE') ||
        !(error instanceof Error) || !error.message.startsWith('ENOTDIR: not a directory, scandir ')) throw error;
    request.signal.throwIfAborted();
    await request.assertReadable?.();
    const relative = path.posix.normalize(relativePath(file));
    return searchText(search, startedAt, operation.query, relative, async (path,consume) => {
      // The legacy text transport verifies the file on the same host. Its delivery
      // body must never become model context, a tool receipt or part of the chat.
      const observed = await execute({...request,operationId:undefined,operation:{kind:'read-output',path}});
      const data = observed.data as {content?:unknown;sha256?:unknown;encoding?:unknown} | undefined;
      if (!observed.ok || observed.denied || data?.encoding !== undefined || typeof data?.content !== 'string' ||
          Buffer.byteLength(data.content) > MAX_FILE_BYTES || data.content.includes('\0') ||
          Buffer.from(data.content).toString('utf8') !== data.content || sha256(data.content) !== data.sha256)
        throw new Error('The host could not verify the requested text file for search.');
      consume(data.content);
    });
  }
}

export async function executeTool(call:ToolCall,request:Omit<ExecutionRequest,'operation'>,readOnly=false,editorRoot=false,allowRegisteredRecipes=false,serverFiles=false,allowCommandProposals=false,hostTools:ToolDefinition[]=[],resolveAsset?:()=>ResolvedAsset):Promise<ExecutionResult>{
  if(call.name==='export_asset') {
    if(readOnly || !resolveAsset) throw new Error('Tool is unavailable in this task role.');
    return executeAssetExport(request,resolveAsset,executeRemoteAsset);
  }
  const host=hostTools.find(tool=>tool.name===call.name);
  if(host) {
    const args=validateActionArguments(host,typeof call.arguments==='string'?JSON.parse(call.arguments):call.arguments);
    const resource=typeof args.resource==='string'?args.resource:undefined;
    const restart=host.name==='service_restart';
    if(!request.assertReadable || (restart && (readOnly || !request.assertWritable || !resource || request.target.kind!=='ssh')))
      throw new Error('Missing host authorization.');
    const operation:InfrastructureOperation=restart ? {kind:'restart-service',resource:resource!}
      : {kind:'inspect-infrastructure',tool:host.name as InfrastructureRead,...(resource && {resource})};
    await request.assertReadable();
    return execute({...request,operation});
  }
  const definition=toolDefinitions(request.target,readOnly,editorRoot,allowRegisteredRecipes,serverFiles,allowCommandProposals).find(tool=>tool.name===call.name);
  if(!definition)throw new Error('Tool is unavailable in this task role.');
  const raw=typeof call.arguments==='string'?JSON.parse(call.arguments):call.arguments;
  const args=validateActionArguments(definition,raw),str=(key:string,optional=false):string|undefined=>{const value=args[key];if(optional&&value===undefined)return undefined;if(typeof value!=='string')throw new Error(`Invalid ${key}.`);return value;};
  if(editorRoot && call.name!=='run_command') {
    const key = call.name === 'list_files' || call.name === 'search_files' || call.name === 'find_files' ? 'directory' : 'path';
    const supplied = str(key,key === 'directory') ?? '.';
    const root = request.target.editorPath ?? path.posix.resolve(request.target.workspaceRoot, request.workspace ?? '.');
    const paths = /^[a-z]:\\/i.test(root) ? path.win32 : path.posix;
    const absolute = paths.resolve(root, supplied), relative = paths.relative(root, absolute).split(paths.sep).join('/') || '.';
    if(relative === '..' || relative.startsWith('../') || paths.isAbsolute(relative) || supplied.split(/[\\/]/).includes('..') || workbenchProtectedPath(relative))
      throw new Error('The path is outside the open workspace or contains private editor or gateway data.');
    const journal = request.target.runnerStateDirectory;
    if(journal && (absolute === journal || absolute.startsWith(journal+'/'))) throw new Error('The persistent runner journal is private.');
    if(call.name === 'find_files') {
      const query = str('query')!.trim();
      if(query.length < 2 || query.length > 120) throw new Error('The filename fragment must have between 2 and 120 characters.');
      return execute({...request,operation:{kind:'scan-workbench',query,path:relative}});
    }
    if(call.name === 'list_files') {
      const cursor = str('cursor',true);
      if(cursor !== undefined && (!cursor || cursor.length > 4096)) throw new Error('Invalid directory cursor.');
      const observed = await execute({...request,operation:{kind:'browse-directory',path:relative,cursor}});
      if(!observed.ok) return observed;
      const listing = observed.data as DirectoryListing;
      const names = listing.entries.map(entry => entry.name + (entry.kind === 'directory' ? '/' : ''));
      return {...observed, output: names.join('\n') + (listing.nextCursor ? '\nNext page cursor: ' + listing.nextCursor : '')};
    }
    args[key] = relative;
  }
  let operation:Operation;
  switch(call.name){
    case 'query_typescript':return await queryTypeScript(args,request,request.target.kind !== 'ssh' ? undefined : async (file,signal)=>{
      const observed=await execute({...request,signal,operation:{kind:'read-output',path:file,raw:true}});
      const data=observed.data as {encoding?:string;content?:string;sha256?:string}|undefined;
      if(!observed.ok || data?.encoding!=='base64' || typeof data.content!=='string' || typeof data.sha256!=='string') throw new Error('The SSH runner did not return verifiable source bytes.');
      const content=Buffer.from(data.content,'base64');
      if(sha256(content)!==data.sha256)throw new Error('Source content changed during remote analysis.');
      return content;
    });
    case 'list_files':operation={kind:'list',directory:str('directory',true)};break;
    case 'find_files':operation={kind:'scan-workbench',query:str('query')!.trim(),path:str('directory',true)??'.'};break;
    case 'inspect_file':operation={kind:'hash-file',path:str('path')!,sha256:str('sha256',true)?.toLowerCase()};break;
    case 'read_file':operation={kind:'read',path:str('path')!,startLine:args.startLine as number|undefined,endLine:args.endLine as number|undefined};break;
    case 'search_files':
      return executeTextSearch(request, editorRoot ? {kind:'search-workbench-text',query:str('query')!,path:str('directory',true)}
        : {kind:'search',query:str('query')!,directory:str('directory',true)});
    case 'create_directory':operation={kind:'create-directory',path:str('path')!};break;
    case 'write_file':operation={kind:'write',path:str('path')!,content:str('content')!,expectedSha256:str('expectedSha256',true)};break;
    case 'apply_patch': {
      const path=str('path')!,expectedSha256=str('expectedSha256')!;
      const original=await execute({...request,operationId:undefined,operation:{kind:'read-output',path,raw:true}});
      const data=original.data as {encoding?:string;content?:string}|undefined;
      if(!original.ok || data?.encoding!=='base64' || typeof data.content!=='string')throw new Error('Cannot read the original file for patching.');
      operation={kind:'write',path,expectedSha256,content:applyTextEdits(Buffer.from(data.content,'base64'),expectedSha256,args.edits)};
      break;
    }
    case 'download_file':{
      operation={kind:'download',url:str('url')!,path:str('path')!,sha256:str('sha256',true)?.toLowerCase(),policyDigest:downloadPolicy(request.target)};
      checkDownload(request.target,operation);
      break;
    }
    case 'run_command':{
      if(args.executable!==undefined) operation={kind:'process',...(serverCommandBinding(request.target) && {serverExecution:serverCommandBinding(request.target)}),executable:str('executable')!,args:args.args as string[],cwd:str('cwd',true),timeoutMs:args.timeoutMs as number|undefined,observeChanges:true};
      else {const recipeId=str('recipeId')!;if(!agentCommandRecipes(request.target).some(command=>command.id===recipeId))throw new Error('Command is reserved for an infrastructure or release controller, or is not configured.');operation={kind:'command',recipeId,...(request.captureOutputs ? {captureOutputs:true} : {}),...(request.observeChanges ? {observeChanges:true} : {})};}
      break;
    }
    default:throw new Error('Unsupported tool.');
  }
  if (editorRoot && request.target.workspaceSubdirectoriesOnly && (operation.kind === 'write' || operation.kind === 'create-directory')) operation.boundedPath = true;
  return await execute({...request,operation});
}
