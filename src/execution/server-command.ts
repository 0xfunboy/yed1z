import path from 'node:path';
import { constants } from 'node:fs';
import { access, lstat, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { assert } from '../util.ts';
import { redactSensitiveText, terminalReceipt } from '../shared/turn-trace.ts';
import { validateProposedProcess, unavailableExecutable } from './controlled-command.ts';
import { machineFingerprint, directoryIdentity } from './workbench-fs.ts';
import { projectGit } from './project-git.ts';
import { processTimeout } from './process-limit.ts';
import { runProcess } from './process.ts';
import { stopProcessScope } from './process-resources.ts';
import type { ExecutionRequest, ExecutionTarget, ExecutionResult, Operation } from './types.ts';
import { sha256, type Workspace } from './workspace.ts';

type Process = Extract<Operation,{kind:'process'}>;
type Binding = NonNullable<Process['serverExecution']>;
export const serverCapability='admin-server-process-v1';
// Only the coordinator's temporary copy can carry this authorization. Neither
// a configured target nor a model-supplied argument can opt into this path.
const turns=new WeakMap<ExecutionTarget,Binding>();
export function bindServerCommand(target:ExecutionTarget,folder:Omit<Binding,'mode'>):void {
    turns.set(target,{mode:'native-v1',path:folder.path,directoryIdentity:folder.directoryIdentity,machineIdentity:folder.machineIdentity});
}
export function serverCommandBinding(target:ExecutionTarget) {return turns.get(target);}
export function supportsServerCommand():boolean {
    return process.platform==='linux' && (process.getuid?.()??0)>0 && process.getuid?.()===process.geteuid?.();
}
export function serverCommandDigest(request:ExecutionRequest,op:Process):string {
    const binding=op.serverExecution!;
    return sha256(JSON.stringify([serverCapability,request.operationId,request.target.id,request.workspace??'.',
        binding.mode,binding.machineIdentity,binding.directoryIdentity,binding.path,op.executable,op.args,op.cwd??'.',processTimeout(op)]));
}
async function resolveCommand(name:string,cwd:string) {
    const choices=name.includes('/') ? [path.resolve(cwd,name)] : (process.env.PATH??'/usr/local/bin:/usr/bin:/bin')
        .split(path.delimiter).filter(path.isAbsolute).map(folder=>path.join(folder,name));
    for (const candidate of choices) {
        try {
            const file=await realpath(candidate);
            if (!(await lstat(file)).isFile())continue;
            await access(file,constants.X_OK);
            return {file,candidate}; // Preserve argv[0] for multicall programs.
        } catch { /* Continue the host PATH. */ }
    }
}
async function identity(file:string) {
    const st=await lstat(file);
    return sha256(JSON.stringify([st.dev,st.ino,st.size,st.ctimeMs,st.mtimeMs]));
}

/** Best-effort defence against accidental disclosure in terminal output.
 * The explicitly trusted OS user can read private files. Do not copy their
 * contents into model history or into an automatic file snapshot. */
export function cleanServerOutput(value:string):string {
    return redactSensitiveText(value
        .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,'[redacted]')
        .replace(/^([ \t]*(?:export[ \t]+)?(?:[\w.-]*(?:token|password|passwd|secret|private[_-]?key|api[_-]?key|auth|credentials?|database_url)[\w.-]*|\/\/[^\n]*:_authToken|authorization)[ \t]*[:=]).*$/gimu,'$1[redacted]'));
}

