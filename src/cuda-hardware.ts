import { execFile } from 'node:child_process';
import { readFileSync, readlinkSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import { closedListener, identity, listenerOwned, sameProcess } from './native-process.ts';

export interface CudaHardware {
    node: 'accelerator-llm';
    availableKiB: number;
    swapFreeKiB: number;
    psiFull10: number;
    normalReserveKiB: number;
    totalMiB: number;
    freeMiB: number;
    usedMiB: number;
    reservedMiB: number;
    temperatureC: number;
    utilization: number;
    managedMiB: number;
    recoverableKiB: number;
    resident: string | null;
    foreign: boolean;
}
export interface CudaTarget { port: number; expected: string; kind: 'llama' | 'maya'; }
const run = promisify(execFile);
async function nvidia(query: string, signal: AbortSignal) {
    return (await run('/usr/bin/nvidia-smi', [query,'--format=csv,noheader,nounits'], {
        signal, timeout: 500, killSignal:'SIGKILL', maxBuffer:8192, encoding:'utf8',
        env:{ PATH:'/usr/bin:/bin', LC_ALL:'C' }
    })).stdout.trim();
}
function natural(s?:string) {
    if (!s || !/^\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw new Error('CUDA counter unavailable');
    return Number(s);
}
export function gpuMemory(line:string) {
    const [name, ...values] = line.split(',').map(s=>s.trim());
    if (name!=='NVIDIA GeForce RTX 3090' || values.length!==6) throw new Error('CUDA device mismatch');
    const [totalMiB,usedMiB,freeMiB,reservedMiB,temperatureC,utilization]=values.map(natural);
    if (totalMiB!==24576 || Math.abs(totalMiB-usedMiB-freeMiB-reservedMiB)>3 || utilization>100 ||
        temperatureC<1 || temperatureC>125) throw new Error('CUDA counters inconsistent');
    return {totalMiB,usedMiB,freeMiB,reservedMiB,temperatureC,utilization};
}
const read = (file:string) => readFileSync(file,'utf8').trim();
function hostMemory() {
    const mem = read('/proc/meminfo');
    const availableKiB=natural(/^MemAvailable:\s+(\d+) kB$/m.exec(mem)?.[1]);
    const swapFreeKiB=natural(/^SwapFree:\s+(\d+) kB$/m.exec(mem)?.[1]);
    const psiFull10=Number(/^full avg10=(\d+(?:\.\d+)?) /m.exec(read('/proc/pressure/memory'))?.[1]);
    if (!Number.isFinite(psiFull10) || psiFull10>100) throw new Error('Memory pressure unavailable');
    const zones=read('/proc/zoneinfo').split(/^Node /m).filter(s=>/^\d+, zone\s+Normal$/m.test(s));
    if (!zones.length) throw new Error('Missing Normal zone');
    // This profile is pinned to Linux x86-64. The kernel
    // reports zone counters in base pages, not KiB or huge pages.
    const normalReserveKiB=Math.max(0,Math.min(...zones.map(z=>
        natural(/^\s*pages free\s+(\d+)$/m.exec(z)?.[1])-natural(/^\s*min\s+(\d+)$/m.exec(z)?.[1])
        -natural(/^\s*nr_free_cma\s+(\d+)$/m.exec(z)?.[1])))*4);
    return {availableKiB, swapFreeKiB, psiFull10, normalReserveKiB};
}

// Maya's listener is the parent of the CUDA worker. llama.cpp owns its
// listener itself. Never credit another user's VRAM toward a model switch.
function owner(pid:number, target:CudaTarget) {
    const uid=process.getuid!();
    const group='0::/user.slice/user-'+uid+'.slice/user@'+uid+'.service/app.slice/accelerator-node-agent.service';
    const processId=identity(pid);
    if (!processId || read('/proc/'+pid+'/cgroup')!==group) return;
    const exe=basename(readlinkSync('/proc/'+pid+'/exe'));
    if (target.kind==='llama' ? exe!=='llama-server' : !['maya','maya-ds4'].includes(exe)) return;
    const status=read('/proc/'+pid+'/status');
    let ancestor=pid;
    for (let depth=0;depth<5;depth++) {
        const candidate=identity(ancestor);
        if (!candidate || read('/proc/'+ancestor+'/cgroup')!==group) return;
        if (listenerOwned(target.port,candidate) && sameProcess(processId,identity(pid)))
            return natural(/^RssAnon:\s+(\d+) kB$/m.exec(status)?.[1]);
        if (target.kind==='llama') return;
        ancestor=natural(/^PPid:\s+(\d+)$/m.exec(read('/proc/'+ancestor+'/status'))?.[1]);
    }
}

function verifyAgent(ports:number[]) {
    const uid=process.getuid!();
    const group='/sys/fs/cgroup/user.slice/user-'+uid+'.slice/user@'+uid+'.service/app.slice/accelerator-node-agent.service/';
    const members=read(group+'cgroup.procs').split('\n').map(natural);
    if (!/^frozen 0$/m.test(read(group+'cgroup.events')) || members.length>64 ||
        !ports.every(port=>members.some(pid=>{ const processId=identity(pid); return processId && listenerOwned(port,processId); })))
        throw new Error('CUDA controller unavailable');
}

export async function readCudaHardware(targets:CudaTarget[],signal:AbortSignal,controlPort:number):Promise<CudaHardware> {
    if (hostname()!=='accelerator-llm' || process.arch!=='x64') throw new Error('Unexpected CUDA host');
    const [device,apps]=await Promise.all([
        nvidia('--query-gpu=name,memory.total,memory.used,memory.free,memory.reserved,temperature.gpu,utilization.gpu',signal),
        nvidia('--query-compute-apps=pid,used_gpu_memory',signal)
    ]);
    const memory=gpuMemory(device), host=hostMemory();
    const listeners=targets.filter(t=>!closedListener(t.port));
    verifyAgent([controlPort,...listeners.map(t=>t.port)]);
    const target=listeners.length===1 ? listeners[0] : undefined;
    const pids=new Set<number>();
    let managedMiB=0, recoverableKiB=0, foreign=listeners.length>1;
    for (const line of apps ? apps.split('\n') : []) {
        const fields=line.split(',').map(s=>natural(s.trim()));
        const [pid,mib]=fields;
        if (fields.length!==2 || !pid || pids.has(pid)) throw new Error('Unexpected CUDA process');
        pids.add(pid);
        const rss=target && owner(pid,target);
        if (rss===undefined) foreign=true;
        else { managedMiB+=mib; recoverableKiB+=rss; }
    }
    if (Math.abs(memory.usedMiB-managedMiB)>128) foreign=true;
    return {node:'accelerator-llm',...memory,...host,managedMiB,recoverableKiB,foreign,resident:target?.expected ?? null};
}
