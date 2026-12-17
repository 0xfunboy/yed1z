import type {Telemetry} from '../contracts.ts';
import {assert} from '../util.ts';

const MiB=2**20;
export function freshMetric(t:Telemetry,key:keyof NonNullable<Telemetry['metricObservedAt']>,now=Date.now(),ttl=30000) {
    const age=now-Date.parse(t.metricObservedAt?.[key] ?? t.observedAt ?? '');
    return t.status==='online' && t.quality==='measured' && age>=-1000 && age<=ttl;
}

// Additional veto only. No observation here can grant, preempt or replace
// the resource-group lease or the worker's own capacity check.
export function capacity(t:Telemetry|undefined, memory:'unified'|'dedicated',requestedMiB:number,now=Date.now()) {
    assert(Number.isSafeInteger(requestedMiB)&&requestedMiB>=0,422,'STUDIO_MEMORY','Budget memoria non valido.');
    if (!t) return 'unmeasured';
    const free=(total:'ramTotalBytes'|'gpuMemoryTotalBytes'|'diskTotalBytes',used:'ramUsedBytes'|'gpuMemoryUsedBytes'|'diskUsedBytes')=>{
        const max=t[total], value=t[used];
        if (max && value!==undefined && value>=0 && value<=max && freshMetric(t,total,now) && freshMetric(t,used,now))
            return Math.floor((max-value)/MiB);
    };
    const disk=free('diskTotalBytes','diskUsedBytes');
    if(disk!==undefined && disk<1024)return 'disk';
    const available=memory==='unified'?free('ramTotalBytes','ramUsedBytes'):free('gpuMemoryTotalBytes','gpuMemoryUsedBytes');
    if(available===undefined)return 'unmeasured';
    if(available<requestedMiB+(memory==='unified'?2048:1024))return 'memory';
    return disk===undefined?'unmeasured':'within-budget';
}
