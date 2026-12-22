import type { AgentTask } from '../contracts.ts';
import { inspectGeneration, type GenerationWatch } from '../adapters/generation-watch.ts';
import type { LoadProbe } from '../load-types.ts';
import { id } from '../util.ts';

/** Only counters go on the event stream. A UI tick never moves either deadline. */
export function chatGeneration(signal:AbortSignal, maximum:number, extend:()=>void,
    publish:(sample:Record<string,unknown>)=>void, probe?:LoadProbe) {
    const start=Date.now();
    let last:number|undefined, tokens:number|undefined;
    const generationWatch:GenerationWatch|undefined = probe && {
        id:id('infer'), probe, maximum, observed:n=>{tokens=n;}
    };
    const timer=setInterval(()=>{
        if (signal.aborted) return;
        const now=Date.now();
        publish({elapsedMs:Math.max(0,now-start),phase:last!==undefined && now-last<15000?'generating':'waiting',
            outputTokens:tokens,maxOutputTokens:maximum});
    },5000);
    timer.unref();
    return { generationWatch,
        onProgress:()=>{last=Date.now();extend();},
        close:()=>clearInterval(timer)
    };
}

/** A disconnected call can still be draining on the admission node. Do
 * not infer ownership from a busy GPU or forward a previous job to a new host. */
export function previousGeneration(job:AgentTask['engineJob'], probe:LoadProbe|undefined, signal:AbortSignal) {
    let checked=0, verified=0, pending=false;
    return ()=>{
        if (!job || !probe || signal.aborted) return false;
        const now=Date.now();
        if (!pending && now-checked>=2500) {
            checked=now;
            pending=true;
            void inspectGeneration(probe,job.id,signal).then(result=>{
                verified=result ? Date.now() : 0;
                pending=false;
            });
        }
        return verified>0 && now-verified<6000;
    };
}
