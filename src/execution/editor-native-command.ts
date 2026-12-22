import { processTimeout } from './process-limit.ts';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, realpath } from 'node:fs/promises';
import { hostname, homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { terminalReceipt, visibleToolText } from '../shared/turn-trace.ts';
import { AppError, assert } from '../util.ts';
import { unavailableExecutable, validateProposedProcess } from './controlled-command.ts';
import { compareFileSnapshots, observedPatches, previousTextSnapshot } from './file-changes.ts';
import { projectGit } from './project-git.ts';
import { cleanEnvironment, type ProcessResult } from './process.ts';
import type { ExecutionRequest, ExecutionResult } from './types.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-fs.ts';
import { sha256, Workspace, workspaceDigest, workspaceRoot } from './workspace.ts';

const windows = process.platform === 'win32';
const system32 = () => path.join(process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows', 'System32');
const searchPath = () => process.env.PATH ?? (windows ? process.env.Path : undefined) ?? '';

async function executableFile(candidate: string): Promise<string | undefined> {
    if (!path.isAbsolute(candidate) || windows && !/^[a-z]:\\.*\.exe$/iu.test(candidate)) return;
    try {
        const file = await realpath(candidate);
        if (!(await lstat(file)).isFile() || windows && !/^[a-z]:\\.*\.exe$/iu.test(file)) return;
        await access(file, constants.X_OK);
        return file;
    } catch { return; }
}

/** Discover from the extension host, never from a webview, workspace setting or the model's PATH. */
export async function editorNativeShell(): Promise<string | undefined> {
    if (windows) {
        const pwsh = path.join(process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files','PowerShell','7','pwsh.exe');
        return await executableFile(pwsh) ?? executableFile(path.join(system32(),'WindowsPowerShell','v1.0','powershell.exe'));
    }
    if (process.platform === 'darwin') return executableFile('/bin/zsh');
    if (process.platform === 'linux') return executableFile('/bin/bash');
}

async function resolveExecutable(name: string, cwd: string, shell: string): Promise<string | undefined> {
    const binary = windows && !/\.exe$/iu.test(name) ? name+'.exe' : name;
    if (windows && /^[a-z]:[^\\/]|^\\\\|\.cmd$|\.bat$/iu.test(name)) {
        throw new AppError(400,'COMMAND_EXECUTABLE','Usa un eseguibile locale. Per gli script specifica PowerShell e i suoi argomenti.');
    }
    const explicit = path.isAbsolute(binary) || binary.includes('/') || windows && binary.includes('\\');
    const candidates = explicit ? [path.resolve(cwd,binary)] :
        searchPath().split(path.delimiter).filter(path.isAbsolute).map(folder => path.join(folder,binary));
    if (!explicit) {
        if (binary.toLowerCase() === path.basename(shell).toLowerCase()) candidates.unshift(shell);
        if (windows && binary.toLowerCase() === 'powershell.exe')
            candidates.unshift(path.join(system32(),'WindowsPowerShell','v1.0','powershell.exe'));
    }
    for (const candidate of candidates) {
        const file = await executableFile(candidate);
        if (file) return file;
    }
}

/** Only the OS can establish that the group is gone. A successful signal or
 * the leader's exit alone says nothing about a worker still in the group. */
async function stopGroup(pid:number):Promise<boolean> {
    try {
        process.kill(-pid,'SIGTERM');
        for (let attempt=1;attempt<=60;attempt++) {
            await delay(25);
            process.kill(-pid,attempt===20?'SIGKILL':0);
        }
    } catch (error) { return (error as NodeJS.ErrnoException).code==='ESRCH'; }
    return false;
}

/** Report process termination independently of any side effects that may have
 * occurred before interruption. Always retain a bounded partial receipt. */
async function runNativeProcess(argv:string[], cwd:string, timeoutMs:number, signal:AbortSignal):Promise<ProcessResult & {nativeStopConfirmed?:boolean}> {
    const env = cleanEnvironment();
    const taskkill = windows ? await executableFile(path.join(system32(),'taskkill.exe')) : undefined;
    if (windows) {
        assert(taskkill,409,'COMMAND_EXECUTABLE','Impossibile verificare il controllo dei processi di Windows.');
        env.PATH = searchPath();
        env.SystemRoot = path.dirname(system32());
        for (const key of ['USERPROFILE','USERNAME','APPDATA','LOCALAPPDATA','ProgramFiles','ProgramFiles(x86)','ProgramData','TEMP','TMP','WINDIR']) {
            if (process.env[key]) env[key] = process.env[key];
        }
    }
    signal.throwIfAborted();
    const startedAt = new Date().toISOString();
    const child = spawn(argv[0],argv.slice(1),{cwd,env,shell:false,detached:!windows,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const hash = createHash('sha256');
    let output = Buffer.alloc(0), bytes = 0;
    const append = (chunk:Buffer) => {
        bytes += chunk.length;
        hash.update(chunk);
        output = Buffer.concat([output,chunk]).subarray(-96_000);
    };
    child.stdout.on('data',append);
    child.stderr.on('data',append);
    const closed = new Promise<'closed'>((resolve,reject)=>{
        child.once('error',reject);
        child.once('close',()=>resolve('closed'));
    });
    let interrupt!: (reason:'timeout'|'cancel')=>void;
    const interruption = new Promise<'timeout'|'cancel'>(resolve=>{ interrupt=resolve; });
    const cancel = () => interrupt('cancel');
    const timer = setTimeout(()=>interrupt('timeout'),timeoutMs);
    signal.addEventListener('abort',cancel,{once:true});
    if (signal.aborted) cancel();
    const outcome = await Promise.race([closed,interruption]).finally(()=>{
        clearTimeout(timer);
        signal.removeEventListener('abort',cancel);
    });
    const timedOut=outcome==='timeout', cancelled=outcome==='cancel';
    let nativeStopConfirmed: boolean | undefined;
    if (timedOut || cancelled) {
        // A child can exit while a descendant retains an output handle. Never
        // target an already exited leader's PID, which may have been reused.
        const pid=child.pid;
        let stopped=false;
        if (pid && child.exitCode===null && child.signalCode===null) {
            stopped = taskkill ? await new Promise<boolean>(resolve=>{
                execFile(taskkill,['/PID',String(pid),'/T','/F'],{cwd:path.dirname(taskkill),env,windowsHide:true,timeout:5000},
                    error=>resolve(!error));
            }) : await stopGroup(pid);
            if (!stopped && child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');
        }
        // Drain output already written, but bound the wait for inherited pipes.
        const drained = await Promise.race([closed.catch(()=>false),delay(1000,false,{ref:false})]);
        nativeStopConfirmed=stopped && drained==='closed' && (child.exitCode!==null || child.signalCode!==null);
        if (!drained) {
            child.stdout.destroy();
            child.stderr.destroy();
            child.unref();
        }
    }
    const exitCode=child.exitCode;
    return {ok:exitCode===0 && !timedOut && !cancelled,output:output.toString('utf8'),exitCode,signal:child.signalCode,
        timedOut,cancelled,...(nativeStopConfirmed===undefined?{}:{nativeStopConfirmed}),
        truncated:bytes>output.length || timedOut || cancelled,outputSha256:hash.digest('hex'),startedAt,finishedAt:new Date().toISOString()};
}

async function binaryIdentity(file:string):Promise<string> {
    const entry = await lstat(file);
    return sha256(JSON.stringify([file,entry.dev,entry.ino,entry.size,entry.ctimeMs,entry.mtimeMs]));
}

/** A trusted editor session only. The coordinator authorizes the exact proposal
 * and its journal owns at-most-once dispatch. This is intentionally not an OS sandbox. */
export async function executeEditorNativeCommand(request:ExecutionRequest, shell:string,
    guard?:(executable:string)=>Promise<void>):Promise<ExecutionResult> {
    const {operation:op,operationId,target,signal,workspace:relative='.'} = request;
    assert(op.kind==='process' && typeof operationId==='string' && operationId.trim() && target.kind==='local' && target.id.startsWith('editor:') && request.assertWritable,
        403,'EDITOR_JOB','Comando privo di una sessione e di un’operazione autorizzabili.');
    validateProposedProcess(op);
    const args = [...op.args], timeoutMs = processTimeout(op);
    assert(![op.executable,...args,op.cwd??''].some(text=>/[\u202a-\u202e\u2066-\u2069]/u.test(text)),
        400,'COMMAND_ARGUMENTS','Rimuovi i controlli invisibili della direzione del testo dal comando.');
    const directory = windows ? op.cwd?.replaceAll('\\','/') : op.cwd;
    assert(!directory || !/[\x00-\x1f\x7f:]/u.test(directory) && !workbenchProtectedPath(directory),
        403,'COMMAND_DIRECTORY','Seleziona una cartella di lavoro valida.');
    const gitDirectory = /^git(?:\.exe)?$/iu.test(op.executable) ? projectGit(args)?.directory : undefined;
    const inspect = async () => {
        signal.throwIfAborted();
        await request.assertWritable!();
        assert(shell && shell===await editorNativeShell(),409,'EDITOR_SHELL','La shell disponibile sul PC è cambiata. Ricollega VS Code.');
        const root = await workspaceRoot(target.workspaceRoot,relative);
        assert(!workbenchProtectedPath(root) && (!target.workspaceSubdirectoriesOnly || root!==await realpath(target.workspaceRoot)),
            403,'WORKSPACE_SCOPE','Scegli una cartella di lavoro sul PC.');
        const cwd = await new Workspace(root,signal).resolve(directory ?? '.');
        const folder = await lstat(cwd);
        assert(folder.isDirectory() && await realpath(cwd)===cwd && await realpath(root)===root,
            409,'COMMAND_DIRECTORY','La directory di lavoro non è valida.');
        const file = await resolveExecutable(op.executable,cwd,shell);
        signal.throwIfAborted();
        if (!file) return;
        // Git changes directory internally. Keep its exact argv, but authorize
        // a nested checkout only if it can be bound and rechecked like cwd.
        let gitIdentity: string | undefined;
        if (gitDirectory && /^git(?:\.exe)?$/iu.test(path.basename(file))) {
            try {
                const child = await new Workspace(cwd,signal).resolve(windows ? gitDirectory.replaceAll('\\','/') : gitDirectory);
                const stat = await lstat(child);
                if (stat.isDirectory() && await realpath(child)===child) gitIdentity=directoryIdentity(stat);
            } catch { signal.throwIfAborted(); } // Without a proof the command still needs explicit consent.
        }
        const identity = sha256(JSON.stringify([directoryIdentity(await lstat(root)),directoryIdentity(folder),
            await binaryIdentity(shell),await binaryIdentity(file),searchPath(),...(gitIdentity ? [gitIdentity] : [])]));
        return {root,cwd,file,identity,gitIdentity};
    };
    const plan = await inspect();
    if (!plan) return unavailableExecutable();
    const {root,cwd,file} = plan;
    await guard?.(file);
    // Both Windows PowerShell and pwsh can inherit an OEM code page when
    // launched without a console. Keep the original script in the preview
    // and include the actual UTF-8 setup in the approved argument vector.
    const scriptFlag = args.findIndex(arg=>/^-(?:Command|c)$/iu.test(arg));
    const script = scriptFlag>=0 && scriptFlag===args.length-2 ? args[scriptFlag+1] : undefined;
    if (windows && script && /^(?:pwsh|powershell)\.exe$/iu.test(path.basename(file)) &&
        !/^\s*(?:using\s|param\s*\(|#requires|\[CmdletBinding)/iu.test(script)) {
        args[scriptFlag+1] = '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); '+script;
    }
    const argv = [file,...args];
    assert(!windows || JSON.stringify(argv).length<32000,400,'COMMAND_ARGUMENTS','La riga di comando supera il limite di Windows.');
    // Display the actual script once, with its line breaks. Keep argument
    // boundaries in the digest even when the presentation is identical.
    const readable = script && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/u.test(script);
    const flags = readable ? args.slice(0,-1) : args;
    const platform = windows ? 'Windows' : process.platform==='darwin' ? 'macOS' : 'Linux';
    const detail = [
        'Cartella di avvio    '+cwd,
        ...(cwd===root?[]:['Cartella della chat    '+root]),
        'Programma    '+file,
        hostname()+' · '+platform+' '+process.arch+' · Tempo massimo '+timeoutMs/1000+' s',
        '',
        'Il comando parte nella cartella indicata, senza isolamento. Può usare la rete e accedere anche ai file esterni consentiti al tuo utente.',
        ...(flags.length ? ['','Argomenti',...flags.map((arg,i)=>
            (i+1)+')  '+(!arg || /[\x00-\x1f\x7f]|^\s|\s$/u.test(arg) ? JSON.stringify(arg) : arg))] : []),
        ...(readable ? ['','Script',args[args.length-1]] : [])
    ].join('\n');
    const approved = await request.approve({kind:'command',requiresExplicitApproval:true,title:'Esegui sul PC · '+path.basename(file),
        ...(plan.gitIdentity && {verifiedGitDirectory:true}),
        detail,targetId:target.id,workspace:relative,digest:sha256(JSON.stringify([target.id,operationId,relative,plan.identity,argv,detail]))});
    if (!approved) return {ok:false,denied:true,output:'Comando rifiutato. Comando proposto non eseguito. Non riproporre l’effetto con altri strumenti.',evidence:[]};

    const previous = previousTextSnapshot();
    const snapshot = async (before=false) => {
        // Never crawl an entire user profile to produce optional file diffs.
        if (!op.observeChanges) return;
        const files = new Map<string,string>();
        try {
            if (root===await realpath(homedir())) return;
            await workspaceDigest(new Workspace(root,AbortSignal.any([signal,AbortSignal.timeout(1500)])),files,
                {...(before?previous:{}),exclude:workbenchProtectedPath});
            return files;
        } catch { signal.throwIfAborted(); return; }
    };
    const recheck = async () => {
        const current = await inspect();
        assert(current && current.identity===plan.identity && current.root===root && current.cwd===cwd && current.file===file,
            409,'WORKSPACE_CHANGED','La destinazione o l’eseguibile è cambiato dopo l’approvazione.');
        signal.throwIfAborted();
    };
    await recheck();
    const before = await snapshot(true);
    if (op.observeChanges) await recheck();
    const observed = await runNativeProcess(argv,cwd,timeoutMs,signal);
    const {output:raw,...receipt} = observed;
    const output = visibleToolText(raw).slice(-96_000);
    const terminal = terminalReceipt(argv,cwd,output,observed.truncated,observed.exitCode);
    const evidence = {...receipt,kind:'process',targetId:target.id,workspace:relative,terminal,operationId};
    const result:ExecutionResult = {ok:observed.ok,output,exitCode:observed.exitCode,evidence:[evidence],
        data:{native:true,fileChangesUnavailable:true}};
    if (!before || observed.cancelled || observed.nativeStopConfirmed===false) return result;
    await recheck();
    const after = await snapshot();
    if (after) {
        const all = compareFileSnapshots(before,after),fileChanges = all.slice(0,256);
        result.changedFiles = fileChanges.map(change=>change.path);
        result.data = {native:true,fileChanges,...(all.length>256?{fileChangesTruncated:true}:{})};
        result.evidence.push(...await observedPatches(new Workspace(root,signal),previous.texts,fileChanges,
            {targetId:evidence.targetId,workspace:relative,startedAt:evidence.startedAt,finishedAt:evidence.finishedAt}));
    }
    return result;
}
