import { lineMatches } from './text-matches.ts';
import { executeServerCommand, supportsServerCommand } from './server-command.ts';
import { executeDownload } from './download.ts';
import { compareFileSnapshots, previousTextSnapshot, observedPatches } from './file-changes.ts';
import { inspectFile } from './file-inspection.ts';
import { executeControlledCommand, commandSandboxAvailable, COMMAND_SANDBOX } from './controlled-command.ts';
import { writePatch } from './write-patch.ts';
import { executeWorktreeOperation, isWorktreeOperation } from './worktree-operation.ts';
import { terminalReceipt } from '../shared/turn-trace.ts';
import { isInfrastructureOperation, isWorkspaceMutation } from './types.ts';
import { executeInfrastructure } from './infrastructure.ts';
import { executeRemoteGit } from './remote-git.ts';
import { isRemoteGit } from './remote-git-types.ts';
import { directoryIdentity, executeWorkbenchRead, executeWorkbenchTrash, isWorkbenchRead, workbenchProtectedPath } from './workbench-fs.ts';
import { assertNarrowWorkspace } from './workspace-scope.ts';
import { Workspace, workspaceRoot, workspaceDigest, sha256, MAX_FILE_BYTES } from './workspace.ts';
import { lstat, mkdir, realpath, statfs } from 'node:fs/promises';
import path from 'node:path';
import { runProcess } from './process.ts';
import { artifactManifest, stageArtifact } from './artifacts.ts';
import type { CommandRecipe, DeploymentRecipe, ExecutionEvidence, ExecutionRequest, ExecutionResult, ExecutionTarget, WorkspaceRevision, ExecutionStepReceipt } from './types.ts';

function recipe(request: ExecutionRequest, id: string): CommandRecipe {
  const value = request.target.commands.find(item => item.id === id);
  if (!value) throw new Error('Command recipe is not configured for this target.');
  return value;
}
export function recipeDigest(target: ExecutionTarget, kind: 'verify' | 'deploy', recipeId: string): string {
  const command = (key: string) => {
    const value = target.commands.find(item => item.id === key);
    if (!value) throw new Error('Command recipe is not configured for this target.');
    return [value.id, value.argv, value.cwd ?? '.', value.timeoutMs ?? 90000, value.verification === true];
  };
  if (kind === 'verify') return sha256(JSON.stringify([target.id, target.workspaceRoot, command(recipeId)]));
  const deployment = target.deployments?.find(item => item.id === recipeId);
  if (!deployment) throw new Error('Deployment recipe is not configured for this target.');
  const health = deployment.health;
  return sha256(JSON.stringify([target.id, target.workspaceRoot, deployment.id, deployment.verify.map(command), deployment.steps.map(command), deployment.rollback?.map(command) ?? [], health.url, health.expectedStatus ?? 200, health.expectedText, health.timeoutMs ?? 5000, health.attempts ?? 3, deployment.artifact, health.version]));
}
async function runRecipe(request: ExecutionRequest, workspace: Workspace, command: CommandRecipe, artifactEnvironment?: Record<string, string>): Promise<ExecutionResult> {
  await request.assertWritable?.();
  let cwd: string;
  if (artifactEnvironment) {
    const relative = command.cwd ?? '.';
    if (path.isAbsolute(relative) || relative.includes('\\') || relative.includes('\0') || relative.split('/').includes('..')) throw new Error('Deployment cwd must stay inside the artifact snapshot.');
    cwd = await realpath(path.resolve(workspace.root, relative));
    if (cwd !== workspace.root && !cwd.startsWith(workspace.root + path.sep) || !(await lstat(cwd)).isDirectory()) throw new Error('Deployment cwd is outside the artifact snapshot.');
  } else cwd = await workspace.resolve(command.cwd ?? '.');
  request.onEvent?.({ type: 'execution', targetId: request.target.id, kind: command.verification ? 'verify' : 'command', message: command.label });
  const result = await runProcess(command.argv, { cwd, signal: request.signal, timeoutMs: command.timeoutMs, artifactEnvironment, onProcess: request.recordProcess });
  return { ok: result.ok, output: result.output, exitCode: result.exitCode, evidence: [{ ...result, output: undefined, terminal: terminalReceipt(command.argv, cwd, result.output, result.truncated, result.exitCode), kind: command.verification ? 'verification' : 'command', targetId: request.target.id, workspace: request.workspace ?? '.', recipeId: command.id } as ExecutionEvidence] };
}
async function approval(request: ExecutionRequest, kind: 'write' | 'command' | 'deployment', title: string, detail: string): Promise<boolean> {
  request.signal.throwIfAborted();
  const allowed = await request.approve({ kind, title, detail, targetId: request.target.id, workspace: request.workspace ?? '.', digest: sha256(detail) });
  request.signal.throwIfAborted(); if (allowed) await request.assertWritable?.(); return allowed === true;
}
function result(request: ExecutionRequest, startedAt: string, output: string, data?: unknown): ExecutionResult {
  return { ok: true, output, data, evidence: [{ kind: request.operation.kind, targetId: request.target.id, workspace: request.workspace ?? '.', startedAt, finishedAt: new Date().toISOString(), outputSha256: sha256(output) }] };
}

