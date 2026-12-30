import type {Catalog} from '../catalog.ts';
import type {ModelRoute, Provider, NodeConfig} from '../contracts.ts';
import {currentLoad} from '../inference-load.ts';
import {inferenceNodeIds} from '../model-identity.ts';
import {freshMetric} from './capacity.ts';

// Public logical names only. Account labels, provider URLs, hostnames, raw
// telemetry, topology identifiers and command lines must not enter chat.
function profile(node:NodeConfig, ordinal:number) {
    if (node.kind==='strix' && (node.id==='strix01'||node.id==='strix02'))
        return {name:node.id==='strix01'?'01-COMPUTE':'02-COMPUTE',backend:'Strix Halo',profileCpu:'Ryzen AI MAX+ 395',profileGpu:'Radeon 8060S',memory:'unified'};
    if(node.kind==='cuda' && node.id==='accelerator')
        return {name:'Accelerator-GPU',backend:'CUDA',profileCpu:'Core i9-14900KF',profileGpu:'RTX 3090',memory:'dedicated'};
    return {name:'Node-'+ordinal,backend:node.kind,memory:node.kind==='strix'?'unified':'unspecified'};
}

export function placement(catalog:Catalog,provider:Provider,route:ModelRoute) {
    // Match the picker. A scheduling lock may span additional machines.
    const ids=new Set(inferenceNodeIds(route,provider,catalog.config.resourceGroups));
    const nodes=catalog.config.nodes.flatMap((n,i)=>ids.has(n.id)?[profile(n,i+1).name]:[]);
    return {...(nodes.length?{nodes}:{}),...(provider.inferenceDevice && {device:provider.inferenceDevice})};
}

export function residency(catalog:Catalog,provider:Provider,route:ModelRoute) {
    const probe=catalog.config.providers.find(p=>p.id===provider.id)?.loadProbe;
    if (!probe) return;
    const load=currentLoad(catalog.loadObservations.get(provider.id),probe);
    if(!load?.residentModel || load.uncertainRequests || !['available','busy'].includes(load.status)) return;
    return load.residentModel===route.model;
}

export function hardware(catalog:Catalog,visible:Set<string>) {
    const now=Date.now();
    return catalog.config.nodes.flatMap((node,i)=>{
        const info=profile(node,i+1);
        if (!visible.has(info.name)) return [];
        const t=catalog.telemetry.get(node.id);
        const age=now-Date.parse(t?.observedAt??'');
        const fresh=t?.quality==='measured' && t.status==='online' && age>=-1000 && age<=30000;
        const gib=(value?:number)=>value && Number.isFinite(value) && value>0?Math.round(value/2**30*10)/10:undefined;
        const free=(total?:number,used?:number)=>total && Number.isFinite(total) && total>0 && used!==undefined && used>=0 && used<=total?Math.round((total-used)/2**30*10)/10:undefined;
        const dedicated=node.kind==='cuda';
        const cards=t?.details?.gpus;
        const gpuName=fresh && Array.isArray(cards) && typeof cards[0]?.name==='string'
            ? cards[0].name.match(/\b(?:RTX [0-9]{4}(?: Ti)?|Radeon [0-9]{4}S)\b/i)?.[0] : undefined;
        const ram=fresh && freshMetric(t,'ramTotalBytes',now);
        const gpu=fresh && dedicated && freshMetric(t,'gpuMemoryTotalBytes',now);
        const disk=fresh && freshMetric(t,'diskTotalBytes',now) && freshMetric(t,'diskUsedBytes',now);
        return [{...info,...(gpuName&&{gpu:gpuName,profileGpu:undefined}),status:fresh?'online':t?.status==='online'?'stale':t?.status??'unknown',
            ...(ram&&{ramGiB:gib(t.ramTotalBytes),...(freshMetric(t,'ramUsedBytes',now)&&{freeRamGiB:free(t.ramTotalBytes,t.ramUsedBytes)})}),
            ...(gpu&&{vramGiB:gib(t.gpuMemoryTotalBytes),...(freshMetric(t,'gpuMemoryUsedBytes',now)&&{freeVramGiB:free(t.gpuMemoryTotalBytes,t.gpuMemoryUsedBytes)})}),
            ...(disk&&{freeDiskGiB:free(t.diskTotalBytes,t.diskUsedBytes)})}];
    });
}
