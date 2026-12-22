import { pinnedFetch, readJSON } from './http-utils.ts';
import type { LoadProbe } from '../load-types.ts';

/** Job ids are random per dispatch. Only an authenticated, operator-configured
 * admission node can supply progress. Never follow a URL from a response. */
export interface GenerationWatch {
    id: string;
    maximum: number;
    probe: LoadProbe;
    observed: (tokens: number) => void;
}

export async function inspectGeneration(probe: LoadProbe, id: string, parent: AbortSignal) {
    if (probe.kind !== 'json' || !/^[a-zA-Z0-9_-]{16,100}$/.test(id)) return;
    const secret = probe.secretEnv && process.env[probe.secretEnv];
    if (probe.secretEnv && !secret) return;
    const signal = AbortSignal.any([parent, AbortSignal.timeout(Math.min(probe.timeoutMs ?? 1500, 3000))]);
    try {
        const response = await pinnedFetch(new URL(probe.url), {signal, redirect:'error', headers:{
            'cache-control':'no-store', 'x-yed1z-observe-job':id, ...(secret && {authorization:'Bearer '+secret})
        }});
        if (!response.ok) { await response.body?.cancel(); return; }
        const data = await readJSON(response,signal,64*1024) as Record<string,unknown>;
        const job = data.inference as Record<string,unknown> | undefined;
        if (data.protocol !== 'yed1z-node/1' || !job || job.id !== id || job.generation !== data.generation ||
            !Number.isSafeInteger(data.generation) || Number(data.generation)<1 || job.running !== true ||
            !Number.isSafeInteger(data.activeRequests) || Number(data.activeRequests)<1) return;
        return { generation:Number(data.generation), tokens:typeof job.generated==='number' ? job.generated : undefined };
    } catch { return; } // A telemetry failure must neither renew nor abort the inference.
}

/** Renew only for a strictly advancing, bounded counter from this invocation.
 * A heartbeat, a cache hit and a different job using the same GPU do not count. */
export function watchGeneration(watch: GenerationWatch, parent: AbortSignal, advance: () => void, period=5000) {
    if (parent.aborted) return ()=>{};
    const stop = new AbortController();
    const signal = AbortSignal.any([parent,stop.signal]);
    let high = 0, generation:number|undefined, reading=false;
    const timer=setInterval(async ()=>{
        if (reading || signal.aborted) return;
        reading=true;
        const job = await inspectGeneration(watch.probe,watch.id,signal);
        reading=false;
        if (!job || signal.aborted) return;
        generation ??= job.generation;
        const n = job.tokens;
        if (generation !== job.generation || n===undefined || !Number.isSafeInteger(n) || n<=high || n>watch.maximum) return;
        high=n;
        watch.observed(n);
        advance();
    },period);
    timer.unref();
    signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
    return ()=>{clearInterval(timer);stop.abort();};
}

/** Look for a long exact cycle in *private reasoning* on tool-enabled local
 * requests. Never inspect user code, answer text or tool arguments for cycles.
 * The rolling window is local to this response and never enters a receipt. */
export function repetitionGuard() {
    let tail='', next=4096;
    return (piece:string)=>{
        tail=(tail+piece).slice(-4096);
        next-=piece.length;
        if (next>0 || tail.length<4096) return false;
        next=512;
        // Eight or more consecutive copies, allowing a partial last period.
        const prefix=tail.slice(0,512);
        const offset=tail.indexOf(prefix,1);
        return offset>0 && offset<=512 && tail.slice(offset)===tail.slice(0,-offset);
    };
}