/** Match and seal only the requested lines, including when a legacy host supplies the text. */
export async function searchText(request: ExecutionRequest, startedAt: string, query: string,
    scope: string | Awaited<ReturnType<Workspace['list']>>,
    read: (file:string,consume:(chunk:string)=>void)=>Promise<unknown>): Promise<ExecutionResult> {
  const matches: string[] = [];
  let omitted=0;
  for (const file of typeof scope === 'string' ? [scope] : scope.files) {
    request.signal.throwIfAborted();
    // Observe one extra result to distinguish an exact limit from truncation.
    const scan=lineMatches(query,101-matches.length);
    try { await read(file,scan.consume); }
    catch (error) {
      request.signal.throwIfAborted();
      if (typeof scope === 'string') throw error;
      omitted++;
      continue;
    }
    for (const hit of scan.finish()) matches.push(file+':'+hit.line+': '+hit.text);
    if (matches.length>100) break;
  }
  request.signal.throwIfAborted();
  await request.assertReadable?.();
  const truncated = (typeof scope !== 'string' && scope.truncated) || omitted>0 || matches.length>100;
  const rows=matches.slice(0,100);
  const output = rows.join('\n') || 'No matches in the bounded scan.';
  const skipped=omitted ? '\n['+omitted+' file(s) omitted. Search a specific readable text file directly for larger logs.]' : '';
  return result(request, startedAt, output + skipped + (truncated ? '\n[Search truncated]' : ''), {
    matches:rows.length,bounded:true,truncated,...(omitted && {omitted}),...(typeof scope === 'string' && {searchedFile:scope})
  });
}
function denied(): ExecutionResult { return { ok: false, denied: true, output: 'Action denied. Do not retry it through another tool or target.', evidence: [] }; }
async function revision(workspace: Workspace): Promise<WorkspaceRevision> {
  const git = await runProcess(['git', 'rev-parse', '--verify', 'HEAD'], { cwd: workspace.root, signal: workspace.signal, timeoutMs: 3000 })
    .catch(() => undefined);
  const gitCommit = git?.ok && /^[0-9a-f]{40,64}$/u.test(git.output.trim()) ? git.output.trim() : undefined;
  const digest = sha256(JSON.stringify([gitCommit, await workspaceDigest(workspace)]));
  return { digest, gitCommit, artifactDigest: (await artifactManifest(workspace.root, workspace.signal)).digest };
}
export async function executeLocal(request: ExecutionRequest): Promise<ExecutionResult> {
  // These operations have their own policy. A restart can affect one configured
  // service, even at a browsing root, but never edits the workspace.
  if (isInfrastructureOperation(request.operation)) return executeInfrastructure(request, request.operation);
  if(request.target.workspaceSubdirectoriesOnly===true) {
    const previous=request.assertWritable;
    request={...request,assertWritable:async()=>{await previous?.();await assertNarrowWorkspace(request.target,request.workspace,request.operation);}};
  }
  request.signal.throwIfAborted(); const startedAt = new Date().toISOString(), op = request.operation;
  if(op.kind==='command-capability') {
    await request.assertReadable?.();
    if(op.direct) {
      const supported=request.target.kind==='local' && supportsServerCommand();
      return result(request,startedAt,supported?'Server user session available.':'Native server execution unavailable.',
          {nativeServer:supported});
    }
    const available=await commandSandboxAvailable(request.signal);
    const data=available?{commandSandbox:COMMAND_SANDBOX}:{reason:'Il runner richiede bwrap senza setuid e uno scope systemd utente con limiti memoria/processi/CPU verificabili.'};
    return result(request,startedAt,available?'Terminal sandbox verified.':data.reason!,data);
  }
  if (isWorkspaceMutation(op.kind)) await request.assertWritable?.();
  if (isWorktreeOperation(op)) return executeWorktreeOperation(request,op);
  if (isRemoteGit(op.kind)) return executeRemoteGit(request);
  if (op.kind === 'trash-workbench-entry') return executeWorkbenchTrash(request);
  if (isWorkbenchRead(op.kind)) return executeWorkbenchRead(request);
  if (op.kind === 'telemetry') {
    const { collectLocalTelemetry } = await import('../adapters/local-telemetry.ts');
    const data = await collectLocalTelemetry(request.signal); return result(request, startedAt, JSON.stringify(data), data);
  }
  if (op.kind === 'prepare') {
    // Only the operator creates workspaceRoot; this operation can create a project beneath it.
    if (!path.isAbsolute(request.target.workspaceRoot)) throw new Error('Configured workspace root must be absolute.');
    const base=await realpath(request.target.workspaceRoot);
    if (!(await lstat(base)).isDirectory()) throw new Error('Configured workspace root must already be a directory.');
    const relative=request.workspace??'.',guard=new Workspace(base,request.signal),destination=await guard.resolve(relative,true);
    const sameParent = async () => {
      if (op.parentIdentity === undefined) return true;
      if (relative === '.' || !/^[a-f0-9]{64}$/u.test(op.parentIdentity)) return false;
      const parent = await guard.resolve(path.dirname(relative)).then(folder => lstat(folder)).catch(() => undefined);
      return !!parent?.isDirectory() && directoryIdentity(parent) === op.parentIdentity;
    };
    const changed = () => ({ok:false,output:'The parent folder changed. Reload the folder picker.',evidence:[]});
    if (!await sameParent()) return changed();
    let exists=false;
    try { const entry=await lstat(destination);if(!entry.isDirectory())throw new Error('Project workspace is not a directory.');exists=true; }
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    if(exists)return result(request,startedAt,'Workspace already available.',{targetId:request.target.id,workspace:relative,created:false});
    const detail=`Target: ${request.target.id}\nCreate project workspace: ${relative}\nThe operator-configured parent must already exist.`;
    if(!await approval(request,'write',`Prepare workspace ${relative}`,detail))return denied();
    if (!await sameParent()) return changed();
    await guard.resolve(relative,true);
    await mkdir(destination,{recursive:op.parentIdentity === undefined,mode:0o700});
    await guard.resolve(relative);
    return result(request,startedAt,'Project workspace prepared.',{targetId:request.target.id,workspace:relative,created:true});
  }
  const root = await workspaceRoot(request.target.workspaceRoot, request.workspace), workspace = new Workspace(root, request.signal);
  if (op.kind === 'hash-file') {
    const data=await inspectFile(request,workspace,op);
    return {...result(request,startedAt,JSON.stringify(data),data),ok:data.matches!==false};
  }
  if (op.kind === 'download') return executeDownload(request,workspace,op);
  if (op.kind === 'process') return op.serverExecution ? executeServerCommand(request,workspace,op) : executeControlledCommand(request,workspace,op);
  if (op.kind === 'inspect-terminal') {
    await request.assertReadable?.();
    request.signal.throwIfAborted();
    if (workbenchProtectedPath(root)) throw new Error('The workspace contains protected data.');
    if (op.inspection !== 'directory' && op.inspection !== 'disk-space') throw new Error('Workspace inspection is not supported.');
    const disk = op.inspection === 'disk-space';
    if (process.platform !== 'win32') {
      for (const bin of ['/usr/bin', '/bin']) {
        const argv = disk ? [`${bin}/df`, '-h', '.'] : [`${bin}/pwd`];
        const observed = await runProcess(argv, {cwd:root, signal:request.signal, timeoutMs:5000}).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (observed) {
          return {ok:observed.ok, output:observed.output, exitCode:observed.exitCode, evidence:[{
            ...observed, output:undefined, kind:op.kind, targetId:request.target.id, workspace:request.workspace ?? '.',
            terminal:terminalReceipt(argv,root,observed.output,observed.truncated,observed.exitCode)
          } as ExecutionEvidence]};
        }
      }
    }
    const filesystem = disk ? await statfs(root, { bigint: true }) : undefined;
    request.signal.throwIfAborted();
    const availableBytes = filesystem && filesystem.bavail * filesystem.bsize;
    const totalBytes = filesystem && filesystem.blocks * filesystem.bsize;
    const format = (bytes: bigint) => (Number(bytes) / 1024 ** 3).toFixed(2);
    const output = availableBytes === undefined || totalBytes === undefined ? root
      : `${root}\n${format(availableBytes)} GiB available of ${format(totalBytes)} GiB (${availableBytes} bytes available).`;
    const observed = result(request, startedAt, output);
    const label = op.inspection === 'directory' ? 'Cartella di lavoro (sonda sistema)' : 'Spazio disponibile (sonda sistema)';
    observed.evidence[0]!.terminal = terminalReceipt(label, root, output, false);
    return observed;
  }
  if ((op.kind === 'verify' || op.kind === 'deploy') && op.expectedRecipeDigest && recipeDigest(request.target, op.kind, op.recipeId) !== op.expectedRecipeDigest) {
    return { ok: false, output: 'The recipe installed on the runner differs from the verified definition.', evidence: [] };
  }
  if (op.kind === 'snapshot') {
    const data = await revision(workspace);
    return result(request, startedAt, `Workspace SHA256 ${data.digest}`, data);
  }
  if (op.kind === 'list') { const data = await workspace.list(op.directory); return result(request, startedAt, data.files.join('\n') + (data.truncated ? '\n[bounded listing truncated]' : ''), data); }
  if (op.kind === 'read-output') {
    try {
      const bytes = await workspace.readOutput(op.path);
      const sha = sha256(bytes);
      if (op.raw) return result(request, startedAt, 'Delivery file read.', { encoding: 'base64', content: bytes.toString('base64'), sha256: sha });
      // Support coordinators deployed before binary delivery.
      const content = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
      if (content.includes('\0') || bytes.length > MAX_FILE_BYTES) throw new Error('This coordinator supports text delivery only.');
      return result(request, startedAt, 'Delivery file read.', { content, sha256: sha });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result(request, startedAt, 'Delivery file absent.', { missing: true });
      throw error;
    }
  }
  if (op.kind === 'read') {
    const start = op.startLine ?? 1, end = op.endLine ?? start + 299;
    const {data,text}=await workspace.readLines(op.path,start,end,op.startLine!==undefined || op.endLine!==undefined);
    const description = start>data.totalLines
      ? 'Requested line '+start+' is past the end of the file ('+data.totalLines+' lines).'
      : 'lines '+start+'-'+data.lastLine+' / '+data.totalLines+
        (data.completeLines ? '' : ' [Text truncated. Request fewer lines or use search_files for a long line.]');
    const output = 'SHA256 '+data.sha256+' · '+description+'\n'+text;
    return result(request, startedAt, output, data);
  }
  if (op.kind === 'search' || op.kind === 'search-workbench-text') {
    if (typeof op.query !== 'string' || !op.query || op.query.length > 2000) throw new Error('Search requires 1–2000 literal characters.');
    await request.assertReadable?.();
    const directory = op.kind === 'search' ? op.directory : op.path;
    const journal = request.target.runnerStateDirectory && path.resolve(request.target.runnerStateDirectory);
    const excluded = op.kind === 'search' ? undefined : (relative: string) => {
      const location = path.resolve(root, relative);
      return workbenchProtectedPath(relative) || !!journal && (location === journal || location.startsWith(journal + path.sep));
    };
    if (excluded && (workbenchProtectedPath(root) || excluded(directory ?? '.'))) throw new Error('Protected workspace path.');
    // Keep an explicit file scoped to itself, even if siblings have the same name or content.
    const scope = directory && directory !== '.' ? await lstat(await workspace.resolve(directory)) : undefined;
    if (scope && !scope.isDirectory() && !scope.isFile()) throw new Error('Search requires a directory or a regular text file.');
    const singleFile = scope?.isFile() && directory ? path.posix.normalize(directory) : undefined;
    return searchText(request, startedAt, op.query, singleFile ?? await workspace.list(directory, excluded), (file,consume) => workspace.scanText(file,!!singleFile,consume));
  }
  if (op.kind === 'create-directory') {
    let destination: string;
    let parent: Awaited<ReturnType<typeof lstat>>;
    try {
      destination = await workspace.resolve(op.path, true);
      if (destination === root) throw new Error('Choose a directory below the workspace root.');
      parent = await lstat(await workspace.resolve(path.dirname(op.path)));
      if (!parent.isDirectory()) throw new Error('The parent directory must already exist.');
      const current = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (current) {
        if (!current.isDirectory()) throw new Error('That path is already occupied by another filesystem entry.');
        return result(request, startedAt, `Directory already exists: ${destination}`, { path: op.path, directory: destination, created: false });
      }
    } catch (error) {
      return { ok: false, output: error instanceof Error ? error.message : 'Invalid directory path.', evidence: [] };
    }
    const detail = `Target: ${request.target.id}\nWorkspace: ${request.workspace ?? '.'}\nCreate directory: ${destination}`;
    if (!await approval(request, 'write', `Crea cartella ${op.path}`, detail)) return denied();
    const approvedDestination = await workspace.resolve(op.path, true);
    const currentParent = await lstat(path.dirname(approvedDestination));
    if (approvedDestination !== destination || parent.dev !== currentParent.dev || parent.ino !== currentParent.ino) throw new Error('Directory path changed during approval.');
    await mkdir(destination, { mode: 0o700 });
    if (!(await lstat(await workspace.resolve(op.path))).isDirectory()) throw new Error('Cannot confirm the created directory.');
    return result(request, startedAt, `Directory created: ${destination}`, { path: op.path, directory: destination, created: true });
  }
  if (op.kind === 'write') {
    if (typeof op.content !== 'string' || Buffer.byteLength(op.content) > MAX_FILE_BYTES || op.content.includes('\0')) throw new Error('Text file exceeds 500 KB or is invalid.');
    await workspace.resolve(op.path, true); let before: string | undefined;
    try { before = await workspace.read(op.path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (before !== undefined && op.expectedSha256 === undefined) throw new Error('Modifying an existing file requires expectedSha256 from read_file.');
    if (op.expectedSha256 !== undefined && op.expectedSha256 !== sha256(before ?? '')) throw new Error('File hash changed. Read the current file before editing.');
    if (before === op.content) return result(request, startedAt, 'No change needed.');
    const detail = `Target: ${request.target.id}\nWorkspace: ${request.workspace ?? '.'}\nFile: ${op.path}\n\n--- Before\n${before ?? '(new file)'}\n\n+++ After\n${op.content}`;
    if (!await approval(request, 'write', `Write ${op.path}`, detail)) return denied();
    await workspace.write(op.path, op.content, before);
    const saved = result(request, startedAt, `Saved ${op.path}; SHA256 ${sha256(op.content)}`, { beforeSha256: before === undefined ? null : sha256(before), sha256: sha256(op.content) });
    const savedPath = path.posix.normalize(op.path);
    saved.evidence[0]!.patch = writePatch(savedPath, before, op.content);
    return { ...saved, changedFiles: [savedPath] };
  }
  if (op.kind === 'command' || op.kind === 'verify') {
    const command = recipe(request, op.recipeId);
    if (op.kind === 'verify' && command.verification !== true) throw new Error('This recipe is not an operator-defined verification.');
    if (op.kind === 'command' && !await approval(request, 'command', command.label, `Target: ${request.target.id}\nWorkspace: ${request.workspace ?? '.'}\nRecipe: ${command.id}\nArgv: ${JSON.stringify(command.argv)}\nDirectory: ${command.cwd ?? '.'}`)) return denied();
    if (op.kind === 'command' && (op.captureOutputs || op.observeChanges)) {
      const previous = previousTextSnapshot();
      const snapshot = async (before = false) => {
        const preview = before ? previous : undefined;
        const files = new Map<string, string>();
        if (op.captureOutputs) {
          await workspaceDigest(workspace, files, preview);
        } else {
          // A terminal receipt is useful even for a workspace too large to compare interactively.
          const bounded = new Workspace(root, AbortSignal.any([request.signal, AbortSignal.timeout(1000)]));
          try { await workspaceDigest(bounded, files, {...preview,exclude:workbenchProtectedPath}); }
          catch { request.signal.throwIfAborted(); return; }
        }
        return files;
      };
      const before = await snapshot(true);
      const outcome = await runRecipe(request, workspace, command);
      if (!before || request.signal.aborted || outcome.evidence.some(entry => entry.timedOut || entry.cancelled)) return outcome;
      const after = await snapshot().catch(error => {
        if (outcome.ok) throw error;
        request.signal.throwIfAborted();
        return undefined;
      });
      if (!after) return outcome;
      const observed = compareFileSnapshots(before, after);
      if (op.captureOutputs && observed.length > 256 && outcome.ok)
        throw new Error('La ricetta ha modificato più di 256 file. Ispeziona il workspace prima di proseguire.');
      const fileChanges = observed.slice(0, 256);
      const commandReceipt = outcome.evidence[0]!;
      const patches = await observedPatches(workspace, previous.texts, fileChanges, {targetId:commandReceipt.targetId,
        workspace:commandReceipt.workspace,startedAt:commandReceipt.startedAt,finishedAt:commandReceipt.finishedAt});
      return { ...outcome, evidence:[...outcome.evidence, ...patches], changedFiles: fileChanges.map(change => change.path), data: { fileChanges,
        ...(observed.length > fileChanges.length ? { fileChangesTruncated: true } : {}) } };
    }
    return await runRecipe(request, workspace, command);
  }
  if (op.kind === 'deploy') {
    const deployment = request.target.deployments?.find(item => item.id === op.recipeId);
    if (!deployment) throw new Error('Deployment recipe is not configured.');
    return await deploy(request, workspace, deployment, startedAt);
  }
  throw new Error('Unsupported operation.');
}
interface HealthResult { ok: boolean; status?: number; output: string; artifactDigest?: string; }
function validateHealthVersion(deployment: DeploymentRecipe): void {
  const version = deployment.health.version;
  if (!version || Boolean(version.header) === Boolean(version.jsonField)) throw new Error('Deployment health requires exactly one artifact version header or JSON field. Upgrade the recipe before deploying.');
  if (version.header && !/^[a-zA-Z0-9-]{1,100}$/u.test(version.header)) throw new Error('Invalid deployment version header.');
  if (version.jsonField && (!/^[a-zA-Z0-9_.-]{1,200}$/u.test(version.jsonField) || version.jsonField.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part)))) throw new Error('Invalid deployment version JSON field.');
}
async function checkHealth(request: ExecutionRequest, deployment: DeploymentRecipe, expectedArtifactDigest?: string, once = false): Promise<HealthResult> {
  const health = deployment.health, url = new URL(health.url);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error('Invalid operator-configured health URL.');
  const attempts = once ? 1 : Math.max(1, Math.min(10, health.attempts ?? 3)); let status: number | undefined, detail = '', artifactDigest: string | undefined;
  for (let i = 0; i < attempts; i++) {
    request.signal.throwIfAborted();
    artifactDigest = undefined;
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([request.signal, AbortSignal.timeout(Math.max(100, Math.min(30_000, health.timeoutMs ?? 5000)))]) });
      status = response.status; let text = '';
      if (response.body && (health.expectedText || health.version?.jsonField)) {
        const reader = response.body.getReader(), decoder = new TextDecoder(); let bytes = 0;
        try { while (true) { const part = await reader.read(); if (part.done) break; bytes += part.value.byteLength; if (bytes > 1_000_000) throw new Error('Health response too large.'); text += decoder.decode(part.value, { stream: true }); } text += decoder.decode(); }
        finally { await reader.cancel().catch(() => {}); }
      } else await response.body?.cancel();
      let reported: unknown = health.version?.header ? response.headers.get(health.version.header) : undefined;
      if (health.version?.jsonField) {
        let value: unknown = JSON.parse(text);
        for (const key of health.version.jsonField.split('.')) value = value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key) ? (value as Record<string, unknown>)[key] : undefined;
        reported = value;
      }
      artifactDigest = typeof reported === 'string' && /^[a-f0-9]{64}$/u.test(reported) ? reported : undefined;
      const matchesText = !health.expectedText || text.includes(health.expectedText);
      const matchesVersion = Boolean(artifactDigest) && (!expectedArtifactDigest || artifactDigest === expectedArtifactDigest);
      if (status === (health.expectedStatus ?? 200) && matchesText && matchesVersion) return { ok: true, status, artifactDigest, output: `Health verified: HTTP ${status}; artifact SHA256 ${artifactDigest}.` };
      detail = `Health mismatch: HTTP ${status}${!matchesText ? ', expected text absent' : ''}${!matchesVersion ? ', artifact identity absent or different' : ''}.`;
    } catch (error) { request.signal.throwIfAborted(); detail = `Health check failed: ${error instanceof Error ? error.message : 'request error'}`; }
    if (i + 1 < attempts) await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(done, 300);
      function done() { request.signal.removeEventListener('abort', abort); resolve(); }
      function abort() { clearTimeout(timer); request.signal.removeEventListener('abort', abort); reject(request.signal.reason); }
      request.signal.addEventListener('abort', abort, { once: true }); if (request.signal.aborted) abort();
    });
  }
  return { ok: false, status, output: detail, artifactDigest };
}

