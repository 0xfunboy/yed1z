import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, open, opendir, realpath, type FileHandle } from 'node:fs/promises';
import { runProcess } from './process.ts';
import { processResourceScope, stopProcessScope, PROCESS_RESOURCES } from './process-resources.ts';
import { Workspace, sha256, workspaceDigest } from './workspace.ts';
import { workbenchProtectedPath, directoryIdentity } from './workbench-fs.ts';
import { compareFileSnapshots, observedPatches, previousTextSnapshot } from './file-changes.ts';
import { terminalReceipt } from '../shared/turn-trace.ts';
import type { ExecutionRequest, ExecutionResult, Operation } from './types.ts';
import { AppError, assert } from '../util.ts';

export const COMMAND_SANDBOX = 'linux-bwrap-v1' as const;
type ProposedProcess = Extract<Operation,{kind:'process'}>;
const unavailable = () => new AppError(409,'COMMAND_SANDBOX_UNAVAILABLE',
    'Il terminale proposto richiede bwrap e un cgroup systemd utente verificato. Configura il servizio utente Linux con delega memoria/processi/CPU oppure usa una ricetta autorizzata.');
const baseSandbox = ['--die-with-parent','--unshare-all','--new-session','--cap-drop','ALL','--clearenv',
    '--ro-bind','/usr','/usr','--symlink','usr/bin','/bin','--symlink','usr/sbin','/sbin',
    '--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
    '--proc','/proc','--dev','/dev','--tmpfs','/tmp','--dir','/tmp/home',
    '--setenv','HOME','/tmp/home','--setenv','TMPDIR','/tmp','--setenv','LANG','C.UTF-8',
    '--setenv','PATH','/runtime/bin:/usr/local/bin:/usr/bin:/bin',
    '--setenv','GIT_TERMINAL_PROMPT','0','--setenv','GIT_CONFIG_NOSYSTEM','1'];

/** Probe under the actual runner service permissions. Merely finding bwrap is insufficient. */
export async function commandSandboxAvailable(signal: AbortSignal): Promise<boolean> {
    if (process.platform !== 'linux') return false;
    let system:FileHandle|undefined,unit:string|undefined;
    try {
        const bwrap=await lstat('/usr/bin/bwrap');
        if(!bwrap.isFile() || bwrap.uid!==0 || (bwrap.mode & 0o6022)!==0)return false;
        const runtime=await nodeRuntime();if(!runtime)return false;
        system=await open('/usr',constants.O_RDONLY|constants.O_DIRECTORY);
        const marker='yed1z-sandbox-'+randomUUID();
        const scoped=processResourceScope(['/usr/bin/bwrap',...baseSandbox,'--ro-bind-fd','4','/usr','--bind-fd','5','/probe','--','/usr/bin/printf','%s',marker],runtime.node,4000,2);unit=scoped.unit;
        const observed=await runProcess(scoped.argv,{signal,timeoutMs:5000,passFiles:[system.fd,system.fd],userSystemd:true});
        return observed.ok && observed.output===marker;
    } catch { signal.throwIfAborted(); return false; }
    finally { await system?.close();if(unit)await stopProcessScope(unit); }
}

export function validateProposedProcess(value: ProposedProcess): void {
    assert(typeof value.executable==='string' && value.executable.length>0 && value.executable.length<=4096 &&
        !/[\x00-\x1f\x7f]/u.test(value.executable) && Array.isArray(value.args) && value.args.length<=99 &&
        value.args.every(arg=>typeof arg==='string' && arg.length<=16384 && !arg.includes('\0')) &&
        JSON.stringify(value.args).length<=65536 && (value.cwd===undefined || typeof value.cwd==='string') &&
        (value.timeoutMs===undefined || Number.isSafeInteger(value.timeoutMs) && value.timeoutMs>=50 && value.timeoutMs<=300000),
        400,'COMMAND_ARGUMENTS','Specifica eseguibile, argomenti e directory entro i limiti del terminale.');
}

const within = (root:string,file:string) => file===root || file.startsWith(root+path.sep);
async function nodeRuntime():Promise<{node:string;root:string}|undefined> {
    const candidates=process.versions.electron ? (process.env.PATH??'').split(path.delimiter).filter(path.isAbsolute).map(folder=>path.join(folder,'node')) : [process.execPath];
    for (const candidate of candidates) {
        const node=await realpath(candidate).catch(()=>undefined);
        if(!node)continue;
        const entry=await lstat(node);
        if(!entry.isFile() || entry.nlink!==1)continue;
        try { await access(node,constants.X_OK); } catch { continue; }
        const parent=path.dirname(node);
        return {node,root:path.basename(parent)==='bin'?path.dirname(parent):parent};
    }
}
async function executablePath(executable:string, root:string):Promise<string> {
    const runtime=await nodeRuntime();
    const candidates=path.isAbsolute(executable) ? [executable] : executable.includes('/') ? [path.resolve(root,executable)]
        : executable==='node' && runtime ? [runtime.node] : (process.env.PATH??'/usr/bin:/bin').split(path.delimiter).filter(path.isAbsolute).map(folder=>path.join(folder,executable));
    for (const candidate of candidates) {
        const absolute=await realpath(candidate).catch(()=>undefined);
        if (!absolute) continue;
        if (!within('/usr',absolute) && !(runtime && (absolute===runtime.node || within(path.join(runtime.root,'lib/node_modules/npm'),absolute))) && !within(root,absolute)) continue;
        if (within(root,absolute) && commandPrivatePath(path.relative(root,absolute))) continue;
        const entry=await lstat(absolute);
        if (!entry.isFile() || entry.nlink!==1) continue;
        try { await access(absolute,constants.X_OK);return absolute; } catch { /* Continue authoritative PATH. */ }
    }
    throw new AppError(409,'COMMAND_EXECUTABLE','Eseguibile non disponibile nei runtime installati o nel workspace autorizzato.');
}

