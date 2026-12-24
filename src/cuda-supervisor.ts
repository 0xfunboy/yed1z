import { createHash } from 'node:crypto';
import { NodeAdmissionError, type NodeAdmission, type NodeJob } from './node-admission.ts';
import { type CudaPressureGuard, type CudaState } from './cuda-pressure.ts';
import { stopStrataEngine, type StopEngineSpec } from './adapters/lifecycle.ts';
import type { nativeAdmissionServer } from './native-admission.ts';

const protectiveStop=new Set(['PRESSURE_RAM','PRESSURE_PSI','PRESSURE_SWAP','PRESSURE_CUDA_THERMAL']);
type Native=ReturnType<typeof nativeAdmissionServer>;
function idleForStop(state:CudaState) {
    return state.nodes.length===1 && state.nodes[0].utilization<80 &&
        (state.ok || protectiveStop.has(state.reason) || state.reason==='PRESSURE_CUDA_VRAM');
}

export class CudaSupervisor {
    private readonly abort=new AbortController();
    private readonly admission:NodeAdmission;
    private readonly guard:CudaPressureGuard;
    private previous='';
    private timer?:NodeJS.Timeout;
    private warning?:{resident:string; since:number; last:number; revision:number};
    constructor(admission:NodeAdmission,guard:CudaPressureGuard) {
        this.admission=admission;
        this.guard=guard;
    }
    private async sample(fresh:boolean) {
        const s=await this.guard.check(fresh);
        const until=this.admission.pressureCooldownUntil();
        const state=!Number.isSafeInteger(until) || until>Date.now() ?
            {...s,ok:false,reason:'PRESSURE_RECOVERY',cooldownUntil:until}:s;
        if (state.reason!==this.previous) {
            this.previous=state.reason;
            process.stderr.write(JSON.stringify({event:'node.pressure',profile:s.profile,reason:state.reason})+'\n');
        }
        return state;
    }
    observe() { return this.sample(false); }
    async authorize(job:NodeJob,action:'inference'|'switch'|'stop',signal:AbortSignal,target?:string) {
        const state=await this.sample(true);
        signal.throwIfAborted();
        this.admission.assertRunning(job);
        const h=state.nodes[0];
        let reason=state.ok ? undefined : state.reason;
        if (action==='stop' && idleForStop(state)) return;
        if (!reason && action==='inference' && (!target || h.resident!==target)) reason='PRESSURE_CUDA_ENGINE';
        if (!reason && action==='switch' && (!target || h.resident!==target))
            reason=this.guard.switchPressure(h,job.lifecycleAction);
        if (reason) throw new NodeAdmissionError(503,'NODE_BUSY','RTX 3090 temporaneamente indisponibile ('+reason+').');
    }
    start(native:Native,stop:StopEngineSpec) {
        const schedule=(ms:number)=>{
            if (!this.abort.signal.aborted) this.timer=setTimeout(()=>{
                void this.tick(native,stop).then(resident=>schedule(resident?5000:30000),()=>{
                    this.warning=undefined; schedule(10000);
                });
            },ms).unref();
        };
        schedule(5000);
    }
    close() { clearTimeout(this.timer); this.abort.abort(); }

    // Only physical pressure may cause an orderly release. A missing sensor,
    // a foreign PID, a full VRAM allocation or an engine timeout never may.
    async tick(native:Native,stop:StopEngineSpec) {
        const signal=this.abort.signal;
        const state=await this.sample(true);
        const resident=state.nodes[0]?.resident;
        const snap=this.admission.snapshot();
        if (!resident || signal.aborted || snap.activeRequests || snap.uncertainRequests ||
            !protectiveStop.has(state.reason) || !idleForStop(state)) {
            this.warning=undefined;
            return Boolean(resident);
        }
        const now=performance.now();
        if (!this.warning || this.warning.resident!==resident || now-this.warning.last>12000 ||
            this.warning.revision!==snap.admissionRevision)
            this.warning={resident,since:now,last:now,revision:snap.admissionRevision};
        this.warning.last=now;
        if (now-this.warning.since<4500) return true;
        this.warning=undefined;
        const requestDigest=createHash('sha256').update('cuda-pressure-release:'+resident).digest('hex');
        const {job}=this.admission.begin({kind:'lifecycle',lifecycleAction:'pressure-release',requestDigest});
        let dispatched=false;
        try {
            const confirm=await this.sample(true);
            this.admission.assertRunning(job);
            if (signal.aborted || !idleForStop(confirm) || !protectiveStop.has(confirm.reason) ||
                confirm.nodes[0].resident!==resident) {
                this.admission.settle(job.id,'cancelled');
                return true;
            }
            const token=native.delegate(job,'stop',stop.url);
            if (!token) throw new Error('Unregistered native stop');
            await stopStrataEngine({...stop,secret:token,secretEnv:undefined},signal,undefined,{
                onDispatch() { dispatched=true; }
            });
            await native.confirmDelegate(job,signal,true);
            const after=await this.guard.check(true);
            const h=after.nodes[0];
            if (!h || h.resident!==null || h.foreign || h.managedMiB!==0 || h.usedMiB>128)
                throw new Error('CUDA release not confirmed');
            this.admission.settle(job.id,'completed',{reason:state.reason});
            process.stderr.write(JSON.stringify({event:'node.pressure_release',status:'completed',reason:state.reason})+'\n');
        } catch {
            const status=dispatched?'uncertain':'cancelled';
            this.admission.settle(job.id,status,{reason:state.reason});
            process.stderr.write(JSON.stringify({event:'node.pressure_release',status,reason:state.reason})+'\n');
        } finally { native.revoke(job); }
        return true;
    }
}
