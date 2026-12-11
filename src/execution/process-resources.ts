import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const PROCESS_RESOURCES={memoryBytes:2147483648,tasks:128,cpuPercent:100,swapBytes:0} as const;
// The only program admitted before this verification is this fixed trusted helper.
// It belongs to the scope already; proposed executable/argv are never evaluated as code.
const guard=String.raw`const fs=require('node:fs'),cp=require('node:child_process');
const [unit,seconds,descriptors,...args]=process.argv.slice(1);const uid=process.getuid();
try{
 const cg=fs.readFileSync('/proc/self/cgroup','utf8').trim();const match=/^0::(\/user\.slice\/[a-zA-Z0-9_./@-]+)$/.exec(cg);
 if(!match||match[1].includes('..')||!match[1].endsWith('/'+unit)||!match[1].startsWith('/user.slice/user-'+uid+'.slice/'))throw Error();
 const root='/sys/fs/cgroup'+match[1],get=name=>fs.readFileSync(root+'/'+name,'utf8').trim();
 const [quota,period]=get('cpu.max').split(' ').map(Number);
 if(get('memory.max')!=='2147483648'||get('memory.swap.max')!=='0'||get('pids.max')!=='128'||!quota||!period||quota>period)throw Error();
 const runtime=cp.execFileSync('/usr/bin/systemctl',['--user','show',unit,'--value','--property=RuntimeMaxUSec'],{encoding:'utf8',timeout:2000,maxBuffer:16000}).trim();
 const duration=runtime.split(' ').reduce((sum,part)=>{const m=/^(\d+)(min|s)$/.exec(part);return m?sum+Number(m[1])*(m[2]==='min'?60:1):NaN;},0);
 if(duration!==Number(seconds))throw Error();
}catch{console.error('COMMAND_RESOURCE_BOUNDARY_UNAVAILABLE');process.exit(125);}
const n=Number(descriptors);const p=cp.spawn(args[0],args.slice(1),{shell:false,stdio:['inherit','inherit','inherit','ignore',...Array.from({length:n},(_,i)=>4+i)]});
p.on('error',()=>{console.error('COMMAND_SANDBOX_UNAVAILABLE');process.exit(127)});p.on('exit',(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exit(code??1)});`;

export function processResourceScope(command:string[],node:string,timeoutMs:number,descriptors:number):{argv:string[];unit:string} {
    const unit='yed1z-command-'+randomUUID()+'.scope',seconds=Math.ceil(timeoutMs/1000)+5;
    return {unit,argv:['/usr/bin/systemd-run','--user','--scope','--quiet','--expand-environment=no','--unit='+unit,
        '--property=MemoryMax='+PROCESS_RESOURCES.memoryBytes,'--property=MemorySwapMax=0',
        '--property=TasksMax='+PROCESS_RESOURCES.tasks,'--property=CPUQuota=100%','--property=RuntimeMaxSec='+seconds,
        node,'-e',guard,unit,String(seconds),String(descriptors),...command]};
}

export async function stopProcessScope(unit:string):Promise<void> {
    if(!/^yed1z-command-[a-f0-9-]+\.scope$/u.test(unit))throw new Error('Invalid command scope.');
    await promisify(execFile)('/usr/bin/systemctl',['--user','stop',unit],{
        env:{PATH:'/usr/bin:/bin',XDG_RUNTIME_DIR:'/run/user/'+process.getuid!()},timeout:3000,maxBuffer:16000}).catch(()=>{});
}