// These are context-size exclusions, not private data. Commands need their dependencies.
const buildDirectories=new Set(['node_modules','.venv','venv','.next','dist','build']);
function commandPrivatePath(relative:string):boolean {
    return relative.split('/').some(part=>!buildDirectories.has(part.toLowerCase()) && workbenchProtectedPath(part));
}
async function masks(root:string,fd:number,signal:AbortSignal):Promise<string[]> {
    const result:string[]=[],queue=['.'];let entries=0,bytes=0;
    for (const directory of queue) {
        signal.throwIfAborted();
        assert(queue.length<=4000 && entries<=100000,409,'COMMAND_WORKSPACE_LIMIT',
            'La cartella è troppo ampia per verificare il confine del terminale. Seleziona una sottocartella.');
        const stream=await opendir(path.join('/proc/self/fd/'+fd,directory));
        for await (const entry of stream) {
            signal.throwIfAborted();
            assert(++entries<=100000,409,'COMMAND_WORKSPACE_LIMIT','Seleziona una sottocartella per il terminale.');
            const relative=path.posix.join(directory,entry.name),full=path.join(root,relative);
            const info=await lstat(path.join('/proc/self/fd/'+fd,relative));
            // External symlinks resolve inside the namespace, which has no host home or other workspace.
            const privateEntry=commandPrivatePath(relative) || info.isFile() && info.nlink!==1 ||
                (!info.isFile() && !info.isDirectory() && !info.isSymbolicLink());
            if (privateEntry) {
                assert(!info.isSymbolicLink(),409,'COMMAND_PRIVATE_LINK','La cartella contiene un collegamento privato. Seleziona una sottocartella disgiunta.');
                const flags=info.isDirectory() ? ['--tmpfs',full,'--remount-ro',full] : ['--ro-bind','/dev/null',full];
                result.push(...flags);bytes+=JSON.stringify(flags).length;
                assert(bytes<48000,409,'COMMAND_WORKSPACE_LIMIT','Troppi percorsi protetti: seleziona una sottocartella.');
            } else if (info.isDirectory()) queue.push(relative);
        }
    }
    return result;
}

