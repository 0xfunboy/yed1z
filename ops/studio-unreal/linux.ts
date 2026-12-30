import {spawn} from 'node:child_process';
import {lstat, open, readFile, realpath, statfs} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {bounded, digest, proof} from './evidence.ts';
import {build, editor, game, uat, requireBuild, type Step} from './plan.ts';

const isolation='/usr/bin/bwrap';
const limits='/usr/bin/prlimit';
const version='Engine/Build/Build.version';

async function protectedPath(path:string, executable=false) {
    requireBuild(await realpath(path)===path,'Engine paths must be canonical');
    for(let item=path;item!=='/';item=dirname(item)) {
        const mode=await lstat(item);
        requireBuild(mode.uid===0 && !(mode.mode&0o022) &&
            (item===path ? mode.isFile() && (!executable || !!(mode.mode&0o111)) : mode.isDirectory()),
            'Require a trusted system installation and protected parent directories');
    }
}

const GiB=1024**3;
export const wallTimeMs=8*60*60*1000;

export function verifyLimits(memory:string,swap:string,tasks:string,total:number,available:number,separate:boolean){
    const parse=(value:string)=>/^[0-9]+$/.test(value.trim())?Number(value.trim()):NaN;
    const memoryBytes=parse(memory),swapBytes=parse(swap),maxTasks=parse(tasks);
    requireBuild(memoryBytes>0 && memoryBytes<=64*GiB && swapBytes>=0 && swapBytes<=8*GiB &&
        maxTasks>0 && maxTasks<=4096,'Require finite memory, swap and task limits on the build cgroup');
    requireBuild(separate && total>=available && total<=256*GiB && available>=24*GiB,
        'Require a dedicated build filesystem up to 256 GiB with at least 24 GiB free');
    return {memoryBytes,swapBytes,maxTasks,filesystemBytes:total,wallTimeMs};
}

// The limits must already be enforced by the host. A per-file or per-process
// limit alone cannot bound the aggregate cost of UAT and its descendants.
export async function inspectLimits(parent:string){
    const group=(await readFile('/proc/self/cgroup','utf8')).split('\n').find(line=>line.startsWith('0::/'))?.slice(3);
    requireBuild(group && !group.split('/').includes('..'),'Require a bounded cgroup v2 scope');
    const read=(name:string)=>readFile(join('/sys/fs/cgroup',group,name),'utf8');
    const [memory,swap,tasks,fs,here,system]=await Promise.all([
        read('memory.max'),read('memory.swap.max'),read('pids.max'),statfs(parent),lstat(parent),lstat('/')
    ]);
    return verifyLimits(memory,swap,tasks,fs.blocks*fs.bsize,fs.bavail*fs.bsize,here.dev!==system.dev);
}

export async function engineIdentity(engine:string){
    const source=await bounded(join(engine,version),65536);
    const v=JSON.parse(source.toString().replace(/^\uFEFF/,''));
    requireBuild(v.MajorVersion===5 && v.MinorVersion===8 && Number.isSafeInteger(v.PatchVersion) && v.PatchVersion>=0,
        'Expected an installed Unreal Engine 5.8 build');
    const paths=process.platform==='win32' ? ['Engine/Build/BatchFiles/Build.bat',
        'Engine/Binaries/Win64/UnrealEditor-Cmd.exe','Engine/Build/BatchFiles/RunUAT.bat'] : [build,editor,uat];
    paths.push('Engine/Binaries/DotNET/UnrealBuildTool/UnrealBuildTool.dll','Engine/Binaries/DotNET/AutomationTool/AutomationTool.dll');
    const tools=[];
    for(const file of paths){
        if(process.platform==='linux')await protectedPath(join(engine,file));
        tools.push(await proof(engine,file));
    }
    return {version:'5.8.'+v.PatchVersion,versionSha256:digest(source),tools};
}

