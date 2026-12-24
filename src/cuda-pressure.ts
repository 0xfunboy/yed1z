import { isAbsolute } from 'node:path';
import type { NodeBridgeOptions } from './node-bridge.ts';
import { type CudaHardware, type CudaTarget, readCudaHardware } from './cuda-hardware.ts';
import { engineModelStatus } from './adapters/engine-model-status.ts';
import { engineObservationHeaders, nodeEngineSpec, type HttpEngineSpec } from './adapters/lifecycle.ts';
import { pinnedFetch, readJSON, record } from './adapters/http-utils.ts';

const GiB=1024**2; // Linux memory is KiB, nvidia-smi reports MiB separately.
const profile='rtx-3090-v1';
export type CudaConfig={profile:typeof profile};
interface Target extends CudaTarget { spec:HttpEngineSpec; mount:string; }
export type CudaState = {
    profile:typeof profile;
    ok:boolean;
    reason:string;
    nodes:CudaHardware[];
    blockedSwitches?:{model:string;reason:string}[];
};
function requireConfig(test:unknown): asserts test {
    if (!test) throw new Error('Configurazione della protezione RTX 3090 incompleta o incoerente.');
}
const group='cuda3090-memory';
function grouped(v?:string[]) { return v?.length===1 && v[0]===group; }
function local(raw:string) {
    const url=new URL(raw);
    requireConfig(url.origin==='http://127.0.0.1:'+url.port && url.port && !url.search && !url.hash && !url.username && !url.password);
    return url;
}

/** All registered mounts, direct model aliases, switch targets and the
 * native management port must agree on one device and on model identity. */
function domain(o:NodeBridgeOptions) {
    const a=o.admission, n=o.nativeAdmission, actions=o.lifecycleActions;
    requireConfig(o.kind==='openai' && o.adminToken && a?.statePath && isAbsolute(a.statePath) &&
        a.resources?.length===1 && a.resources[0].capacity===1 && a.resources[0].id===group &&
        grouped(o.inferenceResources) && n && grouped(n.resources) && actions && o.engineMounts);
    const control=local(n.control.healthUrl);
    const stop=actions.stop;
    requireConfig(stop?.kind==='stop' && grouped(stop.resources) && stop.spec.healthUrl===control.href &&
        stop.spec.url===control.origin+'/stop' && control.pathname==='/health');
    const targets:Target[]=[];
    for (const [action,mount] of [['glm','maya'],['deepseek1214','deepseek1214'],['qwen4','qwen4']]) {
        const route=actions[action], engine=o.engineMounts[mount];
        requireConfig(route?.kind==='switch' && grouped(route.resources) && engine && grouped(engine.resources));
        const spec=route.spec;
        const url=local(engine.upstream);
        const model=n.control.models.find(m=>m.modelsUrl===spec.modelsUrl);
        requireConfig(model && model.expected===spec.expectedModel && model.aliases.includes(action) &&
            spec.body?.model===action && spec.switchUrl===control.origin+'/switch' && !spec.nodeProtocol &&
            url.pathname==='/v1' && spec.modelsUrl===url.origin+'/v1/models' &&
            spec.modelsSecretFile===engine.secretFile && model.modelsSecretFile===engine.secretFile &&
            !engine.secretEnv && !spec.modelsSecretEnv && !spec.modelsSecret);
        targets.push({port:Number(url.port),expected:model.expected,spec:nodeEngineSpec(spec),mount,kind:action==='qwen4'?'llama':'maya'});
    }
    requireConfig(Object.keys(actions).length===4 && Object.keys(o.engineMounts).length===3 &&
        n.control.models.length===3 && new Set(targets.map(t=>t.port)).size===3 &&
        new Set(targets.map(t=>t.expected)).size===3 && o.upstream===o.engineMounts.maya.upstream);
    for (const [model,entry] of Object.entries(o.modelUpstreams ?? {})) {
        const t=targets.find(t=>t.expected===model);
        requireConfig(t && grouped(entry.resources) && entry.upstream===o.engineMounts[t.mount].upstream &&
            entry.secretFile===o.engineMounts[t.mount].secretFile && !entry.secretEnv);
    }
    return {targets,controlPort:Number(control.port)};
}

async function observeTarget(t:Target,signal:AbortSignal,loaded:boolean) {
    const get=async (path:string,limit:number) => {
        const response=await pinnedFetch(new URL(path,t.spec.modelsUrl),{signal,headers:engineObservationHeaders(t.spec)});
        if (!response.ok) { await response.body?.cancel(); throw new Error(); }
        return readJSON(response,signal,limit);
    };
    // These are direct, bounded observations. The synchronous agent on
    // /switch may be waiting for our /begin reply, never query it from here.
    const [catalog,slots,status]=await Promise.all([
        get('/v1/models',512*1024),get('/slots',256*1024),
        t.kind==='maya' ? get('/v1/status',128*1024) : undefined
    ]);
    const models=record(catalog).data;
    if (!Array.isArray(models) || !Array.isArray(slots) || slots.length>64 ||
        models.filter(row=>record(row).id===t.expected).length!==1 ||
        !models.some(row=>record(row).id===t.expected && engineModelStatus(row)===(loaded?'ready':'standby')) ||
        loaded!==Boolean(slots.length) || (!loaded && t.kind!=='maya')) return 'PRESSURE_CUDA_ENGINE';
    if (slots.some(slot=>record(slot).is_processing!==false)) return 'PRESSURE_CUDA_QUEUE';
    if (t.kind==='maya') {
        const data=record(status), activity=record(data.activity);
        if (data.service!=='maya' || data.model!==t.expected) return 'PRESSURE_CUDA_ENGINE';
        if (activity.in_flight!==0 || record(activity.queue).waiting!==0) return 'PRESSURE_CUDA_QUEUE';
    }
}