export async function executeServerCommand(request:ExecutionRequest,workspace:Workspace,op:Process):Promise<ExecutionResult> {
    validateProposedProcess(op);
    const binding=op.serverExecution,root=workspace.root,relative=op.cwd??'.';
    assert(request.target.kind==='local' && supportsServerCommand() && request.operationId && request.assertWritable &&
        binding?.mode==='native-v1' && binding.path===root && binding.machineIdentity===await machineFingerprint(),
        403,'SERVER_COMMAND_SCOPE','Terminale non disponibile per questa macchina o cartella.');
    assert(relative && !path.isAbsolute(relative) && !relative.split('/').includes('..') && !/[\x00-\x1f\x7f]/u.test(relative),
        400,'COMMAND_DIRECTORY','Usa una cartella di lavoro relativa alla chat.');
    const cwd=path.resolve(root,relative);
    const journal=request.target.runnerStateDirectory;
    if(journal)assert(cwd!==journal && !cwd.startsWith(journal+'/'),403,'RUNNER_STATE_PROTECTED','La cartella del registro è riservata.');
    const directory=await lstat(cwd);
    assert(directory.isDirectory() && await realpath(cwd)===cwd,409,'COMMAND_DIRECTORY','Seleziona una cartella reale.');
    const cwdIdentity=directoryIdentity(directory);
    const resolved=await resolveCommand(op.executable,cwd);
    if (!resolved)return unavailableExecutable();
    const exeIdentity=await identity(resolved.file),timeoutMs=processTimeout(op);
    const git=path.basename(op.executable)==='git' && projectGit(op.args);
    const gitRoot=git && git.directory ? path.resolve(cwd,git.directory) : undefined;
    const gitId=gitRoot && await realpath(gitRoot)===gitRoot ? directoryIdentity(await lstat(gitRoot)) : undefined;
    const check=async()=>{
        request.signal.throwIfAborted();
        assert(await realpath(root)===root && directoryIdentity(await lstat(root))===binding.directoryIdentity &&
            await realpath(cwd)===cwd && directoryIdentity(await lstat(cwd))===cwdIdentity &&
            (!gitId || await realpath(gitRoot!)===gitRoot && directoryIdentity(await lstat(gitRoot!))===gitId) &&
            await realpath(resolved.candidate)===resolved.file && await identity(resolved.file)===exeIdentity,
            409,'WORKSPACE_CHANGED','La cartella o il programma è cambiato durante la preparazione.');
        await request.assertWritable!();
    };
    await check();
    const digest=serverCommandDigest(request,op);
    const detail=['Terminale diretto del server · permessi dell’utente di sistema',root,cwd,resolved.file,
        JSON.stringify(op.args),timeoutMs+' ms',binding.directoryIdentity,cwdIdentity,exeIdentity,gitId??'',digest].join('\n');
    if(!await request.approve({kind:'command',requiresExplicitApproval:true,title:'Esegui sul server · '+op.executable,
        detail,targetId:request.target.id,workspace:request.workspace??'.',digest:sha256(detail),serverCommandDigest:digest,...(gitId && {verifiedGitDirectory:true})}))
        return {ok:false,denied:true,output:'Comando sul server non autorizzato.',evidence:[]};

    // Keep the command in its own transient scope when a user manager exists.
    // No filesystem, PID or network namespace is substituted for the host.
    const scoped=await lstat('/run/user/'+process.getuid!()+'/bus').then(s=>s.isSocket(),()=>false) &&
        await access('/usr/bin/systemd-run',constants.X_OK).then(()=>true,()=>false);
    const unit='yed1z-command-'+randomUUID()+'.scope';
    const prefix=scoped ? ['/usr/bin/systemd-run','--user','--scope','--quiet','--expand-environment=no','--unit='+unit,
        '--property=RuntimeMaxSec='+(Math.ceil(timeoutMs/1000)+5),'--'] : [];
    await check();
    let observed,stopped=false;
    try {
        observed=await runProcess([...prefix,resolved.candidate,...op.args],{cwd,timeoutMs,signal:request.signal,
            userSystemd:true,passFiles:[],onProcess:request.recordProcess});
    } finally { if(scoped)stopped=await stopProcessScope(unit); }
    const output=cleanServerOutput(observed.output);
    const terminal=terminalReceipt([op.executable,...op.args],cwd,output,observed.truncated,observed.exitCode);
    const evidence={...observed,output:undefined,kind:'process',targetId:request.target.id,workspace:request.workspace??'.',
        operationId:request.operationId,terminal,...(stopped && (observed.timedOut || observed.cancelled) && {serverStopConfirmed:true})};
    return {ok:observed.ok,output,exitCode:observed.exitCode,evidence:[evidence],
        data:{serverExecution:binding.mode,fileChangesUnavailable:true,visibility:{hostProcessesVisible:true}}};
}
