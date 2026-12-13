import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, realpath } from 'node:fs/promises';
import { hostname, homedir } from 'node:os';
import path from 'node:path';
import { terminalReceipt, visibleToolText } from '../shared/turn-trace.ts';
import { AppError, assert } from '../util.ts';
import { validateProposedProcess } from './controlled-command.ts';
import { compareFileSnapshots, observedPatches, previousTextSnapshot } from './file-changes.ts';
import { cleanEnvironment, runProcess, type ProcessResult } from './process.ts';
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

async function resolveExecutable(name: string, cwd: string, shell: string): Promise<string> {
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
    throw new AppError(409,'COMMAND_EXECUTABLE','Eseguibile non trovato sul computer che ospita VS Code. Per un comando interno usa la shell indicata.');
}

/** Node's child.kill() only signals the parent on Windows. Await taskkill /T before
 * settling the receipt. The approved program is launched directly with literal argv. */
async function runWindows(argv:string[], cwd:string, timeoutMs:number, signal:AbortSignal):Promise<ProcessResult> {
    const kill = await executableFile(path.join(system32(),'taskkill.exe'));
    assert(kill,409,'COMMAND_EXECUTABLE','Impossibile verificare il controllo dei processi di Windows.');
    const env = cleanEnvironment();
    env.PATH = searchPath();
    env.SystemRoot = path.dirname(system32());
    for (const key of ['USERPROFILE','USERNAME','APPDATA','LOCALAPPDATA','ProgramFiles','ProgramFiles(x86)','ProgramData','TEMP','TMP','WINDIR']) {
        if (process.env[key]) env[key] = process.env[key];
    }
    signal.throwIfAborted();
    return new Promise((resolve,reject) => {
        const startedAt = new Date().toISOString();
        const child = spawn(argv[0],argv.slice(1),{cwd,env,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
        const hash = createHash('sha256');
        let output = Buffer.alloc(0), bytes = 0, timedOut = false, cancelled = false;
        const append = (chunk:Buffer) => {
            bytes += chunk.length;
            hash.update(chunk);
            output = Buffer.concat([output,chunk]).subarray(-96_000);
        };
        let stopping:Promise<void> | undefined, unconfirmed = false;
        const stop = () => {
            if (stopping || child.pid === undefined) return;
            stopping = new Promise(done => {
                execFile(kill,['/PID',String(child.pid),'/T','/F'],{cwd:path.dirname(kill),env,windowsHide:true,timeout:5000},error => {
                    if (error) {
                        unconfirmed = true;
                        child.kill('SIGKILL');
                    }
                    child.stdout.destroy();
                    child.stderr.destroy();
                    done();
                });
            });
        };
        const interrupt = () => { cancelled = true; stop(); };
        const timer = setTimeout(()=>{ timedOut = true; stop(); },timeoutMs);
        signal.addEventListener('abort',interrupt,{once:true});
        const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort',interrupt); };
        child.stdout.on('data',append);
        child.stderr.on('data',append);
        child.once('error',error => { cleanup(); reject(error); });
        child.once('close',async (exitCode,term) => {
            cleanup();
            await stopping;
            if (unconfirmed) {
                reject(new Error('Arresto dei processi non confermato da Windows. Verifica lo stato sul PC prima di riprovare.'));
                return;
            }
            resolve({ok:exitCode===0 && !timedOut && !cancelled, output:output.toString('utf8'),exitCode,signal:term,
                timedOut,cancelled,truncated:bytes>output.length,outputSha256:hash.digest('hex'),startedAt,finishedAt:new Date().toISOString()});
        });
        if (signal.aborted) interrupt();
    });
}

async function binaryIdentity(file:string):Promise<string> {
    const entry = await lstat(file);
    return sha256(JSON.stringify([file,entry.dev,entry.ino,entry.size,entry.ctimeMs,entry.mtimeMs]));
}

/** A trusted editor session only. The coordinator authorizes the exact proposal
 * and its journal owns at-most-once dispatch. This is intentionally not an OS sandbox. */
export async function executeEditorNativeCommand(request:ExecutionRequest, shell:string):Promise<ExecutionResult> {
    const {operation:op,operationId,target,signal,workspace:relative='.'} = request;
    assert(op.kind==='process' && typeof operationId==='string' && operationId.trim() && target.kind==='local' && target.id.startsWith('editor:') && request.assertWritable,
        403,'EDITOR_JOB','Comando privo di una sessione e di un’operazione autorizzabili.');
    validateProposedProcess(op);
    const args = [...op.args], timeoutMs = op.timeoutMs ?? 90_000;
    assert(![op.executable,...args,op.cwd??''].some(text=>/[\u202a-\u202e\u2066-\u2069]/u.test(text)),
        400,'COMMAND_ARGUMENTS','Rimuovi i controlli invisibili della direzione del testo dal comando.');
    const directory = windows ? op.cwd?.replaceAll('\\','/') : op.cwd;
    assert(!directory || !/[\x00-\x1f\x7f:]/u.test(directory) && !workbenchProtectedPath(directory),
        403,'COMMAND_DIRECTORY','Seleziona una cartella di lavoro valida.');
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
        const identity = sha256(JSON.stringify([directoryIdentity(await lstat(root)),directoryIdentity(folder),
            await binaryIdentity(shell),await binaryIdentity(file),searchPath()]));
        return {root,cwd,file,identity};
    };
    const plan = await inspect();
    const {root,cwd,file} = plan;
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
    const readable = script && !/[\x00-\x08\x0b-\x1f\x7f]/u.test(script);
    const detail = [
        'Comando nativo sul PC, senza isolamento. Può accedere alla rete e ai file consentiti al tuo utente, anche fuori dalla cartella.',
        'Computer: '+hostname()+' ('+process.platform+', '+process.arch+')',
        'Cartella della chat: '+root,...(cwd===root?[]:['Directory di avvio: '+cwd]),'Eseguibile: '+file,
        ...(readable ? ['Script',script] : []),
        'Argomenti: '+JSON.stringify(args),'Tempo massimo: '+timeoutMs/1000+' s'
    ].join('\n');
    const approved = await request.approve({kind:'command',requiresExplicitApproval:true,title:'Esegui sul PC · '+path.basename(file),
        detail,targetId:target.id,workspace:relative,digest:sha256(JSON.stringify([target.id,operationId,relative,plan.identity,detail]))});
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
        assert(current.identity===plan.identity && current.root===root && current.cwd===cwd && current.file===file,
            409,'WORKSPACE_CHANGED','La destinazione o l’eseguibile è cambiato dopo l’approvazione.');
        signal.throwIfAborted();
    };
    await recheck();
    const before = await snapshot(true);
    if (op.observeChanges) await recheck();
    const observed = windows ? await runWindows(argv,cwd,timeoutMs,signal) : await runProcess(argv,{cwd,signal,timeoutMs});
    const {output:raw,...receipt} = observed;
    const output = visibleToolText(raw).slice(-96_000);
    const terminal = terminalReceipt(argv,cwd,output,observed.truncated,observed.exitCode);
    const evidence = {...receipt,kind:'process',targetId:target.id,workspace:relative,terminal,operationId};
    const result:ExecutionResult = {ok:observed.ok,output,exitCode:observed.exitCode,evidence:[evidence],
        data:{native:true,fileChangesUnavailable:true}};
    if (!before || observed.cancelled || observed.timedOut) return result;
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