export async function inspectEngine(path:string, render:boolean) {
    const engine=resolve(path);
    requireBuild(process.platform==='linux' && process.arch==='x64' && !!process.getuid?.(),'Require an unprivileged Linux x64 build account');
    requireBuild(engine.startsWith('/opt/'),'Expected a protected installed engine under /opt');
    try {
        for(const file of [build,editor,uat]) await protectedPath(join(engine,file),true);
        for(const file of [isolation,limits]) await protectedPath(file,true);
        await protectedPath(join(engine,'Engine/Build/InstalledBuild.txt'));
        await protectedPath(join(engine,version));
    } catch {requireBuild(false,'Missing protected installed Linux engine, build scripts or isolation tools');}
    const identity=await engineIdentity(engine);
    for(const file of [isolation,limits])identity.tools.push(await proof('/',file.slice(1)));
    const devices:string[]=[];
    if(render) {
        for(const device of ['/dev/dri/renderD128','/dev/nvidiactl','/dev/nvidia0','/dev/nvidia-uvm','/dev/nvidia-modeset']) {
            if((await lstat(device).catch(()=>undefined))?.isCharacterDevice()) devices.push(device);
        }
        // Expose one device family only. Prefer the designated render node.
        if(devices[0]==='/dev/dri/renderD128')devices.length=1;
        requireBuild(devices.includes('/dev/dri/renderD128') || devices.includes('/dev/nvidia0') && devices.includes('/dev/nvidiactl'),
            'No supported render device on this host');
    }
    return {engine,devices,...identity};
}

type Host = Awaited<ReturnType<typeof inspectEngine>>;
export function sandbox(host:Pick<Host,'engine'|'devices'>, root:string, step:Step) {
    const work=join(root,'work'), privateDir=join(root,'private');
    const args=['--unshare-all','--unshare-user','--disable-userns','--die-with-parent','--new-session',
        '--clearenv','--cap-drop','ALL','--proc','/proc','--dev','/dev','--tmpfs','/tmp','--tmpfs','/dev/shm',
        '--symlink','usr/bin','/bin','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
        '--ro-bind',join(host.engine,'Engine'),'/ue/Engine','--bind',work,'/work',
        '--bind',join(privateDir,'home'),'/home/studio','--ro-bind',join(privateDir,'passwd'),'/etc/passwd',
        '--ro-bind',join(privateDir,'group'),'/etc/group','--chdir','/work/Project'];
    for(const path of ['/usr/bin','/usr/lib','/usr/lib64','/usr/include','/usr/share','/etc/ld.so.cache','/etc/fonts'])
        args.push('--ro-bind-try',path,path);
    for(const path of ['Source','Config','SourceArt','Yed1zStudio.json',game+'.uproject','Plugins/Yed1zStudio/Source','Plugins/Yed1zStudio/Yed1zStudio.uplugin'])
        args.push('--ro-bind',join(work,'Project',path),'/work/Project/'+path);
    if(step.stage==='render') {
        for(const device of host.devices) args.push('--dev-bind',device,device);
        for(const path of ['/etc/vulkan/icd.d','/etc/glvnd/egl_vendor.d'])args.push('--ro-bind-try',path,path);
    }
    const clean={PATH:'/usr/bin:/bin',HOME:'/home/studio',USER:'studio',LOGNAME:'studio',LANG:'C.UTF-8',
        DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',
        XDG_RUNTIME_DIR:'/home/studio/runtime'};
    for(const [key,value] of Object.entries(clean)) args.push('--setenv',key,value);
    return [...args,limits,'--core=0','--fsize=17179869184','--',...step.argv];
}

export async function runIsolated(host:Host, root:string, step:Step, signal:AbortSignal) {
    signal.throwIfAborted();
    const log=await open(join(root,step.stage+'.log'),'wx',0o600);
    try {
        const status=await new Promise<number|null>((resolve,reject)=>{
            const child=spawn(isolation,sandbox(host,root,step),{cwd:root,env:{},stdio:['ignore',log.fd,log.fd],
                timeout:step.minutes*60000,killSignal:'SIGKILL',signal});
            child.once('error',reject);
            child.once('close',resolve);
        });
        requireBuild(status===0,step.stage+' failed or timed out. Inspect the private stage log.');
    } finally {await log.close();}
}