async function releaseStep(request: ExecutionRequest, workspace: Workspace, _deployment: DeploymentRecipe, phase: 'deploy' | 'rollback', recipeId: string, index: number, environment: Record<string, string>): Promise<ExecutionResult> {
  const step: ExecutionStepReceipt = { id: `${phase}:${index}:${recipeId}`, phase, recipeId, state: 'running', startedAt: new Date().toISOString() };
  await request.assertWritable?.();
  await request.recordStep?.(step); // Durable intent must precede any external side effect.
  try {
    const result = await runRecipe(request, workspace, recipe(request, recipeId), environment);
    for (const evidence of result.evidence) { evidence.stepId = step.id; evidence.operationId = request.operationId; evidence.artifactDigest = environment.YED1Z_ARTIFACT_DIGEST; }
    step.state = result.evidence.some(item => item.cancelled || item.timedOut) ? 'uncertain' : result.ok ? 'succeeded' : 'failed';
    step.finishedAt = new Date().toISOString(); step.evidence = result.evidence;
    await request.recordStep?.(step);
    return result;
  } catch (error) {
    step.state = 'uncertain'; step.finishedAt = new Date().toISOString();
    await request.recordStep?.(step);
    throw Object.assign(new Error(`Release step ${step.id} has an uncertain outcome: ${error instanceof Error ? error.message : 'execution error'}`), { code: 'EXECUTION_UNCERTAIN' });
  }
}