/** A distinct, mandatory-approval process path. Existing operator recipes keep their own contract. */
export async function executeControlledCommand(request:ExecutionRequest,workspace:Workspace,op:ProposedProcess):Promise<ExecutionResult> {
    validateProposedProcess(op);
    if (!await commandSandboxAvailable(request.signal)) throw unavailable();
    const cwd=await workspace.resolve(op.cwd??'.');
    assert(!workbenchProtectedPath(cwd),403,'COMMAND_DIRECTORY','La directory contiene dati privati.');
    const root=workspace.root,executable=await executablePath(op.executable,root),handles:FileHandle[]=[];
    try {
        for (const file of [root,cwd,executable]) handles.push(await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|(file===executable?0:constants.O_DIRECTORY)));
        const [rootHandle,cwdHandle,exeHandle]=handles;
        const rootIdentity=directoryIdentity(await rootHandle.stat()),cwdIdentity=directoryIdentity(await cwdHandle.stat());
        const exe=await exeHandle.stat(),exeIdentity=sha256(JSON.stringify([exe.dev,exe.ino,exe.size,exe.ctimeMs,exe.mtimeMs]));
        const check=async()=>{
            request.signal.throwIfAborted();await request.assertWritable?.();
            assert(await realpath(root)===root && directoryIdentity(await lstat(root))===rootIdentity &&
                await realpath(cwd)===cwd && directoryIdentity(await lstat(cwd))===cwdIdentity,
                409,'WORKSPACE_CHANGED','La destinazione del terminale è cambiata. Seleziona di nuovo la cartella.');
            const current=await lstat(executable);
            assert(sha256(JSON.stringify([current.dev,current.ino,current.size,current.ctimeMs,current.mtimeMs]))===exeIdentity,
                409,'COMMAND_EXECUTABLE_CHANGED','L’eseguibile è cambiato dopo la proposta.');
        };
        await check();
        await masks(root,rootHandle.fd,request.signal);
        const timeoutMs=op.timeoutMs??90000;
        const detail=`Target: ${request.target.id}\nWorkspace: ${root}\nDirectory: ${cwd}\nExecutable: ${executable}\nArgv: ${JSON.stringify(op.args)}\nTimeout: ${timeoutMs} ms\nSandbox: ${COMMAND_SANDBOX}; filesystem del workspace, runtime in sola lettura, rete disabilitata, credenziali protette.\nProcess tree: 2 GiB memory, no swap, 128 tasks, 1 CPU.\nRoot identity: ${rootIdentity}\nDirectory identity: ${cwdIdentity}\nExecutable identity: ${exeIdentity}`;
        const approved=await request.approve({kind:'command',requiresExplicitApproval:true,title:`Esegui ${op.executable}`,detail,
            targetId:request.target.id,workspace:request.workspace??'.',digest:sha256(detail)});
        if (!approved) return {ok:false,denied:true,output:'Comando rifiutato. Comando proposto non eseguito; non riproporre l’effetto con un altro strumento.',evidence:[]};
        await check();
        const masked=await masks(root,rootHandle.fd,request.signal);
        const runtime=await nodeRuntime();
        // Never mount an installation's parent: a standalone node binary may live directly in the home.
        const runtimeArgs=!runtime || within('/usr',runtime.node)?[]:['--ro-bind',runtime.node,runtime.node];
        if(runtime && !within('/usr',executable) && within(path.join(runtime.root,'lib/node_modules/npm'),executable)) {
            const npm=await realpath(path.join(runtime.root,'lib/node_modules/npm'));
            assert(npm===path.join(runtime.root,'lib/node_modules/npm'),409,'COMMAND_EXECUTABLE','Il runtime npm deve essere una directory installata, non un collegamento.');
            runtimeArgs.push('--ro-bind',npm,npm);
        }
        const command=['/usr/bin/bwrap',...baseSandbox,...runtimeArgs,
            '--dir','/runtime/bin',...(runtime?['--ro-bind',runtime.node,'/runtime/bin/node']:[]),
            '--bind-fd','4',root,'--bind-fd','5',cwd,
            '--ro-bind-fd','6',executable,...masked,'--chdir',cwd,'--',
            '/usr/bin/prlimit','--as=17179869184','--nproc=256',`--cpu=${Math.ceil(timeoutMs/1000)+1}`,'--fsize=536870912','--nofile=1024','--',executable,...op.args];
        assert(JSON.stringify(command).length<120000,409,'COMMAND_WORKSPACE_LIMIT','La proposta supera i limiti del terminale.');
        const previous=previousTextSnapshot();
        const snapshot=async(before=false)=>{
            const files=new Map<string,string>();
            const bounded=new Workspace(root,AbortSignal.any([request.signal,AbortSignal.timeout(1500)]));
            try { await workspaceDigest(bounded,files,{...(before?previous:undefined),exclude:workbenchProtectedPath});return files; }
            catch { request.signal.throwIfAborted();return undefined; }
        };
        const before=await snapshot(true);
        await check();
        assert(runtime,409,'COMMAND_SANDBOX_UNAVAILABLE','Il runtime Node del sandbox non è disponibile.');
        const scoped=processResourceScope(command,runtime.node,timeoutMs,handles.length);
        let observed;
        try { observed=await runProcess(scoped.argv,{signal:request.signal,timeoutMs,userSystemd:true,passFiles:handles.map(handle=>handle.fd),onProcess:request.recordProcess}); }
        finally { await stopProcessScope(scoped.unit); }
        const terminal=terminalReceipt([op.executable,...op.args],cwd,observed.output,observed.truncated,observed.exitCode);
        const evidence={...observed,output:undefined,kind:'process',targetId:request.target.id,workspace:request.workspace??'.',terminal};
        const result:ExecutionResult={ok:observed.ok,output:observed.output,exitCode:observed.exitCode,evidence:[evidence],data:{sandbox:COMMAND_SANDBOX,resources:PROCESS_RESOURCES,network:false,fileChangesUnavailable:true}};
        if (observed.cancelled || observed.timedOut) return result;
        await check();
        const after=before && await snapshot();
        if (before && after) {
            const all=compareFileSnapshots(before,after),fileChanges=all.slice(0,256);
            result.changedFiles=fileChanges.map(change=>change.path);
            result.data={sandbox:COMMAND_SANDBOX,resources:PROCESS_RESOURCES,network:false,fileChanges,...(all.length>256?{fileChangesTruncated:true}:{})};
            result.evidence.push(...await observedPatches(workspace,previous.texts,fileChanges,{targetId:evidence.targetId,
                workspace:evidence.workspace,startedAt:evidence.startedAt,finishedAt:evidence.finishedAt}));
        }
        return result;
    } finally { await Promise.all(handles.map(handle=>handle.close())); }
}