export function cudaPressure(h:CudaHardware):string|undefined {
    if (h.foreign) return 'PRESSURE_CUDA_FOREIGN';
    if (h.temperatureC>=84) return 'PRESSURE_CUDA_THERMAL';
    if (h.availableKiB<8*GiB || h.normalReserveKiB<256*1024) return 'PRESSURE_RAM';
    if (h.psiFull10>=5 || (h.psiFull10>=0.5 && h.availableKiB<20*GiB)) return 'PRESSURE_PSI';
    if (h.swapFreeKiB<3*GiB && h.availableKiB<20*GiB) return 'PRESSURE_SWAP';
    if (h.freeMiB<(h.resident ? 96 : 24000)) return 'PRESSURE_CUDA_VRAM';
    // Substantial GPU work outside a reported busy slot can be a model
    // transition or an unregistered caller. Never evict on this evidence.
    if (h.utilization>=80) return 'PRESSURE_CUDA_QUEUE';
}

// A resident occupies most of the card even when idle. Only count VRAM
// and private anonymous pages of the verified outgoing engine as releasable.
export function cudaSwitchPressure(h:CudaHardware,kind?:CudaTarget['kind']) {
    if (h.freeMiB+h.managedMiB<24000) return 'PRESSURE_CUDA_VRAM';
    if (h.swapFreeKiB<4*GiB) return 'PRESSURE_SWAP';
    if (h.psiFull10>=1) return 'PRESSURE_PSI';
    if (h.availableKiB+h.recoverableKiB<(kind==='llama'?32:115)*GiB) return 'PRESSURE_RAM';
}

export class CudaPressureGuard {
    private readonly fleet:ReturnType<typeof domain>;
    private readonly read:typeof readCudaHardware;
    private pending?:Promise<CudaState>;
    private cached?:{until:number;state:CudaState};
    constructor(options:NodeBridgeOptions,read=readCudaHardware) {
        this.fleet=domain(options);
        this.read=read;
    }
    model(url:URL,model:unknown) {
        return this.fleet.targets.find(t=>t.expected===model && t.port===Number(url.port));
    }
    private async sample(start:number):Promise<CudaState> {
        const signal=AbortSignal.timeout(800);
        const missing:CudaState={profile,ok:false,reason:'PRESSURE_CUDA_SAMPLE',nodes:[]};
        try {
            const h=await this.read(this.fleet.targets,signal,this.fleet.controlPort);
            const target=this.fleet.targets.find(t=>t.expected===h.resident);
            let reason:string|undefined;
            if (h.foreign) reason='PRESSURE_CUDA_FOREIGN';
            else if (target) {
                try { reason=await observeTarget(target,signal,h.managedMiB>0); }
                catch { reason='PRESSURE_CUDA_ENGINE'; }
                if (!h.managedMiB && !reason) h.resident=null;
            } else if (h.managedMiB || h.resident) reason='PRESSURE_CUDA_ENGINE';
            if (signal.aborted || performance.now()-start>=800) return missing;
            reason ??= cudaPressure(h);
            // Report individual cold vetoes separately. Losing room for a
            // large switch must not make a healthy smaller resident unusable.
            const blockedSwitches=reason ? [] : this.fleet.targets.flatMap(t=>{
                const block=t.expected===h.resident ? undefined : cudaSwitchPressure(h,t.kind);
                return block ? [{model:t.expected,reason:block}] : [];
            });
            return {profile,ok:!reason,reason:reason ?? 'OK',nodes:[h],blockedSwitches};
        } catch { return missing; }
    }
    async check(fresh=false) {
        if (!fresh && !this.pending && this.cached && performance.now()<this.cached.until) return this.cached.state;
        if (fresh && this.pending) {
            // Start the decision sample after acquisition of the durable lease.
            await this.pending;
        }
        const now=performance.now();
        this.pending ??= this.sample(now).then(state=>{
            this.cached={state,until:now+1000};
            return state;
        }).finally(()=>{ this.pending=undefined; });
        return this.pending;
    }
    switchPressure(h:CudaHardware,action?:string) {
        const target=this.fleet.targets.find(t=>t.spec.body?.model===action);
        try { if (target) engineObservationHeaders(target.spec); }
        catch { return 'PRESSURE_CUDA_ENGINE'; }
        return cudaSwitchPressure(h,target?.kind);
    }
}