async function deploy(request: ExecutionRequest, workspace: Workspace, deployment: DeploymentRecipe, startedAt: string): Promise<ExecutionResult> {
  if (!deployment.verify.length || !deployment.steps.length) throw new Error('A deployment requires verification and deployment steps.');
  if (deployment.artifact?.mode !== 'snapshot') throw new Error('Deployment recipe must select artifact.mode="snapshot" and consume the approved artifact from its working directory.');
  validateHealthVersion(deployment);
  const operation = request.operation.kind === 'deploy' ? request.operation : undefined;
  if (operation?.expectedWorkspaceDigest && !operation.expectedArtifactDigest) throw new Error('The old verification receipt has no artifact identity. Reverify with the RC2 runner before deploying.');
  if (operation?.expectedArtifactDigest && !/^[a-f0-9]{64}$/u.test(operation.expectedArtifactDigest)) throw new Error('Invalid approved artifact digest.');
  for (const id of deployment.verify) if (!recipe(request, id).verification) throw new Error('Deployment verification recipes must be explicitly marked verification.');
  for (const id of [...deployment.steps, ...deployment.rollback ?? []]) recipe(request, id);
  const evidence: ExecutionEvidence[] = [], output: string[] = [];
  // Refuse drift before a build could overwrite evidence of that drift.
  const before = await revision(workspace);
  if (operation?.expectedWorkspaceDigest && before.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && before.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: 'Source or compiled artifact changed after verification. Reverify the candidate before releasing.', evidence };
  }
  for (const id of deployment.verify) {
    const verified = await runRecipe(request, workspace, recipe(request, id)); evidence.push(...verified.evidence); output.push(`[verify ${id}]\n${verified.output}`);
    if (!verified.ok) return { ok: false, output: output.join('\n'), evidence };
  }
  const source = await revision(workspace);
  if (operation?.expectedWorkspaceDigest && source.digest !== operation.expectedWorkspaceDigest || operation?.expectedArtifactDigest && source.artifactDigest !== operation.expectedArtifactDigest) {
    return { ok: false, output: 'Verification rebuilt a different source or artifact. A new verification receipt and approval are required.', evidence };
  }
  const staged = await stageArtifact(workspace.root, request.signal);
  let effectDispatched = false;
  try {
    if (staged.manifest.digest !== source.artifactDigest) return { ok: false, output: 'Artifact changed while staging. No deployment step ran.', evidence };
    const previous = await checkHealth(request, deployment, undefined, true);
    const previousArtifactDigest = previous.ok ? previous.artifactDigest : undefined;
    const detail = `Target: ${request.target.id}\nWorkspace: ${request.workspace ?? '.'}\nRelease: ${deployment.label}\nSource SHA256: ${source.digest}\nArtifact SHA256: ${staged.manifest.digest}\nFiles: ${staged.manifest.entries.filter(entry => entry.kind === 'file').length}; bytes: ${staged.manifest.bytes}\nPrevious running artifact: ${previousArtifactDigest ?? 'not attested'}\nVerification passed: ${deployment.verify.join(', ')}\nSteps: ${deployment.steps.map(id => JSON.stringify(recipe(request, id).argv)).join('\n')}\nHealth: ${deployment.health.url}\nRollback on failure: ${(deployment.rollback ?? []).join(', ') || 'not configured'}\nDeployment commands consume the frozen artifact snapshot, not the mutable checkout.`;
    if (!await approval(request, 'deployment', `Deploy ${deployment.label}`, detail)) return { ...denied(), evidence };
    const current = await revision(workspace);
    if (current.digest !== source.digest || current.artifactDigest !== staged.manifest.digest) return { ok: false, output: 'Source or compiled artifact changed during release approval. No deployment step ran.', evidence };
    const environment = {
      YED1Z_ARTIFACT_ROOT: staged.root, YED1Z_ARTIFACT_DIGEST: staged.manifest.digest,
      YED1Z_ARTIFACT_MANIFEST: staged.manifestPath, YED1Z_PREVIOUS_ARTIFACT_DIGEST: previousArtifactDigest ?? '',
    };
    const frozen = new Workspace(staged.root, request.signal);
    let ok = true, health: HealthResult | undefined, rollbackHealth: HealthResult | undefined;
    let rollback: ExecutionEvidence['rollback'] = 'not-needed';
    for (const [index, id] of deployment.steps.entries()) {
      // Detect a misbehaving trusted recipe before admitting another step. The
      // frozen cwd isolates this input from all normal workspace writers.
      if ((await artifactManifest(staged.root, request.signal)).digest !== staged.manifest.digest) throw Object.assign(new Error('A deployment recipe modified its immutable artifact input.'), { code: 'EXECUTION_UNCERTAIN' });
      effectDispatched = true;
      const step = await releaseStep(request, frozen, deployment, 'deploy', id, index, environment);
      evidence.push(...step.evidence); output.push(`[deploy ${id}]\n${step.output}`);
      if (step.evidence.some(item => item.cancelled || item.timedOut)) return { ok: false, output: output.join('\n') + '\nRelease interrupted; reconcile termination before rollback or retry.', evidence };
      if (!step.ok) { ok = false; break; }
    }
    if ((await artifactManifest(staged.root, request.signal)).digest !== staged.manifest.digest) throw Object.assign(new Error('A deployment recipe modified its immutable artifact input.'), { code: 'EXECUTION_UNCERTAIN' });
    if (ok) { health = await checkHealth(request, deployment, staged.manifest.digest); ok = health.ok; output.push(health.output); }
    if (!ok) {
      rollback = deployment.rollback?.length ? 'unverified' : 'not-configured';
      const cleanupSignal = AbortSignal.timeout(90_000), cleanup = { ...request, signal: cleanupSignal };
      let stepsOk = true;
      for (const [index, id] of (deployment.rollback ?? []).entries()) {
        const step = await releaseStep(cleanup, new Workspace(staged.root, cleanupSignal), deployment, 'rollback', id, index, environment);
        evidence.push(...step.evidence); output.push(`[rollback ${id}]\n${step.output}`);
        if (!step.ok) stepsOk = false;
        if (step.evidence.some(item => item.cancelled || item.timedOut)) break;
      }
      if (deployment.rollback?.length && stepsOk) {
        if (previousArtifactDigest) {
          rollbackHealth = await checkHealth(cleanup, deployment, previousArtifactDigest);
          output.push(`[rollback health]\n${rollbackHealth.output}`);
          rollback = rollbackHealth.ok ? 'succeeded' : 'failed';
        } else output.push('Rollback commands completed, but the previous artifact identity was unknown; restoration is not attested.');
      } else if (deployment.rollback?.length) rollback = 'failed';
    }
    evidence.push({ kind: 'deployment', targetId: request.target.id, workspace: request.workspace ?? '.', recipeId: deployment.id, startedAt, finishedAt: new Date().toISOString(), healthStatus: health?.status, healthUrl: deployment.health.url, rollback, cancelled: request.signal.aborted,
      artifactDigest: staged.manifest.digest, sourceDigest: source.digest, healthArtifactDigest: health?.artifactDigest, previousArtifactDigest, rollbackArtifactDigest: rollbackHealth?.artifactDigest, operationId: request.operationId });
    return { ok, output: output.join('\n').slice(-96_000), evidence, data: { artifact: staged.manifest, source, previousArtifactDigest } };
  } catch (error) {
    if (effectDispatched) throw Object.assign(new Error(`Deployment outcome requires reconciliation: ${error instanceof Error ? error.message : 'interrupted'}`), { code: 'EXECUTION_UNCERTAIN' });
    throw error;
  } finally { await staged.dispose(); }
}
